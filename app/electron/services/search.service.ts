import type { SQLiteConnection } from '../db/connection';
import { SQL_TXN_TOTAL } from '../db/accounting-metrics';
import { normalizeTokens, scoreSearchMatch } from './search-tokenizer';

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
  categoryName?: string;
  matchRank: number;
}

export interface SearchPartyResult {
  id: number;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  address?: string;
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

export interface PagedSearchEnvelope<T> {
  items: T[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number;
}

const FTS_RESERVED_WORDS = new Set(['AND', 'OR', 'NOT', 'NEAR']);

/**
 * Safely sanitizes arbitrary user input into an FTS5 prefix query string.
 * Prevents syntax errors on quotes, punctuation (55*70MM, 15*12*1(60, # COUNTER SALE, A&B, C++), and reserved keywords (AND/OR/NOT).
 */
export function sanitizeFts5Query(raw: string): string | null {
  const tokens = normalizeTokens(raw)
    .map((t) => t.replace(/["'^*()[\]{}:~\\+-]/g, '').trim())
    .filter((t) => t.length > 0 && !FTS_RESERVED_WORDS.has(t.toUpperCase()));
  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' ');
}

export const sanitizeFtsQuery = sanitizeFts5Query;

function tableExists(db: SQLiteConnection, table: string): boolean {
  try {
    const row = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?")
      .get(table);
    return Boolean(row);
  } catch {
    return false;
  }
}

function tableHasColumn(db: SQLiteConnection, table: string, column: string): boolean {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    return cols.some((c) => c.name === column);
  } catch {
    return false;
  }
}

/** Fast bounded Levenshtein distance for lightweight typo tolerance ("britania" -> "Britannia"). */
function levenshtein(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  if (s === t) return 0;
  if (Math.abs(s.length - t.length) > 3) return 99;
  const dp: number[] = Array.from({ length: t.length + 1 }, (_, i) => i);
  for (let i = 1; i <= s.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const tmp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[t.length];
}

function isFuzzyWordMatch(query: string, targetName: string): boolean {
  const q = query.trim().toLowerCase();
  if (q.length < 4 || q.includes(' ')) return false;
  const maxDist = q.length >= 7 ? 2 : 1;
  const words = targetName.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  for (const w of words) {
    if (levenshtein(q, w) <= maxDist) return true;
    if (w.length > q.length && levenshtein(q, w.slice(0, q.length)) <= 1) return true;
  }
  return false;
}

/**
 * Idempotently ensures FTS5 virtual tables (fts_items, fts_names, fts_transactions)
 * and their AFTER INSERT / UPDATE / DELETE triggers exist and are populated.
 */
export function ensureSearchIndexes(db: SQLiteConnection): void {
  try {
    // 1. fts_items
    if (tableExists(db, 'kb_items')) {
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
      const hasItem = Boolean(db.prepare('SELECT 1 FROM kb_items LIMIT 1').get());
      const hasFtsItem = Boolean(db.prepare('SELECT 1 FROM fts_items LIMIT 1').get());
      if (hasItem && !hasFtsItem) {
        db.exec(`INSERT INTO fts_items(fts_items) VALUES('rebuild');`);
      }
    }

    // 2. fts_names (parties)
    if (tableExists(db, 'kb_names')) {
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
      const hasName = Boolean(db.prepare('SELECT 1 FROM kb_names LIMIT 1').get());
      const hasFtsName = Boolean(db.prepare('SELECT 1 FROM fts_names LIMIT 1').get());
      if (hasName && !hasFtsName) {
        db.exec(`INSERT INTO fts_names(fts_names) VALUES('rebuild');`);
      }
    }

    // 3. fts_transactions
    if (tableExists(db, 'kb_transactions')) {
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
      const hasTxn = Boolean(db.prepare('SELECT 1 FROM kb_transactions LIMIT 1').get());
      const hasFtsTxn = Boolean(db.prepare('SELECT 1 FROM fts_transactions LIMIT 1').get());
      if (hasTxn && !hasFtsTxn) {
        db.exec(`INSERT INTO fts_transactions(fts_transactions) VALUES('rebuild');`);
      }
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

    const hasMrp = tableHasColumn(db, 'kb_items', 'item_mrp');
    const hasActive = tableHasColumn(db, 'kb_items', 'item_is_active');
    const hasUnitId = tableHasColumn(db, 'kb_items', 'base_unit_id');
    const hasTaxId = tableHasColumn(db, 'kb_items', 'item_tax_id');
    const hasUnits = hasUnitId && (tableExists(db, 'kb_item_units') || tableExists(db, 'kb_units'));
    const unitTable = tableExists(db, 'kb_item_units') ? 'kb_item_units' : 'kb_units';
    const hasTax = hasTaxId && (tableExists(db, 'kb_tax_code') || tableExists(db, 'kb_tax_list'));
    const taxTable = tableExists(db, 'kb_tax_code') ? 'kb_tax_code' : 'kb_tax_list';
    const taxPk = taxTable === 'kb_tax_code' ? 'tax_code_id' : 'tax_id';
    const hasCatId = tableHasColumn(db, 'kb_items', 'category_id') || tableHasColumn(db, 'kb_items', 'item_category_id');
    const catFk = tableHasColumn(db, 'kb_items', 'category_id') ? 'category_id' : 'item_category_id';
    const hasCats = hasCatId && (tableExists(db, 'kb_item_categories') || tableExists(db, 'kb_categories'));
    const catTable = tableExists(db, 'kb_item_categories') ? 'kb_item_categories' : 'kb_categories';
    const taxRateCol = hasTax && tableHasColumn(db, taxTable, 'tax_rate') ? 'tax_rate' : 'tax_percent';

    const mrpExpr = hasMrp ? 'COALESCE(i.item_mrp, 0)' : '0';
    const unitExpr = hasUnits ? "COALESCE(u.unit_short_name, '')" : "''";
    const taxExpr = hasTax ? `COALESCE(tl.${taxRateCol}, 0)` : '0';
    const catExpr = hasCats ? "COALESCE(c.category_name, '')" : "''";

    const joins = [
      hasUnits ? `LEFT JOIN ${unitTable} u ON u.unit_id = i.base_unit_id` : '',
      hasTax ? `LEFT JOIN ${taxTable} tl ON tl.${taxPk} = i.item_tax_id` : '',
      hasCats ? `LEFT JOIN ${catTable} c ON c.category_id = i.${catFk}` : '',
    ]
      .filter(Boolean)
      .join(' ');

    const activeFilter = hasActive ? 'AND COALESCE(i.item_is_active, 1) != 0' : '';
    const stockFilter = params.inStockOnly ? 'AND COALESCE(i.item_stock_quantity, 0) > 0' : '';
    const baseFilters = `${activeFilter} ${stockFilter}`;

    const baseSelect = `
      SELECT i.item_id, i.item_name, i.item_code, i.item_hsn_sac_code,
             ${mrpExpr} AS mrp,
             COALESCE(i.item_sale_unit_price, 0) AS item_sale_unit_price,
             COALESCE(i.item_purchase_unit_price, 0) AS item_purchase_unit_price,
             COALESCE(i.item_stock_quantity, 0) AS item_stock_quantity,
             ${unitExpr} AS unit_short_name,
             ${taxExpr} AS tax_rate,
             ${catExpr} AS category_name
      FROM kb_items i
      ${joins}
    `;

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
      categoryName: r.category_name ? String(r.category_name) : undefined,
      matchRank: rank,
    });

    // Empty-focus UX: return Top N active items immediately
    if (!raw) {
      const topRows = db
        .prepare(`${baseSelect} WHERE 1=1 ${baseFilters} ORDER BY LOWER(i.item_name) ASC LIMIT ?`)
        .all(Math.min(limit, 20)) as any[];
      return topRows.map((r) => mapRow(r, 0));
    }

    const seen = new Set<number>();
    const results: SearchItemResult[] = [];

    // 1. Exact barcode / item_code match (Rank 1)
    const exactRows = db
      .prepare(
        `${baseSelect} WHERE LOWER(TRIM(COALESCE(i.item_code, ''))) = LOWER(?) ${baseFilters} LIMIT ?`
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
          `${baseSelect} WHERE LOWER(i.item_name) LIKE LOWER(?) ${baseFilters} ORDER BY LOWER(i.item_name) ASC LIMIT ?`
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
             WHERE fts_items MATCH ? ${baseFilters}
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

    // 4. Safe LIKE substring fallback + category (Rank 4)
    if (results.length < 5 && results.length < limit) {
      const likePat = `%${raw}%`;
      const catClause = hasCats ? "OR LOWER(COALESCE(c.category_name, '')) LIKE LOWER(?)" : '';
      const args: any[] = [likePat, likePat, likePat];
      if (hasCats) args.push(likePat);
      args.push(limit);

      const likeRows = db
        .prepare(
          `${baseSelect}
           WHERE (LOWER(i.item_name) LIKE LOWER(?) OR LOWER(COALESCE(i.item_code, '')) LIKE LOWER(?) OR LOWER(COALESCE(i.item_hsn_sac_code, '')) LIKE LOWER(?) ${catClause})
           ${baseFilters}
           LIMIT ?`
        )
        .all(...args) as any[];
      for (const r of likeRows) {
        if (!seen.has(r.item_id) && results.length < limit) {
          seen.add(r.item_id);
          results.push(mapRow(r, 4));
        }
      }
    }

    // Re-rank candidates using the shared 6-tier retail tokenizer scorer (rank BEFORE limit)
    // Ensures "g l", "g&l", "g &", "gl", "gl 80", "15 g" always rank G & L first even in 5k+ item catalogs
    const allPoolRows = db
      .prepare(`${baseSelect} WHERE 1=1 ${baseFilters}`)
      .all() as any[];
    for (const r of allPoolRows) {
      if (seen.has(r.item_id)) continue;
      const sc = scoreSearchMatch(
        {
          name: String(r.item_name || ''),
          code: String(r.item_code || ''),
          hsn: String(r.item_hsn_sac_code || ''),
          category: String(r.category_name || ''),
          extra: String(r.mrp || ''),
        },
        raw
      );
      if (sc > 0) {
        seen.add(r.item_id);
        results.push({ ...mapRow(r, 1), matchRank: sc });
      }
    }

    // Re-score every collected hit with the exact same 6-tier scorer for consistent ordering
    const rescored = results.map((item) => ({
      item,
      score: scoreSearchMatch(
        {
          name: item.name,
          code: item.code,
          hsn: item.hsn,
          category: item.categoryName,
          extra: String(item.mrp || ''),
        },
        raw
      ),
    }));
    rescored.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    return rescored
      .filter((x) => x.score > 0)
      .slice(0, limit)
      .map((x, idx) => ({ ...x.item, matchRank: idx + 1 }));
  }

  static searchParties(
    db: SQLiteConnection,
    params: { query: string; limit?: number; type?: number }
  ): SearchPartyResult[] {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(100, Number(params.limit || 25)));

    const hasGst = tableHasColumn(db, 'kb_names', 'name_gstin_number');
    const hasAddr = tableHasColumn(db, 'kb_names', 'address');
    const hasState = tableHasColumn(db, 'kb_names', 'name_state');
    const hasPin = tableHasColumn(db, 'kb_names', 'pincode');
    const hasActive = tableHasColumn(db, 'kb_names', 'name_is_active');

    const gstExpr = hasGst ? "COALESCE(n.name_gstin_number, '')" : "''";
    const addrExpr = hasAddr ? "COALESCE(n.address, '')" : "''";
    const stateExpr = hasState ? "COALESCE(n.name_state, '')" : "''";
    const pinExpr = hasPin ? "COALESCE(n.pincode, '')" : "''";

    const activeFilter = hasActive ? 'AND COALESCE(n.name_is_active, 1) != 0' : '';
    const expenseExcludeFilter = 'AND COALESCE(n.name_type, 1) != 4';
    const typeFilter = params.type ? `AND n.name_type = ${Number(params.type)}` : '';
    const baseFilters = `${activeFilter} ${expenseExcludeFilter} ${typeFilter}`;

    const baseSelect = `
      SELECT n.name_id, n.full_name, COALESCE(n.phone_number, '') AS phone_number,
             COALESCE(n.email, '') AS email, ${gstExpr} AS gstin,
             ${addrExpr} AS address,
             COALESCE(n.amount, 0) AS amount, COALESCE(n.name_type, 1) AS name_type
      FROM kb_names n
    `;

    const mapRow = (r: any, rank: number): SearchPartyResult => ({
      id: Number(r.name_id),
      name: String(r.full_name || ''),
      phone: String(r.phone_number || ''),
      email: String(r.email || ''),
      gstin: String(r.gstin || ''),
      address: r.address ? String(r.address) : undefined,
      balance: Number(r.amount || 0),
      type: Number(r.name_type || 1),
      matchRank: rank,
    });

    // Empty-focus UX: return Top N active parties immediately
    if (!raw) {
      const topRows = db
        .prepare(`${baseSelect} WHERE 1=1 ${baseFilters} ORDER BY LOWER(n.full_name) ASC LIMIT ?`)
        .all(Math.min(limit, 20)) as any[];
      return topRows.map((r) => mapRow(r, 0));
    }

    const seen = new Set<number>();
    const results: SearchPartyResult[] = [];

    // 1. Exact phone or GSTIN match
    const exactRows = db
      .prepare(
        `${baseSelect}
         WHERE (TRIM(COALESCE(n.phone_number, '')) = ? OR UPPER(TRIM(${gstExpr})) = UPPER(?))
         ${baseFilters} LIMIT ?`
      )
      .all(raw, raw, limit) as any[];
    for (const r of exactRows) {
      if (!seen.has(r.name_id)) {
        seen.add(r.name_id);
        results.push(mapRow(r, 1));
      }
    }

    // 2. Prefix name OR phone-tail match (4+ digits like "3210")
    const isPhoneTail = /^\d{4,}$/.test(raw);
    if (results.length < limit) {
      const prefixRows = db
        .prepare(
          `${baseSelect}
           WHERE (LOWER(n.full_name) LIKE LOWER(?) ${isPhoneTail ? "OR COALESCE(n.phone_number, '') LIKE ?" : ''})
           ${baseFilters} ORDER BY LOWER(n.full_name) ASC LIMIT ?`
        )
        .all(...(isPhoneTail ? [`${raw}%`, `%${raw}`, limit] : [`${raw}%`, limit])) as any[];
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
             WHERE fts_names MATCH ? ${baseFilters}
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

    // 4. LIKE fallback across name, phone, address, state, pincode, GSTIN
    if (results.length < 5 && results.length < limit) {
      const pat = `%${raw}%`;
      const likeRows = db
        .prepare(
          `${baseSelect}
           WHERE (
             LOWER(n.full_name) LIKE LOWER(?)
             OR COALESCE(n.phone_number, '') LIKE ?
             OR LOWER(${gstExpr}) LIKE LOWER(?)
             OR LOWER(${addrExpr}) LIKE LOWER(?)
             OR LOWER(${stateExpr}) LIKE LOWER(?)
             OR LOWER(${pinExpr}) LIKE LOWER(?)
           )
           ${baseFilters} LIMIT ?`
        )
        .all(pat, pat, pat, pat, pat, pat, limit) as any[];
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
      totalAmount: Number(r.txn_total_amount ?? 0),
      partyName: String(r.party_name || ''),
      description: String(r.txn_description || ''),
      matchRank: rank,
    });

    const hasTotalCol = tableHasColumn(db, 'kb_transactions', 'txn_total_amount');
    const totalExpr = hasTotalCol
      ? SQL_TXN_TOTAL('t')
      : '(COALESCE(t.txn_cash_amount, 0) + COALESCE(t.txn_balance_amount, 0))';

    const baseSelect = `
      SELECT t.txn_id, t.txn_ref_number_char, t.txn_date, t.txn_type,
             ${totalExpr} AS txn_total_amount,
             COALESCE(t.txn_description, '') AS txn_description,
             COALESCE(n.full_name, '') AS party_name
      FROM kb_transactions t
      LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
    `;

    // 1. Exact invoice ref match OR numeric suffix ("42" -> "INV-2026-0042")
    const isNumericSuffix = /^\d{1,8}$/.test(raw);
    const exactRows = db
      .prepare(
        `${baseSelect}
         WHERE (LOWER(TRIM(COALESCE(t.txn_ref_number_char, ''))) = LOWER(?)
                ${isNumericSuffix ? "OR COALESCE(t.txn_ref_number_char, '') LIKE ?" : ''})
         ${typeFilter}
         ORDER BY t.txn_date DESC
         LIMIT ?`
      )
      .all(...(isNumericSuffix ? [raw, `%${raw}`, limit] : [raw, limit])) as any[];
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

    // 3. Fallback LIKE on party name, party phone, ref #, description, and exact/partial amount
    if (results.length < 5 && results.length < limit) {
      const pat = `%${raw}%`;
      const likeRows = db
        .prepare(
          `${baseSelect}
           WHERE (
             LOWER(COALESCE(n.full_name, '')) LIKE LOWER(?)
             OR COALESCE(n.phone_number, '') LIKE ?
             OR LOWER(COALESCE(t.txn_ref_number_char, '')) LIKE LOWER(?)
             OR LOWER(COALESCE(t.txn_description, '')) LIKE LOWER(?)
             OR CAST(ROUND(${totalExpr}, 2) AS TEXT) LIKE ?
           )
           ${typeFilter}
           ORDER BY t.txn_date DESC
           LIMIT ?`
        )
        .all(pat, pat, pat, pat, pat, limit) as any[];
      for (const r of likeRows) {
        if (!seen.has(r.txn_id) && results.length < limit) {
          seen.add(r.txn_id);
          results.push(mapRow(r, 3));
        }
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

  /**
   * True paginated item browse/search with zero-query index fast path, sanitized FTS5,
   * 4-tier ranking, PK deduplication, and lightweight list projection (zero BLOBs).
   */
  static searchItemsPaged(
    db: SQLiteConnection,
    params: { query?: string; offset?: number; limit?: number; inStockOnly?: boolean; categoryId?: number }
  ): PagedSearchEnvelope<SearchItemResult> {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(50000, Number(params.limit || 80)));
    const offset = Math.max(0, Number(params.offset || 0));

    const hasMrp = tableHasColumn(db, 'kb_items', 'item_mrp');
    const hasActive = tableHasColumn(db, 'kb_items', 'item_is_active');
    const hasUnitId = tableHasColumn(db, 'kb_items', 'base_unit_id');
    const hasUnits = hasUnitId && (tableExists(db, 'kb_item_units') || tableExists(db, 'kb_units'));
    const unitTable = tableExists(db, 'kb_item_units') ? 'kb_item_units' : 'kb_units';
    const hasTaxId = tableHasColumn(db, 'kb_items', 'item_tax_id');
    const hasTax = hasTaxId && (tableExists(db, 'kb_tax_code') || tableExists(db, 'kb_tax_list'));
    const taxTable = tableExists(db, 'kb_tax_code') ? 'kb_tax_code' : 'kb_tax_list';
    const taxPk = taxTable === 'kb_tax_code' ? 'tax_code_id' : 'tax_id';
    const taxRateCol = hasTax && tableHasColumn(db, taxTable, 'tax_rate') ? 'tax_rate' : 'tax_percent';

    const whereParts: string[] = [];
    const whereArgs: any[] = [];
    if (hasActive) whereParts.push('COALESCE(i.item_is_active, 1) != 0');
    if (params.inStockOnly) whereParts.push('COALESCE(i.item_stock_quantity, 0) > 0');
    if (params.categoryId && params.categoryId > 0) {
      const catFk = tableHasColumn(db, 'kb_items', 'category_id') ? 'category_id' : 'item_category_id';
      whereParts.push(`i.${catFk} = ?`);
      whereArgs.push(params.categoryId);
    }
    const baseWhere = whereParts.length ? whereParts.join(' AND ') : '1=1';

    const mrpExpr = hasMrp ? 'COALESCE(i.item_mrp, 0)' : '0';
    const unitExpr = hasUnits ? "COALESCE(u.unit_short_name, '')" : "''";
    const taxExpr = hasTax ? `COALESCE(tl.${taxRateCol}, 0)` : '0';
    const joins = [
      hasUnits ? `LEFT JOIN ${unitTable} u ON u.unit_id = i.base_unit_id` : '',
      hasTax ? `LEFT JOIN ${taxTable} tl ON tl.${taxPk} = i.item_tax_id` : '',
    ]
      .filter(Boolean)
      .join(' ');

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

    // Zero-query covering-index fast path
    if (!raw) {
      const countRow = db
        .prepare(`SELECT COUNT(*) AS c FROM kb_items i WHERE ${baseWhere}`)
        .get(...whereArgs) as { c: number };
      const totalCount = Number(countRow?.c || 0);
      const rows = db
        .prepare(
          `SELECT i.item_id, i.item_name, i.item_code, i.item_hsn_sac_code,
                  ${mrpExpr} AS mrp,
                  COALESCE(i.item_sale_unit_price, 0) AS item_sale_unit_price,
                  COALESCE(i.item_purchase_unit_price, 0) AS item_purchase_unit_price,
                  COALESCE(i.item_stock_quantity, 0) AS item_stock_quantity,
                  ${unitExpr} AS unit_short_name,
                  ${taxExpr} AS tax_rate
           FROM kb_items i
           ${joins}
           WHERE ${baseWhere}
           ORDER BY LOWER(i.item_name) ASC, i.item_id ASC
           LIMIT ? OFFSET ?`
        )
        .all(...whereArgs, limit, offset) as any[];
      const items = rows.map((r) => mapRow(r, 0));
      const nextOffset = offset + items.length;
      return { items, totalCount, hasMore: nextOffset < totalCount, nextOffset };
    }

    // Ranked query path (Exact code/barcode -> Prefix -> FTS5 -> Substring LIKE)
    const ftsQuery = sanitizeFts5Query(raw);
    const hasFts = Boolean(ftsQuery) && tableExists(db, 'fts_items');
    const pat = `%${raw}%`;
    const prefixPat = `${raw}%`;
    const seen = new Set<number>();
    const combined: SearchItemResult[] = [];

    const addRows = (rows: any[], rank: number) => {
      for (const r of rows) {
        const id = Number(r.item_id);
        if (!seen.has(id)) {
          seen.add(id);
          combined.push(mapRow(r, rank));
        }
      }
    };

    const maxCollect = offset + limit + 1;
    const selectHead = `
      SELECT i.item_id, i.item_name, i.item_code, i.item_hsn_sac_code,
             ${mrpExpr} AS mrp,
             COALESCE(i.item_sale_unit_price, 0) AS item_sale_unit_price,
             COALESCE(i.item_purchase_unit_price, 0) AS item_purchase_unit_price,
             COALESCE(i.item_stock_quantity, 0) AS item_stock_quantity,
             ${unitExpr} AS unit_short_name,
             ${taxExpr} AS tax_rate
      FROM kb_items i
      ${joins}
    `;

    addRows(
      db
        .prepare(`${selectHead} WHERE ${baseWhere} AND LOWER(TRIM(COALESCE(i.item_code, ''))) = LOWER(?) LIMIT ?`)
        .all(...whereArgs, raw, maxCollect) as any[],
      1
    );
    if (combined.length < maxCollect) {
      addRows(
        db
          .prepare(`${selectHead} WHERE ${baseWhere} AND LOWER(i.item_name) LIKE LOWER(?) ORDER BY LOWER(i.item_name) ASC, i.item_id ASC LIMIT ?`)
          .all(...whereArgs, prefixPat, maxCollect) as any[],
        2
      );
    }
    if (hasFts && ftsQuery && combined.length < maxCollect) {
      try {
        addRows(
          db
            .prepare(
              `${selectHead.replace('FROM kb_items i', 'FROM kb_items i INNER JOIN fts_items f ON f.rowid = i.item_id')}
               WHERE ${baseWhere} AND fts_items MATCH ?
               ORDER BY bm25(fts_items) ASC, i.item_id ASC
               LIMIT ?`
            )
            .all(...whereArgs, ftsQuery, maxCollect) as any[],
          3
        );
      } catch {
        // graceful fallback to LIKE below
      }
    }
    if (combined.length < maxCollect) {
      addRows(
        db
          .prepare(
            `${selectHead}
             WHERE ${baseWhere} AND (
               LOWER(i.item_name) LIKE LOWER(?)
               OR LOWER(COALESCE(i.item_code, '')) LIKE LOWER(?)
               OR LOWER(COALESCE(i.item_hsn_sac_code, '')) LIKE LOWER(?)
             )
             ORDER BY LOWER(i.item_name) ASC, i.item_id ASC
             LIMIT ?`
          )
          .all(...whereArgs, pat, pat, pat, maxCollect) as any[],
        4
      );
    }

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS c FROM kb_items i
         WHERE ${baseWhere} AND (
           LOWER(i.item_name) LIKE LOWER(?)
           OR LOWER(COALESCE(i.item_code, '')) LIKE LOWER(?)
           OR LOWER(COALESCE(i.item_hsn_sac_code, '')) LIKE LOWER(?)
         )`
      )
      .get(...whereArgs, pat, pat, pat) as { c: number };
    const totalCount = Math.max(combined.length, Number(totalRow?.c || 0));
    const items = combined.slice(offset, offset + limit);
    const nextOffset = offset + items.length;
    return { items, totalCount, hasMore: nextOffset < totalCount || combined.length > offset + limit, nextOffset };
  }

  /**
   * True paginated party browse/search strictly excluding expense heads (`name_type = 4`).
   */
  static searchPartiesPaged(
    db: SQLiteConnection,
    params: { query?: string; offset?: number; limit?: number }
  ): PagedSearchEnvelope<SearchPartyResult> {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(50000, Number(params.limit || 80)));
    const offset = Math.max(0, Number(params.offset || 0));

    const hasActive = tableHasColumn(db, 'kb_names', 'name_is_active');
    const hasGstin = tableHasColumn(db, 'kb_names', 'name_gstin_number');
    const hasAmount = tableHasColumn(db, 'kb_names', 'amount');
    const hasType = tableHasColumn(db, 'kb_names', 'name_type');

    const whereParts: string[] = [];
    if (hasActive) whereParts.push('COALESCE(n.name_is_active, 1) = 1');
    if (hasType) whereParts.push('COALESCE(n.name_type, 1) != 4');
    whereParts.push("LOWER(TRIM(COALESCE(n.full_name, ''))) != 'cash sale'");
    const baseWhere = whereParts.length ? whereParts.join(' AND ') : '1=1';

    const gstExpr = hasGstin ? "COALESCE(n.name_gstin_number, '')" : "''";
    const balExpr = hasAmount ? 'COALESCE(n.amount, 0)' : '0';
    const typeExpr = hasType ? 'COALESCE(n.name_type, 1)' : '1';

    const mapRow = (r: any, rank: number): SearchPartyResult => ({
      id: Number(r.name_id),
      name: String(r.full_name || ''),
      phone: String(r.phone_number || ''),
      email: String(r.email || ''),
      gstin: String(r.gstin || ''),
      balance: Number(r.balance || 0),
      type: Number(r.name_type || 1),
      matchRank: rank,
    });

    if (!raw) {
      const totalRow = db.prepare(`SELECT COUNT(*) AS c FROM kb_names n WHERE ${baseWhere}`).get() as { c: number };
      const totalCount = Number(totalRow?.c || 0);
      const rows = db
        .prepare(
          `SELECT n.name_id, n.full_name, COALESCE(n.phone_number, '') AS phone_number,
                  COALESCE(n.email, '') AS email, ${gstExpr} AS gstin,
                  ${balExpr} AS balance, ${typeExpr} AS name_type
           FROM kb_names n
           WHERE ${baseWhere}
           ORDER BY LOWER(n.full_name) ASC, n.name_id ASC
           LIMIT ? OFFSET ?`
        )
        .all(limit, offset) as any[];
      const items = rows.map((r) => mapRow(r, 0));
      const nextOffset = offset + items.length;
      return { items, totalCount, hasMore: nextOffset < totalCount, nextOffset };
    }

    const pat = `%${raw}%`;
    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS c FROM kb_names n
         WHERE ${baseWhere} AND (
           LOWER(COALESCE(n.full_name, '')) LIKE LOWER(?)
           OR COALESCE(n.phone_number, '') LIKE ?
           ${hasGstin ? 'OR LOWER(COALESCE(n.name_gstin_number, \'\')) LIKE LOWER(?)' : ''}
         )`
      )
      .get(...(hasGstin ? [pat, pat, pat] : [pat, pat])) as { c: number };
    const totalCount = Number(totalRow?.c || 0);
    const rows = db
      .prepare(
        `SELECT n.name_id, n.full_name, COALESCE(n.phone_number, '') AS phone_number,
                COALESCE(n.email, '') AS email, ${gstExpr} AS gstin,
                ${balExpr} AS balance, ${typeExpr} AS name_type
         FROM kb_names n
         WHERE ${baseWhere} AND (
           LOWER(COALESCE(n.full_name, '')) LIKE LOWER(?)
           OR COALESCE(n.phone_number, '') LIKE ?
           ${hasGstin ? 'OR LOWER(COALESCE(n.name_gstin_number, \'\')) LIKE LOWER(?)' : ''}
         )
         ORDER BY
           CASE
             WHEN COALESCE(n.phone_number, '') = ? ${hasGstin ? 'OR LOWER(COALESCE(n.name_gstin_number, \'\')) = LOWER(?)' : ''} THEN 1
             WHEN LOWER(COALESCE(n.full_name, '')) LIKE LOWER(?) THEN 2
             ELSE 3
           END ASC,
           LOWER(n.full_name) ASC,
           n.name_id ASC
         LIMIT ? OFFSET ?`
      )
      .all(
        ...(hasGstin
          ? [pat, pat, pat, raw, raw, `${raw}%`, limit, offset]
          : [pat, pat, raw, `${raw}%`, limit, offset])
      ) as any[];
    const items = rows.map((r, i) => mapRow(r, i < 1 ? 1 : 2));
    const nextOffset = offset + items.length;
    return { items, totalCount, hasMore: nextOffset < totalCount, nextOffset };
  }

  /**
   * True paginated transaction browse/search using canonical `SQL_TXN_TOTAL('t')`.
   */
  static searchTransactionsPaged(
    db: SQLiteConnection,
    params: { query?: string; txnTypes?: number[]; offset?: number; limit?: number }
  ): PagedSearchEnvelope<SearchTxnResult> {
    const raw = String(params.query || '').trim();
    const limit = Math.max(1, Math.min(50000, Number(params.limit || 80)));
    const offset = Math.max(0, Number(params.offset || 0));
    const hasDeleted = tableHasColumn(db, 'kb_transactions', 'is_deleted');
    const totalExpr = SQL_TXN_TOTAL('t');

    const whereParts: string[] = [];
    const whereArgs: any[] = [];
    if (hasDeleted) whereParts.push('COALESCE(t.is_deleted, 0) = 0');
    if (Array.isArray(params.txnTypes) && params.txnTypes.length > 0) {
      whereParts.push(`t.txn_type IN (${params.txnTypes.map(() => '?').join(',')})`);
      whereArgs.push(...params.txnTypes);
    }
    if (raw) {
      const pat = `%${raw}%`;
      whereParts.push(
        `(LOWER(COALESCE(t.txn_ref_number_char, '')) LIKE LOWER(?) OR LOWER(COALESCE(n.full_name, '')) LIKE LOWER(?) OR LOWER(COALESCE(t.txn_description, '')) LIKE LOWER(?))`
      );
      whereArgs.push(pat, pat, pat);
    }
    const whereSql = whereParts.length ? whereParts.join(' AND ') : '1=1';

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS c FROM kb_transactions t LEFT JOIN kb_names n ON n.name_id = t.txn_name_id WHERE ${whereSql}`
      )
      .get(...whereArgs) as { c: number };
    const totalCount = Number(totalRow?.c || 0);
    const rows = db
      .prepare(
        `SELECT t.txn_id, t.txn_ref_number_char, t.txn_date, t.txn_type,
                ${totalExpr} AS total_amount,
                COALESCE(n.full_name, '') AS party_name,
                COALESCE(t.txn_description, '') AS txn_description
         FROM kb_transactions t
         LEFT JOIN kb_names n ON n.name_id = t.txn_name_id
         WHERE ${whereSql}
         ORDER BY t.txn_date DESC, t.txn_id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...whereArgs, limit, offset) as any[];

    const items: SearchTxnResult[] = rows.map((r) => ({
      id: Number(r.txn_id),
      refNumber: String(r.txn_ref_number_char || ''),
      date: String(r.txn_date || ''),
      txnType: Number(r.txn_type || 0),
      totalAmount: Number(r.total_amount || 0),
      partyName: String(r.party_name || ''),
      description: String(r.txn_description || ''),
      matchRank: raw ? 2 : 0,
    }));
    const nextOffset = offset + items.length;
    return { items, totalCount, hasMore: nextOffset < totalCount, nextOffset };
  }
}
