import { SQLiteConnection } from '../connection';
import { logVoucherAudit } from '../audit-log';
import { computeRoundOff, roundMoney, toPaise } from '../../../src/utils/money';

export interface NegativeStockAnomalyLine {
  itemId: number;
  itemName: string;
  currentStock: number;
  txnId: number;
  lineItemId: number;
  txnType: number;
  txnRef: string;
  txnDate: string;
  partyId: number | null;
  partyName: string;
  partyGstin: string | null;
  lineQty: number;
  anomalyQty: number;
  lineTotal: number;
}

export interface NegativePartyBalanceAnomaly {
  partyId: number;
  partyName: string;
  partyType: number;
  phone: string | null;
  gstin: string | null;
  balance: number;
}

export interface ResolveAnomalyResult {
  success: boolean;
  requiresGstinConfirmation?: boolean;
  partyName?: string;
  gstin?: string | null;
  error?: string;
  newLineQty?: number;
  newItemStock?: number;
  newInvoiceTotal?: number;
  lineDeleted?: boolean;
}

function hasColumn(conn: SQLiteConnection, tableName: string, colName: string): boolean {
  try {
    const safe = tableName.replace(/[^a-zA-Z0-9_]/g, '');
    const cols = conn.prepare(`PRAGMA table_info("${safe}")`).all() as Array<{ name: string }>;
    return cols.some((c) => String(c?.name || '').toLowerCase() === colName.toLowerCase());
  } catch {
    return false;
  }
}

export function getNegativeStockAnomalies(conn: SQLiteConnection): NegativeStockAnomalyLine[] {
  const hasItemActive = hasColumn(conn, 'kb_items', 'item_is_active');
  const hasTxnDeleted = hasColumn(conn, 'kb_transactions', 'is_deleted');
  const hasLineDeleted = hasColumn(conn, 'kb_lineitems', 'is_deleted');
  const hasGstin = hasColumn(conn, 'kb_names', 'name_gstin_number');

  const negItems = conn
    .prepare(
      `SELECT item_id, item_name, COALESCE(item_stock_quantity, 0) as current_stock
       FROM kb_items
       WHERE COALESCE(item_type, 1) = 1
         AND COALESCE(item_stock_quantity, 0) < 0
         ${hasItemActive ? 'AND COALESCE(item_is_active, 1) = 1' : ''}
       ORDER BY item_stock_quantity ASC, item_name ASC`
    )
    .all() as Array<{ item_id: number; item_name: string; current_stock: number }>;

  if (negItems.length === 0) return [];

  const lineQuery = conn.prepare(
    `SELECT l.lineitem_id, l.lineitem_txn_id as txn_id, l.quantity, l.total_amount,
            t.txn_type, t.txn_ref_number_char as txn_ref, t.txn_date,
            t.txn_name_id as party_id,
            COALESCE(n.full_name, 'Walk-in / Cash') as party_name,
            ${hasGstin ? 'n.name_gstin_number' : 'NULL'} as party_gstin
     FROM kb_lineitems l
     JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
     LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
     WHERE l.item_id = ?
       AND COALESCE(t.txn_status, 1) != 4
       ${hasTxnDeleted ? 'AND COALESCE(t.is_deleted, 0) = 0' : ''}
       ${hasLineDeleted ? 'AND COALESCE(l.is_deleted, 0) = 0' : ''}
       AND t.txn_type IN (1, 101, 2, 11, 12, 21, 23)
     ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) ASC, t.txn_id ASC, l.lineitem_id ASC`
  );

  const anomalies: NegativeStockAnomalyLine[] = [];

  for (const item of negItems) {
    const currentStock = Number(item.current_stock || 0);
    const deficitNeeded = Math.abs(currentStock);
    const lines = lineQuery.all(item.item_id) as Array<{
      lineitem_id: number;
      txn_id: number;
      quantity: number;
      total_amount: number;
      txn_type: number;
      txn_ref: string | null;
      txn_date: string;
      party_id: number | null;
      party_name: string;
      party_gstin: string | null;
    }>;

    // Calculate net movement across known transactions to derive exact opening balance
    let netDelta = 0;
    for (const l of lines) {
      const q = Number(l.quantity || 0);
      if ([2, 21, 11].includes(l.txn_type)) netDelta += q;
      else if ([1, 101, 23, 12].includes(l.txn_type)) netDelta -= q;
    }

    let runningBal = roundMoney(currentStock - netDelta);
    const itemCulprits: NegativeStockAnomalyLine[] = [];

    for (const l of lines) {
      const q = Number(l.quantity || 0);
      if (q <= 0) continue;

      if ([2, 21, 11].includes(l.txn_type)) {
        runningBal = roundMoney(runningBal + q);
        continue;
      }

      if ([1, 101, 23, 12].includes(l.txn_type)) {
        const prevBal = runningBal;
        runningBal = roundMoney(runningBal - q);

        // Only flag sale lines (1=Sale Invoice, 101=POS) that pushed balance below 0
        if ((l.txn_type === 1 || l.txn_type === 101) && runningBal < 0) {
          const pushedBelow = prevBal > 0 ? roundMoney(q - prevBal) : q;
          if (pushedBelow > 0) {
            const cleanGstin = String(l.party_gstin || '').trim() || null;
            itemCulprits.push({
              itemId: item.item_id,
              itemName: item.item_name,
              currentStock,
              txnId: l.txn_id,
              lineItemId: l.lineitem_id,
              txnType: l.txn_type,
              txnRef: String(l.txn_ref || `TXN-${l.txn_id}`),
              txnDate: String(l.txn_date || '').slice(0, 10),
              partyId: l.party_id ? Number(l.party_id) : null,
              partyName: String(l.party_name || 'Walk-in / Cash'),
              partyGstin: cleanGstin,
              lineQty: q,
              anomalyQty: Math.min(q, pushedBelow),
              lineTotal: roundMoney(l.total_amount || 0),
            });
          }
        }
      }
    }

    // Cap attributed anomalyQty from the most recent culprits backwards so sum(anomalyQty) <= |currentStock|
    if (itemCulprits.length > 0) {
      let remaining = deficitNeeded;
      const capped: NegativeStockAnomalyLine[] = [];
      for (let i = itemCulprits.length - 1; i >= 0 && remaining > 0.0001; i--) {
        const c = itemCulprits[i];
        const alloc = roundMoney(Math.min(c.anomalyQty, remaining));
        if (alloc > 0) {
          capped.unshift({ ...c, anomalyQty: alloc });
          remaining = roundMoney(remaining - alloc);
        }
      }
      anomalies.push(...capped);
    }
  }

  return anomalies;
}

export function getNegativePartyBalanceAnomalies(conn: SQLiteConnection): NegativePartyBalanceAnomaly[] {
  const hasGstin = hasColumn(conn, 'kb_names', 'name_gstin_number');
  const hasNameType = hasColumn(conn, 'kb_names', 'name_type');
  try {
    const rows = conn
      .prepare(
        `SELECT name_id, full_name,
                ${hasNameType ? 'COALESCE(name_type, 1)' : '1'} as name_type,
                phone_number,
                ${hasGstin ? 'name_gstin_number' : 'NULL'} as gstin,
                COALESCE(amount, 0) as balance
         FROM kb_names
         WHERE COALESCE(amount, 0) < 0
         ${hasNameType ? 'AND COALESCE(name_type, 1) = 1' : ''}
         ORDER BY amount ASC, full_name ASC`
      )
      .all() as Array<any>;

    return rows.map((r) => ({
      partyId: Number(r.name_id),
      partyName: String(r.full_name || 'Unnamed Party'),
      partyType: Number(r.name_type || 1),
      phone: r.phone_number || null,
      gstin: String(r.gstin || '').trim() || null,
      balance: roundMoney(r.balance || 0),
    }));
  } catch {
    return [];
  }
}

export interface DataIntegrityDiagnostics {
  blankInvoiceNumbers: number;
  balanceMismatches: number;
  statusContradictions: number;
  samples: {
    blankInvoiceTxnIds: number[];
    balanceMismatchTxnIds: number[];
    statusContradictionTxnIds: number[];
  };
}

/**
 * Safely coalesces any legacy rows where `supplier_invoice_number` is populated
 * while canonical `txn_ref_number_char` is blank. Never overwrites existing values.
 */
export function repairCanonicalInvoiceNumbers(conn: SQLiteConnection): number {
  const isRo = typeof (conn as any).isReadOnly === 'function' ? Boolean((conn as any).isReadOnly()) : false;
  if (isRo) return 0;
  try {
    const needsRepair = conn
      .prepare(
        `SELECT 1 FROM kb_transactions
         WHERE COALESCE(is_deleted, 0) = 0
           AND (txn_ref_number_char IS NULL OR TRIM(txn_ref_number_char) = '')
           AND supplier_invoice_number IS NOT NULL
           AND TRIM(supplier_invoice_number) != ''
         LIMIT 1`
      )
      .get();
    if (!needsRepair) return 0;

    const res = conn
      .prepare(
        `UPDATE kb_transactions
         SET txn_ref_number_char = TRIM(supplier_invoice_number)
         WHERE COALESCE(is_deleted, 0) = 0
           AND (txn_ref_number_char IS NULL OR TRIM(txn_ref_number_char) = '')
           AND supplier_invoice_number IS NOT NULL
           AND TRIM(supplier_invoice_number) != ''`
      )
      .run();
    return Number(res?.changes || 0);
  } catch {
    return 0;
  }
}

/**
 * Read-only data integrity check surfacing blank invoice numbers,
 * invalid balances, and payment-status contradictions.
 */
export function getDataIntegrityDiagnostics(conn: SQLiteConnection): DataIntegrityDiagnostics {
  const blankRows = conn
    .prepare(
      `SELECT txn_id FROM kb_transactions
       WHERE COALESCE(is_deleted, 0) = 0
         AND txn_status != 4
         AND txn_type IN (1, 2, 21, 23, 101)
         AND (txn_ref_number_char IS NULL OR TRIM(txn_ref_number_char) = '')
         AND (supplier_invoice_number IS NULL OR TRIM(supplier_invoice_number) = '')
       LIMIT 20`
    )
    .all() as Array<{ txn_id: number }>;

  const balRows = conn
    .prepare(
      `SELECT txn_id FROM kb_transactions
       WHERE COALESCE(is_deleted, 0) = 0
         AND txn_status != 4
         AND txn_type IN (1, 2, 21, 23, 101)
         AND (COALESCE(txn_balance_amount, 0) < -0.01 OR COALESCE(txn_balance_amount, 0) > COALESCE(txn_total_amount, 0) + 0.01)
       LIMIT 20`
    )
    .all() as Array<{ txn_id: number }>;

  const statusRows = conn
    .prepare(
      `SELECT txn_id FROM kb_transactions
       WHERE COALESCE(is_deleted, 0) = 0
         AND txn_status != 4
         AND txn_type IN (1, 2, 101)
         AND (
           (txn_status = 3 AND COALESCE(txn_balance_amount, 0) > 0.01)
           OR (txn_status = 1 AND COALESCE(txn_total_amount, 0) > 0.01 AND COALESCE(txn_balance_amount, 0) <= 0.01)
         )
       LIMIT 20`
    )
    .all() as Array<{ txn_id: number }>;

  return {
    blankInvoiceNumbers: blankRows.length,
    balanceMismatches: balRows.length,
    statusContradictions: statusRows.length,
    samples: {
      blankInvoiceTxnIds: blankRows.map((r) => Number(r.txn_id)),
      balanceMismatchTxnIds: balRows.map((r) => Number(r.txn_id)),
      statusContradictionTxnIds: statusRows.map((r) => Number(r.txn_id)),
    },
  };
}

function runInTransaction<T>(conn: SQLiteConnection, fn: () => T): T {
  const res = (conn as any).transaction(fn);
  return typeof res === 'function' ? res() : res;
}

export function resolveNegativeStockAnomaly(
  conn: SQLiteConnection,
  input: { txnId: number; lineItemId: number; trimQty: number; allowGstin?: boolean }
): ResolveAnomalyResult {
  const hasGstin = hasColumn(conn, 'kb_names', 'name_gstin_number');
  const hasTotalCol = hasColumn(conn, 'kb_transactions', 'txn_total_amount');
  const hasStockVal = hasColumn(conn, 'kb_items', 'item_stock_value');
  const hasPurchasePrice = hasColumn(conn, 'kb_items', 'item_purchase_unit_price');
  const hasRoundOff = hasColumn(conn, 'kb_transactions', 'txn_round_off_amount');
  const hasDiscAmt = hasColumn(conn, 'kb_transactions', 'txn_discount_amount');

  return runInTransaction(conn, (): ResolveAnomalyResult => {
    const line = conn
      .prepare(
        `SELECT l.lineitem_id, l.lineitem_txn_id, l.item_id, l.quantity, l.priceperunit,
                l.total_amount, l.lineitem_tax_amount, l.lineitem_discount_amount,
                t.txn_ref_number_char, t.txn_type, t.txn_cash_amount, t.txn_balance_amount,
                ${hasTotalCol ? 't.txn_total_amount' : '0'} as txn_total_amount,
                ${hasDiscAmt ? 'COALESCE(t.txn_discount_amount, 0)' : '0'} as txn_discount_amount,
                COALESCE(n.full_name, 'Walk-in / Cash') as party_name,
                ${hasGstin ? 'n.name_gstin_number' : 'NULL'} as party_gstin
         FROM kb_lineitems l
         JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
         LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
         WHERE l.lineitem_id = ? AND l.lineitem_txn_id = ?`
      )
      .get(input.lineItemId, input.txnId) as any;

    if (!line) {
      return { success: false, error: 'Line item not found or already removed.' };
    }

    const oldQty = Number(line.quantity || 0);
    const trimQty = Number(input.trimQty || 0);
    if (!Number.isFinite(trimQty) || trimQty <= 0 || trimQty > oldQty) {
      return { success: false, error: `Invalid trim quantity (${trimQty}) for line qty (${oldQty}).` };
    }

    const cleanGstin = String(line.party_gstin || '').trim() || null;
    if (cleanGstin && !input.allowGstin) {
      return {
        success: false,
        requiresGstinConfirmation: true,
        partyName: String(line.party_name || 'Customer'),
        gstin: cleanGstin,
      };
    }

    const newQty = roundMoney(oldQty - trimQty);
    const lineDeleted = newQty <= 0.0001;

    if (lineDeleted) {
      conn.prepare('DELETE FROM kb_lineitems WHERE lineitem_id = ?').run(input.lineItemId);
    } else {
      const ratio = newQty / oldQty;
      const newLineTotal = roundMoney(Number(line.total_amount || 0) * ratio);
      const newLineTax = roundMoney(Number(line.lineitem_tax_amount || 0) * ratio);
      const newLineDisc = roundMoney(Number(line.lineitem_discount_amount || 0) * ratio);
      conn
        .prepare(
          `UPDATE kb_lineitems
           SET quantity = ?, total_amount = ?, lineitem_tax_amount = ?, lineitem_discount_amount = ?
           WHERE lineitem_id = ?`
        )
        .run(newQty, newLineTotal, newLineTax, newLineDisc, input.lineItemId);
    }

    // Recalculate invoice header totals from remaining lines using paise math
    const agg = conn
      .prepare(
        `SELECT COALESCE(SUM(total_amount), 0) as sum_total,
                COALESCE(SUM(lineitem_tax_amount), 0) as sum_tax
         FROM kb_lineitems
         WHERE lineitem_txn_id = ?`
      )
      .get(input.txnId) as { sum_total: number; sum_tax: number };

    const rawHeaderTotal = roundMoney(Math.max(0, Number(agg?.sum_total || 0) - Number(line.txn_discount_amount || 0)));
    const newTax = roundMoney(Number(agg?.sum_tax || 0));
    const roundOffObj = computeRoundOff(toPaise(rawHeaderTotal));
    const roundOff = roundOffObj.roundOffRupees;
    const newTotal = roundOffObj.roundedTotalRupees;

    const cashAmt = roundMoney(Number(line.txn_cash_amount || 0));
    const newBalance = roundMoney(Math.max(0, newTotal - cashAmt));
    const newStatus = newTotal <= 0.01 ? 3 : newBalance <= 0.01 ? 3 : cashAmt > 0 ? 2 : 1;

    const setParts = [
      'txn_tax_amount = ?',
      'txn_balance_amount = ?',
      'txn_status = ?',
    ];
    const params: any[] = [newTax, newBalance, newStatus];
    if (hasTotalCol) {
      setParts.push('txn_total_amount = ?');
      params.push(newTotal);
    }
    if (hasRoundOff) {
      setParts.push('txn_round_off_amount = ?');
      params.push(roundOff);
    }
    params.push(input.txnId);
    conn.prepare(`UPDATE kb_transactions SET ${setParts.join(', ')} WHERE txn_id = ?`).run(...params);

    // Restore item stock quantity (+trimQty)
    let newItemStock = 0;
    if (line.item_id) {
      const itemRow = conn
        .prepare(
          `SELECT COALESCE(item_stock_quantity, 0) as qty,
                  ${hasPurchasePrice ? 'COALESCE(item_purchase_unit_price, 0)' : '0'} as pprice
           FROM kb_items WHERE item_id = ?`
        )
        .get(line.item_id) as { qty: number; pprice: number } | undefined;
      if (itemRow) {
        newItemStock = roundMoney(Number(itemRow.qty || 0) + trimQty);
        if (hasStockVal) {
          const newVal = roundMoney(Math.max(0, newItemStock) * Number(itemRow.pprice || 0));
          conn
            .prepare('UPDATE kb_items SET item_stock_quantity = ?, item_stock_value = ? WHERE item_id = ?')
            .run(newItemStock, newVal, line.item_id);
        } else {
          conn
            .prepare('UPDATE kb_items SET item_stock_quantity = ? WHERE item_id = ?')
            .run(newItemStock, line.item_id);
        }
      }
    }

    logVoucherAudit(conn, {
      entityType: 'SALE',
      entityId: input.txnId,
      refNumber: String(line.txn_ref_number_char || `TXN-${input.txnId}`),
      action: 'UPDATE',
      actor: 'Owner',
      before: {
        reason: 'negative_stock_anomaly_trim',
        lineItemId: input.lineItemId,
        qty: oldQty,
        total: Number(line.txn_total_amount || 0),
      },
      after: {
        reason: 'negative_stock_anomaly_trim',
        lineItemId: input.lineItemId,
        qty: lineDeleted ? 0 : newQty,
        trimmedQty: trimQty,
        lineDeleted,
        total: newTotal,
        newItemStock,
      },
    });

    return {
      success: true,
      newLineQty: lineDeleted ? 0 : newQty,
      newItemStock,
      newInvoiceTotal: newTotal,
      lineDeleted,
    };
  });
}

export function resolveAllNegativeStockAnomalies(
  conn: SQLiteConnection,
  options: { skipGstin: boolean }
): { success: boolean; resolvedCount: number; skippedGstinCount: number; totalQtyTrimmed: number } {
  return runInTransaction(conn, () => {
    const anomalies = getNegativeStockAnomalies(conn);
    let resolvedCount = 0;
    let skippedGstinCount = 0;
    let totalQtyTrimmed = 0;

    for (const a of anomalies) {
      if (a.partyGstin && options.skipGstin) {
        skippedGstinCount += 1;
        continue;
      }
      const res = resolveNegativeStockAnomaly(conn, {
        txnId: a.txnId,
        lineItemId: a.lineItemId,
        trimQty: a.anomalyQty,
        allowGstin: !options.skipGstin,
      });
      if (res.success) {
        resolvedCount += 1;
        totalQtyTrimmed = roundMoney(totalQtyTrimmed + a.anomalyQty);
      }
    }

    return { success: true, resolvedCount, skippedGstinCount, totalQtyTrimmed };
  });
}
