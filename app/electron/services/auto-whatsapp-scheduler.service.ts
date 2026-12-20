import { getDatabaseConnection } from '../db/connection';
import { sanitizePhoneForWhatsApp } from '../db/repositories/marketing.repo';
import { WhatsAppService } from './whatsapp.service';
import type { MarketingMessageType } from '../../src/types/marketing';
import {
  AUTO_WHATSAPP_SENT_LOG_KEY,
  AUTO_WHATSAPP_SETTINGS_KEY,
  AutoWhatsAppScopeKey,
  parseAutoWhatsAppRules,
} from '../../src/utils/auto-whatsapp-rules';

const CHECK_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const STARTUP_DELAY_MS = 30 * 1000; // 30 seconds after DB load
const MAX_SENT_LOG_ENTRIES = 5000;

interface ScopeQueryConfig {
  txnTypes: number[];
  unpaidOnly?: boolean;
  label: string;
}

const SCOPE_CONFIG: Record<AutoWhatsAppScopeKey, ScopeQueryConfig> = {
  reminders: { txnTypes: [1, 101], unpaidOnly: true, label: 'Payment Reminder' },
  broadcast_invoices: { txnTypes: [1, 101], unpaidOnly: true, label: 'Sale Invoice' },
  broadcast_estimates: { txnTypes: [27], label: 'Estimate / Quotation' },
  broadcast_payments: { txnTypes: [3, 4], label: 'Payment Receipt' },
  sales_invoices: { txnTypes: [1], unpaidOnly: true, label: 'Sale Invoice' },
  pos_bills: { txnTypes: [101], label: 'POS Bill' },
  estimates: { txnTypes: [27], label: 'Estimate / Quotation' },
  sale_orders: { txnTypes: [24], label: 'Sale Order' },
  delivery_challans: { txnTypes: [30], label: 'Delivery Challan' },
  credit_notes: { txnTypes: [21], label: 'Credit Note' },
  payment_in_receipts: { txnTypes: [3], label: 'Payment-In Receipt' },
  payment_out_receipts: { txnTypes: [4], label: 'Payment-Out Voucher' },
};

function readSetting(key: string): string | null {
  try {
    const conn = getDatabaseConnection();
    const row = conn
      .prepare('SELECT setting_value FROM kb_settings WHERE setting_key = ? LIMIT 1')
      .get(key) as { setting_value?: string } | undefined;
    return row?.setting_value ?? null;
  } catch {
    return null;
  }
}

function writeSetting(key: string, value: string): void {
  try {
    const conn = getDatabaseConnection();
    conn
      .prepare(
        `INSERT INTO kb_settings (setting_key, setting_value)
         VALUES (?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
      )
      .run(key, value);
  } catch {
    // non-fatal
  }
}

function loadSentLog(): Set<string> {
  const raw = readSetting(AUTO_WHATSAPP_SENT_LOG_KEY);
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveSentLog(set: Set<string>): void {
  const arr = Array.from(set);
  const trimmed = arr.length > MAX_SENT_LOG_ENTRIES ? arr.slice(arr.length - MAX_SENT_LOG_ENTRIES) : arr;
  writeSetting(AUTO_WHATSAPP_SENT_LOG_KEY, JSON.stringify(trimmed));
}

export class AutoWhatsAppSchedulerService {
  private static timer: ReturnType<typeof setInterval> | null = null;
  private static startupTimer: ReturnType<typeof setTimeout> | null = null;
  private static isRunning = false;

  public static start(): void {
    if (this.timer || this.startupTimer) return;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.runTick();
      this.timer = setInterval(() => {
        void this.runTick();
      }, CHECK_INTERVAL_MS);
    }, STARTUP_DELAY_MS);
  }

  public static stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public static async runTick(): Promise<{ checked: number; sent: number; skipped: number }> {
    if (this.isRunning) return { checked: 0, sent: 0, skipped: 0 };
    this.isRunning = true;

    let checked = 0;
    let sent = 0;
    let skipped = 0;

    try {
      const rules = parseAutoWhatsAppRules(readSetting(AUTO_WHATSAPP_SETTINGS_KEY));
      const enabledEntries = (Object.entries(rules) as Array<[AutoWhatsAppScopeKey, typeof rules[AutoWhatsAppScopeKey]]>).filter(
        ([scopeKey, rule]) => rule?.enabled === true && Boolean(SCOPE_CONFIG[scopeKey])
      );

      // Fast exit when all toggles are OFF (default state)
      if (enabledEntries.length === 0) {
        return { checked: 0, sent: 0, skipped: 0 };
      }

      // Check WhatsApp connection state safely before dispatching anything
      const waStatus = WhatsAppService.getStatus();
      if (waStatus.status !== 'CONNECTED') {
        console.log(`[AutoWhatsAppScheduler] Skipped tick: WhatsApp is ${waStatus.status || 'DISCONNECTED'}`);
        return { checked: enabledEntries.length, sent: 0, skipped: enabledEntries.length };
      }

      const conn = getDatabaseConnection();
      const sentLog = loadSentLog();
      let sentLogDirty = false;
      let rulesDirty = false;
      const nowIso = new Date().toISOString();

      for (const [scopeKey, rule] of enabledEntries) {
        if (!rule) continue;
        const cfg = SCOPE_CONFIG[scopeKey];
        const delayDays = Math.max(1, Number(rule.delayDays) || 7);
        const cutoff = new Date(Date.now() - delayDays * 24 * 60 * 60 * 1000);
        const cutoffYmd = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;

        const placeholders = cfg.txnTypes.map(() => '?').join(',');
        const unpaidClause = cfg.unpaidOnly ? 'AND COALESCE(t.txn_balance_amount, 0) > 0.01 AND COALESCE(t.txn_status, 0) IN (1, 2)' : '';

        const rows = conn
          .prepare(
            `SELECT t.txn_id, t.txn_name_id, t.txn_ref_number_char, t.txn_date, t.txn_total_amount, t.txn_balance_amount,
                    n.full_name AS party_name, n.phone_number AS phone
             FROM kb_transactions t
             LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
             WHERE COALESCE(t.is_deleted, 0) = 0
               AND COALESCE(t.txn_status, 0) != 4
               AND t.txn_type IN (${placeholders})
               ${unpaidClause}
               AND SUBSTR(t.txn_date, 1, 10) <= ?
             ORDER BY t.txn_date ASC, t.txn_id ASC
             LIMIT 25`
          )
          .all(...cfg.txnTypes, cutoffYmd) as Array<{
          txn_id: number;
          txn_name_id?: number | null;
          txn_ref_number_char?: string;
          txn_date?: string;
          txn_total_amount?: number;
          txn_balance_amount?: number;
          party_name?: string;
          phone?: string;
        }>;

        for (const row of rows) {
          checked++;
          const dedupeKey = `${scopeKey}:${row.txn_id}`;
          if (sentLog.has(dedupeKey)) {
            skipped++;
            continue;
          }

          const cleanPhone = sanitizePhoneForWhatsApp(String(row.phone || ''));
          if (!cleanPhone || cleanPhone.length < 10) {
            skipped++;
            continue;
          }

          const refNo = row.txn_ref_number_char || String(row.txn_id);
          const partyName = row.party_name || 'Customer';
          const amt = Number(cfg.unpaidOnly ? row.txn_balance_amount : row.txn_total_amount) || 0;
          const message = `Hello ${partyName}, this is an automated ${cfg.label} for #${refNo} dated ${String(row.txn_date || '').slice(0, 10)} (Amount: ₹${amt.toFixed(2)}). Thank you for your business.`;

          try {
            const messageType: MarketingMessageType =
              scopeKey === 'reminders'
                ? 'PAYMENT_REMINDER'
                : scopeKey === 'payment_in_receipts' || scopeKey === 'payment_out_receipts' || scopeKey === 'broadcast_payments'
                ? 'PAYMENT_RECEIPT'
                : 'INVOICE_PDF';
            const sendRes = await WhatsAppService.sendMessage({
              partyId: row.txn_name_id ?? null,
              partyName,
              phoneNumber: cleanPhone,
              message,
              messageType,
              refNumber: refNo,
            });
            if (sendRes?.success) {
              sentLog.add(dedupeKey);
              sentLogDirty = true;
              sent++;
            } else {
              skipped++;
            }
          } catch {
            skipped++;
          }
        }

        rule.lastRunAt = nowIso;
        rulesDirty = true;
      }

      if (sentLogDirty) saveSentLog(sentLog);
      if (rulesDirty) writeSetting(AUTO_WHATSAPP_SETTINGS_KEY, JSON.stringify(rules));
    } catch (err) {
      console.error('[AutoWhatsAppScheduler] Tick error:', err);
    } finally {
      this.isRunning = false;
    }

    return { checked, sent, skipped };
  }
}
