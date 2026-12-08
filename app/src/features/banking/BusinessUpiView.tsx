import React, { useEffect, useMemo, useState } from 'react';
import {
  QrCode,
  Plus,
  Edit2,
  Trash2,
  Star,
  CheckCircle2,
  Copy,
  Check,
  Landmark,
  Search,
  X,
  AlertTriangle,
  Printer,
  Download,
  FileText,
  Link2Off,
  Power,
  XCircle,
} from 'lucide-react';
import { useBankingStore } from '../../store/banking.store';
import { usePrintStore } from '../../store/print.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { BusinessUpiId, BankAccount, UPI_VPA_REGEX } from '../../types/banking';
import { UpiQrCode } from '../../components/common/UpiQrCode';
import { generateQrDataUrl, generateUpiUrl } from '../../utils/upi-qr';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

function maskLast4(accNo?: string | null): string {
  const clean = (accNo || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return clean;
  return `•••• ${clean.slice(-4)}`;
}

function formatBankLinkLabel(
  upi: Pick<BusinessUpiId, 'bank_account_id' | 'bank_account_name' | 'bank_name' | 'bank_account_number'>,
  bankAccounts: BankAccount[]
): string | null {
  if (!upi.bank_account_id) return null;
  const liveBank = bankAccounts.find((b) => b.account_id === upi.bank_account_id);
  const name = liveBank?.bank_name || liveBank?.account_name || upi.bank_name || upi.bank_account_name || 'Bank';
  const masked = maskLast4(liveBank?.account_number || upi.bank_account_number);
  return masked ? `${name} (${masked})` : name;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildQrStandHtml(opts: {
  payeeName: string;
  upiId: string;
  label: string;
  bankLabel: string | null;
  qrDataUrl: string;
  amount?: number;
  note?: string;
}): string {
  const amtHtml =
    opts.amount && opts.amount > 0
      ? `<div style="margin:10px auto 0;display:inline-block;padding:6px 16px;border-radius:999px;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;font-size:18px;font-weight:800;">Pay ${getActiveCurrencySymbol()}${opts.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}</div>`
      : '';
  const noteHtml = opts.note
    ? `<div style="margin-top:6px;font-size:12px;color:#475569;">Ref: ${escapeHtml(opts.note)}</div>`
    : '';
  const bankHtml = opts.bankLabel
    ? `<div style="margin-top:10px;font-size:11px;color:#0369a1;background:#f0f9ff;border:1px solid #bae6fd;display:inline-block;padding:4px 10px;border-radius:999px;">Settled to ${escapeHtml(opts.bankLabel)}</div>`
    : `<div style="margin-top:10px;font-size:11px;color:#64748b;background:#f8fafc;border:1px solid #e2e8f0;display:inline-block;padding:4px 10px;border-radius:999px;">Standalone Business UPI</div>`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>UPI QR Stand - ${escapeHtml(opts.upiId)}</title>
  <style>
    @page { size: A5 portrait; margin: 12mm; }
    body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; background: #ffffff; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 92vh; }
    .stand { width: 340px; border: 2px solid #e2e8f0; border-radius: 22px; padding: 26px 22px; text-align: center; box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08); }
    .badge { display: inline-block; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #4338ca; background: #eef2ff; padding: 4px 12px; border-radius: 999px; margin-bottom: 10px; }
    .payee { font-size: 20px; font-weight: 800; margin: 0; color: #0f172a; }
    .label { font-size: 12px; color: #64748b; margin-top: 3px; }
    .qr-box { margin: 18px auto 14px; width: 230px; height: 230px; padding: 10px; border: 1px solid #e2e8f0; border-radius: 16px; background: #fff; display: flex; align-items: center; justify-content: center; }
    .qr-box img { width: 220px; height: 220px; display: block; }
    .vpa { font-family: Consolas, monospace; font-size: 14px; font-weight: 700; color: #1e293b; background: #f1f5f9; padding: 6px 12px; border-radius: 8px; display: inline-block; }
    .footer { margin-top: 16px; font-size: 11px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
  </style>
</head>
<body>
  <div class="stand">
    <div class="badge">Accepted Here &bull; UPI</div>
    <h1 class="payee">${escapeHtml(opts.payeeName)}</h1>
    <div class="label">${escapeHtml(opts.label)}</div>
    ${amtHtml}
    ${noteHtml}
    <div class="qr-box"><img src="${opts.qrDataUrl}" alt="UPI QR" /></div>
    <div class="vpa">${escapeHtml(opts.upiId)}</div>
    <div>${bankHtml}</div>
    <div class="footer">Scan with GPay, PhonePe, Paytm, BHIM or any UPI App</div>
  </div>
</body>
</html>`;
}

export const BusinessUpiView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    accounts,
    upiIds,
    loadAccounts,
    loadUpiIds,
    createUpiId,
    updateUpiId,
    setPrimaryUpiId,
    deleteUpiId,
  } = useBankingStore();
  const { setBusinessUpi } = usePrintStore();
  const { activeCompany } = useCompanyStore();
  const { upiBankFilterId, setUpiBankFilterId } = useUIStore();

  const bankAccounts = useMemo(
    () => accounts.filter((a) => a.account_id > 1 && a.account_type !== 'CASH' && a.is_active === 1),
    [accounts]
  );

  const initialSnap = useMemo(() => getInitialRouteSnapshot('banking-upi'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LINKED' | 'UNLINKED' | 'INACTIVE'>(() => {
    const sf = initialSnapFilters?.statusFilter;
    return sf === 'LINKED' || sf === 'UNLINKED' || sf === 'INACTIVE' ? sf : 'ALL';
  });

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'banking-upi',
    filters: { searchQuery, statusFilter },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.statusFilter === 'ALL' || f.statusFilter === 'LINKED' || f.statusFilter === 'UNLINKED' || f.statusFilter === 'INACTIVE') {
        setStatusFilter(f.statusFilter);
      }
    },
  });
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Add / Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUpi, setEditingUpi] = useState<BusinessUpiId | null>(null);
  const [formState, setFormState] = useState({
    upi_id: '',
    payee_name: '',
    label: '',
    bank_account_id: '' as string,
    notes: '',
    is_primary: false,
    is_active: true,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Dedicated QR Generator & Preview Modal State
  const [qrModalUpi, setQrModalUpi] = useState<BusinessUpiId | null>(null);
  const [qrMode, setQrMode] = useState<'STATIC' | 'DYNAMIC'>('STATIC');
  const [qrAmount, setQrAmount] = useState<string>('');
  const [qrNote, setQrNote] = useState<string>('');
  const [qrExporting, setQrExporting] = useState(false);

  useOverlayFocusRestore(Boolean(isModalOpen || qrModalUpi), captureForOverlay, restoreAfterOverlay);
  useEscapeKeyDismiss(isModalOpen, () => setIsModalOpen(false));
  useEscapeKeyDismiss(Boolean(qrModalUpi), () => setQrModalUpi(null));

  const isUpiBridgeReady =
    typeof window !== 'undefined' &&
    Boolean((window as any).api) &&
    typeof (window as any).api.createBusinessUpiId === 'function';

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3500);
  };

  useEffect(() => {
    loadAccounts();
    loadUpiIds();
  }, [loadAccounts, loadUpiIds]);

  useEffect(() => {
    const onChanged = () => {
      loadAccounts();
      loadUpiIds();
    };
    window.addEventListener('bgs:data-changed', onChanged);
    return () => window.removeEventListener('bgs:data-changed', onChanged);
  }, [loadAccounts, loadUpiIds]);

  // Keep PrintStore in sync with whichever UPI handle is active primary
  const primaryUpi = useMemo(
    () => upiIds.find((u) => u.is_primary && u.is_active) || upiIds.find((u) => u.is_active) || null,
    [upiIds]
  );

  useEffect(() => {
    if (primaryUpi) {
      void setBusinessUpi(primaryUpi.upi_id, primaryUpi.payee_name);
    } else if (upiIds.length === 0) {
      void setBusinessUpi('', '');
    }
  }, [primaryUpi?.id, primaryUpi?.upi_id, primaryUpi?.payee_name, upiIds.length, setBusinessUpi]);

  const filteredUpiIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return upiIds.filter((u) => {
      if (upiBankFilterId !== null && u.bank_account_id !== upiBankFilterId) return false;
      if (statusFilter === 'LINKED' && !u.bank_account_id) return false;
      if (statusFilter === 'UNLINKED' && Boolean(u.bank_account_id)) return false;
      if (statusFilter === 'INACTIVE' && u.is_active) return false;

      if (!q) return true;
      const bankLabel = (formatBankLinkLabel(u, bankAccounts) || '').toLowerCase();
      return (
        u.upi_id.toLowerCase().includes(q) ||
        u.payee_name.toLowerCase().includes(q) ||
        u.label.toLowerCase().includes(q) ||
        bankLabel.includes(q)
      );
    });
  }, [upiIds, upiBankFilterId, statusFilter, searchQuery, bankAccounts]);

  const counts = useMemo(() => {
    const total = upiIds.length;
    const active = upiIds.filter((u) => u.is_active).length;
    const linked = upiIds.filter((u) => Boolean(u.bank_account_id)).length;
    const unlinked = total - linked;
    return { total, active, linked, unlinked };
  }, [upiIds]);

  const activeFilterBank = useMemo(
    () => (upiBankFilterId !== null ? bankAccounts.find((b) => b.account_id === upiBankFilterId) || null : null),
    [upiBankFilterId, bankAccounts]
  );

  const openAddModal = () => {
    setEditingUpi(null);
    setFormError(null);
    setFormState({
      upi_id: '',
      payee_name: activeCompany?.name || '',
      label: upiIds.length === 0 ? 'Primary Business UPI' : '',
      bank_account_id: upiBankFilterId !== null ? String(upiBankFilterId) : '',
      notes: '',
      is_primary: upiIds.length === 0,
      is_active: true,
    });
    setIsModalOpen(true);
  };

  const openEditModal = (u: BusinessUpiId) => {
    setEditingUpi(u);
    setFormError(null);
    setFormState({
      upi_id: u.upi_id,
      payee_name: u.payee_name,
      label: u.label,
      bank_account_id: u.bank_account_id ? String(u.bank_account_id) : '',
      notes: u.notes || '',
      is_primary: u.is_primary,
      is_active: u.is_active,
    });
    setIsModalOpen(true);
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const vpa = formState.upi_id.trim();
    if (!UPI_VPA_REGEX.test(vpa)) {
      setFormError('Enter a valid UPI ID / VPA in handle@provider format (e.g. 8197124565@ybl or shop@okicici).');
      return;
    }

    const payee = formState.payee_name.trim() || activeCompany?.name || 'Business Merchant';
    const label = formState.label.trim() || vpa;
    const linkedBankId = formState.bank_account_id ? Number(formState.bank_account_id) : null;

    setSaving(true);
    try {
      if (editingUpi) {
        const updated = await updateUpiId(editingUpi.id, {
          upi_id: vpa,
          payee_name: payee,
          label,
          bank_account_id: linkedBankId,
          notes: formState.notes.trim(),
          is_primary: formState.is_primary,
          is_active: formState.is_active,
        });
        if (!updated) {
          setFormError(useBankingStore.getState().error || 'Failed to update UPI ID.');
          return;
        }
        showToast(`Updated UPI ID "${vpa}"`);
      } else {
        const created = await createUpiId({
          upi_id: vpa,
          payee_name: payee,
          label,
          bank_account_id: linkedBankId,
          notes: formState.notes.trim(),
          is_primary: formState.is_primary || upiIds.length === 0,
          is_active: true,
        });
        if (!created) {
          setFormError(useBankingStore.getState().error || 'Failed to add UPI ID.');
          return;
        }
        showToast(`Added UPI ID "${vpa}"`);
      }
      setIsModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSetPrimary = async (upi: BusinessUpiId) => {
    const ok = await setPrimaryUpiId(upi.id);
    if (ok) {
      await setBusinessUpi(upi.upi_id, upi.payee_name);
      showToast(`"${upi.upi_id}" set as Primary Business UPI`);
    }
  };

  const handleToggleActive = async (upi: BusinessUpiId) => {
    const updated = await updateUpiId(upi.id, { is_active: !upi.is_active });
    if (updated) {
      showToast(`${upi.upi_id} marked ${updated.is_active ? 'Active' : 'Inactive'}`);
    }
  };

  const handleDelete = async (upi: BusinessUpiId) => {
    if (!window.confirm(`Delete UPI ID "${upi.upi_id}" (${upi.label || 'Business UPI'})?`)) return;
    const ok = await deleteUpiId(upi.id);
    if (ok) {
      if (qrModalUpi?.id === upi.id) setQrModalUpi(null);
      showToast(`Deleted UPI ID "${upi.upi_id}"`);
    }
  };

  const handleCopy = (vpa: string, id: number) => {
    navigator.clipboard?.writeText(vpa);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const openQrModal = (upi: BusinessUpiId) => {
    setQrModalUpi(upi);
    setQrMode('STATIC');
    setQrAmount('');
    setQrNote('');
  };

  const dynamicAmountVal = useMemo(() => {
    if (qrMode !== 'DYNAMIC') return undefined;
    const parsed = parseFloat(qrAmount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }, [qrMode, qrAmount]);

  const dynamicNoteVal = useMemo(
    () => (qrMode === 'DYNAMIC' && qrNote.trim() ? qrNote.trim() : undefined),
    [qrMode, qrNote]
  );

  const liveUpiPayloadUrl = useMemo(() => {
    if (!qrModalUpi) return '';
    return generateUpiUrl({
      upiId: qrModalUpi.upi_id,
      payeeName: qrModalUpi.payee_name,
      amount: dynamicAmountVal,
      transactionNote: dynamicNoteVal,
    });
  }, [qrModalUpi, dynamicAmountVal, dynamicNoteVal]);

  const handleDownloadPng = async () => {
    if (!qrModalUpi) return;
    setQrExporting(true);
    try {
      const qrDataUrl = await generateQrDataUrl(liveUpiPayloadUrl, { width: 420, margin: 2 });
      if (!qrDataUrl) return;

      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 820;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // White card background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Border frame
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 4;
      ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

      // Header pill
      ctx.fillStyle = '#EEF2FF';
      ctx.fillRect(210, 48, 220, 32);
      ctx.fillStyle = '#4338CA';
      ctx.font = 'bold 14px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ACCEPTED HERE • UPI', 320, 69);

      // Payee Name
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 28px Segoe UI, sans-serif';
      ctx.fillText(qrModalUpi.payee_name.slice(0, 32), 320, 122);

      // Display Label
      ctx.fillStyle = '#64748B';
      ctx.font = '16px Segoe UI, sans-serif';
      ctx.fillText(qrModalUpi.label || 'Merchant UPI', 320, 150);

      // Optional dynamic amount badge
      if (dynamicAmountVal) {
        ctx.fillStyle = '#ECFDF5';
        ctx.fillRect(195, 168, 250, 36);
        ctx.fillStyle = '#047857';
        ctx.font = 'bold 20px Segoe UI, sans-serif';
        ctx.fillText(
          `${getActiveCurrencySymbol()}${dynamicAmountVal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          320,
          193
        );
      }

      // Draw QR image
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = (e) => reject(e);
        img.src = qrDataUrl;
      });
      const qrY = dynamicAmountVal ? 222 : 196;
      ctx.drawImage(img, 110, qrY, 420, 420);

      // VPA box
      const vpaY = qrY + 455;
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 22px Consolas, monospace';
      ctx.fillText(qrModalUpi.upi_id, 320, vpaY);

      const bankText = formatBankLinkLabel(qrModalUpi, bankAccounts);
      ctx.fillStyle = bankText ? '#0369A1' : '#64748B';
      ctx.font = '14px Segoe UI, sans-serif';
      ctx.fillText(bankText ? `Settled to ${bankText}` : 'Standalone Business UPI', 320, vpaY + 34);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '13px Segoe UI, sans-serif';
      ctx.fillText('Scan with GPay, PhonePe, Paytm, BHIM or any UPI App', 320, 775);

      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `UPI_QR_${qrModalUpi.upi_id.replace(/[^a-zA-Z0-9._-]/g, '_')}.png`;
      a.click();
      showToast('Downloaded UPI QR PNG');
    } finally {
      setQrExporting(false);
    }
  };

  const handlePrintOrPdf = async (mode: 'PRINT' | 'PDF') => {
    if (!qrModalUpi) return;
    setQrExporting(true);
    try {
      const qrDataUrl = await generateQrDataUrl(liveUpiPayloadUrl, { width: 420, margin: 2 });
      if (!qrDataUrl) return;
      const html = buildQrStandHtml({
        payeeName: qrModalUpi.payee_name,
        upiId: qrModalUpi.upi_id,
        label: qrModalUpi.label || 'Business UPI',
        bankLabel: formatBankLinkLabel(qrModalUpi, bankAccounts),
        qrDataUrl,
        amount: dynamicAmountVal,
        note: dynamicNoteVal,
      });

      if (mode === 'PDF') {
        if (window.api?.exportPdf) {
          const res = await window.api.exportPdf(html, {
            paperSize: 'A5',
            defaultFileName: `UPI_QR_${qrModalUpi.upi_id.replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`,
          });
          if (res?.success) {
            showToast('Exported UPI QR Stand PDF');
          }
        }
      } else {
        if (window.api?.printHtml) {
          await window.api.printHtml(html, { silent: false, paperSize: 'A5' });
        } else {
          window.print();
        }
      }
    } finally {
      setQrExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<QrCode className="w-5 h-5" />}
        iconClassName="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20"
        title="Business UPI ID"
        subtitle="Manage merchant UPI handles, QR codes & optional bank settlement links"
        badge={
          primaryUpi ? (
            <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-mono text-[11px] tabular-nums">
              Primary: {primaryUpi.upi_id}
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[11px] text-amber-600 border-amber-500/30">
              No Primary UPI Configured
            </Badge>
          )
        }
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {toastMsg && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11.5px] font-semibold leading-none whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {toastMsg}
              </span>
            )}
            <Button
              onClick={openAddModal}
              className="h-9 px-4 rounded-lg text-[13px] font-semibold gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              <Plus className="w-4 h-4" />
              <span>Add UPI ID</span>
            </Button>
          </div>
        }
      />

      {!isUpiBridgeReady && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <div>
            <p className="font-semibold">Desktop Restart Required for New Business UPI APIs</p>
            <p className="mt-0.5 text-muted-foreground">
              The UI updated via hot reload, but the background Electron window was started before Business UPI APIs
              were added. Please close this app window and restart <code className="font-mono font-semibold">npm run dev</code>{' '}
              (or relaunch the packaged app) to save and manage UPI IDs.
            </p>
          </div>
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Saved UPI Handles</div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1 text-foreground">{counts.total}</div>
          <div className="text-[11.5px] text-muted-foreground mt-0.5 tabular-nums">{counts.active} active handles</div>
        </div>
        <div className="p-4 rounded-xl border border-emerald-500/25 bg-card shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Default / Primary UPI</div>
          <div className="text-[13.5px] font-mono font-semibold mt-1.5 text-emerald-600 dark:text-emerald-400 truncate">
            {primaryUpi ? primaryUpi.upi_id : 'Not Set'}
          </div>
          <div className="text-[11.5px] text-muted-foreground mt-1 truncate">
            {primaryUpi ? primaryUpi.label || primaryUpi.payee_name : 'Embedded on GST Invoices & POS'}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Bank-Linked Handles</div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1 text-sky-600 dark:text-sky-400">{counts.linked}</div>
          <div className="text-[11.5px] text-muted-foreground mt-0.5">Mapped to settlement banks</div>
        </div>
        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">Unlinked / Standalone</div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1 text-slate-600 dark:text-slate-300">{counts.unlinked}</div>
          <div className="text-[11.5px] text-muted-foreground mt-0.5">Manual settlement handling</div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="bg-card border border-border rounded-xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by UPI ID, label, payee name, or linked bank..."
              className="w-full h-9 pl-9 pr-8 rounded-lg border border-border bg-background text-[13px] focus:outline-none focus:ring-2 focus:ring-primary/35"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {activeFilterBank && (
            <div className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[12.5px] font-semibold whitespace-nowrap">
              <Landmark className="w-3.5 h-3.5" />
              <span>Bank: {activeFilterBank.account_name}</span>
              <button
                type="button"
                onClick={() => setUpiBankFilterId(null)}
                className="ml-1 hover:text-rose-500"
                title="Clear bank filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['ALL', `All (${counts.total})`],
              ['LINKED', `Linked (${counts.linked})`],
              ['UNLINKED', `Unlinked (${counts.unlinked})`],
              ['INACTIVE', 'Inactive'],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold whitespace-nowrap transition-colors ${
                statusFilter === id
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-secondary/50 text-muted-foreground hover:bg-secondary hover:text-foreground'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Saved UPI IDs Card Grid */}
      {filteredUpiIds.length === 0 ? (
        <div className="bg-card border border-dashed border-border rounded-2xl p-12 text-center space-y-3">
          <QrCode className="w-12 h-12 mx-auto text-muted-foreground/30" />
          <h3 className="text-base font-bold text-foreground">
            {upiIds.length === 0 ? 'No Business UPI IDs Added Yet' : 'No Matching UPI Handles Found'}
          </h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            {upiIds.length === 0
              ? 'Add merchant UPI IDs to generate counter QR standees, embed dynamic invoice QR codes, and optionally map settlement bank accounts.'
              : 'Try adjusting your search text or clearing active bank/status filters.'}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {upiBankFilterId !== null && (
              <Button variant="outline" size="sm" onClick={() => setUpiBankFilterId(null)}>
                Show All Banks
              </Button>
            )}
            <Button size="sm" onClick={openAddModal} className="gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white">
              <Plus className="w-4 h-4" />
              <span>Add UPI ID</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredUpiIds.map((upi) => {
            const bankLabel = formatBankLinkLabel(upi, bankAccounts);
            return (
              <div
                key={upi.id}
                className={`bg-card border rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4 transition-all ${
                  upi.is_primary
                    ? 'border-emerald-500/40 ring-1 ring-emerald-500/15'
                    : !upi.is_active
                    ? 'border-border/60 opacity-75'
                    : 'border-border hover:border-indigo-500/35'
                }`}
              >
                <div className="space-y-3">
                  {/* Top Row: Label + Primary / Inactive Badges */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="font-bold text-sm text-foreground truncate">
                          {upi.label || upi.upi_id}
                        </h3>
                        {upi.is_primary && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            PRIMARY
                          </span>
                        )}
                        {!upi.is_active && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-500 border border-slate-500/20">
                            Inactive
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        Payee: <span className="font-semibold text-foreground">{upi.payee_name}</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(upi)}
                      title={upi.is_active ? 'Disable this UPI ID' : 'Activate this UPI ID'}
                      className={`p-1.5 rounded-lg border text-xs transition-colors ${
                        upi.is_active
                          ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
                          : 'border-border bg-secondary text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* VPA / UPI ID + Copy */}
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-secondary/40 border border-border/70">
                    <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 truncate">
                      {upi.upi_id}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(upi.upi_id, upi.id)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-background border border-border hover:bg-secondary text-muted-foreground hover:text-foreground shrink-0"
                      title="Copy UPI ID"
                    >
                      {copiedId === upi.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Bank Link Status Pill */}
                  <div>
                    {bankLabel ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                        <Landmark className="w-3 h-3 shrink-0" />
                        <span>Linked: {bankLabel}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20">
                        <Link2Off className="w-3 h-3 shrink-0" />
                        <span>Unlinked (Standalone / Manual Settlement)</span>
                      </span>
                    )}
                  </div>

                  {upi.notes && (
                    <p className="text-[11px] text-muted-foreground line-clamp-2">{upi.notes}</p>
                  )}
                </div>

                {/* Card Quick Actions */}
                <div className="pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openQrModal(upi)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Generate / View QR</span>
                  </button>

                  <div className="flex items-center gap-1">
                    {!upi.is_primary && upi.is_active && (
                      <button
                        type="button"
                        onClick={() => handleSetPrimary(upi)}
                        className="px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold inline-flex items-center gap-1"
                        title="Set as Primary Business UPI"
                      >
                        <Star className="w-3 h-3" />
                        <span>Set Primary</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(upi)}
                      className="p-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-secondary text-muted-foreground hover:text-foreground"
                      title="Edit UPI ID"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(upi)}
                      className="p-1.5 rounded-lg border border-border bg-secondary/40 hover:bg-rose-500/10 hover:border-rose-500/30 text-muted-foreground hover:text-rose-500"
                      title="Delete UPI ID"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADD / EDIT BUSINESS UPI MODAL */}
      {isModalOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-indigo-500" />
                <h3 className="font-bold text-sm text-foreground">
                  {editingUpi ? 'Edit Business UPI ID' : 'Add Business UPI ID'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 rounded-md"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUpi} className="p-5 space-y-4 text-xs">
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">
                  UPI ID (VPA) *
                </label>
                <input
                  type="text"
                  value={formState.upi_id}
                  onChange={(e) => setFormState({ ...formState, upi_id: e.target.value })}
                  placeholder="8197124565@ybl or shopname@okicici"
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  required
                />
                {formState.upi_id.trim() && !UPI_VPA_REGEX.test(formState.upi_id.trim()) && (
                  <p className="text-[11px] text-amber-600 mt-1">
                    Must follow standard VPA format: username@provider
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">
                    Payee Name *
                  </label>
                  <input
                    type="text"
                    value={formState.payee_name}
                    onChange={(e) => setFormState({ ...formState, payee_name: e.target.value })}
                    placeholder="Merchant / Business Display Name"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">
                    Label / Display Title
                  </label>
                  <input
                    type="text"
                    value={formState.label}
                    onChange={(e) => setFormState({ ...formState, label: e.target.value })}
                    placeholder="e.g. Counter 1, Main Billing"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">
                  Linked Bank Account (Optional)
                </label>
                <ModernSelect
                  value={formState.bank_account_id}
                  onChange={(e) => setFormState({ ...formState, bank_account_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                >
                  <option value="">None — Keep Unlinked (No Bank Account)</option>
                  {bankAccounts.map((b) => (
                    <option key={b.account_id} value={b.account_id}>
                      {b.account_name}
                      {b.bank_name ? ` — ${b.bank_name}` : ''}
                      {b.account_number ? ` (${maskLast4(b.account_number)})` : ''}
                    </option>
                  ))}
                </ModernSelect>
                <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                  Optional. Link to a bank account to track which bank settles payments from this UPI ID, or leave
                  unlinked to handle settlement manually.
                </p>
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Notes (Optional)</label>
                <input
                  type="text"
                  value={formState.notes}
                  onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
                  placeholder="Counter standee or branch note"
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                />
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formState.is_primary}
                    onChange={(e) => setFormState({ ...formState, is_primary: e.target.checked })}
                    className="rounded accent-indigo-600"
                  />
                  <span className="font-semibold text-foreground">
                    Set as Primary Business UPI (default across Invoices &amp; POS)
                  </span>
                </label>

                {editingUpi && (
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formState.is_active}
                      onChange={(e) => setFormState({ ...formState, is_active: e.target.checked })}
                      className="rounded accent-emerald-600"
                    />
                    <span className="font-medium text-muted-foreground">
                      Active UPI handle (disable old UPI IDs without losing history)
                    </span>
                  </label>
                )}
              </div>

              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={saving}
                  className="bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  {saving ? 'Saving...' : editingUpi ? 'Update UPI ID' : 'Save UPI ID'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DEDICATED UPI QR GENERATOR & PREVIEW MODAL */}
      {qrModalUpi && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setQrModalUpi(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center gap-2.5">
                <QrCode className="w-4 h-4 text-indigo-500" />
                <div>
                  <h3 className="font-bold text-sm text-foreground">
                    UPI QR Code Generator — {qrModalUpi.label || qrModalUpi.upi_id}
                  </h3>
                  <p className="text-[11px] text-muted-foreground font-mono">{qrModalUpi.upi_id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQrModalUpi(null)}
                className="text-muted-foreground hover:text-foreground p-1 rounded-md"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
              {/* Left: Visual QR Stand Card */}
              <div className="bg-slate-50 dark:bg-slate-900/60 border border-border rounded-2xl p-5 flex flex-col items-center text-center space-y-3">
                <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 text-[10px] font-bold uppercase tracking-wider">
                  {qrMode === 'DYNAMIC' && dynamicAmountVal ? 'Dynamic Amount QR' : 'Static Counter QR'}
                </span>

                <UpiQrCode
                  upiId={qrModalUpi.upi_id}
                  payeeName={qrModalUpi.payee_name}
                  amount={dynamicAmountVal}
                  transactionNote={dynamicNoteVal}
                  size={210}
                  showDetails
                />

                {formatBankLinkLabel(qrModalUpi, bankAccounts) ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                    <Landmark className="w-3 h-3" />
                    Linked: {formatBankLinkLabel(qrModalUpi, bankAccounts)}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-secondary text-muted-foreground border border-border">
                    <Link2Off className="w-3 h-3" />
                    Unlinked (Standalone UPI)
                  </span>
                )}
              </div>

              {/* Right: Mode Controls & Download/Print Actions */}
              <div className="space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1.5">QR Generation Mode</label>
                  <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-secondary border border-border">
                    <button
                      type="button"
                      onClick={() => setQrMode('STATIC')}
                      className={`py-1.5 px-2.5 rounded-lg font-semibold transition-all ${
                        qrMode === 'STATIC'
                          ? 'bg-background text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Static QR (Default)
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrMode('DYNAMIC')}
                      className={`py-1.5 px-2.5 rounded-lg font-semibold transition-all ${
                        qrMode === 'DYNAMIC'
                          ? 'bg-background text-indigo-600 dark:text-indigo-400 shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Dynamic / Amount
                    </button>
                  </div>
                </div>

                {qrMode === 'DYNAMIC' ? (
                  <div className="space-y-3 p-3.5 rounded-xl bg-secondary/40 border border-border">
                    <div>
                      <label className="block font-semibold text-muted-foreground mb-1">
                        Payment Amount ({getActiveCurrencySymbol()})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={qrAmount}
                        onChange={(e) => setQrAmount(e.target.value)}
                        placeholder="e.g. 500.00"
                        className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-muted-foreground mb-1">
                        Payment Note / Invoice Ref
                      </label>
                      <input
                        type="text"
                        value={qrNote}
                        onChange={(e) => setQrNote(e.target.value)}
                        placeholder="e.g. INV-0042"
                        className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-secondary/35 border border-border text-muted-foreground leading-relaxed">
                    Static QR omits any fixed amount so customers can scan at your billing counter and enter their
                    payable amount in GPay, PhonePe, Paytm, or any UPI app.
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">
                    NPCI UPI Payload URI
                  </label>
                  <div className="p-2.5 rounded-lg bg-secondary/50 border border-border font-mono text-[10.5px] break-all text-foreground/85 select-all">
                    {liveUpiPayloadUrl}
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={qrExporting}
                      onClick={handleDownloadPng}
                      className="gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Download PNG</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={qrExporting}
                      onClick={() => handlePrintOrPdf('PDF')}
                      className="gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-rose-600" />
                      <span>Download PDF</span>
                    </Button>
                  </div>
                  <Button
                    type="button"
                    disabled={qrExporting}
                    onClick={() => handlePrintOrPdf('PRINT')}
                    className="w-full gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print QR Stand</span>
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
