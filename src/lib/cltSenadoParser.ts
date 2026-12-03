export interface ParsedLawArticle {
  lawName: string;
  articleNumber: string; // ex: "9º", "10", "10-A", "17 a 24"
  articleKey: string; // ex: "CLT::9", "CLT::10-A", "CLT::17-24"
  title: string; // ex: "Art. 9º" ou "Arts. 17 a 24 (Revogados)"
  rawText: string;
  titulo: string;
  capitulo: string;
  secao: string;
  status: 'vigente' | 'revogado';
}

export interface ParsedLawPreview {
  lawName: string;
  articles: ParsedLawArticle[];
  countsByTitle: { titulo: string; count: number }[];
  revokedCount: number;
  duplicatesRemoved: number;
}

const NOISE_LINE_PATTERNS: RegExp[] = [
  /^\d{1,4}$/,
  /^Consolida[çc][ãa]o\s+das\s+Leis\s+do\s+Trabalho(?:\s*[–—-]\s*CLT(?:\s+e\s+normas\s+correlatas)?)?\.?$/i,
  /^Presid[êe]ncia\s+da\s+Rep[úu]blica$/i,
  /^Casa\s+Civil$/i,
  /^Subchefia\s+para\s+Assuntos\s+Jur[íi]dicos$/i,
  /^Senado\s+Federal(?:\s*[–—-].*)?$/i,
  /^Secretaria\s+de\s+Editora[çc][ãa]o\s+e\s+Publica[çc][õo]es$/i,
  /^Coordena[çc][ãa]o\s+de\s+Edi[çc][õo]es\s+T[ée]cnicas$/i,
];

function isNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  return NOISE_LINE_PATTERNS.some((re) => re.test(t));
}

/**
 * Normaliza ordinais de artigos e parágrafos conforme regra da LC 95/1998 e PDF do Senado:
 * - "Art. 1o" .. "Art. 9o" -> "Art. 1º" .. "Art. 9º"
 * - "Art. 10o" -> "Art. 10" (do 10 em diante sem ordinal)
 * - "§ 1o" .. "§ 9o" -> "§ 1º" .. "§ 9º"
 */
export function normalizeOrdinals(text: string): string {
  return text
    .replace(/\b(Arts?\.?)\s*([1-9])\s*[o°º](?=\s|\.|-|$)/gi, '$1 $2º')
    .replace(/\b(Art\.?)\s*(\d{2,}(?:-[A-Z])?)\s*[o°º](?=\s|\.|-|$)/gi, '$1 $2')
    .replace(/(§\s*[1-9])\s*[o°º](?=\s|\.|-|$)/gi, '$1º')
    .replace(/(§\s*\d{2,}(?:-[A-Z])?)\s*[o°º](?=\s|\.|-|$)/gi, '$1');
}

function normalizeArticleNumberDisplay(numRaw: string, letterSuffix?: string): { display: string; keyPart: string } {
  const cleanNum = numRaw.replace(/\./g, '').trim();
  const n = parseInt(cleanNum, 10);
  const suffix = letterSuffix ? `-${letterSuffix.toUpperCase()}` : '';
  const display = !isNaN(n) && n >= 1 && n <= 9 && !suffix ? `${n}º` : `${cleanNum}${suffix}`;
  const keyPart = `${cleanNum}${suffix}`;
  return { display, keyPart };
}

function isHeadingStart(line: string): 'titulo' | 'capitulo' | 'secao' | null {
  const t = line.trim();
  if (/^T[ÍI]TULO\s+(?:[IVXLCDM]+(?:-[A-Z])?|\d+(?:-[A-Z])?|ÚNICO)\b/.test(t)) return 'titulo';
  if (/^CAP[ÍI]TULO\s+(?:[IVXLCDM]+(?:-[A-Z])?|\d+(?:-[A-Z])?|ÚNICO)\b/.test(t)) return 'capitulo';
  if (/^(?:SUB)?SE[ÇC][ÃA]O\s+(?:[IVXLCDM]+(?:-[A-Z])?|\d+(?:-[A-Z])?|ÚNICA)\b/.test(t)) return 'secao';
  return null;
}

function isStructuralLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (isHeadingStart(t)) return true;
  if (/^Arts?\.?\s*\d+/i.test(t)) return true;
  if (/^§\s*\d+/i.test(t)) return true;
  if (/^Par[áa]grafo\s+[úu]nico\b/i.test(t)) return true;
  if (/^[IVXLCDM]+\s*[–—-]\s+/.test(t)) return true;
  if (/^[a-z]\)\s+/.test(t)) return true;
  return false;
}

/**
 * Junta linhas quebradas no meio da frase sem alterar nenhuma palavra,
 * preservando quebras estruturais (§, Parágrafo único, incisos, alíneas).
 */
function joinBrokenLines(lines: string[]): string {
  const out: string[] = [];
  for (const raw of lines) {
    const ln = raw.trim();
    if (!ln) continue;
    if (out.length === 0) {
      out.push(ln);
      continue;
    }
    if (isStructuralLine(ln)) {
      out.push(ln);
      continue;
    }
    const prev = out[out.length - 1];
    // Se a linha anterior terminou com hífen de quebra silábica no fim da linha
    if (/[a-záéíóúâêôãõç]-$/i.test(prev) && /^[a-záéíóúâêôãõç]/i.test(ln)) {
      out[out.length - 1] = `${prev.slice(0, -1)}${ln}`;
    } else {
      out[out.length - 1] = `${prev} ${ln}`;
    }
  }
  return out.join('\n');
}

/**
 * Parser estruturado para a CLT (PDF do Senado, 8ª ed.) e demais leis brasileiras:
 * - Hierarquia: Título > Capítulo > Seção > Artigo
 * - 1 artigo = 1 cartão (parágrafos, incisos e alíneas dentro do mesmo cartão)
 * - Faixas revogadas ("Arts. 17 a 24. (Revogados)") = 1 registro com status "revogado"
 * - Deduplicação por lei + número do artigo (evita repetição de cabeçalhos de página)
 */
export function parseStructuredLawText(rawText: string, lawName: string): ParsedLawPreview {
  const cleanLaw = lawName.trim() || 'CLT';
  const rawLines = normalizeOrdinals(rawText.replace(/\r\n/g, '\n'))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => !isNoiseLine(l));

  let curTitulo = '';
  let curCapitulo = '';
  let curSecao = '';

  const draftArticles: {
    articleNumber: string;
    articleKey: string;
    title: string;
    lines: string[];
    titulo: string;
    capitulo: string;
    secao: string;
    status: 'vigente' | 'revogado';
  }[] = [];

  const revokedRangeRe = /^Arts\.?\s*(\d+(?:\.\d+)?)\s*(?:a|e)\s*(\d+(?:\.\d+)?)\s*\.?\s*(.*)$/i;
  const singleArtRe = /^Art\.?\s*(\d+(?:\.\d+)?)\s*[º°o]?(?:\s*-\s*([A-Z]))?\.?\s*(.*)$/i;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    // 1. Cabeçalhos hierárquicos (TÍTULO > CAPÍTULO > SEÇÃO)
    const headKind = isHeadingStart(line);
    if (headKind) {
      let fullHeading = line;
      // Cabeçalho pode ocupar 2 (ou até 3) linhas: juntar antes de salvar
      while (i + 1 < rawLines.length) {
        const nextLine = rawLines[i + 1];
        if (isStructuralLine(nextLine)) break;
        // Continuação de cabeçalho geralmente está em MAIÚSCULAS ou começa com "DA ", "DO ", "DAS ", "DOS ", "DE ", "DISPOSIÇÕES"
        const lettersOnly = nextLine.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, '');
        const upperRatio =
          lettersOnly.length > 0
            ? (lettersOnly.match(/[A-ZÀ-ÖØ-Þ]/g)?.length || 0) / lettersOnly.length
            : 0;
        if (upperRatio >= 0.65 || /^(?:DA|DO|DAS|DOS|DE|DISPOSI|NORMAS|CONTRATO|JUSTI|PROCESSO|ORGANIZA)/i.test(nextLine)) {
          fullHeading = `${fullHeading} — ${nextLine}`.replace(/\s+—\s+—\s+/g, ' — ');
          i++;
        } else {
          break;
        }
      }

      if (headKind === 'titulo') {
        curTitulo = fullHeading;
        curCapitulo = '';
        curSecao = '';
      } else if (headKind === 'capitulo') {
        curCapitulo = fullHeading;
        curSecao = '';
      } else {
        curSecao = fullHeading;
      }
      continue;
    }

    // 2. Faixa de artigos revogados: "Arts. 17 a 24. (Revogados)"
    const rangeMatch = line.match(revokedRangeRe);
    if (rangeMatch) {
      const startNum = rangeMatch[1].replace(/\./g, '');
      const endNum = rangeMatch[2].replace(/\./g, '');
      const rest = (rangeMatch[3] || '').trim();
      const isRevoked = /\(revogad[oa]s?\)/i.test(rest) || /\brevogad[oa]s?\b/i.test(rest);
      const numRange = `${startNum} a ${endNum}`;
      draftArticles.push({
        articleNumber: numRange,
        articleKey: `${cleanLaw.toUpperCase()}::${startNum}-${endNum}`,
        title: `Arts. ${numRange}${isRevoked ? ' (Revogados)' : ''}`,
        lines: [line],
        titulo: curTitulo,
        capitulo: curCapitulo,
        secao: curSecao,
        status: isRevoked ? 'revogado' : 'vigente',
      });
      continue;
    }

    // 3. Artigo individual: "Art. 9º ...", "Art. 10-A. ..."
    const artMatch = line.match(singleArtRe);
    if (artMatch) {
      const { display, keyPart } = normalizeArticleNumberDisplay(artMatch[1], artMatch[2]);
      const rest = (artMatch[3] || '').trim();
      const normalizedStart = `Art. ${display}.${rest ? ` ${rest}` : ''}`;
      const isWholeRevoked =
        /^\(?revogad[oa]\.?\)?\.?$/i.test(rest) ||
        /^\(revogad[oa]\s+pela\b[^)]*\)\.?$/i.test(rest);

      draftArticles.push({
        articleNumber: display,
        articleKey: `${cleanLaw.toUpperCase()}::${keyPart}`,
        title: `Art. ${display}${isWholeRevoked ? ' (Revogado)' : ''}`,
        lines: [normalizedStart],
        titulo: curTitulo,
        capitulo: curCapitulo,
        secao: curSecao,
        status: isWholeRevoked ? 'revogado' : 'vigente',
      });
      continue;
    }

    // 4. Continuação do artigo atual (parágrafos, incisos, alíneas, texto corrido)
    if (draftArticles.length > 0) {
      const current = draftArticles[draftArticles.length - 1];
      current.lines.push(line);
      // Checa se a linha seguinte revelou que o artigo inteiro é "(Revogado)"
      if (current.lines.length === 2 && /^\(?revogad[oa]s?\.?\)?\.?$/i.test(line)) {
        current.status = 'revogado';
        if (!/revogad/i.test(current.title)) {
          current.title = `${current.title} (Revogado)`;
        }
      }
    }
  }

  // Deduplicação por lei + número do artigo (ex: cabeçalho de página repetindo Art. 9º na p. 21)
  const dedupMap = new Map<string, ParsedLawArticle>();
  const orderKeys: string[] = [];
  let duplicatesRemoved = 0;

  for (const item of draftArticles) {
    const joinedText = joinBrokenLines(item.lines);
    const parsed: ParsedLawArticle = {
      lawName: cleanLaw,
      articleNumber: item.articleNumber,
      articleKey: item.articleKey,
      title: item.title,
      rawText: joinedText,
      titulo: item.titulo,
      capitulo: item.capitulo,
      secao: item.secao,
      status: item.status,
    };

    const existing = dedupMap.get(parsed.articleKey);
    if (existing) {
      duplicatesRemoved++;
      // Mantém sempre a versão mais completa (mais longa) do artigo
      if (parsed.rawText.length > existing.rawText.length) {
        dedupMap.set(parsed.articleKey, {
          ...parsed,
          titulo: parsed.titulo || existing.titulo,
          capitulo: parsed.capitulo || existing.capitulo,
          secao: parsed.secao || existing.secao,
        });
      }
    } else {
      dedupMap.set(parsed.articleKey, parsed);
      orderKeys.push(parsed.articleKey);
    }
  }

  const finalArticles = orderKeys.map((k) => dedupMap.get(k)!);

  // Contagem de artigos por Título para a prévia
  const titleCountsMap = new Map<string, number>();
  const titleOrder: string[] = [];
  for (const art of finalArticles) {
    const tLabel = art.titulo || 'Sem Título / Introdutório';
    if (!titleCountsMap.has(tLabel)) {
      titleCountsMap.set(tLabel, 0);
      titleOrder.push(tLabel);
    }
    titleCountsMap.set(tLabel, (titleCountsMap.get(tLabel) || 0) + 1);
  }

  return {
    lawName: cleanLaw,
    articles: finalArticles,
    countsByTitle: titleOrder.map((t) => ({ titulo: t, count: titleCountsMap.get(t) || 0 })),
    revokedCount: finalArticles.filter((a) => a.status === 'revogado').length,
    duplicatesRemoved,
  };
}
