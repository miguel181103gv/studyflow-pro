'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useProfile } from '@/components/ProfileProvider';
import { DictionaryText } from '@/components/DictionaryText';
import { RichHighlightText, extractFormattedClipboardText } from '@/components/RichHighlightText';
import { CLOUD_SYNC_EVENT } from '@/lib/cloudSync';
import { HIGHLIGHT_STYLES, parseLeiSecaBlocks, type HighlightTone } from '@/lib/leiSecaParser';
import {
  Highlighter,
  FileText,
  Scale,
  Search,
  Trash2,
  ArrowUpRight,
  StickyNote,
  BookOpen,
  Pencil,
  Check,
  X,
} from 'lucide-react';

interface FormattedNote {
  title: string;
  summary?: string;
  sections: { heading: string; points: string[]; callout?: string }[];
}

interface TopicNoteItem {
  id: string;
  title?: string;
  rawText: string;
  formatted: FormattedNote | null;
  images?: string[];
}

interface TopicNoteRecord {
  rawText?: string;
  formatted?: FormattedNote | null;
  items?: TopicNoteItem[];
}

interface LeiSecaArticleLite {
  id: string;
  subjectId: string;
  lawName: string;
  title: string;
  rawText: string;
  note?: string;
  highlights?: Record<string, HighlightTone>;
}

const HIGHLIGHT_PRIORITIES = [
  {
    key: 'baixa',
    label: 'Baixa',
    icon: '●',
    bg: '#dcfce7',
    border: '#4ADE80',
    cardClass: 'bg-emerald-500/[0.06]',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 border border-emerald-500/25',
  },
  {
    key: 'media',
    label: 'Média',
    icon: '▲',
    bg: '#fef3c7',
    border: '#FBBF24',
    cardClass: 'bg-amber-500/[0.06]',
    badgeClass: 'bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/25',
  },
  {
    key: 'alta',
    label: 'Alta',
    icon: '🔥',
    bg: '#fee2e2',
    border: '#F87171',
    cardClass: 'bg-rose-500/[0.06]',
    badgeClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border border-rose-500/30',
  },
] as const;

const HIGHLIGHT_INFO_STYLE = {
  key: 'info',
  label: 'Informativa',
  icon: 'ℹ',
  bg: '#dbeafe',
  border: '#60A5FA',
  cardClass: 'bg-blue-500/[0.06]',
  badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-200 border border-blue-500/25',
};

const EDITABLE_HIGHLIGHT_OPTIONS = [...HIGHLIGHT_PRIORITIES, HIGHLIGHT_INFO_STYLE];

function getHighlightStyle(color: string) {
  const c = (color || '').toLowerCase().trim();
  if (c === '#dcfce7' || c === '#bbf7d0' || c === 'green' || c.includes('emerald') || c === '#00ff00') {
    return HIGHLIGHT_PRIORITIES[0];
  }
  if (c === '#fef3c7' || c === '#fef08a' || c === 'yellow' || c === 'amber' || c === '#ffff00') {
    return HIGHLIGHT_PRIORITIES[1];
  }
  if (c === '#fee2e2' || c === '#fbcfe8' || c === 'pink' || c === 'red' || c === 'rose') {
    return HIGHLIGHT_PRIORITIES[2];
  }
  if (c === 'blue' || c === '#dbeafe' || c === '#0000ff' || c.includes('blue')) {
    return HIGHLIGHT_INFO_STYLE;
  }
  return HIGHLIGHT_PRIORITIES[1];
}

function getTopicNoteItems(rec?: TopicNoteRecord): TopicNoteItem[] {
  if (rec?.items && Array.isArray(rec.items) && rec.items.length > 0) {
    return rec.items.filter((it) => Boolean(it.rawText?.trim() || it.formatted || (it.images && it.images.length > 0)));
  }
  if (rec?.rawText?.trim() || rec?.formatted) {
    return [
      {
        id: 'note-0',
        title: rec.formatted?.title || 'Anotação',
        rawText: rec.rawText || '',
        formatted: rec.formatted || null,
      },
    ];
  }
  return [];
}

export default function GrifosEAnotacoesPage() {
  const { profile, subjects, topics, highlights, updateHighlight, deleteHighlight } = useProfile();

  const [editingHlId, setEditingHlId] = useState<string | null>(null);
  const [editHlText, setEditHlText] = useState('');
  const [editHlNote, setEditHlNote] = useState('');
  const [editHlColor, setEditHlColor] = useState('#fef3c7');
  const [editHlPage, setEditHlPage] = useState('1');
  const [savingHl, setSavingHl] = useState(false);

  function startEditHighlight(h: { id: string; text: string; note?: string; color: string; page_number?: number }) {
    setEditingHlId(h.id);
    setEditHlText(h.text || '');
    setEditHlNote(h.note || '');
    setEditHlColor(getHighlightStyle(h.color).bg);
    setEditHlPage(String(h.page_number || 1));
  }

  async function saveEditHighlight(id: string) {
    if (!editHlText.trim()) return;
    setSavingHl(true);
    try {
      await updateHighlight(id, {
        text: editHlText.trim(),
        note: editHlNote.trim(),
        color: editHlColor,
        page_number: Math.max(0, parseInt(editHlPage, 10) || 0),
      });
      setEditingHlId(null);
    } finally {
      setSavingHl(false);
    }
  }

  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [kindFilter, setKindFilter] = useState<'all' | 'highlights' | 'notes' | 'lei_seca'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'alta' | 'media' | 'baixa' | 'info'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [topicNotesMap, setTopicNotesMap] = useState<Record<string, TopicNoteRecord>>({});
  const [leiSecaArticles, setLeiSecaArticles] = useState<LeiSecaArticleLite[]>([]);

  const profileId = profile?.id || 'default';

  useEffect(() => {
    function loadLocal() {
      try {
        const rawNotes = localStorage.getItem(`sf_topic_notes_${profileId}`);
        if (rawNotes) {
          const parsed = JSON.parse(rawNotes);
          if (parsed && typeof parsed === 'object') setTopicNotesMap(parsed);
        } else {
          setTopicNotesMap({});
        }
      } catch {
        setTopicNotesMap({});
      }

      try {
        const rawLei = localStorage.getItem(`sf_lei_seca_${profileId}`);
        if (rawLei) {
          const parsed = JSON.parse(rawLei);
          if (Array.isArray(parsed)) setLeiSecaArticles(parsed);
        } else {
          setLeiSecaArticles([]);
        }
      } catch {
        setLeiSecaArticles([]);
      }
    }

    loadLocal();
    const onSync = () => loadLocal();
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [profileId]);

  const topicMap = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);
  const subjectMap = useMemo(() => new Map(subjects.map((s) => [s.id, s])), [subjects]);

  // Estruturar anotações de tópicos (somente de matérias ativas)
  const allTopicNotes = useMemo(() => {
    const out: {
      subjectId: string;
      topicId: string;
      topicTitle: string;
      item: TopicNoteItem;
    }[] = [];
    for (const [topicId, rec] of Object.entries(topicNotesMap)) {
      const tp = topicMap.get(topicId);
      if (!tp) continue;
      const items = getTopicNoteItems(rec);
      for (const item of items) {
        out.push({
          subjectId: tp.subject_id,
          topicId: tp.id,
          topicTitle: tp.title,
          item,
        });
      }
    }
    return out;
  }, [topicNotesMap, topicMap]);

  // Estruturar grifos e anotações reais da Lei Seca (ignorando nota automática de download)
  const allLeiSecaEntries = useMemo(() => {
    const out: {
      articleId: string;
      subjectId: string;
      lawName: string;
      title: string;
      note: string;
      articlePreview: string;
      highlightedBlocks: {
        id: string;
        parentArt: string;
        marker: string;
        body: string;
        tone: HighlightTone;
      }[];
    }[] = [];

    const isAutoDownloadNote = (s: string) =>
      /^baixado automaticamente da internet/i.test(s.trim());

    for (const art of leiSecaArticles) {
      if (art.subjectId && !subjectMap.has(art.subjectId)) continue;
      const hlMap = art.highlights || {};
      const activeHlKeys = Object.keys(hlMap).filter((k) => hlMap[k] && hlMap[k] !== 'none');
      const rawNote = (art.note || '').trim();
      const noteText = rawNote && !isAutoDownloadNote(rawNote) ? rawNote : '';
      if (activeHlKeys.length === 0 && !noteText) continue;

      const blocks = parseLeiSecaBlocks(art.rawText || '', art.lawName || 'LEI');
      let currentArtMarker = '';
      const highlightedBlocks: {
        id: string;
        parentArt: string;
        marker: string;
        body: string;
        tone: HighlightTone;
      }[] = [];

      for (const b of blocks) {
        if (b.kind === 'artigo') currentArtMarker = b.marker;
        if (hlMap[b.id] && hlMap[b.id] !== 'none') {
          highlightedBlocks.push({
            id: b.id,
            parentArt: b.kind === 'artigo' ? '' : currentArtMarker,
            marker: b.marker,
            body: b.body,
            tone: hlMap[b.id],
          });
        }
      }

      if (highlightedBlocks.length === 0 && !noteText) continue;
      out.push({
        articleId: art.id,
        subjectId: art.subjectId || '',
        lawName: art.lawName || 'Lei Seca',
        title: art.title || '',
        note: noteText,
        articlePreview: (art.rawText || '').trim(),
        highlightedBlocks,
      });
    }
    return out;
  }, [leiSecaArticles, subjectMap]);

  // Contagem por matéria para os chips de filtro
  const countBySubject = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const h of highlights) {
      const tp = topicMap.get(h.topic_id);
      if (!tp) continue;
      counts[tp.subject_id] = (counts[tp.subject_id] || 0) + 1;
    }
    for (const n of allTopicNotes) {
      counts[n.subjectId] = (counts[n.subjectId] || 0) + 1;
    }
    for (const l of allLeiSecaEntries) {
      if (l.subjectId) {
        counts[l.subjectId] =
          (counts[l.subjectId] || 0) + l.highlightedBlocks.length + (l.note ? 1 : 0);
      }
    }
    return counts;
  }, [highlights, topicMap, allTopicNotes, allLeiSecaEntries]);

  const q = searchQuery.trim().toLowerCase();

  // Grifos filtrados
  const filteredHighlights = useMemo(() => {
    if (kindFilter === 'notes' || kindFilter === 'lei_seca') return [];
    return highlights.filter((h) => {
      const tp = topicMap.get(h.topic_id);
      if (!tp) return false;
      if (selectedSubjectId && tp.subject_id !== selectedSubjectId) return false;
      const st = getHighlightStyle(h.color);
      if (priorityFilter !== 'all' && st.key !== priorityFilter) return false;
      if (q) {
        const sub = subjectMap.get(tp.subject_id);
        const hay = `${h.text} ${h.note || ''} ${tp.title} ${sub?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [highlights, topicMap, subjectMap, selectedSubjectId, kindFilter, priorityFilter, q]);

  // Anotações filtradas
  const filteredNotes = useMemo(() => {
    if (kindFilter === 'highlights' || kindFilter === 'lei_seca') return [];
    return allTopicNotes.filter((n) => {
      if (selectedSubjectId && n.subjectId !== selectedSubjectId) return false;
      if (q) {
        const sub = subjectMap.get(n.subjectId);
        const formattedText = n.item.formatted
          ? `${n.item.formatted.title} ${n.item.formatted.summary || ''} ${n.item.formatted.sections
              .map((s) => `${s.heading} ${s.points.join(' ')} ${s.callout || ''}`)
              .join(' ')}`
          : '';
        const hay = `${n.topicTitle} ${sub?.name || ''} ${n.item.title || ''} ${n.item.rawText} ${formattedText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allTopicNotes, subjectMap, selectedSubjectId, kindFilter, q]);

  // Lei Seca filtrada
  const filteredLeiSeca = useMemo(() => {
    if (kindFilter === 'highlights' || kindFilter === 'notes') return [];
    return allLeiSecaEntries.filter((l) => {
      if (selectedSubjectId && l.subjectId !== selectedSubjectId) return false;
      if (q) {
        const sub = l.subjectId ? subjectMap.get(l.subjectId) : undefined;
        const blocksText = l.highlightedBlocks.map((b) => `${b.marker} ${b.body}`).join(' ');
        const hay = `${l.lawName} ${l.title} ${l.note} ${blocksText} ${sub?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allLeiSecaEntries, subjectMap, selectedSubjectId, kindFilter, q]);

  // Agrupar Grifos + Anotações por Matéria -> Tópico
  const groupedBySubject = useMemo(() => {
    const map = new Map<
      string,
      {
        subjectId: string;
        topics: Map<
          string,
          {
            topicId: string;
            topicTitle: string;
            highlights: typeof filteredHighlights;
            notes: typeof filteredNotes;
          }
        >;
      }
    >();

    for (const h of filteredHighlights) {
      const tp = topicMap.get(h.topic_id);
      if (!tp) continue;
      if (!map.has(tp.subject_id)) {
        map.set(tp.subject_id, { subjectId: tp.subject_id, topics: new Map() });
      }
      const subEntry = map.get(tp.subject_id)!;
      if (!subEntry.topics.has(tp.id)) {
        subEntry.topics.set(tp.id, {
          topicId: tp.id,
          topicTitle: tp.title,
          highlights: [],
          notes: [],
        });
      }
      subEntry.topics.get(tp.id)!.highlights.push(h);
    }

    for (const n of filteredNotes) {
      if (!map.has(n.subjectId)) {
        map.set(n.subjectId, { subjectId: n.subjectId, topics: new Map() });
      }
      const subEntry = map.get(n.subjectId)!;
      if (!subEntry.topics.has(n.topicId)) {
        subEntry.topics.set(n.topicId, {
          topicId: n.topicId,
          topicTitle: n.topicTitle,
          highlights: [],
          notes: [],
        });
      }
      subEntry.topics.get(n.topicId)!.notes.push(n);
    }

    return Array.from(map.values());
  }, [filteredHighlights, filteredNotes, topicMap]);

  const totalVisible =
    filteredHighlights.length + filteredNotes.length + filteredLeiSeca.length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
          <Highlighter className="w-6 h-6 text-amber-500" />
          Grifos & Anotações
        </h1>
        <p className="text-sm text-muted-theme mt-0.5">
          Revise todos os seus grifos, resumos de tópicos e marcações da Lei Seca filtrados por matéria.
        </p>
      </div>

      {/* Chips de seleção rápida por Matéria */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedSubjectId('')}
          className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${
            selectedSubjectId === ''
              ? 'bg-teal-600 border-teal-600 text-white shadow-sm'
              : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
          }`}
        >
          Todas as matérias ({highlights.length + allTopicNotes.length + allLeiSecaEntries.length})
        </button>
        {subjects.map((sub) => {
          const cnt = countBySubject[sub.id] || 0;
          const active = selectedSubjectId === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              onClick={() => setSelectedSubjectId(active ? '' : sub.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition inline-flex items-center gap-2 ${
                active
                  ? 'bg-teal-600/15 border-teal-500 text-teal-600 dark:text-teal-300 font-bold'
                  : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: sub.color || '#0d9488' }}
              />
              <span className="truncate max-w-[200px]">{sub.name}</span>
              <span className="text-[10px] opacity-75">({cnt})</span>
            </button>
          );
        })}
      </div>

      {/* Barra de filtros (busca, tipo, prioridade) */}
      <div className="card-surface rounded-2xl p-3 flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted-theme absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar nos grifos, anotações, tópicos ou artigos..."
            className="w-full rounded-xl subtle-surface border border-theme pl-9 pr-3 py-2 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Tudo' },
              { id: 'highlights', label: `Grifos (${highlights.length})` },
              { id: 'notes', label: `Anotações (${allTopicNotes.length})` },
              { id: 'lei_seca', label: `Lei Seca (${allLeiSecaEntries.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKindFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                kindFilter === tab.id
                  ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900'
                  : 'subtle-surface text-muted-theme hover:text-[var(--text-main)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {(kindFilter === 'all' || kindFilter === 'highlights') && (
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}
            className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
          >
            <option value="all">Todas prioridades</option>
            <option value="alta">🔥 Alta</option>
            <option value="media">▲ Média</option>
            <option value="baixa">● Baixa</option>
            <option value="info">ℹ Informativa</option>
          </select>
        )}
      </div>

      {totalVisible === 0 ? (
        <div className="card-surface rounded-3xl p-10 text-center space-y-2">
          <Highlighter className="w-9 h-9 text-muted-theme mx-auto opacity-50" />
          <p className="font-bold text-sm">Nenhum grifo ou anotação encontrado</p>
          <p className="text-xs text-muted-theme max-w-md mx-auto">
            Adicione grifos ou anotações nos tópicos do Edital Verticalizado ou destaque artigos na Lei Seca para revisá-los aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Grifos e Anotações agrupados por Matéria -> Tópico */}
          {groupedBySubject.map((group) => {
            const sub = subjectMap.get(group.subjectId);
            const topicGroups = Array.from(group.topics.values());
            return (
              <div key={group.subjectId} className="card-surface rounded-3xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-theme pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: sub?.color || '#0d9488' }}
                    />
                    <h2 className="font-bold text-base truncate">{sub?.name || 'Matéria'}</h2>
                  </div>
                  <Link
                    href={`/p/${profileId}/estudos?subject=${encodeURIComponent(group.subjectId)}`}
                    className="text-xs font-bold text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-1 shrink-0"
                  >
                    Abrir no Edital
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="space-y-4">
                  {topicGroups.map((tg) => (
                    <div key={tg.topicId} className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <Link
                          href={`/p/${profileId}/estudos?subject=${encodeURIComponent(group.subjectId)}&topic=${encodeURIComponent(tg.topicId)}`}
                          className="font-bold text-xs uppercase tracking-wider text-teal-700 dark:text-teal-300 hover:underline inline-flex items-center gap-1"
                        >
                          {tg.topicTitle}
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                        <Link
                          href={`/p/${profileId}/questoes?subject=${encodeURIComponent(group.subjectId)}&topic=${encodeURIComponent(tg.topicId)}`}
                          className="text-[11px] font-semibold text-muted-theme hover:text-teal-500 inline-flex items-center gap-1"
                        >
                          <BookOpen className="w-3 h-3" />
                          Questões
                        </Link>
                      </div>

                      {/* Grifos do tópico */}
                      {tg.highlights.length > 0 && (
                        <div className="space-y-2">
                          {tg.highlights.map((h) => {
                            const st = getHighlightStyle(h.color);
                            const isEditing = editingHlId === h.id;
                            return (
                              <div
                                key={h.id}
                                className={`rounded-2xl p-3.5 border border-theme border-l-4 ${st.cardClass} space-y-2`}
                                style={{ borderLeftColor: st.border }}
                              >
                                {isEditing ? (
                                  <form
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      void saveEditHighlight(h.id);
                                    }}
                                    className="space-y-2.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {EDITABLE_HIGHLIGHT_OPTIONS.map((opt) => (
                                          <button
                                            key={opt.key}
                                            type="button"
                                            onClick={() => setEditHlColor(opt.bg)}
                                            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition inline-flex items-center gap-1 ${
                                              editHlColor === opt.bg
                                                ? `${opt.badgeClass} ring-2 ring-teal-500/60`
                                                : 'subtle-surface border-theme text-muted-theme'
                                            }`}
                                          >
                                            <span>{opt.icon}</span>
                                            <span>{opt.label}</span>
                                          </button>
                                        ))}
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-[10px] font-semibold text-muted-theme">Pág.</span>
                                        <input
                                          type="number"
                                          min={0}
                                          value={editHlPage}
                                          onChange={(e) => setEditHlPage(e.target.value)}
                                          className="w-16 rounded-lg subtle-surface border border-theme px-2 py-1 text-xs font-semibold"
                                        />
                                      </div>
                                    </div>
                                    <textarea
                                      rows={3}
                                      required
                                      value={editHlText}
                                      onChange={(e) => setEditHlText(e.target.value)}
                                      onPaste={(e) => {
                                        const formatted = extractFormattedClipboardText(e);
                                        if (formatted) {
                                          e.preventDefault();
                                          const el = e.currentTarget;
                                          const start = el.selectionStart ?? editHlText.length;
                                          const end = el.selectionEnd ?? editHlText.length;
                                          setEditHlText(editHlText.slice(0, start) + formatted + editHlText.slice(end));
                                        }
                                      }}
                                      placeholder="Texto do grifo (use **negrito** para destacar)..."
                                      className="w-full rounded-xl bg-[var(--bg-card)] border border-theme px-3 py-2 text-xs leading-relaxed resize-y"
                                    />
                                    <input
                                      type="text"
                                      value={editHlNote}
                                      onChange={(e) => setEditHlNote(e.target.value)}
                                      placeholder="Nota / comentário opcional..."
                                      className="w-full rounded-xl bg-[var(--bg-card)] border border-theme px-3 py-1.5 text-xs"
                                    />
                                    <div className="flex justify-end gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingHlId(null)}
                                        className="px-3 py-1.5 rounded-xl subtle-surface text-xs font-semibold inline-flex items-center gap-1"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        Cancelar
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={savingHl || !editHlText.trim()}
                                        className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        {savingHl ? 'Salvando...' : 'Salvar'}
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  <>
                                    <div className="flex items-center justify-between gap-2">
                                      <span
                                        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md ${st.badgeClass}`}
                                      >
                                        <span>{st.icon}</span>
                                        <span>{st.label}</span>
                                      </span>
                                      <div className="flex items-center gap-1">
                                        {h.page_number ? (
                                          <span className="text-[10px] font-semibold text-muted-theme mr-1">
                                            Pág. {h.page_number}
                                          </span>
                                        ) : null}
                                        <button
                                          type="button"
                                          onClick={() => startEditHighlight(h)}
                                          title="Editar grifo"
                                          className="p-1 rounded-lg text-muted-theme hover:text-teal-500 transition"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void deleteHighlight(h.id)}
                                          title="Apagar grifo"
                                          className="p-1 rounded-lg text-muted-theme hover:text-rose-500 transition"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                    <RichHighlightText text={h.text} className="text-xs sm:text-[13px]" />
                                    {h.note && h.note.trim() && (
                                      <p className="text-[11px] text-muted-theme pt-1 border-t border-theme/50 whitespace-pre-wrap">
                                        <strong className="text-[var(--text-main)]">Nota:</strong>{' '}
                                        <DictionaryText text={h.note} />
                                      </p>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Anotações / Resumos do tópico */}
                      {tg.notes.length > 0 && (
                        <div className="space-y-2">
                          {tg.notes.map((n, idx) => (
                            <div
                              key={`${tg.topicId}-${n.item.id}-${idx}`}
                              className="rounded-2xl p-4 subtle-surface border border-theme space-y-2.5"
                            >
                              <div className="flex items-center gap-2">
                                <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                <span className="text-xs font-bold">
                                  {n.item.formatted?.title || n.item.title || 'Anotação do tópico'}
                                </span>
                              </div>

                              {n.item.formatted ? (
                                <div className="space-y-2.5 text-xs leading-relaxed">
                                  {n.item.formatted.summary && (
                                    <p className="text-muted-theme">
                                      <DictionaryText text={n.item.formatted.summary} />
                                    </p>
                                  )}
                                  {n.item.formatted.sections.map((sec, sIdx) => (
                                    <div key={sIdx} className="space-y-1">
                                      <p className="font-bold text-[12px]">{sec.heading}</p>
                                      <ul className="list-disc pl-4 space-y-1">
                                        {sec.points.map((pt, pIdx) => (
                                          <li key={pIdx}>
                                            <DictionaryText text={pt} />
                                          </li>
                                        ))}
                                      </ul>
                                      {sec.callout && (
                                        <div className="mt-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px]">
                                          <DictionaryText text={sec.callout} />
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              ) : n.item.rawText?.trim() ? (
                                <p className="text-xs leading-relaxed whitespace-pre-wrap">
                                  <DictionaryText text={n.item.rawText} />
                                </p>
                              ) : null}
                              {n.item.images && n.item.images.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                                  {n.item.images.map((src, iIdx) => (
                                    <RichHighlightText
                                      key={iIdx}
                                      text={`![Imagem ${iIdx + 1}](${src})`}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {/* Grifos & Anotações da Lei Seca */}
          {filteredLeiSeca.length > 0 && (
            <div className="card-surface rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-theme pb-3">
                <h2 className="font-bold text-base flex items-center gap-2">
                  <Scale className="w-4 h-4 text-teal-500" />
                  Grifos & Notas da Lei Seca ({filteredLeiSeca.length})
                </h2>
                <Link
                  href={`/p/${profileId}/lei-seca`}
                  className="text-xs font-bold text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-1"
                >
                  Abrir Lei Seca
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="space-y-3">
                {filteredLeiSeca.map((entry) => {
                  const sub = entry.subjectId ? subjectMap.get(entry.subjectId) : undefined;
                  return (
                    <div
                      key={entry.articleId}
                      className="rounded-2xl p-4 subtle-surface border border-theme space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-600/15 text-teal-600 dark:text-teal-300">
                            {entry.lawName}
                          </span>
                          {sub && (
                            <span className="text-[11px] font-semibold text-muted-theme inline-flex items-center gap-1">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: sub.color || '#0d9488' }}
                              />
                              {sub.name}
                            </span>
                          )}
                          {entry.title && (
                            <span className="text-xs font-bold">{entry.title}</span>
                          )}
                        </div>
                      </div>

                      {entry.highlightedBlocks.length > 0 ? (
                        <div className="space-y-1.5">
                          {entry.highlightedBlocks.map((b) => {
                            const st = HIGHLIGHT_STYLES[b.tone] || HIGHLIGHT_STYLES.yellow;
                            return (
                              <div
                                key={b.id}
                                className={`rounded-xl px-3 py-2.5 border text-xs leading-relaxed ${st.bg} ${st.border}`}
                              >
                                {b.parentArt && (
                                  <span className="inline-flex items-center px-1.5 py-0.5 mr-1.5 rounded-md bg-teal-600/20 text-teal-700 dark:text-teal-300 text-[10px] font-extrabold">
                                    {b.parentArt}
                                  </span>
                                )}
                                {b.marker && (
                                  <span className="font-extrabold mr-1.5">{b.marker}</span>
                                )}
                                <DictionaryText text={b.body} />
                              </div>
                            );
                          })}
                        </div>
                      ) : entry.articlePreview ? (
                        <div className="rounded-xl px-3.5 py-2.5 border border-theme bg-[var(--bg-card)] text-xs leading-relaxed whitespace-pre-wrap">
                          <DictionaryText text={entry.articlePreview} />
                        </div>
                      ) : null}

                      {entry.note && (
                        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs flex items-start gap-2">
                          <StickyNote className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-300 mb-0.5">
                              Sua anotação
                            </p>
                            <p className="whitespace-pre-wrap leading-relaxed">
                              <DictionaryText text={entry.note} />
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
