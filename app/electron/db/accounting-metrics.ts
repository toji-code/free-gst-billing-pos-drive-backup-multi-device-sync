/**
 * Canonical Single-Source-of-Truth Accounting & KPI Formulas.
 *
 * STRICT RULES:
 * 1. Pure-Node only (ZERO 'electron' imports — safe in worker_threads & MCP server).
 * 2. Every repository (reports, sales, purchase, payment, banking, party) MUST import
 *    its core monetary expressions from this module so Dashboard, List KPIs, Analytics,
 *    Cash & Bank, and Registers never diverge.
 */

/** Epsilon threshold for non-zero party receivable/payable classification (matches Vyapar). */
export const PARTY_BALANCE_EPSILON = 0.01;

/** Standard SQL predicate for active (non-deleted, non-cancelled) vouchers. */
export function SQL_ACTIVE_TXN(alias = 't'): string {
  return `COALESCE(${alias}.is_deleted, 0) = 0 AND COALESCE(${alias}.txn_status, 1) != 4`;
}

/**
 * Canonical Voucher Total.
 * Always prefers txn_total_amount when positive; falls back to cash + balance only when total is 0/NULL.
 */
export function SQL_TXN_TOTAL(alias = 't'): string {
  return `COALESCE(NULLIF(${alias}.txn_total_amount, 0), COALESCE(${alias}.txn_cash_amount, 0) + COALESCE(${alias}.txn_balance_amount, 0))`;
}

/** Canonical remaining unpaid balance due on an invoice/bill (clamped >= 0). */
export function SQL_BILL_BALANCE_DUE(alias = 't'): string {
  return `MAX(0, COALESCE(${alias}.txn_balance_amount, 0))`;
}

/**
 * Canonical Bill Settled / Paid / Received amount.
 * Accounts for BOTH billing-time cash/bank payment (txn_cash_amount) AND subsequent linked
 * Payment-In / Payment-Out settlements that reduced txn_balance_amount.
 * Guarantees: SQL_BILL_SETTLED_AMOUNT + SQL_BILL_BALANCE_DUE === SQL_TXN_TOTAL
 * for every non-overpaid invoice/bill.
 */
export function SQL_BILL_SETTLED_AMOUNT(alias = 't'): string {
  return `MAX(COALESCE(${alias}.txn_cash_amount, 0), MAX(0, ${SQL_TXN_TOTAL(alias)} - ${SQL_BILL_BALANCE_DUE(alias)}))`;
}

/**
 * Canonical Actual Cash/Bank Drawer Movement.
 * Strictly equals txn_cash_amount when positive. NEVER substitutes txn_total_amount
 * when txn_cash_amount = 0 and txn_status = 3, because linked Payment-In / Payment-Out
 * vouchers already post their own cash/bank flow!
 */
export function SQL_ACTUAL_CASHFLOW_AMOUNT(alias = 't'): string {
  return `MAX(0, COALESCE(${alias}.txn_cash_amount, 0))`;
}

/** Round to 2 decimal places (paise) safely. */
export function roundAccountingMoney(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Returns 'Credit' for unpaid/credit invoices or bills where zero cash/bank moved at billing time,
 * preventing misleading 'Cash' labels on credit Purchase/Sale Register rows.
 */
export function resolveDisplayPaymentMode(
  txnCashAmount: number | null | undefined,
  balanceDue: number | null | undefined,
  paymentTypeName: string | null | undefined
): string {
  const cash = Number(txnCashAmount || 0);
  const due = Number(balanceDue || 0);
  const cleanName = String(paymentTypeName || '').trim();
  if (cash <= 0.01 && due > 0.01) {
    return 'Credit';
  }
  if (!cleanName || cleanName.toLowerCase() === 'default') {
    return cash <= 0.01 ? 'Credit' : 'Cash';
  }
  return cleanName;
}

/** Returns true when a bank account row represents a dummy payment-mode stub (e.g., Cheque). */
export function isPaymentModeStubAccount(name: string | null | undefined, accountTypeRaw?: unknown): boolean {
  const lower = String(name || '').trim().toLowerCase();
  const typeUpper = String(accountTypeRaw || '').trim().toUpperCase();
  return lower === 'cheque' || lower === 'check' || typeUpper === 'CHEQUE';
}

/**
 * Canonical Single-Source-of-Truth Stock Valuation SQL (unrounded store_stock * purchase price).
 * Guarantees Dashboard Stock Value === Balance Sheet Inventory === Stock Summary Total Value (diff = ₹0.00).
 */
export const SQL_ITEM_STOCK_VALUE_TOTAL = `
  SELECT COALESCE(SUM(ss.quantity * i.item_purchase_unit_price), 0.0) AS stock_val
  FROM store_stock ss
  JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
  JOIN kb_items i ON ss.item_id = i.item_id AND i.item_is_active = 1 AND i.item_type = 1 AND COALESCE(i.is_deleted, 0) = 0
  WHERE COALESCE(ss.is_deleted, 0) = 0
`;

/** Per-item canonical unrounded stock value expression (safe for Stock Summary rows). */
export function SQL_ITEM_STOCK_VALUE(itemAlias = 'i'): string {
  return `COALESCE((
    SELECT SUM(ss.quantity * ${itemAlias}.item_purchase_unit_price) FROM store_stock ss
    JOIN stores s ON ss.store_id = s.store_id AND s.is_active = 1 AND COALESCE(s.is_deleted, 0) = 0
    WHERE ss.item_id = ${itemAlias}.item_id AND COALESCE(ss.is_deleted, 0) = 0
  ), 0.0)`;
}
