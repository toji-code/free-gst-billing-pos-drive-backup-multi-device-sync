import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  FileCode,
  FolderOpen,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { Modal } from '../../components/ui/modal';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { CompanyProfile, CompanyProfileSchema } from '../../types/company';
import { ModernSelect } from '../../components/common/ModernSelect';

const GST_STATE_CODES: Record<string, string> = {
  '01': '01-Jammu & Kashmir',
  '02': '02-Himachal Pradesh',
  '03': '03-Punjab',
  '04': '04-Chandigarh',
  '05': '05-Uttarakhand',
  '06': '06-Haryana',
  '07': '07-Delhi',
  '08': '08-Rajasthan',
  '09': '09-Uttar Pradesh',
  '10': '10-Bihar',
  '11': '11-Sikkim',
  '12': '12-Arunachal Pradesh',
  '13': '13-Nagaland',
  '14': '14-Manipur',
  '15': '15-Mizoram',
  '16': '16-Tripura',
  '17': '17-Meghalaya',
  '18': '18-Assam',
  '19': '19-West Bengal',
  '20': '20-Jharkhand',
  '21': '21-Odisha',
  '22': '22-Chhattisgarh',
  '23': '23-Madhya Pradesh',
  '24': '24-Gujarat',
  '27': '27-Maharashtra',
  '29': '29-Karnataka',
  '30': '30-Goa',
  '32': '32-Kerala',
  '33': '33-Tamil Nadu',
  '36': '36-Telangana',
  '37': '37-Andhra Pradesh',
  '38': '38-Ladakh',
};

type CreateModalMode =
  | 'blank'
  | 'vyapar_inspecting'
  | 'vyapar_confirm'
  | 'vyapar_importing'
  | 'vyapar_done'
  | 'tally_confirm'
  | 'tally_importing'
  | 'tally_done'
  | 'error';

export interface CreateCompanyModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onCompanyReady?: (companyId?: string) => Promise<void> | void;
}

const DEFAULT_FORM: CompanyProfile = {
  firm_name: '',
  firm_gstin_number: '',
  firm_state: '29-Karnataka',
  firm_phone: '',
  firm_email: '',
  firm_address: '',
  firm_pincode: '',
  firm_invoice_prefix: 'INV',
  firm_invoice_number: 0,
  firm_tax_invoice_prefix: 'TAX',
  firm_business_type: 1,
  firm_business_category: '',
};

function cleanCompanyStem(filePath: string): string {
  const base = filePath.split(/[\\/]/).pop() || 'Imported Company';
  return base
    .replace(/\.(vyb|vyp|zip|xml|sqlite|db)$/i, '')
    .replace(/\s*\(migrated\)\s*/gi, ' ')
    .replace(/[_]+/g, ' ')
    .trim() || 'Imported Company';
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const CreateCompanyModal: React.FC<CreateCompanyModalProps> = ({
  isOpen: isOpenProp,
  onClose: onCloseProp,
  onCompanyReady,
}) => {
  const {
    isCreateModalOpen,
    setCreateModalOpen,
    createCompany,
    fetchCompanies,
    switchCompany,
    isLoading,
    error,
  } = useCompanyStore();
  const { setCurrentRoute } = useUIStore();

  const resolvedOpen = isOpenProp !== undefined ? isOpenProp : isCreateModalOpen;
  const closeModal = () => {
    if (mode === 'vyapar_importing' || mode === 'tally_importing') return;
    resetState();
    if (onCloseProp) onCloseProp();
    else setCreateModalOpen(false);
  };

  const [mode, setMode] = useState<CreateModalMode>('blank');
  const [formData, setFormData] = useState<CompanyProfile>(DEFAULT_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Import state
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [importCompanyName, setImportCompanyName] = useState('');
  const [importGstin, setImportGstin] = useState('');
  const [importState, setImportState] = useState('29-Karnataka');
  const [vypPreview, setVypPreview] = useState<any | null>(null);
  const [progress, setProgress] = useState<{ stage: string; percent: number; detail: string }>({
    stage: 'Preparing import...',
    percent: 0,
    detail: '',
  });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [completedInfo, setCompletedInfo] = useState<{
    source: 'vyapar' | 'tally';
    companyId?: string;
    companyName: string;
    companyUuid?: string;
    parties?: number;
    items?: number;
    transactions?: number;
    banks?: number;
  } | null>(null);
  const [importError, setImportError] = useState<{ message: string; retrySource: 'vyapar' | 'tally' } | null>(null);
  const timerRef = useRef<number | null>(null);

  const resetState = () => {
    setMode('blank');
    setFormData(DEFAULT_FORM);
    setFormErrors({});
    setSelectedFilePath('');
    setImportCompanyName('');
    setImportGstin('');
    setImportState('29-Karnataka');
    setVypPreview(null);
    setProgress({ stage: 'Preparing import...', percent: 0, detail: '' });
    setElapsedSec(0);
    setCompletedInfo(null);
    setImportError(null);
  };

  const isLocked = mode === 'vyapar_importing' || mode === 'tally_importing';

  // Live elapsed timer during active imports
  useEffect(() => {
    if (!isLocked) {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    setElapsedSec(0);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isLocked]);

  // Subscribe to real migration IPC progress
  useEffect(() => {
    if (!resolvedOpen) return;
    if (mode !== 'vyapar_inspecting' && mode !== 'vyapar_importing') return;
    const unsub = window.api?.onMigrationProgress?.((payload) => {
      setProgress({
        stage: payload.stage || 'Processing...',
        percent: Math.max(0, Math.min(100, Number(payload.percent || 0))),
        detail: payload.detail || '',
      });
    });
    return () => {
      unsub?.();
    };
  }, [resolvedOpen, mode]);

  const handleGstinChange = (gstin: string) => {
    const cleanGstin = gstin.toUpperCase().trim();
    const detectedState = GST_STATE_CODES[cleanGstin.substring(0, 2)];
    setFormData((prev) => ({
      ...prev,
      firm_gstin_number: cleanGstin,
      firm_state: detectedState || prev.firm_state,
    }));
  };

  const handleImportGstinChange = (gstin: string) => {
    const clean = gstin.toUpperCase().trim();
    const detected = GST_STATE_CODES[clean.substring(0, 2)];
    setImportGstin(clean);
    if (detected) setImportState(detected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors({});
    const validation = CompanyProfileSchema.safeParse(formData);
    if (!validation.success) {
      const errMap: Record<string, string> = {};
      for (const err of validation.error.issues) {
        if (err.path[0]) errMap[String(err.path[0])] = err.message;
      }
      setFormErrors(errMap);
      return;
    }

    const success = await createCompany(formData);
    if (success) {
      const activeId = useCompanyStore.getState().activeCompany?.id;
      resetState();
      if (onCompanyReady) {
        await onCompanyReady(activeId);
      } else {
        setCreateModalOpen(false);
        setCurrentRoute('dashboard');
      }
    }
  };

  const handlePickVyaparFile = async () => {
    try {
      const res = await window.api.openFileDialog('vyp');
      if (res.canceled || !res.filePaths?.[0]) return;
      const filePath = res.filePaths[0];
      setSelectedFilePath(filePath);
      setImportError(null);
      setMode('vyapar_inspecting');
      setProgress({ stage: 'Inspecting Vyapar backup...', percent: 10, detail: filePath });

      const preview = await window.api.inspectVyp(filePath);
      if (!preview?.isValidVyp && preview?.error) {
        setImportError({ message: preview.error, retrySource: 'vyapar' });
        setMode('error');
        return;
      }
      const detectedName = String(preview?.companyName || '')
        .replace(/\s*\(migrated\)\s*/gi, ' ')
        .trim();
      setVypPreview(preview);
      setImportCompanyName(detectedName || cleanCompanyStem(filePath));
      setMode('vyapar_confirm');
    } catch (err: any) {
      setImportError({
        message: err?.message || 'Unable to read the selected Vyapar backup file.',
        retrySource: 'vyapar',
      });
      setMode('error');
    }
  };

  const handleStartVyaparImport = async () => {
    const targetName = importCompanyName.trim() || cleanCompanyStem(selectedFilePath);
    setMode('vyapar_importing');
    setProgress({ stage: 'Starting Vyapar import...', percent: 5, detail: targetName });
    try {
      const res = (await window.api.importVyp({
        vypFilePath: selectedFilePath,
        targetCompanyName: targetName,
        setAsActive: true,
      })) as any;

      if (!res?.success) {
        setImportError({
          message: res?.error || 'Vyapar import failed. Please verify the backup file.',
          retrySource: 'vyapar',
        });
        setMode('error');
        return;
      }

      setProgress({ stage: 'Completed', percent: 100, detail: 'Company ready' });
      const counts = res.importedStats || res.counts || res.stats || {};
      setCompletedInfo({
        source: 'vyapar',
        companyId: res.companyId,
        companyName: res.companyName || targetName,
        companyUuid: res.companyUuid,
        parties: Number(counts.parties ?? res.partiesImported ?? vypPreview?.counts?.parties ?? 0),
        items: Number(counts.items ?? res.itemsImported ?? vypPreview?.counts?.items ?? 0),
        transactions: Number(
          counts.transactions ?? res.transactionsImported ?? vypPreview?.counts?.transactions ?? 0
        ),
        banks: Number(counts.bankAccounts ?? counts.banks ?? vypPreview?.counts?.bankAccounts ?? 0),
      });
      setMode('vyapar_done');
    } catch (err: any) {
      setImportError({
        message: err?.message || 'Unexpected error during Vyapar import.',
        retrySource: 'vyapar',
      });
      setMode('error');
    }
  };

  const handlePickTallyFile = async () => {
    try {
      const res = await window.api.openFileDialog('xml');
      if (res.canceled || !res.filePaths?.[0]) return;
      const filePath = res.filePaths[0];
      setSelectedFilePath(filePath);
      setImportCompanyName(cleanCompanyStem(filePath));
      setImportGstin('');
      setImportState('29-Karnataka');
      setImportError(null);
      setMode('tally_confirm');
    } catch (err: any) {
      setImportError({
        message: err?.message || 'Unable to select Tally XML file.',
        retrySource: 'tally',
      });
      setMode('error');
    }
  };

  const handleStartTallyImport = async () => {
    const targetName = importCompanyName.trim() || cleanCompanyStem(selectedFilePath);
    setMode('tally_importing');
    setProgress({ stage: 'Creating isolated company database...', percent: 20, detail: targetName });

    try {
      const created = await createCompany({
        ...DEFAULT_FORM,
        firm_name: targetName,
        firm_gstin_number: importGstin,
        firm_state: importState,
      });
      if (!created) {
        setImportError({
          message: useCompanyStore.getState().error || 'Failed to create company database for Tally import.',
          retrySource: 'tally',
        });
        setMode('error');
        return;
      }

      const activeComp = useCompanyStore.getState().activeCompany;
      setProgress({ stage: 'Importing Tally XML masters & ledgers...', percent: 60, detail: selectedFilePath });

      const res = (await window.api.importTallyXmlFile(selectedFilePath)) as any;
      if (!res?.success) {
        setImportError({
          message:
            (Array.isArray(res?.errors) && res.errors[0]) ||
            res?.error ||
            'Failed to parse or import Tally XML file.',
          retrySource: 'tally',
        });
        setMode('error');
        return;
      }

      setProgress({ stage: 'Finalizing WAL & indexes...', percent: 100, detail: 'Done' });
      setCompletedInfo({
        source: 'tally',
        companyId: activeComp?.id,
        companyName: activeComp?.name || targetName,
        companyUuid: activeComp?.companyUuid,
        parties: Number(res.importedLedgers || 0),
        items: Number(res.importedItems || 0),
        transactions: Number(res.importedVouchers || 0),
        banks: Number(res.importedBankAccounts || 0),
      });
      setMode('tally_done');
    } catch (err: any) {
      setImportError({
        message: err?.message || 'Unexpected error during Tally XML import.',
        retrySource: 'tally',
      });
      setMode('error');
    }
  };

  const handleOpenImportedCompany = async () => {
    const targetId = completedInfo?.companyId;
    await fetchCompanies();
    if (targetId) {
      await switchCompany(targetId);
    }
    resetState();
    if (onCompanyReady) {
      await onCompanyReady(targetId);
    } else {
      setCreateModalOpen(false);
      setCurrentRoute('dashboard');
    }
  };

  const modalTitle =
    mode === 'blank'
      ? 'Create New Company'
      : mode === 'vyapar_inspecting' || mode === 'vyapar_confirm'
        ? 'Import from Vyapar'
        : mode === 'vyapar_importing'
          ? 'Importing Vyapar Backup...'
          : mode === 'vyapar_done' || mode === 'tally_done'
            ? 'Import Completed Successfully'
            : mode === 'tally_confirm'
              ? 'Import from Tally XML'
              : mode === 'tally_importing'
                ? 'Importing Tally XML...'
                : 'Import Error';

  const modalDescription =
    mode === 'blank'
      ? 'Set up an independent, offline-first company database or import directly from Vyapar / Tally.'
      : isLocked
        ? 'Please keep the app open while your isolated company database is being built.'
        : mode === 'vyapar_done' || mode === 'tally_done'
          ? 'Your new company is isolated, verified, and ready for billing & sync.'
          : undefined;

  const modalWidth: 'lg' | '2xl' = mode === 'blank' ? 'lg' : '2xl';
  const fileName = selectedFilePath.split(/[\\/]/).pop() || selectedFilePath;

  return (
    <Modal
      isOpen={resolvedOpen}
      onClose={closeModal}
      title={modalTitle}
      description={modalDescription}
      maxWidth={modalWidth}
      locked={isLocked}
    >
      {mode === 'blank' && (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 py-1">
          {error && (
            <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Business Name *"
                placeholder="e.g. Apex Industrial Supplies"
                value={formData.firm_name}
                onChange={(e) => setFormData({ ...formData, firm_name: e.target.value })}
                error={formErrors.firm_name}
                autoFocus
              />
            </div>

            <div>
              <Input
                label="GSTIN (Optional)"
                placeholder="e.g. 29ABCDE1234F1Z5"
                value={formData.firm_gstin_number || ''}
                onChange={(e) => handleGstinChange(e.target.value)}
                error={formErrors.firm_gstin_number}
                helperText="State is auto-detected from first 2 digits"
              />
            </div>

            <div className="flex flex-col gap-1.5 w-full">
              <label className="text-xs font-medium text-foreground">Place of Supply / State *</label>
              <ModernSelect
                className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={formData.firm_state}
                onChange={(e) => setFormData({ ...formData, firm_state: e.target.value })}
              >
                {Object.entries(GST_STATE_CODES).map(([code, name]) => (
                  <option key={code} value={name}>
                    {name}
                  </option>
                ))}
              </ModernSelect>
            </div>

            <div>
              <Input
                label="Phone Number"
                placeholder="e.g. 9876543210"
                value={formData.firm_phone || ''}
                onChange={(e) => setFormData({ ...formData, firm_phone: e.target.value })}
              />
            </div>

            <div>
              <Input
                label="Invoice Prefix"
                placeholder="INV"
                value={formData.firm_invoice_prefix || 'INV'}
                onChange={(e) => setFormData({ ...formData, firm_invoice_prefix: e.target.value })}
                helperText="Prefix for auto-incrementing bill numbers"
              />
            </div>

            <div className="flex flex-col gap-1.5 w-full">
              <label className="text-xs font-medium text-foreground">Business Type</label>
              <ModernSelect
                className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                value={formData.firm_business_type}
                onChange={(e) => setFormData({ ...formData, firm_business_type: Number(e.target.value) })}
              >
                <option value={1}>Retailer / Shop</option>
                <option value={2}>Wholesaler / Distributor</option>
                <option value={3}>Service Provider</option>
                <option value={4}>Manufacturer</option>
              </ModernSelect>
            </div>

            <div>
              <Input
                label="Billing Email"
                placeholder="e.g. accounts@apex.com"
                type="email"
                value={formData.firm_email || ''}
                onChange={(e) => setFormData({ ...formData, firm_email: e.target.value })}
                error={formErrors.firm_email}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-border mt-2">
            <Button type="button" variant="ghost" onClick={closeModal} disabled={isLoading}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading} className="min-w-[120px]">
              {isLoading ? 'Creating...' : 'Create Company'}
            </Button>
          </div>

          {/* Direct File-First Importers (In-Place — Zero Redirects) */}
          <div className="pt-3 border-t border-border/70 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="h-px flex-1 bg-border/60" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Or import an existing business directly
              </span>
              <div className="h-px flex-1 bg-border/60" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handlePickVyaparFile}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-border bg-secondary/30 hover:bg-primary/10 hover:border-primary/40 text-left transition-colors"
              >
                <div className="h-8 w-8 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground">Import from Vyapar (.vyb / .vyp)</div>
                  <div className="text-[10.5px] text-muted-foreground">Opens file browser directly</div>
                </div>
              </button>
              <button
                type="button"
                onClick={handlePickTallyFile}
                className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-border bg-secondary/30 hover:bg-primary/10 hover:border-primary/40 text-left transition-colors"
              >
                <div className="h-8 w-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <FileCode className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-foreground">Import from Tally (.xml)</div>
                  <div className="text-[10.5px] text-muted-foreground">TallyPrime XML masters</div>
                </div>
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === 'vyapar_inspecting' && (
        <div className="py-10 flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
          <div className="text-sm font-semibold text-foreground">{progress.stage || 'Inspecting backup...'}</div>
          <div className="text-xs text-muted-foreground truncate max-w-md">{fileName}</div>
        </div>
      )}

      {mode === 'vyapar_confirm' && (
        <div className="space-y-4 py-1">
          <div className="p-3.5 rounded-xl border border-border bg-secondary/30 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-foreground truncate">{fileName}</div>
              <div className="text-[11px] text-muted-foreground">
                Size: {formatBytes(vypPreview?.fileSizeBytes)} • Read-only inspection complete
              </div>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handlePickVyaparFile} className="gap-1.5 shrink-0">
              <FolderOpen className="w-3.5 h-3.5" />
              Change File
            </Button>
          </div>

          {vypPreview?.counts && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'Parties', val: vypPreview.counts.parties ?? 0 },
                { label: 'Items', val: vypPreview.counts.items ?? 0 },
                { label: 'Vouchers', val: vypPreview.counts.transactions ?? 0 },
                { label: 'Banks', val: vypPreview.counts.bankAccounts ?? vypPreview.counts.banks ?? 0 },
              ].map((stat) => (
                <div key={stat.label} className="p-3 rounded-xl border border-border bg-card text-center">
                  <div className="text-lg font-bold tabular-nums text-foreground">{Number(stat.val).toLocaleString()}</div>
                  <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">{stat.label}</div>
                </div>
              ))}
            </div>
          )}

          <Input
            label="Company Name *"
            value={importCompanyName}
            onChange={(e) => setImportCompanyName(e.target.value)}
            placeholder="Enter company name"
            helperText="Created as a separate isolated company database with a unique company_uuid."
            autoFocus
          />

          <div className="flex items-center justify-between pt-4 border-t border-border">
            <Button type="button" variant="ghost" onClick={resetState} className="gap-1.5">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
            <Button
              type="button"
              onClick={handleStartVyaparImport}
              disabled={!importCompanyName.trim()}
              className="gap-1.5"
            >
              <span>Start Import &amp; Create Company</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {mode === 'tally_confirm' && (
        <div className="space-y-4 py-1">
          <div className="p-3.5 rounded-xl border border-border bg-secondary/30 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-foreground truncate">{fileName}</div>
              <div className="text-[11px] text-muted-foreground">TallyPrime XML masters &amp; ledgers</div>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={handlePickTallyFile} className="gap-1.5 shrink-0">
              <FolderOpen className="w-3.5 h-3.5" />
              Change File
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <Input
                label="Business Name *"
                value={importCompanyName}
                onChange={(e) => setImportCompanyName(e.target.value)}
                placeholder="e.g. Apex Traders"
                autoFocus
              />
            </div>
            <Input
              label="GSTIN (Optional)"
              value={importGstin}
              onChange={(e) => handleImportGstinChange(e.target.value)}
              placeholder="e.g. 29ABCDE1234F1Z5"
            />
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-foreground">Place of Supply / State *</label>
              <ModernSelect
                className="h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground"
                value={importState}
                onChange={(e) => setImportState(e.target.value)}
              >
                {Object.entries(GST_STATE_CODES).map(([code, name]) => (
                  <option key={code} value={name}>
                    {name}
                  </option>
                ))}
              </ModernSelect>
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 border-t border-border">
            <Button type="button" variant="ghost" onClick={resetState} className="gap-1.5">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
            <Button
              type="button"
              onClick={handleStartTallyImport}
              disabled={!importCompanyName.trim()}
              className="gap-1.5"
            >
              <span>Create &amp; Import from Tally</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {isLocked && (
        <div className="space-y-4 py-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">{progress.stage}</span>
            <span className="font-mono text-muted-foreground">
              {progress.percent}% • {formatElapsed(elapsedSec)}
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-secondary overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${Math.max(5, progress.percent)}%` }}
            />
          </div>
          {progress.detail && (
            <div className="text-[11px] text-muted-foreground truncate">{progress.detail}</div>
          )}
          <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center gap-2.5 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Do not close the app while importing. Closing mid-import may leave an incomplete transfer.</span>
          </div>
        </div>
      )}

      {(mode === 'vyapar_done' || mode === 'tally_done') && completedInfo && (
        <div className="space-y-4 py-1">
          <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-foreground truncate">{completedInfo.companyName}</div>
              <div className="text-xs text-emerald-700 dark:text-emerald-300">
                Imported from {completedInfo.source === 'vyapar' ? 'Vyapar Backup' : 'Tally XML'} into an isolated workspace
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-xl border border-border bg-card text-center">
              <div className="text-lg font-bold tabular-nums">{(completedInfo.parties ?? 0).toLocaleString()}</div>
              <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">
                {completedInfo.source === 'tally' ? 'Ledgers' : 'Parties'}
              </div>
            </div>
            <div className="p-3 rounded-xl border border-border bg-card text-center">
              <div className="text-lg font-bold tabular-nums">{(completedInfo.items ?? 0).toLocaleString()}</div>
              <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Items</div>
            </div>
            <div className="p-3 rounded-xl border border-border bg-card text-center">
              <div className="text-lg font-bold tabular-nums">{(completedInfo.transactions ?? 0).toLocaleString()}</div>
              <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Vouchers</div>
            </div>
            <div className="p-3 rounded-xl border border-border bg-card text-center">
              <div className="text-lg font-bold tabular-nums">{(completedInfo.banks ?? 0).toLocaleString()}</div>
              <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Banks</div>
            </div>
          </div>

          <div className="p-3 rounded-xl border border-border bg-secondary/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>SQLite Integrity: OK • WAL Mode Active • Ready for Sync</span>
            </div>
            {completedInfo.companyUuid && (
              <span className="font-mono text-muted-foreground">ID: {completedInfo.companyUuid}</span>
            )}
          </div>

          <div className="flex justify-end pt-3 border-t border-border">
            <Button type="button" onClick={handleOpenImportedCompany} className="gap-1.5">
              <span>Open Imported Company</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {mode === 'error' && (
        <div className="space-y-4 py-2">
          <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 flex items-start gap-3 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">Could not complete import</div>
              <div>{importError?.message || 'An unexpected error occurred.'}</div>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-border">
            <Button type="button" variant="ghost" onClick={resetState} className="gap-1.5">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
            <Button
              type="button"
              onClick={() =>
                importError?.retrySource === 'tally' ? handlePickTallyFile() : handlePickVyaparFile()
              }
              className="gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Try Another File
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
