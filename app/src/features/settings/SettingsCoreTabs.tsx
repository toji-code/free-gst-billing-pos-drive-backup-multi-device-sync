import React, { useEffect, useState } from 'react';
import {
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
  Save,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { useAppSettingsStore } from '../../store/settings.store';
import { useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { useTaxStore } from '../../store/tax.store';
import { usePrintStore } from '../../store/print.store';
import {
  SETTINGS_ACTION_BTN_CLASS,
  SETTINGS_INPUT_CLASS,
  SETTINGS_SELECT_CLASS,
  SETTINGS_TEXTAREA_CLASS,
  SettingRow,
  SettingToggleRow,
  SettingToggleSwitch,
  SettingsSectionCard,
} from './SettingsPrimitives';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol } from '../../utils/currency';
import { GST_STATES, normalizeGstState } from '../../utils/gst-states';
import type { SettingsCategoryId } from './settings-registry';

export { SettingToggleRow };

interface CoreTabsProps {
  highlightKey?: string | null;
  onNavigateCategory?: (cat: SettingsCategoryId) => void;
}

export const GeneralSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey }) => {
  const { getVal, setSetting } = useAppSettingsStore();
  const { setCurrentRoute } = useUIStore();
  const { activeCompany } = useCompanyStore();

  const isHi = (k: string) => highlightKey === k;

  return (
    <div className="space-y-4">
      {/* Business Identity */}
      <SettingsSectionCard
        icon={<Shield className="w-4 h-4" />}
        title="Business Identity"
        description="Active workspace entity, GSTIN, logo & banking details"
      >
        <div className="p-3.5 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-secondary/30 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-brand-600 shrink-0" />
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
      </SettingsSectionCard>

      {/* Regional & Formatting */}
      <SettingsSectionCard
        icon={<Sliders className="w-4 h-4" />}
        title="Regional, Number Formatting & Startup"
        description="Number grouping, date display format, decimal precision, and initial launch screen"
      >
        <SettingRow
          label="Number Formatting System"
          description="Comma grouping used across dashboards and financial reports"
          highlight={isHi('app_number_system')}
        >
          <ModernSelect
            value={getVal('app_number_system', 'indian')}
            onChange={(e) => void setSetting('app_number_system', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-64`}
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
            className={`${SETTINGS_SELECT_CLASS} w-64`}
          >
            <option value="DD-MM-YYYY">DD-MM-YYYY (03-12-2026)</option>
            <option value="DD/MM/YYYY">DD/MM/YYYY (03/12/2026)</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-03)</option>
            <option value="DD MMM YYYY">DD MMM YYYY (03 Dec 2026)</option>
          </ModernSelect>
        </SettingRow>

        <SettingRow
          label="Amount Decimal Places"
          description="Precision shown on monetary amounts across bills and reports"
          highlight={isHi('app_amount_decimals')}
        >
          <ModernSelect
            value={getVal('app_amount_decimals', '2')}
            onChange={(e) => void setSetting('app_amount_decimals', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-64`}
          >
            <option value="0">{`0 (${getActiveCurrencySymbol()}1,250)`}</option>
            <option value="2">{`2 (${getActiveCurrencySymbol()}1,250.00)`}</option>
            <option value="3">{`3 (${getActiveCurrencySymbol()}1,250.000)`}</option>
          </ModernSelect>
        </SettingRow>

        <SettingRow
          label="Quantity Decimal Places"
          description="Precision used for item quantities on invoices and stock registers"
          highlight={isHi('app_qty_decimals')}
        >
          <ModernSelect
            value={getVal('app_qty_decimals', '2')}
            onChange={(e) => void setSetting('app_qty_decimals', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-64`}
          >
            <option value="0">0 (5 PCS)</option>
            <option value="2">2 (5.25 KG)</option>
            <option value="3">3 (5.250 KG)</option>
          </ModernSelect>
        </SettingRow>

        <SettingRow
          label="Default Startup Landing Page"
          description="Initial workspace opened upon app launch"
          highlight={isHi('app_startup_page')}
        >
          <ModernSelect
            value={getVal('app_startup_page', 'dashboard')}
            onChange={(e) => void setSetting('app_startup_page', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-64`}
          >
            <option value="dashboard">Home Dashboard</option>
            <option value="pos">High-Speed POS Terminal</option>
            <option value="sales">Sale Invoices</option>
            <option value="accounting">Accounting Day Book</option>
          </ModernSelect>
        </SettingRow>
      </SettingsSectionCard>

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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8">
          <SettingToggleRow
            checked={getBool('txn_enable_estimate', true)}
            onChange={(v) => void setSetting('txn_enable_estimate', v)}
            label="Estimates & Quotations"
            description="Create non-posting price quotes convertible into invoices"
            highlight={isHi('txn_enable_estimate')}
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
          description="Default billing modes, entry cursor flow, and line merging rules"
        >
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
            { key: 'txn_eway_bill', label: 'Show E-Way Bill & Transport Details', def: true },
            { key: 'txn_show_salesman', label: 'Show Salesman / Executive Selector', def: true },
            { key: 'txn_show_mrp_column', label: 'Show Item MRP Column', def: true },
            { key: 'txn_show_discount_column', label: `Show Item Discount (% & ${getActiveCurrencySymbol()})`, def: true },
            { key: 'txn_item_free_qty', label: 'Show Free Quantity (Buy X Get Y)', def: false },
            { key: 'txn_item_show_profit', label: 'Show Live Profit Margin Badge', def: true },
            { key: 'txn_header_add_time', label: 'Print Invoice Creation Time on Receipts', def: true },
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

export const PosHardwareSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey, onNavigateCategory }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { config: printConfig, loadConfig, updateConfig } = usePrintStore();
  const isHi = (k: string) => highlightKey === k;

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  return (
    <div className="space-y-5">
      {/* POS Print Mode Routing Card */}
      <SettingsSectionCard
        icon={<Printer className="w-4 h-4" />}
        title="POS Print Routing"
        description="Choose whether POS checkout prints thermal receipts or A4/A5 bills; customize printers and receipt layout inside Print & Templates"
        headerRight={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onNavigateCategory?.('print')}
            className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
          >
            <Printer className="w-3.5 h-3.5" />
            Configure Thermal &amp; A4 Print Templates →
          </Button>
        }
      >
        <SettingRow
          label="Default Print Mode for POS Billing"
          description="Applied when Save & Print or Auto-Print runs on the POS counter"
          highlight={isHi('pos_default_print_mode')}
        >
          <ModernSelect
            value={printConfig.posDefaultPrintMode || 'thermal'}
            onChange={(e) => {
              const val = (e.target.value === 'regular' ? 'regular' : 'thermal') as 'thermal' | 'regular';
              void updateConfig({ posDefaultPrintMode: val });
              void setSetting('pos_default_print_mode', val);
            }}
            className={`${SETTINGS_SELECT_CLASS} w-64`}
          >
            <option value="thermal">Thermal Receipt Printer (Default for POS)</option>
            <option value="regular">Regular Laser / Inkjet Printer (A4/A5)</option>
          </ModernSelect>
        </SettingRow>
      </SettingsSectionCard>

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
          highlight={isHi('pos_beep_on_scan')}
        />
        <SettingToggleRow
          checked={getBool('pos_show_quick_tenders', true)}
          onChange={(v) => void setSetting('pos_show_quick_tenders', v)}
          label="Allow Quick Cash Tender Denominations"
          description={`Show quick ${getActiveCurrencySymbol()}50, ${getActiveCurrencySymbol()}100, ${getActiveCurrencySymbol()}200, ${getActiveCurrencySymbol()}500, ${getActiveCurrencySymbol()}2000 tender buttons`}
          highlight={isHi('pos_show_quick_tenders')}
        />
        <SettingToggleRow
          checked={getBool('pos_allow_price_edit', true)}
          onChange={(v) => void setSetting('pos_allow_price_edit', v)}
          label="Allow Counter Biller to Edit Item Sale Price"
          description="Disable to prevent unauthorized retail rate overrides at POS"
          highlight={isHi('pos_allow_price_edit')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-border">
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
    </div>
  );
};

export const TaxesGstSettingsTab: React.FC<CoreTabsProps> = () => {
  const { setCurrentRoute } = useUIStore();
  const { activeCompany } = useCompanyStore();
  const { taxCodes, createCustomSlab, toggleSlabStatus } = useTaxStore();
  const { settings, setSetting } = useAppSettingsStore();

  const defaultPosSetting = settings.default_place_of_supply || 'auto';
  const normalizedDefaultPos =
    defaultPosSetting === 'auto'
      ? 'auto'
      : normalizeGstState(defaultPosSetting) || 'auto';
  const autoDetectGstin = settings.auto_detect_state_from_gstin !== '0';
  const resolvedHomeState =
    normalizeGstState(activeCompany?.state, activeCompany?.gstin) || 'Not set';

  const [showAddSlab, setShowAddSlab] = useState(false);
  const [slabName, setSlabName] = useState('');
  const [slabRate, setSlabRate] = useState('');
  const [slabIsCess, setSlabIsCess] = useState(false);
  const [slabError, setSlabError] = useState('');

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
      <SettingsSectionCard
        icon={<FileSpreadsheet className="w-4 h-4" />}
        title="Firm GST Registration & Statutory Profile"
        description="GSTIN, taxpayer scheme, and state of origin are managed per company under My Company"
        headerRight={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setCurrentRoute('my-company')}
            className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Edit Firm GSTIN &amp; Registration Type →
          </Button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-secondary/30">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
              Registered Legal Name
            </div>
            <div className="text-[13.5px] font-semibold text-slate-900 dark:text-foreground mt-0.5 truncate">
              {activeCompany?.name || 'My Company'}
            </div>
          </div>
          <div className="p-3 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-secondary/30">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
              GSTIN / Tax Status
            </div>
            <div className="text-[13.5px] font-mono font-semibold text-slate-900 dark:text-foreground mt-0.5 truncate">
              {activeCompany?.gstin || 'Unregistered / Composition'}
            </div>
          </div>
          <div className="p-3 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/70 dark:bg-secondary/30">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
              Home State &amp; Supply Code
            </div>
            <div className="text-[13.5px] font-semibold text-slate-900 dark:text-foreground mt-0.5 truncate">
              {resolvedHomeState}
            </div>
          </div>
        </div>
      </SettingsSectionCard>

      {/* Place of Supply & GSTIN Auto-Detection */}
      <SettingsSectionCard
        icon={<Sliders className="w-4 h-4" />}
        title="Place of Supply & GSTIN Auto-Detection"
        description="Prevent bills from defaulting to the wrong state and keep CGST+SGST / UTGST / IGST synced to GSTIN prefixes"
      >
        <div className="space-y-1">
          <SettingRow
            label="Default Place of Supply (Bill State)"
            description="Used for new Sales, POS & Purchase bills when the customer has no GSTIN or state set. Priority: Customer GSTIN → Party State → This Default → Company State."
          >
            <ModernSelect
              value={normalizedDefaultPos}
              onChange={(e) => void setSetting('default_place_of_supply', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} min-w-[240px]`}
            >
              <option value="auto">
                Auto (Use Company State{resolvedHomeState !== 'Not set' ? `: ${resolvedHomeState}` : ''})
              </option>
              {GST_STATES.map((st) => (
                <option key={st.code} value={st.label}>
                  {st.label}{st.isUtgst ? ' (UTGST)' : ''}
                </option>
              ))}
            </ModernSelect>
          </SettingRow>
          <SettingToggleRow
            label="Auto-detect State from GSTIN"
            description="Automatically derive state from the first 2 digits of a Company or Customer GSTIN (e.g., 29→Karnataka, 27→Maharashtra) and switch CGST+SGST/UTGST vs IGST live."
            checked={autoDetectGstin}
            onChange={(checked) =>
              void setSetting('auto_detect_state_from_gstin', checked ? '1' : '0')
            }
          />
        </div>
      </SettingsSectionCard>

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
                    <td className="p-3 text-right font-mono font-bold text-brand-600 dark:text-blue-400">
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
