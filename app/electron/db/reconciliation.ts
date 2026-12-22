import { SQLiteConnection } from './connection';

export interface ReconciliationReport {
  receivables: {
    cachedReceivables: number;
    unpaidSalesBalance: number;
    drift: number;
    orphanUnpaidSales: Array<{
      txn_id: number;
      txn_ref_number_char: string;
      txn_date: string;
      txn_balance_amount: number;
    }>;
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

/**
 * Read-only reconciliation audit helper.
 * Explains receivables drift (including orphan unpaid sales with txn_name_id IS NULL),
 * payables parity, and per-item stock drift against kb_stock_movements.
 */
export function runFinancialAndStockReconciliation(conn: SQLiteConnection): ReconciliationReport {
  const cachedReceivables = Number(
    (conn.prepare(`SELECT COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0) AS v FROM kb_names`).get() as any)?.v ?? 0
  );
  const cachedPayables = Number(
    (conn.prepare(`SELECT COALESCE(SUM(CASE WHEN amount < 0 THEN ABS(amount) ELSE 0 END), 0) AS v FROM kb_names`).get() as any)?.v ?? 0
  );
  const unpaidSalesBalance = Number(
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
  const unpaidPurchaseBalance = Number(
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
  const orphanUnpaidSales = conn
    .prepare(
      `SELECT txn_id, txn_ref_number_char, txn_date, txn_balance_amount
       FROM kb_transactions
       WHERE txn_type = 1 AND txn_name_id IS NULL AND txn_balance_amount > 0 AND COALESCE(is_deleted, 0) = 0
       ORDER BY txn_date DESC, txn_id DESC`
    )
    .all() as Array<{
    txn_id: number;
    txn_ref_number_char: string;
    txn_date: string;
    txn_balance_amount: number;
  }>;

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
      const delta = Number((current_qty - (opening_qty + movement_sum)).toFixed(4));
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
      cachedReceivables: Number(cachedReceivables.toFixed(2)),
      unpaidSalesBalance: Number(unpaidSalesBalance.toFixed(2)),
      drift: Number((unpaidSalesBalance - cachedReceivables).toFixed(2)),
      orphanUnpaidSales,
    },
    payables: {
      cachedPayables: Number(cachedPayables.toFixed(2)),
      unpaidPurchaseBalance: Number(unpaidPurchaseBalance.toFixed(2)),
      drift: Number((unpaidPurchaseBalance - cachedPayables).toFixed(2)),
    },
    inventory: {
      totalItems: itemRows.length,
      driftedCount: driftedItems.length,
      driftedItems,
    },
  };
}
