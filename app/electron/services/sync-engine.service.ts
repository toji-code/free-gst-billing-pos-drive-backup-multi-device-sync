import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { EventEmitter } from 'events';
import { withMaintenanceLock } from './maintenance-lock';
import { closeActiveDatabaseAsync, getDatabaseConnection, hasActiveDatabaseConnection, openDatabase, SQLiteConnection } from '../db/connection';
import { MigrationRunner } from '../db/migrations/runner';
import { reconcileAllWarehouseStock } from '../db/repositories/stock-sync';
import { resolveUniqueVoucherNumber } from '../db/repositories/voucher-number';
import { SecureVaultService } from './secure-vault.service';
import { DeviceIdentityService } from '../main/device-identity';
import { SyncOutboxEvent, SyncPeerDevice } from '../../src/types/sync';

const DEVICE_ONLY_SETTING_KEYS = new Set<string>([
  'app_theme_mode',
  'app_accent_palette',
  'app_text_size',
  'app_font_scale_pct',
  'app_sidebar_font_px',
  'app_font_family',
  'app_table_density',
  'app_screen_scale',
  'app_sidebar_size',
  'app_keep_sidebar_expanded',
  'sidebarSubmenusExpandedByDefault',
  'settings_auto_collapse_sidebar',
  'sidebar_collapse_on_blank_click',
  'sidebar_long_menu_mode',
  'app_sidebar_menu_order',
  'google_oauth_client_id',
  'google_oauth_client_secret',
]);

export interface TableSyncDescriptor {
  table: string;
  pk: string;
  /** Natural columns used as conflict fallback if sync_uuid wasn't seeded identically */
  naturalKeys?: string[];
  /** Map local integer FK column -> referenced table name for UUID translation */
  fkMap?: Record<string, string>;
}

/**
 * Dependency-ordered list of all 20 synchronized business tables.
 * Parents appear before children so snapshots and outbox batches resolve FKs cleanly.
 */
export const SYNC_TABLE_DESCRIPTORS: TableSyncDescriptor[] = [
  { table: 'kb_firms', pk: 'firm_id', naturalKeys: ['firm_id'] },
  { table: 'company_security_policy', pk: 'firm_id', naturalKeys: ['firm_id'] },
  { table: 'urp_users', pk: 'user_id', naturalKeys: ['username'] },
  { table: 'stores', pk: 'store_id', naturalKeys: ['store_code'] },
  { table: 'kb_salesmen', pk: 'salesman_id' },
  { table: 'kb_names', pk: 'name_id' },
  { table: 'kb_items', pk: 'item_id' },
  { table: 'kb_bank_accounts', pk: 'account_id' },
  {
    table: 'chart_of_accounts',
    pk: 'account_id',
    naturalKeys: ['account_code'],
    fkMap: {
      parent_account_id: 'chart_of_accounts',
      bank_account_id: 'kb_bank_accounts',
    },
  },
  {
    table: 'kb_loans',
    pk: 'loan_id',
    fkMap: { bank_account_id: 'kb_bank_accounts' },
  },
  { table: 'kb_fixed_assets', pk: 'asset_id' },
  {
    table: 'store_stock',
    pk: 'id',
    naturalKeys: ['store_id', 'item_id'],
    fkMap: { store_id: 'stores', item_id: 'kb_items' },
  },
  {
    table: 'store_transfers',
    pk: 'transfer_id',
    naturalKeys: ['transfer_number'],
    fkMap: { from_store_id: 'stores', to_store_id: 'stores' },
  },
  {
    table: 'store_transfer_items',
    pk: 'id',
    fkMap: { transfer_id: 'store_transfers', item_id: 'kb_items' },
  },
  {
    table: 'kb_transactions',
    pk: 'txn_id',
    fkMap: {
      txn_name_id: 'kb_names',
      txn_firm_id: 'kb_firms',
      store_id: 'stores',
      salesman_id: 'kb_salesmen',
      converted_from_txn_id: 'kb_transactions',
      bank_account_id: 'kb_bank_accounts',
      from_bank_account_id: 'kb_bank_accounts',
    },
  },
  {
    table: 'kb_lineitems',
    pk: 'lineitem_id',
    fkMap: {
      lineitem_txn_id: 'kb_transactions',
      item_id: 'kb_items',
      lineitem_store_id: 'stores',
    },
  },
  {
    table: 'kb_stock_movements',
    pk: 'movement_id',
    fkMap: {
      item_id: 'kb_items',
      store_id: 'stores',
      reference_txn_id: 'kb_transactions',
      reference_transfer_id: 'store_transfers',
    },
  },
  {
    table: 'kb_cheque_register',
    pk: 'cheque_id',
    fkMap: {
      txn_id: 'kb_transactions',
      party_id: 'kb_names',
      target_bank_id: 'kb_bank_accounts',
    },
  },
  {
    table: 'kb_loan_transactions',
    pk: 'txn_id',
    fkMap: {
      loan_id: 'kb_loans',
      bank_account_id: 'kb_bank_accounts',
    },
  },
  {
    table: 'journal_entries',
    pk: 'entry_id',
    naturalKeys: ['entry_number'],
    fkMap: {
      txn_id: 'kb_transactions',
      party_id: 'kb_names',
    },
  },
  {
    table: 'journal_entry_lines',
    pk: 'line_id',
    fkMap: {
      entry_id: 'journal_entries',
      account_id: 'chart_of_accounts',
    },
  },
];

const DESCRIPTOR_MAP = new Map<string, TableSyncDescriptor>(
  SYNC_TABLE_DESCRIPTORS.map((d) => [d.table, d])
);

const MANDATORY_FK_MAP: Record<string, Set<string>> = {
  store_stock: new Set(['store_id', 'item_id']),
  store_transfers: new Set(['from_store_id', 'to_store_id']),
  store_transfer_items: new Set(['transfer_id', 'item_id']),
  kb_lineitems: new Set(['lineitem_txn_id']),
  kb_loan_transactions: new Set(['loan_id']),
  journal_entry_lines: new Set(['entry_id', 'account_id']),
};

const STATIC_FK_VALIDATION: Record<string, Array<{ col: string; refTable: string; refPk: string }>> = {
  kb_items: [
    { col: 'base_unit_id', refTable: 'kb_item_units', refPk: 'unit_id' },
    { col: 'item_tax_id', refTable: 'kb_tax_code', refPk: 'tax_code_id' },
  ],
  kb_lineitems: [{ col: 'lineitem_tax_id', refTable: 'kb_tax_code', refPk: 'tax_code_id' }],
};

export type FullCompanySyncStageId =
  | 'connecting'
  | 'downloading'
  | 'validating'
  | 'swapping'
  | 'optimizing'
  | 'completed'
  | 'error';

export interface FullCompanySyncProgressPayload {
  percent: number;
  stageId: FullCompanySyncStageId;
  stageLabel: string;
  detail: string;
  hostName?: string;
  companyName?: string;
  companyUuid?: string;
  bytesReceived?: number;
  totalBytes?: number;
  mode?: 'created' | 'updated';
  syncEpoch?: number;
  error?: string;
}

export function emitFullCompanySyncProgress(payload: FullCompanySyncProgressPayload): void {
  syncEventBus.emit('full-company-progress', {
    ...payload,
    percent: Math.min(100, Math.max(0, Math.round(Number(payload.percent) || 0))),
  });
}

export const syncEventBus = new EventEmitter();

// Shared in-process mutex preventing LAN Sync and Drive Delta Sync from racing on applyRemoteSyncBatch
let syncBatchChain: Promise<unknown> = Promise.resolve();
export function withSyncBatchLock<T>(fn: () => Promise<T> | T): Promise<T> {
  const run = syncBatchChain.then(() => fn());
  syncBatchChain = run.catch(() => undefined);
  return run;
}

function recordSyncConflict(
  db: SQLiteConnection,
  entry: {
    tableName: string;
    recordUuid: string;
    localPayload: unknown;
    remotePayload: unknown;
    winningSide: 'LOCAL' | 'REMOTE';
    reason: string;
  }
): void {
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS sync_conflicts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      table_name TEXT,
      record_uuid TEXT,
      local_payload TEXT,
      remote_payload TEXT,
      winning_side TEXT,
      reason TEXT,
      resolved_at TEXT
    )`);
    db.prepare(
      `INSERT INTO sync_conflicts (table_name, record_uuid, local_payload, remote_payload, winning_side, reason, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      entry.tableName,
      entry.recordUuid,
      JSON.stringify(entry.localPayload ?? null).slice(0, 4000),
      JSON.stringify(entry.remotePayload ?? null).slice(0, 4000),
      entry.winningSide,
      entry.reason,
      new Date().toISOString()
    );
  } catch {
    // Audit logging must never abort sync processing
  }
}

export interface FullCompanySnapshot {
  schemaVersion: number;
  generatedAtUtc: string;
  hostDeviceId: string;
  hostDeviceName: string;
  companyName: string;
  companyUuid?: string;
  companyState?: string;
  companyGstin?: string;
  companyPhone?: string;
  latestOutboxSeq?: number;
  companySettings?: Array<{ setting_key: string; setting_value: string }>;
  tables: Record<string, Array<Record<string, any>>>;
}

export interface RemoteSyncSourceMeta {
  deviceId: string;
  deviceName?: string;
  ipAddress?: string;
  transport: 'LAN' | 'DRIVE';
}

export class SyncEngineService {
  private static applyingRemoteCount = 0;
  private static recentAppliedLog: Array<{
    event_uuid: string;
    table_name: string;
    operation: string;
    device_name: string;
    created_at_utc: string;
    direction: 'OUT' | 'IN';
  }> = [];

  public static get isApplyingRemote(): boolean {
    return this.applyingRemoteCount > 0;
  }

  private static getReadyDb(conn?: SQLiteConnection): SQLiteConnection {
    if (conn) {
      if (!conn.isOpen()) {
        throw new Error('Database not initialized yet — skipping sync tick');
      }
      return conn;
    }
    if (!hasActiveDatabaseConnection()) {
      throw new Error('Database not initialized yet — skipping sync tick');
    }
    return getDatabaseConnection();
  }

  private static hasOutboxSchema(db: SQLiteConnection): boolean {
    try {
      const row = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sync_outbox'")
        .get() as any;
      return Boolean(row?.name);
    } catch {
      return false;
    }
  }

  private static getTableColumns(db: SQLiteConnection, table: string): Set<string> {
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return new Set(rows.map((r) => r.name));
  }

  public static getTerminalVoucherPrefix(): string {
    try {
      const cfg = SecureVaultService.getSyncConfig();
      if (cfg.syncMode === 'OFFLINE') return '';
      const raw = (cfg.terminalPrefix || '').trim();
      if (!raw) return '';
      return raw.endsWith('-') ? raw : `${raw}-`;
    } catch {
      return '';
    }
  }

  /**
   * Captures a local create/update/delete mutation into sync_outbox with a global UUID and FK UUIDs.
   * No-ops cleanly if called while applying an incoming remote sync batch.
   */
  public static recordSyncMutation(
    params: {
      tableName: string;
      pkValue?: number | string | null;
      recordUuid?: string | null;
      operation: 'UPSERT' | 'DELETE';
      payload?: Record<string, any> | null;
    },
    conn?: SQLiteConnection
  ): SyncOutboxEvent | null {
    if (this.applyingRemoteCount > 0) return null;

    const desc = DESCRIPTOR_MAP.get(params.tableName);
    if (!desc) return null;

    try {
      const db = this.getReadyDb(conn);
      if (!this.hasOutboxSchema(db)) return null;

      const cfg = SecureVaultService.getSyncConfig();
      const nowUtc = new Date().toISOString();

      let row: Record<string, any> | null = params.payload ? { ...params.payload } : null;
      if (!row && params.pkValue !== undefined && params.pkValue !== null) {
        row =
          (db
            .prepare(`SELECT * FROM ${desc.table} WHERE ${desc.pk} = ?`)
            .get(params.pkValue) as Record<string, any> | undefined) || null;
      }
      if (!row && params.recordUuid) {
        row =
          (db
            .prepare(`SELECT * FROM ${desc.table} WHERE sync_uuid = ?`)
            .get(params.recordUuid) as Record<string, any> | undefined) || null;
      }

      if (!row && params.operation === 'UPSERT') return null;

      let recordUuid =
        params.recordUuid || (row?.sync_uuid ? String(row.sync_uuid) : '') || crypto.randomUUID();
      const currentVersion = Number(row?.sync_version || 0) + 1;

      if (row) {
        row.sync_uuid = recordUuid;
        row.origin_device_id = row.origin_device_id || cfg.deviceId;
        row.updated_at_utc = nowUtc;
        row.sync_version = currentVersion;
        if (params.operation === 'DELETE') {
          row.is_deleted = 1;
        } else {
          row.is_deleted = Number(row.is_deleted || 0);
        }

        // Persist stamped sync metadata back onto local row so future diffs compare cleanly
        if (row[desc.pk] !== undefined && row[desc.pk] !== null) {
          db.prepare(
            `UPDATE ${desc.table}
             SET sync_uuid = ?, origin_device_id = COALESCE(NULLIF(origin_device_id, ''), ?),
                 updated_at_utc = ?, sync_version = ?, is_deleted = ?
             WHERE ${desc.pk} = ?`
          ).run(
            recordUuid,
            cfg.deviceId,
            nowUtc,
            currentVersion,
            row.is_deleted,
            row[desc.pk]
          );
        }
      } else {
        row = {
          sync_uuid: recordUuid,
          origin_device_id: cfg.deviceId,
          updated_at_utc: nowUtc,
          sync_version: 1,
          is_deleted: 1,
        };
      }

      const fkUuids = this.extractFkUuids(db, desc, row);
      const serialized = JSON.stringify({
        ...row,
        __fk_uuids: fkUuids,
      });

      const eventUuid = crypto.randomUUID();
      db.prepare(
        `INSERT INTO sync_outbox
         (event_uuid, device_id, device_name, table_name, record_uuid, operation, payload_json, created_at_utc, lan_synced, drive_synced)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`
      ).run(
        eventUuid,
        cfg.deviceId,
        cfg.deviceName,
        desc.table,
        recordUuid,
        params.operation,
        serialized,
        nowUtc
      );

      const eventObj: SyncOutboxEvent = {
        event_uuid: eventUuid,
        device_id: cfg.deviceId,
        device_name: cfg.deviceName,
        table_name: desc.table,
        record_uuid: recordUuid,
        operation: params.operation,
        payload_json: serialized,
        created_at_utc: nowUtc,
        lan_synced: 0,
        drive_synced: 0,
      };

      this.pushRecentLog({
        event_uuid: eventUuid,
        table_name: desc.table,
        operation: params.operation,
        device_name: cfg.deviceName,
        created_at_utc: nowUtc,
        direction: 'OUT',
      });

      syncEventBus.emit('outbox-queued', eventObj);
      return eventObj;
    } catch {
      return null;
    }
  }

  private static extractFkUuids(
    db: SQLiteConnection,
    desc: TableSyncDescriptor,
    row: Record<string, any>
  ): Record<string, string> {
    const out: Record<string, string> = {};
    if (!desc.fkMap) return out;
    for (const [fkCol, refTable] of Object.entries(desc.fkMap)) {
      const val = row[fkCol];
      if (val === undefined || val === null || val === '') continue;
      const refDesc = DESCRIPTOR_MAP.get(refTable);
      if (!refDesc) continue;
      try {
        const refRow = db
          .prepare(`SELECT sync_uuid FROM ${refDesc.table} WHERE ${refDesc.pk} = ?`)
          .get(val) as { sync_uuid?: string } | undefined;
        if (refRow?.sync_uuid) {
          out[fkCol] = refRow.sync_uuid;
        }
      } catch {
        // Ignore FK resolution error
      }
    }
    return out;
  }

  private static getFallbackFirmId(db: SQLiteConnection): number {
    try {
      const firm = db.prepare('SELECT firm_id FROM kb_firms ORDER BY firm_id ASC LIMIT 1').get() as
        | { firm_id?: number }
        | undefined;
      return Number(firm?.firm_id || 1);
    } catch {
      return 1;
    }
  }

  private static resolveFkColumnsFromUuids(
    db: SQLiteConnection,
    desc: TableSyncDescriptor,
    row: Record<string, any>
  ): { resolvedRow: Record<string, any>; missingParent: boolean } {
    const resolved = { ...row };
    const fkUuids = (resolved.__fk_uuids || {}) as Record<string, string>;
    delete resolved.__fk_uuids;

    const mandatoryCols = MANDATORY_FK_MAP[desc.table];
    let missingParent = false;

    if (desc.fkMap) {
      for (const [fkCol, refTable] of Object.entries(desc.fkMap)) {
        const refDesc = DESCRIPTOR_MAP.get(refTable);
        if (!refDesc) continue;

        const targetUuid = fkUuids[fkCol];
        const rawVal = resolved[fkCol];

        if (targetUuid) {
          const targetRow = db
            .prepare(`SELECT ${refDesc.pk} AS pk FROM ${refDesc.table} WHERE sync_uuid = ? LIMIT 1`)
            .get(targetUuid) as { pk?: number } | undefined;
          if (targetRow?.pk !== undefined && targetRow?.pk !== null) {
            resolved[fkCol] = targetRow.pk;
            continue;
          }
          if (mandatoryCols?.has(fkCol)) {
            missingParent = true;
          } else if (fkCol === 'txn_firm_id') {
            resolved[fkCol] = this.getFallbackFirmId(db);
          } else {
            resolved[fkCol] = null;
          }
          continue;
        }

        if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
          const localExists = db
            .prepare(`SELECT ${refDesc.pk} AS pk FROM ${refDesc.table} WHERE ${refDesc.pk} = ? LIMIT 1`)
            .get(rawVal) as { pk?: number } | undefined;
          if (!localExists) {
            if (mandatoryCols?.has(fkCol)) {
              missingParent = true;
            } else if (fkCol === 'txn_firm_id') {
              resolved[fkCol] = this.getFallbackFirmId(db);
            } else {
              resolved[fkCol] = null;
            }
          }
        }
      }
    }

    const staticFks = STATIC_FK_VALIDATION[desc.table];
    if (staticFks) {
      for (const fk of staticFks) {
        const val = resolved[fk.col];
        if (val === undefined || val === null || val === '') continue;
        try {
          const exists = db
            .prepare(`SELECT ${fk.refPk} AS pk FROM ${fk.refTable} WHERE ${fk.refPk} = ? LIMIT 1`)
            .get(val);
          if (!exists) {
            resolved[fk.col] = null;
          }
        } catch {
          resolved[fk.col] = null;
        }
      }
    }

    return { resolvedRow: resolved, missingParent };
  }

  private static nullifyOptionalFks(
    db: SQLiteConnection,
    desc: TableSyncDescriptor,
    row: Record<string, any>
  ): Record<string, any> {
    const out = { ...row };
    const mandatoryCols = MANDATORY_FK_MAP[desc.table];
    if (desc.fkMap) {
      for (const fkCol of Object.keys(desc.fkMap)) {
        if (mandatoryCols?.has(fkCol)) continue;
        if (fkCol === 'txn_firm_id') {
          out[fkCol] = this.getFallbackFirmId(db);
        } else if (fkCol in out) {
          out[fkCol] = null;
        }
      }
    }
    const staticFks = STATIC_FK_VALIDATION[desc.table];
    if (staticFks) {
      for (const fk of staticFks) {
        if (fk.col in out) out[fk.col] = null;
      }
    }
    return out;
  }

  private static writeRemoteRowOperation(
    db: SQLiteConnection,
    desc: TableSyncDescriptor,
    operation: SyncOutboxEvent['operation'],
    resolvedRow: Record<string, any>,
    existingRow: Record<string, any> | undefined,
    tableCols: Set<string>,
    incomingUpdated: string
  ): void {
    if (operation === 'DELETE') {
      if (existingRow) {
        if (desc.table === 'kb_lineitems' || desc.table === 'journal_entry_lines' || desc.table === 'store_transfer_items') {
          db.prepare(`DELETE FROM ${desc.table} WHERE ${desc.pk} = ?`).run(existingRow[desc.pk]);
        } else {
          db.prepare(
            `UPDATE ${desc.table} SET is_deleted = 1, updated_at_utc = ? WHERE ${desc.pk} = ?`
          ).run(incomingUpdated, existingRow[desc.pk]);
        }
      }
      return;
    }

    if (desc.table === 'kb_transactions' && !existingRow && resolvedRow.txn_ref_number_char) {
      const uniqueTxn = resolveUniqueVoucherNumber(db, {
        firmId: Number(resolvedRow.txn_firm_id || 1),
        txnType: Number(resolvedRow.txn_type || 1),
        candidateRef: String(resolvedRow.txn_ref_number_char),
        padLength: 5,
      });
      if (uniqueTxn.collided) {
        resolvedRow = { ...resolvedRow, txn_ref_number_char: uniqueTxn.refNumber };
      }
    }

    const validCols = Array.from(tableCols).filter(
      (c) => c !== desc.pk && c in resolvedRow
    );
    if (validCols.length === 0) return;

    if (existingRow) {
      const assignments = validCols.map((c) => `${c} = ?`).join(', ');
      const vals = validCols.map((c) => resolvedRow[c]);
      db.prepare(`UPDATE ${desc.table} SET ${assignments} WHERE ${desc.pk} = ?`).run(
        ...vals,
        existingRow[desc.pk]
      );
    } else {
      const colList = validCols.join(', ');
      const placeholders = validCols.map(() => '?').join(', ');
      const vals = validCols.map((c) => resolvedRow[c]);
      db.prepare(`INSERT INTO ${desc.table} (${colList}) VALUES (${placeholders})`).run(...vals);
    }
  }

  public static applyRemoteSyncBatch(
    events: SyncOutboxEvent[],
    source: RemoteSyncSourceMeta,
    conn?: SQLiteConnection
  ): { applied: number; skipped: number; deferred: number; deferredEventUuids: string[] } {
    if (!Array.isArray(events) || events.length === 0) {
      return { applied: 0, skipped: 0, deferred: 0, deferredEventUuids: [] };
    }

    const db = this.getReadyDb(conn);
    if (!this.hasOutboxSchema(db)) {
      return { applied: 0, skipped: events.length, deferred: 0, deferredEventUuids: [] };
    }

    const cfg = SecureVaultService.getSyncConfig();
    const nowUtc = new Date().toISOString();
    let applied = 0;
    let skipped = 0;
    let deferred = 0;
    const deferredEventUuids: string[] = [];
    let touchedStockOrTxn = false;
    let touchedSecurityPolicy = false;
    let touchedUsers = false;
    const affectedPartyIds = new Set<number>();
    const affectedItemIds = new Set<number>();
    const affectedPeriods = new Set<string>();

    // Sort incoming events by topological descriptor order so parents apply before children
    const orderIndex = new Map<string, number>(
      SYNC_TABLE_DESCRIPTORS.map((d, idx) => [d.table, idx])
    );
    const orderedEvents = [...events].sort((a, b) => {
      const ia = orderIndex.get(a.table_name) ?? 99;
      const ib = orderIndex.get(b.table_name) ?? 99;
      if (ia !== ib) return ia - ib;
      return String(a.created_at_utc || '').localeCompare(String(b.created_at_utc || ''));
    });

    this.applyingRemoteCount++;
    try {
      db.transaction(() => {
        for (const ev of orderedEvents) {
          if (!ev || !ev.event_uuid || ev.device_id === cfg.deviceId) {
            skipped++;
            continue;
          }

          const alreadyApplied = db
            .prepare('SELECT event_uuid FROM sync_applied_events WHERE event_uuid = ?')
            .get(ev.event_uuid);
          if (alreadyApplied) {
            skipped++;
            continue;
          }

          const desc = DESCRIPTOR_MAP.get(ev.table_name);
          if (!desc) {
            skipped++;
            continue;
          }

          let rawPayload: Record<string, any>;
          try {
            rawPayload = JSON.parse(ev.payload_json);
          } catch {
            skipped++;
            continue;
          }

          const { resolvedRow: fkResolved, missingParent } = this.resolveFkColumnsFromUuids(db, desc, rawPayload);
          if (missingParent) {
            deferred++;
            deferredEventUuids.push(ev.event_uuid);
            continue;
          }
          // Never overwrite local machine-bound DPAPI secrets with foreign ciphertext from another PC
          const resolvedRow = { ...fkResolved };
          if (desc.table === 'urp_users') {
            if (typeof resolvedRow.totp_secret_enc === 'string' && resolvedRow.totp_secret_enc.startsWith('DPAPI:')) {
              delete resolvedRow.totp_secret_enc;
            }
            if (typeof resolvedRow.credential_plain_enc === 'string' && resolvedRow.credential_plain_enc.startsWith('DPAPI:')) {
              delete resolvedRow.credential_plain_enc;
            }
          }

          const tableCols = this.getTableColumns(db, desc.table);
          const incomingUuid = String(resolvedRow.sync_uuid || ev.record_uuid);
          const incomingUpdated = String(resolvedRow.updated_at_utc || ev.created_at_utc || nowUtc);

          // Look up existing row by sync_uuid first, then natural key fallback
          let existingRow = db
            .prepare(`SELECT * FROM ${desc.table} WHERE sync_uuid = ? LIMIT 1`)
            .get(incomingUuid) as Record<string, any> | undefined;

          if (!existingRow && desc.naturalKeys && desc.naturalKeys.length > 0) {
            const canCheckNatural = desc.naturalKeys.every(
              (k) => resolvedRow[k] !== undefined && resolvedRow[k] !== null && resolvedRow[k] !== ''
            );
            if (canCheckNatural) {
              const cond = desc.naturalKeys.map((k) => `${k} = ?`).join(' AND ');
              const vals = desc.naturalKeys.map((k) => resolvedRow[k]);
              existingRow = db
                .prepare(`SELECT * FROM ${desc.table} WHERE ${cond} LIMIT 1`)
                .get(...vals) as Record<string, any> | undefined;
            }
          }

          // Strict monotonic policy_version + Primary Host authority check for company_security_policy
          let bypassTimestampLww = false;
          if (desc.table === 'company_security_policy' && existingRow) {
            const incomingVer = Number(resolvedRow.policy_version || 0);
            const localVer = Number(existingRow.policy_version || 0);
            const localHostId = String(existingRow.primary_host_device_id || '').trim();
            const senderId = String(ev.device_id || resolvedRow.locked_by_device_id || '').trim();
            const localPinHash = String(existingRow.pin_hash || '');
            const incomingSig = String(resolvedRow.owner_auth_sig || '').trim();
            const expectedSig = localPinHash
              ? crypto
                  .createHash('sha256')
                  .update(
                    `${localPinHash}:${Number(resolvedRow.firm_id || 1)}:${String(resolvedRow.lock_mode || 'NONE').toUpperCase()}:${incomingVer}:${String(resolvedRow.locked_by_device_id || '')}`
                  )
                  .digest('hex')
              : '';
            const hasValidAuthority =
              !localHostId ||
              senderId === localHostId ||
              String(resolvedRow.locked_by_device_id || '').trim() === localHostId ||
              (Boolean(expectedSig) && incomingSig === expectedSig);

            if (incomingVer <= localVer || !hasValidAuthority) {
              db.prepare(
                `INSERT OR IGNORE INTO sync_applied_events (event_uuid, source_device_id, table_name, record_uuid, applied_at_utc)
                 VALUES (?, ?, ?, ?, ?)`
              ).run(ev.event_uuid, ev.device_id, desc.table, incomingUuid, nowUtc);
              skipped++;
              continue;
            }
            bypassTimestampLww = true;
          }

          // Last-Write-Wins comparison: prefer monotonic logical sequence (sync_seq / sync_version)
          // when present on both sides to avoid clock-skew bugs; fall back to updated_at_utc.
          const incomingSeq = Number((resolvedRow as any).sync_seq ?? (resolvedRow as any).sync_version ?? 0);
          const localSeq = Number((existingRow as any)?.sync_seq ?? (existingRow as any)?.sync_version ?? 0);
          const hasMonotonicSeq = incomingSeq > 0 && localSeq > 0;
          if (!bypassTimestampLww && !hasMonotonicSeq && existingRow?.updated_at_utc) {
            console.warn('[sync:lww-fallback]', {
              entity: desc.table,
              id: incomingUuid,
              localTs: String(existingRow.updated_at_utc),
              incomingTs: incomingUpdated,
            });
          }
          const isStaleByClock = hasMonotonicSeq
            ? incomingSeq < localSeq
            : Boolean(existingRow?.updated_at_utc && incomingUpdated < String(existingRow.updated_at_utc));
          if (!bypassTimestampLww && isStaleByClock) {
            recordSyncConflict(db, {
              tableName: desc.table,
              recordUuid: incomingUuid,
              localPayload: existingRow,
              remotePayload: resolvedRow,
              winningSide: 'LOCAL',
              reason: hasMonotonicSeq
                ? `seq ${localSeq} > ${incomingSeq}`
                : `updated_at_utc ${existingRow?.updated_at_utc} > ${incomingUpdated}`,
            });
            db.prepare(
              `INSERT OR IGNORE INTO sync_applied_events (event_uuid, source_device_id, table_name, record_uuid, applied_at_utc)
               VALUES (?, ?, ?, ?, ?)`
            ).run(ev.event_uuid, ev.device_id, desc.table, incomingUuid, nowUtc);
            skipped++;
            continue;
          }

          let eventSucceeded = false;
          try {
            db.transaction(() => {
              this.writeRemoteRowOperation(
                db,
                desc,
                ev.operation,
                resolvedRow,
                existingRow,
                tableCols,
                incomingUpdated
              );
            });
            eventSucceeded = true;
          } catch (firstErr: any) {
            const errMsg = String(firstErr?.message || '');
            if (errMsg.toUpperCase().includes('FOREIGN KEY')) {
              try {
                const sanitizedRow = this.nullifyOptionalFks(db, desc, resolvedRow);
                db.transaction(() => {
                  this.writeRemoteRowOperation(
                    db,
                    desc,
                    ev.operation,
                    sanitizedRow,
                    existingRow,
                    tableCols,
                    incomingUpdated
                  );
                });
                eventSucceeded = true;
              } catch (retryErr: any) {
                console.warn(
                  `[SyncEngine] Deferred event ${ev.event_uuid} (${desc.table}) due to FK retry failure:`,
                  retryErr?.message
                );
              }
            } else {
              console.warn(
                `[SyncEngine] Deferred event ${ev.event_uuid} (${desc.table}):`,
                errMsg
              );
            }
          }

          if (!eventSucceeded) {
            deferred++;
            deferredEventUuids.push(ev.event_uuid);
            continue;
          }

          db.prepare(
            `INSERT OR IGNORE INTO sync_applied_events (event_uuid, source_device_id, table_name, record_uuid, applied_at_utc)
             VALUES (?, ?, ?, ?, ?)`
          ).run(ev.event_uuid, ev.device_id, desc.table, incomingUuid, nowUtc);

          if (
            desc.table === 'store_stock' ||
            desc.table === 'kb_items' ||
            desc.table === 'kb_transactions' ||
            desc.table === 'kb_lineitems'
          ) {
            touchedStockOrTxn = true;
          }
          if (desc.table === 'company_security_policy') {
            touchedSecurityPolicy = true;
          }
          if (desc.table === 'urp_users') {
            touchedSecurityPolicy = true;
            touchedUsers = true;
          }

          this.pushRecentLog({
            event_uuid: ev.event_uuid,
            table_name: desc.table,
            operation: ev.operation,
            device_name: ev.device_name || source.deviceName || source.deviceId,
            created_at_utc: incomingUpdated,
            direction: 'IN',
          });

          if (desc.table === 'kb_names' && Number(resolvedRow.name_id || existingRow?.name_id || 0) > 0) {
            affectedPartyIds.add(Number(resolvedRow.name_id || existingRow?.name_id));
          } else if (Number(resolvedRow.txn_name_id || existingRow?.txn_name_id || 0) > 0) {
            affectedPartyIds.add(Number(resolvedRow.txn_name_id || existingRow?.txn_name_id));
          }
          if (desc.table === 'kb_items' && Number(resolvedRow.item_id || existingRow?.item_id || 0) > 0) {
            affectedItemIds.add(Number(resolvedRow.item_id || existingRow?.item_id));
          } else if (Number(resolvedRow.item_id || existingRow?.item_id || 0) > 0) {
            affectedItemIds.add(Number(resolvedRow.item_id || existingRow?.item_id));
          }
          const rawDate = String(resolvedRow.txn_date || existingRow?.txn_date || '');
          if (/^\d{4}-\d{2}/.test(rawDate)) {
            affectedPeriods.add(rawDate.slice(0, 7));
          }

          applied++;
        }

        if (touchedStockOrTxn) {
          reconcileAllWarehouseStock(db);
        }

        // Update peer telemetry (never record local deviceId as a remote peer)
        if (source.deviceId && source.deviceId !== cfg.deviceId) {
          const existingPeer = db
            .prepare('SELECT device_id, events_received FROM sync_peer_devices WHERE device_id = ?')
            .get(source.deviceId) as { device_id: string; events_received: number } | undefined;

          if (existingPeer) {
            db.prepare(
              `UPDATE sync_peer_devices
               SET device_name = COALESCE(NULLIF(?, ''), device_name),
                   ip_address = COALESCE(NULLIF(?, ''), ip_address),
                   transport = ?,
                   last_seen_utc = ?,
                   events_received = events_received + ?,
                   status = 'ONLINE'
               WHERE device_id = ?`
            ).run(
              source.deviceName || '',
              source.ipAddress || '',
              source.transport,
              nowUtc,
              applied,
              source.deviceId
            );
          } else {
            db.prepare(
              `INSERT INTO sync_peer_devices
               (device_id, device_name, role_label, ip_address, transport, last_seen_utc, events_received, events_sent, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'ONLINE')`
            ).run(
              source.deviceId,
              source.deviceName || source.deviceId.slice(0, 8),
              source.transport === 'LAN' ? 'LAN Peer' : 'Drive Peer',
              source.ipAddress || '',
              source.transport,
              nowUtc,
              applied
            );
          }
          if (source.deviceName) {
            try {
              db.prepare(
                `DELETE FROM sync_peer_devices
                 WHERE device_id != ?
                   AND LOWER(TRIM(device_name)) = LOWER(TRIM(?))
                   AND (COALESCE(ip_address, '') = '' OR COALESCE(ip_address, '') = COALESCE(?, ''))`
              ).run(source.deviceId, source.deviceName, source.ipAddress || '');
            } catch {}
          }
        }
      });
    } finally {
      this.applyingRemoteCount--;
    }

    if (applied > 0) {
      SecureVaultService.updateSyncConfig({ lastSuccessfulSyncUtc: nowUtc });
      syncEventBus.emit('remote-applied', { applied, source });
      // Coalesced single batch completion event for renderer invalidation
      syncEventBus.emit('sync:completed', {
        applied,
        skipped,
        deferred,
        source,
        affectedPartyIds: Array.from(affectedPartyIds),
        affectedItemIds: Array.from(affectedItemIds),
        affectedPeriods: Array.from(affectedPeriods),
      });
    }
    if (touchedSecurityPolicy || applied > 0) {
      this.evaluateSecurityPolicyAfterSync(db, touchedSecurityPolicy);
    }
    if (touchedUsers) {
      syncEventBus.emit('users-synced', { source });
    }

    return { applied, skipped, deferred, deferredEventUuids };
  }

  public static applyIncomingSecurityPolicyRow(
    rawPolicy: Record<string, any> | null | undefined,
    conn?: SQLiteConnection
  ): boolean {
    if (!rawPolicy || typeof rawPolicy !== 'object') return false;
    const firmId = Number(rawPolicy.firm_id || 1);
    const incomingVer = Number(rawPolicy.policy_version || 0);
    if (!firmId || incomingVer < 1) return false;

    const db = this.getReadyDb(conn);
    const hasTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'company_security_policy'")
      .get() as { name?: string } | undefined;
    if (!hasTable?.name) return false;

    const existing = db
      .prepare('SELECT * FROM company_security_policy WHERE firm_id = ? LIMIT 1')
      .get(firmId) as Record<string, any> | undefined;

    const localVer = Number(existing?.policy_version || 0);
    const incomingMode = String(rawPolicy.lock_mode || 'NONE').toUpperCase();
    const localMode = String(existing?.lock_mode || 'NONE').toUpperCase();
    const localHostId = String(existing?.primary_host_device_id || '').trim();
    const lockedById = String(rawPolicy.locked_by_device_id || '').trim();
    const localPinHash = String(existing?.pin_hash || '');
    const incomingSig = String(rawPolicy.owner_auth_sig || '').trim();
    const expectedSig = localPinHash
      ? crypto
          .createHash('sha256')
          .update(`${localPinHash}:${firmId}:${incomingMode}:${incomingVer}:${lockedById}`)
          .digest('hex')
      : '';
    const hasAuthority =
      !existing ||
      !localHostId ||
      lockedById === localHostId ||
      (Boolean(expectedSig) && incomingSig === expectedSig);

    const shouldApply =
      hasAuthority &&
      (!existing ||
        incomingVer > localVer ||
        (incomingMode === 'GLOBAL_FREEZE' && localMode !== 'GLOBAL_FREEZE' && incomingVer >= localVer));
    if (!shouldApply) {
      return false;
    }

    this.applyingRemoteCount++;
    try {
      const nowUtc = new Date().toISOString();
      db.prepare(
        `INSERT INTO company_security_policy (
           firm_id, lock_mode, pin_hash, pin_salt, policy_version,
           locked_by_device_id, primary_host_device_id, owner_auth_sig, owner_google_email, offline_lease_hours,
           revoked_device_ids_json, updated_at_utc, sync_uuid, origin_device_id, sync_version, is_deleted
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(firm_id) DO UPDATE SET
           lock_mode = excluded.lock_mode,
           pin_hash = excluded.pin_hash,
           pin_salt = excluded.pin_salt,
           policy_version = excluded.policy_version,
           locked_by_device_id = excluded.locked_by_device_id,
           primary_host_device_id = COALESCE(NULLIF(company_security_policy.primary_host_device_id, ''), excluded.primary_host_device_id),
           owner_auth_sig = excluded.owner_auth_sig,
           owner_google_email = excluded.owner_google_email,
           offline_lease_hours = excluded.offline_lease_hours,
           revoked_device_ids_json = excluded.revoked_device_ids_json,
           updated_at_utc = excluded.updated_at_utc,
           sync_uuid = excluded.sync_uuid,
           origin_device_id = excluded.origin_device_id,
           sync_version = excluded.sync_version,
           is_deleted = excluded.is_deleted`
      ).run(
        firmId,
        incomingMode,
        String(rawPolicy.pin_hash || ''),
        String(rawPolicy.pin_salt || ''),
        incomingVer,
        lockedById,
        String(rawPolicy.primary_host_device_id || localHostId || ''),
        incomingSig,
        String(rawPolicy.owner_google_email || ''),
        Math.max(1, Number(rawPolicy.offline_lease_hours || 72)),
        String(rawPolicy.revoked_device_ids_json || '[]'),
        String(rawPolicy.updated_at_utc || nowUtc),
        String(rawPolicy.sync_uuid || `policy-firm-${firmId}`),
        String(rawPolicy.origin_device_id || ''),
        Number(rawPolicy.sync_version || incomingVer),
        Number(rawPolicy.is_deleted || 0)
      );
    } finally {
      this.applyingRemoteCount--;
    }

    this.evaluateSecurityPolicyAfterSync(db, true);
    return true;
  }

  public static evaluateSecurityPolicyAfterSync(db: SQLiteConnection, emitChanged = false): void {
    try {
      const cfg = SecureVaultService.getSyncConfig();
      const identity = DeviceIdentityService.getOrCreateIdentity();
      let companyUuid = String(cfg.pairedCompanyUuid || '').trim();
      try {
        const uuidRow = db
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
          .get() as { setting_value?: string } | undefined;
        if (uuidRow?.setting_value) companyUuid = String(uuidRow.setting_value).trim();
      } catch {
        // ignore
      }

      const policy = db
        .prepare('SELECT * FROM company_security_policy WHERE is_deleted = 0 ORDER BY firm_id ASC LIMIT 1')
        .get() as Record<string, any> | undefined;

      if (policy) {
        let revokedIds: string[] = [];
        try {
          const parsed = JSON.parse(String(policy.revoked_device_ids_json || '[]'));
          if (Array.isArray(parsed)) revokedIds = parsed.map((v) => String(v || '').trim()).filter(Boolean);
        } catch {
          revokedIds = [];
        }

        const isSelfRevoked =
          revokedIds.includes(identity.deviceUuid) || (cfg.deviceId ? revokedIds.includes(cfg.deviceId) : false);
        if (isSelfRevoked && companyUuid) {
          syncEventBus.emit('device-revoked', {
            companyUuid,
            deviceId: identity.deviceUuid,
            source: 'POLICY_TABLE',
          });
          return;
        }

        // Renew signed offline lease when syncing successfully with valid non-revoked policy
        if (companyUuid) {
          SecureVaultService.issueOfflineLease({
            companyId: companyUuid,
            policyVersion: Number(policy.policy_version || 1),
            leaseHours: Number(policy.offline_lease_hours || 72),
          });
        }

        // Keep legacy kb_settings flags in sync with company_security_policy for backward compatibility
        const lockMode = String(policy.lock_mode || 'NONE').toUpperCase();
        if (lockMode === 'NONE') {
          db.prepare("INSERT INTO kb_settings (setting_key, setting_value) VALUES ('multi_user_pin_enabled', '0') ON CONFLICT(setting_key) DO UPDATE SET setting_value = '0'").run();
          db.prepare("INSERT INTO kb_settings (setting_key, setting_value) VALUES ('security_mode', 'NONE') ON CONFLICT(setting_key) DO UPDATE SET setting_value = 'NONE'").run();
        } else if (lockMode === 'MULTI_USER_PIN') {
          db.prepare("INSERT INTO kb_settings (setting_key, setting_value) VALUES ('multi_user_pin_enabled', '1') ON CONFLICT(setting_key) DO UPDATE SET setting_value = '1'").run();
          db.prepare("INSERT INTO kb_settings (setting_key, setting_value) VALUES ('security_mode', 'MULTI_USER') ON CONFLICT(setting_key) DO UPDATE SET setting_value = 'MULTI_USER'").run();
        }

        if (emitChanged) {
          syncEventBus.emit('security-policy-changed', {
            firmId: Number(policy.firm_id || 1),
            lockMode,
            policyVersion: Number(policy.policy_version || 1),
            lockedByDeviceId: String(policy.locked_by_device_id || ''),
            ownerGoogleEmail: String(policy.owner_google_email || ''),
            offlineLeaseHours: Number(policy.offline_lease_hours || 72),
            revokedDeviceIds: revokedIds,
          });
        }
      }
    } catch (err) {
      console.warn('[SyncEngine] evaluateSecurityPolicyAfterSync skipped:', err);
    }
  }

  public static exportFullCompanySnapshot(conn?: SQLiteConnection): FullCompanySnapshot {
    const db = this.getReadyDb(conn);
    const cfg = SecureVaultService.getSyncConfig();
    const nowUtc = new Date().toISOString();
    const firm = db
      .prepare('SELECT firm_name, firm_state, firm_gstin_number, firm_phone FROM kb_firms WHERE firm_id = 1')
      .get() as
      | { firm_name?: string; firm_state?: string; firm_gstin_number?: string; firm_phone?: string }
      | undefined;

    let companyUuid = '';
    try {
      const uuidRow = db
        .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
        .get() as { setting_value?: string } | undefined;
      companyUuid = String(uuidRow?.setting_value || '').trim();
    } catch {}
    if (!companyUuid) {
      companyUuid = crypto.randomUUID();
      try {
        db.prepare(
          `INSERT INTO kb_settings (setting_key, setting_value)
           VALUES ('company_uuid', ?)
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
        ).run(companyUuid);
      } catch {}
    }

    let companySettings: Array<{ setting_key: string; setting_value: string }> = [];
    try {
      const rows = db.prepare('SELECT setting_key, setting_value FROM kb_settings').all() as Array<{
        setting_key: string;
        setting_value: string;
      }>;
      companySettings = rows.filter(
        (r) => r.setting_key && !DEVICE_ONLY_SETTING_KEYS.has(r.setting_key) && !r.setting_key.startsWith('otp_vault_')
      );
    } catch {}

    let latestOutboxSeq = 0;
    try {
      const seqRow = db.prepare('SELECT COALESCE(MAX(outbox_id), 0) AS maxSeq FROM sync_outbox').get() as any;
      latestOutboxSeq = Number(seqRow?.maxSeq || 0);
    } catch {}

    const tables: Record<string, Array<Record<string, any>>> = {};
    for (const desc of SYNC_TABLE_DESCRIPTORS) {
      const rows = db.prepare(`SELECT * FROM ${desc.table}`).all() as Array<Record<string, any>>;
      tables[desc.table] = rows.map((r) => {
        const copy = { ...r };
        if (!copy.sync_uuid) {
          copy.sync_uuid = crypto.randomUUID();
          copy.origin_device_id = copy.origin_device_id || cfg.deviceId;
          copy.updated_at_utc = copy.updated_at_utc || nowUtc;
          db.prepare(
            `UPDATE ${desc.table}
             SET sync_uuid = ?,
                 origin_device_id = COALESCE(NULLIF(origin_device_id, ''), ?),
                 updated_at_utc = COALESCE(NULLIF(updated_at_utc, ''), ?)
             WHERE ${desc.pk} = ?`
          ).run(copy.sync_uuid, copy.origin_device_id, copy.updated_at_utc, copy[desc.pk]);
        }
        copy.__fk_uuids = this.extractFkUuids(db, desc, copy);
        return copy;
      });
    }

    return {
      schemaVersion: 2,
      generatedAtUtc: new Date().toISOString(),
      hostDeviceId: cfg.deviceId,
      hostDeviceName: cfg.deviceName,
      companyName: firm?.firm_name || 'Company',
      companyUuid,
      companyState: firm?.firm_state || '29-Karnataka',
      companyGstin: firm?.firm_gstin_number || '',
      companyPhone: firm?.firm_phone || '',
      latestOutboxSeq,
      companySettings,
      tables,
    };
  }

  private static emitSnapshotStageProgress(
    table: string,
    onProgress?: (stage: string, percent: number) => void
  ): void {
    if (!onProgress) return;
    if (table === 'kb_firms' || table === 'chart_of_accounts') {
      onProgress('Firm & Accounts', 25);
    } else if (table === 'kb_names' || table === 'urp_users') {
      onProgress('Parties & Staff', 50);
    } else if (table === 'kb_items' || table === 'store_stock') {
      onProgress('Items & Inventory', 75);
    } else if (table === 'kb_transactions' || table === 'journal_entries') {
      onProgress('Invoices, Payments & Ledgers', 92);
    }
  }

  public static applyFullCompanySnapshot(
    snapshot: FullCompanySnapshot,
    conn?: SQLiteConnection,
    onProgress?: (stage: string, percent: number) => void
  ): { upsertedRows: number } {
    const db = this.getReadyDb(conn);
    if (!snapshot?.tables) return { upsertedRows: 0 };

    const nowUtc = new Date().toISOString();
    let upsertedRows = 0;

    this.applyingRemoteCount++;
    try {
      onProgress?.('Firm & Accounts', 25);
      // Disable FK constraints cleanly during ordered bulk restore to avoid self/forward-FK constraint failures
      db.exec('PRAGMA foreign_keys = OFF;');
      try {
        db.transaction(() => {
          for (const desc of SYNC_TABLE_DESCRIPTORS) {
            this.emitSnapshotStageProgress(desc.table, onProgress);
            const incomingRows = snapshot.tables[desc.table];
            if (!Array.isArray(incomingRows) || incomingRows.length === 0) continue;

            const tableCols = this.getTableColumns(db, desc.table);

            for (const rawRow of incomingRows) {
              const { resolvedRow } = this.resolveFkColumnsFromUuids(db, desc, rawRow);
              if (desc.table === 'urp_users') {
                if (typeof resolvedRow.totp_secret_enc === 'string' && resolvedRow.totp_secret_enc.startsWith('DPAPI:')) {
                  delete resolvedRow.totp_secret_enc;
                }
                if (typeof resolvedRow.credential_plain_enc === 'string' && resolvedRow.credential_plain_enc.startsWith('DPAPI:')) {
                  delete resolvedRow.credential_plain_enc;
                }
              }
              const syncUuid = String(resolvedRow.sync_uuid || '');
              if (!syncUuid) continue;

              let existingRow = db
                .prepare(`SELECT * FROM ${desc.table} WHERE sync_uuid = ? LIMIT 1`)
                .get(syncUuid) as Record<string, any> | undefined;

              if (!existingRow && desc.naturalKeys && desc.naturalKeys.length > 0) {
                const hasNat = desc.naturalKeys.every(
                  (k) => resolvedRow[k] !== undefined && resolvedRow[k] !== null && resolvedRow[k] !== ''
                );
                if (hasNat) {
                  const cond = desc.naturalKeys.map((k) => `${k} = ?`).join(' AND ');
                  const vals = desc.naturalKeys.map((k) => resolvedRow[k]);
                  existingRow = db
                    .prepare(`SELECT * FROM ${desc.table} WHERE ${cond} LIMIT 1`)
                    .get(...vals) as Record<string, any> | undefined;
                }
              }

              const validCols = Array.from(tableCols).filter(
                (c) => c !== desc.pk && c in resolvedRow
              );
              if (validCols.length === 0) continue;

              if (desc.table === 'company_security_policy' && existingRow) {
                const incomingVer = Number(resolvedRow.policy_version || 0);
                const localVer = Number(existingRow.policy_version || 0);
                if (incomingVer <= localVer) {
                  continue;
                }
              }

              if (existingRow) {
                const assignments = validCols.map((c) => `${c} = ?`).join(', ');
                const vals = validCols.map((c) => resolvedRow[c]);
                db.prepare(`UPDATE ${desc.table} SET ${assignments} WHERE ${desc.pk} = ?`).run(
                  ...vals,
                  existingRow[desc.pk]
                );
              } else {
                const colList = validCols.join(', ');
                const placeholders = validCols.map(() => '?').join(', ');
                const vals = validCols.map((c) => resolvedRow[c]);
                db.prepare(`INSERT INTO ${desc.table} (${colList}) VALUES (${placeholders})`).run(...vals);
              }
              upsertedRows++;
            }
          }

          if (Array.isArray(snapshot.companySettings) && snapshot.companySettings.length > 0) {
            const setStmt = db.prepare(
              `INSERT INTO kb_settings (setting_key, setting_value)
               VALUES (?, ?)
               ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
            );
            for (const s of snapshot.companySettings) {
              if (!s?.setting_key || DEVICE_ONLY_SETTING_KEYS.has(s.setting_key)) continue;
              setStmt.run(s.setting_key, String(s.setting_value ?? ''));
            }
          }

          reconcileAllWarehouseStock(db);
        });
      } finally {
        if (db.isOpen()) {
          db.exec('PRAGMA foreign_keys = ON;');
          try {
            db.exec('DELETE FROM sync_outbox;');
            db.exec('ANALYZE;');
            db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
          } catch {
            // non-fatal cleanup warning
          }
        }
      }
      onProgress?.('Invoices & Ledgers', 100);
    } finally {
      this.applyingRemoteCount--;
    }

    SecureVaultService.updateSyncConfig({
      lastSuccessfulSyncUtc: nowUtc,
      ...(snapshot.latestOutboxSeq ? { lastSyncedSeq: Number(snapshot.latestOutboxSeq) } : {}),
    });
    this.evaluateSecurityPolicyAfterSync(db, true);
    syncEventBus.emit('remote-applied', { applied: upsertedRows, bootstrap: true });
    return { upsertedRows };
  }

  /**
   * Non-blocking clock-skew detector (> 5 min difference between Host and Client clocks).
   */
  public static detectClockSkew(
    hostNowMs: number,
    clientNowMs: number = Date.now()
  ): { skewed: boolean; diffMs: number; warning?: string } {
    if (!Number.isFinite(hostNowMs) || !Number.isFinite(clientNowMs)) {
      return { skewed: false, diffMs: 0 };
    }
    const diffMs = Math.abs(hostNowMs - clientNowMs);
    const thresholdMs = 5 * 60 * 1000;
    if (diffMs > thresholdMs) {
      const mins = Math.round(diffMs / 60000);
      return {
        skewed: true,
        diffMs,
        warning: `Device clock differs from Host by ~${mins} minutes. Please enable automatic date/time sync.`,
      };
    }
    return { skewed: false, diffMs };
  }

  /**
   * Read-only pre-flight summary checked before replacing a client DB with a Host snapshot.
   */
  public static getPreSwapSyncSummary(targetDbPath?: string): {
    pendingOutboxCount: number;
    latestLocalTxnRef: string | null;
    latestLocalTxnDate: string | null;
    companyDbSizeBytes: number;
  } {
    let pendingOutboxCount = 0;
    let latestLocalTxnRef: string | null = null;
    let latestLocalTxnDate: string | null = null;
    let companyDbSizeBytes = 0;

    try {
      if (targetDbPath && fs.existsSync(targetDbPath)) {
        companyDbSizeBytes = fs.statSync(targetDbPath).size;
      }
      if (hasActiveDatabaseConnection()) {
        const db = getDatabaseConnection();
        if (!companyDbSizeBytes && db.getPath() && fs.existsSync(db.getPath())) {
          companyDbSizeBytes = fs.statSync(db.getPath()).size;
        }
        try {
          const outboxRow = db
            .prepare(`SELECT COUNT(*) AS cnt FROM sync_outbox WHERE COALESCE(is_synced, 0) = 0`)
            .get() as any;
          pendingOutboxCount = Number(outboxRow?.cnt || 0);
        } catch {
          try {
            const outboxRow = db.prepare(`SELECT COUNT(*) AS cnt FROM sync_outbox`).get() as any;
            pendingOutboxCount = Number(outboxRow?.cnt || 0);
          } catch {
            pendingOutboxCount = 0;
          }
        }
        try {
          const txnRow = db
            .prepare(
              `SELECT txn_ref_number_char, txn_date FROM kb_transactions
               WHERE COALESCE(is_deleted, 0) = 0
               ORDER BY txn_date DESC, txn_id DESC LIMIT 1`
            )
            .get() as any;
          if (txnRow) {
            latestLocalTxnRef = txnRow.txn_ref_number_char ? String(txnRow.txn_ref_number_char) : null;
            latestLocalTxnDate = txnRow.txn_date ? String(txnRow.txn_date) : null;
          }
        } catch {
          // ignore if table absent
        }
      }
    } catch {
      // safe read-only fallback
    }

    return {
      pendingOutboxCount,
      latestLocalTxnRef,
      latestLocalTxnDate,
      companyDbSizeBytes,
    };
  }

  /**
   * Imports a full company snapshot into an isolated same-volume `.sync.tmp` SQLite file,
   * preserves a timestamped pre-sync backup (`pre_sync_<YYYYMMDD_HHmmss>.sqlite`, keeping last 3),
   * verifies SHA-256 + PRAGMA quick_check read-only BEFORE touching the live database,
   * backs up live DB to `.sync.bak`, removes stale `-wal`/`-shm`/`-journal` sidecars,
   * atomically swaps via fs.renameSync(), reopens with full WAL PRAGMAs, and emits one coalesced sync:completed event.
   */
  public static async applyFullCompanySnapshotAtomic(
    snapshot: FullCompanySnapshot,
    targetDbPath: string,
    onProgress?: (stage: string, percent: number) => void,
    expectedSha256?: string,
    preservePreSyncBackup = true
  ): Promise<{ upsertedRows: number; sha256: string; preSyncBackupPath?: string }> {
    return await withMaintenanceLock('Full-Company Sync', async () => {
    const tmpPath = `${targetDbPath}.sync.tmp`;
    const bakPath = `${targetDbPath}.sync.bak`;
    const removeSidecars = (basePath: string) => {
      for (const sidecar of [`${basePath}-wal`, `${basePath}-shm`, `${basePath}-journal`]) {
        try {
          if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
        } catch {
          // ignore stale sidecar cleanup warning
        }
      }
    };

    let stagingConn: SQLiteConnection | null = null;
    let swapped = false;
    let reopened = false;
    let nextEpoch = 1;

    try {
      emitFullCompanySyncProgress({
        percent: 10,
        stageId: 'connecting',
        stageLabel: 'Connecting to Host PC & pausing background jobs...',
        detail: 'Acquired maintenance lock for atomic database swap.',
      });

      // Remove any leftover staging file before starting
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      removeSidecars(tmpPath);

      if (fs.existsSync(targetDbPath)) {
        if (hasActiveDatabaseConnection() && getDatabaseConnection().getPath() === targetDbPath) {
          getDatabaseConnection().backup(tmpPath);
        } else {
          fs.copyFileSync(targetDbPath, tmpPath);
        }
      }

      emitFullCompanySyncProgress({
        percent: 30,
        stageId: 'downloading',
        stageLabel: 'Applying company snapshot from Host PC...',
        detail: 'Staging tables inside isolated temporary SQLite file.',
      });

      stagingConn = await SQLiteConnection.open(tmpPath);
      const runner = new MigrationRunner(stagingConn);
      runner.runMigrations();

      const res = this.applyFullCompanySnapshot(snapshot, stagingConn, (stage, pct) => {
        emitFullCompanySyncProgress({
          percent: 30 + Math.round((Math.min(100, Math.max(0, pct)) / 100) * 35),
          stageId: 'downloading',
          stageLabel: 'Downloading & staging company snapshot...',
          detail: stage,
        });
        onProgress?.(stage, pct);
      });
      try {
        const { ensureSearchIndexes } = require('./search.service');
        ensureSearchIndexes(stagingConn);
      } catch {
        // non-fatal
      }

      emitFullCompanySyncProgress({
        percent: 75,
        stageId: 'validating',
        stageLabel: 'Verifying SQLite snapshot integrity...',
        detail: 'Running PRAGMA foreign_key_check & SHA-256 verification.',
      });

      const fkViolations = stagingConn.prepare('PRAGMA foreign_key_check').all() as any[];
      if (Array.isArray(fkViolations) && fkViolations.length > 0) {
        console.warn('[SyncEngine] Staging PRAGMA foreign_key_check warnings:', fkViolations.slice(0, 5));
      }

      emitFullCompanySyncProgress({
        percent: 95,
        stageId: 'optimizing',
        stageLabel: 'Optimizing WAL, indexes & sync epoch...',
        detail: 'Clearing stale sync_outbox, running ANALYZE & wal_checkpoint(TRUNCATE).',
      });

      // Clear stale sync_outbox rows & increment sync_epoch so delta sync never collides with the fresh snapshot
      try {
        const hasOutbox = stagingConn
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sync_outbox'")
          .get();
        if (hasOutbox) stagingConn.exec('DELETE FROM sync_outbox;');
        const epochRow = stagingConn
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'sync_epoch'")
          .get() as { setting_value?: string } | undefined;
        nextEpoch = Math.max(1, Number(epochRow?.setting_value || 0) + 1);
        stagingConn
          .prepare(
            `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('sync_epoch', ?)
             ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
          )
          .run(String(nextEpoch));
      } catch {
        // non-fatal
      }

      try {
        stagingConn.exec('ANALYZE;');
      } catch {
        // non-fatal
      }

      stagingConn.checkpoint('TRUNCATE');
      stagingConn.close();
      stagingConn = null;
      removeSidecars(tmpPath);

      // Compute & verify SHA-256 of the finalized staging file before touching live DB
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(tmpPath)).digest('hex');
      if (expectedSha256 && sha256.toLowerCase() !== expectedSha256.toLowerCase()) {
        throw new Error(`Staging DB SHA-256 mismatch (expected ${expectedSha256}, got ${sha256}).`);
      }

      // Verify SQLite integrity read-only BEFORE swapping over the live database
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Database = require('better-sqlite3');
      const verifyDb = new Database(tmpPath, { readonly: true, fileMustExist: true });
      try {
        const quickCheck = String(verifyDb.pragma('quick_check', { simple: true }) ?? '').toLowerCase();
        if (quickCheck !== 'ok') {
          throw new Error(`Staging DB PRAGMA quick_check failed: ${quickCheck}`);
        }
      } finally {
        verifyDb.close();
      }

      // Save a persistent timestamped pre-sync snapshot (keeps last 3) so unsynced local work is never silently lost
      let preSyncBackupPath: string | undefined;
      if (preservePreSyncBackup && fs.existsSync(targetDbPath)) {
        try {
          const backupsDir = path.join(path.dirname(targetDbPath), 'pre_sync_backups');
          if (!fs.existsSync(backupsDir)) fs.mkdirSync(backupsDir, { recursive: true });
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
          const destBak = path.join(backupsDir, `pre_sync_${stamp}.sqlite`);
          const tmpPreBak = `${destBak}.tmp`;
          if (hasActiveDatabaseConnection() && getDatabaseConnection().getPath() === targetDbPath) {
            getDatabaseConnection().backup(tmpPreBak);
          } else {
            fs.copyFileSync(targetDbPath, tmpPreBak);
          }
          fs.renameSync(tmpPreBak, destBak);
          preSyncBackupPath = destBak;

          // Prune old pre_sync snapshots (keep last 3)
          const existingBaks = fs
            .readdirSync(backupsDir)
            .filter((f) => f.startsWith('pre_sync_') && f.endsWith('.sqlite'))
            .sort()
            .reverse();
          for (const stale of existingBaks.slice(3)) {
            try {
              fs.unlinkSync(path.join(backupsDir, stale));
            } catch {}
          }
        } catch (bakErr) {
          console.warn('[SyncEngine] Pre-sync backup warning:', bakErr);
        }
      }

      // Close active connection (and read worker), create rollback backup, and clear stale sidecars
      if (hasActiveDatabaseConnection()) {
        await closeActiveDatabaseAsync();
      }
      if (fs.existsSync(targetDbPath)) {
        fs.copyFileSync(targetDbPath, bakPath);
      }
      removeSidecars(targetDbPath);

      emitFullCompanySyncProgress({
        percent: 88,
        stageId: 'swapping',
        stageLabel: 'Atomically replacing local database...',
        detail: 'Clearing stale WAL/SHM sidecars & reopening in WAL mode.',
      });

      // Atomic same-volume rename swap
      fs.renameSync(tmpPath, targetDbPath);
      swapped = true;

      // Reopen live DB (re-applies WAL, NORMAL, temp_store=MEMORY, cache_size=-32000, busy_timeout=5000, foreign_keys=ON)
      await openDatabase(targetDbPath);
      reopened = true;

      // Emit one coalesced batch completion event for clean single-pass renderer refresh
      syncEventBus.emit('sync:completed', {
        source: 'full_swap',
        applied: res.upsertedRows,
        skipped: 0,
        deferred: 0,
        affectedPartyIds: [],
        affectedItemIds: [],
        affectedPeriods: [],
      });

      emitFullCompanySyncProgress({
        percent: 100,
        stageId: 'completed',
        stageLabel: 'Sync Completed Successfully',
        detail: `Updated existing company (${res.upsertedRows} rows synced).`,
        mode: 'updated',
        syncEpoch: nextEpoch,
      });

      return { upsertedRows: res.upsertedRows, sha256, ...(preSyncBackupPath ? { preSyncBackupPath } : {}) };
    } catch (err) {
      if (stagingConn) {
        try {
          stagingConn.close();
        } catch {}
        stagingConn = null;
      }
      // Instant rollback if swap happened or live DB was damaged during reopen
      if (swapped && fs.existsSync(bakPath)) {
        try {
          await closeActiveDatabaseAsync();
          removeSidecars(targetDbPath);
          fs.renameSync(bakPath, targetDbPath);
          await openDatabase(targetDbPath);
        } catch (rollbackErr) {
          console.error('[SyncEngine] Failed to rollback .sync.bak:', rollbackErr);
        }
      }
      throw err;
    } finally {
      try {
        removeSidecars(tmpPath);
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
      if (reopened) {
        try {
          if (fs.existsSync(bakPath)) fs.unlinkSync(bakPath);
        } catch {}
      }
    }
    });
  }

  /**
   * Sanitizes a company display name for Windows/macOS/Linux filenames.
   * Strips illegal characters [<>:"/\\|?*\x00-\x1f] and trims trailing dots/spaces.
   */
  public static sanitizeCompanyFileName(rawName: string): string {
    const cleaned = String(rawName || '')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^[._\s]+|[._\s]+$/g, '')
      .slice(0, 32)
      .replace(/[._\s]+$/g, '');
    return cleaned || 'HostCompany';
  }

  /**
   * Imports an incoming Host snapshot into a brand-new, separate company `.sqlite` file
   * inside `companiesDir`, leaving the currently active company untouched.
   * Verifies free disk space, SHA-256, and read-only PRAGMA quick_check before atomic rename.
   */
  public static async importFullCompanySnapshotAsNew(
    snapshot: FullCompanySnapshot,
    companiesDir: string,
    options?: {
      hostCompanyName?: string;
      onProgress?: (stage: string, percent: number) => void;
      expectedSha256?: string;
    }
  ): Promise<{
    dbPath: string;
    dbFileName: string;
    hostCompanyName: string;
    gstin?: string;
    state?: string;
    phone?: string;
    companyUuid?: string;
    upsertedRows: number;
    sha256: string;
  }> {
    const resolvedDir = path.resolve(companiesDir);
    if (!fs.existsSync(resolvedDir)) {
      fs.mkdirSync(resolvedDir, { recursive: true });
    }

    // Extract Host firm metadata from snapshot if available
    const firms = (snapshot.tables?.kb_firms as any[]) || [];
    const hostFirm = firms[0] || {};
    const hostCompanyName = String(options?.hostCompanyName || hostFirm.firm_name || 'Host Company').trim() || 'Host Company';
    const settingsRows = (snapshot.tables?.kb_settings as any[]) || [];
    const uuidRow = settingsRows.find((r) => r && r.setting_key === 'company_uuid');
    const companyUuid = uuidRow?.setting_value ? String(uuidRow.setting_value).trim() : undefined;

    // Pre-flight disk space check (>= 2x estimated snapshot payload size)
    try {
      const estimatedBytes = Math.max(2 * 1024 * 1024, Buffer.byteLength(JSON.stringify(snapshot), 'utf8'));
      const statfs = (fs as any).statfsSync;
      if (typeof statfs === 'function') {
        const s = statfs(resolvedDir);
        const freeBytes = Number(s.bavail) * Number(s.bsize);
        if (Number.isFinite(freeBytes) && freeBytes > 0 && freeBytes < estimatedBytes * 2) {
          throw new Error(
            `Insufficient disk space to import Host company safely (need ~${Math.ceil((estimatedBytes * 2) / (1024 * 1024))} MB free).`
          );
        }
      }
    } catch (diskErr: any) {
      if (String(diskErr?.message || '').includes('Insufficient disk space')) {
        throw diskErr;
      }
      // Ignore statfs unavailability on older filesystems
    }

    const shortId = crypto.randomBytes(3).toString('hex');
    const sanitized = this.sanitizeCompanyFileName(hostCompanyName);
    const dbFileName = `${sanitized}_HOST_${shortId}.sqlite`;
    const newDbPath = path.resolve(resolvedDir, dbFileName);

    // Containment guard against path traversal
    if (!newDbPath.startsWith(resolvedDir + path.sep)) {
      throw new Error('Blocked unsafe target path outside companies directory.');
    }

    const tmpPath = `${newDbPath}.sync.tmp`;
    const removeSidecars = (basePath: string) => {
      for (const sidecar of [`${basePath}-wal`, `${basePath}-shm`, `${basePath}-journal`]) {
        try {
          if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
        } catch {}
      }
    };

    let stagingConn: SQLiteConnection | null = null;
    let renamed = false;

    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      removeSidecars(tmpPath);
      removeSidecars(newDbPath);

      stagingConn = await SQLiteConnection.open(tmpPath);
      new MigrationRunner(stagingConn).runMigrations();
      const res = this.applyFullCompanySnapshot(snapshot, stagingConn, options?.onProgress);
      try {
        const { ensureSearchIndexes } = require('./search.service');
        ensureSearchIndexes(stagingConn);
      } catch {
        // non-fatal
      }

      // Clear stale sync_outbox rows & increment sync_epoch so delta sync never collides with the fresh snapshot
      try {
        const hasOutbox = stagingConn
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sync_outbox'")
          .get();
        if (hasOutbox) stagingConn.exec('DELETE FROM sync_outbox;');
        const epochRow = stagingConn
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'sync_epoch'")
          .get() as { setting_value?: string } | undefined;
        const nextEpoch = Math.max(1, Number(epochRow?.setting_value || 0) + 1);
        stagingConn
          .prepare(
            `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('sync_epoch', ?)
             ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
          )
          .run(String(nextEpoch));
      } catch {
        // non-fatal
      }

      try {
        stagingConn.exec('ANALYZE;');
      } catch {
        // non-fatal
      }

      stagingConn.checkpoint('TRUNCATE');
      stagingConn.close();
      stagingConn = null;
      removeSidecars(tmpPath);

      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(tmpPath)).digest('hex');
      if (options?.expectedSha256 && sha256.toLowerCase() !== options.expectedSha256.toLowerCase()) {
        throw new Error(`Imported Host DB SHA-256 mismatch (expected ${options.expectedSha256}, got ${sha256}).`);
      }

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Database = require('better-sqlite3');
      const verifyDb = new Database(tmpPath, { readonly: true, fileMustExist: true });
      try {
        const quickCheck = String(verifyDb.pragma('quick_check', { simple: true }) ?? '').toLowerCase();
        if (quickCheck !== 'ok') {
          throw new Error(`Imported Host DB PRAGMA quick_check failed: ${quickCheck}`);
        }
      } finally {
        verifyDb.close();
      }

      fs.renameSync(tmpPath, newDbPath);
      renamed = true;

      return {
        dbPath: newDbPath,
        dbFileName,
        hostCompanyName,
        gstin: hostFirm.firm_gstin_number ? String(hostFirm.firm_gstin_number) : undefined,
        state: hostFirm.firm_state ? String(hostFirm.firm_state) : undefined,
        phone: hostFirm.firm_phone ? String(hostFirm.firm_phone) : undefined,
        companyUuid,
        upsertedRows: res.upsertedRows,
        sha256,
      };
    } catch (err) {
      if (stagingConn) {
        try {
          stagingConn.close();
        } catch {}
        stagingConn = null;
      }
      if (renamed) {
        try {
          removeSidecars(newDbPath);
          if (fs.existsSync(newDbPath)) fs.unlinkSync(newDbPath);
        } catch {}
      }
      throw err;
    } finally {
      try {
        removeSidecars(tmpPath);
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
    }
  }

  public static getPendingOutboxEvents(
    channel: 'lan' | 'drive',
    limit = 200,
    conn?: SQLiteConnection
  ): SyncOutboxEvent[] {
    const db = this.getReadyDb(conn);
    if (!this.hasOutboxSchema(db)) return [];
    const col = channel === 'lan' ? 'lan_synced' : 'drive_synced';
    return db
      .prepare(`SELECT * FROM sync_outbox WHERE ${col} = 0 ORDER BY outbox_id ASC LIMIT ?`)
      .all(limit) as SyncOutboxEvent[];
  }

  public static getEventsSince(sinceUtc: string, limit = 500, conn?: SQLiteConnection): SyncOutboxEvent[] {
    const db = this.getReadyDb(conn);
    if (!this.hasOutboxSchema(db)) return [];
    return db
      .prepare(`SELECT * FROM sync_outbox WHERE created_at_utc > ? ORDER BY outbox_id ASC LIMIT ?`)
      .all(sinceUtc || '', limit) as SyncOutboxEvent[];
  }

  public static getEventsSinceSeq(sinceSeq: number, limit = 500, conn?: SQLiteConnection): SyncOutboxEvent[] {
    const db = this.getReadyDb(conn);
    if (!this.hasOutboxSchema(db)) return [];
    return db
      .prepare(`SELECT * FROM sync_outbox WHERE outbox_id > ? ORDER BY outbox_id ASC LIMIT ?`)
      .all(Number(sinceSeq || 0), limit) as SyncOutboxEvent[];
  }

  public static markOutboxSynced(
    channel: 'lan' | 'drive',
    eventUuids: string[],
    conn?: SQLiteConnection
  ): void {
    if (eventUuids.length === 0) return;
    const db = this.getReadyDb(conn);
    if (!this.hasOutboxSchema(db)) return;
    const col = channel === 'lan' ? 'lan_synced' : 'drive_synced';
    const stmt = db.prepare(`UPDATE sync_outbox SET ${col} = 1 WHERE event_uuid = ?`);
    db.transaction(() => {
      for (const id of eventUuids) {
        stmt.run(id);
      }
    });
  }

  public static getPendingCounts(conn?: SQLiteConnection): { lanPending: number; drivePending: number } {
    try {
      const db = this.getReadyDb(conn);
      if (!this.hasOutboxSchema(db)) return { lanPending: 0, drivePending: 0 };
      const row = db
        .prepare(
          `SELECT
             SUM(CASE WHEN lan_synced = 0 THEN 1 ELSE 0 END) AS lanPending,
             SUM(CASE WHEN drive_synced = 0 THEN 1 ELSE 0 END) AS drivePending
           FROM sync_outbox`
        )
        .get() as any;
      return {
        lanPending: Number(row?.lanPending || 0),
        drivePending: Number(row?.drivePending || 0),
      };
    } catch {
      return { lanPending: 0, drivePending: 0 };
    }
  }

  public static listPeerDevices(conn?: SQLiteConnection): SyncPeerDevice[] {
    try {
      const db = this.getReadyDb(conn);
      if (!this.hasOutboxSchema(db)) return [];
      const cfg = SecureVaultService.getSyncConfig();
      const rows = db
        .prepare(
          `SELECT * FROM sync_peer_devices
           WHERE COALESCE(device_id, '') != '' AND device_id != ?
           ORDER BY CASE WHEN status = 'ONLINE' THEN 0 ELSE 1 END, last_seen_utc DESC`
        )
        .all(cfg.deviceId || '') as SyncPeerDevice[];

      const dedupedByNameIp = new Map<string, SyncPeerDevice>();
      for (const peer of rows) {
        if (!peer.device_id || peer.device_id === cfg.deviceId) continue;
        const nameKey = String(peer.device_name || '').trim().toLowerCase();
        const ipKey = String(peer.ip_address || '').trim();
        const dedupeKey = nameKey ? `${nameKey}::${ipKey || '*'}` : peer.device_id;
        // Collapse an older no-IP entry when an IP-bearing row for the same deviceName already exists
        if (nameKey && !ipKey) {
          const hasWithIp = Array.from(dedupedByNameIp.values()).some(
            (v) => String(v.device_name || '').trim().toLowerCase() === nameKey && String(v.ip_address || '').trim() !== ''
          );
          if (hasWithIp) continue;
        }
        if (!dedupedByNameIp.has(dedupeKey)) {
          dedupedByNameIp.set(dedupeKey, peer);
        }
      }
      return Array.from(dedupedByNameIp.values());
    } catch {
      return [];
    }
  }

  public static pushRecentLog(entry: {
    event_uuid: string;
    table_name: string;
    operation: string;
    device_name: string;
    created_at_utc: string;
    direction: 'OUT' | 'IN';
  }): void {
    this.recentAppliedLog.unshift(entry);
    if (this.recentAppliedLog.length > 40) {
      this.recentAppliedLog = this.recentAppliedLog.slice(0, 40);
    }
  }

  public static getRecentEvents(): Array<{
    event_uuid: string;
    table_name: string;
    operation: string;
    device_name: string;
    created_at_utc: string;
    direction: 'OUT' | 'IN';
  }> {
    return this.recentAppliedLog;
  }

  /**
   * Captures a transaction plus its party, lines, touched items/store_stock, movements, cheques, and auto-journal lines.
   */
  public static recordTransactionGraph(
    txnId: number,
    conn?: SQLiteConnection,
    isCancelled = false
  ): void {
    if (this.applyingRemoteCount > 0 || !txnId) return;
    try {
      const db = this.getReadyDb(conn);
      if (!this.hasOutboxSchema(db)) return;

      const txn = db.prepare('SELECT * FROM kb_transactions WHERE txn_id = ?').get(txnId) as any;
      if (!txn) return;

      if (txn.txn_name_id) {
        this.recordSyncMutation({ tableName: 'kb_names', pkValue: txn.txn_name_id, operation: 'UPSERT' }, db);
      }
      if (txn.bank_account_id) {
        this.recordSyncMutation({ tableName: 'kb_bank_accounts', pkValue: txn.bank_account_id, operation: 'UPSERT' }, db);
      }

      this.recordSyncMutation(
        { tableName: 'kb_transactions', pkValue: txnId, operation: isCancelled ? 'DELETE' : 'UPSERT' },
        db
      );

      const lines = db
        .prepare('SELECT lineitem_id, item_id FROM kb_lineitems WHERE lineitem_txn_id = ?')
        .all(txnId) as Array<{ lineitem_id: number; item_id: number | null }>;

      const itemIds = new Set<number>();
      for (const li of lines) {
        this.recordSyncMutation({ tableName: 'kb_lineitems', pkValue: li.lineitem_id, operation: 'UPSERT' }, db);
        if (li.item_id) itemIds.add(li.item_id);
      }

      for (const itemId of itemIds) {
        this.recordItemGraph(itemId, db);
      }

      const movements = db
        .prepare('SELECT movement_id FROM kb_stock_movements WHERE reference_txn_id = ?')
        .all(txnId) as Array<{ movement_id: number }>;
      for (const mv of movements) {
        this.recordSyncMutation({ tableName: 'kb_stock_movements', pkValue: mv.movement_id, operation: 'UPSERT' }, db);
      }

      const cheques = db
        .prepare('SELECT cheque_id FROM kb_cheque_register WHERE txn_id = ?')
        .all(txnId) as Array<{ cheque_id: number }>;
      for (const ch of cheques) {
        this.recordSyncMutation({ tableName: 'kb_cheque_register', pkValue: ch.cheque_id, operation: 'UPSERT' }, db);
      }

      const journals = db
        .prepare('SELECT entry_id FROM journal_entries WHERE txn_id = ?')
        .all(txnId) as Array<{ entry_id: number }>;
      for (const jv of journals) {
        this.recordJournalGraph(jv.entry_id, db);
      }
    } catch {
      // Never break transaction writes
    }
  }

  public static recordItemGraph(itemId: number, conn?: SQLiteConnection): void {
    if (this.applyingRemoteCount > 0 || !itemId) return;
    try {
      const db = this.getReadyDb(conn);
      if (!this.hasOutboxSchema(db)) return;
      this.recordSyncMutation({ tableName: 'kb_items', pkValue: itemId, operation: 'UPSERT' }, db);
      const stockRows = db
        .prepare('SELECT id FROM store_stock WHERE item_id = ?')
        .all(itemId) as Array<{ id: number }>;
      for (const ss of stockRows) {
        this.recordSyncMutation({ tableName: 'store_stock', pkValue: ss.id, operation: 'UPSERT' }, db);
      }
    } catch {
      // ignore
    }
  }

  public static recordJournalGraph(
    entryId: number,
    conn?: SQLiteConnection,
    operation: 'UPSERT' | 'DELETE' = 'UPSERT'
  ): void {
    if (this.applyingRemoteCount > 0 || !entryId) return;
    try {
      const db = this.getReadyDb(conn);
      if (!this.hasOutboxSchema(db)) return;
      this.recordSyncMutation({ tableName: 'journal_entries', pkValue: entryId, operation }, db);
      if (operation === 'UPSERT') {
        const lines = db
          .prepare('SELECT line_id FROM journal_entry_lines WHERE entry_id = ?')
          .all(entryId) as Array<{ line_id: number }>;
        for (const jl of lines) {
          this.recordSyncMutation({ tableName: 'journal_entry_lines', pkValue: jl.line_id, operation: 'UPSERT' }, db);
        }
      }
    } catch {
      // ignore
    }
  }
}
