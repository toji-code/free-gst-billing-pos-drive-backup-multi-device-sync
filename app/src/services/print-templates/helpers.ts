export interface HsnMatrixRow {
  hsn: string;
  taxRate: number;
  taxable: number;
  cgstRate: number;
  cgst: number;
  sgstRate: number;
  sgst: number;
  igstRate: number;
  igst: number;
  totalTax: number;
}

export interface HsnMatrixResult {
  rows: HsnMatrixRow[];
  totalTaxable: number;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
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
  code: string;
  hsn: string;
  size: string;
  batch: string;
  qty: number;
  unit: string;
  mrp: number;
  rate: number;
  discountAmt: number;
  discountPct: number;
  taxRate: number;
  taxable: number;
  taxAmt: number;
  total: number;
}

export interface PrintToggleFlags {
  showCompanyName: boolean;
  showCompanyAddress: boolean;
  showCompanyPhone: boolean;
  showCompanyGstin: boolean;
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
}

export interface NormalizedPrintDocument {
  flags: PrintToggleFlags;
  docTitle: string;
  copyLabel: string;
  invoiceNo: string;
  date: string;
  time: string;
  dueDate: string;
  placeOfSupply: string;
  paymentMode: string;
  paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
  reverseCharge: boolean;
  isInterState: boolean;
  isPurchaseDoc: boolean;

  companyName: string;
  companyTagline: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyWebsite: string;
  companyGstin: string;
  companyPan: string;
  companyState: string;
  companyFssai: string;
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

  shipToName: string;
  shipToAddress: string;
  shipToPin: string;

  irn: string;
  ackNo: string;
  ackDate: string;
  ewayBillNo: string;
  challanNo: string;
  challanDate: string;
  orderNo: string;
  orderDate: string;
  transportName: string;
  vehicleNo: string;
  dispatchDocNo: string;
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
  extraCharges: number;
  roundOff: number;
  grandTotal: number;
  receivedAmount: number;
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

function numberCore(n: number): string {
  if (n < 100) return twoDigits(n);
  if (n < 1000) return threeDigits(n);
  const th = Math.floor(n / 1000);
  const rem = n % 1000;
  return `${numberCore(th)} Thousand${rem ? ' ' + threeDigits(rem) : ''}`;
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
  items: Array<{ hsn?: string; taxRate?: number; taxable?: number; taxAmt?: number }>,
  isInterState: boolean
): HsnMatrixResult {
  const map = new Map<string, HsnMatrixRow>();
  for (const it of items) {
    const hsn = String(it.hsn || '-').trim() || '-';
    const taxRate = round2(Number(it.taxRate) || 0);
    const key = `${hsn}::${taxRate}`;
    const taxable = round2(Number(it.taxable) || 0);
    const totalTax = round2(Number(it.taxAmt) || 0);
    const cgst = isInterState ? 0 : round2(totalTax / 2);
    const sgst = isInterState ? 0 : round2(totalTax - cgst);
    const igst = isInterState ? totalTax : 0;

    const prev = map.get(key);
    if (prev) {
      prev.taxable = round2(prev.taxable + taxable);
      prev.cgst = round2(prev.cgst + cgst);
      prev.sgst = round2(prev.sgst + sgst);
      prev.igst = round2(prev.igst + igst);
      prev.totalTax = round2(prev.totalTax + totalTax);
    } else {
      map.set(key, {
        hsn,
        taxRate,
        taxable,
        cgstRate: isInterState ? 0 : round2(taxRate / 2),
        cgst,
        sgstRate: isInterState ? 0 : round2(taxRate / 2),
        sgst,
        igstRate: isInterState ? taxRate : 0,
        igst,
        totalTax,
      });
    }
  }

  const rows = Array.from(map.values()).sort((a, b) => a.taxRate - b.taxRate || a.hsn.localeCompare(b.hsn));
  return {
    rows,
    totalTaxable: round2(rows.reduce((s, r) => s + r.taxable, 0)),
    totalCgst: round2(rows.reduce((s, r) => s + r.cgst, 0)),
    totalSgst: round2(rows.reduce((s, r) => s + r.sgst, 0)),
    totalIgst: round2(rows.reduce((s, r) => s + r.igst, 0)),
    totalTax: round2(rows.reduce((s, r) => s + r.totalTax, 0)),
  };
}

export function buildSlabSummary(
  items: Array<{ taxRate?: number; taxAmt?: number }>,
  isInterState: boolean
): SlabSummaryRow[] {
  const byRate = new Map<number, number>();
  for (const it of items) {
    const rate = round2(Number(it.taxRate) || 0);
    const tax = round2(Number(it.taxAmt) || 0);
    if (rate <= 0 && tax <= 0) continue;
    byRate.set(rate, round2((byRate.get(rate) || 0) + tax));
  }
  const out: SlabSummaryRow[] = [];
  for (const rate of Array.from(byRate.keys()).sort((a, b) => a - b)) {
    const total = byRate.get(rate) || 0;
    if (isInterState) {
      out.push({ label: `IGST@${rate}%`, rate, amount: total });
    } else {
      const half = round2(rate / 2);
      const cgst = round2(total / 2);
      const sgst = round2(total - cgst);
      out.push({ label: `CGST@${half}%`, rate: half, amount: cgst });
      out.push({ label: `SGST@${half}%`, rate: half, amount: sgst });
    }
  }
  return out;
}

export function resolveDynamicDocTitle(txnType?: number, totalTax?: number): string {
  const t = Number(txnType) || 1;
  if (t === 21) return 'CREDIT NOTE';
  if (t === 23) return 'DEBIT NOTE';
  if (t === 2) return 'PURCHASE BILL';
  if (t === 28) return 'PURCHASE ORDER';
  if (t === 27) return 'ESTIMATE / QUOTATION';
  if (t === 83) return 'PROFORMA INVOICE';
  if (t === 24) return 'SALE ORDER';
  if (t === 30) return 'DELIVERY CHALLAN';
  if ((Number(totalTax) || 0) <= 0.001) return 'BILL OF SUPPLY';
  return 'TAX INVOICE';
}

export function renderResponsiveQrBlock(
  doc: NormalizedPrintDocument,
  opts?: { sizePx?: number; label?: string; boxed?: boolean }
): string {
  // Block merchant collection QR on Purchase / Purchase-Return docs, paid bills, or when toggled off
  if (!doc.flags?.showUpiQr || doc.isPurchaseDoc || doc.balanceAmount <= 0.01 || !doc.upiQrDataUrl) return '';
  const size = opts?.sizePx || 88;
  const label = escapeHtml(opts?.label || 'Pay using UPI');
  const boxStyle = opts?.boxed
    ? 'border:1px solid #cbd5e1;border-radius:6px;padding:6px;background:#fff;'
    : 'padding:2px;';
  return `<div data-testid="upi-qr-block" class="no-break" style="display:inline-flex;flex-direction:column;align-items:center;text-align:center;max-width:100%;${boxStyle}">
    <img src="${escapeHtml(doc.upiQrDataUrl)}" alt="UPI QR" style="width:clamp(56px,${size}px,100%);height:auto;aspect-ratio:1/1;image-rendering:pixelated;display:block;" />
    <div style="font-size:9px;font-weight:700;margin-top:3px;color:#0f172a;">${label}</div>
    ${doc.upiId ? `<div style="font-size:8px;color:#475569;max-width:140px;overflow-wrap:anywhere;">${escapeHtml(doc.upiId)}</div>` : ''}
  </div>`;
}

export function basePrintCss(
  paper: 'A4' | 'A5' = 'A4',
  orientation: 'portrait' | 'landscape' = 'portrait'
): string {
  const safePaper = paper === 'A5' ? 'A5' : 'A4';
  const safeOrientation = orientation === 'landscape' ? 'landscape' : 'portrait';
  const pageSize = `${safePaper} ${safeOrientation}`;
  const margin = safePaper === 'A5' ? '5mm' : '8mm';
  const isA5 = safePaper === 'A5';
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
      font-family: "Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      -webkit-font-smoothing: antialiased;
      color: #0f172a;
      background: #ffffff;
      font-size: ${isA5 ? '8.5px' : '10px'};
      line-height: 1.4;
      font-variant-numeric: tabular-nums;
    }
    table { border-collapse: collapse; width: 100%; }
    thead { display: table-header-group; }
    tfoot { display: table-footer-group; }
    th { font-size: ${isA5 ? '8px' : '9px'}; font-weight: 700; letter-spacing: 0.02em; }
    tr, .no-break { break-inside: avoid; page-break-inside: avoid; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ctr { text-align: center; }
    .lbl { font-size: ${isA5 ? '7.5px' : '8.5px'}; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; }
  `;
}

export function renderHsnMatrixHtml(doc: NormalizedPrintDocument, accent = '#0f172a', headerBg = '#f8fafc'): string {
  if (!doc.flags?.showTaxBreakup || !doc.hsnMatrix.rows.length) return '';
  const isInter = doc.isInterState;
  const rowsHtml = doc.hsnMatrix.rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.hsn)}</td>
        <td class="num">${fmtMoney(r.taxable)}</td>
        ${
          isInter
            ? `<td class="num">${r.igstRate}%</td><td class="num">${fmtMoney(r.igst)}</td>`
            : `<td class="num">${r.cgstRate}%</td><td class="num">${fmtMoney(r.cgst)}</td><td class="num">${r.sgstRate}%</td><td class="num">${fmtMoney(r.sgst)}</td>`
        }
        <td class="num">${fmtMoney(r.totalTax)}</td>
      </tr>`
    )
    .join('');
  return `<table class="no-break" style="margin-top:6px;font-size:9.5px;border:1px solid #cbd5e1;">
    <thead>
      <tr style="background:${escapeHtml(headerBg)};color:${escapeHtml(accent)};">
        <th rowspan="2" style="border:1px solid #cbd5e1;padding:3px 5px;text-align:left;">HSN / SAC</th>
        <th rowspan="2" style="border:1px solid #cbd5e1;padding:3px 5px;text-align:right;">Taxable Value</th>
        ${
          isInter
            ? `<th colspan="2" style="border:1px solid #cbd5e1;padding:3px 5px;text-align:center;">IGST</th>`
            : `<th colspan="2" style="border:1px solid #cbd5e1;padding:3px 5px;text-align:center;">CGST</th><th colspan="2" style="border:1px solid #cbd5e1;padding:3px 5px;text-align:center;">SGST</th>`
        }
        <th rowspan="2" style="border:1px solid #cbd5e1;padding:3px 5px;text-align:right;">Total Tax</th>
      </tr>
      <tr style="background:${escapeHtml(headerBg)};color:${escapeHtml(accent)};">
        ${
          isInter
            ? `<th style="border:1px solid #cbd5e1;padding:2px 4px;text-align:right;">Rate</th><th style="border:1px solid #cbd5e1;padding:2px 4px;text-align:right;">Amt</th>`
            : `<th style="border:1px solid #cbd5e1;padding:2px 4px;text-align:right;">Rate</th><th style="border:1px solid #cbd5e1;padding:2px 4px;text-align:right;">Amt</th><th style="border:1px solid #cbd5e1;padding:2px 4px;text-align:right;">Rate</th><th style="border:1px solid #cbd5e1;padding:2px 4px;text-align:right;">Amt</th>`
        }
      </tr>
    </thead>
    <tbody>
      ${rowsHtml.replace(/<td/g, '<td style="border:1px solid #cbd5e1;padding:3px 5px;"')}
      <tr style="font-weight:700;background:#f8fafc;">
        <td style="border:1px solid #cbd5e1;padding:3px 5px;">Total</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalTaxable)}</td>
        ${
          isInter
            ? `<td style="border:1px solid #cbd5e1;"></td><td class="num" style="border:1px solid #cbd5e1;padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalIgst)}</td>`
            : `<td style="border:1px solid #cbd5e1;"></td><td class="num" style="border:1px solid #cbd5e1;padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalCgst)}</td><td style="border:1px solid #cbd5e1;"></td><td class="num" style="border:1px solid #cbd5e1;padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalSgst)}</td>`
        }
        <td class="num" style="border:1px solid #cbd5e1;padding:3px 5px;">${fmtMoney(doc.hsnMatrix.totalTax)}</td>
      </tr>
    </tbody>
  </table>`;
}
