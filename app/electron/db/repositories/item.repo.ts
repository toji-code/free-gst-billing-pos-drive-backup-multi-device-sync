import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { scoreSearchMatch } from '../../services/search-tokenizer';
import { toTitleCase } from '../../../src/utils/text-format';
import {
  Item,
  ItemCategory,
  ItemFilter,
  ItemInput,
  ItemUnit,
  InventorySummaryStats,
  StockAdjustment,
  StockAdjustmentInput,
  UnitConversion,
} from '../../../src/types/item';
import {
  applyBatchStockDelta,
  applyWarehouseStockDelta,
  getPrimaryStoreId,
  recomputeItemGlobalStockFromWarehouses,
} from './stock-sync';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { recordItemGraphLazy, recordSyncMutationLazy } from './sync-hook';
import { syncOpeningBalanceJournals } from './ledger-posting';

export class ItemRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private attachWarehouseBreakdown(conn: SQLiteConnection, items: any[], includePurchasedFrom = false): Item[] {
    if (items.length === 0) return [];
    const itemIds = items.map((i) => Number(i.item_id)).filter((id) => id > 0);
    const breakdownMap = new Map<number, Array<{
      store_id: number;
      store_name: string;
      store_code: string;
      is_default: number;
      quantity: number;
      rack_bin_location: string;
      min_stock_level: number;
    }>>();

    const defaultStoreRow = conn
      .prepare('SELECT store_name FROM stores WHERE is_active = 1 ORDER BY is_default DESC, store_id ASC LIMIT 1')
      .get() as { store_name?: string } | undefined;
    const defaultStoreName = defaultStoreRow?.store_name || 'Main Warehouse / Store';

    if (itemIds.length > 0) {
      const CHUNK = 900;
      for (let idx = 0; idx < itemIds.length; idx += CHUNK) {
        const slice = itemIds.slice(idx, idx + CHUNK);
        const placeholders = slice.map(() => '?').join(',');
        const rows = conn
          .prepare(`
            SELECT ss.item_id, ss.store_id, s.store_name, s.store_code, s.is_default,
                   ss.quantity, COALESCE(ss.rack_bin_location, '') AS rack_bin_location,
                   COALESCE(ss.min_stock_level, 0) AS min_stock_level
            FROM store_stock ss
            JOIN stores s ON ss.store_id = s.store_id
            WHERE ss.item_id IN (${placeholders}) AND s.is_active = 1
            ORDER BY s.is_default DESC, ss.quantity DESC, s.store_name ASC
          `)
          .all(...slice) as any[];

        for (const r of rows) {
          const list = breakdownMap.get(r.item_id) || [];
          list.push({
            store_id: Number(r.store_id),
            store_name: r.store_name,
            store_code: r.store_code,
            is_default: Number(r.is_default) || 0,
            quantity: Number(r.quantity) || 0,
            rack_bin_location: r.rack_bin_location || '',
            min_stock_level: Number(r.min_stock_level) || 0,
          });
          breakdownMap.set(r.item_id, list);
        }
      }
    }

    // Single-pass lookup for latest supplier name per item (replaces O(N * 70k) correlated subquery)
    const purchasedFromMap = new Map<number, string>();
    if (includePurchasedFrom && itemIds.length > 0) {
      try {
        const rows = conn
          .prepare(`
            SELECT li.item_id, COALESCE(NULLIF(n.full_name, ''), NULLIF(tx.txn_description, '')) AS supplier_name
            FROM kb_transactions tx
            JOIN kb_lineitems li ON li.lineitem_txn_id = tx.txn_id
            LEFT JOIN kb_names n ON tx.txn_name_id = n.name_id
            WHERE tx.txn_type IN (2, 28)
              AND tx.txn_status != 4
              AND li.item_id IS NOT NULL
            ORDER BY tx.txn_date DESC, tx.txn_id DESC
          `)
          .all() as Array<{ item_id: number; supplier_name: string | null }>;
        for (const r of rows) {
          const iid = Number(r.item_id);
          if (!purchasedFromMap.has(iid) && r.supplier_name) {
            purchasedFromMap.set(iid, r.supplier_name);
          }
        }
      } catch {
        // non-fatal
      }
    }

    return items.map((r) => {
      const breakdown = breakdownMap.get(r.item_id) || [];
      const nonZero = breakdown.filter((b) => Math.abs(b.quantity) > 0.0001);
      const dynamicGodownName =
        nonZero.length > 1
          ? nonZero.map((b) => `${b.store_name}: ${b.quantity}`).join(' | ')
          : nonZero.length === 1
          ? nonZero[0].store_name
          : breakdown[0]?.store_name || (r.item_location && String(r.item_location).trim()) || defaultStoreName;

      return {
        ...r,
        godown_name: dynamicGodownName,
        purchased_from: includePurchasedFrom
          ? purchasedFromMap.get(Number(r.item_id)) || r.purchased_from || null
          : r.purchased_from || null,
        warehouse_breakdown: breakdown,
        conversion_rate: r.conversion_rate ?? 1.0,
      };
    }) as Item[];
  }

  public listItems(filter?: ItemFilter): Item[] {
    const conn = this.getConn();
    let query = `
      SELECT i.*, 
             u.unit_name AS base_unit_name, 
             u.unit_short_name AS base_unit_short_name,
             u2.unit_name AS secondary_unit_name,
             u2.unit_short_name AS secondary_unit_short_name,
             c.category_name,
             t.tax_code_name,
             t.tax_rate,
             m.conversion_rate
      FROM kb_items i
      LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
      LEFT JOIN kb_item_units u2 ON i.secondary_unit_id = u2.unit_id
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      LEFT JOIN kb_tax_code t ON i.item_tax_id = t.tax_code_id
      LEFT JOIN kb_item_units_mapping m ON i.item_id = m.item_id AND i.base_unit_id = m.base_unit_id AND i.secondary_unit_id = m.secondary_unit_id
      WHERE i.item_is_active = 1
    `;
    const params: any[] = [];

    if (filter?.type && filter.type > 0) {
      query += ' AND i.item_type = ?';
      params.push(filter.type);
    }

    if (filter?.category_id && filter.category_id > 0) {
      query += ' AND i.category_id = ?';
      params.push(filter.category_id);
    }

    if (filter?.low_stock) {
      query += ' AND i.item_type = 1 AND i.item_stock_quantity <= i.item_min_stock_quantity AND i.item_min_stock_quantity > 0';
    }

    const searchQ = filter?.search ? filter.search.trim() : '';

    query += ' ORDER BY i.item_name ASC';
    let rows = conn.prepare(query).all(...params) as any[];

    if (searchQ.length > 0) {
      const scored: Array<{ row: any; score: number }> = [];
      for (const r of rows) {
        const s = scoreSearchMatch(
          {
            name: String(r.item_name || ''),
            code: String(r.item_code || ''),
            hsn: String(r.item_hsn_sac_code || ''),
            category: String(r.category_name || ''),
            extra: String(r.item_mrp || ''),
          },
          searchQ
        );
        if (s > 0) scored.push({ row: r, score: s });
      }
      scored.sort((a, b) => b.score - a.score || String(a.row.item_name || '').localeCompare(String(b.row.item_name || '')));
      rows = scored.map((x) => x.row);
    }

    return this.attachWarehouseBreakdown(conn, rows, true);
  }

  public getItemById(id: number): Item | null {
    const conn = this.getConn();
    const query = `
      SELECT i.*, 
             u.unit_name AS base_unit_name, 
             u.unit_short_name AS base_unit_short_name,
             u2.unit_name AS secondary_unit_name,
             u2.unit_short_name AS secondary_unit_short_name,
             c.category_name,
             t.tax_code_name,
             t.tax_rate,
             m.conversion_rate
      FROM kb_items i
      LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
      LEFT JOIN kb_item_units u2 ON i.secondary_unit_id = u2.unit_id
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      LEFT JOIN kb_tax_code t ON i.item_tax_id = t.tax_code_id
      LEFT JOIN kb_item_units_mapping m ON i.item_id = m.item_id AND i.base_unit_id = m.base_unit_id AND i.secondary_unit_id = m.secondary_unit_id
      WHERE i.item_id = ?
    `;
    const row = conn.prepare(query).get(id) as any;
    if (!row) return null;
    // Attach item image preview on single-item detail load only (never bloat listItems())
    try {
      const hasImgTbl = conn
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kb_item_images'")
        .get();
      if (hasImgTbl) {
        const imgRow = conn
          .prepare('SELECT image_blob FROM kb_item_images WHERE item_id = ? LIMIT 1')
          .get(id) as { image_blob?: Buffer | Uint8Array } | undefined;
        if (imgRow?.image_blob && imgRow.image_blob.length > 0) {
          const buf = Buffer.isBuffer(imgRow.image_blob)
            ? imgRow.image_blob
            : Buffer.from(imgRow.image_blob);
          const mime =
            buf[0] === 0x89 && buf[1] === 0x50
              ? 'image/png'
              : buf[0] === 0x47 && buf[1] === 0x49
                ? 'image/gif'
                : 'image/jpeg';
          row.image_data_url = `data:${mime};base64,${buf.toString('base64')}`;
        }
      }
    } catch {
      // non-fatal
    }
    return this.attachWarehouseBreakdown(conn, [row], true)[0] || null;
  }

  public createItem(data: ItemInput): Item {
    const conn = this.getConn();

    const openingSplits = Array.isArray(data.opening_batches)
      ? data.opening_batches.filter((b) => b && b.store_id > 0)
      : [];

    let stockQty = data.opening_stock_quantity || data.item_stock_quantity || 0.0;
    if (openingSplits.length > 0) {
      stockQty = openingSplits.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);
    }

    const isPhysical = (data.item_type ?? 1) === 1;
    const effectivePurchasePrice =
      data.item_purchase_unit_price && data.item_purchase_unit_price > 0
        ? data.item_purchase_unit_price
        : (data.opening_stock_price && data.opening_stock_price > 0 ? data.opening_stock_price : 0.0);

    return conn.transaction(() => {
      const targetStoreId = data.opening_store_id && data.opening_store_id > 0
        ? data.opening_store_id
        : getPrimaryStoreId(conn);

      const primaryStoreRow = conn
        .prepare('SELECT store_name FROM stores WHERE store_id = ?')
        .get(targetStoreId) as { store_name?: string } | undefined;

      const resolvedLocation = (data.primary_rack_bin || data.item_location || '').trim() || primaryStoreRow?.store_name || '';

      const res = conn.prepare(`
        INSERT INTO kb_items (
          item_name, item_type, item_code, item_hsn_sac_code, category_id,
          base_unit_id, secondary_unit_id,
          item_sale_unit_price, item_purchase_unit_price, item_tax_id, item_tax_type,
          item_mrp, item_wholesale_price, item_min_wholesale_qty,
          item_stock_quantity, item_min_stock_quantity, item_stock_value,
          opening_stock_quantity, opening_stock_price, item_location, item_is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, 1)
      `).run(
        toTitleCase(data.item_name) || data.item_name,
        data.item_type ?? 1,
        data.item_code || '',
        data.item_hsn_sac_code || '',
        data.category_id ?? 1,
        data.base_unit_id ?? 1,
        data.secondary_unit_id || null,
        data.item_sale_unit_price || 0.0,
        effectivePurchasePrice,
        data.item_tax_id ?? 1,
        data.item_tax_type ?? 1,
        data.item_mrp || 0.0,
        data.item_wholesale_price || 0.0,
        data.item_min_wholesale_qty || 0.0,
        data.item_min_stock_quantity || 0.0,
        stockQty,
        data.opening_stock_price || effectivePurchasePrice || 0.0,
        resolvedLocation
      );

      const itemId = res.lastInsertRowid;

      // Single-Source-of-Truth: route initial/opening stock & batches through store_stock + kb_item_batches
      if (isPhysical) {
        if (openingSplits.length > 0) {
          for (let i = 0; i < openingSplits.length; i++) {
            const split = openingSplits[i];
            const qty = Number(split.quantity) || 0;
            applyWarehouseStockDelta(conn, {
              itemId,
              storeId: split.store_id,
              quantityDelta: qty,
              movementType: 'OPENING_STOCK',
              referenceNumber: `ITEM-${itemId}`,
              notes: qty > 0 ? 'Opening warehouse stock allocation on creation' : 'Warehouse linked on creation',
              rackBinLocation: split.rack_bin_location || data.primary_rack_bin || '',
              overridePurchaseUnitPrice:
                data.opening_stock_price && data.opening_stock_price > 0
                  ? data.opening_stock_price
                  : undefined,
            });
            applyBatchStockDelta(conn, {
              itemId,
              storeId: split.store_id,
              batchNumber: split.batch_number,
              mfgDate: split.mfg_date,
              expiryDate: split.expiry_date,
              mrp: split.mrp || data.item_mrp || 0,
              purchasePrice: data.opening_stock_price || effectivePurchasePrice || 0,
              salePrice: data.item_sale_unit_price || 0,
              quantityDelta: qty,
              fallbackRef: `OPEN-${itemId}-${i + 1}`,
            });
          }
        } else {
          applyWarehouseStockDelta(conn, {
            itemId,
            storeId: targetStoreId,
            quantityDelta: stockQty,
            movementType: 'OPENING_STOCK',
            referenceNumber: `ITEM-${itemId}`,
            notes: stockQty > 0 ? 'Opening stock initialized on item creation' : 'Item registered in selected warehouse',
            rackBinLocation: data.primary_rack_bin ?? data.item_location ?? '',
            overridePurchaseUnitPrice:
              data.opening_stock_price && data.opening_stock_price > 0
                ? data.opening_stock_price
                : undefined,
          });
          if (stockQty > 0 || data.opening_batch_number || data.opening_expiry_date || data.opening_mfg_date) {
            applyBatchStockDelta(conn, {
              itemId,
              storeId: targetStoreId,
              batchNumber: data.opening_batch_number,
              mfgDate: data.opening_mfg_date,
              expiryDate: data.opening_expiry_date,
              mrp: data.item_mrp || 0,
              purchasePrice: data.opening_stock_price || effectivePurchasePrice || 0,
              salePrice: data.item_sale_unit_price || 0,
              quantityDelta: stockQty,
              fallbackRef: `OPEN-${itemId}`,
            });
          }
        }
      }

      // Handle unit conversion mapping if secondary unit is present
      if (data.secondary_unit_id && data.conversion_rate && data.conversion_rate > 0) {
        conn.prepare(`
          INSERT INTO kb_item_units_mapping (item_id, base_unit_id, secondary_unit_id, conversion_rate)
          VALUES (?, ?, ?, ?)
        `).run(itemId, data.base_unit_id ?? 1, data.secondary_unit_id, data.conversion_rate);
      }

      syncOpeningBalanceJournals(conn);
      recordItemGraphLazy(itemId, conn);
      const created = this.getItemById(itemId)!;
      ActivityLoggerService.log(
        {
          actionType: 'CREATE',
          moduleName: 'Items',
          description: `Created item "${created.item_name}" (Sale Rate: ₹${Number(created.item_sale_unit_price || 0).toFixed(2)})`,
          entityType: 'item',
          entityId: created.item_id,
        },
        conn
      );
      return created;
    });
  }

  public updateItem(id: number, data: ItemInput): Item {
    const conn = this.getConn();

    return conn.transaction(() => {
      const targetStoreId = data.opening_store_id && data.opening_store_id > 0 ? data.opening_store_id : null;
      const storeRow = targetStoreId
        ? (conn.prepare('SELECT store_name FROM stores WHERE store_id = ?').get(targetStoreId) as { store_name?: string } | undefined)
        : undefined;

      const resolvedLocation = (data.item_location || '').trim() || storeRow?.store_name || '';

      conn.prepare(`
        UPDATE kb_items SET
          item_name = ?,
          item_type = ?,
          item_code = ?,
          item_hsn_sac_code = ?,
          category_id = ?,
          base_unit_id = ?,
          secondary_unit_id = ?,
          item_sale_unit_price = ?,
          item_purchase_unit_price = ?,
          item_tax_id = ?,
          item_tax_type = ?,
          item_mrp = ?,
          item_wholesale_price = ?,
          item_min_wholesale_qty = ?,
          item_min_stock_quantity = ?,
          item_location = ?,
          item_date_modified = CURRENT_TIMESTAMP
        WHERE item_id = ?
      `).run(
        toTitleCase(data.item_name) || data.item_name,
        data.item_type ?? 1,
        data.item_code || '',
        data.item_hsn_sac_code || '',
        data.category_id ?? 1,
        data.base_unit_id ?? 1,
        data.secondary_unit_id || null,
        data.item_sale_unit_price || 0.0,
        data.item_purchase_unit_price || 0.0,
        data.item_tax_id ?? 1,
        data.item_tax_type ?? 1,
        data.item_mrp || 0.0,
        data.item_wholesale_price || 0.0,
        data.item_min_wholesale_qty || 0.0,
        data.item_min_stock_quantity || 0.0,
        resolvedLocation,
        id
      );

      // Link / update selected warehouse allocation & rack/bin without losing existing stock
      if ((data.item_type ?? 1) === 1 && targetStoreId) {
        const existingStoreStock = conn
          .prepare('SELECT id, rack_bin_location FROM store_stock WHERE store_id = ? AND item_id = ?')
          .get(targetStoreId, id) as { id?: number; rack_bin_location?: string } | undefined;

        const nextRack =
          data.primary_rack_bin !== undefined
            ? data.primary_rack_bin
            : existingStoreStock?.rack_bin_location || '';

        if (existingStoreStock?.id) {
          conn
            .prepare('UPDATE store_stock SET rack_bin_location = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
            .run(nextRack, existingStoreStock.id);
        } else {
          conn
            .prepare('INSERT INTO store_stock (store_id, item_id, quantity, rack_bin_location, updated_at) VALUES (?, ?, 0, ?, CURRENT_TIMESTAMP)')
            .run(targetStoreId, id, nextRack);
        }
      }

      // Always keep kb_items.item_stock_quantity & item_stock_value synced with store_stock & updated purchase price
      if ((data.item_type ?? 1) === 1) {
        recomputeItemGlobalStockFromWarehouses(conn, id);
      }

      // Upsert unit conversion mapping
      if (data.secondary_unit_id && data.conversion_rate && data.conversion_rate > 0) {
        conn.prepare('DELETE FROM kb_item_units_mapping WHERE item_id = ?').run(id);
        conn.prepare(`
          INSERT INTO kb_item_units_mapping (item_id, base_unit_id, secondary_unit_id, conversion_rate)
          VALUES (?, ?, ?, ?)
        `).run(id, data.base_unit_id ?? 1, data.secondary_unit_id, data.conversion_rate);
      } else if (!data.secondary_unit_id) {
        conn.prepare('DELETE FROM kb_item_units_mapping WHERE item_id = ?').run(id);
      }

      recordItemGraphLazy(id, conn);
      const updated = this.getItemById(id)!;
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Items',
          description: `Updated item "${updated.item_name}" (Sale Rate: ₹${Number(updated.item_sale_unit_price || 0).toFixed(2)})`,
          entityType: 'item',
          entityId: id,
        },
        conn
      );
      return updated;
    });
  }

  public archiveItem(id: number): boolean {
    const conn = this.getConn();
    const item = this.getItemById(id);
    const res = conn.prepare('UPDATE kb_items SET item_is_active = 0, item_date_modified = CURRENT_TIMESTAMP WHERE item_id = ?').run(id);
    if (res.changes > 0) {
      recordSyncMutationLazy({ tableName: 'kb_items', pkValue: id, operation: 'DELETE' }, conn);
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: 'Items',
          description: `Deleted / Archived item "${item?.item_name || `#${id}`}"`,
          entityType: 'item',
          entityId: id,
        },
        conn
      );
    }
    return res.changes > 0;
  }

  public adjustStock(data: StockAdjustmentInput): { item: Item; adjustment: StockAdjustment } {
    const conn = this.getConn();

    return conn.transaction(() => {
      const currentItem = this.getItemById(data.item_id);
      if (!currentItem) {
        throw new Error(`Item with ID ${data.item_id} not found`);
      }

      const qtyDelta = data.adjustment_type === 'add' ? data.quantity : -data.quantity;
      const targetStoreId = data.store_id && data.store_id > 0 ? data.store_id : getPrimaryStoreId(conn);

      // Rate for stock adjustment
      const rate = data.unit_price && data.unit_price > 0
        ? data.unit_price
        : (currentItem.item_purchase_unit_price || currentItem.item_sale_unit_price || 0.0);

      const totalVal = Math.abs(data.quantity * rate);

      // 1. Insert adjustment record
      const adjRes = conn.prepare(`
        INSERT INTO kb_item_adjustments (
          item_id, adjustment_type, quantity, unit_id, unit_price,
          total_value, adjustment_reason, adjustment_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        data.item_id,
        data.adjustment_type,
        data.quantity,
        data.unit_id ?? currentItem.base_unit_id ?? 1,
        rate,
        totalVal,
        data.adjustment_reason || '',
        data.adjustment_date || new Date().toISOString().split('T')[0]
      );

      // 2. Single-Source-of-Truth: update store_stock & recompute kb_items + log movement
      applyWarehouseStockDelta(conn, {
        itemId: data.item_id,
        storeId: targetStoreId,
        quantityDelta: qtyDelta,
        movementType: 'ADJUSTMENT',
        referenceNumber: `ADJ-${adjRes.lastInsertRowid}`,
        notes: data.adjustment_reason || `Manual ${data.adjustment_type} adjustment`,
      });

      if (data.batch_number || data.expiry_date || data.mfg_date) {
        applyBatchStockDelta(conn, {
          itemId: data.item_id,
          storeId: targetStoreId,
          batchNumber: data.batch_number,
          mfgDate: data.mfg_date,
          expiryDate: data.expiry_date,
          mrp: currentItem.item_mrp || 0,
          purchasePrice: rate,
          salePrice: currentItem.item_sale_unit_price || 0,
          quantityDelta: qtyDelta,
          fallbackRef: `ADJ-${adjRes.lastInsertRowid}`,
        });
      }

      const updatedItem = this.getItemById(data.item_id)!;
      const adjustmentRecord = conn.prepare('SELECT * FROM kb_item_adjustments WHERE adjustment_id = ?').get(adjRes.lastInsertRowid) as StockAdjustment;

      recordItemGraphLazy(data.item_id, conn);
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Items',
          description: `Adjusted stock for "${updatedItem.item_name}" (${data.adjustment_type === 'add' ? '+' : '-'}${data.quantity})`,
          entityType: 'item',
          entityId: data.item_id,
        },
        conn
      );

      return { item: updatedItem, adjustment: adjustmentRecord };
    });
  }

  public listUnits(): ItemUnit[] {
    const conn = this.getConn();
    return conn.prepare('SELECT * FROM kb_item_units ORDER BY unit_name ASC').all() as ItemUnit[];
  }

  public createUnit(data: { name: string; short_name: string }): ItemUnit {
    const conn = this.getConn();
    const res = conn.prepare(`
      INSERT INTO kb_item_units (unit_name, unit_short_name, unit_full_name_editable, unit_deletable)
      VALUES (?, ?, 1, 1)
    `).run(data.name.toUpperCase().trim(), data.short_name.toUpperCase().trim());
    return conn.prepare('SELECT * FROM kb_item_units WHERE unit_id = ?').get(res.lastInsertRowid) as ItemUnit;
  }

  public listUnitConversions(item_id?: number): UnitConversion[] {
    const conn = this.getConn();
    let query = `
      SELECT m.*, u1.unit_name AS base_unit_name, u2.unit_name AS secondary_unit_name
      FROM kb_item_units_mapping m
      JOIN kb_item_units u1 ON m.base_unit_id = u1.unit_id
      JOIN kb_item_units u2 ON m.secondary_unit_id = u2.unit_id
    `;
    const params: any[] = [];
    if (item_id) {
      query += ' WHERE m.item_id = ?';
      params.push(item_id);
    }
    return conn.prepare(query).all(...params) as UnitConversion[];
  }

  public listCategories(): ItemCategory[] {
    const conn = this.getConn();
    return conn.prepare('SELECT * FROM kb_item_categories ORDER BY category_name ASC').all() as ItemCategory[];
  }

  public createCategory(name: string, description?: string): ItemCategory {
    const conn = this.getConn();
    const res = conn.prepare('INSERT INTO kb_item_categories (category_name, category_description) VALUES (?, ?)').run(name.trim(), description || '');
    return conn.prepare('SELECT * FROM kb_item_categories WHERE category_id = ?').get(res.lastInsertRowid) as ItemCategory;
  }

  public getInventorySummaryStats(): InventorySummaryStats {
    const conn = this.getConn();
    const rows = conn.prepare(`
      SELECT item_type, item_stock_quantity, item_min_stock_quantity, item_stock_value
      FROM kb_items
      WHERE item_is_active = 1
    `).all() as { item_type: number; item_stock_quantity: number; item_min_stock_quantity: number; item_stock_value: number }[];

    let totalStockValue = 0;
    let lowStockCount = 0;
    let goodsCount = 0;
    let servicesCount = 0;

    for (const r of rows) {
      totalStockValue += r.item_stock_value || 0;
      if (r.item_type === 1) {
        goodsCount++;
        if (r.item_stock_quantity < 0 || (r.item_min_stock_quantity > 0 && r.item_stock_quantity <= r.item_min_stock_quantity)) {
          lowStockCount++;
        }
      } else if (r.item_type === 2) {
        servicesCount++;
      }
    }

    return {
      totalStockValue,
      lowStockCount,
      totalItems: rows.length,
      goodsCount,
      servicesCount,
    };
  }

  public getItemTransactionHistory(itemId: number, itemName?: string): any[] {
    const conn = this.getConn();
    const safeName = (itemName || '').trim();
    const txnRows = conn.prepare(`
      SELECT 
        li.lineitem_id,
        li.lineitem_txn_id,
        li.item_id,
        li.item_name,
        li.quantity,
        COALESCE(li.lineitem_free_quantity, 0) AS lineitem_free_quantity,
        li.priceperunit,
        li.total_amount,
        li.lineitem_tax_amount,
        li.lineitem_discount_amount,
        COALESCE(li.lineitem_batch_number, '') AS batch_number,
        COALESCE(li.lineitem_expiry_date, '') AS expiry_date,
        COALESCE(s.store_name, 'Main Warehouse / Store') AS store_name,
        t.txn_id,
        t.txn_type,
        t.txn_ref_number_char,
        t.txn_date,
        t.txn_status,
        COALESCE(t.txn_date_created, t.txn_date) AS created_at,
        n.name_id AS party_id,
        COALESCE(n.full_name, 'Cash Party') AS party_name,
        COALESCE(n.phone_number, '') AS party_phone
      FROM kb_lineitems li
      JOIN kb_transactions t ON li.lineitem_txn_id = t.txn_id
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN stores s ON COALESCE(li.lineitem_store_id, t.store_id, 1) = s.store_id
      WHERE (
          li.item_id = ?
          OR (li.item_id IS NULL AND LOWER(TRIM(li.item_name)) = LOWER(TRIM(?)) AND ? != '')
        )
        AND COALESCE(t.is_deleted, 0) = 0
        AND t.txn_status != 4
      ORDER BY t.txn_date DESC, t.txn_id DESC
      LIMIT 500
    `).all(itemId, safeName, safeName);

    let adjRows: any[] = [];
    try {
      adjRows = conn.prepare(`
        SELECT
          (a.adjustment_id * -1) AS lineitem_id,
          0 AS lineitem_txn_id,
          a.item_id,
          ? AS item_name,
          a.quantity,
          0 AS lineitem_free_quantity,
          COALESCE(a.unit_price, 0) AS priceperunit,
          COALESCE(a.total_value, 0) AS total_amount,
          0 AS lineitem_tax_amount,
          0 AS lineitem_discount_amount,
          '' AS batch_number,
          '' AS expiry_date,
          'Stock Adjustment' AS store_name,
          (a.adjustment_id * -1) AS txn_id,
          CASE WHEN UPPER(COALESCE(a.adjustment_type, '')) IN ('ADD', 'OPENING', 'IN', '1', '11') THEN 11 ELSE 12 END AS txn_type,
          COALESCE(NULLIF(a.adjustment_reason, ''), 'Stock Adjustment') AS txn_ref_number_char,
          COALESCE(a.adjustment_date, '') AS txn_date,
          1 AS txn_status,
          COALESCE(a.adjustment_date, '') AS created_at,
          NULL AS party_id,
          'Inventory Adjustment' AS party_name,
          '' AS party_phone
        FROM kb_item_adjustments a
        WHERE a.item_id = ?
        ORDER BY a.adjustment_date DESC, a.adjustment_id DESC
        LIMIT 200
      `).all(safeName, itemId);
    } catch {
      // kb_item_adjustments may not exist on legacy databases
    }

    const combined = [...txnRows, ...adjRows];
    combined.sort((a, b) => {
      const da = String(a.txn_date || '');
      const db = String(b.txn_date || '');
      if (db !== da) return db.localeCompare(da);
      return Number(b.txn_id || 0) - Number(a.txn_id || 0);
    });
    return combined;
  }
}
