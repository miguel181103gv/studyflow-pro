'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, RotateCcw, X } from 'lucide-react';

interface TopicStudyStatusModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  isComplete: boolean;
  isPartial: boolean;
  initialStopPoint?: string;
  onClose: () => void;
  onSelectComplete: () => void | Promise<void>;
  onSelectPartial: (stopPoint: string) => void | Promise<void>;
  onSelectUnmark?: () => void | Promise<void>;
}

export function TopicStudyStatusModal({
  open,
  title,
  subtitle,
  isComplete,
  isPartial,
  initialStopPoint = '',
  onClose,
  onSelectComplete,
  onSelectPartial,
  onSelectUnmark,
}: TopicStudyStatusModalProps) {
  const [mode, setMode] = useState<'choose' | 'partial'>('choose');
  const [stopPoint, setStopPoint] = useState(initialStopPoint);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(isPartial ? 'partial' : 'choose');
      setStopPoint(initialStopPoint || '');
      setBusy(false);
    }
  }, [open, isPartial, initialStopPoint]);

  if (!open) return null;

  async function handleComplete() {
    setBusy(true);
    try {
      await onSelectComplete();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePartial(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSelectPartial(stopPoint.trim());
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function handleUnmark() {
    if (!onSelectUnmark) return;
    setBusy(true);
    try {
      await onSelectUnmark();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="card-surface w-full max-w-md rounded-3xl p-5 space-y-4 shadow-2xl animate-pop-in border border-theme"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-teal-600 dark:text-teal-400">
              Status do Estudo
            </p>
            <h3 className="text-sm font-extrabold leading-snug mt-0.5 line-clamp-2">{title}</h3>
            {subtitle && <p className="text-[11px] text-muted-theme mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl subtle-surface text-muted-theme hover:opacity-80 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-muted-theme">
          Você completou todo o estudo ou parou na metade?
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleComplete()}
            className={`rounded-2xl p-3.5 text-left border-2 transition space-y-1 ${
              isComplete
                ? 'border-emerald-500 bg-emerald-500/12'
                : 'border-theme subtle-surface hover:border-emerald-500/70'
            }`}
          >
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-extrabold text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              Estudei completo
            </div>
            <p className="text-[11px] text-muted-theme leading-snug">
              Marca como 100% concluído (✓).
            </p>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => setMode('partial')}
            className={`rounded-2xl p-3.5 text-left border-2 transition space-y-1 ${
              mode === 'partial' || isPartial
                ? 'border-amber-500 bg-amber-500/12'
                : 'border-theme subtle-surface hover:border-amber-500/70'
            }`}
          >
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-extrabold text-xs">
              <Clock className="w-4 h-4 shrink-0" />
              Estudo parcial
            </div>
            <p className="text-[11px] text-muted-theme leading-snug">
              Anota onde parou e mostra indicador parcial.
            </p>
          </button>
        </div>

        {mode === 'partial' && (
          <form onSubmit={(e) => void handleSavePartial(e)} className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-bold mb-1">
                Onde você parou?
              </label>
              <input
                type="text"
                autoFocus
                value={stopPoint}
                onChange={(e) => setStopPoint(e.target.value)}
                placeholder="Ex: PDF pág. 32, aula 02 min 18:40, art. 5º XXX..."
                className="w-full rounded-xl subtle-surface border border-amber-500/50 focus:border-amber-500 px-3 py-2 text-xs outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl subtle-surface text-xs font-bold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Clock className="w-3.5 h-3.5" />
                Salvar como parcial
              </button>
            </div>
          </form>
        )}

        {(isComplete || isPartial) && onSelectUnmark && (
          <div className="pt-2 border-t border-theme flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-theme">
              Quer voltar para não iniciado?
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUnmark()}
              className="px-3 py-1.5 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 text-xs font-bold inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Desmarcar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
