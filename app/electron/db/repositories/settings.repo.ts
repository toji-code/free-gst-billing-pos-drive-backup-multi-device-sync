import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { DocumentPrefixConfig, SettingsMap } from '../../../src/types/settings';
import { ActivityLoggerService } from '../../services/activity-logger.service';

export function computeActiveFinancialYearBounds(
  startMonth: number = 4,
  startDay: number = 1,
  refDate: Date = new Date()
): { fyStartYear: number; fyEndYear: number; startDate: string; endDate: string; label: string } {
  const m = Math.max(1, Math.min(12, Math.floor(Number(startMonth) || 4)));
  const rawDay = Math.max(1, Math.min(31, Math.floor(Number(startDay) || 1)));
  const clampDay = (yr: number, mo: number) => {
    const maxDay = new Date(yr, mo, 0).getDate();
    return Math.min(rawDay, maxDay);
  };
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const refY = refDate.getFullYear();
  const refM = refDate.getMonth() + 1;
  const refD = refDate.getDate();
  const thisYearStartDay = clampDay(refY, m);
  const fyStartYear = refM > m || (refM === m && refD >= thisYearStartDay) ? refY : refY - 1;

  const startObj = new Date(fyStartYear, m - 1, clampDay(fyStartYear, m));
  const nextStartObj = new Date(fyStartYear + 1, m - 1, clampDay(fyStartYear + 1, m));
  const endObj = new Date(nextStartObj.getFullYear(), nextStartObj.getMonth(), nextStartObj.getDate() - 1);
  const fyEndYear = endObj.getFullYear();
  const label =
    fyStartYear === fyEndYear
      ? `FY ${fyStartYear}`
      : `FY ${fyStartYear}-${String(fyEndYear).slice(-2)}`;

  return {
    fyStartYear,
    fyEndYear,
    startDate: fmt(startObj),
    endDate: fmt(endObj),
    label,
  };
}

export const STANDARD_DOCUMENT_PREFIX_DEFS: Array<{
  voucher_type: number;
  label: string;
  default_prefix: string;
  setting_key: string;
}> = [
  { voucher_type: 1, label: 'Sale Invoice', default_prefix: 'INV-', setting_key: 'prefix_sale' },
  { voucher_type: 101, label: 'POS Receipt', default_prefix: 'POS-', setting_key: 'prefix_pos' },
  { voucher_type: 27, label: 'Estimate / Quotation', default_prefix: 'EST-', setting_key: 'prefix_quotation' },
  { voucher_type: 83, label: 'Proforma Invoice', default_prefix: 'PI-', setting_key: 'prefix_proforma' },
  { voucher_type: 24, label: 'Sale Order', default_prefix: 'SO-', setting_key: 'prefix_sale_order' },
  { voucher_type: 30, label: 'Delivery Challan', default_prefix: 'DC-', setting_key: 'prefix_delivery_challan' },
  { voucher_type: 21, label: 'Credit Note (Sale Return)', default_prefix: 'CN-', setting_key: 'prefix_credit_note' },
  { voucher_type: 3, label: 'Payment-In', default_prefix: 'RCPT-', setting_key: 'prefix_receipt' },
  { voucher_type: 2, label: 'Purchase Bill', default_prefix: 'PB-', setting_key: 'prefix_purchase' },
  { voucher_type: 28, label: 'Purchase Order', default_prefix: 'PO-', setting_key: 'prefix_purchase_order' },
  { voucher_type: 23, label: 'Debit Note (Purchase Return)', default_prefix: 'DN-', setting_key: 'prefix_debit_note' },
  { voucher_type: 4, label: 'Payment-Out', default_prefix: 'PAY-', setting_key: 'prefix_payment_out' },
  { voucher_type: 7, label: 'Expense', default_prefix: 'EXP-', setting_key: 'prefix_expense' },
  { voucher_type: 66, label: 'Stock Transfer', default_prefix: 'TRF-', setting_key: 'prefix_stock_transfer' },
];

export class SettingsRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  public getAll(): SettingsMap {
    const db = this.getConn();
    // Exclude multi-MB base64 media/print blobs from bulk IPC payloads; fetch them lazily via get(key).
    const rows = db
      .prepare(
        `SELECT setting_key, setting_value
         FROM kb_settings
         WHERE setting_key NOT IN ('company_logo_data_url', 'company_signature_data_url', 'print_config_v2')
           AND COALESCE(LENGTH(setting_value), 0) <= 65536`
      )
      .all() as Array<{
      setting_key: string;
      setting_value: string;
    }>;
    const map: SettingsMap = {};
    for (const r of rows) {
      map[r.setting_key] = r.setting_value ?? '';
    }
    return map;
  }

  public get(key: string, defaultValue: string = ''): string {
    const db = this.getConn();
    const row = db
      .prepare('SELECT setting_value FROM kb_settings WHERE setting_key = ?')
      .get(key) as { setting_value: string } | undefined;
    return row ? (row.setting_value ?? defaultValue) : defaultValue;
  }

  public set(key: string, value: string): void {
    const db = this.getConn();
    db.prepare(`
      INSERT INTO kb_settings (setting_key, setting_value)
      VALUES (?, ?)
      ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
    `).run(key, value);
  }

  public setMany(entries: Record<string, string>): number {
    const db = this.getConn();
    const pairs = Object.entries(entries || {});
    if (pairs.length === 0) return 0;

    db.transaction(() => {
      const stmt = db.prepare(`
        INSERT INTO kb_settings (setting_key, setting_value)
        VALUES (?, ?)
        ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
      `);
      for (const [k, v] of pairs) {
        if (!k) continue;
        stmt.run(k, String(v ?? ''));
      }
    });

    return pairs.length;
  }

  public listPrefixes(): DocumentPrefixConfig[] {
    const db = this.getConn();
    const existing = db
      .prepare('SELECT prefix_id, voucher_type, prefix_val, sequence_num FROM kb_prefix')
      .all() as Array<{
      prefix_id: number;
      voucher_type: number;
      prefix_val: string;
      sequence_num: number;
    }>;

    const byType = new Map(existing.map((r) => [Number(r.voucher_type), r]));
    const out: DocumentPrefixConfig[] = [];

    for (const def of STANDARD_DOCUMENT_PREFIX_DEFS) {
      let row = byType.get(def.voucher_type);
      if (!row) {
        db.prepare(
          'INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (?, ?, 1)'
        ).run(def.voucher_type, def.default_prefix);
        row = {
          prefix_id: 0,
          voucher_type: def.voucher_type,
          prefix_val: def.default_prefix,
          sequence_num: 1,
        };
      }
      out.push({
        voucher_type: def.voucher_type,
        label: def.label,
        prefix_val: row.prefix_val ?? def.default_prefix,
        sequence_num: Math.max(1, Number(row.sequence_num || 1)),
        setting_key: def.setting_key,
      });
    }

    return out;
  }

  public updatePrefix(
    voucherType: number,
    prefixVal: string,
    sequenceNum?: number
  ): DocumentPrefixConfig[] {
    const db = this.getConn();
    const cleanPrefix = String(prefixVal ?? '').slice(0, 16);
    const existing = db
      .prepare('SELECT prefix_id, sequence_num FROM kb_prefix WHERE voucher_type = ?')
      .get(voucherType) as { prefix_id: number; sequence_num: number } | undefined;

    const nextSeq =
      sequenceNum !== undefined && Number.isFinite(sequenceNum) && sequenceNum >= 1
        ? Math.floor(sequenceNum)
        : Number(existing?.sequence_num || 1);

    if (existing) {
      db.prepare('UPDATE kb_prefix SET prefix_val = ?, sequence_num = ? WHERE voucher_type = ?').run(
        cleanPrefix,
        nextSeq,
        voucherType
      );
    } else {
      db.prepare('INSERT INTO kb_prefix (voucher_type, prefix_val, sequence_num) VALUES (?, ?, ?)').run(
        voucherType,
        cleanPrefix,
        nextSeq
      );
    }

    const def = STANDARD_DOCUMENT_PREFIX_DEFS.find((d) => d.voucher_type === voucherType);
    if (def) {
      this.set(def.setting_key, cleanPrefix);
    }

    try {
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Settings',
          description: `Updated ${def?.label || `Voucher #${voucherType}`} prefix to "${cleanPrefix}" (next seq: ${nextSeq})`,
          entityType: 'prefix',
          entityId: voucherType,
        },
        db
      );
    } catch {
      // Ignore if logging unavailable in standalone test
    }

    return this.listPrefixes();
  }

  public getLockBeforeDate(): string {
    const val = this.get('acc_lock_before_date', '').trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : '';
  }

  public assertDateNotLocked(txnDate: string): void {
    if (this.get('fiscal_year_archive_readonly', '') === '1') {
      throw new Error(
        'This archived fiscal year is read-only. Switch to your active live fiscal year to create or edit vouchers.'
      );
    }
    const lockBefore = this.getLockBeforeDate();
    if (!lockBefore || !txnDate) return;
    const normalized = String(txnDate).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(normalized) && normalized <= lockBefore) {
      throw new Error(
        `Accounting period is locked through ${lockBefore}. Cannot post or modify vouchers dated ${normalized}.`
      );
    }
  }

  public getCount(): number {
    const db = this.getConn();
    const row = db.prepare('SELECT COUNT(*) AS total FROM kb_settings').get() as { total?: number };
    return row?.total || 0;
  }
}
