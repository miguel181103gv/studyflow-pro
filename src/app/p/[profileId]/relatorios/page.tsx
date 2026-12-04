'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAiProviderName } from '@/lib/useAiProvider';
import { useProfile } from '@/components/ProfileProvider';
import { useGlobal } from '@/components/GlobalProvider';
import { createClient } from '@/lib/supabase/client';
import { addDaysISO, calcAccuracy, formatDateBR, formatDurationHM, todayISO } from '@/lib/utils';
import { Sparkles, Loader2, FileBarChart2, AlertTriangle, Copy, Check, Crosshair, ChevronRight, FileText, Trash2, Calendar } from 'lucide-react';

export default function RelatoriosPage() {
  const aiName = useAiProviderName();
  const { userId, profile, subjects, topics, studyLogs, reviews, errors, simulados, reports } =
    useProfile();

  const today = todayISO();
  const [periodPreset, setPeriodPreset] = useState<'7' | '30' | '90' | 'all' | 'custom'>('30');
  const [startDate, setStartDate] = useState(addDaysISO(today, -30));
  const [endDate, setEndDate] = useState(today);
  const [subjectFilter, setSubjectFilter] = useState('');
  const [questionOrigin, setQuestionOrigin] = useState<'all' | 'estudo' | 'revisao' | 'simulado'>(
    'all'
  );

  // Mentor Gemini AI
  const [periodType, setPeriodType] = useState<'Semanal' | 'Mensal' | 'Anual'>('Semanal');
  const { aiJobs, runAiJob } = useGlobal();
  const reportJobId = `report:${profile?.id || 'default'}`;
  const reportJob = aiJobs[reportJobId];
  const generating = reportJob?.status === 'running';
  const errMsg = reportJob?.status === 'error' ? reportJob.error || null : null;

  // Relatório de Erros contextualizado por Matéria → Tópico / Subtópico
  type ErrorReportSection = {
    subject: string;
    topics: Array<{
      topic: string;
      error_count: number;
      points: string[];
    }>;
  };

  const [errReportSubjectId, setErrReportSubjectId] = useState('');
  const [errReportTopicIds, setErrReportTopicIds] = useState<string[]>([]);
  const [errReportPeriodMode, setErrReportPeriodMode] = useState<'all' | 'period'>('all');
  type SavedErrorReportFile = {
    id: string;
    created_at: string;
    date_label: string;
    scope_label: string;
    subject_id: string;
    error_count: number;
    complemented_from_date?: string | null;
    sections: ErrorReportSection[];
  };

  const [errReportOnlyWithErrors, setErrReportOnlyWithErrors] = useState(true);
  const [errorReportSections, setErrorReportSections] = useState<ErrorReportSection[] | null>(null);
  const [activeSavedReportId, setActiveSavedReportId] = useState<string | null>(null);
  const [localSavedReports, setLocalSavedReports] = useState<SavedErrorReportFile[]>([]);
  const [deletedReportIds, setDeletedReportIds] = useState<Set<string>>(new Set());
  const [summarizingErrors, setSummarizingErrors] = useState(false);
  const [errSummaryError, setErrSummaryError] = useState<string | null>(null);
  const [copiedErrorReport, setCopiedErrorReport] = useState(false);

  // Separa os relatórios de erros salvos na tabela ai_reports (period_type === 'Erros') dos diagnósticos do Mentor AI
  const mentorReports = useMemo(
    () => reports.filter((r) => String(r.period_type) !== 'Erros'),
    [reports]
  );

  const savedErrorReports = useMemo<SavedErrorReportFile[]>(() => {
    const fromDb: SavedErrorReportFile[] = reports
      .filter((r) => String(r.period_type) === 'Erros')
      .map((r) => {
        const snap = (r.metrics_snapshot || {}) as Record<string, unknown>;
        const sections = Array.isArray(snap.sections) ? (snap.sections as ErrorReportSection[]) : [];
        const dt = r.created_at ? new Date(r.created_at) : new Date();
        const dateLabel =
          (typeof snap.date_label === 'string' && snap.date_label) ||
          `${dt.toLocaleDateString('pt-BR')} · ${dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        return {
          id: r.id,
          created_at: r.created_at,
          date_label: dateLabel,
          scope_label:
            (typeof snap.scope_label === 'string' && snap.scope_label) ||
            r.period_label ||
            'Todas as matérias',
          subject_id: typeof snap.subject_id === 'string' ? snap.subject_id : '',
          error_count: typeof snap.error_count === 'number' ? snap.error_count : 0,
          complemented_from_date:
            typeof snap.complemented_from_date === 'string' ? snap.complemented_from_date : null,
          sections,
        };
      })
      .filter((item) => item.sections.length > 0);

    const byId = new Map<string, SavedErrorReportFile>();
    for (const item of [...localSavedReports, ...fromDb]) {
      if (deletedReportIds.has(item.id)) continue;
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [reports, localSavedReports, deletedReportIds]);

  // Abre automaticamente o arquivo mais recente ao entrar na página se nenhum estiver aberto
  useEffect(() => {
    if (!activeSavedReportId && !errorReportSections && savedErrorReports.length > 0) {
      const latest = savedErrorReports[0];
      setActiveSavedReportId(latest.id);
      setErrorReportSections(latest.sections);
    }
  }, [savedErrorReports, activeSavedReportId, errorReportSections]);

  // Encontra o relatório anterior mais recente para o mesmo escopo (para complementar automaticamente)
  const previousSavedForScope = useMemo(() => {
    return (
      savedErrorReports.find((r) => (r.subject_id || '') === (errReportSubjectId || '')) ||
      null
    );
  }, [savedErrorReports, errReportSubjectId]);

  const activeSavedReport = useMemo(
    () => savedErrorReports.find((r) => r.id === activeSavedReportId) || null,
    [savedErrorReports, activeSavedReportId]
  );

  function openSavedErrorReport(file: SavedErrorReportFile) {
    setActiveSavedReportId(file.id);
    setErrorReportSections(file.sections);
    setErrSummaryError(null);
  }

  async function handleDeleteSavedErrorReport(id: string) {
    setDeletedReportIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    if (activeSavedReportId === id) {
      const remaining = savedErrorReports.filter((r) => r.id !== id);
      if (remaining.length > 0) {
        setActiveSavedReportId(remaining[0].id);
        setErrorReportSections(remaining[0].sections);
      } else {
        setActiveSavedReportId(null);
        setErrorReportSections(null);
      }
    }
    try {
      const supabase = createClient();
      await supabase.from('ai_reports').delete().eq('id', id);
    } catch {
      // ignore
    }
  }

  const subjectMap = useMemo(() => {
    const m = new Map<string, (typeof subjects)[number]>();
    subjects.forEach((s) => m.set(s.id, s));
    return m;
  }, [subjects]);

  const topicMap = useMemo(() => {
    const m = new Map<string, (typeof topics)[number]>();
    topics.forEach((t) => m.set(t.id, t));
    return m;
  }, [topics]);

  // Decodifica questões salvas com marcador <!--SF_Q_JSON:...--> sem vazar JSON
  function extractCleanErrorData(rawText: string, userAns: string, correctAns: string) {
    const marker = '<!--SF_Q_JSON:';
    const raw = (rawText || '').trim();
    const idx = raw.indexOf(marker);
    if (idx !== -1) {
      const start = idx + marker.length;
      const end = raw.indexOf('-->', start);
      if (end !== -1) {
        try {
          const parsed = JSON.parse(raw.slice(start, end)) as {
            statement?: string;
            options?: Array<{ letter?: string; text?: string }>;
          };
          const norm = (s: string) => (s || '').trim().toUpperCase();
          const uLetter = norm(userAns);
          const cLetter = norm(correctAns);
          const uOpt = parsed.options?.find((o) => norm(o.letter || '') === uLetter)?.text || '';
          const cOpt = parsed.options?.find((o) => norm(o.letter || '') === cLetter)?.text || '';
          return {
            statement: (parsed.statement || '').replace(/\s+/g, ' ').trim(),
            markedText: uOpt.replace(/\s+/g, ' ').trim(),
            correctText: cOpt.replace(/\s+/g, ' ').trim(),
          };
        } catch {
          // fallback abaixo
        }
      }
    }
    const stripped = raw.replace(/<!--SF_Q_JSON:[\s\S]*?-->/g, '').replace(/\s+/g, ' ').trim();
    return {
      statement: stripped,
      markedText: '',
      correctText: '',
    };
  }

  // Tópicos ordenados da matéria selecionada no Relatório de Erros (preservando hierarquia de subtópicos ↳)
  const errReportSubjectTopics = useMemo(() => {
    if (!errReportSubjectId) return [];
    return topics
      .filter((t) => t.subject_id === errReportSubjectId)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }, [topics, errReportSubjectId]);

  // Mapa de contagem de erros por tópico (para exibir nos chips de seleção)
  const topicErrorCountMap = useMemo(() => {
    const map = new Map<string, { notebook: number; logWrong: number }>();
    const add = (tid: string, kind: 'notebook' | 'logWrong', qty: number) => {
      if (!tid || qty <= 0) return;
      const cur = map.get(tid) || { notebook: 0, logWrong: 0 };
      cur[kind] += qty;
      map.set(tid, cur);
    };
    errors.forEach((e) => {
      if (errReportSubjectId && e.subject_id !== errReportSubjectId) return;
      if (errReportPeriodMode === 'period') {
        const d = (e.created_at || '').slice(0, 10);
        if (d && (d < startDate || d > endDate)) return;
      }
      if (e.topic_id) add(e.topic_id, 'notebook', 1);
    });
    studyLogs.forEach((l) => {
      if (errReportSubjectId && l.subject_id !== errReportSubjectId) return;
      if (errReportPeriodMode === 'period' && (l.study_date < startDate || l.study_date > endDate)) return;
      const wrong = Math.max(0, (l.questions_total || 0) - (l.questions_correct || 0));
      if (l.topic_id && wrong > 0) add(l.topic_id, 'logWrong', wrong);
    });
    return map;
  }, [errors, studyLogs, errReportSubjectId, errReportPeriodMode, startDate, endDate]);

  // Expande tópicos-pai selecionados para incluir automaticamente seus subtópicos ↳ filhos
  const effectiveTopicIdSet = useMemo(() => {
    if (errReportTopicIds.length === 0) return null;
    const set = new Set<string>(errReportTopicIds);
    if (errReportSubjectTopics.length > 0) {
      for (let i = 0; i < errReportSubjectTopics.length; i++) {
        const t = errReportSubjectTopics[i];
        if (!set.has(t.id)) continue;
        if (!t.title.trim().startsWith('↳')) {
          for (let j = i + 1; j < errReportSubjectTopics.length; j++) {
            const sub = errReportSubjectTopics[j];
            if (sub.title.trim().startsWith('↳')) {
              set.add(sub.id);
            } else {
              break;
            }
          }
        }
      }
    }
    return set;
  }, [errReportTopicIds, errReportSubjectTopics]);

  const errReportFilteredErrors = useMemo(() => {
    return errors.filter((e) => {
      if (errReportSubjectId && e.subject_id !== errReportSubjectId) return false;
      if (effectiveTopicIdSet && (!e.topic_id || !effectiveTopicIdSet.has(e.topic_id))) return false;
      if (errReportPeriodMode === 'period') {
        const d = (e.created_at || '').slice(0, 10);
        if (d && (d < startDate || d > endDate)) return false;
      }
      return true;
    });
  }, [errors, errReportSubjectId, effectiveTopicIdSet, errReportPeriodMode, startDate, endDate]);

  const errReportFilteredLogs = useMemo(() => {
    return studyLogs.filter((l) => {
      if (errReportSubjectId && l.subject_id !== errReportSubjectId) return false;
      if (effectiveTopicIdSet && (!l.topic_id || !effectiveTopicIdSet.has(l.topic_id))) return false;
      if (errReportPeriodMode === 'period' && (l.study_date < startDate || l.study_date > endDate)) return false;
      return l.questions_total > 0;
    });
  }, [studyLogs, errReportSubjectId, effectiveTopicIdSet, errReportPeriodMode, startDate, endDate]);

  // Ranking "Onde você mais errou" (por Matéria e por Tópico/Subtópico)
  const errorReportAnalytics = useMemo(() => {
    const byTopic = new Map<
      string,
      {
        key: string;
        subjectId: string;
        subjectName: string;
        topicId: string | null;
        topicTitle: string;
        notebookErrors: number;
        logWrong: number;
        logTotal: number;
        logCorrect: number;
      }
    >();

    const ensureTopic = (sid: string, tid: string | null) => {
      const key = `${sid}::${tid || 'geral'}`;
      let row = byTopic.get(key);
      if (!row) {
        const sub = subjectMap.get(sid);
        const top = tid ? topicMap.get(tid) : null;
        row = {
          key,
          subjectId: sid,
          subjectName: sub?.name || 'Matéria',
          topicId: tid,
          topicTitle: top?.title || 'Geral da matéria (sem tópico)',
          notebookErrors: 0,
          logWrong: 0,
          logTotal: 0,
          logCorrect: 0,
        };
        byTopic.set(key, row);
      }
      return row;
    };

    errReportFilteredErrors.forEach((e) => {
      const tRow = ensureTopic(e.subject_id, e.topic_id);
      tRow.notebookErrors += 1;
    });

    errReportFilteredLogs.forEach((l) => {
      const wrong = Math.max(0, (l.questions_total || 0) - (l.questions_correct || 0));
      if (l.topic_id || wrong > 0) {
        const tRow = ensureTopic(l.subject_id, l.topic_id);
        tRow.logWrong += wrong;
        tRow.logTotal += l.questions_total || 0;
        tRow.logCorrect += l.questions_correct || 0;
      }
    });

    const rankedTopics = Array.from(byTopic.values())
      .filter((r) => r.notebookErrors > 0 || r.logWrong > 0)
      .sort((a, b) => (b.notebookErrors * 2 + b.logWrong) - (a.notebookErrors * 2 + a.logWrong));

    const totalLogWrong = errReportFilteredLogs.reduce(
      (acc, l) => acc + Math.max(0, (l.questions_total || 0) - (l.questions_correct || 0)),
      0
    );

    return {
      rankedTopics,
      totalNotebookErrors: errReportFilteredErrors.length,
      totalLogWrong,
    };
  }, [errReportFilteredErrors, errReportFilteredLogs, subjectMap, topicMap]);

  const errReportScopeLabel = useMemo(() => {
    const subName = errReportSubjectId ? subjectMap.get(errReportSubjectId)?.name || 'Matéria' : 'Todas as matérias';
    const topicPart =
      errReportTopicIds.length === 0
        ? ''
        : errReportTopicIds.length === 1
        ? ` · ${topicMap.get(errReportTopicIds[0])?.title || '1 tópico'}`
        : ` · ${errReportTopicIds.length} tópicos/subtópicos`;
    const periodPart =
      errReportPeriodMode === 'period' ? ` (${formatDateBR(startDate)} a ${formatDateBR(endDate)})` : '';
    return `${subName}${topicPart}${periodPart}`;
  }, [errReportSubjectId, errReportTopicIds, errReportPeriodMode, startDate, endDate, subjectMap, topicMap]);

  // Monta texto limpo e bonito para copiar (sem prompt e sem JSON)
  const plainCopyErrorReportText = useMemo(() => {
    if (!errorReportSections || errorReportSections.length === 0) return '';
    const blocks: string[] = [];
    for (const sec of errorReportSections) {
      for (const t of sec.topics || []) {
        const header = `${sec.subject} → ${t.topic}${t.error_count ? ` (${t.error_count} ${t.error_count === 1 ? 'erro' : 'erros'})` : ''}`;
        const bullets = (t.points || []).map((p) => `• ${p.trim()}`).join('\n');
        blocks.push(`${header}\n${bullets}`);
      }
    }
    return blocks.join('\n\n');
  }, [errorReportSections]);

  function toggleErrReportTopic(topicId: string) {
    setErrorReportSections(null);
    setErrReportTopicIds((prev) =>
      prev.includes(topicId) ? prev.filter((id) => id !== topicId) : [...prev, topicId]
    );
  }

  async function handleCopyErrorReport() {
    if (!plainCopyErrorReportText) return;
    try {
      await navigator.clipboard.writeText(plainCopyErrorReportText);
      setCopiedErrorReport(true);
      setTimeout(() => setCopiedErrorReport(false), 2200);
    } catch {
      setErrSummaryError('Não foi possível copiar automaticamente.');
    }
  }

  async function handleGenerateErrorReport() {
    if (errReportFilteredErrors.length === 0) {
      setErrSummaryError('Não há erros registrados no Caderno de Erros para o filtro selecionado.');
      return;
    }
    setSummarizingErrors(true);
    setErrSummaryError(null);
    try {
      // Agrupa por Matéria -> Tópico com dados limpos (sem <!--SF_Q_JSON-->)
      const bySubject = new Map<
        string,
        Map<
          string,
          Array<{
            enunciado: string;
            marcou: string;
            gabarito: string;
            causa: string;
            regra_de_ouro: string;
            explicacao: string;
          }>
        >
      >();

      const clip = (s: string, max: number) => {
        const clean = (s || '').replace(/\s+/g, ' ').trim();
        return clean.length > max ? `${clean.slice(0, max).trim()}...` : clean;
      };

      for (const e of errReportFilteredErrors.slice(0, 60)) {
        const subName = subjectMap.get(e.subject_id)?.name || 'Matéria';
        const topTitle = e.topic_id ? topicMap.get(e.topic_id)?.title || 'Geral da matéria' : 'Geral da matéria';
        if (!bySubject.has(subName)) bySubject.set(subName, new Map());
        const tMap = bySubject.get(subName)!;
        if (!tMap.has(topTitle)) tMap.set(topTitle, []);
        const cleanQ = extractCleanErrorData(e.question_text, e.user_answer, e.correct_answer);
        tMap.get(topTitle)!.push({
          enunciado: clip(cleanQ.statement, 220),
          marcou: cleanQ.markedText
            ? `${e.user_answer}: ${clip(cleanQ.markedText, 140)}`
            : e.user_answer || '',
          gabarito: cleanQ.correctText
            ? `${e.correct_answer}: ${clip(cleanQ.correctText, 140)}`
            : e.correct_answer || '',
          causa: e.error_cause || '',
          regra_de_ouro: clip(e.golden_rule, 220),
          explicacao: clip(e.explanation, 240),
        });
      }

      const groupedErrors = Array.from(bySubject.entries()).map(([subject, tMap]) => ({
        subject,
        topics: Array.from(tMap.entries())
          .sort((a, b) => b[1].length - a[1].length)
          .map(([topic, items]) => ({
            topic,
            error_count: items.length,
            errors: items,
          })),
      }));

      const prevSnap = previousSavedForScope
        ? {
            date: previousSavedForScope.date_label,
            scopeLabel: previousSavedForScope.scope_label,
            sections: previousSavedForScope.sections,
          }
        : null;

      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'summarize_error_report',
          profileName: profile?.name || 'Concurso Público',
          scopeLabel: errReportScopeLabel,
          groupedErrors,
          previousReport: prevSnap,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data?.data?.sections)) {
        throw new Error(data?.error || 'Falha ao gerar relatório de erros.');
      }
      const newSections = data.data.sections as ErrorReportSection[];
      setErrorReportSections(newSections);

      // Monta texto limpo e salva automaticamente como arquivo datado no banco (ai_reports)
      const now = new Date();
      const dateLabel = `${now.toLocaleDateString('pt-BR')} · ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
      const plainText = newSections
        .flatMap((sec) =>
          (sec.topics || []).map((t) => {
            const header = `${sec.subject} → ${t.topic}${t.error_count ? ` (${t.error_count} ${t.error_count === 1 ? 'erro' : 'erros'})` : ''}`;
            const bullets = (t.points || []).map((pt) => `• ${pt.trim()}`).join('\n');
            return `${header}\n${bullets}`;
          })
        )
        .join('\n\n');

      const snapshotPayload = {
        kind: 'error_report',
        date_label: dateLabel,
        scope_label: errReportScopeLabel,
        subject_id: errReportSubjectId || '',
        topic_ids: errReportTopicIds,
        error_count: errReportFilteredErrors.length,
        complemented_from_date: prevSnap?.date || null,
        sections: newSections,
      };

      let savedId = `local-err-${Date.now()}`;
      if (profile?.id && userId) {
        try {
          const supabase = createClient();
          const { data: inserted } = await supabase
            .from('ai_reports')
            .insert({
              user_id: userId,
              profile_id: profile.id,
              period_type: 'Erros',
              period_label: `${now.toLocaleDateString('pt-BR')} · ${errReportScopeLabel}`,
              content_markdown: plainText || 'Relatório de Erros',
              metrics_snapshot: snapshotPayload,
            })
            .select('id, created_at')
            .single();
          if (inserted?.id) {
            savedId = inserted.id;
          }
        } catch {
          // mantém salvo localmente na sessão se houver falha pontual de rede
        }
      }

      const newFile: SavedErrorReportFile = {
        id: savedId,
        created_at: now.toISOString(),
        date_label: dateLabel,
        scope_label: errReportScopeLabel,
        subject_id: errReportSubjectId || '',
        error_count: errReportFilteredErrors.length,
        complemented_from_date: prevSnap?.date || null,
        sections: newSections,
      };
      setLocalSavedReports((prev) => [newFile, ...prev]);
      setActiveSavedReportId(savedId);
    } catch (e) {
      setErrSummaryError(e instanceof Error ? e.message : 'Erro ao gerar relatório de erros.');
    } finally {
      setSummarizingErrors(false);
    }
  }

  function applyPreset(p: '7' | '30' | '90' | 'all') {
    setPeriodPreset(p);
    setEndDate(today);
    setStartDate(p === 'all' ? '2020-01-01' : addDaysISO(today, -Number(p)));
  }

  // Filtragem consistente do período e matéria
  const periodLogs = useMemo(
    () =>
      studyLogs.filter(
        (l) =>
          l.study_date >= startDate &&
          l.study_date <= endDate &&
          (!subjectFilter || l.subject_id === subjectFilter)
      ),
    [studyLogs, startDate, endDate, subjectFilter]
  );

  const periodSimulados = useMemo(
    () => simulados.filter((s) => s.exam_date >= startDate && s.exam_date <= endDate),
    [simulados, startDate, endDate]
  );

  const periodReviews = useMemo(
    () => reviews.filter((r) => !subjectFilter || r.subject_id === subjectFilter),
    [reviews, subjectFilter]
  );

  const periodErrors = useMemo(
    () => errors.filter((e) => !subjectFilter || e.subject_id === subjectFilter),
    [errors, subjectFilter]
  );

  // 1. Consistência e Carga de Estudo
  const totalSeconds = periodLogs.reduce((a, b) => a + b.duration_seconds, 0);
  const sessionsCount = periodLogs.length;
  const activeDays = new Set(periodLogs.map((l) => l.study_date)).size;
  const rangeDaysCount = Math.max(
    1,
    Math.min(
      365,
      Math.round(
        (new Date(endDate).getTime() - new Date(startDate).getTime()) / 86400000
      ) + 1
    )
  );
  const plannedHours = Math.round(((rangeDaysCount * 5) / 7) * (profile?.daily_hours_goal || 4));
  const realizedHours = Number((totalSeconds / 3600).toFixed(1));

  // 2. Desempenho em Questões separado por origem
  const studyOriginLogs = periodLogs.filter(
    (l) => !l.method.toLowerCase().includes('revis')
  );
  const reviewOriginLogs = periodLogs.filter((l) =>
    l.method.toLowerCase().includes('revis')
  );

  const qStudyTotal = studyOriginLogs.reduce((a, b) => a + b.questions_total, 0);
  const qStudyCorrect = studyOriginLogs.reduce((a, b) => a + b.questions_correct, 0);
  const qRevTotal = reviewOriginLogs.reduce((a, b) => a + b.questions_total, 0);
  const qRevCorrect = reviewOriginLogs.reduce((a, b) => a + b.questions_correct, 0);
  const qSimTotal = periodSimulados.reduce((a, b) => a + b.total_questions, 0);
  const qSimCorrect = periodSimulados.reduce((a, b) => a + b.correct_answers, 0);

  const displayedQ =
    questionOrigin === 'estudo'
      ? { total: qStudyTotal, correct: qStudyCorrect }
      : questionOrigin === 'revisao'
      ? { total: qRevTotal, correct: qRevCorrect }
      : questionOrigin === 'simulado'
      ? { total: qSimTotal, correct: qSimCorrect }
      : {
          total: qStudyTotal + qRevTotal + qSimTotal,
          correct: qStudyCorrect + qRevCorrect + qSimCorrect,
        };

  // 3. Progresso (Cobertura) vs Domínio (Revisados + Acertos)
  const relevantTopics = topics.filter(
    (t) => !subjectFilter || t.subject_id === subjectFilter
  );
  const reviewedTopicIds = new Set(
    periodReviews.filter((r) => r.completed).map((r) => r.topic_id)
  );
  const notStartedTopics = relevantTopics.filter((t) => !t.studied).length;
  const studiedOnlyTopics = relevantTopics.filter(
    (t) => t.studied && !reviewedTopicIds.has(t.id)
  ).length;
  const reviewedTopics = relevantTopics.filter(
    (t) => t.studied && reviewedTopicIds.has(t.id)
  ).length;

  // 4. Revisões
  const revPending = periodReviews.filter((r) => !r.completed && r.due_date >= today).length;
  const revOverdue = periodReviews.filter((r) => !r.completed && r.due_date < today).length;
  const revDone = periodReviews.filter((r) => r.completed).length;

  // 5. Causas de erro e prioridades explicadas
  const causeCounts: Record<string, number> = {};
  periodErrors.forEach((e) => {
    causeCounts[e.error_cause] = (causeCounts[e.error_cause] || 0) + 1;
  });
  const topCauses = Object.entries(causeCounts).sort((a, b) => b[1] - a[1]);

  const targetAcc = profile?.target_accuracy || 80;
  const subjectBreakdown = subjects
    .filter((s) => !subjectFilter || s.id === subjectFilter)
    .map((s) => {
      const sLogs = periodLogs.filter((l) => l.subject_id === s.id);
      const q = sLogs.reduce((a, b) => a + b.questions_total, 0);
      const c = sLogs.reduce((a, b) => a + b.questions_correct, 0);
      const sTopics = topics.filter((t) => t.subject_id === s.id);
      const sStudied = sTopics.filter((t) => t.studied).length;
      const sErr = periodErrors.filter((e) => e.subject_id === s.id).length;
      return {
        subject: s,
        q,
        c,
        acc: calcAccuracy(c, q),
        coveragePct: sTopics.length ? Math.round((sStudied / sTopics.length) * 100) : 0,
        sStudied,
        sTotal: sTopics.length,
        sErr,
      };
    });

  function handleGenerateReport() {
    if (!profile || !userId) return;
    const profileIdSnap = profile.id;
    const profileNameSnap = profile.name;
    const userIdSnap = userId;
    const periodTypeSnap = periodType;
    const todaySnap = today;
    const metricsSummary = {
      concurso: profileNameSnap,
      periodo: `${formatDateBR(startDate)} a ${formatDateBR(endDate)}`,
      horas_liquidas: realizedHours,
      horas_planejadas: plannedHours,
      sessoes: sessionsCount,
      dias_ativos: activeDays,
      questoes_total: displayedQ.total,
      questoes_acertos: displayedQ.correct,
      taxa_acertos_pct: calcAccuracy(displayedQ.correct, displayedQ.total),
      revisoes_atrasadas: revOverdue,
      revisoes_concluidas: revDone,
      erros_total: periodErrors.length,
      simulados_total: periodSimulados.length,
    };

    runAiJob({
      id: reportJobId,
      kind: 'report',
      label: `Gerando diagnóstico ${periodTypeSnap} do Mentor Gemini`,
      route: `/p/${profileIdSnap}/relatorios`,
      successMsg: `Diagnóstico ${periodTypeSnap} do Mentor Gemini salvo!`,
      task: async () => {
        const res = await fetch('/api/gemini', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'report',
            profileName: profileNameSnap,
            periodType: periodTypeSnap,
            metricsSummary,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || 'Erro ao gerar relatório.');
        return json.data.markdown as string;
      },
      onDone: async (markdown) => {
        const supabase = createClient();
        await supabase.from('ai_reports').insert({
          user_id: userIdSnap,
          profile_id: profileIdSnap,
          period_type: periodTypeSnap,
          period_label: `${periodTypeSnap} · ${formatDateBR(todaySnap)}`,
          content_markdown: markdown,
          metrics_snapshot: metricsSummary,
        });
      },
    });
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho com concurso, período e quantidade de dados usada */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Relatórios & Mentor {aiName} AI
            </h1>
            <p className="text-xs sm:text-sm text-muted-theme mt-1">
              <strong>{profile?.name}</strong> · Período: {formatDateBR(startDate)} a{' '}
              {formatDateBR(endDate)} · Base: {sessionsCount} sessões, {displayedQ.total} questões,{' '}
              {periodSimulados.length} simulados.
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['7', '30', '90', 'all'] as const).map((p) => (
              <button
                key={p}
                onClick={() => applyPreset(p)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  periodPreset === p ? 'bg-teal-600 text-white' : 'card-surface'
                }`}
              >
                {p === 'all' ? 'Tudo' : `${p}d`}
              </button>
            ))}
          </div>
        </div>

        <div className="card-surface rounded-2xl p-3.5 flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-muted-theme font-bold">De:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPeriodPreset('custom');
              }}
              className="rounded-xl subtle-surface border border-theme px-2.5 py-1.5"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-muted-theme font-bold">Até:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPeriodPreset('custom');
              }}
              className="rounded-xl subtle-surface border border-theme px-2.5 py-1.5"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl subtle-surface border border-theme px-3 py-1.5 sm:ml-auto font-semibold"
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

      {/* 1. Consistência e Carga + 2. Desempenho em Questões */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-surface rounded-3xl p-6 space-y-4">
          <h2 className="font-bold text-base">1. Consistência e Carga de Estudo</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="subtle-surface rounded-2xl p-3.5">
              <p className="text-muted-theme">Horas líquidas</p>
              <p className="text-xl font-extrabold mt-0.5">{formatDurationHM(totalSeconds)}</p>
              <p className="text-muted-theme mt-0.5">Meta estimada: {plannedHours}h</p>
            </div>
            <div className="subtle-surface rounded-2xl p-3.5">
              <p className="text-muted-theme">Sessões & Dias ativos</p>
              <p className="text-xl font-extrabold mt-0.5">{activeDays} dias</p>
              <p className="text-muted-theme mt-0.5">{sessionsCount} sessões registradas</p>
            </div>
          </div>
        </div>

        <div className="card-surface rounded-3xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-base">2. Desempenho em Questões</h2>
            <div className="flex gap-1 text-[11px] font-bold">
              {(
                [
                  { id: 'all', label: 'Todas' },
                  { id: 'estudo', label: 'Estudo' },
                  { id: 'revisao', label: 'Revisão' },
                  { id: 'simulado', label: 'Simulado' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setQuestionOrigin(tab.id)}
                  className={`px-2.5 py-1 rounded-lg ${
                    questionOrigin === tab.id ? 'bg-teal-600 text-white' : 'subtle-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="subtle-surface rounded-2xl p-4 flex items-baseline justify-between gap-3">
            <div>
              <p className="text-2xl font-extrabold text-teal-600">
                {calcAccuracy(displayedQ.correct, displayedQ.total)}%
              </p>
              <p className="text-xs text-muted-theme mt-0.5">
                <strong>{displayedQ.correct}</strong> acertos de{' '}
                <strong>{displayedQ.total}</strong> questões
              </p>
            </div>
            <p className="text-xs text-muted-theme">Meta: {targetAcc}%</p>
          </div>
        </div>
      </div>

      {/* 3. Cobertura vs Domínio + 4. Revisões & Simulados */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card-surface rounded-3xl p-6 space-y-4">
          <div>
            <h2 className="font-bold text-base">3. Cobertura vs. Domínio do Edital</h2>
            <p className="text-xs text-muted-theme">
              Marcar como estudado mostra cobertura; domínio exige revisões concluídas e acerto alto.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="subtle-surface rounded-2xl p-3">
              <p className="text-lg font-extrabold">{notStartedTopics}</p>
              <p className="text-muted-theme">Não iniciados</p>
            </div>
            <div className="rounded-2xl p-3 bg-blue-500/10 text-blue-800 dark:text-blue-200">
              <p className="text-lg font-extrabold">{studiedOnlyTopics}</p>
              <p>Estudados</p>
            </div>
            <div className="rounded-2xl p-3 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200">
              <p className="text-lg font-extrabold">{reviewedTopics}</p>
              <p>Revisados</p>
            </div>
          </div>

          <div className="space-y-2 max-h-48 overflow-y-auto pr-1 text-xs">
            {subjectBreakdown.map((row) => (
              <div
                key={row.subject.id}
                className="subtle-surface rounded-xl px-3 py-2 flex items-center justify-between gap-2"
              >
                <span className="font-semibold truncate">{row.subject.name}</span>
                <span className="shrink-0 text-muted-theme">
                  Edital: <strong>{row.sStudied}/{row.sTotal}</strong> · Questões:{' '}
                  <strong>{row.q > 0 ? `${row.c}/${row.q} (${row.acc}%)` : '—'}</strong>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card-surface rounded-3xl p-6 space-y-4">
          <h2 className="font-bold text-base">4. Revisões, Simulados & Causas de Erro</h2>
          <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="rounded-2xl p-3 bg-rose-500/10 text-rose-700 dark:text-rose-300">
              <p className="text-lg font-extrabold">{revOverdue}</p>
              <p>Atrasadas</p>
            </div>
            <div className="subtle-surface rounded-2xl p-3">
              <p className="text-lg font-extrabold">{revPending}</p>
              <p className="text-muted-theme">Programadas</p>
            </div>
            <div className="rounded-2xl p-3 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <p className="text-lg font-extrabold">{revDone}</p>
              <p>Concluídas</p>
            </div>
          </div>

          <div className="subtle-surface rounded-2xl p-3.5 text-xs space-y-1">
            <p className="font-bold">Simulados no período: {periodSimulados.length}</p>
            {periodSimulados.length > 0 ? (
              <p className="text-muted-theme">
                Desempenho em simulados: <strong>{qSimCorrect}</strong> de{' '}
                <strong>{qSimTotal}</strong> questões ({calcAccuracy(qSimCorrect, qSimTotal)}%).
              </p>
            ) : (
              <p className="text-muted-theme">Nenhum simulado registrado neste período.</p>
            )}
          </div>

          {topCauses.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                Principais causas de erro ({periodErrors.length} erros)
              </p>
              <div className="flex flex-wrap gap-1.5">
                {topCauses.map(([cause, count]) => (
                  <span
                    key={cause}
                    className="text-xs px-2.5 py-1 rounded-full bg-rose-500/12 text-rose-700 dark:text-rose-300 font-semibold"
                  >
                    {cause}: {count}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Relatório de Erros Contextualizado */}
      <div className="card-surface rounded-3xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <Crosshair className="w-5 h-5 text-rose-500" />
              Relatório de Erros
            </h2>
            <p className="text-xs text-muted-theme">
              Resumo visual e contextualizado dos pontos que você errou e confundiu em cada matéria e tópico.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-bold shrink-0">
            <button
              type="button"
              onClick={() => {
                setErrReportPeriodMode('all');
                setErrorReportSections(null);
              }}
              className={`px-3 py-1.5 rounded-xl ${
                errReportPeriodMode === 'all' ? 'bg-teal-600 text-white' : 'subtle-surface'
              }`}
            >
              Todo o histórico
            </button>
            <button
              type="button"
              onClick={() => {
                setErrReportPeriodMode('period');
                setErrorReportSections(null);
              }}
              className={`px-3 py-1.5 rounded-xl ${
                errReportPeriodMode === 'period' ? 'bg-teal-600 text-white' : 'subtle-surface'
              }`}
            >
              Período acima
            </button>
          </div>
        </div>

        {/* Filtros de Matéria, Tópicos e Subtópicos */}
        <div className="subtle-surface rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <label className="font-bold text-muted-theme">Matéria:</label>
            <select
              value={errReportSubjectId}
              onChange={(e) => {
                setErrReportSubjectId(e.target.value);
                setErrReportTopicIds([]);
                setErrorReportSections(null);
              }}
              className="rounded-xl card-surface border border-theme px-3 py-2 font-semibold min-w-[220px]"
            >
              <option value="">Todas as matérias</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            {errReportSubjectId && (
              <>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-semibold text-muted-theme">
                  <input
                    type="checkbox"
                    checked={errReportOnlyWithErrors}
                    onChange={(e) => setErrReportOnlyWithErrors(e.target.checked)}
                    className="rounded accent-teal-600"
                  />
                  Só tópicos com erros
                </label>
                {errReportTopicIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrReportTopicIds([]);
                      setErrorReportSections(null);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/12 text-rose-600 dark:text-rose-300 font-bold"
                  >
                    Limpar seleção ({errReportTopicIds.length})
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={handleGenerateErrorReport}
              disabled={summarizingErrors || errReportFilteredErrors.length === 0}
              className="sm:ml-auto px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {summarizingErrors ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {summarizingErrors
                ? 'Analisando seus erros...'
                : previousSavedForScope
                ? `Gerar & Complementar (${errReportFilteredErrors.length})`
                : `Gerar Relatório de Erros (${errReportFilteredErrors.length})`}
            </button>
          </div>

          {errReportSubjectId && (
            <div className="space-y-2">
              <p className="text-[11px] font-bold text-muted-theme">
                Tópicos e Subtópicos (clique para filtrar — deixar vazio inclui toda a matéria; tópico-pai inclui seus subtópicos ↳):
              </p>
              <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto pr-1">
                {(() => {
                  const visibleTopics = errReportSubjectTopics.filter((t) => {
                    if (!errReportOnlyWithErrors) return true;
                    const c = topicErrorCountMap.get(t.id);
                    return (c?.notebook || 0) + (c?.logWrong || 0) > 0;
                  });
                  if (visibleTopics.length === 0) {
                    return (
                      <p className="text-xs text-muted-theme italic py-1">
                        Nenhum tópico com erro registrado nesta matéria.{' '}
                        {errReportOnlyWithErrors && (
                          <button
                            type="button"
                            onClick={() => setErrReportOnlyWithErrors(false)}
                            className="underline font-bold text-teal-600"
                          >
                            Ver todos os tópicos
                          </button>
                        )}
                      </p>
                    );
                  }
                  return visibleTopics.map((t) => {
                    const isSub = t.title.trim().startsWith('↳');
                    const selected = errReportTopicIds.includes(t.id);
                    const c = topicErrorCountMap.get(t.id);
                    const totalErr = (c?.notebook || 0) + (c?.logWrong || 0);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleErrReportTopic(t.id)}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition border text-left ${
                          selected
                            ? 'bg-rose-600 text-white border-rose-600'
                            : isSub
                            ? 'card-surface border-theme/70 text-muted-theme hover:border-rose-400'
                            : 'card-surface border-theme hover:border-rose-400'
                        }`}
                      >
                        <span>{t.title}</span>
                        {totalErr > 0 && (
                          <span
                            className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                              selected
                                ? 'bg-white/20 text-white'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            }`}
                          >
                            {totalErr}
                          </span>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Arquivos salvos de Relatório de Erros */}
        {savedErrorReports.length > 0 && (
          <div className="subtle-surface rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs font-extrabold flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-teal-600" />
                Arquivos salvos ({savedErrorReports.length})
              </p>
              {previousSavedForScope && (
                <span className="text-[11px] text-muted-theme">
                  Próxima geração complementará o arquivo de <strong>{previousSavedForScope.date_label}</strong>
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1">
              {savedErrorReports.map((file) => {
                const isActive = activeSavedReportId === file.id;
                return (
                  <div
                    key={file.id}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] transition ${
                      isActive
                        ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                        : 'card-surface border-theme hover:border-teal-500/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => openSavedErrorReport(file)}
                      className="inline-flex items-center gap-1.5 text-left"
                    >
                      <Calendar className="w-3 h-3 shrink-0 opacity-80" />
                      <span className="font-bold">{file.date_label}</span>
                      <span className={isActive ? 'text-white/85' : 'text-muted-theme'}>
                        · {file.scope_label}
                      </span>
                      {file.complemented_from_date && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                          }`}
                        >
                          Complementado
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedErrorReport(file.id)}
                      title="Excluir este arquivo salvo"
                      className={`p-0.5 rounded-md transition ${
                        isActive
                          ? 'hover:bg-white/20 text-white/80 hover:text-white'
                          : 'hover:bg-rose-500/15 text-muted-theme hover:text-rose-500'
                      }`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Ranking Onde Você Mais Errou + Resumo Visual Contextualizado */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Coluna esquerda: Onde mais errou */}
          <div className="lg:col-span-5 subtle-surface rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold">
                Onde você mais errou
              </p>
              <span className="text-[11px] text-muted-theme font-semibold">
                {errorReportAnalytics.totalNotebookErrors} no Caderno · {errorReportAnalytics.totalLogWrong} em logs
              </span>
            </div>

            {errorReportAnalytics.rankedTopics.length === 0 ? (
              <p className="text-xs text-muted-theme py-4 text-center">
                Nenhum erro encontrado para este filtro.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1 text-xs">
                {errorReportAnalytics.rankedTopics.slice(0, 12).map((row, idx) => {
                  const maxScore = Math.max(
                    1,
                    errorReportAnalytics.rankedTopics[0].notebookErrors * 2 +
                      errorReportAnalytics.rankedTopics[0].logWrong
                  );
                  const pct = Math.max(
                    8,
                    Math.round(((row.notebookErrors * 2 + row.logWrong) / maxScore) * 100)
                  );
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => {
                        setErrReportSubjectId(row.subjectId);
                        setErrReportTopicIds(row.topicId ? [row.topicId] : []);
                        setErrorReportSections(null);
                      }}
                      title="Clique para filtrar este tópico"
                      className="w-full text-left card-surface rounded-xl px-3 py-2 space-y-1 hover:ring-1 hover:ring-rose-500/50 transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">
                          <span className="text-rose-500 font-extrabold mr-1">#{idx + 1}</span>
                          {!errReportSubjectId && (
                            <span className="text-muted-theme font-normal mr-1">[{row.subjectName}]</span>
                          )}
                          {row.topicTitle}
                        </span>
                        <span className="shrink-0 text-[11px] font-bold text-rose-600 dark:text-rose-300">
                          {row.notebookErrors > 0 ? `${row.notebookErrors} caderno` : ''}
                          {row.notebookErrors > 0 && row.logWrong > 0 ? ' · ' : ''}
                          {row.logWrong > 0
                            ? `${row.logWrong} erros (${calcAccuracy(row.logCorrect, row.logTotal)}%)`
                            : ''}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-rose-500/10 overflow-hidden">
                        <div className="h-full rounded-full bg-rose-500/75" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Coluna direita: Resumo visual contextualizado */}
          <div className="lg:col-span-7 subtle-surface rounded-2xl p-4 space-y-3 flex flex-col">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-xs font-extrabold">Resumo contextualizado dos seus erros</p>
                <p className="text-[11px] text-muted-theme">
                  {activeSavedReport
                    ? `Arquivo de ${activeSavedReport.date_label} · ${activeSavedReport.scope_label}${
                        activeSavedReport.complemented_from_date
                          ? ` (complementou ${activeSavedReport.complemented_from_date})`
                          : ''
                      }`
                    : errReportScopeLabel}
                </p>
              </div>
              {errorReportSections && errorReportSections.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyErrorReport}
                  className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  {copiedErrorReport ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedErrorReport ? 'Copiado!' : 'Copiar texto'}
                </button>
              )}
            </div>

            {errSummaryError && (
              <div className="p-3 rounded-xl bg-rose-500/15 text-rose-600 text-xs">{errSummaryError}</div>
            )}

            {summarizingErrors ? (
              <div className="card-surface rounded-2xl p-8 text-center space-y-2 my-auto">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-rose-500" />
                <p className="text-xs font-bold">Analisando seus erros e montando o resumo por tópico...</p>
                <p className="text-[11px] text-muted-theme">
                  Identificando o que você errou e confundiu em cada ponto.
                </p>
              </div>
            ) : !errorReportSections ? (
              <div className="card-surface rounded-2xl p-8 text-center space-y-2 my-auto border border-dashed border-theme">
                <Crosshair className="w-7 h-7 mx-auto text-rose-500/70" />
                <p className="text-xs font-bold">
                  {errReportFilteredErrors.length > 0
                    ? `${errReportFilteredErrors.length} erro(s) pronto(s) para análise`
                    : 'Nenhum erro encontrado neste filtro'}
                </p>
                <p className="text-[11px] text-muted-theme max-w-md mx-auto">
                  {errReportFilteredErrors.length > 0
                    ? 'Clique em "Gerar Relatório de Erros" acima para ver um resumo limpo e organizado (Matéria → Tópico → o que você errou e confundiu).'
                    : 'Selecione outra matéria, tópico ou mude o período para gerar o relatório.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                {errorReportSections.map((sec, sIdx) => {
                  const matchedSub = subjects.find(
                    (s) => s.name.trim().toLowerCase() === (sec.subject || '').trim().toLowerCase()
                  );
                  const dotColor = matchedSub?.color || '#e11d48';
                  return (
                    <div key={`${sec.subject}-${sIdx}`} className="card-surface rounded-2xl p-4 space-y-3 border border-theme">
                      <div className="flex items-center gap-2 border-b border-theme pb-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: dotColor }}
                        />
                        <h3 className="text-xs font-extrabold uppercase tracking-wide">
                          {sec.subject}
                        </h3>
                      </div>

                      <div className="space-y-3">
                        {(sec.topics || []).map((t, tIdx) => (
                          <div key={`${t.topic}-${tIdx}`} className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <p className="text-xs font-bold text-teal-700 dark:text-teal-300 flex items-center gap-1">
                                <ChevronRight className="w-3.5 h-3.5 shrink-0 text-rose-500" />
                                <span>{t.topic}</span>
                              </p>
                              {t.error_count > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-600 dark:text-rose-300">
                                  {t.error_count} {t.error_count === 1 ? 'erro' : 'erros'}
                                </span>
                              )}
                            </div>

                            <ul className="space-y-1.5 pl-4">
                              {(t.points || []).map((pt, pIdx) => (
                                <li
                                  key={pIdx}
                                  className="text-xs leading-relaxed text-foreground/90 flex items-start gap-2"
                                >
                                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-500/70 shrink-0" />
                                  <span>{pt}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mentor Gemini AI */}
      <div className="card-surface rounded-3xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-teal-600" />
              Diagnóstico do Mentor {aiName} AI
            </h2>
            <p className="text-xs text-muted-theme">
              Gera uma análise textual e plano de ação com base nos números reais acima.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={periodType}
              onChange={(e) => setPeriodType(e.target.value as typeof periodType)}
              className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-bold"
            >
              <option value="Semanal">Semanal</option>
              <option value="Mensal">Mensal</option>
              <option value="Anual">Anual</option>
            </select>
            <button
              onClick={handleGenerateReport}
              disabled={generating}
              className="px-4 py-2.5 rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {generating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {generating ? 'Analisando...' : 'Gerar Diagnóstico IA'}
            </button>
          </div>
        </div>

        {errMsg && (
          <div className="p-3 rounded-2xl bg-rose-500/15 text-rose-600 text-xs">{errMsg}</div>
        )}

        {mentorReports.length === 0 ? (
          <div className="subtle-surface rounded-2xl p-6 text-center space-y-1">
            <FileBarChart2 className="w-8 h-8 mx-auto text-teal-600 opacity-70" />
            <p className="font-bold text-xs">Nenhum diagnóstico IA salvo ainda</p>
          </div>
        ) : (
          <div className="space-y-3">
            {mentorReports.map((rep) => (
              <div key={rep.id} className="subtle-surface rounded-2xl p-5 space-y-2">
                <div className="flex items-center justify-between border-b border-theme pb-2 text-xs font-bold">
                  <span>Relatório {rep.period_label}</span>
                  <span className="text-muted-theme">
                    {new Date(rep.created_at).toLocaleDateString('pt-BR')}
                  </span>
                </div>
                <div className="text-sm leading-relaxed whitespace-pre-wrap">
                  {rep.content_markdown}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
