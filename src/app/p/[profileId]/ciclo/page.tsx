'use client';

import { useEffect, useState } from 'react';
import { useProfile } from '@/components/ProfileProvider';
import { CLOUD_SYNC_EVENT, pushCycleResetToCloud } from '@/lib/cloudSync';
import { useGlobal } from '@/components/GlobalProvider';
import { addDaysISO, formatDurationHMS, formatDurationHM, formatDateBR, todayISO } from '@/lib/utils';
import type { StudyLog } from '@/lib/types';
import {
  Play,
  Square,
  Pause,
  ChevronDown,
  ChevronRight,
  Loader2,
  RotateCcw,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Save,
  Plus,
  Minus,
  Trash2,
  Edit3,
  X,
  BarChart3,
  Clock,
  Check,
  CheckSquare,
  Lock,
} from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

interface GroupedStudySession {
  key: string;
  logs: StudyLog[];
  primaryLog: StudyLog;
  isGeneralRev: boolean;
  totalDurationSeconds: number;
  totalQuestions: number;
  totalCorrect: number;
  topicIds: string[];
  stopPoint: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: { name: string; value: number; payload: { color: string; pct: number } }[];
}

function CycleTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const h = Math.floor(item.value / 60);
  const m = item.value % 60;
  return (
    <div className="rounded-2xl bg-slate-900/95 text-white px-4 py-3 shadow-2xl border border-white/10 backdrop-blur-md text-xs space-y-1">
      <div className="flex items-center gap-2">
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: item.payload.color }}
        />
        <span className="font-bold">{item.name}</span>
      </div>
      <p className="text-slate-300 pl-4">
        <strong className="text-white">
          {h}h {String(m).padStart(2, '0')}m
        </strong>{' '}
        · {item.payload.pct}% do ciclo
      </p>
    </div>
  );
}

export default function CicloPage() {
  const {
    profile,
    subjects,
    topics,
    studyLogs,
    reviews,
    completeReview,
    stopwatch,
    startStopwatch,
    pauseStopwatch,
    resetStopwatch,
    setStopwatchNote,
    updateSubject,
    moveSubject,
    reorderSubject,
    addStudyLog,
    updateStudyLog,
    deleteStudyLog,
    deleteSubjectsBatch,
    partialTopics,
    setTopicPartial,
    clearTopicPartial,
    toggleTopicStudied,
  } = useProfile();

  const [showModal, setShowModal] = useState(false);
  const [modalSubjectId, setModalSubjectId] = useState('');
  const [modalSelectedTopicIds, setModalSelectedTopicIds] = useState<string[]>([]);
  const [topicCompletionMode, setTopicCompletionMode] = useState<'none' | 'complete' | 'partial'>('complete');
  const [modalTopicSearch, setModalTopicSearch] = useState('');
  const [modalHours, setModalHours] = useState('1');
  const [modalMinutes, setModalMinutes] = useState('0');
  const [modalDate, setModalDate] = useState(todayISO());
  const [modalPeriod, setModalPeriod] = useState('Manhã');
  const [modalMethod, setModalMethod] = useState('PDF + Questões');
  const [modalTotalQ, setModalTotalQ] = useState('0');
  const [modalCorrectQ, setModalCorrectQ] = useState('0');
  const [modalStopPoint, setModalStopPoint] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingSession, setEditingSession] = useState<GroupedStudySession | null>(null);
  const [editSubjectId, setEditSubjectId] = useState('');
  const [editSelectedTopicIds, setEditSelectedTopicIds] = useState<string[]>([]);
  const [editTopicStatuses, setEditTopicStatuses] = useState<Record<string, 'complete' | 'partial' | 'unmark'>>({});
  const [editShowTopicPicker, setEditShowTopicPicker] = useState(false);
  const [editTopicSearch, setEditTopicSearch] = useState('');
  const [editHours, setEditHours] = useState('0');
  const [editMinutes, setEditMinutes] = useState('0');
  const [editDate, setEditDate] = useState(todayISO());
  const [editPeriod, setEditPeriod] = useState('Manhã');
  const [editMethod, setEditMethod] = useState('PDF + Questões');
  const [editTotalQ, setEditTotalQ] = useState('0');
  const [editCorrectQ, setEditCorrectQ] = useState('0');
  const [editStopPoint, setEditStopPoint] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [showStopChoiceModal, setShowStopChoiceModal] = useState(false);
  const [selectSubjectsMode, setSelectSubjectsMode] = useState(false);
  const [selectedSubIds, setSelectedSubIds] = useState<string[]>([]);
  const { notify } = useGlobal();

  // Reiniciar Ciclo: guarda apenas o marco temporal (preserva 100% das horas e estatísticas!)
  const cycleResetKey = `sf_cycle_reset_${profile?.id || 'default'}`;
  const [cycleResetAt, setCycleResetAt] = useState<string | null>(null);
  const [cycleNumber, setCycleNumber] = useState<number>(1);

  useEffect(() => {
    const loadCycleReset = () => {
      try {
        const raw = localStorage.getItem(cycleResetKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          setCycleResetAt(parsed.resetAt || null);
          setCycleNumber(parsed.cycleNumber || 1);
        } else {
          setCycleResetAt(null);
          setCycleNumber(1);
        }
      } catch {
        // ignore
      }
    };
    loadCycleReset();
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (!detail?.key || detail.key === 'cycle-reset') {
        loadCycleReset();
      }
    };
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [cycleResetKey]);

  function handleResetCycle() {
    if (
      !confirm(
        'Reiniciar o progresso deste ciclo para 0%? Todas as suas horas estudadas e estatísticas continuarão salvas normalmente.'
      )
    ) {
      return;
    }
    const nowIso = new Date().toISOString();
    const nextNum = cycleNumber + 1;
    setCycleResetAt(nowIso);
    setCycleNumber(nextNum);
    try {
      localStorage.setItem(
        cycleResetKey,
        JSON.stringify({ resetAt: nowIso, cycleNumber: nextNum, updatedAt: Date.now() })
      );
    } catch {
      // ignore
    }
    if (profile?.user_id && profile?.id) {
      pushCycleResetToCloud(profile.user_id, profile.id);
    }
    const prevReset = cycleResetAt;
    const prevNum = cycleNumber;
    notify(
      `Ciclo #${nextNum} iniciado e sincronizado na nuvem! Suas horas anteriores continuam salvas nas estatísticas.`,
      'success',
      () => {
        setCycleResetAt(prevReset);
        setCycleNumber(prevNum);
        try {
          if (prevReset) {
            localStorage.setItem(
              cycleResetKey,
              JSON.stringify({ resetAt: prevReset, cycleNumber: prevNum, updatedAt: Date.now() })
            );
          } else {
            localStorage.removeItem(cycleResetKey);
          }
        } catch {
          // ignore
        }
        if (profile?.user_id && profile?.id) {
          pushCycleResetToCloud(profile.user_id, profile.id);
        }
      }
    );
  }

  const totalCycleMinutes = subjects.reduce(
    (acc, s) => acc + s.cycle_hours * 60 + s.cycle_minutes,
    0
  );
  const isReviewLog = (l: { method?: string | null; notes?: string | null; period?: string | null }) => {
    const m = (l.method || '').toLowerCase();
    const p = (l.period || '').toLowerCase();
    return m.includes('revis') || p === 'revisão' || p === 'revisao' || (l.notes || '').startsWith('Revisão Geral');
  };

  // Horas de revisão NÃO contam para o Ciclo nem para as matérias individuais (contam apenas para o total geral de horas)
  const resetLocalDate = cycleResetAt
    ? (() => {
        const d = new Date(cycleResetAt);
        if (Number.isNaN(d.getTime())) return null;
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      })()
    : null;
  const resetTs = cycleResetAt ? Date.parse(cycleResetAt) : NaN;
  const cycleLogs = (cycleResetAt
    ? studyLogs.filter((l) => {
        if (resetLocalDate && l.study_date && l.study_date < resetLocalDate) return false;
        const logTs = Date.parse(l.created_at);
        if (!Number.isNaN(resetTs) && !Number.isNaN(logTs)) {
          return logTs >= resetTs;
        }
        return l.created_at > cycleResetAt;
      })
    : studyLogs
  ).filter((l) => !isReviewLog(l));
  const cycleStudiedSeconds = cycleLogs.reduce((acc, l) => acc + l.duration_seconds, 0);
  const totalStudiedSeconds = studyLogs.reduce((acc, l) => acc + l.duration_seconds, 0);

  const donutData = subjects.map((s) => {
    const val = Math.max(15, s.cycle_hours * 60 + s.cycle_minutes);
    return {
      name: s.name,
      value: val,
      color: s.color,
      pct: totalCycleMinutes > 0 ? Math.round((val / totalCycleMinutes) * 100) : 0,
    };
  });

  function adjustSubjectTime(subjectId: string, currentH: number, currentM: number, deltaMin: number) {
    const total = Math.max(15, Math.min(20 * 60, currentH * 60 + currentM + deltaMin));
    const nextH = Math.floor(total / 60);
    const nextM = total % 60;
    updateSubject(subjectId, { cycle_hours: nextH, cycle_minutes: nextM });
    notify('Carga horária da matéria atualizada.', 'success', () => {
      updateSubject(subjectId, { cycle_hours: currentH, cycle_minutes: currentM });
    });
  }

  const reviewModeKey = `sf_stopwatch_review_mode_${profile?.id || 'default'}`;
  const revTodayISO = todayISO();

  const pendingDueReviews = reviews.filter((r) => !r.completed && r.due_date <= revTodayISO);
  const [activeReviewMode, setActiveReviewMode] = useState<{
    isGeneral?: boolean;
    reviewId?: string;
    subjectId: string;
    topicId?: string | null;
    label?: string;
  } | null>(null);

  useEffect(() => {
    const triggerSaveModal = () => {
      if (!stopwatch.subjectId) return;
      if (stopwatch.subjectId === '__REVIEW_GENERAL__' || (activeReviewMode && stopwatch.subjectId === activeReviewMode.subjectId)) {
        openReviewRegisterModal(true);
      } else {
        openRegisterModal(stopwatch.subjectId, true);
      }
    };
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('saveStopwatch') === '1' && stopwatch.subjectId) {
        triggerSaveModal();
        params.delete('saveStopwatch');
        const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', nextUrl);
      }
    }
    const onOpenSave = () => triggerSaveModal();
    window.addEventListener('studyflow:open-save-stopwatch', onOpenSave);
    return () => window.removeEventListener('studyflow:open-save-stopwatch', onOpenSave);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopwatch.subjectId, activeReviewMode]);

  // Modal dedicado de Registrar Revisão (lista de matérias com Qtd/Acertos + tópicos recolhidos por padrão)
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [revFromStopwatch, setRevFromStopwatch] = useState(false);
  const [revHours, setRevHours] = useState('0');
  const [revMinutes, setRevMinutes] = useState('30');
  const [revDate, setRevDate] = useState(() => todayISO());
  const [revNote, setRevNote] = useState('');
  const [revSubjectStats, setRevSubjectStats] = useState<Record<string, { total: string; correct: string }>>({});
  const [revTopicStats, setRevTopicStats] = useState<Record<string, { total: string; correct: string }>>({});
  const [revExpandedSubjects, setRevExpandedSubjects] = useState<Record<string, boolean>>({});
  const [savingRev, setSavingRev] = useState(false);
  const [revShowOtherSubjects, setRevShowOtherSubjects] = useState(false);
  const [revCheckedReviewIds, setRevCheckedReviewIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(reviewModeKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.subjectId) setActiveReviewMode(parsed);
      } else {
        setActiveReviewMode(null);
      }
    } catch {
      setActiveReviewMode(null);
    }
  }, [reviewModeKey, stopwatch.subjectId, stopwatch.running]);

  function clearReviewModeFlag() {
    setActiveReviewMode(null);
    try {
      localStorage.removeItem(reviewModeKey);
    } catch {
      // ignore
    }
  }

  function startGeneralReviewStopwatch() {
    if (subjects.length === 0) {
      notify('Adicione pelo menos uma matéria no Edital primeiro.', 'error');
      return;
    }
    const generalId = '__REVIEW_GENERAL__';
    const payload = {
      isGeneral: true,
      subjectId: generalId,
      topicId: null,
      label: 'Revisão Geral',
    };
    setActiveReviewMode(payload);
    try {
      localStorage.setItem(reviewModeKey, JSON.stringify(payload));
    } catch {
      // ignore
    }
    startStopwatch(generalId, null);
    notify('Cronômetro de Revisão Geral iniciado! Ao terminar, clique em Finalizar & Salvar.', 'success');
  }

  function openReviewRegisterModal(fromStopwatch = false) {
    setRevFromStopwatch(fromStopwatch);
    if (fromStopwatch && stopwatch.elapsedSeconds > 0) {
      const h = Math.floor(stopwatch.elapsedSeconds / 3600);
      const m = Math.max(1, Math.floor((stopwatch.elapsedSeconds % 3600) / 60));
      setRevHours(String(h));
      setRevMinutes(String(m));
    } else {
      setRevHours('0');
      setRevMinutes('30');
    }
    setRevDate(todayISO());
    setRevNote(fromStopwatch && stopwatch.quickNote ? stopwatch.quickNote : '');
    setRevSubjectStats({});
    setRevTopicStats({});
    setRevExpandedSubjects({});
    setRevShowOtherSubjects(false);
    setRevCheckedReviewIds(
      fromStopwatch && activeReviewMode?.reviewId ? [activeReviewMode.reviewId] : []
    );
    setShowReviewModal(true);
  }

  async function handleSaveReviewSession(e: React.FormEvent) {
    e.preventDefault();
    const fallbackSubId = subjects[0]?.id;
    if (!fallbackSubId) {
      notify('Cadastre ao menos uma matéria no Edital para salvar estatísticas.', 'error');
      return;
    }
    const secs = (Number(revHours) || 0) * 3600 + (Number(revMinutes) || 0) * 60;
    const periodNow = new Date().getHours() < 12 ? 'Manhã' : new Date().getHours() < 18 ? 'Tarde' : 'Noite';
    const dateVal = revDate || todayISO();

    // Monta entradas por matéria / tópico preenchidos
    const entriesToSave: { subject_id: string; topic_id: string | null; total: number; correct: number }[] = [];
    for (const sub of subjects) {
      const subTopics = topics.filter((t) => t.subject_id === sub.id);
      let topicSumTotal = 0;
      for (const tp of subTopics) {
        const ts = revTopicStats[tp.id];
        const tq = Math.max(0, Number(ts?.total) || 0);
        if (tq > 0) {
          const tc = Math.min(tq, Math.max(0, Number(ts?.correct) || 0));
          entriesToSave.push({ subject_id: sub.id, topic_id: tp.id, total: tq, correct: tc });
          topicSumTotal += tq;
        }
      }
      const ss = revSubjectStats[sub.id];
      const sq = Math.max(0, Number(ss?.total) || 0);
      if (sq > 0 && topicSumTotal === 0) {
        const sc = Math.min(sq, Math.max(0, Number(ss?.correct) || 0));
        entriesToSave.push({ subject_id: sub.id, topic_id: null, total: sq, correct: sc });
      }
    }

    if (secs <= 0 && entriesToSave.length === 0 && revCheckedReviewIds.length === 0) {
      notify('Informe o tempo da revisão, questões feitas ou marque ao menos uma revisão programada.', 'error');
      return;
    }

    const idsToCompleteEarly = new Set<string>(revCheckedReviewIds);
    if (revFromStopwatch && activeReviewMode?.reviewId) {
      idsToCompleteEarly.add(activeReviewMode.reviewId);
    }
    const checkedTopicIds = Array.from(
      new Set(
        Array.from(idsToCompleteEarly)
          .map((rid) => reviews.find((r) => r.id === rid)?.topic_id)
          .filter((tid): tid is string => Boolean(tid))
      )
    );
    const revGeneralNotes =
      checkedTopicIds.length > 0
        ? `Revisão Geral || topics:${checkedTopicIds.join(',')}`
        : 'Revisão Geral';

    setSavingRev(true);
    try {
      if (entriesToSave.length === 0 && secs > 0) {
        await addStudyLog({
          subject_id: fallbackSubId,
          topic_id: null,
          duration_seconds: secs,
          study_date: dateVal,
          period: periodNow,
          method: 'Revisão / Grifos',
          questions_total: 0,
          questions_correct: 0,
          stop_point: revNote.trim() || 'Revisão Geral',
          notes: revGeneralNotes,
        });
      } else {
        const baseSec = Math.floor(secs / entriesToSave.length);
        const remSec = secs % entriesToSave.length;
        for (let i = 0; i < entriesToSave.length; i++) {
          const item = entriesToSave[i];
          await addStudyLog({
            subject_id: item.subject_id,
            topic_id: item.topic_id,
            duration_seconds: baseSec + (i === 0 ? remSec : 0),
            study_date: dateVal,
            period: periodNow,
            method: 'Revisão / Grifos',
            questions_total: item.total,
            questions_correct: item.correct,
            stop_point: revNote.trim() || 'Revisão',
            notes: '',
          });
        }
      }

      const idsToComplete = new Set<string>(revCheckedReviewIds);
      if (revFromStopwatch && activeReviewMode?.reviewId) {
        idsToComplete.add(activeReviewMode.reviewId);
      }
      let completedCount = 0;
      for (const rid of Array.from(idsToComplete)) {
        try {
          await completeReview(rid);
          completedCount += 1;
        } catch {
          // ignore
        }
      }
      if (revFromStopwatch) {
        clearReviewModeFlag();
        resetStopwatch();
      }
      setShowReviewModal(false);
      notify(
        completedCount > 0
          ? `Revisão registrada e ${completedCount} revisão(ões) programada(s) marcada(s) como concluída(s)!`
          : 'Revisão registrada nas estatísticas de horas e desempenho!',
        'success'
      );
    } finally {
      setSavingRev(false);
    }
  }

  function openRegisterModal(prefillSubjectId?: string, useStopwatch = false) {
    const subId = prefillSubjectId || stopwatch.subjectId || subjects[0]?.id || '';
    setModalSubjectId(subId);
    const subTopicsList = topics.filter((t) => t.subject_id === subId);
    const swTopicValid =
      stopwatch.topicId && subTopicsList.some((t) => t.id === stopwatch.topicId)
        ? stopwatch.topicId
        : '';
    const todayDate = todayISO();
    const markedTodayIds = subTopicsList
      .filter(
        (t) =>
          (t.studied && t.studied_at?.slice(0, 10) === todayDate) ||
          (!t.studied && partialTopics[t.id]?.updatedAt?.slice(0, 10) === todayDate)
      )
      .map((t) => t.id);
    const firstPending = subTopicsList.find((t) => !t.studied)?.id || '';
    if (swTopicValid) {
      setModalSelectedTopicIds([swTopicValid]);
      setTopicCompletionMode('complete');
    } else if (markedTodayIds.length > 0) {
      setModalSelectedTopicIds(markedTodayIds);
      setTopicCompletionMode('none');
    } else {
      setModalSelectedTopicIds(firstPending ? [firstPending] : []);
      setTopicCompletionMode('complete');
    }
    setModalTopicSearch('');
    if (useStopwatch && stopwatch.elapsedSeconds > 0) {
      const h = Math.floor(stopwatch.elapsedSeconds / 3600);
      const m = Math.max(1, Math.floor((stopwatch.elapsedSeconds % 3600) / 60));
      setModalHours(String(h));
      setModalMinutes(String(m));
    } else {
      setModalHours('1');
      setModalMinutes('0');
    }
    setModalDate(todayISO());
    if (useStopwatch && activeReviewMode && activeReviewMode.subjectId === subId) {
      setModalMethod('Revisão / Grifos');
    }
    setModalStopPoint(
      useStopwatch && stopwatch.quickNote
        ? stopwatch.quickNote
        : useStopwatch && activeReviewMode?.label
          ? `Revisão: ${activeReviewMode.label}`
          : ''
    );
    setShowModal(true);
  }

  async function handleSaveStudy(e: React.FormEvent) {
    e.preventDefault();
    if (!modalSubjectId) return;
    const subHasTopics = topics.some((t) => t.subject_id === modalSubjectId);
    const isQuestionsOnly = modalMethod === 'Questões' || modalMethod === 'Revisão / Grifos';
    if (!isQuestionsOnly && subHasTopics && modalSelectedTopicIds.length === 0) {
      notify('Selecione o(s) tópico(s) estudado(s) nesta sessão (ou mude o método para "Questões").', 'error');
      return;
    }
    setSaving(true);
    const secs = (Number(modalHours) || 0) * 3600 + (Number(modalMinutes) || 0) * 60;
    const totalQ = Number(modalTotalQ) || 0;
    const correctQ = Math.min(totalQ, Number(modalCorrectQ) || 0);
    const selectedTopicObjs = modalSelectedTopicIds
      .map((id) => topics.find((t) => t.id === id))
      .filter((t): t is NonNullable<typeof t> => Boolean(t));

    if (selectedTopicObjs.length === 0) {
      await addStudyLog({
        subject_id: modalSubjectId,
        topic_id: null,
        duration_seconds: secs,
        study_date: modalDate,
        period: modalPeriod,
        method: modalMethod,
        questions_total: totalQ,
        questions_correct: correctQ,
        stop_point: modalStopPoint.slice(0, 500),
        notes: '',
      });
    } else {
      const count = selectedTopicObjs.length;
      const baseSec = Math.floor(secs / count);
      const remSec = secs % count;
      const baseQ = Math.floor(totalQ / count);
      const remQ = totalQ % count;
      const baseCor = Math.floor(correctQ / count);
      const remCor = correctQ % count;

      for (let i = 0; i < count; i++) {
        const tp = selectedTopicObjs[i];
        await addStudyLog({
          subject_id: modalSubjectId,
          topic_id: tp.id,
          duration_seconds: baseSec + (i === 0 ? remSec : 0),
          study_date: modalDate,
          period: modalPeriod,
          method: modalMethod,
          questions_total: baseQ + (i === 0 ? remQ : 0),
          questions_correct: baseCor + (i === 0 ? remCor : 0),
          stop_point: modalStopPoint.slice(0, 500),
          notes: '',
        });
      }
    }

    let markedCount = 0;
    let partialCount = 0;
    if (topicCompletionMode === 'complete' && selectedTopicObjs.length > 0) {
      for (const tp of selectedTopicObjs) {
        clearTopicPartial(tp.id);
        if (!tp.studied) {
          await toggleTopicStudied(tp);
          markedCount++;
        }
      }
    } else if (topicCompletionMode === 'partial' && selectedTopicObjs.length > 0) {
      for (const tp of selectedTopicObjs) {
        if (tp.studied) {
          await toggleTopicStudied(tp);
        }
        setTopicPartial(tp.id, modalStopPoint.trim() || 'Em andamento');
        partialCount++;
      }
    }

    if (stopwatch.subjectId === modalSubjectId) {
      if (activeReviewMode?.reviewId) {
      try {
        await completeReview(activeReviewMode.reviewId);
      } catch {
        // ignore
      }
    }
    clearReviewModeFlag();
    resetStopwatch();
    }
    setSaving(false);
    setShowModal(false);
    if (partialCount > 0) {
      notify(
        `Estudo registrado e ${partialCount} tópico(s) marcado(s) como PARCIAL${modalStopPoint.trim() ? ` (parei em: ${modalStopPoint.trim()})` : ''}!`,
        'success'
      );
    } else if (markedCount > 0) {
      notify(
        `Sessão salva! ${markedCount} ${markedCount === 1 ? 'tópico abatido' : 'tópicos abatidos'} da Agenda e próximos atualizados!`,
        'success'
      );
    } else {
      notify('Sessão salva e sincronizada com a Agenda!', 'success');
    }
  }

  function getCurrentTopicStatus(topicId: string): 'complete' | 'partial' | 'unmark' {
    const tp = topics.find((t) => t.id === topicId);
    if (tp?.studied) return 'complete';
    if (partialTopics[topicId]) return 'partial';
    return 'unmark';
  }

  function openEditSessionModal(session: GroupedStudySession) {
    setEditingSession(session);
    setEditSubjectId(session.primaryLog.subject_id);
    setEditSelectedTopicIds(session.topicIds);
    const statusMap: Record<string, 'complete' | 'partial' | 'unmark'> = {};
    for (const tid of session.topicIds) {
      statusMap[tid] = getCurrentTopicStatus(tid);
    }
    setEditTopicStatuses(statusMap);
    setEditShowTopicPicker(false);
    setEditTopicSearch('');
    const totalMins = Math.max(0, Math.round((session.totalDurationSeconds || 0) / 60));
    setEditHours(String(Math.floor(totalMins / 60)));
    setEditMinutes(String(totalMins % 60));
    setEditDate(session.primaryLog.study_date || todayISO());
    setEditPeriod(session.primaryLog.period || 'Manhã');
    setEditMethod(session.primaryLog.method || 'PDF + Questões');
    setEditTotalQ(String(session.totalQuestions || 0));
    setEditCorrectQ(String(session.totalCorrect || 0));
    setEditStopPoint(session.stopPoint || '');
  }

  async function handleDeleteSession(session: GroupedStudySession) {
    for (const l of session.logs) {
      await deleteStudyLog(l.id);
    }
  }

  async function handleSaveEditedSession(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSession) return;
    if (!editSubjectId) {
      notify('Selecione uma matéria.', 'error');
      return;
    }
    const secs = (Number(editHours) || 0) * 3600 + (Number(editMinutes) || 0) * 60;
    if (secs <= 0) {
      notify('Informe um tempo maior que zero para o estudo da matéria.', 'error');
      return;
    }
    const totalQ = Math.max(0, Number(editTotalQ) || 0);
    const correctQ = Math.min(totalQ, Math.max(0, Number(editCorrectQ) || 0));
    const cleanDate = editDate || todayISO();
    const cleanPeriod = editPeriod || 'Manhã';
    const cleanMethod = editMethod || 'PDF + Questões';
    const cleanStop = editStopPoint.slice(0, 500);
    const targetTopics = Array.from(new Set(editSelectedTopicIds));
    const existingLogs = editingSession.logs;

    setSavingEdit(true);

    if (targetTopics.length === 0) {
      const ok = await updateStudyLog(existingLogs[0].id, {
        subject_id: editSubjectId,
        topic_id: null,
        duration_seconds: secs,
        study_date: cleanDate,
        period: cleanPeriod,
        method: cleanMethod,
        questions_total: totalQ,
        questions_correct: correctQ,
        stop_point: cleanStop,
      });
      if (!ok) {
        setSavingEdit(false);
        return;
      }
      for (let i = 1; i < existingLogs.length; i++) {
        await deleteStudyLog(existingLogs[i].id);
      }
    } else {
      const count = targetTopics.length;
      const baseSec = Math.floor(secs / count);
      const remSec = secs % count;
      const baseQ = Math.floor(totalQ / count);
      const remQ = totalQ % count;
      const baseCor = Math.floor(correctQ / count);
      const remCor = correctQ % count;

      for (let i = 0; i < count; i++) {
        const rowPayload = {
          subject_id: editSubjectId,
          topic_id: targetTopics[i],
          duration_seconds: baseSec + (i === 0 ? remSec : 0),
          study_date: cleanDate,
          period: cleanPeriod,
          method: cleanMethod,
          questions_total: baseQ + (i === 0 ? remQ : 0),
          questions_correct: baseCor + (i === 0 ? remCor : 0),
          stop_point: cleanStop,
        };
        if (i < existingLogs.length) {
          const ok = await updateStudyLog(existingLogs[i].id, rowPayload);
          if (!ok) {
            setSavingEdit(false);
            return;
          }
        } else {
          await addStudyLog({ ...rowPayload, notes: '' }, true);
        }
      }
      for (let i = count; i < existingLogs.length; i++) {
        await deleteStudyLog(existingLogs[i].id);
      }
    }

    // Atualiza o status (Completo / Parcial / Não estudado) de cada tópico no Edital
    for (const tid of targetTopics) {
      const desired = editTopicStatuses[tid];
      if (!desired) continue;
      const tp = topics.find((t) => t.id === tid);
      if (!tp) continue;
      if (desired === 'complete') {
        clearTopicPartial(tp.id);
        if (!tp.studied) {
          await toggleTopicStudied(tp);
        }
      } else if (desired === 'partial') {
        if (tp.studied) {
          await toggleTopicStudied(tp);
        }
        setTopicPartial(tp.id, cleanStop.trim() || partialTopics[tp.id]?.stopPoint || 'Em andamento');
      } else if (desired === 'unmark') {
        clearTopicPartial(tp.id);
        if (tp.studied) {
          await toggleTopicStudied(tp);
        }
      }
    }

    setSavingEdit(false);
    setEditingSession(null);
    notify('Estudo atualizado! Ciclo, Edital e Estatísticas sincronizados.', 'success');
  }

  const subjectTopics = topics.filter((t) => t.subject_id === modalSubjectId);

  // Estatísticas de Horas no Ciclo de Estudos
  const todayStr = todayISO();
  const last7Cutoff = addDaysISO(todayStr, -6);
  const last30Cutoff = addDaysISO(todayStr, -29);

  const todaySeconds = studyLogs
    .filter((l) => l.study_date === todayStr)
    .reduce((acc, l) => acc + l.duration_seconds, 0);
  const last7Seconds = studyLogs
    .filter((l) => l.study_date >= last7Cutoff && l.study_date <= todayStr)
    .reduce((acc, l) => acc + l.duration_seconds, 0);
  const last30Seconds = studyLogs
    .filter((l) => l.study_date >= last30Cutoff && l.study_date <= todayStr)
    .reduce((acc, l) => acc + l.duration_seconds, 0);
  const totalAllSeconds = studyLogs.reduce((acc, l) => acc + l.duration_seconds, 0);
  const avgDaily7Seconds = Math.round(last7Seconds / 7);

  const reviewAllSeconds = studyLogs
    .filter((l) => isReviewLog(l))
    .reduce((acc, l) => acc + l.duration_seconds, 0);

  const hoursBySubject = [
    ...subjects.map((s) => {
      const secs = studyLogs
        .filter((l) => l.subject_id === s.id && !isReviewLog(l))
        .reduce((acc, l) => acc + l.duration_seconds, 0);
      const pct = totalAllSeconds > 0 ? Math.round((secs / totalAllSeconds) * 100) : 0;
      return { id: s.id, name: s.name, color: s.color || '#0d9488', secs, pct };
    }),
    ...(reviewAllSeconds > 0
      ? [
          {
            id: '__review__',
            name: 'Revisão',
            color: '#f59e0b',
            secs: reviewAllSeconds,
            pct: totalAllSeconds > 0 ? Math.round((reviewAllSeconds / totalAllSeconds) * 100) : 0,
          },
        ]
      : []),
  ].sort((a, b) => b.secs - a.secs);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Ciclo de Estudos</h1>
          <p className="text-sm text-muted-theme mt-1">
            Arraste para ordenar suas matérias, ajuste a carga horária e use o cronômetro ao vivo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetCycle}
            title="Zera as barras do ciclo atual sem apagar suas horas estudadas nem estatísticas"
            className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold transition"
          >
            <RotateCcw className="w-4 h-4 text-teal-600" />
            Reiniciar Ciclo
          </button>
          <button
            onClick={() => openRegisterModal()}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            Registrar Estudo Manual
          </button>
        </div>
      </div>

      {/* Top Row: Donut Refinado + Cronômetro */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="card-surface rounded-3xl p-5 sm:p-6 flex flex-col items-center">
          <div className="w-full flex items-center justify-between gap-2 mb-2">
            <h2 className="font-bold text-base">Distribuição do Ciclo</h2>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full subtle-surface text-muted-theme shrink-0">
              {subjects.length} matérias
            </span>
          </div>

          <div className="relative h-64 w-full max-w-[270px] mx-auto flex items-center justify-center">
            {(() => {
              const totalCycleSeconds = Math.max(1, totalCycleMinutes * 60);
              const studiedInRing = Math.min(totalCycleSeconds, cycleStudiedSeconds);
              const remainingInRing = Math.max(0, totalCycleSeconds - studiedInRing);
              const progressRingData = [
                { name: 'Estudado no ciclo', value: studiedInRing, color: '#0d9488' },
                { name: 'Restante da meta', value: remainingInRing, color: 'rgba(148, 163, 184, 0.22)' },
              ];
              return (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    {/* Anel externo: distribuição da meta por matéria */}
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      startAngle={90}
                      endAngle={-270}
                      innerRadius="72%"
                      outerRadius="95%"
                      paddingAngle={2.5}
                      cornerRadius={5}
                      stroke="none"
                    >
                      {donutData.map((entry, idx) => (
                        <Cell key={`sub-${idx}`} fill={entry.color} />
                      ))}
                    </Pie>
                    {/* Anel interno: progresso visual de horas estudadas vs meta do ciclo */}
                    <Pie
                      data={progressRingData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      startAngle={90}
                      endAngle={-270}
                      innerRadius="58%"
                      outerRadius="66%"
                      cornerRadius={6}
                      stroke="none"
                      isAnimationActive={false}
                    >
                      {progressRingData.map((entry, idx) => (
                        <Cell key={`prog-${idx}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<CycleTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              );
            })()}
            {/* Texto central dentro do gráfico */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <span className="text-[11px] font-semibold text-muted-theme leading-tight">
                Estudei
              </span>
              <span className="text-xl sm:text-2xl font-extrabold font-mono tracking-tight leading-tight mt-0.5">
                {formatDurationHMS(cycleStudiedSeconds)}
              </span>
              <span className="text-[11px] font-medium text-muted-theme mt-0.5">
                de {formatDurationHMS(totalCycleMinutes * 60)}
              </span>
            </div>
          </div>

          <div className="w-full mt-2 pt-3 border-t border-theme space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-theme font-medium">Neste ciclo (#{cycleNumber}):</span>
              <span className="font-extrabold text-teal-600">
                {formatDurationHMS(cycleStudiedSeconds)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-theme">Total histórico acumulado:</span>
              <span className="font-bold text-muted-theme">
                {formatDurationHMS(totalStudiedSeconds)}
              </span>
            </div>
          </div>
        </div>

        <div className="xl:col-span-2 card-surface rounded-3xl p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-bold text-lg mb-1">Cronômetro de Sessão</h2>
            <p className="text-sm text-muted-theme">
              Selecione qualquer matéria abaixo e clique em Estudar. Ao terminar, salve direto no seu histórico.
            </p>
          </div>

          <div className="my-6 flex flex-col sm:flex-row items-center justify-between gap-4 subtle-surface rounded-3xl p-6">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-theme">
                  Matéria ativa
                </p>
                {(stopwatch.subjectId === '__REVIEW_GENERAL__' || (activeReviewMode && stopwatch.subjectId === activeReviewMode.subjectId)) && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                    Modo Revisão
                  </span>
                )}
              </div>
              <p className="text-lg font-extrabold mt-0.5">
                {(stopwatch.subjectId === '__REVIEW_GENERAL__' || (activeReviewMode?.isGeneral && stopwatch.subjectId === activeReviewMode.subjectId))
                  ? 'Revisão Geral'
                  : subjects.find((s) => s.id === stopwatch.subjectId)?.name ||
                    'Nenhuma matéria selecionada'}
              </p>
            </div>
            <div className="text-4xl sm:text-5xl font-mono font-extrabold tracking-wider text-teal-600">
              {formatDurationHMS(stopwatch.elapsedSeconds)}
            </div>
            <div className="flex items-center gap-2.5">
              {stopwatch.subjectId && (
                <>
                  <button
                    onClick={() =>
                      stopwatch.running
                        ? pauseStopwatch()
                        : startStopwatch(stopwatch.subjectId!)
                    }
                    className="p-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm"
                  >
                    {stopwatch.running ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStopChoiceModal(true)}
                    className="px-4 py-3.5 rounded-2xl bg-rose-500/15 hover:bg-rose-600 text-rose-600 hover:text-white text-sm font-bold inline-flex items-center gap-1.5 transition"
                    title="Encerrar sessão (salvar ou descartar)"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    Parar
                  </button>
                  <button
                    onClick={() => {
                      if (stopwatch.subjectId === '__REVIEW_GENERAL__' || (activeReviewMode && stopwatch.subjectId === activeReviewMode.subjectId)) {
                        openReviewRegisterModal(true);
                      } else {
                        openRegisterModal(stopwatch.subjectId!, true);
                      }
                    }}
                    className="px-5 py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm"
                  >
                    <Save className="w-4 h-4" />
                    Finalizar & Salvar
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="space-y-3">
            {stopwatch.subjectId ? (
              <input
                value={stopwatch.quickNote || ''}
                onChange={(e) => setStopwatchNote(e.target.value)}
                placeholder="Nota rápida / ponto de parada durante a sessão (já preenche ao salvar)..."
                className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-xs"
              />
            ) : (
              <p className="text-xs text-muted-theme">
                Dica: atalho <strong>Alt + P</strong> pausa ou retoma o cronômetro de qualquer tela.
              </p>
            )}

            {/* Atalho: Revisão Geral (Cronômetro ou Registro Manual) */}
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  Revisão Geral (conta nas horas estudadas)
                </p>
                <p className="text-[11px] text-muted-theme mt-0.5">
                  {pendingDueReviews.length > 0
                    ? `${pendingDueReviews.length} revisão(ões) pendente(s) para hoje — inicie o cronômetro ou registre manualmente.`
                    : 'Inicie o cronômetro para revisar no geral ou registre uma revisão feita sem cronômetro.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openReviewRegisterModal(false)}
                  disabled={subjects.length === 0}
                  className="px-3.5 py-2 rounded-xl subtle-surface border border-amber-500/40 hover:border-amber-500 text-amber-700 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Registrar Revisão
                </button>
                <button
                  type="button"
                  onClick={startGeneralReviewStopwatch}
                  disabled={subjects.length === 0}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Começar Revisão
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Lista de Matérias com Controles Grandes e Confortáveis */}
      <div className="card-surface rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="font-bold text-lg">Ordem e Carga Horária das Matérias</h2>
            <p className="text-xs text-muted-theme">
              Arraste os cartões para reordenar e use os botões − / + para ajustar de 15 em 15 minutos.
            </p>
          </div>
          {subjects.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              {selectSubjectsMode && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSubIds((prev) =>
                        prev.length === subjects.length ? [] : subjects.map((s) => s.id)
                      )
                    }
                    className="px-3 py-1.5 rounded-xl subtle-surface border border-theme text-xs font-bold"
                  >
                    {selectedSubIds.length === subjects.length ? 'Desmarcar todas' : 'Selecionar todas'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedSubIds.length === 0}
                    onClick={async () => {
                      if (selectedSubIds.length === 0) return;
                      if (
                        !confirm(
                          `Excluir ${selectedSubIds.length} ${
                            selectedSubIds.length === 1 ? 'matéria selecionada' : 'matérias selecionadas'
                          } e seus tópicos? (Se quiser migrar grifos/vídeos antes, faça pelo Edital Verticalizado.)`
                        )
                      ) {
                        return;
                      }
                      await deleteSubjectsBatch(selectedSubIds);
                      setSelectedSubIds([]);
                      setSelectSubjectsMode(false);
                      notify('Matérias selecionadas excluídas!', 'success');
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir ({selectedSubIds.length})
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectSubjectsMode((v) => !v);
                  setSelectedSubIds([]);
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 transition ${
                  selectSubjectsMode
                    ? 'bg-rose-600 border-rose-600 text-white'
                    : 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {selectSubjectsMode ? 'Cancelar seleção' : 'Selecionar p/ excluir'}
              </button>
            </div>
          )}
        </div>

        <div className="space-y-3">
          {subjects.map((s, idx) => {
            const studiedForSubject = cycleLogs
              .filter((l) => l.subject_id === s.id)
              .reduce((a, b) => a + b.duration_seconds, 0);
            const targetSecs = (s.cycle_hours * 60 + s.cycle_minutes) * 60;
            const pct =
              targetSecs > 0 ? Math.min(100, Math.round((studiedForSubject / targetSecs) * 100)) : 0;

            const isDragging = draggedId === s.id;
            const isOver = dragOverId === s.id && draggedId !== s.id;
            const isStudyingThis = stopwatch.subjectId === s.id;
            const isLockedOther = Boolean(stopwatch.subjectId) && !isStudyingThis;

            return (
              <div
                key={s.id}
                draggable
                onDragStart={() => setDraggedId(s.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverId !== s.id) setDragOverId(s.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === s.id) setDragOverId(null);
                }}
                onDrop={async (e) => {
                  e.preventDefault();
                  if (draggedId && draggedId !== s.id) {
                    await moveSubject(draggedId, s.id);
                  }
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                className={`subtle-surface rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 cursor-grab active:cursor-grabbing transition-all ${
                  isDragging ? 'opacity-40 scale-[0.98]' : ''
                } ${isOver ? 'ring-2 ring-teal-500 bg-teal-500/10' : ''} ${
                  isStudyingThis
                    ? 'ring-2 ring-emerald-500 border-l-4 border-l-emerald-500 bg-emerald-500/12 shadow-md'
                    : isLockedOther
                    ? 'opacity-60'
                    : ''
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  {selectSubjectsMode ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedSubIds((prev) =>
                          prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                        );
                      }}
                      className={`w-6 h-6 rounded-lg flex items-center justify-center border-2 shrink-0 transition ${
                        selectedSubIds.includes(s.id)
                          ? 'bg-rose-600 border-rose-600 text-white'
                          : 'bg-white dark:bg-slate-800 border-rose-400'
                      }`}
                    >
                      {selectedSubIds.includes(s.id) && <Check className="w-4 h-4 stroke-[3]" />}
                    </button>
                  ) : (
                    <GripVertical className="w-5 h-5 text-muted-theme shrink-0" />
                  )}
                  <span
                    className="w-10 h-10 rounded-2xl text-white text-sm font-extrabold flex items-center justify-center shrink-0 shadow-xs"
                    style={{ backgroundColor: s.color }}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-base truncate">{s.name}</p>
                      {isStudyingThis && (
                        <span
                          className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full inline-flex items-center gap-1.5 shrink-0 ${
                            stopwatch.running
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              stopwatch.running ? 'bg-white animate-ping' : 'bg-amber-400'
                            }`}
                          />
                          {stopwatch.running ? 'Estudando agora' : 'Cronômetro pausado'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 mt-1.5">
                      <div className="w-36 h-2 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: s.color }}
                        />
                      </div>
                      <span className="text-xs font-medium text-muted-theme">
                        {formatDurationHM(studiedForSubject)} estudados ({pct}%)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Controles grandes de Tempo (- / +) + Botão Estudar */}
                <div className="flex items-center justify-between md:justify-end gap-3 flex-wrap">
                  <div className="flex items-center gap-1.5 card-surface rounded-2xl p-1.5 shadow-xs">
                    <button
                      type="button"
                      onClick={() => adjustSubjectTime(s.id, s.cycle_hours, s.cycle_minutes, -15)}
                      className="w-10 h-10 rounded-xl subtle-surface hover:bg-rose-500/15 hover:text-rose-600 flex items-center justify-center font-bold"
                      title="Diminuir 15 minutos"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <div className="px-3 text-center min-w-[82px]">
                      <p className="text-sm font-extrabold leading-none">
                        {s.cycle_hours}h {String(s.cycle_minutes).padStart(2, '0')}m
                      </p>
                      <p className="text-[10px] text-muted-theme mt-0.5">Meta</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => adjustSubjectTime(s.id, s.cycle_hours, s.cycle_minutes, 15)}
                      className="w-10 h-10 rounded-xl subtle-surface hover:bg-teal-500/15 hover:text-teal-600 flex items-center justify-center font-bold"
                      title="Aumentar 15 minutos"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex sm:hidden items-center gap-1.5">
                    <button
                      onClick={() => reorderSubject(s.id, 'up')}
                      disabled={idx === 0}
                      className="p-2.5 rounded-xl card-surface disabled:opacity-30"
                      title="Subir"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => reorderSubject(s.id, 'down')}
                      disabled={idx === subjects.length - 1}
                      className="p-2.5 rounded-xl card-surface disabled:opacity-30"
                      title="Descer"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                  </div>

                  {isStudyingThis ? (
                    <button
                      type="button"
                      onClick={() =>
                        stopwatch.running ? pauseStopwatch() : startStopwatch(s.id)
                      }
                      className="px-4 py-3 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-sm"
                      title={stopwatch.running ? 'Pausar estudo atual' : 'Retomar estudo atual'}
                    >
                      {stopwatch.running ? (
                        <>
                          <Pause className="w-4 h-4" />
                          Estudando...
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" />
                          Retomar
                        </>
                      )}
                    </button>
                  ) : isLockedOther ? (
                    <button
                      type="button"
                      disabled
                      title="Finalize ou pare o cronômetro atual para estudar outra matéria"
                      className="px-4 py-3 rounded-2xl card-surface border border-theme text-muted-theme text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 opacity-60 cursor-not-allowed"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      Bloqueada
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startStopwatch(s.id)}
                      className="px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      Estudar
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Últimos Estudos (apenas estudos e revisões, sem questões isoladas/simulados) */}
      {(() => {
        const isOnlyQuestionsOrQuiz = (l: {
          method?: string | null;
          duration_seconds?: number;
          questions_total?: number;
        }) => {
          const m = (l.method || '').toLowerCase().trim();
          if (
            m === 'questões' ||
            m === 'questoes' ||
            m.includes('questões de fora') ||
            m.includes('questoes de fora') ||
            m.includes('banco de questões') ||
            m.includes('banco de questoes') ||
            m.includes('questões de revisão') ||
            m.includes('questoes de revisao') ||
            m.includes('quiz') ||
            m.includes('simulado')
          ) {
            return true;
          }
          if ((l.duration_seconds || 0) === 0 && (l.questions_total || 0) > 0) {
            return true;
          }
          return false;
        };
        const parseReviewTopicsFromNotes = (notes?: string | null): string[] => {
          if (!notes) return [];
          const idx = notes.indexOf('topics:');
          if (idx === -1) return [];
          return notes
            .slice(idx + 7)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        };

        const toLocalISODate = (iso?: string | null): string | null => {
          if (!iso) return null;
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };

        const recentStudyLogs = studyLogs.filter((l) => !isOnlyQuestionsOrQuiz(l));
        const groupedSessions: GroupedStudySession[] = [];
        const sessionMap = new Map<string, GroupedStudySession>();

        for (const log of recentStudyLogs) {
          const isGeneralRev =
            isReviewLog(log) &&
            ((log.notes || '').startsWith('Revisão Geral') || (!log.topic_id && log.questions_total === 0));
          const key = isGeneralRev
            ? `rev__${log.id}`
            : `${log.study_date}__${log.subject_id}__${log.period || ''}__${log.method || ''}`;

          let session = sessionMap.get(key);
          if (!session) {
            session = {
              key,
              logs: [log],
              primaryLog: log,
              isGeneralRev,
              totalDurationSeconds: log.duration_seconds || 0,
              totalQuestions: log.questions_total || 0,
              totalCorrect: log.questions_correct || 0,
              topicIds: log.topic_id ? [log.topic_id] : [],
              stopPoint: log.stop_point || '',
            };
            sessionMap.set(key, session);
            groupedSessions.push(session);
          } else {
            session.logs.push(log);
            session.totalDurationSeconds += log.duration_seconds || 0;
            session.totalQuestions += log.questions_total || 0;
            session.totalCorrect += log.questions_correct || 0;
            if (log.topic_id && !session.topicIds.includes(log.topic_id)) {
              session.topicIds.push(log.topic_id);
            }
            if (!session.stopPoint && log.stop_point) {
              session.stopPoint = log.stop_point;
            }
          }
        }

        return (
      <div className="card-surface rounded-3xl p-6">
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 className="font-bold text-lg">Últimos Estudos Registrados</h2>
          <span className="text-[11px] font-semibold text-muted-theme">
            Estudos e revisões
          </span>
        </div>
        {groupedSessions.length === 0 ? (
          <p className="text-sm text-muted-theme">Nenhum estudo ou revisão registrado ainda.</p>
        ) : (
          <div className="space-y-2.5">
            {groupedSessions.slice(0, 15).map((session) => {
              const log = session.primaryLog;
              const s = subjects.find((sb) => sb.id === log.subject_id);
              const sessionTopics = session.topicIds
                .map((tid) => topics.find((tp) => tp.id === tid))
                .filter((tp): tp is NonNullable<typeof tp> => Boolean(tp));

              // Para Revisão Geral, resolve as matérias e tópicos revisados (salvos nas notas ou concluídos nas revisões da mesma data)
              const reviewedBySubject: {
                subjectId: string;
                subjectName: string;
                subjectColor: string;
                items: { topicId: string; title: string; intervalDays?: number }[];
              }[] = [];

              if (session.isGeneralRev) {
                const noteTopicIds = parseReviewTopicsFromNotes(log.notes);
                const logTs = Date.parse(log.created_at);
                const sameDayReviews = reviews.filter((r) => {
                  if (!r.completed) return false;
                  const localComp = toLocalISODate(r.completed_at);
                  const utcComp = r.completed_at ? r.completed_at.slice(0, 10) : null;
                  if (localComp === log.study_date || utcComp === log.study_date) return true;
                  if (!r.completed_at && r.due_date === log.study_date) return true;
                  return false;
                });

                const revCountSameDay = groupedSessions.filter(
                  (gs) => gs.isGeneralRev && gs.primaryLog.study_date === log.study_date
                ).length;

                let matchedReviews = sameDayReviews;
                if (revCountSameDay > 1 && !Number.isNaN(logTs)) {
                  const nearby = sameDayReviews.filter((r) => {
                    const rTs = r.completed_at ? Date.parse(r.completed_at) : NaN;
                    return !Number.isNaN(rTs) && Math.abs(rTs - logTs) <= 15 * 60 * 1000;
                  });
                  if (nearby.length > 0) matchedReviews = nearby;
                }

                const intervalByTopic = new Map<string, number>();
                for (const r of matchedReviews) {
                  if (!intervalByTopic.has(r.topic_id)) {
                    intervalByTopic.set(r.topic_id, r.interval_days);
                  }
                }

                const combinedTopicIds = Array.from(
                  new Set([
                    ...noteTopicIds,
                    ...matchedReviews.map((r) => r.topic_id),
                    ...session.topicIds,
                  ])
                );

                const bySub = new Map<string, { topicId: string; title: string; intervalDays?: number }[]>();
                for (const tid of combinedTopicIds) {
                  const tp = topics.find((t) => t.id === tid);
                  if (!tp) continue;
                  const arr = bySub.get(tp.subject_id) || [];
                  arr.push({
                    topicId: tp.id,
                    title: tp.title,
                    intervalDays: intervalByTopic.get(tp.id),
                  });
                  bySub.set(tp.subject_id, arr);
                }

                for (const [subId, items] of Array.from(bySub.entries())) {
                  const subObj = subjects.find((sb) => sb.id === subId);
                  reviewedBySubject.push({
                    subjectId: subId,
                    subjectName: subObj?.name || 'Matéria',
                    subjectColor: subObj?.color || '#d97706',
                    items,
                  });
                }
              }

              const showStopPoint =
                Boolean(session.stopPoint) &&
                !(session.isGeneralRev && session.stopPoint === 'Revisão Geral' && reviewedBySubject.length > 0);

              return (
                <div
                  key={session.key}
                  className="subtle-surface rounded-2xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`font-bold text-sm ${
                          session.isGeneralRev ? 'text-amber-600 dark:text-amber-400' : ''
                        }`}
                      >
                        {session.isGeneralRev ? 'Revisão' : s?.name || 'Matéria'}
                      </span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full card-surface font-medium">
                        {log.method}
                      </span>
                      <span className="text-xs text-muted-theme">
                        {formatDateBR(log.study_date)} • {log.period}
                      </span>
                    </div>
                    {!session.isGeneralRev && sessionTopics.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {sessionTopics.map((tp) => {
                          const isPartial = !tp.studied && Boolean(partialTopics[tp.id]);
                          return (
                            <span
                              key={tp.id}
                              className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg border ${
                                tp.studied
                                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-medium'
                                  : isPartial
                                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300 font-medium'
                                  : 'card-surface border-theme text-muted-theme'
                              }`}
                            >
                              {tp.studied ? '✓' : isPartial ? '◐' : '•'} {tp.title}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {session.isGeneralRev && reviewedBySubject.length > 0 && (
                      <div className="space-y-1.5 mt-2">
                        {reviewedBySubject.map((grp) => (
                          <div key={grp.subjectId} className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-foreground/90 mr-0.5">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: grp.subjectColor }}
                              />
                              {grp.subjectName}:
                            </span>
                            {grp.items.map((item) => (
                              <span
                                key={item.topicId}
                                className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-lg border bg-amber-500/10 border-amber-500/25 text-amber-800 dark:text-amber-300 font-medium"
                              >
                                {item.title}
                                {item.intervalDays ? (
                                  <span className="text-[10px] opacity-80 font-bold">
                                    D+{item.intervalDays}
                                  </span>
                                ) : null}
                              </span>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                    {showStopPoint && (
                      <p className="text-xs text-teal-600 font-medium mt-1.5">
                        Parada: {session.stopPoint}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right text-xs">
                      <p className="font-extrabold text-sm">{formatDurationHM(session.totalDurationSeconds)}</p>
                      {session.totalQuestions > 0 && (
                        <p className="text-muted-theme font-medium">
                          {session.totalCorrect}/{session.totalQuestions} q
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditSessionModal(session)}
                        title="Editar estudo"
                        aria-label="Editar estudo"
                        className="p-2 rounded-xl hover:bg-teal-500/15 text-muted-theme hover:text-teal-600 dark:hover:text-teal-400 transition"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSession(session)}
                        title="Excluir estudo"
                        aria-label="Excluir estudo"
                        className="p-2 rounded-xl hover:bg-rose-500/15 text-muted-theme hover:text-rose-500 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        );
      })()}

      {/* Estatísticas de Horas */}
      <div className="card-surface rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-base">Estatísticas de Horas</h2>
              <p className="text-xs text-muted-theme">
                Acompanhe seu tempo estudado por período e o total acumulado em cada matéria.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold px-3 py-1 rounded-full subtle-surface border border-theme text-muted-theme inline-flex items-center gap-1">
            <Clock className="w-3 h-3 text-teal-600" />
            Média 7d: {formatDurationHM(avgDaily7Seconds)}/dia
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="subtle-surface rounded-2xl p-4 border border-theme">
            <p className="text-[11px] font-semibold text-muted-theme">Hoje</p>
            <p className="text-xl font-extrabold text-teal-600 dark:text-teal-400 mt-0.5">
              {formatDurationHM(todaySeconds)}
            </p>
          </div>
          <div className="subtle-surface rounded-2xl p-4 border border-theme">
            <p className="text-[11px] font-semibold text-muted-theme">Últimos 7 dias</p>
            <p className="text-xl font-extrabold mt-0.5">{formatDurationHM(last7Seconds)}</p>
          </div>
          <div className="subtle-surface rounded-2xl p-4 border border-theme">
            <p className="text-[11px] font-semibold text-muted-theme">Últimos 30 dias</p>
            <p className="text-xl font-extrabold mt-0.5">{formatDurationHM(last30Seconds)}</p>
          </div>
          <div className="subtle-surface rounded-2xl p-4 border border-theme">
            <p className="text-[11px] font-semibold text-muted-theme">Total Geral</p>
            <p className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
              {formatDurationHM(totalAllSeconds)}
            </p>
          </div>
        </div>

        {hoursBySubject.length > 0 && (
          <div className="space-y-2.5">
            <p className="text-xs font-bold text-muted-theme">Horas acumuladas por matéria</p>
            <div className="space-y-2">
              {hoursBySubject.map((item) => (
                <div key={item.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                      />
                      <span className="font-semibold truncate">{item.name}</span>
                    </div>
                    <span className="font-bold shrink-0">
                      {formatDurationHM(item.secs)}{' '}
                      <span className="text-muted-theme font-normal">({item.pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full subtle-surface overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(item.secs > 0 ? 3 : 0, item.pct)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Modal Registrar Estudo */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="card-surface w-full max-w-lg rounded-3xl p-6 shadow-2xl animate-pop-in">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold">Registrar Estudo</h2>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStudy} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-muted-theme mb-1">Matéria</label>
                <select
                  value={modalSubjectId}
                  onChange={(e) => {
                    setModalSubjectId(e.target.value);
                    setModalSelectedTopicIds([]);
                  }}
                  className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const targetDay = modalDate || todayISO();
                const isMarkedTargetDay = (t: (typeof subjectTopics)[number]) =>
                  (t.studied && t.studied_at?.slice(0, 10) === targetDay) ||
                  (!t.studied && partialTopics[t.id]?.updatedAt?.slice(0, 10) === targetDay);

                const markedTodayAll = subjectTopics.filter(isMarkedTargetDay);
                const markedTodayIdSet = new Set(markedTodayAll.map((t) => t.id));
                const unstudiedRest = subjectTopics.filter((t) => !t.studied && !markedTodayIdSet.has(t.id));
                const studiedBefore = subjectTopics.filter((t) => t.studied && !markedTodayIdSet.has(t.id));
                const baseOrdered = [...markedTodayAll, ...unstudiedRest, ...studiedBefore];
                const searchQ = modalTopicSearch.trim().toLowerCase();
                const orderedList = searchQ
                  ? baseOrdered.filter((t) => t.title.toLowerCase().includes(searchQ))
                  : baseOrdered;

                const nextTwoIds = unstudiedRest
                  .filter((t) => !t.title.trim().startsWith('↳'))
                  .slice(0, 2)
                  .map((t) => t.id);

                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-xs font-semibold text-muted-theme">
                        Tópicos estudados nesta sessão ({modalSelectedTopicIds.length} selecionado
                        {modalSelectedTopicIds.length === 1 ? '' : 's'})
                        {modalMethod === 'Questões' && (
                          <span className="ml-1.5 text-[10px] font-bold text-teal-600 dark:text-teal-400">
                            · Opcional p/ Questões
                          </span>
                        )}
                      </label>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        {modalSelectedTopicIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setModalSelectedTopicIds([])}
                            className="text-[11px] font-semibold text-muted-theme hover:text-rose-500 hover:underline"
                          >
                            Limpar (geral)
                          </button>
                        )}
                        {markedTodayAll.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setModalSelectedTopicIds(markedTodayAll.map((t) => t.id))}
                            className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            Marcados hoje ({markedTodayAll.length})
                          </button>
                        )}
                        {nextTwoIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setModalSelectedTopicIds(nextTwoIds)}
                            className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline"
                          >
                            Próximos {nextTwoIds.length} da Agenda
                          </button>
                        )}
                      </div>
                    </div>

                    {baseOrdered.length > 6 && (
                      <input
                        type="text"
                        value={modalTopicSearch}
                        onChange={(e) => setModalTopicSearch(e.target.value)}
                        placeholder="Filtrar tópico (inclui já marcados no Edital)..."
                        className="w-full rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs"
                      />
                    )}

                    {orderedList.length === 0 ? (
                      <p className="text-xs text-muted-theme subtle-surface rounded-xl px-3 py-2">
                        {baseOrdered.length === 0
                          ? 'Nenhum tópico cadastrado nesta matéria ainda.'
                          : 'Nenhum tópico encontrado com esse filtro.'}
                      </p>
                    ) : (
                      <div className="max-h-52 overflow-y-auto rounded-2xl subtle-surface border border-theme p-2 space-y-1">
                        {orderedList.map((t) => {
                          const isChecked = modalSelectedTopicIds.includes(t.id);
                          const isPlannedToday = nextTwoIds.includes(t.id);
                          const isTodayMarked = markedTodayIdSet.has(t.id);
                          const isPartial = !t.studied && Boolean(partialTopics[t.id]);
                          return (
                            <label
                              key={t.id}
                              className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl cursor-pointer text-xs transition ${
                                isChecked
                                  ? 'bg-teal-500/15 font-bold'
                                  : isTodayMarked
                                  ? 'bg-emerald-500/[0.07] hover:bg-emerald-500/12'
                                  : 'hover:bg-black/5 dark:hover:bg-white/5'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() =>
                                  setModalSelectedTopicIds((prev) =>
                                    prev.includes(t.id)
                                      ? prev.filter((id) => id !== t.id)
                                      : [...prev, t.id]
                                  )
                                }
                                className="rounded accent-teal-600 shrink-0"
                              />
                              <span className={`flex-1 truncate ${t.title.trim().startsWith('↳') ? 'pl-3 text-muted-theme' : ''} ${t.studied && !isTodayMarked ? 'opacity-75' : ''}`}>
                                {t.title}
                              </span>
                              {isTodayMarked && t.studied && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                                  Marcado hoje ✓
                                </span>
                              )}
                              {isPartial && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                                  ◐ Parcial
                                </span>
                              )}
                              {isPlannedToday && !isPartial && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-600/15 text-teal-700 dark:text-teal-300 shrink-0">
                                  Previsto
                                </span>
                              )}
                              {t.studied && !isTodayMarked && (
                                <span className="text-[10px] font-semibold text-emerald-600 shrink-0">
                                  Já estudado ✓
                                </span>
                              )}
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {modalSelectedTopicIds.length > 0 && (
                      <div className="rounded-xl subtle-surface border border-theme p-2.5 space-y-2">
                        <p className="text-[11px] font-bold text-muted-theme">
                          O estudo {modalSelectedTopicIds.length === 1 ? 'deste tópico' : 'destes tópicos'} foi completo ou parcial?
                        </p>
                        <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
                          <button
                            type="button"
                            onClick={() => setTopicCompletionMode('complete')}
                            className={`px-2 py-1.5 rounded-lg border transition ${
                              topicCompletionMode === 'complete'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'card-surface border-theme text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            ✓ Completo
                          </button>
                          <button
                            type="button"
                            onClick={() => setTopicCompletionMode('partial')}
                            className={`px-2 py-1.5 rounded-lg border transition ${
                              topicCompletionMode === 'partial'
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'card-surface border-theme text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            ◐ Parcial
                          </button>
                          <button
                            type="button"
                            onClick={() => setTopicCompletionMode('none')}
                            className={`px-2 py-1.5 rounded-lg border transition ${
                              topicCompletionMode === 'none'
                                ? 'bg-slate-700 text-white border-slate-700'
                                : 'card-surface border-theme text-muted-theme'
                            }`}
                          >
                            Não alterar
                          </button>
                        </div>
                        {topicCompletionMode === 'partial' && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-300">
                            Ficará marcado como <strong>Parcial (◐)</strong> no Edital com o texto preenchido em <strong>Onde parou</strong> abaixo.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs text-muted-theme mb-1">Horas</label>
                  <input
                    type="number"
                    min={0}
                    value={modalHours}
                    onChange={(e) => setModalHours(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted-theme mb-1">Minutos</label>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    value={modalMinutes}
                    onChange={(e) => setModalMinutes(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-muted-theme mb-1">Data</label>
                  <input
                    type="date"
                    value={modalDate}
                    onChange={(e) => setModalDate(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted-theme mb-1">Período</label>
                  <select
                    value={modalPeriod}
                    onChange={(e) => setModalPeriod(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  >
                    <option>Manhã</option>
                    <option>Tarde</option>
                    <option>Noite</option>
                    <option>Madrugada</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-muted-theme mb-1">Método de Estudo</label>
                  <select
                    value={modalMethod}
                    onChange={(e) => setModalMethod(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  >
                    <option>PDF + Questões</option>
                    <option>Videoaula</option>
                    <option>Lei Seca</option>
                    <option>Questões</option>
                    <option>Revisão / Grifos</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-muted-theme mb-1">Total de Exercícios</label>
                  <input
                    type="number"
                    min={0}
                    value={modalTotalQ}
                    onChange={(e) => setModalTotalQ(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-muted-theme mb-1">Número de Acertos</label>
                  <input
                    type="number"
                    min={0}
                    value={modalCorrectQ}
                    onChange={(e) => setModalCorrectQ(e.target.value)}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-muted-theme mb-1">
                  Ponto de Parada ({modalStopPoint.length}/500)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={modalStopPoint}
                  onChange={(e) => setModalStopPoint(e.target.value)}
                  placeholder="Ex: Aula 03, página 28, parei em Atos Administrativos..."
                  className="w-full rounded-2xl subtle-surface border border-theme p-3 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 rounded-2xl subtle-surface text-sm font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold"
                >
                  {saving ? 'Salvando...' : 'Salvar Sessão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Registrar Revisão (Lista de matérias com Qtd/Acertos + Tópicos recolhidos) */}
      {showReviewModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => void handleSaveReviewSession(e)}
            onClick={(e) => e.stopPropagation()}
            className="card-surface rounded-3xl p-5 max-w-xl w-full max-h-[90vh] flex flex-col gap-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base leading-tight">Registrar Revisão</h3>
                  <p className="text-[11px] text-muted-theme">
                    {revFromStopwatch ? 'Tempo puxado do cronômetro' : 'Registro manual · entra nas estatísticas'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="p-1.5 rounded-xl subtle-surface text-muted-theme hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 shrink-0">
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Horas</label>
                <input
                  type="number"
                  min={0}
                  max={24}
                  value={revHours}
                  onChange={(e) => setRevHours(e.target.value)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Minutos</label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={revMinutes}
                  onChange={(e) => setRevMinutes(e.target.value)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">Data</label>
                <input
                  type="date"
                  value={revDate}
                  onChange={(e) => setRevDate(e.target.value)}
                  className="w-full rounded-xl subtle-surface border border-theme px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
            </div>

            <div className="shrink-0">
              <label className="block text-[11px] font-bold text-muted-theme mb-1">
                Observação (opcional)
              </label>
              <input
                type="text"
                value={revNote}
                onChange={(e) => setRevNote(e.target.value)}
                placeholder="Ex: Revisão D+1/D+7, Flashcards, Caderno de Erros..."
                className="w-full rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs"
              />
            </div>

            {/* Lista de Matérias com Revisões Programadas do Dia (+ outras matérias escondidas opcionalmente) */}
            {(() => {
              const targetDate = revDate || todayISO();
              const dueReviews = reviews.filter((r) => {
                if (!r.completed && r.due_date <= targetDate) return true;
                if (r.completed && r.due_date === targetDate) return true;
                if (r.completed && r.completed_at && r.completed_at.slice(0, 10) === targetDate) return true;
                return false;
              });
              const dueBySubject = new Map<string, typeof dueReviews>();
              for (const r of dueReviews) {
                const arr = dueBySubject.get(r.subject_id) || [];
                arr.push(r);
                dueBySubject.set(r.subject_id, arr);
              }
              const dueSubjects = subjects.filter((s) => (dueBySubject.get(s.id)?.length || 0) > 0);
              const otherSubjects = subjects.filter((s) => (dueBySubject.get(s.id)?.length || 0) === 0);

              const renderSubjectRow = (sub: (typeof subjects)[number], subDueReviews: typeof dueReviews) => {
                const subTopics = topics.filter((t) => t.subject_id === sub.id);
                const isOpen = !!revExpandedSubjects[sub.id];
                const ss = revSubjectStats[sub.id] || { total: '', correct: '' };
                const topicTotals = subTopics.reduce(
                  (acc, tp) => {
                    const ts = revTopicStats[tp.id];
                    const tq = Math.max(0, Number(ts?.total) || 0);
                    const tc = Math.min(tq, Math.max(0, Number(ts?.correct) || 0));
                    return { total: acc.total + tq, correct: acc.correct + tc };
                  },
                  { total: 0, correct: 0 }
                );
                const hasTopicEntries = topicTotals.total > 0;

                return (
                  <div key={sub.id} className="rounded-xl subtle-surface border border-theme/70 p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        {subTopics.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setRevExpandedSubjects((prev) => ({ ...prev, [sub.id]: !isOpen }))
                            }
                            className="p-0.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-muted-theme shrink-0"
                            title={isOpen ? 'Recolher tópicos' : 'Expandir para registrar por tópico'}
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : (
                          <span className="w-4 shrink-0" />
                        )}
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: sub.color || '#0d9488' }}
                        />
                        <span className="text-xs font-semibold truncate">{sub.name}</span>
                        {subDueReviews.length > 0 && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                            {subDueReviews.length} {subDueReviews.length === 1 ? 'revisão' : 'revisões'}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min={0}
                          disabled={hasTopicEntries}
                          value={hasTopicEntries ? String(topicTotals.total) : ss.total}
                          onChange={(e) =>
                            setRevSubjectStats((prev) => ({
                              ...prev,
                              [sub.id]: { total: e.target.value, correct: prev[sub.id]?.correct || '' },
                            }))
                          }
                          placeholder="0"
                          className="w-16 text-center rounded-lg card-surface border border-theme px-2 py-1 text-xs font-bold disabled:opacity-60"
                        />
                        <input
                          type="number"
                          min={0}
                          disabled={hasTopicEntries}
                          value={hasTopicEntries ? String(topicTotals.correct) : ss.correct}
                          onChange={(e) =>
                            setRevSubjectStats((prev) => ({
                              ...prev,
                              [sub.id]: { total: prev[sub.id]?.total || '', correct: e.target.value },
                            }))
                          }
                          placeholder="0"
                          className="w-16 text-center rounded-lg card-surface border border-theme px-2 py-1 text-xs font-bold disabled:opacity-60"
                        />
                      </div>
                    </div>

                    {/* Checkzinhos das revisões programadas desta matéria */}
                    {subDueReviews.length > 0 && (
                      <div className="pl-5 pt-1 border-t border-theme/50 space-y-1">
                        {subDueReviews.map((r) => {
                          const tp = topics.find((t) => t.id === r.topic_id);
                          const alreadyDone = Boolean(r.completed);
                          const checked = alreadyDone || revCheckedReviewIds.includes(r.id);
                          const isOverdue = !alreadyDone && r.due_date < targetDate;
                          return (
                            <label
                              key={r.id}
                              className={`flex items-center gap-2 rounded-lg px-2 py-1 transition text-[11px] ${
                                alreadyDone
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 opacity-85 cursor-default'
                                  : checked
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 cursor-pointer'
                                  : 'hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={alreadyDone}
                                onChange={() => {
                                  if (alreadyDone) return;
                                  setRevCheckedReviewIds((prev) =>
                                    prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                                  );
                                }}
                                className="rounded accent-emerald-600 shrink-0"
                              />
                              <span className={`truncate flex-1 ${checked ? 'line-through opacity-80' : 'font-medium'}`}>
                                {tp?.title || 'Tópico'}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-teal-500/12 text-teal-700 dark:text-teal-300 shrink-0">
                                D+{r.interval_days}
                              </span>
                              {alreadyDone ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                                  Concluída ✓
                                </span>
                              ) : isOverdue ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-rose-500/12 text-rose-600 dark:text-rose-300 shrink-0">
                                  Atrasada
                                </span>
                              ) : null}
                            </label>
                          );
                        })}
                      </div>
                    )}

                    {isOpen && subTopics.length > 0 && (
                      <div className="pl-5 pt-1.5 border-t border-theme/50 space-y-1">
                        {subTopics.map((tp) => {
                          const ts = revTopicStats[tp.id] || { total: '', correct: '' };
                          return (
                            <div key={tp.id} className="flex items-center justify-between gap-2">
                              <span className="text-[11px] text-muted-theme truncate flex-1">
                                {tp.title}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <input
                                  type="number"
                                  min={0}
                                  value={ts.total}
                                  onChange={(e) =>
                                    setRevTopicStats((prev) => ({
                                      ...prev,
                                      [tp.id]: { total: e.target.value, correct: prev[tp.id]?.correct || '' },
                                    }))
                                  }
                                  placeholder="0"
                                  className="w-16 text-center rounded-lg card-surface border border-theme px-2 py-0.5 text-[11px] font-bold"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  value={ts.correct}
                                  onChange={(e) =>
                                    setRevTopicStats((prev) => ({
                                      ...prev,
                                      [tp.id]: { total: prev[tp.id]?.total || '', correct: e.target.value },
                                    }))
                                  }
                                  placeholder="0"
                                  className="w-16 text-center rounded-lg card-surface border border-theme px-2 py-0.5 text-[11px] font-bold"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              };

              return (
                <div className="flex-1 min-h-0 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-muted-theme px-1">
                    <span>
                      {dueSubjects.length > 0
                        ? `Revisões programadas do dia (${dueReviews.length}) · marque o ✓ para concluir`
                        : 'Nenhuma revisão programada para esta data'}
                    </span>
                    <div className="flex items-center gap-2 pr-1">
                      <span className="w-16 text-center">Feitas</span>
                      <span className="w-16 text-center">Acertos</span>
                    </div>
                  </div>

                  <div className="overflow-y-auto space-y-1.5 pr-1 max-h-[40vh]">
                    {dueSubjects.map((sub) => renderSubjectRow(sub, dueBySubject.get(sub.id) || []))}

                    {otherSubjects.length > 0 && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => setRevShowOtherSubjects((prev) => !prev)}
                          className="w-full py-1.5 px-3 rounded-xl border border-dashed border-theme text-[11px] font-bold text-muted-theme hover:text-foreground hover:border-teal-500/50 transition flex items-center justify-center gap-1.5"
                        >
                          {revShowOtherSubjects ? (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              Ocultar outras matérias ({otherSubjects.length})
                            </>
                          ) : (
                            <>
                              <ChevronRight className="w-3.5 h-3.5" />
                              Mostrar outras matérias ({otherSubjects.length})
                            </>
                          )}
                        </button>
                      </div>
                    )}

                    {revShowOtherSubjects &&
                      otherSubjects.map((sub) => renderSubjectRow(sub, []))}
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 pt-2 border-t border-theme shrink-0">
              <button
                type="button"
                onClick={() => setShowReviewModal(false)}
                className="px-4 py-2 rounded-xl subtle-surface text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingRev}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                {savingRev && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Salvar Revisão
              </button>
            </div>
          </form>
        </div>
      )}
      {editingSession && (() => {
        const editSubjectTopics = topics.filter((t) => t.subject_id === editSubjectId);
        const searchTerm = editTopicSearch.trim().toLowerCase();
        const filteredPickerTopics = searchTerm
          ? editSubjectTopics.filter((t) => t.title.toLowerCase().includes(searchTerm))
          : editSubjectTopics;
        const selectedTopicObjs = editSelectedTopicIds
          .map((tid) => editSubjectTopics.find((t) => t.id === tid))
          .filter((tp): tp is NonNullable<typeof tp> => Boolean(tp));
        const standardPeriods = ['Manhã', 'Tarde', 'Noite', 'Madrugada'];
        const periodOptions = standardPeriods.includes(editPeriod)
          ? standardPeriods
          : [editPeriod, ...standardPeriods];
        const standardMethods = ['PDF + Questões', 'Videoaula', 'Lei Seca', 'Questões', 'Revisão / Grifos'];
        const methodOptions = standardMethods.includes(editMethod)
          ? standardMethods
          : [editMethod, ...standardMethods];

        const applyStatusToAll = (status: 'complete' | 'partial' | 'unmark') => {
          const next: Record<string, 'complete' | 'partial' | 'unmark'> = {};
          for (const tid of editSelectedTopicIds) {
            next[tid] = status;
          }
          setEditTopicStatuses(next);
        };

        const toggleEditTopic = (tid: string) => {
          setEditSelectedTopicIds((prev) => {
            if (prev.includes(tid)) {
              return prev.filter((id) => id !== tid);
            }
            setEditTopicStatuses((st) => ({
              ...st,
              [tid]: st[tid] || getCurrentTopicStatus(tid) || 'complete',
            }));
            return [...prev, tid];
          });
        };

        return (
          <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
            <form
              onSubmit={handleSaveEditedSession}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-[#0f172a] border border-theme w-full max-w-xl rounded-3xl p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto animate-pop-in"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">Editar Estudo Registrado</h2>
                  <p className="text-xs text-muted-theme">
                    Altere o tempo da matéria e o status (completo/parcial) de cada tópico ou de todos de uma vez.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setEditingSession(null)}
                  className="p-2 rounded-xl subtle-surface hover:opacity-80 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-muted-theme mb-1">Matéria</label>
                  <select
                    value={editSubjectId}
                    onChange={(e) => {
                      setEditSubjectId(e.target.value);
                      setEditSelectedTopicIds([]);
                      setEditTopicStatuses({});
                    }}
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm font-medium"
                  >
                    {subjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Tempo total do estudo da matéria (sem separar por tópico) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-muted-theme mb-1">Horas (matéria)</label>
                    <input
                      type="number"
                      min={0}
                      value={editHours}
                      onChange={(e) => setEditHours(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-muted-theme mb-1">Minutos</label>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={editMinutes}
                      onChange={(e) => setEditMinutes(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm font-bold"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-muted-theme mb-1">Data</label>
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                    />
                  </div>
                </div>

                {/* Tópicos estudados nesta sessão — editar individualmente ou todos de uma vez */}
                <div className="rounded-2xl subtle-surface border border-theme p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs font-bold">
                      Tópicos estudados ({selectedTopicObjs.length})
                    </p>
                    <button
                      type="button"
                      onClick={() => setEditShowTopicPicker((prev) => !prev)}
                      className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline"
                    >
                      {editShowTopicPicker ? 'Fechar lista de tópicos' : '+ Adicionar / remover tópicos'}
                    </button>
                  </div>

                  {selectedTopicObjs.length > 0 && (
                    <>
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className="text-[11px] font-semibold text-muted-theme mr-1">
                          Todos de uma vez:
                        </span>
                        <button
                          type="button"
                          onClick={() => applyStatusToAll('complete')}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white transition"
                        >
                          ✓ Todos Completos
                        </button>
                        <button
                          type="button"
                          onClick={() => applyStatusToAll('partial')}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500 text-amber-700 dark:text-amber-300 hover:text-white transition"
                        >
                          ◐ Todos Parciais
                        </button>
                        <button
                          type="button"
                          onClick={() => applyStatusToAll('unmark')}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-500/12 hover:bg-rose-600 text-rose-600 dark:text-rose-300 hover:text-white transition"
                        >
                          Não estudados
                        </button>
                      </div>

                      <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                        {selectedTopicObjs.map((tp) => {
                          const st = editTopicStatuses[tp.id] || 'complete';
                          return (
                            <div
                              key={tp.id}
                              className="card-surface rounded-xl border border-theme px-2.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                            >
                              <span className="text-xs font-medium truncate flex-1" title={tp.title}>
                                {tp.title}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditTopicStatuses((prev) => ({ ...prev, [tp.id]: 'complete' }))
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                                    st === 'complete'
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'subtle-surface border-theme text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  ✓ Completo
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditTopicStatuses((prev) => ({ ...prev, [tp.id]: 'partial' }))
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                                    st === 'partial'
                                      ? 'bg-amber-500 text-white border-amber-500'
                                      : 'subtle-surface border-theme text-amber-700 dark:text-amber-300'
                                  }`}
                                >
                                  ◐ Parcial
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditTopicStatuses((prev) => ({ ...prev, [tp.id]: 'unmark' }))
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition ${
                                    st === 'unmark'
                                      ? 'bg-rose-600 text-white border-rose-600'
                                      : 'subtle-surface border-theme text-muted-theme'
                                  }`}
                                >
                                  Não estudado
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleEditTopic(tp.id)}
                                  title="Remover tópico deste estudo"
                                  className="p-1 rounded-lg text-muted-theme hover:text-rose-500 hover:bg-rose-500/10"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {selectedTopicObjs.length === 0 && !editShowTopicPicker && (
                    <p className="text-[11px] text-muted-theme">
                      Estudo geral da matéria (nenhum tópico específico vinculado). Clique em <strong>+ Adicionar / remover tópicos</strong> se quiser vincular tópicos do Edital.
                    </p>
                  )}

                  {editShowTopicPicker && (
                    <div className="pt-2 border-t border-theme space-y-2">
                      {editSubjectTopics.length > 6 && (
                        <input
                          type="text"
                          value={editTopicSearch}
                          onChange={(e) => setEditTopicSearch(e.target.value)}
                          placeholder="Filtrar tópico da matéria..."
                          className="w-full rounded-xl card-surface border border-theme px-3 py-1.5 text-xs"
                        />
                      )}
                      <div className="max-h-44 overflow-y-auto rounded-xl card-surface border border-theme p-1.5 space-y-1">
                        {filteredPickerTopics.length === 0 ? (
                          <p className="text-xs text-muted-theme px-2 py-1.5">
                            Nenhum tópico encontrado nesta matéria.
                          </p>
                        ) : (
                          filteredPickerTopics.map((tp) => {
                            const checked = editSelectedTopicIds.includes(tp.id);
                            return (
                              <label
                                key={tp.id}
                                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer text-xs transition ${
                                  checked ? 'bg-teal-500/15 font-bold' : 'hover:bg-black/5 dark:hover:bg-white/5'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleEditTopic(tp.id)}
                                  className="rounded accent-teal-600 shrink-0"
                                />
                                <span className="flex-1 truncate">{tp.title}</span>
                                {tp.studied && (
                                  <span className="text-[10px] text-emerald-600 font-bold shrink-0">✓</span>
                                )}
                                {!tp.studied && partialTopics[tp.id] && (
                                  <span className="text-[10px] text-amber-600 font-bold shrink-0">◐</span>
                                )}
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-muted-theme mb-1">Período</label>
                    <select
                      value={editPeriod}
                      onChange={(e) => setEditPeriod(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                    >
                      {periodOptions.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-muted-theme mb-1">Método de Estudo</label>
                    <select
                      value={editMethod}
                      onChange={(e) => setEditMethod(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                    >
                      {methodOptions.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-muted-theme mb-1">Total de Exercícios</label>
                    <input
                      type="number"
                      min={0}
                      value={editTotalQ}
                      onChange={(e) => setEditTotalQ(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-muted-theme mb-1">Número de Acertos</label>
                    <input
                      type="number"
                      min={0}
                      value={editCorrectQ}
                      onChange={(e) => setEditCorrectQ(e.target.value)}
                      className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-muted-theme mb-1">
                    Ponto de Parada ({editStopPoint.length}/500)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={editStopPoint}
                    onChange={(e) => setEditStopPoint(e.target.value)}
                    placeholder="Ex: PDF aula 03 pág. 42, art. 5º CF..."
                    className="w-full rounded-2xl subtle-surface border border-theme px-3 py-2 text-sm resize-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-theme">
                <button
                  type="button"
                  onClick={() => setEditingSession(null)}
                  className="px-4 py-2.5 rounded-2xl subtle-surface text-xs font-bold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                >
                  {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  Salvar Alterações
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {showStopChoiceModal && stopwatch.subjectId && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className="card-surface w-full max-w-md rounded-3xl p-6 space-y-4 shadow-2xl animate-pop-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Encerrar cronômetro?</h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setShowStopChoiceModal(false)}
                className="p-1.5 rounded-xl subtle-surface hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-muted-theme leading-relaxed">
              Você tem <strong>{formatDurationHMS(stopwatch.elapsedSeconds)}</strong> registrados. Deseja salvar este estudo ou descartar a sessão?
            </p>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowStopChoiceModal(false);
                  if (stopwatch.subjectId === '__REVIEW_GENERAL__' || (activeReviewMode && stopwatch.subjectId === activeReviewMode.subjectId)) {
                    openReviewRegisterModal(true);
                  } else {
                    openRegisterModal(stopwatch.subjectId!, true);
                  }
                }}
                className="w-full py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold text-left transition"
              >
                💾 Salvar estudo
              </button>
              <button
                type="button"
                onClick={() => {
                  clearReviewModeFlag();
                  resetStopwatch();
                  setShowStopChoiceModal(false);
                  notify('Sessão descartada e cronômetro zerado.', 'info');
                }}
                className="w-full py-3 px-4 rounded-2xl bg-rose-500/15 hover:bg-rose-600 text-rose-600 hover:text-white text-sm font-bold text-left transition"
              >
                🗑️ Descartar sessão sem salvar
              </button>
              <button
                type="button"
                onClick={() => setShowStopChoiceModal(false)}
                className="w-full py-2.5 px-4 rounded-2xl subtle-surface text-sm font-semibold"
              >
                Continuar estudando
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
