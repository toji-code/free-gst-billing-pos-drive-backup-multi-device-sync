import React, { useEffect, useState } from 'react';
import {
  Barcode,
  Building2,
  CreditCard,
  FileSpreadsheet,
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
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { ACCENT_PALETTES, useAppSettingsStore } from '../../store/settings.store';
import { SidebarSizeOption, TextSizeOption, useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { useAuthStore } from '../../store/auth.store';
import { SidebarCustomizationPanel } from './SidebarCustomizationPanel';
import { useTaxStore } from '../../store/tax.store';
import { usePrintStore } from '../../store/print.store';
import { PaperSizeThermal, THERMAL_THEMES, ThermalThemeId } from '../../types/print';

export const SettingToggleRow: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  highlight?: boolean;
}> = ({ checked, onChange, label, description, highlight }) => (
  <div
    onClick={() => onChange(!checked)}
    className={`flex items-start justify-between gap-3 cursor-pointer py-2 px-2.5 rounded-lg transition-colors select-none group ${
      highlight ? 'ring-2 ring-amber-400/70 bg-amber-500/10' : 'hover:bg-secondary/40'
    }`}
  >
    <div className="flex-1 pr-2">
      <div className="font-semibold text-xs text-foreground group-hover:text-primary transition-colors">
        {label}
      </div>
      {description && <div className="text-[11px] text-muted-foreground mt-0.5">{description}</div>}
    </div>
    <div
      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
        checked ? 'bg-primary' : 'bg-slate-300 dark:bg-slate-700'
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition duration-200 ease-in-out ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </div>
  </div>
);

interface CoreTabsProps {
  highlightKey?: string | null;
}

export const GeneralSettingsTab: React.FC<CoreTabsProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { textSize, setTextSize, sidebarSize, setSidebarSize, setCurrentRoute } = useUIStore();
  const { activeCompany } = useCompanyStore();
  const { users } = useAuthStore();

  const isHi = (k: string) => highlightKey === k;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Appearance & Ergonomics */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" />
              Appearance &amp; Ergonomics
            </h3>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">Desktop Theme Mode</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'light', label: 'Light' },
                  { id: 'dark', label: 'Dark' },
                  { id: 'system', label: 'System Auto' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void setSetting('app_theme_mode', opt.id)}
                    className={`py-1.5 px-2 rounded-md border text-xs font-semibold transition-all ${
                      getVal('app_theme_mode', 'light') === opt.id
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'border-border hover:bg-secondary text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">Brand Accent Color Palette</label>
              <div className="grid grid-cols-3 gap-1.5">
                {ACCENT_PALETTES.map((pal) => {
                  const active = getVal('app_accent_palette', 'royal_blue') === pal.id;
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => void setSetting('app_accent_palette', pal.id)}
                      className={`px-2 py-1.5 rounded-md border text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border hover:bg-secondary text-foreground'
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

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Global Typography Scale ({getVal('app_font_scale_pct', '112.5')}%)
              </label>
              <div className="grid grid-cols-5 gap-1 mb-2">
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
                      className={`py-1 px-1 text-[10px] rounded-md border font-bold transition-colors ${
                        active
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'border-border hover:bg-secondary text-foreground'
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
                onChange={(e) => {
                  const val = e.target.value;
                  void setSetting('app_font_scale_pct', val);
                }}
                className="w-full accent-primary cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>Compact 90%</span>
                <span className="font-semibold text-primary">Default 112.5% (Senior-Friendly)</span>
                <span>Max 135%</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">App Font Family</label>
                <select
                  value={getVal('app_font_family', 'inter')}
                  onChange={(e) => void setSetting('app_font_family', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="inter">Inter (Modern UI)</option>
                  <option value="jakarta">Plus Jakarta Sans</option>
                  <option value="roboto">Roboto (Classic)</option>
                  <option value="system">System UI Default</option>
                  <option value="mono">JetBrains Mono (Data)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">Table Row Density</label>
                <select
                  value={getVal('app_table_density', 'comfortable')}
                  onChange={(e) => void setSetting('app_table_density', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="comfortable">Comfortable (Spacious)</option>
                  <option value="compact">Compact (High Density)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Sidebar Navigation Text Size ({getVal('app_sidebar_font_px', '15.5')}px)
              </label>
              <select
                value={getVal('app_sidebar_font_px', '15.5')}
                onChange={(e) => {
                  const px = e.target.value;
                  void setSetting('app_sidebar_font_px', px);
                  const nextSb: SidebarSizeOption =
                    px === '13' ? 'standard' : px === '17' ? 'extra-large' : 'large';
                  setSidebarSize(nextSb);
                  void setSetting('app_sidebar_size', nextSb);
                }}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="13">Compact (13px)</option>
                <option value="14">Standard (14px)</option>
                <option value="15.5">Large Default (15.5px — Senior Friendly)</option>
                <option value="17">Extra Large (17px)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1.5">Screen Zoom Scale</label>
              <div className="grid grid-cols-4 gap-1.5">
                {['90%', '100%', '110%', '120%'].map((scale) => (
                  <button
                    key={scale}
                    type="button"
                    onClick={() => void setSetting('app_screen_scale', scale)}
                    className={`py-1 text-xs rounded-md border transition-colors ${
                      getVal('app_screen_scale', '100%') === scale
                        ? 'bg-primary text-primary-foreground border-primary font-bold'
                        : 'border-border hover:bg-secondary text-foreground'
                    }`}
                  >
                    {scale}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">Sidebar Width &amp; Density</label>
              <select
                value={sidebarSize}
                onChange={(e) => {
                  const next = e.target.value as SidebarSizeOption;
                  setSidebarSize(next);
                  void setSetting('app_sidebar_size', next);
                }}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="standard">Compact Icons (Standard)</option>
                <option value="large">Comfortable (Default)</option>
                <option value="extra-large">Large Wide Menu</option>
              </select>
            </div>

            <SettingToggleRow
              checked={getBool('app_keep_sidebar_expanded', false)}
              onChange={(val) => void setSetting('app_keep_sidebar_expanded', val)}
              label="Keep Left Sidebar Sub-Menus Expanded"
              description="Keep Sale, Purchase, Cash & Bank, and Inventory expanded on startup"
              highlight={isHi('app_keep_sidebar_expanded')}
            />

            <SettingToggleRow
              checked={getBool('settings_auto_collapse_sidebar', true)}
              onChange={(val) => void setSetting('settings_auto_collapse_sidebar', val)}
              label="Auto-Collapse Sidebar When Opening Settings"
              description="Give Settings maximum screen room automatically whenever Settings opens"
              highlight={isHi('settings_auto_collapse_sidebar')}
            />

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Long Sidebar Menu Labels Mode
              </label>
              <select
                value={getVal('sidebar_long_menu_mode', 'multiline')}
                onChange={(e) => void setSetting('sidebar_long_menu_mode', e.target.value)}
                className={`w-full h-8 px-2.5 text-xs border rounded-md bg-background text-foreground ${
                  isHi('sidebar_long_menu_mode') ? 'border-amber-400 ring-2 ring-amber-400/30' : 'border-border'
                }`}
              >
                <option value="multiline">Multi-Line Expanded (Default — Zero Truncation)</option>
                <option value="marquee">Single-Line Hover Auto-Scroll Marquee</option>
                <option value="compact">Single-Line Compact</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Default Startup Landing Page
              </label>
              <select
                value={getVal('app_startup_page', 'dashboard')}
                onChange={(e) => void setSetting('app_startup_page', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="dashboard">Home Dashboard</option>
                <option value="pos">High-Speed POS Terminal</option>
                <option value="sales">Sale Invoices</option>
                <option value="accounting">Accounting Day Book</option>
              </select>
            </div>
          </CardContent>
        </Card>

        {/* Regional & Formatting */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-primary" />
              Regional &amp; Number Formatting
            </h3>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Number Formatting System
              </label>
              <select
                value={getVal('app_number_system', 'indian')}
                onChange={(e) => void setSetting('app_number_system', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="indian">Indian Lakhs / Crores (₹12,34,567.00)</option>
                <option value="international">International Millions (₹1,234,567.00)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Date Display Format
              </label>
              <select
                value={getVal('app_date_format', 'DD-MM-YYYY')}
                onChange={(e) => void setSetting('app_date_format', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="DD-MM-YYYY">DD-MM-YYYY (03-12-2026)</option>
                <option value="DD/MM/YYYY">DD/MM/YYYY (03/12/2026)</option>
                <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-03)</option>
                <option value="DD MMM YYYY">DD MMM YYYY (03 Dec 2026)</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Amount Decimals
                </label>
                <select
                  value={getVal('app_amount_decimals', '2')}
                  onChange={(e) => void setSetting('app_amount_decimals', e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="0">0 (₹1,250)</option>
                  <option value="2">2 (₹1,250.00)</option>
                  <option value="3">3 (₹1,250.000)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Quantity Decimals
                </label>
                <select
                  value={getVal('app_qty_decimals', '2')}
                  onChange={(e) => void setSetting('app_qty_decimals', e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="0">0 (5 PCS)</option>
                  <option value="2">2 (5.25 KG)</option>
                  <option value="3">3 (5.250 KG)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Base Business Currency Symbol
              </label>
              <select
                value={getVal('app_currency_symbol', '₹')}
                onChange={(e) => void setSetting('app_currency_symbol', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="₹">₹ — Indian Rupee (INR)</option>
                <option value="$">$ — US Dollar (USD)</option>
                <option value="€">€ — Euro (EUR)</option>
                <option value="£">£ — British Pound (GBP)</option>
                <option value="د.إ">د.إ — UAE Dirham (AED)</option>
              </select>
            </div>

            <div className="pt-2 border-t border-border space-y-2">
              <div className="text-xs font-bold text-foreground">Enabled Sales Workflow Modules</div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { key: 'txn_enable_estimate', label: 'Estimates / Quotes' },
                  { key: 'txn_enable_proforma', label: 'Proforma Invoices' },
                  { key: 'txn_enable_orders', label: 'Sale & Pur. Orders' },
                  { key: 'txn_enable_delivery_challan', label: 'Delivery Challans' },
                ].map((m) => (
                  <label key={m.key} className="flex items-center gap-2 cursor-pointer py-1">
                    <input
                      type="checkbox"
                      checked={getBool(m.key, true)}
                      onChange={(e) => void setSetting(m.key, e.target.checked)}
                      className="rounded border-border text-primary"
                    />
                    <span className="text-[11px] font-medium text-foreground">{m.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-border space-y-2">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Business Industry Preset
                </label>
                <select
                  value={getVal('app_industry_preset', 'retail')}
                  onChange={(e) => void setSetting('app_industry_preset', e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="retail">General Retail &amp; Superstore</option>
                  <option value="wholesale">Wholesale &amp; B2B Distribution</option>
                  <option value="services">Professional Services &amp; Agency</option>
                  <option value="pharmacy">Pharmacy / Medical Store</option>
                  <option value="restaurant">Restaurant / Cafe / F&amp;B</option>
                </select>
              </div>
              <div className="text-xs font-bold text-foreground pt-1">Left Sidebar Section Visibility</div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {[
                  { key: 'sidebar_show_online_store', label: 'Online Store' },
                  { key: 'sidebar_show_marketing', label: 'Marketing & Broadcast' },
                  { key: 'sidebar_show_accounting', label: 'Accounting' },
                  { key: 'sidebar_show_reports', label: 'Reports Suite' },
                  { key: 'sidebar_show_utilities', label: 'Utilities Hub' },
                  { key: 'sidebar_show_manufacturing', label: 'Manufacturing BOM' },
                ].map((m) => (
                  <label key={m.key} className="flex items-center gap-2 cursor-pointer py-0.5">
                    <input
                      type="checkbox"
                      checked={getBool(m.key, true)}
                      onChange={(e) => void setSetting(m.key, e.target.checked)}
                      className="rounded border-border text-primary"
                    />
                    <span className="text-[11px] font-medium text-foreground">{m.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Business & Security */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary" />
              Business Entities &amp; Security
            </h3>

            <div className="p-3 bg-secondary/40 rounded-lg border border-border text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-foreground flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-primary" />
                  {activeCompany?.name || 'My Company'}
                </span>
                <Badge variant="default" className="text-[10px]">
                  ACTIVE
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground">
                State: {activeCompany?.state || 'GST Registered'}
              </p>
              {activeCompany?.gstin && (
                <p className="text-[10px] font-mono text-muted-foreground">GSTIN: {activeCompany.gstin}</p>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCurrentRoute('my-company')}
                className="h-7 w-full text-[11px] mt-1"
              >
                Open My Company Profile →
              </Button>
            </div>

            <SettingToggleRow
              checked={getBool('app_multi_firm_enabled', true)}
              onChange={(val) => void setSetting('app_multi_firm_enabled', val)}
              label="Multi-Firm Support"
              description="Operate multiple businesses and archived fiscal books"
            />

            <SettingToggleRow
              checked={getBool('app_godowns_enabled', true)}
              onChange={(val) => void setSetting('app_godowns_enabled', val)}
              label="Multi-Warehouse & Godown Transfers"
              description="Track inventory per warehouse & inter-godown stock transfers"
            />

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Default User Opened on App Startup
              </label>
              <select
                value={getVal('startup_default_user_id', 'last')}
                onChange={(e) => void setSetting('startup_default_user_id', e.target.value)}
                className={`w-full h-8 px-2.5 text-xs border rounded-md bg-background text-foreground ${
                  isHi('startup_default_user_id') ? 'border-amber-400 ring-2 ring-amber-400/30' : 'border-border'
                }`}
              >
                <option value="last">Remember Last Active User</option>
                <option value="owner">Always Start on Master Owner</option>
                {users
                  .filter((u) => u.is_active !== 0)
                  .map((u) => (
                    <option key={u.user_id} value={String(u.user_id)}>
                      {u.username} ({u.role})
                    </option>
                  ))}
              </select>
            </div>

            <SettingToggleRow
              checked={getBool('owner_require_password_on_startup', false)}
              onChange={(val) => void setSetting('owner_require_password_on_startup', val)}
              label="Require Owner PIN / Password on Every Startup"
              description="OFF by default. When turned ON, launching on Master Owner requires Owner Password/PIN first"
              highlight={isHi('owner_require_password_on_startup')}
            />

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Auto-Lock Screen on Inactivity
              </label>
              <select
                value={getVal('app_inactivity_lock_mins', '0')}
                onChange={(e) => void setSetting('app_inactivity_lock_mins', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="0">Never Auto-Lock</option>
                <option value="5">After 5 Minutes Idle</option>
                <option value="15">After 15 Minutes Idle</option>
                <option value="30">After 30 Minutes Idle</option>
              </select>
            </div>

            <SettingToggleRow
              checked={getBool('app_auto_backup', true)}
              onChange={(val) => void setSetting('app_auto_backup', val)}
              label="Auto-Backup on App Exit"
              description="Create automatic local SQLite recovery snapshot upon exit"
            />

            <SettingToggleRow
              checked={getBool('app_audit_trail', true)}
              onChange={(val) => void setSetting('app_audit_trail', val)}
              label="Statutory MCA Audit Trail"
              description="Record forensic user/timestamp audit trail for every mutation"
            />
          </CardContent>
        </Card>
      </div>

      {/* Sidebar Menu Order & Online Store Menu Placement */}
      <SidebarCustomizationPanel highlightKey={highlightKey} />

      {/* Default Analytics & Module Date/Time Period Filters */}
      <Card
        className={`border-border shadow-sm bg-card ${
          isHi('default_period_home') ? 'ring-2 ring-amber-400/70' : ''
        }`}
      >
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Default Time Period Filters Across Pages
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Choose the default date range loaded automatically on Home Analytics, Sales, Purchases, Reports &amp; Accounting.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { key: 'default_period_home', label: 'Home Analytics', fallback: 'this_month', extra: false },
              { key: 'default_period_sales', label: 'Sale Pages', fallback: 'this_month', extra: false },
              { key: 'default_period_purchase', label: 'Purchase Pages', fallback: 'this_month', extra: false },
              { key: 'default_period_reports', label: 'Reports Suite', fallback: 'this_month', extra: true },
              { key: 'default_period_accounting', label: 'Accounting Books', fallback: 'this_year', extra: false },
            ].map((item) => (
              <div key={item.key}>
                <label className="text-xs font-semibold text-foreground block mb-1">{item.label}</label>
                <select
                  value={getVal(item.key, item.fallback)}
                  onChange={(e) => void setSetting(item.key, e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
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
                </select>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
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
    <div className="space-y-6 max-w-6xl">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Column 1: Invoice & Bill Behavior */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-2.5 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Invoice &amp; Bill Behavior
            </h3>

            <SettingToggleRow
              checked={getBool('txn_header_invoice_no', true)}
              onChange={(v) => void setSetting('txn_header_invoice_no', v)}
              label="Auto-Generate Voucher Numbers"
              highlight={isHi('txn_header_invoice_no')}
            />
            <SettingToggleRow
              checked={getBool('txn_reset_seq_yearly', false)}
              onChange={(v) => void setSetting('txn_reset_seq_yearly', v)}
              label="Reset Voucher Sequence Yearly (April 1st)"
              description="Automatically restart counter numbering each new FY"
            />
            <SettingToggleRow
              checked={getBool('txn_cash_sale_default', false)}
              onChange={(v) => void setSetting('txn_cash_sale_default', v)}
              label="Default to Walk-in / Cash Sale Party"
              description="Pre-select Cash Sale instead of blank customer picker"
            />
            <SettingToggleRow
              checked={getBool('autoFocusItemsAfterParty', true)}
              onChange={(v) => void setSetting('autoFocusItemsAfterParty', v)}
              label="Jump Cursor Directly to Items After Party"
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
              label="Allow Zero-Value / Free Sample Invoices"
            />
            <SettingToggleRow
              checked={getBool('txn_merge_duplicate_items', false)}
              onChange={(v) => void setSetting('txn_merge_duplicate_items', v)}
              label="Merge Duplicate Items Automatically"
              description="Increment existing line quantity when same item is picked twice"
            />
            <SettingToggleRow
              checked={getBool('txn_block_negative_stock', false)}
              onChange={(v) => {
                void setSetting('txn_block_negative_stock', v);
                void setSetting('item_negative_stock_behavior', v ? 'block' : 'warn');
              }}
              label="Block Negative Stock on Invoices"
              description="Prevent billing when warehouse qty falls below zero"
            />
            <SettingToggleRow
              checked={getBool('txn_mandatory_phone_credit', false)}
              onChange={(v) => void setSetting('txn_mandatory_phone_credit', v)}
              label="Mandatory Phone on Credit / Unpaid Bills"
              description="Require customer WhatsApp/mobile before saving unpaid balance"
            />

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-border">
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Payment Mode</label>
                <select
                  value={getVal('txn_default_payment_mode', 'CASH')}
                  onChange={(e) => void setSetting('txn_default_payment_mode', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK">Bank Transfer</option>
                  <option value="CREDIT">Credit / Unpaid</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Due Days</label>
                <Input
                  type="number"
                  min={0}
                  max={365}
                  value={getVal('txn_default_due_days', '0')}
                  onChange={(e) => void setSetting('txn_default_due_days', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Column 2: Optional Fields & Table Columns */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-2 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Optional Billing Fields &amp; Columns
            </h3>

            {[
              { key: 'txn_po_details', label: 'Show Customer PO Number & Date', def: true },
              { key: 'txn_eway_bill', label: 'Show E-Way Bill & Transport Details', def: true },
              { key: 'txn_show_shipping_address', label: 'Show Delivery / Shipping Address', def: true },
              { key: 'txn_show_salesman', label: 'Show Salesman / Executive Selector', def: true },
              { key: 'txn_show_mrp_column', label: 'Show Item MRP Column', def: true },
              { key: 'txn_show_discount_column', label: 'Show Item Discount (% & ₹)', def: true },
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
          </CardContent>
        </Card>

        {/* Column 3: Rounding, Billing Mode & Terms */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Rounding, Mode &amp; Default Terms
            </h3>

            <SettingToggleRow
              checked={getBool('txn_round_off', true)}
              onChange={(v) => void setSetting('txn_round_off', v)}
              label="Auto Round-Off Grand Total"
              highlight={isHi('txn_round_off')}
            />

            <div>
              <label className="text-[11px] font-semibold block mb-1">Round-Off Method</label>
              <select
                value={getVal('txn_round_off_method', 'nearest_1')}
                onChange={(e) => void setSetting('txn_round_off_method', e.target.value)}
                disabled={!getBool('txn_round_off', true)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background disabled:opacity-50"
              >
                <option value="nearest_1">Nearest ₹1.00</option>
                <option value="ceil_1">Round Up (Ceil ₹1.00)</option>
                <option value="floor_1">Round Down (Floor ₹1.00)</option>
                <option value="nearest_050">Nearest ₹0.50</option>
                <option value="nearest_5">Nearest ₹5.00</option>
              </select>
            </div>

            <SettingToggleRow
              checked={getBool('txn_item_tax_inclusive', true)}
              onChange={(v) => void setSetting('txn_item_tax_inclusive', v)}
              label="Allow Tax Inclusive / Exclusive Toggle"
            />

            <div className="pt-2 border-t border-border">
              <label className="text-[11px] font-semibold block mb-1">
                Default Sale Invoice Terms &amp; Conditions
              </label>
              <textarea
                rows={3}
                value={getVal('txn_default_sale_terms')}
                onChange={(e) => void setSetting('txn_default_sale_terms', e.target.value)}
                className="w-full p-2 text-xs border border-border rounded-md bg-background resize-y"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Default Estimate / Quotation Terms
              </label>
              <textarea
                rows={3}
                value={getVal('txn_default_estimate_terms')}
                onChange={(e) => void setSetting('txn_default_estimate_terms', e.target.value)}
                className="w-full p-2 text-xs border border-border rounded-md bg-background resize-y"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* All 14 Document Prefixes & Next Sequence Editor (Backed directly by SQLite kb_prefix) */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Receipt className="w-4 h-4 text-primary" />
                Document Prefixes &amp; Starting Sequence Numbers (`kb_prefix`)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Changes update SQLite numbering immediately — the very next voucher created uses the new prefix &amp; sequence.
              </p>
            </div>
            <Badge variant="outline" className="text-[11px]">
              {prefixes.length} Voucher Series
            </Badge>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {prefixes.map((item) => {
              const draft = getDraft(item.voucher_type, item.prefix_val, item.sequence_num);
              const dirty =
                draft.prefix !== item.prefix_val || Number(draft.seq) !== Number(item.sequence_num);
              const justSaved = prefixSavedId === item.voucher_type;

              return (
                <div
                  key={item.voucher_type}
                  className="p-3 rounded-lg border border-border bg-secondary/20 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground">{item.label}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Preview: {draft.prefix}
                      {String(Math.max(1, Number(draft.seq) || 1)).padStart(5, '0')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={draft.prefix}
                      onChange={(e) =>
                        setPrefixDrafts((prev) => ({
                          ...prev,
                          [item.voucher_type]: { ...draft, prefix: e.target.value },
                        }))
                      }
                      placeholder="Prefix"
                      className="h-8 text-xs font-mono flex-1"
                      maxLength={16}
                    />
                    <Input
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
                      className="h-8 text-xs font-mono w-20 text-right"
                      title="Next voucher sequence number"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant={dirty ? 'primary' : 'outline'}
                      onClick={() => void handleSavePrefix(item.voucher_type, item.prefix_val, item.sequence_num)}
                      className="h-8 px-2.5 text-[11px] gap-1 shrink-0"
                    >
                      <Save className="w-3 h-3" />
                      {justSaved ? 'Saved' : 'Apply'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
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
    <div className="space-y-6 max-w-5xl">
      {/* POS Printer & Thermal Default Configuration Card */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Printer className="w-4 h-4 text-primary" />
              POS Printer &amp; Thermal Receipt Configuration
            </h3>
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px] font-mono bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                POS Default: {(printConfig.posDefaultPrintMode || 'thermal') === 'thermal' ? 'Thermal Printer' : 'Regular A4/A5'}
              </Badge>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleRefreshPrinters()}
                className="h-7 text-[11px] gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${refreshingPrinters ? 'animate-spin' : ''}`} />
                Refresh Printers ({printers.length})
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Default Printer Mode for POS Bills
              </label>
              <select
                value={printConfig.posDefaultPrintMode || 'thermal'}
                onChange={(e) => {
                  const val = (e.target.value === 'regular' ? 'regular' : 'thermal') as 'thermal' | 'regular';
                  void updateConfig({ posDefaultPrintMode: val });
                  void setSetting('pos_default_print_mode', val);
                }}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background font-semibold"
              >
                <option value="thermal">Thermal Receipt Printer (Default for POS)</option>
                <option value="regular">Regular Laser / Inkjet Printer (A4/A5)</option>
              </select>
              <p className="text-[10px] text-muted-foreground mt-1">
                POS bills automatically print using your selected default mode.
              </p>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Select POS Thermal Printer
              </label>
              <select
                value={printConfig.thermalPrinterName || ''}
                onChange={(e) => void updateConfig({ thermalPrinterName: e.target.value })}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                <option value="">System Default Printer</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name} {p.isDefault ? '(Windows Default)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-muted-foreground mt-1">
                Used for 58mm / 80mm / 104mm POS receipts &amp; cash drawer.
              </p>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Select Regular Printer (A4 / A5 Bills)
              </label>
              <select
                value={printConfig.defaultRegularPrinter || ''}
                onChange={(e) => void updateConfig({ defaultRegularPrinter: e.target.value })}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                <option value="">System Default Printer</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name} {p.isDefault ? '(Windows Default)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-muted-foreground mt-1">
                Used if Regular Printer mode is chosen for invoices or POS.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-border">
            <div>
              <label className="text-[11px] font-semibold block mb-1">Thermal Paper Roll Width</label>
              <select
                value={printConfig.thermalPageSize || '3inch'}
                onChange={(e) => void updateConfig({ thermalPageSize: e.target.value as PaperSizeThermal })}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                <option value="2inch">2 Inch (58mm Roll)</option>
                <option value="3inch">3 Inch (80mm Roll — Standard)</option>
                <option value="4inch">4 Inch (104mm Wide Roll)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">Thermal Receipt Layout</label>
              <select
                value={printConfig.thermalTheme || 'theme2'}
                onChange={(e) => void updateConfig({ thermalTheme: e.target.value as ThermalThemeId })}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                {THERMAL_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {t.subtitle}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">Receipt Copies per Print</label>
              <Input
                type="number"
                min={1}
                max={5}
                value={printConfig.thermalCopies || 1}
                onChange={(e) =>
                  void updateConfig({ thermalCopies: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })
                }
                className="h-8 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <SettingToggleRow
              checked={Boolean(printConfig.directSilentPrint)}
              onChange={(v) => void updateConfig({ directSilentPrint: v })}
              label="Direct Print Directly (Skip BGS Print Preview)"
              description="Print straight to your configured printer on Save & Print or Print click across POS & Sales"
            />
            <SettingToggleRow
              checked={Boolean(printConfig.thermalAutoCut)}
              onChange={(v) => void updateConfig({ thermalAutoCut: v })}
              label="Auto-Cut Paper After Thermal Print"
              description="Trim receipt roll cleanly after POS bill completion"
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-primary" />
              High-Speed Counter POS Checkout Workflow
            </h3>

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
              description="Show quick ₹50, ₹100, ₹200, ₹500, ₹2000 tender buttons"
            />
            <SettingToggleRow
              checked={getBool('pos_allow_price_edit', true)}
              onChange={(v) => void setSetting('pos_allow_price_edit', v)}
              label="Allow Counter Biller to Edit Item Sale Price"
              description="Disable to prevent unauthorized retail rate overrides at POS"
              highlight={isHi('pos_allow_price_edit')}
            />

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border">
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Catalog View</label>
                <select
                  value={getVal('pos_default_view_mode', 'grid')}
                  onChange={(e) => void setSetting('pos_default_view_mode', e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
                >
                  <option value="grid">Visual Product Grid</option>
                  <option value="table">Compact High-Density Table</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  Max Discount % Without Approval
                </label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={getVal('pos_max_discount_pct', '25')}
                  onChange={(e) => void setSetting('pos_max_discount_pct', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Barcode className="w-4 h-4 text-primary" />
              Hardware &amp; Counter Peripherals
            </h3>

            <div>
              <label className="text-[11px] font-semibold block mb-1">Barcode Scanner Input Mode</label>
              <select
                value={getVal('pos_scanner_mode', 'keyboard_wedge')}
                onChange={(e) => void setSetting('pos_scanner_mode', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                <option value="keyboard_wedge">Keyboard Wedge (USB / 2.4GHz / Bluetooth)</option>
                <option value="manual">Manual Search &amp; Enter Only</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold block mb-1">Scanner Suffix Key</label>
                <select
                  value={getVal('pos_scanner_suffix', 'Enter')}
                  onChange={(e) => void setSetting('pos_scanner_suffix', e.target.value)}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
                >
                  <option value="Enter">Carriage Return (Enter)</option>
                  <option value="Tab">Tab Character</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">Scan Debounce (ms)</label>
                <Input
                  type="number"
                  min={10}
                  max={500}
                  value={getVal('pos_scanner_debounce_ms', '60')}
                  onChange={(e) => void setSetting('pos_scanner_debounce_ms', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Cash Drawer Kick Command (RJ11 Thermal Printer)
              </label>
              <select
                value={getVal('pos_cash_drawer_kick', 'disabled')}
                onChange={(e) => void setSetting('pos_cash_drawer_kick', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                <option value="disabled">Disabled</option>
                <option value="before_print">Pulse RJ11 Before Receipt Print</option>
                <option value="after_print">Pulse RJ11 After Receipt Print</option>
              </select>
            </div>

            <div className="pt-2 border-t border-border space-y-2.5">
              <SettingToggleRow
                checked={getBool('pos_weighing_scale_enabled', false)}
                onChange={(v) => void setSetting('pos_weighing_scale_enabled', v)}
                label="Enable EAN-13 Weight-Embedded Scale Barcodes"
                description="Decode grocery/supermarket variable-weight shelf labels automatically"
              />
              {getBool('pos_weighing_scale_enabled', false) && (
                <div>
                  <label className="text-[11px] font-semibold block mb-1">
                    Weight Barcode 2-Digit Prefix (e.g. 20 or 21)
                  </label>
                  <Input
                    value={getVal('pos_weighing_scale_prefix', '20')}
                    onChange={(e) => void setSetting('pos_weighing_scale_prefix', e.target.value.slice(0, 2))}
                    className="h-8 w-32 text-xs font-mono"
                    maxLength={2}
                  />
                </div>
              )}
            </div>
          </CardContent>
        </Card>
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
    <div className="space-y-6 max-w-6xl">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-primary" />
              Core GST Configuration
            </h3>

            <SettingToggleRow
              checked={getBool('tax_enable_gst', true)}
              onChange={(v) => void setSetting('tax_enable_gst', v)}
              label="Enable Goods & Services Tax (GST)"
              description="Calculate CGST, SGST, IGST & Cess across vouchers"
              highlight={isHi('tax_enable_gst')}
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold block mb-1">GST Registration Type</label>
                <select
                  value={getVal('tax_gst_registration_type', 'regular')}
                  onChange={(e) => void setSetting('tax_gst_registration_type', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  <option value="regular">Regular Taxpayer</option>
                  <option value="composition">Composition Scheme Dealer</option>
                  <option value="unregistered">Unregistered / Exempt</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Item Tax Type</label>
                <select
                  value={getVal('tax_default_item_tax_type', '1')}
                  onChange={(e) => void setSetting('tax_default_item_tax_type', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  <option value="1">Tax Exclusive (Added on Top)</option>
                  <option value="2">Tax Inclusive (MRP Includes GST)</option>
                </select>
              </div>
            </div>

            <SettingToggleRow
              checked={getBool('tax_place_of_supply', true)}
              onChange={(v) => void setSetting('tax_place_of_supply', v)}
              label="Auto Place-of-Supply Determination"
              description="Auto-toggle Intra-State (CGST+SGST) vs Inter-State (IGST)"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <SettingToggleRow
                checked={getBool('tax_enable_hsn', true)}
                onChange={(v) => void setSetting('tax_enable_hsn', v)}
                label="Make HSN / SAC Code Mandatory"
              />
              <div>
                <label className="text-[11px] font-semibold block mb-1">Minimum HSN Digits Required</label>
                <select
                  value={getVal('tax_hsn_min_digits', '4')}
                  onChange={(e) => void setSetting('tax_hsn_min_digits', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  <option value="4">4 Digits (Turnover up to ₹5 Cr)</option>
                  <option value="6">6 Digits (Turnover above ₹5 Cr)</option>
                  <option value="8">8 Digits (Export / Customs)</option>
                </select>
              </div>
            </div>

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
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Percent className="w-4 h-4 text-primary" />
              TDS, TCS, E-Way Bill &amp; E-Invoice (NIC IRP)
            </h3>

            <div className="grid grid-cols-2 gap-3 items-end">
              <SettingToggleRow
                checked={getBool('tax_enable_tds', false)}
                onChange={(v) => void setSetting('tax_enable_tds', v)}
                label="Enable TDS (194C/J/Q)"
              />
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default TDS Rate (%)</label>
                <Input
                  type="number"
                  step="0.01"
                  value={getVal('tax_default_tds_rate', '1')}
                  onChange={(e) => void setSetting('tax_default_tds_rate', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 items-end">
              <SettingToggleRow
                checked={getBool('tax_enable_tcs', false)}
                onChange={(v) => void setSetting('tax_enable_tcs', v)}
                label="Enable TCS 206C(1H)"
              />
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default TCS Rate (%)</label>
                <Input
                  type="number"
                  step="0.01"
                  value={getVal('tax_default_tcs_rate', '0.1')}
                  onChange={(e) => void setSetting('tax_default_tcs_rate', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-border space-y-2.5">
              <div>
                <label className="text-[11px] font-semibold block mb-1">
                  E-Way Bill Mandatory Threshold Amount (₹)
                </label>
                <Input
                  type="number"
                  min={0}
                  value={getVal('tax_eway_threshold_amount', '50000')}
                  onChange={(e) => void setSetting('tax_eway_threshold_amount', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <SettingToggleRow
                checked={getBool('tax_eway_warn_exceed', true)}
                onChange={(v) => void setSetting('tax_eway_warn_exceed', v)}
                label="Show E-Way Bill Warning When Invoice Exceeds Threshold"
                highlight={isHi('tax_eway_threshold_amount')}
              />

              <SettingToggleRow
                checked={getBool('tax_einvoice_irn_enabled', true)}
                onChange={(v) => void setSetting('tax_einvoice_irn_enabled', v)}
                label="Enable E-Invoice (IRN & Signed QR) Metadata Fields"
              />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Interactive GST Tax Slabs Manager */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-foreground">Interactive GST Tax Slabs (`kb_tax_code`)</h3>
              <Badge variant="outline" className="text-xs">
                {taxCodes.length} Slabs
              </Badge>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setShowAddSlab(true)}
              className="h-8 text-xs gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Custom Tax Slab
            </Button>
          </div>

          <div className="border border-border rounded-lg overflow-hidden max-h-[360px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-secondary border-b border-border text-left font-semibold text-muted-foreground">
                <tr>
                  <th className="p-2.5">Tax Slab Name</th>
                  <th className="p-2.5 text-right">Combined Rate</th>
                  <th className="p-2.5 text-right">CGST %</th>
                  <th className="p-2.5 text-right">SGST %</th>
                  <th className="p-2.5 text-right">IGST %</th>
                  <th className="p-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {taxCodes.map((tc) => {
                  const rate = Number(tc.tax_rate ?? tc.rate_percent ?? 0);
                  const half = rate / 2;
                  const active = (tc.is_active ?? 1) === 1;
                  return (
                    <tr
                      key={tc.tax_code_id}
                      className={`hover:bg-secondary/30 transition-colors ${!active ? 'opacity-50' : ''}`}
                    >
                      <td className="p-2.5 font-medium text-foreground">{tc.tax_code_name || tc.tax_name}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-primary">{rate.toFixed(2)}%</td>
                      <td className="p-2.5 text-right font-mono text-muted-foreground">{half.toFixed(2)}%</td>
                      <td className="p-2.5 text-right font-mono text-muted-foreground">{half.toFixed(2)}%</td>
                      <td className="p-2.5 text-right font-mono text-muted-foreground">{rate.toFixed(2)}%</td>
                      <td className="p-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void toggleSlabStatus(tc.tax_code_id, !active)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                            active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-muted text-muted-foreground border-border'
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
        </CardContent>
      </Card>

      {showAddSlab && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddSlab(false);
          }}
        >
          <div className="w-full max-w-md bg-card border border-border rounded-xl shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-border pb-2.5">
              <h4 className="font-bold text-sm">Add Custom Tax Slab</h4>
              <button type="button" onClick={() => setShowAddSlab(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="font-semibold block mb-1">Slab Name</label>
                <Input
                  value={slabName}
                  onChange={(e) => setSlabName(e.target.value)}
                  placeholder="e.g. GST@3% or GST@0.25%"
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Total Tax Rate (%)</label>
                <Input
                  type="number"
                  step="0.01"
                  value={slabRate}
                  onChange={(e) => setSlabRate(e.target.value)}
                  placeholder="e.g. 3 or 0.25"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={slabIsCess}
                  onChange={(e) => setSlabIsCess(e.target.checked)}
                  className="rounded border-border text-primary"
                />
                <span>Single-head Cess Slab (instead of CGST + SGST split)</span>
              </label>
              {slabError && <p className="text-rose-600 text-[11px]">{slabError}</p>}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" size="sm" onClick={() => setShowAddSlab(false)}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={() => void handleCreateSlab()}>
                Save Slab
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
