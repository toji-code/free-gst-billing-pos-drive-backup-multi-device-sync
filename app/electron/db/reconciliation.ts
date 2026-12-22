import { SQLiteConnection } from './connection';
import { roundMoney, subMoney } from '../../src/utils/money';

export interface OrphanSaleRow {
  txn_id: number;
  ref_number: string;
  txn_date: string;
  txn_balance_amount: number;
  recommendation: string;
}

export interface ReconciliationReport {
  receivables: {
    cachedReceivables: number;
    unpaidSalesBalance: number;
    unpaidLinkedSalesBalance: number;
    unpaidOrphanSalesTotal: number;
    drift: number;
    linkedReceivablesDrift: number;
    unlinkedOrphanSales: OrphanSaleRow[];
  };
  payables: {
    cachedPayables: number;
    unpaidPurchaseBalance: number;
    drift: number;
  };
  inventory: {
    totalItems: number;
    driftedCount: number;
    driftedItems: Array<{
      item_id: number;
      item_name: string;
      current_qty: number;
      opening_qty: number;
      movement_sum: number;
      delta: number;
    }>;
  };
}

export interface OpeningStockRepairItem {
  item_id: number;
  item_name: string;
  current_qty: number;
  opening_qty: number;
  movement_sum: number;
  implied_opening: number;
}

export interface OpeningStockRepairResult {
  dryRun: boolean;
  candidates: OpeningStockRepairItem[];
  repairedCount: number;
}

/**
 * Read-only reconciliation audit helper.
 * Explicitly separates linkedReceivablesDrift (real party ledger mismatch)
 * from unlinkedOrphanSales (txn_name_id IS NULL with unpaid balance),
 * payables parity, and per-item stock drift against kb_stock_movements.
 */
export function runFinancialAndStockReconciliation(conn: SQLiteConnection): ReconciliationReport {
  const cachedReceivables = roundMoney(
    (conn.prepare(`SELECT COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS v FROM kb_names`).get() as any)?.v ?? 0
  );
  const cachedPayables = roundMoney(
    (conn.prepare(`SELECT COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS v FROM kb_names`).get() as any)?.v ?? 0
  );
  const unpaidSalesBalance = roundMoney(
    (
      conn
        .prepare(
          `SELECT COALESCE(SUM(txn_balance_amount), 0) AS v
           FROM kb_transactions
           WHERE txn_type = 1 AND COALESCE(is_deleted, 0) = 0 AND txn_balance_amount > 0`
        )
        .get() as any
    )?.v ?? 0
  );
  const unpaidLinkedSalesBalance = roundMoney(
    (
      conn
        .prepare(
          `SELECT COALESCE(SUM(txn_balance_amount), 0) AS v
           FROM kb_transactions
           WHERE txn_type = 1 AND txn_name_id IS NOT NULL AND COALESCE(is_deleted, 0) = 0 AND txn_balance_amount > 0`
        )
        .get() as any
    )?.v ?? 0
  );
  const unpaidPurchaseBalance = roundMoney(
    (
      conn
        .prepare(
          `SELECT COALESCE(SUM(txn_balance_amount), 0) AS v
           FROM kb_transactions
           WHERE txn_type = 2 AND COALESCE(is_deleted, 0) = 0 AND txn_balance_amount > 0`
        )
        .get() as any
    )?.v ?? 0
  );

  const orphanRows = conn
    .prepare(
      `SELECT txn_id, txn_ref_number_char, txn_date, txn_balance_amount
       FROM kb_transactions
       WHERE txn_type = 1 AND txn_name_id IS NULL AND txn_balance_amount > 0 AND COALESCE(is_deleted, 0) = 0
       ORDER BY txn_date DESC, txn_id DESC`
    )
    .all() as any[];

  const unlinkedOrphanSales: OrphanSaleRow[] = orphanRows.map((r) => ({
    txn_id: Number(r.txn_id),
    ref_number: String(r.txn_ref_number_char || ''),
    txn_date: String(r.txn_date || ''),
    txn_balance_amount: roundMoney(r.txn_balance_amount),
    recommendation: 'Link this unpaid invoice to a customer party or record payment in full to clear orphan receivable.',
  }));

  let unpaidOrphanSalesTotal = 0;
  for (const row of unlinkedOrphanSales) {
    unpaidOrphanSalesTotal = roundMoney(unpaidOrphanSalesTotal + row.txn_balance_amount);
  }

  const itemRows = conn
    .prepare(
      `SELECT
         i.item_id,
         i.item_name,
         COALESCE(i.item_stock_quantity, 0) AS current_qty,
         COALESCE(i.opening_stock_quantity, 0) AS opening_qty,
         COALESCE(SUM(CASE WHEN COALESCE(m.is_deleted, 0) = 0 THEN m.quantity_delta ELSE 0 END), 0) AS movement_sum
       FROM kb_items i
       LEFT JOIN kb_stock_movements m ON m.item_id = i.item_id
       GROUP BY i.item_id`
    )
    .all() as any[];

  const driftedItems = itemRows
    .map((r) => {
      const current_qty = Number(r.current_qty || 0);
      const opening_qty = Number(r.opening_qty || 0);
      const movement_sum = Number(r.movement_sum || 0);
      const delta = roundMoney(current_qty - (opening_qty + movement_sum));
      return {
        item_id: Number(r.item_id),
        item_name: String(r.item_name || ''),
        current_qty,
        opening_qty,
        movement_sum,
        delta,
      };
    })
    .filter((r) => Math.abs(r.delta) > 0.001);

  return {
    receivables: {
      cachedReceivables,
      unpaidSalesBalance,
      unpaidLinkedSalesBalance,
      unpaidOrphanSalesTotal,
      drift: subMoney(unpaidSalesBalance, cachedReceivables),
      linkedReceivablesDrift: subMoney(unpaidLinkedSalesBalance, cachedReceivables),
      unlinkedOrphanSales,
    },
    payables: {
      cachedPayables,
      unpaidPurchaseBalance,
      drift: subMoney(unpaidPurchaseBalance, cachedPayables),
    },
    inventory: {
      totalItems: itemRows.length,
      driftedCount: driftedItems.length,
      driftedItems,
    },
  };
}

/**
 * Safe, idempotent opening-stock parity repair helper.
 * Dry-run by default: returns exact per-item repair plan without mutating live data.
 */
export function repairMissingOpeningStockMovements(
  conn: SQLiteConnection,
  options?: { dryRun?: boolean; storeId?: number }
): OpeningStockRepairResult {
  const dryRun = options?.dryRun !== false;
  const rows = conn
    .prepare(
      `SELECT
         i.item_id,
         i.item_name,
         COALESCE(i.item_stock_quantity, 0) AS current_qty,
         COALESCE(i.opening_stock_quantity, 0) AS opening_qty,
         COALESCE(SUM(CASE WHEN COALESCE(m.is_deleted, 0) = 0 THEN m.quantity_delta ELSE 0 END), 0) AS movement_sum,
         SUM(CASE WHEN m.movement_type = 'OPENING_STOCK' AND COALESCE(m.is_deleted, 0) = 0 THEN 1 ELSE 0 END) AS opening_mov_count
       FROM kb_items i
       LEFT JOIN kb_stock_movements m ON m.item_id = i.item_id
       GROUP BY i.item_id`
    )
    .all() as any[];

  const candidates: OpeningStockRepairItem[] = rows
    .filter((r) => {
      const openingQty = Number(r.opening_qty || 0);
      const openingMovCount = Number(r.opening_mov_count || 0);
      const currentQty = Number(r.current_qty || 0);
      const movementSum = Number(r.movement_sum || 0);
      return openingQty === 0 && openingMovCount === 0 && Math.abs(currentQty - movementSum) > 0.001;
    })
    .map((r) => {
      const current_qty = Number(r.current_qty || 0);
      const opening_qty = Number(r.opening_qty || 0);
      const movement_sum = Number(r.movement_sum || 0);
      return {
        item_id: Number(r.item_id),
        item_name: String(r.item_name || ''),
        current_qty,
        opening_qty,
        movement_sum,
        implied_opening: roundMoney(current_qty - movement_sum),
      };
    });

  if (dryRun || candidates.length === 0) {
    return { dryRun: true, candidates, repairedCount: 0 };
  }

  const defaultStoreId =
    options?.storeId && options.storeId > 0
      ? options.storeId
      : Number((conn.prepare(`SELECT store_id FROM stores ORDER BY store_id ASC LIMIT 1`).get() as any)?.store_id ?? 1);

  let repairedCount = 0;
  conn.transaction(() => {
    const updItem = conn.prepare(`UPDATE kb_items SET opening_stock_quantity = ? WHERE item_id = ?`);
    const insMov = conn.prepare(
      `INSERT INTO kb_stock_movements (item_id, store_id, movement_type, quantity_delta, balance_after, reference_number, notes, created_at)
       VALUES (?, ?, 'OPENING_STOCK', ?, ?, ?, 'Backfilled implied opening stock by reconciliation repair', datetime('now'))`
    );
    for (const c of candidates) {
      updItem.run(c.implied_opening, c.item_id);
      insMov.run(c.item_id, defaultStoreId, c.implied_opening, c.current_qty, `REPAIR-OPEN-${c.item_id}`);
      repairedCount++;
    }
  });

  return { dryRun: false, candidates, repairedCount };
}
