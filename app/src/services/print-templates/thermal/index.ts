import {
  NormalizedPrintDocument,
  escapeHtml,
  fmtMoney,
  fmtNum,
  renderResponsiveQrBlock,
} from '../helpers';
import { CanonicalThermalTemplateId } from '../types';

function thermalCss(widthMm: number, font = 'Arial, sans-serif'): string {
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
      font-size: ${widthMm <= 52 ? '9px' : '10.5px'};
      line-height: 1.3;
      color: #000;
      background: #fff;
    }
    table { width: 100%; border-collapse: collapse; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .ctr { text-align: center; }
    .dash { border-top: 1px dashed #000; margin: 4px 0; }
    .dot { border-top: 1px dotted #64748b; margin: 4px 0; }
  `;
}

function footerBlock(doc: NormalizedPrintDocument): string {
  const qr = renderResponsiveQrBlock(doc, { sizePx: Math.min(96, Math.round(doc.paperWidthMm * 1.4)), label: 'Scan & Pay UPI', boxed: true });
  const note = doc.footerNote ? `<div style="text-align:center;font-size:9px;margin-top:4px;">${escapeHtml(doc.footerNote)}</div>` : '';
  const greet = doc.greetingText ? `<div style="text-align:center;font-weight:700;font-size:9.5px;margin-top:3px;">${escapeHtml(doc.greetingText)}</div>` : '';
  return `${qr ? `<div style="text-align:center;margin:6px 0;">${qr}</div>` : ''}${note}${greet}`;
}

function renderDetailedGst(doc: NormalizedPrintDocument): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td>${it.index}. ${escapeHtml(it.name)}${it.mrp > it.rate ? `<div style="font-size:8px;color:#334155;">MRP: ${fmtNum(it.mrp)} HSN: ${escapeHtml(it.hsn)}</div>` : ''}</td>
        <td class="ctr">${it.qty}${escapeHtml(it.unit)}</td>
        <td class="num">${fmtNum(it.rate)}</td>
        <td class="num"><b>${fmtNum(it.total)}</b></td>
      </tr>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_detailed">
    <div class="ctr">
      <div style="font-size:13px;font-weight:900;">${escapeHtml(doc.companyName)}</div>
      <div style="font-size:8.5px;">${escapeHtml(doc.companyAddress)}</div>
      ${doc.companyPhone ? `<div style="font-size:8.5px;">Ph: ${escapeHtml(doc.companyPhone)}</div>` : ''}
      ${doc.companyGstin ? `<div style="font-size:8.5px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
    </div>
    <div class="dash"></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span><b>Bill:</b> ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span>${escapeHtml(doc.partyName)}</span><span>Mode: <b>${escapeHtml(doc.paymentMode)}</b></span></div>
    <div class="dash"></div>
    <table><thead><tr style="border-bottom:1px solid #000;"><th style="text-align:left;">Item</th><th>Qty</th><th class="num">Rate</th><th class="num">Amt</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="dash"></div>
    ${doc.slabSummary.map((s) => `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>${escapeHtml(s.label)}</span><span>${fmtNum(s.amount)}</span></div>`).join('')}
    <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:900;border-top:1px solid #000;padding-top:2px;"><span>TOTAL</span><span>${fmtMoney(doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:9px;"><span>Received: ${fmtMoney(doc.receivedAmount)}</span><span>Due: ${fmtMoney(doc.balanceAmount)}</span></div>
    ${doc.totalSaved > 0 ? `<div class="ctr" style="border:1px dashed #000;padding:2px;margin-top:4px;font-weight:800;font-size:9.5px;">*** YOU SAVED ${fmtMoney(doc.totalSaved)} ***</div>` : ''}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderCompact(doc: NormalizedPrintDocument): string {
  const change = Math.max(0, doc.receivedAmount - doc.grandTotal);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_compact">
    <div class="ctr"><b style="font-size:12px;">${escapeHtml(doc.companyName)}</b><div style="font-size:8px;">${escapeHtml(doc.companyGstin || doc.companyPhone)}</div><div style="font-size:9.5px;font-weight:700;">Retail Invoice</div></div>
    <div style="font-size:8.5px;margin:2px 0;">${escapeHtml(doc.date)} ${escapeHtml(doc.time)} | #${escapeHtml(doc.invoiceNo)} | ${escapeHtml(doc.paymentMode)}</div>
    <div class="dash"></div>
    <table><thead><tr><th style="text-align:left;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${escapeHtml(it.name)}</td><td class="ctr">${it.qty}</td><td class="num">${fmtNum(it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dash"></div>
    ${doc.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>(-) Discount</span><span>${fmtNum(doc.discountTotal)}</span></div>` : ''}
    ${doc.slabSummary.map((s) => `<div style="display:flex;justify-content:space-between;font-size:8px;"><span>${escapeHtml(s.label)}</span><span>${fmtNum(s.amount)}</span></div>`).join('')}
    <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:900;border-top:1px solid #000;border-bottom:1px solid #000;padding:2px 0;"><span>TOTAL</span><span>${fmtMoney(doc.grandTotal)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Cash Tendered</span><span>${fmtMoney(doc.receivedAmount)}</span></div>
    ${change > 0.01 ? `<div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Change Return</span><span>${fmtMoney(change)}</span></div>` : ''}
    <div style="text-align:right;font-size:8px;">E &amp; O.E.</div>
    ${footerBlock(doc)}
  </body></html>`;
}

function renderBoldHeader(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_bold_header">
    <div style="background:#000;color:#fff;text-align:center;padding:5px 4px;">
      <div style="font-size:14px;font-weight:900;">${escapeHtml(doc.companyName)}</div>
      ${doc.companyPhone ? `<div style="font-size:8.5px;">${escapeHtml(doc.companyPhone)}</div>` : ''}
    </div>
    <div class="ctr" style="margin:4px 0;"><span style="border:1.5px solid #000;border-radius:10px;padding:1px 8px;font-weight:900;font-size:10px;">BILL #${escapeHtml(doc.invoiceNo)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>${escapeHtml(doc.date)}</span><span>Mode: ${escapeHtml(doc.paymentMode)}</span></div>
    <div style="border-top:2px solid #000;border-bottom:2px solid #000;margin:4px 0;padding:2px 0;">
      <table><tbody>${doc.items.map((it) => `<tr><td><b>${escapeHtml(it.name)}</b></td><td class="ctr">${it.qty}</td><td class="num"><b>${fmtNum(it.total)}</b></td></tr>`).join('')}</tbody></table>
    </div>
    <div style="border:2px solid #000;padding:4px 6px;display:flex;justify-content:space-between;font-size:13px;font-weight:900;"><span>GRAND TOTAL</span><span>${fmtMoney(doc.grandTotal)}</span></div>
    ${doc.totalSaved > 0 ? `<div style="background:#000;color:#fff;text-align:center;font-weight:800;font-size:9px;padding:2px;margin-top:4px;">YOU SAVED ${fmtMoney(doc.totalSaved)}</div>` : ''}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderMinimal(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_minimal">
    <div class="ctr" style="padding:4px 0;">
      <div style="font-size:13px;font-weight:700;letter-spacing:0.1em;text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>
      <div style="font-size:8.5px;color:#475569;">${escapeHtml(doc.companyAddress)}</div>
      ${doc.companyGstin ? `<div style="font-size:8.5px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
    </div>
    <div style="display:flex;justify-content:space-between;font-size:9px;margin:4px 0;"><span>Bill No: ${escapeHtml(doc.invoiceNo)}</span><span>Date: ${escapeHtml(doc.date)}</span></div>
    <div class="dot"></div>
    <table><thead><tr style="border-bottom:1px dotted #64748b;"><th>SN</th><th style="text-align:left;">Item</th><th>Qty</th><th class="num">Price</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td class="ctr">${it.index}</td><td>${escapeHtml(it.name)}</td><td class="ctr">${it.qty}</td><td class="num">${fmtNum(it.rate)}</td><td class="num">${fmtNum(it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="dot"></div>
    <div style="display:flex;justify-content:space-between;font-weight:700;"><span>Subtotal (${doc.totalQty})</span><span>${fmtMoney(doc.grandTotal)}</span></div>
    ${doc.slabSummary.map((s) => `<div style="text-align:right;font-size:8.5px;color:#334155;">${escapeHtml(s.label)}: ${fmtNum(s.amount)}</div>`).join('')}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderAsciiMatrix(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm, '"Courier New", Courier, monospace')}</style></head>
  <body data-template="thermal_ascii_matrix">
    <div class="ctr">
      <div><b>${escapeHtml(doc.companyName)}</b></div>
      <div style="font-size:8.5px;">${escapeHtml(doc.companyAddress)}</div>
      ${doc.companyGstin ? `<div style="font-size:8.5px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
      <div style="margin:2px 0;"><b>${escapeHtml(doc.docTitle)}</b></div>
    </div>
    <div style="font-size:8.5px;">INV: ${escapeHtml(doc.invoiceNo)}  DATE: ${escapeHtml(doc.date)}</div>
    <div class="ctr" style="font-size:8.5px;">======= BILLED TO =======</div>
    <div style="font-size:8.5px;">Name : ${escapeHtml(doc.partyName)}</div>
    ${doc.partyPhone ? `<div style="font-size:8.5px;">Phone: ${escapeHtml(doc.partyPhone)}</div>` : ''}
    ${doc.partyGstin ? `<div style="font-size:8.5px;">GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
    <div style="border-top:1px solid #000;border-bottom:1px solid #000;margin:3px 0;padding:2px 0;font-size:8.5px;">
      <table><thead><tr><th style="text-align:left;">Items/HSN</th><th class="num">Tax+GST</th><th class="num">Total</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${escapeHtml(it.name)}<br/>HSN:${escapeHtml(it.hsn)}</td><td class="num">${fmtNum(it.taxable)}<br/>+${it.taxRate.toFixed(2)}%</td><td class="num">${fmtNum(it.total)}</td></tr>`).join('')}</tbody></table>
    </div>
    <div class="ctr" style="font-size:8.5px;">======== SUMMARY ========</div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Taxable Amount</span><span>${fmtNum(doc.hsnMatrix.totalTaxable)}</span></div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Total Tax</span><span>${fmtNum(doc.hsnMatrix.totalTax)}</span></div>
    <div style="display:flex;justify-content:space-between;font-weight:900;border-top:1px double #000;border-bottom:1px double #000;padding:2px 0;"><span>Grand Total:</span><span>${fmtMoney(doc.grandTotal)}</span></div>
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
    <div class="ctr">${logoBadge}<div style="font-size:13px;font-weight:900;margin-top:2px;">${escapeHtml(doc.companyName)}</div><div style="font-size:8px;">${escapeHtml(doc.companyAddress)}</div></div>
    <div style="border:1px solid #000;border-radius:4px;padding:3px 5px;margin:4px 0;font-size:8.5px;">
      <div style="display:flex;justify-content:space-between;"><span>Bill #: <b>${escapeHtml(doc.invoiceNo)}</b></span><span>${escapeHtml(doc.date)}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Mode: ${escapeHtml(doc.paymentMode)}</span><span>Status: <b>${doc.paymentStatus}</b></span></div>
    </div>
    <div style="background:#f1f5f9;border-radius:4px;padding:3px 5px;font-size:8.5px;margin-bottom:4px;"><b>Billing To:</b> ${escapeHtml(doc.partyName)}</div>
    <table><thead><tr style="background:#e2e8f0;"><th style="text-align:left;padding:2px;">Item</th><th class="ctr">Qty</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td style="padding:2px;"><b>${escapeHtml(it.name)}</b><div style="font-size:7.5px;">${it.mrp > it.rate ? `<s style="color:#64748b;">MRP ${fmtNum(it.mrp)}</s> ` : ''}GST ${it.taxRate}%</div></td><td class="ctr">${it.qty}</td><td class="num"><b>${fmtNum(it.total)}</b></td></tr>`).join('')}</tbody>
    </table>
    <div style="border-top:1.5px solid #000;margin-top:3px;padding-top:3px;display:flex;justify-content:space-between;font-weight:900;font-size:12px;"><span>Total</span><span>${fmtMoney(doc.grandTotal)}</span></div>
    ${doc.totalSaved > 0 ? `<div class="ctr" style="border:1px solid #000;border-radius:4px;padding:2px;margin-top:3px;font-size:9px;font-weight:800;">Total Savings: ${fmtMoney(doc.totalSaved)}</div>` : ''}
    ${footerBlock(doc)}
  </body></html>`;
}

function renderGstProBoxed(doc: NormalizedPrintDocument): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${thermalCss(doc.paperWidthMm)}</style></head>
  <body data-template="thermal_gst_pro_boxed">
    <div style="display:flex;justify-content:space-between;font-size:7px;font-weight:700;letter-spacing:0.04em;"><span>ORIGINAL FOR RECIPIENT</span><span>${escapeHtml(doc.docTitle)}</span></div>
    <div class="ctr" style="margin:3px 0;">
      <div style="font-size:13px;font-weight:800;">${escapeHtml(doc.companyName)}</div>
      <div style="font-size:8px;">${escapeHtml(doc.companyAddress)}</div>
      ${doc.companyGstin ? `<div style="font-size:8px;">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
    </div>
    <div class="dash"></div>
    <div style="font-size:8.5px;"><b>BILL TO:</b> ${escapeHtml(doc.partyName)}${doc.partyGstin ? ` | GSTIN: ${escapeHtml(doc.partyGstin)}` : ''}${doc.placeOfSupply ? ` | POS: ${escapeHtml(doc.placeOfSupply)}` : ''}</div>
    <div style="display:flex;justify-content:space-between;font-size:8.5px;"><span>Inv: ${escapeHtml(doc.invoiceNo)}</span><span>${escapeHtml(doc.date)}</span></div>
    <div class="dash"></div>
    <table><thead><tr style="border-bottom:1px solid #000;"><th style="text-align:left;"># Items</th><th class="ctr">Qty</th><th class="num">Price</th><th class="num">Amt</th></tr></thead>
      <tbody>${doc.items.map((it) => `<tr><td>${it.index} ${escapeHtml(it.name)}<div style="font-size:7.5px;color:#334155;">GST ${it.taxRate}% • HSN: ${escapeHtml(it.hsn)}</div></td><td class="ctr">${it.qty}</td><td class="num">${fmtNum(it.rate)}</td><td class="num">${fmtNum(it.total)}</td></tr>`).join('')}</tbody>
    </table>
    <div style="border:1.5px solid #000;margin-top:4px;padding:4px 5px;font-size:9px;">
      <div style="display:flex;justify-content:space-between;"><span>Taxable</span><span>${fmtMoney(doc.hsnMatrix.totalTaxable)}</span></div>
      ${doc.slabSummary.map((s) => `<div style="display:flex;justify-content:space-between;font-size:8px;"><span>${escapeHtml(s.label)}</span><span>${fmtMoney(s.amount)}</span></div>`).join('')}
      <div style="display:flex;justify-content:space-between;font-weight:900;font-size:11.5px;border-top:1px solid #000;padding-top:2px;"><span>Total Amount</span><span>${fmtMoney(doc.grandTotal)}</span></div>
      <div style="display:flex;justify-content:space-between;"><span>Received</span><span>${fmtMoney(doc.receivedAmount)}</span></div>
      <div style="display:flex;justify-content:space-between;font-weight:800;"><span>Balance</span><span>${fmtMoney(doc.balanceAmount)}</span></div>
    </div>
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
