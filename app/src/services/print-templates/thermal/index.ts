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
  const scale = widthMm <= 52 ? 0.85 : widthMm >= 80 ? 1.1 : 1;
  const basePx = (10 * scale).toFixed(1);
  return `
    html, body, * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @page { size: ${widthMm}mm auto; margin: 1mm; }
    body {
      width: ${widthMm}mm;
      margin: 0 auto;
      padding: 2mm 2mm 4mm;
      font-family: ${font};
      font-size: ${basePx}px;
      line-height: 1.3;
      color: #000000;
      background: #ffffff;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: none;
    }
    table { width: 100%; border-collapse: collapse; }
    th { font-size: ${(9 * scale).toFixed(1)}px; font-weight: 800; padding: 2px 0; }
    td { padding: 2px 0; vertical-align: top; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ctr { text-align: center; }
    .dash { border-top: 1px dashed #000000; margin: 4px 0; }
    .dot { border-top: 1px dotted #000000; margin: 4px 0; }
  `;
}

function headerContactHtml(doc: NormalizedPrintDocument, opts?: { hideAddress?: boolean; hidePhone?: boolean }): string {
  const lines: string[] = [];
  if (!opts?.hideAddress && doc.flags.showCompanyAddress && doc.companyAddress) {
    lines.push(`<div style="font-size:8.5px;">${escapeHtml(doc.companyAddress)}</div>`);
  }
  if (!opts?.hidePhone && doc.flags.showCompanyPhone && doc.companyPhone) {
    lines.push(`<div style="font-size:8.5px;">Ph: ${escapeHtml(doc.companyPhone)}</div>`);
  }
  if (doc.flags.showCompanyGstin && doc.companyGstin) {
    lines.push(`<div style="font-size:8.5px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>`);
  }
  return lines.join('');
}

function itemLabel(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  return doc.flags.showItemSNo ? `${it.index}. ${escapeHtml(it.name)}` : escapeHtml(it.name);
}

function itemSubMeta(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem, opts?: { showGstRate?: boolean }): string {
  const parts: string[] = [];
  if (doc.flags.showMrp && it.mrp > it.rate) {
    parts.push(`MRP: ${num(doc, it.mrp)}`);
  }
  if (doc.flags.showDiscount && it.discountAmt > 0.001) {
    parts.push(`Disc: -${num(doc, it.discountAmt)}`);
  }
  if (doc.flags.showHsn && it.hsn) {
    parts.push(`HSN: ${escapeHtml(it.hsn)}`);
  }
  if (opts?.showGstRate && doc.flags.showTaxBreakup && it.taxRate > 0) {
    parts.push(`GST ${it.taxRate}%`);
  }
  return parts.length ? `<div style="font-size:7.5px;color:#334155;">${parts.join(' • ')}</div>` : '';
}

function qtyWithUnit(doc: NormalizedPrintDocument, it: NormalizedTemplateLineItem): string {
  return doc.flags.showUnit && it.unit ? `${it.qty} ${escapeHtml(it.unit)}` : String(it.qty);
}

function taxBreakupRows(doc: NormalizedPrintDocument, style = 'font-size:8.5px;'): string {
  if (!doc.flags.showTaxBreakup || !doc.slabSummary.length) return '';
  return doc.slabSummary
    .map((s) => `<div style="display:flex;justify-content:space-between;${style}"><span>${escapeHtml(s.label)}</span><span>${num(doc, s.amount)}</span></div>`)
    .join('');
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
  if (!doc.flags.showYouSaved || doc.totalSaved <= 0.01) return '';
  if (variant === 'solid') {
    return `<div style="background:#000;color:#fff;text-align:center;font-weight:800;font-size:9px;padding:2px;margin-top:4px;">YOU SAVED ${money(doc, doc.totalSaved)}</div>`;
  }
  if (variant === 'card') {
    return `<div class="ctr" style="border:1px solid #000;border-radius:4px;padding:2px;margin-top:3px;font-size:9px;font-weight:800;">Total Savings: ${money(doc, doc.totalSaved)}</div>`;
  }
  return `<div class="ctr" style="border:1px dashed #000;padding:2px;margin-top:4px;font-weight:800;font-size:9.5px;">*** YOU SAVED ${money(doc, doc.totalSaved)} ***</div>`;
}

function footerBlock(doc: NormalizedPrintDocument): string {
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
  return `${qr ? `<div style="text-align:center;margin:6px 0;">${qr}</div>` : ''}${note}${greet}`;
}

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
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span><b>Bill:</b> ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span>${escapeHtml(doc.partyName)}</span>${paymentModeRow(doc)}</div>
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

function renderCompact(doc: NormalizedPrintDocument): string {
  const change = Math.max(0, doc.receivedAmount - doc.grandTotal);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_compact">
    <div class="ctr">
      ${doc.flags.showCompanyName ? `<b style="font-size:12px;">${escapeHtml(doc.companyName)}</b>` : ''}
      ${headerContactHtml(doc)}
      <div style="font-size:9.5px;font-weight:700;">Retail Invoice</div>
    </div>
    <div style="font-size:8.5px;margin:2px 0;">${escapeHtml(doc.date)} ${escapeHtml(doc.time)} | #${escapeHtml(doc.invoiceNo)}${doc.flags.showPaymentMode && doc.paymentMode ? ` | ${escapeHtml(doc.paymentMode)}` : ''}</div>
    <div class="dash"></div>
    <table><thead><tr><th style="text-align:left;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it)}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dash"></div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>(-) Discount</span><span>${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc, 'font-size:8px;')}
    <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:900;border-top:1px solid #000;border-bottom:1px solid #000;padding:2px 0;"><span>TOTAL</span><span>${money(doc, doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Cash Tendered</span><span>${money(doc, doc.receivedAmount)}</span></div>
    ${change > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Change Return</span><span>${money(doc, change)}</span></div>` : ''}
    ${youSavedHtml(doc, 'dashed')}
    <div style="text-align:right;font-size:8px;">E &amp; O.E.</div>
    ${footerBlock(doc)}
  </body></html>`;
}

function renderBoldHeader(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_bold_header">
    <div style="background:#000;color:#fff;text-align:center;padding:5px 4px;">
      ${doc.flags.showCompanyName ? `<div style="font-size:14px;font-weight:900;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${doc.flags.showCompanyAddress && doc.companyAddress ? `<div style="font-size:8px;">${escapeHtml(doc.companyAddress)}</div>` : ''}
      ${doc.flags.showCompanyPhone && doc.companyPhone ? `<div style="font-size:8.5px;">Ph: ${escapeHtml(doc.companyPhone)}</div>` : ''}
      ${doc.flags.showCompanyGstin && doc.companyGstin ? `<div style="font-size:8px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
    </div>
    <div class="ctr" style="margin:4px 0;"><span style="border:1.5px solid #000;border-radius:10px;padding:1px 8px;font-weight:900;font-size:10px;">BILL #${escapeHtml(doc.invoiceNo)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>${escapeHtml(doc.date)}</span>${paymentModeRow(doc)}</div>
    <div style="border-top:2px solid #000;border-bottom:2px solid #000;margin:4px 0;padding:2px 0;">
      <table><tbody>${doc.items.map((it) => `<tr><td><b>${itemLabel(doc, it)}</b>${itemSubMeta(doc, it, { showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num"><b>${num(doc, it.total)}</b></td></tr>`).join('')}</tbody></table>
    </div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc)}
    <div style="border:2px solid #000;padding:4px 6px;display:flex;justify-content:space-between;font-size:13px;font-weight:900;"><span>GRAND TOTAL</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${youSavedHtml(doc, 'solid')}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderMinimal(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_minimal">
    <div class="ctr" style="padding:4px 0;">
      ${doc.flags.showCompanyName ? `<div style="font-size:13px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    <div style="display:flex;justify-content:space-between;font-size:9px;margin:4px 0;"><span>Bill No: ${escapeHtml(doc.invoiceNo)}</span><span>Date: ${escapeHtml(doc.date)}</span></div>
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:8.5px;margin-bottom:2px;">Mode: <b>${escapeHtml(doc.paymentMode)}</b></div>` : ''}
    <div class="dot"></div>
    <table><thead><tr style="border-bottom:1px dotted #64748b;">${doc.flags.showItemSNo ? '<th>SN</th>' : ''}<th style="text-align:left;">Item</th><th>Qty</th><th class="num">Price</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr>${doc.flags.showItemSNo ? `<td class="ctr">${it.index}</td>` : ''}<td>${escapeHtml(it.name)}${itemSubMeta(doc, it)}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.rate)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dot"></div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    <div style="display:flex;justify-content:space-between;font-weight:700;"><span>Total${doc.flags.showTotalQty ? ` (${doc.totalQty})` : ''}</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${taxBreakupRows(doc, 'font-size:8.5px;color:#334155;')}
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderAsciiMatrix(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm, '"Consolas", "Courier New", monospace')}</style></head>
  <body data-template="thermal_ascii_matrix">
    <div class="ctr">
      ${doc.flags.showCompanyName ? `<div><b>${escapeHtml(doc.companyName)}</b></div>` : ''}
      ${headerContactHtml(doc)}
      <div style="margin:2px 0;"><b>${escapeHtml(doc.docTitle)}</b></div>
    </div>
    <div style="font-size:8.5px;">INV: ${escapeHtml(doc.invoiceNo)}  DATE: ${escapeHtml(doc.date)}</div>
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:8.5px;">MODE: ${escapeHtml(doc.paymentMode)}</div>` : ''}
    <div class="ctr" style="font-size:8.5px;">======= BILLED TO =======</div>
    <div style="font-size:8.5px;">Name : ${escapeHtml(doc.partyName)}</div>
    ${doc.partyPhone ? `<div style="font-size:8.5px;">Phone: ${escapeHtml(doc.partyPhone)}</div>` : ''}
    ${doc.partyGstin ? `<div style="font-size:8.5px;">GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
    <div style="border-top:1px solid #000;border-bottom:1px solid #000;margin:3px 0;padding:2px 0;font-size:8.5px;">
      <table><thead><tr><th style="text-align:left;">Items${doc.flags.showHsn ? '/HSN' : ''}</th><th class="num">Qty</th><th class="num">Total</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showGstRate: true })}</td><td class="num">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="ctr" style="font-size:8.5px;">======== SUMMARY ========</div>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${doc.flags.showTaxBreakup ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Taxable Amount</span><span>${num(doc, doc.hsnMatrix.totalTaxable)}</span></div>${taxBreakupRows(doc)}<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Total Tax</span><span>${num(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
    <div style="display:flex;justify-content:space-between;font-weight:900;border-top:1px double #000;border-bottom:1px double #000;padding:2px 0;"><span>Grand Total:</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${youSavedHtml(doc, 'dashed')}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderSupermarketCard(doc: NormalizedPrintDocument): string {
  const monogram = (doc.companyName || 'BG').trim().slice(0, 2).toUpperCase();
  const logoBadge = doc.companyLogoUrl
    ? `<img src="${escapeHtml(doc.companyLogoUrl)}" alt="Logo" style="width:40px;height:40px;object-fit:contain;border-radius:6px;margin:0 auto;display:block;" />`
    : `<div style="width:40px;height:40px;border:2px solid #000;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-weight:900;font-size:15px;">${escapeHtml(monogram)}</div>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_supermarket_card">
    <div class="ctr">
      ${logoBadge}
      ${doc.flags.showCompanyName ? `<div style="font-size:13px;font-weight:900;margin-top:2px;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    <div style="border:1px solid #000;border-radius:4px;padding:3px 5px;margin:4px 0;font-size:8.5px;">
      <div style="display:flex;justify-content:space-between;"><span>Bill #: <b>${escapeHtml(doc.invoiceNo)}</b></span><span>${escapeHtml(doc.date)}</span></div>
      <div style="display:flex;justify-content:space-between;">${paymentModeRow(doc) || '<span></span>'}<span>Status: <b>${doc.paymentStatus}</b></span></div>
    </div>
    <div style="background:#f1f5f9;border-radius:4px;padding:3px 5px;font-size:8.5px;margin-bottom:4px;"><b>Billing To:</b> ${escapeHtml(doc.partyName)}</div>
    <table><thead><tr style="background:#e2e8f0;"><th style="text-align:left;padding:2px;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td style="padding:2px;"><b>${itemLabel(doc, it)}</b>${itemSubMeta(doc, it, { showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num"><b>${num(doc, it.total)}</b></td></tr>`).join('')}</tbody>
    </table>
    ${totalQtyRow(doc)}
    ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Discount</span><span>-${num(doc, doc.discountTotal)}</span></div>` : ''}
    ${taxBreakupRows(doc)}
    <div style="border-top:1.5px solid #000;margin-top:3px;padding-top:3px;display:flex;justify-content:space-between;font-weight:900;font-size:12px;"><span>Total</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${youSavedHtml(doc, 'card')}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderGstProBoxed(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_pro_boxed">
    <div style="display:flex;justify-content:space-between;font-size:7px;font-weight:700;letter-spacing:0.04em;"><span>ORIGINAL FOR RECIPIENT</span><span>${escapeHtml(doc.docTitle)}</span></div>
    <div class="ctr" style="margin:3px 0;">
      ${doc.flags.showCompanyName ? `<div style="font-size:13px;font-weight:800;">${escapeHtml(doc.companyName)}</div>` : ''}
      ${headerContactHtml(doc)}
    </div>
    <div class="dash"></div>
    <div style="font-size:8.5px;"><b>BILL TO:</b> ${escapeHtml(doc.partyName)}${doc.partyGstin ? ` | GSTIN: ${escapeHtml(doc.partyGstin)}` : ''}${doc.placeOfSupply ? ` | POS: ${escapeHtml(doc.placeOfSupply)}` : ''}</div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Inv: ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="font-size:8.5px;">Mode: <b>${escapeHtml(doc.paymentMode)}</b></div>` : ''}
    <div class="dash"></div>
    <table><thead><tr style="border-bottom:1px solid #000;"><th style="text-align:left;">${doc.flags.showItemSNo ? '# ' : ''}Items</th><th class="ctr">Qty</th><th class="num">Price</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${itemLabel(doc, it)}${itemSubMeta(doc, it, { showGstRate: true })}</td><td class="ctr">${qtyWithUnit(doc, it)}</td><td class="num">${num(doc, it.rate)}</td><td class="num">${num(doc, it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div style="border:1.5px solid #000;margin-top:4px;padding:4px 5px;font-size:9px;">
      ${totalQtyRow(doc)}
      ${doc.flags.showDiscount && doc.discountTotal > 0.01 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-${money(doc, doc.discountTotal)}</span></div>` : ''}
      ${doc.flags.showTaxBreakup ? `<div style="display:flex;justify-content:space-between;"><span>Taxable</span><span>${money(doc, doc.hsnMatrix.totalTaxable)}</span></div>${taxBreakupRows(doc, 'font-size:8px;')}` : ''}
      <div style="display:flex;justify-content:space-between;font-weight:900;font-size:11.5px;border-top:1px solid #000;padding-top:2px;"><span>Total Amount</span><span>${money(doc, doc.grandTotal)}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Received</span><span>${money(doc, doc.receivedAmount)}</span></div>
      <div style="display:flex;justify-content:space-between;font-weight:800;"><span>Balance</span><span>${money(doc, doc.balanceAmount)}</span></div>
    </div>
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
    case 'thermal_bold_header': return renderBoldHeader(doc);
    case 'thermal_minimal': return renderMinimal(doc);
    case 'thermal_ascii_matrix': return renderAsciiMatrix(doc);
    case 'thermal_supermarket_card': return renderSupermarketCard(doc);
    case 'thermal_gst_pro_boxed': return renderGstProBoxed(doc);
    case 'thermal_gst_detailed':
    default: return renderDetailedGst(doc);
  }
}
