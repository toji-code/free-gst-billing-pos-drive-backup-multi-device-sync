import {
  NormalizedPrintDocument,
  NormalizedTemplateLineItem,
  THERMAL_FONT_FAMILY,
  THERMAL_FONT_FAMILY_MONO,
  displayUnitPrice,
  escapeHtml,
  fmtMoney,
  fmtNum,
  getThermalTypography,
  renderResponsiveQrBlock,
} from '../helpers';
import { CanonicalThermalTemplateId } from '../types';

function dec(doc: NormalizedPrintDocument): number {
  return doc.flags?.showDecimal === false ? 0 : 2;
}

function money(doc: NormalizedPrintDocument, n: number): string {
  return fmtMoney(n, '₹', dec(doc));
}

function num(doc: NormalizedPrintDocument, n: number): string {
  return fmtNum(n, dec(doc));
}

function thermalCss(widthMm: number, font = THERMAL_FONT_FAMILY): string {
  const t = getThermalTypography(widthMm);
  return `
    html, body, * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @page { size: ${widthMm}mm auto; margin: 0 !important; }
    body {
      width: ${widthMm}mm;
      margin: 0 auto;
      padding: 1.5mm 2mm 2mm;
      font-family: ${font};
      font-size: ${t.body};
      font-weight: 500;
      line-height: ${t.bodyLineHeight};
      color: #000000;
      background: #ffffff;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: none;
    }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th { font-size: ${t.tableHeader}; font-weight: 700; padding: 3px 2px; line-height: 1.25; }
    td { font-size: ${t.body}; padding: 3px 2px; vertical-align: top; word-break: break-word; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ctr { text-align: center; }
    .dash { border-top: 1px dashed #000000; margin: 4px 0; }
    .dot { border-top: 1px dotted #000000; margin: 4px 0; }
    .solid { border-top: 1.5px solid #000000; margin: 4px 0; }
  `;
}

/**
 * Exact standardized 5-line shop header order across ALL 7 Thermal templates:
 * 1. Company Name (bold uppercase) -> 2. Shop Address -> 3. Phone -> 4. Email -> 5. GSTIN.
 * Zero PAN card lines anywhere.
 */
function shopHeaderHtml(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const lines: string[] = [];
  if (doc.flags.showCompanyName && doc.companyName) {
    lines.push(
      `<div style="font-size:${t.shopName};font-weight:700;line-height:${t.shopNameLineHeight};text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>`
    );
  }
  if (doc.flags.showCompanyAddress && doc.companyAddress) {
    lines.push(
      `<div style="font-size:${t.taxSummary};font-weight:500;line-height:1.28;">${escapeHtml(doc.companyAddress)}</div>`
    );
  }
  if (doc.flags.showCompanyPhone && doc.companyPhone) {
    lines.push(
      `<div style="font-size:${t.taxSummary};font-weight:500;line-height:1.28;">Ph: ${escapeHtml(doc.companyPhone)}</div>`
    );
  }
  if (doc.flags.showCompanyEmail !== false && doc.companyEmail) {
    lines.push(
      `<div style="font-size:${t.taxSummary};font-weight:500;line-height:1.28;overflow-wrap:anywhere;">Email: ${escapeHtml(doc.companyEmail)}</div>`
    );
  }
  if (doc.flags.showCompanyGstin && doc.companyGstin) {
    lines.push(
      `<div style="font-size:${t.taxSummary};font-weight:600;line-height:1.28;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>`
    );
  }
  if (!lines.length) return '';
  return `<div class="shop-header" style="padding:8px 6px 8px 6px;display:flex;flex-direction:column;gap:2px;">${lines.join('')}</div>`;
}

function thermalNoticesHtml(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const parts: string[] = [];
  if (doc.isComposition && doc.compositionNotice) {
    parts.push(`<div data-testid="composition-notice" style="font-size:${t.meta};font-weight:700;text-align:center;border:1px dashed #000;padding:2px 3px;margin:3px 0;">${escapeHtml(doc.compositionNotice)}</div>`);
  }
  if (doc.reverseCharge && doc.reverseChargeNotice) {
    parts.push(`<div data-testid="rcm-notice" style="font-size:${t.meta};font-weight:700;text-align:center;border:1px solid #000;padding:2px 3px;margin:3px 0;">${escapeHtml(doc.reverseChargeNotice)}</div>`);
  }
  if (doc.originalInvoiceNo) {
    parts.push(`<div style="font-size:${t.meta};text-align:center;">Orig. Inv: ${escapeHtml(doc.originalInvoiceNo)}${doc.originalInvoiceDate ? ` (${escapeHtml(doc.originalInvoiceDate)})` : ''}</div>`);
  }
  return parts.join('');
}

function itemLabel(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  return doc.flags.showItemSNo ? `${it.index}. ${escapeHtml(it.name)}` : escapeHtml(it.name);
}

function itemSubMeta(
  doc: NormalizedPrintDocument,
  it: NormalizedTemplateLineItem,
  opts?: { showGstRate?: boolean; showRate?: boolean; hideMrp?: boolean }
): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const parts: string[] = [];
  if (opts?.showRate) {
    parts.push(`Price: ${num(doc, displayUnitPrice(doc, it))}`);
  }
  if (!opts?.hideMrp && doc.flags.showMrp && it.mrp > 0) {
    parts.push(`<b style="font-weight:700;">MRP: ${num(doc, it.mrp)}</b>`);
  }
  if (doc.flags.showDiscount && it.discountAmt > 0.001) {
    parts.push(`Disc: -${num(doc, it.discountAmt)}`);
  }
  if (doc.flags.showHsn && it.hsn) {
    parts.push(`HSN: ${escapeHtml(it.hsn)}`);
  }
  if (opts?.showGstRate && !doc.isComposition && doc.flags.showTaxBreakup && it.taxRate > 0) {
    parts.push(`GST ${it.taxRate}%`);
  }
  return parts.length
    ? `<div style="font-size:${t.meta};color:#000;font-weight:500;line-height:1.25;">${parts.join(' • ')}</div>`
    : '';
}

function thermalCustomerHtml(doc: NormalizedPrintDocument, compact = false): string {
  const t = getThermalTypography(doc.paperWidthMm);
  if (!doc.flags.showCustomerDetails || !doc.partyName) return '';
  if (compact) {
    return `<span>${doc.semantics.isInwardPartyOrder ? `${escapeHtml(doc.semantics.thermalPrimaryPartyPrefix)} ` : ''}${escapeHtml(doc.partyName)}</span>`;
  }
  return `<div style="font-size:${t.meta};margin:2px 0;line-height:1.3;">
    <div><b>${escapeHtml(doc.semantics.thermalPrimaryPartyPrefix)}</b> ${escapeHtml(doc.partyName)}</div>
    ${doc.partyPhone ? `<div>Ph: ${escapeHtml(doc.partyPhone)}</div>` : ''}
    ${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
    ${doc.partyAddress ? `<div>${escapeHtml(doc.partyAddress)}</div>` : ''}
    ${doc.semantics.isInwardPartyOrder && doc.companyName ? `<div style="margin-top:2px;"><b>${escapeHtml(doc.semantics.thermalSecondaryPartyPrefix)}</b> ${escapeHtml(doc.companyName)}</div>` : ''}
  </div>`;
}

function qtyWithUnit(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  return doc.flags.showUnit && it.unit ? `${it.qty} ${escapeHtml(it.unit)}` : String(it.qty);
}

function taxBreakupRows(doc: NormalizedPrintDocument, styleOverride = '', labelJoin = ''): string {
  if (doc.isComposition || !doc.flags.showTaxBreakup) return '';
  const t = getThermalTypography(doc.paperWidthMm);
  const style = styleOverride || `font-size:${t.taxSummary};`;
  const rows = doc.slabSummary
    .filter((s) => doc.flags.showCess || s.label !== 'Cess')
    .map((s) => {
      const label = labelJoin ? s.label.replace('@', labelJoin) : s.label;
      return `<div style="display:flex;justify-content:space-between;${style}"><span>${escapeHtml(label)}</span><span class="num">${num(doc, s.amount)}</span></div>`;
    });
  if (doc.hsnMatrix.totalTax > 0.001) {
    rows.push(`<div style="display:flex;justify-content:space-between;font-weight:700;${style}"><span>Total GST</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>`);
  }
  return rows.join('');
}

function totalQtyRow(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  if (!doc.flags.showTotalQty) return '';
  return `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Total Items / Qty</span><span class="num">${doc.items.length} / ${doc.totalQty}</span></div>`;
}

function paymentModeRow(doc: NormalizedPrintDocument): string {
  if (!doc.flags.showPaymentMode || !doc.paymentMode) return '';
  return `<span>Mode: <b>${escapeHtml(doc.paymentMode)}</b></span>`;
}

function youSavedHtml(doc: NormalizedPrintDocument, variant: 'dashed' | 'solid' | 'card' = 'dashed'): string {
  const t = getThermalTypography(doc.paperWidthMm);
  if (!doc.flags.showYouSaved || !doc.semantics?.allowYouSaved || doc.isPurchaseDoc || doc.totalSaved <= 0.01) return '';
  if (variant === 'solid') {
    return `<div style="background:#000;color:#fff;text-align:center;font-weight:700;font-size:${t.youSaved};padding:2px 4px;margin-top:4px;">YOU SAVED ${money(doc, doc.totalSaved)}</div>`;
  }
  if (variant === 'card') {
    return `<div class="ctr" style="border:1px solid #000;border-radius:4px;padding:2px 4px;margin-top:3px;font-size:${t.youSaved};font-weight:700;">Total Savings: ${money(doc, doc.totalSaved)}</div>`;
  }
  return `<div class="ctr" style="border:1px dashed #000;padding:2px 4px;margin-top:4px;font-weight:700;font-size:${t.youSaved};">*** YOU SAVED ${money(doc, doc.totalSaved)} ***</div>`;
}

function amountInWordsThermalHtml(doc: NormalizedPrintDocument): string {
  if (!doc.flags.showAmountInWords || doc.grandTotal <= 0) return '';
  const t = getThermalTypography(doc.paperWidthMm);
  return `<div data-testid="amount-in-words" style="text-align:center;font-size:${t.footer};font-weight:600;margin:3px 0;line-height:1.25;">${escapeHtml(doc.amountInWords)}</div>`;
}

function thermalTermsHtml(doc: NormalizedPrintDocument): string {
  if (!doc.flags.showTermsAndConditions || !doc.semantics?.allowTermsAndConditions || !doc.terms) return '';
  const lines = doc.terms.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const t = getThermalTypography(doc.paperWidthMm);
  return `<div data-testid="terms-block" style="font-size:${t.footer};margin-top:5px;border-top:1px dashed #000;padding-top:3px;text-align:left;"><b>Terms &amp; Conditions</b><div style="white-space:pre-line;line-height:1.3;">${lines.map((ln) => `<div>${escapeHtml(ln)}</div>`).join('')}</div></div>`;
}

function footerBlock(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const qr = renderResponsiveQrBlock(doc, {
    sizePx: Math.min(96, Math.round(doc.paperWidthMm * 1.4)),
    label: 'Scan & Pay UPI',
    boxed: true,
  });
  const terms = thermalTermsHtml(doc);
  const note =
    doc.flags.showFooterNote && doc.footerNote
      ? `<div style="text-align:center;font-size:${t.footer};margin-top:3px;">${escapeHtml(doc.footerNote)}</div>`
      : '';
  const greet =
    doc.semantics?.allowThankYouFooter && doc.flags.showGreeting && doc.greetingText
      ? `<div style="text-align:center;font-weight:700;font-size:${t.footer};margin-top:3px;">${escapeHtml(doc.greetingText)}</div>`
      : '';
  return `${qr ? `<div style="text-align:center;margin:5px 0;">${qr}</div>` : ''}${terms}${note}${greet}`;
}

/** 1. Default Kirana / Retail 4-Col Detailed GST Slip */
function renderDetailedGst(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showGstRate: true })}</td>
        <td class="ctr">${qtyWithUnit(doc, it)}</td>
        <td class="num">${num(doc, displayUnitPrice(doc, it))}</td>
        <td class="num"><b>${num(doc, it.total)}</b></td>
      </tr>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_detailed">
    <div class="ctr">${shopHeaderHtml(doc)}</div>
    ${thermalNoticesHtml(doc)}
    <div class="dash"></div>
    <div class="ctr" style="font-size:${t.docTitle};font-weight:700;margin-bottom:2px;">${escapeHtml(doc.docTitle)}</div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span><b>Bill:</b> ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};">${thermalCustomerHtml(doc, true) || '<span></span>'}${paymentModeRow(doc)}</div>
    ${doc.flags.showCustomerDetails && (doc.partyPhone || doc.partyGstin || doc.partyAddress) ? `<div style="font-size:${t.meta};">${[doc.partyAddress, doc.partyPhone ? `Ph: ${doc.partyPhone}` : '', doc.partyGstin ? `GSTIN: ${doc.partyGstin}` : ''].filter(Boolean).map(escapeHtml).join(' • ')}</div>` : ''}
    <div class="dash"></div>
    <table><colgroup><col style="width:44%;" /><col style="width:16%;" /><col style="width:19%;" /><col style="width:21%;" /></colgroup><thead><tr style="border-bottom:1px solid #000;"><th style="text-align:left;">Item</th><th>Qty</th><th class="num">Price</th><th class="num">Amt</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="dash"></div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Total Discount</span><span class="num">-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc)}
    <div style="display:flex;justify-content:space-between;font-size:${t.grandTotal};font-weight:700;border-top:1px solid #000;padding-top:2px;"><span>TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
    ${amountInWordsThermalHtml(doc)}
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Received: ${money(doc, doc.receivedAmount)}</span><span>Due: ${money(doc, doc.balanceAmount)}</span></div>
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 2. Express POS Slip (3-Col + Cash Tendered + Change Return + E & O.E.) */
function renderCompact(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const showCash = Boolean(doc.flags.showCashTendered);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_compact">
    <div class="ctr">
      ${shopHeaderHtml(doc)}
      <div style="font-size:${t.docTitle};font-weight:700;margin-top:2px;">Retail Invoice</div>
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="font-size:${t.meta};margin:3px 0;">
      <div>Date : ${escapeHtml(doc.date)}${doc.time ? `, ${escapeHtml(doc.time)}` : ''}</div>
      ${thermalCustomerHtml(doc)}
      <div>Bill No: ${escapeHtml(doc.invoiceNo)}</div>
      ${doc.flags.showPaymentMode && doc.paymentMode ? `<div>Payment Mode: ${escapeHtml(doc.paymentMode)}</div>` : ''}
    </div>
    <div class="dot"></div>
    <table><colgroup><col style="width:52%;" /><col style="width:22%;" /><col style="width:26%;" /></colgroup><thead><tr><th style="text-align:left;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showRate: true, showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dot"></div>
    ${doc.flags.showTotalQty ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};font-weight:700;"><span>Sub Total</span><span>${doc.totalQty}</span><span class="num">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>` : ''}
    ${doc.flags.showDiscount && doc.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>(-) Discount</span><span class="num">${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc, `font-size:${t.taxSummary};`, ' @ ')}
    <div class="dot"></div>
    <div style="display:flex;justify-content:space-between;font-size:${t.grandTotal};font-weight:700;"><span>TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
    ${amountInWordsThermalHtml(doc)}
    <div class="dot"></div>
    ${showCash ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Cash :</span><span class="num">${money(doc, doc.receivedAmount)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Cash tendered:</span><span class="num">${money(doc, doc.cashTendered)}</span></div>
    ${doc.changeReturn > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Change return:</span><span class="num">${money(doc, doc.changeReturn)}</span></div>` : ''}` : ''}
    ${youSavedHtml(doc, 'dashed')}
    <div style="text-align:right;font-size:${t.meta};font-weight:700;margin-top:3px;">E &amp; O.E</div>
    ${footerBlock(doc)}
  </body></html>`;
}

/** 3. Minimal Slip — Clean 5-Column (SN | Item | Qty | Price | Amt), Zero Corner Triangle Artifact */
function renderMinimal(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_minimal">
    <div class="ctr">${shopHeaderHtml(doc)}</div>
    ${thermalNoticesHtml(doc)}
    <div class="dash"></div>
    <div class="ctr" style="font-size:${t.docTitle};font-weight:700;margin-bottom:2px;">${escapeHtml(doc.docTitle)}</div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};margin:2px 0;"><span>Bill No: ${escapeHtml(doc.invoiceNo)}</span><span>Date: ${escapeHtml(doc.date)}</span></div>
    ${thermalCustomerHtml(doc)}
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:${t.meta};margin-bottom:2px;">Mode: <b>${escapeHtml(doc.paymentMode)}</b></div>` : ''}
    <div class="dash"></div>
    <table>
      <thead><tr style="border-bottom:1px dashed #000;">${doc.flags.showItemSNo ? '<th style="width:10%;text-align:left;">SN</th>' : ''}<th style="width:${doc.flags.showItemSNo ? '36%' : '46%'};text-align:left;">Item</th><th class="ctr" style="width:14%;">Qty</th><th class="num" style="width:19%;">Price</th><th class="num" style="width:21%;">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr>${doc.flags.showItemSNo ? `<td>${it.index}</td>` : ''}<td>${escapeHtml(it.name)}${itemSubMeta(doc, it)}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, displayUnitPrice(doc, it))}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};font-weight:700;"><span>Subtotal${doc.flags.showTotalQty ? ` (${doc.totalQty})` : ''}</span><span class="num">${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Discount</span><span class="num">-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc, `font-size:${t.taxSummary};`, ' at ')}
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-weight:700;font-size:${t.grandTotal};"><span>TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
    ${amountInWordsThermalHtml(doc)}
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 4. Default Vyapar-Style Thermal Receipt (Photo 2 Reference) — Centered 5-Line Header, Dashed Rules, 2-Col Meta & 4-Col After-GST Table */
function renderGstProBoxed(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const showPrev = Boolean(doc.flags.showPreviousBalance);
  const showCash = Boolean(doc.flags.showCashTendered);
  const showMrpCol = doc.flags.showMrp && doc.paperWidthMm > 58 && doc.items.some((it) => it.mrp > 0);
  const useTwoRowMrp = showMrpCol && doc.paperWidthMm <= 68;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_pro_boxed">
    <div class="ctr">${shopHeaderHtml(doc)}</div>
    ${thermalNoticesHtml(doc)}
    <div class="dash"></div>
    <div class="ctr" style="font-size:${t.docTitle};font-weight:700;letter-spacing:0.02em;margin:1px 0;">${escapeHtml(doc.docTitle)}</div>
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;gap:6px;font-size:${t.meta};line-height:1.3;">
      <div style="flex:1;min-width:0;">
        ${doc.flags.showCustomerDetails ? `<div><b>${escapeHtml(doc.semantics.thermalPrimaryPartyPrefix)}</b></div>
        <div style="font-weight:700;">${escapeHtml(doc.partyName)}</div>
        ${doc.partyPhone ? `<div>${escapeHtml(doc.partyPhone)}</div>` : ''}
        ${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
        ${doc.partyAddress ? `<div>${escapeHtml(doc.partyAddress)}</div>` : ''}
        ${doc.semantics.isInwardPartyOrder && doc.companyName ? `<div style="margin-top:2px;"><b>${escapeHtml(doc.semantics.thermalSecondaryPartyPrefix)}</b> ${escapeHtml(doc.companyName)}</div>` : ''}
        ${doc.placeOfSupply ? `<div>Place of Supply: ${escapeHtml(doc.placeOfSupply)}</div>` : ''}` : ''}
      </div>
      <div style="text-align:right;white-space:nowrap;">
        <div><b>${escapeHtml(doc.semantics.billDateLabel)}:</b> ${escapeHtml(doc.date)}</div>
        ${doc.time ? `<div><b>Time:</b> ${escapeHtml(doc.time)}</div>` : ''}
        <div><b>${escapeHtml(doc.semantics.billNumberLabel)}:</b> ${escapeHtml(doc.invoiceNo)}</div>
        ${doc.flags.showPaymentMode && doc.paymentMode ? `<div><b>Mode:</b> ${escapeHtml(doc.paymentMode)}</div>` : ''}
      </div>
    </div>
    <div class="dash"></div>
    <table>
      <colgroup>
        ${useTwoRowMrp
          ? `<col style="width:24%;" /><col style="width:23%;" /><col style="width:23%;" /><col style="width:30%;" />`
          : showMrpCol
            ? `<col style="width:34%;" /><col style="width:14%;" /><col style="width:16%;" /><col style="width:17%;" /><col style="width:19%;" />`
            : `<col style="width:44%;" /><col style="width:15%;" /><col style="width:20%;" /><col style="width:21%;" />`}
      </colgroup>
      <thead>
        ${useTwoRowMrp
          ? `<tr><th colspan="4" style="text-align:left;padding:2px 2px 0;font-weight:700;">${doc.flags.showItemSNo ? '# ' : ''}Name</th></tr>
        <tr style="border-bottom:1px dashed #000;">
          <th style="text-align:left;padding:1px 4px 2px;font-weight:700;white-space:nowrap;">Qty</th>
          <th class="num" style="padding:1px 4px 2px;font-weight:700;white-space:nowrap;">MRP</th>
          <th class="num" style="padding:1px 4px 2px;font-weight:700;white-space:nowrap;">Rate</th>
          <th class="num" style="padding:1px 4px 2px;font-weight:700;white-space:nowrap;">Amt</th>
        </tr>`
          : `<tr style="border-bottom:1px dashed #000;">
          <th style="text-align:left;">${doc.flags.showItemSNo ? '# ' : ''}Name</th>
          <th class="ctr" style="padding:2px 4px;white-space:nowrap;">Qty</th>
          ${showMrpCol ? '<th class="num" style="padding:2px 4px;font-weight:700;white-space:nowrap;">MRP</th>' : ''}
          <th class="num" style="padding:2px 4px;white-space:nowrap;">${showMrpCol ? 'Rate' : 'Price'}</th>
          <th class="num" style="padding:2px 4px;white-space:nowrap;">${showMrpCol ? 'Amt' : 'Amount'}</th>
        </tr>`}
      </thead>
      <tbody>
        ${doc.items
          .map((it) =>
            useTwoRowMrp
              ? `<tr>
                  <td colspan="4" style="padding:3px 2px 1px;line-height:1.25;">
                    <div style="font-weight:700;">${itemLabel(doc, it)}</div>
                    ${itemSubMeta(doc, it, { showGstRate: true, hideMrp: true })}
                  </td>
                </tr>
                <tr>
                  <td style="text-align:left;padding:0 4px 3px;white-space:nowrap;">${qtyWithUnit(doc, it)}</td>
                  <td class="num" style="padding:0 4px 3px;font-weight:700;white-space:nowrap;">${it.mrp > 0 ? num(doc, it.mrp) : '-'}</td>
                  <td class="num" style="padding:0 4px 3px;white-space:nowrap;">${num(doc, displayUnitPrice(doc, it))}</td>
                  <td class="num" style="padding:0 4px 3px;font-weight:700;white-space:nowrap;">${num(doc, it.total)}</td>
                </tr>`
              : `<tr>
                  <td>
                    <div style="font-weight:700;line-height:1.25;">${itemLabel(doc, it)}</div>
                    ${itemSubMeta(doc, it, { showGstRate: true, hideMrp: showMrpCol })}
                  </td>
                  <td class="ctr" style="padding:2px 4px;white-space:nowrap;">${qtyWithUnit(doc, it)}</td>
                  ${showMrpCol ? `<td class="num" style="padding:2px 4px;font-weight:700;white-space:nowrap;">${it.mrp > 0 ? num(doc, it.mrp) : '-'}</td>` : ''}
                  <td class="num" style="padding:2px 4px;white-space:nowrap;">${num(doc, displayUnitPrice(doc, it))}</td>
                  <td class="num" style="padding:2px 4px;font-weight:700;white-space:nowrap;">${num(doc, it.total)}</td>
                </tr>`
          )
          .join('')}
      </tbody>
    </table>
    <div class="dash"></div>
    <div style="font-size:${t.body};line-height:1.36;">
      ${doc.flags.showTotalQty ? `<div style="display:flex;justify-content:space-between;font-weight:700;"><span>Total (${doc.totalQty})</span><span class="num">${money(doc, doc.grandTotal)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;"><span>Sub Total</span><span class="num">${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
      ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span class="num">-${money(doc, doc.discountTotal)}</span></div>` : ''}
      ${!doc.isComposition && doc.flags.showTaxBreakup ? `${taxBreakupRows(doc, `font-size:${t.taxSummary};`, ' @ ')}` : ''}
      ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};"><span>Round Off</span><span class="num">${money(doc, doc.roundOff)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;font-weight:700;font-size:${t.grandTotal};border-top:1px dashed #000;border-bottom:1px dashed #000;padding:3px 0;margin:3px 0;"><span>Total</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
      ${amountInWordsThermalHtml(doc)}
      <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Received</span><span class="num">${money(doc, doc.receivedAmount)}</span></div>
      ${showCash && doc.cashTendered > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Cash Tendered</span><span class="num">${money(doc, doc.cashTendered)}</span></div>${doc.changeReturn > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Change Return</span><span class="num">${money(doc, doc.changeReturn)}</span></div>` : ''}` : ''}
      <div style="display:flex;justify-content:space-between;font-size:${t.meta};font-weight:700;"><span>Balance</span><span class="num">${money(doc, doc.balanceAmount)}</span></div>
      ${showPrev ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Previous Balance</span><span class="num">${money(doc, doc.previousBalance)}</span></div>
      <div style="display:flex;justify-content:space-between;font-size:${t.meta};font-weight:700;"><span>Current Balance</span><span class="num">${money(doc, doc.currentBalance)}</span></div>` : ''}
    </div>
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 5. Monospace ASCII Matrix — === BILLED TO === / Taxable + GST% / === SUMMARY === */
function renderAsciiMatrix(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm, THERMAL_FONT_FAMILY_MONO)}</style></head>
  <body data-template="thermal_ascii_matrix">
    <div class="ctr">
      ${shopHeaderHtml(doc)}
      <div style="font-size:${t.docTitle};font-weight:700;margin:2px 0;">${escapeHtml(doc.docTitle)}</div>
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>INVOICE #: ${escapeHtml(doc.invoiceNo)}</span><span>DATE: ${escapeHtml(doc.date)}</span></div>
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:${t.meta};">MODE: ${escapeHtml(doc.paymentMode)}</div>` : ''}
    <div class="ctr" style="font-size:${t.meta};margin:2px 0;">=== ${escapeHtml(doc.semantics.isInwardPartyOrder ? 'SUPPLIER (FROM)' : 'PARTY DETAILS')} ===</div>
    ${doc.flags.showCustomerDetails ? `<div style="font-size:${t.meta};">Name : ${escapeHtml(doc.partyName)}</div>
    ${doc.partyEmail ? `<div style="font-size:${t.meta};">Email : ${escapeHtml(doc.partyEmail)}</div>` : ''}
    ${doc.partyPhone ? `<div style="font-size:${t.meta};">Phone : ${escapeHtml(doc.partyPhone)}</div>` : ''}
    ${doc.partyGstin ? `<div style="font-size:${t.meta};">GSTIN : ${escapeHtml(doc.partyGstin)}</div>` : ''}
    ${doc.semantics.isInwardPartyOrder && doc.companyName ? `<div style="font-size:${t.meta};">Buyer (To) : ${escapeHtml(doc.companyName)}</div>` : ''}` : ''}
    <div style="border-top:1px dashed #000;border-bottom:1px dashed #000;margin:3px 0;padding:2px 0;">
      <table>
        <thead><tr style="border-bottom:1px dashed #000;"><th style="width:46%;text-align:left;">Items${doc.flags.showHsn ? '<br/>HSN' : ''}<br/>Price</th><th class="num" style="width:28%;">${!doc.isComposition && doc.flags.showTaxBreakup ? 'Taxable<br/>+ GST' : 'Taxable'}</th><th class="num" style="width:26%;">Total</th></tr></thead>
        <tbody>
          ${doc.items
            .map(
              (it) => `<tr>
                <td>
                  ${itemLabel(doc, it)} x${qtyWithUnit(doc, it)}
                  ${doc.flags.showHsn && it.hsn ? `<br/>HSN : ${escapeHtml(it.hsn)}` : ''}
                  <br/>Price: ${num(doc, displayUnitPrice(doc, it))}
                  ${doc.flags.showMrp && it.mrp > 0 ? `<br/><b style="font-weight:700;">MRP: ${num(doc, it.mrp)}</b>` : ''}
                  ${doc.flags.showDiscount && it.discountAmt > 0.001 ? `<br/>Disc: -${num(doc, it.discountAmt)}` : ''}
                </td>
                <td class="num">${num(doc, it.taxable)}${!doc.isComposition && doc.flags.showTaxBreakup && it.taxRate > 0 ? `<br/>+ ${it.taxRate.toFixed(2)} %` : ''}</td>
                <td class="num">${num(doc, it.total)}</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <div class="ctr" style="font-size:${t.meta};margin:2px 0;">======== SUMMARY ========</div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Discount</span><span class="num">-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${!doc.isComposition && doc.flags.showTaxBreakup ? `
      <div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};"><span>Taxable Amount</span><span class="num">${num(doc, doc.hsnMatrix.totalTaxable)}</span></div>
      ${doc.isInterState ? `<div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};"><span>Add : IGST</span><span class="num">${num(doc, doc.hsnMatrix.totalIgst)}</span></div>` : `<div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};"><span>Add : CGST</span><span class="num">${num(doc, doc.hsnMatrix.totalCgst)}</span></div><div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};"><span>Add : ${doc.isUtgst ? 'UTGST' : 'SGST'}</span><span class="num">${num(doc, doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst)}</span></div>`}
      ${doc.flags.showCess && doc.cessTotal > 0.001 ? `<div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};"><span>Add : Cess</span><span class="num">${num(doc, doc.cessTotal)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;font-size:${t.taxSummary};font-weight:700;"><span>Total Tax</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>
    ` : ''}
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Total Amount After Tax</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-weight:700;font-size:${t.grandTotal};border-top:1px dashed #000;border-bottom:1px dashed #000;padding:2px 0;margin-top:2px;"><span>Grand Total :</span><span class="num">${num(doc, doc.grandTotal)}</span></div>
    ${amountInWordsThermalHtml(doc)}
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 6. Supermarket Card Pro — Logo/Monogram Badge + Boxed Meta Card */
function renderSupermarketCard(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const monogram = (doc.companyName || 'BG').trim().slice(0, 2).toUpperCase();
  const logoBadge = doc.companyLogoUrl
    ? `<img src="${escapeHtml(doc.companyLogoUrl)}" alt="Logo" style="width:42px;height:42px;object-fit:contain;border-radius:6px;margin:0 auto 2px;display:block;" />`
    : `<div style="width:42px;height:42px;border:2px solid #000;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:${t.shopName};margin-bottom:2px;">${escapeHtml(monogram)}</div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_supermarket_card">
    <div class="ctr">
      ${logoBadge}
      ${shopHeaderHtml(doc)}
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="border:1px solid #000;border-radius:4px;padding:4px 6px;margin:4px 0;font-size:${t.meta};">
      <div style="display:flex;justify-content:space-between;"><span>Bill #: <b>${escapeHtml(doc.invoiceNo)}</b></span><span>${escapeHtml(doc.date)}</span></div>
      <div style="display:flex;justify-content:space-between;">${paymentModeRow(doc) || '<span></span>'}<span>Status: <b>${doc.paymentStatus}</b></span></div>
    </div>
    ${doc.flags.showCustomerDetails ? `<div style="background:#f1f5f9;border-radius:4px;padding:4px 6px;font-size:${t.meta};margin-bottom:4px;"><b>${escapeHtml(doc.semantics.thermalPrimaryPartyPrefix)}</b> ${escapeHtml(doc.partyName)}${doc.partyPhone ? ` • Ph: ${escapeHtml(doc.partyPhone)}` : ''}${doc.partyGstin ? ` • GSTIN: ${escapeHtml(doc.partyGstin)}` : ''}${doc.semantics.isInwardPartyOrder && doc.companyName ? `<div><b>${escapeHtml(doc.semantics.thermalSecondaryPartyPrefix)}</b> ${escapeHtml(doc.companyName)}</div>` : ''}</div>` : ''}
    <table>
      <colgroup><col style="width:52%;" /><col style="width:22%;" /><col style="width:26%;" /></colgroup>
      <thead><tr style="background:#e2e8f0;"><th style="text-align:left;padding:3px 2px;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td style="padding:3px 2px;"><b>${itemLabel(doc, it)}</b>${itemSubMeta(doc, it, { showRate: true, showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num"><b>${num(doc, it.total)}</b></td></tr>`).join('')}</tbody>
    </table>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Discount</span><span class="num">-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc)}
    <div style="border-top:1.5px solid #000;margin-top:3px;padding-top:3px;display:flex;justify-content:space-between;font-weight:700;font-size:${t.grandTotal};"><span>Total</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
    ${amountInWordsThermalHtml(doc)}
    ${youSavedHtml(doc, 'card')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 7. Bill of Supply Simple — Clean Zero-Tax Slip for Composition Dealers & Unregistered Shops */
function renderBillOfSupply(doc: NormalizedPrintDocument): string {
  const t = getThermalTypography(doc.paperWidthMm);
  const notice = doc.compositionNotice || 'Composition taxable person, not eligible to collect tax on supplies';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_bill_of_supply">
    <div class="ctr">
      <div style="font-size:${t.docTitle};font-weight:700;letter-spacing:0.04em;">BILL OF SUPPLY</div>
      ${shopHeaderHtml(doc)}
    </div>
    <div data-testid="bill-of-supply-notice" style="font-size:${t.meta};text-align:center;border:1px dashed #000;padding:2px 4px;margin:4px 0;">${escapeHtml(notice)}</div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Bill: ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};">${thermalCustomerHtml(doc, true) || '<span></span>'}${paymentModeRow(doc)}</div>
    <div class="dash"></div>
    <table>
      <colgroup><col style="width:52%;" /><col style="width:22%;" /><col style="width:26%;" /></colgroup>
      <thead><tr style="border-bottom:1.5px solid #000;"><th style="text-align:left;">Item</th><th class="ctr">Qty</th><th class="num">Amount</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showRate: true, showGstRate: false })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dash"></div>
    ${totalQtyRow(doc)}
    <div style="display:flex;justify-content:space-between;font-size:${t.grandTotal};font-weight:700;border-top:1.5px solid #000;padding-top:3px;"><span>TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
    ${amountInWordsThermalHtml(doc)}
    <div style="display:flex;justify-content:space-between;font-size:${t.meta};"><span>Received: ${money(doc, doc.receivedAmount)}</span><span>Due: ${money(doc, doc.balanceAmount)}</span></div>
    ${taxBreakupRows(doc)}
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

export function renderThermalTemplate(
  id: CanonicalThermalTemplateId,
  doc: NormalizedPrintDocument
): string {
  switch (id) {
    case 'thermal_compact': return renderCompact(doc);
    case 'thermal_minimal': return renderMinimal(doc);
    case 'thermal_ascii_matrix': return renderAsciiMatrix(doc);
    case 'thermal_supermarket_card': return renderSupermarketCard(doc);
    case 'thermal_gst_detailed': return renderDetailedGst(doc);
    case 'thermal_bill_of_supply': return renderBillOfSupply(doc);
    case 'thermal_gst_pro_boxed':
    default: return renderGstProBoxed(doc);
  }
}
