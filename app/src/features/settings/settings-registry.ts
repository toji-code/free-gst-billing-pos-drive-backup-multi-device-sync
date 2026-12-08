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
    label: 'General',
    subtitle: 'Appearance, regional formatting, backup cadence, audit trail, and period locks',
    keys: [
      'app_theme_mode',
      'app_accent_palette',
      'app_font_scale_pct',
      'app_text_size',
      'app_font_family',
      'app_table_density',
      'app_screen_scale',
      'app_startup_page',
      'app_number_system',
      'app_date_format',
      'app_amount_decimals',
      'app_qty_decimals',
      'app_currency_symbol',
      'app_industry_preset',
      'app_auto_backup',
      'app_audit_trail',
      'default_period_home',
      'default_period_sales',
      'default_period_purchase',
      'default_period_reports',
      'default_period_accounting',
    ],
  },
  {
    id: 'taskbar-sidebar',
    label: 'Taskbar & Sidebar',
    subtitle: 'Navigation text size, density, section visibility, menu order, and default sub-pages',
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
      'sidebar_default_route_sale',
      'sidebar_default_route_purchase',
      'sidebar_default_route_cashbank',
      'sidebar_default_route_inventory',
      'sidebar_default_route_accounting',
      'sidebar_default_route_reports',
      'sidebar_default_route_online_store',
    ],
  },
  {
    id: 'transaction',
    label: 'Transaction',
    subtitle: 'Sales workflow modules, voucher prefixes, billing rules, charges, and round-off',
    keys: [
      'txn_enable_estimate',
      'txn_enable_proforma',
      'txn_enable_orders',
      'txn_enable_delivery_challan',
      'txn_header_invoice_no',
      'txn_reset_seq_yearly',
      'txn_cash_sale_default',
      'autoFocusItemsAfterParty',
      'confirmCloseVoucher',
      'txn_allow_zero_value',
      'txn_merge_duplicate_items',
      'txn_mandatory_phone_credit',
      'txn_default_payment_mode',
      'txn_default_due_days',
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
      'txn_header_add_time',
      'txn_round_off',
      'txn_round_off_method',
      'txn_item_tax_inclusive',
      'txn_default_sale_terms',
      'txn_default_estimate_terms',
    ],
  },
  {
    id: 'pos',
    label: 'POS & Hardware',
    subtitle: 'Fast checkout layout, customer display, receipt printer, and barcode peripherals',
    keys: [
      'pos_mode',
      'pos_auto_focus_barcode',
      'pos_default_qty_one',
      'pos_group_duplicate_items',
      'pos_beep_on_scan',
      'pos_sound_feedback',
      'pos_allow_negative_stock',
      'pos_default_payment_method',
      'pos_show_split_tender',
      'pos_print_immediately',
      'pos_open_cash_drawer',
      'pos_printer_interface',
      'pos_printer_name',
      'pos_customer_display_enabled',
    ],
  },
  {
    id: 'print',
    label: 'Print & Templates',
    subtitle: 'Regular laser themes, thermal ESC/POS layouts, company branding, and invoice footer',
    keys: [
      'print_printer_type',
      'print_theme',
      'print_page_size',
      'print_orientation',
      'print_text_size',
      'print_thermal_width',
      'print_thermal_theme',
      'print_thermal_auto_cut',
      'print_thermal_open_drawer',
      'print_thermal_extra_lines',
      'print_show_company_name',
      'print_show_logo',
      'print_show_address',
      'print_show_email',
      'print_show_phone',
      'print_show_gstin',
      'print_show_tax_details',
      'print_show_hsn_summary',
      'print_show_payment_mode',
      'print_show_bank_details',
      'print_show_upi_qr',
      'print_show_amount_words',
      'print_show_description',
      'print_show_received_amount',
      'print_show_balance_amount',
      'print_show_terms',
      'print_show_signature',
      'print_terms_text',
      'print_bank_account_id',
      'print_copies_count',
      'print_silent_direct',
    ],
  },
  {
    id: 'taxes',
    label: 'Taxes & GST',
    subtitle: 'GST registration, HSN/SAC codes, E-Way Bill threshold, TDS, and custom tax slabs',
    keys: [
      'tax_gst_enabled',
      'tax_hsn_sac_enabled',
      'tax_additional_cess_enabled',
      'tax_reverse_charge_enabled',
      'tax_state_of_supply_enabled',
      'tax_eway_bill_enabled',
      'tax_eway_bill_threshold',
      'tax_composite_scheme_enabled',
      'tax_tds_enabled',
      'tax_tcs_enabled',
      'tax_default_gst_mode',
    ],
  },
  {
    id: 'message',
    label: 'Transaction Messages',
    subtitle: 'WhatsApp, SMS, and Email templates with live variable preview and payment links',
    keys: [
      'msg_type_channel',
      'msg_send_sms_to_party',
      'msg_send_copy_to_self',
      'msg_send_automatic_sms',
      'msg_send_transaction_update',
      'msg_include_balance_in_msg',
      'msg_include_payment_link',
      'msg_send_payment_reminder',
      'msg_reminder_days_before',
      'msg_whatsapp_prefix',
      'msg_template_sale',
      'msg_template_payment_in',
      'msg_template_estimate',
      'msg_template_purchase',
      'msg_template_reminder',
    ],
  },
  {
    id: 'marketing-store',
    label: 'Marketing & Store',
    subtitle: 'Online store catalog, digital campaigns, loyalty points, and customer WhatsApp ordering',
    keys: [
      'mkt_store_enabled',
      'mkt_store_name',
      'mkt_store_slug',
      'mkt_store_whatsapp',
      'mkt_store_show_stock',
      'mkt_store_allow_cod',
      'mkt_store_allow_upi',
      'mkt_store_min_order_amount',
      'mkt_loyalty_enabled',
      'mkt_loyalty_points_per_100',
      'mkt_loyalty_point_value',
      'mkt_campaign_auto_birthday',
      'mkt_campaign_inactive_days',
    ],
  },
  {
    id: 'party',
    label: 'Parties',
    subtitle: 'Party grouping, credit limits, shipping addresses, loyalty rewards, and custom fields',
    keys: [
      'party_grouping_enabled',
      'party_shipping_address_enabled',
      'party_print_shipping_address',
      'party_credit_limit_enabled',
      'party_payment_reminder_enabled',
      'party_loyalty_point_enabled',
      'party_additional_fields_enabled',
      'party_custom_field_1_name',
      'party_custom_field_2_name',
      'party_custom_field_3_name',
    ],
  },
  {
    id: 'item',
    label: 'Items & Inventory',
    subtitle: 'Godowns, barcode scanners, wholesale pricing, stock units, MRP/batch/serial tracking',
    keys: [
      'app_godowns_enabled',
      'item_barcode_scanning_enabled',
      'item_stock_maintenance_enabled',
      'item_negative_stock_behavior',
      'item_manufacturing_enabled',
      'item_units_enabled',
      'item_default_unit',
      'item_categories_enabled',
      'item_party_wise_rate_enabled',
      'item_wholesale_price_enabled',
      'item_description_enabled',
      'item_count_quantity_decimals',
      'item_mrp_tracking_enabled',
      'item_batch_tracking_enabled',
      'item_expiry_tracking_enabled',
      'item_serial_tracking_enabled',
      'item_low_stock_alert_threshold',
    ],
  },
  {
    id: 'accounting',
    label: 'Accounting',
    subtitle: 'Chart of Accounts posting, journal auto-entries, balance sheet, and cash flow defaults',
    keys: [
      'acct_enabled',
      'acct_auto_post_journals',
      'acct_balance_sheet_enabled',
      'acct_profit_loss_enabled',
      'acct_cashflow_method',
      'acct_default_sales_ledger',
      'acct_default_purchase_ledger',
      'acct_default_cash_ledger',
      'acct_default_bank_ledger',
      'acct_lock_closed_period',
      'acct_show_cost_centers',
    ],
  },
  {
    id: 'multi-currency',
    label: 'Multi-Currency',
    subtitle: 'Foreign currency invoicing, live exchange rate updates, and FX gain/loss tracking',
    keys: [
      'mc_enabled',
      'mc_base_currency',
      'mc_show_exchange_rate_on_invoice',
      'mc_auto_fetch_rates',
      'mc_fx_gain_loss_account',
      'mc_currencies_json',
    ],
  },
  {
    id: 'security-access',
    label: 'Security & Access',
    subtitle: 'PIN lock, Multi-User staff roles, permissions matrix, and 4-layer recovery setup',
    keys: [
      'app_passcode_enabled',
      'security_mode',
      'security_multi_user_enabled',
      'security_idle_lock_minutes',
      'security_recovery_phone',
      'security_recovery_email',
      'security_recovery_questions',
    ],
  },
  {
    id: 'shortcuts',
    label: 'Keyboard Shortcuts',
    subtitle: 'Global navigation hotkeys, billing actions, and POS keyboard remapping',
    keys: ['kb_shortcuts_enabled', 'kb_custom_bindings_json'],
  },
];

export const SETTINGS_SEARCH_INDEX: SettingsSearchItem[] = [
  // General
  { key: 'app_theme_mode', category: 'general', section: 'Appearance', title: 'Desktop Theme Mode', description: 'Switch between Light, Dark, or follow System theme', keywords: 'theme dark light system appearance mode' },
  { key: 'app_accent_palette', category: 'general', section: 'Appearance', title: 'Brand Accent Color Palette', description: 'Customize primary brand highlight color across controls', keywords: 'accent palette color royal blue' },
  { key: 'app_font_scale_pct', category: 'general', section: 'Appearance', title: 'Global Typography Scale', description: 'Adjust overall UI scale from 90% to 135%', keywords: 'zoom font scale percentage size' },
  { key: 'app_font_family', category: 'general', section: 'Appearance', title: 'Interface Font Family', description: 'Select primary typography across billing and reports', keywords: 'font typography inter jakarta roboto family ui' },
  { key: 'app_table_density', category: 'general', section: 'Appearance', title: 'Table Row Density', description: 'Switch tables between Comfortable and high-density Compact mode', keywords: 'compact comfortable density table rows' },
  { key: 'app_currency_symbol', category: 'general', section: 'Regional', title: 'Base Business Currency Symbol', description: 'Primary voucher symbol (₹, $, €, £, د.إ) and decimal places', keywords: 'currency symbol rupee inr dollar usd decimal' },
  { key: 'app_date_format', category: 'general', section: 'Regional', title: 'Date Display Format', description: 'Format dates across tables, invoices, and reports', keywords: 'date format dd-mm-yyyy dd/mm/yyyy yyyy-mm-dd' },
  { key: 'app_industry_preset', category: 'general', section: 'Regional', title: 'Business Industry Preset', description: 'Tailor defaults for Retail, Wholesale, Services, Pharmacy, or Restaurant', keywords: 'industry preset retail pharmacy wholesale restaurant' },
  { key: 'app_auto_backup', category: 'general', section: 'Safeguards', title: 'Auto-Backup on App Exit', description: 'Create automatic local SQLite recovery snapshot upon exit', keywords: 'backup auto save cloud restore' },
  { key: 'app_audit_trail', category: 'general', section: 'Safeguards', title: 'Statutory MCA Audit Trail', description: 'Record forensic user/timestamp audit trail for every mutation', keywords: 'audit trail history log security' },
  { key: 'default_period_home', category: 'general', section: 'Period Defaults', title: 'Default Time Period Filters Across Pages', description: 'Default timeframe for Home, Sales, Purchases, Reports & Accounting', keywords: 'default date range period this month quarter year' },

  // Taskbar & Sidebar
  { key: 'app_sidebar_font_px', category: 'taskbar-sidebar', section: 'Sidebar Layout', title: 'Sidebar Navigation Text Size', description: 'Adjust sidebar label font size from 13px to 17px', keywords: 'sidebar font size text menu px' },
  { key: 'app_sidebar_size', category: 'taskbar-sidebar', section: 'Sidebar Layout', title: 'Sidebar Width & Density', description: 'Choose Standard, Comfortable, or Large Wide navigation rail', keywords: 'sidebar width compact standard large' },
  { key: 'sidebar_long_menu_mode', category: 'taskbar-sidebar', section: 'Sidebar Layout', title: 'Long Sidebar Menu Labels Mode', description: 'Multi-line expanded, hover marquee, or single-line compact labels', keywords: 'wrap truncate marquee multiline sidebar label' },
  { key: 'app_keep_sidebar_expanded', category: 'taskbar-sidebar', section: 'Sidebar Layout', title: 'Keep Left Sidebar Sub-Menus Expanded', description: 'Keep Sale, Purchase, Cash & Bank, and Inventory expanded on startup', keywords: 'sidebar expanded width collapse' },
  { key: 'settings_auto_collapse_sidebar', category: 'taskbar-sidebar', section: 'Sidebar Layout', title: 'Auto-Collapse Sidebar When Opening Settings', description: 'Automatically compact navigation rail while configuring preferences', keywords: 'auto collapse sidebar settings focus' },
  { key: 'sidebar_show_online_store', category: 'taskbar-sidebar', section: 'Visibility', title: 'Left Sidebar Section Visibility', description: 'Show or hide Online Store, Marketing, Accounting, Reports, Utilities, and Manufacturing BOM', keywords: 'sidebar visibility online store marketing accounting reports utilities manufacturing' },
  { key: 'app_sidebar_menu_order', category: 'taskbar-sidebar', section: 'Order', title: 'Customize Left Menu Order', description: 'Reorder primary navigation links with drag or Up/Down buttons', keywords: 'reorder drag drop navigation taskbar sidebar' },
  { key: 'sidebar_default_route_online_store', category: 'taskbar-sidebar', section: 'Defaults', title: 'Default First Sub-Page per Menu', description: 'Pick which view opens first when clicking any parent menu in the sidebar', keywords: 'default route sale invoice pos estimate purchase' },

  // Transaction
  { key: 'txn_enable_estimate', category: 'transaction', section: 'Workflow Modules', title: 'Enabled Sales Workflow Modules', description: 'Enable Estimate/Quotation, Proforma Invoice, Sale/Purchase Orders, and Delivery Challan', keywords: 'estimate quotation proforma order delivery challan module enable' },
  { key: 'txn_default_sale_type', category: 'transaction', section: 'Billing Rules', title: 'Default Sale Mode (Credit vs Cash)', description: 'Start new invoices in Cash Sale or Credit/Party mode by default', keywords: 'cash credit default sale mode' },
  { key: 'txn_invoice_prefix', category: 'transaction', section: 'Numbering', title: 'Voucher Numbering Prefixes', description: 'Configure prefixes for Invoices, Estimates, Orders, Payments, and Expenses', keywords: 'prefix numbering invoice estimate order payment expense' },
  { key: 'txn_item_level_tax', category: 'transaction', section: 'Line Items', title: 'Item-wise Tax & Discount Columns', description: 'Enable per-item GST rates and line-level discounts inside invoice entry', keywords: 'item tax discount header rate' },
  { key: 'txn_round_off_total', category: 'transaction', section: 'Totals', title: 'Round Off Invoice Totals', description: 'Automatically round grand totals to nearest integer using chosen rule', keywords: 'round off ceiling floor nearest rupee' },
  { key: 'txn_allow_free_item_qty', category: 'transaction', section: 'Line Items', title: 'Free Item Quantity Column', description: 'Track promotional bonus quantities separately from billed qty', keywords: 'free quantity promo bonus scheme' },
  { key: 'txn_delivery_charges_enabled', category: 'transaction', section: 'Extra Charges', title: 'Delivery, Shipping & Packaging Charges', description: 'Expose freight, packaging, and delivery fee rows on vouchers', keywords: 'delivery freight shipping packaging fee extra' },
  { key: 'txn_passcode_on_edit_delete', category: 'transaction', section: 'Safeguards', title: 'Passcode Lock on Edit/Delete', description: 'Require PIN authorization before editing or voiding saved bills', keywords: 'passcode security edit delete invoice' },
  { key: 'txn_display_qr_code', category: 'transaction', section: 'QR Codes', title: 'UPI & E-Invoice QR Codes', description: 'Render dynamic UPI collection QR and IRP E-Invoice QR on bills', keywords: 'qr code upi payment e-invoice' },

  // POS & Hardware
  { key: 'pos_mode', category: 'pos', section: 'Checkout Mode', title: 'POS Interface Mode', description: 'Choose Fast Touch, Supermarket Barcode, or Restaurant Counter layout', keywords: 'pos billing touch keyboard retail supermarket restaurant' },
  { key: 'pos_auto_focus_barcode', category: 'pos', section: 'Scanner', title: 'Auto-Focus Barcode Input', description: 'Keep USB/HID barcode scanner input continuously focused during checkout', keywords: 'barcode scanner gun focus pos' },
  { key: 'pos_print_immediately', category: 'pos', section: 'Printing', title: 'Silent Direct Print', description: 'Send POS receipts straight to configured printer without preview modal', keywords: 'silent direct print thermal receipt pos' },
  { key: 'pos_open_cash_drawer', category: 'pos', section: 'Peripherals', title: 'Auto Kick Cash Drawer', description: 'Send RJ11 cash drawer pulse immediately after completing cash sales', keywords: 'cash drawer rj11 till open' },
  { key: 'pos_customer_display_enabled', category: 'pos', section: 'Peripherals', title: 'Customer Pole Display', description: 'Mirror running cart total on secondary customer-facing display', keywords: 'customer pole display second screen pos' },

  // Print & Templates
  { key: 'print_printer_type', category: 'print', section: 'Printer', title: 'Default Printer Type', description: 'Switch between Regular A4/A5 Laser or Thermal 58mm/80mm Roll', keywords: 'printer regular a4 thermal 80mm 58mm' },
  { key: 'print_theme', category: 'print', section: 'Templates', title: 'Invoice Print Theme & Layout', description: 'Select invoice design theme, paper size, orientation, and font sizing', keywords: 'theme template design gst classic modern' },
  { key: 'print_thermal_width', category: 'print', section: 'Thermal', title: 'Thermal Roll Paper Width', description: 'Set 58mm (2 inch) or 80mm (3 inch) ESC/POS roll dimensions', keywords: 'thermal paper width 2 inch 3 inch 58mm 80mm' },
  { key: 'print_show_upi_qr', category: 'print', section: 'Branding', title: 'Dynamic UPI QR & Bank Details', description: 'Include UPI collection QR code and selected bank account on prints', keywords: 'qr code upi print invoice bank' },
  { key: 'print_terms_text', category: 'print', section: 'Footer', title: 'Terms, Conditions & Signature', description: 'Customize declaration text, authorized signatory block, and copy count', keywords: 'terms conditions declaration signature footer' },

  // Taxes & GST
  { key: 'tax_gst_enabled', category: 'taxes', section: 'GST Setup', title: 'Enable GST Billing', description: 'Turn on CGST/SGST/IGST calculation and GST compliance reports', keywords: 'gst tax cgst sgst igst' },
  { key: 'tax_hsn_sac_enabled', category: 'taxes', section: 'GST Setup', title: 'HSN / SAC Codes', description: 'Enable HSN/SAC item code entry and voucher summary tables', keywords: 'hsn sac commodity code gstr' },
  { key: 'tax_eway_bill_enabled', category: 'taxes', section: 'Compliance', title: 'E-Way Bill Threshold Alerts', description: 'Monitor invoice value thresholds for E-Way Bill generation', keywords: 'eway bill threshold 50000 transport' },
  { key: 'tax_reverse_charge_enabled', category: 'taxes', section: 'Compliance', title: 'Reverse Charge Mechanism (RCM)', description: 'Support reverse-charge GST purchases and liabilities', keywords: 'rcm reverse charge' },
  { key: 'tax_composite_scheme_enabled', category: 'taxes', section: 'GST Setup', title: 'GST Composition Scheme', description: 'Switch billing rules for registered composition dealers', keywords: 'composition scheme cmp-08' },
  { key: 'tax_tds_enabled', category: 'taxes', section: 'Withholding', title: 'TDS & TCS Deductions', description: 'Enable Tax Deducted/Collected at Source voucher rows', keywords: 'tds tcs income tax deduction' },

  // Transaction Messages
  { key: 'msg_type_channel', category: 'message', section: 'Delivery', title: 'Default Messaging Channel', description: 'Pick WhatsApp, SMS, or Email as primary dispatch route', keywords: 'whatsapp sms email message channel' },
  { key: 'msg_send_automatic_sms', category: 'message', section: 'Automation', title: 'Automatic Voucher Notifications', description: 'Automatically dispatch receipt alerts upon saving invoices or payments', keywords: 'auto sms whatsapp notify invoice save' },
  { key: 'msg_send_payment_reminder', category: 'message', section: 'Reminders', title: 'Overdue Payment Reminders', description: 'Schedule automated reminders prior to or after invoice due dates', keywords: 'payment reminder overdue due collection' },
  { key: 'msg_template_sale', category: 'message', section: 'Templates', title: 'Message Templates & Variables', description: 'Customize dynamic tags like {PARTY_NAME}, {AMOUNT}, and {BALANCE}', keywords: 'template invoice variable party amount balance' },

  // Marketing & Store
  { key: 'mkt_store_enabled', category: 'marketing-store', section: 'Storefront', title: 'Online Storefront & WhatsApp Catalog', description: 'Manage online catalog slug, stock visibility, COD, and UPI orders', keywords: 'online store catalog website link order' },
  { key: 'mkt_loyalty_enabled', category: 'marketing-store', section: 'Loyalty', title: 'Customer Loyalty Points', description: 'Configure earn rate per ₹100 spent and point redemption value', keywords: 'loyalty points cashback reward' },
  { key: 'mkt_campaign_auto_birthday', category: 'marketing-store', section: 'Campaigns', title: 'Birthday & Win-Back Campaigns', description: 'Automate greeting offers and inactive customer re-engagement', keywords: 'campaign marketing birthday winback' },

  // Parties
  { key: 'party_grouping_enabled', category: 'party', section: 'Organization', title: 'Party Grouping & Categories', description: 'Classify customers and suppliers into custom segments', keywords: 'party group customer supplier category' },
  { key: 'party_credit_limit_enabled', category: 'party', section: 'Controls', title: 'Credit Limit Warnings & Enforcement', description: 'Monitor overdue receivables and alert before exceeding limits', keywords: 'credit limit balance limit overdue block' },
  { key: 'party_shipping_address_enabled', category: 'party', section: 'Addresses', title: 'Billing & Shipping Addresses', description: 'Track separate delivery consignee address and print on vouchers', keywords: 'shipping address consignee party' },
  { key: 'party_additional_fields_enabled', category: 'party', section: 'Custom Fields', title: 'Party Custom Fields', description: 'Capture Drug License, FSSAI, or regional IDs on party profiles', keywords: 'custom fields extra party fssai license' },

  // Items & Inventory
  { key: 'app_godowns_enabled', category: 'item', section: 'Warehouses', title: 'Multi-Warehouse & Godown Transfers', description: 'Manage multiple stock godowns, racks, and inter-warehouse transfers', keywords: 'godown warehouse stock transfer multi location' },
  { key: 'item_barcode_scanning_enabled', category: 'item', section: 'Catalog', title: 'Barcode Scanning & SKU Labels', description: 'Generate and scan EAN/UPC/Code128 item barcodes', keywords: 'barcode sku ean upc scanner' },
  { key: 'item_stock_maintenance_enabled', category: 'item', section: 'Inventory', title: 'Real-Time Stock Maintenance', description: 'Track opening, inward, outward, and closing inventory quantities', keywords: 'stock inventory qty count' },
  { key: 'item_negative_stock_behavior', category: 'item', section: 'Inventory', title: 'Negative Stock Policy', description: 'Choose between Warn, Hard Block, or Allow on zero stock', keywords: 'negative stock block warn allow zero' },
  { key: 'item_batch_tracking_enabled', category: 'item', section: 'Traceability', title: 'Batch, Mfg & Expiry Date Tracking', description: 'Track lot batches, manufacturing dates, and shelf expiry dates', keywords: 'batch expiry mfg pharma lot' },
  { key: 'item_serial_tracking_enabled', category: 'item', section: 'Traceability', title: 'Serial Number & IMEI Tracking', description: 'Capture unique item serial numbers or IMEI per unit sold', keywords: 'serial imei warranty electronics' },
  { key: 'item_mrp_tracking_enabled', category: 'item', section: 'Pricing', title: 'MRP & Wholesale Tier Pricing', description: 'Enable printed MRP, wholesale slab tiers, and party-specific rates', keywords: 'mrp retail price wholesale bulk b2b party rate' },

  // Accounting
  { key: 'acct_enabled', category: 'accounting', section: 'General Ledger', title: 'Double-Entry Accounting & COA', description: 'Enable automated Chart of Accounts posting across vouchers', keywords: 'double entry chart of accounts ledger tally' },
  { key: 'acct_auto_post_journals', category: 'accounting', section: 'Automation', title: 'Auto-Post Journal Entries', description: 'Automatically balance ledger postings for invoices, bills, and receipts', keywords: 'journal voucher debit credit auto post' },
  { key: 'acct_cashflow_method', category: 'accounting', section: 'Statements', title: 'Cash Flow & Cost Centers', description: 'Configure direct/indirect cash flow method and department tracking', keywords: 'cash flow statement balance sheet p&l cost center' },

  // Multi-Currency
  { key: 'mc_enabled', category: 'multi-currency', section: 'Forex', title: 'Multi-Currency Billing & Rates', description: 'Invoice overseas clients in USD, EUR, AED with daily rate sync', keywords: 'multi currency foreign exchange usd eur aed forex' },

  // Security & Access
  { key: 'app_passcode_enabled', category: 'security-access', section: 'PIN Lock', title: 'App Passcode & Startup Lock', description: 'Require security PIN upon launching or waking the desktop app', keywords: 'passcode pin lock password startup security' },
  { key: 'security_mode', category: 'security-access', section: 'Protection Mode', title: 'Security Mode & Multi-User RBAC', description: 'Configure Security Off, Owner PIN Lock, or Multi-User Staff Permissions', keywords: 'pin lock security mode multi user staff role rbac owner' },
  { key: 'security_idle_lock_minutes', category: 'security-access', section: 'Session Lock', title: 'Auto-Lock After Inactivity', description: 'Lock session automatically after idle minutes', keywords: 'idle auto lock timeout inactivity pin' },
  { key: 'security_recovery_phone', category: 'security-access', section: 'Recovery', title: '4-Layer PIN Recovery Setup', description: 'Configure emergency recovery phone, email, and security questions', keywords: 'forgot pin recovery backup phone email security questions' },

  // Keyboard Shortcuts
  { key: 'kb_shortcuts_enabled', category: 'shortcuts', section: 'Hotkeys', title: 'Global Keyboard Shortcuts', description: 'Customize Alt/Ctrl hotkeys for billing, search, and navigation', keywords: 'hotkey shortcut alt+s alt+p ctrl+f keybinding' },
];
