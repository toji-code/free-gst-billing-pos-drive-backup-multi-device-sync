import fs from 'fs';
import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const Database = require('better-sqlite3');

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Statement {
  all(...params: any[]): any[];
  get(...params: any[]): any;
  run(...params: any[]): RunResult;
}

export interface OpenConnectionOptions {
  readonly?: boolean;
}

function normalizeParam(p: any): any {
  if (p === undefined) return null;
  if (typeof p === 'boolean') return p ? 1 : 0;
  return p;
}

function normalizeParams(params: any[]): any[] {
  if (params.length === 0) return params;
  // Support single array parameter if passed as stmt.all([a, b])
  if (params.length === 1 && Array.isArray(params[0])) {
    return params[0].map(normalizeParam);
  }
  return params.map(normalizeParam);
}

export class SQLiteConnection {
  private db: any;
  private dbPath: string;
  private readonly: boolean;
  private inTransaction = false;
  private savepointSeq = 0;

  private constructor(db: any, dbPath: string, readonly = false) {
    this.db = db;
    this.dbPath = dbPath;
    this.readonly = readonly;
  }

  public static async open(dbPath: string, options?: OpenConnectionOptions): Promise<SQLiteConnection> {
    const readonly = Boolean(options?.readonly);
    const dir = path.dirname(dbPath);
    if (!readonly && !fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const db = new Database(dbPath, {
      readonly,
      fileMustExist: readonly,
    });

    const conn = new SQLiteConnection(db, dbPath, readonly);
    conn.applyStartupPragmas(readonly);
    return conn;
  }

  private applyStartupPragmas(readonly: boolean): void {
    const pragmas = readonly
      ? [
          'PRAGMA busy_timeout = 8000;',
          'PRAGMA temp_store = MEMORY;',
          'PRAGMA cache_size = -16000;',
          'PRAGMA mmap_size = 268435456;',
        ]
      : [
          'PRAGMA busy_timeout = 8000;',
          'PRAGMA foreign_keys = ON;',
          'PRAGMA auto_vacuum = INCREMENTAL;',
          'PRAGMA journal_mode = WAL;',
          'PRAGMA synchronous = NORMAL;',
          'PRAGMA temp_store = MEMORY;',
          'PRAGMA cache_size = -16000;',
          'PRAGMA mmap_size = 268435456;',
        ];

    for (const pragma of pragmas) {
      try {
        this.db.exec(pragma);
      } catch (err) {
        console.warn(`[DB] PRAGMA warning (${pragma}):`, err);
      }
    }

    // One-time compaction for pre-migration DBs with auto_vacuum = NONE and >15% dead pages.
    if (!readonly) {
      try {
        const autoVacuum = Number(this.db.pragma('auto_vacuum', { simple: true }) ?? 0);
        const pageCount = Number(this.db.pragma('page_count', { simple: true }) ?? 0);
        const freelistCount = Number(this.db.pragma('freelist_count', { simple: true }) ?? 0);
        if (autoVacuum === 0 && pageCount > 0 && freelistCount / pageCount > 0.15) {
          console.log(
            `[DB] Reclaiming ${((freelistCount / pageCount) * 100).toFixed(1)}% dead space via auto_vacuum=INCREMENTAL + VACUUM (${this.dbPath})...`
          );
          this.db.exec('PRAGMA auto_vacuum = INCREMENTAL; VACUUM;');
        }
      } catch (err) {
        console.warn('[DB] Auto-vacuum compaction warning:', err);
      }
    }
  }

  public getPath(): string {
    return this.dbPath;
  }

  public isOpen(): boolean {
    return this.db !== null && this.db.open !== false;
  }

  private assertOpen(): any {
    if (!this.db || this.db.open === false) {
      throw new Error(`Database connection is closed (${this.dbPath}).`);
    }
    return this.db;
  }

  public exec(sql: string): void {
    const rawDb = this.assertOpen();
    rawDb.exec(sql);
  }

  public prepare(sql: string): Statement {
    const self = this;
    return {
      all(...params: any[]): any[] {
        const stmt = self.assertOpen().prepare(sql);
        const normalized = normalizeParams(params);
        return normalized.length > 0 ? stmt.all(...normalized) : stmt.all();
      },
      get(...params: any[]): any {
        const stmt = self.assertOpen().prepare(sql);
        const normalized = normalizeParams(params);
        return normalized.length > 0 ? stmt.get(...normalized) : stmt.get();
      },
      run(...params: any[]): RunResult {
        const stmt = self.assertOpen().prepare(sql);
        const normalized = normalizeParams(params);
        const res = normalized.length > 0 ? stmt.run(...normalized) : stmt.run();
        return {
          changes: Number(res?.changes ?? 0),
          lastInsertRowid: Number(res?.lastInsertRowid ?? 0),
        };
      },
    };
  }

  public transaction<T>(fn: () => T): T {
    const rawDb = this.assertOpen();
    if (this.inTransaction) {
      const spName = `sp_${++this.savepointSeq}`;
      rawDb.exec(`SAVEPOINT ${spName};`);
      try {
        const result = fn();
        rawDb.exec(`RELEASE SAVEPOINT ${spName};`);
        return result;
      } catch (err) {
        try {
          rawDb.exec(`ROLLBACK TO SAVEPOINT ${spName};`);
          rawDb.exec(`RELEASE SAVEPOINT ${spName};`);
        } catch (rbErr) {
          console.warn('[DB] Savepoint rollback error:', rbErr);
        }
        throw err;
      }
    }

    this.inTransaction = true;
    rawDb.exec('BEGIN IMMEDIATE TRANSACTION;');
    try {
      const result = fn();
      rawDb.exec('COMMIT;');
      this.inTransaction = false;
      return result;
    } catch (err) {
      try {
        rawDb.exec('ROLLBACK;');
      } catch (rbErr) {
        console.warn('[DB] Transaction rollback error:', rbErr);
      }
      this.inTransaction = false;
      throw err;
    }
  }

  public isReadOnly(): boolean {
    return this.readonly;
  }

  public checkpoint(mode: 'PASSIVE' | 'FULL' | 'RESTART' | 'TRUNCATE' = 'PASSIVE'): void {
    if (!this.db || this.db.open === false || this.readonly || this.inTransaction) return;
    try {
      this.db.pragma(`wal_checkpoint(${mode})`);
    } catch (err) {
      console.warn(`[DB] WAL checkpoint (${mode}) warning:`, err);
    }
  }

  /**
   * No-op under disk-backed better-sqlite3 WAL mode (writes are durable on commit).
   * Kept for API compatibility across repositories and services.
   */
  public persist(): void {
    // Disk-backed WAL engine persists every committed transaction automatically.
  }

  public vacuumIncremental(pages = 2000): void {
    if (!this.db || this.db.open === false || this.readonly || this.inTransaction) return;
    try {
      this.db.pragma(`incremental_vacuum(${Math.max(1, Math.floor(pages))})`);
    } catch (err) {
      console.warn('[DB] incremental_vacuum warning:', err);
    }
  }

  public vacuum(): void {
    if (!this.db || this.db.open === false || this.readonly || this.inTransaction) return;
    this.db.exec('VACUUM;');
  }

  /**
   * Creates a consistent, atomic, compacted backup snapshot using SQLite VACUUM INTO.
   * Never reads live WAL files directly via raw fs.readFileSync/copyFileSync.
   */
  public backup(destPath: string): void {
    const rawDb = this.assertOpen();
    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    const tmpDest = `${destPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      if (fs.existsSync(tmpDest)) {
        fs.unlinkSync(tmpDest);
      }
      const escapedPath = tmpDest.replace(/'/g, "''");
      rawDb.exec(`VACUUM INTO '${escapedPath}';`);
      fs.renameSync(tmpDest, destPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest);
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  }

  /**
   * Async online backup via better-sqlite3's SQLite Online Backup API.
   */
  public async backupAsync(destPath: string): Promise<void> {
    const rawDb = this.assertOpen();
    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    const tmpDest = `${destPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      await rawDb.backup(tmpDest);
      fs.renameSync(tmpDest, destPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpDest)) fs.unlinkSync(tmpDest);
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
  }

  public close(): void {
    if (this.db && this.db.open !== false) {
      try {
        if (!this.readonly) {
          this.db.exec('PRAGMA optimize;');
          this.db.pragma('wal_checkpoint(TRUNCATE)');
        }
      } catch (err) {
        console.warn('[DB] Close optimize/checkpoint warning:', err);
      } finally {
        try {
          this.db.close();
        } catch (closeErr) {
          console.warn('[DB] Close error:', closeErr);
        }
        this.db = null;
      }
    } else {
      this.db = null;
    }
  }
}

// Global active database connection singleton
let activeDbConnection: SQLiteConnection | null = null;

export function hasActiveDatabaseConnection(): boolean {
  return Boolean(activeDbConnection && activeDbConnection.isOpen());
}

export function getActiveDatabasePath(): string | null {
  if (!activeDbConnection || !activeDbConnection.isOpen()) return null;
  return activeDbConnection.getPath();
}

/**
 * Safely checkpoints and truncates the SQLite WAL file so `.sqlite-wal` never bloats unboundedly.
 */
export function checkpointWal(conn?: SQLiteConnection | null): { ok: boolean; error?: string } {
  const target = conn || activeDbConnection;
  if (!target || !target.isOpen() || target.isReadOnly()) return { ok: true };
  try {
    target.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || String(err) };
  }
}

export function closeActiveDatabase(): void {
  try {
    const { closeReadWorker } = require('./read-worker-client');
    void closeReadWorker();
  } catch {
    // ignore teardown errors
  }
  if (activeDbConnection) {
    try {
      checkpointWal(activeDbConnection);
      activeDbConnection.close();
    } catch {
      // ignore close errors
    }
    activeDbConnection = null;
  }
}

export async function closeActiveDatabaseAsync(): Promise<void> {
  try {
    const { closeReadWorker } = require('./read-worker-client');
    await closeReadWorker();
  } catch {
    // ignore teardown errors
  }
  if (activeDbConnection) {
    try {
      checkpointWal(activeDbConnection);
      activeDbConnection.close();
    } catch {
      // ignore close errors
    }
    activeDbConnection = null;
  }
}

export function getDatabaseConnection(): SQLiteConnection {
  if (!activeDbConnection || !activeDbConnection.isOpen()) {
    throw new Error('No active database connection is opened. Call initDatabase() first.');
  }
  return activeDbConnection;
}

export async function openDatabase(dbFilePath: string): Promise<SQLiteConnection> {
  // Windows file-lock safety: cleanly terminate the read-only worker BEFORE switching/closing the DB handle
  try {
    const { closeReadWorker } = require('./read-worker-client');
    await closeReadWorker();
  } catch {
    // ignore teardown errors
  }
  if (activeDbConnection) {
    activeDbConnection.close();
    activeDbConnection = null;
  }
  activeDbConnection = await SQLiteConnection.open(dbFilePath);
  try {
    const { ensurePerformanceIndexes } = require('./perf-indexes');
    ensurePerformanceIndexes(activeDbConnection);
  } catch {
    // non-fatal during initial boot before migrations
  }
  try {
    const { ensureSearchIndexes } = require('../services/search.service');
    ensureSearchIndexes(activeDbConnection);
  } catch {
    // non-fatal during initial boot before migrations
  }
  if (!activeDbConnection.isReadOnly()) {
    try {
      const { repairCanonicalInvoiceNumbers } = require('./repositories/anomalies.repo');
      repairCanonicalInvoiceNumbers(activeDbConnection);
    } catch {
      // non-fatal during initial boot before migrations
    }
    try {
      const { repairCoaMetadata, syncOpeningBalanceJournals } = require('./repositories/ledger-posting');
      repairCoaMetadata(activeDbConnection);
      syncOpeningBalanceJournals(activeDbConnection);
    } catch {
      // non-fatal during initial boot before migrations
    }
    try {
      const { BankingRepository } = require('./repositories/banking.repo');
      const bankingRepo = new BankingRepository(activeDbConnection);
      const activeBankIds = activeDbConnection
        .prepare('SELECT account_id FROM kb_bank_accounts WHERE is_active = 1 AND COALESCE(is_deleted, 0) = 0')
        .all() as Array<{ account_id: number }>;
      for (const ab of activeBankIds) {
        bankingRepo.syncAccountBalanceFromLedger(Number(ab.account_id));
      }
    } catch {
      // non-fatal during initial boot before migrations
    }
  }
  return activeDbConnection;
}
