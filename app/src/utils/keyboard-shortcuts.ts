import { AppRoute } from '../types/route';

export interface CustomShortcutBinding {
  id: string;
  actionId: string;
  combo: string; // e.g. "Alt+Q", "Ctrl+Shift+S", "F4"
  label?: string;
  enabled: boolean;
}

export interface ShortcutActionOption {
  id: string;
  label: string;
  category: 'Transactions' | 'Navigation' | 'Utilities';
  defaultCombo?: string;
  route?: AppRoute;
}

export const CUSTOMIZABLE_SHORTCUT_ACTIONS: ShortcutActionOption[] = [
  { id: 'new_sale_invoice', label: 'New Sale Invoice', category: 'Transactions', defaultCombo: 'Alt+S', route: 'sales-invoices' },
  { id: 'open_pos', label: 'Open High-Speed Counter POS', category: 'Transactions', defaultCombo: 'Alt+Z', route: 'pos' },
  { id: 'new_purchase_bill', label: 'New Purchase Bill', category: 'Transactions', defaultCombo: 'Alt+P', route: 'purchase-bills' },
  { id: 'new_estimate', label: 'New Estimate / Quotation', category: 'Transactions', defaultCombo: 'Alt+M', route: 'sales-estimates' },
  { id: 'new_proforma', label: 'New Proforma Invoice', category: 'Transactions', defaultCombo: 'Alt+F', route: 'sales-proforma' },
  { id: 'new_sale_order', label: 'New Sale Order', category: 'Transactions', defaultCombo: 'Alt+G', route: 'sales-orders' },
  { id: 'new_delivery_challan', label: 'New Delivery Challan', category: 'Transactions', defaultCombo: 'Alt+D', route: 'sales-challans' },
  { id: 'new_sale_return', label: 'New Sale Return / Credit Note', category: 'Transactions', defaultCombo: 'Alt+R', route: 'sales-returns' },
  { id: 'new_payment_in', label: 'Record Payment-In Receipt', category: 'Transactions', defaultCombo: 'Alt+I', route: 'sales-payment-in' },
  { id: 'new_payment_out', label: 'Record Payment-Out Voucher', category: 'Transactions', defaultCombo: 'Alt+O', route: 'purchase-payment-out' },
  { id: 'new_expense', label: 'Record Business Expense', category: 'Transactions', defaultCombo: 'Alt+E', route: 'purchase-expenses' },
  { id: 'new_party', label: 'Add New Party / Customer', category: 'Transactions', defaultCombo: 'Alt+N', route: 'parties' },
  { id: 'new_item', label: 'Add New Item / Product', category: 'Transactions', defaultCombo: 'Alt+A', route: 'items' },
  { id: 'nav_dashboard', label: 'Go to Home Dashboard', category: 'Navigation', defaultCombo: 'Shift+H', route: 'dashboard' },
  { id: 'nav_sales', label: 'Go to Sale Invoices', category: 'Navigation', defaultCombo: 'Shift+S', route: 'sales-invoices' },
  { id: 'nav_sale_orders', label: 'Go to Sale Orders', category: 'Navigation', route: 'sales-orders' },
  { id: 'nav_purchases', label: 'Go to Purchase Bills', category: 'Navigation', defaultCombo: 'Shift+U', route: 'purchase-bills' },
  { id: 'nav_parties', label: 'Go to Parties Directory', category: 'Navigation', defaultCombo: 'Shift+P', route: 'parties' },
  { id: 'nav_items', label: 'Go to Items & Inventory', category: 'Navigation', defaultCombo: 'Shift+I', route: 'items' },
  { id: 'nav_accounting', label: 'Go to Accounting & Day Book', category: 'Navigation', defaultCombo: 'Shift+C', route: 'accounting' },
  { id: 'nav_reports', label: 'Go to Reports & GST Suite', category: 'Navigation', defaultCombo: 'Shift+R', route: 'reports' },
  { id: 'nav_banking', label: 'Go to Bank & Cash', category: 'Navigation', defaultCombo: 'Shift+B', route: 'banking-banks' },
  { id: 'nav_online_store', label: 'Go to Online Store', category: 'Navigation', route: 'online-store-orders' },
  { id: 'nav_whatsapp', label: 'Go to WhatsApp Connect', category: 'Navigation', route: 'marketing-whatsapp' },
  { id: 'nav_settings', label: 'Open Settings', category: 'Navigation', defaultCombo: 'Shift+!', route: 'settings' },
  { id: 'global_search', label: 'Open Global Command Search', category: 'Utilities', defaultCombo: 'Ctrl+K' },
  { id: 'lock_screen', label: 'Lock Terminal Now', category: 'Utilities' },
];

const IGNORED_MODIFIER_KEYS = new Set(['control', 'alt', 'shift', 'meta', 'os']);

export function normalizeKeyboardComboFromEvent(e: KeyboardEvent | React.KeyboardEvent): string | null {
  const rawKey = (e.key || '').trim();
  if (!rawKey || IGNORED_MODIFIER_KEYS.has(rawKey.toLowerCase())) {
    return null;
  }

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let keyLabel = rawKey;
  if (rawKey === ' ') keyLabel = 'Space';
  else if (/^f\d{1,2}$/i.test(rawKey)) keyLabel = rawKey.toUpperCase();
  else if (rawKey.length === 1) keyLabel = rawKey.toUpperCase();
  else keyLabel = rawKey.charAt(0).toUpperCase() + rawKey.slice(1);

  // Require at least one modifier or a Function key (F1-F12) for safe global shortcuts
  if (parts.length === 0 && !/^F\d{1,2}$/i.test(keyLabel)) {
    return null;
  }

  parts.push(keyLabel);
  return parts.join('+');
}

export function parseCustomShortcuts(rawJson?: string): CustomShortcutBinding[] {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (b) => b && typeof b === 'object' && typeof b.actionId === 'string' && typeof b.combo === 'string'
    );
  } catch {
    return [];
  }
}

export function matchesShortcutCombo(e: KeyboardEvent, combo: string): boolean {
  const parts = String(combo || '')
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return false;

  const needCtrl = parts.includes('ctrl') || parts.includes('cmd') || parts.includes('meta');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  const mainKey = parts.find((p) => p !== 'ctrl' && p !== 'cmd' && p !== 'meta' && p !== 'alt' && p !== 'shift');
  if (!mainKey) return false;

  if ((e.ctrlKey || e.metaKey) !== needCtrl) return false;
  if (e.altKey !== needAlt) return false;
  if (e.shiftKey !== needShift) return false;

  const pressed = e.key === ' ' ? 'space' : (e.key || '').toLowerCase();
  return pressed === mainKey;
}
