import fs from 'fs';
import path from 'path';

// Load sql.js
// eslint-disable-next-line @typescript-eslint/no-var-requires
const initSqlJs = require('sql.js');

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Statement {
  all(...params: any[]): any[];
  get(...params: any[]): any;
  run(...params: any[]): RunResult;
}

export class SQLiteConnection {
  private SQL: any;
  private db: any;
  private dbPath: string;
  private isDirty = false;
  private inTransaction = false;
  private savepointSeq = 0;

  private constructor(SQL: any, db: any, dbPath: string) {
    this.SQL = SQL;
    this.db = db;
    this.dbPath = dbPath;
  }

  public static async open(dbPath: string): Promise<SQLiteConnection> {
    const SQL = await initSqlJs();
    let db: any;

    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath);
      db = new SQL.Database(buffer);
    } else {
      db = new SQL.Database();
      const initialData = db.export();
      fs.writeFileSync(dbPath, Buffer.from(initialData));
    }

    const conn = new SQLiteConnection(SQL, db, dbPath);
    // Enforce required pragmas
    conn.exec('PRAGMA foreign_keys = ON;');
    conn.exec('PRAGMA synchronous = NORMAL;');
    return conn;
  }

  public getPath(): string {
    return this.dbPath;
  }

  public exec(sql: string): void {
    this.db.run(sql);
    this.isDirty = true;
    if (!this.inTransaction) {
      this.persist();
    }
  }

  public prepare(sql: string): Statement {
    const self = this;
    return {
      all(...params: any[]): any[] {
        const stmt = self.db.prepare(sql);
        try {
          if (params.length > 0) {
            stmt.bind(params.map((p) => (p === undefined ? null : p)));
          }
          const rows: any[] = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
      get(...params: any[]): any {
        const stmt = self.db.prepare(sql);
        try {
          if (params.length > 0) {
            stmt.bind(params.map((p) => (p === undefined ? null : p)));
          }
          if (stmt.step()) {
            return stmt.getAsObject();
          }
          return undefined;
        } finally {
          stmt.free();
        }
      },
      run(...params: any[]): RunResult {
        const stmt = self.db.prepare(sql);
        try {
          if (params.length > 0) {
            stmt.bind(params.map((p) => (p === undefined ? null : p)));
          }
          stmt.step();
          self.isDirty = true;
          if (!self.inTransaction) {
            self.persist();
          }

          // Get last insert ID and changes
          const lastIdRes = self.db.exec('SELECT last_insert_rowid() AS id');
          const lastInsertRowid = lastIdRes[0]?.values[0]?.[0] ?? 0;

          const changesRes = self.db.exec('SELECT changes() AS ch');
          const changes = changesRes[0]?.values[0]?.[0] ?? 0;

          return { changes, lastInsertRowid };
        } finally {
          stmt.free();
        }
      },
    };
  }

  public transaction<T>(fn: () => T): T {
    if (this.inTransaction) {
      const spName = `sp_${++this.savepointSeq}`;
      this.db.exec(`SAVEPOINT ${spName};`);
      try {
        const result = fn();
        this.db.exec(`RELEASE SAVEPOINT ${spName};`);
        this.isDirty = true;
        return result;
      } catch (err) {
        try {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName};`);
          this.db.exec(`RELEASE SAVEPOINT ${spName};`);
        } catch {}
        throw err;
      }
    }

    this.inTransaction = true;
    this.db.exec('BEGIN TRANSACTION;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      this.inTransaction = false;
      this.isDirty = true;
      this.persist();
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      this.inTransaction = false;
      throw err;
    }
  }

  public checkpoint(): void {
    this.persist();
  }

  public persist(): void {
    if (!this.db || this.inTransaction) return;
    try {
      const data = this.db.export();
      fs.writeFileSync(this.dbPath, Buffer.from(data));
      this.isDirty = false;
    } catch (err) {
      console.error('[DB] Persist error:', err);
    }
  }

  public backup(destPath: string): void {
    this.persist();
    const destDir = path.dirname(destPath);
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true });
    }
    const data = this.db.export();
    fs.writeFileSync(destPath, Buffer.from(data));
  }

  public close(): void {
    if (this.db) {
      this.persist();
      this.db.close();
      this.db = null;
    }
  }
}

// Global active database connection singleton
let activeDbConnection: SQLiteConnection | null = null;

export function hasActiveDatabaseConnection(): boolean {
  return activeDbConnection !== null;
}

export function closeActiveDatabase(): void {
  if (activeDbConnection) {
    try {
      activeDbConnection.checkpoint();
      activeDbConnection.close();
    } catch {
      // ignore close errors
    }
    activeDbConnection = null;
  }
}

export function getDatabaseConnection(): SQLiteConnection {
  if (!activeDbConnection) {
    throw new Error('No active database connection is opened. Call initDatabase() first.');
  }
  return activeDbConnection;
}

export async function openDatabase(dbFilePath: string): Promise<SQLiteConnection> {
  if (activeDbConnection) {
    activeDbConnection.checkpoint();
    activeDbConnection.close();
    activeDbConnection = null;
  }
  activeDbConnection = await SQLiteConnection.open(dbFilePath);
  return activeDbConnection;
}
