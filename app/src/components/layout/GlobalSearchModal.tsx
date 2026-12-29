import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CornerDownLeft,
  FileText,
  Package,
  Search,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { AppRoute } from '../../types/route';
import { HighlightMatch } from '../search/HighlightMatch';
import { cn } from '../ui/button';
import { toTitleCase } from '../../utils/text-format';

type PaletteItem = {
  key: string;
  group: 'actions' | 'items' | 'parties' | 'invoices';
  title: string;
  subtitle: string;
  badge?: string;
  route: AppRoute;
  settingsTab?: string;
  txnId?: number;
  txnType?: number;
};

const QUICK_ACTIONS: Array<{
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  route: AppRoute;
  settingsTab?: string;
  badge: string;
}> = [
  { id: 'pos', title: 'POS Billing', subtitle: 'High-speed counter billing & barcode scan', keywords: 'pos billing counter receipt scan', route: 'pos', badge: 'F1' },
  { id: 'add-sale', title: 'Sale Invoices', subtitle: 'View or create GST sale invoices', keywords: 'add sale invoice bill gst', route: 'sales-invoices', badge: 'Alt+S' },
  { id: 'add-purchase', title: 'Purchase Bills', subtitle: 'View or record supplier purchase bills', keywords: 'add purchase bill supplier', route: 'purchase-bills', badge: 'Alt+P' },
  { id: 'parties', title: 'Parties & Contacts', subtitle: 'Customers, suppliers, statements & balances', keywords: 'parties customers suppliers phone gstin', route: 'parties', badge: 'Page' },
  { id: 'items', title: 'Items & Inventory', subtitle: 'Products, stock qty, SKU, HSN & prices', keywords: 'items inventory products stock sku', route: 'items', badge: 'Page' },
  { id: 'reports', title: 'Reports & GSTR-1 / 2 / 3B', subtitle: 'GST filings, P&L, balance sheet & exports', keywords: 'reports gstr-1 gstr-2 gstr-3b gst excel pdf', route: 'reports', badge: 'Reports' },
  { id: 'print-settings', title: 'Print & Templates Settings', subtitle: 'Thermal, regular printers, templates & UPI QR', keywords: 'print settings thermal templates printer', route: 'settings', settingsTab: 'print', badge: 'Settings' },
  { id: 'sync-settings', title: 'Sync & Backup', subtitle: 'LAN Host/Client sync & Google Drive backup', keywords: 'sync lan host drive backup', route: 'settings', settingsTab: 'general', badge: 'Sync' },
];

export const GlobalSearchModal: React.FC = () => {
  const { isSearchOpen, setSearchOpen, setCurrentRoute, setSettingsTargetTab, openEditableTransaction } = useUIStore();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<PaletteItem[]>([]);
  const [parties, setParties] = useState<PaletteItem[]>([]);
  const [invoices, setInvoices] = useState<PaletteItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const reqIdRef = useRef(0);

  const actions = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    return QUICK_ACTIONS.filter(
      (a) =>
        !q ||
        a.title.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.keywords.includes(q)
    ).map((a) => ({
      key: `act:${a.id}`,
      group: 'actions',
      title: a.title,
      subtitle: a.subtitle,
      badge: a.badge,
      route: a.route,
      settingsTab: a.settingsTab,
    }));
  }, [query]);

  useEffect(() => {
    if (!isSearchOpen) return;
    setQuery('');
    setSelectedIndex(0);
    window.setTimeout(() => inputRef.current?.focus(), 40);
  }, [isSearchOpen]);

  useEffect(() => {
    if (!isSearchOpen) return;
    const reqId = ++reqIdRef.current;
    const timer = window.setTimeout(async () => {
      setIsLoading(true);
      try {
        const res = await window.api.searchGlobal({ query, limitPerGroup: 6 });
        if (reqId !== reqIdRef.current) return;
        if (res?.success) {
          setItems(
            (res.items || []).map((it) => ({
              key: `item:${it.id}`,
              group: 'items',
              title: toTitleCase(it.name),
              subtitle: [
                it.code ? `Code: ${it.code}` : '',
                it.hsn ? `HSN: ${it.hsn}` : '',
                `Stock: ${it.stockQty} ${it.unit || 'PCS'}`,
              ]
                .filter(Boolean)
                .join(' • '),
              badge: `₹${Number(it.salePrice || 0).toLocaleString('en-IN')}`,
              route: 'items',
            }))
          );
          setParties(
            (res.parties || []).map((p) => ({
              key: `party:${p.id}`,
              group: 'parties',
              title: toTitleCase(p.name),
              subtitle: [p.phone, p.gstin, p.address].filter(Boolean).join(' • ') || 'Party',
              badge: `₹${Math.abs(Number(p.balance || 0)).toLocaleString('en-IN')}`,
              route: 'parties',
            }))
          );
          setInvoices(
            (res.transactions || []).map((t) => ({
              key: `txn:${t.id}`,
              group: 'invoices',
              title: `${t.refNumber || `TXN-${t.id}`}${t.partyName ? ` — ${toTitleCase(t.partyName)}` : ''}`,
              subtitle: [t.date, t.description].filter(Boolean).join(' • ') || 'Transaction',
              badge: `₹${Number(t.totalAmount || 0).toLocaleString('en-IN')}`,
              route: t.txnType === 2 ? 'purchase-bills' : 'sales-invoices',
              txnId: t.id,
              txnType: t.txnType,
            }))
          );
          setSelectedIndex(0);
        }
      } catch {
        // non-fatal
      } finally {
        if (reqId === reqIdRef.current) setIsLoading(false);
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [query, isSearchOpen]);

  const flatResults = useMemo(
    () => [...items, ...parties, ...invoices, ...actions],
    [items, parties, invoices, actions]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isSearchOpen) {
        e.preventDefault();
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSearchOpen, setSearchOpen]);

  useEffect(() => {
    const active = flatResults[selectedIndex];
    if (active && isSearchOpen) {
      itemRefs.current[active.key]?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, flatResults, isSearchOpen]);

  const handleSelect = (item: PaletteItem) => {
    setSearchOpen(false);
    if (item.txnId && item.txnType) {
      openEditableTransaction(item.txnId, item.txnType);
      return;
    }
    if (item.settingsTab) {
      setSettingsTargetTab(item.settingsTab);
    }
    setCurrentRoute(item.route);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (flatResults.length > 0 ? (prev + 1) % flatResults.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        flatResults.length > 0 ? (prev - 1 + flatResults.length) % flatResults.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (flatResults[selectedIndex]) handleSelect(flatResults[selectedIndex]);
    }
  };

  if (!isSearchOpen) return null;

  const renderGroup = (
    label: string,
    groupItems: PaletteItem[],
    Icon: React.ComponentType<{ className?: string }>,
    iconClass: string
  ) => {
    if (groupItems.length === 0) return null;
    return (
      <div className="space-y-1 py-1.5">
        <div className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {label}
        </div>
        {groupItems.map((item) => {
          const idx = flatResults.findIndex((r) => r.key === item.key);
          const isSelected = idx === selectedIndex;
          return (
            <div
              key={item.key}
              ref={(el) => {
                itemRefs.current[item.key] = el;
              }}
              onClick={() => handleSelect(item)}
              onMouseEnter={() => setSelectedIndex(idx)}
              className={cn(
                'flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition-all',
                isSelected
                  ? 'bg-primary/10 text-primary shadow-sm border border-primary/20'
                  : 'hover:bg-secondary/60 text-foreground border border-transparent'
              )}
            >
              <div className="flex items-center gap-3 overflow-hidden min-w-0">
                <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0', iconClass)}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="flex flex-col overflow-hidden min-w-0">
                  <span className="text-sm font-semibold truncate tracking-tight">
                    <HighlightMatch text={item.title} query={query} />
                  </span>
                  <span className="text-xs text-muted-foreground truncate">
                    <HighlightMatch text={item.subtitle} query={query} />
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-3">
                {item.badge && (
                  <span
                    className={cn(
                      'text-[10px] font-mono px-2 py-0.5 rounded-full font-semibold tabular-nums',
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-muted-foreground border border-border/80'
                    )}
                  >
                    {item.badge}
                  </span>
                )}
                {isSelected && <CornerDownLeft className="w-3.5 h-3.5 opacity-70" />}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      onClick={() => setSearchOpen(false)}
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-black/60 backdrop-blur-sm animate-in fade-in-50 duration-150"
    >
      <div
        className="w-full max-w-2xl bg-card border border-border shadow-2xl rounded-2xl overflow-hidden flex flex-col max-h-[75vh] animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center px-4 border-b border-border bg-background/50">
          <Search className="w-5 h-5 text-muted-foreground mr-3 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search items, barcode, parties, phone, invoice #, or jump to page..."
            className="w-full py-3.5 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 hover:bg-secondary rounded-md text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex h-5 select-none items-center gap-1 rounded border border-border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
              ESC
            </kbd>
          )}
        </div>

        <div className="overflow-y-auto p-2 max-h-[58vh] divide-y divide-border/40">
          {flatResults.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              {isLoading ? 'Searching FTS5 index...' : `No matching records found for "${query}"`}
            </div>
          ) : (
            <>
              {renderGroup('Items', items, Package, 'text-emerald-600 bg-emerald-500/10')}
              {renderGroup('Parties', parties, Users, 'text-sky-600 bg-sky-500/10')}
              {renderGroup('Invoices', invoices, FileText, 'text-indigo-600 bg-indigo-500/10')}
              {renderGroup('App Pages & Quick Actions', actions, Zap, 'text-amber-600 bg-amber-500/10')}
            </>
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-border bg-muted/30 text-[10.5px] text-muted-foreground">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">↑↓ Navigate</span>
            <span className="inline-flex items-center gap-1"><ArrowRight className="w-3 h-3" /> Enter Open</span>
            <span>ESC Close</span>
          </div>
          <span>FTS5 Ranked Search</span>
        </div>
      </div>
    </div>
  );
};
