'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useProfile } from '@/components/ProfileProvider';
import { useGlobal } from '@/components/GlobalProvider';
import { useAiProviderName } from '@/lib/useAiProvider';
import { DictionaryText } from '@/components/DictionaryText';
import { JurisprudenciaRichText } from '@/components/JurisprudenciaRichText';
import {
  CLOUD_SYNC_EVENT,
  pushJurisprudenciaToCloud,
  pushLeiSecaToCloud,
  trackDeletedIds,
} from '@/lib/cloudSync';
import {
  deleteJurisprudenciaFromSupabase,
  loadJurisprudenciasFromSupabase,
  upsertJurisprudenciaToSupabase,
} from '@/lib/jurisprudenciaSync';
import { scheduleJurisErrorReviews } from '@/lib/jurisprudenciaReviews';
import { HIGHLIGHT_STYLES, nextTone, type HighlightTone } from '@/lib/leiSecaParser';
import { extractPdfTextInBrowser } from '@/lib/pdfBrowser';
import { extractDocxLawText, extractHtmlLawText } from '@/lib/docExtract';
import { addDaysISO, todayISO } from '@/lib/utils';
import {
  ENUNCIADO_TIPOS,
  TRIBUNAIS,
  buildEnunciadoKey,
  extractJurisCandidatesFromLeiSeca,
  formatEnunciadoTitle,
  parseBatchEnunciados,
  parseEnunciadoBlocks,
  splitEmentaFromEnunciado,
  type Enunciado,
  type EnunciadoAiSuggestion,
  type EnunciadoDraft,
  type EnunciadoPrioridade,
  type EnunciadoStatus,
  type EnunciadoTipo,
  type LeiSecaMigrationCandidate,
  type LeiSecaRawArticleLike,
  type Tribunal,
} from '@/lib/jurisprudenciaParser';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileUp,
  Gavel,
  Highlighter,
  History,
  Layers,
  Loader2,
  MessageSquareText,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';

interface SavedLeiSecaOption {
  id: string;
  lawName: string;
  title: string;
}

interface PracticeClozeCard {
  front: string;
  back: string;
}

interface PracticeTFQuestion {
  statement: string;
  isCorrect: boolean;
  justification: string;
}

interface PracticeSessionState {
  item: Enunciado;
  clozeFlashcards: PracticeClozeCard[];
  trueFalseQuestions: PracticeTFQuestion[];
  answers: Record<number, 'Certo' | 'Errado'>;
  savedFlashcards: boolean;
}

interface VigenciaAuditAlert {
  id: string;
  suggestedStatus: EnunciadoStatus;
  dataStatus: string;
  reason: string;
}

interface VigenciaAuditReport {
  summary: string;
  okCount: number;
  totalChecked: number;
  alerts: VigenciaAuditAlert[];
}

export default function JurisprudenciaPage() {
  const { profile, subjects, topics, addFlashcards, addErrorEntry } = useProfile();
  const { notify } = useGlobal();
  const aiName = useAiProviderName();
  const searchParams = useSearchParams();

  const profileId = profile?.id || 'default';
  const userId = profile?.user_id || '';
  const storageKey = `sf_jurisprudencia_${profileId}`;
  const leiSecaStorageKey = `sf_lei_seca_${profileId}`;
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const [items, setItems] = useState<Enunciado[]>([]);
  const [supabaseReady, setSupabaseReady] = useState(false);
  const [leiSecaArticles, setLeiSecaArticles] = useState<LeiSecaRawArticleLike[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [auditingVigencia, setAuditingVigencia] = useState(false);
  const [auditReport, setAuditReport] = useState<VigenciaAuditReport | null>(null);
  const [identifyingFormAi, setIdentifyingFormAi] = useState(false);
  const [identifyingBatchAi, setIdentifyingBatchAi] = useState(false);
  const [openHistoryIds, setOpenHistoryIds] = useState<Record<string, boolean>>({});
  const [visibleCount, setVisibleCount] = useState(25);

  // Filtros
  const [searchQuery, setSearchQuery] = useState('');
  const [tribunalFilter, setTribunalFilter] = useState<Tribunal | 'ALL'>('ALL');
  const [tipoFilter, setTipoFilter] = useState<EnunciadoTipo | 'ALL'>('ALL');
  const [materiaFilter, setMateriaFilter] = useState<string>('ALL');
  const [temaFilter, setTemaFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'study' | 'ALL' | EnunciadoStatus>('study');
  const [readFilter, setReadFilter] = useState<'all' | 'favorites' | 'unread' | 'highlighted'>('all');

  // Modal de cadastro / edição individual
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTribunal, setFormTribunal] = useState<Tribunal>('TST');
  const [formTipo, setFormTipo] = useState<EnunciadoTipo>('Súmula');
  const [formNumero, setFormNumero] = useState('');
  const [formOrigem, setFormOrigem] = useState('');
  const [formTese, setFormTese] = useState('');
  const [formMateria, setFormMateria] = useState('');
  const [formAssunto, setFormAssunto] = useState('');
  const [formTema, setFormTema] = useState('');
  const [formEmenta, setFormEmenta] = useState('');
  const [formTexto, setFormTexto] = useState('');
  const [formStatus, setFormStatus] = useState<EnunciadoStatus>('vigente');
  const [formDataStatus, setFormDataStatus] = useState('');
  const [formHistorico, setFormHistorico] = useState('');
  const [formPrioridade, setFormPrioridade] = useState<EnunciadoPrioridade>('normal');
  const [formArtigos, setFormArtigos] = useState('');
  const [formComentario, setFormComentario] = useState('');
  const [formComentarioAi, setFormComentarioAi] = useState(false);
  const [formNote, setFormNote] = useState('');
  const [formFonte, setFormFonte] = useState('');

  // Rascunho de comentário gerado por IA dentro do formulário (só aplica após confirmar)
  const [aiCommentDraft, setAiCommentDraft] = useState<{ comentario: string; tese: string } | null>(null);
  const [generatingFormComment, setGeneratingFormComment] = useState(false);

  // Modal de importação em lote / arquivo
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchRawText, setBatchRawText] = useState('');
  const [batchDefaultTribunal, setBatchDefaultTribunal] = useState<Tribunal>('TST');
  const [batchDefaultTipo, setBatchDefaultTipo] = useState<EnunciadoTipo>('Súmula');
  const [batchDefaultMateria, setBatchDefaultMateria] = useState('');
  const [batchFonte, setBatchFonte] = useState('');
  const [batchPreview, setBatchPreview] = useState<EnunciadoDraft[]>([]);
  const [extractingFile, setExtractingFile] = useState(false);

  // Assistente de Migração da Lei Seca
  const [showMigrationModal, setShowMigrationModal] = useState(false);
  const [manualTribunalBySource, setManualTribunalBySource] = useState<Record<string, Tribunal>>({});
  const [migratingBusy, setMigratingBusy] = useState(false);
  const [lastMigratedSourceIds, setLastMigratedSourceIds] = useState<string[]>([]);

  // IA por cartão + edição de sugestão pendente
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);
  const [aiBusyKind, setAiBusyKind] = useState<'classify' | 'comment' | 'practice' | null>(null);
  const [editingSuggestionComment, setEditingSuggestionComment] = useState<Record<string, string>>({});
  const [editingSuggestionDraft, setEditingSuggestionDraft] = useState<
    Record<
      string,
      {
        materia?: string;
        assunto?: string;
        tema?: string;
        tese?: string;
        status?: EnunciadoStatus;
        artigosText?: string;
      }
    >
  >({});
  const [customMateriaMode, setCustomMateriaMode] = useState(false);
  const [customAssuntoMode, setCustomAssuntoMode] = useState(false);
  const [customTemaMode, setCustomTemaMode] = useState(false);
  const [classifyingFormAi, setClassifyingFormAi] = useState(false);

  const AUTO_IMPORT_NOTE = 'Baixado automaticamente da internet via StudyFlow.';
  function sanitizeAutoNote(note?: string): string {
    const trimmed = (note || '').trim();
    if (!trimmed) return '';
    if (trimmed.toLowerCase() === AUTO_IMPORT_NOTE.toLowerCase()) return '';
    return note || '';
  }
  function sanitizeEnunciadoList(list: Enunciado[]): Enunciado[] {
    return list.map((it) => {
      const cleaned = sanitizeAutoNote(it.note);
      return cleaned === (it.note || '') ? it : { ...it, note: cleaned };
    });
  }

  // Modal de prática ativa (Lacuna + Certo/Errado FCC)
  const [practiceSession, setPracticeSession] = useState<PracticeSessionState | null>(null);

  const commentTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Auto-ajusta altura do textarea de comentário conforme o texto
  useEffect(() => {
    const el = commentTextareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(110, Math.min(el.scrollHeight, 420))}px`;
  }, [formComentario, showForm]);

  // Carrega Lei Seca local (para migração + seletor de vínculos)
  useEffect(() => {
    function loadLeiSeca() {
      try {
        const raw = localStorage.getItem(leiSecaStorageKey);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) setLeiSecaArticles(parsed as LeiSecaRawArticleLike[]);
        else setLeiSecaArticles([]);
      } catch {
        setLeiSecaArticles([]);
      }
    }
    loadLeiSeca();
    const onSync = () => loadLeiSeca();
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [leiSecaStorageKey]);

  // Carrega Jurisprudência local + Supabase (tabela dedicada se migrada)
  useEffect(() => {
    let active = true;
    function loadLocal(): Enunciado[] {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed as Enunciado[];
        }
      } catch {
        // ignore
      }
      return [];
    }

    const localData = sanitizeEnunciadoList(loadLocal());
    setItems(localData);

    async function loadRemote() {
      if (!userId || !profileId || profileId === 'default') return;
      const res = await loadJurisprudenciasFromSupabase(userId, profileId);
      if (!active) return;
      setSupabaseReady(res.available);
      if (res.available && res.items.length > 0) {
        const byKey = new Map<string, Enunciado>();
        for (const it of res.items) {
          byKey.set(buildEnunciadoKey(it.tribunal, it.tipo, it.numero), it);
        }
        for (const it of localData) {
          const k = buildEnunciadoKey(it.tribunal, it.tipo, it.numero);
          const prev = byKey.get(k);
          if (!prev || (it.updatedAt || '') > (prev.updatedAt || '')) {
            byKey.set(k, it);
          }
        }
        const merged = sanitizeEnunciadoList(Array.from(byKey.values()));
        setItems(merged);
        try {
          localStorage.setItem(storageKey, JSON.stringify(merged));
        } catch {
          // ignore
        }
      }
    }
    void loadRemote();

    const onSync = () => setItems(sanitizeEnunciadoList(loadLocal()));
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => {
      active = false;
      window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
    };
  }, [storageKey, userId, profileId]);

  // Lê parâmetro ?q= da URL (link reverso vindo da Lei Seca)
  useEffect(() => {
    const q = searchParams.get('q');
    if (q) {
      setSearchQuery(q);
      setStatusFilter('ALL');
    }
  }, [searchParams]);

  useEffect(() => {
    setVisibleCount(25);
  }, [searchQuery, tribunalFilter, tipoFilter, materiaFilter, temaFilter, statusFilter, readFilter]);

  function persist(next: Enunciado[], changedItems?: Enunciado[]) {
    setItems(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      notify('Armazenamento local cheio. Exporte um backup em Configurações.', 'error');
    }
    if (userId && profileId && profileId !== 'default') {
      pushJurisprudenciaToCloud(userId, profileId);
      if (supabaseReady && changedItems && changedItems.length > 0) {
        changedItems.forEach((it) => {
          void upsertJurisprudenciaToSupabase(userId, profileId, it);
        });
      }
    }
  }

  // Mapa de chaves existentes para deduplicação
  const existingKeyMap = useMemo(() => {
    const map = new Map<string, Enunciado>();
    for (const it of items) {
      map.set(buildEnunciadoKey(it.tribunal, it.tipo, it.numero), it);
    }
    return map;
  }, [items]);

  const migratedSourceIdSet = useMemo(() => {
    const s = new Set<string>();
    for (const it of items) {
      if (it.lei_seca_source_id) s.add(it.lei_seca_source_id);
    }
    return s;
  }, [items]);

  // Candidatos de Jurisprudência presentes hoje na Lei Seca
  const leiSecaCandidates: LeiSecaMigrationCandidate[] = useMemo(
    () => extractJurisCandidatesFromLeiSeca(leiSecaArticles),
    [leiSecaArticles]
  );

  const pendingMigrationCandidates = useMemo(
    () =>
      leiSecaCandidates.filter((c) => {
        if (migratedSourceIdSet.has(c.sourceId)) return false;
        if (c.detectedTribunal) {
          const k = buildEnunciadoKey(c.detectedTribunal, c.tipo, c.numero);
          if (existingKeyMap.has(k)) return false;
        }
        return true;
      }),
    [leiSecaCandidates, migratedSourceIdSet, existingKeyMap]
  );

  const migrationBucketCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of leiSecaCandidates) {
      map.set(c.bucketLabel, (map.get(c.bucketLabel) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [leiSecaCandidates]);

  // Opções de artigos já salvos na Lei Seca (não-jurisprudência) para vincular no formulário
  const savedLeiSecaOptions: SavedLeiSecaOption[] = useMemo(() => {
    const jurisIds = new Set(leiSecaCandidates.map((c) => c.sourceId));
    return leiSecaArticles
      .filter((a) => a.id && !jurisIds.has(a.id) && (a.title || a.lawName))
      .map((a) => ({
        id: a.id,
        lawName: String(a.lawName || 'Lei').trim(),
        title: String(a.title || '').trim(),
      }))
      .slice(0, 400);
  }, [leiSecaArticles, leiSecaCandidates]);

  // Opções dos 3 níveis (Matéria > Assunto > Tema) com matérias/tópicos do perfil + itens já salvos
  const autocompleteOptions = useMemo(() => {
    const materias = new Set<string>(subjects.map((s) => s.name));
    const assuntos = new Set<string>();
    const temas = new Set<string>();
    for (const tp of topics) {
      if (tp.title?.trim()) assuntos.add(tp.title.trim());
    }
    for (const it of items) {
      const mName = subjectMap.get(it.materia)?.name || it.materia;
      if (mName) materias.add(mName);
      if (it.assunto?.trim()) assuntos.add(it.assunto.trim());
      if (it.tema?.trim()) temas.add(it.tema.trim());
    }
    return {
      materias: Array.from(materias).sort((a, b) => a.localeCompare(b)),
      assuntos: Array.from(assuntos).sort((a, b) => a.localeCompare(b)),
      temas: Array.from(temas).sort((a, b) => a.localeCompare(b)),
    };
  }, [items, subjects, topics, subjectMap]);

  function getAssuntoOptionsForMateria(materiaNameOrId: string): string[] {
    const set = new Set<string>();
    const clean = (materiaNameOrId || '').trim().toLowerCase();
    const matchedSub = subjects.find(
      (s) => s.id === materiaNameOrId || s.name.trim().toLowerCase() === clean
    );
    if (matchedSub) {
      topics
        .filter((t) => t.subject_id === matchedSub.id)
        .forEach((t) => {
          if (t.title?.trim()) set.add(t.title.trim());
        });
    } else if (!clean) {
      topics.forEach((t) => {
        if (t.title?.trim()) set.add(t.title.trim());
      });
    }
    for (const it of items) {
      const mName = (subjectMap.get(it.materia)?.name || it.materia || '').trim().toLowerCase();
      if (!clean || mName === clean || it.materia === materiaNameOrId) {
        if (it.assunto?.trim()) set.add(it.assunto.trim());
      }
    }
    if (set.size === 0) {
      autocompleteOptions.assuntos.forEach((a) => set.add(a));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function getTemaOptionsForMateria(materiaNameOrId: string): string[] {
    const set = new Set<string>();
    const clean = (materiaNameOrId || '').trim().toLowerCase();
    for (const it of items) {
      const mName = (subjectMap.get(it.materia)?.name || it.materia || '').trim().toLowerCase();
      if (!clean || mName === clean || it.materia === materiaNameOrId) {
        if (it.tema?.trim()) set.add(it.tema.trim());
      }
    }
    autocompleteOptions.temas.forEach((t) => set.add(t));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  // Contadores do topo
  const stats = useMemo(() => {
    const total = items.length;
    const vigentes = items.filter((i) => i.status === 'vigente').length;
    const alteradas = items.filter((i) => i.status === 'alterada').length;
    const canceladas = items.filter((i) => i.status === 'cancelada').length;
    const lidos = items.filter((i) => i.lido && i.status !== 'cancelada').length;
    const favoritos = items.filter((i) => i.favorito).length;
    return { total, vigentes, alteradas, canceladas, lidos, favoritos };
  }, [items]);

  // Filtragem completa (inclui origem, tese, assunto, tema, comentário, ementa, anotação)
  const filteredItems = useMemo(() => {
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return items.filter((it) => {
      if (tribunalFilter !== 'ALL' && it.tribunal !== tribunalFilter) return false;
      if (tipoFilter !== 'ALL' && it.tipo !== tipoFilter) return false;
      if (materiaFilter !== 'ALL') {
        const subName = subjectMap.get(it.materia)?.name || it.materia;
        if (it.materia !== materiaFilter && subName !== materiaFilter) return false;
      }
      if (temaFilter !== 'ALL' && (it.tema || '').trim() !== temaFilter) return false;
      if (statusFilter === 'study' && it.status === 'cancelada') return false;
      if (statusFilter !== 'study' && statusFilter !== 'ALL' && it.status !== statusFilter) return false;

      if (readFilter === 'favorites' && !it.favorito) return false;
      if (readFilter === 'unread' && it.lido) return false;
      if (readFilter === 'highlighted') {
        const hasHl = Object.values(it.grifos || {}).some((v) => v && v !== 'none');
        if (!hasHl) return false;
      }

      if (q) {
        const subName = subjectMap.get(it.materia)?.name || it.materia || '';
        const hay = [
          it.tribunal,
          it.tipo,
          it.numero,
          it.origem || '',
          it.ementa || '',
          it.tese || '',
          it.texto,
          subName,
          it.assunto || '',
          it.tema || '',
          it.comentario || '',
          it.note || '',
          it.artigos_relacionados.join(' '),
        ]
          .join(' ')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const tokens = q.split(/\s+/).filter(Boolean);
        if (!tokens.every((tk) => hay.includes(tk))) return false;
      }
      return true;
    });
  }, [
    items,
    tribunalFilter,
    tipoFilter,
    materiaFilter,
    temaFilter,
    statusFilter,
    readFilter,
    searchQuery,
    subjectMap,
  ]);

  // ---------------------------------------------------------------------------
  // MIGRAÇÃO IDEMPOTENTE DA LEI SECA -> JURISPRUDÊNCIA
  // ---------------------------------------------------------------------------
  async function handleRunLeiSecaMigration() {
    if (leiSecaCandidates.length === 0) return;

    const unresolvedGeneric = leiSecaCandidates.filter(
      (c) => c.needsTribunalDecision && !manualTribunalBySource[c.sourceId]
    );
    if (unresolvedGeneric.length > 0) {
      notify(
        `Escolha o tribunal para os ${unresolvedGeneric.length} item(ns) da categoria genérica "Súmulas" antes de migrar.`,
        'error'
      );
      return;
    }

    setMigratingBusy(true);
    try {
      const now = new Date().toISOString();
      const byKey = new Map<string, Enunciado>();
      for (const it of items) {
        byKey.set(buildEnunciadoKey(it.tribunal, it.tipo, it.numero), it);
      }

      const newlyChanged: Enunciado[] = [];
      const migratedIds: string[] = [];
      let createdCount = 0;
      let skippedExisting = 0;

      for (const cand of leiSecaCandidates) {
        const chosenTribunal: Tribunal =
          cand.detectedTribunal || manualTribunalBySource[cand.sourceId];
        if (!chosenTribunal) continue;

        const key = buildEnunciadoKey(chosenTribunal, cand.tipo, cand.numero);
        const existing = byKey.get(key);
        migratedIds.push(cand.sourceId);

        if (existing) {
          // Idempotente: apenas vincula sourceId e mescla favorito/releituras/grifos se ainda não existiam
          const merged: Enunciado = {
            ...existing,
            lei_seca_source_id: existing.lei_seca_source_id || cand.sourceId,
            ementa: existing.ementa || cand.ementa || undefined,
            favorito: existing.favorito || cand.favorite,
            lido: existing.lido || cand.studied || cand.readCount > 0,
            releituras: Math.max(existing.releituras || 0, cand.readCount || 0),
            grifos: Object.keys(existing.grifos || {}).length > 0 ? existing.grifos : cand.highlights,
            note: existing.note || cand.note || undefined,
            updatedAt: now,
          };
          byKey.set(key, merged);
          newlyChanged.push(merged);
          skippedExisting++;
        } else {
          const created: Enunciado = {
            id: `jur_mig_${cand.sourceId}`,
            tribunal: chosenTribunal,
            tipo: cand.tipo,
            numero: cand.numero,
            ementa: cand.ementa || undefined,
            texto: cand.enunciado,
            origem: `${chosenTribunal} – ${cand.tipo} ${cand.numero}`,
            materia: cand.subjectId || '',
            status: cand.status,
            data_status: cand.data_status,
            artigos_relacionados: cand.artigos_relacionados,
            prioridade: 'normal',
            favorito: cand.favorite,
            lido: cand.studied || cand.readCount > 0,
            releituras: cand.readCount,
            grifos: cand.highlights,
            fonte: `Migrado da Lei Seca (${cand.bucketLabel})`,
            data_importacao: now,
            note: cand.note || undefined,
            lei_seca_source_id: cand.sourceId,
            createdAt: cand.createdAt,
            updatedAt: now,
          };
          byKey.set(key, created);
          newlyChanged.push(created);
          createdCount++;
        }
      }

      const nextList = Array.from(byKey.values());
      persist(nextList, newlyChanged);
      setLastMigratedSourceIds(migratedIds);
      notify(
        `Migração concluída sem duplicatas: ${createdCount} novo(s), ${skippedExisting} já existente(s) preservado(s)!`,
        'success'
      );
    } finally {
      setMigratingBusy(false);
    }
  }

  function handleRemoveMigratedFromLeiSeca() {
    const idsToRemove = new Set(
      lastMigratedSourceIds.length > 0
        ? lastMigratedSourceIds
        : leiSecaCandidates
            .filter((c) => migratedSourceIdSet.has(c.sourceId))
            .map((c) => c.sourceId)
    );
    if (idsToRemove.size === 0) return;
    if (
      !window.confirm(
        `Remover os ${idsToRemove.size} itens de jurisprudência já migrados da aba Lei Seca? Todos os seus artigos de lei continuam intactos.`
      )
    ) {
      return;
    }
    const remaining = leiSecaArticles.filter((a) => !idsToRemove.has(a.id));
    try {
      localStorage.setItem(leiSecaStorageKey, JSON.stringify(remaining));
    } catch {
      notify('Erro ao atualizar Lei Seca local.', 'error');
      return;
    }
    setLeiSecaArticles(remaining);
    if (userId && profileId && profileId !== 'default') {
      pushLeiSecaToCloud(userId, profileId, Array.from(idsToRemove));
    }
    setLastMigratedSourceIds([]);
    setShowMigrationModal(false);
    notify(
      `${idsToRemove.size} item(ns) removido(s) da Lei Seca. Seus ${remaining.length} artigos de lei continuam intactos!`,
      'success'
    );
  }

  // ---------------------------------------------------------------------------
  // FORMULÁRIO INDIVIDUAL (COM ORIGEM, TESE, 3 NÍVEIS E COMENTÁRIO)
  // ---------------------------------------------------------------------------
  function resolveSubjectIdOrText(val: string): string {
    const trimmed = val.trim();
    if (!trimmed) return '';
    const byId = subjects.find((s) => s.id === trimmed);
    if (byId) return byId.id;
    const byName = subjects.find((s) => s.name.trim().toLowerCase() === trimmed.toLowerCase());
    return byName ? byName.id : trimmed;
  }

  function openNewForm() {
    setEditingId(null);
    setFormTribunal(tribunalFilter !== 'ALL' ? tribunalFilter : 'TST');
    setFormTipo(tipoFilter !== 'ALL' ? tipoFilter : 'Súmula');
    setFormNumero('');
    setFormOrigem('');
    setFormTese('');
    const matLabel =
      materiaFilter !== 'ALL' ? subjectMap.get(materiaFilter)?.name || materiaFilter : '';
    setFormMateria(matLabel);
    setFormAssunto('');
    setFormTema(temaFilter !== 'ALL' ? temaFilter : '');
    setCustomMateriaMode(false);
    setCustomAssuntoMode(false);
    setCustomTemaMode(false);
    setFormEmenta('');
    setFormTexto('');
    setFormStatus('vigente');
    setFormDataStatus('');
    setFormHistorico('');
    setFormPrioridade('normal');
    setFormArtigos('');
    setFormComentario('');
    setFormComentarioAi(false);
    setFormNote('');
    setFormFonte('');
    setAiCommentDraft(null);
    setShowForm(true);
  }

  function openEditForm(it: Enunciado) {
    setEditingId(it.id);
    setFormTribunal(it.tribunal);
    setFormTipo(it.tipo);
    setFormNumero(it.numero);
    setFormOrigem(it.origem || '');
    setFormTese(it.tese || '');
    setFormMateria(subjectMap.get(it.materia)?.name || it.materia || '');
    setFormAssunto(it.assunto || '');
    setFormTema(it.tema || '');
    const mNameEdit = subjectMap.get(it.materia)?.name || it.materia || '';
    setCustomMateriaMode(Boolean(mNameEdit) && !autocompleteOptions.materias.includes(mNameEdit));
    setCustomAssuntoMode(Boolean(it.assunto) && !getAssuntoOptionsForMateria(mNameEdit).includes(it.assunto || ''));
    setCustomTemaMode(Boolean(it.tema) && !getTemaOptionsForMateria(mNameEdit).includes(it.tema || ''));
    setFormEmenta(it.ementa || '');
    setFormTexto(it.texto);
    setFormStatus(it.status);
    setFormDataStatus(it.data_status || '');
    setFormHistorico(it.historico_redacao || '');
    setFormPrioridade(it.prioridade || 'normal');
    setFormArtigos((it.artigos_relacionados || []).join(', '));
    setFormComentario(it.comentario || '');
    setFormComentarioAi(Boolean(it.comentario_gerado_por_ia));
    setFormNote(sanitizeAutoNote(it.note));
    setFormFonte(it.fonte || '');
    setAiCommentDraft(null);
    setShowForm(true);
  }

  function appendCommentTemplate(section: 'Explicando' | 'Caso hipotético' | 'Pegadinha da banca') {
    const header = `**${section}:**\n`;
    setFormComentario((prev) => {
      const base = prev.trim();
      return base ? `${base}\n\n${header}` : header;
    });
  }

  async function handleGenerateCommentInForm() {
    if (!formTexto.trim()) {
      notify('Cole primeiro o enunciado literal para a IA gerar o comentário.', 'error');
      return;
    }
    setGeneratingFormComment(true);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_jurisprudencia_comment',
          tribunal: formTribunal,
          tipo: formTipo,
          numero: formNumero.trim(),
          ementa: formEmenta.trim(),
          texto: formTexto.trim(),
          origem: formOrigem.trim(),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: { comentario?: string; tese?: string };
      };
      if (!res.ok || !json.ok || !json.data?.comentario) {
        throw new Error(json.error || 'Não foi possível gerar o comentário.');
      }
      setAiCommentDraft({
        comentario: String(json.data.comentario).trim(),
        tese: String(json.data.tese || '').trim(),
      });
      notify('Rascunho gerado por IA! Revise, edite se quiser e clique em Confirmar.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao gerar comentário com IA.', 'error');
    } finally {
      setGeneratingFormComment(false);
    }
  }

  function handleSaveSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!formNumero.trim() || !formTexto.trim()) {
      notify('Preencha o número e o texto literal do enunciado.', 'error');
      return;
    }
    const now = new Date().toISOString();
    const artigosList = formArtigos
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const resolvedMateria = resolveSubjectIdOrText(formMateria);

    // Separa ementa automaticamente se o usuário colou tudo no campo de enunciado e deixou ementa vazia
    let finalEmenta = formEmenta.trim();
    let finalTexto = formTexto.trim();
    if (!finalEmenta) {
      const split = splitEmentaFromEnunciado(finalTexto);
      if (split.ementa) {
        finalEmenta = split.ementa;
        finalTexto = split.enunciado;
      }
    }

    if (editingId) {
      let updatedItem: Enunciado | undefined;
      const next = items.map((it) => {
        if (it.id !== editingId) return it;
        updatedItem = {
          ...it,
          tribunal: formTribunal,
          tipo: formTipo,
          numero: formNumero.trim(),
          origem: formOrigem.trim() || undefined,
          tese: formTese.trim() || undefined,
          ementa: finalEmenta || undefined,
          texto: finalTexto,
          materia: resolvedMateria,
          assunto: formAssunto.trim() || undefined,
          tema: formTema.trim() || undefined,
          comentario: formComentario.trim() || undefined,
          comentario_gerado_por_ia: formComentario.trim() ? formComentarioAi : false,
          historico_redacao: formHistorico.trim() || undefined,
          status: formStatus,
          data_status: formDataStatus.trim() || undefined,
          prioridade: formPrioridade,
          artigos_relacionados: artigosList,
          note: formNote.trim() || undefined,
          fonte: formFonte.trim() || it.fonte,
          updatedAt: now,
        };
        return updatedItem;
      });
      persist(next, updatedItem ? [updatedItem] : undefined);
      setShowForm(false);
      notify('Enunciado atualizado!', 'success');
      return;
    }

    const key = buildEnunciadoKey(formTribunal, formTipo, formNumero);
    const existing = existingKeyMap.get(key);
    if (existing) {
      const updatedExisting: Enunciado = {
        ...existing,
        ementa: finalEmenta || existing.ementa,
        texto: finalTexto,
        origem: formOrigem.trim() || existing.origem,
        tese: formTese.trim() || existing.tese,
        materia: resolvedMateria || existing.materia,
        assunto: formAssunto.trim() || existing.assunto,
        tema: formTema.trim() || existing.tema,
        comentario: formComentario.trim() || existing.comentario,
        comentario_gerado_por_ia: formComentario.trim()
          ? formComentarioAi
          : existing.comentario_gerado_por_ia,
        historico_redacao: formHistorico.trim() || existing.historico_redacao,
        status: formStatus,
        data_status: formDataStatus.trim() || existing.data_status,
        prioridade: formPrioridade,
        artigos_relacionados: artigosList.length > 0 ? artigosList : existing.artigos_relacionados,
        note: formNote.trim() || existing.note,
        fonte: formFonte.trim() || existing.fonte,
        data_importacao: now,
        updatedAt: now,
      };
      persist(
        items.map((it) => (it.id === existing.id ? updatedExisting : it)),
        [updatedExisting]
      );
      setShowForm(false);
      notify(`${formatEnunciadoTitle(existing)} já existia e foi atualizado sem duplicar!`, 'info');
      return;
    }

    const created: Enunciado = {
      id: `jur_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tribunal: formTribunal,
      tipo: formTipo,
      numero: formNumero.trim(),
      origem: formOrigem.trim() || undefined,
      tese: formTese.trim() || undefined,
      ementa: finalEmenta || undefined,
      texto: finalTexto,
      materia: resolvedMateria,
      assunto: formAssunto.trim() || undefined,
      tema: formTema.trim() || undefined,
      comentario: formComentario.trim() || undefined,
      comentario_gerado_por_ia: formComentario.trim() ? formComentarioAi : false,
      historico_redacao: formHistorico.trim() || undefined,
      status: formStatus,
      data_status: formDataStatus.trim() || undefined,
      artigos_relacionados: artigosList,
      prioridade: formPrioridade,
      favorito: false,
      lido: false,
      releituras: 0,
      grifos: {},
      fonte: formFonte.trim() || 'Cadastro manual',
      data_importacao: now,
      note: formNote.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    persist([created, ...items], [created]);
    setShowForm(false);
    notify(`${formatEnunciadoTitle(created)} salvo!`, 'success');
  }

  // ---------------------------------------------------------------------------
  // IMPORTAÇÃO EM LOTE / ARQUIVO
  // ---------------------------------------------------------------------------
  async function handleBatchFileUpload(file: File) {
    setExtractingFile(true);
    try {
      let extracted = '';
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.pdf')) {
        extracted = await extractPdfTextInBrowser(file);
      } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        extracted = await extractHtmlLawText(file);
      } else if (lower.endsWith('.docx')) {
        extracted = await extractDocxLawText(file);
      } else {
        extracted = await file.text();
      }
      if (!extracted.trim()) {
        notify('Não foi possível extrair texto desse arquivo.', 'error');
        return;
      }
      setBatchRawText(extracted);
      if (!batchFonte.trim()) setBatchFonte(file.name);
      const parsed = parseBatchEnunciados(extracted, {
        tribunal: batchDefaultTribunal,
        tipo: batchDefaultTipo,
        materia: batchDefaultMateria,
      });
      setBatchPreview(parsed);
      notify(`${parsed.length} enunciado(s) detectado(s). Revise a prévia antes de salvar!`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao ler arquivo.', 'error');
    } finally {
      setExtractingFile(false);
    }
  }

  function handleGenerateBatchPreview() {
    if (!batchRawText.trim()) {
      notify('Cole o texto com os enunciados ou carregue um arquivo primeiro.', 'error');
      return;
    }
    const parsed = parseBatchEnunciados(batchRawText, {
      tribunal: batchDefaultTribunal,
      tipo: batchDefaultTipo,
      materia: batchDefaultMateria,
    });
    if (parsed.length === 0) {
      notify('Nenhum enunciado reconhecido no texto.', 'error');
      return;
    }
    setBatchPreview(parsed);
  }

  function handleConfirmBatchImport() {
    if (batchPreview.length === 0) return;
    const now = new Date().toISOString();
    const byKey = new Map<string, Enunciado>();
    for (const it of items) {
      byKey.set(buildEnunciadoKey(it.tribunal, it.tipo, it.numero), it);
    }

    let createdCount = 0;
    let updatedCount = 0;
    const changed: Enunciado[] = [];
    const sourceLabel = batchFonte.trim() || 'Importação em lote';

    for (const draft of batchPreview) {
      if (!draft.texto.trim()) continue;
      const split = splitEmentaFromEnunciado(draft.texto.trim());
      const key = buildEnunciadoKey(draft.tribunal, draft.tipo, draft.numero);
      const existing = byKey.get(key);
      if (existing) {
        const upd: Enunciado = {
          ...existing,
          ementa: split.ementa || existing.ementa,
          texto: split.enunciado || draft.texto.trim(),
          materia: draft.materia || existing.materia,
          status: draft.status,
          data_status: draft.data_status || existing.data_status,
          artigos_relacionados:
            draft.artigos_relacionados.length > 0
              ? Array.from(new Set([...existing.artigos_relacionados, ...draft.artigos_relacionados]))
              : existing.artigos_relacionados,
          prioridade: draft.prioridade || existing.prioridade,
          fonte: sourceLabel,
          data_importacao: now,
          updatedAt: now,
        };
        byKey.set(key, upd);
        changed.push(upd);
        updatedCount++;
      } else {
        const created: Enunciado = {
          id: `jur_${Date.now()}_${createdCount}_${Math.random().toString(36).slice(2, 6)}`,
          tribunal: draft.tribunal,
          tipo: draft.tipo,
          numero: draft.numero.trim(),
          ementa: split.ementa || undefined,
          texto: split.enunciado || draft.texto.trim(),
          materia: draft.materia,
          status: draft.status,
          data_status: draft.data_status,
          artigos_relacionados: draft.artigos_relacionados,
          prioridade: draft.prioridade,
          favorito: false,
          lido: false,
          releituras: 0,
          grifos: {},
          fonte: sourceLabel,
          data_importacao: now,
          createdAt: now,
          updatedAt: now,
        };
        byKey.set(key, created);
        changed.push(created);
        createdCount++;
      }
    }

    persist(Array.from(byKey.values()), changed);
    setShowBatchModal(false);
    setBatchRawText('');
    setBatchPreview([]);
    setBatchFonte('');
    notify(
      `Importação concluída: ${createdCount} novo(s) e ${updatedCount} atualizado(s) sem duplicatas!`,
      'success'
    );
  }

  // ---------------------------------------------------------------------------
  // AÇÕES NO CARTÃO
  // ---------------------------------------------------------------------------
  function handleToggleFavorite(id: string) {
    const now = new Date().toISOString();
    let target: Enunciado | undefined;
    const next = items.map((it) => {
      if (it.id !== id) return it;
      target = { ...it, favorito: !it.favorito, updatedAt: now };
      return target;
    });
    persist(next, target ? [target] : undefined);
  }

  function handleToggleRead(id: string) {
    const now = new Date().toISOString();
    let target: Enunciado | undefined;
    const next = items.map((it) => {
      if (it.id !== id) return it;
      target = {
        ...it,
        lido: !it.lido,
        releituras: !it.lido && it.releituras === 0 ? 1 : it.releituras,
        updatedAt: now,
      };
      return target;
    });
    persist(next, target ? [target] : undefined);
  }

  function handleBumpReleitura(id: string) {
    const now = new Date().toISOString();
    let target: Enunciado | undefined;
    const next = items.map((it) => {
      if (it.id !== id) return it;
      target = { ...it, lido: true, releituras: (it.releituras || 0) + 1, updatedAt: now };
      return target;
    });
    persist(next, target ? [target] : undefined);
  }

  function handleToggleHighlight(id: string, blockId: string) {
    const now = new Date().toISOString();
    let target: Enunciado | undefined;
    const next = items.map((it) => {
      if (it.id !== id) return it;
      const curr = it.grifos?.[blockId] || 'none';
      const nextMap = { ...(it.grifos || {}), [blockId]: nextTone(curr) };
      if (nextMap[blockId] === 'none') delete nextMap[blockId];
      target = { ...it, grifos: nextMap, updatedAt: now };
      return target;
    });
    persist(next, target ? [target] : undefined);
  }

  function handleDelete(id: string) {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    if (!window.confirm(`Excluir ${formatEnunciadoTitle(target)}?`)) return;
    trackDeletedIds('jurisprudencia', profileId, [id]);
    if (supabaseReady && userId && profileId !== 'default') {
      void deleteJurisprudenciaFromSupabase(userId, profileId, target);
    }
    persist(items.filter((i) => i.id !== id));
    notify('Enunciado excluído.', 'info');
  }

  // ---------------------------------------------------------------------------
  // IA SEGURA (CLASSIFICAR / COMENTÁRIO / PRÁTICA ATIVA — TUDO SOB CONFIRMAÇÃO)
  // ---------------------------------------------------------------------------
  async function handleAiClassifyCard(it: Enunciado) {
    if (!it.texto.trim()) {
      notify('Enunciado vazio. Cole o texto primeiro.', 'error');
      return;
    }
    setAiBusyId(it.id);
    setAiBusyKind('classify');
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'classify_jurisprudencia',
          tribunal: it.tribunal,
          tipo: it.tipo,
          numero: it.numero,
          ementa: it.ementa || '',
          texto: it.texto,
          subjectNames: subjects.map((s) => s.name),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          suggestedSubjectName?: string;
          assunto?: string;
          tema?: string;
          tese?: string;
          status?: EnunciadoStatus;
          relatedArticles?: string[];
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Erro ao classificar com IA.');
      }

      const d = json.data;
      const suggestion: EnunciadoAiSuggestion = {
        ...(it.ai_suggestions || {}),
        materia: d.suggestedSubjectName?.trim() || it.ai_suggestions?.materia,
        assunto: d.assunto?.trim() || it.ai_suggestions?.assunto,
        tema: d.tema?.trim() || it.ai_suggestions?.tema,
        tese: d.tese?.trim() || it.ai_suggestions?.tese,
        status:
          d.status === 'vigente' || d.status === 'cancelada' || d.status === 'alterada'
            ? d.status
            : it.ai_suggestions?.status,
        artigos_relacionados: Array.isArray(d.relatedArticles)
          ? d.relatedArticles.filter(Boolean)
          : it.ai_suggestions?.artigos_relacionados,
        generatedAt: new Date().toISOString(),
      };

      let target: Enunciado | undefined;
      const next = items.map((x) => {
        if (x.id !== it.id) return x;
        target = { ...x, ai_suggestions: suggestion, updatedAt: new Date().toISOString() };
        return target;
      });
      persist(next, target ? [target] : undefined);
      notify('Sugestões geradas pela IA! Revise no cartão e clique em Confirmar para aplicar.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao classificar com IA.', 'error');
    } finally {
      setAiBusyId(null);
      setAiBusyKind(null);
    }
  }

  async function handleAiCommentCard(it: Enunciado) {
    if (!it.texto.trim()) {
      notify('Enunciado vazio. Cole o texto primeiro.', 'error');
      return;
    }
    setAiBusyId(it.id);
    setAiBusyKind('comment');
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_jurisprudencia_comment',
          tribunal: it.tribunal,
          tipo: it.tipo,
          numero: it.numero,
          ementa: it.ementa || '',
          texto: it.texto,
          origem: it.origem || '',
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: { comentario?: string; tese?: string };
      };
      if (!res.ok || !json.ok || !json.data?.comentario) {
        throw new Error(json.error || 'Erro ao gerar comentário com IA.');
      }

      const commentText = String(json.data.comentario).trim();
      const suggestion: EnunciadoAiSuggestion = {
        ...(it.ai_suggestions || {}),
        comentario: commentText,
        tese: json.data.tese?.trim() || it.ai_suggestions?.tese,
        generatedAt: new Date().toISOString(),
      };

      setEditingSuggestionComment((prev) => ({ ...prev, [it.id]: commentText }));
      let target: Enunciado | undefined;
      const next = items.map((x) => {
        if (x.id !== it.id) return x;
        target = { ...x, ai_suggestions: suggestion, updatedAt: new Date().toISOString() };
        return target;
      });
      persist(next, target ? [target] : undefined);
      notify('Comentário sugerido pela IA! Edite se quiser e clique em Confirmar para salvar.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao gerar comentário com IA.', 'error');
    } finally {
      setAiBusyId(null);
      setAiBusyKind(null);
    }
  }

  async function handleClassifyFormWithAi() {
    if (!formTexto.trim()) {
      notify('Cole o texto do enunciado primeiro para classificar com a IA.', 'info');
      return;
    }
    setClassifyingFormAi(true);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'classify_jurisprudencia',
          tribunal: formTribunal,
          tipo: formTipo,
          numero: formNumero,
          ementa: formEmenta,
          texto: formTexto,
          subjectNames: subjects.map((s) => s.name),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          suggestedSubjectName?: string;
          assunto?: string;
          tema?: string;
          tese?: string;
          status?: EnunciadoStatus;
          relatedArticles?: string[];
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Erro ao classificar com IA.');
      }
      const d = json.data;
      if (d.suggestedSubjectName?.trim()) {
        const m = d.suggestedSubjectName.trim();
        setFormMateria(m);
        setCustomMateriaMode(!autocompleteOptions.materias.includes(m));
      }
      if (d.assunto?.trim()) {
        const a = d.assunto.trim();
        setFormAssunto(a);
        const listA = getAssuntoOptionsForMateria(d.suggestedSubjectName?.trim() || formMateria);
        setCustomAssuntoMode(!listA.includes(a));
      }
      if (d.tema?.trim()) {
        const t = d.tema.trim();
        setFormTema(t);
        const listT = getTemaOptionsForMateria(d.suggestedSubjectName?.trim() || formMateria);
        setCustomTemaMode(!listT.includes(t));
      }
      if (d.tese?.trim()) {
        setFormTese(d.tese.trim());
      }
      if (d.status === 'vigente' || d.status === 'alterada' || d.status === 'cancelada') {
        setFormStatus(d.status);
      }
      notify('Classificação preenchida pelo DeepSeek! Revise ou altere qualquer campo antes de salvar.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao classificar com IA.', 'error');
    } finally {
      setClassifyingFormAi(false);
    }
  }

  function handleConfirmAiSuggestion(it: Enunciado) {
    const sug = it.ai_suggestions;
    if (!sug) return;
    const now = new Date().toISOString();
    const draft = editingSuggestionDraft[it.id] || {};
    const finalMateriaRaw = draft.materia !== undefined ? draft.materia : sug.materia;
    const finalAssunto = draft.assunto !== undefined ? draft.assunto : sug.assunto;
    const finalTema = draft.tema !== undefined ? draft.tema : sug.tema;
    const finalTese = draft.tese !== undefined ? draft.tese : sug.tese;
    const finalStatus = draft.status !== undefined ? draft.status : sug.status;
    const finalArtsList =
      draft.artigosText !== undefined
        ? draft.artigosText
            .split(/[,;]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : sug.artigos_relacionados || [];

    const editedComment = editingSuggestionComment[it.id] ?? sug.comentario;
    const resolvedMat = finalMateriaRaw?.trim()
      ? resolveSubjectIdOrText(finalMateriaRaw.trim())
      : it.materia;
    const mergedArts = finalArtsList.length
      ? Array.from(new Set([...(it.artigos_relacionados || []), ...finalArtsList]))
      : it.artigos_relacionados;

    const updated: Enunciado = {
      ...it,
      materia: resolvedMat || it.materia,
      assunto: finalAssunto?.trim() ? finalAssunto.trim() : it.assunto,
      tema: finalTema?.trim() ? finalTema.trim() : it.tema,
      tese: finalTese?.trim() ? finalTese.trim() : it.tese,
      status: finalStatus || it.status,
      artigos_relacionados: mergedArts,
      comentario: editedComment?.trim() ? editedComment.trim() : it.comentario,
      comentario_gerado_por_ia: editedComment?.trim() ? true : it.comentario_gerado_por_ia,
      ai_suggestions: null,
      updatedAt: now,
    };

    setEditingSuggestionDraft((prev) => {
      const next = { ...prev };
      delete next[it.id];
      return next;
    });

    persist(
      items.map((x) => (x.id === it.id ? updated : x)),
      [updated]
    );
    notify('Sugestões confirmadas e salvas!', 'success');
  }

  function handleDiscardAiSuggestion(it: Enunciado) {
    const updated: Enunciado = {
      ...it,
      ai_suggestions: null,
      updatedAt: new Date().toISOString(),
    };
    persist(
      items.map((x) => (x.id === it.id ? updated : x)),
      [updated]
    );
    notify('Sugestão da IA descartada.', 'info');
  }

  async function handleOpenPractice(it: Enunciado) {
    if (!it.texto.trim()) {
      notify('Enunciado vazio.', 'error');
      return;
    }
    setAiBusyId(it.id);
    setAiBusyKind('practice');
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_jurisprudencia_study_items',
          tribunal: it.tribunal,
          tipo: it.tipo,
          numero: it.numero,
          ementa: it.ementa || '',
          texto: it.texto,
          comentario: it.comentario || '',
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          clozeFlashcards?: PracticeClozeCard[];
          trueFalseQuestions?: PracticeTFQuestion[];
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Erro ao gerar prática ativa.');
      }

      const cloze = Array.isArray(json.data.clozeFlashcards)
        ? json.data.clozeFlashcards.filter((c) => c?.front?.trim() && c?.back?.trim())
        : [];
      const tf = Array.isArray(json.data.trueFalseQuestions)
        ? json.data.trueFalseQuestions.filter((q) => q?.statement?.trim())
        : [];

      if (cloze.length === 0 && tf.length === 0) {
        notify('A IA não retornou itens de prática. Tente novamente.', 'info');
        return;
      }

      setPracticeSession({
        item: it,
        clozeFlashcards: cloze,
        trueFalseQuestions: tf,
        answers: {},
        savedFlashcards: false,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao gerar questões/lacunas.', 'error');
    } finally {
      setAiBusyId(null);
      setAiBusyKind(null);
    }
  }

  async function handleAnswerPracticeTF(qIdx: number, choice: 'Certo' | 'Errado') {
    if (!practiceSession || practiceSession.answers[qIdx]) return;
    const q = practiceSession.trueFalseQuestions[qIdx];
    if (!q) return;

    const correctLabel: 'Certo' | 'Errado' = q.isCorrect ? 'Certo' : 'Errado';
    const isHit = choice === correctLabel;

    setPracticeSession((prev) =>
      prev ? { ...prev, answers: { ...prev.answers, [qIdx]: choice } } : null
    );

    if (!isHit) {
      const it = practiceSession.item;
      const jurisTitle = formatEnunciadoTitle(it);
      // 1. Agenda revisão espaçada 1, 7 e 30 dias na fila de Revisar
      scheduleJurisErrorReviews(profileId, {
        jurisId: it.id,
        jurisTitle,
        statement: q.statement,
        correctAnswer: correctLabel,
        justification: q.justification,
      });

      // 2. Registra no Caderno de Erros se houver matéria válida
      const targetSubId =
        subjects.find((s) => s.id === it.materia)?.id ||
        subjects.find((s) => s.name.toLowerCase() === (it.materia || '').toLowerCase())?.id ||
        subjects[0]?.id;

      if (targetSubId) {
        await addErrorEntry({
          subject_id: targetSubId,
          topic_id: null,
          question_text: `[${jurisTitle} · Certo/Errado FCC]\n${q.statement}`,
          image_path: null,
          user_answer: choice,
          correct_answer: correctLabel,
          error_cause: 'Jurisprudência',
          explanation: q.justification,
          golden_rule: `${jurisTitle}${it.tese ? ` — ${it.tese}` : ''}`,
          review_count: 0,
          last_reviewed_at: null,
          next_review_date: addDaysISO(todayISO(), 1),
        });
      }

      notify(
        'Erro enviado para a aba Revisar (revisão espaçada em 1, 7 e 30 dias) e Caderno de Erros!',
        'info'
      );
    }
  }

  async function handleSavePracticeCloze() {
    if (!practiceSession || practiceSession.savedFlashcards) return;
    const it = practiceSession.item;
    const targetSubId =
      subjects.find((s) => s.id === it.materia)?.id ||
      subjects.find((s) => s.name.toLowerCase() === (it.materia || '').toLowerCase())?.id ||
      subjects[0]?.id;
    if (!targetSubId) {
      notify('Cadastre ao menos uma matéria no perfil para salvar flashcards.', 'error');
      return;
    }
    await addFlashcards(
      practiceSession.clozeFlashcards.map((c) => ({
        subject_id: targetSubId,
        topic_id: null,
        front: c.front.trim(),
        back: c.back.trim(),
      }))
    );
    setPracticeSession((prev) => (prev ? { ...prev, savedFlashcards: true } : null));
    notify(
      `${practiceSession.clozeFlashcards.length} flashcard(s) de lacuna salvos na fila de revisão!`,
      'success'
    );
  }

  async function handleAuditVigencia() {
    if (items.length === 0) {
      notify('Nenhum enunciado cadastrado para verificar.', 'info');
      return;
    }
    setAuditingVigencia(true);
    try {
      const payloadItems = items.slice(0, 60).map((it) => ({
        id: it.id,
        tribunal: it.tribunal,
        tipo: it.tipo,
        numero: it.numero,
        status: it.status,
        texto: it.texto.slice(0, 260),
      }));
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'audit_jurisprudencia_vigencia',
          items: payloadItems,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          summary?: string;
          okCount?: number;
          alerts?: Array<{
            id?: string;
            suggestedStatus?: string;
            dataStatus?: string;
            reason?: string;
          }>;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Erro ao verificar vigência.');
      }
      const rawAlerts = Array.isArray(json.data.alerts) ? json.data.alerts : [];
      const validIds = new Set(items.map((i) => i.id));
      const alerts: VigenciaAuditAlert[] = rawAlerts
        .filter((a) => a?.id && validIds.has(String(a.id)))
        .map((a) => ({
          id: String(a.id),
          suggestedStatus:
            a.suggestedStatus === 'cancelada' ||
            a.suggestedStatus === 'alterada' ||
            a.suggestedStatus === 'vigente'
              ? a.suggestedStatus
              : 'alterada',
          dataStatus: String(a.dataStatus || '').trim(),
          reason: String(a.reason || 'Possível alteração/cancelamento — conferir no tribunal.').trim(),
        }));

      setAuditReport({
        summary: String(
          json.data.summary ||
            (alerts.length === 0
              ? 'Todos os enunciados analisados parecem estar com o status correto!'
              : `Foram encontrados ${alerts.length} alerta(s) de possível cancelamento ou alteração.`)
        ),
        okCount:
          typeof json.data.okCount === 'number'
            ? json.data.okCount
            : Math.max(0, payloadItems.length - alerts.length),
        totalChecked: payloadItems.length,
        alerts,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao verificar vigência com DeepSeek.', 'error');
    } finally {
      setAuditingVigencia(false);
    }
  }

  function handleApplyAuditAlert(alert: VigenciaAuditAlert) {
    const now = new Date().toISOString();
    let updatedItem: Enunciado | undefined;
    const next = items.map((it) => {
      if (it.id !== alert.id) return it;
      updatedItem = {
        ...it,
        status: alert.suggestedStatus,
        data_status: alert.dataStatus || it.data_status,
        updatedAt: now,
      };
      return updatedItem;
    });
    persist(next, updatedItem ? [updatedItem] : undefined);
    setAuditReport((prev) =>
      prev ? { ...prev, alerts: prev.alerts.filter((a) => a.id !== alert.id) } : null
    );
    notify('Status atualizado!', 'success');
  }

  function handleApplyAllAuditAlerts() {
    if (!auditReport || auditReport.alerts.length === 0) return;
    const now = new Date().toISOString();
    const alertMap = new Map(auditReport.alerts.map((a) => [a.id, a]));
    const changed: Enunciado[] = [];
    const next = items.map((it) => {
      const al = alertMap.get(it.id);
      if (!al) return it;
      const upd: Enunciado = {
        ...it,
        status: al.suggestedStatus,
        data_status: al.dataStatus || it.data_status,
        updatedAt: now,
      };
      changed.push(upd);
      return upd;
    });
    persist(next, changed);
    setAuditReport((prev) => (prev ? { ...prev, alerts: [] } : null));
    notify(`${changed.length} enunciado(s) atualizado(s)!`, 'success');
  }

  async function handleIdentifySingleWithAi() {
    const raw = [formEmenta, formTexto].filter(Boolean).join('\n').trim();
    if (!raw) {
      notify('Cole primeiro o texto da súmula ou OJ no campo Enunciado para o DeepSeek identificar.', 'error');
      return;
    }
    setIdentifyingFormAi(true);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'parse_jurisprudencia_ai',
          rawText: raw,
          subjectNames: subjects.map((s) => s.name),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          items?: Array<{
            tribunal?: string;
            tipo?: string;
            numero?: string;
            ementa?: string;
            texto?: string;
            origem?: string;
            status?: string;
            data_status?: string;
            suggestedSubjectName?: string;
            artigos_relacionados?: string[];
          }>;
        };
      };
      if (!res.ok || !json.ok || !Array.isArray(json.data?.items) || json.data.items.length === 0) {
        throw new Error(json.error || 'Não foi possível identificar os campos.');
      }
      const first = json.data.items[0];
      if (first.tribunal === 'TST' || first.tribunal === 'STF' || first.tribunal === 'STJ') {
        setFormTribunal(first.tribunal);
      }
      if (first.tipo && ENUNCIADO_TIPOS.includes(first.tipo as EnunciadoTipo)) {
        setFormTipo(first.tipo as EnunciadoTipo);
      }
      if (first.numero) setFormNumero(String(first.numero).trim());
      if (first.ementa) setFormEmenta(String(first.ementa).trim());
      if (first.texto && String(first.texto).trim().length >= 10) {
        setFormTexto(String(first.texto).trim());
      }
      if (first.origem) setFormOrigem(String(first.origem).trim());
      if (first.status === 'vigente' || first.status === 'cancelada' || first.status === 'alterada') {
        setFormStatus(first.status);
      }
      if (first.data_status) setFormDataStatus(String(first.data_status).trim());
      if (first.suggestedSubjectName) setFormMateria(String(first.suggestedSubjectName).trim());
      if (Array.isArray(first.artigos_relacionados) && first.artigos_relacionados.length > 0) {
        setFormArtigos(first.artigos_relacionados.filter(Boolean).join(', '));
      }
      notify(`Campos identificados com ${aiName}! Confira e clique em Salvar.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao identificar com IA.', 'error');
    } finally {
      setIdentifyingFormAi(false);
    }
  }

  async function handleIdentifyBatchWithAi() {
    if (!batchRawText.trim()) {
      notify('Cole o texto com as súmulas ou OJs primeiro.', 'error');
      return;
    }
    setIdentifyingBatchAi(true);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'parse_jurisprudencia_ai',
          rawText: batchRawText,
          subjectNames: subjects.map((s) => s.name),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          items?: Array<{
            tribunal?: string;
            tipo?: string;
            numero?: string;
            ementa?: string;
            texto?: string;
            status?: string;
            data_status?: string;
            suggestedSubjectName?: string;
            artigos_relacionados?: string[];
          }>;
        };
      };
      if (!res.ok || !json.ok || !Array.isArray(json.data?.items) || json.data.items.length === 0) {
        throw new Error(json.error || 'Nenhum enunciado identificado pela IA.');
      }
      const drafts: EnunciadoDraft[] = json.data.items
        .filter((x) => x?.texto && String(x.texto).trim().length > 5)
        .map((x, idx) => {
          const tr: Tribunal =
            x.tribunal === 'TST' || x.tribunal === 'STF' || x.tribunal === 'STJ'
              ? x.tribunal
              : batchDefaultTribunal;
          const tp: EnunciadoTipo = ENUNCIADO_TIPOS.includes(x.tipo as EnunciadoTipo)
            ? (x.tipo as EnunciadoTipo)
            : batchDefaultTipo;
          const st: EnunciadoStatus =
            x.status === 'cancelada' || x.status === 'alterada' ? x.status : 'vigente';
          const matchedSub = x.suggestedSubjectName
            ? subjects.find(
                (s) => s.name.trim().toLowerCase() === x.suggestedSubjectName!.trim().toLowerCase()
              )
            : undefined;
          const fullText = x.ementa?.trim()
            ? `${x.ementa.trim()}\n${String(x.texto).trim()}`
            : String(x.texto).trim();
          return {
            tempId: `ai_batch_${idx}_${Date.now()}`,
            tribunal: tr,
            tipo: tp,
            numero: String(x.numero || idx + 1).trim(),
            texto: fullText,
            materia: matchedSub?.id || batchDefaultMateria,
            status: st,
            statusNeedsConfirm: st !== 'vigente',
            data_status: x.data_status ? String(x.data_status).trim() : undefined,
            artigos_relacionados: Array.isArray(x.artigos_relacionados)
              ? x.artigos_relacionados.filter(Boolean)
              : [],
            prioridade: 'normal',
          };
        });
      setBatchPreview(drafts);
      notify(`${drafts.length} enunciado(s) separados e identificados com ${aiName}!`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao identificar em lote com IA.', 'error');
    } finally {
      setIdentifyingBatchAi(false);
    }
  }

  const anyExpanded =
    filteredItems.length > 0 && filteredItems.some((a) => Boolean(expandedIds[a.id]));

  function toggleExpandAll() {
    if (anyExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      filteredItems.forEach((a) => {
        next[a.id] = true;
      });
      setExpandedIds(next);
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Gavel className="w-6 h-6 text-teal-600 dark:text-teal-400" />
            Jurisprudência
          </h1>
          <p className="text-sm text-muted-theme mt-0.5">
            Súmulas, OJs e Teses com texto 100% literal, comentários práticos e revisão ativa FCC/TRT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              disabled={auditingVigencia}
              onClick={() => void handleAuditVigencia()}
              className="px-3.5 py-2.5 rounded-2xl bg-indigo-600/12 border border-indigo-500/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/20 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
              title={`Verifica com ${aiName} se há súmulas/OJs canceladas, alteradas ou superadas`}
            >
              {auditingVigencia ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              {auditingVigencia ? 'Verificando...' : `Verificar vigência (${aiName})`}
            </button>
          )}
          {leiSecaCandidates.length > 0 && (
            <button
              type="button"
              onClick={() => setShowMigrationModal(true)}
              className={`px-3.5 py-2.5 rounded-2xl border text-xs font-bold inline-flex items-center gap-1.5 transition ${
                pendingMigrationCandidates.length > 0
                  ? 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                  : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
              }`}
              title="Migrar Súmulas e OJs já salvas na aba Lei Seca sem duplicar dados"
            >
              <ArrowRightLeft className="w-4 h-4" />
              Migrar da Lei Seca ({pendingMigrationCandidates.length > 0 ? pendingMigrationCandidates.length : leiSecaCandidates.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setBatchPreview([]);
              setShowBatchModal(true);
            }}
            className="px-4 py-2.5 rounded-2xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <Upload className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            Importar Lote
          </button>
          <button
            type="button"
            onClick={openNewForm}
            className="px-4 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            Novo Enunciado
          </button>
        </div>
      </div>

      {/* Contadores no topo */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div className="card-surface rounded-2xl px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme">Total</p>
          <p className="text-xl font-extrabold mt-0.5">{stats.total}</p>
        </div>
        <div className="card-surface rounded-2xl px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Vigentes
          </p>
          <p className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
            {stats.vigentes}
          </p>
        </div>
        <div className="card-surface rounded-2xl px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
            Lidos
          </p>
          <p className="text-xl font-extrabold text-teal-600 dark:text-teal-400 mt-0.5">
            {stats.lidos}
          </p>
        </div>
        <div className="card-surface rounded-2xl px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-500">
            ★ Favoritos
          </p>
          <p className="text-xl font-extrabold text-amber-500 mt-0.5">{stats.favoritos}</p>
        </div>
        <div className="card-surface rounded-2xl px-4 py-3 col-span-2 sm:col-span-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
            Canceladas / Alt.
          </p>
          <p className="text-xl font-extrabold text-rose-500 mt-0.5">
            {stats.canceladas} / {stats.alteradas}
          </p>
        </div>
      </div>

      {/* Barra de busca e filtros */}
      <div className="card-surface rounded-3xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-theme absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder='Buscar por número ("Súmula 331", "OJ 191"), tema, tese, comentário ou palavra-chave...'
              className="w-full pl-10 pr-9 py-2.5 rounded-2xl subtle-surface border border-theme text-xs focus:outline-none focus:border-teal-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-theme hover:text-[var(--text-main)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={toggleExpandAll}
            className="px-3.5 py-2.5 rounded-2xl subtle-surface border border-theme text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:border-teal-500/40"
          >
            {anyExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            {anyExpanded ? 'Recolher todos' : 'Expandir todos'}
          </button>
        </div>

        {/* Filtros de Tribunal, Tipo, Matéria, Tema e Status */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <select
            value={tribunalFilter}
            onChange={(e) => setTribunalFilter(e.target.value as Tribunal | 'ALL')}
            className="px-3 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold"
          >
            <option value="ALL">Todos tribunais</option>
            {TRIBUNAIS.map((tr) => (
              <option key={tr} value={tr}>
                {tr}
              </option>
            ))}
          </select>

          <select
            value={tipoFilter}
            onChange={(e) => setTipoFilter(e.target.value as EnunciadoTipo | 'ALL')}
            className="px-3 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold"
          >
            <option value="ALL">Todos os tipos</option>
            {ENUNCIADO_TIPOS.map((tp) => (
              <option key={tp} value={tp}>
                {tp}
              </option>
            ))}
          </select>

          <select
            value={materiaFilter}
            onChange={(e) => setMateriaFilter(e.target.value)}
            className="px-3 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold"
          >
            <option value="ALL">Todas matérias</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={temaFilter}
            onChange={(e) => setTemaFilter(e.target.value)}
            className="px-3 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold"
          >
            <option value="ALL">Todos os temas</option>
            {autocompleteOptions.temas.map((tm) => (
              <option key={tm} value={tm}>
                {tm}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'study' | 'ALL' | EnunciadoStatus)}
            className="px-3 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold col-span-2 sm:col-span-1"
          >
            <option value="study">Estudo (sem canceladas)</option>
            <option value="ALL">Todos os status</option>
            <option value="vigente">Vigentes</option>
            <option value="alterada">Alteradas</option>
            <option value="cancelada">Canceladas</option>
          </select>
        </div>

        {/* Chips rápidos: Todos / Favoritos / Não lidos / Com grifo */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'favorites', label: '★ Favoritos' },
              { id: 'unread', label: 'Não lidos' },
              { id: 'highlighted', label: 'Com grifo' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setReadFilter(chip.id)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold border transition ${
                readFilter === chip.id
                  ? 'bg-teal-600 text-white border-teal-600'
                  : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
              }`}
            >
              {chip.label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-muted-theme">
            Exibindo <strong>{filteredItems.length}</strong> de {items.length}
          </span>
        </div>
      </div>

      {/* Lista de Cartões */}
      {filteredItems.length === 0 ? (
        <div className="card-surface rounded-3xl p-10 text-center space-y-3">
          <Scale className="w-10 h-10 text-teal-500/60 mx-auto" />
          <p className="text-sm font-bold">
            {items.length === 0
              ? 'Sua aba Jurisprudência está pronta para receber seus enunciados!'
              : 'Nenhum enunciado encontrado com esses filtros.'}
          </p>
          <p className="text-xs text-muted-theme max-w-md mx-auto">
            {leiSecaCandidates.length > 0 && items.length === 0
              ? `Detectamos ${leiSecaCandidates.length} súmula(s)/OJ(s) salvas na sua Lei Seca. Use o botão "Migrar da Lei Seca" para trazê-las sem duplicar e preservando todos os seus grifos e favoritos.`
              : 'Adicione manualmente, importe vários de uma vez colando texto ou ajuste os filtros acima.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {leiSecaCandidates.length > 0 && (
              <button
                type="button"
                onClick={() => setShowMigrationModal(true)}
                className="px-4 py-2 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ArrowRightLeft className="w-4 h-4" />
                Migrar {leiSecaCandidates.length} da Lei Seca
              </button>
            )}
            <button
              type="button"
              onClick={openNewForm}
              className="px-4 py-2 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Adicionar Enunciado
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredItems.slice(0, visibleCount).map((it) => {
            const isExpanded = Boolean(expandedIds[it.id]);
            const collapsed = !isExpanded;
            const tribunalAccent =
              it.status === 'cancelada'
                ? 'border-l-rose-500'
                : it.status === 'alterada'
                ? 'border-l-amber-500'
                : it.tribunal === 'STF'
                ? 'border-l-indigo-500'
                : it.tribunal === 'STJ'
                ? 'border-l-amber-500'
                : 'border-l-teal-500';
            const isCanceled = it.status === 'cancelada';
            const isAltered = it.status === 'alterada';
            const subObj = subjectMap.get(it.materia);
            const matLabel = subObj?.name || it.materia || '';
            const blocks = parseEnunciadoBlocks(it.texto);
            const isBusy = aiBusyId === it.id;
            const sug = it.ai_suggestions;

            return (
              <article
                key={it.id}
                className={`rounded-2xl bg-[var(--bg-card)] border-2 border-l-4 shadow-sm hover:shadow-md transition overflow-hidden flex flex-col ${tribunalAccent} ${
                  isExpanded ? 'sm:col-span-2 lg:col-span-3 ring-2 ring-teal-500/30' : 'cursor-pointer hover:border-teal-500/60'
                } ${
                  isCanceled
                    ? 'border-rose-300 dark:border-rose-500/50 opacity-85'
                    : isAltered
                    ? 'border-amber-300 dark:border-amber-500/50'
                    : 'border-slate-200 dark:border-slate-700/90'
                }`}
              >
                {/* Cabeçalho do cartão (clicável para expandir/recolher) */}
                <div
                  onClick={() =>
                    setExpandedIds((prev) => ({ ...prev, [it.id]: !prev[it.id] }))
                  }
                  className="px-4 py-3 flex items-start justify-between gap-2 border-b border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-lg bg-teal-600/15 text-teal-700 dark:text-teal-300 text-[11px] font-extrabold">
                        {it.tribunal}
                      </span>
                      <h2
                        className={`text-sm font-extrabold ${
                          isCanceled ? 'line-through text-muted-theme' : ''
                        }`}
                      >
                        {it.tipo} {it.numero}
                      </h2>

                      {isCanceled && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[10px] font-extrabold inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          CANCELADA
                        </span>
                      )}
                      {isAltered && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          ALTERADA
                        </span>
                      )}
                      {!isCanceled && !isAltered && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                          Vigente
                        </span>
                      )}

                      {it.origem && (
                        <span className="px-2 py-0.5 rounded-lg subtle-surface border border-theme text-[10px] font-semibold text-muted-theme">
                          {it.origem}
                        </span>
                      )}
                      {it.data_status && (
                        <span className="text-[10px] text-muted-theme">({it.data_status})</span>
                      )}
                    </div>

                    {/* Classificação em 3 níveis: Matéria > Assunto > Tema */}
                    {(matLabel || it.assunto || it.tema) && (
                      <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-theme">
                        {matLabel && (
                          <span
                            className="font-bold px-2 py-0.5 rounded-md subtle-surface"
                            style={subObj?.color ? { borderLeft: `3px solid ${subObj.color}` } : undefined}
                          >
                            {matLabel}
                          </span>
                        )}
                        {it.assunto && (
                          <>
                            <span>›</span>
                            <span className="font-semibold">{it.assunto}</span>
                          </>
                        )}
                        {it.tema && (
                          <>
                            <span>›</span>
                            <span className="text-teal-600 dark:text-teal-400 font-semibold">
                              {it.tema}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Ações rápidas */}
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(it.id)}
                      className={`p-1.5 rounded-xl border transition ${
                        it.favorito
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-500'
                          : 'subtle-surface border-theme text-muted-theme hover:text-amber-500'
                      }`}
                      title={it.favorito ? 'Remover favorito' : 'Favoritar'}
                    >
                      <Star className={`w-3.5 h-3.5 ${it.favorito ? 'fill-current' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleRead(it.id)}
                      className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 transition ${
                        it.lido
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                          : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
                      }`}
                      title="Marcar como lido"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {it.lido ? `Relido (${it.releituras || 1}x)` : 'Lido'}
                    </button>

                    {it.lido && (
                      <button
                        type="button"
                        onClick={() => handleBumpReleitura(it.id)}
                        className="px-2 py-1.5 rounded-xl subtle-surface border border-theme text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:border-teal-500/40"
                        title="Somar +1 releitura"
                      >
                        +1x
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditForm(it)}
                      className="p-1.5 rounded-xl subtle-surface border border-theme text-muted-theme hover:text-[var(--text-main)]"
                      title="Editar"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(it.id)}
                      className="p-1.5 rounded-xl subtle-surface border border-theme text-muted-theme hover:text-rose-500"
                      title="Excluir"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({ ...prev, [it.id]: !prev[it.id] }))
                      }
                      className="p-1.5 rounded-xl subtle-surface border border-theme text-muted-theme hover:text-[var(--text-main)]"
                      title={collapsed ? 'Expandir' : 'Recolher'}
                    >
                      {collapsed ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Prévia compacta do quadradinho (quando recolhido) */}
                {collapsed && (
                  <div
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [it.id]: true }))
                    }
                    className="p-4 flex-1 flex flex-col justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="space-y-1.5">
                      {it.tese ? (
                        <p className="text-xs font-semibold text-teal-700 dark:text-teal-300 line-clamp-2">
                          {it.tese}
                        </p>
                      ) : it.ementa ? (
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300 line-clamp-2">
                          {it.ementa}
                        </p>
                      ) : null}
                      <p
                        className={`text-xs text-slate-700 dark:text-slate-300 leading-relaxed line-clamp-3 ${
                          isCanceled ? 'line-through opacity-65' : ''
                        }`}
                      >
                        {it.texto}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-[10px] text-muted-theme">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {it.comentario && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 font-bold">
                            Comentário
                          </span>
                        )}
                        {Object.values(it.grifos || {}).some((v) => v && v !== 'none') && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                            Grifado
                          </span>
                        )}
                        {it.artigos_relacionados.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold">
                            {it.artigos_relacionados.length} art.
                          </span>
                        )}
                      </div>
                      <span className="font-bold text-teal-600 dark:text-teal-400 shrink-0">
                        Expandir ▾
                      </span>
                    </div>
                  </div>
                )}

                {/* Corpo completo do cartão (quando expandido) */}
                {!collapsed && (
                  <div className="p-5 space-y-4">
                    {/* Aviso de cancelada/alterada */}
                    {(isCanceled || isAltered) && (
                      <div
                        className={`rounded-2xl px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2 ${
                          isCanceled
                            ? 'bg-rose-500/12 border border-rose-500/35 text-rose-600 dark:text-rose-300'
                            : 'bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {isCanceled
                          ? 'Atenção: este enunciado está marcado como CANCELADO. Atenção máxima em provas da FCC!'
                          : 'Atenção: este enunciado sofreu ALTERAÇÃO de redação. Confira a data/histórico.'}
                      </div>
                    )}

                    {/* Tese / Resumo */}
                    {it.tese && (
                      <div className="rounded-2xl bg-teal-600/10 border border-teal-500/30 px-3.5 py-2.5 text-xs">
                        <span className="font-extrabold text-teal-700 dark:text-teal-300 uppercase text-[10px] tracking-wider block mb-0.5">
                          Tese / Ideia Central
                        </span>
                        <p className="font-semibold text-[var(--text-main)]">{it.tese}</p>
                      </div>
                    )}

                    {/* Ementa (MAIÚSCULAS separada) */}
                    {it.ementa && (
                      <p
                        className={`text-[11px] font-extrabold uppercase tracking-wide text-muted-theme ${
                          isCanceled ? 'line-through opacity-70' : ''
                        }`}
                      >
                        {it.ementa}
                      </p>
                    )}

                    {/* Enunciado literal com grifos clicáveis (amarelo, vermelho, verde) */}
                    <div className={`space-y-1.5 ${isCanceled ? 'line-through opacity-65' : ''}`}>
                      {blocks.map((blk) => {
                        const tone = it.grifos?.[blk.id] || 'none';
                        const style = HIGHLIGHT_STYLES[tone];
                        return (
                          <div
                            key={blk.id}
                            onClick={() => handleToggleHighlight(it.id, blk.id)}
                            title="Clique para alternar grifo: amarelo → vermelho → verde → sem grifo"
                            className={`cursor-pointer rounded-xl px-3 py-2 text-sm leading-relaxed transition hover:bg-black/5 dark:hover:bg-white/5 ${style.bg} ${style.border}`}
                          >
                            {blk.isItem && (
                              <strong className="mr-1.5 text-teal-600 dark:text-teal-400">
                                {blk.marker} –
                              </strong>
                            )}
                            <DictionaryText text={blk.body} />
                          </div>
                        );
                      })}
                      <p className="text-[10px] text-muted-theme inline-flex items-center gap-1 pt-0.5">
                        <Highlighter className="w-3 h-3" />
                        Clique em qualquer parágrafo para grifar (amarelo / vermelho / verde)
                      </p>
                    </div>

                    {/* Comentário (separado da Anotação Pessoal — recolhido em 3 linhas com Ver mais) */}
                    {it.comentario && (
                      <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/8 p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300 inline-flex items-center gap-1.5">
                            <MessageSquareText className="w-3.5 h-3.5" />
                            Comentário & Caso Hipotético
                          </span>
                          {it.comentario_gerado_por_ia && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold inline-flex items-center gap-1">
                              <Sparkles className="w-2.5 h-2.5" />
                              Gerado por IA
                            </span>
                          )}
                        </div>
                        <JurisprudenciaRichText text={it.comentario} collapsedLines={3} />
                      </div>
                    )}

                    {/* Anotação Pessoal (separada do Comentário) */}
                    {it.note && (
                      <div className="rounded-2xl subtle-surface border border-theme p-3.5 space-y-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-theme inline-flex items-center gap-1">
                          <StickyNote className="w-3 h-3" />
                          Anotação Pessoal
                        </span>
                        <p className="text-xs whitespace-pre-wrap leading-relaxed">{it.note}</p>
                      </div>
                    )}

                    {/* Histórico de redação (opcional) */}
                    {it.historico_redacao && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenHistoryIds((prev) => ({ ...prev, [it.id]: !prev[it.id] }))
                          }
                          className="text-[11px] font-bold text-muted-theme hover:text-[var(--text-main)] inline-flex items-center gap-1"
                        >
                          <History className="w-3.5 h-3.5" />
                          {openHistoryIds[it.id] ? 'Ocultar histórico de redação' : 'Ver histórico de redação'}
                        </button>
                        {openHistoryIds[it.id] && (
                          <div className="mt-1.5 rounded-xl subtle-surface border border-theme p-3 text-xs text-muted-theme whitespace-pre-wrap">
                            {it.historico_redacao}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Artigos vinculados na Lei Seca */}
                    {it.artigos_relacionados.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-theme mr-1 inline-flex items-center gap-1">
                          <BookOpen className="w-3 h-3" />
                          Lei Seca:
                        </span>
                        {it.artigos_relacionados.map((art, aIdx) => (
                          <Link
                            key={`${it.id}_art_${aIdx}`}
                            href={`/p/${profileId}/lei-seca?art=${encodeURIComponent(art)}`}
                            className="px-2.5 py-1 rounded-xl bg-sky-500/12 border border-sky-500/30 text-sky-700 dark:text-sky-300 text-[11px] font-bold hover:bg-sky-500/20 transition"
                          >
                            {art} ↗
                          </Link>
                        ))}
                      </div>
                    )}

                    {/* Painel de Sugestões da IA pendentes de confirmação */}
                    {sug && (
                      <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-extrabold text-violet-700 dark:text-violet-300 inline-flex items-center gap-1.5">
                            <Sparkles className="w-4 h-4" />
                            Sugestão da IA (aguardando sua confirmação)
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDiscardAiSuggestion(it)}
                              className="px-3 py-1 rounded-xl border border-theme subtle-surface text-[11px] font-bold text-muted-theme hover:text-rose-500"
                            >
                              Descartar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmAiSuggestion(it)}
                              className="px-3 py-1 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Confirmar e salvar
                            </button>
                          </div>
                        </div>

                        {(() => {
                          const d = editingSuggestionDraft[it.id] || {};
                          const curMat = d.materia !== undefined ? d.materia : sug.materia || '';
                          const curAssunto = d.assunto !== undefined ? d.assunto : sug.assunto || '';
                          const curTema = d.tema !== undefined ? d.tema : sug.tema || '';
                          const curStatus = d.status !== undefined ? d.status : sug.status || it.status;
                          const curTese = d.tese !== undefined ? d.tese : sug.tese || '';
                          const curArts =
                            d.artigosText !== undefined
                              ? d.artigosText
                              : (sug.artigos_relacionados || []).join(', ');
                          const patchDraft = (patch: Partial<typeof d>) =>
                            setEditingSuggestionDraft((prev) => ({
                              ...prev,
                              [it.id]: { ...(prev[it.id] || {}), ...patch },
                            }));
                          const assuntoOpts = getAssuntoOptionsForMateria(curMat);
                          const temaOpts = getTemaOptionsForMateria(curMat);
                          const matInList = autocompleteOptions.materias.includes(curMat);
                          const assInList = assuntoOpts.includes(curAssunto);
                          const temaInList = temaOpts.includes(curTema);

                          return (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                              <div className="space-y-1">
                                <label className="text-[11px] font-bold text-muted-theme block">
                                  Matéria (editável):
                                </label>
                                <select
                                  value={matInList ? curMat : '__CUSTOM__'}
                                  onChange={(e) => {
                                    if (e.target.value !== '__CUSTOM__') {
                                      patchDraft({ materia: e.target.value });
                                    } else {
                                      patchDraft({ materia: curMat || '' });
                                    }
                                  }}
                                  className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                >
                                  <option value="">Selecionar matéria...</option>
                                  {autocompleteOptions.materias.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                  <option value="__CUSTOM__">✏️ Personalizado (escrever)...</option>
                                </select>
                                {!matInList && (
                                  <input
                                    type="text"
                                    value={curMat}
                                    onChange={(e) => patchDraft({ materia: e.target.value })}
                                    placeholder="Digite a matéria..."
                                    className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                  />
                                )}
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] font-bold text-muted-theme block">
                                  Assunto / Tópico (editável):
                                </label>
                                <select
                                  value={assInList ? curAssunto : '__CUSTOM__'}
                                  onChange={(e) => {
                                    if (e.target.value !== '__CUSTOM__') {
                                      patchDraft({ assunto: e.target.value });
                                    } else {
                                      patchDraft({ assunto: curAssunto || '' });
                                    }
                                  }}
                                  className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                >
                                  <option value="">Selecionar assunto...</option>
                                  {assuntoOpts.map((a) => (
                                    <option key={a} value={a}>
                                      {a}
                                    </option>
                                  ))}
                                  <option value="__CUSTOM__">✏️ Personalizado (escrever)...</option>
                                </select>
                                {!assInList && (
                                  <input
                                    type="text"
                                    value={curAssunto}
                                    onChange={(e) => patchDraft({ assunto: e.target.value })}
                                    placeholder="Digite o assunto..."
                                    className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                  />
                                )}
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] font-bold text-muted-theme block">
                                  Tema (editável):
                                </label>
                                <select
                                  value={temaInList ? curTema : '__CUSTOM__'}
                                  onChange={(e) => {
                                    if (e.target.value !== '__CUSTOM__') {
                                      patchDraft({ tema: e.target.value });
                                    } else {
                                      patchDraft({ tema: curTema || '' });
                                    }
                                  }}
                                  className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                >
                                  <option value="">Selecionar tema...</option>
                                  {temaOpts.map((t) => (
                                    <option key={t} value={t}>
                                      {t}
                                    </option>
                                  ))}
                                  <option value="__CUSTOM__">✏️ Personalizado (escrever)...</option>
                                </select>
                                {!temaInList && (
                                  <input
                                    type="text"
                                    value={curTema}
                                    onChange={(e) => patchDraft({ tema: e.target.value })}
                                    placeholder="Digite o tema..."
                                    className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                  />
                                )}
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] font-bold text-muted-theme block">
                                  Status sugerido (editável):
                                </label>
                                <select
                                  value={curStatus}
                                  onChange={(e) =>
                                    patchDraft({ status: e.target.value as EnunciadoStatus })
                                  }
                                  className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                >
                                  <option value="vigente">Vigente</option>
                                  <option value="alterada">Alterada</option>
                                  <option value="cancelada">Cancelada</option>
                                </select>
                              </div>

                              <div className="sm:col-span-2 space-y-1">
                                <label className="text-[11px] font-bold text-muted-theme block">
                                  Tese / Resumo (editável):
                                </label>
                                <input
                                  type="text"
                                  value={curTese}
                                  onChange={(e) => patchDraft({ tese: e.target.value })}
                                  placeholder="Resumo em 1 frase..."
                                  className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                />
                              </div>

                              <div className="sm:col-span-2 space-y-1">
                                <label className="text-[11px] font-bold text-muted-theme block">
                                  Artigos relacionados (separados por vírgula):
                                </label>
                                <input
                                  type="text"
                                  value={curArts}
                                  onChange={(e) => patchDraft({ artigosText: e.target.value })}
                                  placeholder="Ex: Art. 7º CF, Art. 442 CLT"
                                  className="w-full rounded-xl border border-violet-500/35 bg-white dark:bg-[#0f172a] px-2.5 py-1.5 text-xs"
                                />
                              </div>
                            </div>
                          );
                        })()}

                        {sug.comentario && (
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-violet-700 dark:text-violet-300">
                              Comentário sugerido (editável antes de confirmar):
                            </label>
                            <textarea
                              rows={5}
                              value={editingSuggestionComment[it.id] ?? sug.comentario}
                              onChange={(e) =>
                                setEditingSuggestionComment((prev) => ({
                                  ...prev,
                                  [it.id]: e.target.value,
                                }))
                              }
                              className="w-full rounded-xl border border-violet-500/35 bg-[var(--bg-card)] p-2.5 text-xs leading-relaxed"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Barra inferior de ferramentas IA & Revisão Ativa */}
                    <div className="pt-2 border-t border-theme/60 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAiClassifyCard(it)}
                        className="px-3 py-1.5 rounded-xl subtle-surface border border-theme hover:border-violet-500/40 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        title="Sugere matéria, assunto, tema, tese e artigos relacionados sem alterar o enunciado"
                      >
                        {isBusy && aiBusyKind === 'classify' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-violet-500" />
                        )}
                        Classificar ({aiName})
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleAiCommentCard(it)}
                        className="px-3 py-1.5 rounded-xl subtle-surface border border-theme hover:border-indigo-500/40 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        title="Gera explicação prática + caso hipotético + pegadinha FCC (requer confirmação)"
                      >
                        {isBusy && aiBusyKind === 'comment' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MessageSquareText className="w-3.5 h-3.5 text-indigo-500" />
                        )}
                        Gerar comentário com IA
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleOpenPractice(it)}
                        className="px-3 py-1.5 rounded-xl bg-teal-600/12 border border-teal-500/35 text-teal-700 dark:text-teal-300 hover:bg-teal-600/20 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                        title="Gera flashcards de lacuna e questões Certo/Errado estilo FCC"
                      >
                        {isBusy && aiBusyKind === 'practice' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Layers className="w-3.5 h-3.5" />
                        )}
                        Praticar (Lacuna + C/E FCC)
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}

        </div>
          {filteredItems.length > visibleCount && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((v) => v + 25)}
                className="px-5 py-2.5 rounded-2xl subtle-surface border border-theme text-xs font-bold hover:border-teal-500/50"
              >
                Carregar mais ({filteredItems.length - visibleCount} restantes)
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: ASSISTENTE DE MIGRAÇÃO IDEMPOTENTE DA LEI SECA                 */}
      {/* ===================================================================== */}
      {showMigrationModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border-2 border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-theme flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold flex items-center gap-2">
                  <ArrowRightLeft className="w-5 h-5 text-amber-500" />
                  Migrar Súmulas e OJs da Lei Seca (Idempotente)
                </h2>
                <p className="text-xs text-muted-theme mt-0.5">
                  Preserva favoritos, Relido (Nx), grifos e anotações pessoais. Separa a ementa em maiúsculas do enunciado e nunca duplica registros.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMigrationModal(false)}
                className="p-1.5 rounded-xl subtle-surface text-muted-theme"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Resumo antes da migração */}
              <div className="rounded-2xl subtle-surface border border-theme p-3.5 space-y-2">
                <p className="text-xs font-bold">
                  Encontrados na Lei Seca: <strong>{leiSecaCandidates.length}</strong> itens de jurisprudência
                </p>
                <div className="flex flex-wrap gap-2">
                  {migrationBucketCounts.map(([bucket, count]) => (
                    <span
                      key={bucket}
                      className="px-2.5 py-1 rounded-xl bg-[var(--bg-card)] border border-theme text-xs font-bold"
                    >
                      {bucket}: <span className="text-teal-500">{count}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Lista de itens sem tribunal (categoria genérica "Súmulas") — usuário decide */}
              {leiSecaCandidates.some((c) => c.needsTribunalDecision) && (
                <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 p-4 space-y-3">
                  <p className="text-xs font-extrabold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Itens sem tribunal identificado — escolha manualmente (não adivinhamos):
                  </p>
                  {leiSecaCandidates
                    .filter((c) => c.needsTribunalDecision)
                    .map((c) => (
                      <div
                        key={c.sourceId}
                        className="rounded-xl bg-[var(--bg-card)] border border-theme p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold">{c.originalTitle}</p>
                          <p className="text-[11px] text-muted-theme line-clamp-2 mt-0.5">
                            {c.enunciado}
                          </p>
                        </div>
                        <select
                          value={manualTribunalBySource[c.sourceId] || ''}
                          onChange={(e) => {
                            const val = e.target.value as Tribunal | '';
                            if (!val) return;
                            setManualTribunalBySource((prev) => ({
                              ...prev,
                              [c.sourceId]: val,
                            }));
                          }}
                          className="px-3 py-1.5 rounded-xl subtle-surface border border-amber-500/50 text-xs font-bold shrink-0"
                        >
                          <option value="">Escolher tribunal...</option>
                          {TRIBUNAIS.map((tr) => (
                            <option key={tr} value={tr}>
                              {tr}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                </div>
              )}

              {/* Prévia resumida */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
                  Prévia dos itens ({leiSecaCandidates.length})
                </p>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {leiSecaCandidates.map((c) => {
                    const alreadyDone = migratedSourceIdSet.has(c.sourceId);
                    return (
                      <div
                        key={c.sourceId}
                        className="rounded-xl subtle-surface border border-theme px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-bold">
                            {c.tipo} {c.numero} ({c.detectedTribunal || manualTribunalBySource[c.sourceId] || '?'})
                          </span>
                          {c.ementa && (
                            <span className="ml-2 text-[10px] text-teal-600 dark:text-teal-400 font-semibold">
                              • Ementa separada
                            </span>
                          )}
                          <div className="text-[10px] text-muted-theme">
                            {c.favorite ? '★ Favorito · ' : ''}
                            {c.readCount > 0 ? `Relido ${c.readCount}x · ` : ''}
                            {Object.keys(c.highlights).length > 0
                              ? `${Object.keys(c.highlights).length} grifo(s) · `
                              : ''}
                            {c.note ? 'Com anotação' : c.bucketLabel}
                          </div>
                        </div>
                        {alreadyDone && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold shrink-0">
                            Já migrado
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-theme flex flex-wrap items-center justify-between gap-2">
              <div>
                {(lastMigratedSourceIds.length > 0 ||
                  leiSecaCandidates.some((c) => migratedSourceIdSet.has(c.sourceId))) && (
                  <button
                    type="button"
                    onClick={handleRemoveMigratedFromLeiSeca}
                    className="px-3.5 py-2 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Confirmar remoção da Lei Seca
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowMigrationModal(false)}
                  className="px-4 py-2 rounded-xl subtle-surface border border-theme text-xs font-bold"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={migratingBusy}
                  onClick={() => void handleRunLeiSecaMigration()}
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {migratingBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Check className="w-4 h-4" />
                  )}
                  Migrar agora (sem apagar Lei Seca)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: CADASTRAR / EDITAR ENUNCIADO (COM ORIGEM, TESE, 3 NÍVEIS, COMENTÁRIO) */}
      {/* ===================================================================== */}
      {showForm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <form
            onSubmit={handleSaveSingle}
            className="bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border-2 border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-theme flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold">
                {editingId ? 'Editar Enunciado' : 'Novo Enunciado de Jurisprudência'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-1.5 rounded-xl subtle-surface text-muted-theme"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              {/* Identificação automática com DeepSeek */}
              <div className="rounded-2xl border border-teal-500/35 bg-teal-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="text-[11px]">
                  <p className="font-extrabold text-teal-700 dark:text-teal-300">
                    Cole o texto da súmula/OJ no campo Enunciado e clique ao lado:
                  </p>
                  <p className="text-muted-theme">
                    O {aiName} identifica e preenche automaticamente tribunal, tipo, número, ementa, status e artigos sem alterar o texto literal.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button
                    type="button"
                    disabled={identifyingFormAi}
                    onClick={() => void handleIdentifySingleWithAi()}
                    className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {identifyingFormAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {identifyingFormAi ? 'Identificando...' : `Identificar com ${aiName}`}
                  </button>
                  <button
                    type="button"
                    disabled={classifyingFormAi}
                    onClick={() => void handleClassifyFormWithAi()}
                    className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    title="Usa o DeepSeek para sugerir Matéria, Assunto, Tema, Tese e Status direto nos campos abaixo"
                  >
                    {classifyingFormAi ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {classifyingFormAi ? 'Classificando...' : `Classificar com ${aiName}`}
                  </button>
                </div>
              </div>

              {/* Linha 1: Tribunal, Tipo, Número, Status */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="font-bold text-muted-theme block mb-1">Tribunal *</label>
                  <select
                    value={formTribunal}
                    onChange={(e) => setFormTribunal(e.target.value as Tribunal)}
                    className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                  >
                    {TRIBUNAIS.map((tr) => (
                      <option key={tr} value={tr}>
                        {tr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-muted-theme block mb-1">Tipo *</label>
                  <select
                    value={formTipo}
                    onChange={(e) => setFormTipo(e.target.value as EnunciadoTipo)}
                    className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                  >
                    {ENUNCIADO_TIPOS.map((tp) => (
                      <option key={tp} value={tp}>
                        {tp}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-muted-theme block mb-1">Número *</label>
                  <input
                    type="text"
                    required
                    value={formNumero}
                    onChange={(e) => setFormNumero(e.target.value)}
                    placeholder="Ex: 430, 331, 191"
                    className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                  />
                </div>
                <div>
                  <label className="font-bold text-muted-theme block mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as EnunciadoStatus)}
                    className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                  >
                    <option value="vigente">Vigente</option>
                    <option value="alterada">Alterada</option>
                    <option value="cancelada">Cancelada</option>
                  </select>
                </div>
              </div>

              {/* Origem + Data */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-muted-theme block mb-1">
                    Origem (opcional)
                  </label>
                  <input
                    type="text"
                    value={formOrigem}
                    onChange={(e) => setFormOrigem(e.target.value)}
                    placeholder='Ex: "TST – Súmula 430", "STJ – Informativo 878"'
                    className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                  />
                </div>
                <div>
                  <label className="font-bold text-muted-theme block mb-1">
                    Data de aprovação / alteração (opcional)
                  </label>
                  <input
                    type="text"
                    value={formDataStatus}
                    onChange={(e) => setFormDataStatus(e.target.value)}
                    placeholder="Ex: Res. 185/2012 · 25/09/2012"
                    className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                  />
                </div>
              </div>

              {/* Classificação em 3 níveis: selects com opções existentes + Personalizado */}
              {(() => {
                const formAssuntoOpts = getAssuntoOptionsForMateria(formMateria);
                const formTemaOpts = getTemaOptionsForMateria(formMateria);
                const isCustomMat =
                  customMateriaMode ||
                  (Boolean(formMateria) && !autocompleteOptions.materias.includes(formMateria));
                const isCustomAss =
                  customAssuntoMode ||
                  (Boolean(formAssunto) && !formAssuntoOpts.includes(formAssunto));
                const isCustomTem =
                  customTemaMode ||
                  (Boolean(formTema) && !formTemaOpts.includes(formTema));

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1.5">
                      <label className="font-bold text-muted-theme block">Matéria</label>
                      <select
                        value={isCustomMat ? '__CUSTOM__' : formMateria}
                        onChange={(e) => {
                          if (e.target.value === '__CUSTOM__') {
                            setCustomMateriaMode(true);
                          } else {
                            setCustomMateriaMode(false);
                            setFormMateria(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                      >
                        <option value="">Selecionar matéria...</option>
                        {autocompleteOptions.materias.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                        <option value="__CUSTOM__">✏️ Personalizado (escrever nova)...</option>
                      </select>
                      {isCustomMat && (
                        <input
                          type="text"
                          value={formMateria}
                          onChange={(e) => setFormMateria(e.target.value)}
                          placeholder="Digite a nova matéria..."
                          className="w-full px-3 py-2 rounded-xl subtle-surface border border-violet-500/40"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="font-bold text-muted-theme block">Assunto / Tópico</label>
                      <select
                        value={isCustomAss ? '__CUSTOM__' : formAssunto}
                        onChange={(e) => {
                          if (e.target.value === '__CUSTOM__') {
                            setCustomAssuntoMode(true);
                          } else {
                            setCustomAssuntoMode(false);
                            setFormAssunto(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                      >
                        <option value="">Selecionar tópico/assunto...</option>
                        {formAssuntoOpts.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                        <option value="__CUSTOM__">✏️ Personalizado (escrever novo)...</option>
                      </select>
                      {isCustomAss && (
                        <input
                          type="text"
                          value={formAssunto}
                          onChange={(e) => setFormAssunto(e.target.value)}
                          placeholder="Digite o novo assunto..."
                          className="w-full px-3 py-2 rounded-xl subtle-surface border border-violet-500/40"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="font-bold text-muted-theme block">Tema</label>
                      <select
                        value={isCustomTem ? '__CUSTOM__' : formTema}
                        onChange={(e) => {
                          if (e.target.value === '__CUSTOM__') {
                            setCustomTemaMode(true);
                          } else {
                            setCustomTemaMode(false);
                            setFormTema(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                      >
                        <option value="">Selecionar tema...</option>
                        {formTemaOpts.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                        <option value="__CUSTOM__">✏️ Personalizado (escrever novo)...</option>
                      </select>
                      {isCustomTem && (
                        <input
                          type="text"
                          value={formTema}
                          onChange={(e) => setFormTema(e.target.value)}
                          placeholder="Digite o novo tema..."
                          className="w-full px-3 py-2 rounded-xl subtle-surface border border-violet-500/40"
                        />
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Tese / Resumo */}
              <div>
                <label className="font-bold text-muted-theme block mb-1">
                  Tese / Resumo (opcional — 1 frase com a ideia central)
                </label>
                <input
                  type="text"
                  value={formTese}
                  onChange={(e) => setFormTese(e.target.value)}
                  placeholder="Ex: Contrato nulo com a Administração dá direito apenas a saldo de salário e FGTS."
                  className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                />
              </div>

              {/* Ementa (MAIÚSCULAS) */}
              <div>
                <label className="font-bold text-muted-theme block mb-1">
                  Ementa / Título em maiúsculas (opcional — separado automaticamente ao salvar)
                </label>
                <input
                  type="text"
                  value={formEmenta}
                  onChange={(e) => setFormEmenta(e.target.value)}
                  placeholder="Ex: ADMINISTRAÇÃO PÚBLICA INDIRETA. CONTRATAÇÃO. ART. 37, II, DA CF/1988."
                  className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                />
              </div>

              {/* Enunciado Literal */}
              <div>
                <label className="font-bold text-muted-theme block mb-1">
                  Enunciado literal * (nunca alterado pela IA)
                </label>
                <textarea
                  required
                  rows={4}
                  value={formTexto}
                  onChange={(e) => setFormTexto(e.target.value)}
                  placeholder="Cole aqui o texto oficial exatamente como publicado pelo tribunal..."
                  className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme leading-relaxed"
                />
              </div>

              {/* Comentário (com suporte a negrito, atalhos de seção e Gerar com IA sob confirmação) */}
              <div className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-extrabold text-indigo-600 dark:text-indigo-300 inline-flex items-center gap-1.5">
                    <MessageSquareText className="w-3.5 h-3.5" />
                    Comentário (explicação prática, caso hipotético, pegadinha — aceita **negrito**)
                  </label>
                  <button
                    type="button"
                    disabled={generatingFormComment}
                    onClick={() => void handleGenerateCommentInForm()}
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {generatingFormComment ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    Gerar comentário com IA
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(['Explicando', 'Caso hipotético', 'Pegadinha da banca'] as const).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => appendCommentTemplate(sec)}
                      className="px-2.5 py-1 rounded-lg subtle-surface border border-theme text-[10px] font-bold hover:border-indigo-500/40"
                    >
                      + {sec}
                    </button>
                  ))}
                  {formComentarioAi && (
                    <span className="ml-auto px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                      Marcado como gerado por IA
                    </span>
                  )}
                </div>

                {/* Prévia de comentário gerado pela IA — exige confirmação explícita */}
                {aiCommentDraft && (
                  <div className="rounded-xl border border-violet-500/45 bg-violet-500/10 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-violet-700 dark:text-violet-300">
                        Rascunho gerado por IA (edite se quiser e clique em Confirmar):
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAiCommentDraft(null)}
                          className="px-2.5 py-1 rounded-lg subtle-surface border border-theme text-[10px] font-bold"
                        >
                          Descartar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFormComentario(aiCommentDraft.comentario);
                            setFormComentarioAi(true);
                            if (!formTese.trim() && aiCommentDraft.tese) {
                              setFormTese(aiCommentDraft.tese);
                            }
                            setAiCommentDraft(null);
                            notify('Comentário confirmado no formulário! Clique em Salvar para gravar.', 'success');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          Confirmar comentário
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={5}
                      value={aiCommentDraft.comentario}
                      onChange={(e) =>
                        setAiCommentDraft((prev) =>
                          prev ? { ...prev, comentario: e.target.value } : null
                        )
                      }
                      className="w-full rounded-xl border border-violet-500/35 bg-[var(--bg-card)] p-2.5 text-xs leading-relaxed"
                    />
                  </div>
                )}

                <textarea
                  ref={commentTextareaRef}
                  value={formComentario}
                  onChange={(e) => setFormComentario(e.target.value)}
                  placeholder="Explique o que o enunciado significa na prática, adicione um caso hipotético ou pegadinha da FCC..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-theme leading-relaxed resize-none overflow-hidden"
                />
              </div>

              {/* Artigos vinculados da Lei Seca */}
              <div className="space-y-2">
                <label className="font-bold text-muted-theme block">
                  Artigos vinculados da Lei Seca (separados por vírgula)
                </label>
                <input
                  type="text"
                  value={formArtigos}
                  onChange={(e) => setFormArtigos(e.target.value)}
                  placeholder="Ex: CLT art. 477, CF/88 art. 37, II"
                  className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                />
                {savedLeiSecaOptions.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => {
                      const picked = e.target.value;
                      if (!picked) return;
                      setFormArtigos((prev) => {
                        const list = prev
                          .split(/[,;]+/)
                          .map((x) => x.trim())
                          .filter(Boolean);
                        if (!list.includes(picked)) list.push(picked);
                        return list.join(', ');
                      });
                    }}
                    className="w-full px-3 py-1.5 rounded-xl subtle-surface border border-theme text-[11px] text-muted-theme"
                  >
                    <option value="">+ Vincular artigo já salvo na Lei Seca...</option>
                    {savedLeiSecaOptions.map((opt) => (
                      <option key={opt.id} value={`${opt.lawName} ${opt.title}`}>
                        {opt.lawName} — {opt.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Anotação Pessoal (separada do Comentário) */}
              <div>
                <label className="font-bold text-muted-theme block mb-1">
                  Anotação pessoal (separada do Comentário)
                </label>
                <textarea
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="Seus lembretes pessoais, mnemônicos, questões que errou..."
                  className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                />
              </div>

              {/* Histórico de Redação */}
              <div>
                <label className="font-bold text-muted-theme block mb-1">
                  Histórico de redação (opcional)
                </label>
                <textarea
                  rows={2}
                  value={formHistorico}
                  onChange={(e) => setFormHistorico(e.target.value)}
                  placeholder="Ex: Redação anterior (Res. 121/2003)..."
                  className="w-full px-3 py-2 rounded-xl subtle-surface border border-theme"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t border-theme flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 rounded-xl subtle-surface border border-theme text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                {editingId ? 'Salvar Alterações' : 'Salvar Enunciado'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: IMPORTAÇÃO EM LOTE / ARQUIVO                                   */}
      {/* ===================================================================== */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border-2 border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-theme flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <Upload className="w-5 h-5 text-teal-500" />
                Importar vários enunciados de uma vez
              </h2>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="p-1.5 rounded-xl subtle-surface text-muted-theme"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={batchDefaultTribunal}
                  onChange={(e) => setBatchDefaultTribunal(e.target.value as Tribunal)}
                  className="px-3 py-2 rounded-xl subtle-surface border border-theme font-semibold"
                >
                  {TRIBUNAIS.map((tr) => (
                    <option key={tr} value={tr}>
                      Tribunal padrão: {tr}
                    </option>
                  ))}
                </select>
                <select
                  value={batchDefaultTipo}
                  onChange={(e) => setBatchDefaultTipo(e.target.value as EnunciadoTipo)}
                  className="px-3 py-2 rounded-xl subtle-surface border border-theme font-semibold"
                >
                  {ENUNCIADO_TIPOS.map((tp) => (
                    <option key={tp} value={tp}>
                      Tipo padrão: {tp}
                    </option>
                  ))}
                </select>
                <select
                  value={batchDefaultMateria}
                  onChange={(e) => setBatchDefaultMateria(e.target.value)}
                  className="px-3 py-2 rounded-xl subtle-surface border border-theme font-semibold"
                >
                  <option value="">Matéria padrão (opcional)</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer px-3.5 py-2 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 font-bold inline-flex items-center gap-1.5">
                  {extractingFile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileUp className="w-4 h-4 text-teal-500" />
                  )}
                  Carregar PDF / DOCX / HTML / TXT
                  <input
                    type="file"
                    accept=".pdf,.docx,.html,.htm,.txt"
                    className="hidden"
                    disabled={extractingFile}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleBatchFileUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={handleGenerateBatchPreview}
                  className="px-4 py-2 rounded-xl bg-teal-600/15 border border-teal-500/40 text-teal-700 dark:text-teal-300 font-bold"
                >
                  Detectar rápido (local)
                </button>
                <button
                  type="button"
                  disabled={identifyingBatchAi}
                  onClick={() => void handleIdentifyBatchWithAi()}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {identifyingBatchAi ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {identifyingBatchAi ? 'Identificando...' : `Identificar com ${aiName}`}
                </button>
              </div>

              <textarea
                rows={6}
                value={batchRawText}
                onChange={(e) => setBatchRawText(e.target.value)}
                placeholder="Cole aqui várias Súmulas ou OJs de uma vez (ex: Súmula 331 do TST... Súmula 430 do TST...)..."
                className="w-full px-3 py-2.5 rounded-2xl subtle-surface border border-theme leading-relaxed"
              />

              {batchPreview.length > 0 && (
                <div className="space-y-2">
                  <p className="font-bold text-teal-600 dark:text-teal-400">
                    Prévia detectada ({batchPreview.length} enunciado(s)):
                  </p>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {batchPreview.map((d, idx) => (
                      <div
                        key={d.tempId}
                        className="rounded-xl subtle-surface border border-theme p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold">
                            {d.tipo} {d.numero} – {d.tribunal} ({d.status})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setBatchPreview((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-muted-theme hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] text-muted-theme line-clamp-2">{d.texto}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-4 border-t border-theme flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="px-4 py-2 rounded-xl subtle-surface border border-theme text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={batchPreview.length === 0}
                onClick={handleConfirmBatchImport}
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold disabled:opacity-40"
              >
                Salvar {batchPreview.length} enunciado(s)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: PRÁTICA ATIVA (LACUNAS + CERTO/ERRADO FCC -> REVISAR 1/7/30d)  */}
      {/* ===================================================================== */}
      {practiceSession && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border-2 border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-theme flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold flex items-center gap-2">
                  <Layers className="w-5 h-5 text-teal-500" />
                  Revisão Ativa: {formatEnunciadoTitle(practiceSession.item)}
                </h2>
                <p className="text-[11px] text-muted-theme">
                  Erros em Certo/Errado entram automaticamente na fila de Revisar (1, 7 e 30 dias) e no Caderno de Erros.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPracticeSession(null)}
                className="p-1.5 rounded-xl subtle-surface text-muted-theme"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1 text-xs">
              {/* Questões Certo / Errado FCC */}
              {practiceSession.trueFalseQuestions.length > 0 && (
                <div className="space-y-3">
                  <h3 className="font-extrabold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                    Questões Certo / Errado (Estilo FCC)
                  </h3>
                  {practiceSession.trueFalseQuestions.map((q, idx) => {
                    const userChoice = practiceSession.answers[idx];
                    const correctLabel: 'Certo' | 'Errado' = q.isCorrect ? 'Certo' : 'Errado';
                    const isHit = userChoice === correctLabel;

                    return (
                      <div
                        key={`tf_${idx}`}
                        className="rounded-2xl subtle-surface border border-theme p-4 space-y-3"
                      >
                        <p className="text-sm leading-relaxed font-medium">{q.statement}</p>
                        <div className="flex items-center gap-2">
                          {(['Certo', 'Errado'] as const).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              disabled={Boolean(userChoice)}
                              onClick={() => void handleAnswerPracticeTF(idx, opt)}
                              className={`px-4 py-2 rounded-xl border text-xs font-bold transition ${
                                userChoice === opt
                                  ? isHit
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-rose-600 border-rose-600 text-white'
                                  : 'bg-[var(--bg-card)] border-theme hover:border-teal-500'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                        {userChoice && (
                          <div
                            className={`rounded-xl p-3 border text-xs space-y-1 ${
                              isHit
                                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                : 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            <p className="font-extrabold flex items-center gap-1.5">
                              {isHit ? (
                                <CheckCircle2 className="w-4 h-4" />
                              ) : (
                                <XCircle className="w-4 h-4" />
                              )}
                              {isHit
                                ? `Acertou! Gabarito: ${correctLabel}`
                                : `Errou (Gabarito: ${correctLabel}) — agendado em Revisar (1, 7 e 30 dias)`}
                            </p>
                            <p className="text-[var(--text-main)]/90">{q.justification}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Flashcards de Lacuna */}
              {practiceSession.clozeFlashcards.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                      Flashcards de Lacuna (Cloze)
                    </h3>
                    <button
                      type="button"
                      disabled={practiceSession.savedFlashcards}
                      onClick={() => void handleSavePracticeCloze()}
                      className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {practiceSession.savedFlashcards
                        ? 'Salvos nos Flashcards!'
                        : `Salvar ${practiceSession.clozeFlashcards.length} flashcard(s)`}
                    </button>
                  </div>
                  {practiceSession.clozeFlashcards.map((c, idx) => (
                    <div
                      key={`clz_${idx}`}
                      className="rounded-2xl subtle-surface border border-theme p-3.5 space-y-1.5"
                    >
                      <p className="font-bold">{c.front}</p>
                      <p className="text-teal-600 dark:text-teal-400 font-semibold">→ {c.back}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-theme flex justify-end">
              <button
                type="button"
                onClick={() => setPracticeSession(null)}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
              >
                Concluir prática
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: RELATÓRIO DE VIGÊNCIA (DEEPSEEK)                               */}
      {/* ===================================================================== */}
      {auditReport && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0f172a] text-slate-900 dark:text-slate-100 border-2 border-slate-200 dark:border-slate-700 rounded-3xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-indigo-500" />
                  Verificação de Vigência ({aiName})
                </h2>
                <p className="text-xs text-muted-theme mt-0.5">{auditReport.summary}</p>
              </div>
              <button
                type="button"
                onClick={() => setAuditReport(null)}
                className="p-1.5 rounded-xl subtle-surface text-muted-theme"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-2xl subtle-surface border border-theme p-3 text-center">
                  <p className="text-[10px] font-bold uppercase text-muted-theme">Analisados</p>
                  <p className="text-lg font-extrabold">{auditReport.totalChecked}</p>
                </div>
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-center">
                  <p className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                    Tudo certo
                  </p>
                  <p className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                    {auditReport.okCount}
                  </p>
                </div>
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3 text-center">
                  <p className="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                    Alertas
                  </p>
                  <p className="text-lg font-extrabold text-amber-600 dark:text-amber-400">
                    {auditReport.alerts.length}
                  </p>
                </div>
              </div>

              {auditReport.alerts.length === 0 ? (
                <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-1">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                  <p className="font-bold text-sm text-emerald-700 dark:text-emerald-300">
                    Nenhuma inconsistência encontrada!
                  </p>
                  <p className="text-xs text-muted-theme">
                    Todos os enunciados verificados parecem estar com a vigência correta.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {auditReport.alerts.map((al) => {
                    const target = items.find((i) => i.id === al.id);
                    if (!target) return null;
                    return (
                      <div
                        key={al.id}
                        className="rounded-2xl subtle-surface border border-amber-500/40 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-sm">
                              {formatEnunciadoTitle(target)}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-slate-500/15 text-[10px] font-bold">
                              Atual: {target.status}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold uppercase">
                              Sugerido: {al.suggestedStatus}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setAuditReport((prev) =>
                                  prev
                                    ? { ...prev, alerts: prev.alerts.filter((a) => a.id !== al.id) }
                                    : null
                                )
                              }
                              className="px-2.5 py-1 rounded-lg subtle-surface border border-theme text-[11px] font-bold"
                            >
                              Manter
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyAuditAlert(al)}
                              className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-extrabold"
                            >
                              Atualizar status
                            </button>
                          </div>
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--text-main)]/90">
                          {al.reason}
                        </p>
                        {al.dataStatus && (
                          <p className="text-[11px] text-muted-theme font-semibold">
                            Referência/Data: {al.dataStatus}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
              {auditReport.alerts.length > 1 ? (
                <button
                  type="button"
                  onClick={handleApplyAllAuditAlerts}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold"
                >
                  Atualizar todos ({auditReport.alerts.length})
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setAuditReport(null)}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
