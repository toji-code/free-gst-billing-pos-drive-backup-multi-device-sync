import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc' | null;

export interface SortState<K extends string = string> {
  key: K | null;
  direction: SortDirection;
}

/**
 * 3-State Column Sort Hook:
 * Default -> Normal (unsorted)
 * 1st Click -> Ascending (low to high)
 * 2nd Click -> Descending (high to low)
 * 3rd Click -> Normal (unsorted)
 */
export function useTableSort<T, K extends string = string>(
  items: T[],
  accessors: Record<K, (item: T) => string | number>
) {
  const [sortState, setSortState] = useState<SortState<K>>({ key: null, direction: null });

  const toggleSort = (key: K) => {
    setSortState((prev) => {
      if (prev.key !== key) {
        return { key, direction: 'asc' };
      }
      if (prev.direction === 'asc') {
        return { key, direction: 'desc' };
      }
      return { key: null, direction: null };
    });
  };

  const resetSort = () => setSortState({ key: null, direction: null });

  const sortedItems = useMemo(() => {
    if (!sortState.key || !sortState.direction) {
      return items;
    }
    const getter = accessors[sortState.key];
    if (!getter) return items;

    const copy = [...items];
    const dir = sortState.direction === 'asc' ? 1 : -1;

    copy.sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);

      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * dir;
      }
      const sa = String(va ?? '').toLowerCase();
      const sb = String(vb ?? '').toLowerCase();
      return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });

    return copy;
  }, [items, sortState, accessors]);

  return { sortState, setSortState, toggleSort, resetSort, sortedItems };
}

interface SortableThProps<K extends string = string> {
  label: string;
  sortKey: K;
  sortState: SortState<K>;
  onSort: (key: K) => void;
  align?: 'left' | 'right' | 'center';
  className?: string;
}

export function SortableTh<K extends string = string>({
  label,
  sortKey,
  sortState,
  onSort,
  align = 'left',
  className = '',
}: SortableThProps<K>) {
  const isActive = sortState.key === sortKey;
  const dir = isActive ? sortState.direction : null;

  const justifyClass =
    align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';
  const textAlignClass =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';

  return (
    <th
      onClick={() => onSort(sortKey)}
      title="Click to sort (Ascending -> Descending -> Normal)"
      className={`py-3 px-4 select-none cursor-pointer group hover:bg-secondary/80 transition-colors ${textAlignClass} ${className}`}
    >
      <div className={`inline-flex items-center gap-1 ${justifyClass}`}>
        <span className={isActive ? 'text-primary font-bold' : ''}>{label}</span>
        {dir === 'asc' ? (
          <ArrowUp className="w-3 h-3 text-primary shrink-0" />
        ) : dir === 'desc' ? (
          <ArrowDown className="w-3 h-3 text-primary shrink-0" />
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-30 group-hover:opacity-75 transition-opacity shrink-0" />
        )}
      </div>
    </th>
  );
}
