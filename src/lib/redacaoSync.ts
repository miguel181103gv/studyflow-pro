'use client';

import { pushRedacoesToCloud, CLOUD_SYNC_EVENT } from './cloudSync';

export type RedacaoPresetId =
  | 'fcc_100'
  | 'fcc_10_2026'
  | 'fgv_100'
  | 'cebraspe_20'
  | 'custom';

export type RedacaoStatus = 'rascunho' | 'corrigida' | 'reescrita';

export interface RedacaoCriterion {
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  maxScore: number;
  score: number;
}

export interface RedacaoItem {
  id: string;
  theme: string;
  date: string; // YYYY-MM-DD
  board: string;
  presetId: RedacaoPresetId;
  status: RedacaoStatus;
  durationMinutes?: number;
  linesCount?: number;
  imageDataUrl?: string;
  correctionImageDataUrl?: string;
  transcription: string;
  teacherComment: string;
  personalNotes?: string;
  criteria: RedacaoCriterion[];
  totalScore: number;
  maxScore: number;
  normalizedPct: number; // 0..100
  createdAt: string;
  updatedAt: string;
}

export type SimuladoRedacaoFormulaId =
  | 'fcc_trt_50_50'
  | 'fcc_trt_peso_2_1'
  | 'fcc_trt_soma_200'
  | 'fgv_soma_bruta'
  | 'cebraspe_soma_discursiva'
  | 'custom_weights';

export interface SimuladoRedacaoLink {
  simuladoId: string;
  redacaoId: string;
  formulaId: SimuladoRedacaoFormulaId;
  customObjWeight?: number; // ex.: 70
  customRedWeight?: number; // ex.: 30
  customScale?: number; // ex.: 100
  updatedAt: string;
}

export interface RedacaoPresetDefinition {
  id: RedacaoPresetId;
  label: string;
  boardDefault: string;
  scaleLabel: string;
  minPassingPct: number;
  criteria: Array<{
    id: string;
    name: string;
    subtitle: string;
    description: string;
    maxScore: number;
  }>;
}

export const REDACAO_PRESETS: RedacaoPresetDefinition[] = [
  {
    id: 'fcc_100',
    label: 'FCC Clássico TRT (Conteúdo 40 / Estrutura 30 / Expressão 30)',
    boardDefault: 'FCC',
    scaleLabel: '0 a 100 pts (mín. 60)',
    minPassingPct: 60,
    criteria: [
      {
        id: 'conteudo',
        name: 'Conteúdo',
        subtitle: 'Fundamentação Teórica',
        description:
          'a) perspectiva adotada no tratamento do tema; b) capacidade de análise e senso crítico; c) consistência dos argumentos, clareza e coerência no encadeamento.',
        maxScore: 40,
      },
      {
        id: 'estrutura',
        name: 'Estrutura',
        subtitle: 'Gênero do Texto',
        description:
          'a) respeito ao gênero solicitado; b) progressão textual e encadeamento de ideias; c) articulação de frases e parágrafos (coesão textual).',
        maxScore: 30,
      },
      {
        id: 'expressao',
        name: 'Expressão',
        subtitle: 'Uso da Norma Padrão',
        description:
          'a) desempenho linguístico; b) adequação do nível de linguagem; c) domínio da norma culta formal (sintaxe, coesão, concordância, pontuação, regência, pronomes, flexão, tempos verbais, grafia e acentuação).',
        maxScore: 30,
      },
    ],
  },
  {
    id: 'fcc_10_2026',
    label: 'FCC TRT 2026 — Grade 0 a 10 (TRT-4 / TRT-MT / TRT-8)',
    boardDefault: 'FCC',
    scaleLabel: '0 a 10 pts (mín. 6,00)',
    minPassingPct: 60,
    criteria: [
      {
        id: 'tema_recorte',
        name: 'Tema — Recorte Temático',
        subtitle: 'Projeto de texto autoral',
        description: 'Consistência do recorte e projeto de texto claro, coerente e autoral.',
        maxScore: 2,
      },
      {
        id: 'tema_interpretacao',
        name: 'Tema — Interpretação Crítica',
        subtitle: 'Textos de apoio',
        description: 'Discussão crítica das ideias dos textos de apoio, sem predomínio de paráfrase.',
        maxScore: 2,
      },
      {
        id: 'tema_progressao',
        name: 'Tema — Progressão Textual',
        subtitle: 'Avanço argumentativo',
        description: 'Introdução estratégica, avanço consistente das ideias e conclusão ligada aos argumentos.',
        maxScore: 3,
      },
      {
        id: 'norma_vocabulario',
        name: 'Norma — Propriedade Vocabular',
        subtitle: 'Clareza e objetividade',
        description: 'Seleção lexical precisa, clara e adequada ao texto formal.',
        maxScore: 0.8,
      },
      {
        id: 'norma_coesao',
        name: 'Norma — Coesão Textual',
        subtitle: 'Conectivos e retomadas',
        description: 'Uso adequado de conectivos, retomadas e substituições que fazem a argumentação avançar.',
        maxScore: 1.6,
      },
      {
        id: 'norma_morfossintaxe',
        name: 'Norma — Morfossintaxe',
        subtitle: 'Gramática e ortografia',
        description: 'Ortografia, acentuação, concordância, regência, flexão, tempos verbais e crase.',
        maxScore: 0.6,
      },
    ],
  },
  {
    id: 'fgv_100',
    label: 'FGV TRT (Abordagem 40 / Estrutura 30 / Norma Culta 30)',
    boardDefault: 'FGV',
    scaleLabel: '0 a 100 pts (mín. 50/60)',
    minPassingPct: 60,
    criteria: [
      {
        id: 'fgv_tema',
        name: 'Abordagem do Tema',
        subtitle: 'Conteúdo e pertinência',
        description: 'Adequação ao tema proposto, capacidade argumentativa e fundamentação.',
        maxScore: 40,
      },
      {
        id: 'fgv_estrutura',
        name: 'Estrutura e Coesão',
        subtitle: 'Organização textual',
        description: 'Estrutura dissertativa, progressão lógica, coerência e articulação entre parágrafos.',
        maxScore: 30,
      },
      {
        id: 'fgv_norma',
        name: 'Norma Culta',
        subtitle: 'Modalidade escrita formal',
        description: 'Correção gramatical, pontuação, concordância, regência e propriedade vocabular.',
        maxScore: 30,
      },
    ],
  },
  {
    id: 'cebraspe_20',
    label: 'Cebraspe — Discursiva (Apresentação 2 / Conteúdo 18 = 20 pts)',
    boardDefault: 'Cebraspe',
    scaleLabel: '0 a 20 pts (mín. 10)',
    minPassingPct: 50,
    criteria: [
      {
        id: 'cebraspe_apresentacao',
        name: 'Apresentação e Estrutura',
        subtitle: 'Legibilidade e paragrafação',
        description: 'Legibilidade, respeito às margens, indicação de parágrafos e estrutura textual.',
        maxScore: 2,
      },
      {
        id: 'cebraspe_conteudo',
        name: 'Desenvolvimento do Tema',
        subtitle: 'Conteúdo e domínio',
        description: 'Abordagem dos tópicos exigidos no espelho (já considerando eventuais descontos de erros).',
        maxScore: 18,
      },
    ],
  },
  {
    id: 'custom',
    label: 'Personalizado (definir meus próprios critérios)',
    boardDefault: 'FCC',
    scaleLabel: 'Escala livre',
    minPassingPct: 60,
    criteria: [
      {
        id: 'crit_1',
        name: 'Conteúdo',
        subtitle: '',
        description: '',
        maxScore: 40,
      },
      {
        id: 'crit_2',
        name: 'Estrutura',
        subtitle: '',
        description: '',
        maxScore: 30,
      },
      {
        id: 'crit_3',
        name: 'Expressão',
        subtitle: '',
        description: '',
        maxScore: 30,
      },
    ],
  },
];

export interface SimuladoFormulaOption {
  id: SimuladoRedacaoFormulaId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SIMULADO_REDACAO_FORMULAS: SimuladoFormulaOption[] = [
  {
    id: 'fcc_trt_50_50',
    label: 'FCC TRT 2026 — Soma 10 + 10 (50% Objetiva / 50% Redação)',
    shortLabel: 'FCC TRT 2026 (0–20)',
    description:
      'Usado no TRT-4, TRT-MT e TRT-8 (2026): Média da Objetiva (0 a 10) + Nota da Redação (0 a 10) = Nota Final de 0 a 20. Mínimo de 6,00 em cada.',
  },
  {
    id: 'fcc_trt_peso_2_1',
    label: 'FCC TRT Clássico — Peso 2 Objetiva + Peso 1 Redação (66,7% / 33,3%)',
    shortLabel: 'FCC Peso 2:1 (0–100)',
    description:
      'Média ponderada onde a Prova Objetiva vale 2 partes (66,7%) e a Redação vale 1 parte (33,3%), na escala de 0 a 100.',
  },
  {
    id: 'fcc_trt_soma_200',
    label: 'FCC TRT — Soma 100 + 100 (200 pts, 50% / 50%)',
    shortLabel: 'FCC Soma 200 pts',
    description:
      'Soma direta da Objetiva convertida para 0–100 com a Redação convertida para 0–100 (total de 200 pontos).',
  },
  {
    id: 'fgv_soma_bruta',
    label: 'FGV / TRT — Soma Direta de Pontos (Objetiva + Redação)',
    shortLabel: 'FGV Soma Pontos',
    description:
      'Soma os pontos da Prova Objetiva (acertos ou pontos ponderados) diretamente com a nota bruta da Redação.',
  },
  {
    id: 'cebraspe_soma_discursiva',
    label: 'Cebraspe — Objetiva + Discursiva (soma de pontos brutos)',
    shortLabel: 'Cebraspe Soma',
    description:
      'Soma a pontuação da Prova Objetiva diretamente com a pontuação obtida na Discursiva/Redação.',
  },
  {
    id: 'custom_weights',
    label: 'Personalizado — Definir % Objetiva e % Redação',
    shortLabel: 'Pesos Personalizados',
    description:
      'Escolha livremente o peso da Prova Objetiva, o peso da Redação e a escala da Nota Final (10, 20 ou 100).',
  },
];

export function buildCriteriaFromPreset(presetId: RedacaoPresetId): RedacaoCriterion[] {
  const preset = REDACAO_PRESETS.find((p) => p.id === presetId) || REDACAO_PRESETS[0];
  return preset.criteria.map((c) => ({
    id: c.id,
    name: c.name,
    subtitle: c.subtitle,
    description: c.description,
    maxScore: c.maxScore,
    score: 0,
  }));
}

export function recalcRedacaoTotals(criteria: RedacaoCriterion[]): {
  totalScore: number;
  maxScore: number;
  normalizedPct: number;
} {
  const maxScore = criteria.reduce((acc, c) => acc + Math.max(0, Number(c.maxScore) || 0), 0);
  const totalScore = criteria.reduce(
    (acc, c) => acc + Math.min(Math.max(0, Number(c.score) || 0), Math.max(0, Number(c.maxScore) || 0)),
    0
  );
  const normalizedPct = maxScore > 0 ? Math.round((totalScore / maxScore) * 1000) / 10 : 0;
  return {
    totalScore: Math.round(totalScore * 100) / 100,
    maxScore: Math.round(maxScore * 100) / 100,
    normalizedPct,
  };
}

export function computeSimuladoWithRedacao(params: {
  objCorrect: number;
  objTotal: number;
  weightedEarned: number;
  weightedMax: number;
  hasWeighted: boolean;
  redacao: RedacaoItem;
  link: SimuladoRedacaoLink;
}): {
  finalScore: number;
  finalMax: number;
  finalPct: number;
  objDisplay: string;
  redDisplay: string;
  formulaShort: string;
  eliminatedWarning?: string;
} {
  const { objCorrect, objTotal, weightedEarned, weightedMax, hasWeighted, redacao, link } = params;
  const objRatio =
    hasWeighted && weightedMax > 0
      ? weightedEarned / weightedMax
      : objTotal > 0
      ? objCorrect / objTotal
      : 0;
  const redRatio =
    redacao.maxScore > 0 ? redacao.totalScore / redacao.maxScore : redacao.normalizedPct / 100;

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const formulaMeta =
    SIMULADO_REDACAO_FORMULAS.find((f) => f.id === link.formulaId) || SIMULADO_REDACAO_FORMULAS[0];

  if (link.formulaId === 'fcc_trt_50_50') {
    const obj10 = round2(objRatio * 10);
    const red10 = round2(redRatio * 10);
    const finalScore = round2(obj10 + red10);
    const finalMax = 20;
    const finalPct = Math.round((finalScore / finalMax) * 1000) / 10;
    const warnings: string[] = [];
    if (obj10 < 6) warnings.push(`Objetiva abaixo do mínimo (${obj10.toFixed(2)} < 6,00)`);
    if (red10 < 6) warnings.push(`Redação abaixo do mínimo (${red10.toFixed(2)} < 6,00)`);
    return {
      finalScore,
      finalMax,
      finalPct,
      objDisplay: `${obj10.toFixed(2)}/10`,
      redDisplay: `${red10.toFixed(2)}/10`,
      formulaShort: formulaMeta.shortLabel,
      eliminatedWarning: warnings.length > 0 ? warnings.join(' · ') : undefined,
    };
  }

  if (link.formulaId === 'fcc_trt_peso_2_1') {
    const obj100 = round2(objRatio * 100);
    const red100 = round2(redRatio * 100);
    const finalScore = round2((obj100 * 2 + red100 * 1) / 3);
    const finalMax = 100;
    const finalPct = Math.round(finalScore * 10) / 10;
    const warnings: string[] = [];
    if (red100 < 60) warnings.push(`Redação abaixo de 60 pts (${red100.toFixed(1)})`);
    return {
      finalScore,
      finalMax,
      finalPct,
      objDisplay: `${obj100.toFixed(1)}/100 (×2)`,
      redDisplay: `${red100.toFixed(1)}/100 (×1)`,
      formulaShort: formulaMeta.shortLabel,
      eliminatedWarning: warnings.length > 0 ? warnings.join(' · ') : undefined,
    };
  }

  if (link.formulaId === 'fcc_trt_soma_200') {
    const obj100 = round2(objRatio * 100);
    const red100 = round2(redRatio * 100);
    const finalScore = round2(obj100 + red100);
    const finalMax = 200;
    const finalPct = Math.round((finalScore / finalMax) * 1000) / 10;
    const warnings: string[] = [];
    if (red100 < 60) warnings.push(`Redação abaixo de 60 pts (${red100.toFixed(1)})`);
    return {
      finalScore,
      finalMax,
      finalPct,
      objDisplay: `${obj100.toFixed(1)}/100`,
      redDisplay: `${red100.toFixed(1)}/100`,
      formulaShort: formulaMeta.shortLabel,
      eliminatedWarning: warnings.length > 0 ? warnings.join(' · ') : undefined,
    };
  }

  if (link.formulaId === 'fgv_soma_bruta' || link.formulaId === 'cebraspe_soma_discursiva') {
    const objPts = round2(hasWeighted && weightedMax > 0 ? weightedEarned : objCorrect);
    const objMax = round2(hasWeighted && weightedMax > 0 ? weightedMax : objTotal);
    const redPts = round2(redacao.totalScore);
    const redMax = round2(redacao.maxScore || 100);
    const finalScore = round2(objPts + redPts);
    const finalMax = round2(objMax + redMax);
    const finalPct = finalMax > 0 ? Math.round((finalScore / finalMax) * 1000) / 10 : 0;
    return {
      finalScore,
      finalMax,
      finalPct,
      objDisplay: `${objPts}/${objMax} pts`,
      redDisplay: `${redPts}/${redMax} pts`,
      formulaShort: formulaMeta.shortLabel,
    };
  }

  // custom_weights
  const wObj = Math.max(0, Number(link.customObjWeight ?? 50));
  const wRed = Math.max(0, Number(link.customRedWeight ?? 50));
  const wSum = wObj + wRed > 0 ? wObj + wRed : 100;
  const scale = Math.max(1, Number(link.customScale ?? 100));
  const finalRatio = (objRatio * wObj + redRatio * wRed) / wSum;
  const finalScore = round2(finalRatio * scale);
  const finalPct = Math.round(finalRatio * 1000) / 10;
  return {
    finalScore,
    finalMax: scale,
    finalPct,
    objDisplay: `${Math.round(objRatio * 1000) / 10}% (peso ${wObj})`,
    redDisplay: `${Math.round(redRatio * 1000) / 10}% (peso ${wRed})`,
    formulaShort: `Personalizado (${wObj}/${wRed})`,
  };
}

// ---------------------------------------------------------------------------
// Persistência Local + Sync em Nuvem
// ---------------------------------------------------------------------------

export function getRedacoesStorageKey(profileId: string) {
  return `sf_redacoes_${profileId}`;
}

export function getSimuladoRedacaoLinksKey(profileId: string) {
  return `sf_simulado_redacao_links_${profileId}`;
}

export function loadRedacoesLocal(profileId: string): RedacaoItem[] {
  if (typeof window === 'undefined' || !profileId) return [];
  try {
    const raw = localStorage.getItem(getRedacoesStorageKey(profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RedacaoItem[]) : [];
  } catch {
    return [];
  }
}

export function saveRedacoesLocal(
  profileId: string,
  items: RedacaoItem[],
  userId?: string,
  deletedIds?: string[]
) {
  if (typeof window === 'undefined' || !profileId) return;
  try {
    localStorage.setItem(getRedacoesStorageKey(profileId), JSON.stringify(items));
  } catch {
    // quota fallback
  }
  if (userId) {
    pushRedacoesToCloud(userId, profileId, deletedIds);
  }
  window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT, { detail: { key: 'redacoes' } }));
}

export function loadSimuladoRedacaoLinksLocal(profileId: string): SimuladoRedacaoLink[] {
  if (typeof window === 'undefined' || !profileId) return [];
  try {
    const raw = localStorage.getItem(getSimuladoRedacaoLinksKey(profileId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SimuladoRedacaoLink[]) : [];
  } catch {
    return [];
  }
}

export function saveSimuladoRedacaoLinksLocal(
  profileId: string,
  links: SimuladoRedacaoLink[],
  userId?: string
) {
  if (typeof window === 'undefined' || !profileId) return;
  try {
    localStorage.setItem(getSimuladoRedacaoLinksKey(profileId), JSON.stringify(links));
  } catch {
    // ignore
  }
  if (userId) {
    pushRedacoesToCloud(userId, profileId);
  }
  window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT, { detail: { key: 'redacoes' } }));
}

export interface RedacaoStatsSummary {
  total: number;
  corrigidas: number;
  avgNormalizedPct: number;
  bestNormalizedPct: number;
  byCriterion: Array<{
    key: string;
    name: string;
    count: number;
    avgScore: number;
    avgMax: number;
    avgPct: number;
  }>;
}

export function computeRedacaoStats(items: RedacaoItem[]): RedacaoStatsSummary {
  const total = items.length;
  const scored = items.filter((r) => r.maxScore > 0 && (r.status !== 'rascunho' || r.totalScore > 0));
  const corrigidas = scored.length;
  const avgNormalizedPct =
    corrigidas > 0
      ? Math.round((scored.reduce((a, b) => a + b.normalizedPct, 0) / corrigidas) * 10) / 10
      : 0;
  const bestNormalizedPct =
    corrigidas > 0 ? Math.max(...scored.map((r) => r.normalizedPct)) : 0;

  const critMap = new Map<
    string,
    { name: string; count: number; sumScore: number; sumMax: number; sumPct: number }
  >();

  for (const item of scored) {
    for (const c of item.criteria || []) {
      const cleanName = (c.name || '').trim();
      if (!cleanName || c.maxScore <= 0) continue;
      const key = cleanName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const prev = critMap.get(key) || {
        name: cleanName,
        count: 0,
        sumScore: 0,
        sumMax: 0,
        sumPct: 0,
      };
      prev.count += 1;
      prev.sumScore += Number(c.score) || 0;
      prev.sumMax += Number(c.maxScore) || 0;
      prev.sumPct += ((Number(c.score) || 0) / c.maxScore) * 100;
      critMap.set(key, prev);
    }
  }

  const byCriterion = Array.from(critMap.entries()).map(([key, v]) => ({
    key,
    name: v.name,
    count: v.count,
    avgScore: Math.round((v.sumScore / v.count) * 100) / 100,
    avgMax: Math.round((v.sumMax / v.count) * 100) / 100,
    avgPct: Math.round((v.sumPct / v.count) * 10) / 10,
  }));

  return {
    total,
    corrigidas,
    avgNormalizedPct,
    bestNormalizedPct,
    byCriterion,
  };
}
