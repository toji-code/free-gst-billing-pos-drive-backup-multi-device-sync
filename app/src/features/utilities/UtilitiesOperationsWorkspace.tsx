import React, { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Barcode,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  FileSpreadsheet,
  FolderCheck,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { useItemStore } from '../../store/item.store';
import { useTaxStore } from '../../store/tax.store';
import { useInventoryStore } from '../../store/inventory.store';
import { AppRoute } from '../../types/route';
import {
  BulkSpreadsheetItemUpdate,
  BusinessSetupChecklist,
  SalesmanPerformanceRow,
} from '../../types/utilities';
import { exportReportToExcel, exportToCsv } from '../../utils/export-utils';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

// ===========================================================================
// 2. SET UP MY BUSINESS — GUIDED INTERACTIVE CHECKLIST
// ===========================================================================
export const SetupBusinessWorkspace: React.FC = () => {
  useActiveCurrencySymbol();
  const { setCurrentRoute } = useUIStore();
  const [checklist, setChecklist] = useState<BusinessSetupChecklist | null>(null);
  const [loading, setLoading] = useState(true);

  const loadChecklist = async () => {
    setLoading(true);
    try {
      const res = await window.api.getBusinessSetupStatus();
      if (res.success && res.checklist) setChecklist(res.checklist);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadChecklist();
  }, []);

  if (loading || !checklist) {
    return (
      <div className="bg-card border border-border rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        Scanning live SQLite setup completeness...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-card border border-border rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-indigo-600">
            Interactive Company Readiness Checklist
          </div>
          <h2 className="text-xl font-bold">
            {checklist.completedCount} of {checklist.totalSteps} Setup Milestones Completed
          </h2>
          <p className="text-xs text-muted-foreground">
            Checked live against `kb_firms`, `kb_bank_accounts`, `stores`, `kb_items`, `kb_names`, and `urp_users`.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="relative w-20 h-20 flex items-center justify-center">
            <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
              <circle cx="40" cy="40" r="32" fill="none" stroke="currentColor" strokeWidth="7" className="text-secondary" />
              <circle
                cx="40"
                cy="40"
                r="32"
                fill="none"
                stroke="#4f46e5"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 32}
                strokeDashoffset={2 * Math.PI * 32 * (1 - checklist.percentComplete / 100)}
              />
            </svg>
            <span className="absolute text-sm font-black">{checklist.percentComplete}%</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadChecklist}>
            Re-Check
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {checklist.steps.map((st) => (
          <div
            key={st.id}
            className={`p-4 rounded-2xl border flex items-start justify-between gap-4 transition-all ${
              st.completed
                ? 'bg-emerald-500/5 border-emerald-500/30'
                : 'bg-card border-border hover:border-indigo-400'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {st.completed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="text-sm font-bold">{st.title}</span>
              </div>
              <p className="text-xs text-muted-foreground">{st.description}</p>
              <div className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 pt-1">
                {st.detailText}
              </div>
            </div>

            <Button
              size="sm"
              variant={st.completed ? 'outline' : 'primary'}
              onClick={() => setCurrentRoute(st.targetRoute as AppRoute)}
              className="shrink-0"
            >
              {st.completed ? 'Review' : 'Configure'}
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
};

// ===========================================================================
// 3. ACCOUNTANT / CA ACCESS (READ-ONLY LOGIN + 1-CLICK CA AUDIT PACKAGE)
// ===========================================================================
export const AccountantAccessWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const [caUsers, setCaUsers] = useState<any[]>([]);
  const [username, setUsername] = useState('ca_auditor');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('4488');
  const [creating, setCreating] = useState(false);

  const [generatingPkg, setGeneratingPkg] = useState(false);
  const [lastPkgResult, setLastPkgResult] = useState<{
    packageDir: string;
    filesCreated: string[];
  } | null>(null);
  const [driveStatus, setDriveStatus] = useState<any>(null);
  const [uploadingDrive, setUploadingDrive] = useState(false);

  const loadData = async () => {
    const [uRes, gRes] = await Promise.all([
      window.api.listUsers(),
      window.api.getGoogleCloudStatus?.(),
    ]);
    if (uRes.success && Array.isArray(uRes.users)) {
      setCaUsers(uRes.users.filter((u) => u.role === 'ACCOUNTANT'));
    }
    if (gRes) setDriveStatus(gRes);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleCreateCaUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      onFeedback('error', 'Enter a CA username.');
      return;
    }
    setCreating(true);
    try {
      const res = await window.api.createUser({
        username: username.trim(),
        email: email.trim() || undefined,
        password: password || undefined,
        role: 'ACCOUNTANT',
        pin: pin.trim() || undefined,
      });
      if (res.success) {
        onFeedback('success', `Read-only ACCOUNTANT login "${username.trim()}" created cleanly.`);
        await loadData();
      } else {
        onFeedback('error', res.error || 'Could not create CA account.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleGenerateAuditPackage = async () => {
    setGeneratingPkg(true);
    try {
      const res = await window.api.generateCaAuditPackage();
      if (res.canceled) return;
      if (res.success && res.packageDir) {
        setLastPkgResult({
          packageDir: res.packageDir,
          filesCreated: res.filesCreated || [],
        });
        onFeedback(
          'success',
          `Generated ${res.filesCreated?.length || 7} CA Audit files inside "${res.packageDir}".`
        );
      } else {
        onFeedback('error', res.error || 'Audit package generation failed.');
      }
    } finally {
      setGeneratingPkg(false);
    }
  };

  const handleUploadDriveBackup = async () => {
    setUploadingDrive(true);
    try {
      const res = await window.api.createGoogleCloudBackup();
      if (res.success) {
        onFeedback('success', 'Uploaded encrypted company audit snapshot to Google Drive cleanly.');
      } else {
        onFeedback('error', res.error || 'Connect Google Drive in Sync & Backup first.');
      }
    } finally {
      setUploadingDrive(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Mode 1: Local Read-Only CA Account */}
      <div className="lg:col-span-6 bg-card border border-border rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-600 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold">Option 1 — Read-Only Accountant / CA Login (`urp_users`)</h3>
            <p className="text-xs text-muted-foreground">
              Permits full access to Accounting, Reports, GST & Vouchers without editing settings or company deletions.
            </p>
          </div>
        </div>

        <form onSubmit={handleCreateCaUser} className="space-y-3 border border-border rounded-xl p-4 bg-secondary/30">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                CA Username*
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Quick Switch PIN (4 digits)
              </label>
              <input
                type="text"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                maxLength={6}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                CA Email (Optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ca@firm.in"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Password (Optional)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Login password"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" size="sm" variant="primary" disabled={creating}>
              {creating ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <UserPlus className="w-3.5 h-3.5 mr-1" />}
              Create Read-Only CA Account
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(
                  `Role: ACCOUNTANT (Read-Only)\nUsername: ${username}\nPIN: ${pin}${email ? `\nEmail: ${email}` : ''}`
                );
                onFeedback('info', 'Copied CA login credentials to clipboard.');
              }}
            >
              <Copy className="w-3.5 h-3.5 mr-1" />
              Copy CA Credentials
            </Button>
          </div>
        </form>

        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase text-muted-foreground">
            Existing Accountant Logins ({caUsers.length})
          </div>
          {caUsers.length === 0 ? (
            <div className="text-xs text-muted-foreground p-3 border border-dashed border-border rounded-xl">
              No `ACCOUNTANT` role users created yet.
            </div>
          ) : (
            <div className="space-y-1.5">
              {caUsers.map((u) => (
                <div
                  key={u.user_id}
                  className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-background text-xs"
                >
                  <div>
                    <span className="font-bold">{u.username}</span>
                    {u.email && <span className="ml-2 text-muted-foreground">({u.email})</span>}
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 text-[10px] font-bold">
                    {u.role} • {u.has_pin ? 'PIN Protected' : 'Password'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Mode 2: 1-Click Statutory Audit Bundle */}
      <div className="lg:col-span-6 bg-card border border-border rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
            <FolderCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold">Option 2 — 1-Click CA Statutory Audit Package</h3>
            <p className="text-xs text-muted-foreground">
              Generates ready-to-file books in one folder for GST filing & annual tax audit.
            </p>
          </div>
        </div>

        <ul className="text-xs space-y-1.5 bg-secondary/40 p-4 rounded-xl border border-border">
          <li>✓ `Trial_Balance.xlsx` & `Profit_Loss_and_Summary.xlsx`</li>
          <li>✓ `Day_Book.xlsx` (Complete Non-Cancelled Vouchers)</li>
          <li>✓ `Party_Outstanding.xlsx` & `Stock_Valuation.xlsx`</li>
          <li>✓ `GSTR1_Report.json` & `GSTR3B_Summary.xlsx`</li>
          <li>✓ `TallyPrime_Export.xml` (Full TallyPrime Compatible Envelope)</li>
        </ul>

        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="primary"
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
            disabled={generatingPkg}
            onClick={handleGenerateAuditPackage}
          >
            {generatingPkg ? (
              <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
            ) : (
              <Download className="w-4 h-4 mr-1.5" />
            )}
            Generate Complete CA Audit Folder
          </Button>

          {driveStatus?.isConnected && (
            <Button
              variant="outline"
              disabled={uploadingDrive}
              onClick={handleUploadDriveBackup}
            >
              {uploadingDrive ? (
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
              ) : (
                <CloudUpload className="w-4 h-4 mr-1.5" />
              )}
              Upload Snapshot To Google Drive
            </Button>
          )}
        </div>

        {lastPkgResult && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1">
            <div className="font-bold text-emerald-700 dark:text-emerald-400">
              Audit Folder Created: {lastPkgResult.packageDir}
            </div>
            <div className="text-muted-foreground">
              {lastPkgResult.filesCreated.length} statutory files written cleanly.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ===========================================================================
// 4. BARCODE GENERATOR — THERMAL & A4 STICKER LABEL STUDIO (image_ae1e67.png)
// ===========================================================================
interface LabelPreset {
  id: string;
  printerType: 'thermal' | 'a4';
  label: string;
  widthMm: number;
  heightMm: number;
  cols: number;
}

const LABEL_PRESETS: LabelPreset[] = [
  { id: 't-2up-50x25', printerType: 'thermal', label: '2 Labels (50×25 mm)', widthMm: 50, heightMm: 25, cols: 2 },
  { id: 't-1up-50x25', printerType: 'thermal', label: '1 Label (50×25 mm)', widthMm: 50, heightMm: 25, cols: 1 },
  { id: 't-1up-100x50', printerType: 'thermal', label: '1 Label (100×50 mm)', widthMm: 100, heightMm: 50, cols: 1 },
  { id: 't-2up-38x25', printerType: 'thermal', label: '2 Labels (38×25 mm)', widthMm: 38, heightMm: 25, cols: 2 },
  { id: 't-custom', printerType: 'thermal', label: 'Custom Width × Height (mm)', widthMm: 50, heightMm: 30, cols: 1 },
  { id: 'a4-24', printerType: 'a4', label: 'A4 — 24 Labels (64×34 mm)', widthMm: 64, heightMm: 34, cols: 3 },
  { id: 'a4-40', printerType: 'a4', label: 'A4 — 40 Labels (52.5×29.7 mm)', widthMm: 52.5, heightMm: 29.7, cols: 4 },
  { id: 'a4-65', printerType: 'a4', label: 'A4 — 65 Labels (38.1×21.2 mm)', widthMm: 38.1, heightMm: 21.2, cols: 5 },
];

export const BarcodeLabelStudioWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const { items } = useItemStore();
  const { activeCompany } = useCompanyStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('utilities-barcode'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  const [printerType, setPrinterType] = useState<'thermal' | 'a4'>(() =>
    initialSnap?.subTab === 'a4' || initialSnapFilters?.printerType === 'a4' ? 'a4' : 'thermal'
  );
  const [presetId, setPresetId] = useState<string>(() =>
    typeof initialSnapFilters?.presetId === 'string' ? initialSnapFilters.presetId : 't-2up-50x25'
  );
  const [customW, setCustomW] = useState(50);
  const [customH, setCustomH] = useState(30);

  const [itemSearch, setItemSearch] = useState(
    () => (typeof initialSnapFilters?.itemSearch === 'string' ? initialSnapFilters.itemSearch : '')
  );
  const [queue, setQueue] = useState<Array<{ item: any; copies: number; batchText: string }>>([]);

  useRouteNavigationState({
    route: 'utilities-barcode',
    subTab: printerType,
    filters: { printerType, presetId, itemSearch },
    onRestore: (snap) => {
      if (snap.subTab === 'thermal' || snap.subTab === 'a4') setPrinterType(snap.subTab);
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.presetId === 'string') setPresetId(f.presetId);
      if (typeof f.itemSearch === 'string') setItemSearch(f.itemSearch);
    },
  });

  // Sticker Toggles
  const [showCompany, setShowCompany] = useState(true);
  const [showItemName, setShowItemName] = useState(true);
  const [showSku, setShowSku] = useState(true);
  const [showBarcode, setShowBarcode] = useState(true);
  const [showMrp, setShowMrp] = useState(true);
  const [showSalePrice, setShowSalePrice] = useState(true);
  const [showGstTag, setShowGstTag] = useState(false);
  const [showBatchExpiry, setShowBatchExpiry] = useState(false);

  const activePreset = useMemo(
    () => LABEL_PRESETS.find((p) => p.id === presetId) || LABEL_PRESETS[0],
    [presetId]
  );

  const effWidthMm = presetId === 't-custom' ? Math.max(20, customW) : activePreset.widthMm;
  const effHeightMm = presetId === 't-custom' ? Math.max(15, customH) : activePreset.heightMm;

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items
      .filter((i) => !q || i.item_name.toLowerCase().includes(q) || (i.item_code || '').toLowerCase().includes(q))
      .slice(0, 30);
  }, [items, itemSearch]);

  const addItemToQueue = (item: any) => {
    setQueue((prev) => {
      const idx = prev.findIndex((q) => q.item.item_id === item.item_id);
      if (idx >= 0) {
        return prev.map((q, i) => (i === idx ? { ...q, copies: q.copies + 1 } : q));
      }
      return [...prev, { item, copies: 1, batchText: '' }];
    });
  };

  const generateBarcodeSvgMarkup = (codeVal: string): string => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    try {
      JsBarcode(svg, codeVal || '10001', {
        format: 'CODE128',
        width: 1.4,
        height: 28,
        displayValue: true,
        fontSize: 10,
        margin: 2,
      });
    } catch {
      return `<div>${codeVal}</div>`;
    }
    return svg.outerHTML;
  };

  const buildBarcodeSheetHtml = (): string => {
    const allLabels: string[] = [];
    for (const entry of queue) {
      const it = entry.item;
      const code = it.item_code || `ITM-${it.item_id}`;
      const svgMarkup = showBarcode ? generateBarcodeSvgMarkup(code) : '';
      const totalCopies = Math.min(200, Math.max(1, Number(entry.copies) || 1));

      for (let c = 0; c < totalCopies; c++) {
        allLabels.push(`
          <div class="lbl">
            ${showCompany ? `<div class="comp">${activeCompany?.name || 'BGS Business'}</div>` : ''}
            ${showItemName ? `<div class="name">${it.item_name}</div>` : ''}
            ${showSku && it.item_code ? `<div class="sku">SKU: ${it.item_code}</div>` : ''}
            ${showBarcode ? `<div class="bc">${svgMarkup}</div>` : ''}
            <div class="prices">
              ${showMrp && Number(it.item_mrp) > 0 ? `<span class="mrp">MRP ${getActiveCurrencySymbol()}${Number(it.item_mrp).toFixed(0)}</span>` : ''}
              ${showSalePrice ? `<span class="sp">${getActiveCurrencySymbol()}${Number(it.item_sale_unit_price || 0).toFixed(2)}</span>` : ''}
            </div>
            ${showGstTag ? `<div class="meta">GST ${Number(it.tax_rate || 0)}% Incl.</div>` : ''}
            ${showBatchExpiry && entry.batchText ? `<div class="meta">${entry.batchText}</div>` : ''}
          </div>
        `);
      }
    }

    const isThermal = printerType === 'thermal';
    const pageRule = isThermal
      ? `${effWidthMm * activePreset.cols}mm ${effHeightMm}mm`
      : 'A4 portrait';

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Barcode Labels</title>
  <style>
    @page { size: ${pageRule}; margin: ${isThermal ? '1mm' : '8mm'}; }
    body { margin: 0; font-family: Arial, sans-serif; color: #000; background: #fff; }
    .grid {
      display: grid;
      grid-template-columns: repeat(${activePreset.cols}, ${effWidthMm}mm);
      gap: ${isThermal ? '1mm' : '3mm'};
      justify-content: center;
    }
    .lbl {
      width: ${effWidthMm}mm;
      height: ${effHeightMm}mm;
      border: 0.5px dashed #cbd5e1;
      padding: 1.5mm;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      overflow: hidden;
      page-break-inside: avoid;
    }
    .comp { font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.3px; }
    .name { font-size: 8pt; font-weight: 700; line-height: 1.1; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sku { font-size: 6.5pt; color: #475569; }
    .bc svg { max-width: 100%; max-height: ${Math.max(20, effHeightMm * 0.42)}mm; height: auto; }
    .prices { display: flex; gap: 4px; align-items: center; font-size: 8pt; font-weight: 800; }
    .mrp { text-decoration: line-through; color: #64748b; font-weight: 500; font-size: 7pt; }
    .meta { font-size: 6pt; color: #334155; }
  </style>
</head>
<body>
  <div class="grid">${allLabels.join('')}</div>
</body>
</html>`;
  };

  // Sample live preview barcode SVG ref
  const sampleSvgRef = useRef<SVGSVGElement | null>(null);
  const previewSample = queue[0]?.item || items[0];

  useEffect(() => {
    if (!sampleSvgRef.current || !previewSample || !showBarcode) return;
    try {
      JsBarcode(sampleSvgRef.current, previewSample.item_code || `ITM-${previewSample.item_id || 1001}`, {
        format: 'CODE128',
        width: 1.6,
        height: 36,
        displayValue: true,
        fontSize: 11,
        margin: 3,
      });
    } catch {}
  }, [previewSample, showBarcode, effWidthMm, effHeightMm]);

  const totalStickers = queue.reduce((s, q) => s + (Number(q.copies) || 0), 0);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Configuration + Item Queue (7 Cols) */}
      <div className="xl:col-span-7 space-y-4">
        <div className="bg-card border border-border rounded-2xl p-4 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Barcode className="w-4 h-4 text-indigo-600" />
            Step 1 — Printer Type & Label Sheet Geometry
          </h3>

          <div className="flex flex-wrap gap-3">
            {[
              { id: 'thermal', label: 'Label Printer (Thermal Roll)' },
              { id: 'a4', label: 'Regular Printer (A4 Sticker Sheets)' },
            ].map((pt) => (
              <button
                key={pt.id}
                onClick={() => {
                  setPrinterType(pt.id as any);
                  const firstOfType = LABEL_PRESETS.find((p) => p.printerType === pt.id);
                  if (firstOfType) setPresetId(firstOfType.id);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                  printerType === pt.id
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-background border-border text-muted-foreground'
                }`}
              >
                {pt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {LABEL_PRESETS.filter((p) => p.printerType === printerType).map((p) => (
              <label
                key={p.id}
                className={`p-2.5 rounded-xl border text-xs cursor-pointer flex items-center gap-2 ${
                  presetId === p.id
                    ? 'border-indigo-500 bg-indigo-500/10 font-bold'
                    : 'border-border bg-background'
                }`}
              >
                <input
                  type="radio"
                  name="lblPreset"
                  checked={presetId === p.id}
                  onChange={() => setPresetId(p.id)}
                />
                <span>{p.label}</span>
              </label>
            ))}
          </div>

          {presetId === 't-custom' && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                  Label Width (mm)
                </label>
                <input
                  type="number"
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value) || 50)}
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                  Label Height (mm)
                </label>
                <input
                  type="number"
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value) || 30)}
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
                />
              </div>
            </div>
          )}

          {/* Label Content Toggles */}
          <div className="pt-3 border-t border-border">
            <div className="text-[11px] font-bold uppercase text-muted-foreground mb-2">
              Sticker Fields To Print
            </div>
            <div className="flex flex-wrap gap-3 text-xs">
              {[
                { label: 'Company Name', state: showCompany, set: setShowCompany },
                { label: 'Item Name', state: showItemName, set: setShowItemName },
                { label: 'SKU / Code', state: showSku, set: setShowSku },
                { label: 'Code128 Barcode', state: showBarcode, set: setShowBarcode },
                { label: 'MRP (Strikethrough)', state: showMrp, set: setShowMrp },
                { label: `Sale Price (${getActiveCurrencySymbol()})`, state: showSalePrice, set: setShowSalePrice },
                { label: 'GST Incl. Tag', state: showGstTag, set: setShowGstTag },
                { label: 'Batch / Expiry', state: showBatchExpiry, set: setShowBatchExpiry },
              ].map((tg) => (
                <label key={tg.label} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tg.state}
                    onChange={(e) => tg.set(e.target.checked)}
                  />
                  <span>{tg.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Step 2: Catalog Queue */}
        <div className="bg-card border border-border rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">Step 2 — Add Items & Label Quantities</h3>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const stocked = items.filter((i) => Number(i.item_stock_quantity || 0) > 0).slice(0, 50);
                  setQueue(
                    stocked.map((i) => ({
                      item: i,
                      copies: Math.max(1, Math.min(50, Math.round(Number(i.item_stock_quantity || 1)))),
                      batchText: '',
                    }))
                  );
                  onFeedback('info', `Queued ${stocked.length} stocked items by current stock count.`);
                }}
              >
                Fill Qty From Current Stock
              </Button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-2.5" />
            <input
              type="text"
              value={itemSearch}
              onChange={(e) => setItemSearch(e.target.value)}
              placeholder="Search items in kb_items to add to print queue..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background"
            />
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl bg-secondary/30 border border-border">
            {filteredItems.map((it) => (
              <button
                key={it.item_id}
                onClick={() => addItemToQueue(it)}
                className="px-2.5 py-1 rounded-lg bg-background border border-border hover:border-indigo-500 text-xs font-medium"
              >
                + {it.item_name} ({it.item_code || `ID:${it.item_id}`})
              </button>
            ))}
          </div>

          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="p-2.5">Item</th>
                  <th className="p-2.5">Barcode / SKU</th>
                  {showBatchExpiry && <th className="p-2.5">Batch / Expiry Note</th>}
                  <th className="p-2.5 text-right">Copies</th>
                  <th className="p-2.5 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {queue.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-muted-foreground">
                      Click items above to add labels to the print sheet.
                    </td>
                  </tr>
                ) : (
                  queue.map((q, idx) => (
                    <tr key={q.item.item_id}>
                      <td className="p-2 font-semibold">{q.item.item_name}</td>
                      <td className="p-2 font-mono">{q.item.item_code || `ITM-${q.item.item_id}`}</td>
                      {showBatchExpiry && (
                        <td className="p-2">
                          <input
                            type="text"
                            value={q.batchText}
                            onChange={(e) =>
                              setQueue((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, batchText: e.target.value } : x))
                              )
                            }
                            placeholder="B#12 • Exp 12/27"
                            className="w-36 px-2 py-1 rounded border border-border bg-background"
                          />
                        </td>
                      )}
                      <td className="p-2 text-right">
                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={q.copies}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, copies: Math.max(1, Number(e.target.value) || 1) } : x
                              )
                            )
                          }
                          className="w-16 px-2 py-1 rounded border border-border bg-background text-right font-mono font-bold"
                        />
                      </td>
                      <td className="p-2">
                        <button
                          onClick={() => setQueue((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-muted-foreground hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right Multi-Label Sheet Live Preview & Print Controls (5 Cols) */}
      <div className="xl:col-span-5 xl:sticky xl:top-4 bg-card border border-border rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">Live Sticker Label Preview</h3>
            <p className="text-xs text-muted-foreground">
              {effWidthMm}×{effHeightMm} mm • {activePreset.cols} col(s) • {totalStickers} sticker(s) queued
            </p>
          </div>
        </div>

        <div className="p-6 bg-slate-100 dark:bg-slate-900 rounded-xl border border-border flex items-center justify-center">
          <div
            className="bg-white text-black rounded border border-dashed border-slate-400 p-3 text-center space-y-1 shadow-md"
            style={{ width: `${Math.min(340, Math.max(200, effWidthMm * 3.8))}px` }}
          >
            {showCompany && (
              <div className="text-[10px] font-black uppercase tracking-wide text-slate-700">
                {activeCompany?.name || 'My Business Enterprise'}
              </div>
            )}
            {showItemName && (
              <div className="text-xs font-bold truncate">
                {previewSample?.item_name || 'Sample Product'}
              </div>
            )}
            {showSku && (
              <div className="text-[10px] font-mono text-slate-500">
                SKU: {previewSample?.item_code || 'ITM-1001'}
              </div>
            )}
            {showBarcode && (
              <div className="flex justify-center py-0.5">
                <svg ref={sampleSvgRef} />
              </div>
            )}
            <div className="flex items-center justify-center gap-2 text-xs font-extrabold">
              {showMrp && Number(previewSample?.item_mrp || 0) > 0 && (
                <span className="line-through text-slate-400 text-[10px]">
                  MRP {getActiveCurrencySymbol()}{Number(previewSample?.item_mrp).toFixed(0)}
                </span>
              )}
              {showSalePrice && (
                <span>{getActiveCurrencySymbol()}{Number(previewSample?.item_sale_unit_price || 100).toFixed(2)}</span>
              )}
            </div>
            {showGstTag && <div className="text-[9px] text-slate-600">Incl. All Taxes (GST)</div>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Button
            variant="primary"
            disabled={queue.length === 0}
            onClick={async () => {
              const html = buildBarcodeSheetHtml();
              const res = await window.api.printHtml(html, {
                isThermal: printerType === 'thermal',
                paperSize: printerType === 'thermal' ? '3inch' : 'A4',
              });
              if (res.success) onFeedback('success', 'Barcode sheet dispatched to printer.');
              else onFeedback('error', res.error || 'Print cancelled.');
            }}
          >
            <Printer className="w-4 h-4 mr-1.5" />
            Print Stickers ({totalStickers})
          </Button>
          <Button
            variant="outline"
            disabled={queue.length === 0}
            onClick={async () => {
              const html = buildBarcodeSheetHtml();
              const res = await window.api.exportPdf(html, {
                defaultFileName: `Barcode_Labels_${Date.now()}`,
                isThermal: printerType === 'thermal',
                paperSize: printerType === 'thermal' ? '3inch' : 'A4',
              });
              if (res.success) onFeedback('success', `Saved Barcode PDF: ${res.filePath}`);
            }}
          >
            <Download className="w-4 h-4 mr-1.5" />
            Save Barcode PDF
          </Button>
        </div>
      </div>
    </div>
  );
};

// ===========================================================================
// 5. UPDATE ITEMS IN BULK — 3-TAB INLINE SPREADSHEET (image_ae7008.png)
// ===========================================================================
export const BulkUpdateItemsWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const { items, categories, loadItems, loadCategories } = useItemStore();
  const { taxCodes, loadTaxCodes } = useTaxStore();
  const { stores, loadStores } = useInventoryStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('utilities-bulk-update'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  const [tab, setTab] = useState<'pricing' | 'stock' | 'info'>(() => {
    const st = initialSnap?.subTab;
    return st === 'stock' || st === 'info' ? st : 'pricing';
  });
  const [search, setSearch] = useState(
    () => (typeof initialSnapFilters?.search === 'string' ? initialSnapFilters.search : '')
  );
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useRouteNavigationState({
    route: 'utilities-bulk-update',
    subTab: tab,
    filters: { search },
    onRestore: (snap) => {
      if (snap.subTab === 'pricing' || snap.subTab === 'stock' || snap.subTab === 'info') {
        setTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore && typeof f.search === 'string') {
        setSearch(f.search);
      }
    },
  });

  // Store pending row edits keyed by item_id, separated by tab tracking for live counters
  const [editsByItem, setEditsByItem] = useState<Record<number, BulkSpreadsheetItemUpdate>>({});
  const [editedPricingIds, setEditedPricingIds] = useState<Set<number>>(new Set());
  const [editedStockIds, setEditedStockIds] = useState<Set<number>>(new Set());
  const [editedInfoIds, setEditedInfoIds] = useState<Set<number>>(new Set());

  // Bulk Power Bar Controls
  const [bulkPricePct, setBulkPricePct] = useState<string>('10');
  const [bulkTaxId, setBulkTaxId] = useState<string>('');
  const [bulkCategoryId, setBulkCategoryId] = useState<string>('');
  const roundTripFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadItems();
    void loadCategories();
    void loadTaxCodes();
    void loadStores();
  }, [loadItems, loadCategories, loadTaxCodes, loadStores]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        !q ||
        i.item_name.toLowerCase().includes(q) ||
        (i.item_code || '').toLowerCase().includes(q) ||
        (i.item_hsn_sac_code || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const patchItem = (
    itemId: number,
    section: 'pricing' | 'stock' | 'info',
    patch: Partial<BulkSpreadsheetItemUpdate>
  ) => {
    setEditsByItem((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] || { item_id: itemId }), ...patch, item_id: itemId },
    }));
    if (section === 'pricing') setEditedPricingIds((s) => new Set(s).add(itemId));
    if (section === 'stock') setEditedStockIds((s) => new Set(s).add(itemId));
    if (section === 'info') setEditedInfoIds((s) => new Set(s).add(itemId));
  };

  const getEffVal = (item: any, field: keyof BulkSpreadsheetItemUpdate, fallback: any) => {
    const pending = editsByItem[item.item_id]?.[field];
    return pending !== undefined ? pending : fallback;
  };

  const totalPendingChanges = Object.keys(editsByItem).length;

  const handleSaveAll = async () => {
    const payload = Object.values(editsByItem);
    if (payload.length === 0) return;
    setSaving(true);
    try {
      const res = await window.api.saveBulkItemSpreadsheet(payload);
      if (res.success) {
        await loadItems();
        setEditsByItem({});
        setEditedPricingIds(new Set());
        setEditedStockIds(new Set());
        setEditedInfoIds(new Set());
        onFeedback('success', `Saved updates cleanly across ${res.updatedCount} items!`);
      } else {
        onFeedback('error', res.error || 'Bulk update save failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardAll = () => {
    setEditsByItem({});
    setEditedPricingIds(new Set());
    setEditedStockIds(new Set());
    setEditedInfoIds(new Set());
  };

  const applyBulkPriceShift = (direction: 1 | -1) => {
    const pct = parseFloat(bulkPricePct) || 0;
    if (selectedIds.length === 0 || pct <= 0) return;
    for (const id of selectedIds) {
      const item = items.find((i) => i.item_id === id);
      if (!item) continue;
      const curSale = Number(getEffVal(item, 'item_sale_unit_price', item.item_sale_unit_price || 0));
      const nextSale = Math.max(0, Math.round(curSale * (1 + (direction * pct) / 100) * 100) / 100);
      patchItem(id, 'pricing', { item_sale_unit_price: nextSale });
    }
    onFeedback('info', `Adjusted Sale Price ${direction > 0 ? '+' : '-'}${pct}% on ${selectedIds.length} staged rows.`);
  };

  const handleRoundTripExport = () => {
    const rows = items.map((i) => ({
      item_id: i.item_id,
      Item_Name: i.item_name,
      SKU: i.item_code || '',
      HSN_SAC: i.item_hsn_sac_code || '',
      Purchase_Price: i.item_purchase_unit_price || 0,
      Sale_Price: i.item_sale_unit_price || 0,
      MRP: i.item_mrp || 0,
      Wholesale_Price: i.item_wholesale_price || 0,
      Min_Stock: i.item_min_stock_quantity || 0,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Bulk_Items');
    XLSX.writeFile(wb, `BGS_Bulk_Items_RoundTrip_${new Date().toISOString().slice(0, 10)}.xlsx`);
    onFeedback('info', 'Exported current catalog! Edit values in Excel and upload back via Re-Import.');
  };

  return (
    <div className="space-y-4">
      {/* Top Spreadsheet Toolbar */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* 3 Tabs matching image_ae7008.png */}
          <div className="flex items-center gap-1 border-b border-border">
            {[
              { id: 'pricing', label: 'Pricing' },
              { id: 'stock', label: 'Stock' },
              { id: 'info', label: 'Item Information' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`px-4 py-2 text-xs font-bold border-b-2 transition-colors ${
                  tab === t.id
                    ? 'border-rose-600 text-rose-600 dark:text-rose-400'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter catalog items..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>

            <Button variant="outline" size="sm" onClick={handleRoundTripExport}>
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
              Excel Round-Trip Export
            </Button>

            <input
              ref={roundTripFileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const buf = await f.arrayBuffer();
                const wb = XLSX.read(buf, { type: 'array' });
                const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]) as any[];
                let count = 0;
                for (const r of rows) {
                  const id = Number(r.item_id || 0);
                  if (id <= 0) continue;
                  patchItem(id, 'pricing', {
                    item_purchase_unit_price: Number(r.Purchase_Price || 0),
                    item_sale_unit_price: Number(r.Sale_Price || 0),
                    item_mrp: Number(r.MRP || 0),
                    item_wholesale_price: Number(r.Wholesale_Price || 0),
                    item_min_stock_quantity: Number(r.Min_Stock || 0),
                    item_name: String(r.Item_Name || ''),
                    item_code: String(r.SKU || ''),
                    item_hsn_sac_code: String(r.HSN_SAC || ''),
                  });
                  count++;
                }
                onFeedback('info', `Staged ${count} items from Excel Round-Trip file. Click "Update Items" to commit.`);
              }}
            />
            <Button variant="outline" size="sm" onClick={() => roundTripFileRef.current?.click()}>
              <Upload className="w-3.5 h-3.5 mr-1" />
              Re-Import Sheet
            </Button>
          </div>
        </div>

        {/* Bulk Power Tools Bar when rows are selected */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-xs">
          <span className="font-semibold text-muted-foreground">
            {selectedIds.length} item(s) selected
          </span>
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  value={bulkPricePct}
                  onChange={(e) => setBulkPricePct(e.target.value)}
                  className="w-14 px-2 py-1 rounded border border-border bg-background text-right font-mono"
                />
                <span className="text-muted-foreground">%</span>
                <Button size="sm" variant="outline" className="h-7" onClick={() => applyBulkPriceShift(1)}>
                  +Price %
                </Button>
                <Button size="sm" variant="outline" className="h-7" onClick={() => applyBulkPriceShift(-1)}>
                  -Price %
                </Button>
              </div>

              <ModernSelect
                value={bulkTaxId}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setBulkTaxId(e.target.value);
                  if (val > 0) {
                    selectedIds.forEach((id) => patchItem(id, 'pricing', { item_tax_id: val }));
                    onFeedback('info', `Staged GST slab across ${selectedIds.length} items.`);
                  }
                }}
                className="px-2 py-1 rounded border border-border bg-background"
              >
                <option value="">Apply GST Slab...</option>
                {taxCodes.map((tc) => (
                  <option key={tc.tax_code_id} value={tc.tax_code_id}>
                    {tc.tax_code_name} ({tc.tax_rate}%)
                  </option>
                ))}
              </ModernSelect>

              <ModernSelect
                value={bulkCategoryId}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setBulkCategoryId(e.target.value);
                  if (val > 0) {
                    selectedIds.forEach((id) => patchItem(id, 'info', { category_id: val }));
                    onFeedback('info', `Staged Category across ${selectedIds.length} items.`);
                  }
                }}
                className="px-2 py-1 rounded border border-border bg-background"
              >
                <option value="">Assign Category...</option>
                {categories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    {c.category_name}
                  </option>
                ))}
              </ModernSelect>
            </div>
          )}
        </div>
      </div>

      {/* Inline Editable Spreadsheet Table */}
      <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-sm">
        <table className="w-full text-xs text-left">
          <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="p-2.5 w-8">
                <input
                  type="checkbox"
                  checked={filteredItems.length > 0 && selectedIds.length === filteredItems.length}
                  onChange={(e) =>
                    setSelectedIds(
                      e.target.checked ? filteredItems.map((i) => Number(i.item_id)) : []
                    )
                  }
                />
              </th>
              <th className="p-2.5">#</th>
              <th className="p-2.5">Item Name</th>

              {tab === 'pricing' && (
                <>
                  <th className="p-2.5">Purchase Price ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5">Tax Type</th>
                  <th className="p-2.5">Sale Price ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5">MRP ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5">Wholesale ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5">GST Rate</th>
                </>
              )}

              {tab === 'stock' && (
                <>
                  <th className="p-2.5 text-right">Live Stock</th>
                  <th className="p-2.5">Min Stock Alert</th>
                  <th className="p-2.5">Rack / Bin</th>
                  <th className="p-2.5">Target Godown</th>
                  <th className="p-2.5">Adjustment (+/- Qty)</th>
                </>
              )}

              {tab === 'info' && (
                <>
                  <th className="p-2.5">Category</th>
                  <th className="p-2.5">Item Code / SKU</th>
                  <th className="p-2.5">HSN / SAC Code</th>
                </>
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-border">
            {filteredItems.map((it, idx) => {
              const id = Number(it.item_id);
              const dirty = Boolean(editsByItem[id]);
              return (
                <tr key={id} className={dirty ? 'bg-amber-500/5' : 'hover:bg-secondary/30'}>
                  <td className="p-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                        )
                      }
                    />
                  </td>
                  <td className="p-2.5 font-mono text-muted-foreground">{idx + 1}</td>

                  <td className="p-2.5 font-semibold">
                    {tab === 'info' ? (
                      <input
                        type="text"
                        value={String(getEffVal(it, 'item_name', it.item_name))}
                        onChange={(e) => patchItem(id, 'info', { item_name: e.target.value })}
                        className="w-52 px-2 py-1 rounded border border-border bg-background"
                      />
                    ) : (
                      it.item_name
                    )}
                  </td>

                  {tab === 'pricing' && (
                    <>
                      <td className="p-2">
                        <input
                          type="number"
                          value={Number(getEffVal(it, 'item_purchase_unit_price', it.item_purchase_unit_price || 0))}
                          onChange={(e) =>
                            patchItem(id, 'pricing', { item_purchase_unit_price: Number(e.target.value) || 0 })
                          }
                          className="bgs-input-square w-24 px-2 py-1 border border-border bg-background text-right font-mono outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <ModernSelect
                          value={Number(getEffVal(it, 'item_tax_type', it.item_tax_type || 1))}
                          onChange={(e) =>
                            patchItem(id, 'pricing', { item_tax_type: Number(e.target.value) })
                          }
                          className="px-2 py-1 rounded border border-border bg-background"
                        >
                          <option value={1}>Excluded</option>
                          <option value={2}>Included</option>
                        </ModernSelect>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={Number(getEffVal(it, 'item_sale_unit_price', it.item_sale_unit_price || 0))}
                          onChange={(e) =>
                            patchItem(id, 'pricing', { item_sale_unit_price: Number(e.target.value) || 0 })
                          }
                          className="bgs-input-square w-24 px-2 py-1 border border-border bg-background text-right font-mono font-bold outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={Number(getEffVal(it, 'item_mrp', it.item_mrp || 0))}
                          onChange={(e) => patchItem(id, 'pricing', { item_mrp: Number(e.target.value) || 0 })}
                          className="bgs-input-square w-20 px-2 py-1 border border-border bg-background text-right font-mono outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={Number(getEffVal(it, 'item_wholesale_price', it.item_wholesale_price || 0))}
                          onChange={(e) =>
                            patchItem(id, 'pricing', { item_wholesale_price: Number(e.target.value) || 0 })
                          }
                          className="bgs-input-square w-24 px-2 py-1 border border-border bg-background text-right font-mono outline-none"
                        />
                      </td>
                      <td className="p-2">
                        <ModernSelect
                          value={Number(getEffVal(it, 'item_tax_id', it.item_tax_id || 1))}
                          onChange={(e) => patchItem(id, 'pricing', { item_tax_id: Number(e.target.value) })}
                          className="px-2 py-1 rounded border border-border bg-background"
                        >
                          {taxCodes.map((tc) => (
                            <option key={tc.tax_code_id} value={tc.tax_code_id}>
                              {tc.tax_code_name} ({tc.tax_rate}%)
                            </option>
                          ))}
                        </ModernSelect>
                      </td>
                    </>
                  )}

                  {tab === 'stock' && (
                    <>
                      <td className="p-2 text-right font-mono font-bold">
                        {it.item_stock_quantity} {it.base_unit_short_name || ''}
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={Number(getEffVal(it, 'item_min_stock_quantity', it.item_min_stock_quantity || 0))}
                          onChange={(e) =>
                            patchItem(id, 'stock', { item_min_stock_quantity: Number(e.target.value) || 0 })
                          }
                          className="w-20 px-2 py-1 rounded border border-border bg-background text-right font-mono"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={String(getEffVal(it, 'primary_rack_bin', it.primary_rack_bin || ''))}
                          onChange={(e) => patchItem(id, 'stock', { primary_rack_bin: e.target.value })}
                          placeholder="Rack/Bin"
                          className="w-28 px-2 py-1 rounded border border-border bg-background"
                        />
                      </td>
                      <td className="p-2">
                        <ModernSelect
                          value={Number(getEffVal(it, 'target_store_id', stores[0]?.store_id || 1))}
                          onChange={(e) => patchItem(id, 'stock', { target_store_id: Number(e.target.value) })}
                          className="px-2 py-1 rounded border border-border bg-background"
                        >
                          {stores.map((s) => (
                            <option key={s.store_id} value={s.store_id}>
                              {s.store_name}
                            </option>
                          ))}
                        </ModernSelect>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={Number(getEffVal(it, 'stock_adjustment_delta', 0))}
                          onChange={(e) =>
                            patchItem(id, 'stock', { stock_adjustment_delta: Number(e.target.value) || 0 })
                          }
                          placeholder="+/- Qty"
                          className="w-24 px-2 py-1 rounded border border-indigo-500/40 bg-background text-right font-mono font-bold"
                        />
                      </td>
                    </>
                  )}

                  {tab === 'info' && (
                    <>
                      <td className="p-2">
                        <ModernSelect
                          value={Number(getEffVal(it, 'category_id', it.category_id || 1))}
                          onChange={(e) => patchItem(id, 'info', { category_id: Number(e.target.value) })}
                          className="px-2 py-1 rounded border border-border bg-background"
                        >
                          {categories.map((c) => (
                            <option key={c.category_id} value={c.category_id}>
                              {c.category_name}
                            </option>
                          ))}
                        </ModernSelect>
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={String(getEffVal(it, 'item_code', it.item_code || ''))}
                          onChange={(e) => patchItem(id, 'info', { item_code: e.target.value })}
                          className="w-32 px-2 py-1 rounded border border-border bg-background font-mono"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={String(getEffVal(it, 'item_hsn_sac_code', it.item_hsn_sac_code || ''))}
                          onChange={(e) => patchItem(id, 'info', { item_hsn_sac_code: e.target.value })}
                          className="w-28 px-2 py-1 rounded border border-border bg-background font-mono"
                        />
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Sticky Bottom Audit Bar matching image_ae7008.png */}
      <div className="sticky bottom-3 z-20 bg-card border-2 border-border rounded-2xl p-3.5 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <div className="px-3.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold">
          Pricing - <strong>{editedPricingIds.size}</strong> Updates, Stock -{' '}
          <strong>{editedStockIds.size}</strong> Updates, Item Information -{' '}
          <strong>{editedInfoIds.size}</strong> Updates
        </div>

        <div className="flex items-center gap-2">
          {totalPendingChanges > 0 && (
            <Button size="sm" variant="outline" onClick={handleDiscardAll}>
              <RotateCcw className="w-3.5 h-3.5 mr-1" />
              Discard Changes
            </Button>
          )}
          <Button
            size="sm"
            disabled={totalPendingChanges === 0 || saving}
            onClick={handleSaveAll}
            className="bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1" />}
            Update Items ({totalPendingChanges})
          </Button>
        </div>
      </div>
    </div>
  );
};

// ===========================================================================
// 8. TRACK YOUR SALESMEN — PERFORMANCE & COMMISSION TRACKER
// ===========================================================================
export const SalesmenTrackerWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const [rows, setRows] = useState<SalesmanPerformanceRow[]>([]);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [editingId, setEditingId] = useState<number | undefined>(undefined);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [commissionPct, setCommissionPct] = useState('2');
  const [monthlyTarget, setMonthlyTarget] = useState('100000');

  const loadLeaderboard = async () => {
    const list = await window.api.getSalesmanPerformance({ startDate, endDate });
    if (Array.isArray(list)) setRows(list);
  };

  useEffect(() => {
    void loadLeaderboard();
  }, [startDate, endDate]);

  const handleSaveSalesman = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onFeedback('error', 'Enter salesman name.');
      return;
    }
    const res = await window.api.upsertSalesman({
      salesman_id: editingId,
      name: name.trim(),
      phone: phone.trim(),
      commission_percent: parseFloat(commissionPct) || 0,
      monthly_target: parseFloat(monthlyTarget) || 0,
    });
    if (res.success) {
      setEditingId(undefined);
      setName('');
      setPhone('');
      setCommissionPct('2');
      setMonthlyTarget('100000');
      onFeedback('success', 'Salesman saved cleanly. Select them on Sale & POS screens!');
      void loadLeaderboard();
    } else {
      onFeedback('error', res.error || 'Save failed.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Add/Edit Salesman Form + Date Range Filters */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <form
          onSubmit={handleSaveSalesman}
          className="xl:col-span-5 bg-card border border-border rounded-2xl p-4 space-y-3 shadow-sm"
        >
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-500" />
            {editingId ? 'Edit Sales Executive' : 'Add New Salesman / Staff'}
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Full Name*
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Vikram Rao"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Phone
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Commission (%)
              </label>
              <input
                type="number"
                step="0.1"
                value={commissionPct}
                onChange={(e) => setCommissionPct(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background font-mono"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                Monthly Sales Target ({getActiveCurrencySymbol()})
              </label>
              <input
                type="number"
                value={monthlyTarget}
                onChange={(e) => setMonthlyTarget(e.target.value)}
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-border bg-background font-mono"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="primary">
              <Plus className="w-3.5 h-3.5 mr-1" />
              {editingId ? 'Update Salesman' : 'Add Salesman'}
            </Button>
            {editingId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingId(undefined);
                  setName('');
                  setPhone('');
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>

        {/* Leaderboard Filter & Export Card */}
        <div className="xl:col-span-7 bg-card border border-border rounded-2xl p-4 space-y-4 shadow-sm flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold">Salesman Commission & Target Leaderboard</h3>
              <p className="text-xs text-muted-foreground">
                Live SQLite totals from tagged Sale Invoices & POS Bills (`kb_transactions.salesman_id`).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  exportReportToExcel('Salesman_Performance', [{ name: 'Salesmen', data: rows }]);
                  onFeedback('success', 'Exported Salesman Performance to Excel.');
                }}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 mr-1" />
                Excel
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const headers = [
                    'Name',
                    'Phone',
                    'Bills',
                    'Revenue',
                    'Collected',
                    'Pending',
                    'Target',
                    'Achievement %',
                    'Commission %',
                    'Earned Commission',
                  ];
                  exportToCsv(
                    'Salesman_Performance',
                    headers,
                    rows.map((r) => [
                      r.name,
                      r.phone,
                      r.total_bills,
                      r.total_sales_revenue,
                      r.amount_collected,
                      r.pending_receivables,
                      r.monthly_target,
                      r.target_achievement_percent,
                      r.commission_percent,
                      r.earned_commission,
                    ])
                  );
                  onFeedback('success', 'Exported Salesman Performance to CSV.');
                }}
              >
                <Download className="w-3.5 h-3.5 mr-1" />
                CSV
              </Button>
            </div>
          </div>

          <div className="pt-1">
            <DateRangePickers
              startDate={startDate}
              endDate={endDate}
              onStartChange={setStartDate}
              onEndChange={setEndDate}
              variant="compact"
            />
          </div>
        </div>
      </div>

      {/* Performance Leaderboard Table */}
      <div className="bg-card border border-border rounded-2xl overflow-x-auto shadow-sm">
        <table className="w-full text-xs text-left">
          <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground">
            <tr>
              <th className="p-3">Salesman</th>
              <th className="p-3 text-right">Bills</th>
              <th className="p-3 text-right">Sales Revenue ({getActiveCurrencySymbol()})</th>
              <th className="p-3 text-right">Collected ({getActiveCurrencySymbol()})</th>
              <th className="p-3 text-right">Pending ({getActiveCurrencySymbol()})</th>
              <th className="p-3 text-right">Target ({getActiveCurrencySymbol()})</th>
              <th className="p-3 text-right">Achievement</th>
              <th className="p-3 text-right">Commission %</th>
              <th className="p-3 text-right">Earned Comm. ({getActiveCurrencySymbol()})</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="p-8 text-center text-muted-foreground">
                  No salesmen added yet. Add a salesman above and select them when creating Sale / POS bills.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.salesman_id} className="hover:bg-secondary/30">
                  <td className="p-3">
                    <div className="font-bold">{r.name}</div>
                    {r.phone && <div className="text-[10px] font-mono text-muted-foreground">{r.phone}</div>}
                  </td>
                  <td className="p-3 text-right font-mono">{r.total_bills}</td>
                  <td className="p-3 text-right font-mono font-bold">
                    {getActiveCurrencySymbol()}{r.total_sales_revenue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right font-mono text-emerald-600">
                    {getActiveCurrencySymbol()}{r.amount_collected.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right font-mono text-rose-600">
                    {getActiveCurrencySymbol()}{r.pending_receivables.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right font-mono">
                    {getActiveCurrencySymbol()}{r.monthly_target.toLocaleString(getBaseCurrencyMeta().locale)}
                  </td>
                  <td className="p-3 text-right font-mono font-bold text-indigo-600">
                    {r.target_achievement_percent}%
                  </td>
                  <td className="p-3 text-right font-mono">{r.commission_percent}%</td>
                  <td className="p-3 text-right font-mono font-bold text-emerald-600">
                    {getActiveCurrencySymbol()}{r.earned_commission.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="p-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      onClick={() => {
                        setEditingId(r.salesman_id);
                        setName(r.name);
                        setPhone(r.phone);
                        setCommissionPct(String(r.commission_percent));
                        setMonthlyTarget(String(r.monthly_target));
                      }}
                      className="text-indigo-600 hover:underline font-semibold"
                    >
                      Edit
                    </button>
                    <button
                      onClick={async () => {
                        await window.api.deleteSalesman(r.salesman_id);
                        void loadLeaderboard();
                      }}
                      className="text-rose-600 hover:underline font-semibold"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
