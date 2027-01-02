import React, { useState, useRef, useEffect, useMemo } from 'react';
import { User, Plus, X, ChevronDown, Check } from 'lucide-react';
import { Party } from '../../types/party';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { invalidateSeamlessSearchCache, useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface PartySearchSelectProps {
  parties: Party[];
  selectedPartyId: number | null;
  onSelectParty: (party: Party | null) => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
  onAddNewParty?: () => void;
  className?: string;
}

const PARTY_ROW_HEIGHT_PX = 56;

export const PartySearchSelect: React.FC<PartySearchSelectProps> = ({
  parties,
  selectedPartyId,
  onSelectParty,
  label = 'Party / Customer Name',
  placeholder = 'Search by name, phone or GSTIN...',
  required = false,
  onAddNewParty,
  className = '',
}) => {
  useActiveCurrencySymbol();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputModeRef = useRef<'keyboard' | 'mouse'>('keyboard');

  const selectedParty = useMemo(() => {
    if (!selectedPartyId) return null;
    return parties.find((p) => (p.name_id || (p as any).id) === selectedPartyId) || null;
  }, [parties, selectedPartyId]);

  useEffect(() => {
    if (selectedParty) {
      setQuery(selectedParty.full_name);
    } else if (!isOpen) {
      setQuery('');
    }
  }, [selectedParty, isOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        if (selectedParty) {
          setQuery(selectedParty.full_name);
        } else {
          setQuery('');
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [selectedParty]);

  // Zero hard 30-party cap — off-thread Read-Worker paged query + exclude expense heads (name_type = 4)
  const hasPagedApi = typeof window !== 'undefined' && typeof window.api?.searchPartiesPaged === 'function';
  const pagedParties = useSeamlessPagedQuery<Party>({
    query,
    pageSize: 80,
    debounceMs: 90,
    enabled: isOpen && hasPagedApi,
    cacheScope: 'parties',
    cacheKeyPrefix: 'party-select',
    getRowKey: (p) => p.name_id || (p as any).id || p.full_name,
    fetcher: async ({ query: q, offset, limit }) => {
      const res = await window.api.searchPartiesPaged({ query: q, offset, limit });
      if (!res?.success || res.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset };
      }
      const mapped = (res.items || []).map((r) => {
        const localHit = parties.find((p) => (p.name_id || (p as any).id) === r.id);
        if (localHit) return localHit;
        return {
          name_id: r.id,
          id: r.id,
          full_name: r.name,
          phone_number: r.phone,
          email: r.email,
          name_gstin_number: r.gstin,
          amount: r.balance,
          name_type: r.type,
        } as unknown as Party;
      });
      return {
        items: mapped,
        totalCount: res.totalCount,
        hasMore: res.hasMore,
        nextOffset: res.nextOffset,
      };
    },
  });

  const localFilteredParties = useMemo(() => {
    const active = parties.filter((p) => (p.name_type ?? 1) !== 4);
    const trimmed = query.trim();
    if (!trimmed) return active;
    const q = trimmed.toLowerCase();
    return active.filter(
      (p) =>
        p.full_name.toLowerCase().includes(q) ||
        (p.phone_number && p.phone_number.includes(q)) ||
        (p.name_gstin_number && p.name_gstin_number.toLowerCase().includes(q))
    );
  }, [parties, query]);
  const filteredParties =
    hasPagedApi && pagedParties.items.length > 0 ? pagedParties.items : localFilteredParties;
  const totalPartiesCount =
    hasPagedApi && pagedParties.totalCount > 0 ? pagedParties.totalCount : filteredParties.length;

  const handleSelect = (party: Party) => {
    onSelectParty(party);
    setQuery(party.full_name);
    setIsOpen(false);
  };

  const {
    highlightedIndex: kbIdx,
    setHighlightedIndex: setKbIdx,
    handleKeyDown: handleInputKeyDown,
  } = useKeyboardListNav({
    items: filteredParties,
    isOpen,
    initialIndex: 0,
    onSelect: (party) => handleSelect(party),
    onEscape: () => setIsOpen(false),
  });

  const { visibleItems, totalHeight, offsetY, onScroll, scrollToIndex, resetScroll } =
    useVirtualInfiniteList({
      items: filteredParties,
      rowHeight: PARTY_ROW_HEIGHT_PX,
      containerRef: scrollContainerRef,
      overscan: 8,
      hasMore: hasPagedApi && pagedParties.hasMore,
      isLoadingMore: pagedParties.isLoadingMore,
      onLoadMore: pagedParties.loadNextPage,
      activeIndex: kbIdx,
    });

  useEffect(() => {
    resetScroll();
  }, [query, isOpen, resetScroll]);

  useEffect(() => {
    if (isOpen && kbIdx >= 0) {
      inputModeRef.current = 'keyboard';
      scrollToIndex(kbIdx, 'nearest');
    }
  }, [isOpen, kbIdx, scrollToIndex]);

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelectParty(null);
    setQuery('');
    setIsOpen(false);
    inputRef.current?.focus();
  };

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}

      <div
        className={`flex items-center border rounded-lg bg-white dark:bg-slate-900 transition-all shadow-sm ${
          isOpen ? 'border-primary ring-2 ring-primary/20' : 'border-slate-300 dark:border-slate-700 hover:border-slate-400'
        }`}
      >
        <div className="pl-3 pr-2 text-slate-400">
          <User className="w-4 h-4" />
        </div>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(e) => {
            if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              setIsOpen(true);
            }
            handleInputKeyDown(e);
          }}
          placeholder={placeholder}
          className="w-full py-2 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 bg-transparent outline-none font-medium"
        />

        {selectedParty ? (
          <button
            type="button"
            onClick={handleClear}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 mr-1"
            title="Clear selection"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 mr-1"
          >
            <ChevronDown className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Virtualized Dropdown Menu */}
      {isOpen && (
        <div
          className="absolute z-50 left-0 min-w-[340px] max-w-[460px] w-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden max-h-80 flex flex-col"
          onMouseMove={() => {
            inputModeRef.current = 'mouse';
          }}
        >
          {/* Sticky Header + Quick Add */}
          <div className="shrink-0 px-3.5 py-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300">
            <span>Parties ({totalPartiesCount.toLocaleString()})</span>
            <span>Balance</span>
          </div>

          <div
            ref={scrollContainerRef}
            onScroll={onScroll}
            className="overflow-y-auto overscroll-contain flex-1 min-h-0 relative"
          >
            {filteredParties.length === 0 ? (
              <div className="p-4 text-center text-sm text-slate-500">
                <p>No parties found matching &quot;{query}&quot;</p>
                {onAddNewParty && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onAddNewParty();
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add &quot;{query}&quot; as New Party
                  </button>
                )}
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
                  className="divide-y divide-slate-100 dark:divide-slate-800"
                >
                  {visibleItems.map(({ item: party, index: pIdx }) => {
                    const partyId = party.name_id || (party as any).id;
                    const isSelected = selectedPartyId === partyId;
                    const isKbActive = kbIdx === pIdx;
                    const bal = party.amount || 0;

                    return (
                      <button
                        key={partyId}
                        type="button"
                        style={{ height: `${PARTY_ROW_HEIGHT_PX}px` }}
                        onMouseEnter={() => {
                          if (inputModeRef.current === 'mouse') {
                            setKbIdx(pIdx);
                          }
                        }}
                        onClick={() => handleSelect(party)}
                        className={`w-full px-3.5 text-left flex items-center justify-between transition-colors ${
                          isKbActive
                            ? 'bg-indigo-600 text-white'
                            : isSelected
                            ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-200 hover:bg-slate-50'
                            : 'text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="min-w-0 pr-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="font-semibold text-xs truncate"
                              title={party.full_name}
                            >
                              {party.full_name}
                            </span>
                            {isSelected && (
                              <Check
                                className={`w-3.5 h-3.5 shrink-0 ${isKbActive ? 'text-white' : 'text-indigo-600'}`}
                              />
                            )}
                          </div>
                          <div
                            className={`flex items-center gap-3 text-[10px] mt-0.5 truncate ${
                              isKbActive ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {party.phone_number && <span>Ph: {party.phone_number}</span>}
                            {party.name_gstin_number && <span>GST: {party.name_gstin_number}</span>}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          {bal > 0 ? (
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                isKbActive
                                  ? 'bg-emerald-500/30 text-emerald-100 border border-emerald-300/40'
                                  : 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                              }`}
                            >
                              {getActiveCurrencySymbol()} {bal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ↓
                            </span>
                          ) : bal < 0 ? (
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                isKbActive
                                  ? 'bg-rose-500/30 text-rose-100 border border-rose-300/40'
                                  : 'text-rose-700 bg-rose-50 border border-rose-200'
                              }`}
                            >
                              {getActiveCurrencySymbol()} {Math.abs(bal).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ↑
                            </span>
                          ) : (
                            <span className={`text-[11px] font-medium tabular-nums ${isKbActive ? 'text-indigo-100' : 'text-slate-400'}`}>
                              {getActiveCurrencySymbol()} 0.00
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {onAddNewParty && (
            <div className="shrink-0 p-2 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  invalidateSeamlessSearchCache('parties');
                  setIsOpen(false);
                  onAddNewParty();
                }}
                className="w-full py-1.5 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-indigo-600 hover:border-indigo-400 flex items-center justify-center gap-1.5 transition-all shadow-sm"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600" /> Add New Party
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
