'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useProfile } from '@/components/ProfileProvider';
import { useGlobal } from '@/components/GlobalProvider';
import { calcAccuracy, todayISO } from '@/lib/utils';
import { ListChecks, X, Loader2, ArrowUpRight } from 'lucide-react';

export default function MapaAcertosPage() {
  const { profile, subjects, topics, studyLogs, addStudyLog } = useProfile();
  const { notify } = useGlobal();
  const target = profile?.target_accuracy || 80;

  const [subjectFilter, setSubjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'with_q' | 'below' | 'above'>('all');
  const [searchTopic, setSearchTopic] = useState('');

  // Modal de registro rápido de questões feitas
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualSubjectId, setManualSubjectId] = useState('');
  const [manualTopicId, setManualTopicId] = useState('');
  const [manualTotal, setManualTotal] = useState('10');
  const [manualCorrect, setManualCorrect] = useState('8');
  const [manualMinutes, setManualMinutes] = useState('20');
  const [manualDate, setManualDate] = useState(todayISO());
  const [manualNote, setManualNote] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  const visibleSubjects = subjectFilter
    ? subjects.filter((s) => s.id === subjectFilter)
    : subjects;

  const q = searchTopic.trim().toLowerCase();

  function openManualModal(defaultSubjectId?: string, defaultTopicId?: string) {
    const subId = defaultSubjectId || subjectFilter || subjects[0]?.id || '';
    setManualSubjectId(subId);
    setManualTopicId(defaultTopicId || '');
    setManualTotal('10');
    setManualCorrect('8');
    setManualMinutes('20');
    setManualDate(todayISO());
    setManualNote('');
    setShowManualModal(true);
  }

  async function handleSaveManualQuestions(e: React.FormEvent) {
    e.preventDefault();
    if (!manualSubjectId) {
      notify('Escolha a matéria.', 'error');
      return;
    }
    const total = Math.max(1, parseInt(manualTotal, 10) || 0);
    const correct = Math.min(total, Math.max(0, parseInt(manualCorrect, 10) || 0));
    const minutes = Math.max(0, parseInt(manualMinutes, 10) || 0);
    setSavingManual(true);
    try {
      await addStudyLog({
        subject_id: manualSubjectId,
        topic_id: manualTopicId || null,
        duration_seconds: minutes * 60,
        study_date: manualDate || todayISO(),
        period: 'Manual',
        method: 'Questões de Fora',
        stop_point: '',
        questions_total: total,
        questions_correct: correct,
        notes: manualNote.trim() || 'Questões registradas manualmente (Mapa de Acertos)',
      });
      setShowManualModal(false);
      notify(`${total} questões (${correct} acertos) registradas nas estatísticas!`, 'success');
    } finally {
      setSavingManual(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mapa de Acertos</h1>
          <p className="text-sm text-muted-theme">
            Visão térmica de desempenho por matéria e tópico (Meta: {target}%). Clique em um tópico para abrir as questões.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openManualModal()}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white px-4 py-2.5 text-xs font-bold shadow-sm transition shrink-0"
        >
          <ListChecks className="w-4 h-4" />
          Registrar Questões
        </button>
      </div>

      {/* Filtros do Mapa de Acertos */}
      <div className="card-surface rounded-2xl p-3 flex flex-col sm:flex-row gap-2.5">
        <input
          value={searchTopic}
          onChange={(e) => setSearchTopic(e.target.value)}
          placeholder="Buscar tópico ou matéria..."
          className="flex-1 rounded-xl subtle-surface border border-theme px-3.5 py-2 text-xs"
        />
        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold sm:w-56"
        >
          <option value="">Todas as matérias</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold sm:w-48"
        >
          <option value="all">Todos os tópicos</option>
          <option value="with_q">Só com questões</option>
          <option value="below">Abaixo da meta (&lt; {target}%)</option>
          <option value="above">Na meta (&ge; {target}%)</option>
        </select>
      </div>

      <div className="space-y-4">
        {visibleSubjects.map((sub) => {
          const sLogs = studyLogs.filter((l) => l.subject_id === sub.id);
          const sQ = sLogs.reduce((a, b) => a + b.questions_total, 0);
          const sC = sLogs.reduce((a, b) => a + b.questions_correct, 0);
          const sAcc = calcAccuracy(sC, sQ);
          const subTopics = topics
            .filter((t) => t.subject_id === sub.id)
            .filter((t) => {
              if (q && !t.title.toLowerCase().includes(q) && !sub.name.toLowerCase().includes(q)) {
                return false;
              }
              if (statusFilter === 'all') return true;
              const tLogs = studyLogs.filter((l) => l.topic_id === t.id);
              const tQ = tLogs.reduce((a, b) => a + b.questions_total, 0);
              const tC = tLogs.reduce((a, b) => a + b.questions_correct, 0);
              const tAcc = calcAccuracy(tC, tQ);
              if (statusFilter === 'with_q') return tQ > 0;
              if (statusFilter === 'below') return tQ > 0 && tAcc < target;
              return tQ > 0 && tAcc >= target;
            });

          if ((q || statusFilter !== 'all') && subTopics.length === 0) return null;

          return (
            <div key={sub.id} className="card-surface rounded-2xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Link
                  href={`/p/${profile?.id}/questoes?subject=${sub.id}`}
                  className="font-bold text-sm hover:text-teal-500 hover:underline transition inline-flex items-center gap-1"
                  title="Abrir questões desta matéria"
                >
                  {sub.name}
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-60" />
                </Link>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openManualModal(sub.id)}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-full subtle-surface border border-theme hover:border-teal-500/50 hover:text-teal-500 transition"
                    title="Registrar questões feitas nesta matéria"
                  >
                    + Questões
                  </button>
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                      sQ === 0
                        ? 'subtle-surface text-muted-theme'
                        : sAcc >= target
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : sAcc >= 60
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-red-500/15 text-red-500 dark:text-red-400'
                    }`}
                  >
                    {sQ > 0 ? `${sAcc}% (${sC}/${sQ})` : 'Sem questões'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {subTopics.map((t) => {
                  const tLogs = studyLogs.filter((l) => l.topic_id === t.id);
                  const tQ = tLogs.reduce((a, b) => a + b.questions_total, 0);
                  const tC = tLogs.reduce((a, b) => a + b.questions_correct, 0);
                  const tAcc = calcAccuracy(tC, tQ);

                  let tone = 'subtle-surface text-muted-theme border border-transparent hover:border-theme';
                  if (tQ > 0) {
                    if (tAcc >= target) tone = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20';
                    else if (tAcc >= 60) tone = 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/20';
                    else tone = 'bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30 hover:bg-red-500/20';
                  }

                  return (
                    <Link
                      key={t.id}
                      href={`/p/${profile?.id}/questoes?subject=${sub.id}&topic=${t.id}`}
                      className={`group rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2 transition ${tone}`}
                      title={`Abrir questões de ${t.title}`}
                    >
                      <span className="truncate group-hover:underline flex items-center gap-1 min-w-0">
                        <span className="truncate">{t.title}</span>
                        <ArrowUpRight className="w-3 h-3 shrink-0 opacity-0 group-hover:opacity-80 transition-opacity" />
                      </span>
                      <span className="font-bold shrink-0">
                        {tQ > 0 ? `${tAcc}% (${tC}/${tQ})` : '—'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal: Registrar Questões Feitas */}
      {showManualModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowManualModal(false)}
        >
          <form
            onSubmit={handleSaveManualQuestions}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md card-surface rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 animate-fade-in-up"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-base flex items-center gap-2">
                  <ListChecks className="w-5 h-5 text-teal-600" />
                  Registrar Questões Feitas
                </h2>
                <p className="text-xs text-muted-theme mt-0.5">
                  Fez questões em PDF, QConcursos ou TEC? Registre aqui para atualizar seu Mapa de Acertos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="p-2 rounded-xl subtle-surface hover:opacity-80"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">
                  Matéria *
                </label>
                <select
                  value={manualSubjectId}
                  onChange={(e) => {
                    setManualSubjectId(e.target.value);
                    setManualTopicId('');
                  }}
                  required
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-semibold"
                >
                  <option value="">Selecione...</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-muted-theme mb-1">
                  Tópico (opcional)
                </label>
                <select
                  value={manualTopicId}
                  onChange={(e) => setManualTopicId(e.target.value)}
                  className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                >
                  <option value="">Geral da matéria</option>
                  {topics
                    .filter((t) => t.subject_id === manualSubjectId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-muted-theme mb-1">
                    Feitas *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    required
                    value={manualTotal}
                    onChange={(e) => {
                      const v = e.target.value;
                      setManualTotal(v);
                      const nTot = parseInt(v, 10) || 0;
                      const nCor = parseInt(manualCorrect, 10) || 0;
                      if (nCor > nTot) setManualCorrect(String(Math.max(0, nTot)));
                    }}
                    className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-muted-theme mb-1">
                    Acertos *
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(1, parseInt(manualTotal, 10) || 1)}
                    required
                    value={manualCorrect}
                    onChange={(e) => setManualCorrect(e.target.value)}
                    className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-muted-theme mb-1">
                    Tempo (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={600}
                    value={manualMinutes}
                    onChange={(e) => setManualMinutes(e.target.value)}
                    className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-muted-theme mb-1">
                    Data
                  </label>
                  <input
                    type="date"
                    value={manualDate}
                    onChange={(e) => setManualDate(e.target.value)}
                    className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-muted-theme mb-1">
                    Observação (opcional)
                  </label>
                  <input
                    type="text"
                    value={manualNote}
                    onChange={(e) => setManualNote(e.target.value)}
                    placeholder="Ex: TEC / PDF Aula 03"
                    className="w-full rounded-xl subtle-surface border border-theme px-3 py-2 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="px-4 py-2 rounded-xl subtle-surface text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingManual}
                className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-60"
              >
                {savingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Salvar Registro
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
