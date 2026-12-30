import {
  NormalizedPrintDocument,
  NormalizedTemplateLineItem,
  escapeHtml,
  fmtMoney,
  fmtNum,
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

function thermalCss(widthMm: number, font = '"Segoe UI", "Inter", Arial, sans-serif'): string {
  const scale = widthMm <= 52 ? 0.88 : widthMm >= 80 ? 1.12 : 1;
  const basePx = (11.5 * scale).toFixed(1);
  return `
    html, body, * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @page { size: ${widthMm}mm auto; margin: 2mm 2mm 3mm 2mm; }
    body {
      width: ${widthMm}mm;
      margin: 0 auto;
      padding: 2mm 2mm 3mm;
      font-family: ${font};
      font-size: ${basePx}px;
      line-height: 1.3;
      color: #000000;
      background: #ffffff;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: none;
    }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th { font-size: ${(11 * scale).toFixed(1)}px; font-weight: 800; padding: 3px 2px; }
    td { padding: 3px 2px; vertical-align: top; word-break: break-word; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ctr { text-align: center; }
    .dash { border-top: 1px dashed #000000; margin: 5px 0; }
    .dot { border-top: 1px dotted #000000; margin: 5px 0; }
    .solid { border-top: 1.5px solid #000000; margin: 5px 0; }
  `;
}

function headerContactHtml(doc: NormalizedPrintDocument, opts?: { includePanEmail?: boolean }): string {
  const lines: string[] = [];
  if (doc.flags.showCompanyAddress && doc.companyAddress) {
    lines.push(`<div style="font-size:11px;font-weight:500;line-height:1.28;">${escapeHtml(doc.companyAddress)}</div>`);
  }
  if (doc.flags.showCompanyPhone && doc.companyPhone) {
    lines.push(`<div style="font-size:11px;font-weight:500;line-height:1.28;">Ph: ${escapeHtml(doc.companyPhone)}</div>`);
  }
  if (doc.flags.showCompanyGstin && doc.companyGstin) {
    lines.push(`<div style="font-size:11px;font-weight:600;line-height:1.28;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>`);
  }
  if (opts?.includePanEmail && doc.flags.showCompanyGstin && doc.companyPan) {
    lines.push(`<div style="font-size:10px;line-height:1.25;">PAN: ${escapeHtml(doc.companyPan)}</div>`);
  }
  if (opts?.includePanEmail && doc.companyEmail) {
    lines.push(`<div style="font-size:10px;line-height:1.25;">Email: ${escapeHtml(doc.companyEmail)}</div>`);
  }
  return lines.join('');
}

function thermalNoticesHtml(doc: NormalizedPrintDocument): string {
  const parts: string[] = [];
  if (doc.isComposition && doc.compositionNotice) {
    parts.push(`<div data-testid="composition-notice" style="font-size:7.5px;font-weight:700;text-align:center;border:1px dashed #000;padding:2px 3px;margin:3px 0;">${escapeHtml(doc.compositionNotice)}</div>`);
  }
  if (doc.reverseCharge && doc.reverseChargeNotice) {
    parts.push(`<div data-testid="rcm-notice" style="font-size:7.5px;font-weight:700;text-align:center;border:1px solid #000;padding:2px 3px;margin:3px 0;">${escapeHtml(doc.reverseChargeNotice)}</div>`);
  }
  if (doc.originalInvoiceNo) {
    parts.push(`<div style="font-size:7.8px;text-align:center;">Orig. Inv: ${escapeHtml(doc.originalInvoiceNo)}${doc.originalInvoiceDate ? ` (${escapeHtml(doc.originalInvoiceDate)})` : ''}</div>`);
  }
  return parts.join('');
}

function itemLabel(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  return doc.flags.showItemSNo ? `${it.index}. ${escapeHtml(it.name)}` : escapeHtml(it.name);
}

function itemSubMeta(
  doc: NormalizedPrintDocument,
  it: NormalizedTemplateLineItem,
  opts?: { showGstRate?: boolean; showRate?: boolean }
): string {
  const parts: string[] = [];
  if (opts?.showRate) {
    parts.push(`Rate: ${num(doc, it.rate)}`);
  }
  if (doc.flags.showMrp && it.mrp > 0) {
    parts.push(`MRP: ${num(doc, it.mrp)}`);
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
  return parts.length ? `<div style="font-size:10px;color:#000;font-weight:500;line-height:1.25;">${parts.join(' • ')}</div>` : '';
}

function thermalCustomerHtml(doc: NormalizedPrintDocument, compact = false): string {
  if (!doc.flags.showCustomerDetails || !doc.partyName) return '';
  if (compact) {
    return `<span>${escapeHtml(doc.partyName)}</span>`;
  }
  return `<div style="font-size:8.2px;margin:2px 0;line-height:1.3;">
    <div><b>Customer:</b> ${escapeHtml(doc.partyName)}</div>
    ${doc.partyPhone ? `<div>Ph: ${escapeHtml(doc.partyPhone)}</div>` : ''}
    ${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
    ${doc.partyAddress ? `<div>${escapeHtml(doc.partyAddress)}</div>` : ''}
  </div>`;
}

function qtyWithUnit(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  return doc.flags.showUnit && it.unit ? `${it.qty} ${escapeHtml(it.unit)}` : String(it.qty);
}

function taxBreakupRows(doc: NormalizedPrintDocument, style = 'font-size:8.5px;', labelJoin = ''): string {
  if (doc.isComposition || !doc.flags.showTaxBreakup) return '';
  const rows = doc.slabSummary
    .filter((s) => doc.flags.showCess || s.label !== 'Cess')
    .map((s) => {
      const label = labelJoin ? s.label.replace('@', labelJoin) : s.label;
      return `<div style="display:flex;justify-content:space-between;${style}"><span>${escapeHtml(label)}</span><span>${num(doc, s.amount)}</span></div>`;
    });
  if (doc.hsnMatrix.totalTax > 0.001) {
    rows.push(`<div style="display:flex;justify-content:space-between;font-weight:700;${style}"><span>Total GST</span><span>${num(doc, doc.hsnMatrix.totalTax)}</span></div>`);
  }
  return rows.join('');
}

function totalQtyRow(doc: NormalizedPrintDocument): string {
  if (!doc.flags.showTotalQty) return '';
  return `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Total Items / Qty</span><span>${doc.items.length} / ${doc.totalQty}</span></div>`;
}

function paymentModeRow(doc: NormalizedPrintDocument): string {
  if (!doc.flags.showPaymentMode || !doc.paymentMode) return '';
  return `<span>Mode: <b>${escapeHtml(doc.paymentMode)}</b></span>`;
}

function youSavedHtml(doc: NormalizedPrintDocument, variant: 'dashed' | 'solid' | 'card' = 'dashed'): string {
  if (!doc.flags.showYouSaved || doc.isPurchaseDoc || doc.totalSaved <= 0.01) return '';
  if (variant === 'solid') {
    return `<div style="background:#000;color:#fff;text-align:center;font-weight:800;font-size:9px;padding:2px;margin-top:4px;">YOU SAVED ${money(doc, doc.totalSaved)}</div>`;
  }
  if (variant === 'card') {
    return `<div class="ctr" style="border:1px solid #000;border-radius:4px;padding:2px;margin-top:3px;font-size:9px;font-weight:800;">Total Savings: ${money(doc, doc.totalSaved)}</div>`;
  }
  return `<div class="ctr" style="border:1px dashed #000;padding:2px;margin-top:4px;font-weight:800;font-size:9.5px;">*** YOU SAVED ${money(doc, doc.totalSaved)} ***</div>`;
}

function footerBlock(doc: NormalizedPrintDocument): string {
  const words = doc.flags.showAmountInWords
    ? `<div style="text-align:center;font-size:7.6px;margin-top:3px;">${escapeHtml(doc.amountInWords)}</div>`
    : '';
  const qr = renderResponsiveQrBlock(doc, {
    sizePx: Math.min(96, Math.round(doc.paperWidthMm * 1.4)),
    label: 'Scan & Pay UPI',
    boxed: true,
  });
  const note =
    doc.flags.showFooterNote && doc.footerNote
      ? `<div style="text-align:center;font-size:9px;margin-top:4px;">${escapeHtml(doc.footerNote)}</div>`
      : '';
  const greet =
    doc.flags.showGreeting && doc.greetingText
      ? `<div style="text-align:center;font-weight:700;font-size:9.5px;margin-top:3px;">${escapeHtml(doc.greetingText)}</div>`
      : '';
  return `${words}${qr ? `<div style="text-align:center;margin:6px 0;">${qr}</div>` : ''}${note}${greet}`;
}

/** 1. Default Kirana / Retail 4-Col Detailed GST Slip */
function renderDetailedGst(doc: NormalizedPrintDocument): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showGstRate: true })}</td>
        <td class="ctr">${qtyWithUnit(doc, it)}</td>
        <td class="num">${num(doc, it.rate)}</td>
        <td class="num"><b>${num(doc, it.total)}</b></td>
      </tr>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_detailed">
    <div class="ctr">
      ${doc.flags.showCompanyName ? `<div style="font-size:13px;font-weight:900;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    ${thermalNoticesHtml(doc)}
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span><b>Bill:</b> ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;">${thermalCustomerHtml(doc, true) || '<span></span>'}${paymentModeRow(doc)}</div>
    ${doc.flags.showCustomerDetails && (doc.partyPhone || doc.partyGstin || doc.partyAddress) ? `<div style="font-size:7.8px;color:#334155;">${[doc.partyAddress, doc.partyPhone ? `Ph: ${doc.partyPhone}` : '', doc.partyGstin ? `GSTIN: ${doc.partyGstin}` : ''].filter(Boolean).map(escapeHtml).join(' • ')}</div>` : ''}
    <div class="dash"></div>
    <table><thead><tr style="border-bottom:1px solid #000;"><th style="text-align:left;">Item</th><th>Qty</th><th class="num">Rate</th><th class="num">Amt</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="dash"></div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Total Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc)}
    <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:900;border-top:1px solid #000;padding-top:2px;"><span>TOTAL</span><span>${money(doc, doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span>Received: ${money(doc, doc.receivedAmount)}</span><span>Due: ${money(doc, doc.balanceAmount)}</span></div>
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 2. Raga Pvt Ltd Reference — Express POS Slip (3-Col + Cash Tendered + Change Return + E & O.E.) */
function renderCompact(doc: NormalizedPrintDocument): string {
  const showCash = Boolean(doc.flags.showCashTendered);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_compact">
    <div class="ctr">
      ${doc.flags.showCompanyName ? `<b style="font-size:12.5px;">${escapeHtml(doc.companyName)}</b>` : ''}
      ${headerContactHtml(doc)}
      <div style="font-size:9.5px;font-weight:700;margin-top:2px;">Retail Invoice</div>
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="font-size:8.5px;margin:3px 0;">
      <div>Date : ${escapeHtml(doc.date)}${doc.time ? `, ${escapeHtml(doc.time)}` : ''}</div>
      ${thermalCustomerHtml(doc)}
      <div>Bill No: ${escapeHtml(doc.invoiceNo)}</div>
      ${doc.flags.showPaymentMode && doc.paymentMode ? `<div>Payment Mode: ${escapeHtml(doc.paymentMode)}</div>` : ''}
    </div>
    <div class="dot"></div>
    <table><thead><tr><th style="text-align:left;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showRate: true, showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dot"></div>
    ${doc.flags.showTotalQty ? `<div style="display:flex;justify-content:space-between;font-size:9px;font-weight:700;"><span>Sub Total</span><span>${doc.totalQty}</span><span>${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>` : ''}
    ${doc.flags.showDiscount && doc.discountTotal > 0 ? `<div style="display:flex;justify-content:flex-end;gap:14px;font-size:8.5px;"><span>(-) Discount</span><span>${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc, 'font-size:8px;justify-content:flex-end;gap:12px;', ' @ ')}
    <div class="dot"></div>
    <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:900;"><span>TOTAL</span><span>${money(doc, doc.grandTotal)}</span></div>
    <div class="dot"></div>
    ${showCash ? `<div style="display:flex;justify-content:space-between;font-size:8.8px;"><span>Cash :</span><span>${money(doc, doc.receivedAmount)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:8.8px;"><span>Cash tendered:</span><span>${money(doc, doc.cashTendered)}</span></div>
    ${doc.changeReturn > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.8px;"><span>Change return:</span><span>${money(doc, doc.changeReturn)}</span></div>` : ''}` : ''}
    ${youSavedHtml(doc, 'dashed')}
    <div style="text-align:right;font-size:8px;font-weight:700;margin-top:3px;">E &amp; O.E</div>
    ${footerBlock(doc)}
  </body></html>`;
}

/** 3. Sleek Bill Reference — Corner Accent + 5-Column (SN | Item | Qty | Price | Amt) + Right-Aligned Tax Stack */
function renderMinimal(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_minimal" style="position:relative;overflow:hidden;">
    <div style="position:absolute;top:0;left:0;width:0;height:0;border-top:20px solid #0284c7;border-right:20px solid transparent;"></div>
    <div class="ctr" style="padding:4px 0;">
      ${doc.flags.showCompanyName ? `<div style="font-size:13.5px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="display:flex;justify-content:space-between;font-size:8.8px;margin:4px 0;"><span>Bill No: ${escapeHtml(doc.invoiceNo)}</span><span>Date: ${escapeHtml(doc.date)}</span></div>
    ${thermalCustomerHtml(doc)}
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:8px;margin-bottom:2px;">Mode: <b>${escapeHtml(doc.paymentMode)}</b></div>` : ''}
    <div class="dash"></div>
    <table>
      <thead><tr style="border-bottom:1px dashed #000;">${doc.flags.showItemSNo ? '<th style="width:18px;text-align:left;">SN</th>' : ''}<th style="text-align:left;">Item</th><th class="ctr" style="width:26px;">Qty</th><th class="num" style="width:42px;">Price</th><th class="num" style="width:46px;">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr>${doc.flags.showItemSNo ? `<td>${it.index}</td>` : ''}<td>${escapeHtml(it.name)}${itemSubMeta(doc, it)}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.rate)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;font-weight:700;"><span>Subtotal${doc.flags.showTotalQty ? ` (${doc.totalQty})` : ''}</span><span>${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.4px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc, 'font-size:8.2px;justify-content:flex-end;gap:14px;padding-top:1px;', ' at ')}
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-weight:900;font-size:11.5px;"><span>TOTAL</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 4. Vyapar-Grade GST Tax Invoice Pro — Balanced 4-Col (# Name | Qty | Price | Amount) + Clean Totals Stack */
function renderGstProBoxed(doc: NormalizedPrintDocument): string {
  const showPrev = Boolean(doc.flags.showPreviousBalance);
  const showCash = Boolean(doc.flags.showCashTendered);
  const termsLines = doc.terms ? doc.terms.split(/\r?\n/).filter(Boolean) : [];
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_pro_boxed">
    <div style="display:flex;justify-content:space-between;font-size:8.5px;font-weight:700;letter-spacing:0.03em;margin-bottom:2px;"><span>${escapeHtml(doc.copyLabel)}</span><span>${escapeHtml(doc.docTitle)}</span></div>
    <div class="ctr" style="margin:2px 0 4px;">
      ${doc.flags.showCompanyName ? `<div style="font-size:16.5px;font-weight:900;line-height:1.15;text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc, { includePanEmail: true })}
    </div>
    ${thermalNoticesHtml(doc)}
    <div class="solid"></div>
    <div style="display:flex;justify-content:space-between;gap:6px;font-size:11px;line-height:1.3;">
      <div style="flex:1;min-width:0;">
        ${doc.flags.showCustomerDetails ? `<div style="font-weight:800;">Bill To: ${escapeHtml(doc.partyName)}</div>
        ${doc.partyAddress ? `<div>${escapeHtml(doc.partyAddress)}</div>` : ''}
        ${doc.partyPhone ? `<div>Ph: ${escapeHtml(doc.partyPhone)}</div>` : ''}
        ${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
        ${doc.placeOfSupply ? `<div>PoS: ${escapeHtml(doc.placeOfSupply)}</div>` : ''}` : ''}
      </div>
      <div style="text-align:right;white-space:nowrap;">
        <div><b>Inv No:</b> ${escapeHtml(doc.invoiceNo)}</div>
        <div><b>Date:</b> ${escapeHtml(doc.date)}</div>
        ${doc.time ? `<div><b>Time:</b> ${escapeHtml(doc.time)}</div>` : ''}
        ${doc.flags.showPaymentMode && doc.paymentMode ? `<div><b>Mode:</b> ${escapeHtml(doc.paymentMode)}</div>` : ''}
      </div>
    </div>
    <div class="solid"></div>
    <table style="font-size:11.5px;">
      <colgroup>
        <col style="width:44%;" />
        <col style="width:15%;" />
        <col style="width:20%;" />
        <col style="width:21%;" />
      </colgroup>
      <thead>
        <tr style="border-bottom:1.5px solid #000;">
          <th style="text-align:left;">${doc.flags.showItemSNo ? '# ' : ''}Name</th>
          <th class="ctr">Qty</th>
          <th class="num">Price</th>
          <th class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${doc.items
          .map(
            (it) => `<tr style="border-bottom:0.5px dashed #000;">
              <td>
                <div style="font-weight:700;font-size:11.5px;line-height:1.25;">${itemLabel(doc, it)}</div>
                ${itemSubMeta(doc, it, { showGstRate: true })}
              </td>
              <td class="ctr" style="font-weight:600;white-space:nowrap;">${qtyWithUnit(doc, it)}</td>
              <td class="num" style="font-weight:600;">${num(doc, it.rate)}</td>
              <td class="num" style="font-weight:800;">${num(doc, it.total)}</td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>
    <div style="font-size:11.5px;margin-top:4px;line-height:1.38;">
      ${totalQtyRow(doc)}
      <div style="display:flex;justify-content:space-between;font-weight:700;"><span>Sub Total</span><span class="num">${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
      ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span class="num">-${money(doc, doc.discountTotal)}</span></div>` : ''}
      ${!doc.isComposition && doc.flags.showTaxBreakup ? `${taxBreakupRows(doc, 'font-size:11px;', ' @ ')}` : ''}
      ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;"><span>Round Off</span><span class="num">${money(doc, doc.roundOff)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;font-weight:900;font-size:15px;border-top:1.5px solid #000;border-bottom:1.5px solid #000;padding:3px 0;margin:3px 0;"><span>Total Amount</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Received Amount</span><span class="num">${money(doc, doc.receivedAmount)}</span></div>
      ${showCash && doc.cashTendered > 0.01 ? `<div style="display:flex;justify-content:space-between;"><span>Cash Tendered</span><span class="num">${money(doc, doc.cashTendered)}</span></div>${doc.changeReturn > 0.01 ? `<div style="display:flex;justify-content:space-between;"><span>Change Return</span><span class="num">${money(doc, doc.changeReturn)}</span></div>` : ''}` : ''}
      <div style="display:flex;justify-content:space-between;font-weight:700;"><span>Balance</span><span class="num">${money(doc, doc.balanceAmount)}</span></div>
      ${showPrev ? `<div style="display:flex;justify-content:space-between;"><span>Previous Balance</span><span class="num">${money(doc, doc.previousBalance)}</span></div>
      <div style="display:flex;justify-content:space-between;font-weight:800;"><span>Current Balance</span><span class="num">${money(doc, doc.currentBalance)}</span></div>` : ''}
    </div>
    ${youSavedHtml(doc, 'dashed')}
    ${termsLines.length ? `<div style="font-size:9.5px;margin-top:5px;border-top:1px dashed #000;padding-top:3px;"><b>Terms &amp; Conditions</b>${termsLines.map((ln, idx) => `<div>${idx + 1}. ${escapeHtml(ln)}</div>`).join('')}</div>` : ''}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 5. Gujarat Freight Tools Monospace Reference — ASCII === BILLED TO === / Taxable + GST% / === SUMMARY === */
function renderAsciiMatrix(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm, '"Consolas", "Courier New", monospace')}</style></head>
  <body data-template="thermal_ascii_matrix">
    <div class="ctr">
      ${doc.flags.showCompanyName ? `<div><b>${escapeHtml(doc.companyName)}</b></div>` : ''}
      ${headerContactHtml(doc)}
      <div style="margin:2px 0;"><b>${escapeHtml(doc.docTitle)}</b></div>
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>INVOICE #: ${escapeHtml(doc.invoiceNo)}</span><span>DATE: ${escapeHtml(doc.date)}</span></div>
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:8px;">MODE: ${escapeHtml(doc.paymentMode)}</div>` : ''}
    <div class="ctr" style="font-size:8px;margin:2px 0;">======= BILLED TO =======</div>
    ${doc.flags.showCustomerDetails ? `<div style="font-size:8.2px;">Name : ${escapeHtml(doc.partyName)}</div>
    ${doc.partyEmail ? `<div style="font-size:8.2px;">Email : ${escapeHtml(doc.partyEmail)}</div>` : ''}
    ${doc.partyPhone ? `<div style="font-size:8.2px;">Phone : ${escapeHtml(doc.partyPhone)}</div>` : ''}
    ${doc.partyGstin ? `<div style="font-size:8.2px;">GSTIN : ${escapeHtml(doc.partyGstin)}</div>` : ''}` : ''}
    <div style="border-top:1px dashed #000;border-bottom:1px dashed #000;margin:3px 0;padding:2px 0;font-size:8px;">
      <table>
        <thead><tr style="border-bottom:1px dashed #000;"><th style="text-align:left;">Items${doc.flags.showHsn ? '<br/>HSN' : ''}<br/>Rate</th><th class="num">${!doc.isComposition && doc.flags.showTaxBreakup ? 'Taxable<br/>+ GST' : 'Taxable'}</th><th class="num">Total</th></tr></thead>
        <tbody>
          ${doc.items
            .map(
              (it) => `<tr>
                <td>
                  ${itemLabel(doc, it)} x${qtyWithUnit(doc, it)}
                  ${doc.flags.showHsn && it.hsn ? `<br/>HSN : ${escapeHtml(it.hsn)}` : ''}
                  <br/>Rate: ${num(doc, it.rate)}
                  ${doc.flags.showMrp && it.mrp > 0 ? `<br/>MRP: ${num(doc, it.mrp)}` : ''}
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
    <div class="ctr" style="font-size:8px;margin:2px 0;">======== SUMMARY ========</div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${!doc.isComposition && doc.flags.showTaxBreakup ? `
      <div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Taxable Amount</span><span>${num(doc, doc.hsnMatrix.totalTaxable)}</span></div>
      ${doc.isInterState ? `<div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Add : IGST</span><span>${num(doc, doc.hsnMatrix.totalIgst)}</span></div>` : `<div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Add : CGST</span><span>${num(doc, doc.hsnMatrix.totalCgst)}</span></div><div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Add : ${doc.isUtgst ? 'UTGST' : 'SGST'}</span><span>${num(doc, doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst)}</span></div>`}
      ${doc.flags.showCess && doc.cessTotal > 0.001 ? `<div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Add : Cess</span><span>${num(doc, doc.cessTotal)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;font-size:8.2px;"><span>Total Tax</span><span>${num(doc, doc.hsnMatrix.totalTax)}</span></div>
    ` : ''}
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Total Amount After Tax</span><span>${money(doc, doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-weight:900;border-top:1px dashed #000;border-bottom:1px dashed #000;padding:2px 0;margin-top:2px;"><span>Grand Total :</span><span>${num(doc, doc.grandTotal)}</span></div>
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 6. Supermarket Card Pro — Logo/Monogram Badge + Boxed Meta Card + Strikethrough MRP */
function renderSupermarketCard(doc: NormalizedPrintDocument): string {
  const monogram = (doc.companyName || 'BG').trim().slice(0, 2).toUpperCase();
  const logoBadge = doc.companyLogoUrl
    ? `<img src="${escapeHtml(doc.companyLogoUrl)}" alt="Logo" style="width:44px;height:44px;object-fit:contain;border-radius:6px;margin:0 auto;display:block;" />`
    : `<div style="width:44px;height:44px;border:2px solid #000;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;font-size:17px;">${escapeHtml(monogram)}</div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_supermarket_card">
    <div class="ctr">
      ${logoBadge}
      ${doc.flags.showCompanyName ? `<div style="font-size:16px;font-weight:900;margin-top:3px;line-height:1.15;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    ${thermalNoticesHtml(doc)}
    <div style="border:1px solid #000;border-radius:4px;padding:4px 6px;margin:4px 0;font-size:10.5px;">
      <div style="display:flex;justify-content:space-between;"><span>Bill #: <b>${escapeHtml(doc.invoiceNo)}</b></span><span>${escapeHtml(doc.date)}</span></div>
      <div style="display:flex;justify-content:space-between;">${paymentModeRow(doc) || '<span></span>'}<span>Status: <b>${doc.paymentStatus}</b></span></div>
    </div>
    ${doc.flags.showCustomerDetails ? `<div style="background:#f1f5f9;border-radius:4px;padding:4px 6px;font-size:10.5px;margin-bottom:4px;"><b>Billing To:</b> ${escapeHtml(doc.partyName)}${doc.partyPhone ? ` • Ph: ${escapeHtml(doc.partyPhone)}` : ''}${doc.partyGstin ? ` • GSTIN: ${escapeHtml(doc.partyGstin)}` : ''}</div>` : ''}
    <table style="font-size:11.5px;">
      <colgroup><col style="width:52%;" /><col style="width:22%;" /><col style="width:26%;" /></colgroup>
      <thead><tr style="background:#e2e8f0;"><th style="text-align:left;padding:3px 2px;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td style="padding:3px 2px;"><b>${itemLabel(doc, it)}</b>${itemSubMeta(doc, it, { showRate: true, showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num"><b>${num(doc, it.total)}</b></td></tr>`).join('')}</tbody>
    </table>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:11px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc, 'font-size:10.5px;')}
    <div style="border-top:1.5px solid #000;margin-top:3px;padding-top:3px;display:flex;justify-content:space-between;font-weight:900;font-size:14.5px;"><span>Total</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${youSavedHtml(doc, 'card')}
    ${footerBlock(doc)}
  </body></html>`;
}

/** 7. Bill of Supply Simple — Clean Zero-Tax Slip for Composition Dealers & Unregistered Shops */
function renderBillOfSupply(doc: NormalizedPrintDocument): string {
  const notice = doc.compositionNotice || 'Composition taxable person, not eligible to collect tax on supplies';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_bill_of_supply">
    <div class="ctr">
      <div style="font-size:10.5px;font-weight:800;letter-spacing:0.06em;">BILL OF SUPPLY</div>
      ${doc.flags.showCompanyName ? `<div style="font-size:16px;font-weight:900;line-height:1.15;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    <div data-testid="bill-of-supply-notice" style="font-size:9px;text-align:center;border:1px dashed #000;padding:2px 4px;margin:4px 0;">${escapeHtml(notice)}</div>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;"><span>Bill: ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;">${thermalCustomerHtml(doc, true) || '<span></span>'}${paymentModeRow(doc)}</div>
    <div class="dash"></div>
    <table style="font-size:11.5px;">
      <colgroup><col style="width:52%;" /><col style="width:22%;" /><col style="width:26%;" /></colgroup>
      <thead><tr style="border-bottom:1.5px solid #000;"><th style="text-align:left;">Item</th><th class="ctr">Qty</th><th class="num">Amount</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showRate: true, showGstRate: false })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dash"></div>
    ${totalQtyRow(doc)}
    <div style="display:flex;justify-content:space-between;font-size:14.5px;font-weight:900;border-top:1.5px solid #000;padding-top:3px;"><span>TOTAL</span><span>${money(doc, doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;"><span>Received: ${money(doc, doc.receivedAmount)}</span><span>Due: ${money(doc, doc.balanceAmount)}</span></div>
    ${taxBreakupRows(doc, 'font-size:10.5px;')}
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
