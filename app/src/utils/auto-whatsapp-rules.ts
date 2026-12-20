export const AUTO_WHATSAPP_DELAY_OPTIONS = [3, 7, 10, 15, 30, 60, 90] as const;

export type AutoWhatsAppDelayDays = (typeof AUTO_WHATSAPP_DELAY_OPTIONS)[number];

export type AutoWhatsAppScopeKey =
  | 'reminders'
  | 'broadcast_invoices'
  | 'broadcast_estimates'
  | 'broadcast_payments'
  | 'sales_invoices'
  | 'pos_bills'
  | 'estimates'
  | 'sale_orders'
  | 'delivery_challans'
  | 'credit_notes'
  | 'payment_in_receipts'
  | 'payment_out_receipts';

export interface AutoWhatsAppRule {
  enabled: boolean;
  delayDays: AutoWhatsAppDelayDays;
  lastRunAt?: string | null;
}

export type AutoWhatsAppRulesMap = Partial<Record<AutoWhatsAppScopeKey, AutoWhatsAppRule>>;

export const AUTO_WHATSAPP_SETTINGS_KEY = 'auto_whatsapp_rules_json';
export const AUTO_WHATSAPP_SENT_LOG_KEY = 'auto_whatsapp_sent_log_json';

export const DEFAULT_AUTO_WHATSAPP_RULE: AutoWhatsAppRule = {
  enabled: false,
  delayDays: 7,
  lastRunAt: null,
};

export function normalizeDelayDays(val: unknown): AutoWhatsAppDelayDays {
  const num = Number(val);
  return (AUTO_WHATSAPP_DELAY_OPTIONS as readonly number[]).includes(num)
    ? (num as AutoWhatsAppDelayDays)
    : 7;
}

export function parseAutoWhatsAppRules(rawJson?: string | null): AutoWhatsAppRulesMap {
  if (!rawJson || typeof rawJson !== 'string') return {};
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: AutoWhatsAppRulesMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const r = val as Record<string, unknown>;
      out[key as AutoWhatsAppScopeKey] = {
        enabled: r.enabled === true,
        delayDays: normalizeDelayDays(r.delayDays),
        lastRunAt: typeof r.lastRunAt === 'string' ? r.lastRunAt : null,
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function getRuleForScope(
  rules: AutoWhatsAppRulesMap,
  scopeKey: AutoWhatsAppScopeKey
): AutoWhatsAppRule {
  const existing = rules[scopeKey];
  if (!existing) return { ...DEFAULT_AUTO_WHATSAPP_RULE };
  return {
    enabled: existing.enabled === true,
    delayDays: normalizeDelayDays(existing.delayDays),
    lastRunAt: existing.lastRunAt ?? null,
  };
}
