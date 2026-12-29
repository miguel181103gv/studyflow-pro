'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useProfile } from '@/components/ProfileProvider';
import { CLOUD_SYNC_EVENT } from '@/lib/cloudSync';
import { getStudyMode } from '@/lib/studyModes';
import {
  calcAccuracy,
  daysBetween,
  formatDateBR,
  formatDurationHM,
  formatDurationHMS,
  getGreeting,
  todayISO,
  addDaysISO,
} from '@/lib/utils';
import {
  Clock,
  Target,
  CheckCircle2,
  Flame,
  Play,
  Pause,
  ArrowRight,
  Layers,
  Calendar,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Pencil,
  Sparkles,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

export default function DashboardPage() {
  const {
    userEmail,
    userDisplayName,
    profile,
    subjects,
    topics,
    studyLogs,
    reviews,
    errors,
    flashcards,
    stopwatch,
    startStopwatch,
    pauseStopwatch,
    resetStopwatch,
    completeReview,
  } = useProfile();

  const today = todayISO();
  const studyMode = getStudyMode(profile);
  const [showRaioX, setShowRaioX] = useState(false);
  const [showConsistency, setShowConsistency] = useState(false);
  const [showAllPlanReviews, setShowAllPlanReviews] = useState(false);
  const [chartSubjectFilter, setChartSubjectFilter] = useState('');
  const [chartDaysFilter, setChartDaysFilter] = useState<number | 'ALL' | 'CUSTOM'>(7);
  const [chartCustomStart, setChartCustomStart] = useState(() => addDaysISO(todayISO(), -6));
  const [chartCustomEnd, setChartCustomEnd] = useState(() => todayISO());
  const [selectedDayISO, setSelectedDayISO] = useState<string | null>(null);
  const [agendaItems, setAgendaItems] = useState<
    { id: string; date: string; text: string; done: boolean; kind?: string }[]
  >([]);
  const [agendaStoreRaw, setAgendaStoreRaw] = useState<{
    activePlanId?: string | null;
    plans?: {
      id: string;
      name: string;
      subjectIds: string[];
      dailyHoursByDow: Record<number, number>;
      blockMinutes: number;
      dailyReviewMinutes?: number;
      subjectsPerDay?: number;
      accountForStudied?: boolean;
      followCycle?: boolean;
      startDate: string;
      completedBlockIds?: string[];
      ignoredSyncedBlockIds?: string[];
      movedOverrides?: Record<string, string>;
    }[];
  } | null>(null);
  const [cycleResetAt, setCycleResetAt] = useState<string | null>(null);

  useEffect(() => {
    if (!profile?.id) return;
    try {
      const raw = localStorage.getItem(`sf_agenda_plans_v2_${profile.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const list: { id: string; date: string; text: string; done: boolean; kind?: string }[] = [];
        if (Array.isArray(parsed?.assessments)) {
          parsed.assessments.forEach((a: { id: string; date: string; title: string; subjectName?: string; done?: boolean; kind?: string }) => {
            list.push({
              id: a.id,
              date: a.date,
              text: a.subjectName ? `${a.title} (${a.subjectName})` : a.title,
              done: Boolean(a.done),
              kind: a.kind || 'Prova',
            });
          });
        }
        if (Array.isArray(parsed?.notes)) {
          parsed.notes.forEach((n: { id: string; date: string; text: string; done?: boolean; kind?: string }) => {
            list.push({
              id: n.id,
              date: n.date,
              text: n.text,
              done: Boolean(n.done),
              kind: n.kind || 'Tarefa',
            });
          });
        }
        setAgendaItems(list);
        setAgendaStoreRaw(parsed);
      } else {
        setAgendaStoreRaw(null);
      }
      const rawCycle = localStorage.getItem(`sf_cycle_reset_${profile.id}`);
      if (rawCycle) {
        const parsedCycle = JSON.parse(rawCycle);
        setCycleResetAt(parsedCycle?.resetAt || null);
      } else {
        setCycleResetAt(null);
      }
    } catch {
      // ignore
    }
  }, [profile?.id]);

  useEffect(() => {
    if (!profile?.id) return;
    const onCycleSync = (e: Event) => {
      const detail = (e as CustomEvent<{ key?: string }>).detail;
      if (detail?.key && detail.key !== 'cycle-reset') return;
      try {
        const rawCycle = localStorage.getItem(`sf_cycle_reset_${profile.id}`);
        if (rawCycle) {
          const parsedCycle = JSON.parse(rawCycle);
          setCycleResetAt(parsedCycle?.resetAt || null);
        } else {
          setCycleResetAt(null);
        }
      } catch {
        // ignore
      }
    };
    window.addEventListener(CLOUD_SYNC_EVENT, onCycleSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onCycleSync);
  }, [profile?.id]);

  const upcomingAgendaTasks = agendaItems
    .filter((n) => !n.done && n.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

  // 1. Métricas de HOJE
  const todaySeconds = studyLogs
    .filter((l) => l.study_date === today)
    .reduce((acc, l) => acc + l.duration_seconds, 0);
  const dailyGoalHours = profile?.daily_hours_goal || 4;

  // 2. Métricas NESTA SEMANA (últimos 7 dias)
  const weekStart = addDaysISO(today, -6);
  const weekLogs = studyLogs.filter((l) => l.study_date >= weekStart);
  const weekQuestions = weekLogs.reduce((a, b) => a + b.questions_total, 0);
  const weekCorrect = weekLogs.reduce((a, b) => a + b.questions_correct, 0);
  const weekAccuracy = calcAccuracy(weekCorrect, weekQuestions);

  // 3. Progresso do Edital
  const studiedTopicsCount = topics.filter((t) => t.studied).length;
  const editalProgress = topics.length
    ? Math.round((studiedTopicsCount / topics.length) * 100)
    : 0;

  // 4. Pendências de Hoje
  const overdueReviews = reviews.filter((r) => !r.completed && r.due_date < today);
  const dueReviews = reviews.filter((r) => !r.completed && r.due_date <= today);
  const dueFlashcards = flashcards.filter((c) => c.due_date <= today);

  const daysToExam = profile?.exam_date ? daysBetween(today, profile.exam_date) : null;
  const isNewUser = studyLogs.length === 0 && studiedTopicsCount === 0;

  // Próximo estudo recomendado (1º Agenda de hoje/próximo dia -> 2º Progresso atual do Ciclo)
  const activeStudySubject = stopwatch.subjectId
    ? subjects.find((s) => s.id === stopwatch.subjectId)
    : null;

  const recommendedStudy = (() => {
    if (subjects.length === 0) return null;
    const isMain = (title: string) => !title.trim().startsWith('↳');

    // Mapa de sessões REAIS do Ciclo de Estudos por (data + matéria)
    // Exclui Quiz, Questões de Fora, Revisão e Simulado em todas as datas e soma a duração por (data + matéria)
    const loggedSecByDateSub: Record<string, number> = {};
    for (const l of studyLogs) {
      if (!l.subject_id || !l.study_date) continue;
      const pLower = (l.period || '').trim().toLowerCase();
      const mLower = (l.method || '').trim().toLowerCase();
      if (
        pLower === 'quiz' ||
        pLower === 'revisão' ||
        pLower === 'revisao' ||
        pLower === 'simulado' ||
        pLower === 'manual' ||
        mLower.includes('quiz') ||
        mLower.includes('questões de fora') ||
        mLower.includes('questoes de fora') ||
        mLower.includes('revisão') ||
        mLower.includes('revisao') ||
        mLower.includes('simulado') ||
        l.notes === 'Revisão Geral'
      ) {
        continue;
      }
      const k = `${l.study_date}__${l.subject_id}`;
      loggedSecByDateSub[k] = (loggedSecByDateSub[k] || 0) + (l.duration_seconds || 0);
    }
    const loggedByDateSub: Record<string, number> = {};
    for (const [k, secs] of Object.entries(loggedSecByDateSub)) {
      if (secs >= 300) loggedByDateSub[k] = 1;
    }

    // 1. Tenta pegar o próximo bloco pendente da Agenda ativa
    const plans = agendaStoreRaw?.plans || [];
    const activePlan =
      plans.find((p) => p.id === agendaStoreRaw?.activePlanId) || plans[0] || null;

    if (activePlan) {
      const baseOrd = activePlan.followCycle
        ? subjects
        : (activePlan.subjectIds
            .map((id) => subjects.find((s) => s.id === id))
            .filter(Boolean) as typeof subjects);
      const skipStudied = activePlan.accountForStudied !== false;
      const filteredOrd = skipStudied
        ? baseOrd.filter((sub) => {
            const mt = topics.filter((t) => t.subject_id === sub.id && isMain(t.title));
            return mt.length === 0 || mt.some((t) => !t.studied);
          })
        : baseOrd;
      const ordSubs = filteredOrd.length > 0 ? filteredOrd : baseOrd;

      if (ordSubs.length > 0) {
        const completedSet = new Set(activePlan.completedBlockIds || []);
        const ignoredSyncedSet = new Set(activePlan.ignoredSyncedBlockIds || []);
        const overrides = activePlan.movedOverrides || {};
        const genStart = activePlan.startDate || today;
        const usedLogs: Record<string, number> = {};
        const fixedPerDay = Number(activePlan.subjectsPerDay || 0);
        const blocks: { id: string; date: string; subjectId: string; minutes: number; done: boolean }[] = [];

        const isDone = (id: string, finalDate: string, subjectId: string) => {
          if (completedSet.has(id)) return true;
          if (ignoredSyncedSet.has(id)) return false;
          const k = `${finalDate}__${subjectId}`;
          const avail = loggedByDateSub[k] || 0;
          const used = usedLogs[k] || 0;
          if (used < avail) {
            usedLogs[k] = used + 1;
            return true;
          }
          return false;
        };

        const parseD = (iso: string) => {
          const [y, m, d] = iso.split('-').map(Number);
          return new Date(y, (m || 1) - 1, d || 1);
        };

        if (activePlan.followCycle) {
          const resetPool = () => ordSubs.map((s) => Math.max(30, s.cycle_hours * 60 + s.cycle_minutes));
          let pool = resetPool();
          let cursorIdx = 0;
          for (let dayOffset = 0; dayOffset < 21; dayOffset++) {
            const iso = addDaysISO(genStart, dayOffset);
            const dow = parseD(iso).getDay();
            const hours = Number(activePlan.dailyHoursByDow?.[dow] || 0);
            if (hours <= 0) continue;
            let availMin = Math.max(30, Math.round(hours * 60 - (activePlan.dailyReviewMinutes || 0)));
            const slots = fixedPerDay > 0 ? fixedPerDay : Math.max(1, Math.round(availMin / (activePlan.blockMinutes || 90)));
            const cap = Math.max(30, Math.round(availMin / slots));
            const usedToday = new Set<number>();
            for (let b = 0; b < slots && availMin >= 20; b++) {
              if (pool.every((m) => m <= 0)) pool = resetPool();
              let chosen = -1;
              for (let st = 0; st < ordSubs.length; st++) {
                const idx = (cursorIdx + st) % ordSubs.length;
                if (pool[idx] > 0 && !usedToday.has(idx)) {
                  chosen = idx;
                  break;
                }
              }
              if (chosen === -1) {
                for (let st = 0; st < ordSubs.length; st++) {
                  const idx = (cursorIdx + st) % ordSubs.length;
                  if (pool[idx] > 0) {
                    chosen = idx;
                    break;
                  }
                }
              }
              if (chosen === -1) break;
              const sub = ordSubs[chosen];
              const remSlots = slots - b;
              const ideal = Math.max(25, Math.round(availMin / remSlots));
              let slice = Math.min(Math.min(availMin, Math.max(cap, ideal)), pool[chosen]);
              if (slice < 25 && availMin >= 30) slice = Math.min(availMin, 30);
              const id = `${activePlan.id}-${iso}-${b}`;
              const finalDate = overrides[id] || iso;
              blocks.push({ id, date: finalDate, subjectId: sub.id, minutes: slice, done: isDone(id, finalDate, sub.id) });
              availMin -= slice;
              pool[chosen] = Math.max(0, pool[chosen] - slice);
              usedToday.add(chosen);
              cursorIdx = (chosen + 1) % ordSubs.length;
            }
          }
        } else {
          let sIdx = 0;
          for (let dayOffset = 0; dayOffset < 21; dayOffset++) {
            const iso = addDaysISO(genStart, dayOffset);
            const dow = parseD(iso).getDay();
            const hours = Number(activePlan.dailyHoursByDow?.[dow] || 0);
            if (hours <= 0) continue;
            const netMin = Math.max(30, hours * 60 - (activePlan.dailyReviewMinutes || 0));
            const count = fixedPerDay > 0 ? fixedPerDay : Math.max(1, Math.round(netMin / (activePlan.blockMinutes || 90)));
            const perMin = fixedPerDay > 0 ? Math.max(20, Math.round(netMin / count)) : activePlan.blockMinutes || 90;
            for (let b = 0; b < count; b++) {
              const sub = ordSubs[sIdx % ordSubs.length];
              sIdx++;
              const id = `${activePlan.id}-${iso}-${b}`;
              const finalDate = overrides[id] || iso;
              blocks.push({ id, date: finalDate, subjectId: sub.id, minutes: perMin, done: isDone(id, finalDate, sub.id) });
            }
          }
        }

        const todayBlocksResolved = blocks
          .filter((b) => b.date === today)
          .map((b) => {
            const subObj = subjects.find((s) => s.id === b.subjectId);
            if (!subObj) return null;
            const nextTopics = topics
              .filter((t) => t.subject_id === subObj.id && !t.studied && isMain(t.title))
              .slice(0, 2);
            return {
              id: b.id,
              subject: subObj,
              minutes: b.minutes,
              done: b.done,
              plannedTopics: nextTopics,
            };
          })
          .filter((x): x is NonNullable<typeof x> => Boolean(x));

        const nextBlk =
          blocks.find((b) => !b.done && b.date === today) ||
          blocks.filter((b) => !b.done && b.date > today).sort((a, b) => a.date.localeCompare(b.date))[0];
        if (nextBlk) {
          const subObj = subjects.find((s) => s.id === nextBlk.subjectId);
          if (subObj) {
            const nextTopics = topics
              .filter((t) => t.subject_id === subObj.id && !t.studied && isMain(t.title))
              .slice(0, 2)
              .map((t) => t.title);
            return {
              subject: subObj,
              badge:
                nextBlk.date === today
                  ? 'Próximo da Agenda de hoje'
                  : `Próximo da Agenda (${formatDateBR(nextBlk.date).slice(0, 5)})`,
              minutes: nextBlk.minutes,
              plannedTopics: nextTopics,
              todayBlocks: todayBlocksResolved,
            };
          }
        }
      }
    }

    // 2. Fallback: próxima matéria pendente no Ciclo de Estudos atual (exclui horas de revisão)
    const resetLocalDate = cycleResetAt
      ? (() => {
          const d = new Date(cycleResetAt);
          if (Number.isNaN(d.getTime())) return null;
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        })()
      : null;
    const cycleLogs = (cycleResetAt
      ? studyLogs.filter((l) => {
          if (resetLocalDate && l.study_date && l.study_date < resetLocalDate) return false;
          return l.created_at >= cycleResetAt;
        })
      : studyLogs
    ).filter((l) => {
      const m = (l.method || '').toLowerCase();
      const p = (l.period || '').toLowerCase();
      return !m.includes('revis') && p !== 'revisão' && p !== 'revisao' && l.notes !== 'Revisão Geral';
    });
    const nextInCycle =
      subjects.find((s) => {
        const studiedSecs = cycleLogs
          .filter((l) => l.subject_id === s.id)
          .reduce((acc, l) => acc + l.duration_seconds, 0);
        const targetSecs = (s.cycle_hours * 60 + s.cycle_minutes) * 60;
        return studiedSecs < targetSecs;
      }) || subjects[0];

    const nextTopics = topics
      .filter((t) => t.subject_id === nextInCycle.id && !t.studied && isMain(t.title))
      .slice(0, 2)
      .map((t) => t.title);

    return {
      subject: nextInCycle,
      badge: 'Próximo estudo do ciclo',
      minutes: nextInCycle.cycle_hours * 60 + nextInCycle.cycle_minutes,
      plannedTopics: nextTopics,
      todayBlocks: [
        {
          id: `cycle-today-${nextInCycle.id}`,
          subject: nextInCycle,
          minutes: nextInCycle.cycle_hours * 60 + nextInCycle.cycle_minutes,
          done: false,
          plannedTopics: topics
            .filter((t) => t.subject_id === nextInCycle.id && !t.studied && isMain(t.title))
            .slice(0, 2),
        },
      ],
    };
  })();

  const nextStudySubject = recommendedStudy?.subject;
  const lastLogForNext = nextStudySubject
    ? studyLogs.find((l) => l.subject_id === nextStudySubject.id)
    : undefined;

  // Tendência por período (com filtro por data e matéria)
  const subjectFilteredLogs = studyLogs.filter(
    (l) => !chartSubjectFilter || l.subject_id === chartSubjectFilter
  );

  const chartData = (() => {
    if (chartDaysFilter === 'CUSTOM') {
      const s = chartCustomStart <= chartCustomEnd ? chartCustomStart : chartCustomEnd;
      const e = chartCustomStart <= chartCustomEnd ? chartCustomEnd : chartCustomStart;
      const days: string[] = [];
      let cur = s;
      for (let guard = 0; guard < 180 && cur <= e; guard++) {
        days.push(cur);
        cur = addDaysISO(cur, 1);
      }
      if (days.length > 31) {
        const months = Array.from(new Set(days.map((d) => d.slice(0, 7)))).sort();
        return months.map((ym) => {
          const monthLogs = subjectFilteredLogs.filter(
            (l) => l.study_date >= s && l.study_date <= e && l.study_date.startsWith(ym)
          );
          const qTotal = monthLogs.reduce((a, b) => a + b.questions_total, 0);
          const qCorrect = monthLogs.reduce((a, b) => a + b.questions_correct, 0);
          const secs = monthLogs.reduce((a, b) => a + b.duration_seconds, 0);
          const [y, m] = ym.split('-');
          return {
            iso: ym,
            day: `${m}/${y.slice(2)}`,
            fullLabel: `Mês ${m}/${y}`,
            Acertos: qCorrect,
            Erros: Math.max(0, qTotal - qCorrect),
            total: qTotal,
            secs,
          };
        });
      }
      return days.map((iso) => {
        const dayLogs = subjectFilteredLogs.filter((l) => l.study_date === iso);
        const qTotal = dayLogs.reduce((a, b) => a + b.questions_total, 0);
        const qCorrect = dayLogs.reduce((a, b) => a + b.questions_correct, 0);
        const secs = dayLogs.reduce((a, b) => a + b.duration_seconds, 0);
        return {
          iso,
          day: formatDateBR(iso).slice(0, 5),
          fullLabel: `Dia ${formatDateBR(iso)}`,
          Acertos: qCorrect,
          Erros: Math.max(0, qTotal - qCorrect),
          total: qTotal,
          secs,
        };
      });
    }

    if (chartDaysFilter === 'ALL') {
      const dateSet = Array.from(
        new Set(
          subjectFilteredLogs
            .filter((l) => l.questions_total > 0)
            .map((l) => l.study_date)
        )
      ).sort();

      if (dateSet.length === 0) {
        return [
          {
            iso: today,
            day: formatDateBR(today).slice(0, 5),
            fullLabel: `Dia ${formatDateBR(today)}`,
            Acertos: 0,
            Erros: 0,
            total: 0,
            secs: 0,
          },
        ];
      }

      if (dateSet.length > 31) {
        const months = Array.from(new Set(dateSet.map((d) => d.slice(0, 7)))).sort();
        return months.map((ym) => {
          const monthLogs = subjectFilteredLogs.filter((l) => l.study_date.startsWith(ym));
          const qTotal = monthLogs.reduce((a, b) => a + b.questions_total, 0);
          const qCorrect = monthLogs.reduce((a, b) => a + b.questions_correct, 0);
          const secs = monthLogs.reduce((a, b) => a + b.duration_seconds, 0);
          const [y, m] = ym.split('-');
          return {
            iso: ym,
            day: `${m}/${y.slice(2)}`,
            fullLabel: `Mês ${m}/${y}`,
            Acertos: qCorrect,
            Erros: Math.max(0, qTotal - qCorrect),
            total: qTotal,
            secs,
          };
        });
      }

      return dateSet.map((iso) => {
        const dayLogs = subjectFilteredLogs.filter((l) => l.study_date === iso);
        const qTotal = dayLogs.reduce((a, b) => a + b.questions_total, 0);
        const qCorrect = dayLogs.reduce((a, b) => a + b.questions_correct, 0);
        const secs = dayLogs.reduce((a, b) => a + b.duration_seconds, 0);
        return {
          iso,
          day: formatDateBR(iso).slice(0, 5),
          fullLabel: `Dia ${formatDateBR(iso)}`,
          Acertos: qCorrect,
          Erros: Math.max(0, qTotal - qCorrect),
          total: qTotal,
          secs,
        };
      });
    }

    return Array.from({ length: chartDaysFilter }, (_, i) => {
      const iso = addDaysISO(today, i - (chartDaysFilter - 1));
      const dayLogs = subjectFilteredLogs.filter((l) => l.study_date === iso);
      const qTotal = dayLogs.reduce((a, b) => a + b.questions_total, 0);
      const qCorrect = dayLogs.reduce((a, b) => a + b.questions_correct, 0);
      const secs = dayLogs.reduce((a, b) => a + b.duration_seconds, 0);
      return {
        iso,
        day: formatDateBR(iso).slice(0, 5),
        fullLabel: `Dia ${formatDateBR(iso)}`,
        Acertos: qCorrect,
        Erros: Math.max(0, qTotal - qCorrect),
        total: qTotal,
        secs,
      };
    });
  })();

  const inspectedDay = selectedDayISO
    ? chartData.find((d) => d.iso === selectedDayISO)
    : null;

  const periodTotals =
    chartDaysFilter === 'ALL'
      ? subjectFilteredLogs.reduce(
          (acc, l) => {
            const qCorrect = l.questions_correct;
            const qWrong = Math.max(0, l.questions_total - l.questions_correct);
            return {
              correct: acc.correct + qCorrect,
              wrong: acc.wrong + qWrong,
              total: acc.total + l.questions_total,
              secs: acc.secs + l.duration_seconds,
            };
          },
          { correct: 0, wrong: 0, total: 0, secs: 0 }
        )
      : chartData.reduce(
          (acc, d) => ({
            correct: acc.correct + d.Acertos,
            wrong: acc.wrong + d.Erros,
            total: acc.total + d.total,
            secs: acc.secs + d.secs,
          }),
          { correct: 0, wrong: 0, total: 0, secs: 0 }
        );

  const summaryStats = inspectedDay
    ? {
        correct: inspectedDay.Acertos,
        wrong: inspectedDay.Erros,
        total: inspectedDay.total,
        secs: inspectedDay.secs,
        label: inspectedDay.fullLabel,
      }
    : {
        ...periodTotals,
        label:
          chartDaysFilter === 'ALL'
            ? 'Todo o período'
            : chartDaysFilter === 'CUSTOM'
              ? `${formatDateBR(chartCustomStart)} a ${formatDateBR(chartCustomEnd)}`
              : chartDaysFilter === 1
                ? 'Hoje'
                : `Últimos ${chartDaysFilter} dias`,
      };
  const summaryAccuracy =
    summaryStats.total > 0 ? calcAccuracy(summaryStats.correct, summaryStats.total) : 0;

  const donutData =
    summaryStats.total > 0
      ? [
          { name: 'Acertos', value: summaryStats.correct, color: '#0d9488' },
          { name: 'Erradas', value: summaryStats.wrong, color: '#f43f5e' },
        ]
      : [{ name: 'Sem questões', value: 1, color: 'rgba(148, 163, 184, 0.2)' }];

  // Prioridades explicadas ("O que está mais em risco?")
  const targetAcc = profile?.target_accuracy || 80;
  const explainedPriorities = subjects
    .map((s) => {
      const sLogs = studyLogs.filter((l) => l.subject_id === s.id);
      const q = sLogs.reduce((a, b) => a + b.questions_total, 0);
      const c = sLogs.reduce((a, b) => a + b.questions_correct, 0);
      const acc = q > 0 ? calcAccuracy(c, q) : null;
      const errCount = errors.filter((e) => e.subject_id === s.id).length;
      const overdueSubRev = overdueReviews.filter((r) => r.subject_id === s.id).length;

      const reasons: string[] = [];
      let riskScore = 0;

      if (errCount > 0) {
        reasons.push(`${errCount} erro(s) no caderno`);
        riskScore += errCount * 15;
      }
      if (acc !== null && acc < targetAcc) {
        reasons.push(`${acc}% de acerto (abaixo da meta de ${targetAcc}%)`);
        riskScore += targetAcc - acc;
      }
      if (overdueSubRev > 0) {
        reasons.push(`${overdueSubRev} revisão(ões) atrasada(s)`);
        riskScore += overdueSubRev * 20;
      }

      return { subject: s, reasons, riskScore };
    })
    .filter((item) => item.riskScore > 0)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 3);

  // Constância 30 dias (da esquerda para a direita a partir do início dos estudos ou janela de 30 dias)
  const studyDateSet = new Set(studyLogs.map((l) => l.study_date));
  const windowMinISO = addDaysISO(today, -29);
  const recentStudyDates = Array.from(studyDateSet)
    .filter((d) => d >= windowMinISO && d <= today)
    .sort();
  const consistencyStartISO =
    recentStudyDates.length > 0 ? recentStudyDates[0] : today;
  const last30Days = Array.from({ length: 30 }, (_, i) => {
    const iso = addDaysISO(consistencyStartISO, i);
    return { iso, studied: studyDateSet.has(iso), isFuture: iso > today };
  });
  let streakDays = 0;
  let cursorDate = studyDateSet.has(today) ? today : addDaysISO(today, -1);
  while (studyDateSet.has(cursorDate) && streakDays < 365) {
    streakDays++;
    cursorDate = addDaysISO(cursorDate, -1);
  }

  return (
    <div className="space-y-6">
      {/* 1. CONCURSO ATIVO + TEMPO ATÉ A PROVA + RAIO-X RECOLHÍVEL */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-muted-theme mb-1">
              {(() => {
                try {
                  const [y, m, d] = today.split('-').map(Number);
                  return new Intl.DateTimeFormat('pt-BR', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })
                    .format(new Date(y, m - 1, d))
                    .toUpperCase();
                } catch {
                  return formatDateBR(today);
                }
              })()}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {getGreeting()}{userDisplayName ? `, ${userDisplayName}` : userEmail ? `, ${userEmail.split('@')[0].replace(/[0-9._-]+/g, ' ').trim().split(' ')[0].replace(/^./, (c) => c.toUpperCase())}` : ''}
            </h1>
            <p className="text-sm text-muted-theme mt-0.5">
              <strong>{profile?.name}</strong>
              {profile?.role_title ? ` · ${profile.role_title}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3.5 py-2 rounded-2xl card-surface font-bold">
              {daysToExam !== null
                ? daysToExam >= 0
                  ? `🎯 Prova em ${daysToExam} dias (${formatDateBR(profile?.exam_date)})`
                  : '🎯 Prova realizada'
                : '🎯 Data da prova não definida'}
            </span>
            {studyMode.hasSalaryRaioX && (
              <button
                onClick={() => setShowRaioX((v) => !v)}
                className="px-3.5 py-2 rounded-2xl subtle-surface border border-theme font-bold inline-flex items-center gap-1.5"
              >
                Raio-X do concurso
                {showRaioX ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
            <Link
              href={`/p/${profile?.id}/config`}
              className="p-2 rounded-2xl subtle-surface border border-theme text-muted-theme hover:text-teal-600"
              title="Editar dados do edital e data da prova"
            >
              <Pencil className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Cartão Recolhível Raio-X (sem competir com o estudo de hoje) */}
        {studyMode.hasSalaryRaioX && showRaioX && (
          <div className="card-surface rounded-3xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs animate-fade-in-up">
            <div>
              <p className="text-muted-theme font-semibold">Salário base</p>
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 mt-0.5">
                {profile?.salary_base || 'Não informado'}
              </p>
            </div>
            <div>
              <p className="text-muted-theme font-semibold">Vale-alimentação</p>
              <p className="text-sm font-bold text-teal-700 dark:text-teal-300 mt-0.5">
                {profile?.vale_alimentacao || 'Não informado'}
              </p>
            </div>
            <div>
              <p className="text-muted-theme font-semibold">Jornada</p>
              <p className="text-sm font-bold mt-0.5">{profile?.workload || 'Não informada'}</p>
            </div>
            <div>
              <p className="text-muted-theme font-semibold">Status & Benefícios</p>
              <p className="text-xs font-medium mt-0.5">
                {profile?.status_text || 'Em preparação'}
                {profile?.extras ? ` · ${profile.extras}` : ''}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* PRIMEIRO ACESSO: AÇÃO INICIAL CLARA SEM CARTÕES VAZIOS */}
      {isNewUser && (
        <div className="card-surface rounded-3xl p-6 border-l-4 border-l-teal-600 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-base font-bold flex items-center gap-2 text-teal-700 dark:text-teal-300">
                <Sparkles className="w-4 h-4" />
                Seu espaço está pronto. Vamos organizar seu primeiro estudo?
              </p>
              <p className="text-xs text-muted-theme mt-0.5">
                Você pode adicionar matérias agora ou planejar sua primeira sessão.
              </p>
            </div>
            <Link href={`/p/${profile?.id}/onboarding`} className="text-xs font-semibold text-teal-600 hover:underline shrink-0">
              Assistente guiado →
            </Link>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link
              href={`/p/${profile?.id}/estudos`}
              className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
            >
              Adicionar matéria
            </Link>
            <Link
              href={`/p/${profile?.id}/agenda`}
              className="px-4 py-2.5 rounded-xl subtle-surface border border-theme hover:opacity-85 text-xs font-semibold"
            >
              Planejar primeira sessão
            </Link>
            {nextStudySubject && (
              <button
                onClick={() => startStopwatch(nextStudySubject.id)}
                className="px-4 py-2.5 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-semibold text-teal-700 dark:text-teal-300"
              >
                Iniciar agora ({nextStudySubject.name})
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. AÇÃO DE ESTUDO PARA AGORA (NO CENTRO, SEM CONCORRÊNCIA) */}
      <div className="rounded-3xl bg-gradient-to-r from-teal-700 to-emerald-700 text-white p-4 sm:p-5 shadow-lg">
        {activeStudySubject ? (
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <span className="inline-block text-xs font-bold px-3 py-1 rounded-full bg-white/20">
                {stopwatch.running ? '⏱️ Estudo em andamento' : '⏸️ Estudo pausado'}
              </span>
              <h2 className="text-2xl font-extrabold">{activeStudySubject.name}</h2>
              <p className="text-sm text-emerald-100 font-mono font-bold">
                Sessão atual: {formatDurationHMS(stopwatch.elapsedSeconds)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                onClick={() =>
                  stopwatch.running
                    ? pauseStopwatch()
                    : startStopwatch(activeStudySubject.id, stopwatch.topicId)
                }
                className="px-6 py-3.5 rounded-2xl bg-white text-teal-900 hover:bg-emerald-50 text-sm font-extrabold inline-flex items-center gap-2 shadow-md"
              >
                {stopwatch.running ? (
                  <>
                    <Pause className="w-4 h-4" />
                    Pausar estudo
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    Retomar estudo
                  </>
                )}
              </button>
              <Link
                href={`/p/${profile?.id}/ciclo`}
                className="px-5 py-3.5 rounded-2xl bg-black/25 hover:bg-black/35 text-white text-sm font-bold"
              >
                Encerrar e salvar
              </Link>
              <button
                type="button"
                onClick={() => {
                  if (
                    stopwatch.elapsedSeconds > 15 &&
                    !window.confirm('Parar e descartar esta sessão sem salvar?')
                  ) {
                    return;
                  }
                  resetStopwatch();
                }}
                className="px-4 py-3.5 rounded-2xl bg-rose-500/30 hover:bg-rose-600 text-white text-sm font-bold transition"
                title="Parar e descartar esta sessão"
              >
                Parar
              </button>
            </div>
          </div>
        ) : (
          nextStudySubject && (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <span className="inline-block text-xs font-bold px-3 py-1 rounded-full bg-white/20">
                  {recommendedStudy?.badge || 'Próximo estudo do ciclo'}
                </span>
                <h2 className="text-2xl font-extrabold">{nextStudySubject.name}</h2>
                <p className="text-sm text-emerald-100">
                  Sessão: {Math.floor((recommendedStudy?.minutes || 90) / 60)}h
                  {String((recommendedStudy?.minutes || 90) % 60).padStart(2, '0')}m
                  {lastLogForNext?.stop_point
                    ? ` · Último ponto: ${lastLogForNext.stop_point}`
                    : ''}
                </p>
                {recommendedStudy?.plannedTopics && recommendedStudy.plannedTopics.length > 0 && (
                  <p className="text-xs text-emerald-50/90 line-clamp-1">
                    Tópicos previstos: {recommendedStudy.plannedTopics.join(' · ')}
                  </p>
                )}
              </div>
              <button
                onClick={() => startStopwatch(nextStudySubject.id)}
                className="px-6 py-3.5 rounded-2xl bg-white text-teal-900 hover:bg-emerald-50 text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md shrink-0"
              >
                <Play className="w-4 h-4 fill-current" />
                {lastLogForNext ? 'Continuar estudo' : 'Iniciar estudo'}
              </button>
            </div>
          )
        )}
      </div>

      {/* 3. PAINEL CENTRAL COMPACTO: PLANO DE HOJE (ESQUERDA) + ESTATÍSTICAS & DESEMPENHO (DIREITA) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-4 space-y-4">
      {(() => {
        const totalTopicsAll = topics.length;
        const studiedTopicsAll = topics.filter((t) => t.studied).length;
        const editalPct =
          totalTopicsAll > 0 ? Math.round((studiedTopicsAll / totalTopicsAll) * 100) : 0;
        const allSecs = studyLogs.reduce((a, b) => a + b.duration_seconds, 0);
        const allQ = studyLogs.reduce((a, b) => a + b.questions_total, 0);
        const allC = studyLogs.reduce((a, b) => a + b.questions_correct, 0);
        const allAcc = allQ > 0 ? calcAccuracy(allC, allQ) : null;
        const masteredCount = topics.filter((t) => {
          if (!t.studied) return false;
          const tLogs = studyLogs.filter((l) => l.topic_id === t.id);
          const tq = tLogs.reduce((a, b) => a + b.questions_total, 0);
          const tc = tLogs.reduce((a, b) => a + b.questions_correct, 0);
          return tq >= 5 && calcAccuracy(tc, tq) >= targetAcc;
        }).length;
        const dominioPct =
          totalTopicsAll > 0 ? Math.round((masteredCount / totalTopicsAll) * 100) : 0;

        const todayBlocks = recommendedStudy?.todayBlocks || [];
        const todayManualTasks = agendaItems.filter((it) => it.date === today);
        const visibleReviews = showAllPlanReviews ? dueReviews : dueReviews.slice(0, 3);
        const hiddenReviewsCount = Math.max(0, dueReviews.length - 3);

        const totalPlanActivities =
          dueReviews.length + todayBlocks.length + todayManualTasks.length + (dueFlashcards.length > 0 ? 1 : 0);
        const completedPlanActivities =
          todayBlocks.filter((b) => b.done).length + todayManualTasks.filter((t) => t.done).length;
        const totalPlanMinutes =
          todayBlocks.reduce((acc, b) => acc + (b.minutes || 0), 0) +
          (dueReviews.length > 0 ? Math.min(45, dueReviews.length * 10) : 0);
        const planTimeLabel =
          totalPlanMinutes >= 60
            ? `${Math.floor(totalPlanMinutes / 60)}h${totalPlanMinutes % 60 > 0 ? ` ${totalPlanMinutes % 60}m` : ''}`
            : `${totalPlanMinutes} min`;

        return (
          <>
            {/* Faixa Compacta de Progresso do Edital */}
            <div className="card-surface rounded-2xl p-4 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold text-muted-theme truncate">
                    Edital — {profile?.name || 'Seu Plano'}
                  </p>
                  <span className="text-[11px] font-semibold text-muted-theme shrink-0">
                    {studiedTopicsAll}/{totalTopicsAll} tópicos
                  </span>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl font-extrabold tracking-tight leading-none">
                    {editalPct}%
                  </span>
                  <div className="h-2 flex-1 rounded-full subtle-surface overflow-hidden flex">
                    <div
                      className="h-full bg-teal-600 transition-all"
                      style={{ width: `${dominioPct}%` }}
                      title={`Domínio: ${dominioPct}%`}
                    />
                    <div
                      className="h-full bg-teal-400/50 transition-all"
                      style={{ width: `${Math.max(0, editalPct - dominioPct)}%` }}
                      title={`Vistos: ${editalPct}%`}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-theme/70 text-center">
                <div>
                  <p className="text-xs font-extrabold leading-tight">
                    {formatDurationHM(allSecs)}
                  </p>
                  <p className="text-[10px] text-muted-theme">estudo</p>
                </div>
                <div className="border-x border-theme/70 px-1">
                  <p className="text-xs font-extrabold leading-tight">
                    {allAcc !== null ? `${allAcc}%` : '—'}
                  </p>
                  <p className="text-[10px] text-muted-theme">acertos</p>
                </div>
                <div>
                  <p className="text-xs font-extrabold leading-tight">{dominioPct}%</p>
                  <p className="text-[10px] text-muted-theme">domínio</p>
                </div>
              </div>
            </div>

            {/* Cartão Compacto "Seu plano de hoje" */}
            <div className="card-surface rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold tracking-tight">Seu plano de hoje</h2>
                <span className="text-[11px] font-semibold text-muted-theme shrink-0">
                  {completedPlanActivities}/{totalPlanActivities}
                  {totalPlanMinutes > 0 ? ` · ${planTimeLabel}` : ''}
                </span>
              </div>

              {totalPlanActivities === 0 ? (
                <p className="text-xs text-muted-theme py-1">
                  Nenhuma pendência ou bloco agendado para hoje — aproveite para adiantar na Agenda ou seguir o Ciclo!
                </p>
              ) : (
                <div className="relative pl-5 space-y-2.5 before:content-[''] before:absolute before:left-[7px] before:top-1.5 before:bottom-1.5 before:w-px before:bg-[var(--border-main)]">
                  {/* Revisões do dia / atrasadas */}
                  {visibleReviews.map((r) => {
                    const tp = topics.find((t) => t.id === r.topic_id);
                    const sb = subjects.find((s) => s.id === r.subject_id);
                    const isOverdue = r.due_date < today;
                    return (
                      <div key={r.id} className="relative flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => completeReview(r.id)}
                          title="Marcar revisão como concluída"
                          className={`absolute -left-5 top-0.5 w-4 h-4 rounded-full border-2 bg-[var(--bg-card)] flex items-center justify-center transition hover:border-teal-500 ${
                            isOverdue ? 'border-rose-400' : 'border-slate-300 dark:border-slate-600'
                          }`}
                        />
                        <div className="min-w-0">
                          <Link
                            href={`/p/${profile?.id}/questoes?subject=${encodeURIComponent(r.subject_id)}&topic=${encodeURIComponent(r.topic_id)}`}
                            className="text-xs font-bold hover:text-teal-500 hover:underline transition block truncate"
                          >
                            Revisão D+{r.interval_days}
                          </Link>
                          <p className="text-[11px] text-muted-theme truncate">
                            {tp?.title || 'Tópico'} {sb ? `· ${sb.name}` : ''}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-semibold shrink-0 ${
                            isOverdue ? 'text-rose-500 font-bold' : 'text-muted-theme'
                          }`}
                        >
                          {isOverdue ? formatDateBR(r.due_date).slice(0, 5) : 'hoje'}
                        </span>
                      </div>
                    );
                  })}

                  {hiddenReviewsCount > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowAllPlanReviews((v) => !v)}
                        className="text-[11px] font-bold text-teal-600 dark:text-teal-400 underline underline-offset-2 hover:opacity-80"
                      >
                        {showAllPlanReviews
                          ? 'mostrar menos'
                          : `+ ${hiddenReviewsCount} ${hiddenReviewsCount === 1 ? 'revisão' : 'revisões'}`}
                      </button>
                    </div>
                  )}

                  {/* Flashcards vencidos hoje */}
                  {dueFlashcards.length > 0 && (
                    <div className="relative flex items-start justify-between gap-2">
                      <span className="absolute -left-5 top-0.5 w-4 h-4 rounded-full border-2 border-indigo-400 bg-[var(--bg-card)]" />
                      <div className="min-w-0">
                        <Link
                          href={`/p/${profile?.id}/flashcards`}
                          className="text-xs font-bold hover:text-teal-500 hover:underline transition block truncate"
                        >
                          Revisar Flashcards
                        </Link>
                        <p className="text-[11px] text-muted-theme">
                          {dueFlashcards.length} vencido(s) hoje
                        </p>
                      </div>
                      <Link
                        href={`/p/${profile?.id}/flashcards`}
                        className="text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline shrink-0"
                      >
                        começar
                      </Link>
                    </div>
                  )}

                  {/* Blocos de estudo de hoje */}
                  {todayBlocks.map((blk) => {
                    const firstTp = blk.plannedTopics[0];
                    const durLabel =
                      blk.minutes >= 60
                        ? `${Math.floor(blk.minutes / 60)}h${blk.minutes % 60 > 0 ? ` ${blk.minutes % 60}m` : ''}`
                        : `${blk.minutes}m`;
                    return (
                      <div key={blk.id} className="relative flex items-start justify-between gap-2">
                        <span
                          className={`absolute -left-5 top-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                            blk.done
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-[var(--bg-card)]'
                          }`}
                        >
                          {blk.done && <CheckCircle2 className="w-3 h-3" />}
                        </span>
                        <div className="min-w-0">
                          <p className={`text-xs font-bold truncate ${blk.done ? 'line-through opacity-60' : ''}`}>
                            {blk.subject.name}
                          </p>
                          <p className="text-[11px] text-muted-theme truncate">
                            {blk.plannedTopics.length > 0
                              ? blk.plannedTopics.map((t) => t.title).join(' · ')
                              : 'Sessão do ciclo'}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-[10px] font-semibold text-muted-theme">{durLabel}</p>
                          {!blk.done && (
                            <button
                              type="button"
                              onClick={() => startStopwatch(blk.subject.id, firstTp?.id || null)}
                              className="text-[11px] font-extrabold text-teal-600 dark:text-teal-400 hover:underline"
                            >
                              começar
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Tarefas / metas manuais da Agenda de hoje */}
                  {todayManualTasks.map((task) => (
                    <div key={task.id} className="relative flex items-start justify-between gap-2">
                      <span
                        className={`absolute -left-5 top-0.5 w-4 h-4 rounded-full border-2 ${
                          task.done
                            ? 'bg-emerald-500 border-emerald-500'
                            : 'border-slate-300 dark:border-slate-600 bg-[var(--bg-card)]'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className={`text-xs font-bold truncate ${task.done ? 'line-through opacity-60' : ''}`}>
                          {task.text}
                        </p>
                        <p className="text-[11px] text-muted-theme">Meta na Agenda</p>
                      </div>
                      <span className="text-[10px] text-muted-theme shrink-0">hoje</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Ações inferiores compactas */}
              <div className="pt-2 border-t border-theme/70 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {nextStudySubject && (
                    <button
                      type="button"
                      onClick={() => {
                        const firstPendingBlock = todayBlocks.find((b) => !b.done);
                        startStopwatch(
                          firstPendingBlock?.subject.id || nextStudySubject.id,
                          firstPendingBlock?.plannedTopics[0]?.id || null
                        );
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Iniciar sessão
                    </button>
                  )}
                  <Link
                    href={`/p/${profile?.id}/agenda`}
                    className="px-3 py-2 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold inline-flex items-center gap-1.5 transition"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Semana
                  </Link>
                </div>
                <Link
                  href={`/p/${profile?.id}/agenda`}
                  className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline inline-block"
                >
                  Dia apertado? Ajustar a rotina
                </Link>
              </div>
            </div>
          </>
        );
      })()}
        </div>

        {/* COLUNA DIREITA (8/12): ESTATÍSTICAS, KPIs E GRÁFICOS DE DESEMPENHO */}
        <div className="xl:col-span-8 space-y-5">
      {/* 4. RESUMO DO PROGRESSO (4 INDICADORES COM PERÍODO E DENOMINADOR) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Link
          href={`/p/${profile?.id}/ciclo`}
          className="card-surface rounded-2xl p-4 hover:border-teal-500/40 block space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-theme">
              Estudo Hoje
            </span>
            <Clock className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-xl font-extrabold">{formatDurationHM(todaySeconds)}</p>
          <p className="text-xs text-muted-theme">
            de uma meta diária de <strong>{dailyGoalHours}h</strong>
          </p>
          <div className="h-1.5 w-full rounded-full subtle-surface overflow-hidden">
            <div
              className="h-full rounded-full bg-teal-600 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.round((todaySeconds / (dailyGoalHours * 3600)) * 100))}%` }}
            />
          </div>
        </Link>

        {studyMode.showAgendaTasksHighlight ? (
          <Link
            href={`/p/${profile?.id}/agenda`}
            className="card-surface rounded-2xl p-4 hover:border-teal-500/40 block space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-theme">
                {studyMode.id === 'faculdade' ? 'Provas & Trabalhos' : 'Deveres & Provas'}
              </span>
              <Calendar className="w-4 h-4 text-indigo-500" />
            </div>
            <p className="text-xl font-extrabold">
              {upcomingAgendaTasks.length}{' '}
              {upcomingAgendaTasks.length === 1 ? 'pendente' : 'pendentes'}
            </p>
            <p className="text-xs text-muted-theme truncate">
              {upcomingAgendaTasks[0]
                ? `Próx: ${upcomingAgendaTasks[0].text} (${formatDateBR(upcomingAgendaTasks[0].date).slice(0, 5)})`
                : 'Adicione aulas, trabalhos e provas na Agenda'}
            </p>
          </Link>
        ) : studyMode.id === 'livre' || studyMode.id === 'outro' ? (
          <Link
            href={`/p/${profile?.id}/evolucao`}
            className="card-surface rounded-2xl p-4 hover:border-teal-500/40 block space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-theme">
                Sessões na Semana
              </span>
              <Target className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-xl font-extrabold">
              {weekLogs.length} {weekLogs.length === 1 ? 'sessão' : 'sessões'}
            </p>
            <p className="text-xs text-muted-theme">
              nos últimos 7 dias · constância de {streakDays}d
            </p>
          </Link>
        ) : (
          <Link
            href={`/p/${profile?.id}/evolucao`}
            className="card-surface rounded-2xl p-4 hover:border-teal-500/40 block space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-theme">
                Questões na Semana
              </span>
              <Target className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="text-xl font-extrabold">
              {weekQuestions > 0 ? `${weekAccuracy}%` : '0 questões'}
            </p>
            <p className="text-xs text-muted-theme">
              {weekQuestions > 0
                ? `${weekCorrect} acertos de ${weekQuestions} nos últimos 7 dias`
                : 'Registre suas baterias no Ciclo'}
            </p>
          </Link>
        )}

        <Link
          href={`/p/${profile?.id}/estudos`}
          className="card-surface rounded-2xl p-4 hover:border-teal-500/40 block space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-theme">
              {studyMode.syllabusShort} Concluído
            </span>
            <CheckCircle2 className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-xl font-extrabold">
            {studiedTopicsCount} de {topics.length}
          </p>
          <p className="text-xs text-muted-theme">
            tópicos concluídos ({editalProgress}% do {studyMode.syllabusShort.toLowerCase()})
          </p>
          <div className="h-1.5 w-full rounded-full subtle-surface overflow-hidden">
            <div
              className="h-full rounded-full bg-teal-600 transition-all duration-300"
              style={{ width: `${editalProgress}%` }}
            />
          </div>
        </Link>

        <Link
          href={`/p/${profile?.id}/revisoes`}
          className="card-surface rounded-2xl p-4 hover:border-teal-500/40 block space-y-1.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-theme">
              Revisões de Hoje
            </span>
            <Layers className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-xl font-extrabold">{dueReviews.length} pendentes</p>
          <p className="text-xs text-muted-theme">
            + {dueFlashcards.length} flashcard(s) vencido(s)
          </p>
        </Link>
      </div>


      {/* 5. TENDÊNCIA RECENTE (7 DIAS) + O QUE ESTÁ MAIS EM RISCO */}
        <div className="card-surface rounded-3xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-base">
                {chartDaysFilter === 'ALL'
                  ? 'Desempenho Geral'
                  : chartDaysFilter === 'CUSTOM'
                    ? `Desempenho (${formatDateBR(chartCustomStart).slice(0, 5)} – ${formatDateBR(chartCustomEnd).slice(0, 5)})`
                    : chartDaysFilter === 1
                      ? 'Desempenho Hoje'
                      : `Desempenho nos Últimos ${chartDaysFilter} Dias`}
              </h2>
              <div className="flex items-center gap-4 text-xs text-muted-theme mt-1">
                <span className="inline-flex items-center gap-1.5 font-semibold text-teal-700 dark:text-teal-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-teal-600 inline-block" /> ✓ Acertos
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-600">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> ✕ Erros
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={chartDaysFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setChartDaysFilter(
                    val === 'ALL' ? 'ALL' : val === 'CUSTOM' ? 'CUSTOM' : Number(val)
                  );
                  setSelectedDayISO(null);
                }}
                className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
              >
                <option value={1}>Hoje</option>
                <option value={7}>Últimos 7 dias</option>
                <option value={15}>Últimos 15 dias</option>
                <option value={30}>Últimos 30 dias</option>
                <option value="ALL">Todo o período</option>
                <option value="CUSTOM">Intervalo de datas</option>
              </select>
              {chartDaysFilter === 'CUSTOM' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={chartCustomStart}
                    onChange={(e) => {
                      setChartCustomStart(e.target.value);
                      setSelectedDayISO(null);
                    }}
                    className="rounded-xl subtle-surface border border-theme px-2.5 py-1.5 text-xs font-semibold"
                  />
                  <span className="text-[11px] text-muted-theme font-bold">até</span>
                  <input
                    type="date"
                    value={chartCustomEnd}
                    onChange={(e) => {
                      setChartCustomEnd(e.target.value);
                      setSelectedDayISO(null);
                    }}
                    className="rounded-xl subtle-surface border border-theme px-2.5 py-1.5 text-xs font-semibold"
                  />
                </div>
              )}
              <select
                value={chartSubjectFilter}
                onChange={(e) => {
                  setChartSubjectFilter(e.target.value);
                  setSelectedDayISO(null);
                }}
                className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold max-w-[200px]"
              >
                <option value="">Todas as matérias</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Informações resumidas em cima dos gráficos */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-muted-theme">
              <span>
                Resumo: <strong className="text-[var(--text-main)]">{summaryStats.label}</strong>
                {chartSubjectFilter
                  ? ` · ${subjects.find((s) => s.id === chartSubjectFilter)?.name || ''}`
                  : ' · Todas as matérias'}
              </span>
              {inspectedDay && (
                <button
                  type="button"
                  onClick={() => setSelectedDayISO(null)}
                  className="font-bold text-teal-600 dark:text-teal-400 hover:underline"
                >
                  Ver período todo
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="subtle-surface rounded-2xl px-3.5 py-2.5 border border-theme">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme">
                  Feitas
                </p>
                <p className="text-lg font-extrabold mt-0.5">{summaryStats.total}</p>
              </div>
              <div className="rounded-2xl px-3.5 py-2.5 border border-emerald-500/30 bg-emerald-500/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  ✓ Certas
                </p>
                <p className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {summaryStats.correct}
                </p>
              </div>
              <div className="rounded-2xl px-3.5 py-2.5 border border-rose-500/30 bg-rose-500/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                  ✕ Erradas
                </p>
                <p className="text-lg font-extrabold text-rose-600 dark:text-rose-400 mt-0.5">
                  {summaryStats.wrong}
                </p>
              </div>
              <div className="rounded-2xl px-3.5 py-2.5 border border-teal-500/30 bg-teal-500/10">
                <p className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                  % Acerto
                </p>
                <p
                  className={`text-lg font-extrabold mt-0.5 ${
                    summaryStats.total === 0
                      ? 'text-muted-theme'
                      : summaryAccuracy >= targetAcc
                        ? 'text-teal-600 dark:text-teal-300'
                        : 'text-amber-500'
                  }`}
                >
                  {summaryStats.total > 0 ? `${summaryAccuracy}%` : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Gráficos: Evolução por data + Percentual em rosca */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center pt-1">
            <div className="md:col-span-2 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  onClick={(state) => {
                    const payload = state?.activePayload?.[0]?.payload as
                      | { iso?: string }
                      | undefined;
                    if (payload?.iso) setSelectedDayISO(payload.iso);
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.18} />
                  <XAxis dataKey="day" fontSize={12} axisLine={false} tickLine={false} />
                  <YAxis fontSize={12} allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(13, 148, 136, 0.08)' }}
                    contentStyle={{
                      backgroundColor: 'rgba(15, 23, 42, 0.94)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      borderRadius: '14px',
                      color: '#f8fafc',
                      fontSize: '12px',
                      boxShadow: '0 10px 25px -5px rgba(0,0,0,0.35)',
                      padding: '10px 14px',
                    }}
                    itemStyle={{ color: '#f1f5f9', fontWeight: 600 }}
                    labelStyle={{ color: '#94a3b8', fontWeight: 700, marginBottom: '4px' }}
                  />
                  <Bar dataKey="Acertos" stackId="a" fill="#0d9488" radius={[0, 0, 6, 6]} />
                  <Bar dataKey="Erros" stackId="a" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="md:col-span-1 subtle-surface rounded-2xl border border-theme p-3 h-56 flex flex-col items-center justify-center relative">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme mb-1">
                Taxa de Acerto
              </p>
              <div className="w-full h-40 relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius="62%"
                      outerRadius="86%" 
                      paddingAngle={summaryStats.total > 0 && summaryStats.correct > 0 && summaryStats.wrong > 0 ? 3 : 0}
                      startAngle={90}
                      endAngle={-270}
                      stroke="none"
                    >
                      {donutData.map((entry, idx) => (
                        <Cell key={`cell-${idx}`} fill={entry.color} />
                      ))}
                    </Pie>
                    {summaryStats.total > 0 && (
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'rgba(15, 23, 42, 0.94)',
                          border: '1px solid rgba(255, 255, 255, 0.12)',
                          borderRadius: '12px',
                          color: '#f8fafc',
                          fontSize: '12px',
                          padding: '8px 12px',
                        }}
                        itemStyle={{ color: '#f1f5f9', fontWeight: 600 }}
                      />
                    )}
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span
                    className={`text-2xl font-extrabold leading-none ${
                      summaryStats.total === 0
                        ? 'text-muted-theme'
                        : summaryAccuracy >= targetAcc
                          ? 'text-teal-500 dark:text-teal-300'
                          : 'text-amber-500'
                    }`}
                  >
                    {summaryStats.total > 0 ? `${summaryAccuracy}%` : '—'}
                  </span>
                  <span className="text-[10px] font-semibold text-muted-theme mt-1">
                    Meta {targetAcc}%
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>


        </div>
      </div>

            {/* TAREFAS, AULAS, TRABALHOS E PROVAS (FACULDADE / ESCOLA) */}
      {studyMode.showAgendaTasksHighlight && (
        <div className="card-surface rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-base flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-500" />
              {studyMode.id === 'faculdade'
                ? 'Próximas Aulas, Trabalhos & Provas'
                : 'Deveres & Provas da Semana'}
            </h2>
            <Link
              href={`/p/${profile?.id}/agenda`}
              className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline"
            >
              Gerenciar na Agenda →
            </Link>
          </div>
          {upcomingAgendaTasks.length === 0 ? (
            <p className="text-xs text-muted-theme">
              Nenhuma aula, trabalho ou prova agendada ainda. Registre entregas e avaliações na aba <strong>Agenda & Notas</strong> para acompanhar tudo aqui.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {upcomingAgendaTasks.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className="subtle-surface rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 mb-1">
                      {item.kind || 'Tarefa'}
                    </span>
                    <p className="font-semibold truncate">{item.text}</p>
                  </div>
                  <span className="font-bold text-muted-theme shrink-0">
                    {formatDateBR(item.date).slice(0, 5)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}


        {/* Prioridades com Motivo Explícito */}
        <div className="card-surface rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Em Risco / Prioridade
            </h2>
            <Link
              href={`/p/${profile?.id}/prioridades`}
              className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline"
            >
              Ver ranking
            </Link>
          </div>

          {explainedPriorities.length === 0 ? (
            <p className="text-xs text-muted-theme leading-relaxed py-2">
              Nenhum ponto crítico detectado ainda. Conforme você registrar questões e erros, as matérias que exigem atenção aparecerão aqui com o motivo.
            </p>
          ) : (
            <div className="space-y-3">
              {explainedPriorities.map((item) => (
                <div key={item.subject.id} className="subtle-surface rounded-2xl p-4 space-y-2">
                  <p className="text-sm font-bold">{item.subject.name}</p>
                  <p className="text-xs text-muted-theme leading-relaxed">
                    <strong>Motivo:</strong> {item.reasons.join(' · ')}.
                  </p>
                  <button
                    onClick={() => startStopwatch(item.subject.id)}
                    className="px-3.5 py-2 rounded-xl card-surface hover:bg-teal-600 hover:text-white text-xs font-bold border border-theme inline-flex items-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Revisar matéria agora
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

      {/* 6. DETALHE SECUNDÁRIO RECOLHÍVEL: CONSTÂNCIA 30 DIAS */}
      <div className="card-surface rounded-3xl p-5">
        <button
          onClick={() => setShowConsistency((v) => !v)}
          className="w-full flex items-center justify-between text-left"
        >
          <span className="text-sm font-bold flex items-center gap-2">
            <Flame className="w-4 h-4 text-orange-500" />
            Constância nos últimos 30 dias:{' '}
            <span className="text-teal-700 dark:text-teal-300">
              {streakDays} {streakDays === 1 ? 'dia seguido' : 'dias seguidos'}
            </span>
          </span>
          <span className="text-xs font-bold text-muted-theme inline-flex items-center gap-1">
            {showConsistency ? 'Recolher' : 'Expandir'}
            {showConsistency ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </span>
        </button>

        {showConsistency && (
          <div className="pt-4 space-y-3 animate-fade-in-up">
            <div
              className="grid gap-1.5"
              style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(26px, 1fr))' }}
            >
              {last30Days.map((d) => (
                <div
                  key={d.iso}
                  title={`${formatDateBR(d.iso)} — ${
                    d.studied ? 'Estudado' : d.isFuture ? 'Próximo dia' : 'Sem registro'
                  }`}
                  className={`h-8 rounded-xl flex items-center justify-center border transition-colors ${
                    d.studied
                      ? 'bg-orange-500/15 border-orange-500/40 text-orange-500'
                      : 'subtle-surface border-transparent'
                  }`}
                >
                  {d.studied && <Flame className="w-4 h-4 fill-orange-500 text-orange-500" />}
                </div>
              ))}
            </div>
            <Link
              href={`/p/${profile?.id}/evolucao`}
              className="text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline inline-flex items-center gap-1"
            >
              Ver evolução completa <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
