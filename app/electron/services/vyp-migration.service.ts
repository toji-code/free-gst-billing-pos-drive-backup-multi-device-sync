import fs from 'fs';
import path from 'path';
import { CompanyManager } from '../main/company-manager';
import { getDatabaseConnection, SQLiteConnection } from '../db/connection';
import { VypReconciler } from '../db/migration-vyp/vyp-reconciler';
import { withResolvedVyaparSqlite } from '../db/migration-vyp/vyb-archive';
import { applyWarehouseStockDelta, getPrimaryStoreId, reconcileAllWarehouseStock } from '../db/repositories/stock-sync';
import { resyncVoucherSequencesFromTransactions } from '../db/repositories/voucher-number';
import { ActivityLoggerService } from './activity-logger.service';
import { CompanyProfile } from '../../src/types/company';
import {
  VypImportOptions,
  VypImportResult,
  VypPreviewSummary,
} from '../../src/types/migration';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Database = require('better-sqlite3');

export type VypProgressCallback = (stage: string, percent: number, detail?: string) => void;

function getAll(db: any, query: string): any[] {
  try {
    return db.prepare(query).all();
  } catch {
    return [];
  }
}

function getScalar(db: any, query: string, field = 'val'): number {
  try {
    const obj = db.prepare(query).get() as any;
    return obj ? Number(obj[field]) || 0 : 0;
  } catch {
    return 0;
  }
}

function tableExists(db: any, tableName: string): boolean {
  try {
    const row = db
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`)
      .get(tableName);
    return Boolean(row);
  } catch {
    return false;
  }
}

function getTableColumns(db: any, tableName: string): Set<string> {
  if (!tableExists(db, tableName)) return new Set<string>();
  const cols = new Set<string>();
  try {
    const rows = db.prepare(`PRAGMA table_info("${tableName.replace(/"/g, '""')}")`).all() as any[];
    for (const obj of rows) {
      if (obj?.name) cols.add(String(obj.name).toLowerCase());
    }
  } catch {
    // ignore
  }
  return cols;
}

function normalizeDateStr(val: any): string {
  if (!val) return new Date().toISOString().split('T')[0];
  const s = String(val).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s;
}

function secondsToHms(totalSeconds: number): string {
  const clamped = Math.max(0, Math.min(86399, Math.floor(totalSeconds)));
  const hh = String(Math.floor(clamped / 3600)).padStart(2, '0');
  const mm = String(Math.floor((clamped % 3600) / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function normalizeSqliteUtcIso(val: any): string | null {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  // Already has explicit timezone offset or Z — never double-convert
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) return s;
  // Bare SQLite CURRENT_TIMESTAMP ("YYYY-MM-DD HH:MM:SS" or "YYYY-MM-DDTHH:MM:SS") is UTC
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
    return `${s.replace(' ', 'T')}Z`;
  }
  return s;
}

function localYmdHmsToUtcIso(dateOnly: string, secsSinceMidnight: number): string | null {
  const m = dateOnly.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const clamped = Math.max(0, Math.min(86399, Math.floor(secsSinceMidnight)));
  const hh = Math.floor(clamped / 3600);
  const mm = Math.floor((clamped % 3600) / 60);
  const ss = clamped % 60;
  const local = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hh, mm, ss);
  if (Number.isNaN(local.getTime())) return null;
  return local.toISOString();
}

function resolveBillDateTime(txnDate: any, txnTime: any, txnDateCreated: any): { dateOnly: string; dateTime: string } {
  const dateOnly = normalizeDateStr(txnDate || txnDateCreated);
  const rawTime = Number(txnTime);

  if (Number.isFinite(rawTime) && rawTime > 0) {
    // Seconds since midnight (local wall time) -> store as proper UTC ISO with Z
    if (rawTime < 86400) {
      const iso = localYmdHmsToUtcIso(dateOnly, rawTime);
      if (iso) return { dateOnly, dateTime: iso };
    }
    // Milliseconds since midnight (local wall time)
    if (rawTime < 86400000) {
      const iso = localYmdHmsToUtcIso(dateOnly, rawTime / 1000);
      if (iso) return { dateOnly, dateTime: iso };
    }
    // Unix epoch seconds or milliseconds
    const epochMs = rawTime < 1e12 ? rawTime * 1000 : rawTime;
    const d = new Date(epochMs);
    if (!Number.isNaN(d.getTime())) {
      return { dateOnly, dateTime: d.toISOString() };
    }
  }

  // Fallback to txn_date_created (Vyapar stores SQLite CURRENT_TIMESTAMP in UTC without 'Z')
  const normalizedCreated = normalizeSqliteUtcIso(txnDateCreated);
  if (normalizedCreated) {
    const timeMatch = normalizedCreated.match(/[T ](\d{2}:\d{2}:\d{2})/);
    if (timeMatch && timeMatch[1] !== '00:00:00') {
      return { dateOnly, dateTime: normalizedCreated };
    }
  }

  // Midnight local fallback stored explicitly as UTC ISO
  return { dateOnly, dateTime: localYmdHmsToUtcIso(dateOnly, 0) || `${dateOnly}T00:00:00.000Z` };
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeStateKey(s: any): string {
  return String(s || '')
    .toLowerCase()
    .replace(/^\d{1,2}\s*[-–]\s*/, '')
    .trim();
}

function firstDefined(...values: any[]): any {
  for (const v of values) {
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
}

/**
 * Fast post-import reconciliation pass:
 * - Reconciles transaction payment status flags (1=Unpaid, 2=Partial, 3=Paid) using voucher balances and linked payments.
 * - Preserves exact source party balances (kb_names.amount) and runs ANALYZE for instant query plans.
 */
function reconcileAllAfterImport(targetConn: SQLiteConnection): void {
  try {
    // Derive payment status cleanly from txn_cash_amount / txn_balance_amount / txn_total_amount
    // when status is missing/invalid (keep cancelled = 4 untouched).
    targetConn.exec(`
      UPDATE kb_transactions
      SET txn_status = CASE
        WHEN txn_status = 4 THEN 4
        WHEN txn_type IN (1, 2) AND txn_balance_amount <= 0.01 AND txn_total_amount > 0 THEN 3
        WHEN txn_type IN (1, 2) AND txn_cash_amount > 0.01 AND txn_balance_amount > 0.01 THEN 2
        WHEN txn_type IN (1, 2) AND txn_cash_amount <= 0.01 AND txn_balance_amount > 0.01 THEN 1
        ELSE COALESCE(txn_status, 3)
      END
      WHERE txn_status IS NULL OR txn_status NOT IN (1, 2, 3, 4);
    `);
  } catch {
    // non-fatal
  }

  try {
    resyncVoucherSequencesFromTransactions(targetConn);
  } catch {
    // non-fatal
  }

  try {
    targetConn.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // non-fatal
  }

  try {
    targetConn.exec('ANALYZE;');
  } catch {
    // non-fatal
  }
}

export class VypMigrationService {
  /**
   * Opens any .vyb (ZIP-wrapped), .zip, .vyp, or .sqlite Vyapar backup in strict READ-ONLY mode.
   * Archives are stream-extracted to a unique os.tmpdir() folder and deleted inside a finally block.
   * Never opens a write lock or mutates the source file on disk.
   */
  public static async inspectVypFile(
    vypFilePath: string,
    onProgress?: VypProgressCallback
  ): Promise<VypPreviewSummary> {
    const fileName = path.basename(vypFilePath || 'Unknown');
    const emptySummary = (error: string, fileSizeBytes = 0): VypPreviewSummary => ({
      fileName,
      fileSizeBytes,
      companyName: '',
      gstin: '',
      state: '',
      phone: '',
      address: '',
      financialYear: '',
      totalParties: 0,
      totalCustomers: 0,
      totalSuppliers: 0,
      totalItems: 0,
      totalTransactions: 0,
      totalInvoices: 0,
      totalBankAccounts: 0,
      totalLoanAccounts: 0,
      totalCheques: 0,
      totalWarehouses: 0,
      totalCategories: 0,
      netReceivableBalance: 0,
      netPayableBalance: 0,
      totalStockQuantity: 0,
      totalStockValue: 0,
      totalSettings: 0,
      isValidVyp: false,
      error,
    });

    if (!vypFilePath || !fs.existsSync(vypFilePath)) {
      return emptySummary(`File does not exist: ${vypFilePath}`);
    }

    let originalFileSizeBytes = 0;
    try {
      originalFileSizeBytes = fs.statSync(vypFilePath).size;
    } catch {
      return emptySummary(`Unable to access file: ${vypFilePath}`);
    }

    try {
      return await withResolvedVyaparSqlite(
        vypFilePath,
        async (resolved) => {
          onProgress?.('inspecting', 30, 'Opening SQLite database read-only...');
          const db = new Database(resolved.sqlitePath, { readonly: true, fileMustExist: true });

          try {
            let companyName = 'Migrated Company';
            let gstin = '';
            let state = '';
            let phone = '';
            let address = '';

            if (tableExists(db, 'kb_firms')) {
              const firmCols = getTableColumns(db, 'kb_firms');
              const selName = firmCols.has('firm_name') ? 'firm_name' : "'' AS firm_name";
              const selGstin = firmCols.has('firm_gstin_number') ? 'firm_gstin_number' : "'' AS firm_gstin_number";
              const selState = firmCols.has('firm_state') ? 'firm_state' : "'' AS firm_state";
              const selPhone = firmCols.has('firm_phone') ? 'firm_phone' : "'' AS firm_phone";
              const selAddr = firmCols.has('firm_address') ? 'firm_address' : "'' AS firm_address";
              const firmRows = getAll(db, `SELECT ${selName}, ${selGstin}, ${selState}, ${selPhone}, ${selAddr} FROM kb_firms LIMIT 1`);
              if (firmRows.length > 0) {
                const f = firmRows[0];
                companyName = (f.firm_name as string) || companyName;
                gstin = (f.firm_gstin_number as string) || '';
                state = (f.firm_state as string) || '';
                phone = (f.firm_phone as string) || '';
                address = (f.firm_address as string) || '';
              }
            }

            let totalParties = 0;
            let totalCustomers = 0;
            let totalSuppliers = 0;
            let netReceivableBalance = 0;
            let netPayableBalance = 0;

            if (tableExists(db, 'kb_names')) {
              const nameCols = getTableColumns(db, 'kb_names');
              const selType = nameCols.has('name_type') ? 'name_type' : '1 AS name_type';
              const selAmt = nameCols.has('amount') ? 'amount' : '0 AS amount';
              const selActive = nameCols.has('name_is_active') ? 'name_is_active' : '1 AS name_is_active';
              const partyRows = getAll(db, `SELECT ${selType}, ${selAmt}, ${selActive} FROM kb_names`);
              for (const row of partyRows) {
                if (row.name_is_active === 0) continue;
                totalParties++;
                const bal = Number(row.amount) || 0;
                if (row.name_type === 2) {
                  totalSuppliers++;
                  if (bal < 0) netPayableBalance += Math.abs(bal);
                  else if (bal > 0) netReceivableBalance += bal;
                } else {
                  totalCustomers++;
                  if (bal >= 0) netReceivableBalance += bal;
                  else netPayableBalance += Math.abs(bal);
                }
              }
            }

            const itemCols = getTableColumns(db, 'kb_items');
            const totalItems = tableExists(db, 'kb_items')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_items', 'val')
              : 0;
            const totalStockQuantity =
              tableExists(db, 'kb_items') && itemCols.has('item_stock_quantity')
                ? getScalar(db, 'SELECT COALESCE(SUM(item_stock_quantity), 0) as val FROM kb_items', 'val')
                : 0;
            const totalStockValue =
              tableExists(db, 'kb_items') && itemCols.has('item_stock_value')
                ? getScalar(db, 'SELECT COALESCE(SUM(item_stock_value), 0) as val FROM kb_items', 'val')
                : 0;

            let totalTransactions = 0;
            let totalInvoices = 0;
            if (tableExists(db, 'kb_transactions')) {
              const txnCols = getTableColumns(db, 'kb_transactions');
              if (txnCols.has('txn_type')) {
                const txnCounts = getAll(db, 'SELECT COUNT(*) as cnt, txn_type FROM kb_transactions GROUP BY txn_type');
                for (const row of txnCounts) {
                  const c = Number(row.cnt) || 0;
                  totalTransactions += c;
                  if (Number(row.txn_type) === 1) totalInvoices += c;
                }
              } else {
                totalTransactions = getScalar(db, 'SELECT COUNT(*) as val FROM kb_transactions', 'val');
              }
            }

            const rawBankCount = tableExists(db, 'kb_bank_accounts')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_bank_accounts', 'val')
              : 0;
            const ptCount = tableExists(db, 'kb_paymentTypes')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_paymentTypes', 'val')
              : 0;
            const totalBankAccounts = rawBankCount > 0 ? rawBankCount : ptCount;

            const totalLoanAccounts = tableExists(db, 'kb_loan_accounts')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_loan_accounts', 'val')
              : 0;
            const totalCheques = tableExists(db, 'kb_cheques')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_cheques', 'val')
              : 0;
            const totalWarehouses = tableExists(db, 'stores')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM stores', 'val')
              : 0;
            const totalCategories = tableExists(db, 'kb_item_categories')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_item_categories', 'val')
              : 0;
            const totalSettings = tableExists(db, 'kb_settings')
              ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_settings', 'val')
              : 0;

            onProgress?.('inspecting', 100, 'Inspection complete');

            return {
              fileName,
              fileSizeBytes: resolved.sqliteFileSizeBytes,
              companyName,
              gstin,
              state,
              phone,
              address,
              financialYear: `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
              totalParties,
              totalCustomers,
              totalSuppliers,
              totalItems,
              totalTransactions,
              totalInvoices,
              totalBankAccounts,
              totalLoanAccounts,
              totalCheques,
              totalWarehouses,
              totalCategories,
              netReceivableBalance: Math.round(netReceivableBalance * 100) / 100,
              netPayableBalance: Math.round(netPayableBalance * 100) / 100,
              totalStockQuantity: Math.round(totalStockQuantity * 1000) / 1000,
              totalStockValue: Math.round(totalStockValue * 100) / 100,
              totalSettings,
              isValidVyp: true,
            };
          } finally {
            db.close();
          }
        },
        onProgress
      );
    } catch (err: any) {
      return emptySummary(
        err?.message || 'Failed to inspect Vyapar backup file.',
        originalFileSizeBytes
      );
    }
  }

  /**
   * Executes an atomic SQLite migration from a read-only .vyb (ZIP), .zip, or .vyp/.sqlite file
   * into either a fresh company database OR the active SQLite database.
   */
  public static async migrateVypDatabase(
    options: VypImportOptions,
    companyManager?: CompanyManager,
    explicitTargetConn?: SQLiteConnection,
    onProgress?: VypProgressCallback
  ): Promise<VypImportResult> {
    const {
      vypFilePath,
      targetCompanyName,
      conflictMode = 'clean_company',
      historicalMode = 'full_history',
      selections = {
        companyProfile: true,
        parties: true,
        items: true,
        accounts: true,
        historicalTransactions: true,
      },
    } = options;

    let createdCompanyId = '';
    let createdCompanyUuid = '';
    let createdCompanyName = targetCompanyName || 'Migrated Company';

    const stats = {
      parties: 0,
      items: 0,
      units: 0,
      transactions: 0,
      lineitems: 0,
      payments: 0,
      bankAccounts: 0,
      settings: 0,
      loans: 0,
      cheques: 0,
      categories: 0,
      warehouses: 0,
      skippedCount: 0,
      updatedCount: 0,
    };

    const failResult = (message: string): VypImportResult => ({
      success: false,
      companyId: createdCompanyId,
      companyName: createdCompanyName,
      importedStats: stats,
      reconciliation: {
        overallPassed: false,
        audits: {
          partyBalance: { name: 'Party Balance', passed: false, sourceValue: 0, targetValue: 0, message },
          stockQuantity: { name: 'Stock Qty', passed: false, sourceValue: 0, targetValue: 0, message },
          stockValuation: { name: 'Stock Valuation', passed: false, sourceValue: 0, targetValue: 0, message },
          transactionTurnover: { name: 'Turnover', passed: false, sourceValue: 0, targetValue: 0, message },
          sequenceContinuity: { name: 'Sequence', passed: false, sourceValue: 0, targetValue: 0, message },
        },
      },
      error: message,
    });

    if (!vypFilePath || !fs.existsSync(vypFilePath)) {
      return failResult(`Source Vyapar backup file not found at: ${vypFilePath}`);
    }

    try {
      return await withResolvedVyaparSqlite(
        vypFilePath,
        async (resolved) => {
          onProgress?.('loading', 18, 'Opening source SQLite database read-only (disk-backed)...');
          const sourceDb = new Database(resolved.sqlitePath, { readonly: true, fileMustExist: true });

          try {
            const firmRows = tableExists(sourceDb, 'kb_firms')
              ? getAll(sourceDb, 'SELECT * FROM kb_firms LIMIT 1')
              : [];
            const sourceFirm = firmRows[0] || {};
            const firmProfile: CompanyProfile = {
              firm_name: targetCompanyName || sourceFirm.firm_name || 'Imported Company',
              firm_gstin_number: sourceFirm.firm_gstin_number || undefined,
              firm_state: sourceFirm.firm_state || '29-Karnataka',
              firm_phone: sourceFirm.firm_phone || undefined,
              firm_email: sourceFirm.firm_email || undefined,
              firm_address: sourceFirm.firm_address || undefined,
              firm_invoice_prefix: sourceFirm.firm_invoice_prefix || 'INV',
              firm_invoice_number: Number(sourceFirm.firm_invoice_number) || 0,
              firm_tax_invoice_prefix: sourceFirm.firm_tax_invoice_prefix || 'TAX',
              firm_business_type: Number(sourceFirm.firm_business_type) || 1,
              firm_business_category: sourceFirm.firm_business_category || undefined,
              firm_pincode: sourceFirm.firm_pincode || undefined,
            };

            let targetConn: SQLiteConnection;
            if (explicitTargetConn) {
              targetConn = explicitTargetConn;
              createdCompanyId = 'explicit-target';
              createdCompanyName = firmProfile.firm_name;
            } else if (conflictMode === 'clean_company' && companyManager) {
              const companyMeta = await companyManager.createCompany(firmProfile);
              createdCompanyId = companyMeta.id;
              createdCompanyUuid = companyMeta.companyUuid || '';
              createdCompanyName = companyMeta.name;
              targetConn = getDatabaseConnection();
            } else {
              targetConn = getDatabaseConnection();
              const activeMeta = companyManager?.getActiveCompany();
              createdCompanyId = activeMeta?.id || 'active-company';
              createdCompanyUuid = activeMeta?.companyUuid || '';
              createdCompanyName = activeMeta?.name || firmProfile.firm_name;
            }

            const isCleanCompany = conflictMode === 'clean_company';
            const partyIdMap = new Map<number, number>();
            const itemIdMap = new Map<number, number>();
            const itemNameBySrcId = new Map<number, string>();
            const storeIdMap = new Map<number, number>();
            const unitIdMap = new Map<number, number>();
            const categoryIdMap = new Map<number, number>();
            const taxIdMap = new Map<number, number>();
            const bankIdMap = new Map<number, number>();

            // Build item_id -> category_id fallback map from kb_item_categories_mapping (real Vyapar schema)
            const itemCategoryMapping = new Map<number, number>();
            if (tableExists(sourceDb, 'kb_item_categories_mapping')) {
              const catMapRows = getAll(sourceDb, 'SELECT item_id, category_id FROM kb_item_categories_mapping');
              for (const m of catMapRows) {
                const iId = Number(m.item_id);
                const cId = Number(m.category_id);
                if (iId > 0 && cId > 0 && !itemCategoryMapping.has(iId)) {
                  itemCategoryMapping.set(iId, cId);
                }
              }
            }

            // Pre-populate item name map from source kb_items so line items always retain real names
            if (tableExists(sourceDb, 'kb_items')) {
              const itemNameRows = getAll(sourceDb, 'SELECT item_id, item_name FROM kb_items');
              for (const r of itemNameRows) {
                if (r.item_id != null && r.item_name) {
                  itemNameBySrcId.set(Number(r.item_id), String(r.item_name).trim());
                }
              }
            }

            targetConn.exec('PRAGMA foreign_keys = OFF;');
            try {
              targetConn.transaction(() => {
                // 0. Company Profile, Invoice Prefixes & GSTIN Details
                onProgress?.('company', 22, 'Importing company profile & prefixes...');
                if (selections.companyProfile && firmRows.length > 0) {
                  const existingFirm = targetConn.prepare('SELECT firm_id FROM kb_firms LIMIT 1').get() as any;
                  if (existingFirm && (isCleanCompany || conflictMode === 'update')) {
                    targetConn
                      .prepare(`
                        UPDATE kb_firms SET
                          firm_name = COALESCE(NULLIF(?, ''), firm_name),
                          firm_gstin_number = COALESCE(NULLIF(?, ''), firm_gstin_number),
                          firm_state = COALESCE(NULLIF(?, ''), firm_state),
                          firm_phone = COALESCE(NULLIF(?, ''), firm_phone),
                          firm_phone_secondary = COALESCE(NULLIF(?, ''), firm_phone_secondary),
                          firm_email = COALESCE(NULLIF(?, ''), firm_email),
                          firm_address = COALESCE(NULLIF(?, ''), firm_address),
                          firm_pincode = COALESCE(NULLIF(?, ''), firm_pincode),
                          firm_dispatch_address = COALESCE(NULLIF(?, ''), firm_dispatch_address),
                          firm_dispatch_pincode = COALESCE(NULLIF(?, ''), firm_dispatch_pincode),
                          firm_invoice_prefix = COALESCE(NULLIF(?, ''), firm_invoice_prefix),
                          firm_invoice_number = CASE WHEN ? > 0 THEN ? ELSE firm_invoice_number END,
                          firm_tax_invoice_prefix = COALESCE(NULLIF(?, ''), firm_tax_invoice_prefix),
                          firm_tax_invoice_number = CASE WHEN ? > 0 THEN ? ELSE firm_tax_invoice_number END,
                          firm_estimate_prefix = COALESCE(NULLIF(?, ''), firm_estimate_prefix),
                          firm_estimate_number = CASE WHEN ? > 0 THEN ? ELSE firm_estimate_number END,
                          firm_cash_in_prefix = COALESCE(NULLIF(?, ''), firm_cash_in_prefix),
                          firm_delivery_challan_prefix = COALESCE(NULLIF(?, ''), firm_delivery_challan_prefix),
                          firm_bank_name = COALESCE(NULLIF(?, ''), firm_bank_name),
                          firm_bank_account_number = COALESCE(NULLIF(?, ''), firm_bank_account_number),
                          firm_bank_ifsc_code = COALESCE(NULLIF(?, ''), firm_bank_ifsc_code),
                          firm_upi_bank_account_number = COALESCE(NULLIF(?, ''), firm_upi_bank_account_number),
                          firm_upi_bank_ifsc_code = COALESCE(NULLIF(?, ''), firm_upi_bank_ifsc_code),
                          firm_business_category = COALESCE(NULLIF(?, ''), firm_business_category),
                          firm_description = COALESCE(NULLIF(?, ''), firm_description)
                        WHERE firm_id = ?
                      `)
                      .run(
                        targetCompanyName || sourceFirm.firm_name || '',
                        sourceFirm.firm_gstin_number || '',
                        sourceFirm.firm_state || '',
                        sourceFirm.firm_phone || '',
                        sourceFirm.firm_phone_secondary || '',
                        sourceFirm.firm_email || '',
                        sourceFirm.firm_address || '',
                        sourceFirm.firm_pincode || '',
                        sourceFirm.firm_dispatch_address || '',
                        sourceFirm.firm_dispatch_pincode || '',
                        sourceFirm.firm_invoice_prefix || '',
                        Number(sourceFirm.firm_invoice_number) || 0,
                        Number(sourceFirm.firm_invoice_number) || 0,
                        sourceFirm.firm_tax_invoice_prefix || '',
                        Number(sourceFirm.firm_tax_invoice_number) || 0,
                        Number(sourceFirm.firm_tax_invoice_number) || 0,
                        sourceFirm.firm_estimate_prefix || '',
                        Number(sourceFirm.firm_estimate_number) || 0,
                        Number(sourceFirm.firm_estimate_number) || 0,
                        sourceFirm.firm_cash_in_prefix || '',
                        sourceFirm.firm_delivery_challan_prefix || '',
                        sourceFirm.firm_bank_name || '',
                        sourceFirm.firm_bank_account_number || '',
                        sourceFirm.firm_bank_ifsc_code || '',
                        sourceFirm.firm_upi_bank_account_number || '',
                        sourceFirm.firm_upi_bank_ifsc_code || '',
                        sourceFirm.firm_business_category || '',
                        sourceFirm.firm_description || '',
                        existingFirm.firm_id
                      );
                  }

                  if (tableExists(sourceDb, 'kb_prefix')) {
                    const srcPrefixes = getAll(sourceDb, 'SELECT * FROM kb_prefix');
                    if (isCleanCompany && srcPrefixes.length > 0) {
                      targetConn.exec('DELETE FROM kb_prefix;');
                    }
                    for (const pf of srcPrefixes) {
                      // Supports both real Vyapar (prefix_txn_type, prefix_value, cb_max_txn_ref_num)
                      // and BGS schema (voucher_type, prefix_val, sequence_num)
                      const vType = Number(firstDefined(pf.voucher_type, pf.prefix_txn_type, 1)) || 1;
                      const pVal = String(firstDefined(pf.prefix_val, pf.prefix_value, 'INV')).trim() || 'INV';
                      const seqNum = Number(firstDefined(pf.sequence_num, pf.cb_max_txn_ref_num, 1)) || 1;
                      const existingPf = targetConn
                        .prepare('SELECT prefix_id FROM kb_prefix WHERE voucher_type = ? LIMIT 1')
                        .get(vType) as { prefix_id: number } | undefined;
                      if (existingPf) {
                        if (isCleanCompany || conflictMode === 'update') {
                          targetConn
                            .prepare('UPDATE kb_prefix SET prefix_val = ?, sequence_num = MAX(sequence_num, ?) WHERE prefix_id = ?')
                            .run(pVal, seqNum, existingPf.prefix_id);
                        }
                      } else {
                        targetConn
                          .prepare('INSERT INTO kb_prefix (prefix_id, voucher_type, prefix_val, sequence_num) VALUES (?, ?, ?, ?)')
                          .run(isCleanCompany ? pf.prefix_id : null, vType, pVal, seqNum);
                      }
                    }
                  }
                }

                // 1. Stores / Warehouses
                if (tableExists(sourceDb, 'stores')) {
                  const srcStores = getAll(sourceDb, 'SELECT * FROM stores');
                  const primaryId = getPrimaryStoreId(targetConn);
                  for (const st of srcStores) {
                    const srcStoreId = Number(firstDefined(st.store_id, st.id, 0));
                    const srcStoreName = String(firstDefined(st.store_name, st.name, 'Main Warehouse / Store')).trim();
                    const existing = targetConn
                      .prepare('SELECT store_id FROM stores WHERE LOWER(TRIM(store_name)) = LOWER(TRIM(?)) LIMIT 1')
                      .get(srcStoreName) as any;
                    if (existing) {
                      if (srcStoreId > 0) storeIdMap.set(srcStoreId, Number(existing.store_id));
                    } else {
                      const ins = targetConn
                        .prepare(`
                          INSERT INTO stores (store_code, store_name, address, phone, is_default, is_active)
                          VALUES (?, ?, ?, ?, ?, ?)
                        `)
                        .run(
                          st.store_code || `WH-${stats.warehouses + 1}`,
                          srcStoreName,
                          st.address || '',
                          firstDefined(st.phone, st.phone_number, ''),
                          st.is_default ? 1 : 0,
                          st.is_active ?? 1
                        );
                      if (srcStoreId > 0) {
                        storeIdMap.set(srcStoreId, Number(ins.lastInsertRowid) || primaryId);
                      }
                      stats.warehouses++;
                    }
                  }
                }
                const defaultTargetStoreId = getPrimaryStoreId(targetConn);

                // 2. Units & Categories & Tax Codes (build full FK maps)
                if (selections.items) {
                  onProgress?.('masters', 28, 'Importing units, categories & tax slabs...');
                  if (tableExists(sourceDb, 'kb_item_units')) {
                    const units = getAll(sourceDb, 'SELECT * FROM kb_item_units');
                    for (const u of units) {
                      const uName = String(u.unit_name || 'Unit').trim();
                      const exists = targetConn
                        .prepare('SELECT unit_id FROM kb_item_units WHERE LOWER(TRIM(unit_name)) = LOWER(TRIM(?)) LIMIT 1')
                        .get(uName) as { unit_id: number } | undefined;
                      if (exists) {
                        if (u.unit_id != null) unitIdMap.set(Number(u.unit_id), Number(exists.unit_id));
                      } else {
                        const insUnit = targetConn
                          .prepare(`
                            INSERT OR IGNORE INTO kb_item_units (unit_id, unit_name, unit_short_name, unit_full_name_editable, unit_deletable)
                            VALUES (?, ?, ?, ?, ?)
                          `)
                          .run(
                            isCleanCompany ? u.unit_id : null,
                            uName,
                            u.unit_short_name || uName,
                            u.unit_full_name_editable ?? 0,
                            u.unit_deletable ?? 1
                          );
                        const mappedUnitId = isCleanCompany
                          ? Number(u.unit_id ?? insUnit.lastInsertRowid)
                          : Number(insUnit.lastInsertRowid) || 1;
                        if (u.unit_id != null) unitIdMap.set(Number(u.unit_id), mappedUnitId);
                        stats.units++;
                      }
                    }
                  }

                  if (tableExists(sourceDb, 'kb_item_categories')) {
                    const cats = getAll(sourceDb, 'SELECT * FROM kb_item_categories');
                    for (const c of cats) {
                      // Real Vyapar uses item_category_id & item_category_name; BGS uses category_id & category_name
                      const srcCatId = firstDefined(c.category_id, c.item_category_id);
                      const catName = String(firstDefined(c.category_name, c.item_category_name, 'General')).trim() || 'General';
                      const exists = targetConn
                        .prepare('SELECT category_id FROM kb_item_categories WHERE LOWER(TRIM(category_name)) = LOWER(TRIM(?)) LIMIT 1')
                        .get(catName) as { category_id: number } | undefined;
                      if (exists) {
                        if (srcCatId != null) categoryIdMap.set(Number(srcCatId), Number(exists.category_id));
                      } else {
                        const insCat = targetConn
                          .prepare('INSERT OR IGNORE INTO kb_item_categories (category_id, category_name) VALUES (?, ?)')
                          .run(isCleanCompany ? srcCatId : null, catName);
                        const fallbackRow = !insCat.lastInsertRowid
                          ? (targetConn
                              .prepare('SELECT category_id FROM kb_item_categories WHERE LOWER(TRIM(category_name)) = LOWER(TRIM(?)) LIMIT 1')
                              .get(catName) as { category_id: number } | undefined)
                          : undefined;
                        const mappedCatId = isCleanCompany
                          ? Number(srcCatId ?? insCat.lastInsertRowid ?? fallbackRow?.category_id ?? 1)
                          : Number(insCat.lastInsertRowid || fallbackRow?.category_id || 1);
                        if (srcCatId != null) categoryIdMap.set(Number(srcCatId), mappedCatId);
                        stats.categories++;
                      }
                    }
                  }

                  if (tableExists(sourceDb, 'kb_tax_code')) {
                    const taxes = getAll(sourceDb, 'SELECT * FROM kb_tax_code');
                    for (const t of taxes) {
                      const tRate = Number(t.tax_rate) || 0;
                      const existsById = targetConn
                        .prepare('SELECT tax_code_id FROM kb_tax_code WHERE tax_code_id = ?')
                        .get(t.tax_code_id) as { tax_code_id: number } | undefined;
                      const existsByRate = !existsById && t.tax_code_name
                        ? (targetConn
                            .prepare('SELECT tax_code_id FROM kb_tax_code WHERE LOWER(TRIM(tax_code_name)) = LOWER(TRIM(?)) AND ABS(tax_rate - ?) < 0.05 LIMIT 1')
                            .get(t.tax_code_name, tRate) as { tax_code_id: number } | undefined)
                        : undefined;
                      const existingTax = isCleanCompany ? existsById : (existsByRate || existsById);
                      if (existingTax) {
                        if (t.tax_code_id != null) taxIdMap.set(Number(t.tax_code_id), Number(existingTax.tax_code_id));
                      } else if (t.tax_code_name) {
                        const insTax = targetConn
                          .prepare(`
                            INSERT OR IGNORE INTO kb_tax_code (tax_code_id, tax_code_name, tax_rate, tax_code_type, tax_rate_type, is_active)
                            VALUES (?, ?, ?, ?, ?, 1)
                          `)
                          .run(
                            isCleanCompany ? t.tax_code_id : null,
                            t.tax_code_name,
                            tRate,
                            t.tax_code_type ?? 0,
                            t.tax_rate_type ?? null
                          );
                        const mappedTaxId = isCleanCompany
                          ? Number(t.tax_code_id ?? insTax.lastInsertRowid)
                          : Number(insTax.lastInsertRowid) || 1;
                        if (t.tax_code_id != null) taxIdMap.set(Number(t.tax_code_id), mappedTaxId);
                      }
                    }
                  }
                }

                // 3. Parties (kb_names) with Carry-Forward Balances
                if (selections.parties && tableExists(sourceDb, 'kb_names')) {
                  onProgress?.('parties', 36, 'Importing parties & opening balances...');
                  if (isCleanCompany) {
                    targetConn.exec('DELETE FROM kb_names WHERE name_id > 0;');
                  }
                  const parties = getAll(sourceDb, 'SELECT * FROM kb_names');
                  for (const p of parties) {
                    const fullName = String(p.full_name || 'Unnamed Party').trim();
                    const gstinVal = String(p.name_gstin_number || '').trim();
                    const phoneVal = String(p.phone_number || '').trim();
                    const effectiveBal = Number(p.amount) || 0;
                    const openingBal =
                      historicalMode === 'carry_forward'
                        ? effectiveBal
                        : Number(firstDefined(p.opening_balance, p.amount, 0)) || 0;

                    if (!isCleanCompany) {
                      const existing = targetConn
                        .prepare(`
                          SELECT name_id FROM kb_names
                          WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?))
                             OR (? != '' AND UPPER(TRIM(name_gstin_number)) = UPPER(TRIM(?)))
                             OR (? != '' AND TRIM(phone_number) = TRIM(?))
                          LIMIT 1
                        `)
                        .get(fullName, gstinVal, gstinVal, phoneVal, phoneVal) as { name_id: number } | undefined;

                      if (existing) {
                        partyIdMap.set(Number(p.name_id), existing.name_id);
                        if (conflictMode === 'skip') {
                          stats.skippedCount++;
                          continue;
                        }
                        if (conflictMode === 'update') {
                          targetConn
                            .prepare(`
                              UPDATE kb_names SET
                                phone_number = COALESCE(NULLIF(?, ''), phone_number),
                                email = COALESCE(NULLIF(?, ''), email),
                                name_gstin_number = COALESCE(NULLIF(?, ''), name_gstin_number),
                                name_state = COALESCE(NULLIF(?, ''), name_state),
                                address = COALESCE(NULLIF(?, ''), address),
                                name_shipping_address = COALESCE(NULLIF(?, ''), name_shipping_address),
                                name_shipping_pincode = COALESCE(NULLIF(?, ''), name_shipping_pincode),
                                gst_type = COALESCE(NULLIF(?, ''), gst_type),
                                amount = ?,
                                opening_balance = ?,
                                opening_balance_type = ?,
                                credit_limit = ?,
                                credit_limit_enabled = ?
                              WHERE name_id = ?
                            `)
                            .run(
                              phoneVal,
                              p.email || '',
                              gstinVal,
                              p.name_state || '',
                              p.address || '',
                              p.name_shipping_address || '',
                              p.name_shipping_pincode || '',
                              gstinVal ? (p.gst_type || 'Registered') : (p.gst_type || 'Unregistered'),
                              effectiveBal,
                              Math.abs(openingBal),
                              openingBal < 0 ? 'to_pay' : 'to_receive',
                              Number(p.credit_limit) || 0,
                              Number(p.credit_limit) > 0 ? 1 : (p.credit_limit_enabled ?? 0),
                              existing.name_id
                            );
                          stats.updatedCount++;
                          continue;
                        }
                      }
                    }

                    const ins = targetConn
                      .prepare(`
                        INSERT INTO kb_names (
                          name_id, full_name, phone_number, email, amount, name_gstin_number,
                          name_state, address, pincode, name_shipping_address, name_shipping_pincode,
                          name_type, name_is_active, credit_limit, credit_limit_enabled,
                          opening_balance, opening_balance_type, gst_type
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                      `)
                      .run(
                        isCleanCompany ? p.name_id : null,
                        fullName,
                        p.phone_number || null,
                        p.email || null,
                        effectiveBal,
                        p.name_gstin_number || null,
                        p.name_state || null,
                        p.address || null,
                        p.pincode || null,
                        p.name_shipping_address || null,
                        p.name_shipping_pincode || null,
                        p.name_type ?? 1,
                        p.name_is_active ?? 1,
                        Number(p.credit_limit) || 0,
                        Number(p.credit_limit) > 0 ? 1 : (p.credit_limit_enabled ?? 0),
                        Math.abs(openingBal),
                        openingBal < 0 ? 'to_pay' : 'to_receive',
                        gstinVal ? (p.gst_type || 'Registered') : (p.gst_type || 'Unregistered')
                      );
                    const newId = isCleanCompany ? Number(p.name_id) : Number(ins.lastInsertRowid);
                    partyIdMap.set(Number(p.name_id), newId);
                    stats.parties++;
                  }
                }

                // 4. Items (kb_items) + Multi-Warehouse store_stock sync
                if (selections.items && tableExists(sourceDb, 'kb_items')) {
                  onProgress?.('items', 45, 'Importing items & stock balances...');
                  if (isCleanCompany) {
                    targetConn.exec('DELETE FROM store_stock;');
                    targetConn.exec('DELETE FROM kb_items WHERE item_id > 0;');
                  }
                  const items = getAll(sourceDb, 'SELECT * FROM kb_items');
                  const srcStoreStockRows = tableExists(sourceDb, 'store_stock')
                    ? getAll(sourceDb, 'SELECT * FROM store_stock')
                    : [];
                  const srcStockByItem = new Map<number, any[]>();
                  for (const ss of srcStoreStockRows) {
                    const arr = srcStockByItem.get(Number(ss.item_id)) || [];
                    arr.push(ss);
                    srcStockByItem.set(Number(ss.item_id), arr);
                  }

                  for (const item of items) {
                    const itemName = String(item.item_name || 'Unnamed Item').trim();
                    const itemCode = String(item.item_code || '').trim();
                    const stockQty = Number(item.item_stock_quantity) || 0;
                    const purchasePrice = Number(item.item_purchase_unit_price) || 0;
                    const stockValue =
                      item.item_stock_value != null
                        ? Number(item.item_stock_value) || 0
                        : Math.round(stockQty * purchasePrice * 100) / 100;

                    let targetItemId: number | null = null;
                    if (!isCleanCompany) {
                      const existing = targetConn
                        .prepare(`
                          SELECT item_id, item_stock_quantity FROM kb_items
                          WHERE LOWER(TRIM(item_name)) = LOWER(TRIM(?))
                             OR (? != '' AND LOWER(TRIM(item_code)) = LOWER(TRIM(?)))
                          LIMIT 1
                        `)
                        .get(itemName, itemCode, itemCode) as { item_id: number; item_stock_quantity: number } | undefined;

                      if (existing) {
                        itemIdMap.set(Number(item.item_id), existing.item_id);
                        if (conflictMode === 'skip') {
                          stats.skippedCount++;
                          continue;
                        }
                        if (conflictMode === 'update') {
                          targetConn
                            .prepare(`
                              UPDATE kb_items SET
                                item_hsn_sac_code = COALESCE(NULLIF(?, ''), item_hsn_sac_code),
                                item_sale_unit_price = ?,
                                item_purchase_unit_price = ?,
                                item_mrp = ?,
                                item_wholesale_price = ?,
                                item_min_stock_quantity = ?
                              WHERE item_id = ?
                            `)
                            .run(
                              item.item_hsn_sac_code || '',
                              Number(item.item_sale_unit_price) || 0,
                              purchasePrice,
                              Number(item.item_mrp) || 0,
                              Number(item.item_wholesale_price) || 0,
                              Number(item.item_min_stock_quantity) || 0,
                              existing.item_id
                            );
                          const delta = stockQty - (Number(existing.item_stock_quantity) || 0);
                          if (Math.abs(delta) > 0.0001 && Number(item.item_type ?? 1) !== 2) {
                            applyWarehouseStockDelta(targetConn, {
                              itemId: existing.item_id,
                              storeId: defaultTargetStoreId,
                              quantityDelta: delta,
                              movementType: 'OPENING_STOCK',
                              referenceNumber: 'VYP-MIGRATION',
                              notes: 'Updated stock balance from Vyapar backup',
                              overridePurchaseUnitPrice: purchasePrice,
                            });
                          }
                          stats.updatedCount++;
                          continue;
                        }
                      }
                    }

                    const resolvedUnitId = item.base_unit_id != null
                      ? (unitIdMap.get(Number(item.base_unit_id)) ?? 1)
                      : 1;
                    const resolvedTaxId = item.item_tax_id != null
                      ? (taxIdMap.get(Number(item.item_tax_id)) ?? 1)
                      : 1;
                    const directCatId = firstDefined(item.category_id, item.item_category_id);
                    const mappedCatSrcId =
                      directCatId != null && Number(directCatId) > 0
                        ? Number(directCatId)
                        : itemCategoryMapping.get(Number(item.item_id));
                    const resolvedCategoryId = mappedCatSrcId != null
                      ? (categoryIdMap.get(mappedCatSrcId) ?? 1)
                      : 1;

                    const ins = targetConn
                      .prepare(`
                        INSERT INTO kb_items (
                          item_id, item_name, item_type, item_code, item_hsn_sac_code,
                          item_sale_unit_price, item_purchase_unit_price, item_stock_quantity,
                          item_min_stock_quantity, item_stock_value, base_unit_id, item_tax_id,
                          item_tax_type, item_mrp, item_wholesale_price, item_is_active,
                          opening_stock_quantity, opening_stock_price, category_id, item_location
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                      `)
                      .run(
                        isCleanCompany ? item.item_id : null,
                        itemName,
                        item.item_type ?? 1,
                        item.item_code || null,
                        item.item_hsn_sac_code || null,
                        Number(item.item_sale_unit_price) || 0,
                        purchasePrice,
                        0, // synced atomically via applyWarehouseStockDelta below
                        Number(item.item_min_stock_quantity) || 0,
                        stockValue,
                        resolvedUnitId,
                        resolvedTaxId,
                        item.item_tax_type ?? 1,
                        Number(item.item_mrp) || 0,
                        Number(item.item_wholesale_price) || 0,
                        item.item_is_active ?? 1,
                        stockQty,
                        purchasePrice,
                        resolvedCategoryId,
                        item.item_location || ''
                      );

                    targetItemId = isCleanCompany ? Number(item.item_id) : Number(ins.lastInsertRowid);
                    itemIdMap.set(Number(item.item_id), targetItemId);

                    if (Number(item.item_type ?? 1) !== 2) {
                      const perStoreRows = srcStockByItem.get(Number(item.item_id));
                      if (perStoreRows && perStoreRows.length > 0) {
                        for (const sr of perStoreRows) {
                          const mappedStoreId = storeIdMap.get(Number(sr.store_id)) || defaultTargetStoreId;
                          const q = Number(sr.quantity) || 0;
                          if (Math.abs(q) > 0.0001) {
                            applyWarehouseStockDelta(targetConn, {
                              itemId: targetItemId,
                              storeId: mappedStoreId,
                              quantityDelta: q,
                              movementType: 'OPENING_STOCK',
                              referenceNumber: 'VYP-MIGRATION',
                              notes: 'Imported warehouse stock from Vyapar backup',
                              overridePurchaseUnitPrice: purchasePrice,
                            });
                          }
                        }
                      } else if (Math.abs(stockQty) > 0.0001) {
                        applyWarehouseStockDelta(targetConn, {
                          itemId: targetItemId,
                          storeId: defaultTargetStoreId,
                          quantityDelta: stockQty,
                          movementType: 'OPENING_STOCK',
                          referenceNumber: 'VYP-MIGRATION',
                          notes: 'Imported stock from Vyapar backup',
                          overridePurchaseUnitPrice: purchasePrice,
                        });
                      }
                    }
                    stats.items++;
                  }
                }

                // 5. Bank Accounts, Payment Types (real Vyapar schema), Loans & Cheques
                if (selections.accounts) {
                  onProgress?.('accounts', 55, 'Importing bank & cash accounts...');
                  const srcBanks = tableExists(sourceDb, 'kb_bank_accounts')
                    ? getAll(sourceDb, 'SELECT * FROM kb_bank_accounts')
                    : [];

                  if (srcBanks.length > 0 && 'account_display_name' in srcBanks[0]) {
                    for (const b of srcBanks) {
                      const name = String(b.account_display_name || 'Bank Account').trim();
                      if (!isCleanCompany) {
                        const exists = targetConn
                          .prepare('SELECT account_id FROM kb_bank_accounts WHERE LOWER(TRIM(account_display_name)) = LOWER(TRIM(?)) LIMIT 1')
                          .get(name) as { account_id: number } | undefined;
                        if (exists) {
                          bankIdMap.set(Number(b.account_id), Number(exists.account_id));
                          if (conflictMode === 'update') {
                            targetConn
                              .prepare('UPDATE kb_bank_accounts SET current_balance = ?, opening_balance = ? WHERE account_id = ?')
                              .run(Number(b.current_balance) || 0, Number(b.opening_balance) || 0, exists.account_id);
                            stats.updatedCount++;
                          } else {
                            stats.skippedCount++;
                          }
                          continue;
                        }
                      }
                      const insBank = targetConn
                        .prepare(`
                          INSERT OR REPLACE INTO kb_bank_accounts (
                            account_id, account_display_name, bank_name, account_number,
                            ifsc_code, opening_balance, current_balance, account_type, is_active
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        `)
                        .run(
                          isCleanCompany ? b.account_id : null,
                          name,
                          b.bank_name || null,
                          b.account_number || null,
                          b.ifsc_code || null,
                          Number(b.opening_balance) || 0,
                          Number(b.current_balance) || 0,
                          b.account_type ?? 1,
                          b.is_active ?? 1
                        );
                      if (b.account_id != null) {
                        bankIdMap.set(
                          Number(b.account_id),
                          isCleanCompany ? Number(b.account_id) : Number(insBank.lastInsertRowid)
                        );
                      }
                      stats.bankAccounts++;
                    }
                  } else if (tableExists(sourceDb, 'kb_paymentTypes')) {
                    // Real Vyapar stores Cash / Bank / UPI accounts inside kb_paymentTypes
                    const payTypes = getAll(sourceDb, 'SELECT * FROM kb_paymentTypes');
                    const EMAIL_DOMAINS = new Set(['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'rediffmail.com']);
                    const isValidVpa = (raw: unknown): string => {
                      const v = String(raw || '').trim();
                      if (!/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(v)) return '';
                      const domain = v.split('@')[1]?.toLowerCase() || '';
                      if (EMAIL_DOMAINS.has(domain)) return '';
                      return v;
                    };
                    let firstImportedUpi = '';
                    for (const pt of payTypes) {
                      const ptId = Number(firstDefined(pt.paymentType_id, pt.payment_type_id, 0));
                      const ptName = String(firstDefined(pt.paymentType_name, pt.payment_type_name, '')).trim();
                      const ptTypeRaw = String(pt.paymentType_type || '').toUpperCase();
                      if (!ptName) continue;
                      const accountType = ptTypeRaw === 'CASH' ? 2 : 1;
                      const openingBal = Number(pt.paymentType_opening_balance) || 0;
                      const ptUpi = isValidVpa(
                        firstDefined(
                          pt.paymentType_upiId,
                          pt.paymentType_upi_id,
                          pt.pt_upi_id,
                          pt.upi_id,
                          pt.vpa,
                          ''
                        )
                      );
                      if (ptUpi && !firstImportedUpi) firstImportedUpi = ptUpi;

                      const exists = targetConn
                        .prepare('SELECT account_id FROM kb_bank_accounts WHERE LOWER(TRIM(account_display_name)) = LOWER(TRIM(?)) LIMIT 1')
                        .get(ptName) as { account_id: number } | undefined;

                      if (exists) {
                        if (ptId > 0) bankIdMap.set(ptId, Number(exists.account_id));
                        if (isCleanCompany || conflictMode === 'update') {
                          targetConn
                            .prepare(`
                              UPDATE kb_bank_accounts SET
                                account_name = COALESCE(NULLIF(account_name, ''), ?),
                                bank_name = COALESCE(NULLIF(?, ''), bank_name),
                                account_number = COALESCE(NULLIF(?, ''), account_number),
                                ifsc_code = COALESCE(NULLIF(?, ''), ifsc_code),
                                upi_id = COALESCE(NULLIF(?, ''), upi_id),
                                opening_balance = ?,
                                current_balance = ?,
                                account_type = ?
                              WHERE account_id = ?
                            `)
                            .run(
                              ptName,
                              pt.paymentType_bankName || '',
                              pt.paymentType_accountNumber || '',
                              pt.pt_bank_ifsc_code || '',
                              ptUpi || '',
                              openingBal,
                              openingBal,
                              accountType,
                              exists.account_id
                            );
                        }
                        stats.bankAccounts++;
                      } else {
                        const insBank = targetConn
                          .prepare(`
                            INSERT INTO kb_bank_accounts (
                              account_name, account_display_name, bank_name, account_number,
                              ifsc_code, upi_id, opening_balance, current_balance, account_type, is_active
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                          `)
                          .run(
                            ptName,
                            ptName,
                            pt.paymentType_bankName || ptName,
                            pt.paymentType_accountNumber || null,
                            pt.pt_bank_ifsc_code || null,
                            ptUpi || '',
                            openingBal,
                            openingBal,
                            accountType
                          );
                        if (ptId > 0) bankIdMap.set(ptId, Number(insBank.lastInsertRowid));
                        stats.bankAccounts++;
                      }
                    }
                    if (firstImportedUpi) {
                      try {
                        const cur = targetConn
                          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'business_upi_id'")
                          .get() as { setting_value?: string } | undefined;
                        if (!cur?.setting_value?.trim()) {
                          targetConn
                            .prepare(
                              `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('business_upi_id', ?)
                               ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
                            )
                            .run(firstImportedUpi);
                        }
                      } catch {
                        // non-fatal
                      }
                    }
                  }

                  if (tableExists(sourceDb, 'kb_loan_accounts')) {
                    const loans = getAll(sourceDb, 'SELECT * FROM kb_loan_accounts');
                    for (const ln of loans) {
                      targetConn
                        .prepare(`
                          INSERT INTO kb_loan_accounts (
                            account_name, lender_name, account_number, current_balance,
                            interest_rate, term_months, emi_amount, processing_fee, is_active
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        `)
                        .run(
                          ln.account_name || 'Migrated Loan',
                          ln.lender_name || '',
                          ln.account_number || '',
                          Number(ln.current_balance) || 0,
                          Number(ln.interest_rate) || 0,
                          Number(ln.term_months) || 12,
                          Number(ln.emi_amount) || 0,
                          Number(ln.processing_fee) || 0,
                          ln.is_active ?? 1
                        );
                      stats.loans++;
                    }
                  }

                  if (tableExists(sourceDb, 'kb_cheques')) {
                    const cheques = getAll(sourceDb, 'SELECT * FROM kb_cheques');
                    for (const ch of cheques) {
                      const mappedParty = ch.party_id ? partyIdMap.get(Number(ch.party_id)) ?? ch.party_id : null;
                      targetConn
                        .prepare(`
                          INSERT INTO kb_cheques (
                            cheque_number, cheque_type, party_id, amount, bank_account_id,
                            issue_date, due_date, status, notes
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        `)
                        .run(
                          ch.cheque_number || 'CHQ',
                          ch.cheque_type || 'RECEIVED',
                          mappedParty,
                          Number(ch.amount) || 0,
                          ch.bank_account_id ? (bankIdMap.get(Number(ch.bank_account_id)) ?? ch.bank_account_id) : 1,
                          normalizeDateStr(ch.issue_date),
                          ch.due_date ? normalizeDateStr(ch.due_date) : null,
                          ch.status || 'PENDING',
                          ch.notes || ''
                        );
                      stats.cheques++;
                    }
                  }
                }

                // 6. Historical Invoices, Bills & Vouchers (ONLY when full_history is chosen)
                if (selections.historicalTransactions && historicalMode === 'full_history' && tableExists(sourceDb, 'kb_transactions')) {
                  if (isCleanCompany) {
                    targetConn.exec('DELETE FROM kb_transactions WHERE txn_id > 0;');
                    targetConn.exec('DELETE FROM kb_lineitems WHERE lineitem_id > 0;');
                    targetConn.exec('DELETE FROM kb_linked_transactions WHERE link_id > 0;');
                  }
                  const txnIdMap = new Map<number, number>();
                  const txnInterStateMap = new Map<number, boolean>();
                  const firmStateKey = normalizeStateKey(sourceFirm.firm_state);
                  const txns = getAll(sourceDb, 'SELECT * FROM kb_transactions');

                  // Read Vyapar txn_payment_mapping (where real Vyapar stores exact bank/cash links per txn)
                  const txnPayMap = new Map<number, { paymentId: number; amount: number; reference: string }>();
                  if (tableExists(sourceDb, 'txn_payment_mapping')) {
                    const tpmRows = getAll(sourceDb, 'SELECT txn_id, payment_id, amount, payment_reference FROM txn_payment_mapping');
                    for (const m of tpmRows) {
                      const tid = Number(m.txn_id);
                      const pid = Number(m.payment_id);
                      if (tid > 0 && pid > 0) {
                        const prev = txnPayMap.get(tid);
                        const amt = Number(m.amount) || 0;
                        // Prefer non-zero / larger payment mapping if multiple exist
                        if (!prev || amt > prev.amount) {
                          txnPayMap.set(tid, {
                            paymentId: pid,
                            amount: amt,
                            reference: String(m.payment_reference || ''),
                          });
                        }
                      }
                    }
                  }

                  // Lookup bank account types & default bank for fallback resolution
                  const targetBankTypeMap = new Map<number, { type: number; name: string }>();
                  const targetBankRows = targetConn
                    .prepare('SELECT account_id, account_type, account_display_name, is_default FROM kb_bank_accounts WHERE is_active = 1 ORDER BY is_default DESC, account_id ASC')
                    .all() as Array<{ account_id: number; account_type: number; account_display_name: string; is_default: number }>;
                  let defaultTargetBankId: number | null = null;
                  for (const br of targetBankRows) {
                    const bid = Number(br.account_id);
                    const bname = String(br.account_display_name || '');
                    targetBankTypeMap.set(bid, { type: Number(br.account_type || 1), name: bname });
                    if (
                      defaultTargetBankId === null &&
                      bid > 1 &&
                      Number(br.account_type) === 1 &&
                      !bname.toLowerCase().includes('cheque')
                    ) {
                      defaultTargetBankId = bid;
                    }
                  }

                  onProgress?.('transactions', 62, `Importing ${txns.length} transactions...`);

                  for (const t of txns) {
                    const ref = String(t.txn_ref_number_char || '');
                    if (!isCleanCompany && ref) {
                      const exists = targetConn
                        .prepare('SELECT txn_id FROM kb_transactions WHERE txn_ref_number_char = ? AND txn_type = ? LIMIT 1')
                        .get(ref, t.txn_type ?? 1) as { txn_id: number } | undefined;
                      if (exists) {
                        txnIdMap.set(Number(t.txn_id), exists.txn_id);
                        stats.skippedCount++;
                        continue;
                      }
                    }
                    const mappedPartyId = t.txn_name_id ? partyIdMap.get(Number(t.txn_name_id)) ?? t.txn_name_id : null;
                    const mappedStoreId = t.store_id ? storeIdMap.get(Number(t.store_id)) ?? defaultTargetStoreId : defaultTargetStoreId;
                    const cashAmt = round2(Number(t.txn_cash_amount) || 0);
                    const balAmt = round2(Number(t.txn_balance_amount) || 0);
                    const totalAmt =
                      t.txn_total_amount != null
                        ? round2(Number(t.txn_total_amount) || 0)
                        : round2(cashAmt + balAmt);

                    const { dateOnly, dateTime } = resolveBillDateTime(t.txn_date, t.txn_time, t.txn_date_created);
                    const posKey = normalizeStateKey(t.txn_place_of_supply);
                    const isInterState = Boolean(firmStateKey && posKey && firmStateKey !== posKey);
                    const taxAmt = round2(Number(t.txn_tax_amount) || 0);
                    let cgstAmt = round2(Number(t.txn_cgst_amount) || 0);
                    let sgstAmt = round2(Number(t.txn_sgst_amount) || 0);
                    let igstAmt = round2(Number(t.txn_igst_amount) || 0);
                    if (taxAmt > 0 && cgstAmt === 0 && sgstAmt === 0 && igstAmt === 0) {
                      if (isInterState) {
                        igstAmt = taxAmt;
                      } else {
                        cgstAmt = round2(taxAmt / 2);
                        sgstAmt = round2(taxAmt - cgstAmt);
                      }
                    }

                    // Preserve Vyapar txn_payment_status (1=Unpaid, 2=Partial, 3=Paid) directly in txn_status
                    const rawPayStatus = Number(t.txn_payment_status);
                    const resolvedTxnStatus =
                      rawPayStatus === 1 || rawPayStatus === 2 || rawPayStatus === 3 || rawPayStatus === 4
                        ? rawPayStatus
                        : balAmt <= 0.01
                          ? 3
                          : cashAmt > 0.01
                            ? 2
                            : 1;

                    // Resolve exact bank_account_id & txn_payment_type_id from Vyapar txn_payment_mapping
                    let resolvedBankAccountId = 1;
                    let resolvedPayTypeId = 1;
                    const tpm = txnPayMap.get(Number(t.txn_id));
                    if (tpm) {
                      const mappedBankId = bankIdMap.get(tpm.paymentId);
                      if (mappedBankId && mappedBankId > 0) {
                        const info = targetBankTypeMap.get(mappedBankId);
                        if (!info || info.type === 2 || mappedBankId === 1) {
                          resolvedBankAccountId = 1;
                          resolvedPayTypeId = 1; // Cash
                        } else if (info.name.toLowerCase().includes('cheque')) {
                          resolvedBankAccountId = mappedBankId;
                          resolvedPayTypeId = 2; // Cheque
                        } else {
                          resolvedBankAccountId = mappedBankId;
                          resolvedPayTypeId = 3; // Bank Transfer
                        }
                      }
                    } else if (t.txn_payment_type_id != null) {
                      const rawPt = Number(t.txn_payment_type_id);
                      const mappedBankId = bankIdMap.get(rawPt);
                      if (mappedBankId && mappedBankId > 1) {
                        const info = targetBankTypeMap.get(mappedBankId);
                        resolvedBankAccountId = info?.type === 2 ? 1 : mappedBankId;
                        resolvedPayTypeId = info?.type === 2 ? 1 : info?.name.toLowerCase().includes('cheque') ? 2 : 3;
                      } else if ([3, 4, 5, 6].includes(rawPt) && defaultTargetBankId) {
                        resolvedBankAccountId = defaultTargetBankId;
                        resolvedPayTypeId = rawPt;
                      } else {
                        resolvedPayTypeId = rawPt > 0 ? rawPt : 1;
                      }
                    }

                    const insTxn = targetConn
                      .prepare(`
                        INSERT INTO kb_transactions (
                          txn_id, txn_date_created, txn_date_modified, txn_name_id, txn_firm_id,
                          txn_cash_amount, txn_balance_amount, txn_total_amount, txn_type, txn_sub_type,
                          txn_date, txn_due_date, txn_discount_percent, txn_discount_amount, txn_tax_amount,
                          txn_cgst_amount, txn_sgst_amount, txn_igst_amount, txn_cess_amount,
                          txn_ref_number_char, txn_status, txn_reverse_charge, txn_place_of_supply,
                          txn_round_off_amount, txn_itc_applicable, txn_eway_bill_number, txn_irn_number,
                          txn_einvoice_qr, txn_payment_type_id, bank_account_id, store_id, txn_description, txn_notes, txn_terms
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                      `)
                      .run(
                        isCleanCompany ? t.txn_id : null,
                        dateTime,
                        normalizeSqliteUtcIso(t.txn_date_modified) || dateTime,
                        mappedPartyId,
                        t.txn_firm_id ?? 1,
                        cashAmt,
                        balAmt,
                        totalAmt,
                        t.txn_type ?? 1,
                        t.txn_sub_type ?? 1,
                        dateOnly,
                        t.txn_due_date ? normalizeDateStr(t.txn_due_date) : null,
                        Number(t.txn_discount_percent) || 0,
                        round2(Number(t.txn_discount_amount) || 0),
                        taxAmt,
                        cgstAmt,
                        sgstAmt,
                        igstAmt,
                        round2(Number(t.txn_cess_amount) || 0),
                        ref,
                        resolvedTxnStatus,
                        t.txn_reverse_charge ?? 0,
                        t.txn_place_of_supply || null,
                        round2(Number(t.txn_round_off_amount) || 0),
                        t.txn_itc_applicable ?? 1,
                        t.txn_eway_bill_number || null,
                        t.txn_irn_number || null,
                        t.txn_einvoice_qr || null,
                        resolvedPayTypeId,
                        resolvedBankAccountId,
                        mappedStoreId,
                        t.txn_description || null,
                        t.txn_notes || '',
                        t.txn_terms || ''
                      );
                    const newTxnId = isCleanCompany ? Number(t.txn_id) : Number(insTxn.lastInsertRowid);
                    txnIdMap.set(Number(t.txn_id), newTxnId);
                    txnInterStateMap.set(newTxnId, isInterState);
                    stats.transactions++;
                  }

                  // Remap converted_from_txn_id after all transactions exist
                  for (const t of txns) {
                    if (!t.converted_from_txn_id) continue;
                    const newId = txnIdMap.get(Number(t.txn_id));
                    const newParentId = txnIdMap.get(Number(t.converted_from_txn_id));
                    if (newId && newParentId) {
                      targetConn
                        .prepare('UPDATE kb_transactions SET converted_from_txn_id = ? WHERE txn_id = ?')
                        .run(newParentId, newId);
                    }
                  }

                  if (tableExists(sourceDb, 'kb_lineitems')) {
                    const lineitems = getAll(sourceDb, 'SELECT * FROM kb_lineitems');
                    onProgress?.('lineitems', 76, `Importing ${lineitems.length} line items...`);
                    for (const l of lineitems) {
                      const mappedTxnId = txnIdMap.get(Number(l.lineitem_txn_id));
                      if (!mappedTxnId) continue;
                      const srcItemId = l.item_id != null ? Number(l.item_id) : null;
                      const mappedItemId = srcItemId ? (itemIdMap.get(srcItemId) ?? srcItemId) : null;
                      const mappedUnitId = l.lineitem_unit_id != null
                        ? (unitIdMap.get(Number(l.lineitem_unit_id)) ?? 1)
                        : 1;
                      const mappedTaxId = l.lineitem_tax_id != null
                        ? (taxIdMap.get(Number(l.lineitem_tax_id)) ?? 1)
                        : 1;
                      const resolvedItemName =
                        (l.item_name && String(l.item_name).trim()) ||
                        (srcItemId != null ? itemNameBySrcId.get(srcItemId) : undefined) ||
                        'Item';
                      const liTotal = Number(l.total_amount) || 0;
                      const liTax = Number(l.lineitem_tax_amount) || 0;
                      const liTaxable =
                        l.lineitem_taxable_amount != null
                          ? Number(l.lineitem_taxable_amount) || 0
                          : round2(liTotal - liTax);
                      const isInter = txnInterStateMap.get(mappedTxnId) || false;
                      let liCgst = Number(l.lineitem_cgst_amount) || 0;
                      let liSgst = Number(l.lineitem_sgst_amount) || 0;
                      let liIgst = Number(l.lineitem_igst_amount) || 0;
                      if (liTax > 0 && liCgst === 0 && liSgst === 0 && liIgst === 0) {
                        if (isInter) {
                          liIgst = round2(liTax);
                        } else {
                          liCgst = round2(liTax / 2);
                          liSgst = round2(liTax - liCgst);
                        }
                      }

                      targetConn
                        .prepare(`
                          INSERT INTO kb_lineitems (
                            lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit,
                            total_amount, lineitem_tax_amount, lineitem_tax_type, lineitem_cgst_amount,
                            lineitem_sgst_amount, lineitem_igst_amount, lineitem_taxable_amount,
                            lineitem_discount_amount, lineitem_discount_percent,
                            lineitem_unit_id, lineitem_tax_id, lineitem_mrp, lineitem_batch_number,
                            lineitem_expiry_date, lineitem_manufacturing_date, lineitem_serial_number,
                            lineitem_free_quantity, lineitem_additional_cess
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        `)
                        .run(
                          isCleanCompany ? l.lineitem_id : null,
                          mappedTxnId,
                          mappedItemId,
                          resolvedItemName,
                          l.quantity != null ? Number(l.quantity) : 0,
                          Number(l.priceperunit) || 0,
                          liTotal,
                          liTax,
                          l.lineitem_tax_type ?? 1,
                          liCgst,
                          liSgst,
                          liIgst,
                          liTaxable,
                          Number(l.lineitem_discount_amount) || 0,
                          Number(l.lineitem_discount_percent) || 0,
                          mappedUnitId,
                          mappedTaxId,
                          Number(l.lineitem_mrp) || 0,
                          l.lineitem_batch_number || null,
                          l.lineitem_expiry_date || null,
                          l.lineitem_manufacturing_date || null,
                          l.lineitem_serial_number || null,
                          Number(l.lineitem_free_quantity) || 0,
                          Number(l.lineitem_additional_cess) || 0
                        );
                      stats.lineitems++;
                    }
                  }

                  // Linked transactions: support both BGS (kb_linked_transactions) and real Vyapar (kb_txn_links)
                  onProgress?.('payments', 90, 'Importing payment links...');
                  const linkedBgs = tableExists(sourceDb, 'kb_linked_transactions')
                    ? getAll(sourceDb, 'SELECT * FROM kb_linked_transactions')
                    : [];
                  if (linkedBgs.length > 0 && 'source_txn_id' in linkedBgs[0]) {
                    for (const lk of linkedBgs) {
                      const srcTxn = txnIdMap.get(Number(lk.source_txn_id));
                      const tgtTxn = txnIdMap.get(Number(lk.target_txn_id));
                      if (!srcTxn || !tgtTxn) continue;
                      targetConn
                        .prepare(`
                          INSERT INTO kb_linked_transactions (link_id, source_txn_id, target_txn_id, linked_amount, link_date)
                          VALUES (?, ?, ?, ?, ?)
                        `)
                        .run(
                          isCleanCompany ? lk.link_id : null,
                          srcTxn,
                          tgtTxn,
                          Number(lk.linked_amount) || 0,
                          lk.link_date || new Date().toISOString()
                        );
                      stats.payments++;
                    }
                  } else if (tableExists(sourceDb, 'kb_txn_links')) {
                    const vyaparLinks = getAll(sourceDb, 'SELECT * FROM kb_txn_links');
                    for (const lk of vyaparLinks) {
                      const srcTxn = txnIdMap.get(Number(lk.txn_links_txn_1_id));
                      const tgtTxn = txnIdMap.get(Number(lk.txn_links_txn_2_id));
                      if (!srcTxn || !tgtTxn) continue;
                      targetConn
                        .prepare(`
                          INSERT INTO kb_linked_transactions (link_id, source_txn_id, target_txn_id, linked_amount, link_date)
                          VALUES (?, ?, ?, ?, ?)
                        `)
                        .run(
                          isCleanCompany ? lk.txn_links_id : null,
                          srcTxn,
                          tgtTxn,
                          Number(lk.txn_links_amount) || 0,
                          new Date().toISOString()
                        );
                      stats.payments++;
                    }
                  }
                }

                // 7. Reconcile multi-warehouse stock parity, payment status, ANALYZE & audit log
                if (selections.items) {
                  onProgress?.('reconciling', 95, 'Reconciling stock & balances...');
                  reconcileAllWarehouseStock(targetConn);
                }

                // Backfill txn_tax_amount on transactions from imported line items when source txn_tax_amount was 0/null
                if (selections.historicalTransactions && historicalMode === 'full_history') {
                  targetConn.exec(`
                    UPDATE kb_transactions
                    SET txn_tax_amount = COALESCE((
                      SELECT ROUND(SUM(li.lineitem_tax_amount), 2)
                      FROM kb_lineitems li
                      WHERE li.lineitem_txn_id = kb_transactions.txn_id
                    ), 0)
                    WHERE COALESCE(txn_tax_amount, 0) = 0
                      AND EXISTS (
                        SELECT 1 FROM kb_lineitems li
                        WHERE li.lineitem_txn_id = kb_transactions.txn_id
                          AND li.lineitem_tax_amount > 0
                      );
                  `);
                }

                reconcileAllAfterImport(targetConn);

                // Clear any stale sync_outbox rows created during bulk import and bump sync_epoch
                try {
                  const hasOutbox = targetConn
                    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sync_outbox'")
                    .get();
                  if (hasOutbox) {
                    targetConn.exec('DELETE FROM sync_outbox;');
                  }
                  const epochRow = targetConn
                    .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'sync_epoch'")
                    .get() as { setting_value?: string } | undefined;
                  const nextEpoch = Math.max(1, Number(epochRow?.setting_value || 0) + (isCleanCompany ? 0 : 1));
                  targetConn
                    .prepare(
                      `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('sync_epoch', ?)
                       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
                    )
                    .run(String(nextEpoch));
                } catch {
                  // non-fatal
                }

                try {
                  ActivityLoggerService.log(
                    {
                      actionType: 'CREATE',
                      moduleName: 'Utilities -> Import From Vyapar',
                      entityType: 'vyp_migration',
                      entityId: path.basename(vypFilePath),
                      description: `Migrated Vyapar backup (${resolved.sourceFormat}, ${conflictMode}, ${historicalMode}) into "${createdCompanyName}": ${stats.parties} parties, ${stats.items} items, ${stats.bankAccounts} banks, ${stats.transactions} vouchers, ${stats.lineitems} line items`,
                    },
                    targetConn
                  );
                } catch {
                  // non-fatal
                }
              });
            } finally {
              targetConn.exec('PRAGMA foreign_keys = ON;');
            }

            const reconciliation = VypReconciler.runAudit(sourceDb, targetConn);
            onProgress?.('complete', 100, 'Migration completed successfully');

            return {
              success: true,
              companyId: createdCompanyId,
              companyUuid: createdCompanyUuid || undefined,
              companyName: createdCompanyName,
              importedStats: stats,
              reconciliation,
            };
          } finally {
            sourceDb.close();
          }
        },
        onProgress
      );
    } catch (err: any) {
      console.error('[VypMigrationService] Migration error:', err);
      return failResult(err?.message || 'Unknown migration error');
    }
  }
}
