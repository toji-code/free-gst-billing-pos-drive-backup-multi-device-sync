import React, { useCallback, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export interface UtilitiesFeedbackBanner {
  kind: 'success' | 'error' | 'info';
  text: string;
}

export function useUtilitiesFeedback() {
  const [feedback, setFeedback] = useState<UtilitiesFeedbackBanner | null>(null);

  const pushFeedback = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    setFeedback({ kind, text });
  }, []);

  const clearFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return { feedback, pushFeedback, clearFeedback };
}

interface UtilitiesPageShellProps {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  iconBgClass?: string;
  headerRight?: React.ReactNode;
  feedback?: UtilitiesFeedbackBanner | null;
  onClearFeedback?: () => void;
  children: React.ReactNode;
}

export const UtilitiesPageShell: React.FC<UtilitiesPageShellProps> = ({
  title,
  subtitle,
  icon,
  iconBgClass = 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
  headerRight,
  feedback,
  onClearFeedback,
  children,
}) => {
  return (
    <div className="space-y-5">
      {/* Focused Single-Page Header (Unified Design System StandardPageHeader) */}
      <div className="rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px]">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className={cx('h-10 w-10 rounded-xl flex items-center justify-center shrink-0', iconBgClass)}>
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug truncate">
              {title}
            </h1>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5 truncate">
              {subtitle}
            </p>
          </div>
        </div>
        {headerRight ? <div className="flex flex-wrap items-center gap-2 shrink-0">{headerRight}</div> : null}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={cx(
            'rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-1 duration-200',
            feedback.kind === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300'
              : feedback.kind === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300'
                : 'bg-blue-50 border-blue-200 text-blue-800 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-300'
          )}
        >
          <div className="flex items-center gap-2">
            {feedback.kind === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : feedback.kind === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <Info className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          {onClearFeedback && (
            <button
              type="button"
              onClick={onClearFeedback}
              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              title="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Main Page Workspace */}
      <div>{children}</div>
    </div>
  );
};
