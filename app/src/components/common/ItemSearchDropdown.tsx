import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Plus } from 'lucide-react';
import { Item } from '../../types/item';
import { cn } from '../ui/button';
import { HighlightMatch } from '../search/HighlightMatch';
import { scoreSearchMatch } from '../../utils/search-tokenizer';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { computeFixedDropdownCoords, FixedDropdownCoords } from '../../utils/billing-form-math';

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
 * Zero hard item cap — paired with DOM virtualization so 2,500-50,000 items scroll at 60 FPS.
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
  anchorRef?: React.RefObject<HTMLElement | null>;
  rightBoundaryRef?: React.RefObject<HTMLElement | null>;
  allowFlipUp?: boolean;
}

const POPUP_ROW_FLEX = 'flex items-center gap-2 2xl:gap-2.5 px-3';

const ROW_HEIGHT_PX = 52;
const MAX_HEIGHT_PX = 316;

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let cur = el?.parentElement || null;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const oy = style.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight >= cur.clientHeight) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

export const ItemSearchDropdown: React.FC<ItemSearchDropdownProps> = ({
  items,
  query,
  mode,
  onSelectItem,
  onCreateNewItem,
  highlightedIndex = -1,
  onHoverIndex,
  anchorRef,
  rightBoundaryRef,
  allowFlipUp = false,
}) => {
  useActiveCurrencySymbol();
  const markerRef = useRef<HTMLSpanElement>(null);
  const portalElRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<FixedDropdownCoords | null>(null);

  const updateCoords = useCallback(() => {
    const targetEl = anchorRef?.current || markerRef.current?.parentElement;
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    const left = rect.left;
    const targetWidth = rightBoundaryRef?.current
      ? Math.round(rightBoundaryRef.current.getBoundingClientRect().right - left)
      : Math.round(Math.min(Math.max(760, window.innerWidth * 0.56), window.innerWidth - left - 16));
    const desiredWidth = Math.max(640, Math.min(targetWidth, window.innerWidth - left - 8));
    const next = computeFixedDropdownCoords(
      rect,
      { width: window.innerWidth, height: window.innerHeight },
      { desiredWidth, maxHeight: MAX_HEIGHT_PX, footerClearance: 68, allowFlipUp }
    );
    setCoords((prev) =>
      prev &&
      prev.left === next.left &&
      prev.width === next.width &&
      prev.top === next.top &&
      prev.bottom === next.bottom &&
      prev.maxHeight === next.maxHeight
        ? prev
        : next
    );
  }, [anchorRef, rightBoundaryRef, allowFlipUp]);

  // Auto-scroll page down once on open when row is too close to the 60px sticky footer
  // so the dropdown ALWAYS opens cleanly BELOW the active row (never flipping upward over Rows 1-4!).
  // Use double requestAnimationFrame so the parent's expanded paddingBottom has committed to scrollHeight first.
  useLayoutEffect(() => {
    const targetEl = anchorRef?.current || markerRef.current?.parentElement;
    if (targetEl && !allowFlipUp) {
      updateCoords();
      let cancelled = false;
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          if (cancelled) return;
          const el = anchorRef?.current || markerRef.current?.parentElement;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          const deficit = Math.ceil(rect.bottom + 4 + MAX_HEIGHT_PX + 72 - window.innerHeight);
          if (deficit > 0) {
            const scrollEl = findScrollableAncestor(el);
            if (scrollEl) {
              scrollEl.scrollBy({ top: deficit, behavior: 'auto' });
            } else {
              window.scrollBy({ top: deficit, behavior: 'auto' });
            }
          }
          updateCoords();
        });
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }
    updateCoords();
  }, [anchorRef, allowFlipUp, updateCoords]);

  useLayoutEffect(() => {
    updateCoords();
  }, [updateCoords, query]);

  useEffect(() => {
    const onResize = () => updateCoords();
    const onExternalScroll = (ev: Event) => {
      if (portalElRef.current && ev.target instanceof Node && portalElRef.current.contains(ev.target)) return;
      updateCoords();
    };
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onExternalScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onExternalScroll, { capture: true } as EventListenerOptions);
    };
  }, [updateCoords]);

  const hasPagedApi = typeof window !== 'undefined' && typeof window.api?.searchItemsPaged === 'function';
  const pagedQuery = useSeamlessPagedQuery<Item>({
    query,
    pageSize: 50000,
    debounceMs: 90,
    enabled: hasPagedApi,
    cacheScope: 'items',
    cacheKeyPrefix: 'item-dropdown',
    getRowKey: (it) => it.item_id || (it as any).id || it.item_name,
    fetcher: async ({ query: q, offset, limit, callerId }) => {
      const res = await window.api.searchItemsPaged({ query: q, offset, limit, callerId });
      if (res?.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset, superseded: true };
      }
      if (!res?.success) {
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

  useEffect(() => {
    resetScroll();
  }, [query, resetScroll]);

  useEffect(() => {
    if (highlightedIndex >= 0 && highlightedIndex !== prevHighlightRef.current) {
      inputModeRef.current = 'keyboard';
      scrollToIndex(highlightedIndex, 'nearest');
    }
    prevHighlightRef.current = highlightedIndex;
  }, [highlightedIndex, scrollToIndex]);

  const trimmedQuery = query.trim();

  const panel =
    coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={portalElRef}
            data-testid="item-search-dropdown-portal"
            className="fixed z-[9999] bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.14)] overflow-hidden flex flex-col"
            style={{
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              maxHeight: `${coords.maxHeight}px`,
              fontVariantNumeric: 'tabular-nums lining-nums',
            }}
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => {
              inputModeRef.current = 'mouse';
            }}
          >
            {/* Pinned Header Bar (h-42px, + Add Item button replacing count clutter) */}
            <div
              className={cn(
                'shrink-0 h-[42px] bg-[#F8FAFC] dark:bg-slate-800 border-b border-[#E2E8F0] dark:border-slate-700 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#475569] dark:text-slate-300',
                POPUP_ROW_FLEX
              )}
            >
              <div className="flex-1 min-w-[180px] 2xl:min-w-[260px] flex items-center">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onCreateNewItem(trimmedQuery);
                  }}
                  className="inline-flex items-center gap-1 rounded-[6px] border border-[#2563EB] bg-white dark:bg-slate-900 px-2.5 py-1 text-[12px] font-semibold normal-case tracking-normal text-[#2563EB] dark:text-blue-400 hover:bg-[#EFF6FF] dark:hover:bg-blue-950/40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Add Item</span>
                </button>
              </div>
              <div className="w-[70px] 2xl:w-[90px] shrink-0 text-right whitespace-nowrap">MRP</div>
              <div className="w-[78px] 2xl:w-[96px] shrink-0 text-right whitespace-nowrap">Sale Price</div>
              <div className="w-[104px] 2xl:w-[110px] shrink-0 text-right whitespace-nowrap">Purchase Price</div>
              <div className="w-[72px] 2xl:w-[84px] shrink-0 text-right whitespace-nowrap">Stock</div>
              <div className="w-[130px] 2xl:w-[175px] shrink-0 pl-2 truncate whitespace-nowrap">Warehouse Name</div>
            </div>

            {/* Virtualized scroll viewport — strictly opaque surface so lower cards never bleed through */}
            <div
              ref={scrollContainerRef}
              onScroll={onScroll}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain relative bg-white dark:bg-slate-900"
            >
              {filtered.length === 0 ? (
                <div className="px-4 py-7 text-center bg-white dark:bg-slate-900 space-y-2.5">
                  <p className="text-[12.5px] text-[#64748B] dark:text-slate-400">
                    {trimmedQuery
                      ? `No matching items found for "${trimmedQuery}".`
                      : 'No items found in this company catalog.'}
                  </p>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onCreateNewItem(trimmedQuery);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2563EB] bg-[#EFF6FF] dark:bg-blue-950/40 px-3 py-1.5 text-[12px] font-semibold text-[#2563EB] dark:text-blue-300 hover:bg-blue-100/80 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>{trimmedQuery ? `Add Item "${trimmedQuery}"` : 'Add New Item'}</span>
                  </button>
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
                    className="divide-y divide-[#F1F5F9] dark:divide-slate-800"
                  >
                    {visibleItems.map(({ item, index: idx }) => {
                      const isHighlighted = idx === highlightedIndex;
                      const stockQty = Number(item.item_stock_quantity || 0);
                      const isNegativeStock = stockQty < 0;
                      const isZeroStock = Math.abs(stockQty) <= 0.0001;
                      const breakdown = item.warehouse_breakdown || [];
                      const nonZeroBreakdown = breakdown.filter((b) => Math.abs(b.quantity) > 0.0001);
                      const warehouseLabel =
                        nonZeroBreakdown.length > 1
                          ? nonZeroBreakdown.map((b) => `${b.store_name}: ${b.quantity}`).join(' | ')
                          : nonZeroBreakdown.length === 1
                            ? nonZeroBreakdown[0].store_name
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
                      const sym = getActiveCurrencySymbol();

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
                            'w-full text-left transition-colors text-[12px] rounded-none border-l-2 tabular-nums',
                            POPUP_ROW_FLEX,
                            isHighlighted
                              ? 'bg-[#E5E7EB] dark:bg-slate-700/85 border-l-[#2563EB] text-[#0F172A] dark:text-white'
                              : 'bg-white dark:bg-slate-900 border-l-transparent hover:bg-[#F1F5F9] dark:hover:bg-slate-800/80 text-[#0F172A] dark:text-slate-100'
                          )}
                        >
                          {/* 1. Item Name + SKU / HSN Sub-label */}
                          <div className="flex-1 min-w-[180px] 2xl:min-w-[260px] flex items-center gap-2">
                            <Box
                              className={cn(
                                'w-4 h-4 shrink-0',
                                isHighlighted
                                  ? 'text-[#1D4ED8] dark:text-blue-300'
                                  : 'text-[#2563EB]/75 dark:text-blue-400'
                              )}
                            />
                            <div className="min-w-0">
                              <div
                                className="font-semibold truncate leading-tight text-[12.5px] text-[#0F172A] dark:text-slate-100"
                                title={item.item_name}
                              >
                                <HighlightMatch text={item.item_name} query={query} />
                              </div>
                              {(item.item_code || item.item_hsn_sac_code) && (
                                <div className="text-[10.5px] truncate mt-0.5 text-[#64748B] dark:text-slate-400">
                                  {item.item_code ? `SKU: ${item.item_code}` : ''}
                                  {item.item_code && item.item_hsn_sac_code ? ' • ' : ''}
                                  {item.item_hsn_sac_code ? `HSN: ${item.item_hsn_sac_code}` : ''}
                                </div>
                              )}
                            </div>
                          </div>

                          {/* 2. MRP */}
                          <div className="w-[70px] 2xl:w-[90px] shrink-0 text-right text-[12px] text-[#475569] dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {sym}{(item.item_mrp || 0).toFixed(2)}
                          </div>

                          {/* 3. Sale Price */}
                          <div
                            className={cn(
                              'w-[78px] 2xl:w-[96px] shrink-0 text-right text-[12px] font-semibold tabular-nums whitespace-nowrap',
                              mode === 'sale'
                                ? 'text-[#2563EB] dark:text-blue-400'
                                : 'text-[#334155] dark:text-slate-200'
                            )}
                          >
                            {sym}{(item.item_sale_unit_price || 0).toFixed(2)}
                          </div>

                          {/* 4. Purchase Price */}
                          <div
                            className={cn(
                              'w-[104px] 2xl:w-[110px] shrink-0 text-right text-[12px] tabular-nums whitespace-nowrap',
                              mode === 'purchase'
                                ? 'text-[#15803D] dark:text-emerald-400 font-semibold'
                                : 'text-[#475569] dark:text-slate-300'
                            )}
                          >
                            {sym}{(item.item_purchase_unit_price || 0).toFixed(2)}
                          </div>

                          {/* 5. Stock */}
                          <div className="w-[72px] 2xl:w-[84px] shrink-0 text-right whitespace-nowrap tabular-nums">
                            {isNegativeStock ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] bg-[#FEF2F2] text-[#DC2626] dark:bg-rose-950/50 dark:text-rose-300 text-[11px] font-semibold">
                                {stockQty} {item.base_unit_short_name || ''}
                              </span>
                            ) : isZeroStock ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] bg-[#FFFBEB] text-[#D97706] dark:bg-amber-950/50 dark:text-amber-300 text-[11px] font-semibold">
                                {stockQty} {item.base_unit_short_name || ''}
                              </span>
                            ) : (
                              <span className="text-[12px] font-semibold text-[#15803D] dark:text-emerald-400">
                                {stockQty} {item.base_unit_short_name || ''}
                              </span>
                            )}
                          </div>

                          {/* 6. Warehouse Name */}
                          <div
                            className="w-[130px] 2xl:w-[175px] shrink-0 pl-2 text-[11.5px] truncate text-[#64748B] dark:text-slate-400"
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

            {/* Pinned Footer Strip (h-34px) */}
            <div className="shrink-0 h-[34px] px-3 border-t border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/95 flex items-center justify-between gap-3 text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums">
              <span>
                {totalDisplayCount.toLocaleString()} {trimmedQuery ? 'matching items' : 'items'} • Press ↑↓ to navigate, Enter to select
              </span>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <span ref={markerRef} className="hidden" aria-hidden="true" />
      {panel}
    </>
  );
};
