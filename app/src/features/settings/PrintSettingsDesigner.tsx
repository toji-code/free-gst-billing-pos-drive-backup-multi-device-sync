import React, { useEffect, useState } from 'react';
import {
  Printer,
  Palette,
  Layout,
  Sliders,
  CheckCircle2,
  RefreshCw,
  Upload,
  Trash2,
  Download,
  RotateCcw,
  QrCode,
  Sparkles,
  FileText,
  Receipt,
  Lock,
} from 'lucide-react';
import {
  ACCENT_COLOR_PRESETS,
  DEFAULT_MODULE_ROUTING,
  PaperSizeRegular,
  PaperSizeThermal,
  PrintConfig,
  PrintModuleKey,
  PrintModuleRoute,
  REGULAR_THEMES,
  RegularThemeId,
  THERMAL_THEMES,
  ThermalThemeId,
} from '../../types/print';
import { usePrintStore } from '../../store/print.store';
import { Badge } from '../../components/ui/badge';
import { useCompanyStore } from '../../store/company.store';
import { useBankingStore } from '../../store/banking.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { useAuthStore } from '../../store/auth.store';
import { normalizeRole } from '../../utils/role-permissions';
import { cleanSignatureImage } from '../../utils/image-clean';
import {
  SETTINGS_ACTION_BTN_CLASS,
  SETTINGS_INPUT_CLASS,
  SETTINGS_SELECT_CLASS,
  SETTINGS_TEXTAREA_CLASS,
  SettingToggleSwitch,
} from './SettingsPrimitives';
import { RegularInvoiceTemplate } from '../../components/print/RegularInvoiceTemplate';
import { ThermalReceiptTemplate } from '../../components/print/ThermalReceiptTemplate';
import { SalesTransaction, TXN_STATUS_PARTIAL, TXN_SUB_TYPE_STANDARD, TXN_TYPE_SALE_INVOICE } from '../../types/transaction';
import { buildPrintableHtmlDocument } from '../../utils/print-calculations';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol } from '../../utils/currency';

const SAMPLE_PREVIEW_TXN: SalesTransaction = {
  txn_id: 999999,
  txn_date_created: new Date().toISOString(),
  txn_date_modified: new Date().toISOString(),
  txn_name_id: 1,
  customer_name: 'ACME Retailers Pvt Ltd',
  customer_phone: '+91 9876543210',
  customer_gstin: '29ABCDE1234F1Z5',
  customer_address: 'Sarjapur Road, Bengaluru, Karnataka - 560034',
  txn_firm_id: 1,
  txn_cash_amount: 1500,
  txn_balance_amount: 1445,
  txn_total_amount: 2945,
  txn_type: TXN_TYPE_SALE_INVOICE,
  txn_sub_type: TXN_SUB_TYPE_STANDARD,
  txn_date: '02-12-2026',
  txn_due_date: '17-12-2026',
  txn_discount_percent: 0,
  txn_discount_amount: 50,
  txn_tax_amount: 195,
  txn_cgst_amount: 97.5,
  txn_sgst_amount: 97.5,
  txn_igst_amount: 0,
  txn_cess_amount: 0,
  txn_ref_number_char: 'INV-2026-0042',
  txn_status: TXN_STATUS_PARTIAL,
  txn_reverse_charge: 0,
  txn_place_of_supply: '29-Karnataka',
  txn_round_off_amount: 0,
  txn_payment_type_id: 1,
  payment_type_name: 'UPI / Cash',
  txn_notes: 'Deliver before 6 PM at warehouse gate 2.',
  txn_terms: 'Goods once sold will not be taken back without valid invoice.',
  additional_charges: [],
  line_items: [
    {
      lineitem_id: 1,
      lineitem_txn_id: 999999,
      item_id: 1,
      item_name: 'BGS Premium Cotton Shirt',
      item_code: 'SKU-101',
      quantity: 2,
      lineitem_free_quantity: 0,
      priceperunit: 900,
      discount_percent: 0,
      discount_amount: 0,
      lineitem_unit_id: 1,
      unit_name: 'PCS',
      lineitem_tax_id: 2,
      tax_rate: 5,
      lineitem_tax_type: 1,
      cess_percent: 0,
      cess_per_unit: 0,
      hsn_sac_code: '6205',
      mrp: 1250,
      serial_numbers: [],
      conversion_rate: 1,
      total_amount: 1890,
      lineitem_taxable_amount: 1800,
      lineitem_tax_amount: 90,
      lineitem_cgst_amount: 45,
      lineitem_sgst_amount: 45,
      lineitem_igst_amount: 0,
      lineitem_cess_amount: 0,
    },
    {
      lineitem_id: 2,
      lineitem_txn_id: 999999,
      item_id: 2,
      item_name: 'Executive Leather Belt',
      item_code: 'SKU-204',
      quantity: 1,
      lineitem_free_quantity: 0,
      priceperunit: 1000,
      discount_percent: 5,
      discount_amount: 50,
      lineitem_unit_id: 1,
      unit_name: 'PCS',
      lineitem_tax_id: 3,
      tax_rate: 12,
      lineitem_tax_type: 1,
      cess_percent: 0,
      cess_per_unit: 0,
      hsn_sac_code: '4203',
      mrp: 1499,
      batch_number: 'B26-09',
      expiry_date: '12/2028',
      serial_numbers: [],
      conversion_rate: 1,
      total_amount: 1064,
      lineitem_taxable_amount: 950,
      lineitem_tax_amount: 114,
      lineitem_cgst_amount: 57,
      lineitem_sgst_amount: 57,
      lineitem_igst_amount: 0,
      lineitem_cess_amount: 0,
    },
  ],
};

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.readAsDataURL(file);
  });
}

export const PrintSettingsDesigner: React.FC = () => {
  const { config, printers, loadConfig, updateConfig, updateCustomTitle, resetConfig, loadPrinters } =
    usePrintStore();
  const { activeCompany } = useCompanyStore();
  const { accounts, loadAccounts } = useBankingStore();
  const { currentUser, securityStatus } = useAuthStore();
  const canManageSignature =
    normalizeRole(currentUser?.role) === 'OWNER' || !securityStatus?.multiUserStaffEnabled;
  const [autoCleanSig, setAutoCleanSig] = useState(true);
  const [cleaningSig, setCleaningSig] = useState(false);

  const [printerTab, setPrinterTab] = useState<'regular' | 'thermal'>(
    config.thermalMakeDefault ? 'thermal' : 'regular'
  );
  const [regularSubTab, setRegularSubTab] = useState<'layout' | 'colors' | 'options' | 'titles'>('layout');
  const [toast, setToast] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    loadConfig();
    loadPrinters();
    loadAccounts();
  }, [loadConfig, loadPrinters, loadAccounts]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const toggle = (key: keyof PrintConfig, label: string, description?: string) => (
    <div className="flex items-start justify-between gap-3 py-2 px-2 rounded-lg hover:bg-slate-50/80 dark:hover:bg-secondary/40 transition-colors">
      <div className="leading-snug min-w-0">
        <span className="text-[12.5px] font-medium text-slate-800 dark:text-foreground block">{label}</span>
        {description && <span className="text-[11px] text-slate-500 dark:text-muted-foreground">{description}</span>}
      </div>
      <SettingToggleSwitch
        checked={Boolean(config[key])}
        onChange={(checked) => updateConfig({ [key]: checked } as Partial<PrintConfig>)}
      />
    </div>
  );

  const syncSignatureToCompany = async (sigDataUrl: string) => {
    const compKey = activeCompany?.id || 'default';
    if (!sigDataUrl) {
      localStorage.removeItem(`company_sig_${compKey}`);
      localStorage.removeItem(`company_signature_${compKey}`);
    }
    try {
      const profRes = await window.api?.getCompanyProfile?.();
      if (profRes?.success && profRes.profile) {
        await window.api?.updateCompanyProfile?.({
          ...profRes.profile,
          extended: {
            ...(profRes.profile.extended || {}),
            signature_data_url: sigDataUrl,
          },
        });
      } else {
        await window.api?.setSetting?.('company_signature_data_url', sigDataUrl);
      }
    } catch {
      // fallback already mirrored via print store
    }
  };

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoDataUrl' | 'signatureDataUrl',
    label: string
  ) => {
    if (field === 'signatureDataUrl' && !canManageSignature) {
      notify('Only Owner can modify Authorized Signature while Multi-User PIN is enabled');
      return;
    }
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      notify(`${label} must be under 1 MB`);
      return;
    }
    try {
      const rawUrl = await fileToDataUrl(file);
      if (field === 'signatureDataUrl') {
        setCleaningSig(true);
        try {
          const finalUrl = autoCleanSig ? await cleanSignatureImage(rawUrl) : rawUrl;
          await updateConfig({ signatureDataUrl: finalUrl, showSignature: true });
          await syncSignatureToCompany(finalUrl);
          notify(autoCleanSig ? 'Signature cleaned & synced with My Company' : 'Signature uploaded & synced');
        } finally {
          setCleaningSig(false);
        }
      } else {
        await updateConfig({ [field]: rawUrl } as Partial<PrintConfig>);
        notify(`${label} uploaded`);
      }
    } catch {
      notify(`Failed to upload ${label}`);
    }
  };

  const handleCleanExistingSignature = async () => {
    if (!canManageSignature || !config.signatureDataUrl) return;
    setCleaningSig(true);
    try {
      const cleaned = await cleanSignatureImage(config.signatureDataUrl);
      await updateConfig({ signatureDataUrl: cleaned, showSignature: true });
      await syncSignatureToCompany(cleaned);
      notify('Paper background removed — transparent ink synced');
    } finally {
      setCleaningSig(false);
    }
  };

  const handleRemoveSignature = async () => {
    if (!canManageSignature) {
      notify('Only Owner can remove Authorized Signature while Multi-User PIN is enabled');
      return;
    }
    await updateConfig({ signatureDataUrl: '' });
    await syncSignatureToCompany('');
    notify('Signature removed across Print & My Company');
  };

  const handleTestPrint = async () => {
    const root = document.getElementById('settings-live-print-preview');
    if (!root || !window.api?.printHtml) return;
    setBusyAction(true);
    try {
      const isThermal = printerTab === 'thermal';
      const html = buildPrintableHtmlDocument({
        bodyHtml: root.innerHTML,
        title: 'Test Print - Sample Invoice',
        isThermal,
        paperSize: isThermal ? config.thermalPageSize : config.paperSize,
        orientation: config.orientation,
        marginTopMm: config.marginTopMm,
        marginBottomMm: config.marginBottomMm,
        marginLeftMm: config.marginLeftMm,
        marginRightMm: config.marginRightMm,
      });
      const res = await window.api.printHtml(html, {
        silent: false,
        deviceName: isThermal ? config.thermalPrinterName : config.defaultRegularPrinter,
        isThermal,
        paperSize: isThermal ? config.thermalPageSize : config.paperSize,
        orientation: config.orientation,
        copies: 1,
      });
      if (res.success) notify('Test print dispatched');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveSamplePdf = async () => {
    const root = document.getElementById('settings-live-print-preview');
    if (!root || !window.api?.exportPdf) return;
    setBusyAction(true);
    try {
      const isThermal = printerTab === 'thermal';
      const html = buildPrintableHtmlDocument({
        bodyHtml: root.innerHTML,
        title: `Sample_${printerTab}_${config.regularTheme}`,
        isThermal,
        paperSize: isThermal ? config.thermalPageSize : config.paperSize,
        orientation: config.orientation,
        marginTopMm: config.marginTopMm,
        marginBottomMm: config.marginBottomMm,
        marginLeftMm: config.marginLeftMm,
        marginRightMm: config.marginRightMm,
      });
      const res = await window.api.exportPdf(html, {
        defaultFileName: `Sample_${printerTab}_${isThermal ? config.thermalTheme : config.regularTheme}`,
        isThermal,
        paperSize: isThermal ? config.thermalPageSize : config.paperSize,
        orientation: config.orientation,
      });
      if (res.success && res.filePath) {
        notify(`Saved sample PDF to ${res.filePath}`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT PANE: CONTROLS (5 cols) */}
      <div className="lg:col-span-5 space-y-4">
        {/* Module-Wise Printer Routing Card */}
        <div className="rounded-xl border border-border bg-card p-3.5 space-y-2.5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Printer className="w-4 h-4 text-primary" />
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                Module-Wise Printer Routing
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busyAction}
                onClick={async () => {
                  const apiAny = window.api as any;
                  if (typeof apiAny?.printDirectHtml !== 'function') return;
                  setBusyAction(true);
                  try {
                    const html = buildPrintableHtmlDocument({
                      bodyHtml: `<div style="padding:16px;font-family:sans-serif;text-align:center;"><h2>BGS Billing — Normal Test Print</h2><p>A4/A5 Printer OK • ${new Date().toLocaleString('en-IN')}</p></div>`,
                      title: 'Normal Test Print',
                      paperSize: config.paperSize || 'A4',
                    });
                    const res = await apiAny.printDirectHtml({
                      html,
                      mode: 'normal',
                      deviceName: config.defaultRegularPrinter,
                      paperSize: config.paperSize || 'A4',
                      copies: 1,
                    });
                    notify(res.success ? `Sent test page to ${res.printerUsed}` : res.error || 'Normal test print failed');
                  } finally {
                    setBusyAction(false);
                  }
                }}
                className="px-2 py-1 rounded-md border border-border bg-secondary/50 hover:bg-secondary text-[10.5px] font-semibold"
              >
                Test Normal
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={async () => {
                  const apiAny = window.api as any;
                  if (typeof apiAny?.printDirectHtml !== 'function') return;
                  setBusyAction(true);
                  try {
                    const html = buildPrintableHtmlDocument({
                      bodyHtml: `<div style="padding:8px;font-family:monospace;text-align:center;"><strong>BGS BILLING</strong><br/>Thermal Printer OK<br/>${new Date().toLocaleString('en-IN')}</div>`,
                      title: 'Thermal Test Print',
                      isThermal: true,
                      paperSize: config.thermalPageSize || '3inch',
                    });
                    const res = await apiAny.printDirectHtml({
                      html,
                      mode: 'thermal',
                      deviceName: config.thermalPrinterName,
                      paperSize: config.thermalPageSize || '3inch',
                      copies: 1,
                    });
                    notify(res.success ? `Sent test slip to ${res.printerUsed}` : res.error || 'Thermal test print failed');
                  } finally {
                    setBusyAction(false);
                  }
                }}
                className="px-2 py-1 rounded-md border border-border bg-secondary/50 hover:bg-secondary text-[10.5px] font-semibold"
              >
                Test Thermal
              </button>
            </div>
          </div>
          <div className="divide-y divide-border/60">
            <div className="flex items-center justify-between py-2 text-xs">
              <div>
                <div className="font-bold text-foreground">Direct Print by Default</div>
                <div className="text-[10.5px] text-muted-foreground">
                  Print immediately without opening a preview popup
                </div>
              </div>
              <SettingToggleSwitch
                checked={config.directPrintByDefault !== false}
                onChange={(checked) => updateConfig({ directPrintByDefault: checked })}
              />
            </div>
            <div className="flex items-center justify-between py-2 text-xs">
              <div>
                <div className="font-bold text-foreground">Auto-Print after Saving Sale / POS Bill</div>
                <div className="text-[10.5px] text-muted-foreground">
                  Automatically spool receipt when saving a new invoice (default OFF)
                </div>
              </div>
              <SettingToggleSwitch
                checked={Boolean(config.autoPrintOnSave)}
                onChange={(checked) => updateConfig({ autoPrintOnSave: checked })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 py-2 text-[11px]">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Thermal Engine</label>
                <ModernSelect
                  value={config.thermalEngine || 'driver'}
                  onChange={(e) =>
                    updateConfig({ thermalEngine: e.target.value as 'driver' | 'escpos' })
                  }
                  className={SETTINGS_SELECT_CLASS}
                >
                  <option value="driver">Windows Driver (Dark)</option>
                  <option value="escpos">Native ESC/POS (Cut)</option>
                </ModernSelect>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Thermal Darkness</label>
                <ModernSelect
                  value={config.thermalDarkness || 'dark'}
                  onChange={(e) =>
                    updateConfig({
                      thermalDarkness: e.target.value as 'normal' | 'dark' | 'extra-dark',
                    })
                  }
                  className={SETTINGS_SELECT_CLASS}
                >
                  <option value="normal">Normal</option>
                  <option value="dark">Dark (Recommended)</option>
                  <option value="extra-dark">Extra Dark</option>
                </ModernSelect>
              </div>
            </div>
            {(
              [
                ['sale', 'Sale Invoices'],
                ['pos', 'High-Speed POS'],
                ['purchase', 'Purchase Bills & Orders'],
                ['reports', 'Reports & GST'],
                ['accounting', 'Accounting & Ledgers'],
                ['analytics', 'Analytics & Bank Statements'],
              ] as Array<[PrintModuleKey, string]>
            ).map(([key, label]) => {
              const current: PrintModuleRoute =
                config.moduleRouting?.[key] || DEFAULT_MODULE_ROUTING[key];
              return (
                <div key={key} className="flex items-center justify-between py-1.5 text-xs">
                  <span className="font-medium text-foreground">{label}</span>
                  <div className="inline-flex rounded-md border border-border bg-secondary/40 p-0.5 text-[10.5px]">
                    {(['thermal', 'normal'] as PrintModuleRoute[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          updateConfig({
                            moduleRouting: {
                              ...DEFAULT_MODULE_ROUTING,
                              ...(config.moduleRouting || {}),
                              [key]: mode,
                            },
                          })
                        }
                        className={`px-2 py-0.5 rounded font-semibold capitalize transition-colors ${
                          current === mode
                            ? 'bg-primary text-primary-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top Mode Tabs: REGULAR PRINTER | THERMAL PRINTER */}
        <div className="flex border border-border bg-card rounded-xl overflow-hidden shadow-sm">
          <button
            onClick={() => {
              setPrinterTab('regular');
              updateConfig({ defaultMode: 'regular' });
            }}
            className={`flex-1 py-2.5 px-3 text-xs font-bold tracking-wider flex items-center justify-center gap-2 border-b-2 transition-all ${
              printerTab === 'regular'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <FileText className="w-4 h-4" />
            REGULAR PRINTER
          </button>
          <button
            onClick={() => {
              setPrinterTab('thermal');
              updateConfig({ defaultMode: 'thermal' });
            }}
            className={`flex-1 py-2.5 px-3 text-xs font-bold tracking-wider flex items-center justify-center gap-2 border-b-2 transition-all ${
              printerTab === 'thermal'
                ? 'border-primary text-primary bg-primary/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Receipt className="w-4 h-4" />
            THERMAL PRINTER
          </button>
        </div>

        {/* Print Click Behavior Bar (Universal Across Sales & POS) */}
        <div className="p-3 bg-card border border-border rounded-xl shadow-xs space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-foreground">When Print or Save &amp; Print is Clicked (All Sales Pages)</div>
              <div className="text-[10.5px] text-muted-foreground">
                {config.directSilentPrint
                  ? 'Prints directly to your selected printer without opening BGS Print Preview.'
                  : 'Opens BGS Print Preview window so you can review before printing.'}
              </div>
            </div>
            <Badge variant={config.directSilentPrint ? 'success' : 'outline'} className="text-[10px] shrink-0">
              {config.directSilentPrint ? 'Direct Print' : 'Preview First'}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => updateConfig({ directSilentPrint: false })}
              className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold transition-all ${
                !config.directSilentPrint
                  ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Open BGS Print Preview
            </button>
            <button
              type="button"
              onClick={() => updateConfig({ directSilentPrint: true })}
              className={`py-1.5 px-2.5 rounded-lg border text-[11px] font-semibold transition-all ${
                config.directSilentPrint
                  ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              Silent Direct Print
            </button>
          </div>
        </div>

        {printerTab === 'regular' ? (
          <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden text-xs">
            {/* Regular Sub-Tabs (CHANGE LAYOUT | CHANGE COLORS | OPTIONS | TITLES) */}
            <div className="grid grid-cols-4 border-b border-border bg-muted/40">
              {[
                { id: 'layout', label: 'LAYOUT', icon: Layout },
                { id: 'colors', label: 'COLORS', icon: Palette },
                { id: 'options', label: 'FIELDS', icon: Sliders },
                { id: 'titles', label: 'TITLES', icon: FileText },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setRegularSubTab(t.id as any)}
                    className={`py-2.5 px-1 text-[11px] font-bold flex items-center justify-center gap-1 border-b-2 transition-all ${
                      regularSubTab === t.id
                        ? 'border-primary text-primary bg-card'
                        : 'border-transparent text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="p-4 space-y-5 max-h-[68vh] overflow-y-auto">
              {regularSubTab === 'layout' && (
                <>
                  {/* 15 Theme Grid */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-foreground">
                        Invoice Layout Themes ({REGULAR_THEMES.length})
                      </span>
                      <span className="text-[10px] text-primary font-semibold uppercase">
                        {REGULAR_THEMES.find((t) => t.id === config.regularTheme)?.name || config.regularTheme}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {REGULAR_THEMES.map((t) => (
                        <button
                          key={t.id}
                          onClick={() => updateConfig({ regularTheme: t.id as RegularThemeId })}
                          className={`p-2.5 rounded-lg border text-left transition-all ${
                            config.regularTheme === t.id
                              ? 'border-primary bg-primary/10 ring-1 ring-primary'
                              : 'border-border hover:bg-secondary/60'
                          }`}
                        >
                          <div className="font-bold text-foreground text-[11.5px]">{t.name}</div>
                          <div className="text-[10px] text-muted-foreground">{t.subtitle}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Printer Hardware & Paper Setup */}
                  <div className="pt-3 border-t border-border space-y-3">
                    <span className="font-bold text-foreground block">
                      Printer Setup, Paper Size &amp; Copies
                    </span>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-semibold text-muted-foreground">
                          Default Regular Printer
                        </label>
                        <button
                          onClick={() => loadPrinters()}
                          className="text-[10px] text-primary flex items-center gap-1 hover:underline"
                        >
                          <RefreshCw className="w-3 h-3" /> Refresh
                        </button>
                      </div>
                      <ModernSelect
                        value={config.defaultRegularPrinter}
                        onChange={(e) => updateConfig({ defaultRegularPrinter: e.target.value })}
                        className="w-full h-9 px-3 text-[13px] font-medium rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
                      >
                        <option value="">Always Ask / System Default</option>
                        {printers.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.displayName || p.name} {p.isDefault ? '(System Default)' : ''}
                          </option>
                        ))}
                      </ModernSelect>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                          Paper Size
                        </label>
                        <ModernSelect
                          value={config.paperSize}
                          onChange={(e) =>
                            updateConfig({ paperSize: e.target.value as PaperSizeRegular })
                          }
                          className="w-full h-9 px-3 text-[13px] font-medium rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground"
                        >
                          <option value="A4">A4 (210 x 297 mm)</option>
                          <option value="A5">A5 (148 x 210 mm)</option>
                          <option value="Letter">US Letter</option>
                        </ModernSelect>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                          Orientation
                        </label>
                        <ModernSelect
                          value={config.orientation}
                          onChange={(e) =>
                            updateConfig({ orientation: e.target.value as 'portrait' | 'landscape' })
                          }
                          className="w-full h-9 px-3 text-[13px] font-medium rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground"
                        >
                          <option value="portrait">Portrait</option>
                          <option value="landscape">Landscape</option>
                        </ModernSelect>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                          Text Size
                        </label>
                        <ModernSelect
                          value={config.textSizeScale}
                          onChange={(e) => updateConfig({ textSizeScale: e.target.value as any })}
                          className="w-full h-9 px-3 text-[13px] font-medium rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground"
                        >
                          <option value="small">Compact (Small)</option>
                          <option value="medium">Balanced (Medium)</option>
                          <option value="large">Readable (Large)</option>
                        </ModernSelect>
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                          Default Copies
                        </label>
                        <ModernSelect
                          value={config.copies}
                          onChange={(e) => updateConfig({ copies: Number(e.target.value) })}
                          className="w-full h-9 px-3 text-[13px] font-medium rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground"
                        >
                          <option value={1}>1 Copy</option>
                          <option value={2}>2 Copies (Orig + Dup)</option>
                          <option value={3}>3 Copies (Orig + Dup + Trip)</option>
                        </ModernSelect>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          ['marginTopMm', 'Top mm'],
                          ['marginBottomMm', 'Bottom mm'],
                          ['marginLeftMm', 'Left mm'],
                          ['marginRightMm', 'Right mm'],
                        ] as const
                      ).map(([k, lbl]) => (
                        <div key={k}>
                          <label className="text-[10px] text-muted-foreground block mb-0.5">
                            {lbl}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={25}
                            value={config[k]}
                            onChange={(e) => updateConfig({ [k]: Number(e.target.value) || 0 })}
                            className={`${SETTINGS_INPUT_CLASS} w-full font-mono text-center`}
                          />
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2 items-center">
                      <div>
                        <label className="text-[10.5px] text-muted-foreground block mb-0.5">
                          Minimum Item Rows
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={15}
                          value={config.minEmptyRows}
                          onChange={(e) =>
                            updateConfig({ minEmptyRows: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full h-8 px-2 rounded border border-border bg-background font-mono"
                        />
                      </div>
                      <div className="pt-4">
                        {toggle('expandTableToPage', 'Expand table height')}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {regularSubTab === 'colors' && (
                <div className="space-y-4">
                  <div>
                    <span className="font-bold text-foreground block mb-2">
                      Invoice Accent Color
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {ACCENT_COLOR_PRESETS.map((c) => (
                        <button
                          key={c.hex}
                          onClick={() =>
                            updateConfig({ accentColor: c.hex, blackAndWhiteMode: false })
                          }
                          className={`flex items-center gap-2.5 p-2 rounded-lg border text-left transition-all ${
                            !config.blackAndWhiteMode && config.accentColor === c.hex
                              ? 'border-primary bg-primary/10 font-bold'
                              : 'border-border hover:bg-secondary/50'
                          }`}
                        >
                          <span
                            className="w-5 h-5 rounded-full border border-white/20 shrink-0"
                            style={{ backgroundColor: c.hex }}
                          />
                          <span className="text-[11px]">{c.name}</span>
                        </button>
                      ))}
                    </div>

                    <div className="mt-3 flex items-center gap-3">
                      <label className="font-semibold text-muted-foreground">Custom Hex:</label>
                      <input
                        type="color"
                        value={config.accentColor}
                        onChange={(e) =>
                          updateConfig({ accentColor: e.target.value, blackAndWhiteMode: false })
                        }
                        className="w-9 h-7 rounded cursor-pointer border border-border bg-transparent"
                      />
                      <span className="font-mono text-[11px] uppercase">{config.accentColor}</span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-border">
                    {toggle(
                      'blackAndWhiteMode',
                      'Print in Black & White (Ink-Saver Mode)',
                      'Forces pure monochrome ink across borders, headers, and highlights'
                    )}
                  </div>

                  {/* Logo & Signature Upload */}
                  <div className="pt-3 border-t border-border space-y-3">
                    <span className="font-bold text-foreground block">
                      Company Logo &amp; Authorized Signature
                    </span>

                    <div className="p-2.5 rounded-lg border border-border bg-secondary/20 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">Company Logo</span>
                        <div className="flex items-center gap-2">
                          <label className="px-2.5 py-1 rounded bg-primary text-primary-foreground cursor-pointer font-semibold flex items-center gap-1 text-[11px]">
                            <Upload className="w-3 h-3" /> Upload
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleImageUpload(e, 'logoDataUrl', 'Company Logo')}
                            />
                          </label>
                          {config.logoDataUrl && (
                            <button
                              onClick={() => updateConfig({ logoDataUrl: '' })}
                              className="p-1 text-red-500 hover:bg-red-500/10 rounded"
                              title="Remove Logo"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-muted-foreground">Position:</span>
                        {(['left', 'center', 'right'] as const).map((pos) => (
                          <button
                            key={pos}
                            onClick={() => updateConfig({ logoPosition: pos })}
                            className={`px-2 py-0.5 rounded border text-[10.5px] capitalize ${
                              config.logoPosition === pos
                                ? 'border-primary bg-primary/10 text-primary font-bold'
                                : 'border-border'
                            }`}
                          >
                            {pos}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg border border-border bg-secondary/20 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">Signature Image</span>
                          {!canManageSignature && (
                            <Badge variant="outline" className="text-[10px] gap-1 text-amber-600 border-amber-500/30 px-1.5 py-0">
                              <Lock className="w-2.5 h-2.5" /> Owner Only
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <label
                            className={`h-8 px-2.5 rounded-lg font-semibold flex items-center gap-1 text-xs ${
                              canManageSignature && !cleaningSig
                                ? 'bg-primary text-primary-foreground cursor-pointer hover:opacity-90'
                                : 'bg-muted text-muted-foreground opacity-60 cursor-not-allowed pointer-events-none'
                            }`}
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{config.signatureDataUrl ? 'Change' : 'Upload'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={!canManageSignature || cleaningSig}
                              className="hidden"
                              onChange={(e) =>
                                handleImageUpload(e, 'signatureDataUrl', 'Signature Image')
                              }
                            />
                          </label>
                          <button
                            type="button"
                            disabled={!config.signatureDataUrl || !canManageSignature || cleaningSig}
                            onClick={() => void handleRemoveSignature()}
                            className="h-8 px-2.5 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                            title="Remove Signature"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove Signature</span>
                          </button>
                        </div>
                      </div>

                      {config.signatureDataUrl && (
                        <div className="flex items-center justify-between gap-2 p-2 rounded-lg border border-border/70 bg-white dark:bg-slate-900">
                          <img
                            src={config.signatureDataUrl}
                            alt="Signature Preview"
                            className="max-h-12 max-w-[160px] object-contain"
                          />
                          <button
                            type="button"
                            disabled={!canManageSignature || cleaningSig}
                            onClick={() => void handleCleanExistingSignature()}
                            className="h-7 px-2 rounded-md border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/10 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>{cleaningSig ? 'Cleaning...' : 'Clean Background'}</span>
                          </button>
                        </div>
                      )}

                      <label className="inline-flex items-center gap-2 text-[11px] font-medium text-muted-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoCleanSig}
                          disabled={!canManageSignature}
                          onChange={(e) => setAutoCleanSig(e.target.checked)}
                          className="rounded accent-primary"
                        />
                        <span>Auto-Clean Paper Background (Transparent Ink)</span>
                      </label>

                      <input
                        type="text"
                        value={config.signatureLabel}
                        onChange={(e) => updateConfig({ signatureLabel: e.target.value })}
                        placeholder="Authorised Signatory"
                        className="w-full h-8 px-2.5 rounded-lg border border-border bg-background text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {regularSubTab === 'options' && (
                <div className="space-y-4">
                  {/* Header & Party */}
                  <div>
                    <span className="font-bold text-foreground block mb-1.5">
                      Header &amp; Party Info
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {toggle('showLogo', 'Company Logo')}
                      {toggle('showCompanyName', 'Company Name')}
                      {toggle('showCompanyAddress', 'Address & State')}
                      {toggle('showCompanyGstin', 'Company GSTIN')}
                      {toggle('showCompanyPhone', 'Phone Number')}
                      {toggle('showInvoiceTime', 'Invoice Time')}
                      {toggle('showPartyAddress', 'Party Address')}
                      {toggle('showPartyPhone', 'Party Phone')}
                      {toggle('showPartyGstin', 'Party GSTIN')}
                      {toggle('showPlaceOfSupply', 'Place of Supply')}
                      {toggle('showPaymentTerms', 'Payment Mode')}
                    </div>
                    <div className="mt-1.5 border border-amber-500/30 bg-amber-500/5 rounded-lg p-1">
                      {toggle(
                        'showPreviousBalance',
                        'Previous Party Balance Reminder Box',
                        'Shown separately so Grand Total never gets inflated'
                      )}
                    </div>
                  </div>

                  {/* Item Table Columns */}
                  <div className="pt-3 border-t border-border">
                    <span className="font-bold text-foreground block mb-1.5">
                      Item Table Columns
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {toggle('colHsn', 'HSN / SAC Code')}
                      {toggle('colMrp', 'MRP Column')}
                      {toggle('colQty', 'Quantity')}
                      {toggle('colFreeQty', 'Free Qty')}
                      {toggle('colUnit', 'Unit (PCS/KG)')}
                      {toggle('colBatch', 'Batch No.')}
                      {toggle('colExpiry', 'Expiry Date')}
                      {toggle('colDiscount', 'Discount')}
                      {toggle('colTaxPercent', 'GST Rate %')}
                      {toggle('colTaxAmount', 'GST Amount')}
                      {toggle('colItemDescription', 'Item Code / Desc')}
                    </div>
                  </div>

                  {/* Totals, You Saved & HSN */}
                  <div className="pt-3 border-t border-border space-y-1">
                    <span className="font-bold text-foreground block mb-1">
                      Totals, Compliance &amp; Savings
                    </span>
                    <div className="border border-emerald-500/30 bg-emerald-500/5 rounded-lg p-1">
                      {toggle(
                        'showYouSaved',
                        `Show "You Saved ${getActiveCurrencySymbol()}X" (MRP & Discount Savings)`,
                        'Highlights customer savings on MRP across items & bills'
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {toggle('showTaxBreakup', 'CGST/SGST/IGST Split')}
                      {toggle('showHsnSummary', 'HSN/SAC Summary Table')}
                      {toggle('showAmountInWords', 'Amount in Words')}
                      {toggle('showReceivedBalance', 'Received & Balance')}
                    </div>
                  </div>

                  {/* Bank & Dynamic UPI QR */}
                  <div className="pt-3 border-t border-border space-y-2">
                    <span className="font-bold text-foreground flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-primary" />
                      Bank Details &amp; Dynamic UPI QR
                    </span>
                    {toggle('showBankDetails', 'Print Bank Account Details')}
                    {toggle('showUpiQr', 'Print Dynamic UPI Payment QR Code')}
                    {toggle(
                      'upiQrOnlyWhenBalanceDue',
                      'Only show UPI QR when balance due > 0'
                    )}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div>
                        <label className="text-[10.5px] text-muted-foreground block mb-0.5">
                          Business UPI ID
                        </label>
                        <input
                          type="text"
                          value={config.upiId}
                          onChange={(e) => updateConfig({ upiId: e.target.value })}
                          placeholder="merchant@okicici"
                          className={`${SETTINGS_INPUT_CLASS} w-full font-mono`}
                        />
                      </div>
                      <div>
                        <label className="text-[10.5px] text-muted-foreground block mb-0.5">
                          Payee Name
                        </label>
                        <input
                          type="text"
                          value={config.upiPayeeName}
                          onChange={(e) => updateConfig({ upiPayeeName: e.target.value })}
                          placeholder={activeCompany?.name || 'Business Name'}
                          className={`${SETTINGS_INPUT_CLASS} w-full`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Footer & Signatures */}
                  <div className="pt-3 border-t border-border space-y-2">
                    <span className="font-bold text-foreground block">
                      Footer, Terms &amp; Signatories
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {toggle('showTerms', 'Terms & Conditions')}
                      {toggle('showDescription', 'Bill Notes / Desc')}
                      {toggle('showSignature', 'Authorized Signatory')}
                      {toggle('showCustomerSignature', 'Customer Signature')}
                      {toggle('showReceivedBy', 'Received By Line')}
                      {toggle('showDeliveredBy', 'Delivered By Line')}
                      {toggle('showJurisdiction', 'Jurisdiction Clause')}
                      {toggle('showComputerGeneratedNote', 'Computer Generated Note')}
                    </div>
                    <div>
                      <label className="text-[10.5px] text-muted-foreground block mb-0.5">
                        Default Terms &amp; Conditions
                      </label>
                      <textarea
                        rows={2}
                        value={config.defaultTerms}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateConfig({ defaultTerms: val });
                          void useAppSettingsStore.getState().setSetting('txn_default_sale_terms', val);
                        }}
                        className={`${SETTINGS_TEXTAREA_CLASS} text-[12px]`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {regularSubTab === 'titles' && (
                <div className="space-y-2.5">
                  <span className="font-bold text-foreground block">
                    Custom Print Document Headings
                  </span>
                  {(
                    [
                      ['sale', 'Sale Invoice'],
                      ['pos', 'POS Receipt'],
                      ['estimate', 'Estimate / Quotation'],
                      ['proforma', 'Proforma Invoice'],
                      ['saleOrder', 'Sale Order'],
                      ['deliveryChallan', 'Delivery Challan'],
                      ['creditNote', 'Credit Note'],
                      ['purchase', 'Purchase Bill'],
                      ['purchaseOrder', 'Purchase Order'],
                      ['debitNote', 'Debit Note'],
                      ['paymentIn', 'Payment-In Receipt'],
                      ['paymentOut', 'Payment-Out Voucher'],
                      ['expense', 'Expense Voucher'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className="grid grid-cols-12 items-center gap-2">
                      <label className="col-span-5 text-muted-foreground font-medium">
                        {label}
                      </label>
                      <input
                        type="text"
                        value={config.customTitles[key]}
                        onChange={(e) => updateCustomTitle(key, e.target.value)}
                        className="col-span-7 h-7 px-2 rounded border border-border bg-background font-semibold"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* THERMAL PRINTER CONTROLS */
          <div className="bg-card border border-border rounded-xl shadow-sm p-4 space-y-4 text-xs max-h-[73vh] overflow-y-auto">
            <div>
              <span className="font-bold text-foreground block mb-2">Thermal Layout Themes (4)</span>
              <div className="grid grid-cols-4 gap-2">
                {THERMAL_THEMES.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => updateConfig({ thermalTheme: t.id as ThermalThemeId })}
                    className={`p-2 rounded-lg border text-center transition-all ${
                      config.thermalTheme === t.id
                        ? 'border-primary bg-primary/10 text-primary font-bold ring-1 ring-primary'
                        : 'border-border hover:bg-secondary'
                    }`}
                  >
                    <div className="font-bold text-[11px]">{t.name}</div>
                    <div className="text-[9.5px] text-muted-foreground">{t.subtitle}</div>
                  </button>
                ))}
              </div>
            </div>

            {toggle(
              'thermalMakeDefault',
              'Make Thermal Printer Default for Invoices & POS',
              'Opens Print Preview in Thermal mode by default'
            )}

            <div className="pt-2 border-t border-border">
              <span className="font-bold text-foreground block mb-2">Thermal Paper Width</span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: '2inch', label: '2 Inch (58mm)' },
                  { id: '3inch', label: '3 Inch (80mm)' },
                  { id: '4inch', label: '4 Inch (104mm)' },
                ].map((sz) => (
                  <button
                    key={sz.id}
                    onClick={() => updateConfig({ thermalPageSize: sz.id as PaperSizeThermal })}
                    className={`py-2 px-2 rounded-lg border font-semibold transition-all ${
                      config.thermalPageSize === sz.id
                        ? 'border-blue-600 bg-blue-600 text-white shadow'
                        : 'border-border hover:bg-secondary'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-border">
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                  Target Thermal Printer
                </label>
                <ModernSelect
                  value={config.thermalPrinterName}
                  onChange={(e) => updateConfig({ thermalPrinterName: e.target.value })}
                  className="w-full h-9 px-3 text-[13px] font-medium rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground"
                >
                  <option value="">System Default / Prompt</option>
                  {printers.map((p) => (
                    <option key={p.name} value={p.name}>
                      {p.displayName || p.name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
                  Extra Feed Lines (End)
                </label>
                <input
                  type="number"
                  min={0}
                  max={6}
                  value={config.thermalExtraLines}
                  onChange={(e) =>
                    updateConfig({ thermalExtraLines: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-9 px-3 text-[13px] font-mono rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-slate-800 dark:text-foreground"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-border space-y-1">
              <span className="font-bold text-foreground block mb-1">
                Thermal Hardware &amp; Receipt Content
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                {toggle('thermalBoldHeaders', 'Use Text Styling (Bold)')}
                {toggle('thermalAutoCut', 'Auto Cut Paper')}
                {toggle('thermalShowUpiQr', 'Print Dynamic UPI QR')}
                {toggle('thermalShowYouSaved', 'Show "You Saved" MRP')}
                {toggle('thermalShowMrp', 'Print Item MRP')}
                {toggle('thermalShowHsn', 'Print Item HSN')}
                {toggle('thermalShowBatch', 'Print Batch Info')}
                {toggle('thermalShowTax', 'Print GST Tax Split')}
                {toggle('thermalShowPrevBalance', 'Prev Balance Reminder')}
                {toggle('thermalShowGstin', 'Print Company GSTIN')}
                {toggle('thermalShowTerms', 'Print Terms & Footer')}
              </div>
              <div className="pt-2">
                <label className="text-[10.5px] text-muted-foreground block mb-0.5">
                  Thermal Footer Message
                </label>
                <input
                  type="text"
                  value={config.thermalFooterText}
                  onChange={(e) => updateConfig({ thermalFooterText: e.target.value })}
                  className="w-full h-7 px-2 rounded border border-border bg-background font-mono"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* RIGHT PANE: LIVE INTERACTIVE PRINT PREVIEW (7 cols) */}
      <div className="lg:col-span-7 bg-slate-100 dark:bg-slate-900/80 border border-border rounded-xl shadow-sm p-4 sticky top-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <span className="text-xs font-bold uppercase tracking-wider text-foreground">
              Live Interactive Preview ({printerTab === 'regular' ? (REGULAR_THEMES.find((t) => t.id === config.regularTheme)?.name || config.regularTheme) : (THERMAL_THEMES.find((t) => t.id === config.thermalTheme)?.name || config.thermalTheme)})
            </span>
          </div>

          <div className="flex items-center gap-2">
            {toast && (
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mr-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> {toast}
              </span>
            )}
            <button
              onClick={() => {
                resetConfig();
                notify('Reset print settings to defaults');
              }}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-medium flex items-center gap-1"
              title="Reset Defaults"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button
              onClick={handleSaveSamplePdf}
              disabled={busyAction}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" /> Sample PDF
            </button>
            <button
              onClick={handleTestPrint}
              disabled={busyAction}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              <Printer className="w-3.5 h-3.5" /> Test Print
            </button>
          </div>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-3 bg-slate-200/70 dark:bg-slate-950/60 rounded-lg flex justify-center">
          <div
            id="settings-live-print-preview"
            className={printerTab === 'regular' ? 'w-full max-w-[740px]' : 'w-fit'}
          >
            {printerTab === 'regular' ? (
              <div className="shadow-lg bg-white">
                <RegularInvoiceTemplate
                  kind="sale"
                  transaction={SAMPLE_PREVIEW_TXN}
                  config={config}
                  company={activeCompany}
                  bankAccounts={accounts}
                  previousPartyBalance={1000}
                  copyLabel={config.copies > 1 ? config.copyLabels[0] : undefined}
                />
              </div>
            ) : (
              <div className="shadow-lg bg-white">
                <ThermalReceiptTemplate
                  kind="sale"
                  transaction={SAMPLE_PREVIEW_TXN}
                  config={config}
                  company={activeCompany}
                  bankAccounts={accounts}
                  previousPartyBalance={1000}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
