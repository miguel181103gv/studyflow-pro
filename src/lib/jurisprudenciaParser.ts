import type { HighlightTone } from './leiSecaParser';

export type Tribunal = 'TST' | 'STF' | 'STJ';

export type EnunciadoTipo =
  | 'Súmula'
  | 'Súmula Vinculante'
  | 'OJ SDI-1'
  | 'OJ SDI-1 Transitória'
  | 'OJ SDI-2'
  | 'OJ SDC'
  | 'Precedente Normativo'
  | 'Tese RG'
  | 'Tese Repetitivo';

export type EnunciadoStatus = 'vigente' | 'cancelada' | 'alterada';
export type EnunciadoPrioridade = 'normal' | 'alta';

export const TRIBUNAIS: Tribunal[] = ['TST', 'STF', 'STJ'];

export const ENUNCIADO_TIPOS: EnunciadoTipo[] = [
  'Súmula',
  'Súmula Vinculante',
  'OJ SDI-1',
  'OJ SDI-1 Transitória',
  'OJ SDI-2',
  'OJ SDC',
  'Precedente Normativo',
  'Tese RG',
  'Tese Repetitivo',
];

export interface Enunciado {
  id: string;
  tribunal: Tribunal;
  tipo: EnunciadoTipo;
  numero: string;
  texto: string; // Enunciado literal — NUNCA reescrito pela IA
  materia: string; // subject_id ou ''
  status: EnunciadoStatus;
  data_status?: string;
  artigos_relacionados: string[];
  prioridade: EnunciadoPrioridade;
  favorito: boolean;
  lido: boolean;
  releituras: number;
  grifos: Record<string, HighlightTone>;
  fonte?: string;
  data_importacao?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnunciadoDraft {
  tempId: string;
  tribunal: Tribunal;
  tipo: EnunciadoTipo;
  numero: string;
  texto: string;
  materia: string;
  status: EnunciadoStatus;
  statusNeedsConfirm: boolean;
  data_status?: string;
  artigos_relacionados: string[];
  prioridade: EnunciadoPrioridade;
}

export interface EnunciadoBlock {
  id: string;
  marker: string;
  body: string;
  isItem: boolean;
}

/** Chave determinística de deduplicação: tribunal + tipo + número normalizado */
export function buildEnunciadoKey(
  tribunal: Tribunal,
  tipo: EnunciadoTipo,
  numero: string
): string {
  const cleanNum = String(numero || '')
    .trim()
    .replace(/^n[º°.]*\s*/i, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  return `${tribunal.toUpperCase()}|${tipo.toUpperCase()}|${cleanNum}`;
}

/**
 * Validação automática estrita: compara o texto original com a versão formatada pela IA,
 * ignorando APENAS espaços e quebras de linha. Se houver qualquer palavra, pontuação ou
 * caractere diferente, retorna false (a versão da IA deve ser descartada).
 */
export function validateLiteralPreservation(original: string, candidate: string): boolean {
  const stripWs = (s: string) => (s || '').replace(/\s+/g, '').trim();
  const a = stripWs(original);
  const b = stripWs(candidate);
  return a.length > 0 && a === b;
}

/** Detecta automaticamente status (cancelada / alterada / vigente) e eventual data/resolução */
export function detectEnunciadoStatus(text: string): {
  status: EnunciadoStatus;
  needsConfirm: boolean;
  dataStatus?: string;
} {
  const s = text || '';
  const cancelMatch = s.match(
    /\(\s*cancelad[oa][^)]*\)|\bcancelad[oa]\s+pel[ao]\s+Res\.?\s*[^)\n.]{1,40}|Res\.?\s*\d+\/\d{4}[^)\n.]{0,35}cancelad[oa]/i
  );
  if (cancelMatch) {
    const dateM = cancelMatch[0].match(/\b(\d{2}\/\d{2}\/\d{4}|\d{4})\b/);
    return {
      status: 'cancelada',
      needsConfirm: true,
      dataStatus: dateM ? dateM[1] : undefined,
    };
  }

  const altMatch = s.match(
    /\(\s*(?:alterad[oa]|nova\s+reda[çc][ãa]o|reda[çc][ãa]o\s+alterada)[^)]*\)|\balterad[oa]\s+pel[ao]\s+Res\.?\s*[^)\n.]{1,40}/i
  );
  if (altMatch) {
    const dateM = altMatch[0].match(/\b(\d{2}\/\d{2}\/\d{4}|\d{4})\b/);
    return {
      status: 'alterada',
      needsConfirm: true,
      dataStatus: dateM ? dateM[1] : undefined,
    };
  }

  return { status: 'vigente', needsConfirm: false };
}

/** Extrai referências a artigos de lei mencionados no texto (ex: "CLT art. 59", "CF/88 art. 7º") */
export function extractRelatedArticlesFromText(text: string): string[] {
  const found = new Set<string>();
  const re =
    /\bart(?:igo)?s?\.?\s*(\d+(?:\.\d{3})*(?:[º°oª])?(?:-[A-Za-z]+)?)(?:[^.;\n]{0,40}?\b(CLT|CF(?:\/88)?|CRFB|CPC(?:\/2015|\/73)?|CC|CP|CTN|CDC|ADCT|Lei\s+(?:Complementar\s+)?(?:n\.?[º°]?\s*)?\d[\d.]*(?:\/\d{2,4})?))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text || '')) !== null) {
    const num = m[1];
    const law = m[2] ? m[2].replace(/\s+/g, ' ').trim() : '';
    if (law) {
      found.add(`${law} art. ${num}`);
    } else {
      found.add(`Art. ${num}`);
    }
  }
  return Array.from(found).slice(0, 12);
}

/** Infere tribunal padrão a partir do tipo ou menção explícita */
function inferTribunal(header: string, tipo: EnunciadoTipo, fallback: Tribunal): Tribunal {
  if (/\bSTF\b/i.test(header) || tipo === 'Súmula Vinculante' || tipo === 'Tese RG') return 'STF';
  if (/\bSTJ\b/i.test(header)) return 'STJ';
  if (
    /\bTST\b/i.test(header) ||
    tipo === 'OJ SDI-1' ||
    tipo === 'OJ SDI-1 Transitória' ||
    tipo === 'OJ SDI-2' ||
    tipo === 'OJ SDC' ||
    tipo === 'Precedente Normativo'
  ) {
    return 'TST';
  }
  return fallback;
}

/**
 * Parser em lote: separa textos colados ou extraídos de PDF/HTML/DOCX contendo
 * múltiplos enunciados (Súmulas, Súmulas Vinculantes, OJs SDI-1/SDI-2/SDC, Precedentes, Teses).
 * Preserva 100% do texto literal de cada enunciado.
 */
export function parseBatchEnunciados(
  rawText: string,
  defaults: {
    tribunal?: Tribunal;
    tipo?: EnunciadoTipo;
    materia?: string;
  } = {}
): EnunciadoDraft[] {
  const cleaned = (rawText || '').replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ').trim();
  if (!cleaned) return [];

  const fallbackTribunal = defaults.tribunal || 'TST';
  const fallbackTipo = defaults.tipo || 'Súmula';
  const defaultMateria = defaults.materia || '';

  // Padrão de início de novo enunciado (no início de linha)
  const headerRe =
    /^(?:(S[úu]mula\s+Vinculante|S[úu]mula|Orienta[çc][ãa]o\s+Jurisprudencial|OJ(?:\s*[-–—]?\s*(?:SB?DI-?1\s*(?:Transit[óo]ria|T)?|SB?DI-?2|SDC))?|Precedente\s+Normativo|PN|Tema(?:\s+de\s+Repercuss[ãa]o\s+Geral|\s+Repetitivo)?|Tese(?:\s+de\s+Repercuss[ãa]o\s+Geral|\s+RG|\s+Repetitiv[ao])?)\s*(?:n\.?[º°o]?\s*)?(\d+(?:-[A-Za-z]+)?)(?:\s*(?:da|do|de|-|–|—)?\s*(?:SB?DI-?1\s*(?:Transit[óo]ria)?|SB?DI-?2|SDC|TST|STF|STJ))?(?:\s*(?:do|da|-|–|—)?\s*(?:TST|STF|STJ))?)\s*[:.\-–—]?\s*(.*)$/i;

  const lines = cleaned.split('\n');
  const chunks: {
    headerLine: string;
    kindRaw: string;
    numero: string;
    firstBody: string;
    extraLines: string[];
  }[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (chunks.length > 0) chunks[chunks.length - 1].extraLines.push('');
      continue;
    }

    const m = line.match(headerRe);
    if (m) {
      chunks.push({
        headerLine: line,
        kindRaw: m[1],
        numero: m[2],
        firstBody: (m[3] || '').trim(),
        extraLines: [],
      });
    } else if (chunks.length > 0) {
      chunks[chunks.length - 1].extraLines.push(rawLine.trimEnd());
    } else {
      // Texto solto sem cabeçalho reconhecido -> cria um item único editável
      chunks.push({
        headerLine: '',
        kindRaw: '',
        numero: '',
        firstBody: rawLine.trimEnd(),
        extraLines: [],
      });
    }
  }

  return chunks
    .map((ch, idx): EnunciadoDraft | null => {
      const fullBody = [ch.firstBody, ...ch.extraLines]
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (!fullBody && !ch.numero) return null;

      let tipo: EnunciadoTipo = fallbackTipo;
      const h = `${ch.kindRaw} ${ch.headerLine}`.toLowerCase();
      if (/vinculante/.test(h)) tipo = 'Súmula Vinculante';
      else if (/sdi-?1.*transit|sbdi-?1.*transit|oj-?sdi1t/.test(h)) tipo = 'OJ SDI-1 Transitória';
      else if (/sdi-?2|sbdi-?2/.test(h)) tipo = 'OJ SDI-2';
      else if (/\bsdc\b/.test(h)) tipo = 'OJ SDC';
      else if (/oj|orienta[çc][ãa]o\s+jurisprudencial/.test(h)) tipo = 'OJ SDI-1';
      else if (/precedente\s+normativo|^pn\b/.test(h)) tipo = 'Precedente Normativo';
      else if (/repercuss[ãa]o|tese\s+rg/.test(h)) tipo = 'Tese RG';
      else if (/repetitiv|tema\b/.test(h)) tipo = 'Tese Repetitivo';
      else if (/s[úu]mula/.test(h)) tipo = 'Súmula';

      const tribunal = inferTribunal(ch.headerLine, tipo, fallbackTribunal);
      const stInfo = detectEnunciadoStatus(`${ch.headerLine}\n${fullBody}`);
      const related = extractRelatedArticlesFromText(fullBody);

      return {
        tempId: `draft_${idx}_${Date.now()}`,
        tribunal,
        tipo,
        numero: ch.numero || String(idx + 1),
        texto: fullBody || ch.headerLine,
        materia: defaultMateria,
        status: stInfo.status,
        statusNeedsConfirm: stInfo.needsConfirm,
        data_status: stInfo.dataStatus,
        artigos_relacionados: related,
        prioridade: 'normal',
      };
    })
    .filter((x): x is EnunciadoDraft => Boolean(x));
}

/**
 * Quebra o texto literal de um enunciado em blocos (caput / itens romanos I-, II-, parágrafos)
 * para permitir grifos independentes (amarelo/vermelho/verde) por bloco.
 */
export function parseEnunciadoBlocks(texto: string): EnunciadoBlock[] {
  const clean = (texto || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  // Separa itens romanos I -, II -, III - caso estejam na mesma linha ou em linhas próprias
  const prepared = clean.replace(
    /\n\s*([IVXLCDM]{1,8}\s*[-–—]\s+)/g,
    '\n<<<ITEM>>>$1'
  );
  const rawLines = prepared.split('\n');
  const blocks: EnunciadoBlock[] = [];

  for (const raw of rawLines) {
    const line = raw.replace(/^<<<ITEM>>>/, '').trim();
    if (!line) continue;
    const itemMatch = line.match(/^([IVXLCDM]{1,8})\s*[-–—]\s+(.*)$/);
    if (itemMatch) {
      blocks.push({
        id: `eb_${blocks.length}`,
        marker: itemMatch[1],
        body: itemMatch[2],
        isItem: true,
      });
    } else if (blocks.length > 0 && !blocks[blocks.length - 1].isItem && raw.startsWith(' ')) {
      blocks[blocks.length - 1].body += ` ${line}`;
    } else {
      blocks.push({
        id: `eb_${blocks.length}`,
        marker: '',
        body: line,
        isItem: false,
      });
    }
  }
  return blocks;
}

export function formatEnunciadoTitle(e: Pick<Enunciado, 'tipo' | 'numero' | 'tribunal'>): string {
  return `${e.tipo} ${e.numero} – ${e.tribunal}`;
}
