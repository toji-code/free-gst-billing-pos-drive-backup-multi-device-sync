import {
  NormalizedPrintDocument,
  escapeHtml,
  renderHsnMatrixHtml,
} from '../helpers';
import {
  amountInWordsHtml,
  bankLinesHtml,
  companyIdentityHtml,
  complianceNoticesHtml,
  copyBannerLabelHtml,
  copyCheckboxesHtml,
  customerSigHtml,
  displayUnitPrice,
  extraChargesSummaryHtml,
  footerNoteAndGreetingHtml,
  itemMrpSubHtml,
  itemTaxSplit,
  logoHtml,
  money,
  num,
  originalInvoiceRefHtml,
  partyRoleBlocks,
  previousBalanceRowsHtml,
  qrBlockHtml,
  qtyStr,
  REGULAR_TYPOGRAPHY,
  renderFillerRow,
  roundOffRowHtml,
  sigHtml,
  taxInWordsHtml,
  taxSummaryLinesHtml,
  termsBlockHtml,
  wrapRegularDoc,
  youSavedBarHtml,
} from './shared';

/**
 * 5. Mazu Reference — Retail Apparel Pro (10-Column Modern Table + Highlighted Net Payable Card)
 */
export function renderModernGarments(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `background:${escapeHtml(accent)};color:#fff;padding:5px 4px;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;`;
  const td = `border-bottom:1px solid #e2e8f0;padding:5px 4px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}"><b>${escapeHtml(it.name)}</b>${it.description ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#64748b;">${escapeHtml(it.description)}</div>` : ''}</td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      <td class="ctr" style="${td}">${escapeHtml(it.size || it.batch || '-')}</td>
      <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
      ${f.showMrp ? `<td class="num" style="${td}">${it.mrp > 0 ? num(doc, it.mrp) : '-'}</td>` : ''}
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      ${f.showDiscount ? `<td class="num" style="${td}">${it.discountAmt > 0 ? num(doc, it.discountAmt) : '0.00'}</td>` : ''}
      <td class="num" style="${td}font-weight:600;">${num(doc, it.taxable)}</td>
      ${showTax ? `<td class="num" style="${td}">${it.taxRate.toFixed(2)}</td>` : ''}
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_modern_garments', doc, `
    <div style="font-family:${REGULAR_TYPOGRAPHY.fontFamily};">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:8px;border-bottom:2px solid #e2e8f0;">
        <div style="display:flex;align-items:center;gap:10px;">
          ${logoHtml(doc, 46)}
          <div>${companyIdentityHtml(doc, '#0f172a')}</div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:${REGULAR_TYPOGRAPHY.docTitle};font-weight:700;letter-spacing:0.04em;color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</div>${copyBannerLabelHtml(doc, `display:block;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;`)}
          <div style="display:inline-block;margin-top:3px;background:${escapeHtml(accent)};color:#fff;font-size:${REGULAR_TYPOGRAPHY.meta};padding:1px 6px;border-radius:3px;font-weight:700;">${escapeHtml(doc.semantics.isInwardPartyOrder ? 'INTERNAL RECORD' : doc.semantics.allowThankYouFooter ? 'RETAIL INVOICE' : doc.semantics.direction.replace(/_/g, ' '))}</div>
        </div>
      </div>

      ${complianceNoticesHtml(doc)}

      <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:12px;background:#f0f7ff;border:1px solid #dbeafe;border-radius:6px;padding:8px 10px;margin:8px 0;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div>
          ${f.showCustomerDetails ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#64748b;font-weight:700;">${escapeHtml(partyRoleBlocks(doc).primaryTitle)}</div>
          <div style="font-size:${REGULAR_TYPOGRAPHY.body};font-weight:700;margin:1px 0;">${escapeHtml(partyRoleBlocks(doc).primaryName)}</div>
          ${partyRoleBlocks(doc).primaryAddress ? `<div style="color:#334155;">${escapeHtml(partyRoleBlocks(doc).primaryAddress)}</div>` : ''}
          ${partyRoleBlocks(doc).primaryPhone || partyRoleBlocks(doc).primaryEmail ? `<div style="color:#334155;">${[partyRoleBlocks(doc).primaryPhone ? `Mobile: ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}` : '', partyRoleBlocks(doc).primaryEmail ? `Email: ${escapeHtml(partyRoleBlocks(doc).primaryEmail)}` : ''].filter(Boolean).join(' | ')}</div>` : ''}
          ${partyRoleBlocks(doc).primaryGstin ? `<div style="color:#334155;">GSTIN: ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}</div>` : ''}
          ${f.showPaymentMode && doc.paymentMode ? `<div style="margin-top:2px;">Payment Mode: <b>${escapeHtml(doc.paymentMode)}</b></div>` : ''}
          ${doc.semantics.isInwardPartyOrder || (f.showShipTo && doc.shipToName) ? `<div style="margin-top:2px;color:#475569;"><b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)} ${escapeHtml(partyRoleBlocks(doc).secondaryAddress)}</div>` : ''}` : '&nbsp;'}
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;align-content:start;">
          <div><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;">${escapeHtml(doc.semantics.billNumberLabel)}</div><div style="font-weight:800;">${escapeHtml(doc.invoiceNo)}</div></div>
          <div><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;">${escapeHtml(doc.semantics.billDateLabel)}</div><div style="font-weight:800;">${escapeHtml(doc.date)}</div></div>
          <div><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;">Place of Supply</div><div>${escapeHtml(doc.placeOfSupply)}</div></div>
          ${f.showReverseCharge ? `<div><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;">Reverse Charge</div><div>${doc.reverseCharge ? 'Yes' : 'No'}</div></div>` : ''}
          ${originalInvoiceRefHtml(doc)}
          ${doc.dueDate ? `<div><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;">Due Date</div><div>${escapeHtml(doc.dueDate)}</div></div>` : ''}
        </div>
      </div>

      <div class="items-zone">
      <table style="border-radius:4px;overflow:hidden;">
        <thead>
          <tr>
            ${f.showItemSNo ? `<th style="${th}width:32px;text-align:center;">S. No.</th>` : ''}
            <th style="${th}text-align:left;">Item Description</th>
            ${f.showHsn ? `<th style="${th}width:48px;text-align:center;">HSN</th>` : ''}
            <th style="${th}width:56px;text-align:center;">Size/Batch</th>
            <th style="${th}width:52px;text-align:center;">Qty</th>
            ${f.showMrp ? `<th style="${th}width:50px;text-align:right;">MRP</th>` : ''}
            <th style="${th}width:54px;text-align:right;">Rate (₹)</th>
            ${f.showDiscount ? `<th style="${th}width:46px;text-align:right;">Disc.</th>` : ''}
            <th style="${th}width:64px;text-align:right;">Taxable (₹)</th>
            ${showTax ? `<th style="${th}width:44px;text-align:right;">Tax %</th>` : ''}
          </tr>
        </thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 2 + (f.showMrp ? 1 : 0) + 1 + (f.showDiscount ? 1 : 0) + 1 + (showTax ? 1 : 0), 'border-right:1px solid #f1f5f9;padding:0;', doc.items.length, 14)}</tbody>
      </table>
      </div>

      <div class="sheet-footer">
      <div class="no-break" style="display:grid;grid-template-columns:1.25fr 1fr;gap:14px;padding:10px 4px;border-top:1.5px solid ${escapeHtml(accent)};margin-top:4px;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div>
          ${f.showTotalQty ? `<div style="font-weight:700;margin-bottom:3px;">Total ${doc.items.length} item(s) | Qty: ${doc.totalQty}</div>` : ''}
          ${f.showAmountInWords ? `<div style="color:${escapeHtml(accent)};font-weight:800;font-size:${REGULAR_TYPOGRAPHY.body};margin-bottom:6px;">${escapeHtml(doc.amountInWords)}</div>` : ''}
          ${taxInWordsHtml(doc)}
          <div style="display:flex;gap:12px;align-items:center;margin-top:4px;">
            <div>${qrBlockHtml(doc, 76)}</div>
            <div>${f.showBankDetails ? `<div style="font-weight:800;margin-bottom:2px;">Bank Details:</div>${bankLinesHtml(doc)}` : ''}</div>
          </div>
          ${youSavedBarHtml(doc, accent)}
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;padding:2px 0;"><span>Taxable Amount</span><span class="num">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
          ${extraChargesSummaryHtml(doc, `display:flex;justify-content:space-between;padding:2px 0;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;padding:2px 0;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          ${showTax ? `<div style="display:flex;justify-content:space-between;padding:2px 0;font-weight:700;"><span>Total Tax</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
          ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;padding:2px 0;"><span>Round Off</span><span class="num">${num(doc, doc.roundOff)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-weight:700;border-top:1px solid #cbd5e1;"><span>Invoice Total</span><span class="num">${num(doc, doc.grandTotal)}</span></div>
          <div style="margin-top:6px;background:#e0ecff;border-radius:6px;padding:7px 10px;">
            <div style="display:flex;justify-content:space-between;align-items:baseline;"><span style="font-weight:800;font-size:${REGULAR_TYPOGRAPHY.body};">Net Payable</span><span class="num" style="font-weight:900;font-size:${REGULAR_TYPOGRAPHY.grandTotal};color:${escapeHtml(accent)};">${money(doc, doc.grandTotal)}</span></div>
            <div style="display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};margin-top:2px;color:#334155;"><span>Invoice Balance</span><span class="num">${num(doc, doc.balanceAmount)}</span></div>
            ${previousBalanceRowsHtml(doc, `font-size:${REGULAR_TYPOGRAPHY.meta};color:#334155;margin-top:1px;`)}
          </div>
        </div>
      </div>

      ${renderHsnMatrixHtml(doc, accent, '#f0f7ff', { borderColor: '#cbd5e1' })}

      <div class="no-break" style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;padding-top:6px;border-top:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div>
          ${termsBlockHtml(doc, accent)}
          ${customerSigHtml(doc)}
        </div>
        <div>${sigHtml(doc)}</div>
      </div>
      ${footerNoteAndGreetingHtml(doc, accent)}
      </div>
    </div>
  `);
}

/**
 * 6. Sunrise Enterprise Reference — Sky Tint Executive (9-Col GST Table + Sub-Total + SUMMARY + Centered QR)
 */
export function renderSkyExecutive(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `border:1px solid #94a3b8;padding:4px 4px;background:#e0f2fe;color:#0f172a;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:800;`;
  const td = `border-left:1px solid #94a3b8;border-right:1px solid #94a3b8;padding:4px 5px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;
  const leadSpan = (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0);

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}"><b>${escapeHtml(it.name)}</b>${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      <td class="num" style="${td}">${num(doc, it.taxable)}</td>
      ${showTax ? `<td class="ctr" style="${td}">${it.taxRate}%</td><td class="num" style="${td}">${num(doc, it.taxAmt)}</td>` : ''}
      <td class="num" style="${td}font-weight:700;">${num(doc, it.total)}</td>
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_sky_executive', doc, `
    <div style="border:1.5px solid #64748b;font-family:'Inter','Segoe UI',Arial,sans-serif;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;padding:3px 8px;border-bottom:1px solid #94a3b8;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <span></span>
        <span style="font-weight:800;font-size:${REGULAR_TYPOGRAPHY.docTitle};color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</span>
        <span style="text-align:right;">${copyBannerLabelHtml(doc)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:12px;padding:8px 12px;border-bottom:1px solid #94a3b8;">
        ${logoHtml(doc, 52)}
        <div style="flex:1;">${companyIdentityHtml(doc, accent, '18px')}</div>
        ${copyCheckboxesHtml(doc, '#64748b')}
      </div>
      ${complianceNoticesHtml(doc)}

      <div style="display:grid;grid-template-columns:1.1fr 1fr;border-bottom:1px solid #94a3b8;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="border-right:1px solid #94a3b8;">
          ${f.showCustomerDetails ? `<div style="background:#e0f2fe;padding:2px 8px;font-weight:800;border-bottom:1px solid #cbd5e1;">${escapeHtml(partyRoleBlocks(doc).primaryTitle)}</div>
          <div style="padding:4px 8px;border-bottom:1px solid #cbd5e1;">
            <div><b>Name :</b> ${escapeHtml(partyRoleBlocks(doc).primaryName)}</div>
            ${partyRoleBlocks(doc).primaryAddress ? `<div><b>Address :</b> ${escapeHtml(partyRoleBlocks(doc).primaryAddress)}</div>` : ''}
            ${partyRoleBlocks(doc).primaryPhone ? `<div><b>Phone :</b> ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}</div>` : ''}
            ${partyRoleBlocks(doc).primaryState ? `<div><b>State :</b> ${escapeHtml(partyRoleBlocks(doc).primaryState)}</div>` : ''}
            ${partyRoleBlocks(doc).primaryGstin ? `<div><b>GSTIN :</b> ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}</div>` : ''}
          </div>
          ${doc.semantics.isInwardPartyOrder || f.showShipTo ? `<div style="background:#e0f2fe;padding:2px 8px;font-weight:800;border-bottom:1px solid #cbd5e1;">${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}</div>
          <div style="padding:4px 8px;">
            <div><b>Name :</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)}</div>
            <div><b>Address :</b> ${escapeHtml(partyRoleBlocks(doc).secondaryAddress)}</div>
            <div><b>State :</b> ${escapeHtml(partyRoleBlocks(doc).secondaryState)}</div>
            ${partyRoleBlocks(doc).secondaryGstin ? `<div><b>GSTIN :</b> ${escapeHtml(partyRoleBlocks(doc).secondaryGstin)}</div>` : ''}
          </div>` : ''}` : '&nbsp;'}
        </div>
        <div>
          <div style="padding:4px 8px;border-bottom:1px solid #94a3b8;">
            <div><b>${escapeHtml(doc.semantics.billNumberLabel)} :</b> ${escapeHtml(doc.invoiceNo)}</div>
            <div><b>${escapeHtml(doc.semantics.billDateLabel)} :</b> ${escapeHtml(doc.date)}</div>
            ${originalInvoiceRefHtml(doc)}
            ${f.showPaymentMode && doc.paymentMode ? `<div><b>Payment Mode :</b> ${escapeHtml(doc.paymentMode)}</div>` : ''}
            ${f.showReverseCharge ? `<div><b>Reverse Charge :</b> ${doc.reverseCharge ? 'YES' : 'NO'}</div>` : ''}
          </div>
          ${f.showTransportDetails ? `<div style="padding:4px 8px;">
            <div><b>Buyer's Order No :</b> ${escapeHtml(doc.orderNo || '-')}</div>
            <div><b>Supplier's Ref. :</b> ${escapeHtml(doc.supplierRef || '-')}</div>
            <div><b>Vehicle Number :</b> ${escapeHtml(doc.vehicleNo || '-')}</div>
            <div><b>Transport Details :</b> ${escapeHtml(doc.transportName || '-')}</div>
            <div><b>Terms Of Delivery :</b> ${escapeHtml(doc.deliveryTerms || '-')}</div>
          </div>` : ''}
        </div>
      </div>

      <div class="items-zone">
      <table style="border-bottom:1px solid #94a3b8;">
        <thead>
          <tr>
            ${f.showItemSNo ? `<th rowspan="2" style="${th}width:28px;">Sr</th>` : ''}
            <th rowspan="2" style="${th}text-align:left;">Goods &amp; Service Description</th>
            ${f.showHsn ? `<th rowspan="2" style="${th}width:56px;">HSN</th>` : ''}
            <th rowspan="2" style="${th}width:56px;">Quantity</th>
            <th rowspan="2" style="${th}width:60px;text-align:right;">Rate</th>
            <th rowspan="2" style="${th}width:66px;text-align:right;">Taxable</th>
            ${showTax ? `<th colspan="2" style="${th}text-align:center;">GST</th>` : ''}
            <th rowspan="2" style="${th}width:68px;text-align:right;">Total</th>
          </tr>
          ${showTax ? `<tr><th style="${th}width:36px;">%</th><th style="${th}width:54px;text-align:right;">Amt.</th></tr>` : ''}
        </thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 3 + (showTax ? 2 : 0) + 1, td, doc.items.length, 14)}</tbody>
        <tfoot>
          <tr style="border-top:1px solid #94a3b8;font-weight:800;background:#f8fafc;">
            <td colspan="${leadSpan}" style="border:1px solid #94a3b8;padding:3px 5px;text-align:right;">Sub-Total:</td>
            <td class="ctr" style="border:1px solid #94a3b8;padding:3px 5px;">${f.showTotalQty ? doc.totalQty : ''}</td>
            <td style="border:1px solid #94a3b8;"></td>
            <td class="num" style="border:1px solid #94a3b8;padding:3px 5px;">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</td>
            ${showTax ? `<td style="border:1px solid #94a3b8;"></td><td class="num" style="border:1px solid #94a3b8;padding:3px 5px;">${num(doc, doc.hsnMatrix.totalTax)}</td>` : ''}
            <td class="num" style="border:1px solid #94a3b8;padding:3px 5px;">${num(doc, doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      </div>

      <div class="sheet-footer">
      <div class="no-break" style="display:grid;grid-template-columns:1.15fr 1fr;border-bottom:1px solid #94a3b8;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="border-right:1px solid #94a3b8;padding:5px 8px;">
          ${f.showAmountInWords ? `<div style="margin-bottom:4px;padding-bottom:3px;border-bottom:1px solid #cbd5e1;"><b>Invoice Total in Word</b><br/>${escapeHtml(doc.amountInWords)}</div>` : ''}
          ${taxInWordsHtml(doc)}
          ${f.showBankDetails ? `<div style="margin-top:4px;font-weight:800;margin-bottom:2px;">Our Bank Details</div>${bankLinesHtml(doc)}` : ''}
          ${youSavedBarHtml(doc, accent)}
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;background:#e0f2fe;padding:3px 8px;font-weight:800;border-bottom:1px solid #94a3b8;"><span>SUMMARY</span><span>AMOUNT</span></div>
          ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;padding:2px 8px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          ${showTax ? `<div style="display:flex;justify-content:space-between;padding:2px 8px;border-bottom:1px solid #cbd5e1;font-weight:700;"><span>Total Tax :</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
          ${extraChargesSummaryHtml(doc, `display:flex;justify-content:space-between;padding:2px 8px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          ${doc.roundOff ? `<div style="display:flex;justify-content:space-between;padding:2px 8px;border-bottom:1px solid #cbd5e1;"><span>Round Off :</span><span class="num">${num(doc, doc.roundOff)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;padding:4px 8px;font-weight:900;background:#e0f2fe;color:${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.body};"><span>Total Amount :</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
          ${previousBalanceRowsHtml(doc, `padding:2px 8px;border-top:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
        </div>
      </div>

      ${renderHsnMatrixHtml(doc, accent, '#e0f2fe', { borderColor: '#94a3b8' })}

      <div class="no-break" style="display:grid;grid-template-columns:1.2fr auto 1fr;gap:10px;padding:8px;align-items:end;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div>
          ${f.showDeclaration ? `<b>Declaration</b><div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#334155;">${escapeHtml(doc.declarationText)}</div>` : ''}
          ${termsBlockHtml(doc, accent)}
          <div style="margin-top:4px;font-weight:700;">E. &amp; O.E.</div>
          ${customerSigHtml(doc)}
        </div>
        <div>${qrBlockHtml(doc, 76, true, 'Scan & Pay UPI')}</div>
        <div>${sigHtml(doc)}</div>
      </div>
      </div>
    </div>
    ${footerNoteAndGreetingHtml(doc, accent)}
  `);
}

/**
 * 7. Simple Retail / Bill of Supply — Clean Framed 5-Column Layout (expandable via toggles)
 */
export function renderSimpleRetail(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `border:1px solid ${escapeHtml(accent)};padding:5px 6px;background:#f8fafc;color:${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:800;`;
  const td = `border-left:1px solid ${escapeHtml(accent)};border-right:1px solid ${escapeHtml(accent)};padding:5px 6px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;
  const leadSpan = (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0);

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}"><b>${escapeHtml(it.name)}</b>${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      ${f.showDiscount ? `<td class="num" style="${td}">${it.discountAmt > 0 ? num(doc, it.discountAmt) : '-'}</td>` : ''}
      ${showTax ? `<td class="num" style="${td}">${it.taxRate}%</td>` : ''}
      <td class="num" style="${td}font-weight:700;">${num(doc, it.total)}</td>
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_simple_retail', doc, `
    <div style="border:2px solid ${escapeHtml(accent)};font-family:Georgia,'Times New Roman',serif;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;padding:3px 8px;border-bottom:1px solid ${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};">
        <span>Page No. 1 of 1</span>
        <span style="font-weight:900;font-size:${REGULAR_TYPOGRAPHY.docTitle};color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</span>
        <span style="text-align:right;">${copyBannerLabelHtml(doc)}</span>
      </div>
      <div style="text-align:center;padding:8px 10px;border-bottom:1px solid ${escapeHtml(accent)};">
        ${logoHtml(doc, 40) ? `<div style="display:flex;justify-content:center;margin-bottom:3px;">${logoHtml(doc, 40)}</div>` : ''}
        ${companyIdentityHtml(doc, accent, '18px')}
      </div>
      ${complianceNoticesHtml(doc)}

      <div style="display:grid;grid-template-columns:1.1fr 1fr;border-bottom:1px solid ${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};padding:6px 10px;gap:10px;">
        <div>
          ${f.showCustomerDetails ? `<div style="font-weight:800;margin-bottom:2px;">${escapeHtml(partyRoleBlocks(doc).primaryTitle)}</div>
          <div><b>${escapeHtml(partyRoleBlocks(doc).primaryName)}</b></div>
          ${partyRoleBlocks(doc).primaryAddress ? `<div>${escapeHtml(partyRoleBlocks(doc).primaryAddress)}</div>` : ''}
          ${partyRoleBlocks(doc).primaryPhone ? `<div>Ph: ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}</div>` : ''}
          ${partyRoleBlocks(doc).primaryGstin ? `<div>GSTIN: ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}</div>` : ''}
          ${doc.semantics.isInwardPartyOrder ? `<div style="margin-top:4px;border-top:1px dashed #cbd5e1;padding-top:2px;"><b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)} ${escapeHtml(partyRoleBlocks(doc).secondaryAddress)}</div>` : ''}` : '&nbsp;'}
        </div>
        <div>
          <div><b>${escapeHtml(doc.semantics.billNumberLabel)} :</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div><b>${escapeHtml(doc.semantics.billDateLabel)} :</b> ${escapeHtml(doc.date)}</div>
          ${doc.dueDate ? `<div><b>Due date :</b> ${escapeHtml(doc.dueDate)}</div>` : ''}
          ${doc.placeOfSupply ? `<div><b>Place of Supply :</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}
          ${f.showReverseCharge ? `<div><b>Reverse Charge :</b> ${doc.reverseCharge ? 'Yes' : 'No'}</div>` : ''}
          ${originalInvoiceRefHtml(doc)}
        </div>
      </div>

      <div class="items-zone">
      <table style="border-bottom:1.5px solid ${escapeHtml(accent)};">
        <thead>
          <tr>
            ${f.showItemSNo ? `<th style="${th}width:34px;">Sr.</th>` : ''}
            <th style="${th}text-align:left;">Item Description</th>
            ${f.showHsn ? `<th style="${th}width:62px;">HSN</th>` : ''}
            <th style="${th}width:66px;">Qty</th>
            <th style="${th}width:76px;text-align:right;">Unit Price</th>
            ${f.showDiscount ? `<th style="${th}width:60px;text-align:right;">Disc.</th>` : ''}
            ${showTax ? `<th style="${th}width:52px;text-align:right;">GST %</th>` : ''}
            <th style="${th}width:84px;text-align:right;">Amount (₹)</th>
          </tr>
        </thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 2 + (f.showDiscount ? 1 : 0) + (showTax ? 1 : 0) + 1, td, doc.items.length, 14)}</tbody>
        <tfoot>
          <tr style="border-top:1.5px solid ${escapeHtml(accent)};font-weight:900;background:#f8fafc;">
            <td colspan="${leadSpan}" style="border:1px solid ${escapeHtml(accent)};padding:5px 6px;text-align:center;">Total</td>
            <td class="ctr" style="border:1px solid ${escapeHtml(accent)};padding:5px 6px;">${f.showTotalQty ? doc.totalQty : ''}</td>
            <td style="border:1px solid ${escapeHtml(accent)};"></td>
            ${f.showDiscount ? `<td class="num" style="border:1px solid ${escapeHtml(accent)};padding:5px 6px;">${doc.discountTotal > 0 ? num(doc, doc.discountTotal) : ''}</td>` : ''}
            ${showTax ? `<td class="num" style="border:1px solid ${escapeHtml(accent)};padding:4px 4px;font-size:${REGULAR_TYPOGRAPHY.meta};">${num(doc, doc.hsnMatrix.totalTax)}</td>` : ''}
            <td class="num" style="border:1px solid ${escapeHtml(accent)};padding:5px 6px;font-size:${REGULAR_TYPOGRAPHY.docTitle};color:${escapeHtml(accent)};">${money(doc, doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      </div>

      <div class="sheet-footer">
      ${showTax ? `<div style="display:flex;justify-content:flex-end;gap:14px;padding:3px 10px;border-bottom:1px solid ${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};"><span><b>Taxable:</b> ${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span><span><b>Total Tax:</b> ${money(doc, doc.hsnMatrix.totalTax)}</span>${doc.roundOff && Math.abs(doc.roundOff) >= 0.01 ? `<span><b>Round Off:</b> ${doc.roundOff > 0 ? '+' : '-'}${money(doc, Math.abs(doc.roundOff))}</span>` : ''}</div>` : ''}
      ${f.showAmountInWords ? `<div style="padding:5px 10px;border-bottom:1px solid ${escapeHtml(accent)};font-weight:700;font-size:${REGULAR_TYPOGRAPHY.meta};">${escapeHtml(doc.amountInWords)}</div>` : ''}
      ${youSavedBarHtml(doc, accent)}
      ${renderHsnMatrixHtml(doc, accent, '#f8fafc', { borderColor: accent })}

      <div class="no-break" style="display:grid;grid-template-columns:1fr 1fr 1fr;border-top:1px solid ${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="padding:6px 8px;border-right:1px solid ${escapeHtml(accent)};">
          ${termsBlockHtml(doc, accent)}
          ${customerSigHtml(doc)}
        </div>
        <div style="padding:6px 8px;border-right:1px solid ${escapeHtml(accent)};text-align:center;">
          ${f.showBankDetails ? `<div style="text-align:left;">${bankLinesHtml(doc)}</div>` : ''}
          ${qrBlockHtml(doc, 72)}
        </div>
        <div style="padding:6px 8px;">${sigHtml(doc)}</div>
      </div>
      </div>
    </div>
    ${footerNoteAndGreetingHtml(doc, accent)}
  `, 'A4', 'padding:4px;');
}

/**
 * 8. Crimson Retail GST — Solid Accent Header Bar, 4-Cell Balance Strip & Remark Block
 */
export function renderCrimsonRetail(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `background:${escapeHtml(accent)};color:#fff;padding:5px 6px;font-size:${REGULAR_TYPOGRAPHY.meta};border:1px solid ${escapeHtml(accent)};`;
  const td = `border:1px solid #d1d5db;padding:5px 6px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}"><b>${escapeHtml(it.name)}</b>${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      ${f.showDiscount ? `<td class="num" style="${td}">${it.discountAmt > 0 ? `-${num(doc, it.discountAmt)}` : '-'}</td>` : ''}
      ${showTax ? `<td class="num" style="${td}">${num(doc, it.taxAmt)} (${it.taxRate}%)</td>` : ''}
      <td class="num" style="${td}font-weight:700;">${money(doc, it.total)}</td>
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_crimson_retail', doc, `
    <div style="border:1.5px solid #cbd5e1;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:grid;grid-template-columns:1.2fr 1fr;border-bottom:2px solid ${escapeHtml(accent)};padding:8px 12px;gap:10px;align-items:center;">
        <div style="display:flex;gap:10px;align-items:center;">${logoHtml(doc, 46)}<div>${companyIdentityHtml(doc, accent, '19px')}</div></div>
        <div style="text-align:right;font-size:${REGULAR_TYPOGRAPHY.meta};">
          <div style="font-size:${REGULAR_TYPOGRAPHY.grandTotal};font-weight:900;color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</div>${copyBannerLabelHtml(doc, `display:block;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#475569;`)}
          <div><b>Invoice No:</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div><b>Date:</b> ${escapeHtml(doc.date)}</div>
          ${originalInvoiceRefHtml(doc)}
        </div>
      </div>
      ${complianceNoticesHtml(doc)}
      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #d1d5db;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="padding:6px 10px;border-right:1px solid #d1d5db;">${f.showCustomerDetails ? `<b>${escapeHtml(partyRoleBlocks(doc).primaryTitle)}:</b> <b>${escapeHtml(partyRoleBlocks(doc).primaryName)}</b><div>${escapeHtml(partyRoleBlocks(doc).primaryAddress)}</div>${partyRoleBlocks(doc).primaryPhone ? `<div>Ph: ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}</div>` : ''}${partyRoleBlocks(doc).primaryGstin ? `<div>GSTIN: ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}</div>` : ''}` : '&nbsp;'}</div>
        <div style="padding:6px 10px;">${f.showCustomerDetails && (doc.semantics.isInwardPartyOrder || f.showShipTo) ? `<b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> <b>${escapeHtml(partyRoleBlocks(doc).secondaryName)}</b><div>${escapeHtml(partyRoleBlocks(doc).secondaryAddress)}</div>${partyRoleBlocks(doc).secondaryGstin ? `<div>GSTIN: ${escapeHtml(partyRoleBlocks(doc).secondaryGstin)}</div>` : ''}` : ''}${doc.placeOfSupply ? `<div><b>POS:</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}</div>
      </div>

      <div class="items-zone">
      <table>
        <thead><tr>
          ${f.showItemSNo ? `<th style="${th}width:30px;">#</th>` : ''}
          <th style="${th}text-align:left;">Item Name</th>
          ${f.showHsn ? `<th style="${th}width:60px;">HSN</th>` : ''}
          <th style="${th}width:60px;">Qty</th>
          <th style="${th}width:64px;text-align:right;">Rate</th>
          ${f.showDiscount ? `<th style="${th}width:56px;text-align:right;">Disc</th>` : ''}
          ${showTax ? `<th style="${th}width:76px;text-align:right;">GST</th>` : ''}
          <th style="${th}width:80px;text-align:right;">Amount</th>
        </tr></thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 2 + (f.showDiscount ? 1 : 0) + (showTax ? 1 : 0) + 1, td, doc.items.length, 14)}</tbody>
      </table>
      </div>

      <div class="sheet-footer">
      <div class="no-break" style="display:grid;grid-template-columns:repeat(4,1fr);background:#f8fafc;border-top:1px solid #d1d5db;border-bottom:1px solid #d1d5db;font-size:${REGULAR_TYPOGRAPHY.meta};text-align:center;">
        <div style="padding:4px;border-right:1px solid #d1d5db;"><b>Received:</b> ${money(doc, doc.receivedAmount)}</div>
        <div style="padding:4px;border-right:1px solid #d1d5db;"><b>Balance:</b> ${money(doc, doc.balanceAmount)}</div>
        <div style="padding:4px;border-right:1px solid #d1d5db;">${f.showPaymentMode && doc.paymentMode ? `<b>Mode:</b> ${escapeHtml(doc.paymentMode)}` : '&nbsp;'}</div>
        <div style="padding:4px;">${f.showTotalQty ? `<b>Total Qty:</b> ${doc.totalQty}` : '&nbsp;'}</div>
      </div>

      <div class="no-break" style="display:flex;justify-content:space-between;gap:12px;padding:6px 10px;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="flex:1;">
          ${amountInWordsHtml(doc)}
          ${taxInWordsHtml(doc)}
          ${doc.remark ? `<div style="margin-top:4px;padding:4px 6px;background:#fef2f2;border-left:2px solid ${escapeHtml(accent)};"><b>Remark:</b> ${escapeHtml(doc.remark)}</div>` : ''}
          ${youSavedBarHtml(doc, accent)}
        </div>
        <div style="min-width:205px;border:1px solid #cbd5e1;">
          <div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #e2e8f0;"><span>Taxable</span><span class="num">${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
          ${extraChargesSummaryHtml(doc)}
          ${taxSummaryLinesHtml(doc)}
          ${showTax ? `<div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #e2e8f0;font-weight:700;font-size:${REGULAR_TYPOGRAPHY.meta};"><span>Total Tax</span><span class="num">${money(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
          ${roundOffRowHtml(doc, `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #e2e8f0;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          <div style="display:flex;justify-content:space-between;padding:5px 6px;background:${escapeHtml(accent)};color:#fff;font-weight:900;font-size:${REGULAR_TYPOGRAPHY.docTitle};"><span>Grand Total</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
          ${previousBalanceRowsHtml(doc, `padding:2px 6px;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
        </div>
      </div>

      <div style="padding:0 10px 6px;">${renderHsnMatrixHtml(doc, accent, '#fef2f2')}</div>

      <div class="no-break" style="display:grid;grid-template-columns:1fr auto 1fr;gap:10px;padding:8px 10px;border-top:1px solid #d1d5db;align-items:end;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div>${f.showBankDetails ? `<b>Bank Details</b>${bankLinesHtml(doc)}` : ''}${termsBlockHtml(doc, accent)}${customerSigHtml(doc)}</div>
        <div>${qrBlockHtml(doc, 76)}</div>
        <div>${sigHtml(doc)}</div>
      </div>
      </div>
    </div>
    ${footerNoteAndGreetingHtml(doc, accent)}
  `);
}

/**
 * 9. Crimson Wave Modern — Dark Charcoal Header, Curved SVG Waves & Rounded Net Total
 */
export function renderWavePremium(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `background:${escapeHtml(accent)};color:#fff;padding:5px 5px;font-size:${REGULAR_TYPOGRAPHY.meta};`;
  const td = `border-bottom:1px solid #e2e8f0;padding:5px 5px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}"><b>${escapeHtml(it.name)}</b></td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      ${f.showMrp ? `<td class="num" style="${td}">${it.mrp > 0 ? num(doc, it.mrp) : '-'}</td>` : ''}
      <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      ${f.showDiscount ? `<td class="num" style="${td}">${it.discountAmt > 0 ? `-${num(doc, it.discountAmt)}` : '-'}</td>` : ''}
      ${showTax ? `<td class="num" style="${td}">${num(doc, it.taxAmt)} (${it.taxRate}%)</td>` : ''}
      <td class="num" style="${td}font-weight:800;">${money(doc, it.total)}</td>
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_wave_premium', doc, `
    <div style="background:#0f172a;color:#fff;padding:12px 14px 4px;display:flex;justify-content:space-between;align-items:center;">
      <div style="display:flex;align-items:center;gap:10px;">${logoHtml(doc, 42)}<div>${companyIdentityHtml(doc, '#ffffff', '18px', true)}</div></div>
      <div style="text-align:right;">
        <div style="font-size:${REGULAR_TYPOGRAPHY.grandTotal};font-weight:900;">${escapeHtml(doc.docTitle)}</div>${copyBannerLabelHtml(doc, `display:block;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;opacity:0.9;`)}
        <div style="font-size:${REGULAR_TYPOGRAPHY.meta};opacity:0.85;">#${escapeHtml(doc.invoiceNo)} • ${escapeHtml(doc.date)}</div>
      </div>
    </div>
    <svg viewBox="0 0 800 26" preserveAspectRatio="none" style="width:100%;height:20px;display:block;margin-bottom:6px;">
      <path d="M0,0 L800,0 L800,8 C560,28 240,-4 0,20 Z" fill="${escapeHtml(accent)}"/>
    </svg>
    ${complianceNoticesHtml(doc)}
    <div style="display:flex;justify-content:space-between;padding:4px 6px;margin-bottom:6px;border-left:3px solid ${escapeHtml(accent)};background:#f8fafc;font-size:${REGULAR_TYPOGRAPHY.meta};">
      <div>${f.showCustomerDetails ? `<b>${escapeHtml(partyRoleBlocks(doc).primaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).primaryName)}${partyRoleBlocks(doc).primaryAddress ? ` • ${escapeHtml(partyRoleBlocks(doc).primaryAddress)}` : ''}${partyRoleBlocks(doc).primaryPhone ? ` • Ph: ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}` : ''} ${partyRoleBlocks(doc).primaryGstin ? `| GSTIN: ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}` : ''}${doc.semantics.isInwardPartyOrder ? ` | <b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)}` : ''}` : '&nbsp;'}</div>
      <div>${doc.placeOfSupply ? `<b>POS:</b> ${escapeHtml(doc.placeOfSupply)}` : ''} ${f.showPaymentMode && doc.paymentMode ? `| <b>Mode:</b> ${escapeHtml(doc.paymentMode)}` : ''}</div>
    </div>
    <div class="items-zone">
    <table>
      <thead><tr>
        ${f.showItemSNo ? `<th style="${th}width:28px;">#</th>` : ''}
        <th style="${th}text-align:left;">Product</th>
        ${f.showHsn ? `<th style="${th}width:56px;">HSN</th>` : ''}
        ${f.showMrp ? `<th style="${th}width:54px;text-align:right;">MRP</th>` : ''}
        <th style="${th}width:54px;">Qty</th>
        <th style="${th}width:60px;text-align:right;">Rate</th>
        ${f.showDiscount ? `<th style="${th}width:54px;text-align:right;">Disc</th>` : ''}
        ${showTax ? `<th style="${th}width:72px;text-align:right;">Tax</th>` : ''}
        <th style="${th}width:78px;text-align:right;">Amount</th>
      </tr></thead>
      <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + (f.showMrp ? 1 : 0) + 2 + (f.showDiscount ? 1 : 0) + (showTax ? 1 : 0) + 1, 'border-right:1px solid #f1f5f9;padding:0;', doc.items.length, 14)}</tbody>
    </table>
    </div>
    <div class="sheet-footer">
    <div class="no-break" style="display:flex;justify-content:space-between;gap:14px;padding:8px 2px;font-size:${REGULAR_TYPOGRAPHY.meta};border-top:1px solid #cbd5e1;">
      <div style="flex:1;">
        ${amountInWordsHtml(doc)}
        ${taxInWordsHtml(doc)}
        ${youSavedBarHtml(doc, accent)}
        ${f.showBankDetails ? `<div style="margin-top:4px;"><b>Bank Details</b>${bankLinesHtml(doc)}</div>` : ''}
        ${f.showDeclaration ? `<div style="margin-top:4px;font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">${escapeHtml(doc.declarationText)}</div>` : ''}
        ${termsBlockHtml(doc, accent)}
      </div>
      <div style="min-width:205px;">
        <div style="display:flex;justify-content:space-between;padding:2px 4px;"><span>Taxable</span><span class="num">${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
        ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;padding:2px 4px;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
        ${showTax ? `<div style="display:flex;justify-content:space-between;padding:2px 4px;font-weight:700;font-size:${REGULAR_TYPOGRAPHY.meta};"><span>Total Tax</span><span class="num">${money(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
        ${roundOffRowHtml(doc, `display:flex;justify-content:space-between;padding:2px 4px;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
        <div style="margin-top:4px;background:${escapeHtml(accent)};color:#fff;border-radius:8px;padding:6px 10px;display:flex;justify-content:space-between;font-weight:900;font-size:${REGULAR_TYPOGRAPHY.grandTotal};"><span>NET TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
      </div>
    </div>
    ${renderHsnMatrixHtml(doc, accent, '#f8fafc')}
    <div class="no-break" style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;padding-top:6px;border-top:1px solid #cbd5e1;">
      <div>${customerSigHtml(doc)}</div>
      <div>${qrBlockHtml(doc, 72)}</div>
      <div>${sigHtml(doc)}</div>
    </div>
    ${footerNoteAndGreetingHtml(doc, accent)}
    <svg viewBox="0 0 800 20" preserveAspectRatio="none" style="width:100%;height:14px;display:block;margin-top:8px;">
      <path d="M0,12 C260,-4 540,24 800,4 L800,20 L0,20 Z" fill="${escapeHtml(accent)}"/>
    </svg>
    </div>
  `);
}

/**
 * 10. Monochrome Laser Clean — Zero-Fill Ink-Saver Grayscale 6-Column Layout
 */
export function renderMonoLaser(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `border-top:1.5px solid ${escapeHtml(accent)};border-bottom:1.5px solid ${escapeHtml(accent)};padding:4px 5px;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:800;text-align:left;`;
  const td = `border-bottom:1px solid #d1d5db;padding:4px 5px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}">${escapeHtml(it.name)}${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      <td class="num" style="${td}">${qtyStr(doc, it)}</td>
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      ${showTax ? `<td class="num" style="${td}">${it.taxRate}%</td>` : ''}
      <td class="num" style="${td}font-weight:700;">${num(doc, it.total)}</td>
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_mono_laser', doc, `
    <div style="border:1px solid ${escapeHtml(accent)};padding:8px 10px;background:#fff;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:flex;justify-content:space-between;border-bottom:1.5px solid ${escapeHtml(accent)};padding-bottom:6px;margin-bottom:6px;">
        <div>${companyIdentityHtml(doc, accent, '15px')}</div>
        <div style="text-align:right;font-size:${REGULAR_TYPOGRAPHY.meta};"><b style="font-size:${REGULAR_TYPOGRAPHY.docTitle};color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</b><div>${copyBannerLabelHtml(doc, `font-weight:700;`)}</div><div>#${escapeHtml(doc.invoiceNo)} | ${escapeHtml(doc.date)}</div>${originalInvoiceRefHtml(doc)}</div>
      </div>
      ${complianceNoticesHtml(doc)}
      <div style="display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};margin-bottom:6px;">
        <span>${f.showCustomerDetails ? `<b>${escapeHtml(partyRoleBlocks(doc).primaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).primaryName)}${partyRoleBlocks(doc).primaryAddress ? ` • ${escapeHtml(partyRoleBlocks(doc).primaryAddress)}` : ''}${partyRoleBlocks(doc).primaryPhone ? ` • Ph: ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}` : ''} ${partyRoleBlocks(doc).primaryGstin ? `| GSTIN: ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}` : ''}${doc.semantics.isInwardPartyOrder ? ` | <b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)}` : ''}` : ''}</span>
        <span>${doc.placeOfSupply ? `<b>POS:</b> ${escapeHtml(doc.placeOfSupply)}` : ''}</span>
      </div>
      <div class="items-zone">
      <table>
        <thead><tr>
          ${f.showItemSNo ? `<th style="${th}width:28px;text-align:center;">#</th>` : ''}
          <th style="${th}">Item</th>
          ${f.showHsn ? `<th style="${th}width:58px;text-align:center;">HSN</th>` : ''}
          <th style="${th}width:58px;text-align:right;">Qty</th>
          <th style="${th}width:64px;text-align:right;">Rate</th>
          ${showTax ? `<th style="${th}width:44px;text-align:right;">Tax%</th>` : ''}
          <th style="${th}width:78px;text-align:right;">Amount</th>
        </tr></thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 2 + (showTax ? 1 : 0) + 1, 'border-right:1px solid #f3f4f6;padding:0;', doc.items.length, 14)}</tbody>
      </table>
      </div>
      <div class="sheet-footer">
      <div class="no-break" style="display:flex;justify-content:space-between;gap:12px;padding:6px 0;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="flex:1;">
          ${amountInWordsHtml(doc)}
          ${youSavedBarHtml(doc, accent)}
          ${f.showBankDetails ? `<div style="margin-top:3px;">${bankLinesHtml(doc)}</div>` : ''}
          ${termsBlockHtml(doc, accent)}
        </div>
        <div style="min-width:190px;border-top:1px solid ${escapeHtml(accent)};padding-top:3px;">
          <div style="display:flex;justify-content:space-between;"><span>Taxable</span><span class="num">${money(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
          ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          ${showTax ? `<div style="display:flex;justify-content:space-between;font-weight:700;font-size:${REGULAR_TYPOGRAPHY.meta};"><span>Total Tax</span><span class="num">${money(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
          ${roundOffRowHtml(doc, `display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          <div style="display:flex;justify-content:space-between;font-weight:900;font-size:${REGULAR_TYPOGRAPHY.docTitle};border-top:1.5px solid ${escapeHtml(accent)};margin-top:2px;padding-top:2px;"><span>TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
        </div>
      </div>
      ${renderHsnMatrixHtml(doc, accent, '#ffffff', { borderColor: '#6b7280' })}
      <div class="no-break" style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:8px;">
        <div>${customerSigHtml(doc)}</div>
        <div>${qrBlockHtml(doc, 68)}</div>
        <div>${sigHtml(doc)}</div>
      </div>
      ${footerNoteAndGreetingHtml(doc, accent)}
      </div>
    </div>
  `);
}

/**
 * 11. Executive Compact A5 — Space-Engineered Dense Half-Page 6-Column Layout
 */
export function renderCompactA5(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `border:1px solid ${escapeHtml(accent)};padding:3px 4px;background:#f1f5f9;color:${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};`;
  const td = `border:1px solid #cbd5e1;padding:2.5px 4px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;

  const rows = doc.items
    .map((it) => `<tr>
      ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
      <td style="${td}"><b>${escapeHtml(it.name)}</b>${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
      ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
      <td class="num" style="${td}">${qtyStr(doc, it)}</td>
      <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
      ${showTax ? `<td class="num" style="${td}">${it.taxRate}%</td>` : ''}
      <td class="num" style="${td}font-weight:700;">${money(doc, it.total)}</td>
    </tr>`)
    .join('');

  return wrapRegularDoc('regular_compact_a5', doc, `
    <div style="border:1.5px solid ${escapeHtml(accent)};padding:6px 8px;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid ${escapeHtml(accent)};padding-bottom:3px;margin-bottom:4px;">
        <div>${companyIdentityHtml(doc, accent, '12.5px')}</div>
        <div style="text-align:right;font-size:${REGULAR_TYPOGRAPHY.meta};"><b style="font-size:${REGULAR_TYPOGRAPHY.body};color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</b><div>${copyBannerLabelHtml(doc, `font-weight:700;`)}</div><div>#${escapeHtml(doc.invoiceNo)} | ${escapeHtml(doc.date)}</div></div>
      </div>
      ${complianceNoticesHtml(doc)}
      <div style="font-size:${REGULAR_TYPOGRAPHY.meta};margin-bottom:3px;display:flex;justify-content:space-between;"><span>${f.showCustomerDetails ? `<b>${escapeHtml(partyRoleBlocks(doc).primaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).primaryName)}${partyRoleBlocks(doc).primaryPhone ? ` • ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}` : ''}${partyRoleBlocks(doc).primaryGstin ? ` • GSTIN: ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}` : ''}${doc.semantics.isInwardPartyOrder ? ` | <b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)}` : ''}` : ''}</span><span>${f.showPaymentMode && doc.paymentMode ? `<b>Mode:</b> ${escapeHtml(doc.paymentMode)}` : ''}</span></div>
      <div class="items-zone">
      <table>
        <thead><tr>
          ${f.showItemSNo ? `<th style="${th}width:22px;">#</th>` : ''}
          <th style="${th}text-align:left;">Item</th>
          ${f.showHsn ? `<th style="${th}width:44px;">HSN</th>` : ''}
          <th style="${th}width:44px;text-align:right;">Qty</th>
          <th style="${th}width:48px;text-align:right;">Rate</th>
          ${showTax ? `<th style="${th}width:34px;text-align:right;">Tax%</th>` : ''}
          <th style="${th}width:60px;text-align:right;">Amt</th>
        </tr></thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 2 + (showTax ? 1 : 0) + 1, td, doc.items.length, 10)}</tbody>
      </table>
      </div>
      <div class="sheet-footer">
      <div class="no-break" style="display:flex;justify-content:space-between;gap:8px;margin-top:4px;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="flex:1;">${f.showTotalQty ? `<b>Qty:</b> ${doc.totalQty} | ` : ''}${f.showAmountInWords ? escapeHtml(doc.amountInWords) : ''}${youSavedBarHtml(doc, accent)}${f.showBankDetails ? `<div style="margin-top:2px;">${bankLinesHtml(doc)}</div>` : ''}${termsBlockHtml(doc, accent)}</div>
        <div style="min-width:155px;border:1px solid ${escapeHtml(accent)};padding:3px 5px;">
          ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          ${showTax ? `<div style="display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;"><span>Total Tax</span><span class="num">${money(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
          ${roundOffRowHtml(doc, `display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          <div style="display:flex;justify-content:space-between;font-weight:900;font-size:${REGULAR_TYPOGRAPHY.body};color:${escapeHtml(accent)};"><span>TOTAL</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
        </div>
      </div>
      ${renderHsnMatrixHtml(doc, accent, '#f8fafc')}
      <div class="no-break" style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:5px;">
        <div>${qrBlockHtml(doc, 54)}</div>
        <div>${sigHtml(doc)}</div>
      </div>
      ${footerNoteAndGreetingHtml(doc, accent)}
      </div>
    </div>
  `, 'A5');
}
