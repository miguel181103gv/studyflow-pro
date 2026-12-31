'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useProfile } from '@/components/ProfileProvider';
import { TopicStudyStatusModal } from '@/components/TopicStudyStatusModal';
import { CLOUD_SYNC_EVENT, pushAgendaToCloud } from '@/lib/cloudSync';
import { useGlobal } from '@/components/GlobalProvider';
import { getStudyMode } from '@/lib/studyModes';
import { buildGoogleCalendarUrl, downloadIcsFile } from '@/lib/calendarExport';
import { addDaysISO, daysBetween, formatDateBR, todayISO } from '@/lib/utils';
import {
  Play,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  CalendarDays,
  CalendarRange,
  Plus,
  Trash2,
  Check,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Sparkles,
  X,
  Clock,
  GraduationCap,
  FileCheck2,
  Download,
  ExternalLink,
  UserCheck,
  MapPin,
  RefreshCw,
  Pencil,
  ArrowRightCircle,
  LayoutGrid,
  RotateCcw,
} from 'lucide-react';

interface ScheduledBlock {
  id: string;
  date: string;
  subjectId: string;
  name: string;
  color: string;
  minutes: number;
  done: boolean;
  overdue: boolean;
  plannedTopics?: string[];
  loggedMinutes?: number;
  loggedTopics?: string[];
  loggedQuestions?: { total: number; correct: number };
  loggedStopPoint?: string;
  loggedMethod?: string;
}

interface ClassSlot {
  id: string;
  dayOfWeek: number; // 0=Dom ... 6=Sab
  startTime: string;
  endTime: string;
  subjectId: string;
  subjectName: string;
  professor: string;
  location: string;
}

type AssessmentKind = 'Prova' | 'Trabalho' | 'Seminário' | 'Dever' | 'Entrega';

interface AssessmentItem {
  id: string;
  kind: AssessmentKind;
  title: string;
  subjectId: string;
  subjectName: string;
  professor: string;
  date: string;
  time: string;
  weight: string;
  notes: string;
  done: boolean;
}

interface DayNote {
  id: string;
  date: string;
  text: string;
  done: boolean;
  kind?: string;
}

interface StudyPlan {
  blockOrderByDay?: Record<string, string[]>;
  id: string;
  name: string;
  subjectIds: string[];
  dailyHoursByDow: Record<number, number>;
  blockMinutes: number;
  dailyReviewMinutes?: number;
  subjectsPerDay?: number;
  accountForStudied?: boolean;
  followCycle?: boolean;
  useCustomTemplate?: boolean;
  customWeeklyTemplate?: Record<number, string[]>;
  startDate: string;
  estimatedEndDate: string;
  completedBlockIds: string[];
  ignoredSyncedBlockIds?: string[];
  extraSlotsByDate?: Record<string, number>;
  skippedSubjectsByDate?: Record<string, string[]>;
  pinnedSubjectsByDate?: Record<string, string[]>;
  movedOverrides: Record<string, string>;
}

interface AgendaStore {
  activePlanId: string | null;
  plans: StudyPlan[];
  notes: DayNote[];
  classes: ClassSlot[];
  assessments: AssessmentItem[];
  subjectProfessors: Record<string, string>;
}

const DAY_LABELS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const SPECIAL_REDACAO_ID = '__agenda_redacao__';
const SPECIAL_SIMULADO_ID = '__agenda_simulado__';
const SPECIAL_QUESTOES_ID = '__agenda_questoes__';
const SPECIAL_AGENDA_ITEMS: Array<{
  id: string;
  name: string;
  displayLabel: string;
  normalizedName: string;
  color: string;
}> = [
  {
    id: SPECIAL_REDACAO_ID,
    name: 'Redação',
    displayLabel: '✍️ Redação',
    normalizedName: 'redacao',
    color: '#e11d48',
  },
  {
    id: SPECIAL_SIMULADO_ID,
    name: 'Simulado',
    displayLabel: '📝 Simulado',
    normalizedName: 'simulado',
    color: '#7c3aed',
  },
  {
    id: SPECIAL_QUESTOES_ID,
    name: 'Questões',
    displayLabel: '🎯 Questões',
    normalizedName: 'questoes',
    color: '#0284c7',
  },
];

function getSpecialDisplayLabel(id: string, fallbackName: string): string {
  const found = SPECIAL_AGENDA_ITEMS.find((x) => x.id === id);
  return found ? found.displayLabel : fallbackName;
}
const DAY_FULL = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];
const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function parseISO(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toISO(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfWeekMonday(iso: string) {
  const d = parseISO(iso);
  const diff = d.getDay() === 0 ? -6 : 1 - d.getDay();
  d.setDate(d.getDate() + diff);
  return toISO(d);
}

function isMainTopicTitle(title: string): boolean {
  return !title.trim().startsWith('↳');
}

function estimateFinishDate(
  startDate: string,
  remainingMainTopics: number,
  dailyHoursByDow: Record<number, number>,
  dailyReviewMinutes = 0,
  subjectsPerDay = 0,
  blockMinutes = 90
): string {
  // Cada sessão de estudo cobre 2 tópicos principais (sem contar subtópicos)
  let sessionsNeeded = Math.max(1, Math.ceil(Math.max(0, remainingMainTopics) / 2));
  const hasAnyStudyDay = Object.values(dailyHoursByDow).some((h) => Number(h) > 0);
  if (!hasAnyStudyDay) return addDaysISO(startDate, 90);

  let d = startDate;
  for (let i = 0; i < 1095 && sessionsNeeded > 0; i++) {
    const dow = parseISO(d).getDay();
    const h = Number(dailyHoursByDow[dow] || 0);
    if (h > 0) {
      const netMin = Math.max(30, h * 60 - (Number(dailyReviewMinutes) || 0));
      const sessionsToday =
        subjectsPerDay > 0
          ? subjectsPerDay
          : Math.max(1, Math.round(netMin / (blockMinutes || 90)));
      sessionsNeeded -= sessionsToday;
    }
    if (sessionsNeeded > 0) d = addDaysISO(d, 1);
  }
  return d;
}

type AgendaTab = 'aulas' | 'avaliacoes' | 'cronograma';

export default function AgendaPage() {
  const router = useRouter();
  const { profile, subjects, topics, reviews, studyLogs, partialTopics, setTopicPartial, clearTopicPartial, startStopwatch, setSubjectOrder } = useProfile();
  const [draggedAgendaBlock, setDraggedAgendaBlock] = useState<{ id: string; date: string } | null>(null);
  const [dragOverDayIso, setDragOverDayIso] = useState<string | null>(null);
  const { notify } = useGlobal();

  const studyMode = getStudyMode(profile);
  const isSchoolOrCollege = studyMode.id === 'faculdade' || studyMode.id === 'escola';

  const today = todayISO();
  const storageKey = `sf_agenda_plans_v2_${profile?.id || 'default'}`;

  const [activeTab, setActiveTab] = useState<AgendaTab>(
    isSchoolOrCollege ? 'aulas' : 'cronograma'
  );
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [cursorDate, setCursorDate] = useState(today);
  const [moveTargetBlock, setMoveTargetBlock] = useState<ScheduledBlock | null>(null);
  const [moveToDate, setMoveToDate] = useState(today);
  const [moveKeepTogether, setMoveKeepTogether] = useState(false);
  const [inspectDayIso, setInspectDayIso] = useState<string | null>(null);
  const [addSubjectDateIso, setAddSubjectDateIso] = useState<string | null>(null);

  // Store completo (começa VAZIO até o usuário montar cronograma / cadastrar aulas / provas)
  const [store, setStore] = useState<AgendaStore>({
    activePlanId: null,
    plans: [],
    notes: [],
    classes: [],
    assessments: [],
    subjectProfessors: {},
  });

  // Modais / formulários de Grade de Aulas & Professores
  const [showAddClass, setShowAddClass] = useState(false);
  const [showProfessors, setShowProfessors] = useState(false);
  const [clsDow, setClsDow] = useState<number>(1);
  const [clsStart, setClsStart] = useState('08:00');
  const [clsEnd, setClsEnd] = useState('09:40');
  const [clsSubjectId, setClsSubjectId] = useState('');
  const [clsCustomName, setClsCustomName] = useState('');
  const [clsProfessor, setClsProfessor] = useState('');
  const [clsLocation, setClsLocation] = useState('');

  // Formulário de Provas, Trabalhos & Entregas
  const [showAddAssess, setShowAddAssess] = useState(false);
  const [asKind, setAsKind] = useState<AssessmentKind>('Prova');
  const [asTitle, setAsTitle] = useState('');
  const [asSubjectId, setAsSubjectId] = useState('');
  const [asDate, setAsDate] = useState(today);
  const [asTime, setAsTime] = useState('');
  const [asWeight, setAsWeight] = useState('');
  const [asNotes, setAsNotes] = useState('');

  // Wizard de Criar Novo Cronograma (4 etapas)
  const [showWizard, setShowWizard] = useState(false);
  const [wizStep, setWizStep] = useState<1 | 2 | 3 | 4>(1);
  const [wizSubjectIds, setWizSubjectIds] = useState<string[]>([]);
  const [wizDailyHours, setWizDailyHours] = useState<Record<number, number>>({
    0: 0,
    1: 3,
    2: 3,
    3: 3,
    4: 3,
    5: 3,
    6: 0,
  });
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [wizBlockMin, setWizBlockMin] = useState(90);
  const [wizReviewMin, setWizReviewMin] = useState(30);
  const [wizSubjectsPerDay, setWizSubjectsPerDay] = useState(0); // 0 = automático
  const [wizAccountForStudied, setWizAccountForStudied] = useState(true);
  const [wizFollowCycle, setWizFollowCycle] = useState(false);
  const [openReviewDays, setOpenReviewDays] = useState<Record<string, boolean>>({});
  const [wizName, setWizName] = useState('');
  const [wizStartDate, setWizStartDate] = useState(today);
  const [wizDragId, setWizDragId] = useState<string | null>(null);

  // Editor de Modelo Semanal Personalizado (agenda fictícia arrastável)
  const [showModelEditor, setShowModelEditor] = useState(false);
  const [draftWeeklyModel, setDraftWeeklyModel] = useState<Record<number, string[]>>({
    0: [],
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
    6: [],
  });
  const [dragModelItem, setDragModelItem] = useState<
    | { source: 'palette'; subjectId: string }
    | { source: 'day'; fromDow: number; fromIndex: number; subjectId: string }
    | null
  >(null);
  const [dragOverDow, setDragOverDow] = useState<number | null>(null);

  useEffect(() => {
    setActiveTab(isSchoolOrCollege ? 'aulas' : 'cronograma');
  }, [isSchoolOrCollege]);

  useEffect(() => {
    const loadAg = () => {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<AgendaStore>;
          setStore({
            activePlanId: parsed.activePlanId || parsed.plans?.[0]?.id || null,
            plans: Array.isArray(parsed.plans) ? parsed.plans : [],
            notes: Array.isArray(parsed.notes) ? parsed.notes : [],
            classes: Array.isArray(parsed.classes) ? parsed.classes : [],
            assessments: Array.isArray(parsed.assessments) ? parsed.assessments : [],
            subjectProfessors: parsed.subjectProfessors || {},
          });
        }
      } catch {
        // ignore
      }
    };
    loadAg();
    const onSync = (e: Event) => {
      const scope = (e as CustomEvent<{ scope?: string }>).detail?.scope;
      if (!scope || scope === 'agenda') loadAg();
    };
    window.addEventListener(CLOUD_SYNC_EVENT, onSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, onSync);
  }, [storageKey]);

  function saveStore(next: AgendaStore) {
    setStore(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (profile?.user_id && profile?.id) {
      pushAgendaToCloud(profile.user_id, profile.id);
    }
  }

  // Cronograma ativo — NULL quando vazio! (Agenda começa limpa!)
  const activePlan: StudyPlan | null = useMemo(() => {
    if (store.plans.length === 0) return null;
    return store.plans.find((p) => p.id === store.activePlanId) || store.plans[0] || null;
  }, [store.plans, store.activePlanId]);

  function updateActivePlan(updater: (p: StudyPlan) => StudyPlan) {
    if (!activePlan) return;
    const nextPlans = store.plans.map((p) => (p.id === activePlan.id ? updater(p) : p));
    saveStore({ ...store, plans: nextPlans });
  }

  const agendaSubjects = useMemo(() => {
    const normSet = new Set(
      subjects.map((s) =>
        s.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim()
          .toLowerCase()
      )
    );
    const base = subjects.map((s) => ({ id: s.id, name: s.name, color: s.color }));
    for (const sp of SPECIAL_AGENDA_ITEMS) {
      if (!normSet.has(sp.normalizedName)) {
        base.push({ id: sp.id, name: sp.name, color: sp.color });
      }
    }
    return base;
  }, [subjects]);

  const findAgendaSubject = (id: string) => {
    const found = subjects.find((s) => s.id === id);
    if (found) return { id: found.id, name: found.name, color: found.color };
    const sp = SPECIAL_AGENDA_ITEMS.find((x) => x.id === id);
    if (sp) return { id: sp.id, name: sp.name, color: sp.color };
    return undefined;
  };

  const hasSavedCustomTemplate = useMemo(() => {
    const tpl = activePlan?.customWeeklyTemplate;
    if (!tpl) return false;
    return Object.values(tpl).some((arr) => Array.isArray(arr) && arr.length > 0);
  }, [activePlan?.customWeeklyTemplate]);

  function activateCustomAgendaModel() {
    if (!activePlan || !hasSavedCustomTemplate) return;
    updateActivePlan((p) => ({
      ...p,
      useCustomTemplate: true,
      followCycle: false,
      movedOverrides: {},
      skippedSubjectsByDate: {},
      pinnedSubjectsByDate: {},
      extraSlotsByDate: {},
      blockOrderByDay: {},
    }));
    setShowModelEditor(false);
    notify('Agenda alternada para a sua versão Personalizada!', 'success');
  }

  function openModelEditor() {
    if (!activePlan) return;
    const validIds = new Set(agendaSubjects.map((s) => s.id));
    const base: Record<number, string[]> = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
    if (activePlan.customWeeklyTemplate) {
      for (let d = 0; d <= 6; d++) {
        base[d] = (activePlan.customWeeklyTemplate[d] || []).filter((id) => validIds.has(id));
      }
    }
    setDraftWeeklyModel(base);
    setDragModelItem(null);
    setDragOverDow(null);
    setShowModelEditor(true);
  }

  function addSubjectToDraftDay(dow: number, subjectId: string) {
    if (!subjectId) return;
    setDraftWeeklyModel((prev) => ({
      ...prev,
      [dow]: [...(prev[dow] || []), subjectId],
    }));
  }

  function removeSubjectFromDraftDay(dow: number, index: number) {
    setDraftWeeklyModel((prev) => ({
      ...prev,
      [dow]: (prev[dow] || []).filter((_, i) => i !== index),
    }));
  }

  function moveSubjectInDraftDay(dow: number, index: number, dir: -1 | 1) {
    setDraftWeeklyModel((prev) => {
      const list = [...(prev[dow] || [])];
      const target = index + dir;
      if (target < 0 || target >= list.length) return prev;
      [list[index], list[target]] = [list[target], list[index]];
      return { ...prev, [dow]: list };
    });
  }

  function handleDropOnDraftDay(targetDow: number) {
    if (!dragModelItem) return;
    if (dragModelItem.source === 'palette') {
      addSubjectToDraftDay(targetDow, dragModelItem.subjectId);
    } else {
      const { fromDow, fromIndex, subjectId } = dragModelItem;
      if (fromDow === targetDow) {
        setDragModelItem(null);
        setDragOverDow(null);
        return;
      }
      setDraftWeeklyModel((prev) => {
        const nextFrom = (prev[fromDow] || []).filter((_, i) => i !== fromIndex);
        const nextTo = [...(prev[targetDow] || []), subjectId];
        return { ...prev, [fromDow]: nextFrom, [targetDow]: nextTo };
      });
    }
    setDragModelItem(null);
    setDragOverDow(null);
  }

  function saveCustomWeeklyModel() {
    if (!activePlan) return;
    const totalPlaced = Object.values(draftWeeklyModel).reduce((acc, arr) => acc + arr.length, 0);
    if (totalPlaced === 0) {
      notify('Arraste ou adicione pelo menos uma matéria na semana modelo antes de salvar.', 'info');
      return;
    }
    const cleaned: Record<number, string[]> = {};
    for (let d = 0; d <= 6; d++) {
      cleaned[d] = [...(draftWeeklyModel[d] || [])];
    }
    updateActivePlan((p) => ({
      ...p,
      useCustomTemplate: true,
      customWeeklyTemplate: cleaned,
      movedOverrides: {},
      skippedSubjectsByDate: {},
      pinnedSubjectsByDate: {},
      extraSlotsByDate: {},
      blockOrderByDay: {},
    }));
    setShowModelEditor(false);
    notify('Modelo semanal salvo e replicado para toda a agenda! Você pode editar ou voltar ao normal quando quiser.', 'success');
  }

  function restoreNormalAgendaModel() {
    if (!activePlan) return;
    updateActivePlan((p) => ({
      ...p,
      useCustomTemplate: false,
      movedOverrides: {},
    }));
    setShowModelEditor(false);
    notify('Agenda alternada para o modo normal! Seu modelo personalizado continua salvo para voltar quando quiser.', 'success');
  }

  async function selectPlan(plan: StudyPlan) {
    saveStore({ ...store, activePlanId: plan.id });
    if (plan.subjectIds.length > 0) {
      await setSubjectOrder(plan.subjectIds);
    }
    notify(`Cronograma "${plan.name}" ativado e sincronizado com o Ciclo!`, 'success');
  }

  function deletePlan(id: string) {
    if (!confirm('Excluir este cronograma?')) return;
    const remaining = store.plans.filter((p) => p.id !== id);
    saveStore({
      ...store,
      plans: remaining,
      activePlanId: remaining[0]?.id || null,
    });
  }

  function openNewPlanWizard(followCyclePreset = false) {
    setEditingPlanId(null);
    setWizFollowCycle(followCyclePreset);
    setWizStep(followCyclePreset ? 3 : 1);
    setWizSubjectIds(subjects.map((s) => s.id));
    const goal = profile?.daily_hours_goal || 3;
    setWizDailyHours({ 0: 0, 1: goal, 2: goal, 3: goal, 4: goal, 5: goal, 6: 0 });
    setWizBlockMin(90);
    setWizReviewMin(30);
    setWizSubjectsPerDay(0);
    setWizAccountForStudied(true);
    setWizName(
      followCyclePreset
        ? 'Agenda do Ciclo de Estudos'
        : store.plans.length === 0
        ? 'Meu Cronograma Principal'
        : `Cronograma ${store.plans.length + 1}`
    );
    setWizStartDate(today);
    setShowWizard(true);
  }

  function openEditPlanWizard(plan: StudyPlan) {
    setEditingPlanId(plan.id);
    setWizFollowCycle(Boolean(plan.followCycle));
    setWizStep(plan.followCycle ? 3 : 1);
    setWizSubjectIds(
      plan.subjectIds.length > 0 ? plan.subjectIds : subjects.map((s) => s.id)
    );
    setWizDailyHours({ ...plan.dailyHoursByDow });
    setWizBlockMin(plan.blockMinutes || 90);
    setWizReviewMin(plan.dailyReviewMinutes ?? 30);
    setWizSubjectsPerDay(plan.subjectsPerDay || 0);
    setWizAccountForStudied(plan.accountForStudied !== false);
    setWizName(plan.name);
    setWizStartDate(plan.startDate || today);
    setShowWizard(true);
  }

  async function finishWizard() {
    if (wizSubjectIds.length === 0) return;
    const remainingMainTopics = topics.filter(
      (t) =>
        wizSubjectIds.includes(t.subject_id) &&
        (wizAccountForStudied ? !t.studied : true) &&
        isMainTopicTitle(t.title)
    ).length;
    const estEnd = estimateFinishDate(
      wizStartDate,
      remainingMainTopics,
      wizDailyHours,
      wizReviewMin,
      wizSubjectsPerDay,
      wizBlockMin
    );

    if (editingPlanId) {
      const nextPlans = store.plans.map((p) =>
        p.id === editingPlanId
          ? {
              ...p,
              name: wizName.trim() || p.name,
              subjectIds: wizSubjectIds,
              dailyHoursByDow: wizDailyHours,
              blockMinutes: wizBlockMin,
              dailyReviewMinutes: wizReviewMin,
              subjectsPerDay: wizSubjectsPerDay,
              accountForStudied: wizAccountForStudied,
              followCycle: wizFollowCycle,
              startDate: wizStartDate,
              estimatedEndDate: estEnd,
              movedOverrides: {},
            }
          : p
      );
      saveStore({
        ...store,
        activePlanId: editingPlanId,
        plans: nextPlans,
      });
      if (!wizFollowCycle) {
        await setSubjectOrder(wizSubjectIds);
      }
      setEditingPlanId(null);
      setShowWizard(false);
      setActiveTab('cronograma');
      notify('Cronograma atualizado e agenda reorganizada!', 'success');
      return;
    }

    const newPlan: StudyPlan = {
      id: `plan-${Date.now()}`,
      name: wizName.trim() || 'Cronograma de Estudos',
      subjectIds: wizSubjectIds,
      dailyHoursByDow: wizDailyHours,
      blockMinutes: wizBlockMin,
      dailyReviewMinutes: wizReviewMin,
      subjectsPerDay: wizSubjectsPerDay,
      accountForStudied: wizAccountForStudied,
      followCycle: wizFollowCycle,
      startDate: wizStartDate,
      estimatedEndDate: estEnd,
      completedBlockIds: [],
      movedOverrides: {},
    };
    saveStore({
      ...store,
      activePlanId: newPlan.id,
      plans: [...store.plans, newPlan],
    });
    if (!wizFollowCycle) {
      await setSubjectOrder(wizSubjectIds);
    }
    setShowWizard(false);
    setActiveTab('cronograma');
    notify(`Cronograma "${newPlan.name}" criado e ordem sincronizada com o Ciclo!`, 'success');
  }

  // Mapa consolidado de sessões REAIS do Ciclo de Estudos por (data + matéria)
  // Exclui Quiz, Questões de Fora, Revisão e Simulado em TODAS as datas e agrupa múltiplos tópicos do mesmo estudo em 1 único bloco!
  const loggedByDateSubject = useMemo(() => {
    type AggLog = {
      id: string;
      study_date: string;
      subject_id: string;
      duration_seconds: number;
      questions_total: number;
      questions_correct: number;
      stop_point: string;
      method: string;
      notes: string;
      topic_ids: string[];
    };
    const grouped: Record<string, AggLog> = {};
    for (const log of studyLogs) {
      if (!log.subject_id || !log.study_date) continue;
      const pLower = (log.period || '').trim().toLowerCase();
      const mLower = (log.method || '').trim().toLowerCase();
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
        log.notes === 'Revisão Geral'
      ) {
        continue;
      }
      const key = `${log.study_date}__${log.subject_id}`;
      if (!grouped[key]) {
        grouped[key] = {
          id: log.id,
          study_date: log.study_date,
          subject_id: log.subject_id,
          duration_seconds: 0,
          questions_total: 0,
          questions_correct: 0,
          stop_point: '',
          method: log.method || '',
          notes: log.notes || '',
          topic_ids: [],
        };
      }
      const agg = grouped[key];
      agg.duration_seconds += log.duration_seconds || 0;
      agg.questions_total += log.questions_total || 0;
      agg.questions_correct += log.questions_correct || 0;
      if (!agg.stop_point && log.stop_point) agg.stop_point = log.stop_point;
      if (!agg.notes && log.notes) agg.notes = log.notes;
      if (log.topic_id && !agg.topic_ids.includes(log.topic_id)) {
        agg.topic_ids.push(log.topic_id);
      }
    }

    const map: Record<string, AggLog[]> = {};
    for (const [key, agg] of Object.entries(grouped)) {
      // Só considera sessão real de estudo (>= 5 min somados na matéria naquele dia)
      if (agg.duration_seconds < 300) continue;
      map[key] = [agg];
    }
    return map;
  }, [studyLogs]);

  // Gera blocos SOMENTE se existir um cronograma ativo!
  // Sincroniza automaticamente com o Ciclo de Estudos (quem estudou no Ciclo já aparece como concluído na Agenda!)
  const rawScheduledBlocks: ScheduledBlock[] = useMemo(() => {
    if (!activePlan) return [];
    const baseOrdered = activePlan.followCycle
      ? subjects
      : (activePlan.subjectIds
          .map((id) => subjects.find((s) => s.id === id))
          .filter(Boolean) as typeof subjects);
    const shouldSkipStudied = activePlan.accountForStudied !== false;
    const filteredOrdered = shouldSkipStudied
      ? baseOrdered.filter((sub) => {
          const mainT = topics.filter((t) => t.subject_id === sub.id && isMainTopicTitle(t.title));
          // Se a matéria tem tópicos principais e TODOS já foram estudados, pula ela no cronograma!
          return mainT.length === 0 || mainT.some((t) => !t.studied);
        })
      : baseOrdered;
    const orderedSubjects = filteredOrdered.length > 0 ? filteredOrdered : baseOrdered;
    if (orderedSubjects.length === 0) return [];

    const out: ScheduledBlock[] = [];
    const completedSet = new Set(activePlan.completedBlockIds || []);
    const ignoredSyncSet = new Set(activePlan.ignoredSyncedBlockIds || []);
    const overrides = activePlan.movedOverrides || {};
    const genStart = activePlan.startDate || startOfWeekMonday(today);
    const usedLogs: Record<string, number> = {};
    const fixedPerDay = Number(activePlan.subjectsPerDay || 0);

    const resolveCycleSync = (id: string, finalDate: string, subjectId: string) => {
      const isIgnored = ignoredSyncSet.has(id);
      const key = `${finalDate}__${subjectId}`;
      const list = loggedByDateSubject[key] || [];
      const used = usedLogs[key] || 0;
      const matchedLog = !isIgnored && used < list.length ? list[used] : undefined;
      if (matchedLog) {
        usedLogs[key] = used + 1;
      }
      const done = completedSet.has(id) || Boolean(matchedLog);
      if (!matchedLog) return { done };

      const loggedTopics: string[] = [];
      if (matchedLog.notes && matchedLog.notes.startsWith('Tópicos estudados:')) {
        const rawList = matchedLog.notes.replace(/^Tópicos estudados:\s*/i, '').split('|');
        rawList.forEach((t) => {
          const clean = t.trim();
          if (clean) loggedTopics.push(clean);
        });
      } else if (matchedLog.topic_ids.length > 0) {
        for (const tid of matchedLog.topic_ids) {
          const tp = topics.find((t) => t.id === tid);
          if (tp && !loggedTopics.includes(tp.title)) loggedTopics.push(tp.title);
        }
      }

      return {
        done,
        loggedMinutes: Math.max(1, Math.round(matchedLog.duration_seconds / 60)),
        loggedTopics,
        loggedQuestions:
          matchedLog.questions_total > 0
            ? { total: matchedLog.questions_total, correct: matchedLog.questions_correct }
            : undefined,
        loggedStopPoint: matchedLog.stop_point || undefined,
        loggedMethod: matchedLog.method || undefined,
      };
    };

    // Adiciona na Agenda estudos reais feitos pelo Ciclo em dias de descanso (ex: domingo) ou matérias extras fora do agendado
    const appendExtraLoggedBlocks = () => {
      for (const [key, list] of Object.entries(loggedByDateSubject)) {
        const used = usedLogs[key] || 0;
        if (used >= list.length) continue;
        const [isoDate, subId] = key.split('__');
        const sub = findAgendaSubject(subId);
        if (!sub) continue;
        const log = list[0];
        const extraId = `extra-day-${isoDate}-${subId}`;
        if (ignoredSyncSet.has(extraId)) continue;
        const loggedTopics: string[] = [];
        for (const tid of log.topic_ids) {
          const tp = topics.find((t) => t.id === tid);
          if (tp && !loggedTopics.includes(tp.title)) loggedTopics.push(tp.title);
        }
        out.push({
          id: extraId,
          date: isoDate,
          subjectId: sub.id,
          name: sub.name,
          color: sub.color,
          minutes: Math.max(1, Math.round((log.duration_seconds || 60) / 60)),
          done: true,
          overdue: false,
          loggedMinutes: Math.max(1, Math.round((log.duration_seconds || 60) / 60)),
          loggedTopics,
          loggedQuestions:
            log.questions_total > 0
              ? { total: log.questions_total, correct: log.questions_correct }
              : undefined,
          loggedStopPoint: log.stop_point || undefined,
          loggedMethod: log.method || undefined,
        });
      }
    };

    const roundToHalfHour = (min: number) => Math.max(30, Math.round(min / 30) * 30);

    if (activePlan.useCustomTemplate && activePlan.customWeeklyTemplate) {
      const tpl = activePlan.customWeeklyTemplate;
      const defaultMin = roundToHalfHour(activePlan.blockMinutes || 90);
      const weekAnchor = startOfWeekMonday(today);
      const effectiveStart = genStart < weekAnchor ? genStart : weekAnchor;
      const totalDays = Math.max(140, daysBetween(effectiveStart, today) + 120);

      for (let dayOffset = 0; dayOffset < totalDays; dayOffset++) {
        const iso = addDaysISO(effectiveStart, dayOffset);
        const dow = parseISO(iso).getDay();
        const daySubIds = tpl[dow] || [];

        daySubIds.forEach((subId, idx) => {
          const sub = findAgendaSubject(subId);
          if (!sub) return;
          const id = `${activePlan.id}-tpl-${iso}-${idx}`;
          const syncInfo = resolveCycleSync(id, iso, sub.id);
          out.push({
            id,
            date: iso,
            subjectId: sub.id,
            name: sub.name,
            color: sub.color,
            minutes: syncInfo.loggedMinutes ?? defaultMin,
            done: syncInfo.done,
            overdue: !syncInfo.done && iso < today,
            loggedMinutes: syncInfo.loggedMinutes,
            loggedTopics: syncInfo.loggedTopics,
            loggedQuestions: syncInfo.loggedQuestions,
            loggedStopPoint: syncInfo.loggedStopPoint,
            loggedMethod: syncInfo.loggedMethod,
          });
        });
      }

      appendExtraLoggedBlocks();
      return out;
    }

    if (activePlan.followCycle) {
      // Rotação limpa por matéria (sem pesar por horas/minutos — evita repetir a mesma matéria 2 dias seguidos)
      let cursorIdx = 0;
      const deferredQueue: typeof orderedSubjects = [];
      let prevDaySubjectIds = new Set<string>();

      for (let dayOffset = 0; dayOffset < 42; dayOffset++) {
        const iso = addDaysISO(genStart, dayOffset);
        const dow = parseISO(iso).getDay();
        const hours = Number(activePlan.dailyHoursByDow[dow] || 0);
        const slotDelta = Number(activePlan.extraSlotsByDate?.[iso] || 0);
        const baseDayMin =
          hours > 0 ? Math.max(30, Math.round(hours * 60 - (activePlan.dailyReviewMinutes || 0))) : 0;
        const baseSlots =
          hours > 0
            ? fixedPerDay > 0
              ? fixedPerDay
              : Math.max(1, Math.round(baseDayMin / (activePlan.blockMinutes || 90)))
            : 0;
        const targetSlots = Math.max(0, baseSlots + slotDelta);
        const pinnedIds = activePlan.pinnedSubjectsByDate?.[iso] || [];
        if (targetSlots <= 0 && pinnedIds.length === 0) continue;

        const defaultMin = roundToHalfHour(activePlan.blockMinutes || 90);
        const usedToday = new Set<string>(pinnedIds);
        const skippedForDay = new Set(activePlan.skippedSubjectsByDate?.[iso] || []);

        for (let blockIdx = 0; blockIdx < targetSlots; blockIdx++) {
          let sub: (typeof orderedSubjects)[number] | null = null;

          // 1) Matérias adiadas de dias anteriores (removidas com ×) — prioriza sem repetir hoje nem o dia anterior
          if (!sub && deferredQueue.length > 0) {
            let defIdx = deferredQueue.findIndex(
              (s) => !skippedForDay.has(s.id) && !usedToday.has(s.id) && !prevDaySubjectIds.has(s.id)
            );
            if (defIdx === -1) {
              defIdx = deferredQueue.findIndex((s) => !skippedForDay.has(s.id) && !usedToday.has(s.id));
            }
            if (defIdx !== -1) {
              sub = deferredQueue.splice(defIdx, 1)[0];
            }
          }

          // 3) Próxima matéria da ordem do ciclo que não foi usada hoje, não foi removida hoje e não esteve no dia anterior
          if (!sub) {
            for (let step = 0; step < orderedSubjects.length; step++) {
              const idx = (cursorIdx + step) % orderedSubjects.length;
              const cand = orderedSubjects[idx];
              if (usedToday.has(cand.id)) continue;
              if (skippedForDay.has(cand.id)) {
                if (!deferredQueue.some((d) => d.id === cand.id)) deferredQueue.push(cand);
                continue;
              }
              if (prevDaySubjectIds.has(cand.id) && orderedSubjects.length > targetSlots) {
                continue;
              }
              sub = cand;
              cursorIdx = (idx + 1) % orderedSubjects.length;
              break;
            }
          }

          // Fallback se todas as disponíveis estiveram no dia anterior (caso haja poucas matérias)
          if (!sub) {
            for (let step = 0; step < orderedSubjects.length; step++) {
              const idx = (cursorIdx + step) % orderedSubjects.length;
              const cand = orderedSubjects[idx];
              if (!usedToday.has(cand.id) && !skippedForDay.has(cand.id)) {
                sub = cand;
                cursorIdx = (idx + 1) % orderedSubjects.length;
                break;
              }
            }
          }

          if (!sub) break;

          const id = `${activePlan.id}-${iso}-${blockIdx}`;
          const finalDate = overrides[id] || iso;
          const syncInfo = resolveCycleSync(id, finalDate, sub.id);

          out.push({
            id,
            date: finalDate,
            subjectId: sub.id,
            name: sub.name,
            color: sub.color,
            minutes: syncInfo.loggedMinutes ?? defaultMin,
            done: syncInfo.done,
            overdue: !syncInfo.done && finalDate < today,
            loggedMinutes: syncInfo.loggedMinutes,
            loggedTopics: syncInfo.loggedTopics,
            loggedQuestions: syncInfo.loggedQuestions,
            loggedStopPoint: syncInfo.loggedStopPoint,
            loggedMethod: syncInfo.loggedMethod,
          });

          usedToday.add(sub.id);
        }

        // Emite as matérias escolhidas explicitamente via "+ Mat." com ID próprio (nunca colide com overrides nem é ignorada)
        pinnedIds.forEach((pinId, pIdx) => {
          const pinSub = findAgendaSubject(pinId);
          if (!pinSub) return;
          const id = `${activePlan.id}-pin-${iso}-${pIdx}`;
          const finalDate = overrides[id] || iso;
          const syncInfo = resolveCycleSync(id, finalDate, pinSub.id);
          out.push({
            id,
            date: finalDate,
            subjectId: pinSub.id,
            name: pinSub.name,
            color: pinSub.color,
            minutes: syncInfo.loggedMinutes ?? defaultMin,
            done: syncInfo.done,
            overdue: !syncInfo.done && finalDate < today,
            loggedMinutes: syncInfo.loggedMinutes,
            loggedTopics: syncInfo.loggedTopics,
            loggedQuestions: syncInfo.loggedQuestions,
            loggedStopPoint: syncInfo.loggedStopPoint,
            loggedMethod: syncInfo.loggedMethod,
          });
          usedToday.add(pinSub.id);
        });

        prevDaySubjectIds = usedToday;
      }
      appendExtraLoggedBlocks();
      return out;
    }

    let subjectIdx = 0;
    const deferredQueue: typeof orderedSubjects = [];
    for (let dayOffset = 0; dayOffset < 42; dayOffset++) {
      const iso = addDaysISO(genStart, dayOffset);
      const dow = parseISO(iso).getDay();
      const hours = Number(activePlan.dailyHoursByDow[dow] || 0);
      const slotDelta = Number(activePlan.extraSlotsByDate?.[iso] || 0);
      const extraSlotMin = Math.max(45, activePlan.blockMinutes || 90);
      const baseNetMin =
        hours > 0 ? Math.max(30, hours * 60 - (activePlan.dailyReviewMinutes || 0)) : 0;
      const baseBlocksToday =
        hours > 0
          ? fixedPerDay > 0
            ? fixedPerDay
            : Math.max(1, Math.round(baseNetMin / (activePlan.blockMinutes || 90)))
          : 0;
      const blocksToday = Math.max(0, baseBlocksToday + slotDelta);
      const pinnedIdsFixed = activePlan.pinnedSubjectsByDate?.[iso] || [];
      if (blocksToday <= 0 && pinnedIdsFixed.length === 0) continue;
      const perBlockMinutes = roundToHalfHour(
        hours > 0 && fixedPerDay > 0
          ? Math.max(30, Math.round(baseNetMin / Math.max(1, baseBlocksToday)))
          : extraSlotMin
      );

      const skippedForDay = new Set(activePlan.skippedSubjectsByDate?.[iso] || []);
      for (let b = 0; b < blocksToday; b++) {
        let sub: (typeof orderedSubjects)[number] | null = null;
        const defIdx = deferredQueue.findIndex((s) => !skippedForDay.has(s.id));
        if (defIdx !== -1) {
          sub = deferredQueue.splice(defIdx, 1)[0];
        } else {
          for (let tries = 0; tries < orderedSubjects.length; tries++) {
            const cand = orderedSubjects[subjectIdx % orderedSubjects.length];
            subjectIdx++;
            if (skippedForDay.has(cand.id)) {
              deferredQueue.push(cand);
              continue;
            }
            sub = cand;
            break;
          }
        }
        if (!sub) break;
        const id = `${activePlan.id}-${iso}-${b}`;
        const finalDate = overrides[id] || iso;
        const syncInfo = resolveCycleSync(id, finalDate, sub.id);
        out.push({
          id,
          date: finalDate,
          subjectId: sub.id,
          name: sub.name,
          color: sub.color,
          minutes: syncInfo.loggedMinutes ?? perBlockMinutes,
          done: syncInfo.done,
          overdue: !syncInfo.done && finalDate < today,
          loggedMinutes: syncInfo.loggedMinutes,
          loggedTopics: syncInfo.loggedTopics,
          loggedQuestions: syncInfo.loggedQuestions,
          loggedStopPoint: syncInfo.loggedStopPoint,
          loggedMethod: syncInfo.loggedMethod,
        });
      }
      pinnedIdsFixed.forEach((pinId, pIdx) => {
        const pinSub = findAgendaSubject(pinId);
        if (!pinSub) return;
        const id = `${activePlan.id}-pin-${iso}-${pIdx}`;
        const finalDate = overrides[id] || iso;
        const syncInfo = resolveCycleSync(id, finalDate, pinSub.id);
        out.push({
          id,
          date: finalDate,
          subjectId: pinSub.id,
          name: pinSub.name,
          color: pinSub.color,
          minutes: syncInfo.loggedMinutes ?? perBlockMinutes,
          done: syncInfo.done,
          overdue: !syncInfo.done && finalDate < today,
          loggedMinutes: syncInfo.loggedMinutes,
          loggedTopics: syncInfo.loggedTopics,
          loggedQuestions: syncInfo.loggedQuestions,
          loggedStopPoint: syncInfo.loggedStopPoint,
          loggedMethod: syncInfo.loggedMethod,
        });
      });
    }
    appendExtraLoggedBlocks();
    return out;
  }, [activePlan, subjects, topics, today, loggedByDateSubject]);

  // Atribui os tópicos da Agenda preservando no bloco do dia os tópicos já marcados no Edital naquela data
  // (em vez de pular para o próximo tópico; só adiciona outro no dia se o aluno estudar/marcar outro também)
  const scheduledBlocks: ScheduledBlock[] = useMemo(() => {
    const unstudiedBySub: Record<string, string[]> = {};
    const studiedOnDateBySub: Record<string, string[]> = {};
    for (const t of topics) {
      if (t.studied && t.studied_at) {
        const dIso = t.studied_at.slice(0, 10);
        const k = `${dIso}__${t.subject_id}`;
        if (!studiedOnDateBySub[k]) studiedOnDateBySub[k] = [];
        if (!studiedOnDateBySub[k].includes(t.title)) {
          studiedOnDateBySub[k].push(t.title);
        }
      } else if (!t.studied && isMainTopicTitle(t.title)) {
        if (!unstudiedBySub[t.subject_id]) unstudiedBySub[t.subject_id] = [];
        unstudiedBySub[t.subject_id].push(t.title);
      }
    }

    const cursorBySub: Record<string, number> = {};
    const sorted = [...rawScheduledBlocks].sort((a, b) => a.date.localeCompare(b.date));
    const plannedMap = new Map<string, string[]>();
    const editalTopicsMap = new Map<string, string[]>();
    const consumedEditalKey = new Set<string>();

    for (const blk of sorted) {
      const editalKey = `${blk.date}__${blk.subjectId}`;
      const markedOnBlkDate = !consumedEditalKey.has(editalKey)
        ? studiedOnDateBySub[editalKey] || []
        : [];

      if (markedOnBlkDate.length > 0) {
        consumedEditalKey.add(editalKey);
        const merged = [...(blk.loggedTopics || [])];
        for (const title of markedOnBlkDate) {
          if (!merged.includes(title)) merged.push(title);
        }
        editalTopicsMap.set(blk.id, merged);
        // Não substitui o bloco de hoje pelos próximos tópicos não estudados!
        continue;
      }

      if (blk.done || blk.date < today) continue;
      const list = unstudiedBySub[blk.subjectId] || [];
      const cur = cursorBySub[blk.subjectId] || 0;
      const slice = list.slice(cur, cur + 2);
      if (slice.length > 0) {
        plannedMap.set(blk.id, slice);
        cursorBySub[blk.subjectId] = cur + slice.length;
      }
    }

    const mapped = rawScheduledBlocks.map((b) => {
      const mergedLogged = editalTopicsMap.get(b.id);
      return {
        ...b,
        loggedTopics: mergedLogged ?? b.loggedTopics,
        plannedTopics: mergedLogged ? [] : plannedMap.get(b.id) || [],
      };
    });
    const orderMap = activePlan?.blockOrderByDay;
    if (!orderMap) return mapped;
    return [...mapped].sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      const ord = orderMap[a.date];
      if (!ord || ord.length === 0) return 0;
      const ia = ord.indexOf(a.id);
      const ib = ord.indexOf(b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [rawScheduledBlocks, topics, today, activePlan?.blockOrderByDay]);

  const liveEstimatedInfo = useMemo(() => {
    if (!activePlan) return null;
    const targetSubIds = activePlan.followCycle
      ? subjects.map((s) => s.id)
      : activePlan.subjectIds;
    const countOnlyUnstudied = activePlan.accountForStudied !== false;
    const remainingMain = topics.filter(
      (t) =>
        targetSubIds.includes(t.subject_id) &&
        (countOnlyUnstudied ? !t.studied : true) &&
        isMainTopicTitle(t.title)
    ).length;
    const sessionsNeeded = Math.ceil(remainingMain / 2);
    const estDate = estimateFinishDate(
      today,
      remainingMain,
      activePlan.dailyHoursByDow,
      activePlan.dailyReviewMinutes || 0,
      activePlan.subjectsPerDay || 0,
      activePlan.blockMinutes || 90
    );
    return { remainingMain, sessionsNeeded, estDate };
  }, [activePlan, subjects, topics, today]);

  const overdueBlocks = scheduledBlocks.filter((b) => b.overdue);
  const todayPendingBlocks = scheduledBlocks.filter((b) => b.date === today && !b.done);

  function reorganizePendingFrom(targetStartDate: string, includeTodayPending: boolean) {
    if (!activePlan) return;
    const delayed = scheduledBlocks
      .filter((b) => !b.done && (includeTodayPending ? b.date <= today : b.date < targetStartDate))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (delayed.length === 0) return;

    const delayedIds = new Set(delayed.map((b) => b.id));
    const upcoming = scheduledBlocks
      .filter((b) => !b.done && b.date >= targetStartDate && !delayedIds.has(b.id))
      .sort((a, b) => a.date.localeCompare(b.date));

    const queue = [...delayed, ...upcoming];
    const nextOverrides = { ...(activePlan.movedOverrides || {}) };
    const fixedPerDay = Number(activePlan.subjectsPerDay || 0);

    let cursor = targetStartDate;
    let cursorCap = 0;
    let usedToday = 0;

    const getDayCapacity = (iso: string) => {
      const dow = parseISO(iso).getDay();
      const hours = Number(activePlan.dailyHoursByDow[dow] || 0);
      if (hours <= 0) return 0;
      if (fixedPerDay > 0) return fixedPerDay;
      const netMin = Math.max(30, hours * 60 - (activePlan.dailyReviewMinutes || 0));
      return Math.max(1, Math.round(netMin / (activePlan.blockMinutes || 90)));
    };

    const advanceToStudyDay = (fromIso: string) => {
      let d = fromIso;
      for (let i = 0; i < 14; i++) {
        const cap = getDayCapacity(d);
        if (cap > 0) return { date: d, cap };
        d = addDaysISO(d, 1);
      }
      return { date: fromIso, cap: Math.max(1, fixedPerDay || 2) };
    };

    const first = advanceToStudyDay(cursor);
    cursor = first.date;
    cursorCap = first.cap;
    usedToday = 0;

    for (const blk of queue) {
      if (usedToday >= cursorCap) {
        const nxt = advanceToStudyDay(addDaysISO(cursor, 1));
        cursor = nxt.date;
        cursorCap = nxt.cap;
        usedToday = 0;
      }
      nextOverrides[blk.id] = cursor;
      usedToday++;
    }

    updateActivePlan((p) => ({ ...p, movedOverrides: nextOverrides }));
    return delayed.length;
  }

  // Reorganização automática ao virar o dia: matérias não estudadas de dias anteriores vão para hoje e empurram o resto em cascata!
  const autoRolloverKeyRef = useRef<string>('');
  useEffect(() => {
    if (!activePlan || overdueBlocks.length === 0) return;
    const key = `${activePlan.id}_${today}`;
    if (autoRolloverKeyRef.current === key) return;
    autoRolloverKeyRef.current = key;
    const movedCount = reorganizePendingFrom(today, false);
    if (movedCount && movedCount > 0) {
      notify(
        `${movedCount} ${movedCount === 1 ? 'matéria não estudada foi movida' : 'matérias não estudadas foram movidas'} para hoje e a agenda foi reorganizada!`,
        'info'
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlan?.id, overdueBlocks.length, today]);

  function pullOverdueForward() {
    const moved = reorganizePendingFrom(today, false);
    if (moved) {
      notify('Matérias atrasadas movidas para hoje e agenda reorganizada!', 'success');
    }
  }

  function moveTodayPendingToTomorrow() {
    const tomorrow = addDaysISO(today, 1);
    const moved = reorganizePendingFrom(tomorrow, true);
    if (moved) {
      notify(
        `${moved} ${moved === 1 ? 'matéria pendente de hoje foi movida' : 'matérias pendentes de hoje foram movidas'} para o próximo dia de estudo e a agenda foi reorganizada!`,
        'success'
      );
    }
  }

  const [statusModalBlock, setStatusModalBlock] = useState<ScheduledBlock | null>(null);

  function adjustDayExtraSlot(iso: string, delta: 1 | -1) {
    if (!activePlan) return;
    const dow = parseISO(iso).getDay();
    const hours = Number(activePlan.dailyHoursByDow[dow] || 0);
    const fixedPerDay = Number(activePlan.subjectsPerDay || 0);
    const baseDayMin =
      hours > 0 ? Math.max(30, Math.round(hours * 60 - (activePlan.dailyReviewMinutes || 0))) : 0;
    const baseSlots =
      hours > 0
        ? fixedPerDay > 0
          ? fixedPerDay
          : Math.max(1, Math.round(baseDayMin / (activePlan.blockMinutes || 90)))
        : 0;

    const snapshot: StudyPlan = JSON.parse(JSON.stringify(activePlan));
    updateActivePlan((p) => {
      const prevMap = p.extraSlotsByDate || {};
      const nextVal = Math.max(-baseSlots, (prevMap[iso] || 0) + delta);
      const nextMap = { ...prevMap };
      if (nextVal === 0) {
        delete nextMap[iso];
      } else {
        nextMap[iso] = nextVal;
      }
      const nextSkipped = { ...(p.skippedSubjectsByDate || {}) };
      if (delta > 0 && nextSkipped[iso]?.length) {
        const remaining = nextSkipped[iso].slice(0, -1);
        if (remaining.length === 0) {
          delete nextSkipped[iso];
        } else {
          nextSkipped[iso] = remaining;
        }
      }
      return {
        ...p,
        extraSlotsByDate: nextMap,
        skippedSubjectsByDate: nextSkipped,
      };
    });
    notify(
      delta > 0
        ? `Próxima matéria adicionada em ${formatDateBR(iso).slice(0, 5)} e restante da agenda reorganizado!`
        : `1 matéria removida de ${formatDateBR(iso).slice(0, 5)} e conteúdo reorganizado nos próximos dias!`,
      'success',
      () => updateActivePlan(() => snapshot)
    );
  }

  function addSpecificSubjectToDay(iso: string, subjectId: string, subjectName: string) {
    if (!activePlan) return;
    const snapshot: StudyPlan = JSON.parse(JSON.stringify(activePlan));
    if (activePlan.useCustomTemplate && activePlan.customWeeklyTemplate) {
      const dow = parseISO(iso).getDay();
      updateActivePlan((p) => {
        const prevTpl = p.customWeeklyTemplate || {};
        return {
          ...p,
          customWeeklyTemplate: {
            ...prevTpl,
            [dow]: [...(prevTpl[dow] || []), subjectId],
          },
          movedOverrides: {},
        };
      });
      setAddSubjectDateIso(null);
      notify(
        `"${subjectName}" adicionada em ${DAY_FULL[dow]} e replicada para todas as semanas!`,
        'success',
        () => updateActivePlan(() => snapshot)
      );
      return;
    }
    updateActivePlan((p) => {
      const prevPinned = p.pinnedSubjectsByDate?.[iso] || [];
      const nextPinned = {
        ...(p.pinnedSubjectsByDate || {}),
        [iso]: [...prevPinned, subjectId],
      };
      const nextSkipped = { ...(p.skippedSubjectsByDate || {}) };
      if (nextSkipped[iso]?.includes(subjectId)) {
        const filtered = nextSkipped[iso].filter((id) => id !== subjectId);
        if (filtered.length === 0) delete nextSkipped[iso];
        else nextSkipped[iso] = filtered;
      }
      return {
        ...p,
        pinnedSubjectsByDate: nextPinned,
        skippedSubjectsByDate: nextSkipped,
      };
    });
    setAddSubjectDateIso(null);
    notify(
      `"${subjectName}" adicionada em ${formatDateBR(iso).slice(0, 5)}!`,
      'success',
      () => updateActivePlan(() => snapshot)
    );
  }

  function removeBlockFromDay(block: ScheduledBlock) {
    if (!activePlan || block.id.startsWith('extra-log-') || block.id.startsWith('extra-day-')) return;
    const iso = block.date;
    const snapshot: StudyPlan = JSON.parse(JSON.stringify(activePlan));
    if (activePlan.useCustomTemplate && activePlan.customWeeklyTemplate) {
      const dow = parseISO(iso).getDay();
      const idxMatch = block.id.match(/-tpl-\d{4}-\d{2}-\d{2}-(\d+)$/);
      const explicitIdx = idxMatch ? Number(idxMatch[1]) : -1;
      updateActivePlan((p) => {
        const prevTpl = p.customWeeklyTemplate || {};
        const arr = [...(prevTpl[dow] || [])];
        if (explicitIdx >= 0 && explicitIdx < arr.length && arr[explicitIdx] === block.subjectId) {
          arr.splice(explicitIdx, 1);
        } else {
          const fallbackIdx = arr.indexOf(block.subjectId);
          if (fallbackIdx !== -1) arr.splice(fallbackIdx, 1);
        }
        return {
          ...p,
          customWeeklyTemplate: {
            ...prevTpl,
            [dow]: arr,
          },
          movedOverrides: {},
        };
      });
      notify(
        `"${block.name}" removida de ${DAY_FULL[dow]} e atualizada nas próximas semanas!`,
        'success',
        () => updateActivePlan(() => snapshot)
      );
      return;
    }
    // Se o bloco foi adicionado manualmente via "+ Mat." (-pin-), remove direto de pinnedSubjectsByDate
    if (block.id.includes('-pin-')) {
      updateActivePlan((p) => {
        const nextPinned = { ...(p.pinnedSubjectsByDate || {}) };
        const arr = [...(nextPinned[iso] || [])];
        const idx = arr.indexOf(block.subjectId);
        if (idx !== -1) arr.splice(idx, 1);
        if (arr.length === 0) delete nextPinned[iso];
        else nextPinned[iso] = arr;
        const nextOv = { ...(p.movedOverrides || {}) };
        delete nextOv[block.id];
        return { ...p, pinnedSubjectsByDate: nextPinned, movedOverrides: nextOv };
      });
      notify(
        `"${block.name}" removida de ${formatDateBR(iso).slice(0, 5)}.`,
        'success',
        () => updateActivePlan(() => snapshot)
      );
      return;
    }

    // Se o bloco foi trazido para este dia via Mover, remove o override primeiro
    if (activePlan.movedOverrides?.[block.id]) {
      updateActivePlan((p) => {
        const nextOv = { ...p.movedOverrides };
        delete nextOv[block.id];
        return { ...p, movedOverrides: nextOv };
      });
      notify(
        `"${block.name}" devolvida para a programação original.`,
        'success',
        () => updateActivePlan(() => snapshot)
      );
      return;
    }

    const dow = parseISO(iso).getDay();
    const hours = Number(activePlan.dailyHoursByDow[dow] || 0);
    const fixedPerDay = Number(activePlan.subjectsPerDay || 0);
    const baseDayMin =
      hours > 0 ? Math.max(30, Math.round(hours * 60 - (activePlan.dailyReviewMinutes || 0))) : 0;
    const baseSlots =
      hours > 0
        ? fixedPerDay > 0
          ? fixedPerDay
          : Math.max(1, Math.round(baseDayMin / (activePlan.blockMinutes || 90)))
        : 0;

    updateActivePlan((p) => {
      const prevMap = p.extraSlotsByDate || {};
      const nextVal = Math.max(-baseSlots, (prevMap[iso] || 0) - 1);
      const nextMap = { ...prevMap };
      if (nextVal === 0) {
        delete nextMap[iso];
      } else {
        nextMap[iso] = nextVal;
      }
      const nextPinned = { ...(p.pinnedSubjectsByDate || {}) };
      const pinnedArr = nextPinned[iso] || [];
      const pIdx = pinnedArr.indexOf(block.subjectId);
      const wasPinnedHere = pIdx !== -1;
      if (wasPinnedHere) {
        const updatedPin = [...pinnedArr];
        updatedPin.splice(pIdx, 1);
        if (updatedPin.length === 0) delete nextPinned[iso];
        else nextPinned[iso] = updatedPin;
      }
      const prevSkipped = p.skippedSubjectsByDate?.[iso] || [];
      const nextSkippedList =
        wasPinnedHere || prevSkipped.includes(block.subjectId)
          ? prevSkipped
          : [...prevSkipped, block.subjectId];
      return {
        ...p,
        extraSlotsByDate: nextMap,
        pinnedSubjectsByDate: nextPinned,
        skippedSubjectsByDate: {
          ...(p.skippedSubjectsByDate || {}),
          [iso]: nextSkippedList,
        },
      };
    });
    notify(
      `"${block.name}" removida de ${formatDateBR(iso).slice(0, 5)} e reorganizada nos próximos dias!`,
      'success',
      () => updateActivePlan(() => snapshot)
    );
  }

  function toggleBlockDone(blockId: string, currentlyDone?: boolean) {
    if (!activePlan) return;
    const snapshot: StudyPlan = JSON.parse(JSON.stringify(activePlan));
    updateActivePlan((p) => {
      const isManualDone = p.completedBlockIds.includes(blockId);
      const shouldUndo = currentlyDone !== undefined ? currentlyDone : isManualDone;
      const prevIgnored = p.ignoredSyncedBlockIds || [];
      if (shouldUndo) {
        return {
          ...p,
          completedBlockIds: p.completedBlockIds.filter((id) => id !== blockId),
          ignoredSyncedBlockIds: prevIgnored.includes(blockId)
            ? prevIgnored
            : [...prevIgnored, blockId],
        };
      }
      return {
        ...p,
        completedBlockIds: isManualDone ? p.completedBlockIds : [...p.completedBlockIds, blockId],
        ignoredSyncedBlockIds: prevIgnored.filter((id) => id !== blockId),
      };
    });
    notify('Status do bloco atualizado na agenda.', 'success', () => updateActivePlan(() => snapshot));
  }

  function reorderDayBlock(iso: string, fromId: string, toId: string) {
    if (!activePlan || fromId === toId) return;
    const dayBlocks = scheduledBlocks.filter((b) => b.date === iso);
    const dayIds = dayBlocks.map((b) => b.id);
    const fromIdx = dayIds.indexOf(fromId);
    const toIdx = dayIds.indexOf(toId);
    if (fromIdx === -1 || toIdx === -1) return;
    const snapshot: StudyPlan = JSON.parse(JSON.stringify(activePlan));

    if (activePlan.useCustomTemplate && activePlan.customWeeklyTemplate) {
      const dow = parseISO(iso).getDay();
      updateActivePlan((p) => {
        const prevTpl = p.customWeeklyTemplate || {};
        const arr = [...(prevTpl[dow] || [])];
        if (fromIdx < arr.length && toIdx < arr.length) {
          const [movedSub] = arr.splice(fromIdx, 1);
          arr.splice(toIdx, 0, movedSub);
        }
        return {
          ...p,
          customWeeklyTemplate: { ...prevTpl, [dow]: arr },
        };
      });
      notify(`Ordem de ${DAY_FULL[dow]} atualizada e replicada!`, 'success', () =>
        updateActivePlan(() => snapshot)
      );
      return;
    }

    const nextIds = [...dayIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    updateActivePlan((p) => ({
      ...p,
      blockOrderByDay: { ...(p.blockOrderByDay || {}), [iso]: nextIds },
    }));
    notify('Ordem das matérias do dia atualizada.', 'success', () => updateActivePlan(() => snapshot));
  }

  function shiftDayBlock(iso: string, blockId: string, dir: -1 | 1) {
    if (!activePlan) return;
    const dayIds = scheduledBlocks.filter((b) => b.date === iso).map((b) => b.id);
    const idx = dayIds.indexOf(blockId);
    const targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= dayIds.length) return;

    if (activePlan.useCustomTemplate && activePlan.customWeeklyTemplate) {
      const dow = parseISO(iso).getDay();
      updateActivePlan((p) => {
        const prevTpl = p.customWeeklyTemplate || {};
        const arr = [...(prevTpl[dow] || [])];
        if (idx < arr.length && targetIdx < arr.length) {
          const [movedSub] = arr.splice(idx, 1);
          arr.splice(targetIdx, 0, movedSub);
        }
        return {
          ...p,
          customWeeklyTemplate: { ...prevTpl, [dow]: arr },
        };
      });
      return;
    }

    const nextIds = [...dayIds];
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);
    updateActivePlan((p) => ({
      ...p,
      blockOrderByDay: { ...(p.blockOrderByDay || {}), [iso]: nextIds },
    }));
  }

  function moveBlockToDate(block: ScheduledBlock, targetDate: string, keepTogether = false) {
    if (!activePlan || !targetDate) return;
    const snapshot: StudyPlan = JSON.parse(JSON.stringify(activePlan));

    if (activePlan.useCustomTemplate && activePlan.customWeeklyTemplate) {
      const fromDow = parseISO(block.date).getDay();
      const targetDow = parseISO(targetDate).getDay();
      if (fromDow === targetDow) {
        setMoveTargetBlock(null);
        return;
      }
      const idxMatch = block.id.match(/-tpl-\d{4}-\d{2}-\d{2}-(\d+)$/);
      const explicitIdx = idxMatch ? Number(idxMatch[1]) : -1;
      updateActivePlan((p) => {
        const prevTpl = p.customWeeklyTemplate || {};
        const fromArr = [...(prevTpl[fromDow] || [])];
        if (explicitIdx >= 0 && explicitIdx < fromArr.length && fromArr[explicitIdx] === block.subjectId) {
          fromArr.splice(explicitIdx, 1);
        } else {
          const fallbackIdx = fromArr.indexOf(block.subjectId);
          if (fallbackIdx !== -1) fromArr.splice(fallbackIdx, 1);
        }
        const toArr = [...(prevTpl[targetDow] || []), block.subjectId];
        return {
          ...p,
          customWeeklyTemplate: {
            ...prevTpl,
            [fromDow]: fromArr,
            [targetDow]: toArr,
          },
          movedOverrides: {},
        };
      });
      setMoveTargetBlock(null);
      notify(
        `"${block.name}" movida para ${DAY_FULL[targetDow]} e replicada para todas as semanas (sem alterar suas outras matérias)!`,
        'success',
        () => updateActivePlan(() => snapshot)
      );
      return;
    }
    const nextOverrides: Record<string, string> = {
      ...(activePlan.movedOverrides || {}),
      [block.id]: targetDate,
    };

    if (keepTogether) {
      updateActivePlan((p) => ({ ...p, movedOverrides: nextOverrides }));
      setMoveTargetBlock(null);
      notify(
        `${block.name} movida para ${formatDateBR(targetDate)} (mantendo os outros blocos do dia).`,
        'success',
        () => updateActivePlan(() => snapshot)
      );
      return;
    }

    const fixedPerDay = Number(activePlan.subjectsPerDay || 0);
    const getDayCapacity = (iso: string) => {
      const dow = parseISO(iso).getDay();
      const hours = Number(activePlan.dailyHoursByDow[dow] || 0);
      if (hours <= 0) return fixedPerDay > 0 ? fixedPerDay : 2;
      if (fixedPerDay > 0) return fixedPerDay;
      const netMin = Math.max(30, hours * 60 - (activePlan.dailyReviewMinutes || 0));
      return Math.max(1, Math.round(netMin / (activePlan.blockMinutes || 90)));
    };
    const nextStudyDay = (fromIso: string) => {
      let d = fromIso;
      for (let i = 0; i < 14; i++) {
        const dow = parseISO(d).getDay();
        if (Number(activePlan.dailyHoursByDow[dow] || 0) > 0) return d;
        d = addDaysISO(d, 1);
      }
      return fromIso;
    };

    const pendingFromTarget = scheduledBlocks
      .filter((b) => !b.done)
      .map((b) => ({
        id: b.id,
        date: b.id === block.id ? targetDate : b.date,
        isMoved: b.id === block.id,
      }))
      .filter((b) => b.date >= targetDate);

    const byDate = new Map<string, { id: string; isMoved: boolean }[]>();
    for (const item of pendingFromTarget) {
      if (!byDate.has(item.date)) byDate.set(item.date, []);
      byDate.get(item.date)!.push({ id: item.id, isMoved: item.isMoved });
    }

    let cursor = targetDate;
    let overflowCount = 0;
    for (let guard = 0; guard < 90; guard++) {
      const list = byDate.get(cursor);
      if (list && list.length > 0) {
        list.sort((a, b) => (a.isMoved === b.isMoved ? 0 : a.isMoved ? -1 : 1));
        const cap = getDayCapacity(cursor);
        if (list.length > cap) {
          const excess = list.splice(cap);
          const nextIso = nextStudyDay(addDaysISO(cursor, 1));
          if (!byDate.has(nextIso)) byDate.set(nextIso, []);
          byDate.set(nextIso, [...excess.map((x) => ({ ...x, isMoved: false })), ...byDate.get(nextIso)!]);
          overflowCount += excess.length;
        }
        for (const kept of list) {
          nextOverrides[kept.id] = cursor;
        }
      }
      cursor = addDaysISO(cursor, 1);
    }

    updateActivePlan((p) => ({ ...p, movedOverrides: nextOverrides }));
    setMoveTargetBlock(null);
    notify(
      overflowCount > 0
        ? `${block.name} movida para ${formatDateBR(targetDate)} e dias seguintes reorganizados!`
        : `${block.name} movida para ${formatDateBR(targetDate)}!`,
      'success'
    );
  }

  function confirmMoveBlock() {
    if (!moveTargetBlock || !moveToDate) return;
    moveBlockToDate(moveTargetBlock, moveToDate, moveKeepTogether);
  }

  // Grade de Aulas handlers
  function handleAddClass(e: React.FormEvent) {
    e.preventDefault();
    const selectedSub = subjects.find((s) => s.id === clsSubjectId);
    const subName = selectedSub?.name || clsCustomName.trim();
    if (!subName) return;
    const prof = clsProfessor.trim() || (selectedSub ? store.subjectProfessors[selectedSub.id] || '' : '');

    const newSlot: ClassSlot = {
      id: `cls-${Date.now()}`,
      dayOfWeek: clsDow,
      startTime: clsStart,
      endTime: clsEnd,
      subjectId: selectedSub?.id || '',
      subjectName: subName,
      professor: prof,
      location: clsLocation.trim(),
    };

    const nextProfs = { ...store.subjectProfessors };
    if (selectedSub && prof) {
      nextProfs[selectedSub.id] = prof;
    }

    saveStore({
      ...store,
      classes: [...store.classes, newSlot],
      subjectProfessors: nextProfs,
    });

    setShowAddClass(false);
    setClsCustomName('');
    setClsProfessor('');
    setClsLocation('');
    notify(`Aula de ${subName} adicionada à grade!`, 'success');
  }

  function deleteClassSlot(id: string) {
    saveStore({ ...store, classes: store.classes.filter((c) => c.id !== id) });
  }

  function updateSubjectProfessor(subjectId: string, profName: string) {
    saveStore({
      ...store,
      subjectProfessors: { ...store.subjectProfessors, [subjectId]: profName },
    });
  }

  // Provas, Trabalhos & Entregas handlers
  function handleAddAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (!asTitle.trim() || !asDate) return;
    const sub = subjects.find((s) => s.id === asSubjectId);
    const item: AssessmentItem = {
      id: `assess-${Date.now()}`,
      kind: asKind,
      title: asTitle.trim(),
      subjectId: sub?.id || '',
      subjectName: sub?.name || '',
      professor: sub ? store.subjectProfessors[sub.id] || '' : '',
      date: asDate,
      time: asTime,
      weight: asWeight.trim(),
      notes: asNotes.trim(),
      done: false,
    };
    saveStore({
      ...store,
      assessments: [...store.assessments, item].sort((a, b) => a.date.localeCompare(b.date)),
    });
    setShowAddAssess(false);
    setAsTitle('');
    setAsTime('');
    setAsWeight('');
    setAsNotes('');
    notify(`${asKind} "${item.title}" agendado!`, 'success');
  }

  function toggleAssessmentDone(id: string) {
    saveStore({
      ...store,
      assessments: store.assessments.map((a) => (a.id === id ? { ...a, done: !a.done } : a)),
    });
  }

  function deleteAssessment(id: string) {
    saveStore({
      ...store,
      assessments: store.assessments.filter((a) => a.id !== id),
    });
  }

  // Exportação Google Agenda (.ics)
  function handleExportGoogleCalendar() {
    const safeName = (profile?.name || 'StudyFlow').replace(/[^a-zA-Z0-9_-]/g, '_');
    const count = downloadIcsFile({
      filename: `StudyFlow_${safeName}.ics`,
      calendarName: `StudyFlow — ${profile?.name || 'Estudos'}`,
      classes: store.classes,
      assessments: store.assessments,
      blocks: scheduledBlocks,
    });
    if (count === 0) {
      notify('Adicione aulas, provas ou monte um cronograma antes de exportar.', 'info');
      return;
    }
    notify(
      `${count} evento(s) exportado(s)! Importe o arquivo .ics no Google Agenda ou abra no iPhone.`,
      'success'
    );
  }

  // Semana / Mês helpers para Cronograma
  const weekStart = startOfWeekMonday(cursorDate);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDaysISO(weekStart, i));

  const monthDate = parseISO(cursorDate);
  const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const monthDaysCount = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate();
  const leadingBlanks = (monthStart.getDay() + 6) % 7;
  const monthGridCells = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: monthDaysCount }, (_, i) =>
      toISO(new Date(monthDate.getFullYear(), monthDate.getMonth(), i + 1))
    ),
  ];

  const sortedAssessments = [...store.assessments].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return a.date.localeCompare(b.date);
  });

  const pendingAssessCount = store.assessments.filter((a) => !a.done).length;

  const inputClass =
    'w-full rounded-xl bg-[var(--bg-card)] border border-slate-300 dark:border-slate-600 px-3 py-2 text-xs';

  return (
    <div className="space-y-3">
      {/* Cabeçalho compacto unificado: Título + Abas + Exportar (.ics) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-teal-600 shrink-0" />
            {isSchoolOrCollege ? 'Grade de Aulas & Cronograma' : 'Agenda & Cronogramas'}
          </h1>

          <div className="inline-flex flex-wrap p-0.5 rounded-xl subtle-surface gap-0.5">
        {isSchoolOrCollege && (
          <button
            type="button"
            onClick={() => setActiveTab('aulas')}
            className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
              activeTab === 'aulas'
                ? 'bg-teal-600 text-white shadow-sm'
                : 'text-muted-theme hover:text-[var(--text-main)]'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Grade de Aulas ({store.classes.length})
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('avaliacoes')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
            activeTab === 'avaliacoes'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'text-muted-theme hover:text-[var(--text-main)]'
          }`}
        >
          <FileCheck2 className="w-4 h-4" />
          {isSchoolOrCollege ? 'Provas & Trabalhos' : 'Provas & Tarefas'}
          {pendingAssessCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                activeTab === 'avaliacoes'
                  ? 'bg-white/25 text-white'
                  : 'bg-teal-600/15 text-teal-700 dark:text-teal-300'
              }`}
            >
              {pendingAssessCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cronograma')}
          className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
            activeTab === 'cronograma'
              ? 'bg-teal-600 text-white shadow-sm'
              : 'text-muted-theme hover:text-[var(--text-main)]'
          }`}
        >
          <CalendarRange className="w-3.5 h-3.5" />
          Cronograma
        </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportGoogleCalendar}
          className="px-3 py-1.5 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          title="Baixa um arquivo .ics compatível com Google Agenda (PC) e Calendário do iPhone"
        >
          <Download className="w-3.5 h-3.5 text-teal-600" />
          Exportar (.ics)
        </button>
      </div>

      {/* ============================================================
          ABA 1: GRADE DE AULAS SEMANAL (FACULDADE / ESCOLA)
          ============================================================ */}
      {activeTab === 'aulas' && isSchoolOrCollege && (
        <div className="space-y-4 animate-fade-in-up">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-theme">
              Monte sua grade semanal de horários com matéria, professor e sala.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowProfessors((v) => !v)}
                className="px-3.5 py-2 rounded-xl subtle-surface border border-theme text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <UserCheck className="w-3.5 h-3.5 text-teal-600" />
                Professores por matéria
              </button>
              <button
                type="button"
                onClick={() => {
                  setClsSubjectId(subjects[0]?.id || '');
                  setClsProfessor(subjects[0] ? store.subjectProfessors[subjects[0].id] || '' : '');
                  setShowAddClass(true);
                }}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Adicionar Aula
              </button>
            </div>
          </div>

          {/* Painel recolhível: Cadastro de Professor por Matéria */}
          {showProfessors && (
            <div className="card-surface rounded-2xl p-5 space-y-3 animate-fade-in-up">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-teal-600" />
                  Professores das Matérias
                </h2>
                <button
                  type="button"
                  onClick={() => setShowProfessors(false)}
                  className="text-xs font-semibold text-muted-theme hover:underline"
                >
                  Fechar
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {subjects.map((sub) => (
                  <div key={sub.id} className="subtle-surface rounded-xl p-3 space-y-1.5">
                    <label className="text-xs font-bold flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span className="truncate">{sub.name}</span>
                    </label>
                    <input
                      value={store.subjectProfessors[sub.id] || ''}
                      onChange={(e) => updateSubjectProfessor(sub.id, e.target.value)}
                      placeholder="Nome do(a) professor(a)..."
                      className={inputClass}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Grade Semanal (Segunda a Sábado) */}
          {store.classes.length === 0 ? (
            <div className="card-surface rounded-2xl p-10 text-center space-y-3">
              <GraduationCap className="w-9 h-9 mx-auto text-teal-600 opacity-70" />
              <p className="font-bold text-sm">Sua grade de aulas está vazia</p>
              <p className="text-xs text-muted-theme max-w-md mx-auto">
                Adicione os horários das suas aulas (dia da semana, horário, matéria, professor e sala) para montar seu calendário escolar/universitário.
              </p>
              <button
                type="button"
                onClick={() => {
                  setClsSubjectId(subjects[0]?.id || '');
                  setShowAddClass(true);
                }}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Adicionar primeira aula
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3, 4, 5, 6].map((dow) => {
                const dayClasses = store.classes
                  .filter((c) => c.dayOfWeek === dow)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime));
                const isTodayDow = new Date().getDay() === dow;

                return (
                  <div
                    key={dow}
                    className={`card-surface rounded-2xl p-4 space-y-3 ${
                      isTodayDow ? 'ring-2 ring-teal-500/40' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between border-b border-theme pb-2">
                      <span className="font-bold text-sm flex items-center gap-2">
                        {DAY_FULL[dow]}
                        {isTodayDow && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-600 text-white">
                            Hoje
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setClsDow(dow);
                          setClsSubjectId(subjects[0]?.id || '');
                          setClsProfessor(
                            subjects[0] ? store.subjectProfessors[subjects[0].id] || '' : ''
                          );
                          setShowAddClass(true);
                        }}
                        className="p-1 rounded-lg subtle-surface hover:bg-teal-600 hover:text-white"
                        title={`Adicionar aula na ${DAY_FULL[dow]}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {dayClasses.length === 0 ? (
                      <p className="text-xs text-muted-theme py-3 text-center">Sem aulas</p>
                    ) : (
                      <div className="space-y-2">
                        {dayClasses.map((cls) => {
                          const sub = subjects.find((s) => s.id === cls.subjectId);
                          const prof =
                            cls.professor ||
                            (cls.subjectId ? store.subjectProfessors[cls.subjectId] : '');
                          const gcalUrl = buildGoogleCalendarUrl({
                            title: `Aula: ${cls.subjectName}`,
                            dateISO: today,
                            startTime: cls.startTime,
                            endTime: cls.endTime,
                            description: prof ? `Professor(a): ${prof}` : 'Aula — StudyFlow',
                            location: cls.location,
                            weeklyDow: cls.dayOfWeek,
                          });

                          return (
                            <div
                              key={cls.id}
                              className="subtle-surface rounded-xl p-3 space-y-1.5 border-l-4"
                              style={{ borderLeftColor: sub?.color || '#0d9488' }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300 inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {cls.startTime} – {cls.endTime}
                                </span>
                                <div className="flex items-center gap-1">
                                  <a
                                    href={gcalUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="Adicionar aula recorrente ao Google Agenda"
                                    className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-muted-theme hover:text-teal-600"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => deleteClassSlot(cls.id)}
                                    title="Remover aula"
                                    className="p-1 rounded-lg hover:bg-rose-500/15 text-muted-theme hover:text-rose-600"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <p className="font-bold text-xs">{cls.subjectName}</p>
                              {(prof || cls.location) && (
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-theme">
                                  {prof && (
                                    <span className="inline-flex items-center gap-1">
                                      <UserCheck className="w-3 h-3" />
                                      {prof}
                                    </span>
                                  )}
                                  {cls.location && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="w-3 h-3" />
                                      {cls.location}
                                    </span>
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
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          ABA 2: PROVAS, TRABALHOS & ENTREGAS
          ============================================================ */}
      {activeTab === 'avaliacoes' && (
        <div className="space-y-4 animate-fade-in-up">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-muted-theme">
              Cadastre provas, trabalhos, seminários e entregas. Cada item pode ser enviado com 1 clique para o Google Agenda.
            </p>
            <button
              type="button"
              onClick={() => {
                setAsSubjectId(subjects[0]?.id || '');
                setAsDate(today);
                setShowAddAssess(true);
              }}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Nova Prova / Trabalho
            </button>
          </div>

          {sortedAssessments.length === 0 ? (
            <div className="card-surface rounded-2xl p-10 text-center space-y-3">
              <FileCheck2 className="w-9 h-9 mx-auto text-teal-600 opacity-70" />
              <p className="font-bold text-sm">Nenhuma prova ou trabalho cadastrado</p>
              <p className="text-xs text-muted-theme max-w-md mx-auto">
                Registre suas próximas avaliações, datas de entrega e pesos para acompanhar tudo pelo painel e exportar para o Google Agenda.
              </p>
              <button
                type="button"
                onClick={() => setShowAddAssess(true)}
                className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Cadastrar primeira avaliação
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {sortedAssessments.map((item) => {
                const diff = daysBetween(today, item.date);
                const prof =
                  item.professor ||
                  (item.subjectId ? store.subjectProfessors[item.subjectId] : '');
                const gcalUrl = buildGoogleCalendarUrl({
                  title: `[${item.kind}] ${item.title}`,
                  dateISO: item.date,
                  startTime: item.time || undefined,
                  description: [
                    item.subjectName ? `Matéria: ${item.subjectName}` : '',
                    prof ? `Professor(a): ${prof}` : '',
                    item.weight ? `Peso/Valor: ${item.weight}` : '',
                    item.notes || '',
                  ]
                    .filter(Boolean)
                    .join('\n'),
                });

                return (
                  <div
                    key={item.id}
                    className={`card-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      item.done ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleAssessmentDone(item.id)}
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          item.done
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {item.done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                            {item.kind}
                          </span>
                          {item.subjectName && (
                            <span className="text-[11px] font-semibold text-muted-theme">
                              {item.subjectName}
                            </span>
                          )}
                          {prof && (
                            <span className="text-[11px] text-muted-theme">· Prof. {prof}</span>
                          )}
                          {item.weight && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full subtle-surface">
                              {item.weight}
                            </span>
                          )}
                        </div>
                        <p className={`font-bold text-sm ${item.done ? 'line-through' : ''}`}>
                          {item.title}
                        </p>
                        {item.notes && (
                          <p className="text-xs text-muted-theme mt-0.5">{item.notes}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <span
                        className={`text-xs font-bold px-2.5 py-1 rounded-xl ${
                          item.done
                            ? 'subtle-surface text-muted-theme'
                            : diff < 0
                            ? 'bg-rose-500/15 text-rose-600'
                            : diff === 0
                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                            : 'subtle-surface'
                        }`}
                      >
                        {formatDateBR(item.date)}
                        {item.time ? ` · ${item.time}` : ''}
                        {!item.done &&
                          (diff < 0
                            ? ' (Atrasado)'
                            : diff === 0
                            ? ' (Hoje!)'
                            : ` (em ${diff}d)`)}
                      </span>
                      <a
                        href={gcalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1.5 rounded-xl subtle-surface hover:border-teal-500/50 border border-theme text-xs font-semibold inline-flex items-center gap-1"
                        title="Abrir no Google Agenda"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-teal-600" />
                        Google Agenda
                      </a>
                      <button
                        type="button"
                        onClick={() => deleteAssessment(item.id)}
                        className="p-1.5 rounded-xl hover:bg-rose-500/15 text-muted-theme hover:text-rose-600"
                        title="Excluir"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================
          ABA 3: CRONOGRAMA DE ESTUDOS (COMEÇA VAZIO ATÉ MONTAR!)
          ============================================================ */}
      {activeTab === 'cronograma' && (
        <div className="space-y-5 animate-fade-in-up">
          {!activePlan ? (
            <div className="card-surface rounded-3xl p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-teal-600/12 text-teal-600 flex items-center justify-center mx-auto">
                <CalendarRange className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="font-bold text-lg">Sua agenda de estudos está vazia</h2>
                <p className="text-xs text-muted-theme max-w-md mx-auto leading-relaxed">
                  Monte um cronograma escolhendo as matérias, a ordem desejada e sua carga horária por dia. Você pode criar vários cronogramas com nomes diferentes e alternar entre eles.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => openNewPlanWizard(true)}
                  className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-2 shadow-sm"
                >
                  <RefreshCw className="w-4 h-4" />
                  Seguir meu Ciclo de Estudos
                </button>
                <button
                  type="button"
                  onClick={() => openNewPlanWizard(false)}
                  className="px-5 py-2.5 rounded-xl subtle-surface border border-theme hover:border-teal-500/50 text-xs font-bold inline-flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4 text-teal-600" />
                  Montar Cronograma Personalizado
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Barra de seleção entre múltiplos cronogramas */}
              <div className="card-surface rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {store.plans.map((p) => {
                    const isActive = p.id === activePlan.id;
                    return (
                      <div key={p.id} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => selectPlan(p)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                            isActive
                              ? 'bg-teal-600 text-white shadow-sm'
                              : 'subtle-surface hover:opacity-85'
                          }`}
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditPlanWizard(p)}
                          className="p-1.5 rounded-lg text-muted-theme hover:text-teal-600"
                          title="Editar cronograma (matérias/dia, horários e ordem)"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deletePlan(p.id)}
                          className="p-1.5 rounded-lg text-muted-theme hover:text-rose-600"
                          title="Excluir cronograma"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => openNewPlanWizard(false)}
                    className="px-3.5 py-2 rounded-xl border border-dashed border-teal-500/50 text-teal-700 dark:text-teal-300 text-xs font-bold inline-flex items-center gap-1 hover:bg-teal-500/10"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Novo Cronograma
                  </button>
                </div>

                <div className="text-xs text-muted-theme flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const nextFollow = !activePlan.followCycle;
                      updateActivePlan((p) => ({
                        ...p,
                        followCycle: nextFollow,
                        useCustomTemplate: nextFollow ? false : p.useCustomTemplate,
                      }));
                      notify(
                        nextFollow
                          ? 'Agenda sincronizada ao vivo com a ordem e as horas do seu Ciclo de Estudos!'
                          : 'Modo personalizado ativado para este cronograma.',
                        'success'
                      );
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border transition ${
                      activePlan.followCycle
                        ? 'bg-teal-600/12 border-teal-500/40 text-teal-700 dark:text-teal-300'
                        : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)]'
                    }`}
                    title="Usa automaticamente a ordem e a quantidade de horas definidas no seu Ciclo de Estudos"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {activePlan.followCycle
                      ? 'Seguindo Ciclo de Estudos'
                      : 'Seguir Ciclo de Estudos'}
                  </button>
                  <button
                    type="button"
                    onClick={openModelEditor}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border transition ${
                      activePlan.useCustomTemplate
                        ? 'bg-violet-600/15 border-violet-500/45 text-violet-700 dark:text-violet-300'
                        : 'subtle-surface border-theme text-muted-theme hover:text-[var(--text-main)] hover:border-violet-500/40'
                    }`}
                    title="Monte sua própria semana fictícia arrastando as matérias e replique automaticamente para toda a agenda"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    {activePlan.useCustomTemplate
                      ? 'Modelo Personalizado (Editar)'
                      : 'Alterar Modelo'}
                  </button>
                  {activePlan.useCustomTemplate ? (
                    <button
                      type="button"
                      onClick={restoreNormalAgendaModel}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition"
                      title="Alterna para a agenda automática normal (seu modelo personalizado continua salvo)"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Voltar ao normal
                    </button>
                  ) : hasSavedCustomTemplate ? (
                    <button
                      type="button"
                      onClick={activateCustomAgendaModel}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border border-violet-500/45 bg-violet-600/15 text-violet-700 dark:text-violet-300 hover:bg-violet-600/25 transition"
                      title="Alterna de volta para a sua agenda personalizada salva"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      Usar Personalizada
                    </button>
                  ) : null}
                  {todayPendingBlocks.length > 0 && (
                    <button
                      type="button"
                      onClick={moveTodayPendingToTomorrow}
                      className="px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 border border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition"
                      title="Move as matérias ainda não estudadas de hoje para amanhã e reorganiza os próximos dias"
                    >
                      <ArrowRightCircle className="w-3.5 h-3.5" />
                      Passar {todayPendingBlocks.length} pendente{todayPendingBlocks.length > 1 ? 's' : ''} de hoje p/ amanhã
                    </button>
                  )}
                  <span
                    title={
                      liveEstimatedInfo
                        ? `${liveEstimatedInfo.remainingMain} tópicos principais pendentes (sem subtópicos) ≈ ${liveEstimatedInfo.sessionsNeeded} sessões (2 tópicos/sessão)`
                        : undefined
                    }
                  >
                    Término estimado:{' '}
                    <strong className="text-teal-700 dark:text-teal-300">
                      {formatDateBR(liveEstimatedInfo?.estDate || activePlan.estimatedEndDate)}
                    </strong>
                    {liveEstimatedInfo && (
                      <span className="ml-1 text-[11px] opacity-80">
                        ({liveEstimatedInfo.remainingMain} tópicos · {liveEstimatedInfo.sessionsNeeded} sessões)
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {/* Aviso de blocos atrasados (puxar sem pular matéria) */}
              {overdueBlocks.length > 0 && (
                <div className="rounded-xl bg-amber-500/12 border border-amber-500/30 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {overdueBlocks.length} bloco(s) pendente(s) de dias anteriores.
                  </span>
                  <button
                    type="button"
                    onClick={pullOverdueForward}
                    className="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-[11px] shrink-0"
                  >
                    Puxar atrasados para hoje
                  </button>
                </div>
              )}

              {/* Barra única: Navegação (< Hoje > Mês) + Sugestão de hoje compacta + Semanal/Mensal */}
              <div className="flex items-center justify-between gap-2.5 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCursorDate(addDaysISO(cursorDate, viewMode === 'week' ? -7 : -30))
                    }
                    className="p-1.5 rounded-lg card-surface border border-theme"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCursorDate(today)}
                    className="px-2.5 py-1 rounded-lg card-surface border border-theme text-xs font-bold"
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCursorDate(addDaysISO(cursorDate, viewMode === 'week' ? 7 : 30))
                    }
                    className="p-1.5 rounded-lg card-surface border border-theme"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="text-sm font-bold ml-1">
                    {MONTH_NAMES[monthDate.getMonth()]} {monthDate.getFullYear()}
                  </span>
                </div>

                {(() => {
                  const nextTodayBlock = scheduledBlocks.find((b) => b.date === today && !b.done);
                  if (!nextTodayBlock) return null;
                  return (
                    <div className="card-surface rounded-xl px-3 py-1.5 border-l-4 border-l-teal-600 flex items-center gap-2.5 max-w-full">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400 mr-1.5">
                          Hoje:
                        </span>
                        <span className="text-xs font-extrabold truncate">
                          {nextTodayBlock.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const firstTitle = nextTodayBlock.plannedTopics?.[0];
                          const firstTp = firstTitle
                            ? topics.find((t) => t.subject_id === nextTodayBlock.subjectId && t.title === firstTitle)
                            : undefined;
                          startStopwatch(nextTodayBlock.subjectId, firstTp?.id || null);
                          if (profile?.id) router.push(`/p/${profile.id}/ciclo`);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Iniciar
                      </button>
                    </div>
                  );
                })()}

                <div className="inline-flex p-0.5 rounded-xl subtle-surface gap-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setViewMode('week')}
                    className={`px-3 py-1 rounded-lg ${
                      viewMode === 'week' ? 'bg-teal-600 text-white' : 'text-muted-theme'
                    }`}
                  >
                    Semanal
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('month')}
                    className={`px-3 py-1 rounded-lg ${
                      viewMode === 'month' ? 'bg-teal-600 text-white' : 'text-muted-theme'
                    }`}
                  >
                    Mensal
                  </button>
                </div>
              </div>

              {/* Visão Semanal — cards largos e confortáveis para leitura */}
              {viewMode === 'week' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {weekDays.map((iso) => {
                    const dayBlocks = scheduledBlocks.filter((b) => b.date === iso);
                    const dow = parseISO(iso).getDay();
                    const isToday = iso === today;
                    return (
                      <div
                        key={iso}
                        onDragOver={(e) => {
                          if (draggedAgendaBlock) {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            if (dragOverDayIso !== iso) setDragOverDayIso(iso);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverDayIso === iso) {
                            setDragOverDayIso(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const dragId = draggedAgendaBlock?.id || e.dataTransfer.getData('text/plain');
                          const dragDate = draggedAgendaBlock?.date;
                          if (dragId && dragDate !== iso) {
                            const blk = scheduledBlocks.find((x) => x.id === dragId);
                            if (blk && blk.date !== iso) moveBlockToDate(blk, iso, true);
                          }
                          setDraggedAgendaBlock(null);
                          setDragOverDayIso(null);
                        }}
                        className={`card-surface rounded-2xl p-3 space-y-2 min-h-[150px] transition ${
                          dragOverDayIso === iso && draggedAgendaBlock && draggedAgendaBlock.date !== iso
                            ? 'ring-2 ring-teal-500 bg-teal-500/[0.04]'
                            : isToday
                            ? 'ring-2 ring-teal-500/60'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 border-b border-theme pb-1.5">
                          <span className="text-xs font-bold">{DAY_LABELS[dow]}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setAddSubjectDateIso(iso)}
                              title="Escolher qual matéria adicionar neste dia"
                              className="px-1.5 h-5 rounded-md bg-teal-600/12 text-teal-700 dark:text-teal-300 hover:bg-teal-600 hover:text-white text-[10px] font-extrabold inline-flex items-center transition"
                            >
                              + Mat.
                            </button>
                            <span
                              className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
                                isToday ? 'bg-teal-600 text-white' : 'text-muted-theme'
                              }`}
                            >
                              {formatDateBR(iso).slice(0, 5)}
                            </span>
                          </div>
                        </div>
                        {dayBlocks.length === 0 ? (
                          <p className="text-[11px] text-muted-theme text-center py-4">Descanso</p>
                        ) : (
                          <div className="space-y-2">
                            {dayBlocks.map((b, bIdx) => (
                              <div
                                key={b.id}
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.effectAllowed = 'move';
                                  try {
                                    e.dataTransfer.setData('text/plain', b.id);
                                  } catch {
                                    // ignore
                                  }
                                  setDraggedAgendaBlock({ id: b.id, date: iso });
                                }}
                                onDragOver={(e) => {
                                  if (draggedAgendaBlock) {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                    if (dragOverDayIso !== iso) setDragOverDayIso(iso);
                                  }
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const dragId = draggedAgendaBlock?.id || e.dataTransfer.getData('text/plain');
                                  const dragDate = draggedAgendaBlock?.date;
                                  if (dragId) {
                                    if (dragDate === iso) {
                                      reorderDayBlock(iso, dragId, b.id);
                                    } else {
                                      const blk = scheduledBlocks.find((x) => x.id === dragId);
                                      if (blk && blk.date !== iso) moveBlockToDate(blk, iso, true);
                                    }
                                  }
                                  setDraggedAgendaBlock(null);
                                  setDragOverDayIso(null);
                                }}
                                onDragEnd={() => {
                                  setDraggedAgendaBlock(null);
                                  setDragOverDayIso(null);
                                }}
                                className={`rounded-xl p-2.5 text-xs border-l-4 subtle-surface space-y-1.5 transition cursor-grab active:cursor-grabbing ${
                                  b.done ? 'opacity-55' : ''
                                } ${
                                  draggedAgendaBlock?.id === b.id ? 'opacity-40 ring-1 ring-teal-500' : ''
                                }`}
                                style={{ borderLeftColor: b.color }}
                              >
                                <div className="flex items-start justify-between gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setInspectDayIso(iso)}
                                    title="Clique para ampliar este dia e ver todas as matérias e tópicos"
                                    className={`text-left flex-1 font-bold leading-snug hover:text-teal-600 transition ${
                                      b.done ? 'line-through' : ''
                                    }`}
                                  >
                                    {b.name}
                                  </button>
                                  {!b.done && !b.id.startsWith('extra-log-') && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        removeBlockFromDay(b);
                                      }}
                                      title="Tirar esta matéria deste dia (reorganiza nos próximos dias sem perder conteúdo)"
                                      className="p-0.5 rounded-md text-muted-theme hover:text-rose-600 hover:bg-rose-500/15 transition shrink-0"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                                {(b.loggedMinutes || b.loggedQuestions) && (
                                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold">
                                    {b.loggedMinutes
                                      ? `Estudado: ${
                                          b.loggedMinutes >= 60
                                            ? `${Math.floor(b.loggedMinutes / 60)}h${b.loggedMinutes % 60 > 0 ? ` ${b.loggedMinutes % 60}m` : ''}`
                                            : `${b.loggedMinutes} min`
                                        }`
                                      : ''}
                                    {b.loggedQuestions
                                      ? `${b.loggedMinutes ? ' · ' : ''}${b.loggedQuestions.correct}/${b.loggedQuestions.total} q`
                                      : ''}
                                  </p>
                                )}
                                {b.done && b.loggedTopics && b.loggedTopics.length > 0 && (
                                  <div className="space-y-0.5 pt-0.5 border-t border-theme/50">
                                    {b.loggedTopics.map((tp, tIdx) => (
                                      <p
                                        key={tIdx}
                                        title={tp}
                                        className="text-[10px] leading-tight text-emerald-700 dark:text-emerald-300 line-clamp-1 font-medium"
                                      >
                                        ✓ {tp}
                                      </p>
                                    ))}
                                  </div>
                                )}
                                {!b.done && b.plannedTopics && b.plannedTopics.length > 0 && (
                                  <div className="space-y-0.5 pt-0.5 border-t border-theme/50">
                                    {b.plannedTopics.map((tp, tIdx) => (
                                      <button
                                        key={tIdx}
                                        type="button"
                                        onClick={() => {
                                          const tpObj = topics.find((t) => t.subject_id === b.subjectId && t.title === tp);
                                          startStopwatch(b.subjectId, tpObj?.id || null);
                                          if (profile?.id) router.push(`/p/${profile.id}/ciclo`);
                                        }}
                                        title={`Iniciar estudo de: ${tp}`}
                                        className="block w-full text-left text-[10px] leading-tight text-muted-theme hover:text-teal-500 line-clamp-1 transition"
                                      >
                                        ▶ {tp}
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {!b.done && partialTopics[`block:${b.id}`] && (
                                  <div className="rounded-lg bg-amber-500/12 border border-amber-500/35 px-2 py-1 text-[10px] text-amber-800 dark:text-amber-200 leading-snug">
                                    <span className="font-extrabold">◐ Parcial</span>
                                    {partialTopics[`block:${b.id}`].stopPoint && (
                                      <span> · Parei em: {partialTopics[`block:${b.id}`].stopPoint}</span>
                                    )}
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => setStatusModalBlock(b)}
                                    title={
                                      b.done
                                        ? 'Concluído — clique para alterar'
                                        : partialTopics[`block:${b.id}`]
                                        ? `Parcial${partialTopics[`block:${b.id}`].stopPoint ? ` · Parei em: ${partialTopics[`block:${b.id}`].stopPoint}` : ''}`
                                        : 'Marcar estudo (completo ou parcial)'
                                    }
                                    className={`p-1 rounded-lg ${
                                      b.done
                                        ? 'bg-emerald-600 text-white'
                                        : partialTopics[`block:${b.id}`]
                                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/50'
                                        : 'card-surface hover:bg-emerald-600 hover:text-white'
                                    }`}
                                  >
                                    {!b.done && partialTopics[`block:${b.id}`] ? (
                                      <span className="text-xs font-black leading-none px-0.5">◐</span>
                                    ) : (
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const firstTitle = b.plannedTopics?.[0];
                                      const firstTp = firstTitle
                                        ? topics.find((t) => t.subject_id === b.subjectId && t.title === firstTitle)
                                        : undefined;
                                      startStopwatch(b.subjectId, firstTp?.id || null);
                                      if (profile?.id) router.push(`/p/${profile.id}/ciclo`);
                                    }}
                                    title="Iniciar cronômetro no Ciclo"
                                    className="p-1 rounded-lg card-surface hover:bg-teal-600 hover:text-white"
                                  >
                                    <Play className="w-3.5 h-3.5" />
                                  </button>
                                  {dayBlocks.length > 1 && (
                                    <div className="inline-flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        disabled={bIdx === 0}
                                        onClick={() => shiftDayBlock(iso, b.id, -1)}
                                        title="Subir na ordem do dia"
                                        className="p-0.5 rounded card-surface hover:bg-teal-600 hover:text-white disabled:opacity-30"
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={bIdx === dayBlocks.length - 1}
                                        onClick={() => shiftDayBlock(iso, b.id, 1)}
                                        title="Descer na ordem do dia"
                                        className="p-0.5 rounded card-surface hover:bg-teal-600 hover:text-white disabled:opacity-30"
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                  <div className="flex items-center gap-1 ml-auto">
                                    {!b.done && b.date > today && (
                                      <button
                                        type="button"
                                        onClick={() => moveBlockToDate(b, today, true)}
                                        title="Antecipar e trazer esta matéria para hoje"
                                        className="px-2 py-1 rounded-lg bg-teal-600/15 hover:bg-teal-600 text-teal-700 dark:text-teal-300 hover:text-white text-[10px] font-bold transition"
                                      >
                                        ← Hoje
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setMoveTargetBlock(b);
                                        setMoveToDate(b.date > today ? today : b.date);
                                        setMoveKeepTogether(b.date > today);
                                      }}
                                      title="Mover para qualquer data (anterior ou futura)"
                                      className="px-2 py-1 rounded-lg card-surface border border-theme hover:border-teal-500/50 text-[10px] font-semibold transition"
                                    >
                                      Mover
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Lembrete discreto e recolhível de Revisões do dia */}
                        {(() => {
                          const dayRevs = reviews.filter((r) => !r.completed && r.due_date === iso);
                          const revMin = activePlan.dailyReviewMinutes || 0;
                          const hasStudyDay = Number(activePlan.dailyHoursByDow[dow] || 0) > 0;
                          if (dayRevs.length === 0 && !(hasStudyDay && revMin > 0)) return null;
                          const isRevOpen = !!openReviewDays[iso];
                          return (
                            <div className="pt-1.5 border-t border-theme/70">
                              <button
                                type="button"
                                onClick={() =>
                                  setOpenReviewDays((prev) => ({ ...prev, [iso]: !isRevOpen }))
                                }
                                className="w-full text-left px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/15 text-[10px] font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-1"
                              >
                                <span className="truncate">
                                  Revisões{dayRevs.length > 0 ? ` · ${dayRevs.length}` : ''}
                                </span>
                                <span>{isRevOpen ? '▲' : '▼'}</span>
                              </button>
                              {isRevOpen && (
                                <div className="mt-1.5 space-y-1 text-[10px] px-1">
                                  {dayRevs.length > 0 ? (
                                    dayRevs.slice(0, 4).map((r) => {
                                      const tp = topics.find((t) => t.id === r.topic_id);
                                      return (
                                        <p key={r.id} className="text-muted-theme truncate">
                                          • {tp?.title || 'Tópico'} ({r.interval_days}d)
                                        </p>
                                      );
                                    })
                                  ) : (
                                    <p className="text-muted-theme">
                                      Lembrete diário de revisões e flashcards.
                                    </p>
                                  )}
                                  <Link
                                    href={`/p/${profile?.id}/revisoes`}
                                    className="inline-block font-bold text-teal-700 dark:text-teal-300 hover:underline pt-0.5"
                                  >
                                    Abrir Revisões →
                                  </Link>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Visão Mensal */
                <div className="card-surface rounded-2xl p-4">
                  <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-bold text-muted-theme mb-2">
                    {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d) => (
                      <div key={d}>{d}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-2">
                    {monthGridCells.map((iso, idx) => {
                      if (!iso) return <div key={idx} className="min-h-[72px]" />;
                      const dayBlocks = scheduledBlocks.filter((b) => b.date === iso);
                      const isToday = iso === today;
                      return (
                        <div
                          key={iso}
                          onClick={() => dayBlocks.length > 0 && setInspectDayIso(iso)}
                          onDragOver={(e) => {
                            if (draggedAgendaBlock) {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              if (dragOverDayIso !== iso) setDragOverDayIso(iso);
                            }
                          }}
                          onDragLeave={(e) => {
                            if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverDayIso === iso) {
                              setDragOverDayIso(null);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const dragId = draggedAgendaBlock?.id || e.dataTransfer.getData('text/plain');
                            if (dragId) {
                              const blk = scheduledBlocks.find((x) => x.id === dragId);
                              if (blk && blk.date !== iso) moveBlockToDate(blk, iso, true);
                            }
                            setDraggedAgendaBlock(null);
                            setDragOverDayIso(null);
                          }}
                          className={`rounded-xl p-2.5 min-h-[112px] subtle-surface border transition ${
                            dragOverDayIso === iso && draggedAgendaBlock && draggedAgendaBlock.date !== iso
                              ? 'border-teal-500 ring-2 ring-teal-500/60 bg-teal-500/[0.06]'
                              : isToday
                              ? 'border-teal-600 ring-1 ring-teal-500/30'
                              : 'border-theme/50'
                          } ${dayBlocks.length > 0 ? 'cursor-pointer hover:border-teal-500/60' : ''}`}
                        >
                          <p
                            className={`text-xs font-bold mb-1.5 ${
                              isToday ? 'text-teal-600' : 'text-muted-theme'
                            }`}
                          >
                            {Number(iso.slice(8, 10))}
                          </p>
                          <div className="space-y-1">
                            {dayBlocks.slice(0, 4).map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                draggable
                                onDragStart={(e) => {
                                  e.stopPropagation();
                                  e.dataTransfer.effectAllowed = 'move';
                                  try {
                                    e.dataTransfer.setData('text/plain', b.id);
                                  } catch {
                                    // ignore
                                  }
                                  setDraggedAgendaBlock({ id: b.id, date: iso });
                                }}
                                onDragEnd={() => {
                                  setDraggedAgendaBlock(null);
                                  setDragOverDayIso(null);
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setInspectDayIso(iso);
                                }}
                                title={`${b.name} — arraste para outro dia ou clique para ver detalhes`}
                                className="w-full text-left text-[11px] font-semibold truncate px-2 py-1 rounded-lg text-white hover:opacity-90 transition block cursor-grab active:cursor-grabbing"
                                style={{ backgroundColor: b.color, opacity: b.done ? 0.5 : 1 }}
                              >
                                {b.done ? '✓ ' : ''}{b.name}
                              </button>
                            ))}
                            {dayBlocks.length > 4 && (
                              <p className="text-[10px] font-bold text-teal-600">
                                +{dayBlocks.length - 4} mais (clique)
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ============================================================
          MODAL: ADICIONAR AULA NA GRADE SEMANAL
          ============================================================ */}
      {showAddClass && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="card-surface w-full max-w-md rounded-3xl p-6 space-y-4 animate-pop-in">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">Adicionar Aula na Grade</h2>
              <button
                type="button"
                onClick={() => setShowAddClass(false)}
                className="p-2 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddClass} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Dia da semana</label>
                <select
                  value={clsDow}
                  onChange={(e) => setClsDow(Number(e.target.value))}
                  className={inputClass}
                >
                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <option key={d} value={d}>
                      {DAY_FULL[d]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Início</label>
                  <input
                    type="time"
                    required
                    value={clsStart}
                    onChange={(e) => setClsStart(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Término</label>
                  <input
                    type="time"
                    required
                    value={clsEnd}
                    onChange={(e) => setClsEnd(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Matéria / Disciplina</label>
                <select
                  value={clsSubjectId}
                  onChange={(e) => {
                    setClsSubjectId(e.target.value);
                    if (e.target.value && store.subjectProfessors[e.target.value]) {
                      setClsProfessor(store.subjectProfessors[e.target.value]);
                    }
                  }}
                  className={inputClass}
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                  <option value="">Outra (digitar abaixo)</option>
                </select>
              </div>

              {!clsSubjectId && (
                <input
                  required
                  value={clsCustomName}
                  onChange={(e) => setClsCustomName(e.target.value)}
                  placeholder="Nome da matéria..."
                  className={inputClass}
                />
              )}

              <div>
                <label className="block text-xs font-semibold mb-1">Professor(a)</label>
                <input
                  value={clsProfessor}
                  onChange={(e) => setClsProfessor(e.target.value)}
                  placeholder="Ex: Prof. Carlos Silva"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Sala / Local (opcional)</label>
                <input
                  value={clsLocation}
                  onChange={(e) => setClsLocation(e.target.value)}
                  placeholder="Ex: Bloco B · Sala 204 ou Link"
                  className={inputClass}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddClass(false)}
                  className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                >
                  Salvar Aula
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================
          MODAL: ADICIONAR PROVA / TRABALHO / ENTREGA
          ============================================================ */}
      {showAddAssess && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="card-surface w-full max-w-md rounded-3xl p-6 space-y-4 animate-pop-in">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">Cadastrar Prova ou Trabalho</h2>
              <button
                type="button"
                onClick={() => setShowAddAssess(false)}
                className="p-2 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddAssessment} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Tipo</label>
                  <select
                    value={asKind}
                    onChange={(e) => setAsKind(e.target.value as AssessmentKind)}
                    className={inputClass}
                  >
                    <option value="Prova">Prova</option>
                    <option value="Trabalho">Trabalho</option>
                    <option value="Seminário">Seminário</option>
                    <option value="Dever">Dever / Atividade</option>
                    <option value="Entrega">Entrega</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Matéria</label>
                  <select
                    value={asSubjectId}
                    onChange={(e) => setAsSubjectId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">Geral</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Título *</label>
                <input
                  required
                  value={asTitle}
                  onChange={(e) => setAsTitle(e.target.value)}
                  placeholder="Ex: Prova P1 — Contratos, Trabalho de Cálculo..."
                  className={inputClass}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Data *</label>
                  <input
                    type="date"
                    required
                    value={asDate}
                    onChange={(e) => setAsDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Horário (opcional)</label>
                  <input
                    type="time"
                    value={asTime}
                    onChange={(e) => setAsTime(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Peso / Nota (opcional)</label>
                <input
                  value={asWeight}
                  onChange={(e) => setAsWeight(e.target.value)}
                  placeholder="Ex: Vale 30 pontos, Peso 2"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Observações (opcional)</label>
                <textarea
                  rows={2}
                  value={asNotes}
                  onChange={(e) => setAsNotes(e.target.value)}
                  placeholder="Capítulos que caem na prova, regras do trabalho..."
                  className={inputClass}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddAssess(false)}
                  className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================
          MODAL: MOVER BLOCO PARA OUTRA DATA
          ============================================================ */}
      {moveTargetBlock && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="card-surface w-full max-w-sm rounded-3xl p-6 space-y-4 animate-pop-in">
            <h2 className="font-bold text-base">Mover bloco de estudo</h2>
            <p className="text-xs text-muted-theme">
              Mover <strong>{moveTargetBlock.name}</strong> para qual data?
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMoveToDate(today);
                  setMoveKeepTogether(true);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  moveToDate === today
                    ? 'bg-teal-600 border-teal-600 text-white'
                    : 'subtle-surface border-theme hover:border-teal-500/50'
                }`}
              >
                Hoje ({formatDateBR(today).slice(0, 5)})
              </button>
              <button
                type="button"
                onClick={() => setMoveToDate(addDaysISO(today, 1))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                  moveToDate === addDaysISO(today, 1)
                    ? 'bg-teal-600 border-teal-600 text-white'
                    : 'subtle-surface border-theme hover:border-teal-500/50'
                }`}
              >
                Amanhã
              </button>
              <button
                type="button"
                onClick={() => setMoveToDate(addDaysISO(moveToDate || moveTargetBlock.date, -1))}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold subtle-surface border border-theme hover:border-teal-500/50"
              >
                -1 dia
              </button>
              <button
                type="button"
                onClick={() => setMoveToDate(addDaysISO(moveToDate || moveTargetBlock.date, 1))}
                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold subtle-surface border border-theme hover:border-teal-500/50"
              >
                +1 dia
              </button>
            </div>
            <input
              type="date"
              value={moveToDate}
              onChange={(e) => setMoveToDate(e.target.value)}
              className={inputClass}
            />
            <label className="flex items-start gap-2 text-[11px] text-muted-theme cursor-pointer">
              <input
                type="checkbox"
                checked={moveKeepTogether}
                onChange={(e) => setMoveKeepTogether(e.target.checked)}
                className="mt-0.5 rounded accent-teal-600"
              />
              <span>
                Manter junto no dia escolhido sem empurrar as outras matérias para amanhã
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMoveTargetBlock(null)}
                className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmMoveBlock}
                className="px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Ampliado: Detalhes das Matérias e Tópicos do Dia */}
      {inspectDayIso && activePlan && (() => {
        const blocksForDay = scheduledBlocks.filter((b) => b.date === inspectDayIso);
        const dow = parseISO(inspectDayIso).getDay();
        const dayRevs = reviews.filter((r) => !r.completed && r.due_date === inspectDayIso);

        return (
          <div
            onClick={() => setInspectDayIso(null)}
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="card-surface w-full max-w-2xl rounded-3xl p-6 space-y-5 shadow-2xl border border-theme max-h-[88vh] overflow-y-auto animate-pop-in"
            >
              <div className="flex items-start justify-between gap-3 border-b border-theme pb-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-teal-600">
                    {DAY_FULL[dow]}
                  </span>
                  <h2 className="text-xl font-extrabold">
                    Agenda de {formatDateBR(inspectDayIso)}
                  </h2>
                  <p className="text-xs text-muted-theme mt-0.5">
                    {blocksForDay.length}{' '}
                    {blocksForDay.length === 1 ? 'matéria prevista' : 'matérias previstas'} para este dia
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectDayIso(null)}
                  className="p-2 rounded-xl subtle-surface"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {blocksForDay.length === 0 ? (
                <p className="text-sm text-muted-theme text-center py-6">
                  Nenhuma matéria agendada para este dia.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {blocksForDay.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-2xl p-4 subtle-surface border-l-4 space-y-3"
                      style={{ borderLeftColor: b.color }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: b.color }}
                          />
                          <h3 className={`font-extrabold text-base ${b.done ? 'line-through opacity-60' : ''}`}>
                            {b.name}
                          </h3>
                          {b.loggedMinutes && (
                            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                              Estudado:{' '}
                              {b.loggedMinutes >= 60
                                ? `${Math.floor(b.loggedMinutes / 60)}h${b.loggedMinutes % 60 > 0 ? ` ${b.loggedMinutes % 60}m` : ''}`
                                : `${b.loggedMinutes} min`}
                            </span>
                          )}
                          {b.done && (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white">
                              Estudado
                            </span>
                          )}
                        </div>
                      </div>

                      {b.done && (b.loggedTopics?.length || b.loggedQuestions || b.loggedStopPoint || b.loggedMethod) ? (
                        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1.5 text-xs">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                            Registro do Ciclo de Estudos
                            {b.loggedMethod ? ` · ${b.loggedMethod}` : ''}
                            {b.loggedQuestions
                              ? ` · ${b.loggedQuestions.correct}/${b.loggedQuestions.total} acertos`
                              : ''}
                          </p>
                          {b.loggedTopics && b.loggedTopics.length > 0 && (
                            <div className="space-y-0.5">
                              {b.loggedTopics.map((tp, idx) => (
                                <p key={idx} className="font-medium">
                                  ✓ {tp}
                                </p>
                              ))}
                            </div>
                          )}
                          {b.loggedStopPoint && (
                            <p className="text-muted-theme">
                              <strong>Ponto de parada:</strong> {b.loggedStopPoint}
                            </p>
                          )}
                        </div>
                      ) : b.plannedTopics && b.plannedTopics.length > 0 ? (
                        <div className="rounded-xl card-surface border border-theme p-3 space-y-1.5">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                            Tópicos previstos para esta sessão
                          </p>
                          {b.plannedTopics.map((tp, idx) => (
                            <p key={idx} className="text-sm leading-snug font-medium">
                              {idx + 1}. {tp}
                            </p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-theme">
                          {b.done
                            ? 'Sessão já concluída!'
                            : 'Todos os tópicos principais desta matéria já foram concluídos ou não há tópicos cadastrados.'}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setStatusModalBlock(b)}
                          className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition ${
                            b.done
                              ? 'bg-emerald-600 text-white'
                              : 'card-surface border border-theme hover:bg-emerald-600 hover:text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {b.done ? 'Concluído (desmarcar)' : 'Marcar como estudado'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const firstTitle = b.plannedTopics?.[0]; const firstTp = firstTitle ? topics.find((t) => t.subject_id === b.subjectId && t.title === firstTitle) : undefined; startStopwatch(b.subjectId, firstTp?.id || null);
                            setInspectDayIso(null);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          Iniciar cronômetro
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectDayIso(null);
                            setMoveTargetBlock(b);
                            setMoveToDate(b.date);
                          }}
                          className="px-3.5 py-2 rounded-xl card-surface border border-theme hover:border-teal-500 text-xs font-bold"
                        >
                          Mover dia
                        </button>
                        {!b.done && !b.id.startsWith('extra-log-') && (
                          <button
                            type="button"
                            onClick={() => removeBlockFromDay(b)}
                            title="Remove esta matéria deste dia e reorganiza o conteúdo nos próximos dias"
                            className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-600 text-rose-600 dark:text-rose-300 hover:text-white border border-rose-500/25 text-xs font-bold transition"
                          >
                            Tirar deste dia
                          </button>
                        )}
                        <Link
                          href={`/p/${profile?.id}/estudos`}
                          className="px-3 py-2 rounded-xl text-xs font-bold text-teal-700 dark:text-teal-300 hover:underline ml-auto"
                        >
                          Ver no Edital →
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {dayRevs.length > 0 && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 space-y-1.5">
                  <p className="text-xs font-extrabold text-amber-800 dark:text-amber-300">
                    Revisões programadas para este dia ({dayRevs.length})
                  </p>
                  {dayRevs.map((r) => {
                    const tp = topics.find((t) => t.id === r.topic_id);
                    return (
                      <p key={r.id} className="text-xs text-muted-theme">
                        • {tp?.title || 'Tópico'} ({r.interval_days}d)
                      </p>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Modal: Escolher qual matéria adicionar em um dia */}
      {addSubjectDateIso && activePlan && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            className="card-surface w-full max-w-md rounded-3xl p-5 space-y-4 shadow-2xl animate-pop-in max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold">
                  Adicionar matéria em {formatDateBR(addSubjectDateIso).slice(0, 5)}
                </h3>
                <p className="text-xs text-muted-theme">
                  {activePlan?.useCustomTemplate
                    ? 'Escolha qual matéria (ou Redação, Simulado, Questões) colocar neste dia da semana — salva no seu Modelo Personalizado e replica para as próximas semanas.'
                    : 'Escolha qual matéria (ou Redação, Simulado, Questões) colocar neste dia.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddSubjectDateIso(null)}
                className="p-1.5 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!activePlan?.useCustomTemplate && (
              <button
                type="button"
                onClick={() => {
                  const targetIso = addSubjectDateIso;
                  setAddSubjectDateIso(null);
                  adjustDayExtraSlot(targetIso, 1);
                }}
                className="w-full px-4 py-3 rounded-2xl bg-teal-600/12 hover:bg-teal-600 text-teal-800 dark:text-teal-200 hover:text-white border border-teal-500/30 text-xs font-bold text-left transition flex items-center justify-between"
              >
                <span>⚡ Próxima matéria do ciclo automaticamente</span>
                <span className="text-[10px] opacity-80">Automático</span>
              </button>
            )}

            <div className="space-y-1.5 overflow-y-auto pr-1 flex-1">
              {agendaSubjects.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => addSpecificSubjectToDay(addSubjectDateIso, sub.id, sub.name)}
                  className="w-full px-3.5 py-2.5 rounded-xl subtle-surface hover:bg-teal-600/10 border border-theme hover:border-teal-500/40 text-xs font-semibold text-left flex items-center gap-2.5 transition"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: sub.color }}
                  />
                  <span className="truncate flex-1">
                    {getSpecialDisplayLabel(sub.id, sub.name)}
                  </span>
                  <span className="text-[10px] text-teal-600 dark:text-teal-400 font-bold shrink-0">
                    + Adicionar
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          WIZARD 4 ETAPAS: MONTAR NOVO CRONOGRAMA
          ============================================================ */}
      {showWizard && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 overflow-y-auto">
          <div className="card-surface w-full max-w-xl rounded-3xl p-6 space-y-5 my-8 animate-pop-in">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-teal-600">
                  {editingPlanId ? 'Editar Cronograma · ' : ''}Etapa {wizStep} de 4
                </span>
                <h2 className="font-bold text-lg">
                  {wizStep === 1 && 'Escolha as matérias do cronograma'}
                  {wizStep === 2 && 'Defina a ordem das matérias'}
                  {wizStep === 3 && 'Carga horária por dia da semana'}
                  {wizStep === 4 && 'Nome e previsão de término'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowWizard(false)}
                className="p-2 rounded-xl subtle-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {wizStep === 1 && (
              <div className="space-y-3">
                <label className="flex items-start gap-2.5 rounded-2xl bg-teal-600/10 border border-teal-500/30 p-3.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wizAccountForStudied}
                    onChange={(e) => setWizAccountForStudied(e.target.checked)}
                    className="mt-0.5 rounded accent-teal-600"
                  />
                  <div className="text-xs space-y-0.5">
                    <p className="font-bold text-teal-800 dark:text-teal-200">
                      Levar em conta matérias e tópicos já estudados
                    </p>
                    <p className="text-[11px] text-muted-theme">
                      Matérias 100% concluídas no Edital Verticalizado ficam de fora do cronograma e a previsão conta apenas o que falta estudar. Desmarque se quiser montar um ciclo de revisão geral do zero.
                    </p>
                  </div>
                </label>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                {subjects.map((s) => {
                  const checked = wizSubjectIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setWizSubjectIds((prev) =>
                          checked ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                        )
                      }
                      className={`w-full text-left px-4 py-3 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                        checked
                          ? 'border-teal-600 bg-teal-600/10'
                          : 'border-theme subtle-surface'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {s.name}
                      </span>
                      {checked && <Check className="w-4 h-4 text-teal-600" />}
                    </button>
                  );
                })}
                </div>
              </div>
            )}

            {wizStep === 2 && (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                <p className="text-xs text-muted-theme">
                  Arraste ou use as setas. Essa ordem também será aplicada ao seu Ciclo de Estudos.
                </p>
                {wizSubjectIds.map((id, idx) => {
                  const s = subjects.find((x) => x.id === id);
                  if (!s) return null;
                  return (
                    <div
                      key={id}
                      draggable
                      onDragStart={() => setWizDragId(id)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (!wizDragId || wizDragId === id) return;
                        setWizSubjectIds((prev) => {
                          const from = prev.indexOf(wizDragId);
                          const to = prev.indexOf(id);
                          const copy = [...prev];
                          const [item] = copy.splice(from, 1);
                          copy.splice(to, 0, item);
                          return copy;
                        });
                        setWizDragId(null);
                      }}
                      className="subtle-surface rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-semibold cursor-grab"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-4 h-4 text-muted-theme shrink-0" />
                        <span className="w-5 h-5 rounded-md bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="truncate">{s.name}</span>
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() =>
                            setWizSubjectIds((prev) => {
                              const copy = [...prev];
                              [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                              return copy;
                            })
                          }
                          className="p-1 rounded-lg card-surface disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === wizSubjectIds.length - 1}
                          onClick={() =>
                            setWizSubjectIds((prev) => {
                              const copy = [...prev];
                              [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                              return copy;
                            })
                          }
                          className="p-1 rounded-lg card-surface disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {wizStep === 3 && (
              <div className="space-y-3">
                <p className="text-xs text-muted-theme">
                  Defina quantas horas por dia você pretende estudar. Se perder um dia, a sequência continua de onde parou sem pular matérias.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[1, 2, 3, 4, 5, 6, 0].map((dow) => (
                    <div key={dow} className="subtle-surface rounded-xl p-2.5 space-y-1">
                      <label className="text-xs font-bold block">{DAY_LABELS[dow]}</label>
                      <input
                        type="number"
                        min={0}
                        max={16}
                        step={0.5}
                        value={wizDailyHours[dow] ?? 0}
                        onChange={(e) =>
                          setWizDailyHours((prev) => ({
                            ...prev,
                            [dow]: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                  ))}
                </div>
                <div className="subtle-surface rounded-2xl p-3.5 border border-theme space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold">Quantas matérias estudar por dia?</label>
                    <span className="text-[11px] text-teal-600 dark:text-teal-400 font-bold">
                      {wizSubjectsPerDay === 0
                        ? 'Automático (pela carga horária)'
                        : `${wizSubjectsPerDay} ${wizSubjectsPerDay === 1 ? 'matéria' : 'matérias'}/dia`}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setWizSubjectsPerDay(n)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                          wizSubjectsPerDay === n
                            ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                            : 'card-surface border-theme hover:border-teal-500/50'
                        }`}
                      >
                        {n === 0 ? 'Auto' : `${n}/dia`}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-theme">
                    Ao definir um número fixo (ex: 2/dia ou 3/dia), a agenda reorganiza todos os dias dividindo suas horas entre essa quantidade de matérias.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {wizFollowCycle ? (
                    <div className="flex items-center gap-2 rounded-xl bg-teal-600/10 border border-teal-500/30 px-3 py-2 text-xs text-teal-800 dark:text-teal-200 font-semibold">
                      <RefreshCw className="w-4 h-4 shrink-0" />
                      Usando a ordem e as horas exatas do seu Ciclo
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 subtle-surface rounded-xl px-3 py-2">
                      <label className="text-xs font-semibold">Duração do bloco:</label>
                      <select
                        value={wizBlockMin}
                        onChange={(e) => setWizBlockMin(Number(e.target.value))}
                        className="rounded-lg bg-[var(--bg-card)] border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs font-semibold"
                      >
                        <option value={45}>45 min</option>
                        <option value={60}>1 hora</option>
                        <option value={90}>1h 30m</option>
                        <option value={120}>2 horas</option>
                      </select>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 subtle-surface rounded-xl px-3 py-2">
                    <label className="text-xs font-semibold">Tempo de revisão/dia:</label>
                    <select
                      value={wizReviewMin}
                      onChange={(e) => setWizReviewMin(Number(e.target.value))}
                      className="rounded-lg bg-[var(--bg-card)] border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs font-semibold"
                    >
                      <option value={0}>Sem reserva (0 min)</option>
                      <option value={15}>15 min</option>
                      <option value={30}>30 min</option>
                      <option value={45}>45 min</option>
                      <option value={60}>1 hora</option>
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-muted-theme">
                  O tempo de revisão diário já é descontado automaticamente da sua carga horária ao calcular os blocos de matéria nova e a data prevista de término.
                </p>
              </div>
            )}

            {wizStep === 4 && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Nome do Cronograma</label>
                  <input
                    value={wizName}
                    onChange={(e) => setWizName(e.target.value)}
                    placeholder="Ex: Reta Final, Semestre 2026.1..."
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Data de início</label>
                  <input
                    type="date"
                    value={wizStartDate}
                    onChange={(e) => setWizStartDate(e.target.value)}
                    className={inputClass}
                  />
                </div>
                {(() => {
                  const mainPending = topics.filter(
                    (t) =>
                      wizSubjectIds.includes(t.subject_id) &&
                      (wizAccountForStudied ? !t.studied : true) &&
                      isMainTopicTitle(t.title)
                  ).length;
                  const sessionsEst = Math.ceil(mainPending / 2);
                  const dateEst = estimateFinishDate(
                    wizStartDate,
                    mainPending,
                    wizDailyHours,
                    wizReviewMin,
                    wizSubjectsPerDay,
                    wizBlockMin
                  );
                  return (
                    <div className="rounded-2xl bg-teal-600/10 border border-teal-500/30 p-4 text-xs space-y-1">
                      <p className="font-bold text-teal-700 dark:text-teal-300">
                        Previsão estimada de término: {formatDateBR(dateEst)}
                      </p>
                      <p className="text-muted-theme">
                        Baseado em <strong>{mainPending} tópicos principais</strong> pendentes (sem contar subtópicos) ≈{' '}
                        <strong>{sessionsEst} sessões</strong> (2 tópicos por sessão).
                      </p>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="flex justify-between pt-2 border-t border-theme">
              <button
                type="button"
                onClick={() =>
                  wizStep === 1 || (wizFollowCycle && wizStep === 3)
                    ? setShowWizard(false)
                    : setWizStep((wizStep - 1) as 1 | 2 | 3 | 4)
                }
                className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
              >
                {wizStep === 1 ? 'Cancelar' : 'Voltar'}
              </button>
              {wizStep < 4 ? (
                <button
                  type="button"
                  disabled={wizStep === 1 && wizSubjectIds.length === 0}
                  onClick={() => setWizStep((wizStep + 1) as 1 | 2 | 3 | 4)}
                  className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold disabled:opacity-40"
                >
                  Continuar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={finishWizard}
                  className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                >
                  {editingPlanId ? 'Salvar Alterações' : 'Criar Cronograma'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {showModelEditor && activePlan && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="glass-card border border-theme rounded-3xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-4 border-b border-theme flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-extrabold flex items-center gap-2">
                  <LayoutGrid className="w-5 h-5 text-violet-500" />
                  Alterar Modelo Semanal da Agenda
                </h2>
                <p className="text-xs text-muted-theme mt-0.5">
                  Arraste as matérias para os dias da semana fictícia abaixo (pode repetir a mesma matéria em vários dias para focar). Ao salvar, esse modelo será replicado automaticamente para toda a agenda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModelEditor(false)}
                className="p-2 rounded-xl subtle-surface text-muted-theme hover:text-[var(--text-main)]"
                title="Fechar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {/* Paleta de matérias arrastáveis */}
              <div className="rounded-2xl border border-theme subtle-surface p-3.5">
                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-theme">
                    Suas Matérias — arraste para os dias abaixo
                  </span>
                  <span className="text-[11px] text-muted-theme">
                    Dica: no celular você também pode usar &quot;+ Adicionar&quot; em cada dia
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {agendaSubjects.map((sub) => (
                    <div
                      key={sub.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = 'copy';
                        setDragModelItem({ source: 'palette', subjectId: sub.id });
                      }}
                      onDragEnd={() => {
                        setDragModelItem(null);
                        setDragOverDow(null);
                      }}
                      className="cursor-grab active:cursor-grabbing px-3 py-1.5 rounded-xl border border-theme bg-[var(--bg-card)] hover:border-violet-500/50 text-xs font-semibold inline-flex items-center gap-2 shadow-sm select-none transition"
                      title="Arraste para qualquer dia da semana abaixo"
                    >
                      <GripVertical className="w-3.5 h-3.5 text-muted-theme opacity-60" />
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: sub.color }}
                      />
                      <span className="truncate max-w-[200px]">
                        {getSpecialDisplayLabel(sub.id, sub.name)}
                      </span>
                    </div>
                  ))}
                  {agendaSubjects.length === 0 && (
                    <span className="text-xs text-muted-theme">
                      Nenhuma matéria cadastrada ainda neste perfil.
                    </span>
                  )}
                </div>
              </div>

              {/* Grade da semana fictícia (Seg a Dom) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
                {[1, 2, 3, 4, 5, 6, 0].map((dow) => {
                  const items = draftWeeklyModel[dow] || [];
                  const isOver = dragOverDow === dow;
                  return (
                    <div
                      key={dow}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverDow !== dow) setDragOverDow(dow);
                      }}
                      onDragLeave={() => {
                        if (dragOverDow === dow) setDragOverDow(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropOnDraftDay(dow);
                      }}
                      className={`rounded-2xl border p-2.5 flex flex-col min-h-[240px] transition ${
                        isOver
                          ? 'border-violet-500 bg-violet-500/10 ring-2 ring-violet-500/30'
                          : 'border-theme bg-[var(--bg-card)]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between pb-2 mb-2 border-b border-theme">
                        <span className="text-xs font-extrabold">{DAY_LABELS[dow]}</span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md subtle-surface text-muted-theme">
                          {items.length} {items.length === 1 ? 'mat.' : 'mats.'}
                        </span>
                      </div>

                      <div className="space-y-1.5 flex-1">
                        {items.length === 0 && (
                          <div className="h-full min-h-[90px] rounded-xl border border-dashed border-theme flex items-center justify-center text-center p-2 text-[11px] text-muted-theme">
                            Arraste matérias aqui (ou folga)
                          </div>
                        )}
                        {items.map((subId, idx) => {
                          const sub = findAgendaSubject(subId);
                          if (!sub) return null;
                          return (
                            <div
                              key={`${dow}-${subId}-${idx}`}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.effectAllowed = 'move';
                                setDragModelItem({
                                  source: 'day',
                                  fromDow: dow,
                                  fromIndex: idx,
                                  subjectId: subId,
                                });
                              }}
                              onDragEnd={() => {
                                setDragModelItem(null);
                                setDragOverDow(null);
                              }}
                              className="group cursor-grab active:cursor-grabbing rounded-xl border border-theme subtle-surface p-2 text-[11px] font-semibold flex flex-col gap-1.5"
                              style={{ borderLeftWidth: '3px', borderLeftColor: sub.color }}
                            >
                              <div className="flex items-start justify-between gap-1">
                                <span className="leading-snug break-words">{sub.name}</span>
                                <button
                                  type="button"
                                  onClick={() => removeSubjectFromDraftDay(dow, idx)}
                                  className="text-muted-theme hover:text-rose-500 shrink-0 p-0.5"
                                  title="Remover deste dia"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                              {items.length > 1 && (
                                <div className="flex items-center justify-end gap-1 opacity-75">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveSubjectInDraftDay(dow, idx, -1)}
                                    className="p-0.5 rounded hover:bg-black/10 disabled:opacity-30"
                                    title="Subir"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === items.length - 1}
                                    onClick={() => moveSubjectInDraftDay(dow, idx, 1)}
                                    className="p-0.5 rounded hover:bg-black/10 disabled:opacity-30"
                                    title="Descer"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="pt-2 mt-2 border-t border-theme">
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              addSubjectToDraftDay(dow, e.target.value);
                            }
                          }}
                          className="w-full text-[11px] rounded-lg border border-theme subtle-surface px-2 py-1.5 text-muted-theme focus:outline-none focus:border-violet-500"
                        >
                          <option value="">+ Adicionar matéria...</option>
                          {agendaSubjects.map((sub) => (
                            <option key={sub.id} value={sub.id}>
                              {getSpecialDisplayLabel(sub.id, sub.name)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-5 py-4 border-t border-theme flex items-center justify-between gap-3 flex-wrap bg-[var(--bg-card)]/60">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    setDraftWeeklyModel({ 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] })
                  }
                  className="px-3 py-2 rounded-xl border border-theme subtle-surface text-xs font-bold text-muted-theme hover:text-[var(--text-main)]"
                >
                  Limpar semana
                </button>
                {activePlan.useCustomTemplate && (
                  <button
                    type="button"
                    onClick={restoreNormalAgendaModel}
                    className="px-3 py-2 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Voltar para agenda normal
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowModelEditor(false)}
                  className="px-4 py-2 rounded-xl border border-theme subtle-surface text-xs font-bold text-muted-theme hover:text-[var(--text-main)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={saveCustomWeeklyModel}
                  className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                >
                  <Check className="w-4 h-4" />
                  Salvar e replicar na agenda
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <TopicStudyStatusModal
        open={Boolean(statusModalBlock)}
        title={statusModalBlock?.name || ''}
        subtitle={statusModalBlock?.plannedTopics?.length ? statusModalBlock.plannedTopics.join(' · ') : undefined}
        isComplete={Boolean(statusModalBlock?.done)}
        isPartial={Boolean(statusModalBlock && !statusModalBlock.done && partialTopics[`block:${statusModalBlock.id}`])}
        initialStopPoint={statusModalBlock ? partialTopics[`block:${statusModalBlock.id}`]?.stopPoint || '' : ''}
        onClose={() => setStatusModalBlock(null)}
        onSelectComplete={() => {
          if (!statusModalBlock) return;
          clearTopicPartial(`block:${statusModalBlock.id}`);
          if (!statusModalBlock.done) {
            toggleBlockDone(statusModalBlock.id, false);
          }
        }}
        onSelectPartial={(sp) => {
          if (!statusModalBlock) return;
          if (statusModalBlock.done) {
            toggleBlockDone(statusModalBlock.id, true);
          }
          setTopicPartial(`block:${statusModalBlock.id}`, sp || 'Em andamento');
        }}
        onSelectUnmark={() => {
          if (!statusModalBlock) return;
          clearTopicPartial(`block:${statusModalBlock.id}`);
          if (statusModalBlock.done) {
            toggleBlockDone(statusModalBlock.id, true);
          }
        }}
      />
    </div>
  );
}
