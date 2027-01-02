import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { sanitizeSpreadsheetCell, writeFileAtomic } from './governance-safety';
import { SQLiteConnection, getDatabaseConnection } from '../db/connection';

export interface GstTaxReportRow {
  partyName: string;
  saleTax: number;
  purchaseExpenseTax: number;
}

export interface GstTaxReportExportResult {
  filePath: string;
  rowCount: number;
  totalSaleTax: number;
  totalPurchaseExpenseTax: number;
}

function round5(n: number): number {
  return Math.round((Number(n) || 0) * 100000) / 100000;
}

export class GstTaxReportExportService {
  /**
   * Computes party-wise GST Tax Report matching Vyapar's
   * "GST Tax Report_<from>_to_<to>.xlsx" format exactly.
   */
  public static getReportData(
    fromDate: string,
    toDate: string,
    explicitConn?: SQLiteConnection
  ): {
    rows: GstTaxReportRow[];
    totalSaleTax: number;
    totalPurchaseExpenseTax: number;
  } {
    const conn = explicitConn || getDatabaseConnection();
    const start = String(fromDate || '1900-01-01').slice(0, 10);
    const end = String(toDate || '2999-12-31').slice(0, 10);

    // Indexed SQL aggregation using kb_lineitems tax amounts (falls back to txn_tax_amount when no line items)
    // Sale types: 1 = Sale, 10 / 101 = POS Sale, 21 = Sale Return / Credit Note (subtract)
    // Purchase/Expense types: 2 = Purchase, 7 = Expense, 23 = Purchase Return / Debit Note (subtract)
    // Opening balance rows (5 = Receivable Opening Bal, 6 = Payable Opening Bal) are EXCLUDED.
    const sql = `
      WITH txn_tax AS (
        SELECT
          t.txn_id,
          t.txn_type,
          COALESCE(NULLIF(TRIM(n.full_name), ''), 'Walk-in Cash Customer') AS party_name,
          CASE
            WHEN EXISTS (SELECT 1 FROM kb_lineitems li WHERE li.lineitem_txn_id = t.txn_id)
              THEN COALESCE((SELECT SUM(li.lineitem_tax_amount) FROM kb_lineitems li WHERE li.lineitem_txn_id = t.txn_id), 0)
            ELSE COALESCE(t.txn_tax_amount, 0)
          END AS tax_amt
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(t.txn_status, 0) != 4
          AND t.txn_type IN (1, 2, 7, 10, 21, 23, 101)
          AND substr(t.txn_date, 1, 10) >= ?
          AND substr(t.txn_date, 1, 10) <= ?
      )
      SELECT
        party_name,
        SUM(
          CASE
            WHEN txn_type IN (1, 10, 101) THEN tax_amt
            WHEN txn_type = 21 THEN -tax_amt
            ELSE 0
          END
        ) AS sale_tax,
        SUM(
          CASE
            WHEN txn_type IN (2, 7) THEN tax_amt
            WHEN txn_type = 23 THEN -tax_amt
            ELSE 0
          END
        ) AS purchase_tax
      FROM txn_tax
      GROUP BY party_name
      HAVING ABS(sale_tax) > 0.00001 OR ABS(purchase_tax) > 0.00001
      ORDER BY UPPER(party_name) ASC
    `;

    const rawRows = conn.prepare(sql).all(start, end) as Array<{
      party_name: string;
      sale_tax: number;
      purchase_tax: number;
    }>;

    let totalSaleTax = 0;
    let totalPurchaseExpenseTax = 0;
    const rows: GstTaxReportRow[] = rawRows.map((r) => {
      const s = round5(Number(r.sale_tax) || 0);
      const p = round5(Number(r.purchase_tax) || 0);
      totalSaleTax += s;
      totalPurchaseExpenseTax += p;
      return {
        partyName: String(r.party_name || '').trim(),
        saleTax: s,
        purchaseExpenseTax: p,
      };
    });

    return {
      rows,
      totalSaleTax: round5(totalSaleTax),
      totalPurchaseExpenseTax: round5(totalPurchaseExpenseTax),
    };
  }

  /**
   * Builds and writes the exact Excel workbook matching Vyapar's
   * "GST Tax Report" sheet structure:
   *   Row 1: ["Party Name", "Sale Tax", "Purchase/Expense Tax"]
   *   Row 2: ["", "", ""]
   *   Rows 3..N-1: party rows
   *   Last Row: ["Total", totalSaleTax, totalPurchaseExpenseTax]
   */
  public static exportToExcel(
    fromDate: string,
    toDate: string,
    outputPath: string,
    explicitConn?: SQLiteConnection
  ): GstTaxReportExportResult {
    const data = this.getReportData(fromDate, toDate, explicitConn);
    const aoa: Array<Array<string | number>> = [
      ['Party Name', 'Sale Tax', 'Purchase/Expense Tax'],
      ['', '', ''],
    ];

    for (const row of data.rows) {
      aoa.push([String(sanitizeSpreadsheetCell(row.partyName) ?? ''), row.saleTax, row.purchaseExpenseTax]);
    }
    aoa.push(['Total', data.totalSaleTax, data.totalPurchaseExpenseTax]);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 36 }, { wch: 18 }, { wch: 24 }];
    XLSX.utils.book_append_sheet(wb, ws, 'GST Tax Report');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    writeFileAtomic(outputPath, buf);

    return {
      filePath: outputPath,
      rowCount: data.rows.length,
      totalSaleTax: data.totalSaleTax,
      totalPurchaseExpenseTax: data.totalPurchaseExpenseTax,
    };
  }
}
