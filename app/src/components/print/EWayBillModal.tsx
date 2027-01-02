import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileJson,
  Printer,
  Save,
  Settings,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { SalesTransaction } from '../../types/transaction';
import { ModernSelect } from '../common/ModernSelect';
import { dispatchPrint } from '../../services/print-dispatcher';
import { useUIStore } from '../../store/ui.store';

interface EWayBillModalProps {
  isOpen: boolean;
  transaction: SalesTransaction | null;
  onClose: () => void;
  onSaved?: (updated: SalesTransaction) => void;
}

const TRANSPORT_MODE_OPTIONS = [
  { value: 'Road', label: 'Road (1)' },
  { value: 'Rail', label: 'Rail (2)' },
  { value: 'Air', label: 'Air (3)' },
  { value: 'Ship', label: 'Ship (4)' },
];

const CANCEL_REASON_OPTIONS = [
  { value: '1', label: '1 — Duplicate' },
  { value: '2', label: '2 — Data Entry Mistake' },
  { value: '3', label: '3 — Order Cancelled' },
  { value: '4', label: '4 — Others' },
];

export const EWayBillModal: React.FC<EWayBillModalProps> = ({
  isOpen,
  transaction,
  onClose,
  onSaved,
}) => {
  const [transportMode, setTransportMode] = useState('Road');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [transporterId, setTransporterId] = useState('');
  const [distanceKm, setDistanceKm] = useState('0');
  const [ewbNumber, setEwbNumber] = useState('');
  const [ewbDate, setEwbDate] = useState('');

  const [validation, setValidation] = useState<{
    valid: boolean;
    errors: string[];
    warnings: string[];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [ewbApiMeta, setEwbApiMeta] = useState<{ enabled: boolean; environment: 'sandbox' | 'production' }>({
    enabled: false,
    environment: 'sandbox',
  });
  const [showCancelForm, setShowCancelForm] = useState(false);
  const [cancelReason, setCancelReason] = useState('2');
  const [cancelRemark, setCancelRemark] = useState('');
  const { setCurrentRoute, setSettingsTargetTab } = useUIStore();

  const runValidation = useCallback(async (txnId: number) => {
    try {
      const res = await window.api?.validateEWayBill?.(txnId);
      if (res) {
        setValidation({ valid: res.valid, errors: res.errors || [], warnings: res.warnings || [] });
      }
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !transaction) return;
    setTransportMode(String(transaction.transport_mode || 'Road'));
    setVehicleNumber(String(transaction.vehicle_number || ''));
    setTransporterName(String(transaction.transporter_name || ''));
    setTransporterId(String(transaction.transporter_id || ''));
    setDistanceKm(String(transaction.transport_distance_km ?? 0));
    setEwbNumber(String(transaction.txn_eway_bill_number || ''));
    setEwbDate(String(transaction.txn_eway_bill_date || '').slice(0, 10));
    setToast(null);
    setBusy(false);
    setShowCancelForm(false);
    setCancelReason('2');
    setCancelRemark('');
    void runValidation(transaction.txn_id);
    void window.api?.getApiSettingsConfig?.().then((res) => {
      const e = res?.config?.ewayBillApi;
      if (res?.success && e?.enabled) {
        setEwbApiMeta({ enabled: true, environment: e.environment === 'production' ? 'production' : 'sandbox' });
      } else {
        setEwbApiMeta({ enabled: false, environment: 'sandbox' });
      }
    });
  }, [isOpen, transaction, runValidation]);

  if (!isOpen || !transaction) return null;

  const handleSave = async (): Promise<SalesTransaction | null> => {
    setBusy(true);
    setToast(null);
    try {
      const res = await window.api?.updateEWayBillDetails?.(transaction.txn_id, {
        transport_mode: transportMode,
        vehicle_number: vehicleNumber,
        transporter_name: transporterName,
        transporter_id: transporterId,
        transport_distance_km: Number(distanceKm) || 0,
        txn_eway_bill_number: ewbNumber,
        txn_eway_bill_date: ewbDate,
      });
      if (!res?.success) {
        setToast({ type: 'err', text: res?.error || 'Could not save E-Way Bill details.' });
        return null;
      }
      setToast({ type: 'ok', text: 'E-Way Bill & transport details saved.' });
      await runValidation(transaction.txn_id);
      if (res.transaction) {
        onSaved?.(res.transaction);
        return res.transaction;
      }
      return transaction;
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Save failed.' });
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleExportJson = async () => {
    setBusy(true);
    setToast(null);
    try {
      const saved = await window.api?.updateEWayBillDetails?.(transaction.txn_id, {
        transport_mode: transportMode,
        vehicle_number: vehicleNumber,
        transporter_name: transporterName,
        transporter_id: transporterId,
        transport_distance_km: Number(distanceKm) || 0,
        txn_eway_bill_number: ewbNumber,
        txn_eway_bill_date: ewbDate,
      });
      if (saved?.success && saved.transaction) {
        onSaved?.(saved.transaction);
      }
      const res = await window.api?.exportEWayBillJson?.(transaction.txn_id);
      if (!res) return;
      if (res.canceled) return;
      if (res.success) {
        setValidation({ valid: true, errors: [], warnings: res.warnings || [] });
        setToast({ type: 'ok', text: `NIC JSON exported: ${res.filePath}` });
      } else {
        setValidation({ valid: false, errors: res.errors || [], warnings: res.warnings || [] });
        setToast({ type: 'err', text: (res.errors && res.errors[0]) || 'Validation failed — see errors above.' });
      }
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'JSON export failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenPortal = async () => {
    await window.api?.openEWayBillPortal?.();
  };

  const handlePrintSlip = async () => {
    setBusy(true);
    setToast(null);
    try {
      const saved = await window.api?.updateEWayBillDetails?.(transaction.txn_id, {
        transport_mode: transportMode,
        vehicle_number: vehicleNumber,
        transporter_name: transporterName,
        transporter_id: transporterId,
        transport_distance_km: Number(distanceKm) || 0,
        txn_eway_bill_number: ewbNumber,
        txn_eway_bill_date: ewbDate,
      });
      const fullTxn = saved?.transaction || (await window.api?.getSalesTransaction?.(transaction.txn_id)) || transaction;
      if (saved?.transaction) onSaved?.(saved.transaction);
      const res = await dispatchPrint({
        module: 'sale',
        kind: 'eway_bill',
        data: { kind: 'eway_bill', transaction: fullTxn },
        title: `EWB-${fullTxn.txn_ref_number_char || fullTxn.txn_id}`,
        forceMode: 'normal',
      });
      if (!res.success) {
        setToast({ type: 'err', text: res.error || 'Printer unavailable.' });
      }
    } catch (err: any) {
      setToast({ type: 'err', text: err?.message || 'Print failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-foreground truncate">
                Government E-Way Bill (Form GST EWB-01)
              </h3>
              <p className="text-[11px] text-muted-foreground truncate">
                Invoice {transaction.txn_ref_number_char} • Total ₹{Number(transaction.txn_total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Step 1: Transport & NIC EWB Details */}
          <div className="space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              Step 1 — Transport &amp; NIC E-Way Bill Details
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">Transport Mode</label>
                <ModernSelect
                  value={transportMode}
                  onChange={(e) => setTransportMode(e.target.value)}
                  options={TRANSPORT_MODE_OPTIONS}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">Vehicle Number</label>
                <input
                  type="text"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value.toUpperCase())}
                  placeholder="KA23AB1234"
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">Approx Distance (km)</label>
                <input
                  type="number"
                  min={0}
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">Transporter Name</label>
                <input
                  type="text"
                  value={transporterName}
                  onChange={(e) => setTransporterName(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">Transporter ID (GSTIN / Transin)</label>
                <input
                  type="text"
                  value={transporterId}
                  onChange={(e) => setTransporterId(e.target.value.toUpperCase())}
                  placeholder="Optional"
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">
                  12-Digit NIC E-Way Bill No.
                </label>
                <input
                  type="text"
                  maxLength={14}
                  value={ewbNumber}
                  onChange={(e) => setEwbNumber(e.target.value.replace(/[^\d\s]/g, ''))}
                  placeholder="Enter after generating on portal"
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-foreground mb-1">E-Way Bill Date</label>
                <input
                  type="date"
                  value={ewbDate}
                  onChange={(e) => setEwbDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-xs font-semibold text-primary-foreground disabled:opacity-50 transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                Save EWB Details
              </button>
            </div>
          </div>

          {/* Step 2: Live NIC Pre-Flight Validation & Helper */}
          <div className="space-y-3 pt-4 border-t border-border">
            <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              Step 2 — Free NIC Portal Workflow (ewaybillgst.gov.in)
            </div>

            {validation && (
              <div
                className={`rounded-xl border p-3 space-y-1.5 text-xs ${
                  validation.valid
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : 'border-rose-500/35 bg-rose-500/10 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  {validation.valid ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      Ready for NIC E-Way Bill Portal (Bulk JSON)
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      Fix {validation.errors.length} missing field{validation.errors.length > 1 ? 's' : ''} before exporting JSON
                    </>
                  )}
                </div>
                {validation.errors.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                    {validation.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                )}
                {validation.warnings.length > 0 && (
                  <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                    {validation.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {ewbApiMeta.enabled && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setToast(null);
                    try {
                      await window.api?.updateEWayBillDetails?.(transaction.txn_id, {
                        transport_mode: transportMode,
                        vehicle_number: vehicleNumber,
                        transporter_name: transporterName,
                        transporter_id: transporterId,
                        transport_distance_km: Number(distanceKm) || 0,
                        txn_eway_bill_number: ewbNumber,
                        txn_eway_bill_date: ewbDate,
                      });
                      const res = await window.api?.generateLiveEWayBill?.(transaction.txn_id);
                      if (!res?.success) {
                        setToast({ type: 'err', text: res?.error || 'Live E-Way Bill generation failed.' });
                        return;
                      }
                      if (res.ewayBillNo) setEwbNumber(res.ewayBillNo);
                      if (res.ewayBillDate) setEwbDate(res.ewayBillDate);
                      setToast({
                        type: 'ok',
                        text: `Live E-Way Bill #${res.ewayBillNo} generated (${res.environment === 'production' ? 'Production' : 'Sandbox'}).`,
                      });
                      if (res.transaction) onSaved?.(res.transaction);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold text-white disabled:opacity-50 transition-colors ${
                    ewbApiMeta.environment === 'production'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-sky-600 hover:bg-sky-700'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  Generate Live E-Way Bill ({ewbApiMeta.environment === 'production' ? 'Live Production' : 'Sandbox'})
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportJson()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground disabled:opacity-50 transition-colors"
              >
                <FileJson className="w-3.5 h-3.5 text-indigo-500" />
                Export NIC JSON
              </button>
              <button
                type="button"
                onClick={() => void handleOpenPortal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-500" />
                Open ewaybillgst.gov.in
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePrintSlip()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-xs font-semibold text-white disabled:opacity-50 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Print E-Way Bill Slip (Form EWB-01)
              </button>
            </div>

            {!ewbApiMeta.enabled && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setSettingsTargetTab('api-settings' as any);
                  setCurrentRoute('settings');
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary hover:underline"
              >
                <Settings className="w-3 h-3" />
                Want 1-click Direct E-Way Bill? Configure your GSP API in Settings → API Settings
              </button>
            )}

            {ewbApiMeta.enabled && /^\d{12}$/.test(ewbNumber.replace(/\s+/g, '')) && (
              <div className="pt-3 border-t border-border space-y-2.5">
                {!showCancelForm ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setShowCancelForm(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-700 dark:text-rose-300 transition-colors"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Cancel E-Way Bill (API)
                  </button>
                ) : (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 space-y-2.5 text-xs">
                    <div className="font-bold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Confirm Live E-Way Bill Cancellation (#{ewbNumber.replace(/\s+/g, '')})
                    </div>
                    <p className="text-[11px] text-rose-700 dark:text-rose-300">
                      NIC only permits E-Way Bill cancellation within 24 hours of generation if not verified in transit.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-foreground mb-1">Cancel Reason</label>
                        <ModernSelect
                          value={cancelReason}
                          onChange={(e) => setCancelReason(e.target.value)}
                          options={CANCEL_REASON_OPTIONS}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-foreground mb-1">Remarks (Required)</label>
                        <input
                          type="text"
                          value={cancelRemark}
                          onChange={(e) => setCancelRemark(e.target.value)}
                          placeholder="e.g. Wrong vehicle number entered"
                          maxLength={50}
                          className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/40"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setShowCancelForm(false)}
                        className="px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-medium text-foreground hover:bg-secondary"
                      >
                        Keep E-Way Bill
                      </button>
                      <button
                        type="button"
                        disabled={busy || !cancelRemark.trim()}
                        onClick={async () => {
                          setBusy(true);
                          setToast(null);
                          try {
                            const code = ([1, 2, 3, 4].includes(Number(cancelReason))
                              ? Number(cancelReason)
                              : 2) as 1 | 2 | 3 | 4;
                            const res = await window.api?.cancelLiveEWayBill?.(transaction.txn_id, {
                              cancelRsnCode: code,
                              cancelRmrk: cancelRemark.trim(),
                            });
                            if (!res?.success) {
                              setToast({ type: 'err', text: res?.error || 'Could not cancel E-Way Bill.' });
                              return;
                            }
                            setEwbNumber('');
                            setEwbDate('');
                            setShowCancelForm(false);
                            setCancelRemark('');
                            setToast({ type: 'ok', text: res.message || 'E-Way Bill cancelled.' });
                            if (res.transaction) onSaved?.(res.transaction);
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white disabled:opacity-50"
                      >
                        Confirm Cancel EWB
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {toast && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border break-all ${
                toast.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {toast.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
