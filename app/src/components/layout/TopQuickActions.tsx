import React, { useState } from 'react';
import {
  Plus,
  ShoppingCart,
  ShoppingBag,
  ChevronDown,
  ArrowLeft,
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
  Truck,
  FileText,
  ArrowLeftRight,
  ClipboardList,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { Button } from '../ui/button';
import { CurrencyIcon } from '../common/CurrencyIcon';
import { AppRoute, useUIStore } from '../../store/ui.store';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import { useAuthStore } from '../../store/auth.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { useSalesStore } from '../../store/sales.store';
import { usePurchaseStore } from '../../store/purchase.store';
import { usePOSStore } from '../../store/pos.store';
import {
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../types/transaction';
import {
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../../types/purchase';

export const TopQuickActions: React.FC = () => {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const { currentRoute, routeHistory, setCurrentRoute, goBack, returnHome } = useUIStore();
  const { canAccessRoute } = useAuthStore();
  const showShortcutHints = useAppSettingsStore((s) => s.settings.shortcuts_show_button_hints !== '0');
  const { openCreateEditor: openSaleEditor } = useSalesStore();
  const { openCreateEditor: openPurchaseEditor } = usePurchaseStore();

  useEscapeKeyDismiss(isMoreOpen, () => setIsMoreOpen(false));

  const canSale = canAccessRoute('sales-invoices');
  const canPurchase = canAccessRoute('purchase-bills');
  const canExpense = canAccessRoute('purchase-expenses');
  const canBank = canAccessRoute('banking-banks');
  const canHome = canAccessRoute('dashboard');

  const handleAddSale = (docType: number = TXN_TYPE_SALE_INVOICE) => {
    const routeByDocType: Record<number, AppRoute> = {
      [TXN_TYPE_ESTIMATE]: 'sales-estimates',
      [TXN_TYPE_PROFORMA_INVOICE]: 'sales-proforma',
      [TXN_TYPE_SALE_ORDER]: 'sales-orders',
      [TXN_TYPE_DELIVERY_CHALLAN]: 'sales-challans',
      [TXN_TYPE_SALE_RETURN]: 'sales-returns',
    };
    setCurrentRoute(routeByDocType[docType] || 'sales-invoices');
    openSaleEditor(docType);
    setIsMoreOpen(false);
  };

  const handleAddPurchase = (docType: number = TXN_TYPE_PURCHASE_BILL) => {
    const routeByDocType: Record<number, AppRoute> = {
      [TXN_TYPE_PURCHASE_ORDER]: 'purchase-orders',
      [TXN_TYPE_PURCHASE_RETURN]: 'purchase-returns',
    };
    setCurrentRoute(routeByDocType[docType] || 'purchase-bills');
    openPurchaseEditor(docType);
    setIsMoreOpen(false);
  };

  const hasBackHistory = routeHistory.length > 1;

  return (
    <div className="h-11 border-b border-border bg-card/60 backdrop-blur-sm px-4 flex items-center justify-between gap-2 select-none overflow-x-auto no-scrollbar">
      <div className="flex items-center gap-2 shrink-0">
        {hasBackHistory && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => goBack('dashboard')}
            className="h-8 text-xs font-semibold gap-1.5 border-border bg-background hover:bg-secondary text-foreground"
            title="Go Back to Previous Screen (Restores Position & Filters)"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-primary" />
            <span>Back</span>
          </Button>
        )}
        {currentRoute !== 'dashboard' && canHome && (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => returnHome()}
              className="h-8 text-xs font-semibold gap-1.5 border-border bg-background hover:bg-secondary text-foreground"
              title="Return to Home Dashboard"
            >
              {!hasBackHistory && <ArrowLeft className="w-3.5 h-3.5 text-primary" />}
              <span>Home</span>
            </Button>
            <div className="h-5 w-px bg-border mx-0.5" />
          </>
        )}

        {/* + Add Sale (Alt+S) */}
        {canSale && (
          <Button
            size="sm"
            className="bg-red-600 hover:bg-red-700 text-white font-semibold shadow-sm h-8 text-xs gap-1.5"
            title="Add New Sale Invoice (Alt+S)"
            onClick={() => handleAddSale(TXN_TYPE_SALE_INVOICE)}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>+ Add Sale</span>
            {showShortcutHints && (
              <kbd className="ml-1 text-[10px] bg-red-800/80 px-1 py-0.5 rounded font-mono">Alt+S</kbd>
            )}
          </Button>
        )}

        {/* + Add Purchase (Alt+P) */}
        {canPurchase && (
          <Button
            size="sm"
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm h-8 text-xs gap-1.5"
            title="Add New Purchase Bill (Alt+P)"
            onClick={() => handleAddPurchase(TXN_TYPE_PURCHASE_BILL)}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>+ Add Purchase</span>
            {showShortcutHints && (
              <kbd className="ml-1 text-[10px] bg-blue-800/80 px-1 py-0.5 rounded font-mono">Alt+P</kbd>
            )}
          </Button>
        )}

        {/* + Add More (Alt+M) */}
        {(canSale || canPurchase || canExpense || canBank) && (
        <div className="relative">
          <Button
            size="sm"
            variant="outline"
            className="font-medium gap-1 h-8 text-xs border-border bg-white hover:bg-slate-50 text-slate-700"
            onClick={() => setIsMoreOpen(!isMoreOpen)}
          >
            <Plus className="w-3.5 h-3.5 text-primary" />
            <span>Add More</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </Button>

          {isMoreOpen && (
            <div
              className="absolute left-0 top-full mt-1.5 w-[580px] rounded-2xl border border-slate-200 bg-white shadow-2xl p-4 grid grid-cols-3 gap-4 z-50 animate-in fade-in zoom-in-95"
              onMouseLeave={() => setIsMoreOpen(false)}
            >
              {/* Column 1: Sale */}
              <div className="space-y-1 border-r border-slate-100 pr-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-red-600 block px-2 pb-1">
                  Sale Transactions
                </span>
                <button
                  onClick={() => handleAddSale(TXN_TYPE_SALE_INVOICE)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ShoppingCart className="w-3.5 h-3.5 text-red-500" />
                  <span>Sale Invoice</span>
                </button>
                <button
                  onClick={() => {
                    setIsMoreOpen(false);
                    setCurrentRoute('sales-payment-in');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Payment-In</span>
                </button>
                <button
                  onClick={() => handleAddSale(TXN_TYPE_SALE_RETURN)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-rose-500" />
                  <span>Sale Return</span>
                </button>
                <button
                  onClick={() => handleAddSale(TXN_TYPE_SALE_ORDER)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-blue-500" />
                  <span>Sale Order</span>
                </button>
                <button
                  onClick={() => handleAddSale(TXN_TYPE_ESTIMATE)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-500" />
                  <span>Estimate / Quotation</span>
                </button>
                <button
                  onClick={() => handleAddSale(TXN_TYPE_PROFORMA_INVOICE)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <Receipt className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Proforma Invoice</span>
                </button>
                <button
                  onClick={() => handleAddSale(TXN_TYPE_DELIVERY_CHALLAN)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <Truck className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Delivery Challan</span>
                </button>
                <button
                  onClick={() => {
                    setIsMoreOpen(false);
                    usePOSStore.getState().startFreshPOSBill();
                    setCurrentRoute('pos');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left font-medium"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>Add POS Bill</span>
                </button>
              </div>

              {/* Column 2: Purchase */}
              {canPurchase && (
              <div className="space-y-1 border-r border-slate-100 pr-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600 block px-2 pb-1">
                  Purchase Transactions
                </span>
                <button
                  onClick={() => handleAddPurchase(TXN_TYPE_PURCHASE_BILL)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ShoppingBag className="w-3.5 h-3.5 text-blue-500" />
                  <span>Purchase Bill</span>
                </button>
                <button
                  onClick={() => {
                    setIsMoreOpen(false);
                    (window as any).__bgsPendingShortcutAction = 'new-payment-out';
                    setCurrentRoute('purchase-payment-out');
                    window.dispatchEvent(
                      new CustomEvent('bgs:shortcut-action', { detail: { action: 'new-payment-out' } })
                    );
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
                  <span>Payment-Out</span>
                </button>
                <button
                  onClick={() => handleAddPurchase(TXN_TYPE_PURCHASE_RETURN)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-purple-500" />
                  <span>Purchase Return</span>
                </button>
                <button
                  onClick={() => handleAddPurchase(TXN_TYPE_PURCHASE_ORDER)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-teal-500" />
                  <span>Purchase Order</span>
                </button>
              </div>
              )}

              {/* Column 3: Others */}
              {(canExpense || canBank) && (
              <div className="space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block px-2 pb-1">
                  Other Entries
                </span>
                {canExpense && (
                <button
                  onClick={() => {
                    setIsMoreOpen(false);
                    setCurrentRoute('purchase-expenses');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <CurrencyIcon className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Business Expenses</span>
                </button>
                )}
                {canBank && (
                <button
                  onClick={() => {
                    setIsMoreOpen(false);
                    setCurrentRoute('banking');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-cyan-600" />
                  <span>Bank-to-Bank Transfer</span>
                </button>
                )}
              </div>
              )}
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
};
