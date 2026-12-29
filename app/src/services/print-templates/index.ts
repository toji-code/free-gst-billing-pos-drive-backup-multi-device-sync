import {
  NormalizedPrintDocument,
  NormalizedTemplateLineItem,
  PrintToggleFlags,
  buildHsnTaxMatrix,
  buildSlabSummary,
  derivePanFromGstin,
  numberToIndianWords,
  resolveDynamicDocTitle,
  round2,
  safeImageUrl,
} from './helpers';
import {
  CanonicalRegularTemplateId,
  CanonicalThermalTemplateId,
  getTemplateAccent,
  normalizeTemplateId,
} from './types';
import { renderRegularTemplate } from './regular';
import { renderThermalTemplate } from './thermal';

export * from './types';
export * from './helpers';
export { renderRegularTemplate } from './regular';
export { renderThermalTemplate } from './thermal';

export function buildNormalizedPrintDocument(
  rawData: any,
  config: any,
  company: any,
  opts: {
    mode: 'regular' | 'thermal';
    paymentMode: string;
    upiQrDataUrl?: string;
    upiId?: string;
    paperWidthMm?: number;
    charWidth?: number;
  }
): NormalizedPrintDocument {
  const txn = rawData?.transaction || rawData?.voucher?.payment || rawData?.voucher?.expense || rawData || {};
  const rawLines = Array.isArray(txn.line_items)
    ? txn.line_items
    : Array.isArray(rawData?.lines)
      ? rawData.lines
      : [];

  const companyGstin = String(company?.gstin || txn.firm_gstin_number || '').trim();
  const partyGstin = String(txn.customer_gstin || txn.supplier_gstin || txn.party_gstin || '').trim();
  const companyState = String(company?.state || txn.firm_state || '').trim();
  const pos = String(txn.txn_place_of_supply || txn.customer_state || companyState || '').trim();
  const normState = (s: string) => s.toLowerCase().replace(/^\d{1,2}\s*[-–]\s*/, '').trim();
  const isInterState = Boolean(
    companyState && pos && normState(companyState) !== normState(pos)
  ) || (Number(txn.txn_igst_amount) || 0) > 0.01;

  const items: NormalizedTemplateLineItem[] = rawLines.map((li: any, idx: number) => {
    const qty = Number(li.quantity ?? li.lineitem_qty ?? li.qty ?? 1) || 1;
    const rate = Number(li.priceperunit ?? li.lineitem_price_per_unit ?? li.rate ?? 0) || 0;
    const mrp = Number(li.lineitem_mrp ?? li.mrp ?? 0) || 0;
    const discountAmt = round2(Number(li.lineitem_discount_amount ?? li.discount ?? 0) || 0);
    const discountPct = round2(Number(li.lineitem_discount_percent ?? li.discountPercent ?? 0) || 0);
    const total = round2(Number(li.total_amount ?? li.lineitem_total_amount ?? li.amount ?? qty * rate - discountAmt) || 0);
    const rawTaxAmt = round2(Number(li.lineitem_tax_amount ?? li.taxAmount ?? 0) || 0);
    const explicitTaxRate = Number(li.tax_rate ?? li.lineitem_tax_percent ?? li.taxPercent ?? 0) || 0;
    const taxAmt =
      rawTaxAmt > 0.001
        ? rawTaxAmt
        : explicitTaxRate > 0 && total > 0
          ? round2(total - total / (1 + explicitTaxRate / 100))
          : 0;
    const taxable = round2(
      li.lineitem_taxable_amount != null ? Number(li.lineitem_taxable_amount) : total - taxAmt
    );
    const derivedRate = taxable > 0 && taxAmt > 0 ? round2((taxAmt / taxable) * 100) : 0;
    const taxRate = round2(explicitTaxRate || derivedRate);
    return {
      index: idx + 1,
      name: String(li.item_name || li.name || 'Item').trim(),
      code: String(li.item_code || li.code || '').trim(),
      hsn: String(li.item_hsn_sac_code || li.hsn_sac_code || li.hsn || '').trim(),
      size: String(li.size || li.variant || '').trim(),
      batch: String(li.lineitem_batch_number || li.batch_number || '').trim(),
      qty,
      unit: String(li.unit_short_name || li.unit_name || li.unit || '').trim(),
      mrp,
      rate,
      discountAmt,
      discountPct,
      taxRate,
      taxable,
      taxAmt,
      total,
    };
  });

  const hsnMatrix = buildHsnTaxMatrix(items, isInterState);
  const slabSummary = buildSlabSummary(items, isInterState);
  const totalTax = hsnMatrix.totalTax || round2(Number(txn.txn_tax_amount) || 0);
  const grandTotal = round2(Number(txn.txn_total_amount ?? txn.grandTotal ?? items.reduce((s, i) => s + i.total, 0)) || 0);
  const receivedAmount = round2(Number(txn.txn_cash_amount ?? txn.paidAmount ?? txn.receivedAmount ?? 0) || 0);
  const balanceAmount = round2(
    txn.txn_balance_amount != null || txn.balanceDue != null || txn.balanceAmount != null
      ? Number(txn.txn_balance_amount ?? txn.balanceDue ?? txn.balanceAmount ?? 0) || 0
      : Math.max(0, grandTotal - receivedAmount)
  );
  const totalSaved = round2(
    items.reduce((s, it) => s + (it.mrp > it.rate ? (it.mrp - it.rate) * it.qty : 0) + it.discountAmt, 0) +
      (Number(txn.txn_discount_amount) || 0)
  );
  const txnType = Number(txn.txn_type) || (rawData?.kind === 'purchase' ? 2 : 1);
  const isPurchaseDoc =
    String(rawData?.kind || '').toLowerCase() === 'purchase' || txnType === 2 || txnType === 23;

  const paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID' =
    balanceAmount <= 0.01 ? 'PAID' : receivedAmount > 0.01 ? 'PARTIAL' : 'UNPAID';

  const greetingText =
    config?.thermalShowGreeting !== false
      ? String(config?.thermalGreetingText ?? '*** THANK YOU VISIT AGAIN ***').trim()
      : '';
  const footerNote =
    config?.showFooterNote !== false ? String(config?.thermalFooterText ?? 'Note: Keep this bill safe.').trim() : '';

  const templateId = normalizeTemplateId(
    opts.mode === 'thermal' ? config?.thermalTheme : config?.regularTheme,
    opts.mode
  );

  const flags: PrintToggleFlags = {
    showCompanyName: config?.showCompanyName !== false,
    showCompanyAddress: config?.showCompanyAddress !== false,
    showCompanyPhone: config?.showCompanyPhone !== false,
    showCompanyGstin: config?.showCompanyGstin !== false,
    showItemSNo: config?.thermalShowItemSNo !== false,
    showHsn: opts.mode === 'thermal' ? Boolean(config?.thermalShowHsn) : Boolean(config?.colHsn),
    showMrp: opts.mode === 'thermal' ? Boolean(config?.thermalShowMrp) : Boolean(config?.colMrp),
    showDiscount: opts.mode === 'thermal' ? config?.thermalShowDiscount !== false : config?.colDiscount !== false,
    showUnit: config?.thermalShowUnit !== false,
    showTotalQty: config?.thermalShowTotalQty !== false,
    showDecimal: config?.thermalShowDecimal !== false,
    showTaxBreakup: opts.mode === 'thermal' ? Boolean(config?.thermalShowTax) : Boolean(config?.showTaxBreakup),
    showYouSaved: isPurchaseDoc
      ? false
      : opts.mode === 'thermal'
        ? config?.thermalShowYouSaved !== false
        : Boolean(config?.showYouSaved),
    showBankDetails: Boolean(config?.showBankDetails),
    showPaymentMode: config?.thermalShowPaymentMode !== false,
    showUpiQr: Boolean(config?.showUpiQr !== false && (opts.mode !== 'thermal' || (config?.thermalShowUpiQr ?? true))),
    showFooterNote: config?.showFooterNote !== false,
    showGreeting: config?.thermalShowGreeting !== false,
  };

  return {
    flags,
    docTitle: resolveDynamicDocTitle(txnType, totalTax),
    copyLabel: 'ORIGINAL FOR RECIPIENT',
    invoiceNo: String(txn.txn_ref_number_char || txn.refNumber || txn.txn_id || '').trim(),
    date: String(txn.txn_date || '').slice(0, 10),
    time: String(txn.txn_time || '').trim(),
    dueDate: String(txn.txn_due_date || '').slice(0, 10),
    placeOfSupply: pos,
    paymentMode: opts.paymentMode || 'Paid',
    paymentStatus,
    reverseCharge: Boolean(txn.txn_reverse_charge),
    isInterState,
    isPurchaseDoc,

    companyName: String(company?.name || txn.firm_name || 'Your Business').trim(),
    companyTagline: String(company?.tagline || '').trim(),
    companyAddress: String(company?.address || txn.firm_address || '').trim(),
    companyPhone: String(company?.phone || txn.firm_phone || '').trim(),
    companyEmail: String(company?.email || txn.firm_email || '').trim(),
    companyWebsite: String(company?.website || '').trim(),
    companyGstin,
    companyPan: derivePanFromGstin(companyGstin),
    companyState,
    companyFssai: String(company?.fssai || '').trim(),
    companyLogoUrl: safeImageUrl(config?.logoDataUrl || company?.logoDataUrl),
    signatureUrl: safeImageUrl(config?.signatureDataUrl || company?.signatureDataUrl),

    partyName: String(txn.customer_name || txn.supplier_name || txn.party_name || 'Walk-in Customer').trim(),
    partyAddress: String(txn.customer_address || txn.supplier_address || '').trim(),
    partyPhone: String(txn.customer_phone || txn.supplier_phone || '').trim(),
    partyEmail: String(txn.customer_email || txn.supplier_email || '').trim(),
    partyGstin,
    partyPan: derivePanFromGstin(partyGstin),
    partyPin: String(txn.customer_pincode || '').trim(),
    partyState: String(txn.customer_state || '').trim(),

    shipToName: String(txn.ship_to_name || '').trim(),
    shipToAddress: String(txn.ship_to_address || '').trim(),
    shipToPin: String(txn.ship_to_pin || '').trim(),

    irn: String(txn.txn_irn_number || '').trim(),
    ackNo: String(txn.txn_ack_number || '').trim(),
    ackDate: String(txn.txn_ack_date || '').trim(),
    ewayBillNo: String(txn.txn_eway_bill_number || '').trim(),
    challanNo: String(txn.challan_no || '').trim(),
    challanDate: String(txn.challan_date || '').trim(),
    orderNo: String(txn.order_no || '').trim(),
    orderDate: String(txn.order_date || '').trim(),
    transportName: String(txn.transport_name || '').trim(),
    vehicleNo: String(txn.vehicle_no || '').trim(),
    dispatchDocNo: String(txn.dispatch_doc_no || '').trim(),
    deliveryTerms: String(txn.delivery_terms || '').trim(),

    bankName: String(company?.bankName || txn.firm_bank_name || '').trim(),
    bankBranch: String(company?.bankBranch || '').trim(),
    bankAccountNo: String(company?.bankAccountNo || txn.firm_bank_account_number || '').trim(),
    bankIfsc: String(company?.bankIfsc || txn.firm_bank_ifsc_code || '').trim(),
    bankHolder: String(company?.bankHolder || '').trim(),
    upiId: String(opts.upiId || config?.upiId || company?.upiId || '').trim(),
    upiQrDataUrl: safeImageUrl(opts.upiQrDataUrl || rawData?.upiQrDataUrl),

    items,
    totalQty: round2(items.reduce((s, i) => s + i.qty, 0)),
    subTotal: round2(items.reduce((s, i) => s + i.taxable, 0)),
    discountTotal: round2(items.reduce((s, i) => s + i.discountAmt, 0) + (Number(txn.txn_discount_amount) || 0)),
    extraCharges: round2(Number(txn.extra_charges_total) || 0),
    roundOff: round2(Number(txn.txn_round_off_amount) || 0),
    grandTotal,
    receivedAmount,
    balanceAmount,
    previousBalance: round2(Number(txn.previous_balance) || 0),
    currentBalance: round2(Number(txn.current_balance) || 0),
    totalSaved,

    hsnMatrix,
    slabSummary,
    amountInWords: numberToIndianWords(grandTotal),
    taxInWords: numberToIndianWords(totalTax),

    terms: String(txn.txn_terms || '').trim(),
    remark: String(txn.txn_notes || '').trim(),
    footerNote,
    greetingText,
    signatureLabel: String(config?.signatureText || 'Authorised Signatory').trim(),
    accentColor: getTemplateAccent(templateId, opts.mode, config?.accentColor),
    paperSize: config?.paperSize === 'A5' ? 'A5' : 'A4',
    orientation: config?.orientation === 'landscape' ? 'landscape' : 'portrait',
    paperWidthMm: opts.paperWidthMm || 68,
    charWidth: opts.charWidth || 48,
  };
}

export function renderTemplateHtml(
  mode: 'regular' | 'thermal',
  templateId: string | undefined,
  doc: NormalizedPrintDocument,
  accentOverride?: string
): string {
  const canonical = normalizeTemplateId(templateId, mode);
  if (mode === 'thermal') {
    return renderThermalTemplate(canonical as CanonicalThermalTemplateId, doc);
  }
  return renderRegularTemplate(canonical as CanonicalRegularTemplateId, doc, accentOverride);
}
