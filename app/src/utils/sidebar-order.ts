export type SidebarSectionId =
  | 'dashboard'
  | 'parties'
  | 'items'
  | 'sales'
  | 'purchases'
  | 'online-store'
  | 'banking'
  | 'inventory'
  | 'accounting'
  | 'reports'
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
  { id: 'sales', label: 'Sale', description: 'Sale Invoices, POS, Payment-In, Estimates, Orders' },
  { id: 'purchases', label: 'Purchase & Expense', description: 'Purchase Bills, Payment-Out, Expenses, Purchase Orders' },
  { id: 'online-store', label: 'Online Store', description: 'Online Orders, Storefront Designer, Online Inventory Manager' },
  { id: 'banking', label: 'Cash & Bank', description: 'Bank accounts, UPI, cash ledger, cheques, loans & assets' },
  { id: 'inventory', label: 'Inventory & Mfg', description: 'Godowns, batches, manufacturing' },
  { id: 'accounting', label: 'Accounting', description: 'Day book, journals & double-entry ledger' },
  { id: 'reports', label: 'Reports', description: 'GST returns, P&L, balance sheet & registers' },
  { id: 'marketing', label: 'Marketing and Broadcast', description: 'WhatsApp Connect, Poster Studio, Bulk Broadcast, Reminders, Invoices & Logs' },
  { id: 'utilities', label: 'Utilities', description: 'Import/export, barcodes, close FY, recycle bin' },
  { id: 'sync', label: 'Sync, Backup & Accounts', description: 'Google Drive sync, backups & user management' },
  { id: 'activity-logs', label: 'Activity Logs', description: 'Audit trail (Owner only)' },
  { id: 'settings', label: 'Settings', description: 'Application preferences & tax setup' },
];

export const DEFAULT_SIDEBAR_ORDER: SidebarSectionId[] = SIDEBAR_SECTION_META.map((m) => m.id);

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

export function isOnlineStoreBetweenSalesAndPurchase(order: SidebarSectionId[]): boolean {
  const salesIdx = order.indexOf('sales');
  const storeIdx = order.indexOf('online-store');
  const purchIdx = order.indexOf('purchases');
  return salesIdx >= 0 && purchIdx === salesIdx + 2 && storeIdx === salesIdx + 1;
}

export function placeOnlineStoreBetweenSalesAndPurchase(
  order: SidebarSectionId[],
  between: boolean
): SidebarSectionId[] {
  const cleaned: SidebarSectionId[] = order.filter((id) => id !== 'online-store');
  if (between) {
    const salesIdx = cleaned.indexOf('sales');
    const insertAt = salesIdx >= 0 ? salesIdx + 1 : 0;
    cleaned.splice(insertAt, 0, 'online-store');
    return cleaned;
  }
  const purchIdx = cleaned.indexOf('purchases');
  const insertAt = purchIdx >= 0 ? purchIdx + 1 : cleaned.length;
  cleaned.splice(insertAt, 0, 'online-store');
  return cleaned;
}
