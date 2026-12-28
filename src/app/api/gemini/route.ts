import { NextResponse } from 'next/server';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const STRICT_LEGAL_ACCURACY_RULE = `
RIGOR JURÍDICO E FACTUAL OBRIGATÓRIO (LEIA E VALIDE ANTES DE GERAR):
- Pense profundamente antes de responder. NUNCA chute nem invente números de Súmulas, OJs, Precedentes ou Artigos de lei.
- Só cite uma Súmula/OJ/Artigo se tiver 100% de certeza de que: (1) o número existe, (2) corresponde exatamente ao tema e (3) está VIGENTE (NÃO cancelada/revogada).
- Se não tiver certeza absoluta do número, NÃO coloque número — explique apenas a regra jurídica correta com base legal segura.
- NUNCA deixe rascunhos ou dúvidas no texto final (ex: "Súmula X? Na verdade...", "não existe").
`;

export async function GET() {
  return NextResponse.json({
    deepseekEnabled: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
    geminiEnabled: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}

// Prioriza modelos mais recentes (Gemini 3.8 Flash) + descoberta automática de modelos ativos na chave
// Prioriza SEMPRE Flash Lite (500 req/dia e 15 req/min no plano gratuito!) antes dos Flash normais (20 req/dia)
const PREFERRED_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash'];

let cachedDiscoveredModels: { models: string[]; fetchedAt: number } | null = null;

async function discoverActiveFlashModels(apiKey: string): Promise<string[]> {
  if (cachedDiscoveredModels && Date.now() - cachedDiscoveredModels.fetchedAt < 30 * 60 * 1000) {
    return cachedDiscoveredModels.models;
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=100`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const list: { name?: string; supportedGenerationMethods?: string[] }[] = Array.isArray(data?.models)
      ? data.models
      : [];
    const candidates = list
      .filter(
        (m) =>
          typeof m.name === 'string' &&
          m.name.includes('gemini-') &&
          m.name.includes('flash') &&
          !m.name.includes('image') &&
          !m.name.includes('tts') &&
          !m.name.includes('audio') &&
          !m.name.includes('live') &&
          !m.name.includes('omni') &&
          !m.name.includes('2.0') &&
          !m.name.includes('2.5') &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m) => String(m.name).replace(/^models\//, ''))
      .sort((a, b) => {
        const aLite = a.includes('lite') ? 1 : 0;
        const bLite = b.includes('lite') ? 1 : 0;
        if (aLite !== bLite) return bLite - aLite;
        return b.localeCompare(a, undefined, { numeric: true });
      });

    cachedDiscoveredModels = { models: candidates, fetchedAt: Date.now() };
    return candidates;
  } catch {
    return [];
  }
}


function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    ordm: 'º',
    ordf: 'ª',
    sect: '§',
    aacute: 'á',
    Aacute: 'Á',
    agrave: 'à',
    Agrave: 'À',
    acirc: 'â',
    Acirc: 'Â',
    atilde: 'ã',
    Atilde: 'Ã',
    eacute: 'é',
    Eacute: 'É',
    ecirc: 'ê',
    Ecirc: 'Ê',
    iacute: 'í',
    Iacute: 'Í',
    oacute: 'ó',
    Oacute: 'Ó',
    ocirc: 'ô',
    Ocirc: 'Ô',
    otilde: 'õ',
    Otilde: 'Õ',
    uacute: 'ú',
    Uacute: 'Ú',
    uuml: 'ü',
    Uuml: 'Ü',
    ccedil: 'ç',
    Ccedil: 'Ç',
    ndash: '–',
    mdash: '—',
    ldquo: '"',
    rdquo: '"',
    lsquo: "'",
    rsquo: "'",
  };
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const n = parseInt(dec, 10);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/&([a-zA-Z]+);/g, (m, name) => (name in named ? named[name] : m));
}

function planaltoAtoFolder(year: number): string | null {
  if (year >= 2023 && year <= 2026) return '_ato2023-2026';
  if (year >= 2019 && year <= 2022) return '_ato2019-2022';
  if (year >= 2015 && year <= 2018) return '_ato2015-2018';
  if (year >= 2011 && year <= 2014) return '_ato2011-2014';
  if (year >= 2007 && year <= 2010) return '_ato2007-2010';
  if (year >= 2004 && year <= 2006) return '_ato2004-2006';
  return null;
}

function buildPlanaltoCandidateUrls(artClean: string, lawClean: string): string[] {
  const text = `${artClean} ${lawClean}`.trim();
  const urls: string[] = [];

  // Lei Complementar
  const lcMatch = text.match(/lei\s+complementar\s*(?:n[º°o.]*\s*)?(\d+(?:\.\d+)?)(?:\/(\d{2,4}))?/i);
  if (lcMatch) {
    const num = lcMatch[1].replace(/\./g, '');
    urls.push(`https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp${num}compilado.htm`);
    urls.push(`https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp${num}.htm`);
  }

  // Decreto-Lei
  const delMatch = text.match(/decreto[-\s]lei\s*(?:n[º°o.]*\s*)?(\d+(?:\.\d+)?)(?:\/(\d{2,4}))?/i);
  if (delMatch) {
    const num = delMatch[1].replace(/\./g, '');
    urls.push(`https://www.planalto.gov.br/ccivil_03/decreto-lei/del${num}compilado.htm`);
    urls.push(`https://www.planalto.gov.br/ccivil_03/decreto-lei/del${num}.htm`);
  }

  // Lei Ordinária
  const leiMatch = text.match(/(?<!complementar\s)(?<!decreto[-\s])\blei\s*(?:federal\s*)?(?:n[º°o.]*\s*)?(\d+(?:\.\d+)?)(?:\/(\d{2,4}))?/i);
  if (leiMatch && !lcMatch && !delMatch) {
    const num = leiMatch[1].replace(/\./g, '');
    let year = leiMatch[2] ? parseInt(leiMatch[2], 10) : 0;
    if (year > 0 && year < 100) year += year >= 30 ? 1900 : 2000;
    if (year >= 2004) {
      const ato = planaltoAtoFolder(year);
      if (ato) {
        urls.push(`https://www.planalto.gov.br/ccivil_03/${ato}/${year}/lei/l${num}compilado.htm`);
        urls.push(`https://www.planalto.gov.br/ccivil_03/${ato}/${year}/lei/l${num}.htm`);
      }
    } else if (year === 2002 || year === 2003) {
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/${year}/l${num}compilada.htm`);
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/${year}/l${num}compilado.htm`);
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/${year}/l${num}.htm`);
    } else {
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/l${num}compilado.htm`);
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/l${num}compilada.htm`);
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/l${num}.htm`);
      urls.push(`https://www.planalto.gov.br/ccivil_03/leis/l${num}cons.htm`);
    }
  }

  // Códigos e normas principais por sigla/nome
  const upper = text.toUpperCase();
  if (/\bCF\b|CONSTITUI[ÇC][ÃA]O\s+FEDERAL|CRFB/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/constituicao/constituicaocompilado.htm');
  }
  if (/\bCLT\b|CONSOLIDA[ÇC][ÃA]O\s+DAS\s+LEIS\s+DO\s+TRABALHO/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm');
  }
  if (/\bCPC\b|C[ÓO]DIGO\s+DE\s+PROCESSO\s+CIVIL/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105.htm');
  }
  if (/\bC[ÓO]DIGO\s+CIVIL\b|\bCC\/2002\b/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm');
  }
  if (/\bC[ÓO]DIGO\s+PENAL\b/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/decreto-lei/del2848compilado.htm');
  }
  if (/\bCPP\b|C[ÓO]DIGO\s+DE\s+PROCESSO\s+PENAL/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/decreto-lei/del3689compilado.htm');
  }
  if (/\bCTN\b|C[ÓO]DIGO\s+TRIBUT[ÁA]RIO\s+NACIONAL/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/leis/l5172compilado.htm');
  }
  if (/\bCDC\b|DEFESA\s+DO\s+CONSUMIDOR/.test(upper)) {
    urls.push('https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm');
  }

  return Array.from(new Set(urls));
}

async function fetchPlanaltoDirectText(artClean: string, lawClean: string): Promise<{ url: string; text: string } | null> {
  const candidates = buildPlanaltoCandidateUrls(artClean, lawClean);
  if (candidates.length === 0) return null;

  const artNumMatch = artClean.match(/\bart(?:igo)?\.?\s*(\d+(?:-[A-Z])?)/i);
  const artNum = artNumMatch ? artNumMatch[1] : null;

  for (const url of candidates.slice(0, 4)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml',
        },
        redirect: 'follow',
      });
      clearTimeout(timer);
      if (!res.ok) continue;

      const buf = await res.arrayBuffer();
      if (buf.byteLength < 400) continue;

      const ct = (res.headers.get('content-type') || '').toLowerCase();
      let html = '';
      if (ct.includes('utf-8') || ct.includes('utf8')) {
        html = new TextDecoder('utf-8').decode(buf);
      } else {
        const probe = new TextDecoder('windows-1252').decode(buf.slice(0, 2048)).toLowerCase();
        html = probe.includes('utf-8')
          ? new TextDecoder('utf-8').decode(buf)
          : new TextDecoder('windows-1252').decode(buf);
      }

      if (/p[áa]gina\s+n[ãa]o\s+encontrada|404\s+not\s+found/i.test(html.slice(0, 2500))) {
        continue;
      }

      // Remove blocos revogados (<strike>/<s>/<del>) e scripts/styles
      const cleaned = decodeHtmlEntities(
        html
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<(?:strike|s|del)\b[\s\S]*?<\/(?:strike|s|del)>/gi, ' ')
          .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])[^>]*>/gi, '\n')
          .replace(/<[^>]+>/g, ' ')
      )
        .replace(/[ \t\r]+/g, ' ')
        .replace(/\n\s*\n+/g, '\n')
        .trim();

      if (cleaned.length < 200) continue;

      if (artNum) {
        const artRegex = new RegExp(`(?:^|\\n)\\s*Art\\.?\\s*${artNum.replace('-', '\\-')}(?:[º°]|\\.|\\s)`, 'i');
        const m = artRegex.exec(cleaned);
        if (m && m.index >= 0) {
          const start = Math.max(0, m.index - 200);
          return { url, text: cleaned.slice(start, start + 5500) };
        }
      }

      // Para consulta da lei inteira (ou quando artigo não foi achado por regex), começa no cabeçalho/Art. 1º
      const bodyStartMatch = cleaned.match(/(?:LEI\s+N[º°]|DECRETO|CONSTITUI[ÇC][ÃA]O|Art\.?\s*1[º°])/i);
      const start = bodyStartMatch?.index ? Math.max(0, bodyStartMatch.index - 80) : 0;
      return { url, text: cleaned.slice(start, start + 9500) };
    } catch {
      // tenta próxima URL candidata
    }
  }
  return null;
}

async function searchDeepSeekWeb(query: string, needContent = false, resultCount = 5): Promise<string | null> {
  const dsKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!dsKey || !query.trim()) return null;
  try {
    const res = await fetch('https://api.deepseek.com/v1/tools/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${dsKey}`,
      },
      body: JSON.stringify({
        query: query.trim().slice(0, 128),
        count: resultCount,
        need_content: needContent,
      }),
      signal: AbortSignal.timeout(needContent ? 12000 : 8000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    if (results.length === 0) return null;
    return results
      .map(
        (r: { title?: string; url?: string; summary?: string; snippet?: string; content?: string }, i: number) =>
          `[${i + 1}] ${r.title || ''} (${r.url || ''})\n${(r.content || r.summary || r.snippet || '').slice(0, 2500)}`
      )
      .join('\n\n');
  } catch {
    return null;
  }
}

async function callDeepSeek(
  userContent: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>,
  jsonMode = false,
  preferPro = false,
  hasImage = false
): Promise<string | null> {
  const dsKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!dsKey) return null;

  // Somente deepseek-flash suporta Vision (imagens); para tarefas jurídicas/questões/resumos (preferPro=true),
  // priorizamos modelo de raciocínio profundo (deepseek-v4-pro / thinking habilitado) para NÃO inventar súmulas nem citar normas canceladas.
  const dsModels = hasImage
    ? ['deepseek-flash']
    : preferPro
    ? ['deepseek-v4-pro', 'deepseek-flash', 'deepseek-chat']
    : ['deepseek-flash', 'deepseek-chat'];

  const systemAccuracyGuard = [
    'Você é um professor jurista e mentor especialista em concursos públicos brasileiros (TRT, FCC, TST, STF, STJ).',
    'REGRA DE RIGOR JURÍDICO ABSOLUTO (VERIFICAÇÃO ANTES DE ESCREVER):',
    '1. NUNCA invente número de Súmula, OJ, Tema, Enunciado ou Artigo de lei.',
    '2. ANTES de citar qualquer Súmula, OJ ou artigo, verifique mentalmente com precisão: (a) se ela realmente existe com esse número; (b) se trata exatamente daquele assunto; (c) se NÃO foi cancelada, superada ou revogada.',
    '3. NUNCA cite Súmula ou OJ cancelada/revogada como regra vigente (se for estritamente relevante mencionar que foi cancelada, avise explicitamente "[CANCELADA]").',
    '4. Se não tiver 100% de certeza absoluta do número exato da Súmula, OJ ou artigo, NÃO chute o número — explique apenas a regra jurídica segura ou cite apenas a lei/princípio confirmado.',
    '5. PROIBIDO "pensar em voz alta" no texto final (nunca escreva dúvidas como "Súmula X? Na verdade..." ou "Súmula X não existe"). O texto entregue ao aluno deve ser 100% revisado, seguro e preciso.',
    'Responda em PT-BR.' + (jsonMode ? ' Retorne apenas JSON válido.' : ''),
  ].join(' ');

  const callStart = Date.now();
  const totalBudgetMs = hasImage ? 42000 : 52000;

  for (let mIdx = 0; mIdx < dsModels.length; mIdx++) {
    const dsModel = dsModels[mIdx];
    const remainingMs = totalBudgetMs - (Date.now() - callStart);
    if (remainingMs < 6000) break;
    // Dá até 38s ao primeiro modelo (Pro) para sobrar margem de fallback dentro do limite de 60s da Vercel
    const perModelTimeout =
      mIdx === 0 && dsModels.length > 1
        ? Math.min(hasImage ? 35000 : preferPro ? 38000 : 24000, remainingMs)
        : remainingMs;
    try {
      const useThinking = preferPro && dsModel === 'deepseek-flash';
      const res = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${dsKey}`,
        },
        body: JSON.stringify({
          model: dsModel,
          messages: [
            {
              role: 'system',
              content: systemAccuracyGuard,
            },
            { role: 'user', content: userContent },
          ],
          temperature: preferPro ? 0.1 : jsonMode ? 0.2 : 0.35,
          max_tokens: preferPro ? 4096 : jsonMode ? 6000 : 4096,
          ...(dsModel === 'deepseek-flash'
            ? { thinking: { type: useThinking ? 'enabled' : 'disabled' } }
            : {}),
          ...(jsonMode && !useThinking ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(perModelTimeout),
      });

      if (!res.ok) {
        continue;
      }
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content === 'string' && content.trim()) {
        return content.trim();
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function callGemini(parts: unknown[], jsonMode = false, useSearch = false, preferPro = false) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Adicione nas variáveis de ambiente da Vercel.'
    );
  }

  const inlineItems = parts
    .filter((p) => typeof p === 'object' && p !== null && 'inlineData' in (p as Record<string, unknown>))
    .map((p) => (p as { inlineData: { mimeType?: string; data?: string } }).inlineData);

  const hasBinary = inlineItems.length > 0;
  const hasNonImageBinary = inlineItems.some((item) => !String(item?.mimeType || '').startsWith('image/'));
  const hasImage = inlineItems.some((item) => String(item?.mimeType || '').startsWith('image/'));

  // DeepSeek cuida de texto E imagens (via deepseek-flash Vision); apenas PDFs ou Google Search ficam no Gemini.
  if (!hasNonImageBinary && !useSearch && process.env.DEEPSEEK_API_KEY?.trim()) {
    if (hasImage) {
      const dsParts: Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }> = [];
      for (const p of parts) {
        if (typeof p === 'object' && p !== null && 'text' in (p as Record<string, unknown>)) {
          const txt = String((p as { text?: unknown }).text || '').trim();
          if (txt) dsParts.push({ type: 'text', text: txt });
        } else if (typeof p === 'object' && p !== null && 'inlineData' in (p as Record<string, unknown>)) {
          const inl = (p as { inlineData: { mimeType?: string; data?: string } }).inlineData;
          if (inl?.data && String(inl.mimeType || '').startsWith('image/')) {
            dsParts.push({
              type: 'image_url',
              image_url: { url: `data:${inl.mimeType};base64,${inl.data}` },
            });
          }
        }
      }
      if (dsParts.length > 0) {
        const dsResult = await callDeepSeek(dsParts, jsonMode, false, true);
        if (dsResult) return dsResult;
      }
    } else {
      const promptText = parts
        .map((p) => (typeof p === 'object' && p !== null && 'text' in (p as Record<string, unknown>) ? String((p as { text?: unknown }).text || '') : ''))
        .filter(Boolean)
        .join('\n\n');
      if (promptText.trim()) {
        const dsResult = await callDeepSeek(promptText, jsonMode, preferPro, false);
        if (dsResult) return dsResult;
      }
    }
  }

  const timeoutMs = hasBinary ? 45000 : 25000;

  // Usa SOMENTE modelos Flash confirmados como ativos na conta (evita 404 NotFound!)
  const discovered = await discoverActiveFlashModels(apiKey);
  const baseList = (discovered.length > 0 ? discovered : PREFERRED_MODELS).slice(0, 4);
  const firstLite = baseList.find((m) => m.includes('lite')) || baseList[0];
  // Tenta o primeiro Flash Lite até 2x em caso de 503, depois os demais Flash ativos
  const modelsQueue = [firstLite, firstLite, ...baseList.filter((m) => m !== firstLite)];

  let lastError = 'Os servidores do Gemini estão temporariamente ocupados. Tente novamente em alguns segundos.';
  const triedSummary: string[] = [];
  const skippedModels = new Set<string>();

  for (const model of modelsQueue) {
    if (skippedModels.has(model)) continue;
    const alreadyTried = triedSummary.some((s) => s.startsWith(`${model} (`));
    if (alreadyTried) {
      await new Promise((r) => setTimeout(r, 2000));
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const genConfig: Record<string, unknown> =
      jsonMode && !useSearch
        ? { responseMimeType: 'application/json', temperature: 0.15, maxOutputTokens: 8192 }
        : { temperature: 0.3, maxOutputTokens: 8192 };

    if (model.startsWith('gemini-2.5')) {
      genConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const body: Record<string, unknown> = {
      contents: [{ role: 'user', parts }],
      generationConfig: genConfig,
    };

    if (useSearch) {
      body.tools = [{ googleSearch: {} }];
    }

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      lastError = `O Gemini (${model}) demorou mais que o esperado. Tente novamente.`;
      continue;
    }

    if (res.ok) {
      const data = await res.json();
      const candidateParts = data?.candidates?.[0]?.content?.parts || [];
      const text = candidateParts.map((p: { text?: string }) => p.text || '').join('\n').trim();
      if (text) return text;
      lastError = `Resposta vazia do modelo ${model}. Tente novamente.`;
    } else {
      const errData = await res.json().catch(() => ({}));
      const rawMsg = String(errData?.error?.message || `HTTP ${res.status}`);
      const isModelUnavailable =
        res.status === 404 ||
        rawMsg.toLowerCase().includes('no longer available') ||
        rawMsg.toLowerCase().includes('not found');

      if (isModelUnavailable) {
        skippedModels.add(model);
        triedSummary.push(`${model} (indisponível)`);
        lastError = `${model}: ${rawMsg}`;
        continue;
      }

      if (res.status === 503 || res.status === 429) {
        const isZeroLimit = rawMsg.includes('limit: 0');
        if (isZeroLimit || res.status === 429) {
          skippedModels.add(model); // Não repete modelo sem cota ou com 429
        }
        triedSummary.push(`${model} (${res.status})`);
        if (!isZeroLimit) {
          lastError = `Servidores gratuitos do Google ocupados agora (${triedSummary.join(', ')}). Aguarde alguns segundos e tente novamente.`;
        }
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }

      lastError = `${model} (${res.status}): ${rawMsg}`;
      if ((res.status === 400 || res.status === 403) && !rawMsg.toLowerCase().includes('model')) {
        throw new Error(lastError);
      }
    }
  }

  throw new Error(lastError);
}

function extractJsonObject(raw: string) {
  const cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  const candidate = start !== -1 && end > start ? cleaned.slice(start, end + 1) : start !== -1 ? cleaned.slice(start) : cleaned;
  try {
    return JSON.parse(candidate);
  } catch {
    const basic = candidate
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u0000-\u0019]+/g, ' ');
    try {
      return JSON.parse(basic);
    } catch {
      // Recupera JSON truncado fechando string aberta e colchetes/chaves pendentes
      let inStr = false;
      let esc = false;
      const stack: string[] = [];
      for (let i = 0; i < basic.length; i++) {
        const ch = basic[i];
        if (esc) {
          esc = false;
          continue;
        }
        if (ch === '\\' && inStr) {
          esc = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          continue;
        }
        if (!inStr) {
          if (ch === '{') stack.push('}');
          else if (ch === '[') stack.push(']');
          else if ((ch === '}' || ch === ']') && stack.length > 0 && stack[stack.length - 1] === ch) {
            stack.pop();
          }
        }
      }
      let fixed = basic;
      if (inStr) fixed += '"';
      fixed = fixed.replace(/,\s*$/, '').replace(/:\s*$/, ': null');
      while (stack.length > 0) {
        fixed = fixed.replace(/,\s*$/, '') + stack.pop();
      }
      return JSON.parse(fixed);
    }
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { action } = body;

    if (action === 'list_edital_roles') {
      const { pdfBase64, pdfText = '', mimeType = 'application/pdf' } = body;
      const parts: unknown[] = [
        {
          text: `Analise este edital de concurso público brasileiro e identifique o órgão, TODOS os cargos disponíveis e, JÁ NESTA MESMA LEITURA, extraia as informações, MATÉRIAS e TÓPICOS de cada cargo para que o usuário não precise esperar uma segunda leitura.
REGRAS RÍGIDAS:
- NUNCA agrupe ou escreva "Diversos Cargos", "Vários Cargos" ou "Todos os cargos".
- Liste CADA cargo individualmente pelo nome exato que aparece no edital (ex: "Agente Legislativo", "Analista Administrativo", "Técnico em Informática").
- Se o edital for de apenas 1 cargo, retorne um array com esse 1 cargo.
- REGRA CRÍTICA SOBRE MATÉRIAS vs CATEGORIAS: "Conhecimentos Básicos", "Conhecimentos Gerais" e "Conhecimentos Específicos" são APENAS o campo "category" — JAMAIS crie uma matéria com name = "Conhecimentos Específicos", "Conhecimentos Básicos" ou "Conhecimentos Gerais"! Dentro da seção de Conhecimentos Específicos, separe CADA disciplina real como uma matéria própria (ex: "Direito do Trabalho", "Direito Processual do Trabalho", "Conhecimentos Bancários") com category: "Conhecimentos Específicos", e coloque os itens numerados de cada disciplina em "topics".
- Se o edital tiver ATÉ 3 cargos, preencha "roles_details" completo para cada um (salário, vale-alimentação, carga horária, data da prova, weight, exam_questions e TODAS as matérias com seus TÓPICOS).
- Se o edital tiver 4 OU MAIS cargos, liste TODOS os cargos em "roles" e retorne "roles_details": [] para evitar truncamento (os detalhes do cargo escolhido serão extraídos na etapa seguinte).
- Não invente valores que não estejam no PDF — deixe "" se não encontrar.

Retorne SOMENTE um JSON válido neste formato:
{
  "name": "Nome do concurso / órgão (ex: Câmara Municipal de Governador Valadares - MG)",
  "icon": "Um emoji adequado (ex: 🏛️, ⚖️, 🚔, 🏦)",
  "status_text": "Status resumido (ex: Edital publicado)",
  "exam_date": "YYYY-MM-DD se constar no edital, ou null",
  "roles": ["Cargo 1", "Cargo 2"],
  "roles_details": [
    {
      "role_title": "Cargo 1",
      "salary_base": "R$ 3.500,00 ou vazio",
      "vale_alimentacao": "R$ 800,00 ou vazio",
      "workload": "40h ou vazio",
      "exam_date": "YYYY-MM-DD ou vazio",
      "extras": "Resumo curto de benefícios/etapas ou vazio",
      "subjects": [
        {
          "name": "Língua Portuguesa",
          "category": "Básica",
          "hours_target": 2,
          "weight": 1,
          "exam_questions": null,
          "topics": ["Compreensão e interpretação de textos", "Ortografia oficial", "Acentuação gráfica"]
        }
      ]
    }
  ]
}`,
        },
      ];

      if (pdfText && String(pdfText).trim()) {
        parts.push({ text: `TEXTO DO EDITAL:\n${String(pdfText).slice(0, 48000)}` });
      } else if (pdfBase64) {
        parts.push({ inlineData: { mimeType, data: pdfBase64 } });
      }

      const raw = await callGemini(parts, true, false);
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'extract_role_details') {
      const { pdfBase64, pdfText = '', mimeType = 'application/pdf', roleTitle, organName } = body;
      const parts: unknown[] = [
        {
          text: `Neste edital de "${organName}", foque EXCLUSIVAMENTE no cargo "${roleTitle}".
Extraia o salário base exato deste cargo, vale-alimentação/auxílios, carga horária semanal, data da prova e TODAS as matérias e tópicos do conteúdo programático que caem especificamente para "${roleTitle}" (Conhecimentos Gerais/Básicos + Conhecimentos Específicos deste cargo).
Não invente valores que não estejam no PDF — deixe "" se não encontrar.
- REGRA CRÍTICA SOBRE MATÉRIAS vs CATEGORIAS: "Conhecimentos Básicos", "Conhecimentos Gerais" e "Conhecimentos Específicos" são APENAS o campo "category" — JAMAIS crie uma matéria com name = "Conhecimentos Específicos", "Conhecimentos Básicos" ou "Conhecimentos Gerais"! Dentro da seção de Conhecimentos Específicos, separe CADA disciplina real como uma matéria própria (ex: "Direito do Trabalho", "Direito Processual do Trabalho", "Conhecimentos Bancários") com category: "Conhecimentos Específicos", e coloque os itens numerados de cada disciplina em "topics".

Retorne SOMENTE um JSON válido neste formato:
{
  "salary_base": "Ex: R$ 4.108,68 (ou '' se não constar)",
  "vale_alimentacao": "Ex: R$ 800,00 (ou '' se não constar)",
  "workload": "Ex: 30h/sem ou 40h/sem (ou '')",
  "extras": "Principais benefícios em 1 linha curta (ou '')",
  "exam_date": "YYYY-MM-DD se constar, ou null",
  "status_text": "Status resumido",
  "subjects": [
    {
      "name": "Nome da Matéria",
      "category": "Conhecimentos Gerais ou Conhecimentos Específicos",
      "weight": 1,
      "exam_questions": null,
      "topics": ["Tópico 1 limpo", "Tópico 2 limpo"]
    }
  ]
}`,
        },
      ];

      if (pdfText && String(pdfText).trim()) {
        parts.push({ text: `TEXTO DO EDITAL:\n${String(pdfText).slice(0, 48000)}` });
      } else if (pdfBase64) {
        parts.push({ inlineData: { mimeType, data: pdfBase64 } });
      }

      const raw = await callGemini(parts, true, false);
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    // Conciliar 2 ou mais editais: Núcleo Comum unificado + Módulos Exclusivos separados
    if (action === 'reconcile_editais') {
      const { editais } = body;
      const raw = await callGemini(
        [
          {
            text: `Você recebeu ${editais.length} editais de concursos públicos que o aluno quer conciliar juntos (exatamente como um plano unificado):
${JSON.stringify(editais, null, 2)}

Sua tarefa é cruzar todas as matérias e tópicos desses editais:
1. O que for comum entre 2 ou mais editais (ex: Língua Portuguesa, Raciocínio Lógico, Informática, Direito Constitucional/Administrativo) deve ser UNIFICADO sem duplicar tópicos, com category = "Núcleo Comum (Conciliável)" e nome terminado com " (Comum)".
2. O que for específico ou exclusivo de apenas um edital/cargo (ex: Legislação Municipal de GV, Regimento Interno da Câmara, etc.) deve ficar separado com category = "Exclusivo: <Nome curto do Órgão>" e nome claro indicando o edital.

Retorne SOMENTE um JSON válido neste formato:
{
  "combined_name": "Nome curto unificado (ex: TRT-MG + Câmara GV)",
  "combined_role": "Cargos conciliados separados por +",
  "subjects": [
    {
      "name": "Língua Portuguesa (Comum)",
      "category": "Núcleo Comum (Conciliável)",
      "topics": ["Tópico 1", "Tópico 2"]
    },
    {
      "name": "Legislação Municipal (Câmara GV)",
      "category": "Exclusivo: Câmara GV",
      "topics": ["Tópico específico 1"]
    }
  ]
}`,
          },
        ],
        true,
        false
      , true);
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'enrich_edital') {
      const { organName, roleTitle, includeSyllabus = false } = body;
      const [webInfo, webSyllabus] = await Promise.all([
        searchDeepSeekWeb(
          `${organName} ${roleTitle} concurso salario vale alimentacao edital`,
          false,
          4
        ),
        includeSyllabus
          ? searchDeepSeekWeb(
              `${organName} ${roleTitle} conteudo programatico materias disciplinas edital`,
              true,
              5
            )
          : Promise.resolve(''),
      ]);
      const combinedWeb = [webInfo, webSyllabus].filter(Boolean).join('\n\n--- CONTEÚDO PROGRAMÁTICO ---\n');
      if (process.env.DEEPSEEK_API_KEY?.trim()) {
        const dsPrompt = `Com base nos resultados de busca abaixo (e no seu conhecimento sobre editais oficiais brasileiros quando complementar) sobre o concurso "${organName}" para o cargo "${roleTitle}", extraia remuneração inicial / salário base, vale-alimentação, jornada semanal, principais benefícios, situação atual, data de prova${includeSyllabus ? ' e TODAS as matérias e tópicos do conteúdo programático deste cargo' : ''}.
${includeSyllabus ? `
REGRA CRÍTICA SOBRE MATÉRIAS:
- Separe CADA disciplina real (ex: "Língua Portuguesa", "Língua Inglesa", "Matemática Financeira", "Conhecimentos Bancários", "Direito do Trabalho") — JAMAIS crie uma matéria chamada "Conhecimentos Específicos" ou "Conhecimentos Básicos" (use isso apenas em "category").
- Inclua os tópicos principais de cada matéria em "topics".` : ''}

${combinedWeb ? `RESULTADOS DA WEB:
${combinedWeb.slice(0, 12000)}
` : ''}
Responda SOMENTE com um JSON válido neste formato exato:
{
  "salary_base": "Ex: R$ 9.776,71 (ou '' se não encontrar)",
  "vale_alimentacao": "Ex: R$ 1.860,51 (ou '' se não encontrar)",
  "workload": "Ex: 40h/sem (ou '' se não encontrar)",
  "extras": "Principais benefícios em 1 linha curta",
  "status_text": "Situação atual resumida (ex: Edital publicado / Anterior)",
  "exam_date": "YYYY-MM-DD se houver data marcada, ou null"${includeSyllabus ? `,
  "subjects": [
    {
      "name": "Língua Portuguesa",
      "category": "Conhecimentos Básicos",
      "hours_target": 2,
      "weight": 1,
      "exam_questions": null,
      "topics": ["Compreensão e interpretação de textos", "Ortografia", "Sintaxe"]
    }
  ]` : ''}
}`;
        const dsRaw = await callDeepSeek(dsPrompt, true, false, false);
        if (dsRaw) {
          const parsed = extractJsonObject(dsRaw);
          return NextResponse.json({ ok: true, data: parsed });
        }
      }

      const raw = await callGemini(
        [
          {
            text: `Pesquise informações atuais e oficiais sobre o concurso "${organName}" para o cargo "${roleTitle}" no Brasil (remuneração inicial / salário base, vale-alimentação, jornada semanal, principais benefícios, situação atual do concurso e possível data de prova se houver).
Responda SOMENTE com um JSON válido neste formato exato (sem markdown):
{
  "salary_base": "Ex: R$ 9.776,71 (ou '' se não encontrar)",
  "vale_alimentacao": "Ex: R$ 1.860,51 (ou '' se não encontrar)",
  "workload": "Ex: 40h/sem (ou '' se não encontrar)",
  "extras": "Principais benefícios em 1 linha curta",
  "status_text": "Situação atual resumida (ex: Edital previsto para 2027 / Autorizado / Publicado)",
  "exam_date": "YYYY-MM-DD se já houver data marcada, ou null"
}`,
          },
        ],
        false,
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'complete_flashcard') {
      const { front = '', back = '', subjectName = '', topicTitle = '', profileName = '' } = body;
      if (!front || !String(front).trim()) {
        return NextResponse.json({ error: 'Digite a pergunta/frente do flashcard.' }, { status: 400 });
      }
      const cleanF = String(front).trim();
      const cleanB = String(back || '').trim();
      const ctx = [profileName, subjectName, topicTitle].filter(Boolean).join(' · ');

      const prompt = cleanB
        ? `Corrija erros de digitação, acentuação e clareza deste flashcard (${ctx || 'concursos'}).
Frente: "${cleanF}"
Verso: "${cleanB}"
Retorne SOMENTE JSON válido:
{"corrected_front":"...","corrected_back":"..."}`
        : `Corrija erros de digitação, acentuação e pontuação da pergunta abaixo (${ctx || 'concursos'}) em "corrected_front", e escreva uma resposta curta, precisa e de alta retenção para prova (1 a 3 frases objetivas, citando artigo/regra se houver) em "corrected_back".
Pergunta digitada: "${cleanF}"
Retorne SOMENTE JSON válido:
{"corrected_front":"...","corrected_back":"..."}`;

      const raw = await callGemini([{ text: prompt }], true, false, false);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'generate_study_curriculum') {
      const { goalText = '', studyModeLabel = 'Estudo Livre' } = body;
      if (!goalText || !String(goalText).trim()) {
        return NextResponse.json({ error: 'Descreva o que você quer estudar.' }, { status: 400 });
      }
      const prompt = `Você é um designer pedagógico especialista em criar currículos completos e progressivos (${studyModeLabel}).
O estudante pediu: "${String(goalText).trim()}".

Monte um currículo organizado por MATÉRIAS (ou blocos temáticos) e, dentro de cada matéria, liste os TÓPICOS em ordem lógica/cronológica do início (básico/origem) até o avançado/atual (ex: em História, começar na Pré-História até Mundo Contemporâneo; em Política/Economia, começar pelos fundamentos até temas atuais).
Se o usuário pediu apenas 1 tema (ex: só História), crie os grandes módulos como matérias ou 1-3 matérias bem divididas; se pediu vários temas (ex: História Geral, História do Brasil, Política, Economia), crie 1 matéria para cada tema com 6 a 12 tópicos progressivos cada.

Retorne SOMENTE JSON válido:
{
  "title": "Nome curto do plano (ex: Política, História & Economia)",
  "subtitle": "Descrição curta do objetivo em 1 linha",
  "subjects": [
    {
      "name": "História Geral",
      "category": "${studyModeLabel}",
      "topics": ["1. Pré-História e Primeiras Civilizações", "2. Antiguidade Clássica (Grécia e Roma)"]
    }
  ]
}`;
      const raw = await callGemini([{ text: prompt }], true, false, false);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'generate_flashcards') {
      const { subjectName, topicTitle, profileName, count = 5 } = body;
      const raw = await callGemini(
        [
          {
            text: `Você é um professor especialista em concursos públicos (${profileName}). Crie ${count} flashcards de alta retenção (estilo Anki, diretos e cobrados em prova) sobre o tópico "${topicTitle}" da matéria "${subjectName}".
${STRICT_LEGAL_ACCURACY_RULE}
Retorne SOMENTE um JSON válido neste formato:
{
  "flashcards": [
    {
      "front": "Pergunta objetiva ou conceito-chave para lembrar",
      "back": "Resposta direta, clara e com a pegadinha/regra principal que cai em prova"
    }
  ]
}`,
          },
        ],
        true,
        false,
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'quiz') {
      const { subjectName, topicTitle, profileName } = body;
      const raw = await callGemini(
        [
          {
            text: `Você é um professor especialista em concursos públicos (${profileName}). Crie 5 questões inéditas de múltipla escolha (A, B, C, D) sobre o tópico "${topicTitle}" da matéria "${subjectName}", no estilo das principais bancas (FCC/FGV/Cesgranrio/Cebraspe).
${STRICT_LEGAL_ACCURACY_RULE}
- Confira o gabarito de cada questão passo a passo antes de responder para garantir que há exatamente 1 alternativa incontestavelmente correta e 3 distratores realmente incorretos.
Retorne exatamente um JSON neste formato:
{
  "questions": [
    {
      "statement": "Enunciado completo da questão",
      "options": ["A, false, true) ...", "B) ...", "C) ...", "D) ..."],
      "correctIndex": 0,
      "explanation": "Comentário objetivo explicando por que a alternativa está correta e as outras erradas."
    }
  ]
}`,
          },
        ],
        true,
        false,
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'digitize_error_question') {
      const { imageBase64, mimeType = 'image/png', subjectName = '', skipExplanation = false } = body;
      if (!imageBase64) {
        return NextResponse.json({ error: 'Envie uma imagem para digitalizar.' }, { status: 400 });
      }
      const raw = await callGemini(
        [
          {
            inlineData: {
              mimeType: mimeType,
              data: imageBase64,
            },
          },
          {
            text: `Você é um transcritor especialista em questões de concursos e vestibulares (${subjectName}).
Analise cuidadosamente esta imagem (print ou foto de uma questão) e DIGITALIZE-A completamente em texto estruturado.

Regras:
1. Extraia o cabeçalho se visível (ex: "FGV · 2026 · TRF 2"), ou "" se não houver.
2. Transcreva o enunciado completo de forma limpa e fiel.
3. Extraia TODAS as alternativas (A, B, C, D, E ou C/E para Certo/Errado) sem marcas de certo/errado no texto da opção.
4. Identifique se na imagem aparece qual alternativa o estudante marcou ERRADO (ex: marcada com X vermelho) -> coloque apenas a letra em "user_wrong_answer" (ou "" se não visível).
5. Identifique o GABARITO CORRETO se visível na imagem (ex: marcada em verde / "Opção correta") ou resolva com precisão -> coloque apenas a letra em "correct_answer".
6. ${skipExplanation ? 'NÃO gere explicação nem regra de ouro: retorne "golden_rule": "" e "explanation": "" (o aluno escreverá sua própria explicação ou pedirá depois).' : 'Gere uma "golden_rule" (Regra de Ouro em 1 frase curta) e uma "explanation" (explicação didática do gabarito).'}

Retorne SOMENTE um JSON válido neste formato exato:
{
  "header": "Banca · Ano · Órgão (ou vazio)",
  "statement": "Enunciado completo da questão",
  "options": [
    { "letter": "A", "text": "Texto limpo da alternativa A" },
    { "letter": "B", "text": "Texto limpo da alternativa B" }
  ],
  "user_wrong_answer": "C",
  "correct_answer": "E",
  "golden_rule": "Frase curta para nunca mais errar",
  "explanation": "Explicação objetiva do gabarito e da pegadinha"
}`,
          },
        ],
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'digitize_text_questions') {
      const { rawText, subjectName = '', topicTitle = '' } = body;
      if (!rawText || !String(rawText).trim()) {
        return NextResponse.json({ error: 'Cole o texto com uma ou mais questões.' }, { status: 400 });
      }
      const raw = await callGemini(
        [
          {
            text: `Você é um professor especialista em concursos e provas (${subjectName} — ${topicTitle}).
Transforme o texto abaixo em um quiz estruturado, extraindo TODAS as questões encontradas (pode ser 1 ou várias).
Para cada questão:
- Limpe o enunciado e separe todas as alternativas (A, B, C, D, E ou Certo/Errado com letras C e E).
- Se o gabarito estiver no texto, use-o; se não estiver, resolva com precisão e indique a letra correta em "correct_answer".
- Escreva uma explicação objetiva em "explanation".

TEXTO ENVIADO:
${String(rawText).slice(0, 15000)}

Retorne SOMENTE um JSON válido neste formato exato:
{
  "questions": [
    {
      "header": "Banca · Ano (ou vazio)",
      "statement": "Enunciado limpo da questão",
      "options": [
        { "letter": "A", "text": "Texto da alternativa A" },
        { "letter": "B", "text": "Texto da alternativa B" }
      ],
      "correct_answer": "A",
      "explanation": "Comentário objetivo explicando o gabarito."
    }
  ]
}`,
          },
        ],
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'define_word') {
      const {
        word,
        subjectName = '',
        profileName = '',
        roleTitle = '',
        subjectsContext = '',
        onlySpellCheck = false,
      } = body;
      if (!word || !String(word).trim()) {
        return NextResponse.json({ error: 'Informe uma palavra ou termo.' }, { status: 400 });
      }
      const cleanW = String(word).trim();
      const areaCtx = subjectName
        ? `matéria "${subjectName}"${profileName ? ` (concurso/curso: ${profileName})` : ''}`
        : [
            profileName ? `concurso/curso "${profileName}"` : '',
            roleTitle ? `cargo "${roleTitle}"` : '',
            subjectsContext ? `matérias estudadas: ${subjectsContext}` : '',
          ]
            .filter(Boolean)
            .join(' · ');

      const prompt = onlySpellCheck
        ? `Verifique a grafia e acentuação de "${cleanW}"${
            areaCtx ? ` no contexto de ${areaCtx}` : ''
          }. Se houver erro de digitação ou falta de acento, corrija em "corrected_word"; se já estiver certa, repita igual. JSON: {"corrected_word":"..."}`
        : `Você está ajudando um estudante (${areaCtx || 'concursos públicos e direito/estudos'}).
Termo: "${cleanW}".
REGRAS:
1. Corrija eventuais erros de digitação/acentuação em "corrected_word" (se estiver certa, repita igual).
2. CONTEXTUALIZAÇÃO OBRIGATÓRIA: se o termo tiver outro sentido famoso fora da área do estudante (ex: 'princípio da inércia' na Física vs no Direito), IGNORE o sentido de fora e explique EXCLUSIVAMENTE o significado aplicado à área que o aluno estuda (${subjectName || subjectsContext || profileName || 'estudos'}).
3. Seja MUITO SIMPLES, curto e direto (1 a 2 frases curtas, fácil de memorizar).
JSON:
{"corrected_word":"${cleanW}","meaning":"Significado curto e direto no contexto certo.","example":"Frase curta de exemplo na área ou vazio."}`;

      const raw = await callGemini([{ text: `${prompt}\n${STRICT_LEGAL_ACCURACY_RULE}` }], true, false, false);
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'resolve_law_citation') {
      const { article = '', contextText = '', savedLaws = [] } = body;
      if (!article || !String(article).trim()) {
        return NextResponse.json({ error: 'Informe o artigo.' }, { status: 400 });
      }
      const artClean = String(article).trim();
      const ctxClean = String(contextText || '').slice(0, 1500).trim();
      const lawsList = Array.isArray(savedLaws) ? savedLaws.slice(0, 40).join(', ') : '';
      const prompt = `Você é um especialista em Direito brasileiro.
O estudante clicou na referência "${artClean}" dentro do texto abaixo. Leia TODO o contexto e use seu conhecimento jurídico para identificar EXATAMENTE a qual norma (lei, decreto, decreto-lei, código, constituição, súmula etc.) essa referência pertence.
NUNCA chute "CF/88" se o contexto mencionar outra norma (como Decreto-Lei 200/1967, Lei 8.112/1990, Lei 14.133/2021, CLT, CPC etc.) ou se o conteúdo jurídico for claramente de outra lei.
${lawsList ? `\nNORMAS JÁ SALVAS PELO ALUNO (se corresponder a alguma delas, use exatamente este nome): ${lawsList}\n` : ''}
TEXTO DE CONTEXTO:
${ctxClean || artClean}

Retorne SOMENTE JSON válido:
{
  "lawName": "Nome oficial curto da norma (ex: Decreto-Lei 200/1967, CF/88, Lei 8.112/1990, CLT, CPC)",
  "article": "Referência normalizada (ex: Art. 5º, I)"
}`;
      const raw = await callGemini([{ text: prompt }], true, false, false);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'fetch_law_article') {
      const { article = '', lawHint = '', contextText = '' } = body;
      if (!article || !String(article).trim()) {
        return NextResponse.json({ error: 'Informe o artigo para buscar.' }, { status: 400 });
      }
      const artClean = String(article).trim();
      let lawClean = String(lawHint || '').trim();
      const ctxClean = String(contextText || '').slice(0, 1200).trim();

      if (!lawClean && ctxClean) {
        const idPrompt = `Identifique em 1 linha qual norma brasileira (ex: Decreto-Lei 200/1967, Lei 8.112/1990, CF/88, CLT) contém "${artClean}" no contexto abaixo. Retorne SOMENTE JSON: {"lawName":"..."}.\nCONTEXTO:\n${ctxClean}`;
        try {
          const idRaw = await callGemini([{ text: idPrompt }], true, false, false);
          const idData = extractJsonObject(idRaw) as { lawName?: string };
          if (idData?.lawName) lawClean = String(idData.lawName).trim();
        } catch {
          // ignore
        }
      }

      const isSumulaOrOj = /^(?:s[úu]mula|oj|orienta)/i.test(artClean) || /s[úu]mula|\boj\b/i.test(lawClean);
      const combinedHint = `${artClean} ${lawClean}`.toUpperCase();
      const detectedCourt = /\bTST\b|SDI-?1|SDI-?2|\bSDC\b/.test(combinedHint)
        ? 'TST'
        : /\bSTJ\b/.test(combinedHint)
        ? 'STJ'
        : /\bSTF\b|VINCULANTE/.test(combinedHint)
        ? 'STF'
        : '';

      let webHits: string | null = null;
      if (isSumulaOrOj) {
        // Busca estritamente no tribunal solicitado (NUNCA mistura TST com STJ ou STF!)
        const courtSite =
          detectedCourt === 'TST'
            ? 'site:tst.jus.br'
            : detectedCourt === 'STJ'
            ? 'site:stj.jus.br'
            : detectedCourt === 'STF'
            ? 'site:stf.jus.br'
            : '';
        const exactQuery = `"${artClean}" ${detectedCourt || lawClean} enunciado oficial vigente`.trim();
        const [hitGeneral, hitOfficial] = await Promise.all([
          searchDeepSeekWeb(exactQuery, true, 4),
          courtSite ? searchDeepSeekWeb(`"${artClean}" ${courtSite}`, false, 3) : Promise.resolve(null),
        ]);
        const merged = [hitGeneral, hitOfficial].filter(Boolean).join('\n\n');
        webHits = merged || null;
      } else {
        const directPlanalto = await fetchPlanaltoDirectText(artClean, lawClean);
        if (directPlanalto) {
          webHits = `[FONTE OFICIAL DIRETA DO PLANALTO — ${directPlanalto.url}]\n${directPlanalto.text}`;
        } else {
          const exactTarget = lawClean && !artClean.toLowerCase().includes(lawClean.toLowerCase())
            ? `"${artClean}" "${lawClean}"`
            : `"${artClean}"`;
          const [hitPlanalto, hitGeneral] = await Promise.all([
            searchDeepSeekWeb(`${exactTarget} site:planalto.gov.br`, true, 4),
            searchDeepSeekWeb(`${exactTarget} texto oficial vigente`, true, 3),
          ]);
          const merged = [hitPlanalto, hitGeneral].filter(Boolean).join('\n\n');
          webHits = merged || null;
        }
      }

      const courtGuard = isSumulaOrOj
        ? `\nVERIFICAÇÃO RIGOROSA DE TRIBUNAL E NÚMERO (OBRIGATÓRIO):
- O aluno pediu EXATAMENTE: "${artClean}"${detectedCourt ? ` do tribunal ${detectedCourt}` : lawClean ? ` (${lawClean})` : ''}.
- PROIBIDO retornar súmula de OUTRO tribunal (ex: jamais retornar STJ ou STF se o pedido for TST, e vice-versa).
- PROIBIDO trocar o número da súmula ou colar texto de outra súmula com o rótulo "${artClean}" (ex: Súmula 418 do TST é sobre homologação de acordo, enquanto Súmula 414 do TST é sobre tutela provisória).
- Confira o enunciado exato nas FONTES DA WEB abaixo. Se a súmula estiver CANCELADA, informe claramente "(CANCELADA)" no texto.${STRICT_LEGAL_ACCURACY_RULE}\n`
        : '';

      const prompt = `Você é um assistente jurídico brasileiro especialista em concursos (TRT/FCC). Extraia/forneça o TEXTO OFICIAL LITERAL E COMPLETO do "${artClean}"${
        lawClean ? ` da norma "${lawClean}"` : ''
      } (incluindo caput, parágrafos, incisos e alíneas, formatando cada elemento em sua própria linha para leitura em Lei Seca).${courtGuard}
${ctxClean ? `\nCONTEXTO ONDE FOI CITADO:\n${ctxClean}\n` : ''}${webHits ? `\nFONTES DA WEB (Oficiais/Verificadas):\n${webHits.slice(0, 9800)}\n` : ''}
Retorne SOMENTE JSON válido neste formato:
{
  "lawName": "${lawClean || (detectedCourt ? `Súmulas ${detectedCourt}` : 'Norma identificada')}",
  "title": "${artClean}${lawClean ? ` (${lawClean})` : detectedCourt ? ` (${detectedCourt})` : ''}",
  "rawText": "Texto oficial literal..."
}`;
      const raw = await callGemini([{ text: prompt }], true, false, isSumulaOrOj);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'filter_lei_seca_theme') {
      const { theme = '', items = [] } = body;
      const tClean = String(theme || '').trim();
      if (!tClean || !Array.isArray(items) || items.length === 0) {
        return NextResponse.json({ ok: true, data: { matched_ids: [] } });
      }
      const compactList = items.slice(0, 120).map((it: { id?: string; lawName?: string; title?: string; preview?: string }) => ({
        id: it.id,
        law: it.lawName || '',
        title: it.title || '',
        preview: String(it.preview || '').slice(0, 220),
      }));
      const prompt = `Você é um filtro jurídico inteligente de Lei Seca.
O estudante quer encontrar TODOS os artigos/blocos abaixo relacionados ao tema: "${tClean}".
Considere sinônimos e institutos jurídicos ligados ao tema (ex: "férias" inclui abono pecuniário, período aquisitivo, 1/3 constitucional; "jornada" inclui horas extras, intervalo, banco de horas; "crimes contra o patrimônio" inclui furto, roubo, estelionato; "direitos fundamentais" inclui Art. 5º ao 17 da CF/88).

LISTA DE ARTIGOS SALVOS:
${JSON.stringify(compactList)}

Retorne SOMENTE JSON válido:
{"matched_ids":["id1","id2"]}`;
      const raw = await callGemini([{ text: prompt }], true, false, false);
      const data = extractJsonObject(raw) as { matched_ids?: string[] };
      return NextResponse.json({
        ok: true,
        data: { matched_ids: Array.isArray(data?.matched_ids) ? data.matched_ids : [] },
      });
    }

    if (action === 'format_lei_seca') {
      const { rawText, lawName = '' } = body;
      if (!rawText || !String(rawText).trim()) {
        return NextResponse.json({ error: 'Envie o texto da lei para formatar.' }, { status: 400 });
      }
      const prompt = `Você é um especialista em legislação brasileira e técnica legislativa (LC 95/1998)${lawName ? ` — norma: ${lawName}` : ''}.
Use seu conhecimento jurídico e análise contextual para identificar, limpar e estruturar perfeitamente o texto legal abaixo:
REGRAS RÍGIDAS:
1. NUNCA resuma, parafraseie ou apague artigos, parágrafos, incisos, alíneas ou itens — mantenha 100% do texto legal fiel.
2. Remova apenas lixo de PDF (números de página isolados, cabeçalhos repetidos como 'Consolidação das Leis do Trabalho', 'Presidência da República / Casa Civil', 'Senado Federal'), junte palavras partidas por espaço de PDF (ex: 'Ma ranhão' -> 'Maranhão', 'Pernambu co' -> 'Pernambuco', 'originaria mente' -> 'originariamente'), junte quebras de linha no meio da frase e corrija ordinais quebrados (ex: '1a Região' / '2 a Região' -> '1ª Região' / '2ª Região', '1 o Grau' -> '1º Grau', 'Art. 5 o' -> 'Art. 5º').
3. Reconheça pelo contexto jurídico o que é INÍCIO REAL DE DISPOSITIVO vs CITAÇÃO DENTRO DA FRASE:
   - Se o texto cita "nos termos do art. 5º, inciso II, alínea 'a'..." ou "a alínea 'c' do inciso I do § 4º do art. 12..." no meio de uma frase, NÃO quebre a linha nem transforme isso em bloco separado — mantenha fluindo dentro do dispositivo atual.
   - Se for um artigo real (inclusive com ponto final ou milhar, ex: "Art. 10.", "Art. 22.", "Art. 1.015.", ou "Art." separado do número por quebra de linha), junte "Art. 22." em sua própria nova linha.
4. Respeite RIGOROSAMENTE a hierarquia da lei brasileira, colocando CADA dispositivo real em sua própria linha:
   - Caput: cada 'Art. Xº' / 'Art. X.' em nova linha
   - Parágrafos: cada '§ Xº' ou 'Parágrafo único.' em nova linha
   - Incisos (algarismos romanos): cada 'I -', 'II -', 'III -'... em nova linha
   - Alíneas (letras minúsculas): cada 'a)', 'b)', 'c)'... em nova linha
   - Itens (algarismos arábicos): cada '1)', '2)', '3)' ou '1.', '2.', '3.'... em nova linha (NUNCA confunda número de artigo 'Art. 22.' com item '22.')
5. Retorne APENAS o texto legal formatado, sem comentários extras ou markdown.

TEXTO:
${String(rawText).slice(0, 12000)}`;

      const formattedText = await callGemini([{ text: prompt }], false, false, false);
      return NextResponse.json({ ok: true, data: { formattedText: formattedText.trim() } });
    }

    if (action === 'search_jurisprudencia_web') {
      const {
        theme = '',
        tribunal = 'ALL',
        tipo = 'ALL',
        subjectNames = [],
      } = body;
      const cleanTheme = String(theme).trim();
      if (!cleanTheme) {
        return NextResponse.json({ error: 'Digite um tema para pesquisar (ex: férias, horas extras, terceirização).' }, { status: 400 });
      }

      const tribHint = tribunal && tribunal !== 'ALL' ? String(tribunal) : 'TST STF STJ';
      const tipoHint = tipo && tipo !== 'ALL' ? String(tipo) : 'Súmula OR "Orientação Jurisprudencial" OR OJ';
      const webQuery = `${cleanTheme} ${tipoHint} ${tribHint} jurisprudencia vigente`;
      const webSnippets = await searchDeepSeekWeb(webQuery, true, 6);

      const subjectsHint =
        Array.isArray(subjectNames) && subjectNames.length > 0
          ? `Matérias do edital disponíveis: ${subjectNames.join(', ')}.`
          : '';

      const prompt = `Você é um pesquisador jurídico especialista em concursos de Tribunais (TRT, banca FCC).
O estudante quer encontrar as principais Súmulas, Súmulas Vinculantes, OJs (SDI-1, SDI-2, SDC) ou Teses oficiais sobre o tema: "${cleanTheme}".
${tribunal !== 'ALL' ? `Filtre prioritariamente pelo tribunal: ${tribunal}.` : 'Priorize TST (Súmulas e OJs), STF (Súmulas Vinculantes e Súmulas) e STJ conforme o tema.'}
${tipo !== 'ALL' ? `Priorize o tipo: ${tipo}.` : ''}
${subjectsHint}

${webSnippets ? `RESULTADOS REAIS DA WEB (use como fonte primária para conferir números, vigência e redação oficial):
${webSnippets.slice(0, 9000)}
` : ''}
${STRICT_LEGAL_ACCURACY_RULE}
REGRAS ESPECÍFICAS PARA ESTA BUSCA:
1. Retorne entre 4 e 10 enunciados REAIS e mais cobrados em prova sobre "${cleanTheme}".
2. Reproduza o texto oficial LITERAL de cada enunciado (sem resumir ou parafrasear).
3. Se uma súmula/OJ muito famosa sobre esse tema foi CANCELADA ou declarada inconstitucional (ex: Súmula 450 do TST na ADPF 501), você pode marcá-la com "status": "cancelada" e explicar em "data_status", ou focar nas vigentes — NUNCA marque uma cancelada/superada como "vigente".
4. Para cada item, escolha tribunal ("TST", "STF" ou "STJ") e tipo exato entre: "Súmula", "Súmula Vinculante", "OJ SDI-1", "OJ SDI-1 Transitória", "OJ SDI-2", "OJ SDC", "Precedente Normativo", "Tese RG", "Tese Repetitivo".

Retorne SOMENTE JSON válido neste formato exato:
{
  "items": [
    {
      "tribunal": "TST",
      "tipo": "Súmula",
      "numero": "81",
      "texto": "Texto oficial literal completo do enunciado...",
      "status": "vigente",
      "data_status": "",
      "suggestedSubjectName": "Nome exato da matéria do edital (ou vazio)",
      "artigos_relacionados": ["CLT art. 137"],
      "fonte": "URL ou fonte oficial consultada"
    }
  ]
}`;

      // Se temos snippets da busca web do DeepSeek, usa raciocínio profundo (preferPro=true); caso contrário usa Google Search grounding (useSearch=true)
      const raw = await callGemini([{ text: prompt }], true, !webSnippets, true);
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'enrich_jurisprudencia') {
      const {
        tribunal = 'TST',
        tipo = 'Súmula',
        numero = '',
        texto = '',
        subjectNames = [],
        mode = 'full', // 'full' | 'flashcards'
      } = body;
      if (!String(texto).trim()) {
        return NextResponse.json({ error: 'Envie o texto do enunciado.' }, { status: 400 });
      }
      const subjectsHint =
        Array.isArray(subjectNames) && subjectNames.length > 0
          ? `Matérias disponíveis no edital do aluno: ${subjectNames.join(', ')}.`
          : '';

      const prompt = `Você é um especialista em jurisprudência trabalhista e tribunais superiores para concursos da banca FCC (TRT).
REGRA ABSOLUTA E INVIOLÁVEL SOBRE O TEXTO DO ENUNCIADO:
"Copie o texto exatamente como está, sem alterar nenhuma palavra, pontuação ou numeração."
Você só pode inserir quebras de linha para organizar visualmente parágrafos ou itens romanos (I -, II -, III -), mantendo TODAS as palavras, letras, acentos e pontuações 100% idênticos ao original.

${subjectsHint}

Enunciado: ${tipo} ${numero} - ${tribunal}
TEXTO ORIGINAL:
${String(texto).slice(0, 6000)}

Retorne APENAS um JSON válido no formato:
{
  "suggestedSubjectName": "nome exato de uma das matérias disponíveis (ou string vazia se nenhuma servir)",
  "relatedArticles": ["ex: CLT art. 59", "ex: CF art. 7º"],
  "formattedText": "cópia 100% literal do TEXTO ORIGINAL, podendo apenas ajustar quebras de linha entre itens/parágrafos",
  "flashcards": [
    {
      "front": "Pergunta objetiva estilo FCC testando palavra-chave ou exceção deste enunciado (${tipo} ${numero} - ${tribunal})",
      "back": "Resposta direta baseada estritamente no enunciado literal"
    }
  ]
}
Gere ${mode === 'flashcards' ? '2 a 3 flashcards cirúrgicos focados nas palavras-chave que a FCC costuma trocar' : '1 a 2 flashcards focados em palavras-chave do enunciado'}.`;

      const rawResp = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(rawResp);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'classify_jurisprudencia') {
      const {
        tribunal = 'TST',
        tipo = 'Súmula',
        numero = '',
        ementa = '',
        texto = '',
        subjectNames = [],
      } = body;
      if (!String(texto).trim()) {
        return NextResponse.json({ error: 'O enunciado literal está vazio. Cole o texto primeiro.' }, { status: 400 });
      }
      const subjectsHint =
        Array.isArray(subjectNames) && subjectNames.length > 0
          ? `Matérias do edital do aluno: ${subjectNames.join(', ')}.`
          : '';

      const prompt = `Você é um classificador jurídico rigoroso para concursos de Técnico Judiciário (TRT / banca FCC).
REGRAS INVIOLÁVEIS:
1. NUNCA altere, reescreva, resuma nem invente o enunciado. Você deve apenas CLASSIFICAR e SUGERIR vínculos.
2. NUNCA invente números de processo, julgados ou informativos.
3. Só sugira status "cancelada" ou "alterada" se houver indício claro no próprio texto fornecido; caso contrário, sugira "vigente".
${subjectsHint}

Item: ${tipo} ${numero} - ${tribunal}
${ementa ? `Ementa: ${String(ementa).slice(0, 500)}
` : ''}ENUNCIADO LITERAL:
${String(texto).slice(0, 6000)}

Retorne APENAS JSON válido:
{
  "suggestedSubjectName": "nome exato de uma das matérias do edital (ou string vazia)",
  "assunto": "assunto macro (ex: Contrato de trabalho, Prescrição, Competência)",
  "tema": "tema específico curto (ex: Administração pública indireta, FGTS, Honorários)",
  "tese": "1 frase curta e objetiva com a ideia central do enunciado",
  "status": "vigente" | "cancelada" | "alterada",
  "relatedArticles": ["ex: CLT art. 477", "ex: CF/88 art. 37, II"]
}`;

      const rawResp = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(rawResp);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'generate_jurisprudencia_comment') {
      const {
        tribunal = 'TST',
        tipo = 'Súmula',
        numero = '',
        ementa = '',
        texto = '',
        origem = '',
      } = body;
      if (!String(texto).trim()) {
        return NextResponse.json({ error: 'Cole o enunciado literal antes de gerar o comentário.' }, { status: 400 });
      }
      const prompt = `Você é um professor de concursos públicos especialista na banca FCC (TRT – Técnico Judiciário Área Administrativa).
Com base EXCLUSIVAMENTE no enunciado abaixo, redija um COMENTÁRIO didático para ajudar o aluno a entender e acertar questões de prova.

REGRAS ABSOLUTAS E INVIOLÁVEIS:
1. NUNCA altere, reescreva nem invente o texto do enunciado.
2. NUNCA invente números de processo, RE, REsp, RR, ADI, ADPF, informativos ou datas que não estejam no texto enviado.
3. NÃO preencha nem sugira campo de origem se o aluno não informou.
4. Estruture o comentário usando exatamente estas seções em texto com **negrito** e quebras de linha:
**Explicando:**
(explicação simples e direta do que a regra significa na prática)

**Caso hipotético:**
(um exemplo prático curto, realista, estilo questão da FCC, aplicando exatamente a regra do enunciado)

**Pegadinha da banca:**
(o que a FCC costuma trocar ou confundir nesse enunciado: prazo, exceção, palavra-chave como "apenas", "salvo", "vedado", etc.)

Item: ${tipo} ${numero} - ${tribunal}${origem ? ` (Origem informada pelo aluno: ${String(origem).slice(0, 120)})` : ''}
${ementa ? `Ementa: ${String(ementa).slice(0, 500)}
` : ''}ENUNCIADO LITERAL:
${String(texto).slice(0, 6000)}

Retorne APENAS JSON válido:
{
  "tese": "1 frase objetiva resumindo a ideia central",
  "comentario": "**Explicando:**\n...\n\n**Caso hipotético:**\n...\n\n**Pegadinha da banca:**\n..."
}`;

      const rawResp = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(rawResp);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'generate_jurisprudencia_study_items') {
      const {
        tribunal = 'TST',
        tipo = 'Súmula',
        numero = '',
        ementa = '',
        texto = '',
        comentario = '',
      } = body;
      if (!String(texto).trim()) {
        return NextResponse.json({ error: 'Enunciado vazio.' }, { status: 400 });
      }
      const prompt = `Você é um examinador da banca FCC preparando material de revisão ativa para TRT (Técnico Judiciário – Área Administrativa).
REGRAS RÍGIDAS:
1. NUNCA altere o sentido nem invente regras fora do enunciado literal fornecido.
2. Para os flashcards de LACUNA ("cloze"), use um trecho literal do enunciado substituindo 1 ou 2 expressões-chave por "___", e coloque no verso a expressão exata + breve justificativa.
3. Para as questões CERTO/ERRADO estilo FCC, use o enunciado literal e, se houver um "Caso hipotético" no comentário fornecido abaixo, crie pelo menos 1 questão baseada nesse caso hipotético.

Item: ${tipo} ${numero} - ${tribunal}
${ementa ? `Ementa: ${String(ementa).slice(0, 400)}
` : ''}ENUNCIADO LITERAL:
${String(texto).slice(0, 5000)}
${comentario ? `
COMENTÁRIO / CASO HIPOTÉTICO DO ALUNO:
${String(comentario).slice(0, 3000)}` : ''}

Retorne APENAS JSON válido:
{
  "clozeFlashcards": [
    {
      "front": "[${tipo} ${numero} - ${tribunal}] Complete a lacuna: ...",
      "back": "Palavra/expressão exata + explicação curta"
    }
  ],
  "trueFalseQuestions": [
    {
      "statement": "Afirmativa ou mini-caso estilo FCC para julgar Certo ou Errado",
      "isCorrect": true,
      "justification": "Justificativa objetiva citando o ${tipo} ${numero} - ${tribunal}"
    }
  ]
}
Gere exatamente 2 flashcards de lacuna e 2 questões Certo/Errado (1 certa e 1 errada, trocando uma pegadinha típica da FCC).`;

      const rawResp = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(rawResp);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'parse_jurisprudencia_ai') {
      const { rawText = '', subjectNames = [] } = body;
      if (!String(rawText).trim()) {
        return NextResponse.json({ error: 'Cole o texto da(s) súmula(s) ou OJ(s) primeiro.' }, { status: 400 });
      }
      const subjectsHint =
        Array.isArray(subjectNames) && subjectNames.length > 0
          ? `Matérias do edital do aluno: ${subjectNames.join(', ')}.`
          : '';

      const prompt = `Você é um extrator ultra-preciso de jurisprudência brasileira (TST, STF e STJ).
O aluno colou um texto bruto contendo 1 ou mais Súmulas, Súmulas Vinculantes, OJs (SDI-1, SDI-2, SDC), Precedentes Normativos ou Teses.
Sua tarefa é APENAS identificar e separar os metadados de cada item (tribunal, tipo, número, ementa em maiúsculas se houver, status, data/resolução, matéria sugerida, artigos citados) mantendo o ENUNCIADO 100% LITERAL.

REGRAS ABSOLUTAS:
1. NUNCA reescreva, resuma, complete nem corrija o texto do enunciado. Copie o enunciado EXATAMENTE como está no texto colado.
2. Se houver um título/ementa em MAIÚSCULAS no início (ex: "ADMINISTRAÇÃO PÚBLICA INDIRETA..."), coloque-o em "ementa" e o restante literal em "texto".
3. Só marque status "cancelada" ou "alterada" se estiver explícito no texto colado; caso contrário use "vigente".
4. Se o tribunal não aparecer no texto, use "TST" apenas se for OJ ou assunto claramente trabalhista (CLT/TST), "STF" se for Súmula Vinculante, ou deixe vazio se realmente não der para identificar.
${subjectsHint}

TEXTO COLADO PELO ALUNO:
${String(rawText).slice(0, 14000)}

Retorne APENAS JSON válido no formato:
{
  "items": [
    {
      "tribunal": "TST" | "STF" | "STJ",
      "tipo": "Súmula" | "Súmula Vinculante" | "OJ SDI-1" | "OJ SDI-1 Transitória" | "OJ SDI-2" | "OJ SDC" | "Precedente Normativo" | "Tese RG" | "Tese Repetitivo",
      "numero": "apenas o número/código, ex: 430, 331, 191",
      "ementa": "trecho em maiúsculas se houver, ou string vazia",
      "texto": "enunciado 100% literal copiado do texto colado",
      "origem": "ex: TST – Súmula 430 (apenas se explícito no texto, senão vazio)",
      "status": "vigente" | "cancelada" | "alterada",
      "data_status": "resolução/ano se constar no texto, senão vazio",
      "suggestedSubjectName": "nome exato de uma das matérias do edital se aplicável, senão vazio",
      "artigos_relacionados": ["ex: CLT art. 477", "ex: CF/88 art. 37, II"]
    }
  ]
}`;

      const rawResp = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(rawResp);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'audit_jurisprudencia_vigencia') {
      const { items = [] } = body;
      if (!Array.isArray(items) || items.length === 0) {
        return NextResponse.json({ error: 'Nenhum enunciado enviado para verificação.' }, { status: 400 });
      }
      const listText = items
        .slice(0, 60)
        .map(
          (
            it: {
              id?: string;
              tribunal?: string;
              tipo?: string;
              numero?: string;
              status?: string;
              texto?: string;
            },
            idx: number
          ) =>
            `${idx + 1}. [ID:${it.id}] ${it.tipo} ${it.numero} (${it.tribunal}) | Status atual: ${it.status} | Trecho: ${String(it.texto || '').slice(0, 220)}`
        )
        .join('\n');

      const prompt = `Você é um auditor jurídico rigoroso especialista em jurisprudência do TST, STF e STJ para concursos de TRT (banca FCC).
Analise a lista de Súmulas/OJs/Teses abaixo e verifique se há alguma inconsistência de VIGÊNCIA:
- Alguma súmula/OJ marcada como "vigente" que na verdade foi CANCELADA, CONVERTIDA, ALTERADA ou SUPERADA (ex: após a Reforma Trabalhista Lei 13.467/2017 ou cancelamento pelo Pleno do TST/STF/STJ)?
- Alguma marcada como "cancelada" que na verdade está vigente?

REGRAS RÍGIDAS:
1. NUNCA reescreva nem invente o enunciado.
2. Só inclua em "alerts" os itens em que você tenha indício concreto de cancelamento, alteração ou superação (não crie falsos positivos).
3. Se tiver dúvida, indique claramente no motivo para o aluno conferir no site oficial do tribunal.

ITENS PARA AUDITORIA:
${listText}

Retorne APENAS JSON válido no formato:
{
  "summary": "Resumo curto em 1 ou 2 frases do resultado geral da auditoria.",
  "okCount": 0,
  "alerts": [
    {
      "id": "ID exato do item",
      "suggestedStatus": "cancelada" | "alterada" | "vigente",
      "dataStatus": "Resolução/ano se souber com segurança, ou string vazia",
      "reason": "Explicação objetiva do motivo (ex: Cancelada pela Res. XXX/YYYY ou superada pela Reforma Trabalhista — conferir no TST)."
    }
  ]
}`;

      const rawResp = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(rawResp);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'explain_for_child') {
      const { title = '', content = '', context = '', mode = 'explanation' } = body;
      if (!String(content).trim() && !String(title).trim()) {
        return NextResponse.json({ error: 'Nada para explicar.' }, { status: 400 });
      }
      const isStatement = mode === 'statement';
      const prompt = isStatement
        ? `Você é um "tradutor de enunciados" de provas e concursos. O aluno às vezes se perde em enunciados longos ou cheios de termos difíceis.
Traduza o ENUNCIADO abaixo passo a passo, em linguagem super simples, sem usar asteriscos (**) ou cerquilhas (#) de Markdown.

REGRAS RÍGIDAS:
1. NÃO dê a resposta nem diga qual alternativa está certa (sem spoiler!).
2. Quebre o enunciado na ordem em que ele acontece em seções claras.
3. Traduza qualquer termo difícil entre parênteses.

${context ? `MATÉRIA/BANCA: ${String(context).slice(0, 200)}\n` : ''}ENUNCIADO:
${String(content).slice(0, 5000)}

Retorne SOMENTE JSON válido neste formato exato:
{
  "title": "Tradução do Enunciado",
  "summary": "Resumo de 1 frase do cenário da questão.",
  "sections": [
    {
      "heading": "1. Até aqui ele contou que...",
      "points": ["Fato ou personagem explicado de forma simples"],
      "callout": ""
    },
    {
      "heading": "2. Depois aconteceu / detalhe importante",
      "points": ["O que mudou ou regra envolvida em linguagem fácil"],
      "callout": ""
    },
    {
      "heading": "3. O que ele está querendo saber",
      "points": ["A pergunta final traduzida de forma direta"],
      "callout": ""
    }
  ]
}`
        : `Você é um professor muito paciente, didático e bom em analogias.
Explique o assunto abaixo TÃO MASTIGADO, SIMPLES E PASSO A PASSO que até uma criança de 10 anos conseguiria entender perfeitamente — sem perder a precisão do que cai na prova.
NÃO use asteriscos (**), cerquilhas (#) ou sintaxe Markdown dentro dos textos; escreva texto limpo.

REGRAS:
1. Use linguagem cotidiana e exemplos práticos do dia a dia (escola, loja, trabalho, jogo, família).
2. Se aparecer alguma palavra difícil ou termo jurídico/técnico, traduza imediatamente entre parênteses.
3. Organize em seções claras e fáceis de ler.

${context ? `CONTEXTO/MATÉRIA: ${String(context).slice(0, 200)}\n` : ''}${title ? `TEMA/TÍTULO: ${String(title).slice(0, 300)}\n` : ''}CONTEÚDO PARA EXPLICAR:
${String(content).slice(0, 6000)}

Retorne SOMENTE JSON válido neste formato exato:
{
  "title": "Explicação Simples: ${String(title || 'Tema').replace(/"/g, "'").slice(0, 80)}",
  "summary": "A ideia central explicada em 2 frases bem fáceis.",
  "sections": [
    {
      "heading": "💡 Em palavras bem simples",
      "points": ["Ponto fácil 1", "Ponto fácil 2"],
      "callout": ""
    },
    {
      "heading": "📖 Exemplo do dia a dia",
      "points": ["Analogia ou historinha concreta passo a passo"],
      "callout": ""
    },
    {
      "heading": "🎯 O que não esquecer na prova",
      "points": ["Regra prática 1", "Regra prática 2"],
      "callout": "Truque de memória ou pegadinha comum (ou vazio)"
    }
  ]
}`;

      const raw = await callGemini([{ text: `${prompt}\n${STRICT_LEGAL_ACCURACY_RULE}` }], true, false, true);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'generate_study_summary') {
      const { subjectName = '', topicTitle = '', profileName = '' } = body;
      if (!topicTitle && !subjectName) {
        return NextResponse.json({ error: 'Informe a matéria ou tópico.' }, { status: 400 });
      }
      const prompt = `Crie um RESUMO DIDÁTICO COMPLETO E ESTRUTURADO para prova/concurso (${profileName || 'Estudos'}) sobre:
Matéria: "${subjectName}"
Tópico: "${topicTitle || subjectName}"

Regras:
- Cubra os conceitos essenciais, regras gerais, exceções, prazos e o que mais cai em prova.
- Seja claro, direto e didático (fácil de revisar antes da prova).
- Em cada seção, se houver pegadinha clássica de banca, coloque em "callout".
${STRICT_LEGAL_ACCURACY_RULE}

Retorne SOMENTE JSON válido neste formato exato:
{
  "title": "Resumo: ${topicTitle || subjectName}",
  "summary": "Visão geral do assunto em 2 frases diretas.",
  "sections": [
    {
      "heading": "1. Conceito e Fundamento",
      "points": ["Ponto objetivo 1", "Ponto objetivo 2"],
      "callout": "Pegadinha de prova ou exceção importante (ou vazio)"
    }
  ]
}`;
      const raw = await callGemini([{ text: prompt }], true, false, true);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'format_study_notes') {
      const { rawText, subjectName = '', topicTitle = '' } = body;
      if (!rawText || !String(rawText).trim()) {
        return NextResponse.json({ error: 'Cole ou digite um texto para formatar.' }, { status: 400 });
      }
      const raw = await callGemini(
        [
          {
            text: `Você é um designer educacional e professor especialista (${subjectName} — ${topicTitle}).
Pegue o texto bruto do estudante abaixo e ORGANIZE-O em um material de estudo limpo, bonito, bem separado e fácil de revisar, sem perder nenhum conteúdo importante.

TEXTO ORIGINAL:
${String(rawText).slice(0, 18000)}

Retorne SOMENTE um JSON válido neste formato exato:
{
  "title": "Título limpo do resumo",
  "summary": "Síntese de 1 a 2 frases do assunto principal",
  "sections": [
    {
      "heading": "Nome claro da seção",
      "points": ["Ponto objetivo e bem escrito 1", "Ponto objetivo 2"],
      "callout": "Dica importante, exceção ou pegadinha desta seção (ou vazio)"
    }
  ]
}`,
          },
        ],
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'clean_topic_list') {
      const { rawText, subjectName = '' } = body;
      if (!rawText || !String(rawText).trim()) {
        return NextResponse.json({ error: 'Cole o texto com os tópicos.' }, { status: 400 });
      }
      const raw = await callGemini(
        [
          {
            text: `Você é um organizador especialista em editais e planos de estudo para a matéria "${subjectName}".
O estudante colou um texto bruto (muitas vezes copiado de um PDF de edital verticalizado, com cabeçalhos, números de página, colunas de tabela e linhas quebradas).

REGRAS OBRIGATÓRIAS:
1. REMOVA todo lixo de PDF/tabela: "Página X de Y", "Conteúdo", "Questões", "PDFs", "Lei Seca", "Videoaulas", "Revisão", "24 h 7 dias 30 dias 90 dias", "CLIQUE AQUI", "PROVA DISCURSIVA (MATERIAL...)", cabeçalhos repetidos, etc.
2. JUNTE linhas que foram quebradas no meio de uma frase.
3. IDENTIFIQUE HIERARQUIA DE TÓPICOS E SUBTÓPICOS: quando um tema principal tiver desdobramentos/subtópicos (ex: "Da rescisão do contrato de trabalho: das justas causas; da despedida indireta; da dispensa arbitrária"), coloque o tema principal como tópico pai e CADA subtópico logo abaixo começando EXATAMENTE com o prefixo "↳ " (ex: "Da rescisão do contrato de trabalho", "↳ Das justas causas", "↳ Da despedida indireta", "↳ Da dispensa arbitrária").
4. Mantenha 100% do conteúdo programático real — não invente nem apague assuntos reais do texto.

TEXTO COLADO:
${String(rawText).slice(0, 18000)}

Retorne SOMENTE um JSON válido neste formato exato:
{
  "topics": [
    "Princípios e fontes do Direito do Trabalho",
    "Da rescisão do contrato de trabalho",
    "↳ Das justas causas",
    "↳ Da despedida indireta"
  ]
}`,
          },
        ],
        true
      );
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'explain_error') {
      const {
        subjectName,
        topicTitle,
        questionText,
        userAnswer,
        correctAnswer,
        imageBase64,
        imageMime,
      } = body;
      const parts: unknown[] = [
        {
          text: `Você é um mentor especialista em concursos públicos. Analise esta questão errada pelo aluno:
Matéria: ${subjectName}
Tópico: ${topicTitle || 'Geral'}
Enunciado/Texto: ${questionText || '(ver imagem anexa)'}
Resposta do aluno: ${userAnswer || 'Não informada'}
Gabarito correto: ${correctAnswer || 'Identifique na questão'}

${STRICT_LEGAL_ACCURACY_RULE}
Retorne exatamente um JSON:
{
  "explanation": "Explicação clara, didática e direta do porquê o gabarito está correto e onde costuma estar a pegadinha da banca.",
  "golden_rule": "Uma frase curta e memorável ('Regra de Ouro') para nunca mais errar esse ponto."
}`,
        },
      ];

      if (imageBase64) {
        parts.push({
          inlineData: {
            mimeType: imageMime || 'image/png',
            data: imageBase64,
          },
        });
      }

      const raw = await callGemini(parts, true, false, true);
      const parsed = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data: parsed });
    }

    if (action === 'report') {
      const { profileName, periodType, metricsSummary } = body;
      const text = await callGemini(
        [
          {
            text: `Você é um Mentor Sênior de Concursos Públicos. Gere um relatório ${periodType} direto, prático e motivador para o aluno Miguel, que está estudando para "${profileName}".
Dados reais do aluno neste período:
${JSON.stringify(metricsSummary, null, 2)}

Estruture o relatório em Markdown limpo com:
1. **Diagnóstico Geral** (ritmo de horas vs meta, consistência e taxa de acertos).
2. **Pontos Fortes** (matérias acima da meta).
3. **Alertas Vermelhos** (matérias com baixo desempenho ou atraso nas revisões).
4. **Plano de Ação Prático** (3 passos concretos para a próxima semana).
Seja objetivo, use números reais dos dados enviados e evite floreios.`,
          },
        ],
        false
      , false, true);

      return NextResponse.json({ ok: true, data: { markdown: text } });
    }

    if (action === 'summarize_error_report') {
      const { profileName = '', scopeLabel = '', groupedErrors = [], previousReport = null } = body;
      if (!Array.isArray(groupedErrors) || groupedErrors.length === 0) {
        return NextResponse.json({ error: 'Nenhum erro encontrado para resumir.' }, { status: 400 });
      }

      const serialized = JSON.stringify(groupedErrors).slice(0, 26000);
      const prompt = `Você é um mentor especialista em concursos públicos (foco em ${profileName || 'Concurso Público'}).
Abaixo estão os erros reais do aluno filtrados em "${scopeLabel || 'Todas as matérias'}", já agrupados por Matéria e Tópico/Subtópico, incluindo o enunciado, a alternativa que o aluno marcou, o gabarito correto e a explicação/regra de ouro.

${previousReport ? `RELATÓRIO ANTERIOR SALVO EM ${previousReport.date || 'data anterior'} (${previousReport.scopeLabel || ''}):
${JSON.stringify(previousReport.sections || []).slice(0, 10000)}

IMPORTANTE (MODO COMPLEMENTAÇÃO):
Você está gerando uma NOVA versão que COMPLEMENTA o relatório anterior acima com os erros atuais do aluno.
- Preserve os pontos relevantes do relatório anterior que continuam importantes.
- Acrescente os novos erros e confusões encontrados agora, unificando itens repetidos sem duplicar.
- Quando um erro/confusão for novo ou recorrente em relação ao relatório anterior, deixe isso claro naturalmente no texto (ex: "Voltou a confundir..." ou "Novo ponto: ...").

` : ''}DADOS DOS ERROS ATUAIS:
${serialized}

TAREFA:
Gere um RELATÓRIO RESUMIDO E CONTEXTUALIZADO dos pontos que o aluno errou em cada tópico.
Regras obrigatórias:
1. NÃO escreva instruções ou prompts para outra IA. Escreva apenas o diagnóstico limpo dos erros do aluno.
2. Mantenha a hierarquia exata: Matéria -> Tópico / Subtópico (usando exatamente os nomes enviados nos dados).
3. Para cada tópico, escreva pontos curtos, diretos, claros e contextualizados em 3ª pessoa ou estilo diagnóstico natural, mostrando O QUE errou e O QUE confundiu com O QUÊ.
   Exemplos de tom ideal:
   - "Confundiu o princípio da identidade física do juiz (revogado após o CPC/2015) com o da concentração dos atos em audiência, que continua vigente."
   - "Errou ao achar que o piso salarial pode ser reduzido por convenção coletiva; o art. 611-B da CLT proíbe negociar adicional de horas extras abaixo de 50%."
   - "Trocou a competência da Justiça do Trabalho pela Justiça Comum em ação envolvendo servidor estatutário."
4. Se vários erros no mesmo tópico forem sobre o mesmo conceito, agrupe em um único ponto mais completo (sem repetição).
5. Cite artigos ou súmulas APENAS quando aparecerem nos dados enviados. Nunca invente dispositivos.
6. Retorne SOMENTE JSON válido no formato exato abaixo:
{
  "sections": [
    {
      "subject": "Nome exato da matéria",
      "topics": [
        {
          "topic": "Nome exato do tópico ou subtópico",
          "error_count": 3,
          "points": [
            "Ponto contextualizado 1 (o que errou / o que confundiu com o quê + regra correta).",
            "Ponto contextualizado 2."
          ]
        }
      ]
    }
  ]
}`;

      const raw = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(raw) as {
        sections?: Array<{
          subject?: string;
          topics?: Array<{ topic?: string; error_count?: number; points?: string[] }>;
        }>;
      } | null;

      if (!parsed || !Array.isArray(parsed.sections)) {
        return NextResponse.json(
          { error: 'Não foi possível estruturar o relatório de erros. Tente novamente.' },
          { status: 500 }
        );
      }

      return NextResponse.json({ ok: true, data: { sections: parsed.sections } });
    }

    if (action === 'identify_exam_pdf') {
      const { sampleText = '', gabaritoText = '' } = body;
      if (!sampleText || !String(sampleText).trim()) {
        return NextResponse.json({ error: 'Texto da prova vazio.' }, { status: 400 });
      }

      const idPrompt = `Analise o início desta prova de concurso brasileiro e identifique os dados da prova, INCLUSIVE o Tipo, Cor ou Número do Caderno (ex: Tipo 1, Tipo 2, Prova Branca, Prova Amarela, Prova Azul, Prova Verde, Caderno A, Caderno B, Gabarito 1) se aparecer no cabeçalho.
TEXTO INICIAL DA PROVA:
${String(sampleText).slice(0, 5000)}

Retorne SOMENTE JSON válido:
{
  "exam_title": "Título curto (ex: TRT-MG · Técnico Judiciário · 2022 · Tipo 1)",
  "board": "Nome da banca (ex: FCC, FGV, Cebraspe, Cesgranrio, Vunesp ou outra)",
  "organ": "Órgão (ex: TRT-MG)",
  "role": "Cargo (ex: Técnico Judiciário - Área Administrativa)",
  "year": "Ano (ex: 2022 ou vazio)",
  "booklet_type": "Tipo/Cor/Caderno se houver (ex: Tipo 1, Amarela, Caderno A) ou vazio",
  "style": "multipla ou certo_errado"
}`;

      const idRaw = await callGemini([{ text: idPrompt }], true, false, false);
      const meta = extractJsonObject(idRaw) as {
        exam_title?: string;
        board?: string;
        organ?: string;
        role?: string;
        year?: string;
        booklet_type?: string;
        style?: string;
      };

      let gabaritoMap: Record<string, string> = {};
      let gabaritoSourceUrl = '';
      let gabaritoFound = false;
      const bookletInfo = (meta.booklet_type || '').trim();

      if (gabaritoText && String(gabaritoText).trim()) {
        const gabPrompt = `Extraia o gabarito oficial (número da questão -> letra correta A, B, C, D, E, C, E ou ANULADA) do texto abaixo.
ATENÇÃO CRÍTICA AO TIPO/COR DO CADERNO: Esta prova foi identificada como "${bookletInfo || 'não especificado'}".
Se o PDF/texto de gabarito tiver múltiplas tabelas ou colunas para diferentes tipos/cores (ex: Tipo 1, Tipo 2, Tipo 3, Branca, Verde, Amarela, Azul, Caderno A/B), extraia EXCLUSIVAMENTE o gabarito correspondente a "${bookletInfo || 'Tipo 1 / Branca / Caderno único'}". NUNCA misture gabaritos de tipos/cores diferentes!

TEXTO DO GABARITO:
${String(gabaritoText).slice(0, 12000)}

Retorne SOMENTE JSON:
{"gabarito":{"1":"A","2":"C"}}`;
        try {
          const gRaw = await callGemini([{ text: gabPrompt }], true, false, false);
          const gParsed = extractJsonObject(gRaw) as { gabarito?: Record<string, string> };
          if (gParsed?.gabarito && typeof gParsed.gabarito === 'object') {
            gabaritoMap = gParsed.gabarito;
            gabaritoFound = Object.keys(gabaritoMap).length > 0;
          }
        } catch {
          // ignore
        }
      } else {
        const qStr = [meta.board, meta.organ, meta.role, meta.year, bookletInfo, 'gabarito oficial definitivo']
          .filter(Boolean)
          .join(' ');
        const webHits = await searchDeepSeekWeb(qStr, true, 5);
        if (webHits) {
          const webGabPrompt = `Procure nos resultados de busca abaixo o gabarito oficial desta prova (${meta.exam_title || qStr}).
ATENÇÃO CRÍTICA AO TIPO/COR DO CADERNO: Esta prova é "${bookletInfo || 'tipo não identificado'}".
- Se a página/tabela de gabarito tiver vários tipos (Tipo 1, 2, 3, 4...) ou cores (Branca, Verde, Amarela, Azul...), extraia EXCLUSIVAMENTE o gabarito correspondente a "${bookletInfo || 'Tipo 1 / Branca'}".
- Se você só encontrar gabarito de OUTRO tipo/cor incompatível com "${bookletInfo}", NÃO use o errado — retorne "gabarito": {}.
- Coloque a melhor URL encontrada em "source_url".

RESULTADOS:
${webHits}

JSON:
{"gabarito":{"1":"A"},"source_url":"https://..."}`;
          try {
            const wgRaw = await callGemini([{ text: webGabPrompt }], true, false, false);
            const wgParsed = extractJsonObject(wgRaw) as {
              gabarito?: Record<string, string>;
              source_url?: string;
            };
            if (wgParsed?.gabarito && typeof wgParsed.gabarito === 'object') {
              gabaritoMap = wgParsed.gabarito;
              gabaritoFound = Object.keys(gabaritoMap).length > 0;
            }
            if (wgParsed?.source_url) gabaritoSourceUrl = String(wgParsed.source_url);
          } catch {
            // ignore
          }
        }
      }

      return NextResponse.json({
        ok: true,
        data: {
          ...meta,
          gabarito_map: gabaritoMap,
          gabarito_found: gabaritoFound,
          gabarito_source_url: gabaritoSourceUrl,
        },
      });
    }

    if (action === 'parse_exam_questions_chunk') {
      const { chunkText = '', board = 'Concurso', style = 'multipla', subjectNames = [] } = body;
      if (!chunkText || !String(chunkText).trim()) {
        return NextResponse.json({ ok: true, data: { questions: [] } });
      }
      const isCE = String(style).toLowerCase().includes('certo');
      const subsList = Array.isArray(subjectNames) && subjectNames.length > 0
        ? `Matérias do aluno: ${subjectNames.join(', ')}.`
        : '';

      const prompt = `Extraia TODAS as questões completas encontradas neste trecho de prova (${board}). ${subsList}
Regras:
1. Preserve fielmente o número, o enunciado (incluindo texto-base curto se houver) e todas as alternativas (${isCE ? 'C e E' : 'A-E'}).
2. Em "subject_name", classifique na matéria mais próxima da lista do aluno (ou nome claro da disciplina).
3. Se o gabarito não estiver no trecho, resolva com precisão em "correct_answer" e dê um comentário curto (1-2 frases) em "explanation".
4. Não use aspas duplas sem escape dentro dos textos (use aspas simples '').

TRECHO DA PROVA:
${String(chunkText).slice(0, 7000)}

Retorne SOMENTE JSON válido:
{"questions":[{"number":"1","subject_name":"Língua Portuguesa","statement":"...","options":[{"letter":"A","text":"..."}],"correct_answer":"A","explanation":"..."}]}`;

      let data: unknown = null;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const raw = await callGemini([{ text: prompt }], true, false, false);
          data = extractJsonObject(raw);
          break;
        } catch (err) {
          lastErr = err;
        }
      }
      if (!data) {
        throw (lastErr instanceof Error ? lastErr : new Error('Erro ao extrair bloco da prova.'));
      }
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'search_past_exams') {
      const { query = '' } = body;
      const qClean = String(query || '').trim();
      if (!qClean) {
        return NextResponse.json({ error: 'Digite o concurso, cargo ou banca para buscar.' }, { status: 400 });
      }
      const [pdfHits1, pdfHits2] = await Promise.all([
        searchDeepSeekWeb(`${qClean} prova filetype:pdf`, false, 10),
        searchDeepSeekWeb(`${qClean} caderno de prova gabarito pdf`, false, 8),
      ]);
      const combined = [
        pdfHits1 ? `BUSCA DIRETA DE PDFs:\n${pdfHits1}` : '',
        pdfHits2 ? `PROVAS E GABARITOS:\n${pdfHits2}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      if (!combined) {
        return NextResponse.json({ ok: true, data: { exams: [] } });
      }
      const prompt = `Com base nos resultados abaixo, liste até 10 PROVAS ANTERIORES REAIS para "${qClean}", ordenadas das mais recentes para as mais antigas.
REGRAS:
- Priorize resultados que tenham link direto para o arquivo .pdf da prova (coloque em "pdf_url" sempre que a URL terminar em .pdf ou contiver .pdf).
- Evite notícias, blogs genéricos ou páginas só de divulgação de edital; foque em cadernos de prova e arquivos PDF reais.

RESULTADOS:
${combined.slice(0, 12000)}

Retorne SOMENTE JSON válido:
{"exams":[{"title":"Nome da Prova (ex: TRT-15 2025 - Técnico Judiciário)","board":"FCC","organ":"TRT-15","year":"2025","url":"https://...","pdf_url":"https://... ou vazio","snippet":"Resumo curto"}]}`;
      const raw = await callGemini([{ text: prompt }], true, false, false);
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'fetch_exam_pdfs_from_url') {
      const { url = '', pdfUrl = '' } = body;
      const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
      let targetExamPdf = String(pdfUrl || '').trim();
      let targetGabPdf = '';

      if (!targetExamPdf && url) {
        const cleanUrl = String(url).trim();
        if (cleanUrl.toLowerCase().endsWith('.pdf')) {
          targetExamPdf = cleanUrl;
        } else {
          try {
            const pageRes = await fetch(cleanUrl, {
              headers: { 'User-Agent': ua },
              signal: AbortSignal.timeout(8000),
            });
            if (pageRes.ok) {
              const html = await pageRes.text();
              const links = Array.from(html.matchAll(/href=["']([^"']+\.pdf[^"']*)["']/gi)).map((m) => {
                try {
                  return new URL(m[1], cleanUrl).toString();
                } catch {
                  return m[1];
                }
              });
              const gabLink = links.find((l) => /gab|respost/i.test(l));
              const provaLink = links.find((l) => !/gab|respost|edital/i.test(l)) || links[0];
              if (provaLink) targetExamPdf = provaLink;
              if (gabLink) targetGabPdf = gabLink;
            }
          } catch {
            // ignore
          }
        }
      }

      if (!targetExamPdf) {
        return NextResponse.json(
          { ok: false, error: 'Não foi possível localizar o link direto do PDF nessa página.' },
          { status: 404 }
        );
      }

      const fetchPdfB64 = async (u: string): Promise<string> => {
        const r = await fetch(u, {
          headers: { 'User-Agent': ua },
          signal: AbortSignal.timeout(12000),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const ct = r.headers.get('content-type') || '';
        if (!ct.includes('pdf') && !u.toLowerCase().includes('.pdf')) {
          throw new Error('Link não retornou um PDF.');
        }
        const buf = await r.arrayBuffer();
        if (buf.byteLength > 12 * 1024 * 1024) {
          throw new Error('PDF muito grande para download automático.');
        }
        return Buffer.from(buf).toString('base64');
      };

      const examBase64 = await fetchPdfB64(targetExamPdf);
      let gabBase64 = '';
      if (targetGabPdf) {
        try {
          gabBase64 = await fetchPdfB64(targetGabPdf);
        } catch {
          gabBase64 = '';
        }
      }

      return NextResponse.json({
        ok: true,
        data: {
          examBase64,
          gabBase64,
          examPdfUrl: targetExamPdf,
          gabPdfUrl: targetGabPdf,
        },
      });
    }

    if (action === 'verify_fix_explanation') {
      const {
        statement = '',
        correctAnswer = '',
        optionsText = '',
        currentExplanation = '',
        subjectName = '',
      } = body;

      // Extrai súmulas/OJs citadas na explicação atual para checar na internet uma por uma
      const citedMatches = Array.from(
        String(currentExplanation || '').matchAll(
          /(?:S[úu]mula(?:\s+Vinculante)?|OJ|Orienta[çc][ãa]o\s+Jurisprudencial)[^.,;\n]{0,45}/gi
        )
      )
        .map((m) => m[0].trim())
        .slice(0, 3);

      const webChunks: string[] = [];
      for (const ref of citedMatches) {
        const hit = await searchDeepSeekWeb(`${ref} texto oficial vigente`, false, 3);
        if (hit) webChunks.push(`VERIFICAÇÃO WEB DE "${ref}":\n${hit.slice(0, 1400)}`);
      }
      const topicHit = await searchDeepSeekWeb(
        `${subjectName} ${String(statement || '').slice(0, 120)} súmula artigo CLT CF vigente`,
        false,
        3
      );
      if (topicHit) {
        webChunks.push(`REFERÊNCIA WEB DO TEMA:\n${topicHit.slice(0, 1400)}`);
      }

      const webBlock =
        webChunks.length > 0
          ? `\nRESULTADOS REAIS DA INTERNET (USE PARA AUDITAR E CORRIGIR QUALQUER SÚMULA/OJ/ARTIGO ERRADO OU CANCELADO):\n${webChunks.join('\n\n')}\n`
          : '';

      const prompt = `Você é um auditor jurídico rigoroso de concursos públicos (TRT/FCC).
O aluno apontou que a explicação atual de uma questão pode conter Súmula, OJ ou Artigo ERRADO, trocado ou cancelado.

MATÉRIA: ${subjectName || 'Direito'}
ENUNCIADO DA QUESTÃO:
${String(statement || '').slice(0, 2000)}
${optionsText ? `\nALTERNATIVAS:\n${String(optionsText).slice(0, 1500)}` : ''}
GABARITO: ${correctAnswer || '(não informado)'}

EXPLICAÇÃO ATUAL (SUSPEITA DE ERRO):
${String(currentExplanation || '(vazia)').slice(0, 2000)}
${webBlock}
TAREFA:
1. Verifique CADA Súmula, OJ e Artigo citado na explicação atual contra os resultados reais da web e seu conhecimento jurídico.
2. Se uma Súmula/OJ citada tratar de OUTRO assunto (ex: citar Súmula 425 do TST para arquivamento, quando ela trata de jus postulandi) ou estiver CANCELADA/REVOGADA, REMOVA ou SUBSTITUA imediatamente pelo fundamento legal/jurisprudencial CORRETO e VIGENTE.
3. Reescreva a explicação de forma clara, direta e 100% precisa (2 a 5 frases). Não deixe rascunhos, dúvidas nem comentários meta sobre a auditoria no texto final — entregue apenas a explicação jurídica corrigida pronta para o aluno estudar.
${STRICT_LEGAL_ACCURACY_RULE}

Retorne APENAS o texto da explicação corrigida (sem JSON, sem markdown excessivo).`;

      const fixed = await callGemini([{ text: prompt }], false, false, true);
      return NextResponse.json({
        ok: true,
        data: { explanation: String(fixed || '').trim() },
      });
    }

    if (action === 'parse_flashcards_text') {
      const { rawText = '' } = body;
      const cleaned = String(rawText || '').trim();
      if (!cleaned) {
        return NextResponse.json({ error: 'Cole o texto dos flashcards primeiro.' }, { status: 400 });
      }
      const prompt = `Você é um extrator ultra-preciso de flashcards de estudo.
O usuário colou uma lista de flashcards que pode estar em QUALQUER formato (Frente/Verso, Pergunta/Resposta, Q/A, tabela Markdown, lista numerada, bullets, texto do ChatGPT/Gemini, TSV/CSV, blocos separados por linha em branco, "Termo -> Definição", "Conceito: explicação", etc.).

TEXTO COLADO PELO USUÁRIO:
${cleaned.slice(0, 24000)}

REGRAS OBRIGATÓRIAS:
1. Extraia TODOS os flashcards presentes no texto, na ordem original, sem pular nenhum e sem inventar cards novos.
2. Remova rótulos estruturais repetitivos como "Frente:", "Verso:", "Pergunta:", "Resposta:", "Card 1:", "**Frente:**", numeração inicial ("1.", "2)") e barras de tabela Markdown, mantendo o conteúdo limpo e legível.
3. Preserve integralmente artigos de lei, súmulas, números, prazos e exemplos importantes dentro de "front" e "back".
4. Se o texto tiver blocos de notas/resumo com conceito + explicação, converta cada item em um par objetivo {"front": "...", "back": "..."}.
5. Retorne SOMENTE JSON válido no formato exato:
{
  "cards": [
    { "front": "Pergunta ou frente do card", "back": "Resposta ou verso do card" }
  ]
}`;

      const raw = await callGemini([{ text: prompt }], true, false, false);
      const parsed = extractJsonObject(raw) as {
        cards?: Array<{ front?: string; back?: string }>;
      } | null;

      const stripLabel = (val: string) => {
        let s = String(val || '').trim();
        let prev = '';
        while (s !== prev) {
          prev = s;
          s = s
            .replace(/^\s*[-*•]+\s*/, '')
            .replace(/^\s*\*{1,2}\s*/, '')
            .replace(/^\s*(?:card|flashcard)\s*#?\d+\s*[:.\-–—]?\s*/i, '')
            .replace(/^\s*\d+[.)]\s+/, '')
            .replace(
              /^\s*(?:\*{1,2})?(?:frente|verso|front|back|pergunta|resposta|quest[ãa]o|gabarito|p|r|q|a)(?:\*{1,2})?\s*[:\-–—]\s*(?:\*{1,2})?/i,
              ''
            )
            .replace(/\s*\*{1,2}\s*$/, '')
            .trim();
        }
        return s;
      };
      const cards = (parsed?.cards || [])
        .map((c) => ({
          front: stripLabel(String(c?.front || '')),
          back: stripLabel(String(c?.back || '')),
        }))
        .filter((c) => c.front && c.back);

      if (cards.length === 0) {
        return NextResponse.json(
          { error: 'Não foi possível identificar flashcards nesse texto.' },
          { status: 400 }
        );
      }

      return NextResponse.json({ ok: true, data: { cards } });
    }

    if (action === 'parse_questions_text') {
      const { text = '', subjectName = '' } = body;
      const rawInput = String(text || '').trim();
      if (!rawInput) {
        return NextResponse.json({ ok: false, error: 'Cole o texto das questões.' }, { status: 400 });
      }
      const prompt = `Extraia e organize TODAS as questões reais presentes no texto colado abaixo${subjectName ? ` (matéria: "${subjectName}")` : ''}.
Regras obrigatórias:
1. Identifique exatamente quantas questões reais existem no texto.
2. ATENÇÃO CRÍTICA: Blocos como "Gabarito: Letra C" e "Explicação:" (mesmo quando contêm comentários itemizados "a) Incorreta...", "b) Correta...") pertencem À QUESTÃO IMEDIATAMENTE ANTERIOR — NUNCA crie uma questão separada para "Gabarito:" ou "Explicação:"!
3. Preserve fielmente o enunciado ("statement") e as alternativas ("options": [{"letter":"A","text":"..."}]) de cada questão.
4. Extraia a letra do gabarito em "correct_answer" (ex: "C", apenas 1 letra A-E ou C/E; se vier "Gabarito: Letra C", retorne "C").
5. Se o texto colado trouxer comentário/explicação da questão (incluindo itens comentados a, b, c, d, e), extraia-o dentro de "explanation". Se o texto colado NÃO tiver explicação/comentário, retorne "explanation": "" — NUNCA invente nem gere explicação por conta própria.
6. Separe banca/órgão/ano em "header" se aparecer no texto (ou "").

Texto colado:
"""
${rawInput.slice(0, 28000)}
"""

Retorne APENAS JSON válido no formato:
{"questions":[{"header":"","statement":"...","options":[{"letter":"A","text":"..."}],"correct_answer":"C","explanation":"..."}]}`;

      const dsDirect = await callDeepSeek(prompt, true, false, false);
      const raw = dsDirect || (await callGemini([{ text: prompt }], true, false, false));
      const data = extractJsonObject(raw);
      return NextResponse.json({ ok: true, data });
    }

    if (action === 'fetch_board_style') {
      const { board = '', profileName = '', subjectName = '' } = body;
      const q = [board, profileName, subjectName, 'questão comentada concurso'].filter(Boolean).join(' ');
      const hits = await searchDeepSeekWeb(q, false, 4);
      return NextResponse.json({
        ok: true,
        data: { examples: hits ? hits.slice(0, 1400) : '' },
      });
    }

    if (action === 'research_board_profile') {
      const { board = '', profileName = '', roleTitle = '' } = body;
      const cleanBoard = String(board || '').trim();
      if (!cleanBoard) {
        return NextResponse.json({ ok: false, error: 'Informe o nome da banca.' }, { status: 400 });
      }
      const q = `${cleanBoard} ${profileName} ${roleTitle} estilo de cobrança perfil banca concurso pegadinhas lei seca jurisprudência`.trim();
      const webHits = await searchDeepSeekWeb(q, false, 5);
      const webBlock = webHits
        ? `
FONTES RECENTES DA WEB SOBRE A BANCA:
${webHits.slice(0, 2600)}
`
        : '';

      const prompt = `Crie um GUIA PRÁTICO E OBJETIVO (texto editável em português) explicando como a banca examinadora "${cleanBoard}" cobra nas provas${profileName ? ` (foco em ${profileName}${roleTitle ? ` - ${roleTitle}` : ''})` : ''}.${webBlock}

Estruture em tópicos claros e diretos (sem floreios, pronto para ser usado como instrução na criação de questões inéditas):
1. Formato e tamanho típicos dos enunciados (casos práticos, situações hipotéticas, texto seco ou contextualizado).
2. Como cobra Lei Seca e literalidade (exceções, prazos, palavras-chave trocadas como "sempre/nunca", "salvo/exceto", "deverá/poderá").
3. Como cobra Jurisprudência (Súmulas, OJs, Teses vigentes — nível de literalidade ou aplicação em caso concreto).
4. Padrão das alternativas e pegadinhas clássicas (distratores mais usados pela ${cleanBoard}).
5. Diretrizes práticas para elaborar questões 100% fiéis ao estilo da ${cleanBoard}.

Escreva em texto limpo e fácil de editar (sem blocos de código, entre 1200 e 2400 caracteres).`;

      const styleText = await callGemini([{ text: prompt }], false, false, true);
      return NextResponse.json({
        ok: true,
        data: { styleText: String(styleText || '').trim() },
      });
    }

    if (action === 'generate_topic_questions') {
      const {
        subjectName = '',
        topicTitle = '',
        count = 5,
        style = 'Múltipla escolha (A-E)',
        board = '',
        profileName = '',
        boardExamples = '',
      } = body;
      const safeCount = Math.min(10, Math.max(1, Number(count) || 5));
      const isCE = String(style).toLowerCase().includes('certo');
      const boardLabel = board || 'Concurso';
      const organHint = profileName ? ` (${profileName})` : '';
      const topicContext = topicTitle
        ? `tópico(s): "${topicTitle}" | matéria: "${subjectName}"`
        : `matéria: "${subjectName}"`;

      const refBlock = boardExamples
        ? `\nGUIA DE ESTILO DA BANCA ${boardLabel} (SIGA RIGOROSAMENTE ESTAS DIRETRIZES AO CRIAR AS QUESTÕES):\n${String(boardExamples).slice(0, 3000)}\n`
        : '';
      const prompt = `Gere ${safeCount} questões inéditas nível REAL de prova da banca ${boardLabel}${organHint}, inspiradas no estilo de cobrança de provas anteriores dessa banca/órgão. ${topicContext}.${refBlock}
Regras:
1. PROIBIDO questão escolar/infantil, conta solta ou definição seca.
2. Use sempre SITUAÇÃO-PROBLEMA, CASO PRÁTICO ou análise aplicada, cobrando exceções legais, súmulas VIGENTES e distratores plausíveis da banca ${boardLabel}.
3. Se houver 2 tópicos citados, faça 1 questão de cada tópico (sem repetir).
4. Formato: ${isCE ? 'Certo/Errado (C e E)' : 'Múltipla escolha (A-E)'}.
5. Comentário direto (1-2 frases citando artigo/súmula vigente/regra) sem repetir o enunciado. Não use aspas duplas nos textos (use aspas simples '').
6. VALIDAÇÃO PRÉVIA OBRIGATÓRIA: confirme que cada questão tem gabarito único e incontestável segundo a lei seca vigente e jurisprudência atual (NUNCA cobre súmula cancelada como vigente e NUNCA invente súmula/artigo).
${STRICT_LEGAL_ACCURACY_RULE}

JSON:
{"questions":[{"header":"${boardLabel} · ${subjectName}","statement":"...","options":${
        isCE
          ? '[{"letter":"C","text":"Certo"},{"letter":"E","text":"Errado"}]'
          : '[{"letter":"A","text":"..."},{"letter":"B","text":"..."},{"letter":"C","text":"..."},{"letter":"D","text":"..."},{"letter":"E","text":"..."}]'
      },"correct_answer":"${isCE ? 'C' : 'A'}","explanation":"..."}]}`;

      let data: unknown = null;
      let lastParseErr: unknown = null;
      const startedAt = Date.now();
      for (let attempt = 0; attempt < 2; attempt++) {
        // Evita estourar o teto de 60s da Vercel tentando uma segunda chamada quando a primeira já levou >28s
        if (attempt > 0 && Date.now() - startedAt > 28000) break;
        try {
          const raw = await callGemini([{ text: prompt }], true, false, true);
          data = extractJsonObject(raw);
          break;
        } catch (err) {
          lastParseErr = err;
        }
      }
      if (!data) {
        throw (lastParseErr instanceof Error ? lastParseErr : new Error('Erro ao ler JSON da questão.'));
      }
      return NextResponse.json({ ok: true, data });
    }

    return NextResponse.json({ ok: false, error: 'Ação inválida.' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Erro interno no servidor Gemini.';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
