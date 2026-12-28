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

export interface EnunciadoAiSuggestion {
  materia?: string;
  assunto?: string;
  tema?: string;
  tese?: string;
  status?: EnunciadoStatus;
  artigos_relacionados?: string[];
  comentario?: string;
  generatedAt: string;
}

export interface Enunciado {
  id: string;
  tribunal: Tribunal;
  tipo: EnunciadoTipo;
  numero: string;
  ementa?: string; // Trecho em MAIÚSCULAS separado do enunciado (ex: ADMINISTRAÇÃO PÚBLICA INDIRETA...)
  texto: string; // Enunciado literal — NUNCA reescrito pela IA
  origem?: string; // ex: "TST – Súmula 430", "STJ – Informativo 878"
  tese?: string; // Resumo de 1 frase com a ideia central
  materia: string; // subject_id ou nome da matéria
  assunto?: string; // Nível 2: matéria > assunto > tema
  tema?: string; // Nível 3: matéria > assunto > tema
  comentario?: string; // Explicação prática, caso hipotético, pegadinha da banca
  comentario_gerado_por_ia?: boolean;
  historico_redacao?: string; // Histórico de redação (opcional)
  status: EnunciadoStatus;
  data_status?: string;
  artigos_relacionados: string[];
  linked_lei_seca_ids?: string[]; // IDs de artigos da Lei Seca vinculados
  prioridade: EnunciadoPrioridade;
  favorito: boolean;
  lido: boolean;
  releituras: number;
  grifos: Record<string, HighlightTone>;
  fonte?: string;
  data_importacao?: string;
  note?: string; // Anotação pessoal (separada de comentario)
  lei_seca_source_id?: string; // Rastreamento idempotente de migração da Lei Seca
  ai_suggestions?: EnunciadoAiSuggestion | null; // Sugestões pendentes de confirmação do usuário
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


/**
 * Separa um cabeçalho/ementa inicial em MAIÚSCULAS (ex: "ADMINISTRAÇÃO PÚBLICA INDIRETA. CONTRATAÇÃO...")
 * do texto literal do enunciado, sem alterar nenhuma palavra do enunciado.
 */
export function splitEmentaFromEnunciado(raw: string): { ementa: string; enunciado: string } {
  const clean = (raw || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return { ementa: '', enunciado: '' };

  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 2) {
    const first = lines[0];
    const letters = first.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
    const upperLetters = first.replace(/[^A-ZÀ-ÖØ-Þ]/g, '');
    const upperRatio = letters.length > 0 ? upperLetters.length / letters.length : 0;
    const isHeaderPrefix = /^(?:s[úu]mula|oj|orienta[çc][ãa]o|precedente|tema)/i.test(first);
    if (!isHeaderPrefix && letters.length >= 10 && upperRatio >= 0.85) {
      const rest = lines.slice(1).join('\n').trim();
      if (rest.length >= 15) {
        return { ementa: first, enunciado: rest };
      }
    }
  }

  // Caso a ementa em maiúsculas esteja na mesma linha separada por ponto + espaço antes da frase normal
  const inlineMatch = clean.match(
    /^([A-ZÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇÑ0-9,./º°ª\-–—\s()]{14,260}\.)\s+([A-ZÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇÑ][a-záàâãéèêíïóôõöúçñ][\s\S]{15,})$/
  );
  if (inlineMatch) {
    const cand = inlineMatch[1].trim();
    const letters = cand.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
    const upperLetters = cand.replace(/[^A-ZÀ-ÖØ-Þ]/g, '');
    if (letters.length >= 10 && upperLetters.length / letters.length >= 0.88) {
      return { ementa: cand, enunciado: inlineMatch[2].trim() };
    }
  }

  return { ementa: '', enunciado: clean };
}

export interface LeiSecaRawArticleLike {
  id: string;
  subjectId?: string;
  lawName?: string;
  title?: string;
  rawText?: string;
  note?: string;
  studied?: boolean;
  favorite?: boolean;
  readCount?: number;
  highlights?: Record<string, HighlightTone>;
  createdAt?: string;
  updatedAt?: string;
}

export interface LeiSecaMigrationCandidate {
  sourceId: string;
  bucketLabel: string; // Ex: "Súmulas TST", "Súmulas STF", "OJs TST", "Súmulas STJ", "Súmulas"
  originalTitle: string;
  originalLawName: string;
  detectedTribunal: Tribunal | null; // null quando genérico ("Súmulas") -> usuário decide!
  needsTribunalDecision: boolean;
  tipo: EnunciadoTipo;
  numero: string;
  ementa: string;
  enunciado: string;
  status: EnunciadoStatus;
  data_status?: string;
  subjectId: string;
  favorite: boolean;
  studied: boolean;
  readCount: number;
  highlights: Record<string, HighlightTone>;
  note: string;
  artigos_relacionados: string[];
  createdAt: string;
  updatedAt: string;
}

export function detectLeiSecaJurisBucket(lawName: string, title = '', rawText = ''): string | null {
  const target = `${lawName || ''} ${title || ''}`.trim() || `${rawText || ''}`.slice(0, 350);
  if (/s[úu]mula\s+vinculante/i.test(target)) return 'Súmulas Vinculantes STF';
  if (/\bs[úu]mulas?\b|\boj\b|orienta[çc][ãa]o\s+jurisprudencial/i.test(target)) {
    if (/\btst\b/i.test(target)) {
      return /\boj\b|orienta[çc][ãa]o\s+jurisprudencial/i.test(target) ? 'OJs TST' : 'Súmulas TST';
    }
    if (/\bstf\b/i.test(target)) return 'Súmulas STF';
    if (/\bstj\b/i.test(target)) return 'Súmulas STJ';
    return 'Súmulas';
  }
  return null;
}

export function extractJurisCandidatesFromLeiSeca(
  articles: LeiSecaRawArticleLike[]
): LeiSecaMigrationCandidate[] {
  const candidates: LeiSecaMigrationCandidate[] = [];

  for (const art of articles) {
    if (!art || typeof art !== 'object' || !art.id) continue;
    const lawName = String(art.lawName || '').trim();
    const title = String(art.title || '').trim();
    const rawText = String(art.rawText || '').trim();
    const bucket = detectLeiSecaJurisBucket(lawName, title, rawText);
    if (!bucket) continue;

    const headerProbe = `${title} ${lawName}`;
    let detectedTribunal: Tribunal | null = null;
    if (/\btst\b/i.test(headerProbe) || /\btst\b/i.test(rawText.slice(0, 200))) {
      detectedTribunal = 'TST';
    } else if (/\bstf\b|vinculante/i.test(headerProbe) || /\bstf\b/i.test(rawText.slice(0, 200))) {
      detectedTribunal = 'STF';
    } else if (/\bstj\b/i.test(headerProbe) || /\bstj\b/i.test(rawText.slice(0, 200))) {
      detectedTribunal = 'STJ';
    }

    let tipo: EnunciadoTipo = 'Súmula';
    if (/vinculante/i.test(headerProbe)) {
      tipo = 'Súmula Vinculante';
      detectedTribunal = 'STF';
    } else if (/sdi-?1.*transit|sbdi-?1.*transit/i.test(headerProbe)) {
      tipo = 'OJ SDI-1 Transitória';
      detectedTribunal = detectedTribunal || 'TST';
    } else if (/sdi-?2|sbdi-?2/i.test(headerProbe)) {
      tipo = 'OJ SDI-2';
      detectedTribunal = detectedTribunal || 'TST';
    } else if (/\bsdc\b/i.test(headerProbe)) {
      tipo = 'OJ SDC';
      detectedTribunal = detectedTribunal || 'TST';
    } else if (/\boj\b|orienta[çc][ãa]o\s+jurisprudencial/i.test(headerProbe)) {
      tipo = 'OJ SDI-1';
      detectedTribunal = detectedTribunal || 'TST';
    } else if (/precedente\s+normativo/i.test(headerProbe)) {
      tipo = 'Precedente Normativo';
      detectedTribunal = detectedTribunal || 'TST';
    } else if (/repercuss[ãa]o|tese\s+rg/i.test(headerProbe)) {
      tipo = 'Tese RG';
      detectedTribunal = detectedTribunal || 'STF';
    } else if (/repetitiv/i.test(headerProbe)) {
      tipo = 'Tese Repetitivo';
      detectedTribunal = detectedTribunal || 'STJ';
    }

    // Extrai número do título (ex: "Súmula 430 (Súmulas TST)" -> "430")
    const numMatch =
      title.match(/(?:s[úu]mula\s+vinculante|s[úu]mula|oj(?:\s*sdi-?\d)?|orienta[çc][ãa]o\s+jurisprudencial|tema)\s*(?:n[º°.]*\s*)?(\d+(?:[-\/.][A-Za-z0-9]+)?)/i) ||
      rawText.slice(0, 180).match(/(?:s[úu]mula\s+vinculante|s[úu]mula|oj)\s*(?:n[º°.]*\s*)?(\d+(?:[-\/.][A-Za-z0-9]+)?)/i) ||
      title.match(/\b(\d{1,4}(?:-[A-Z])?)\b/);
    const numero = numMatch ? numMatch[1].trim() : title.slice(0, 20) || 'S/N';

    // Remove eventual primeira linha redundante do tipo "Súmula 430 - TST" se já estiver no rawText
    let cleanedBody = rawText;
    const firstBreak = cleanedBody.indexOf('\n');
    if (firstBreak > 0) {
      const firstLine = cleanedBody.slice(0, firstBreak).trim();
      if (/^(?:s[úu]mula|oj|orienta[çc][ãa]o\s+jurisprudencial)\s*(?:n[º°.]*\s*)?\d+/i.test(firstLine) && firstLine.length < 90) {
        cleanedBody = cleanedBody.slice(firstBreak + 1).trim();
      }
    }

    const { ementa, enunciado } = splitEmentaFromEnunciado(cleanedBody || rawText);
    const stInfo = detectEnunciadoStatus(`${title}\n${rawText}`);
    const related = extractRelatedArticlesFromText(rawText);

    candidates.push({
      sourceId: art.id,
      bucketLabel: bucket,
      originalTitle: title || `${tipo} ${numero}`,
      originalLawName: lawName || bucket,
      detectedTribunal,
      needsTribunalDecision: detectedTribunal === null,
      tipo,
      numero,
      ementa,
      enunciado: enunciado || rawText,
      status: stInfo.status,
      data_status: stInfo.dataStatus,
      subjectId: art.subjectId || '',
      favorite: Boolean(art.favorite),
      studied: Boolean(art.studied),
      readCount: Number(art.readCount || 0),
      highlights: art.highlights && typeof art.highlights === 'object' ? { ...art.highlights } : {},
      note: String(art.note || ''),
      artigos_relacionados: related,
      createdAt: art.createdAt || new Date().toISOString(),
      updatedAt: art.updatedAt || new Date().toISOString(),
    });
  }

  return candidates;
}
