'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useProfile } from '@/components/ProfileProvider';
import { DictionaryText } from '@/components/DictionaryText';
import { RichHighlightText, extractFormattedClipboardText } from '@/components/RichHighlightText';
import { CLOUD_SYNC_EVENT } from '@/lib/cloudSync';
import { HIGHLIGHT_STYLES, parseLeiSecaBlocks, type HighlightTone } from '@/lib/leiSecaParser';
import type { TopicHighlight } from '@/lib/types';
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
  ChevronRight,
  ChevronDown,
  FolderOpen,
  CornerDownRight,
  ChevronsUpDown,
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

interface TopicContentBucket {
  topicId: string;
  title: string;
  cleanTitle: string;
  isSubtopic: boolean;
  highlights: TopicHighlight[];
  notes: {
    subjectId: string;
    topicId: string;
    topicTitle: string;
    item: TopicNoteItem;
  }[];
}

interface TopicTreeNode extends TopicContentBucket {
  subtopics: TopicContentBucket[];
  totalHighlights: number;
  totalNotes: number;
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

function isSubtopicTitle(title: string): boolean {
  return title.trim().startsWith('↳');
}

function cleanSubtopicDisplay(title: string): string {
  return title.trim().replace(/^↳\s*/, '');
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

  const [kindFilter, setKindFilter] = useState<'all' | 'highlights' | 'notes' | 'lei_seca'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'alta' | 'media' | 'baixa' | 'info'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Estados de expansão hierárquica: Matéria -> Tópico -> Subtópico (e Lei Seca por matéria)
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [expandedTopics, setExpandedTopics] = useState<Record<string, boolean>>({});
  const [expandedSubtopics, setExpandedSubtopics] = useState<Record<string, boolean>>({});
  const [expandedLeiSeca, setExpandedLeiSeca] = useState<Record<string, boolean>>({});

  const [topicNotesMap, setTopicNotesMap] = useState<Record<string, TopicNoteRecord>>({});
  const [leiSecaArticles, setLeiSecaArticles] = useState<LeiSecaArticleLite[]>([]);

  const profileId = profile?.id || 'default';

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

  const q = searchQuery.trim().toLowerCase();

  // Grifos filtrados
  const filteredHighlights = useMemo(() => {
    if (kindFilter === 'notes' || kindFilter === 'lei_seca') return [];
    return highlights.filter((h) => {
      const tp = topicMap.get(h.topic_id);
      if (!tp) return false;
      const st = getHighlightStyle(h.color);
      if (priorityFilter !== 'all' && st.key !== priorityFilter) return false;
      if (q) {
        const sub = subjectMap.get(tp.subject_id);
        const hay = `${h.text} ${h.note || ''} ${tp.title} ${sub?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [highlights, topicMap, subjectMap, kindFilter, priorityFilter, q]);

  // Anotações filtradas
  const filteredNotes = useMemo(() => {
    if (kindFilter === 'highlights' || kindFilter === 'lei_seca') return [];
    return allTopicNotes.filter((n) => {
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
  }, [allTopicNotes, subjectMap, kindFilter, q]);

  // Lei Seca filtrada
  const filteredLeiSeca = useMemo(() => {
    if (kindFilter === 'highlights' || kindFilter === 'notes') return [];
    return allLeiSecaEntries.filter((l) => {
      if (q) {
        const sub = l.subjectId ? subjectMap.get(l.subjectId) : undefined;
        const blocksText = l.highlightedBlocks.map((b) => `${b.marker} ${b.body}`).join(' ');
        const hay = `${l.lawName} ${l.title} ${l.note} ${blocksText} ${sub?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allLeiSecaEntries, subjectMap, kindFilter, q]);

  // Árvore hierárquica: Matéria -> Tópicos -> Subtópicos (+ Lei Seca da matéria)
  const subjectTrees = useMemo(() => {
    const hlByTopic = new Map<string, TopicHighlight[]>();
    for (const h of filteredHighlights) {
      const list = hlByTopic.get(h.topic_id) || [];
      list.push(h);
      hlByTopic.set(h.topic_id, list);
    }

    const notesByTopic = new Map<string, typeof filteredNotes>();
    for (const n of filteredNotes) {
      const list = notesByTopic.get(n.topicId) || [];
      list.push(n);
      notesByTopic.set(n.topicId, list);
    }

    const leiBySubject = new Map<string, typeof filteredLeiSeca>();
    for (const l of filteredLeiSeca) {
      const key = l.subjectId || '__GENERAL_LEI__';
      const list = leiBySubject.get(key) || [];
      list.push(l);
      leiBySubject.set(key, list);
    }

    const result: {
      subjectId: string;
      subjectName: string;
      color: string;
      topicNodes: TopicTreeNode[];
      leiSeca: typeof filteredLeiSeca;
      totalHighlights: number;
      totalNotes: number;
      totalLeiSeca: number;
    }[] = [];

    for (const sub of subjects) {
      const subTopics = topics
        .filter((t) => t.subject_id === sub.id)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

      const rawNodes: TopicTreeNode[] = [];
      let currentParent: TopicTreeNode | null = null;

      for (const tp of subTopics) {
        const tHighlights = hlByTopic.get(tp.id) || [];
        const tNotes = notesByTopic.get(tp.id) || [];
        const isSub = isSubtopicTitle(tp.title);

        if (!isSub) {
          currentParent = {
            topicId: tp.id,
            title: tp.title,
            cleanTitle: tp.title,
            isSubtopic: false,
            highlights: tHighlights,
            notes: tNotes,
            subtopics: [],
            totalHighlights: tHighlights.length,
            totalNotes: tNotes.length,
          };
          rawNodes.push(currentParent);
        } else {
          const bucket: TopicContentBucket = {
            topicId: tp.id,
            title: tp.title,
            cleanTitle: cleanSubtopicDisplay(tp.title),
            isSubtopic: true,
            highlights: tHighlights,
            notes: tNotes,
          };
          if (currentParent) {
            if (tHighlights.length > 0 || tNotes.length > 0) {
              currentParent.subtopics.push(bucket);
              currentParent.totalHighlights += tHighlights.length;
              currentParent.totalNotes += tNotes.length;
            }
          } else if (tHighlights.length > 0 || tNotes.length > 0) {
            // Subtópico órfão: promove a nó raiz para nunca sumir
            rawNodes.push({
              ...bucket,
              subtopics: [],
              totalHighlights: tHighlights.length,
              totalNotes: tNotes.length,
            });
          }
        }
      }

      // Manter apenas tópicos que tenham conteúdo (direto ou em subtópicos)
      const topicNodes = rawNodes.filter(
        (n) => n.highlights.length > 0 || n.notes.length > 0 || n.subtopics.length > 0
      );
      const subLei = leiBySubject.get(sub.id) || [];

      if (topicNodes.length === 0 && subLei.length === 0) continue;

      const totalHighlights = topicNodes.reduce((acc, n) => acc + n.totalHighlights, 0);
      const totalNotes = topicNodes.reduce((acc, n) => acc + n.totalNotes, 0);
      const totalLeiSeca = subLei.reduce(
        (acc, l) => acc + l.highlightedBlocks.length + (l.note ? 1 : 0),
        0
      );

      result.push({
        subjectId: sub.id,
        subjectName: sub.name,
        color: sub.color || '#0d9488',
        topicNodes,
        leiSeca: subLei,
        totalHighlights,
        totalNotes,
        totalLeiSeca,
      });
    }

    // Lei Seca sem matéria vinculada
    const generalLei = leiBySubject.get('__GENERAL_LEI__') || [];
    if (generalLei.length > 0) {
      result.push({
        subjectId: '__GENERAL_LEI__',
        subjectName: 'Lei Seca (Geral)',
        color: '#0d9488',
        topicNodes: [],
        leiSeca: generalLei,
        totalHighlights: 0,
        totalNotes: 0,
        totalLeiSeca: generalLei.reduce(
          (acc, l) => acc + l.highlightedBlocks.length + (l.note ? 1 : 0),
          0
        ),
      });
    }

    return result;
  }, [subjects, topics, filteredHighlights, filteredNotes, filteredLeiSeca]);

  const anySubjectExpanded = useMemo(
    () => subjectTrees.some((s) => Boolean(expandedSubjects[s.subjectId])),
    [subjectTrees, expandedSubjects]
  );

  function toggleExpandAll() {
    if (anySubjectExpanded) {
      setExpandedSubjects({});
      setExpandedTopics({});
      setExpandedSubtopics({});
      setExpandedLeiSeca({});
    } else {
      const nextSubs: Record<string, boolean> = {};
      const nextTopics: Record<string, boolean> = {};
      const nextSubtopics: Record<string, boolean> = {};
      const nextLei: Record<string, boolean> = {};
      for (const s of subjectTrees) {
        nextSubs[s.subjectId] = true;
        if (s.leiSeca.length > 0) nextLei[s.subjectId] = true;
        for (const t of s.topicNodes) {
          nextTopics[t.topicId] = true;
          for (const st of t.subtopics) {
            nextSubtopics[st.topicId] = true;
          }
        }
      }
      setExpandedSubjects(nextSubs);
      setExpandedTopics(nextTopics);
      setExpandedSubtopics(nextSubtopics);
      setExpandedLeiSeca(nextLei);
    }
  }

  function renderHighlightsAndNotes(
    subjectId: string,
    bucket: TopicContentBucket
  ) {
    return (
      <div className="space-y-2.5">
        {bucket.highlights.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start">
            {bucket.highlights.map((h) => {
              const st = getHighlightStyle(h.color);
              const isEditing = editingHlId === h.id;
              const textLen = (h.text || '').length + (h.note || '').length;
              const lineBreaks = ((h.text || '').match(/\n/g) || []).length;
              const isWide = isEditing || textLen > 320 || lineBreaks >= 4;
              return (
                <div
                  key={h.id}
                  className={`rounded-xl p-3 border border-theme border-l-4 ${st.cardClass} space-y-1.5 ${
                    isWide ? 'sm:col-span-2 lg:col-span-2' : ''
                  }`}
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
                        <p className="text-[11px] text-muted-theme pt-1.5 border-t border-theme/50 whitespace-pre-wrap">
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

        {bucket.notes.length > 0 && (
          <div className="space-y-2">
            {bucket.notes.map((n, idx) => (
              <div
                key={`${bucket.topicId}-${n.item.id}-${idx}`}
                className="rounded-2xl p-4 bg-[var(--bg-card)] border border-theme space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="text-xs font-bold truncate">
                      {n.item.formatted?.title || n.item.title || 'Anotação do tópico'}
                    </span>
                  </div>
                  <Link
                    href={`/p/${profileId}/estudos?subject=${encodeURIComponent(subjectId)}&topic=${encodeURIComponent(bucket.topicId)}`}
                    className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5 shrink-0"
                  >
                    Editar no Edital
                    <ArrowUpRight className="w-3 h-3" />
                  </Link>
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
    );
  }

  return (
    <div className="space-y-5">
      {/* Cabeçalho limpo */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5">
            <Highlighter className="w-6 h-6 text-amber-500" />
            Grifos & Anotações
          </h1>
          <p className="text-sm text-muted-theme mt-0.5">
            Clique em uma matéria para expandir seus tópicos, subtópicos, grifos e anotações.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300">
            {highlights.length} grifo{highlights.length === 1 ? '' : 's'}
          </span>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
            {allTopicNotes.length} anotaç{allTopicNotes.length === 1 ? 'ão' : 'ões'}
          </span>
          {allLeiSecaEntries.length > 0 && (
            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-teal-500/12 text-teal-700 dark:text-teal-300">
              {allLeiSecaEntries.length} lei seca
            </span>
          )}
        </div>
      </div>

      {/* Barra de busca e filtros */}
      <div className="card-surface rounded-2xl p-3 flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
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
              { id: 'highlights', label: 'Grifos' },
              { id: 'notes', label: 'Anotações' },
              { id: 'lei_seca', label: 'Lei Seca' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKindFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                kindFilter === tab.id
                  ? 'bg-teal-600 text-white shadow-sm'
                  : 'subtle-surface text-muted-theme hover:text-[var(--text-main)]'
              }`}
            >
              {tab.label}
            </button>
          ))}

          {(kindFilter === 'all' || kindFilter === 'highlights') && (
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}
              className="rounded-xl subtle-surface border border-theme px-2.5 py-1.5 text-xs font-semibold"
            >
              <option value="all">Prioridade: Todas</option>
              <option value="alta">🔥 Alta</option>
              <option value="media">▲ Média</option>
              <option value="baixa">● Baixa</option>
              <option value="info">ℹ Informativa</option>
            </select>
          )}

          {subjectTrees.length > 0 && (
            <button
              type="button"
              onClick={toggleExpandAll}
              className="px-3 py-1.5 rounded-xl subtle-surface border border-theme text-xs font-semibold text-muted-theme hover:text-[var(--text-main)] inline-flex items-center gap-1.5 transition"
            >
              <ChevronsUpDown className="w-3.5 h-3.5" />
              {anySubjectExpanded ? 'Recolher tudo' : 'Expandir tudo'}
            </button>
          )}
        </div>
      </div>

      {/* Lista hierárquica por Matéria -> Tópico -> Subtópico */}
      {subjectTrees.length === 0 ? (
        <div className="card-surface rounded-3xl p-10 text-center space-y-2">
          <Highlighter className="w-9 h-9 text-muted-theme mx-auto opacity-50" />
          <p className="font-bold text-sm">Nenhum grifo ou anotação encontrado</p>
          <p className="text-xs text-muted-theme max-w-md mx-auto">
            Adicione grifos ou anotações nos tópicos do Edital Verticalizado ou destaque artigos na Lei Seca para revisá-los aqui.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {subjectTrees.map((subTree) => {
            const isSubExpanded = Boolean(q) || Boolean(expandedSubjects[subTree.subjectId]);
            const isGeneralLei = subTree.subjectId === '__GENERAL_LEI__';
            const totalTopicsWithContent = subTree.topicNodes.length;

            return (
              <div
                key={subTree.subjectId}
                className="card-surface rounded-2xl border border-theme overflow-hidden transition shadow-sm"
                style={{ borderLeftWidth: '4px', borderLeftColor: subTree.color }}
              >
                {/* Nível 1: Cabeçalho da Matéria */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() =>
                    setExpandedSubjects((prev) => ({
                      ...prev,
                      [subTree.subjectId]: !prev[subTree.subjectId],
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedSubjects((prev) => ({
                        ...prev,
                        [subTree.subjectId]: !prev[subTree.subjectId],
                      }));
                    }
                  }}
                  className="px-4 sm:px-5 py-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${subTree.color}18`, color: subTree.color }}
                    >
                      {isSubExpanded ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-bold text-sm sm:text-base truncate">
                        {subTree.subjectName}
                      </h2>
                      <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[11px] text-muted-theme">
                        {totalTopicsWithContent > 0 && (
                          <span>
                            {totalTopicsWithContent} tópico{totalTopicsWithContent === 1 ? '' : 's'}
                          </span>
                        )}
                        {subTree.totalHighlights > 0 && (
                          <span className="font-semibold text-amber-600 dark:text-amber-400">
                            • {subTree.totalHighlights} grifo{subTree.totalHighlights === 1 ? '' : 's'}
                          </span>
                        )}
                        {subTree.totalNotes > 0 && (
                          <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                            • {subTree.totalNotes} anotaç{subTree.totalNotes === 1 ? 'ão' : 'ões'}
                          </span>
                        )}
                        {subTree.totalLeiSeca > 0 && (
                          <span className="font-semibold text-teal-600 dark:text-teal-400">
                            • {subTree.totalLeiSeca} lei seca
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {!isGeneralLei && (
                    <Link
                      href={`/p/${profileId}/estudos?subject=${encodeURIComponent(subTree.subjectId)}`}
                      onClick={(e) => e.stopPropagation()}
                      className="px-2.5 py-1.5 rounded-xl subtle-surface border border-theme text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:border-teal-500/50 inline-flex items-center gap-1 shrink-0 transition"
                    >
                      Edital
                      <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>

                {/* Conteúdo da Matéria expandida: Tópicos + Lei Seca */}
                {isSubExpanded && (
                  <div className="px-4 sm:px-5 pb-4 pt-1 space-y-2.5 border-t border-theme/60">
                    {/* Nível 2: Tópicos */}
                    {subTree.topicNodes.map((node) => {
                      const isTopicExpanded = Boolean(q) || Boolean(expandedTopics[node.topicId]);
                      const hasDirectContent = node.highlights.length > 0 || node.notes.length > 0;
                      return (
                        <div
                          key={node.topicId}
                          className="rounded-2xl subtle-surface border border-theme overflow-hidden"
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setExpandedTopics((prev) => ({
                                ...prev,
                                [node.topicId]: !prev[node.topicId],
                              }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setExpandedTopics((prev) => ({
                                  ...prev,
                                  [node.topicId]: !prev[node.topicId],
                                }));
                              }
                            }}
                            className="px-3.5 py-3 flex items-center justify-between gap-2 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-muted-theme shrink-0">
                                {isTopicExpanded ? (
                                  <ChevronDown className="w-4 h-4 text-teal-600" />
                                ) : (
                                  <ChevronRight className="w-4 h-4" />
                                )}
                              </span>
                              <FolderOpen className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                              <span className="font-bold text-xs sm:text-[13px] truncate">
                                {node.cleanTitle}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {node.subtopics.length > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-500/12 text-teal-700 dark:text-teal-300">
                                  {node.subtopics.length} sub
                                </span>
                              )}
                              {node.totalHighlights > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300">
                                  {node.totalHighlights}g
                                </span>
                              )}
                              {node.totalNotes > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
                                  {node.totalNotes}a
                                </span>
                              )}
                              <Link
                                href={`/p/${profileId}/questoes?subject=${encodeURIComponent(subTree.subjectId)}&topic=${encodeURIComponent(node.topicId)}`}
                                onClick={(e) => e.stopPropagation()}
                                title="Ir para questões deste tópico"
                                className="p-1.5 rounded-lg hover:bg-teal-500/15 text-muted-theme hover:text-teal-600 transition"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </Link>
                              <Link
                                href={`/p/${profileId}/estudos?subject=${encodeURIComponent(subTree.subjectId)}&topic=${encodeURIComponent(node.topicId)}`}
                                onClick={(e) => e.stopPropagation()}
                                title="Abrir no Edital Verticalizado"
                                className="p-1.5 rounded-lg hover:bg-teal-500/15 text-muted-theme hover:text-teal-600 transition"
                              >
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              </Link>
                            </div>
                          </div>

                          {isTopicExpanded && (
                            <div className="px-3.5 pb-3.5 pt-2 space-y-3 border-t border-theme/50">
                              {/* Grifos e Anotações diretos do Tópico */}
                              {hasDirectContent && renderHighlightsAndNotes(subTree.subjectId, node)}

                              {/* Nível 3: Subtópicos */}
                              {node.subtopics.length > 0 && (
                                <div className="border-l-2 border-teal-500/35 pl-3 ml-1.5 space-y-2">
                                  {node.subtopics.map((subTp) => {
                                    const isSubTpExpanded =
                                      Boolean(q) || Boolean(expandedSubtopics[subTp.topicId]);
                                    return (
                                      <div
                                        key={subTp.topicId}
                                        className="rounded-xl bg-[var(--bg-card)] border border-theme overflow-hidden"
                                      >
                                        <div
                                          role="button"
                                          tabIndex={0}
                                          onClick={() =>
                                            setExpandedSubtopics((prev) => ({
                                              ...prev,
                                              [subTp.topicId]: !prev[subTp.topicId],
                                            }))
                                          }
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                              e.preventDefault();
                                              setExpandedSubtopics((prev) => ({
                                                ...prev,
                                                [subTp.topicId]: !prev[subTp.topicId],
                                              }));
                                            }
                                          }}
                                          className="px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            {isSubTpExpanded ? (
                                              <ChevronDown className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                                            ) : (
                                              <ChevronRight className="w-3.5 h-3.5 text-muted-theme shrink-0" />
                                            )}
                                            <CornerDownRight className="w-3.5 h-3.5 text-muted-theme shrink-0" />
                                            <span className="font-semibold text-xs truncate">
                                              {subTp.cleanTitle}
                                            </span>
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {subTp.highlights.length > 0 && (
                                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/12 text-amber-700 dark:text-amber-300">
                                                {subTp.highlights.length}g
                                              </span>
                                            )}
                                            {subTp.notes.length > 0 && (
                                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-500/12 text-indigo-700 dark:text-indigo-300">
                                                {subTp.notes.length}a
                                              </span>
                                            )}
                                            <Link
                                              href={`/p/${profileId}/questoes?subject=${encodeURIComponent(subTree.subjectId)}&topic=${encodeURIComponent(subTp.topicId)}`}
                                              onClick={(e) => e.stopPropagation()}
                                              title="Ir para questões deste subtópico"
                                              className="p-1 rounded-lg hover:bg-teal-500/15 text-muted-theme hover:text-teal-600 transition"
                                            >
                                              <BookOpen className="w-3 h-3" />
                                            </Link>
                                            <Link
                                              href={`/p/${profileId}/estudos?subject=${encodeURIComponent(subTree.subjectId)}&topic=${encodeURIComponent(subTp.topicId)}`}
                                              onClick={(e) => e.stopPropagation()}
                                              title="Abrir subtópico no Edital"
                                              className="p-1 rounded-lg hover:bg-teal-500/15 text-muted-theme hover:text-teal-600 transition"
                                            >
                                              <ArrowUpRight className="w-3 h-3" />
                                            </Link>
                                          </div>
                                        </div>

                                        {isSubTpExpanded && (
                                          <div className="px-3 pb-3 pt-2 border-t border-theme/50">
                                            {renderHighlightsAndNotes(subTree.subjectId, subTp)}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Seção Lei Seca da Matéria */}
                    {subTree.leiSeca.length > 0 && (
                      <div className="rounded-2xl subtle-surface border border-theme overflow-hidden">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() =>
                            setExpandedLeiSeca((prev) => ({
                              ...prev,
                              [subTree.subjectId]: !prev[subTree.subjectId],
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setExpandedLeiSeca((prev) => ({
                                ...prev,
                                [subTree.subjectId]: !prev[subTree.subjectId],
                              }));
                            }
                          }}
                          className="px-3.5 py-3 flex items-center justify-between gap-2 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {Boolean(q) || expandedLeiSeca[subTree.subjectId] ? (
                              <ChevronDown className="w-4 h-4 text-teal-600 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-muted-theme shrink-0" />
                            )}
                            <Scale className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                            <span className="font-bold text-xs sm:text-[13px]">
                              Lei Seca ({subTree.leiSeca.length})
                            </span>
                          </div>
                          <Link
                            href={`/p/${profileId}/lei-seca`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline inline-flex items-center gap-0.5 shrink-0"
                          >
                            Abrir Lei Seca
                            <ArrowUpRight className="w-3 h-3" />
                          </Link>
                        </div>

                        {(Boolean(q) || expandedLeiSeca[subTree.subjectId]) && (
                          <div className="px-3.5 pb-3.5 pt-2 space-y-2.5 border-t border-theme/50">
                            {subTree.leiSeca.map((entry) => (
                              <div
                                key={entry.articleId}
                                className="rounded-xl p-3.5 bg-[var(--bg-card)] border border-theme space-y-2"
                              >
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-600/15 text-teal-600 dark:text-teal-300">
                                    {entry.lawName}
                                  </span>
                                  {entry.title && (
                                    <span className="text-xs font-bold">{entry.title}</span>
                                  )}
                                </div>

                                {entry.highlightedBlocks.length > 0 ? (
                                  <div className="space-y-1.5">
                                    {entry.highlightedBlocks.map((b) => {
                                      const st = HIGHLIGHT_STYLES[b.tone] || HIGHLIGHT_STYLES.yellow;
                                      return (
                                        <div
                                          key={b.id}
                                          className={`rounded-xl px-3 py-2 border text-xs leading-relaxed ${st.bg} ${st.border}`}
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
                                  <div className="rounded-xl px-3 py-2 border border-theme subtle-surface text-xs leading-relaxed whitespace-pre-wrap">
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
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
