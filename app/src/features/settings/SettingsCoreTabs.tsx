import React, { useEffect, useState } from 'react';
import {
  Barcode,
  Building2,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  GitBranch,
  Percent,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Save,
  Shield,
  Sliders,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ACCENT_PALETTES, useAppSettingsStore } from '../../store/settings.store';
import { TextSizeOption, useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { useTaxStore } from '../../store/tax.store';
import { usePrintStore } from '../../store/print.store';
import { PaperSizeThermal, THERMAL_THEMES, ThermalThemeId } from '../../types/print';
import {
  SETTINGS_ACTION_BTN_CLASS,
  SETTINGS_INPUT_CLASS,
  SETTINGS_SELECT_CLASS,
  SETTINGS_TEXTAREA_CLASS,
  SettingRow,
  SettingSegmentedGroup,
  SettingToggleRow,
  SettingToggleSwitch,
  SettingsSectionCard,
} from './SettingsPrimitives';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol } from '../../utils/currency';

export { SettingToggleRow };

interface CoreTabsProps {
  highlightKey?: string | null;
}

export const GeneralSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { setTextSize, setCurrentRoute } = useUIStore();
  const { activeCompany } = useCompanyStore();

  const isHi = (k: string) => highlightKey === k;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        {/* Appearance & Ergonomics */}
        <SettingsSectionCard
          icon={<Sparkles className="w-4 h-4" />}
          title="Appearance & Theme"
          description="Control desktop color theme, accent palette, interface typography, and zoom scale"
        >
          <SettingRow
            label="Desktop Theme Mode"
            description="Switch workspace between Light, Dark, or follow System settings"
            highlight={isHi('app_theme_mode')}
          >
            <SettingSegmentedGroup
              value={getVal('app_theme_mode', 'light')}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'system', label: 'System' },
              ]}
              onChange={(val) => void setSetting('app_theme_mode', val)}
            />
          </SettingRow>

          <div className="py-2.5 border-b border-slate-100/80 dark:border-border/60 space-y-2">
            <div className="text-[13.5px] font-medium text-slate-900 dark:text-foreground">
              Brand Accent Color Palette
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ACCENT_PALETTES.map((pal) => {
                const active = getVal('app_accent_palette', 'royal_blue') === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    onClick={() => void setSetting('app_accent_palette', pal.id)}
                    className={`h-9 px-2.5 rounded-lg border text-[12px] font-semibold flex items-center gap-2 transition-all ${
                      active
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-secondary text-slate-700 dark:text-foreground'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: pal.swatchHex }}
                    />
                    <span className="truncate">{pal.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="py-2.5 border-b border-slate-100/80 dark:border-border/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-medium text-slate-900 dark:text-foreground">
                Global Typography Scale
              </span>
              <span className="text-[12px] font-semibold text-blue-600 dark:text-blue-400">
                {getVal('app_font_scale_pct', '112.5')}%
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { pct: '95', label: '95%', size: 'compact' as TextSizeOption },
                { pct: '100', label: '100%', size: 'comfortable' as TextSizeOption },
                { pct: '112.5', label: '112.5% ★', size: 'comfortable' as TextSizeOption },
                { pct: '125', label: '125%', size: 'large' as TextSizeOption },
                { pct: '135', label: '135%', size: 'extra-large' as TextSizeOption },
              ].map((opt) => {
                const active = getVal('app_font_scale_pct', '112.5') === opt.pct;
                return (
                  <button
                    key={opt.pct}
                    type="button"
                    onClick={() => {
                      setTextSize(opt.size);
                      void setSetting('app_font_scale_pct', opt.pct);
                      void setSetting('app_text_size', opt.size);
                    }}
                    className={`h-8 px-1 text-[11px] rounded-lg border font-semibold transition-colors ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-secondary text-slate-700 dark:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <input
              type="range"
              min={90}
              max={135}
              step={2.5}
              value={parseFloat(getVal('app_font_scale_pct', '112.5')) || 112.5}
              onChange={(e) => void setSetting('app_font_scale_pct', e.target.value)}
              className="w-full accent-blue-600 cursor-pointer"
            />
            <div className="flex justify-between text-[11px] text-slate-500 dark:text-muted-foreground">
              <span>Compact 90%</span>
              <span>Recommended 112.5%</span>
              <span>Max 135%</span>
            </div>
          </div>

          <SettingRow
            label="Interface Font Family"
            description="Typography applied across billing, tables, and financial reports"
            highlight={isHi('app_font_family')}
          >
            <ModernSelect
              value={getVal('app_font_family', 'inter')}
              onChange={(e) => void setSetting('app_font_family', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-48`}
            >
              <option value="inter">Inter (Modern UI)</option>
              <option value="jakarta">Plus Jakarta Sans</option>
              <option value="roboto">Roboto (Classic)</option>
              <option value="system">System UI Default</option>
              <option value="mono">JetBrains Mono</option>
            </ModernSelect>
          </SettingRow>

          <SettingRow
            label="Table Row Density"
            description="Adjust table padding across invoices, ledgers, and stock lists"
            highlight={isHi('app_table_density')}
          >
            <SettingSegmentedGroup
              value={getVal('app_table_density', 'comfortable')}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ]}
              onChange={(val) => void setSetting('app_table_density', val)}
            />
          </SettingRow>

          <SettingRow
            label="Display Zoom Scale"
            description="Global viewport zoom multiplier across windows"
          >
            <SettingSegmentedGroup
              value={getVal('app_screen_scale', '100%')}
              options={[
                { value: '90%', label: '90%' },
                { value: '100%', label: '100%' },
                { value: '110%', label: '110%' },
                { value: '120%', label: '120%' },
              ]}
              onChange={(val) => void setSetting('app_screen_scale', val)}
            />
          </SettingRow>

          <SettingRow
            label="Default Startup Landing Page"
            description="Initial workspace opened upon app launch"
          >
            <ModernSelect
              value={getVal('app_startup_page', 'dashboard')}
              onChange={(e) => void setSetting('app_startup_page', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-48`}
            >
              <option value="dashboard">Home Dashboard</option>
              <option value="pos">High-Speed POS Terminal</option>
              <option value="sales">Sale Invoices</option>
              <option value="accounting">Accounting Day Book</option>
            </ModernSelect>
          </SettingRow>
        </SettingsSectionCard>

        {/* Regional & Formatting + Data Safeguards */}
        <div className="space-y-5">
          <SettingsSectionCard
            icon={<Sliders className="w-4 h-4" />}
            title="Regional & Number Formatting"
            description="Currency symbol, decimal precision, date display format, and business preset"
          >
            <SettingRow
              label="Number Formatting System"
              description="Comma grouping used across dashboards and financial reports"
            >
              <ModernSelect
                value={getVal('app_number_system', 'indian')}
                onChange={(e) => void setSetting('app_number_system', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-56`}
              >
                <option value="indian">Indian Lakhs / Crores ({getActiveCurrencySymbol()}12,34,567.00)</option>
                <option value="international">International Millions ({getActiveCurrencySymbol()}1,234,567.00)</option>
              </ModernSelect>
            </SettingRow>

            <SettingRow
              label="Date Display Format"
              description="Preferred date format in vouchers, registers, and filters"
              highlight={isHi('app_date_format')}
            >
              <ModernSelect
                value={getVal('app_date_format', 'DD-MM-YYYY')}
                onChange={(e) => void setSetting('app_date_format', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-56`}
              >
                <option value="DD-MM-YYYY">DD-MM-YYYY (03-12-2026)</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY (03/12/2026)</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-03)</option>
                <option value="DD MMM YYYY">DD MMM YYYY (03 Dec 2026)</option>
              </ModernSelect>
            </SettingRow>

            <SettingRow
              label="Base Business Currency Symbol"
              description="Primary voucher currency shown alongside amounts"
              highlight={isHi('app_currency_symbol')}
            >
              <ModernSelect
                value={getVal('app_currency_symbol', getActiveCurrencySymbol())}
                onChange={(e) => void setSetting('app_currency_symbol', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-56`}
              >
                <option value="₹">₹ — Indian Rupee (INR)</option>
                <option value="$">$ — US Dollar (USD)</option>
                <option value="€">€ — Euro (EUR)</option>
                <option value="£">£ — British Pound (GBP)</option>
                <option value="د.إ">د.إ — UAE Dirham (AED)</option>
                <option value="S$">S$ — Singapore Dollar (SGD)</option>
              </ModernSelect>
            </SettingRow>

            <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100/80 dark:border-border/60">
              <div>
                <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1">
                  Amount Decimals
                </label>
                <ModernSelect
                  value={getVal('app_amount_decimals', '2')}
                  onChange={(e) => void setSetting('app_amount_decimals', e.target.value)}
                  className={`${SETTINGS_SELECT_CLASS} w-full`}
                >
                  <option value="0">{`0 (${getVal('app_currency_symbol', getActiveCurrencySymbol())}1,250)`}</option>
                  <option value="2">{`2 (${getVal('app_currency_symbol', getActiveCurrencySymbol())}1,250.00)`}</option>
                  <option value="3">{`3 (${getVal('app_currency_symbol', getActiveCurrencySymbol())}1,250.000)`}</option>
                </ModernSelect>
              </div>
              <div>
                <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1">
                  Quantity Decimals
                </label>
                <ModernSelect
                  value={getVal('app_qty_decimals', '2')}
                  onChange={(e) => void setSetting('app_qty_decimals', e.target.value)}
                  className={`${SETTINGS_SELECT_CLASS} w-full`}
                >
                  <option value="0">0 (5 PCS)</option>
                  <option value="2">2 (5.25 KG)</option>
                  <option value="3">3 (5.250 KG)</option>
                </ModernSelect>
              </div>
            </div>

            <SettingRow
              label="Business Industry Preset"
              description="Tailor default billing and catalog metadata for your sector"
              highlight={isHi('app_industry_preset')}
            >
              <ModernSelect
                value={getVal('app_industry_preset', 'retail')}
                onChange={(e) => void setSetting('app_industry_preset', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-56`}
              >
                <option value="retail">General Retail &amp; Superstore</option>
                <option value="wholesale">Wholesale &amp; B2B Distribution</option>
                <option value="services">Professional Services &amp; Agency</option>
                <option value="pharmacy">Pharmacy / Medical Store</option>
                <option value="restaurant">Restaurant / Cafe / F&amp;B</option>
              </ModernSelect>
            </SettingRow>
          </SettingsSectionCard>

          <SettingsSectionCard
            icon={<Shield className="w-4 h-4" />}
            title="Business Profile & Data Safeguards"
            description="Active company identity, automatic exit backups, and forensic audit logging"
          >
            <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-secondary/30 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="text-[13.5px] font-semibold text-slate-900 dark:text-foreground truncate">
                    {activeCompany?.name || 'My Company'}
                  </span>
                  <Badge variant="success" className="text-[10px]">
                    ACTIVE
                  </Badge>
                </div>
                <p className="text-[12px] text-slate-500 dark:text-muted-foreground">
                  State: {activeCompany?.state || 'GST Registered'}
                  {activeCompany?.gstin ? ` · GSTIN: ${activeCompany.gstin}` : ''}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCurrentRoute('my-company')}
                className={SETTINGS_ACTION_BTN_CLASS}
              >
                Edit Company Profile →
              </Button>
            </div>

            <SettingToggleRow
              checked={getBool('app_auto_backup', true)}
              onChange={(val) => void setSetting('app_auto_backup', val)}
              label="Auto-Backup on App Exit"
              description="Create automatic local SQLite recovery snapshot upon closing"
              highlight={isHi('app_auto_backup')}
            />

            <SettingToggleRow
              checked={getBool('app_audit_trail', true)}
              onChange={(val) => void setSetting('app_audit_trail', val)}
              label="Statutory MCA Audit Trail"
              description="Record immutable user & timestamp audit history for every mutation"
              highlight={isHi('app_audit_trail')}
            />
          </SettingsSectionCard>
        </div>
      </div>

      {/* Default Analytics & Module Date/Time Period Filters */}
      <SettingsSectionCard
        icon={<Calendar className="w-4 h-4" />}
        title="Default Time Period Filters Across Pages"
        description="Choose the default timeframe pre-selected when opening Analytics, Sales, Purchases, Reports, and Accounting"
        className={isHi('default_period_home') ? 'ring-2 ring-amber-400/70' : ''}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            { key: 'default_period_home', label: 'Home Analytics', fallback: 'this_month', extra: false },
            { key: 'default_period_sales', label: 'Sale Pages', fallback: 'this_month', extra: false },
            { key: 'default_period_purchase', label: 'Purchase Pages', fallback: 'this_month', extra: false },
            { key: 'default_period_reports', label: 'Reports Suite', fallback: 'this_month', extra: true },
            { key: 'default_period_accounting', label: 'Accounting Books', fallback: 'this_year', extra: false },
          ].map((item) => (
            <div key={item.key}>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                {item.label}
              </label>
              <ModernSelect
                value={getVal(item.key, item.fallback)}
                onChange={(e) => void setSetting(item.key, e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                <option value="today">Today</option>
                <option value="this_week">This Week</option>
                <option value="this_month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="this_quarter">This Quarter</option>
                <option value="half_year">Half Year (6 Months)</option>
                <option value="this_year">This Year</option>
                {item.extra && <option value="this_fy">This Financial Year</option>}
                {item.extra && <option value="all_time">All Time</option>}
              </ModernSelect>
            </div>
          ))}
        </div>
      </SettingsSectionCard>
    </div>
  );
};

export const TransactionSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting, prefixes, updatePrefix } = useAppSettingsStore();
  const [prefixDrafts, setPrefixDrafts] = useState<Record<number, { prefix: string; seq: string }>>({});
  const [prefixSavedId, setPrefixSavedId] = useState<number | null>(null);

  const isHi = (k: string) => highlightKey === k;

  const getDraft = (vt: number, defPrefix: string, defSeq: number) =>
    prefixDrafts[vt] || { prefix: defPrefix, seq: String(defSeq) };

  const handleSavePrefix = async (vt: number, currentPrefix: string, currentSeq: number) => {
    const d = getDraft(vt, currentPrefix, currentSeq);
    const ok = await updatePrefix(vt, d.prefix, Number(d.seq) || 1);
    if (ok) {
      setPrefixSavedId(vt);
      setTimeout(() => setPrefixSavedId(null), 1500);
    }
  };

  return (
    <div className="space-y-5">
      {/* Relocated Sales Workflow Modules Card */}
      <SettingsSectionCard
        icon={<GitBranch className="w-4 h-4" />}
        title="Enabled Sales Workflow Modules"
        description="Toggle which pre-sale, quotation, order, and dispatch vouchers appear in your sales workflow"
        className={isHi('txn_enable_estimate') ? 'ring-2 ring-amber-400/70' : ''}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8">
          <SettingToggleRow
            checked={getBool('txn_enable_estimate', true)}
            onChange={(v) => void setSetting('txn_enable_estimate', v)}
            label="Estimates & Quotations"
            description="Create non-posting price quotes convertible into invoices"
            highlight={isHi('txn_enable_estimate')}
          />
          <SettingToggleRow
            checked={getBool('txn_enable_proforma', true)}
            onChange={(v) => void setSetting('txn_enable_proforma', v)}
            label="Proforma Invoices"
            description="Issue advance billing proformas prior to GST tax invoicing"
          />
          <SettingToggleRow
            checked={getBool('txn_enable_orders', true)}
            onChange={(v) => void setSetting('txn_enable_orders', v)}
            label="Sale & Purchase Orders"
            description="Track open customer and supplier commitments with fulfillment status"
          />
          <SettingToggleRow
            checked={getBool('txn_enable_delivery_challan', true)}
            onChange={(v) => void setSetting('txn_enable_delivery_challan', v)}
            label="Delivery Challans"
            description="Dispatch goods with returnable or non-returnable challans"
          />
        </div>
      </SettingsSectionCard>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* Column 1: Invoice & Bill Behavior */}
        <SettingsSectionCard
          icon={<Receipt className="w-4 h-4" />}
          title="Invoice & Bill Behavior"
          description="Voucher numbering, default modes, and entry validation rules"
        >
          <SettingToggleRow
            checked={getBool('txn_header_invoice_no', true)}
            onChange={(v) => void setSetting('txn_header_invoice_no', v)}
            label="Auto-Generate Voucher Numbers"
            highlight={isHi('txn_header_invoice_no')}
          />
          <SettingToggleRow
            checked={getBool('txn_reset_seq_yearly', false)}
            onChange={(v) => void setSetting('txn_reset_seq_yearly', v)}
            label="Reset Sequence Yearly (April 1st)"
            description="Restart counter numbering cleanly each new FY"
          />
          <SettingToggleRow
            checked={getBool('txn_cash_sale_default', false)}
            onChange={(v) => void setSetting('txn_cash_sale_default', v)}
            label="Default to Walk-in / Cash Sale"
            description="Pre-select Cash Sale instead of blank customer picker"
          />
          <SettingToggleRow
            checked={getBool('autoFocusItemsAfterParty', true)}
            onChange={(v) => void setSetting('autoFocusItemsAfterParty', v)}
            label="Jump Cursor to Items After Party"
            description="Skip phone & address fields when customer is selected"
          />
          <SettingToggleRow
            checked={getBool('confirmCloseVoucher', true)}
            onChange={(v) => void setSetting('confirmCloseVoucher', v)}
            label="Confirm Before Closing Unsaved Form"
          />
          <SettingToggleRow
            checked={getBool('txn_allow_zero_value', false)}
            onChange={(v) => void setSetting('txn_allow_zero_value', v)}
            label="Allow Zero-Value / Sample Invoices"
          />
          <SettingToggleRow
            checked={getBool('txn_merge_duplicate_items', false)}
            onChange={(v) => void setSetting('txn_merge_duplicate_items', v)}
            label="Merge Duplicate Items Automatically"
            description="Increment existing line quantity when same item is picked twice"
          />
          <SettingToggleRow
            checked={getBool('txn_mandatory_phone_credit', false)}
            onChange={(v) => void setSetting('txn_mandatory_phone_credit', v)}
            label="Mandatory Phone on Credit Bills"
            description="Require customer mobile before saving unpaid balance"
          />

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-border">
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1">
                Default Payment Mode
              </label>
              <ModernSelect
                value={getVal('txn_default_payment_mode', 'CASH')}
                onChange={(e) => void setSetting('txn_default_payment_mode', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK">Bank Transfer</option>
                <option value="CREDIT">Credit / Unpaid</option>
              </ModernSelect>
            </div>
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1">
                Default Due Days
              </label>
              <input
                type="number"
                min={0}
                max={365}
                value={getVal('txn_default_due_days', '0')}
                onChange={(e) => void setSetting('txn_default_due_days', e.target.value)}
                className={`${SETTINGS_INPUT_CLASS} w-full font-mono`}
              />
            </div>
          </div>
        </SettingsSectionCard>

        {/* Column 2: Optional Fields & Table Columns */}
        <SettingsSectionCard
          icon={<Sliders className="w-4 h-4" />}
          title="Optional Fields & Columns"
          description="Control extra metadata fields and grid columns inside vouchers"
        >
          {[
            { key: 'txn_po_details', label: 'Show Customer PO Number & Date', def: true },
            { key: 'txn_eway_bill', label: 'Show E-Way Bill & Transport Details', def: true },
            { key: 'txn_show_shipping_address', label: 'Show Delivery / Shipping Address', def: true },
            { key: 'txn_show_salesman', label: 'Show Salesman / Executive Selector', def: true },
            { key: 'txn_show_mrp_column', label: 'Show Item MRP Column', def: true },
            { key: 'txn_show_discount_column', label: `Show Item Discount (% & ${getActiveCurrencySymbol()})`, def: true },
            { key: 'txn_item_free_qty', label: 'Show Free Quantity (Buy X Get Y)', def: false },
            { key: 'txn_show_last_sale_price', label: 'Show Last 5 Sale Prices Tooltip', def: true },
            { key: 'txn_item_show_profit', label: 'Show Live Profit Margin Badge', def: true },
            { key: 'txn_show_purchase_price', label: 'Display Purchase Price Reference', def: true },
            { key: 'txn_header_add_time', label: 'Add Timestamp on Transactions', def: true },
          ].map((item) => (
            <SettingToggleRow
              key={item.key}
              checked={getBool(item.key, item.def)}
              onChange={(v) => void setSetting(item.key, v)}
              label={item.label}
              highlight={isHi(item.key)}
            />
          ))}
        </SettingsSectionCard>

        {/* Column 3: Rounding, Billing Mode & Terms */}
        <SettingsSectionCard
          icon={<CheckCircle2 className="w-4 h-4" />}
          title="Rounding & Default Terms"
          description="Total round-off behavior and preset invoice/estimate footers"
        >
          <SettingToggleRow
            checked={getBool('txn_round_off', true)}
            onChange={(v) => void setSetting('txn_round_off', v)}
            label="Auto Round-Off Grand Total"
            highlight={isHi('txn_round_off')}
          />

          <SettingRow label="Round-Off Method">
            <ModernSelect
              value={getVal('txn_round_off_method', 'nearest_1')}
              onChange={(e) => void setSetting('txn_round_off_method', e.target.value)}
              disabled={!getBool('txn_round_off', true)}
              className={`${SETTINGS_SELECT_CLASS} w-44`}
            >
              <option value="nearest_1">Nearest {getActiveCurrencySymbol()}1.00</option>
              <option value="ceil_1">Round Up (Ceil {getActiveCurrencySymbol()}1.00)</option>
              <option value="floor_1">Round Down (Floor {getActiveCurrencySymbol()}1.00)</option>
              <option value="nearest_050">Nearest {getActiveCurrencySymbol()}0.50</option>
              <option value="nearest_5">Nearest {getActiveCurrencySymbol()}5.00</option>
            </ModernSelect>
          </SettingRow>

          <SettingToggleRow
            checked={getBool('txn_item_tax_inclusive', true)}
            onChange={(v) => void setSetting('txn_item_tax_inclusive', v)}
            label="Allow Tax Inclusive / Exclusive Toggle"
          />

          <div className="pt-2 border-t border-slate-100 dark:border-border space-y-3">
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Default Sale Invoice Terms &amp; Conditions
              </label>
              <textarea
                rows={3}
                value={getVal('txn_default_sale_terms')}
                onChange={(e) => void setSetting('txn_default_sale_terms', e.target.value)}
                className={`${SETTINGS_TEXTAREA_CLASS} resize-y`}
              />
            </div>

            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Default Estimate / Quotation Terms
              </label>
              <textarea
                rows={3}
                value={getVal('txn_default_estimate_terms')}
                onChange={(e) => void setSetting('txn_default_estimate_terms', e.target.value)}
                className={`${SETTINGS_TEXTAREA_CLASS} resize-y`}
              />
            </div>
          </div>
        </SettingsSectionCard>
      </div>

      {/* Document Prefixes & Next Sequence Editor */}
      <SettingsSectionCard
        icon={<Receipt className="w-4 h-4" />}
        title="Document Prefixes & Starting Sequences"
        description="Updates SQLite numbering immediately — the very next voucher created uses the updated prefix and sequence"
        headerRight={
          <Badge variant="outline" className="text-[11.5px] font-semibold">
            {prefixes.length} Voucher Series
          </Badge>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {prefixes.map((item) => {
            const draft = getDraft(item.voucher_type, item.prefix_val, item.sequence_num);
            const dirty =
              draft.prefix !== item.prefix_val || Number(draft.seq) !== Number(item.sequence_num);
            const justSaved = prefixSavedId === item.voucher_type;

            return (
              <div
                key={item.voucher_type}
                className="p-3 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/50 dark:bg-secondary/20 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-slate-900 dark:text-foreground truncate">
                    {item.label}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-muted-foreground shrink-0">
                    {draft.prefix}
                    {String(Math.max(1, Number(draft.seq) || 1)).padStart(5, '0')}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    value={draft.prefix}
                    onChange={(e) =>
                      setPrefixDrafts((prev) => ({
                        ...prev,
                        [item.voucher_type]: { ...draft, prefix: e.target.value },
                      }))
                    }
                    placeholder="Prefix"
                    className={`${SETTINGS_INPUT_CLASS} font-mono flex-1 min-w-0`}
                    maxLength={16}
                  />
                  <input
                    type="number"
                    min={1}
                    value={draft.seq}
                    onChange={(e) =>
                      setPrefixDrafts((prev) => ({
                        ...prev,
                        [item.voucher_type]: { ...draft, seq: e.target.value },
                      }))
                    }
                    placeholder="Next #"
                    className={`${SETTINGS_INPUT_CLASS} font-mono w-20 text-right`}
                    title="Next voucher sequence number"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant={dirty ? 'primary' : 'outline'}
                    onClick={() => void handleSavePrefix(item.voucher_type, item.prefix_val, item.sequence_num)}
                    className={`${SETTINGS_ACTION_BTN_CLASS} gap-1 shrink-0`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    {justSaved ? 'Saved' : 'Apply'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </SettingsSectionCard>
    </div>
  );
};

export const PosHardwareSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { config: printConfig, printers, loadConfig, loadPrinters, updateConfig } = usePrintStore();
  const [refreshingPrinters, setRefreshingPrinters] = useState(false);
  const isHi = (k: string) => highlightKey === k;

  useEffect(() => {
    void loadConfig();
    void loadPrinters();
  }, [loadConfig, loadPrinters]);

  const handleRefreshPrinters = async () => {
    setRefreshingPrinters(true);
    await loadPrinters();
    setRefreshingPrinters(false);
  };

  return (
    <div className="space-y-5">
      {/* POS Printer & Thermal Default Configuration Card */}
      <SettingsSectionCard
        icon={<Printer className="w-4 h-4" />}
        title="POS Printer & Thermal Receipt Setup"
        description="Configure default checkout printer routing, thermal roll dimensions, and receipt copies"
        headerRight={
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
            >
              POS Default: {(printConfig.posDefaultPrintMode || 'thermal') === 'thermal' ? 'Thermal Printer' : 'Regular A4/A5'}
            </Badge>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleRefreshPrinters()}
              className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingPrinters ? 'animate-spin' : ''}`} />
              Refresh Printers ({printers.length})
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Default Printer Mode for POS Bills
            </label>
            <ModernSelect
              value={printConfig.posDefaultPrintMode || 'thermal'}
              onChange={(e) => {
                const val = (e.target.value === 'regular' ? 'regular' : 'thermal') as 'thermal' | 'regular';
                void updateConfig({ posDefaultPrintMode: val });
                void setSetting('pos_default_print_mode', val);
              }}
              className={`${SETTINGS_SELECT_CLASS} w-full`}
            >
              <option value="thermal">Thermal Receipt Printer (Default for POS)</option>
              <option value="regular">Regular Laser / Inkjet Printer (A4/A5)</option>
            </ModernSelect>
            <p className="text-[11.5px] text-slate-500 dark:text-muted-foreground mt-1">
              POS bills automatically print using your selected default mode.
            </p>
          </div>

          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Select POS Thermal Printer
            </label>
            <ModernSelect
              value={printConfig.thermalPrinterName || ''}
              onChange={(e) => void updateConfig({ thermalPrinterName: e.target.value })}
              className={`${SETTINGS_SELECT_CLASS} w-full`}
            >
              <option value="">System Default Printer</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName || p.name} {p.isDefault ? '(Windows Default)' : ''}
                </option>
              ))}
            </ModernSelect>
            <p className="text-[11.5px] text-slate-500 dark:text-muted-foreground mt-1">
              Used for 58mm / 80mm / 104mm POS receipts &amp; cash drawer.
            </p>
          </div>

          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Select Regular Printer (A4 / A5 Bills)
            </label>
            <ModernSelect
              value={printConfig.defaultRegularPrinter || ''}
              onChange={(e) => void updateConfig({ defaultRegularPrinter: e.target.value })}
              className={`${SETTINGS_SELECT_CLASS} w-full`}
            >
              <option value="">System Default Printer</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName || p.name} {p.isDefault ? '(Windows Default)' : ''}
                </option>
              ))}
            </ModernSelect>
            <p className="text-[11.5px] text-slate-500 dark:text-muted-foreground mt-1">
              Used when Regular Printer mode is chosen for invoices or POS.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100 dark:border-border">
          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Thermal Paper Roll Width
            </label>
            <ModernSelect
              value={printConfig.thermalPageSize || '3inch'}
              onChange={(e) => void updateConfig({ thermalPageSize: e.target.value as PaperSizeThermal })}
              className={`${SETTINGS_SELECT_CLASS} w-full`}
            >
              <option value="2inch">2 Inch (58mm Roll)</option>
              <option value="3inch">3 Inch (80mm Roll — Standard)</option>
              <option value="4inch">4 Inch (104mm Wide Roll)</option>
            </ModernSelect>
          </div>

          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Thermal Receipt Layout
            </label>
            <ModernSelect
              value={printConfig.thermalTheme || 'theme2'}
              onChange={(e) => void updateConfig({ thermalTheme: e.target.value as ThermalThemeId })}
              className={`${SETTINGS_SELECT_CLASS} w-full`}
            >
              {THERMAL_THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} — {t.subtitle}
                </option>
              ))}
            </ModernSelect>
          </div>

          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Receipt Copies per Print
            </label>
            <input
              type="number"
              min={1}
              max={5}
              value={printConfig.thermalCopies || 1}
              onChange={(e) =>
                void updateConfig({ thermalCopies: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })
              }
              className={`${SETTINGS_INPUT_CLASS} w-full font-mono`}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 pt-2 border-t border-slate-100 dark:border-border">
          <SettingToggleRow
            checked={Boolean(printConfig.directSilentPrint)}
            onChange={(v) => void updateConfig({ directSilentPrint: v })}
            label="Silent Direct Print (Skip Preview Dialog)"
            description="Print straight to your configured printer on Save & Print or Print click across POS & Sales"
          />
          <SettingToggleRow
            checked={Boolean(printConfig.thermalAutoCut)}
            onChange={(v) => void updateConfig({ thermalAutoCut: v })}
            label="Auto-Cut Paper After Thermal Print"
            description="Trim receipt roll cleanly after POS bill completion"
          />
        </div>
      </SettingsSectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <SettingsSectionCard
          icon={<CreditCard className="w-4 h-4" />}
          title="Counter POS Checkout Workflow"
          description="Speed up billing counter interactions, quick cash tenders, and price lock safeguards"
        >
          <SettingToggleRow
            checked={getBool('pos_auto_print_receipt', false)}
            onChange={(v) => void setSetting('pos_auto_print_receipt', v)}
            label="Auto-Print Receipt Immediately on Checkout"
            description="Open receipt printer flow automatically right after bill completion"
            highlight={isHi('pos_auto_print_receipt')}
          />
          <SettingToggleRow
            checked={getBool('pos_auto_open_whatsapp', false)}
            onChange={(v) => void setSetting('pos_auto_open_whatsapp', v)}
            label="Auto-Open WhatsApp Share Modal on Checkout"
            description="Launch WhatsApp customer bill dispatcher after POS payment"
            highlight={isHi('pos_auto_open_whatsapp')}
          />
          <SettingToggleRow
            checked={getBool('pos_beep_on_scan', true)}
            onChange={(v) => void setSetting('pos_beep_on_scan', v)}
            label="Play Beep Sound on Barcode Scan"
            description="Play crisp acoustic confirmation when barcode scan adds item"
          />
          <SettingToggleRow
            checked={getBool('pos_show_quick_tenders', true)}
            onChange={(v) => void setSetting('pos_show_quick_tenders', v)}
            label="Allow Quick Cash Tender Denominations"
            description={`Show quick ${getActiveCurrencySymbol()}50, ${getActiveCurrencySymbol()}100, ${getActiveCurrencySymbol()}200, ${getActiveCurrencySymbol()}500, ${getActiveCurrencySymbol()}2000 tender buttons`}
          />
          <SettingToggleRow
            checked={getBool('pos_allow_price_edit', true)}
            onChange={(v) => void setSetting('pos_allow_price_edit', v)}
            label="Allow Counter Biller to Edit Item Sale Price"
            description="Disable to prevent unauthorized retail rate overrides at POS"
            highlight={isHi('pos_allow_price_edit')}
          />

          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-border">
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Default Catalog View
              </label>
              <ModernSelect
                value={getVal('pos_default_view_mode', 'grid')}
                onChange={(e) => void setSetting('pos_default_view_mode', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                <option value="grid">Visual Product Grid</option>
                <option value="table">Compact High-Density Table</option>
              </ModernSelect>
            </div>
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Max Discount % Without Approval
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={getVal('pos_max_discount_pct', '25')}
                onChange={(e) => void setSetting('pos_max_discount_pct', e.target.value)}
                className={`${SETTINGS_INPUT_CLASS} w-full font-mono`}
              />
            </div>
          </div>
        </SettingsSectionCard>

        <SettingsSectionCard
          icon={<Barcode className="w-4 h-4" />}
          title="Hardware & Counter Peripherals"
          description="Barcode scanners, RJ11 cash drawer pulse timing, and supermarket weight scales"
        >
          <SettingRow label="Barcode Scanner Input Mode">
            <ModernSelect
              value={getVal('pos_scanner_mode', 'keyboard_wedge')}
              onChange={(e) => void setSetting('pos_scanner_mode', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-60`}
            >
              <option value="keyboard_wedge">Keyboard Wedge (USB / 2.4GHz / Bluetooth)</option>
              <option value="manual">Manual Search &amp; Enter Only</option>
            </ModernSelect>
          </SettingRow>

          <div className="grid grid-cols-2 gap-3 py-2 border-b border-slate-100/80 dark:border-border/60">
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Scanner Suffix Key
              </label>
              <ModernSelect
                value={getVal('pos_scanner_suffix', 'Enter')}
                onChange={(e) => void setSetting('pos_scanner_suffix', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                <option value="Enter">Carriage Return (Enter)</option>
                <option value="Tab">Tab Character</option>
              </ModernSelect>
            </div>
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Scan Debounce (ms)
              </label>
              <input
                type="number"
                min={10}
                max={500}
                value={getVal('pos_scanner_debounce_ms', '60')}
                onChange={(e) => void setSetting('pos_scanner_debounce_ms', e.target.value)}
                className={`${SETTINGS_INPUT_CLASS} w-full font-mono`}
              />
            </div>
          </div>

          <SettingRow
            label="Cash Drawer Kick Command (RJ11)"
            description="Send cash drawer open pulse via connected thermal printer"
          >
            <ModernSelect
              value={getVal('pos_cash_drawer_kick', 'disabled')}
              onChange={(e) => void setSetting('pos_cash_drawer_kick', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-52`}
            >
              <option value="disabled">Disabled</option>
              <option value="before_print">Pulse Before Print</option>
              <option value="after_print">Pulse After Print</option>
            </ModernSelect>
          </SettingRow>

          <SettingToggleRow
            checked={getBool('pos_weighing_scale_enabled', false)}
            onChange={(v) => void setSetting('pos_weighing_scale_enabled', v)}
            label="Enable EAN-13 Weight-Embedded Scale Barcodes"
            description="Decode grocery/supermarket variable-weight shelf labels automatically"
          />

          {getBool('pos_weighing_scale_enabled', false) && (
            <SettingRow label="Weight Barcode 2-Digit Prefix (e.g. 20 or 21)">
              <input
                value={getVal('pos_weighing_scale_prefix', '20')}
                onChange={(e) => void setSetting('pos_weighing_scale_prefix', e.target.value.slice(0, 2))}
                className={`${SETTINGS_INPUT_CLASS} w-28 font-mono text-center`}
                maxLength={2}
              />
            </SettingRow>
          )}
        </SettingsSectionCard>
      </div>
    </div>
  );
};

export const TaxesGstSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { taxCodes, createCustomSlab, toggleSlabStatus } = useTaxStore();

  const [showAddSlab, setShowAddSlab] = useState(false);
  const [slabName, setSlabName] = useState('');
  const [slabRate, setSlabRate] = useState('');
  const [slabIsCess, setSlabIsCess] = useState(false);
  const [slabError, setSlabError] = useState('');

  const isHi = (k: string) => highlightKey === k;

  const handleCreateSlab = async () => {
    setSlabError('');
    const numRate = parseFloat(slabRate);
    if (!slabName.trim() || !Number.isFinite(numRate) || numRate < 0) {
      setSlabError('Enter a valid slab name (e.g. GST@3%) and rate %.');
      return;
    }
    const ok = await createCustomSlab({
      name: slabName.trim(),
      rate: numRate,
      isCess: slabIsCess,
    });
    if (ok) {
      setSlabName('');
      setSlabRate('');
      setSlabIsCess(false);
      setShowAddSlab(false);
    } else {
      setSlabError('Failed to save custom tax slab.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <SettingsSectionCard
          icon={<FileSpreadsheet className="w-4 h-4" />}
          title="Core GST Configuration"
          description="GST calculation engine, HSN/SAC requirements, and reverse charge settings"
        >
          <SettingToggleRow
            checked={getBool('tax_enable_gst', true)}
            onChange={(v) => void setSetting('tax_enable_gst', v)}
            label="Enable Goods & Services Tax (GST)"
            description="Calculate CGST, SGST, IGST & Cess across vouchers"
            highlight={isHi('tax_enable_gst')}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2 border-b border-slate-100/80 dark:border-border/60">
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                GST Registration Type
              </label>
              <ModernSelect
                value={getVal('tax_gst_registration_type', 'regular')}
                onChange={(e) => void setSetting('tax_gst_registration_type', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                <option value="regular">Regular Taxpayer</option>
                <option value="composition">Composition Scheme Dealer</option>
                <option value="unregistered">Unregistered / Exempt</option>
              </ModernSelect>
            </div>
            <div>
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Default Item Tax Type
              </label>
              <ModernSelect
                value={getVal('tax_default_item_tax_type', '1')}
                onChange={(e) => void setSetting('tax_default_item_tax_type', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                <option value="1">Tax Exclusive (Added on Top)</option>
                <option value="2">Tax Inclusive (MRP Includes GST)</option>
              </ModernSelect>
            </div>
          </div>

          <SettingToggleRow
            checked={getBool('tax_place_of_supply', true)}
            onChange={(v) => void setSetting('tax_place_of_supply', v)}
            label="Auto Place-of-Supply Determination"
            description="Auto-toggle Intra-State (CGST+SGST) vs Inter-State (IGST)"
          />

          <SettingToggleRow
            checked={getBool('tax_enable_hsn', true)}
            onChange={(v) => void setSetting('tax_enable_hsn', v)}
            label="Make HSN / SAC Code Mandatory"
          />

          <SettingRow label="Minimum HSN Digits Required">
            <ModernSelect
              value={getVal('tax_hsn_min_digits', '4')}
              onChange={(e) => void setSetting('tax_hsn_min_digits', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-56`}
            >
              <option value="4">4 Digits (Turnover up to {getActiveCurrencySymbol()}5 Cr)</option>
              <option value="6">6 Digits (Turnover above {getActiveCurrencySymbol()}5 Cr)</option>
              <option value="8">8 Digits (Export / Customs)</option>
            </ModernSelect>
          </SettingRow>

          <SettingToggleRow
            checked={getBool('tax_reverse_charge', false)}
            onChange={(v) => void setSetting('tax_reverse_charge', v)}
            label="Enable Reverse Charge Mechanism (RCM)"
          />
          <SettingToggleRow
            checked={getBool('tax_enable_cess', true)}
            onChange={(v) => void setSetting('tax_enable_cess', v)}
            label="Enable Compensation Cess Calculation"
          />
        </SettingsSectionCard>

        <SettingsSectionCard
          icon={<Percent className="w-4 h-4" />}
          title="TDS, TCS, E-Way Bill & E-Invoice"
          description="Income tax withholding rules, NIC IRP IRN support, and transit thresholds"
        >
          <SettingToggleRow
            checked={getBool('tax_enable_tds', false)}
            onChange={(v) => void setSetting('tax_enable_tds', v)}
            label="Enable TDS (194C/J/Q)"
            description="Track Tax Deducted at Source entries on vouchers"
          />
          {getBool('tax_enable_tds', false) && (
            <SettingRow label="Default TDS Rate (%)">
              <input
                type="number"
                step="0.01"
                value={getVal('tax_default_tds_rate', '1')}
                onChange={(e) => void setSetting('tax_default_tds_rate', e.target.value)}
                className={`${SETTINGS_INPUT_CLASS} w-28 font-mono text-right`}
              />
            </SettingRow>
          )}

          <SettingToggleRow
            checked={getBool('tax_enable_tcs', false)}
            onChange={(v) => void setSetting('tax_enable_tcs', v)}
            label="Enable TCS 206C(1H)"
            description="Track Tax Collected at Source on high-value sales"
          />
          {getBool('tax_enable_tcs', false) && (
            <SettingRow label="Default TCS Rate (%)">
              <input
                type="number"
                step="0.01"
                value={getVal('tax_default_tcs_rate', '0.1')}
                onChange={(e) => void setSetting('tax_default_tcs_rate', e.target.value)}
                className={`${SETTINGS_INPUT_CLASS} w-28 font-mono text-right`}
              />
            </SettingRow>
          )}

          <SettingRow
            label={`E-Way Bill Threshold Amount (${getActiveCurrencySymbol()})`}
            description="Invoice threshold triggering statutory transit compliance warning"
            highlight={isHi('tax_eway_threshold_amount')}
          >
            <input
              type="number"
              min={0}
              value={getVal('tax_eway_threshold_amount', '50000')}
              onChange={(e) => void setSetting('tax_eway_threshold_amount', e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} w-36 font-mono text-right`}
            />
          </SettingRow>

          <SettingToggleRow
            checked={getBool('tax_eway_warn_exceed', true)}
            onChange={(v) => void setSetting('tax_eway_warn_exceed', v)}
            label="Warn When Invoice Exceeds E-Way Bill Threshold"
          />

          <SettingToggleRow
            checked={getBool('tax_einvoice_irn_enabled', true)}
            onChange={(v) => void setSetting('tax_einvoice_irn_enabled', v)}
            label="Enable E-Invoice (IRN & Signed QR) Metadata Fields"
          />
        </SettingsSectionCard>
      </div>

      {/* Interactive GST Tax Slabs Manager */}
      <SettingsSectionCard
        icon={<Percent className="w-4 h-4" />}
        title="GST Tax Slabs"
        description="Manage system and custom GST tax percentages available in item & invoice dropdowns"
        headerRight={
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-[11.5px] font-semibold">
              {taxCodes.length} Slabs
            </Badge>
            <Button
              type="button"
              size="sm"
              onClick={() => setShowAddSlab(true)}
              className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom Tax Slab
            </Button>
          </div>
        }
      >
        <div className="border border-slate-200 dark:border-border rounded-xl overflow-hidden max-h-[360px] overflow-y-auto">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 bg-slate-50 dark:bg-secondary border-b border-slate-200 dark:border-border text-left font-semibold text-slate-600 dark:text-muted-foreground">
              <tr>
                <th className="p-3">Tax Slab Name</th>
                <th className="p-3 text-right">Combined Rate</th>
                <th className="p-3 text-right">CGST %</th>
                <th className="p-3 text-right">SGST %</th>
                <th className="p-3 text-right">IGST %</th>
                <th className="p-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-border">
              {taxCodes.map((tc) => {
                const rate = Number(tc.tax_rate ?? tc.rate_percent ?? 0);
                const half = rate / 2;
                const active = (tc.is_active ?? 1) === 1;
                return (
                  <tr
                    key={tc.tax_code_id}
                    className={`hover:bg-slate-50/70 dark:hover:bg-secondary/30 transition-colors ${!active ? 'opacity-50' : ''}`}
                  >
                    <td className="p-3 font-medium text-slate-900 dark:text-foreground">
                      {tc.tax_code_name || tc.tax_name}
                    </td>
                    <td className="p-3 text-right font-mono font-bold text-blue-600 dark:text-blue-400">
                      {rate.toFixed(2)}%
                    </td>
                    <td className="p-3 text-right font-mono text-slate-500 dark:text-muted-foreground">
                      {half.toFixed(2)}%
                    </td>
                    <td className="p-3 text-right font-mono text-slate-500 dark:text-muted-foreground">
                      {half.toFixed(2)}%
                    </td>
                    <td className="p-3 text-right font-mono text-slate-500 dark:text-muted-foreground">
                      {rate.toFixed(2)}%
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        onClick={() => void toggleSlabStatus(tc.tax_code_id, !active)}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-100 dark:bg-muted text-slate-500 dark:text-muted-foreground border-slate-200 dark:border-border'
                        }`}
                      >
                        {active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SettingsSectionCard>

      {showAddSlab && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddSlab(false);
          }}
        >
          <div className="w-full max-w-md bg-white dark:bg-card border border-slate-200 dark:border-border rounded-xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-border pb-3">
              <h4 className="font-semibold text-[15px] text-slate-900 dark:text-foreground">
                Add Custom Tax Slab
              </h4>
              <button
                type="button"
                onClick={() => setShowAddSlab(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                  Slab Name
                </label>
                <input
                  value={slabName}
                  onChange={(e) => setSlabName(e.target.value)}
                  placeholder="e.g. GST@3% or GST@0.25%"
                  className={`${SETTINGS_INPUT_CLASS} w-full`}
                />
              </div>
              <div>
                <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                  Total Tax Rate (%)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={slabRate}
                  onChange={(e) => setSlabRate(e.target.value)}
                  placeholder="e.g. 3 or 0.25"
                  className={`${SETTINGS_INPUT_CLASS} w-full font-mono`}
                />
              </div>
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[12.5px] font-medium text-slate-700 dark:text-foreground">
                  Single-head Cess Slab (instead of CGST + SGST split)
                </span>
                <SettingToggleSwitch
                  checked={slabIsCess}
                  onChange={setSlabIsCess}
                  ariaLabel="Single-head Cess Slab"
                />
              </div>
              {slabError && <p className="text-rose-600 text-[12px]">{slabError}</p>}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={SETTINGS_ACTION_BTN_CLASS}
                onClick={() => setShowAddSlab(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                className={SETTINGS_ACTION_BTN_CLASS}
                onClick={() => void handleCreateSlab()}
              >
                Save Slab
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
