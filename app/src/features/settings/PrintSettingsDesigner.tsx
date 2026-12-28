import React, { useEffect, useState } from 'react';
import {
  Loader2,
  Printer,
  RefreshCw,
  Receipt,
  Settings2,
  AlertCircle,
} from 'lucide-react';
import { usePrintStore } from '../../store/print.store';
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
  getTemplateDisplayName,
  PrintTemplateGalleryModal,
} from './PrintTemplateGalleryModal';
import { dispatchPrint } from '../../services/print-dispatcher';
import { Button } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';

const MODULE_ROWS: Array<{ key: PrintModuleKey; label: string; hint: string }> = [
  { key: 'sale', label: 'Sale Invoices', hint: 'Standard sales bills' },
  { key: 'pos', label: 'High-Speed POS', hint: 'Counter receipts & cash bills' },
  { key: 'purchase', label: 'Purchase Bills', hint: 'Supplier bills & inward orders' },
  { key: 'reports', label: 'Reports & GST', hint: 'GSTR-1/2/3B, P&L, Balance Sheet' },
  { key: 'accounting', label: 'Accounting & Ledgers', hint: 'Day Book, Journal & Vouchers' },
  { key: 'analytics', label: 'Analytics & Bank Statements', hint: 'Executive reports & bank ledgers' },
];

const SAMPLE_TEST_BILL = {
  title: 'TEST RECEIPT',
  refNumber: 'TEST-001',
  date: new Date().toISOString().slice(0, 10),
  partyName: 'Sample Customer',
  lines: [{ name: 'Sample Item', qty: 1, rate: 100, amount: 100 }],
  taxAmount: 0,
  grandTotal: 100,
  paidAmount: 100,
  balanceDue: 0,
};

export const PrintSettingsDesigner: React.FC = () => {
  const { config, printers, loadConfig, updateConfig, loadPrinters } = usePrintStore();
  const [refreshing, setRefreshing] = useState(false);
  const [testingThermal, setTestingThermal] = useState(false);
  const [testingRegular, setTestingRegular] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [galleryMode, setGalleryMode] = useState<'thermal' | 'regular' | null>(null);

  useEffect(() => {
    void loadConfig();
    void loadPrinters();
  }, [loadConfig, loadPrinters]);

  const handleRefreshPrinters = async () => {
    setRefreshing(true);
    setErrorBanner(null);
    try {
      await loadPrinters();
    } finally {
      setRefreshing(false);
    }
  };

  const handleTestThermal = async () => {
    setTestingThermal(true);
    setErrorBanner(null);
    try {
      const res = await dispatchPrint({
        module: 'pos',
        kind: 'sale',
        title: 'Thermal Test Print',
        forceMode: 'thermal',
        data: SAMPLE_TEST_BILL,
      });
      if (!res.success) {
        setErrorBanner(res.error || 'Thermal test print failed.');
      }
    } finally {
      setTestingThermal(false);
    }
  };

  const handleTestRegular = async () => {
    setTestingRegular(true);
    setErrorBanner(null);
    try {
      const res = await dispatchPrint({
        module: 'reports',
        kind: 'sale',
        title: 'Regular Test Print',
        forceMode: 'normal',
        data: SAMPLE_TEST_BILL,
      });
      if (!res.success) {
        setErrorBanner(res.error || 'Regular test print failed.');
      }
    } finally {
      setTestingRegular(false);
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
    <div className="w-full max-w-4xl min-w-0 space-y-5 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
        <div>
          <h2 className="text-lg font-bold text-foreground">Print Settings</h2>
          <p className="text-xs text-muted-foreground">
            Direct silent printing — zero preview popups. {printers.length} OS printer{printers.length === 1 ? '' : 's'} detected.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefreshPrinters}
          disabled={refreshing}
          className="gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh Printers</span>
        </Button>
      </div>

      {errorBanner && (
        <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* Card 1: Thermal Printer (Bills & POS) */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Thermal Printer (Bills &amp; POS)</h3>
              <p className="text-[11px] text-muted-foreground">Fast 58mm / 80mm receipts with optional hardware auto-cut</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTestThermal}
            disabled={testingThermal}
            className="gap-1.5"
          >
            {testingThermal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            <span>Test Thermal</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2 flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Select Thermal Printer</label>
            <ModernSelect
              value={config.thermalPrinterName || ''}
              onChange={(e) => updateConfig({ thermalPrinterName: e.target.value })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              {renderPrinterOptions()}
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Roll Width</label>
            <ModernSelect
              value={config.thermalPageSize === '2inch' ? '2inch' : '3inch'}
              onChange={(e) => updateConfig({ thermalPageSize: e.target.value as PaperSizeThermal })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="2inch">58mm (2 inch)</option>
              <option value="3inch">80mm (3 inch)</option>
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Thermal Engine</label>
            <ModernSelect
              value={config.thermalEngine || 'driver'}
              onChange={(e) => updateConfig({ thermalEngine: e.target.value as 'driver' | 'escpos' })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="escpos">Native ESC/POS (Fast + Auto-Cut)</option>
              <option value="driver">Windows Driver (Dark)</option>
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Print Darkness</label>
            <ModernSelect
              value={config.thermalDarkness || 'dark'}
              onChange={(e) =>
                updateConfig({ thermalDarkness: e.target.value as 'normal' | 'dark' | 'extra-dark' })
              }
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="normal">Normal</option>
              <option value="dark">Dark (Recommended)</option>
              <option value="extra-dark">Extra Dark</option>
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Copies</label>
            <ModernSelect
              value={String(config.thermalCopies || 1)}
              onChange={(e) => updateConfig({ thermalCopies: Number(e.target.value) })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'Copy' : 'Copies'}
                </option>
              ))}
            </ModernSelect>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-border/60">
          <div className="flex flex-wrap gap-5">
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(config.thermalAutoCut)}
                onChange={(e) => updateConfig({ thermalAutoCut: e.target.checked })}
                className="rounded border-border"
              />
              Auto-Cut Paper
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(config.thermalOpenCashDrawer)}
                onChange={(e) => updateConfig({ thermalOpenCashDrawer: e.target.checked })}
                className="rounded border-border"
              />
              Open Cash Drawer
            </label>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">
              Template: <strong className="text-foreground">{getTemplateDisplayName('thermal', config.thermalTheme)}</strong>
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setGalleryMode('thermal')}
              className="text-xs h-8"
            >
              Select Thermal Template
            </Button>
          </div>
        </div>
      </div>

      {/* Card 2: Regular Printer (A4 / A5 Reports & Invoices) */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Regular Printer (A4 / A5 Reports &amp; Invoices)</h3>
              <p className="text-[11px] text-muted-foreground">Standard laser/inkjet office printer</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTestRegular}
            disabled={testingRegular}
            className="gap-1.5"
          >
            {testingRegular ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
            <span>Test Regular</span>
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="sm:col-span-3 flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Select Regular Printer</label>
            <ModernSelect
              value={config.defaultRegularPrinter || ''}
              onChange={(e) => updateConfig({ defaultRegularPrinter: e.target.value })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              {renderPrinterOptions()}
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Paper Size</label>
            <ModernSelect
              value={config.paperSize === 'A5' ? 'A5' : 'A4'}
              onChange={(e) => updateConfig({ paperSize: e.target.value as PaperSizeRegular })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="A4">A4</option>
              <option value="A5">A5</option>
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Orientation</label>
            <ModernSelect
              value={config.orientation || 'portrait'}
              onChange={(e) => updateConfig({ orientation: e.target.value as 'portrait' | 'landscape' })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </ModernSelect>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-foreground">Copies</label>
            <ModernSelect
              value={String(config.copies || 1)}
              onChange={(e) => updateConfig({ copies: Number(e.target.value) })}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'Copy' : 'Copies'}
                </option>
              ))}
            </ModernSelect>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border/60">
          <span className="text-[11px] text-muted-foreground">
            Template: <strong className="text-foreground">{getTemplateDisplayName('regular', config.regularTheme)}</strong>
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setGalleryMode('regular')}
            className="text-xs h-8"
          >
            Select Regular Template
          </Button>
        </div>
      </div>

      {/* Card 3: Routing, Behavior & Optional Note */}
      <div className="rounded-2xl border border-border bg-card p-5 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <Settings2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Routing, Behavior &amp; Optional Note</h3>
            <p className="text-[11px] text-muted-foreground">Choose which printer handles each module automatically</p>
          </div>
        </div>

        {/* 6-row Module Routing */}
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
                        active === m
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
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

        {/* Auto-Print on Save + Content Toggles */}
        <div className="space-y-3 pt-1">
          <label className="flex items-center gap-2.5 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.autoPrintOnSave)}
              onChange={(e) => updateConfig({ autoPrintOnSave: e.target.checked })}
              className="rounded border-border"
            />
            Auto-Print after Saving Sale / POS Bill
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            {[
              { key: 'showHsnSummary', label: 'Show HSN Summary' },
              { key: 'showUpiQr', label: 'Show UPI QR' },
              { key: 'showYouSaved', label: 'Show "You Saved"' },
              { key: 'showPreviousBalance', label: 'Show Previous Balance' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center gap-2 text-xs text-foreground cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={Boolean((config as any)[item.key])}
                  onChange={(e) => updateConfig({ [item.key]: e.target.checked } as any)}
                  className="rounded border-border"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Optional Footer Note (blank by default) */}
        <div className="flex flex-col gap-1.5 pt-2 border-t border-border/60">
          <label className="text-xs font-medium text-foreground">Optional Footer Note</label>
          <textarea
            rows={2}
            value={config.thermalFooterText || ''}
            onChange={(e) => updateConfig({ thermalFooterText: e.target.value })}
            placeholder="Leave blank to print no note"
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      </div>

      <PrintTemplateGalleryModal
        isOpen={galleryMode !== null}
        mode={galleryMode || 'thermal'}
        selectedTemplateId={
          galleryMode === 'regular' ? config.regularTheme || 'tally' : config.thermalTheme || 'theme2'
        }
        onSelect={(templateId) => {
          if (galleryMode === 'regular') {
            void updateConfig({ regularTheme: templateId as RegularThemeId });
          } else {
            void updateConfig({ thermalTheme: templateId as ThermalThemeId });
          }
        }}
        onClose={() => setGalleryMode(null)}
      />
    </div>
  );
};
