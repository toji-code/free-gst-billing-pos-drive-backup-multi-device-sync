import {
  CopyTypeKey,
  INVOICE_COPY_META,
  NormalizedPrintDocument,
  NormalizedTemplateLineItem,
  REGULAR_TYPOGRAPHY,
  basePrintCss,
  displayUnitPrice,
  escapeHtml,
  fmtMoney,
  fmtNum,
  renderResponsiveQrBlock,
} from '../helpers';
import { CanonicalRegularTemplateId } from '../types';

export { REGULAR_TYPOGRAPHY, displayUnitPrice };

export function dec(doc: NormalizedPrintDocument): number {
  return doc.flags?.showDecimal === false ? 0 : 2;
}

export function money(doc: NormalizedPrintDocument, n: number): string {
  return fmtMoney(n, '₹', dec(doc));
}

export function num(doc: NormalizedPrintDocument, n: number): string {
  return fmtNum(n, dec(doc));
}

export function qtyStr(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  const base = doc.flags.showUnit && it.unit ? `${it.qty} ${escapeHtml(it.unit)}` : String(it.qty);
  const free = Number(it.freeQty || 0);
  return free > 0 ? `${base} (+${free} Free)` : base;
}

export function itemTaxSplit(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): {
  cgst: number;
  sgst: number;
  utgst: number;
  igst: number;
  halfRate: number;
} {
  if (doc.isComposition) {
    return { cgst: 0, sgst: 0, utgst: 0, igst: 0, halfRate: 0 };
  }
  const halfRate = Math.round((it.taxRate / 2) * 100) / 100;
  if (doc.isInterState) {
    return { cgst: 0, sgst: 0, utgst: 0, igst: it.igstAmt ?? it.taxAmt, halfRate: 0 };
  }
  if (it.cgstAmt != null && (it.sgstAmt != null || it.utgstAmt != null)) {
    return {
      cgst: it.cgstAmt,
      sgst: doc.isUtgst ? 0 : (it.sgstAmt ?? 0),
      utgst: doc.isUtgst ? (it.utgstAmt ?? 0) : 0,
      igst: 0,
      halfRate,
    };
  }
  const cgst = Math.round((it.taxAmt / 2) * 100) / 100;
  const second = Math.round((it.taxAmt - cgst) * 100) / 100;
  return {
    cgst,
    sgst: doc.isUtgst ? 0 : second,
    utgst: doc.isUtgst ? second : 0,
    igst: 0,
    halfRate,
  };
}

export interface PartyRoleBlocks {
  primaryTitle: string;
  primaryName: string;
  primaryAddress: string;
  primaryPhone: string;
  primaryEmail: string;
  primaryGstin: string;
  primaryState: string;
  primaryStateCode: string;
  secondaryTitle: string;
  secondaryName: string;
  secondaryAddress: string;
  secondaryPhone: string;
  secondaryGstin: string;
  secondaryState: string;
  secondaryStateCode: string;
}

/**
 * Resolves exact "From Whom -> To Whom" party role blocks from doc.semantics.
 * On inward docs (purchase_bill, purchase_order, purchase_return, etc.):
 *   Left / Primary   = Supplier / Vendor (`doc.party*`)
 *   Right / Secondary = Our Company (`doc.company*`)
 */
export function partyRoleBlocks(doc: NormalizedPrintDocument): PartyRoleBlocks {
  const s = doc.semantics;
  if (s?.isInwardPartyOrder) {
    return {
      primaryTitle: s.primaryPartySectionLabel,
      primaryName: doc.partyName,
      primaryAddress: doc.partyAddress,
      primaryPhone: doc.partyPhone,
      primaryEmail: doc.partyEmail,
      primaryGstin: doc.partyGstin,
      primaryState: doc.partyState || doc.placeOfSupply,
      primaryStateCode: doc.partyStateCode || doc.placeOfSupplyCode,
      secondaryTitle: s.secondaryPartySectionLabel,
      secondaryName: doc.companyName,
      secondaryAddress: doc.companyAddress,
      secondaryPhone: doc.companyPhone,
      secondaryGstin: doc.companyGstin,
      secondaryState: doc.companyState,
      secondaryStateCode: doc.companyStateCode,
    };
  }
  return {
    primaryTitle: s?.primaryPartySectionLabel || 'Detail of Receiver (Billed To)',
    primaryName: doc.partyName,
    primaryAddress: doc.partyAddress,
    primaryPhone: doc.partyPhone,
    primaryEmail: doc.partyEmail,
    primaryGstin: doc.partyGstin,
    primaryState: doc.partyState || doc.placeOfSupply,
    primaryStateCode: doc.partyStateCode || doc.placeOfSupplyCode,
    secondaryTitle: s?.secondaryPartySectionLabel || 'Detail of Consignee (Shipped To)',
    secondaryName: doc.shipToName || doc.partyName,
    secondaryAddress: doc.shipToAddress || doc.partyAddress,
    secondaryPhone: doc.partyPhone,
    secondaryGstin: doc.shipToGstin || doc.partyGstin,
    secondaryState: doc.shipToState || doc.partyState || doc.placeOfSupply,
    secondaryStateCode: doc.shipToStateCode || doc.partyStateCode || doc.placeOfSupplyCode,
  };
}

export function roundOffRowHtml(
  doc: NormalizedPrintDocument,
  rowStyle = `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`
): string {
  if (!doc.roundOff || Math.abs(doc.roundOff) < 0.01) return '';
  const sign = doc.roundOff > 0 ? '+' : '-';
  return `<div data-testid="round-off-row" style="${rowStyle}"><span>Round Off</span><span class="num">${sign}${money(doc, Math.abs(doc.roundOff))}</span></div>`;
}

export function logoHtml(doc: NormalizedPrintDocument, size = 44): string {
  if (doc.companyLogoUrl) {
    return `<img src="${escapeHtml(doc.companyLogoUrl)}" alt="Logo" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:4px;display:block;" />`;
  }
  return '';
}

/**
 * Exact standardized 5-line shop header order across ALL 11 Regular templates:
 * 1. Company Name (bold uppercase) -> 2. Shop Address -> 3. Phone -> 4. Email -> 5. GSTIN.
 * Zero PAN card lines anywhere.
 */
export function companyIdentityHtml(
  doc: NormalizedPrintDocument,
  accent: string,
  _titleSize?: string,
  inverted = false
): string {
  const textCol = inverted ? '#e2e8f0' : '#334155';
  const nameCol = inverted ? '#ffffff' : accent;
  return `<div class="shop-header" style="min-height:68px;padding:12px 14px 10px 14px;display:flex;flex-direction:column;gap:2px;justify-content:center;">
    ${doc.flags.showCompanyName ? `<div style="font-size:${REGULAR_TYPOGRAPHY.shopName};font-weight:700;color:${escapeHtml(nameCol)};line-height:${REGULAR_TYPOGRAPHY.shopNameLineHeight};text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>` : ''}
    ${doc.flags.showCompanyAddress && doc.companyAddress ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:${textCol};line-height:1.3;">${escapeHtml(doc.companyAddress)}</div>` : ''}
    ${doc.flags.showCompanyPhone && doc.companyPhone ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:${textCol};line-height:1.3;">Ph: ${escapeHtml(doc.companyPhone)}</div>` : ''}
    ${doc.flags.showCompanyEmail !== false && doc.companyEmail ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:${textCol};line-height:1.3;overflow-wrap:anywhere;">Email: ${escapeHtml(doc.companyEmail)}</div>` : ''}
    ${doc.flags.showCompanyGstin && doc.companyGstin ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:${textCol};line-height:1.3;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
  </div>`;
}

export function bankLinesHtml(doc: NormalizedPrintDocument): string {
  const parts: string[] = [];
  if (doc.bankHolder) parts.push(`<div><b>A/C Holder:</b> ${escapeHtml(doc.bankHolder)}</div>`);
  if (doc.bankName) parts.push(`<div><b>Bank Name:</b> ${escapeHtml(doc.bankName)}${doc.bankBranch ? ` (${escapeHtml(doc.bankBranch)})` : ''}</div>`);
  if (doc.bankAccountNo) parts.push(`<div><b>Account No:</b> ${escapeHtml(doc.bankAccountNo)}</div>`);
  if (doc.bankIfsc) parts.push(`<div><b>IFSC Code:</b> ${escapeHtml(doc.bankIfsc)}</div>`);
  if (doc.upiId && !doc.isPurchaseDoc && doc.flags?.showUpiQr !== false) parts.push(`<div><b>UPI ID:</b> ${escapeHtml(doc.upiId)}</div>`);
  return parts.join('');
}

export function complianceNoticesHtml(doc: NormalizedPrintDocument): string {
  const notices: string[] = [];
  if (doc.isComposition && doc.compositionNotice) {
    notices.push(`<div data-testid="composition-notice" style="background:#fef3c7;border:1px solid #f59e0b;color:#92400e;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;padding:3px 7px;text-align:center;">${escapeHtml(doc.compositionNotice)}</div>`);
  }
  if (doc.reverseCharge && doc.reverseChargeNotice) {
    notices.push(`<div data-testid="rcm-notice" style="background:#fee2e2;border:1px solid #ef4444;color:#991b1b;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;padding:2px 7px;text-align:center;">${escapeHtml(doc.reverseChargeNotice)}</div>`);
  }
  return notices.join('');
}

export function originalInvoiceRefHtml(doc: NormalizedPrintDocument): string {
  if (!doc.originalInvoiceNo) return '';
  return `<div><b>Orig. Inv No:</b> ${escapeHtml(doc.originalInvoiceNo)}${doc.originalInvoiceDate ? ` (${escapeHtml(doc.originalInvoiceDate)})` : ''}</div>`;
}

export function youSavedBarHtml(doc: NormalizedPrintDocument, accent: string): string {
  if (!doc.flags.showYouSaved || !doc.semantics?.allowYouSaved || doc.isPurchaseDoc || doc.totalSaved <= 0.01) return '';
  return `<div class="no-break" style="margin:4px 0;padding:3px 8px;border:1px dashed ${escapeHtml(accent)};color:${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.youSaved};font-weight:700;text-align:center;">*** YOU SAVED ${money(doc, doc.totalSaved)} ***</div>`;
}

export function footerNoteAndGreetingHtml(doc: NormalizedPrintDocument, accent: string): string {
  const note =
    doc.flags.showFooterNote && doc.footerNote
      ? `<div style="font-size:${REGULAR_TYPOGRAPHY.footer};color:#334155;margin-top:3px;">${escapeHtml(doc.footerNote)}</div>`
      : '';
  const greet =
    doc.semantics?.allowThankYouFooter && doc.flags.showGreeting && doc.greetingText
      ? `<div style="font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;color:${escapeHtml(accent)};text-align:center;margin-top:4px;">${escapeHtml(doc.greetingText)}</div>`
      : '';
  return `${note}${greet}`;
}

export function termsBlockHtml(
  doc: NormalizedPrintDocument,
  accent?: string,
  opts?: { borderTop?: string; title?: string; headerBorderBottom?: string }
): string {
  if (!doc.flags.showTermsAndConditions || !doc.semantics?.allowTermsAndConditions || !doc.terms) return '';
  const title = opts?.title || 'Terms &amp; Conditions';
  const titleStyle = [
    'font-weight:800',
    accent ? `color:${escapeHtml(accent)}` : '',
    opts?.headerBorderBottom ? `border-bottom:${opts.headerBorderBottom};margin-bottom:2px` : '',
  ]
    .filter(Boolean)
    .join(';');
  const wrapStyle = opts?.borderTop
    ? `border-top:${opts.borderTop};padding-top:3px;margin-top:4px;`
    : 'margin-top:3px;';
  return `<div data-testid="terms-block" style="${wrapStyle}"><div style="${titleStyle}">${title}</div><div style="font-size:${REGULAR_TYPOGRAPHY.footer};white-space:pre-line;line-height:1.3;">${escapeHtml(doc.terms)}</div></div>`;
}

export function sigHtml(doc: NormalizedPrintDocument, opts?: { center?: boolean; watermark?: boolean }): string {
  const align = opts?.center ? 'center' : 'right';
  const imgMargin = opts?.center ? '0 auto' : '0 0 0 auto';
  const label = doc.signatureLabel || doc.semantics?.rightSignatureLabel || 'Authorized Signatory';
  return `<div style="text-align:${align};position:relative;">
    ${opts?.watermark ? `<div style="font-size:${REGULAR_TYPOGRAPHY.footer};color:#94a3b8;font-style:italic;transform:rotate(-8deg);margin:2px 0;opacity:0.85;">This is a computer generated document no signature required.</div>` : ''}
    ${doc.flags.showCompanyName ? `<div style="font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;color:#0f172a;margin-bottom:3px;">For ${escapeHtml(doc.companyName)}</div>` : ''}
    ${doc.signatureUrl ? `<img src="${escapeHtml(doc.signatureUrl)}" alt="Sign" style="max-height:34px;max-width:120px;object-fit:contain;margin:${imgMargin};display:block;" />` : `<div style="height:${opts?.watermark ? '14px' : '26px'};"></div>`}
    <div style="font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;border-top:1px solid #64748b;display:inline-block;padding-top:2px;min-width:110px;">${escapeHtml(label)}</div>
  </div>`;
}

export function customerSigHtml(doc: NormalizedPrintDocument): string {
  if (!doc.flags.showCustomerSignature) return '';
  const lbl = doc.semantics?.leftSignatureLabel || 'Customer Signature';
  return `<div style="margin-top:10px;border-top:1px solid #94a3b8;padding-top:2px;font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;min-width:130px;display:inline-block;">${escapeHtml(lbl)}</div>`;
}

export function copyBannerLabelHtml(doc: NormalizedPrintDocument, style = ''): string {
  if (!doc.semantics?.showCopyCheckboxes) return '';
  if (!doc.flags.showCopyCheckboxes && !doc.forceShowCopyLabel) return '';
  if (!doc.copyLabel) return '';
  return `<span data-testid="copy-banner-label"${style ? ` style="${style}"` : ''}>${escapeHtml(doc.copyLabel)}</span>`;
}

export function copyCheckboxesHtml(
  doc: NormalizedPrintDocument,
  border = '#334155',
  copyTypeOverride?: CopyTypeKey
): string {
  if ((!doc.flags.showCopyCheckboxes && !doc.forceShowCopyLabel) || !doc.semantics?.showCopyCheckboxes) return '';
  const activeCopy: CopyTypeKey = copyTypeOverride || doc.copyType || 'ORIGINAL';
  const activeIdx = INVOICE_COPY_META[activeCopy]?.index ?? 0;
  const labels = ['Original', 'Duplicate', 'Triplicate', 'Extra OC'];
  return `<table data-testid="copy-checkboxes" data-active-copy="${activeCopy}" style="width:120px;font-size:${REGULAR_TYPOGRAPHY.meta};border-collapse:collapse;">
    ${labels
      .map(
        (lbl, idx) => `<tr>
          <td style="border:1px solid ${escapeHtml(border)};padding:2px 5px;font-weight:700;">${lbl}</td>
          <td style="border:1px solid ${escapeHtml(border)};width:18px;text-align:center;">${idx === activeIdx ? '■' : '&nbsp;'}</td>
        </tr>`
      )
      .join('')}
  </table>`;
}

export function qrBlockHtml(doc: NormalizedPrintDocument, sizePx = 76, boxed = false, label = 'Pay using UPI'): string {
  return renderResponsiveQrBlock(doc, { sizePx, boxed, label });
}

export function amountInWordsHtml(doc: NormalizedPrintDocument, label = 'Amount in Words'): string {
  if (!doc.flags.showAmountInWords) return '';
  return `<div><b>${escapeHtml(label)}:</b> ${escapeHtml(doc.amountInWords)}</div>`;
}

export function taxInWordsHtml(doc: NormalizedPrintDocument, label = 'Tax Amount (in words)'): string {
  if (doc.isComposition || !doc.flags.showTaxBreakup || !doc.flags.showTaxInWords) return '';
  return `<div style="margin-top:2px;"><b>${escapeHtml(label)}:</b> ${escapeHtml(doc.taxInWords)}</div>`;
}

export function previousBalanceRowsHtml(doc: NormalizedPrintDocument, rowStyle = ''): string {
  if (!doc.flags.showPreviousBalance || (Math.abs(doc.previousBalance) < 0.01 && Math.abs(doc.currentBalance) < 0.01)) {
    return '';
  }
  return `
    <div style="display:flex;justify-content:space-between;${rowStyle}"><span>Previous Balance</span><span>${money(doc, doc.previousBalance)}</span></div>
    <div style="display:flex;justify-content:space-between;font-weight:700;${rowStyle}"><span>Current Balance</span><span>${money(doc, doc.currentBalance)}</span></div>
  `;
}

export function renderRegularItemThumb(it: NormalizedTemplateLineItem): string {
  if (it.imageUrl) {
    return `<img src="${escapeHtml(it.imageUrl)}" alt="" style="width:36px;height:36px;object-fit:cover;border:1px solid #cbd5e1;border-radius:3px;flex-shrink:0;" />`;
  }
  return `<div style="width:36px;height:36px;border:1px dashed #94a3b8;border-radius:3px;background:#f8fafc;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
  </div>`;
}

export function renderFillerRow(
  colCount: number,
  cellStyle: string,
  itemCount: number,
  threshold = 14
): string {
  if (itemCount >= threshold || colCount <= 0) return '';
  return `<tr class="filler-row">${Array.from({ length: colCount })
    .map(() => `<td style="${cellStyle}">&nbsp;</td>`)
    .join('')}</tr>`;
}

export function itemMrpSubHtml(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  if (!doc.flags.showMrp || !it.mrp || it.mrp <= 0) return '';
  return `<span style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;font-weight:500;">MRP: ${num(doc, it.mrp)}</span>`;
}

export function wrapRegularDoc(
  templateId: CanonicalRegularTemplateId,
  doc: NormalizedPrintDocument,
  bodyInner: string,
  defaultPaper: 'A4' | 'A5' = 'A4',
  bodyStyle = ''
): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || defaultPaper, doc.orientation || 'portrait')}</style></head>
  <body data-template="${templateId}" style="${bodyStyle}"><div class="invoice-sheet">${bodyInner}</div></body></html>`;
}

export function taxSummaryLinesHtml(
  doc: NormalizedPrintDocument,
  rowStyle = `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #e2e8f0;font-size:${REGULAR_TYPOGRAPHY.taxSummary};`
): string {
  if (doc.isComposition || !doc.flags.showTaxBreakup) return '';
  const parts: string[] = [];
  if (doc.isInterState) {
    parts.push(`<div style="${rowStyle}"><span>Add : IGST</span><span class="num">${money(doc, doc.hsnMatrix.totalIgst)}</span></div>`);
  } else {
    parts.push(`<div style="${rowStyle}"><span>Add : CGST</span><span class="num">${money(doc, doc.hsnMatrix.totalCgst)}</span></div>`);
    parts.push(`<div style="${rowStyle}"><span>Add : ${doc.isUtgst ? 'UTGST' : 'SGST'}</span><span class="num">${money(doc, doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst)}</span></div>`);
  }
  if (doc.flags.showCess && doc.cessTotal > 0.001) {
    parts.push(`<div style="${rowStyle}"><span>Add : Cess</span><span class="num">${money(doc, doc.cessTotal)}</span></div>`);
  }
  return parts.join('');
}

export function extraChargesSummaryHtml(
  doc: NormalizedPrintDocument,
  rowStyle = `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #e2e8f0;font-size:${REGULAR_TYPOGRAPHY.taxSummary};`
): string {
  if (!doc.flags.showExtraCharges || doc.extraCharges <= 0.001) return '';
  const b = doc.extraChargesBreakdown;
  const rows: string[] = [];
  if (b.freight > 0.001) rows.push(`<div style="${rowStyle}"><span>Freight Charges</span><span class="num">${money(doc, b.freight)}</span></div>`);
  if (b.insurance > 0.001) rows.push(`<div style="${rowStyle}"><span>Insurance</span><span class="num">${money(doc, b.insurance)}</span></div>`);
  if (b.packing > 0.001) rows.push(`<div style="${rowStyle}"><span>Packing &amp; Forwarding</span><span class="num">${money(doc, b.packing)}</span></div>`);
  if (b.other > 0.001) rows.push(`<div style="${rowStyle}"><span>Other Charges</span><span class="num">${money(doc, b.other)}</span></div>`);
  return rows.join('');
}
