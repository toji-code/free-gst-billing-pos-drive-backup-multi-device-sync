import { SQLiteConnection } from './connection';

/**
 * Escapes raw user input for safe SQLite FTS5 prefix MATCH queries.
 * Returns null if the query contains complex syntax or is empty so callers can fall back to LIKE.
 */
export function toFtsPrefixQuery(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/["*():^~]/.test(trimmed)) return null;
  const tokens = trimmed
    .split(/\s+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_-]/gu, ''))
    .filter(Boolean);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

export function searchTransactionIdsFts(conn: SQLiteConnection, rawQuery: string, limit = 100): number[] | null {
  const ftsQuery = toFtsPrefixQuery(rawQuery);
  if (!ftsQuery) return null;
  try {
    const rows = conn
      .prepare(`SELECT rowid AS id FROM fts_transactions WHERE fts_transactions MATCH ? LIMIT ?`)
      .all(ftsQuery, limit) as Array<{ id: number }>;
    return rows.map((r) => Number(r.id));
  } catch {
    return null;
  }
}

export function searchNameIdsFts(conn: SQLiteConnection, rawQuery: string, limit = 100): number[] | null {
  const ftsQuery = toFtsPrefixQuery(rawQuery);
  if (!ftsQuery) return null;
  try {
    const rows = conn
      .prepare(`SELECT rowid AS id FROM fts_names WHERE fts_names MATCH ? LIMIT ?`)
      .all(ftsQuery, limit) as Array<{ id: number }>;
    return rows.map((r) => Number(r.id));
  } catch {
    return null;
  }
}

export function searchItemIdsFts(conn: SQLiteConnection, rawQuery: string, limit = 100): number[] | null {
  const ftsQuery = toFtsPrefixQuery(rawQuery);
  if (!ftsQuery) return null;
  try {
    const rows = conn
      .prepare(`SELECT rowid AS id FROM fts_items WHERE fts_items MATCH ? LIMIT ?`)
      .all(ftsQuery, limit) as Array<{ id: number }>;
    return rows.map((r) => Number(r.id));
  } catch {
    return null;
  }
}
