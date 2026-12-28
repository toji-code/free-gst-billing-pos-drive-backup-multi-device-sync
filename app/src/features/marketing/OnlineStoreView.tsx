import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  History,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Palette,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Send,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Star,
  Store,
  Tag,
  Truck,
  X,
  ZoomIn,
  BarChart3,
  FileSpreadsheet,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { toLocalYMD, formatVoucherDateShort, formatVoucherTime } from '../../utils/date';
import { exportReportToExcel } from '../../utils/export-utils';
import { dispatchPrint } from '../../services/print-dispatcher';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { useUIStore } from '../../store/ui.store';
import {
  OnlineStoreConfig,
  OnlineStoreItemRow,
  OnlineStoreOrder,
  OnlineStoreOrderItem,
  OnlineStoreOrderStatus,
  OnlineStoreSyncLog,
} from '../../types/marketing';
import {
  MarketingPageHeader,
  useBusinessBranding,
  useMarketingToast,
  useWhatsAppLiveStatus,
} from './marketing-shared';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta } from '../../utils/currency';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type StoreTab = 'designer' | 'catalog' | 'orders';
type OrdersSubView = 'queue' | 'logs';
type VisibilityFilter = 'ALL' | 'VISIBLE' | 'HIDDEN' | 'FEATURED';

const CURATED_STORE_THEMES = [
  { id: 'midnight-amber', name: 'Midnight Navy & Amber Gold', hex: '#131921', secondary: '#FF9900', angle: 135 },
  { id: 'sapphire-sun', name: 'Royal Sapphire & Sunshine', hex: '#2874F0', secondary: '#FFE500', angle: 135 },
  { id: 'crimson-coral', name: 'Crimson Rose & Coral', hex: '#FF3F6C', secondary: '#FF6B8B', angle: 135 },
  { id: 'obsidian-teal', name: 'Charcoal Obsidian & Teal', hex: '#2C4152', secondary: '#3E8E7E', angle: 135 },
  { id: 'emerald-mint', name: 'Emerald Fresh & Mint', hex: '#059669', secondary: '#34D399', angle: 135 },
  { id: 'indigo-violet', name: 'Royal Indigo & Violet', hex: '#4F46E5', secondary: '#7C3AED', angle: 135 },
];

const buildThemeBackground = (cfg?: Partial<OnlineStoreConfig> | null): string => {
  const primary = cfg?.theme_color || '#4F46E5';
  const secondary = cfg?.theme_secondary_color || '#0F172A';
  const angle = cfg?.theme_gradient_angle ?? 135;
  return cfg?.theme_fill_mode === 'SOLID'
    ? primary
    : `linear-gradient(${angle}deg, ${primary}, ${secondary})`;
};

const getOrderPresetBounds = (preset: string): { start: string; end: string } => {
  const now = new Date();
  const todayStr = toLocalYMD(now);
  switch (preset) {
    case 'TODAY':
      return { start: todayStr, end: todayStr };
    case 'THIS_WEEK': {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const d = new Date(now.getFullYear(), now.getMonth(), diff);
      return { start: toLocalYMD(d), end: todayStr };
    }
    case 'THIS_MONTH':
      return { start: `${todayStr.slice(0, 7)}-01`, end: todayStr };
    case 'LAST_MONTH': {
      const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const e = new Date(now.getFullYear(), now.getMonth(), 0);
      return { start: toLocalYMD(s), end: toLocalYMD(e) };
    }
    case 'THIS_QUARTER': {
      const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
      const d = new Date(now.getFullYear(), qStartMonth, 1);
      return { start: toLocalYMD(d), end: todayStr };
    }
    case 'HALF_YEAR': {
      const d = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
      return { start: toLocalYMD(d), end: todayStr };
    }
    case 'THIS_YEAR': {
      const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      return { start: `${fyYear}-04-01`, end: todayStr };
    }
    default:
      return { start: '', end: '' };
  }
};

function isStorePickupOrder(order: any): boolean {
  const mode = String(
    order?.fulfillmentType ||
      order?.fulfillment_type ||
      order?.fulfillmentMode ||
      order?.fulfillment_mode ||
      order?.deliveryMode ||
      order?.delivery_mode ||
      ''
  )
    .trim()
    .toUpperCase();
  return ['PICKUP', 'STORE_PICKUP', 'SELF_PICKUP', 'TAKEAWAY'].includes(mode);
}

export const OnlineStoreView: React.FC<{ initialTab?: StoreTab }> = ({ initialTab }) => {
  const [activeTab, setActiveTab] = useState<StoreTab>(() => {
    const state = useUIStore.getState();
    const restored =
      state.pendingScrollRestore?.route === state.currentRoute
        ? state.pendingScrollRestore.subTab
        : state.routeHistory[state.routeHistory.length - 1]?.route === state.currentRoute
          ? state.routeHistory[state.routeHistory.length - 1]?.subTab
          : undefined;
    if (restored === 'designer' || restored === 'catalog' || restored === 'orders') {
      return restored;
    }
    return initialTab || 'designer';
  });
  const [ordersSubView, setOrdersSubView] = useState<OrdersSubView>('queue');
  const [detailOrder, setDetailOrder] = useState<OnlineStoreOrder | null>(null);
  const [fulfillmentGuardMsg, setFulfillmentGuardMsg] = useState('');
  const waState = useWhatsAppLiveStatus();
  const { toast, showToast } = useMarketingToast();
  const branding = useBusinessBranding();
  const openWhatsAppShare = useWhatsAppShareStore((s) => s.openWhatsAppShare);
  const { getVal, getNum, setSetting } = useAppSettingsStore();
  const setCurrentRoute = useUIStore((s) => s.setCurrentRoute);
  const setCurrentSubTab = useUIStore((s) => s.setCurrentSubTab);
  const pendingScrollRestore = useUIStore((s) => s.pendingScrollRestore);
  const highlightedOnlineOrderNumber = useUIStore((s) => s.highlightedOnlineOrderNumber);
  const initialSnap = useMemo(() => getInitialRouteSnapshot(), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const prevInitialTabRef = useRef<StoreTab | undefined>(initialTab);
  const setHighlightedOnlineOrderNumber = useUIStore((s) => s.setHighlightedOnlineOrderNumber);
  const [activeHighlightedCode, setActiveHighlightedCode] = useState<string | null>(null);

  const previewWidthPx = Math.min(420, Math.max(260, getNum('store_live_phone_preview_width', 310)));

  // Config & Public Share URLs
  const [config, setConfig] = useState<OnlineStoreConfig | null>(null);
  const [shareUrls, setShareUrls] = useState<{
    previewUrl: string;
    hostedUrl: string;
    compactLinkUrl: string;
    driveDirectUrl: string;
    defaultPagesBaseUrl: string;
    qrDataUrl: string;
  }>({
    previewUrl: '',
    hostedUrl: '',
    compactLinkUrl: '',
    driveDirectUrl: '',
    defaultPagesBaseUrl: '',
    qrDataUrl: '',
  });
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [justPublished, setJustPublished] = useState(false);
  const [hasUnpublishedCatalogChanges, setHasUnpublishedCatalogChanges] = useState(false);
  const [editingBrand, setEditingBrand] = useState(false);
  const [editingOrdering, setEditingOrdering] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState(false);
  const [showCustomDomain, setShowCustomDomain] = useState(false);
  const [showRelayConfig, setShowRelayConfig] = useState(false);
  const [relayLastChecked, setRelayLastChecked] = useState('');
  const [ordersPrintTarget, setOrdersPrintTarget] = useState<PrintPreviewTarget | null>(null);

  // Catalog Items & Multi-Select Bulk State
  const [items, setItems] = useState<OnlineStoreItemRow[]>([]);
  const [itemSearch, setItemSearch] = useState(
    () => (typeof initialSnapFilters?.itemSearch === 'string' ? initialSnapFilters.itemSearch : '')
  );
  const [itemCategory, setItemCategory] = useState(
    () => (typeof initialSnapFilters?.itemCategory === 'string' ? initialSnapFilters.itemCategory : 'ALL')
  );
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>(() => {
    const vf = initialSnapFilters?.visibilityFilter;
    return vf === 'VISIBLE' || vf === 'HIDDEN' || vf === 'FEATURED' ? vf : 'ALL';
  });
  const [selectedCatalogIds, setSelectedCatalogIds] = useState<number[]>([]);
  const [bulkDiscountPct, setBulkDiscountPct] = useState('10');
  const [itemEdits, setItemEdits] = useState<
    Record<number, { priceOverride: string; badgeText: string; tileColor?: string }>
  >({});
  const [orderSyncState, setOrderSyncState] = useState<Record<number, boolean>>({});

  // Interactive Live Phone Preview State
  const [phoneSearch, setPhoneSearch] = useState('');
  const [phoneCategory, setPhoneCategory] = useState('ALL');
  const [phoneCart, setPhoneCart] = useState<Record<number, number>>({});

  // Orders Inbox & Date Range Filter
  const [orders, setOrders] = useState<OnlineStoreOrder[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState(
    () => (typeof initialSnapFilters?.orderStatusFilter === 'string' ? initialSnapFilters.orderStatusFilter : 'ALL')
  );
  const [orderDatePreset, setOrderDatePreset] = useState<string>(() =>
    typeof initialSnapFilters?.orderDatePreset === 'string'
      ? initialSnapFilters.orderDatePreset
      : getVal('store_default_orders_date_filter', 'ALL')
  );
  const [orderDateFrom, setOrderDateFrom] = useState<string>(() =>
    typeof initialSnapFilters?.orderDateFrom === 'string'
      ? initialSnapFilters.orderDateFrom
      : getOrderPresetBounds(getVal('store_default_orders_date_filter', 'ALL')).start
  );
  const [orderDateTo, setOrderDateTo] = useState<string>(() =>
    typeof initialSnapFilters?.orderDateTo === 'string'
      ? initialSnapFilters.orderDateTo
      : getOrderPresetBounds(getVal('store_default_orders_date_filter', 'ALL')).end
  );
  const [orderSearch, setOrderSearch] = useState(
    () => (typeof initialSnapFilters?.orderSearch === 'string' ? initialSnapFilters.orderSearch : '')
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    subTab: activeTab,
    filters: {
      ordersSubView,
      orderStatusFilter,
      orderDatePreset,
      orderDateFrom,
      orderDateTo,
      orderSearch,
      itemSearch,
      itemCategory,
      visibilityFilter,
    },
    onRestore: (snap) => {
      if (snap.subTab === 'designer' || snap.subTab === 'catalog' || snap.subTab === 'orders') {
        setActiveTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (f.ordersSubView === 'queue' || f.ordersSubView === 'logs') setOrdersSubView(f.ordersSubView);
      if (typeof f.orderStatusFilter === 'string') setOrderStatusFilter(f.orderStatusFilter);
      if (typeof f.orderDatePreset === 'string') setOrderDatePreset(f.orderDatePreset);
      if (typeof f.orderDateFrom === 'string') setOrderDateFrom(f.orderDateFrom);
      if (typeof f.orderDateTo === 'string') setOrderDateTo(f.orderDateTo);
      if (typeof f.orderSearch === 'string') setOrderSearch(f.orderSearch);
      if (typeof f.itemSearch === 'string') setItemSearch(f.itemSearch);
      if (typeof f.itemCategory === 'string') setItemCategory(f.itemCategory);
      if (f.visibilityFilter === 'ALL' || f.visibilityFilter === 'VISIBLE' || f.visibilityFilter === 'HIDDEN' || f.visibilityFilter === 'FEATURED') {
        setVisibilityFilter(f.visibilityFilter);
      }
    },
  });
  const [showImportTextModal, setShowImportTextModal] = useState(false);
  const [pasteOrderText, setPasteOrderText] = useState('');
  const [showManualOrderModal, setShowManualOrderModal] = useState(false);
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualPayMode, setManualPayMode] = useState<'COD' | 'UPI' | 'PAY_LATER'>('COD');
  const [manualItems, setManualItems] = useState<OnlineStoreOrderItem[]>([
    { item_id: null, item_name: '', qty: 1, rate: 0, amount: 0 },
  ]);

  // Scoped Store Sync Logs
  const [syncLogs, setSyncLogs] = useState<OnlineStoreSyncLog[]>([]);

  useOverlayFocusRestore(
    Boolean(detailOrder || showImportTextModal || showManualOrderModal || ordersPrintTarget),
    captureForOverlay,
    restoreAfterOverlay,
    detailOrder?.converted_txn_id || detailOrder?.order_code
  );
  useEscapeKeyDismiss(Boolean(detailOrder), () => setDetailOrder(null));
  useEscapeKeyDismiss(showImportTextModal, () => setShowImportTextModal(false));
  useEscapeKeyDismiss(showManualOrderModal, () => setShowManualOrderModal(false));

  const loadAllStoreData = useCallback(async () => {
    const [cfgRes, itemRows, urlRes, orderRows, logRows] = await Promise.all([
      window.api.getOnlineStoreConfig(),
      window.api.listOnlineStoreItems(),
      window.api.getOnlineStoreShareUrls(),
      window.api.listOnlineStoreOrders(),
      window.api.listOnlineStoreSyncLogs(150),
    ]);

    if (cfgRes?.success && cfgRes.config) setConfig(cfgRes.config);
    if (Array.isArray(itemRows)) setItems(itemRows);
    if (urlRes?.success) {
      setShareUrls({
        previewUrl: urlRes.previewUrl || '',
        hostedUrl: urlRes.hostedUrl || '',
        compactLinkUrl: urlRes.compactLinkUrl || '',
        driveDirectUrl: urlRes.driveDirectUrl || '',
        defaultPagesBaseUrl: urlRes.defaultPagesBaseUrl || '',
        qrDataUrl: urlRes.qrDataUrl || '',
      });
    }
    if (Array.isArray(orderRows)) setOrders(orderRows);
    if (Array.isArray(logRows)) setSyncLogs(logRows);
  }, []);

  useEffect(() => {
    void loadAllStoreData();
    const unsubWa = window.api.onWhatsAppStoreOrderReceived((newOrder) => {
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.order_id !== newOrder.order_id)]);
      showToast(
        'success',
        `New WhatsApp Order ${newOrder.order_code} from ${newOrder.customer_name} (${getActiveCurrencySymbol()}${newOrder.total_amount.toFixed(2)})!`
      );
      void window.api.listOnlineStoreSyncLogs(150).then((rows) => {
        if (Array.isArray(rows)) setSyncLogs(rows);
      });
    });

    const unsubWeb = window.api.onStoreNewOrders?.((payload) => {
      const incoming = payload?.orders || [];
      if (incoming.length > 0) {
        setOrders((prev) => {
          const existingIds = new Set(incoming.map((o) => o.order_id));
          return [...incoming, ...prev.filter((o) => !existingIds.has(o.order_id))];
        });
        showToast(
          'success',
          `Received ${incoming.length} new Direct Website Order${incoming.length > 1 ? 's' : ''} (${incoming[0].order_code})!`
        );
        void window.api.listOnlineStoreSyncLogs(150).then((rows) => {
          if (Array.isArray(rows)) setSyncLogs(rows);
        });
      }
    });

    const unsubOrdersUpdated = window.api.onStoreOrdersUpdated?.(() => {
      void window.api.listOnlineStoreOrders().then((rows) => {
        if (Array.isArray(rows)) setOrders(rows);
      });
    });

    return () => {
      unsubWa();
      unsubWeb?.();
      unsubOrdersUpdated?.();
    };
  }, [loadAllStoreData, showToast]);

  useEffect(() => {
    if (prevInitialTabRef.current !== initialTab) {
      prevInitialTabRef.current = initialTab;
      if (initialTab) {
        setActiveTab(initialTab);
      }
    }
  }, [initialTab]);

  useEffect(() => {
    const restored = pendingScrollRestore?.subTab;
    if (restored === 'designer' || restored === 'catalog' || restored === 'orders') {
      setActiveTab(restored);
    }
  }, [pendingScrollRestore]);

  useEffect(() => {
    setCurrentSubTab(activeTab);
  }, [activeTab, setCurrentSubTab]);

  useEffect(() => {
    if (!highlightedOnlineOrderNumber) return;
    setActiveTab('orders');
    setOrdersSubView('queue');
    setOrderStatusFilter('ALL');
    setOrderDatePreset('ALL');
    setOrderSearch('');
    setActiveHighlightedCode(highlightedOnlineOrderNumber);

    let cancelled = false;
    void window.api.listOnlineStoreOrders().then((rows) => {
      if (!cancelled && Array.isArray(rows)) setOrders(rows);
    });

    const scrollTimer = window.setTimeout(() => {
      const targetEl = document.getElementById(`online-order-${highlightedOnlineOrderNumber}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 180);

    const clearTimer = window.setTimeout(() => {
      setActiveHighlightedCode((cur) => (cur === highlightedOnlineOrderNumber ? null : cur));
      setHighlightedOnlineOrderNumber(null);
    }, 6500);

    return () => {
      cancelled = true;
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedOnlineOrderNumber, setHighlightedOnlineOrderNumber]);

  const handleSyncWebsiteOrdersNow = async () => {
    setBusyAction('syncOrders');
    try {
      const res = await window.api.syncOnlineStoreOrdersNow();
      if (res.lastCheckedAt) setRelayLastChecked(res.lastCheckedAt);
      if (res.importedCount > 0) {
        await loadAllStoreData();
        showToast(
          'success',
          `Synced ${res.importedCount} new website order${res.importedCount > 1 ? 's' : ''} from cloud relay!`
        );
      } else if (res.success) {
        showToast('success', 'Website Order Relay checked — no new pending orders.');
      } else {
        showToast('error', res.error || 'Relay unreachable (offline billing unaffected).');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const categories = useMemo(() => {
    const set = new Set<string>();
    items.forEach((it) => set.add(it.category_name || 'General'));
    return ['ALL', ...Array.from(set).sort()];
  }, [items]);

  const filteredCatalogItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return items.filter((it) => {
      if (itemCategory !== 'ALL' && it.category_name !== itemCategory) return false;
      if (visibilityFilter === 'VISIBLE' && !it.is_visible) return false;
      if (visibilityFilter === 'HIDDEN' && it.is_visible) return false;
      if (visibilityFilter === 'FEATURED' && !it.is_featured) return false;
      if (!q) return true;
      return (
        it.item_name.toLowerCase().includes(q) ||
        it.item_code.toLowerCase().includes(q) ||
        it.category_name.toLowerCase().includes(q)
      );
    });
  }, [items, itemSearch, itemCategory, visibilityFilter]);

  const phonePreviewItems = useMemo(() => {
    const q = phoneSearch.trim().toLowerCase();
    return items
      .filter((it) => it.is_visible)
      .filter((it) => {
        if (phoneCategory === 'FEATURED') return it.is_featured;
        if (phoneCategory !== 'ALL' && it.category_name !== phoneCategory) return false;
        return true;
      })
      .filter((it) => !q || it.item_name.toLowerCase().includes(q))
      .slice(0, 24);
  }, [items, phoneSearch, phoneCategory]);

  const phoneCartSummary = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const [idStr, qty] of Object.entries(phoneCart)) {
      const found = items.find((it) => String(it.item_id) === idStr);
      if (found && qty > 0) {
        count += qty;
        total += qty * found.effective_price;
      }
    }
    return { count, total };
  }, [phoneCart, items]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    const { start, end } =
      orderDatePreset === 'CUSTOM'
        ? { start: orderDateFrom || '', end: orderDateTo || '' }
        : getOrderPresetBounds(orderDatePreset);

    return orders.filter((o) => {
      if (orderStatusFilter !== 'ALL') {
        const st = String(o.status || 'PLACED').toUpperCase();
        if (orderStatusFilter === 'PLACED' && st !== 'PLACED' && st !== 'NEW') return false;
        if (orderStatusFilter === 'ACCEPTED' && st !== 'ACCEPTED' && st !== 'CONFIRMED') return false;
        if (
          orderStatusFilter === 'PACKED_DISPATCHED' &&
          st !== 'PACKED_DISPATCHED' &&
          st !== 'DISPATCHED'
        )
          return false;
        if (
          !['PLACED', 'ACCEPTED', 'PACKED_DISPATCHED'].includes(orderStatusFilter) &&
          st !== orderStatusFilter
        )
          return false;
      }
      const ordDate = String(o.created_at || '').slice(0, 10);
      if (start && ordDate && ordDate < start) return false;
      if (end && ordDate && ordDate > end) return false;
      if (!q) return true;
      return (
        o.order_code.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.customer_phone.includes(q) ||
        o.customer_address.toLowerCase().includes(q) ||
        String(o.linked_sale_order_ref || '').toLowerCase().includes(q)
      );
    });
  }, [orders, orderStatusFilter, orderSearch, orderDatePreset, orderDateFrom, orderDateTo]);

  const orderKpis = useMemo(() => {
    const activeOrders = filteredOrders.filter((o) => o.status !== 'CANCELLED');
    const placedCount = filteredOrders.filter((o) => o.status === 'PLACED' || o.status === 'NEW').length;
    const inProgressCount = filteredOrders.filter(
      (o) =>
        o.status === 'ACCEPTED' ||
        o.status === 'CONFIRMED' ||
        o.status === 'PACKED_DISPATCHED' ||
        o.status === 'DISPATCHED'
    ).length;
    const completedCount = filteredOrders.filter(
      (o) => o.status === 'DELIVERED' || o.status === 'CONVERTED'
    ).length;
    const revenue = activeOrders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0);
    const avgOrderValue = activeOrders.length > 0 ? revenue / activeOrders.length : 0;
    const fulfillmentRate =
      activeOrders.length > 0 ? Math.round((completedCount / activeOrders.length) * 1000) / 10 : 0;
    const pendingActionCount = placedCount + inProgressCount;
    return {
      placedCount,
      inProgressCount,
      completedCount,
      pendingActionCount,
      orderCount: filteredOrders.length,
      activeOrderCount: activeOrders.length,
      avgOrderValue,
      fulfillmentRate,
      revenue,
    };
  }, [filteredOrders]);

  const openOnlineOrdersAnalytics = () => {
    const bounds =
      orderDatePreset === 'CUSTOM'
        ? { start: orderDateFrom || undefined, end: orderDateTo || undefined }
        : getOrderPresetBounds(orderDatePreset);
    useUIStore.getState().openPageAnalytics({
      module: 'ONLINE_ORDERS',
      title: 'Online Store Orders Analytics',
      subtitle: 'Storefront & WhatsApp order revenue, fulfillment conversion, and customer queue',
      sourceRoute: 'online-store-orders',
      sourceLabel: 'Online Orders',
      dateFrom: bounds.start,
      dateTo: bounds.end,
      statusFilter: orderStatusFilter,
    });
  };

  const handleExportOnlineOrdersExcel = () => {
    const exportRows = filteredOrders.map((o) => {
      const itemListStr = (o.items || [])
        .map((it) => `${it.item_name} x${it.qty}`)
        .join(', ');
      const d = String(o.created_at || '').slice(0, 10);
      const tm = formatVoucherTime(o.created_at);
      return {
        'Order Code': o.order_code,
        Date: formatVoucherDateShort(d),
        Time: tm || '-',
        'Customer Name': o.customer_name,
        Phone: o.customer_phone || '-',
        Address: o.customer_address || '-',
        'Items Summary': itemListStr || '-',
        'Payment Mode': o.payment_mode,
        Status: o.status,
        'Linked Bill / SO': o.converted_ref_number || o.linked_sale_order_ref || '-',
        [`Total (${getActiveCurrencySymbol()})`]: Number(o.total_amount || 0),
      };
    });
    const bounds =
      orderDatePreset === 'CUSTOM'
        ? { start: orderDateFrom || 'All', end: orderDateTo || 'Today' }
        : getOrderPresetBounds(orderDatePreset);
    exportReportToExcel(`Online_Orders_${bounds.start || 'All'}_to_${bounds.end || 'Today'}`, [
      { name: 'Online Orders', data: exportRows },
    ]);
    showToast('success', `Exported ${exportRows.length} online order(s) to Excel.`);
  };

  const handlePrintOnlineOrders = () => {
    const bounds =
      orderDatePreset === 'CUSTOM'
        ? { start: orderDateFrom || 'All Time', end: orderDateTo || toLocalYMD(new Date()) }
        : getOrderPresetBounds(orderDatePreset);
    setOrdersPrintTarget({
      kind: 'report',
      report: {
        title: 'ONLINE STORE ORDERS REGISTER',
        dateRange: `${bounds.start || 'All Time'} to ${bounds.end || toLocalYMD(new Date())}`,
        summaryCards: [
          { label: 'Total Orders', value: `${orderKpis.orderCount}` },
          {
            label: 'Total Revenue',
            value: `${getActiveCurrencySymbol()}${orderKpis.revenue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Fulfillment Rate',
            value: `${orderKpis.fulfillmentRate}%`,
          },
          {
            label: 'Pending Action',
            value: `${orderKpis.pendingActionCount}`,
          },
        ],
        columns: [
          { key: 'code', label: 'Order #', isMono: true },
          { key: 'date', label: 'Date & Time', isMono: true },
          { key: 'customer', label: 'Customer' },
          { key: 'phone', label: 'Phone', isMono: true },
          { key: 'status', label: 'Status' },
          { key: 'total', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: filteredOrders.map((o) => {
          const d = String(o.created_at || '').slice(0, 10);
          const tm = formatVoucherTime(o.created_at);
          return {
            code: o.order_code,
            date: tm ? `${formatVoucherDateShort(d)} ${tm}` : formatVoucherDateShort(d),
            customer: o.customer_name,
            phone: o.customer_phone || '-',
            status: o.status.replace(/_/g, ' '),
            total: `${getActiveCurrencySymbol()}${Number(o.total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          };
        }),
        totalsRow: {
          customer: 'TOTAL (NON-CANCELLED)',
          total: `${getActiveCurrencySymbol()}${orderKpis.revenue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
        },
      },
    });
  };

  const visibleCount = useMemo(() => items.filter((i) => i.is_visible).length, [items]);
  const publicShareLink = shareUrls.hostedUrl || shareUrls.compactLinkUrl || shareUrls.defaultPagesBaseUrl;

  const handleSaveConfig = async (overrideCfg?: OnlineStoreConfig, quiet = false) => {
    const payload = overrideCfg || config;
    if (!payload) return;
    setBusyAction('saveConfig');
    try {
      const res = await window.api.saveOnlineStoreConfig(payload);
      if (res.success && res.config) {
        setConfig(res.config);
        const urlRes = await window.api.getOnlineStoreShareUrls();
        if (urlRes?.success) {
          setShareUrls({
            previewUrl: urlRes.previewUrl || '',
            hostedUrl: urlRes.hostedUrl || '',
            compactLinkUrl: urlRes.compactLinkUrl || '',
            driveDirectUrl: urlRes.driveDirectUrl || '',
            defaultPagesBaseUrl: urlRes.defaultPagesBaseUrl || '',
            qrDataUrl: urlRes.qrDataUrl || '',
          });
        }
        if (!quiet) showToast('success', 'Online Store settings & live URL updated.');
      } else if (!quiet) {
        showToast('error', res.error || 'Could not save store configuration.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublishStore = async (customSuccessMessage?: unknown) => {
    setBusyAction('publish');
    try {
      if (config) {
        const saveRes = await window.api.saveOnlineStoreConfig(config);
        if (saveRes.success && saveRes.config) {
          setConfig(saveRes.config);
        }
      }
      const res = await window.api.publishOnlineStoreToDrive();
      await loadAllStoreData();
      if (res.success) {
        setJustPublished(true);
        setHasUnpublishedCatalogChanges(false);
        const toastMsg =
          typeof customSuccessMessage === 'string' && customSuccessMessage.trim()
            ? customSuccessMessage
            : res.cloudSynced
              ? `Synced ${res.itemsCount} live items to Cloudflare D1${res.driveSynced ? ' & Google Drive' : ''} — permanent QR link is up to date!`
              : `Published ${res.itemsCount} items (${res.driveSynced ? 'Google Drive mirror synced' : 'link ready'})!`;
        showToast('success', toastMsg);
      } else {
        showToast('error', res.error || 'Publish failed.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  /** Refreshes catalog/stock/prices from SQLite and republishes immediately to the live storefront. */
  const handleSyncCatalogAndPublish = async () => {
    if (busyAction !== null) return;
    setBusyAction('catalogSync');
    try {
      // Flush any unsaved inline row price/badge/color edits into SQLite before refreshing & publishing
      const dirtyEntries = Object.entries(itemEdits);
      for (const [idStr, draft] of dirtyEntries) {
        const itemId = Number(idStr);
        if (!Number.isFinite(itemId)) continue;
        const overrideVal = draft.priceOverride.trim() !== '' ? Number(draft.priceOverride) : null;
        await window.api.updateOnlineStoreItemConfig({
          itemId,
          storePriceOverride:
            Number.isFinite(overrideVal) && Number(overrideVal) > 0 ? overrideVal : null,
          badgeText: draft.badgeText,
          ...(draft.tileColor !== undefined ? { tileColor: draft.tileColor } : {}),
        });
      }
      if (dirtyEntries.length > 0) {
        setItemEdits({});
      }

      if (config) {
        const saveRes = await window.api.saveOnlineStoreConfig(config);
        if (saveRes.success && saveRes.config) {
          setConfig(saveRes.config);
        }
      }

      // Reload latest SQLite items, stock quantities, and prices first
      await loadAllStoreData();

      // Republish catalog & store config live to Cloudflare Worker / Google Drive
      const pubRes = await window.api.publishOnlineStoreToDrive();
      await loadAllStoreData();

      if (pubRes.success) {
        setJustPublished(true);
        setHasUnpublishedCatalogChanges(false);
        showToast('success', 'Catalog synced & published live to Online Store');
      } else {
        setHasUnpublishedCatalogChanges(true);
        setJustPublished(false);
        showToast(
          'error',
          `Local SQLite stock & prices refreshed, but live publish failed: ${
            pubRes.error || 'Verify internet connection or Google Drive sign-in, then click Sync again.'
          }`
        );
      }
    } catch (err: any) {
      setHasUnpublishedCatalogChanges(true);
      showToast(
        'error',
        err?.message || 'Catalog sync interrupted. Verify connection and click Sync again.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const finalizeBulkCatalogUpdate = async (localMessage: string) => {
    await loadAllStoreData();
    try {
      const pubRes = await window.api.publishOnlineStoreToDrive();
      if (pubRes.success) {
        setJustPublished(true);
        setHasUnpublishedCatalogChanges(false);
        await loadAllStoreData();
        showToast('success', `${localMessage} Synced & published live to Online Store.`);
        return;
      }
    } catch {
      // Fall through to mark pending live sync cleanly
    }
    setJustPublished(false);
    setHasUnpublishedCatalogChanges(true);
    showToast('info', `${localMessage} Unpublished changes — click Sync to publish live.`);
  };

  const handleSelectedBulkUpdate = async (action: {
    isVisible?: boolean;
    isFeatured?: boolean;
    discountPct?: number;
    clearPriceOverride?: boolean;
  }) => {
    if (selectedCatalogIds.length === 0) return;
    setBusyAction('bulkCatalog');
    try {
      const res = await window.api.bulkUpdateOnlineStoreItems({
        itemIds: selectedCatalogIds,
        ...action,
      });
      if (res.success) {
        await finalizeBulkCatalogUpdate(
          `Updated ${res.updated || selectedCatalogIds.length} selected store items.`
        );
      } else {
        showToast('error', res.error || 'Bulk update failed.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyPublicLink = async () => {
    if (!publicShareLink) return;
    await navigator.clipboard.writeText(publicShareLink);
    setCopiedFlag(true);
    setTimeout(() => setCopiedFlag(false), 2000);
    showToast('success', 'Public Storefront HTTPS link copied — ready to share on WhatsApp!');
  };

  const handleOpenPublicStore = async () => {
    setBusyAction('openPublic');
    try {
      const res = await window.api.openPublicOnlineStore();
      if (!res.success) {
        showToast('error', res.error || 'Could not open storefront URL.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareStoreWhatsApp = () => {
    const storeTitle = config?.store_name || branding.businessName;
    openWhatsAppShare({
      documentType: 'REPORT',
      title: `${storeTitle} — 24x7 Online Storefront`,
      defaultMessage: `🛍️ *Shop Online with ${storeTitle}!*\n${
        config?.tagline ? `${config.tagline}\n` : ''
      }\nBrowse live prices, check stock & send your order directly on WhatsApp:\n${publicShareLink}\n\n${
        config?.delivery_eta ? `🚚 Delivery: ${config.delivery_eta}\n` : ''
      }${config?.upi_id ? `💳 UPI Accepted: ${config.upi_id}` : ''}`,
    });
  };

  const handleDownloadQrStandee = async () => {
    if (!shareUrls.qrDataUrl || !config) return;
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1150;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const accent = config.theme_color || '#4F46E5';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Top Header Banner
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, canvas.width, 250);

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.font = '800 44px Inter, sans-serif';
    ctx.fillText(config.store_name.slice(0, 28), 450, 105);

    ctx.font = '500 22px Inter, sans-serif';
    ctx.globalAlpha = 0.92;
    ctx.fillText((config.tagline || 'Scan QR to Browse Catalog & Order on WhatsApp').slice(0, 56), 450, 158);
    ctx.globalAlpha = 1;

    // Badge Pill
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.roundRect(275, 185, 350, 42, 21);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px Inter, sans-serif';
    ctx.fillText('24x7 WHATSAPP ONLINE STORE', 450, 212);

    // QR Code Card
    const img = new Image();
    img.src = shareUrls.qrDataUrl;
    await new Promise((r) => {
      img.onload = r;
      img.onerror = r;
    });
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(190, 310, 520, 520, 28);
    ctx.stroke();
    ctx.drawImage(img, 225, 345, 450, 450);

    // Footer Instructions
    ctx.fillStyle = '#0F172A';
    ctx.font = '800 30px Inter, sans-serif';
    ctx.fillText('SCAN TO BROWSE & ORDER', 450, 900);

    ctx.fillStyle = '#475569';
    ctx.font = '600 21px Inter, sans-serif';
    const badges = [
      config.accept_cod ? 'Cash on Delivery' : '',
      config.accept_upi ? 'UPI QR Pay' : '',
      config.delivery_eta || '',
    ]
      .filter(Boolean)
      .join('  •  ');
    ctx.fillText(badges, 450, 950);

    if (config.whatsapp_number) {
      ctx.fillStyle = accent;
      ctx.font = '700 24px Inter, sans-serif';
      ctx.fillText(`WhatsApp Order Desk: +${config.whatsapp_number}`, 450, 1015);
    }

    const link = document.createElement('a');
    link.download = `${config.store_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-qr-standee.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('success', 'High-DPI Store QR Standee PNG downloaded!');
  };

  // Catalog Bulk Operations
  const handleBulkQuickAction = async (mode: 'ALL' | 'IN_STOCK' | 'HIDE_OOS' | 'RESET_PRICES') => {
    if (items.length === 0) return;
    setBusyAction('bulkCatalog');
    try {
      let localMsg = '';
      if (mode === 'ALL') {
        await window.api.bulkOnlineStoreVisibility({
          itemIds: items.map((i) => i.item_id),
          isVisible: true,
        });
        localMsg = `All ${items.length} items enabled in Online Store.`;
      } else if (mode === 'IN_STOCK') {
        const inStockIds = items.filter((i) => i.stock_qty > 0).map((i) => i.item_id);
        const oosIds = items.filter((i) => i.stock_qty <= 0).map((i) => i.item_id);
        if (inStockIds.length > 0) {
          await window.api.bulkOnlineStoreVisibility({ itemIds: inStockIds, isVisible: true });
        }
        if (oosIds.length > 0) {
          await window.api.bulkOnlineStoreVisibility({ itemIds: oosIds, isVisible: false });
        }
        localMsg = `Showing ${inStockIds.length} in-stock items; hidden ${oosIds.length} out-of-stock.`;
      } else if (mode === 'HIDE_OOS') {
        const oosIds = items.filter((i) => i.stock_qty <= 0).map((i) => i.item_id);
        await window.api.bulkOnlineStoreVisibility({ itemIds: oosIds, isVisible: false });
        localMsg = `Hidden ${oosIds.length} out-of-stock items.`;
      } else if (mode === 'RESET_PRICES') {
        for (const it of items.filter((x) => x.store_price_override != null)) {
          await window.api.updateOnlineStoreItemConfig({
            itemId: it.item_id,
            storePriceOverride: null,
          });
        }
        setItemEdits({});
        localMsg = 'Reset all storefront overrides to ERP Sale Price.';
      }
      await finalizeBulkCatalogUpdate(localMsg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleItemProp = async (
    item: OnlineStoreItemRow,
    prop: 'isVisible' | 'isFeatured'
  ) => {
    const nextVal = prop === 'isVisible' ? !item.is_visible : !item.is_featured;
    const res = await window.api.updateOnlineStoreItemConfig({
      itemId: item.item_id,
      ...(prop === 'isVisible' ? { isVisible: nextVal } : { isFeatured: nextVal }),
    });
    if (res.success && res.item) {
      setItems((prev) => prev.map((r) => (r.item_id === item.item_id ? res.item! : r)));
      setJustPublished(false);
      setHasUnpublishedCatalogChanges(true);
    }
  };

  const handleSaveItemRow = async (item: OnlineStoreItemRow) => {
    const draft = itemEdits[item.item_id];
    const overrideVal =
      draft && draft.priceOverride.trim() !== '' ? Number(draft.priceOverride) : null;
    const badgeVal = draft ? draft.badgeText : item.badge_text;
    const tileColorVal = draft?.tileColor !== undefined ? draft.tileColor : item.tile_color || '';
    const res = await window.api.updateOnlineStoreItemConfig({
      itemId: item.item_id,
      storePriceOverride:
        Number.isFinite(overrideVal) && Number(overrideVal) > 0 ? overrideVal : null,
      badgeText: badgeVal,
      tileColor: tileColorVal,
    });
    if (res.success && res.item) {
      setItems((prev) => prev.map((r) => (r.item_id === item.item_id ? res.item! : r)));
      setItemEdits((prev) => {
        const next = { ...prev };
        delete next[item.item_id];
        return next;
      });
      setJustPublished(false);
      setHasUnpublishedCatalogChanges(true);
      showToast('success', `Saved storefront config for ${item.item_name} — click Sync to publish live.`);
    }
  };

  const handleQuickTileColor = async (item: OnlineStoreItemRow, colorHex: string) => {
    const draft = itemEdits[item.item_id];
    setItemEdits((m) => ({
      ...m,
      [item.item_id]: {
        priceOverride: draft?.priceOverride ?? (item.store_price_override != null ? String(item.store_price_override) : ''),
        badgeText: draft?.badgeText ?? item.badge_text,
        tileColor: colorHex,
      },
    }));
    const res = await window.api.updateOnlineStoreItemConfig({
      itemId: item.item_id,
      tileColor: colorHex,
    });
    if (res.success && res.item) {
      setItems((prev) => prev.map((r) => (r.item_id === item.item_id ? res.item! : r)));
      setJustPublished(false);
      setHasUnpublishedCatalogChanges(true);
    }
  };

  // Order Operations
  const handleImportOrderText = async () => {
    if (!pasteOrderText.trim()) return;
    setBusyAction('importOrder');
    try {
      const res = await window.api.importOnlineStoreOrderText({
        rawMessage: pasteOrderText,
      });
      if (res.success && res.order) {
        setShowImportTextModal(false);
        setPasteOrderText('');
        await loadAllStoreData();
        showToast('success', `Imported order ${res.order.order_code}!`);
      } else {
        showToast('error', res.error || 'Could not parse order message.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateManualOrder = async () => {
    const validItems = manualItems.filter((it) => it.item_name.trim() && Number(it.qty) > 0);
    if (!manualName.trim() || validItems.length === 0) {
      showToast('error', 'Enter customer name and at least one item.');
      return;
    }
    setBusyAction('manualOrder');
    try {
      const res = await window.api.createManualOnlineStoreOrder({
        customerName: manualName,
        customerPhone: manualPhone,
        customerAddress: manualAddress,
        paymentMode: manualPayMode,
        items: validItems.map((it) => ({
          ...it,
          amount: Math.round(Number(it.qty) * Number(it.rate) * 100) / 100,
        })),
      });
      if (res.success && res.order) {
        setShowManualOrderModal(false);
        setManualName('');
        setManualPhone('');
        setManualAddress('');
        setManualItems([{ item_id: null, item_name: '', qty: 1, rate: 0, amount: 0 }]);
        await loadAllStoreData();
        showToast('success', `Recorded order ${res.order.order_code}!`);
      } else {
        showToast('error', res.error || 'Failed to save manual order.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleFulfillment = async (field: 'accept_delivery' | 'accept_pickup') => {
    if (!config) return;
    let nextDelivery = config.accept_delivery !== false;
    let nextPickup = config.accept_pickup !== false;
    setFulfillmentGuardMsg('');

    if (field === 'accept_delivery') {
      nextDelivery = !nextDelivery;
      if (!nextDelivery && !nextPickup) {
        nextPickup = true;
        setFulfillmentGuardMsg(
          'At least one fulfillment mode is required — Store Pickup was kept enabled automatically.'
        );
      }
    } else {
      nextPickup = !nextPickup;
      if (!nextPickup && !nextDelivery) {
        setFulfillmentGuardMsg(
          'At least one fulfillment mode must stay enabled — Home Delivery remains active.'
        );
        return;
      }
    }

    const updated = { ...config, accept_delivery: nextDelivery, accept_pickup: nextPickup };
    setConfig(updated);
    setBusyAction('saveConfig');
    try {
      const saveRes = await window.api.saveOnlineStoreConfig(updated);
      if (saveRes.success && saveRes.config) setConfig(saveRes.config);
      const pubRes = await window.api.publishOnlineStoreToDrive();
      if (pubRes.success && pubRes.cloudSynced) {
        showToast('success', 'Fulfillment modes updated & synced live to Cloudflare D1 storefront!');
      } else {
        showToast('success', 'Fulfillment setting saved (click Publish when online to sync storefront).');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleOrderStatusChange = async (
    order: OnlineStoreOrder,
    status: OnlineStoreOrderStatus,
    sendConfirmation = false,
    extra?: { paymentReceived?: boolean; gstBillSent?: boolean }
  ) => {
    setBusyAction(`status-${order.order_id}-${status}`);
    try {
      const res = await window.api.updateOnlineStoreOrderStatus({
        orderId: order.order_id,
        status,
        paymentReceived: extra?.paymentReceived,
        gstBillSent: extra?.gstBillSent,
      });
      if (res.success && res.order) {
        setOrders((prev) => prev.map((o) => (o.order_id === order.order_id ? res.order! : o)));
        if (typeof res.syncedToCustomer === 'boolean') {
          setOrderSyncState((m) => ({ ...m, [order.order_id]: res.syncedToCustomer! }));
        }
        if (detailOrder?.order_id === order.order_id) {
          setDetailOrder(res.order);
        }
        const isPickup = isStorePickupOrder(order);
        const friendlyStatus =
          status === 'ACCEPTED'
            ? 'Accepted'
            : status === 'PACKED_DISPATCHED'
              ? isPickup
                ? 'Packed & Ready for Pickup'
                : 'Packed & Dispatched'
              : status === 'DELIVERED'
                ? isPickup
                  ? 'Picked Up & Paid'
                  : 'Delivery Completed (Payment Received & GST Bill Sent)'
                : status;
        showToast(
          'success',
          res.syncedToCustomer === false
            ? `Order ${order.order_code} → ${friendlyStatus} (saved locally; storefront sync queued — click Retry when online).`
            : `Order ${order.order_code} → ${friendlyStatus} (Synced live to Customer)!`
        );

        if (sendConfirmation && order.customer_phone) {
          const msg = `Hello *${order.customer_name}*,\n\nYour Online Store Order *${order.order_code}* with *${config?.store_name || branding.businessName}* is now *${friendlyStatus}*!\nOrder Total: ${getActiveCurrencySymbol()}${order.total_amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}\n\nThank you for shopping with us!`;
          if (waState.status === 'CONNECTED') {
            await window.api.sendWhatsAppMessage({
              partyName: order.customer_name,
              phoneNumber: order.customer_phone,
              message: msg,
              messageType: 'STORE_CONFIRMATION',
              refNumber: order.order_code,
            });
          }
        }
      } else {
        showToast('error', res.error || 'Could not update order status.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleConvertToInvoice = async (order: OnlineStoreOrder, markPaid: boolean) => {
    setBusyAction(`convert-${order.order_id}`);
    try {
      const res = await window.api.convertOnlineStoreOrderToInvoice({
        orderId: order.order_id,
        markPaid,
        paymentTypeId: order.payment_mode === 'UPI' ? 2 : 1,
      });
      if (res.success && res.order) {
        setOrders((prev) => prev.map((o) => (o.order_id === order.order_id ? res.order! : o)));
        if (typeof res.syncedToCustomer === 'boolean') {
          setOrderSyncState((m) => ({ ...m, [order.order_id]: res.syncedToCustomer! }));
        }
        showToast(
          'success',
          `Converted Order ${order.order_code} -> GST Sale Invoice ${res.refNumber} (Stock & GL updated)!`
        );
        void window.api.listOnlineStoreSyncLogs(150).then((rows) => {
          if (Array.isArray(rows)) setSyncLogs(rows);
        });
      } else {
        showToast('error', res.error || 'Could not convert order.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintPackingSlip = async (order: OnlineStoreOrder) => {
    const storeName = config?.store_name || branding.businessName;
    const rowsHtml = order.items
      .map(
        (it, idx) =>
          `<tr><td>${idx + 1}</td><td>${it.item_name}</td><td style="text-align:right">${it.qty}</td><td style="text-align:right">${getActiveCurrencySymbol()}${Number(it.rate).toFixed(2)}</td><td style="text-align:right"><strong>${getActiveCurrencySymbol()}${Number(it.amount).toFixed(2)}</strong></td></tr>`
      )
      .join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      body{font-family:Inter,sans-serif;padding:24px;color:#0f172a;font-size:12px}
      .hdr{border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px;display:flex;justify-content:space-between}
      table{width:100%;border-collapse:collapse;margin-top:12px}
      th,td{border-bottom:1px solid #e2e8f0;padding:8px 6px;text-align:left}
      th{background:#f1f5f9;font-size:11px;text-transform:uppercase}
    </style></head><body>
      <div class="hdr"><div><h2 style="margin:0">${storeName} — PACKING SLIP</h2><div>Order Code: <strong>${order.order_code}</strong></div></div><div style="text-align:right"><div>Date: ${order.created_at}</div><div>Payment: <strong>${order.payment_mode}</strong></div></div></div>
      <div><strong>Ship To:</strong> ${order.customer_name} (${order.customer_phone || 'No Phone'})<br/>${order.customer_address || 'Self Pickup / Local Delivery'}</div>
      <table><thead><tr><th>#</th><th>Item</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <div style="text-align:right;margin-top:14px;font-size:15px"><strong>Grand Total: ${getActiveCurrencySymbol()}${order.total_amount.toFixed(2)}</strong></div>
    </body></html>`;

    const res = await dispatchPrint({
      module: 'sale',
      kind: 'html',
      title: `Packing Slip ${order.order_code}`,
      data: html,
    });
    if (!res?.success && res?.error) {
      showToast('error', res.error);
    }
  };

  return (
    <div className="space-y-5">
      {activeTab === 'designer' && (
        <MarketingPageHeader
          title="Online Store Setup"
          subtitle="Design your mobile storefront branding, checkout delivery/pickup options, and publish live catalog updates."
          icon={<Store className="w-5 h-5" />}
          waState={waState}
          toast={toast}
          tabs={[]}
          rightSlot={
            config && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={config.is_live}
                  onClick={() => {
                    const next = { ...config, is_live: !config.is_live };
                    setConfig(next);
                    setJustPublished(false);
                    void handleSaveConfig(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border transition-all flex items-center gap-2 cursor-pointer ${
                    config.is_live
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                      : 'bg-muted text-muted-foreground border-border'
                  }`}
                >
                  <span
                    className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                      config.is_live ? 'bg-emerald-600' : 'bg-slate-400'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                        config.is_live ? 'translate-x-3.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                  {config.is_live ? 'STORE LIVE' : 'STORE OFFLINE'}
                </button>

                <Button
                  className={
                    justPublished
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                      : 'bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white shadow-sm'
                  }
                  size="sm"
                  onClick={() => void handlePublishStore()}
                  disabled={busyAction !== null}
                >
                  {busyAction === 'publish' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : justPublished ? (
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  {justPublished ? '✓ Published & Synced Live!' : 'Publish & Sync Live Store'}
                </Button>
              </div>
            )
          }
        />
      )}

      {activeTab !== 'designer' && toast && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-sm ${
            toast.kind === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : toast.kind === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                : 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          <span>{toast.text}</span>
        </div>
      )}

      {/* =====================================================================
          HERO QUICK-SHARE STRIP (Online Store Setup only)
      ===================================================================== */}
      {activeTab === 'designer' && config && (
        <div className="bg-card border border-border rounded-xl px-5 py-3.5 shadow-sm grid grid-cols-1 lg:grid-cols-12 items-center gap-3 w-full">
          <div className="lg:col-span-6 flex flex-wrap items-center gap-3 text-xs min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-bold shrink-0">
              <Globe className="w-3.5 h-3.5" /> Public Store Link Ready
            </span>
            <span className="font-mono text-[11px] text-muted-foreground truncate flex-1 min-w-[160px]">
              {publicShareLink}
            </span>
            {config.drive_file_id && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 shrink-0">
                <CheckCircle2 className="w-3.5 h-3.5" /> Drive Synced
              </span>
            )}
          </div>

          <div className="lg:col-span-6 flex flex-wrap items-center lg:justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => void handleCopyPublicLink()}>
              {copiedFlag ? (
                <Check className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5 mr-1.5" />
              )}
              {copiedFlag ? 'Copied!' : 'Copy Store Link'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleOpenPublicStore()}
              disabled={busyAction !== null}
            >
              <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Open Live Store
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              onClick={handleShareStoreWhatsApp}
            >
              <Send className="w-3.5 h-3.5 mr-1.5" /> Share on WhatsApp
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleDownloadQrStandee()}
              disabled={!shareUrls.qrDataUrl}
            >
              <Download className="w-3.5 h-3.5 mr-1.5" /> QR Standee PNG
            </Button>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 1: Storefront Designer + Live Interactive Mobile Preview
      ===================================================================== */}
      {activeTab === 'designer' && config && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT 60% (7 cols): Modular Configuration Cards */}
          <div className="xl:col-span-7 space-y-4">
            {/* Customer Phone OTP Login Live Status Banner */}
            <div
              className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                waState.status === 'CONNECTED'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <MessageSquare
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    waState.status === 'CONNECTED' ? 'text-emerald-600' : 'text-amber-600'
                  }`}
                />
                <span className="font-semibold leading-snug">
                  {waState.status === 'CONNECTED'
                    ? 'WhatsApp Connected — Customer Phone OTP Login is LIVE on your storefront.'
                    : 'WhatsApp Not Connected — Customer Phone OTP Login is disabled on your storefront until you connect WhatsApp (Customers can still use Email OTP & Google Sign-In).'}
                </span>
              </div>
              {waState.status !== 'CONNECTED' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentRoute('marketing-whatsapp')}
                  className="h-7 text-[11px] font-bold shrink-0"
                >
                  Connect WhatsApp →
                </Button>
              )}
            </div>

            {/* Brand & Appearance Card (Clean View/Edit Mode) */}
            <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-primary" />
                  <h2 className="text-sm font-extrabold text-foreground">
                    Brand Identity &amp; Theme Appearance
                  </h2>
                </div>
                {!editingBrand ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditingBrand(true)}
                    className="h-7 text-xs gap-1"
                  >
                    <Pencil className="w-3 h-3" /> Edit
                  </Button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingBrand(false);
                        void loadAllStoreData();
                      }}
                      className="h-7 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        await handleSaveConfig(config);
                        setEditingBrand(false);
                        setJustPublished(false);
                      }}
                      className="h-7 text-xs gap-1"
                    >
                      <Save className="w-3 h-3" /> Save Changes
                    </Button>
                  </div>
                )}
              </div>

              {!editingBrand ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Store Display Name</div>
                    <div className="font-extrabold text-foreground mt-0.5 truncate">{config.store_name}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Tagline</div>
                    <div className="font-semibold text-foreground mt-0.5 truncate">
                      {config.tagline || 'Direct WhatsApp & Web Store'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Announcement Banner</div>
                    <div className="font-medium text-foreground mt-0.5 truncate">
                      {config.banner_message || 'No announcement banner set'}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Storefront Theme</div>
                      <div className="font-mono font-bold text-foreground mt-0.5 truncate">
                        {config.theme_fill_mode === 'SOLID' ? 'Solid' : `Gradient (${config.theme_gradient_angle ?? 135}°)`} • {config.theme_color || '#4F46E5'} • {config.theme_opacity ?? 100}%
                      </div>
                    </div>
                    <span
                      className="w-10 h-7 rounded-lg border border-border shadow-sm shrink-0"
                      style={{
                        background: buildThemeBackground(config),
                        opacity: (config.theme_opacity ?? 100) / 100,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Store Display Name
                      </label>
                      <input
                        type="text"
                        value={config.store_name}
                        onChange={(e) => setConfig({ ...config, store_name: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Tagline / Value Proposition
                      </label>
                      <input
                        type="text"
                        value={config.tagline}
                        onChange={(e) => setConfig({ ...config, tagline: e.target.value })}
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Top Announcement Banner
                      </label>
                      <input
                        type="text"
                        value={config.banner_message}
                        onChange={(e) => setConfig({ ...config, banner_message: e.target.value })}
                        placeholder="e.g., Festive Deals Live • Fast Local Dispatch & GST Invoice"
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                      />
                    </div>
                  </div>

                  {/* E-Commerce Theme & Color Studio */}
                  <div className="p-3.5 rounded-xl bg-muted/25 border border-border space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-foreground uppercase tracking-wide">
                        Storefront Theme &amp; Color Studio
                      </span>
                      <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setConfig({ ...config, theme_fill_mode: 'SOLID' })}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${
                            config.theme_fill_mode === 'SOLID' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          Solid Color
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfig({ ...config, theme_fill_mode: 'GRADIENT' })}
                          className={`px-2.5 py-1 rounded-md cursor-pointer ${
                            (config.theme_fill_mode || 'GRADIENT') === 'GRADIENT'
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground'
                          }`}
                        >
                          Linear Gradient
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {CURATED_STORE_THEMES.map((t) => {
                        const active =
                          config.theme_color?.toLowerCase() === t.hex.toLowerCase() &&
                          (config.theme_secondary_color || '').toLowerCase() === t.secondary.toLowerCase();
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() =>
                              setConfig({
                                ...config,
                                theme_fill_mode: 'GRADIENT',
                                theme_color: t.hex,
                                theme_secondary_color: t.secondary,
                                theme_gradient_angle: t.angle,
                              })
                            }
                            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                              active
                                ? 'border-primary ring-2 ring-primary/25 bg-primary/5 text-foreground'
                                : 'border-border bg-background text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <span
                              className="w-4 h-4 rounded-full border border-white/40 shadow-sm shrink-0"
                              style={{ background: `linear-gradient(${t.angle}deg, ${t.hex}, ${t.secondary})` }}
                            />
                            {t.name}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 items-center text-xs">
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border bg-background cursor-pointer">
                          <span>Primary:</span>
                          <input
                            type="color"
                            value={config.theme_color || '#4F46E5'}
                            onChange={(e) => setConfig({ ...config, theme_color: e.target.value })}
                            className="w-5 h-5 rounded cursor-pointer border-0"
                          />
                        </label>
                        {(config.theme_fill_mode || 'GRADIENT') === 'GRADIENT' && (
                          <label className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border bg-background cursor-pointer">
                            <span>Secondary:</span>
                            <input
                              type="color"
                              value={config.theme_secondary_color || '#0F172A'}
                              onChange={(e) => setConfig({ ...config, theme_secondary_color: e.target.value })}
                              className="w-5 h-5 rounded cursor-pointer border-0"
                            />
                          </label>
                        )}
                      </div>

                      {(config.theme_fill_mode || 'GRADIENT') === 'GRADIENT' ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-muted-foreground">Angle:</span>
                          {([45, 90, 135] as const).map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              onClick={() => setConfig({ ...config, theme_gradient_angle: deg })}
                              className={`px-2 py-1 rounded border text-[11px] font-bold cursor-pointer ${
                                (config.theme_gradient_angle ?? 135) === deg
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-background border-border text-muted-foreground'
                              }`}
                            >
                              {deg}°
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div />
                      )}

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-muted-foreground shrink-0">
                          Glass Tint: {config.theme_opacity ?? 100}%
                        </span>
                        <input
                          type="range"
                          min={50}
                          max={100}
                          step={5}
                          value={config.theme_opacity ?? 100}
                          onChange={(e) => setConfig({ ...config, theme_opacity: Number(e.target.value) })}
                          className="w-full accent-primary cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Ordering, Delivery & Payments Card (Clean View/Edit Mode) */}
            <div className="bg-card border border-border rounded-xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-primary" />
                  <h2 className="text-sm font-extrabold text-foreground">
                    Ordering, Delivery ETA &amp; Checkout Options
                  </h2>
                </div>
                {!editingOrdering ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setEditingOrdering(true)}
                    className="h-7 text-xs gap-1"
                  >
                    <Pencil className="w-3 h-3" /> Edit
                  </Button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setEditingOrdering(false);
                        void loadAllStoreData();
                      }}
                      className="h-7 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={async () => {
                        await handleSaveConfig(config);
                        setEditingOrdering(false);
                        setJustPublished(false);
                      }}
                      className="h-7 text-xs gap-1"
                    >
                      <Save className="w-3 h-3" /> Save Changes
                    </Button>
                  </div>
                )}
              </div>

              {!editingOrdering ? (
                <div className="space-y-2.5 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Order WhatsApp</div>
                      <div className="font-mono font-bold text-foreground mt-0.5">
                        {config.whatsapp_number ? `+${config.whatsapp_number}` : 'Not set'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Merchant UPI VPA</div>
                      <div className="font-mono font-bold text-foreground mt-0.5 truncate">
                        {config.upi_id || 'Not set'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Delivery ETA</div>
                      <div className="font-semibold text-foreground mt-0.5">{config.delivery_eta || 'Same-Day'}</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Min Order</div>
                      <div className="font-mono font-bold text-foreground mt-0.5">{getActiveCurrencySymbol()}{config.min_order_amount}</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Delivery Fee</div>
                      <div className="font-mono font-bold text-foreground mt-0.5">{getActiveCurrencySymbol()}{config.delivery_charge}</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-muted/30 border border-border/70">
                      <div className="text-[10px] font-bold uppercase text-muted-foreground">Free Delivery Above</div>
                      <div className="font-mono font-bold text-emerald-600 mt-0.5">{getActiveCurrencySymbol()}{config.free_delivery_above}</div>
                    </div>
                  </div>
                  {/* Live Fulfillment Toggles (Auto-sync to Cloudflare D1) */}
                  <div className="pt-2 border-t border-border/70 space-y-2">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">
                      Storefront Fulfillment Modes (Instant Live Sync)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={config.accept_delivery !== false}
                        disabled={busyAction !== null}
                        onClick={() => void handleToggleFulfillment('accept_delivery')}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          config.accept_delivery !== false
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-muted/40 border-border text-muted-foreground'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-extrabold">🚚 Home Delivery Enabled</div>
                          <div className="text-[10px] opacity-80">Customer provides shipping address</div>
                        </div>
                        <span
                          className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                            config.accept_delivery !== false ? 'bg-emerald-600' : 'bg-slate-400'
                          }`}
                        >
                          <span
                            className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                              config.accept_delivery !== false ? 'translate-x-3.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={config.accept_pickup !== false}
                        disabled={busyAction !== null}
                        onClick={() => void handleToggleFulfillment('accept_pickup')}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                          config.accept_pickup !== false
                            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-muted/40 border-border text-muted-foreground'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-extrabold">🏪 Store Pickup Enabled</div>
                          <div className="text-[10px] opacity-80">Self-pickup from shop counter</div>
                        </div>
                        <span
                          className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                            config.accept_pickup !== false ? 'bg-emerald-600' : 'bg-slate-400'
                          }`}
                        >
                          <span
                            className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                              config.accept_pickup !== false ? 'translate-x-3.5' : 'translate-x-0.5'
                            }`}
                          />
                        </span>
                      </button>
                    </div>
                    {fulfillmentGuardMsg && (
                      <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        {fulfillmentGuardMsg}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Order Receiver WhatsApp #
                      </label>
                      <input
                        type="text"
                        value={config.whatsapp_number}
                        onChange={(e) => setConfig({ ...config, whatsapp_number: e.target.value })}
                        placeholder="919876543210"
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Merchant UPI VPA
                      </label>
                      <input
                        type="text"
                        value={config.upi_id}
                        onChange={(e) => setConfig({ ...config, upi_id: e.target.value })}
                        placeholder="merchant@ybl"
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Delivery ETA Badge
                      </label>
                      <input
                        type="text"
                        value={config.delivery_eta}
                        onChange={(e) => setConfig({ ...config, delivery_eta: e.target.value })}
                        placeholder="Same-Day Delivery"
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Min Order Amount ({getActiveCurrencySymbol()})
                      </label>
                      <input
                        type="number"
                        value={config.min_order_amount}
                        onChange={(e) =>
                          setConfig({ ...config, min_order_amount: Number(e.target.value) || 0 })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Delivery Charge ({getActiveCurrencySymbol()})
                      </label>
                      <input
                        type="number"
                        value={config.delivery_charge}
                        onChange={(e) =>
                          setConfig({ ...config, delivery_charge: Number(e.target.value) || 0 })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                        Free Delivery Above ({getActiveCurrencySymbol()})
                      </label>
                      <input
                        type="number"
                        value={config.free_delivery_above}
                        onChange={(e) =>
                          setConfig({ ...config, free_delivery_above: Number(e.target.value) || 0 })
                        }
                        className="w-full px-3 py-1.5 text-xs bg-background border border-input rounded-lg"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-semibold pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.accept_cod}
                        onChange={(e) => setConfig({ ...config, accept_cod: e.target.checked })}
                      />
                      Cash on Delivery (COD)
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.accept_delivery !== false}
                        onChange={(e) => {
                          const nextDelivery = e.target.checked;
                          setConfig({
                            ...config,
                            accept_delivery: nextDelivery,
                            accept_pickup: !nextDelivery ? true : config.accept_pickup,
                          });
                        }}
                      />
                      Home Delivery Enabled
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.accept_pickup !== false}
                        onChange={(e) => {
                          const nextPickup = e.target.checked;
                          if (!nextPickup && config.accept_delivery === false) return;
                          setConfig({ ...config, accept_pickup: nextPickup });
                        }}
                      />
                      Store Pickup Enabled
                    </label>
                  </div>
                </>
              )}
            </div>

            {/* Simplified Customer Storefront Link & Scannable QR Card */}
            <div className="bg-card border border-border rounded-xl p-5 shadow-sm flex flex-col sm:flex-row items-center gap-5">
              {shareUrls.qrDataUrl && (
                <button
                  type="button"
                  onClick={() =>
                    useQrLightboxStore.getState().openQrLightbox({
                      title: `${config.store_name} — Storefront QR`,
                      subtitle: 'Customers can scan directly with any mobile camera to shop 24x7',
                      src: shareUrls.qrDataUrl,
                      captionText: publicShareLink,
                      shareMessage: `Shop online at ${config.store_name}: ${publicShareLink}`,
                      fileName: `${config.store_name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-store-qr.png`,
                    })
                  }
                  className="shrink-0 text-center space-y-1.5 group cursor-pointer"
                  title="Click to enlarge QR Code Lightbox"
                >
                  <div className="relative">
                    <img
                      src={shareUrls.qrDataUrl}
                      alt="Online Store QR"
                      className="w-32 h-32 rounded-xl bg-white p-2 border border-border shadow-sm group-hover:ring-2 group-hover:ring-primary/50 transition-all"
                    />
                    <span className="absolute bottom-1.5 right-1.5 bg-slate-900/80 text-white p-1 rounded-md opacity-90 group-hover:opacity-100">
                      <ZoomIn className="w-3 h-3" />
                    </span>
                  </div>
                  <div className="text-[10px] font-bold text-primary flex items-center justify-center gap-1">
                    <QrCode className="w-3 h-3" /> Click to Enlarge QR
                  </div>
                </button>
              )}

              <div className="flex-1 min-w-0 space-y-3 w-full">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
                    <Globe className="w-4 h-4 text-primary" />
                    Customer Storefront Link (Live Ready)
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCustomDomain((prev) => !prev)}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline"
                  >
                    {showCustomDomain ? 'Hide Custom Domain' : 'Custom Domain (Optional)'}
                  </button>
                </div>

                {/* Clickable Live Public URL Display */}
                <button
                  type="button"
                  onClick={() => void handleOpenPublicStore()}
                  className="w-full text-left px-3 py-2 rounded-lg bg-muted/60 hover:bg-muted border border-border text-xs font-mono text-primary truncate transition-colors"
                  title={publicShareLink}
                >
                  {publicShareLink}
                </button>

                {/* Primary 1-Click Share Actions */}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" onClick={() => void handleCopyPublicLink()}>
                    {copiedFlag ? (
                      <Check className="w-3.5 h-3.5 mr-1.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {copiedFlag ? 'Copied Link' : 'Copy Link'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => void handleOpenPublicStore()}
                  >
                    {busyAction === 'openPublic' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    Open Live Store
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleShareStoreWhatsApp}
                    className="text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                  >
                    <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
                    Share on WhatsApp
                  </Button>
                </div>

                {/* Direct Website Order Relay Status Pill & Collapsible Settings */}
                <div className="pt-2.5 border-t border-border/70 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                        config.enable_direct_web_orders !== false
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-secondary text-muted-foreground border-border'
                      }`}
                    >
                      <span>
                        {config.enable_direct_web_orders !== false
                          ? `● Live Website Orders Active — ${String(config.order_relay_url || 'https://bgs-order-relay.mrxunknowngaming.workers.dev').replace(/^https?:\/\//, '')}`
                          : '○ Direct Website Checkout Paused (WhatsApp Only)'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowRelayConfig((v) => !v)}
                      className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline"
                    >
                      {showRelayConfig ? 'Hide Relay Settings' : 'Relay Settings'}
                    </button>
                  </div>

                  {showRelayConfig && (
                    <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-2 text-xs">
                      <label className="flex items-center justify-between cursor-pointer">
                        <span className="font-semibold">Accept Direct 1-Click Website Checkout Orders</span>
                        <input
                          type="checkbox"
                          checked={config.enable_direct_web_orders !== false}
                          onChange={(e) => {
                            const updated = { ...config, enable_direct_web_orders: e.target.checked };
                            setConfig(updated);
                            void handleSaveConfig(updated);
                          }}
                        />
                      </label>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">
                          Cloudflare Order Relay URL (Default Shared Worker)
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={config.order_relay_url || 'https://bgs-order-relay.mrxunknowngaming.workers.dev'}
                            onChange={(e) => setConfig({ ...config, order_relay_url: e.target.value })}
                            className="flex-1 px-2.5 py-1 text-xs font-mono bg-background border border-input rounded-lg"
                          />
                          <Button size="sm" variant="outline" onClick={() => void handleSaveConfig()}>
                            Save Relay
                          </Button>
                        </div>
                      </div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        Store UID: {config.store_uid || 'auto'}
                        {relayLastChecked ? ` • Last Checked: ${new Date(relayLastChecked).toLocaleTimeString()}` : ''}
                      </div>
                    </div>
                  )}
                </div>

                {/* Collapsible Custom Domain Override */}
                {showCustomDomain && (
                  <div className="pt-2.5 border-t border-border/70 space-y-2">
                    <label className="text-[10px] font-bold uppercase text-muted-foreground block">
                      Custom Storefront HTTPS URL (Leave default unless using your own domain)
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={config.custom_store_base_url}
                        onChange={(e) =>
                          setConfig({ ...config, custom_store_base_url: e.target.value })
                        }
                        placeholder="https://bgsbilling.pages.dev/store/"
                        className="flex-1 px-3 py-1.5 text-xs font-mono bg-background border border-input rounded-lg"
                      />
                      <Button size="sm" variant="outline" onClick={() => void handleSaveConfig()}>
                        Save Custom URL
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const defaultUrl =
                            shareUrls.defaultPagesBaseUrl ||
                            'https://bgsbilling.pages.dev/store/';
                          const updated = { ...config, custom_store_base_url: defaultUrl };
                          setConfig(updated);
                          void handleSaveConfig(updated);
                        }}
                      >
                        Reset Default
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT 40% (5 cols): Compact Resizable Live Mobile Phone Mockup Frame */}
          <div className="xl:col-span-5 flex flex-col items-center">
            <div className="flex items-center justify-between w-full max-w-[380px] mb-2 px-1 text-[11px]">
              <span className="font-bold text-muted-foreground flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                Live Mobile Storefront ({previewWidthPx}px)
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void setSetting('store_live_phone_preview_width', Math.max(260, previewWidthPx - 20))}
                  className="px-2 py-0.5 rounded border border-border bg-card font-bold hover:bg-secondary cursor-pointer"
                  title="Narrower Preview"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => void setSetting('store_live_phone_preview_width', Math.min(420, previewWidthPx + 20))}
                  className="px-2 py-0.5 rounded border border-border bg-card font-bold hover:bg-secondary cursor-pointer"
                  title="Wider Preview"
                >
                  +
                </button>
              </div>
            </div>
            <div
              style={{ width: `${previewWidthPx}px` }}
              className="max-w-full rounded-[38px] bg-slate-900 p-2.5 shadow-2xl border-4 border-slate-700/80 relative transition-all duration-150"
            >
              {/* Speaker notch */}
              <div className="w-24 h-4 bg-slate-900 rounded-b-2xl mx-auto mb-1 flex items-center justify-center">
                <div className="w-10 h-1 rounded-full bg-slate-700" />
              </div>

              {/* Simulated Mobile Screen */}
              <div className="rounded-[24px] bg-slate-50 text-slate-900 overflow-hidden flex flex-col h-[560px] border border-slate-800 relative">
                {/* Mobile Store Header */}
                <div
                  className="px-4 py-3.5 text-white shrink-0"
                  style={{
                    background: buildThemeBackground(config),
                    opacity: (config.theme_opacity ?? 100) / 100,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {config.logo_data_url ? (
                        <img
                          src={config.logo_data_url}
                          alt="Logo"
                          className="w-9 h-9 rounded-xl object-contain bg-white p-0.5 shrink-0"
                        />
                      ) : (
                        <div
                          className="w-9 h-9 rounded-xl bg-white flex items-center justify-center font-black text-sm shrink-0"
                          style={{ color: config.theme_color || '#4F46E5' }}
                        >
                          {(config.store_name || 'S').charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold truncate flex items-center gap-1">
                          {config.store_name}
                          <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
                        </div>
                        <div className="text-[10px] opacity-85 truncate">
                          {config.tagline || 'Direct WhatsApp Store'}
                        </div>
                      </div>
                    </div>

                    <span className="px-2 py-0.5 rounded-full bg-white/20 text-[9px] font-bold flex items-center gap-1 shrink-0">
                      <Clock className="w-2.5 h-2.5" /> {config.delivery_eta || 'Same-Day'}
                    </span>
                  </div>

                  {config.banner_message && (
                    <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-white/15 border border-white/20 text-[10px] font-semibold truncate">
                      {config.banner_message}
                    </div>
                  )}
                </div>

                {/* Live Phone Search + Categories */}
                <div className="p-3 bg-white border-b border-slate-200 space-y-2 shrink-0">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={phoneSearch}
                      onChange={(e) => setPhoneSearch(e.target.value)}
                      placeholder="Search store items..."
                      className="w-full pl-8 pr-3 py-1.5 text-[11px] bg-slate-100 rounded-lg border border-slate-200 focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                    {['ALL', 'FEATURED', ...categories.filter((c) => c !== 'ALL')].map((cat) => {
                      const active = phoneCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setPhoneCategory(cat)}
                          className="px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap transition-colors"
                          style={{
                            backgroundColor: active ? config.theme_color || '#4F46E5' : '#F1F5F9',
                            color: active ? '#FFFFFF' : '#475569',
                          }}
                        >
                          {cat === 'ALL' ? 'All' : cat === 'FEATURED' ? '★ Featured' : cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Product Cards Grid inside Phone */}
                <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 gap-2.5 content-start">
                  {phonePreviewItems.length === 0 ? (
                    <div className="col-span-2 py-12 text-center text-xs text-slate-400">
                      No visible items match this filter. Toggle items in Catalog Manager.
                    </div>
                  ) : (
                    phonePreviewItems.map((it) => {
                      const qty = phoneCart[it.item_id] || 0;
                      const savings = it.mrp > it.effective_price ? it.mrp - it.effective_price : 0;
                      return (
                        <div
                          key={it.item_id}
                          className="bg-white border border-slate-200 rounded-xl p-2.5 flex flex-col justify-between shadow-sm"
                        >
                          <div>
                            <div
                              className="h-12 rounded-lg mb-2 flex items-center justify-between px-2.5 text-white text-[10px] font-extrabold"
                              style={{
                                background: `linear-gradient(135deg, ${config.theme_color || '#4F46E5'}dd, #1e293b)`,
                              }}
                            >
                              <span className="truncate">{it.category_name}</span>
                              {it.badge_text && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-900 text-[8px] font-black">
                                  {it.badge_text}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-bold text-slate-900 line-clamp-2 leading-tight">
                              {it.item_name}
                            </div>
                            <div className="text-[9px] text-slate-500 mt-0.5">
                              Per {it.unit_short_name} •{' '}
                              <span className={it.stock_qty > 0 ? 'text-emerald-600' : 'text-rose-500'}>
                                {it.stock_qty > 0 ? 'In Stock' : 'Out'}
                              </span>
                            </div>
                          </div>

                          <div className="mt-2 space-y-1.5">
                            <div className="flex items-baseline gap-1.5 flex-wrap">
                              <span
                                className="text-xs font-extrabold"
                                style={{ color: config.theme_color || '#4F46E5' }}
                              >
                                {getActiveCurrencySymbol()}{it.effective_price.toLocaleString(getBaseCurrencyMeta().locale)}
                              </span>
                              {savings > 0 && (
                                <span className="text-[9px] line-through text-slate-400">
                                  {getActiveCurrencySymbol()}{it.mrp}
                                </span>
                              )}
                            </div>

                            {qty > 0 ? (
                              <div
                                className="flex items-center justify-between rounded-lg border px-1.5 py-0.5 text-xs font-bold"
                                style={{ borderColor: config.theme_color || '#4F46E5' }}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPhoneCart((c) => ({ ...c, [it.item_id]: Math.max(0, qty - 1) }))
                                  }
                                  className="px-1.5"
                                >
                                  −
                                </button>
                                <span>{qty}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPhoneCart((c) => ({ ...c, [it.item_id]: qty + 1 }))
                                  }
                                  className="px-1.5"
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPhoneCart((c) => ({ ...c, [it.item_id]: 1 }))}
                                className="w-full py-1 rounded-lg text-[10px] font-extrabold text-white"
                                style={{ backgroundColor: config.theme_color || '#4F46E5' }}
                              >
                                + ADD
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Live Phone Bottom Cart Pill */}
                <div className="p-2.5 bg-white border-t border-slate-200 shrink-0">
                  <div className="rounded-xl bg-slate-900 text-white px-3 py-2 flex items-center justify-between text-[11px]">
                    <div className="flex items-center gap-2">
                      <ShoppingCart className="w-3.5 h-3.5 text-emerald-400" />
                      <span>
                        {phoneCartSummary.count} items •{' '}
                        <strong>{getActiveCurrencySymbol()}{phoneCartSummary.total.toLocaleString(getBaseCurrencyMeta().locale)}</strong>
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-[10px] font-bold">
                      WA Order Preview
                    </span>
                  </div>
                </div>
              </div>
            </div>
            <div className="text-[11px] text-muted-foreground mt-2 font-semibold flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" /> Interactive Mobile Storefront
              Preview (Live Sync)
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: Catalog Manager (Inventory Sync)
      ===================================================================== */}
      {activeTab === 'catalog' && (
        <div className="space-y-5">
          <StandardPageHeader
            icon={<Package className="w-5 h-5" />}
            title="Online Store Inventory"
            subtitle="Manage item visibility, featured stars, store pricing, and promo tags across your live storefront."
            actions={
              <div className="flex flex-wrap items-center gap-2.5">
                {hasUnpublishedCatalogChanges || Object.keys(itemEdits).length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Unpublished changes — click Sync to publish live
                  </span>
                ) : justPublished ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Synced Live
                  </span>
                ) : null}
                <Button
                  disabled={busyAction !== null}
                  onClick={() => void handleSyncCatalogAndPublish()}
                  title="Refresh SQLite stock & prices and republish live storefront immediately"
                  className="h-9 px-4 rounded-lg text-[13px] font-semibold shadow-xs"
                >
                  <RefreshCw
                    className={`w-4 h-4 mr-2 ${
                      busyAction === 'catalogSync' || busyAction === 'publish' ? 'animate-spin' : ''
                    }`}
                  />
                  {busyAction === 'catalogSync' || busyAction === 'publish'
                    ? 'Syncing & Publishing...'
                    : 'Sync'}
                </Button>
              </div>
            }
          />

          <div className="bg-card border border-border rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
              <div className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                Quick Actions &amp; Bulk Price Controls
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => void handleBulkQuickAction('ALL')}
                >
                  Include All Items
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => void handleBulkQuickAction('IN_STOCK')}
                >
                  In-Stock Only
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => void handleBulkQuickAction('HIDE_OOS')}
                >
                  Hide Out-of-Stock
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction !== null}
                  onClick={() => void handleBulkQuickAction('RESET_PRICES')}
                >
                  Auto-Sync ERP Prices
                </Button>
              </div>
            </div>

            <div className="px-4 py-3 bg-muted/30 border-b border-border flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['ALL', `All (${items.length})`],
                    ['VISIBLE', `Visible (${visibleCount})`],
                    ['HIDDEN', `Hidden (${items.length - visibleCount})`],
                    ['FEATURED', `Featured ★ (${items.filter((i) => i.is_featured).length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setVisibilityFilter(key)}
                    className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      visibilityFilter === key
                        ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                        : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <ModernSelect
                  value={itemCategory}
                  onChange={(e) => setItemCategory(e.target.value)}
                  className="h-9 px-3 text-[13px] bg-background border border-input rounded-lg"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c === 'ALL' ? 'All Categories' : c}
                    </option>
                  ))}
                </ModernSelect>
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Search item or SKU..."
                    className="h-9 pl-9 pr-3 text-[13px] bg-background border border-input rounded-lg w-60"
                  />
                </div>
              </div>
            </div>

            {/* Multi-Select Bulk Action Toolbar */}
            {selectedCatalogIds.length > 0 && (
              <div className="px-5 py-2.5 bg-indigo-500/10 border-b border-indigo-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                    {selectedCatalogIds.length} item{selectedCatalogIds.length > 1 ? 's' : ''} selected
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedCatalogIds([])}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline"
                  >
                    Clear
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => void handleSelectedBulkUpdate({ isVisible: true })}
                    className="h-7 text-[11px]"
                  >
                    <Eye className="w-3 h-3 mr-1" /> Set Visible
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => void handleSelectedBulkUpdate({ isVisible: false })}
                    className="h-7 text-[11px]"
                  >
                    <EyeOff className="w-3 h-3 mr-1" /> Hide
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => void handleSelectedBulkUpdate({ isFeatured: true })}
                    className="h-7 text-[11px]"
                  >
                    <Star className="w-3 h-3 mr-1 text-amber-500" /> Mark Featured
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => void handleSelectedBulkUpdate({ isFeatured: false })}
                    className="h-7 text-[11px]"
                  >
                    Remove Featured
                  </Button>
                  <div className="flex items-center gap-1 pl-1 border-l border-border">
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={bulkDiscountPct}
                      onChange={(e) => setBulkDiscountPct(e.target.value)}
                      className="w-14 h-7 px-2 text-xs rounded border border-input bg-background font-mono"
                      title="Discount %"
                    />
                    <Button
                      size="sm"
                      disabled={busyAction !== null}
                      onClick={() =>
                        void handleSelectedBulkUpdate({
                          discountPct: Math.min(90, Math.max(1, Number(bulkDiscountPct) || 10)),
                        })
                      }
                      className="h-7 text-[11px]"
                    >
                      <Tag className="w-3 h-3 mr-1" /> Apply {bulkDiscountPct}% OFF
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyAction !== null}
                      onClick={() => void handleSelectedBulkUpdate({ clearPriceOverride: true })}
                      className="h-7 text-[11px]"
                    >
                      Sync ERP Prices
                    </Button>
                  </div>
                </div>
              </div>
            )}

          <div className="overflow-x-auto max-h-[560px]">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead className="bg-slate-50/90 dark:bg-slate-800 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground sticky top-0 z-20">
                <tr>
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={
                        filteredCatalogItems.length > 0 &&
                        filteredCatalogItems.every((it) => selectedCatalogIds.includes(it.item_id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedCatalogIds(filteredCatalogItems.map((it) => it.item_id));
                        } else {
                          setSelectedCatalogIds([]);
                        }
                      }}
                      title="Select All Filtered Items"
                    />
                  </th>
                  <th className="py-3 px-3 font-semibold">Store Status</th>
                  <th className="py-3 px-3 font-semibold text-center">Featured</th>
                  <th className="py-3 px-3 font-semibold">Product &amp; Category</th>
                  <th className="py-3 px-3 font-semibold text-right">Stock</th>
                  <th className="py-3 px-3 font-semibold text-right">ERP Price / MRP</th>
                  <th className="py-3 px-3 font-semibold">Store Price ({getActiveCurrencySymbol()})</th>
                  <th className="py-3 px-3 font-semibold">Promo Tag</th>
                  <th className="py-3 px-3 font-semibold min-w-[210px]">Tile Color</th>
                  <th className="py-3 pl-3 pr-5 font-semibold text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {filteredCatalogItems.map((it) => {
                  const draft = itemEdits[it.item_id];
                  const priceVal =
                    draft?.priceOverride ??
                    (it.store_price_override != null ? String(it.store_price_override) : '');
                  const badgeVal = draft?.badgeText ?? it.badge_text;
                  const tileColorVal = draft?.tileColor ?? it.tile_color ?? '';
                  const previewPrice =
                    priceVal.trim() !== '' && Number(priceVal) > 0
                      ? Number(priceVal)
                      : it.sale_price;
                  const pctOff =
                    it.mrp > previewPrice && it.mrp > 0
                      ? Math.round(((it.mrp - previewPrice) / it.mrp) * 100)
                      : 0;

                  return (
                    <tr
                      key={it.item_id}
                      className={`hover:bg-muted/40 transition-colors ${
                        selectedCatalogIds.includes(it.item_id) ? 'bg-indigo-500/5' : ''
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          checked={selectedCatalogIds.includes(it.item_id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCatalogIds((prev) =>
                                prev.includes(it.item_id) ? prev : [...prev, it.item_id]
                              );
                            } else {
                              setSelectedCatalogIds((prev) => prev.filter((id) => id !== it.item_id));
                            }
                          }}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => void handleToggleItemProp(it, 'isVisible')}
                          className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            it.is_visible
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {it.is_visible ? (
                            <>
                              <Eye className="w-3.5 h-3.5" /> Visible
                            </>
                          ) : (
                            <>
                              <EyeOff className="w-3.5 h-3.5" /> Hidden
                            </>
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-3 text-center">
                        <button
                          type="button"
                          onClick={() => void handleToggleItemProp(it, 'isFeatured')}
                          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                            it.is_featured
                              ? 'text-amber-500 bg-amber-500/15'
                              : 'text-slate-400 hover:text-amber-500'
                          }`}
                          title="Star as Featured Store Item"
                        >
                          <Star
                            className="w-4 h-4"
                            fill={it.is_featured ? 'currentColor' : 'none'}
                          />
                        </button>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-sm text-foreground">{it.item_name}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                          {it.category_name} {it.item_code ? `• ${it.item_code}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-sm whitespace-nowrap tabular-nums">
                        <span
                          className={
                            it.stock_qty > 0
                              ? 'text-emerald-600 font-semibold'
                              : 'text-rose-500 font-semibold'
                          }
                        >
                          {it.stock_qty} {it.unit_short_name}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="font-semibold text-sm tabular-nums">
                          {getActiveCurrencySymbol()}{it.sale_price.toLocaleString(getBaseCurrencyMeta().locale)}
                        </div>
                        {it.mrp > it.sale_price && (
                          <div className="text-xs text-muted-foreground line-through tabular-nums">
                            MRP {getActiveCurrencySymbol()}{it.mrp.toLocaleString(getBaseCurrencyMeta().locale)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={priceVal}
                            onChange={(e) =>
                              setItemEdits((m) => ({
                                ...m,
                                [it.item_id]: { priceOverride: e.target.value, badgeText: badgeVal },
                              }))
                            }
                            placeholder={String(it.sale_price)}
                            className="w-28 h-9 px-2.5 text-sm bg-background border border-input rounded-lg font-mono tabular-nums"
                          />
                          {pctOff > 0 && (
                            <span className="text-xs font-semibold text-emerald-600 bg-emerald-500/10 px-2 py-0.5 rounded">
                              {pctOff}% OFF
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          value={badgeVal}
                          onChange={(e) =>
                            setItemEdits((m) => ({
                              ...m,
                              [it.item_id]: { priceOverride: priceVal, badgeText: e.target.value, tileColor: tileColorVal },
                            }))
                          }
                          placeholder="BESTSELLER"
                          className="w-32 h-9 px-2.5 text-sm bg-background border border-input rounded-lg uppercase"
                        />
                      </td>
                      <td className="py-3 px-3 min-w-[210px]">
                        <div className="flex items-center gap-1.5">
                          {['', '#EEF2FF', '#ECFDF5', '#FEF3C7', '#FCE7F3', '#E0F2FE', '#F3E8FF', '#F1F5F9'].map(
                            (sw) => (
                              <button
                                key={sw || 'default'}
                                type="button"
                                title={sw ? `Tile color ${sw}` : 'Default tile background'}
                                onClick={() => void handleQuickTileColor(it, sw)}
                                style={sw ? { backgroundColor: sw } : undefined}
                                className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                                  tileColorVal === sw ? 'ring-2 ring-primary scale-110' : 'border-border'
                                } ${!sw ? 'bg-background' : ''}`}
                              />
                            )
                          )}
                          <input
                            type="color"
                            value={tileColorVal || '#EEF2FF'}
                            title="Custom tile tint"
                            onChange={(e) => void handleQuickTileColor(it, e.target.value)}
                            className="w-5 h-5 rounded border border-border bg-transparent p-0 cursor-pointer"
                          />
                        </div>
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => void handleSaveItemRow(it)}
                        >
                          Save
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: Customer Orders, 1-Click GST Billing & Store Sync Logs
      ===================================================================== */}
      {activeTab === 'orders' && (
        <div className="space-y-5">
          <StandardPageHeader
            icon={<ShoppingBag className="w-5 h-5" />}
            title={`Online Orders (${orders.length})`}
            subtitle="Track incoming website & WhatsApp orders, manage fulfillment stages, and convert to GST invoices."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyAction === 'syncOrders'}
                  onClick={() => void handleSyncWebsiteOrdersNow()}
                  className="h-9 px-3 rounded-lg text-[13px] font-semibold"
                >
                  <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${busyAction === 'syncOrders' ? 'animate-spin' : ''}`} />
                  Sync Website Orders
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowImportTextModal(true)}
                  className="h-9 px-3 rounded-lg text-[13px] font-semibold"
                >
                  <MessageSquare className="w-3.5 h-3.5 mr-1.5" /> Paste WhatsApp Order
                </Button>
                <Button
                  size="sm"
                  onClick={() => setShowManualOrderModal(true)}
                  className="h-9 px-4 rounded-lg text-[13px] font-semibold"
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" /> Add Order
                </Button>
              </div>
            }
          />

          {/* Live Filtered KPI Strip (Clickable -> Online Orders Analytics) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div
              onClick={openOnlineOrdersAnalytics}
              className="bg-card border border-border rounded-xl p-4 shadow-xs hover:border-blue-500/50 hover:bg-secondary/30 transition-all cursor-pointer group"
              title="Click to open Online Store Orders Analytics"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
                Total Online Revenue
              </div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-foreground mt-1 group-hover:text-blue-600 transition-colors">
                {getActiveCurrencySymbol()}{orderKpis.revenue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                {orderKpis.activeOrderCount} active order(s)
              </div>
            </div>
            <div
              onClick={openOnlineOrdersAnalytics}
              className="bg-card border border-border rounded-xl p-4 shadow-xs hover:border-blue-500/50 hover:bg-secondary/30 transition-all cursor-pointer group"
              title="Click to open Online Store Orders Analytics"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
                Orders &amp; Avg Order Value
              </div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-blue-600 mt-1">
                {orderKpis.orderCount} Orders
              </div>
              <div className="text-[11px] text-muted-foreground mt-1 tabular-nums">
                AOV: {getActiveCurrencySymbol()}{orderKpis.avgOrderValue.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
            <div
              onClick={openOnlineOrdersAnalytics}
              className="bg-card border border-border rounded-xl p-4 shadow-xs hover:border-emerald-500/50 hover:bg-secondary/30 transition-all cursor-pointer group"
              title="Click to open Online Store Orders Analytics"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
                Fulfillment Rate
              </div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-emerald-600 mt-1">
                {orderKpis.fulfillmentRate}%
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                {orderKpis.completedCount} Delivered / GST Billed
              </div>
            </div>
            <div
              onClick={openOnlineOrdersAnalytics}
              className="bg-card border border-border rounded-xl p-4 shadow-xs hover:border-amber-500/50 hover:bg-secondary/30 transition-all cursor-pointer group"
              title="Click to open Online Store Orders Analytics"
            >
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
                Pending Action Orders
              </div>
              <div className="text-[22px] font-bold tracking-tight tabular-nums text-amber-600 mt-1">
                {orderKpis.pendingActionCount}
              </div>
              <div className="text-[11px] text-muted-foreground mt-1">
                {orderKpis.placedCount} New &bull; {orderKpis.inProgressCount} Dispatched
              </div>
            </div>
          </div>

          {true ? (
            <>
              {/* Compact Two-Row Filter Bar matching Sale Invoices Standard */}
              <div className="bg-card border border-border rounded-xl px-3.5 py-2.5 shadow-xs space-y-2">
                <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Search order #, customer..."
                      className="w-full h-8 bg-secondary/35 border border-border rounded-lg pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/40 transition-all"
                    />
                    {orderSearch && (
                      <button
                        type="button"
                        onClick={() => setOrderSearch('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                        title="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 ml-auto shrink-0 max-w-full">
                    <DateRangePickers
                      startDate={orderDateFrom}
                      endDate={orderDateTo}
                      onStartChange={(val) => {
                        setOrderDateFrom(val);
                        setOrderDatePreset(val || orderDateTo ? 'CUSTOM' : 'ALL');
                      }}
                      onEndChange={(val) => {
                        setOrderDateTo(val);
                        setOrderDatePreset(orderDateFrom || val ? 'CUSTOM' : 'ALL');
                      }}
                      allowClear
                      variant="compact"
                      className="shrink-0 flex-nowrap"
                    />

                    <div
                      className="inline-flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-0.5 rounded-lg border border-border/70 overflow-x-auto max-w-full"
                      role="group"
                      aria-label="Order date range presets"
                    >
                      {(
                        [
                          ['ALL', 'All'],
                          ['TODAY', 'Today'],
                          ['THIS_WEEK', 'This Week'],
                          ['THIS_MONTH', 'This Month'],
                          ['LAST_MONTH', 'Last Month'],
                          ['THIS_QUARTER', 'This Quarter'],
                          ['HALF_YEAR', 'Half Year'],
                          ['THIS_YEAR', 'This Year'],
                        ] as const
                      ).map(([preset, label]) => {
                        const isActive = orderDatePreset === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              const bounds = getOrderPresetBounds(preset);
                              setOrderDatePreset(preset);
                              setOrderDateFrom(bounds.start);
                              setOrderDateTo(bounds.end);
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11.5px] leading-tight transition-all whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs ring-1 ring-border/60 font-semibold'
                                : 'text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-700/40 font-medium'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                    {(
                      [
                        ['ALL', 'All Statuses'],
                        ['PLACED', 'Placed'],
                        ['ACCEPTED', 'Accepted'],
                        ['PACKED_DISPATCHED', 'Packed / Ready'],
                        ['DELIVERED', 'Delivered / Paid'],
                        ['CONVERTED', 'GST Billed'],
                        ['CANCELLED', 'Cancelled'],
                      ] as const
                    ).map(([st, label]) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderStatusFilter(st)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                          orderStatusFilter === st
                            ? 'bg-primary text-primary-foreground shadow-sm'
                            : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    <button
                      type="button"
                      onClick={openOnlineOrdersAnalytics}
                      className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-blue-600 hover:border-blue-500/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors"
                      title="Open Online Store Orders Analytics"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
                      <span className="hidden sm:inline">Analytics</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportOnlineOrdersExcel}
                      className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/40 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors"
                      title="Export filtered online orders to Excel (.xlsx)"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="hidden sm:inline">Excel</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintOnlineOrders}
                      className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:border-slate-400/50 hover:bg-secondary/70 transition-colors"
                      title="Print date-filtered Online Orders Register"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Print</span>
                    </button>
                  </div>
                </div>
              </div>

              {filteredOrders.length === 0 ? (
                <div className="bg-card border border-border rounded-xl p-12 text-center space-y-2">
                  <ShoppingBag className="w-10 h-10 text-muted-foreground/50 mx-auto" />
                  <div className="text-sm font-bold text-foreground">
                    No Online Store Orders Yet
                  </div>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Website orders sync automatically every 15 seconds, or click Sync Website Orders Now / Add Order.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4">
                  {filteredOrders.map((order) => {
                    const st = order.status;
                    const isPickup = isStorePickupOrder(order);
                    const isHighlighted =
                      Boolean(activeHighlightedCode) && activeHighlightedCode === order.order_code;
                    const stepIndex =
                      st === 'CANCELLED'
                        ? -1
                        : st === 'PLACED' || st === 'NEW'
                          ? 0
                          : st === 'ACCEPTED' || st === 'CONFIRMED'
                            ? 1
                            : st === 'PACKED_DISPATCHED' || st === 'DISPATCHED'
                              ? 2
                              : st === 'DELIVERED'
                                ? 3
                                : 4; // CONVERTED
                    const canCancel = stepIndex === 0 || stepIndex === 1;
                    const lifecycleStages = [
                      'Placed',
                      'Accepted',
                      isPickup ? 'Packed & Ready for Pickup' : 'Packed & Dispatched',
                      isPickup ? 'Paid' : 'Delivered & Paid',
                      'GST Bill Sale',
                    ];

                    return (
                      <div
                        key={order.order_id}
                        id={`online-order-${order.order_code}`}
                        data-row-id={order.converted_txn_id || order.order_code}
                        className={`bg-card rounded-xl p-5 shadow-sm space-y-3 border transition-all ${
                          isHighlighted
                            ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-50/35 dark:bg-blue-950/25'
                            : 'border-border'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-extrabold font-mono text-foreground">
                                {order.order_code}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  st === 'CONVERTED' || st === 'DELIVERED'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : st === 'PLACED' || st === 'NEW'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                      : st === 'CANCELLED'
                                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                                        : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                                }`}
                              >
                                {st === 'PACKED_DISPATCHED' || st === 'DISPATCHED'
                                  ? isPickup
                                    ? 'PACKED & READY FOR PICKUP'
                                    : 'PACKED & DISPATCHED'
                                  : st === 'DELIVERED'
                                    ? isPickup
                                      ? 'PAID • READY FOR BILL'
                                      : 'DELIVERED • PAID & GST BILL SENT'
                                    : st === 'CONVERTED'
                                      ? isPickup
                                        ? 'PAID & GST BILLED'
                                        : 'GST BILLED'
                                      : st}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                                  isPickup
                                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    : 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                                }`}
                              >
                                {isPickup ? '🏪 Store Pickup' : '🚚 Home Delivery'} •{' '}
                                {order.payment_mode}
                              </span>
                              {order.converted_ref_number && (
                                <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold inline-flex items-center gap-1">
                                  <FileCheck2 className="w-3 h-3" /> Invoice {order.converted_ref_number}
                                </span>
                              )}
                              {orderSyncState[order.order_id] === false ? (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() => void handleOrderStatusChange(order, order.status, false)}
                                  className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold hover:bg-amber-500/25 cursor-pointer"
                                >
                                  Sync Pending • Retry
                                </button>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20 text-[10px] font-semibold">
                                  {orderSyncState[order.order_id] === true ? 'Synced Live ✓' : 'Live Sync Ready'}
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-bold text-foreground">
                              {order.customer_name} •{' '}
                              <span className="font-mono text-slate-600 dark:text-slate-300">
                                {order.customer_phone || 'No phone'}
                              </span>
                            </div>
                            {order.customer_address && (
                              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2">
                                <span>Address: {order.customer_address}</span>
                                {order.delivery_lat != null && order.delivery_lng != null && (
                                  <a
                                    href={`https://www.google.com/maps?q=${order.delivery_lat},${order.delivery_lng}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-bold hover:bg-emerald-500/20 transition-colors"
                                  >
                                    <MapPin className="w-3 h-3" /> Open Pin in Google Maps
                                    <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="text-right">
                            <div className="text-lg font-extrabold text-primary tabular-nums">
                              {getActiveCurrencySymbol()}
                              {order.total_amount.toLocaleString(getBaseCurrencyMeta().locale, {
                                minimumFractionDigits: 2,
                              })}
                            </div>
                            <div className="text-[10px] text-muted-foreground">{order.created_at}</div>
                          </div>
                        </div>

                        {/* Sequential Left-to-Right Progress Bar */}
                        {st !== 'CANCELLED' && (
                          <div className="bg-muted/35 border border-border/70 rounded-xl px-3.5 py-2.5">
                            <div className="grid grid-cols-5 gap-1.5 items-center">
                              {lifecycleStages.map((stageLabel, idx) => {
                                const done = stepIndex >= idx || (idx === 4 && Boolean(order.converted_txn_id));
                                const current = stepIndex === idx;
                                return (
                                  <div key={stageLabel} className="flex flex-col items-center text-center gap-1">
                                    <div className="w-full flex items-center">
                                      <div
                                        className={`h-1.5 flex-1 rounded-full transition-colors ${
                                          done ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                                        }`}
                                      />
                                    </div>
                                    <span
                                      className={`text-[10px] leading-tight font-bold ${
                                        done
                                          ? current
                                            ? 'text-primary font-extrabold'
                                            : 'text-emerald-600 dark:text-emerald-400'
                                          : 'text-muted-foreground'
                                      }`}
                                    >
                                      {idx + 1}. {stageLabel}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          {order.items.map((it, idx) => (
                            <div
                              key={idx}
                              className="px-3 py-1.5 rounded-lg bg-muted/40 border border-border text-xs flex items-center gap-2"
                            >
                              <span className="font-bold text-foreground">{it.item_name}</span>
                              <span className="font-mono text-muted-foreground">
                                × {it.qty} @ {getActiveCurrencySymbol()}{Number(it.rate || 0)}
                              </span>
                              <strong className="text-primary">
                                {getActiveCurrencySymbol()}{Number(it.amount || 0).toLocaleString(getBaseCurrencyMeta().locale)}
                              </strong>
                            </div>
                          ))}
                        </div>

                        {/* Sequential Action Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setDetailOrder(order)}
                            >
                              <Eye className="w-3.5 h-3.5 mr-1.5" /> Order Details
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handlePrintPackingSlip(order)}
                            >
                              <Printer className="w-3.5 h-3.5 mr-1.5" /> Packing Slip
                            </Button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {stepIndex === 0 && (
                              <Button
                                size="sm"
                                className="bg-blue-600 hover:bg-blue-700 text-white"
                                disabled={busyAction !== null}
                                onClick={() => void handleOrderStatusChange(order, 'ACCEPTED', true)}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                                1. Accept Order
                              </Button>
                            )}

                            {stepIndex === 1 && (
                              <Button
                                size="sm"
                                className="bg-indigo-600 hover:bg-indigo-700 text-white"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  void handleOrderStatusChange(order, 'PACKED_DISPATCHED', true)
                                }
                              >
                                {isPickup ? (
                                  <Package className="w-3.5 h-3.5 mr-1.5" />
                                ) : (
                                  <Truck className="w-3.5 h-3.5 mr-1.5" />
                                )}
                                {isPickup ? '2. Mark Packed & Ready for Pickup' : '2. Pack & Dispatch'}
                              </Button>
                            )}

                            {stepIndex === 2 && (
                              <Button
                                size="sm"
                                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  void handleOrderStatusChange(order, 'DELIVERED', true, {
                                    paymentReceived: true,
                                    gstBillSent: true,
                                  })
                                }
                              >
                                <Check className="w-3.5 h-3.5 mr-1.5" />
                                {isPickup
                                  ? '3. Mark Paid (Picked Up)'
                                  : '3. Delivery Completed (Mark Paid & GST Bill Sent)'}
                              </Button>
                            )}

                            {stepIndex === 3 && !order.converted_txn_id && (
                              <Button
                                size="sm"
                                className="bg-primary text-primary-foreground"
                                disabled={busyAction === `convert-${order.order_id}`}
                                onClick={() => void handleConvertToInvoice(order, true)}
                              >
                                {busyAction === `convert-${order.order_id}` ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                                ) : (
                                  <FileCheck2 className="w-3.5 h-3.5 mr-1.5" />
                                )}
                                4. Convert to GST Bill Sale
                              </Button>
                            )}

                            {order.converted_txn_id && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  useUIStore.getState().openEditableTransaction(order.converted_txn_id!, 1)
                                }
                                className="text-emerald-700 dark:text-emerald-300 border-emerald-500/40"
                              >
                                <FileCheck2 className="w-3.5 h-3.5 mr-1.5" />
                                Open GST Bill {order.converted_ref_number}
                              </Button>
                            )}

                            {canCancel && (
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busyAction !== null}
                                onClick={() => void handleOrderStatusChange(order, 'CANCELLED', false)}
                              >
                                Cancel Order
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
                <div className="text-xs font-extrabold text-foreground">
                  Online Store Publish, Link &amp; Order Audit History (`online_store_sync_logs`)
                </div>
                <Button size="sm" variant="outline" onClick={() => void loadAllStoreData()}>
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Refresh Logs
                </Button>
              </div>
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 border-b border-border text-[11px] uppercase text-muted-foreground sticky top-0 z-20">
                    <tr>
                      <th className="py-3 px-4 font-bold">Time</th>
                      <th className="py-3 px-3 font-bold">Action</th>
                      <th className="py-3 px-3 font-bold">Items / Drive ID</th>
                      <th className="py-3 px-3 font-bold">Details</th>
                      <th className="py-3 px-4 font-bold text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {syncLogs.map((log) => (
                      <tr key={log.sync_log_id} className="hover:bg-muted/40">
                        <td className="py-2.5 px-4 whitespace-nowrap text-[11px] text-muted-foreground">
                          {log.created_at}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono font-bold text-primary">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {log.items_count > 0 ? `${log.items_count} items` : '—'}
                          {log.drive_file_id && (
                            <div className="text-[10px] font-mono text-muted-foreground">
                              {log.drive_file_id}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {log.details}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              log.status === 'SUCCESS'
                                ? 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-700 border-rose-500/30'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal: Order Details & Timeline */}
      {detailOrder && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailOrder(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-2xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div>
                <h3 className="text-base font-extrabold text-foreground font-mono">
                  Order {detailOrder.order_code}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {detailOrder.customer_name} • {detailOrder.customer_phone || 'No Phone'} •{' '}
                  {isStorePickupOrder(detailOrder) ? '🏪 Store Pickup' : '🚚 Home Delivery'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="text-muted-foreground hover:text-foreground p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Placed</div>
                <div className="font-mono text-[11px] mt-0.5">{detailOrder.created_at || '—'}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">Accepted</div>
                <div className="font-mono text-[11px] mt-0.5">{detailOrder.accepted_at ? new Date(detailOrder.accepted_at).toLocaleString(getBaseCurrencyMeta().locale) : 'Pending'}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">
                  {isStorePickupOrder(detailOrder) ? 'Ready for Pickup' : 'Dispatched'}
                </div>
                <div className="font-mono text-[11px] mt-0.5">{detailOrder.packed_dispatched_at ? new Date(detailOrder.packed_dispatched_at).toLocaleString(getBaseCurrencyMeta().locale) : 'Pending'}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-muted/40 border border-border">
                <div className="text-[10px] font-bold uppercase text-muted-foreground">
                  {isStorePickupOrder(detailOrder) ? 'Paid' : 'Delivered'}
                </div>
                <div className="font-mono text-[11px] mt-0.5">{detailOrder.delivered_at ? new Date(detailOrder.delivered_at).toLocaleString(getBaseCurrencyMeta().locale) : 'Pending'}</div>
              </div>
            </div>

            {detailOrder.customer_address && (
              <div className="p-3 rounded-xl bg-muted/30 border border-border text-xs flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold">Delivery Address:</span> {detailOrder.customer_address}
                  {detailOrder.customer_notes ? ` | Notes: ${detailOrder.customer_notes}` : ''}
                </div>
                {detailOrder.delivery_lat != null && detailOrder.delivery_lng != null && (
                  <a
                    href={`https://www.google.com/maps?q=${detailOrder.delivery_lat},${detailOrder.delivery_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-bold hover:bg-emerald-500/25 transition-colors shrink-0"
                  >
                    <MapPin className="w-3.5 h-3.5" /> Open Pin in Google Maps
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-muted/60 border-b border-border text-[10px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 px-3">Item</th>
                  <th className="py-2 px-3 text-right">Qty</th>
                  <th className="py-2 px-3 text-right">Rate</th>
                  <th className="py-2 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {detailOrder.items.map((it, i) => (
                  <tr key={i}>
                    <td className="py-2 px-3 font-semibold">{it.item_name}</td>
                    <td className="py-2 px-3 text-right font-mono">{it.qty}</td>
                    <td className="py-2 px-3 text-right font-mono">{getActiveCurrencySymbol()}{Number(it.rate || 0).toFixed(2)}</td>
                    <td className="py-2 px-3 text-right font-mono font-bold">{getActiveCurrencySymbol()}{Number(it.amount || 0).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border text-xs">
              <div className="space-y-0.5 text-muted-foreground">
                <div>Payment: <strong className="text-foreground">{detailOrder.payment_mode}</strong> ({detailOrder.payment_received ? 'Payment Received ✓' : 'Pending Collection'})</div>
                <div>GST Invoice: <strong className="text-foreground">{detailOrder.converted_ref_number || (detailOrder.gst_bill_sent ? 'Sent' : 'Not Generated Yet')}</strong></div>
              </div>
              <div className="text-right">
                <div className="text-muted-foreground">Subtotal: {getActiveCurrencySymbol()}{detailOrder.subtotal_amount.toFixed(2)} • Delivery: {getActiveCurrencySymbol()}{detailOrder.delivery_charge.toFixed(2)}</div>
                <div className="text-base font-black text-primary">Grand Total: {getActiveCurrencySymbol()}{detailOrder.total_amount.toFixed(2)}</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Paste WhatsApp Order */}
      {showImportTextModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowImportTextModal(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-foreground">
                Paste Incoming WhatsApp Order Message
              </h3>
              <button
                type="button"
                onClick={() => setShowImportTextModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              rows={8}
              value={pasteOrderText}
              onChange={(e) => setPasteOrderText(e.target.value)}
              placeholder={`🛍️ NEW ONLINE ORDER\nOrder ID: WEB-20261204-1024\nCustomer: Rahul Sharma\nPhone: 9876543210\nAddress: MG Road, Bengaluru\nPayment: UPI\n1. Basmati Rice 5kg × 2 = ${getActiveCurrencySymbol()}950\nGrand Total: ${getActiveCurrencySymbol()}950`}
              className="w-full px-3 py-2 text-xs bg-background border border-input rounded-xl font-mono"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowImportTextModal(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => void handleImportOrderText()}
                disabled={busyAction === 'importOrder'}
              >
                Parse &amp; Import Order
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Manual Order */}
      {showManualOrderModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowManualOrderModal(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-xl p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-foreground">
                Record Storefront / Phone Order
              </h3>
              <button
                type="button"
                onClick={() => setShowManualOrderModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="Customer Name *"
                className="px-3 py-1.5 bg-background border border-input rounded-lg"
              />
              <input
                type="text"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="WhatsApp Phone"
                className="px-3 py-1.5 bg-background border border-input rounded-lg"
              />
              <input
                type="text"
                value={manualAddress}
                onChange={(e) => setManualAddress(e.target.value)}
                placeholder="Delivery Address"
                className="px-3 py-1.5 bg-background border border-input rounded-lg"
              />
              <ModernSelect
                value={manualPayMode}
                onChange={(e) => setManualPayMode(e.target.value as 'COD' | 'UPI' | 'PAY_LATER')}
                className="px-3 py-1.5 bg-background border border-input rounded-lg"
              >
                <option value="COD">Cash on Delivery (COD)</option>
                <option value="UPI">UPI Payment</option>
                <option value="PAY_LATER">Pay Later / Credit</option>
              </ModernSelect>
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {manualItems.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <ModernSelect
                    value={row.item_id ?? ''}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      const found = items.find((it) => it.item_id === id);
                      setManualItems((prev) =>
                        prev.map((m, i) =>
                          i === idx
                            ? {
                                ...m,
                                item_id: found ? found.item_id : null,
                                item_name: found ? found.item_name : m.item_name,
                                rate: found ? found.effective_price : m.rate,
                              }
                            : m
                        )
                      );
                    }}
                    className="col-span-6 px-2 py-1.5 bg-background border border-input rounded-lg"
                  >
                    <option value="">-- Select Catalog Item --</option>
                    {items.map((it) => (
                      <option key={it.item_id} value={it.item_id}>
                        {it.item_name} ({getActiveCurrencySymbol()}{it.effective_price})
                      </option>
                    ))}
                  </ModernSelect>
                  <input
                    type="number"
                    min={1}
                    value={row.qty}
                    onChange={(e) =>
                      setManualItems((prev) =>
                        prev.map((m, i) =>
                          i === idx ? { ...m, qty: Number(e.target.value) || 1 } : m
                        )
                      )
                    }
                    className="col-span-2 px-2 py-1.5 bg-background border border-input rounded-lg"
                  />
                  <input
                    type="number"
                    min={0}
                    value={row.rate}
                    onChange={(e) =>
                      setManualItems((prev) =>
                        prev.map((m, i) =>
                          i === idx ? { ...m, rate: Number(e.target.value) || 0 } : m
                        )
                      )
                    }
                    className="col-span-3 px-2 py-1.5 bg-background border border-input rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setManualItems((prev) =>
                        prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev
                      )
                    }
                    className="col-span-1 text-rose-500 text-center"
                  >
                    ×
                  </button>
                </div>
              ))}
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setManualItems((prev) => [
                    ...prev,
                    { item_id: null, item_name: '', qty: 1, rate: 0, amount: 0 },
                  ])
                }
              >
                + Add Line
              </Button>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setShowManualOrderModal(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => void handleCreateManualOrder()}
                disabled={busyAction === 'manualOrder'}
              >
                Save Store Order
              </Button>
            </div>
          </div>
        </div>
      )}

      <UniversalPrintPreviewModal
        isOpen={Boolean(ordersPrintTarget)}
        target={ordersPrintTarget}
        onClose={() => setOrdersPrintTarget(null)}
      />
    </div>
  );
};
