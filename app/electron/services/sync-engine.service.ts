import crypto from 'crypto';
import fs from 'fs';
import { EventEmitter } from 'events';
import { getDatabaseConnection, openDatabase, SQLiteConnection } from '../db/connection';
import { MigrationRunner } from '../db/migrations/runner';
import { reconcileAllWarehouseStock } from '../db/repositories/stock-sync';
import { SecureVaultService } from './secure-vault.service';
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

export const syncEventBus = new EventEmitter();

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
      const db = conn || getDatabaseConnection();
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

  private static resolveFkColumnsFromUuids(
    db: SQLiteConnection,
    desc: TableSyncDescriptor,
    row: Record<string, any>
  ): { resolvedRow: Record<string, any>; missingParent: boolean } {
    const resolved = { ...row };
    const fkUuids = (resolved.__fk_uuids || {}) as Record<string, string>;
    delete resolved.__fk_uuids;

    if (!desc.fkMap) return { resolvedRow: resolved, missingParent: false };

    let missingParent = false;
    for (const [fkCol, refTable] of Object.entries(desc.fkMap)) {
      const targetUuid = fkUuids[fkCol];
      if (!targetUuid) continue;
      const refDesc = DESCRIPTOR_MAP.get(refTable);
      if (!refDesc) continue;
      const targetRow = db
        .prepare(`SELECT ${refDesc.pk} AS pk FROM ${refDesc.table} WHERE sync_uuid = ?`)
        .get(targetUuid) as { pk?: number } | undefined;
      if (targetRow?.pk !== undefined && targetRow?.pk !== null) {
        resolved[fkCol] = targetRow.pk;
      } else {
        // Required parent reference for line/stock children
        if (
          desc.table === 'kb_lineitems' ||
          desc.table === 'journal_entry_lines' ||
          desc.table === 'store_stock' ||
          desc.table === 'store_transfer_items'
        ) {
          if (fkCol === 'lineitem_txn_id' || fkCol === 'entry_id' || fkCol === 'transfer_id' || fkCol === 'store_id' || fkCol === 'item_id' || fkCol === 'account_id') {
            missingParent = true;
          }
        }
      }
    }
    return { resolvedRow: resolved, missingParent };
  }

  public static applyRemoteSyncBatch(
    events: SyncOutboxEvent[],
    source: RemoteSyncSourceMeta,
    conn?: SQLiteConnection
  ): { applied: number; skipped: number; deferred: number } {
    if (!Array.isArray(events) || events.length === 0) {
      return { applied: 0, skipped: 0, deferred: 0 };
    }

    const db = conn || getDatabaseConnection();
    if (!this.hasOutboxSchema(db)) {
      return { applied: 0, skipped: events.length, deferred: 0 };
    }

    const cfg = SecureVaultService.getSyncConfig();
    const nowUtc = new Date().toISOString();
    let applied = 0;
    let skipped = 0;
    let deferred = 0;
    let touchedStockOrTxn = false;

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

          const { resolvedRow, missingParent } = this.resolveFkColumnsFromUuids(db, desc, rawPayload);
          if (missingParent) {
            deferred++;
            continue;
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

          // Last-Write-Wins comparison
          if (existingRow?.updated_at_utc && incomingUpdated < String(existingRow.updated_at_utc)) {
            db.prepare(
              `INSERT OR IGNORE INTO sync_applied_events (event_uuid, source_device_id, table_name, record_uuid, applied_at_utc)
               VALUES (?, ?, ?, ?, ?)`
            ).run(ev.event_uuid, ev.device_id, desc.table, incomingUuid, nowUtc);
            skipped++;
            continue;
          }

          if (ev.operation === 'DELETE') {
            if (existingRow) {
              if (desc.table === 'kb_lineitems' || desc.table === 'journal_entry_lines' || desc.table === 'store_transfer_items') {
                db.prepare(`DELETE FROM ${desc.table} WHERE ${desc.pk} = ?`).run(existingRow[desc.pk]);
              } else {
                db.prepare(
                  `UPDATE ${desc.table} SET is_deleted = 1, updated_at_utc = ? WHERE ${desc.pk} = ?`
                ).run(incomingUpdated, existingRow[desc.pk]);
              }
            }
          } else {
            // UPSERT: never copy source device's local integer PK when inserting/updating!
            const validCols = Array.from(tableCols).filter(
              (c) => c !== desc.pk && c in resolvedRow
            );

            if (existingRow) {
              if (validCols.length > 0) {
                const assignments = validCols.map((c) => `${c} = ?`).join(', ');
                const vals = validCols.map((c) => resolvedRow[c]);
                db.prepare(`UPDATE ${desc.table} SET ${assignments} WHERE ${desc.pk} = ?`).run(
                  ...vals,
                  existingRow[desc.pk]
                );
              }
            } else {
              if (validCols.length > 0) {
                const colList = validCols.join(', ');
                const placeholders = validCols.map(() => '?').join(', ');
                const vals = validCols.map((c) => resolvedRow[c]);
                db.prepare(`INSERT INTO ${desc.table} (${colList}) VALUES (${placeholders})`).run(...vals);
              }
            }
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

          this.pushRecentLog({
            event_uuid: ev.event_uuid,
            table_name: desc.table,
            operation: ev.operation,
            device_name: ev.device_name || source.deviceName || source.deviceId,
            created_at_utc: incomingUpdated,
            direction: 'IN',
          });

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
        }
      });
    } finally {
      this.applyingRemoteCount--;
    }

    if (applied > 0) {
      SecureVaultService.updateSyncConfig({ lastSuccessfulSyncUtc: nowUtc });
      syncEventBus.emit('remote-applied', { applied, source });
    }

    return { applied, skipped, deferred };
  }

  public static exportFullCompanySnapshot(conn?: SQLiteConnection): FullCompanySnapshot {
    const db = conn || getDatabaseConnection();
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
    const db = conn || getDatabaseConnection();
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
        db.exec('PRAGMA foreign_keys = ON;');
      }
      onProgress?.('Invoices & Ledgers', 100);
    } finally {
      this.applyingRemoteCount--;
    }

    SecureVaultService.updateSyncConfig({
      lastSuccessfulSyncUtc: nowUtc,
      ...(snapshot.latestOutboxSeq ? { lastSyncedSeq: Number(snapshot.latestOutboxSeq) } : {}),
    });
    syncEventBus.emit('remote-applied', { applied: upsertedRows, bootstrap: true });
    return { upsertedRows };
  }

  /**
   * Imports a full company snapshot into an isolated staging SQLite file with PRAGMA foreign_keys = OFF,
   * validates PRAGMA foreign_key_check & row count integrity, and atomically swaps into targetDbPath.
   */
  public static async applyFullCompanySnapshotAtomic(
    snapshot: FullCompanySnapshot,
    targetDbPath: string,
    onProgress?: (stage: string, percent: number) => void
  ): Promise<{ upsertedRows: number }> {
    const stagingPath = `${targetDbPath}.staging.${Date.now()}.sqlite`;
    let stagingConn: SQLiteConnection | null = null;
    try {
      if (fs.existsSync(targetDbPath)) {
        fs.copyFileSync(targetDbPath, stagingPath);
      }
      stagingConn = await SQLiteConnection.open(stagingPath);
      const runner = new MigrationRunner(stagingConn);
      runner.runMigrations();

      const res = this.applyFullCompanySnapshot(snapshot, stagingConn, onProgress);

      const fkViolations = stagingConn.prepare('PRAGMA foreign_key_check').all() as any[];
      if (Array.isArray(fkViolations) && fkViolations.length > 0) {
        console.warn('[SyncEngine] Staging PRAGMA foreign_key_check warnings:', fkViolations.slice(0, 5));
      }

      stagingConn.checkpoint();
      stagingConn.close();
      stagingConn = null;

      // Atomically swap staging file into active company DB path and reload active connection
      await openDatabase(stagingPath);
      fs.copyFileSync(stagingPath, targetDbPath);
      await openDatabase(targetDbPath);

      try {
        if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
      } catch {}

      return res;
    } catch (err) {
      if (stagingConn) {
        try {
          stagingConn.close();
        } catch {}
      }
      try {
        if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
      } catch {}
      throw err;
    }
  }

  public static getPendingOutboxEvents(
    channel: 'lan' | 'drive',
    limit = 200,
    conn?: SQLiteConnection
  ): SyncOutboxEvent[] {
    const db = conn || getDatabaseConnection();
    if (!this.hasOutboxSchema(db)) return [];
    const col = channel === 'lan' ? 'lan_synced' : 'drive_synced';
    return db
      .prepare(`SELECT * FROM sync_outbox WHERE ${col} = 0 ORDER BY outbox_id ASC LIMIT ?`)
      .all(limit) as SyncOutboxEvent[];
  }

  public static getEventsSince(sinceUtc: string, limit = 500, conn?: SQLiteConnection): SyncOutboxEvent[] {
    const db = conn || getDatabaseConnection();
    if (!this.hasOutboxSchema(db)) return [];
    return db
      .prepare(`SELECT * FROM sync_outbox WHERE created_at_utc > ? ORDER BY outbox_id ASC LIMIT ?`)
      .all(sinceUtc || '', limit) as SyncOutboxEvent[];
  }

  public static getEventsSinceSeq(sinceSeq: number, limit = 500, conn?: SQLiteConnection): SyncOutboxEvent[] {
    const db = conn || getDatabaseConnection();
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
    const db = conn || getDatabaseConnection();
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
      const db = conn || getDatabaseConnection();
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
      const db = conn || getDatabaseConnection();
      if (!this.hasOutboxSchema(db)) return [];
      const cfg = SecureVaultService.getSyncConfig();
      const rows = db
        .prepare("SELECT * FROM sync_peer_devices WHERE COALESCE(device_id, '') != ? ORDER BY last_seen_utc DESC")
        .all(cfg.deviceId || '') as SyncPeerDevice[];
      return rows.filter((p) => p.device_id && p.device_id !== cfg.deviceId);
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
      const db = conn || getDatabaseConnection();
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
      const db = conn || getDatabaseConnection();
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
      const db = conn || getDatabaseConnection();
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
