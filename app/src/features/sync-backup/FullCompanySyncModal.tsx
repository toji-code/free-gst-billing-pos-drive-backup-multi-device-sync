import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '../../components/ui/button';

export type FullCompanySyncStageId =
  | 'connecting'
  | 'downloading'
  | 'validating'
  | 'swapping'
  | 'optimizing'
  | 'completed'
  | 'error';

export interface FullCompanySyncProgressState {
  percent: number;
  stageId: FullCompanySyncStageId;
  stageLabel: string;
  detail: string;
  hostName?: string;
  companyName?: string;
  companyUuid?: string;
  bytesReceived?: number;
  totalBytes?: number;
  mode?: 'created' | 'updated';
  syncEpoch?: number;
  error?: string;
}

interface FullCompanySyncModalProps {
  isOpen: boolean;
  isSyncing: boolean;
  hostName: string;
  companyName: string;
  companyUuid?: string;
  mode: 'created' | 'updated';
  progress: FullCompanySyncProgressState;
  errorMessage?: string | null;
  onClose: () => void;
  onRetry: () => void;
  onOpenSyncedCompany: () => void;
}

const SYNC_STEPS: Array<{ id: FullCompanySyncStageId; label: string }> = [
  { id: 'connecting', label: 'Connect to Host PC & pause background jobs' },
  { id: 'downloading', label: 'Download full company database snapshot' },
  { id: 'validating', label: 'Verify SQLite integrity & Company ID' },
  { id: 'swapping', label: 'Atomic database install / overwrite' },
  { id: 'optimizing', label: 'Optimize WAL, indexes & refresh app caches' },
];

const STAGE_ORDER: Record<FullCompanySyncStageId, number> = {
  connecting: 0,
  downloading: 1,
  validating: 2,
  swapping: 3,
  optimizing: 4,
  completed: 5,
  error: -1,
};

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const FullCompanySyncModal: React.FC<FullCompanySyncModalProps> = ({
  isOpen,
  isSyncing,
  hostName,
  companyName,
  companyUuid,
  mode,
  progress,
  errorMessage,
  onClose,
  onRetry,
  onOpenSyncedCompany,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!isOpen || !isSyncing) return;
    setElapsedSec(0);
    const id = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [isOpen, isSyncing]);

  useEffect(() => {
    if (!isOpen || !isSyncing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, isSyncing]);

  if (!isOpen) return null;

  const isCompleted = !isSyncing && !errorMessage && progress.stageId === 'completed';
  const isError = !isSyncing && Boolean(errorMessage || progress.stageId === 'error');
  const currentIdx = STAGE_ORDER[progress.stageId] ?? 0;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSyncing) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-border bg-secondary/30 flex items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Database className="w-4 h-4 text-primary shrink-0" />
              <h2 className="text-base font-extrabold text-foreground">
                Full-Company Host Sync
              </h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 text-[11px] font-semibold">
                <Server className="w-3 h-3" />
                {hostName || 'LAN Host'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
              <span>
                Company: <strong className="text-foreground">{progress.companyName || companyName || 'Host Company'}</strong>
              </span>
              {(progress.companyUuid || companyUuid) && (
                <span className="px-1.5 py-0.5 rounded bg-background border border-border font-mono text-[10.5px]">
                  ID: {String(progress.companyUuid || companyUuid).slice(0, 13)}…
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={isSyncing}
            onClick={onClose}
            title={isSyncing ? 'Cannot close while sync is in progress' : 'Close'}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {isSyncing && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-foreground flex items-center gap-2">
                    <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                    {progress.stageLabel || 'Syncing company database...'}
                  </span>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-muted-foreground">{formatElapsed(elapsedSec)}</span>
                    <span className="text-sm font-extrabold text-primary">{progress.percent}%</span>
                  </div>
                </div>
                <div className="h-3 w-full rounded-full bg-secondary overflow-hidden border border-border/60">
                  <div
                    className="h-full bg-gradient-to-r from-primary to-emerald-500 transition-all duration-300 ease-out"
                    style={{ width: `${Math.max(4, progress.percent)}%` }}
                  />
                </div>
                {progress.detail && (
                  <p className="text-[11.5px] text-muted-foreground">{progress.detail}</p>
                )}
              </div>

              {/* 5-Step Live Checklist */}
              <div className="rounded-xl border border-border bg-secondary/20 divide-y divide-border/50">
                {SYNC_STEPS.map((st, idx) => {
                  const done = currentIdx > idx;
                  const active = currentIdx === idx;
                  return (
                    <div key={st.id} className="px-4 py-2.5 flex items-center gap-3 text-xs">
                      {done ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : active ? (
                        <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
                      ) : (
                        <div className="w-4 h-4 rounded-full border border-muted-foreground/40 shrink-0" />
                      )}
                      <span
                        className={
                          done
                            ? 'font-semibold text-emerald-700 dark:text-emerald-300'
                            : active
                              ? 'font-bold text-foreground'
                              : 'text-muted-foreground'
                        }
                      >
                        {st.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Safety Warning Banner */}
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span>
                  <strong>Sync in progress</strong> — please do not close the application, switch companies, or disconnect from the network until this finishes.
                </span>
              </div>
            </>
          )}

          {isCompleted && (
            <div className="space-y-5">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 flex items-center gap-3 text-emerald-800 dark:text-emerald-200">
                <CheckCircle2 className="w-7 h-7 text-emerald-500 shrink-0" />
                <div>
                  <div className="text-base font-extrabold">Sync Completed Successfully</div>
                  <div className="text-xs opacity-90 mt-0.5 flex items-center gap-1.5 flex-wrap">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      SQLite Integrity: OK • WAL Mode Active • Sync Epoch #{progress.syncEpoch || 1}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-xl border border-border bg-secondary/20">
                  <div className="text-[11px] text-muted-foreground">Host PC</div>
                  <div className="font-bold text-foreground mt-1 truncate">{hostName || 'LAN Host'}</div>
                </div>
                <div className="p-3 rounded-xl border border-border bg-secondary/20">
                  <div className="text-[11px] text-muted-foreground">Company</div>
                  <div className="font-bold text-foreground mt-1 truncate">
                    {progress.companyName || companyName || 'Host Company'}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-border bg-secondary/20">
                  <div className="text-[11px] text-muted-foreground">Action</div>
                  <div className="font-bold text-foreground mt-1">
                    {(progress.mode || mode) === 'created'
                      ? 'Created New Company'
                      : 'Updated Existing'}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-border bg-secondary/20">
                  <div className="text-[11px] text-muted-foreground">Company ID</div>
                  <div className="font-bold font-mono text-foreground mt-1 truncate">
                    {progress.companyUuid || companyUuid
                      ? String(progress.companyUuid || companyUuid).slice(0, 8)
                      : 'Assigned'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {isError && (
            <div className="space-y-4">
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-start gap-3 text-rose-700 dark:text-rose-300">
                <XCircle className="w-6 h-6 text-rose-500 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-extrabold">Full-Company Sync Failed</div>
                  <div className="text-xs break-words">{errorMessage || progress.error || 'Unknown error occurred.'}</div>
                </div>
              </div>
              <div className="rounded-xl border border-border bg-secondary/25 px-4 py-3 text-xs text-muted-foreground">
                Your previous local company database was <strong className="text-foreground">not modified</strong> and remains intact.
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {!isSyncing && (
          <div className="px-6 py-4 border-t border-border bg-secondary/20 flex items-center justify-end gap-2.5">
            {isError && (
              <Button type="button" variant="outline" size="sm" onClick={onRetry} className="gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Sync
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            {isCompleted && (
              <Button
                type="button"
                size="sm"
                onClick={onOpenSyncedCompany}
                className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                Open Synced Company
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
