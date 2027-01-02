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
  renderRegularItemThumb,
  roundOffRowHtml,
  sigHtml,
  taxInWordsHtml,
  taxSummaryLinesHtml,
  termsBlockHtml,
  wrapRegularDoc,
  youSavedBarHtml,
} from './shared';

/**
 * 1. Gujarat Freight Tools Reference — Industrial Corporate (8-Column GST Split + Watermark + Customer Sig)
 */
export function renderCorporateTeal(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const showCessCol = showTax && f.showCess && doc.cessTotal > 0.001;
  const taxColTitle = doc.isInterState ? 'IGST' : doc.isUtgst ? 'CGST / UTGST' : 'CGST / SGST';
  const th = `border:1px solid #334155;padding:4px 5px;background:#f8fafc;color:${escapeHtml(accent)};`;
  const td = 'border-left:1px solid #334155;border-right:1px solid #334155;padding:4px 5px;vertical-align:top;';

  const rows = doc.items
    .map((it) => {
      const sp = itemTaxSplit(doc, it);
      const gstAmt = doc.isInterState ? sp.igst : sp.cgst + (doc.isUtgst ? sp.utgst : sp.sgst);
      const taxRateTxt = doc.isInterState ? `${it.taxRate}%` : `${sp.halfRate}+${sp.halfRate}%`;
      return `<tr>
        ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
        <td style="${td}"><b>${escapeHtml(it.name)}</b>${it.description ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">${escapeHtml(it.description)}</div>` : ''}${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
        ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
        <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
        <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
        <td class="num" style="${td}">${num(doc, it.taxable)}</td>
        ${
          showTax
            ? `<td class="num" style="${td}">${taxRateTxt}</td><td class="num" style="${td}">${num(doc, gstAmt)}${showCessCol && it.cessAmt > 0 ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};">+${num(doc, it.cessAmt)} Cess</div>` : ''}</td>`
            : ''
        }
        <td class="num" style="${td}font-weight:700;">${num(doc, it.total)}</td>
      </tr>`;
    })
    .join('');

  const fillerCols = (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 3 + (showTax ? 2 : 0) + 1;
  const blankRows = renderFillerRow(fillerCols, td, doc.items.length, 14);

  const leadSpan = (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0);
  const roles = partyRoleBlocks(doc);

  return wrapRegularDoc('regular_corporate_teal', doc, `
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px;gap:12px;">
      <div style="flex:1;">
        ${companyIdentityHtml(doc, accent)}
        <div style="background:${escapeHtml(accent)};color:#fff;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;padding:3px 10px;margin:4px 0 0;">${escapeHtml(doc.companyTagline || 'Manufacturing & Supply of Precision Goods')}</div>
      </div>
      <div style="text-align:right;font-size:${REGULAR_TYPOGRAPHY.meta};min-width:120px;">
        <div style="display:flex;justify-content:flex-end;margin-bottom:3px;">${logoHtml(doc, 46)}</div>
        ${doc.companyWebsite ? `<div><b>Web :</b> ${escapeHtml(doc.companyWebsite)}</div>` : ''}
      </div>
    </div>

    ${complianceNoticesHtml(doc)}

    <div style="border:1.5px solid #0f172a;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1.5px solid #0f172a;padding:4px 8px;background:#f8fafc;">
        <div></div>
        <div style="font-size:${REGULAR_TYPOGRAPHY.docTitle};font-weight:700;color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</div>
        <div style="display:flex;justify-content:flex-end;align-items:center;gap:6px;">
          ${copyBannerLabelHtml(doc, `font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;`)}
          ${copyCheckboxesHtml(doc, '#334155')}
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1.15fr 1fr;border-bottom:1px solid #334155;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="padding:5px 8px;border-right:1px solid #334155;">
          ${f.showCustomerDetails ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:800;text-align:center;border-bottom:1px solid #cbd5e1;margin-bottom:3px;padding-bottom:2px;">${escapeHtml(roles.primaryTitle)}</div>
          <div><b>M/S :</b> <b>${escapeHtml(roles.primaryName)}</b></div>
          ${roles.primaryAddress ? `<div><b>Address :</b> ${escapeHtml(roles.primaryAddress)}</div>` : ''}
          ${roles.primaryPhone ? `<div><b>Phone :</b> ${escapeHtml(roles.primaryPhone)}</div>` : ''}
          ${roles.primaryGstin ? `<div><b>GSTIN :</b> ${escapeHtml(roles.primaryGstin)}</div>` : ''}
          ${doc.placeOfSupply ? `<div><b>Place of Supply :</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}
          ${f.showShipTo && (roles.secondaryName || roles.secondaryAddress) ? `<div style="margin-top:4px;border-top:1px dashed #cbd5e1;padding-top:2px;"><b>${escapeHtml(roles.secondaryTitle)} :</b> ${escapeHtml(roles.secondaryName)} ${escapeHtml(roles.secondaryAddress)}</div>` : ''}` : '&nbsp;'}
        </div>
        <div style="padding:5px 8px;display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;align-content:start;">
          <div><b>${escapeHtml(doc.semantics.billNumberLabel)}</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div><b>${escapeHtml(doc.semantics.billDateLabel)}</b> ${escapeHtml(doc.date)}</div>
          ${originalInvoiceRefHtml(doc)}
          ${f.showPaymentMode && doc.paymentMode ? `<div><b>Mode :</b> ${escapeHtml(doc.paymentMode)}</div>` : ''}
          ${f.showTransportDetails ? `
            ${doc.challanNo ? `<div><b>Challan No</b> ${escapeHtml(doc.challanNo)}</div><div><b>Challan Date</b> ${escapeHtml(doc.challanDate || doc.date)}</div>` : ''}
            ${doc.ewayBillNo ? `<div><b>E-Way Bill No.</b> ${escapeHtml(doc.ewayBillNo)}</div>` : ''}
            ${doc.transportName ? `<div><b>Transport</b> ${escapeHtml(doc.transportName)}</div>` : ''}
            ${doc.transportId ? `<div><b>Transport ID</b> ${escapeHtml(doc.transportId)}</div>` : ''}
            ${doc.vehicleNo ? `<div><b>Vehicle No.</b> ${escapeHtml(doc.vehicleNo)}</div>` : ''}
          ` : ''}
          ${f.showReverseCharge ? `<div><b>Reverse Charge :</b> ${doc.reverseCharge ? 'YES' : 'NO'}</div>` : ''}
        </div>
      </div>

      <div class="items-zone">
      <table style="font-size:${REGULAR_TYPOGRAPHY.body};border-bottom:1.5px solid #0f172a;">
        <thead>
          <tr>
            ${f.showItemSNo ? `<th rowspan="2" style="${th}width:30px;">Sr.<br/>No.</th>` : ''}
            <th rowspan="2" style="${th}text-align:left;">Name of Product / Service</th>
            ${f.showHsn ? `<th rowspan="2" style="${th}width:60px;">HSN / SAC</th>` : ''}
            <th rowspan="2" style="${th}width:56px;">Qty</th>
            <th rowspan="2" style="${th}width:64px;text-align:right;">Rate</th>
            <th rowspan="2" style="${th}width:70px;text-align:right;">Taxable Value</th>
            ${showTax ? `<th colspan="2" style="${th}text-align:center;">${taxColTitle}</th>` : ''}
            <th rowspan="2" style="${th}width:72px;text-align:right;">Total</th>
          </tr>
          ${showTax ? `<tr><th style="${th}width:44px;text-align:right;">%</th><th style="${th}width:58px;text-align:right;">Amount</th></tr>` : ''}
        </thead>
        <tbody>${rows}${blankRows}</tbody>
        <tfoot>
          <tr style="border-top:1.5px solid #0f172a;font-weight:800;background:#f8fafc;">
            <td colspan="${leadSpan}" style="border:1px solid #334155;padding:4px 5px;text-align:right;">Total</td>
            <td class="ctr" style="border:1px solid #334155;padding:4px 5px;">${f.showTotalQty ? doc.totalQty : ''}</td>
            <td style="border:1px solid #334155;"></td>
            <td class="num" style="border:1px solid #334155;padding:4px 5px;">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</td>
            ${showTax ? `<td style="border:1px solid #334155;"></td><td class="num" style="border:1px solid #334155;padding:4px 5px;">${num(doc, doc.hsnMatrix.totalTax)}</td>` : ''}
            <td class="num" style="border:1px solid #334155;padding:4px 5px;">${num(doc, doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      </div>

      <div class="sheet-footer no-break" style="display:grid;grid-template-columns:1.25fr 1fr;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="border-right:1.5px solid #0f172a;display:flex;flex-direction:column;">
          <div style="padding:5px 8px;border-bottom:1px solid #334155;">
            <div style="text-align:center;font-weight:800;border-bottom:1px solid #cbd5e1;margin-bottom:3px;">Total in words</div>
            <div style="text-align:center;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;">${f.showAmountInWords ? escapeHtml(doc.amountInWords.toUpperCase()) : '&nbsp;'}</div>
            ${taxInWordsHtml(doc)}
          </div>
          ${f.showBankDetails || (!doc.isPurchaseDoc && doc.flags.showUpiQr && doc.balanceAmount > 0.01 && doc.upiQrDataUrl) ? `
          <div style="padding:5px 8px;border-bottom:1px solid #334155;display:flex;justify-content:space-between;gap:8px;align-items:center;">
            <div style="flex:1;">${f.showBankDetails ? `<div style="font-weight:800;margin-bottom:2px;">Bank Details</div>${bankLinesHtml(doc)}` : ''}</div>
            <div>${qrBlockHtml(doc, 72, false, 'Pay using UPI')}</div>
          </div>` : ''}
          <div style="padding:5px 8px;flex:1;display:flex;flex-direction:column;justify-content:space-between;">
            <div>
              ${termsBlockHtml(doc, accent, { headerBorderBottom: '1px solid #cbd5e1' })}
              ${youSavedBarHtml(doc, accent)}
            </div>
            ${customerSigHtml(doc)}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;justify-content:space-between;padding:3px 6px;border-bottom:1px solid #cbd5e1;"><span>Taxable Amount</span><span class="num">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
            ${extraChargesSummaryHtml(doc, `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
            ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
            ${showTax ? `<div style="display:flex;justify-content:space-between;padding:3px 6px;border-bottom:1px solid #cbd5e1;font-weight:700;"><span>Total Tax</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
            ${roundOffRowHtml(doc)}
            <div style="display:flex;justify-content:space-between;padding:5px 6px;border-bottom:1px solid #0f172a;font-size:${REGULAR_TYPOGRAPHY.grandTotal};font-weight:700;background:#f8fafc;color:${escapeHtml(accent)};"><span>Total Amount After Tax</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
            ${previousBalanceRowsHtml(doc, `padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
            <div style="text-align:right;padding:2px 6px;font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;">(E &amp; O.E.)</div>
          </div>
          <div style="padding:5px 8px;border-top:1px solid #334155;">
            <div style="font-size:${REGULAR_TYPOGRAPHY.footer};text-align:center;color:#475569;margin-bottom:2px;">Certified that the particulars given above are true and correct.</div>
            ${sigHtml(doc, { center: true, watermark: true })}
          </div>
        </div>
      </div>
    </div>
    ${renderHsnMatrixHtml(doc, accent, '#f8fafc', { borderColor: '#334155' })}
    ${footerNoteAndGreetingHtml(doc, accent)}
  `);
}

/**
 * 2. Photo Studio Reference — Visual Product Studio (8-Column Table with Product Thumbnail Image Slot)
 */
export function renderVisualStudio(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const taxColTitle = doc.isInterState ? 'IGST' : doc.isUtgst ? 'CGST / UTGST' : 'CGST / SGST';
  const th = `border:1px solid #334155;padding:4px 5px;background:#f5f3ff;color:${escapeHtml(accent)};`;
  const td = 'border-left:1px solid #334155;border-right:1px solid #334155;padding:5px 6px;vertical-align:middle;';
  const leadSpan = (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0);

  const rows = doc.items
    .map((it) => {
      const sp = itemTaxSplit(doc, it);
      const gstAmt = doc.isInterState ? sp.igst : sp.cgst + (doc.isUtgst ? sp.utgst : sp.sgst);
      const taxRateTxt = doc.isInterState ? `${it.taxRate}%` : `${sp.halfRate}+${sp.halfRate}%`;
      return `<tr>
        ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
        <td style="${td}">
          <div style="display:flex;align-items:center;gap:7px;">
            ${f.showItemImage ? renderRegularItemThumb(it) : ''}
            <div>
              <div style="font-weight:700;font-size:${REGULAR_TYPOGRAPHY.body};">${escapeHtml(it.name)}</div>
              ${it.description ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-style:italic;color:#475569;">${escapeHtml(it.description)}</div>` : ''}
              ${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}
              ${it.size ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#64748b;">Variant: ${escapeHtml(it.size)}</div>` : ''}
            </div>
          </div>
        </td>
        ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
        <td class="ctr" style="${td}">${qtyStr(doc, it)}</td>
        <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
        <td class="num" style="${td}">${num(doc, it.taxable)}</td>
        ${showTax ? `<td class="num" style="${td}">${taxRateTxt}</td><td class="num" style="${td}">${num(doc, gstAmt)}</td>` : ''}
        <td class="num" style="${td}font-weight:700;">${num(doc, it.total)}</td>
      </tr>`;
    })
    .join('');

  return wrapRegularDoc('regular_visual_studio', doc, `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;gap:10px;">
      <div style="display:flex;align-items:center;gap:10px;">
        ${logoHtml(doc, 54)}
        <div>${companyIdentityHtml(doc, accent)}</div>
      </div>
      <div style="text-align:right;font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">
        ${doc.companyTagline ? `<div style="font-weight:700;color:${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.meta};">${escapeHtml(doc.companyTagline)}</div>` : ''}
        ${!doc.semantics.isInwardPartyOrder && f.showShipTo && doc.shipToAddress ? `<div><b>Ship To:</b> ${escapeHtml(doc.shipToName || doc.partyName)}</div>` : ''}
      </div>
    </div>
    <div style="text-align:center;font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;border-top:1px solid #e2e8f0;padding:3px 0;margin-bottom:4px;">${escapeHtml(doc.companyTagline || 'Quality Products & Services')}</div>
    ${complianceNoticesHtml(doc)}

    <div style="border:1.5px solid #334155;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:grid;grid-template-columns:1fr auto 1fr;align-items:center;border-bottom:1px solid #334155;padding:4px 8px;background:#faf5ff;">
        <div></div>
        <div style="font-size:${REGULAR_TYPOGRAPHY.docTitle};font-weight:700;color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</div>
        <div style="text-align:right;font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;">${copyBannerLabelHtml(doc)}</div>
      </div>

      <div style="display:grid;grid-template-columns:1.1fr 1fr;border-bottom:1px solid #334155;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="padding:5px 8px;border-right:1px solid #334155;">
          ${f.showCustomerDetails ? `<div style="font-weight:800;text-align:center;border-bottom:1px solid #e2e8f0;margin-bottom:3px;">${escapeHtml(partyRoleBlocks(doc).primaryTitle)}</div>
          <div><b>Name :</b> ${escapeHtml(partyRoleBlocks(doc).primaryName)}</div>
          ${partyRoleBlocks(doc).primaryAddress ? `<div><b>Address :</b> ${escapeHtml(partyRoleBlocks(doc).primaryAddress)}</div>` : ''}
          <div><b>PHONE :</b> ${escapeHtml(partyRoleBlocks(doc).primaryPhone || '-')}</div>
          <div><b>GSTIN :</b> ${escapeHtml(partyRoleBlocks(doc).primaryGstin || '-')}</div>
          ${doc.placeOfSupply ? `<div><b>Place of Supply :</b> ${escapeHtml(doc.placeOfSupply)}</div>` : ''}
          ${doc.semantics.isInwardPartyOrder ? `<div style="margin-top:4px;border-top:1px dashed #cbd5e1;padding-top:2px;"><b>${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}:</b> ${escapeHtml(partyRoleBlocks(doc).secondaryName)} ${escapeHtml(partyRoleBlocks(doc).secondaryAddress)}</div>` : ''}` : '&nbsp;'}
        </div>
        <div style="padding:5px 8px;display:grid;grid-template-columns:1fr 1fr;gap:2px 8px;align-content:start;">
          <div><b>${escapeHtml(doc.semantics.billNumberLabel)} :</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div><b>${escapeHtml(doc.semantics.billDateLabel)} :</b> ${escapeHtml(doc.date)}</div>
          ${originalInvoiceRefHtml(doc)}
          ${doc.supplierRef ? `<div><b>Ref / Staff :</b> ${escapeHtml(doc.supplierRef)}</div>` : ''}
          ${doc.destination ? `<div><b>Branch :</b> ${escapeHtml(doc.destination)}</div>` : ''}
          ${f.showPaymentMode && doc.paymentMode ? `<div><b>Mode :</b> ${escapeHtml(doc.paymentMode)}</div>` : ''}
          ${f.showReverseCharge ? `<div><b>RCM :</b> ${doc.reverseCharge ? 'YES' : 'NO'}</div>` : ''}
        </div>
      </div>

      <div class="items-zone">
      <table style="font-size:${REGULAR_TYPOGRAPHY.body};border-bottom:1.5px solid #334155;">
        <thead>
          <tr>
            ${f.showItemSNo ? `<th rowspan="2" style="${th}width:28px;">Sr.<br/>No.</th>` : ''}
            <th rowspan="2" style="${th}text-align:left;">Name of Product / Service</th>
            ${f.showHsn ? `<th rowspan="2" style="${th}width:60px;">HSN / SAC</th>` : ''}
            <th rowspan="2" style="${th}width:56px;">Qty</th>
            <th rowspan="2" style="${th}width:62px;text-align:right;">Rate</th>
            <th rowspan="2" style="${th}width:68px;text-align:right;">Taxable Value</th>
            ${showTax ? `<th colspan="2" style="${th}text-align:center;">${taxColTitle}</th>` : ''}
            <th rowspan="2" style="${th}width:70px;text-align:right;">Total</th>
          </tr>
          ${showTax ? `<tr><th style="${th}width:42px;text-align:right;">%</th><th style="${th}width:56px;text-align:right;">Amount</th></tr>` : ''}
        </thead>
        <tbody>${rows}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 3 + (showTax ? 2 : 0) + 1, td, doc.items.length, 14)}</tbody>
        <tfoot>
          <tr style="border-top:1.5px solid #334155;font-weight:800;background:#faf5ff;">
            <td colspan="${leadSpan}" style="border:1px solid #334155;padding:4px 5px;text-align:right;">Total</td>
            <td class="ctr" style="border:1px solid #334155;padding:4px 5px;">${f.showTotalQty ? doc.totalQty : ''}</td>
            <td style="border:1px solid #334155;"></td>
            <td class="num" style="border:1px solid #334155;padding:4px 5px;">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</td>
            ${showTax ? `<td style="border:1px solid #334155;"></td><td class="num" style="border:1px solid #334155;padding:4px 5px;">${num(doc, doc.hsnMatrix.totalTax)}</td>` : ''}
            <td class="num" style="border:1px solid #334155;padding:4px 5px;">${num(doc, doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      </div>

      <div class="sheet-footer no-break" style="display:grid;grid-template-columns:1.25fr 1fr;font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="border-right:1.5px solid #334155;">
          <div style="padding:5px 8px;border-bottom:1px solid #cbd5e1;text-align:center;">
            <b>Total in words</b>
            <div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;margin-top:2px;">${f.showAmountInWords ? escapeHtml(doc.amountInWords.toUpperCase()) : '&nbsp;'}</div>
            ${taxInWordsHtml(doc)}
          </div>
          ${f.showBankDetails || (!doc.isPurchaseDoc && f.showUpiQr && doc.balanceAmount > 0.01 && doc.upiQrDataUrl) ? `
          <div style="padding:5px 8px;border-bottom:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div style="flex:1;">${f.showBankDetails ? `<b>Bank Details</b>${bankLinesHtml(doc)}` : ''}</div>
            <div>${qrBlockHtml(doc, 72, false, 'Pay using UPI')}</div>
          </div>` : ''}
          <div style="padding:5px 8px;">
            ${termsBlockHtml(doc, accent)}
            ${youSavedBarHtml(doc, accent)}
            ${customerSigHtml(doc)}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;justify-content:space-between;padding:3px 6px;border-bottom:1px solid #cbd5e1;"><span>Taxable Amount</span><span class="num">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
            ${extraChargesSummaryHtml(doc, `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
            ${taxSummaryLinesHtml(doc, `display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
            ${showTax ? `<div style="display:flex;justify-content:space-between;padding:3px 6px;border-bottom:1px solid #cbd5e1;font-weight:700;"><span>Total Tax</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
            ${roundOffRowHtml(doc)}
            <div style="display:flex;justify-content:space-between;padding:5px 6px;border-bottom:1px solid #334155;font-size:${REGULAR_TYPOGRAPHY.grandTotal};font-weight:700;color:${escapeHtml(accent)};"><span>Total Amount After Tax</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
            ${previousBalanceRowsHtml(doc, `padding:2px 6px;border-bottom:1px solid #cbd5e1;font-size:${REGULAR_TYPOGRAPHY.meta};`)}
          </div>
          <div style="padding:6px 8px;">${sigHtml(doc, { center: true })}</div>
        </div>
      </div>
    </div>
    ${renderHsnMatrixHtml(doc, accent, '#f5f3ff', { borderColor: '#334155' })}
    ${footerNoteAndGreetingHtml(doc, accent)}
  `);
}

/**
 * 3. Surabhi Hardwares Reference — Tally e-Invoice Standard (IRN + e-Inv QR + 2×7 Tally Grid + 8-Col Inline Tax Rows)
 */
export function renderTallyEinvoice(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const th = `border:1px solid #000;padding:3.5px 4px;background:#f8fafc;color:${escapeHtml(accent)};font-weight:700;`;
  const td = 'border-left:1px solid #000;border-right:1px solid #000;padding:3px 5px;vertical-align:top;';

  const itemRows = doc.items
    .map((it) => {
      return `<tr>
        ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
        <td style="${td}"><b>${escapeHtml(it.name)}</b>${it.description ? `<div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-style:italic;">${escapeHtml(it.description)}</div>` : ''}${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
        ${f.showHsn ? `<td class="ctr" style="${td}">${escapeHtml(it.hsn)}</td>` : ''}
        <td class="num" style="${td}"><b>${qtyStr(doc, it)}</b></td>
        <td class="num" style="${td}">${num(doc, displayUnitPrice(doc, it))}</td>
        <td class="ctr" style="${td}">${f.showUnit ? escapeHtml(it.unit) : ''}</td>
        ${f.showDiscount ? `<td class="num" style="${td}">${it.discountPct > 0 ? `${it.discountPct}%` : it.discountAmt > 0 ? num(doc, it.discountAmt) : ''}</td>` : ''}
        <td class="num" style="${td}font-weight:700;">${num(doc, it.taxable)}</td>
      </tr>`;
    })
    .join('');

  // Inline Tally italic tax rows (CGST / SGST or UTGST or IGST) directly inside the item table
  const blankCols = (f.showItemSNo ? 1 : 0);
  const tailBlank = (f.showHsn ? 1 : 0) + 3 + (f.showDiscount ? 1 : 0);
  const inlineTaxRows: string[] = [];
  if (showTax) {
    if (doc.isInterState && doc.hsnMatrix.totalIgst > 0) {
      inlineTaxRows.push(`<tr>${blankCols ? `<td style="${td}"></td>` : ''}<td style="${td}text-align:right;font-style:italic;font-weight:700;">IGST</td>${Array.from({ length: tailBlank }).map(() => `<td style="${td}"></td>`).join('')}<td class="num" style="${td}font-weight:700;">${num(doc, doc.hsnMatrix.totalIgst)}</td></tr>`);
    } else {
      if (doc.hsnMatrix.totalCgst > 0) {
        inlineTaxRows.push(`<tr>${blankCols ? `<td style="${td}"></td>` : ''}<td style="${td}text-align:right;font-style:italic;font-weight:700;">CGST</td>${Array.from({ length: tailBlank }).map(() => `<td style="${td}"></td>`).join('')}<td class="num" style="${td}font-weight:700;">${num(doc, doc.hsnMatrix.totalCgst)}</td></tr>`);
      }
      const stAmt = doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst;
      if (stAmt > 0) {
        inlineTaxRows.push(`<tr>${blankCols ? `<td style="${td}"></td>` : ''}<td style="${td}text-align:right;font-style:italic;font-weight:700;">${doc.isUtgst ? 'UTGST' : 'SGST'}</td>${Array.from({ length: tailBlank }).map(() => `<td style="${td}"></td>`).join('')}<td class="num" style="${td}font-weight:700;">${num(doc, stAmt)}</td></tr>`);
      }
    }
    if (f.showCess && doc.cessTotal > 0.001) {
      inlineTaxRows.push(`<tr>${blankCols ? `<td style="${td}"></td>` : ''}<td style="${td}text-align:right;font-style:italic;font-weight:700;">Cess</td>${Array.from({ length: tailBlank }).map(() => `<td style="${td}"></td>`).join('')}<td class="num" style="${td}font-weight:700;">${num(doc, doc.cessTotal)}</td></tr>`);
    }
  }
  if (doc.roundOff) {
    inlineTaxRows.push(`<tr>${blankCols ? `<td style="${td}"></td>` : ''}<td style="${td}text-align:right;font-style:italic;">Round Off</td>${Array.from({ length: tailBlank }).map(() => `<td style="${td}"></td>`).join('')}<td class="num" style="${td}">${num(doc, doc.roundOff)}</td></tr>`);
  }

  const qrSlot = doc.eInvoiceQrDataUrl
    ? `<img src="${escapeHtml(doc.eInvoiceQrDataUrl)}" alt="e-Invoice QR" style="width:74px;height:74px;image-rendering:pixelated;border:1px solid #000;" />`
    : `<div style="width:74px;height:74px;border:1px dashed #64748b;display:flex;align-items:center;justify-content:center;font-size:${REGULAR_TYPOGRAPHY.meta};text-align:center;color:#475569;">e-Invoice<br/>QR Slot</div>`;

  const metaCell = (lbl: string, val: string) =>
    `<div style="border-bottom:1px solid #000;border-right:1px solid #000;padding:2px 5px;min-height:24px;"><div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">${lbl}</div><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;">${escapeHtml(val) || '&nbsp;'}</div></div>`;

  return wrapRegularDoc('regular_tally_einvoice', doc, `
    <div style="font-family:${REGULAR_TYPOGRAPHY.fontFamily};color:#000;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">
        <div style="flex:1;padding-right:10px;">
          <div style="text-align:center;font-size:${REGULAR_TYPOGRAPHY.docTitle};font-weight:700;margin-bottom:4px;">${escapeHtml(doc.docTitle)}${doc.semantics.showCopyCheckboxes && (doc.flags.showCopyCheckboxes || doc.forceShowCopyLabel) ? ` <span style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:600;color:#475569;">(${copyBannerLabelHtml(doc)})</span>` : ''}</div>
          ${f.showIrnBlock ? `<div data-testid="irn-block" style="font-size:${REGULAR_TYPOGRAPHY.meta};line-height:1.35;">
            <div><b>IRN :</b> ${escapeHtml(doc.irn || '—')}</div>
            <div><b>Ack No. :</b> ${escapeHtml(doc.ackNo || '—')} &nbsp; <b>Ack Date :</b> ${escapeHtml(doc.ackDate || '—')}</div>
          </div>` : ''}
        </div>
        ${f.showIrnBlock ? `<div style="text-align:center;"><div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;margin-bottom:2px;">e-Invoice</div>${qrSlot}</div>` : ''}
      </div>

      ${complianceNoticesHtml(doc)}

      <div style="border:1.5px solid #000;display:flex;flex-direction:column;flex:1 0 auto;">
        <div style="display:grid;grid-template-columns:1fr 1.08fr;border-bottom:1px solid #000;">
          <div style="border-right:1px solid #000;font-size:${REGULAR_TYPOGRAPHY.meta};">
            <div style="padding:4px 6px;border-bottom:1px solid #000;">
              ${companyIdentityHtml(doc, accent)}
              ${doc.companyState ? `<div>State Name : ${escapeHtml(doc.companyState)}${doc.companyStateCode ? `, Code : ${escapeHtml(doc.companyStateCode)}` : ''}</div>` : ''}
            </div>
            ${f.showCustomerDetails && f.showShipTo ? `<div style="padding:4px 6px;border-bottom:1px solid #000;">
              <div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">${escapeHtml(partyRoleBlocks(doc).secondaryTitle)}</div>
              <div style="font-weight:800;">${escapeHtml(partyRoleBlocks(doc).secondaryName)}</div>
              <div>${escapeHtml(partyRoleBlocks(doc).secondaryAddress)}</div>
              ${partyRoleBlocks(doc).secondaryGstin ? `<div>GSTIN/UIN : ${escapeHtml(partyRoleBlocks(doc).secondaryGstin)}</div>` : ''}
              ${partyRoleBlocks(doc).secondaryState ? `<div>State Name : ${escapeHtml(partyRoleBlocks(doc).secondaryState)}${partyRoleBlocks(doc).secondaryStateCode ? `, Code : ${escapeHtml(partyRoleBlocks(doc).secondaryStateCode)}` : ''}</div>` : ''}
            </div>` : ''}
            ${f.showCustomerDetails ? `<div style="padding:4px 6px;">
              <div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">${escapeHtml(partyRoleBlocks(doc).primaryTitle)}</div>
              <div style="font-weight:800;">${escapeHtml(partyRoleBlocks(doc).primaryName)}</div>
              <div>${escapeHtml(partyRoleBlocks(doc).primaryAddress)}</div>
              ${partyRoleBlocks(doc).primaryPhone ? `<div>Ph : ${escapeHtml(partyRoleBlocks(doc).primaryPhone)}</div>` : ''}
              ${partyRoleBlocks(doc).primaryGstin ? `<div>GSTIN/UIN : ${escapeHtml(partyRoleBlocks(doc).primaryGstin)}</div>` : ''}
              ${partyRoleBlocks(doc).primaryState ? `<div>State Name : ${escapeHtml(partyRoleBlocks(doc).primaryState)}${partyRoleBlocks(doc).primaryStateCode ? `, Code : ${escapeHtml(partyRoleBlocks(doc).primaryStateCode)}` : ''}</div>` : ''}
            </div>` : ''}
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;align-content:start;">
            ${metaCell(doc.semantics.billNumberLabel, doc.invoiceNo)}
            ${metaCell(doc.semantics.billDateLabel, doc.date)}
            ${metaCell('Delivery Note', doc.challanNo)}
            ${metaCell('Mode/Terms of Payment', f.showPaymentMode ? doc.paymentMode : '')}
            ${metaCell('Reference No. & Date.', doc.originalInvoiceNo || doc.supplierRef)}
            ${metaCell('Other References', doc.ewayBillNo ? `EWB: ${doc.ewayBillNo}` : '')}
            ${metaCell("Buyer's Order No.", doc.orderNo)}
            ${metaCell('Dated', doc.orderDate)}
            ${metaCell('Dispatch Doc No.', f.showTransportDetails ? doc.dispatchDocNo : '')}
            ${metaCell('Delivery Note Date', doc.challanDate)}
            ${metaCell('Dispatched through', f.showTransportDetails ? doc.transportName : '')}
            ${metaCell('Destination', f.showTransportDetails ? doc.destination : '')}
            <div style="grid-column:1 / -1;padding:2px 5px;min-height:28px;">
              <div style="font-size:${REGULAR_TYPOGRAPHY.meta};color:#475569;">Terms of Delivery</div>
              <div style="font-size:${REGULAR_TYPOGRAPHY.meta};">${escapeHtml(doc.deliveryTerms)}</div>
            </div>
          </div>
        </div>

        <div class="items-zone">
        <table style="font-size:${REGULAR_TYPOGRAPHY.meta};border-bottom:1px solid #000;">
          <thead>
            <tr>
              ${f.showItemSNo ? `<th style="${th}width:26px;">Sl<br/>No.</th>` : ''}
              <th style="${th}text-align:left;">Description of Goods</th>
              ${f.showHsn ? `<th style="${th}width:60px;">HSN/SAC</th>` : ''}
              <th style="${th}width:62px;text-align:right;">Quantity</th>
              <th style="${th}width:62px;text-align:right;">Rate</th>
              <th style="${th}width:34px;">per</th>
              ${f.showDiscount ? `<th style="${th}width:44px;text-align:right;">Disc. %</th>` : ''}
              <th style="${th}width:76px;text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>${itemRows}${inlineTaxRows.join('')}${renderFillerRow((f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 3 + (f.showDiscount ? 1 : 0) + 1, td, doc.items.length, 14)}</tbody>
          <tfoot>
            <tr style="border-top:1px solid #000;font-weight:800;">
              <td colspan="${(f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0)}" style="border:1px solid #000;padding:3px 5px;text-align:right;">Total</td>
              <td class="num" style="border:1px solid #000;padding:3px 5px;">${f.showTotalQty ? doc.totalQty : ''}</td>
              <td style="border:1px solid #000;"></td>
              <td style="border:1px solid #000;"></td>
              ${f.showDiscount ? `<td style="border:1px solid #000;"></td>` : ''}
              <td class="num" style="border:1px solid #000;padding:3px 5px;font-size:${REGULAR_TYPOGRAPHY.body};">${money(doc, doc.grandTotal)}</td>
            </tr>
          </tfoot>
        </table>
        </div>

        <div class="sheet-footer">
        <div style="padding:4px 6px;border-bottom:1px solid #000;display:flex;justify-content:space-between;font-size:${REGULAR_TYPOGRAPHY.meta};">
          <div>${f.showAmountInWords ? `<span style="color:#475569;">Amount Chargeable (in words)</span><br/><b>Indian Rupee ${escapeHtml(doc.amountInWords.replace(/^Rupees\s*/i, ''))}</b>` : ''}</div>
          <div style="text-align:right;">${showTax ? `<b>Total Tax: ${money(doc, doc.hsnMatrix.totalTax)}</b><br/>` : ''}<span style="font-style:italic;font-weight:700;">E. &amp; O.E</span></div>
        </div>

        ${renderHsnMatrixHtml(doc, accent, '#f3f4f6', { borderColor: '#000000', tallyLabels: true })}

        <div style="padding:4px 6px;font-size:${REGULAR_TYPOGRAPHY.meta};">
          ${taxInWordsHtml(doc, 'Tax Amount (in words)')}
          ${f.showBankDetails ? `<div style="margin-top:3px;">${bankLinesHtml(doc)}</div>` : ''}
          ${youSavedBarHtml(doc, accent)}
        </div>

        <div class="no-break" style="display:grid;grid-template-columns:1.15fr 1fr;border-top:1px solid #000;font-size:${REGULAR_TYPOGRAPHY.meta};">
          <div style="padding:5px 6px;">
            ${f.showDeclaration ? `<div style="text-decoration:underline;font-weight:700;">Declaration</div><div>${escapeHtml(doc.declarationText)}</div>` : ''}
            ${termsBlockHtml(doc, accent)}
            ${customerSigHtml(doc)}
          </div>
          <div style="border-left:1px solid #000;padding:5px 8px;display:flex;justify-content:space-between;align-items:flex-end;gap:8px;">
            <div>${qrBlockHtml(doc, 60)}</div>
            <div style="flex:1;">${sigHtml(doc)}</div>
          </div>
        </div>
        </div>
      </div>
      <div style="text-align:center;font-size:${REGULAR_TYPOGRAPHY.meta};margin-top:4px;">This is a Computer Generated Invoice</div>
      ${footerNoteAndGreetingHtml(doc, accent)}
    </div>
  `);
}

/**
 * 4. XYZ Co. Reference — Rule-7 Statutory 15-Column Invoice (4 Copy Checkboxes + CGST/SGST/UTGST/IGST + Freight/Insurance/Packing)
 */
export function renderRule7Statutory(doc: NormalizedPrintDocument, accent: string): string {
  const f = doc.flags;
  const showTax = !doc.isComposition && f.showTaxBreakup;
  const secondTaxName = doc.isUtgst ? 'UTGST' : 'SGST';
  const isLandscape = doc.orientation === 'landscape';
  const softTint = `color-mix(in srgb, ${escapeHtml(accent)} 12%, #ffffff)`;
  const midTint = `color-mix(in srgb, ${escapeHtml(accent)} 7%, #ffffff)`;
  const borderCol = `color-mix(in srgb, ${escapeHtml(accent)} 55%, #0f172a)`;
  const fontBase = isLandscape ? REGULAR_TYPOGRAPHY.body : REGULAR_TYPOGRAPHY.meta;
  const cellPad = isLandscape ? '3.5px 4px' : '2.5px 2.5px';
  const th = `border:1px solid ${borderCol};padding:${cellPad};background:${softTint};color:${escapeHtml(accent)};font-size:${REGULAR_TYPOGRAPHY.tableHeaderDense};font-weight:700;line-height:1.18;overflow-wrap:anywhere;`;
  const td = `border:1px solid #475569;padding:${cellPad};font-size:${fontBase};vertical-align:top;line-height:1.25;font-variant-numeric:tabular-nums;`;

  // Dynamic <colgroup> summing strictly to 100.0% for table-layout: fixed zero-overflow layout
  const colDefs: Array<{ key: string; w: number }> = [];
  if (f.showItemSNo) colDefs.push({ key: 'sno', w: 3.2 });
  colDefs.push({ key: 'desc', w: 18.8 });
  if (f.showHsn) colDefs.push({ key: 'hsn', w: 5.5 });
  colDefs.push({ key: 'uom', w: 4.0 });
  colDefs.push({ key: 'qty', w: 4.2 });
  colDefs.push({ key: 'rate', w: 6.8 });
  colDefs.push({ key: 'amt', w: 7.2 });
  if (f.showDiscount) colDefs.push({ key: 'disc', w: 5.0 });
  colDefs.push({ key: 'taxable', w: 8.0 });
  if (showTax) {
    colDefs.push({ key: 'cgstR', w: 3.8 });
    colDefs.push({ key: 'cgstA', w: 5.7 });
    colDefs.push({ key: 'sgstR', w: 3.8 });
    colDefs.push({ key: 'sgstA', w: 5.7 });
    colDefs.push({ key: 'igstR', w: 3.8 });
    colDefs.push({ key: 'igstA', w: 5.7 });
  }
  colDefs.push({ key: 'total', w: 8.8 });
  const totalPct = colDefs.reduce((s, c) => s + c.w, 0) || 100;
  const colgroupHtml = `<colgroup>${colDefs.map((c) => `<col style="width:${((c.w / totalPct) * 100).toFixed(3)}%;" />`).join('')}</colgroup>`;

  const rows = doc.items
    .map((it) => {
      const sp = itemTaxSplit(doc, it);
      const unitP = displayUnitPrice(doc, it);
      const gross = Math.round(it.qty * unitP * 100) / 100;
      return `<tr>
        ${f.showItemSNo ? `<td class="ctr" style="${td}">${it.index}</td>` : ''}
        <td style="${td}overflow-wrap:anywhere;word-break:break-word;"><b>${escapeHtml(it.name)}</b>${itemMrpSubHtml(doc, it) ? `<div>${itemMrpSubHtml(doc, it)}</div>` : ''}</td>
        ${f.showHsn ? `<td class="ctr" style="${td}white-space:nowrap;">${escapeHtml(it.hsn)}</td>` : ''}
        <td class="ctr" style="${td}">${f.showUnit ? escapeHtml(it.unit) : ''}</td>
        <td class="num" style="${td}">${it.qty}${(it.freeQty || 0) > 0 ? `<div style="font-size:0.85em;color:#475569;font-weight:600;white-space:nowrap;">+${it.freeQty} Free</div>` : ''}</td>
        <td class="num" style="${td}">${num(doc, unitP)}</td>
        <td class="num" style="${td}">${num(doc, gross)}</td>
        ${f.showDiscount ? `<td class="num" style="${td}">${it.discountAmt > 0 ? num(doc, it.discountAmt) : ''}</td>` : ''}
        <td class="num" style="${td}">${num(doc, it.taxable)}</td>
        ${
          showTax
            ? `<td class="num" style="${td}">${sp.cgst > 0 ? `${sp.halfRate}` : ''}</td><td class="num" style="${td}">${sp.cgst > 0 ? num(doc, sp.cgst) : ''}</td>
               <td class="num" style="${td}">${(doc.isUtgst ? sp.utgst : sp.sgst) > 0 ? `${sp.halfRate}` : ''}</td><td class="num" style="${td}">${(doc.isUtgst ? sp.utgst : sp.sgst) > 0 ? num(doc, doc.isUtgst ? sp.utgst : sp.sgst) : ''}</td>
               <td class="num" style="${td}">${sp.igst > 0 ? `${it.taxRate}` : ''}</td><td class="num" style="${td}">${sp.igst > 0 ? num(doc, sp.igst) : ''}</td>`
            : ''
        }
        <td class="num" style="${td}font-weight:700;">${num(doc, it.total)}</td>
      </tr>`;
    })
    .join('');

  const chargeColsAfter = (f.showHsn ? 1 : 0) + 4 + (f.showDiscount ? 1 : 0) + 1 + (showTax ? 6 : 0);
  const chargeRow = (label: string, amt: number) =>
    amt > 0.001
      ? `<tr style="background:${midTint};">
          <td colspan="${(f.showItemSNo ? 1 : 0) + 1}" style="${td}font-weight:700;">${label}</td>
          ${Array.from({ length: chargeColsAfter }).map(() => `<td style="${td}"></td>`).join('')}
          <td class="num" style="${td}font-weight:700;">${num(doc, amt)}</td>
        </tr>`
      : '';

  const leadSpan = (f.showItemSNo ? 1 : 0) + 1 + (f.showHsn ? 1 : 0) + 1;
  const subRuleText = doc.semantics.statutorySubtitle;
  const roles = partyRoleBlocks(doc);

  const shipSameAsBill =
    !doc.semantics.isInwardPartyOrder &&
    (!doc.shipToName || doc.shipToName === doc.partyName) &&
    (!doc.shipToAddress || doc.shipToAddress === doc.partyAddress);

  return wrapRegularDoc('regular_rule7_statutory', doc, `
    <div style="border:1.5px solid ${borderCol};font-family:${REGULAR_TYPOGRAPHY.fontFamily};width:100%;max-width:100%;display:flex;flex-direction:column;flex:1 0 auto;">
      <div style="display:grid;grid-template-columns:${doc.companyLogoUrl ? (doc.flags.showCopyCheckboxes && doc.semantics.showCopyCheckboxes ? '86px minmax(0,1fr) auto' : '86px minmax(0,1fr)') : (doc.flags.showCopyCheckboxes && doc.semantics.showCopyCheckboxes ? 'minmax(0,1fr) auto' : 'minmax(0,1fr)')};border-bottom:1.5px solid ${borderCol};">
        ${doc.companyLogoUrl ? `<div style="border-right:1px solid ${borderCol};padding:5px;display:flex;align-items:center;justify-content:center;">${logoHtml(doc, 46)}</div>` : ''}
        <div style="text-align:center;min-width:0;overflow-wrap:anywhere;">
          ${companyIdentityHtml(doc, accent)}
        </div>
        ${doc.flags.showCopyCheckboxes && doc.semantics.showCopyCheckboxes ? `<div style="border-left:1px solid ${borderCol};">${copyCheckboxesHtml(doc, borderCol)}</div>` : ''}
      </div>

      <div style="background:${softTint};border-bottom:1px solid ${borderCol};text-align:center;padding:5px 8px;">
        <div style="font-size:${REGULAR_TYPOGRAPHY.docTitle};font-weight:700;color:${escapeHtml(accent)};">${escapeHtml(doc.docTitle)}</div>
        <div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:600;border-top:1px solid ${borderCol};margin-top:2px;padding-top:2px;">${escapeHtml(subRuleText)}${(doc.flags.showCopyCheckboxes || doc.forceShowCopyLabel) && doc.semantics.showCopyCheckboxes && doc.copyLabel ? ` &mdash; ${copyBannerLabelHtml(doc)}` : ''}</div>
      </div>
      ${complianceNoticesHtml(doc)}

      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid ${borderCol};font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="border-right:1px solid ${borderCol};">
          <div style="padding:2px 5px;border-bottom:1px solid #cbd5e1;"><b>${escapeHtml(doc.semantics.billNumberLabel)}:</b> ${escapeHtml(doc.invoiceNo)}</div>
          <div style="padding:2px 5px;border-bottom:1px solid #cbd5e1;"><b>${escapeHtml(doc.semantics.billDateLabel)}:</b> ${escapeHtml(doc.date)}</div>
          ${originalInvoiceRefHtml(doc)}
          <div style="padding:2px 5px;border-bottom:1px solid #cbd5e1;"><b>Reverse Charge (Y/N):</b> ${doc.reverseCharge ? 'Yes' : 'No'}</div>
          <div style="padding:2px 5px;display:flex;justify-content:space-between;gap:6px;"><span><b>State:</b> ${escapeHtml(doc.companyState || '-')}</span><span><b>Code:</b> ${escapeHtml(doc.companyStateCode || '-')}</span></div>
        </div>
        <div>
          <div style="padding:2px 5px;border-bottom:1px solid #cbd5e1;"><b>Transport Mode:</b> ${f.showTransportDetails ? escapeHtml(doc.transportName || '-') : '-'}</div>
          <div style="padding:2px 5px;border-bottom:1px solid #cbd5e1;"><b>Vehicle Number:</b> ${f.showTransportDetails ? escapeHtml(doc.vehicleNo || '-') : '-'}</div>
          <div style="padding:2px 5px;border-bottom:1px solid #cbd5e1;"><b>Date of Supply:</b> ${escapeHtml(doc.challanDate || doc.date)}</div>
          <div style="padding:2px 5px;"><b>Place of Supply:</b> ${escapeHtml(doc.placeOfSupply || '-')}</div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid ${borderCol};font-size:${REGULAR_TYPOGRAPHY.meta};">
        <div style="border-right:1px solid ${borderCol};">
          ${f.showCustomerDetails ? `<div style="background:${softTint};color:${escapeHtml(accent)};font-weight:800;text-align:center;border-bottom:1px solid ${borderCol};padding:3px;">${escapeHtml(roles.primaryTitle)}</div>
          <div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>Name:</b> ${escapeHtml(roles.primaryName)}</div>
          <div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>Address:</b> ${escapeHtml(roles.primaryAddress || '-')}</div>
          ${roles.primaryPhone ? `<div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>Phone:</b> ${escapeHtml(roles.primaryPhone)}</div>` : ''}
          <div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>GSTIN:</b> ${escapeHtml(roles.primaryGstin || 'URP')}</div>
          <div style="padding:2px 5px;display:flex;justify-content:space-between;gap:6px;"><span><b>State:</b> ${escapeHtml(roles.primaryState || '-')}</span><span><b>Code:</b> ${escapeHtml(roles.primaryStateCode || '-')}</span></div>` : '&nbsp;'}
        </div>
        ${f.showCustomerDetails && (doc.semantics.isInwardPartyOrder || f.showShipTo) ? `<div>
          <div style="background:${softTint};color:${escapeHtml(accent)};font-weight:800;text-align:center;border-bottom:1px solid ${borderCol};padding:3px;">${escapeHtml(roles.secondaryTitle)}</div>
          ${shipSameAsBill && !doc.partyAddress && !doc.partyGstin ? `
          <div style="padding:8px 6px;color:#475569;font-style:italic;font-size:${REGULAR_TYPOGRAPHY.meta};">Same as Billing Address (${escapeHtml(roles.primaryName)})</div>
          ` : `
          <div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>Name:</b> ${escapeHtml(roles.secondaryName)}</div>
          <div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>Address:</b> ${escapeHtml(roles.secondaryAddress || 'Same as Billing Address')}</div>
          ${roles.secondaryPhone ? `<div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>Phone:</b> ${escapeHtml(roles.secondaryPhone)}</div>` : ''}
          <div style="padding:2px 5px;border-bottom:1px solid #e2e8f0;"><b>GSTIN:</b> ${escapeHtml(roles.secondaryGstin || 'URP')}</div>
          <div style="padding:2px 5px;display:flex;justify-content:space-between;gap:6px;"><span><b>State:</b> ${escapeHtml(roles.secondaryState || '-')}</span><span><b>Code:</b> ${escapeHtml(roles.secondaryStateCode || '-')}</span></div>
          `}
        </div>` : `<div style="padding:8px 6px;color:#64748b;font-size:${REGULAR_TYPOGRAPHY.meta};font-style:italic;">Same as Receiver</div>`}
      </div>

      <div class="items-zone">
      <table style="border-collapse:collapse;width:100%;table-layout:fixed;">
        ${colgroupHtml}
        <thead>
          <tr>
            ${f.showItemSNo ? `<th rowspan="2" style="${th}">S.<br/>No.</th>` : ''}
            <th rowspan="2" style="${th}text-align:left;">Product Description</th>
            ${f.showHsn ? `<th rowspan="2" style="${th}">HSN<br/>code</th>` : ''}
            <th rowspan="2" style="${th}">UOM</th>
            <th rowspan="2" style="${th}">Qty</th>
            <th rowspan="2" style="${th}">Rate</th>
            <th rowspan="2" style="${th}">Amount</th>
            ${f.showDiscount ? `<th rowspan="2" style="${th}">Disc.</th>` : ''}
            <th rowspan="2" style="${th}">Taxable<br/>Value</th>
            ${
              showTax
                ? `<th colspan="2" style="${th}">CGST</th><th colspan="2" style="${th}">${secondTaxName}</th><th colspan="2" style="${th}">IGST</th>`
                : ''
            }
            <th rowspan="2" style="${th}">Total</th>
          </tr>
          ${
            showTax
              ? `<tr><th style="${th}">%</th><th style="${th}">Amt</th><th style="${th}">%</th><th style="${th}">Amt</th><th style="${th}">%</th><th style="${th}">Amt</th></tr>`
              : ''
          }
        </thead>
        <tbody>
          ${rows}
          ${f.showExtraCharges ? `${chargeRow('Freight', doc.extraChargesBreakdown.freight)}${chargeRow('Insurance', doc.extraChargesBreakdown.insurance)}${chargeRow('Packing and Forwarding Charges', doc.extraChargesBreakdown.packing)}${chargeRow('Other Charges', doc.extraChargesBreakdown.other)}` : ''}
          ${renderFillerRow(colDefs.length, td, doc.items.length, 14)}
        </tbody>
        <tfoot>
          <tr style="background:${softTint};font-weight:900;font-size:${fontBase};">
            <td colspan="${leadSpan}" style="border:1px solid ${borderCol};padding:${cellPad};padding-right:6px;text-align:right;">Total</td>
            <td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${f.showTotalQty ? doc.totalQty : ''}</td>
            <td style="border:1px solid ${borderCol};"></td>
            <td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.items.reduce((s, i) => s + i.qty * displayUnitPrice(doc, i), 0))}</td>
            ${f.showDiscount ? `<td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.discountTotal)}</td>` : ''}
            <td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</td>
            ${
              showTax
                ? `<td style="border:1px solid ${borderCol};"></td><td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.hsnMatrix.totalCgst)}</td>
                   <td style="border:1px solid ${borderCol};"></td><td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst)}</td>
                   <td style="border:1px solid ${borderCol};"></td><td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.hsnMatrix.totalIgst)}</td>`
                : ''
            }
            <td class="num" style="border:1px solid ${borderCol};padding:${cellPad};">${num(doc, doc.grandTotal)}</td>
          </tr>
        </tfoot>
      </table>
      </div>

      <div class="sheet-footer no-break" style="display:flex;flex-direction:column;">
        ${renderHsnMatrixHtml(doc, accent, softTint, { borderColor: borderCol })}
        <div style="display:grid;grid-template-columns:1.25fr 1fr;font-size:${REGULAR_TYPOGRAPHY.meta};border-top:1px solid ${borderCol};margin-top:4px;">
        <div style="border-right:1px solid ${borderCol};">
          <div style="background:${softTint};color:${escapeHtml(accent)};font-weight:700;text-align:center;border-bottom:1px solid ${borderCol};padding:2px;">Total Invoice amount in words</div>
          <div style="padding:5px 6px;min-height:42px;border-bottom:1px solid ${borderCol};overflow-wrap:anywhere;">
            ${amountInWordsHtml(doc, 'In Words')}
            ${taxInWordsHtml(doc)}
            ${youSavedBarHtml(doc, accent)}
          </div>
          <div style="padding:5px 6px 8px;">
            ${f.showBankDetails ? `<div style="background:${softTint};color:${escapeHtml(accent)};font-weight:700;padding:2px 4px;margin-bottom:2px;">Bank Details</div>${bankLinesHtml(doc)}` : ''}
            ${termsBlockHtml(doc, accent)}
            ${f.showDeclaration ? `<div style="margin-top:4px;font-size:${REGULAR_TYPOGRAPHY.footer};color:#475569;">${escapeHtml(doc.declarationText)}</div>` : ''}
            ${customerSigHtml(doc)}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;">
          <div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;"><span>Total Amount before Tax</span><span class="num">${num(doc, doc.hsnMatrix.totalTaxable || doc.subTotal)}</span></div>
          ${showTax ? `<div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;"><span>Add: CGST</span><span class="num">${num(doc, doc.hsnMatrix.totalCgst)}</span></div>
          <div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;"><span>Add: ${secondTaxName}</span><span class="num">${num(doc, doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst)}</span></div>
          <div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;"><span>Add: IGST</span><span class="num">${num(doc, doc.hsnMatrix.totalIgst)}</span></div>
          ${f.showCess && doc.cessTotal > 0.001 ? `<div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;"><span>Add: Cess</span><span class="num">${num(doc, doc.cessTotal)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid #cbd5e1;font-weight:700;"><span>Total Tax Amount</span><span class="num">${num(doc, doc.hsnMatrix.totalTax)}</span></div>` : ''}
          ${roundOffRowHtml(doc)}
          <div style="display:flex;justify-content:space-between;padding:3px 6px;border-bottom:1px solid ${borderCol};font-size:${REGULAR_TYPOGRAPHY.grandTotal};font-weight:700;background:${softTint};color:${escapeHtml(accent)};"><span>Total Amount after Tax:</span><span class="num">${money(doc, doc.grandTotal)}</span></div>
          ${!doc.isComposition && doc.semantics.showReverseChargeRow ? `<div style="display:flex;justify-content:space-between;padding:2px 6px;border-bottom:1px solid ${borderCol};font-weight:700;background:${midTint};"><span>GST on Reverse Charge</span><span class="num">${doc.reverseCharge ? money(doc, doc.hsnMatrix.totalTax) : 'No / ₹0.00'}</span></div>` : ''}
          <div style="padding:8px 8px 10px;min-height:62px;flex:1;display:flex;justify-content:space-between;align-items:flex-end;gap:6px;">
            <div>${qrBlockHtml(doc, 56)}</div>
            <div style="flex:1;">${sigHtml(doc, { center: true })}</div>
          </div>
        </div>
        </div>
        ${doc.companyAddress || doc.companyCin ? `<div style="border-top:1px solid ${borderCol};text-align:center;font-size:${REGULAR_TYPOGRAPHY.footer};padding:3px 6px;">${doc.companyAddress ? `Head Office : ${escapeHtml(doc.companyAddress)}` : ''}${doc.companyCin ? ` | CIN NO : ${escapeHtml(doc.companyCin)}` : ''}</div>` : ''}
        <div style="padding:4px 8px 8px;border-top:1px solid #cbd5e1;">${footerNoteAndGreetingHtml(doc, accent)}</div>
      </div>
    </div>
  `, 'A4', 'padding:0;');
}
