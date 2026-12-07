import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cloud,
  Database,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { useCompanyStore } from '../../store/company.store';
import { HiveAccountPublicSummary, HiveStatusSnapshot } from '../../types/hive';

interface StorageHivePanelProps {
  isOwner?: boolean;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

function formatGbOrMb(bytes: number): string {
  const b = Math.max(0, Number(bytes || 0));
  if (b >= 1024 * 1024 * 1024) {
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

export const StorageHivePanel: React.FC<StorageHivePanelProps> = ({
  isOwner = true,
  onFeedback,
}) => {
  const activeCompany = useCompanyStore((s) => s.activeCompany);
  const isDemoWorkspace =
    Boolean(activeCompany?.isDemo) ||
    (activeCompany?.name || '').trim().toLowerCase() === 'demo store (sample workspace)';
  const [hive, setHive] = useState<HiveStatusSnapshot | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadHiveStatus = async () => {
    try {
      const res = await window.api.hiveGetStatus();
      if (res.success && res.status) {
        setHive(res.status);
        await useCompanyStore.getState().loadCompanies();
      }
    } catch {
      // Ignore transient load error
    }
  };

  useEffect(() => {
    void loadHiveStatus();
    const unsub = window.api.onHiveStatusChanged((nextStatus) => {
      setHive(nextStatus);
    });
    return () => {
      unsub();
    };
  }, []);

  const handleLinkAccount = async () => {
    setBusyAction('link');
    try {
      const res = await window.api.hiveLinkAccount();
      if (res.success && res.snapshot) {
        setHive(res.snapshot);
        onFeedback(
          'success',
          res.deduplicated
            ? `Refreshed linked Hive account "${res.linkedEmail}" in place (deduplicated by Google Account ID).`
            : `Linked "${res.linkedEmail}" to Collective Storage Hive!`
        );
      } else {
        onFeedback('error', res.error || 'Could not link Google account to Hive.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshAll = async () => {
    setBusyAction('refresh');
    try {
      const res = await window.api.hiveRefreshAll();
      if (res.success && res.status) {
        setHive(res.status);
        await useCompanyStore.getState().loadCompanies();
        onFeedback('success', 'Refreshed live Google Drive storage quotas & token health across Hive.');
      } else {
        onFeedback('error', res.error || 'Could not refresh Hive quotas.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleAutoRollover = async (enabled: boolean) => {
    setBusyAction('rollover-toggle');
    try {
      const res = await window.api.hiveToggleAutoRollover(enabled);
      if (res.success && res.status) {
        setHive(res.status);
        onFeedback(
          'success',
          enabled
            ? 'Enabled Auto-Rollover at 90% storage threshold.'
            : 'Disabled Auto-Rollover (manual primary switching remains active).'
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePromoteWithHandover = async (acc: HiveAccountPublicSummary) => {
    setBusyAction(`promote:${acc.accountId}`);
    try {
      const res = await window.api.hiveSetPrimaryWithHandover(acc.accountId);
      if (res.status) setHive(res.status);
      if (res.success) {
        onFeedback(
          'success',
          `Promoted "${acc.email}" to Primary Active Vault after verifying Last-5 Backups Handover.`
        );
      } else {
        onFeedback('error', res.error || '3-Phase Handover aborted safely; existing Primary unchanged.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnlink = async (acc: HiveAccountPublicSummary) => {
    if (!confirm(`Unlink "${acc.email}" from Collective Storage Hive? Existing backups in Google Drive will NOT be deleted.`)) {
      return;
    }
    setBusyAction(`unlink:${acc.accountId}`);
    try {
      const res = await window.api.hiveUnlinkAccount(acc.accountId);
      if (res.success && res.status) {
        setHive(res.status);
        onFeedback('success', `Unlinked "${acc.email}" from Storage Hive.`);
      } else {
        onFeedback('error', res.error || 'Could not unlink account.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleBackupToHiveNow = async () => {
    if (
      isDemoWorkspace &&
      !confirm(
        'Demo Sandbox Mode — Create your real company before backing up to Google Drive. Upload Demo Store sample data anyway?'
      )
    ) {
      return;
    }
    setBusyAction('backup');
    try {
      const res = await window.api.hiveBackupNow();
      if (res.status) setHive(res.status);
      if (res.success) {
        await useCompanyStore.getState().loadCompanies();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
        onFeedback(
          'success',
          res.rolledOverToEmail
            ? `Auto-rolled over to "${res.rolledOverToEmail}" and uploaded encrypted snapshot (${res.fileName}).`
            : `Uploaded encrypted snapshot "${res.fileName}" to Hive Vault (${res.accountEmail}).`
        );
      } else {
        onFeedback('error', res.error || 'Hive cloud upload failed (local snapshot preserved).');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePruneOldSnapshots = async () => {
    if (
      !confirm(
        'Delete intermediate old `.bgsbak` snapshots across Hive Drive folders while preserving your 3 newest backups per company and all Year-End snapshots?'
      )
    ) {
      return;
    }
    setBusyAction('prune');
    try {
      const res = await window.api.hivePruneOldSnapshots();
      if (res.snapshot) setHive(res.snapshot);
      if (res.success) {
        onFeedback(
          'success',
          `Pruned ${res.deletedCount || 0} old intermediate snapshot(s), freeing ${formatGbOrMb(
            res.freedBytes || 0
          )}.`
        );
      } else {
        onFeedback('error', res.error || 'Could not prune old snapshots.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const accounts = hive?.accounts || [];
  const canAddMore = accounts.length < (hive?.maxAccounts || 5);
  const handover = hive?.handover;

  return (
    <div className="bg-card border border-border rounded-2xl p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-border/60">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-red-500/10 text-[#DC2626] shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-foreground">
                Collective Storage Hive (Multi-Gmail Backup Pool)
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-[#DC2626] border border-red-500/20">
                {accounts.length} / {hive?.maxAccounts || 5} Accounts (Up to 75 GB Free)
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Heavy <code>.bgsbak</code> snapshots live safely in <code>/BGS_Backups/&lt;company_uuid&gt;/</code> with sequential rollover and zero impact on fast <code>/BGS_Live_Sync/</code> deltas.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!!busyAction || accounts.length === 0}
            onClick={() => void handleRefreshAll()}
            className="text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
            Check Health &amp; Quota
          </Button>
          {accounts.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!busyAction}
              onClick={() => void handleBackupToHiveNow()}
              className="text-xs"
            >
              {busyAction === 'backup' ? (
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
              ) : (
                <UploadCloud className="w-3.5 h-3.5 mr-1" />
              )}
              Backup Active Company to Hive
            </Button>
          )}
          {isOwner && canAddMore && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!!busyAction}
              onClick={() => void handleLinkAccount()}
              className="text-xs bg-[#DC2626] hover:bg-[#B91C1C] text-white"
            >
              {busyAction === 'link' ? (
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5 mr-1" />
              )}
              Link Gmail Account ({accounts.length}/5)
            </Button>
          )}
        </div>
      </div>

      {/* Collective Capacity Bar + Auto-Rollover Toggle */}
      {accounts.length > 0 && hive && (
        <div className="rounded-xl border border-border bg-secondary/25 p-4 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="font-bold text-foreground">
              Collective Hive Capacity:{' '}
              <span className="text-emerald-600 dark:text-emerald-400">
                {formatGbOrMb(hive.collectiveFreeBytes)} Free
              </span>{' '}
              across {accounts.length} Linked Account{accounts.length > 1 ? 's' : ''} (
              {formatGbOrMb(hive.collectiveLimitBytes)} Combined)
            </div>
            <label className="inline-flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
              <input
                type="checkbox"
                disabled={!isOwner || !!busyAction}
                checked={hive.autoRolloverEnabled}
                onChange={(e) => void handleToggleAutoRollover(e.target.checked)}
                className="w-4 h-4 accent-[#DC2626]"
              />
              <span>Auto-Rollover to Next Healthy Account at 90% Full</span>
            </label>
          </div>
          <div className="w-full h-2.5 rounded-full bg-secondary overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                hive.collectiveUsagePercent >= 95
                  ? 'bg-rose-600'
                  : hive.collectiveUsagePercent >= 85
                  ? 'bg-amber-500'
                  : 'bg-[#DC2626]'
              }`}
              style={{ width: `${Math.min(100, Math.max(1, hive.collectiveUsagePercent))}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between text-[11px] text-muted-foreground">
            <span>
              Total Used: {formatGbOrMb(hive.collectiveUsedBytes)} ({hive.collectiveUsagePercent}%)
            </span>
            <span>
              Last Weekly Token Health Check:{' '}
              {hive.lastHealthCheckUtc ? new Date(hive.lastHealthCheckUtc).toLocaleString() : 'Pending'}
            </span>
          </div>
        </div>
      )}

      {/* Remote hive_index.json Newer-Account Discovery Hint */}
      {hive && hive.remoteIndexHints.length > 0 && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs space-y-1">
          <div className="font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            <span>Cross-Hive Pointer Index Active (`hive_index.json`)</span>
          </div>
          {hive.remoteIndexHints.slice(0, 3).map((hint) => (
            <div key={hint.companyUuid} className="text-[11px] text-muted-foreground">
              Newer backups for <strong>{hint.companyName || hint.companyUuid}</strong> up to{' '}
              <strong>{new Date(hint.latestBackupAt).toLocaleString()}</strong> exist on linked Hive account{' '}
              <strong className="text-foreground">{hint.primaryAccountEmail}</strong>.
            </div>
          ))}
        </div>
      )}

      {/* Full-Hive Safeguard Alert (>= 95% on all healthy accounts) */}
      {hive?.allAccountsNearFull && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 space-y-2.5 text-xs">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-rose-700 dark:text-rose-300">
                Full-Hive Safeguard: All Linked Gmail Accounts Are &ge; 95% Full
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Your local encrypted <code>.bgsbak</code> backups continue automatically without interruption so zero accounting data is ever lost. Free Drive space below or link another free Gmail account.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {canAddMore && isOwner && (
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={!!busyAction}
                onClick={() => void handleLinkAccount()}
                className="text-xs bg-[#DC2626] hover:bg-[#B91C1C] text-white"
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Link Another Gmail Account (up to 5)
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!busyAction}
              onClick={() => void handlePruneOldSnapshots()}
              className="text-xs border-rose-500/40 text-rose-700 dark:text-rose-300"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1" />
              {busyAction === 'prune' ? 'Pruning...' : 'Prune Old Non-Year-End Snapshots'}
            </Button>
          </div>
        </div>
      )}

      {/* Live 3-Phase Atomic Handover Progress / Resumable Queue */}
      {handover && handover.phase !== 'IDLE' && (
        <div
          className={`rounded-xl border p-3.5 space-y-2 text-xs ${
            handover.phase === 'ABORTED'
              ? 'border-amber-500/40 bg-amber-500/10'
              : handover.phase === 'COMPLETED'
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-sky-500/40 bg-sky-500/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-foreground">
              3-Phase Last-5 Backups Handover ({handover.phase})
            </span>
            {handover.totalItems > 0 && (
              <span className="font-mono text-[11px] font-bold">
                {handover.completedItems} / {handover.totalItems} Verified
              </span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">{handover.message}</p>
          {handover.items.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-1.5 pt-1">
              {handover.items.map((it) => (
                <div
                  key={it.fileName}
                  className="px-2 py-1 rounded-lg bg-background/80 border border-border text-[10px] truncate flex items-center justify-between gap-1"
                  title={it.fileName}
                >
                  <span className="truncate font-mono">{it.fileName.slice(-18)}</span>
                  <span
                    className={`font-bold shrink-0 ${
                      it.status === 'VERIFIED'
                        ? 'text-emerald-600'
                        : it.status === 'FAILED'
                        ? 'text-rose-600'
                        : 'text-amber-600'
                    }`}
                  >
                    {it.status}
                  </span>
                </div>
              ))}
            </div>
          )}
          {hive?.hasResumableHandover && handover.toAccountId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!busyAction}
              onClick={() => {
                const targetAcc = accounts.find((a) => a.accountId === handover.toAccountId);
                if (targetAcc) void handlePromoteWithHandover(targetAcc);
              }}
              className="text-xs"
            >
              Resume Handover From Interrupted File
            </Button>
          )}
        </div>
      )}

      {/* Linked Gmail Accounts List */}
      {accounts.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-border text-center space-y-2.5">
          <Cloud className="w-7 h-7 text-[#DC2626] mx-auto opacity-80" />
          <div className="text-xs font-bold text-foreground">No Gmail Accounts in Your Storage Hive Yet</div>
          <p className="text-[11px] text-muted-foreground max-w-xl mx-auto">
            Link up to 5 free Google accounts (60–75 GB total pool). When your active vault hits 90% capacity, BGS automatically pre-seeds the last 5 snapshots to your next Standby account and switches seamlessly.
          </p>
          {isOwner && (
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={!!busyAction}
              onClick={() => void handleLinkAccount()}
              className="bg-[#DC2626] hover:bg-[#B91C1C] text-white"
            >
              <Plus className="w-3.5 h-3.5 mr-1" /> Link First Gmail Account
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {accounts.map((acc) => {
            const isPrimary = acc.role === 'PRIMARY_ACTIVE';
            const isCold = acc.role === 'COLD_ARCHIVE';
            const needsReauth = acc.tokenHealth === 'NEEDS_REAUTH';
            const promotingThis = busyAction === `promote:${acc.accountId}`;

            return (
              <div
                key={acc.accountId}
                className={`rounded-xl border p-4 space-y-3 text-xs transition-all ${
                  isPrimary
                    ? 'border-[#DC2626]/50 bg-red-500/[0.03] shadow-xs'
                    : needsReauth
                    ? 'border-amber-500/40 bg-amber-500/[0.04]'
                    : 'border-border bg-background/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {acc.picture ? (
                      <img
                        src={acc.picture}
                        alt={acc.email}
                        referrerPolicy="no-referrer"
                        className="w-8 h-8 rounded-full border border-border object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-[#DC2626] text-white font-bold text-xs flex items-center justify-center shrink-0">
                        {(acc.email || 'G')[0].toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-foreground truncate" title={acc.email}>
                        {acc.email}
                      </div>
                      <div className="text-[10px] text-muted-foreground truncate">{acc.name}</div>
                    </div>
                  </div>
                </div>

                {/* Role & Token Health Badges */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isPrimary
                        ? 'bg-[#DC2626]/10 text-[#DC2626] border-[#DC2626]/30'
                        : isCold
                        ? 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/30'
                        : 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30'
                    }`}
                  >
                    {isPrimary ? (
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3" /> PRIMARY ACTIVE VAULT
                      </span>
                    ) : isCold ? (
                      <span className="inline-flex items-center gap-1">
                        <Archive className="w-3 h-3" /> COLD ARCHIVE (READ-ONLY)
                      </span>
                    ) : (
                      'STANDBY VAULT'
                    )}
                  </span>

                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      needsReauth
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                        : acc.tokenHealth === 'QUOTA_EXCEEDED'
                        ? 'bg-rose-500/15 text-rose-700 border-rose-500/30'
                        : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    }`}
                  >
                    {needsReauth ? (
                      <span className="inline-flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" /> Re-link Needed
                      </span>
                    ) : acc.tokenHealth === 'QUOTA_EXCEEDED' ? (
                      'Quota Full'
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Healthy
                      </span>
                    )}
                  </span>
                </div>

                {/* Quota Meter */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>
                      Used: <strong className="text-foreground">{formatGbOrMb(acc.quota.usageBytes)}</strong> /{' '}
                      {formatGbOrMb(acc.quota.limitBytes)}
                    </span>
                    <span className="font-mono font-bold">{acc.quota.usagePercent}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
                    <div
                      className={`h-full ${
                        acc.quota.usagePercent >= 90
                          ? 'bg-rose-500'
                          : acc.quota.usagePercent >= 75
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(1, acc.quota.usagePercent))}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-muted-foreground">
                    Free: {formatGbOrMb(acc.quota.freeBytes)}
                    {acc.lastBackupUploadedAt
                      ? ` • Last upload: ${new Date(acc.lastBackupUploadedAt).toLocaleDateString()}`
                      : ''}
                  </div>
                </div>

                {acc.lastError && (
                  <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-800 dark:text-amber-200">
                    {acc.lastError}
                  </div>
                )}

                {/* Actions */}
                {isOwner && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/50">
                    {needsReauth ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!!busyAction}
                        onClick={() => void handleLinkAccount()}
                        className="flex-1 h-7 text-[11px] border-amber-500/40 text-amber-700"
                      >
                        Re-link Gmail
                      </Button>
                    ) : !isPrimary ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!!busyAction}
                        onClick={() => void handlePromoteWithHandover(acc)}
                        className="flex-1 h-7 text-[11px]"
                      >
                        {promotingThis ? (
                          <Loader2 className="w-3 h-3 mr-1 animate-spin" />
                        ) : null}
                        {promotingThis ? 'Handing Over...' : 'Set as Primary Backup Account'}
                      </Button>
                    ) : (
                      <span className="flex-1 text-[10px] font-semibold text-[#DC2626]">
                        Active Backup Destination
                      </span>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={!!busyAction || (isPrimary && accounts.length > 1)}
                      onClick={() => void handleUnlink(acc)}
                      className="h-7 px-2 text-[11px] text-muted-foreground hover:text-rose-600"
                      title={
                        isPrimary && accounts.length > 1
                          ? 'Promote another account before unlinking active primary'
                          : 'Unlink from Storage Hive'
                      }
                    >
                      Unlink
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
