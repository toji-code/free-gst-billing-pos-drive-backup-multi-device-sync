import * as XLSX from 'xlsx';
import { z } from 'zod';
import { getDatabaseConnection } from '../db/connection';
import { applyWarehouseStockDelta, getPrimaryStoreId } from '../db/repositories/stock-sync';
import {
  ExcelPreviewResult,
  ExcelRowValidation,
  ExcelImportResult,
} from '../../src/types/migration';

import { GST_STATE_MAP } from '../../src/utils/gst-states';

const ItemRowSchema = z.object({
  name: z.string().min(1, 'Item name is required'),
  code: z.string().optional(),
  hsn: z.string().optional(),
  salePrice: z.number().min(0, 'Sale price must be >= 0'),
  purchasePrice: z.number().min(0, 'Purchase price must be >= 0').default(0),
  openingStock: z.number().default(0),
  minStock: z.number().default(0),
  unit: z.string().default('PCS'),
  taxRate: z.number().default(0),
  mrp: z.number().default(0),
});

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export class ExcelImportService {
  /**
   * Generates a starter XLSX template for Items / Products.
   */
  public static generateItemTemplate(): Buffer {
    const wb = XLSX.utils.book_new();
    const wsData = [
      [
        'Item Name*',
        'Item Code / SKU',
        'HSN / SAC Code',
        'Sale Price*',
        'Purchase Price',
        'Opening Stock Qty',
        'Min Stock Alert',
        'Unit (PCS/BOX/KG/MTR)',
        'GST Rate (%)',
        'MRP',
      ],
      [
        'Wireless Bluetooth Mouse',
        'ITM-1001',
        '8471',
        850.0,
        550.0,
        25,
        5,
        'PCS',
        18,
        999.0,
      ],
      [
        'USB-C Fast Charging Cable 1M',
        'ITM-1002',
        '8544',
        299.0,
        140.0,
        50,
        10,
        'PCS',
        18,
        399.0,
      ],
      [
        'A4 Copier Paper 75GSM (Ream)',
        'ITM-1003',
        '4802',
        280.0,
        210.0,
        100,
        20,
        'BOX',
        12,
        320.0,
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 30 },
      { wch: 18 },
      { wch: 15 },
      { wch: 14 },
      { wch: 14 },
      { wch: 18 },
      { wch: 15 },
      { wch: 22 },
      { wch: 14 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Items');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * Generates a starter XLSX template for Parties (Customers & Suppliers).
   */
  public static generatePartyTemplate(): Buffer {
    const wb = XLSX.utils.book_new();
    const wsData = [
      [
        'Party Name*',
        'Party Type (Customer/Supplier)*',
        'Phone Number (10 digits)',
        'GSTIN (15 characters)',
        'State',
        'Opening Balance (+ve Rec / -ve Pay)',
        'Credit Limit',
        'Email Address',
        'Billing Address',
        'PIN Code',
      ],
      [
        'Acme Technologies Pvt Ltd',
        'Customer',
        '9876543210',
        '29ABCDE1234F1Z5',
        '29-Karnataka',
        15000.0,
        100000.0,
        'accounts@acme.example.com',
        '100 Feet Road, Indiranagar, Bengaluru',
        '560038',
      ],
      [
        'Delta Wholesale Electronics',
        'Supplier',
        '9123456780',
        '27AAACB1234A1Z1',
        '27-Maharashtra',
        -25000.0,
        200000.0,
        'billing@delta.example.com',
        'Lamington Road, Mumbai',
        '400007',
      ],
    ];

    const ws = XLSX.utils.aoa_to_sheet(wsData);
    ws['!cols'] = [
      { wch: 28 },
      { wch: 28 },
      { wch: 22 },
      { wch: 24 },
      { wch: 20 },
      { wch: 32 },
      { wch: 16 },
      { wch: 26 },
      { wch: 35 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Parties');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  /**
   * Parses and validates an uploaded XLSX file, returning row-by-row previews.
   */
  public static validateAndPreview(filePath: string, entityType: 'items' | 'parties'): ExcelPreviewResult {
    const wb = XLSX.readFile(filePath);
    const sheetName = wb.SheetNames[0];
    if (!sheetName) {
      throw new Error('Excel workbook contains no sheets.');
    }

    const ws = wb.Sheets[sheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { header: 1 }) as any[][];

    if (rawRows.length < 2) {
      return {
        entityType,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        rows: [],
      };
    }

    const rows: ExcelRowValidation[] = [];
    let validCount = 0;
    let invalidCount = 0;

    // Header row is index 0
    for (let i = 1; i < rawRows.length; i++) {
      const row = rawRows[i];
      if (!row || row.length === 0 || row.every((c) => c === undefined || c === null || String(c).trim() === '')) {
        continue; // Skip blank rows
      }

      const errors: string[] = [];
      let parsedData: Record<string, any> = {};

      if (entityType === 'items') {
        const rawName = String(row[0] || '').trim();
        const rawCode = String(row[1] || '').trim();
        const rawHsn = String(row[2] || '').trim();
        const rawSale = parseFloat(String(row[3]).replace(/[^0-9.-]/g, ''));
        const rawPurchase = parseFloat(String(row[4] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
        const rawStock = parseFloat(String(row[5] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
        const rawMinStock = parseFloat(String(row[6] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
        const rawUnit = String(row[7] || 'PCS').trim().toUpperCase();
        const rawTax = parseFloat(String(row[8] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
        const rawMrp = parseFloat(String(row[9] ?? 0).replace(/[^0-9.-]/g, '')) || 0;

        const valResult = ItemRowSchema.safeParse({
          name: rawName,
          code: rawCode || undefined,
          hsn: rawHsn || undefined,
          salePrice: isNaN(rawSale) ? -1 : rawSale,
          purchasePrice: rawPurchase,
          openingStock: rawStock,
          minStock: rawMinStock,
          unit: rawUnit,
          taxRate: rawTax,
          mrp: rawMrp,
        });

        if (!valResult.success) {
          errors.push(...valResult.error.errors.map((e) => e.message));
        } else {
          parsedData = valResult.data;
        }
      } else {
        // Parties
        const rawName = String(row[0] || '').trim();
        const rawTypeStr = String(row[1] || 'Customer').trim().toLowerCase();
        let rawPhone = String(row[2] || '').trim().replace(/[^0-9]/g, '');
        const rawGstin = String(row[3] || '').trim().toUpperCase();
        let rawState = String(row[4] || '').trim();
        const rawBal = parseFloat(String(row[5] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
        const rawLimit = parseFloat(String(row[6] ?? 0).replace(/[^0-9.-]/g, '')) || 0;
        const rawEmail = String(row[7] || '').trim();
        const rawAddress = String(row[8] || '').trim();
        const rawPincode = String(row[9] || '').trim();

        if (!rawName) {
          errors.push('Party Name is required');
        }

        const isSupplier = rawTypeStr.includes('sup') || rawTypeStr === '2';
        const nameType = isSupplier ? 2 : 1;

        // Phone normalization
        if (rawPhone.startsWith('91') && rawPhone.length === 12) {
          rawPhone = rawPhone.substring(2);
        }
        if (rawPhone && rawPhone.length !== 10) {
          errors.push(`Invalid phone number "${rawPhone}" (must be 10 digits)`);
        }

        // GSTIN validation & state auto-detection
        if (rawGstin) {
          if (!GSTIN_REGEX.test(rawGstin)) {
            errors.push(`Invalid 15-character GSTIN format: ${rawGstin}`);
          } else if (!rawState) {
            const stateCode = rawGstin.substring(0, 2);
            if (GST_STATE_MAP[stateCode]) {
              rawState = GST_STATE_MAP[stateCode];
            }
          }
        }

        if (errors.length === 0) {
          parsedData = {
            name: rawName,
            nameType,
            phone: rawPhone || null,
            gstin: rawGstin || null,
            state: rawState || null,
            openingBalance: rawBal,
            creditLimit: rawLimit,
            email: rawEmail || null,
            address: rawAddress || null,
            pincode: rawPincode || null,
          };
        } else {
          parsedData = {
            name: rawName,
            nameType,
            phone: rawPhone,
            gstin: rawGstin,
            state: rawState,
            openingBalance: rawBal,
          };
        }
      }

      const isValid = errors.length === 0;
      if (isValid) validCount++;
      else invalidCount++;

      rows.push({
        rowNumber: i + 1,
        isValid,
        errors,
        data: parsedData,
      });
    }

    return {
      entityType,
      totalRows: rows.length,
      validRows: validCount,
      invalidRows: invalidCount,
      rows,
    };
  }

  /**
   * Commits validated preview rows into the active SQLite company database.
   */
  public static commitImport(validRows: ExcelRowValidation[], entityType: 'items' | 'parties'): ExcelImportResult {
    const conn = getDatabaseConnection();
    let committedCount = 0;

    try {
      conn.transaction(() => {
        if (entityType === 'items') {
          const primaryStoreId = getPrimaryStoreId(conn);
          const insertStmt = conn.prepare(`
            INSERT INTO kb_items (
              item_name, item_code, item_hsn_sac_code, item_sale_unit_price,
              item_purchase_unit_price, item_stock_quantity, item_min_stock_quantity,
              item_stock_value, base_unit_id, item_tax_id, item_mrp, item_is_active, opening_stock_quantity
            ) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, 1, ?)
          `);

          for (const r of validRows) {
            if (!r.isValid) continue;
            const d = r.data;

            // Lookup unit or fallback to 1 (PCS)
            let unitId = 1;
            if (d.unit) {
              const u = conn.prepare('SELECT unit_id FROM kb_item_units WHERE UPPER(unit_short_name) = UPPER(?) OR UPPER(unit_name) = UPPER(?)').get(d.unit, d.unit) as any;
              if (u) unitId = u.unit_id;
            }

            // Lookup tax code or fallback to 1 (0% GST)
            let taxId = 1;
            if (d.taxRate > 0) {
              const t = conn.prepare('SELECT tax_code_id FROM kb_tax_code WHERE tax_rate = ? LIMIT 1').get(d.taxRate) as any;
              if (t) taxId = t.tax_code_id;
            }

            const insRes = insertStmt.run(
              d.name,
              d.code || null,
              d.hsn || null,
              d.salePrice || 0,
              d.purchasePrice || 0,
              d.minStock || 0,
              unitId,
              taxId,
              d.mrp || 0,
              d.openingStock || 0
            );
            const newItemId = Number(insRes.lastInsertRowid);
            const openQty = Number(d.openingStock || 0);
            if (newItemId > 0) {
              applyWarehouseStockDelta(conn, {
                itemId: newItemId,
                storeId: primaryStoreId,
                quantityDelta: openQty,
                movementType: 'OPENING_STOCK',
                referenceNumber: 'EXCEL-IMPORT',
                notes: `Imported via Excel (${d.name})`,
                overridePurchaseUnitPrice: Number(d.purchasePrice || d.salePrice || 0),
              });
            }
            committedCount++;
          }
        } else {
          // Parties
          const insertStmt = conn.prepare(`
            INSERT INTO kb_names (
              full_name, phone_number, email, amount, name_gstin_number,
              name_state, address, pincode, name_type, name_is_active, credit_limit, opening_balance
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
          `);

          for (const r of validRows) {
            if (!r.isValid) continue;
            const d = r.data;
            insertStmt.run(
              d.name,
              d.phone || null,
              d.email || null,
              d.openingBalance || 0,
              d.gstin || null,
              d.state || null,
              d.address || null,
              d.pincode || null,
              d.nameType || 1,
              d.creditLimit || 0,
              d.openingBalance || 0
            );
            committedCount++;
          }
        }
      });

      return {
        success: true,
        committedCount,
      };
    } catch (err: any) {
      console.error('[ExcelImportService] Commit error:', err);
      return {
        success: false,
        committedCount,
        error: err.message || 'Failed to commit rows to database',
      };
    }
  }
}
