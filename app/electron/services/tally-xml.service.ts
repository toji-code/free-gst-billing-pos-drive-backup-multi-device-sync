import fs from 'fs';
import path from 'path';
import { XMLParser } from 'fast-xml-parser';
import { getDatabaseConnection, SQLiteConnection } from '../db/connection';
import { TallyExportOptions, TallyImportResult } from '../../src/types/migration';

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
      return 'Sales';
    case 2:
      return 'Purchase';
    case 3:
      return 'Receipt';
    case 4:
      return 'Payment';
    case 5:
      return 'Debit Note';
    case 6:
      return 'Credit Note';
    case 7:
      return 'Payment';
    default:
      return 'Sales';
  }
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
  /**
   * Generates a TallyPrime / Tally.ERP 9 compliant <ENVELOPE> XML string.
   */
  public static exportTallyXml(options: TallyExportOptions): string {
    const conn = getDatabaseConnection();
    const xmlMessages: string[] = [];

    // Get company profile name
    let companyName = 'My Business Enterprise';
    try {
      const firm = conn.prepare('SELECT firm_name FROM kb_firms LIMIT 1').get() as any;
      if (firm?.firm_name) companyName = firm.firm_name;
    } catch {
      // ignore
    }

    // 1. Export Masters if enabled
    if (options.exportMasters) {
      // A. Ledgers (Parties)
      try {
        const parties = conn.prepare('SELECT * FROM kb_names WHERE name_is_active = 1').all() as any[];
        for (const p of parties) {
          const parentGroup = p.name_type === 2 ? 'Sundry Creditors' : 'Sundry Debtors';
          const openingBalance = Number(p.amount) || Number(p.opening_balance) || 0;
          // In Tally: Dr is positive debit (receivable/customer), Cr is credit (payable/supplier)
          const balSign = openingBalance >= 0 ? openingBalance : Math.abs(openingBalance);
          const balType = openingBalance >= 0 ? '' : ' (Cr)';

          xmlMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <LEDGER NAME="${escapeXml(p.full_name)}" ACTION="Create">
                <NAME>${escapeXml(p.full_name)}</NAME>
                <PARENT>${parentGroup}</PARENT>
                <ISBILLWISEON>Yes</ISBILLWISEON>
                <OPENINGBALANCE>${balSign}${balType}</OPENINGBALANCE>
                <PARTYGSTIN>${escapeXml(p.name_gstin_number || '')}</PARTYGSTIN>
                <LEDSTATENAME>${escapeXml(p.name_state || '')}</LEDSTATENAME>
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
          const parent = b.account_type === 2 ? 'Cash-in-Hand' : 'Bank Accounts';
          const bal = Number(b.current_balance) || Number(b.opening_balance) || 0;
          xmlMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <LEDGER NAME="${escapeXml(b.account_display_name)}" ACTION="Create">
                <NAME>${escapeXml(b.account_display_name)}</NAME>
                <PARENT>${parent}</PARENT>
                <OPENINGBALANCE>${Math.abs(bal)}</OPENINGBALANCE>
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

      // C. Stock Items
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

          xmlMessages.push(`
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
          SELECT t.*, p.full_name as party_name, p.name_type as party_type
          FROM kb_transactions t
          LEFT JOIN kb_names p ON t.txn_name_id = p.name_id
          WHERE 1=1
        `;
        const params: any[] = [];
        if (options.fromDate) {
          sql += ' AND t.txn_date >= ?';
          params.push(options.fromDate);
        }
        if (options.toDate) {
          sql += ' AND t.txn_date <= ?';
          params.push(options.toDate);
        }
        sql += ' ORDER BY t.txn_date ASC, t.txn_id ASC';

        const txns = conn.prepare(sql).all(...params) as any[];

        for (const tx of txns) {
          const tallyDate = (tx.txn_date || '').replace(/-/g, '');
          const party = tx.party_name || 'Cash';
          const totalAmount = (Number(tx.txn_cash_amount) || 0) + (Number(tx.txn_balance_amount) || 0);

          let vchType = 'Sales';
          if (tx.txn_type === 1) vchType = 'Sales';
          else if (tx.txn_type === 2) vchType = 'Purchase';
          else if (tx.txn_type === 3) vchType = 'Receipt';
          else if (tx.txn_type === 4) vchType = 'Payment';
          else continue;

          xmlMessages.push(`
            <TALLYMESSAGE xmlns:UDF="TallyUDF">
              <VOUCHER VCHTYPE="${vchType}" ACTION="Create">
                <DATE>${tallyDate}</DATE>
                <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>
                <VOUCHERNUMBER>${escapeXml(tx.txn_ref_number_char || String(tx.txn_id))}</VOUCHERNUMBER>
                <PARTYLEDGERNAME>${escapeXml(party)}</PARTYLEDGERNAME>
                <NARRATION>${escapeXml(tx.txn_description || '')}</NARRATION>
                <ALLLEDGERENTRIES.LIST>
                  <LEDGERNAME>${escapeXml(party)}</LEDGERNAME>
                  <ISDEEMEDPOSITIVE>${vchType === 'Sales' || vchType === 'Payment' ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
                  <AMOUNT>${vchType === 'Sales' || vchType === 'Payment' ? `-${totalAmount.toFixed(2)}` : totalAmount.toFixed(2)}</AMOUNT>
                </ALLLEDGERENTRIES.LIST>
                <ALLLEDGERENTRIES.LIST>
                  <LEDGERNAME>${vchType === 'Sales' ? 'Sales Account' : vchType === 'Purchase' ? 'Purchase Account' : 'Cash'}</LEDGERNAME>
                  <ISDEEMEDPOSITIVE>${vchType === 'Sales' || vchType === 'Payment' ? 'No' : 'Yes'}</ISDEEMEDPOSITIVE>
                  <AMOUNT>${vchType === 'Sales' || vchType === 'Payment' ? totalAmount.toFixed(2) : `-${totalAmount.toFixed(2)}`}</AMOUNT>
                </ALLLEDGERENTRIES.LIST>
              </VOUCHER>
            </TALLYMESSAGE>
          `);
        }
      } catch (err) {
        console.error('[TallyXmlService] Error exporting vouchers:', err);
      }
    }

    return `<?xml version="1.0" encoding="utf-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters and Vouchers</REPORTNAME>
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
   * Ingests TallyPrime Masters (<LEDGER> and <STOCKITEM>) into the active company DB.
   */
  public static importTallyXml(xmlContent: string): TallyImportResult {
    const conn = getDatabaseConnection();
    const errors: string[] = [];
    let importedLedgers = 0;
    let importedItems = 0;

    try {
      const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '@_',
        trimValues: true,
      });

      const parsed = parser.parse(xmlContent);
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

      let messages = reqData.TALLYMESSAGE || reqData.tallymessage || [];
      if (!Array.isArray(messages)) {
        messages = [messages];
      }

      conn.transaction(() => {
        for (const msg of messages) {
          // Check for Ledger
          const ledger = msg.LEDGER || msg.ledger;
          if (ledger) {
            try {
              const name = ledger.NAME || ledger['@_NAME'] || ledger.LANGUAGENAME?.NAME;
              if (!name) continue;

              const parent = String(ledger.PARENT || '').toLowerCase();
              let nameType = 1; // Default customer
              if (parent.includes('creditor') || parent.includes('supplier')) {
                nameType = 2; // Supplier
              }

              const gstin = ledger.PARTYGSTIN || ledger.GSTIN || '';
              const state = ledger.LEDSTATENAME || ledger.STATENAME || '';
              const phone = ledger.LEDGERPHONE || ledger.PHONE || '';
              const email = ledger.EMAIL || '';
              const pincode = ledger.PINCODE || '';
              let address = '';
              if (ledger['ADDRESS.LIST']?.ADDRESS) {
                const addrs = ledger['ADDRESS.LIST'].ADDRESS;
                address = Array.isArray(addrs) ? addrs.join(', ') : String(addrs);
              }

              let openingBalance = 0;
              if (ledger.OPENINGBALANCE) {
                const rawBal = String(ledger.OPENINGBALANCE).trim();
                const isCr = rawBal.toLowerCase().includes('cr');
                const num = parseFloat(rawBal.replace(/[^0-9.-]/g, '')) || 0;
                openingBalance = isCr ? -Math.abs(num) : Math.abs(num);
              }

              // Upsert party
              const existing = conn.prepare('SELECT name_id FROM kb_names WHERE LOWER(full_name) = LOWER(?)').get(name) as any;
              if (existing) {
                conn.prepare(`
                  UPDATE kb_names SET
                    amount = ?, name_gstin_number = COALESCE(NULLIF(?, ''), name_gstin_number),
                    name_state = COALESCE(NULLIF(?, ''), name_state), phone_number = COALESCE(NULLIF(?, ''), phone_number),
                    email = COALESCE(NULLIF(?, ''), email), address = COALESCE(NULLIF(?, ''), address),
                    pincode = COALESCE(NULLIF(?, ''), pincode), name_type = ?
                  WHERE name_id = ?
                `).run(openingBalance, gstin, state, phone, email, address, pincode, nameType, existing.name_id);
              } else {
                conn.prepare(`
                  INSERT INTO kb_names (full_name, phone_number, email, amount, name_gstin_number, name_state, address, pincode, name_type, name_is_active, opening_balance)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
                `).run(name, phone || null, email || null, openingBalance, gstin || null, state || null, address || null, pincode || null, nameType, openingBalance);
              }
              importedLedgers++;
            } catch (err: any) {
              errors.push(`Ledger import failed: ${err.message}`);
            }
          }

          // Check for StockItem
          const stockItem = msg.STOCKITEM || msg.stockitem;
          if (stockItem) {
            try {
              const name = stockItem.NAME || stockItem['@_NAME'];
              if (!name) continue;

              const hsn = stockItem.HSNCODE || stockItem.HSN || '';
              let salePrice = 0;
              let purchasePrice = 0;

              if (stockItem['STANDARDPRICELIST.LIST']?.RATE) {
                const r = String(stockItem['STANDARDPRICELIST.LIST'].RATE);
                salePrice = parseFloat(r.replace(/[^0-9.-]/g, '')) || 0;
              }
              if (stockItem['STANDARDCOSTLIST.LIST']?.RATE) {
                const r = String(stockItem['STANDARDCOSTLIST.LIST'].RATE);
                purchasePrice = parseFloat(r.replace(/[^0-9.-]/g, '')) || 0;
              }

              let stockQty = 0;
              if (stockItem.OPENINGBALANCE) {
                const rawBal = String(stockItem.OPENINGBALANCE);
                stockQty = parseFloat(rawBal.replace(/[^0-9.-]/g, '')) || 0;
              }

              let stockVal = 0;
              if (stockItem.OPENINGVALUE) {
                const rawVal = String(stockItem.OPENINGVALUE);
                stockVal = Math.abs(parseFloat(rawVal.replace(/[^0-9.-]/g, '')) || 0);
              }

              const existing = conn.prepare('SELECT item_id FROM kb_items WHERE LOWER(item_name) = LOWER(?)').get(name) as any;
              if (existing) {
                conn.prepare(`
                  UPDATE kb_items SET
                    item_sale_unit_price = ?, item_purchase_unit_price = ?,
                    item_stock_quantity = ?, item_stock_value = ?, item_hsn_sac_code = COALESCE(NULLIF(?, ''), item_hsn_sac_code)
                  WHERE item_id = ?
                `).run(salePrice, purchasePrice, stockQty, stockVal, hsn, existing.item_id);
              } else {
                conn.prepare(`
                  INSERT INTO kb_items (item_name, item_type, item_hsn_sac_code, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity, item_stock_value, base_unit_id, item_tax_id, item_tax_type, item_is_active)
                  VALUES (?, 1, ?, ?, ?, ?, ?, 1, 1, 1, 1)
                `).run(name, hsn || null, salePrice, purchasePrice, stockQty, stockVal);
              }
              importedItems++;
            } catch (err: any) {
              errors.push(`Stock item import failed: ${err.message}`);
            }
          }
        }
      });

      return {
        success: errors.length === 0 || importedLedgers > 0 || importedItems > 0,
        importedLedgers,
        importedItems,
        errors,
      };
    } catch (err: any) {
      return {
        success: false,
        importedLedgers: 0,
        importedItems: 0,
        errors: [err.message || 'Failed to parse Tally XML file'],
      };
    }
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

      // 3. Stock Items
      const items = conn
        .prepare(`
          SELECT i.*, u.unit_short_name, tc.tax_rate
          FROM kb_items i
          LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
          LEFT JOIN kb_tax_code tc ON i.item_tax_id = tc.tax_code_id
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

        await writeChunk(
          stream,
          `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <STOCKITEM NAME="${escapeXml(name)}" RESERVEDNAME="">\n            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>\n            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>\n            <BASEUNITS>${escapeXml(unit)}</BASEUNITS>\n            <COSTINGMETHOD>Avg. Cost</COSTINGMETHOD>\n            <VALUATIONMETHOD>Avg. Price</VALUATIONMETHOD>\n            <ISBATCHWISEON>No</ISBATCHWISEON>\n            <OPENINGBALANCE>${qty} ${escapeXml(unit)}</OPENINGBALANCE>\n            <OPENINGRATE>${rate}/${escapeXml(unit)}</OPENINGRATE>\n            <OPENINGVALUE>${-Math.abs(val)}</OPENINGVALUE>\n            <HSNCODE>${escapeXml(it.item_hsn_sac_code || '')}</HSNCODE>\n            <GSTDETAILS.LIST>\n              <TAXABILITY>${taxability}</TAXABILITY>\n              <HSNCODE>${escapeXml(it.item_hsn_sac_code || '')}</HSNCODE>\n              <STATEWISEDETAILS.LIST>\n                <STATENAME>&#4; Any</STATENAME>\n                <RATEDETAILS.LIST>\n                  <GSTRATEDUTYHEAD>Central Tax</GSTRATEDUTYHEAD>\n                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>\n                  <GSTRATE>${halfRate}</GSTRATE>\n                </RATEDETAILS.LIST>\n                <RATEDETAILS.LIST>\n                  <GSTRATEDUTYHEAD>State Tax</GSTRATEDUTYHEAD>\n                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>\n                  <GSTRATE>${halfRate}</GSTRATE>\n                </RATEDETAILS.LIST>\n                <RATEDETAILS.LIST>\n                  <GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD>\n                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>\n                  <GSTRATE>${taxRate}</GSTRATE>\n                </RATEDETAILS.LIST>\n              </STATEWISEDETAILS.LIST>\n            </GSTDETAILS.LIST>\n            <BATCHALLOCATIONS.LIST>\n              <GODOWNNAME>Main Location</GODOWNNAME>\n              <BATCHNAME>Primary Batch</BATCHNAME>\n              <OPENINGBALANCE>${qty} ${escapeXml(unit)}</OPENINGBALANCE>\n              <OPENINGVALUE>${-Math.abs(val)}</OPENINGVALUE>\n              <OPENINGRATE>${rate}/${escapeXml(unit)}</OPENINGRATE>\n            </BATCHALLOCATIONS.LIST>\n          </STOCKITEM>\n        </TALLYMESSAGE>\n`
        );
        stockCount++;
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
          `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <LEDGER NAME="${escapeXml(name)}" RESERVEDNAME="">\n            <MAILINGNAME.LIST TYPE="String">\n              <MAILINGNAME>${escapeXml(name)}</MAILINGNAME>\n            </MAILINGNAME.LIST>\n            <CURRENCYNAME>₹</CURRENCYNAME>\n            <PINCODE>${escapeXml(p.pincode || '')}</PINCODE>\n            <COUNTRYNAME>India</COUNTRYNAME>\n            <GSTREGISTRATIONTYPE>${regType}</GSTREGISTRATIONTYPE>\n            <VATDEALERTYPE>Regular</VATDEALERTYPE>\n            <PARENT>${parentGroup}</PARENT>\n            <PARTYGSTIN>${escapeXml(gstin)}</PARTYGSTIN>\n            <LEDSTATENAME>${escapeXml(state)}</LEDSTATENAME>\n            <ISBILLWISEON>Yes</ISBILLWISEON>\n            <OPENINGBALANCE>${tallyBal}</OPENINGBALANCE>\n            <ADDRESS.LIST TYPE="String">\n              <ADDRESS>${escapeXml(p.address || '')}</ADDRESS>\n            </ADDRESS.LIST>\n          </LEDGER>\n        </TALLYMESSAGE>\n`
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
      where.push('t.txn_type IN (1, 2, 3, 4, 5, 6, 10)');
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
          const vchType = voucherTypeNameForTally(t.txn_type);
          const isSaleSide = Number(t.txn_type) === 1 || Number(t.txn_type) === 10 || Number(t.txn_type) === 5;
          const partyName = String(t.party_name || 'Cash').trim();
          const state = String(t.party_state || t.txn_place_of_supply || firmState).trim();
          const tallyDate = formatTallyDate(t.txn_date);
          const tallyDateTime = formatTallyDateTime(t.txn_date, t.txn_date_created);
          const refNo = String(t.txn_ref_number_char || t.txn_id);
          const totalAmt = round2(Number(t.txn_total_amount) || (Number(t.txn_cash_amount) || 0) + (Number(t.txn_balance_amount) || 0));
          const partySignedAmt = isSaleSide ? -Math.abs(totalAmt) : Math.abs(totalAmt);
          const partyDeemedPos = isSaleSide ? 'Yes' : 'No';
          const itemDeemedPos = isSaleSide ? 'No' : 'Yes';
          const acctLedger = isSaleSide ? 'Sales' : 'Purchase';

          const cgst = round2(Number(t.txn_cgst_amount) || 0);
          const sgst = round2(Number(t.txn_sgst_amount) || 0);
          const igst = round2(Number(t.txn_igst_amount) || 0);
          const roundOff = round2(Number(t.txn_round_off_amount) || 0);

          let buf = `        <TALLYMESSAGE xmlns:UDF="TallyUDF">\n          <VOUCHER REMOTEID="" VCHKEY="" VCHTYPE="${vchType}" ACTION="Create" OBJVIEW="Invoice Voucher View">\n            <DATE>${tallyDate}</DATE>\n            <EFFECTIVEDATE>${tallyDate}</EFFECTIVEDATE>\n            <STATENAME>${escapeXml(state)}</STATENAME>\n            <COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>\n            <PARTYNAME>${escapeXml(partyName)}</PARTYNAME>\n            <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>\n            <REFERENCE>${escapeXml(refNo)}</REFERENCE>\n            <VOUCHERNUMBER>${escapeXml(refNo)}</VOUCHERNUMBER>\n            <PARTYLEDGERNAME>${escapeXml(partyName)}</PARTYLEDGERNAME>\n            <BASICBASEPARTYNAME>${escapeXml(partyName)}</BASICBASEPARTYNAME>\n            <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>\n            <PLACEOFSUPPLY>${escapeXml(state)}</PLACEOFSUPPLY>\n            <BASICBUYERNAME>${escapeXml(partyName)}</BASICBUYERNAME>\n            <BASICDATETIMEOFINVOICE>${escapeXml(tallyDateTime)}</BASICDATETIMEOFINVOICE>\n            <BASICDATETIMEOFREMOVAL>${escapeXml(tallyDateTime)}</BASICDATETIMEOFREMOVAL>\n            <ISINVOICE>Yes</ISINVOICE>\n            <NARRATION>${escapeXml(t.txn_description || '')}</NARRATION>\n            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>${escapeXml(partyName)}</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${partyDeemedPos}</ISDEEMEDPOSITIVE>\n              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>\n              <AMOUNT>${partySignedAmt}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;

          if (cgst > 0) {
            const signed = isSaleSide ? Math.abs(cgst) : -Math.abs(cgst);
            buf += `            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>CGST</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <AMOUNT>${signed}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;
          }
          if (sgst > 0) {
            const signed = isSaleSide ? Math.abs(sgst) : -Math.abs(sgst);
            buf += `            <LEDGERENTRIES.LIST>\n              <LEDGERNAME>SGST</LEDGERNAME>\n              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>\n              <AMOUNT>${signed}</AMOUNT>\n            </LEDGERENTRIES.LIST>\n`;
          }
          if (igst > 0) {
            const signed = isSaleSide ? Math.abs(igst) : -Math.abs(igst);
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
            const signedLiAmt = isSaleSide ? Math.abs(liAmt) : -Math.abs(liAmt);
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
