/**
 * Pure-Node Enterprise Governance, DPDP Privacy & Export/Import Safety Helpers.
 *
 * STRICT RULE: ZERO `electron` imports — safe inside worker_threads, tests, and standalone MCP server.
 */
import fs from 'fs';
import path from 'path';

export const LATEST_SCHEMA_MIGRATION_NUM = 41;
export const LATEST_SCHEMA_MIGRATION = '041_audit_query_plan_indexes';

const SENSITIVE_KEY_RE =
  /^(api_?key|client_?secret|api_?password|auth_?token|authorization|access_?token|refresh_?token|oauth|smtp_?pass|password|password_?hash|password_?salt|pin_?hash|pin_?salt|passcode|totp_?secret|totp_?secret_?enc|credential_?plain_?enc|auth_?sig|secret)$/i;

const SENSITIVE_KEY_SUBSTR_RE =
  /(secret|password|passwd|apikey|api_key|authtoken|access_token|refresh_token|totp_secret|pin_hash|pin_salt|credential_plain_enc|bearer)/i;

/**
 * Redacts API keys, Bearer tokens, and credentials from log/error strings (DPDP Act 2023 hygiene).
 */
export function redactSensitiveString(raw: unknown): string {
  const s = String(raw ?? '');
  if (!s) return '';
  return s
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/([?&](?:key|api_key|token|access_token|client_secret)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(AIza[0-9A-Za-z\-_]{16,})/g, '[REDACTED_GEMINI_KEY]')
    .replace(/(sk-[A-Za-z0-9\-_]{16,})/g, '[REDACTED_API_KEY]')
    .replace(/((?:password|client_secret|api_password|authtoken|apiKey)["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi, '$1[REDACTED]');
}

/**
 * Deeply redacts sensitive keys from objects/arrays before logging or sending to LLMs/exports.
 */
export function redactSensitiveObject<T = unknown>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSensitiveString(value) as unknown as T;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveObject(item, depth + 1)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k) || SENSITIVE_KEY_SUBSTR_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactSensitiveObject(v, depth + 1);
    }
  }
  return out as T;
}

/**
 * Checks whether a kb_settings key is considered sensitive and must be excluded from plain exports.
 */
export function isSensitiveSettingKey(key: string): boolean {
  return /token|secret|password|oauth|smtp|api_key|apikey|passcode|pin_hash|pin_salt|totp|auth_sig|credential_plain/i.test(
    String(key || '')
  );
}

/**
 * Prevents CSV / Excel Formula Injection (DDE attacks).
 * Numbers and booleans are returned untouched; string cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r`
 * (excluding legitimate signed numeric strings like `"-150.25"`) are prefixed with a single quote `'`.
 */
export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  if (value.length === 0) return value;
  const first = value[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    // Preserve legitimate signed numeric strings such as "-150.25" or "+12.5"
    if ((first === '-' || first === '+') && /^[+-]\d+(?:\.\d+)?$/.test(value.trim())) {
      return value;
    }
    return `'${value}`;
  }
  return value;
}

/**
 * Strips illegal XML 1.0 control characters (`0x00–0x08`, `0x0B–0x0C`, `0x0E–0x1F`).
 */
export function stripIllegalXmlControlChars(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return String(raw || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

/**
 * Atomic write-then-rename in the exact same directory so interrupted exports or power cuts
 * never leave corrupt files. Includes a bounded Windows Defender EPERM/EBUSY retry loop.
 */
export function writeFileAtomic(targetPath: string, data: Buffer | string, mode?: number): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  const retryDelaysMs = [50, 120, 250];
  try {
    if (typeof data === 'string') {
      fs.writeFileSync(tmpPath, data, { encoding: 'utf8', ...(mode ? { mode } : {}) });
    } else {
      fs.writeFileSync(tmpPath, data, mode ? { mode } : undefined);
    }
    let lastErr: any;
    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
      try {
        fs.renameSync(tmpPath, targetPath);
        lastErr = null;
        break;
      } catch (err: any) {
        lastErr = err;
        const code = String(err?.code || '');
        if ((code === 'EPERM' || code === 'EBUSY') && attempt < retryDelaysMs.length) {
          const waitUntil = Date.now() + retryDelaysMs[attempt];
          while (Date.now() < waitUntil) {
            // brief synchronous backoff for transient AV file locks on Windows
          }
          continue;
        }
        throw err;
      }
    }
    if (lastErr) throw lastErr;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup errors
    }
    throw err;
  }
}

/**
 * Pre-flight free disk space check using `fs.statfsSync` (Node 18.15+/20+).
 * Returns `{ ok: true }` if sufficient space exists or if platform does not support `statfsSync`.
 */
export function checkDiskSpaceForBytes(
  targetDir: string,
  requiredBytes: number
): { ok: boolean; freeBytes?: number; error?: string } {
  try {
    const statfsSync = (fs as any).statfsSync;
    if (typeof statfsSync !== 'function') return { ok: true };
    const probeDir = fs.existsSync(targetDir) ? targetDir : path.dirname(targetDir);
    if (!fs.existsSync(probeDir)) return { ok: true };
    const st = statfsSync(probeDir);
    const freeBytes = Number(st.bavail) * Number(st.bsize);
    if (Number.isFinite(freeBytes) && freeBytes < requiredBytes) {
      const needMb = Math.ceil(requiredBytes / (1024 * 1024));
      const haveMb = Math.max(0, Math.floor(freeBytes / (1024 * 1024)));
      return {
        ok: false,
        freeBytes,
        error: `Insufficient disk space on target drive — need at least ${needMb} MB free (only ${haveMb} MB available).`,
      };
    }
    return { ok: true, freeBytes };
  } catch {
    return { ok: true };
  }
}

/**
 * Parses numeric migration prefix (e.g., `"041_audit_query_plan_indexes"` -> `41`).
 */
export function parseMigrationNumber(name: unknown): number {
  const m = String(name || '').trim().match(/^(\d+)/);
  return m ? Number(m[1]) : 0;
}

/**
 * Fast startup SQLite integrity check (`PRAGMA quick_check(1)`).
 * Throws a structured Error with `code = 'DB_CORRUPTED'` when the check does not return `'ok'`.
 */
export function assertDatabaseIntegrityQuickCheck(conn: {
  prepare: (sql: string) => { get: () => any };
}): void {
  const row = conn.prepare('PRAGMA quick_check(1)').get() as Record<string, any> | undefined;
  const result = String(row?.quick_check ?? (row ? Object.values(row)[0] : '') ?? '').trim();
  if (result.toLowerCase() !== 'ok') {
    const err: any = new Error(
      `Database integrity check failed (${redactSensitiveString(result || 'unknown')}) — open Backup & Disaster Recovery Center to restore your latest clean snapshot`
    );
    err.code = 'DB_CORRUPTED';
    throw err;
  }
}
