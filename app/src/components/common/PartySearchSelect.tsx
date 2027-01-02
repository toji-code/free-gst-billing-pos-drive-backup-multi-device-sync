import React, { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { User, Plus, X, ChevronDown, Check } from 'lucide-react';
import { Party } from '../../types/party';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { invalidateSeamlessSearchCache, useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { computeFixedDropdownCoords, FixedDropdownCoords } from '../../utils/billing-form-math';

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

const PARTY_ROW_HEIGHT_PX = 54;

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
  const [coords, setCoords] = useState<FixedDropdownCoords | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputModeRef = useRef<'keyboard' | 'mouse'>('keyboard');

  const selectedParty = useMemo(() => {
    if (!selectedPartyId) return null;
    return parties.find((p) => (p.name_id || (p as any).id) === selectedPartyId) || null;
  }, [parties, selectedPartyId]);

  const updateCoords = useCallback(() => {
    if (!wrapperRef.current) return;
    const rect = wrapperRef.current.getBoundingClientRect();
    const targetWidth = Math.min(
      Math.max(540, Math.round(rect.width * 1.9)),
      640,
      window.innerWidth - rect.left - 12
    );
    const next = computeFixedDropdownCoords(
      rect,
      { width: window.innerWidth, height: window.innerHeight },
      { desiredWidth: targetWidth, maxHeight: 436, footerClearance: 68 }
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
  }, []);

  useLayoutEffect(() => {
    if (isOpen) updateCoords();
  }, [isOpen, updateCoords]);

  useEffect(() => {
    if (selectedParty) {
      setQuery(selectedParty.full_name);
    } else if (!isOpen) {
      setQuery('');
    }
  }, [selectedParty, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setIsOpen(false);
        setQuery(selectedParty ? selectedParty.full_name : '');
      }
    };
    const onResize = () => updateCoords();
    const onExternalScroll = (ev: Event) => {
      if (menuRef.current && ev.target instanceof Node && menuRef.current.contains(ev.target)) return;
      updateCoords();
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('scroll', onExternalScroll, { capture: true, passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onExternalScroll, { capture: true } as EventListenerOptions);
    };
  }, [isOpen, selectedParty, updateCoords]);

  // Zero hard party cap — off-thread Read-Worker paged query + exclude expense heads (name_type = 4)
  const hasPagedApi = typeof window !== 'undefined' && typeof window.api?.searchPartiesPaged === 'function';
  const pagedParties = useSeamlessPagedQuery<Party>({
    query,
    pageSize: 50000,
    debounceMs: 90,
    enabled: isOpen && hasPagedApi,
    cacheScope: 'parties',
    cacheKeyPrefix: 'party-select',
    getRowKey: (p) => p.name_id || (p as any).id || p.full_name,
    fetcher: async ({ query: q, offset, limit, callerId }) => {
      const res = await window.api.searchPartiesPaged({ query: q, offset, limit, callerId });
      if (res?.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset, superseded: true };
      }
      if (!res?.success) {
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
        <label className="block text-[11px] font-medium text-[#64748B] dark:text-slate-400 mb-1">
          {label} {required && <span className="text-[#DC2626]">*</span>}
        </label>
      )}

      <div
        className={`flex items-center border rounded-[7px] bg-white dark:bg-slate-900 transition-all focus-within:border-[#3B82F6] focus-within:ring-2 focus-within:ring-[#3B82F6]/15 ${
          isOpen
            ? 'border-[#3B82F6] ring-2 ring-[#3B82F6]/15'
            : 'border-[#CBD5E1] dark:border-slate-700 hover:border-slate-400'
        }`}
      >
        <div className="pl-2.5 pr-1.5 text-[#94A3B8]">
          <User className="w-3.5 h-3.5" />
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
          className="billing-bare-input w-full py-1.5 text-[13px] text-[#0F172A] dark:text-slate-100 placeholder-[#94A3B8] bg-transparent border-0 outline-none shadow-none ring-0 focus:border-0 focus:outline-none focus:ring-0 focus:shadow-none focus-visible:outline-none focus-visible:ring-0 font-medium"
          style={{ outline: 'none', boxShadow: 'none' }}
        />

        {selectedParty ? (
          <button
            type="button"
            onClick={handleClear}
            className="p-1 text-[#94A3B8] hover:text-[#DC2626] rounded hover:bg-[#F1F5F9] dark:hover:bg-slate-800 mr-1"
            title="Clear selection"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="p-1 text-[#94A3B8] hover:text-[#0F172A] rounded hover:bg-[#F1F5F9] dark:hover:bg-slate-800 mr-1"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Portal-mounted Opaque Virtualized Dropdown Menu — Soft Grey #E5E7EB Active Highlight */}
      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            data-testid="party-search-dropdown-portal"
            className="fixed z-[9999] bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.14)] overflow-hidden flex flex-col"
            style={{
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              maxHeight: `${coords.maxHeight}px`,
            }}
            onMouseMove={() => {
              inputModeRef.current = 'mouse';
            }}
          >
            {/* Pinned Header + Quick Add Party */}
            <div className="shrink-0 h-[42px] px-3 border-b border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 flex items-center justify-between gap-2">
              {onAddNewParty ? (
                <button
                  type="button"
                  onClick={() => {
                    invalidateSeamlessSearchCache('parties');
                    setIsOpen(false);
                    onAddNewParty();
                  }}
                  className="inline-flex items-center gap-1 rounded-[6px] border border-[#2563EB] bg-white dark:bg-slate-900 px-2.5 py-1 text-[12px] font-semibold text-[#2563EB] dark:text-blue-400 hover:bg-[#EFF6FF] dark:hover:bg-blue-950/40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>Add Party</span>
                </button>
              ) : (
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#475569] dark:text-slate-300">
                  Party Name
                </span>
              )}
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#475569] dark:text-slate-300">
                Balance
              </span>
            </div>

            <div
              ref={scrollContainerRef}
              onScroll={onScroll}
              className="overflow-y-auto overscroll-contain flex-1 min-h-0 max-h-[360px] relative bg-white dark:bg-slate-900"
            >
              {filteredParties.length === 0 ? (
                <div className="p-5 text-center text-[12.5px] text-[#64748B] dark:text-slate-400 bg-white dark:bg-slate-900">
                  <p>No parties found matching &quot;{query}&quot;</p>
                  {onAddNewParty && (
                    <button
                      type="button"
                      onClick={() => {
                        invalidateSeamlessSearchCache('parties');
                        setIsOpen(false);
                        onAddNewParty();
                      }}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-[7px] border border-[#2563EB] bg-[#EFF6FF] px-3 py-1.5 text-[12px] font-semibold text-[#2563EB] hover:bg-blue-100/80 transition-colors"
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
                    className="divide-y divide-[#F1F5F9] dark:divide-slate-800"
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
                          className={`w-full px-3 text-left flex items-center justify-between transition-colors border-l-2 ${
                            isKbActive
                              ? 'bg-[#E5E7EB] dark:bg-slate-700/85 border-l-[#2563EB] text-[#0F172A] dark:text-white'
                              : isSelected
                                ? 'bg-[#EFF6FF]/60 dark:bg-blue-950/30 border-l-[#2563EB]/60 text-[#0F172A] dark:text-blue-100 hover:bg-[#F1F5F9]'
                                : 'bg-white dark:bg-slate-900 border-l-transparent text-[#0F172A] dark:text-slate-100 hover:bg-[#F1F5F9] dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex-1 min-w-0 pr-3">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="font-semibold text-[13px] truncate text-[#0F172A] dark:text-slate-100"
                                title={party.full_name}
                              >
                                {party.full_name}
                              </span>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 shrink-0 text-[#2563EB]" />
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] mt-0.5 truncate text-[#64748B] dark:text-slate-400">
                              {[party.phone_number, party.name_state, party.name_gstin_number]
                                .filter(Boolean)
                                .join(' • ')}
                            </div>
                          </div>

                          <div className="text-right shrink-0 tabular-nums">
                            {bal > 0 ? (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-[5px] text-[#15803D] bg-[#ECFDF5] dark:bg-emerald-950/40 dark:text-emerald-300 border border-[#BBF7D0] dark:border-emerald-800 tabular-nums">
                                {getActiveCurrencySymbol()}{bal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ↓
                              </span>
                            ) : bal < 0 ? (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-[5px] text-[#DC2626] bg-[#FEF2F2] dark:bg-rose-950/40 dark:text-rose-300 border border-[#FECACA] dark:border-rose-800 tabular-nums">
                                {getActiveCurrencySymbol()}{Math.abs(bal).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ↑
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium tabular-nums text-[#64748B] dark:text-slate-400">
                                {getActiveCurrencySymbol()}0.00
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

            <div className="shrink-0 h-[34px] px-3 border-t border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/95 flex items-center justify-between text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums">
              <span>
                {totalPartiesCount.toLocaleString()} {query.trim() ? 'matching parties' : 'parties'} • Press ↑↓ to navigate, Enter to select
              </span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
