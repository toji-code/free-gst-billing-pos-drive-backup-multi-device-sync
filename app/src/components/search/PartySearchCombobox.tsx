import React, { useEffect, useRef, useState } from 'react';
import { Plus, User } from 'lucide-react';
import { HighlightMatch } from './HighlightMatch';
import { SmartSearchInput } from './SmartSearchInput';
import { toTitleCase } from '../../utils/text-format';

const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

export interface SearchPartyOption {
  id: number;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  balance: number;
  type: number;
  matchRank: number;
}

interface PartySearchComboboxProps {
  onSelect: (party: SearchPartyOption) => void;
  onCreateNew?: (query: string) => void;
  placeholder?: string;
  partyType?: number;
  limit?: number;
  autoFocus?: boolean;
  clearOnSelect?: boolean;
  className?: string;
}

export const PartySearchCombobox: React.FC<PartySearchComboboxProps> = ({
  onSelect,
  onCreateNew,
  placeholder = 'Search party by name, phone, or GSTIN...',
  partyType,
  limit = 20,
  autoFocus = false,
  clearOnSelect = false,
  className,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchPartyOption[]>([]);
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
      const res = await window.api.searchParties({ query: q, limit, type: partyType });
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

  const handleSelectParty = (party: SearchPartyOption) => {
    onSelect(party);
    setQuery(clearOnSelect ? '' : toTitleCase(party.name));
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
      if (open && activeIndex < results.length && results[activeIndex]) {
        handleSelectParty(results[activeIndex]);
        return;
      }
      if (onCreateNew && query.trim().length > 0 && activeIndex === results.length) {
        onCreateNew(query.trim());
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
              Recent / Top Parties
            </div>
          )}
          {results.length === 0 && !loading && (
            <div className="px-4 py-6 text-center text-xs text-slate-400">
              {query.trim().length === 0
                ? 'No active parties found yet.'
                : `No parties matching "${query.trim()}"`}
            </div>
          )}

          {results.map((party, idx) => {
            const isActive = idx === activeIndex;
            const bal = Number(party.balance || 0);
            const balColor =
              bal > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : bal < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-400 dark:text-slate-500';

            return (
              <button
                key={party.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelectParty(party)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2.5 text-left transition-colors last:border-b-0 dark:border-slate-800',
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/40'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    <User className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      <HighlightMatch text={toTitleCase(party.name)} query={query} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      {party.phone && (
                        <span className="font-mono">
                          <HighlightMatch text={party.phone} query={query} />
                        </span>
                      )}
                      {party.gstin && (
                        <span className="font-mono uppercase">
                          <HighlightMatch text={party.gstin} query={query} />
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-right tabular-nums">
                  <div className={cn('text-sm font-semibold', balColor)}>
                    ₹{Math.abs(bal).toLocaleString('en-IN')}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {bal > 0 ? 'To Receive' : bal < 0 ? 'To Pay' : 'Settled'}
                  </div>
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
              <span className="truncate">+ Create New Party &ldquo;{query.trim()}&rdquo;</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
