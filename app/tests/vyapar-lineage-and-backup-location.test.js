'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const { VypMigrationService } = require('../dist-electron/electron/services/vyp-migration.service');
const { PartyRepository } = require('../dist-electron/electron/db/repositories/party.repo');
const { UtilitiesRepository } = require('../dist-electron/electron/db/repositories/utilities.repo');
const { BackupVaultService } = require('../dist-electron/electron/services/backup-vault.service');
const {
  SQLiteConnection,
  openDatabase,
  closeActiveDatabase,
  getDatabaseConnection,
} = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');

function createSyntheticVyaparDb(vypPath) {
  const db = new Database(vypPath);
  db.exec(`
    CREATE TABLE kb_firms (
      firm_id INTEGER PRIMARY KEY, firm_name TEXT, firm_phone TEXT, firm_email TEXT,
      firm_address TEXT, firm_pincode TEXT, firm_state TEXT, firm_gstin_number TEXT
    );
    INSERT INTO kb_firms VALUES (1, 'LINEAGE TEST STORE', '9448755660', 'shop@example.com', '10 Main Road', '591309', 'Karnataka', '29AKTPD1198F1ZT');

    CREATE TABLE kb_party_groups (party_group_id INTEGER PRIMARY KEY, party_group_name TEXT);
    INSERT INTO kb_party_groups VALUES (1, 'General'), (2, 'B2C SALE'), (3, 'PURCHAGE'), (4, 'B2B SALE');

    CREATE TABLE kb_names (
      name_id INTEGER PRIMARY KEY, full_name TEXT, phone_number TEXT, email TEXT,
      amount REAL, name_gstin_number TEXT, name_state TEXT, address TEXT, pincode TEXT,
      name_type INTEGER, name_group_id INTEGER, name_is_active INTEGER
    );
    INSERT INTO kb_names VALUES
      (1, 'ELECTRIC BILL', '', '', 0, '', 'Karnataka', '', '', 2, 1, 1),
      (2, 'Petrol', '', '', 0, '', 'Karnataka', '', '', 2, 1, 1),
      (10, 'Ramesh Retail', '9900112233', '', 500, '', 'Karnataka', 'Market St', '591309', 1, 2, 1),
      (11, 'Kesti Wholesale', '9900112244', '', -1000, '29AABCK1234F1Z5', 'Karnataka', 'Depot Rd', '591309', 2, 3, 1),
      (12, 'B2B Corp', '9900112255', '', 0, '29AABCB1234F1Z5', 'Karnataka', 'Tech Park', '560001', 1, 4, 1);

    CREATE TABLE kb_item_units (unit_id INTEGER PRIMARY KEY, unit_name TEXT, unit_short_name TEXT);
    INSERT INTO kb_item_units VALUES (22, 'Pieces', 'Pcs.');

    CREATE TABLE kb_tax_code (tax_code_id INTEGER PRIMARY KEY, tax_code_name TEXT, tax_rate REAL, tax_code_type INTEGER, tax_rate_type INTEGER);
    INSERT INTO kb_tax_code VALUES (16, 'GST@5%', 5, 1, 1);

    CREATE TABLE kb_items (
      item_id INTEGER PRIMARY KEY, item_name TEXT, item_type INTEGER, item_code TEXT,
      item_hsn_sac_code TEXT, item_sale_unit_price REAL, item_purchase_unit_price REAL,
      item_stock_quantity REAL, item_stock_value REAL, base_unit_id INTEGER, item_tax_id INTEGER,
      item_mrp REAL, item_is_active INTEGER
    );
    INSERT INTO kb_items VALUES
      (100, 'Batch Medicine', 1, 'MED1', '3004', 95, 70, 20, 1400, 22, 16, 100, 1),
      (101, 'MRP Soap', 1, 'SOAP1', '3401', 38, 30, 50, 1500, 22, 16, 40, 1);

    CREATE TABLE kb_item_stock_tracking (
      ist_id INTEGER PRIMARY KEY, ist_batch_number TEXT, ist_serial_number TEXT,
      ist_mrp REAL, ist_expiry_date TEXT, ist_manufacturing_date TEXT, ist_size TEXT,
      ist_item_id INTEGER, ist_current_quantity REAL, ist_opening_quantity REAL, ist_type INTEGER
    );
    INSERT INTO kb_item_stock_tracking VALUES
      (1, 'BATCH-A1', '', 100, '2027-08-31', '2026-01-01', '', 100, 12, 12, 0),
      (2, '', '', 40, NULL, NULL, '', 101, 50, 50, 0);

    CREATE TABLE terms_and_conditions (tnc_id INTEGER PRIMARY KEY, header TEXT, description TEXT, is_active INTEGER);
    INSERT INTO terms_and_conditions VALUES (1, 'Sale Invoice', 'Custom Vyapar Terms: No Refund.', 1);

    CREATE TABLE tnc_txn_type_mapping (id INTEGER PRIMARY KEY, tnc_id INTEGER, txn_type INTEGER, is_default INTEGER);
    INSERT INTO tnc_txn_type_mapping VALUES (1, 1, 1, 1);

    CREATE TABLE kb_transactions (
      txn_id INTEGER PRIMARY KEY, txn_date_created TEXT, txn_date_modified TEXT,
      txn_name_id INTEGER, txn_category_id INTEGER, txn_firm_id INTEGER,
      txn_cash_amount REAL, txn_balance_amount REAL, txn_total_amount REAL,
      txn_type INTEGER, txn_sub_type INTEGER, txn_date TEXT, txn_ref_number_char TEXT,
      txn_status INTEGER, txn_payment_status INTEGER, txn_place_of_supply TEXT,
      txn_tax_amount REAL, tnc_id INTEGER
    );
    INSERT INTO kb_transactions VALUES
      (500, '2026-12-01 10:00:00', '2026-12-01 10:00:00', 10, NULL, 1, 1000, 0, 1000, 1, 1, '2026-12-01', 'INV-1', 1, 3, 'Karnataka', 47.62, 1),
      (501, '2026-12-02 10:00:00', '2026-12-02 10:00:00', NULL, 1, 1, 500, 0, 500, 7, 1, '2026-12-02', 'EXP-1', 1, 3, 'Karnataka', 0, NULL),
      (502, '2026-12-03 10:00:00', '2026-12-03 10:00:00', NULL, 2, 1, 300, 0, 300, 7, 1, '2026-12-03', 'EXP-2', 1, 3, 'Karnataka', 0, NULL);

    CREATE TABLE kb_lineitems (
      lineitem_id INTEGER PRIMARY KEY, lineitem_txn_id INTEGER, item_id INTEGER,
      item_name TEXT, quantity REAL, priceperunit REAL, total_amount REAL,
      lineitem_tax_amount REAL, lineitem_unit_id INTEGER, lineitem_tax_id INTEGER,
      lineitem_mrp REAL
    );
    INSERT INTO kb_lineitems VALUES
      (900, 500, 100, 'Batch Medicine', 10, 95.24, 1000, 47.62, 22, 16, 100);

    CREATE TABLE recycle_bin (
      id INTEGER PRIMARY KEY, txn_deleted_date TEXT, txn_firm_id INTEGER,
      txn_data_json TEXT, txn_type INTEGER, txn_date TEXT, status INTEGER
    );
    INSERT INTO recycle_bin VALUES (
      1, '2026-12-05 11:00:00', 1,
      '${JSON.stringify({
        kb_transaction: {
          txn_date_created: '2026-12-05 10:00:00',
          txn_name_id: 10,
          txn_cash_amount: 999,
          txn_balance_amount: 0,
          txn_type: 1,
          txn_date: '2026-12-05 00:00:00',
          txn_ref_number_char: 'DEL-99',
        },
        kb_lineitems: [{ item_id: 100, item_name: 'Batch Medicine', quantity: 1, priceperunit: 999, total_amount: 999, lineitem_tax_amount: 0, lineitem_unit_id: 22, lineitem_tax_id: 16 }],
      })}',
      1, '2026-12-05 00:00:00', 1
    );
  `);
  db.close();
}

test('Vyapar lineage fixes: party groups, expense categories (no party pollution), batches, line HSN, T&C, and isolated recycle_bin', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-lineage-test-'));
  const vypPath = path.join(tmpDir, 'source.vyp');
  const targetDbPath = path.join(tmpDir, 'target.sqlite');
  let conn = null;
  try {
    createSyntheticVyaparDb(vypPath);
    conn = await SQLiteConnection.open(targetDbPath);
    new MigrationRunner(conn).runMigrations();

    const res = await VypMigrationService.migrateVypDatabase(
      {
        vypFilePath: vypPath,
        targetCompanyName: 'LINEAGE TEST STORE',
        conflictMode: 'clean_company',
        historicalMode: 'full_history',
      },
      undefined,
      conn
    );
    assert.equal(res.success, true, res.error || 'Import should succeed');

    // 1. Party groups remapped accurately (NOT all stuck at 1)
    const groupRows = conn.prepare('SELECT n.full_name, g.group_name FROM kb_names n JOIN kb_party_groups g ON g.group_id = n.party_group_id WHERE n.name_id IN (10,11,12) ORDER BY n.name_id').all();
    assert.deepEqual(
      groupRows.map((r) => [r.full_name, r.group_name]),
      [
        ['Ramesh Retail', 'B2C SALE'],
        ['Kesti Wholesale', 'PURCHAGE'],
        ['B2B Corp', 'B2B SALE'],
      ]
    );

    // 2. Expense categories mapped via txn_category_id & zero expense heads polluting Parties Directory
    const expRows = conn.prepare(`
      SELECT t.txn_ref_number_char, ec.category_name
      FROM kb_transactions t
      JOIN kb_expense_categories ec ON ec.category_id = t.expense_category_id
      WHERE t.txn_type = 7 AND COALESCE(t.is_deleted, 0) = 0
      ORDER BY t.txn_ref_number_char
    `).all();
    assert.deepEqual(
      expRows.map((r) => [r.txn_ref_number_char, r.category_name]),
      [
        ['EXP-1', 'ELECTRIC BILL'],
        ['EXP-2', 'Petrol'],
      ]
    );
    const visibleParties = new PartyRepository(conn).listParties();
    const visibleNames = visibleParties.map((p) => p.full_name);
    assert.equal(visibleNames.includes('ELECTRIC BILL'), false, 'ELECTRIC BILL must not pollute Parties Directory');
    assert.equal(visibleNames.includes('Petrol'), false, 'Petrol must not pollute Parties Directory');
    assert.equal(visibleNames.includes('Ramesh Retail'), true);

    // 3. Batch/Expiry migrated to live kb_item_batches & track_batch = 1 only for real batch/expiry lots
    const batches = conn.prepare('SELECT item_id, batch_number, expiry_date, mrp, available_qty FROM kb_item_batches ORDER BY item_id').all();
    assert.ok(batches.length >= 2, 'Both batch and MRP tracking rows must populate kb_item_batches');
    const medBatch = batches.find((b) => b.batch_number === 'BATCH-A1');
    assert.ok(medBatch && medBatch.expiry_date === '2027-08-31' && Number(medBatch.available_qty) === 12);
    assert.equal(conn.prepare('SELECT track_batch FROM kb_items WHERE item_id = 100').get().track_batch, 1);
    assert.equal(conn.prepare('SELECT track_batch FROM kb_items WHERE item_id = 101').get().track_batch, 0);

    // 4. lineitem_hsn_sac_code backfilled
    assert.equal(conn.prepare('SELECT lineitem_hsn_sac_code FROM kb_lineitems WHERE lineitem_id = 900').get().lineitem_hsn_sac_code, '3004');

    // 5. terms_and_conditions seeded into txn_terms & vyp_default_terms
    assert.equal(conn.prepare('SELECT txn_terms FROM kb_transactions WHERE txn_id = 500').get().txn_terms, 'Custom Vyapar Terms: No Refund.');
    assert.equal(conn.prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'vyp_default_terms'").get().setting_value, 'Custom Vyapar Terms: No Refund.');

    // 6. recycle_bin strictly isolated (txn_status = 4, is_deleted = 1)
    const activeSalesSum = conn.prepare('SELECT ROUND(SUM(txn_total_amount), 2) AS s FROM kb_transactions WHERE txn_type = 1 AND COALESCE(txn_status,1)!=4 AND COALESCE(is_deleted,0)=0').get().s;
    assert.equal(activeSalesSum, 1000, 'Deleted recycle_bin bill (999) must NEVER leak into active Sales!');
    const rb = new UtilitiesRepository(conn).getRecycleBin();
    assert.ok(rb.transactions.some((t) => t.invoice_number === 'DEL-99'), 'Deleted bill must appear in Utilities -> Recycle Bin');
    assert.equal(rb.parties.some((p) => p.name === 'ELECTRIC BILL'), false, 'Pure expense heads must not pollute Recycle Bin parties');

    // 7. 0 foreign key violations
    assert.equal(conn.prepare('PRAGMA foreign_key_check').all().length, 0);

    // 8. Verify & Heal idempotency pass
    conn.prepare("UPDATE kb_lineitems SET lineitem_hsn_sac_code = '' WHERE lineitem_id = 900").run();
    conn.exec('DELETE FROM kb_item_batches;');
    conn.prepare("INSERT INTO kb_bank_accounts (account_display_name, account_type, opening_balance, current_balance, is_active) VALUES ('Cheque', 1, 0, 0, 1)").run();
    const heal = new UtilitiesRepository(conn).autoFixDataIssues();
    assert.ok(heal.fixed_hsn >= 1, 'autoFixDataIssues must backfill blank lineitem HSN');
    assert.ok(heal.synced_batches >= 1, 'autoFixDataIssues must sync kb_item_stock_tracking -> kb_item_batches');
    assert.ok(heal.cleaned_cheque_stubs >= 1, 'autoFixDataIssues must remove zero-balance empty Cheque stub');
  } finally {
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Custom backup directory (path with spaces), BGS round-trip & unwritable fallback + Export toast fix', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-bakloc-test-'));
  const defaultDir = path.join(tmpDir, 'default backups');
  const customDir = path.join(tmpDir, 'Custom Drive Backups Folder');
  const dbPath = path.join(tmpDir, 'active.sqlite');
  fs.mkdirSync(defaultDir, { recursive: true });
  try {
    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();
    conn.prepare("INSERT INTO kb_firms (firm_name, firm_gstin_number) VALUES ('TEST BACKUP CO', '29AKTPD1198F1ZT')").run();

    const fakeManager = {
      getActiveCompany: () => ({ id: 'C1', companyUuid: 'uuid-1', name: 'TEST BACKUP CO', gstin: '29AKTPD1198F1ZT', dbPath }),
      getBackupsDir: () => customDir,
      getDefaultBackupsDir: () => defaultDir,
      getCustomBackupsDir: () => customDir,
      listCompanies: () => [{ id: 'C1', companyUuid: 'uuid-1', name: 'TEST BACKUP CO', gstin: '29AKTPD1198F1ZT', dbPath }],
      switchCompany: async () => {},
      syncImportedCompanyProfile: () => {},
      markCompanyCloudBackedUp: () => {},
    };

    const meta = await BackupVaultService.createEncryptedBackup(
      { passphrase: 'TestPassword123', format: 'bgs', customDestDir: customDir, notes: 'Custom Folder Test' },
      fakeManager
    );
    assert.ok(meta.filePath.startsWith(customDir), 'Backup must be saved inside custom directory with spaces');
    assert.ok(fs.existsSync(meta.filePath), 'Backup file must exist on disk');
    assert.ok(fs.existsSync(path.join(customDir, 'backups_manifest.json')), 'Manifest must exist in custom directory');

    const verify = BackupVaultService.verifyBackupIntegrity(meta.id, fakeManager, 'TestPassword123');
    assert.equal(verify.valid, true, 'Encrypted backup integrity check must pass');

    // Scheduled backup to a non-existent drive falls back safely to defaultDir (no crash!)
    const missingDriveDir = 'Z:\\__NON_EXISTENT_BGS_DRIVE__\\backups';
    const fallbackMeta = await BackupVaultService.createEncryptedBackup(
      { passphrase: 'bgs-auto-local-vault', format: 'bgs', customDestDir: missingDriveDir, notes: 'Scheduled Auto Backup (DAILY)' },
      fakeManager
    );
    assert.ok(
      fallbackMeta.filePath.startsWith(defaultDir),
      `Scheduled backup on missing drive must fall back safely to defaultDir, got ${fallbackMeta.filePath}`
    );

    // Static check: [object Object] toast bug permanently fixed in UtilitiesImportersWorkspace.tsx
    const utilUi = fs.readFileSync(path.join(__dirname, '..', 'src', 'features', 'utilities', 'UtilitiesImportersWorkspace.tsx'), 'utf8');
    assert.ok(utilUi.includes('res.backupPath'), 'Export SQLite toast must display res.backupPath');
    assert.equal(utilUi.includes('Saved SQLite snapshot backup to: ${pathRes}'), false, 'Must not interpolate raw IPC result object');
    assert.ok(utilUi.includes('saveBackupAsDialog'));
    assert.ok(utilUi.includes('chooseBackupDirectory'));
  } finally {
    closeActiveDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
