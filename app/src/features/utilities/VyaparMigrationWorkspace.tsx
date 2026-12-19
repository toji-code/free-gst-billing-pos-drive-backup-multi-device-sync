import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FolderOpen,
  Landmark,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import {
  VypConflictMode,
  VypHistoricalMode,
  VypImportResult,
  VypMigrationSelections,
  VypPreviewSummary,
} from '../../types/migration';
import { useCompanyStore } from '../../store/company.store';
import { useItemStore } from '../../store/item.store';
import { usePartyStore } from '../../store/party.store';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface Props {
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
  step?: 1 | 2 | 3 | 4;
  onStepChange?: (next: 1 | 2 | 3 | 4) => void;
}

export const VyaparMigrationWorkspace: React.FC<Props> = ({
  onFeedback,
  step: propStep,
  onStepChange,
}) => {
  useActiveCurrencySymbol();
  const { activeCompany, fetchCompanies } = useCompanyStore();
  const { loadItems, loadCategories, loadUnits } = useItemStore();
  const { loadParties } = usePartyStore();

  const [localStep, setLocalStep] = useState<1 | 2 | 3 | 4>(1);
  const step = propStep ?? localStep;
  const setStep = onStepChange ?? setLocalStep;
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<VypPreviewSummary | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);

  const [selections, setSelections] = useState<VypMigrationSelections>({
    companyProfile: true,
    parties: true,
    items: true,
    accounts: true,
    historicalTransactions: false,
  });
  const [historicalMode, setHistoricalMode] = useState<VypHistoricalMode>('carry_forward');
  const [conflictMode, setConflictMode] = useState<VypConflictMode>('clean_company');
  const [targetCompanyName, setTargetCompanyName] = useState('');

  const [isMigrating, setIsMigrating] = useState(false);
  const [result, setResult] = useState<VypImportResult | null>(null);

  const handleBrowseVyp = async () => {
    try {
      const dialogRes = await window.api.openFileDialog('vyp');
      if (dialogRes.canceled || dialogRes.filePaths.length === 0) return;
      const filePath = dialogRes.filePaths[0];
      setSelectedPath(filePath);
      setResult(null);
      setInspectError(null);
      setIsInspecting(true);

      const summary = await window.api.inspectVyp(filePath);
      setIsInspecting(false);
      if (summary.isValidVyp) {
        setPreview(summary);
        setTargetCompanyName(
          summary.companyName ? `${summary.companyName} (Migrated)` : 'Migrated Company'
        );
      } else {
        setPreview(null);
        setInspectError(summary.error || 'Selected file is not a valid Vyapar (.vyb / .vyp / .zip) backup.');
      }
    } catch (err: any) {
      setIsInspecting(false);
      setInspectError(err?.message || 'Unable to inspect selected file.');
    }
  };

  const handleRunMigration = async () => {
    if (!selectedPath || !preview) return;
    setIsMigrating(true);
    try {
      const res = await window.api.importVyp({
        vypFilePath: selectedPath,
        targetCompanyName:
          conflictMode === 'clean_company'
            ? targetCompanyName.trim() || `${preview.companyName} (Migrated)`
            : activeCompany?.name || preview.companyName,
        setAsActive: true,
        conflictMode,
        historicalMode,
        selections: {
          ...selections,
          historicalTransactions:
            selections.historicalTransactions || historicalMode === 'full_history',
        },
      });
      setResult(res);
      setStep(4);

      if (res.success) {
        await Promise.all([fetchCompanies(), loadParties(), loadItems(), loadCategories(), loadUnits()]);
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        onFeedback('success', `Successfully migrated data from Vyapar (.vyp) into "${res.companyName}".`);
      } else {
        onFeedback('error', res.error || 'Migration encountered an error.');
      }
    } catch (err: any) {
      onFeedback('error', err?.message || 'Migration failed unexpectedly.');
    } finally {
      setIsMigrating(false);
    }
  };

  const stepLabels = [
    { num: 1, title: '1. Select & Inspect Backup' },
    { num: 2, title: '2. Choose Data Scope' },
    { num: 3, title: '3. Conflict Resolution' },
    { num: 4, title: '4. Execution & Audit' },
  ] as const;

  return (
    <div className="space-y-5">
      {/* 4-Step Progress Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {stepLabels.map((s) => {
          const active = step === s.num;
          const completed = step > s.num || (s.num === 4 && Boolean(result?.success));
          return (
            <button
              key={s.num}
              type="button"
              onClick={() => {
                if (s.num === 1 || (preview && s.num <= 3) || (s.num === 4 && result)) {
                  setStep(s.num);
                }
              }}
              className={`px-3.5 py-2.5 rounded-xl border text-left transition-all flex items-center justify-between ${
                active
                  ? 'border-primary bg-primary/10 text-primary font-bold shadow-xs'
                  : completed
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold'
                    : 'border-border bg-card text-muted-foreground'
              }`}
            >
              <span className="text-xs truncate">{s.title}</span>
              {completed && <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />}
            </button>
          );
        })}
      </div>

      {/* STEP 1: SELECT & INSPECT */}
      {step === 1 && (
        <Card className="border-border/80">
          <CardContent className="p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4">
              <div>
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Database className="w-5 h-5 text-primary" />
                  Read-Only Vyapar (.vyb / .vyp / .zip) Backup Inspector
                </h2>
                <p className="text-xs text-muted-foreground mt-1">
                  Accepts Vyapar <code>.vyb</code> (ZIP), <code>.vyp</code>, and <code>.zip</code> backups in strict read-only mode.
                  Your original backup file is never modified or locked.
                </p>
              </div>
              <Button type="button" onClick={handleBrowseVyp} disabled={isInspecting} className="gap-2">
                {isInspecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
                {selectedPath ? 'Choose Another Backup' : 'Browse .vyb / .vyp File'}
              </Button>
            </div>

            {selectedPath && (
              <div className="px-3.5 py-2 rounded-lg bg-secondary/40 border border-border text-xs font-mono text-muted-foreground break-all">
                Source File: <span className="text-foreground font-semibold">{selectedPath}</span>
              </div>
            )}

            {inspectError && (
              <div className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{inspectError}</span>
              </div>
            )}

            {preview && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="success">Valid Vyapar Backup</Badge>
                      <span className="text-[11px] font-mono text-muted-foreground">
                        {preview.fileSizeBytes >= 1024 * 1024
                          ? `${(preview.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
                          : `${(preview.fileSizeBytes / 1024).toFixed(1)} KB`}
                      </span>
                    </div>
                    <h3 className="text-lg font-extrabold text-foreground mt-1.5">{preview.companyName}</h3>
                    <div className="text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 mt-1">
                      {preview.gstin && (
                        <span>
                          GSTIN: <strong className="font-mono text-foreground">{preview.gstin}</strong>
                        </span>
                      )}
                      {preview.state && <span>State: {preview.state}</span>}
                      {preview.phone && <span>Phone: {preview.phone}</span>}
                      {preview.address && <span>Address: {preview.address}</span>}
                    </div>
                  </div>
                  <Button type="button" onClick={() => setStep(2)} className="gap-2 shrink-0">
                    Next: Select Migration Scope <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl border border-border bg-secondary/20">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Parties (Customers / Vendors)</span>
                      <Users className="w-4 h-4 text-blue-500" />
                    </div>
                    <div className="text-xl font-extrabold font-mono text-foreground mt-1">
                      {preview.totalParties}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1 space-y-0.5">
                      <div>Receivable: {getActiveCurrencySymbol()}{(preview.netReceivableBalance || 0).toLocaleString(getBaseCurrencyMeta().locale)}</div>
                      <div>Payable: {getActiveCurrencySymbol()}{(preview.netPayableBalance || 0).toLocaleString(getBaseCurrencyMeta().locale)}</div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-border bg-secondary/20">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Items &amp; Closing Stock</span>
                      <Package className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div className="text-xl font-extrabold font-mono text-foreground mt-1">
                      {preview.totalItems}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1 space-y-0.5">
                      <div>Stock Qty: {(preview.totalStockQuantity || 0).toLocaleString(getBaseCurrencyMeta().locale)}</div>
                      <div>Value: {getActiveCurrencySymbol()}{(preview.totalStockValue || 0).toLocaleString(getBaseCurrencyMeta().locale)}</div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-border bg-secondary/20">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Bank, Cash &amp; Loan Accounts</span>
                      <Landmark className="w-4 h-4 text-purple-500" />
                    </div>
                    <div className="text-xl font-extrabold font-mono text-foreground mt-1">
                      {preview.totalBankAccounts + (preview.totalLoanAccounts || 0)}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1">
                      Banks: {preview.totalBankAccounts} • Loans: {preview.totalLoanAccounts || 0} • Cheques:{' '}
                      {preview.totalCheques || 0}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-border bg-secondary/20">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Vouchers &amp; History</span>
                      <FileSpreadsheet className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="text-xl font-extrabold font-mono text-foreground mt-1">
                      {preview.totalTransactions}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1">
                      Sale Invoices: {preview.totalInvoices} • Settings: {preview.totalSettings}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* STEP 2: SELECT WHAT TO MIGRATE */}
      {step === 2 && preview && (
        <Card className="border-border/80">
          <CardContent className="p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-foreground">Step 2: Choose Entities &amp; Historical Mode</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Select which data groups from <strong>{preview.companyName}</strong> to migrate into your database.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {[
                {
                  key: 'companyProfile' as const,
                  title: 'Company Profile & GSTIN Details',
                  desc: `Firm name, GSTIN (${preview.gstin || 'none'}), address, phone, state & prefixes`,
                },
                {
                  key: 'parties' as const,
                  title: `All Parties (${preview.totalParties}) with Balances`,
                  desc: `Customers (${preview.totalCustomers}) & Suppliers (${preview.totalSuppliers}) with closing balances`,
                },
                {
                  key: 'items' as const,
                  title: `All Items (${preview.totalItems}), Units, HSN & Stock`,
                  desc: `Syncs quantities (${preview.totalStockQuantity || 0}) atomically into multi-warehouse store_stock`,
                },
                {
                  key: 'accounts' as const,
                  title: `Bank (${preview.totalBankAccounts}), Loan (${preview.totalLoanAccounts || 0}) & Cheque Registers`,
                  desc: 'Imports bank accounts, current balances, loan ledgers & pending cheques',
                },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className={`p-3.5 rounded-xl border cursor-pointer flex items-start gap-3 transition-colors ${
                    selections[opt.key]
                      ? 'border-primary bg-primary/5'
                      : 'border-border bg-card hover:bg-secondary/30'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selections[opt.key]}
                    onChange={(e) =>
                      setSelections((prev) => ({ ...prev, [opt.key]: e.target.checked }))
                    }
                    className="mt-0.5 rounded border-border text-primary"
                  />
                  <div>
                    <div className="text-xs font-bold text-foreground">{opt.title}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            <div className="p-4 rounded-xl border border-border bg-secondary/20 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Historical Invoices, Bills &amp; Vouchers Strategy ({preview.totalTransactions} Vouchers)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setHistoricalMode('carry_forward');
                    setSelections((p) => ({ ...p, historicalTransactions: false }));
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    historicalMode === 'carry_forward'
                      ? 'border-emerald-600 bg-emerald-500/10 ring-1 ring-emerald-500/40'
                      : 'border-border bg-card hover:bg-secondary/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground">
                      Carry-Forward Balances Only (Recommended)
                    </span>
                    <Badge variant="success" className="text-[10px]">
                      Clean Cutover
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Imports Party closing balances as Opening Balances, current Stock Qty into your godown, and active Bank/Loan balances. Zero old voucher clutter.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setHistoricalMode('full_history');
                    setSelections((p) => ({ ...p, historicalTransactions: true }));
                  }}
                  className={`p-3.5 rounded-xl border text-left transition-all ${
                    historicalMode === 'full_history'
                      ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                      : 'border-border bg-card hover:bg-secondary/40'
                  }`}
                >
                  <div className="text-xs font-bold text-foreground">
                    Import Full Historical Transactions ({preview.totalTransactions} Vouchers)
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Migrates historical Sale Invoices, Purchase Bills, Payment receipts &amp; line-item records for full lookback reports.
                  </p>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button type="button" onClick={() => setStep(3)} className="gap-2">
                Next: Conflict Resolution <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* STEP 3: CONFLICT RESOLUTION */}
      {step === 3 && preview && (
        <Card className="border-border/80">
          <CardContent className="p-6 space-y-5">
            <div>
              <h2 className="text-base font-bold text-foreground">Step 3: Target Company &amp; Conflict Resolution</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Choose whether to create a dedicated clean company database or merge into{' '}
                <strong>{activeCompany?.name || 'Active Company'}</strong>.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {[
                {
                  id: 'clean_company' as const,
                  title: 'Import into Clean Company',
                  badge: 'Safest Isolation',
                  desc: 'Creates a brand new isolated company SQLite file populated directly from the .vyp backup.',
                },
                {
                  id: 'skip' as const,
                  title: 'Skip Existing Matches',
                  badge: 'Active Company',
                  desc: `Adds only new Parties, Items & Accounts into "${activeCompany?.name || 'current company'}"; keeps existing records untouched.`,
                },
                {
                  id: 'update' as const,
                  title: 'Update Existing & Add New',
                  badge: 'Overwrite Balances',
                  desc: `Updates matching Parties, Item rates & stock deltas inside "${activeCompany?.name || 'current company'}" and inserts missing records.`,
                },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setConflictMode(m.id)}
                  className={`p-4 rounded-xl border text-left transition-all space-y-1.5 ${
                    conflictMode === m.id
                      ? 'border-primary bg-primary/10 ring-1 ring-primary'
                      : 'border-border bg-card hover:bg-secondary/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-foreground">{m.title}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {m.badge}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{m.desc}</p>
                </button>
              ))}
            </div>

            {conflictMode === 'clean_company' && (
              <div className="max-w-md space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-primary" />
                  New Target Company Name
                </label>
                <Input
                  value={targetCompanyName}
                  onChange={(e) => setTargetCompanyName(e.target.value)}
                  placeholder="Enter migrated company name..."
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button
                type="button"
                onClick={handleRunMigration}
                disabled={isMigrating}
                className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {isMigrating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Running Atomic Migration...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" /> Execute Atomic Migration
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* STEP 4: EXECUTION & VERIFICATION REPORT */}
      {step === 4 && result && (
        <Card className="border-border/80">
          <CardContent className="p-6 space-y-5">
            <div
              className={`p-4 rounded-xl border flex items-center justify-between gap-3 ${
                result.success
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              <div className="flex items-center gap-3">
                {result.success ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 shrink-0" />
                ) : (
                  <AlertCircle className="w-6 h-6 text-rose-500 shrink-0" />
                )}
                <div>
                  <div className="text-sm font-extrabold">
                    {result.success
                      ? `Migration Completed into "${result.companyName}"`
                      : `Migration Failed: ${result.error || 'Unknown error'}`}
                  </div>
                  <div className="text-xs opacity-90 mt-0.5">
                    Atomic SQLite transaction finished, multi-warehouse store_stock reconciled, and Activity Log recorded.
                  </div>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => {
                  setStep(1);
                  setResult(null);
                }}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Migrate Another File
              </Button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
              {[
                { label: 'Parties Imported', val: result.importedStats.parties },
                { label: 'Items Imported', val: result.importedStats.items },
                { label: 'Bank & Loan Accts', val: result.importedStats.bankAccounts + (result.importedStats.loans || 0) },
                { label: 'Vouchers Migrated', val: result.importedStats.transactions },
                {
                  label: 'Updated / Skipped',
                  val: `${result.importedStats.updatedCount || 0} / ${result.importedStats.skippedCount || 0}`,
                },
              ].map((stat) => (
                <div key={stat.label} className="p-3 rounded-xl border border-border bg-secondary/20">
                  <div className="text-[11px] text-muted-foreground">{stat.label}</div>
                  <div className="text-lg font-extrabold font-mono text-foreground mt-1">{stat.val}</div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Post-Migration Reconciliation Audit
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {Object.values(result.reconciliation.audits).map((audit) => (
                  <div
                    key={audit.name}
                    className="p-3 rounded-lg border border-border bg-card flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-foreground">{audit.name}</div>
                      {audit.message && <div className="text-[11px] text-muted-foreground">{audit.message}</div>}
                    </div>
                    <Badge variant={audit.passed ? 'success' : 'outline'}>
                      {audit.passed ? 'Verified' : 'Checked'}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
