import React from 'react';
import { Loader2 } from 'lucide-react';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';

export interface VirtualTableBodyProps<T> {
  items: T[];
  rowHeight: number;
  colCount: number;
  containerRef: React.RefObject<HTMLElement | null>;
  overscan?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void | Promise<void>;
  className?: string;
  resetKey?: string | number;
  renderRow: (item: T, index: number) => React.ReactNode;
}

/**
 * Spacer-row HTML <tbody> virtualizer backed by `useVirtualInfiniteList`.
 * Keeps exact table column alignment and sticky <thead> intact while mounting
 * strictly ~20-35 <tr> DOM nodes even on 15,000-100,000+ rows.
 */
export function VirtualTableBody<T>({
  items,
  rowHeight,
  colCount,
  containerRef,
  overscan = 10,
  hasMore = false,
  isLoadingMore = false,
  onLoadMore,
  className = 'divide-y divide-border/60',
  resetKey,
  renderRow,
}: VirtualTableBodyProps<T>) {
  const { visibleItems, totalHeight, offsetY } = useVirtualInfiniteList({
    items,
    rowHeight,
    containerRef,
    overscan,
    hasMore,
    isLoadingMore,
    onLoadMore,
    resetKey,
  });

  const bottomSpacerHeight = Math.max(0, totalHeight - offsetY - visibleItems.length * Math.max(24, rowHeight));

  return (
    <tbody className={className}>
      {offsetY > 0 && (
        <tr aria-hidden="true" style={{ height: `${offsetY}px` }}>
          <td colSpan={colCount} className="p-0 border-0" />
        </tr>
      )}
      {visibleItems.map(({ item, index }) => renderRow(item, index))}
      {bottomSpacerHeight > 0 && (
        <tr aria-hidden="true" style={{ height: `${bottomSpacerHeight}px` }}>
          <td colSpan={colCount} className="p-0 border-0" />
        </tr>
      )}
      {isLoadingMore && (
        <tr aria-live="polite">
          <td colSpan={colCount} className="py-2.5 px-4 text-center text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              Loading more...
            </span>
          </td>
        </tr>
      )}
    </tbody>
  );
}
