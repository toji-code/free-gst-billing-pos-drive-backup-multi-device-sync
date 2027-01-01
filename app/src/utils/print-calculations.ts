import { PrintConfig } from '../types/print';
import { BankAccount } from '../types/banking';
import { CompanyMeta } from '../types/company';
import { getBaseCurrencyMeta } from './currency';
import { useAppSettingsStore } from '../store/settings.store';

export interface HsnSummaryRow {
  hsn: string;
  taxRate: number;
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  totalTaxAmount: number;
}

export interface PrintableLineItemLike {
  item_name: string;
  item_code?: string;
  hsn_sac_code?: string;
  lineitem_hsn_sac_code?: string;
  quantity: number;
  lineitem_free_quantity?: number;
  unit_name?: string;
  priceperunit: number;
  mrp?: number;
  discount_percent?: number;
  discount_amount?: number;
  tax_rate?: number;
  lineitem_taxable_amount: number;
  lineitem_tax_amount: number;
  lineitem_cgst_amount: number;
  lineitem_sgst_amount: number;
  lineitem_igst_amount: number;
  lineitem_cess_amount: number;
  total_amount: number;
  batch_number?: string;
  expiry_date?: string;
  mfg_date?: string;
  serial_number?: string;
  serial_numbers?: string[];
}

/**
 * Formats an amount cleanly using active Base Currency decimal & number-grouping settings.
 */
export function formatINR(value: number | undefined | null): string {
  const num = Number(value) || 0;
  const meta = getBaseCurrencyMeta(useAppSettingsStore.getState().settings);
  return num.toLocaleString(meta.locale, {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
}

/**
 * Groups line items by HSN/SAC code and GST rate slab for statutory HSN summary tables.
 */
export function buildHsnSummary(items: PrintableLineItemLike[]): HsnSummaryRow[] {
  const map = new Map<string, HsnSummaryRow>();

  for (const item of items) {
    const hsn = (item.hsn_sac_code || item.lineitem_hsn_sac_code || '').trim() || '—';
    const taxRate = Number(item.tax_rate) || 0;
    const key = `${hsn}|${taxRate}`;
    const existing = map.get(key) || {
      hsn,
      taxRate,
      taxableValue: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      cessAmount: 0,
      totalTaxAmount: 0,
    };

    existing.taxableValue += Number(item.lineitem_taxable_amount) || 0;
    existing.cgstAmount += Number(item.lineitem_cgst_amount) || 0;
    existing.sgstAmount += Number(item.lineitem_sgst_amount) || 0;
    existing.igstAmount += Number(item.lineitem_igst_amount) || 0;
    existing.cessAmount += Number(item.lineitem_cess_amount) || 0;
    existing.totalTaxAmount += Number(item.lineitem_tax_amount) || 0;

    map.set(key, existing);
  }

  return Array.from(map.values()).filter(
    (row) => row.taxableValue > 0 || row.totalTaxAmount > 0 || row.hsn !== '—'
  );
}

/**
 * Computes genuine MRP + discount customer savings ("You Saved ₹X.XX").
 * - For any line item with MRP > 0, savings = (mrp * (qty + freeQty)) - line.total_amount
 * - Adds bill-level discount_amount on top when applicable.
 * - If no line item has MRP > 0, uses explicit item discounts + bill discount so savings still reflect real discounts.
 */
export function computeMrpSavings(
  items: PrintableLineItemLike[],
  billDiscountAmount: number = 0
): { totalMrpSavings: number; hasMrpData: boolean } {
  let mrpSavings = 0;
  let itemDiscountOnlySavings = 0;
  let hasMrpData = false;

  for (const item of items) {
    const qty = Number(item.quantity) || 0;
    const freeQty = Number(item.lineitem_free_quantity) || 0;
    const mrp = Number(item.mrp) || 0;
    const charged = Number(item.total_amount) || 0;

    if (mrp > 0) {
      hasMrpData = true;
      const totalMrpValue = mrp * (qty + freeQty);
      if (totalMrpValue > charged) {
        mrpSavings += totalMrpValue - charged;
      }
    } else if (Number(item.discount_amount) > 0) {
      itemDiscountOnlySavings += Number(item.discount_amount) || 0;
    }
  }

  const extraBillDiscount = Math.max(0, Number(billDiscountAmount) || 0);
  const rawSavings = hasMrpData
    ? mrpSavings + itemDiscountOnlySavings + extraBillDiscount
    : itemDiscountOnlySavings + extraBillDiscount;

  return {
    totalMrpSavings: Math.round(rawSavings * 100) / 100,
    hasMrpData,
  };
}

/**
 * Resolves the effective Business UPI ID and payee display name from PrintConfig,
 * active Bank Accounts, or Company metadata.
 */
export function resolveEffectiveUpi(
  config: PrintConfig,
  activeCompany?: CompanyMeta | null,
  bankAccounts?: BankAccount[]
): { upiId: string; payeeName: string; bankAccount?: BankAccount } {
  const primaryUpiBank = bankAccounts?.find((a) => a.upi_id && a.upi_id.trim().length > 0);
  const firstBank = bankAccounts?.find((a) => a.account_id > 1 || Boolean(a.bank_name));
  const upiId = (config.upiId || primaryUpiBank?.upi_id || '').trim();
  const payeeName = (
    config.upiPayeeName ||
    activeCompany?.name ||
    primaryUpiBank?.account_name ||
    'Merchant'
  ).trim();

  return {
    upiId,
    payeeName,
    bankAccount: primaryUpiBank || firstBank,
  };
}

/**
 * Wraps already-rendered HTML container markup + active stylesheets into a complete
 * print-ready standalone HTML5 document for Electron print / printToPDF.
 */
function collectInlineDocumentStyles(): string {
  if (typeof document === 'undefined') return '';
  const blocks: string[] = [];
  const sheets = Array.from(document.styleSheets || []);
  for (const sheet of sheets) {
    try {
      const rules = Array.from(sheet.cssRules || []);
      if (rules.length > 0) {
        blocks.push(`<style>${rules.map((r) => r.cssText).join('\n')}</style>`);
        continue;
      }
    } catch {
      // External cross-origin stylesheet (e.g. Google Fonts) cannot expose cssRules
    }
    const owner = sheet.ownerNode as HTMLElement | null;
    if (owner?.outerHTML) {
      blocks.push(owner.outerHTML);
    }
  }
  if (blocks.length > 0) return blocks.join('\n');
  return Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((el) => el.outerHTML)
    .join('\n');
}

/**
 * Generates self-contained print CSS + body HTML wrapper so Electron webContents.printToPDF
 * or webContents.print() produces clean, margin-accurate pages in both dev and production builds.
 */
export function buildPrintableHtmlDocument(params: {
  bodyHtml: string;
  title: string;
  isThermal?: boolean;
  paperSize?: string;
  orientation?: 'portrait' | 'landscape';
  marginTopMm?: number;
  marginBottomMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
}): string {
  const styles = collectInlineDocumentStyles();

  const isThermal = Boolean(params.isThermal);
  const pageRule = isThermal
    ? `${params.paperSize === '2inch' ? '58mm' : params.paperSize === '4inch' ? '104mm' : '80mm'} auto`
    : `${params.paperSize === 'A5' ? 'A5' : params.paperSize === 'Letter' ? 'letter' : 'A4'} ${
        params.orientation === 'landscape' ? 'landscape' : 'portrait'
      }`;

  const pageMargin = isThermal
    ? '0 !important'
    : `${params.marginTopMm ?? 6}mm ${params.marginRightMm ?? 6}mm ${params.marginBottomMm ?? 6}mm ${
        params.marginLeftMm ?? 6
      }mm`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${params.title.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</title>
  ${styles}
  <style>
    @page {
      size: ${pageRule};
      margin: ${pageMargin};
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .print-copy-page {
      page-break-after: always;
      break-after: page;
    }
    .print-copy-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    table { page-break-inside: auto; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    .no-print { display: none !important; }
  </style>
</head>
<body>
  ${params.bodyHtml}
</body>
</html>`;
}
