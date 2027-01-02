import {
  PrintConfig,
  PrintModuleKey,
  InvoiceCopyType,
  resolvePrintRouteForModule,
} from '../types/print';
import { usePrintStore } from '../store/print.store';
import { useCompanyStore } from '../store/company.store';
import { useAppSettingsStore } from '../store/settings.store';
import { buildPrintableHtmlDocument } from '../utils/print-calculations';
import { generateQrDataUrl } from '../utils/upi-qr';
import {
  buildNormalizedPrintDocument,
  calculateYouSaved,
  formatShopAddress,
  getDocumentSemantics,
  getThermalTypography,
  normalizeTemplateId,
  numberToIndianWords,
  renderMultiCopyRegularHtml,
  renderTemplateHtml,
  resolvePrintDocumentType,
  resolveTemplateAccent,
} from './print-templates';

/**
 * Shared fallback UPI lookup order (after printConfig.upiId and companyMeta.upiId):
 * 1. Primary active row in business_upi_ids (handles { success, upiIds } OR bare array)
 * 2. Default / first valid UPI row from listBankAccounts (handles { success, accounts } OR bare array, snake_case or camelCase)
 */
export async function resolveFallbackUpiIdFromApis(apiAny: any): Promise<string> {
  if (typeof apiAny?.listBusinessUpiIds === 'function') {
    try {
      const res = await apiAny.listBusinessUpiIds();
      const rows: any[] = Array.isArray(res) ? res : Array.isArray(res?.upiIds) ? res.upiIds : [];
      const activeRows = rows.filter((r) => {
        const active = r?.is_active ?? r?.isActive;
        return active === undefined || active === 1 || active === true;
      });
      const getVpa = (r: any) => String(r?.upi_id || r?.upiId || '').trim();
      const primary = activeRows.find((r) => Boolean(r?.is_primary ?? r?.isPrimary) && getVpa(r).includes('@'));
      const anyActive = primary || activeRows.find((r) => getVpa(r).includes('@'));
      if (anyActive) return getVpa(anyActive);
    } catch {
      // non-fatal
    }
  }

  if (typeof apiAny?.listBankAccounts === 'function') {
    try {
      const res = await apiAny.listBankAccounts();
      const banks: any[] = Array.isArray(res) ? res : Array.isArray(res?.accounts) ? res.accounts : [];
      const getVpa = (b: any) => String(b?.upi_id || b?.upiId || '').trim();
      const def = banks.find((b) => Boolean(b?.is_default ?? b?.isDefault) && getVpa(b).includes('@'));
      const anyUpi = def || banks.find((b) => getVpa(b).includes('@'));
      if (anyUpi) return getVpa(anyUpi);
    } catch {
      // non-fatal
    }
  }

  return '';
}

export interface ResolvedUpiQrPayload {
  shouldRender: boolean;
  reason?: 'disabled' | 'paid' | 'missing_default_qr';
  mode?: 'upi_dynamic' | 'static_image';
  upiUri?: string;
  upiId?: string;
  imageDataUrl?: string;
  amount?: number;
}

/**
 * Resolves the real dynamic payment mode label from transaction/split-payment data.
 * Never returns hardcoded "UPI / Cash".
 */
export function resolvePaymentModeLabel(txn: any): string {
  if (!txn || typeof txn !== 'object') return 'Paid';

  // Split payments array (>= 2 non-zero entries)
  const rawSplits = Array.isArray(txn.payments)
    ? txn.payments
    : Array.isArray(txn.split_payments)
      ? txn.split_payments
      : [];
  const activeSplits = rawSplits.filter((p: any) => Number(p?.amount || 0) > 0.01);
  if (activeSplits.length >= 2) {
    return activeSplits
      .map((p: any) => {
        const name = String(p.mode || p.payment_type_name || p.name || 'Pay').trim();
        const amt = Number(p.amount || 0);
        return `${name} ${amt % 1 === 0 ? amt.toFixed(0) : amt.toFixed(2)}`;
      })
      .join(' + ');
  }

  const grandTotal = Number(txn.txn_total_amount ?? txn.grandTotal ?? txn.totalAmount ?? 0) || 0;
  const rawPaid = Number(txn.txn_cash_amount ?? txn.paidAmount ?? txn.receivedAmount ?? 0) || 0;
  const balanceDue =
    txn.txn_balance_amount != null || txn.balanceDue != null || txn.balanceAmount != null
      ? Number(txn.txn_balance_amount ?? txn.balanceDue ?? txn.balanceAmount ?? 0) || 0
      : Math.max(0, grandTotal - rawPaid);
  const paidAmount = Math.max(rawPaid, Math.max(0, grandTotal - balanceDue));

  const rawMode = String(
    txn.payment_type_name ||
      txn.paymentMode ||
      txn.payment_mode ||
      txn.paymentMethod ||
      (activeSplits[0]?.mode || activeSplits[0]?.payment_type_name || '')
  ).trim();

  if (paidAmount <= 0.01 && balanceDue > 0.01) {
    return 'Unpaid / Credit';
  }
  if (paidAmount > 0.01 && balanceDue > 0.01) {
    return rawMode ? `${rawMode} (Part Paid)` : 'Part Paid';
  }
  if (rawMode && rawMode.toLowerCase() !== 'upi / cash') {
    return rawMode;
  }
  return 'Paid';
}

/**
 * Smart Unpaid-Only Default UPI QR resolver.
 * Gate 1: Toggle OFF -> no QR.
 * Gate 2: Fully paid (due <= 0.01) -> no QR.
 * Gate 3: Company/Print UPI ID -> Default Bank UPI ID -> Static QR image -> otherwise print nothing.
 */
export function resolveDefaultUpiQrPayload(params: {
  showUpiQr: boolean;
  totalAmount?: number;
  receivedAmount?: number;
  balanceAmount?: number;
  invoiceNumber?: string;
  companyName?: string;
  printUpiId?: string;
  companyUpiId?: string;
  bankAccounts?: Array<{ upi_id?: string; is_default?: number | boolean; qr_code_data_url?: string }>;
  staticQrDataUrl?: string;
}): ResolvedUpiQrPayload {
  if (!params.showUpiQr) {
    return { shouldRender: false, reason: 'disabled' };
  }

  const total = Number(params.totalAmount ?? 0) || 0;
  const received = Number(params.receivedAmount ?? 0) || 0;
  const dueAmount = Math.max(
    0,
    params.balanceAmount !== undefined && params.balanceAmount !== null
      ? Number(params.balanceAmount) || 0
      : total - received
  );

  if (dueAmount <= 0.01) {
    return { shouldRender: false, reason: 'paid' };
  }

  const isValidUpi = (val?: string) => Boolean(val && val.trim().includes('@'));
  const payee = String(params.companyName || 'Store').trim();
  const invNote = String(params.invoiceNumber || '').trim();

  const buildUri = (upiId: string) => {
    const clean = upiId.trim();
    const tn = invNote ? `&tn=${encodeURIComponent(invNote)}` : '';
    return `upi://pay?pa=${encodeURIComponent(clean)}&pn=${encodeURIComponent(payee)}&am=${dueAmount.toFixed(2)}&cu=INR${tn}`;
  };

  if (isValidUpi(params.printUpiId)) {
    const upiId = params.printUpiId!.trim();
    return { shouldRender: true, mode: 'upi_dynamic', upiUri: buildUri(upiId), upiId, amount: dueAmount };
  }
  if (isValidUpi(params.companyUpiId)) {
    const upiId = params.companyUpiId!.trim();
    return { shouldRender: true, mode: 'upi_dynamic', upiUri: buildUri(upiId), upiId, amount: dueAmount };
  }

  const banks = Array.isArray(params.bankAccounts) ? params.bankAccounts : [];
  const defaultBank = banks.find((b) => Boolean(b.is_default) && isValidUpi(b.upi_id));
  const anyUpiBank = defaultBank || banks.find((b) => isValidUpi(b.upi_id));
  if (anyUpiBank?.upi_id) {
    const upiId = anyUpiBank.upi_id.trim();
    return { shouldRender: true, mode: 'upi_dynamic', upiUri: buildUri(upiId), upiId, amount: dueAmount };
  }

  const staticImg = String(
    params.staticQrDataUrl || banks.find((b) => Boolean(b.qr_code_data_url))?.qr_code_data_url || ''
  ).trim();
  if (staticImg) {
    return { shouldRender: true, mode: 'static_image', imageDataUrl: staticImg, amount: dueAmount };
  }

  return { shouldRender: false, reason: 'missing_default_qr' };
}

export interface ActiveCompanyPrintMeta {
  name: string;
  address?: string;
  pincode?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  state?: string;
  logoDataUrl?: string;
  upiId?: string;
  gstRegistrationType?: string;
  isComposition?: boolean;
  tax_gst_registration_type?: string;
  tax_composition_scheme?: string;
  cin?: string;
  tagline?: string;
  website?: string;
}

/**
 * Hydrates active company print metadata directly from live SQLite kb_firms via getCompanyProfile()
 * so newly imported or edited shop address, pincode, phone, email, and GSTIN always appear on bills.
 */
export async function hydrateCompanyPrintMetaFromProfile(
  baseMeta: ActiveCompanyPrintMeta,
  apiAny: any
): Promise<ActiveCompanyPrintMeta> {
  if (typeof apiAny?.getCompanyProfile !== 'function') return baseMeta;
  try {
    const res = await apiAny.getCompanyProfile();
    const p = res?.profile || res;
    if (!p || typeof p !== 'object') return baseMeta;
    const rawAddr = String(p.firm_address || baseMeta.address || '').trim();
    const rawPin = String(p.firm_pincode || baseMeta.pincode || '').trim();
    const rawState = String(p.firm_state || baseMeta.state || '').trim();
    return {
      ...baseMeta,
      name: String(p.firm_name || baseMeta.name || '').trim(),
      address: rawAddr || undefined,
      pincode: rawPin || undefined,
      phone: String(p.firm_phone || baseMeta.phone || '').trim() || undefined,
      email: String(p.firm_email || baseMeta.email || '').trim() || undefined,
      gstin: String(p.firm_gstin_number || baseMeta.gstin || '').trim() || undefined,
      state: rawState || undefined,
      logoDataUrl: String(p.extended?.logo_data_url || baseMeta.logoDataUrl || '').trim() || undefined,
    };
  } catch {
    return baseMeta;
  }
}

/**
 * Resolves the real active company profile for both Live Settings Preview and Direct Print.
 * Reads from the active company store and SQLite kb_settings map; never injects fake store placeholders.
 */
export function resolveActiveCompanyPrintMeta(
  activeCompany?: Record<string, any> | null,
  settings?: Record<string, string> | null
): ActiveCompanyPrintMeta {
  const s = settings || {};
  const name = String(
    activeCompany?.name || activeCompany?.firm_name || s.company_name || s.business_name || s.firm_name || ''
  ).trim();
  const address = String(
    activeCompany?.address || activeCompany?.firm_address || s.company_address || s.business_address || s.firm_address || ''
  ).trim();
  const pincode = String(
    activeCompany?.pincode || activeCompany?.firm_pincode || s.company_pincode || s.business_pincode || s.firm_pincode || ''
  ).trim();
  const phone = String(
    activeCompany?.phone || activeCompany?.firm_phone || s.company_phone || s.business_phone || s.firm_phone || ''
  ).trim();
  const email = String(
    activeCompany?.email || activeCompany?.firm_email || s.company_email || s.business_email || s.firm_email || ''
  ).trim();
  const gstin = String(
    activeCompany?.gstin || activeCompany?.firm_gstin_number || s.company_gstin || s.business_gstin || s.firm_gstin_number || ''
  ).trim();
  const state = String(
    activeCompany?.state || activeCompany?.firm_state || s.company_state || s.business_state || s.firm_state || ''
  ).trim();
  const logoDataUrl = String(
    s.company_logo_data_url || activeCompany?.logoDataUrl || ''
  ).trim();
  const upiId = String(
    s.business_upi_id || activeCompany?.upiId || ''
  ).trim();
  const gstRegistrationType = String(
    s.tax_gst_registration_type || activeCompany?.gstRegistrationType || ''
  ).trim();
  const isComposition =
    gstRegistrationType.toLowerCase() === 'composition' ||
    s.tax_composition_scheme === '1';

  return {
    name,
    address: address || undefined,
    pincode: pincode || undefined,
    phone: phone || undefined,
    email: email || undefined,
    gstin: gstin || undefined,
    state: state || undefined,
    logoDataUrl: logoDataUrl || undefined,
    upiId: upiId || undefined,
    gstRegistrationType: gstRegistrationType || undefined,
    isComposition,
    tax_gst_registration_type: gstRegistrationType || undefined,
    tax_composition_scheme: s.tax_composition_scheme || undefined,
    cin: String(s.company_cin || activeCompany?.cin || '').trim() || undefined,
    tagline: String(s.company_tagline || activeCompany?.tagline || '').trim() || undefined,
    website: String(s.company_website || activeCompany?.website || '').trim() || undefined,
  };
}

export type DispatchPrintKind = 'sale' | 'purchase' | 'voucher' | 'report' | 'html' | 'eway_bill';

export interface DispatchPrintRequest {
  module: PrintModuleKey;
  kind: DispatchPrintKind;
  data: any;
  title?: string;
  forceMode?: 'thermal' | 'normal';
  silentOverride?: boolean;
  selectedCopies?: InvoiceCopyType[];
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
  companyEmail?: string;
  companyGstin?: string;
  companyState?: string;
  companyLogoDataUrl?: string;
  title?: string;
  refNumber: string;
  date: string;
  partyName?: string;
  paymentMode?: string;
  originalInvoiceNo?: string;
  originalInvoiceDate?: string;
  isInterState?: boolean;
  isUtgst?: boolean;
  isComposition?: boolean;
  reverseCharge?: boolean;
  lines: Array<{
    name: string;
    qty: number;
    unit?: string;
    mrp?: number;
    rate: number;
    discount?: number;
    taxPercent?: number;
    amount: number;
    hsn?: string;
  }>;
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  cessAmount?: number;
  grandTotal: number;
  paidAmount?: number;
  cashTendered?: number;
  balanceDue?: number;
  previousBalance?: number;
  currentBalance?: number;
  youSaved?: number;
  amountInWords?: string;
  termsAndConditionsText?: string;
  greetingText?: string;
  footerNote?: string;
  upiQrData?: string;
  upiId?: string;
  upiQrDataUrl?: string;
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

/** Exact printable width in mm so 80mm rolls print centered inside 68mm with zero edge clipping. */
export function resolveThermalPrintableWidthMm(
  paperSize?: string,
  customWidthMm?: number
): number {
  if (paperSize === '2inch') return 48;
  if (paperSize === '4inch') return 88;
  if (paperSize === 'custom' && customWidthMm && customWidthMm > 30) {
    return Math.min(120, Math.max(32, Math.round(customWidthMm)));
  }
  return 68;
}

/** Computes total customer savings using canonical Vyapar-parity tax-inclusive formula (never tax-exclusive rate or double-counted discount). */
export function computeInvoiceSavings(
  lines: Array<{
    qty: number;
    mrp?: number;
    rate: number;
    taxable?: number;
    discount?: number;
    taxAmt?: number;
    cessAmt?: number;
    amount?: number;
  }>,
  billDiscount = 0,
  explicitSaved?: number,
  isPurchaseDoc = false
): number {
  if (isPurchaseDoc) return 0;
  if (typeof explicitSaved === 'number' && explicitSaved > 0) {
    return Number(explicitSaved.toFixed(2));
  }
  return calculateYouSaved(lines, billDiscount, false);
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
  company?: Partial<ActiveCompanyPrintMeta> | null
): ThermalDocumentPayload {
  const txn = data?.transaction || data?.voucher?.payment || data?.voucher?.expense || data || {};
  const rawLines = Array.isArray(txn.line_items)
    ? txn.line_items
    : Array.isArray(data?.lines)
      ? data.lines
      : [];

  const grandTotal = Number(txn.txn_total_amount ?? txn.txn_cash_amount ?? txn.grandTotal ?? 0) || 0;
  const rawPaid = Number(txn.txn_cash_amount ?? txn.paidAmount ?? 0) || 0;
  const balanceDue =
    Number(txn.txn_balance_amount ?? txn.balanceDue ?? Math.max(0, grandTotal - rawPaid)) || 0;
  const paidAmount = Math.max(rawPaid, Math.max(0, grandTotal - balanceDue));
  const billDiscount = Number(txn.txn_discount_amount ?? txn.discountAmount ?? 0) || 0;
  const companyName = String(company?.name || txn.firm_name || 'Your Business').trim();
  const docType = resolvePrintDocumentType({
    kind: data?.kind,
    txnType: Number(txn.txn_type) || 0,
    isPos: Boolean(data?.isPos || txn.txn_sub_type === 3),
  });
  const semantics = getDocumentSemantics(docType, {
    isComposition: Boolean(company?.isComposition || txn.is_composition),
    isReverseCharge: Boolean(txn.txn_reverse_charge || txn.reverseCharge),
    companyName,
  });
  const isPurchaseDoc =
    docType === 'purchase_bill' || docType === 'purchase_order' || docType === 'purchase_return';
  const qrPayload = resolveDefaultUpiQrPayload({
    showUpiQr: semantics.allowUpiQr && Boolean(config.showUpiQr && (config.thermalShowUpiQr ?? true)),
    totalAmount: grandTotal,
    receivedAmount: paidAmount,
    balanceAmount: balanceDue,
    invoiceNumber: String(txn.txn_ref_number_char || txn.refNumber || ''),
    companyName: config.upiPayeeName || companyName,
    printUpiId: config.upiId,
    companyUpiId: company?.upiId,
  });
  const paymentMode = resolvePaymentModeLabel({
    ...data,
    ...txn,
    grandTotal,
    paidAmount,
    balanceDue,
  });
  const rawFooter =
    config.showFooterNote !== false
      ? semantics.allowThankYouFooter
        ? String(config.thermalFooterText || '').trim()
        : semantics.defaultFooterNote
      : '';
  const greetingText =
    semantics.allowThankYouFooter && config.thermalShowGreeting !== false
      ? String(config.thermalGreetingText ?? '*** THANK YOU VISIT AGAIN ***').trim()
      : '';
  const normGreet = greetingText.replace(/\*/g, '').trim().toLowerCase();
  const footerHasDuplicateGreeting =
    Boolean(normGreet) && rawFooter.replace(/\*/g, '').toLowerCase().includes(normGreet);
  const cleanFooter = footerHasDuplicateGreeting ? '' : rawFooter;

  const mappedLines = rawLines.map((li: any) => {
    const qty = Number(li.lineitem_qty ?? li.qty ?? 1) || 1;
    const preGstRate = Number(li.lineitem_price_per_unit ?? li.rate ?? 0) || 0;
    const mrp = Number(li.lineitem_mrp ?? li.mrp ?? 0) || 0;
    const discount = Number(li.lineitem_discount_amount ?? li.discount ?? 0) || 0;
    const taxPercent = Number(li.lineitem_tax_percent ?? li.taxPercent ?? 0) || 0;
    const taxable = Number(li.lineitem_taxable_amount ?? li.taxable ?? 0) || 0;
    const taxAmt = Number(li.lineitem_tax_amount ?? li.taxAmt ?? 0) || 0;
    const cessAmt = Number(li.lineitem_cess_amount ?? li.cessAmt ?? 0) || 0;
    const rawAmount = Number(li.lineitem_total_amount ?? li.total_amount ?? li.amount ?? qty * preGstRate - discount) || 0;
    const amount =
      taxAmt > 0.001 && taxable > 0.01 && Math.abs(rawAmount - taxable) < 0.02
        ? Math.round((taxable + taxAmt + cessAmt) * 100) / 100
        : rawAmount;
    const inclusiveUnitPrice =
      qty > 0
        ? Math.round((amount / qty) * 100) / 100
        : Math.round(preGstRate * (1 + taxPercent / 100) * 100) / 100;
    const displayRate = config.showInclusiveUnitPrice === false ? preGstRate : inclusiveUnitPrice;
    return {
      name: String(li.item_name ?? li.lineitem_description ?? li.name ?? 'Item'),
      qty,
      unit: li.unit_short_name || li.unit || undefined,
      mrp: mrp > 0 ? mrp : undefined,
      rate: displayRate,
      taxable: taxable > 0 ? taxable : undefined,
      discount: discount > 0 ? discount : undefined,
      taxPercent: taxPercent > 0 ? taxPercent : undefined,
      taxAmt: taxAmt > 0 ? taxAmt : undefined,
      cessAmt: cessAmt > 0 ? cessAmt : undefined,
      amount,
      hsn: li.lineitem_hsn_sac_code || li.hsn || undefined,
    };
  });

  const explicitSaved = Number(txn.you_saved ?? data?.youSaved ?? 0) || undefined;
  const isComposition = Boolean(
    company?.isComposition ||
      company?.tax_composition_scheme === '1' ||
      txn.is_composition ||
      String(company?.gstRegistrationType || company?.tax_gst_registration_type || '').toLowerCase() === 'composition'
  );
  const posRaw = String(txn.txn_place_of_supply || txn.placeOfSupply || txn.customer_state || company?.state || '').trim();
  const normCmp = (s: string) => s.toLowerCase().replace(/^\d{1,2}\s*[-–—]\s*/, '').trim();
  const isInterState =
    !isComposition &&
    ((Number(txn.txn_igst_amount) || 0) > 0.01 ||
      Boolean(company?.state && posRaw && normCmp(company.state) !== normCmp(posRaw)));
  const posCode = (posRaw.match(/^(\d{2})/) || [])[1] || '';
  const isUtgst = !isComposition && !isInterState && ['04', '26', '31', '35', '38'].includes(posCode);
  const prevBal = Number(txn.previous_balance ?? txn.party_previous_balance ?? 0) || 0;

  const fullCompanyAddress = formatShopAddress(company?.address, company?.pincode, company?.state);

  const showTermsFlag =
    semantics.allowTermsAndConditions &&
    config.showTermsAndConditions !== false &&
    config.showTerms !== false;
  const resolvedTermsText = showTermsFlag
    ? String(txn.txn_terms || config.termsAndConditionsText || '').trim()
    : '';
  return {
    companyName,
    companyAddress: fullCompanyAddress || undefined,
    companyPhone: company?.phone || undefined,
    companyEmail: company?.email || undefined,
    companyGstin: company?.gstin || undefined,
    companyState: company?.state || undefined,
    companyLogoDataUrl: company?.logoDataUrl || undefined,
    title: String(data?.title || txn.title || semantics.title),
    refNumber: String(txn.txn_ref_number_char || txn.refNumber || 'DOC'),
    date: String(txn.txn_date || txn.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
    partyName: txn.party_name || txn.full_name || data?.partyName || undefined,
    paymentMode,
    originalInvoiceNo: String(txn.original_invoice_no || txn.txn_original_invoice_no || '').trim() || undefined,
    originalInvoiceDate: String(txn.original_invoice_date || txn.txn_original_invoice_date || '').slice(0, 10) || undefined,
    isInterState,
    isUtgst,
    isComposition,
    reverseCharge: Boolean(txn.txn_reverse_charge || txn.reverseCharge),
    lines: mappedLines,
    subtotal: Number(txn.txn_sub_total ?? txn.subtotal ?? grandTotal) || grandTotal,
    discountAmount: billDiscount,
    taxAmount: isComposition ? 0 : Number(txn.txn_tax_amount ?? txn.taxAmount ?? 0) || 0,
    cessAmount: isComposition ? 0 : Number(txn.txn_cess_amount ?? txn.cessAmount ?? 0) || 0,
    grandTotal,
    paidAmount,
    cashTendered: Number(txn.cash_tendered ?? txn.tenderedAmount ?? paidAmount) || undefined,
    balanceDue,
    previousBalance: prevBal || undefined,
    currentBalance: txn.current_balance != null ? Number(txn.current_balance) || 0 : prevBal ? prevBal + balanceDue : undefined,
    youSaved: computeInvoiceSavings(mappedLines, billDiscount, explicitSaved, isPurchaseDoc),
    amountInWords: grandTotal > 0 ? numberToIndianWords(grandTotal) : undefined,
    termsAndConditionsText: resolvedTermsText || undefined,
    greetingText: greetingText || undefined,
    footerNote: cleanFooter || undefined,
    upiQrData: qrPayload.shouldRender && qrPayload.mode === 'upi_dynamic' ? qrPayload.upiUri : undefined,
    upiId: qrPayload.shouldRender ? qrPayload.upiId : undefined,
    upiQrDataUrl: data?.upiQrDataUrl || (qrPayload.shouldRender && qrPayload.mode === 'static_image' ? qrPayload.imageDataUrl : undefined),
  };
}

/** Pure deterministic HTML builder for Thermal Driver, Regular A4/A5, PDF Export, and Settings Live Preview. */
export function buildDeterministicPrintHtml(
  kind: DispatchPrintKind,
  data: any,
  config: PrintConfig,
  company: Partial<ActiveCompanyPrintMeta> | null | undefined,
  isThermal: boolean,
  title: string,
  selectedCopies?: InvoiceCopyType[]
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
      .map(
        (c) =>
          `<th style="text-align:${c.align || 'left'};padding:6px 8px;border-bottom:1.5px solid #0f172a;">${escapeHtml(c.label)}</th>`
      )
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
  const thermalTpl = config.thermalTheme || 'thermal_gst_pro_boxed';
  const regularTpl = config.regularTheme || 'regular_rule7_statutory';
  const printableWidthMm = resolveThermalPrintableWidthMm(
    config.thermalPageSize,
    config.thermalCustomWidthMm
  );

  // Route dedicated Government E-Way Bill (Form GST EWB-01) slip directly
  if (kind === 'eway_bill') {
    const ewbDoc = buildNormalizedPrintDocument(
      { ...data, kind: 'eway_bill' },
      config,
      company,
      {
        mode: 'regular',
        paymentMode: '',
        ewayQrDataUrl: data?.ewayQrDataUrl,
        paperWidthMm: printableWidthMm,
        charWidth: 48,
      }
    );
    return renderTemplateHtml('regular', regularTpl, ewbDoc);
  }

  // Route canonical 11 Regular + 8 Thermal templates through the modular print-templates engine
  const isCanonicalNewRegular = !isThermal && String(regularTpl).startsWith('regular_');
  const isCanonicalNewThermal = isThermal && String(thermalTpl).startsWith('thermal_');
  if (isCanonicalNewRegular || isCanonicalNewThermal) {
    const mode = isThermal ? 'thermal' : 'regular';
    const normDoc = buildNormalizedPrintDocument(
      { ...data, kind },
      config,
      company,
      {
        mode,
        paymentMode: doc.paymentMode || '',
        copyType: selectedCopies?.[0] || 'ORIGINAL',
        upiQrDataUrl: doc.upiQrDataUrl,
        upiId: doc.upiId,
        paperWidthMm: printableWidthMm,
        charWidth: Number(config.thermalCustomChars) || (printableWidthMm <= 52 ? 32 : printableWidthMm >= 80 ? 64 : 48),
      }
    );
    const canonicalTpl = normalizeTemplateId(isThermal ? thermalTpl : regularTpl, mode);
    const accent = resolveTemplateAccent(canonicalTpl, config, mode);
    if (!isThermal && selectedCopies && selectedCopies.length > 0) {
      return renderMultiCopyRegularHtml(canonicalTpl, normDoc, selectedCopies, accent, { forceShowCopyLabel: true });
    }
    return renderTemplateHtml(mode, canonicalTpl, normDoc, accent);
  }
  const isBoldHeader = isThermal && thermalTpl === 'theme4';
  const isCompact =
    (isThermal && thermalTpl === 'theme3') || (!isThermal && regularTpl === 'compact-half');
  const isExecRegular = !isThermal && regularTpl === 'modern';
  const isMinimalRegular = !isThermal && regularTpl === 'minimal';
  const isGridRegular = !isThermal && (regularTpl === 'tally' || regularTpl === 'distributor-grid');
  const cellPad = isCompact ? '2px 2px' : isMinimalRegular ? '6px 6px' : '4px 5px';
  const tableBorderStyle = isGridRegular ? 'border:1px solid #334155;' : '';
  const fmt = (n: number) => (config.thermalShowDecimal === false && isThermal ? String(Math.round(n)) : n.toFixed(2));

  const weight = isThermal
    ? config.thermalDarkness === 'extra-dark' || isBoldHeader
      ? 800
      : config.thermalDarkness === 'normal'
        ? 600
        : 700
    : 500;

  const showMrp = isThermal ? Boolean(config.thermalShowMrp) : Boolean(config.colMrp);
  const showHsn = isThermal ? Boolean(config.thermalShowHsn) : Boolean(config.colHsn);
  const showDiscount = isThermal ? Boolean(config.thermalShowDiscount) : Boolean(config.colDiscount);
  const showYouSaved = isThermal ? Boolean(config.thermalShowYouSaved) : Boolean(config.showYouSaved);
  const showTaxBreakup = isThermal ? Boolean(config.thermalShowTax) : Boolean(config.showTaxBreakup);
  const totalQty = doc.lines.reduce((s, li) => s + li.qty, 0);

  // Full GST slab breakup grouping
  const gstSlabs = new Map<number, { taxable: number; tax: number }>();
  for (const li of doc.lines) {
    const pct = li.taxPercent || 0;
    if (pct <= 0) continue;
    const taxable = li.amount / (1 + pct / 100);
    const tax = li.amount - taxable;
    const cur = gstSlabs.get(pct) || { taxable: 0, tax: 0 };
    gstSlabs.set(pct, { taxable: cur.taxable + taxable, tax: cur.tax + tax });
  }
  const gstRowsHtml = Array.from(gstSlabs.entries())
    .sort((a, b) => a[0] - b[0])
    .map(
      ([pct, v]) => `
      <tr>
        <td style="padding:1px 3px;">${pct}%</td>
        <td style="text-align:right;padding:1px 3px;">${fmt(v.taxable)}</td>
        <td style="text-align:right;padding:1px 3px;">${fmt(v.tax / 2)}</td>
        <td style="text-align:right;padding:1px 3px;">${fmt(v.tax / 2)}</td>
      </tr>`
    )
    .join('');

  const rowsHtml = doc.lines
    .map((li, idx) => {
      const subParts: string[] = [];
      if (showHsn && li.hsn) subParts.push(`HSN:${escapeHtml(li.hsn)}`);
      if (showMrp && li.mrp) subParts.push(`MRP:${fmt(li.mrp)}`);
      if (showDiscount && li.discount) subParts.push(`Disc:-${fmt(li.discount)}`);
      return `
      <tr>
        <td style="text-align:left;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};word-wrap:break-word;${tableBorderStyle}">
          ${config.thermalShowItemSNo ? `${idx + 1}. ` : ''}${escapeHtml(li.name)}
          ${subParts.length ? `<div style="font-size:0.82em;font-weight:600;">${subParts.join(' • ')}</div>` : ''}
        </td>
        <td style="text-align:right;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};white-space:nowrap;${tableBorderStyle}">${li.qty}${config.thermalShowUnit && li.unit ? ` ${escapeHtml(li.unit)}` : ''}</td>
        <td style="text-align:right;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};white-space:nowrap;${tableBorderStyle}">${fmt(li.rate)}</td>
        <td style="text-align:right;padding:${cellPad};border-bottom:1px solid ${isThermal ? '#000' : '#e2e8f0'};white-space:nowrap;${tableBorderStyle}">${fmt(li.amount)}</td>
      </tr>`;
    })
    .join('');

  const thermalTypo = getThermalTypography(printableWidthMm);
  const wrapperStyle = isThermal
    ? `width:${printableWidthMm}mm;max-width:100%;margin:0 auto;padding:1.5mm 2mm 2mm;box-sizing:border-box;font-family:${thermalTypo.fontFamily};font-size:${thermalTypo.body};line-height:${thermalTypo.bodyLineHeight};color:#000;-webkit-font-smoothing:none;font-weight:${weight};`
    : `font-family:'Segoe UI',Inter,Arial,sans-serif;font-size:11px;line-height:1.35;color:#000;font-weight:${weight};padding:${isCompact ? '6px' : '10px'};`;

  const bodyHtml = `
    <div data-template="${escapeHtml(isThermal ? thermalTpl : regularTpl)}" data-width-mm="${isThermal ? printableWidthMm : ''}" style="${wrapperStyle}">
      <div style="text-align:${isMinimalRegular ? 'left' : 'center'};${isExecRegular ? 'background:#0f172a;color:#fff;padding:12px;border-radius:6px;' : isBoldHeader ? 'border-bottom:2px solid #000;padding-bottom:4px;' : isMinimalRegular ? 'border-left:3px solid #2563eb;padding-left:10px;' : ''}">
        ${config.showLogo !== false && !isThermal && doc.companyLogoDataUrl ? `<img src="${escapeHtml(doc.companyLogoDataUrl)}" alt="" style="max-height:42px;max-width:120px;margin:${isMinimalRegular ? '0 0 4px 0' : '0 auto 4px auto'};display:block;object-fit:contain;" />` : ''}
        ${config.showCompanyName !== false ? `<div style="font-size:${isThermal ? thermalTypo.shopName : '18px'};font-weight:700;text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>` : ''}
        ${config.showCompanyAddress !== false && doc.companyAddress ? `<div style="font-size:${isThermal ? thermalTypo.taxSummary : '10px'};">${escapeHtml(doc.companyAddress)}</div>` : ''}
        ${config.showCompanyPhone !== false && doc.companyPhone ? `<div style="font-size:${isThermal ? thermalTypo.taxSummary : '10px'};">Ph: ${escapeHtml(doc.companyPhone)}</div>` : ''}
        ${config.showCompanyEmail !== false && doc.companyEmail ? `<div style="font-size:${isThermal ? thermalTypo.taxSummary : '10px'};">Email: ${escapeHtml(doc.companyEmail)}</div>` : ''}
        ${config.showCompanyGstin !== false && doc.companyGstin ? `<div style="font-size:${isThermal ? thermalTypo.taxSummary : '10px'};font-weight:600;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
      </div>
      <hr style="border:0;border-top:${isBoldHeader ? '2px dashed' : '1.5px solid'} #000;margin:4px 0;" />
      <div style="display:flex;justify-content:space-between;font-size:${isCompact ? '9.5px' : '10.5px'};">
        <span><strong>Bill:</strong> ${escapeHtml(doc.refNumber)}</span>
        <span>${escapeHtml(doc.date)}</span>
      </div>
      ${doc.partyName ? `<div style="font-size:10px;margin-top:1px;"><strong>Party:</strong> ${escapeHtml(doc.partyName)}</div>` : ''}
      <table style="table-layout:fixed;width:100%;border-collapse:collapse;font-size:${isCompact ? '9.5px' : '10.5px'};margin-top:4px;word-wrap:break-word;${tableBorderStyle}">
        <thead>
          <tr style="border-bottom:1.5px solid #000;${isGridRegular ? 'background:#f1f5f9;' : ''}">
            <th style="width:44%;text-align:left;padding:${cellPad};${tableBorderStyle}">ITEM</th>
            <th style="width:16%;text-align:right;padding:${cellPad};${tableBorderStyle}">QTY</th>
            <th style="width:18%;text-align:right;padding:${cellPad};${tableBorderStyle}">RATE</th>
            <th style="width:22%;text-align:right;padding:${cellPad};${tableBorderStyle}">AMT</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      ${config.thermalShowTotalQty !== false ? `<div style="display:flex;justify-content:space-between;font-size:10px;margin-top:3px;"><span>Items: ${doc.lines.length}</span><span>Total Qty: ${totalQty}</span></div>` : ''}
      <div style="margin-top:4px;font-size:11px;border-top:1px dashed #000;padding-top:3px;">
        ${doc.discountAmount && doc.discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-Rs. ${fmt(doc.discountAmount)}</span></div>` : ''}
        ${doc.taxAmount && doc.taxAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>GST Tax</span><span>Rs. ${fmt(doc.taxAmount)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:800;margin-top:2px;${isBoldHeader ? 'border:1.5px solid #000;padding:2px 5px;' : ''}"><span>TOTAL</span><span>Rs. ${fmt(doc.grandTotal)}</span></div>
        ${doc.paidAmount && doc.paidAmount > 0 ? `<div style="display:flex;justify-content:space-between;font-size:10px;"><span>Received</span><span>Rs. ${fmt(doc.paidAmount)}</span></div>` : ''}
        ${doc.balanceDue && doc.balanceDue > 0 ? `<div style="display:flex;justify-content:space-between;font-size:10px;"><span>Balance Due</span><span>Rs. ${fmt(doc.balanceDue)}</span></div>` : ''}
        ${config.thermalShowPaymentMode !== false && doc.paymentMode ? `<div style="font-size:9.5px;margin-top:2px;">Mode: ${escapeHtml(doc.paymentMode)}</div>` : ''}
      </div>
      ${showYouSaved && doc.youSaved && doc.youSaved > 0.01 ? `<div data-testid="you-saved-banner" style="text-align:center;font-size:10.5px;font-weight:800;border:1.5px solid #000;padding:2px 4px;margin-top:4px;">*** YOU SAVED ₹${fmt(doc.youSaved)} ***</div>` : ''}
      ${showTaxBreakup && gstRowsHtml ? `<table data-testid="gst-breakup-table" style="width:100%;border-collapse:collapse;font-size:9px;margin-top:4px;border-top:1px dashed #000;border-bottom:1px dashed #000;"><thead><tr><th style="text-align:left;padding:1px 3px;">GST%</th><th style="text-align:right;padding:1px 3px;">Taxable</th><th style="text-align:right;padding:1px 3px;">CGST</th><th style="text-align:right;padding:1px 3px;">SGST</th></tr></thead><tbody>${gstRowsHtml}</tbody></table>` : ''}
      ${doc.upiQrDataUrl && doc.balanceDue && doc.balanceDue > 0.01 ? `<div data-testid="upi-qr-block" style="text-align:center;margin-top:6px;padding-top:4px;border-top:1px dashed #000;max-width:100%;overflow:hidden;"><div style="font-size:9.5px;font-weight:700;margin-bottom:3px;">Scan to Pay ₹${fmt(doc.balanceDue)} via UPI</div><div style="display:inline-block;background:#fff;padding:4px;border:1px solid ${isThermal ? '#000' : '#e5e7eb'};border-radius:4px;max-width:100%;"><img src="${escapeHtml(doc.upiQrDataUrl)}" alt="UPI QR" style="width:${isThermal ? (printableWidthMm <= 52 ? 'clamp(72px,52%,104px)' : 'clamp(88px,48%,132px)') : '108px'};max-width:100%;height:auto;aspect-ratio:1/1;image-rendering:pixelated;image-rendering:crisp-edges;margin:0 auto;display:block;" /></div>${doc.upiId ? `<div style="font-size:8.5px;font-family:monospace;margin-top:2px;overflow-wrap:anywhere;word-break:break-word;text-align:center;">${escapeHtml(doc.upiId)}</div>` : ''}</div>` : ''}
      ${doc.footerNote || doc.greetingText ? `<div style="text-align:center;font-size:9.5px;margin-top:6px;border-top:1px dashed #000;padding-top:4px;">${doc.footerNote ? `<div data-testid="footer-note" style="font-size:9px;margin-bottom:${doc.greetingText ? '4px' : '0'};">${escapeHtml(doc.footerNote)}</div>` : ''}${doc.greetingText ? `<div data-testid="greeting-line" style="font-weight:700;letter-spacing:0.3px;">${escapeHtml(doc.greetingText)}</div>` : ''}</div>` : ''}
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
  const appSettings = useAppSettingsStore.getState().settings;
  let companyMeta = resolveActiveCompanyPrintMeta(activeCompany as any, appSettings);

  // Pull fallback UPI ID from business_upi_ids -> default Bank Account if neither PrintConfig nor Company Settings has one configured
  const apiForBanks = (typeof window !== 'undefined' ? window.api : null) as any;
  companyMeta = await hydrateCompanyPrintMetaFromProfile(companyMeta, apiForBanks);
  if (!config.upiId?.trim() && !companyMeta.upiId) {
    const fallbackUpi = await resolveFallbackUpiIdFromApis(apiForBanks);
    if (fallbackUpi) {
      companyMeta = { ...companyMeta, upiId: fallbackUpi };
    }
  }

  const baseRoute = resolvePrintRouteForModule(config, req.module);
  const explicitCopyOverride =
    req.kind === 'sale' &&
    Array.isArray(req.selectedCopies) &&
    req.selectedCopies.length > 0 &&
    (req.selectedCopies.length > 1 || req.selectedCopies[0] !== 'ORIGINAL');
  const mode: 'thermal' | 'normal' = explicitCopyOverride
    ? 'normal'
    : req.kind === 'eway_bill'
      ? 'normal'
      : req.forceMode || baseRoute.mode;
  const isThermal = mode === 'thermal';
  const deviceName = isThermal
    ? String(config.thermalPrinterName || '').trim()
    : String(config.defaultRegularPrinter || '').trim();
  const hasExplicitMultiCopy = !isThermal && req.kind === 'sale' && Array.isArray(req.selectedCopies) && req.selectedCopies.length > 0;
  const copies = hasExplicitMultiCopy
    ? 1
    : Math.max(1, Math.min(10, Number(isThermal ? config.thermalCopies : config.copies) || 1));
  const docTitle = req.title || req.data?.transaction?.txn_ref_number_char || req.data?.title || 'Document';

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
      const rollWidth =
        config.thermalPageSize === '2inch'
          ? '2inch'
          : config.thermalPageSize === '4inch'
            ? '4inch'
            : config.thermalPageSize === 'custom'
              ? 'custom'
              : '3inch';
      const res = await apiAny.printEscPos(thermalDoc, {
        deviceName: deviceName || undefined,
        rollWidth,
        customChars: config.thermalCustomChars || 48,
        darkness: config.thermalDarkness || 'dark',
        thermalTheme: config.thermalTheme || 'thermal_gst_pro_boxed',
        autoCut: Boolean(config.thermalAutoCut),
        extraLines: Math.max(0, Math.min(5, Number(config.thermalExtraLines ?? 0))),
        openDrawer: Boolean(config.thermalOpenCashDrawer),
        showUpiQr: Boolean(
          config.showUpiQr &&
            (config.thermalShowUpiQr ?? true) &&
            thermalDoc.upiQrData &&
            (thermalDoc.balanceDue ?? 0) > 0.01
        ),
        showPaymentMode: config.thermalShowPaymentMode !== false,
        isPurchaseDoc: String(req.kind || '').toLowerCase() === 'purchase' || Number((req.data as any)?.txn_type) === 2 || Number((req.data as any)?.txn_type) === 23,
        showYouSaved:
          !(String(req.kind || '').toLowerCase() === 'purchase' || Number((req.data as any)?.txn_type) === 2 || Number((req.data as any)?.txn_type) === 23) &&
          config.thermalShowYouSaved !== false,
        showCompanyName: config.showCompanyName !== false,
        showCompanyAddress: config.showCompanyAddress !== false,
        showCompanyPhone: config.showCompanyPhone !== false,
        showCompanyEmail: config.showCompanyEmail !== false,
        showCompanyGstin: config.showCompanyGstin !== false,
        showCustomerDetails: config.thermalShowCustomerDetails !== false,
        showItemSNo: config.thermalShowItemSNo !== false,
        showHsn: Boolean(config.thermalShowHsn),
        showMrp: Boolean(config.thermalShowMrp),
        showDiscount: config.thermalShowDiscount !== false,
        showUnit: config.thermalShowUnit !== false,
        showTotalQty: config.thermalShowTotalQty !== false,
        showDecimal: config.thermalShowDecimal !== false,
        showTaxBreakup: Boolean(config.thermalShowTax),
        showPreviousBalance: Boolean(config.thermalShowPrevBalance ?? config.showPreviousBalance),
        showCashTendered: Boolean(config.showCashTendered),
        showCess: config.showCess !== false,
        showFooterNote: config.showFooterNote !== false,
        showGreeting: config.thermalShowGreeting !== false,
        showAmountInWords: Boolean(config.thermalShowAmountInWords),
        showTermsAndConditions:
          config.showTermsAndConditions !== false && config.showTerms !== false,
        termsAndConditionsText: thermalDoc.termsAndConditionsText,
        copies,
      });
      if (!res?.success) {
        const err = res?.error || 'Thermal printer offline or unconfigured.';
        store.setLastPrintError(err);
        return { success: false, engineUsed: 'escpos', printerUsed: res?.printerUsed, error: err };
      }
      return { success: true, engineUsed: 'escpos', printerUsed: res.printerUsed };
    }

    // Offline-first QR generation for unpaid bills (UPI QR) or official 12-digit E-Way Bill QR
    let printPayload = req.data;
    if (req.kind === 'eway_bill') {
      const txnObj = req.data?.transaction || req.data || {};
      const ewbNo = String(txnObj.txn_eway_bill_number || '').trim().replace(/\s+/g, '');
      if (/^\d{12}$/.test(ewbNo) && !req.data?.ewayQrDataUrl) {
        const ewbDate = String(txnObj.txn_eway_bill_date || txnObj.txn_date || '').slice(0, 10);
        const qrPayloadText = `${ewbNo}/${companyMeta.gstin || ''}/${ewbDate}`;
        const qrImg = await generateQrDataUrl(qrPayloadText, { width: 180, margin: 1 });
        if (qrImg) printPayload = { ...req.data, ewayQrDataUrl: qrImg };
      }
    } else if (!isThermal || config.thermalEngine !== 'escpos') {
      const prelimDoc = mapToThermalDoc(req.data, config, companyMeta);
      if (prelimDoc.upiQrData && !prelimDoc.upiQrDataUrl) {
        const qrImg = await generateQrDataUrl(prelimDoc.upiQrData, { width: 180, margin: 1 });
        if (qrImg) {
          printPayload = { ...req.data, upiQrDataUrl: qrImg };
        }
      }
    }

    const html = buildDeterministicPrintHtml(req.kind, printPayload, config, companyMeta, isThermal, docTitle, req.selectedCopies);
    const paperSize = isThermal
      ? (config.thermalPageSize as '2inch' | '3inch' | '4inch' | 'custom') || '3inch'
      : (config.paperSize as 'A4' | 'A5') || 'A4';

    if (typeof apiAny?.printDirectHtml === 'function') {
      const res = await apiAny.printDirectHtml({
        html,
        mode,
        deviceName: deviceName || undefined,
        paperSize,
        customWidthMm: isThermal ? config.thermalCustomWidthMm : undefined,
        copies,
        autoCut: isThermal ? Boolean(config.thermalAutoCut) : false,
        forceDriverRawCut: isThermal ? Boolean(config.forceDriverRawCut) : false,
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
  selectedCopies?: InvoiceCopyType[];
}): Promise<{ success: boolean; filePath?: string; error?: string }> {
  const config = usePrintStore.getState().config;
  const activeCompany = useCompanyStore.getState().activeCompany;
  const appSettings = useAppSettingsStore.getState().settings;
  let companyMeta = resolveActiveCompanyPrintMeta(activeCompany as any, appSettings);

  // Pull fallback UPI ID from business_upi_ids -> default Bank Account if neither PrintConfig nor Company Settings has one configured
  const apiForBanks = (typeof window !== 'undefined' ? window.api : null) as any;
  companyMeta = await hydrateCompanyPrintMetaFromProfile(companyMeta, apiForBanks);
  if (!config.upiId?.trim() && !companyMeta.upiId) {
    const fallbackUpi = await resolveFallbackUpiIdFromApis(apiForBanks);
    if (fallbackUpi) {
      companyMeta = { ...companyMeta, upiId: fallbackUpi };
    }
  }
  let exportPayload = params.data;
  if (params.kind === 'eway_bill') {
    const txnObj = params.data?.transaction || params.data || {};
    const ewbNo = String(txnObj.txn_eway_bill_number || '').trim().replace(/\s+/g, '');
    if (/^\d{12}$/.test(ewbNo) && !params.data?.ewayQrDataUrl) {
      const ewbDate = String(txnObj.txn_eway_bill_date || txnObj.txn_date || '').slice(0, 10);
      const qrImg = await generateQrDataUrl(`${ewbNo}/${companyMeta.gstin || ''}/${ewbDate}`, { width: 180, margin: 1 });
      if (qrImg) exportPayload = { ...params.data, ewayQrDataUrl: qrImg };
    }
  }
  const html = buildDeterministicPrintHtml(
    params.kind,
    exportPayload,
    config,
    companyMeta,
    false,
    params.filename,
    params.selectedCopies
  );
  if (!window.api?.exportPdf) {
    return { success: false, error: 'PDF export service unavailable.' };
  }
  return await window.api.exportPdf(html, {
    defaultFileName: params.filename,
    paperSize: config.paperSize || 'A4',
    orientation: config.orientation || 'portrait',
  });
}
