'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProfile } from '@/components/ProfileProvider';
import { useGlobal } from '@/components/GlobalProvider';
import { CLOUD_SYNC_EVENT } from '@/lib/cloudSync';
import { compressImageFileToDataUrl, getImageFileFromClipboard } from '@/lib/imageCompress';
import { formatDateBR, todayISO } from '@/lib/utils';
import {
  REDACAO_PRESETS,
  SIMULADO_REDACAO_FORMULAS,
  buildCriteriaFromPreset,
  computeRedacaoStats,
  loadRedacoesLocal,
  loadSimuladoRedacaoLinksLocal,
  recalcRedacaoTotals,
  saveRedacoesLocal,
  saveSimuladoRedacaoLinksLocal,
  type RedacaoCriterion,
  type RedacaoItem,
  type RedacaoPresetId,
  type RedacaoStatus,
  type SimuladoRedacaoFormulaId,
  type SimuladoRedacaoLink,
} from '@/lib/redacaoSync';
import {
  PenTool,
  Plus,
  Search,
  Edit3,
  Trash2,
  X,
  Image as ImageIcon,
  FileText,
  MessageSquare,
  Award,
  Check,
  Upload,
  Maximize2,
  ClipboardCheck,
  BarChart3,
  Clock,
  AlignLeft,
} from 'lucide-react';

const STATUS_META: Record<
  RedacaoStatus,
  { label: string; badgeClass: string }
> = {
  corrigida: {
    label: 'Corrigida',
    badgeClass:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35',
  },
  rascunho: {
    label: 'Rascunho / Aguardando',
    badgeClass:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
  },
  reescrita: {
    label: 'Reescrita',
    badgeClass:
      'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
  },
};

function scoreColorClass(pct: number): string {
  if (pct >= 80) return 'text-emerald-600 dark:text-emerald-400';
  if (pct >= 60) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

function scoreBarColor(pct: number): string {
  if (pct >= 80) return '#10b981';
  if (pct >= 60) return '#f59e0b';
  return '#f43f5e';
}

export default function RedacoesPage() {
  const { profile, simulados } = useProfile();
  const { notify } = useGlobal();

  const profileId = profile?.id || '';
  const userId = profile?.user_id || '';

  const [items, setItems] = useState<RedacaoItem[]>([]);
  const [links, setLinks] = useState<SimuladoRedacaoLink[]>([]);

  // Filtros
  const [search, setSearch] = useState('');
  const [filterBoard, setFilterBoard] = useState('all');
  const [filterStatus, setFilterStatus] = useState<'all' | RedacaoStatus>('all');

  // Visualização completa + zoom imagem
  const [viewingItem, setViewingItem] = useState<RedacaoItem | null>(null);
  const [viewImageTab, setViewImageTab] = useState<'original' | 'correction'>('original');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // Modal Criar / Editar
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [theme, setTheme] = useState('');
  const [date, setDate] = useState(todayISO());
  const [board, setBoard] = useState('FCC');
  const [presetId, setPresetId] = useState<RedacaoPresetId>('fcc_100');
  const [status, setStatus] = useState<RedacaoStatus>('corrigida');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [linesCount, setLinesCount] = useState('30');
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [correctionImageDataUrl, setCorrectionImageDataUrl] = useState<string | undefined>(
    undefined
  );
  const [transcription, setTranscription] = useState('');
  const [teacherComment, setTeacherComment] = useState('');
  const [personalNotes, setPersonalNotes] = useState('');
  const [criteria, setCriteria] = useState<RedacaoCriterion[]>(() =>
    buildCriteriaFromPreset('fcc_100')
  );
  const [linkedSimuladoId, setLinkedSimuladoId] = useState('');
  const [linkedFormulaId, setLinkedFormulaId] =
    useState<SimuladoRedacaoFormulaId>('fcc_trt_50_50');
  const [uploadingImg, setUploadingImg] = useState(false);

  const originalFileInputRef = useRef<HTMLInputElement | null>(null);
  const correctionFileInputRef = useRef<HTMLInputElement | null>(null);

  // Carrega dados locais + escuta sync
  useEffect(() => {
    if (!profileId) return;
    const refresh = () => {
      setItems(loadRedacoesLocal(profileId));
      setLinks(loadSimuladoRedacaoLinksLocal(profileId));
    };
    refresh();
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === 'redacoes') {
        refresh();
      }
    };
    window.addEventListener(CLOUD_SYNC_EVENT, handler);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, handler);
  }, [profileId]);

  const stats = useMemo(() => computeRedacaoStats(items), [items]);

  const availableBoards = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => {
      if (it.board?.trim()) set.add(it.board.trim());
    });
    return Array.from(set).sort();
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...items]
      .filter((it) => {
        if (filterBoard !== 'all' && it.board !== filterBoard) return false;
        if (filterStatus !== 'all' && it.status !== filterStatus) return false;
        if (!q) return true;
        return (
          it.theme.toLowerCase().includes(q) ||
          it.transcription.toLowerCase().includes(q) ||
          it.teacherComment.toLowerCase().includes(q) ||
          (it.personalNotes || '').toLowerCase().includes(q) ||
          it.board.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.createdAt.localeCompare(a.createdAt));
  }, [items, search, filterBoard, filterStatus]);

  const draftTotals = useMemo(() => recalcRedacaoTotals(criteria), [criteria]);

  const wordCount = useMemo(() => {
    const trimmed = transcription.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }, [transcription]);

  function resetFormForNew() {
    setEditingId(null);
    setTheme('');
    setDate(todayISO());
    setBoard('FCC');
    setPresetId('fcc_100');
    setStatus('corrigida');
    setDurationMinutes('60');
    setLinesCount('30');
    setImageDataUrl(undefined);
    setCorrectionImageDataUrl(undefined);
    setTranscription('');
    setTeacherComment('');
    setPersonalNotes('');
    setCriteria(buildCriteriaFromPreset('fcc_100'));
    setLinkedSimuladoId('');
    setLinkedFormulaId('fcc_trt_50_50');
  }

  function openNewModal() {
    resetFormForNew();
    setShowModal(true);
  }

  function openEditModal(item: RedacaoItem) {
    setEditingId(item.id);
    setTheme(item.theme);
    setDate(item.date || todayISO());
    setBoard(item.board || 'FCC');
    setPresetId(item.presetId || 'fcc_100');
    setStatus(item.status || 'corrigida');
    setDurationMinutes(item.durationMinutes ? String(item.durationMinutes) : '');
    setLinesCount(item.linesCount ? String(item.linesCount) : '');
    setImageDataUrl(item.imageDataUrl);
    setCorrectionImageDataUrl(item.correctionImageDataUrl);
    setTranscription(item.transcription || '');
    setTeacherComment(item.teacherComment || '');
    setPersonalNotes(item.personalNotes || '');
    setCriteria(
      item.criteria?.length ? item.criteria.map((c) => ({ ...c })) : buildCriteriaFromPreset('fcc_100')
    );
    const existingLink = links.find((l) => l.redacaoId === item.id);
    setLinkedSimuladoId(existingLink?.simuladoId || '');
    setLinkedFormulaId(existingLink?.formulaId || 'fcc_trt_50_50');
    setViewingItem(null);
    setShowModal(true);
  }

  function handlePresetChange(nextPreset: RedacaoPresetId) {
    setPresetId(nextPreset);
    const def = REDACAO_PRESETS.find((p) => p.id === nextPreset);
    if (def && nextPreset !== 'custom') {
      setBoard(def.boardDefault);
    }
    setCriteria(buildCriteriaFromPreset(nextPreset));
  }

  function updateCriterion(index: number, patch: Partial<RedacaoCriterion>) {
    setCriteria((prev) =>
      prev.map((c, i) => (i === index ? { ...c, ...patch } : c))
    );
  }

  function addCustomCriterion() {
    setCriteria((prev) => [
      ...prev,
      {
        id: `crit_${Date.now()}_${prev.length + 1}`,
        name: `Critério ${prev.length + 1}`,
        subtitle: '',
        description: '',
        maxScore: 10,
        score: 0,
      },
    ]);
  }

  function removeCriterion(index: number) {
    setCriteria((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleImageFile(file: File, target: 'original' | 'correction') {
    setUploadingImg(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1400, 0.8);
      if (target === 'original') {
        setImageDataUrl(dataUrl);
      } else {
        setCorrectionImageDataUrl(dataUrl);
      }
      notify('Imagem anexada e otimizada com sucesso!', 'success');
    } catch {
      notify('Não foi possível processar a imagem selecionada.', 'error');
    } finally {
      setUploadingImg(false);
    }
  }

  async function handleModalPaste(e: React.ClipboardEvent) {
    const file = getImageFileFromClipboard(e);
    if (!file) return;
    e.preventDefault();
    await handleImageFile(file, imageDataUrl ? 'correction' : 'original');
  }

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!profileId) return;
    const cleanTheme = theme.trim();
    if (!cleanTheme) {
      notify('Informe o tema da redação.', 'info');
      return;
    }

    const cleanCriteria = criteria
      .filter((c) => c.name.trim().length > 0)
      .map((c) => ({
        ...c,
        name: c.name.trim(),
        maxScore: Math.max(0, Number(c.maxScore) || 0),
        score: Math.min(Math.max(0, Number(c.score) || 0), Math.max(0, Number(c.maxScore) || 0)),
      }));

    const totals = recalcRedacaoTotals(cleanCriteria);
    const nowIso = new Date().toISOString();
    const id = editingId || `red_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const prevItem = editingId ? items.find((i) => i.id === editingId) : undefined;
    const savedItem: RedacaoItem = {
      id,
      theme: cleanTheme,
      date: date || todayISO(),
      board: board.trim() || 'FCC',
      presetId,
      status,
      durationMinutes: durationMinutes ? Math.max(0, Number(durationMinutes)) : undefined,
      linesCount: linesCount ? Math.max(0, Number(linesCount)) : undefined,
      imageDataUrl,
      correctionImageDataUrl,
      transcription: transcription.trim(),
      teacherComment: teacherComment.trim(),
      personalNotes: personalNotes.trim() || undefined,
      criteria: cleanCriteria,
      totalScore: totals.totalScore,
      maxScore: totals.maxScore,
      normalizedPct: totals.normalizedPct,
      createdAt: prevItem?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    const nextItems = editingId
      ? items.map((i) => (i.id === editingId ? savedItem : i))
      : [savedItem, ...items];

    setItems(nextItems);
    saveRedacoesLocal(profileId, nextItems, userId);

    // Atualiza vínculo com simulado se selecionado
    let nextLinks = links.filter((l) => l.redacaoId !== id);
    if (linkedSimuladoId) {
      nextLinks = nextLinks.filter((l) => l.simuladoId !== linkedSimuladoId);
      nextLinks.push({
        simuladoId: linkedSimuladoId,
        redacaoId: id,
        formulaId: linkedFormulaId,
        updatedAt: nowIso,
      });
    }
    setLinks(nextLinks);
    saveSimuladoRedacaoLinksLocal(profileId, nextLinks, userId);

    setShowModal(false);
    notify(
      editingId ? 'Redação atualizada com sucesso!' : 'Redação cadastrada com sucesso!',
      'success'
    );
  }

  function handleDelete(item: RedacaoItem) {
    if (!profileId) return;
    if (!confirm(`Excluir a redação "${item.theme}"?`)) return;
    const nextItems = items.filter((i) => i.id !== item.id);
    const nextLinks = links.filter((l) => l.redacaoId !== item.id);
    setItems(nextItems);
    setLinks(nextLinks);
    saveRedacoesLocal(profileId, nextItems, userId, [item.id]);
    saveSimuladoRedacaoLinksLocal(profileId, nextLinks, userId);
    if (viewingItem?.id === item.id) setViewingItem(null);
    notify('Redação excluída.', 'info');
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2.5">
            <PenTool className="w-6 h-6 text-rose-500" />
            Redações
          </h1>
          <p className="text-xs text-muted-theme mt-0.5">
            Cadastre seus textos, fotos da folha manuscrita, comentários do professor e notas por critério da banca.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          className="px-4 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-sm transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          Nova Redação
        </button>
      </div>

      {/* KPIs principais */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-theme bg-white dark:bg-[#0f172a] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Redações Feitas
          </p>
          <p className="text-2xl font-extrabold mt-1">{stats.total}</p>
          <p className="text-[11px] text-muted-theme mt-0.5">
            {stats.corrigidas} com nota lançada
          </p>
        </div>
        <div className="rounded-2xl border border-theme bg-white dark:bg-[#0f172a] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Nota Média Geral
          </p>
          <p className={`text-2xl font-extrabold mt-1 ${stats.corrigidas > 0 ? scoreColorClass(stats.avgNormalizedPct) : ''}`}>
            {stats.corrigidas > 0 ? `${stats.avgNormalizedPct.toFixed(1)}%` : '—'}
          </p>
          <p className="text-[11px] text-muted-theme mt-0.5">
            {stats.corrigidas > 0
              ? `equiv. ${(stats.avgNormalizedPct / 10).toFixed(2)} / 10`
              : 'Cadastre uma nota'}
          </p>
        </div>
        <div className="rounded-2xl border border-theme bg-white dark:bg-[#0f172a] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Melhor Nota
          </p>
          <p className="text-2xl font-extrabold mt-1 text-emerald-600 dark:text-emerald-400">
            {stats.corrigidas > 0 ? `${stats.bestNormalizedPct.toFixed(1)}%` : '—'}
          </p>
          <p className="text-[11px] text-muted-theme mt-0.5">
            {stats.corrigidas > 0 ? 'Recorde pessoal' : 'Sem registros ainda'}
          </p>
        </div>
        <div className="rounded-2xl border border-theme bg-white dark:bg-[#0f172a] p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Vinculadas a Simulados
          </p>
          <p className="text-2xl font-extrabold mt-1 text-indigo-600 dark:text-indigo-400">
            {links.filter((l) => items.some((i) => i.id === l.redacaoId)).length}
          </p>
          <p className="text-[11px] text-muted-theme mt-0.5">
            Integradas à nota final
          </p>
        </div>
      </div>

      {/* Média por Critério */}
      {stats.byCriterion.length > 0 && (
        <div className="rounded-2xl border border-theme bg-white dark:bg-[#0f172a] p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-teal-500" />
              Média por Critério da Banca
            </h2>
            <span className="text-[11px] text-muted-theme">
              Baseado em {stats.corrigidas} {stats.corrigidas === 1 ? 'redação avaliada' : 'redações avaliadas'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {stats.byCriterion.map((c) => (
              <div
                key={c.key}
                className="rounded-xl border border-theme subtle-surface p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold truncate" title={c.name}>
                    {c.name}
                  </span>
                  <span className={`font-extrabold shrink-0 ${scoreColorClass(c.avgPct)}`}>
                    {c.avgScore.toFixed(1)}/{c.avgMax.toFixed(1)} ({c.avgPct.toFixed(0)}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.min(100, c.avgPct)}%`,
                      backgroundColor: scoreBarColor(c.avgPct),
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Barra de Busca e Filtros */}
      <div className="rounded-2xl border border-theme bg-white dark:bg-[#0f172a] p-4 shadow-sm flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted-theme absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por tema, transcrição ou comentário do professor..."
            className="w-full pl-10 pr-4 py-2 rounded-xl subtle-surface border border-theme text-xs focus:outline-none focus:border-teal-500"
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterBoard}
            onChange={(e) => setFilterBoard(e.target.value)}
            className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-medium"
          >
            <option value="all">Todas as bancas</option>
            {availableBoards.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | RedacaoStatus)}
            className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-medium"
          >
            <option value="all">Todos os status</option>
            <option value="corrigida">Corrigida</option>
            <option value="rascunho">Rascunho / Aguardando</option>
            <option value="reescrita">Reescrita</option>
          </select>
        </div>
      </div>

      {/* Lista / Grade de Redações */}
      {filteredItems.length === 0 ? (
        <div className="rounded-3xl border border-theme bg-white dark:bg-[#0f172a] p-12 text-center space-y-3 shadow-sm">
          <PenTool className="w-10 h-10 mx-auto text-rose-500 opacity-75" />
          <p className="font-bold text-base">
            {items.length === 0 ? 'Nenhuma redação cadastrada ainda' : 'Nenhuma redação encontrada'}
          </p>
          <p className="text-xs text-muted-theme max-w-md mx-auto">
            Clique em <strong>Nova Redação</strong> para registrar seu tema, foto da folha manuscrita, transcrição, comentário do professor e notas nos critérios da FCC (Conteúdo 40 / Estrutura 30 / Expressão 30).
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item) => {
            const st = STATUS_META[item.status] || STATUS_META.corrigida;
            const simLink = links.find((l) => l.redacaoId === item.id);
            const linkedSim = simLink ? simulados.find((s) => s.id === simLink.simuladoId) : undefined;
            return (
              <div
                key={item.id}
                onClick={() => {
                  setViewImageTab(item.imageDataUrl ? 'original' : 'correction');
                  setViewingItem(item);
                }}
                className="cursor-pointer rounded-2xl border border-theme bg-white dark:bg-[#0f172a] hover:border-teal-500/60 p-4 flex flex-col justify-between gap-3 shadow-sm transition group"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                        {item.board}
                      </span>
                      <span className={`px-2 py-0.5 rounded-lg text-[10px] font-bold border ${st.badgeClass}`}>
                        {st.label}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-theme shrink-0">
                      {formatDateBR(item.date)}
                    </span>
                  </div>

                  <h3 className="font-bold text-sm leading-snug line-clamp-2 group-hover:text-teal-600 dark:group-hover:text-teal-400 transition">
                    {item.theme}
                  </h3>

                  {/* Nota principal */}
                  <div className="flex items-baseline justify-between gap-2 pt-1">
                    <div>
                      <span className={`text-2xl font-extrabold ${scoreColorClass(item.normalizedPct)}`}>
                        {item.totalScore}
                      </span>
                      <span className="text-xs text-muted-theme font-semibold">
                        {' '}
                        / {item.maxScore} pts
                      </span>
                    </div>
                    <span className={`text-xs font-extrabold px-2 py-0.5 rounded-lg subtle-surface ${scoreColorClass(item.normalizedPct)}`}>
                      {item.normalizedPct.toFixed(1)}%
                    </span>
                  </div>

                  {/* Mini-barras dos critérios */}
                  {item.criteria.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {item.criteria.slice(0, 4).map((c) => {
                        const cpct = c.maxScore > 0 ? Math.round((c.score / c.maxScore) * 100) : 0;
                        return (
                          <div key={c.id} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[11px] gap-2">
                              <span className="text-muted-theme truncate">{c.name}</span>
                              <span className="font-bold shrink-0">
                                {c.score}/{c.maxScore}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, cpct)}%`,
                                  backgroundColor: scoreBarColor(cpct),
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                      {item.criteria.length > 4 && (
                        <p className="text-[10px] text-muted-theme">
                          +{item.criteria.length - 4} critérios...
                        </p>
                      )}
                    </div>
                  )}

                  {linkedSim && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-indigo-500/12 border border-indigo-500/30 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 max-w-full">
                      <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Simulado: {linkedSim.title}</span>
                    </div>
                  )}
                </div>

                {/* Rodapé do card */}
                <div className="pt-2.5 border-t border-theme flex items-center justify-between gap-2 text-[11px] text-muted-theme">
                  <div className="flex items-center gap-2.5">
                    {item.imageDataUrl && (
                      <span className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 font-semibold">
                        <ImageIcon className="w-3.5 h-3.5" /> Foto
                      </span>
                    )}
                    {item.transcription && (
                      <span className="inline-flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5" /> Texto
                      </span>
                    )}
                    {item.teacherComment && (
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="w-3.5 h-3.5" /> Prof.
                      </span>
                    )}
                  </div>
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="p-1.5 rounded-lg hover:bg-teal-500/15 hover:text-teal-600 transition"
                      title="Editar redação"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="p-1.5 rounded-lg hover:bg-rose-500/15 hover:text-rose-500 transition"
                      title="Excluir redação"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL VISUALIZAR REDAÇÃO COMPLETA */}
      {viewingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={() => setViewingItem(null)}
        >
          <div
            className="w-full max-w-4xl rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                    {viewingItem.board}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${
                      (STATUS_META[viewingItem.status] || STATUS_META.corrigida).badgeClass
                    }`}
                  >
                    {(STATUS_META[viewingItem.status] || STATUS_META.corrigida).label}
                  </span>
                  <span className="text-xs text-muted-theme">
                    {formatDateBR(viewingItem.date)}
                  </span>
                  {viewingItem.durationMinutes ? (
                    <span className="text-xs text-muted-theme inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> {viewingItem.durationMinutes} min
                    </span>
                  ) : null}
                  {viewingItem.linesCount ? (
                    <span className="text-xs text-muted-theme inline-flex items-center gap-1">
                      <AlignLeft className="w-3.5 h-3.5" /> {viewingItem.linesCount} linhas
                    </span>
                  ) : null}
                </div>
                <h2 className="text-lg font-extrabold">{viewingItem.theme}</h2>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openEditModal(viewingItem)}
                  className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Editar
                </button>
                <button
                  type="button"
                  onClick={() => setViewingItem(null)}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {/* Resumo de Notas por Critério */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-muted-theme flex items-center gap-1.5">
                    <Award className="w-4 h-4 text-teal-500" /> Espelho de Notas por Critério
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className={`text-2xl font-extrabold ${scoreColorClass(viewingItem.normalizedPct)}`}>
                      {viewingItem.totalScore} / {viewingItem.maxScore} pts
                    </span>
                    <span className="text-xs font-bold text-muted-theme">
                      ({viewingItem.normalizedPct.toFixed(1)}%)
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {viewingItem.criteria.map((c) => {
                    const cpct = c.maxScore > 0 ? Math.round((c.score / c.maxScore) * 100) : 0;
                    return (
                      <div
                        key={c.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold">{c.name}</span>
                          <span className={`font-extrabold ${scoreColorClass(cpct)}`}>
                            {c.score} / {c.maxScore}
                          </span>
                        </div>
                        {c.subtitle && (
                          <p className="text-[10px] text-muted-theme">{c.subtitle}</p>
                        )}
                        <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, cpct)}%`,
                              backgroundColor: scoreBarColor(cpct),
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Imagens da Redação / Correção */}
              {(viewingItem.imageDataUrl || viewingItem.correctionImageDataUrl) && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      {viewingItem.imageDataUrl && (
                        <button
                          type="button"
                          onClick={() => setViewImageTab('original')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                            viewImageTab === 'original'
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'border-slate-300 dark:border-slate-700 text-muted-theme'
                          }`}
                        >
                          Folha da Redação
                        </button>
                      )}
                      {viewingItem.correctionImageDataUrl && (
                        <button
                          type="button"
                          onClick={() => setViewImageTab('correction')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                            viewImageTab === 'correction'
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'border-slate-300 dark:border-slate-700 text-muted-theme'
                          }`}
                        >
                          Folha Corrigida / Espelho
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setZoomImageUrl(
                          viewImageTab === 'correction'
                            ? viewingItem.correctionImageDataUrl || viewingItem.imageDataUrl || null
                            : viewingItem.imageDataUrl || viewingItem.correctionImageDataUrl || null
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <Maximize2 className="w-3.5 h-3.5" /> Ampliar imagem
                    </button>
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-950 flex justify-center">
                    <img
                      src={
                        viewImageTab === 'correction'
                          ? viewingItem.correctionImageDataUrl || viewingItem.imageDataUrl
                          : viewingItem.imageDataUrl || viewingItem.correctionImageDataUrl
                      }
                      alt="Imagem da redação"
                      className="max-h-[460px] w-auto object-contain cursor-zoom-in"
                      onClick={() =>
                        setZoomImageUrl(
                          viewImageTab === 'correction'
                            ? viewingItem.correctionImageDataUrl || viewingItem.imageDataUrl || null
                            : viewingItem.imageDataUrl || viewingItem.correctionImageDataUrl || null
                        )
                      }
                    />
                  </div>
                </div>
              )}

              {/* Comentário do Professor */}
              {viewingItem.teacherComment && (
                <div className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-4 space-y-1.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4" /> Comentário do Professor
                  </h3>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">
                    {viewingItem.teacherComment}
                  </p>
                </div>
              )}

              {/* Transcrição */}
              {viewingItem.transcription && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-1.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-theme flex items-center gap-1.5">
                    <FileText className="w-4 h-4" /> Transcrição da Redação
                  </h3>
                  <p className="text-sm whitespace-pre-wrap leading-relaxed">
                    {viewingItem.transcription}
                  </p>
                </div>
              )}

              {/* Anotações Pessoais */}
              {viewingItem.personalNotes && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-1">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-theme">
                    Anotações Pessoais / Pontos a Melhorar
                  </h3>
                  <p className="text-xs whitespace-pre-wrap leading-relaxed text-muted-theme">
                    {viewingItem.personalNotes}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LIGHTBOX ZOOM IMAGEM */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setZoomImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setZoomImageUrl(null)}
            className="fixed top-4 right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomImageUrl}
            alt="Redação ampliada"
            className="max-w-full max-h-[92vh] object-contain rounded-xl shadow-2xl"
          />
        </div>
      )}

      {/* MODAL CRIAR / EDITAR REDAÇÃO (OPACO E ALTO CONTRASTE) */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onPaste={handleModalPaste}
        >
          <div className="w-full max-w-4xl rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold">
                  {editingId ? 'Editar Redação' : 'Cadastrar Nova Redação'}
                </h2>
                <p className="text-xs text-muted-theme">
                  Dica: você pode colar uma foto da redação diretamente com Ctrl+V neste formulário.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Dados básicos */}
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold block mb-1">Tema da Redação *</label>
                  <input
                    required
                    value={theme}
                    onChange={(e) => setTheme(e.target.value)}
                    placeholder="Ex: Os desafios da inteligência artificial nas relações de trabalho no Brasil"
                    className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-sm focus:outline-none focus:border-teal-500"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="text-xs font-bold block mb-1">Data</label>
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">Banca</label>
                    <input
                      value={board}
                      onChange={(e) => setBoard(e.target.value)}
                      placeholder="FCC"
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">Status</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as RedacaoStatus)}
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                    >
                      <option value="corrigida">Corrigida</option>
                      <option value="rascunho">Rascunho / Aguardando</option>
                      <option value="reescrita">Reescrita</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">Tempo (min)</label>
                    <input
                      type="number"
                      min={0}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      placeholder="60"
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold block mb-1">Linhas</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={linesCount}
                      onChange={(e) => setLinesCount(e.target.value)}
                      placeholder="30"
                      className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Critérios da Banca e Notas */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-teal-500" />
                      Nota por Critério da Banca
                    </h3>
                    <p className="text-[11px] text-muted-theme">
                      Escolha o barema da banca ou personalize os critérios livremente.
                    </p>
                  </div>
                  <div className="text-right">
                    <span className={`text-xl font-extrabold ${scoreColorClass(draftTotals.normalizedPct)}`}>
                      {draftTotals.totalScore} / {draftTotals.maxScore} pts
                    </span>
                    <span className="block text-[11px] text-muted-theme font-bold">
                      {draftTotals.normalizedPct.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-muted-theme block mb-1">
                    Modelo de Critérios (Barema)
                  </label>
                  <select
                    value={presetId}
                    onChange={(e) => handlePresetChange(e.target.value as RedacaoPresetId)}
                    className="w-full rounded-xl bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold"
                  >
                    {REDACAO_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} — {p.scaleLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2.5">
                  {criteria.map((c, idx) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f172a] p-3 space-y-2"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        <div className="flex-1 min-w-0">
                          <input
                            value={c.name}
                            onChange={(e) => updateCriterion(idx, { name: e.target.value })}
                            placeholder="Nome do critério"
                            className="w-full font-bold text-xs bg-transparent border-b border-transparent focus:border-teal-500 focus:outline-none pb-0.5"
                          />
                          {c.subtitle && (
                            <p className="text-[10px] font-semibold text-teal-600 dark:text-teal-400">
                              {c.subtitle}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <label className="text-[11px] text-muted-theme">Nota:</label>
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            max={c.maxScore}
                            value={c.score}
                            onChange={(e) =>
                              updateCriterion(idx, { score: Number(e.target.value) || 0 })
                            }
                            className="w-20 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-extrabold text-center"
                          />
                          <span className="text-xs text-muted-theme">/</span>
                          <input
                            type="number"
                            step="0.1"
                            min={0.1}
                            value={c.maxScore}
                            onChange={(e) =>
                              updateCriterion(idx, { maxScore: Number(e.target.value) || 0 })
                            }
                            className="w-16 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-xs text-center text-muted-theme"
                            title="Pontuação máxima deste critério"
                          />
                          {criteria.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeCriterion(idx)}
                              className="p-1.5 rounded-lg text-muted-theme hover:text-rose-500 hover:bg-rose-500/10"
                              title="Remover critério"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {c.description && (
                        <p className="text-[11px] text-muted-theme leading-relaxed">
                          {c.description}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={addCustomCriterion}
                  className="px-3 py-1.5 rounded-xl border border-dashed border-slate-400 dark:border-slate-600 text-xs font-bold text-muted-theme hover:text-teal-600 hover:border-teal-500 inline-flex items-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar outro critério
                </button>
              </div>

              {/* Imagens (Redação + Correção) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-teal-500" /> Foto da Redação
                    </span>
                    {imageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setImageDataUrl(undefined)}
                        className="text-[11px] text-rose-500 font-bold hover:underline"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  <input
                    ref={originalFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImageFile(f, 'original');
                      e.target.value = '';
                    }}
                  />
                  {imageDataUrl ? (
                    <img
                      src={imageDataUrl}
                      alt="Prévia redação"
                      className="w-full h-36 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingImg}
                      onClick={() => originalFileInputRef.current?.click()}
                      className="w-full h-28 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-500 flex flex-col items-center justify-center gap-1 text-xs text-muted-theme transition"
                    >
                      <Upload className="w-5 h-5 text-teal-500" />
                      <span>Enviar foto ou colar (Ctrl+V)</span>
                    </button>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-indigo-500" /> Folha Corrigida / Espelho (opcional)
                    </span>
                    {correctionImageDataUrl && (
                      <button
                        type="button"
                        onClick={() => setCorrectionImageDataUrl(undefined)}
                        className="text-[11px] text-rose-500 font-bold hover:underline"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  <input
                    ref={correctionFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImageFile(f, 'correction');
                      e.target.value = '';
                    }}
                  />
                  {correctionImageDataUrl ? (
                    <img
                      src={correctionImageDataUrl}
                      alt="Prévia correção"
                      className="w-full h-36 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingImg}
                      onClick={() => correctionFileInputRef.current?.click()}
                      className="w-full h-28 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-500 flex flex-col items-center justify-center gap-1 text-xs text-muted-theme transition"
                    >
                      <Upload className="w-5 h-5 text-indigo-500" />
                      <span>Enviar imagem do espelho/correção</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Transcrição */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold">Transcrição da Redação (opcional)</label>
                  <span className="text-[11px] text-muted-theme">
                    {wordCount} palavras
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={transcription}
                  onChange={(e) => setTranscription(e.target.value)}
                  placeholder="Digite ou cole aqui a transcrição do seu texto..."
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-3 text-xs leading-relaxed focus:outline-none focus:border-teal-500"
                />
              </div>

              {/* Comentário do Professor */}
              <div>
                <label className="text-xs font-bold block mb-1">
                  Comentário do Professor
                </label>
                <textarea
                  rows={4}
                  value={teacherComment}
                  onChange={(e) => setTeacherComment(e.target.value)}
                  placeholder="Cole aqui o feedback geral do corretor, elogios, descontos e orientações..."
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-3 text-xs leading-relaxed focus:outline-none focus:border-amber-500"
                />
              </div>

              {/* Anotações pessoais */}
              <div>
                <label className="text-xs font-bold block mb-1">
                  Anotações Pessoais / Erros a Evitar na Próxima (opcional)
                </label>
                <textarea
                  rows={2}
                  value={personalNotes}
                  onChange={(e) => setPersonalNotes(e.target.value)}
                  placeholder="Ex: melhorar conectivos no D2, evitar repetição de palavras, atenção à crase..."
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 p-3 text-xs focus:outline-none focus:border-teal-500"
                />
              </div>

              {/* Vincular a Simulado (opcional) */}
              {simulados.length > 0 && (
                <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4 space-y-2.5">
                  <label className="text-xs font-extrabold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4" /> Vincular a um Simulado (opcional)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={linkedSimuladoId}
                      onChange={(e) => setLinkedSimuladoId(e.target.value)}
                      className="rounded-xl bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                    >
                      <option value="">Não vincular a nenhum simulado</option>
                      {simulados.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.title} ({formatDateBR(s.exam_date)})
                        </option>
                      ))}
                    </select>
                    {linkedSimuladoId && (
                      <select
                        value={linkedFormulaId}
                        onChange={(e) =>
                          setLinkedFormulaId(e.target.value as SimuladoRedacaoFormulaId)
                        }
                        className="rounded-xl bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                      >
                        {SIMULADO_REDACAO_FORMULAS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.shortLabel}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Check className="w-4 h-4" />
                  {editingId ? 'Salvar Alterações' : 'Cadastrar Redação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
