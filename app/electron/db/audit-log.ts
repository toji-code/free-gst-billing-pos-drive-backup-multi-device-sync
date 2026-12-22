import { SQLiteConnection } from './connection';

export type VoucherAuditEntityType = 'SALE' | 'PURCHASE' | 'PAYMENT' | 'EXPENSE' | 'ITEM' | 'PARTY';
export type VoucherAuditAction = 'CREATE' | 'UPDATE' | 'CANCEL' | 'DELETE';

export interface VoucherAuditEntryInput {
  entityType: VoucherAuditEntityType;
  entityId?: number | null;
  refNumber?: string | null;
  action: VoucherAuditAction;
  actor?: string | null;
  before?: unknown;
  after?: unknown;
}

export interface VoucherAuditRow {
  audit_id: number;
  entity_type: VoucherAuditEntityType;
  entity_id: number | null;
  ref_number: string | null;
  action: VoucherAuditAction;
  actor: string;
  before_json: string | null;
  after_json: string | null;
  created_at_utc: string;
}

function safeJson(val: unknown): string | null {
  if (val === undefined || val === null) return null;
  try {
    return JSON.stringify(val);
  } catch {
    return null;
  }
}

/**
 * Append-only audit writer. Always call inside the caller's existing conn.transaction(...).
 */
export function logVoucherAudit(conn: SQLiteConnection, input: VoucherAuditEntryInput): void {
  try {
    conn
      .prepare(
        `INSERT INTO kb_audit_log (entity_type, entity_id, ref_number, action, actor, before_json, after_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.entityType,
        input.entityId ?? null,
        input.refNumber ?? null,
        input.action,
        String(input.actor || 'Owner').trim() || 'Owner',
        safeJson(input.before),
        safeJson(input.after)
      );
  } catch (err) {
    // Do not crash legacy DBs that haven't applied migration 033 yet
    console.warn('[AuditLog] Failed to append kb_audit_log entry:', (err as any)?.message || err);
  }
}

export function listRecentVoucherAudits(
  conn: SQLiteConnection,
  options?: { limit?: number; entityType?: VoucherAuditEntityType; entityId?: number }
): VoucherAuditRow[] {
  const limit = Math.max(1, Math.min(500, Math.floor(options?.limit ?? 100)));
  const clauses: string[] = [];
  const params: any[] = [];
  if (options?.entityType) {
    clauses.push('entity_type = ?');
    params.push(options.entityType);
  }
  if (options?.entityId && options.entityId > 0) {
    clauses.push('entity_id = ?');
    params.push(options.entityId);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(limit);
  try {
    return conn
      .prepare(
        `SELECT audit_id, entity_type, entity_id, ref_number, action, actor, before_json, after_json, created_at_utc
         FROM kb_audit_log ${where}
         ORDER BY audit_id DESC
         LIMIT ?`
      )
      .all(...params) as VoucherAuditRow[];
  } catch {
    return [];
  }
}
