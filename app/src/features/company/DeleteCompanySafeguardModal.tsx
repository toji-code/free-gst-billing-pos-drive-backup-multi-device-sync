import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Lock,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { CompanyDeletionStats } from '../../types/company';
import { useCompanyStore } from '../../store/company.store';
import { Button } from '../../components/ui/button';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface DeleteCompanySafeguardModalProps {
  isOpen: boolean;
  stats: CompanyDeletionStats | null;
  onClose: () => void;
  onDeleted: (zeroCompanies: boolean) => void | Promise<void>;
}

export const DeleteCompanySafeguardModal: React.FC<DeleteCompanySafeguardModalProps> = ({
  isOpen,
  stats,
  onClose,
  onDeleted,
}) => {
  useActiveCurrencySymbol();
  const { activeCompany, switchCompany, backupCompany, deleteCompanySafely, isLoading } =
    useCompanyStore();
  const [stage, setStage] = useState<1 | 2 | 3>(1);
  const [backupPath, setBackupPath] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [deleteCloudData, setDeleteCloudData] = useState(true);
  const [typedConfirm, setTypedConfirm] = useState('');
  const [ownerPin, setOwnerPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !stats) return null;

  const handleDownloadSafetyBackup = async () => {
    setError(null);
    setBackupBusy(true);
    try {
      const prevActiveId = activeCompany?.id;
      if (prevActiveId !== stats.companyId) {
        await switchCompany(stats.companyId);
      }
      const saved = await backupCompany();
      if (saved) {
        setBackupPath(saved);
      } else {
        setError('Could not create safety backup.');
      }
    } catch (err: any) {
      setError(err?.message || 'Safety backup failed.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleFinalDelete = async () => {
    setError(null);
    const res = await deleteCompanySafely({
      companyId: stats.companyId,
      typedConfirm,
      consentAccepted,
      ownerPin: stats.requiresPin ? ownerPin : undefined,
      deleteCloudData,
    });
    if (!res.success) {
      setError(res.error || 'Could not delete company.');
      return;
    }
    setStage(1);
    setConsentAccepted(false);
    setDeleteCloudData(true);
    setTypedConfirm('');
    setOwnerPin('');
    setBackupPath(null);
    await onDeleted(Boolean(res.zeroCompanies));
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl overflow-hidden text-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold truncate">
                Delete Company: {stats.companyName}
              </h3>
              <p className="text-[11px] text-rose-100">
                3-Stage Irreversible Data Protection • Stage {stage} of 3
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-white/15">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stage Indicator */}
        <div className="grid grid-cols-3 border-b border-border text-[11px] font-bold">
          {[
            { num: 1, label: '1. Data Audit' },
            { num: 2, label: '2. Warning & Consent' },
            { num: 3, label: '3. CONFIRM & Delete' },
          ].map((item) => (
            <div
              key={item.num}
              className={`py-2 text-center border-b-2 ${
                stage === item.num
                  ? 'border-rose-600 text-rose-600 dark:text-rose-400 bg-rose-500/5'
                  : stage > item.num
                    ? 'border-emerald-500 text-emerald-600'
                    : 'border-transparent text-muted-foreground'
              }`}
            >
              {item.label}
            </div>
          ))}
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* STAGE 1: Data Audit + Mandatory Safety Backup Prompt */}
          {stage === 1 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-secondary/40 border border-border space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Local SQLite Data Audit Summary
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded-lg bg-background border border-border">
                    <div className="text-base font-extrabold font-mono text-foreground">
                      {stats.invoiceCount}
                    </div>
                    <div className="text-[10px] text-muted-foreground">Invoices</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-background border border-border">
                    <div className="text-base font-extrabold font-mono text-foreground">
                      {stats.partiesCount}
                    </div>
                    <div className="text-[10px] text-muted-foreground">Parties</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-background border border-border">
                    <div className="text-base font-extrabold font-mono text-foreground">
                      {stats.itemsCount}
                    </div>
                    <div className="text-[10px] text-muted-foreground">Items</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-background border border-border">
                    <div className="text-sm font-extrabold font-mono text-primary truncate">
                      {getActiveCurrencySymbol()}{Number(stats.totalTurnover || 0).toLocaleString(getBaseCurrencyMeta().locale)}
                    </div>
                    <div className="text-[10px] text-muted-foreground">Turnover</div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-bold text-foreground">Recommended: Save Safety Backup First</div>
                  <div className="text-[11px] text-muted-foreground">
                    {backupPath
                      ? `Backup saved cleanly to ${backupPath}`
                      : 'Export a local SQLite / .bgs safety backup snapshot before continuing.'}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={backupBusy || isLoading}
                  onClick={() => void handleDownloadSafetyBackup()}
                  className="shrink-0 text-xs font-bold gap-1.5"
                >
                  {backupPath ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Backup Saved
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />{' '}
                      {backupBusy ? 'Saving...' : 'Download Safety Backup (.bgs) First'}
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* STAGE 2: Irreversible Warning + Explicit Consent */}
          {stage === 2 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2">
                <div className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5 text-sm">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Permanent &amp; Irreversible Erasure Warning
                </div>
                <p className="text-xs text-foreground leading-relaxed">
                  Deleting <strong>{stats.companyName}</strong> will permanently erase all{' '}
                  <strong>{stats.invoiceCount} GST invoices</strong>,{' '}
                  <strong>{stats.partiesCount} party/vendor ledgers</strong>,{' '}
                  <strong>{stats.itemsCount} item/stock records</strong>, and all associated local SQLite files on this computer. This action cannot be undone.
                </p>
              </div>

              <label className="p-3.5 rounded-xl border border-border bg-secondary/30 flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 accent-rose-600"
                />
                <span className="text-xs font-semibold text-foreground leading-snug">
                  I understand that all local accounting &amp; GST records for this company will be permanently deleted and cannot be recovered
                </span>
              </label>

              <label className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteCloudData}
                  onChange={(e) => setDeleteCloudData(e.target.checked)}
                  className="mt-0.5 accent-rose-600"
                />
                <span className="text-xs font-semibold text-foreground leading-snug">
                  Also permanently delete this company&apos;s cloud sync folder &amp; Drive backups (prevents re-appearing in Cloud Discovery)
                </span>
              </label>
            </div>
          )}

          {/* STAGE 3: Type CONFIRM + Owner PIN Verification */}
          {stage === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block font-bold text-foreground mb-1">
                  Type exact <code className="text-rose-600 font-mono">CONFIRM</code> to unlock permanent deletion:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={typedConfirm}
                  onChange={(e) => setTypedConfirm(e.target.value)}
                  placeholder="Type CONFIRM"
                  className="w-full h-10 px-3 font-mono text-sm bg-background border border-rose-500/40 rounded-xl text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              {stats.requiresPin && (
                <div>
                  <label className="block font-bold text-foreground mb-1 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-rose-600" />
                    Owner / App Lock PIN Required:
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={ownerPin}
                    onChange={(e) => setOwnerPin(e.target.value)}
                    placeholder="Enter Owner PIN"
                    className="w-full h-10 px-3 font-mono tracking-widest text-sm bg-background border border-border rounded-xl text-foreground"
                  />
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 font-medium">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-secondary/30 border-t border-border flex items-center justify-between gap-2">
          {stage > 1 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setError(null);
                setStage((s) => (s === 3 ? 2 : 1));
              }}
              className="text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              Back
            </Button>
          ) : (
            <Button type="button" size="sm" variant="ghost" onClick={onClose} className="text-xs">
              Cancel
            </Button>
          )}

          {stage === 1 && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setError(null);
                setStage(2);
              }}
              className="text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white"
            >
              Continue to Delete Warning
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          )}

          {stage === 2 && (
            <Button
              type="button"
              size="sm"
              disabled={!consentAccepted}
              onClick={() => {
                setError(null);
                setStage(3);
              }}
              className="text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white"
            >
              Continue to Final Step
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          )}

          {stage === 3 && (
            <Button
              type="button"
              size="sm"
              disabled={
                isLoading ||
                typedConfirm.trim() !== 'CONFIRM' ||
                (stats.requiresPin && ownerPin.trim().length < 4)
              }
              onClick={() => void handleFinalDelete()}
              className="text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              {isLoading ? 'Deleting...' : 'Permanently Delete Company'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
