import React, { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export interface VirtualizedListProps<T> {
  items: T[];
  estimateSize?: number;
  overscan?: number;
  className?: string;
  maxHeightClass?: string;
  scrollKey?: string;
  getItemKey?: (item: T, index: number) => string | number;
  renderRow: (item: T, index: number) => React.ReactNode;
}

/**
 * Reusable @tanstack/react-virtual list container preserving data-scroll-key
 * scroll restoration and smooth 60fps rendering on large datasets (1k-100k rows).
 */
export function VirtualizedList<T>({
  items,
  estimateSize = 52,
  overscan = 8,
  className = '',
  maxHeightClass = 'max-h-[65vh]',
  scrollKey,
  getItemKey,
  renderRow,
}: VirtualizedListProps<T>) {
  const parentRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => estimateSize,
    overscan,
    getItemKey: getItemKey ? (idx) => getItemKey(items[idx], idx) : undefined,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  return (
    <div
      ref={parentRef}
      data-scroll-key={scrollKey}
      className={`overflow-y-auto ${maxHeightClass} ${className}`}
    >
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualItems.map((virtualRow) => (
          <div
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={rowVirtualizer.measureElement}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${virtualRow.start}px)`,
            }}
          >
            {renderRow(items[virtualRow.index], virtualRow.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
