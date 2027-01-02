import fs from 'fs';
import path from 'path';
import { CompanyManager } from '../main/company-manager';
import { getDatabaseConnection, SQLiteConnection } from '../db/connection';
import { VypReconciler } from '../db/migration-vyp/vyp-reconciler';
import { withResolvedVyaparSqlite } from '../db/migration-vyp/vyb-archive';
import { applyWarehouseStockDelta, getPrimaryStoreId, reconcileAllWarehouseStock } from '../db/repositories/stock-sync';
import { resyncVoucherSequencesFromTransactions } from '../db/repositories/voucher-number';
import { ensureSearchIndexes } from './search.service';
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
            // Vyapar backups may store the business email in kb_firms.firm_email and/or kb_settings['VYAPAR.EMAILID']
            let vyaparEmailFallback = '';
            if (tableExists(sourceDb, 'kb_settings')) {
              try {
                const emailRows = getAll(
                  sourceDb,
                  "SELECT setting_value FROM kb_settings WHERE UPPER(setting_key) = 'VYAPAR.EMAILID' LIMIT 1"
                );
                vyaparEmailFallback = String(emailRows[0]?.setting_value || '').trim();
              } catch {
                // non-fatal
              }
            }
            const resolvedFirmEmail = String(sourceFirm.firm_email || vyaparEmailFallback || '').trim();
            const resolvedFirmAddress = String(sourceFirm.firm_address || '').trim();
            const resolvedFirmPincode = String(sourceFirm.firm_pincode || '').trim();
            const resolvedFirmPhone = String(sourceFirm.firm_phone || '').trim();
            const resolvedFirmState = String(sourceFirm.firm_state || '29-Karnataka').trim();
            const firmProfile: CompanyProfile = {
              firm_name: targetCompanyName || sourceFirm.firm_name || 'Imported Company',
              firm_gstin_number: sourceFirm.firm_gstin_number || undefined,
              firm_state: resolvedFirmState,
              firm_phone: resolvedFirmPhone || undefined,
              firm_email: resolvedFirmEmail || undefined,
              firm_address: resolvedFirmAddress || undefined,
              firm_invoice_prefix: sourceFirm.firm_invoice_prefix || 'INV',
              firm_invoice_number: Number(sourceFirm.firm_invoice_number) || 0,
              firm_tax_invoice_prefix: sourceFirm.firm_tax_invoice_prefix || 'TAX',
              firm_business_type: Number(sourceFirm.firm_business_type) || 1,
              firm_business_category: sourceFirm.firm_business_category || undefined,
              firm_pincode: resolvedFirmPincode || undefined,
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
            const expenseCategoryIdMap = new Map<number, number>();
            const pureExpenseHeadIds = new Set<number>();
            let fallbackExpenseCatId = 1;
            const itemIdMap = new Map<number, number>();
            const itemNameBySrcId = new Map<number, string>();
            const storeIdMap = new Map<number, number>();
            const unitIdMap = new Map<number, number>();
            const categoryIdMap = new Map<number, number>();
            const taxIdMap = new Map<number, number>();
            const bankIdMap = new Map<number, number>();
            const partyGroupIdMap = new Map<number, number>();
            const targetItemCols = getTableColumns(targetConn, 'kb_items');
            const targetNameCols = getTableColumns(targetConn, 'kb_names');
            const targetBankCols = getTableColumns(targetConn, 'kb_bank_accounts');
            const srcCollectBankId = Number(sourceFirm.firm_collect_payment_bank_id) || 0;
            const srcPrintBankId = Number(sourceFirm.firm_invoice_printing_bank_id) || 0;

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
                        resolvedFirmEmail,
                        resolvedFirmAddress,
                        resolvedFirmPincode,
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
                  } else if (!existingFirm) {
                    targetConn
                      .prepare(`
                        INSERT INTO kb_firms (
                          firm_id, firm_name, firm_gstin_number, firm_state, firm_phone,
                          firm_phone_secondary, firm_email, firm_address, firm_pincode,
                          firm_dispatch_address, firm_dispatch_pincode, firm_invoice_prefix,
                          firm_invoice_number, firm_tax_invoice_prefix, firm_tax_invoice_number,
                          firm_estimate_prefix, firm_estimate_number, firm_cash_in_prefix,
                          firm_delivery_challan_prefix, firm_bank_name, firm_bank_account_number,
                          firm_bank_ifsc_code, firm_upi_bank_account_number, firm_upi_bank_ifsc_code,
                          firm_business_category, firm_description
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                      `)
                      .run(
                        1,
                        targetCompanyName || sourceFirm.firm_name || 'My Business',
                        sourceFirm.firm_gstin_number || '',
                        sourceFirm.firm_state || '',
                        sourceFirm.firm_phone || '',
                        sourceFirm.firm_phone_secondary || '',
                        resolvedFirmEmail,
                        resolvedFirmAddress,
                        resolvedFirmPincode,
                        sourceFirm.firm_dispatch_address || '',
                        sourceFirm.firm_dispatch_pincode || '',
                        sourceFirm.firm_invoice_prefix || 'INV',
                        Number(sourceFirm.firm_invoice_number) || 1,
                        sourceFirm.firm_tax_invoice_prefix || 'TAX',
                        Number(sourceFirm.firm_tax_invoice_number) || 1,
                        sourceFirm.firm_estimate_prefix || 'EST',
                        Number(sourceFirm.firm_estimate_number) || 1,
                        sourceFirm.firm_cash_in_prefix || 'REC',
                        sourceFirm.firm_delivery_challan_prefix || 'DC',
                        sourceFirm.firm_bank_name || '',
                        sourceFirm.firm_bank_account_number || '',
                        sourceFirm.firm_bank_ifsc_code || '',
                        sourceFirm.firm_upi_bank_account_number || '',
                        sourceFirm.firm_upi_bank_ifsc_code || '',
                        sourceFirm.firm_business_category || '',
                        sourceFirm.firm_description || ''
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
                      const uShort = String(u.unit_short_name || uName).trim();
                      // Match strictly by normalized unit_name OR unit_short_name (never by colliding raw unit_id,
                      // e.g. Vyapar unit_id=22 'Pcs.' must NEVER collide with BGS pre-seeded unit_id=22 'Hur'!)
                      const exists = targetConn
                        .prepare(
                          `SELECT unit_id FROM kb_item_units
                           WHERE LOWER(TRIM(unit_name)) = LOWER(TRIM(?))
                              OR LOWER(TRIM(unit_short_name)) = LOWER(TRIM(?))
                              OR LOWER(TRIM(unit_name)) = LOWER(TRIM(?))
                           LIMIT 1`
                        )
                        .get(uName, uShort, uShort) as { unit_id: number } | undefined;
                      if (exists) {
                        if (u.unit_id != null) unitIdMap.set(Number(u.unit_id), Number(exists.unit_id));
                      } else {
                        const idTaken =
                          u.unit_id != null
                            ? (targetConn
                                .prepare('SELECT unit_id FROM kb_item_units WHERE unit_id = ? LIMIT 1')
                                .get(Number(u.unit_id)) as { unit_id: number } | undefined)
                            : undefined;
                        const requestedId = isCleanCompany && u.unit_id != null && !idTaken ? Number(u.unit_id) : null;
                        const insUnit = targetConn
                          .prepare(`
                            INSERT INTO kb_item_units (unit_id, unit_name, unit_short_name, unit_full_name_editable, unit_deletable)
                            VALUES (?, ?, ?, ?, ?)
                          `)
                          .run(
                            requestedId,
                            uName,
                            uShort,
                            u.unit_full_name_editable ?? 0,
                            u.unit_deletable ?? 1
                          );
                        const mappedUnitId = requestedId ?? (Number(insUnit.lastInsertRowid) || 1);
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
                      const tName = String(t.tax_code_name || '').trim();
                      const srcId = t.tax_code_id != null ? Number(t.tax_code_id) : null;

                      // CRITICAL: Never match target kb_tax_code by raw ID alone!
                      // Vyapar IDs (e.g. 16 = GST@5%, 20 = GST@12%) collide with BGS's seeded IDs (18%, 28%).
                      // Match strictly by (normalized name + rate), then (rate + type).
                      const existsByNameAndRate = tName
                        ? (targetConn
                            .prepare(
                              `SELECT tax_code_id FROM kb_tax_code
                               WHERE LOWER(TRIM(tax_code_name)) = LOWER(TRIM(?))
                                 AND ABS(tax_rate - ?) < 0.05
                               LIMIT 1`
                            )
                            .get(tName, tRate) as { tax_code_id: number } | undefined)
                        : undefined;
                      const existsByRateAndType = !existsByNameAndRate
                        ? (targetConn
                            .prepare(
                              `SELECT tax_code_id FROM kb_tax_code
                               WHERE ABS(tax_rate - ?) < 0.05
                                 AND COALESCE(tax_code_type, 0) = COALESCE(?, 0)
                                 AND LOWER(TRIM(COALESCE(tax_code_name, ''))) LIKE ?
                               LIMIT 1`
                            )
                            .get(
                              tRate,
                              t.tax_code_type ?? 0,
                              tName.toUpperCase().includes('IGST') ? '%igst%' : '%'
                            ) as { tax_code_id: number } | undefined)
                        : undefined;

                      const matchedTax = existsByNameAndRate || existsByRateAndType;
                      if (matchedTax) {
                        if (srcId != null) taxIdMap.set(srcId, Number(matchedTax.tax_code_id));
                      } else if (tName) {
                        // Insert with source ID only if that ID is completely free in target; otherwise auto-assign!
                        const idTaken = srcId != null
                          ? Boolean(targetConn.prepare('SELECT 1 FROM kb_tax_code WHERE tax_code_id = ?').get(srcId))
                          : true;
                        const insTax = targetConn
                          .prepare(
                            `INSERT INTO kb_tax_code (tax_code_id, tax_code_name, tax_rate, tax_code_type, tax_rate_type, is_active)
                             VALUES (?, ?, ?, ?, ?, 1)`
                          )
                          .run(
                            !idTaken && srcId != null ? srcId : null,
                            tName,
                            tRate,
                            t.tax_code_type ?? 0,
                            t.tax_rate_type ?? null
                          );
                        const mappedTaxId = Number(insTax.lastInsertRowid) || 1;
                        if (srcId != null) taxIdMap.set(srcId, mappedTaxId);
                      }
                    }
                  }
                }

  const srcItemDefaults = new Map<number, { unitId: number | null; taxId: number | null; hsn: string }>();
  if (tableExists(sourceDb, 'kb_items')) {
    const defRows = getAll(sourceDb, 'SELECT item_id, base_unit_id, item_tax_id, item_hsn_sac_code FROM kb_items');
    for (const dr of defRows) {
      const iid = Number(dr.item_id);
      if (iid > 0) {
        srcItemDefaults.set(iid, {
          unitId: dr.base_unit_id != null ? Number(dr.base_unit_id) : null,
          taxId: dr.item_tax_id != null ? Number(dr.item_tax_id) : null,
          hsn: String(dr.item_hsn_sac_code || '').trim(),
        });
      }
    }
  }

  // Preload Vyapar terms_and_conditions & tnc_txn_type_mapping so invoices & Print Settings inherit them
  const tncTextById = new Map<number, string>();
  const defaultTncByTxnType = new Map<number, string>();
  if (tableExists(sourceDb, 'terms_and_conditions')) {
    try {
      for (const tr of getAll(sourceDb, 'SELECT tnc_id, description, is_active FROM terms_and_conditions')) {
        const desc = String(tr.description || '').trim();
        if (desc) tncTextById.set(Number(tr.tnc_id), desc);
      }
      if (tableExists(sourceDb, 'tnc_txn_type_mapping')) {
        for (const tm of getAll(sourceDb, 'SELECT tnc_id, txn_type, is_default FROM tnc_txn_type_mapping ORDER BY is_default DESC, id ASC')) {
          const tt = Number(tm.txn_type);
          const txt = tncTextById.get(Number(tm.tnc_id));
          if (txt && !defaultTncByTxnType.has(tt)) defaultTncByTxnType.set(tt, txt);
        }
      }
    } catch {
      // non-fatal
    }
  }

  // Read kb_address fallback map so blank kb_names.address gets enriched from structured addresses
  const partyAddressFallbackMap = new Map<number, { address: string; pincode: string }>();
  if (tableExists(sourceDb, 'kb_address')) {
    const addrRows = getAll(sourceDb, 'SELECT name_id, address, city, pincode, state_name FROM kb_address ORDER BY address_id ASC');
    for (const ar of addrRows) {
      const nid = Number(ar.name_id);
      if (nid <= 0 || partyAddressFallbackMap.has(nid)) continue;
      const parts = [ar.address, ar.city, ar.state_name]
        .map((v) => String(v || '').trim())
        .filter(Boolean);
      if (parts.length > 0) {
        partyAddressFallbackMap.set(nid, {
          address: parts.join(', '),
          pincode: String(ar.pincode || '').trim(),
        });
      }
    }
  }

                // 2B. Import Party Groups BEFORE kb_names so partyGroupIdMap remaps all 996+ parties accurately
                if (selections.parties && tableExists(sourceDb, 'kb_party_groups') && tableExists(targetConn, 'kb_party_groups')) {
                  try {
                    const pgRows = getAll(sourceDb, 'SELECT * FROM kb_party_groups');
                    for (const r of pgRows) {
                      const gName = String(r.party_group_name || r.group_name || '').trim();
                      if (!gName) continue;
                      const srcGid = Number(r.party_group_id ?? r.group_id);
                      const ex = targetConn.prepare('SELECT group_id FROM kb_party_groups WHERE LOWER(TRIM(group_name)) = LOWER(TRIM(?)) LIMIT 1').get(gName) as { group_id: number } | undefined;
                      if (ex) {
                        partyGroupIdMap.set(srcGid, Number(ex.group_id));
                      } else {
                        const res = targetConn.prepare('INSERT INTO kb_party_groups (group_name, group_description) VALUES (?, ?)').run(gName, r.group_description || '');
                        partyGroupIdMap.set(srcGid, Number(res.lastInsertRowid));
                      }
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 3. Parties (kb_names) with Carry-Forward Balances
                if (selections.parties && tableExists(sourceDb, 'kb_names')) {
                  onProgress?.('parties', 36, 'Importing parties & opening balances...');
                  if (isCleanCompany) {
                    targetConn.exec('DELETE FROM kb_names WHERE name_id > 0;');
                  }
                  const parties = getAll(sourceDb, 'SELECT * FROM kb_names');

                  // Map true opening party balances from Vyapar txn_type IN (5=Receivable, 6=Payable)
                  // so full_history imports NEVER copy closing p.amount into kb_names.opening_balance!
                  const partyOpeningFromTxns = new Map<number, number>();
                  let hasExplicitPartyObTxns = false;
                  if (tableExists(sourceDb, 'kb_transactions')) {
                    try {
                      const obRows = getAll(
                        sourceDb,
                        `SELECT txn_name_id, txn_type, txn_cash_amount, txn_balance_amount, txn_status
                         FROM kb_transactions
                         WHERE txn_type IN (5, 6) AND COALESCE(txn_status, 1) != 4`
                      );
                      for (const obr of obRows) {
                        const pid = Number(obr.txn_name_id);
                        if (!pid) continue;
                        hasExplicitPartyObTxns = true;
                        const amt = round2((Number(obr.txn_cash_amount) || 0) + (Number(obr.txn_balance_amount) || 0));
                        const signed = Number(obr.txn_type) === 5 ? amt : -amt;
                        partyOpeningFromTxns.set(pid, round2((partyOpeningFromTxns.get(pid) || 0) + signed));
                      }
                    } catch {
                      // non-fatal
                    }
                  }

                  // Map Vyapar expense heads (kb_names where name_type = 4 or referenced by txn_type = 7)
                  // into target kb_expense_categories so P&L always captures 100% of imported expenses!
                  try {
                    const existingCats = targetConn
                      .prepare('SELECT category_id, category_name FROM kb_expense_categories')
                      .all() as Array<{ category_id: number; category_name: string }>;
                    const catByLower = new Map<string, number>();
                    for (const ec of existingCats) {
                      catByLower.set(String(ec.category_name || '').trim().toLowerCase(), Number(ec.category_id));
                    }
                    if (existingCats.length > 0) fallbackExpenseCatId = Number(existingCats[0].category_id);
                    const ensureExpCat = (rawName: string): number => {
                      const clean = String(rawName || '').trim() || 'General / Operating Expenses';
                      const key = clean.toLowerCase();
                      const hit = catByLower.get(key);
                      if (hit) return hit;
                      const res = targetConn
                        .prepare('INSERT INTO kb_expense_categories (category_name, description, is_active) VALUES (?, ?, 1)')
                        .run(clean, 'Imported from Vyapar');
                      const nid = Number(res.lastInsertRowid);
                      catByLower.set(key, nid);
                      return nid;
                    };
                    fallbackExpenseCatId = ensureExpCat('General / Operating Expenses');
                    const srcExpNames = new Set<number>();
                    const srcNonExpPartyIds = new Set<number>();
                    if (tableExists(sourceDb, 'kb_transactions')) {
                      const srcTxnCols = new Set(getAll(sourceDb, 'PRAGMA table_info(kb_transactions)').map((c: any) => String(c.name)));
                      if (srcTxnCols.has('txn_category_id')) {
                        for (const er of getAll(sourceDb, 'SELECT DISTINCT txn_category_id AS eid FROM kb_transactions WHERE txn_type = 7 AND txn_category_id IS NOT NULL')) {
                          srcExpNames.add(Number(er.eid));
                        }
                      }
                      for (const er of getAll(sourceDb, 'SELECT DISTINCT txn_name_id AS eid FROM kb_transactions WHERE txn_type = 7 AND txn_name_id IS NOT NULL')) {
                        srcExpNames.add(Number(er.eid));
                      }
                      for (const nr of getAll(sourceDb, 'SELECT DISTINCT txn_name_id AS pid FROM kb_transactions WHERE txn_type != 7 AND txn_name_id IS NOT NULL')) {
                        srcNonExpPartyIds.add(Number(nr.pid));
                      }
                    }
                    if (tableExists(sourceDb, 'kb_party_item_rate')) {
                      for (const rr of getAll(sourceDb, 'SELECT DISTINCT party_item_rate_party_id AS pid FROM kb_party_item_rate WHERE party_item_rate_party_id IS NOT NULL')) {
                        srcNonExpPartyIds.add(Number(rr.pid));
                      }
                    }
                    for (const p of parties) {
                      const pid = Number(p.name_id);
                      if (Number(p.name_type) === 4 || srcExpNames.has(pid)) {
                        expenseCategoryIdMap.set(pid, ensureExpCat(String(p.full_name || 'General / Operating Expenses')));
                        if (!srcNonExpPartyIds.has(pid)) {
                          pureExpenseHeadIds.add(pid);
                        }
                      }
                    }
                  } catch {
                    // non-fatal
                  }

                  for (const p of parties) {
                    const fullName = String(p.full_name || 'Unnamed Party').trim();
                    const gstinVal = String(p.name_gstin_number || '').trim();
                    const phoneVal = String(p.phone_number || '').trim();
                    const addrFallback = partyAddressFallbackMap.get(Number(p.name_id));
                    const resolvedAddress = String(p.address || '').trim() || addrFallback?.address || '';
                    const resolvedPincode = String(p.pincode || '').trim() || addrFallback?.pincode || '';
                    const effectiveBal = Number(p.amount) || 0;
                    const openingBal =
                      historicalMode === 'carry_forward'
                        ? effectiveBal
                        : p.opening_balance !== undefined && p.opening_balance !== null
                          ? Number(p.opening_balance) || 0
                          : hasExplicitPartyObTxns
                            ? partyOpeningFromTxns.get(Number(p.name_id)) ?? 0
                            : effectiveBal;

                    const mappedPartyGroupId =
                      p.name_group_id != null && partyGroupIdMap.has(Number(p.name_group_id))
                        ? partyGroupIdMap.get(Number(p.name_group_id))!
                        : 1;
                    const resolvedNameType = pureExpenseHeadIds.has(Number(p.name_id)) ? 4 : (p.name_type ?? 1);

                    if (!isCleanCompany) {
                      const existing = targetConn
                        .prepare(`
                          SELECT name_id FROM kb_names
                          WHERE (LOWER(TRIM(full_name)) = LOWER(TRIM(?)) AND COALESCE(name_type, 1) = ?)
                             OR (? != '' AND UPPER(TRIM(name_gstin_number)) = UPPER(TRIM(?)))
                             OR (? != '' AND TRIM(phone_number) = TRIM(?))
                          LIMIT 1
                        `)
                        .get(fullName, Number(resolvedNameType), gstinVal, gstinVal, phoneVal, phoneVal) as { name_id: number } | undefined;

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
                                credit_limit_enabled = ?,
                                party_group_id = ?
                              WHERE name_id = ?
                            `)
                            .run(
                              phoneVal,
                              p.email || '',
                              gstinVal,
                              p.name_state || '',
                              resolvedAddress,
                              p.name_shipping_address || '',
                              p.name_shipping_pincode || '',
                              gstinVal ? (p.gst_type || 'Registered') : (p.gst_type || 'Unregistered'),
                              effectiveBal,
                              Math.abs(openingBal),
                              openingBal < 0 ? 'to_pay' : 'to_receive',
                              Number(p.credit_limit) || 0,
                              Number(p.credit_limit) > 0 ? 1 : (p.credit_limit_enabled ?? 0),
                              mappedPartyGroupId,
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
                          opening_balance, opening_balance_type, gst_type, party_group_id
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                      `)
                      .run(
                        isCleanCompany ? p.name_id : null,
                        fullName,
                        p.phone_number || null,
                        p.email || null,
                        effectiveBal,
                        p.name_gstin_number || null,
                        p.name_state || null,
                        resolvedAddress || null,
                        resolvedPincode || null,
                        p.name_shipping_address || null,
                        p.name_shipping_pincode || null,
                        resolvedNameType,
                        p.name_is_active ?? 1,
                        Number(p.credit_limit) || 0,
                        Number(p.credit_limit) > 0 ? 1 : (p.credit_limit_enabled ?? 0),
                        Math.abs(openingBal),
                        openingBal < 0 ? 'to_pay' : 'to_receive',
                        gstinVal ? (p.gst_type || 'Registered') : (p.gst_type || 'Unregistered'),
                        mappedPartyGroupId
                      );
                    const newId = isCleanCompany ? Number(p.name_id) : Number(ins.lastInsertRowid);
                    partyIdMap.set(Number(p.name_id), newId);
                    if (targetNameCols.has('party_billing_name') && p.party_billing_name) {
                      targetConn.prepare('UPDATE kb_names SET party_billing_name = ? WHERE name_id = ?').run(String(p.party_billing_name), newId);
                    }
                    if (targetNameCols.has('name_verified_gstin') && p.name_verified_gstin != null) {
                      targetConn.prepare('UPDATE kb_names SET name_verified_gstin = ? WHERE name_id = ?').run(Number(p.name_verified_gstin) ? 1 : 0, newId);
                    }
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

                    // Populate optional/extended item columns when present in target schema
                    if (targetItemCols.has('item_min_wholesale_qty') && item.item_min_wholesale_qty != null) {
                      targetConn.prepare('UPDATE kb_items SET item_min_wholesale_qty = ? WHERE item_id = ?').run(Number(item.item_min_wholesale_qty) || 0, targetItemId);
                    }
                    if (targetItemCols.has('item_dis_on_mrp_for_sp') && item.item_dis_on_mrp_for_sp != null) {
                      targetConn.prepare('UPDATE kb_items SET item_dis_on_mrp_for_sp = ? WHERE item_id = ?').run(Number(item.item_dis_on_mrp_for_sp) || 0, targetItemId);
                    }
                    if (targetItemCols.has('item_dis_on_mrp_for_wp') && item.item_dis_on_mrp_for_wp != null) {
                      targetConn.prepare('UPDATE kb_items SET item_dis_on_mrp_for_wp = ? WHERE item_id = ?').run(Number(item.item_dis_on_mrp_for_wp) || 0, targetItemId);
                    }
                    if (targetItemCols.has('item_tax_type_purchase') && item.item_tax_type_purchase != null) {
                      targetConn.prepare('UPDATE kb_items SET item_tax_type_purchase = ? WHERE item_id = ?').run(Number(item.item_tax_type_purchase) || 1, targetItemId);
                    }
                    if (targetItemCols.has('secondary_unit_id') && item.secondary_unit_id != null && Number(item.secondary_unit_id) > 0) {
                      const mappedSecUnit = unitIdMap.get(Number(item.secondary_unit_id)) ?? null;
                      if (mappedSecUnit) {
                        targetConn.prepare('UPDATE kb_items SET secondary_unit_id = ? WHERE item_id = ?').run(mappedSecUnit, targetItemId);
                      }
                    }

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
                    let preferredDefaultUpi = '';
                    let preferredDefaultBankId: number | null = null;
                    let firstUpiBankId: number | null = null;
                    const importedUpiRecords: Array<{ bankId: number; upiId: string; name: string; isPreferred: boolean }> = [];
                    for (const pt of payTypes) {
                      const ptId = Number(firstDefined(pt.paymentType_id, pt.payment_type_id, 0));
                      const ptName = String(firstDefined(pt.paymentType_name, pt.payment_type_name, '')).trim();
                      const ptTypeRaw = String(pt.paymentType_type || '').toUpperCase();
                      if (!ptName) continue;
                      // Never import Vyapar's CHEQUE payment-mode stub as a fake Bank Account
                      if (ptTypeRaw === 'CHEQUE' || ptName.toLowerCase() === 'cheque') continue;
                      const accountType = ptTypeRaw === 'CASH' ? 2 : 1;
                      const openingBal = Number(pt.paymentType_opening_balance) || 0;
                      const ptUpi = isValidVpa(
                        firstDefined(
                          pt.pt_bank_upi_id,
                          pt.paymentType_upiId,
                          pt.paymentType_upi_id,
                          pt.pt_upi_id,
                          pt.upi_id,
                          pt.vpa,
                          ''
                        )
                      );
                      const isPreferredCollect = srcCollectBankId > 0 && ptId === srcCollectBankId;
                      if (ptUpi && !firstImportedUpi) firstImportedUpi = ptUpi;
                      if (ptUpi && isPreferredCollect) preferredDefaultUpi = ptUpi;

                      // Merge Vyapar's CASH payment type directly onto BGS's canonical Cash-in-Hand drawer (account_id=1)
                      // so opening balance and cash transactions never split across two duplicate cash accounts.
                      const exists =
                        accountType === 2
                          ? (targetConn
                              .prepare('SELECT account_id FROM kb_bank_accounts WHERE account_id = 1 OR account_type = 2 ORDER BY account_id ASC LIMIT 1')
                              .get() as { account_id: number } | undefined)
                          : (targetConn
                              .prepare('SELECT account_id FROM kb_bank_accounts WHERE LOWER(TRIM(account_display_name)) = LOWER(TRIM(?)) LIMIT 1')
                              .get(ptName) as { account_id: number } | undefined);

                      let mappedTargetBankId: number;
                      if (exists) {
                        mappedTargetBankId = Number(exists.account_id);
                        if (ptId > 0) bankIdMap.set(ptId, mappedTargetBankId);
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
                              mappedTargetBankId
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
                        mappedTargetBankId = Number(insBank.lastInsertRowid);
                        if (ptId > 0) bankIdMap.set(ptId, mappedTargetBankId);
                        stats.bankAccounts++;
                      }

                      if (isPreferredCollect || (srcPrintBankId > 0 && ptId === srcPrintBankId && preferredDefaultBankId === null)) {
                        preferredDefaultBankId = mappedTargetBankId;
                      }
                      if (ptUpi) {
                        if (firstUpiBankId === null) firstUpiBankId = mappedTargetBankId;
                        importedUpiRecords.push({
                          bankId: mappedTargetBankId,
                          upiId: ptUpi,
                          name: ptName,
                          isPreferred: isPreferredCollect,
                        });
                      }
                    }

                    // Mark default collect-payment bank (preferring firm_collect_payment_bank_id)
                    const chosenDefaultBankId = preferredDefaultBankId ?? firstUpiBankId;
                    if (chosenDefaultBankId && targetBankCols.has('is_default')) {
                      try {
                        targetConn.exec('UPDATE kb_bank_accounts SET is_default = 0;');
                        targetConn.prepare('UPDATE kb_bank_accounts SET is_default = 1 WHERE account_id = ?').run(chosenDefaultBankId);
                      } catch {
                        // non-fatal
                      }
                    }

                    // Upsert imported UPI IDs into business_upi_ids if table exists
                    if (importedUpiRecords.length > 0 && tableExists(targetConn, 'business_upi_ids')) {
                      const payee = String(targetCompanyName || sourceFirm.firm_name || 'Business').trim();
                      for (let i = 0; i < importedUpiRecords.length; i++) {
                        const rec = importedUpiRecords[i];
                        const isPrimary = preferredDefaultUpi ? (rec.isPreferred ? 1 : 0) : (i === 0 ? 1 : 0);
                        try {
                          const existingUpi = targetConn
                            .prepare('SELECT id FROM business_upi_ids WHERE LOWER(TRIM(upi_id)) = LOWER(TRIM(?)) LIMIT 1')
                            .get(rec.upiId) as { id: number } | undefined;
                          if (!existingUpi) {
                            targetConn
                              .prepare(`
                                INSERT INTO business_upi_ids (upi_id, payee_name, label, bank_account_id, is_primary, is_active)
                                VALUES (?, ?, ?, ?, ?, 1)
                              `)
                              .run(rec.upiId, payee, rec.name, rec.bankId, isPrimary);
                          } else if (isPrimary) {
                            targetConn.prepare('UPDATE business_upi_ids SET is_primary = 1, bank_account_id = ? WHERE id = ?').run(rec.bankId, existingUpi.id);
                          }
                        } catch {
                          // non-fatal
                        }
                      }
                    }

                    const chosenDefaultUpi = preferredDefaultUpi || firstImportedUpi;
                    if (chosenDefaultUpi) {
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
                            .run(chosenDefaultUpi);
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

                  // Read ALL Vyapar txn_payment_mapping rows per txn_id (preserves multi-mode splits)
                  const txnPayMap = new Map<number, { paymentId: number; amount: number; reference: string }>();
                  const txnAllPaymentsMap = new Map<number, Array<{ paymentId: number; amount: number; reference: string }>>();
                  if (tableExists(sourceDb, 'txn_payment_mapping')) {
                    const tpmRows = getAll(sourceDb, 'SELECT txn_id, payment_id, amount, payment_reference FROM txn_payment_mapping ORDER BY rowid ASC');
                    for (const m of tpmRows) {
                      const tid = Number(m.txn_id);
                      const pid = Number(m.payment_id);
                      if (tid > 0 && pid > 0) {
                        const amt = Number(m.amount) || 0;
                        const entry = {
                          paymentId: pid,
                          amount: amt,
                          reference: String(m.payment_reference || ''),
                        };
                        const list = txnAllPaymentsMap.get(tid) || [];
                        list.push(entry);
                        txnAllPaymentsMap.set(tid, list);
                        const prev = txnPayMap.get(tid);
                        if (!prev || amt > prev.amount) {
                          txnPayMap.set(tid, entry);
                        }
                      }
                    }
                  }

                  // Persist split payment records in txn_payment_splits (non-destructive, zero double-counting)
                  if (txnAllPaymentsMap.size > 0) {
                    try {
                      targetConn.exec(`
                        CREATE TABLE IF NOT EXISTS txn_payment_splits (
                          id INTEGER PRIMARY KEY AUTOINCREMENT,
                          txn_id INTEGER NOT NULL,
                          bank_account_id INTEGER NOT NULL,
                          amount DOUBLE NOT NULL DEFAULT 0,
                          payment_reference TEXT DEFAULT '',
                          FOREIGN KEY (txn_id) REFERENCES kb_transactions(txn_id) ON DELETE CASCADE
                        );
                        CREATE INDEX IF NOT EXISTS idx_txn_payment_splits_txn_id ON txn_payment_splits(txn_id);
                      `);
                    } catch {
                      // non-fatal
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
                    const txnTypeNum = Number(t.txn_type ?? 1);
                    const isInvoiceBillType = [1, 101, 2, 11, 12, 21, 23].includes(txnTypeNum);
                    const rawCashAmt = round2(Number(t.txn_cash_amount) || 0);
                    const originalBalAmt = round2(Number(t.txn_balance_amount) || 0);
                    const totalAmt =
                      t.txn_total_amount != null && Number(t.txn_total_amount) > 0
                        ? round2(Number(t.txn_total_amount))
                        : round2(rawCashAmt + originalBalAmt);

                    // Vyapar v112: txn_balance_amount is ORIGINAL credit at bill creation;
                    // txn_current_balance is the ACTUAL remaining unpaid balance after kb_txn_links.
                    // CRITICAL: Keep txn_cash_amount STRICTLY equal to source t.txn_cash_amount (cash/bank paid
                    // AT BILLING TIME) so linked Payment-In/Payment-Out vouchers never double-count Cash/Bank
                    // or Party Ledger balances! Display/KPI layers derive paid = MAX(cash, total - balance).
                    const hasCurrentBalance = t.txn_current_balance !== undefined && t.txn_current_balance !== null;
                    let balAmt = originalBalAmt;
                    const cashAmt = rawCashAmt;
                    if (isInvoiceBillType && hasCurrentBalance) {
                      const currBal = round2(Number(t.txn_current_balance) || 0);
                      balAmt = Math.max(0, Math.min(totalAmt, currBal));
                    }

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

                    // Preserve Vyapar txn_payment_status (1=Unpaid, 2=Partial, 3=Paid), while keeping
                    // source txn_status === 4 (Cancelled) sacred and cross-checking remaining balance.
                    const rawPayStatus = Number(t.txn_payment_status);
                    const rawTxnStatus = Number(t.txn_status);
                    let resolvedTxnStatus: number;
                    if (rawTxnStatus === 4 || rawPayStatus === 4) {
                      resolvedTxnStatus = 4;
                    } else if (isInvoiceBillType && totalAmt > 0) {
                      if (balAmt <= 0.01) {
                        resolvedTxnStatus = 3; // Paid
                      } else if (balAmt >= totalAmt - 0.01) {
                        resolvedTxnStatus = 1; // Unpaid
                      } else {
                        resolvedTxnStatus = 2; // Partial
                      }
                    } else if (rawPayStatus === 1 || rawPayStatus === 2 || rawPayStatus === 3) {
                      resolvedTxnStatus = rawPayStatus;
                    } else {
                      resolvedTxnStatus = balAmt <= 0.01 ? 3 : cashAmt > 0.01 ? 2 : 1;
                    }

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

                    const rawExpKey =
                      t.txn_category_id != null
                        ? Number(t.txn_category_id)
                        : (t.txn_name_id != null ? Number(t.txn_name_id) : null);
                    const mappedExpCatId =
                      txnTypeNum === 7
                        ? (rawExpKey != null ? (expenseCategoryIdMap.get(rawExpKey) ?? fallbackExpenseCatId) : fallbackExpenseCatId)
                        : null;
                    const resolvedTxnTerms = String(
                      t.txn_terms ||
                        (t.tnc_id != null ? tncTextById.get(Number(t.tnc_id)) : '') ||
                        defaultTncByTxnType.get(txnTypeNum) ||
                        ''
                    ).trim();

                    const insTxn = targetConn
                      .prepare(`
                        INSERT INTO kb_transactions (
                          txn_id, txn_date_created, txn_date_modified, txn_name_id, txn_firm_id,
                          txn_cash_amount, txn_balance_amount, txn_total_amount, txn_type, txn_sub_type,
                          txn_date, txn_due_date, txn_discount_percent, txn_discount_amount, txn_tax_amount,
                          txn_cgst_amount, txn_sgst_amount, txn_igst_amount, txn_cess_amount,
                          txn_ref_number_char, supplier_invoice_number, txn_status, txn_reverse_charge, txn_place_of_supply,
                          txn_round_off_amount, txn_itc_applicable, txn_eway_bill_number, txn_irn_number,
                          txn_einvoice_qr, txn_payment_type_id, bank_account_id, store_id, expense_category_id, txn_description, txn_notes, txn_terms
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                        (Number(t.txn_type) === 2 || Number(t.txn_type) === 23)
                          ? String(t.supplier_invoice_number || ref || '').trim()
                          : String(t.supplier_invoice_number || '').trim(),
                        resolvedTxnStatus,
                        t.txn_reverse_charge ?? 0,
                        t.txn_place_of_supply || null,
                        round2(Number(t.txn_round_off_amount) || 0),
                        (() => {
                          const tTypeNum = Number(t.txn_type ?? 1);
                          const rawItc = t.txn_itc_applicable;
                          if (tTypeNum === 2 || tTypeNum === 23) {
                            // In Vyapar v112, 100% of active Purchase bills store txn_itc_applicable = 0
                            // meaning Default / Eligible Inputs. Only explicit blocked/ineligible enum codes (3, 4) map to 0.
                            const itcNum = rawItc === null || rawItc === undefined ? 0 : Number(rawItc);
                            return itcNum === 3 || itcNum === 4 ? 0 : 1;
                          }
                          return rawItc ?? 1;
                        })(),
                        t.txn_eway_bill_number || null,
                        t.txn_irn_number || null,
                        t.txn_einvoice_qr || null,
                        resolvedPayTypeId,
                        resolvedBankAccountId,
                        mappedStoreId,
                        mappedExpCatId,
                        t.txn_description || null,
                        t.txn_notes || '',
                        resolvedTxnTerms
                      );
                    const newTxnId = isCleanCompany ? Number(t.txn_id) : Number(insTxn.lastInsertRowid);
                    txnIdMap.set(Number(t.txn_id), newTxnId);
                    txnInterStateMap.set(newTxnId, isInterState);

                    // Save all split payment mapping rows for this transaction (no double-counting with txn_cash_amount)
                    const allPays = txnAllPaymentsMap.get(Number(t.txn_id));
                    if (allPays && allPays.length > 0) {
                      try {
                        const insSplit = targetConn.prepare(
                          'INSERT INTO txn_payment_splits (txn_id, bank_account_id, amount, payment_reference) VALUES (?, ?, ?, ?)'
                        );
                        for (const sp of allPays) {
                          const splitAmt = round2(sp.amount);
                          if (splitAmt <= 0.01) continue; // skip zero-amount unpaid credit bill mappings
                          const mappedBid = bankIdMap.get(sp.paymentId) ?? 1;
                          insSplit.run(newTxnId, mappedBid, splitAmt, sp.reference || '');
                        }
                      } catch {
                        // non-fatal
                      }
                    }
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
                      const srcItemDef = srcItemId != null ? srcItemDefaults.get(srcItemId) : undefined;
                      const rawUnitId = l.lineitem_unit_id != null ? Number(l.lineitem_unit_id) : (srcItemDef?.unitId ?? null);
                      const mappedUnitId = rawUnitId != null
                        ? (unitIdMap.get(rawUnitId) ?? 1)
                        : 1;
                      const rawTaxId = l.lineitem_tax_id != null ? Number(l.lineitem_tax_id) : (srcItemDef?.taxId ?? null);
                      const mappedTaxId = rawTaxId != null
                        ? (taxIdMap.get(rawTaxId) ?? 1)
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

                      const resolvedLineHsn = String(
                        l.lineitem_hsn_sac_code ||
                          l.hsn_sac_code ||
                          srcItemDef?.hsn ||
                          ''
                      ).trim();
                      targetConn
                        .prepare(`
                          INSERT INTO kb_lineitems (
                            lineitem_id, lineitem_txn_id, item_id, item_name, quantity, priceperunit,
                            total_amount, lineitem_tax_amount, lineitem_tax_type, lineitem_cgst_amount,
                            lineitem_sgst_amount, lineitem_igst_amount, lineitem_taxable_amount,
                            lineitem_discount_amount, lineitem_discount_percent,
                            lineitem_unit_id, lineitem_tax_id, lineitem_mrp, lineitem_batch_number,
                            lineitem_expiry_date, lineitem_manufacturing_date, lineitem_serial_number,
                            lineitem_free_quantity, lineitem_additional_cess, lineitem_hsn_sac_code
                          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                          Number(l.lineitem_additional_cess) || 0,
                          resolvedLineHsn
                        );
                      stats.lineitems++;
                    }
                  }

                  // Linked transactions: support both BGS (kb_linked_transactions) and real Vyapar (kb_txn_links)
                  onProgress?.('payments', 80, 'Importing payment links...');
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
                    const srcTypeById = new Map<number, number>();
                    for (const tx of txns) {
                      if (tx.txn_id != null) srcTypeById.set(Number(tx.txn_id), Number(tx.txn_type ?? 0));
                    }
                    const isPaymentType = (tt?: number) => tt === 3 || tt === 4;
                    const isBillType = (tt?: number) => tt === 1 || tt === 101 || tt === 2 || tt === 5 || tt === 6 || tt === 23;
                    for (const lk of vyaparLinks) {
                      const rawId1 = Number(lk.txn_links_txn_1_id);
                      const rawId2 = Number(lk.txn_links_txn_2_id);
                      let srcTxn = txnIdMap.get(rawId1);
                      let tgtTxn = txnIdMap.get(rawId2);
                      if (!srcTxn || !tgtTxn) continue;
                      // Canonical orientation: source_txn_id = Payment (3/4), target_txn_id = Invoice/Bill (1/101/2/5/6/23)
                      const t1 = srcTypeById.get(rawId1);
                      const t2 = srcTypeById.get(rawId2);
                      if (isBillType(t1) && isPaymentType(t2)) {
                        const tmp = srcTxn;
                        srcTxn = tgtTxn;
                        tgtTxn = tmp;
                      }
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

                // 6B. Secondary Business Tables (idempotent, zero stock double-counting)
                onProgress?.('secondary', 84, 'Importing unit mappings, party rates, charges & metadata...');

                // 6B.1 Unit conversion mappings
                if (tableExists(sourceDb, 'kb_item_units_mapping') && tableExists(targetConn, 'kb_item_units_mapping')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM kb_item_units_mapping');
                    const ins = targetConn.prepare(
                      `INSERT OR IGNORE INTO kb_item_units_mapping (unit_mapping_id, item_id, base_unit_id, secondary_unit_id, conversion_rate)
                       VALUES (?, ?, ?, ?, ?)`
                    );
                    for (const r of rows) {
                      const bu = unitIdMap.get(Number(r.base_unit_id)) ?? 1;
                      const su = unitIdMap.get(Number(r.secondary_unit_id)) ?? 1;
                      ins.run(isCleanCompany ? r.unit_mapping_id : null, 0, bu, su, Number(r.conversion_rate) || 1);
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.2 Party-specific item rates -> kb_party_rates
                if (tableExists(sourceDb, 'kb_party_item_rate') && tableExists(targetConn, 'kb_party_rates')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM kb_party_item_rate');
                    const ins = targetConn.prepare(
                      `INSERT OR REPLACE INTO kb_party_rates (party_id, item_id, custom_rate) VALUES (?, ?, ?)`
                    );
                    for (const r of rows) {
                      const pid = partyIdMap.get(Number(r.party_item_rate_party_id));
                      const iid = itemIdMap.get(Number(r.party_item_rate_item_id));
                      const rate = Number(r.party_item_rate_sale_price) || Number(r.party_item_rate_purchase_price) || 0;
                      if (pid && iid && rate > 0) ins.run(pid, iid, round2(rate));
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.3 Extra charges (Shipping, Packaging, Adjustment)
                if (tableExists(sourceDb, 'kb_extra_charges') && tableExists(targetConn, 'kb_extra_charges')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM kb_extra_charges');
                    for (const r of rows) {
                      const name = String(r.extra_charges_name || r.charge_name || '').trim();
                      if (!name) continue;
                      const ex = targetConn.prepare('SELECT charge_id FROM kb_extra_charges WHERE LOWER(TRIM(charge_name)) = LOWER(TRIM(?)) LIMIT 1').get(name);
                      if (!ex) {
                        const tid = r.tax_id != null ? (taxIdMap.get(Number(r.tax_id)) ?? 1) : 1;
                        targetConn.prepare(
                          `INSERT INTO kb_extra_charges (charge_name, sac_code, default_rate, tax_code_id) VALUES (?, ?, ?, ?)`
                        ).run(name, r.sac_code || null, Number(r.default_rate) || 0, tid);
                      }
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.4 Party groups
                if (tableExists(sourceDb, 'kb_party_groups') && tableExists(targetConn, 'kb_party_groups')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM kb_party_groups');
                    for (const r of rows) {
                      const gName = String(r.party_group_name || r.group_name || '').trim();
                      if (!gName) continue;
                      const ex = targetConn.prepare('SELECT group_id FROM kb_party_groups WHERE LOWER(TRIM(group_name)) = LOWER(TRIM(?)) LIMIT 1').get(gName) as { group_id: number } | undefined;
                      if (ex) {
                        partyGroupIdMap.set(Number(r.party_group_id ?? r.group_id), Number(ex.group_id));
                      } else {
                        const res = targetConn.prepare('INSERT INTO kb_party_groups (group_name, group_description) VALUES (?, ?)').run(gName, r.group_description || '');
                        partyGroupIdMap.set(Number(r.party_group_id ?? r.group_id), Number(res.lastInsertRowid));
                      }
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.5 Tax group-to-component mappings
                if (tableExists(sourceDb, 'kb_tax_mapping') && tableExists(targetConn, 'kb_tax_mapping')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM kb_tax_mapping');
                    if (isCleanCompany && rows.length > 0) targetConn.exec('DELETE FROM kb_tax_mapping;');
                    const ins = targetConn.prepare(
                      `INSERT OR IGNORE INTO kb_tax_mapping (tax_mapping_group_id, tax_mapping_code_id) VALUES (?, ?)`
                    );
                    for (const r of rows) {
                      const gid = taxIdMap.get(Number(r.tax_mapping_group_id));
                      const cid = taxIdMap.get(Number(r.tax_mapping_code_id));
                      if (gid && cid) ins.run(gid, cid);
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.6 Item adjustments (HISTORY ONLY — never double-apply onto kb_items.item_stock_quantity!)
                if (tableExists(sourceDb, 'kb_item_adjustments') && tableExists(targetConn, 'kb_item_adjustments')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM kb_item_adjustments');
                    const ins = targetConn.prepare(
                      `INSERT INTO kb_item_adjustments (item_id, adjustment_type, quantity, unit_id, unit_price, total_value, adjustment_reason, adjustment_date)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
                    );
                    for (const r of rows) {
                      const iid = itemIdMap.get(Number(r.item_adj_item_id));
                      if (!iid) continue;
                      const qty = Number(r.item_adj_quantity) || 0;
                      const price = Number(r.item_adj_atprice) || 0;
                      const adjType = Number(r.item_adj_type) === 2 ? 'reduce' : 'add';
                      const uid = r.item_adj_unit_id != null ? (unitIdMap.get(Number(r.item_adj_unit_id)) ?? 1) : 1;
                      ins.run(iid, adjType, Math.abs(qty), uid, price, round2(Math.abs(qty) * price), String(r.item_adj_description || 'Imported adjustment'), normalizeDateStr(r.item_adj_date));
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.7 CoA other_accounts (avoid duplicating seeded system accounts)
                if (tableExists(sourceDb, 'other_accounts') && tableExists(targetConn, 'chart_of_accounts')) {
                  try {
                    const rows = getAll(sourceDb, 'SELECT * FROM other_accounts');
                    for (const r of rows) {
                      const aName = String(r.name || '').trim();
                      if (!aName) continue;
                      const ex = targetConn.prepare('SELECT account_id FROM chart_of_accounts WHERE LOWER(TRIM(account_name)) = LOWER(TRIM(?)) LIMIT 1').get(aName);
                      if (ex) continue;
                      const rawType = Number(r.account_type) || 0;
                      const acctType =
                        rawType >= 100 && rawType < 200 ? 'ASSET' :
                        rawType >= 200 && rawType < 300 ? 'LIABILITY' :
                        rawType >= 300 && rawType < 400 ? 'EQUITY' :
                        rawType >= 400 && rawType < 500 ? 'INCOME' : 'EXPENSE';
                      const code = `VYP_${Number(r.id) || Math.floor(Math.random() * 100000)}`;
                      targetConn.prepare(
                        `INSERT OR IGNORE INTO chart_of_accounts (account_code, account_name, account_type, current_balance, is_system, is_active)
                         VALUES (?, ?, ?, ?, 0, 1)`
                      ).run(code, aName, acctType, round2(Number(r.opening_balance) || 0));
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.8 Lightweight lossless metadata tables (kb_address, payment terms, TDS, T&C, custom fields, UDF, images)
                const copySimpleTable = (
                  srcTable: string,
                  dstTable: string,
                  createSql: string,
                  cols: string[],
                  mapRow: (r: any) => any[] | null
                ) => {
                  if (!tableExists(sourceDb, srcTable)) return;
                  try {
                    targetConn.exec(createSql);
                    const rows = getAll(sourceDb, `SELECT * FROM "${srcTable}"`);
                    if (isCleanCompany && rows.length > 0) targetConn.exec(`DELETE FROM "${dstTable}";`);
                    const placeholders = cols.map(() => '?').join(', ');
                    const ins = targetConn.prepare(`INSERT OR IGNORE INTO "${dstTable}" (${cols.join(', ')}) VALUES (${placeholders})`);
                    for (const r of rows) {
                      const vals = mapRow(r);
                      if (vals) ins.run(...vals);
                    }
                  } catch {
                    // non-fatal
                  }
                };

                copySimpleTable(
                  'kb_address',
                  'kb_party_addresses',
                  `CREATE TABLE IF NOT EXISTS kb_party_addresses (
                    address_id INTEGER PRIMARY KEY,
                    name_id INTEGER NOT NULL,
                    address_type INTEGER DEFAULT 1,
                    address TEXT DEFAULT '',
                    city TEXT DEFAULT '',
                    pincode TEXT DEFAULT '',
                    state_name TEXT DEFAULT '',
                    country TEXT DEFAULT 'India'
                  );`,
                  ['address_id', 'name_id', 'address_type', 'address', 'city', 'pincode', 'state_name', 'country'],
                  (r) => {
                    const pid = partyIdMap.get(Number(r.name_id));
                    if (!pid) return null;
                    return [r.address_id, pid, Number(r.address_type) || 1, r.address || '', r.city || '', r.pincode || '', r.state_name || '', r.country || 'India'];
                  }
                );

                copySimpleTable(
                  'kb_payment_terms',
                  'kb_payment_terms',
                  `CREATE TABLE IF NOT EXISTS kb_payment_terms (
                    payment_term_id INTEGER PRIMARY KEY,
                    term_name TEXT NOT NULL,
                    term_days INTEGER DEFAULT 0,
                    is_default INTEGER DEFAULT 0
                  );`,
                  ['payment_term_id', 'term_name', 'term_days', 'is_default'],
                  (r) => [r.payment_term_id, String(r.term_name || 'Due on Receipt'), Number(r.term_days) || 0, r.is_default ? 1 : 0]
                );

                copySimpleTable(
                  'tds_tax_rates',
                  'tds_tax_rates',
                  `CREATE TABLE IF NOT EXISTS tds_tax_rates (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    percentage REAL DEFAULT 0,
                    section_id INTEGER DEFAULT 0
                  );`,
                  ['id', 'name', 'percentage', 'section_id'],
                  (r) => [r.id, String(r.name || ''), Number(r.percentage) || 0, Number(r.section_id) || 0]
                );

                copySimpleTable(
                  'terms_and_conditions',
                  'terms_and_conditions',
                  `CREATE TABLE IF NOT EXISTS terms_and_conditions (
                    tnc_id INTEGER PRIMARY KEY,
                    header TEXT DEFAULT '',
                    description TEXT DEFAULT '',
                    is_active INTEGER DEFAULT 1
                  );`,
                  ['tnc_id', 'header', 'description', 'is_active'],
                  (r) => [r.tnc_id, String(r.header || ''), String(r.description || ''), r.is_active ? 1 : 0]
                );

                copySimpleTable(
                  'tnc_txn_type_mapping',
                  'tnc_txn_type_mapping',
                  `CREATE TABLE IF NOT EXISTS tnc_txn_type_mapping (
                    id INTEGER PRIMARY KEY,
                    tnc_id INTEGER NOT NULL,
                    txn_type INTEGER NOT NULL,
                    is_default INTEGER DEFAULT 0
                  );`,
                  ['id', 'tnc_id', 'txn_type', 'is_default'],
                  (r) => [r.id, Number(r.tnc_id), Number(r.txn_type), r.is_default ? 1 : 0]
                );

                copySimpleTable(
                  'kb_custom_fields',
                  'kb_custom_fields',
                  `CREATE TABLE IF NOT EXISTS kb_custom_fields (
                    custom_field_id INTEGER PRIMARY KEY,
                    display_name TEXT DEFAULT '',
                    field_type INTEGER DEFAULT 1,
                    visibility INTEGER DEFAULT 0
                  );`,
                  ['custom_field_id', 'display_name', 'field_type', 'visibility'],
                  (r) => [r.custom_field_id, String(r.custom_field_display_name || ''), Number(r.custom_field_type) || 1, Number(r.custom_field_visibility) || 0]
                );

                copySimpleTable(
                  'kb_udf_fields',
                  'kb_udf_fields',
                  `CREATE TABLE IF NOT EXISTS kb_udf_fields (
                    udf_field_id INTEGER PRIMARY KEY,
                    field_name TEXT DEFAULT '',
                    field_type INTEGER DEFAULT 0,
                    data_type INTEGER DEFAULT 0,
                    print_on_invoice INTEGER DEFAULT 0,
                    txn_type INTEGER DEFAULT 0,
                    status INTEGER DEFAULT 0
                  );`,
                  ['udf_field_id', 'field_name', 'field_type', 'data_type', 'print_on_invoice', 'txn_type', 'status'],
                  (r) => [r.udf_field_id, String(r.udf_field_name || ''), Number(r.udf_field_type) || 0, Number(r.udf_field_data_type) || 0, Number(r.udf_print_on_invoice) || 0, Number(r.udf_txn_type) || 0, Number(r.udf_field_status) || 0]
                );

                copySimpleTable(
                  'kb_item_images',
                  'kb_item_images',
                  `CREATE TABLE IF NOT EXISTS kb_item_images (
                    item_image_id INTEGER PRIMARY KEY,
                    item_id INTEGER NOT NULL,
                    image_blob BLOB
                  );`,
                  ['item_image_id', 'item_id', 'image_blob'],
                  (r) => {
                    const iid = itemIdMap.get(Number(r.item_id));
                    if (!iid || !r.item_image_bitmap) return null;
                    return [r.item_image_id, iid, r.item_image_bitmap];
                  }
                );

                // History/tracking tables ONLY — strictly non-additive to kb_items.item_stock_quantity
                copySimpleTable(
                  'kb_item_stock_tracking',
                  'kb_item_stock_tracking',
                  `CREATE TABLE IF NOT EXISTS kb_item_stock_tracking (
                    ist_id INTEGER PRIMARY KEY,
                    item_id INTEGER NOT NULL,
                    batch_number TEXT DEFAULT '',
                    serial_number TEXT DEFAULT '',
                    mrp REAL DEFAULT 0,
                    expiry_date TEXT,
                    manufacturing_date TEXT,
                    size TEXT DEFAULT '',
                    current_quantity REAL DEFAULT 0,
                    opening_quantity REAL DEFAULT 0,
                    ist_type INTEGER DEFAULT 0
                  );`,
                  ['ist_id', 'item_id', 'batch_number', 'serial_number', 'mrp', 'expiry_date', 'manufacturing_date', 'size', 'current_quantity', 'opening_quantity', 'ist_type'],
                  (r) => {
                    const iid = itemIdMap.get(Number(r.ist_item_id));
                    if (!iid) return null;
                    return [
                      r.ist_id,
                      iid,
                      r.ist_batch_number || '',
                      r.ist_serial_number || '',
                      Number(r.ist_mrp) || 0,
                      r.ist_expiry_date || null,
                      r.ist_manufacturing_date || null,
                      r.ist_size || '',
                      Number(r.ist_current_quantity) || 0,
                      Number(r.ist_opening_quantity) || 0,
                      Number(r.ist_type) || 0,
                    ];
                  }
                );

                copySimpleTable(
                  'kb_adjustment_ist_mapping',
                  'kb_adjustment_ist_mapping',
                  `CREATE TABLE IF NOT EXISTS kb_adjustment_ist_mapping (
                    id INTEGER PRIMARY KEY,
                    ist_id INTEGER NOT NULL,
                    adjustment_id INTEGER NOT NULL,
                    qty REAL DEFAULT 0
                  );`,
                  ['id', 'ist_id', 'adjustment_id', 'qty'],
                  (r) => [
                    r.adjustment_ist_mapping_id,
                    Number(r.adjustment_ist_mapping_ist_id) || 0,
                    Number(r.adjustment_ist_mapping_adjustment_id) || 0,
                    Number(r.adjustment_ist_mapping_qty) || 0,
                  ]
                );

                // 6B.8B Sync Vyapar kb_item_stock_tracking (MRP / Batch / Expiry lots) -> live kb_item_batches
                if (tableExists(targetConn, 'kb_item_stock_tracking') && tableExists(targetConn, 'kb_item_batches')) {
                  try {
                    const istRows = targetConn.prepare('SELECT * FROM kb_item_stock_tracking').all() as any[];
                    const batchCheck = targetConn.prepare(
                      'SELECT batch_id FROM kb_item_batches WHERE item_id = ? AND store_id = ? AND batch_number = ? LIMIT 1'
                    );
                    const batchIns = targetConn.prepare(
                      `INSERT INTO kb_item_batches (
                        item_id, store_id, batch_number, mfg_date, expiry_date, mrp, purchase_price, sale_price, available_qty, is_active
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
                    );
                    const markTrackBatch = targetConn.prepare('UPDATE kb_items SET track_batch = 1 WHERE item_id = ?');
                    const getItemPrices = targetConn.prepare('SELECT item_purchase_unit_price, item_sale_unit_price FROM kb_items WHERE item_id = ?');
                    const trackedIds = new Set<number>();
                    for (const r of istRows) {
                      const iid = Number(r.item_id);
                      if (!iid) continue;
                      const rawBatch = String(r.batch_number || '').trim();
                      const rawExp = String(r.expiry_date || '').trim();
                      const mrpVal = Number(r.mrp) || 0;
                      if (!rawBatch && !rawExp && mrpVal <= 0) continue;
                      const batchNum = rawBatch || (rawExp ? `EXP-${rawExp.slice(0, 10)}` : `MRP-${mrpVal}`);
                      if (batchCheck.get(iid, defaultTargetStoreId, batchNum)) continue;
                      const prices = getItemPrices.get(iid) as { item_purchase_unit_price?: number; item_sale_unit_price?: number } | undefined;
                      if (!prices) continue;
                      batchIns.run(
                        iid,
                        defaultTargetStoreId,
                        batchNum,
                        r.manufacturing_date ? String(r.manufacturing_date).slice(0, 10) : null,
                        rawExp ? rawExp.slice(0, 10) : null,
                        mrpVal,
                        Number(prices.item_purchase_unit_price) || 0,
                        Number(prices.item_sale_unit_price) || 0,
                        Number(r.current_quantity) || 0
                      );
                      if (rawBatch || rawExp) trackedIds.add(iid);
                    }
                    for (const iid of trackedIds) markTrackBatch.run(iid);
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.8C Import Vyapar recycle_bin (strictly isolated with txn_status=4, is_deleted=1 — zero active/accounting leak!)
                if (selections.historicalTransactions && historicalMode === 'full_history' && tableExists(sourceDb, 'recycle_bin') && tableExists(targetConn, 'kb_transactions')) {
                  try {
                    const rbRows = getAll(sourceDb, 'SELECT * FROM recycle_bin');
                    const insRbTxn = targetConn.prepare(`
                      INSERT INTO kb_transactions (
                        txn_date_created, txn_date_modified, txn_name_id, txn_firm_id,
                        txn_cash_amount, txn_balance_amount, txn_total_amount, txn_type, txn_sub_type,
                        txn_date, txn_ref_number_char, txn_status, is_deleted, txn_description
                      ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 4, 1, ?)
                    `);
                    const insRbLine = targetConn.prepare(`
                      INSERT INTO kb_lineitems (
                        lineitem_txn_id, item_id, item_name, quantity, priceperunit,
                        total_amount, lineitem_tax_amount, lineitem_unit_id, lineitem_tax_id,
                        lineitem_hsn_sac_code, is_deleted
                      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
                    `);
                    for (const rb of rbRows) {
                      let parsed: any = null;
                      try {
                        parsed = JSON.parse(String(rb.txn_data_json || ''));
                      } catch {
                        continue;
                      }
                      const kt = parsed?.kb_transaction;
                      if (!kt) continue;
                      const srcPid = kt.txn_name_id != null ? Number(kt.txn_name_id) : null;
                      const mappedPid = srcPid && partyIdMap.has(srcPid) ? partyIdMap.get(srcPid)! : null;
                      const cashA = round2(Number(kt.txn_cash_amount) || 0);
                      const balA = round2(Number(kt.txn_balance_amount) || 0);
                      const totA = round2(Number(kt.txn_total_amount) || (cashA + balA));
                      const delDate = String(rb.txn_deleted_date || kt.txn_date_created || kt.txn_date || '').trim() || new Date().toISOString();
                      const dOnly = normalizeDateStr(kt.txn_date || rb.txn_date || delDate);
                      const res = insRbTxn.run(
                        normalizeSqliteUtcIso(kt.txn_date_created) || delDate,
                        delDate,
                        mappedPid,
                        cashA,
                        balA,
                        totA,
                        Number(kt.txn_type ?? rb.txn_type ?? 1),
                        Number(kt.txn_sub_type ?? 1),
                        dOnly,
                        String(kt.txn_ref_number_char || `RB-${rb.id}`).trim(),
                        String(kt.txn_description || 'Imported from Vyapar Recycle Bin').trim()
                      );
                      const rbTxnId = Number(res.lastInsertRowid);
                      const rbLines = Array.isArray(parsed?.kb_lineitems) ? parsed.kb_lineitems : [];
                      for (const li of rbLines) {
                        const sIid = li.item_id != null ? Number(li.item_id) : null;
                        const mIid = sIid && itemIdMap.has(sIid) ? itemIdMap.get(sIid)! : null;
                        const def = sIid ? srcItemDefaults.get(sIid) : undefined;
                        insRbLine.run(
                          rbTxnId,
                          mIid,
                          String(li.item_name || 'Deleted Item').trim(),
                          Number(li.quantity) || 0,
                          Number(li.priceperunit) || 0,
                          Number(li.total_amount) || 0,
                          Number(li.lineitem_tax_amount) || 0,
                          unitIdMap.get(Number(li.lineitem_unit_id ?? def?.unitId ?? 1)) ?? 1,
                          taxIdMap.get(Number(li.lineitem_tax_id ?? def?.taxId ?? 1)) ?? 1,
                          String(li.lineitem_hsn_sac_code || def?.hsn || '').trim()
                        );
                      }
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 6B.9 Safe business-precision flags from kb_settings (never overwrite printer/sync/theme settings)
                if (tableExists(sourceDb, 'kb_settings') && tableExists(targetConn, 'kb_settings')) {
                  try {
                    const SAFE_SETTING_KEYS = new Set([
                      'AMOUNTDECIMALNUMBER',
                      'QUANTITYDECIMALNUMBER',
                      'NOOFDECIMALINPERCENTAGE',
                      'ISROUNDOFFENABLED',
                      'ROUNDOFFTYPE',
                      'GSTR1_TURNOVER_RANGE',
                      'WHOLESALEPRICE',
                      'FREEQTYENABLED',
                      'ITEMMRPENABLED',
                      'ITEMCALCULATESALEFROMMRPANDDISCOUNT',
                      'SALEINVOICETERMSANDCONDITIONS',
                      'VYAPAR.SALEINVOICETERMSANDCONDITIONS',
                      'VYAPAR.TERMSANDCONDITIONS',
                    ]);
                    const srcSettings = getAll(sourceDb, 'SELECT setting_key, setting_value FROM kb_settings');
                    const upsertSetting = targetConn.prepare(
                      `INSERT INTO kb_settings (setting_key, setting_value) VALUES (?, ?)
                       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
                    );
                    for (const s of srcSettings) {
                      const k = String(s.setting_key || '').trim();
                      if (SAFE_SETTING_KEYS.has(k) && s.setting_value != null) {
                        upsertSetting.run(`vyp_${k.toLowerCase()}`, String(s.setting_value));
                      }
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // Seed default Terms & Conditions into kb_settings / print_config_v2 whenever Vyapar T&C exists
                if (tableExists(targetConn, 'kb_settings')) {
                  try {
                    const readSetting = (key: string): string => {
                      const r = targetConn
                        .prepare('SELECT setting_value FROM kb_settings WHERE setting_key = ?')
                        .get(key) as { setting_value?: string } | undefined;
                      return String(r?.setting_value || '').trim();
                    };
                    const saleDefaultTnc =
                      defaultTncByTxnType.get(1) ||
                      readSetting('vyp_vyapar.saleinvoicetermsandconditions') ||
                      readSetting('vyp_saleinvoicetermsandconditions') ||
                      readSetting('vyp_vyapar.termsandconditions');
                    if (saleDefaultTnc) {
                      const upsertTnc = targetConn.prepare(
                        `INSERT INTO kb_settings (setting_key, setting_value) VALUES (?, ?)
                         ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
                      );
                      upsertTnc.run('vyp_default_terms', saleDefaultTnc);
                      const existingPrintCfgRow = targetConn
                        .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'print_config_v2'")
                        .get() as { setting_value?: string } | undefined;
                      if (existingPrintCfgRow?.setting_value) {
                        try {
                          const parsedCfg = JSON.parse(existingPrintCfgRow.setting_value);
                          if (!String(parsedCfg.defaultTerms || '').trim()) parsedCfg.defaultTerms = saleDefaultTnc;
                          if (!String(parsedCfg.termsAndConditionsText || '').trim()) parsedCfg.termsAndConditionsText = saleDefaultTnc;
                          upsertTnc.run('print_config_v2', JSON.stringify(parsedCfg));
                        } catch {
                          // non-fatal
                        }
                      }
                    }
                  } catch {
                    // non-fatal
                  }
                }

                // 7. Reconcile multi-warehouse stock parity, payment status, ANALYZE & audit log
                if (selections.items) {
                  onProgress?.('reconciling', 88, 'Reconciling stock & balances...');
                  reconcileAllWarehouseStock(targetConn);
                }

                // Backfill header txn_tax_amount & GST split from imported line items when source header tax was 0/null
                // (Vyapar ITEMWISETAXENABLED='1' stores all GST exclusively in kb_lineitems.lineitem_tax_amount).
                targetConn.exec(`
                  UPDATE kb_transactions
                  SET
                    txn_tax_amount = COALESCE((
                      SELECT ROUND(SUM(li.lineitem_tax_amount), 2)
                      FROM kb_lineitems li
                      WHERE li.lineitem_txn_id = kb_transactions.txn_id
                    ), 0),
                    txn_cgst_amount = CASE
                      WHEN COALESCE(txn_cgst_amount, 0) = 0 AND COALESCE(txn_sgst_amount, 0) = 0 AND COALESCE(txn_igst_amount, 0) = 0
                      THEN COALESCE((
                        SELECT ROUND(SUM(li.lineitem_cgst_amount), 2)
                        FROM kb_lineitems li
                        WHERE li.lineitem_txn_id = kb_transactions.txn_id
                      ), 0)
                      ELSE txn_cgst_amount
                    END,
                    txn_sgst_amount = CASE
                      WHEN COALESCE(txn_cgst_amount, 0) = 0 AND COALESCE(txn_sgst_amount, 0) = 0 AND COALESCE(txn_igst_amount, 0) = 0
                      THEN COALESCE((
                        SELECT ROUND(SUM(li.lineitem_sgst_amount), 2)
                        FROM kb_lineitems li
                        WHERE li.lineitem_txn_id = kb_transactions.txn_id
                      ), 0)
                      ELSE txn_sgst_amount
                    END,
                    txn_igst_amount = CASE
                      WHEN COALESCE(txn_cgst_amount, 0) = 0 AND COALESCE(txn_sgst_amount, 0) = 0 AND COALESCE(txn_igst_amount, 0) = 0
                      THEN COALESCE((
                        SELECT ROUND(SUM(li.lineitem_igst_amount), 2)
                        FROM kb_lineitems li
                        WHERE li.lineitem_txn_id = kb_transactions.txn_id
                      ), 0)
                      ELSE txn_igst_amount
                    END
                  WHERE COALESCE(txn_tax_amount, 0) = 0
                    AND EXISTS (
                      SELECT 1 FROM kb_lineitems li
                      WHERE li.lineitem_txn_id = kb_transactions.txn_id
                        AND li.lineitem_tax_amount > 0
                    );
                `);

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

            onProgress?.('indexes', 89, 'Building composite SQLite indexes for instant queries...');
            try {
              const { ensurePerformanceIndexes } = require('../db/perf-indexes');
              ensurePerformanceIndexes(targetConn);
            } catch {
              // non-fatal
            }
            onProgress?.('reconciling', 92, 'Reconciling canonical bill numbers & GST ITC...');
            try {
              const { repairCanonicalInvoiceNumbers } = require('../db/repositories/anomalies.repo');
              repairCanonicalInvoiceNumbers(targetConn);
            } catch {
              // non-fatal
            }
            try {
              const { repairCoaMetadata, syncOpeningBalanceJournals } = require('../db/repositories/ledger-posting');
              repairCoaMetadata(targetConn);
              syncOpeningBalanceJournals(targetConn);
            } catch {
              // non-fatal
            }
            try {
              const { BankingRepository } = require('../db/repositories/banking.repo');
              const bankingRepo = new BankingRepository(targetConn);
              const activeBankIds = targetConn
                .prepare('SELECT account_id FROM kb_bank_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0')
                .all() as Array<{ account_id: number }>;
              for (const ab of activeBankIds) {
                bankingRepo.syncAccountBalanceFromLedger(Number(ab.account_id));
              }
            } catch {
              // non-fatal
            }
            onProgress?.('indexes', 94, 'Building FTS5 instant search index...');
            try {
              ensureSearchIndexes(targetConn);
            } catch {
              // non-fatal
            }
            onProgress?.('finalizing', 97, 'Running ANALYZE, query optimizer & WAL checkpoint...');
            try {
              targetConn.exec('ANALYZE;');
              targetConn.exec('PRAGMA optimize;');
              targetConn.exec('PRAGMA wal_checkpoint(TRUNCATE);');
            } catch {
              // non-fatal
            }

            // Keep companies.json registry & print-metadata settings in sync cleanly
            if (selections.companyProfile && tableExists(targetConn, 'kb_settings')) {
              try {
                const upsertMeta = targetConn.prepare(
                  `INSERT INTO kb_settings (setting_key, setting_value) VALUES (?, ?)
                   ON CONFLICT(setting_key) DO UPDATE SET setting_value = CASE
                     WHEN COALESCE(TRIM(kb_settings.setting_value), '') = '' THEN excluded.setting_value
                     ELSE kb_settings.setting_value
                   END`
                );
                if (resolvedFirmEmail) upsertMeta.run('company_email', resolvedFirmEmail);
                if (resolvedFirmAddress) upsertMeta.run('company_address', resolvedFirmAddress);
                if (resolvedFirmPincode) upsertMeta.run('company_pincode', resolvedFirmPincode);
                if (resolvedFirmPhone) upsertMeta.run('company_phone', resolvedFirmPhone);
                if (sourceFirm.firm_gstin_number) upsertMeta.run('company_gstin', String(sourceFirm.firm_gstin_number).trim());
                if (resolvedFirmState) upsertMeta.run('company_state', resolvedFirmState);
              } catch {
                // non-fatal
              }
            }
            if (companyManager && createdCompanyId && createdCompanyId !== 'explicit-target' && sourceFirm.firm_name) {
              try {
                companyManager.syncImportedCompanyProfile(createdCompanyId, {
                  name: targetCompanyName || String(sourceFirm.firm_name).trim(),
                  gstin: sourceFirm.firm_gstin_number ? String(sourceFirm.firm_gstin_number).trim() : undefined,
                  state: resolvedFirmState || undefined,
                  phone: resolvedFirmPhone || undefined,
                  email: resolvedFirmEmail || undefined,
                  address: resolvedFirmAddress || undefined,
                  pincode: resolvedFirmPincode || undefined,
                });
                createdCompanyName = targetCompanyName || String(sourceFirm.firm_name).trim();
              } catch {
                // non-fatal
              }
            }

            const reconciliation = VypReconciler.runAudit(sourceDb, targetConn);
            try {
              const { checkpointWal } = require('../db/connection');
              checkpointWal(targetConn);
            } catch {
              // non-fatal post-import WAL checkpoint
            }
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
