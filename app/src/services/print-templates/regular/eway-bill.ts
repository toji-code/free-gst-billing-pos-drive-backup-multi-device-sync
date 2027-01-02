import {
  NormalizedPrintDocument,
  REGULAR_TYPOGRAPHY,
  basePrintCss,
  escapeHtml,
  fmtMoney,
  safeImageUrl,
} from '../helpers';
import { companyIdentityHtml, dec, logoHtml, money } from './shared';

/**
 * Dedicated Government E-Way Bill Slip (Form GST EWB-01 — Part A + Part B).
 * Strictly uses REGULAR_TYPOGRAPHY (zero hardcoded font-size:Npx), zero PAN,
 * zero Thank You / You Saved / UPI QR / Terms / Original-Duplicate-Triplicate checkboxes.
 */
export function renderEWayBillTemplate(doc: NormalizedPrintDocument): string {
  const accent = '#1e3a5f';
  const ewbNo = String(doc.ewayBillNo || '').trim().replace(/\s+/g, '');
  const isOfficial = /^\d{12}$/.test(ewbNo);
  const formattedEwb = isOfficial
    ? `${ewbNo.slice(0, 4)} ${ewbNo.slice(4, 8)} ${ewbNo.slice(8, 12)}`
    : '';
  const qrUrl = isOfficial ? safeImageUrl(doc.ewayQrDataUrl) : '';

  const fromStateLabel = [doc.companyStateCode, doc.companyState].filter(Boolean).join('-') || '-';
  const toStateLabel = [doc.placeOfSupplyCode || doc.partyStateCode, doc.placeOfSupply || doc.partyState].filter(Boolean).join('-') || '-';
  const toGstinLabel = doc.partyGstin || 'URP';

  const modeRaw = String(doc.transportMode || 'Road').trim();
  const modeLabel =
    modeRaw === '1' ? 'Road'
    : modeRaw === '2' ? 'Rail'
    : modeRaw === '3' ? 'Air'
    : modeRaw === '4' ? 'Ship'
    : modeRaw || 'Road';

  // CGST Rule 138(10): 1 day per 200 km (or part thereof)
  let validUntilText = '-';
  if (isOfficial) {
    const dist = Math.max(1, Number(doc.transportDistanceKm || 0) || 1);
    const days = Math.max(1, Math.ceil(dist / 200));
    const baseStr = String(doc.ewayBillDate || doc.date || '').slice(0, 10);
    const m = baseStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) {
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      dt.setDate(dt.getDate() + days);
      validUntilText = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()} (${days}d)`;
    }
  }

  const rowsHtml = doc.items
    .map(
      (it, idx) => `<tr>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;text-align:center;">${idx + 1}</td>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;">${escapeHtml(it.hsn || '-')}</td>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;">${escapeHtml(it.name)}</td>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;white-space:nowrap;">${it.qty} ${escapeHtml(it.unit || 'PCS')}</td>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;white-space:nowrap;">${money(doc, it.taxable)}</td>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;white-space:nowrap;">${it.taxRate}%</td>
        <td style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;white-space:nowrap;">${money(doc, it.taxAmt)}</td>
      </tr>`
    )
    .join('');

  const sectionHeaderStyle = `background:#f1f5f9;border-top:1.5px solid ${accent};border-bottom:1px solid #cbd5e1;padding:4px 8px;font-size:${REGULAR_TYPOGRAPHY.tableHeader};font-weight:700;color:${accent};text-transform:uppercase;letter-spacing:0.03em;`;
  const cellPad = `padding:5px 8px;font-size:${REGULAR_TYPOGRAPHY.meta};vertical-align:top;`;
  const labelStyle = `color:#475569;font-size:${REGULAR_TYPOGRAPHY.footer};font-weight:700;text-transform:uppercase;display:block;margin-bottom:2px;`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>${basePrintCss(doc.paperSize || 'A4', 'portrait')}</style></head>
  <body data-template="eway_bill">
    <div class="invoice-sheet invoice-copy-sheet" data-testid="eway-bill-sheet" style="position:relative;">
      <div style="border:1.5px solid ${accent};font-family:'Inter','Segoe UI',Arial,sans-serif;color:#0f172a;position:relative;overflow:hidden;">
        ${
          !isOfficial
            ? `<div data-testid="ewb-draft-banner" style="background:#fef3c7;border-bottom:1.5px solid #d97706;color:#92400e;text-align:center;padding:5px 10px;font-size:${REGULAR_TYPOGRAPHY.tableHeader};font-weight:800;letter-spacing:0.03em;">DRAFT — GENERATE OFFICIAL 12-DIGIT EWB NO. ON ewaybillgst.gov.in</div>`
            : ''
        }

        <div style="display:flex;align-items:center;gap:12px;border-bottom:1.5px solid ${accent};padding:4px 10px;">
          ${logoHtml(doc, 46)}
          <div style="flex:1;min-width:0;">${companyIdentityHtml(doc, accent)}</div>
          <div style="text-align:right;flex-shrink:0;">
            <div style="font-size:${REGULAR_TYPOGRAPHY.docTitle};font-weight:800;color:${accent};line-height:1.15;">E-WAY BILL</div>
            <div style="font-size:${REGULAR_TYPOGRAPHY.meta};font-weight:700;color:#334155;">FORM GST EWB-01</div>
            <div style="font-size:${REGULAR_TYPOGRAPHY.footer};color:#64748b;">Rule 138, CGST Rules 2017</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:${qrUrl ? '1fr auto' : '1fr'};align-items:center;gap:12px;padding:8px 12px;background:#f8fafc;border-bottom:1px solid #cbd5e1;">
          <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;font-size:${REGULAR_TYPOGRAPHY.body};">
            <div>
              <span style="${labelStyle}">E-Way Bill No.</span>
              <div data-testid="ewb-number" style="font-size:${REGULAR_TYPOGRAPHY.grandTotal};font-weight:800;color:${isOfficial ? '#0f172a' : '#b45309'};letter-spacing:0.04em;">${isOfficial ? escapeHtml(formattedEwb) : 'PENDING NIC PORTAL'}</div>
            </div>
            <div>
              <span style="${labelStyle}">E-Way Bill Date</span>
              <div style="font-weight:700;">${escapeHtml(doc.ewayBillDate || doc.date || '-')}</div>
            </div>
            <div>
              <span style="${labelStyle}">Valid Until (Rule 138)</span>
              <div data-testid="ewb-valid-until" style="font-weight:700;">${escapeHtml(validUntilText)}</div>
            </div>
            <div>
              <span style="${labelStyle}">Generated By (GSTIN)</span>
              <div style="font-weight:700;">${escapeHtml(doc.companyGstin || '-')}</div>
            </div>
          </div>
          ${
            qrUrl
              ? `<div data-testid="ewb-qr-block" style="text-align:center;padding:4px;border:1px solid #cbd5e1;background:#ffffff;border-radius:4px;">
                  <img src="${escapeHtml(qrUrl)}" alt="EWB QR" style="width:78px;height:78px;display:block;image-rendering:pixelated;" />
                </div>`
              : ''
          }
        </div>

        <div style="${sectionHeaderStyle}">Part A — Consignment &amp; Document Details</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #cbd5e1;">
          <div style="${cellPad}border-right:1px solid #cbd5e1;">
            <span style="${labelStyle}">From (Consignor / Supplier)</span>
            <div style="font-weight:700;font-size:${REGULAR_TYPOGRAPHY.body};">${escapeHtml(doc.companyName)}</div>
            <div><b>GSTIN:</b> ${escapeHtml(doc.companyGstin || '-')}</div>
            <div>${escapeHtml(doc.companyAddress || '-')}</div>
            <div><b>Pincode:</b> ${escapeHtml(doc.companyPincode || '-')} &nbsp;|&nbsp; <b>State:</b> ${escapeHtml(fromStateLabel)}</div>
          </div>
          <div style="${cellPad}">
            <span style="${labelStyle}">To (Consignee / Recipient)</span>
            <div style="font-weight:700;font-size:${REGULAR_TYPOGRAPHY.body};">${escapeHtml(doc.shipToName || doc.partyName)}</div>
            <div><b>GSTIN:</b> ${escapeHtml(toGstinLabel)}</div>
            <div>${escapeHtml(doc.shipToAddress || doc.partyAddress || '-')}</div>
            <div><b>Pincode:</b> ${escapeHtml(doc.shipToPin || doc.partyPin || '-')} &nbsp;|&nbsp; <b>State:</b> ${escapeHtml(toStateLabel)}</div>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-bottom:1px solid #cbd5e1;background:#fcfdff;">
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Supply Type</span><b>Outward — Supply</b></div>
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Document Type</span><b>Tax Invoice</b></div>
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Document No.</span><b>${escapeHtml(doc.invoiceNo)}</b></div>
          <div style="${cellPad}"><span style="${labelStyle}">Document Date</span><b>${escapeHtml(doc.date)}</b></div>
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:${REGULAR_TYPOGRAPHY.body};">
          <thead>
            <tr style="background:#f8fafc;color:${accent};">
              <th style="border:1px solid #cbd5e1;padding:4px 6px;width:32px;text-align:center;">#</th>
              <th style="border:1px solid #cbd5e1;padding:4px 6px;text-align:left;width:82px;">HSN</th>
              <th style="border:1px solid #cbd5e1;padding:4px 6px;text-align:left;">Product Name / Description</th>
              <th style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;width:84px;">Qty &amp; UQC</th>
              <th style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;width:96px;">Taxable Value</th>
              <th style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;width:54px;">Rate</th>
              <th style="border:1px solid #cbd5e1;padding:4px 6px;text-align:right;width:86px;">Tax Amt</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        <div style="display:grid;grid-template-columns:repeat(5,minmax(0,1fr));border-top:1px solid #cbd5e1;background:#f8fafc;font-size:${REGULAR_TYPOGRAPHY.taxSummary};">
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Taxable Value</span><b>${money(doc, doc.hsnMatrix.totalTaxable)}</b></div>
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">CGST</span><b>${money(doc, doc.isInterState ? 0 : doc.hsnMatrix.totalCgst)}</b></div>
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">${doc.isUtgst ? 'UTGST' : 'SGST'}</span><b>${money(doc, doc.isInterState ? 0 : (doc.isUtgst ? doc.hsnMatrix.totalUtgst : doc.hsnMatrix.totalSgst))}</b></div>
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">IGST</span><b>${money(doc, doc.isInterState ? doc.hsnMatrix.totalIgst : 0)}</b></div>
          <div style="${cellPad}background:#eff6ff;"><span style="${labelStyle}">Total Invoice Value</span><b style="font-size:${REGULAR_TYPOGRAPHY.body};color:${accent};">${fmtMoney(doc.grandTotal, '₹', dec(doc))}</b></div>
        </div>

        <div style="${sectionHeaderStyle}">Part B — Transporter &amp; Vehicle Details</div>
        <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-bottom:1px solid #cbd5e1;">
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Transport Mode</span><b>${escapeHtml(modeLabel)}</b></div>
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Vehicle No.</span><b>${escapeHtml(doc.vehicleNo || '-')}</b></div>
          <div style="${cellPad}"><span style="${labelStyle}">Approx Distance</span><b>${doc.transportDistanceKm ? `${doc.transportDistanceKm} km` : '-'}</b></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #cbd5e1;">
          <div style="${cellPad}border-right:1px solid #e2e8f0;"><span style="${labelStyle}">Transporter Name</span><b>${escapeHtml(doc.transportName || '-')}</b></div>
          <div style="${cellPad}"><span style="${labelStyle}">Transporter ID (GSTIN / Transin)</span><b>${escapeHtml(doc.transportId || '-')}</b></div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-end;padding:12px 12px 10px 12px;font-size:${REGULAR_TYPOGRAPHY.footer};">
          <div style="color:#475569;">
            ${isOfficial ? 'Official E-Way Bill Reference recorded from NIC Portal (ewaybillgst.gov.in).' : 'Draft preparation slip only — obtain official 12-digit EWB No. on ewaybillgst.gov.in before dispatch.'}
          </div>
          <div style="text-align:right;min-width:140px;border-top:1px solid #64748b;padding-top:3px;font-weight:700;">
            Authorized Signatory
          </div>
        </div>
      </div>
    </div>
  </body></html>`;
}
