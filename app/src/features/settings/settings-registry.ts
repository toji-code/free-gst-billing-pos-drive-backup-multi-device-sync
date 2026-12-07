export type SettingsCategoryId =
  | 'general'
  | 'taskbar-sidebar'
  | 'transaction'
  | 'pos'
  | 'print'
  | 'taxes'
  | 'message'
  | 'marketing-store'
  | 'party'
  | 'item'
  | 'accounting'
  | 'multi-currency'
  | 'security-access'
  | 'shortcuts';

export interface SettingsCategoryMeta {
  id: SettingsCategoryId;
  label: string;
  subtitle: string;
  keys: string[];
}

export interface SettingSearchEntry {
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
    label: 'GENERAL',
    subtitle: 'Appearance, regional formatting, startup & security',
    keys: [
      'app_theme_mode',
      'app_accent_palette',
      'app_text_size',
      'app_font_scale_pct',
      'app_sidebar_font_px',
      'app_font_family',
      'app_table_density',
      'app_screen_scale',
      'app_sidebar_size',
      'app_font_family',
      'app_industry_preset',
      'app_startup_page',
      'default_period_home',
      'default_period_sales',
      'default_period_purchase',
      'default_period_reports',
      'default_period_accounting',
      'app_number_system',
      'app_date_format',
      'app_amount_decimals',
      'app_qty_decimals',
      'app_currency_symbol',
      'app_multi_firm_enabled',
      'app_godowns_enabled',
      'app_inactivity_lock_mins',
      'app_passcode_enabled',
      'startup_default_user_id',
      'owner_require_password_on_startup',
      'app_auto_backup',
      'app_audit_trail',
      'app_gstin_validation_enabled',
    ],
  },
  {
    id: 'taskbar-sidebar',
    label: 'TASKBAR & SIDEBAR',
    subtitle: 'Sidebar menu hierarchy rearrange, Online Store menu placement, default sub-pages & auto-collapse behavior',
    keys: [
      'settings_auto_collapse_sidebar',
      'sidebar_collapse_on_blank_click',
      'app_keep_sidebar_expanded',
      'sidebarSubmenusExpandedByDefault',
      'sidebar_long_menu_mode',
      'sidebar_show_online_store',
      'sidebar_show_marketing',
      'sidebar_show_utilities',
      'sidebar_show_accounting',
      'sidebar_show_reports',
      'sidebar_show_manufacturing',
      'store_show_order_badge',
      'store_show_orders_under_sales',
      'app_sidebar_menu_order',
      'sidebar_default_route_sales',
      'sidebar_default_route_purchases',
      'sidebar_default_route_banking',
      'sidebar_default_route_inventory',
      'sidebar_default_route_online_store',
      'sidebar_default_route_marketing',
      'sidebar_default_route_utilities',
      'sidebar_default_route_sync',
    ],
  },
  {
    id: 'transaction',
    label: 'TRANSACTION',
    subtitle: 'Workflow, prefixes, numbering, round-off & terms',
    keys: [
      'txn_header_invoice_no',
      'txn_reset_seq_yearly',
      'txn_default_payment_mode',
      'txn_default_due_days',
      'txn_cash_sale_default',
      'autoFocusItemsAfterParty',
      'confirmCloseVoucher',
      'txn_allow_zero_value',
      'txn_merge_duplicate_items',
      'txn_header_add_time',
      'txn_po_details',
      'txn_eway_bill',
      'txn_show_shipping_address',
      'txn_show_salesman',
      'txn_show_mrp_column',
      'txn_show_discount_column',
      'txn_item_free_qty',
      'txn_show_last_sale_price',
      'txn_item_show_profit',
      'txn_show_purchase_price',
      'txn_item_tax_inclusive',
      'txn_round_off',
      'txn_round_off_method',
      'txn_billing_mode',
      'txn_enable_estimate',
      'txn_enable_proforma',
      'txn_enable_orders',
      'txn_enable_delivery_challan',
      'txn_block_negative_stock',
      'txn_mandatory_phone_credit',
      'txn_default_sale_terms',
      'txn_default_estimate_terms',
    ],
  },
  {
    id: 'pos',
    label: 'POS & HARDWARE',
    subtitle: 'High-speed counter checkout, scanner & cash drawer',
    keys: [
      'pos_default_print_mode',
      'pos_auto_print_receipt',
      'pos_auto_open_whatsapp',
      'pos_beep_on_scan',
      'pos_default_view_mode',
      'pos_show_quick_tenders',
      'pos_allow_price_edit',
      'pos_max_discount_pct',
      'pos_scanner_mode',
      'pos_scanner_suffix',
      'pos_scanner_debounce_ms',
      'pos_cash_drawer_kick',
      'pos_weighing_scale_enabled',
      'pos_weighing_scale_prefix',
    ],
  },
  {
    id: 'print',
    label: 'PRINT',
    subtitle: 'Regular A4/A5 & thermal 58/80mm live designer',
    keys: [],
  },
  {
    id: 'taxes',
    label: 'TAXES & GST',
    subtitle: 'GST slabs, RCM, HSN rules, E-Way Bill & TDS/TCS',
    keys: [
      'tax_enable_gst',
      'tax_gst_registration_type',
      'tax_composition_scheme',
      'tax_default_item_tax_type',
      'tax_place_of_supply',
      'tax_enable_hsn',
      'tax_hsn_min_digits',
      'tax_reverse_charge',
      'tax_enable_cess',
      'tax_enable_tds',
      'tax_default_tds_rate',
      'tax_enable_tcs',
      'tax_default_tcs_rate',
      'tax_eway_threshold_amount',
      'tax_eway_warn_exceed',
      'tax_einvoice_irn_enabled',
    ],
  },
  {
    id: 'message',
    label: 'TRANSACTION MESSAGE',
    subtitle: 'Master kill-switch, WhatsApp & Gmail/SMTP automated templates',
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
    label: 'MARKETING & STORE',
    subtitle: 'WhatsApp privacy/failover, Phone Preview size & Online Store rules',
    keys: [
      'wa_privacy_mask_header',
      'wa_auto_reconnect',
      'wa_multi_account_enabled',
      'store_live_phone_preview_width',
      'store_default_orders_date_filter',
      'store_currency_symbol',
      'store_show_stock_badges',
      'store_auto_sync_interval_sec',
    ],
  },
  {
    id: 'party',
    label: 'PARTY',
    subtitle: 'Party fields, credit limits, loyalty & reminders',
    keys: [
      'party_grouping',
      'party_shipping_address',
      'party_unique_phone',
      'party_unique_gstin',
      'party_validate_gstin_checksum',
      'party_custom_fields_enabled',
      'party_default_credit_limit',
      'party_default_credit_days',
      'party_credit_limit_action',
      'party_payment_reminder',
      'party_reminder_overdue_days',
      'party_loyalty_points',
      'party_loyalty_spend_per_point',
      'party_loyalty_rupees_per_point',
      'party_loyalty_min_redeem',
    ],
  },
  {
    id: 'item',
    label: 'ITEM & INVENTORY',
    subtitle: 'Units, MRP, batch/expiry, serial & warehouse stock rules',
    keys: [
      'item_wholesale_price_enabled',
      'item_mrp_enabled',
      'item_secondary_units_enabled',
      'item_category_brand_enabled',
      'item_description_enabled',
      'item_block_adhoc_creation',
      'item_negative_stock_behavior',
      'app_stop_negative_stock',
      'app_default_warehouse_id',
      'item_batch_tracking',
      'item_expiry_lead_days',
      'item_serial_tracking',
      'item_low_stock_dialog',
      'item_barcode_scanning',
      'item_valuation_method',
    ],
  },
  {
    id: 'accounting',
    label: 'ACCOUNTING',
    subtitle: 'Fiscal year, backdated period lock & journal controls',
    keys: [
      'acc_enabled',
      'acc_fiscal_year_start_month',
      'fy_start_month',
      'fy_start_day',
      'acc_lock_before_date',
      'acc_auto_post_journals',
      'acc_cost_centers_enabled',
      'acc_require_jv_narration',
      'acc_show_gstr1_errors',
      'acc_default_cash_account_id',
      'acc_default_bank_account_id',
    ],
  },
  {
    id: 'multi-currency',
    label: 'MULTI CURRENCY',
    subtitle: 'Base currency, where/when foreign currency applies, live FX & rates',
    keys: [
      'currency_multi_enabled',
      'currency_base_code',
      'currency_live_exchange',
      'currency_auto_forex_gain_loss',
      'currency_enable_sales',
      'currency_enable_purchase',
      'currency_enable_pos',
      'currency_enable_reports',
      'currency_display_mode',
      'currency_rates_json',
    ],
  },
  {
    id: 'security-access',
    label: 'SECURITY & ACCESS',
    subtitle: 'App Lock PIN, Multi-User Staff PIN, inactivity lock, TOTP recovery & staff role access',
    keys: [
      'multi_user_pin_enabled',
      'app_passcode_enabled',
      'app_inactivity_lock_mins',
      'hide_cost_for_counter_staff',
      'users_mask_cost_margin_staff',
      'startup_default_user_id',
      'owner_require_password_on_startup',
    ],
  },
  {
    id: 'shortcuts',
    label: 'KEYBOARD SHORTCUTS',
    subtitle: 'Double-Esc exit, customizable hotkey bindings & reference',
    keys: [
      'shortcuts_show_button_hints',
      'shortcuts_enable_function_keys',
      'shortcuts_double_esc_exit',
      'shortcuts_custom_bindings_json',
    ],
  },
];

export const SETTINGS_SEARCH_INDEX: SettingSearchEntry[] = [
  // General
  { key: 'app_theme_mode', category: 'general', section: 'Appearance & Ergonomics', title: 'Desktop Theme Mode', description: 'Switch between Light Theme, Dark Mode, or System Auto', keywords: 'theme dark light appearance' },
  { key: 'app_accent_palette', category: 'general', section: 'Appearance & Ergonomics', title: 'Brand Accent Color Palette', description: 'Royal Blue, Emerald, Indigo, Slate, Crimson, Amber', keywords: 'color accent palette primary brand' },
  { key: 'app_text_size', category: 'general', section: 'Appearance & Ergonomics', title: 'App Text Size', description: 'Compact 95%, Default 100%, Comfortable 105%, Large 115%', keywords: 'font size text zoom typography' },
  { key: 'app_screen_scale', category: 'general', section: 'Appearance & Ergonomics', title: 'Screen Zoom Scale', description: '90%, 100%, 110%, 120% display zoom', keywords: 'zoom scale display resolution' },
  { key: 'app_sidebar_size', category: 'general', section: 'Appearance & Ergonomics', title: 'Sidebar Density', description: 'Compact Icons, Comfortable, Large sidebar sizing', keywords: 'sidebar navigation width' },
  { key: 'app_keep_sidebar_expanded', category: 'taskbar-sidebar', section: 'Taskbar & Sidebar Behavior', title: 'Keep Left Sidebar Sub-Menus Expanded on Startup', description: 'Expand Sale, Purchase, Online Store & Marketing submenus automatically', keywords: 'sidebar submenu expand startup' },
  { key: 'settings_auto_collapse_sidebar', category: 'taskbar-sidebar', section: 'Taskbar & Sidebar Behavior', title: 'Auto-Collapse Sidebar When Opening Settings', description: 'Turn OFF to keep the left sidebar open when opening Settings', keywords: 'sidebar collapse settings workspace' },
  { key: 'sidebar_collapse_on_blank_click', category: 'taskbar-sidebar', section: 'Taskbar & Sidebar Behavior', title: 'Collapse Sidebar When Clicking Blank Space', description: 'Turn OFF to disable collapsing the sidebar when clicking empty background space', keywords: 'sidebar collapse blank empty space click' },
  { key: 'sidebar_long_menu_mode', category: 'taskbar-sidebar', section: 'Taskbar & Sidebar Behavior', title: 'Long Sidebar Menu Labels Display Mode', description: 'Multi-Line Expanded (zero truncation), Hover Auto-Scroll Marquee, or Single-Line Compact', keywords: 'sidebar marquee multiline wrap truncate marketing sync label' },
  { key: 'app_startup_page', category: 'general', section: 'Appearance & Ergonomics', title: 'Default Startup Landing Page', description: 'Home Dashboard, High-Speed POS, Sale Invoices, or Day Book', keywords: 'landing startup route home pos' },
  { key: 'default_period_home', category: 'general', section: 'Default Time Period Filters', title: 'Default Time Period Filters (Home, Sales, Purchase, Reports, Accounting)', description: 'Choose Today, This Week, This Month, Last Month, Quarter, Half Year, or This Year per module', keywords: 'time period date filter default home analytics sales purchase reports accounting' },
  { key: 'app_number_system', category: 'general', section: 'Regional & Formatting', title: 'Number Formatting System', description: 'Indian Lakhs/Crores (₹12,34,567.00) vs International Millions', keywords: 'lakhs crores millions number format comma' },
  { key: 'app_date_format', category: 'general', section: 'Regional & Formatting', title: 'Date Display Format', description: 'DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD, DD MMM YYYY', keywords: 'date format' },
  { key: 'app_amount_decimals', category: 'general', section: 'Regional & Formatting', title: 'Amount Decimal Precision', description: '0, 2, or 3 decimal places for currency values', keywords: 'decimal precision currency paisa' },
  { key: 'app_qty_decimals', category: 'general', section: 'Regional & Formatting', title: 'Quantity Decimal Precision', description: '0, 2, or 3 decimal places for item quantities', keywords: 'quantity decimal weight' },
  { key: 'app_multi_firm_enabled', category: 'general', section: 'Business & Security', title: 'Multi-Firm Support', description: 'Manage multiple business entities and financial years', keywords: 'company multi firm entity' },
  { key: 'app_inactivity_lock_mins', category: 'security-access', section: 'Terminal Auto-Lock & Privacy', title: 'Auto-Lock Terminal on Inactivity', description: 'Never Auto-Lock, 5 Minutes, 15 Minutes, or 30 Minutes idle timeout', keywords: 'lock idle timer timeout passcode security' },
  { key: 'app_auto_backup', category: 'general', section: 'Business & Security', title: 'Auto-Backup on App Exit', description: 'Save SQLite snapshot automatically on close', keywords: 'backup snapshot close' },
  { key: 'app_audit_trail', category: 'general', section: 'Business & Security', title: 'Statutory MCA Audit Trail', description: 'Record forensic edit log in compliance with MCA norms', keywords: 'mca audit trail forensics log' },

  // Transaction
  { key: 'txn_header_invoice_no', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Auto-Generate Voucher Numbers', description: 'Generate sequential voucher numbers automatically', keywords: 'voucher number auto generate prefix' },
  { key: 'txn_reset_seq_yearly', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Reset Voucher Sequence Yearly (Every April 1st)', description: 'Restart numbering sequence on new financial year', keywords: 'reset sequence april financial year' },
  { key: 'txn_default_payment_mode', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Default Sale Payment Mode', description: 'Cash, UPI, Bank Transfer, or Credit / Unpaid', keywords: 'default payment mode cash upi credit' },
  { key: 'txn_default_due_days', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Default Due Date / Credit Period (Days)', description: 'Auto-set invoice due date offset in days', keywords: 'due date credit days net terms' },
  { key: 'txn_cash_sale_default', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Default to Walk-in / Cash Sale Party', description: 'Start new Sale Invoices pre-filled with Walk-in / Cash Sale', keywords: 'cash sale default walk-in customer' },
  { key: 'autoFocusItemsAfterParty', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Jump Cursor Directly to Items After Selecting Party', description: 'Skip phone & address fields when customer is selected', keywords: 'cursor focus party items fast billing' },
  { key: 'confirmCloseVoucher', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Confirm Before Closing Unsaved Sale / Purchase Form', description: 'Show discard confirmation prompt before closing form', keywords: 'confirm close unsaved prompt' },
  { key: 'txn_allow_zero_value', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Allow Zero-Value / Free Sample Invoices', description: 'Permit saving ₹0.00 bills or promotional samples', keywords: 'zero value free sample invoice' },
  { key: 'txn_merge_duplicate_items', category: 'transaction', section: 'Invoice & Bill Behavior', title: 'Merge Duplicate Items Automatically When Added Twice', description: 'Increment quantity if item already exists on invoice', keywords: 'merge duplicate item qty' },
  { key: 'txn_po_details', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Customer PO Number & Date', description: 'Display Purchase Order reference fields on invoice forms', keywords: 'po purchase order details' },
  { key: 'txn_eway_bill', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show E-Way Bill & Transport Details', description: 'Vehicle number, transporter, and distance fields', keywords: 'eway transport vehicle distance' },
  { key: 'txn_show_shipping_address', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Delivery / Shipping Address', description: 'Display separate ship-to address on invoices', keywords: 'shipping delivery address' },
  { key: 'txn_show_salesman', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Salesman / Executive Selector', description: 'Attribute sales commission and performance to staff', keywords: 'salesman executive commission' },
  { key: 'txn_show_mrp_column', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Item MRP Column', description: 'Display MRP alongside selling rate in item lines', keywords: 'mrp column' },
  { key: 'txn_show_discount_column', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Item Discount (% & ₹)', description: 'Show item-level percentage & amount discount columns', keywords: 'discount column' },
  { key: 'txn_item_free_qty', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Free Quantity (Buy X Get Y)', description: 'Enable bonus / scheme free qty column in invoices', keywords: 'free qty scheme bonus' },
  { key: 'txn_show_last_sale_price', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Last 5 Sale Prices Tooltip', description: 'Display historical rates for selected party & item', keywords: 'last sale price history' },
  { key: 'txn_item_show_profit', category: 'transaction', section: 'Optional Billing Fields & Columns', title: 'Show Live Profit Margin Badge on Sale Rows', description: 'Preview margin ₹/% vs purchase cost while billing', keywords: 'profit margin live' },
  { key: 'txn_round_off', category: 'transaction', section: 'Rounding & Totals', title: 'Auto Round-Off Grand Total', description: 'Automatically round invoice total & choose rounding method', keywords: 'round off total ceil floor' },
  { key: 'prefix_all', category: 'transaction', section: 'Document Prefixes & Starting Numbers', title: 'Document Prefixes & Next Sequence Numbers', description: 'Configure Sale, POS, Estimate, Order, Challan, Purchase & Voucher prefixes in kb_prefix', keywords: 'prefix inv pos est po cn dn rcpt pay exp trf numbering' },
  { key: 'txn_default_sale_terms', category: 'transaction', section: 'Default Terms & Conditions', title: 'Default Sale & Estimate Terms & Conditions', description: 'Auto-populated footer terms for new bills and quotations', keywords: 'terms conditions disclaimer' },

  // POS & Hardware
  { key: 'pos_auto_print_receipt', category: 'pos', section: 'POS Checkout Workflow', title: 'Auto-Print Receipt Immediately on Checkout', description: 'Send thermal receipt on POS sale completion', keywords: 'pos print checkout thermal receipt' },
  { key: 'pos_auto_open_whatsapp', category: 'pos', section: 'POS Checkout Workflow', title: 'Auto-Open WhatsApp Share Modal on Checkout', description: 'Launch Universal WhatsApp Share dialog right after POS billing', keywords: 'pos whatsapp share checkout' },
  { key: 'pos_beep_on_scan', category: 'pos', section: 'POS Checkout Workflow', title: 'Play Beep Sound on Barcode Scan', description: 'Audible chime confirmation when barcode item is added', keywords: 'beep sound scan pos barcode' },
  { key: 'pos_default_view_mode', category: 'pos', section: 'POS Checkout Workflow', title: 'POS Catalog View Mode (Grid vs Compact Table)', description: 'Choose visual product cards or high-density table', keywords: 'pos grid table layout' },
  { key: 'pos_show_quick_tenders', category: 'pos', section: 'POS Checkout Workflow', title: 'Show Quick Cash Tender Denominations', description: 'Quick ₹50, ₹100, ₹200, ₹500, ₹2000 buttons', keywords: 'cash tender denomination pos' },
  { key: 'pos_allow_price_edit', category: 'pos', section: 'POS Checkout Workflow', title: 'Allow Counter Biller to Edit Item Sale Price at POS', description: 'Lock or allow manual rate overrides on POS terminal', keywords: 'pos price edit lock counter' },
  { key: 'pos_max_discount_pct', category: 'pos', section: 'POS Checkout Workflow', title: 'Max Discount % Allowed at POS Without Manager Approval', description: 'Cap counter biller discount percentage safely', keywords: 'pos discount max approval' },
  { key: 'pos_scanner_mode', category: 'pos', section: 'Hardware & Peripherals', title: 'Barcode Scanner Mode & Suffix', description: 'Keyboard Wedge USB/Bluetooth, Enter/Tab suffix & debounce ms', keywords: 'barcode scanner usb wedge enter tab' },
  { key: 'pos_cash_drawer_kick', category: 'pos', section: 'Hardware & Peripherals', title: 'Cash Drawer Kick Command (RJ11)', description: 'Disabled, Before Print, or After Print drawer trigger', keywords: 'cash drawer rj11 kick' },
  { key: 'pos_weighing_scale_enabled', category: 'pos', section: 'Hardware & Peripherals', title: 'Weighing Scale EAN-13 Weight-Embedded Barcodes', description: 'Parse EAN-13 weight barcodes with prefix (e.g. 20 / 21)', keywords: 'weighing scale ean-13 prefix weight' },

  // Print
  { key: 'print_designer', category: 'print', section: 'Live Print Studio', title: 'Regular A4/A5 & Thermal 58/80mm Print Designer', description: 'Invoice themes, colors, UPI QR, logos, and printer setup', keywords: 'print thermal a4 a5 qr logo theme' },

  // Taxes & GST
  { key: 'tax_enable_gst', category: 'taxes', section: 'Core GST Configuration', title: 'Enable GST & Registration Type', description: 'Regular Taxpayer, Composition Dealer, or Unregistered', keywords: 'gst regular composition exempt' },
  { key: 'tax_default_item_tax_type', category: 'taxes', section: 'Core GST Configuration', title: 'Default Tax Type on New Items', description: 'Tax Exclusive vs Tax Inclusive pricing default', keywords: 'exclusive inclusive default tax' },
  { key: 'tax_place_of_supply', category: 'taxes', section: 'Core GST Configuration', title: 'Auto Place-of-Supply Determination', description: 'Auto-split Intra-State CGST+SGST vs Inter-State IGST', keywords: 'cgst sgst igst place of supply' },
  { key: 'tax_enable_hsn', category: 'taxes', section: 'Core GST Configuration', title: 'Mandatory HSN / SAC & Minimum Digits', description: 'Enforce 4, 6, or 8 digit HSN codes per turnover rules', keywords: 'hsn sac mandatory digits' },
  { key: 'tax_reverse_charge', category: 'taxes', section: 'Core GST Configuration', title: 'Reverse Charge Mechanism (RCM) & Cess', description: 'Enable RCM handling and Cess calculations', keywords: 'rcm reverse charge cess' },
  { key: 'tax_enable_tds', category: 'taxes', section: 'Core GST Configuration', title: 'Enable TDS (194C/194J/194Q) & TCS (206C(1H))', description: 'Configure statutory TDS/TCS flags and default rates', keywords: 'tds tcs 194c 194q 206c' },
  { key: 'tax_eway_threshold_amount', category: 'taxes', section: 'E-Way Bill & E-Invoice', title: 'E-Way Bill Mandatory Threshold (₹50,000)', description: 'Warn biller when invoice exceeds statutory limit & E-Invoice IRN fields', keywords: 'eway threshold e-invoice irn qr nic' },
  { key: 'tax_slabs_manager', category: 'taxes', section: 'GST Tax Slabs', title: 'Interactive GST Tax Slabs Manager', description: 'Add custom GST/Cess slabs & activate/deactivate rates in kb_tax_code', keywords: 'tax slab custom rate gst 3% 0.25%' },

  // Transaction Message
  { key: 'txn_msg_master_enabled', category: 'message', section: 'Master Dispatch Control', title: 'Transaction Message Master Switch (All Channels)', description: 'Instantly enable or disable all post-invoice WhatsApp & Email prompts globally', keywords: 'kill switch master disable whatsapp email prompt mute' },
  { key: 'msg_preferred_channel', category: 'message', section: 'Real Messaging Channels', title: 'Connected WhatsApp & Gmail/SMTP Delivery Channels', description: 'Live WhatsApp QR status, Gmail OAuth/SMTP status & auto-PDF attachment', keywords: 'whatsapp gmail email smtp pdf message trigger template' },
  { key: 'msg_tpl_sale', category: 'message', section: 'Message Templates & Variables', title: 'Automated Triggers & Editable Document Templates', description: 'Customize Sale, Payment-In, Estimate & Reminder templates with {variables}', keywords: 'template reminder notification trigger variable' },

  // Marketing & Store
  { key: 'wa_privacy_mask_header', category: 'marketing-store', section: 'WhatsApp Privacy & Multi-Account', title: 'Mask WhatsApp Number in Top Header', description: 'Show masked phone digits (+91 808••••416) on counter screens', keywords: 'privacy mask header phone whatsapp' },
  { key: 'wa_auto_reconnect', category: 'marketing-store', section: 'WhatsApp Privacy & Multi-Account', title: 'Auto-Reconnect WhatsApp Session on Startup', description: 'Silently reconnect linked .wwebjs_auth session when Electron starts', keywords: 'auto reconnect startup whatsapp' },
  { key: 'wa_multi_account_enabled', category: 'marketing-store', section: 'WhatsApp Privacy & Multi-Account', title: 'Enable Multiple WhatsApp Accounts & Failover', description: 'Pair secondary WhatsApp sessions and automatically fail over when primary drops', keywords: 'multi account failover primary whatsapp' },
  { key: 'store_live_phone_preview_width', category: 'marketing-store', section: 'Online Store UI & Sync', title: 'Live Phone Preview Frame Width (260px - 420px)', description: 'Adjust the compact mobile frame size inside Online Store', keywords: 'phone preview width mobile frame slider' },
  { key: 'store_default_orders_date_filter', category: 'marketing-store', section: 'Online Store UI & Sync', title: 'Default Customer Orders Date Filter', description: 'All Orders, Today, This Week, or This Month', keywords: 'orders date filter online store' },
  { key: 'sidebar_show_online_store', category: 'taskbar-sidebar', section: 'Online Store Menu Options', title: 'Enable Online Store Module in Sidebar', description: 'Show or hide the Online Store section and Online Orders links in the sidebar', keywords: 'enable online store module hide offline accounting sidebar' },
  { key: 'store_show_order_badge', category: 'taskbar-sidebar', section: 'Online Store Menu Options', title: 'Show Pending Orders Badge in Sidebar', description: 'Display pending online order count badge on Online Store & Online Orders', keywords: 'online orders badge count sidebar notification' },
  { key: 'store_show_orders_under_sales', category: 'taskbar-sidebar', section: 'Online Store Menu Options', title: 'Show Online Orders Under Sale Menu', description: 'Show Online Orders inside Sale accordion as well as Online Store', keywords: 'online orders sale menu dual placement shortcut' },
  { key: 'app_sidebar_menu_order', category: 'taskbar-sidebar', section: 'Taskbar & Sidebar Menu Hierarchy', title: 'Taskbar & Sidebar Menu Hierarchy Rearrange', description: 'Rearrange top-level sidebar menus with Up/Down or drag & drop and reset to default', keywords: 'sidebar taskbar order rearrange move up down reset online store placement' },
  { key: 'sidebar_default_route_online_store', category: 'taskbar-sidebar', section: 'Default First Sub-Page per Menu', title: 'Default First Sub-Page per Menu', description: 'Choose which sub-page opens first when clicking any top-level menu in the sidebar', keywords: 'default subpage landing route first page sidebar menu' },
  { key: 'app_font_scale_pct', category: 'general', section: 'Appearance & Ergonomics', title: 'Global Font Scale & Font Family', description: 'Scale overall app typography (95%-135%) and choose Inter, Plus Jakarta Sans, or Roboto', keywords: 'font scale typography size accessibility senior inter roboto' },
  { key: 'app_sidebar_font_px', category: 'general', section: 'Appearance & Ergonomics', title: 'Sidebar Menu Text Size (px)', description: '13px Compact, 14px Standard, 15.5px Large Default, 17px Extra Large', keywords: 'sidebar text size font px' },

  // Party
  { key: 'party_grouping', category: 'party', section: 'Party Fields & Validation', title: 'Party Grouping, Shipping Address & Unique Validation', description: 'Unique phone/GSTIN, 15-digit GSTIN checksum & custom license fields', keywords: 'party group shipping phone gstin checksum fssai drug license' },
  { key: 'party_default_credit_limit', category: 'party', section: 'Credit Control & Receivables', title: 'Credit Limits, Overdue Reminders & Enforcement Action', description: 'Warn or Block credit sales exceeding limit & configure reminder days', keywords: 'credit limit overdue reminder days block warn' },
  { key: 'party_loyalty_points', category: 'party', section: 'Customer Loyalty & Rewards', title: 'Customer Loyalty Points Engine', description: 'Configure earn rate (points/₹), redemption value & min points threshold', keywords: 'loyalty points rewards redeem earn' },

  // Item & Inventory
  { key: 'item_wholesale_price_enabled', category: 'item', section: 'Catalog & Pricing Controls', title: 'Wholesale Pricing, MRP, Alternate Units & Custom Specs', description: 'Enable wholesale tiers, MRP savings, unit conversions & block ad-hoc items', keywords: 'wholesale mrp secondary unit category brand ad-hoc' },
  { key: 'item_negative_stock_behavior', category: 'item', section: 'Stock & Tracking Rules', title: 'Negative Stock Behavior', description: 'Allow, Warn, or Strictly Block sales on insufficient inventory', keywords: 'negative stock block warn insufficient' },
  { key: 'app_default_warehouse_id', category: 'item', section: 'Stock & Tracking Rules', title: 'Multi-Warehouse Default Godown, Batch/Expiry & Serial/IMEI', description: 'Select default warehouse, expiry alert days & stock valuation method', keywords: 'warehouse godown batch expiry serial imei fifo weighted average' },

  // Accounting
  { key: 'fy_start_month', category: 'accounting', section: 'Financial Year & Book Locking', title: 'Custom Financial Year Start Date (Month & Day)', description: 'Choose 1 Apr, 1 Jan, 1 Jul, 1 Oct, or custom day & month for dynamic FY derivation', keywords: 'financial year fiscal start date april january july october fy' },
  { key: 'acc_lock_before_date', category: 'accounting', section: 'Financial Year & Book Locking', title: 'Lock Backdated Entries Before Date', description: 'Block staff from editing/posting vouchers prior to CA audit cutoff date', keywords: 'lock backdated date ca audit fiscal april january' },
  { key: 'acc_auto_post_journals', category: 'accounting', section: 'Double-Entry & Voucher Controls', title: 'Double-Entry Posting, Cost Centers & Ledger Defaults', description: 'Auto-post vouchers, require JV narration, GSTR-1 mismatches & default cash/bank ledgers', keywords: 'accounting journal double entry cost center narration cash bank ledger' },

  // Multi Currency
  { key: 'currency_multi_enabled', category: 'multi-currency', section: 'Foreign Exchange & Rates', title: 'Multi-Currency Billing & Foreign Currency Rate Table', description: 'Enable export/import currencies (USD, EUR, GBP, AED, SGD), rates & forex gain/loss', keywords: 'currency usd eur gbp aed sgd forex exchange rate export import' },

  // Security & Access
  { key: 'hide_cost_for_counter_staff', category: 'security-access', section: 'Terminal Auto-Lock & Privacy', title: 'Mask Purchase Cost & Profit Margins for Counter Staff', description: 'Hide buying cost and profit badges for Counter Billers on Sale & POS views', keywords: 'mask purchase cost profit margin counter staff biller hide' },
  { key: 'startup_default_user_id', category: 'security-access', section: 'Staff Accounts & Role Permission Matrix', title: 'Default App Startup User', description: 'Choose which user loads first on launch (Remember Last, Owner, or a Staff/Counter User)', keywords: 'startup default user launch first boot login owner biller' },
  { key: 'owner_require_password_on_startup', category: 'security-access', section: 'Staff Accounts & Role Permission Matrix', title: 'Require Owner Password / PIN Every Time Owner Logs In', description: 'Prompt Owner Password or PIN at every app startup once Owner password is configured', keywords: 'owner password startup login lock pin launch' },
  { key: 'users_summary', category: 'security-access', section: 'Staff Accounts & Role Permission Matrix', title: 'Staff Accounts & Role Permission Matrix', description: 'Review Owner, Manager, Accountant & Biller accounts or open Staff Profiles Manager', keywords: 'users role owner manager accountant counter biller rbac pin' },

  // Shortcuts
  { key: 'shortcuts_double_esc_exit', category: 'shortcuts', section: 'Keyboard Shortcuts', title: 'Double-Press Esc Twice to Exit Full-Screen Bill / POS Pages', description: 'Quickly close Sale Bill, Purchase Bill, and POS views by pressing Esc twice (enabled by default)', keywords: 'esc escape double press close exit bill pos overlay' },
  { key: 'shortcuts_show_button_hints', category: 'shortcuts', section: 'Keyboard Shortcuts', title: 'Customizable Keyboard Shortcuts & Button Badges', description: 'Add your own custom key combinations for actions & configure built-in hotkeys', keywords: 'keyboard shortcut custom keybind hotkey alt+s alt+p ctrl+k f2 f9' },
];
