import {
  calculateInvoice,
  LineItemInput,
  round2,
  TAX_EXCLUSIVE,
  TAX_INCLUSIVE,
  AdditionalChargeInput,
  InvoiceCalculationResult,
} from './gst-calculator';

export type DiscountEditDriver = 'percent' | 'amount';
export type PaymentModePillKey = 'cash' | 'upi' | 'bank' | 'card';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGstin(gstin?: string | null): boolean {
  const cleaned = String(gstin || '').trim().toUpperCase();
  if (!cleaned) return true;
  return GSTIN_REGEX.test(cleaned);
}

/**
 * Clamp numeric value safely (zero NaN / Infinity).
 */
export function clampFinite(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function safeParseNumber(raw: string | number | null | undefined, fallback = 0): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;
  if (raw === null || raw === undefined) return fallback;
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (!cleaned) return fallback;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Computes Due Date in local YYYY-MM-DD from Invoice/Bill date + Payment Terms string.
 */
export function computeDueDateFromTerms(txnDate: string, paymentTerms: string): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(txnDate) ? txnDate : '';
  if (!base) return txnDate;

  let offsetDays = 0;
  const normalized = String(paymentTerms || '').trim().toLowerCase();
  if (normalized === 'net 7' || normalized === '7 days') offsetDays = 7;
  else if (normalized === 'net 15' || normalized === '15 days') offsetDays = 15;
  else if (normalized === 'net 30' || normalized === '30 days') offsetDays = 30;
  else if (normalized === 'net 45' || normalized === '45 days') offsetDays = 45;
  else if (normalized === 'net 60' || normalized === '60 days') offsetDays = 60;
  else offsetDays = 0;

  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + offsetDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export interface SyncedDiscount {
  gross: number;
  discountPercent: number;
  discountAmount: number;
  driver: DiscountEditDriver;
}

/**
 * Bi-directional discount sync when editing `%` (clamped 0..100%, 0..gross, zero NaN).
 */
export function syncDiscountFromPercent(
  quantity: number,
  pricePerUnit: number,
  rawPercent: number
): SyncedDiscount {
  const qty = Math.max(0, Number.isFinite(quantity) ? quantity : 0);
  const price = Math.max(0, Number.isFinite(pricePerUnit) ? pricePerUnit : 0);
  const gross = round2(qty * price);
  const discountPercent = round2(clampFinite(rawPercent, 0, 100));
  const discountAmount = round2(clampFinite((gross * discountPercent) / 100, 0, gross));
  return { gross, discountPercent, discountAmount, driver: 'percent' };
}

/**
 * Bi-directional discount sync when editing `Amount` (clamped 0..gross, 0..100%, zero NaN).
 */
export function syncDiscountFromAmount(
  quantity: number,
  pricePerUnit: number,
  rawAmount: number
): SyncedDiscount {
  const qty = Math.max(0, Number.isFinite(quantity) ? quantity : 0);
  const price = Math.max(0, Number.isFinite(pricePerUnit) ? pricePerUnit : 0);
  const gross = round2(qty * price);
  const discountAmount = round2(clampFinite(rawAmount, 0, gross));
  const discountPercent =
    gross > 0 ? round2(clampFinite((discountAmount / gross) * 100, 0, 100)) : 0;
  return { gross, discountPercent, discountAmount, driver: 'amount' };
}

/**
 * Builds gst-calculator LineItemInput respecting whether discount was last edited by `%` or `Amount`.
 * When edited by `Amount`, sends discountPercent = 0 so gst-calculator preserves the exact rupee discount
 * without rounding drift from an intermediate rounded percentage.
 */
export function buildCalcLineInput(params: {
  quantity: number;
  pricePerUnit: number;
  discountPercent?: number;
  discountAmount?: number;
  discountDriver?: DiscountEditDriver;
  taxRatePercent: number;
  priceIncludesTax: boolean;
  cessPercent?: number;
  cessPerUnit?: number;
  isInterState?: boolean;
  isUtgst?: boolean;
}): LineItemInput {
  const qty = Math.max(0, Number.isFinite(params.quantity) ? params.quantity : 0);
  const price = Math.max(0, Number.isFinite(params.pricePerUnit) ? params.pricePerUnit : 0);
  const gross = round2(qty * price);

  const driver: DiscountEditDriver =
    params.discountDriver ||
    ((params.discountPercent || 0) <= 0 && (params.discountAmount || 0) > 0
      ? 'amount'
      : 'percent');

  let discPct = 0;
  let discAmt = 0;
  if (driver === 'amount') {
    discAmt = round2(clampFinite(params.discountAmount || 0, 0, gross));
    discPct = 0;
  } else {
    discPct = round2(clampFinite(params.discountPercent || 0, 0, 100));
    discAmt = 0;
  }

  return {
    quantity: qty,
    pricePerUnit: price,
    discountPercent: discPct,
    discountAmount: discAmt,
    taxRatePercent: Math.max(0, Number.isFinite(params.taxRatePercent) ? params.taxRatePercent : 0),
    taxType: params.priceIncludesTax ? TAX_INCLUSIVE : TAX_EXCLUSIVE,
    cessPercent: params.cessPercent || 0,
    cessPerUnit: params.cessPerUnit || 0,
    isInterState: Boolean(params.isInterState),
    isUtgst: Boolean(params.isUtgst),
  };
}

/**
 * Total stock units moved for a line item (`qty + freeQty`). Free Qty adds ₹0 to taxable value.
 */
export function computeRowStockTotal(quantity: number, freeQuantity = 0): number {
  const q = Math.max(0, Number.isFinite(quantity) ? quantity : 0);
  const f = Math.max(0, Number.isFinite(freeQuantity) ? freeQuantity : 0);
  return round2(q + f);
}

/**
 * Convenience inclusive-tax-default calculator used for billing previews and regression tests.
 */
export function calculateBillingSummary(params: {
  lines: Array<{
    quantity: number;
    freeQuantity?: number;
    pricePerUnit: number;
    discountPercent?: number;
    discountAmount?: number;
    discountDriver?: DiscountEditDriver;
    taxRatePercent: number;
    cessPercent?: number;
    cessPerUnit?: number;
  }>;
  additionalCharges?: AdditionalChargeInput[];
  billDiscountPercent?: number;
  billDiscountAmount?: number;
  priceIncludesTax?: boolean;
  autoRoundOff?: boolean;
  enteredPaidAmount?: number;
  isMarkedAsPaid?: boolean;
  isInterState?: boolean;
  isUtgst?: boolean;
}): InvoiceCalculationResult & {
  totalQty: number;
  totalFreeQty: number;
  totalStockUnits: number;
  totalDiscount: number;
  enteredAmount: number;
  changeToReturn: number;
  settlementStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
} {
  const incl = params.priceIncludesTax !== false; // default TRUE (Tax Inclusive)
  const autoRound = params.autoRoundOff !== false; // default TRUE (Round Off ON)

  const calcLines = params.lines.map((li) =>
    buildCalcLineInput({
      quantity: li.quantity,
      pricePerUnit: li.pricePerUnit,
      discountPercent: li.discountPercent,
      discountAmount: li.discountAmount,
      discountDriver: li.discountDriver,
      taxRatePercent: li.taxRatePercent,
      priceIncludesTax: incl,
      cessPercent: li.cessPercent,
      cessPerUnit: li.cessPerUnit,
      isInterState: params.isInterState,
      isUtgst: params.isUtgst,
    })
  );

  const rawResult = calculateInvoice({
    lineItems: calcLines,
    additionalCharges: params.additionalCharges,
    billDiscountPercent: params.billDiscountPercent || 0,
    billDiscountAmount: params.billDiscountAmount || 0,
    autoRoundOff: autoRound,
    amountReceived: 0,
    isInterState: Boolean(params.isInterState),
    isUtgst: Boolean(params.isUtgst),
  });

  const settlement = computeSettlementState(
    rawResult.finalTotal,
    params.enteredPaidAmount || 0,
    Boolean(params.isMarkedAsPaid)
  );

  const totalQty = round2(
    params.lines.reduce((s, l) => s + Math.max(0, Number.isFinite(l.quantity) ? l.quantity : 0), 0)
  );
  const totalFreeQty = round2(
    params.lines.reduce(
      (s, l) => s + Math.max(0, Number.isFinite(l.freeQuantity || 0) ? l.freeQuantity || 0 : 0),
      0
    )
  );
  const totalDiscount = round2(
    rawResult.lines.reduce((s, l) => s + (l.discountAmount || 0), 0) +
      (rawResult.billDiscountAmount || 0)
  );

  return {
    ...rawResult,
    amountReceived: settlement.ledgerSettledAmount,
    balanceDue: settlement.balanceDue,
    paymentStatus: settlement.status === 'PAID' ? 3 : settlement.status === 'PARTIAL' ? 2 : 1,
    totalQty,
    totalFreeQty,
    totalStockUnits: round2(totalQty + totalFreeQty),
    totalDiscount,
    enteredAmount: settlement.enteredAmount,
    changeToReturn: settlement.changeToReturn,
    settlementStatus: settlement.status,
  };
}

export interface SettlementState {
  enteredAmount: number;
  ledgerSettledAmount: number;
  balanceDue: number;
  changeToReturn: number;
  status: 'PAID' | 'PARTIAL' | 'UNPAID';
  isFullyPaid: boolean;
}

/**
 * Reactive settlement state for Received (Sale) / Paid (Purchase) controls.
 */
export function computeSettlementState(
  grandTotalRaw: number,
  enteredRaw: string | number,
  isMarkedAsPaid: boolean
): SettlementState {
  const grandTotal = round2(Math.max(0, Number.isFinite(grandTotalRaw) ? grandTotalRaw : 0));

  if (isMarkedAsPaid) {
    return {
      enteredAmount: grandTotal,
      ledgerSettledAmount: grandTotal,
      balanceDue: 0,
      changeToReturn: 0,
      status: 'PAID',
      isFullyPaid: true,
    };
  }

  const enteredAmount = round2(Math.max(0, safeParseNumber(enteredRaw, 0)));
  if (enteredAmount <= 0.0001) {
    return {
      enteredAmount: 0,
      ledgerSettledAmount: 0,
      balanceDue: grandTotal,
      changeToReturn: 0,
      status: grandTotal <= 0.0001 ? 'PAID' : 'UNPAID',
      isFullyPaid: grandTotal <= 0.0001,
    };
  }

  if (enteredAmount >= grandTotal - 0.009) {
    return {
      enteredAmount,
      ledgerSettledAmount: grandTotal,
      balanceDue: 0,
      changeToReturn: round2(Math.max(0, enteredAmount - grandTotal)),
      status: 'PAID',
      isFullyPaid: true,
    };
  }

  return {
    enteredAmount,
    ledgerSettledAmount: enteredAmount,
    balanceDue: round2(Math.max(0, grandTotal - enteredAmount)),
    changeToReturn: 0,
    status: 'PARTIAL',
    isFullyPaid: false,
  };
}

/**
 * Maps compact pill button key ('cash' | 'upi' | 'bank' | 'card') to real kb_paymentTypes id.
 */
export function resolvePaymentModePillId(
  pillKey: PaymentModePillKey,
  paymentTypes: Array<{ payment_type_id: number; payment_type_name: string }>
): number {
  const list = Array.isArray(paymentTypes) ? paymentTypes : [];
  const lower = (s: string) => String(s || '').toLowerCase();

  if (pillKey === 'cash') {
    return list.find((p) => lower(p.payment_type_name).includes('cash'))?.payment_type_id ?? 1;
  }
  if (pillKey === 'upi') {
    return (
      list.find((p) => lower(p.payment_type_name).includes('upi') || lower(p.payment_type_name).includes('qr'))
        ?.payment_type_id ?? 2
    );
  }
  if (pillKey === 'bank') {
    return (
      list.find(
        (p) =>
          lower(p.payment_type_name).includes('bank') ||
          lower(p.payment_type_name).includes('neft') ||
          lower(p.payment_type_name).includes('rtgs') ||
          lower(p.payment_type_name).includes('transfer')
      )?.payment_type_id ?? 3
    );
  }
  return (
    list.find(
      (p) =>
        lower(p.payment_type_name).includes('card') ||
        lower(p.payment_type_name).includes('credit') ||
        lower(p.payment_type_name).includes('debit')
    )?.payment_type_id ?? 4
  );
}

/**
 * Reverse maps a payment_type_id back to the active segmented pill key.
 */
export function resolveActivePaymentPillKey(
  paymentTypeId: number,
  paymentTypes: Array<{ payment_type_id: number; payment_type_name: string }>
): PaymentModePillKey | null {
  const match = (paymentTypes || []).find((p) => p.payment_type_id === paymentTypeId);
  const name = String(match?.payment_type_name || '').toLowerCase();
  if (name.includes('upi') || name.includes('qr')) return 'upi';
  if (name.includes('bank') || name.includes('neft') || name.includes('rtgs') || name.includes('transfer')) return 'bank';
  if (name.includes('card') || name.includes('credit') || name.includes('debit')) return 'card';
  if (name.includes('cash')) return 'cash';
  if (paymentTypeId === 1) return 'cash';
  if (paymentTypeId === 2) return 'upi';
  if (paymentTypeId === 3) return 'bank';
  if (paymentTypeId === 4) return 'card';
  return null;
}

export function isLineRowEmpty(line: { item_name?: string; item_id?: number | null }): boolean {
  return !String(line.item_name || '').trim() && !line.item_id;
}

/**
 * Guarantees exactly 1 trailing blank ready row at the bottom of the item entry table.
 */
export function ensureTrailingBlankRow<T extends { item_name?: string; item_id?: number | null }>(
  lines: T[],
  createBlank: () => T
): T[] {
  if (!lines || lines.length === 0) return [createBlank()];
  const result = [...lines];
  while (
    result.length > 1 &&
    isLineRowEmpty(result[result.length - 1]) &&
    isLineRowEmpty(result[result.length - 2])
  ) {
    result.pop();
  }
  if (!isLineRowEmpty(result[result.length - 1])) {
    result.push(createBlank());
  }
  return result;
}

/**
 * Safe basic arithmetic evaluator (`+`, `-`, `*`, `/`, parentheses) without `eval` or `Function`.
 */
export function evaluateQuickCalculatorExpression(expr: string): string | null {
  const cleaned = String(expr || '').replace(/\s+/g, '');
  if (!cleaned || /[^0-9+\-*/.()]/.test(cleaned)) return null;

  let pos = 0;
  const peek = () => cleaned[pos];
  const consume = () => cleaned[pos++];

  const parseNumber = (): number => {
    let start = pos;
    let seenDot = false;
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        pos++;
      } else {
        break;
      }
    }
    const token = cleaned.slice(start, pos);
    if (!token || token === '.') throw new Error('Invalid number');
    return Number(token);
  };

  const parseFactor = (): number => {
    const ch = peek();
    if (ch === '+') {
      consume();
      return parseFactor();
    }
    if (ch === '-') {
      consume();
      return -parseFactor();
    }
    if (ch === '(') {
      consume();
      const val = parseExpression();
      if (consume() !== ')') throw new Error('Unmatched paren');
      return val;
    }
    return parseNumber();
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = consume();
      const right = parseFactor();
      if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  };

  const parseExpression = (): number => {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  try {
    const value = parseExpression();
    if (pos !== cleaned.length || !Number.isFinite(value)) return null;
    const rounded = Math.round((value + Number.EPSILON) * 10000) / 10000;
    return String(rounded);
  } catch {
    return null;
  }
}

export function formatFileSizeCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const MAX_BILLING_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_EXT_RE = /\.(pdf|png|jpe?g|webp|gif|bmp|doc|docx|xls|xlsx|csv|txt)$/i;

export function validateAttachmentFile(file: {
  name: string;
  type?: string;
  size: number;
}): { ok: true } | { ok: false; error: string } {
  const name = String(file?.name || '').trim();
  const mime = String(file?.type || '').toLowerCase();
  const size = Number(file?.size || 0);
  if (size > MAX_BILLING_ATTACHMENT_BYTES) {
    return { ok: false, error: `"${name || 'File'}" exceeds the 10 MB limit.` };
  }
  const isAllowedMime =
    mime.startsWith('image/') ||
    mime === 'application/pdf' ||
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    mime.includes('wordprocessingml') ||
    mime.includes('msword') ||
    mime.includes('spreadsheetml') ||
    mime.includes('ms-excel');
  if (!isAllowedMime && !ALLOWED_ATTACHMENT_EXT_RE.test(name)) {
    return {
      ok: false,
      error: `"${name || 'File'}" is not supported. Allowed: images, PDF, DOC/DOCX, XLS/XLSX, CSV, TXT.`,
    };
  }
  return { ok: true };
}

/**
 * Infers saved Round Off state when editing an existing voucher so opening a bill
 * never forces Round Off ON over a transaction saved without rounding.
 */
export function inferSavedAutoRoundOff(roundOffAmount?: number | null, totalAmount?: number | null): boolean {
  const ro = Number(roundOffAmount || 0);
  if (Math.abs(ro) > 0.001) return true;
  const total = Number(totalAmount || 0);
  if (Math.abs(total - Math.round(total)) > 0.001) return false;
  return false;
}

export interface FixedDropdownCoords {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
  openUpward: boolean;
}

/**
 * Computes fixed-position coordinates for portal dropdowns so they NEVER clip inside
 * overflow-x-auto tables on 1280px laptops and automatically flip upward above the
 * 60px sticky footer on bottom/trailing rows.
 */
export function computeFixedDropdownCoords(
  anchorRect: { top: number; bottom: number; left: number },
  viewport: { width: number; height: number },
  options: {
    desiredWidth: number;
    maxHeight: number;
    footerClearance?: number;
    margin?: number;
    gap?: number;
    allowFlipUp?: boolean;
  }
): FixedDropdownCoords {
  const margin = options.margin ?? 8;
  const gap = options.gap ?? 4;
  const footerClearance = options.footerClearance ?? 68;
  const allowFlipUp = options.allowFlipUp ?? true;
  const width = Math.min(options.desiredWidth, Math.max(220, viewport.width - margin * 2));
  const left = Math.max(margin, Math.min(anchorRect.left, viewport.width - width - margin));
  const spaceBelow = viewport.height - footerClearance - anchorRect.bottom;
  const spaceAbove = anchorRect.top - margin;
  const flipThreshold = Math.min(options.maxHeight, 260);
  const openUpward = allowFlipUp && spaceBelow < flipThreshold && spaceAbove > spaceBelow;

  if (openUpward) {
    return {
      left,
      width,
      bottom: Math.max(margin, viewport.height - anchorRect.top + gap),
      maxHeight: Math.min(options.maxHeight, Math.max(120, spaceAbove - gap)),
      openUpward: true,
    };
  }
  return {
    left,
    width,
    top: Math.max(margin, anchorRect.bottom + gap),
    maxHeight: Math.min(options.maxHeight, Math.max(allowFlipUp ? 120 : 200, spaceBelow - gap)),
    openUpward: false,
  };
}

/**
 * Guards against an Enter keypress used to select a dropdown option bleeding into
 * the newly focused text input immediately afterward (e.g. Supplier -> Bill No).
 */
export function shouldIgnoreEnterBleed(
  lastSelectTs: number,
  nowTs: number,
  windowMs = 80
): boolean {
  return lastSelectTs > 0 && nowTs >= lastSelectTs && nowTs - lastSelectTs <= windowMs;
}

/**
 * Removes a line item AND splices discountDrivers in lockstep, keeps exactly one
 * trailing blank ready row, and keeps activeDropdownIdx aligned with shifted rows.
 */
export function removeLineAndShiftDrivers<T extends { item_name?: string; item_id?: number | null }>(
  lines: T[],
  drivers: DiscountEditDriver[],
  removeIdx: number,
  activeDropdownIdx: number | null,
  createBlank: () => T
): {
  lineItems: T[];
  discountDrivers: DiscountEditDriver[];
  nextActiveDropdownIdx: number | null;
} {
  const updated = lines.filter((_, i) => i !== removeIdx);
  const nextDrivers = drivers.filter((_, i) => i !== removeIdx);
  const nextLines = ensureTrailingBlankRow(updated, createBlank);
  while (nextDrivers.length < nextLines.length) nextDrivers.push('percent');
  if (nextDrivers.length > nextLines.length) nextDrivers.length = nextLines.length;

  let nextActiveDropdownIdx: number | null = activeDropdownIdx;
  if (activeDropdownIdx !== null) {
    if (activeDropdownIdx === removeIdx) {
      nextActiveDropdownIdx = null;
    } else if (removeIdx < activeDropdownIdx) {
      nextActiveDropdownIdx = Math.max(0, Math.min(activeDropdownIdx - 1, nextLines.length - 1));
    } else if (activeDropdownIdx >= nextLines.length) {
      nextActiveDropdownIdx = Math.max(0, nextLines.length - 1);
    }
  }

  return {
    lineItems: nextLines,
    discountDrivers: nextDrivers,
    nextActiveDropdownIdx,
  };
}

/**
 * Restores an Undo row-delete / Clear All snapshot ONLY if the active tab matches
 * the tab where the deletion occurred (preventing cross-tab draft corruption).
 */
export function restoreUndoForTab<T extends { item_name?: string; item_id?: number | null }>(
  undoTabId: string | undefined,
  activeTabId: string,
  lines: T[],
  drivers: DiscountEditDriver[],
  payload: { lines: T[]; drivers: DiscountEditDriver[]; index: number },
  createBlank: () => T
): {
  lineItems: T[];
  discountDrivers: DiscountEditDriver[];
} | null {
  if (undoTabId && undoTabId !== activeTabId) {
    return null;
  }
  const updated = [...lines];
  const nextDrivers = [...drivers];
  const insertAt = Math.min(Math.max(0, payload.index), Math.max(0, updated.length - 1));
  updated.splice(insertAt, 0, ...payload.lines);
  nextDrivers.splice(insertAt, 0, ...payload.drivers);
  const nextLines = ensureTrailingBlankRow(updated, createBlank);
  while (nextDrivers.length < nextLines.length) nextDrivers.push('percent');
  if (nextDrivers.length > nextLines.length) nextDrivers.length = nextLines.length;
  return {
    lineItems: nextLines,
    discountDrivers: nextDrivers,
  };
}

/**
 * Computes exact left-card pixel width so Row 1 (Invoice/Bill Details) and Row 3
 * (Invoice/Bill Summary) start pixel-aligned with the Price/Unit right edge / DISCOUNT start.
 */
export function computeSplitLeftCardWidthPx(
  containerLeft: number,
  containerWidth: number,
  priceColRight: number,
  gapPx = 12
): number | null {
  if (
    !Number.isFinite(containerLeft) ||
    !Number.isFinite(containerWidth) ||
    !Number.isFinite(priceColRight) ||
    containerWidth < 1024
  ) {
    return null;
  }
  const axisOffset = Math.round(priceColRight - containerLeft);
  const rawLeftWidth = axisOffset - gapPx;
  const minLeft = Math.round(containerWidth * 0.52);
  const maxLeft = Math.round(containerWidth * 0.66);
  return Math.max(minLeft, Math.min(maxLeft, rawLeftWidth));
}

export interface MrpDiffInfo {
  diffPercent: number | null;
  diffAmount: number;
  priceExceedsMrp: boolean;
}

/**
 * Computes discount / markup relative to MRP safely (zero div-by-zero / NaN / Infinity).
 * - mrp <= 0 => { diffPercent: null, diffAmount: 0, priceExceedsMrp: false }
 * - (15, 13.5) => { diffPercent: 10, diffAmount: 1.5, priceExceedsMrp: false }
 * - (15, 18)   => { diffPercent: -20, diffAmount: -3, priceExceedsMrp: true }
 */
export function computeMrpDiffPercent(mrpRaw: number, unitPriceRaw: number): MrpDiffInfo {
  const mrp = Number.isFinite(mrpRaw) ? Math.max(0, mrpRaw) : 0;
  if (mrp <= 0) {
    return { diffPercent: null, diffAmount: 0, priceExceedsMrp: false };
  }
  const unitPrice = Number.isFinite(unitPriceRaw) ? Math.max(0, unitPriceRaw) : 0;
  const diffAmount = round2(mrp - unitPrice);
  const diffPercent = round2((diffAmount / mrp) * 100);
  const priceExceedsMrp = unitPrice > mrp + 0.0001;
  return { diffPercent, diffAmount, priceExceedsMrp };
}

/**
 * Computes Unit Price from printed MRP and Discount % on MRP (clamped 0..100%, negative MRP -> 0).
 */
export function computePriceFromMrpDiscount(mrpRaw: number, discountPercentRaw: number): number {
  const mrp = Number.isFinite(mrpRaw) ? Math.max(0, mrpRaw) : 0;
  const discPct = clampFinite(discountPercentRaw, 0, 100);
  return round2(mrp * (1 - discPct / 100));
}

/**
 * Non-destructive decimal draft parser for inline numeric inputs (MRP, Qty, Free, Price, Disc).
 * Preserves mid-edit "15.", "15.50", "0.", and "" while rejecting negative or garbage characters.
 */
export function parseDecimalDraft(raw: string): {
  display: string;
  numeric: number | null;
  valid: boolean;
} {
  const s = String(raw ?? '').replace(/,/g, '');
  if (s === '') {
    return { display: '', numeric: 0, valid: true };
  }
  if (!/^\d*\.?\d*$/.test(s)) {
    return { display: s, numeric: null, valid: false };
  }
  if (s === '.') {
    return { display: '0.', numeric: 0, valid: true };
  }
  const num = Number(s);
  if (!Number.isFinite(num) || num < 0) {
    return { display: s, numeric: null, valid: false };
  }
  return { display: s, numeric: num, valid: true };
}

/**
 * Scales both MRP and Price/Unit cleanly when switching between base and secondary units
 * (e.g. PCS MRP ₹15 -> BOX of 12 => ₹180.00, zero floating-point noise).
 */
export function scalePriceAndMrpForUnit(
  mrpRaw: number,
  unitPriceRaw: number,
  prevFactorRaw: number,
  nextFactorRaw: number
): { mrp: number; pricePerUnit: number } {
  const mrp = Number.isFinite(mrpRaw) ? Math.max(0, mrpRaw) : 0;
  const price = Number.isFinite(unitPriceRaw) ? Math.max(0, unitPriceRaw) : 0;
  const prevFactor = Number.isFinite(prevFactorRaw) && prevFactorRaw > 0 ? prevFactorRaw : 1;
  const nextFactor = Number.isFinite(nextFactorRaw) && nextFactorRaw > 0 ? nextFactorRaw : 1;
  const ratio = nextFactor / prevFactor;
  return {
    mrp: round2(mrp * ratio),
    pricePerUnit: round2(price * ratio),
  };
}

