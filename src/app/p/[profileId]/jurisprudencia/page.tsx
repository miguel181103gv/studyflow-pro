'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useProfile } from '@/components/ProfileProvider';
import { useGlobal } from '@/components/GlobalProvider';
import { useAiProviderName } from '@/lib/useAiProvider';
import { DictionaryText } from '@/components/DictionaryText';
import {
  CLOUD_SYNC_EVENT,
  pushJurisprudenciaToCloud,
  trackDeletedIds,
} from '@/lib/cloudSync';
import { HIGHLIGHT_STYLES, nextTone, type HighlightTone } from '@/lib/leiSecaParser';
import { extractPdfTextInBrowser } from '@/lib/pdfBrowser';
import { extractDocxLawText, extractHtmlLawText } from '@/lib/docExtract';
import {
  ENUNCIADO_TIPOS,
  TRIBUNAIS,
  buildEnunciadoKey,
  formatEnunciadoTitle,
  parseBatchEnunciados,
  parseEnunciadoBlocks,
  validateLiteralPreservation,
  type Enunciado,
  type EnunciadoDraft,
  type EnunciadoPrioridade,
  type EnunciadoStatus,
  type EnunciadoTipo,
  type Tribunal,
} from '@/lib/jurisprudenciaParser';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileUp,
  Gavel,
  Globe,
  Highlighter,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

export default function JurisprudenciaPage() {
  const { profile, subjects, addFlashcards } = useProfile();
  const { notify } = useGlobal();
  const aiName = useAiProviderName();
  const searchParams = useSearchParams();

  const profileId = profile?.id || 'default';
  const storageKey = `sf_jurisprudencia_${profileId}`;
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  const [items, setItems] = useState<Enunciado[]>([]);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [visibleCount, setVisibleCount] = useState(25);

  // Filtros
  const [searchQuery, setSearchQuery] = useState('');
  const [tribunalFilter, setTribunalFilter] = useState<Tribunal | 'ALL'>('ALL');
  const [tipoFilter, setTipoFilter] = useState<EnunciadoTipo | 'ALL'>('ALL');
  const [materiaFilter, setMateriaFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'study' | 'ALL' | EnunciadoStatus>('study');
  const [readFilter, setReadFilter] = useState<'all' | 'favorites' | 'unread' | 'highlighted'>('all');

  // Modal de cadastro / edição individual
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTribunal, setFormTribunal] = useState<Tribunal>('TST');
  const [formTipo, setFormTipo] = useState<EnunciadoTipo>('Súmula');
  const [formNumero, setFormNumero] = useState('');
  const [formMateria, setFormMateria] = useState('');
  const [formStatus, setFormStatus] = useState<EnunciadoStatus>('vigente');
  const [formDataStatus, setFormDataStatus] = useState('');
  const [formPrioridade, setFormPrioridade] = useState<EnunciadoPrioridade>('normal');
  const [formArtigos, setFormArtigos] = useState('');
  const [formTexto, setFormTexto] = useState('');
  const [formNote, setFormNote] = useState('');
  const [formFonte, setFormFonte] = useState('');

  // Modal de importação em lote / arquivo com prévia editável
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchRawText, setBatchRawText] = useState('');
  const [batchDefaultTribunal, setBatchDefaultTribunal] = useState<Tribunal>('TST');
  const [batchDefaultTipo, setBatchDefaultTipo] = useState<EnunciadoTipo>('Súmula');
  const [batchDefaultMateria, setBatchDefaultMateria] = useState('');
  const [batchFonte, setBatchFonte] = useState('');
  const [batchPreview, setBatchPreview] = useState<EnunciadoDraft[]>([]);
  const [extractingFile, setExtractingFile] = useState(false);

  // Estado de carregamento de IA por cartão
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);
  const [aiBusyKind, setAiBusyKind] = useState<'enrich' | 'flashcards' | null>(null);

  // Busca na internet por tema (ex: "férias")
  const [webThemeInput, setWebThemeInput] = useState('');
  const [searchingWeb, setSearchingWeb] = useState(false);

  async function handleSearchJurisWeb(customTheme?: string) {
    const theme = (customTheme ?? webThemeInput ?? searchQuery).trim();
    if (!theme) {
      notify('Digite um tema para buscar na internet (ex: férias, horas extras, terceirização).', 'error');
      return;
    }
    setSearchingWeb(true);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'search_jurisprudencia_web',
          theme,
          tribunal: tribunalFilter,
          tipo: tipoFilter,
          subjectNames: subjects.map((s) => s.name),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !Array.isArray(json.data?.items)) {
        throw new Error(json.error || 'Não foi possível buscar jurisprudência na internet.');
      }

      const rawItems = json.data.items as Array<{
        tribunal?: string;
        tipo?: string;
        numero?: string;
        texto?: string;
        status?: string;
        data_status?: string;
        suggestedSubjectName?: string;
        artigos_relacionados?: string[];
        fonte?: string;
      }>;

      const drafts: EnunciadoDraft[] = rawItems
        .filter((x) => x?.numero && x?.texto)
        .map((x, idx) => {
          const tr: Tribunal =
            x.tribunal === 'STF' || x.tribunal === 'STJ' || x.tribunal === 'TST'
              ? x.tribunal
              : tribunalFilter !== 'ALL'
              ? tribunalFilter
              : 'TST';
          const tp: EnunciadoTipo = ENUNCIADO_TIPOS.includes(x.tipo as EnunciadoTipo)
            ? (x.tipo as EnunciadoTipo)
            : 'Súmula';
          const st: EnunciadoStatus =
            x.status === 'cancelada' || x.status === 'alterada' || x.status === 'vigente'
              ? x.status
              : 'vigente';
          const matchedSub = x.suggestedSubjectName
            ? subjects.find(
                (s) => s.name.trim().toLowerCase() === x.suggestedSubjectName!.trim().toLowerCase()
              )
            : undefined;
          return {
            tempId: `web_${idx}_${Date.now()}`,
            tribunal: tr,
            tipo: tp,
            numero: String(x.numero).trim(),
            texto: String(x.texto).trim(),
            materia:
              matchedSub?.id || (materiaFilter !== 'ALL' ? materiaFilter : ''),
            status: st,
            statusNeedsConfirm: st !== 'vigente',
            data_status: x.data_status ? String(x.data_status).trim() : undefined,
            artigos_relacionados: Array.isArray(x.artigos_relacionados)
              ? x.artigos_relacionados.filter(Boolean)
              : [],
            prioridade: 'normal',
          };
        });

      if (drafts.length === 0) {
        notify(`Nenhum enunciado encontrado na internet para "${theme}".`, 'info');
        return;
      }

      setBatchFonte(`Busca web: ${theme}`);
      setBatchPreview(drafts);
      setShowBatchModal(true);
      notify(
        `${drafts.length} enunciado(s) encontrado(s) para "${theme}". Revise a prévia e clique em Salvar!`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao buscar na internet.', 'error');
    } finally {
      setSearchingWeb(false);
    }
  }

  const autoCollapsedRef = useRef(false);

  // Carrega local + reage à sincronização da nuvem
  useEffect(() => {
    function loadLocal() {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setItems(parsed);
        } else {
          setItems([]);
        }
      } catch {
        setItems([]);
      }
    }
    loadLocal();
    const onSync = () => loadLocal();
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [storageKey]);

  // Lê parâmetro ?q= da URL (link reverso vindo da Lei Seca)
  useEffect(() => {
    const q = searchParams.get('q');
    if (q) {
      setSearchQuery(q);
      setStatusFilter('ALL');
    }
  }, [searchParams]);

  // Auto-recolhe no iPad antigo (iOS 12) se houver muitos itens
  useEffect(() => {
    if (autoCollapsedRef.current || items.length === 0) return;
    const isLegacy =
      typeof document !== 'undefined' &&
      document.documentElement.getAttribute('data-legacy-safari') === '1';
    if (isLegacy && items.length > 5) {
      autoCollapsedRef.current = true;
      const next: Record<string, boolean> = {};
      items.forEach((it) => {
        next[it.id] = true;
      });
      setCollapsedIds(next);
    }
  }, [items]);

  useEffect(() => {
    setVisibleCount(25);
  }, [searchQuery, tribunalFilter, tipoFilter, materiaFilter, statusFilter, readFilter]);

  function persist(next: Enunciado[]) {
    setItems(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      notify('Armazenamento local cheio. Exporte um backup em Configurações.', 'error');
    }
    if (profile?.user_id && profile?.id) {
      pushJurisprudenciaToCloud(profile.user_id, profile.id);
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

  // Filtragem
  const filteredItems = useMemo(() => {
    const q = searchQuery
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    return items.filter((it) => {
      if (tribunalFilter !== 'ALL' && it.tribunal !== tribunalFilter) return false;
      if (tipoFilter !== 'ALL' && it.tipo !== tipoFilter) return false;
      if (materiaFilter !== 'ALL' && it.materia !== materiaFilter) return false;
      if (statusFilter === 'study' && it.status === 'cancelada') return false;
      if (statusFilter !== 'study' && statusFilter !== 'ALL' && it.status !== statusFilter) return false;

      if (readFilter === 'favorites' && !it.favorito) return false;
      if (readFilter === 'unread' && it.lido) return false;
      if (readFilter === 'highlighted') {
        const hasHl = Object.values(it.grifos || {}).some((v) => v && v !== 'none');
        if (!hasHl) return false;
      }

      if (q) {
        const subName = subjectMap.get(it.materia)?.name || '';
        const hay = `${it.tribunal} ${it.tipo} ${it.numero} ${it.texto} ${it.artigos_relacionados.join(' ')} ${it.note || ''} ${subName}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        const tokens = q.split(/\s+/).filter(Boolean);
        if (!tokens.every((tk) => hay.includes(tk))) return false;
      }
      return true;
    });
  }, [items, tribunalFilter, tipoFilter, materiaFilter, statusFilter, readFilter, searchQuery, subjectMap]);

  // Ações do formulário individual
  function openNewForm() {
    setEditingId(null);
    setFormTribunal(tribunalFilter !== 'ALL' ? tribunalFilter : 'TST');
    setFormTipo(tipoFilter !== 'ALL' ? tipoFilter : 'Súmula');
    setFormNumero('');
    setFormMateria(materiaFilter !== 'ALL' ? materiaFilter : '');
    setFormStatus('vigente');
    setFormDataStatus('');
    setFormPrioridade('normal');
    setFormArtigos('');
    setFormTexto('');
    setFormNote('');
    setFormFonte('');
    setShowForm(true);
  }

  function openEditForm(it: Enunciado) {
    setEditingId(it.id);
    setFormTribunal(it.tribunal);
    setFormTipo(it.tipo);
    setFormNumero(it.numero);
    setFormMateria(it.materia || '');
    setFormStatus(it.status);
    setFormDataStatus(it.data_status || '');
    setFormPrioridade(it.prioridade || 'normal');
    setFormArtigos((it.artigos_relacionados || []).join(', '));
    setFormTexto(it.texto);
    setFormNote(it.note || '');
    setFormFonte(it.fonte || '');
    setShowForm(true);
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

    if (editingId) {
      persist(
        items.map((it) =>
          it.id === editingId
            ? {
                ...it,
                tribunal: formTribunal,
                tipo: formTipo,
                numero: formNumero.trim(),
                texto: formTexto.trim(),
                materia: formMateria,
                status: formStatus,
                data_status: formDataStatus.trim() || undefined,
                prioridade: formPrioridade,
                artigos_relacionados: artigosList,
                note: formNote.trim() || undefined,
                fonte: formFonte.trim() || it.fonte,
                updatedAt: now,
              }
            : it
        )
      );
      setShowForm(false);
      notify('Enunciado atualizado!', 'success');
      return;
    }

    // Deduplicação por tribunal + tipo + número
    const key = buildEnunciadoKey(formTribunal, formTipo, formNumero);
    const existing = existingKeyMap.get(key);
    if (existing) {
      persist(
        items.map((it) =>
          it.id === existing.id
            ? {
                ...it,
                texto: formTexto.trim(),
                materia: formMateria || it.materia,
                status: formStatus,
                data_status: formDataStatus.trim() || it.data_status,
                prioridade: formPrioridade,
                artigos_relacionados: artigosList.length > 0 ? artigosList : it.artigos_relacionados,
                note: formNote.trim() || it.note,
                fonte: formFonte.trim() || it.fonte,
                data_importacao: now,
                updatedAt: now,
              }
            : it
        )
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
      texto: formTexto.trim(),
      materia: formMateria,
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
    persist([created, ...items]);
    setShowForm(false);
    notify(`${formatEnunciadoTitle(created)} salvo!`, 'success');
  }

  // Importação em lote + arquivo (PDF/HTML/DOCX/TXT)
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
      notify(`${parsed.length} enunciado(s) detectado(s) no arquivo. Revise a prévia antes de salvar!`, 'success');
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
    const sourceLabel = batchFonte.trim() || 'Importação em lote';

    for (const draft of batchPreview) {
      if (!draft.texto.trim()) continue;
      const key = buildEnunciadoKey(draft.tribunal, draft.tipo, draft.numero);
      const existing = byKey.get(key);
      if (existing) {
        byKey.set(key, {
          ...existing,
          texto: draft.texto.trim(),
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
        });
        updatedCount++;
      } else {
        const created: Enunciado = {
          id: `jur_${Date.now()}_${createdCount}_${Math.random().toString(36).slice(2, 6)}`,
          tribunal: draft.tribunal,
          tipo: draft.tipo,
          numero: draft.numero.trim(),
          texto: draft.texto.trim(),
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
        createdCount++;
      }
    }

    persist(Array.from(byKey.values()));
    setShowBatchModal(false);
    setBatchRawText('');
    setBatchPreview([]);
    setBatchFonte('');
    notify(
      `Importação concluída: ${createdCount} novo(s) e ${updatedCount} atualizado(s) sem duplicatas!`,
      'success'
    );
  }

  // Ações nos cartões
  function handleToggleFavorite(id: string) {
    const now = new Date().toISOString();
    persist(items.map((it) => (it.id === id ? { ...it, favorito: !it.favorito, updatedAt: now } : it)));
  }

  function handleToggleRead(id: string) {
    const now = new Date().toISOString();
    persist(
      items.map((it) =>
        it.id === id
          ? {
              ...it,
              lido: !it.lido,
              releituras: !it.lido && it.releituras === 0 ? 1 : it.releituras,
              updatedAt: now,
            }
          : it
      )
    );
  }

  function handleBumpReleitura(id: string) {
    const now = new Date().toISOString();
    persist(
      items.map((it) =>
        it.id === id
          ? { ...it, lido: true, releituras: (it.releituras || 0) + 1, updatedAt: now }
          : it
      )
    );
  }

  function handleToggleHighlight(id: string, blockId: string) {
    const now = new Date().toISOString();
    persist(
      items.map((it) => {
        if (it.id !== id) return it;
        const curr = it.grifos?.[blockId] || 'none';
        const nextMap = { ...(it.grifos || {}), [blockId]: nextTone(curr) };
        if (nextMap[blockId] === 'none') delete nextMap[blockId];
        return { ...it, grifos: nextMap, updatedAt: now };
      })
    );
  }

  function handleDelete(id: string) {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    if (!window.confirm(`Excluir ${formatEnunciadoTitle(target)}?`)) return;
    trackDeletedIds('jurisprudencia', profileId, [id]);
    persist(items.filter((i) => i.id !== id));
    notify('Enunciado excluído.', 'info');
  }

  // IA com validação estrita de literalidade + geração de flashcards para o ciclo de revisões
  async function handleAiEnrich(it: Enunciado, mode: 'enrich' | 'flashcards') {
    setAiBusyId(it.id);
    setAiBusyKind(mode);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'enrich_jurisprudencia',
          tribunal: it.tribunal,
          tipo: it.tipo,
          numero: it.numero,
          texto: it.texto,
          subjectNames: subjects.map((s) => s.name),
          mode: mode === 'flashcards' ? 'flashcards' : 'full',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error || 'Erro ao consultar IA.');
      }

      const data = json.data as {
        suggestedSubjectName?: string;
        relatedArticles?: string[];
        formattedText?: string;
        flashcards?: { front: string; back: string }[];
      };

      const now = new Date().toISOString();
      let literalWarning = false;
      let nextTexto = it.texto;

      if (mode === 'enrich' && data.formattedText) {
        if (validateLiteralPreservation(it.texto, data.formattedText)) {
          nextTexto = data.formattedText.trim();
        } else {
          literalWarning = true;
        }
      }

      const suggestedSub = data.suggestedSubjectName
        ? subjects.find(
            (s) => s.name.trim().toLowerCase() === data.suggestedSubjectName!.trim().toLowerCase()
          )
        : undefined;

      const mergedRelated = Array.from(
        new Set([
          ...(it.artigos_relacionados || []),
          ...(Array.isArray(data.relatedArticles) ? data.relatedArticles.filter(Boolean) : []),
        ])
      );

      if (mode === 'enrich') {
        persist(
          items.map((x) =>
            x.id === it.id
              ? {
                  ...x,
                  texto: nextTexto,
                  materia: x.materia || suggestedSub?.id || x.materia,
                  artigos_relacionados: mergedRelated,
                  updatedAt: now,
                }
              : x
          )
        );
      }

      const fcList = Array.isArray(data.flashcards)
        ? data.flashcards.filter((f) => f?.front?.trim() && f?.back?.trim())
        : [];
      if (fcList.length > 0 && (mode === 'flashcards' || mode === 'enrich')) {
        const targetSubId = it.materia || suggestedSub?.id || subjects[0]?.id;
        if (targetSubId) {
          await addFlashcards(
            fcList.map((f) => ({
              subject_id: targetSubId,
              topic_id: null,
              front: f.front.trim(),
              back: f.back.trim(),
            }))
          );
        }
      }

      if (literalWarning) {
        notify(
          `Atenção: a IA alterou palavras na formatação, então o texto original foi mantido 100% intacto! ${
            fcList.length > 0 ? `(${fcList.length} flashcard(s) salvo(s) nas revisões)` : ''
          }`,
          'info'
        );
      } else if (mode === 'flashcards') {
        notify(
          `${fcList.length} flashcard(s) de ${formatEnunciadoTitle(it)} adicionado(s) ao ciclo de revisões!`,
          'success'
        );
      } else {
        notify(
          `Enunciado analisado com literalidade 100% preservada${
            fcList.length > 0 ? ` + ${fcList.length} flashcard(s) criado(s)` : ''
          }!`,
          'success'
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erro ao processar com IA.', 'error');
    } finally {
      setAiBusyId(null);
      setAiBusyKind(null);
    }
  }

  const allCollapsed =
    filteredItems.length > 0 && filteredItems.every((a) => Boolean(collapsedIds[a.id]));

  function toggleCollapseAll() {
    if (allCollapsed) {
      setCollapsedIds({});
    } else {
      const next: Record<string, boolean> = {};
      filteredItems.forEach((a) => {
        next[a.id] = true;
      });
      setCollapsedIds(next);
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
            Súmulas, OJs e Teses com texto 100% literal para estudo focado em banca FCC/TRT.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setBatchPreview([]);
              setShowBatchModal(true);
            }}
            className="px-4 py-2.5 rounded-2xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold inline-flex items-center gap-1.5 transition"
          >
            <Upload className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            Importar Lote / Arquivo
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

      {/* Contadores no topo (mesmo estilo da Lei Seca) */}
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
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme">
            Canceladas
          </p>
          <p className="text-xl font-extrabold text-muted-theme mt-0.5">{stats.canceladas}</p>
        </div>
      </div>

      {/* Barra de filtros + chips */}
      <div className="card-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="flex flex-1 gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-theme absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setWebThemeInput(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim() && filteredItems.length === 0) {
                    e.preventDefault();
                    void handleSearchJurisWeb(searchQuery);
                  }
                }}
                placeholder="Filtrar ou pesquisar tema (ex: férias, horas extras, 331)..."
                className="w-full rounded-xl subtle-surface border border-theme pl-9 pr-3 py-2 text-xs"
              />
            </div>
            <button
              type="button"
              disabled={searchingWeb}
              onClick={() => void handleSearchJurisWeb(searchQuery || webThemeInput)}
              title="Pesquisar na internet Súmulas e OJs sobre este tema e abrir na prévia para salvar"
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 transition"
            >
              {searchingWeb ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Globe className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {searchingWeb ? 'Buscando...' : 'Buscar na Internet'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={tipoFilter}
              onChange={(e) => setTipoFilter(e.target.value as EnunciadoTipo | 'ALL')}
              className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
            >
              <option value="ALL">Todos os tipos</option>
              {ENUNCIADO_TIPOS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              value={materiaFilter}
              onChange={(e) => setMateriaFilter(e.target.value)}
              className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold max-w-[210px]"
            >
              <option value="ALL">Todas as matérias</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
            >
              <option value="study">Modo Estudo (sem canceladas)</option>
              <option value="ALL">Todos os status</option>
              <option value="vigente">Só Vigentes</option>
              <option value="alterada">Alteradas</option>
              <option value="cancelada">Canceladas</option>
            </select>
          </div>
        </div>

        {/* Chips de Tribunal + Chips de Leitura */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', ...TRIBUNAIS] as const).map((tr) => (
              <button
                key={tr}
                type="button"
                onClick={() => setTribunalFilter(tr)}
                className={`px-3 py-1 rounded-full text-xs font-bold border transition ${
                  tribunalFilter === tr
                    ? 'bg-teal-600 border-teal-600 text-white'
                    : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
                }`}
              >
                {tr === 'ALL' ? 'Todos os Tribunais' : tr}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'favorites', label: `★ Favoritos (${stats.favoritos})` },
                { id: 'unread', label: 'Não lidos' },
                { id: 'highlighted', label: 'Com grifo' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReadFilter(f.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  readFilter === f.id
                    ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900'
                    : 'text-muted-theme hover:opacity-80'
                }`}
              >
                {f.label}
              </button>
            ))}
            {filteredItems.length > 0 && (
              <button
                type="button"
                onClick={toggleCollapseAll}
                className="ml-1 px-2.5 py-1 rounded-lg subtle-surface text-[11px] font-semibold text-muted-theme hover:text-[var(--text-main)]"
              >
                {allCollapsed ? 'Expandir todos' : 'Recolher todos'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lista de Enunciados */}
      {filteredItems.length === 0 ? (
        <div className="card-surface rounded-3xl p-10 text-center space-y-3">
          <Gavel className="w-10 h-10 text-muted-theme mx-auto opacity-50" />
          <p className="font-bold text-sm">
            {items.length === 0
              ? 'Nenhum enunciado cadastrado ainda'
              : 'Nenhum enunciado encontrado com esses filtros'}
          </p>
          <p className="text-xs text-muted-theme max-w-md mx-auto">
            {items.length === 0
              ? 'Use "Importar Lote / Arquivo" para colar 50+ súmulas/OJs do TST, STF ou STJ de uma vez (ou enviar um PDF/DOCX/HTML), revisar a prévia e salvar sem duplicatas.'
              : 'Tente limpar a busca ou trocar o filtro de tribunal/status.'}
          </p>
          {items.length === 0 && (
            <button
              type="button"
              onClick={() => {
                setBatchPreview([]);
                setShowBatchModal(true);
              }}
              className="px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Upload className="w-4 h-4" />
              Importar primeiras Súmulas / OJs
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.slice(0, visibleCount).map((it) => {
            const isCanceled = it.status === 'cancelada';
            const isAltered = it.status === 'alterada';
            const isCollapsed = Boolean(collapsedIds[it.id]);
            const sub = it.materia ? subjectMap.get(it.materia) : undefined;
            const blocks = !isCollapsed ? parseEnunciadoBlocks(it.texto) : [];
            const isAiLoading = aiBusyId === it.id;

            return (
              <div
                key={it.id}
                className={`card-surface rounded-2xl border transition ${
                  isCanceled
                    ? 'opacity-65 grayscale-[40%] border-slate-400/40 bg-slate-500/5'
                    : it.prioridade === 'alta'
                    ? 'border-amber-500/45'
                    : it.lido
                    ? 'border-emerald-500/35'
                    : 'border-theme'
                }`}
              >
                {/* Cabeçalho do Cartão */}
                <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1 flex-wrap">
                    <button
                      type="button"
                      disabled={isCanceled}
                      onClick={() => handleToggleRead(it.id)}
                      title={
                        isCanceled
                          ? 'Cancelada — fora do modo de estudo'
                          : it.lido
                          ? 'Marcar como não lido'
                          : 'Marcar como lido'
                      }
                      className={`p-1.5 rounded-xl transition shrink-0 ${
                        isCanceled
                          ? 'subtle-surface text-muted-theme cursor-not-allowed'
                          : it.lido
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'subtle-surface text-muted-theme hover:text-teal-500'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedIds((prev) => ({ ...prev, [it.id]: !prev[it.id] }))
                      }
                      className="text-left min-w-0 flex items-center gap-2 flex-wrap"
                    >
                      <span className={`font-extrabold text-sm ${isCanceled ? 'line-through text-muted-theme' : ''}`}>
                        {formatEnunciadoTitle(it)}
                      </span>

                      {isCanceled ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-slate-500/20 text-slate-600 dark:text-slate-300 border border-slate-500/30">
                          <AlertTriangle className="w-3 h-3" />
                          CANCELADA — não estudar
                        </span>
                      ) : isAltered ? (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          Alterada{it.data_status ? ` (${it.data_status})` : ''}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                          Vigente
                        </span>
                      )}

                      {it.prioridade === 'alta' && !isCanceled && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
                          🔥 Alta prioridade
                        </span>
                      )}

                      {sub && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full subtle-surface text-muted-theme">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: sub.color || '#0d9488' }}
                          />
                          {sub.name}
                        </span>
                      )}
                    </button>
                  </div>

                  {/* Ações do Cartão */}
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {!isCanceled && (
                      <button
                        type="button"
                        onClick={() => handleBumpReleitura(it.id)}
                        title="Registrar mais uma releitura"
                        className="px-2.5 py-1.5 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3 text-teal-600 dark:text-teal-400" />
                        Relido ({it.releituras || 0}x)
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(it.id)}
                      title={it.favorito ? 'Remover dos favoritos' : 'Favoritar'}
                      className={`p-1.5 rounded-xl subtle-surface border border-theme transition ${
                        it.favorito ? 'text-amber-400 border-amber-400/40' : 'text-muted-theme hover:text-amber-400'
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${it.favorito ? 'fill-amber-400' : ''}`} />
                    </button>

                    {!isCanceled && (
                      <>
                        <button
                          type="button"
                          disabled={isAiLoading}
                          onClick={() => void handleAiEnrich(it, 'flashcards')}
                          title="Gerar flashcards FCC deste enunciado para o ciclo de revisões"
                          className="px-2.5 py-1.5 rounded-xl bg-teal-600/12 hover:bg-teal-600/20 text-teal-700 dark:text-teal-300 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {isAiLoading && aiBusyKind === 'flashcards' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Layers className="w-3 h-3" />
                          )}
                          Flashcard
                        </button>

                        <button
                          type="button"
                          disabled={isAiLoading}
                          onClick={() => void handleAiEnrich(it, 'enrich')}
                          title={`Organizar visual + sugerir matéria/artigos + flashcard com ${aiName} (validação estrita de literalidade)`}
                          className="px-2.5 py-1.5 rounded-xl bg-violet-500/12 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                        >
                          {isAiLoading && aiBusyKind === 'enrich' ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Sparkles className="w-3 h-3" />
                          )}
                          IA
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditForm(it)}
                      title="Editar enunciado"
                      className="p-1.5 rounded-xl subtle-surface border border-theme text-muted-theme hover:text-teal-500"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(it.id)}
                      title="Excluir enunciado"
                      className="p-1.5 rounded-xl subtle-surface border border-theme text-muted-theme hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedIds((prev) => ({ ...prev, [it.id]: !prev[it.id] }))
                      }
                      title={isCollapsed ? 'Expandir' : 'Recolher'}
                      className="p-1.5 rounded-xl subtle-surface border border-theme text-muted-theme"
                    >
                      {isCollapsed ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronUp className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Corpo do Enunciado */}
                {!isCollapsed && (
                  <div className="px-4 pb-4 pt-3 border-t border-theme space-y-3">
                    <div className="space-y-1.5">
                      {blocks.map((b) => {
                        const tone: HighlightTone = it.grifos?.[b.id] || 'none';
                        const st = HIGHLIGHT_STYLES[tone];
                        return (
                          <div
                            key={b.id}
                            className={`group rounded-xl px-3.5 py-2.5 border flex items-start justify-between gap-2 transition ${
                              b.isItem ? 'ml-2 sm:ml-4' : ''
                            } ${
                              tone !== 'none'
                                ? `${st.bg} ${st.border} border-theme`
                                : 'subtle-surface border-theme/70'
                            }`}
                          >
                            <p className="text-[13.5px] leading-relaxed min-w-0 flex-1">
                              {b.marker && (
                                <span className="inline-flex items-center px-1.5 py-0.5 mr-2 rounded-md bg-teal-600/15 text-teal-700 dark:text-teal-300 text-xs font-extrabold">
                                  {b.marker}
                                </span>
                              )}
                              <DictionaryText text={b.body} />
                            </p>
                            <button
                              type="button"
                              onClick={() => handleToggleHighlight(it.id, b.id)}
                              title={`Grifar (${st.label}) — clique para alternar amarelo / vermelho / verde`}
                              className={`p-1 rounded-lg shrink-0 transition ${
                                tone !== 'none'
                                  ? 'opacity-100 text-amber-500'
                                  : 'opacity-35 group-hover:opacity-100 text-muted-theme'
                              }`}
                            >
                              <Highlighter className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* Artigos Relacionados na Lei Seca */}
                    {it.artigos_relacionados && it.artigos_relacionados.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] font-bold text-muted-theme inline-flex items-center gap-1 mr-1">
                          <Scale className="w-3.5 h-3.5 text-teal-500" />
                          Lei Seca:
                        </span>
                        {it.artigos_relacionados.map((refStr, idx) => (
                          <Link
                            key={idx}
                            href={`/p/${profileId}/lei-seca?q=${encodeURIComponent(refStr)}`}
                            title={`Abrir ${refStr} na Lei Seca`}
                            className="px-2.5 py-1 rounded-full bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 text-[11px] font-bold transition"
                          >
                            {refStr}
                          </Link>
                        ))}
                      </div>
                    )}

                    {/* Nota pessoal */}
                    {it.note && (
                      <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 text-xs">
                        <strong className="text-amber-700 dark:text-amber-300">Observação / Pegadinha FCC:</strong>{' '}
                        <span className="whitespace-pre-wrap">
                          <DictionaryText text={it.note} />
                        </span>
                      </div>
                    )}

                    {/* Rodapé: Fonte e Data de importação */}
                    {(it.fonte || it.data_importacao) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-theme pt-1">
                        <span>Fonte: {it.fonte || 'Manual'}</span>
                        {it.data_importacao && (
                          <span>
                            Importado em {new Date(it.data_importacao).toLocaleDateString('pt-BR')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {filteredItems.length > visibleCount && (
            <div className="pt-2 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCount((v) => v + 25)}
                className="px-5 py-2.5 rounded-2xl card-surface border border-theme hover:border-teal-500/50 text-xs font-bold"
              >
                Mostrar mais ({Math.min(25, filteredItems.length - visibleCount)} de {filteredItems.length - visibleCount} restantes)
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(filteredItems.length)}
                className="px-4 py-2.5 rounded-2xl subtle-surface text-xs font-semibold text-muted-theme"
              >
                Mostrar todos ({filteredItems.length})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Modal: Novo / Editar Enunciado Individual */}
      {showForm && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowForm(false)}
        >
          <form
            onSubmit={handleSaveSingle}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto card-surface rounded-3xl p-6 shadow-2xl space-y-4 animate-fade-in-up"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Gavel className="w-5 h-5 text-teal-600" />
                {editingId ? 'Editar Enunciado' : 'Novo Enunciado de Jurisprudência'}
              </h2>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="p-2 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Tribunal *</label>
                <select
                  value={formTribunal}
                  onChange={(e) => setFormTribunal(e.target.value as Tribunal)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  {TRIBUNAIS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Tipo *</label>
                <select
                  value={formTipo}
                  onChange={(e) => setFormTipo(e.target.value as EnunciadoTipo)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  {ENUNCIADO_TIPOS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Número *</label>
                <input
                  required
                  value={formNumero}
                  onChange={(e) => setFormNumero(e.target.value)}
                  placeholder="Ex: 85, 331, 394"
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Matéria</label>
                <select
                  value={formMateria}
                  onChange={(e) => setFormMateria(e.target.value)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                >
                  <option value="">Sem matéria específica</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Status</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value as EnunciadoStatus)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  <option value="vigente">Vigente</option>
                  <option value="alterada">Alterada</option>
                  <option value="cancelada">Cancelada (não estudar)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Prioridade</label>
                <select
                  value={formPrioridade}
                  onChange={(e) => setFormPrioridade(e.target.value as EnunciadoPrioridade)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  <option value="normal">Normal</option>
                  <option value="alta">🔥 Alta</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-muted-theme mb-1">
                Texto Literal do Enunciado * (nunca alterado pela IA)
              </label>
              <textarea
                rows={6}
                required
                value={formTexto}
                onChange={(e) => setFormTexto(e.target.value)}
                placeholder="Cole aqui o texto oficial exatamente como publicado pelo tribunal..."
                className="w-full rounded-2xl subtle-surface border border-theme p-3 text-xs leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">
                  Artigos Relacionados na Lei Seca (separados por vírgula)
                </label>
                <input
                  value={formArtigos}
                  onChange={(e) => setFormArtigos(e.target.value)}
                  placeholder="Ex: CLT art. 59, CF art. 7º"
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">
                  Fonte (URL ou nome do arquivo)
                </label>
                <input
                  value={formFonte}
                  onChange={(e) => setFormFonte(e.target.value)}
                  placeholder="Ex: Site oficial do TST / Livro Súmulas"
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-muted-theme mb-1">
                Observação / Pegadinha da banca (opcional)
              </label>
              <textarea
                rows={2}
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                placeholder="Anote palavras-chave que a FCC costuma trocar..."
                className="w-full rounded-xl subtle-surface border border-theme p-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
              >
                Salvar Enunciado
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Importação em Lote + PDF/HTML/DOCX com Prévia Editável */}
      {showBatchModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowBatchModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92vh] overflow-y-auto card-surface rounded-3xl p-6 shadow-2xl space-y-4 animate-fade-in-up"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base flex items-center gap-2">
                  <FileUp className="w-5 h-5 text-teal-600" />
                  Importar Jurisprudência em Lote ou Arquivo
                </h2>
                <p className="text-xs text-muted-theme mt-0.5">
                  Cole dezenas de Súmulas/OJs de uma vez ou importe PDF, HTML, DOCX ou TXT. Você revisa toda a prévia antes de salvar e duplicatas são atualizadas automaticamente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="p-2 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Padrões da importação */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold uppercase text-muted-theme mb-1">
                  Tribunal padrão
                </label>
                <select
                  value={batchDefaultTribunal}
                  onChange={(e) => setBatchDefaultTribunal(e.target.value as Tribunal)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  {TRIBUNAIS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-muted-theme mb-1">
                  Tipo padrão
                </label>
                <select
                  value={batchDefaultTipo}
                  onChange={(e) => setBatchDefaultTipo(e.target.value as EnunciadoTipo)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  {ENUNCIADO_TIPOS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-muted-theme mb-1">
                  Matéria padrão
                </label>
                <select
                  value={batchDefaultMateria}
                  onChange={(e) => setBatchDefaultMateria(e.target.value)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                >
                  <option value="">Sem matéria</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-muted-theme mb-1">
                  Fonte (arquivo ou URL)
                </label>
                <input
                  value={batchFonte}
                  onChange={(e) => setBatchFonte(e.target.value)}
                  placeholder="Ex: tst.jus.br/sumulas"
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                />
              </div>
            </div>

            {batchPreview.length === 0 ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-muted-theme">
                    Cole vários enunciados ou envie um arquivo (.pdf, .html, .docx, .txt):
                  </label>
                  <label className="px-3.5 py-2 rounded-xl bg-teal-600/12 hover:bg-teal-600/20 text-teal-700 dark:text-teal-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition">
                    {extractingFile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {extractingFile ? 'Extraindo arquivo...' : 'Carregar PDF / HTML / DOCX / TXT'}
                    <input
                      type="file"
                      accept=".pdf,.html,.htm,.docx,.txt"
                      className="hidden"
                      onChange={(ev) => {
                        const f = ev.target.files?.[0];
                        ev.target.value = '';
                        if (f) void handleBatchFileUpload(f);
                      }}
                    />
                  </label>
                </div>

                <textarea
                  rows={10}
                  value={batchRawText}
                  onChange={(e) => setBatchRawText(e.target.value)}
                  placeholder={`Exemplo:\nSúmula nº 85 do TST\nCOMPENSAÇÃO DE JORNADA...\n\nOJ nº 394 da SDI-1\nREPOUSO SEMANAL REMUNERADO...\n\nSúmula Vinculante 13\nA nomeação de cônjuge...`}
                  className="w-full rounded-2xl subtle-surface border border-theme p-3.5 text-xs leading-relaxed font-mono"
                />

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBatchModal(false)}
                    className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateBatchPreview}
                    className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Analisar e Ver Prévia
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-teal-500/10 border border-teal-500/25 rounded-2xl px-4 py-2.5 text-xs">
                  <span className="font-bold">
                    Prévia: {batchPreview.length} enunciado(s) detectado(s)
                    {batchPreview.some((d) => d.statusNeedsConfirm) && (
                      <span className="ml-2 text-amber-600 dark:text-amber-300">
                        · Atenção: revise os itens marcados como Cancelada/Alterada!
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBatchPreview([])}
                    className="font-bold text-teal-600 dark:text-teal-400 hover:underline"
                  >
                    Voltar ao texto bruto
                  </button>
                </div>

                <div className="max-h-[45vh] overflow-y-auto space-y-2.5 pr-1">
                  {batchPreview.map((draft, idx) => {
                    const exists = existingKeyMap.has(
                      buildEnunciadoKey(draft.tribunal, draft.tipo, draft.numero)
                    );
                    return (
                      <div
                        key={draft.tempId}
                        className={`rounded-2xl p-3.5 border space-y-2 ${
                          draft.status === 'cancelada'
                            ? 'border-rose-500/40 bg-rose-500/5'
                            : draft.statusNeedsConfirm
                            ? 'border-amber-500/40 bg-amber-500/5'
                            : 'subtle-surface border-theme'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={draft.tribunal}
                            onChange={(e) => {
                              const v = e.target.value as Tribunal;
                              setBatchPreview((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, tribunal: v } : d))
                              );
                            }}
                            className="rounded-lg bg-[var(--bg-card)] border border-theme px-2 py-1 text-[11px] font-bold"
                          >
                            {TRIBUNAIS.map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                          <select
                            value={draft.tipo}
                            onChange={(e) => {
                              const v = e.target.value as EnunciadoTipo;
                              setBatchPreview((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, tipo: v } : d))
                              );
                            }}
                            className="rounded-lg bg-[var(--bg-card)] border border-theme px-2 py-1 text-[11px] font-bold"
                          >
                            {ENUNCIADO_TIPOS.map((t) => (
                              <option key={t} value={t}>{t}</option>
                            ))}
                          </select>
                          <input
                            value={draft.numero}
                            onChange={(e) => {
                              const v = e.target.value;
                              setBatchPreview((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, numero: v } : d))
                              );
                            }}
                            className="w-20 rounded-lg bg-[var(--bg-card)] border border-theme px-2 py-1 text-[11px] font-bold"
                            placeholder="Nº"
                          />
                          <select
                            value={draft.materia}
                            onChange={(e) => {
                              const v = e.target.value;
                              setBatchPreview((prev) =>
                                prev.map((d, i) => (i === idx ? { ...d, materia: v } : d))
                              );
                            }}
                            className="rounded-lg bg-[var(--bg-card)] border border-theme px-2 py-1 text-[11px] max-w-[180px]"
                          >
                            <option value="">Sem matéria</option>
                            {subjects.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </select>
                          <select
                            value={draft.status}
                            onChange={(e) => {
                              const v = e.target.value as EnunciadoStatus;
                              setBatchPreview((prev) =>
                                prev.map((d, i) =>
                                  i === idx ? { ...d, status: v, statusNeedsConfirm: false } : d
                                )
                              );
                            }}
                            className="rounded-lg bg-[var(--bg-card)] border border-theme px-2 py-1 text-[11px] font-bold"
                          >
                            <option value="vigente">Vigente</option>
                            <option value="alterada">Alterada</option>
                            <option value="cancelada">Cancelada</option>
                          </select>

                          {exists ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                              Atualiza existente
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              Novo
                            </span>
                          )}

                          {draft.statusNeedsConfirm && (
                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-300 inline-flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              Confirmar status
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setBatchPreview((prev) => prev.filter((_, i) => i !== idx))
                            }
                            title="Remover da prévia"
                            className="ml-auto p-1 rounded-lg text-muted-theme hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <p className="text-xs leading-relaxed line-clamp-3 whitespace-pre-wrap text-muted-theme">
                          {draft.texto}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowBatchModal(false)}
                    className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmBatchImport}
                    className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                  >
                    Salvar {batchPreview.length} Enunciado(s)
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
