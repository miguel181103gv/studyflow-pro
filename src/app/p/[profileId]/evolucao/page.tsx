'use client';

import { useEffect, useMemo, useState } from 'react';
import { CLOUD_SYNC_EVENT } from '@/lib/cloudSync';
import type { Enunciado } from '@/lib/jurisprudenciaParser';
import { computeRedacaoStats, loadRedacoesLocal, type RedacaoItem } from '@/lib/redacaoSync';
import { useProfile } from '@/components/ProfileProvider';
import {
  addDaysISO,
  calcAccuracy,
  daysBetween,
  formatDateBR,
  formatDurationHM,
  todayISO,
} from '@/lib/utils';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Trophy,
} from 'lucide-react';

const MONTH_NAMES = [
  'JANEIRO',
  'FEVEREIRO',
  'MARÇO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
];

const MONTH_SHORT = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const WEEKDAY_SHORT = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

const METHOD_COLORS = ['#0d9488', '#6366f1', '#f59e0b', '#ec4899', '#3b82f6', '#10b981', '#8b5cf6'];

function formatHMCompact(secs: number): string {
  const totalMin = Math.max(0, Math.round(secs / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h${String(m).padStart(2, '0')}min`;
}

function getSundayOfWeekISO(baseISO: string): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay(); // 0 = Sun
  return addDaysISO(baseISO, -dow);
}

export default function EvolucaoPage() {
  const { profile, subjects, topics, studyLogs, errors } = useProfile();
  const [jurisItems, setJurisItems] = useState<Enunciado[]>([]);
  const [redacoesItems, setRedacoesItems] = useState<RedacaoItem[]>([]);

  useEffect(() => {
    const key = `sf_jurisprudencia_${profile?.id || 'default'}`;
    const loadJuris = () => {
      try {
        const raw = localStorage.getItem(key);
        const parsed: unknown = raw ? JSON.parse(raw) : [];
        setJurisItems(Array.isArray(parsed) ? (parsed as Enunciado[]) : []);
        setRedacoesItems(loadRedacoesLocal(profile?.id || ''));
      } catch {
        setJurisItems([]);
      }
    };
    loadJuris();
    window.addEventListener(CLOUD_SYNC_EVENT, loadJuris);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, loadJuris);
  }, [profile?.id]);

  const redacaoStats = useMemo(() => computeRedacaoStats(redacoesItems), [redacoesItems]);

  const jurisProgress = useMemo(() => {
    const active = jurisItems.filter((i) => i.status !== 'cancelada');
    const byTribunal = (['TST', 'STF', 'STJ'] as const).map((tr) => {
      const list = active.filter((i) => i.tribunal === tr);
      const read = list.filter((i) => i.lido).length;
      const pct = list.length > 0 ? Math.round((read / list.length) * 100) : 0;
      return { tribunal: tr, total: list.length, read, pct };
    });

    const subNameMap = new Map(subjects.map((s) => [s.id, s]));
    const byMatMap = new Map<string, { name: string; color: string; total: number; read: number }>();
    for (const it of active) {
      const sub = subNameMap.get(it.materia);
      const name = sub?.name || it.materia || 'Sem matéria';
      const color = sub?.color || '#0d9488';
      const cur = byMatMap.get(name) || { name, color, total: 0, read: 0 };
      cur.total += 1;
      if (it.lido) cur.read += 1;
      byMatMap.set(name, cur);
    }
    const bySubject = Array.from(byMatMap.values())
      .map((m) => ({ ...m, pct: m.total > 0 ? Math.round((m.read / m.total) * 100) : 0 }))
      .sort((a, b) => b.total - a.total);

    return {
      total: jurisItems.length,
      activeTotal: active.length,
      readTotal: active.filter((i) => i.lido).length,
      byTribunal,
      bySubject,
    };
  }, [jurisItems, subjects]);

  const today = todayISO();
  const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
  const currentMonthIdx = Number(today.slice(5, 7)) - 1;

  const [activePreset, setActivePreset] = useState<'30' | '90' | '180' | '365' | 'all' | 'custom'>('90');
  const [showCustomDates, setShowCustomDates] = useState(false);
  const [startDate, setStartDate] = useState(addDaysISO(today, -90));
  const [endDate, setEndDate] = useState(today);
  const [subjectFilter, setSubjectFilter] = useState('');
  const [metricTab, setMetricTab] = useState<'accuracy' | 'questions' | 'hours'>('accuracy');

  // Navegação de semana e ano para a seção Sequência / Constância
  const [weekOffset, setWeekOffset] = useState(0);
  const [calendarYear, setCalendarYear] = useState(currentYear);

  function applyPreset(preset: '30' | '90' | '180' | '365' | 'all') {
    setActivePreset(preset);
    setShowCustomDates(false);
    setEndDate(today);
    if (preset === 'all') {
      const oldest = studyLogs.reduce(
        (min, l) => (l.study_date && l.study_date < min ? l.study_date : min),
        today
      );
      setStartDate(oldest);
    } else {
      setStartDate(addDaysISO(today, -Number(preset)));
    }
  }

  const subjectLogsAll = useMemo(
    () => studyLogs.filter((l) => !subjectFilter || l.subject_id === subjectFilter),
    [studyLogs, subjectFilter]
  );

  const filteredLogs = useMemo(
    () =>
      subjectLogsAll.filter(
        (l) => l.study_date >= startDate && l.study_date <= endDate
      ),
    [subjectLogsAll, startDate, endDate]
  );

  // KPI 1: Taxa de Acerto
  const totalQ = filteredLogs.reduce((a, b) => a + b.questions_total, 0);
  const totalC = filteredLogs.reduce((a, b) => a + b.questions_correct, 0);
  const totalW = Math.max(0, totalQ - totalC);
  const overallAcc = calcAccuracy(totalC, totalQ);

  const accuracyDonutData =
    totalQ > 0
      ? [
          { name: 'Acertos', value: totalC, color: '#0d9488' },
          { name: 'Erros', value: totalW, color: '#f43f5e' },
        ]
      : [{ name: 'Sem questões', value: 1, color: 'rgba(148,163,184,0.2)' }];

  // KPI 2: Tempo de Estudo
  const totalSecs = filteredLogs.reduce((a, b) => a + b.duration_seconds, 0);
  const studiedDaysInPeriodSet = useMemo(() => {
    const s = new Set<string>();
    filteredLogs.forEach((l) => {
      if (l.study_date) s.add(l.study_date);
    });
    return s;
  }, [filteredLogs]);
  const studiedDaysInPeriod = studiedDaysInPeriodSet.size;
  const avgSecsPerStudiedDay =
    studiedDaysInPeriod > 0 ? Math.round(totalSecs / studiedDaysInPeriod) : 0;

  // KPI 3: Aproveitamento dos Dias
  const totalDaysInPeriod = useMemo(() => {
    const firstLogDate = subjectLogsAll.reduce(
      (min, l) => (l.study_date && l.study_date < min ? l.study_date : min),
      today
    );
    const effectiveStart =
      activePreset === 'all' ? firstLogDate : startDate < firstLogDate ? firstLogDate : startDate;
    const diff = daysBetween(effectiveStart, endDate);
    return Math.max(1, diff + 1);
  }, [subjectLogsAll, today, activePreset, startDate, endDate]);

  const unstudiedDaysInPeriod = Math.max(0, totalDaysInPeriod - studiedDaysInPeriod);
  const dayUtilizationPct = Math.min(
    100,
    Math.round((studiedDaysInPeriod / Math.max(1, totalDaysInPeriod)) * 100)
  );

  // KPI 4: Avanço no Edital
  const scopedTopics = useMemo(
    () => topics.filter((t) => !subjectFilter || t.subject_id === subjectFilter),
    [topics, subjectFilter]
  );
  const completedTopicsCount = scopedTopics.filter((t) => t.studied).length;
  const pendingTopicsCount = Math.max(0, scopedTopics.length - completedTopicsCount);
  const editalProgressPct =
    scopedTopics.length > 0 ? Math.round((completedTopicsCount / scopedTopics.length) * 100) : 0;

  // Gráfico: Questões por mês (Acertos vs Erros)
  const questionsByMonth = useMemo(() => {
    const map = new Map<string, { ym: string; label: string; Acertos: number; Erros: number }>();
    filteredLogs.forEach((l) => {
      if (!l.study_date || l.questions_total <= 0) return;
      const ym = l.study_date.slice(0, 7);
      const [y, m] = ym.split('-');
      const label = `${MONTH_SHORT[Number(m) - 1] || m}/${y.slice(2)}`;
      const cur = map.get(ym) || { ym, label, Acertos: 0, Erros: 0 };
      cur.Acertos += l.questions_correct;
      cur.Erros += Math.max(0, l.questions_total - l.questions_correct);
      map.set(ym, cur);
    });
    return Array.from(map.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  }, [filteredLogs]);

  // Gráfico: Onde vai seu tempo (horas por método/tipo de estudo)
  const timeByMethod = useMemo(() => {
    const map = new Map<string, number>();
    filteredLogs.forEach((l) => {
      if (l.duration_seconds <= 0) return;
      const key = (l.method || 'Estudo Geral').trim() || 'Estudo Geral';
      map.set(key, (map.get(key) || 0) + l.duration_seconds);
    });
    const list = Array.from(map.entries())
      .map(([name, secs], idx) => ({
        name,
        secs,
        hours: Number((secs / 3600).toFixed(1)),
        pct: totalSecs > 0 ? Math.round((secs / totalSecs) * 100) : 0,
        color: METHOD_COLORS[idx % METHOD_COLORS.length],
      }))
      .sort((a, b) => b.secs - a.secs);
    return list;
  }, [filteredLogs, totalSecs]);

  // Estatísticas globais de Sequência e Calendário de Constância
  const dayStatsMap = useMemo(() => {
    const map = new Map<string, { secs: number; q: number; c: number; count: number }>();
    subjectLogsAll.forEach((l) => {
      if (!l.study_date) return;
      const cur = map.get(l.study_date) || { secs: 0, q: 0, c: 0, count: 0 };
      cur.secs += l.duration_seconds;
      cur.q += l.questions_total;
      cur.c += l.questions_correct;
      cur.count += 1;
      map.set(l.study_date, cur);
    });
    return map;
  }, [subjectLogsAll]);

  const streakStats = useMemo(() => {
    const allDates = Array.from(dayStatsMap.keys()).sort();
    const totalStudiedDays = allDates.length;
    const yearPrefix = `${calendarYear}-`;
    const studiedInYear = allDates.filter((d) => d.startsWith(yearPrefix)).length;

    // Maior sequência histórica
    let longest = 0;
    let run = 0;
    let prev = '';
    for (const d of allDates) {
      if (prev && daysBetween(prev, d) === 1) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > longest) longest = run;
      prev = d;
    }

    // Sequência atual (até hoje ou ontem)
    let current = 0;
    let cursor = dayStatsMap.has(today) ? today : addDaysISO(today, -1);
    while (dayStatsMap.has(cursor)) {
      current += 1;
      cursor = addDaysISO(cursor, -1);
    }

    return { current, longest, totalStudiedDays, studiedInYear };
  }, [dayStatsMap, calendarYear, today]);

  // Estudo da semana (Dom -> Sáb com navegação < >)
  const weekData = useMemo(() => {
    const baseSunday = getSundayOfWeekISO(addDaysISO(today, weekOffset * 7));
    const days = Array.from({ length: 7 }, (_, i) => {
      const iso = addDaysISO(baseSunday, i);
      const st = dayStatsMap.get(iso);
      const secs = st?.secs || 0;
      return {
        iso,
        label: WEEKDAY_SHORT[i],
        hours: Number((secs / 3600).toFixed(2)),
        secs,
        isToday: iso === today,
      };
    });
    const totalWeekSecs = days.reduce((a, b) => a + b.secs, 0);
    const rangeLabel = `${formatDateBR(days[0].iso).slice(0, 5)} ~ ${formatDateBR(days[6].iso).slice(0, 5)}`;
    return { days, totalWeekSecs, rangeLabel };
  }, [dayStatsMap, today, weekOffset]);

  // Horas por mês — Ano selecionado
  const hoursByMonthYear = useMemo(() => {
    const arr = MONTH_SHORT.map((m, idx) => ({
      monthIdx: idx,
      label: m,
      secs: 0,
      hours: 0,
      isCurrent: calendarYear === currentYear && idx === currentMonthIdx,
    }));
    const prefix = `${calendarYear}-`;
    subjectLogsAll.forEach((l) => {
      if (!l.study_date || !l.study_date.startsWith(prefix)) return;
      const mIdx = Number(l.study_date.slice(5, 7)) - 1;
      if (mIdx >= 0 && mIdx < 12) {
        arr[mIdx].secs += l.duration_seconds;
      }
    });
    arr.forEach((item) => {
      item.hours = Number((item.secs / 3600).toFixed(1));
    });
    const totalYearSecs = arr.reduce((a, b) => a + b.secs, 0);
    return { arr, totalYearSecs };
  }, [subjectLogsAll, calendarYear, currentYear, currentMonthIdx]);

  // Série temporal suave (Área)
  const timelineData = useMemo(() => {
    const byDate: Record<string, { q: number; c: number; secs: number }> = {};
    filteredLogs.forEach((l) => {
      if (!byDate[l.study_date]) byDate[l.study_date] = { q: 0, c: 0, secs: 0 };
      byDate[l.study_date].q += l.questions_total;
      byDate[l.study_date].c += l.questions_correct;
      byDate[l.study_date].secs += l.duration_seconds;
    });
    return Object.keys(byDate)
      .sort()
      .map((iso) => {
        const d = byDate[iso];
        return {
          label: formatDateBR(iso).slice(0, 5),
          accuracy: calcAccuracy(d.c, d.q),
          questions: d.q,
          hours: Number((d.secs / 3600).toFixed(1)),
        };
      });
  }, [filteredLogs]);

  const isRevLog = (l: { method?: string | null; notes?: string | null; period?: string | null }) => {
    const m = (l.method || '').toLowerCase();
    const p = (l.period || '').toLowerCase();
    return m.includes('revis') || p === 'revisão' || p === 'revisao' || l.notes === 'Revisão Geral';
  };

  const reviewSecsTotal = filteredLogs
    .filter((l) => isRevLog(l))
    .reduce((a, b) => a + b.duration_seconds, 0);

  const bySubjectData = [
    ...subjects.map((s) => {
      const sLogs = filteredLogs.filter((l) => l.subject_id === s.id);
      const q = sLogs.reduce((a, b) => a + b.questions_total, 0);
      const c = sLogs.reduce((a, b) => a + b.questions_correct, 0);
      // Horas de revisão não entram nas matérias individuais (ficam na categoria separada "Revisão")
      const secs = sLogs
        .filter((l) => !isRevLog(l))
        .reduce((a, b) => a + b.duration_seconds, 0);
      return {
        id: s.id,
        name: s.name.length > 18 ? `${s.name.slice(0, 18)}…` : s.name,
        fullName: s.name,
        Acertos: c,
        Total: q,
        pct: calcAccuracy(c, q),
        hours: Number((secs / 3600).toFixed(1)),
        color: s.color,
      };
    }),
    ...(reviewSecsTotal > 0
      ? [
          {
            id: '__review__',
            name: 'Revisão',
            fullName: 'Revisão (categoria separada)',
            Acertos: 0,
            Total: 0,
            pct: 0,
            hours: Number((reviewSecsTotal / 3600).toFixed(1)),
            color: '#f59e0b',
          },
        ]
      : []),
  ];

  const errorCauseMap: Record<string, number> = {};
  errors.forEach((e) => {
    errorCauseMap[e.error_cause] = (errorCauseMap[e.error_cause] || 0) + 1;
  });
  const errorCauses = Object.entries(errorCauseMap).map(([name, value]) => ({ name, value }));

  const headlineMetric =
    metricTab === 'accuracy'
      ? `${overallAcc}%`
      : metricTab === 'questions'
      ? `${totalQ} q`
      : formatDurationHM(totalSecs);

  const chartColor =
    metricTab === 'accuracy' ? '#3730a3' : metricTab === 'questions' ? '#0d9488' : '#2563eb';

  return (
    <div className="space-y-7">
      {/* Cabeçalho + Filtros de Data e Matéria */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-teal-600 dark:text-teal-400" />
              Painel de Desempenho
            </h1>
            <p className="text-xs text-muted-theme mt-0.5">
              Período: <strong>{formatDateBR(startDate)}</strong> até{' '}
              <strong>{formatDateBR(endDate)}</strong> · Todo dia com registro conta como dia estudado.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: '30', label: '30 dias' },
                { id: '90', label: '3 meses' },
                { id: '180', label: '6 meses' },
                { id: '365', label: '12 meses' },
                { id: 'all', label: 'Tudo' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
                  activePreset === p.id
                    ? 'bg-slate-900 text-white dark:bg-teal-600'
                    : 'card-surface hover:border-teal-500/50'
                }`}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowCustomDates((v) => !v)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition ${
                showCustomDates || activePreset === 'custom'
                  ? 'bg-indigo-600 text-white'
                  : 'card-surface hover:border-indigo-500/50'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              Escolher datas
            </button>
          </div>
        </div>

        {(showCustomDates || subjectFilter) && (
          <div className="card-surface rounded-2xl p-3.5 flex flex-wrap items-center gap-3 text-xs animate-fade-in-up">
            {showCustomDates && (
              <>
                <div className="flex items-center gap-2">
                  <label className="text-muted-theme font-semibold">De:</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setActivePreset('custom');
                    }}
                    className="rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-muted-theme font-semibold">Até:</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setActivePreset('custom');
                    }}
                    className="rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs"
                  />
                </div>
              </>
            )}
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-xl subtle-surface border border-theme px-3 py-1.5 text-xs font-semibold sm:ml-auto"
            >
              <option value="">Todas as matérias</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {!showCustomDates && !subjectFilter && subjects.length > 0 && (
          <div className="flex justify-end">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="rounded-xl card-surface border border-theme px-3 py-1.5 text-xs font-semibold"
            >
              <option value="">Filtrar por matéria (Todas)</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 4 KPIs do Painel de Desempenho */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Taxa de Acerto (Donut) */}
        <div className="card-surface rounded-2xl p-5 border-l-4 border-l-indigo-500 flex flex-col justify-between gap-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Taxa de Acerto
          </p>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 relative shrink-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={accuracyDonutData}
                    dataKey="value"
                    cx="50%"
                    cy="50%"
                    innerRadius="64%"
                    outerRadius="92%"
                    startAngle={90}
                    endAngle={-270}
                    stroke="none"
                  >
                    {accuracyDonutData.map((d, i) => (
                      <Cell key={i} fill={d.color} />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="text-sm font-extrabold">
                  {totalQ > 0 ? `${overallAcc}%` : '—'}
                </span>
              </div>
            </div>
            <div className="space-y-0.5 text-xs">
              <p className="font-bold">
                {totalQ} <span className="font-normal text-muted-theme">questões</span>
              </p>
              <p className="font-bold text-emerald-600 dark:text-emerald-400">
                {totalC} <span className="font-normal">acertos</span>
              </p>
              <p className="font-bold text-rose-500">
                {totalW} <span className="font-normal">erros</span>
              </p>
            </div>
          </div>
        </div>

        {/* 2. Tempo de Estudo */}
        <div className="card-surface rounded-2xl p-5 border-l-4 border-l-slate-700 dark:border-l-sky-400 flex flex-col justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Tempo de Estudo
          </p>
          <p className="text-3xl font-extrabold tracking-tight">{formatHMCompact(totalSecs)}</p>
          <div className="text-xs text-muted-theme space-y-0.5">
            <p>
              <strong className="text-[var(--text-main)]">
                {formatHMCompact(avgSecsPerStudiedDay)}
              </strong>{' '}
              por dia estudado
            </p>
            <p>
              <strong className="text-[var(--text-main)]">{studiedDaysInPeriod}</strong> dia(s) com estudo
            </p>
          </div>
        </div>

        {/* 3. Aproveitamento dos Dias */}
        <div className="card-surface rounded-2xl p-5 border-l-4 border-l-rose-500 flex flex-col justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Aproveitamento dos Dias
          </p>
          <p className="text-3xl font-extrabold tracking-tight">{dayUtilizationPct}%</p>
          <div className="space-y-1.5">
            <p className="text-xs text-muted-theme">
              <strong className="text-[var(--text-main)]">{studiedDaysInPeriod}</strong> estudados ·{' '}
              <strong className="text-[var(--text-main)]">{unstudiedDaysInPeriod}</strong> sem estudo
              <br />
              de {totalDaysInPeriod} dia(s) no período
            </p>
            <div className="h-1.5 rounded-full subtle-surface overflow-hidden">
              <div
                className="h-full rounded-full bg-rose-500 transition-all"
                style={{ width: `${dayUtilizationPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* 4. Avanço no Edital */}
        <div className="card-surface rounded-2xl p-5 border-l-4 border-l-emerald-500 flex flex-col justify-between gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-theme">
            Avanço no Edital
          </p>
          <p className="text-3xl font-extrabold tracking-tight">{editalProgressPct}%</p>
          <div className="space-y-1.5">
            <p className="text-xs text-muted-theme">
              <strong className="text-[var(--text-main)]">{completedTopicsCount}</strong> concluídos
              <br />
              <strong className="text-[var(--text-main)]">{pendingTopicsCount}</strong> tópicos pendentes
            </p>
            <div className="h-1.5 rounded-full subtle-surface overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${editalProgressPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Questões por mês + Onde vai seu tempo */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 card-surface rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-sm">Questões por mês</h2>
            <div className="flex items-center gap-3 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Acertos
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-500">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Erros
              </span>
            </div>
          </div>

          {questionsByMonth.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-muted-theme text-center px-4">
              Registre questões com acertos e erros (cronômetro, quiz ou inserção manual) para ver sua evolução mês a mês.
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={questionsByMonth}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.18} />
                  <XAxis dataKey="label" fontSize={11} axisLine={false} tickLine={false} />
                  <YAxis fontSize={11} allowDecimals={false} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(15, 23, 42, 0.94)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="Acertos" stackId="m" fill="#10b981" radius={[0, 0, 5, 5]} />
                  <Bar dataKey="Erros" stackId="m" fill="#f43f5e" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card-surface rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-sm flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-teal-500" />
              Onde vai seu tempo
            </h2>
            <span className="text-[11px] text-muted-theme">horas por tipo de estudo</span>
          </div>

          {timeByMethod.length === 0 ? (
            <div className="h-52 flex items-center justify-center text-xs text-muted-theme text-center px-4">
              Nenhuma hora registrada no período. Ao registrar estudos ou usar o cronômetro, veja aqui como você divide seu tempo.
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              {timeByMethod.map((item) => (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold truncate">{item.name}</span>
                    <span className="font-bold shrink-0 text-muted-theme">
                      {formatHMCompact(item.secs)} ({item.pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full subtle-surface overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.max(4, item.pct)}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* SEÇÃO: SEQUÊNCIA & CALENDÁRIO DE CONSTÂNCIA */}
      <div className="space-y-4 pt-2">
        <h2 className="text-lg font-extrabold flex items-center gap-2">
          <Flame className="w-5 h-5 text-orange-500" />
          Sequência & Constância
        </h2>

        {/* 4 cards de Sequência */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="card-surface rounded-2xl p-4">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-orange-500" />
              <span className="text-2xl font-extrabold">{streakStats.current}</span>
            </div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme mt-1">
              Sequência Atual
            </p>
          </div>
          <div className="card-surface rounded-2xl p-4">
            <div className="flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-500" />
              <span className="text-2xl font-extrabold">{streakStats.longest}</span>
            </div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme mt-1">
              Maior Sequência
            </p>
          </div>
          <div className="card-surface rounded-2xl p-4">
            <p className="text-2xl font-extrabold">{streakStats.totalStudiedDays}</p>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme mt-1">
              Dias Estudados (Total)
            </p>
          </div>
          <div className="card-surface rounded-2xl p-4">
            <p className="text-2xl font-extrabold">{streakStats.studiedInYear}</p>
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme mt-1">
              Dias Estudados em {calendarYear}
            </p>
          </div>
        </div>

        {/* Estudo da Semana + Horas por Mês */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          <div className="card-surface rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-sm">Estudo da semana</h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setWeekOffset((w) => w - 1)}
                  className="p-1.5 rounded-lg subtle-surface border border-theme hover:border-teal-500/50"
                  title="Semana anterior"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-bold px-2">{weekData.rangeLabel}</span>
                <button
                  type="button"
                  onClick={() => setWeekOffset((w) => w + 1)}
                  className="p-1.5 rounded-lg subtle-surface border border-theme hover:border-teal-500/50"
                  title="Próxima semana"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekData.days}>
                  <XAxis dataKey="label" fontSize={11} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: number) => [`${val}h`, 'Estudo']}
                    contentStyle={{
                      backgroundColor: 'rgba(15, 23, 42, 0.94)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="hours" radius={[6, 6, 0, 0]}>
                    {weekData.days.map((d, idx) => (
                      <Cell key={idx} fill={d.isToday ? '#0d9488' : '#6366f1'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-center text-xs text-muted-theme font-semibold">
              Total na semana: <strong className="text-[var(--text-main)]">{formatHMCompact(weekData.totalWeekSecs)}</strong>
            </p>
          </div>

          <div className="card-surface rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-sm">Horas por mês — {calendarYear}</h3>
              <span className="text-xs font-bold text-teal-600 dark:text-teal-400">
                Total em {calendarYear}: {formatHMCompact(hoursByMonthYear.totalYearSecs)}
              </span>
            </div>

            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hoursByMonthYear.arr}>
                  <XAxis dataKey="label" fontSize={10} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val: number) => [`${val}h`, 'Horas']}
                    contentStyle={{
                      backgroundColor: 'rgba(15, 23, 42, 0.94)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '10px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="hours" radius={[5, 5, 0, 0]}>
                    {hoursByMonthYear.arr.map((m, idx) => (
                      <Cell key={idx} fill={m.isCurrent ? '#0d9488' : '#3b82f6'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="text-center text-xs text-muted-theme font-semibold">
              Média mensal ativa: {formatHMCompact(Math.round(hoursByMonthYear.totalYearSecs / 12))}
            </p>
          </div>
        </div>

        {/* Calendário Anual de Constância (12 meses) */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setCalendarYear((y) => y - 1)}
              className="p-2 rounded-xl card-surface border border-theme hover:border-teal-500/50"
              title="Ano anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-base font-extrabold tracking-tight min-w-[64px] text-center">
              {calendarYear}
            </span>
            <button
              type="button"
              onClick={() => setCalendarYear((y) => y + 1)}
              className="p-2 rounded-xl card-surface border border-theme hover:border-teal-500/50"
              title="Próximo ano"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
            {MONTH_NAMES.map((monthTitle, mIdx) => {
              const firstDow = new Date(calendarYear, mIdx, 1).getDay(); // 0=Dom..6=Sab
              const daysInMonth = new Date(calendarYear, mIdx + 1, 0).getDate();
              const cells: Array<{ day: number; iso: string } | null> = [];
              for (let b = 0; b < firstDow; b++) cells.push(null);
              for (let d = 1; d <= daysInMonth; d++) {
                const iso = `${calendarYear}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                cells.push({ day: d, iso });
              }

              return (
                <div key={monthTitle} className="card-surface rounded-2xl p-3.5 space-y-2">
                  <p className="text-[11px] font-extrabold text-center tracking-wider text-muted-theme">
                    {monthTitle}
                  </p>
                  <div className="grid grid-cols-7 gap-1">
                    {cells.map((cell, cIdx) => {
                      if (!cell) return <div key={`e-${cIdx}`} className="h-6" />;
                      const st = dayStatsMap.get(cell.iso);
                      const isToday = cell.iso === today;
                      let toneClass = 'subtle-surface text-muted-theme/70';
                      if (st) {
                        if (st.secs >= 7200 || st.q >= 30) {
                          toneClass = 'bg-teal-600 text-white font-bold';
                        } else if (st.secs >= 3600 || st.q >= 15) {
                          toneClass = 'bg-teal-500/80 text-white font-bold';
                        } else {
                          toneClass = 'bg-teal-500/35 text-teal-900 dark:text-teal-100 font-bold';
                        }
                      }
                      const tip = st
                        ? `${formatDateBR(cell.iso)} · ${formatHMCompact(st.secs)} · ${st.q} questões (${st.c} acertos)`
                        : `${formatDateBR(cell.iso)} · Sem registro`;

                      return (
                        <div
                          key={cell.iso}
                          title={tip}
                          className={`h-6 rounded-md text-[10px] flex items-center justify-center transition ${toneClass} ${
                            isToday ? 'ring-2 ring-slate-900 dark:ring-white font-extrabold' : ''
                          }`}
                        >
                          {cell.day}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Evolução Temporal Detalhada (Área) */}
      <div className="card-surface rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'questions', label: 'Questões' },
                { id: 'accuracy', label: '% de acerto' },
                { id: 'hours', label: 'Horas' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMetricTab(tab.id)}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${
                  metricTab === tab.id
                    ? 'bg-indigo-800 text-white shadow-sm'
                    : 'text-muted-theme hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <p className="text-2xl font-extrabold tracking-tight">{headlineMetric}</p>
        </div>

        <div className="h-56 w-full">
          {timelineData.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-muted-theme">
              Sem registros neste período para exibir a curva de evolução.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timelineData}>
                <defs>
                  <linearGradient id="areaMetricGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={chartColor} stopOpacity={0.35} />
                    <stop offset="95%" stopColor={chartColor} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.18} />
                <XAxis dataKey="label" fontSize={11} axisLine={false} tickLine={false} />
                <YAxis fontSize={11} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.94)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    borderRadius: '12px',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey={metricTab}
                  stroke={chartColor}
                  strokeWidth={2.5}
                  fill="url(#areaMetricGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Desempenho por Matéria + Causas de Erro */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card-surface rounded-3xl p-5 space-y-3">
          <h3 className="font-bold text-sm">Desempenho por Matéria</h3>
          {bySubjectData.length === 0 ? (
            <p className="text-xs text-muted-theme">Nenhuma matéria ativa.</p>
          ) : (
            <div className="space-y-2.5">
              {bySubjectData.map((s) => (
                <div key={s.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold truncate" title={s.fullName}>
                      {s.fullName}
                    </span>
                    <span className="font-bold shrink-0 text-muted-theme">
                      {s.Total > 0 ? `${s.pct}% (${s.Acertos}/${s.Total})` : 'Sem questões'} · {s.hours}h
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full subtle-surface overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${s.pct}%`, backgroundColor: s.color || '#0d9488' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-surface rounded-3xl p-5 space-y-3">
          <h3 className="font-bold text-sm">Principais Causas de Erro</h3>
          {errorCauses.length === 0 ? (
            <p className="text-xs text-muted-theme">
              Nenhum erro classificado no Caderno de Erros ainda.
            </p>
          ) : (
            <div className="space-y-2">
              {errorCauses
                .sort((a, b) => b.value - a.value)
                .map((c) => (
                  <div
                    key={c.name}
                    className="flex items-center justify-between rounded-xl subtle-surface px-3.5 py-2 text-xs"
                  >
                    <span className="font-semibold">{c.name}</span>
                    <span className="font-extrabold text-rose-500">{c.value}</span>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Progresso de Jurisprudência por Tribunal e por Matéria */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card-surface rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-sm">Jurisprudência por Tribunal</h3>
            <span className="text-[11px] font-bold text-teal-600 dark:text-teal-400">
              {jurisProgress.readTotal}/{jurisProgress.activeTotal} lidos
            </span>
          </div>
          {jurisProgress.total === 0 ? (
            <p className="text-xs text-muted-theme">
              Nenhum enunciado cadastrado na aba Jurisprudência ainda.
            </p>
          ) : (
            <div className="space-y-2.5">
              {jurisProgress.byTribunal.map((t) => (
                <div key={t.tribunal} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold">{t.tribunal}</span>
                    <span className="font-bold text-muted-theme">
                      {t.read}/{t.total} ({t.pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full subtle-surface overflow-hidden">
                    <div
                      className="h-full rounded-full bg-teal-500"
                      style={{ width: `${t.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-surface rounded-3xl p-5 space-y-3">
          <h3 className="font-bold text-sm">Jurisprudência por Matéria</h3>
          {jurisProgress.bySubject.length === 0 ? (
            <p className="text-xs text-muted-theme">
              Classifique seus enunciados por matéria para acompanhar a evolução aqui.
            </p>
          ) : (
            <div className="space-y-2.5">
              {jurisProgress.bySubject.map((m) => (
                <div key={m.name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold truncate" title={m.name}>
                      {m.name}
                    </span>
                    <span className="font-bold shrink-0 text-muted-theme">
                      {m.read}/{m.total} ({m.pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full subtle-surface overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${m.pct}%`, backgroundColor: m.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Estatísticas de Redações (Total, Nota Média e Média por Critério) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card-surface rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-sm">Redações — Resumo Geral</h3>
            <span className="text-[11px] font-bold text-rose-500">
              {redacaoStats.total} {redacaoStats.total === 1 ? 'redação feita' : 'redações feitas'}
            </span>
          </div>
          {redacaoStats.total === 0 ? (
            <p className="text-xs text-muted-theme">
              Nenhuma redação cadastrada na aba Redações ainda.
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-2xl subtle-surface p-3.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme">
                  Feitas
                </p>
                <p className="text-2xl font-extrabold mt-1">{redacaoStats.total}</p>
                <p className="text-[10px] text-muted-theme">
                  {redacaoStats.corrigidas} avaliadas
                </p>
              </div>
              <div className="rounded-2xl subtle-surface p-3.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme">
                  Nota Média
                </p>
                <p
                  className={`text-2xl font-extrabold mt-1 ${
                    redacaoStats.corrigidas > 0
                      ? redacaoStats.avgNormalizedPct >= 80
                        ? 'text-emerald-500'
                        : redacaoStats.avgNormalizedPct >= 60
                        ? 'text-amber-500'
                        : 'text-rose-500'
                      : ''
                  }`}
                >
                  {redacaoStats.corrigidas > 0 ? `${redacaoStats.avgNormalizedPct.toFixed(1)}%` : '—'}
                </p>
                <p className="text-[10px] text-muted-theme">
                  {redacaoStats.corrigidas > 0
                    ? `${(redacaoStats.avgNormalizedPct / 10).toFixed(2)} / 10`
                    : 'Sem notas'}
                </p>
              </div>
              <div className="rounded-2xl subtle-surface p-3.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-theme">
                  Melhor Nota
                </p>
                <p className="text-2xl font-extrabold mt-1 text-emerald-500">
                  {redacaoStats.corrigidas > 0 ? `${redacaoStats.bestNormalizedPct.toFixed(1)}%` : '—'}
                </p>
                <p className="text-[10px] text-muted-theme">Recorde</p>
              </div>
            </div>
          )}
        </div>

        <div className="card-surface rounded-3xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-sm">Redações — Nota Média por Critério</h3>
            <span className="text-[11px] text-muted-theme">
              {redacaoStats.byCriterion.length} critérios
            </span>
          </div>
          {redacaoStats.byCriterion.length === 0 ? (
            <p className="text-xs text-muted-theme">
              Lance notas nos critérios da banca (ex.: Conteúdo, Estrutura, Expressão) na aba Redações para acompanhar sua média detalhada aqui.
            </p>
          ) : (
            <div className="space-y-2.5">
              {redacaoStats.byCriterion.map((c) => {
                const barColor =
                  c.avgPct >= 80 ? '#10b981' : c.avgPct >= 60 ? '#f59e0b' : '#f43f5e';
                return (
                  <div key={c.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-semibold truncate" title={c.name}>
                        {c.name}
                      </span>
                      <span className="font-bold shrink-0 text-muted-theme">
                        {c.avgScore.toFixed(1)}/{c.avgMax.toFixed(1)} ({c.avgPct.toFixed(0)}%)
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full subtle-surface overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, c.avgPct)}%`, backgroundColor: barColor }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
