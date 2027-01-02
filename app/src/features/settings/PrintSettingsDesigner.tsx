import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  Settings2,
  Truck,
} from 'lucide-react';
import { usePrintStore } from '../../store/print.store';
import { useCompanyStore } from '../../store/company.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { useUIStore } from '../../store/ui.store';
import {
  DEFAULT_MODULE_ROUTING,
  PaperSizeRegular,
  PaperSizeThermal,
  PrintModuleKey,
  PrintModuleRoute,
  RegularThemeId,
  ThermalThemeId,
} from '../../types/print';
import {
  buildDeterministicPrintHtml,
  dispatchPrint,
  hydrateCompanyPrintMetaFromProfile,
  resolveActiveCompanyPrintMeta,
  resolveDefaultUpiQrPayload,
  resolveFallbackUpiIdFromApis,
  resolveThermalPrintableWidthMm,
} from '../../services/print-dispatcher';
import { generateQrDataUrl } from '../../utils/upi-qr';
import {
  getTemplateDisplayName,
  PrintTemplateGalleryModal,
} from './PrintTemplateGalleryModal';
import { ActiveTemplateCard } from './ActiveTemplateCard';
import { ACCENT_PRESETS, getTemplateDefinition, normalizeTemplateId, resolveTemplateAccent } from '../../services/print-templates/types';
import { Button } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';

type SettingsTab = 'thermal' | 'regular' | 'routing';

const MODULE_ROWS: Array<{ key: PrintModuleKey; label: string; hint: string }> = [
  { key: 'sale', label: 'Sale Invoices', hint: 'Standard sales bills' },
  { key: 'pos', label: 'High-Speed POS', hint: 'Counter receipts & cash bills' },
  { key: 'purchase', label: 'Purchase Bills', hint: 'Supplier bills & inward orders' },
  { key: 'reports', label: 'Reports & GST', hint: 'GSTR-1/2/3B, P&L, Balance Sheet' },
  { key: 'accounting', label: 'Accounting & Ledgers', hint: 'Day Book, Journal & Vouchers' },
  { key: 'analytics', label: 'Analytics & Bank Statements', hint: 'Executive reports & bank ledgers' },
];

const THERMAL_SIZES: Array<{ id: PaperSizeThermal; label: string; meta: string }> = [
  { id: '2inch', label: '2" (58mm)', meta: '48mm • 32ch' },
  { id: '3inch', label: '3" (68mm)', meta: '68mm • 48ch' },
  { id: '4inch', label: '4" (88mm)', meta: '88mm • 64ch' },
  { id: 'custom', label: 'Custom', meta: 'mm & chars' },
];

const SAMPLE_PREVIEW_BILL = {
  title: 'TAX INVOICE',
  refNumber: 'INV-0042',
  txn_ref_number_char: 'INV-0042',
  date: new Date().toISOString().slice(0, 10),
  txn_date: new Date().toISOString().slice(0, 10),
  txn_time: '02:23 PM',
  partyName: 'Walk-in Customer',
  customer_name: 'Walk-in Customer',
  customer_address: 'Market Road, Hukkeri',
  customer_phone: '9988776655',
  customer_gstin: '29AABCU9603R1ZM',
  customer_state: '29-Karnataka',
  ship_to_name: 'Kiran Depot',
  ship_to_address: 'Industrial Area, Hubballi',
  transport_name: 'VRL Logistics',
  vehicle_no: 'KA22AB1234',
  txn_eway_bill_number: '78456378',
  challan_no: 'CH-104',
  txn_irn_number: 'fef1df90406b928db26a62f816debc9bb5256d9375e6',
  txn_ack_number: '112010036563310',
  txn_ack_date: new Date().toISOString().slice(0, 10),
  freight_charge: 40,
  insurance_charge: 15,
  packing_charge: 20,
  previous_balance: 500,
  current_balance: 500,
  cash_tendered: 1500,
  paymentMode: 'Cash',
  lines: [
    { name: 'Basmati Rice 5kg', hsn: '1006', qty: 2, unit: 'BAG', mrp: 650, rate: 580, discount: 40, taxPercent: 5, amount: 1120 },
    { name: 'Sunflower Oil 1L', hsn: '1512', qty: 1, unit: 'BTL', mrp: 185, rate: 165, discount: 0, taxPercent: 5, amount: 165 },
    { name: 'Detergent Pack', hsn: '3402', qty: 1, unit: 'PKT', mrp: 240, rate: 210, discount: 10, taxPercent: 18, amount: 200 },
  ],
  subtotal: 1535,
  discountAmount: 50,
  taxAmount: 91.7,
  cessAmount: 10,
  grandTotal: 1485,
  paidAmount: 1485,
  balanceDue: 0,
};

const ToggleRow: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex items-center justify-between gap-2 text-xs text-foreground cursor-pointer py-1">
    <span>{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="h-4 w-4 rounded border-border accent-primary shrink-0"
    />
  </label>
);

export const PrintSettingsDesigner: React.FC = () => {
  const { config, printers, loadConfig, updateConfig, loadPrinters } = usePrintStore();
  const activeCompany = useCompanyStore((s) => s.activeCompany);
  const appSettings = useAppSettingsStore((s) => s.settings);
  const [activeTab, setActiveTab] = useState<SettingsTab>('thermal');
  const [refreshing, setRefreshing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [galleryMode, setGalleryMode] = useState<'thermal' | 'regular' | null>(null);
  const [showPreviewMobile, setShowPreviewMobile] = useState(true);
  const [previewZoom, setPreviewZoom] = useState<'fit' | '100' | '115'>('fit');
  const [previewPayState, setPreviewPayState] = useState<'paid' | 'unpaid'>('paid');
  const [previewQrDataUrl, setPreviewQrDataUrl] = useState<string>('');
  const [fallbackBankUpiId, setFallbackBankUpiId] = useState<string>('');
  const [defaultBankDetails, setDefaultBankDetails] = useState<{
    bankName?: string;
    bankBranch?: string;
    bankAccountNo?: string;
    bankIfsc?: string;
    bankHolder?: string;
    upiId?: string;
  }>({});
  const [savedFlash, setSavedFlash] = useState(false);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewBoxWidth, setPreviewBoxWidth] = useState<number>(560);

  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const avail = Math.max(240, el.clientWidth - padX - 4);
      setPreviewBoxWidth(avail);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeTab, showPreviewMobile]);

  const activeRegularId = normalizeTemplateId(config.regularTheme, 'regular');
  const activeRegularDef = getTemplateDefinition(activeRegularId, 'regular');
  const activeRegularOverride = config.templateColors?.[activeRegularId];
  const activeRegularColor = resolveTemplateAccent(activeRegularId, config, 'regular');
  const hasAnyColorOverrides = Object.keys(config.templateColors || {}).length > 0;

  const setActiveTemplateColor = (hex: string | null) => {
    const nextMap = { ...(config.templateColors || {}) };
    if (!hex) {
      delete nextMap[activeRegularId];
    } else {
      nextMap[activeRegularId] = hex;
    }
    persistConfig({ templateColors: nextMap });
  };

  const persistConfig = (patch: Partial<typeof config>) => {
    void updateConfig(patch);
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1200);
  };

  const baseCompanyMeta = useMemo(
    () => resolveActiveCompanyPrintMeta(activeCompany as any, appSettings),
    [activeCompany, appSettings]
  );
  const [liveFirmMeta, setLiveFirmMeta] = useState<Partial<typeof baseCompanyMeta> | null>(null);
  const setSettingsTargetTab = useUIStore((s) => s.setSettingsTargetTab);
  const [ewayBillFeatureEnabled, setEwayBillFeatureEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    const loadEwbFlag = () => {
      const fn = (window as any)?.api?.getApiSettingsConfig;
      if (typeof fn !== 'function') return;
      void fn()
        .then((res: any) => {
          if (active && res?.success && res?.data?.ewayBillApi) {
            setEwayBillFeatureEnabled(res.data.ewayBillApi.featureEnabled !== false);
          }
        })
        .catch(() => {});
    };
    loadEwbFlag();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.ewayBillApi && typeof detail.ewayBillApi.featureEnabled === 'boolean') {
        setEwayBillFeatureEnabled(detail.ewayBillApi.featureEnabled);
      } else {
        loadEwbFlag();
      }
    };
    window.addEventListener('bgs:api-settings-changed', onChanged);
    return () => {
      active = false;
      window.removeEventListener('bgs:api-settings-changed', onChanged);
    };
  }, []);

  // Hydrate real company address, pincode, phone, email, and GSTIN from SQLite kb_firms for Live Settings Preview
  useEffect(() => {
    let active = true;
    const apiAny = (typeof window !== 'undefined' ? window.api : null) as any;
    void hydrateCompanyPrintMetaFromProfile(baseCompanyMeta, apiAny)
      .then((hydrated) => {
        if (active) setLiveFirmMeta(hydrated);
      })
      .catch(() => {
        if (active) setLiveFirmMeta(null);
      });
    return () => {
      active = false;
    };
  }, [activeCompany?.id, baseCompanyMeta]);

  // Load default Bank Account details so Regular previews display real Bank Details + UPI ID
  useEffect(() => {
    let active = true;
    const apiAny = (typeof window !== 'undefined' ? window.api : null) as any;
    if (typeof apiAny?.listBankAccounts === 'function') {
      void apiAny
        .listBankAccounts()
        .then((res: any) => {
          if (!active) return;
          const list = Array.isArray(res) ? res : Array.isArray(res?.accounts) ? res.accounts : [];
          const nonCash = list.filter((a: any) => Number(a?.account_type) !== 2 && a?.is_active !== 0);
          const pick = nonCash.find((a: any) => Number(a?.is_default) === 1) || nonCash[0];
          if (pick) {
            setDefaultBankDetails({
              bankName: String(pick.bank_name || pick.account_display_name || '').trim(),
              bankBranch: String(pick.branch_name || pick.branch || '').trim(),
              bankAccountNo: String(pick.account_number || '').trim(),
              bankIfsc: String(pick.ifsc_code || '').trim(),
              bankHolder: String(pick.account_holder_name || pick.account_name || '').trim(),
              upiId: String(pick.upi_id || '').trim(),
            });
          }
        })
        .catch(() => {
          // ignore
        });
    }
    return () => {
      active = false;
    };
  }, [activeCompany?.id]);

  // Mirror dispatchPrint()'s lookup chain: business_upi_ids -> default Bank Account UPI fallback
  useEffect(() => {
    let active = true;
    const apiAny = (typeof window !== 'undefined' ? window.api : null) as any;
    if (!config.upiId?.trim() && !baseCompanyMeta.upiId) {
      void resolveFallbackUpiIdFromApis(apiAny)
        .then((vpa) => {
          if (active) setFallbackBankUpiId(vpa);
        })
        .catch(() => {
          if (active) setFallbackBankUpiId('');
        });
    } else {
      setFallbackBankUpiId('');
    }
    return () => {
      active = false;
    };
  }, [config.upiId, baseCompanyMeta.upiId]);

  const companyMeta = useMemo(
    () => ({
      ...baseCompanyMeta,
      ...(liveFirmMeta || {}),
      bankName: defaultBankDetails.bankName || '',
      bankBranch: defaultBankDetails.bankBranch || '',
      bankAccountNo: defaultBankDetails.bankAccountNo || '',
      bankIfsc: defaultBankDetails.bankIfsc || '',
      bankHolder: defaultBankDetails.bankHolder || '',
      upiId: (liveFirmMeta?.upiId || baseCompanyMeta.upiId || fallbackBankUpiId || defaultBankDetails.upiId || ''),
    }),
    [baseCompanyMeta, liveFirmMeta, defaultBankDetails, fallbackBankUpiId]
  );

  const previewBillData = useMemo(() => {
    if (previewPayState === 'unpaid') {
      return {
        ...SAMPLE_PREVIEW_BILL,
        paymentMode: 'Unpaid / Credit',
        paidAmount: 0,
        balanceDue: SAMPLE_PREVIEW_BILL.grandTotal,
        upiQrDataUrl: previewQrDataUrl || undefined,
      };
    }
    return SAMPLE_PREVIEW_BILL;
  }, [previewPayState, previewQrDataUrl]);

  const effectiveDefaultUpiId = (config.upiId || companyMeta.upiId || fallbackBankUpiId || '').trim();
  const isBankFallbackUpi = Boolean(!config.upiId?.trim() && !baseCompanyMeta.upiId && (fallbackBankUpiId || defaultBankDetails.upiId));

  const previewUpiResolution = useMemo(
    () =>
      resolveDefaultUpiQrPayload({
        showUpiQr: Boolean(config.showUpiQr && (config.thermalShowUpiQr ?? true)),
        totalAmount: previewBillData.grandTotal,
        receivedAmount: previewBillData.paidAmount,
        balanceAmount: previewBillData.balanceDue,
        invoiceNumber: previewBillData.refNumber,
        companyName: config.upiPayeeName || companyMeta.name,
        printUpiId: config.upiId,
        companyUpiId: companyMeta.upiId || fallbackBankUpiId,
      }),
    [config.showUpiQr, config.thermalShowUpiQr, config.upiId, config.upiPayeeName, companyMeta.name, companyMeta.upiId, fallbackBankUpiId, previewBillData]
  );

  useEffect(() => {
    let active = true;
    if (previewPayState === 'unpaid' && previewUpiResolution.shouldRender && previewUpiResolution.upiUri) {
      void generateQrDataUrl(previewUpiResolution.upiUri, { width: 160, margin: 1 }).then((url) => {
        if (active) setPreviewQrDataUrl(url);
      });
    } else {
      setPreviewQrDataUrl('');
    }
    return () => {
      active = false;
    };
  }, [previewPayState, previewUpiResolution.shouldRender, previewUpiResolution.upiUri]);

  useEffect(() => {
    void loadConfig();
    void loadPrinters();
  }, [loadConfig, loadPrinters]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setErrorBanner(null);
    try {
      await loadPrinters();
    } finally {
      setRefreshing(false);
    }
  };

  const handleTest = async (mode: 'thermal' | 'normal') => {
    setTesting(true);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const res = await dispatchPrint({
        module: mode === 'thermal' ? 'pos' : 'reports',
        kind: 'sale',
        title: mode === 'thermal' ? 'Thermal Test Print' : 'Regular Test Print',
        forceMode: mode,
        data: SAMPLE_PREVIEW_BILL,
      });
      if (!res.success) {
        setErrorBanner(res.error || 'Test print failed. Check printer connection & Settings → Print.');
      } else {
        setSuccessBanner(`Sent ${mode === 'thermal' ? 'Test Thermal' : 'Test Regular'} to ${res.printerUsed || 'default printer'}.`);
        window.setTimeout(() => setSuccessBanner(null), 4000);
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Test print failed.');
    } finally {
      setTesting(false);
    }
  };

  const setModuleRoute = (key: PrintModuleKey, mode: PrintModuleRoute) => {
    void updateConfig({
      moduleRouting: {
        ...DEFAULT_MODULE_ROUTING,
        ...(config.moduleRouting || {}),
        [key]: mode,
      },
    });
  };

  const previewHtml = useMemo(() => {
    const isThermal = activeTab !== 'regular';
    return buildDeterministicPrintHtml(
      'sale',
      previewBillData,
      config,
      companyMeta,
      isThermal,
      'Live Preview'
    );
  }, [activeTab, previewBillData, config, companyMeta]);

  const activeTemplateName = getTemplateDisplayName(
    activeTab === 'thermal' ? 'thermal' : 'regular',
    activeTab === 'thermal' ? config.thermalTheme : config.regularTheme
  );

  const printableMm = resolveThermalPrintableWidthMm(
    config.thermalPageSize,
    config.thermalCustomWidthMm
  );

  const renderPrinterOptions = () => (
    <>
      <option value="">— System Default / Not Selected —</option>
      {printers.map((p) => (
        <option key={p.name} value={p.name}>
          {p.displayName || p.name}
          {p.isDefault ? ' (Default)' : ''}
        </option>
      ))}
    </>
  );

  return (
    <div className="w-full min-w-0 space-y-4 pb-8">
      {/* Top Header & Segmented Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
        <div className="inline-flex rounded-xl border border-border bg-secondary/40 p-1 gap-1">
          {[
            { id: 'thermal' as SettingsTab, label: 'Thermal Printer', icon: Receipt },
            { id: 'regular' as SettingsTab, label: 'Regular Printer', icon: Printer },
            { id: 'routing' as SettingsTab, label: 'Routing & Automation', icon: Settings2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            {printers.length} printer{printers.length === 1 ? '' : 's'}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={handleRefresh} disabled={refreshing} className="gap-1.5 h-8 text-xs">
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          {activeTab !== 'routing' && (
            <Button
              type="button"
              size="sm"
              onClick={() => handleTest(activeTab === 'thermal' ? 'thermal' : 'normal')}
              disabled={testing}
              className="gap-1.5 h-8 text-xs"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              <span>{activeTab === 'thermal' ? 'Test Thermal' : 'Test Regular'}</span>
            </Button>
          )}
        </div>
      </div>

      {errorBanner && (
        <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}
      {successBanner && (
        <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
          <Printer className="w-4 h-4 shrink-0" />
          <span>{successBanner}</span>
        </div>
      )}

      {/* Always-visible E-Way Bill Print Capability Card */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
            <Truck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-foreground">E-Way Bill Print (Form GST EWB-01)</span>
              <span
                className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  ewayBillFeatureEnabled
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-border'
                }`}
              >
                {ewayBillFeatureEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Free Form GST EWB-01 slip printing &amp; NIC Bulk JSON export inside every Sale Invoice&apos;s Print menu. Optional BYOK Direct GSP API can be turned on separately.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSettingsTargetTab('eway-bill' as any)}
          className="h-8 text-xs font-semibold gap-1.5 shrink-0 border-amber-500/40 text-amber-800 dark:text-amber-300 hover:bg-amber-500/10"
        >
          <span>Configure E-Way Bill Settings →</span>
        </Button>
      </div>

      {activeTab === 'routing' ? (
        <div className="max-w-3xl rounded-2xl border border-border bg-card p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-foreground">Module-Wise Printer Routing</h3>
            <p className="text-[11px] text-muted-foreground">Every Print button routes silently using the rule below.</p>
          </div>
          <div className="divide-y divide-border/60 border border-border rounded-xl overflow-hidden">
            {MODULE_ROWS.map((row) => {
              const active = config.moduleRouting?.[row.key] || DEFAULT_MODULE_ROUTING[row.key];
              return (
                <div key={row.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-background/40">
                  <div>
                    <div className="text-xs font-semibold text-foreground">{row.label}</div>
                    <div className="text-[10.5px] text-muted-foreground">{row.hint}</div>
                  </div>
                  <div className="inline-flex rounded-lg border border-border bg-secondary/40 p-0.5 shrink-0">
                    {(['thermal', 'normal'] as PrintModuleRoute[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModuleRoute(row.key, m)}
                        className={`px-3 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                          active === m ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {m === 'thermal' ? 'Thermal' : 'Normal'}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-2 pt-2 border-t border-border/60">
            <ToggleRow
              label="Auto-Print after Saving Sale / POS Bill"
              checked={Boolean(config.autoPrintOnSave)}
              onChange={(v) => updateConfig({ autoPrintOnSave: v })}
            />
            <div className="pt-1">
              <ToggleRow
                label="Force Extra Raw Cut in Driver Mode (fallback)"
                checked={Boolean(config.forceDriverRawCut)}
                onChange={(v) => updateConfig({ forceDriverRawCut: v })}
              />
              <p className="text-[10.5px] text-muted-foreground">
                Leave OFF to prevent double-cut paper waste. Only enable if your Windows thermal driver does not auto-cut on its own.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start min-w-0 w-full">
          {/* Left Controls Column (50%) */}
          <div className="min-w-0 w-full space-y-4">
            {/* Card A: Printer & Paper Setup */}
            <div className="rounded-2xl border border-border bg-card p-4 space-y-3.5">
              <h3 className="text-sm font-bold text-foreground leading-snug">
                {activeTab === 'thermal' ? 'Printer & Paper Setup (Thermal)' : 'Printer & Paper Setup (Regular)'}
              </h3>

              <ActiveTemplateCard
                mode={activeTab === 'thermal' ? 'thermal' : 'regular'}
                templateName={activeTemplateName}
                accentColor={activeTab === 'regular' ? activeRegularColor : undefined}
                subtitle={(() => {
                  if (activeTab === 'thermal') {
                    const tplDef = getTemplateDefinition(config.thermalTheme, 'thermal');
                    const extra = tplDef.structureBadge && !activeTemplateName.toLowerCase().includes(tplDef.structureBadge.toLowerCase())
                      ? tplDef.structureBadge
                      : tplDef.category;
                    return `${printableMm}mm Roll • ${extra}`;
                  }
                  const paper = config.paperSize === 'A5' ? 'A5' : 'A4';
                  const orient = config.orientation === 'landscape' ? 'Landscape' : 'Portrait';
                  const extra =
                    activeRegularDef.structureBadge && !activeTemplateName.toLowerCase().includes(activeRegularDef.structureBadge.toLowerCase())
                      ? activeRegularDef.structureBadge
                      : activeRegularDef.category;
                  return `${paper} • ${orient} • ${extra}`;
                })()}
                onOpenGallery={() => setGalleryMode(activeTab === 'thermal' ? 'thermal' : 'regular')}
              />

              {activeTab === 'thermal' ? (
                <>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-foreground">Select Thermal Printer</label>
                    <ModernSelect
                      value={config.thermalPrinterName || ''}
                      onChange={(e) => updateConfig({ thermalPrinterName: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                      {renderPrinterOptions()}
                    </ModernSelect>
                  </div>

                  {/* Exact Thermal Page Size Presets */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">
                      Page Size <span className="text-muted-foreground font-mono">({printableMm}mm printable width)</span>
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {THERMAL_SIZES.map((sz) => {
                        const active = (config.thermalPageSize || '3inch') === sz.id;
                        return (
                          <button
                            key={sz.id}
                            type="button"
                            onClick={() =>
                              updateConfig({
                                thermalPageSize: sz.id,
                                ...(sz.id === '2inch'
                                  ? { thermalCustomChars: 32 }
                                  : sz.id === '3inch'
                                    ? { thermalCustomChars: 48 }
                                    : sz.id === '4inch'
                                      ? { thermalCustomChars: 64 }
                                      : {}),
                              })
                            }
                            className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                              active ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-background hover:border-primary/40 text-muted-foreground'
                            }`}
                          >
                            <div className="text-xs font-bold">{sz.label}</div>
                            <div className="text-[10px] font-mono opacity-80">{sz.meta}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {config.thermalPageSize === 'custom' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] font-medium">Printable Width (mm)</label>
                        <input
                          type="number"
                          min={32}
                          max={120}
                          value={config.thermalCustomWidthMm ?? 68}
                          onChange={(e) => updateConfig({ thermalCustomWidthMm: Number(e.target.value) })}
                          className="h-9 rounded-md border border-input bg-background px-3 text-xs font-mono"
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[11px] font-medium">Chars / Line (ESC/POS)</label>
                        <input
                          type="number"
                          min={24}
                          max={80}
                          value={config.thermalCustomChars ?? 48}
                          onChange={(e) => updateConfig({ thermalCustomChars: Number(e.target.value) })}
                          className="h-9 rounded-md border border-input bg-background px-3 text-xs font-mono"
                        />
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium">Engine</label>
                      <ModernSelect
                        value={config.thermalEngine || 'driver'}
                        onChange={(e) => updateConfig({ thermalEngine: e.target.value as 'driver' | 'escpos' })}
                        className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="escpos">Native ESC/POS</option>
                        <option value="driver">Driver (Dark)</option>
                      </ModernSelect>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium">Darkness</label>
                      <ModernSelect
                        value={config.thermalDarkness || 'dark'}
                        onChange={(e) => updateConfig({ thermalDarkness: e.target.value as 'normal' | 'dark' | 'extra-dark' })}
                        className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="normal">Normal</option>
                        <option value="dark">Dark</option>
                        <option value="extra-dark">Extra Dark</option>
                      </ModernSelect>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium">Extra Lines</label>
                      <ModernSelect
                        value={String(config.thermalExtraLines ?? 0)}
                        onChange={(e) => updateConfig({ thermalExtraLines: Number(e.target.value) })}
                        className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {[0, 1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </ModernSelect>
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium">Copies</label>
                      <ModernSelect
                        value={String(config.thermalCopies || 1)}
                        onChange={(e) => updateConfig({ thermalCopies: Number(e.target.value) })}
                        className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        {[1, 2, 3, 4, 5].map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </ModernSelect>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-6 pt-1 border-t border-border/50">
                    <ToggleRow label="Auto-Cut Paper" checked={Boolean(config.thermalAutoCut)} onChange={(v) => updateConfig({ thermalAutoCut: v })} />
                    <ToggleRow label="Open Cash Drawer" checked={Boolean(config.thermalOpenCashDrawer)} onChange={(v) => updateConfig({ thermalOpenCashDrawer: v })} />
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-xs font-medium text-foreground">Select Regular Printer</label>
                    <ModernSelect
                      value={config.defaultRegularPrinter || ''}
                      onChange={(e) => updateConfig({ defaultRegularPrinter: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                      {renderPrinterOptions()}
                    </ModernSelect>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium">Paper Size</label>
                    <ModernSelect
                      value={config.paperSize === 'A5' ? 'A5' : 'A4'}
                      onChange={(e) => updateConfig({ paperSize: e.target.value as PaperSizeRegular })}
                      className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="A4">A4</option>
                      <option value="A5">A5</option>
                    </ModernSelect>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium">Orientation</label>
                    <ModernSelect
                      value={config.orientation || 'portrait'}
                      onChange={(e) => updateConfig({ orientation: e.target.value as 'portrait' | 'landscape' })}
                      className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </ModernSelect>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium">Copies</label>
                    <ModernSelect
                      value={String(config.copies || 1)}
                      onChange={(e) => persistConfig({ copies: Number(e.target.value) })}
                      className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                    >
                      {[1, 2, 3, 4, 5].map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </ModernSelect>
                  </div>
                  <div className="sm:col-span-3 pt-2 border-t border-border/50 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Template Color ({activeRegularDef.shortLabel})
                      </label>
                      <div className="flex items-center gap-2">
                        {activeRegularOverride && (
                          <button
                            type="button"
                            onClick={() => setActiveTemplateColor(null)}
                            className="text-[10.5px] font-semibold text-brand-600 hover:underline"
                          >
                            Reset to default
                          </button>
                        )}
                        {hasAnyColorOverrides && (
                          <button
                            type="button"
                            onClick={() => persistConfig({ templateColors: {} })}
                            className="text-[10.5px] font-medium text-muted-foreground hover:text-foreground hover:underline"
                          >
                            Reset all colors
                          </button>
                        )}
                        {savedFlash && (
                          <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            Saved
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        title={`Default (${activeRegularDef.defaultAccentLabel || activeRegularDef.defaultAccent})`}
                        onClick={() => setActiveTemplateColor(null)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                          !activeRegularOverride
                            ? 'border-brand-600 bg-brand-50 text-brand-700 ring-1 ring-brand-500/30'
                            : 'border-border bg-background text-foreground hover:border-brand-500/50'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                          style={{ background: activeRegularDef.defaultAccent }}
                        />
                        <span>Default ({activeRegularDef.defaultAccentLabel || 'Signature'})</span>
                      </button>
                      {ACCENT_PRESETS.map((preset) => {
                        const isSelected = Boolean(activeRegularOverride) && activeRegularOverride!.toLowerCase() === (preset.hex || '').toLowerCase();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            title={preset.label}
                            onClick={() => setActiveTemplateColor(preset.hex || activeRegularDef.defaultAccent)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                              isSelected
                                ? 'border-brand-600 bg-brand-50 text-brand-700 ring-1 ring-brand-500/30'
                                : 'border-border bg-background text-foreground hover:border-brand-500/40'
                            }`}
                          >
                            <span
                              className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                              style={{ background: preset.hex }}
                            />
                            <span>{preset.label}</span>
                          </button>
                        );
                      })}
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-medium cursor-pointer hover:border-brand-500/40">
                        <input
                          type="color"
                          value={activeRegularColor}
                          onChange={(e) => setActiveTemplateColor(e.target.value)}
                          className="w-4 h-4 rounded cursor-pointer border-0 p-0 bg-transparent"
                        />
                        <span>Custom</span>
                      </label>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Card B & C: Grouped Header, Legal, Party & Item Table Toggles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-border bg-card p-4 space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground pb-1">Header &amp; Legal</h4>
                <ToggleRow label="Company Name" checked={config.showCompanyName !== false} onChange={(v) => persistConfig({ showCompanyName: v })} />
                <ToggleRow label="Address" checked={config.showCompanyAddress !== false} onChange={(v) => persistConfig({ showCompanyAddress: v })} />
                <ToggleRow label="Phone Number" checked={config.showCompanyPhone !== false} onChange={(v) => persistConfig({ showCompanyPhone: v })} />
                <ToggleRow label="GSTIN" checked={config.showCompanyGstin !== false} onChange={(v) => persistConfig({ showCompanyGstin: v })} />
                <ToggleRow
                  label="Customer Name & Details"
                  checked={activeTab === 'thermal' ? config.thermalShowCustomerDetails !== false : config.showCustomerDetails !== false}
                  onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowCustomerDetails: v } : { showCustomerDetails: v })}
                />
                {activeTab === 'regular' && (
                  <>
                    <ToggleRow label="Copy Checkboxes" checked={Boolean(config.showCopyCheckboxes)} onChange={(v) => persistConfig({ showCopyCheckboxes: v })} />
                    <ToggleRow label="IRN / e-Invoice Block" checked={Boolean(config.showIrnBlock)} onChange={(v) => persistConfig({ showIrnBlock: v })} />
                  </>
                )}
                <ToggleRow label="Reverse Charge Notice" checked={Boolean(config.showReverseCharge)} onChange={(v) => persistConfig({ showReverseCharge: v })} />
              </div>

              <div className="rounded-2xl border border-border bg-card p-4 space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground pb-1">Item Table &amp; Details</h4>
                <ToggleRow label="S.No" checked={Boolean(config.thermalShowItemSNo)} onChange={(v) => persistConfig({ thermalShowItemSNo: v })} />
                <ToggleRow label="HSN / SAC" checked={activeTab === 'thermal' ? Boolean(config.thermalShowHsn) : Boolean(config.colHsn)} onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowHsn: v } : { colHsn: v })} />
                <ToggleRow label="MRP" checked={activeTab === 'thermal' ? Boolean(config.thermalShowMrp) : Boolean(config.colMrp)} onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowMrp: v } : { colMrp: v })} />
                <ToggleRow label="Discount" checked={activeTab === 'thermal' ? Boolean(config.thermalShowDiscount) : Boolean(config.colDiscount)} onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowDiscount: v } : { colDiscount: v })} />
                <ToggleRow label="Units" checked={config.thermalShowUnit !== false} onChange={(v) => persistConfig({ thermalShowUnit: v })} />
                {activeTab === 'regular' && (
                  <>
                    <ToggleRow label="Item Thumbnail Slot" checked={Boolean(config.showItemImage)} onChange={(v) => persistConfig({ showItemImage: v })} />
                    <ToggleRow label="Ship To / Consignee" checked={config.showShipTo !== false} onChange={(v) => persistConfig({ showShipTo: v })} />
                    <ToggleRow label="Transport / E-Way" checked={config.showTransportDetails !== false} onChange={(v) => persistConfig({ showTransportDetails: v })} />
                  </>
                )}
              </div>
            </div>

            {/* Card D: Totals, Taxes, GST & Balances */}
            <div className="rounded-2xl border border-border bg-card p-4 space-y-1.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground pb-1">Totals, GST &amp; Balances</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                <ToggleRow label="Total Item Quantity" checked={config.thermalShowTotalQty !== false} onChange={(v) => persistConfig({ thermalShowTotalQty: v })} />
                <ToggleRow label="Amount with Decimal" checked={config.thermalShowDecimal !== false} onChange={(v) => persistConfig({ thermalShowDecimal: v })} />
                <ToggleRow label="Full GST Tax Breakup" checked={activeTab === 'thermal' ? Boolean(config.thermalShowTax) : Boolean(config.showTaxBreakup)} onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowTax: v } : { showTaxBreakup: v })} />
                <ToggleRow label="GST Cess Column / Row" checked={config.showCess !== false} onChange={(v) => persistConfig({ showCess: v })} />
                <ToggleRow
                  label="Amount in Words"
                  checked={activeTab === 'thermal' ? Boolean(config.thermalShowAmountInWords) : config.showAmountInWords !== false}
                  onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowAmountInWords: v } : { showAmountInWords: v })}
                />
                {activeTab === 'regular' && (
                  <>
                    <ToggleRow label="Tax Amount in Words" checked={Boolean(config.showTaxInWords)} onChange={(v) => persistConfig({ showTaxInWords: v })} />
                    <ToggleRow label="Extra Charges Rows" checked={config.showExtraCharges !== false} onChange={(v) => persistConfig({ showExtraCharges: v })} />
                    <ToggleRow
                      label="Bank Account Details"
                      checked={Boolean(config.showBankDetails)}
                      onChange={(v) => persistConfig({ showBankDetails: v })}
                    />
                  </>
                )}
                <ToggleRow
                  label="Previous / Current Balance"
                  checked={activeTab === 'thermal' ? Boolean(config.thermalShowPrevBalance ?? config.showPreviousBalance) : Boolean(config.showPreviousBalance)}
                  onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowPrevBalance: v, showPreviousBalance: v } : { showPreviousBalance: v })}
                />
                {activeTab === 'thermal' && (
                  <ToggleRow label="Cash Tendered & Change" checked={Boolean(config.showCashTendered)} onChange={(v) => persistConfig({ showCashTendered: v })} />
                )}
                <ToggleRow label="You Saved Banner" checked={activeTab === 'thermal' ? Boolean(config.thermalShowYouSaved) : Boolean(config.showYouSaved)} onChange={(v) => persistConfig(activeTab === 'thermal' ? { thermalShowYouSaved: v } : { showYouSaved: v })} />
                <ToggleRow label="Payment Mode" checked={config.thermalShowPaymentMode !== false} onChange={(v) => persistConfig({ thermalShowPaymentMode: v })} />
                <ToggleRow label="UPI QR Code" checked={Boolean(config.showUpiQr)} onChange={(v) => persistConfig({ showUpiQr: v, thermalShowUpiQr: v })} />
                <div className="sm:col-span-2 text-[10.5px] text-muted-foreground pt-0.5">
                  {effectiveDefaultUpiId ? (
                    <span>
                      Default{isBankFallbackUpi ? ' (Bank)' : ''}: <span className="font-mono font-semibold text-foreground">{effectiveDefaultUpiId}</span> • Unpaid bills only
                    </span>
                  ) : (
                    <span>No default UPI/QR set — unpaid bills will skip the QR section until one is configured in Company / Bank Settings.</span>
                  )}
                </div>
              </div>
            </div>

            {/* Card E: Footer, Declaration & Signatures */}
            <div className="rounded-2xl border border-border bg-card p-4 space-y-3.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Footer &amp; Signatures</h4>

              {activeTab === 'regular' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 pb-1 border-b border-border/50">
                  <ToggleRow label="Declaration Block" checked={config.showDeclaration !== false} onChange={(v) => persistConfig({ showDeclaration: v })} />
                  <ToggleRow label="Customer Signature" checked={Boolean(config.showCustomerSignature)} onChange={(v) => persistConfig({ showCustomerSignature: v })} />
                </div>
              )}

              {/* 1. Terms & Conditions (Customizable & Optional — All Regular & Thermal Templates) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <ToggleRow
                      label="Terms & Conditions"
                      checked={config.showTermsAndConditions !== false}
                      onChange={(v) => persistConfig({ showTermsAndConditions: v })}
                    />
                  </div>
                  {config.showTermsAndConditions !== false && (
                    <button
                      type="button"
                      onClick={() =>
                        void persistConfig({
                          termsAndConditionsText: '1. Goods once sold will not be taken back.',
                        })
                      }
                      className="text-[10.5px] font-semibold text-primary hover:underline shrink-0"
                    >
                      Reset Default
                    </button>
                  )}
                </div>
                {config.showTermsAndConditions !== false && (
                  <textarea
                    rows={3}
                    value={config.termsAndConditionsText ?? '1. Goods once sold will not be taken back.'}
                    onChange={(e) => updateConfig({ termsAndConditionsText: e.target.value })}
                    placeholder="1. Goods once sold will not be taken back."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                  />
                )}
              </div>

              {/* 2. Bill Note (Printed BELOW Terms & Conditions, ABOVE the closing greeting) */}
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <ToggleRow
                  label="Bill Note"
                  checked={config.showFooterNote !== false}
                  onChange={(v) => persistConfig({ showFooterNote: v })}
                />
                {config.showFooterNote !== false && (
                  <textarea
                    rows={2}
                    value={config.thermalFooterText ?? 'Note: Keep this bill safe.'}
                    onChange={(e) => updateConfig({ thermalFooterText: e.target.value })}
                    placeholder="Note: Keep this bill safe."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground"
                  />
                )}
              </div>

              {/* 3. Closing Greeting (Single bottom line, printed ONCE) */}
              <div className="space-y-1.5 pt-2 border-t border-border/50">
                <ToggleRow
                  label="Closing Greeting"
                  checked={config.thermalShowGreeting !== false}
                  onChange={(v) => updateConfig({ thermalShowGreeting: v })}
                />
                {config.thermalShowGreeting !== false && (
                  <input
                    type="text"
                    value={config.thermalGreetingText ?? '*** THANK YOU VISIT AGAIN ***'}
                    onChange={(e) => updateConfig({ thermalGreetingText: e.target.value })}
                    placeholder="*** THANK YOU VISIT AGAIN ***"
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground font-medium"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Modern Studio Live Settings Preview (50%) */}
          <div className="min-w-0 w-full lg:sticky lg:top-0 rounded-2xl border border-border bg-card p-3.5 space-y-2.5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-foreground">Live Settings Preview</span>
                  <span className="inline-flex items-center rounded-md bg-primary/10 text-primary border border-primary/20 px-1.5 py-0.5 text-[10px] font-semibold truncate max-w-[140px]">
                    {activeTemplateName}
                  </span>
                </div>
                <div className="text-[10.5px] text-muted-foreground mt-0.5">
                  {activeTab === 'thermal'
                    ? `${printableMm}mm printable width`
                    : `${config.paperSize === 'A5' ? 'A5' : 'A4'} • ${config.orientation === 'landscape' ? 'Landscape' : 'Portrait'}`}{' '}
                  • {companyMeta.name || 'No company name'}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-lg border border-border bg-secondary/40 p-0.5">
                  {(['paid', 'unpaid'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPreviewPayState(st)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                        previewPayState === st
                          ? 'bg-brand-600 text-brand-contrast'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {st === 'paid' ? 'Paid' : 'Unpaid'}
                    </button>
                  ))}
                </div>
                <div className="hidden sm:inline-flex rounded-lg border border-border bg-secondary/40 p-0.5">
                  {(['fit', '100', '115'] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setPreviewZoom(z)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors ${
                        previewZoom === z ? 'bg-brand-600 text-brand-contrast' : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {z === 'fit' ? 'Fit' : `${z}%`}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowPreviewMobile((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground lg:hidden"
                >
                  {showPreviewMobile ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showPreviewMobile ? 'Hide' : 'Show'}</span>
                </button>
              </div>
            </div>
            <div
              ref={previewContainerRef}
              className={`${showPreviewMobile ? 'block' : 'hidden lg:block'} rounded-xl border border-border bg-slate-200/70 dark:bg-slate-950/70 p-3.5 overflow-y-auto overflow-x-auto max-h-[75vh]`}
            >
              {(() => {
                if (activeTab === 'thermal') {
                  const thermalBaseW = Math.max(printableMm * 4.2, 280);
                  const scale =
                    previewZoom === 'fit'
                      ? Math.min(1, previewBoxWidth / thermalBaseW)
                      : previewZoom === '115'
                        ? 1.15
                        : 1;
                  const thermalH = 720;
                  return (
                    <div
                      className="mx-auto"
                      style={{
                        width: `${Math.round(thermalBaseW * scale)}px`,
                        height: `${Math.round(thermalH * scale)}px`,
                      }}
                    >
                      <iframe
                        title="Print Settings Live Preview"
                        sandbox=""
                        srcDoc={previewHtml}
                        style={{
                          width: `${thermalBaseW}px`,
                          height: `${thermalH}px`,
                          transform: `scale(${scale})`,
                          transformOrigin: 'top left',
                        }}
                        className="rounded-md bg-white border border-slate-300 shadow-lg block"
                      />
                    </div>
                  );
                }

                // Exact paper pixel dimensions @ 96 DPI so Fit scales down without clipping left or right edges
                const isA5 = config.paperSize === 'A5';
                const isLand = config.orientation === 'landscape';
                const paperW = isA5 ? (isLand ? 794 : 559) : isLand ? 1123 : 794;
                const paperH = isA5 ? (isLand ? 559 : 794) : isLand ? 794 : 1123;
                const scale =
                  previewZoom === 'fit'
                    ? Math.min(1, previewBoxWidth / paperW)
                    : previewZoom === '115'
                      ? 1.15
                      : 1;
                return (
                  <div
                    className="mx-auto"
                    style={{
                      width: `${Math.round(paperW * scale)}px`,
                      height: `${Math.round(paperH * scale)}px`,
                    }}
                  >
                    <iframe
                      title="Print Settings Live Preview"
                      sandbox=""
                      srcDoc={previewHtml}
                      style={{
                        width: `${paperW}px`,
                        height: `${paperH}px`,
                        transform: `scale(${scale})`,
                        transformOrigin: 'top left',
                      }}
                      className="rounded-md bg-white border border-slate-300 shadow-lg block"
                    />
                  </div>
                );
              })()}
              {previewPayState === 'unpaid' && previewUpiResolution.reason === 'missing_default_qr' && (
                <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                  No default UPI ID or QR configured — unpaid bills will skip the QR section until one is set.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <PrintTemplateGalleryModal
        isOpen={galleryMode !== null}
        mode={galleryMode || 'thermal'}
        companyName={companyMeta.name}
        selectedTemplateId={
          galleryMode === 'regular' ? config.regularTheme || 'regular_rule7_statutory' : config.thermalTheme || 'thermal_gst_pro_boxed'
        }
        templateColors={config.templateColors || {}}
        onTemplateColorChange={(tplId, hex) => {
          const nextMap = { ...(config.templateColors || {}) };
          if (!hex) {
            delete nextMap[tplId];
          } else {
            nextMap[tplId] = hex;
          }
          persistConfig({ templateColors: nextMap });
        }}
        onResetAllColors={() => persistConfig({ templateColors: {} })}
        onSelect={(templateId) => {
          const mode = galleryMode === 'regular' ? 'regular' : 'thermal';
          const def = getTemplateDefinition(templateId, mode);
          if (mode === 'regular') {
            persistConfig({
              ...(def?.defaultFlags || {}),
              regularTheme: templateId as RegularThemeId,
            });
          } else {
            persistConfig({
              ...(def?.defaultFlags || {}),
              thermalTheme: templateId as ThermalThemeId,
            });
          }
        }}
        onClose={() => setGalleryMode(null)}
      />
    </div>
  );
};
