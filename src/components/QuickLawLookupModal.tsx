'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useProfile } from './ProfileProvider';
import { useGlobal } from './GlobalProvider';
import { CLOUD_SYNC_EVENT, pushLeiSecaToCloud } from '@/lib/cloudSync';
import { parseLeiSecaBlocks } from '@/lib/leiSecaParser';
import { LegalBlocksView } from './LegalBlocksView';
import {
  Check,
  Edit3,
  ExternalLink,
  Globe,
  Loader2,
  Scale,
  Search,
  Star,
  X,
} from 'lucide-react';

interface LeiSecaStored {
  id: string;
  subjectId?: string;
  lawName?: string;
  title?: string;
  rawText?: string;
  note?: string;
  studied?: boolean;
  favorite?: boolean;
  favoriteBlocks?: Record<string, boolean>;
  readCount?: number;
  highlights?: Record<string, string>;
  createdAt?: string;
  updatedAt?: string;
}

interface JurisStored {
  id: string;
  tribunal: string;
  tipo: string;
  numero: string;
  texto: string;
  status: string;
  favorito?: boolean;
}

const LAW_PRESET_CHIPS = [
  'CLT',
  'CF/88',
  'CPC',
  'Código Civil',
  'Código Penal',
  'Lei 8.112/90',
  'Súmula TST',
  'OJ SDI-1 TST',
  'Súmula Vinculante STF',
  'Súmula STJ',
];

function parseSelectionToLawQuery(raw: string): { article: string; lawHint: string } {
  const s = (raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return { article: '', lawHint: '' };

  // Súmula / OJ
  const sumM = s.match(/\b(S[úu]mula(?:\s+Vinculante)?|OJ(?:\s*SDI-?[12]|\s*SDC)?)\s*(?:n\.?[º°o]?\s*)?(\d+(?:-[A-Za-z]+)?)/i);
  if (sumM) {
    const isVinc = /vinculante/i.test(sumM[1]);
    const isOj = /^oj/i.test(sumM[1]);
    const num = sumM[2];
    const court = /\bSTF\b/i.test(s)
      ? 'STF'
      : /\bSTJ\b/i.test(s)
      ? 'STJ'
      : /\bTST\b/i.test(s)
      ? 'TST'
      : isVinc
      ? 'STF'
      : isOj
      ? 'TST'
      : '';
    return {
      article: `${isVinc ? 'Súmula Vinculante' : isOj ? 'OJ' : 'Súmula'} ${num}`,
      lawHint: court ? `${isVinc ? 'Súmula Vinculante' : isOj ? 'OJ' : 'Súmula'} ${court}` : '',
    };
  }

  // Extrai dica de lei (mesmo quando veio "448 da CLT", "5º CF", "1015 CPC", "Lei 8.112/90")
  let lawHint = '';
  if (/\b(CLT|Consolida[çc][ãa]o\s+das\s+Leis\s+do\s+Trabalho)\b/i.test(s)) lawHint = 'CLT';
  else if (/\b(CF(?:\/\d{2,4})?|CRFB(?:\/\d{2,4})?|Constitui[çc][ãa]o(?:\s+Federal)?)\b/i.test(s)) lawHint = 'CF/88';
  else if (/\b(ADCT)\b/i.test(s)) lawHint = 'ADCT';
  else if (/\b(CPC(?:\/\d{2,4})?|C[óo]digo\s+de\s+Processo\s+Civil)\b/i.test(s)) lawHint = 'CPC';
  else if (/\b(CPP(?:\/\d{2,4})?|C[óo]digo\s+de\s+Processo\s+Penal)\b/i.test(s)) lawHint = 'CPP';
  else if (/\b(C[óo]digo\s+Civil|\bCC\b)\b/i.test(s)) lawHint = 'Código Civil';
  else if (/\b(C[óo]digo\s+Penal|\bCP\b)\b/i.test(s)) lawHint = 'Código Penal';
  else if (/\b(CDC)\b/i.test(s)) lawHint = 'CDC';
  else if (/\b(CTN)\b/i.test(s)) lawHint = 'CTN';
  else if (/\b(LINDB)\b/i.test(s)) lawHint = 'LINDB';
  else {
    const leiM = s.match(/\b(Lei\s+(?:Complementar\s+)?(?:n\.?[º°]?\s*)?\d[\d.]*(?:\/\d{2,4})?|LC\s*(?:n\.?[º°]?\s*)?\d[\d.]*(?:\/\d{2,4})?|Decreto-Lei\s*(?:n\.?[º°]?\s*)?\d[\d.]*(?:\/\d{2,4})?|Emenda\s+Constitucional\s*(?:n\.?[º°]?\s*)?\d+|EC\s*(?:n\.?[º°]?\s*)?\d+)/i);
    if (leiM) lawHint = leiM[1].trim();
  }

  // Número de artigo (com ou sem "Art." na frente! Ex: "448 da CLT", "art. 10", "5º, XIII")
  const artExplicit = s.match(/\bart(?:igo)?s?\.?\s*(\d+(?:\.\d{3})*(?:[º°oª])?(?:-[A-Za-z]+)?)/i);
  const leadingNum = !artExplicit ? s.match(/^\s*(\d+(?:\.\d{3})*(?:[º°oª])?(?:-[A-Za-z]+)?)\b/) : null;
  const numStr = artExplicit?.[1] || leadingNum?.[1] || '';

  const parM = s.match(/(?:§\s*(\d+[º°oª]?)|par[áa]grafo\s+[úu]nico)/i);
  const incM = s.match(/(?:,\s*|inc(?:iso)?\.?\s*)(?!(?:d[aeo]|no|na)\b)([IVXLCDM]{1,8}(?:-[A-Z])?)\b/);
  const subParts = [
    parM ? (parM[1] ? `§ ${parM[1]}` : 'Parágrafo único') : '',
    incM ? incM[1] : '',
  ].filter(Boolean);

  if (numStr) {
    return {
      article: `Art. ${numStr}${subParts.length ? `, ${subParts.join(', ')}` : ''}`,
      lawHint,
    };
  }

  return { article: s, lawHint };
}

function extractArticleSnippet(rawText: string, artNum: string): string | null {
  if (!rawText || !artNum) return null;
  const escaped = artNum.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\./g, '\\.?');
  const startRe = new RegExp(`(?:^|\\n)\\s*Art\\.?\\s*${escaped}(?:[º°oª])?\\s*(?:\\.|\\s|-|–|—)`, 'i');
  const m = rawText.match(startRe);
  if (!m || m.index === undefined) return null;
  const startIdx = m.index + (m[0].startsWith('\n') ? 1 : 0);
  const rest = rawText.slice(startIdx);
  const nextArtRe = /\n\s*Art\.?\s*\d+(?:\.\d{3})*(?:[º°oª])?(?:-[A-Za-z]+)?\s*(?:\.|\s|-|–|—)/i;
  const nextM = rest.slice(12).match(nextArtRe);
  const endIdx = nextM && nextM.index !== undefined ? nextM.index + 12 : Math.min(rest.length, 4500);
  return rest.slice(0, endIdx).trim();
}

export function QuickLawLookupModal({
  initialText,
  onClose,
}: {
  initialText: string;
  onClose: () => void;
}) {
  const { profile } = useProfile();
  const { notify } = useGlobal();
  const router = useRouter();
  const profileId = profile?.id || 'default';

  const parsedInit = parseSelectionToLawQuery(initialText);
  const [articleInput, setArticleInput] = useState(parsedInit.article);
  const [lawInput, setLawInput] = useState(parsedInit.lawHint);
  const [showManualPicker, setShowManualPicker] = useState(!parsedInit.lawHint);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    source: 'lei-seca' | 'jurisprudencia' | 'web';
    title: string;
    lawName: string;
    text: string;
    savedId?: string;
    isFavorited?: boolean;
  } | null>(null);

  async function runLookup(artQuery: string, lawQuery: string, forceWeb = false) {
    const cleanArt = artQuery.trim();
    const cleanLaw = lawQuery.trim();
    if (!cleanArt && !cleanLaw) return;

    setError(null);
    setLoading(true);

    const artNum = cleanArt
      .match(/(?:art(?:igo)?\.?\s*)?(\d+(?:\.\d{3})*(?:-[A-Za-z]+)?)/i)?.[1]
      ?.replace(/\./g, '')
      .toLowerCase();
    const isJuris = /\b(s[úu]mula|oj|orienta[çc][ãa]o|tema|tese)\b/i.test(`${cleanArt} ${cleanLaw}`);

    // 1. Procura localmente (Jurisprudência e Lei Seca) se não for forceWeb
    if (!forceWeb) {
      if (isJuris && artNum) {
        try {
          const rawJ = localStorage.getItem(`sf_jurisprudencia_${profileId}`);
          const listJ: JurisStored[] = rawJ ? JSON.parse(rawJ) : [];
          if (Array.isArray(listJ)) {
            const matchJ = listJ.find((j) => {
              const numMatch = j.numero.replace(/\D/g, '') === artNum.replace(/\D/g, '');
              if (!numMatch) return false;
              if (/\bTST\b/i.test(cleanLaw) && j.tribunal !== 'TST') return false;
              if (/\bSTF\b/i.test(cleanLaw) && j.tribunal !== 'STF') return false;
              if (/\bSTJ\b/i.test(cleanLaw) && j.tribunal !== 'STJ') return false;
              return true;
            });
            if (matchJ) {
              setResult({
                source: 'jurisprudencia',
                title: `${matchJ.tipo} ${matchJ.numero} – ${matchJ.tribunal}`,
                lawName: matchJ.tribunal,
                text: matchJ.texto,
                savedId: matchJ.id,
                isFavorited: Boolean(matchJ.favorito),
              });
              setLoading(false);
              return;
            }
          }
        } catch {
          // ignore
        }
      }

      try {
        const rawLS = localStorage.getItem(`sf_lei_seca_${profileId}`);
        const listLS: LeiSecaStored[] = rawLS ? JSON.parse(rawLS) : [];
        if (Array.isArray(listLS)) {
          const normLaw = cleanLaw.toLowerCase().replace(/[^a-z0-9]/g, '');
          const sorted = [...listLS].sort((a, b) => {
            const aMatch =
              normLaw &&
              `${a.lawName || ''} ${a.title || ''}`.toLowerCase().replace(/[^a-z0-9]/g, '').includes(normLaw)
                ? 1
                : 0;
            const bMatch =
              normLaw &&
              `${b.lawName || ''} ${b.title || ''}`.toLowerCase().replace(/[^a-z0-9]/g, '').includes(normLaw)
                ? 1
                : 0;
            return bMatch - aMatch;
          });

          for (const item of sorted) {
            if (!item.rawText) continue;
            if (normLaw) {
              const hay = `${item.lawName || ''} ${item.title || ''}`.toLowerCase().replace(/[^a-z0-9]/g, '');
              if (!hay.includes(normLaw)) continue;
            }
            if (artNum && !isJuris) {
              const snippet = extractArticleSnippet(item.rawText, artNum);
              if (snippet) {
                const blocks = parseLeiSecaBlocks(item.rawText, item.lawName || cleanLaw || 'LEI');
                const artBlock = blocks.find(
                  (b) =>
                    b.kind === 'artigo' &&
                    (b.marker.match(/\d+(?:\.\d{3})*(?:-[A-Za-z]+)?/)?.[0]?.replace(/\./g, '').toLowerCase() || '') ===
                      artNum
                );
                setResult({
                  source: 'lei-seca',
                  title: cleanArt,
                  lawName: item.lawName || cleanLaw || 'Lei Seca',
                  text: snippet,
                  savedId: item.id,
                  isFavorited: artBlock
                    ? Boolean(item.favoriteBlocks?.[artBlock.id] || item.favorite)
                    : Boolean(item.favorite),
                });
                setLoading(false);
                return;
              }
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // Se ainda não tem lei identificada e não clicou em buscar na internet, pede para escolher a lei manualmente
    if (!cleanLaw && !forceWeb) {
      setShowManualPicker(true);
      setLoading(false);
      setError(
        `Não identifiquei automaticamente de qual lei ou tribunal é "${cleanArt}". Selecione a lei abaixo e clique em Procurar.`
      );
      return;
    }

    // 2. Busca na internet via /api/gemini e salva na Lei Seca
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'fetch_law_article',
          article: cleanArt,
          lawHint: cleanLaw,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.rawText) {
        throw new Error(json.error || 'Não encontrei esse dispositivo. Ajuste a lei/número acima e tente novamente.');
      }

      const now = new Date().toISOString();
      const created: LeiSecaStored = {
        id: `ls_web_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        subjectId: '',
        lawName: String(json.data.lawName || cleanLaw || '').trim(),
        title: String(json.data.title || cleanArt).trim(),
        rawText: String(json.data.rawText).trim(),
        note: '',
        studied: false,
        readCount: 0,
        highlights: {},
        createdAt: now,
        updatedAt: now,
      };
      try {
        const lsKey = `sf_lei_seca_${profileId}`;
        const raw = localStorage.getItem(lsKey);
        const prev = raw ? JSON.parse(raw) : [];
        const next = Array.isArray(prev) ? [created, ...prev] : [created];
        localStorage.setItem(lsKey, JSON.stringify(next));
        if (profile?.user_id && profile?.id) pushLeiSecaToCloud(profile.user_id, profile.id);
      } catch {
        // ignore
      }

      setResult({
        source: 'web',
        title: created.title || cleanArt,
        lawName: created.lawName || cleanLaw,
        text: created.rawText || '',
        savedId: created.id,
        isFavorited: false,
      });
      setShowManualPicker(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar lei.');
      setShowManualPicker(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void runLookup(parsedInit.article, parsedInit.lawHint, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleToggleFavorite() {
    if (!result?.savedId || result.source === 'jurisprudencia') return;
    const lsKey = `sf_lei_seca_${profileId}`;
    try {
      const raw = localStorage.getItem(lsKey);
      const list: LeiSecaStored[] = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return;
      const targetNum = articleInput
        .match(/(?:art(?:igo)?\.?\s*)?(\d+(?:\.\d{3})*(?:-[A-Za-z]+)?)/i)?.[1]
        ?.replace(/\./g, '')
        .toLowerCase();
      let nextFav = !result.isFavorited;
      const updated = list.map((item) => {
        if (item.id !== result.savedId) return item;
        const blocks = parseLeiSecaBlocks(item.rawText || '', item.lawName || 'LEI');
        const artBlock = targetNum
          ? blocks.find(
              (b) =>
                b.kind === 'artigo' &&
                (b.marker.match(/\d+(?:\.\d{3})*(?:-[A-Za-z]+)?/)?.[0]?.replace(/\./g, '').toLowerCase() || '') ===
                  targetNum
            )
          : undefined;
        if (artBlock) {
          const nextFavBlocks = { ...(item.favoriteBlocks || {}) };
          if (nextFavBlocks[artBlock.id]) {
            delete nextFavBlocks[artBlock.id];
            nextFav = false;
          } else {
            nextFavBlocks[artBlock.id] = true;
            nextFav = true;
          }
          return { ...item, favoriteBlocks: nextFavBlocks, updatedAt: new Date().toISOString() };
        }
        nextFav = !item.favorite;
        return { ...item, favorite: nextFav, updatedAt: new Date().toISOString() };
      });
      localStorage.setItem(lsKey, JSON.stringify(updated));
      if (profile?.user_id && profile?.id) pushLeiSecaToCloud(profile.user_id, profile.id);
      window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT, { detail: { scope: 'lei-seca' } }));
      setResult((prev) => (prev ? { ...prev, isFavorited: nextFav } : prev));
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] flex flex-col card-surface rounded-3xl shadow-2xl overflow-hidden animate-fade-in-up"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-theme flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-extrabold text-sm truncate">
                  {result?.title || articleInput || 'Consultar Lei / Súmula'}
                </h3>
                {(result?.lawName || lawInput) && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                    {result?.lawName || lawInput}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-theme">
                Seleção manual de Lei / Súmula · Feche para continuar de onde parou
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {result?.savedId && result.source !== 'jurisprudencia' && (
              <button
                type="button"
                onClick={handleToggleFavorite}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border transition ${
                  result.isFavorited
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-500'
                    : 'border-theme subtle-surface text-muted-theme hover:text-amber-500'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${result.isFavorited ? 'fill-amber-400 text-amber-400' : ''}`} />
                <span className="hidden sm:inline">{result.isFavorited ? 'Favoritado' : 'Favoritar'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowManualPicker((v) => !v)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 border transition ${
                showManualPicker
                  ? 'border-indigo-500 bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                  : 'border-theme subtle-surface hover:border-indigo-500/50'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Escolher Lei</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl subtle-surface hover:opacity-80"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Seletor manual de Lei / Súmula */}
        {showManualPicker && (
          <div className="px-5 py-3.5 border-b border-theme bg-[var(--bg-subtle)]/50 space-y-2.5 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {LAW_PRESET_CHIPS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setLawInput(preset);
                    void runLookup(articleInput, preset, false);
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                    lawInput.toLowerCase() === preset.toLowerCase()
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'subtle-surface border-theme hover:border-indigo-500/50'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                value={articleInput}
                onChange={(e) => setArticleInput(e.target.value)}
                placeholder="Ex: Art. 448, Súmula 331, OJ 394"
                className="rounded-xl bg-[var(--bg-card)] border border-theme px-3 py-2 text-xs font-semibold"
              />
              <input
                value={lawInput}
                onChange={(e) => setLawInput(e.target.value)}
                placeholder="Lei ou Tribunal (ex: CLT, CF/88, Lei 6.019/74, TST)"
                className="rounded-xl bg-[var(--bg-card)] border border-theme px-3 py-2 text-xs font-semibold"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void runLookup(articleInput, lawInput, false)}
                className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Search className="w-3.5 h-3.5" />
                Procurar (Local / Auto)
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void runLookup(articleInput, lawInput, true)}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Globe className="w-3.5 h-3.5" />
                Buscar na Internet
              </button>
            </div>
          </div>
        )}

        {/* Corpo */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
              <p className="text-sm font-semibold">
                Buscando {articleInput} {lawInput ? `(${lawInput})` : ''}...
              </p>
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
              {error}
            </div>
          ) : result ? (
            result.source === 'jurisprudencia' ? (
              <div className="rounded-2xl p-4 subtle-surface border border-theme text-sm leading-relaxed whitespace-pre-wrap">
                {result.text}
              </div>
            ) : (
              <LegalBlocksView
                blocks={parseLeiSecaBlocks(result.text, result.lawName || 'LEI')}
                interactive={false}
                targetArtNum={
                  articleInput
                    .match(/(?:art(?:igo)?\.?\s*)?(\d+(?:\.\d{3})*(?:-[A-Za-z]+)?)/i)?.[1]
                    ?.replace(/\./g, '')
                    .toLowerCase()
                }
              />
            )
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-theme flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-subtle)]/40">
          <button
            type="button"
            onClick={() => {
              const targetRoute =
                result?.source === 'jurisprudencia'
                  ? `/p/${profileId}/jurisprudencia?q=${encodeURIComponent(articleInput)}`
                  : `/p/${profileId}/lei-seca?q=${encodeURIComponent(`${articleInput} ${lawInput}`.trim())}`;
              onClose();
              router.push(targetRoute);
            }}
            className="px-3.5 py-2 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {result?.source === 'jurisprudencia' ? 'Abrir em Jurisprudência' : 'Abrir na Lei Seca'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold hover:opacity-85"
            >
              Fechar
            </button>
            {result && (
              <button
                type="button"
                onClick={() => {
                  const phrase = initialText.trim();
                  const effectiveArticle = (articleInput || result.title || phrase).trim();
                  const effectiveLaw = (lawInput || result.lawName || '').trim();
                  if (phrase) {
                    const ovKey = `sf_law_ref_overrides_${profileId}`;
                    try {
                      const rawOv = localStorage.getItem(ovKey);
                      const prevOv = rawOv ? JSON.parse(rawOv) : [];
                      const listOv = Array.isArray(prevOv) ? prevOv : [];
                      const normPhrase = phrase.toLowerCase();
                      const nextOv = [
                        { phrase, article: effectiveArticle, lawHint: effectiveLaw },
                        ...listOv.filter(
                          (x: { phrase?: string }) => (x?.phrase || '').trim().toLowerCase() !== normPhrase
                        ),
                      ].slice(0, 300);
                      localStorage.setItem(ovKey, JSON.stringify(nextOv));
                      window.dispatchEvent(new Event('sf-law-overrides-updated'));
                    } catch {
                      // ignore
                    }
                  }
                  if (result.source !== 'jurisprudencia' && !result.savedId && result.text) {
                    const lsKey = `sf_lei_seca_${profileId}`;
                    const now = new Date().toISOString();
                    try {
                      const rawLs = localStorage.getItem(lsKey);
                      const prevLs = rawLs ? JSON.parse(rawLs) : [];
                      const created: LeiSecaStored = {
                        id: `ls_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        subjectId: '',
                        lawName: effectiveLaw,
                        title: effectiveArticle,
                        rawText: result.text,
                        note: '',
                        studied: false,
                        readCount: 0,
                        highlights: {},
                        createdAt: now,
                        updatedAt: now,
                      };
                      localStorage.setItem(
                        lsKey,
                        JSON.stringify(Array.isArray(prevLs) ? [created, ...prevLs] : [created])
                      );
                      if (profile?.user_id && profile?.id) {
                        pushLeiSecaToCloud(profile.user_id, profile.id);
                      }
                      window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT, { detail: { scope: 'lei-seca' } }));
                    } catch {
                      // ignore
                    }
                  }
                  notify(
                    `Link "${phrase || effectiveArticle}" salvo (${effectiveLaw || 'Lei Seca'})!`,
                    'success'
                  );
                  onClose();
                }}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Check className="w-3.5 h-3.5" />
                Salvar e fechar
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
