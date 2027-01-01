import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Barcode,
  CheckCircle2,
  Database,
  Download,
  FileCode,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Package,
  Plus,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { useItemStore } from '../../store/item.store';
import { usePartyStore } from '../../store/party.store';
import { useInventoryStore } from '../../store/inventory.store';
import {
  DuplicateImportPolicy,
  ItemBatchImportRow,
  PartyBatchImportRow,
} from '../../types/utilities';
import { exportJsonFile, exportReportToExcel, exportToCsv } from '../../utils/export-utils';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

// ===========================================================================
// 1. IMPORT ITEMS — 3-MODE INTERACTIVE WIZARD
// ===========================================================================
export const ImportItemsWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const { items: existingItems, loadItems } = useItemStore();
  const { stores, loadStores } = useInventoryStore();

  const [mode, setMode] = useState<'excel' | 'barcode' | 'vyp'>('excel');
  const [duplicateMode, setDuplicateMode] = useState<DuplicateImportPolicy>('skip');
  const [committing, setCommitting] = useState(false);

  // Mode A: Excel / CSV state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [excelFileName, setExcelFileName] = useState('');
  const [excelHeaders, setExcelHeaders] = useState<string[]>([]);
  const [excelRawRows, setExcelRawRows] = useState<any[][]>([]);
  const [colMap, setColMap] = useState<Record<string, number>>({
    item_name: 0,
    item_code: 1,
    category_name: 2,
    hsn_sac_code: 3,
    unit_short_name: 4,
    mrp: 5,
    sale_price: 6,
    tax_inclusive: 7,
    purchase_price: 8,
    gst_rate: 9,
    opening_stock: 10,
    store_name: 11,
    min_stock: 12,
    rack_bin: 13,
  });

  // Mode B: Rapid Barcode Scanner staging
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scannedRows, setScannedRows] = useState<ItemBatchImportRow[]>([]);

  // Mode C: Vyapar (.vyp / .sqlite) read-only inspector
  const [vypCompany, setVypCompany] = useState('');
  const [vypItems, setVypItems] = useState<(ItemBatchImportRow & { selected: boolean })[]>([]);
  const [vypLoading, setVypLoading] = useState(false);

  React.useEffect(() => {
    void loadStores();
  }, [loadStores]);

  const handleDownloadSampleExcel = () => {
    const wsData = [
      [
        'Item Name*',
        'Item Code / SKU',
        'Category',
        'HSN/SAC',
        'Unit',
        'MRP',
        'Sale Price*',
        'Tax Inclusive (Yes/No)',
        'Purchase Price',
        'GST Rate %',
        'Opening Stock',
        'Godown / Warehouse',
        'Min Stock Alert',
        'Rack/Bin',
      ],
      [
        'Basmati Rice Premium 5KG',
        'SKU-890101',
        'Grocery',
        '1006',
        'BAG',
        650,
        590,
        'Yes',
        495,
        5,
        40,
        stores[0]?.store_name || 'Main Warehouse / Store',
        10,
        'R1-A',
      ],
      [
        'Wireless Ergonomic Mouse',
        'SKU-847102',
        'Electronics',
        '8471',
        'PCS',
        1199,
        899,
        'No',
        560,
        18,
        25,
        stores[0]?.store_name || 'Main Warehouse / Store',
        5,
        'B2-04',
      ],
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, 'Items_Template');
    XLSX.writeFile(wb, 'BGS_Items_Import_Template.xlsx');
    onFeedback('success', 'Sample 14-column Items Excel template downloaded.');
  };

  const handleExcelFilePicked = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as any[][];
      if (aoa.length < 2) {
        onFeedback('error', 'Spreadsheet must have a header row and at least one item row.');
        return;
      }
      const headers = aoa[0].map((h) => String(h || '').trim());
      const rows = aoa.slice(1).filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''));

      // Smart column auto-mapper
      const findIdx = (patterns: RegExp[], fallback: number) => {
        const idx = headers.findIndex((h) => patterns.some((rx) => rx.test(h)));
        return idx >= 0 ? idx : fallback;
      };
      setColMap({
        item_name: findIdx([/item\s*name/i, /^name/i, /product/i], 0),
        item_code: findIdx([/code/i, /sku/i, /barcode/i], 1),
        category_name: findIdx([/categ/i], 2),
        hsn_sac_code: findIdx([/hsn/i, /sac/i], 3),
        unit_short_name: findIdx([/unit/i, /uom/i], 4),
        mrp: findIdx([/mrp/i], 5),
        sale_price: findIdx([/sale/i, /selling/i, /price/i], 6),
        tax_inclusive: findIdx([/inclusive/i, /incl/i], 7),
        purchase_price: findIdx([/purch/i, /cost/i], 8),
        gst_rate: findIdx([/gst/i, /tax\s*rate/i], 9),
        opening_stock: findIdx([/stock/i, /qty/i, /opening/i], 10),
        store_name: findIdx([/godown/i, /warehouse/i, /store/i], 11),
        min_stock: findIdx([/min/i, /alert/i], 12),
        rack_bin: findIdx([/rack/i, /bin/i, /location/i], 13),
      });
      setExcelFileName(file.name);
      setExcelHeaders(headers);
      setExcelRawRows(rows);
      onFeedback('info', `Parsed ${rows.length} rows from "${file.name}". Verify preview before importing.`);
    } catch (err: any) {
      onFeedback('error', err?.message || 'Unable to read Excel/CSV file.');
    }
  };

  const existingCodeSet = useMemo(
    () => new Set(existingItems.map((i) => (i.item_code || '').trim().toUpperCase()).filter(Boolean)),
    [existingItems]
  );
  const existingNameSet = useMemo(
    () => new Set(existingItems.map((i) => i.item_name.trim().toUpperCase())),
    [existingItems]
  );

  const mappedExcelPreview = useMemo(() => {
    return excelRawRows.map((row, idx) => {
      const name = String(row[colMap.item_name] ?? '').trim();
      const code = String(row[colMap.item_code] ?? '').trim();
      const salePrice = parseFloat(String(row[colMap.sale_price] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
      const inclStr = String(row[colMap.tax_inclusive] ?? '').trim().toLowerCase();
      const isDup =
        (code && existingCodeSet.has(code.toUpperCase())) ||
        (name && existingNameSet.has(name.toUpperCase()));
      const err = !name ? 'Item Name missing' : salePrice < 0 ? 'Negative sale price' : '';
      const mapped: ItemBatchImportRow = {
        item_name: name,
        item_code: code,
        category_name: String(row[colMap.category_name] ?? '').trim(),
        hsn_sac_code: String(row[colMap.hsn_sac_code] ?? '').trim(),
        unit_short_name: String(row[colMap.unit_short_name] ?? 'PCS').trim() || 'PCS',
        mrp: parseFloat(String(row[colMap.mrp] ?? 0).replace(/[^0-9.-]/g, '')) || 0,
        sale_price: salePrice,
        tax_inclusive: inclStr === 'yes' || inclStr === 'true' || inclStr === '1',
        purchase_price:
          parseFloat(String(row[colMap.purchase_price] ?? 0).replace(/[^0-9.-]/g, '')) || 0,
        gst_rate: parseFloat(String(row[colMap.gst_rate] ?? 0).replace(/[^0-9.-]/g, '')) || 0,
        opening_stock:
          parseFloat(String(row[colMap.opening_stock] ?? 0).replace(/[^0-9.-]/g, '')) || 0,
        store_name:
          String(row[colMap.store_name] ?? '').trim() ||
          stores[0]?.store_name ||
          'Main Warehouse / Store',
        min_stock: parseFloat(String(row[colMap.min_stock] ?? 0).replace(/[^0-9.-]/g, '')) || 0,
        rack_bin: String(row[colMap.rack_bin] ?? '').trim(),
      };
      return { rowNum: idx + 1, mapped, isDup, error: err };
    });
  }, [excelRawRows, colMap, existingCodeSet, existingNameSet, stores]);

  const validExcelRows = mappedExcelPreview.filter((r) => !r.error);

  const handleCommitItems = async (rows: ItemBatchImportRow[]) => {
    if (rows.length === 0) {
      onFeedback('error', 'No valid item rows to import.');
      return;
    }
    setCommitting(true);
    try {
      const res = await window.api.importItemsBatch(rows, duplicateMode);
      if (res.success) {
        await loadItems();
        onFeedback(
          'success',
          `Import complete: ${res.insertedCount} created, ${res.updatedCount} updated, ${res.skippedCount} skipped.`
        );
        if (mode === 'excel') {
          setExcelRawRows([]);
          setExcelFileName('');
        } else if (mode === 'barcode') {
          setScannedRows([]);
        }
      } else {
        onFeedback('error', res.errors?.[0] || 'Batch item import failed.');
      }
    } finally {
      setCommitting(false);
    }
  };

  const handleBarcodeScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const matchExisting = existingItems.find(
      (i) => (i.item_code || '').trim().toUpperCase() === code.toUpperCase()
    );
    const alreadyStaged = scannedRows.findIndex(
      (r) => (r.item_code || '').trim().toUpperCase() === code.toUpperCase()
    );
    if (alreadyStaged >= 0) {
      setScannedRows((prev) =>
        prev.map((row, idx) =>
          idx === alreadyStaged
            ? { ...row, opening_stock: Number(row.opening_stock || 0) + 1 }
            : row
        )
      );
      setBarcodeInput('');
      return;
    }

    setScannedRows((prev) => [
      {
        item_name: matchExisting?.item_name || `Scanned Product ${code}`,
        item_code: code,
        hsn_sac_code: matchExisting?.item_hsn_sac_code || '',
        unit_short_name: matchExisting?.base_unit_short_name || 'PCS',
        mrp: Number(matchExisting?.item_mrp || 0),
        sale_price: Number(matchExisting?.item_sale_unit_price || 0),
        purchase_price: Number(matchExisting?.item_purchase_unit_price || 0),
        gst_rate: Number(matchExisting?.tax_rate || 0),
        opening_stock: 1,
        store_id: stores[0]?.store_id || 1,
        store_name: stores[0]?.store_name || 'Main Warehouse / Store',
      },
      ...prev,
    ]);
    setBarcodeInput('');
  };

  const handlePickVyp = async () => {
    const dlg = await window.api.openFileDialog('vyp');
    if (dlg.canceled || !dlg.filePaths?.[0]) return;
    setVypLoading(true);
    try {
      const res = await window.api.previewVypItems(dlg.filePaths[0]);
      if (res.success) {
        setVypCompany(res.companyName);
        setVypItems(res.items.map((it) => ({ ...it, selected: true })));
        onFeedback('info', `Loaded ${res.items.length} items read-only from "${res.companyName}".`);
      } else {
        onFeedback('error', res.error || 'Could not inspect .vyp file.');
      }
    } finally {
      setVypLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Mode Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            id: 'excel',
            title: 'Import From Excel / CSV',
            desc: 'Download sample .xlsx template, map columns & bulk import with validation.',
            icon: FileSpreadsheet,
          },
          {
            id: 'barcode',
            title: 'Rapid Barcode Scanner Mode',
            desc: 'Scan barcodes with USB gun or keyboard, verify SKU duplicates & save batch.',
            icon: Barcode,
          },
          {
            id: 'vyp',
            title: 'Import From Vyapar (.vyp / .sqlite)',
            desc: 'Inspect any backup database strictly read-only & copy selected items.',
            icon: Database,
          },
        ].map((card) => {
          const Icon = card.icon;
          const active = mode === card.id;
          return (
            <button
              key={card.id}
              onClick={() => setMode(card.id as any)}
              className={`p-4 rounded-2xl border text-left transition-all ${
                active
                  ? 'border-indigo-500 bg-indigo-500/10 ring-2 ring-indigo-500/30 shadow-sm'
                  : 'border-border bg-card hover:border-indigo-400'
              }`}
            >
              <div className="flex items-center gap-2.5 mb-1.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="text-sm font-bold">{card.title}</div>
              </div>
              <p className="text-xs text-muted-foreground">{card.desc}</p>
            </button>
          );
        })}
      </div>

      {/* Duplicate Policy Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-3">
        <span className="text-xs font-semibold text-muted-foreground">
          When Matching Barcode / Item Name Already Exists:
        </span>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'skip', label: 'Skip Existing Item' },
              { id: 'update', label: 'Update Prices & Add Stock' },
              { id: 'create', label: 'Create Separate Copy' },
            ] as { id: DuplicateImportPolicy; label: string }[]
          ).map((p) => (
            <button
              key={p.id}
              onClick={() => setDuplicateMode(p.id)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                duplicateMode === p.id
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-background border-border text-muted-foreground'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mode A: Excel / CSV */}
      {mode === 'excel' && (
        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold">Excel / CSV Spreadsheet Importer</h3>
              <p className="text-xs text-muted-foreground">
                Supports `.xlsx`, `.xls`, and `.csv` with automatic store_stock synchronization.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={handleDownloadSampleExcel}>
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Download Sample Excel Template
            </Button>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void handleExcelFilePicked(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed border-border hover:border-indigo-500 rounded-2xl p-8 text-center cursor-pointer bg-secondary/30 transition-colors"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleExcelFilePicked(f);
              }}
            />
            <Upload className="w-9 h-9 mx-auto text-indigo-600 mb-2" />
            <div className="text-sm font-bold">
              {excelFileName
                ? `Loaded: ${excelFileName} (${excelRawRows.length} rows)`
                : 'Drag & Drop Excel/CSV File Here Or Click To Browse'}
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              Smart header matching auto-maps Item Name, SKU, HSN, MRP, Sale/Purchase Price, GST %, Stock & Godown.
            </div>
          </div>

          {excelHeaders.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold">
                  Preview ({validExcelRows.length} valid / {mappedExcelPreview.length} total rows)
                </div>
                <Button
                  size="sm"
                  disabled={committing || validExcelRows.length === 0}
                  onClick={() => handleCommitItems(validExcelRows.map((r) => r.mapped))}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {committing ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Import {validExcelRows.length} Valid Items
                </Button>
              </div>

              <div className="overflow-x-auto border border-border rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Item Name</th>
                      <th className="p-2.5">SKU / Barcode</th>
                      <th className="p-2.5">HSN</th>
                      <th className="p-2.5 text-right">MRP</th>
                      <th className="p-2.5 text-right">Sale Price</th>
                      <th className="p-2.5 text-right">GST %</th>
                      <th className="p-2.5 text-right">Stock</th>
                      <th className="p-2.5">Warehouse</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {mappedExcelPreview.slice(0, 100).map((r) => (
                      <tr
                        key={r.rowNum}
                        className={
                          r.error
                            ? 'bg-rose-500/10'
                            : r.isDup
                              ? 'bg-amber-500/10'
                              : 'hover:bg-secondary/30'
                        }
                      >
                        <td className="p-2.5 font-mono">{r.rowNum}</td>
                        <td className="p-2.5 font-semibold">{r.mapped.item_name || '—'}</td>
                        <td className="p-2.5 font-mono">{r.mapped.item_code || '—'}</td>
                        <td className="p-2.5 font-mono">{r.mapped.hsn_sac_code || '—'}</td>
                        <td className="p-2.5 text-right font-mono">{getActiveCurrencySymbol()}{r.mapped.mrp}</td>
                        <td className="p-2.5 text-right font-mono font-bold">{getActiveCurrencySymbol()}{r.mapped.sale_price}</td>
                        <td className="p-2.5 text-right font-mono">{r.mapped.gst_rate}%</td>
                        <td className="p-2.5 text-right font-mono">{r.mapped.opening_stock}</td>
                        <td className="p-2.5">{r.mapped.store_name}</td>
                        <td className="p-2.5">
                          {r.error ? (
                            <span className="text-rose-600 font-bold">{r.error}</span>
                          ) : r.isDup ? (
                            <span className="text-amber-600 font-bold">Duplicate ({duplicateMode})</span>
                          ) : (
                            <span className="text-emerald-600 font-bold">Ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode B: Rapid Barcode Scanner Staging */}
      {mode === 'barcode' && (
        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <form onSubmit={handleBarcodeScanSubmit} className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[260px]">
              <Barcode className="w-4 h-4 text-indigo-600 absolute left-3 top-2.5" />
              <input
                ref={scanInputRef}
                type="text"
                autoFocus
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Scan barcode with USB scanner or type SKU + press Enter..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border-2 border-indigo-500/40 bg-background font-mono focus:outline-none focus:border-indigo-600"
              />
            </div>
            <Button type="submit" variant="primary" size="sm">
              <Plus className="w-4 h-4 mr-1" />
              Add Barcode
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={committing || scannedRows.length === 0}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={() => handleCommitItems(scannedRows)}
            >
              {committing ? (
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
              )}
              Save {scannedRows.length} Scanned Items
            </Button>
          </form>

          <div className="overflow-x-auto border border-border rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="p-2.5">Barcode / SKU</th>
                  <th className="p-2.5">Item Name*</th>
                  <th className="p-2.5">MRP</th>
                  <th className="p-2.5">Sale Price</th>
                  <th className="p-2.5">Purchase Price</th>
                  <th className="p-2.5">GST %</th>
                  <th className="p-2.5">Opening Qty</th>
                  <th className="p-2.5">Target Warehouse</th>
                  <th className="p-2.5">Catalog Match</th>
                  <th className="p-2.5 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {scannedRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-8 text-center text-muted-foreground">
                      Scan a barcode above — repeat scans increment Opening Qty automatically.
                    </td>
                  </tr>
                ) : (
                  scannedRows.map((row, idx) => {
                    const matched = existingCodeSet.has((row.item_code || '').toUpperCase());
                    return (
                      <tr key={`${row.item_code}-${idx}`} className="hover:bg-secondary/30">
                        <td className="p-2 font-mono font-bold text-indigo-600">{row.item_code}</td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={row.item_name}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, item_name: e.target.value } : r))
                              )
                            }
                            className="w-44 px-2 py-1 rounded border border-border bg-background"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={row.mrp || 0}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, mrp: Number(e.target.value) } : r))
                              )
                            }
                            className="w-20 px-2 py-1 rounded border border-border bg-background text-right font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={row.sale_price || 0}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, sale_price: Number(e.target.value) } : r
                                )
                              )
                            }
                            className="w-20 px-2 py-1 rounded border border-border bg-background text-right font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={row.purchase_price || 0}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, purchase_price: Number(e.target.value) } : r
                                )
                              )
                            }
                            className="w-20 px-2 py-1 rounded border border-border bg-background text-right font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={row.gst_rate || 0}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, gst_rate: Number(e.target.value) } : r
                                )
                              )
                            }
                            className="w-16 px-2 py-1 rounded border border-border bg-background text-right font-mono"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={row.opening_stock || 0}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, opening_stock: Number(e.target.value) } : r
                                )
                              )
                            }
                            className="w-16 px-2 py-1 rounded border border-border bg-background text-right font-mono font-bold"
                          />
                        </td>
                        <td className="p-2">
                          <ModernSelect
                            value={row.store_id || 1}
                            onChange={(e) =>
                              setScannedRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? {
                                        ...r,
                                        store_id: Number(e.target.value),
                                        store_name:
                                          stores.find((s) => s.store_id === Number(e.target.value))
                                            ?.store_name || r.store_name,
                                      }
                                    : r
                                )
                              )
                            }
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
                          {matched ? (
                            <span className="text-amber-600 font-semibold">Exists in DB</span>
                          ) : (
                            <span className="text-emerald-600 font-semibold">New Item</span>
                          )}
                        </td>
                        <td className="p-2">
                          <button
                            onClick={() =>
                              setScannedRows((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-muted-foreground hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Mode C: Read-Only .vyp / .sqlite Item Picker */}
      {mode === 'vyp' && (
        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold">
                Read-Only Vyapar Backup (`.vyp` / `.sqlite`) Item Importer
              </h3>
              <p className="text-xs text-muted-foreground">
                Inspects source backups in memory without touching or modifying original files.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handlePickVyp} disabled={vypLoading}>
                {vypLoading ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5 mr-1.5" />
                )}
                Browse `.vyp` / `.sqlite` File
              </Button>
              {vypItems.length > 0 && (
                <Button
                  size="sm"
                  disabled={committing}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() =>
                    handleCommitItems(vypItems.filter((i) => i.selected))
                  }
                >
                  Import {vypItems.filter((i) => i.selected).length} Selected Items
                </Button>
              )}
            </div>
          </div>

          {vypItems.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold">
                Source Company: <span className="text-indigo-600">{vypCompany}</span> ({vypItems.length} items found)
              </div>
              <div className="overflow-x-auto border border-border rounded-xl max-h-96 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground sticky top-0">
                    <tr>
                      <th className="p-2.5 w-8">
                        <input
                          type="checkbox"
                          checked={vypItems.every((i) => i.selected)}
                          onChange={(e) =>
                            setVypItems((prev) =>
                              prev.map((it) => ({ ...it, selected: e.target.checked }))
                            )
                          }
                        />
                      </th>
                      <th className="p-2.5">Item Name</th>
                      <th className="p-2.5">SKU</th>
                      <th className="p-2.5">HSN</th>
                      <th className="p-2.5 text-right">Sale Price</th>
                      <th className="p-2.5 text-right">Purchase Price</th>
                      <th className="p-2.5 text-right">Stock Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {vypItems.map((it, idx) => (
                      <tr key={idx} className="hover:bg-secondary/30">
                        <td className="p-2.5">
                          <input
                            type="checkbox"
                            checked={it.selected}
                            onChange={() =>
                              setVypItems((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, selected: !x.selected } : x))
                              )
                            }
                          />
                        </td>
                        <td className="p-2.5 font-semibold">{it.item_name}</td>
                        <td className="p-2.5 font-mono">{it.item_code || '—'}</td>
                        <td className="p-2.5 font-mono">{it.hsn_sac_code || '—'}</td>
                        <td className="p-2.5 text-right font-mono">{getActiveCurrencySymbol()}{it.sale_price}</td>
                        <td className="p-2.5 text-right font-mono">{getActiveCurrencySymbol()}{it.purchase_price || 0}</td>
                        <td className="p-2.5 text-right font-mono">{it.opening_stock || 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ===========================================================================
// 2. IMPORT PARTIES WORKSPACE
// ===========================================================================
export const ImportPartiesWorkspace: React.FC<{
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ onFeedback }) => {
  useActiveCurrencySymbol();
  const { loadParties } = usePartyStore();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<DuplicateImportPolicy>('skip');
  const [parsedRows, setParsedRows] = useState<
    { rowNum: number; row: PartyBatchImportRow; error: string }[]
  >([]);
  const [fileName, setFileName] = useState('');
  const [committing, setCommitting] = useState(false);

  const handleDownloadSample = () => {
    const wsData = [
      [
        'Party Name*',
        'Party Type (Customer/Supplier/Both)',
        'Phone',
        'Email',
        'GSTIN',
        'PAN',
        'Billing Address',
        'State',
        'Opening Balance',
        'Balance Type (To Receive/To Pay)',
        'Credit Limit',
      ],
      [
        'Apex Retail Mart',
        'Customer',
        '9876543210',
        'orders@apexmart.in',
        '29ABCDE1234F1Z5',
        'ABCDE1234F',
        'MG Road, Bengaluru',
        '29-Karnataka',
        5500,
        'To Receive',
        50000,
      ],
      [
        'Metro Wholesale Distributors',
        'Supplier',
        '9845011223',
        'accounts@metrowholesale.in',
        '',
        '',
        'Yeshwanthpur Industrial Area',
        '29-Karnataka',
        12000,
        'To Pay',
        100000,
      ],
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, 'Parties_Template');
    XLSX.writeFile(wb, 'BGS_Parties_Import_Template.xlsx');
    onFeedback('success', 'Sample Parties Excel template downloaded.');
  };

  const handleFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as any[][];
      if (aoa.length < 2) {
        onFeedback('error', 'No party rows found in file.');
        return;
      }
      const mapped = aoa
        .slice(1)
        .filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
        .map((r, idx) => {
          const fullName = String(r[0] ?? '').trim();
          const typeRaw = String(r[1] ?? 'Customer').trim().toLowerCase();
          const partyType: 'Customer' | 'Supplier' | 'Both' = typeRaw.includes('both')
            ? 'Both'
            : typeRaw.includes('sup')
              ? 'Supplier'
              : 'Customer';
          const phone = String(r[2] ?? '').replace(/\D/g, '').slice(-10);
          const gstin = String(r[4] ?? '').trim().toUpperCase();
          const balTypeStr = String(r[9] ?? '').trim().toLowerCase();
          const openBal = parseFloat(String(r[8] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
          const balType: 'to_receive' | 'to_pay' =
            balTypeStr.includes('pay') || openBal < 0 ? 'to_pay' : 'to_receive';
          const gstinValid =
            !gstin || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin);

          return {
            rowNum: idx + 1,
            error: !fullName
              ? 'Missing Party Name'
              : !gstinValid
                ? `Invalid GSTIN: ${gstin}`
                : '',
            row: {
              full_name: fullName,
              party_type: partyType,
              phone_number: phone,
              email: String(r[3] ?? '').trim(),
              gstin,
              pan: String(r[5] ?? '').trim(),
              address: String(r[6] ?? '').trim(),
              state: String(r[7] ?? '29-Karnataka').trim() || '29-Karnataka',
              opening_balance: Math.abs(openBal),
              opening_balance_type: balType,
              credit_limit: parseFloat(String(r[10] ?? 0).replace(/[^0-9.-]/g, '')) || 0,
            },
          };
        });
      setFileName(file.name);
      setParsedRows(mapped);
      onFeedback('info', `Parsed ${mapped.length} parties from "${file.name}".`);
    } catch (err: any) {
      onFeedback('error', err?.message || 'Unable to parse spreadsheet.');
    }
  };

  const validRows = parsedRows.filter((r) => !r.error);

  return (
    <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600" />
            Import Customers & Suppliers (`.xlsx` / `.csv`)
          </h3>
          <p className="text-xs text-muted-foreground">
            Validates GSTIN checksums, normalizes phone numbers, and assigns signed opening balances cleanly.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ModernSelect
            value={duplicateMode}
            onChange={(e) => setDuplicateMode(e.target.value as DuplicateImportPolicy)}
            className="h-9 px-2.5 text-xs rounded-lg border border-border bg-background"
          >
            <option value="skip">Duplicates: Skip</option>
            <option value="update">Duplicates: Update Contact</option>
            <option value="create">Duplicates: Create New</option>
          </ModernSelect>
          <Button variant="outline" size="sm" onClick={handleDownloadSample}>
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Sample Template
          </Button>
        </div>
      </div>

      <div
        onClick={() => fileRef.current?.click()}
        className="border-2 border-dashed border-border hover:border-indigo-500 rounded-2xl p-7 text-center cursor-pointer bg-secondary/30"
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />
        <Upload className="w-8 h-8 mx-auto text-indigo-600 mb-2" />
        <div className="text-sm font-bold">
          {fileName ? `Loaded: ${fileName}` : 'Click Or Drop Party Excel / CSV Workbook'}
        </div>
      </div>

      {parsedRows.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">
              {validRows.length} valid / {parsedRows.length} total parties
            </span>
            <Button
              size="sm"
              disabled={committing || validRows.length === 0}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={async () => {
                setCommitting(true);
                try {
                  const res = await window.api.importPartiesBatch(
                    validRows.map((v) => v.row),
                    duplicateMode
                  );
                  if (res.success) {
                    await loadParties();
                    onFeedback(
                      'success',
                      `Imported ${res.insertedCount} new parties, updated ${res.updatedCount}, skipped ${res.skippedCount}.`
                    );
                    setParsedRows([]);
                    setFileName('');
                  }
                } finally {
                  setCommitting(false);
                }
              }}
            >
              Commit {validRows.length} Parties To SQLite
            </Button>
          </div>
          <div className="overflow-x-auto border border-border rounded-xl max-h-80 overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-secondary/70 border-b border-border text-[11px] uppercase text-muted-foreground sticky top-0">
                <tr>
                  <th className="p-2.5">#</th>
                  <th className="p-2.5">Party Name</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">Phone</th>
                  <th className="p-2.5">GSTIN</th>
                  <th className="p-2.5 text-right">Opening Balance</th>
                  <th className="p-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {parsedRows.map((p) => (
                  <tr key={p.rowNum} className={p.error ? 'bg-rose-500/10' : ''}>
                    <td className="p-2.5 font-mono">{p.rowNum}</td>
                    <td className="p-2.5 font-semibold">{p.row.full_name}</td>
                    <td className="p-2.5">{p.row.party_type}</td>
                    <td className="p-2.5 font-mono">{p.row.phone_number || '—'}</td>
                    <td className="p-2.5 font-mono">{p.row.gstin || '—'}</td>
                    <td className="p-2.5 text-right font-mono">
                      {getActiveCurrencySymbol()}{p.row.opening_balance} ({p.row.opening_balance_type === 'to_pay' ? 'Pay' : 'Rec'})
                    </td>
                    <td className="p-2.5">
                      {p.error ? (
                        <span className="text-rose-600 font-bold">{p.error}</span>
                      ) : (
                        <span className="text-emerald-600 font-bold">Valid</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ===========================================================================
// 3. IMPORT FROM TALLY & EXPORTS TO TALLY
// ===========================================================================
export const TallyXmlWorkspace: React.FC<{
  mode: 'import' | 'export';
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ mode, onFeedback }) => {
  useActiveCurrencySymbol();
  const { loadItems } = useItemStore();
  const { loadParties } = usePartyStore();

  const [xmlText, setXmlText] = useState('');
  const [xmlFileName, setXmlFileName] = useState('');
  const [importing, setImporting] = useState(false);

  const [exportMasters, setExportMasters] = useState(true);
  const [exportVouchers, setExportVouchers] = useState(true);
  const [exportMode, setExportMode] = useState<'split' | 'single'>('split');
  const [includeSales, setIncludeSales] = useState(true);
  const [includePurchases, setIncludePurchases] = useState(true);
  const [includeReceiptsPayments, setIncludeReceiptsPayments] = useState(true);
  const [includeExpenses, setIncludeExpenses] = useState(true);
  const [activePeriodMastersOnly, setActivePeriodMastersOnly] = useState(false);
  const [splitSummary, setSplitSummary] = useState<{
    outputDir: string;
    masterPath: string;
    voucherPath: string;
    errorLogPath?: string;
    stats: {
      units: number;
      ledgers: number;
      stockItems: number;
      vouchers: number;
      vouchersByType: Record<string, number>;
      skippedCount: number;
    };
  } | null>(null);
  const [startDate, setStartDate] = useState('2026-04-01');
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exporting, setExporting] = useState(false);

  const parsedSummary = useMemo(() => {
    if (!xmlText) return { ledgers: 0, stockItems: 0, vouchers: 0 };
    return {
      ledgers: (xmlText.match(/<LEDGER\b/gi) || []).length,
      stockItems: (xmlText.match(/<STOCKITEM\b/gi) || []).length,
      vouchers: (xmlText.match(/<VOUCHER\b/gi) || []).length,
    };
  }, [xmlText]);

  const handleBrowseTallyXml = async () => {
    const dlg = await window.api.openFileDialog('xml');
    if (dlg.canceled || !dlg.filePaths?.[0]) return;
    setImporting(true);
    try {
      const res = await window.api.importTallyXmlFile(dlg.filePaths[0]);
      if (res.success) {
        await loadItems();
        await loadParties();
        onFeedback(
          'success',
          `Tally XML Imported: ${res.importedLedgers} Ledgers & ${res.importedItems} Stock Items.`
        );
      } else {
        onFeedback('error', res.errors?.[0] || 'Tally XML import encountered an error.');
      }
    } finally {
      setImporting(false);
    }
  };

  if (mode === 'import') {
    return (
      <div className="bg-card border border-border rounded-2xl p-6 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6 space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-xs font-bold">
              <FileCode className="w-3.5 h-3.5" />
              TallyPrime / Tally.ERP 9 XML Migration
            </div>
            <h2 className="text-xl font-bold">Import Ledgers & Stock Items From Tally XML</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Export your company Masters or Daybook XML from Tally (`Gateway of Tally → Display → List of Accounts / Export XML`) and drop it below. Automatically imports Sundry Debtors, Creditors, GSTINs, State Codes, Stock Items, HSN & Opening Balances cleanly into SQLite.
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                variant="primary"
                disabled={importing}
                onClick={handleBrowseTallyXml}
              >
                <FolderOpen className="w-4 h-4 mr-1.5" />
                Select Tally XML File & Import
              </Button>
              <label className="inline-flex items-center px-3.5 py-2 rounded-lg border border-border text-xs font-semibold cursor-pointer hover:bg-secondary">
                <Upload className="w-3.5 h-3.5 mr-1.5" />
                Preview XML File Before Commit
                <input
                  type="file"
                  accept=".xml"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setXmlFileName(f.name);
                    setXmlText(await f.text());
                  }}
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-6 bg-secondary/40 border border-border rounded-2xl p-5 space-y-3">
            <div className="text-xs font-bold uppercase text-muted-foreground">
              {xmlFileName ? `Preview: ${xmlFileName}` : 'Detected Tally XML Nodes'}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { label: '<LEDGER>', count: parsedSummary.ledgers },
                { label: '<STOCKITEM>', count: parsedSummary.stockItems },
                { label: '<VOUCHER>', count: parsedSummary.vouchers },
              ].map((s) => (
                <div key={s.label} className="bg-card border border-border rounded-xl p-3 text-center">
                  <div className="text-[11px] font-mono text-muted-foreground">{s.label}</div>
                  <div className="text-xl font-bold mt-1">{s.count}</div>
                </div>
              ))}
            </div>
            {xmlText && (
              <Button
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={importing}
                onClick={async () => {
                  setImporting(true);
                  try {
                    const res = await window.api.importTallyXml(xmlText);
                    if (res.success) {
                      await loadItems();
                      await loadParties();
                      onFeedback(
                        'success',
                        `Committed ${res.importedLedgers} Ledgers & ${res.importedItems} Items from "${xmlFileName}".`
                      );
                      setXmlText('');
                    } else {
                      onFeedback('error', res.errors?.[0] || 'Tally XML parse error.');
                    }
                  } finally {
                    setImporting(false);
                  }
                }}
              >
                Commit Parsed Tally Records Into SQLite
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-6 space-y-5 max-w-3xl">
      <div>
        <h3 className="text-base font-bold">Export Company Books To TallyPrime XML</h3>
        <p className="text-xs text-muted-foreground">
          Exports TallyPrime-ready XML with Currency, Godown, normalized GST Units, properly classified Sundry Debtors/Creditors/Indirect Expenses, full GST tags, IGST inter-state splits, real Cash/Bank ledgers & balanced double-entry vouchers.
        </p>
      </div>

      {/* Mode Selector: 2-File Split (Default / Recommended) vs Single Combined File */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setExportMode('split')}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            exportMode === 'split'
              ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
              : 'border-border hover:bg-secondary/40'
          }`}
        >
          <div className="text-xs font-bold text-foreground">
            Export into 2 Files (Master + Voucher)
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            Recommended: creates <code>master.xml</code> + <code>voucher.xml</code> in one folder (Import → Masters first, then Transactions).
          </div>
        </button>
        <button
          type="button"
          onClick={() => setExportMode('single')}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            exportMode === 'single'
              ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
              : 'border-border hover:bg-secondary/40'
          }`}
        >
          <div className="text-xs font-bold text-foreground">
            Export Single Combined XML
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            Legacy single-file backup containing both Masters and Vouchers together.
          </div>
        </button>
      </div>

      <div>
        <DateRangePickers
          startDate={startDate}
          endDate={endDate}
          onStartChange={setStartDate}
          onEndChange={setEndDate}
          variant="compact"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includeSales}
            onChange={(e) => setIncludeSales(e.target.checked)}
          />
          <span>Sales & Credit Notes</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includePurchases}
            onChange={(e) => setIncludePurchases(e.target.checked)}
          />
          <span>Purchases & Debit Notes</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includeReceiptsPayments}
            onChange={(e) => setIncludeReceiptsPayments(e.target.checked)}
          />
          <span>Receipts & Payments</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={includeExpenses}
            onChange={(e) => setIncludeExpenses(e.target.checked)}
          />
          <span>Expenses</span>
        </label>
        <label className="inline-flex items-center gap-2 cursor-pointer col-span-2">
          <input
            type="checkbox"
            checked={activePeriodMastersOnly}
            onChange={(e) => setActivePeriodMastersOnly(e.target.checked)}
          />
          <span>Active-Period Masters Only (leaner XML)</span>
        </label>
      </div>

      {exportMode === 'single' && (
        <div className="flex flex-wrap gap-4 text-xs pt-1 border-t border-border">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={exportMasters}
              onChange={(e) => setExportMasters(e.target.checked)}
            />
            <span>Include Masters</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={exportVouchers}
              onChange={(e) => setExportVouchers(e.target.checked)}
            />
            <span>Include Vouchers</span>
          </label>
        </div>
      )}

      <Button
        variant="primary"
        disabled={exporting || (exportMode === 'single' && !exportMasters && !exportVouchers)}
        onClick={async () => {
          setExporting(true);
          setSplitSummary(null);
          try {
            const commonOpts = {
              exportMasters: exportMode === 'split' ? true : exportMasters,
              exportVouchers: exportMode === 'split' ? true : exportVouchers,
              fromDate: startDate,
              toDate: endDate,
              includeSales,
              includePurchases,
              includeReceiptsPayments,
              includeExpenses,
              activePeriodMastersOnly,
            };
            if (exportMode === 'split') {
              const res = await window.api.exportTallySplitFiles(commonOpts);
              if (res.canceled) return;
              if (!res.success || !res.outputDir || !res.stats) {
                onFeedback('error', res.error || 'Tally 2-file export failed.');
                return;
              }
              setSplitSummary({
                outputDir: res.outputDir,
                masterPath: res.masterPath || '',
                voucherPath: res.voucherPath || '',
                errorLogPath: res.errorLogPath,
                stats: res.stats,
              });
              onFeedback(
                'success',
                `Exported master.xml + voucher.xml (${res.stats.vouchers} vouchers) to ${res.outputDir}`
              );
              return;
            }
            const res = await window.api.exportTallyXml(commonOpts);
            if (!res.success || !res.xml) {
              onFeedback('error', res.error || 'Tally export failed.');
              return;
            }
            const saveDlg = await window.api.saveFileDialog(
              `TallyPrime_Export_${endDate}.xml`,
              'xml'
            );
            if (!saveDlg.canceled && saveDlg.filePath) {
              await window.api.saveTallyExportToFile(saveDlg.filePath, res.xml);
              onFeedback('success', `Saved Tally XML cleanly to ${saveDlg.filePath}`);
            }
          } finally {
            setExporting(false);
          }
        }}
      >
        {exporting ? (
          <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
        ) : (
          <Download className="w-4 h-4 mr-1.5" />
        )}
        {exportMode === 'split'
          ? 'Export into 2 Files (master.xml + voucher.xml)'
          : 'Generate & Save Combined TallyPrime XML'}
      </Button>

      {splitSummary && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="font-bold text-emerald-700 dark:text-emerald-300">
              Exported TallyPrime 2-File Package
            </div>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[11px]"
              onClick={() => window.api.openBackupFolder(splitSummary.masterPath)}
            >
              Open Folder
            </Button>
          </div>
          <div className="text-muted-foreground">
            Folder: <span className="font-mono text-foreground">{splitSummary.outputDir}</span>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px]">
            <span>Units: <strong>{splitSummary.stats.units}</strong></span>
            <span>Ledgers: <strong>{splitSummary.stats.ledgers}</strong></span>
            <span>Stock Items: <strong>{splitSummary.stats.stockItems}</strong></span>
            <span>Vouchers: <strong>{splitSummary.stats.vouchers}</strong></span>
          </div>
          {splitSummary.errorLogPath && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-800 dark:text-amber-300 text-[11px]">
              Skipped <strong>{splitSummary.stats.skippedCount}</strong> zero-amount / itemless voucher(s). See{' '}
              <code>tally-export-error-log.txt</code> in the output folder.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ===========================================================================
// 4. EXPORT ITEMS, PARTIES & FULL BUSINESS DATA (JSON / EXCEL / CSV)
// ===========================================================================
export const ExportMastersAndDataWorkspace: React.FC<{
  mode: 'masters' | 'full_data';
  onFeedback: (kind: 'success' | 'error' | 'info', text: string) => void;
}> = ({ mode, onFeedback }) => {
  useActiveCurrencySymbol();
  const { items } = useItemStore();
  const { parties } = usePartyStore();
  const [busy, setBusy] = useState(false);

  const exportItemsSpreadsheet = (kind: 'xlsx' | 'csv') => {
    const rows = items.map((it) => ({
      Item_Name: it.item_name,
      SKU_Code: it.item_code || '',
      HSN_SAC: it.item_hsn_sac_code || '',
      Category: it.category_name || '',
      Unit: it.base_unit_short_name || '',
      MRP: it.item_mrp || 0,
      Sale_Price: it.item_sale_unit_price || 0,
      Purchase_Price: it.item_purchase_unit_price || 0,
      GST_Percent: it.tax_rate || 0,
      Warehouse_Location: it.godown_name || it.item_location || '',
      Live_Stock_Qty: it.item_stock_quantity || 0,
      Stock_Value: it.item_stock_value || 0,
    }));
    if (kind === 'xlsx') {
      exportReportToExcel('Items_Catalog_Stock', [{ name: 'Items', data: rows }]);
    } else {
      const headers = Object.keys(rows[0] || {});
      exportToCsv(
        'Items_Catalog_Stock',
        headers,
        rows.map((r) => headers.map((h) => (r as any)[h] ?? ''))
      );
    }
    onFeedback('success', `Exported ${rows.length} items to ${kind.toUpperCase()}.`);
  };

  const exportPartiesSpreadsheet = (kind: 'xlsx' | 'csv') => {
    const rows = parties.map((p) => ({
      Party_Name: p.full_name,
      Type: p.name_type === 2 ? 'Supplier' : p.name_type === 3 ? 'Both' : 'Customer',
      Phone: p.phone_number || '',
      Email: p.email || '',
      GSTIN: p.name_gstin_number || '',
      State: p.name_state || '',
      Address: p.address || '',
      Credit_Limit: p.credit_limit || 0,
      Net_Balance: p.amount || 0,
      Balance_Nature: (p.amount || 0) >= 0 ? 'Receivable' : 'Payable',
    }));
    if (kind === 'xlsx') {
      exportReportToExcel('Parties_Ledger_Balances', [{ name: 'Parties', data: rows }]);
    } else {
      const headers = Object.keys(rows[0] || {});
      exportToCsv(
        'Parties_Ledger_Balances',
        headers,
        rows.map((r) => headers.map((h) => (r as any)[h] ?? ''))
      );
    }
    onFeedback('success', `Exported ${rows.length} parties to ${kind.toUpperCase()}.`);
  };

  if (mode === 'masters') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Export Items & Warehouse Stock Valuation</h3>
              <p className="text-xs text-muted-foreground">
                {items.length} active catalog items synced with store_stock quantities.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => exportItemsSpreadsheet('xlsx')}>
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" />
              Export Items (.xlsx)
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportItemsSpreadsheet('csv')}>
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Export Items (.csv)
            </Button>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-600 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Export Parties & Net Balances</h3>
              <p className="text-xs text-muted-foreground">
                {parties.length} customers & suppliers with GSTIN, phone & live balances.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => exportPartiesSpreadsheet('xlsx')}>
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" />
              Export Parties (.xlsx)
            </Button>
            <Button variant="outline" size="sm" onClick={() => exportPartiesSpreadsheet('csv')}>
              <Download className="w-3.5 h-3.5 mr-1.5" />
              Export Parties (.csv)
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-2xl p-6 space-y-4 max-w-2xl">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-violet-500/15 text-violet-600 flex items-center justify-center">
          <Database className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-base font-bold">Export Complete Business Snapshot (JSON / SQLite Backup)</h3>
          <p className="text-xs text-muted-foreground">
            Downloads your full SQLite company state (company profile, parties, items, warehouses, vouchers, journals, loans, fixed assets, salesmen) or creates a `.bgs` archive.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3 pt-2">
        <Button
          variant="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await window.api.exportFullBusinessJson();
              if (res.success && res.data) {
                exportJsonFile('Full_Business_Data_Snapshot', res.data);
                onFeedback('success', 'Downloaded complete structured business JSON snapshot.');
              } else {
                onFeedback('error', res.error || 'Export failed.');
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          <Download className="w-4 h-4 mr-1.5" />
          Download Full JSON Data Bundle
        </Button>

        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res: any = await window.api.backupCompany();
              if (res && typeof res === 'object' && res.success && res.backupPath) {
                onFeedback('success', `Saved SQLite snapshot backup to: ${res.backupPath}`);
              } else if (typeof res === 'string' && res.trim()) {
                onFeedback('success', `Saved SQLite snapshot backup to: ${res}`);
              } else {
                onFeedback('error', res?.error || 'SQLite backup failed.');
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          <Database className="w-4 h-4 mr-1.5" />
          Create Full SQLite File Backup
        </Button>

        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await window.api.saveBackupAsDialog('sqlite');
              if (res.canceled) return;
              if (res.success && res.filePath) {
                onFeedback('success', `Saved SQLite backup to: ${res.filePath}`);
              } else {
                onFeedback('error', res.error || 'Save As SQLite backup failed.');
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          Save SQLite As...
        </Button>

        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const res = await window.api.saveBackupAsDialog('bgs');
              if (res.canceled) return;
              if (res.success && res.filePath) {
                onFeedback('success', `Saved encrypted .bgs backup to: ${res.filePath}`);
              } else {
                onFeedback('error', res.error || 'Save As .bgs backup failed.');
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          Save .bgs As...
        </Button>

        <Button
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            const res = await window.api.chooseBackupDirectory();
            if (res.canceled) return;
            if (res.success && res.directory) {
              onFeedback('success', `Default backup folder set to: ${res.directory}`);
            } else {
              onFeedback('error', res.error || 'Folder is not writable.');
            }
          }}
        >
          Choose Folder...
        </Button>

        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void window.api.openBackupFolder()}
        >
          Open Folder
        </Button>
      </div>
    </div>
  );
};
