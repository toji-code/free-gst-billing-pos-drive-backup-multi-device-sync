import {
  PrintConfig,
  PrintModuleKey,
  resolvePrintRouteForModule,
} from '../types/print';
import { usePrintStore } from '../store/print.store';
import { useCompanyStore } from '../store/company.store';
import { buildPrintableHtmlDocument } from '../utils/print-calculations';

export type DispatchPrintKind = 'sale' | 'purchase' | 'voucher' | 'report' | 'html';

export interface DispatchPrintRequest {
  module: PrintModuleKey;
  kind: DispatchPrintKind;
  data: any;
  title?: string;
  forceMode?: 'thermal' | 'normal';
  silentOverride?: boolean;
}

export interface DispatchPrintResult {
  success: boolean;
  engineUsed?: 'escpos' | 'driver' | 'normal';
  printerUsed?: string;
  error?: string;
}

export interface ThermalDocumentPayload {
  companyName: string;
  companyAddress?: string;
  companyPhone?: string;
  companyGstin?: string;
  title?: string;
  refNumber: string;
  date: string;
  partyName?: string;
  lines: Array<{ name: string; qty: number; rate: number; amount: number; hsn?: string }>;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  grandTotal: number;
  paidAmount?: number;
  balanceDue?: number;
  footerNote?: string;
  upiQrData?: string;
}

const DOUBLE_CLICK_COOLDOWN_MS = 1000;
let lastPrintKey = '';
let lastPrintAt = 0;

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildUpiUri(config: PrintConfig, amount: number, companyName: string): string | undefined {
  const upiId = String(config.upiId || '').trim();
  if (!upiId || !config.showUpiQr || amount <= 0) return undefined;
  const payee = encodeURIComponent(String(config.upiPayeeName || companyName || 'Store').trim());
  return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${payee}&am=${amount.toFixed(2)}&cu=INR`;
}

/** Pure deterministic mapper from structured invoice/voucher JSON to ESC/POS ThermalDocumentPayload. */
export function mapToThermalDoc(
  data: any,
  config: PrintConfig,
  company?: { name?: string; address?: string; phone?: string; gstin?: string } | null
): ThermalDocumentPayload {
  const txn = data?.transaction || data?.voucher?.payment || data?.voucher?.expense || data || {};
  const rawLines = Array.isArray(txn.line_items)
    ? txn.line_items
    : Array.isArray(data?.lines)
      ? data.lines
      : [];

  const grandTotal = Number(txn.txn_total_amount ?? txn.txn_cash_amount ?? txn.grandTotal ?? 0) || 0;
  const paidAmount = Number(txn.txn_cash_amount ?? txn.paidAmount ?? 0) || 0;
  const balanceDue = Number(txn.txn_balance_amount ?? txn.balanceDue ?? Math.max(0, grandTotal - paidAmount)) || 0;
  const companyName = String(company?.name || txn.firm_name || 'BUSINESS').trim();
  const qrAmount = config.upiQrOnlyWhenBalanceDue && balanceDue > 0 ? balanceDue : grandTotal;
  const cleanFooter = String(config.thermalFooterText || '').trim();

  return {
    companyName,
    companyAddress: company?.address || undefined,
    companyPhone: company?.phone || undefined,
    companyGstin: company?.gstin || undefined,
    title: String(data?.title || txn.title || 'TAX INVOICE'),
    refNumber: String(txn.txn_ref_number_char || txn.refNumber || 'DOC'),
    date: String(txn.txn_date || txn.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    partyName: txn.party_name || txn.full_name || data?.partyName || undefined,
    lines: rawLines.map((li: any) => {
      const qty = Number(li.lineitem_qty ?? li.qty ?? 1) || 1;
      const rate = Number(li.lineitem_price_per_unit ?? li.rate ?? 0) || 0;
      const amount = Number(li.lineitem_total_amount ?? li.amount ?? qty * rate) || 0;
      return {
        name: String(li.item_name ?? li.lineitem_description ?? li.name ?? 'Item'),
        qty,
        rate,
        amount,
        hsn: li.lineitem_hsn_sac_code || li.hsn || undefined,
      };
    }),
    subtotal: Number(txn.txn_sub_total ?? txn.subtotal ?? grandTotal) || grandTotal,
    discountAmount: Number(txn.txn_discount_amount ?? txn.discountAmount ?? 0) || 0,
    taxAmount: Number(txn.txn_tax_amount ?? txn.taxAmount ?? 0) || 0,
    grandTotal,
    paidAmount,
    balanceDue,
    footerNote: cleanFooter || undefined,
    upiQrData: buildUpiUri(config, qrAmount, companyName),
  };
}

/** Pure deterministic HTML builder for invoices/vouchers/reports (zero React DOM scraping). */
export function buildDeterministicPrintHtml(
  kind: DispatchPrintKind,
  data: any,
  config: PrintConfig,
  company: { name?: string; address?: string; phone?: string; gstin?: string } | null | undefined,
  isThermal: boolean,
  title: string
): string {
  if (kind === 'html' && typeof data === 'string') {
    return buildPrintableHtmlDocument({
      bodyHtml: data,
      title,
      isThermal,
      paperSize: isThermal ? config.thermalPageSize : config.paperSize,
      orientation: config.orientation,
      marginTopMm: isThermal ? 0 : config.marginTopMm,
      marginBottomMm: isThermal ? 0 : config.marginBottomMm,
      marginLeftMm: isThermal ? 0 : config.marginLeftMm,
      marginRightMm: isThermal ? 0 : config.marginRightMm,
    });
  }

  if (kind === 'report' && data?.columns && data?.rows) {
    const headerCells = (data.columns as any[])
      .map((c) => `<th style="text-align:${c.align || 'left'};padding:6px 8px;border-bottom:1.5px solid #0f172a;">${escapeHtml(c.label)}</th>`)
      .join('');
    const bodyRows = (data.rows as Record<string, any>[])
      .map(
        (row) =>
          `<tr>${(data.columns as any[])
            .map(
              (c) =>
                `<td style="text-align:${c.align || 'left'};padding:5px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(row[c.key] ?? '')}</td>`
            )
            .join('')}</tr>`
      )
      .join('');
    const bodyHtml = `
      <div style="font-family:Inter,Arial,sans-serif;color:#0f172a;padding:8px;">
        <h2 style="margin:0 0 4px 0;font-size:16px;">${escapeHtml(data.title || title)}</h2>
        ${data.dateRange ? `<div style="font-size:11px;color:#475569;margin-bottom:10px;">${escapeHtml(data.dateRange)}</div>` : ''}
        <table style="width:100%;border-collapse:collapse;font-size:11px;">
          <thead><tr>${headerCells}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>`;
    return buildPrintableHtmlDocument({
      bodyHtml,
      title: data.title || title,
      isThermal,
      paperSize: isThermal ? config.thermalPageSize : config.paperSize,
      orientation: config.orientation,
      marginTopMm: isThermal ? 0 : 8,
      marginBottomMm: isThermal ? 0 : 8,
      marginLeftMm: isThermal ? 0 : 8,
      marginRightMm: isThermal ? 0 : 8,
    });
  }

  const doc = mapToThermalDoc(data, config, company);
  const thermalTpl = config.thermalTheme || 'theme2';
  const regularTpl = config.regularTheme || 'tally';
  const isBoldHeader = isThermal && thermalTpl === 'theme4';
  const isCompact = (isThermal && thermalTpl === 'theme3') || (!isThermal && regularTpl === 'compact-half');
  const isExecRegular = !isThermal && regularTpl === 'modern';
  const isGridRegular = !isThermal && (regularTpl === 'tally' || regularTpl === 'distributor-grid');
  const cellPad = isCompact ? '2px 3px' : '4px 6px';
  const tableBorderStyle = isGridRegular ? 'border:1px solid #334155;' : '';

  const weight = isThermal
    ? config.thermalDarkness === 'extra-dark' || isBoldHeader
      ? 800
      : config.thermalDarkness === 'normal'
        ? 600
        : 700
    : 500;
  const rowsHtml = doc.lines
    .map(
      (li) => `
      <tr>
        <td style="text-align:left;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};${tableBorderStyle}">${escapeHtml(li.name)}</td>
        <td style="text-align:right;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};${tableBorderStyle}">${li.qty}</td>
        <td style="text-align:right;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};${tableBorderStyle}">${li.rate.toFixed(2)}</td>
        <td style="text-align:right;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};${tableBorderStyle}">${li.amount.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const bodyHtml = `
    <div data-template="${escapeHtml(isThermal ? thermalTpl : regularTpl)}" style="font-family:${isThermal ? '"Courier New",Consolas,monospace' : 'Inter,Arial,sans-serif'};color:#000;font-weight:${weight};padding:${isThermal ? '2mm' : isCompact ? '6px' : '10px'};">
      <div style="text-align:center;${isExecRegular ? 'background:#0f172a;color:#fff;padding:10px;border-radius:6px;' : isBoldHeader ? 'border-bottom:2px solid #000;padding-bottom:4px;' : ''}">
        <div style="font-size:${isThermal ? (isBoldHeader ? '16px' : '14px') : isCompact ? '15px' : '18px'};font-weight:800;">${escapeHtml(doc.companyName)}</div>
        ${doc.companyAddress ? `<div style="font-size:11px;">${escapeHtml(doc.companyAddress)}</div>` : ''}
        ${doc.companyPhone ? `<div style="font-size:11px;">Ph: ${escapeHtml(doc.companyPhone)}</div>` : ''}
        ${doc.companyGstin ? `<div style="font-size:11px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
      </div>
      <hr style="border:0;border-top:${isBoldHeader ? '2px dashed' : '1.5px solid'} #000;margin:6px 0;" />
      <div style="display:flex;justify-content:space-between;font-size:${isCompact ? '10px' : '11px'};">
        <span><strong>Bill:</strong> ${escapeHtml(doc.refNumber)}</span>
        <span>${escapeHtml(doc.date)}</span>
      </div>
      ${doc.partyName ? `<div style="font-size:11px;margin-top:2px;"><strong>Party:</strong> ${escapeHtml(doc.partyName)}</div>` : ''}
      <table style="width:100%;border-collapse:collapse;font-size:${isCompact ? '10px' : '11px'};margin-top:6px;${tableBorderStyle}">
        <thead>
          <tr style="border-bottom:1.5px solid #000;${isGridRegular ? 'background:#f1f5f9;' : ''}">
            <th style="text-align:left;padding:${cellPad};${tableBorderStyle}">ITEM</th>
            <th style="text-align:right;padding:${cellPad};${tableBorderStyle}">QTY</th>
            <th style="text-align:right;padding:${cellPad};${tableBorderStyle}">RATE</th>
            <th style="text-align:right;padding:${cellPad};${tableBorderStyle}">AMT</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div style="margin-top:8px;font-size:12px;">
        ${doc.taxAmount && doc.taxAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>GST Tax</span><span>Rs. ${doc.taxAmount.toFixed(2)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:800;margin-top:2px;${isBoldHeader ? 'border:1.5px solid #000;padding:3px 6px;' : ''}"><span>TOTAL</span><span>Rs. ${doc.grandTotal.toFixed(2)}</span></div>
        ${doc.paidAmount && doc.paidAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Received</span><span>Rs. ${doc.paidAmount.toFixed(2)}</span></div>` : ''}
        ${doc.balanceDue && doc.balanceDue > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Balance Due</span><span>Rs. ${doc.balanceDue.toFixed(2)}</span></div>` : ''}
      </div>
      ${doc.footerNote ? `<hr style="border:0;border-top:1px dashed #000;margin:6px 0;" /><div style="text-align:center;font-size:10.5px;">${escapeHtml(doc.footerNote)}</div>` : ''}
    </div>`;

  return buildPrintableHtmlDocument({
    bodyHtml,
    title: title || doc.refNumber,
    isThermal,
    paperSize: isThermal ? config.thermalPageSize : config.paperSize,
    orientation: config.orientation,
    marginTopMm: isThermal ? 0 : config.marginTopMm,
    marginBottomMm: isThermal ? 0 : config.marginBottomMm,
    marginLeftMm: isThermal ? 0 : config.marginLeftMm,
    marginRightMm: isThermal ? 0 : config.marginRightMm,
  });
}

/**
 * Single canonical print entry point across the entire app.
 * Zero preview modals, zero DOM scraping, circling spinner via printStore.isPrinting.
 */
export async function dispatchPrint(req: DispatchPrintRequest): Promise<DispatchPrintResult> {
  const store = usePrintStore.getState();
  const config = store.config;
  const activeCompany = useCompanyStore.getState().activeCompany;
  const companyMeta = activeCompany
    ? {
        name: activeCompany.name,
        address: (activeCompany as any).address || '',
        phone: (activeCompany as any).phone || '',
        gstin: activeCompany.gstin || '',
      }
    : null;

  const baseRoute = resolvePrintRouteForModule(config, req.module);
  const mode: 'thermal' | 'normal' = req.forceMode || baseRoute.mode;
  const isThermal = mode === 'thermal';
  const deviceName = isThermal
    ? String(config.thermalPrinterName || '').trim()
    : String(config.defaultRegularPrinter || '').trim();
  const copies = Math.max(
    1,
    Math.min(10, Number(isThermal ? config.thermalCopies : config.copies) || 1)
  );
  const docTitle = req.title || req.data?.transaction?.txn_ref_number_char || req.data?.title || 'Document';

  // Double-click cooldown guard
  const dedupeKey = `${req.module}:${req.kind}:${docTitle}:${mode}:${deviceName}`;
  const now = Date.now();
  if (lastPrintKey === dedupeKey && now - lastPrintAt < DOUBLE_CLICK_COOLDOWN_MS) {
    return { success: true, printerUsed: deviceName };
  }
  lastPrintKey = dedupeKey;
  lastPrintAt = now;

  store.setPrinting(true);
  store.setLastPrintError(null);

  try {
    const apiAny = (typeof window !== 'undefined' ? window.api : null) as any;

    if (isThermal && config.thermalEngine === 'escpos' && typeof apiAny?.printEscPos === 'function') {
      const thermalDoc = mapToThermalDoc(req.data, config, companyMeta);
      const rollWidth: '58mm' | '80mm' = config.thermalPageSize === '2inch' ? '58mm' : '80mm';
      const res = await apiAny.printEscPos(thermalDoc, {
        deviceName: deviceName || undefined,
        rollWidth,
        darkness: config.thermalDarkness || 'dark',
        thermalTheme: config.thermalTheme || 'theme2',
        autoCut: Boolean(config.thermalAutoCut),
        openDrawer: Boolean(config.thermalOpenCashDrawer),
        showUpiQr: Boolean(config.showUpiQr && thermalDoc.upiQrData),
        copies,
      });
      if (!res?.success) {
        const err = res?.error || 'Thermal printer offline or unconfigured.';
        store.setLastPrintError(err);
        return { success: false, engineUsed: 'escpos', printerUsed: res?.printerUsed, error: err };
      }
      return { success: true, engineUsed: 'escpos', printerUsed: res.printerUsed };
    }

    const html = buildDeterministicPrintHtml(req.kind, req.data, config, companyMeta, isThermal, docTitle);
    const paperSize = isThermal
      ? (config.thermalPageSize as '2inch' | '3inch' | '4inch') || '3inch'
      : (config.paperSize as 'A4' | 'A5') || 'A4';

    if (typeof apiAny?.printDirectHtml === 'function') {
      const res = await apiAny.printDirectHtml({
        html,
        mode,
        deviceName: deviceName || undefined,
        paperSize,
        copies,
        autoCut: isThermal ? Boolean(config.thermalAutoCut) : false,
        darkness: config.thermalDarkness || 'dark',
      });
      if (!res?.success) {
        const err = res?.error || `No ${isThermal ? 'thermal' : 'regular'} printer configured in Settings → Print.`;
        store.setLastPrintError(err);
        return {
          success: false,
          engineUsed: isThermal ? 'driver' : 'normal',
          printerUsed: res?.printerUsed,
          error: err,
        };
      }
      return {
        success: true,
        engineUsed: isThermal ? 'driver' : 'normal',
        printerUsed: res.printerUsed,
      };
    }

    return { success: false, error: 'Print service unavailable.' };
  } catch (err: any) {
    const msg = err?.message || 'Print failed.';
    store.setLastPrintError(msg);
    return { success: false, error: msg };
  } finally {
    store.setPrinting(false);
  }
}

/** Pure deterministic PDF export helper using the same builders (zero preview modal). */
export async function dispatchExportPdf(params: {
  kind: DispatchPrintKind;
  data: any;
  filename: string;
}): Promise<{ success: boolean; filePath?: string; error?: string }> {
  const config = usePrintStore.getState().config;
  const activeCompany = useCompanyStore.getState().activeCompany;
  const companyMeta = activeCompany
    ? {
        name: activeCompany.name,
        address: (activeCompany as any).address || '',
        phone: (activeCompany as any).phone || '',
        gstin: activeCompany.gstin || '',
      }
    : null;
  const html = buildDeterministicPrintHtml(params.kind, params.data, config, companyMeta, false, params.filename);
  if (!window.api?.exportPdf) {
    return { success: false, error: 'PDF export service unavailable.' };
  }
  return await window.api.exportPdf(html, {
    defaultFileName: params.filename,
    paperSize: config.paperSize || 'A4',
    orientation: config.orientation || 'portrait',
  });
}
