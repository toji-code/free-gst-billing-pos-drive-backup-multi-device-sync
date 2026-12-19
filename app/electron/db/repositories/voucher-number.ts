import { SQLiteConnection } from '../connection';

const DEFAULT_PREFIX_BY_TYPE: Record<number, string> = {
  1: 'INV-',
  2: 'PB-',
  3: 'CN-',
  4: 'DN-',
  5: 'RCPT-',
  6: 'PAY-',
  7: 'EXP-',
  8: 'SO-',
  9: 'PO-',
  10: 'EST-',
  11: 'DC-',
  12: 'PRO-',
};

function parseTrailingSequence(ref: string): { prefix: string; seq: number; pad: number } | null {
  const trimmed = String(ref || '').trim();
  if (!trimmed) return null;
  const m = trimmed.match(/^(.*?)(\d+)$/);
  if (!m) return null;
  return {
    prefix: m[1],
    seq: Number(m[2]) || 0,
    pad: m[2].length,
  };
}

export interface VoucherSeriesInfo {
  firmId: number;
  txnType: number;
  activePrefix: string;
  maxSeq: number;
  padLen: number;
  latestRef: string;
  nextSequenceNum: number;
}

/**
 * Inspects kb_transactions for (firmId, txnType) and returns the active prefix,
 * highest trailing numeric sequence, and recommended next sequence_num.
 */
export function getVoucherSeriesFromTransactions(
  conn: SQLiteConnection,
  txnType: number,
  firmId = 1
): VoucherSeriesInfo | null {
  const latestRow = conn
    .prepare(
      `SELECT txn_ref_number_char FROM kb_transactions
       WHERE COALESCE(txn_firm_id, 1) = ?
         AND txn_type = ?
         AND COALESCE(is_deleted, 0) = 0
         AND TRIM(COALESCE(txn_ref_number_char, '')) != ''
       ORDER BY txn_date DESC, txn_id DESC
       LIMIT 1`
    )
    .get(firmId, txnType) as { txn_ref_number_char?: string } | undefined;

  const rows = conn
    .prepare(
      `SELECT txn_ref_number_char FROM kb_transactions
       WHERE COALESCE(txn_firm_id, 1) = ?
         AND txn_type = ?
         AND COALESCE(is_deleted, 0) = 0
         AND TRIM(COALESCE(txn_ref_number_char, '')) != ''`
    )
    .all(firmId, txnType) as Array<{ txn_ref_number_char?: string }>;

  if (rows.length === 0) return null;

  const latestRef = String(latestRow?.txn_ref_number_char || '').trim();
  const parsedLatest = parseTrailingSequence(latestRef);
  const activePrefix = parsedLatest ? parsedLatest.prefix : '';
  const activePrefixLower = activePrefix.toLowerCase();

  let maxForPrefix = 0;
  let padForPrefix = 0;
  let globalMax = 0;
  let globalPad = 0;
  let globalPrefix = '';

  for (const r of rows) {
    const parsed = parseTrailingSequence(String(r.txn_ref_number_char || ''));
    if (!parsed) continue;
    if (parsed.seq > globalMax) {
      globalMax = parsed.seq;
      globalPad = parsed.pad;
      globalPrefix = parsed.prefix;
    }
    if (parsedLatest && parsed.prefix.toLowerCase() === activePrefixLower) {
      if (parsed.seq >= maxForPrefix) {
        maxForPrefix = parsed.seq;
        padForPrefix = Math.max(padForPrefix, parsed.pad);
      }
    }
  }

  if (maxForPrefix === 0 && globalMax === 0) return null;

  const chosenPrefix = maxForPrefix > 0 ? activePrefix : globalPrefix;
  const chosenMax = maxForPrefix > 0 ? maxForPrefix : globalMax;
  const chosenPad = maxForPrefix > 0 ? padForPrefix : globalPad;

  return {
    firmId,
    txnType,
    activePrefix: chosenPrefix,
    maxSeq: chosenMax,
    padLen: chosenPad,
    latestRef,
    nextSequenceNum: chosenMax + 1,
  };
}

/**
 * Resyncs kb_prefix (and kb_firms voucher counters) from actual kb_transactions rows
 * so post-import numbering continues seamlessly from the highest imported bill number.
 */
export function resyncVoucherSequencesFromTransactions(
  conn: SQLiteConnection,
  firmId?: number
): VoucherSeriesInfo[] {
  const results: VoucherSeriesInfo[] = [];
  const pairs = firmId
    ? (conn
        .prepare(
          `SELECT DISTINCT COALESCE(txn_firm_id, 1) AS firm_id, txn_type
           FROM kb_transactions
           WHERE COALESCE(txn_firm_id, 1) = ? AND COALESCE(is_deleted, 0) = 0
           ORDER BY txn_type ASC`
        )
        .all(firmId) as Array<{ firm_id: number; txn_type: number }>)
    : (conn
        .prepare(
          `SELECT DISTINCT COALESCE(txn_firm_id, 1) AS firm_id, txn_type
           FROM kb_transactions
           WHERE COALESCE(is_deleted, 0) = 0
           ORDER BY firm_id ASC, txn_type ASC`
        )
        .all() as Array<{ firm_id: number; txn_type: number }>);

  for (const pair of pairs) {
    const info = getVoucherSeriesFromTransactions(conn, Number(pair.txn_type), Number(pair.firm_id));
    if (!info) continue;

    const existing = conn
      .prepare('SELECT prefix_id, prefix_val, sequence_num FROM kb_prefix WHERE voucher_type = ? LIMIT 1')
      .get(info.txnType) as { prefix_id: number; prefix_val?: string; sequence_num?: number } | undefined;

    if (existing) {
      const nextSeq = Math.max(Number(existing.sequence_num || 1), info.nextSequenceNum);
      conn
        .prepare('UPDATE kb_prefix SET prefix_val = ?, sequence_num = ? WHERE prefix_id = ?')
        .run(info.activePrefix, nextSeq, existing.prefix_id);
      info.nextSequenceNum = nextSeq;
    } else {
      conn
        .prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (?, ?, ?)')
        .run(info.txnType, info.activePrefix, info.nextSequenceNum);
    }

    // Also update kb_firms counters for Sales (1)
    if (info.txnType === 1) {
      try {
        conn
          .prepare(
            `UPDATE kb_firms
             SET firm_invoice_prefix = ?,
                 firm_invoice_number = CASE WHEN COALESCE(firm_invoice_number, 0) < ? THEN ? ELSE firm_invoice_number END
             WHERE firm_id = ?`
          )
          .run(info.activePrefix, info.maxSeq, info.maxSeq, info.firmId);
      } catch {
        // non-fatal if kb_firms row absent
      }
    }

    results.push(info);
  }

  return results;
}

/**
 * Self-heals stale kb_prefix rows when generating or previewing the next voucher number.
 * Ensures already-imported databases automatically continue their sequence without re-importing.
 */
export function ensureVoucherSequenceCurrent(
  conn: SQLiteConnection,
  txnType: number,
  firmId = 1,
  defaultPrefix?: string
): { prefix_val: string; sequence_num: number; padLen: number } {
  const existing = conn
    .prepare('SELECT prefix_id, prefix_val, sequence_num FROM kb_prefix WHERE voucher_type = ? LIMIT 1')
    .get(txnType) as { prefix_id: number; prefix_val?: string; sequence_num?: number } | undefined;

  const series = getVoucherSeriesFromTransactions(conn, txnType, firmId);

  if (series) {
    if (!existing) {
      conn
        .prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (?, ?, ?)')
        .run(txnType, series.activePrefix, series.nextSequenceNum);
      return {
        prefix_val: series.activePrefix,
        sequence_num: series.nextSequenceNum,
        padLen: series.padLen,
      };
    }

    const currentSeq = Number(existing.sequence_num || 1);
    const needsHeal = currentSeq <= series.maxSeq;
    if (needsHeal) {
      const nextPrefix = currentSeq <= 1 ? series.activePrefix : (existing.prefix_val ?? series.activePrefix);
      conn
        .prepare('UPDATE kb_prefix SET prefix_val = ?, sequence_num = ? WHERE prefix_id = ?')
        .run(nextPrefix, series.nextSequenceNum, existing.prefix_id);
      return {
        prefix_val: nextPrefix,
        sequence_num: series.nextSequenceNum,
        padLen: series.padLen,
      };
    }

    return {
      prefix_val: existing.prefix_val ?? '',
      sequence_num: currentSeq,
      padLen: series.padLen,
    };
  }

  if (existing) {
    return {
      prefix_val: existing.prefix_val ?? '',
      sequence_num: Number(existing.sequence_num || 1),
      padLen: 0,
    };
  }

  const fallbackPrefix = defaultPrefix !== undefined ? defaultPrefix : (DEFAULT_PREFIX_BY_TYPE[txnType] ?? '');
  conn
    .prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (?, ?, 1)')
    .run(txnType, fallbackPrefix);
  return {
    prefix_val: fallbackPrefix,
    sequence_num: 1,
    padLen: 0,
  };
}

/**
 * Ensures a voucher/invoice number is strictly unique for `(txn_firm_id, txn_type)`.
 * On any collision (e.g. concurrent offline counters), advances cleanly to `MAX + 1`.
 */
export function resolveUniqueVoucherNumber(
  conn: SQLiteConnection,
  params: {
    firmId?: number | null;
    txnType: number;
    candidateRef?: string | null;
    prefixVal?: string;
    padLength?: number;
    excludeTxnId?: number | null;
    syncPrefixSequence?: boolean;
  }
): { refNumber: string; collided: boolean; usedSeq: number } {
  const firmId = Number(params.firmId || 1) || 1;
  const txnType = Number(params.txnType || 1);
  const candidate = String(params.candidateRef || '').trim();
  const excludeId = params.excludeTxnId ? Number(params.excludeTxnId) : null;

  const hasCollision = (ref: string): boolean => {
    if (!ref) return true;
    const row = excludeId
      ? conn
          .prepare(
            `SELECT txn_id FROM kb_transactions
             WHERE COALESCE(txn_firm_id, 1) = ? AND txn_type = ?
               AND UPPER(TRIM(txn_ref_number_char)) = UPPER(TRIM(?))
               AND COALESCE(is_deleted, 0) = 0 AND txn_id != ?
             LIMIT 1`
          )
          .get(firmId, txnType, ref, excludeId)
      : conn
          .prepare(
            `SELECT txn_id FROM kb_transactions
             WHERE COALESCE(txn_firm_id, 1) = ? AND txn_type = ?
               AND UPPER(TRIM(txn_ref_number_char)) = UPPER(TRIM(?))
               AND COALESCE(is_deleted, 0) = 0
             LIMIT 1`
          )
          .get(firmId, txnType, ref);
    return Boolean(row);
  };

  if (candidate && !hasCollision(candidate)) {
    const parsed = parseTrailingSequence(candidate);
    return { refNumber: candidate, collided: false, usedSeq: parsed?.seq || 0 };
  }

  const prefixRow = conn
    .prepare('SELECT prefix_val, sequence_num FROM kb_prefix WHERE voucher_type = ? LIMIT 1')
    .get(txnType) as { prefix_val?: string; sequence_num?: number } | undefined;

  const parsedCandidate = parseTrailingSequence(candidate);
  const effectivePrefix =
    parsedCandidate?.prefix ??
    (params.prefixVal !== undefined ? params.prefixVal : prefixRow?.prefix_val) ??
    DEFAULT_PREFIX_BY_TYPE[txnType] ??
    'DOC-';
  const padLen = Math.max(0, params.padLength ?? parsedCandidate?.pad ?? 5);

  const existingRows = conn
    .prepare(
      `SELECT txn_ref_number_char FROM kb_transactions
       WHERE COALESCE(txn_firm_id, 1) = ? AND txn_type = ? AND COALESCE(is_deleted, 0) = 0`
    )
    .all(firmId, txnType) as Array<{ txn_ref_number_char?: string }>;

  let maxSeq = Math.max(0, Number(prefixRow?.sequence_num || 1) - 1, parsedCandidate?.seq || 0);
  for (const r of existingRows) {
    const parsed = parseTrailingSequence(String(r.txn_ref_number_char || ''));
    if (parsed && parsed.seq > maxSeq) {
      maxSeq = parsed.seq;
    }
  }

  let nextSeq = maxSeq + 1;
  const formatSeq = (n: number) => (padLen > 0 ? String(n).padStart(padLen, '0') : String(n));
  let uniqueRef = `${effectivePrefix}${formatSeq(nextSeq)}`;
  while (hasCollision(uniqueRef)) {
    nextSeq += 1;
    uniqueRef = `${effectivePrefix}${formatSeq(nextSeq)}`;
  }

  if (params.syncPrefixSequence !== false && prefixRow) {
    const targetNextSeq = nextSeq + 1;
    if (targetNextSeq > Number(prefixRow.sequence_num || 1)) {
      conn
        .prepare('UPDATE kb_prefix SET sequence_num = ? WHERE voucher_type = ?')
        .run(targetNextSeq, txnType);
    }
  }

  return {
    refNumber: uniqueRef,
    collided: Boolean(candidate),
    usedSeq: nextSeq,
  };
}
