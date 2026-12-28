'use client';

import { useCallback, useEffect, useState } from 'react';
import { useProfile } from '@/components/ProfileProvider';
import { createClient } from '@/lib/supabase/client';
import type { ThemeId } from '@/lib/types';
import { STUDY_MODES, STUDY_MODE_LIST, encodeStudyModeSlug, getStudyModeId, type StudyMode } from '@/lib/studyModes';
import { clearBoardProfile, getSavedBoardProfile, saveBoardProfile } from '@/lib/boardStyleCache';
import {
  BACKUP_RETENTION_DAYS,
  buildBackupPayload,
  createRestorePoint,
  deleteRestorePoint,
  listRestorePoints,
  loadRestorePointPayload,
  restoreBackupPayload,
  type BackupPayload,
  type RestorePointMeta,
} from '@/lib/backupManager';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Download,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

const THEMES: { id: ThemeId; name: string; desc: string }[] = [
  { id: 'clean', name: 'Claro Clean', desc: 'Visual moderno e leve para estudo diurno' },
  { id: 'sepia', name: 'Sépia Papel', desc: 'Confortável para leituras longas' },
  { id: 'obsidian', name: 'Escuro Obsidian', desc: 'Ideal para estudar à noite' },
  { id: 'navy', name: 'Azul Noturno', desc: 'Foco profundo com contraste suave' },
];

function formatDateTimeBR(ms: number): string {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString('pt-BR');
  }
}

function formatRelativeBR(ms: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 1) return 'agora mesmo';
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  const diffD = Math.floor(diffH / 24);
  if (diffD === 1) return 'ontem';
  return `há ${diffD} dias`;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export default function ConfigPage() {
  const {
    profile,
    subjects,
    topics,
    highlights,
    studyLogs,
    reviews,
    errors,
    flashcards,
    simulados,
    reports,
    theme,
    setTheme,
    updateProfile,
    refreshAll,
    userEmail,
    userDisplayName,
    updateUserDisplayName,
    userId,
  } = useProfile();

  const [studyMode, setStudyMode] = useState<StudyMode>(() => getStudyModeId(profile));
  const modeCfg = STUDY_MODES[studyMode];
  const [name, setName] = useState(profile?.name || '');
  const [roleTitle, setRoleTitle] = useState(profile?.role_title || '');
  const [dailyGoal, setDailyGoal] = useState(String(profile?.daily_hours_goal || 4));
  const [targetAcc, setTargetAcc] = useState(String(profile?.target_accuracy || 80));
  const [examDate, setExamDate] = useState(profile?.exam_date || '');
  const [salaryBase, setSalaryBase] = useState(profile?.salary_base || '');
  const [vale, setVale] = useState(profile?.vale_alimentacao || '');
  const [workload, setWorkload] = useState(profile?.workload || '');
  const [statusText, setStatusText] = useState(profile?.status_text || '');
  const [extras, setExtras] = useState(profile?.extras || '');
  const [savedMsg, setSavedMsg] = useState(false);

  const [importing, setImporting] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  // Pontos de Restauração (últimos 7 dias)
  const [restorePoints, setRestorePoints] = useState<RestorePointMeta[]>([]);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [creatingPoint, setCreatingPoint] = useState(false);
  const [restoringPointId, setRestoringPointId] = useState<string | null>(null);
  const [confirmRestoreTarget, setConfirmRestoreTarget] = useState<RestorePointMeta | null>(null);
  const [pointStatusMsg, setPointStatusMsg] = useState<string | null>(null);

  // Banca Examinadora & Estilo de Cobrança (usado para gerar questões e simulados)
  const BOARD_PRESETS = ['FCC', 'FGV', 'Cebraspe (Cespe)', 'Cesgranrio', 'Vunesp'] as const;
  const [boardName, setBoardName] = useState('FCC');
  const [boardStyleText, setBoardStyleText] = useState('');
  const [boardUpdatedAt, setBoardUpdatedAt] = useState<number | null>(null);
  const [researchingBoard, setResearchingBoard] = useState(false);
  const [boardMsg, setBoardMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!profile?.id) return;
    const saved = getSavedBoardProfile(profile.id);
    if (saved) {
      setBoardName(saved.board || 'FCC');
      setBoardStyleText(saved.styleText || '');
      setBoardUpdatedAt(saved.updatedAt || null);
      return;
    }
    const txt = `${profile.name || ''} ${profile.extras || ''} ${profile.status_text || ''}`;
    if (/fgv/i.test(txt)) setBoardName('FGV');
    else if (/cebraspe|cespe/i.test(txt)) setBoardName('Cebraspe (Cespe)');
    else if (/cesgranrio|caixa|banco do brasil/i.test(txt)) setBoardName('Cesgranrio');
    else if (/vunesp/i.test(txt)) setBoardName('Vunesp');
    else setBoardName('FCC');
  }, [profile?.id, profile?.name, profile?.extras, profile?.status_text]);

  async function handleResearchBoardStyle() {
    const cleanBoard = boardName.trim();
    if (!cleanBoard) {
      setBoardMsg({ ok: false, text: 'Informe o nome da banca antes de pesquisar.' });
      return;
    }
    setResearchingBoard(true);
    setBoardMsg(null);
    try {
      const res = await fetch('/api/gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'research_board_profile',
          board: cleanBoard,
          profileName: profile?.name || '',
          roleTitle: profile?.role_title || '',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.styleText) {
        throw new Error(json.error || 'Não foi possível pesquisar o estilo dessa banca agora.');
      }
      setBoardStyleText(String(json.data.styleText));
      setBoardMsg({
        ok: true,
        text: 'Estilo pesquisado pelo DeepSeek! Você pode revisar/editar o texto abaixo e clicar em "Salvar estilo da banca".',
      });
    } catch (err) {
      setBoardMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao pesquisar estilo da banca.',
      });
    } finally {
      setResearchingBoard(false);
    }
  }

  function handleSaveBoardStyle(e: React.FormEvent) {
    e.preventDefault();
    if (!profile?.id) return;
    const cleanBoard = boardName.trim() || 'FCC';
    const cleanText = boardStyleText.trim();
    if (!cleanText) {
      setBoardMsg({
        ok: false,
        text: 'Pesquise com o DeepSeek ou cole um texto explicando o estilo da banca antes de salvar.',
      });
      return;
    }
    const saved = saveBoardProfile(profile.id, cleanBoard, cleanText);
    setBoardUpdatedAt(saved.updatedAt);
    setBoardMsg({
      ok: true,
      text: `Estilo da banca "${cleanBoard}" salvo! Todas as próximas gerações de Questões e Simulados usarão esse texto automaticamente.`,
    });
  }

  function handleClearBoardStyle() {
    if (!profile?.id) return;
    clearBoardProfile(profile.id);
    setBoardStyleText('');
    setBoardUpdatedAt(null);
    setBoardMsg({ ok: true, text: 'Estilo personalizado limpo.' });
  }

  // Definir senha de acesso para entrar sem Google (ex: iPad antigo)
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [savingDisplayName, setSavingDisplayName] = useState(false);
  useEffect(() => {
    if (userDisplayName) setDisplayNameInput(userDisplayName);
  }, [userDisplayName]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function handleSavePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordMsg(null);
    if (newPassword.length < 6) {
      setPasswordMsg({ ok: false, text: 'A senha deve ter pelo menos 6 caracteres.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ ok: false, text: 'As duas senhas não conferem.' });
      return;
    }
    setSavingPassword(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMsg({
        ok: true,
        text: `Senha salva! Agora você pode entrar com "${userEmail}" e essa senha em qualquer dispositivo (como no iPad Air) sem precisar do botão do Google.`,
      });
    } catch (err) {
      setPasswordMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro ao definir senha.',
      });
    } finally {
      setSavingPassword(false);
    }
  }

  const fetchPoints = useCallback(async () => {
    if (!userId || !profile?.id) return;
    setLoadingPoints(true);
    try {
      const pts = await listRestorePoints(userId, profile.id);
      setRestorePoints(pts);
    } catch {
      // ignore
    } finally {
      setLoadingPoints(false);
    }
  }, [userId, profile?.id]);

  useEffect(() => {
    void fetchPoints();
  }, [fetchPoints]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await updateProfile({
      slug: encodeStudyModeSlug(studyMode),
      name: name.trim() || profile?.name,
      role_title: roleTitle.trim(),
      daily_hours_goal: Number(dailyGoal) || 4,
      target_accuracy: Number(targetAcc) || 80,
      exam_date: examDate || null,
      salary_base: salaryBase,
      vale_alimentacao: vale,
      workload,
      status_text: statusText,
      extras,
    });
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 3000);
  }

  async function handleCreateRestorePointNow() {
    if (!profile || !userId || creatingPoint) return;
    setCreatingPoint(true);
    setPointStatusMsg(null);
    try {
      const res = await createRestorePoint({
        userId,
        profile,
        subjects,
        topics,
        highlights,
        studyLogs,
        reviews,
        errors,
        flashcards,
        simulados,
        reports,
        reason: 'manual',
        label: 'Ponto manual',
      });
      await fetchPoints();
      setPointStatusMsg(
        res.cloudSaved
          ? 'Ponto de restauração salvo na nuvem e no navegador!'
          : 'Ponto de restauração salvo localmente no navegador!'
      );
    } catch (err) {
      setPointStatusMsg(err instanceof Error ? err.message : 'Erro ao criar ponto de restauração.');
    } finally {
      setCreatingPoint(false);
    }
  }

  async function handleConfirmRestore() {
    if (!confirmRestoreTarget || !profile || !userId) return;
    const target = confirmRestoreTarget;
    setRestoringPointId(target.id);
    setPointStatusMsg(null);
    try {
      const payload = await loadRestorePointPayload(target);
      if (!payload) {
        throw new Error('Não foi possível baixar os dados deste ponto de restauração.');
      }
      const { restoredCounts } = await restoreBackupPayload({
        payload,
        userId,
        currentProfile: profile,
        currentData: {
          subjects,
          topics,
          highlights,
          studyLogs,
          reviews,
          errors,
          flashcards,
          simulados,
          reports,
        },
        createSafetyPoint: true,
      });
      await refreshAll();
      await fetchPoints();
      setConfirmRestoreTarget(null);
      setPointStatusMsg(
        `Restaurado com sucesso (${restoredCounts.subjects} matérias, ${restoredCounts.topics} tópicos, ${restoredCounts.highlights} grifos, ${restoredCounts.studyLogs} sessões). Um ponto de segurança dos dados anteriores também foi salvo!`
      );
    } catch (err) {
      setPointStatusMsg(err instanceof Error ? err.message : 'Erro ao restaurar ponto.');
    } finally {
      setRestoringPointId(null);
    }
  }

  async function handleDownloadPoint(point: RestorePointMeta) {
    if (!profile) return;
    try {
      const payload = await loadRestorePointPayload(point);
      if (!payload) {
        setPointStatusMsg('Não foi possível baixar este ponto.');
        return;
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (profile.name || 'estudos').replace(/[^a-zA-Z0-9_-]/g, '_');
      const stamp = new Date(point.timestampMs).toISOString().replace(/[:.]/g, '-').slice(0, 16);
      a.download = `StudyFlow_Ponto_${safeName}_${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setPointStatusMsg('Erro ao baixar o arquivo JSON deste ponto.');
    }
  }

  async function handleDeletePoint(point: RestorePointMeta) {
    await deleteRestorePoint(point);
    setRestorePoints((prev) => prev.filter((p) => p.id !== point.id));
  }

  function handleExportBackup() {
    if (!profile) return;
    const payload = buildBackupPayload({
      profile,
      subjects,
      topics,
      highlights,
      studyLogs,
      reviews,
      errors,
      flashcards,
      simulados,
      reports,
      reason: 'manual',
      label: 'Exportação manual',
    });

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName = (profile.name || 'concurso').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.download = `StudyFlow_Backup_${safeName}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg('Backup completo exportado com sucesso!');
  }

  async function handleImportBackup(file: File) {
    if (!profile || !userId) return;
    setImporting(true);
    setBackupMsg(null);
    try {
      const text = await file.text();
      const data = JSON.parse(text) as BackupPayload;
      const { restoredCounts } = await restoreBackupPayload({
        payload: data,
        userId,
        currentProfile: profile,
        currentData: {
          subjects,
          topics,
          highlights,
          studyLogs,
          reviews,
          errors,
          flashcards,
          simulados,
          reports,
        },
        createSafetyPoint: true,
      });
      await refreshAll();
      await fetchPoints();
      setBackupMsg(
        `Backup restaurado com sucesso (${restoredCounts.subjects} matérias, ${restoredCounts.topics} tópicos, ${restoredCounts.highlights} grifos, ${restoredCounts.studyLogs} sessões)! Um ponto de segurança anterior foi salvo automaticamente.`
      );
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Erro ao importar arquivo JSON.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
          Configurações & Backup
        </h1>
        <p className="text-sm text-muted-theme mt-1">
          Escolha o modo de estudo, edite metas e datas, gerencie pontos de restauração automáticos ou ajuste o tema.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-6 space-y-5">
      {/* Banca Examinadora & Estilo de Cobrança */}
      <form onSubmit={handleSaveBoardStyle} className="card-surface rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-base">Banca Examinadora &amp; Estilo de Cobrança</h2>
                {boardUpdatedAt && boardStyleText.trim() && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Ativo · {boardName} ({formatRelativeBR(boardUpdatedAt)})
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-theme mt-1">
                Defina a banca do seu concurso uma única vez. Você pode pedir para o DeepSeek pesquisar e montar um guia editável, ou colar diretamente seu próprio texto — ele será usado automaticamente em todas as gerações de Questões e Simulados.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {BOARD_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setBoardName(preset)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  boardName.trim().toLowerCase() === preset.toLowerCase()
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'subtle-surface border-theme hover:border-teal-500/50'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={boardName}
              onChange={(e) => setBoardName(e.target.value)}
              placeholder="Nome da banca (ex: FCC, FGV, Cebraspe, Vunesp...)"
              className="flex-1 rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-xs font-semibold"
            />
            <button
              type="button"
              onClick={() => void handleResearchBoardStyle()}
              disabled={researchingBoard || !boardName.trim()}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm shrink-0"
            >
              {researchingBoard ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {researchingBoard ? 'Pesquisando com DeepSeek...' : 'Pesquisar estilo com DeepSeek'}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-muted-theme">
              Como a banca cobra (editável — edite o texto gerado ou cole o seu próprio)
            </label>
            <span className="text-[11px] text-muted-theme">
              {boardStyleText.length} caracteres
            </span>
          </div>
          <textarea
            rows={9}
            value={boardStyleText}
            onChange={(e) => setBoardStyleText(e.target.value)}
            placeholder="Clique em 'Pesquisar estilo com DeepSeek' acima para gerar automaticamente, ou cole aqui um texto explicando como sua banca cobra (ex: literalidade da lei seca, súmulas do TST, pegadinhas típicas, tamanho dos enunciados...)."
            className="w-full rounded-2xl subtle-surface border border-theme px-4 py-3 text-xs leading-relaxed resize-y"
          />
        </div>

        {boardMsg && (
          <div
            className={`rounded-2xl px-4 py-2.5 text-xs font-semibold border ${
              boardMsg.ok
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
            }`}
          >
            {boardMsg.text}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          {boardStyleText.trim() ? (
            <button
              type="button"
              onClick={handleClearBoardStyle}
              className="px-3.5 py-2 rounded-xl subtle-surface border border-theme hover:text-rose-500 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar estilo
            </button>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={!boardStyleText.trim()}
            className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Check className="w-3.5 h-3.5" />
            Salvar estilo da banca
          </button>
        </div>
      </form>


      {/* Edição Completa das Informações do Edital */}
      <form onSubmit={handleSave} className="card-surface rounded-3xl p-6 space-y-4">
        <h2 className="font-bold text-base">Modo de Estudo & Metas</h2>

        <div>
          <label className="block text-xs font-semibold text-muted-theme mb-1.5">
            Para que você está usando este plano?
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {STUDY_MODE_LIST.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setStudyMode(m.id)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border text-left flex items-center gap-1.5 ${
                  studyMode === m.id
                    ? 'bg-teal-600 text-white border-teal-600'
                    : 'subtle-surface border-theme hover:opacity-85'
                }`}
              >
                <span>{m.icon}</span>
                <span className="truncate">{m.shortLabel}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted-theme mb-1">
              {modeCfg.nameLabel.replace(' *', '')}
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-theme mb-1">{modeCfg.roleLabel}</label>
            <input
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-semibold text-muted-theme mb-1">
              {modeCfg.examDateLabel}
            </label>
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-theme mb-1">
              Meta Diária (horas)
            </label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="16"
              value={dailyGoal}
              onChange={(e) => setDailyGoal(e.target.value)}
              className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted-theme mb-1">
              Meta de Acertos (%)
            </label>
            <input
              type="number"
              min="40"
              max="100"
              value={targetAcc}
              onChange={(e) => setTargetAcc(e.target.value)}
              className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
            />
          </div>
        </div>

        {modeCfg.hasSalaryRaioX && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-muted-theme mb-1">
                  Salário Base
                </label>
                <input
                  value={salaryBase}
                  onChange={(e) => setSalaryBase(e.target.value)}
                  className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-theme mb-1">
                  Vale-Alimentação
                </label>
                <input
                  value={vale}
                  onChange={(e) => setVale(e.target.value)}
                  className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-theme mb-1">Jornada</label>
                <input
                  value={workload}
                  onChange={(e) => setWorkload(e.target.value)}
                  placeholder="Ex: 40h/sem"
                  className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-muted-theme mb-1">
                  Status do Concurso
                </label>
                <input
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder="Ex: Edital publicado / Autorizado"
                  className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-muted-theme mb-1">
                  Benefícios / Extras
                </label>
                <input
                  value={extras}
                  onChange={(e) => setExtras(e.target.value)}
                  placeholder="Ex: Aux. Saúde, Home Office, PLR..."
                  className="w-full rounded-2xl subtle-surface border border-theme px-4 py-2.5 text-sm"
                />
              </div>
            </div>
          </>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            className="px-6 py-3 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold shadow-sm"
          >
            Salvar Alterações do Edital
          </button>
          {savedMsg && (
            <span className="text-xs text-emerald-600 font-bold">Salvo na nuvem!</span>
          )}
        </div>
      </form>


      {/* Temas */}
      <div className="card-surface rounded-3xl p-6 space-y-3">
        <h2 className="font-bold text-base">Aparência / Tema</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {THEMES.map((t) => (
            <button
              key={t.id}
              onClick={() => setTheme(t.id)}
              className={`text-left rounded-2xl p-4 border transition flex items-center justify-between ${
                theme === t.id
                  ? 'border-teal-600 bg-teal-600/10'
                  : 'border-theme subtle-surface hover:opacity-85'
              }`}
            >
              <div>
                <p className="text-sm font-bold">{t.name}</p>
                <p className="text-xs text-muted-theme">{t.desc}</p>
              </div>
              {theme === t.id && <Check className="w-4 h-4 text-teal-600 shrink-0" />}
            </button>
          ))}
        </div>
      </div>


        </div>
        <div className="xl:col-span-6 space-y-5">
      {/* Status da Conta */}
      <div className="card-surface rounded-3xl p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold">Sincronização Automática Ativa</p>
            <p className="text-xs text-muted-theme">
              Conectado como {userEmail} · PC e iPhone sempre iguais
            </p>
          </div>
        </div>
      </div>

      {/* Nome de Exibição do Usuário */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!displayNameInput.trim()) return;
          setSavingDisplayName(true);
          await updateUserDisplayName(displayNameInput);
          setSavingDisplayName(false);
        }}
        className="card-surface rounded-3xl p-6 space-y-3"
      >
        <div>
          <h2 className="font-bold text-base">Seu Nome no App</h2>
          <p className="text-xs text-muted-theme mt-0.5">
            Personalize como você quer ser chamado nas saudações do painel (em vez do nome vindo do Google).
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={displayNameInput}
            onChange={(e) => setDisplayNameInput(e.target.value)}
            placeholder="Ex: Miguel"
            maxLength={50}
            className="flex-1 rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-xs font-semibold"
          />
          <button
            type="submit"
            disabled={savingDisplayName || !displayNameInput.trim()}
            className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-bold shrink-0 transition"
          >
            {savingDisplayName ? 'Salvando...' : 'Salvar nome'}
          </button>
        </div>
      </form>

      {/* Senha de Acesso (para entrar sem precisar do Google) */}
      <form onSubmit={handleSavePassword} className="card-surface rounded-3xl p-6 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-base">Senha de Acesso (Login sem Google)</h2>
            <p className="text-xs text-muted-theme mt-0.5">
              Defina uma senha para entrar na mesma conta (<strong>{userEmail}</strong>) usando apenas e-mail e senha em aparelhos onde o botão do Google não funciona (ex.: iPad Air antigo).
            </p>
          </div>
        </div>

        {passwordMsg && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs border ${
              passwordMsg.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
            }`}
          >
            {passwordMsg.text}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Nova senha (mín. 6 caracteres)"
            className="rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-xs"
          />
          <input
            type="password"
            minLength={6}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirmar nova senha"
            className="rounded-xl subtle-surface border border-theme px-3.5 py-2.5 text-xs"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPassword}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {savingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Salvar Senha de Acesso
          </button>
        </div>
      </form>


      {/* Pontos de Restauração Automáticos (A cada hora · Últimos 7 dias) */}
      <div className="card-surface rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0 mt-0.5">
              <History className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-bold text-base">Pontos de Restauração Automáticos</h2>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  Ativo · a cada 1h · últimos {BACKUP_RETENTION_DAYS} dias
                </span>
              </div>
              <p className="text-xs text-muted-theme mt-1">
                Enquanto você usa o StudyFlow, um ponto de restauração completo (matérias, tópicos, vídeos, links de PDFs, grifos, textos, flashcards, erros, questões, dicionário e agenda) é salvo automaticamente na nuvem e no navegador. Pontos com mais de {BACKUP_RETENTION_DAYS} dias são limpos automaticamente.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCreateRestorePointNow}
            disabled={creatingPoint}
            className="px-4 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
          >
            {creatingPoint ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            {creatingPoint ? 'Salvando ponto...' : 'Criar ponto agora'}
          </button>

          <button
            type="button"
            onClick={() => void fetchPoints()}
            disabled={loadingPoints}
            className="px-4 py-2.5 rounded-2xl subtle-surface border border-theme hover:opacity-85 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingPoints ? 'animate-spin' : ''}`} />
            Atualizar lista
          </button>

          {restorePoints.length > 0 && (
            <span className="text-[11px] text-muted-theme ml-auto">
              {restorePoints.length} {restorePoints.length === 1 ? 'ponto disponível' : 'pontos disponíveis'}
            </span>
          )}
        </div>

        {pointStatusMsg && (
          <div className="rounded-2xl bg-teal-500/10 border border-teal-500/25 px-4 py-2.5 text-xs font-semibold text-teal-800 dark:text-teal-200">
            {pointStatusMsg}
          </div>
        )}

        {loadingPoints && restorePoints.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-theme flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Carregando pontos de restauração...
          </div>
        ) : restorePoints.length === 0 ? (
          <div className="rounded-2xl subtle-surface border border-dashed border-theme p-5 text-center space-y-1">
            <p className="text-xs font-bold">Nenhum ponto de restauração salvo ainda</p>
            <p className="text-[11px] text-muted-theme">
              Clique em &quot;Criar ponto agora&quot; ou aguarde o primeiro salvamento automático (a cada 10 minutos).
            </p>
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {restorePoints.map((pt) => {
              const isRestoringThis = restoringPointId === pt.id;
              return (
                <div
                  key={pt.id}
                  className="rounded-2xl subtle-surface border border-theme px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                      <span className="text-xs font-bold">{formatDateTimeBR(pt.timestampMs)}</span>
                      <span className="text-[11px] text-muted-theme">({formatRelativeBR(pt.timestampMs)})</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          pt.reason === 'auto'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : pt.reason === 'pre-restore'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-teal-500/15 text-teal-700 dark:text-teal-300'
                        }`}
                      >
                        {pt.reason === 'auto'
                          ? 'Automático'
                          : pt.reason === 'pre-restore'
                          ? 'Pré-restauração'
                          : 'Manual'}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-500/10 text-muted-theme inline-flex items-center gap-1">
                        {pt.source === 'cloud+local' ? (
                          <>
                            <Cloud className="w-2.5 h-2.5" /> Nuvem + Local
                          </>
                        ) : pt.source === 'cloud' ? (
                          <>
                            <Cloud className="w-2.5 h-2.5" /> Nuvem
                          </>
                        ) : (
                          <>
                            <HardDrive className="w-2.5 h-2.5" /> Local
                          </>
                        )}
                      </span>
                      {pt.sizeBytes ? (
                        <span className="text-[10px] text-muted-theme">{formatBytes(pt.sizeBytes)}</span>
                      ) : null}
                    </div>
                    {pt.summary && (
                      <p className="text-[11px] text-muted-theme truncate">
                        {pt.summary.subjects} matérias · {pt.summary.topics} tópicos · {pt.summary.highlights} grifos ·{' '}
                        {pt.summary.studyLogs} sessões · {pt.summary.errors} erros · {pt.summary.flashcards} cards
                        {pt.summary.notes > 0 ? ` · ${pt.summary.notes} textos` : ''}
                        {pt.summary.words > 0 ? ` · ${pt.summary.words} palavras` : ''}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(restoringPointId)}
                      onClick={() => setConfirmRestoreTarget(pt)}
                      className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      {isRestoringThis ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3 h-3" />
                      )}
                      Restaurar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadPoint(pt)}
                      title="Baixar arquivo .json deste ponto"
                      className="p-1.5 rounded-xl border border-theme hover:opacity-80 text-muted-theme"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePoint(pt)}
                      title="Apagar este ponto"
                      className="p-1.5 rounded-xl border border-theme hover:text-rose-500 text-muted-theme"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>


      {/* Exportação e Recuperação Manual (JSON) */}
      <div className="card-surface rounded-3xl p-6 space-y-4">
        <div>
          <h2 className="font-bold text-base">Exportar & Recuperar Arquivo (.json)</h2>
          <p className="text-xs text-muted-theme mt-1">
            Baixe uma cópia completa para guardar no seu computador/Google Drive ou restaure um arquivo .json salvo anteriormente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="px-5 py-3 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-bold inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Exportar Backup (.json)
          </button>

          <label className="cursor-pointer px-5 py-3 rounded-2xl subtle-surface border border-theme hover:opacity-85 text-sm font-bold inline-flex items-center gap-2">
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Upload className="w-4 h-4" />
            )}
            {importing ? 'Restaurando...' : 'Recuperar Backup (.json)'}
            <input
              type="file"
              accept="application/json"
              className="hidden"
              disabled={importing}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportBackup(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {backupMsg && (
          <p className="text-xs font-bold text-teal-700 dark:text-teal-300">{backupMsg}</p>
        )}
      </div>


        </div>
      </div>

      {/* Modal de Confirmação de Restauração */}
      {confirmRestoreTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="card-surface rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-theme">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">Restaurar ponto salvo?</h3>
                  <p className="text-xs text-muted-theme">
                    {formatDateTimeBR(confirmRestoreTarget.timestampMs)} ({formatRelativeBR(confirmRestoreTarget.timestampMs)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmRestoreTarget(null)}
                disabled={Boolean(restoringPointId)}
                className="p-1.5 rounded-xl hover:opacity-75 text-muted-theme"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl subtle-surface border border-theme p-3.5 text-xs space-y-1.5">
              <p>
                Este perfil voltará exatamente ao estado de <strong>{formatDateTimeBR(confirmRestoreTarget.timestampMs)}</strong> (matérias, tópicos, vídeos, links de PDFs, grifos, textos, sessões, revisões, erros, flashcards, simulados, questões, dicionário e agenda).
              </p>
              <p className="text-emerald-700 dark:text-emerald-300 font-semibold">
                Fique tranquilo: antes de restaurar, o StudyFlow cria automaticamente um ponto de segurança com seus dados atuais caso você queira desfazer.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmRestoreTarget(null)}
                disabled={Boolean(restoringPointId)}
                className="px-4 py-2.5 rounded-2xl subtle-surface border border-theme text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRestore()}
                disabled={Boolean(restoringPointId)}
                className="px-4 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {restoringPointId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                {restoringPointId ? 'Restaurando...' : 'Sim, restaurar este ponto'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
