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
export const AUTO_WHATSAPP_VISIBILITY_KEY = 'auto_whatsapp_visibility_json';

export const AUTO_WHATSAPP_SCOPE_META: Array<{ key: AutoWhatsAppScopeKey; label: string; group: string }> = [
  { key: 'reminders', label: 'Payment Reminders', group: 'Marketing / Broadcast' },
  { key: 'broadcast_invoices', label: 'Broadcast Invoices & POS Bills', group: 'Marketing / Broadcast' },
  { key: 'broadcast_estimates', label: 'Broadcast Estimates & Quotations', group: 'Marketing / Broadcast' },
  { key: 'broadcast_payments', label: 'Broadcast Payment Receipts', group: 'Marketing / Broadcast' },
  { key: 'sales_invoices', label: 'Sale Invoices', group: 'Sale' },
  { key: 'pos_bills', label: 'POS Bills', group: 'Sale' },
  { key: 'estimates', label: 'Estimates / Quotations', group: 'Sale' },
  { key: 'sale_orders', label: 'Sale Orders', group: 'Sale' },
  { key: 'delivery_challans', label: 'Delivery Challans', group: 'Sale' },
  { key: 'credit_notes', label: 'Credit Notes (Sale Return)', group: 'Sale' },
  { key: 'payment_in_receipts', label: 'Payment-In Receipts', group: 'Sale' },
  { key: 'payment_out_receipts', label: 'Payment-Out Vouchers', group: 'Purchase' },
];

export interface AutoWhatsAppVisibility {
  masterVisible: boolean;
  scopes: Partial<Record<AutoWhatsAppScopeKey, boolean>>;
}

export function parseAutoWhatsAppVisibility(rawJson?: string | null): AutoWhatsAppVisibility {
  const defaults: AutoWhatsAppVisibility = { masterVisible: true, scopes: {} };
  if (!rawJson || typeof rawJson !== 'string') return defaults;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;
    const masterVisible = parsed.masterVisible !== false;
    const scopes: Partial<Record<AutoWhatsAppScopeKey, boolean>> = {};
    if (parsed.scopes && typeof parsed.scopes === 'object') {
      for (const [k, v] of Object.entries(parsed.scopes)) {
        scopes[k as AutoWhatsAppScopeKey] = v !== false;
      }
    }
    return { masterVisible, scopes };
  } catch {
    return defaults;
  }
}

export function isAutoWhatsAppScopeVisible(
  visibility: AutoWhatsAppVisibility,
  scopeKey: AutoWhatsAppScopeKey
): boolean {
  if (!visibility.masterVisible) return false;
  return visibility.scopes[scopeKey] !== false;
}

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
