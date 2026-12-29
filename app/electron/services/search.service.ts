import type { SQLiteConnection } from '../db/connection';

export interface SearchItemResult {
  id: number;
  name: string;
  code: string;
  hsn: string;
  mrp: number;
  salePrice: number;
  purchasePrice: number;
  stockQty: number;
  unit: string;
  taxRate: number;
  matchRank: number;
}

export interface SearchPartyResult {
  id: number;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  balance: number;
  type: number;
  matchRank: number;
}

export interface SearchTxnResult {
  id: number;
  refNumber: string;
  date: string;
  txnType: number;
  totalAmount: number;
  partyName: string;
  description: string;
  matchRank: number;
}

const FTS_RESERVED_WORDS = new Set(['AND', 'OR', 'NOT', 'NEAR']);

/**
 * Safely sanitizes arbitrary user input into an FTS5 prefix query string.
 * Prevents syntax errors on quotes, punctuation (10" pipe, A&B, C++), and reserved keywords (AND/OR/NOT).
 */
export function sanitizeFtsQuery(raw: string): string | null {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9\u0900-\u097F\s]/g, ' ')
    .trim();
  if (!cleaned) return null;

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !FTS_RESERVED_WORDS.has(t.toUpperCase()));

  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

function tableHasColumn(db: SQLiteConnection, table: string, column: string): boolean {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return cols.some((c) => c.name === column);
  } catch {
    return false;
  }
}

/**
 * Idempotently ensures FTS5 virtual tables (fts_items, fts_names, fts_transactions)
 * and their AFTER INSERT / UPDATE / DELETE triggers exist and are populated.
 */
export function ensureSearchIndexes(db: SQLiteConnection): void {
  try {
    // 1. fts_items
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS fts_items USING fts5(
        item_name,
        item_code,
        item_hsn_sac_code,
        content='kb_items',
        content_rowid='item_id',
        tokenize='unicode61 remove_diacritics 2',
        prefix='2 3'
      );
      CREATE TRIGGER IF NOT EXISTS trg_fts_items_ai AFTER INSERT ON kb_items BEGIN
        INSERT INTO fts_items(rowid, item_name, item_code, item_hsn_sac_code)
        VALUES (new.item_id, COALESCE(new.item_name, ''), COALESCE(new.item_code, ''), COALESCE(new.item_hsn_sac_code, ''));
      END;
      CREATE TRIGGER IF NOT EXISTS trg_fts_items_ad AFTER DELETE ON kb_items BEGIN
        INSERT INTO fts_items(fts_items, rowid, item_name, item_code, item_hsn_sac_code)
        VALUES ('delete', old.item_id, COALESCE(old.item_name, ''), COALESCE(old.item_code, ''), COALESCE(old.item_hsn_sac_code, ''));
      END;
      CREATE TRIGGER IF NOT EXISTS trg_fts_items_au AFTER UPDATE ON kb_items BEGIN
        INSERT INTO fts_items(fts_items, rowid, item_name, item_code, item_hsn_sac_code)
        VALUES ('delete', old.item_id, COALESCE(old.item_name, ''), COALESCE(old.item_code, ''), COALESCE(old.item_hsn_sac_code, ''));
        INSERT INTO fts_items(rowid, item_name, item_code, item_hsn_sac_code)
        VALUES (new.item_id, COALESCE(new.item_name, ''), COALESCE(new.item_code, ''), COALESCE(new.item_hsn_sac_code, ''));
      END;
    `);
    const itemCount = (db.prepare('SELECT COUNT(*) AS c FROM kb_items').get() as any)?.c || 0;
    const ftsItemCount = (db.prepare('SELECT COUNT(*) AS c FROM fts_items').get() as any)?.c || 0;
    if (itemCount > 0 && ftsItemCount === 0) {
      db.exec(`INSERT INTO fts_items(fts_items) VALUES('rebuild');`);
    }

    // 2. fts_names (parties)
    const gstCol = tableHasColumn(db, 'kb_names', 'name_gstin_number') ? 'name_gstin_number' : 'email';
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS fts_names USING fts5(
        full_name,
        phone_number,
        email,
        ${gstCol},
        content='kb_names',
        content_rowid='name_id',
        tokenize='unicode61 remove_diacritics 2',
        prefix='2 3'
      );
      CREATE TRIGGER IF NOT EXISTS trg_fts_names_ai AFTER INSERT ON kb_names BEGIN
        INSERT INTO fts_names(rowid, full_name, phone_number, email, ${gstCol})
        VALUES (new.name_id, COALESCE(new.full_name, ''), COALESCE(new.phone_number, ''), COALESCE(new.email, ''), COALESCE(new.${gstCol}, ''));
      END;
      CREATE TRIGGER IF NOT EXISTS trg_fts_names_ad AFTER DELETE ON kb_names BEGIN
        INSERT INTO fts_names(fts_names, rowid, full_name, phone_number, email, ${gstCol})
        VALUES ('delete', old.name_id, COALESCE(old.full_name, ''), COALESCE(old.phone_number, ''), COALESCE(old.email, ''), COALESCE(old.${gstCol}, ''));
      END;
      CREATE TRIGGER IF NOT EXISTS trg_fts_names_au AFTER UPDATE ON kb_names BEGIN
        INSERT INTO fts_names(fts_names, rowid, full_name, phone_number, email, ${gstCol})
        VALUES ('delete', old.name_id, COALESCE(old.full_name, ''), COALESCE(old.phone_number, ''), COALESCE(old.email, ''), COALESCE(old.${gstCol}, ''));
        INSERT INTO fts_names(rowid, full_name, phone_number, email, ${gstCol})
        VALUES (new.name_id, COALESCE(new.full_name, ''), COALESCE(new.phone_number, ''), COALESCE(new.email, ''), COALESCE(new.${gstCol}, ''));
      END;
    `);
    const nameCount = (db.prepare('SELECT COUNT(*) AS c FROM kb_names').get() as any)?.c || 0;
    const ftsNameCount = (db.prepare('SELECT COUNT(*) AS c FROM fts_names').get() as any)?.c || 0;
    if (nameCount > 0 && ftsNameCount === 0) {
      db.exec(`INSERT INTO fts_names(fts_names) VALUES('rebuild');`);
    }

    // 3. fts_transactions
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS fts_transactions USING fts5(
        txn_ref_number_char,
        txn_description,
        content='kb_transactions',
        content_rowid='txn_id',
        tokenize='unicode61 remove_diacritics 2',
        prefix='2 3'
      );
      CREATE TRIGGER IF NOT EXISTS trg_fts_txns_ai AFTER INSERT ON kb_transactions BEGIN
        INSERT INTO fts_transactions(rowid, txn_ref_number_char, txn_description)
        VALUES (new.txn_id, COALESCE(new.txn_ref_number_char, ''), COALESCE(new.txn_description, ''));
      END;
      CREATE TRIGGER IF NOT EXISTS trg_fts_txns_ad AFTER DELETE ON kb_transactions BEGIN
        INSERT INTO fts_transactions(fts_transactions, rowid, txn_ref_number_char, txn_description)
        VALUES ('delete', old.txn_id, COALESCE(old.txn_ref_number_char, ''), COALESCE(old.txn_description, ''));
      END;
      CREATE TRIGGER IF NOT EXISTS trg_fts_txns_au AFTER UPDATE ON kb_transactions BEGIN
        INSERT INTO fts_transactions(fts_transactions, rowid, txn_ref_number_char, txn_description)
        VALUES ('delete', old.txn_id, COALESCE(old.txn_ref_number_char, ''), COALESCE(old.txn_description, ''));
        INSERT INTO fts_transactions(rowid, txn_ref_number_char, txn_description)
        VALUES (new.txn_id, COALESCE(new.txn_ref_number_char, ''), COALESCE(new.txn_description, ''));
      END;
    `);
    const txnCount = (db.prepare('SELECT COUNT(*) AS c FROM kb_transactions').get() as any)?.c || 0;
    const ftsTxnCount = (db.prepare('SELECT COUNT(*) AS c FROM fts_transactions').get() as any)?.c || 0;
    if (txnCount > 0 && ftsTxnCount === 0) {
      db.exec(`INSERT INTO fts_transactions(fts_transactions) VALUES('rebuild');`);
    }
  } catch (err) {
    console.warn('[SearchService] ensureSearchIndexes warning:', err);
  }
}

export class SearchService {
  static searchItems(
    db: SQLiteConnection,
    params: { query: string; limit?: number; inStockOnly?: boolean }
  ): SearchItemResult[] {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(100, Number(params.limit || 25)));
    if (!raw) return [];

    const hasMrp = tableHasColumn(db, 'kb_items', 'item_mrp');
    const mrpExpr = hasMrp ? 'COALESCE(i.item_mrp, 0)' : '0';
    const stockFilter = params.inStockOnly ? 'AND COALESCE(i.item_stock_quantity, 0) > 0' : '';
    const seen = new Set<number>();
    const results: SearchItemResult[] = [];

    const mapRow = (r: any, rank: number): SearchItemResult => ({
      id: Number(r.item_id),
      name: String(r.item_name || ''),
      code: String(r.item_code || ''),
      hsn: String(r.item_hsn_sac_code || ''),
      mrp: Number(r.mrp || 0),
      salePrice: Number(r.item_sale_unit_price || 0),
      purchasePrice: Number(r.item_purchase_unit_price || 0),
      stockQty: Number(r.item_stock_quantity || 0),
      unit: String(r.unit_short_name || ''),
      taxRate: Number(r.tax_rate || 0),
      matchRank: rank,
    });

    const baseSelect = `
      SELECT i.item_id, i.item_name, i.item_code, i.item_hsn_sac_code,
             ${mrpExpr} AS mrp,
             COALESCE(i.item_sale_unit_price, 0) AS item_sale_unit_price,
             COALESCE(i.item_purchase_unit_price, 0) AS item_purchase_unit_price,
             COALESCE(i.item_stock_quantity, 0) AS item_stock_quantity,
             '' AS unit_short_name,
             0 AS tax_rate
      FROM kb_items i
    `;

    // 1. Exact barcode / item_code match (Rank 1)
    const exactRows = db
      .prepare(
        `${baseSelect} WHERE LOWER(TRIM(COALESCE(i.item_code, ''))) = LOWER(?) ${stockFilter} LIMIT ?`
      )
      .all(raw, limit) as any[];
    for (const r of exactRows) {
      if (!seen.has(r.item_id)) {
        seen.add(r.item_id);
        results.push(mapRow(r, 1));
      }
    }

    // 2. Prefix ("starts-with") item_name match (Rank 2)
    if (results.length < limit) {
      const prefixRows = db
        .prepare(
          `${baseSelect} WHERE LOWER(i.item_name) LIKE LOWER(?) ${stockFilter} ORDER BY LOWER(i.item_name) ASC LIMIT ?`
        )
        .all(`${raw}%`, limit) as any[];
      for (const r of prefixRows) {
        if (!seen.has(r.item_id) && results.length < limit) {
          seen.add(r.item_id);
          results.push(mapRow(r, 2));
        }
      }
    }

    // 3. FTS5 multi-word prefix MATCH ordered by bm25() (Rank 3)
    const ftsQuery = sanitizeFtsQuery(raw);
    if (ftsQuery && results.length < limit) {
      try {
        const ftsRows = db
          .prepare(
            `${baseSelect}
             INNER JOIN fts_items f ON f.rowid = i.item_id
             WHERE fts_items MATCH ? ${stockFilter}
             ORDER BY bm25(fts_items) ASC
             LIMIT ?`
          )
          .all(ftsQuery, limit) as any[];
        for (const r of ftsRows) {
          if (!seen.has(r.item_id) && results.length < limit) {
            seen.add(r.item_id);
            results.push(mapRow(r, 3));
          }
        }
      } catch {
        // Fallback to LIKE below if FTS index isn't initialized yet
      }
    }

    // 4. Safe LIKE substring fallback (Rank 4)
    if (results.length < 5 && results.length < limit) {
      const likePat = `%${raw}%`;
      const likeRows = db
        .prepare(
          `${baseSelect}
           WHERE (LOWER(i.item_name) LIKE LOWER(?) OR LOWER(COALESCE(i.item_code, '')) LIKE LOWER(?) OR LOWER(COALESCE(i.item_hsn_sac_code, '')) LIKE LOWER(?))
           ${stockFilter}
           LIMIT ?`
        )
        .all(likePat, likePat, likePat, limit) as any[];
      for (const r of likeRows) {
        if (!seen.has(r.item_id) && results.length < limit) {
          seen.add(r.item_id);
          results.push(mapRow(r, 4));
        }
      }
    }

    return results;
  }

  static searchParties(
    db: SQLiteConnection,
    params: { query: string; limit?: number; type?: number }
  ): SearchPartyResult[] {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(100, Number(params.limit || 25)));
    if (!raw) return [];

    const hasGst = tableHasColumn(db, 'kb_names', 'name_gstin_number');
    const gstExpr = hasGst ? "COALESCE(n.name_gstin_number, '')" : "''";
    const typeFilter = params.type ? `AND n.name_type = ${Number(params.type)}` : '';
    const seen = new Set<number>();
    const results: SearchPartyResult[] = [];

    const mapRow = (r: any, rank: number): SearchPartyResult => ({
      id: Number(r.name_id),
      name: String(r.full_name || ''),
      phone: String(r.phone_number || ''),
      email: String(r.email || ''),
      gstin: String(r.gstin || ''),
      balance: Number(r.amount || 0),
      type: Number(r.name_type || 1),
      matchRank: rank,
    });

    const baseSelect = `
      SELECT n.name_id, n.full_name, COALESCE(n.phone_number, '') AS phone_number,
             COALESCE(n.email, '') AS email, ${gstExpr} AS gstin,
             COALESCE(n.amount, 0) AS amount, COALESCE(n.name_type, 1) AS name_type
      FROM kb_names n
    `;

    // 1. Exact phone or GSTIN match
    const exactRows = db
      .prepare(
        `${baseSelect}
         WHERE (TRIM(COALESCE(n.phone_number, '')) = ? OR UPPER(TRIM(${gstExpr})) = UPPER(?))
         ${typeFilter} LIMIT ?`
      )
      .all(raw, raw, limit) as any[];
    for (const r of exactRows) {
      if (!seen.has(r.name_id)) {
        seen.add(r.name_id);
        results.push(mapRow(r, 1));
      }
    }

    // 2. Prefix name match
    if (results.length < limit) {
      const prefixRows = db
        .prepare(
          `${baseSelect} WHERE LOWER(n.full_name) LIKE LOWER(?) ${typeFilter} ORDER BY LOWER(n.full_name) ASC LIMIT ?`
        )
        .all(`${raw}%`, limit) as any[];
      for (const r of prefixRows) {
        if (!seen.has(r.name_id) && results.length < limit) {
          seen.add(r.name_id);
          results.push(mapRow(r, 2));
        }
      }
    }

    // 3. FTS5 MATCH + bm25()
    const ftsQuery = sanitizeFtsQuery(raw);
    if (ftsQuery && results.length < limit) {
      try {
        const ftsRows = db
          .prepare(
            `${baseSelect}
             INNER JOIN fts_names f ON f.rowid = n.name_id
             WHERE fts_names MATCH ? ${typeFilter}
             ORDER BY bm25(fts_names) ASC
             LIMIT ?`
          )
          .all(ftsQuery, limit) as any[];
        for (const r of ftsRows) {
          if (!seen.has(r.name_id) && results.length < limit) {
            seen.add(r.name_id);
            results.push(mapRow(r, 3));
          }
        }
      } catch {
        // fallback below
      }
    }

    // 4. LIKE fallback
    if (results.length < 5 && results.length < limit) {
      const pat = `%${raw}%`;
      const likeRows = db
        .prepare(
          `${baseSelect}
           WHERE (LOWER(n.full_name) LIKE LOWER(?) OR COALESCE(n.phone_number, '') LIKE ? OR LOWER(${gstExpr}) LIKE LOWER(?))
           ${typeFilter} LIMIT ?`
        )
        .all(pat, pat, pat, limit) as any[];
      for (const r of likeRows) {
        if (!seen.has(r.name_id) && results.length < limit) {
          seen.add(r.name_id);
          results.push(mapRow(r, 4));
        }
      }
    }

    return results;
  }

  static searchTransactions(
    db: SQLiteConnection,
    params: { query: string; limit?: number; txnType?: number }
  ): SearchTxnResult[] {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(100, Number(params.limit || 25)));
    if (!raw) return [];

    const typeFilter = params.txnType ? `AND t.txn_type = ${Number(params.txnType)}` : '';
    const seen = new Set<number>();
    const results: SearchTxnResult[] = [];

    const mapRow = (r: any, rank: number): SearchTxnResult => ({
      id: Number(r.txn_id),
      refNumber: String(r.txn_ref_number_char || ''),
      date: String(r.txn_date || ''),
      txnType: Number(r.txn_type || 0),
      totalAmount: Number(r.txn_total_amount ?? r.txn_cash_amount ?? 0),
      partyName: String(r.party_name || ''),
      description: String(r.txn_description || ''),
      matchRank: rank,
    });

    const baseSelect = `
      SELECT t.txn_id, t.txn_ref_number_char, t.txn_date, t.txn_type,
             COALESCE(t.txn_cash_amount, 0) AS txn_cash_amount,
             COALESCE(t.txn_description, '') AS txn_description,
             COALESCE(n.full_name, '') AS party_name
      FROM kb_transactions t
      LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
    `;

    // 1. Exact invoice ref match
    const exactRows = db
      .prepare(
        `${baseSelect} WHERE LOWER(TRIM(COALESCE(t.txn_ref_number_char, ''))) = LOWER(?) ${typeFilter} LIMIT ?`
      )
      .all(raw, limit) as any[];
    for (const r of exactRows) {
      if (!seen.has(r.txn_id)) {
        seen.add(r.txn_id);
        results.push(mapRow(r, 1));
      }
    }

    // 2. FTS5 MATCH on ref # / description
    const ftsQuery = sanitizeFtsQuery(raw);
    if (ftsQuery && results.length < limit) {
      try {
        const ftsRows = db
          .prepare(
            `${baseSelect}
             INNER JOIN fts_transactions f ON f.rowid = t.txn_id
             WHERE fts_transactions MATCH ? ${typeFilter}
             ORDER BY bm25(fts_transactions) ASC
             LIMIT ?`
          )
          .all(ftsQuery, limit) as any[];
        for (const r of ftsRows) {
          if (!seen.has(r.txn_id) && results.length < limit) {
            seen.add(r.txn_id);
            results.push(mapRow(r, 2));
          }
        }
      } catch {
        // fallback below
      }
    }

    return results;
  }

  static searchGlobal(
    db: SQLiteConnection,
    params: { query: string; limitPerGroup?: number }
  ) {
    const limit = Math.max(1, Math.min(20, Number(params.limitPerGroup || 8)));
    return {
      items: this.searchItems(db, { query: params.query, limit }),
      parties: this.searchParties(db, { query: params.query, limit }),
      transactions: this.searchTransactions(db, { query: params.query, limit }),
    };
  }
}
