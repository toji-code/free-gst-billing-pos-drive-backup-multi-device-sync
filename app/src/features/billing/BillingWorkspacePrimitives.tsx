import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  Building2,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  CreditCard,
  Eye,
  FileText,
  HelpCircle,
  Image as ImageIcon,
  Loader2,
  Mail,
  MessageSquare,
  Paperclip,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Save,
  Settings2,
  Share2,
  Smartphone,
  Truck,
  X,
} from 'lucide-react';
import { Party } from '../../types/party';
import { BankAccount } from '../../types/banking';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { ModernSelect } from '../../components/common/ModernSelect';
import { HighlightMatch } from '../../components/search/HighlightMatch';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { formatAmountInMeta } from '../../utils/currency';
import {
  computeFixedDropdownCoords,
  computeSplitLeftCardWidthPx,
  evaluateQuickCalculatorExpression,
  FixedDropdownCoords,
  formatFileSizeCompact,
  PaymentModePillKey,
  resolveActivePaymentPillKey,
  resolvePaymentModePillId,
} from '../../utils/billing-form-math';

/**
 * Locks Row 1 (Customer/Supplier + Invoice/Bill Details) and Row 3
 * (Payments & Attachments + Invoice/Bill Summary) to the exact pixel X
 * where Price/Unit ends and DISCOUNT begins.
 */
export function useDiscountAxisSplit(
  tableCardRef: React.RefObject<HTMLElement | null>,
  priceColHeaderRef: React.RefObject<HTMLElement | null>,
  deps: ReadonlyArray<unknown> = []
): number | null {
  const [leftCardPx, setLeftCardPx] = useState<number | null>(null);
  const depsKey = deps.map((d) => String(d ?? '')).join('|');

  useLayoutEffect(() => {
    const measure = () => {
      const cardEl = tableCardRef.current;
      const priceEl = priceColHeaderRef.current;
      if (!cardEl || !priceEl) return;
      const cardRect = cardEl.getBoundingClientRect();
      const priceRect = priceEl.getBoundingClientRect();
      const next = computeSplitLeftCardWidthPx(cardRect.left, cardRect.width, priceRect.right, 12);
      setLeftCardPx((prev) => (prev === next ? prev : next));
    };

    measure();
    const rafId = typeof window !== 'undefined' ? window.requestAnimationFrame(measure) : 0;

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && tableCardRef.current) {
      ro = new ResizeObserver(measure);
      ro.observe(tableCardRef.current);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (ro) ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [tableCardRef, priceColHeaderRef, depsKey]);

  return leftCardPx;
}

export const BILLING_FONT_STYLE: React.CSSProperties = {
  fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
};

export const TABULAR_NUMS_STYLE: React.CSSProperties = {
  fontVariantNumeric: 'tabular-nums lining-nums',
};

export interface BillingAttachmentItem {
  id: string;
  name: string;
  type: string;
  size: number;
  dataUrl?: string;
  persisted?: boolean;
}

export interface BillingTabDescriptor {
  id: string;
  title: string;
}

export interface BillingColumnVisibility {
  hsn: boolean;
  batch: boolean;
  expiry: boolean;
  serial: boolean;
  warehouse?: boolean;
}

export interface BillingDisplayMeta {
  symbol: string;
  decimals: number;
  locale: string;
}

/* =========================================================================
   1. Compact Top Window Tab Bar (h-42px, #EEF2F6)
   ========================================================================= */
interface BillingTabBarProps {
  tabs: BillingTabDescriptor[];
  activeTabId: string;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string, e: React.MouseEvent) => void;
  onAddTab: () => void;
  onToggleCalculator: () => void;
  onCloseWindow: () => void;
}

export const BillingTabBar: React.FC<BillingTabBarProps> = ({
  tabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onAddTab,
  onToggleCalculator,
  onCloseWindow,
}) => {
  return (
    <div className="h-[42px] bg-[#EEF2F6] dark:bg-slate-900 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between px-4 shrink-0 sticky top-0 z-40 overflow-hidden">
      <div className="flex items-center gap-1.5 h-full min-w-0 flex-1 overflow-hidden">
        <div className="flex items-end gap-1.5 overflow-x-auto overflow-y-hidden h-full pt-1.5 min-w-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                onClick={() => onSelectTab(tab.id)}
                title={tab.title}
                className={`group flex items-center gap-2 h-[35px] px-3.5 rounded-t-[8px] text-[13px] font-semibold cursor-pointer transition-colors shrink-0 border-x border-t ${
                  isActive
                    ? 'bg-white dark:bg-slate-950 border-[#E2E8F0] dark:border-slate-800 text-[#2563EB] dark:text-blue-400 relative -mb-px pb-px'
                    : 'bg-transparent border-transparent text-[#64748B] dark:text-slate-400 hover:bg-white/60 dark:hover:bg-slate-800/60 hover:text-[#0F172A] dark:hover:text-slate-200'
                }`}
              >
                <span className="truncate max-w-[200px]">{tab.title}</span>
                <button
                  type="button"
                  onClick={(e) => onCloseTab(tab.id, e)}
                  aria-label={`Close ${tab.title}`}
                  className="p-0.5 rounded hover:bg-[#E2E8F0] dark:hover:bg-slate-700 text-[#94A3B8] hover:text-[#DC2626] transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onAddTab}
          title="Open new bill tab"
          aria-label="Open new bill tab"
          className="w-7 h-7 self-center ml-1 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
        </button>
      </div>

      <div className="flex items-center gap-1 shrink-0 pl-2">
        <button
          type="button"
          onClick={onToggleCalculator}
          title="Quick Calculator"
          aria-label="Quick Calculator"
          className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-white/80 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
        >
          <Calculator className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onCloseWindow}
          title="Close (Ctrl+W or double Esc)"
          aria-label="Close form"
          className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] dark:hover:bg-rose-950/40 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

/* =========================================================================
   2. Compact Mode Bar (h-48px, white, zero SaaS marketing clutter)
   ========================================================================= */
interface BillingModeBarProps {
  heading: string;
  isRightModeActive: boolean;
  leftModeLabel?: string;
  rightModeLabel?: string;
  onToggleMode: (isRight: boolean) => void;
  extraLeftSlot?: React.ReactNode;
  columnVisibility: BillingColumnVisibility;
  onChangeColumnVisibility: (next: BillingColumnVisibility) => void;
  showWarehouseOption?: boolean;
}

export const BillingModeBar: React.FC<BillingModeBarProps> = ({
  heading,
  isRightModeActive,
  leftModeLabel = 'Credit',
  rightModeLabel = 'Cash',
  onToggleMode,
  extraLeftSlot,
  columnVisibility,
  onChangeColumnVisibility,
  showWarehouseOption = false,
}) => {
  const [showColMenu, setShowColMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const colMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showColMenu) return;
    const onDown = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setShowColMenu(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showColMenu]);

  return (
    <div className="h-[48px] px-5 py-2 bg-white dark:bg-slate-950 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-4 min-w-0">
        <h1 className="text-[20px] leading-none font-bold text-[#0F172A] dark:text-white tracking-[-0.01em] whitespace-nowrap">
          {heading}
        </h1>

        <span className="h-5 w-px bg-[#CBD5E1] dark:bg-slate-700 shrink-0" />

        <div className="flex items-center gap-2.5 text-[13px]">
          <button
            type="button"
            onClick={() => onToggleMode(false)}
            className={`font-semibold transition-colors ${
              !isRightModeActive
                ? 'text-[#2563EB] dark:text-blue-400'
                : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            {leftModeLabel}
          </button>

          <ToggleSwitch
            checked={isRightModeActive}
            onChange={onToggleMode}
            size="sm"
            activeColor="blue"
            showLabel={false}
            ariaLabel={`Switch between ${leftModeLabel} and ${rightModeLabel}`}
          />

          <button
            type="button"
            onClick={() => onToggleMode(true)}
            className={`font-semibold transition-colors ${
              isRightModeActive
                ? 'text-[#0F172A] dark:text-white'
                : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            {rightModeLabel}
          </button>
        </div>

        {extraLeftSlot && <div className="ml-2 shrink-0">{extraLeftSlot}</div>}
      </div>

      {/* Subtle optional utilities only (column gear + hover shortcut tooltip) */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div ref={colMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setShowColMenu((v) => !v)}
            title="Show/hide optional columns"
            aria-label="Toggle optional columns"
            className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
          >
            <Settings2 className="w-4 h-4" />
          </button>

          {showColMenu && (
            <div className="absolute right-0 top-full mt-1.5 w-48 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.12)] p-2 z-50 space-y-1 text-[12.5px]">
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                Optional Columns
              </div>
              {[
                { key: 'hsn', label: 'HSN / SAC' },
                ...(showWarehouseOption ? [{ key: 'warehouse', label: 'Godown / Row' }] : []),
                { key: 'batch', label: 'Batch No.' },
                { key: 'expiry', label: 'Expiry Date' },
                { key: 'serial', label: 'Serial / IMEI' },
              ].map((opt) => {
                const k = opt.key as keyof BillingColumnVisibility;
                const checked = Boolean(columnVisibility[k]);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() =>
                      onChangeColumnVisibility({ ...columnVisibility, [k]: !checked })
                    }
                    className="w-full px-2 py-1.5 rounded-[6px] flex items-center justify-between hover:bg-[#F1F5F9] dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-100"
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`w-4 h-4 rounded flex items-center justify-center border ${
                        checked
                          ? 'bg-[#2563EB] border-[#2563EB] text-white'
                          : 'border-[#CBD5E1] bg-white dark:bg-slate-900'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          className="relative"
          onMouseEnter={() => setShowShortcuts(true)}
          onMouseLeave={() => setShowShortcuts(false)}
        >
          <button
            type="button"
            onFocus={() => setShowShortcuts(true)}
            onBlur={() => setShowShortcuts(false)}
            aria-label="Keyboard shortcuts"
            className="w-8 h-8 rounded-[7px] flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
          >
            <HelpCircle className="w-4 h-4" />
          </button>

          {showShortcuts && (
            <div className="absolute right-0 top-full mt-1.5 w-56 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.12)] p-3 z-50 text-[12px] text-[#334155] dark:text-slate-200 space-y-1.5">
              <div className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B] pb-1 border-b border-[#E2E8F0] dark:border-slate-800">
                Keyboard Shortcuts
              </div>
              {[
                ['F2', 'Search Party'],
                ['F4', 'Focus Item Row'],
                ['F8', `Focus ${rightModeLabel === 'Paid' ? 'Paid' : 'Received'}`],
                ['Ctrl+S', 'Save Bill'],
                ['Ctrl+P', 'Save & Print'],
                ['Ctrl+W', 'Close Form'],
              ].map(([k, desc]) => (
                <div key={k} className="flex items-center justify-between gap-2">
                  <span className="text-[#64748B] dark:text-slate-400">{desc}</span>
                  <kbd className="px-1.5 py-0.5 rounded bg-[#F1F5F9] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 text-[10.5px] font-semibold text-[#0F172A] dark:text-slate-200">
                    {k}
                  </kbd>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* =========================================================================
   3. Opaque Soft-Grey Virtualized Party Dropdown Popover
   ========================================================================= */
interface BillingPartyDropdownProps {
  parties: Party[];
  query: string;
  highlightedIndex: number;
  selectedPartyId: number | null;
  currencySymbol: string;
  currencyLocale: string;
  onHoverIndex: (idx: number) => void;
  onSelectParty: (party: Party) => void;
  onAddParty: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}

const PARTY_DROPDOWN_ROW_PX = 52;

export const BillingPartyDropdown: React.FC<BillingPartyDropdownProps> = ({
  parties,
  query,
  highlightedIndex,
  selectedPartyId,
  currencySymbol,
  currencyLocale,
  onHoverIndex,
  onSelectParty,
  onAddParty,
  anchorRef,
}) => {
  const markerRef = useRef<HTMLSpanElement>(null);
  const portalElRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<FixedDropdownCoords | null>(null);

  const updateCoords = useCallback(() => {
    const el = anchorRef?.current || markerRef.current?.parentElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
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
  }, [anchorRef]);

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

  const hasPagedApi = typeof window !== 'undefined' && typeof window.api?.searchPartiesPaged === 'function';
  const pagedParties = useSeamlessPagedQuery<Party>({
    query,
    pageSize: 50000,
    debounceMs: 80,
    enabled: hasPagedApi,
    cacheScope: 'parties',
    cacheKeyPrefix: 'billing-party-dropdown',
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

  const localFiltered = useMemo(() => {
    const active = parties.filter((p) => (p.name_type ?? 1) !== 4);
    const q = query.trim().toLowerCase();
    if (!q) return active;
    return active.filter(
      (p) =>
        p.full_name.toLowerCase().includes(q) ||
        (p.phone_number && p.phone_number.includes(q)) ||
        (p.name_gstin_number && p.name_gstin_number.toLowerCase().includes(q)) ||
        (p.address && p.address.toLowerCase().includes(q))
    );
  }, [parties, query]);

  const rows = hasPagedApi && pagedParties.items.length > 0 ? pagedParties.items : localFiltered;
  const totalCount =
    hasPagedApi && pagedParties.totalCount > 0 ? pagedParties.totalCount : rows.length;

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputModeRef = useRef<'keyboard' | 'mouse'>('keyboard');

  const { visibleItems, totalHeight, offsetY, onScroll, scrollToIndex, resetScroll } =
    useVirtualInfiniteList({
      items: rows,
      rowHeight: PARTY_DROPDOWN_ROW_PX,
      containerRef: scrollRef,
      overscan: 8,
      hasMore: hasPagedApi && pagedParties.hasMore,
      isLoadingMore: pagedParties.isLoadingMore,
      onLoadMore: pagedParties.loadNextPage,
      activeIndex: highlightedIndex,
    });

  useEffect(() => {
    resetScroll();
  }, [query, resetScroll]);

  useEffect(() => {
    if (highlightedIndex >= 0) {
      inputModeRef.current = 'keyboard';
      scrollToIndex(highlightedIndex, 'nearest');
    }
  }, [highlightedIndex, scrollToIndex]);

  const panel =
    coords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={portalElRef}
            data-testid="billing-party-dropdown-portal"
            className="fixed z-[9999] bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.14)] overflow-hidden flex flex-col"
            style={{
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              top: coords.top !== undefined ? `${coords.top}px` : undefined,
              bottom: coords.bottom !== undefined ? `${coords.bottom}px` : undefined,
              maxHeight: `${coords.maxHeight}px`,
            }}
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => {
              inputModeRef.current = 'mouse';
            }}
          >
            <div className="shrink-0 h-[42px] px-3 bg-[#F8FAFC] dark:bg-slate-800 border-b border-[#E2E8F0] dark:border-slate-700 flex items-center justify-between gap-2">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onAddParty();
                }}
                className="inline-flex items-center gap-1 rounded-[6px] border border-[#2563EB] bg-white dark:bg-slate-900 px-2.5 py-1 text-[12px] font-semibold text-[#2563EB] dark:text-blue-400 hover:bg-[#EFF6FF] dark:hover:bg-blue-950/40 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Add Party</span>
              </button>
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#475569] dark:text-slate-300">
                Balance
              </span>
            </div>

            <div
              ref={scrollRef}
              onScroll={onScroll}
              className="flex-1 min-h-0 max-h-[360px] overflow-y-auto overscroll-contain relative bg-white dark:bg-slate-900"
            >
              {rows.length === 0 ? (
                <div className="px-4 py-6 text-center text-[12.5px] text-[#64748B] bg-white dark:bg-slate-900 space-y-2">
                  <p>No matching party found.</p>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onAddParty();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#2563EB] bg-[#EFF6FF] px-3 py-1.5 text-[12px] font-semibold text-[#2563EB]"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add New Party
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
                    {visibleItems.map(({ item: party, index: pIdx }) => {
                      const pid = party.name_id || (party as any).id;
                      const bal = Number(party.amount || 0);
                      const isHighlighted = pIdx === highlightedIndex;
                      const isSelected = pid === selectedPartyId;
                      return (
                        <button
                          key={pid}
                          type="button"
                          style={{ height: `${PARTY_DROPDOWN_ROW_PX}px` }}
                          onMouseEnter={() => {
                            if (inputModeRef.current === 'mouse') onHoverIndex(pIdx);
                          }}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            onSelectParty(party);
                          }}
                          className={`w-full px-3 flex items-center justify-between gap-2 text-left border-l-2 transition-colors ${
                            isHighlighted
                              ? 'bg-[#E5E7EB] dark:bg-slate-700/85 border-l-[#2563EB] text-[#0F172A] dark:text-white'
                              : isSelected
                                ? 'bg-[#EFF6FF]/60 dark:bg-blue-950/30 border-l-[#2563EB]/60 text-[#0F172A] dark:text-blue-100'
                                : 'bg-white dark:bg-slate-900 border-l-transparent hover:bg-[#F1F5F9] dark:hover:bg-slate-800 text-[#0F172A] dark:text-slate-100'
                          }`}
                        >
                          <div className="flex-1 min-w-0 pr-3">
                            <div className="text-[13px] font-semibold truncate text-[#0F172A] dark:text-slate-100">
                              <HighlightMatch text={party.full_name} query={query} />
                            </div>
                            <div className="text-[11px] text-[#64748B] dark:text-slate-400 truncate mt-0.5">
                              {party.phone_number ? <HighlightMatch text={party.phone_number} query={query} /> : null}
                              {party.phone_number && (party.name_state || party.name_gstin_number) ? ' • ' : ''}
                              {party.name_state ? <span>{party.name_state}</span> : null}
                              {party.name_state && party.name_gstin_number ? ' • ' : ''}
                              {party.name_gstin_number ? <HighlightMatch text={party.name_gstin_number} query={query} /> : null}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums text-[11.5px] font-semibold" style={TABULAR_NUMS_STYLE}>
                            {bal > 0 ? (
                              <span className="text-[#15803D] dark:text-emerald-400">
                                {currencySymbol}{bal.toLocaleString(currencyLocale, { minimumFractionDigits: 2 })} ↓
                              </span>
                            ) : bal < 0 ? (
                              <span className="text-[#DC2626] dark:text-rose-400">
                                {currencySymbol}{Math.abs(bal).toLocaleString(currencyLocale, { minimumFractionDigits: 2 })} ↑
                              </span>
                            ) : (
                              <span className="text-[#64748B] font-medium">
                                {currencySymbol}0.00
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

            <div className="shrink-0 h-[34px] px-3 border-t border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/95 flex items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums">
              <span>{totalCount.toLocaleString()} {query.trim() ? 'matching parties' : 'parties'} • Press ↑↓ to navigate, Enter to select</span>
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

/* =========================================================================
   4. Payments & Attachments Card (col-span-7, vertically compact)
   ========================================================================= */
interface BillingPaymentAttachmentsCardProps {
  paymentTypeId: number;
  paymentTypes: Array<{ payment_type_id: number; payment_type_name: string }>;
  onSelectPaymentType: (paymentTypeId: number) => void;
  bankAccountId: number | null;
  bankAccounts: BankAccount[];
  onSelectBankAccount: (accountId: number | null) => void;
  attachments: BillingAttachmentItem[];
  onAddAttachmentClick: () => void;
  onRemoveAttachment: (id: string) => void;
  onPreviewAttachment: (att: BillingAttachmentItem) => void;
  terms: string;
  onChangeTerms: (value: string) => void;
  notes: string;
  onChangeNotes: (value: string) => void;
  showNotesEditor: boolean;
  onToggleNotesEditor: () => void;
  attachmentInputRef: React.RefObject<HTMLInputElement | null>;
  onFilesSelected: (e: React.ChangeEvent<HTMLInputElement>) => void;
  attachmentError?: string | null;
  extraFooterSlot?: React.ReactNode;
}

const MODE_PILLS: Array<{ key: PaymentModePillKey; label: string; Icon: React.FC<{ className?: string }> }> = [
  { key: 'cash', label: 'Cash', Icon: Banknote },
  { key: 'upi', label: 'UPI / QR', Icon: QrCode },
  { key: 'bank', label: 'Bank Transfer', Icon: Building2 },
  { key: 'card', label: 'Card', Icon: CreditCard },
];

export const BillingPaymentAttachmentsCard: React.FC<BillingPaymentAttachmentsCardProps> = ({
  paymentTypeId,
  paymentTypes,
  onSelectPaymentType,
  bankAccountId,
  bankAccounts,
  onSelectBankAccount,
  attachments,
  onAddAttachmentClick,
  onRemoveAttachment,
  onPreviewAttachment,
  terms,
  onChangeTerms,
  notes,
  onChangeNotes,
  showNotesEditor,
  onToggleNotesEditor,
  attachmentInputRef,
  onFilesSelected,
  attachmentError,
  extraFooterSlot,
}) => {
  const activePill = resolveActivePaymentPillKey(paymentTypeId, paymentTypes);
  const nonCashBankAccounts = useMemo(
    () =>
      bankAccounts.filter(
        (acc) => acc.account_id > 1 && acc.is_active !== 0 && String(acc.account_type).toUpperCase() !== 'CASH'
      ),
    [bankAccounts]
  );

  const showBankSelector = activePill !== 'cash' && activePill !== null && nonCashBankAccounts.length > 0;

  return (
    <div className="h-full bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 shrink-0">
        <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">
          Payments &amp; Attachments
        </h2>
      </div>

      {/* Hidden unified file input for images / PDFs / documents */}
      <input
        ref={attachmentInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,image/*"
        multiple
        onChange={onFilesSelected}
        className="hidden"
      />

      <div className="flex-1 flex flex-col justify-between gap-3">
        {/* Section 1: Payment Mode Segmented Pills (+ optional Bank selector) */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-h-[38px]">
          <span className="w-[136px] shrink-0 text-[12px] font-medium text-[#64748B] dark:text-slate-400">
            Payment Mode
          </span>
          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
            {MODE_PILLS.map(({ key, label, Icon }) => {
              const isActive = activePill === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    const id = resolvePaymentModePillId(key, paymentTypes);
                    onSelectPaymentType(id);
                    if (key === 'cash') {
                      onSelectBankAccount(1);
                    } else if (nonCashBankAccounts.length > 0 && (!bankAccountId || bankAccountId <= 1)) {
                      const defAcc = nonCashBankAccounts.find((a) => a.is_default === 1) || nonCashBankAccounts[0];
                      if (defAcc) onSelectBankAccount(defAcc.account_id);
                    }
                  }}
                  className={`h-[34px] px-3 rounded-[7px] border text-[12.5px] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    isActive
                      ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-blue-950/45 text-[#2563EB] dark:text-blue-300 font-semibold'
                      : 'border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#334155] dark:text-slate-300 font-medium hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}

            {showBankSelector && (
              <ModernSelect
                value={bankAccountId && bankAccountId > 1 ? bankAccountId : nonCashBankAccounts[0].account_id}
                onChange={(e) => onSelectBankAccount(Number(e.target.value) || null)}
                aria-label="Settlement bank account"
                className="h-[34px] min-w-[165px] max-w-[240px] rounded-[7px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-[12px] font-medium text-[#0F172A] dark:text-slate-100"
              >
                {nonCashBankAccounts.map((acc) => (
                  <option key={acc.account_id} value={acc.account_id}>
                    {acc.account_display_name || acc.account_name}
                  </option>
                ))}
              </ModernSelect>
            )}
          </div>
        </div>

        {/* Section 2: Attachments / Files (dashed dropzone strip + attached chips) */}
        <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 border-t border-[#F1F5F9] dark:border-slate-800/80 pt-3">
          <span className="w-[136px] shrink-0 sm:pt-2 text-[12px] font-medium text-[#64748B] dark:text-slate-400">
            Attachments / Files
          </span>
          <div className="flex-1 min-w-0 space-y-2">
            <button
              type="button"
              onClick={onAddAttachmentClick}
              className="w-full border border-dashed border-[#CBD5E1] dark:border-slate-700 bg-[#F8FAFC]/70 dark:bg-slate-800/40 hover:border-[#2563EB] hover:bg-[#EFF6FF]/40 dark:hover:bg-blue-950/20 rounded-[8px] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
            >
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#334155] dark:text-slate-200">
                <Plus className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Add E-Way Bill, PO, or images</span>
              </span>
              <span className="text-[11px] text-[#94A3B8] dark:text-slate-400">
                PDF, JPG, PNG • Max 10 MB
              </span>
            </button>

            {attachmentError && (
              <p className="text-[11.5px] text-[#DC2626] font-medium">{attachmentError}</p>
            )}

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att) => {
                  const isImg = att.type.startsWith('image');
                  const isPdf = att.type.includes('pdf') || att.name.toLowerCase().endsWith('.pdf');
                  return (
                    <div
                      key={att.id}
                      className="group inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800/70 max-w-[230px]"
                    >
                      <span
                        className={`w-7 h-7 rounded-[6px] flex items-center justify-center shrink-0 text-[9px] font-bold ${
                          isPdf
                            ? 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
                            : isImg
                              ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]'
                              : 'bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]'
                        }`}
                      >
                        {isPdf ? 'PDF' : isImg ? <ImageIcon className="w-3.5 h-3.5" /> : <Paperclip className="w-3.5 h-3.5" />}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPreviewAttachment(att)}
                        className="min-w-0 text-left hover:underline"
                        title={`Preview ${att.name}`}
                      >
                        <div className="text-[12px] font-semibold text-[#0F172A] dark:text-slate-100 truncate max-w-[125px]">
                          {att.name}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10.5px] text-[#64748B] tabular-nums">
                          <span>{formatFileSizeCompact(att.size)}</span>
                          {att.persisted === false && (
                            <span className="px-1 py-0.2 rounded bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] text-[9.5px] font-semibold leading-tight">
                              Unsaved
                            </span>
                          )}
                        </div>
                      </button>
                      {att.dataUrl && (
                        <button
                          type="button"
                          onClick={() => onPreviewAttachment(att)}
                          aria-label={`Preview ${att.name}`}
                          className="p-0.5 text-[#94A3B8] hover:text-[#2563EB] transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveAttachment(att.id)}
                        aria-label={`Remove ${att.name}`}
                        className="p-0.5 text-[#94A3B8] hover:text-[#DC2626] transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Section 3: Terms & Conditions (natural 3-line height, zero empty void!) */}
        <div className="flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 border-t border-[#F1F5F9] dark:border-slate-800/80 pt-3">
          <label className="w-[136px] shrink-0 sm:pt-2 text-[12px] font-medium text-[#64748B] dark:text-slate-400">
            Terms &amp; Conditions
          </label>
          <textarea
            rows={3}
            value={terms}
            onChange={(e) => onChangeTerms(e.target.value)}
            placeholder="Enter invoice terms & conditions..."
            className="flex-1 min-w-0 w-full h-[88px] rounded-[8px] border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC]/70 dark:bg-slate-800/50 px-3 py-2 text-[12.5px] leading-relaxed text-[#0F172A] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#3B82F6] focus:bg-white dark:focus:bg-slate-900 resize-none"
          />
        </div>

        {/* Section 4: Notes / Remarks (always subtly visible at card bottom, bound to txn_notes) */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 border-t border-[#F1F5F9] dark:border-slate-800/80 pt-3">
          <label className="w-[136px] shrink-0 text-[12px] font-medium text-[#64748B] dark:text-slate-400">
            Notes / Remarks
          </label>
          <div className="flex-1 min-w-0 space-y-2">
            <input
              type="text"
              value={notes}
              onChange={(e) => onChangeNotes(e.target.value)}
              placeholder="Optional bill remark, vehicle/PO note, or delivery ref..."
              className="w-full min-h-[40px] px-3 py-2 rounded-[8px] border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC]/70 dark:bg-slate-800/50 text-[12.5px] text-[#0F172A] dark:text-slate-100 placeholder:text-[#94A3B8] outline-none focus:border-[#3B82F6] focus:bg-white dark:focus:bg-slate-900"
            />
            {extraFooterSlot}
          </div>
        </div>
      </div>
    </div>
  );
};

/* =========================================================================
   5. Invoice / Bill Summary & Settlement Card (col-span-5, NEVER clipped!)
   ========================================================================= */
interface BillingSummaryCardProps {
  title: string;
  subtotalTaxable: number;
  isInterState: boolean;
  isUtgst?: boolean;
  totalCgst: number;
  totalSgst: number;
  totalIgst: number;
  totalCess: number;
  totalTax: number;
  uniformTaxRate: number | null;
  additionalChargesTotal?: number;
  billDiscountAmount?: number;
  autoRoundOff: boolean;
  roundOffAmount: number;
  onToggleRoundOff: (enabled: boolean) => void;
  grandTotal: number;
  settlementLabel: 'Received' | 'Paid';
  isMarkedAsPaid: boolean;
  onToggleMarkedAsPaid: (checked: boolean) => void;
  enteredAmountText: string;
  onChangeEnteredAmount: (raw: string) => void;
  settlementInputRef?: React.RefObject<HTMLInputElement | null>;
  changeToReturn: number;
  balanceDue: number;
  settlementStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
  displayMeta: BillingDisplayMeta;
  isForeignCurrency?: boolean;
  baseMeta?: BillingDisplayMeta;
  exchangeRate?: number;
}

export const BillingSummaryCard: React.FC<BillingSummaryCardProps> = ({
  title,
  subtotalTaxable,
  isInterState,
  isUtgst = false,
  totalCgst,
  totalSgst,
  totalIgst,
  totalCess,
  totalTax,
  uniformTaxRate,
  additionalChargesTotal = 0,
  billDiscountAmount = 0,
  autoRoundOff,
  roundOffAmount,
  onToggleRoundOff,
  grandTotal,
  settlementLabel,
  isMarkedAsPaid,
  onToggleMarkedAsPaid,
  enteredAmountText,
  onChangeEnteredAmount,
  settlementInputRef,
  changeToReturn,
  balanceDue,
  settlementStatus,
  displayMeta,
  isForeignCurrency = false,
  baseMeta,
  exchangeRate = 1,
}) => {
  const halfRateLabel =
    uniformTaxRate !== null && uniformTaxRate > 0 ? ` (${+(uniformTaxRate / 2).toFixed(2)}%)` : '';
  const fullRateLabel =
    uniformTaxRate !== null && uniformTaxRate > 0 ? ` (${+uniformTaxRate.toFixed(2)}%)` : '';

  const isSettled = balanceDue <= 0.009;
  const isPartial = !isSettled && settlementStatus === 'PARTIAL';

  return (
    <div
      className="h-full min-w-0 bg-white dark:bg-slate-900 rounded-[10px] border border-[#E2E8F0] dark:border-slate-800 p-4 flex flex-col gap-2.5"
      style={TABULAR_NUMS_STYLE}
    >
      <h2 className="text-[14px] font-semibold text-[#0F172A] dark:text-white">{title}</h2>

      {/* Tax & Subtotal Rows */}
      <div className="space-y-1.5 text-[13px] tabular-nums">
        <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
          <span>Subtotal (Taxable)</span>
          <span className="font-medium text-[#0F172A] dark:text-slate-100">
            {formatAmountInMeta(subtotalTaxable, displayMeta)}
          </span>
        </div>

        {isInterState ? (
          <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
            <span>IGST{fullRateLabel}</span>
            <span className="font-medium text-[#0F172A] dark:text-slate-100">
              {formatAmountInMeta(totalIgst, displayMeta)}
            </span>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
              <span>CGST{halfRateLabel}</span>
              <span className="font-medium text-[#0F172A] dark:text-slate-100">
                {formatAmountInMeta(totalCgst, displayMeta)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
              <span>{isUtgst ? 'UTGST' : 'SGST'}{halfRateLabel}</span>
              <span className="font-medium text-[#0F172A] dark:text-slate-100">
                {formatAmountInMeta(totalSgst, displayMeta)}
              </span>
            </div>
          </>
        )}

        {totalCess > 0 && (
          <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
            <span>Cess</span>
            <span className="font-medium text-[#0F172A] dark:text-slate-100">
              {formatAmountInMeta(totalCess, displayMeta)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
          <span>Tax Total{fullRateLabel}</span>
          <span className="font-medium text-[#0F172A] dark:text-slate-100">
            {formatAmountInMeta(totalTax, displayMeta)}
          </span>
        </div>

        {additionalChargesTotal > 0 && (
          <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
            <span>Additional Charges</span>
            <span className="font-medium text-[#0F172A] dark:text-slate-100">
              +{formatAmountInMeta(additionalChargesTotal, displayMeta)}
            </span>
          </div>
        )}

        {billDiscountAmount > 0 && (
          <div className="flex items-center justify-between gap-2 text-[#475569] dark:text-slate-300">
            <span>Bill Discount</span>
            <span className="font-medium text-[#15803D]">
              -{formatAmountInMeta(billDiscountAmount, displayMeta)}
            </span>
          </div>
        )}

        {/* Round Off Toggle ON by default */}
        <div className="flex items-center justify-between gap-2 pt-0.5 text-[#475569] dark:text-slate-300">
          <div className="flex items-center gap-2.5">
            <span>Round Off</span>
            <ToggleSwitch
              checked={autoRoundOff}
              onChange={onToggleRoundOff}
              size="sm"
              activeColor="blue"
              showLabel={false}
              ariaLabel="Toggle round off"
            />
          </div>
          <span className="font-medium text-[#0F172A] dark:text-slate-100 tabular-nums">
            {roundOffAmount >= 0 ? '+' : ''}
            {roundOffAmount.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Divider + Grand Total */}
      <div className="pt-2.5 border-t border-[#E2E8F0] dark:border-slate-800 space-y-1">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[16px] font-bold text-[#0F172A] dark:text-white">Grand Total</span>
          <span className="text-[18px] font-bold text-[#0F172A] dark:text-white tabular-nums">
            {formatAmountInMeta(grandTotal, displayMeta)}
          </span>
        </div>
        {isForeignCurrency && baseMeta && (
          <div className="text-right text-[11px] font-semibold text-[#2563EB] dark:text-blue-400 tabular-nums">
            Base Ledger: {formatAmountInMeta(grandTotal * exchangeRate, baseMeta)} (@ {exchangeRate.toFixed(2)})
          </div>
        )}
      </div>

      {/* Large Clickable Received / Paid Checkbox + Amount Input */}
      <div className="flex items-center justify-between gap-2.5 pt-1 min-w-0">
        <button
          type="button"
          onClick={() => onToggleMarkedAsPaid(!isMarkedAsPaid)}
          className="inline-flex items-center gap-2 min-h-[36px] pr-2 rounded-[7px] hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60 transition-colors cursor-pointer shrink-0"
        >
          <span
            className={`w-[20px] h-[20px] rounded-[5px] flex items-center justify-center border transition-colors shrink-0 ${
              isMarkedAsPaid
                ? 'bg-[#16A34A] border-[#16A34A] text-white'
                : 'bg-white dark:bg-slate-900 border-[#CBD5E1] dark:border-slate-600'
            }`}
          >
            {isMarkedAsPaid && <Check className="w-3.5 h-3.5 stroke-[3]" />}
          </span>
          <span className="text-[14px] font-semibold text-[#0F172A] dark:text-slate-100 whitespace-nowrap">
            {settlementLabel}
          </span>
        </button>

        <div className="relative w-[156px] xl:w-[176px] min-w-0 shrink">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[16px] font-bold text-[#64748B] pointer-events-none">
            {displayMeta.symbol}
          </span>
          <input
            ref={settlementInputRef}
            type="number"
            step="any"
            min="0"
            value={isMarkedAsPaid ? grandTotal.toFixed(2) : enteredAmountText}
            onChange={(e) => onChangeEnteredAmount(e.target.value)}
            onFocus={(e) => e.target.select()}
            aria-label={`${settlementLabel} amount`}
            placeholder="0.00"
            className="w-full h-[40px] rounded-[8px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-800 pl-7 pr-3 text-right text-[18px] font-bold text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/15 tabular-nums"
            style={TABULAR_NUMS_STYLE}
          />
        </div>
      </div>

      {/* Subtle Cashier Speed Chips & Change to Return */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {[
            { label: 'Exact', apply: () => onToggleMarkedAsPaid(true) },
            {
              label: `+${displayMeta.symbol}100`,
              apply: () => {
                const cur = isMarkedAsPaid ? grandTotal : Number(enteredAmountText) || 0;
                onChangeEnteredAmount((cur + 100).toFixed(2));
              },
            },
            {
              label: `+${displayMeta.symbol}500`,
              apply: () => {
                const cur = isMarkedAsPaid ? grandTotal : Number(enteredAmountText) || 0;
                onChangeEnteredAmount((cur + 500).toFixed(2));
              },
            },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.apply}
              className="px-2 py-0.5 rounded-[5px] border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-[11px] font-medium text-[#475569] dark:text-slate-300 hover:border-[#2563EB] hover:text-[#2563EB] transition-colors tabular-nums"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {changeToReturn > 0.009 && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#ECFDF5] dark:bg-emerald-950/50 border border-[#BBF7D0] dark:border-emerald-800 text-[11.5px] font-semibold text-[#15803D] dark:text-emerald-300 tabular-nums">
            Change to Return: {formatAmountInMeta(changeToReturn, displayMeta)}
          </span>
        )}
      </div>

      {/* Prominent Balance Due Banner */}
      <div
        className={`min-w-0 rounded-[8px] px-3 py-2 flex items-center justify-between gap-2 text-[14px] font-semibold border tabular-nums ${
          isSettled
            ? 'bg-[#ECFDF5] dark:bg-emerald-950/35 border-[#BBF7D0] dark:border-emerald-800 text-[#15803D] dark:text-emerald-300'
            : 'bg-[#FEF2F2] dark:bg-rose-950/35 border-[#FECACA] dark:border-rose-800 text-[#DC2626] dark:text-rose-300'
        }`}
      >
        <div className="flex items-center gap-2">
          <span>Balance Due</span>
          {isPartial && (
            <span className="px-1.5 py-0.5 rounded bg-[#FFFBEB] dark:bg-amber-950/60 border border-[#FDE68A] dark:border-amber-700 text-[10.5px] font-semibold text-[#D97706] dark:text-amber-300">
              Partial
            </span>
          )}
        </div>
        <div className="text-right">
          <span className="tabular-nums">
            {formatAmountInMeta(balanceDue, displayMeta)}
          </span>
          {isForeignCurrency && baseMeta && (
            <div className="text-[10.5px] font-medium opacity-85 tabular-nums">
              Base: {formatAmountInMeta(balanceDue * exchangeRate, baseMeta)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* =========================================================================
   6. Sticky Bottom Action Bar (60px, ZERO auto-saved draft text!)
   ========================================================================= */
interface BillingStickyFooterProps {
  onPrintPreview: () => void;
  showShareMenu: boolean;
  onToggleShareMenu: () => void;
  onShareWhatsApp: () => void;
  onShareEmail: () => void;
  onShareSMS: () => void;
  onCopySummary: () => void;
  copiedSummary: boolean;
  onSave: () => void;
  onSaveAndPrint: () => void;
  isSubmitting: boolean;
  isEditing: boolean;
  extraButtons?: React.ReactNode;
}

export const BillingStickyFooter: React.FC<BillingStickyFooterProps> = ({
  onPrintPreview,
  showShareMenu,
  onToggleShareMenu,
  onShareWhatsApp,
  onShareEmail,
  onShareSMS,
  onCopySummary,
  copiedSummary,
  onSave,
  onSaveAndPrint,
  isSubmitting,
  isEditing,
  extraButtons,
}) => {
  const shareMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showShareMenu) return;
    const onDown = (e: MouseEvent) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        onToggleShareMenu();
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [showShareMenu, onToggleShareMenu]);

  return (
    <div className="fixed bottom-0 inset-x-0 h-[60px] bg-white dark:bg-slate-900 border-t border-[#E2E8F0] dark:border-slate-800 px-5 flex items-center justify-end gap-2.5 z-30">
      {extraButtons}

      <button
        type="button"
        onClick={onPrintPreview}
        className="h-[38px] px-4 rounded-[8px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[#334155] dark:text-slate-200 text-[13px] font-semibold inline-flex items-center gap-2 transition-colors"
      >
        <Printer className="w-4 h-4 text-[#475569] dark:text-slate-300" />
        <span>Print</span>
      </button>

      {/* Share split outline button */}
      <div ref={shareMenuRef} className="relative">
        <div className="flex items-center h-[38px] rounded-[8px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
          <button
            type="button"
            onClick={onToggleShareMenu}
            className="h-full px-3.5 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[#334155] dark:text-slate-200 text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Share2 className="w-4 h-4 text-[#2563EB]" />
            <span>Share</span>
          </button>
          <button
            type="button"
            onClick={onToggleShareMenu}
            aria-label="Open share options"
            className="h-full px-2 border-l border-[#E2E8F0] dark:border-slate-700 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[#64748B] transition-colors"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
        </div>

        {showShareMenu && (
          <div
            className="absolute right-0 bottom-full mb-2 w-56 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.14)] z-50 p-1 text-[12.5px] divide-y divide-[#F1F5F9] dark:divide-slate-800"
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="p-1 space-y-0.5">
              <button
                type="button"
                onClick={onShareWhatsApp}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-[#ECFDF5] dark:hover:bg-emerald-950/40 text-[#334155] dark:text-slate-200 hover:text-[#15803D] rounded-[7px] font-medium text-left"
              >
                <MessageSquare className="w-4 h-4 text-[#16A34A] shrink-0" />
                <span>WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={onShareEmail}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-[#FEF2F2] dark:hover:bg-rose-950/40 text-[#334155] dark:text-slate-200 hover:text-[#DC2626] rounded-[7px] font-medium text-left"
              >
                <Mail className="w-4 h-4 text-[#DC2626] shrink-0" />
                <span>Email (PDF Attached)</span>
              </button>
              <button
                type="button"
                onClick={onShareSMS}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-[#EFF6FF] dark:hover:bg-blue-950/40 text-[#334155] dark:text-slate-200 hover:text-[#2563EB] rounded-[7px] font-medium text-left"
              >
                <Smartphone className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>SMS</span>
              </button>
            </div>
            <div className="p-1 space-y-0.5">
              <button
                type="button"
                onClick={onCopySummary}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 text-[#334155] dark:text-slate-200 rounded-[7px] font-medium text-left"
              >
                {copiedSummary ? (
                  <>
                    <Check className="w-4 h-4 text-[#16A34A] shrink-0" />
                    <span className="text-[#15803D] font-semibold">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#64748B] shrink-0" />
                    <span>Copy Summary</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onToggleShareMenu();
                  onSaveAndPrint();
                }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 text-[#334155] dark:text-slate-200 rounded-[7px] font-medium text-left"
              >
                <Printer className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>Save as PDF / Print</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Save (#2563EB solid blue) */}
      <button
        type="button"
        disabled={isSubmitting}
        onClick={onSave}
        className="h-[38px] px-5 rounded-[8px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
        <span>{isSubmitting ? 'Saving...' : isEditing ? 'Update' : 'Save'}</span>
      </button>

      {/* Save & Print (#16A34A solid green) */}
      <button
        type="button"
        disabled={isSubmitting}
        onClick={onSaveAndPrint}
        className="h-[38px] px-5 rounded-[8px] bg-[#16A34A] hover:bg-[#15803D] text-white text-[13px] font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />}
        <span>{isSubmitting ? 'Saving...' : isEditing ? 'Update & Print' : 'Save & Print'}</span>
      </button>
    </div>
  );
};

/* =========================================================================
   7. Optional Edit Sale Extras (Multi-Copy + Form EWB-01)
   ========================================================================= */
interface SaleEditFooterExtrasProps {
  onOpenCopies: () => void;
  showEwb: boolean;
  onOpenEwb: () => void;
}

export const SaleEditFooterExtras: React.FC<SaleEditFooterExtrasProps> = ({
  onOpenCopies,
  showEwb,
  onOpenEwb,
}) => (
  <>
    <button
      type="button"
      onClick={onOpenCopies}
      className="h-[38px] px-3 rounded-[8px] border border-[#CBD5E1] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800 text-[12.5px] font-semibold text-[#334155] dark:text-slate-200 inline-flex items-center gap-1.5"
      title="Print Original / Duplicate / Triplicate GST Copies"
    >
      <Printer className="w-3.5 h-3.5 text-[#2563EB]" />
      <span className="hidden md:inline">Copies</span>
    </button>
    {showEwb && (
      <button
        type="button"
        onClick={onOpenEwb}
        className="h-[38px] px-3 rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] hover:bg-amber-100 text-[12.5px] font-semibold text-[#D97706] inline-flex items-center gap-1.5"
        title="Prepare / Export / Print Government E-Way Bill (Form EWB-01)"
      >
        <Truck className="w-3.5 h-3.5" />
        <span className="hidden md:inline">E-Way Bill</span>
      </button>
    )}
  </>
);

/* =========================================================================
   8. Safe Floating Quick Calculator
   ========================================================================= */
interface BillingQuickCalculatorProps {
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
}

export const BillingQuickCalculator: React.FC<BillingQuickCalculatorProps> = ({
  value,
  onChange,
  onClose,
}) => {
  const handleEvaluate = () => {
    const out = evaluateQuickCalculatorExpression(value);
    if (out !== null) onChange(out);
  };

  return (
    <div className="fixed bottom-[72px] right-5 w-60 bg-white dark:bg-slate-900 border border-[#CBD5E1] dark:border-slate-700 rounded-[10px] shadow-[0_12px_32px_rgba(15,23,42,0.14)] p-3 z-50 space-y-2">
      <div className="flex justify-between items-center pb-1.5 border-b border-[#E2E8F0] dark:border-slate-800 text-[12px] font-semibold text-[#0F172A] dark:text-white">
        <span>Quick Calculator</span>
        <button
          type="button"
          onClick={onClose}
          className="text-[#94A3B8] hover:text-[#DC2626]"
          aria-label="Close calculator"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleEvaluate();
          }
        }}
        placeholder="e.g. 1500 * 1.18"
        className="w-full bg-[#F8FAFC] dark:bg-slate-800 border border-[#E2E8F0] dark:border-slate-700 rounded-[7px] px-2.5 py-1.5 text-right text-[14px] font-bold text-[#0F172A] dark:text-white outline-none focus:border-[#3B82F6] tabular-nums"
        style={TABULAR_NUMS_STYLE}
      />
      <div className="grid grid-cols-4 gap-1 text-center text-[12px] font-semibold">
        {['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', 'C', '0', '=', '+'].map((btn) => (
          <button
            key={btn}
            type="button"
            onClick={() => {
              if (btn === 'C') onChange('');
              else if (btn === '=') handleEvaluate();
              else onChange(value + btn);
            }}
            className={`py-1.5 rounded-[6px] transition-colors ${
              btn === '='
                ? 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                : btn === 'C'
                  ? 'bg-[#FEF2F2] text-[#DC2626] hover:bg-rose-100'
                  : 'bg-[#F1F5F9] dark:bg-slate-800 text-[#0F172A] dark:text-slate-100 hover:bg-[#E2E8F0]'
            }`}
          >
            {btn}
          </button>
        ))}
      </div>
    </div>
  );
};

/* =========================================================================
   9. Non-Blocking Row Delete Undo Toast (5 seconds)
   ========================================================================= */
interface BillingUndoToastProps {
  message: string;
  onUndo: () => void;
  onDismiss: () => void;
}

export const BillingUndoToast: React.FC<BillingUndoToastProps> = ({
  message,
  onUndo,
  onDismiss,
}) => (
  <div className="fixed bottom-[72px] left-5 z-40 flex items-center gap-3 px-3.5 py-2.5 rounded-[9px] bg-[#0F172A] text-white text-[12.5px] font-medium shadow-[0_12px_32px_rgba(15,23,42,0.2)]">
    <span className="truncate max-w-[280px]">{message}</span>
    <button
      type="button"
      onClick={onUndo}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[12px] font-semibold shrink-0"
    >
      <RotateCcw className="w-3 h-3" />
      <span>Undo</span>
    </button>
    <button
      type="button"
      onClick={onDismiss}
      aria-label="Dismiss toast"
      className="text-slate-400 hover:text-white shrink-0"
    >
      <X className="w-3.5 h-3.5" />
    </button>
  </div>
);

/* =========================================================================
   10. Attachment Preview Lightbox
   ========================================================================= */
interface BillingAttachmentPreviewModalProps {
  attachment: BillingAttachmentItem | null;
  onClose: () => void;
}

export const BillingAttachmentPreviewModal: React.FC<BillingAttachmentPreviewModalProps> = ({
  attachment,
  onClose,
}) => {
  if (!attachment) return null;
  const isImage = attachment.type.startsWith('image');
  const isPdf = attachment.type.includes('pdf') || attachment.name.toLowerCase().endsWith('.pdf');

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] bg-white dark:bg-slate-900 rounded-[12px] border border-[#CBD5E1] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[46px] px-4 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between bg-[#F8FAFC] dark:bg-slate-800">
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[#0F172A] dark:text-white truncate">
              {attachment.name}
            </div>
            <div className="text-[11px] text-[#64748B] tabular-nums">
              {formatFileSizeCompact(attachment.size)}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[7px] hover:bg-[#E2E8F0] dark:hover:bg-slate-700 text-[#64748B]"
            aria-label="Close preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-4 flex items-center justify-center bg-[#F4F6FA] dark:bg-slate-950">
          {attachment.dataUrl && isImage ? (
            <img
              src={attachment.dataUrl}
              alt={attachment.name}
              className="max-w-full max-h-[70vh] rounded-[8px] border border-[#E2E8F0]"
            />
          ) : attachment.dataUrl && isPdf ? (
            <iframe
              src={attachment.dataUrl}
              title={attachment.name}
              className="w-full h-[68vh] rounded-[8px] border border-[#E2E8F0] bg-white"
            />
          ) : (
            <div className="text-center py-12 space-y-2 text-[13px] text-[#64748B]">
              <Paperclip className="w-8 h-8 mx-auto text-[#94A3B8]" />
              <p className="font-semibold text-[#0F172A] dark:text-white">{attachment.name}</p>
              <p>Preview unavailable for this file type.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
