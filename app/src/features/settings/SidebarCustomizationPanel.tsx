import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Compass,
  Eye,
  GripVertical,
  PanelLeft,
  RotateCcw,
  Store,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { useAppSettingsStore } from '../../store/settings.store';
import { SidebarSizeOption, useUIStore } from '../../store/ui.store';
import {
  DEFAULT_SIDEBAR_ORDER,
  isOnlineStoreBelowReportsAboveMarketing,
  normalizeSidebarOrder,
  placeOnlineStorePresetPosition,
  SIDEBAR_DEFAULT_SUBPAGE_CONFIG,
  SIDEBAR_SECTION_META,
  SidebarSectionId,
} from '../../utils/sidebar-order';
import {
  SETTINGS_ACTION_BTN_CLASS,
  SETTINGS_SELECT_CLASS,
  SettingRow,
  SettingToggleRow,
  SettingsSectionCard,
} from './SettingsPrimitives';
import { ModernSelect } from '../../components/common/ModernSelect';

interface SidebarCustomizationPanelProps {
  highlightKey?: string | null;
}

const SECTION_META_MAP = new Map(SIDEBAR_SECTION_META.map((m) => [m.id, m]));

export const SidebarCustomizationPanel: React.FC<SidebarCustomizationPanelProps> = ({
  highlightKey,
}) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { sidebarSize, setSidebarSize } = useUIStore();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const isHi = (k: string) => highlightKey === k;

  const order = normalizeSidebarOrder(getVal('app_sidebar_menu_order', ''));
  const enableOnlineStore = getBool('sidebar_show_online_store', true);
  const showBadge = getBool('store_show_order_badge', true);
  const showUnderSales = getBool('store_show_orders_under_sales', true);
  const autoCollapseSettings = getBool('settings_auto_collapse_sidebar', true);
  const collapseOnBlankClick = getBool('sidebar_collapse_on_blank_click', true);
  const keepSubmenusExpanded = getBool('app_keep_sidebar_expanded', false);
  const isBelowReports = isOnlineStoreBelowReportsAboveMarketing(order);

  const saveOrder = (next: SidebarSectionId[]) => {
    void setSetting('app_sidebar_menu_order', JSON.stringify(next));
  };

  const moveItem = (from: number, to: number) => {
    if (from === to || to < 0 || to >= order.length) return;
    const next = [...order];
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    saveOrder(next);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5">
          {/* Sidebar Sizing, Typography & Behavior */}
          <SettingsSectionCard
            icon={<PanelLeft className="w-4 h-4" />}
            title="Sidebar Typography & Behavior"
            description="Control navigation rail width, label sizing, wrapping, and auto-collapse rules"
          >
            <SettingRow
              label="Sidebar Navigation Text Size"
              description={`Active label size: ${getVal('app_sidebar_font_px', '15.5')}px`}
              highlight={isHi('app_sidebar_font_px')}
            >
              <ModernSelect
                value={getVal('app_sidebar_font_px', '15.5')}
                onChange={(e) => {
                  const px = e.target.value;
                  void setSetting('app_sidebar_font_px', px);
                  const nextSb: SidebarSizeOption =
                    px === '13' ? 'standard' : px === '17' ? 'extra-large' : 'large';
                  setSidebarSize(nextSb);
                  void setSetting('app_sidebar_size', nextSb);
                }}
                className={`${SETTINGS_SELECT_CLASS} w-52`}
              >
                <option value="13">Compact (13px)</option>
                <option value="14">Standard (14px)</option>
                <option value="15.5">Large Default (15.5px)</option>
                <option value="17">Extra Large (17px)</option>
              </ModernSelect>
            </SettingRow>

            <SettingRow
              label="Sidebar Width & Density"
              description="Balance sidebar icon and text room against workspace width"
              highlight={isHi('app_sidebar_size')}
            >
              <ModernSelect
                value={sidebarSize}
                onChange={(e) => {
                  const next = e.target.value as SidebarSizeOption;
                  setSidebarSize(next);
                  void setSetting('app_sidebar_size', next);
                }}
                className={`${SETTINGS_SELECT_CLASS} w-52`}
              >
                <option value="standard">Compact (Standard)</option>
                <option value="large">Comfortable (Default)</option>
                <option value="extra-large">Large Wide Menu</option>
              </ModernSelect>
            </SettingRow>

            <SettingRow
              label="Long Sidebar Labels Mode"
              description="Choose how multi-word section titles behave inside narrow sidebars"
              highlight={isHi('sidebar_long_menu_mode')}
            >
              <ModernSelect
                value={getVal('sidebar_long_menu_mode', 'multiline')}
                onChange={(e) => void setSetting('sidebar_long_menu_mode', e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-52`}
              >
                <option value="multiline">Multi-Line Wrap (Default)</option>
                <option value="marquee">Single-Line Hover Marquee</option>
                <option value="compact">Single-Line Truncate</option>
              </ModernSelect>
            </SettingRow>

            <SettingToggleRow
              checked={keepSubmenusExpanded}
              onChange={(v) => void setSetting('app_keep_sidebar_expanded', v)}
              label="Keep Sidebar Sub-Menus Expanded"
              description="Expand Sale, Purchase, Cash & Bank, and Store sub-pages on startup"
              highlight={isHi('app_keep_sidebar_expanded')}
            />

            <SettingToggleRow
              checked={autoCollapseSettings}
              onChange={(v) => void setSetting('settings_auto_collapse_sidebar', v)}
              label="Auto-Collapse Sidebar Inside Settings"
              description="Compact navigation rail automatically while editing preferences"
              highlight={isHi('settings_auto_collapse_sidebar')}
            />

            <SettingToggleRow
              checked={collapseOnBlankClick}
              onChange={(v) => void setSetting('sidebar_collapse_on_blank_click', v)}
              label="Collapse Sidebar on Blank Space Click"
              description="Auto-collapse open rail when clicking empty workspace background"
              highlight={isHi('sidebar_collapse_on_blank_click')}
            />
          </SettingsSectionCard>

          {/* Left Sidebar Section Visibility */}
          <SettingsSectionCard
            icon={<Eye className="w-4 h-4" />}
            title="Left Sidebar Section Visibility"
            description="Show or hide optional modules and badges from the primary sidebar"
          >
            {[
              {
                key: 'sidebar_show_online_store',
                label: 'Show Online Store Module',
                desc: 'Turn OFF for an offline-only billing and accounting navigation bar',
              },
              {
                key: 'sidebar_show_marketing',
                label: 'Show Marketing & Broadcast',
                desc: 'Poster studio, WhatsApp campaigns, and payment reminders',
              },
              {
                key: 'sidebar_show_accounting',
                label: 'Show Accounting Suite',
                desc: 'Day Book, Journal Vouchers, Balance Sheet, and Chart of Accounts',
              },
              {
                key: 'sidebar_show_reports',
                label: 'Show Reports Suite',
                desc: 'GST filings, sales registers, party statements, and analytics',
              },
              {
                key: 'sidebar_show_utilities',
                label: 'Show Utilities Hub',
                desc: 'Import/export tools, barcode designer, and data verification',
              },
              {
                key: 'sidebar_show_manufacturing',
                label: 'Show Manufacturing (BOM)',
                desc: 'Bill of Materials and production assembly routes under Inventory',
              },
            ].map((item) => (
              <SettingToggleRow
                key={item.key}
                checked={getBool(item.key, true)}
                onChange={(v) => void setSetting(item.key, v)}
                label={item.label}
                description={item.desc}
                highlight={isHi(item.key)}
              />
            ))}
          </SettingsSectionCard>

          {/* Online Store Sidebar Options */}
          <SettingsSectionCard
            icon={<Store className="w-4 h-4" />}
            title="Online Store Menu Options"
            description="Configure order counters and quick placement of Online Store items"
          >
            <SettingToggleRow
              checked={showBadge && enableOnlineStore}
              disabled={!enableOnlineStore}
              onChange={(v) => void setSetting('store_show_order_badge', v)}
              label="Show Pending Orders Badge"
              description="Display open order count pill next to Online Store & Online Orders"
              highlight={isHi('store_show_order_badge')}
            />

            <SettingToggleRow
              checked={showUnderSales}
              onChange={(v) => void setSetting('store_show_orders_under_sales', v)}
              label="Show Online Orders Under Sale Menu"
              description="Keep Online Orders accessible under both Sale and Online Store"
              highlight={isHi('store_show_orders_under_sales')}
            />

            <SettingRow
              label="Quick Position for Online Store Menu"
              description="Jump Online Store menu directly to a preset slot in the sidebar"
            >
              <ModernSelect
                value={isBelowReports ? 'below-reports' : 'custom'}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === 'below-reports' || v === 'between-sales-purchase') {
                    saveOrder(placeOnlineStorePresetPosition(order, v));
                  }
                }}
                className={`${SETTINGS_SELECT_CLASS} w-56`}
              >
                <option value="below-reports">Below Reports (Default)</option>
                <option value="between-sales-purchase">Between Sale &amp; Purchase</option>
                {!isBelowReports && <option value="custom">Custom Position (Manual)</option>}
              </ModernSelect>
            </SettingRow>
          </SettingsSectionCard>
        </div>

        {/* Taskbar & Sidebar Menu Hierarchy Rearrange */}
        <SettingsSectionCard
          icon={<GripVertical className="w-4 h-4" />}
          title="Menu Hierarchy & Order"
          description="Drag rows or use arrows to rearrange top-level sidebar sections"
          className={isHi('app_sidebar_menu_order') ? 'ring-2 ring-amber-400/70' : ''}
          headerRight={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => saveOrder(DEFAULT_SIDEBAR_ORDER)}
              className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Default
            </Button>
          }
        >
          <div className="max-h-[640px] overflow-y-auto pr-1 space-y-1.5">
            {order.map((sectionId, idx) => {
              const meta = SECTION_META_MAP.get(sectionId);
              if (!meta) return null;
              return (
                <div
                  key={sectionId}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null) moveItem(dragIdx, idx);
                    setDragIdx(null);
                  }}
                  onDragEnd={() => setDragIdx(null)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border bg-slate-50/60 dark:bg-background/60 transition-colors ${
                    dragIdx === idx
                      ? 'border-brand-500 opacity-60'
                      : 'border-slate-200/80 dark:border-border hover:border-slate-300 dark:hover:border-border'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <GripVertical className="w-4 h-4 text-slate-400 shrink-0 cursor-grab" />
                    <span className="w-5 text-[11px] font-mono text-slate-400 text-right shrink-0">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-slate-900 dark:text-foreground truncate">
                        {meta.label}
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-muted-foreground truncate">
                        {meta.description}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, idx - 1)}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-border hover:bg-slate-100 dark:hover:bg-muted disabled:opacity-35 disabled:pointer-events-none"
                      title="Move Up"
                      aria-label={`Move ${meta.label} up`}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === order.length - 1}
                      onClick={() => moveItem(idx, idx + 1)}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-border hover:bg-slate-100 dark:hover:bg-muted disabled:opacity-35 disabled:pointer-events-none"
                      title="Move Down"
                      aria-label={`Move ${meta.label} down`}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </SettingsSectionCard>
      </div>

      {/* Default First Sub-Page per Sidebar Menu */}
      <SettingsSectionCard
        icon={<Compass className="w-4 h-4" />}
        title="Default First Sub-Page per Menu"
        description="Choose which sub-page opens automatically whenever you click any parent menu in the left sidebar"
        className={isHi('sidebar_default_route_online_store') ? 'ring-2 ring-amber-400/70' : ''}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {SIDEBAR_DEFAULT_SUBPAGE_CONFIG.map((menuCfg) => {
            const current = getVal(menuCfg.settingKey, menuCfg.defaultRoute);
            const singleOption = menuCfg.options.length <= 1;
            return (
              <div
                key={menuCfg.menuId}
                className="p-3 rounded-lg border border-slate-200/80 dark:border-border bg-slate-50/50 dark:bg-background/60 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-slate-900 dark:text-foreground">
                    {menuCfg.menuLabel}
                  </span>
                  {menuCfg.menuId === 'online-store' && (
                    <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      Default: Setup
                    </span>
                  )}
                </div>
                <ModernSelect
                  value={current}
                  disabled={singleOption}
                  onChange={(e) => void setSetting(menuCfg.settingKey, e.target.value)}
                  className={`${SETTINGS_SELECT_CLASS} w-full`}
                >
                  {menuCfg.options.map((opt) => (
                    <option key={opt.route} value={opt.route}>
                      {opt.label}
                    </option>
                  ))}
                </ModernSelect>
              </div>
            );
          })}
        </div>
      </SettingsSectionCard>
    </div>
  );
};
