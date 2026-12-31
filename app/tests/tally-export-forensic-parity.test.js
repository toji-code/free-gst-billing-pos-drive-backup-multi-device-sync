'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { XMLParser } = require('fast-xml-parser');

const { SQLiteConnection, closeActiveDatabaseAsync } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { TallyXmlService } = require('../dist-electron/electron/services/tally-xml.service');

function toArray(val) {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function parseXml(xml) {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: true,
    parseTagValue: false,
  });
  const cleaned = String(xml).replace(/&#4;/g, '');
  return parser.parse(cleaned);
}

test('TallyPrime 2-file forensic parity: master.xml + voucher.xml + tally-export-error-log.txt fix all 11 bugs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-tally-parity-'));
  const dbPath = path.join(tmpDir, 'tally.sqlite');
  const outDir = path.join(tmpDir, 'out');
  let conn = null;

  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.exec('PRAGMA foreign_keys = OFF;');
    conn.exec(`
      UPDATE kb_firms SET firm_name = 'BAGI GENERAL STORES', firm_state = '29-Karnataka', firm_gstin_number = '29ABCDE1234F1Z5' WHERE firm_id = 1;

      INSERT OR REPLACE INTO kb_item_units (unit_id, unit_name, unit_short_name) VALUES
        (15, 'Pieces', 'Pcs'),
        (22, 'Pieces.', 'Pcs.'),
        (25, 'Packet', 'PACKET');

      INSERT OR IGNORE INTO kb_tax_code (tax_code_id, tax_code_name, tax_rate) VALUES
        (2, 'GST@5%', 5),
        (3, 'GST@18%', 18),
        (4, 'IGST@18%', 18);

      INSERT OR IGNORE INTO kb_bank_accounts (account_id, account_name, account_display_name, bank_name, account_type, is_active, opening_balance, current_balance) VALUES
        (3, 'YES BANK C A', 'YES BANK C A', 'YES BANK', 1, 1, 25000, 50000);
      INSERT OR IGNORE INTO kb_bank_accounts (account_id, account_name, account_display_name, bank_name, account_type, is_active) VALUES
        (99, 'Cheque', 'Cheque', 'Cheque', 1, 1);

      -- Customer (Regular GSTIN), Supplier (Karnataka), Supplier (Maharashtra), Expense Category
      INSERT INTO kb_names (name_id, full_name, name_type, name_is_active, name_gstin_number, name_state, amount, opening_balance) VALUES
        (10, 'Ramesh Customer', 1, 1, '29AABCU9603R1ZM', '29-Karnataka', 15000, 15000),
        (11, 'M/S S S KESTI', 2, 1, '29BBBCU9603R1ZN', '29-Karnataka', -13456, -13456),
        (12, 'MNR ENTERPRISES', 2, 1, '27CCCDU9603R1ZP', '27-Maharashtra', -8000, -8000),
        (13, 'Petrol', 4, 1, NULL, '29-Karnataka', 0, 0);

      INSERT INTO kb_items (item_id, item_name, item_type, item_is_active, base_unit_id, item_tax_id, item_hsn_sac_code, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity) VALUES
        (1, 'Sugar 1kg', 1, 1, 22, 2, '1701', 50, 40, 100),
        (2, 'Tea Powder', 1, 1, 25, 3, '0902', 200, 150, 50);

      -- 1. Intra-state Sale (Karnataka -> CGST + SGST)
      INSERT INTO kb_transactions (
        txn_id, txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount,
        txn_cgst_amount, txn_sgst_amount, txn_igst_amount, txn_place_of_supply, txn_status, is_deleted
      ) VALUES (101, 10, 1, 1, '2026-12-10', 'INV-101', 105, 105, 0, 5, 2.5, 2.5, 0, '29-Karnataka', 3, 0);
      INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit, total_amount, lineitem_tax_amount, lineitem_taxable_amount, lineitem_unit_id, lineitem_tax_id, is_deleted)
      VALUES (1, 101, 1, 'Sugar 1kg', 2, 50, 105, 5, 100, 15, 2, 0);

      -- 2. Inter-state Purchase (Maharashtra -> MUST post IGST, NOT CGST+SGST!)
      INSERT INTO kb_transactions (
        txn_id, txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char, supplier_invoice_number,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount,
        txn_cgst_amount, txn_sgst_amount, txn_igst_amount, txn_place_of_supply, txn_status, is_deleted
      ) VALUES (102, 12, 1, 2, '2026-12-12', 'PUR-102', 'MNR/2078', 1180, 0, 1180, 180, 90, 90, 0, '27-Maharashtra', 1, 0);
      INSERT INTO kb_lineitems (lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit, total_amount, lineitem_tax_amount, lineitem_taxable_amount, lineitem_unit_id, lineitem_tax_id, is_deleted)
      VALUES (2, 102, 2, 'Tea Powder', 5, 200, 1180, 180, 1000, 25, 3, 0);

      -- 3. Bank Receipt via YES BANK C A (bank_account_id = 3)
      INSERT INTO kb_transactions (
        txn_id, txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, bank_account_id, txn_payment_type_id, txn_status, is_deleted
      ) VALUES (103, 10, 1, 3, '2026-12-14', 'REC-103', 105, 105, 0, 3, 3, 3, 0);
      INSERT INTO kb_linked_transactions (link_id, source_txn_id, target_txn_id, linked_amount, link_date)
      VALUES (1, 103, 101, 105, '2026-12-14');

      -- 4. Cash Expense (Petrol -> Indirect Expenses vs Cash)
      INSERT INTO kb_transactions (
        txn_id, txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, bank_account_id, txn_payment_type_id, txn_status, is_deleted
      ) VALUES (104, 13, 1, 7, '2026-12-15', 'EXP-104', 500, 500, 0, 1, 1, 3, 0);

      -- 5. Broken ₹0 itemless Purchase (like Vyapar Txn 82280 -> MUST skip & log!)
      INSERT INTO kb_transactions (
        txn_id, txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_status, is_deleted
      ) VALUES (82280, 11, 1, 2, '2026-12-20', '', 0, 0, 0, 1, 0);
    `);
    conn.exec('PRAGMA foreign_keys = ON;');

    const res = TallyXmlService.exportTallySplitFilesToFolder(
      outDir,
      {
        exportMasters: true,
        exportVouchers: true,
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      },
      conn
    );

    assert.equal(res.success, true);
    assert.equal(fs.existsSync(res.masterPath), true, 'master.xml must exist');
    assert.equal(fs.existsSync(res.voucherPath), true, 'voucher.xml must exist');
    assert.ok(res.errorLogPath && fs.existsSync(res.errorLogPath), 'tally-export-error-log.txt must exist for skipped ₹0 txn');
    const errorLog = fs.readFileSync(res.errorLogPath, 'utf-8');
    assert.ok(errorLog.includes('82280'), 'Error log must include skipped Txn Id 82280');

    const masterParsed = parseXml(fs.readFileSync(res.masterPath, 'utf-8'));
    const voucherParsed = parseXml(fs.readFileSync(res.voucherPath, 'utf-8'));

    assert.equal(masterParsed.ENVELOPE.BODY.IMPORTDATA.REQUESTDESC.REPORTNAME, 'All Masters');
    assert.equal(voucherParsed.ENVELOPE.BODY.IMPORTDATA.REQUESTDESC.REPORTNAME, 'Vouchers');

    const masterMsgs = toArray(masterParsed.ENVELOPE.BODY.IMPORTDATA.REQUESTDATA.TALLYMESSAGE);
    const units = masterMsgs.filter((m) => m.UNIT).map((m) => m.UNIT);
    const godowns = masterMsgs.filter((m) => m.GODOWN).map((m) => m.GODOWN);
    const currencies = masterMsgs.filter((m) => m.CURRENCY).map((m) => m.CURRENCY);
    const ledgers = masterMsgs.filter((m) => m.LEDGER).map((m) => m.LEDGER);
    const stockItems = masterMsgs.filter((m) => m.STOCKITEM).map((m) => m.STOCKITEM);

    assert.ok(currencies.length >= 1, 'CURRENCY must be exported');
    assert.ok(godowns.some((g) => g['@_NAME'] === 'Main Location'), 'Main Location GODOWN must be exported');
    assert.ok(units.some((u) => u['@_NAME'] === 'PCS' && u.GSTREPUOM === 'PCS-PIECES'), 'PCS unit with GSTREPUOM must exist');
    assert.ok(units.some((u) => u['@_NAME'] === 'PAC' && u.GSTREPUOM === 'PAC-PACKS'), 'PAC unit with GSTREPUOM must exist');

    // Never emit Cheque as a Bank Accounts ledger
    assert.equal(ledgers.some((l) => l['@_NAME'] === 'Cheque'), false, 'Cheque must NOT be exported as a ledger');

    // Ledger classifications & zero fake opening balances
    const ledgerByName = new Map(ledgers.map((l) => [l['@_NAME'], l]));
    assert.equal(ledgerByName.get('Ramesh Customer').PARENT, 'Sundry Debtors');
    assert.equal(ledgerByName.get('Ramesh Customer').GSTREGISTRATIONTYPE, 'Regular');
    assert.equal(Number(ledgerByName.get('Ramesh Customer').OPENINGBALANCE), 0, 'Party OPENINGBALANCE must be 0 when exporting vouchers');
    assert.equal(ledgerByName.get('M/S S S KESTI').PARENT, 'Sundry Creditors');
    assert.equal(ledgerByName.get('Petrol').PARENT, 'Indirect Expenses');

    // Tax ledgers carry TAXTYPE=GST & GSTDUTYHEAD
    assert.equal(ledgerByName.get('CGST').TAXTYPE, 'GST');
    assert.equal(ledgerByName.get('CGST').GSTDUTYHEAD, 'Central Tax');
    assert.equal(ledgerByName.get('SGST').GSTDUTYHEAD, 'State Tax');
    assert.equal(ledgerByName.get('IGST').GSTDUTYHEAD, 'Integrated Tax');

    // StockItem GSTDETAILS.LIST & normalized unit
    const stockByName = new Map(stockItems.map((s) => [s['@_NAME'], s]));
    const sugar = stockByName.get('Sugar 1kg');
    assert.equal(sugar.BASEUNITS, 'PCS', 'Sugar 1kg BASEUNITS must normalize Pcs. -> PCS');
    assert.ok(sugar['GSTDETAILS.LIST'], 'StockItem must carry GSTDETAILS.LIST');
    assert.equal(sugar['GSTDETAILS.LIST'].HSNCODE, '1701');

    // Validate ALL exported vouchers
    const voucherMsgs = toArray(voucherParsed.ENVELOPE.BODY.IMPORTDATA.REQUESTDATA.TALLYMESSAGE);
    const vouchers = voucherMsgs.map((m) => m.VOUCHER).filter(Boolean);
    assert.equal(vouchers.length, 4, 'Must export 4 valid vouchers (skipping ₹0 Txn 82280)');

    for (const v of vouchers) {
      let sum = 0;
      for (const le of toArray(v['LEDGERENTRIES.LIST'])) {
        assert.ok(ledgerByName.has(le.LEDGERNAME), `Missing ledger master: ${le.LEDGERNAME}`);
        sum += Number(le.AMOUNT) || 0;
      }
      for (const le of toArray(v['ALLLEDGERENTRIES.LIST'])) {
        assert.ok(ledgerByName.has(le.LEDGERNAME), `Missing ledger master: ${le.LEDGERNAME}`);
        sum += Number(le.AMOUNT) || 0;
      }
      for (const inv of toArray(v['ALLINVENTORYENTRIES.LIST'])) {
        assert.ok(inv['BATCHALLOCATIONS.LIST'], 'Inventory line must have BATCHALLOCATIONS.LIST');
        assert.ok(inv['ACCOUNTINGALLOCATIONS.LIST'], 'Inventory line must have ACCOUNTINGALLOCATIONS.LIST');
        const stock = stockByName.get(inv.STOCKITEMNAME);
        assert.ok(stock, `Missing StockItem master: ${inv.STOCKITEMNAME}`);
        assert.ok(String(inv.ACTUALQTY).endsWith(` ${stock.BASEUNITS}`), `Unit mismatch on ${inv.STOCKITEMNAME}: ${inv.ACTUALQTY} vs ${stock.BASEUNITS}`);
        const aa = inv['ACCOUNTINGALLOCATIONS.LIST'];
        assert.ok(ledgerByName.has(aa.LEDGERNAME), `Missing accounting allocation ledger: ${aa.LEDGERNAME}`);
        sum += Number(aa.AMOUNT) || 0;
      }
      assert.ok(Math.abs(sum) <= 0.01, `Unbalanced voucher ${v.VOUCHERNUMBER}: sum=${sum.toFixed(2)}`);
    }

    // Inter-state Purchase #102 MUST use IGST (180), have REFERENCE = MNR/2078, and Bill Allocation NAME = PUR-102
    const pur102 = vouchers.find((v) => v.VOUCHERNUMBER === 'PUR-102');
    assert.equal(pur102.REFERENCE, 'MNR/2078', 'Purchase REFERENCE must populate supplier invoice #');
    const purLedgers = toArray(pur102['LEDGERENTRIES.LIST']);
    assert.ok(purLedgers.some((l) => l.LEDGERNAME === 'IGST' && Math.abs(Number(l.AMOUNT)) === 180), 'Inter-state purchase must post IGST ₹180');
    assert.equal(purLedgers.some((l) => l.LEDGERNAME === 'CGST' || l.LEDGERNAME === 'SGST'), false, 'Inter-state purchase must NOT post CGST/SGST');
    const partyEntry = purLedgers.find((l) => l.ISPARTYLEDGER === 'Yes');
    assert.equal(partyEntry['BILLALLOCATIONS.LIST'].NAME, 'PUR-102', 'BILLALLOCATIONS must use real bill number');

    // Bank Receipt #103 MUST post to YES BANK C A (never Cheque!) and Agst Ref INV-101
    const rec103 = vouchers.find((v) => v.VOUCHERNUMBER === 'REC-103');
    const recLedgers = toArray(rec103['ALLLEDGERENTRIES.LIST']);
    assert.ok(recLedgers.some((l) => l.LEDGERNAME === 'YES BANK C A'), 'Receipt must post to YES BANK C A');
    assert.equal(recLedgers.some((l) => l.LEDGERNAME === 'Cheque'), false, 'Receipt must NOT post to Cheque');
    assert.equal(recLedgers.find((l) => l.ISPARTYLEDGER === 'Yes')['BILLALLOCATIONS.LIST'].BILLTYPE, 'Agst Ref');

    console.log('[TallyParity] ALL 11 TallyPrime forensic assertions PASSED (2-file split, balanced Dr=Cr, GST tags, IGST, Cash/Bank, units, error log)!');
  } finally {
    await closeActiveDatabaseAsync();
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dbPath), false, 'Temp DB must delete cleanly with zero Windows EBUSY lock');
  }
});
