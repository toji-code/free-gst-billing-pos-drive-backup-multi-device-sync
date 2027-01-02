export type PrintDocumentType =
  | 'sale_invoice'
  | 'pos_sale'
  | 'sale_return'
  | 'estimate'
  | 'proforma'
  | 'sale_order'
  | 'delivery_challan'
  | 'purchase_bill'
  | 'purchase_order'
  | 'purchase_return'
  | 'payment_in'
  | 'payment_out'
  | 'expense'
  | 'report'
  | 'eway_bill';

export type PrintDocumentDirection =
  | 'OUTWARD'
  | 'OUTWARD_RETURN'
  | 'OUTWARD_NON_TAX'
  | 'INWARD'
  | 'INWARD_ORDER'
  | 'INWARD_RETURN'
  | 'RECEIPT'
  | 'DISBURSEMENT'
  | 'REPORT';

export interface PrintDocumentSemantics {
  docType: PrintDocumentType;
  direction: PrintDocumentDirection;
  title: string;
  statutorySubtitle: string;
  showCopyCheckboxes: boolean;
  /** When true, left/primary party box = Supplier (party), right/secondary box = Our Company (Buyer). */
  isInwardPartyOrder: boolean;
  primaryPartySectionLabel: string;
  secondaryPartySectionLabel: string;
  billNumberLabel: string;
  billDateLabel: string;
  allowYouSaved: boolean;
  allowUpiQr: boolean;
  allowThankYouFooter: boolean;
  allowTermsAndConditions: boolean;
  showReverseChargeRow: boolean;
  declarationText: string;
  leftSignatureLabel: string;
  rightSignatureLabel: string;
  defaultFooterNote: string;
  thermalPrimaryPartyPrefix: string;
  thermalSecondaryPartyPrefix: string;
}

export function resolvePrintDocumentType(params: {
  kind?: string;
  txnType?: number;
  isPos?: boolean;
}): PrintDocumentType {
  const kind = String(params.kind || '').trim().toLowerCase();
  const t = Number(params.txnType) || 0;

  if (kind === 'eway_bill' || kind === 'eway') return 'eway_bill';
  if (kind === 'report' || kind === 'statement' || kind === 'register') return 'report';
  if (kind === 'payment_in' || t === 3) return 'payment_in';
  if (kind === 'payment_out' || t === 4) return 'payment_out';
  if (kind === 'expense' || t === 7) return 'expense';

  if (t === 21 || kind === 'sale_return' || kind === 'credit_note') return 'sale_return';
  if (t === 23 || kind === 'purchase_return' || kind === 'debit_note') return 'purchase_return';
  if (t === 28 || kind === 'purchase_order') return 'purchase_order';
  if (t === 2 || kind === 'purchase' || kind === 'purchase_bill') return 'purchase_bill';
  if (t === 27 || kind === 'estimate') return 'estimate';
  if (t === 83 || kind === 'proforma') return 'proforma';
  if (t === 24 || kind === 'sale_order') return 'sale_order';
  if (t === 30 || kind === 'delivery_challan') return 'delivery_challan';
  if (t === 101 || params.isPos || kind === 'pos') return 'pos_sale';
  return 'sale_invoice';
}

export function getDocumentSemantics(
  docType: PrintDocumentType,
  opts?: {
    isComposition?: boolean;
    isZeroTax?: boolean;
    isReverseCharge?: boolean;
    companyName?: string;
  }
): PrintDocumentSemantics {
  const isComp = Boolean(opts?.isComposition);
  const isZero = Boolean(opts?.isZeroTax);
  const isRcm = Boolean(opts?.isReverseCharge);

  switch (docType) {
    case 'purchase_bill':
      return {
        docType,
        direction: 'INWARD',
        title: 'PURCHASE VOUCHER',
        statutorySubtitle: isRcm
          ? '(Inward Supply — RCM Self-Invoice Applicable u/s 31(3)(f) of CGST Act, 2017)'
          : '(Inward Supply Record — Entered from Original Supplier Tax Invoice)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: true,
        primaryPartySectionLabel: 'Purchased From (Supplier / Vendor)',
        secondaryPartySectionLabel: 'Billed & Delivered To (Buyer / Receiver)',
        billNumberLabel: 'Supplier Bill / Inv No',
        billDateLabel: 'Bill Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: false,
        showReverseChargeRow: true,
        declarationText:
          'Internal purchase voucher verified against original supplier tax invoice for inventory & GST ITC accounting.',
        leftSignatureLabel: 'Prepared / Verified By',
        rightSignatureLabel: 'Approved By (Authorized Signatory)',
        defaultFooterNote:
          'Internal Accounting Record — Retain Original Supplier Invoice for GST ITC Audit',
        thermalPrimaryPartyPrefix: 'Supplier (From):',
        thermalSecondaryPartyPrefix: 'Buyer (To):',
      };

    case 'purchase_order':
      return {
        docType,
        direction: 'INWARD_ORDER',
        title: 'PURCHASE ORDER',
        statutorySubtitle: '(Commercial Order — Not a Tax Invoice)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: true,
        primaryPartySectionLabel: 'Vendor / Supplier (Order To)',
        secondaryPartySectionLabel: 'Deliver To (Buyer / Warehouse)',
        billNumberLabel: 'PO No',
        billDateLabel: 'PO Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText:
          'Please quote the Purchase Order number on all invoices, packing lists, and delivery challans.',
        leftSignatureLabel: 'Prepared By',
        rightSignatureLabel: 'Authorized Buyer',
        defaultFooterNote: 'Commercial Purchase Order — Subject to Agreed Terms',
        thermalPrimaryPartyPrefix: 'Vendor (To):',
        thermalSecondaryPartyPrefix: 'Deliver To:',
      };

    case 'purchase_return':
      return {
        docType,
        direction: 'INWARD_RETURN',
        title: 'DEBIT NOTE (PURCHASE RETURN)',
        statutorySubtitle: '(Issued for Inward Supply Return / ITC Adjustment)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: true,
        primaryPartySectionLabel: 'Debited To (Supplier / Vendor)',
        secondaryPartySectionLabel: 'Returned From (Buyer)',
        billNumberLabel: 'Debit Note No',
        billDateLabel: 'Debit Note Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText:
          'Goods returned to supplier against original purchase invoice; corresponding GST ITC reversed.',
        leftSignatureLabel: 'Supplier Acknowledgment',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote:
          'Debit Note — Retain with Original Supplier Bill for GST Reconciliation',
        thermalPrimaryPartyPrefix: 'Debited To (Supplier):',
        thermalSecondaryPartyPrefix: 'Returned From:',
      };

    case 'sale_return':
      return {
        docType,
        direction: 'OUTWARD_RETURN',
        title: 'CREDIT NOTE (SALE RETURN)',
        statutorySubtitle: '(Issued under Section 34 of CGST Act, 2017)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Credited To (Customer)',
        secondaryPartySectionLabel: 'Return Received At',
        billNumberLabel: 'Credit Note No',
        billDateLabel: 'Credit Note Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText:
          'Tax credit issued against returned goods referencing original outward tax invoice.',
        leftSignatureLabel: 'Customer Acknowledgment',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Credit Note Record — Adjusted Against Customer Ledger',
        thermalPrimaryPartyPrefix: 'Credited To:',
        thermalSecondaryPartyPrefix: 'Received At:',
      };

    case 'estimate':
      return {
        docType,
        direction: 'OUTWARD_NON_TAX',
        title: 'ESTIMATE / QUOTATION',
        statutorySubtitle: '(Not a Tax Invoice — For Reference Only)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Prepared For (Customer)',
        secondaryPartySectionLabel: 'Ship To',
        billNumberLabel: 'Estimate No',
        billDateLabel: 'Estimate Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText: 'This estimate is valid only as a quotation and is not a demand for tax.',
        leftSignatureLabel: 'Customer Acceptance',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Estimate Only — Prices Subject to Confirmation',
        thermalPrimaryPartyPrefix: 'For:',
        thermalSecondaryPartyPrefix: 'Ship To:',
      };

    case 'proforma':
      return {
        docType,
        direction: 'OUTWARD_NON_TAX',
        title: 'PROFORMA INVOICE',
        statutorySubtitle: '(Not a Tax Invoice — For Reference Only)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Prepared For (Customer)',
        secondaryPartySectionLabel: 'Ship To',
        billNumberLabel: 'Proforma No',
        billDateLabel: 'Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText: 'Preliminary commercial document — tax invoice will be issued on supply.',
        leftSignatureLabel: 'Customer Acceptance',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Proforma Invoice — Not Valid for GST ITC',
        thermalPrimaryPartyPrefix: 'For:',
        thermalSecondaryPartyPrefix: 'Ship To:',
      };

    case 'sale_order':
      return {
        docType,
        direction: 'OUTWARD_NON_TAX',
        title: 'SALE ORDER',
        statutorySubtitle: '(Not a Tax Invoice — Order Confirmation Only)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Prepared For (Customer)',
        secondaryPartySectionLabel: 'Deliver To',
        billNumberLabel: 'Order No',
        billDateLabel: 'Order Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText: 'Order confirmation subject to stock availability and agreed terms.',
        leftSignatureLabel: 'Customer Acceptance',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Sale Order Confirmation — Tax Invoice Issued on Dispatch',
        thermalPrimaryPartyPrefix: 'Order For:',
        thermalSecondaryPartyPrefix: 'Deliver To:',
      };

    case 'delivery_challan':
      return {
        docType,
        direction: 'OUTWARD_NON_TAX',
        title: 'DELIVERY CHALLAN',
        statutorySubtitle: '(Not a Tax Invoice — For Goods Movement Only)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Prepared For (Customer)',
        secondaryPartySectionLabel: 'Delivered To',
        billNumberLabel: 'Challan No',
        billDateLabel: 'Challan Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText: 'Goods dispatched for delivery / approval as detailed above.',
        leftSignatureLabel: 'Received In Good Condition',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Delivery Challan — Goods Movement Document',
        thermalPrimaryPartyPrefix: 'Deliver To:',
        thermalSecondaryPartyPrefix: 'From:',
      };

    case 'payment_in':
      return {
        docType,
        direction: 'RECEIPT',
        title: 'PAYMENT RECEIPT',
        statutorySubtitle: '(Payment Acknowledgment Voucher)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Received From (Payer / Customer)',
        secondaryPartySectionLabel: 'Received By',
        billNumberLabel: 'Receipt No',
        billDateLabel: 'Receipt Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: true,
        showReverseChargeRow: false,
        declarationText: 'Payment received subject to realization of cheque / bank transfer.',
        leftSignatureLabel: 'Payer Signature',
        rightSignatureLabel: 'Authorized Receiver Signatory',
        defaultFooterNote: 'Thank you for your payment.',
        thermalPrimaryPartyPrefix: 'Received From:',
        thermalSecondaryPartyPrefix: 'Received By:',
      };

    case 'payment_out':
      return {
        docType,
        direction: 'DISBURSEMENT',
        title: 'PAYMENT VOUCHER',
        statutorySubtitle: '(Internal Disbursement / Supplier Payout Record)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: true,
        primaryPartySectionLabel: 'Paid To (Supplier / Payee)',
        secondaryPartySectionLabel: 'Paid By',
        billNumberLabel: 'Voucher No',
        billDateLabel: 'Payment Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: false,
        showReverseChargeRow: false,
        declarationText: 'Payment disbursed and verified against supplier ledger / bills.',
        leftSignatureLabel: 'Payee Signature',
        rightSignatureLabel: 'Approved By',
        defaultFooterNote: 'Internal Accounting Record — Payment Voucher',
        thermalPrimaryPartyPrefix: 'Paid To:',
        thermalSecondaryPartyPrefix: 'Paid By:',
      };

    case 'expense':
      return {
        docType,
        direction: 'DISBURSEMENT',
        title: 'EXPENSE VOUCHER',
        statutorySubtitle: '(Internal Operating Expense Record)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: true,
        primaryPartySectionLabel: 'Paid To / Expense Head',
        secondaryPartySectionLabel: 'Recorded By',
        billNumberLabel: 'Voucher No',
        billDateLabel: 'Expense Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: false,
        showReverseChargeRow: false,
        declarationText: 'Operating expense incurred for business purposes and duly verified.',
        leftSignatureLabel: 'Prepared By',
        rightSignatureLabel: 'Approved By',
        defaultFooterNote: 'Internal Accounting Record — Expense Voucher',
        thermalPrimaryPartyPrefix: 'Paid To:',
        thermalSecondaryPartyPrefix: 'Recorded By:',
      };

    case 'eway_bill':
      return {
        docType,
        direction: 'OUTWARD_NON_TAX',
        title: 'E-WAY BILL (FORM GST EWB-01)',
        statutorySubtitle: '(Rule 138 of the Central Goods and Services Tax Rules, 2017)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'From (Consignor / Supplier)',
        secondaryPartySectionLabel: 'To (Consignee / Recipient)',
        billNumberLabel: 'Doc No',
        billDateLabel: 'Doc Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: false,
        showReverseChargeRow: false,
        declarationText: '',
        leftSignatureLabel: 'Consignor / Transporter',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Generated for Goods Movement under GST Rule 138',
        thermalPrimaryPartyPrefix: 'From:',
        thermalSecondaryPartyPrefix: 'To:',
      };

    case 'report':
      return {
        docType,
        direction: 'REPORT',
        title: 'REPORT',
        statutorySubtitle: '(Generated by BGS Billing Software — Internal / CA Copy)',
        showCopyCheckboxes: false,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Account Of',
        secondaryPartySectionLabel: 'Prepared By',
        billNumberLabel: 'Ref',
        billDateLabel: 'Date',
        allowYouSaved: false,
        allowUpiQr: false,
        allowThankYouFooter: false,
        allowTermsAndConditions: false,
        showReverseChargeRow: false,
        declarationText: '',
        leftSignatureLabel: 'Prepared By',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Generated by BGS Billing Software — Internal / CA Audit Copy',
        thermalPrimaryPartyPrefix: 'Account:',
        thermalSecondaryPartyPrefix: 'Store:',
      };

    case 'pos_sale':
    case 'sale_invoice':
    default: {
      const billOfSupply = isComp || isZero;
      return {
        docType: docType === 'pos_sale' ? 'pos_sale' : 'sale_invoice',
        direction: 'OUTWARD',
        title: billOfSupply ? 'BILL OF SUPPLY' : 'TAX INVOICE',
        statutorySubtitle: billOfSupply
          ? '(Bill of Supply under Section 31(3)(c) of CGST Act, 2017)'
          : '(Issued under Section 31 & Rule 46 of CGST Act, 2017)',
        showCopyCheckboxes: !billOfSupply,
        isInwardPartyOrder: false,
        primaryPartySectionLabel: 'Detail of Receiver (Billed To)',
        secondaryPartySectionLabel: 'Detail of Consignee (Shipped To)',
        billNumberLabel: 'Invoice No',
        billDateLabel: 'Invoice Date',
        allowYouSaved: true,
        allowUpiQr: true,
        allowThankYouFooter: true,
        allowTermsAndConditions: true,
        showReverseChargeRow: true,
        declarationText:
          'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
        leftSignatureLabel: 'Customer Signature',
        rightSignatureLabel: 'Authorized Signatory',
        defaultFooterNote: 'Note: Keep this bill safe.',
        thermalPrimaryPartyPrefix: 'Bill To:',
        thermalSecondaryPartyPrefix: 'Ship To:',
      };
    }
  }
}
