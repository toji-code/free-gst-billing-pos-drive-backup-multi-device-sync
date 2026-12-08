import React, { useEffect, useState, useMemo } from 'react';
import {
  X,
  Package,
  ArrowDownLeft,
  ArrowUpRight,
  ShoppingCart,
  ShoppingBag,
  RotateCcw,
  Calendar,
  Clock,
  User,
  Hash,
  TrendingUp,
  TrendingDown,
  Layers,
  Filter,
  ExternalLink,
} from 'lucide-react';
import { Item } from '../../types/item';
import { useItemStore } from '../../store/item.store';
import { useUIStore } from '../../store/ui.store';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface ItemHistoryDrawerProps {
  item: Item | null;
  isOpen: boolean;
  onClose: () => void;
}

interface ItemTxnRecord {
  lineitem_id: number;
  lineitem_txn_id: number;
  item_id: number;
  item_name: string;
  quantity: number;
  priceperunit: number;
  total_amount: number;
  lineitem_tax_amount: number;
  lineitem_discount_amount: number;
  txn_id: number;
  txn_type: number;
  txn_ref_number_char: string;
  txn_date: string;
  txn_status: number;
  created_at: string;
  party_id: number;
  party_name: string;
  party_phone: string;
}

export const ItemHistoryDrawer: React.FC<ItemHistoryDrawerProps> = ({ item, isOpen, onClose }) => {
  useActiveCurrencySymbol();
  const { getItemHistory } = useItemStore();
  const { openEditableTransaction } = useUIStore();
  const [history, setHistory] = useState<ItemTxnRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [filterType, setFilterType] = useState<'ALL' | 'SALES' | 'PURCHASES'>('ALL');

  const handleOpenLinkedBill = (txn: ItemTxnRecord) => {
    if (!txn.txn_id) return;
    openEditableTransaction(txn.txn_id, txn.txn_type);
  };

  useEffect(() => {
    const loadHistory = () => {
      if (isOpen && item) {
        setIsLoading(true);
        const itemId = item.item_id || item.id || 0;
        getItemHistory(itemId, item.item_name)
          .then((data) => {
            setHistory(data || []);
          })
          .finally(() => {
            setIsLoading(false);
          });
      } else {
        setHistory([]);
      }
    };

    loadHistory();
    window.addEventListener('bgs:data-changed', loadHistory);
    return () => window.removeEventListener('bgs:data-changed', loadHistory);
  }, [isOpen, item, getItemHistory]);

  const filteredHistory = useMemo(() => {
    if (filterType === 'SALES') {
      return history.filter((h) => h.txn_type === 1 || h.txn_type === 21 || h.txn_type === 24 || h.txn_type === 101);
    }
    if (filterType === 'PURCHASES') {
      return history.filter((h) => h.txn_type === 2 || h.txn_type === 23 || h.txn_type === 28);
    }
    return history;
  }, [history, filterType]);

  const stats = useMemo(() => {
    let totalSoldQty = 0;
    let totalSoldValue = 0;
    let totalPurchasedQty = 0;
    let totalPurchasedValue = 0;

    for (const h of history) {
      if (h.txn_type === 1 || h.txn_type === 101) {
        totalSoldQty += h.quantity || 0;
        totalSoldValue += h.total_amount || 0;
      } else if (h.txn_type === 2) {
        totalPurchasedQty += h.quantity || 0;
        totalPurchasedValue += h.total_amount || 0;
      }
    }

    return { totalSoldQty, totalSoldValue, totalPurchasedQty, totalPurchasedValue };
  }, [history]);

  if (!isOpen || !item) return null;

  const getTxnTypeBadge = (txnType: number) => {
    switch (txnType) {
      case 1:
      case 101:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <ArrowDownLeft className="w-3 h-3 text-emerald-600" />
            Sale Invoice
          </span>
        );
      case 2:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            <ArrowUpRight className="w-3 h-3 text-blue-600" />
            Purchase Bill
          </span>
        );
      case 21:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <RotateCcw className="w-3 h-3" />
            Sale Return
          </span>
        );
      case 23:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
            <RotateCcw className="w-3 h-3" />
            Debit Note
          </span>
        );
      case 24:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-500/10 text-slate-600">
            Sale Order
          </span>
        );
      case 28:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-500/10 text-slate-600">
            Purchase Order
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-secondary text-foreground">
            Transaction #{txnType}
          </span>
        );
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 overflow-hidden bg-slate-900/40 backdrop-blur-xs flex justify-end animate-in fade-in duration-200 cursor-pointer"
    >
      <div
        className="w-full sm:w-1/2 max-w-2xl h-full bg-card border-l border-border shadow-2xl flex flex-col justify-between overflow-hidden animate-in slide-in-from-right duration-250 cursor-default"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Strip */}
        <div className="p-4 border-b border-border bg-card/60 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0 mt-0.5">
              <Package className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-foreground tracking-tight">{item.item_name}</h2>
                <span className="text-[10px] font-mono px-2 py-0.5 bg-secondary text-muted-foreground rounded-full">
                  #{item.item_code || 'NO-SKU'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Category: <span className="text-foreground font-semibold">{item.category_name || 'General'}</span> &bull; Base Unit: <span className="text-foreground font-semibold">{item.base_unit_name || 'Units'}</span>
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
            title="Close Drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Stock & Valuation Stats Banner */}
        <div className="grid grid-cols-3 gap-2 p-3 bg-muted/40 border-b border-border text-xs shrink-0">
          <div className="p-2 rounded-xl bg-card border border-border">
            <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Current Stock</div>
            <div className="text-base font-bold font-mono text-foreground mt-0.5">
              {item.item_stock_quantity} <span className="text-xs font-normal text-muted-foreground">{item.base_unit_name || ''}</span>
            </div>
          </div>

          <div className="p-2 rounded-xl bg-card border border-border">
            <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Total Sold</div>
            <div className="text-base font-bold font-mono text-emerald-600 mt-0.5">
              {stats.totalSoldQty} <span className="text-xs font-normal text-muted-foreground">units</span>
            </div>
          </div>

          <div className="p-2 rounded-xl bg-card border border-border">
            <div className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Total Inward</div>
            <div className="text-base font-bold font-mono text-blue-600 mt-0.5">
              {stats.totalPurchasedQty} <span className="text-xs font-normal text-muted-foreground">units</span>
            </div>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="p-3 border-b border-border bg-card flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5 text-xs">
            <button
              onClick={() => setFilterType('ALL')}
              className={`px-3 py-1 rounded-lg font-semibold transition-all ${filterType === 'ALL'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:bg-muted'
                }`}
            >
              All Movements ({history.length})
            </button>
            <button
              onClick={() => setFilterType('SALES')}
              className={`px-3 py-1 rounded-lg font-semibold transition-all ${filterType === 'SALES'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-muted-foreground hover:bg-muted'
                }`}
            >
              Sales Outward
            </button>
            <button
              onClick={() => setFilterType('PURCHASES')}
              className={`px-3 py-1 rounded-lg font-semibold transition-all ${filterType === 'PURCHASES'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-muted-foreground hover:bg-muted'
                }`}
            >
              Purchases Inward
            </button>
          </div>

          <span className="text-[11px] text-muted-foreground font-mono">
            {filteredHistory.length} records
          </span>
        </div>

        {/* Transaction History Timeline / List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {isLoading ? (
            <div className="py-16 text-center text-muted-foreground text-xs">
              <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-2" />
              <span>Loading item transaction ledger from SQLite...</span>
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="py-16 text-center text-muted-foreground">
              <Package className="w-10 h-10 mx-auto mb-2 opacity-30" />
              <p className="font-semibold text-xs">No transaction history found</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                This item has not appeared on any Sale Invoices or Purchase Bills yet.
              </p>
            </div>
          ) : (
            filteredHistory.map((txn) => {
              const isSale = txn.txn_type === 1 || txn.txn_type === 101;
              const isPurchase = txn.txn_type === 2;

              return (
                <div
                  key={`${txn.txn_id}-${txn.lineitem_id}`}
                  onClick={() => handleOpenLinkedBill(txn)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenLinkedBill(txn);
                    }
                  }}
                  title="Click to open full bill"
                  className="p-3 bg-background border border-border rounded-xl shadow-xs hover:border-primary/60 hover:bg-primary/5 cursor-pointer transition-all flex flex-col gap-2 group"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {getTxnTypeBadge(txn.txn_type)}
                      <span className="font-mono font-bold text-foreground text-xs group-hover:text-primary transition-colors flex items-center gap-1">
                        {txn.txn_ref_number_char}
                        <ExternalLink className="w-3 h-3 opacity-50 group-hover:opacity-100 text-primary" />
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-muted-foreground text-[11px] font-mono">
                      <Calendar className="w-3 h-3" />
                      <span>{txn.txn_date}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-border/40">
                    <div>
                      <div className="font-semibold text-foreground flex items-center gap-1">
                        <User className="w-3 h-3 text-muted-foreground" />
                        <span>{txn.party_name}</span>
                      </div>
                      {txn.party_phone && (
                        <div className="text-[10px] text-muted-foreground font-mono ml-4">
                          {txn.party_phone}
                        </div>
                      )}
                    </div>

                    <div className="text-right">
                      <div className="font-mono font-bold text-foreground">
                        <span className={isSale ? 'text-rose-500' : isPurchase ? 'text-emerald-600' : ''}>
                          {isSale ? '-' : isPurchase ? '+' : ''}
                          {txn.quantity} {item.base_unit_name || ''}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-normal ml-1">
                          @ {getActiveCurrencySymbol()}{Number(txn.priceperunit || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] font-bold text-foreground mt-0.5">
                        Total: {getActiveCurrencySymbol()}{Number(txn.total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Summary Strip */}
        <div className="p-3 bg-muted/60 border-t border-border flex items-center justify-between text-xs shrink-0">
          <div className="text-muted-foreground text-[11px]">
            Click any entry to open the editable invoice or purchase bill
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-secondary hover:bg-secondary/80 text-foreground font-bold rounded-lg text-xs transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
