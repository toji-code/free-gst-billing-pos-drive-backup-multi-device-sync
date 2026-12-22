import { AppRoute } from '../types/route';
import { CanonicalUserRole, UserRole } from '../types/user';

export interface RoleMetadata {
  role: CanonicalUserRole;
  label: string;
  badgeColor: string;
  summary: string;
  passwordPolicy: string;
  switchPolicy: string;
  allowedModules: string[];
  lockedModules: string[];
}

export interface SwitchPermissionEvaluation {
  allowed: boolean;
  needsTargetSecret: boolean;
  reason?: string;
}

/**
 * Canonical 4-tier RBAC user switching matrix shared across Electron backend & React UI:
 * - OWNER: Can switch directly to ANY role/user with no PIN/password.
 * - MANAGER: Always PIN/Password protected; can switch directly ONLY to COUNTER_BILLER.
 * - ACCOUNTANT: Always PIN/Password protected; CANNOT switch to COUNTER_BILLER; needs target Password/PIN for allowed roles.
 * - COUNTER_BILLER: Switching to any other role requires that target user's Password/PIN.
 */
export function evaluateUserSwitchPermission(
  actorRoleInput?: UserRole | string | null,
  targetRoleInput?: UserRole | string | null,
  targetHasSecret = true
): SwitchPermissionEvaluation {
  const actor = normalizeRole(actorRoleInput);
  const target = normalizeRole(targetRoleInput);

  if (actor === 'ACCOUNTANT' && target === 'COUNTER_BILLER') {
    return {
      allowed: false,
      needsTargetSecret: true,
      reason: 'Accountant role cannot switch to Counter Biller accounts.',
    };
  }

  if (actor === 'OWNER') {
    return {
      allowed: true,
      needsTargetSecret: false,
    };
  }

  if (actor === 'MANAGER' && target === 'COUNTER_BILLER') {
    return {
      allowed: true,
      needsTargetSecret: false,
    };
  }

  if (actor === 'COUNTER_BILLER' && target === 'COUNTER_BILLER') {
    return {
      allowed: true,
      needsTargetSecret: Boolean(targetHasSecret),
    };
  }

  return {
    allowed: true,
    needsTargetSecret: true,
  };
}

export function normalizeRole(role?: string | null): CanonicalUserRole {
  const upper = String(role || '').trim().toUpperCase();
  if (upper === 'OWNER' || upper === 'ADMIN') return 'OWNER';
  if (upper === 'MANAGER') return 'MANAGER';
  if (upper === 'ACCOUNTANT') return 'ACCOUNTANT';
  if (upper === 'COUNTER_BILLER' || upper === 'BILLER') return 'COUNTER_BILLER';
  return 'COUNTER_BILLER';
}

export const COUNTER_BILLER_ALLOWED_ROUTES: ReadonlySet<string> = new Set([
  'sales',
  'sales-invoices',
  'sale-invoice-new',
  'sales-pos',
  'pos',
  'sales-payment-in',
  'sales-estimates',
  'sales-proforma',
  'sales-orders',
  'sales-challans',
  'sales-returns',
  'page-analytics',
  'all-transactions',
  'negative-stock-anomalies',
]);

export const ACCOUNTANT_ALLOWED_ROUTES: ReadonlySet<AppRoute> = new Set([
  'dashboard',
  'accounting',
  'reports',
  'page-analytics',
  'all-transactions',
  'negative-stock-anomalies',
]);

export const MANAGER_BLOCKED_ROUTES: ReadonlySet<AppRoute> = new Set([
  'activity-logs',
  'my-company',
  'sync-manage-users',
  'utilities-close-year',
  'utilities-close-fy',
  'utilities-setup-business',
]);

export function canRoleAccessRoute(roleInput: UserRole | string | undefined | null, route: AppRoute | string): boolean {
  if (!roleInput) return false;
  const role = normalizeRole(roleInput);

  if (role === 'OWNER') return true;

  if (role === 'MANAGER') {
    return !MANAGER_BLOCKED_ROUTES.has(route as AppRoute);
  }

  if (role === 'ACCOUNTANT') {
    return ACCOUNTANT_ALLOWED_ROUTES.has(route as AppRoute);
  }

  if (role === 'COUNTER_BILLER') {
    return COUNTER_BILLER_ALLOWED_ROUTES.has(route);
  }

  return false;
}

export function getDefaultRouteForRole(roleInput?: UserRole | string | null): AppRoute {
  const role = normalizeRole(roleInput);
  if (role === 'COUNTER_BILLER') return 'sales-invoices';
  if (role === 'ACCOUNTANT') return 'accounting';
  return 'dashboard';
}

export function canRoleManageCompanies(roleInput?: UserRole | string | null): boolean {
  return normalizeRole(roleInput) === 'OWNER';
}

export function canRoleManageOAuthKeys(roleInput?: UserRole | string | null): boolean {
  return normalizeRole(roleInput) === 'OWNER';
}

export function canRoleViewActivityLogs(roleInput?: UserRole | string | null): boolean {
  return normalizeRole(roleInput) === 'OWNER';
}

export function canRoleEditUser(
  actorRoleInput?: UserRole | string | null,
  targetRoleInput?: UserRole | string | null
): boolean {
  const actor = normalizeRole(actorRoleInput);
  const target = normalizeRole(targetRoleInput);
  if (actor === 'OWNER') return true;
  if (actor === 'MANAGER') {
    return target !== 'OWNER' && target !== 'MANAGER';
  }
  return false;
}

export function canRoleCreateStaff(actorRoleInput?: UserRole | string | null): boolean {
  const actor = normalizeRole(actorRoleInput);
  return actor === 'OWNER' || actor === 'MANAGER';
}

export const ROLE_METADATA_MAP: Record<CanonicalUserRole, RoleMetadata> = {
  OWNER: {
    role: 'OWNER',
    label: 'Owner (Master)',
    badgeColor: 'bg-red-600/15 text-red-600 dark:text-red-400 border-red-500/30',
    summary: 'Single master business proprietor with 100% unrestricted system control.',
    passwordPolicy: 'Password or PIN Required on Owner Launch & When Resetting Any Role Credential',
    switchPolicy: 'Switches directly to ANY user without PIN/Password.',
    allowedModules: [
      'All Sales, Purchases, Inventory & Banking',
      'Company Switcher, Fiscal Year Closing & Setup',
      'Manage Accounts, Settings & Google OAuth Keys',
      'Owner-Only Forensic Activity Logs',
    ],
    lockedModules: [],
  },
  MANAGER: {
    role: 'MANAGER',
    label: 'Manager',
    badgeColor: 'bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
    summary: 'Operational lead protected by mandatory PIN/Password; Manage Accounts hidden in top bar.',
    passwordPolicy: 'Mandatory PIN or Password (Passwordless Blocked)',
    switchPolicy: 'Direct switch ONLY to Counter Biller; Password/PIN required for all other roles.',
    allowedModules: [
      'Home, Parties, Items, Inventory & BOM',
      'All Sales, POS, Purchases & Cash/Bank pages',
      'Accounting, Reports, Marketing & Utilities',
      'Direct Switch to Counter Billers Only',
    ],
    lockedModules: [
      'Top Bar "Manage Accounts & Users" & "Account Settings" Hidden',
      'Create / Switch Companies & FY Closing',
      'Activity Logs & Edit/Delete Owner Accounts',
    ],
  },
  ACCOUNTANT: {
    role: 'ACCOUNTANT',
    label: 'Accountant',
    badgeColor: 'bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
    summary: 'Focused statutory accounting, GST audit, ledger & financial reporting access.',
    passwordPolicy: 'Mandatory PIN or Password (Owner Password Required to Reset)',
    switchPolicy: 'Blocked from switching to Counter Biller; Password/PIN required for other roles.',
    allowedModules: [
      'Accounting & General Ledger (All 8 Vouchers, P&L, BS)',
      'Reports & GST Compliance Suite',
      'Home Financial Summary',
    ],
    lockedModules: [
      'Switching to Counter Biller Role (Strictly Blocked)',
      'POS / Sale & Purchase Entry Screens',
      'Parties, Items, Warehouse, Banking & Marketing',
      'Users, Settings, Backup & Activity Logs',
    ],
  },
  COUNTER_BILLER: {
    role: 'COUNTER_BILLER',
    label: 'Counter Biller',
    badgeColor: 'bg-amber-600/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
    summary: 'High-speed billing desk operator restricted exclusively to Sale & POS flows.',
    passwordPolicy: '4/6-Digit PIN, Password, or 1-Click Counter (Owner Password Required to Edit/Reset)',
    switchPolicy: 'Needs target Password/PIN to switch to Owner, Manager, or Accountant.',
    allowedModules: [
      'Sale Invoices & Create/Edit Sale Invoice',
      'High-Speed POS Billing Terminal',
      'Payment-In, Estimates, Proforma, Orders, Challans & Returns',
    ],
    lockedModules: [
      'Standalone Parties, Items, Purchase & Cash/Bank',
      'Accounting, Reports, Marketing & Utilities',
      'Settings, Company Switcher, Backups & Activity Logs',
    ],
  },
};

export const ROLE_SWITCH_RULES_SUMMARY: Array<{
  role: CanonicalUserRole;
  title: string;
  protection: string;
  switchRule: string;
  restrictions: string;
}> = [
  {
    role: 'OWNER',
    title: '1. Owner (Master)',
    protection: 'Owner PIN/Password prompted on startup when Owner login lock is active; Master Owner password required to edit or reset ANY role PIN/password.',
    switchRule: 'Can switch directly to ANY role (Manager, Accountant, Counter Biller) with zero PIN/password.',
    restrictions: 'Unrestricted access to Manage Accounts, Security Settings, Company Switcher & Logs.',
  },
  {
    role: 'MANAGER',
    title: '2. Manager',
    protection: 'Always PIN or Password protected (cannot be set to passwordless).',
    switchRule: 'Can switch directly ONLY to Counter Biller; switching to Owner, Accountant, or another Manager requires their Password/PIN.',
    restrictions: 'Manage Accounts & Account Settings options are hidden from the Top Bar user menu.',
  },
  {
    role: 'ACCOUNTANT',
    title: '3. Accountant',
    protection: 'Always PIN or Password protected.',
    switchRule: 'CANNOT switch to Counter Biller at all. Needs target Password/PIN to switch to Manager or Owner.',
    restrictions: 'Focused exclusively on Accounting, Reports & Home Financial Summary.',
  },
  {
    role: 'COUNTER_BILLER',
    title: '4. Counter Biller',
    protection: 'Supports 1-Click counter launch or 4/6-digit PIN / Password.',
    switchRule: 'Must enter target Password/PIN before switching to Owner, Manager, or Accountant.',
    restrictions: 'Scoped strictly to Sale Invoices & Counter POS billing.',
  },
];

export const ROUTE_TITLES: Record<string, { moduleName: string; pageTitle: string }> = {
  dashboard: { moduleName: 'Home', pageTitle: 'Home Dashboard' },
  'sales-analytics': { moduleName: 'Home', pageTitle: 'Sales & Profit Analytics' },
  'page-analytics': { moduleName: 'Analytics', pageTitle: 'Context Business Analytics' },
  'all-transactions': { moduleName: 'Home', pageTitle: 'All Transactions' },
  'negative-stock-anomalies': { moduleName: 'Home', pageTitle: 'Negative Stock Anomalies' },
  parties: { moduleName: 'Parties', pageTitle: 'Parties Directory' },
  items: { moduleName: 'Items', pageTitle: 'Items & Pricing' },
  sales: { moduleName: 'Sale', pageTitle: 'Sale Invoices' },
  'sales-invoices': { moduleName: 'Sale', pageTitle: 'Sale Invoices' },
  'sales-estimates': { moduleName: 'Sale', pageTitle: 'Estimate / Quotation' },
  'sales-proforma': { moduleName: 'Sale', pageTitle: 'Proforma Invoices' },
  'sales-payment-in': { moduleName: 'Sale', pageTitle: 'Payment-In Receipts' },
  'sales-orders': { moduleName: 'Sale', pageTitle: 'Sale Orders' },
  'sales-challans': { moduleName: 'Sale', pageTitle: 'Delivery Challans' },
  'sales-returns': { moduleName: 'Sale', pageTitle: 'Sale Return / Credit Note' },
  'sales-pos': { moduleName: 'Sale', pageTitle: 'POS Sales History' },
  pos: { moduleName: 'Sale', pageTitle: 'POS Billing Terminal' },
  purchases: { moduleName: 'Purchase', pageTitle: 'Purchase Bills' },
  'purchase-bills': { moduleName: 'Purchase', pageTitle: 'Purchase Bills' },
  'purchase-payment-out': { moduleName: 'Purchase', pageTitle: 'Payment-Out Vouchers' },
  'purchase-expenses': { moduleName: 'Purchase', pageTitle: 'Business Expenses' },
  'purchase-orders': { moduleName: 'Purchase', pageTitle: 'Purchase Orders' },
  'purchase-returns': { moduleName: 'Purchase', pageTitle: 'Purchase Return / Debit Note' },
  banking: { moduleName: 'Cash & Bank', pageTitle: 'Bank Accounts' },
  'banking-banks': { moduleName: 'Cash & Bank', pageTitle: 'Bank Accounts' },
  'banking-cash': { moduleName: 'Cash & Bank', pageTitle: 'Cash in Hand Ledger' },
  'banking-cheques': { moduleName: 'Cash & Bank', pageTitle: 'Cheques & Settlements' },
  'banking-loans': { moduleName: 'Cash & Bank', pageTitle: 'Loan Accounts & EMI' },
  'banking-assets': { moduleName: 'Cash & Bank', pageTitle: 'Fixed Assets Register' },
  'banking-upi': { moduleName: 'Cash & Bank', pageTitle: 'Business UPI IDs' },
  warehouses: { moduleName: 'Inventory', pageTitle: 'Godowns & Stores' },
  'batch-serial': { moduleName: 'Inventory', pageTitle: 'Batch & Serial Tracker' },
  manufacturing: { moduleName: 'Inventory', pageTitle: 'Manufacturing & BOM' },
  accounting: { moduleName: 'Accounting', pageTitle: 'Accounting & General Ledger' },
  reports: { moduleName: 'Reports', pageTitle: 'Reports & GST Compliance' },
  'online-store-orders': { moduleName: 'Online Store', pageTitle: 'Online Orders' },
  'online-store-designer': { moduleName: 'Online Store', pageTitle: 'Online Store Setup' },
  'online-store-inventory': { moduleName: 'Online Store', pageTitle: 'Online Store Inventory' },
  marketing: { moduleName: 'Marketing & Broadcast', pageTitle: 'Poster Studio' },
  'marketing-whatsapp': { moduleName: 'Marketing & Broadcast', pageTitle: 'WhatsApp Connect' },
  'marketing-poster-studio': { moduleName: 'Marketing & Broadcast', pageTitle: 'Poster Studio' },
  'marketing-broadcast': { moduleName: 'Marketing & Broadcast', pageTitle: 'Custom & Bulk Broadcast' },
  'marketing-reminders': { moduleName: 'Marketing & Broadcast', pageTitle: 'Send Reminders' },
  'marketing-invoices': { moduleName: 'Marketing & Broadcast', pageTitle: 'Send Invoices & Receipts' },
  'marketing-logs': { moduleName: 'Marketing & Broadcast', pageTitle: 'Broadcasting & Dispatch Logs' },
  'marketing-online-store': { moduleName: 'Online Store', pageTitle: 'Online Orders' },
  utilities: { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-import': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-export': { moduleName: 'Utilities', pageTitle: 'Export Hub' },
  'utilities-ca-access': { moduleName: 'Utilities', pageTitle: 'Accountant / CA Access' },
  'utilities-barcode': { moduleName: 'Utilities', pageTitle: 'Barcode Generator' },
  'utilities-bulk-update': { moduleName: 'Utilities', pageTitle: 'Update Items in Bulk' },
  'utilities-verify-heal': { moduleName: 'Utilities', pageTitle: 'Verify & Heal My Data' },
  'utilities-recycle-bin': { moduleName: 'Utilities', pageTitle: 'Recycle Bin' },
  'utilities-close-year': { moduleName: 'Utilities', pageTitle: 'Close Financial Year' },
  'utilities-import-items': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-import-vyapar': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-setup-business': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-bulk-items': { moduleName: 'Utilities', pageTitle: 'Update Items in Bulk' },
  'utilities-import-tally': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-import-parties': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-salesmen': { moduleName: 'Utilities', pageTitle: 'Import Hub' },
  'utilities-export-tally': { moduleName: 'Utilities', pageTitle: 'Export Hub' },
  'utilities-export-masters': { moduleName: 'Utilities', pageTitle: 'Export Hub' },
  'utilities-export-data': { moduleName: 'Utilities', pageTitle: 'Export Hub' },
  'utilities-verify-data': { moduleName: 'Utilities', pageTitle: 'Verify & Heal My Data' },
  'utilities-close-fy': { moduleName: 'Utilities', pageTitle: 'Close Financial Year' },
  'sync-multi-pc': { moduleName: 'Sync & Accounts', pageTitle: 'Live Multi-PC Sync' },
  'sync-backup': { moduleName: 'Sync & Accounts', pageTitle: 'Backup & Recovery Hub' },
  'sync-manage-users': { moduleName: 'Sync & Accounts', pageTitle: 'Manage Users & Credentials' },
  'sync-backup-accounts': { moduleName: 'Sync & Accounts', pageTitle: 'Live Multi-PC Sync' },
  backup: { moduleName: 'Sync & Accounts', pageTitle: 'Backup & Recovery Hub' },
  'activity-logs': { moduleName: 'Activity Logs', pageTitle: 'Forensic Activity Logs' },
  'data-portability': { moduleName: 'Utilities', pageTitle: 'Data Portability' },
  settings: { moduleName: 'Settings', pageTitle: 'Application Settings' },
  'my-company': { moduleName: 'Settings', pageTitle: 'My Company & Profile' },
};
