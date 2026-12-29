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

function dec(doc: NormalizedPrintDocument): number {
  return doc.flags?.showDecimal === false ? 0 : 2;
}

function money(doc: NormalizedPrintDocument, n: number): string {
  return fmtMoney(n, '₹', dec(doc));
}

function num(doc: NormalizedPrintDocument, n: number): string {
  return fmtNum(n, dec(doc));
}

function bankLinesHtml(doc: NormalizedPrintDocument): string {
  const parts: string[] = [];
  if (doc.bankHolder) parts.push(`<div><b>A/C Holder:</b> ${escapeHtml(doc.bankHolder)}</div>`);
  if (doc.bankName) parts.push(`<div><b>Bank:</b> ${escapeHtml(doc.bankName)}${doc.bankBranch ? ` (${escapeHtml(doc.bankBranch)})` : ''}</div>`);
  if (doc.bankAccountNo) parts.push(`<div><b>A/C No:</b> ${escapeHtml(doc.bankAccountNo)}</div>`);
  if (doc.bankIfsc) parts.push(`<div><b>IFSC:</b> ${escapeHtml(doc.bankIfsc)}</div>`);
  if (doc.upiId && !doc.isPurchaseDoc && doc.flags?.showUpiQr !== false) parts.push(`<div><b>UPI ID:</b> ${escapeHtml(doc.upiId)}</div>`);
  return parts.join('');
}

function logoHtml(doc: NormalizedPrintDocument, size = 44): string {
  if (doc.companyLogoUrl) {
    return `<img src="${escapeHtml(doc.companyLogoUrl)}" alt="Logo" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:4px;" />`;
  }
  return '';
}

function companyIdentityHtml(doc: NormalizedPrintDocument, accent: string, titleSize = '16px', inverted = false): string {
  const textCol = inverted ? '#ffffff' : '#334155';
  const nameCol = inverted ? '#ffffff' : accent;
  const metaParts: string[] = [];
  if (doc.flags.showCompanyPhone && doc.companyPhone) metaParts.push(`Ph: ${escapeHtml(doc.companyPhone)}`);
  if (doc.flags.showCompanyGstin && doc.companyGstin) metaParts.push(`GSTIN: ${escapeHtml(doc.companyGstin)}`);
  if (doc.flags.showCompanyGstin && doc.companyPan) metaParts.push(`PAN: ${escapeHtml(doc.companyPan)}`);
  return `
    ${doc.flags.showCompanyName ? `<div style="font-size:${titleSize};font-weight:900;color:${escapeHtml(nameCol)};line-height:1.15;">${escapeHtml(doc.companyName)}</div>` : ''}
    ${doc.flags.showCompanyAddress && doc.companyAddress ? `<div style="font-size:9.5px;color:${textCol};margin-top:2px;">${escapeHtml(doc.companyAddress)}</div>` : ''}
    ${metaParts.length ? `<div style="font-size:9px;color:${textCol};">${metaParts.join(' | ')}</div>` : ''}
  `;
}

function balanceStripHtml(doc: NormalizedPrintDocument, borderColor = '#cbd5e1'): string {
  return `<div class="no-break" style="display:grid;grid-template-columns:repeat(4,1fr);border:1px solid ${escapeHtml(borderColor)};border-top:none;font-size:9.5px;">
    <div style="padding:4px 6px;border-right:1px solid ${escapeHtml(borderColor)};"><b>Received:</b> ${money(doc, doc.receivedAmount)}</div>
    <div style="padding:4px 6px;border-right:1px solid ${escapeHtml(borderColor)};"><b>Balance:</b> ${money(doc, doc.balanceAmount)}</div>
    <div style="padding:4px 6px;border-right:1px solid ${escapeHtml(borderColor)};">${doc.flags.showPaymentMode && doc.paymentMode ? `<b>Mode:</b> ${escapeHtml(doc.paymentMode)}` : '&nbsp;'}</div>
    <div style="padding:4px 6px;">${doc.flags.showTotalQty ? `<b>Total Qty:</b> ${doc.totalQty}` : '&nbsp;'}</div>
  </div>`;
}

function youSavedBarHtml(doc: NormalizedPrintDocument, accent: string): string {
  if (!doc.flags.showYouSaved || doc.totalSaved <= 0.01) return '';
  return `<div class="no-break" style="margin:4px 0;padding:3px 8px;border:1px dashed ${escapeHtml(accent)};color:${escapeHtml(accent)};font-size:9.5px;font-weight:800;text-align:center;">*** YOU SAVED ${money(doc, doc.totalSaved)} ***</div>`;
}

function footerNoteAndGreetingHtml(doc: NormalizedPrintDocument, accent: string): string {
  const note =
    doc.flags.showFooterNote && doc.footerNote
      ? `<div style="font-size:9px;color:#334155;margin-top:3px;">${escapeHtml(doc.footerNote)}</div>`
      : '';
  const greet =
    doc.flags.showGreeting && doc.greetingText
      ? `<div style="font-size:9.5px;font-weight:700;color:${escapeHtml(accent)};text-align:center;margin-top:5px;">${escapeHtml(doc.greetingText)}</div>`
      : '';
  return `${note}${greet}`;
}

function sigHtml(doc: NormalizedPrintDocument): string {
  return `<div style="text-align:right;">
    ${doc.flags.showCompanyName ? `<div style="font-size:9px;color:#475569;margin-bottom:4px;">For ${escapeHtml(doc.companyName)}</div>` : ''}
    ${doc.signatureUrl ? `<img src="${escapeHtml(doc.signatureUrl)}" alt="Sign" style="max-height:36px;max-width:120px;object-fit:contain;margin-left:auto;display:block;" />` : '<div style="height:26px;"></div>'}
    <div style="font-size:9.5px;font-weight:700;border-top:1px solid #94a3b8;display:inline-block;padding-top:2px;">${escapeHtml(doc.signatureLabel || 'Authorised Signatory')}</div>
  </div>`;
}

function renderDynamicItemsTable(
  doc: NormalizedPrintDocument,
  accent: string,
  opts?: {
    border?: string;
    headBg?: string;
    headColor?: string;
    footBg?: string;
    compact?: boolean;
  }
): string {
  const border = opts?.border || '#cbd5e1';
  const headBg = opts?.headBg || '#f1f5f9';
  const headColor = opts?.headColor || accent;
  const footBg = opts?.footBg || '#f8fafc';
  const pad = opts?.compact ? '3.5px 5px' : '5.5px 8px';
  const f = doc.flags;

  const thStyle = `border:1px solid ${border};padding:${opts?.compact ? '4px 5px' : '6px 8px'};`;
  const tdStyle = `border:1px solid ${border};padding:${pad};`;

  const headers: string[] = [];
  if (f.showItemSNo) headers.push(`<th style="${thStyle}width:28px;text-align:center;">#</th>`);
  headers.push(`<th style="${thStyle}text-align:left;">Item / Description</th>`);
  if (f.showHsn) headers.push(`<th style="${thStyle}width:62px;text-align:center;">HSN</th>`);
  if (f.showMrp) headers.push(`<th style="${thStyle}width:60px;text-align:right;">MRP</th>`);
  headers.push(`<th style="${thStyle}width:64px;text-align:right;">Qty</th>`);
  headers.push(`<th style="${thStyle}width:66px;text-align:right;">Rate</th>`);
  if (f.showDiscount) headers.push(`<th style="${thStyle}width:58px;text-align:right;">Disc</th>`);
  if (f.showTaxBreakup) headers.push(`<th style="${thStyle}width:78px;text-align:right;">GST / Tax</th>`);
  headers.push(`<th style="${thStyle}width:80px;text-align:right;">Amount</th>`);

  const leadingSpan =
    (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + (f.showMrp ? 1 : 0);

  const rows = doc.items
    .map((it) => {
      const cells: string[] = [];
      if (f.showItemSNo) cells.push(`<td class="ctr" style="${tdStyle}">${it.index}</td>`);
      cells.push(`<td style="${tdStyle}"><b>${escapeHtml(it.name)}</b></td>`);
      if (f.showHsn) cells.push(`<td class="ctr" style="${tdStyle}">${escapeHtml(it.hsn)}</td>`);
      if (f.showMrp) cells.push(`<td class="num" style="${tdStyle}">${it.mrp > 0 ? num(doc, it.mrp) : '—'}</td>`);
      cells.push(`<td class="num" style="${tdStyle}">${it.qty}${f.showUnit && it.unit ? ` ${escapeHtml(it.unit)}` : ''}</td>`);
      cells.push(`<td class="num" style="${tdStyle}">${num(doc, it.rate)}</td>`);
      if (f.showDiscount) cells.push(`<td class="num" style="${tdStyle}">${it.discountAmt > 0 ? `-${num(doc, it.discountAmt)}` : '—'}</td>`);
      if (f.showTaxBreakup) cells.push(`<td class="num" style="${tdStyle}">${num(doc, it.taxAmt)} (${it.taxRate}%)</td>`);
      cells.push(`<td class="num" style="${tdStyle}font-weight:700;">${money(doc, it.total)}</td>`);
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');

  const footCells: string[] = [
    `<td colspan="${leadingSpan}" style="${tdStyle}font-weight:800;">TOTAL</td>`,
    `<td class="num" style="${tdStyle}font-weight:800;">${f.showTotalQty ? doc.totalQty : ''}</td>`,
    `<td style="${tdStyle}"></td>`,
  ];
  if (f.showDiscount) {
    footCells.push(`<td class="num" style="${tdStyle}font-weight:700;">${doc.discountTotal > 0 ? `-${num(doc, doc.discountTotal)}` : ''}</td>`);
  }
  if (f.showTaxBreakup) {
    footCells.push(`<td class="num" style="${tdStyle}font-weight:700;">${money(doc, doc.hsnMatrix.totalTax)}</td>`);
  }
  footCells.push(`<td class="num" style="${tdStyle}font-weight:900;color:${escapeHtml(accent)};">${money(doc, doc.grandTotal)}</td>`);

  return `<table style="font-size:${opts?.compact ? '9px' : '10px'};">
    <thead><tr style="background:${escapeHtml(headBg)};color:${escapeHtml(headColor)};">${headers.join('')}</tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr style="background:${escapeHtml(footBg)};">${footCells.join('')}</tr></tfoot>
  </table>`;
}

function renderTotalsCard(doc: NormalizedPrintDocument, accent: string, solidTotal = false): string {
  return `<div style="min-width:195px;font-size:10px;border:1px solid #cbd5e1;">
    <div style="display:flex;justify-content:space-between;padding:3px 7px;border-bottom:1px solid #e2e8f0;"><span>Taxable Amount</span><span>${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
    ${doc.flags.showDiscount && doc.discountTotal > 0 ? `<div style="display:flex;justify-content:space-between;padding:3px 7px;border-bottom:1px solid #e2e8f0;"><span>Discount</span><span>-${money(doc, doc.discountTotal)}</span></div>` : ''}
    ${doc.flags.showTaxBreakup ? doc.slabSummary.map((s) => `<div style="display:flex;justify-content:space-between;padding:2px 7px;border-bottom:1px solid #e2e8f0;font-size:9px;"><span>${escapeHtml(s.label)}</span><span>${money(doc, s.amount)}</span></div>`).join('') : ''}
    ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;padding:2px 7px;border-bottom:1px solid #e2e8f0;"><span>Round Off</span><span>${money(doc, doc.roundOff)}</span></div>` : ''}
    <div style="display:flex;justify-content:space-between;padding:6px 8px;font-weight:800;font-size:13.5px;font-variant-numeric:tabular-nums;${solidTotal ? `background:${escapeHtml(accent)};color:#fff;` : `color:${escapeHtml(accent)};`}"><span>Grand Total</span><span>${money(doc, doc.grandTotal)}</span></div>
    ${doc.flags.showPaymentMode && doc.paymentMode ? `<div style="display:flex;justify-content:space-between;padding:3px 7px;border-top:1px solid #e2e8f0;font-size:9px;"><span>Mode</span><b>${escapeHtml(doc.paymentMode)}</b></div>` : ''}
  </div>`;
}

function regularFooterGrid(doc: NormalizedPrintDocument, accent: string, border = '#cbd5e1'): string {
  const showBank = Boolean(doc.flags?.showBankDetails);
  const bankSection = showBank ? `<b>Bank Details</b>${bankLinesHtml(doc)}` : '';
  return `<div class="no-break" style="display:grid;grid-template-columns:1fr auto 1fr;gap:10px;padding:8px 10px;border-top:1px solid ${escapeHtml(border)};align-items:end;font-size:9.5px;">
    <div>
      ${bankSection}
      ${doc.terms ? `<div style="margin-top:${showBank ? '4px' : '0'};"><b>Terms:</b> ${escapeHtml(doc.terms)}</div>` : ''}
      ${footerNoteAndGreetingHtml(doc, accent)}
    </div>
    <div>${renderResponsiveQrBlock(doc, { sizePx: 76 })}</div>
    <div>${sigHtml(doc)}</div>
  </div>`;
}

function wrapRegularDoc(
  templateId: CanonicalRegularTemplateId,
  doc: NormalizedPrintDocument,
  bodyInner: string,
  defaultPaper: 'A4' | 'A5' = 'A4',
  bodyStyle = ''
): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || defaultPaper, doc.orientation || 'portrait')}</style></head>
  <body data-template="${templateId}" style="${bodyStyle}">${bodyInner}</body></html>`;
}

function renderClassicGst(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_classic_gst', doc, `
    <div style="border:1.5px solid ${accent};">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-bottom:1.5px solid ${accent};background:#f8fafc;">
        <div style="display:flex;gap:10px;align-items:center;">${logoHtml(doc, 46)}<div>${companyIdentityHtml(doc, accent, '16px')}</div></div>
        <div style="text-align:right;"><div style="font-size:14px;font-weight:900;color:${accent};">${escapeHtml(doc.docTitle)}</div><div style="font-size:9px;color:#64748b;">${escapeHtml(doc.copyLabel)}</div></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1px solid #cbd5e1;font-size:10px;">
        <div style="padding:6px 8px;border-right:1px solid #cbd5e1;"><b>Bill To:</b><div><b>${escapeHtml(doc.partyName)}</b></div><div>${escapeHtml(doc.partyAddress)}</div>${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}</div>
        <div style="padding:6px 8px;border-right:1px solid #cbd5e1;"><b>Ship To:</b><div>${escapeHtml(doc.shipToName || doc.partyName)}</div><div>${escapeHtml(doc.shipToAddress || doc.partyAddress)}</div></div>
        <div style="padding:6px 8px;"><div><b>Invoice No:</b> ${escapeHtml(doc.invoiceNo)}</div><div><b>Date:</b> ${escapeHtml(doc.date)}</div>${doc.placeOfSupply ? `<div><b>POS:</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}</div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f1f5f9', headColor: accent })}
      ${balanceStripHtml(doc)}
      <div style="padding:6px 8px;display:flex;justify-content:space-between;gap:12px;align-items:flex-start;">
        <div style="font-size:10px;flex:1;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent)}
      </div>
      <div style="padding:0 8px 6px;">${renderHsnMatrixHtml(doc, accent)}</div>
      ${regularFooterGrid(doc, accent)}
    </div>
  `);
}

function renderCrimsonRetail(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_crimson_retail', doc, `
    <div style="border:1px solid #d1d5db;">
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #d1d5db;">
        <div style="padding:10px 12px;border-right:1px solid #d1d5db;">${companyIdentityHtml(doc, accent, '20px')}</div>
        <div style="padding:10px 12px;display:flex;flex-direction:column;justify-content:space-between;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;"><span style="font-size:15px;font-weight:800;color:${accent};">${escapeHtml(doc.docTitle)}</span><span style="font-size:9px;color:#6b7280;">${escapeHtml(doc.copyLabel)}</span></div>
          <div style="font-size:10px;"><div><b>Invoice No:</b> ${escapeHtml(doc.invoiceNo)}</div><div><b>Invoice Date:</b> ${escapeHtml(doc.date)}</div></div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #d1d5db;font-size:10px;">
        <div style="padding:8px 12px;border-right:1px solid #d1d5db;"><div style="font-size:9px;color:#6b7280;font-weight:700;">BILL TO</div><b>${escapeHtml(doc.partyName)}</b><div>${escapeHtml(doc.partyAddress)}</div>${doc.partyGstin ? `<div>GSTIN: ${escapeHtml(doc.partyGstin)}</div>` : ''}</div>
        <div style="padding:8px 12px;"><div style="font-size:9px;color:#6b7280;font-weight:700;">SHIP TO</div><b>${escapeHtml(doc.shipToName || doc.partyName)}</b><div>${escapeHtml(doc.shipToAddress || doc.partyAddress)}</div></div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: accent, headColor: '#ffffff', footBg: '#f8fafc', border: '#d1d5db' })}
      ${balanceStripHtml(doc, '#d1d5db')}
      <div style="padding:6px 10px;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:10px;flex:1;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent, true)}
      </div>
      <div style="padding:0 8px 6px;">${renderHsnMatrixHtml(doc, accent, '#f8fafc')}</div>
      ${regularFooterGrid(doc, accent, '#d1d5db')}
    </div>
  `);
}

function renderCorporateTeal(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_corporate_teal', doc, `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;">
      <div style="flex:1;padding-right:12px;">
        ${doc.flags.showCompanyName ? `<div style="font-size:21px;font-weight:900;text-transform:uppercase;color:#1e293b;">${escapeHtml(doc.companyName)}</div>` : ''}
        <div style="background:${accent};color:#fff;font-size:10px;font-weight:700;padding:3px 10px;margin:4px 0;display:inline-block;">${escapeHtml(doc.companyTagline || 'GST Billing & Industrial Supply')}</div>
        ${doc.flags.showCompanyAddress && doc.companyAddress ? `<div style="font-size:9.5px;color:#334155;">${escapeHtml(doc.companyAddress)}</div>` : ''}
      </div>
      <div style="text-align:right;font-size:9.5px;">${logoHtml(doc, 48)}${doc.flags.showCompanyPhone && doc.companyPhone ? `<div><b>Tel:</b> ${escapeHtml(doc.companyPhone)}</div>` : ''}${doc.flags.showCompanyGstin && doc.companyGstin ? `<div><b>GSTIN:</b> ${escapeHtml(doc.companyGstin)}</div>` : ''}</div>
    </div>
    <div style="border:1.5px solid ${accent};">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1.5px solid ${accent};padding:4px 8px;background:#f8fafc;">
        <div style="font-size:10px;font-weight:700;">${doc.flags.showCompanyGstin && doc.companyPan ? `PAN: ${escapeHtml(doc.companyPan)}` : ''}</div>
        <div style="font-size:14px;font-weight:900;color:${accent};">${escapeHtml(doc.docTitle)}</div>
        <div style="text-align:right;font-size:9px;font-weight:700;">${escapeHtml(doc.copyLabel)}</div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f8fafc', headColor: accent, border: '#334155' })}
      ${balanceStripHtml(doc, '#334155')}
      <div style="padding:6px 8px;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:10px;flex:1;"><b>Total in words:</b> ${escapeHtml(doc.amountInWords.toUpperCase())}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent, true)}
      </div>
      <div style="padding:0 8px 6px;">${renderHsnMatrixHtml(doc, accent, '#f8fafc')}</div>
      ${regularFooterGrid(doc, accent, '#334155')}
    </div>
  `);
}

function renderTallyEinvoice(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_tally_einvoice', doc, `
    <div style="border:1.5px solid ${accent};font-family:Arial,sans-serif;">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-bottom:1px solid ${accent};">
        <div>${companyIdentityHtml(doc, accent, '15px')}${doc.irn ? `<div style="font-size:8.5px;"><b>IRN:</b> ${escapeHtml(doc.irn)}</div>` : ''}</div>
        <div style="text-align:right;"><div style="font-size:12px;font-weight:900;color:${accent};">e-Invoice • ${escapeHtml(doc.docTitle)}</div><div style="font-size:9.5px;"><b>${escapeHtml(doc.invoiceNo)}</b> • ${escapeHtml(doc.date)}</div></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #000;font-size:9.5px;">
        <div style="padding:5px 8px;border-right:1px solid #000;"><b>Buyer (Bill To):</b> ${escapeHtml(doc.partyName)} ${doc.partyGstin ? `| GSTIN: ${escapeHtml(doc.partyGstin)}` : ''}</div>
        <div style="padding:5px 8px;"><b>Consignee (Ship To):</b> ${escapeHtml(doc.shipToName || doc.partyName)}</div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f3f4f6', headColor: accent, border: '#000000' })}
      ${balanceStripHtml(doc, '#000000')}
      <div style="padding:6px 8px;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:9.5px;flex:1;"><b>Amount Chargeable (in words):</b> ${escapeHtml(doc.amountInWords)}${doc.flags.showTaxBreakup ? `<div><b>Tax in words:</b> ${escapeHtml(doc.taxInWords)}</div>` : ''}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent)}
      </div>
      <div style="padding:0 8px 6px;">${renderHsnMatrixHtml(doc, accent, '#f3f4f6')}</div>
      ${regularFooterGrid(doc, accent, '#000000')}
    </div>
  `);
}

function renderWavePremium(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_wave_premium', doc, `
    <div style="background:#0f172a;color:#fff;padding:12px 14px 4px;display:flex;justify-content:space-between;align-items:center;">
      <div>${companyIdentityHtml(doc, '#ffffff', '19px', true)}</div>
      <div style="text-align:right;"><div style="font-size:15px;font-weight:900;">${escapeHtml(doc.docTitle)}</div><div style="font-size:9.5px;">#${escapeHtml(doc.invoiceNo)} • ${escapeHtml(doc.date)}</div></div>
    </div>
    <svg viewBox="0 0 800 26" preserveAspectRatio="none" style="width:100%;height:22px;display:block;margin-bottom:8px;">
      <path d="M0,0 L800,0 L800,8 C560,28 240,-4 0,20 Z" fill="${escapeHtml(accent)}"/>
    </svg>
    <div style="padding:0 4px;">
      ${renderDynamicItemsTable(doc, accent, { headBg: accent, headColor: '#ffffff' })}
      ${balanceStripHtml(doc)}
      <div style="padding:6px 0;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:10px;flex:1;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent, true)}
      </div>
      ${renderHsnMatrixHtml(doc, accent, '#f8fafc')}
      ${regularFooterGrid(doc, accent)}
    </div>
    <svg viewBox="0 0 800 20" preserveAspectRatio="none" style="width:100%;height:16px;display:block;margin-top:8px;">
      <path d="M0,12 C260,-4 540,24 800,4 L800,20 L0,20 Z" fill="${escapeHtml(accent)}"/>
    </svg>
  `);
}

function renderSkyExecutive(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_sky_executive', doc, `
    <div style="border:1px solid ${accent};">
      <div style="background:${accent};color:#fff;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;">
        <div>${companyIdentityHtml(doc, '#ffffff', '17px', true)}</div>
        <div style="text-align:right;"><b style="font-size:14px;">${escapeHtml(doc.docTitle)}</b><div style="font-size:9.5px;">${escapeHtml(doc.invoiceNo)} • ${escapeHtml(doc.date)}</div></div>
      </div>
      <div style="display:flex;justify-content:space-between;padding:5px 10px;background:#f1f5f9;font-size:9.5px;border-bottom:1px solid #cbd5e1;">
        <span><b>Bill To:</b> ${escapeHtml(doc.partyName)}</span>
        <span>${doc.placeOfSupply ? `<b>POS:</b> ${escapeHtml(doc.placeOfSupply)}` : ''}</span>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f8fafc', headColor: accent })}
      ${balanceStripHtml(doc)}
      <div style="padding:6px 10px;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:10px;flex:1;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent, true)}
      </div>
      <div style="padding:0 8px 6px;">${renderHsnMatrixHtml(doc, accent, '#f8fafc')}</div>
      ${regularFooterGrid(doc, accent)}
    </div>
  `);
}

function renderBlueprintGrid(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_blueprint_grid', doc, `
    <div style="border:2px solid ${accent};padding:8px;font-family:Georgia,'Times New Roman',serif;">
      <div style="text-align:center;padding-bottom:6px;border-bottom:1.5px solid ${accent};margin-bottom:6px;">
        <div style="font-size:9px;letter-spacing:0.08em;color:${accent};font-weight:700;">${escapeHtml(doc.docTitle)} • ${escapeHtml(doc.copyLabel)}</div>
        ${companyIdentityHtml(doc, accent, '18px')}
      </div>
      <div style="display:flex;justify-content:space-between;font-size:9.5px;margin-bottom:6px;">
        <span><b>Billing Details:</b> ${escapeHtml(doc.partyName)}</span>
        <span><b>Invoice:</b> ${escapeHtml(doc.invoiceNo)} • <b>Date:</b> ${escapeHtml(doc.date)}</span>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f8fafc', headColor: accent, border: accent })}
      ${balanceStripHtml(doc, accent)}
      <div style="padding:6px 0;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:10px;flex:1;"><b>Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent)}
      </div>
      ${renderHsnMatrixHtml(doc, accent, '#f8fafc')}
      ${regularFooterGrid(doc, accent, accent)}
    </div>
  `, 'A4', 'background:#eff6ff;padding:6px;');
}

function renderModernGarments(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_modern_garments', doc, `
    <div style="border:1.5px solid ${accent};padding:10px;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid ${accent};padding-bottom:6px;margin-bottom:8px;">
        <div>${companyIdentityHtml(doc, accent, '18px')}<span style="display:inline-block;margin-top:3px;background:${accent};color:#fff;font-size:8.5px;padding:1px 6px;border-radius:3px;font-weight:700;">RETAIL INVOICE</span></div>
        <div style="text-align:right;font-size:10px;"><b style="color:${accent};font-size:13px;">${escapeHtml(doc.docTitle)}</b><div>#${escapeHtml(doc.invoiceNo)}</div><div>${escapeHtml(doc.date)}</div></div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: accent, headColor: '#ffffff' })}
      ${balanceStripHtml(doc)}
      <div style="padding:8px 0;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:10px;flex:1;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent, true)}
      </div>
      ${renderHsnMatrixHtml(doc, accent, '#f8fafc')}
      ${regularFooterGrid(doc, accent)}
    </div>
  `);
}

function renderMonoLaser(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_mono_laser', doc, `
    <div style="border:1px solid ${accent};">
      <div style="display:flex;justify-content:space-between;padding:8px 10px;border-bottom:1.5px solid ${accent};">
        <div>${companyIdentityHtml(doc, accent, '15px')}</div>
        <div style="text-align:right;"><b style="color:${accent};">${escapeHtml(doc.docTitle)}</b><div style="font-size:9px;">#${escapeHtml(doc.invoiceNo)} | ${escapeHtml(doc.date)}</div></div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f3f4f6', headColor: accent, border: '#9ca3af' })}
      ${balanceStripHtml(doc, '#9ca3af')}
      <div style="padding:6px 8px;display:flex;justify-content:space-between;gap:12px;">
        <div style="font-size:9.5px;flex:1;"><b>Amount in Words:</b> ${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent)}
      </div>
      <div style="padding:0 8px 6px;">${renderHsnMatrixHtml(doc, accent, '#f3f4f6')}</div>
      ${regularFooterGrid(doc, accent, '#9ca3af')}
    </div>
  `);
}

function renderCompactA5(doc: NormalizedPrintDocument, accent: string): string {
  return wrapRegularDoc('regular_compact_a5', doc, `
    <div style="border:1px solid ${accent};padding:6px 8px;">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid ${accent};padding-bottom:4px;margin-bottom:4px;">
        <div>${companyIdentityHtml(doc, accent, '13px')}</div>
        <div style="text-align:right;font-size:8.5px;"><b style="font-size:10.5px;color:${accent};">${escapeHtml(doc.docTitle)}</b><div>#${escapeHtml(doc.invoiceNo)} | ${escapeHtml(doc.date)}</div></div>
      </div>
      ${renderDynamicItemsTable(doc, accent, { headBg: '#f1f5f9', headColor: accent, compact: true })}
      ${balanceStripHtml(doc, accent)}
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-top:4px;font-size:9px;">
        <div style="flex:1;">${escapeHtml(doc.amountInWords)}${youSavedBarHtml(doc, accent)}</div>
        ${renderTotalsCard(doc, accent)}
      </div>
      <div style="margin-top:4px;">${renderHsnMatrixHtml(doc, accent, '#f8fafc')}</div>
      ${regularFooterGrid(doc, accent, accent)}
    </div>
  `, 'A5');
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
