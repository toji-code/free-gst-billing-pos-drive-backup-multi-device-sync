import React from 'react';
import {
  ShoppingCart,
  ShoppingBag,
  ArrowLeft,
} from 'lucide-react';
import { Button } from '../ui/button';
import { AppRoute, useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { useSalesStore } from '../../store/sales.store';
import { usePurchaseStore } from '../../store/purchase.store';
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
  const { currentRoute, routeHistory, setCurrentRoute, goBack, returnHome } = useUIStore();
  const { canAccessRoute } = useAuthStore();
  const showShortcutHints = useAppSettingsStore((s) => s.settings.shortcuts_show_button_hints !== '0');
  const { openCreateEditor: openSaleEditor } = useSalesStore();
  const { openCreateEditor: openPurchaseEditor } = usePurchaseStore();

  const canSale = canAccessRoute('sales-invoices');
  const canPurchase = canAccessRoute('purchase-bills');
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
  };

  const handleAddPurchase = (docType: number = TXN_TYPE_PURCHASE_BILL) => {
    const routeByDocType: Record<number, AppRoute> = {
      [TXN_TYPE_PURCHASE_ORDER]: 'purchase-orders',
      [TXN_TYPE_PURCHASE_RETURN]: 'purchase-returns',
    };
    setCurrentRoute(routeByDocType[docType] || 'purchase-bills');
    openPurchaseEditor(docType);
  };

  const hasBackHistory = routeHistory.length > 1;
  const isHomePage = currentRoute === 'dashboard';

  return (
    <div className="min-h-[52px] py-2 border-b border-border bg-card/60 backdrop-blur-sm px-3 sm:px-4 md:px-6 flex items-center justify-between gap-2 select-none overflow-x-auto no-scrollbar">
      {/* Left navigation group — Dashboard + date on Home, Back + Home on other pages */}
      <div className="flex items-center gap-2 shrink-0">
        {isHomePage ? (
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-none">
              Dashboard
            </h1>
            <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
              {new Date().toLocaleDateString('en-IN', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </span>
          </div>
        ) : (
          <>
            {hasBackHistory && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => goBack('dashboard')}
                className="h-9 text-xs font-semibold gap-1.5 border-border bg-background hover:bg-secondary text-foreground"
                title="Go Back to Previous Screen (Restores Position & Filters)"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-primary" />
                <span>Back</span>
              </Button>
            )}
            {canHome && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => returnHome()}
                className="h-9 text-xs font-semibold gap-1.5 border-border bg-background hover:bg-secondary text-foreground"
                title="Return to Home Dashboard"
              >
                {!hasBackHistory && <ArrowLeft className="w-3.5 h-3.5 text-primary" />}
                <span>Home</span>
              </Button>
            )}
          </>
        )}
      </div>

      {/* Right primary action group — permanently pinned at the exact same position on every page */}
      <div className="ml-auto flex items-center gap-2 shrink-0">
        {/* + Add Sale (Alt+S) */}
        {canSale && (
          <Button
            size="sm"
            className="bg-red-600 hover:bg-red-700 text-white font-semibold shadow-sm h-9 text-xs gap-1.5"
            title="Add New Sale Invoice (Alt+S)"
            onClick={() => handleAddSale(TXN_TYPE_SALE_INVOICE)}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>+ Add Sale</span>
            {showShortcutHints && (
              <kbd className="ml-1 hidden sm:inline text-[10px] bg-red-800/80 px-1 py-0.5 rounded font-mono">Alt+S</kbd>
            )}
          </Button>
        )}

        {/* + Add Purchase (Alt+P) */}
        {canPurchase && (
          <Button
            size="sm"
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm h-9 text-xs gap-1.5"
            title="Add New Purchase Bill (Alt+P)"
            onClick={() => handleAddPurchase(TXN_TYPE_PURCHASE_BILL)}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>+ Add Purchase</span>
            {showShortcutHints && (
              <kbd className="ml-1 hidden sm:inline text-[10px] bg-blue-800/80 px-1 py-0.5 rounded font-mono">Alt+P</kbd>
            )}
          </Button>
        )}
      </div>
    </div>
  );
};
