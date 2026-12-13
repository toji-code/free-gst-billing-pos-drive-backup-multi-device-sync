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
  const m = String(ref || '').trim().match(/^(.*?)(\d+)$/);
  if (!m) return null;
  return {
    prefix: m[1],
    seq: Number(m[2]) || 0,
    pad: m[2].length,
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
  const padLen = Math.max(4, params.padLength ?? parsedCandidate?.pad ?? 5);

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
  let uniqueRef = `${effectivePrefix}${String(nextSeq).padStart(padLen, '0')}`;
  while (hasCollision(uniqueRef)) {
    nextSeq += 1;
    uniqueRef = `${effectivePrefix}${String(nextSeq).padStart(padLen, '0')}`;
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
