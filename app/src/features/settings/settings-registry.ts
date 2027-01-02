export type SettingsCategoryId =
  | 'general'
  | 'theme'
  | 'taskbar-sidebar'
  | 'transaction'
  | 'pos'
  | 'print'
  | 'taxes'
  | 'eway-bill'
  | 'message'
  | 'marketing-store'
  | 'party'
  | 'item'
  | 'accounting'
  | 'multi-currency'
  | 'security-access'
  | 'api-settings'
  | 'shortcuts';

export type SettingsGroupId = 'workspace' | 'billing' | 'catalog' | 'system';

export interface SettingsGroupMeta {
  id: SettingsGroupId;
  label: string;
}

export const SETTINGS_GROUPS: SettingsGroupMeta[] = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'billing', label: 'Billing & Sales' },
  { id: 'catalog', label: 'Catalog & Books' },
  { id: 'system', label: 'System' },
];

export interface SettingsCategoryMeta {
  id: SettingsCategoryId;
  group: SettingsGroupId;
  label: string;
  subtitle: string;
  keys: string[];
}

export interface SettingsSearchItem {
  key: string;
  category: SettingsCategoryId;
  section: string;
  title: string;
  description: string;
  keywords: string;
}

export const SETTINGS_CATEGORIES: SettingsCategoryMeta[] = [
  {
    id: 'general',
    group: 'workspace',
    label: 'General',
    subtitle: 'Business identity, regional formats, startup page, and default time periods',
    keys: [
      'app_startup_page',
      'app_number_system',
      'app_date_format',
      'app_amount_decimals',
      'app_qty_decimals',
      'default_period_home',
      'default_period_sales',
      'default_period_purchase',
      'default_period_reports',
      'default_period_accounting',
    ],
  },
  {
    id: 'theme',
    group: 'workspace',
    label: 'Theme',
    subtitle: 'Light, Dark, or System mode, accent palette, typography, density, and zoom',
    keys: [
      'app_theme_mode',
      'app_show_theme_button_topbar',
      'app_accent_palette',
      'app_font_scale_pct',
      'app_font_family',
      'app_table_density',
      'app_screen_scale',
    ],
  },
  {
    id: 'taskbar-sidebar',
    group: 'workspace',
    label: 'Taskbar & Sidebar',
    subtitle: 'Left navigation order, font sizing, visibility, and default first sub-pages',
    keys: [
      'app_sidebar_font_px',
      'app_sidebar_size',
      'sidebar_long_menu_mode',
      'app_keep_sidebar_expanded',
      'settings_auto_collapse_sidebar',
      'sidebar_collapse_on_blank_click',
      'sidebar_show_online_store',
      'sidebar_show_marketing',
      'sidebar_show_accounting',
      'sidebar_show_reports',
      'sidebar_show_utilities',
      'sidebar_show_manufacturing',
      'store_show_order_badge',
      'store_show_orders_under_sales',
      'app_sidebar_menu_order',
      'sidebar_default_route_dashboard',
      'sidebar_default_route_parties',
      'sidebar_default_route_items',
      'sidebar_default_route_sales',
      'sidebar_default_route_purchases',
      'sidebar_default_route_banking',
      'sidebar_default_route_inventory',
      'sidebar_default_route_accounting',
      'sidebar_default_route_reports',
      'sidebar_default_route_online_store',
      'sidebar_default_route_marketing',
      'sidebar_default_route_utilities',
      'sidebar_default_route_sync',
      'sidebar_default_route_activity_logs',
      'sidebar_default_route_settings',
    ],
  },
  {
    id: 'transaction',
    group: 'billing',
    label: 'Transaction',
    subtitle: 'Billing modules, form behavior, voucher columns, rounding, terms & prefixes',
    keys: [
      'txn_enable_estimate',
      'txn_enable_orders',
      'txn_enable_delivery_challan',
      'txn_cash_sale_default',
      'autoFocusItemsAfterParty',
      'confirmCloseVoucher',
      'txn_allow_zero_value',
      'txn_merge_duplicate_items',
      'txn_default_payment_mode',
      'txn_default_due_days',
      'txn_eway_bill',
      'txn_show_salesman',
      'txn_show_mrp_column',
      'txn_show_discount_column',
      'txn_item_free_qty',
      'txn_item_show_profit',
      'txn_header_add_time',
      'txn_round_off',
      'txn_default_sale_terms',
      'txn_default_estimate_terms',
    ],
  },
  {
    id: 'pos',
    group: 'billing',
    label: 'POS & Hardware',
    subtitle: 'Counter POS print routing, checkout automation, quick tenders & price lock',
    keys: [
      'pos_default_print_mode',
      'pos_auto_print_receipt',
      'pos_auto_open_whatsapp',
      'pos_beep_on_scan',
      'pos_show_quick_tenders',
      'pos_allow_price_edit',
      'pos_default_view_mode',
      'pos_max_discount_pct',
    ],
  },
  {
    id: 'print',
    group: 'billing',
    label: 'Print & Templates',
    subtitle: 'Regular A4/A5 & 58mm/80mm thermal invoice designer, UPI QR, logo & headings',
    keys: [],
  },
  {
    id: 'taxes',
    group: 'billing',
    label: 'Taxes & GST',
    subtitle: 'Firm GST registration summary & active GST tax rate slabs (kb_tax_codes)',
    keys: [],
  },
  {
    id: 'eway-bill',
    group: 'billing',
    label: 'E-Way Bill',
    subtitle: 'Form GST EWB-01 printing, free NIC Bulk JSON export & optional BYOK Direct GSP API (off by default)',
    keys: ['api_eway_bill_enabled'],
  },
  {
    id: 'message',
    group: 'billing',
    label: 'Transaction Messages',
    subtitle: 'Automated WhatsApp & Email dispatch triggers, PDF attachment & custom templates',
    keys: [
      'txn_msg_master_enabled',
      'msg_preferred_channel',
      'msg_auto_attach_pdf',
      'msg_trigger_sale_invoice',
      'msg_trigger_pos_receipt',
      'msg_trigger_payment_in',
      'msg_trigger_payment_out',
      'msg_trigger_sale_order',
      'msg_trigger_challan',
      'msg_trigger_overdue_reminder',
      'msg_tpl_sale',
      'msg_tpl_payment_in',
      'msg_tpl_estimate',
      'msg_tpl_reminder',
    ],
  },
  {
    id: 'marketing-store',
    group: 'billing',
    label: 'Marketing & Store',
    subtitle: 'WhatsApp header masking, multi-account failover & Online Store display preferences',
    keys: [
      'wa_privacy_mask_header',
      'wa_auto_reconnect',
      'wa_multi_account_enabled',
      'store_live_phone_preview_width',
      'store_default_orders_date_filter',
    ],
  },
  {
    id: 'party',
    group: 'catalog',
    label: 'Parties',
    subtitle: 'Customer loyalty points earning & POS redemption rules',
    keys: [
      'party_loyalty_points',
      'party_loyalty_rupees_per_point',
      'party_loyalty_min_redeem',
    ],
  },
  {
    id: 'item',
    group: 'catalog',
    label: 'Items & Inventory',
    subtitle: 'Ad-hoc item rules, multi-godown transfers, default warehouse & batch tracking',
    keys: [
      'item_block_adhoc_creation',
      'item_batch_tracking',
      'app_godowns_enabled',
      'item_negative_stock_behavior',
      'app_default_warehouse_id',
    ],
  },
  {
    id: 'accounting',
    group: 'catalog',
    label: 'Accounting',
    subtitle: 'Financial year cycle start, CA period lock cutoff date & double-entry engine',
    keys: [
      'fy_start_month',
      'fy_start_day',
      'acc_lock_before_date',
      'acc_enabled',
    ],
  },
  {
    id: 'multi-currency',
    group: 'catalog',
    label: 'Multi-Currency',
    subtitle: 'Base business currency, foreign currency billing switches & live exchange rates',
    keys: [
      'currency_base_code',
      'app_currency_symbol',
      'currency_multi_enabled',
      'currency_display_mode',
      'currency_enable_sales',
      'currency_enable_purchase',
      'currency_enable_pos',
      'currency_rates_json',
    ],
  },
  {
    id: 'security-access',
    group: 'system',
    label: 'Security & Access',
    subtitle: 'App Lock PIN, Multi-User Staff roles, inactivity timeout & cost margin privacy',
    keys: [
      'app_inactivity_lock_mins',
      'hide_cost_for_counter_staff',
      'startup_default_user_id',
      'owner_require_password_on_startup',
    ],
  },
  {
    id: 'api-settings',
    group: 'system',
    label: 'API Settings',
    subtitle: 'Optional BYOK AI Business Chatbot (MCP Assistant) — off by default',
    keys: ['api_ai_chatbot_enabled'],
  },
  {
    id: 'shortcuts',
    group: 'workspace',
    label: 'Keyboard Shortcuts',
    subtitle: 'Double-Esc exit, button shortcut badges & custom keyboard shortcut bindings',
    keys: [
      'shortcuts_double_esc_exit',
      'shortcuts_show_button_hints',
      'shortcuts_custom_bindings_json',
    ],
  },
];

export const SETTINGS_SEARCH_INDEX: SettingsSearchItem[] = [
  // General
  { key: 'app_startup_page', category: 'general', section: 'Startup', title: 'Default Startup Landing Page', description: 'Select which workspace screen opens right after unlocking', keywords: 'startup landing page home dashboard pos sale' },
  { key: 'app_number_system', category: 'general', section: 'Regional', title: 'Number Formatting System (Indian vs International)', description: 'Toggle 1,25,000 Lakhs/Crores vs 125,000 Millions grouping', keywords: 'number format indian international lakhs crores millions' },
  { key: 'app_date_format', category: 'general', section: 'Regional', title: 'Date Display Format', description: 'Display dates in DD-MM-YYYY, DD/MM/YYYY, MM-DD-YYYY, or YYYY-MM-DD across invoices and tables', keywords: 'date format dd-mm-yyyy mm-dd-yyyy yyyy-mm-dd' },
  { key: 'app_amount_decimals', category: 'general', section: 'Regional', title: 'Amount Decimal Places', description: 'Configure 0, 2, or 3 decimal places for currency values', keywords: 'amount decimal precision 2 places paise cents' },
  { key: 'app_qty_decimals', category: 'general', section: 'Regional', title: 'Quantity Decimal Places', description: 'Configure 0, 2, or 3 decimals for item quantities on invoices and stock tables', keywords: 'quantity decimals stock units precision' },
  { key: 'default_period_home', category: 'general', section: 'Periods', title: 'Default Time Period Filters Across Pages', description: 'Choose pre-selected date filter for Home, Sale, Purchase, Reports & Accounting', keywords: 'default period filter this month today year quarter' },

  // Theme
  { key: 'app_theme_mode', category: 'theme', section: 'Appearance', title: 'Desktop Theme Mode (Light / Dark / System)', description: 'Switch interface between Crisp Light, Deep Charcoal Dark, or OS System theme', keywords: 'theme dark light system mode ui color' },
  { key: 'app_show_theme_button_topbar', category: 'theme', section: 'Top Bar', title: 'Show Theme Switcher in Top Bar', description: 'Show or hide the quick Light/Dark toggle icon in the top header bar', keywords: 'theme switcher topbar header toggle button' },
  { key: 'app_accent_palette', category: 'theme', section: 'Appearance', title: 'Brand Accent Color Palette', description: 'Pick primary accent theme across buttons, highlights, and charts', keywords: 'accent color blue emerald purple teal indigo red' },
  { key: 'app_font_scale_pct', category: 'theme', section: 'Typography', title: 'Interface Text Scale (%)', description: 'Scale overall app font readability from 90% to 135%', keywords: 'text font scale size zoom readability' },
  { key: 'app_font_family', category: 'theme', section: 'Typography', title: 'Interface Font Family', description: 'Choose Inter, System UI, Roboto, or Monospace desktop typography', keywords: 'font family typography inter roboto mono' },
  { key: 'app_table_density', category: 'theme', section: 'Density', title: 'Table Row Density', description: 'Switch tables between Compact, Comfortable, and Spacious padding', keywords: 'table row density spacing compact comfortable' },
  { key: 'app_screen_scale', category: 'theme', section: 'Density', title: 'Display Zoom Scale', description: 'Adjust viewport zoom (90% / 100% / 110% / 120%)', keywords: 'zoom screen scale display viewport' },

  // Taskbar & Sidebar
  { key: 'app_sidebar_font_px', category: 'taskbar-sidebar', section: 'Typography', title: 'Sidebar Navigation Text Size', description: 'Scale left navigation menu label size smoothly from 12px to 18px', keywords: 'sidebar font size text menu navigation scale' },
  { key: 'app_sidebar_size', category: 'taskbar-sidebar', section: 'Density', title: 'Sidebar Width & Density', description: 'Toggle sidebar spacing between Compact, Standard, and Large', keywords: 'sidebar width density size compact large' },
  { key: 'sidebar_long_menu_mode', category: 'taskbar-sidebar', section: 'Labels', title: 'Long Sidebar Labels Mode', description: 'Wrap long menu labels onto 2 lines or truncate cleanly with ellipsis', keywords: 'sidebar wrap truncate long menu labels' },
  { key: 'app_keep_sidebar_expanded', category: 'taskbar-sidebar', section: 'Behavior', title: 'Keep Sidebar Sub-Menus Expanded', description: 'Persist parent dropdown sub-menus open by default across visits', keywords: 'expand sidebar submenu persistent' },
  { key: 'settings_auto_collapse_sidebar', category: 'taskbar-sidebar', section: 'Behavior', title: 'Auto-Collapse Sidebar Inside Settings', description: 'Automatically compact navigation rail while configuring preferences', keywords: 'auto collapse sidebar settings focus' },
  { key: 'sidebar_collapse_on_blank_click', category: 'taskbar-sidebar', section: 'Behavior', title: 'Collapse Sidebar on Blank Space Click', description: 'Collapse expanded sidebar when clicking empty workspace whitespace', keywords: 'collapse sidebar blank click' },
  { key: 'sidebar_show_online_store', category: 'taskbar-sidebar', section: 'Visibility', title: 'Left Sidebar Section Visibility', description: 'Show or hide Online Store, Marketing, Accounting, Reports, Utilities, and Manufacturing BOM', keywords: 'sidebar visibility online store marketing accounting reports utilities manufacturing' },
  { key: 'store_show_order_badge', category: 'taskbar-sidebar', section: 'Online Store', title: 'Online Store Menu Badge & Placement', description: 'Toggle pending order count badge and mirror Online Orders inside Sale menu', keywords: 'online store badge orders sales menu' },
  { key: 'app_sidebar_menu_order', category: 'taskbar-sidebar', section: 'Order', title: 'Menu Hierarchy & Left Sidebar Order', description: 'Reorder primary navigation links with Up/Down controls or drag-and-drop', keywords: 'reorder drag drop navigation taskbar sidebar order' },
  { key: 'sidebar_default_route_sales', category: 'taskbar-sidebar', section: 'Defaults', title: 'Default First Sub-Page per Menu', description: 'Pick which view opens first when clicking any parent menu in the sidebar', keywords: 'default route sale invoice pos estimate purchase banking' },

  // Transaction
  { key: 'txn_enable_estimate', category: 'transaction', section: 'Workflow Modules', title: 'Enabled Sales Workflow Modules', description: 'Toggle Estimates/Quotations, Sale & Purchase Orders, and Delivery Challans', keywords: 'estimate quotation order delivery challan module enable' },
  { key: 'txn_cash_sale_default', category: 'transaction', section: 'Behavior', title: 'Default Walk-In / Cash Sale & Credit Terms', description: 'Configure cash sale default, auto-focus items, zero-value bills, and due days', keywords: 'cash sale credit default payment mode due days merge duplicate' },
  { key: 'txn_eway_bill', category: 'transaction', section: 'Optional Fields', title: 'Optional Voucher Fields & Line Columns', description: 'Toggle E-Way Bill, Salesman, MRP, Discount, Free Qty, Profit Badge & Invoice Time', keywords: 'eway salesman mrp discount free qty profit badge invoice time' },
  { key: 'txn_round_off', category: 'transaction', section: 'Totals', title: 'Auto Round-Off Grand Total & Default Terms', description: 'Enable automatic total rounding and configure default Sale & Estimate terms', keywords: 'round off default terms sale estimate conditions' },

  // POS & Hardware
  { key: 'pos_default_print_mode', category: 'pos', section: 'Print Routing', title: 'Default Print Mode for POS Billing', description: 'Route POS checkout prints to Thermal Receipt Printer or Regular A4/A5', keywords: 'pos print mode thermal regular a4' },
  { key: 'pos_auto_print_receipt', category: 'pos', section: 'Checkout', title: 'Auto-Print Receipt & WhatsApp Prompt on Checkout', description: 'Automatically trigger receipt print or WhatsApp share after completing POS bill', keywords: 'auto print receipt whatsapp checkout pos' },
  { key: 'pos_beep_on_scan', category: 'pos', section: 'Checkout', title: 'POS Scan Beep, Quick Tenders & Discount Limit', description: 'Configure barcode beep, cash denomination buttons, price lock & max discount %', keywords: 'beep barcode quick tenders edit price discount limit view mode' },

  // Print & Templates
  { key: 'print', category: 'print', section: 'Designer', title: 'Invoice & Thermal Print Settings Designer', description: 'Customize Regular A4/A5 themes, thermal 58mm/80mm layout, UPI QR, logo, columns & titles', keywords: 'print template regular thermal 80mm 58mm theme accent logo signature upi qr silent direct print' },

  // Taxes & GST
  { key: 'taxes', category: 'taxes', section: 'GST', title: 'Firm GST Registration & GST Tax Slabs', description: 'Manage GST slabs (0%, 5%, 12%, 18%, 28%, custom) and jump to Firm GSTIN settings', keywords: 'gst tax slab cess igst cgst sgst gstin registration' },
  { key: 'default_place_of_supply', category: 'taxes', section: 'Place of Supply', title: 'Default Place of Supply & GSTIN State Auto-Detection', description: 'Choose Auto (Company State) or a fixed default state for new bills and toggle GSTIN-to-state auto-sync', keywords: 'place of supply state bihar karnataka default bill state gstin auto detect utgst igst cgst sgst' },

  // Transaction Messages
  { key: 'txn_msg_master_enabled', category: 'message', section: 'Master Control', title: 'Transaction Messaging Master Switch', description: 'Globally enable or mute post-transaction WhatsApp & Email dispatch prompts', keywords: 'message master switch whatsapp email mute' },
  { key: 'msg_preferred_channel', category: 'message', section: 'Channel', title: 'Preferred Dispatch Channel & Auto-Attach PDF', description: 'Select WhatsApp Business vs Gmail/SMTP and toggle default PDF attachment', keywords: 'preferred channel whatsapp email gmail smtp attach pdf' },
  { key: 'msg_trigger_sale_invoice', category: 'message', section: 'Triggers', title: 'Automated Event Triggers & Editable Templates', description: 'Configure which voucher events trigger share prompts and customize Sale/Payment/Estimate/Reminder templates', keywords: 'trigger template sale invoice pos payment reminder estimate challan' },

  // Marketing & Store
  { key: 'wa_privacy_mask_header', category: 'marketing-store', section: 'WhatsApp', title: 'WhatsApp Header Masking, Boot Auto-Reconnect & Multi-Account Failover', description: 'Control top-bar phone privacy masking and multi-session WhatsApp failover', keywords: 'whatsapp mask header auto reconnect multi account failover' },
  { key: 'store_live_phone_preview_width', category: 'marketing-store', section: 'Online Store', title: 'Online Store Mobile Preview Width & Default Orders Filter', description: 'Adjust live storefront preview frame width and Online Orders period filter', keywords: 'online store preview width mobile orders date filter' },

  // Parties
  { key: 'party_loyalty_points', category: 'party', section: 'Loyalty', title: 'Customer Loyalty Points & Redemption Value', description: 'Enable POS loyalty points, currency discount per point, and minimum redeem threshold', keywords: 'loyalty points redeem customer reward pos' },

  // Items & Inventory
  { key: 'item_block_adhoc_creation', category: 'item', section: 'Catalog', title: 'Block Ad-Hoc Item Creation & Batch Tracking', description: 'Require catalog items on invoices and enable batch/expiry tracking', keywords: 'adhoc item block batch expiry tracking' },
  { key: 'app_godowns_enabled', category: 'item', section: 'Stock', title: 'Multi-Warehouse Godowns, Default Store & Negative Stock', description: 'Manage multi-godown transfers, default dispatch warehouse & insufficient stock behavior', keywords: 'godown warehouse default store negative stock allow warn block' },

  // Accounting
  { key: 'fy_start_month', category: 'accounting', section: 'Financial Year', title: 'Financial Year Start Month & Day', description: 'Configure FY boundary cycle (April 1 India FY, January 1 Calendar, etc.)', keywords: 'financial year fy start month day april' },
  { key: 'acc_lock_before_date', category: 'accounting', section: 'Period Lock', title: 'Period Lock Cut-Off Date', description: 'Block backdated transaction creation, edits, or voids before audited date', keywords: 'period lock backdated cutoff ca audit' },
  { key: 'acc_enabled', category: 'accounting', section: 'Ledger Engine', title: 'Enable Double-Entry Accounting Engine', description: 'Show or hide Day Book, Journal Vouchers, Trial Balance & Financial Statements', keywords: 'double entry accounting ledger day book balance sheet' },

  // Multi-Currency
  { key: 'currency_base_code', category: 'multi-currency', section: 'Base Currency', title: 'Base Business Currency & Symbol', description: 'Set primary accounting currency and global symbol across bills, KPIs, and prints', keywords: 'currency symbol rupee dollar euro pound aed sgd base' },
  { key: 'currency_multi_enabled', category: 'multi-currency', section: 'FX Billing', title: 'Enable Multi-Currency Billing & Foreign Exchange Rates', description: 'Toggle multi-currency switcher on Sales, Purchases & POS and edit live FX rates', keywords: 'multi currency forex exchange rate usd eur gbp aed dual currency' },

  // Security & Access
  { key: 'app_inactivity_lock_mins', category: 'security-access', section: 'Security Modes', title: 'App Lock, Multi-User Staff PIN & Auto-Lock Timeout', description: 'Configure device App Lock PIN, staff role accounts, 4-layer recovery, and idle auto-lock', keywords: 'app lock pin multi user staff idle timeout auto lock recovery' },
  { key: 'hide_cost_for_counter_staff', category: 'security-access', section: 'Privacy', title: 'Mask Purchase Cost & Profit Margins for Counter Staff', description: 'Hide buying prices and margin badges from Counter Biller logins', keywords: 'hide mask purchase cost profit margin counter biller staff' },
  { key: 'startup_default_user_id', category: 'security-access', section: 'Staff Startup', title: 'Default Startup Profile & Require Owner Password', description: 'Set pre-selected staff profile on startup and enforce Owner PIN verification', keywords: 'startup default user owner password pin' },

  // E-Way Bill
  { key: 'api_eway_bill_enabled', category: 'eway-bill', section: 'E-Way Bill', title: 'E-Way Bill Module & Direct GSP API', description: 'Turn ON/OFF Form GST EWB-01 printing, NIC Bulk JSON export & optional BYOK Direct GSP API', keywords: 'eway bill ewb nic gsp whitebooks cleartax sandbox production toggle' },

  // API Settings (BYOK)
  { key: 'api_ai_chatbot_enabled', category: 'api-settings', section: 'AI Assistant', title: 'AI Business Chatbot (MCP Assistant)', description: 'Optional read-only AI assistant connected to local MCP tools (Gemini, OpenAI, Claude, OpenRouter, Ollama)', keywords: 'api settings ai chatbot mcp assistant gemini openai claude anthropic openrouter ollama byok key' },

  // Keyboard Shortcuts
  { key: 'shortcuts_double_esc_exit', category: 'shortcuts', section: 'Navigation', title: 'Double-Esc Exit & Shortcut Badges', description: 'Configure Esc x 2 exit behavior and Alt+S / Alt+P button hints', keywords: 'keyboard shortcuts esc double hints badges' },
  { key: 'shortcuts_custom_bindings_json', category: 'shortcuts', section: 'Custom', title: 'Custom Keyboard Shortcut Bindings', description: 'Record custom hotkeys for quick navigation and billing actions', keywords: 'custom shortcut keybinding hotkey alt ctrl' },
];
