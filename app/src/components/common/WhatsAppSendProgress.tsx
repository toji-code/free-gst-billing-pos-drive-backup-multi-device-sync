import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, MessageCircle, X } from 'lucide-react';

export interface WhatsAppSendProgressEvent {
  percent: number;
  stage: string;
  status: 'sending' | 'sent' | 'error';
  error?: string;
}

/**
 * Global sleek floating progress bar for WhatsApp message/PDF sends.
 * Listens to `whatsapp:send-progress` IPC events emitted by Electron main.
 */
export const WhatsAppSendProgress: React.FC = () => {
  const [progress, setProgress] = useState<WhatsAppSendProgressEvent | null>(null);

  useEffect(() => {
    const unsub = window.api?.onWhatsAppSendProgress?.((evt: WhatsAppSendProgressEvent) => {
      setProgress(evt);
    });
    return () => {
      unsub?.();
    };
  }, []);

  useEffect(() => {
    if (!progress || progress.status !== 'sent') return;
    const t = window.setTimeout(() => setProgress(null), 2200);
    return () => window.clearTimeout(t);
  }, [progress]);

  if (!progress) return null;

  const pct = Math.max(0, Math.min(100, Math.round(progress.percent)));
  const isError = progress.status === 'error';
  const isDone = progress.status === 'sent';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-12 right-5 z-[140] w-[310px] max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-2xl p-3.5 animate-in fade-in slide-in-from-bottom-2 duration-150"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          {isDone ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : isError ? (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0 animate-pulse" />
          )}
          <span className="text-xs font-semibold text-foreground truncate">
            {isError ? progress.error || 'WhatsApp send failed' : progress.stage}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-xs font-mono font-bold tabular-nums ${
              isError ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {pct}%
          </span>
          {(isError || isDone) && (
            <button
              type="button"
              onClick={() => setProgress(null)}
              className="p-0.5 rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
              aria-label="Dismiss progress"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ease-out ${
            isError ? 'bg-rose-500' : 'bg-emerald-500'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
