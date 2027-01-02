import * as XLSX from 'xlsx';
import type { GSTR1Report, Gstr1HsnItem } from '../types/reports';
import { sanitizeSpreadsheetCell } from './export-utils';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatGstnDate(isoDate?: string | null): string {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(isoDate || '');
  const yr = m[1];
  const mo = MONTHS_SHORT[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  const day = m[3];
  return `${day}-${mo}-${yr}`;
}

function r2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function make4RowSheet(
  title: string,
  summaryLabels: (string | number)[],
  summaryValues: (string | number)[],
  headers: string[],
  rows: (string | number)[][],
  textColIndices: number[] = []
): XLSX.WorkSheet {
  const safeRows = rows.map((row) =>
    row.map((cell) => sanitizeSpreadsheetCell(cell) as string | number)
  );
  const aoa: (string | number)[][] = [
    [title],
    summaryLabels,
    summaryValues,
    headers,
    ...safeRows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // Preserve leading zeros on HSN/GSTIN/Invoice # text columns
  for (let r = 4; r < aoa.length; r++) {
    for (const c of textColIndices) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (ws[addr]) {
        ws[addr].t = 's';
        ws[addr].v = String(ws[addr].v ?? '');
      }
    }
  }
  return ws;
}

function buildHsnSheetRows(items: Gstr1HsnItem[], includeDescription: boolean): (string | number)[][] {
  return items.map((h) => [
    String(h.hsnCode || ''),
    includeDescription ? String(h.description || '') : String(h.description || ''),
    String(h.uqc || 'OTH-OTHERS'),
    r2(h.totalQty),
    r2(h.totalValue),
    Number(h.rate ?? 0),
    r2(h.taxableValue),
    r2(h.igst),
    r2(h.cgst),
    r2(h.sgst),
    r2(h.cess),
  ]);
}

/**
 * Builds the official CBIC GST Offline Tool 14+ sheet GSTR-1 workbook:
 *  - GSTR1 Report (CA invoice-wise audit register)
 *  - 12 official GSTN sheets (4-row header format, exact lowercase names)
 *  - itemSummary (CA item-level reconciliation sheet)
 *  - Validation Warnings (only when warnings exist)
 */
export function buildGstr1GstnWorkbook(gstr1: GSTR1Report): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // 1. GSTR1 Report (CA Audit Cover Sheet — placed first, matching Vyapar)
  const auditRows: (string | number)[][] = [
    ['GSTR-1 Outward Supplies Report'],
    ['Legal Name', String(sanitizeSpreadsheetCell(gstr1.sellerLegalName || '') ?? ''), 'GSTIN', gstr1.sellerGstin || ''],
    ['Period From', formatGstnDate(gstr1.startDate), 'Period To', formatGstnDate(gstr1.endDate)],
    [],
    ['Summary Metric', 'Value'],
    ['Total Invoices', gstr1.summary.totalInvoices],
    ['Total Invoice Value', r2(gstr1.summary.totalInvoiceValue)],
    ['Total Taxable Value', r2(gstr1.summary.totalTaxableValue)],
    ['Total IGST', r2(gstr1.summary.totalIgst)],
    ['Total CGST', r2(gstr1.summary.totalCgst)],
    ['Total SGST', r2(gstr1.summary.totalSgst)],
    ['Total Cess', r2(gstr1.summary.totalCess)],
    ['Total Tax', r2(gstr1.summary.totalTax)],
    [],
    ['Invoice Number', 'Invoice Date', 'Party Name', 'GSTIN', 'Place Of Supply', 'Category', 'Rate %', 'Taxable Value', 'IGST', 'CGST', 'SGST', 'Cess', 'Invoice Value'],
    ...(gstr1.invoices || []).map((inv) => [
      String(sanitizeSpreadsheetCell(inv.invoiceNumber) ?? ''),
      formatGstnDate(inv.invoiceDate),
      String(sanitizeSpreadsheetCell(inv.partyName) ?? ''),
      inv.gstin,
      inv.placeOfSupply,
      inv.category,
      inv.taxRate,
      r2(inv.taxableValue),
      r2(inv.igst),
      r2(inv.cgst),
      r2(inv.sgst),
      r2(inv.cess),
      r2(inv.invoiceValue),
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(auditRows), 'GSTR1 Report');

  // 2. b2b,sez,de (Table 4A)
  const b2bRows = gstr1.b2b.map((r) => [
    r.gstin,
    r.partyName,
    r.invoiceNumber,
    formatGstnDate(r.invoiceDate),
    r2(r.invoiceValue),
    r.placeOfSupply,
    r.reverseCharge ? 'Y' : 'N',
    '',
    'Regular B2B',
    '',
    r.taxRate,
    r2(r.taxableValue),
    r2(r.cess),
  ]);
  const b2bTaxableSum = r2(gstr1.b2b.reduce((s, r) => s + r.taxableValue, 0));
  const b2bCessSum = r2(gstr1.b2b.reduce((s, r) => s + r.cess, 0));
  const b2bRecipCount = new Set(gstr1.b2b.map((r) => r.gstin)).size;
  const b2bInvCount = new Set(gstr1.b2b.map((r) => r.invoiceNumber)).size;
  const b2bValSum = r2(
    Array.from(new Map(gstr1.b2b.map((r) => [r.invoiceNumber, r.invoiceValue])).values()).reduce((a, b) => a + b, 0)
  );
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For B2B, SEZ, DE (4A, 4B, 6B, 6C)',
      ['No. of Recipients', '', 'No. of Invoices', '', 'Total Invoice Value', '', '', '', '', '', '', 'Total Taxable Value', 'Total Cess'],
      [b2bRecipCount, '', b2bInvCount, '', b2bValSum, '', '', '', '', '', '', b2bTaxableSum, b2bCessSum],
      [
        'GSTIN/UIN of Recipient',
        'Receiver Name',
        'Invoice Number',
        'Invoice date',
        'Invoice Value',
        'Place Of Supply',
        'Reverse Charge',
        'Applicable % of Tax Rate',
        'Invoice Type',
        'E-Commerce GSTIN',
        'Rate',
        'Taxable Value',
        'Cess Amount',
      ],
      b2bRows,
      [0, 2, 3, 5]
    ),
    'b2b,sez,de'
  );

  // 3. b2cl (Table 5)
  const b2clRows = gstr1.b2cl.map((r) => [
    r.invoiceNumber,
    formatGstnDate(r.invoiceDate),
    r2(r.invoiceValue),
    r.placeOfSupply,
    '',
    r.taxRate,
    r2(r.taxableValue),
    r2(r.cess),
    '',
  ]);
  const b2clTaxableSum = r2(gstr1.b2cl.reduce((s, r) => s + r.taxableValue, 0));
  const b2clValSum = r2(
    Array.from(new Map(gstr1.b2cl.map((r) => [r.invoiceNumber, r.invoiceValue])).values()).reduce((a, b) => a + b, 0)
  );
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For B2CL(5)',
      ['No. of Invoices', '', 'Total Invoice Value', '', '', '', 'Total Taxable Value', 'Total Cess', ''],
      [new Set(gstr1.b2cl.map((r) => r.invoiceNumber)).size, '', b2clValSum, '', '', '', b2clTaxableSum, r2(gstr1.b2cl.reduce((s, r) => s + r.cess, 0)), ''],
      ['Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
      b2clRows,
      [0, 1, 3]
    ),
    'b2cl'
  );

  // 4. b2cs (Table 7)
  const b2csRows = gstr1.b2cs.map((r) => [
    'OE',
    r.placeOfSupply,
    '',
    r.taxRate,
    r2(r.taxableValue),
    r2(r.cess),
    '',
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For B2CS(7)',
      ['', '', '', '', 'Total Taxable Value', 'Total Cess', ''],
      ['', '', '', '', r2(gstr1.b2cs.reduce((s, r) => s + r.taxableValue, 0)), r2(gstr1.b2cs.reduce((s, r) => s + r.cess, 0)), ''],
      ['Type', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN'],
      b2csRows,
      [1]
    ),
    'b2cs'
  );

  // 5. cdnr (Table 9B Registered)
  const cdnrRows = gstr1.cdnr.map((r) => [
    r.gstin,
    r.partyName,
    r.noteNumber,
    formatGstnDate(r.noteDate),
    r.noteType,
    '',
    'N',
    'Regular',
    r2(r.noteValue),
    '',
    0,
    r2(r.taxableValue),
    r2(r.cess),
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For CDNR(9B)',
      ['No. of Recipients', '', 'No. of Notes', '', '', '', '', '', 'Total Note Value', '', '', 'Total Taxable Value', 'Total Cess'],
      [
        new Set(gstr1.cdnr.map((r) => r.gstin)).size,
        '',
        gstr1.cdnr.length,
        '',
        '',
        '',
        '',
        '',
        r2(gstr1.cdnr.reduce((s, r) => s + r.noteValue, 0)),
        '',
        '',
        r2(gstr1.cdnr.reduce((s, r) => s + r.taxableValue, 0)),
        r2(gstr1.cdnr.reduce((s, r) => s + r.cess, 0)),
      ],
      [
        'GSTIN/UIN of Recipient',
        'Receiver Name',
        'Note Number',
        'Note Date',
        'Note Type',
        'Place Of Supply',
        'Reverse Charge',
        'Note Supply Type',
        'Note Value',
        'Applicable % of Tax Rate',
        'Rate',
        'Taxable Value',
        'Cess Amount',
      ],
      cdnrRows,
      [0, 2, 3]
    ),
    'cdnr'
  );

  // 6. cdnur (Table 9B Unregistered)
  const cdnurList = gstr1.cdnur || [];
  const cdnurRows = cdnurList.map((r) => [
    'B2CL',
    r.noteNumber,
    formatGstnDate(r.noteDate),
    r.noteType,
    '',
    r2(r.noteValue),
    '',
    0,
    r2(r.taxableValue),
    r2(r.cess),
  ]);
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For CDNUR(9B)',
      ['', 'No. of Notes', '', '', '', 'Total Note Value', '', '', 'Total Taxable Value', 'Total Cess'],
      ['', cdnurList.length, '', '', '', r2(cdnurList.reduce((s, r) => s + r.noteValue, 0)), '', '', r2(cdnurList.reduce((s, r) => s + r.taxableValue, 0)), r2(cdnurList.reduce((s, r) => s + r.cess, 0))],
      ['UR Type', 'Note Number', 'Note Date', 'Note Type', 'Place Of Supply', 'Note Value', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount'],
      cdnurRows,
      [1, 2]
    ),
    'cdnur'
  );

  // 7. exp (Table 6A)
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For EXP(6)',
      ['', 'No. of Invoices', '', 'Total Invoice Value', '', '', '', '', '', 'Total Taxable Value', 'Total Cess'],
      ['', 0, '', 0, '', '', '', '', '', 0, 0],
      ['Export Type', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Port Code', 'Shipping Bill Number', 'Shipping Bill Date', 'Rate', 'Taxable Value', 'Cess Amount'],
      []
    ),
    'exp'
  );

  // 8. at (Table 11A Advances Received)
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For Advance Received (11B)',
      ['', '', '', 'Total Advance Received', 'Total Cess'],
      ['', '', '', 0, 0],
      ['Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Gross Advance Received', 'Cess Amount'],
      []
    ),
    'at'
  );

  // 9. atadj (Table 11B Advance Adjusted)
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For Advance Adjusted (11B)',
      ['', '', '', 'Total Advance Adjusted', 'Total Cess'],
      ['', '', '', 0, 0],
      ['Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Gross Advance Adjusted', 'Cess Amount'],
      []
    ),
    'atadj'
  );

  // 10. exemp (Table 8 Nil Rated, Exempted & Non-GST)
  const exempList = gstr1.exemp || [];
  const exempRows = exempList.map((e) => [e.description, r2(e.nilRated), r2(e.exempted), r2(e.nonGst)]);
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For Nil rated, exempted and non GST outward supplies (8)',
      ['', 'Total Nil Rated Supplies', 'Total Exempted Supplies', 'Total Non-GST Supplies'],
      [
        '',
        r2(exempList.reduce((s, e) => s + e.nilRated, 0)),
        r2(exempList.reduce((s, e) => s + e.exempted, 0)),
        r2(exempList.reduce((s, e) => s + e.nonGst, 0)),
      ],
      ['Description', 'Nil Rated Supplies', 'Exempted(other than nil rated/non GST supply)', 'Non-GST Supplies'],
      exempRows
    ),
    'exemp'
  );

  // 11. hsn(b2b) (Table 12 — May 2025 mandatory split)
  const hsnHeaders = [
    'HSN',
    'Description',
    'UQC',
    'Total Quantity',
    'Total Value',
    'Rate',
    'Taxable Value',
    'Integrated Tax Amount',
    'Central Tax Amount',
    'State/UT Tax Amount',
    'Cess Amount',
  ];
  const hsnB2bList = gstr1.hsnB2b || [];
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For HSN(12) - B2B',
      ['No. of HSN', '', '', '', 'Total Value', '', 'Total Taxable Value', 'Total Integrated Tax', 'Total Central Tax', 'Total State/UT Tax', 'Total Cess'],
      [
        hsnB2bList.length,
        '',
        '',
        '',
        r2(hsnB2bList.reduce((s, h) => s + h.totalValue, 0)),
        '',
        r2(hsnB2bList.reduce((s, h) => s + h.taxableValue, 0)),
        r2(hsnB2bList.reduce((s, h) => s + h.igst, 0)),
        r2(hsnB2bList.reduce((s, h) => s + h.cgst, 0)),
        r2(hsnB2bList.reduce((s, h) => s + h.sgst, 0)),
        r2(hsnB2bList.reduce((s, h) => s + h.cess, 0)),
      ],
      hsnHeaders,
      buildHsnSheetRows(hsnB2bList, false),
      [0]
    ),
    'hsn(b2b)'
  );

  // 12. hsn(b2c) (Table 12 — May 2025 mandatory split)
  const hsnB2cList = gstr1.hsnB2c || [];
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary For HSN(12) - B2C',
      ['No. of HSN', '', '', '', 'Total Value', '', 'Total Taxable Value', 'Total Integrated Tax', 'Total Central Tax', 'Total State/UT Tax', 'Total Cess'],
      [
        hsnB2cList.length,
        '',
        '',
        '',
        r2(hsnB2cList.reduce((s, h) => s + h.totalValue, 0)),
        '',
        r2(hsnB2cList.reduce((s, h) => s + h.taxableValue, 0)),
        r2(hsnB2cList.reduce((s, h) => s + h.igst, 0)),
        r2(hsnB2cList.reduce((s, h) => s + h.cgst, 0)),
        r2(hsnB2cList.reduce((s, h) => s + h.sgst, 0)),
        r2(hsnB2cList.reduce((s, h) => s + h.cess, 0)),
      ],
      hsnHeaders,
      buildHsnSheetRows(hsnB2cList, false),
      [0]
    ),
    'hsn(b2c)'
  );

  // 13. itemSummary (CA item-level breakdown)
  const itemSummaryList = gstr1.itemSummary || gstr1.hsnSummary || [];
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Item-Wise HSN Summary (CA Verification)',
      ['No. of Items', '', '', '', 'Total Value', '', 'Total Taxable Value', 'Total Integrated Tax', 'Total Central Tax', 'Total State/UT Tax', 'Total Cess'],
      [
        itemSummaryList.length,
        '',
        '',
        '',
        r2(itemSummaryList.reduce((s, h) => s + h.totalValue, 0)),
        '',
        r2(itemSummaryList.reduce((s, h) => s + h.taxableValue, 0)),
        r2(itemSummaryList.reduce((s, h) => s + h.igst, 0)),
        r2(itemSummaryList.reduce((s, h) => s + h.cgst, 0)),
        r2(itemSummaryList.reduce((s, h) => s + h.sgst, 0)),
        r2(itemSummaryList.reduce((s, h) => s + h.cess, 0)),
      ],
      hsnHeaders,
      buildHsnSheetRows(itemSummaryList, true),
      [0]
    ),
    'itemSummary'
  );

  // 14. docs (Table 13 Documents Issued Summary)
  const docsList = gstr1.docs || [];
  XLSX.utils.book_append_sheet(
    wb,
    make4RowSheet(
      'Summary of documents issued during the tax period (13)',
      ['', '', '', 'Total Number', 'Total Cancelled'],
      [
        '',
        '',
        '',
        docsList.reduce((s, d) => s + d.totalNumber, 0),
        docsList.reduce((s, d) => s + d.cancelled, 0),
      ],
      ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'],
      docsList.map((d) => [d.natureOfDocument, d.srNoFrom, d.srNoTo, d.totalNumber, d.cancelled]),
      [1, 2]
    ),
    'docs'
  );

  // 15. Optional Validation Warnings sheet (pre-filing QA for CA)
  const warnings = gstr1.validationWarnings || [];
  if (warnings.length > 0) {
    const warnRows: (string | number)[][] = [
      ['Pre-Filing Validation Warnings'],
      ['Severity', 'Code', 'Reference', 'Message'],
      ...warnings.map((w) => [w.severity.toUpperCase(), w.code, w.reference || '', w.message]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(warnRows), 'Validation Warnings');
  }

  return wb;
}

export function exportGstr1GstnExcel(gstr1: GSTR1Report, fileBaseName: string): void {
  const wb = buildGstr1GstnWorkbook(gstr1);
  XLSX.writeFile(wb, `${fileBaseName}.xlsx`);
}
