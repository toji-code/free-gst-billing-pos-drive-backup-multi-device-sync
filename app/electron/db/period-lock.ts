import { SQLiteConnection } from './connection';

export const BOOKS_LOCKED_UNTIL_KEY = 'books_locked_until_date';

function normalizeYmd(value: string | null | undefined): string {
  const s = String(value || '').trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? m[1] : '';
}

export function getPeriodLockDate(conn: SQLiteConnection): string {
  try {
    const row = conn
      .prepare(`SELECT setting_value FROM kb_settings WHERE setting_key = ? LIMIT 1`)
      .get(BOOKS_LOCKED_UNTIL_KEY) as any;
    return normalizeYmd(row?.setting_value);
  } catch {
    return '';
  }
}

export function setPeriodLockDate(conn: SQLiteConnection, lockDate: string | null | undefined): string {
  const normalized = normalizeYmd(lockDate);
  conn
    .prepare(
      `INSERT INTO kb_settings (setting_key, setting_value)
       VALUES (?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
    )
    .run(BOOKS_LOCKED_UNTIL_KEY, normalized);
  return normalized;
}

/**
 * Throws a clear, user-friendly error when a voucher mutation falls on or before
 * the configured books_locked_until_date (YYYY-MM-DD).
 */
export function assertPeriodNotLocked(
  conn: SQLiteConnection,
  txnDateStr: string | null | undefined,
  actionLabel: string
): void {
  const lockDate = getPeriodLockDate(conn);
  if (!lockDate) return;
  const txnDate = normalizeYmd(txnDateStr);
  if (!txnDate) return;
  if (txnDate <= lockDate) {
    throw new Error(
      `Period locked through ${lockDate}. Cannot ${actionLabel} transactions on or before ${lockDate}.`
    );
  }
}
