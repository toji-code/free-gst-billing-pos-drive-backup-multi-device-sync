import React, { useEffect, useMemo, useRef } from 'react';
import { Package, Plus } from 'lucide-react';
import { Item } from '../../types/item';
import { cn } from '../ui/button';
import { HighlightMatch } from '../search/HighlightMatch';
import { scoreSearchMatch } from '../../utils/search-tokenizer';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';

/**
 * 0ms Barcode-Scanner Enter bypass: resolves an exact case-insensitive `item_code` / barcode match
 * immediately without waiting for any search debounce.
 */
export function findExactBarcodeMatch(items: Item[], query: string): Item | null {
  const q = (query || '').trim().toLowerCase();
  if (!q) return null;
  for (const it of items) {
    if (it.item_is_active === 0) continue;
    if (it.item_code && it.item_code.trim().toLowerCase() === q) {
      return it;
    }
  }
  return null;
}

/**
 * Immediate un-debounced barcode-scanner Enter resolver:
 * 1) Checks loaded items in 0ms via findExactBarcodeMatch()
 * 2) Falls back to un-debounced Read-Worker window.api.searchItemsPaged() if typed faster than debounce
 */
export async function resolveBarcodeEnter(
  items: Item[],
  query: string,
  onSelectItem: (item: Item) => void
): Promise<boolean> {
  const local = findExactBarcodeMatch(items, query);
  if (local) {
    onSelectItem(local);
    return true;
  }
  const q = (query || '').trim();
  if (q.length >= 3 && typeof window !== 'undefined' && typeof window.api?.searchItemsPaged === 'function') {
    const res = await window.api.searchItemsPaged({ query: q, limit: 5, offset: 0 });
    if (res?.success && Array.isArray(res.items)) {
      const mapped = res.items.map((r) => ({
        item_id: r.id,
        id: r.id,
        item_name: r.name,
        item_code: r.code,
        item_hsn_sac_code: r.hsn,
        item_mrp: r.mrp,
        item_sale_unit_price: r.salePrice,
        item_purchase_unit_price: r.purchasePrice,
        item_stock_quantity: r.stockQty,
        base_unit_short_name: r.unit,
        tax_rate: r.taxRate,
        item_is_active: 1,
      })) as unknown as Item[];
      const remote = findExactBarcodeMatch(mapped, q);
      if (remote) {
        onSelectItem(remote);
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns ALL active matching items ranked by exact code/barcode -> prefix -> multi-token -> substring.
 * Zero hard 40-item cap — paired with DOM virtualization so 2,500-50,000 items scroll at 60 FPS.
 */
export function filterItemsForDropdown(items: Item[], query: string): Item[] {
  const q = (query || '').trim();
  const active = items.filter((it) => it.item_is_active !== 0);
  if (!q) return active;

  const scored: Array<{ item: Item; score: number }> = [];
  for (const it of active) {
    const s = scoreSearchMatch(
      {
        name: it.item_name || '',
        code: it.item_code || '',
        hsn: it.item_hsn_sac_code || '',
        category: it.category_name || '',
        extra: it.godown_name || '',
      },
      q
    );
    if (s > 0) scored.push({ item: it, score: s });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.item.item_name.localeCompare(b.item.item_name))
    .map((s) => s.item);
}

interface ItemSearchDropdownProps {
  items: Item[];
  query: string;
  mode: 'sale' | 'purchase';
  onSelectItem: (item: Item) => void;
  onCreateNewItem: (prefillName: string) => void;
  highlightedIndex?: number;
  onHoverIndex?: (index: number) => void;
}

const POPUP_GRID_COLS =
  'grid-cols-[minmax(0,3.5fr)_minmax(72px,0.9fr)_minmax(90px,1.05fr)_minmax(108px,1.2fr)_minmax(86px,1fr)_minmax(140px,1.75fr)]';

const ROW_HEIGHT_PX = 52;

export const ItemSearchDropdown: React.FC<ItemSearchDropdownProps> = ({
  items,
  query,
  mode,
  onSelectItem,
  onCreateNewItem,
  highlightedIndex = -1,
  onHoverIndex,
}) => {
  useActiveCurrencySymbol();
  const hasPagedApi = typeof window !== 'undefined' && typeof window.api?.searchItemsPaged === 'function';
  const pagedQuery = useSeamlessPagedQuery<Item>({
    query,
    pageSize: 80,
    debounceMs: 90,
    enabled: hasPagedApi,
    cacheScope: 'items',
    cacheKeyPrefix: 'item-dropdown',
    getRowKey: (it) => it.item_id || (it as any).id || it.item_name,
    fetcher: async ({ query: q, offset, limit }) => {
      const res = await window.api.searchItemsPaged({ query: q, offset, limit });
      if (!res?.success || res.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset };
      }
      const mapped = (res.items || []).map((r) => {
        const localHit = items.find((it) => (it.item_id || (it as any).id) === r.id);
        if (localHit) return localHit;
        return {
          item_id: r.id,
          id: r.id,
          item_name: r.name,
          item_code: r.code,
          item_hsn_sac_code: r.hsn,
          item_mrp: r.mrp,
          item_sale_unit_price: r.salePrice,
          item_purchase_unit_price: r.purchasePrice,
          item_stock_quantity: r.stockQty,
          base_unit_short_name: r.unit,
          tax_rate: r.taxRate,
          item_is_active: 1,
        } as unknown as Item;
      });
      return {
        items: mapped,
        totalCount: res.totalCount,
        hasMore: res.hasMore,
        nextOffset: res.nextOffset,
      };
    },
  });

  const localFiltered = useMemo(() => filterItemsForDropdown(items, query), [items, query]);
  const filtered = hasPagedApi && pagedQuery.items.length > 0 ? pagedQuery.items : localFiltered;
  const totalDisplayCount =
    hasPagedApi && pagedQuery.totalCount > 0 ? pagedQuery.totalCount : filtered.length;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputModeRef = useRef<'keyboard' | 'mouse'>('keyboard');
  const prevHighlightRef = useRef(highlightedIndex);

  const { visibleItems, totalHeight, offsetY, onScroll, scrollToIndex, resetScroll } =
    useVirtualInfiniteList({
      items: filtered,
      rowHeight: ROW_HEIGHT_PX,
      containerRef: scrollContainerRef,
      overscan: 8,
      hasMore: hasPagedApi && pagedQuery.hasMore,
      isLoadingMore: pagedQuery.isLoadingMore,
      onLoadMore: pagedQuery.loadNextPage,
      activeIndex: highlightedIndex,
    });

  // Reset scroll to top on new query
  useEffect(() => {
    resetScroll();
  }, [query, resetScroll]);

  // Smooth keyboard scrolling without stationary mouse stealing focus
  useEffect(() => {
    if (highlightedIndex >= 0 && highlightedIndex !== prevHighlightRef.current) {
      inputModeRef.current = 'keyboard';
      scrollToIndex(highlightedIndex, 'nearest');
    }
    prevHighlightRef.current = highlightedIndex;
  }, [highlightedIndex, scrollToIndex]);

  const trimmedQuery = query.trim();

  return (
    <div
      className="absolute left-0 top-full mt-1 z-50 w-[950px] xl:w-[1025px] max-w-[94vw] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md shadow-2xl overflow-hidden flex flex-col max-h-[380px]"
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => {
        inputModeRef.current = 'mouse';
      }}
    >
      {/* Non-scrolling pinned header bar (prevents top-row clipping) */}
      <div
        className={cn(
          'shrink-0 grid gap-3 px-4 py-2.5 bg-slate-100 dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 items-center',
          POPUP_GRID_COLS
        )}
      >
        <div>
          Item Name ({totalDisplayCount.toLocaleString()})
          {trimmedQuery ? ` matching "${trimmedQuery}"` : ''}
        </div>
        <div className="text-right">MRP</div>
        <div className="text-right">Sale Price</div>
        <div className="text-right">Purchase Price</div>
        <div className="text-right">Stock</div>
        <div className="pl-3">Warehouse Name</div>
      </div>

      {/* Virtualized scroll viewport (constant ~15-22 DOM nodes regardless of catalog size) */}
      <div
        ref={scrollContainerRef}
        onScroll={onScroll}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative bg-white dark:bg-slate-900"
      >
        {filtered.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching items found.
          </div>
        ) : (
          <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
            <div
              style={{
                transform: `translateY(${offsetY}px)`,
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
              }}
              className="divide-y divide-slate-200/80 dark:divide-slate-800"
            >
              {visibleItems.map(({ item, index: idx }) => {
                const isHighlighted = idx === highlightedIndex;
                const breakdown = item.warehouse_breakdown || [];
                const nonZeroBreakdown = breakdown.filter((b) => Math.abs(b.quantity) > 0.0001);
                const warehouseLabel =
                  nonZeroBreakdown.length > 1
                    ? nonZeroBreakdown.map((b) => `${b.store_name}: ${b.quantity}`).join(' | ')
                    : nonZeroBreakdown.length === 1
                    ? `${nonZeroBreakdown[0].store_name} (${nonZeroBreakdown[0].quantity})`
                    : item.godown_name || item.item_location || 'Main Warehouse';
                const warehouseTooltip =
                  breakdown.length > 0
                    ? breakdown
                        .map(
                          (b) =>
                            `${b.store_name}: ${b.quantity} ${item.base_unit_short_name || ''}${
                              b.rack_bin_location ? ` [${b.rack_bin_location}]` : ''
                            }`
                        )
                        .join('\n')
                    : warehouseLabel;

                return (
                  <button
                    key={item.item_id || item.id}
                    type="button"
                    style={{ height: `${ROW_HEIGHT_PX}px` }}
                    onMouseEnter={() => {
                      if (inputModeRef.current === 'mouse') {
                        onHoverIndex?.(idx);
                      }
                    }}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelectItem(item);
                    }}
                    className={cn(
                      'w-full grid gap-3 px-4 text-left items-center transition-colors text-xs rounded-none',
                      POPUP_GRID_COLS,
                      isHighlighted
                        ? 'bg-indigo-600 text-white'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                    )}
                  >
                    {/* 1. Item Name */}
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Package
                        className={cn(
                          'w-4 h-4 shrink-0',
                          isHighlighted ? 'text-white' : 'text-indigo-500'
                        )}
                      />
                      <div className="min-w-0">
                        <div
                          className={cn(
                            'font-semibold truncate leading-tight text-xs',
                            isHighlighted ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                          )}
                          title={item.item_name}
                        >
                          <HighlightMatch text={item.item_name} query={query} />
                        </div>
                        {(item.item_code || item.item_hsn_sac_code) && (
                          <div
                            className={cn(
                              'text-[10px] font-mono truncate mt-0.5',
                              isHighlighted ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                            )}
                          >
                            {item.item_code ? `SKU: ${item.item_code}` : ''}
                            {item.item_code && item.item_hsn_sac_code ? ' • ' : ''}
                            {item.item_hsn_sac_code ? `HSN: ${item.item_hsn_sac_code}` : ''}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 2. MRP */}
                    <div
                      className={cn(
                        'text-right font-mono text-xs tabular-nums',
                        isHighlighted ? 'text-indigo-100' : 'text-slate-600 dark:text-slate-300'
                      )}
                    >
                      {getActiveCurrencySymbol()}{(item.item_mrp || 0).toFixed(2)}
                    </div>

                    {/* 3. Sale Price */}
                    <div
                      className={cn(
                        'text-right font-mono font-bold text-xs tabular-nums',
                        isHighlighted
                          ? 'text-white'
                          : mode === 'sale'
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-slate-700 dark:text-slate-200'
                      )}
                    >
                      {getActiveCurrencySymbol()}{(item.item_sale_unit_price || 0).toFixed(2)}
                    </div>

                    {/* 4. Purchase Price */}
                    <div
                      className={cn(
                        'text-right font-mono text-xs tabular-nums',
                        isHighlighted
                          ? 'text-indigo-50 font-semibold'
                          : mode === 'purchase'
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-slate-600 dark:text-slate-300'
                      )}
                    >
                      {getActiveCurrencySymbol()}{(item.item_purchase_unit_price || 0).toFixed(2)}
                    </div>

                    {/* 5. Stock */}
                    <div
                      className={cn(
                        'text-right font-mono font-semibold text-xs whitespace-nowrap tabular-nums',
                        isHighlighted
                          ? item.item_stock_quantity > 0
                            ? 'text-emerald-200'
                            : 'text-rose-200'
                          : item.item_stock_quantity > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                      )}
                    >
                      {item.item_stock_quantity} {item.base_unit_short_name || ''}
                    </div>

                    {/* 6. Warehouse Name */}
                    <div
                      className={cn(
                        'pl-3 text-xs truncate',
                        isHighlighted ? 'text-indigo-100' : 'text-slate-600 dark:text-slate-300'
                      )}
                      title={warehouseTooltip}
                    >
                      {warehouseLabel}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Pinned compact footer (no bottom fade obscuring rows) */}
      <div className="shrink-0 px-4 py-2 border-t border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/90 flex items-center justify-between gap-3">
        <span className="text-[10px] text-slate-500 dark:text-slate-400">
          Use ↑ / ↓ arrows to browse all {totalDisplayCount.toLocaleString()} items • Enter to select
        </span>
        {trimmedQuery && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onCreateNewItem(trimmedQuery);
            }}
            className="text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 text-xs font-semibold flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New Item &quot;{trimmedQuery}&quot;</span>
          </button>
        )}
      </div>
    </div>
  );
};
