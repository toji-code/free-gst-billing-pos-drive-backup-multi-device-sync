import fs from 'fs';
import path from 'path';
import { XMLParser } from 'fast-xml-parser';
import { getDatabaseConnection, SQLiteConnection } from '../db/connection';
import { ensureSearchIndexes } from './search.service';
import { TallyExportOptions, TallyImportResult } from '../../src/types/migration';
import { isInterStateGstSupply } from '../../src/utils/gst-calculator';
import { checkDiskSpaceForBytes } from './governance-safety';

export const MAX_TALLY_XML_BYTES = 150 * 1024 * 1024; // 150 MB safety cap
const TALLY_XXE_RE = /<!(?:DOCTYPE|ENTITY)\b/i;

export function assertSafeTallyXmlContent(xmlContent: string): void {
  if (Buffer.byteLength(String(xmlContent || ''), 'utf8') > MAX_TALLY_XML_BYTES) {
    throw new Error('Tally XML file exceeds 150 MB safety limit');
  }
  if (TALLY_XXE_RE.test(String(xmlContent || ''))) {
    throw new Error('Security Error: Tally XML containing <!DOCTYPE or <!ENTITY declarations is rejected (XXE protection).');
  }
}

export function assertSafeTallyXmlFileSize(filePath: string): void {
  const st = fs.statSync(filePath);
  if (st.size > MAX_TALLY_XML_BYTES) {
    throw new Error('Tally XML file exceeds 150 MB safety limit');
  }
}

function stripStateCodePrefix(rawState: unknown): string {
  return String(rawState || '').trim().replace(/^\d{1,2}\s*[-–:]\s*/, '').trim();
}

function formatTallyOpeningBalance(bgsSignedAmount: number): string {
  const num = round2(Number(bgsSignedAmount) || 0);
  // TallyPrime XML signed convention (no text suffix): negative = Dr (Receivable/Asset), positive = Cr (Payable/Liability)
  return (num === 0 ? 0 : -num).toFixed(2);
}

const REQUIRED_SYSTEM_LEDGERS: Array<{ name: string; parent: string }> = [
  { name: 'Cash', parent: 'Cash-in-Hand' },
  { name: 'Sales', parent: 'Sales Accounts' },
  { name: 'Purchase', parent: 'Purchase Accounts' },
  { name: 'Credit Note', parent: 'Sales Accounts' },
  { name: 'Debit Note', parent: 'Purchase Accounts' },
  { name: 'CGST', parent: 'Duties & Taxes' },
  { name: 'SGST', parent: 'Duties & Taxes' },
  { name: 'IGST', parent: 'Duties & Taxes' },
  { name: 'Round Off', parent: 'Indirect Expenses' },
  { name: 'Discount', parent: 'Indirect Expenses' },
  { name: 'General Expenses', parent: 'Indirect Expenses' },
];

function sanitizeTallyXml(raw: string): string {
  return String(raw || '')
    .replace(/&#(?:0*[0-8]|1[12]|1[4-9]|2[0-9]|3[01]|x0*[0-8bcef]|x1[0-9a-f]);/gi, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function cleanTallyStr(val: unknown): string {
  if (val === null || val === undefined) return '';
  // eslint-disable-next-line no-control-regex
  return String(val).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
}

function parseTallySignedBalance(raw: unknown): number {
  const s = cleanTallyStr(raw);
  if (!s) return 0;
  const lower = s.toLowerCase();
  const num = parseFloat(s.replace(/[^0-9.-]/g, '')) || 0;
  if (lower.includes('dr')) return Math.abs(num); // Receivable / Asset positive in BGS
  if (lower.includes('cr')) return -Math.abs(num); // Payable / Liability negative in BGS
  // TallyPrime XML convention without suffix: negative = Dr (receivable), positive = Cr (payable)
  return num === 0 ? 0 : -num;
}

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function round5(n: number): number {
  return Math.round((Number(n) || 0) * 100000) / 100000;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatTallyDate(dateStr: string): string {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}${m[2]}${m[3]}`;
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

function formatTallyDateTime(dateStr: string, dateCreated?: string): string {
  const m = String(dateStr || dateCreated || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const tm = String(dateCreated || '').match(/\b(\d{2}):(\d{2})/);
  const hhmm = tm ? `${tm[1]}:${tm[2]}` : '00:00';
  if (!m) return `1-Jan-2026 at ${hhmm}`;
  const yr = m[1];
  const mo = MONTHS_SHORT[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  const day = String(Number(m[3]));
  return `${day}-${mo}-${yr} at ${hhmm}`;
}

function writeChunk(stream: fs.WriteStream, chunk: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (stream.write(chunk, 'utf8')) {
      resolve();
      return;
    }
    const onDrain = () => {
      stream.removeListener('error', onError);
      resolve();
    };
    const onError = (err: Error) => {
      stream.removeListener('drain', onDrain);
      reject(err);
    };
    stream.once('drain', onDrain);
    stream.once('error', onError);
  });
}

function closeStream(stream: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.end(() => resolve());
  });
}

function voucherTypeNameForTally(txnType: number): string {
  switch (Number(txnType)) {
    case 1:
    case 10:
    case 101:
      return 'Sales';
    case 2:
      return 'Purchase';
    case 3:
      return 'Receipt';
    case 4:
    case 7:
      return 'Payment';
    case 23:
      return 'Debit Note';
    case 21:
      return 'Credit Note';
    default:
      return '';
  }
}

function txnTypeFromTallyVoucher(vchTypeRaw: string): number {
  const v = cleanTallyStr(vchTypeRaw).toLowerCase();
  if (v.includes('credit note') || v.includes('sale return') || v.includes('sales return')) return 21;
  if (v.includes('debit note') || v.includes('purchase return')) return 23;
  if (v.includes('receipt') || v.includes('payment in') || v.includes('payment-in')) return 3;
  if (v.includes('expense')) return 7;
  if (v.includes('payment')) return 4;
  if (v.includes('purchase')) return 2;
  if (v.includes('sale')) return 1;
  return 0;
}

function parseTallyDateToYmd(raw: unknown): string {
  const s = cleanTallyStr(raw);
  const m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const m2 = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m2) return m2[1];
  return new Date().toISOString().slice(0, 10);
}

function escapeXml(str: string | number | null | undefined): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export class TallyXmlService {
  private static wrapEnvelope(companyName: string, reportName: string, xmlMessages: string[]): string {
    return `<?xml version="1.0" encoding="utf-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>${escapeXml(reportName)}</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
        ${xmlMessages.join('\n')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
  }

  /**
   * Generates separate TallyPrime masters.xml and vouchers.xml envelopes (Vyapar-style split export).
   */
  public static exportTallyXmlSplit(
    options: TallyExportOptions,
    explicitConn?: SQLiteConnection
  ): { mastersXml: string; vouchersXml: string; warnings: any[]; errorLogText: string; stats: any } {
    const conn = explicitConn || getDatabaseConnection();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { buildTallyPrimeExport } = require('./tally-export-builder');
    const built = buildTallyPrimeExport(conn, {
      ...options,
      exportMasters: true,
      exportVouchers: true,
    });
    return {
      mastersXml: built.mastersXml,
      vouchersXml: built.vouchersXml,
      warnings: built.warnings,
      errorLogText: built.errorLogText,
      stats: built.stats,
    };
  }

  /**
   * Writes 2-file TallyPrime export (master.xml + voucher.xml + optional tally-export-error-log.txt)
   * directly into outputDir.
   */
  public static exportTallySplitFilesToFolder(
    outputDir: string,
    options: TallyExportOptions,
    explicitConn?: SQLiteConnection
  ) {
    const conn = explicitConn || getDatabaseConnection();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { writeTallySplitFilesToFolder } = require('./tally-export-builder');
    return writeTallySplitFilesToFolder(conn, outputDir, {
      ...options,
      exportMasters: true,
      exportVouchers: true,
    });
  }

  /**
   * Generates a TallyPrime / Tally.ERP 9 compliant <ENVELOPE> XML string.
   */
  public static exportTallyXml(options: TallyExportOptions, explicitConn?: SQLiteConnection): string {
    const conn = explicitConn || getDatabaseConnection();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { buildTallyPrimeExport } = require('./tally-export-builder');
    const built = buildTallyPrimeExport(conn, options);
    return built.combinedXml;
  }

  private static buildTallyExportMessages(
    options: TallyExportOptions,
    conn: SQLiteConnection
  ): { masterMessages: string[]; voucherMessages: string[] } {
    const masterMessages: string[] = [];
    const voucherMessages: string[] = [];
    const emittedLedgerNames = new Set<string>();
    const bankNameByPaymentId = new Map<number, string>();
    let firmState = '29-Karnataka';

    try {
      const firm = conn.prepare('SELECT firm_name, firm_state FROM kb_firms LIMIT 1').get() as any;
      if (firm?.firm_state) firmState = String(firm.firm_state);
    } catch {
      // ignore
    }

    const pushSystemLedger = (name: string, parent: string) => {
      const key = name.trim().toLowerCase();
      if (!key || emittedLedgerNames.has(key)) return;
      emittedLedgerNames.add(key);
      masterMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <LEDGER NAME="${escapeXml(name)}" ACTION="Create">
                <NAME>${escapeXml(name)}</NAME>
                <PARENT>${escapeXml(parent)}</PARENT>
                <OPENINGBALANCE>0.00</OPENINGBALANCE>
              </LEDGER>
            </TALLYMESSAGE>
          `);
    };

    try {
      const banks = conn.prepare('SELECT * FROM kb_bank_accounts WHERE is_active = 1').all() as any[];
      for (const b of banks) {
        const displayName = String(b.account_display_name || b.bank_name || '').trim();
        if (b.account_id && displayName) bankNameByPaymentId.set(Number(b.account_id), displayName);
        if (b.payment_type_id && displayName) bankNameByPaymentId.set(Number(b.payment_type_id), displayName);
      }
    } catch {
      // ignore
    }

    // 1. Export Masters if enabled
    if (options.exportMasters) {
      // A. Ledgers (Parties)
      try {
        const parties = conn.prepare('SELECT * FROM kb_names WHERE name_is_active = 1').all() as any[];
        for (const p of parties) {
          const name = String(p.full_name || '').trim();
          if (!name) continue;
          const parentGroup = p.name_type === 2 ? 'Sundry Creditors' : 'Sundry Debtors';
          const openingBalance = Number(p.amount) || Number(p.opening_balance) || 0;
          const cleanState = stripStateCodePrefix(p.name_state || '');
          emittedLedgerNames.add(name.toLowerCase());

          masterMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <LEDGER NAME="${escapeXml(name)}" ACTION="Create">
                <NAME>${escapeXml(name)}</NAME>
                <PARENT>${parentGroup}</PARENT>
                <ISBILLWISEON>Yes</ISBILLWISEON>
                <OPENINGBALANCE>${formatTallyOpeningBalance(openingBalance)}</OPENINGBALANCE>
                <PARTYGSTIN>${escapeXml(p.name_gstin_number || '')}</PARTYGSTIN>
                <LEDSTATENAME>${escapeXml(cleanState)}</LEDSTATENAME>
                <LEDGERPHONE>${escapeXml(p.phone_number || '')}</LEDGERPHONE>
                <EMAIL>${escapeXml(p.email || '')}</EMAIL>
                <PINCODE>${escapeXml(p.pincode || '')}</PINCODE>
                <ADDRESS.LIST>
                  <ADDRESS>${escapeXml(p.address || '')}</ADDRESS>
                </ADDRESS.LIST>
              </LEDGER>
            </TALLYMESSAGE>
          `);
        }
      } catch (err) {
        console.error('[TallyXmlService] Error exporting party ledgers:', err);
      }

      // B. Ledgers (Bank Accounts)
      try {
        const banks = conn.prepare('SELECT * FROM kb_bank_accounts WHERE is_active = 1').all() as any[];
        for (const b of banks) {
          const displayName = String(b.account_display_name || b.bank_name || '').trim();
          if (!displayName) continue;
          const parent = b.account_type === 2 ? 'Cash-in-Hand' : 'Bank Accounts';
          const bal = Number(b.current_balance) || Number(b.opening_balance) || 0;
          emittedLedgerNames.add(displayName.toLowerCase());
          masterMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <LEDGER NAME="${escapeXml(displayName)}" ACTION="Create">
                <NAME>${escapeXml(displayName)}</NAME>
                <PARENT>${parent}</PARENT>
                <OPENINGBALANCE>${formatTallyOpeningBalance(bal)}</OPENINGBALANCE>
                <BANKNAME>${escapeXml(b.bank_name || '')}</BANKNAME>
                <ACCOUNTNUMBER>${escapeXml(b.account_number || '')}</ACCOUNTNUMBER>
                <IFSCODE>${escapeXml(b.ifsc_code || '')}</IFSCODE>
              </LEDGER>
            </TALLYMESSAGE>
          `);
        }
      } catch (err) {
        console.error('[TallyXmlService] Error exporting bank ledgers:', err);
      }

      // C. Required System Ledgers (Cash, Sales, Purchase, Credit/Debit Notes, GST, Round Off, Discount, General Expenses)
      for (const sys of REQUIRED_SYSTEM_LEDGERS) {
        pushSystemLedger(sys.name, sys.parent);
      }

      // D. Stock Items
      try {
        const items = conn.prepare(`
          SELECT i.*, u.unit_short_name 
          FROM kb_items i 
          LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id 
          WHERE i.item_is_active = 1
        `).all() as any[];

        for (const it of items) {
          const unit = it.unit_short_name || 'NOS';
          const qty = Number(it.item_stock_quantity) || 0;
          const rate = Number(it.item_purchase_unit_price) || Number(it.item_sale_unit_price) || 0;
          const val = Number(it.item_stock_value) || (qty * rate);

          masterMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <STOCKITEM NAME="${escapeXml(it.item_name)}" ACTION="Create">
                <NAME>${escapeXml(it.item_name)}</NAME>
                <BASEUNITS>${escapeXml(unit)}</BASEUNITS>
                <OPENINGBALANCE>${qty} ${escapeXml(unit)}</OPENINGBALANCE>
                <OPENINGRATE>${rate}/${escapeXml(unit)}</OPENINGRATE>
                <OPENINGVALUE>-${val}</OPENINGVALUE>
                <HSNCODE>${escapeXml(it.item_hsn_sac_code || '')}</HSNCODE>
                <STANDARDCOSTLIST.LIST>
                  <RATE>${Number(it.item_purchase_unit_price) || 0}/${escapeXml(unit)}</RATE>
                </STANDARDCOSTLIST.LIST>
                <STANDARDPRICELIST.LIST>
                  <RATE>${Number(it.item_sale_unit_price) || 0}/${escapeXml(unit)}</RATE>
                </STANDARDPRICELIST.LIST>
              </STOCKITEM>
            </TALLYMESSAGE>
          `);
        }
      } catch (err) {
        console.error('[TallyXmlService] Error exporting stock items:', err);
      }
    }

    // 2. Export Vouchers if enabled
    if (options.exportVouchers) {
      try {
        let sql = `
          SELECT t.*, p.full_name as party_name, p.name_type as party_type,
                 p.name_state as party_state, p.name_gstin_number as party_gstin
          FROM kb_transactions t
          LEFT JOIN kb_names p ON t.txn_name_id = p.name_id
          WHERE COALESCE(t.is_deleted, 0) = 0
            AND COALESCE(t.txn_status, 1) != 4
        `;
        const params: any[] = [];
        if (options.fromDate) {
          sql += ' AND DATE(SUBSTR(t.txn_date, 1, 10)) >= DATE(?)';
          params.push(options.fromDate);
        }
        if (options.toDate) {
          sql += ' AND DATE(SUBSTR(t.txn_date, 1, 10)) <= DATE(?)';
          params.push(options.toDate);
        }
        sql += ' ORDER BY t.txn_date ASC, t.txn_id ASC';

        const txns = conn.prepare(sql).all(...params) as any[];
        const lineitemsStmt = conn.prepare(`
          SELECT li.*, u.unit_short_name
          FROM kb_lineitems li
          LEFT JOIN kb_item_units u ON li.lineitem_unit_id = u.unit_id
          WHERE li.lineitem_txn_id = ? AND COALESCE(li.is_deleted, 0) = 0
          ORDER BY li.lineitem_id ASC
        `);

        for (const tx of txns) {
          const tallyDate = (tx.txn_date || '').replace(/-/g, '').slice(0, 8);
          const rawPartyName = String(tx.party_name || '').trim();
          const totalAmount = round2(Number(tx.txn_total_amount) || (Number(tx.txn_cash_amount) || 0) + (Number(tx.txn_balance_amount) || 0));
          const txnTypeNum = Number(tx.txn_type);

          let vchType = 'Sales';
          let party = rawPartyName || 'Cash';
          let counterLedger = 'Sales';
          let partyDeemedPos = 'Yes';
          let partyAmt = -Math.abs(totalAmount);

          if (txnTypeNum === 1 || txnTypeNum === 10 || txnTypeNum === 101) {
            vchType = 'Sales';
            counterLedger = 'Sales';
            partyDeemedPos = 'Yes';
            partyAmt = -Math.abs(totalAmount);
          } else if (txnTypeNum === 2) {
            vchType = 'Purchase';
            counterLedger = 'Purchase';
            partyDeemedPos = 'No';
            partyAmt = Math.abs(totalAmount);
          } else if (txnTypeNum === 3) {
            vchType = 'Receipt';
            counterLedger = bankNameByPaymentId.get(Number(tx.txn_payment_type_id)) || 'Cash';
            partyDeemedPos = 'No';
            partyAmt = Math.abs(totalAmount);
          } else if (txnTypeNum === 4) {
            vchType = 'Payment';
            counterLedger = bankNameByPaymentId.get(Number(tx.txn_payment_type_id)) || 'Cash';
            partyDeemedPos = 'Yes';
            partyAmt = -Math.abs(totalAmount);
          } else if (txnTypeNum === 7) {
            // Expense voucher: Debit real Expense ledger (NEVER Cash -> Cash), Credit Cash/Bank
            vchType = 'Payment';
            counterLedger = bankNameByPaymentId.get(Number(tx.txn_payment_type_id)) || 'Cash';
            const expenseLedger =
              rawPartyName && rawPartyName.toLowerCase() !== 'cash'
                ? rawPartyName
                : String(tx.txn_category_name || '').trim() || 'General Expenses';
            party = expenseLedger;
            if (options.exportMasters) {
              pushSystemLedger(expenseLedger, 'Indirect Expenses');
            }
            partyDeemedPos = 'Yes';
            partyAmt = -Math.abs(totalAmount);
          } else if (txnTypeNum === 23) {
            // Debit Note = Purchase Return (Party Dr, Debit Note Cr)
            vchType = 'Debit Note';
            counterLedger = 'Debit Note';
            partyDeemedPos = 'Yes';
            partyAmt = -Math.abs(totalAmount);
          } else if (txnTypeNum === 21) {
            // Credit Note = Sales Return (Credit Note Dr, Party Cr)
            vchType = 'Credit Note';
            counterLedger = 'Credit Note';
            partyDeemedPos = 'No';
            partyAmt = Math.abs(totalAmount);
          } else {
            // Skip non-voucher types including Vyapar Opening Balance rows (txn_type = 5 / 6)
            continue;
          }

          if (Math.abs(totalAmount) < 0.001) continue;

          const isPartyDebit = partyDeemedPos === 'Yes';
          const counterDeemedPos = isPartyDebit ? 'No' : 'Yes';
          const liRows = lineitemsStmt.all(tx.txn_id) as any[];
          const isItemVch = liRows.length > 0 && (txnTypeNum === 1 || txnTypeNum === 10 || txnTypeNum === 101 || txnTypeNum === 2 || txnTypeNum === 21 || txnTypeNum === 23);
          const entryTag = isItemVch ? 'LEDGERENTRIES.LIST' : 'ALLLEDGERENTRIES.LIST';
          const objViewAttr = isItemVch ? ' OBJVIEW="Invoice Voucher View"' : ' OBJVIEW="Accounting Voucher View"';

          // Resolve GST components: header explicit -> line explicit -> line/header tax_amount split intra/inter-state
          let cgst = round2(Number(tx.txn_cgst_amount) || 0);
          let sgst = round2(Number(tx.txn_sgst_amount) || 0);
          let igst = round2(Number(tx.txn_igst_amount) || 0);

          if (isItemVch && cgst + sgst + igst <= 0.001) {
            let lineCgst = 0;
            let lineSgst = 0;
            let lineIgst = 0;
            let lineTaxSum = 0;
            for (const li of liRows) {
              lineCgst += Number(li.lineitem_cgst_amount) || 0;
              lineSgst += Number(li.lineitem_sgst_amount) || 0;
              lineIgst += Number(li.lineitem_igst_amount) || 0;
              lineTaxSum += Number(li.lineitem_tax_amount) || 0;
            }
            if (lineCgst + lineSgst + lineIgst > 0.001) {
              cgst = round2(lineCgst);
              sgst = round2(lineSgst);
              igst = round2(lineIgst);
            } else {
              const fallbackTax = round2(Math.max(lineTaxSum, Number(tx.txn_tax_amount) || 0));
              if (fallbackTax > 0.001) {
                const pos = String(tx.txn_place_of_supply || tx.party_state || firmState);
                const interState = isInterStateGstSupply(firmState, pos, tx.party_gstin);
                if (interState) {
                  igst = fallbackTax;
                } else {
                  cgst = round2(fallbackTax / 2);
                  sgst = round2(fallbackTax - cgst);
                }
              }
            }
          }

          let entrySum = partyAmt;
          const taxBlocks: string[] = [];
          const pushLedgerLine = (ledgerName: string, signedAmount: number) => {
            const amt = round2(signedAmount);
            if (Math.abs(amt) < 0.005) return;
            entrySum = round2(entrySum + amt);
            taxBlocks.push(`
                <${entryTag}>
                  <LEDGERNAME>${escapeXml(ledgerName)}</LEDGERNAME>
                  <ISDEEMEDPOSITIVE>${amt < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
                  <AMOUNT>${amt.toFixed(2)}</AMOUNT>
                </${entryTag}>`);
          };

          if (isItemVch) {
            if (cgst > 0.001) pushLedgerLine('CGST', isPartyDebit ? cgst : -cgst);
            if (sgst > 0.001) pushLedgerLine('SGST', isPartyDebit ? sgst : -sgst);
            if (igst > 0.001) pushLedgerLine('IGST', isPartyDebit ? igst : -igst);
          }

          const invBlocks = isItemVch
            ? liRows.map((li) => {
                const unit = String(li.unit_short_name || 'Pcs').trim();
                const qty = round5(Number(li.quantity) || 0);
                const rawTaxable = Number(li.lineitem_taxable_amount);
                const liAmt = round2(
                  rawTaxable > 0
                    ? rawTaxable
                    : (Number(li.total_amount) || 0) - (Number(li.lineitem_tax_amount) || 0)
                );
                const signedLiAmt = round2(isPartyDebit ? Math.abs(liAmt) : -Math.abs(liAmt));
                entrySum = round2(entrySum + signedLiAmt);
                const rate = qty > 0 ? round5(Math.abs(liAmt) / qty) : round5(Number(li.priceperunit) || 0);
                return `
                <ALLINVENTORYENTRIES.LIST>
                  <STOCKITEMNAME>${escapeXml(String(li.item_name || 'Item').trim())}</STOCKITEMNAME>
                  <ISDEEMEDPOSITIVE>${signedLiAmt < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
                  <RATE>${rate}/${escapeXml(unit)}</RATE>
                  <AMOUNT>${signedLiAmt.toFixed(2)}</AMOUNT>
                  <ACTUALQTY> ${qty} ${escapeXml(unit)}</ACTUALQTY>
                  <BILLEDQTY> ${qty} ${escapeXml(unit)}</BILLEDQTY>
                </ALLINVENTORYENTRIES.LIST>`;
              })
            : [];

          if (!isItemVch) {
            pushLedgerLine(counterLedger, isPartyDebit ? Math.abs(totalAmount) : -Math.abs(totalAmount));
          } else {
            // Balance exact Dr/Cr residual (Round Off <= ₹2.00, Discount/Adjustment > ₹2.00)
            const residual = round2(-entrySum);
            if (Math.abs(residual) >= 0.01) {
              const adjLedger = Math.abs(residual) <= 2.0 ? 'Round Off' : 'Discount';
              pushLedgerLine(adjLedger, residual);
            }
          }

          voucherMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <VOUCHER VCHTYPE="${vchType}" ACTION="Create"${objViewAttr}>
                <DATE>${tallyDate}</DATE>
                <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>
                <VOUCHERNUMBER>${escapeXml(tx.txn_ref_number_char || String(tx.txn_id))}</VOUCHERNUMBER>
                <PARTYLEDGERNAME>${escapeXml(party)}</PARTYLEDGERNAME>
                <NARRATION>${escapeXml(tx.txn_description || '')}</NARRATION>
                <${entryTag}>
                  <LEDGERNAME>${escapeXml(party)}</LEDGERNAME>
                  <ISDEEMEDPOSITIVE>${partyDeemedPos}</ISDEEMEDPOSITIVE>
                  <AMOUNT>${partyAmt.toFixed(2)}</AMOUNT>
                </${entryTag}>${taxBlocks.join('')}${invBlocks.join('')}
              </VOUCHER>
            </TALLYMESSAGE>
          `);
        }
      } catch (err) {
        console.error('[TallyXmlService] Error exporting vouchers:', err);
      }
    }

    return { masterMessages, voucherMessages };
  }

  /**
   * Ingests TallyPrime Masters (<LEDGER>, <STOCKITEM>) and <VOUCHER> entries into the active/explicit DB.
   * Sanitizes illegal XML 1.0 control chars (such as &#4;) before parsing.
   */
  public static importTallyXml(
    xmlContent: string,
    explicitConn?: SQLiteConnection,
    opts?: { skipIndexRebuild?: boolean }
  ): TallyImportResult & { importedVouchers?: number; importedBankAccounts?: number } {
    const conn = explicitConn || getDatabaseConnection();
    const errors: string[] = [];
    let importedLedgers = 0;
    let importedItems = 0;
    let importedVouchers = 0;
    let importedBankAccounts = 0;

    try {
      assertSafeTallyXmlContent(xmlContent);
      const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '@_',
        trimValues: true,
      });

      const cleanedXml = sanitizeTallyXml(xmlContent);
      const parsed = parser.parse(cleanedXml);
      const envelope = parsed.ENVELOPE || parsed.envelope;
      if (!envelope) {
        throw new Error('Invalid Tally XML: Missing root <ENVELOPE> element');
      }

      const body = envelope.BODY || envelope.body;
      const importData = body?.IMPORTDATA || body?.importdata;
      const reqData = importData?.REQUESTDATA || importData?.requestdata;

      if (!reqData) {
        throw new Error('Invalid Tally XML: Missing <REQUESTDATA> container');
      }

      const messages = toArray(reqData.TALLYMESSAGE || reqData.tallymessage);

      const ensureUnitId = (unitLabelRaw: string): number => {
        const label = cleanTallyStr(unitLabelRaw);
        if (!label) return 1;
        const ex = conn
          .prepare('SELECT unit_id FROM kb_item_units WHERE LOWER(TRIM(unit_short_name)) = LOWER(TRIM(?)) OR LOWER(TRIM(unit_name)) = LOWER(TRIM(?)) LIMIT 1')
          .get(label, label) as { unit_id: number } | undefined;
        if (ex) return Number(ex.unit_id);
        const ins = conn
          .prepare('INSERT INTO kb_item_units (unit_name, unit_short_name, unit_full_name_editable, unit_deletable) VALUES (?, ?, 0, 1)')
          .run(label, label.slice(0, 16));
        return Number(ins.lastInsertRowid) || 1;
      };

      const ensureTaxCodeId = (rate: number): number => {
        const r = Math.max(0, round2(rate));
        const ex = conn
          .prepare('SELECT tax_code_id FROM kb_tax_code WHERE ABS(tax_rate - ?) < 0.05 ORDER BY tax_code_type DESC, tax_code_id ASC LIMIT 1')
          .get(r) as { tax_code_id: number } | undefined;
        if (ex) return Number(ex.tax_code_id);
        const name = r > 0 ? `GST@${r}%` : 'Exempt';
        const ins = conn
          .prepare('INSERT INTO kb_tax_code (tax_code_name, tax_rate, tax_code_type, is_active) VALUES (?, ?, 1, 1)')
          .run(name, r);
        return Number(ins.lastInsertRowid) || 1;
      };

      const ensureCategoryId = (catNameRaw: string): number => {
        const name = cleanTallyStr(catNameRaw);
        if (!name || name.toLowerCase() === 'primary') return 1;
        const ex = conn
          .prepare('SELECT category_id FROM kb_item_categories WHERE LOWER(TRIM(category_name)) = LOWER(TRIM(?)) LIMIT 1')
          .get(name) as { category_id: number } | undefined;
        if (ex) return Number(ex.category_id);
        const ins = conn.prepare('INSERT INTO kb_item_categories (category_name) VALUES (?)').run(name);
        return Number(ins.lastInsertRowid) || 1;
      };

      const ensurePartyId = (partyNameRaw: string, gstin = '', state = '', nameType = 1): number | null => {
        const name = cleanTallyStr(partyNameRaw);
        if (!name) return null;
        const ex = conn
          .prepare('SELECT name_id FROM kb_names WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?)) LIMIT 1')
          .get(name) as { name_id: number } | undefined;
        if (ex) return Number(ex.name_id);
        const ins = conn
          .prepare('INSERT INTO kb_names (full_name, name_gstin_number, name_state, name_type, name_is_active, amount, opening_balance) VALUES (?, ?, ?, ?, 1, 0, 0)')
          .run(name, gstin || null, state || null, nameType);
        return Number(ins.lastInsertRowid) || null;
      };

      let autoVchSeq = 0;

      conn.transaction(() => {
        for (const msg of messages) {
          // 1. Check for Ledger
          const ledger = msg.LEDGER || msg.ledger;
          if (ledger) {
            try {
              const name = cleanTallyStr(ledger.NAME || ledger['@_NAME'] || ledger.LANGUAGENAME?.NAME);
              if (!name) continue;

              const parent = cleanTallyStr(ledger.PARENT).toLowerCase();
              const openingBalance = parseTallySignedBalance(ledger.OPENINGBALANCE);

              // Skip pure accounting/system groups from polluting party list
              if (
                parent.includes('duties & taxes') ||
                parent.includes('sales account') ||
                parent.includes('purchase account') ||
                parent.includes('profit & loss')
              ) {
                continue;
              }

              // Bank Accounts / Bank OD / Cash-in-Hand -> kb_bank_accounts
              if (
                parent.includes('bank account') ||
                parent.includes('bank od') ||
                parent.includes('bank occ') ||
                parent.includes('cash-in-hand')
              ) {
                const isCash = parent.includes('cash-in-hand');
                const acctNum = cleanTallyStr(ledger.BANKDETAILS || ledger.ACCOUNTNUMBER || ledger.ACCOUNTCODE);
                const ifsc = cleanTallyStr(ledger.IFSCODE || ledger.IFSCCODE);
                const exBank = conn
                  .prepare('SELECT account_id FROM kb_bank_accounts WHERE LOWER(TRIM(account_display_name)) = LOWER(TRIM(?)) LIMIT 1')
                  .get(name) as { account_id: number } | undefined;
                if (exBank) {
                  conn
                    .prepare(
                      `UPDATE kb_bank_accounts SET
                         account_number = COALESCE(NULLIF(?, ''), account_number),
                         ifsc_code = COALESCE(NULLIF(?, ''), ifsc_code),
                         opening_balance = ?,
                         current_balance = ?
                       WHERE account_id = ?`
                    )
                    .run(acctNum, ifsc, openingBalance, openingBalance, exBank.account_id);
                } else {
                  conn
                    .prepare(
                      `INSERT INTO kb_bank_accounts (
                         account_name, account_display_name, bank_name, account_number, ifsc_code,
                         opening_balance, current_balance, account_type, is_active
                       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
                    )
                    .run(name, name, name, acctNum || null, ifsc || null, openingBalance, openingBalance, isCash ? 2 : 1);
                }
                importedBankAccounts++;
                continue;
              }

              // Expense / Income categories -> skip polluting Customers
              if (parent.includes('indirect expense') || parent.includes('direct expense')) {
                try {
                  conn
                    .prepare('INSERT OR IGNORE INTO kb_expense_categories (category_name) VALUES (?)')
                    .run(name);
                } catch {
                  // non-fatal
                }
                continue;
              }

              let nameType = 1; // Customer (Sundry Debtors)
              if (parent.includes('creditor') || parent.includes('supplier')) {
                nameType = 2; // Supplier
              }

              const gstin = cleanTallyStr(ledger.PARTYGSTIN || ledger.GSTIN);
              const gstRegType = cleanTallyStr(ledger.GSTREGISTRATIONTYPE);
              const gstType = gstRegType || (gstin ? 'Registered' : 'Unregistered');
              const state = cleanTallyStr(ledger.LEDSTATENAME || ledger.STATENAME);
              const phone = cleanTallyStr(ledger.LEDGERPHONE || ledger.LEDGERMOBILE || ledger.PHONE);
              const email = cleanTallyStr(ledger.EMAIL);
              const pincode = cleanTallyStr(ledger.PINCODE);
              let address = '';
              if (ledger['ADDRESS.LIST']?.ADDRESS) {
                const addrs = toArray(ledger['ADDRESS.LIST'].ADDRESS).map(cleanTallyStr).filter(Boolean);
                address = addrs.join(', ');
              }

              const existing = conn.prepare('SELECT name_id FROM kb_names WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?)) LIMIT 1').get(name) as any;
              if (existing) {
                conn.prepare(`
                  UPDATE kb_names SET
                    amount = ?, name_gstin_number = COALESCE(NULLIF(?, ''), name_gstin_number),
                    gst_type = COALESCE(NULLIF(?, ''), gst_type),
                    name_state = COALESCE(NULLIF(?, ''), name_state), phone_number = COALESCE(NULLIF(?, ''), phone_number),
                    email = COALESCE(NULLIF(?, ''), email), address = COALESCE(NULLIF(?, ''), address),
                    pincode = COALESCE(NULLIF(?, ''), pincode), name_type = ?
                  WHERE name_id = ?
                `).run(openingBalance, gstin, gstType, state, phone, email, address, pincode, nameType, existing.name_id);
              } else {
                conn.prepare(`
                  INSERT INTO kb_names (full_name, phone_number, email, amount, name_gstin_number, gst_type, name_state, address, pincode, name_type, name_is_active, opening_balance)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                `).run(name, phone || null, email || null, openingBalance, gstin || null, gstType, state || null, address || null, pincode || null, nameType, openingBalance);
              }
              importedLedgers++;
            } catch (err: any) {
              errors.push(`Ledger import failed: ${err.message}`);
            }
          }

          // 2. Check for StockItem
          const stockItem = msg.STOCKITEM || msg.stockitem;
          if (stockItem) {
            try {
              const name = cleanTallyStr(stockItem.NAME || stockItem['@_NAME']);
              if (!name) continue;

              const unitId = ensureUnitId(cleanTallyStr(stockItem.BASEUNITS));
              const categoryId = ensureCategoryId(cleanTallyStr(stockItem.PARENT));
              const hsn = cleanTallyStr(stockItem.HSNCODE || stockItem.HSN || stockItem['GSTDETAILS.LIST']?.HSNCODE);
              const itemCode = cleanTallyStr(stockItem.PARTNO || stockItem.ALIAS || '');

              // Extract GST rate from GSTDETAILS.LIST
              let gstRate = 0;
              const gstDetailsList = toArray(stockItem['GSTDETAILS.LIST']);
              for (const gd of gstDetailsList) {
                const taxability = cleanTallyStr(gd?.TAXABILITY).toLowerCase();
                if (taxability.includes('nil') || taxability.includes('exempt')) {
                  gstRate = 0;
                  break;
                }
                const swList = toArray(gd?.['STATEWISEDETAILS.LIST']);
                for (const sw of swList) {
                  const rates = toArray(sw?.['RATEDETAILS.LIST']);
                  for (const rd of rates) {
                    const head = cleanTallyStr(rd?.GSTRATEDUTYHEAD).toLowerCase();
                    const rv = Number(rd?.GSTRATE) || 0;
                    if (head.includes('integrated') && rv > gstRate) {
                      gstRate = rv;
                    } else if ((head.includes('central') || head.includes('state')) && rv * 2 > gstRate) {
                      gstRate = rv * 2;
                    }
                  }
                }
              }
              const taxId = ensureTaxCodeId(gstRate);

              let salePrice = 0;
              let purchasePrice = 0;
              let mrp = 0;

              if (stockItem['STANDARDPRICELIST.LIST']?.RATE) {
                const r = cleanTallyStr(stockItem['STANDARDPRICELIST.LIST'].RATE);
                salePrice = parseFloat(r.replace(/[^0-9.-]/g, '')) || 0;
              }
              if (stockItem['STANDARDCOSTLIST.LIST']?.RATE) {
                const r = cleanTallyStr(stockItem['STANDARDCOSTLIST.LIST'].RATE);
                purchasePrice = parseFloat(r.replace(/[^0-9.-]/g, '')) || 0;
              }
              if (stockItem['MRPDETAILS.LIST']?.['MRPRATEDETAILS.LIST']?.MRPRATE) {
                const r = cleanTallyStr(stockItem['MRPDETAILS.LIST']['MRPRATEDETAILS.LIST'].MRPRATE);
                mrp = parseFloat(r.replace(/[^0-9.-]/g, '')) || 0;
              }

              let stockQty = 0;
              if (stockItem.OPENINGBALANCE) {
                const rawBal = cleanTallyStr(stockItem.OPENINGBALANCE);
                stockQty = parseFloat(rawBal.replace(/[^0-9.-]/g, '')) || 0;
              }

              let stockVal = 0;
              if (stockItem.OPENINGVALUE) {
                const rawVal = cleanTallyStr(stockItem.OPENINGVALUE);
                stockVal = Math.abs(parseFloat(rawVal.replace(/[^0-9.-]/g, '')) || 0);
              }
              if (purchasePrice <= 0 && stockQty > 0 && stockVal > 0) {
                purchasePrice = round5(stockVal / stockQty);
              }

              const existing = conn.prepare('SELECT item_id FROM kb_items WHERE LOWER(TRIM(item_name)) = LOWER(TRIM(?)) LIMIT 1').get(name) as any;
              if (existing) {
                conn.prepare(`
                  UPDATE kb_items SET
                    item_sale_unit_price = CASE WHEN ? > 0 THEN ? ELSE item_sale_unit_price END,
                    item_purchase_unit_price = CASE WHEN ? > 0 THEN ? ELSE item_purchase_unit_price END,
                    item_mrp = CASE WHEN ? > 0 THEN ? ELSE item_mrp END,
                    item_stock_quantity = ?, item_stock_value = ?,
                    item_hsn_sac_code = COALESCE(NULLIF(?, ''), item_hsn_sac_code),
                    item_code = COALESCE(NULLIF(?, ''), item_code),
                    base_unit_id = ?, item_tax_id = ?, category_id = ?
                  WHERE item_id = ?
                `).run(salePrice, salePrice, purchasePrice, purchasePrice, mrp, mrp, stockQty, stockVal, hsn, itemCode, unitId, taxId, categoryId, existing.item_id);
              } else {
                conn.prepare(`
                  INSERT INTO kb_items (
                    item_name, item_type, item_code, item_hsn_sac_code,
                    item_sale_unit_price, item_purchase_unit_price, item_mrp,
                    item_stock_quantity, item_stock_value, base_unit_id, item_tax_id,
                    item_tax_type, category_id, item_is_active
                  ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1)
                `).run(name, itemCode || null, hsn || null, salePrice, purchasePrice, mrp, stockQty, stockVal, unitId, taxId, categoryId);
              }
              importedItems++;
            } catch (err: any) {
              errors.push(`Stock item import failed: ${err.message}`);
            }
          }

          // 3. Check for Voucher
          const voucher = msg.VOUCHER || msg.voucher;
          if (voucher) {
            try {
              const vchTypeStr = cleanTallyStr(voucher.VOUCHERTYPENAME || voucher['@_VCHTYPE']);
              const txnType = txnTypeFromTallyVoucher(vchTypeStr);
              if (txnType === 0) continue;

              autoVchSeq++;
              const txnDate = parseTallyDateToYmd(voucher.DATE || voucher.EFFECTIVEDATE);
              const isPurchaseVch = txnType === 2 || txnType === 23;
              const rawRef = isPurchaseVch
                ? cleanTallyStr(voucher.REFERENCE) || cleanTallyStr(voucher.VOUCHERNUMBER)
                : cleanTallyStr(voucher.VOUCHERNUMBER) || cleanTallyStr(voucher.REFERENCE);
              const refNo = rawRef || `TALLY-IMP-${txnDate.replace(/-/g, '')}-${autoVchSeq}`;
              const partyName = cleanTallyStr(voucher.PARTYLEDGERNAME || voucher.PARTYNAME || voucher.BASICBASEPARTYNAME);
              const partyGstin = cleanTallyStr(voucher.PARTYGSTIN);
              const pos = cleanTallyStr(voucher.PLACEOFSUPPLY || voucher.STATENAME);
              const narration = cleanTallyStr(voucher.NARRATION);
              const partyType = txnType === 2 || txnType === 4 || txnType === 23 ? 2 : 1;
              const partyId = partyName ? ensurePartyId(partyName, partyGstin, pos, partyType) : null;

              // Deduplicate safely on (txn_type, txn_ref_number_char, txn_date, txn_name_id)
              const dup = conn
                .prepare(
                  `SELECT txn_id FROM kb_transactions
                   WHERE txn_type = ? AND txn_ref_number_char = ? AND substr(txn_date, 1, 10) = ?
                     AND COALESCE(txn_name_id, 0) = COALESCE(?, 0)
                   LIMIT 1`
                )
                .get(txnType, refNo, txnDate, partyId);
              if (dup) continue;

              // Parse ledger entries — trust explicit IGST vs CGST/SGST OVER PLACEOFSUPPLY!
              const ledgerEntries = [
                ...toArray(voucher['LEDGERENTRIES.LIST']),
                ...toArray(voucher['ALLLEDGERENTRIES.LIST']),
              ];
              let cgstAmt = 0;
              let sgstAmt = 0;
              let igstAmt = 0;
              let roundOff = 0;
              let partyTotal = 0;

              for (const le of ledgerEntries) {
                const lName = cleanTallyStr(le?.LEDGERNAME).toLowerCase();
                const amt = Math.abs(parseFloat(cleanTallyStr(le?.AMOUNT).replace(/[^0-9.-]/g, '')) || 0);
                if (!amt) continue;
                if (lName === 'igst' || lName.includes('integrated tax')) {
                  igstAmt += amt;
                } else if (lName === 'cgst' || lName.includes('central tax')) {
                  cgstAmt += amt;
                } else if (lName === 'sgst' || lName.includes('state tax')) {
                  sgstAmt += amt;
                } else if (lName.includes('round off')) {
                  const rawNum = parseFloat(cleanTallyStr(le?.AMOUNT).replace(/[^0-9.-]/g, '')) || 0;
                  roundOff += rawNum;
                } else if (le?.ISPARTYLEDGER === 'Yes' || (partyName && lName === partyName.toLowerCase())) {
                  partyTotal = Math.max(partyTotal, amt);
                }
              }

              const invEntries = toArray(voucher['ALLINVENTORYENTRIES.LIST']);
              let invSum = 0;
              for (const ie of invEntries) {
                invSum += Math.abs(parseFloat(cleanTallyStr(ie?.AMOUNT).replace(/[^0-9.-]/g, '')) || 0);
              }
              const taxAmt = round2(cgstAmt + sgstAmt + igstAmt);
              const totalAmt = round2(partyTotal || invSum + taxAmt + roundOff);
              const isPaidVoucher = txnType === 3 || txnType === 4 || txnType === 7;
              const cashAmt = isPaidVoucher ? totalAmt : 0;
              const balAmt = isPaidVoucher ? 0 : totalAmt;

              const defaultFirmRow = conn.prepare('SELECT firm_id FROM kb_firms ORDER BY firm_id ASC LIMIT 1').get() as { firm_id: number } | undefined;
              const defaultFirmId = defaultFirmRow?.firm_id ?? null;

              const insTxn = conn
                .prepare(`
                  INSERT INTO kb_transactions (
                    txn_date_created, txn_date_modified, txn_name_id, txn_firm_id,
                    txn_cash_amount, txn_balance_amount, txn_total_amount, txn_type, txn_sub_type,
                    txn_date, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_igst_amount,
                    txn_ref_number_char, txn_status, txn_place_of_supply, txn_round_off_amount,
                    txn_payment_type_id, bank_account_id, store_id, txn_description
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?)
                `)
                .run(
                  `${txnDate}T00:00:00.000Z`,
                  `${txnDate}T00:00:00.000Z`,
                  partyId,
                  defaultFirmId,
                  cashAmt,
                  balAmt,
                  totalAmt,
                  txnType,
                  txnDate,
                  taxAmt,
                  round2(cgstAmt),
                  round2(sgstAmt),
                  round2(igstAmt),
                  refNo,
                  isPaidVoucher ? 3 : 1,
                  pos || null,
                  round2(roundOff),
                  narration || null
                );

              const newTxnId = Number(insTxn.lastInsertRowid);
              for (const ie of invEntries) {
                const iName = cleanTallyStr(ie?.STOCKITEMNAME) || 'Item';
                const qtyRaw = cleanTallyStr(ie?.BILLEDQTY || ie?.ACTUALQTY);
                const qty = Math.abs(parseFloat(qtyRaw.replace(/[^0-9.-]/g, '')) || 0);
                const unitMatch = qtyRaw.match(/[A-Za-z.]+/);
                const unitId = unitMatch ? ensureUnitId(unitMatch[0]) : 1;
                const rateRaw = cleanTallyStr(ie?.RATE).split('/')[0];
                const rate = Math.abs(parseFloat(rateRaw.replace(/[^0-9.-]/g, '')) || 0);
                const liAmt = Math.abs(parseFloat(cleanTallyStr(ie?.AMOUNT).replace(/[^0-9.-]/g, '')) || 0);
                const discPct = Math.abs(parseFloat(cleanTallyStr(ie?.DISCOUNT).replace(/[^0-9.-]/g, '')) || 0);
                const existingItem = conn
                  .prepare('SELECT item_id FROM kb_items WHERE LOWER(TRIM(item_name)) = LOWER(TRIM(?)) LIMIT 1')
                  .get(iName) as { item_id: number } | undefined;

                conn
                  .prepare(`
                    INSERT INTO kb_lineitems (
                      lineitem_txn_id, item_id, item_name, quantity, priceperunit,
                      total_amount, lineitem_tax_amount, lineitem_taxable_amount,
                      lineitem_discount_percent, lineitem_unit_id, lineitem_tax_id
                    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1)
                  `)
                  .run(newTxnId, existingItem?.item_id ?? null, iName, qty, rate, liAmt, liAmt, discPct, unitId);
              }
              importedVouchers++;
            } catch (err: any) {
              errors.push(`Voucher import failed: ${err.message}`);
            }
          }
        }
      });

      if (!opts?.skipIndexRebuild) {
        try {
          ensureSearchIndexes(conn);
        } catch {
          // non-fatal
        }
      }

      return {
        success: errors.length === 0 || importedLedgers > 0 || importedItems > 0 || importedVouchers > 0 || importedBankAccounts > 0,
        importedLedgers,
        importedItems,
        importedVouchers,
        importedBankAccounts,
        errors,
      };
    } catch (err: any) {
      return {
        success: false,
        importedLedgers: 0,
        importedItems: 0,
        importedVouchers: 0,
        importedBankAccounts: 0,
        errors: [err.message || 'Failed to parse Tally XML file'],
      };
    }
  }

  /**
   * Streams a large TallyPrime XML file (e.g., 34 MB+ voucher.xml) chunk-by-chunk by scanning
   * <TALLYMESSAGE>...</TALLYMESSAGE> boundaries to keep RAM flat.
   */
  public static async importTallyXmlFromFile(
    filePath: string,
    explicitConn?: SQLiteConnection
  ): Promise<TallyImportResult & { importedVouchers: number; importedBankAccounts: number }> {
    assertSafeTallyXmlFileSize(filePath);
    const conn = explicitConn || getDatabaseConnection();
    let importedLedgers = 0;
    let importedItems = 0;
    let importedVouchers = 0;
    let importedBankAccounts = 0;
    const errors: string[] = [];

    const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
    let leftover = '';
    let xxeProbe = '';
    const batch: string[] = [];
    const flushBatch = () => {
      if (batch.length === 0) return;
      const chunkXml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA>${batch.join('\n')}</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
      batch.length = 0;
      const res = this.importTallyXml(chunkXml, conn, { skipIndexRebuild: true });
      importedLedgers += res.importedLedgers || 0;
      importedItems += res.importedItems || 0;
      importedVouchers += res.importedVouchers || 0;
      importedBankAccounts += res.importedBankAccounts || 0;
      if (res.errors?.length) errors.push(...res.errors);
    };

    for await (const chunk of stream) {
      // Cross-chunk XXE / Billion Laughs detection
      const combinedProbe = xxeProbe + chunk;
      if (TALLY_XXE_RE.test(combinedProbe)) {
        stream.destroy();
        throw new Error('Security Error: Tally XML containing <!DOCTYPE or <!ENTITY declarations is rejected (XXE protection).');
      }
      xxeProbe = combinedProbe.slice(-32);

      leftover += chunk;
      let startIdx = leftover.indexOf('<TALLYMESSAGE');
      while (startIdx !== -1) {
        const endIdx = leftover.indexOf('</TALLYMESSAGE>', startIdx);
        if (endIdx === -1) break;
        const endPos = endIdx + '</TALLYMESSAGE>'.length;
        batch.push(leftover.slice(startIdx, endPos));
        leftover = leftover.slice(endPos);
        if (batch.length >= 200) flushBatch();
        startIdx = leftover.indexOf('<TALLYMESSAGE');
      }
      if (startIdx > 0) leftover = leftover.slice(startIdx);
    }
    flushBatch();

    try {
      ensureSearchIndexes(conn);
    } catch {
      // non-fatal
    }

    return {
      success: errors.length === 0 || importedLedgers > 0 || importedItems > 0 || importedVouchers > 0 || importedBankAccounts > 0,
      importedLedgers,
      importedItems,
      importedVouchers,
      importedBankAccounts,
      errors,
    };
  }

  /**
   * Stream-writes a TallyPrime-compatible master.xml directly to disk (constant low RAM footprint).
   * Matches Vyapar master.xml structure: CURRENCY, UNIT (GSTREPUOM), STOCKITEM, and LEDGER masters.
   */
  public static async exportMastersXmlToFile(
    outputPath: string,
    explicitConn?: SQLiteConnection
  ): Promise<{ filePath: string; units: number; stockItems: number; ledgers: number }> {
    const conn = explicitConn || getDatabaseConnection();
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const diskCheck = checkDiskSpaceForBytes(dir, 20 * 1024 * 1024);
    if (!diskCheck.ok) {
      throw new Error(diskCheck.error || 'Insufficient disk space for Tally masters XML export.');
    }

    let companyName = 'My Business Enterprise';
    let firmState = 'Karnataka';
    try {
      const firm = conn.prepare('SELECT firm_name, firm_state FROM kb_firms LIMIT 1').get() as any;
      if (firm?.firm_name) companyName = String(firm.firm_name);
      if (firm?.firm_state) firmState = String(firm.firm_state);
    } catch {
      // ignore
    }

    const stream = fs.createWriteStream(outputPath, { encoding: 'utf8', highWaterMark: 128 * 1024 });
    let unitCount = 0;
    let stockCount = 0;
    let ledgerCount = 0;

    try {
      await writeChunk(
        stream,
        `<ENVELOPE>\n  <HEADER>\n    <TALLYREQUEST>Import Data</TALLYREQUEST>\n  </HEADER>\n  <BODY>\n    <IMPORTDATA>\n      <REQUESTDESC>\n        <REPORTNAME>All Masters</REPORTNAME>\n        <STATICVARIABLES>\n          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>\n        </STATICVARIABLES>\n      </REQUESTDESC>\n      <REQUESTDATA>\n`
      );

      // 1. Currency Master
      await writeChunk(
        stream,
        `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <CURRENCY NAME="₹" RESERVEDNAME="">\n            <MAILINGNAME>INR</MAILINGNAME>\n            <ORIGINALNAME>₹</ORIGINALNAME>\n            <EXPANDEDSYMBOL>INR</EXPANDEDSYMBOL>\n            <DECIMALSYMBOL>paise</DECIMALSYMBOL>\n            <ISUPDATINGTARGETID>No</ISUPDATINGTARGETID>\n            <ASORIGINAL>Yes</ASORIGINAL>\n            <ISSUFFIX>No</ISSUFFIX>\n            <HASSPACE>Yes</HASSPACE>\n            <INMILLIONS>No</INMILLIONS>\n            <DECIMALPLACES>2</DECIMALPLACES>\n            <DECIMALPLACESFORPRINTING>2</DECIMALPLACESFORPRINTING>\n          </CURRENCY>\n        </TALLYMESSAGE>\n`
      );

      // 2. Unit Masters
      const units = conn.prepare('SELECT * FROM kb_item_units ORDER BY unit_short_name ASC').all() as any[];
      for (const u of units) {
        const shortName = String(u.unit_short_name || u.unit_name || 'UNT').trim();
        const fullName = String(u.unit_name || shortName).trim().toUpperCase();
        await writeChunk(
          stream,
          `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <UNIT NAME="${escapeXml(shortName)}" RESERVEDNAME="">\n            <NAME>${escapeXml(shortName)}</NAME>\n            <GSTREPUOM>${escapeXml(`${shortName}-${fullName}`)}</GSTREPUOM>\n            <ISUPDATINGTARGETID>No</ISUPDATINGTARGETID>\n            <ASORIGINAL>Yes</ASORIGINAL>\n            <ISGSTEXCLUDED>No</ISGSTEXCLUDED>\n            <ISSIMPLEUNIT>Yes</ISSIMPLEUNIT>\n            <DECIMALPLACES>2</DECIMALPLACES>\n          </UNIT>\n        </TALLYMESSAGE>\n`
        );
        unitCount++;
      }

      // 2B. Required Godown & Voucher Types (valid XML 1.0, NO &#4;)
      await writeChunk(
        stream,
        `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <GODOWN NAME="Main Location" RESERVEDNAME="">\n            <NAME>Main Location</NAME>\n            <PARENT>Primary</PARENT>\n          </GODOWN>\n        </TALLYMESSAGE>\n` +
        `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <VOUCHERTYPE NAME="Credit Note" RESERVEDNAME="">\n            <NAME>Credit Note</NAME>\n            <PARENT>Credit Note</PARENT>\n            <MAILINGNAME>Credit Note</MAILINGNAME>\n          </VOUCHERTYPE>\n        </TALLYMESSAGE>\n` +
        `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <VOUCHERTYPE NAME="Debit Note" RESERVEDNAME="">\n            <NAME>Debit Note</NAME>\n            <PARENT>Debit Note</PARENT>\n            <MAILINGNAME>Debit Note</MAILINGNAME>\n          </VOUCHERTYPE>\n        </TALLYMESSAGE>\n`
      );

      // 3. Stock Items
      const items = conn
        .prepare(`
          SELECT i.*, u.unit_short_name, tc.tax_rate, c.category_name
          FROM kb_items i
          LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
          LEFT JOIN kb_tax_code tc ON i.item_tax_id = tc.tax_code_id
          LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
          WHERE COALESCE(i.item_is_active, 1) = 1
          ORDER BY i.item_name ASC
        `)
        .all() as any[];

      for (const it of items) {
        const name = String(it.item_name || 'Item').trim();
        const unit = String(it.unit_short_name || 'Pcs').trim();
        const qty = round5(Number(it.item_stock_quantity) || 0);
        const rate = round5(Number(it.item_purchase_unit_price) || Number(it.item_sale_unit_price) || 0);
        const val = round2(Number(it.item_stock_value) || qty * rate);
        const taxRate = Number(it.tax_rate) || 0;
        const taxability = taxRate > 0 ? 'Taxable' : 'Nil Rated';
        const halfRate = round2(taxRate / 2);
        const mrp = round2(Number(it.item_mrp) || 0);
        const saleRate = round5(Number(it.item_sale_unit_price) || 0);
        const catParent = String(it.category_name || 'Primary').trim();

        await writeChunk(
          stream,
          `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <STOCKITEM NAME="${escapeXml(name)}" RESERVEDNAME="">\n            <PARENT>${escapeXml(catParent)}</PARENT>\n            <PARTNO>${escapeXml(it.item_code || '')}</PARTNO>\n            <GSTAPPLICABLE>Applicable</GSTAPPLICABLE>\n            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>\n            <BASEUNITS>${escapeXml(unit)}</BASEUNITS>\n            <COSTINGMETHOD>Avg. Cost</COSTINGMETHOD>\n            <VALUATIONMETHOD>Avg. Price</VALUATIONMETHOD>\n            <ISBATCHWISEON>No</ISBATCHWISEON>\n            <OPENINGBALANCE>${qty} ${escapeXml(unit)}</OPENINGBALANCE>\n            <OPENINGRATE>${rate}/${escapeXml(unit)}</OPENINGRATE>\n            <OPENINGVALUE>${-Math.abs(val)}</OPENINGVALUE>\n            <HSNCODE>${escapeXml(it.item_hsn_sac_code || '')}</HSNCODE>\n            <STANDARDCOSTLIST.LIST>\n              <RATE>${rate}/${escapeXml(unit)}</RATE>\n            </STANDARDCOSTLIST.LIST>\n            <STANDARDPRICELIST.LIST>\n              <RATE>${saleRate}/${escapeXml(unit)}</RATE>\n            </STANDARDPRICELIST.LIST>\n${mrp > 0 ? `            <MRPDETAILS.LIST>\n              <MRPRATEDETAILS.LIST>\n                <MRPRATE>${mrp}/${escapeXml(unit)}</MRPRATE>\n              </MRPRATEDETAILS.LIST>\n            </MRPDETAILS.LIST>\n` : ''}            <GSTDETAILS.LIST>\n              <TAXABILITY>${taxability}</TAXABILITY>\n              <HSNCODE>${escapeXml(it.item_hsn_sac_code || '')}</HSNCODE>\n              <STATEWISEDETAILS.LIST>\n                <STATENAME>Any</STATENAME>\n                <RATEDETAILS.LIST>\n                  <GSTRATEDUTYHEAD>Central Tax</GSTRATEDUTYHEAD>\n                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>\n                  <GSTRATE>${halfRate}</GSTRATE>\n                </RATEDETAILS.LIST>\n                <RATEDETAILS.LIST>\n                  <GSTRATEDUTYHEAD>State Tax</GSTRATEDUTYHEAD>\n                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>\n                  <GSTRATE>${halfRate}</GSTRATE>\n                </RATEDETAILS.LIST>\n                <RATEDETAILS.LIST>\n                  <GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD>\n                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>\n                  <GSTRATE>${taxRate}</GSTRATE>\n                </RATEDETAILS.LIST>\n              </STATEWISEDETAILS.LIST>\n            </GSTDETAILS.LIST>\n            <BATCHALLOCATIONS.LIST>\n              <GODOWNNAME>Main Location</GODOWNNAME>\n              <BATCHNAME>Primary Batch</BATCHNAME>\n              <OPENINGBALANCE>${qty} ${escapeXml(unit)}</OPENINGBALANCE>\n              <OPENINGVALUE>${-Math.abs(val)}</OPENINGVALUE>\n              <OPENINGRATE>${rate}/${escapeXml(unit)}</OPENINGRATE>\n            </BATCHALLOCATIONS.LIST>\n          </STOCKITEM>\n        </TALLYMESSAGE>\n`
        );
        stockCount++;
      }

      // 3B. System & Bank/Cash Ledgers (Sales, Credit Note, Purchase, Debit Note, GST, Round Off, Banks, Cash)
      const systemLedgers: Array<{ name: string; parent: string }> = [
        { name: 'Cash', parent: 'Cash-in-Hand' },
        { name: 'Sales', parent: 'Sales Accounts' },
        { name: 'Credit Note', parent: 'Sales Accounts' },
        { name: 'Purchase', parent: 'Purchase Accounts' },
        { name: 'Debit Note', parent: 'Purchase Accounts' },
        { name: 'CGST', parent: 'Duties & Taxes' },
        { name: 'SGST', parent: 'Duties & Taxes' },
        { name: 'IGST', parent: 'Duties & Taxes' },
        { name: 'Round Off', parent: 'Indirect Expenses' },
      ];
      for (const sl of systemLedgers) {
        await writeChunk(
          stream,
          `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <LEDGER NAME="${escapeXml(sl.name)}" RESERVEDNAME="">\n            <NAME>${escapeXml(sl.name)}</NAME>\n            <PARENT>${escapeXml(sl.parent)}</PARENT>\n          </LEDGER>\n        </TALLYMESSAGE>\n`
        );
        ledgerCount++;
      }

      try {
        const banks = conn.prepare('SELECT * FROM kb_bank_accounts WHERE COALESCE(is_active, 1) = 1').all() as any[];
        for (const b of banks) {
          const bName = String(b.account_display_name || b.bank_name || '').trim();
          if (!bName || bName.toLowerCase() === 'cash') continue;
          const parent = Number(b.account_type) === 2 ? 'Cash-in-Hand' : 'Bank Accounts';
          const bal = round2(Number(b.current_balance) || Number(b.opening_balance) || 0);
          await writeChunk(
            stream,
            `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <LEDGER NAME="${escapeXml(bName)}" RESERVEDNAME="">\n            <NAME>${escapeXml(bName)}</NAME>\n            <PARENT>${parent}</PARENT>\n            <OPENINGBALANCE>${-Math.abs(bal)}</OPENINGBALANCE>\n            <BANKNAME>${escapeXml(b.bank_name || '')}</BANKNAME>\n            <ACCOUNTNUMBER>${escapeXml(b.account_number || '')}</ACCOUNTNUMBER>\n            <IFSCODE>${escapeXml(b.ifsc_code || '')}</IFSCODE>\n          </LEDGER>\n        </TALLYMESSAGE>\n`
          );
          ledgerCount++;
        }
      } catch {
        // non-fatal
      }

      // 4. Party Ledgers
      const parties = conn
        .prepare('SELECT * FROM kb_names WHERE COALESCE(name_is_active, 1) = 1 ORDER BY full_name ASC')
        .all() as any[];

      for (const p of parties) {
        const name = String(p.full_name || 'Party').trim();
        const parentGroup = Number(p.name_type) === 2 ? 'Sundry Creditors' : 'Sundry Debtors';
        const gstin = String(p.name_gstin_number || '').trim();
        const regType = gstin ? 'Regular' : 'Unregistered';
        const state = String(p.name_state || firmState).trim();
        const bal = round2(Number(p.amount) || 0);
        // Tally convention: negative = Debit (receivable), positive = Credit (payable)
        const tallyBal = bal >= 0 ? -Math.abs(bal) : Math.abs(bal);

        await writeChunk(
          stream,
          `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <LEDGER NAME="${escapeXml(name)}" RESERVEDNAME="">\n            <MAILINGNAME.LIST TYPE="String">\n              <MAILINGNAME>${escapeXml(name)}</MAILINGNAME>\n            </MAILINGNAME.LIST>\n            <CURRENCYNAME>₹</CURRENCYNAME>\n            <LEDGERPHONE>${escapeXml(p.phone_number || '')}</LEDGERPHONE>\n            <LEDGERMOBILE>${escapeXml(p.phone_number || '')}</LEDGERMOBILE>\n            <EMAIL>${escapeXml(p.email || '')}</EMAIL>\n            <PINCODE>${escapeXml(p.pincode || '')}</PINCODE>\n            <COUNTRYNAME>India</COUNTRYNAME>\n            <GSTREGISTRATIONTYPE>${regType}</GSTREGISTRATIONTYPE>\n            <VATDEALERTYPE>Regular</VATDEALERTYPE>\n            <PARENT>${parentGroup}</PARENT>\n            <PARTYGSTIN>${escapeXml(gstin)}</PARTYGSTIN>\n            <LEDSTATENAME>${escapeXml(state)}</LEDSTATENAME>\n            <ISBILLWISEON>Yes</ISBILLWISEON>\n            <OPENINGBALANCE>${tallyBal}</OPENINGBALANCE>\n            <ADDRESS.LIST TYPE="String">\n              <ADDRESS>${escapeXml(p.address || '')}</ADDRESS>\n            </ADDRESS.LIST>\n          </LEDGER>\n        </TALLYMESSAGE>\n`
        );
        ledgerCount++;
      }

      await writeChunk(stream, `      </REQUESTDATA>\n    </IMPORTDATA>\n  </BODY>\n</ENVELOPE>\n`);
      await closeStream(stream);
      return { filePath: outputPath, units: unitCount, stockItems: stockCount, ledgers: ledgerCount };
    } catch (err) {
      stream.destroy();
      throw err;
    }
  }

  /**
   * Stream-writes a TallyPrime-compatible voucher.xml directly to disk (handles 16k+ vouchers & 70k+ line items in constant RAM).
   */
  public static async exportVouchersXmlToFile(
    outputPath: string,
    options: { fromDate?: string; toDate?: string; txnTypes?: number[] } = {},
    explicitConn?: SQLiteConnection
  ): Promise<{ filePath: string; vouchers: number; lineItems: number }> {
    const conn = explicitConn || getDatabaseConnection();
    const dir = path.dirname(outputPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const diskCheck = checkDiskSpaceForBytes(dir, 20 * 1024 * 1024);
    if (!diskCheck.ok) {
      throw new Error(diskCheck.error || 'Insufficient disk space for Tally masters XML export.');
    }

    let companyName = 'My Business Enterprise';
    let firmState = 'Karnataka';
    try {
      const firm = conn.prepare('SELECT firm_name, firm_state FROM kb_firms LIMIT 1').get() as any;
      if (firm?.firm_name) companyName = String(firm.firm_name);
      if (firm?.firm_state) firmState = String(firm.firm_state);
    } catch {
      // ignore
    }

    const where: string[] = ['COALESCE(t.is_deleted, 0) = 0', 'COALESCE(t.txn_status, 0) != 4'];
    const params: any[] = [];
    if (options.fromDate) {
      where.push('substr(t.txn_date, 1, 10) >= ?');
      params.push(options.fromDate.slice(0, 10));
    }
    if (options.toDate) {
      where.push('substr(t.txn_date, 1, 10) <= ?');
      params.push(options.toDate.slice(0, 10));
    }
    if (options.txnTypes && options.txnTypes.length > 0) {
      where.push(`t.txn_type IN (${options.txnTypes.map(() => '?').join(',')})`);
      params.push(...options.txnTypes);
    } else {
      // Canonical BGS voucher types (excludes Vyapar Opening Balance rows txn_type = 5 / 6)
      where.push('t.txn_type IN (1, 2, 3, 4, 7, 10, 21, 23, 101)');
    }

    const stream = fs.createWriteStream(outputPath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
    let voucherCount = 0;
    let lineItemCount = 0;

    try {
      await writeChunk(
        stream,
        `<ENVELOPE>\n  <HEADER>\n    <TALLYREQUEST>Import Data</TALLYREQUEST>\n  </HEADER>\n  <BODY>\n    <IMPORTDATA>\n      <REQUESTDESC>\n        <REPORTNAME>Vouchers</REPORTNAME>\n        <STATICVARIABLES>\n          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>\n        </STATICVARIABLES>\n      </REQUESTDESC>\n      <REQUESTDATA>\n`
      );

      // Stream vouchers in paginated chunks to keep RAM flat
      const pageSize = 500;
      let offset = 0;
      const whereSql = where.join(' AND ');

      while (true) {
        const txns = conn
          .prepare(`
            SELECT t.*, n.full_name AS party_name, n.name_state AS party_state
            FROM kb_transactions t
            LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
            WHERE ${whereSql}
            ORDER BY t.txn_date ASC, t.txn_id ASC
            LIMIT ? OFFSET ?
          `)
          .all(...params, pageSize, offset) as any[];

        if (txns.length === 0) break;

        // Batch-load line items for this chunk in ONE query (no N+1!)
        const txnIds = txns.map((t) => Number(t.txn_id));
        const placeholders = txnIds.map(() => '?').join(',');
        const liRows = conn
          .prepare(`
            SELECT li.*, u.unit_short_name
            FROM kb_lineitems li
            LEFT JOIN kb_item_units u ON li.lineitem_unit_id = u.unit_id
            WHERE li.lineitem_txn_id IN (${placeholders})
            ORDER BY li.lineitem_id ASC
          `)
          .all(...txnIds) as any[];

        const liByTxn = new Map<number, any[]>();
        for (const li of liRows) {
          const tid = Number(li.lineitem_txn_id);
          const arr = liByTxn.get(tid) || [];
          arr.push(li);
          liByTxn.set(tid, arr);
        }

        for (const t of txns) {
          const txnTypeNum = Number(t.txn_type);
          const vchType = voucherTypeNameForTally(txnTypeNum);
          if (!vchType) continue;
          // Canonical Indian GST / Tally accounting convention:
          // - Sales (1, 10, 101): Party Dr (-), Sales Cr (+), Tax Cr (+)
          // - Credit Note / Sales Return (21): Credit Note Dr (-), Tax Dr (-), Party Cr (+)
          // - Purchase (2): Purchase Dr (-), Tax Dr (-), Party Cr (+)
          // - Debit Note / Purchase Return (23): Party Dr (-), Debit Note Cr (+), Tax Cr (+)
          // - Receipt (3): Cash Dr (-), Party Cr (+)
          // - Payment (4) / Expense (7): Party/Expense Dr (-), Cash Cr (+)
          const isPartyDebit = txnTypeNum === 1 || txnTypeNum === 10 || txnTypeNum === 101 || txnTypeNum === 23 || txnTypeNum === 4 || txnTypeNum === 7;
          const partyName = String(t.party_name || 'Cash').trim();
          const state = String(t.txn_place_of_supply || t.party_state || firmState).trim();
          const tallyDate = formatTallyDate(t.txn_date);
          const tallyDateTime = formatTallyDateTime(t.txn_date, t.txn_date_created);
          const refNo = String(t.txn_ref_number_char || t.txn_id);
          const totalAmt = round2(Number(t.txn_total_amount) || (Number(t.txn_cash_amount) || 0) + (Number(t.txn_balance_amount) || 0));
          const partySignedAmt = isPartyDebit ? -Math.abs(totalAmt) : Math.abs(totalAmt);
          const partyDeemedPos = isPartyDebit ? 'Yes' : 'No';
          const itemDeemedPos = isPartyDebit ? 'No' : 'Yes';
          const acctLedger =
            txnTypeNum === 1 || txnTypeNum === 10 || txnTypeNum === 101 ? 'Sales' :
            txnTypeNum === 21 ? 'Credit Note' :
            txnTypeNum === 23 ? 'Debit Note' :
            txnTypeNum === 3 || txnTypeNum === 4 || txnTypeNum === 7 ? 'Cash' : 'Purchase';

          const cgst = round2(Number(t.txn_cgst_amount) || 0);
          const sgst = round2(Number(t.txn_sgst_amount) || 0);
          const igst = round2(Number(t.txn_igst_amount) || 0);
          const roundOff = round2(Number(t.txn_round_off_amount) || 0);

          let buf = `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <VOUCHER REMOTEID="" VCHKEY="" VCHTYPE="${vchType}" ACTION="Create" OBJVIEW="Invoice Voucher View">\n            <DATE>${tallyDate}</DATE>\n            <EFFECTIVEDATE>${tallyDate}</EFFECTIVEDATE>\n            <STATENAME>${escapeXml(state)}</STATENAME>\n            <COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>\n            <PARTYNAME>${escapeXml(partyName)}</PARTYNAME>\n            <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>\n            <REFERENCE>${escapeXml(refNo)}</REFERENCE>\n            <VOUCHERNUMBER>${escapeXml(refNo)}</VOUCHERNUMBER>\n            <PARTYLEDGERNAME>${escapeXml(partyName)}</PARTYLEDGERNAME>\n            <BASICBASEPARTYNAME>${escapeXml(partyName)}</BASICBASEPARTYNAME>\n            <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>\n            <PLACEOFSUPPLY>${escapeXml(state)}</PLACEOFSUPPLY>\n            <BASICBUYERNAME>${escapeXml(partyName)}</BASICBUYERNAME>\n            <BASICDATETIMEOFINVOICE>${escapeXml(tallyDateTime)}</BASICDATETIMEOFINVOICE>\n            <BASICDATETIMEOFREMOVAL>${escapeXml(tallyDateTime)}</BASICDATETIMEOFREMOVAL>\n            <ISINVOICE>Yes</ISINVOICE>\n            <NARRATION>${escapeXml(t.txn_description || '')}</NARRATION>\n            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>${escapeXml(partyName)}</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${partyDeemedPos}</ISDEEMEDPOSITIVE>\n              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>\n              <AMOUNT>${partySignedAmt}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;

          if (cgst > 0) {
            const signed = isPartyDebit ? Math.abs(cgst) : -Math.abs(cgst);
            buf += `            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>CGST</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <AMOUNT>${signed}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;
          }
          if (sgst > 0) {
            const signed = isPartyDebit ? Math.abs(sgst) : -Math.abs(sgst);
            buf += `            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>SGST</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <AMOUNT>${signed}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;
          }
          if (igst > 0) {
            const signed = isPartyDebit ? Math.abs(igst) : -Math.abs(igst);
            buf += `            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>IGST</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <AMOUNT>${signed}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;
          }
          if (Math.abs(roundOff) > 0.001) {
            buf += `            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>Round Off</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <AMOUNT>${roundOff}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;
          }

          const items = liByTxn.get(Number(t.txn_id)) || [];
          for (const li of items) {
            const unit = String(li.unit_short_name || 'Pcs').trim();
            const qty = round5(Number(li.quantity) || 0);
            const liAmt = round2((Number(li.total_amount) || 0) - (Number(li.lineitem_tax_amount) || 0));
            const signedLiAmt = isPartyDebit ? Math.abs(liAmt) : -Math.abs(liAmt);
            const rate = qty > 0 ? round5(Math.abs(liAmt) / qty) : round5(Number(li.priceperunit) || 0);
            const itemName = String(li.item_name || 'Item').trim();

            buf += `            <ALLINVENTORYENTRIES.LIST>\n              <STOCKITEMNAME>${escapeXml(itemName)}</STOCKITEMNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <RATE>${rate}/${escapeXml(unit)}</RATE>\n              <DISCOUNT>${round2(Number(li.lineitem_discount_percent) || 0)}</DISCOUNT>\n              <AMOUNT>${signedLiAmt}</AMOUNT>\n              <ACTUALQTY> ${qty} ${escapeXml(unit)}</ACTUALQTY>\n              <BILLEDQTY> ${qty} ${escapeXml(unit)}</BILLEDQTY>\n              <BATCHALLOCATIONS.LIST>\n                <GODOWNNAME>Main Location</GODOWNNAME>\n                <BATCHNAME>Primary Batch</BATCHNAME>\n                <AMOUNT>${signedLiAmt}</AMOUNT>\n                <ACTUALQTY> ${qty} ${escapeXml(unit)}</ACTUALQTY>\n                <BILLEDQTY> ${qty} ${escapeXml(unit)}</BILLEDQTY>\n              </BATCHALLOCATIONS.LIST>\n              <ACCOUNTINGALLOCATIONS.LIST>\n                <LEDGERNAME>${acctLedger}</LEDGERNAME>\n                <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n                <AMOUNT>${signedLiAmt}</AMOUNT>\n              </ACCOUNTINGALLOCATIONS.LIST>\n            </ALLINVENTORYENTRIES.LIST>\n`;
            lineItemCount++;
          }

          buf += `          </VOUCHER>\n        </TALLYMESSAGE>\n`;
          await writeChunk(stream, buf);
          voucherCount++;
        }

        if (txns.length < pageSize) break;
        offset += pageSize;
      }

      await writeChunk(stream, `      </REQUESTDATA>\n    </IMPORTDATA>\n  </BODY>\n</ENVELOPE>\n`);
      await closeStream(stream);
      return { filePath: outputPath, vouchers: voucherCount, lineItems: lineItemCount };
    } catch (err) {
      stream.destroy();
      throw err;
    }
  }
}
