import { SQLiteConnection } from './connection';

/**
 * Idempotent composite performance indexes created safely on every DB open.
 * Wrapped individually so legacy/partial schemas never throw during boot or migration.
 */
export const PERFORMANCE_INDEX_SQLS: Array<{ name: string; sql: string }> = [
  {
    name: 'idx_kb_txn_name_active_date',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_txn_name_active_date ON kb_transactions (txn_name_id, is_deleted, txn_status, txn_date DESC, txn_id DESC)',
  },
  {
    name: 'idx_kb_txn_type_active_date',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_txn_type_active_date ON kb_transactions (txn_type, is_deleted, txn_status, txn_date DESC, txn_id DESC)',
  },
  {
    name: 'idx_kb_txn_active_date',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_txn_active_date ON kb_transactions (is_deleted, txn_status, txn_date DESC, txn_id DESC)',
  },
  {
    name: 'idx_kb_txn_payment_active_date',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_txn_payment_active_date ON kb_transactions (txn_payment_type_id, is_deleted, txn_status, txn_date DESC)',
  },
  {
    name: 'idx_kb_lineitems_txn_active',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_lineitems_txn_active ON kb_lineitems (lineitem_txn_id, is_deleted)',
  },
  {
    name: 'idx_kb_lineitems_item_active',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_lineitems_item_active ON kb_lineitems (item_id, is_deleted)',
  },
  {
    name: 'idx_kb_linked_source',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_linked_source ON kb_linked_transactions (source_txn_id)',
  },
  {
    name: 'idx_kb_linked_target',
    sql: 'CREATE INDEX IF NOT EXISTS idx_kb_linked_target ON kb_linked_transactions (target_txn_id)',
  },
];

export function ensurePerformanceIndexes(conn: SQLiteConnection): number {
  let existing = new Set<string>();
  try {
    const rows = conn.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as Array<{ name?: string }>;
    existing = new Set(rows.map((r) => String(r?.name || '')));
  } catch {
    // fall through to individual creation attempts
  }

  let missing = false;
  for (const idx of PERFORMANCE_INDEX_SQLS) {
    if (!existing.has(idx.name)) {
      missing = true;
      break;
    }
  }
  if (!missing) {
    return 0;
  }

  let created = 0;
  for (const idx of PERFORMANCE_INDEX_SQLS) {
    if (existing.has(idx.name)) continue;
    try {
      conn.exec(idx.sql);
      created++;
    } catch {
      // Safe no-op if legacy schema lacks an optional column/table
    }
  }
  return created;
}
