import * as XLSX from 'xlsx';

/**
 * Prevents CSV / Excel Formula Injection (DDE attacks) in renderer exports.
 * Preserves numbers, booleans, and legitimate signed numeric strings like "-150.25".
 */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return value;
  const first = value[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    if ((first === '-' || first === '+') && /^[+-]\d+(?:\.\d+)?$/.test(value.trim())) {
      return value;
    }
    return `'${value}`;
  }
  return value;
}

export interface ExcelSheet {
  name: string;
  data: Record<string, any>[];
  headers?: string[];
}

/**
 * Exports data into a structured Excel (.xlsx) workbook with multiple sheets
 */
export function exportReportToExcel(filename: string, sheets: ExcelSheet[]): void {
  const wb = XLSX.utils.book_new();

  for (const s of sheets) {
    const safeHeaders = s.headers ? s.headers.map((h) => String(sanitizeSpreadsheetCell(h) ?? '')) : undefined;
    const safeData = s.data.map((row) => {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(row || {})) {
        out[k] = sanitizeSpreadsheetCell(v);
      }
      return out;
    });
    const ws =
      safeData.length > 0
        ? XLSX.utils.json_to_sheet(safeData, s.headers ? { header: s.headers } : undefined)
        : safeHeaders && safeHeaders.length > 0
          ? XLSX.utils.aoa_to_sheet([safeHeaders])
          : XLSX.utils.json_to_sheet([{ Message: 'No records found' }]);
    // Sanitise sheet name (max 31 chars, no invalid chars)
    const safeName = s.name.replace(/[/\\?*[\]]/g, '').substring(0, 31) || 'Sheet1';
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  const finalName = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, finalName);
}

/**
 * Downloads payload as a formatted JSON file (for GSTR-1, E-Way Bill, E-Invoice)
 */
export function exportJsonFile(filename: string, payload: any): void {
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.json') ? filename : `${filename}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

import { buildPrintableHtmlDocument } from './print-calculations';

/**
 * Prints the active report container (or falls back to window.print) via native Electron print engine
 */
import { dispatchPrint } from '../services/print-dispatcher';

export async function printReportView(title = 'Financial & GST Report'): Promise<void> {
  const container = document.getElementById('reports-printable-area');
  if (!container) return;
  await dispatchPrint({
    module: 'reports',
    kind: 'html',
    title,
    data: `<div style="padding:8px;background:#fff;color:#0f172a;">${container.innerHTML}</div>`,
  });
}

/**
 * Exports the active report container directly as a native Chromium PDF
 */
export async function exportReportToPdf(defaultFileName = 'Financial_Report'): Promise<void> {
  const container = document.getElementById('reports-printable-area');
  if (container && window.api?.exportPdf) {
    const html = buildPrintableHtmlDocument({
      bodyHtml: `<div style="padding:8px;background:#fff;color:#0f172a;">${container.innerHTML}</div>`,
      title: defaultFileName,
      paperSize: 'A4',
      orientation: 'portrait',
      marginTopMm: 8,
      marginBottomMm: 8,
      marginLeftMm: 8,
      marginRightMm: 8,
    });
    await window.api.exportPdf(html, {
      defaultFileName,
      paperSize: 'A4',
      orientation: 'portrait',
    });
  }
}

/**
 * Exports rows to clean UTF-8 CSV with BOM for Excel / CA software compatibility
 */
export function exportToCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    const str = String(sanitizeSpreadsheetCell(val ?? '') ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generates TallyPrime-compatible ENVELOPE XML containing Chart of Accounts (Ledgers) & DayBook Vouchers
 */
export function exportTallyXml(
  filename: string,
  companyName: string,
  accounts: Array<{ account_name: string; account_type: string; account_group?: string; current_balance?: number }>,
  vouchers: Array<{ entry_date: string; voucher_type_name: string; voucher_number: string; party_name?: string; account_name?: string; debit_amount: number; credit_amount: number; notes?: string }>
): void {
  const esc = (s: string | undefined) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const toTallyDate = (d: string) => (d || '').replace(/-/g, '').slice(0, 8) || '20260401';

  const ledgerNodes = accounts
    .map(
      (a) => `
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <LEDGER NAME="${esc(a.account_name)}" ACTION="Create">
          <NAME>${esc(a.account_name)}</NAME>
          <PARENT>${esc(a.account_group || a.account_type)}</PARENT>
          <OPENINGBALANCE>${Number(a.current_balance || 0).toFixed(2)}</OPENINGBALANCE>
        </LEDGER>
      </TALLYMESSAGE>`
    )
    .join('');

  const voucherNodes = vouchers
    .map((v) => {
      const amt = Math.max(Number(v.debit_amount || 0), Number(v.credit_amount || 0)).toFixed(2);
      const ledgerName = esc(v.account_name || v.party_name || 'Cash-in-Hand');
      const partyName = esc(v.party_name || v.account_name || 'Suspense A/c');
      return `
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="${esc(v.voucher_type_name)}" ACTION="Create">
          <DATE>${toTallyDate(v.entry_date)}</DATE>
          <VOUCHERTYPENAME>${esc(v.voucher_type_name)}</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${esc(v.voucher_number)}</VOUCHERNUMBER>
          <NARRATION>${esc(v.notes)}</NARRATION>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${ledgerName}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${amt}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${partyName}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${amt}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
        </VOUCHER>
      </TALLYMESSAGE>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters &amp; Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${esc(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>${ledgerNodes}${voucherNodes}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;

  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xml') ? filename : `${filename}.xml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
