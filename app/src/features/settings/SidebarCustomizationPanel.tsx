import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Compass, GripVertical, PanelLeft, RotateCcw, Store } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { useAppSettingsStore } from '../../store/settings.store';
import {
  DEFAULT_SIDEBAR_ORDER,
  isOnlineStoreBelowReportsAboveMarketing,
  normalizeSidebarOrder,
  placeOnlineStorePresetPosition,
  SIDEBAR_DEFAULT_SUBPAGE_CONFIG,
  SIDEBAR_SECTION_META,
  SidebarSectionId,
} from '../../utils/sidebar-order';

interface SidebarCustomizationPanelProps {
  highlightKey?: string | null;
}

const SECTION_META_MAP = new Map(SIDEBAR_SECTION_META.map((m) => [m.id, m]));

export const SidebarCustomizationPanel: React.FC<SidebarCustomizationPanelProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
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
    <div className="space-y-5 max-w-6xl">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        {/* Sidebar Behavior & Online Store Menu Options */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <PanelLeft className="w-4 h-4 text-primary" />
              Taskbar &amp; Sidebar Behavior
            </h3>

            <label
              className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                isHi('settings_auto_collapse_sidebar')
                  ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-border'
              }`}
            >
              <div>
                <div className="font-semibold text-foreground">
                  Auto-collapse sidebar when opening Settings
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Turn OFF to keep the left navigation sidebar expanded whenever you open Settings.
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoCollapseSettings}
                onChange={(e) => void setSetting('settings_auto_collapse_sidebar', e.target.checked)}
                className="mt-1 rounded border-border text-primary"
              />
            </label>

            <label
              className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                isHi('sidebar_collapse_on_blank_click')
                  ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-border'
              }`}
            >
              <div>
                <div className="font-semibold text-foreground">
                  Collapse sidebar when clicking blank space
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Turn OFF to prevent collapsing the left navigation sidebar when clicking empty background space.
                </div>
              </div>
              <input
                type="checkbox"
                checked={collapseOnBlankClick}
                onChange={(e) => void setSetting('sidebar_collapse_on_blank_click', e.target.checked)}
                className="mt-1 rounded border-border text-primary"
              />
            </label>

            <label
              className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                isHi('app_keep_sidebar_expanded')
                  ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-border'
              }`}
            >
              <div>
                <div className="font-semibold text-foreground">Keep Sidebar Sub-Menus Expanded by Default</div>
                <div className="text-[11px] text-muted-foreground">
                  Expand Sale, Purchase, Online Store &amp; Marketing &amp; Broadcast sub-pages on startup.
                </div>
              </div>
              <input
                type="checkbox"
                checked={keepSubmenusExpanded}
                onChange={(e) => void setSetting('app_keep_sidebar_expanded', e.target.checked)}
                className="mt-1 rounded border-border text-primary"
              />
            </label>

            <div className="pt-2 border-t border-border space-y-2.5">
              <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5 text-emerald-500" /> Online Store Menu Options
              </div>

              <label
                className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                  isHi('sidebar_show_online_store')
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-border'
                }`}
              >
                <div>
                  <div className="font-semibold text-foreground">Enable Online Store Module in Sidebar</div>
                  <div className="text-[11px] text-muted-foreground">
                    Default ON. Turn OFF to hide Online Store (and Sale → Online Orders) for an offline-only accounting sidebar.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={enableOnlineStore}
                  onChange={(e) => void setSetting('sidebar_show_online_store', e.target.checked)}
                  className="mt-1 rounded border-border text-primary"
                />
              </label>

              <label
                className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                  isHi('store_show_order_badge')
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-border'
                }`}
              >
                <div>
                  <div className="font-semibold text-foreground">Show Pending Orders Badge in Sidebar</div>
                  <div className="text-[11px] text-muted-foreground">
                    Display open order count pill next to Online Store &amp; Online Orders.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={showBadge}
                  onChange={(e) => void setSetting('store_show_order_badge', e.target.checked)}
                  className="mt-1 rounded border-border text-primary"
                />
              </label>

              <label
                className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
                  isHi('store_show_orders_under_sales')
                    ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
                    : 'border-border'
                }`}
              >
                <div>
                  <div className="font-semibold text-foreground">Show Online Orders Under Sale Menu</div>
                  <div className="text-[11px] text-muted-foreground">
                    On by default. Keeps Online Orders accessible under both Sale and Online Store.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={showUnderSales}
                  onChange={(e) => void setSetting('store_show_orders_under_sales', e.target.checked)}
                  className="mt-1 rounded border-border text-primary"
                />
              </label>

              <div>
                <label className="text-[11px] font-semibold text-foreground block mb-1">
                  Quick Position for Online Store Menu
                </label>
                <select
                  value={isBelowReports ? 'below-reports' : 'custom'}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'below-reports' || v === 'between-sales-purchase') {
                      saveOrder(placeOnlineStorePresetPosition(order, v));
                    }
                  }}
                  className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="below-reports">
                    Below Reports &amp; Above Marketing &amp; Broadcast (Preset Default)
                  </option>
                  <option value="between-sales-purchase">Between Sale &amp; Purchase</option>
                  {!isBelowReports && <option value="custom">Custom Position (Manual Order)</option>}
                </select>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Taskbar & Sidebar Menu Hierarchy Rearrange */}
        <Card
          className={`border-border shadow-sm bg-card ${
            isHi('app_sidebar_menu_order') ? 'ring-2 ring-amber-400/70' : ''
          }`}
        >
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <div>
                <h3 className="text-sm font-bold text-foreground">Taskbar &amp; Sidebar Menu Hierarchy Rearrange</h3>
                <p className="text-[11px] text-muted-foreground">
                  Drag rows or use Up / Down arrows to rearrange top-level sidebar menus.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => saveOrder(DEFAULT_SIDEBAR_ORDER)}
                className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Default
              </Button>
            </div>

            <div className="max-h-96 overflow-y-auto pr-1 space-y-1">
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
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border bg-background/80 transition-colors ${
                      dragIdx === idx ? 'border-primary opacity-60' : 'border-border/80 hover:border-border'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-muted-foreground shrink-0 cursor-grab" />
                      <span className="w-5 text-[10px] font-mono text-muted-foreground text-right shrink-0">
                        {idx + 1}.
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{meta.label}</div>
                        <div className="text-[10px] text-muted-foreground truncate">{meta.description}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveItem(idx, idx - 1)}
                        className="p-1 rounded border border-border hover:bg-muted disabled:opacity-35 disabled:pointer-events-none"
                        title="Move Up"
                        aria-label={`Move ${meta.label} up`}
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === order.length - 1}
                        onClick={() => moveItem(idx, idx + 1)}
                        className="p-1 rounded border border-border hover:bg-muted disabled:opacity-35 disabled:pointer-events-none"
                        title="Move Down"
                        aria-label={`Move ${meta.label} down`}
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Default First Sub-Page per Sidebar Menu */}
      <Card
        className={`border-border shadow-sm bg-card ${
          isHi('sidebar_default_route_online_store') ? 'ring-2 ring-amber-400/70' : ''
        }`}
      >
        <CardContent className="p-5 space-y-3">
          <div className="border-b border-border pb-2.5">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Compass className="w-4 h-4 text-primary" />
              Default First Sub-Page per Menu
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Choose which sub-page opens immediately whenever you click any parent menu in the left sidebar.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {SIDEBAR_DEFAULT_SUBPAGE_CONFIG.map((menuCfg) => {
              const current = getVal(menuCfg.settingKey, menuCfg.defaultRoute);
              const singleOption = menuCfg.options.length <= 1;
              return (
                <div
                  key={menuCfg.menuId}
                  className="p-3 rounded-lg border border-border bg-background/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground">{menuCfg.menuLabel}</span>
                    {menuCfg.menuId === 'online-store' && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        Default: Setup
                      </span>
                    )}
                  </div>
                  <select
                    value={current}
                    disabled={singleOption}
                    onChange={(e) => void setSetting(menuCfg.settingKey, e.target.value)}
                    className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground disabled:opacity-75"
                  >
                    {menuCfg.options.map((opt) => (
                      <option key={opt.route} value={opt.route}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
