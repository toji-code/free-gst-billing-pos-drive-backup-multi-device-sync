import {
  CopyTypeKey,
  INVOICE_COPY_META,
  NormalizedPrintDocument,
  NormalizedTemplateLineItem,
  PrintToggleFlags,
  buildHsnTaxMatrix,
  buildSlabSummary,
  calculateYouSaved,
  formatShopAddress,
  getDocumentSemantics,
  isInterStateGstSupply,
  isUtgstSupply,
  normalizeGstState,
  normalizePrintUqc,
  numberToIndianWords,
  resolveIndianStateCode,
  resolvePrintDocumentType,
  round2,
  safeImageUrl,
  snapToIndianGstSlab,
} from './helpers';
import {
  CanonicalRegularTemplateId,
  CanonicalThermalTemplateId,
  normalizeTemplateId,
  resolveTemplateAccent,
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
    copyType?: CopyTypeKey;
    ewayQrDataUrl?: string;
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
  const rawCompanyState = String(company?.state || txn.firm_state || '').trim();
  const companyState = normalizeGstState(rawCompanyState, companyGstin) || rawCompanyState;
  const companyStateCode = resolveIndianStateCode(companyState, companyGstin);

  const rawPartyState = String(txn.customer_state || txn.supplier_state || '').trim();
  const partyState = normalizeGstState(rawPartyState, partyGstin) || rawPartyState;
  const partyStateCode = resolveIndianStateCode(partyState, partyGstin);

  const rawPos = String(txn.txn_place_of_supply || txn.placeOfSupply || partyState || companyState || '').trim();
  const placeOfSupply = normalizeGstState(rawPos, partyGstin) || rawPos || companyState;
  const placeOfSupplyCode = resolveIndianStateCode(placeOfSupply, partyGstin) || companyStateCode;

  const isComposition = Boolean(
    company?.isComposition ||
      company?.tax_composition_scheme === '1' ||
      txn.is_composition ||
      String(company?.gstRegistrationType || company?.tax_gst_registration_type || '').toLowerCase() === 'composition'
  );

  const isInterState =
    !isComposition &&
    (isInterStateGstSupply(companyState, placeOfSupply, partyGstin) ||
      (Number(txn.txn_igst_amount) || 0) > 0.01);

  const isUtgst =
    !isComposition &&
    !isInterState &&
    (isUtgstSupply(companyState, placeOfSupply, partyGstin) ||
      (Number(txn.txn_utgst_amount) || 0) > 0.01);

  const items: NormalizedTemplateLineItem[] = rawLines.map((li: any, idx: number) => {
    const qty = Number(li.quantity ?? li.lineitem_qty ?? li.qty ?? 1) || 1;
    const rate = Number(li.priceperunit ?? li.lineitem_price_per_unit ?? li.rate ?? 0) || 0;
    const mrp = Number(li.lineitem_mrp ?? li.mrp ?? 0) || 0;
    const discountAmt = round2(Number(li.lineitem_discount_amount ?? li.discount ?? 0) || 0);
    const discountPct = round2(Number(li.lineitem_discount_percent ?? li.discountPercent ?? 0) || 0);
    const total = round2(Number(li.total_amount ?? li.lineitem_total_amount ?? li.amount ?? qty * rate - discountAmt) || 0);
    const rawTaxAmt = isComposition ? 0 : round2(Number(li.lineitem_tax_amount ?? li.taxAmount ?? 0) || 0);
    const explicitTaxRate = isComposition
      ? 0
      : Number(li.tax_rate ?? li.lineitem_tax_percent ?? li.taxPercent ?? 0) || 0;
    const taxAmt = isComposition
      ? 0
      : rawTaxAmt > 0.001
        ? rawTaxAmt
        : explicitTaxRate > 0 && total > 0
          ? round2(total - total / (1 + explicitTaxRate / 100))
          : 0;
    const cessAmt = isComposition ? 0 : round2(Number(li.lineitem_cess_amount ?? li.cessAmount ?? li.cess ?? 0) || 0);
    const taxable = isComposition
      ? total
      : round2(li.lineitem_taxable_amount != null ? Number(li.lineitem_taxable_amount) : total - taxAmt - cessAmt);
    const derivedRate = !isComposition && taxable > 0.01 && taxAmt > 0.001 ? snapToIndianGstSlab((taxAmt / taxable) * 100) : 0;
    // Prefer the tax slab actually charged on the invoice line (taxAmt/taxable) over stale catalog item tax_rate
    const taxRate = isComposition
      ? 0
      : round2(rawTaxAmt > 0.001 && taxable > 0.01 ? derivedRate : explicitTaxRate || derivedRate);
    const rawUnit = String(li.unit_short_name || li.unit_name || li.unit || '').trim();
    const unit = normalizePrintUqc(rawUnit);
    const inclusiveTotalForUnit =
      !isComposition && taxAmt > 0.001 && taxable > 0.01 && Math.abs(total - taxable) < 0.02
        ? round2(taxable + taxAmt + cessAmt)
        : total;
    const taxableUnitPrice = qty > 0 ? round2(taxable / qty) : round2(rate);
    const inclusiveUnitPrice =
      qty > 0
        ? round2(inclusiveTotalForUnit / qty)
        : round2(rate * (1 + taxRate / 100));
    return {
      index: idx + 1,
      name: String(li.item_name || li.name || 'Item').trim(),
      description: String(li.lineitem_description || li.item_description || li.description || '').trim(),
      code: String(li.item_code || li.code || '').trim(),
      hsn: String(li.item_hsn_sac_code || li.hsn_sac_code || li.master_hsn_sac_code || li.hsn || '').trim(),
      size: String(li.size || li.variant || '').trim(),
      batch: String(li.lineitem_batch_number || li.batch_number || '').trim(),
      imageUrl: safeImageUrl(li.item_image_url || li.image_data_url || li.imageUrl || li.thumbnail),
      qty,
      freeQty: Math.max(0, Number(li.lineitem_free_quantity ?? li.freeQty ?? 0) || 0),
      unit,
      mrp,
      rate,
      taxableUnitPrice,
      inclusiveUnitPrice,
      discountAmt,
      discountPct,
      taxRate,
      taxable,
      taxAmt,
      cessAmt,
      total: inclusiveTotalForUnit,
    };
  });

  // Assign symmetric line-level CGST / SGST (or UTGST) splits so sum(CGST) === sum(SGST) strictly
  if (!isComposition && !isInterState && items.length > 0) {
    let flip = false;
    for (const it of items) {
      const paise = Math.round(it.taxAmt * 100);
      const baseHalf = Math.floor(paise / 2) / 100;
      const rem = round2(it.taxAmt - baseHalf * 2);
      if (rem > 0.001) {
        it.cgstAmt = flip ? baseHalf : round2(baseHalf + rem);
        const second = flip ? round2(baseHalf + rem) : baseHalf;
        it.sgstAmt = isUtgst ? 0 : second;
        it.utgstAmt = isUtgst ? second : 0;
        flip = !flip;
      } else {
        it.cgstAmt = baseHalf;
        it.sgstAmt = isUtgst ? 0 : baseHalf;
        it.utgstAmt = isUtgst ? baseHalf : 0;
      }
      it.igstAmt = 0;
    }
    const sumC = round2(items.reduce((s, i) => s + (i.cgstAmt || 0), 0));
    const sumS = round2(items.reduce((s, i) => s + ((isUtgst ? i.utgstAmt : i.sgstAmt) || 0), 0));
    if (Math.abs(sumC - sumS) >= 0.009) {
      const targetHalf = round2((sumC + sumS) / 2);
      const lastTaxed = [...items].reverse().find((i) => i.taxAmt > 0) || items[items.length - 1];
      lastTaxed.cgstAmt = round2((lastTaxed.cgstAmt || 0) + (targetHalf - sumC));
      if (isUtgst) lastTaxed.utgstAmt = round2((lastTaxed.utgstAmt || 0) + (targetHalf - sumS));
      else lastTaxed.sgstAmt = round2((lastTaxed.sgstAmt || 0) + (targetHalf - sumS));
    }
  } else if (!isComposition && isInterState) {
    for (const it of items) {
      it.cgstAmt = 0;
      it.sgstAmt = 0;
      it.utgstAmt = 0;
      it.igstAmt = it.taxAmt;
    }
  } else {
    for (const it of items) {
      it.cgstAmt = 0;
      it.sgstAmt = 0;
      it.utgstAmt = 0;
      it.igstAmt = 0;
    }
  }

  const hsnMatrix = buildHsnTaxMatrix(items, isInterState, isUtgst);
  const slabSummary = isComposition ? [] : buildSlabSummary(items, isInterState, isUtgst);
  const cessTotal = isComposition
    ? 0
    : round2(hsnMatrix.totalCess || Number(txn.txn_cess_amount) || 0);
  const totalTax = isComposition ? 0 : round2(hsnMatrix.totalTax);
  const grandTotal = round2(Number(txn.txn_total_amount ?? txn.grandTotal ?? items.reduce((s, i) => s + i.total, 0)) || 0);
  const receivedAmount = round2(Number(txn.txn_cash_amount ?? txn.paidAmount ?? txn.receivedAmount ?? 0) || 0);
  const cashTendered = round2(Number(txn.cash_tendered ?? txn.tenderedAmount ?? receivedAmount) || 0);
  const changeReturn = round2(Math.max(0, cashTendered - grandTotal));
  const balanceAmount = round2(
    txn.txn_balance_amount != null || txn.balanceDue != null || txn.balanceAmount != null
      ? Number(txn.txn_balance_amount ?? txn.balanceDue ?? txn.balanceAmount ?? 0) || 0
      : Math.max(0, grandTotal - receivedAmount)
  );
  const txnType = Number(txn.txn_type) || (rawData?.kind === 'purchase' ? 2 : 1);
  const docType = resolvePrintDocumentType({
    kind: rawData?.kind,
    txnType,
    isPos: Boolean(rawData?.isPos || txn.txn_sub_type === 3),
  });
  const isPurchaseDoc =
    docType === 'purchase_bill' || docType === 'purchase_order' || docType === 'purchase_return';
  const companyDisplayName = String(company?.name || company?.firm_name || txn.firm_name || 'Your Business').trim();
  const reverseCharge = Boolean(txn.txn_reverse_charge || txn.reverseCharge);
  const semantics = getDocumentSemantics(docType, {
    isComposition,
    isZeroTax: totalTax <= 0.001,
    isReverseCharge: reverseCharge,
    companyName: companyDisplayName,
  });
  // Canonical Vyapar-parity You Saved calculation (tax-inclusive, no double-count, 0 on non-sale docs)
  const totalSaved = semantics.allowYouSaved
    ? calculateYouSaved(items, Number(txn.txn_discount_amount) || 0, false)
    : 0;

  const freight = round2(Number(txn.freight_charge ?? txn.freight ?? 0) || 0);
  const insurance = round2(Number(txn.insurance_charge ?? txn.insurance ?? 0) || 0);
  const packing = round2(Number(txn.packing_charge ?? txn.packing_forwarding ?? 0) || 0);
  const extraRawTotal = round2(Number(txn.extra_charges_total ?? txn.additional_charges ?? 0) || 0);
  const itemizedExtra = round2(freight + insurance + packing);
  const otherExtra = round2(Math.max(0, extraRawTotal - itemizedExtra));
  const extraCharges = round2(Math.max(extraRawTotal, itemizedExtra));

  const billDiscountRaw = round2(Math.max(0, Number(txn.txn_discount_amount) || 0));
  const explicitRoundOff = round2(Number(txn.txn_round_off_amount) || 0);
  const diffWithoutBillDisc = round2(grandTotal - (hsnMatrix.totalTaxable + totalTax + extraCharges));
  const diffWithBillDisc = round2(grandTotal - (hsnMatrix.totalTaxable + totalTax + extraCharges - billDiscountRaw));
  // Only subtract billDiscount when it is NOT already reflected in line-level taxable totals
  const billDiscountApplied =
    billDiscountRaw > 0.001 && Math.abs(diffWithBillDisc) < Math.abs(diffWithoutBillDisc);
  const billDiscount = billDiscountApplied ? billDiscountRaw : 0;
  const computedRoundOff = billDiscountApplied ? diffWithBillDisc : diffWithoutBillDisc;
  const roundOff =
    Math.abs(explicitRoundOff) >= 0.01
      ? explicitRoundOff
      : Math.abs(computedRoundOff) >= 0.01 && Math.abs(computedRoundOff) <= 2.0
        ? computedRoundOff
        : 0;

  const paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID' =
    balanceAmount <= 0.01 ? 'PAID' : receivedAmount > 0.01 ? 'PARTIAL' : 'UNPAID';

  const greetingText =
    semantics.allowThankYouFooter && config?.thermalShowGreeting !== false
      ? String(config?.thermalGreetingText ?? '*** THANK YOU VISIT AGAIN ***').trim()
      : '';
  const footerNote =
    config?.showFooterNote !== false
      ? semantics.allowThankYouFooter
        ? String(config?.thermalFooterText ?? semantics.defaultFooterNote).trim()
        : semantics.defaultFooterNote
      : '';

  const templateId = normalizeTemplateId(
    opts.mode === 'thermal' ? config?.thermalTheme : config?.regularTheme,
    opts.mode
  );

  const shipToGstin = String(txn.ship_to_gstin || partyGstin || '').trim();
  const rawShipToState = String(txn.ship_to_state || partyState || '').trim();
  const shipToState = normalizeGstState(rawShipToState, shipToGstin) || rawShipToState;
  const shipToStateCode = resolveIndianStateCode(shipToState, shipToGstin) || partyStateCode;

  const flags: PrintToggleFlags = {
    showCompanyName: config?.showCompanyName !== false,
    showCompanyAddress: config?.showCompanyAddress !== false,
    showCompanyPhone: config?.showCompanyPhone !== false,
    showCompanyEmail: config?.showCompanyEmail !== false,
    showCompanyGstin: config?.showCompanyGstin !== false,
    showInclusiveUnitPrice: config?.showInclusiveUnitPrice !== false,
    showCustomerDetails: opts.mode === 'thermal'
      ? config?.thermalShowCustomerDetails !== false
      : config?.showCustomerDetails !== false,
    showItemSNo: config?.thermalShowItemSNo !== false,
    showHsn: opts.mode === 'thermal' ? Boolean(config?.thermalShowHsn) : Boolean(config?.colHsn),
    showMrp: opts.mode === 'thermal' ? Boolean(config?.thermalShowMrp) : Boolean(config?.colMrp),
    showDiscount: opts.mode === 'thermal' ? config?.thermalShowDiscount !== false : config?.colDiscount !== false,
    showUnit: config?.thermalShowUnit !== false,
    showTotalQty: config?.thermalShowTotalQty !== false,
    showDecimal: config?.thermalShowDecimal !== false,
    showTaxBreakup: isComposition
      ? false
      : opts.mode === 'thermal'
        ? Boolean(config?.thermalShowTax)
        : Boolean(config?.showTaxBreakup),
    showYouSaved: !semantics.allowYouSaved
      ? false
      : opts.mode === 'thermal'
        ? config?.thermalShowYouSaved !== false
        : Boolean(config?.showYouSaved),
    showBankDetails: Boolean(config?.showBankDetails),
    showPaymentMode: config?.thermalShowPaymentMode !== false,
    showUpiQr: Boolean(
      semantics.allowUpiQr &&
        config?.showUpiQr !== false &&
        (opts.mode !== 'thermal' || (config?.thermalShowUpiQr ?? true))
    ),
    showFooterNote: config?.showFooterNote !== false,
    showGreeting: semantics.allowThankYouFooter && config?.thermalShowGreeting !== false,
    showTermsAndConditions:
      semantics.allowTermsAndConditions &&
      config?.showTermsAndConditions !== false &&
      config?.showTerms !== false,
    showShipTo: config?.showShipTo !== false,
    showTransportDetails: config?.showTransportDetails !== false,
    showReverseCharge: semantics.showReverseChargeRow && Boolean(config?.showReverseCharge || reverseCharge),
    showIrnBlock: Boolean(config?.showIrnBlock),
    showAmountInWords: opts.mode === 'thermal' ? Boolean(config?.thermalShowAmountInWords) : config?.showAmountInWords !== false,
    showTaxInWords: Boolean(config?.showTaxInWords),
    showPreviousBalance: opts.mode === 'thermal'
      ? Boolean(config?.thermalShowPrevBalance ?? config?.showPreviousBalance)
      : Boolean(config?.showPreviousBalance),
    showExtraCharges: config?.showExtraCharges !== false,
    showCopyCheckboxes: semantics.showCopyCheckboxes && Boolean(config?.showCopyCheckboxes),
    showDeclaration: config?.showDeclaration !== false,
    showCustomerSignature: Boolean(config?.showCustomerSignature),
    showItemImage: Boolean(config?.showItemImage),
    showCashTendered: Boolean(config?.showCashTendered),
    showCess: config?.showCess !== false,
  };

  const docTitle = semantics.title;

  const activeCopy: CopyTypeKey = opts.copyType || 'ORIGINAL';
  const activeCopyLabel = INVOICE_COPY_META[activeCopy]?.bannerLabel || 'ORIGINAL FOR RECIPIENT';

  return {
    flags,
    docType,
    semantics,
    docTitle,
    copyType: activeCopy,
    copyLabel: activeCopyLabel,
    invoiceNo: String(txn.txn_ref_number_char || txn.refNumber || txn.txn_id || '').trim(),
    date: String(txn.txn_date || txn.date || '').slice(0, 10),
    time: String(txn.txn_time || '').trim(),
    dueDate: String(txn.txn_due_date || '').slice(0, 10),
    originalInvoiceNo: String(txn.original_invoice_no || txn.txn_original_invoice_no || txn.ref_invoice_no || '').trim(),
    originalInvoiceDate: String(txn.original_invoice_date || txn.txn_original_invoice_date || '').slice(0, 10),
    placeOfSupply,
    placeOfSupplyCode,
    paymentMode: opts.paymentMode || 'Paid',
    paymentStatus,
    reverseCharge,
    reverseChargeNotice: reverseCharge ? 'Tax payable on Reverse Charge basis by recipient' : '',
    isComposition,
    compositionNotice: isComposition
      ? 'Composition taxable person, not eligible to collect tax on supplies'
      : '',
    isInterState,
    isUtgst,
    stateTaxLabel: isInterState ? 'IGST' : isUtgst ? 'UTGST' : 'SGST',
    stateTaxFullLabel: isInterState ? 'Integrated Tax' : isUtgst ? 'UT Tax' : 'State Tax',
    isPurchaseDoc,

    companyName: String(company?.name || company?.firm_name || txn.firm_name || 'Your Business').trim(),
    companyTagline: String(company?.tagline || '').trim(),
    companyAddress: formatShopAddress(
      String(company?.address || company?.firm_address || txn.firm_address || '').trim(),
      String(company?.pincode || company?.firm_pincode || txn.firm_pincode || '').trim(),
      companyState
    ),
    companyPincode: String(company?.pincode || company?.firm_pincode || txn.firm_pincode || '').trim(),
    companyPhone: String(company?.phone || company?.firm_phone || txn.firm_phone || '').trim(),
    companyEmail: String(company?.email || company?.firm_email || txn.firm_email || '').trim(),
    companyWebsite: String(company?.website || '').trim(),
    companyGstin,
    companyPan: '',
    companyState,
    companyStateCode,
    companyFssai: String(company?.fssai || '').trim(),
    companyCin: String(company?.cin || '').trim(),
    companyLogoUrl: safeImageUrl(config?.logoDataUrl || company?.logoDataUrl),
    signatureUrl: safeImageUrl(config?.signatureDataUrl || company?.signatureDataUrl),

    partyName: String(txn.customer_name || txn.supplier_name || txn.party_name || 'Walk-in Customer').trim(),
    partyAddress: String(txn.customer_address || txn.supplier_address || '').trim(),
    partyPhone: String(txn.customer_phone || txn.supplier_phone || '').trim(),
    partyEmail: String(txn.customer_email || txn.supplier_email || '').trim(),
    partyGstin,
    partyPan: '',
    partyPin: String(txn.customer_pincode || '').trim(),
    partyState,
    partyStateCode,

    shipToName: String(txn.ship_to_name || '').trim(),
    shipToAddress: String(txn.ship_to_address || '').trim(),
    shipToGstin,
    shipToPin: String(txn.ship_to_pin || '').trim(),
    shipToState,
    shipToStateCode,

    irn: String(txn.txn_irn_number || '').trim(),
    ackNo: String(txn.txn_ack_number || '').trim(),
    ackDate: String(txn.txn_ack_date || '').trim(),
    eInvoiceQrDataUrl: safeImageUrl(txn.einvoice_qr_data_url || txn.txn_einvoice_qr || rawData?.eInvoiceQrDataUrl),
    ewayBillNo: String(txn.txn_eway_bill_number || '').trim(),
    ewayBillDate: String(txn.txn_eway_bill_date || '').trim(),
    ewayQrDataUrl: safeImageUrl(opts.ewayQrDataUrl || rawData?.ewayQrDataUrl),
    transportMode: String(txn.transport_mode || 'Road').trim(),
    transportDistanceKm: Number(txn.transport_distance_km || 0) || 0,
    challanNo: String(txn.challan_no || '').trim(),
    challanDate: String(txn.challan_date || '').trim(),
    orderNo: String(txn.order_no || '').trim(),
    orderDate: String(txn.order_date || '').trim(),
    supplierRef: String(txn.supplier_ref || '').trim(),
    transportName: String(txn.transporter_name || txn.transport_name || '').trim(),
    transportId: String(txn.transporter_id || txn.transport_id || '').trim(),
    vehicleNo: String(txn.vehicle_number || txn.vehicle_no || '').trim(),
    dispatchDocNo: String(txn.dispatch_doc_no || '').trim(),
    destination: String(txn.destination || '').trim(),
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
    billDiscount,
    extraCharges,
    extraChargesBreakdown: { freight, insurance, packing, other: otherExtra, total: extraCharges },
    cessTotal,
    roundOff,
    grandTotal,
    receivedAmount,
    cashTendered,
    changeReturn,
    balanceAmount,
    previousBalance: round2(Number(txn.previous_balance ?? txn.party_previous_balance ?? 0) || 0),
    currentBalance: round2(
      txn.current_balance != null
        ? Number(txn.current_balance) || 0
        : (Number(txn.previous_balance ?? txn.party_previous_balance ?? 0) || 0) + balanceAmount
    ),
    totalSaved,

    hsnMatrix,
    slabSummary,
    amountInWords: numberToIndianWords(grandTotal),
    taxInWords: numberToIndianWords(totalTax),

    terms: flags.showTermsAndConditions
      ? String(txn.txn_terms || config?.termsAndConditionsText || '').trim()
      : '',
    remark: String(txn.txn_notes || '').trim(),
    footerNote,
    greetingText,
    declarationText: semantics.declarationText,
    signatureLabel:
      docType === 'sale_invoice' || docType === 'pos_sale'
        ? String(config?.signatureLabel || semantics.rightSignatureLabel).trim()
        : semantics.rightSignatureLabel,
    accentColor: resolveTemplateAccent(templateId, config, opts.mode),
    paperSize: config?.paperSize === 'A5' ? 'A5' : 'A4',
    orientation: config?.orientation === 'landscape' ? 'landscape' : 'portrait',
    paperWidthMm: opts.paperWidthMm || 68,
    charWidth: opts.charWidth || 48,
  };
}

export { calculateYouSaved } from './helpers';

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

/**
 * Renders 1..4 selected GST invoice copies (Original / Duplicate / Triplicate / Extra)
 * inside a single HTML document with crisp CSS page breaks (no trailing blank page).
 * Strictly honors PrintDocumentSemantics: non-copy documents (Purchase, CN/DN, Vouchers,
 * Reports, E-Way Bill) ALWAYS ignore `copies` and render 1 clean sheet with zero checkboxes.
 */
export function renderMultiCopyRegularHtml(
  templateId: string | undefined,
  baseDoc: NormalizedPrintDocument,
  copies?: CopyTypeKey[],
  accentOverride?: string,
  opts?: { forceShowCopyLabel?: boolean }
): string {
  const canonical = normalizeTemplateId(templateId, 'regular') as CanonicalRegularTemplateId;
  if (!baseDoc.semantics?.showCopyCheckboxes || !copies || copies.length === 0) {
    return renderRegularTemplate(canonical, baseDoc, accentOverride);
  }
  const uniqueCopies = Array.from(new Set(copies));
  const forceShow = Boolean(opts?.forceShowCopyLabel ?? true);
  if (uniqueCopies.length === 1) {
    const c = uniqueCopies[0];
    const singleDoc: NormalizedPrintDocument = {
      ...baseDoc,
      copyType: c,
      copyLabel: INVOICE_COPY_META[c]?.bannerLabel || 'ORIGINAL FOR RECIPIENT',
      forceShowCopyLabel: forceShow,
    };
    return renderRegularTemplate(canonical, singleDoc, accentOverride);
  }

  let headHtml = '';
  let bodyAttrs = `data-template="${canonical}"`;
  const sheets: string[] = [];

  uniqueCopies.forEach((copyKey, idx) => {
    const copyDoc: NormalizedPrintDocument = {
      ...baseDoc,
      copyType: copyKey,
      copyLabel: INVOICE_COPY_META[copyKey]?.bannerLabel || 'ORIGINAL FOR RECIPIENT',
      forceShowCopyLabel: forceShow,
    };
    const fullHtml = renderRegularTemplate(canonical, copyDoc, accentOverride);
    if (!headHtml) {
      const headMatch = fullHtml.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
      headHtml = headMatch ? headMatch[1] : '';
      const bodyOpenMatch = fullHtml.match(/<body([^>]*)>/i);
      if (bodyOpenMatch && bodyOpenMatch[1].trim()) {
        bodyAttrs = bodyOpenMatch[1].trim();
      }
    }
    const bodyMatch = fullHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const inner = bodyMatch ? bodyMatch[1] : fullHtml;
    const isLast = idx === uniqueCopies.length - 1;
    const breakStyle = isLast
      ? 'page-break-after:auto;break-after:auto;'
      : 'page-break-after:always;break-after:page;';
    sheets.push(
      `<div class="invoice-copy-sheet" data-copy-type="${copyKey}" style="${breakStyle}">${inner}</div>`
    );
  });

  return `<!DOCTYPE html><html><head>${headHtml}</head><body ${bodyAttrs}>${sheets.join('\n')}</body></html>`;
}
