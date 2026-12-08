import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, User, Plus, X, ChevronDown, Check } from 'lucide-react';
import { Party } from '../../types/party';
import { useKeyboardListNav } from '../../hooks/useKeyboardListNav';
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

  const selectedParty = useMemo(() => {
    if (!selectedPartyId) return null;
    return parties.find((p) => (p.name_id || (p as any).id) === selectedPartyId) || null;
  }, [parties, selectedPartyId]);

  // Sync query when selected party changes
  useEffect(() => {
    if (selectedParty) {
      setQuery(selectedParty.full_name);
    } else if (!isOpen) {
      setQuery('');
    }
  }, [selectedParty, isOpen]);

  // Handle outside click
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

  const filteredParties = useMemo(() => {
    if (!query.trim()) return parties.slice(0, 30);
    const q = query.toLowerCase();
    return parties
      .filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          (p.phone_number && p.phone_number.includes(q)) ||
          (p.name_gstin_number && p.name_gstin_number.toLowerCase().includes(q))
      )
      .slice(0, 30);
  }, [parties, query]);

  const handleSelect = (party: Party) => {
    onSelectParty(party);
    setQuery(party.full_name);
    setIsOpen(false);
  };

  const {
    highlightedIndex: kbIdx,
    setHighlightedIndex: setKbIdx,
    setRowRef: setKbRowRef,
    handleKeyDown: handleInputKeyDown,
  } = useKeyboardListNav({
    items: filteredParties,
    isOpen,
    initialIndex: 0,
    onSelect: (party) => handleSelect(party),
    onEscape: () => setIsOpen(false),
  });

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
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          {label} {required && <span className="text-rose-500">*</span>}
        </label>
      )}

      <div
        className={`flex items-center border rounded-lg bg-white transition-all shadow-sm ${
          isOpen ? 'border-primary ring-2 ring-primary/20' : 'border-slate-300 hover:border-slate-400'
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
          className="w-full py-2 text-sm text-slate-800 placeholder-slate-400 bg-transparent outline-none font-medium"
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

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-80 flex flex-col animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
            {filteredParties.length === 0 ? (
              <div className="p-4 text-center text-sm text-slate-500">
                <p>No parties found matching "{query}"</p>
                {onAddNewParty && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onAddNewParty();
                    }}
                    className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add "{query}" as New Party
                  </button>
                )}
              </div>
            ) : (
              filteredParties.map((party, pIdx) => {
                const partyId = party.name_id || (party as any).id;
                const isSelected = selectedPartyId === partyId;
                const isKbActive = kbIdx === pIdx;
                const bal = party.amount || 0;

                return (
                  <button
                    key={partyId}
                    ref={setKbRowRef(pIdx)}
                    type="button"
                    onMouseEnter={() => setKbIdx(pIdx)}
                    onClick={() => handleSelect(party)}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between transition-colors ${
                      isKbActive
                        ? 'bg-primary/15 text-primary'
                        : isSelected
                        ? 'bg-primary/5 text-primary hover:bg-slate-50'
                        : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm truncate">{party.full_name}</span>
                        {isSelected && <Check className="w-4 h-4 text-primary shrink-0" />}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 mt-0.5">
                        {party.phone_number && <span>Ph: {party.phone_number}</span>}
                        {party.name_gstin_number && <span>GST: {party.name_gstin_number}</span>}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {bal > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          {getActiveCurrencySymbol()} {bal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ↓
                        </span>
                      ) : bal < 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                          {getActiveCurrencySymbol()} {Math.abs(bal).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ↑
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 font-medium">{getActiveCurrencySymbol()} 0.00</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {onAddNewParty && (
            <div className="p-2 border-t border-slate-100 bg-slate-50">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onAddNewParty();
                }}
                className="w-full py-1.5 px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:text-primary hover:border-primary/50 flex items-center justify-center gap-1.5 transition-all shadow-sm"
              >
                <Plus className="w-3.5 h-3.5 text-primary" /> Add New Party
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
