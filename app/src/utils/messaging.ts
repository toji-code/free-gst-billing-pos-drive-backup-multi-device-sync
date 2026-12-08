import { useAppSettingsStore } from '../store/settings.store';
import { formatCurrency } from './currency';
import { formatDisplayDate } from './date';
import { SettingsMap } from '../types/settings';

export type MessageTemplateKey =
  | 'msg_tpl_sale'
  | 'msg_tpl_payment_in'
  | 'msg_tpl_estimate'
  | 'msg_tpl_reminder';

export type MessageTriggerKey =
  | 'msg_trigger_sale_invoice'
  | 'msg_trigger_pos_receipt'
  | 'msg_trigger_payment_in'
  | 'msg_trigger_payment_out'
  | 'msg_trigger_sale_order'
  | 'msg_trigger_challan'
  | 'msg_trigger_overdue_reminder';

const DEFAULT_TEMPLATES: Record<MessageTemplateKey, string> = {
  msg_tpl_sale:
    'Hello {{party_name}}, thank you for shopping at {{company_name}}. Invoice #{{invoice_no}} dated {{date}} for {{amount}} is ready. Balance due: {{balance_due}}.',
  msg_tpl_payment_in:
    'Dear {{party_name}}, we received your payment of {{amount}} against Receipt #{{invoice_no}} on {{date}}. Thank you — {{company_name}}.',
  msg_tpl_estimate:
    'Hello {{party_name}}, please find Estimate #{{invoice_no}} dated {{date}} for {{amount}} from {{company_name}}.',
  msg_tpl_reminder:
    'Friendly reminder from {{company_name}}: {{balance_due}} is overdue for {{party_name}}. Please pay via UPI {{upi_id}}.',
};

export function getPreferredMsgChannel(settingsInput?: SettingsMap): 'whatsapp' | 'email' {
  const s = settingsInput ?? useAppSettingsStore.getState().settings;
  return s.msg_preferred_channel === 'email' ? 'email' : 'whatsapp';
}

export function shouldAutoAttachPdf(settingsInput?: SettingsMap): boolean {
  const s = settingsInput ?? useAppSettingsStore.getState().settings;
  return s.msg_auto_attach_pdf !== '0';
}

export function shouldAutoTriggerTxnMessage(
  triggerKey: MessageTriggerKey,
  settingsInput?: SettingsMap
): boolean {
  const s = settingsInput ?? useAppSettingsStore.getState().settings;
  if (s.txn_msg_master_enabled !== '1') return false;
  const val = s[triggerKey];
  if (val === '1') return true;
  if (val === '0') return false;
  // Default enabled triggers match MessageSettingsTab UI defaults
  return (
    triggerKey === 'msg_trigger_sale_invoice' ||
    triggerKey === 'msg_trigger_payment_in' ||
    triggerKey === 'msg_trigger_sale_order' ||
    triggerKey === 'msg_trigger_challan' ||
    triggerKey === 'msg_trigger_overdue_reminder'
  );
}

export function renderTxnMessageTemplate(
  templateKey: MessageTemplateKey,
  vars: {
    partyName?: string | null;
    invoiceNo?: string | null;
    date?: string | null;
    amount?: number | null;
    balanceDue?: number | null;
    upiId?: string | null;
    companyName?: string | null;
  },
  settingsInput?: SettingsMap
): string {
  const s = settingsInput ?? useAppSettingsStore.getState().settings;
  const rawTpl = String(s[templateKey] || '').trim() || DEFAULT_TEMPLATES[templateKey];
  const amtFormatted = formatCurrency(vars.amount ?? 0, { settings: s });
  const balFormatted = formatCurrency(vars.balanceDue ?? 0, { settings: s });
  const dateFormatted = formatDisplayDate(vars.date, vars.date || '-');

  return rawTpl
    .replace(/\{\{?\s*party_name\s*\}?\}/gi, vars.partyName || 'Customer')
    .replace(/\{\{?\s*invoice_no\s*\}?\}/gi, vars.invoiceNo || '')
    .replace(/\{\{?\s*date\s*\}?\}/gi, dateFormatted)
    .replace(/\{\{?\s*amount\s*\}?\}/gi, amtFormatted)
    .replace(/\{\{?\s*balance_due\s*\}?\}/gi, balFormatted)
    .replace(/\{\{?\s*upi_id\s*\}?\}/gi, vars.upiId || '')
    .replace(/\{\{?\s*company_name\s*\}?\}/gi, vars.companyName || 'Our Company');
}
