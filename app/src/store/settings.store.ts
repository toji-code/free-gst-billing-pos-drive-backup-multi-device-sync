import { create } from 'zustand';
import {
  DocumentPrefixConfig,
  ForeignCurrencyConfig,
  SettingsMap,
} from '../types/settings';
import { TextSizeOption, SidebarSizeOption, useUIStore } from './ui.store';

export const DEFAULT_BRAND_ACCENT_ID = 'indigo';
export const ROYAL_INDIGO_MIGRATION_KEY = 'theme_accent_migrated_royal_indigo_v1';

export interface AccentPaletteDefinition {
  id: string;
  label: string;
  swatchHex: string;
  primaryHslLight: string;
  primaryHslDark: string;
  brand50: string;
  brand100: string;
  brand200: string;
  brand500: string;
  brand600: string;
  brand700: string;
  brandBtnBg: string;
  brandContrast: string;
  brandRing: string;
}

export const ACCENT_PALETTES: AccentPaletteDefinition[] = [
  {
    id: 'royal_blue',
    label: 'Cobalt Trust',
    swatchHex: '#2563EB',
    primaryHslLight: '221.2 83.2% 53.3%',
    primaryHslDark: '217.2 91.2% 59.8%',
    brand50: '#eff6ff',
    brand100: '#dbeafe',
    brand200: '#bfdbfe',
    brand500: '#3b82f6',
    brand600: '#2563eb',
    brand700: '#1d4ed8',
    brandBtnBg: '#2563eb',
    brandContrast: '#ffffff',
    brandRing: 'rgba(37, 99, 235, 0.25)',
  },
  {
    id: 'indigo',
    label: 'Electric Indigo',
    swatchHex: '#4F46E5',
    primaryHslLight: '243.4 75.4% 58.6%',
    primaryHslDark: '238.7 83.5% 66.7%',
    brand50: '#eef2ff',
    brand100: '#e0e7ff',
    brand200: '#c7d2fe',
    brand500: '#6366f1',
    brand600: '#4f46e5',
    brand700: '#4338ca',
    brandBtnBg: '#4f46e5',
    brandContrast: '#ffffff',
    brandRing: 'rgba(79, 70, 229, 0.25)',
  },
  {
    id: 'violet',
    label: 'Royal Violet',
    swatchHex: '#7C3AED',
    primaryHslLight: '262.1 83.3% 57.8%',
    primaryHslDark: '258.3 89.5% 66.3%',
    brand50: '#f5f3ff',
    brand100: '#ede9fe',
    brand200: '#ddd6fe',
    brand500: '#8b5cf6',
    brand600: '#7c3aed',
    brand700: '#6d28d9',
    brandBtnBg: '#7c3aed',
    brandContrast: '#ffffff',
    brandRing: 'rgba(124, 58, 237, 0.25)',
  },
  {
    id: 'fuchsia',
    label: 'Plum Orchid',
    swatchHex: '#C026D3',
    primaryHslLight: '293.4 69.5% 48.8%',
    primaryHslDark: '292.2 84.1% 60.6%',
    brand50: '#fdf4ff',
    brand100: '#fae8ff',
    brand200: '#f5d0fe',
    brand500: '#d946ef',
    brand600: '#c026d3',
    brand700: '#a21caf',
    brandBtnBg: '#c026d3',
    brandContrast: '#ffffff',
    brandRing: 'rgba(192, 38, 211, 0.25)',
  },
  {
    id: 'rose',
    label: 'Crimson Coral',
    swatchHex: '#E11D48',
    primaryHslLight: '346.8 77.2% 49.8%',
    primaryHslDark: '349.7 89.2% 60.2%',
    brand50: '#fff1f2',
    brand100: '#ffe4e6',
    brand200: '#fecdd3',
    brand500: '#f43f5e',
    brand600: '#e11d48',
    brand700: '#be123c',
    brandBtnBg: '#e11d48',
    brandContrast: '#ffffff',
    brandRing: 'rgba(225, 29, 72, 0.25)',
  },
  {
    id: 'orange',
    label: 'Burnt Terracotta',
    swatchHex: '#EA580C',
    primaryHslLight: '20.5 90.2% 48.2%',
    primaryHslDark: '24.6 95% 53.1%',
    brand50: '#fff7ed',
    brand100: '#ffedd5',
    brand200: '#fed7aa',
    brand500: '#f97316',
    brand600: '#ea580c',
    brand700: '#c2410c',
    brandBtnBg: '#c2410c',
    brandContrast: '#111827',
    brandRing: 'rgba(234, 88, 12, 0.25)',
  },
  {
    id: 'amber',
    label: 'Warm Ochre',
    swatchHex: '#D97706',
    primaryHslLight: '32.1 94.6% 43.7%',
    primaryHslDark: '37.7 92.1% 50.2%',
    brand50: '#fffbeb',
    brand100: '#fef3c7',
    brand200: '#fde68a',
    brand500: '#f59e0b',
    brand600: '#d97706',
    brand700: '#b45309',
    brandBtnBg: '#b45309',
    brandContrast: '#111827',
    brandRing: 'rgba(217, 119, 6, 0.25)',
  },
  {
    id: 'emerald',
    label: 'Jade Mint',
    swatchHex: '#059669',
    primaryHslLight: '160.1 84.1% 39.4%',
    primaryHslDark: '158.1 64.4% 51.6%',
    brand50: '#ecfdf5',
    brand100: '#d1fae5',
    brand200: '#a7f3d0',
    brand500: '#10b981',
    brand600: '#059669',
    brand700: '#047857',
    brandBtnBg: '#047857',
    brandContrast: '#111827',
    brandRing: 'rgba(5, 150, 105, 0.25)',
  },
  {
    id: 'teal',
    label: 'Deep Teal',
    swatchHex: '#0D9488',
    primaryHslLight: '174.7 83.9% 31.6%',
    primaryHslDark: '172.5 66% 50.4%',
    brand50: '#f0fdfa',
    brand100: '#ccfbf1',
    brand200: '#99f6e4',
    brand500: '#14b8a6',
    brand600: '#0d9488',
    brand700: '#0f766e',
    brandBtnBg: '#0f766e',
    brandContrast: '#111827',
    brandRing: 'rgba(13, 148, 136, 0.25)',
  },
  {
    id: 'sky',
    label: 'Nordic Cerulean',
    swatchHex: '#0284C7',
    primaryHslLight: '200.4 98% 39.4%',
    primaryHslDark: '198.6 88.7% 48.4%',
    brand50: '#f0f9ff',
    brand100: '#e0f2fe',
    brand200: '#bae6fd',
    brand500: '#0ea5e9',
    brand600: '#0284c7',
    brand700: '#0369a1',
    brandBtnBg: '#0369a1',
    brandContrast: '#ffffff',
    brandRing: 'rgba(2, 132, 199, 0.25)',
  },
  {
    id: 'crimson',
    label: 'Classic Crimson',
    swatchHex: '#DC2626',
    primaryHslLight: '0 72.2% 50.6%',
    primaryHslDark: '0 84.2% 60.2%',
    brand50: '#fef2f2',
    brand100: '#fee2e2',
    brand200: '#fecaca',
    brand500: '#ef4444',
    brand600: '#dc2626',
    brand700: '#b91c1c',
    brandBtnBg: '#dc2626',
    brandContrast: '#ffffff',
    brandRing: 'rgba(220, 38, 38, 0.25)',
  },
  {
    id: 'slate',
    label: 'Slate',
    swatchHex: '#334155',
    primaryHslLight: '215.3 25% 26.7%',
    primaryHslDark: '215.4 16.3% 56.9%',
    brand50: '#f1f5f9',
    brand100: '#e2e8f0',
    brand200: '#cbd5e1',
    brand500: '#64748b',
    brand600: '#334155',
    brand700: '#1e293b',
    brandBtnBg: '#334155',
    brandContrast: '#ffffff',
    brandRing: 'rgba(51, 65, 85, 0.25)',
  },
];

export function resolveAccentPalette(paletteId?: string): AccentPaletteDefinition {
  return (
    ACCENT_PALETTES.find((p) => p.id === paletteId) ||
    ACCENT_PALETTES.find((p) => p.id === DEFAULT_BRAND_ACCENT_ID) ||
    ACCENT_PALETTES[0]
  );
}

export const DEFAULT_FOREIGN_CURRENCIES: ForeignCurrencyConfig[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', rateToInr: 84.5, decimals: 2, isActive: true },
  { code: 'EUR', name: 'Euro', symbol: '€', rateToInr: 91.2, decimals: 2, isActive: true },
  { code: 'GBP', name: 'British Pound', symbol: '£', rateToInr: 107.4, decimals: 2, isActive: true },
  { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ', rateToInr: 23.0, decimals: 2, isActive: true },
  { code: 'SAR', name: 'Saudi Riyal', symbol: '﷼', rateToInr: 22.5, decimals: 2, isActive: true },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', rateToInr: 63.1, decimals: 2, isActive: true },
];

export const DEFAULT_SETTINGS_MAP: SettingsMap = {
  // 1. GENERAL & GLOBAL TYPOGRAPHY
  app_theme_mode: 'light',
  app_show_theme_button_topbar: '0',
  app_accent_palette: DEFAULT_BRAND_ACCENT_ID,
  app_text_size: 'comfortable',
  app_font_scale_pct: '112.5', // Phase 38 global accessible default (112.5%)
  app_sidebar_font_px: '15.5', // Phase 38 sidebar large default (15.5px)
  app_font_family: 'inter', // 'inter' | 'jakarta' | 'roboto' | 'system' | 'mono'
  app_table_density: 'comfortable', // 'comfortable' | 'compact'
  app_screen_scale: '100%',
  app_sidebar_size: 'large',
  app_keep_sidebar_expanded: '0',
  sidebarSubmenusExpandedByDefault: '0',
  settings_auto_collapse_sidebar: '1', // 1 = auto-collapse left sidebar when opening Settings
  sidebar_collapse_on_blank_click: '1', // 1 = collapse expanded sidebar when clicking empty blank space
  sidebar_long_menu_mode: 'multiline', // 'multiline' | 'marquee' | 'compact'
  fy_start_month: '4', // '1'..'12' (4 = April Indian FY default)
  fy_start_day: '1', // '1'..'28'
  app_industry_preset: 'retail', // 'retail' | 'wholesale' | 'services' | 'pharmacy' | 'restaurant'
  sidebar_show_online_store: '1',
  sidebar_show_marketing: '1',
  sidebar_show_utilities: '1',
  sidebar_show_accounting: '1',
  sidebar_show_reports: '1',
  sidebar_show_manufacturing: '1',
  store_show_order_badge: '1',
  store_show_orders_under_sales: '1',
  app_sidebar_menu_order: '',
  sidebar_default_route_online_store: 'online-store-designer',
  app_startup_page: 'dashboard',
  default_period_home: 'this_month', // 'today' | 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'half_year' | 'this_year'
  default_period_sales: 'this_month',
  default_period_purchase: 'this_month',
  default_period_reports: 'this_month', // + 'this_fy' | 'all_time'
  default_period_accounting: 'this_year',
  app_number_system: 'indian', // 'indian' | 'international'
  app_date_format: 'DD-MM-YYYY', // 'DD-MM-YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'DD MMM YYYY'
  app_amount_decimals: '2',
  app_qty_decimals: '2',
  app_currency_symbol: '₹',
  app_multi_firm_enabled: '1',
  app_godowns_enabled: '1',
  app_inactivity_lock_mins: '0', // '0' = Never
  app_passcode_enabled: '0',
  startup_default_user_id: 'last', // 'last' | 'owner' | '<user_id>'
  owner_require_password_on_startup: '0', // '0' = OFF by default; only prompt Owner PIN/Password on launch when enabled
  app_auto_backup: '1',
  app_audit_trail: '1',
  app_gstin_validation_enabled: '1',

  // 2. TRANSACTION
  txn_header_invoice_no: '1',
  txn_reset_seq_yearly: '0',
  txn_default_payment_mode: 'CASH', // 'CASH' | 'UPI' | 'BANK' | 'CREDIT'
  txn_default_due_days: '0',
  txn_cash_sale_default: '0',
  autoFocusItemsAfterParty: '1',
  confirmCloseVoucher: '1',
  txn_allow_zero_value: '0',
  txn_merge_duplicate_items: '0',
  txn_header_add_time: '1',
  txn_po_details: '1',
  txn_eway_bill: '1',
  txn_show_shipping_address: '1',
  txn_show_salesman: '1',
  txn_show_mrp_column: '1',
  txn_show_discount_column: '1',
  txn_item_free_qty: '0',
  txn_show_last_sale_price: '1',
  txn_item_show_profit: '1',
  txn_show_purchase_price: '1',
  txn_item_tax_inclusive: '1',
  txn_round_off: '1',
  txn_round_off_method: 'nearest_1', // 'nearest_1' | 'ceil_1' | 'floor_1' | 'nearest_050' | 'nearest_5'
  txn_billing_mode: 'full',
  txn_enable_estimate: '1',
  txn_enable_proforma: '1',
  txn_enable_orders: '1',
  txn_enable_delivery_challan: '1',
  txn_block_negative_stock: '0',
  txn_mandatory_phone_credit: '0',
  txn_default_sale_terms:
    '1. Goods once sold will not be taken back.\n2. Subject to local jurisdiction.\n3. Interest @ 18% p.a. will be charged on overdue bills.',
  txn_default_estimate_terms:
    '1. Quotation valid for 15 days from date of issue.\n2. GST extra as applicable at time of dispatch.',

  // 3. POS & HARDWARE
  pos_auto_print_receipt: '0',
  pos_auto_open_whatsapp: '0',
  pos_beep_on_scan: '1',
  pos_default_view_mode: 'grid', // 'grid' | 'table'
  pos_show_quick_tenders: '1',
  pos_allow_price_edit: '1',
  pos_max_discount_pct: '25',
  pos_scanner_mode: 'keyboard_wedge', // 'keyboard_wedge' | 'manual'
  pos_scanner_suffix: 'Enter', // 'Enter' | 'Tab'
  pos_scanner_debounce_ms: '60',
  pos_cash_drawer_kick: 'disabled', // 'disabled' | 'before_print' | 'after_print'
  pos_weighing_scale_enabled: '0',
  pos_weighing_scale_prefix: '20',

  // 5. TAXES & GST
  tax_enable_gst: '1',
  tax_gst_registration_type: 'regular', // 'regular' | 'composition' | 'unregistered'
  tax_composition_scheme: '0',
  tax_default_item_tax_type: '1', // '1' = Exclusive, '2' = Inclusive
  tax_place_of_supply: '1',
  default_place_of_supply: 'auto', // 'auto' (Use Company State) | canonical e.g. '29-Karnataka'
  auto_detect_state_from_gstin: '1', // '1' = ON (default), '0' = OFF
  tax_enable_hsn: '1',
  tax_hsn_min_digits: '4', // '4' | '6' | '8'
  tax_reverse_charge: '0',
  tax_enable_cess: '1',
  tax_enable_tds: '0',
  tax_default_tds_rate: '1',
  tax_enable_tcs: '0',
  tax_default_tcs_rate: '0.1',
  tax_eway_threshold_amount: '50000',
  tax_eway_warn_exceed: '1',
  tax_einvoice_irn_enabled: '1',

  // 6. TRANSACTION MESSAGE
  txn_msg_master_enabled: '0', // Master kill-switch OFF by default until user enables auto-transaction messaging
  msg_preferred_channel: 'whatsapp', // 'whatsapp' | 'email'
  msg_auto_attach_pdf: '1',
  msg_trigger_sale_invoice: '1',
  msg_trigger_pos_receipt: '0',
  msg_trigger_payment_in: '1',
  msg_trigger_payment_out: '0',
  msg_trigger_sale_order: '1',
  msg_trigger_challan: '1',
  msg_trigger_overdue_reminder: '1',
  msg_tpl_sale:
    'Hello {party_name},\nThank you for shopping with {company_name}!\n• Invoice #: {invoice_no}\n• Date: {date}\n• Total Amount: ₹{amount}\n• Received: ₹{received}\n• Balance Due: ₹{balance}\nPay via UPI: {upi_id}',
  msg_tpl_payment_in:
    'Hello {party_name},\nWe have received your payment for {company_name}:\n• Receipt #: {invoice_no}\n• Date: {date}\n• Amount Received: ₹{received}\n• Remaining Balance: ₹{balance}\nThank you!',
  msg_tpl_estimate:
    'Hello {party_name},\nHere is your quotation / estimate from {company_name}:\n• Ref #: {invoice_no}\n• Date: {date}\n• Estimated Total: ₹{amount}\nLet us know to confirm your order!',
  msg_tpl_reminder:
    'Dear {party_name},\nFriendly payment reminder from {company_name}.\n• Outstanding Balance: ₹{balance}\n• Reference: {invoice_no} ({date})\nPlease remit at your earliest convenience. UPI ID: {upi_id}',

  // 7. PARTY
  party_grouping: '1',
  party_shipping_address: '1',
  party_unique_phone: '0',
  party_unique_gstin: '1',
  party_validate_gstin_checksum: '1',
  party_custom_fields_enabled: '1',
  party_default_credit_limit: '0',
  party_default_credit_days: '15',
  party_credit_limit_action: 'warn', // 'warn' | 'block'
  party_payment_reminder: '1',
  party_reminder_overdue_days: '7',
  party_loyalty_points: '0',
  party_loyalty_spend_per_point: '100',
  party_loyalty_rupees_per_point: '1',
  party_loyalty_min_redeem: '50',

  // 8. ITEM & INVENTORY
  item_wholesale_price_enabled: '1',
  item_mrp_enabled: '1',
  item_secondary_units_enabled: '1',
  item_category_brand_enabled: '1',
  item_description_enabled: '1',
  item_block_adhoc_creation: '0',
  item_negative_stock_behavior: 'warn', // 'allow' | 'warn' | 'block'
  app_stop_negative_stock: '0',
  app_default_warehouse_id: '1',
  item_batch_tracking: '1',
  item_expiry_lead_days: '30',
  item_serial_tracking: '1',
  item_low_stock_dialog: '1',
  item_barcode_scanning: '1',
  item_valuation_method: 'weighted_avg', // 'weighted_avg' | 'fifo' | 'last_purchase'

  // 9. ACCOUNTING
  acc_enabled: '1',
  acc_fiscal_year_start_month: '4', // '4' (April) | '1' (January)
  acc_lock_before_date: '',
  acc_auto_post_journals: '1',
  acc_cost_centers_enabled: '0',
  acc_require_jv_narration: '1',
  acc_show_gstr1_errors: '1',
  acc_default_cash_account_id: '1',
  acc_default_bank_account_id: '1',

  // 10. MULTI CURRENCY
  currency_multi_enabled: '0',
  currency_base_code: 'INR',
  currency_live_exchange: '0',
  currency_auto_forex_gain_loss: '1',
  currency_enable_sales: '1',
  currency_enable_purchase: '1',
  currency_enable_pos: '1',
  currency_enable_reports: '1',
  currency_display_mode: 'dual_currency', // 'dual_currency' | 'foreign_primary' | 'base_only'
  currency_rates_json: JSON.stringify(DEFAULT_FOREIGN_CURRENCIES),

  // 12. KEYBOARD SHORTCUTS
  shortcuts_show_button_hints: '1',
  shortcuts_enable_function_keys: '1',
  shortcuts_double_esc_exit: '1', // '1' = Double-press Esc to close full-screen bill/POS pages
  shortcuts_custom_bindings_json: '[]',

  // 13. MARKETING & ONLINE STORE
  wa_privacy_mask_header: '0', // 1 = mask middle digits (+91 808••••416)
  wa_auto_reconnect: '1', // 1 = silently restore saved session on boot
  wa_multi_account_enabled: '0', // 0 = single account, 1 = multi-account pool + automatic failover
  store_live_phone_preview_width: '310', // 260..420 px
  store_default_orders_date_filter: 'ALL', // 'ALL' | 'TODAY' | 'THIS_WEEK' | 'THIS_MONTH'
  store_currency_symbol: '₹',
  store_show_stock_badges: '1',
  store_auto_sync_interval_sec: '15', // '15' | '30' | '60'

  // 14. SECURITY & ACCESS EXTRAS
  security_mode: 'NONE',
  hide_cost_for_counter_staff: '1',
};

const FONT_FAMILY_STACKS: Record<string, string> = {
  inter: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  jakarta: "'Plus Jakarta Sans', 'Inter', 'Segoe UI', system-ui, sans-serif",
  roboto: "'Roboto', 'Segoe UI', Helvetica, Arial, sans-serif",
  system: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
  mono: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
};

export function shouldAutoSendTxnMessage(settings: SettingsMap, triggerKey?: string): boolean {
  if (settings.txn_msg_master_enabled !== '1') return false;
  if (triggerKey && settings[triggerKey] === '0') return false;
  return true;
}

export function applySettingsToDocument(settings: SettingsMap): void {
  if (typeof document === 'undefined') return;

  // Theme
  const rawTheme = settings.app_theme_mode;
  const isDark =
    rawTheme === 'dark'
      ? true
      : rawTheme === 'light'
        ? false
        : typeof window !== 'undefined' &&
          window.matchMedia?.('(prefers-color-scheme: dark)').matches;

  if (rawTheme === 'dark' || rawTheme === 'light' || rawTheme === 'system') {
    const targetTheme = isDark ? 'dark' : 'light';
    if (
      useUIStore.getState().theme !== targetTheme ||
      document.documentElement.classList.contains('dark') !== isDark
    ) {
      useUIStore.getState().setTheme(targetTheme, false);
    }
  }

  // Brand accent palette — unified CSS-variable scale (--brand-* + --primary/--ring)
  const paletteId = settings.app_accent_palette || DEFAULT_BRAND_ACCENT_ID;
  const pal = resolveAccentPalette(paletteId);
  const rootStyle = document.documentElement.style;
  const currentDark = document.documentElement.classList.contains('dark');
  const hsl = currentDark ? pal.primaryHslDark : pal.primaryHslLight;
  rootStyle.setProperty('--primary', hsl);
  rootStyle.setProperty('--ring', hsl);
  rootStyle.setProperty('--brand-50', currentDark ? `color-mix(in srgb, ${pal.brand500} 14%, #0f172a)` : pal.brand50);
  rootStyle.setProperty('--brand-100', currentDark ? `color-mix(in srgb, ${pal.brand500} 22%, #0f172a)` : pal.brand100);
  rootStyle.setProperty('--brand-200', currentDark ? `color-mix(in srgb, ${pal.brand500} 36%, #0f172a)` : pal.brand200);
  rootStyle.setProperty('--brand-500', pal.brand500);
  rootStyle.setProperty('--brand-600', currentDark ? pal.brand500 : pal.brand600);
  rootStyle.setProperty('--brand-700', currentDark ? pal.brand600 : pal.brand700);
  rootStyle.setProperty('--brand-btn-bg', currentDark ? pal.brand600 : pal.brandBtnBg);
  rootStyle.setProperty('--brand-contrast', pal.brandContrast);
  rootStyle.setProperty('--brand-ring', pal.brandRing);
  document.documentElement.setAttribute('data-accent', pal.id);

  // Screen zoom scale
  const scale = settings.app_screen_scale || '100%';
  (rootStyle as any).zoom = scale;

  // Global typography & sidebar accessibility scaling
  const rawPct = parseFloat(settings.app_font_scale_pct || '');
  const resolvedPct = Number.isFinite(rawPct) && rawPct >= 85 && rawPct <= 150 ? rawPct : 112.5;
  rootStyle.setProperty('--app-font-scale', `${resolvedPct}%`);
  rootStyle.fontSize = `${resolvedPct}%`;

  const rawSidebarPx = parseFloat(settings.app_sidebar_font_px || '');
  const resolvedSidebarPx = Number.isFinite(rawSidebarPx) && rawSidebarPx >= 11 && rawSidebarPx <= 22 ? rawSidebarPx : 15.5;
  rootStyle.setProperty('--sidebar-font-size', `${resolvedSidebarPx}px`);

  const fontId = settings.app_font_family || 'inter';
  rootStyle.setProperty('--app-font-family', FONT_FAMILY_STACKS[fontId] || FONT_FAMILY_STACKS.inter);

  const density = settings.app_table_density === 'compact' ? 'compact' : 'comfortable';
  document.documentElement.setAttribute('data-table-density', density);

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(
      'setting_app_show_theme_button_topbar',
      settings.app_show_theme_button_topbar === '1' ? '1' : '0'
    );
    localStorage.setItem(
      'setting_settings_auto_collapse_sidebar',
      settings.settings_auto_collapse_sidebar === '0' ? '0' : '1'
    );
    localStorage.setItem(
      'setting_txn_msg_master_enabled',
      settings.txn_msg_master_enabled === '1' ? '1' : '0'
    );
  }

  // Text size & sidebar size sync cleanly (derive from resolvedPct so app_font_scale_pct is single source of truth)
  const derivedTxtSize: TextSizeOption =
    resolvedPct < 104 ? 'compact' : resolvedPct >= 118 ? 'large' : 'comfortable';
  const txtSize = (settings.app_text_size as TextSizeOption | undefined) || derivedTxtSize;
  if (
    ['compact', 'comfortable', 'large', 'extra-large'].includes(derivedTxtSize) &&
    useUIStore.getState().textSize !== (settings.app_font_scale_pct ? derivedTxtSize : txtSize)
  ) {
    useUIStore.getState().setTextSize(settings.app_font_scale_pct ? derivedTxtSize : txtSize);
  }
  const sbSize = settings.app_sidebar_size as SidebarSizeOption | undefined;
  if (
    sbSize &&
    ['standard', 'large', 'extra-large'].includes(sbSize) &&
    useUIStore.getState().sidebarSize !== sbSize
  ) {
    useUIStore.getState().setSidebarSize(sbSize);
  }
}

interface AppSettingsState {
  settings: SettingsMap;
  prefixes: DocumentPrefixConfig[];
  loaded: boolean;
  isSaving: boolean;
  lastSavedKey: string | null;
  lastSavedAt: number | null;

  loadAllSettings: () => Promise<void>;
  setSetting: (key: string, value: string | boolean | number) => Promise<void>;
  setManySettings: (entries: Record<string, string>) => Promise<void>;
  updatePrefix: (voucherType: number, prefixVal: string, sequenceNum?: number) => Promise<boolean>;
  resetKeysToDefaults: (keys: string[]) => Promise<void>;
  exportSettingsProfileJson: () => string;
  importSettingsProfileJson: (jsonText: string) => Promise<{ success: boolean; count: number; error?: string }>;

  getBool: (key: string, fallback?: boolean) => boolean;
  getVal: (key: string, fallback?: string) => string;
  getNum: (key: string, fallback?: number) => number;
}

const getCachedInitialSettings = (): SettingsMap => {
  const base: SettingsMap = { ...DEFAULT_SETTINGS_MAP };
  if (typeof localStorage !== 'undefined') {
    try {
      const cachedSettingTheme = localStorage.getItem('setting_app_theme_mode');
      const cachedUiTheme = localStorage.getItem('billing_theme_v2');
      if (cachedSettingTheme === 'dark' || cachedSettingTheme === 'light' || cachedSettingTheme === 'system') {
        base.app_theme_mode = cachedSettingTheme;
      } else if (cachedUiTheme === 'dark' || cachedUiTheme === 'light') {
        base.app_theme_mode = cachedUiTheme;
      }
    } catch {
      // ignore storage errors
    }
  }
  return base;
};

export const useAppSettingsStore = create<AppSettingsState>((set, get) => ({
  settings: getCachedInitialSettings(),
  prefixes: [],
  loaded: false,
  isSaving: false,
  lastSavedKey: null,
  lastSavedAt: null,

  loadAllSettings: async () => {
    try {
      const api = typeof window !== 'undefined' ? window.api : undefined;
      const [rawMap, prefixList] = await Promise.all([
        api?.getAllSettings ? api.getAllSettings() : api?.getSettings?.() || Promise.resolve({}),
        api?.listDocumentPrefixes ? api.listDocumentPrefixes() : Promise.resolve([]),
      ]);

      const typedRaw = (rawMap || {}) as SettingsMap;
      const merged: SettingsMap = {
        ...DEFAULT_SETTINGS_MAP,
        ...typedRaw,
      };

      // Preserve user's active local theme preference if SQLite app_theme_mode was not yet saved
      if (!typedRaw.app_theme_mode && typeof localStorage !== 'undefined') {
        const cachedUiTheme = localStorage.getItem('billing_theme_v2');
        if (cachedUiTheme === 'dark' || cachedUiTheme === 'light') {
          merged.app_theme_mode = cachedUiTheme;
        }
      }

      // One-time migration: promote legacy default (royal_blue / unset) to Royal Indigo (#4f46e5) once
      if (typeof localStorage !== 'undefined' && !localStorage.getItem(ROYAL_INDIGO_MIGRATION_KEY)) {
        const currentAcc = String(merged.app_accent_palette || '').trim();
        if (!currentAcc || currentAcc === 'royal_blue') {
          merged.app_accent_palette = DEFAULT_BRAND_ACCENT_ID;
          if (api?.setSetting) {
            void api.setSetting('app_accent_palette', DEFAULT_BRAND_ACCENT_ID);
          }
        }
        localStorage.setItem(ROYAL_INDIGO_MIGRATION_KEY, '1');
      }

      // Legacy migration sync between item_negative_stock_behavior and app_stop_negative_stock
      if (typedRaw.app_stop_negative_stock === '1' && !typedRaw.item_negative_stock_behavior) {
        merged.item_negative_stock_behavior = 'block';
      }

      if (typeof localStorage !== 'undefined') {
        Object.entries(merged).forEach(([k, v]) => {
          localStorage.setItem('setting_' + k, String(v ?? ''));
        });
      }

      applySettingsToDocument(merged);

      // Sync configured default time periods to Dashboard & Reports stores on initial hydrate
      void import('./dashboard.store').then(({ useDashboardStore }) => {
        const homePeriod = merged.default_period_home as any;
        if (homePeriod && useDashboardStore.getState().selectedGraphPeriod !== homePeriod) {
          void useDashboardStore.getState().setGraphPeriod(homePeriod);
        }
      });
      void import('./reports.store').then(({ useReportsStore }) => {
        const repPeriod = merged.default_period_reports as any;
        if (repPeriod && useReportsStore.getState().preset !== repPeriod) {
          useReportsStore.getState().setDatePreset(repPeriod);
        }
      });

      set({
        settings: merged,
        prefixes: Array.isArray(prefixList) ? prefixList : [],
        loaded: true,
      });
    } catch (err) {
      console.error('[SettingsStore] loadAllSettings error:', err);
      set({ loaded: true });
    }
  },

  setSetting: async (key, value) => {
    const strVal =
      typeof value === 'boolean' ? (value ? '1' : '0') : String(value ?? '');

    const prevSettings = get().settings;
    const nextSettings: SettingsMap = { ...prevSettings, [key]: strVal };

    // Keep paired keys synchronized
    const extraUpdates: Record<string, string> = { [key]: strVal };
    if (key === 'item_negative_stock_behavior') {
      const stopVal = strVal === 'block' ? '1' : '0';
      nextSettings.app_stop_negative_stock = stopVal;
      extraUpdates.app_stop_negative_stock = stopVal;
    } else if (key === 'app_stop_negative_stock') {
      const behVal = strVal === '1' ? 'block' : 'warn';
      nextSettings.item_negative_stock_behavior = behVal;
      extraUpdates.item_negative_stock_behavior = behVal;
    } else if (key === 'app_keep_sidebar_expanded') {
      nextSettings.sidebarSubmenusExpandedByDefault = strVal;
      extraUpdates.sidebarSubmenusExpandedByDefault = strVal;
    } else if (key === 'tax_gst_registration_type') {
      const compVal = strVal === 'composition' ? '1' : '0';
      nextSettings.tax_composition_scheme = compVal;
      extraUpdates.tax_composition_scheme = compVal;
    } else if (key === 'app_currency_symbol') {
      const symToCode: Record<string, string> = {
        '₹': 'INR',
        '$': 'USD',
        '€': 'EUR',
        '£': 'GBP',
        'د.إ': 'AED',
        AED: 'AED',
        'S$': 'SGD',
      };
      const matchedCode = symToCode[strVal.trim()];
      if (matchedCode) {
        nextSettings.currency_base_code = matchedCode;
        extraUpdates.currency_base_code = matchedCode;
        const matchedNumSys = matchedCode === 'INR' ? 'indian' : 'international';
        if (prevSettings.app_currency_symbol !== strVal) {
          nextSettings.app_number_system = matchedNumSys;
          extraUpdates.app_number_system = matchedNumSys;
        }
      }
    } else if (key === 'currency_base_code') {
      const codeToSym: Record<string, string> = {
        INR: '₹',
        USD: '$',
        EUR: '€',
        GBP: '£',
        AED: 'د.إ',
        SGD: 'S$',
      };
      const upper = strVal.trim().toUpperCase();
      const matchedSym = codeToSym[upper];
      if (matchedSym) {
        nextSettings.app_currency_symbol = matchedSym;
        extraUpdates.app_currency_symbol = matchedSym;
      }
      if (prevSettings.currency_base_code !== strVal) {
        const matchedNumSys = upper === 'INR' ? 'indian' : 'international';
        nextSettings.app_number_system = matchedNumSys;
        extraUpdates.app_number_system = matchedNumSys;
      }
    } else if (key === 'txn_default_sale_terms') {
      void import('./print.store').then(({ usePrintStore }) => {
        if (usePrintStore.getState().config.defaultTerms !== strVal) {
          usePrintStore.getState().updateConfig({ defaultTerms: strVal });
        }
      });
    }

    if (typeof localStorage !== 'undefined') {
      Object.entries(extraUpdates).forEach(([k, v]) => {
        localStorage.setItem('setting_' + k, v);
      });
      if (key === 'app_keep_sidebar_expanded') {
        localStorage.setItem('sidebarSubmenusExpandedByDefault', strVal === '1' ? 'true' : 'false');
      }
    }

    applySettingsToDocument(nextSettings);
    set({ settings: nextSettings, isSaving: true });

    try {
      const api = typeof window !== 'undefined' ? window.api : undefined;
      if (Object.keys(extraUpdates).length > 1 && api?.setManySettings) {
        await api.setManySettings(extraUpdates);
      } else {
        for (const [k, v] of Object.entries(extraUpdates)) {
          await api?.setSetting?.(k, v);
        }
      }

      if (key === 'app_keep_sidebar_expanded') {
        window.dispatchEvent(new Event('sidebarSubmenusPreferenceChanged'));
      }
      if (key === 'default_period_home') {
        void import('./dashboard.store').then(({ useDashboardStore }) => {
          void useDashboardStore.getState().setGraphPeriod(strVal as any);
        });
      } else if (key === 'default_period_reports') {
        void import('./reports.store').then(({ useReportsStore }) => {
          useReportsStore.getState().setDatePreset(strVal as any);
        });
      }
      window.dispatchEvent(
        new CustomEvent('bgs:settings-changed', {
          detail: { keys: Object.keys(extraUpdates), settings: nextSettings },
        })
      );

      set({
        isSaving: false,
        lastSavedKey: key,
        lastSavedAt: Date.now(),
      });
    } catch (err) {
      console.error('[SettingsStore] setSetting error:', err);
      set({ isSaving: false });
    }
  },

  setManySettings: async (entries) => {
    const nextSettings: SettingsMap = { ...get().settings, ...entries };
    if (typeof localStorage !== 'undefined') {
      Object.entries(entries).forEach(([k, v]) => {
        localStorage.setItem('setting_' + k, String(v ?? ''));
      });
    }
    applySettingsToDocument(nextSettings);
    set({ settings: nextSettings, isSaving: true });

    try {
      await window.api?.setManySettings?.(entries);
      window.dispatchEvent(
        new CustomEvent('bgs:settings-changed', {
          detail: { keys: Object.keys(entries), settings: nextSettings },
        })
      );
      set({
        isSaving: false,
        lastSavedKey: 'batch',
        lastSavedAt: Date.now(),
      });
    } catch (err) {
      console.error('[SettingsStore] setManySettings error:', err);
      set({ isSaving: false });
    }
  },

  updatePrefix: async (voucherType, prefixVal, sequenceNum) => {
    try {
      const res = await window.api?.updateDocumentPrefix?.(voucherType, prefixVal, sequenceNum);
      if (res?.success && res.prefixes) {
        const updated = res.prefixes.find((p) => p.voucher_type === voucherType);
        if (updated) {
          const next = { ...get().settings, [updated.setting_key]: updated.prefix_val };
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('setting_' + updated.setting_key, updated.prefix_val);
          }
          set({
            prefixes: res.prefixes,
            settings: next,
            lastSavedKey: updated.setting_key,
            lastSavedAt: Date.now(),
          });
        } else {
          set({ prefixes: res.prefixes, lastSavedAt: Date.now() });
        }
        return true;
      }
      return false;
    } catch (err) {
      console.error('[SettingsStore] updatePrefix error:', err);
      return false;
    }
  },

  resetKeysToDefaults: async (keys) => {
    const batch: Record<string, string> = {};
    for (const k of keys) {
      if (k in DEFAULT_SETTINGS_MAP) {
        batch[k] = DEFAULT_SETTINGS_MAP[k];
      }
    }
    if (Object.keys(batch).length > 0) {
      await get().setManySettings(batch);
    }
  },

  exportSettingsProfileJson: () => {
    const { settings, prefixes } = get();
    return JSON.stringify(
      {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        settings,
        prefixes,
      },
      null,
      2
    );
  },

  importSettingsProfileJson: async (jsonText) => {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || typeof parsed.settings !== 'object') {
        return { success: false, count: 0, error: 'Invalid settings profile JSON structure.' };
      }
      const cleanEntries: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed.settings)) {
        if (typeof k === 'string' && k.length > 0 && k.length <= 200) {
          cleanEntries[k] = String(v ?? '');
        }
      }
      await get().setManySettings(cleanEntries);

      if (Array.isArray(parsed.prefixes)) {
        for (const p of parsed.prefixes) {
          if (typeof p?.voucher_type === 'number' && typeof p?.prefix_val === 'string') {
            await get().updatePrefix(p.voucher_type, p.prefix_val, p.sequence_num);
          }
        }
      }

      return { success: true, count: Object.keys(cleanEntries).length };
    } catch (err: any) {
      return { success: false, count: 0, error: err?.message || 'Failed to parse JSON profile.' };
    }
  },

  getBool: (key, fallback = false) => {
    const raw = get().settings[key];
    if (raw === undefined) {
      const def = DEFAULT_SETTINGS_MAP[key];
      if (def !== undefined) return def === '1' || def === 'true';
      return fallback;
    }
    return raw === '1' || raw === 'true';
  },

  getVal: (key, fallback = '') => {
    const raw = get().settings[key];
    if (raw !== undefined) return raw;
    if (DEFAULT_SETTINGS_MAP[key] !== undefined) return DEFAULT_SETTINGS_MAP[key];
    return fallback;
  },

  getNum: (key, fallback = 0) => {
    const raw = get().getVal(key, String(fallback));
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  },
}));
