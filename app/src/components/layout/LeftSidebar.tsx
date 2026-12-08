import React, { useRef, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  Package,
  ShoppingCart,
  ShoppingBag,
  Landmark,
  BookOpen,
  FileBarChart2,
  Settings,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Zap,
  Lock,
  Plus,
  Warehouse,
  Boxes,
  Factory,
  Crown,
  Building2,
  Sparkles,
  Wrench,
  Receipt,
  FileText,
  Truck,
  RotateCcw,
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  Cloud,
  Wifi,
  Database,
  Edit2,
  Search,
  ScrollText,
  Store,
} from 'lucide-react';
import { useUIStore, AppRoute } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { canRoleViewActivityLogs, normalizeRole } from '../../utils/role-permissions';
import {
  normalizeSidebarOrder,
  SIDEBAR_DEFAULT_SUBPAGE_MAP,
  SidebarSectionId,
} from '../../utils/sidebar-order';
import { useCompanyStore } from '../../store/company.store';
import { getCompanySyncLabel, resolveCompanySyncKind } from '../../utils/company-sync-badge';
import { useSalesStore } from '../../store/sales.store';
import { usePurchaseStore } from '../../store/purchase.store';
import { usePOSStore } from '../../store/pos.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { cn } from '../ui/button';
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

export const LeftSidebar: React.FC = () => {
  const {
    currentRoute,
    setCurrentRoute,
    sidebarCollapsed,
    toggleSidebar,
    sidebarSize,
    setCompanyProfileModalOpen,
    setSearchOpen,
  } = useUIStore();
  const { canAccessRoute, currentUser } = useAuthStore();
  const normalizedRole = normalizeRole(currentUser?.role);
  const isOwner = canRoleViewActivityLogs(currentUser?.role);
  const { activeCompany, setCreateModalOpen } = useCompanyStore();
  const { openCreateEditor: openSaleEditor } = useSalesStore();
  const { openCreateEditor: openPurchaseEditor } = usePurchaseStore();
  const { openCreateModal: openPartyModal } = usePartyStore();
  const { openCreateModal: openItemModal } = useItemStore();
  const appSettings = useAppSettingsStore((s) => s.settings);

  const asideRef = useRef<HTMLElement | null>(null);
  const navScrollRef = useRef<HTMLElement | null>(null);
  const enableEstimate = appSettings.txn_enable_estimate !== '0';
  const enableOrders = appSettings.txn_enable_orders !== '0';
  const enableChallan = appSettings.txn_enable_delivery_challan !== '0';
  const enableGodowns = appSettings.app_godowns_enabled !== '0';
  const enableAccounting = appSettings.acc_enabled !== '0' && appSettings.sidebar_show_accounting !== '0';
  const enableOnlineStore = appSettings.sidebar_show_online_store !== '0';
  const enableMarketing = appSettings.sidebar_show_marketing !== '0';
  const enableReports = appSettings.sidebar_show_reports !== '0';
  const enableUtilities = appSettings.sidebar_show_utilities !== '0';
  const enableManufacturing = appSettings.sidebar_show_manufacturing !== '0';
  const showOrderBadge = appSettings.store_show_order_badge !== '0';
  const showOrdersUnderSales =
    enableOnlineStore && appSettings.store_show_orders_under_sales !== '0';
  const collapseOnBlankClick = appSettings.sidebar_collapse_on_blank_click !== '0';
  const sidebarOrder = React.useMemo(
    () => normalizeSidebarOrder(appSettings.app_sidebar_menu_order),
    [appSettings.app_sidebar_menu_order]
  );
  const longMenuMode = (appSettings.sidebar_long_menu_mode || 'multiline') as 'multiline' | 'marquee' | 'compact';

  const renderLongLabel = (text: string) => {
    if (longMenuMode === 'marquee') {
      return (
        <span className="sidebar-marquee-wrap flex-1 min-w-0">
          <span className="sidebar-marquee-text">{text}</span>
        </span>
      );
    }
    if (longMenuMode === 'compact') {
      return <span className="truncate">{text}</span>;
    }
    return <span className="whitespace-normal leading-snug text-left">{text}</span>;
  };

  const getInitialSubmenuState = () => {
    const liveSetting = useAppSettingsStore.getState().settings;
    if (
      liveSetting.app_keep_sidebar_expanded === '1' ||
      liveSetting.sidebarSubmenusExpandedByDefault === '1'
    ) {
      return true;
    }
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
    const pref = localStorage.getItem('sidebarSubmenusExpandedByDefault') || localStorage.getItem('setting_sidebarSubmenusExpandedByDefault');
    return pref === 'true' || pref === '1';
  };

  const [saleExpanded, setSaleExpanded] = useState(
    () => getInitialSubmenuState() || normalizedRole === 'COUNTER_BILLER'
  );
  const [purchaseExpanded, setPurchaseExpanded] = useState(getInitialSubmenuState);
  const [bankingExpanded, setBankingExpanded] = useState(getInitialSubmenuState);
  const [inventoryExpanded, setInventoryExpanded] = useState(getInitialSubmenuState);
  const [onlineStoreExpanded, setOnlineStoreExpanded] = useState(getInitialSubmenuState);
  const [marketingExpanded, setMarketingExpanded] = useState(getInitialSubmenuState);
  const [utilitiesExpanded, setUtilitiesExpanded] = useState(getInitialSubmenuState);
  const [syncExpanded, setSyncExpanded] = useState(getInitialSubmenuState);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);

  React.useEffect(() => {
    let active = true;
    const refreshPendingCount = async () => {
      if (!window.api?.getOnlineStorePendingCount) return;
      try {
        const res = await window.api.getOnlineStorePendingCount();
        if (active && res?.success) {
          setPendingOrdersCount(Number(res.count || 0));
        }
      } catch {}
    };
    void refreshPendingCount();
    const unsub = window.api?.onStoreOrdersUpdated?.(() => {
      void refreshPendingCount();
    });
    const timer = window.setInterval(() => {
      void refreshPendingCount();
    }, 30000);
    return () => {
      active = false;
      if (typeof unsub === 'function') unsub();
      window.clearInterval(timer);
    };
  }, [activeCompany?.id]);

  React.useEffect(() => {
    if (normalizedRole === 'COUNTER_BILLER') {
      setSaleExpanded(true);
    }
  }, [normalizedRole]);

  React.useEffect(() => {
    const handlePrefChange = () => {
      const state = getInitialSubmenuState();
      setSaleExpanded(state || normalizedRole === 'COUNTER_BILLER');
      setPurchaseExpanded(state);
      setBankingExpanded(state);
      setInventoryExpanded(state);
      setOnlineStoreExpanded(state);
      setMarketingExpanded(state);
      setUtilitiesExpanded(state);
      setSyncExpanded(state);
    };
    window.addEventListener('sidebarSubmenusPreferenceChanged', handlePrefChange);
    window.addEventListener('bgs:settings-changed', handlePrefChange);
    return () => {
      window.removeEventListener('sidebarSubmenusPreferenceChanged', handlePrefChange);
      window.removeEventListener('bgs:settings-changed', handlePrefChange);
    };
  }, [normalizedRole]);

  React.useEffect(() => {
    const handleExpandGroup = (e: Event) => {
      const detail = (e as CustomEvent<{ group?: string }>).detail;
      if (detail?.group === 'online-store') {
        setOnlineStoreExpanded(true);
      }
    };
    window.addEventListener('bgs:expand-sidebar-group', handleExpandGroup);
    return () => window.removeEventListener('bgs:expand-sidebar-group', handleExpandGroup);
  }, []);

  React.useEffect(() => {
    if (
      currentRoute === 'online-store-orders' ||
      currentRoute === 'online-store-designer' ||
      currentRoute === 'online-store-inventory' ||
      currentRoute === 'marketing-online-store'
    ) {
      setOnlineStoreExpanded(true);
    }
  }, [currentRoute]);

  const navigate = (route: AppRoute) => {
    if (canAccessRoute(route)) {
      setCurrentRoute(route, { fresh: true });
    }
  };

  const openParentMenu = (menuId: SidebarSectionId) => {
    const cfg = SIDEBAR_DEFAULT_SUBPAGE_MAP.get(menuId);
    if (!cfg) return;
    const preferred = appSettings[cfg.settingKey] as AppRoute | undefined;
    const target =
      preferred && canAccessRoute(preferred)
        ? preferred
        : cfg.defaultRoute;
    navigate(target);
  };

  const handleQuickSale = (docType: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const routeByDocType: Record<number, AppRoute> = {
      27: 'sales-estimates',
      83: 'sales-proforma',
      24: 'sales-orders',
      30: 'sales-challans',
      21: 'sales-returns',
    };
    setCurrentRoute(routeByDocType[docType] || 'sales-invoices');
    openSaleEditor(docType);
  };

  const handleQuickPurchase = (docType: number, e: React.MouseEvent) => {
    e.stopPropagation();
    const routeByDocType: Record<number, AppRoute> = {
      28: 'purchase-orders',
      23: 'purchase-returns',
    };
    setCurrentRoute(routeByDocType[docType] || 'purchase-bills');
    openPurchaseEditor(docType);
  };

  const sidebarWidthClass = sidebarCollapsed
    ? 'w-16'
    : sidebarSize === 'standard'
    ? 'w-56'
    : sidebarSize === 'extra-large'
    ? 'w-72'
    : 'w-64'; // Default Large (Point 9 & 10)

  const sectionNodes: Record<SidebarSectionId, React.ReactNode> = {
    dashboard: canAccessRoute('dashboard') ? (
      <button
        onClick={() => navigate('dashboard')}
        className={cn(
          'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left group',
          currentRoute === 'dashboard'
            ? 'bg-red-600 text-white font-bold shadow-sm'
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        )}
        title={sidebarCollapsed ? 'Dashboard' : undefined}
      >
        <LayoutDashboard className="w-4 h-4 shrink-0" />
        {!sidebarCollapsed && <span className="truncate">Home</span>}
      </button>
    ) : null,

    parties: canAccessRoute('parties') ? (
      <div className="flex items-center group relative">
        <button
          onClick={() => navigate('parties')}
          className={cn(
            'flex-1 flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
            currentRoute === 'parties'
              ? 'bg-red-600 text-white font-bold shadow-sm'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          )}
          title={sidebarCollapsed ? 'Parties' : undefined}
        >
          <Users className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed && <span className="truncate">Parties</span>}
        </button>
        {!sidebarCollapsed && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openPartyModal();
              navigate('parties');
            }}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded opacity-0 group-hover:opacity-100 transition-opacity"
            title="Add Party Now (+)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    ) : null,

    items: canAccessRoute('items') ? (
      <div className="flex items-center group relative">
        <button
          onClick={() => navigate('items')}
          className={cn(
            'flex-1 flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
            currentRoute === 'items'
              ? 'bg-red-600 text-white font-bold shadow-sm'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          )}
          title={sidebarCollapsed ? 'Items & Stock' : undefined}
        >
          <Package className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed && <span className="truncate">Items</span>}
        </button>
        {!sidebarCollapsed && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              openItemModal();
            }}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded opacity-0 group-hover/item:opacity-100 group-hover:opacity-100 transition-opacity"
            title="Add New Item (+)"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    ) : null,

    sales: canAccessRoute('sales-invoices') ? (
      <div>
          <button
            onClick={() => {
              openParentMenu('sales');
              if (!sidebarCollapsed) {
                setSaleExpanded(!saleExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
              currentRoute === 'sales' ||
                currentRoute === 'sales-invoices' ||
                currentRoute === 'sales-estimates' ||
                currentRoute === 'sales-proforma' ||
                currentRoute === 'sales-payment-in' ||
                currentRoute === 'sales-orders' ||
                currentRoute === 'sales-challans' ||
                currentRoute === 'sales-returns' ||
                currentRoute === 'sales-pos' ||
                currentRoute === 'pos'
                ? 'text-white font-bold'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Sale Hub' : undefined}
          >
            <div className="flex items-center gap-3">
              <ShoppingCart className="w-4 h-4 shrink-0 text-red-400" />
              {!sidebarCollapsed && <span>Sale</span>}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 transition-transform text-slate-400', !saleExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && saleExpanded && (
            <div className="pl-6 pr-1 py-1 space-y-0.5 border-l border-slate-800 ml-5 my-0.5">
              {/* 1. Sale Invoices */}
              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('sales-invoices')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'sales' || currentRoute === 'sales-invoices'
                      ? 'text-red-400 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Sale Invoices
                </button>
                <button
                  onClick={(e) => handleQuickSale(TXN_TYPE_SALE_INVOICE, e)}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Create Sale Invoice"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {/* 2. High-Speed POS */}
              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('sales-pos')}
                  className={cn(
                    'flex-1 flex items-center gap-1.5 text-xs text-left font-medium truncate',
                    currentRoute === 'sales-pos' || currentRoute === 'pos'
                      ? 'text-red-400 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                  <span className="truncate">High-Speed POS</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    usePOSStore.getState().startFreshPOSBill();
                    navigate('pos');
                  }}
                  className="p-0.5 text-slate-300 hover:text-white rounded opacity-75 group-hover/item:opacity-100"
                  title="Add POS Bill (Alt+Z)"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {/* 3. Payment-In */}
              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('sales-payment-in')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'sales-payment-in' ? 'text-red-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Payment-In
                </button>
                <button
                  onClick={() => navigate('sales-payment-in')}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Record Payment-In"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {/* 4+. Estimate, Sale Order, Delivery Challan, Sale Return */}
              {enableEstimate && (
                <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                  <button
                    onClick={() => navigate('sales-estimates')}
                    className={cn(
                      'flex-1 text-xs text-left font-medium truncate',
                      currentRoute === 'sales-estimates' ? 'text-red-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    Estimate / Quotation
                  </button>
                  <button
                    onClick={(e) => handleQuickSale(TXN_TYPE_ESTIMATE, e)}
                    className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                    title="Create Estimate"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              )}

              {enableOrders && (
                <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                  <button
                    onClick={() => navigate('sales-orders')}
                    className={cn(
                      'flex-1 text-xs text-left font-medium truncate',
                      currentRoute === 'sales-orders' ? 'text-red-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    Sale Order
                  </button>
                  <button
                    onClick={(e) => handleQuickSale(TXN_TYPE_SALE_ORDER, e)}
                    className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                    title="Create Sale Order"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              )}

              {showOrdersUnderSales && canAccessRoute('online-store-orders') && (
                <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                  <button
                    onClick={() => navigate('online-store-orders')}
                    className={cn(
                      'flex-1 flex items-center justify-between gap-1.5 text-xs text-left font-medium truncate',
                      currentRoute === 'online-store-orders' || currentRoute === 'marketing-online-store'
                        ? 'text-emerald-400 font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    <span className="truncate">Online Orders</span>
                    {showOrderBadge && pendingOrdersCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black leading-none shrink-0">
                        {pendingOrdersCount}
                      </span>
                    )}
                  </button>
                </div>
              )}

              {enableChallan && (
                <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                  <button
                    onClick={() => navigate('sales-challans')}
                    className={cn(
                      'flex-1 text-xs text-left font-medium truncate',
                      currentRoute === 'sales-challans' ? 'text-red-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    Delivery Challan
                  </button>
                  <button
                    onClick={(e) => handleQuickSale(TXN_TYPE_DELIVERY_CHALLAN, e)}
                    className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                    title="Create Delivery Challan"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              )}

              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('sales-returns')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'sales-returns' ? 'text-red-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Sale Return (Credit Note)
                </button>
                <button
                  onClick={(e) => handleQuickSale(TXN_TYPE_SALE_RETURN, e)}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Create Sale Return"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>
    ) : null,

    purchases: canAccessRoute('purchase-bills') ? (
      <div>
          <button
            onClick={() => {
              openParentMenu('purchases');
              if (!sidebarCollapsed) {
                setPurchaseExpanded(!purchaseExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
              currentRoute === 'purchases' ||
                currentRoute === 'purchase-bills' ||
                currentRoute === 'purchase-orders' ||
                currentRoute === 'purchase-returns' ||
                currentRoute === 'purchase-payment-out' ||
                currentRoute === 'purchase-expenses'
                ? 'text-white font-bold'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Purchase Hub' : undefined}
          >
            <div className="flex items-center gap-3">
              <ShoppingBag className="w-4 h-4 shrink-0 text-blue-400" />
              {!sidebarCollapsed && <span>Purchase</span>}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 transition-transform text-slate-400', !purchaseExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && purchaseExpanded && (
            <div className="pl-6 pr-1 py-1 space-y-0.5 border-l border-slate-800 ml-5 my-0.5">
              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('purchase-bills')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'purchases' || currentRoute === 'purchase-bills'
                      ? 'text-blue-400 font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Purchase Bills
                </button>
                <button
                  onClick={(e) => handleQuickPurchase(TXN_TYPE_PURCHASE_BILL, e)}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Create Purchase Bill"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('purchase-payment-out')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'purchase-payment-out' ? 'text-blue-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Payment-Out
                </button>
                <button
                  onClick={() => navigate('purchase-payment-out')}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Record Payment-Out"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              {enableOrders && (
                <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                  <button
                    onClick={() => navigate('purchase-orders')}
                    className={cn(
                      'flex-1 text-xs text-left font-medium truncate',
                      currentRoute === 'purchase-orders' ? 'text-blue-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    Purchase Orders
                  </button>
                  <button
                    onClick={(e) => handleQuickPurchase(TXN_TYPE_PURCHASE_ORDER, e)}
                    className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                    title="Create Purchase Order"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              )}

              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('purchase-returns')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'purchase-returns' ? 'text-blue-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Purchase Return (Debit Note)
                </button>
                <button
                  onClick={(e) => handleQuickPurchase(TXN_TYPE_PURCHASE_RETURN, e)}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Create Purchase Return"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <div className="flex items-center group/item justify-between rounded-md px-2 py-1 hover:bg-slate-800/80 transition-colors">
                <button
                  onClick={() => navigate('purchase-expenses')}
                  className={cn(
                    'flex-1 text-xs text-left font-medium truncate',
                    currentRoute === 'purchase-expenses' ? 'text-blue-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Expenses
                </button>
                <button
                  onClick={() => navigate('purchase-expenses')}
                  className="p-0.5 text-slate-400 hover:text-white rounded opacity-0 group-hover/item:opacity-100"
                  title="Add Expense"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>
    ) : null,

    banking: canAccessRoute('banking-banks') ? (
      <div>
          <button
            onClick={() => {
              openParentMenu('banking');
              if (!sidebarCollapsed) {
                setBankingExpanded(!bankingExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
              currentRoute.startsWith('banking')
                ? 'text-white font-bold'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Cash & Bank' : undefined}
          >
            <div className="flex items-center gap-3">
              <Landmark className="w-4 h-4 shrink-0 text-purple-400" />
              {!sidebarCollapsed && <span>Cash & Bank</span>}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 transition-transform text-slate-400', !bankingExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && bankingExpanded && (
            <div className="pl-6 pr-1 py-1 space-y-0.5 border-l border-slate-800 ml-5 my-0.5">
              <button
                onClick={() => navigate('banking-banks')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'banking-banks' ? 'text-purple-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Bank Accounts
              </button>
              <button
                onClick={() => navigate('banking-upi')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'banking-upi' ? 'text-purple-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Business UPI ID
              </button>
              <button
                onClick={() => navigate('banking-cash')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'banking-cash' ? 'text-purple-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Cash in Hand
              </button>
              <button
                onClick={() => navigate('banking-cheques')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'banking-cheques' ? 'text-purple-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Cheques & Settlements
              </button>
              <button
                onClick={() => navigate('banking-loans')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'banking-loans' ? 'text-purple-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Loan Accounts
              </button>
              <button
                onClick={() => navigate('banking-assets')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'banking-assets' ? 'text-purple-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Fixed Assets
              </button>
            </div>
          )}
        </div>
    ) : null,

    inventory: canAccessRoute('warehouses') ? (
      <div>
          <button
            onClick={() => {
              openParentMenu('inventory');
              if (!sidebarCollapsed) {
                setInventoryExpanded(!inventoryExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
              currentRoute === 'warehouses' || currentRoute === 'batch-serial' || currentRoute === 'manufacturing'
                ? 'text-white font-bold'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Inventory' : undefined}
          >
            <div className="flex items-center gap-3">
              <Boxes className="w-4 h-4 shrink-0 text-amber-400" />
              {!sidebarCollapsed && <span>Inventory & BOM</span>}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 transition-transform text-slate-400', !inventoryExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && inventoryExpanded && (
            <div className="pl-6 pr-1 py-1 space-y-0.5 border-l border-slate-800 ml-5 my-0.5">
              {enableGodowns && (
                <button
                  onClick={() => navigate('warehouses')}
                  className={cn(
                    'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                    currentRoute === 'warehouses' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Godowns & Stores
                </button>
              )}
              <button
                onClick={() => navigate('batch-serial')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'batch-serial' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Batch & Serial
              </button>
              {enableManufacturing && (
                <button
                  onClick={() => navigate('manufacturing')}
                  className={cn(
                    'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                    currentRoute === 'manufacturing' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  Manufacturing (BOM)
                </button>
              )}
            </div>
          )}
        </div>
    ) : null,

    accounting:
      canAccessRoute('accounting') && enableAccounting ? (
        <button
          onClick={() => navigate('accounting')}
          className={cn(
            'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
            currentRoute === 'accounting'
              ? 'bg-red-600 text-white font-bold shadow-sm'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          )}
          title={sidebarCollapsed ? 'Accounting & Ledger' : undefined}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed && <span className="truncate">Accounting</span>}
        </button>
      ) : null,

    reports:
      canAccessRoute('reports') && enableReports ? (
        <button
          onClick={() => navigate('reports')}
          className={cn(
            'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
            currentRoute === 'reports'
              ? 'bg-red-600 text-white font-bold shadow-sm'
              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
          )}
          title={sidebarCollapsed ? 'Reports' : undefined}
        >
          <FileBarChart2 className="w-4 h-4 shrink-0 text-emerald-400" />
          {!sidebarCollapsed && <span className="truncate">Reports</span>}
        </button>
      ) : null,

    'online-store':
      canAccessRoute('online-store-designer') && enableOnlineStore ? (
        <div>
          <button
            onClick={() => {
              openParentMenu('online-store');
              if (!sidebarCollapsed) {
                setOnlineStoreExpanded(!onlineStoreExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left group relative',
              currentRoute === 'online-store-orders' ||
                currentRoute === 'online-store-designer' ||
                currentRoute === 'online-store-inventory' ||
                currentRoute === 'marketing-online-store'
                ? 'text-white font-bold bg-slate-800/80'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={
              sidebarCollapsed
                ? `Online Store${showOrderBadge && pendingOrdersCount > 0 ? ` (${pendingOrdersCount} pending)` : ''}`
                : undefined
            }
          >
            <div className="flex items-center gap-3 min-w-0">
              <Store className="w-4 h-4 shrink-0 text-emerald-400" />
              {!sidebarCollapsed && renderLongLabel('Online Store')}
            </div>
            {!sidebarCollapsed ? (
              <div className="flex items-center gap-1.5 shrink-0">
                {showOrderBadge && pendingOrdersCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black leading-none">
                    {pendingOrdersCount}
                  </span>
                )}
                <ChevronDown
                  className={cn('w-3.5 h-3.5 shrink-0 transition-transform text-slate-400', !onlineStoreExpanded && '-rotate-90')}
                />
              </div>
            ) : (
              showOrderBadge &&
              pendingOrdersCount > 0 && (
                <span className="absolute top-1 right-1 px-1 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black leading-tight">
                  {pendingOrdersCount > 99 ? '99+' : pendingOrdersCount}
                </span>
              )
            )}
          </button>

          {!sidebarCollapsed && onlineStoreExpanded && (
            <div className="ml-7 mt-1 pl-2.5 border-l border-slate-700/80 space-y-0.5">
              <button
                onClick={() => navigate('online-store-designer')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'online-store-designer'
                    ? 'text-indigo-400 font-bold bg-indigo-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Online Store Setup
              </button>
              <button
                onClick={() => navigate('online-store-inventory')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'online-store-inventory'
                    ? 'text-sky-400 font-bold bg-sky-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Online Store Inventory
              </button>
              <button
                onClick={() => navigate('online-store-orders')}
                className={cn(
                  'w-full flex items-center justify-between gap-2 px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'online-store-orders' || currentRoute === 'marketing-online-store'
                    ? 'text-emerald-400 font-bold bg-emerald-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                <span className="truncate">Online Orders</span>
                {showOrderBadge && pendingOrdersCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black leading-none shrink-0">
                    {pendingOrdersCount}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      ) : null,

    marketing:
      canAccessRoute('marketing') && enableMarketing ? (
        <div>
          <button
            onClick={() => {
              openParentMenu('marketing');
              if (!sidebarCollapsed) {
                setMarketingExpanded(!marketingExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left group',
              currentRoute === 'marketing' ||
                currentRoute === 'marketing-whatsapp' ||
                currentRoute === 'marketing-poster-studio' ||
                currentRoute === 'marketing-broadcast' ||
                currentRoute === 'marketing-reminders' ||
                currentRoute === 'marketing-invoices' ||
                currentRoute === 'marketing-logs'
                ? 'text-white font-bold bg-slate-800/80'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Marketing & Broadcast' : undefined}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Sparkles className="w-4 h-4 shrink-0 text-amber-300" />
              {!sidebarCollapsed && renderLongLabel('Marketing & Broadcast')}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 shrink-0 transition-transform text-slate-400', !marketingExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && marketingExpanded && (
            <div className="ml-7 mt-1 pl-2.5 border-l border-slate-700/80 space-y-0.5">
              <button
                onClick={() => navigate('marketing-whatsapp')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'marketing-whatsapp'
                    ? 'text-emerald-400 font-bold bg-emerald-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                WhatsApp Connect
              </button>
              <button
                onClick={() => navigate('marketing-poster-studio')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'marketing-poster-studio' || currentRoute === 'marketing'
                    ? 'text-amber-300 font-bold bg-amber-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Poster Studio
              </button>
              <button
                onClick={() => navigate('marketing-broadcast')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'marketing-broadcast'
                    ? 'text-blue-400 font-bold bg-blue-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Custom &amp; Bulk Broadcast
              </button>
              <button
                onClick={() => navigate('marketing-reminders')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'marketing-reminders'
                    ? 'text-blue-400 font-bold bg-blue-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Send Reminders
              </button>
              <button
                onClick={() => navigate('marketing-invoices')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'marketing-invoices'
                    ? 'text-blue-400 font-bold bg-blue-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Send Invoices &amp; Receipts
              </button>
              <button
                onClick={() => navigate('marketing-logs')}
                className={cn(
                  'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors',
                  currentRoute === 'marketing-logs'
                    ? 'text-blue-400 font-bold bg-blue-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                Broadcasting &amp; Dispatch Logs
              </button>
            </div>
          )}
        </div>
      ) : null,

    utilities:
      canAccessRoute('utilities') && enableUtilities ? (
        <div>
          <button
            onClick={() => {
              openParentMenu('utilities');
              if (!sidebarCollapsed) {
                setUtilitiesExpanded(!utilitiesExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
              currentRoute === 'utilities' || currentRoute.startsWith('utilities-')
                ? 'text-white font-bold bg-slate-800/80'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Utilities' : undefined}
          >
            <div className="flex items-center gap-3">
              <Wrench className="w-4 h-4 shrink-0 text-emerald-400" />
              {!sidebarCollapsed && <span>Utilities</span>}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 transition-transform text-slate-400', !utilitiesExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && utilitiesExpanded && (
            <div className="pl-6 pr-1 py-1 space-y-0.5 border-l border-slate-800 ml-5 my-0.5">
              {(
                [
                  { route: 'utilities-import', label: 'Import' },
                  { route: 'utilities-export', label: 'Export' },
                  { route: 'utilities-ca-access', label: 'Accountant / CA Access' },
                  { route: 'utilities-barcode', label: 'Barcode Generator' },
                  { route: 'utilities-bulk-update', label: 'Update Items in Bulk' },
                  { route: 'utilities-verify-heal', label: 'Verify & Heal My Data' },
                  { route: 'utilities-recycle-bin', label: 'Recycle Bin' },
                  { route: 'utilities-close-year', label: 'Close Financial Year' },
                ] as { route: AppRoute; label: string }[]
              )
                .filter((sub) => canAccessRoute(sub.route))
                .map((sub) => (
                  <button
                    key={sub.route}
                    onClick={() => navigate(sub.route)}
                    className={cn(
                      'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors truncate',
                      currentRoute === sub.route
                        ? 'text-emerald-400 font-bold bg-emerald-500/10'
                        : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    {sub.label}
                  </button>
                ))}
            </div>
          )}
        </div>
      ) : null,

    sync:
      canAccessRoute('sync-multi-pc') || canAccessRoute('sync-backup') || canAccessRoute('sync-manage-users') ? (
        <div>
          <button
            onClick={() => {
              openParentMenu('sync');
              if (!sidebarCollapsed) {
                setSyncExpanded(!syncExpanded);
              }
            }}
            className={cn(
              'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left group',
              currentRoute === 'sync-multi-pc' ||
                currentRoute === 'sync-backup' ||
                currentRoute === 'sync-manage-users' ||
                currentRoute === 'sync-backup-accounts' ||
                currentRoute === 'backup'
                ? 'text-white font-bold bg-slate-800/80'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            )}
            title={sidebarCollapsed ? 'Sync, Backup & Accounts' : undefined}
          >
            <div className="flex items-center gap-3 min-w-0">
              <Cloud className="w-4 h-4 shrink-0 text-cyan-400" />
              {!sidebarCollapsed && renderLongLabel('Sync, Backup & Accounts')}
            </div>
            {!sidebarCollapsed && (
              <ChevronDown
                className={cn('w-3.5 h-3.5 shrink-0 transition-transform text-slate-400', !syncExpanded && '-rotate-90')}
              />
            )}
          </button>

          {!sidebarCollapsed && syncExpanded && (
            <div className="pl-6 pr-1 py-1 space-y-0.5 border-l border-slate-800 ml-5 my-0.5">
              {(
                [
                  { route: 'sync-multi-pc', label: 'Sync' },
                  { route: 'sync-backup', label: 'Backup' },
                  { route: 'sync-manage-users', label: 'Manage Users' },
                ] as { route: AppRoute; label: string }[]
              )
                .filter((sub) => canAccessRoute(sub.route))
                .map((sub) => (
                  <button
                    key={sub.route}
                    onClick={() => navigate(sub.route)}
                    className={cn(
                      'w-full px-2.5 py-1 rounded-md text-xs text-left transition-colors truncate',
                      currentRoute === sub.route
                        ? 'text-cyan-400 font-bold bg-cyan-500/10'
                        : 'text-slate-400 hover:text-slate-200'
                    )}
                  >
                    {sub.label}
                  </button>
                ))}
            </div>
          )}
        </div>
      ) : null,

    'activity-logs': isOwner ? (
      <button
        onClick={() => navigate('activity-logs')}
        className={cn(
          'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
          currentRoute === 'activity-logs'
            ? 'bg-red-600 text-white font-bold shadow-sm'
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        )}
        title={sidebarCollapsed ? 'Activity Logs (Owner Only)' : undefined}
      >
        <ScrollText className="w-4 h-4 shrink-0 text-rose-400" />
        {!sidebarCollapsed && <span className="truncate">Activity Logs</span>}
      </button>
    ) : null,

    settings: canAccessRoute('settings') ? (
      <button
        onClick={() => navigate('settings')}
        className={cn(
          'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-bold tracking-tight transition-all text-left',
          currentRoute === 'settings'
            ? 'bg-blue-600 text-white font-bold shadow-sm'
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        )}
        title={sidebarCollapsed ? 'Settings' : undefined}
      >
        <Settings className="w-4 h-4 shrink-0" />
        {!sidebarCollapsed && <span className="truncate">Settings</span>}
      </button>
    ) : null,
  };

  return (
    <aside
      ref={asideRef}
      data-sidebar-root="true"
      onClickCapture={(e) => {
        if (sidebarCollapsed) {
          // Whole-sidebar clickable expand: when collapsed, clicking anywhere on the sidebar opens it
          e.stopPropagation();
          e.preventDefault();
          toggleSidebar();
        }
      }}
      onClick={(e) => {
        if (sidebarCollapsed || !collapseOnBlankClick) return;
        // Only collapse when clicking genuine empty blank space in the sidebar shell or empty scroll backdrop
        if (e.target === asideRef.current || e.target === navScrollRef.current) {
          toggleSidebar();
        }
      }}
      className={cn(
        'h-full border-r border-slate-800/80 bg-gradient-to-r from-[#0B132B] to-[#050816] text-slate-100 flex flex-col justify-between transition-all duration-200 select-none z-20 shrink-0 shadow-md',
        sidebarCollapsed ? 'cursor-pointer' : 'cursor-default',
        sidebarWidthClass
      )}
    >
      {/* Navigation Links */}
      <nav
        ref={navScrollRef}
        className="flex flex-col py-1.5 pb-1.5 px-2 space-y-0.5 overflow-y-auto flex-1 min-h-0"
      >
        {/* Open Anything Search Box (Ctrl+F / Ctrl+K) */}
        {!sidebarCollapsed ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setSearchOpen(true);
            }}
            className="w-full mb-1 px-3 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-800 border border-slate-700/60 text-slate-400 hover:text-slate-200 text-xs flex items-center gap-2 transition-all shadow-inner text-left shrink-0"
            title="Open Anything (Ctrl+F / Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">Open Anything (Ctrl+F)</span>
          </button>
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation();
              setSearchOpen(true);
            }}
            className="w-full mb-1 p-2 rounded-lg bg-slate-800/90 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-colors shrink-0"
            title="Open Anything (Ctrl+F / Ctrl+K)"
          >
            <Search className="w-4 h-4" />
          </button>
        )}

        <div className="flex flex-col space-y-0.5">
          {sidebarOrder.map((sectionId) => (
            <React.Fragment key={sectionId}>{sectionNodes[sectionId]}</React.Fragment>
          ))}
        </div>
      </nav>

      {/* Bottom Footer Area: My Company flush directly above Collapse Menu */}
      <div className="border-t border-white/10 px-2.5 py-2 flex flex-col gap-1.5 shrink-0">
        {canAccessRoute('my-company') ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate('my-company');
            }}
            className={cn(
              'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/90 transition-colors cursor-pointer text-left text-xs group',
              currentRoute === 'my-company' && 'bg-slate-800 text-white'
            )}
            title="My Company (Click to View/Edit Profile & Security)"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-7 w-7 rounded-lg bg-primary/25 text-primary flex items-center justify-center font-bold text-xs shrink-0 overflow-hidden border border-white/10">
                {activeCompany?.logoDataUrl ? (
                  <img
                    src={activeCompany.logoDataUrl}
                    alt={activeCompany.name || 'Company Logo'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  activeCompany?.name ? activeCompany.name.charAt(0).toUpperCase() : 'B'
                )}
              </div>
              {!sidebarCollapsed && (() => {
                const syncKind = resolveCompanySyncKind(activeCompany);
                const SidebarSyncIcon =
                  syncKind === 'CLOUD_SYNCED' ? Cloud : syncKind === 'LAN_SYNCED' ? Wifi : Database;
                return (
                  <div className="flex flex-col min-w-0 leading-tight">
                    <span className="font-semibold text-white truncate">
                      {activeCompany?.name || 'My Company'}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400 truncate">
                      <SidebarSyncIcon className="w-2.5 h-2.5 shrink-0" />
                      <span>{getCompanySyncLabel(syncKind)}</span>
                    </span>
                  </div>
                );
              })()}
            </div>
            {!sidebarCollapsed && (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-white transition-colors shrink-0" />
            )}
          </button>
        ) : (
          <div
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-slate-400 text-left text-xs opacity-75"
            title="Company profile locked for non-Owner role"
          >
            <div className="h-7 w-7 rounded bg-slate-800 text-slate-300 flex items-center justify-center font-bold text-xs shrink-0">
              <Lock className="w-3 h-3" />
            </div>
            {!sidebarCollapsed && (
              <span className="font-semibold truncate">{activeCompany?.name || 'Active Company'}</span>
            )}
          </div>
        )}

        {/* Collapse Toggle */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleSidebar();
          }}
          className="w-full h-8 px-3 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 transition-colors text-xs"
          title={sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          {!sidebarCollapsed && <span className="ml-2 font-medium">Collapse Menu</span>}
        </button>
      </div>
    </aside>
  );
};
