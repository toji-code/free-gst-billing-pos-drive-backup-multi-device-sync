import { isInterStateGstSupply, isUtgstSupply, resolveIndianStateCode } from '../../utils/gst-calculator';
import { normalizeGstState } from '../../utils/gst-states';
import { REGULAR_TYPOGRAPHY, getRegularTypography } from '../../utils/print-templates/print-typography';

export { isInterStateGstSupply, isUtgstSupply, resolveIndianStateCode, normalizeGstState };
export * from '../../utils/print-templates/print-typography';
export * from '../../utils/print-templates/print-document-semantics';
import {
  PrintDocumentSemantics,
  PrintDocumentType,
} from '../../utils/print-templates/print-document-semantics';

/**
 * Formats shop address cleanly as "street, pincode, state" without duplicating pincode or state.
 */
export function formatShopAddress(address?: string, pincode?: string, state?: string): string {
  const base = String(address || '').trim().replace(/,+$/, '');
  const pin = String(pincode || '').trim();
  const stateName = String(state || '').trim().replace(/^\d{1,2}\s*[-–—]\s*/, '').trim();
  const parts: string[] = [];
  if (base) parts.push(base);
  if (pin && !base.includes(pin)) parts.push(pin);
  if (stateName && !base.toLowerCase().includes(stateName.toLowerCase())) parts.push(stateName);
  return parts.join(', ');
}

const GST_STANDARD_UQCS = new Set([
  'BAG', 'BAL', 'BDL', 'BKL', 'BOU', 'BOX', 'BTL', 'BUN', 'CAN', 'CBM', 'CCM',
  'CMS', 'CTN', 'DOZ', 'DRM', 'GGK', 'GMS', 'GRS', 'GYD', 'KGS', 'KLR', 'KME',
  'LTR', 'MLT', 'MTR', 'MTS', 'NOS', 'OTH', 'PAC', 'PCS', 'PRS', 'QTL', 'ROL',
  'SET', 'SQF', 'SQM', 'SQY', 'TBS', 'TGM', 'THD', 'TON', 'TUB', 'UGS', 'UNT', 'YDS',
]);

const GST_UQC_ALIASES: Record<string, string> = {
  PC: 'PCS',
  PIECE: 'PCS',
  PIECES: 'PCS',
  NO: 'NOS',
  NUM: 'NOS',
  NUMBER: 'NOS',
  NUMBERS: 'NOS',
  EA: 'PCS',
  EACH: 'PCS',
  BAGS: 'BAG',
  KG: 'KGS',
  KILO: 'KGS',
  KILOGRAM: 'KGS',
  KILOGRAMS: 'KGS',
  GM: 'GMS',
  GRAM: 'GMS',
  GRAMS: 'GMS',
  L: 'LTR',
  LT: 'LTR',
  LTRS: 'LTR',
  LITER: 'LTR',
  LITERS: 'LTR',
  LITRE: 'LTR',
  LITRES: 'LTR',
  ML: 'MLT',
  M: 'MTR',
  MT: 'TON',
  MTRS: 'MTR',
  METER: 'MTR',
  METERS: 'MTR',
  METRE: 'MTR',
  METRES: 'MTR',
  'SQM': 'SQM',
  'SQ.M': 'SQM',
  'SQMTR': 'SQM',
  'SQFT': 'SQF',
  'SQ.FT': 'SQF',
  BOXES: 'BOX',
  BX: 'BOX',
  BOTTLE: 'BTL',
  BOTTLES: 'BTL',
  BOTTEL: 'BTL',
  CANS: 'CAN',
  CARTON: 'CTN',
  CTNS: 'CTN',
  DOZEN: 'DOZ',
  PACK: 'PAC',
  PACKS: 'PAC',
  PKT: 'PAC',
  PKTS: 'PAC',
  PACKET: 'PAC',
  ROLL: 'ROL',
  ROLLS: 'ROL',
  SETS: 'SET',
  TONS: 'TON',
  UNIT: 'UNT',
  UNITS: 'UNT',
  QUINTAL: 'QTL',
  PAIR: 'PRS',
  PAIRS: 'PRS',
  TUBE: 'TUB',
  STRIP: 'PAC',
};

export function normalizePrintUqc(rawUqc?: string | null): string {
  const clean = String(rawUqc || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return '';
  if (GST_UQC_ALIASES[clean]) return GST_UQC_ALIASES[clean];
  if (GST_STANDARD_UQCS.has(clean)) return clean;
  return 'OTH';
}

const INDIAN_GST_SLABS = [0, 0.25, 3, 5, 12, 18, 28, 40];

export function snapToIndianGstSlab(rawPct: number): number {
  const n = Number(rawPct) || 0;
  if (n <= 0.05) return 0;
  let best = n;
  let minDiff = Infinity;
  for (const slab of INDIAN_GST_SLABS) {
    const diff = Math.abs(n - slab);
    if (diff < minDiff) {
      minDiff = diff;
      best = slab;
    }
  }
  return minDiff <= 0.6 ? best : round2(n);
}

export interface YouSavedLineInput {
  qty?: number;
  quantity?: number;
  mrp?: number;
  rate?: number;
  taxable?: number;
  taxAmt?: number;
  cessAmt?: number;
  discountAmt?: number;
  discount?: number;
  total?: number;
  amount?: number;
}

/**
 * Canonical Vyapar-parity You Saved calculator.
 * - Hard-returns 0 on Purchase / Purchase-Return documents.
 * - Compares tax-inclusive MRP * qty against the post-discount tax-inclusive line total.
 * - Guards against tax-exclusive stored line totals by falling back to taxable + tax + cess.
 * - Never double-counts line discount on top of (MRP * qty - lineInclusiveTotal).
 */
export function calculateYouSaved(
  items: YouSavedLineInput[],
  billDiscount = 0,
  isPurchaseDoc = false
): number {
  if (isPurchaseDoc) return 0;
  let lineSavings = 0;
  for (const it of items || []) {
    const qty = Number(it.qty ?? it.quantity ?? 0) || 0;
    const mrp = Number(it.mrp ?? 0) || 0;
    const disc = Math.max(0, Number(it.discountAmt ?? it.discount ?? 0) || 0);
    const taxable = Math.max(0, Number(it.taxable ?? 0) || 0);
    const tax = Math.max(0, Number(it.taxAmt ?? 0) || 0);
    const cess = Math.max(0, Number(it.cessAmt ?? 0) || 0);
    const rawTotal = Number(it.total ?? it.amount ?? 0) || 0;
    const inclusiveFallback = taxable > 0 ? round2(taxable + tax + cess) : 0;

    let lineInclusiveTotal = rawTotal;
    if (tax > 0 && inclusiveFallback > 0) {
      if (rawTotal <= 0 || Math.abs(rawTotal - taxable) < 0.02) {
        lineInclusiveTotal = inclusiveFallback;
      }
    } else if (lineInclusiveTotal <= 0) {
      lineInclusiveTotal =
        inclusiveFallback > 0
          ? inclusiveFallback
          : Math.max(0, round2((Number(it.rate ?? 0) || 0) * qty - disc));
    }

    if (mrp > 0) {
      lineSavings += Math.max(0, round2(mrp * qty - lineInclusiveTotal));
    } else {
      lineSavings += disc;
    }
  }
  return round2(lineSavings + Math.max(0, round2(Number(billDiscount) || 0)));
}

export interface HsnMatrixRow {
  hsn: string;
  taxRate: number;
  taxable: number;
  cgstRate: number;
  cgst: number;
  sgstRate: number;
  sgst: number;
  utgstRate: number;
  utgst: number;
  igstRate: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface HsnMatrixResult {
  rows: HsnMatrixRow[];
  totalTaxable: number;
  totalCgst: number;
  totalSgst: number;
  totalUtgst: number;
  totalIgst: number;
  totalCess: number;
  totalTax: number;
}

export interface SlabSummaryRow {
  label: string;
  rate: number;
  amount: number;
}

export interface NormalizedTemplateLineItem {
  index: number;
  name: string;
  description: string;
  code: string;
  hsn: string;
  size: string;
  batch: string;
  imageUrl: string;
  qty: number;
  freeQty?: number;
  unit: string;
  mrp: number;
  rate: number;
  taxableUnitPrice: number;
  inclusiveUnitPrice: number;
  discountAmt: number;
  discountPct: number;
  taxRate: number;
  taxable: number;
  taxAmt: number;
  cgstAmt?: number;
  sgstAmt?: number;
  utgstAmt?: number;
  igstAmt?: number;
  cessAmt: number;
  total: number;
}

export interface ExtraChargesBreakdown {
  freight: number;
  insurance: number;
  packing: number;
  other: number;
  total: number;
}

export interface PrintToggleFlags {
  showCompanyName: boolean;
  showCompanyAddress: boolean;
  showCompanyPhone: boolean;
  showCompanyEmail: boolean;
  showCompanyGstin: boolean;
  showInclusiveUnitPrice: boolean;
  showCustomerDetails: boolean;
  showItemSNo: boolean;
  showHsn: boolean;
  showMrp: boolean;
  showDiscount: boolean;
  showUnit: boolean;
  showTotalQty: boolean;
  showDecimal: boolean;
  showTaxBreakup: boolean;
  showYouSaved: boolean;
  showBankDetails: boolean;
  showPaymentMode: boolean;
  showUpiQr: boolean;
  showFooterNote: boolean;
  showGreeting: boolean;
  showTermsAndConditions: boolean;
  // 14 new structural & compliance flags
  showShipTo: boolean;
  showTransportDetails: boolean;
  showReverseCharge: boolean;
  showIrnBlock: boolean;
  showAmountInWords: boolean;
  showTaxInWords: boolean;
  showPreviousBalance: boolean;
  showExtraCharges: boolean;
  showCopyCheckboxes: boolean;
  showDeclaration: boolean;
  showCustomerSignature: boolean;
  showItemImage: boolean;
  showCashTendered: boolean;
  showCess: boolean;
}

export type CopyTypeKey = 'ORIGINAL' | 'DUPLICATE' | 'TRIPLICATE' | 'EXTRA';

export const INVOICE_COPY_META: Record<CopyTypeKey, { index: number; shortLabel: string; bannerLabel: string }> = {
  ORIGINAL: { index: 0, shortLabel: 'Original', bannerLabel: 'ORIGINAL FOR RECIPIENT' },
  DUPLICATE: { index: 1, shortLabel: 'Duplicate', bannerLabel: 'DUPLICATE FOR TRANSPORTER' },
  TRIPLICATE: { index: 2, shortLabel: 'Triplicate', bannerLabel: 'TRIPLICATE FOR SUPPLIER' },
  EXTRA: { index: 3, shortLabel: 'Extra OC', bannerLabel: 'EXTRA COPY' },
};

export interface NormalizedPrintDocument {
  flags: PrintToggleFlags;
  docType: PrintDocumentType;
  semantics: PrintDocumentSemantics;
  docTitle: string;
  copyType?: CopyTypeKey;
  copyLabel: string;
  forceShowCopyLabel?: boolean;
  invoiceNo: string;
  date: string;
  time: string;
  dueDate: string;
  originalInvoiceNo: string;
  originalInvoiceDate: string;
  placeOfSupply: string;
  placeOfSupplyCode: string;
  paymentMode: string;
  paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
  reverseCharge: boolean;
  reverseChargeNotice: string;
  isComposition: boolean;
  compositionNotice: string;
  isInterState: boolean;
  isUtgst: boolean;
  stateTaxLabel: 'IGST' | 'UTGST' | 'SGST';
  stateTaxFullLabel: 'Integrated Tax' | 'UT Tax' | 'State Tax';
  isPurchaseDoc: boolean;

  companyName: string;
  companyTagline: string;
  companyAddress: string;
  companyPincode: string;
  companyPhone: string;
  companyEmail: string;
  companyWebsite: string;
  companyGstin: string;
  companyPan: string;
  companyState: string;
  companyStateCode: string;
  companyFssai: string;
  companyCin: string;
  companyLogoUrl: string;
  signatureUrl: string;

  partyName: string;
  partyAddress: string;
  partyPhone: string;
  partyEmail: string;
  partyGstin: string;
  partyPan: string;
  partyPin: string;
  partyState: string;
  partyStateCode: string;

  shipToName: string;
  shipToAddress: string;
  shipToGstin: string;
  shipToPin: string;
  shipToState: string;
  shipToStateCode: string;

  irn: string;
  ackNo: string;
  ackDate: string;
  eInvoiceQrDataUrl: string;
  ewayBillNo: string;
  ewayBillDate?: string;
  ewayQrDataUrl?: string;
  transportMode?: string;
  transportDistanceKm?: number;
  challanNo: string;
  challanDate: string;
  orderNo: string;
  orderDate: string;
  supplierRef: string;
  transportName: string;
  transportId: string;
  vehicleNo: string;
  dispatchDocNo: string;
  destination: string;
  deliveryTerms: string;

  bankName: string;
  bankBranch: string;
  bankAccountNo: string;
  bankIfsc: string;
  bankHolder: string;
  upiId: string;
  upiQrDataUrl: string;

  items: NormalizedTemplateLineItem[];
  totalQty: number;
  subTotal: number;
  discountTotal: number;
  billDiscount?: number;
  extraCharges: number;
  extraChargesBreakdown: ExtraChargesBreakdown;
  cessTotal: number;
  roundOff: number;
  grandTotal: number;
  receivedAmount: number;
  cashTendered: number;
  changeReturn: number;
  balanceAmount: number;
  previousBalance: number;
  currentBalance: number;
  totalSaved: number;

  hsnMatrix: HsnMatrixResult;
  slabSummary: SlabSummaryRow[];
  amountInWords: string;
  taxInWords: string;

  terms: string;
  remark: string;
  footerNote: string;
  greetingText: string;
  declarationText: string;
  signatureLabel: string;
  accentColor: string;
  paperSize?: 'A4' | 'A5';
  orientation?: 'portrait' | 'landscape';
  paperWidthMm: number;
  charWidth: number;
}

export function escapeHtml(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && !Number.isFinite(val)) return '';
  const s = String(val);
  if (s === 'undefined' || s === 'null' || s === 'NaN') return '';
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeImageUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (/^data:image\/(png|jpeg|jpg|webp|svg\+xml|gif);base64,/i.test(s)) return s;
  return '';
}

export function derivePanFromGstin(gstin: unknown): string {
  const g = String(gstin || '').trim().toUpperCase();
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return '';
  return g.slice(2, 12);
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && rem > 0) return `${ONES[h]} Hundred ${twoDigits(rem)}`;
  if (h > 0) return `${ONES[h]} Hundred`;
  return twoDigits(rem);
}

function numberCore(n: number): string {
  if (n < 100) return twoDigits(n);
  if (n < 1000) return threeDigits(n);
  const th = Math.floor(n / 1000);
  const rem = n % 1000;
  return `${numberCore(th)} Thousand${rem ? ' ' + threeDigits(rem) : ''}`;
}

export function numberToIndianWords(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const rounded = Math.round(safe * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);

  if (rupees === 0 && paise === 0) return 'Rupees Zero Only';

  const parts: string[] = [];
  const crores = Math.floor(rupees / 10000000);
  const lakhs = Math.floor((rupees % 10000000) / 100000);
  const thousands = Math.floor((rupees % 100000) / 1000);
  const hundreds = rupees % 1000;

  if (crores > 0) parts.push(`${crores >= 100 ? numberCore(crores) : twoDigits(crores)} Crore`);
  if (lakhs > 0) parts.push(`${twoDigits(lakhs)} Lakh`);
  if (thousands > 0) parts.push(`${twoDigits(thousands)} Thousand`);
  if (hundreds > 0) parts.push(threeDigits(hundreds));

  let out = `Rupees ${parts.length ? parts.join(' ') : 'Zero'}`;
  if (paise > 0) {
    out += ` and ${twoDigits(paise)} Paise`;
  }
  return `${out} Only`;
}

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function fmtMoney(n: number, symbol = '₹', decimals = 2): string {
  const val = decimals === 0 ? Math.round(Number(n) || 0) : round2(n);
  return `${symbol}${val.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

export function fmtNum(n: number, decimals = 2): string {
  const val = decimals === 0 ? Math.round(Number(n) || 0) : round2(n);
  return val.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function buildHsnTaxMatrix(
  items: Array<{
    hsn?: string;
    taxRate?: number;
    taxable?: number;
    taxAmt?: number;
    cgstAmt?: number;
    sgstAmt?: number;
    utgstAmt?: number;
    igstAmt?: number;
    cessAmt?: number;
  }>,
  isInterState: boolean,
  isUtgst = false
): HsnMatrixResult {
  const map = new Map<string, HsnMatrixRow>();
  let flip = false;
  for (const it of items) {
    const hsn = String(it.hsn || '-').trim() || '-';
    const taxRate = round2(Number(it.taxRate) || 0);
    const key = `${hsn}::${taxRate}`;
    const taxable = round2(Number(it.taxable) || 0);
    const gstTax = round2(Number(it.taxAmt) || 0);
    const cess = round2(Number(it.cessAmt) || 0);
    let cgst = 0;
    let sgst = 0;
    let utgst = 0;
    let igst = 0;
    if (isInterState) {
      igst = it.igstAmt != null ? round2(Number(it.igstAmt) || 0) : gstTax;
    } else if (it.cgstAmt != null && (it.sgstAmt != null || it.utgstAmt != null)) {
      cgst = round2(Number(it.cgstAmt) || 0);
      sgst = isUtgst ? 0 : round2(Number(it.sgstAmt) || 0);
      utgst = isUtgst ? round2(Number(it.utgstAmt) || 0) : 0;
    } else {
      // Alternate half-paisa tie-breaking across items so CGST and SGST/UTGST stay balanced
      const baseHalf = Math.floor((Math.round(gstTax * 100)) / 2) / 100;
      const rem = round2(gstTax - baseHalf * 2);
      if (rem > 0.001) {
        cgst = flip ? baseHalf : round2(baseHalf + rem);
        const second = flip ? round2(baseHalf + rem) : baseHalf;
        sgst = isUtgst ? 0 : second;
        utgst = isUtgst ? second : 0;
        flip = !flip;
      } else {
        cgst = baseHalf;
        sgst = isUtgst ? 0 : baseHalf;
        utgst = isUtgst ? baseHalf : 0;
      }
    }
    const totalTax = round2((isInterState ? igst : cgst + sgst + utgst) + cess);

    const prev = map.get(key);
    if (prev) {
      prev.taxable = round2(prev.taxable + taxable);
      prev.cgst = round2(prev.cgst + cgst);
      prev.sgst = round2(prev.sgst + sgst);
      prev.utgst = round2(prev.utgst + utgst);
      prev.igst = round2(prev.igst + igst);
      prev.cess = round2(prev.cess + cess);
      prev.totalTax = round2(prev.totalTax + totalTax);
    } else {
      map.set(key, {
        hsn,
        taxRate,
        taxable,
        cgstRate: isInterState ? 0 : round2(taxRate / 2),
        cgst,
        sgstRate: !isInterState && !isUtgst ? round2(taxRate / 2) : 0,
        sgst,
        utgstRate: !isInterState && isUtgst ? round2(taxRate / 2) : 0,
        utgst,
        igstRate: isInterState ? taxRate : 0,
        igst,
        cess,
        totalTax,
      });
    }
  }

  const rows = Array.from(map.values()).sort((a, b) => a.taxRate - b.taxRate || a.hsn.localeCompare(b.hsn));
  // Enforce exact CGST === SGST (or UTGST) symmetry across intra-state HSN matrix totals
  if (!isInterState && rows.length > 0) {
    const sumCgst = round2(rows.reduce((s, r) => s + r.cgst, 0));
    const sumSecond = round2(rows.reduce((s, r) => s + (isUtgst ? r.utgst : r.sgst), 0));
    if (Math.abs(sumCgst - sumSecond) >= 0.009) {
      const targetHalf = round2((sumCgst + sumSecond) / 2);
      const last = rows[rows.length - 1];
      const deltaC = round2(targetHalf - sumCgst);
      const deltaS = round2(targetHalf - sumSecond);
      last.cgst = round2(last.cgst + deltaC);
      if (isUtgst) last.utgst = round2(last.utgst + deltaS);
      else last.sgst = round2(last.sgst + deltaS);
      last.totalTax = round2(last.cgst + (isUtgst ? last.utgst : last.sgst) + last.cess);
    }
  }
  return {
    rows,
    totalTaxable: round2(rows.reduce((s, r) => s + r.taxable, 0)),
    totalCgst: round2(rows.reduce((s, r) => s + r.cgst, 0)),
    totalSgst: round2(rows.reduce((s, r) => s + r.sgst, 0)),
    totalUtgst: round2(rows.reduce((s, r) => s + r.utgst, 0)),
    totalIgst: round2(rows.reduce((s, r) => s + r.igst, 0)),
    totalCess: round2(rows.reduce((s, r) => s + r.cess, 0)),
    totalTax: round2(rows.reduce((s, r) => s + r.totalTax, 0)),
  };
}

export function buildSlabSummary(
  items: Array<{ taxRate?: number; taxAmt?: number; cgstAmt?: number; sgstAmt?: number; utgstAmt?: number; igstAmt?: number; cessAmt?: number }>,
  isInterState: boolean,
  isUtgst = false
): SlabSummaryRow[] {
  const byRate = new Map<number, { total: number; cgst: number; second: number }>();
  let totalCess = 0;
  for (const it of items) {
    const rate = round2(Number(it.taxRate) || 0);
    const tax = round2(Number(it.taxAmt) || 0);
    totalCess = round2(totalCess + (Number(it.cessAmt) || 0));
    if (rate <= 0 && tax <= 0) continue;
    const prev = byRate.get(rate) || { total: 0, cgst: 0, second: 0 };
    if (isInterState) {
      prev.total = round2(prev.total + (it.igstAmt != null ? Number(it.igstAmt) || 0 : tax));
    } else if (it.cgstAmt != null && (it.sgstAmt != null || it.utgstAmt != null)) {
      prev.cgst = round2(prev.cgst + (Number(it.cgstAmt) || 0));
      prev.second = round2(prev.second + (Number(isUtgst ? it.utgstAmt : it.sgstAmt) || 0));
      prev.total = round2(prev.cgst + prev.second);
    } else {
      prev.total = round2(prev.total + tax);
    }
    byRate.set(rate, prev);
  }
  const out: SlabSummaryRow[] = [];
  for (const rate of Array.from(byRate.keys()).sort((a, b) => a - b)) {
    const entry = byRate.get(rate)!;
    if (isInterState) {
      out.push({ label: `IGST@${rate}%`, rate, amount: entry.total });
    } else {
      const half = round2(rate / 2);
      const symHalf = round2(entry.total / 2);
      out.push({ label: `CGST@${half}%`, rate: half, amount: symHalf });
      out.push({ label: `${isUtgst ? 'UTGST' : 'SGST'}@${half}%`, rate: half, amount: symHalf });
    }
  }
  if (totalCess > 0.001) {
    out.push({ label: 'Cess', rate: 0, amount: totalCess });
  }
  return out;
}

export function resolveDynamicDocTitle(txnType?: number, totalTax?: number, isComposition = false): string {
  const t = Number(txnType) || 1;
  if (t === 21) return 'CREDIT NOTE';
  if (t === 23) return 'DEBIT NOTE';
  if (t === 2) return 'PURCHASE BILL';
  if (t === 28) return 'PURCHASE ORDER';
  if (t === 27) return 'ESTIMATE / QUOTATION';
  if (t === 83) return 'PROFORMA INVOICE';
  if (t === 24) return 'SALE ORDER';
  if (t === 30) return 'DELIVERY CHALLAN';
  if (isComposition || (Number(totalTax) || 0) <= 0.001) return 'BILL OF SUPPLY';
  return 'TAX INVOICE';
}

export function renderResponsiveQrBlock(
  doc: NormalizedPrintDocument,
  opts?: { sizePx?: number; label?: string; boxed?: boolean }
): string {
  // Block merchant collection QR on non-sale docs (Purchase, Debit/Credit Note, PO, etc.), paid bills, or when toggled off
  if (!doc.flags?.showUpiQr || !doc.semantics?.allowUpiQr || doc.isPurchaseDoc || doc.balanceAmount <= 0.01 || !doc.upiQrDataUrl) return '';
  const size = opts?.sizePx || 88;
  const label = escapeHtml(opts?.label || 'Pay using UPI');
  const boxStyle = opts?.boxed
    ? 'border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#fff;'
    : 'padding:2px;';
  return `<div data-testid="upi-qr-block" class="no-break" style="display:inline-flex;flex-direction:column;align-items:center;text-align:center;max-width:100%;${boxStyle}">
    <img src="${escapeHtml(doc.upiQrDataUrl)}" alt="UPI QR" style="width:clamp(56px,${size}px,100%);height:auto;aspect-ratio:1/1;image-rendering:pixelated;display:block;" />
    <div style="font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;margin-top:3px;color:#0f172a;">${label}</div>
    ${doc.upiId ? `<div style="font-size:${REGULAR_TYPOGRAPHY.footer};color:#475569;max-width:160px;overflow-wrap:anywhere;">${escapeHtml(doc.upiId)}</div>` : ''}
  </div>`;
}

export function displayUnitPrice(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): number {
  return doc.flags?.showInclusiveUnitPrice === false ? it.taxableUnitPrice : it.inclusiveUnitPrice;
}

export function basePrintCss(
  paper: 'A4' | 'A5' = 'A4',
  orientation: 'portrait' | 'landscape' = 'portrait'
): string {
  const safePaper = paper === 'A5' ? 'A5' : 'A4';
  const safeOrientation = orientation === 'landscape' ? 'landscape' : 'portrait';
  const pageSize = `${safePaper} ${safeOrientation}`;
  const margin = safePaper === 'A5' ? '5mm' : '6mm';
  const typo = getRegularTypography(safePaper);
  const sheetMinHeight =
    safePaper === 'A5'
      ? safeOrientation === 'landscape'
        ? '138mm'
        : '200mm'
      : safeOrientation === 'landscape'
        ? '198mm'
        : '285mm';
  return `
    html, body, * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      box-sizing: border-box;
    }
    @page { size: ${pageSize}; margin: ${margin}; }
    body {
      margin: 0;
      padding: 0;
      font-family: ${typo.fontFamily};
      -webkit-font-smoothing: antialiased;
      color: #0f172a;
      background: #ffffff;
      font-size: ${typo.body};
      line-height: ${typo.bodyLineHeight};
      font-variant-numeric: tabular-nums;
    }
    .invoice-sheet {
      display: flex;
      flex-direction: column;
      width: 100%;
      min-height: ${sheetMinHeight};
      background: #ffffff;
      box-sizing: border-box;
    }
    .items-zone {
      flex: 1 0 auto;
      display: flex;
      flex-direction: column;
      width: 100%;
    }
    .items-zone > table {
      width: 100%;
      flex: 1 0 auto;
      height: 100%;
      border-collapse: collapse;
    }
    .filler-row {
      height: 100%;
    }
    .filler-row td {
      vertical-align: top;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
    }
    .sheet-footer {
      margin-top: auto;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    table { border-collapse: collapse; width: 100%; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    th { font-size: ${typo.tableHeader}; font-weight: 700; letter-spacing: 0.02em; }
    tr, .no-break { break-inside: avoid; page-break-inside: avoid; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ctr { text-align: center; }
    .lbl { font-size: ${typo.meta}; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; }
  `;
}

export function renderHsnMatrixHtml(
  doc: NormalizedPrintDocument,
  accent = '#0f172a',
  headerBg = '#f8fafc',
  opts?: { borderColor?: string; tallyLabels?: boolean }
): string {
  if (doc.isComposition || !doc.flags?.showTaxBreakup || !doc.hsnMatrix.rows.length) return '';
  const isInter = doc.isInterState;
  const isUt = doc.isUtgst;
  const b = escapeHtml(opts?.borderColor || '#cbd5e1');
  const showCess = Boolean(doc.flags?.showCess && doc.hsnMatrix.totalCess > 0.001);
  const stateColTitle = opts?.tallyLabels
    ? isUt ? 'UT Tax' : 'State Tax'
    : isUt ? 'UTGST' : 'SGST';
  const centralColTitle = opts?.tallyLabels ? 'Central Tax' : 'CGST';
  const igstColTitle = opts?.tallyLabels ? 'Integrated Tax' : 'IGST';

  const rowsHtml = doc.hsnMatrix.rows
    .map(
      (r) => `<tr>
        <td style="border:1px solid ${b};padding:3px 5px;">${escapeHtml(r.hsn)}</td>
        <td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(r.taxable)}</td>
        ${
          isInter
            ? `<td class="num" style="border:1px solid ${b};padding:3px 5px;">${r.igstRate}%</td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(r.igst)}</td>`
            : `<td class="num" style="border:1px solid ${b};padding:3px 5px;">${r.cgstRate}%</td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(r.cgst)}</td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${isUt ? r.utgstRate : r.sgstRate}%</td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(isUt ? r.utgst : r.sgst)}</td>`
        }
        ${showCess ? `<td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(r.cess)}</td>` : ''}
        <td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(r.totalTax)}</td>
      </tr>`
    )
    .join('');

  return `<table class="no-break" style="margin-top:6px;font-size:${REGULAR_TYPOGRAPHY.taxSummary};border:1px solid ${b};">
    <thead>
      <tr style="background:${escapeHtml(headerBg)};color:${escapeHtml(accent)};">
        <th rowspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:left;">HSN / SAC</th>
        <th rowspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:right;">Taxable Value</th>
        ${
          isInter
            ? `<th colspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:center;">${igstColTitle}</th>`
            : `<th colspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:center;">${centralColTitle}</th><th colspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:center;">${stateColTitle}</th>`
        }
        ${showCess ? `<th rowspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:right;">Cess</th>` : ''}
        <th rowspan="2" style="border:1px solid ${b};padding:3px 5px;text-align:right;">Total Tax Amount</th>
      </tr>
      <tr style="background:${escapeHtml(headerBg)};color:${escapeHtml(accent)};">
        ${
          isInter
            ? `<th style="border:1px solid ${b};padding:2px 4px;text-align:right;">Rate</th><th style="border:1px solid ${b};padding:2px 4px;text-align:right;">Amount</th>`
            : `<th style="border:1px solid ${b};padding:2px 4px;text-align:right;">Rate</th><th style="border:1px solid ${b};padding:2px 4px;text-align:right;">Amount</th><th style="border:1px solid ${b};padding:2px 4px;text-align:right;">Rate</th><th style="border:1px solid ${b};padding:2px 4px;text-align:right;">Amount</th>`
        }
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr style="font-weight:700;background:#f8fafc;">
        <td style="border:1px solid ${b};padding:3px 5px;">Total</td>
        <td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalTaxable)}</td>
        ${
          isInter
            ? `<td style="border:1px solid ${b};"></td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalIgst)}</td>`
            : `<td style="border:1px solid ${b};"></td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalCgst)}</td><td style="border:1px solid ${b};"></td><td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(isUt ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst)}</td>`
        }
        ${showCess ? `<td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalCess)}</td>` : ''}
        <td class="num" style="border:1px solid ${b};padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalTax)}</td>
      </tr>
    </tbody>
  </table>`;
}
