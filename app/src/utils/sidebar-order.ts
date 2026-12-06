import type { AppRoute } from '../types/route';

export type SidebarSectionId =
  | 'dashboard'
  | 'parties'
  | 'items'
  | 'sales'
  | 'purchases'
  | 'banking'
  | 'inventory'
  | 'accounting'
  | 'reports'
  | 'online-store'
  | 'marketing'
  | 'utilities'
  | 'sync'
  | 'activity-logs'
  | 'settings';

export interface SidebarSectionMeta {
  id: SidebarSectionId;
  label: string;
  description: string;
}

export const SIDEBAR_SECTION_META: SidebarSectionMeta[] = [
  { id: 'dashboard', label: 'Home / Dashboard', description: 'Business KPI overview & quick actions' },
  { id: 'parties', label: 'Parties', description: 'Customers, suppliers & ledger balances' },
  { id: 'items', label: 'Items', description: 'Product catalog, pricing & stock levels' },
  { id: 'sales', label: 'Sale', description: 'Sale Invoices, POS, Payment-In, Estimates, Orders & Online Orders' },
  { id: 'purchases', label: 'Purchase & Expense', description: 'Purchase Bills, Payment-Out, Expenses, Purchase Orders' },
  { id: 'banking', label: 'Cash & Bank', description: 'Bank accounts, UPI, cash ledger, cheques, loans & assets' },
  { id: 'inventory', label: 'Inventory & Mfg', description: 'Godowns, batches & manufacturing' },
  { id: 'accounting', label: 'Accounting', description: 'Day book, journals & double-entry ledger' },
  { id: 'reports', label: 'Reports', description: 'GST returns, P&L, balance sheet & registers' },
  { id: 'online-store', label: 'Online Store', description: 'Online Store Setup, Online Store Inventory & Online Orders' },
  { id: 'marketing', label: 'Marketing & Broadcast', description: 'WhatsApp Connect, Poster Studio, Broadcast, Reminders, Send Invoices & Dispatch Logs' },
  { id: 'utilities', label: 'Utilities', description: 'Import/export, barcodes, close FY & recycle bin' },
  { id: 'sync', label: 'Sync, Backup & Accounts', description: 'Google Drive sync, backups & user management' },
  { id: 'activity-logs', label: 'Activity Logs', description: 'Audit trail (Owner only)' },
  { id: 'settings', label: 'Settings', description: 'Application preferences & tax setup' },
];

export const DEFAULT_SIDEBAR_ORDER: SidebarSectionId[] = SIDEBAR_SECTION_META.map((m) => m.id);

export interface SidebarDefaultSubpageOption {
  route: AppRoute;
  label: string;
}

export interface SidebarDefaultSubpageConfig {
  menuId: SidebarSectionId;
  menuLabel: string;
  settingKey: string;
  defaultRoute: AppRoute;
  options: SidebarDefaultSubpageOption[];
}

/**
 * Single source of truth for which page opens first when clicking any top-level sidebar menu.
 */
export const SIDEBAR_DEFAULT_SUBPAGE_CONFIG: SidebarDefaultSubpageConfig[] = [
  {
    menuId: 'dashboard',
    menuLabel: 'Home / Dashboard',
    settingKey: 'sidebar_default_route_dashboard',
    defaultRoute: 'dashboard',
    options: [{ route: 'dashboard', label: 'Home Dashboard' }],
  },
  {
    menuId: 'parties',
    menuLabel: 'Parties',
    settingKey: 'sidebar_default_route_parties',
    defaultRoute: 'parties',
    options: [{ route: 'parties', label: 'Parties Directory' }],
  },
  {
    menuId: 'items',
    menuLabel: 'Items',
    settingKey: 'sidebar_default_route_items',
    defaultRoute: 'items',
    options: [{ route: 'items', label: 'Items & Stock' }],
  },
  {
    menuId: 'sales',
    menuLabel: 'Sale',
    settingKey: 'sidebar_default_route_sales',
    defaultRoute: 'sales-invoices',
    options: [
      { route: 'sales-invoices', label: 'Sale Invoices' },
      { route: 'sales-pos', label: 'High-Speed POS' },
      { route: 'sales-payment-in', label: 'Payment-In' },
      { route: 'sales-estimates', label: 'Estimate / Quotation' },
      { route: 'sales-orders', label: 'Sale Order' },
      { route: 'online-store-orders', label: 'Online Orders' },
      { route: 'sales-challans', label: 'Delivery Challan' },
      { route: 'sales-returns', label: 'Sale Return (Credit Note)' },
    ],
  },
  {
    menuId: 'purchases',
    menuLabel: 'Purchase & Expense',
    settingKey: 'sidebar_default_route_purchases',
    defaultRoute: 'purchase-bills',
    options: [
      { route: 'purchase-bills', label: 'Purchase Bills' },
      { route: 'purchase-payment-out', label: 'Payment-Out' },
      { route: 'purchase-orders', label: 'Purchase Order' },
      { route: 'purchase-returns', label: 'Debit Note / Purchase Return' },
      { route: 'purchase-expenses', label: 'Expenses' },
    ],
  },
  {
    menuId: 'banking',
    menuLabel: 'Cash & Bank',
    settingKey: 'sidebar_default_route_banking',
    defaultRoute: 'banking-banks',
    options: [
      { route: 'banking-banks', label: 'Bank Accounts' },
      { route: 'banking-upi', label: 'Business UPI ID' },
      { route: 'banking-cash', label: 'Cash-in-Hand Ledger' },
      { route: 'banking-cheques', label: 'Cheques' },
      { route: 'banking-loans', label: 'Loan Accounts' },
      { route: 'banking-assets', label: 'Fixed Assets' },
    ],
  },
  {
    menuId: 'inventory',
    menuLabel: 'Inventory & Mfg',
    settingKey: 'sidebar_default_route_inventory',
    defaultRoute: 'warehouses',
    options: [
      { route: 'warehouses', label: 'Godowns / Warehouses' },
      { route: 'batch-serial', label: 'Batch, Expiry & Serial' },
      { route: 'manufacturing', label: 'Manufacturing BOM' },
    ],
  },
  {
    menuId: 'accounting',
    menuLabel: 'Accounting',
    settingKey: 'sidebar_default_route_accounting',
    defaultRoute: 'accounting',
    options: [{ route: 'accounting', label: 'Accounting & Day Book' }],
  },
  {
    menuId: 'reports',
    menuLabel: 'Reports',
    settingKey: 'sidebar_default_route_reports',
    defaultRoute: 'reports',
    options: [{ route: 'reports', label: 'Reports & GST Suite' }],
  },
  {
    menuId: 'online-store',
    menuLabel: 'Online Store',
    settingKey: 'sidebar_default_route_online_store',
    defaultRoute: 'online-store-designer',
    options: [
      { route: 'online-store-designer', label: 'Online Store Setup' },
      { route: 'online-store-inventory', label: 'Online Store Inventory' },
      { route: 'online-store-orders', label: 'Online Orders' },
    ],
  },
  {
    menuId: 'marketing',
    menuLabel: 'Marketing & Broadcast',
    settingKey: 'sidebar_default_route_marketing',
    defaultRoute: 'marketing-whatsapp',
    options: [
      { route: 'marketing-whatsapp', label: 'WhatsApp Connect' },
      { route: 'marketing-poster-studio', label: 'Poster Studio' },
      { route: 'marketing-broadcast', label: 'Custom & Bulk Broadcast' },
      { route: 'marketing-reminders', label: 'Send Reminders' },
      { route: 'marketing-invoices', label: 'Send Invoices & Receipts' },
      { route: 'marketing-logs', label: 'Broadcasting & Dispatch Logs' },
    ],
  },
  {
    menuId: 'utilities',
    menuLabel: 'Utilities',
    settingKey: 'sidebar_default_route_utilities',
    defaultRoute: 'utilities-import',
    options: [
      { route: 'utilities-import', label: 'Import' },
      { route: 'utilities-export', label: 'Export' },
      { route: 'utilities-ca-access', label: 'Accountant / CA Access' },
      { route: 'utilities-barcode', label: 'Barcode Generator' },
      { route: 'utilities-bulk-update', label: 'Update Items in Bulk' },
      { route: 'utilities-verify-heal', label: 'Verify & Heal My Data' },
      { route: 'utilities-recycle-bin', label: 'Recycle Bin' },
      { route: 'utilities-close-year', label: 'Close Financial Year' },
    ],
  },
  {
    menuId: 'sync',
    menuLabel: 'Sync, Backup & Accounts',
    settingKey: 'sidebar_default_route_sync',
    defaultRoute: 'sync-multi-pc',
    options: [
      { route: 'sync-multi-pc', label: 'Sync' },
      { route: 'sync-backup', label: 'Backup' },
      { route: 'sync-manage-users', label: 'Manage Users' },
    ],
  },
  {
    menuId: 'activity-logs',
    menuLabel: 'Activity Logs',
    settingKey: 'sidebar_default_route_activity_logs',
    defaultRoute: 'activity-logs',
    options: [{ route: 'activity-logs', label: 'Audit Activity Logs' }],
  },
  {
    menuId: 'settings',
    menuLabel: 'Settings',
    settingKey: 'sidebar_default_route_settings',
    defaultRoute: 'settings',
    options: [{ route: 'settings', label: 'Settings & Preferences' }],
  },
];

export const SIDEBAR_DEFAULT_SUBPAGE_MAP = new Map<SidebarSectionId, SidebarDefaultSubpageConfig>(
  SIDEBAR_DEFAULT_SUBPAGE_CONFIG.map((cfg) => [cfg.menuId, cfg])
);

const VALID_SECTION_IDS = new Set<string>(DEFAULT_SIDEBAR_ORDER);

/**
 * Parses and normalizes saved `app_sidebar_menu_order` so every known section appears once.
 */
export function normalizeSidebarOrder(raw?: string | null): SidebarSectionId[] {
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = raw.split(',').map((s) => s.trim());
    }
  }
  const seen = new Set<SidebarSectionId>();
  const result: SidebarSectionId[] = [];
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const id = String(item || '').trim() as SidebarSectionId;
      if (VALID_SECTION_IDS.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  for (const fallbackId of DEFAULT_SIDEBAR_ORDER) {
    if (!seen.has(fallbackId)) {
      seen.add(fallbackId);
      result.push(fallbackId);
    }
  }
  return result;
}

export function isOnlineStoreBelowReportsAboveMarketing(order: SidebarSectionId[]): boolean {
  const reportsIdx = order.indexOf('reports');
  const storeIdx = order.indexOf('online-store');
  const mktIdx = order.indexOf('marketing');
  return reportsIdx >= 0 && storeIdx === reportsIdx + 1 && mktIdx === storeIdx + 1;
}

export function placeOnlineStorePresetPosition(
  order: SidebarSectionId[],
  preset: 'below-reports' | 'between-sales-purchase'
): SidebarSectionId[] {
  const cleaned: SidebarSectionId[] = order.filter((id) => id !== 'online-store');
  if (preset === 'between-sales-purchase') {
    const salesIdx = cleaned.indexOf('sales');
    const insertAt = salesIdx >= 0 ? salesIdx + 1 : 0;
    cleaned.splice(insertAt, 0, 'online-store');
    return cleaned;
  }
  const reportsIdx = cleaned.indexOf('reports');
  const insertAt = reportsIdx >= 0 ? reportsIdx + 1 : cleaned.indexOf('marketing');
  cleaned.splice(insertAt >= 0 ? insertAt : cleaned.length, 0, 'online-store');
  return cleaned;
}
