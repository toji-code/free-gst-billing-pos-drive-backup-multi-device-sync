/**
 * Deterministic GST & Invoice Calculation Engine
 * Shared across frontend live previews and backend transactional persistence.
 * Implements 100% calculation parity with Indian GST laws and BGS Billing specifications.
 */

import {
  isUtgstState,
  resolveIndianStateCode as resolveCanonicalIndianStateCode,
} from './gst-states';

export const TAX_EXCLUSIVE = 1;
export const TAX_INCLUSIVE = 2;

export const PAYMENT_STATUS_UNPAID = 1;
export const PAYMENT_STATUS_PARTIAL = 2;
export const PAYMENT_STATUS_PAID = 3;
export const PAYMENT_STATUS_CANCELLED = 4;

export interface LineItemInput {
  quantity: number;
  pricePerUnit: number;
  discountPercent?: number; // 0 to 100
  discountAmount?: number;  // Fixed discount in ₹
  taxRatePercent: number;   // e.g., 0, 0.25, 3, 5, 12, 18, 28, 40
  taxType: 1 | 2;           // 1 = Exclusive, 2 = Inclusive
  cessPercent?: number;     // e.g., 12%
  cessPerUnit?: number;     // e.g., ₹1.5 per unit
  isInterState?: boolean;   // true if Place of Supply !== Business State
  isUtgst?: boolean;        // true for intra-UT supplies in UTs without legislature (04,26,31,35,38)
}

export interface LineItemResult {
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  cgst: number;
  sgst: number;
  utgst?: number;
  igst: number;
  isUtgst?: boolean;
  cessAmount: number;
  lineTotal: number;
  effectiveTaxRate: number;
}

export interface AdditionalChargeInput {
  name: string;
  baseAmount: number;
  taxRatePercent?: number;
  sacCode?: string;
}

export interface AdditionalChargeResult {
  name: string;
  baseAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  totalAmount: number;
  sacCode?: string;
}

export interface InvoiceCalculationInput {
  lineItems: LineItemInput[];
  additionalCharges?: AdditionalChargeInput[];
  billDiscountPercent?: number;
  billDiscountAmount?: number;
  autoRoundOff?: boolean;
  amountReceived?: number;
  isInterState?: boolean;
  isUtgst?: boolean;
}

export interface InvoiceCalculationResult {
  lines: LineItemResult[];
  subtotalTaxable: number;
  totalTax: number;
  totalCgst: number;
  totalSgst: number;
  totalUtgst?: number;
  totalIgst: number;
  isUtgst?: boolean;
  totalCess: number;
  additionalCharges: AdditionalChargeResult[];
  additionalChargesTotal: number;
  additionalChargesTax: number;
  billDiscountAmount: number;
  rawTotal: number;
  roundOffAmount: number;
  finalTotal: number;
  amountReceived: number;
  balanceDue: number;
  paymentStatus: 1 | 2 | 3;
}

/** Round to 2 decimal places deterministically (nearest paisa) */
export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Extracts a canonical 2-digit Indian GST state code (e.g. "29-Karnataka" or "Karnataka" -> "29"),
 * falling back to GSTIN prefix when present. Returns "" if no code can be inferred.
 */
export function resolveIndianStateCode(stateStr?: string | null, gstin?: string | null): string {
  return resolveCanonicalIndianStateCode(stateStr, gstin);
}

/**
 * Returns true if an intra-UT supply falls under UTGST (5 UTs without legislature: 04, 26, 31, 35, 38).
 */
export function isUtgstSupply(
  companyState?: string | null,
  placeOfSupply?: string | null,
  partyGstin?: string | null
): boolean {
  if (isInterStateGstSupply(companyState, placeOfSupply, partyGstin)) return false;
  return isUtgstState(placeOfSupply, partyGstin) || isUtgstState(companyState);
}

/**
 * Determines whether a supply is Inter-State (IGST) vs Intra-State (CGST + SGST),
 * normalizing "29-Karnataka" vs "Karnataka" so state format mismatches never misclassify GST.
 */
export function isInterStateGstSupply(
  companyState?: string | null,
  placeOfSupply?: string | null,
  partyGstin?: string | null
): boolean {
  const compRaw = String(companyState || '').trim();
  const posRaw = String(placeOfSupply || '').trim();
  if (!posRaw && !partyGstin) return false;

  const compCode = resolveIndianStateCode(compRaw);
  const posCode = resolveIndianStateCode(posRaw, partyGstin);
  if (compCode && posCode) {
    return compCode !== posCode;
  }

  const norm = (v: string) => v.replace(/^\d{1,2}\s*[-–—]\s*/, '').trim().toLowerCase();
  const normComp = norm(compRaw);
  const normPos = norm(posRaw);
  if (!normComp || !normPos) return false;
  return normComp !== normPos;
}

/**
 * Calculates a single line item based on Exclusive or Inclusive tax model.
 */
export function calculateLineItem(item: LineItemInput): LineItemResult {
  const qty = Math.max(0, item.quantity || 0);
  const price = Math.max(0, item.pricePerUnit || 0);
  const taxRate = Math.max(0, item.taxRatePercent || 0);
  const cessPct = Math.max(0, item.cessPercent || 0);
  const cessFlat = Math.max(0, item.cessPerUnit || 0);
  const isInter = Boolean(item.isInterState);

  let gross = round2(qty * price);
  let discount = 0;

  if (item.discountPercent && item.discountPercent > 0) {
    discount = round2(gross * (item.discountPercent / 100));
  } else if (item.discountAmount && item.discountAmount > 0) {
    discount = round2(Math.min(gross, item.discountAmount));
  }

  let taxable = 0;
  let tax = 0;
  let netLine = 0;

  if (item.taxType === TAX_INCLUSIVE) {
    // Inclusive Tax: Price per unit includes GST
    const netInclusive = round2(Math.max(0, gross - discount));
    if (taxRate > 0) {
      taxable = round2(netInclusive / (1 + taxRate / 100));
      tax = round2(netInclusive - taxable);
    } else {
      taxable = netInclusive;
      tax = 0;
    }
    netLine = netInclusive;
  } else {
    // Exclusive Tax: Price per unit excludes GST
    taxable = round2(Math.max(0, gross - discount));
    tax = round2(taxable * (taxRate / 100));
    netLine = round2(taxable + tax);
  }

  // CGST, SGST/UTGST, IGST split
  const applyUtgst = !isInter && Boolean(item.isUtgst);
  let cgst = 0;
  let sgst = 0;
  let utgst = 0;
  let igst = 0;

  if (isInter) {
    igst = tax;
  } else {
    cgst = round2(tax / 2);
    sgst = round2(tax - cgst); // Ensure sum(cgst, sgst) === tax exactly
    if (applyUtgst) {
      utgst = sgst;
    }
  }

  // CESS calculation
  const cessPctAmount = round2(taxable * (cessPct / 100));
  const cessFlatAmount = round2(qty * cessFlat);
  const totalCess = round2(cessPctAmount + cessFlatAmount);

  // Line Total: Net + Cess
  const lineTotal = round2(netLine + totalCess);

  return {
    grossAmount: gross,
    discountAmount: discount,
    taxableAmount: taxable,
    taxAmount: tax,
    cgst,
    sgst,
    ...(applyUtgst ? { utgst, isUtgst: true } : {}),
    igst,
    cessAmount: totalCess,
    lineTotal,
    effectiveTaxRate: taxRate,
  };
}

/**
 * Calculates complete bill totals including line items, additional charges,
 * bill discounts, round-off, and balance due.
 */
export function calculateInvoice(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const isInter = Boolean(input.isInterState);
  const isUtgst = !isInter && Boolean(input.isUtgst);

  // 1. Calculate each line item
  const lines = (input.lineItems || []).map((line) =>
    calculateLineItem({
      ...line,
      isInterState: isInter,
      isUtgst: line.isUtgst ?? isUtgst,
    })
  );

  let subtotalTaxable = 0;
  let totalTax = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalUtgst = 0;
  let totalIgst = 0;
  let totalCess = 0;

  for (const l of lines) {
    subtotalTaxable = round2(subtotalTaxable + l.taxableAmount);
    totalTax = round2(totalTax + l.taxAmount);
    totalCgst = round2(totalCgst + l.cgst);
    totalSgst = round2(totalSgst + l.sgst);
    if (l.utgst) totalUtgst = round2(totalUtgst + l.utgst);
    totalIgst = round2(totalIgst + l.igst);
    totalCess = round2(totalCess + l.cessAmount);
  }

  // Enforce strict CGST === SGST (or UTGST) header symmetry on intra-state bills
  if (!isInter && totalTax > 0) {
    const intraTax = round2(totalCgst + (isUtgst ? totalUtgst : totalSgst));
    const symHalf = round2(intraTax / 2);
    totalCgst = symHalf;
    totalSgst = symHalf;
    if (isUtgst) totalUtgst = symHalf;
  }

  // 2. Additional Charges (Freight, Packaging, Delivery)
  const additionalCharges: AdditionalChargeResult[] = (input.additionalCharges || []).map((ac) => {
    const base = round2(Math.max(0, ac.baseAmount || 0));
    const rate = Math.max(0, ac.taxRatePercent || 0);
    const taxAmt = round2(base * (rate / 100));
    const total = round2(base + taxAmt);
    return {
      name: ac.name,
      baseAmount: base,
      taxRatePercent: rate,
      taxAmount: taxAmt,
      totalAmount: total,
      sacCode: ac.sacCode,
    };
  });

  let additionalChargesTotal = 0;
  let additionalChargesTax = 0;
  for (const ac of additionalCharges) {
    additionalChargesTotal = round2(additionalChargesTotal + ac.totalAmount);
    additionalChargesTax = round2(additionalChargesTax + ac.taxAmount);
  }

  // 3. Bill-level Discount
  let billDiscount = 0;
  if (input.billDiscountPercent && input.billDiscountPercent > 0) {
    billDiscount = round2(subtotalTaxable * (input.billDiscountPercent / 100));
  } else if (input.billDiscountAmount && input.billDiscountAmount > 0) {
    billDiscount = round2(Math.min(subtotalTaxable, input.billDiscountAmount));
  }

  // 4. Raw Total before Round-Off
  const rawTotal = round2(
    Math.max(0, subtotalTaxable + totalTax + totalCess + additionalChargesTotal - billDiscount)
  );

  // 5. Auto Round-Off
  let finalTotal = rawTotal;
  let roundOff = 0;

  if (input.autoRoundOff !== false) {
    finalTotal = Math.round(rawTotal);
    roundOff = round2(finalTotal - rawTotal);
  }

  // 6. Payment status & balance due
  const received = round2(Math.max(0, input.amountReceived || 0));
  const balanceDue = round2(Math.max(0, finalTotal - received));

  let paymentStatus: 1 | 2 | 3 = PAYMENT_STATUS_UNPAID;
  if (received >= finalTotal && finalTotal > 0) {
    paymentStatus = PAYMENT_STATUS_PAID;
  } else if (received > 0 && received < finalTotal) {
    paymentStatus = PAYMENT_STATUS_PARTIAL;
  }

  return {
    lines,
    subtotalTaxable,
    totalTax,
    totalCgst,
    totalSgst,
    ...(isUtgst ? { totalUtgst, isUtgst: true } : {}),
    totalIgst,
    totalCess,
    additionalCharges,
    additionalChargesTotal,
    additionalChargesTax,
    billDiscountAmount: billDiscount,
    rawTotal,
    roundOffAmount: roundOff,
    finalTotal,
    amountReceived: received,
    balanceDue,
    paymentStatus,
  };
}

/**
 * Converts numbers to words using explicit currency unit/subunit names & numbering system.
 */
export function numberToCurrencyWords(
  amount: number,
  options?: {
    unitName?: string;
    subUnitName?: string;
    useInternational?: boolean;
  }
): string {
  const unitName = options?.unitName || 'Rupees';
  const subUnitName = options?.subUnitName || 'Paise';
  const useInternational = Boolean(options?.useInternational);

  if (!amount || isNaN(amount)) return `Zero ${unitName} Only`;

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];

  const tens = [
    '', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'
  ];

  function convertChunk(num: number): string {
    let str = '';
    if (num > 99) {
      str += ones[Math.floor(num / 100)] + ' Hundred ';
      num %= 100;
    }
    if (num > 19) {
      str += tens[Math.floor(num / 10)] + ' ';
      num %= 10;
    }
    if (num > 0) {
      str += ones[num] + ' ';
    }
    return str.trim();
  }

  const rounded = round2(amount);
  const major = Math.floor(rounded);
  const minor = Math.round((rounded - major) * 100);

  if (major === 0 && minor === 0) return `Zero ${unitName} Only`;

  let result = '';

  if (useInternational) {
    const billions = Math.floor(major / 1_000_000_000);
    const millions = Math.floor((major % 1_000_000_000) / 1_000_000);
    const thousands = Math.floor((major % 1_000_000) / 1_000);
    const remainder = major % 1_000;
    if (billions > 0) result += convertChunk(billions) + ' Billion ';
    if (millions > 0) result += convertChunk(millions) + ' Million ';
    if (thousands > 0) result += convertChunk(thousands) + ' Thousand ';
    if (remainder > 0) result += convertChunk(remainder) + ' ';
  } else {
    const crore = Math.floor(major / 10000000);
    const lakh = Math.floor((major % 10000000) / 100000);
    const thousand = Math.floor((major % 100000) / 1000);
    const remainder = major % 1000;

    if (crore > 0) result += convertChunk(crore) + ' Crore ';
    if (lakh > 0) result += convertChunk(lakh) + ' Lakh ';
    if (thousand > 0) result += convertChunk(thousand) + ' Thousand ';
    if (remainder > 0) result += convertChunk(remainder) + ' ';
  }

  result = result.trim() + ' ' + unitName;

  if (minor > 0) {
    result += ' and ' + convertChunk(minor) + ' ' + subUnitName;
  }

  return result + ' Only';
}

/**
 * Converts numbers to words using the active base currency unit/subunit names.
 */
export function numberToWordsINR(amount: number): string {
  let unitName = 'Rupees';
  let subUnitName = 'Paise';
  let useInternational = false;
  try {
    if (typeof localStorage !== 'undefined') {
      const sym = localStorage.getItem('setting_app_currency_symbol') || '₹';
      const code = (localStorage.getItem('setting_currency_base_code') || '').toUpperCase();
      useInternational = localStorage.getItem('setting_app_number_system') === 'international';
      if (sym === '$' || code === 'USD' || code === 'SGD') {
        unitName = 'Dollars';
        subUnitName = 'Cents';
      } else if (sym === '€' || code === 'EUR') {
        unitName = 'Euros';
        subUnitName = 'Cents';
      } else if (sym === '£' || code === 'GBP') {
        unitName = 'Pounds';
        subUnitName = 'Pence';
      } else if (sym === 'د.إ' || code === 'AED') {
        unitName = 'Dirhams';
        subUnitName = 'Fils';
      }
    }
  } catch {
    // ignore storage errors
  }

  return numberToCurrencyWords(amount, { unitName, subUnitName, useInternational });
}
