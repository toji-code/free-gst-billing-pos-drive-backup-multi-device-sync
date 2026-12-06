import React, { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw, Store } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';
import { useAppSettingsStore } from '../../store/settings.store';
import {
  DEFAULT_SIDEBAR_ORDER,
  isOnlineStoreBetweenSalesAndPurchase,
  normalizeSidebarOrder,
  placeOnlineStoreBetweenSalesAndPurchase,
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
  const showBadge = getBool('store_show_order_badge', true);
  const showUnderSales = getBool('store_show_orders_under_sales', false);
  const betweenSalesAndPurchase = isOnlineStoreBetweenSalesAndPurchase(order);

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
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
      {/* Online Store Menu Settings */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
            <Store className="w-4 h-4 text-emerald-500" />
            Online Store Menu Settings
          </h3>

          <label
            className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
              isHi('store_show_order_badge') ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20' : 'border-border'
            }`}
          >
            <div>
              <div className="font-semibold text-foreground">Show Pending Orders Badge in Sidebar</div>
              <div className="text-[11px] text-muted-foreground">
                Display count of open online orders (`Placed` / `Accepted` / `Dispatched`) next to Online Orders.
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
              isHi('store_show_orders_under_sales') ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20' : 'border-border'
            }`}
          >
            <div>
              <div className="font-semibold text-foreground">Also Show Online Orders Under Sale Menu</div>
              <div className="text-[11px] text-muted-foreground">
                Off by default. Turn ON to add a quick Online Orders shortcut inside the Sale sidebar accordion.
              </div>
            </div>
            <input
              type="checkbox"
              checked={showUnderSales}
              onChange={(e) => void setSetting('store_show_orders_under_sales', e.target.checked)}
              className="mt-1 rounded border-border text-primary"
            />
          </label>

          <label
            className={`flex items-start justify-between gap-3 p-2.5 rounded-lg border cursor-pointer ${
              isHi('store_menu_between_sales_purchase') ? 'border-amber-400 bg-amber-50/40 dark:bg-amber-950/20' : 'border-border'
            }`}
          >
            <div>
              <div className="font-semibold text-foreground">Place Online Store Between Sale &amp; Purchase</div>
              <div className="text-[11px] text-muted-foreground">
                Quick-position Online Store immediately below Sale instead of below Purchase &amp; Expense.
              </div>
            </div>
            <input
              type="checkbox"
              checked={betweenSalesAndPurchase}
              onChange={(e) => {
                const next = placeOnlineStoreBetweenSalesAndPurchase(order, e.target.checked);
                saveOrder(next);
              }}
              className="mt-1 rounded border-border text-primary"
            />
          </label>
        </CardContent>
      </Card>

      {/* Sidebar Menu Order Customizer */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <div>
              <h3 className="text-sm font-bold text-foreground">Sidebar Menu Order</h3>
              <p className="text-[11px] text-muted-foreground">
                Drag rows or use Up / Down arrows to customize top-level sidebar sequence.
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

          <div className="max-h-72 overflow-y-auto pr-1 space-y-1">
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
  );
};
