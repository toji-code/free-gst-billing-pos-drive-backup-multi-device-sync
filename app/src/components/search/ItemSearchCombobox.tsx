import React, { useEffect, useRef, useState } from 'react';
import { Package, Plus } from 'lucide-react';
import { HighlightMatch } from './HighlightMatch';
import { SmartSearchInput } from './SmartSearchInput';
import { toTitleCase } from '../../utils/text-format';

const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

export interface SearchItemOption {
  id: number;
  name: string;
  code: string;
  hsn: string;
  mrp: number;
  salePrice: number;
  purchasePrice: number;
  stockQty: number;
  unit: string;
  taxRate: number;
  matchRank: number;
}

interface ItemSearchComboboxProps {
  onSelect: (item: SearchItemOption) => void;
  onCreateNew?: (query: string) => void;
  placeholder?: string;
  inStockOnly?: boolean;
  priceMode?: 'sale' | 'purchase';
  limit?: number;
  autoFocus?: boolean;
  clearOnSelect?: boolean;
  className?: string;
}

export const ItemSearchCombobox: React.FC<ItemSearchComboboxProps> = ({
  onSelect,
  onCreateNew,
  placeholder = 'Search item by name, code, barcode, or HSN...',
  inStockOnly = false,
  priceMode = 'sale',
  limit = 20,
  autoFocus = false,
  clearOnSelect = true,
  className,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchItemOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const runSearch = async (q: string) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const res = await window.api.searchItems({ query: q, limit, inStockOnly });
      if (reqId !== reqIdRef.current) return;
      if (res?.success) {
        setResults(res.results || []);
        setActiveIndex(0);
      } else {
        setResults([]);
      }
    } catch {
      if (reqId === reqIdRef.current) setResults([]);
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  };

  const handleSelectItem = (item: SearchItemOption) => {
    onSelect(item);
    if (clearOnSelect) {
      setQuery('');
      setResults([]);
    }
    setOpen(false);
  };

  const totalOptions = results.length + (onCreateNew && query.trim().length > 0 ? 1 : 0);

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        void runSearch(query);
        return;
      }
      setActiveIndex((prev) => (totalOptions > 0 ? (prev + 1) % totalOptions : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return;
      setActiveIndex((prev) => (totalOptions > 0 ? (prev - 1 + totalOptions) % totalOptions : 0));
    } else if (e.key === 'Escape') {
      setOpen(false);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const trimmed = query.trim();
      // Exact barcode/code match auto-adds immediately (POS scanner UX)
      const exactCodeMatch = results.find(
        (r) => r.code && trimmed && r.code.toLowerCase() === trimmed.toLowerCase()
      );
      if (exactCodeMatch) {
        handleSelectItem(exactCodeMatch);
        return;
      }
      if (open && activeIndex < results.length && results[activeIndex]) {
        handleSelectItem(results[activeIndex]);
        return;
      }
      if (onCreateNew && trimmed.length > 0 && activeIndex === results.length) {
        onCreateNew(trimmed);
        setOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <SmartSearchInput
        value={query}
        onChange={(val) => {
          setQuery(val);
          setOpen(true);
        }}
        onDebouncedChange={(val) => {
          if (open || val.trim().length > 0) void runSearch(val);
        }}
        debounceMs={80}
        loading={loading}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          if (results.length === 0) void runSearch(query);
        }}
        onKeyDown={handleKeyDown}
      />

      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
          {query.trim().length === 0 && results.length > 0 && (
            <div className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
              Recent / Top Items
            </div>
          )}
          {results.length === 0 && !loading && (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              {query.trim().length === 0
                ? 'No active items found yet.'
                : `No items matching "${query.trim()}"`}
            </div>
          )}

          {results.map((item, idx) => {
            const isActive = idx === activeIndex;
            const displayPrice = priceMode === 'purchase' ? item.purchasePrice : item.salePrice;
            const stockTone =
              item.stockQty < 0
                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                : item.stockQty === 0
                ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';

            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelectItem(item)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2.5 text-left transition-colors last:border-b-0 dark:border-slate-800',
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    <Package className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      <HighlightMatch text={toTitleCase(item.name)} query={query} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.code && (
                        <span className="font-mono">
                          Code: <HighlightMatch text={item.code} query={query} />
                        </span>
                      )}
                      {item.hsn && (
                        <span className="font-mono">
                          HSN: <HighlightMatch text={item.hsn} query={query} />
                        </span>
                      )}
                      {item.taxRate > 0 && <span>GST {item.taxRate}%</span>}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <div className="flex items-center gap-2 tabular-nums">
                    {item.mrp > 0 && item.mrp !== displayPrice && (
                      <span className="text-[11px] text-slate-400 line-through">
                        ₹{item.mrp.toLocaleString('en-IN')}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      ₹{Number(displayPrice || 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium tabular-nums',
                      stockTone
                    )}
                  >
                    {item.stockQty} {item.unit || 'PCS'}
                  </span>
                </div>
              </button>
            );
          })}

          {onCreateNew && query.trim().length > 0 && (
            <button
              type="button"
              onMouseEnter={() => setActiveIndex(results.length)}
              onClick={() => {
                onCreateNew(query.trim());
                setOpen(false);
              }}
              className={cn(
                'flex w-full items-center gap-2 border-t border-slate-200 px-3 py-2.5 text-left text-sm font-medium text-blue-600 transition-colors dark:border-slate-700 dark:text-blue-400',
                activeIndex === results.length
                  ? 'bg-blue-50 dark:bg-blue-950/40'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
              )}
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="truncate">+ Create New Item &ldquo;{query.trim()}&rdquo;</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
