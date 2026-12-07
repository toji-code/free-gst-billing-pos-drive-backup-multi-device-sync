import fs from 'fs';
import path from 'path';
import { CompanyManager } from '../main/company-manager';
import { getDatabaseConnection, SQLiteConnection } from '../db/connection';
import { VypReconciler } from '../db/migration-vyp/vyp-reconciler';
import { applyWarehouseStockDelta, getPrimaryStoreId, reconcileAllWarehouseStock } from '../db/repositories/stock-sync';
import { ActivityLoggerService } from './activity-logger.service';
import { CompanyProfile } from '../../src/types/company';
import {
  VypImportOptions,
  VypImportResult,
  VypPreviewSummary,
} from '../../src/types/migration';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const initSqlJs = require('sql.js');

function getAll(db: any, query: string): any[] {
  try {
    const stmt = db.prepare(query);
    const rows: any[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  } catch {
    return [];
  }
}

function getScalar(db: any, query: string, field = 'val'): number {
  try {
    const stmt = db.prepare(query);
    if (stmt.step()) {
      const obj = stmt.getAsObject();
      stmt.free();
      return Number(obj[field]) || 0;
    }
    stmt.free();
    return 0;
  } catch {
    return 0;
  }
}

function tableExists(db: any, tableName: string): boolean {
  try {
    const stmt = db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='${tableName.replace(/'/g, '')}'`
    );
    const has = stmt.step();
    stmt.free();
    return has;
  } catch {
    return false;
  }
}

export class VypMigrationService {
  /**
   * Opens any .vyp / .sqlite file in strict READ-ONLY memory mode.
   * Never opens a write lock or mutates the source file on disk.
   */
  public static async inspectVypFile(vypFilePath: string): Promise<VypPreviewSummary> {
    const fileName = path.basename(vypFilePath);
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

    const fileStats = fs.statSync(vypFilePath);
    const fileSizeBytes = fileStats.size;

    const headerBuffer = Buffer.alloc(16);
    const fd = fs.openSync(vypFilePath, 'r');
    try {
      fs.readSync(fd, headerBuffer, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }

    const magic = headerBuffer.toString('utf-8', 0, 15);
    if (!magic.startsWith('SQLite format 3')) {
      return emptySummary('Invalid file format: Not a valid SQLite 3 database (.vyp)', fileSizeBytes);
    }

    try {
      const SQL = await initSqlJs();
      // Strict read-only copy into WASM memory
      const fileBuffer = fs.readFileSync(vypFilePath);
      const db = new SQL.Database(fileBuffer);

      try {
        let companyName = 'Migrated Company';
        let gstin = '';
        let state = '';
        let phone = '';
        let address = '';

        if (tableExists(db, 'kb_firms')) {
          const firmRows = getAll(
            db,
            'SELECT firm_name, firm_gstin_number, firm_state, firm_phone, firm_address FROM kb_firms LIMIT 1'
          );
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
          const partyRows = getAll(
            db,
            'SELECT name_type, amount, name_is_active FROM kb_names'
          );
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

        const totalItems = tableExists(db, 'kb_items')
          ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_items', 'val')
          : 0;
        const totalStockQuantity = tableExists(db, 'kb_items')
          ? getScalar(db, 'SELECT COALESCE(SUM(item_stock_quantity), 0) as val FROM kb_items', 'val')
          : 0;
        const totalStockValue = tableExists(db, 'kb_items')
          ? getScalar(db, 'SELECT COALESCE(SUM(item_stock_value), 0) as val FROM kb_items', 'val')
          : 0;

        let totalTransactions = 0;
        let totalInvoices = 0;
        if (tableExists(db, 'kb_transactions')) {
          const txnCounts = getAll(db, 'SELECT COUNT(*) as cnt, txn_type FROM kb_transactions GROUP BY txn_type');
          for (const row of txnCounts) {
            const c = Number(row.cnt) || 0;
            totalTransactions += c;
            if (Number(row.txn_type) === 1) totalInvoices += c;
          }
        }

        const totalBankAccounts = tableExists(db, 'kb_bank_accounts')
          ? getScalar(db, 'SELECT COUNT(*) as val FROM kb_bank_accounts', 'val')
          : 0;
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

        return {
          fileName,
          fileSizeBytes,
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
    } catch (err: any) {
      return emptySummary(`Failed to inspect .vyp file: ${err?.message || 'Unknown error'}`, fileSizeBytes);
    }
  }

  /**
   * Executes an atomic SQLite migration from a read-only .vyp file into either
   * a fresh company database OR the active SQLite database (with skip/update conflict resolution).
   */
  public static async migrateVypDatabase(
    options: VypImportOptions,
    companyManager?: CompanyManager,
    explicitTargetConn?: SQLiteConnection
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

    if (!fs.existsSync(vypFilePath)) {
      throw new Error(`Source .vyp file not found at: ${vypFilePath}`);
    }

    const SQL = await initSqlJs();
    const sourceBuffer = fs.readFileSync(vypFilePath);
    const sourceDb = new SQL.Database(sourceBuffer);

    let createdCompanyId = '';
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

    try {
      const firmRows = getAll(sourceDb, 'SELECT * FROM kb_firms LIMIT 1');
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
        createdCompanyName = companyMeta.name;
        targetConn = getDatabaseConnection();
      } else {
        targetConn = getDatabaseConnection();
        const activeMeta = companyManager?.getActiveCompany();
        createdCompanyId = activeMeta?.id || 'active-company';
        createdCompanyName = activeMeta?.name || firmProfile.firm_name;
      }

      const isCleanCompany = conflictMode === 'clean_company';
      const partyIdMap = new Map<number, number>();
      const itemIdMap = new Map<number, number>();
      const storeIdMap = new Map<number, number>();
      const unitIdMap = new Map<number, number>();
      const categoryIdMap = new Map<number, number>();
      const taxIdMap = new Map<number, number>();
      const bankIdMap = new Map<number, number>();

      targetConn.transaction(() => {
        targetConn.exec('PRAGMA foreign_keys = OFF;');

        // 0. Company Profile, Invoice Prefixes & GSTIN Details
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
              const vType = Number(pf.voucher_type) || 1;
              const pVal = String(pf.prefix_val || 'INV').trim();
              const seqNum = Number(pf.sequence_num) || 1;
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
            const existing = targetConn
              .prepare('SELECT store_id FROM stores WHERE LOWER(TRIM(store_name)) = LOWER(TRIM(?)) LIMIT 1')
              .get(st.store_name || 'Main Warehouse / Store') as any;
            if (existing) {
              storeIdMap.set(Number(st.store_id), Number(existing.store_id));
            } else {
              const ins = targetConn
                .prepare(`
                  INSERT INTO stores (store_code, store_name, address, phone, is_default, is_active)
                  VALUES (?, ?, ?, ?, ?, ?)
                `)
                .run(
                  st.store_code || `WH-${stats.warehouses + 1}`,
                  st.store_name || 'Migrated Warehouse',
                  st.address || '',
                  st.phone || '',
                  st.is_default ? 1 : 0,
                  st.is_active ?? 1
                );
              storeIdMap.set(Number(st.store_id), Number(ins.lastInsertRowid) || primaryId);
              stats.warehouses++;
            }
          }
        }
        const defaultTargetStoreId = getPrimaryStoreId(targetConn);

        // 2. Units & Tax Codes & Categories (build full FK maps)
        if (selections.items) {
          const units = getAll(sourceDb, 'SELECT * FROM kb_item_units');
          for (const u of units) {
            const exists = targetConn
              .prepare('SELECT unit_id FROM kb_item_units WHERE LOWER(TRIM(unit_name)) = LOWER(TRIM(?)) LIMIT 1')
              .get(u.unit_name || 'Unit') as { unit_id: number } | undefined;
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
                  u.unit_name || 'Unit',
                  u.unit_short_name || u.unit_name || 'UNT',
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

          const cats = getAll(sourceDb, 'SELECT * FROM kb_item_categories');
          for (const c of cats) {
            const exists = targetConn
              .prepare('SELECT category_id FROM kb_item_categories WHERE LOWER(TRIM(category_name)) = LOWER(TRIM(?)) LIMIT 1')
              .get(c.category_name || 'General') as { category_id: number } | undefined;
            if (exists) {
              if (c.category_id != null) categoryIdMap.set(Number(c.category_id), Number(exists.category_id));
            } else {
              const insCat = targetConn
                .prepare('INSERT INTO kb_item_categories (category_id, category_name) VALUES (?, ?)')
                .run(isCleanCompany ? c.category_id : null, c.category_name || 'General');
              const mappedCatId = isCleanCompany
                ? Number(c.category_id ?? insCat.lastInsertRowid)
                : Number(insCat.lastInsertRowid) || 1;
              if (c.category_id != null) categoryIdMap.set(Number(c.category_id), mappedCatId);
              stats.categories++;
            }
          }

          const taxes = getAll(sourceDb, 'SELECT * FROM kb_tax_code');
          for (const t of taxes) {
            const existsById = targetConn
              .prepare('SELECT tax_code_id FROM kb_tax_code WHERE tax_code_id = ?')
              .get(t.tax_code_id) as { tax_code_id: number } | undefined;
            const existsByRate = !existsById && t.tax_code_name
              ? (targetConn
                  .prepare('SELECT tax_code_id FROM kb_tax_code WHERE LOWER(TRIM(tax_code_name)) = LOWER(TRIM(?)) AND ABS(tax_rate - ?) < 0.05 LIMIT 1')
                  .get(t.tax_code_name, Number(t.tax_rate) || 0) as { tax_code_id: number } | undefined)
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
                  Number(t.tax_rate) || 0,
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

        // 3. Parties (kb_names) with Carry-Forward Balances
        if (selections.parties && tableExists(sourceDb, 'kb_names')) {
          if (isCleanCompany) {
            targetConn.exec('DELETE FROM kb_names WHERE name_id > 0;');
          }
          const parties = getAll(sourceDb, 'SELECT * FROM kb_names');
          for (const p of parties) {
            const fullName = String(p.full_name || 'Unnamed Party').trim();
            const gstinVal = (p.name_gstin_number || '').trim();
            const phoneVal = (p.phone_number || '').trim();
            const effectiveBal = Number(p.amount) || 0;
            const openingBal =
              historicalMode === 'carry_forward'
                ? effectiveBal
                : Number(p.opening_balance ?? p.amount) || 0;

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
            const itemCode = (item.item_code || '').trim();
            const stockQty = Number(item.item_stock_quantity) || 0;
            const purchasePrice = Number(item.item_purchase_unit_price) || 0;
            const stockValue = Number(item.item_stock_value) || Math.round(stockQty * purchasePrice * 100) / 100;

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
                      notes: 'Updated stock balance from .vyp import',
                      overridePurchaseUnitPrice: purchasePrice,
                    });
                  }
                  stats.updatedCount++;
                  continue;
                }
              }
            }

            const resolvedUnitId = item.base_unit_id != null
              ? (unitIdMap.get(Number(item.base_unit_id)) ?? Number(item.base_unit_id))
              : 1;
            const resolvedTaxId = item.item_tax_id != null
              ? (taxIdMap.get(Number(item.item_tax_id)) ?? Number(item.item_tax_id))
              : 1;
            const srcCategoryId = item.category_id ?? item.item_category_id;
            const resolvedCategoryId = srcCategoryId != null
              ? (categoryIdMap.get(Number(srcCategoryId)) ?? 1)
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

            // Sync stock into store_stock atomically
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
                      notes: 'Imported warehouse stock from .vyp backup',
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
                  notes: 'Imported stock from .vyp backup',
                  overridePurchaseUnitPrice: purchasePrice,
                });
              }
            }
            stats.items++;
          }
        }

        // 5. Bank Accounts, Cheques & Loan Accounts
        if (selections.accounts) {
          if (tableExists(sourceDb, 'kb_bank_accounts')) {
            const banks = getAll(sourceDb, 'SELECT * FROM kb_bank_accounts');
            for (const b of banks) {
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
                  ch.issue_date || new Date().toISOString().split('T')[0],
                  ch.due_date || null,
                  ch.status || 'PENDING',
                  ch.notes || ''
                );
              stats.cheques++;
            }
          }
        }

        // 6. Historical Invoices, Bills & Vouchers (ONLY when full_history is chosen)
        if (selections.historicalTransactions && historicalMode === 'full_history') {
          if (isCleanCompany) {
            targetConn.exec('DELETE FROM kb_transactions WHERE txn_id > 0;');
            targetConn.exec('DELETE FROM kb_lineitems WHERE lineitem_id > 0;');
            targetConn.exec('DELETE FROM kb_linked_transactions WHERE link_id > 0;');
          }
          const txnIdMap = new Map<number, number>();
          const txns = getAll(sourceDb, 'SELECT * FROM kb_transactions');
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
            const cashAmt = Number(t.txn_cash_amount) || 0;
            const balAmt = Number(t.txn_balance_amount) || 0;
            const totalAmt = Number(t.txn_total_amount) || Math.round((cashAmt + balAmt) * 100) / 100;
            const insTxn = targetConn
              .prepare(`
                INSERT INTO kb_transactions (
                  txn_id, txn_date_created, txn_date_modified, txn_name_id, txn_firm_id,
                  txn_cash_amount, txn_balance_amount, txn_total_amount, txn_type, txn_sub_type,
                  txn_date, txn_due_date, txn_discount_percent, txn_discount_amount, txn_tax_amount,
                  txn_cgst_amount, txn_sgst_amount, txn_igst_amount, txn_cess_amount,
                  txn_ref_number_char, txn_status, txn_reverse_charge, txn_place_of_supply,
                  txn_round_off_amount, txn_itc_applicable, txn_eway_bill_number, txn_irn_number,
                  txn_einvoice_qr, txn_payment_type_id, store_id, txn_description, txn_notes, txn_terms
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `)
              .run(
                isCleanCompany ? t.txn_id : null,
                t.txn_date_created || new Date().toISOString(),
                t.txn_date_modified || new Date().toISOString(),
                mappedPartyId,
                t.txn_firm_id ?? 1,
                cashAmt,
                balAmt,
                totalAmt,
                t.txn_type ?? 1,
                t.txn_sub_type ?? 1,
                t.txn_date || new Date().toISOString().split('T')[0],
                t.txn_due_date || null,
                Number(t.txn_discount_percent) || 0,
                Number(t.txn_discount_amount) || 0,
                Number(t.txn_tax_amount) || 0,
                Number(t.txn_cgst_amount) || 0,
                Number(t.txn_sgst_amount) || 0,
                Number(t.txn_igst_amount) || 0,
                Number(t.txn_cess_amount) || 0,
                ref,
                t.txn_status ?? 1,
                t.txn_reverse_charge ?? 0,
                t.txn_place_of_supply || null,
                Number(t.txn_round_off_amount) || 0,
                t.txn_itc_applicable ?? 1,
                t.txn_eway_bill_number || null,
                t.txn_irn_number || null,
                t.txn_einvoice_qr || null,
                t.txn_payment_type_id ?? 1,
                mappedStoreId,
                t.txn_description || null,
                t.txn_notes || '',
                t.txn_terms || ''
              );
            txnIdMap.set(Number(t.txn_id), isCleanCompany ? Number(t.txn_id) : Number(insTxn.lastInsertRowid));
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

          const lineitems = getAll(sourceDb, 'SELECT * FROM kb_lineitems');
          for (const l of lineitems) {
            const mappedTxnId = txnIdMap.get(Number(l.lineitem_txn_id));
            if (!mappedTxnId) continue;
            const mappedItemId = l.item_id ? itemIdMap.get(Number(l.item_id)) ?? l.item_id : null;
            const mappedUnitId = l.lineitem_unit_id != null
              ? (unitIdMap.get(Number(l.lineitem_unit_id)) ?? Number(l.lineitem_unit_id))
              : 1;
            const mappedTaxId = l.lineitem_tax_id != null
              ? (taxIdMap.get(Number(l.lineitem_tax_id)) ?? Number(l.lineitem_tax_id))
              : 1;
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
                l.item_name || 'Item',
                Number(l.quantity) || 1,
                Number(l.priceperunit) || 0,
                Number(l.total_amount) || 0,
                Number(l.lineitem_tax_amount) || 0,
                l.lineitem_tax_type ?? 1,
                Number(l.lineitem_cgst_amount) || 0,
                Number(l.lineitem_sgst_amount) || 0,
                Number(l.lineitem_igst_amount) || 0,
                Number(l.lineitem_taxable_amount) || 0,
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

          const linked = getAll(sourceDb, 'SELECT * FROM kb_linked_transactions');
          for (const lk of linked) {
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
        }

        // 7. Reconcile multi-warehouse stock parity & log audit
        if (selections.items) {
          reconcileAllWarehouseStock(targetConn);
        }

        targetConn.exec('PRAGMA foreign_keys = ON;');

        try {
          ActivityLoggerService.log(
            {
              actionType: 'CREATE',
              moduleName: 'Utilities -> Import From Vyapar',
              entityType: 'vyp_migration',
              entityId: path.basename(vypFilePath),
              description: `Migrated .vyp backup (${conflictMode}, ${historicalMode}) into "${createdCompanyName}": ${stats.parties} parties, ${stats.items} items, ${stats.bankAccounts} banks, ${stats.transactions} vouchers`,
            },
            targetConn
          );
        } catch {
          // non-fatal
        }
      });

      const reconciliation = VypReconciler.runAudit(sourceDb, targetConn);
      return {
        success: true,
        companyId: createdCompanyId,
        companyName: createdCompanyName,
        importedStats: stats,
        reconciliation,
      };
    } catch (err: any) {
      console.error('[VypMigrationService] Migration error:', err);
      return {
        success: false,
        companyId: createdCompanyId,
        companyName: createdCompanyName,
        importedStats: stats,
        reconciliation: {
          overallPassed: false,
          audits: {
            partyBalance: { name: 'Party Balance', passed: false, sourceValue: 0, targetValue: 0, message: err?.message },
            stockQuantity: { name: 'Stock Qty', passed: false, sourceValue: 0, targetValue: 0, message: err?.message },
            stockValuation: { name: 'Stock Valuation', passed: false, sourceValue: 0, targetValue: 0, message: err?.message },
            transactionTurnover: { name: 'Turnover', passed: false, sourceValue: 0, targetValue: 0, message: err?.message },
            sequenceContinuity: { name: 'Sequence', passed: false, sourceValue: 0, targetValue: 0, message: err?.message },
          },
        },
        error: err?.message || 'Unknown migration error',
      };
    } finally {
      sourceDb.close();
    }
  }
}
