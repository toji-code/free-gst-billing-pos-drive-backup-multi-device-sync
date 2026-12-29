import {
  NormalizedPrintDocument,
  basePrintCss,
  escapeHtml,
  fmtMoney,
  fmtNum,
  renderHsnMatrixHtml,
  renderResponsiveQrBlock,
} from '../helpers';
import { CanonicalRegularTemplateId, getTemplateAccent } from '../types';

function bankLinesHtml(doc: NormalizedPrintDocument): string {
  const parts: string[] = [];
  if (doc.bankHolder) parts.push(`<div><b>A/C Holder:</b> ${escapeHtml(doc.bankHolder)}</div>`);
  if (doc.bankName) parts.push(`<div><b>Bank:</b> ${escapeHtml(doc.bankName)}${doc.bankBranch ? ` (${escapeHtml(doc.bankBranch)})` : ''}</div>`);
  if (doc.bankAccountNo) parts.push(`<div><b>A/C No:</b> ${escapeHtml(doc.bankAccountNo)}</div>`);
  if (doc.bankIfsc) parts.push(`<div><b>IFSC:</b> ${escapeHtml(doc.bankIfsc)}</div>`);
  if (doc.upiId && !doc.isPurchaseDoc) parts.push(`<div><b>UPI ID:</b> ${escapeHtml(doc.upiId)}</div>`);
  return parts.join('');
}

function logoHtml(doc: NormalizedPrintDocument, size = 44): string {
  if (doc.companyLogoUrl) {
    return `<img src="${escapeHtml(doc.companyLogoUrl)}" alt="Logo" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:4px;" />`;
  }
  return '';
}

function balanceStripHtml(doc: NormalizedPrintDocument, borderColor = '#cbd5e1'): string {
  return `<div class="no-break" style="display:grid;grid-template-columns:repeat(4,1fr);border:1px solid ${escapeHtml(borderColor)};border-top:none;font-size:10px;">
    <div style="padding:4px 6px;border-right:1px solid ${escapeHtml(borderColor)};"><b>Received:</b> ${fmtMoney(doc.receivedAmount)}</div>
    <div style="padding:4px 6px;border-right:1px solid ${escapeHtml(borderColor)};"><b>Balance:</b> ${fmtMoney(doc.balanceAmount)}</div>
    <div style="padding:4px 6px;border-right:1px solid ${escapeHtml(borderColor)};">${doc.previousBalance ? `<b>Prev Bal:</b> ${fmtMoney(doc.previousBalance)}` : '&nbsp;'}</div>
    <div style="padding:4px 6px;">${doc.currentBalance ? `<b>Curr Bal:</b> ${fmtMoney(doc.currentBalance)}` : '&nbsp;'}</div>
  </div>`;
}

function sigHtml(doc: NormalizedPrintDocument): string {
  return `<div style="text-align:right;">
    <div style="font-size:9px;color:#475569;margin-bottom:4px;">For ${escapeHtml(doc.companyName)}</div>
    ${doc.signatureUrl ? `<img src="${escapeHtml(doc.signatureUrl)}" alt="Sign" style="max-height:36px;max-width:120px;object-fit:contain;margin-left:auto;display:block;" />` : '<div style="height:28px;"></div>'}
    <div style="font-size:9.5px;font-weight:700;border-top:1px solid #94a3b8;display:inline-block;padding-top:2px;">${escapeHtml(doc.signatureLabel || 'Authorised Signatory')}</div>
  </div>`;
}

function renderClassicGst(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${it.index}</td>
        <td style="border:1px solid #cbd5e1;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${it.qty} ${escapeHtml(it.unit)}</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${fmtNum(it.rate)}</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${it.taxRate}%</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${fmtMoney(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_classic_gst">
    <div style="border:1.5px solid ${accent};padding:0;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-bottom:1.5px solid ${accent};background:#f8fafc;">
        <div style="display:flex;gap:10px;align-items:center;">
          ${logoHtml(doc, 46)}
          <div>
            <div style="font-size:16px;font-weight:800;color:${accent};">${escapeHtml(doc.companyName)}</div>
            <div style="font-size:9.5px;color:#334155;">${escapeHtml(doc.companyAddress)}</div>
            <div style="font-size:9.5px;color:#334155;">${doc.companyPhone ? `Ph: ${escapeHtml(doc.companyPhone)}` : ''}${doc.companyGstin ? ` | GSTIN: ${escapeHtml(doc.companyGstin)}` : ''}${doc.companyPan ? ` | PAN: ${escapeHtml(doc.companyPan)}` : ''}</div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:14px;font-weight:800;color:${accent};">${escapeHtml(doc.docTitle)}</div>
          <div style="font-size:9px;color:#64748b;">${escapeHtml(doc.copyLabel)}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1px solid #cbd5e1;font-size:10px;">
        <div style="padding:6px 8px;border-right:1px solid #cbd5e1;"><b>Bill To:</b><div><b>${escapeHtml(doc.partyName)}</b></div><div>${escapeHtml(doc.partyAddress)}</div>${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}</div>
        <div style="padding:6px 8px;border-right:1px solid #cbd5e1;"><b>Ship To:</b><div>${escapeHtml(doc.shipToName || doc.partyName)}</div><div>${escapeHtml(doc.shipToAddress || doc.partyAddress)}</div></div>
        <div style="padding:6px 8px;"><div><b>Invoice No:</b> ${escapeHtml(doc.invoiceNo)}</div><div><b>Date:</b> ${escapeHtml(doc.date)}</div>${doc.placeOfSupply ? `<div><b>POS:</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}<div><b>Mode:</b> ${escapeHtml(doc.paymentMode)}</div></div>
      </div>
      <table>
        <thead><tr style="background:#f1f5f9;color:${accent};">
          <th style="border:1px solid #cbd5e1;padding:4px;width:30px;">#</th>
          <th style="border:1px solid #cbd5e1;padding:4px;text-align:left;">Item Name</th>
          <th style="border:1px solid #cbd5e1;padding:4px;width:65px;">HSN</th>
          <th style="border:1px solid #cbd5e1;padding:4px;width:72px;text-align:right;">Qty</th>
          <th style="border:1px solid #cbd5e1;padding:4px;width:72px;text-align:right;">Rate</th>
          <th style="border:1px solid #cbd5e1;padding:4px;width:48px;text-align:right;">GST</th>
          <th style="border:1px solid #cbd5e1;padding:4px;width:85px;text-align:right;">Amount</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${balanceStripHtml(doc)}
      <div style="padding:6px 8px;display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #cbd5e1;">
        <div style="font-size:10px;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}</div>
        <div style="min-width:190px;font-size:10px;">
          <div style="display:flex;justify-content:space-between;"><span>Sub Total</span><span>${fmtMoney(doc.subTotal)}</span></div>
          ${doc.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Discount</span><span>-${fmtMoney(doc.discountTotal)}</span></div>` : ''}
          ${doc.extraCharges > 0 ? `<div style="display:flex;justify-content:space-between;"><span>Extra Charges</span><span>${fmtMoney(doc.extraCharges)}</span></div>` : ''}
          ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;"><span>Round Off</span><span>${fmtMoney(doc.roundOff)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;font-weight:800;font-size:12px;border-top:1px solid #94a3b8;padding-top:3px;color:${accent};"><span>Grand Total</span><span>${fmtMoney(doc.grandTotal)}</span></div>
        </div>
      </div>
      <div style="padding:6px 8px;">${renderHsnMatrixHtml(doc, accent)}</div>
      <div class="no-break" style="display:grid;grid-template-columns:1fr auto 1fr;gap:10px;padding:8px 10px;border-top:1px solid #cbd5e1;align-items:end;font-size:9.5px;">
        <div><b>Bank Details</b>${bankLinesHtml(doc)}${doc.terms ? `<div style="margin-top:4px;"><b>Terms:</b> ${escapeHtml(doc.terms)}</div>` : ''}</div>
        <div>${renderResponsiveQrBlock(doc, { sizePx: 78 })}</div>
        <div>${sigHtml(doc)}</div>
      </div>
    </div>
  </body></html>`;
}

function renderCrimsonRetail(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:5px;">${it.index}</td>
        <td style="border-bottom:1px solid #e2e8f0;padding:5px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:5px;">${escapeHtml(it.hsn)}</td>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:5px;">${it.qty} ${escapeHtml(it.unit)}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:5px;">${fmtMoney(it.rate)}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:5px;">${fmtMoney(it.taxAmt)} (${it.taxRate}%)</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:5px;font-weight:700;">${fmtMoney(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_crimson_retail">
    <div style="border:1px solid #d1d5db;">
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #d1d5db;">
        <div style="padding:10px 12px;border-right:1px solid #d1d5db;">
          <div style="font-size:20px;font-weight:900;color:${accent};letter-spacing:-0.02em;">${escapeHtml(doc.companyName)}</div>
          <div style="font-size:9.5px;color:#374151;margin-top:2px;">${escapeHtml(doc.companyAddress)}</div>
          <div style="font-size:9.5px;color:#374151;">${doc.companyPhone ? `Phone: ${escapeHtml(doc.companyPhone)}` : ''}</div>
          ${doc.companyGstin ? `<div style="font-size:9.5px;"><b>GSTIN:</b> ${escapeHtml(doc.companyGstin)}</div>` : ''}
          ${doc.companyPan ? `<div style="font-size:9.5px;"><b>PAN:</b> ${escapeHtml(doc.companyPan)}</div>` : ''}
        </div>
        <div style="padding:10px 12px;display:flex;flex-direction:column;justify-content:space-between;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <span style="font-size:15px;font-weight:800;">${escapeHtml(doc.docTitle)}</span>
            <span style="font-size:9px;color:#6b7280;letter-spacing:0.06em;">${escapeHtml(doc.copyLabel)}</span>
          </div>
          <div style="font-size:10px;line-height:1.5;">
            <div><b>Invoice No:</b> ${escapeHtml(doc.invoiceNo)}</div>
            <div><b>Invoice Date:</b> ${escapeHtml(doc.date)}</div>
            ${doc.companyEmail ? `<div><b>Email:</b> ${escapeHtml(doc.companyEmail)}</div>` : ''}
            ${doc.companyWebsite ? `<div><b>Website:</b> ${escapeHtml(doc.companyWebsite)}</div>` : ''}
          </div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #d1d5db;font-size:10px;">
        <div style="padding:8px 12px;border-right:1px solid #d1d5db;"><div style="font-size:9px;color:#6b7280;font-weight:700;">BILL TO</div><b>${escapeHtml(doc.partyName)}</b><div>${escapeHtml(doc.partyAddress)}</div>${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}</div>
        <div style="padding:8px 12px;"><div style="font-size:9px;color:#6b7280;font-weight:700;">SHIP TO</div><b>${escapeHtml(doc.shipToName || doc.partyName)}</b><div>${escapeHtml(doc.shipToAddress || doc.partyAddress)}</div></div>
      </div>
      <table>
        <thead><tr style="background:${accent};color:#fff;">
          <th style="padding:6px;width:44px;">S. No.</th>
          <th style="padding:6px;text-align:left;">Item</th>
          <th style="padding:6px;width:65px;">HSN</th>
          <th style="padding:6px;width:72px;">Quantity</th>
          <th style="padding:6px;width:78px;text-align:right;">Rate</th>
          <th style="padding:6px;width:96px;text-align:right;">Tax/Unit</th>
          <th style="padding:6px;width:90px;text-align:right;">Amount</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot>
          ${doc.discountTotal > 0 ? `<tr><td colspan="6" class="num" style="padding:4px 6px;"><b>Discount</b></td><td class="num" style="padding:4px 6px;">- ${fmtMoney(doc.discountTotal)}</td></tr>` : ''}
          <tr style="background:#fef2f2;font-weight:900;border-top:1.5px solid ${accent};border-bottom:1.5px solid ${accent};">
            <td colspan="3" style="padding:6px 8px;">TOTAL</td>
            <td class="ctr" style="padding:6px;">${doc.totalQty}</td>
            <td></td>
            <td class="num" style="padding:6px;">${fmtMoney(doc.hsnMatrix.totalTax)}</td>
            <td class="num" style="padding:6px 8px;color:${accent};font-size:12px;">${fmtMoney(doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      ${balanceStripHtml(doc, '#d1d5db')}
      <div style="padding:6px 8px;">${renderHsnMatrixHtml(doc, accent, '#fef2f2')}</div>
      ${doc.remark ? `<div style="padding:5px 10px;border-top:1px solid #d1d5db;font-size:9.5px;"><b>Remark:</b> ${escapeHtml(doc.remark)}</div>` : ''}
      <div class="no-break" style="display:grid;grid-template-columns:1fr 1fr auto;gap:12px;padding:10px 12px;border-top:1px solid #d1d5db;font-size:9.5px;align-items:end;">
        <div><b>Terms &amp; Conditions</b><div>${escapeHtml(doc.terms || doc.footerNote)}</div></div>
        <div style="display:flex;gap:10px;align-items:center;"><div><b>Bank Details</b>${bankLinesHtml(doc)}</div>${renderResponsiveQrBlock(doc, { sizePx: 72 })}</div>
        <div>${sigHtml(doc)}</div>
      </div>
    </div>
  </body></html>`;
}

function renderCorporateTeal(doc: NormalizedPrintDocument, accent: string): string {
  const isInter = doc.isInterState;
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border:1px solid #334155;padding:4px;">${it.index}</td>
        <td style="border:1px solid #334155;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border:1px solid #334155;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="ctr" style="border:1px solid #334155;padding:4px;">${it.qty} ${escapeHtml(it.unit)}</td>
        <td class="num" style="border:1px solid #334155;padding:4px;">${fmtNum(it.rate)}</td>
        <td class="num" style="border:1px solid #334155;padding:4px;">${fmtNum(it.taxable)}</td>
        <td class="num" style="border:1px solid #334155;padding:4px;">${it.taxRate.toFixed(2)}%</td>
        <td class="num" style="border:1px solid #334155;padding:4px;">${fmtNum(it.taxAmt)}</td>
        <td class="num" style="border:1px solid #334155;padding:4px;font-weight:700;">${fmtNum(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_corporate_teal">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;">
      <div style="flex:1;padding-right:12px;">
        <div style="font-size:21px;font-weight:900;text-transform:uppercase;color:#1e293b;letter-spacing:0.03em;">${escapeHtml(doc.companyName)}</div>
        <div style="background:${accent};color:#fff;font-size:10px;font-weight:700;padding:3px 10px;margin:4px 0;display:inline-block;">${escapeHtml(doc.companyTagline || 'GST Billing & Industrial Supply')}</div>
        <div style="font-size:9.5px;color:#334155;">${escapeHtml(doc.companyAddress)}</div>
      </div>
      <div style="text-align:right;font-size:9.5px;">
        ${logoHtml(doc, 48)}
        ${doc.companyPhone ? `<div><b>Tel:</b> ${escapeHtml(doc.companyPhone)}</div>` : ''}
        ${doc.companyEmail ? `<div><b>Email:</b> ${escapeHtml(doc.companyEmail)}</div>` : ''}
      </div>
    </div>
    <div style="border:1.5px solid #0f172a;">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1.5px solid #0f172a;padding:4px 8px;background:#f8fafc;">
        <div style="font-size:10px;font-weight:700;">${doc.companyPan ? `PAN: ${escapeHtml(doc.companyPan)}` : ''}</div>
        <div style="font-size:14px;font-weight:900;letter-spacing:0.06em;">${escapeHtml(doc.docTitle)}</div>
        <div style="text-align:right;font-size:9px;font-weight:700;">${escapeHtml(doc.copyLabel)}</div>
      </div>
      <div style="display:grid;grid-template-columns:1.2fr 1fr 0.8fr;border-bottom:1.5px solid #0f172a;font-size:9.5px;">
        <div style="padding:6px 8px;border-right:1px solid #0f172a;">
          <div style="font-weight:700;border-bottom:1px solid #cbd5e1;margin-bottom:3px;color:${accent};">Customer Detail</div>
          <div><b>M/S:</b> ${escapeHtml(doc.partyName)}</div>
          <div>${escapeHtml(doc.partyAddress)}</div>
          ${doc.partyGstin ? `<div><b>GSTIN:</b> ${escapeHtml(doc.partyGstin)}</div>` : ''}
          ${doc.placeOfSupply ? `<div><b>POS:</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}
        </div>
        <div style="padding:6px 8px;border-right:1px solid #0f172a;">
          <div><b>Invoice No.:</b> ${escapeHtml(doc.invoiceNo)}</div>
          ${doc.challanNo ? `<div><b>Challan No:</b> ${escapeHtml(doc.challanNo)}</div>` : ''}
          ${doc.ewayBillNo ? `<div><b>E-Way Bill:</b> ${escapeHtml(doc.ewayBillNo)}</div>` : ''}
          ${doc.transportName ? `<div><b>Transport:</b> ${escapeHtml(doc.transportName)}</div>` : ''}
          <div><b>Mode:</b> ${escapeHtml(doc.paymentMode)}</div>
        </div>
        <div style="padding:6px 8px;">
          <div><b>Invoice Date:</b> ${escapeHtml(doc.date)}</div>
          ${doc.dueDate ? `<div><b>Due Date:</b> ${escapeHtml(doc.dueDate)}</div>` : ''}
        </div>
      </div>
      <table>
        <thead><tr style="background:#f0fdfa;color:#0f172a;">
          <th style="border:1px solid #334155;padding:4px;width:28px;">Sr.</th>
          <th style="border:1px solid #334155;padding:4px;text-align:left;">Name of Product / Service</th>
          <th style="border:1px solid #334155;padding:4px;width:58px;">HSN</th>
          <th style="border:1px solid #334155;padding:4px;width:62px;">Qty</th>
          <th style="border:1px solid #334155;padding:4px;width:68px;text-align:right;">Rate</th>
          <th style="border:1px solid #334155;padding:4px;width:72px;text-align:right;">Taxable</th>
          <th style="border:1px solid #334155;padding:4px;width:50px;text-align:right;">${isInter ? 'IGST%' : 'GST%'}</th>
          <th style="border:1px solid #334155;padding:4px;width:68px;text-align:right;">Tax Amt</th>
          <th style="border:1px solid #334155;padding:4px;width:74px;text-align:right;">Total</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr style="font-weight:800;background:#f8fafc;">
            <td colspan="3" style="border:1px solid #334155;padding:4px;text-align:right;">Total</td>
            <td class="ctr" style="border:1px solid #334155;padding:4px;">${doc.totalQty}</td>
            <td style="border:1px solid #334155;"></td>
            <td class="num" style="border:1px solid #334155;padding:4px;">${fmtNum(doc.hsnMatrix.totalTaxable)}</td>
            <td style="border:1px solid #334155;"></td>
            <td class="num" style="border:1px solid #334155;padding:4px;">${fmtNum(doc.hsnMatrix.totalTax)}</td>
            <td class="num" style="border:1px solid #334155;padding:4px;">${fmtNum(doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      <div class="no-break" style="display:grid;grid-template-columns:1.35fr 0.85fr;border-top:1.5px solid #0f172a;font-size:9.5px;">
        <div style="border-right:1px solid #0f172a;">
          <div style="padding:5px 8px;border-bottom:1px solid #0f172a;"><b>Total in words:</b> ${escapeHtml(doc.amountInWords.toUpperCase())}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 8px;">
            <div><b style="color:${accent};">Bank Details</b>${bankLinesHtml(doc)}</div>
            ${renderResponsiveQrBlock(doc, { sizePx: 88, label: 'Pay using UPI' })}
          </div>
          <div style="padding:5px 8px;border-top:1px solid #0f172a;"><b>Terms &amp; Conditions:</b> ${escapeHtml(doc.terms || doc.footerNote)}</div>
        </div>
        <div style="display:flex;flex-direction:column;justify-content:space-between;">
          <div style="padding:6px 8px;">
            <div style="display:flex;justify-content:space-between;"><span>Taxable Amount</span><span>${fmtNum(doc.hsnMatrix.totalTaxable)}</span></div>
            <div style="display:flex;justify-content:space-between;"><span>Add: ${isInter ? 'IGST' : 'CGST + SGST'}</span><span>${fmtNum(doc.hsnMatrix.totalTax)}</span></div>
            ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;"><span>Round Off</span><span>${fmtNum(doc.roundOff)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-weight:900;font-size:12px;border-top:1px solid #0f172a;padding-top:3px;color:${accent};"><span>Total After Tax</span><span>${fmtMoney(doc.grandTotal)}</span></div>
            <div style="text-align:right;font-size:8.5px;font-weight:700;">(E &amp; O.E.)</div>
          </div>
          <div style="padding:6px 8px;border-top:1px solid #0f172a;text-align:center;">
            <div style="font-size:8px;color:#64748b;font-style:italic;margin-bottom:8px;">This is a computer generated invoice</div>
            ${sigHtml(doc)}
          </div>
        </div>
      </div>
      <div style="padding:6px 8px;border-top:1px solid #0f172a;">${renderHsnMatrixHtml(doc, accent, '#f0fdfa')}</div>
    </div>
    <div style="font-size:9.5px;margin-top:4px;color:${accent};font-weight:600;">${escapeHtml(doc.greetingText || 'Thank you for shopping with us!')}</div>
  </body></html>`;
}

function renderTallyEinvoice(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-right:1px solid #000;padding:4px;">${it.index}</td>
        <td style="border-right:1px solid #000;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border-right:1px solid #000;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="num" style="border-right:1px solid #000;padding:4px;"><b>${it.qty} ${escapeHtml(it.unit)}</b></td>
        <td class="num" style="border-right:1px solid #000;padding:4px;">${fmtNum(it.rate)}</td>
        <td class="ctr" style="border-right:1px solid #000;padding:4px;">${escapeHtml(it.unit)}</td>
        <td class="num" style="border-right:1px solid #000;padding:4px;">${it.discountPct ? `${it.discountPct}%` : ''}</td>
        <td class="num" style="padding:4px;"><b>${fmtNum(it.taxable)}</b></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_tally_einvoice">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">
      <div style="flex:1;">
        <div style="text-align:center;font-size:15px;font-weight:800;margin-bottom:4px;">${escapeHtml(doc.docTitle)}</div>
        ${doc.irn ? `<div style="font-size:9px;"><b>IRN:</b> ${escapeHtml(doc.irn)}<br/>${doc.ackNo ? `<b>Ack No.:</b> ${escapeHtml(doc.ackNo)}` : ''} ${doc.ackDate ? `<b>Ack Date:</b> ${escapeHtml(doc.ackDate)}` : ''}</div>` : ''}
      </div>
      <div>${renderResponsiveQrBlock(doc, { sizePx: 76, label: doc.irn ? 'e-Invoice' : 'UPI QR' })}</div>
    </div>
    <div style="border:1.5px solid #000;">
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #000;font-size:9.5px;">
        <div style="border-right:1px solid #000;">
          <div style="padding:5px 7px;border-bottom:1px solid #000;"><b>${escapeHtml(doc.companyName)}</b><div>${escapeHtml(doc.companyAddress)}</div>${doc.companyGstin ? `<div>GSTIN/UIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}${doc.companyState ? `<div>State Name: ${escapeHtml(doc.companyState)}</div>` : ''}</div>
          <div style="padding:5px 7px;border-bottom:1px solid #000;"><div style="font-size:8.5px;color:#374151;">Consignee (Ship to)</div><b>${escapeHtml(doc.shipToName || doc.partyName)}</b><div>${escapeHtml(doc.shipToAddress || doc.partyAddress)}</div></div>
          <div style="padding:5px 7px;"><div style="font-size:8.5px;color:#374151;">Buyer (Bill to)</div><b>${escapeHtml(doc.partyName)}</b><div>${escapeHtml(doc.partyAddress)}</div>${doc.partyGstin ? `<div>GSTIN/UIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}</div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;">
          <div style="padding:4px 6px;border-right:1px solid #000;border-bottom:1px solid #000;">Invoice No.<br/><b>${escapeHtml(doc.invoiceNo)}</b></div>
          <div style="padding:4px 6px;border-bottom:1px solid #000;">Dated<br/><b>${escapeHtml(doc.date)}</b></div>
          <div style="padding:4px 6px;border-right:1px solid #000;border-bottom:1px solid #000;">Mode/Terms<br/><b>${escapeHtml(doc.paymentMode)}</b></div>
          <div style="padding:4px 6px;border-bottom:1px solid #000;">Buyer's Order No.<br/><b>${escapeHtml(doc.orderNo || '-')}</b></div>
          <div style="padding:4px 6px;border-right:1px solid #000;border-bottom:1px solid #000;">Dispatch Doc No.<br/><b>${escapeHtml(doc.dispatchDocNo || '-')}</b></div>
          <div style="padding:4px 6px;border-bottom:1px solid #000;">Vehicle / Transport<br/><b>${escapeHtml(doc.vehicleNo || doc.transportName || '-')}</b></div>
          <div style="grid-column:span 2;padding:4px 6px;">Terms of Delivery<br/><b>${escapeHtml(doc.deliveryTerms || doc.placeOfSupply || '-')}</b></div>
        </div>
      </div>
      <table>
        <thead><tr style="border-bottom:1px solid #000;">
          <th style="border-right:1px solid #000;padding:4px;width:28px;">Sl No.</th>
          <th style="border-right:1px solid #000;padding:4px;text-align:left;">Description of Goods</th>
          <th style="border-right:1px solid #000;padding:4px;width:62px;">HSN/SAC</th>
          <th style="border-right:1px solid #000;padding:4px;width:68px;">Quantity</th>
          <th style="border-right:1px solid #000;padding:4px;width:62px;text-align:right;">Rate</th>
          <th style="border-right:1px solid #000;padding:4px;width:40px;">per</th>
          <th style="border-right:1px solid #000;padding:4px;width:46px;text-align:right;">Disc %</th>
          <th style="padding:4px;width:82px;text-align:right;">Amount</th>
        </tr></thead>
        <tbody>
          ${rows}
          ${doc.hsnMatrix.totalCgst > 0 ? `<tr><td colspan="7" class="num" style="border-right:1px solid #000;padding:2px 8px;"><i><b>CGST</b></i></td><td class="num" style="padding:2px 4px;">${fmtNum(doc.hsnMatrix.totalCgst)}</td></tr>` : ''}
          ${doc.hsnMatrix.totalSgst > 0 ? `<tr><td colspan="7" class="num" style="border-right:1px solid #000;padding:2px 8px;"><i><b>SGST</b></i></td><td class="num" style="padding:2px 4px;">${fmtNum(doc.hsnMatrix.totalSgst)}</td></tr>` : ''}
          ${doc.hsnMatrix.totalIgst > 0 ? `<tr><td colspan="7" class="num" style="border-right:1px solid #000;padding:2px 8px;"><i><b>IGST</b></i></td><td class="num" style="padding:2px 4px;">${fmtNum(doc.hsnMatrix.totalIgst)}</td></tr>` : ''}
          <tr style="border-top:1px solid #000;font-weight:800;">
            <td colspan="3" class="num" style="border-right:1px solid #000;padding:4px;">Total</td>
            <td class="num" style="border-right:1px solid #000;padding:4px;">${doc.totalQty}</td>
            <td colspan="3" style="border-right:1px solid #000;"></td>
            <td class="num" style="padding:4px;font-size:12px;">${fmtMoney(doc.grandTotal)}</td>
          </tr>
        </tbody>
      </table>
      <div style="border-top:1px solid #000;padding:4px 7px;font-size:9.5px;display:flex;justify-content:space-between;">
        <div>Amount Chargeable (in words): <b>${escapeHtml(doc.amountInWords)}</b></div>
        <div><i>E. &amp; O.E</i></div>
      </div>
      <div style="padding:0 4px 4px;">${renderHsnMatrixHtml(doc, accent, '#f3f4f6')}</div>
      <div style="padding:3px 7px;font-size:9.5px;">Tax Amount (in words): <b>${escapeHtml(doc.taxInWords)}</b></div>
      <div class="no-break" style="display:grid;grid-template-columns:1fr 1fr;border-top:1px solid #000;font-size:9px;">
        <div style="padding:6px 7px;border-right:1px solid #000;"><b><u>Declaration</u></b><div>We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.</div></div>
        <div style="padding:6px 7px;">${sigHtml(doc)}</div>
      </div>
    </div>
    <div style="text-align:center;font-size:8.5px;margin-top:3px;color:#374151;">This is a Computer Generated Invoice</div>
  </body></html>`;
}

function renderWavePremium(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${it.index}</td>
        <td style="border:1px solid #cbd5e1;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${escapeHtml(it.code)}</td>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${it.qty}</td>
        <td class="ctr" style="border:1px solid #cbd5e1;padding:4px;">${escapeHtml(it.unit)}</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${fmtMoney(it.rate)}</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${it.discountAmt ? `${fmtMoney(it.discountAmt)} (${it.discountPct}%)` : '-'}</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;">${fmtMoney(it.taxAmt)} (${it.taxRate}%)</td>
        <td class="num" style="border:1px solid #cbd5e1;padding:4px;font-weight:700;">${fmtMoney(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_wave_premium">
    <svg viewBox="0 0 800 92" preserveAspectRatio="none" style="width:100%;height:78px;display:block;">
      <path d="M0,0 L800,0 L800,48 L360,48 C290,48 270,84 190,84 L0,84 Z" fill="#1e293b"/>
      <path d="M260,0 L800,0 L800,52 L420,52 C340,52 320,8 260,0 Z" fill="${escapeHtml(accent)}"/>
      <text x="20" y="54" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="800">${escapeHtml(doc.companyName)}</text>
      <text x="780" y="32" fill="#ffffff" text-anchor="end" font-family="Segoe UI, Arial, sans-serif" font-size="11">${escapeHtml(doc.companyPhone)}${doc.companyEmail ? '  |  ' + escapeHtml(doc.companyEmail) : ''}</text>
    </svg>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;padding:10px 4px;">
      <div>
        <div style="font-size:10px;color:${accent};font-weight:700;">Bill To:</div>
        <div style="font-size:15px;font-weight:800;">${escapeHtml(doc.partyName)}</div>
        <div style="font-size:9.5px;color:#475569;">${escapeHtml(doc.partyAddress)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:18px;font-weight:800;">${escapeHtml(doc.docTitle)}</div>
        <div style="font-size:10px;"><b>Invoice No.:</b> ${escapeHtml(doc.invoiceNo)}</div>
        <div style="font-size:10px;"><b>Date:</b> ${escapeHtml(doc.date)}</div>
      </div>
    </div>
    <table>
      <thead><tr style="background:${accent};color:#fff;font-size:9.5px;">
        <th style="padding:5px;border:1px solid ${accent};">#</th>
        <th style="padding:5px;border:1px solid ${accent};text-align:left;">Item name</th>
        <th style="padding:5px;border:1px solid ${accent};">Code</th>
        <th style="padding:5px;border:1px solid ${accent};">HSN</th>
        <th style="padding:5px;border:1px solid ${accent};">Qty</th>
        <th style="padding:5px;border:1px solid ${accent};">Unit</th>
        <th style="padding:5px;border:1px solid ${accent};text-align:right;">Price</th>
        <th style="padding:5px;border:1px solid ${accent};text-align:right;">Discount</th>
        <th style="padding:5px;border:1px solid ${accent};text-align:right;">GST</th>
        <th style="padding:5px;border:1px solid ${accent};text-align:right;">Amount</th>
      </tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr style="background:${accent};color:#fff;font-weight:800;">
        <td colspan="4" style="padding:5px;">Total</td>
        <td class="ctr" style="padding:5px;">${doc.totalQty}</td>
        <td colspan="2"></td>
        <td class="num" style="padding:5px;">${fmtMoney(doc.discountTotal)}</td>
        <td class="num" style="padding:5px;">${fmtMoney(doc.hsnMatrix.totalTax)}</td>
        <td class="num" style="padding:5px;">${fmtMoney(doc.grandTotal)}</td>
      </tr></tfoot>
    </table>
    <div class="no-break" style="display:grid;grid-template-columns:1.1fr 0.9fr;gap:14px;margin-top:10px;">
      <div style="font-size:9.5px;">
        <div style="font-weight:700;color:${accent};">Invoice Amount In Words</div>
        <div style="margin-bottom:8px;">${escapeHtml(doc.amountInWords)}</div>
        <div style="font-weight:700;color:${accent};">Terms And Conditions</div>
        <div style="margin-bottom:10px;">${escapeHtml(doc.terms || doc.footerNote)}</div>
        <div style="display:flex;gap:12px;align-items:center;"><div>${bankLinesHtml(doc)}</div>${renderResponsiveQrBlock(doc, { sizePx: 72 })}</div>
        <div style="margin-top:16px;">${sigHtml(doc)}</div>
      </div>
      <div style="border:1px solid #cbd5e1;font-size:10px;">
        <div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px solid #e2e8f0;"><span>Sub Total</span><span>${fmtMoney(doc.subTotal)}</span></div>
        ${doc.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px solid #e2e8f0;"><span>Discount</span><span>-${fmtMoney(doc.discountTotal)}</span></div>` : ''}
        ${doc.slabSummary.map((s) => `<div style="display:flex;justify-content:space-between;padding:3px 8px;border-bottom:1px solid #e2e8f0;"><span>${escapeHtml(s.label)}</span><span>${fmtMoney(s.amount)}</span></div>`).join('')}
        ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;padding:3px 8px;border-bottom:1px solid #e2e8f0;"><span>Round off</span><span>${fmtMoney(doc.roundOff)}</span></div>` : ''}
        <div style="display:flex;justify-content:space-between;padding:6px 8px;background:${accent};color:#fff;font-weight:800;font-size:12px;"><span>Total</span><span>${fmtMoney(doc.grandTotal)}</span></div>
        <div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px solid #e2e8f0;"><span>Received</span><span>${fmtMoney(doc.receivedAmount)}</span></div>
        <div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px solid #e2e8f0;"><span>Balance</span><span>${fmtMoney(doc.balanceAmount)}</span></div>
        <div style="display:flex;justify-content:space-between;padding:4px 8px;"><span>Payment Mode</span><b>${escapeHtml(doc.paymentMode)}</b></div>
      </div>
    </div>
    <div style="padding:6px 0;">${renderHsnMatrixHtml(doc, accent, '#fff1f2')}</div>
    <svg viewBox="0 0 800 22" preserveAspectRatio="none" style="width:100%;height:18px;display:block;margin-top:12px;">
      <path d="M0,10 L320,10 C340,10 350,22 380,22 L0,22 Z" fill="${escapeHtml(accent)}"/>
      <path d="M300,22 C330,22 340,0 410,0 L800,0 L800,22 Z" fill="#1e293b"/>
    </svg>
  </body></html>`;
}

function renderSkyExecutive(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-left:1px solid #94a3b8;border-right:1px solid #cbd5e1;padding:4px;">${it.index}</td>
        <td style="border-right:1px solid #cbd5e1;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border-right:1px solid #cbd5e1;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="ctr" style="border-right:1px solid #cbd5e1;padding:4px;">${it.qty} ${escapeHtml(it.unit)}</td>
        <td class="num" style="border-right:1px solid #cbd5e1;padding:4px;">${fmtNum(it.rate)}</td>
        <td class="num" style="border-right:1px solid #cbd5e1;padding:4px;">${fmtNum(it.taxable)}</td>
        <td class="ctr" style="border-right:1px solid #cbd5e1;padding:4px;">${it.taxRate}%</td>
        <td class="num" style="border-right:1px solid #cbd5e1;padding:4px;">${fmtNum(it.taxAmt)}</td>
        <td class="num" style="border-right:1px solid #94a3b8;padding:4px;font-weight:700;">${fmtNum(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_sky_executive">
    <div style="display:flex;justify-content:space-between;font-size:9px;margin-bottom:4px;color:#475569;"><span>&nbsp;</span><b>${escapeHtml(doc.docTitle)}</b><span>${escapeHtml(doc.copyLabel)}</span></div>
    <div style="border:1px solid #94a3b8;">
      <div style="display:flex;gap:12px;align-items:center;padding:10px;border-bottom:1px solid #94a3b8;">
        ${logoHtml(doc, 54)}
        <div>
          ${doc.companyGstin ? `<div style="font-size:9.5px;"><b>GSTIN:</b> ${escapeHtml(doc.companyGstin)}</div>` : ''}
          <div style="font-size:18px;font-weight:800;color:#0f172a;">${escapeHtml(doc.companyName)}</div>
          <div style="font-size:9.5px;color:#334155;">${escapeHtml(doc.companyAddress)}</div>
          <div style="font-size:9.5px;color:#334155;">${doc.companyPhone ? `Contact: ${escapeHtml(doc.companyPhone)}` : ''}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1.1fr 0.9fr;border-bottom:1px solid #94a3b8;font-size:9.5px;">
        <div style="border-right:1px solid #94a3b8;">
          <div style="background:#e0f2fe;padding:3px 8px;font-weight:700;color:${accent};">Bill To</div>
          <div style="padding:5px 8px;"><b>${escapeHtml(doc.partyName)}</b><div>${escapeHtml(doc.partyAddress)}</div>${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}</div>
          <div style="background:#e0f2fe;padding:3px 8px;font-weight:700;color:${accent};">Ship To</div>
          <div style="padding:5px 8px;"><b>${escapeHtml(doc.shipToName || doc.partyName)}</b><div>${escapeHtml(doc.shipToAddress || doc.partyAddress)}</div></div>
        </div>
        <div style="padding:6px 8px;line-height:1.5;">
          <div><b># Inv. No.:</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div><b>Inv. Date:</b> ${escapeHtml(doc.date)}</div>
          <div><b>Payment Mode:</b> ${escapeHtml(doc.paymentMode)}</div>
          <div><b>Reverse Charge:</b> ${doc.reverseCharge ? 'YES' : 'NO'}</div>
          ${doc.orderNo ? `<div><b>Order No:</b> ${escapeHtml(doc.orderNo)}</div>` : ''}
          ${doc.vehicleNo ? `<div><b>Vehicle No:</b> ${escapeHtml(doc.vehicleNo)}</div>` : ''}
          ${doc.transportName ? `<div><b>Transport:</b> ${escapeHtml(doc.transportName)}</div>` : ''}
        </div>
      </div>
      <table>
        <thead><tr style="background:#e0f2fe;color:#0f172a;border-bottom:1px solid #94a3b8;">
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:28px;">Sr</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;text-align:left;">Goods &amp; Service Description</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:56px;">HSN</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:62px;">Qty</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:66px;text-align:right;">Rate</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:70px;text-align:right;">Taxable</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:44px;">GST%</th>
          <th style="padding:4px;border-right:1px solid #cbd5e1;width:64px;text-align:right;">Tax Amt</th>
          <th style="padding:4px;width:74px;text-align:right;">Total</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="no-break" style="display:grid;grid-template-columns:1.1fr 0.9fr;border-top:1px solid #94a3b8;font-size:9.5px;">
        <div style="border-right:1px solid #94a3b8;padding:6px 8px;">
          <b style="color:${accent};">Our Bank Details</b>${bankLinesHtml(doc)}
          <div style="margin-top:6px;"><b>Invoice Total in Words</b><div>${escapeHtml(doc.amountInWords)}</div></div>
        </div>
        <div>
          <div style="background:#e0f2fe;padding:3px 8px;font-weight:800;display:flex;justify-content:space-between;color:${accent};"><span>SUMMARY</span><span>AMOUNT</span></div>
          <div style="padding:4px 8px;line-height:1.5;">
            ${doc.hsnMatrix.totalCgst > 0 ? `<div style="display:flex;justify-content:space-between;"><span>CGST Amt</span><span>${fmtNum(doc.hsnMatrix.totalCgst)}</span></div>` : ''}
            ${doc.hsnMatrix.totalSgst > 0 ? `<div style="display:flex;justify-content:space-between;"><span>SGST Amt</span><span>${fmtNum(doc.hsnMatrix.totalSgst)}</span></div>` : ''}
            ${doc.hsnMatrix.totalIgst > 0 ? `<div style="display:flex;justify-content:space-between;"><span>IGST Amt</span><span>${fmtNum(doc.hsnMatrix.totalIgst)}</span></div>` : ''}
            ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;"><span>Round Off</span><span>${fmtNum(doc.roundOff)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-weight:900;background:#e0f2fe;padding:3px 5px;margin-top:3px;color:${accent};"><span>Total Amount</span><span>${fmtMoney(doc.grandTotal)}</span></div>
          </div>
        </div>
      </div>
      <div style="padding:6px 8px;border-top:1px solid #94a3b8;">${renderHsnMatrixHtml(doc, accent, '#e0f2fe')}</div>
      <div class="no-break" style="display:grid;grid-template-columns:1fr auto 1fr;gap:10px;padding:8px;border-top:1px solid #94a3b8;align-items:end;font-size:9px;">
        <div><b>Declaration</b><div>${escapeHtml(doc.terms || doc.footerNote)}</div><div>E. &amp; O.E.</div></div>
        <div>${renderResponsiveQrBlock(doc, { sizePx: 74 })}</div>
        <div>${sigHtml(doc)}</div>
      </div>
    </div>
    <div style="text-align:center;font-size:9.5px;margin-top:4px;font-weight:600;color:${accent};">${escapeHtml(doc.greetingText || 'Thank You For Business With Us!')}</div>
  </body></html>`;
}

function renderBlueprintGrid(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-right:1px solid #64748b;padding:4px;">${it.index}</td>
        <td style="border-right:1px solid #64748b;padding:4px;">${escapeHtml(it.name)}</td>
        <td class="ctr" style="border-right:1px solid #64748b;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="num" style="border-right:1px solid #64748b;padding:4px;">${it.qty.toFixed(2)}</td>
        <td class="ctr" style="border-right:1px solid #64748b;padding:4px;">${escapeHtml(it.unit)}</td>
        <td class="num" style="border-right:1px solid #64748b;padding:4px;">${fmtNum(it.rate)}</td>
        <td class="num" style="border-right:1px solid #64748b;padding:4px;">${fmtNum(it.discountAmt)}</td>
        <td class="num" style="border-right:1px solid #64748b;padding:4px;">${it.taxRate.toFixed(2)}</td>
        <td class="num" style="padding:4px;">${fmtNum(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_blueprint_grid" style="background:#dbeafe;padding:8px;">
    <div style="border:1.5px solid #475569;min-height:92vh;display:flex;flex-direction:column;font-family:Georgia, 'Times New Roman', serif;">
      <div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px solid #475569;font-size:9.5px;">
        <span>Page No. 1 of 1</span><b>${escapeHtml(doc.docTitle)}</b><span>${escapeHtml(doc.copyLabel)}</span>
      </div>
      <div style="text-align:center;padding:8px;border-bottom:1px solid #475569;">
        <div style="font-size:18px;font-weight:800;color:#0f172a;">${escapeHtml(doc.companyName)}</div>
        <div style="font-size:10px;">${escapeHtml(doc.companyAddress)}</div>
        <div style="font-size:9.5px;">${doc.companyPhone ? `Mobile: ${escapeHtml(doc.companyPhone)}` : ''}</div>
        <div style="font-size:9.5px;">${doc.companyGstin ? `GSTIN: ${escapeHtml(doc.companyGstin)}` : ''}${doc.companyPan ? ` | PAN: ${escapeHtml(doc.companyPan)}` : ''}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #475569;font-size:10px;">
        <div style="padding:6px 8px;border-right:1px solid #475569;"><b>Billing Details</b><div><b>${escapeHtml(doc.partyName)}</b></div><div>${escapeHtml(doc.partyAddress)}</div></div>
        <div style="padding:6px 8px;">
          <div>Invoice Number : <b>${escapeHtml(doc.invoiceNo)}</b></div>
          <div>Invoice Date : <b>${escapeHtml(doc.date)}</b></div>
          ${doc.placeOfSupply ? `<div>Place of Supply : <b>${escapeHtml(doc.placeOfSupply)}</b></div>` : ''}
          <div>Reverse Charge : <b>${doc.reverseCharge ? 'Yes' : 'No'}</b></div>
        </div>
      </div>
      <div style="flex:1;display:flex;flex-direction:column;">
        <table>
          <thead><tr style="border-bottom:1px solid #475569;color:${accent};">
            <th style="border-right:1px solid #64748b;padding:4px;width:28px;">Sr.</th>
            <th style="border-right:1px solid #64748b;padding:4px;text-align:left;">Item Description</th>
            <th style="border-right:1px solid #64748b;padding:4px;width:62px;">HSN</th>
            <th style="border-right:1px solid #64748b;padding:4px;width:54px;text-align:right;">Qty</th>
            <th style="border-right:1px solid #64748b;padding:4px;width:48px;">Unit</th>
            <th style="border-right:1px solid #64748b;padding:4px;width:62px;text-align:right;">Price</th>
            <th style="border-right:1px solid #64748b;padding:4px;width:56px;text-align:right;">Disc.</th>
            <th style="border-right:1px solid #64748b;padding:4px;width:48px;text-align:right;">GST%</th>
            <th style="padding:4px;width:76px;text-align:right;">Amount (₹)</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div style="border-top:1px solid #475569;display:flex;justify-content:space-between;padding:5px 10px;font-weight:800;font-size:12px;">
        <span>Total</span><span>${fmtNum(doc.grandTotal)}</span>
      </div>
      <div style="border-top:1px solid #475569;padding:4px 8px;font-size:10px;">${escapeHtml(doc.amountInWords)}</div>
      <div style="padding:4px 8px;border-top:1px solid #475569;">${renderHsnMatrixHtml(doc, accent, '#eff6ff')}</div>
      <div class="no-break" style="display:grid;grid-template-columns:1fr 1fr 1fr;border-top:1px solid #475569;font-size:9.5px;">
        <div style="padding:6px 8px;border-right:1px solid #475569;"><b>Terms &amp; Conditions</b><div>E &amp; O.E.</div><div>${escapeHtml(doc.terms || doc.footerNote)}</div></div>
        <div style="padding:6px 8px;border-right:1px solid #475569;display:flex;gap:8px;align-items:center;"><div>${bankLinesHtml(doc)}</div>${renderResponsiveQrBlock(doc, { sizePx: 66 })}</div>
        <div style="padding:6px 8px;">${sigHtml(doc)}</div>
      </div>
    </div>
  </body></html>`;
}

function renderModernGarments(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:4px;">${it.index}</td>
        <td style="border-bottom:1px solid #e2e8f0;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:4px;">${escapeHtml(it.size || it.batch || '-')}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:4px;">${it.qty}</td>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:4px;">${escapeHtml(it.unit)}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:4px;">${it.mrp ? fmtNum(it.mrp) : '-'}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:4px;">${fmtNum(it.rate)}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:4px;">${it.discountPct}%</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:4px;">${it.taxRate}%</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:4px;font-weight:700;">${fmtNum(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_modern_garments">
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid ${accent};padding-bottom:6px;margin-bottom:8px;">
      <div>
        <div style="font-size:19px;font-weight:900;color:#0f172a;">${escapeHtml(doc.companyName)}</div>
        <div style="font-size:9.5px;color:#475569;">${doc.companyGstin ? `GSTIN: ${escapeHtml(doc.companyGstin)} | ` : ''}${doc.companyPan ? `PAN: ${escapeHtml(doc.companyPan)} | ` : ''}${escapeHtml(doc.companyPhone)}</div>
      </div>
      <div style="background:#eff6ff;color:${accent};font-weight:800;font-size:11px;padding:4px 10px;border-radius:4px;letter-spacing:0.04em;">${escapeHtml(doc.docTitle)}</div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;font-size:9.5px;">
      <div style="background:#eff6ff;border-radius:6px;padding:7px 10px;">
        <div style="color:${accent};font-weight:700;font-size:9px;">BILL TO</div>
        <div style="font-weight:800;font-size:11px;">${escapeHtml(doc.partyName)}</div>
        <div>${escapeHtml(doc.partyAddress)}</div>
        ${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}
      </div>
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:6px;padding:7px 10px;display:grid;grid-template-columns:1fr 1fr;gap:3px;">
        <div><b>Invoice #:</b> ${escapeHtml(doc.invoiceNo)}</div>
        <div><b>Date:</b> ${escapeHtml(doc.date)}</div>
        <div><b>POS:</b> ${escapeHtml(doc.placeOfSupply || '-')}</div>
        <div><b>Rev Charge:</b> ${doc.reverseCharge ? 'Yes' : 'No'}</div>
        ${doc.transportName ? `<div><b>Transport:</b> ${escapeHtml(doc.transportName)}</div>` : ''}
        ${doc.vehicleNo ? `<div><b>Vehicle:</b> ${escapeHtml(doc.vehicleNo)}</div>` : ''}
      </div>
    </div>
    <table>
      <thead><tr style="background:${accent};color:#fff;font-size:9px;">
        <th style="padding:5px;">S.No</th><th style="padding:5px;text-align:left;">Item Description</th><th style="padding:5px;">HSN</th><th style="padding:5px;">Size/Batch</th><th style="padding:5px;">Qty</th><th style="padding:5px;">Unit</th><th style="padding:5px;text-align:right;">MRP</th><th style="padding:5px;text-align:right;">Rate</th><th style="padding:5px;text-align:right;">Disc%</th><th style="padding:5px;text-align:right;">Tax%</th><th style="padding:5px;text-align:right;">Amount</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="no-break" style="display:grid;grid-template-columns:1.2fr 0.8fr;gap:12px;margin-top:8px;align-items:start;">
      <div>
        <div style="font-size:9.5px;margin-bottom:6px;color:${accent};font-weight:700;">${escapeHtml(doc.amountInWords)}</div>
        <div style="display:flex;gap:10px;align-items:center;font-size:9.5px;">${renderResponsiveQrBlock(doc, { sizePx: 74 })}<div><b>Bank Details</b>${bankLinesHtml(doc)}</div></div>
      </div>
      <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:8px 10px;font-size:10px;">
        <div style="display:flex;justify-content:space-between;"><span>Taxable</span><span>${fmtMoney(doc.hsnMatrix.totalTaxable)}</span></div>
        <div style="display:flex;justify-content:space-between;"><span>Total GST</span><span>${fmtMoney(doc.hsnMatrix.totalTax)}</span></div>
        <div style="display:flex;justify-content:space-between;font-weight:900;font-size:14px;color:${accent};margin-top:4px;border-top:1px solid #93c5fd;padding-top:4px;"><span>Grand Total</span><span>${fmtMoney(doc.grandTotal)}</span></div>
        <div style="display:flex;justify-content:space-between;font-size:9.5px;margin-top:2px;"><span>Invoice Balance</span><b>${fmtMoney(doc.balanceAmount)}</b></div>
      </div>
    </div>
    <div style="margin-top:8px;">${renderHsnMatrixHtml(doc, accent, '#eff6ff')}</div>
    <div class="no-break" style="display:flex;justify-content:space-between;align-items:end;margin-top:10px;font-size:9px;border-top:1px solid #cbd5e1;padding-top:6px;">
      <div><b>Terms &amp; Conditions</b><div>${escapeHtml(doc.terms || doc.footerNote)}</div></div>
      <div>${sigHtml(doc)}</div>
    </div>
  </body></html>`;
}

function renderMonoLaser(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-bottom:1px solid #d1d5db;padding:4px;">${it.index}</td>
        <td style="border-bottom:1px solid #d1d5db;padding:4px;"><b>${escapeHtml(it.name)}</b></td>
        <td class="ctr" style="border-bottom:1px solid #d1d5db;padding:4px;">${escapeHtml(it.hsn)}</td>
        <td class="ctr" style="border-bottom:1px solid #d1d5db;padding:4px;">${it.qty} ${escapeHtml(it.unit)}</td>
        <td class="num" style="border-bottom:1px solid #d1d5db;padding:4px;">${fmtMoney(it.rate)}</td>
        <td class="num" style="border-bottom:1px solid #d1d5db;padding:4px;">${fmtMoney(it.taxAmt)} (${it.taxRate}%)</td>
        <td class="num" style="border-bottom:1px solid #d1d5db;padding:4px;">${fmtMoney(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_mono_laser" style="color:#111827;">
    <div style="border:1px solid #111827;">
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #111827;padding:8px 10px;">
        <div>
          <div style="font-size:18px;font-weight:800;">${escapeHtml(doc.companyName)}</div>
          <div style="font-size:9.5px;">${escapeHtml(doc.companyAddress)}</div>
          <div style="font-size:9.5px;">${doc.companyGstin ? `GSTIN: ${escapeHtml(doc.companyGstin)}` : ''} ${doc.companyPan ? `| PAN: ${escapeHtml(doc.companyPan)}` : ''}</div>
        </div>
        <div style="text-align:right;font-size:10px;">
          <div style="font-size:14px;font-weight:800;">${escapeHtml(doc.docTitle)}</div>
          <div style="font-size:9px;color:#4b5563;">${escapeHtml(doc.copyLabel)}</div>
          <div><b>Invoice No:</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div><b>Date:</b> ${escapeHtml(doc.date)}</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #111827;font-size:9.5px;padding:6px 10px;">
        <div><b>BILL TO:</b> ${escapeHtml(doc.partyName)} — ${escapeHtml(doc.partyAddress)}</div>
        <div style="text-align:right;"><b>Mode:</b> ${escapeHtml(doc.paymentMode)}</div>
      </div>
      <table>
        <thead><tr style="background:#f3f4f6;border-bottom:1px solid #111827;">
          <th style="padding:4px;width:36px;">S.No</th><th style="padding:4px;text-align:left;">Item</th><th style="padding:4px;width:62px;">HSN</th><th style="padding:4px;width:68px;">Qty</th><th style="padding:4px;width:72px;text-align:right;">Rate</th><th style="padding:4px;width:90px;text-align:right;">Tax/Unit</th><th style="padding:4px;width:82px;text-align:right;">Amount</th>
        </tr></thead>
        <tbody>${rows}</tbody>
        <tfoot>
          ${doc.extraCharges > 0 ? `<tr><td colspan="6" class="num" style="padding:3px 6px;">Extra Charges</td><td class="num" style="padding:3px 6px;">${fmtMoney(doc.extraCharges)}</td></tr>` : ''}
          ${doc.discountTotal > 0 ? `<tr><td colspan="6" class="num" style="padding:3px 6px;">Discount</td><td class="num" style="padding:3px 6px;">-${fmtMoney(doc.discountTotal)}</td></tr>` : ''}
          <tr style="background:#f3f4f6;font-weight:800;border-top:1px solid #111827;">
            <td colspan="3" style="padding:5px 8px;">TOTAL</td><td class="ctr" style="padding:5px;">${doc.totalQty}</td><td></td><td class="num" style="padding:5px;">${fmtMoney(doc.hsnMatrix.totalTax)}</td><td class="num" style="padding:5px 8px;">${fmtMoney(doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      ${balanceStripHtml(doc, '#9ca3af')}
      <div style="padding:6px 8px;">${renderHsnMatrixHtml(doc, accent || '#111827', '#f3f4f6')}</div>
      <div class="no-break" style="display:grid;grid-template-columns:1fr 1fr auto;gap:10px;padding:8px 10px;border-top:1px solid #111827;font-size:9px;align-items:end;">
        <div><b>Terms</b><div>${escapeHtml(doc.terms || doc.footerNote)}</div></div>
        <div style="display:flex;gap:8px;align-items:center;"><div><b>Bank Details</b>${bankLinesHtml(doc)}</div>${renderResponsiveQrBlock(doc, { sizePx: 68 })}</div>
        <div>${sigHtml(doc)}</div>
      </div>
    </div>
  </body></html>`;
}

function renderCompactA5(doc: NormalizedPrintDocument, accent: string): string {
  const rows = doc.items
    .map(
      (it) => `<tr>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:2px 3px;">${it.index}</td>
        <td style="border-bottom:1px solid #e2e8f0;padding:2px 3px;">${escapeHtml(it.name)}</td>
        <td class="ctr" style="border-bottom:1px solid #e2e8f0;padding:2px 3px;">${it.qty}${escapeHtml(it.unit)}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:2px 3px;">${fmtNum(it.rate)}</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:2px 3px;">${it.taxRate}%</td>
        <td class="num" style="border-bottom:1px solid #e2e8f0;padding:2px 3px;font-weight:700;">${fmtNum(it.total)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A5', doc.orientation || 'portrait')}</style></head>
  <body data-template="regular_compact_a5">
    <div style="border:1px solid ${accent};padding:5px 7px;">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid ${accent};padding-bottom:4px;margin-bottom:4px;">
        <div><div style="font-size:13px;font-weight:800;color:${accent};">${escapeHtml(doc.companyName)}</div><div style="font-size:8.5px;">${escapeHtml(doc.companyPhone)}${doc.companyGstin ? ' | ' + escapeHtml(doc.companyGstin) : ''}</div></div>
        <div style="text-align:right;font-size:8.5px;"><b style="font-size:10.5px;">${escapeHtml(doc.docTitle)}</b><div>#${escapeHtml(doc.invoiceNo)} | ${escapeHtml(doc.date)}</div></div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:9px;margin-bottom:4px;"><span><b>Party:</b> ${escapeHtml(doc.partyName)}</span><span><b>Mode:</b> ${escapeHtml(doc.paymentMode)}</span></div>
      <table style="font-size:9px;">
        <thead><tr style="background:#f1f5f9;border-bottom:1px solid ${accent};">
          <th style="padding:2px;">#</th><th style="padding:2px;text-align:left;">Item</th><th style="padding:2px;">Qty</th><th style="padding:2px;text-align:right;">Rate</th><th style="padding:2px;text-align:right;">GST</th><th style="padding:2px;text-align:right;">Amt</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;padding-top:3px;border-top:1px solid ${accent};font-size:9.5px;">
        <span>${escapeHtml(doc.amountInWords)}</span>
        <b style="font-size:12px;color:${accent};">Total: ${fmtMoney(doc.grandTotal)}</b>
      </div>
      <div style="margin-top:4px;">${renderHsnMatrixHtml(doc, accent, '#f8fafc')}</div>
      <div class="no-break" style="display:flex;justify-content:space-between;align-items:end;margin-top:6px;font-size:8.5px;">
        <div>${bankLinesHtml(doc)}</div>
        <div>${renderResponsiveQrBlock(doc, { sizePx: 58 })}</div>
        <div>${sigHtml(doc)}</div>
      </div>
    </div>
  </body></html>`;
}

export function renderRegularTemplate(
  id: CanonicalRegularTemplateId,
  doc: NormalizedPrintDocument,
  accentOverride?: string
): string {
  const accent = getTemplateAccent(id, 'regular', accentOverride || doc.accentColor);
  switch (id) {
    case 'regular_crimson_retail': return renderCrimsonRetail(doc, accent);
    case 'regular_corporate_teal': return renderCorporateTeal(doc, accent);
    case 'regular_tally_einvoice': return renderTallyEinvoice(doc, accent);
    case 'regular_wave_premium': return renderWavePremium(doc, accent);
    case 'regular_sky_executive': return renderSkyExecutive(doc, accent);
    case 'regular_blueprint_grid': return renderBlueprintGrid(doc, accent);
    case 'regular_modern_garments': return renderModernGarments(doc, accent);
    case 'regular_mono_laser': return renderMonoLaser(doc, accent);
    case 'regular_compact_a5': return renderCompactA5(doc, accent);
    case 'regular_classic_gst':
    default: return renderClassicGst(doc, accent);
  }
}
