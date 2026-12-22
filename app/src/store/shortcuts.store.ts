import { create } from 'zustand';
import { AppRoute } from '../types/route';

export type ShortcutCategory = 'voucher' | 'navigation' | 'forms_pos' | 'custom';
export type ShortcutActionType = 'navigate' | 'modal' | 'event';

export interface ShortcutEntry {
  id: string;
  category: ShortcutCategory;
  label: string;
  description?: string;
  defaultKeys: string;
  keys: string;
  actionType: ShortcutActionType;
  target: string;
  isCustom?: boolean;
  readonly?: boolean;
}

export interface ShortcutActionOption {
  id: string;
  label: string;
  description: string;
  actionType: ShortcutActionType;
  target: string;
  group: 'Vouchers & Forms' | 'Pages & Directories' | 'Quick Utilities';
}

const STORAGE_KEY = 'bgs_shortcuts_v1';

export const DEFAULT_SHORTCUTS: ShortcutEntry[] = [
  // Direct Voucher Actions
  { id: 'voucher.sale_invoice', category: 'voucher', label: 'New Sale Invoice', description: 'Open blank GST sales invoice form directly', defaultKeys: 'Alt+S', keys: 'Alt+S', actionType: 'event', target: 'new_sale_invoice' },
  { id: 'voucher.pos', category: 'voucher', label: 'Open High-Speed POS Billing', description: 'Start a fresh counter POS bill', defaultKeys: 'Alt+Z', keys: 'Alt+Z', actionType: 'event', target: 'open_pos' },
  { id: 'voucher.purchase_bill', category: 'voucher', label: 'New Purchase Bill', description: 'Open blank supplier purchase bill form', defaultKeys: 'Alt+P', keys: 'Alt+P', actionType: 'event', target: 'new_purchase_bill' },
  { id: 'voucher.payment_in', category: 'voucher', label: 'Record Payment-In', description: 'Log money received from a customer', defaultKeys: 'Alt+I', keys: 'Alt+I', actionType: 'event', target: 'new_payment_in' },
  { id: 'voucher.payment_out', category: 'voucher', label: 'Record Payment-Out', description: 'Log payment made to a supplier', defaultKeys: 'Alt+O', keys: 'Alt+O', actionType: 'event', target: 'new_payment_out' },
  { id: 'voucher.expense', category: 'voucher', label: 'Record Expense', description: 'Add a business or overhead expense voucher', defaultKeys: 'Alt+E', keys: 'Alt+E', actionType: 'event', target: 'new_expense' },
  { id: 'voucher.new_party', category: 'voucher', label: 'Add New Party', description: 'Create a new customer or supplier', defaultKeys: 'Alt+N', keys: 'Alt+N', actionType: 'modal', target: 'new_party' },
  { id: 'voucher.new_item', category: 'voucher', label: 'Add New Item', description: 'Create a new product or service', defaultKeys: 'Alt+A', keys: 'Alt+A', actionType: 'modal', target: 'new_item' },
  { id: 'voucher.estimate', category: 'voucher', label: 'New Estimate / Quotation', description: 'Create a sales quotation or estimate', defaultKeys: 'Alt+M', keys: 'Alt+M', actionType: 'event', target: 'new_estimate' },
  { id: 'voucher.proforma', category: 'voucher', label: 'New Proforma Invoice', description: 'Draft a proforma invoice before billing', defaultKeys: 'Alt+F', keys: 'Alt+F', actionType: 'event', target: 'new_proforma' },
  { id: 'voucher.sale_order', category: 'voucher', label: 'New Sale Order', description: 'Record a confirmed customer sale order', defaultKeys: 'Alt+G', keys: 'Alt+G', actionType: 'event', target: 'new_sale_order' },
  { id: 'voucher.delivery_challan', category: 'voucher', label: 'New Delivery Challan', description: 'Issue a dispatch or delivery challan', defaultKeys: 'Alt+D', keys: 'Alt+D', actionType: 'event', target: 'new_delivery_challan' },
  { id: 'voucher.sale_return', category: 'voucher', label: 'New Sale Return (Credit Note)', description: 'Process a customer return / credit note', defaultKeys: 'Alt+R', keys: 'Alt+R', actionType: 'event', target: 'new_sale_return' },
  { id: 'voucher.purchase_order', category: 'voucher', label: 'New Purchase Order', description: 'Create an order to send to a supplier', defaultKeys: 'Alt+K', keys: 'Alt+K', actionType: 'event', target: 'new_purchase_order' },
  { id: 'voucher.purchase_return', category: 'voucher', label: 'New Purchase Return (Debit Note)', description: 'Process a supplier return / debit note', defaultKeys: 'Alt+L', keys: 'Alt+L', actionType: 'event', target: 'new_purchase_return' },
  { id: 'voucher.new_bank', category: 'voucher', label: 'Add Bank Account', description: 'Open Cash & Bank to add a new account', defaultKeys: 'Alt+B', keys: 'Alt+B', actionType: 'event', target: 'new_bank_account' },
  { id: 'voucher.new_company', category: 'voucher', label: 'Create New Company', description: 'Launch the Create Company wizard', defaultKeys: 'Alt+C', keys: 'Alt+C', actionType: 'modal', target: 'new_company' },

  // Workspace Navigation
  { id: 'nav.dashboard', category: 'navigation', label: 'Home / Dashboard', description: 'Open the main overview and analytics dashboard', defaultKeys: 'Shift+H', keys: 'Shift+H', actionType: 'navigate', target: 'dashboard' },
  { id: 'nav.parties', category: 'navigation', label: 'Parties Directory', description: 'View customers, suppliers, and ledgers', defaultKeys: 'Shift+P', keys: 'Shift+P', actionType: 'navigate', target: 'parties' },
  { id: 'nav.items', category: 'navigation', label: 'Items Inventory', description: 'Manage products, stock, pricing, and HSN', defaultKeys: 'Shift+I', keys: 'Shift+I', actionType: 'navigate', target: 'items' },
  { id: 'nav.sales', category: 'navigation', label: 'Sale Invoices Register', description: 'Browse all saved sale invoices', defaultKeys: 'Shift+S', keys: 'Shift+S', actionType: 'navigate', target: 'sales-invoices' },
  { id: 'nav.purchases', category: 'navigation', label: 'Purchase Bills Register', description: 'Browse all saved purchase bills', defaultKeys: 'Shift+U', keys: 'Shift+U', actionType: 'navigate', target: 'purchase-bills' },
  { id: 'nav.reports', category: 'navigation', label: 'Reports & Statements', description: 'Open GST, P&L, and business reports', defaultKeys: 'Shift+R', keys: 'Shift+R', actionType: 'navigate', target: 'reports' },
  { id: 'nav.banking', category: 'navigation', label: 'Cash & Bank Overview', description: 'View bank accounts, cash-in-hand, and transfers', defaultKeys: 'Shift+B', keys: 'Shift+B', actionType: 'navigate', target: 'banking-banks' },
  { id: 'nav.accounting', category: 'navigation', label: 'Accounting & Daybook', description: 'Open ledgers, journal entries, and daybook', defaultKeys: 'Shift+C', keys: 'Shift+C', actionType: 'navigate', target: 'accounting' },
  { id: 'nav.expenses', category: 'navigation', label: 'Expenses Register', description: 'Review recorded business expenses', defaultKeys: 'Shift+E', keys: 'Shift+E', actionType: 'navigate', target: 'purchase-expenses' },
  { id: 'nav.settings', category: 'navigation', label: 'Application Settings', description: 'Configure theme, printing, GST, and shortcuts', defaultKeys: 'Shift+!', keys: 'Shift+!', actionType: 'navigate', target: 'settings' },
  { id: 'nav.shortcuts_modal', category: 'navigation', label: 'Show Keyboard Shortcuts', description: 'Open this shortcuts manager modal', defaultKeys: 'Shift+?', keys: 'Shift+?', actionType: 'modal', target: 'open_shortcuts' },

  // Forms, Search & POS
  { id: 'forms.global_search', category: 'forms_pos', label: 'Open Anything / Global Search', description: 'Search parties, items, bills, or pages (also Ctrl+F)', defaultKeys: 'Ctrl+K', keys: 'Ctrl+K', actionType: 'modal', target: 'global_search' },
  { id: 'forms.list_nav', category: 'forms_pos', label: 'Navigate Search Dropdowns & Lists', description: 'Move selection up/down and confirm with Enter', defaultKeys: '↑ / ↓ + Enter', keys: '↑ / ↓ + Enter', actionType: 'event', target: 'list_nav', readonly: true },
  { id: 'forms.save', category: 'forms_pos', label: 'Save Active Bill / Voucher', description: 'Submit and save the currently open invoice or bill', defaultKeys: 'Ctrl+S', keys: 'Ctrl+S', actionType: 'event', target: 'save_active', readonly: true },
  { id: 'forms.save_print', category: 'forms_pos', label: 'Save & Print (Sale / Purchase Form)', description: 'Save voucher and immediately open print preview', defaultKeys: 'Ctrl+P', keys: 'Ctrl+P', actionType: 'event', target: 'save_print', readonly: true },
  { id: 'forms.close', category: 'forms_pos', label: 'Close Active Form', description: 'Dismiss the currently open voucher editor', defaultKeys: 'Ctrl+W', keys: 'Ctrl+W', actionType: 'event', target: 'close_form', readonly: true },
  { id: 'pos.customer_catalog_scan', category: 'forms_pos', label: 'POS: Customer / Catalog / Scanner', description: 'Open customer modal, catalog grid, or focus barcode input', defaultKeys: 'F1 / F2 / F3', keys: 'F1 / F2 / F3', actionType: 'event', target: 'pos_f123', readonly: true },
  { id: 'pos.hold_recall_tender', category: 'forms_pos', label: 'POS: Hold / Recall / Cash Tendered', description: 'Hold active bill, recall held bills, or enter cash', defaultKeys: 'F8 / F9 / F12', keys: 'F8 / F9 / F12', actionType: 'event', target: 'pos_f8912', readonly: true },
  { id: 'pos.complete_print', category: 'forms_pos', label: 'POS: Complete & Print Receipt', description: 'Finalize counter sale and print thermal receipt', defaultKeys: 'Ctrl+Enter', keys: 'Ctrl+Enter', actionType: 'event', target: 'pos_complete', readonly: true },
  { id: 'forms.escape', category: 'forms_pos', label: 'Close Modal / Dropdown / Overlay', description: 'Press Esc twice on full-screen bills to exit', defaultKeys: 'Esc', keys: 'Esc', actionType: 'event', target: 'escape', readonly: true },
];

export const CUSTOM_SHORTCUT_ACTIONS: ShortcutActionOption[] = [
  // Vouchers & Forms
  { id: 'new_sale_invoice', label: 'New Sale Invoice', description: 'Open blank sale invoice', actionType: 'event', target: 'new_sale_invoice', group: 'Vouchers & Forms' },
  { id: 'open_pos', label: 'Open High-Speed POS Billing', description: 'Start fresh POS bill', actionType: 'event', target: 'open_pos', group: 'Vouchers & Forms' },
  { id: 'new_purchase_bill', label: 'New Purchase Bill', description: 'Open blank purchase bill', actionType: 'event', target: 'new_purchase_bill', group: 'Vouchers & Forms' },
  { id: 'new_payment_in', label: 'Record Payment-In', description: 'Receive customer payment', actionType: 'event', target: 'new_payment_in', group: 'Vouchers & Forms' },
  { id: 'new_payment_out', label: 'Record Payment-Out', description: 'Pay supplier', actionType: 'event', target: 'new_payment_out', group: 'Vouchers & Forms' },
  { id: 'new_expense', label: 'Record Expense', description: 'Add expense voucher', actionType: 'event', target: 'new_expense', group: 'Vouchers & Forms' },
  { id: 'new_estimate', label: 'New Estimate / Quotation', description: 'Draft quotation', actionType: 'event', target: 'new_estimate', group: 'Vouchers & Forms' },
  { id: 'new_proforma', label: 'New Proforma Invoice', description: 'Draft proforma invoice', actionType: 'event', target: 'new_proforma', group: 'Vouchers & Forms' },
  { id: 'new_sale_order', label: 'New Sale Order', description: 'Record sale order', actionType: 'event', target: 'new_sale_order', group: 'Vouchers & Forms' },
  { id: 'new_delivery_challan', label: 'New Delivery Challan', description: 'Issue challan', actionType: 'event', target: 'new_delivery_challan', group: 'Vouchers & Forms' },
  { id: 'new_sale_return', label: 'New Sale Return (Credit Note)', description: 'Customer return', actionType: 'event', target: 'new_sale_return', group: 'Vouchers & Forms' },
  { id: 'new_purchase_order', label: 'New Purchase Order', description: 'Supplier order', actionType: 'event', target: 'new_purchase_order', group: 'Vouchers & Forms' },
  { id: 'new_purchase_return', label: 'New Purchase Return (Debit Note)', description: 'Supplier return', actionType: 'event', target: 'new_purchase_return', group: 'Vouchers & Forms' },
  { id: 'new_party', label: 'Add New Party', description: 'Create customer/supplier', actionType: 'modal', target: 'new_party', group: 'Vouchers & Forms' },
  { id: 'new_item', label: 'Add New Item', description: 'Create product/service', actionType: 'modal', target: 'new_item', group: 'Vouchers & Forms' },
  { id: 'new_bank_account', label: 'Add Bank Account', description: 'Open add bank dialog', actionType: 'event', target: 'new_bank_account', group: 'Vouchers & Forms' },
  // Pages & Directories
  { id: 'nav_dashboard', label: 'Open Home Dashboard', description: 'Go to Home', actionType: 'navigate', target: 'dashboard' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_parties', label: 'Open Parties Directory', description: 'Customers & suppliers', actionType: 'navigate', target: 'parties' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_items', label: 'Open Items & Inventory', description: 'Products & stock', actionType: 'navigate', target: 'items' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_sales', label: 'Open Sale Invoices', description: 'Sales register', actionType: 'navigate', target: 'sales-invoices' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_purchases', label: 'Open Purchase Bills', description: 'Purchases register', actionType: 'navigate', target: 'purchase-bills' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_orders', label: 'Open Sale Orders', description: 'Sale orders list', actionType: 'navigate', target: 'sales-orders' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_reports', label: 'Open GST & Business Reports', description: 'Reports suite', actionType: 'navigate', target: 'reports' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_accounting', label: 'Open Accounting & Daybook', description: 'Daybook & journals', actionType: 'navigate', target: 'accounting' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_banking', label: 'Open Cash & Bank', description: 'Accounts overview', actionType: 'navigate', target: 'banking-banks' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_online_store', label: 'Open Online Store Orders', description: 'Store orders', actionType: 'navigate', target: 'online-store-orders' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_whatsapp', label: 'Open WhatsApp Connect', description: 'WhatsApp tools', actionType: 'navigate', target: 'marketing-whatsapp' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_sync', label: 'Open Sync & Backup', description: 'LAN & Drive backup', actionType: 'navigate', target: 'sync-backup' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_utilities', label: 'Open Import / Utilities', description: 'Data import tools', actionType: 'navigate', target: 'utilities-import' as AppRoute, group: 'Pages & Directories' },
  { id: 'nav_settings', label: 'Open Settings', description: 'Application settings', actionType: 'navigate', target: 'settings' as AppRoute, group: 'Pages & Directories' },
  // Quick Utilities
  { id: 'global_search', label: 'Open Global Search', description: 'Command palette (Ctrl+K)', actionType: 'modal', target: 'global_search', group: 'Quick Utilities' },
  { id: 'lock_screen', label: 'Lock Terminal Now', description: 'Lock active user session', actionType: 'event', target: 'lock_screen', group: 'Quick Utilities' },
  { id: 'new_company', label: 'Create New Company', description: 'Open company wizard', actionType: 'modal', target: 'new_company', group: 'Quick Utilities' },
];

const IGNORED_MODIFIER_KEYS = new Set(['control', 'alt', 'shift', 'meta', 'os']);

export function normalizeCombo(combo: string): string {
  return String(combo || '')
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
    .sort((a, b) => {
      const rank = (k: string) =>
        k === 'ctrl' || k === 'cmd' || k === 'meta' ? 0 : k === 'alt' ? 1 : k === 'shift' ? 2 : 3;
      return rank(a) - rank(b);
    })
    .join('+');
}

export function formatKeyCombo(e: KeyboardEvent | React.KeyboardEvent): string | null {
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
  else if (rawKey === 'ArrowUp') keyLabel = 'Up';
  else if (rawKey === 'ArrowDown') keyLabel = 'Down';
  else if (rawKey === 'ArrowLeft') keyLabel = 'Left';
  else if (rawKey === 'ArrowRight') keyLabel = 'Right';
  else keyLabel = rawKey.charAt(0).toUpperCase() + rawKey.slice(1);

  // Require at least one modifier or a Function key (F1-F12) for safe global shortcuts
  if (parts.length === 0 && !/^F\d{1,2}$/i.test(keyLabel)) {
    return null;
  }

  parts.push(keyLabel);
  return parts.join('+');
}

export function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
  if (!combo || combo.includes(' / ')) return false;
  const parts = String(combo)
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return false;

  const needCtrl = parts.includes('ctrl') || parts.includes('cmd') || parts.includes('meta');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  const mainKey = parts.find(
    (p) => p !== 'ctrl' && p !== 'cmd' && p !== 'meta' && p !== 'alt' && p !== 'shift'
  );
  if (!mainKey) return false;

  // For shifted punctuation like Shift+! or Shift+?, browsers emit e.key === '!' / '?' with e.shiftKey === true
  const pressedRaw = e.key === ' ' ? 'space' : (e.key || '').toLowerCase();
  const isShiftedPunctuation = mainKey.length === 1 && /^[!?@#$%^&*()_+{}|:"<>~]$/.test(mainKey);

  if ((e.ctrlKey || e.metaKey) !== needCtrl) return false;
  if (e.altKey !== needAlt) return false;
  if (!isShiftedPunctuation && e.shiftKey !== needShift) return false;
  if (isShiftedPunctuation && !e.shiftKey) return false;

  return pressedRaw === mainKey;
}

function loadPersistedShortcuts(): ShortcutEntry[] {
  const defaults = DEFAULT_SHORTCUTS.map((s) => ({ ...s }));
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as {
      overrides?: Record<string, string>;
      custom?: ShortcutEntry[];
    };
    const merged = defaults.map((entry) => {
      const override = saved?.overrides?.[entry.id];
      return typeof override === 'string' ? { ...entry, keys: override } : entry;
    });
    const customList = Array.isArray(saved?.custom)
      ? saved.custom
          .filter(
            (c) =>
              c &&
              typeof c.id === 'string' &&
              typeof c.label === 'string' &&
              typeof c.keys === 'string' &&
              typeof c.target === 'string'
          )
          .map((c) => ({ ...c, category: 'custom' as const, isCustom: true }))
      : [];
    return [...merged, ...customList];
  } catch {
    return defaults;
  }
}

function persistShortcuts(shortcuts: ShortcutEntry[]) {
  if (typeof localStorage === 'undefined') return;
  try {
    const overrides: Record<string, string> = {};
    const custom: ShortcutEntry[] = [];
    for (const s of shortcuts) {
      if (s.isCustom) {
        custom.push(s);
      } else if (s.keys !== s.defaultKeys) {
        overrides[s.id] = s.keys;
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ overrides, custom }));
  } catch {
    // ignore storage quota errors
  }
}

interface ShortcutsState {
  shortcuts: ShortcutEntry[];
  findConflict: (combo: string, excludeId?: string) => ShortcutEntry | undefined;
  updateBinding: (id: string, newKeys: string, reassignConflict?: boolean) => void;
  addCustomShortcut: (input: {
    label: string;
    description?: string;
    actionType: ShortcutActionType;
    target: string;
    keys: string;
  }) => ShortcutEntry;
  deleteCustomShortcut: (id: string) => void;
  resetShortcut: (id: string) => void;
  resetAllShortcuts: () => void;
}

export const useShortcutsStore = create<ShortcutsState>((set, get) => ({
  shortcuts: loadPersistedShortcuts(),

  findConflict: (combo, excludeId) => {
    const norm = normalizeCombo(combo);
    if (!norm) return undefined;
    return get().shortcuts.find(
      (s) =>
        s.id !== excludeId &&
        !s.readonly &&
        s.keys &&
        !s.keys.includes(' / ') &&
        normalizeCombo(s.keys) === norm
    );
  },

  updateBinding: (id, newKeys, reassignConflict = false) => {
    const norm = normalizeCombo(newKeys);
    set((state) => {
      const next = state.shortcuts.map((s) => {
        if (s.id === id) {
          return { ...s, keys: newKeys };
        }
        if (
          reassignConflict &&
          !s.readonly &&
          s.keys &&
          !s.keys.includes(' / ') &&
          normalizeCombo(s.keys) === norm
        ) {
          return { ...s, keys: '' };
        }
        return s;
      });
      persistShortcuts(next);
      return { shortcuts: next };
    });
  },

  addCustomShortcut: ({ label, description, actionType, target, keys }) => {
    const norm = normalizeCombo(keys);
    const created: ShortcutEntry = {
      id: `custom.${Date.now()}`,
      category: 'custom',
      label: label.trim(),
      description: description?.trim() || undefined,
      defaultKeys: keys,
      keys,
      actionType,
      target,
      isCustom: true,
    };
    set((state) => {
      const cleaned = state.shortcuts.map((s) => {
        if (!s.readonly && s.keys && !s.keys.includes(' / ') && normalizeCombo(s.keys) === norm) {
          return { ...s, keys: '' };
        }
        return s;
      });
      const next = [...cleaned, created];
      persistShortcuts(next);
      return { shortcuts: next };
    });
    return created;
  },

  deleteCustomShortcut: (id) => {
    set((state) => {
      const next = state.shortcuts.filter((s) => !(s.id === id && s.isCustom));
      persistShortcuts(next);
      return { shortcuts: next };
    });
  },

  resetShortcut: (id) => {
    set((state) => {
      const target = state.shortcuts.find((s) => s.id === id);
      if (!target || target.isCustom) return state;
      const defaultNorm = normalizeCombo(target.defaultKeys);
      const next = state.shortcuts.map((s) => {
        if (s.id === id) return { ...s, keys: s.defaultKeys };
        if (
          !s.readonly &&
          s.keys &&
          !s.keys.includes(' / ') &&
          normalizeCombo(s.keys) === defaultNorm
        ) {
          return { ...s, keys: '' };
        }
        return s;
      });
      persistShortcuts(next);
      return { shortcuts: next };
    });
  },

  resetAllShortcuts: () => {
    const next = DEFAULT_SHORTCUTS.map((s) => ({ ...s }));
    persistShortcuts(next);
    set({ shortcuts: next });
  },
}));
