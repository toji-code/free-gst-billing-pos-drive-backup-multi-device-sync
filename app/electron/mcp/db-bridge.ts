import fs from 'fs';
import os from 'os';
import path from 'path';
import { SQLiteConnection } from '../db/connection';

/**
 * Resolves the target BGS SQLite database path in priority order:
 * 1. `--db <path>` CLI flag
 * 2. `BGS_DB_PATH` environment variable
 * 3. Active company entry from the standard BGS userData `companies.json` registry
 */
export function resolveTargetDbPath(argv: string[] = process.argv.slice(2)): string | null {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--db' && argv[i + 1]) {
      return path.resolve(argv[i + 1]);
    }
    if (arg.startsWith('--db=')) {
      return path.resolve(arg.slice('--db='.length));
    }
  }

  const envPath = String(process.env.BGS_DB_PATH || '').trim();
  if (envPath) {
    return path.resolve(envPath);
  }

  const candidates: string[] = [];
  if (process.platform === 'win32' && process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'billing-app', 'companies.json'));
  } else if (process.platform === 'darwin') {
    candidates.push(
      path.join(os.homedir(), 'Library', 'Application Support', 'billing-app', 'companies.json')
    );
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    candidates.push(path.join(xdg, 'billing-app', 'companies.json'));
  }

  for (const regPath of candidates) {
    if (!fs.existsSync(regPath)) continue;
    try {
      const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
      const activeId = reg?.activeCompanyId;
      const companies = Array.isArray(reg?.companies) ? reg.companies : [];
      const active =
        companies.find((c: any) => c?.id === activeId && c?.dbPath && fs.existsSync(c.dbPath)) ||
        companies.find((c: any) => c?.dbPath && fs.existsSync(c.dbPath));
      if (active?.dbPath) return path.resolve(active.dbPath);
    } catch {
      // keep checking next candidate
    }
  }

  return null;
}

/**
 * Opens a strictly read-only WAL SQLite connection (`readonly: true`, `fileMustExist: true`,
 * `PRAGMA query_only = ON`, `PRAGMA busy_timeout = 5000`, `PRAGMA temp_store = MEMORY`).
 * Never runs migrations or mutates any table.
 */
export async function openReadOnlyMcpDatabase(dbPath: string): Promise<SQLiteConnection> {
  if (!dbPath || !fs.existsSync(dbPath)) {
    throw new Error(
      `Database file not found: "${dbPath}". Pass --db <path-to-company.sqlite> or set BGS_DB_PATH.`
    );
  }
  const conn = await SQLiteConnection.open(dbPath, { readonly: true });
  conn.exec('PRAGMA query_only = ON;');
  conn.exec('PRAGMA busy_timeout = 5000;');
  conn.exec('PRAGMA temp_store = MEMORY;');
  return conn;
}
