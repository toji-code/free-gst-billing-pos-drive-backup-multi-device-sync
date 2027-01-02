import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Package,
  Plus,
  Search,
  AlertTriangle,
  BarChart3,
  Layers,
  Edit2,
  Trash2,
  SlidersHorizontal,
  Tag,
  Barcode,
  RefreshCw,
  FileText,
  ExternalLink,
  MapPin,
  Printer,
  Warehouse,
  ArrowLeftRight,
  Boxes,
  History,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { PrintPreviewTarget } from '../../types/print';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { TopProgressBar, TableSkeleton, useDeferredLoading } from '../../components/ui/DataLoader';
import { SmartSearchInput } from '../../components/search/SmartSearchInput';
import { useItemStore } from '../../store/item.store';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { useInventoryStore } from '../../store/inventory.store';
import { useTaxStore } from '../../store/tax.store';
import { useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { normalizeRole } from '../../utils/role-permissions';
import { Item } from '../../types/item';
import { AdjustStockModal } from './AdjustStockModal';
import { BarcodeLabelModal } from './BarcodeLabelModal';
import { BulkUpdateItemsModal } from './BulkUpdateItemsModal';
import { PartyRatesModal } from './PartyRatesModal';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';
import { formatQty, getActiveCurrencySymbol, getBaseCurrencyMeta } from '../../utils/currency';
import { toTitleCase } from '../../utils/text-format';

interface ItemTxnRecord {
  lineitem_id: number;
  lineitem_txn_id: number;
  item_id: number;
  item_name: string;
  quantity: number;
  lineitem_free_quantity?: number;
  priceperunit: number;
  total_amount: number;
  lineitem_tax_amount: number;
  lineitem_discount_amount: number;
  batch_number?: string;
  expiry_date?: string;
  store_name?: string;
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

type DetailTab = 'transactions' | 'warehouses' | 'batches';

function getTxnLabel(txnType: number): string {
  switch (txnType) {
    case 1:
    case 101:
      return 'Sale Invoice';
    case 2:
      return 'Purchase Bill';
    case 21:
      return 'Sale Return';
    case 23:
      return 'Purchase Return';
    case 24:
      return 'Sale Order';
    case 27:
      return 'Estimate';
    case 28:
      return 'Purchase Order';
    case 30:
      return 'Delivery Challan';
    default:
      return `Txn #${txnType}`;
  }
}

export const ItemsView: React.FC = () => {
  const { openEditableTransaction, setCurrentRoute } = useUIStore();
  const currentUserRole = useAuthStore((s) => s.currentUser?.role);
  const appSettings = useAppSettingsStore((s) => s.settings);
  const maskCounterCost =
    normalizeRole(currentUserRole) === 'COUNTER_BILLER' &&
    appSettings.hide_cost_for_counter_staff !== '0';
  const { taxCodes, loadTaxCodes } = useTaxStore();
  const {
    stores,
    batches,
    stockMovements,
    openTransferModal,
    loadStores,
    loadBatches,
    loadStockMovements,
    upsertBatch,
    deleteBatch,
  } = useInventoryStore();

  const [barcodeModalItem, setBarcodeModalItem] = useState<Item | null>(null);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [isBulkUpdateOpen, setIsBulkUpdateOpen] = useState(false);
  const [isPartyRatesOpen, setIsPartyRatesOpen] = useState(false);

  const initialSnap = useMemo(() => getInitialRouteSnapshot('items'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [storeFilter, setStoreFilter] = useState<number>(() => Number(initialSnapFilters?.storeFilter || 0));
  const [detailTab, setDetailTab] = useState<DetailTab>(() => {
    const t = initialSnap?.subTab;
    return t === 'warehouses' || t === 'batches' || t === 'transactions'
      ? t
      : 'transactions';
  });
  const [itemHistory, setItemHistory] = useState<ItemTxnRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const showHistoryLoader = useDeferredLoading(isLoadingHistory, 120);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'SALES' | 'PURCHASES'>(
    () => (initialSnapFilters?.historyFilter as 'ALL' | 'SALES' | 'PURCHASES' | undefined) || 'ALL'
  );
  const itemRowRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Quick Add Batch modal inside Items -> Batches tab
  const [isQuickBatchOpen, setIsQuickBatchOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(100);
  const [historyVisibleCount, setHistoryVisibleCount] = useState(100);
  const historyReqSeqRef = useRef(0);
  const [searchInput, setSearchInput] = useState(() => String(initialSnapFilters?.search || ''));
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [quickBatchForm, setQuickBatchForm] = useState({
    store_id: 1,
    batch_number: '',
    mfg_date: '',
    expiry_date: '',
    available_qty: 0,
    sync_store_stock: true,
  });

  const {
    items,
    categories,
    unitConversions,
    stats,
    selectedItem,
    filter,
    isLoading,
    loadItems,
    loadCategories,
    loadUnits,
    loadUnitConversions,
    loadStats,
    getItemHistory,
    setFilter,
    selectItem,
    openCreateModal,
    openEditModal,
    openAdjustStockModal,
    archiveItem,
  } = useItemStore();

  useEffect(() => {
    loadItems();
    loadCategories();
    loadUnits();
    loadUnitConversions();
    loadStats();
    loadStores();
    loadTaxCodes();
    if (initialSnapFilters && !initialSnap?.subTab) {
      // hydrate filters if provided on return
    }
    if (initialSnapFilters) {
      const nextFilter: Record<string, any> = {};
      if (typeof initialSnapFilters.search === 'string') nextFilter.search = initialSnapFilters.search;
      if (initialSnapFilters.category_id !== undefined) nextFilter.category_id = initialSnapFilters.category_id;
      if (initialSnapFilters.type !== undefined) nextFilter.type = initialSnapFilters.type;
      if (initialSnapFilters.low_stock !== undefined) nextFilter.low_stock = initialSnapFilters.low_stock;
      if (Object.keys(nextFilter).length > 0) setFilter(nextFilter);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadItems, loadCategories, loadUnits, loadUnitConversions, loadStats, loadStores, loadTaxCodes]);

  useEffect(() => {
    setVisibleCount(100);
  }, [filter.category_id, filter.type, filter.low_stock, storeFilter]);

  useEffect(() => {
    if (!searchDebounceRef.current && (filter.search || '') !== searchInput) {
      setSearchInput(filter.search || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.search]);

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    setVisibleCount(100);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      searchDebounceRef.current = null;
      setFilter({ search: value });
    }, 150);
  };

  const selectedItemId = Number(selectedItem?.item_id || selectedItem?.id || 0);
  const itemsListScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedId = Number(initialSnapFilters?.selectedItemId || 0);
    if (savedId > 0 && items.length > 0 && selectedItemId !== savedId) {
      const found = items.find((it) => Number(it.item_id || it.id || 0) === savedId);
      if (found) selectItem(found);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'items',
    subTab: detailTab,
    filters: {
      search: filter.search || '',
      category_id: filter.category_id ?? 0,
      type: filter.type ?? 0,
      low_stock: Boolean(filter.low_stock),
      storeFilter,
      historyFilter,
      selectedItemId: selectedItemId || null,
    },
    onRestore: (snap) => {
      if (
        snap.subTab === 'transactions' ||
        snap.subTab === 'warehouses' ||
        snap.subTab === 'batches'
      ) {
        setDetailTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore) {
        if (typeof f.storeFilter === 'number') setStoreFilter(f.storeFilter);
        if (f.historyFilter === 'ALL' || f.historyFilter === 'SALES' || f.historyFilter === 'PURCHASES') {
          setHistoryFilter(f.historyFilter);
        }
        const nextFilter: Record<string, any> = {};
        if (typeof f.search === 'string') nextFilter.search = f.search;
        if (f.category_id !== undefined) nextFilter.category_id = f.category_id;
        if (f.type !== undefined) nextFilter.type = f.type;
        if (f.low_stock !== undefined) nextFilter.low_stock = f.low_stock;
        if (Object.keys(nextFilter).length > 0) setFilter(nextFilter);
        const sid = Number(f.selectedItemId || 0);
        if (sid > 0) {
          const found = items.find((it) => Number(it.item_id || it.id || 0) === sid);
          if (found) selectItem(found);
        }
      }
    },
  });

  useEscapeKeyDismiss(Boolean(isQuickBatchOpen && selectedItem), () => {
    setIsQuickBatchOpen(false);
    restoreAfterOverlay(selectedItem?.item_id || selectedItem?.id);
  });

  const visibleItems = useMemo(() => {
    if (!storeFilter || storeFilter <= 0) return items;
    return items.filter((it) => {
      if (it.item_type !== 1) return false;
      const wb = it.warehouse_breakdown?.find((b) => b.store_id === storeFilter);
      return Boolean(wb && Math.abs(wb.quantity) > 0.0001);
    });
  }, [items, storeFilter]);

  const hasPagedItemsApi = typeof window !== 'undefined' && typeof window.api?.searchItemsPaged === 'function';
  const isUnfilteredCatalog = !storeFilter && (!filter.type || filter.type === 0) && !filter.low_stock;
  const pagedItemsQuery = useSeamlessPagedQuery<Item>({
    query: searchInput,
    pageSize: 80,
    debounceMs: 90,
    enabled: hasPagedItemsApi && isUnfilteredCatalog,
    cacheScope: 'items',
    cacheKeyPrefix: `items-view:${filter.category_id || 0}`,
    getRowKey: (it) => it.item_id || it.id || it.item_name,
    fetcher: async ({ query: q, offset, limit, callerId }) => {
      const res = await window.api.searchItemsPaged({
        query: q,
        offset,
        limit,
        categoryId: filter.category_id && filter.category_id > 0 ? filter.category_id : undefined,
        callerId,
      });
      if (res?.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset, superseded: true };
      }
      if (!res?.success) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset };
      }
      const mapped = (res.items || []).map((r) => {
        const localHit = items.find((it) => (it.item_id || it.id) === r.id);
        if (localHit) return localHit;
        return {
          item_id: r.id,
          id: r.id,
          item_name: r.name,
          item_code: r.code,
          item_hsn_sac_code: r.hsn,
          item_mrp: r.mrp,
          item_sale_unit_price: r.salePrice,
          item_purchase_unit_price: r.purchasePrice,
          item_stock_quantity: r.stockQty,
          base_unit_short_name: r.unit,
          tax_rate: r.taxRate,
          item_is_active: 1,
          item_type: 1,
        } as unknown as Item;
      });
      return {
        items: mapped,
        totalCount: res.totalCount,
        hasMore: res.hasMore,
        nextOffset: res.nextOffset,
      };
    },
  });

  const displayItems =
    hasPagedItemsApi && isUnfilteredCatalog && pagedItemsQuery.items.length > 0
      ? pagedItemsQuery.items
      : visibleItems;
  const displayItemsTotal =
    hasPagedItemsApi && isUnfilteredCatalog && pagedItemsQuery.totalCount > 0
      ? pagedItemsQuery.totalCount
      : visibleItems.length;

  const {
    visibleItems: virtualItemSlice,
    totalHeight: itemsTotalHeight,
    offsetY: itemsOffsetY,
    onScroll: onItemsVirtualScroll,
  } = useVirtualInfiniteList<Item>({
    items: displayItems,
    rowHeight: 68,
    containerRef: itemsListScrollRef,
    overscan: 10,
    resetKey: `${searchInput}:${filter.category_id || 0}:${filter.type || 0}:${storeFilter}:${filter.low_stock ? 1 : 0}`,
    hasMore: hasPagedItemsApi && isUnfilteredCatalog && pagedItemsQuery.hasMore,
    isLoadingMore: pagedItemsQuery.isLoadingMore,
    onLoadMore: pagedItemsQuery.loadNextPage,
  });

  useEffect(() => {
    const fetchDetailData = () => {
      const reqSeq = ++historyReqSeqRef.current;
      if (selectedItem && selectedItemId) {
        setHistoryVisibleCount(100);
        setIsLoadingHistory(true);
        Promise.all([
          getItemHistory(selectedItemId, selectedItem.item_name).then((data) => {
            if (reqSeq !== historyReqSeqRef.current) return;
            setItemHistory(data || []);
          }),
          loadBatches({ item_id: selectedItemId }),
          loadStockMovements({ item_id: selectedItemId, limit: 150 }),
        ]).finally(() => {
          if (reqSeq === historyReqSeqRef.current) {
            setIsLoadingHistory(false);
          }
        });
      } else {
        setItemHistory([]);
        setIsLoadingHistory(false);
      }
    };

    fetchDetailData();
    const onDataChanged = () => {
      loadItems();
      loadStats();
      loadStores();
      fetchDetailData();
    };
    window.addEventListener('bgs:data-changed', onDataChanged);
    return () => window.removeEventListener('bgs:data-changed', onDataChanged);
  }, [selectedItem, selectedItemId, getItemHistory, loadItems, loadStats, loadStores, loadBatches, loadStockMovements]);

  const itemBatches = useMemo(() => {
    if (!selectedItemId) return [];
    return batches.filter((b) => b.item_id === selectedItemId);
  }, [batches, selectedItemId]);

  const itemMovements = useMemo(() => {
    if (!selectedItemId) return [];
    return stockMovements.filter((m) => m.item_id === selectedItemId);
  }, [stockMovements, selectedItemId]);

  const expiringOrExpiredCount = useMemo(
    () => itemBatches.filter((b) => b.expiry_status === 'expired' || b.expiry_status === 'expiring_soon').length,
    [itemBatches]
  );

  const handleItemSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (displayItems.length === 0) return;
    const currentIdx = displayItems.findIndex((it) => (it.item_id || it.id) === selectedItemId);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % displayItems.length;
      selectItem(displayItems[nextIdx]);
      itemRowRefs.current[nextIdx]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = currentIdx <= 0 ? displayItems.length - 1 : currentIdx - 1;
      selectItem(displayItems[prevIdx]);
      itemRowRefs.current[prevIdx]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = currentIdx >= 0 ? displayItems[currentIdx] : displayItems[0];
      if (target) selectItem(target);
    }
  };

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'SALES') {
      return itemHistory.filter((h) => [1, 21, 24, 27, 30, 83, 101].includes(h.txn_type));
    }
    if (historyFilter === 'PURCHASES') {
      return itemHistory.filter((h) => [2, 23, 28].includes(h.txn_type));
    }
    return itemHistory;
  }, [itemHistory, historyFilter]);

  const historySummary = useMemo(() => {
    let soldQty = 0;
    let purchasedQty = 0;
    for (const h of itemHistory) {
      if (h.txn_type === 1 || h.txn_type === 101) soldQty += (h.quantity || 0) + (h.lineitem_free_quantity || 0);
      else if (h.txn_type === 2) purchasedQty += (h.quantity || 0) + (h.lineitem_free_quantity || 0);
    }
    return { soldQty, purchasedQty };
  }, [itemHistory]);

  const handleArchive = async (item: Item) => {
    const itemId = item.item_id || item.id;
    if (!itemId) return;
    if (window.confirm(`Are you sure you want to deactivate item "${item.item_name}"?`)) {
      await archiveItem(itemId);
    }
  };

  const getSecondaryUnitDisplay = (item: Item) => {
    if (!item.secondary_unit_id || !item.secondary_unit_name) return null;
    const conv = unitConversions.find(
      (c) => c.base_unit_id === item.base_unit_id && c.secondary_unit_id === item.secondary_unit_id
    );
    if (!conv || conv.conversion_rate <= 0) return null;
    const secondaryQty = item.item_stock_quantity / conv.conversion_rate;
    return `${secondaryQty.toLocaleString(getBaseCurrencyMeta().locale, { maximumFractionDigits: 2 })} ${item.secondary_unit_name}`;
  };

  const handleSaveQuickBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItemId) return;
    const rawB = quickBatchForm.batch_number.trim();
    const batchNum =
      rawB ||
      (quickBatchForm.expiry_date
        ? `EXP-${quickBatchForm.expiry_date.replace(/-/g, '')}`
        : `B-${selectedItemId}-${Date.now().toString().slice(-4)}`);

    const res = await upsertBatch({
      item_id: selectedItemId,
      store_id: quickBatchForm.store_id || stores[0]?.store_id || 1,
      batch_number: batchNum,
      mfg_date: quickBatchForm.mfg_date || undefined,
      expiry_date: quickBatchForm.expiry_date || undefined,
      mrp: selectedItem?.item_mrp || 0,
      purchase_price: selectedItem?.item_purchase_unit_price || 0,
      sale_price: selectedItem?.item_sale_unit_price || 0,
      available_qty: Math.max(0, Number(quickBatchForm.available_qty) || 0),
      sync_store_stock: quickBatchForm.sync_store_stock,
    });
    if (res) {
      setIsQuickBatchOpen(false);
      await Promise.all([loadItems(), loadStats(), loadBatches({ item_id: selectedItemId }), loadStockMovements({ item_id: selectedItemId })]);
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
    }
  };

  return (
    <div className="min-h-full w-full flex flex-col space-y-4 min-w-0">
      {/* Compact Header & KPI Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Package className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-foreground leading-tight">Items &amp; Inventory</h1>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                {stats?.totalItems ?? items.length} items
              </Badge>
            </div>
            <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5 truncate">
              Product catalog, HSN/SAC tax rates, godown stock &amp; unit conversions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs tabular-nums">
            <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-muted-foreground hidden sm:inline">Stock:</span>
            <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {getActiveCurrencySymbol()}{(stats?.totalStockValue || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setFilter({ low_stock: !filter.low_stock })}
            className={`h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-semibold tabular-nums transition-colors ${filter.low_stock
              ? 'bg-amber-500/20 border-amber-500 text-amber-600 dark:text-amber-400'
              : 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400 hover:bg-amber-500/15'
              }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{stats?.lowStockCount || 0} Low</span>
          </button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              loadItems();
              loadStats();
              loadStores();
              if (selectedItemId) {
                loadBatches({ item_id: selectedItemId });
                loadStockMovements({ item_id: selectedItemId });
              }
            }}
            className="h-9 w-9 p-0 rounded-lg"
            title="Refresh Items & Warehouses"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              captureForOverlay(selectedItemId);
              setPrintTarget({
                kind: 'report',
                report: {
                  title: 'INVENTORY & STOCK VALUATION REPORT',
                  dateRange: `Generated on ${new Date().toLocaleDateString('en-IN')}`,
                  summaryCards: [
                    { label: 'Total SKUs', value: `${stats?.totalItems ?? visibleItems.length}` },
                    {
                      label: 'Total Stock Value',
                      value: `${getActiveCurrencySymbol()}${Number(
                        stats?.totalStockValue ??
                          visibleItems.reduce((s, it) => s + Number(it.item_stock_value || 0), 0)
                      ).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                    },
                    { label: 'Low Stock Alerts', value: `${stats?.lowStockCount || 0}` },
                  ],
                  columns: [
                    { key: 'name', label: 'Item Name' },
                    { key: 'hsn', label: 'HSN/SAC', isMono: true },
                    { key: 'warehouse', label: 'Warehouses' },
                    { key: 'mrp', label: `MRP (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                    { key: 'sale', label: 'Sale Price', align: 'right', isCurrency: true },
                    { key: 'purchase', label: 'Purch. Price', align: 'right', isCurrency: true },
                    { key: 'stock', label: 'Stock Qty', align: 'right', isMono: true },
                    { key: 'value', label: `Stock Value (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                  ],
                  rows: visibleItems.map((it) => ({
                    name: it.item_name,
                    hsn: it.item_hsn_sac_code || '—',
                    warehouse: it.godown_name || 'Main Warehouse',
                    mrp: Number(it.item_mrp || 0).toFixed(2),
                    sale: Number(it.item_sale_unit_price || 0).toFixed(2),
                    purchase: Number(it.item_purchase_unit_price || 0).toFixed(2),
                    stock: `${formatQty(it.item_stock_quantity || 0)} ${it.base_unit_name || 'PCS'}`,
                    value: `${getActiveCurrencySymbol()}${Number(it.item_stock_value || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                  })),
                  totalsRow: {
                    name: 'TOTAL INVENTORY VALUATION',
                    value: `${getActiveCurrencySymbol()}${Number(
                      stats?.totalStockValue ??
                        visibleItems.reduce((s, it) => s + Number(it.item_stock_value || 0), 0)
                    ).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                  },
                },
              });
            }}
            className="h-9 rounded-lg px-3 text-xs gap-1.5 font-medium"
            title="Print Stock Valuation Report"
          >
            <Printer className="w-3.5 h-3.5 text-primary" />
            <span>Print Stock</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              captureForOverlay(selectedItemId);
              setIsPartyRatesOpen(true);
            }}
            className="h-9 rounded-lg px-3 text-xs gap-1.5 font-medium"
          >
            <Tag className="w-3.5 h-3.5 text-primary" />
            <span>Party Rates</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              useUIStore.getState().openPageAnalytics({
                module: 'ITEMS',
                title: 'Items & Inventory Analytics',
                sourceRoute: 'items',
                sourceLabel: 'Items',
              })
            }
            className="h-9 rounded-lg px-3 text-xs gap-1.5 font-medium"
            title="Open Items & Stock Valuation Analytics"
          >
            <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
            <span>Analytics</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              captureForOverlay(selectedItemId);
              setIsBulkUpdateOpen(true);
            }}
            className="h-9 rounded-lg px-3 text-xs gap-1.5 font-medium"
          >
            <Layers className="w-3.5 h-3.5 text-primary" />
            <span>Bulk Update</span>
          </Button>

          <Button size="sm" onClick={() => openCreateModal()} className="h-9 rounded-lg px-4 gap-1.5 font-semibold bg-primary hover:bg-primary/90 text-primary-foreground">
            <Plus className="w-4 h-4" />
            <span>Add Item</span>
          </Button>
        </div>
      </div>

      {/* Main Split-Pane Container */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-w-0 items-start">
        {/* Left Master List: Item Catalog + Warehouse & Category Filters */}
        <div className="w-full lg:w-[290px] xl:w-[320px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden shrink-0 lg:sticky lg:top-0 lg:h-[calc(100vh-14.5rem)]">
          <div className="p-3 border-b border-border space-y-2">
            <SmartSearchInput
              placeholder="Search item, SKU, HSN, MRP..."
              value={searchInput}
              onChange={(v) => handleSearchChange(v)}
              onKeyDown={handleItemSearchKeyDown}
              inputClassName="h-8 text-xs rounded-md bg-secondary border-border"
            />

            <div className="grid grid-cols-3 gap-1 p-1 bg-secondary rounded-md text-[11px] font-medium text-center">
              <button
                type="button"
                onClick={() => setFilter({ type: 0, low_stock: false })}
                className={`py-1 rounded ${(!filter.type || filter.type === 0) && !filter.low_stock
                  ? 'bg-card text-foreground font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilter({ type: 1, low_stock: false })}
                className={`py-1 rounded ${filter.type === 1 && !filter.low_stock
                  ? 'bg-card text-foreground font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                Products
              </button>
              <button
                type="button"
                onClick={() => setFilter({ type: 2, low_stock: false })}
                className={`py-1 rounded ${filter.type === 2 && !filter.low_stock
                  ? 'bg-card text-foreground font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                Services
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <ModernSelect
                value={filter.category_id || 0}
                onChange={(e) => setFilter({ category_id: Number(e.target.value) })}
                className="w-full py-1.5 px-2 rounded-md bg-secondary border border-border text-[11px] text-foreground outline-none"
                title="Filter by category"
              >
                <option value={0}>All Categories</option>
                {categories.map((c) => (
                  <option key={c.category_id} value={c.category_id}>
                    {c.category_name}
                  </option>
                ))}
              </ModernSelect>

              <ModernSelect
                value={storeFilter}
                onChange={(e) => setStoreFilter(Number(e.target.value) || 0)}
                className="w-full py-1.5 px-2 rounded-md bg-secondary border border-border text-[11px] text-foreground outline-none"
                title="Filter by warehouse"
              >
                <option value={0}>All Warehouses</option>
                {stores.map((s) => (
                  <option key={s.store_id} value={s.store_id}>
                    {s.store_name}
                  </option>
                ))}
              </ModernSelect>
            </div>
          </div>

          <div className="px-3 py-1.5 bg-secondary/40 border-b border-border/70 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            <span>Item / Pricing ({displayItemsTotal.toLocaleString()})</span>
            <span>{storeFilter > 0 ? 'Warehouse Qty' : 'Total Stock'}</span>
          </div>

          <div
            ref={itemsListScrollRef}
            data-scroll-key="items-master-list"
            onScroll={onItemsVirtualScroll}
            className="flex-1 min-h-0 max-h-[70vh] lg:max-h-none overflow-y-auto relative"
          >
            {(isLoading || pagedItemsQuery.isInitialLoading) && displayItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">Loading items...</div>
            ) : displayItems.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <Package className="w-8 h-8 text-muted-foreground/40 mx-auto" />
                <p className="text-xs text-muted-foreground">No items match the selected filter</p>
                <Button size="sm" variant="outline" onClick={() => openCreateModal()}>
                  Add First Item
                </Button>
              </div>
            ) : (
              <div style={{ height: `${itemsTotalHeight}px`, position: 'relative' }}>
                <div
                  style={{
                    transform: `translateY(${itemsOffsetY}px)`,
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                  }}
                  className="divide-y divide-border/50"
                >
                {virtualItemSlice.map(({ item, index: iIdx }) => {
                  const itemId = item.item_id || item.id || 0;
                  const isSelected = selectedItemId === itemId;
                  const displayQty =
                    storeFilter > 0
                      ? item.warehouse_breakdown?.find((b) => b.store_id === storeFilter)?.quantity ?? 0
                      : item.item_stock_quantity;
                  const isLow =
                    item.item_type === 1 &&
                    displayQty <= (item.item_min_stock_quantity || 0) &&
                    (item.item_min_stock_quantity || 0) > 0;

                  return (
                    <div
                      key={itemId}
                      style={{ height: '68px' }}
                      ref={(el) => {
                        itemRowRefs.current[iIdx] = el;
                      }}
                      onClick={() => selectItem(item)}
                      className={`px-3.5 cursor-pointer transition-colors flex items-center justify-between gap-2 overflow-hidden ${isSelected ? 'bg-blue-50/50 dark:bg-blue-950/30 border-l-2 border-l-blue-600' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border-l-2 border-l-transparent'
                        }`}
                    >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="font-semibold text-sm text-foreground truncate">
                          {toTitleCase(item.item_name)}
                        </span>
                        <span
                          className={`text-[9px] px-1.5 py-0.2 rounded font-medium shrink-0 ${item.item_type === 1
                            ? 'bg-blue-500/10 text-blue-400'
                            : 'bg-purple-500/10 text-purple-400'
                            }`}
                        >
                          {item.item_type === 1 ? 'Product' : 'Service'}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono truncate flex items-center gap-1.5">
                        <span>MRP: {getActiveCurrencySymbol()}{Number(item.item_mrp || 0).toLocaleString(getBaseCurrencyMeta().locale)}</span>
                        <span>•</span>
                        <span>Sale: {getActiveCurrencySymbol()}{Number(item.item_sale_unit_price || 0).toLocaleString(getBaseCurrencyMeta().locale)}</span>
                      </div>
                      {item.item_type === 1 && item.godown_name && (
                        <div className="text-[10px] text-muted-foreground/80 truncate mt-0.5 flex items-center gap-1">
                          <Warehouse className="w-2.5 h-2.5 text-primary/70 shrink-0" />
                          <span className="truncate">{item.godown_name}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        {item.item_type === 1 ? (
                          <>
                            <span
                              className={`text-xs font-mono font-bold block ${isLow
                                ? 'text-amber-500'
                                : displayQty > 0
                                  ? 'text-emerald-500'
                                  : 'text-rose-500'
                                }`}
                            >
                              {formatQty(displayQty)} {item.base_unit_short_name || item.base_unit_name || 'PCS'}
                            </span>
                            {item.item_code && (
                              <span className="text-[10px] font-mono text-muted-foreground/70 block">
                                #{item.item_code}
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-[10px] font-mono text-muted-foreground">Service</span>
                        )}
                      </div>

                      <button
                        type="button"
                        title="Print Barcode Label"
                        aria-label="Print Barcode Label"
                        onClick={(e) => {
                          e.stopPropagation();
                          setBarcodeModalItem(item);
                        }}
                        className="p-1 rounded-md text-muted-foreground hover:text-sky-500 hover:bg-sky-500/10 transition-colors"
                      >
                        <Barcode className="w-3.5 h-3.5" />
                      </button>

                      <RowActionMenu
                        title="Item Actions"
                        buttonClassName="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                        items={[
                          {
                            id: 'edit-item',
                            label: 'Edit Item',
                            icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                            onClick: () => openEditModal(item),
                          },
                          {
                            id: 'adjust-stock',
                            label: 'Adjust Stock (+/-)',
                            icon: <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-500" />,
                            hidden: item.item_type !== 1,
                            onClick: () => openAdjustStockModal(item),
                          },
                          {
                            id: 'view-ledger',
                            label: 'View Item Stock Ledger',
                            icon: <History className="w-3.5 h-3.5 text-slate-500" />,
                            onClick: () => {
                              selectItem(item);
                              setDetailTab('transactions');
                            },
                          },
                          {
                            id: 'del-item',
                            label: 'Delete Item',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            variant: 'danger',
                            dividerBefore: true,
                            onClick: () => void handleArchive(item),
                          },
                        ]}
                      />
                    </div>
                  </div>
                );
              })}
                </div>
              </div>
            )}
            {pagedItemsQuery.isLoadingMore && (
              <div className="py-2 text-center text-[11px] text-primary font-medium border-t border-border/50 bg-secondary/20">
                Loading more items...
              </div>
            )}
          </div>
          {displayItems.length > 0 && (
            <div className="shrink-0 px-3 py-1.5 border-t border-border/70 bg-secondary/30 flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
              <span>Showing {displayItems.length.toLocaleString()} of {displayItemsTotal.toLocaleString()}</span>
              {hasPagedItemsApi && isUnfilteredCatalog && pagedItemsQuery.hasMore ? (
                <span className="text-primary">Scroll for more</span>
              ) : (
                <span>All loaded</span>
              )}
            </div>
          )}
        </div>

        {/* Right Details, Warehouses, Batches & Transaction Ledger */}
        <div className="flex-1 flex flex-col min-w-0 w-full space-y-4">
          {selectedItem ? (
            <div className="flex flex-col space-y-4 min-w-0">
              {/* Top Specifications & Pricing Summary */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-bold text-foreground truncate">
                        {toTitleCase(selectedItem.item_name)}
                      </h2>
                      <Badge variant={selectedItem.item_type === 1 ? 'default' : 'outline'} className="text-[10px] py-0 h-5">
                        {selectedItem.item_type === 1 ? 'Goods' : 'Service'}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] py-0 h-5 text-muted-foreground">
                        {selectedItem.category_name || 'General'}
                      </Badge>
                      {selectedItem.item_code && (
                        <span className="text-[11px] font-mono text-muted-foreground flex items-center gap-1">
                          <Barcode className="w-3 h-3 text-primary" />
                          {selectedItem.item_code}
                        </span>
                      )}
                      {expiringOrExpiredCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 border border-amber-500/30">
                          <AlertTriangle className="w-3 h-3" /> {expiringOrExpiredCount} Batch Alert
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground mt-1">
                      <span>HSN / SAC: <strong className="font-mono text-foreground">{selectedItem.item_hsn_sac_code || 'N/A'}</strong></span>
                      <span>Tax Slab: <strong className="font-mono text-foreground">{selectedItem.tax_rate ?? 0}% ({selectedItem.item_tax_type === 2 ? 'Inclusive' : 'Exclusive'})</strong></span>
                      <span>Base Unit: <strong className="text-foreground">{selectedItem.base_unit_name || 'PCS'}</strong></span>
                      {selectedItem.item_type === 1 && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-primary" />
                          <strong className="text-foreground">{selectedItem.godown_name || 'Main Warehouse / Store'}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {selectedItem.item_type === 1 && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openAdjustStockModal(selectedItem)}
                          className="h-9 rounded-lg px-3 text-xs font-medium gap-1.5"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                          Adjust Stock
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setBarcodeModalItem(selectedItem)}
                          className="h-9 w-9 p-0 rounded-lg"
                          title="Print Barcode Label"
                        >
                          <Barcode className="w-4 h-4 text-primary" />
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(selectedItem)}
                      className="h-9 rounded-lg px-3 text-xs font-medium gap-1.5"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleArchive(selectedItem)}
                      className="h-9 w-9 p-0 rounded-lg text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      title="Deactivate Item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>

                {/* 5-Column Balanced Pricing & Stock Valuation Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <span className="text-[10px] text-muted-foreground block">MRP</span>
                    <span className="text-sm font-bold font-mono text-foreground">
                      {getActiveCurrencySymbol()}{Number(selectedItem.item_mrp || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <span className="text-[10px] text-muted-foreground block">Sale Price</span>
                    <span className="text-sm font-bold font-mono text-blue-600 dark:text-blue-400">
                      {getActiveCurrencySymbol()}{Number(selectedItem.item_sale_unit_price || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <span className="text-[10px] text-muted-foreground block">Purchase Price</span>
                    <span className="text-sm font-bold font-mono text-foreground">
                      {getActiveCurrencySymbol()}{Number(selectedItem.item_purchase_unit_price || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <span className="text-[10px] text-muted-foreground block">Wholesale Rate</span>
                    <span className="text-sm font-bold font-mono text-foreground block">
                      {getActiveCurrencySymbol()}{Number(selectedItem.item_wholesale_price || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                    </span>
                    {selectedItem.item_min_wholesale_qty > 0 && (
                      <span className="text-[10px] text-muted-foreground font-mono">
                        Min {selectedItem.item_min_wholesale_qty} {selectedItem.base_unit_name || ''}
                      </span>
                    )}
                  </div>

                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <span className="text-[10px] text-muted-foreground block">Stock Qty &amp; Value</span>
                    {selectedItem.item_type === 1 ? (
                      <>
                        <span
                          className={`text-sm font-bold font-mono block ${selectedItem.item_stock_quantity > 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                        >
                          {formatQty(selectedItem.item_stock_quantity)} {selectedItem.base_unit_short_name || selectedItem.base_unit_name || 'PCS'}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          Val {getActiveCurrencySymbol()}{Number(selectedItem.item_stock_value || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                          {getSecondaryUnitDisplay(selectedItem) ? ` • ${getSecondaryUnitDisplay(selectedItem)}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs font-mono text-muted-foreground">N/A (Service)</span>
                    )}
                  </div>
                </div>

                {/* Unified Sub-Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="inline-flex items-center gap-1 bg-secondary/60 p-1 rounded-xl border border-border">
                    <button
                      type="button"
                      onClick={() => setDetailTab('transactions')}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${detailTab === 'transactions'
                        ? 'bg-card text-primary shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Transactions ({itemHistory.length})
                    </button>
                    {selectedItem.item_type === 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setDetailTab('warehouses')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${detailTab === 'warehouses'
                            ? 'bg-card text-primary shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                          <Warehouse className="w-3.5 h-3.5" />
                          Warehouses &amp; Stock Audit ({stores.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailTab('batches')}
                          className={`px-3 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${detailTab === 'batches'
                            ? 'bg-card text-primary shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                          <Boxes className="w-3.5 h-3.5" />
                          Batches &amp; Expiry ({itemBatches.length})
                        </button>
                      </>
                    )}
                  </div>

                  {detailTab === 'transactions' && (
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-[10px] font-mono">
                        Sold: {historySummary.soldQty} • Purchased: {historySummary.purchasedQty}
                      </Badge>
                      <div className="inline-flex items-center bg-secondary/60 p-0.5 rounded-lg border border-border text-[10px] font-semibold">
                        {(['ALL', 'SALES', 'PURCHASES'] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            onClick={() => setHistoryFilter(tab)}
                            className={`px-2 py-0.5 rounded transition-colors ${historyFilter === tab
                              ? 'bg-card text-primary shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                              }`}
                          >
                            {tab === 'ALL' ? 'All' : tab === 'SALES' ? 'Sales' : 'Purchases'}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* TAB 1: ITEM TRANSACTIONS (SALES, PURCHASES, RETURNS) */}
              {detailTab === 'transactions' && (
                <div className="min-w-0">
                  {showHistoryLoader && filteredHistory.length === 0 ? (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                      <TopProgressBar active />
                      <TableSkeleton rows={6} cols={6} label="Loading item transaction history..." />
                    </div>
                  ) : filteredHistory.length === 0 ? (
                    <div className="p-8 text-center border border-dashed border-border rounded-xl space-y-2 bg-white dark:bg-slate-900">
                      <Package className="w-8 h-8 text-muted-foreground/40 mx-auto" />
                      <h3 className="text-xs font-semibold text-foreground">No Transactions Found</h3>
                      <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                        Bills, purchase invoices, returns, and orders containing {toTitleCase(selectedItem.item_name)} will appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
                      <TopProgressBar active={showHistoryLoader} />
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-muted-foreground uppercase text-[10.5px] font-semibold tracking-wider border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Type</th>
                            <th className="py-2.5 px-3 font-mono whitespace-nowrap">Ref #</th>
                            <th className="py-2.5 px-3">Party</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">Qty</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">Price/Unit</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">Amount ({getActiveCurrencySymbol()})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                          {filteredHistory.slice(0, historyVisibleCount).map((h) => {
                            const isSale = h.txn_type === 1 || h.txn_type === 101;
                            const isPurchase = h.txn_type === 2;
                            const totalQty = (h.quantity || 0) + (h.lineitem_free_quantity || 0);
                            const subMeta = [
                              h.store_name || null,
                              h.batch_number || h.expiry_date
                                ? `${h.batch_number || 'Batch'}${h.expiry_date ? ` (${String(h.expiry_date).slice(0, 10)})` : ''}`
                                : null,
                            ].filter(Boolean).join(' · ');
                            return (
                              <tr
                                key={`${h.txn_id}-${h.lineitem_id}`}
                                data-row-id={h.txn_id || undefined}
                                onClick={() => h.txn_id && openEditableTransaction(h.txn_id, h.txn_type)}
                                className="hover:bg-primary/5 cursor-pointer transition-colors group"
                                title="Click to open editable bill / invoice"
                              >
                                <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap tabular-nums">
                                  {h.txn_date}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <Badge
                                    variant={isSale ? 'default' : isPurchase ? 'secondary' : 'outline'}
                                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                                  >
                                    {getTxnLabel(h.txn_type)}
                                  </Badge>
                                </td>
                                <td className="py-2.5 px-3 font-mono font-semibold text-foreground whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1 group-hover:text-primary transition-colors">
                                    <span>{h.txn_ref_number_char || `TXN-${h.txn_id}`}</span>
                                    <ExternalLink className="w-3 h-3 opacity-50 group-hover:opacity-100 text-primary shrink-0" />
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-foreground min-w-[140px]">
                                  <div className="truncate font-medium">
                                    {toTitleCase(h.party_name || 'Cash / Direct')}
                                  </div>
                                  {subMeta && (
                                    <div className="text-[10.5px] text-muted-foreground truncate">
                                      {subMeta}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className={`py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap tabular-nums ${isSale ? 'text-rose-500' : isPurchase ? 'text-emerald-500' : 'text-foreground'
                                    }`}
                                >
                                  {isSale ? `-${totalQty}` : isPurchase ? `+${totalQty}` : totalQty}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-muted-foreground whitespace-nowrap tabular-nums">
                                  {getActiveCurrencySymbol()}{Number(h.priceperunit || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                                  {getActiveCurrencySymbol()}{Number(h.total_amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      {filteredHistory.length > historyVisibleCount && (
                        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-center justify-between text-xs">
                          <span className="text-muted-foreground tabular-nums">
                            Showing {Math.min(historyVisibleCount, filteredHistory.length)} of {filteredHistory.length} transactions
                          </span>
                          <button
                            type="button"
                            onClick={() => setHistoryVisibleCount((c) => c + 100)}
                            className="px-3.5 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold transition-colors"
                          >
                            Load {Math.min(100, filteredHistory.length - historyVisibleCount)} More
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: WAREHOUSES BREAKDOWN & IMMUTABLE STOCK MOVEMENTS AUDIT */}
              {detailTab === 'warehouses' && selectedItem.item_type === 1 && (
                <div className="p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Warehouse Stock Allocation Matrix
                    </h3>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openAdjustStockModal(selectedItem)}
                        className="h-7 px-2.5 text-xs gap-1"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                        Adjust Stock
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          loadStores();
                          const defaultFrom =
                            selectedItem.warehouse_breakdown?.find((b) => b.quantity > 0)?.store_id ||
                            selectedItem.warehouse_breakdown?.[0]?.store_id ||
                            1;
                          openTransferModal({
                            fromStoreId: defaultFrom,
                            itemId: selectedItemId,
                          });
                          setCurrentRoute('warehouses');
                        }}
                        className="h-7 px-2.5 text-xs gap-1"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5 text-primary" />
                        Transfer Between Warehouses
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {stores.map((s) => {
                      const wb = selectedItem.warehouse_breakdown?.find((b) => b.store_id === s.store_id);
                      const qty = wb?.quantity ?? 0;
                      const val = qty * (selectedItem.item_purchase_unit_price || 0);
                      return (
                        <div
                          key={s.store_id}
                          className="p-3.5 rounded-xl border border-border bg-card flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-xs text-foreground truncate">{s.store_name}</span>
                              {s.is_default === 1 && (
                                <Badge variant="secondary" className="text-[9px] py-0">
                                  Default
                                </Badge>
                              )}
                            </div>
                            <div className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
                              {s.store_code}
                              {wb?.rack_bin_location ? ` • Rack: ${wb.rack_bin_location}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`text-sm font-mono font-bold ${qty > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
                                }`}
                            >
                              {qty} {selectedItem.base_unit_short_name || 'PCS'}
                            </div>
                            <div className="text-[10px] font-mono text-muted-foreground">
                              {getActiveCurrencySymbol()}{val.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Immutable Stock Movements Ledger for Item */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      <History className="w-3.5 h-3.5 text-primary" />
                      <span>Stock Movement Audit Ledger ({itemMovements.length})</span>
                    </div>
                    <div className="border border-border rounded-xl overflow-x-auto bg-card">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
                          <tr>
                            <th className="py-2.5 px-3">Timestamp</th>
                            <th className="py-2.5 px-3">Warehouse</th>
                            <th className="py-2.5 px-3">Movement Type</th>
                            <th className="py-2.5 px-3">Reference</th>
                            <th className="py-2.5 px-3 text-right font-mono">Delta</th>
                            <th className="py-2.5 px-3 text-right font-mono">Warehouse Bal.</th>
                            <th className="py-2.5 px-3">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {itemMovements.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-8 text-center text-muted-foreground">
                                No stock movement entries recorded yet for this item.
                              </td>
                            </tr>
                          ) : (
                            itemMovements.map((m) => (
                              <tr key={m.movement_id} className="hover:bg-secondary/30">
                                <td className="py-2 px-3 font-mono text-muted-foreground whitespace-nowrap">
                                  {String(m.created_at).slice(0, 16).replace('T', ' ')}
                                </td>
                                <td className="py-2 px-3 font-medium text-foreground">{m.store_name}</td>
                                <td className="py-2 px-3">
                                  <Badge variant="outline" className="text-[10px] font-mono">
                                    {m.movement_type}
                                  </Badge>
                                </td>
                                <td className="py-2 px-3 font-mono text-primary">{m.reference_number || '—'}</td>
                                <td
                                  className={`py-2 px-3 text-right font-mono font-bold ${m.quantity_delta >= 0 ? 'text-emerald-600' : 'text-rose-500'
                                    }`}
                                >
                                  {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-semibold text-foreground">
                                  {m.balance_after}
                                </td>
                                <td className="py-2 px-3 text-muted-foreground truncate max-w-xs">{m.notes}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                      {filteredHistory.length > historyVisibleCount && (
                        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-center justify-between text-xs">
                          <span className="text-muted-foreground tabular-nums">
                            Showing {Math.min(historyVisibleCount, filteredHistory.length)} of {filteredHistory.length} transactions
                          </span>
                          <button
                            type="button"
                            onClick={() => setHistoryVisibleCount((c) => c + 100)}
                            className="px-3.5 py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold transition-colors"
                          >
                            Load {Math.min(100, filteredHistory.length - historyVisibleCount)} More
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: BATCHES & EXPIRY DATES PER WAREHOUSE */}
              {detailTab === 'batches' && selectedItem.item_type === 1 && (
                <div className="p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Batches &amp; Expiry Tracker Across Warehouses
                      </h3>
                      <p className="text-[11px] text-muted-foreground">
                        Synced automatically with Purchase Bills, Stock Adjustments, Transfers, and Inventory &rarr; Batch &amp; Serial Tracker
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setQuickBatchForm({
                            store_id:
                              selectedItem.warehouse_breakdown?.[0]?.store_id ||
                              stores.find((s) => s.is_default)?.store_id ||
                              stores[0]?.store_id ||
                              1,
                            batch_number: '',
                            mfg_date: '',
                            expiry_date: '',
                            available_qty: 0,
                            sync_store_stock: true,
                          });
                          setIsQuickBatchOpen(true);
                        }}
                        className="h-7 px-2.5 text-xs gap-1"
                      >
                        <Plus className="w-3.5 h-3.5 text-primary" />
                        Add Batch / Expiry
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentRoute('batch-serial')}
                        className="h-7 px-2.5 text-xs gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-primary" />
                        Open Batch Tracker
                      </Button>
                    </div>
                  </div>

                  <div className="border border-border rounded-xl overflow-x-auto bg-card">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
                        <tr>
                          <th className="py-2.5 px-3">Batch #</th>
                          <th className="py-2.5 px-3">Warehouse</th>
                          <th className="py-2.5 px-3">MFG Date</th>
                          <th className="py-2.5 px-3">Expiry Date</th>
                          <th className="py-2.5 px-3 text-center">Status</th>
                          <th className="py-2.5 px-3 text-right font-mono">MRP</th>
                          <th className="py-2.5 px-3 text-right font-mono">Purchase {getActiveCurrencySymbol()}</th>
                          <th className="py-2.5 px-3 text-right font-mono">Avail Qty</th>
                          <th className="py-2.5 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {itemBatches.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-10 text-center text-muted-foreground">
                              <Boxes className="w-8 h-8 mx-auto mb-2 opacity-30" />
                              No batches recorded for {selectedItem.item_name}. Add a batch above or enter Batch / Expiry on Purchase Bills.
                            </td>
                          </tr>
                        ) : (
                          itemBatches.map((b) => (
                            <tr key={b.batch_id} className="hover:bg-secondary/30">
                              <td className="py-2.5 px-3 font-mono font-bold text-foreground">{b.batch_number}</td>
                              <td className="py-2.5 px-3 font-medium text-foreground">{b.store_name || 'Main Warehouse'}</td>
                              <td className="py-2.5 px-3 font-mono text-muted-foreground">{b.mfg_date || '—'}</td>
                              <td className="py-2.5 px-3 font-mono text-muted-foreground">{b.expiry_date || '—'}</td>
                              <td className="py-2.5 px-3 text-center">
                                {b.expiry_status === 'expired' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-500">
                                    <AlertTriangle className="w-3 h-3" /> Expired
                                  </span>
                                ) : b.expiry_status === 'expiring_soon' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-500">
                                    <Clock className="w-3 h-3" /> {b.days_to_expiry}d left
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-500">
                                    <ShieldCheck className="w-3 h-3" /> Healthy
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono">{getActiveCurrencySymbol()}{(b.mrp || 0).toFixed(2)}</td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {maskCounterCost ? '••••' : `${getActiveCurrencySymbol()}${(b.purchase_price || 0).toFixed(2)}`}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground">{b.available_qty}</td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteBatch(b.batch_id);
                                    loadBatches({ item_id: selectedItemId });
                                  }}
                                  className="p-1 text-muted-foreground hover:text-rose-500 rounded"
                                  title="Remove Batch"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Package className="w-12 h-12 text-muted-foreground/30" />
              <h3 className="text-sm font-semibold text-foreground">Select an Item</h3>
              <p className="text-xs text-muted-foreground max-w-xs">
                Choose an item from the catalog on the left to view MRP, warehouse allocations, batches, expiry status, and full transaction history.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Quick Add Batch Modal (Backdrop-Dismissible) */}
      {isQuickBatchOpen && selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsQuickBatchOpen(false);
              restoreAfterOverlay(selectedItem?.item_id || selectedItem?.id);
            }
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-border bg-secondary/30 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-foreground">Add Batch / Expiry Date</h3>
                <p className="text-[11px] text-muted-foreground">{selectedItem.item_name}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsQuickBatchOpen(false);
                  restoreAfterOverlay(selectedItem?.item_id || selectedItem?.id);
                }}
                className="text-muted-foreground hover:text-foreground text-sm"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleSaveQuickBatch} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Warehouse *</label>
                <ModernSelect
                  value={quickBatchForm.store_id}
                  onChange={(e) => setQuickBatchForm({ ...quickBatchForm, store_id: Number(e.target.value) || 1 })}
                  className="w-full h-9 px-2.5 rounded-lg bg-background border border-border"
                >
                  {stores.map((s) => (
                    <option key={s.store_id} value={s.store_id}>
                      {s.store_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Batch Number</label>
                  <input
                    type="text"
                    placeholder="Auto if Expiry set"
                    value={quickBatchForm.batch_number}
                    onChange={(e) => setQuickBatchForm({ ...quickBatchForm, batch_number: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Quantity *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={quickBatchForm.available_qty || ''}
                    onChange={(e) =>
                      setQuickBatchForm({ ...quickBatchForm, available_qty: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-background border border-border font-mono text-right"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">MFG Date</label>
                  <input
                    type="date"
                    value={quickBatchForm.mfg_date}
                    onChange={(e) => setQuickBatchForm({ ...quickBatchForm, mfg_date: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={quickBatchForm.expiry_date}
                    onChange={(e) => setQuickBatchForm({ ...quickBatchForm, expiry_date: e.target.value })}
                    className="w-full h-9 px-2.5 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-muted-foreground cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={quickBatchForm.sync_store_stock}
                  onChange={(e) => setQuickBatchForm({ ...quickBatchForm, sync_store_stock: e.target.checked })}
                />
                <span>Also add quantity to Warehouse Stock</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setIsQuickBatchOpen(false);
                    restoreAfterOverlay(selectedItem?.item_id || selectedItem?.id);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  Save Batch
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modals */}
      <AdjustStockModal />
      <BarcodeLabelModal
        item={barcodeModalItem}
        isOpen={Boolean(barcodeModalItem)}
        onClose={() => {
          setBarcodeModalItem(null);
          restoreAfterOverlay();
        }}
      />
      <BulkUpdateItemsModal
        isOpen={isBulkUpdateOpen}
        onClose={() => {
          setIsBulkUpdateOpen(false);
          restoreAfterOverlay();
        }}
        items={items}
        categories={categories}
        taxes={taxCodes}
        onUpdated={() => {
          loadItems();
          loadStats();
          window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        }}
      />
      <PartyRatesModal
        isOpen={isPartyRatesOpen}
        onClose={() => {
          setIsPartyRatesOpen(false);
          restoreAfterOverlay();
        }}
        items={items}
      />

      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => {
          setPrintTarget(null);
          restoreAfterOverlay();
        }}
      />
    </div>
  );
};
