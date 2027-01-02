import React, { useEffect, useMemo, useState } from 'react';
import {
  Warehouse,
  Plus,
  ArrowRightLeft,
  Search,
  Building2,
  Boxes,
  AlertTriangle,
  Edit2,
  Printer,
  RefreshCw,
  CheckCircle2,
  History,
  Layers,
  MapPin,
  SlidersHorizontal,
  X,
  Trash2,
  FileSpreadsheet,
  ArrowRight,
  Package,
  MessageSquare,
} from 'lucide-react';
import { useInventoryStore } from '../../store/inventory.store';
import { useUIStore } from '../../store/ui.store';
import { useCompanyStore } from '../../store/company.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildGenericReportAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { useItemStore } from '../../store/item.store';
import { Store, StoreTransfer, StoreTransferInput, WarehouseInventoryRow } from '../../types/inventory';
import { Item } from '../../types/item';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { TransactionFilterBar, StandardDatePreset, getPresetDateRange } from '../../components/common/TransactionFilterBar';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { PrintPreviewTarget } from '../../types/print';
import { exportReportToExcel } from '../../utils/export-utils';
import { AdjustStockModal } from '../items/AdjustStockModal';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type DetailTab = 'inventory' | 'transfers' | 'movements';

export const WarehousesView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    stores,
    selectedStore,
    stockSummaries,
    warehouseInventory,
    stockMovements,
    transfers,
    isStoreModalOpen,
    isTransferModalOpen,
    transferPrefill,
    editingStore,
    isLoading,
    loadStores,
    loadStockSummaries,
    loadWarehouseInventory,
    loadStockMovements,
    loadTransfers,
    createStore,
    updateStore,
    updateStoreRackBin,
    reconcileStock,
    transferStock,
    setSelectedStore,
    openStoreModal,
    closeStoreModal,
    openTransferModal,
    closeTransferModal,
  } = useInventoryStore();

  const { items, loadItems } = useItemStore();
  const { activeCompany } = useCompanyStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  // Master-detail state: null selectedStoreId => Consolidated ("All Warehouses")
  const initialSnap = useMemo(() => getInitialRouteSnapshot('warehouses'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(
    () => (typeof initialSnapFilters?.selectedStoreId === 'number' ? initialSnapFilters.selectedStoreId : null)
  );
  const [railSearch, setRailSearch] = useState(
    () => (typeof initialSnapFilters?.railSearch === 'string' ? initialSnapFilters.railSearch : '')
  );
  const [detailTab, setDetailTab] = useState<DetailTab>(() => {
    const t = initialSnap?.subTab;
    return t === 'transfers' || t === 'movements' || t === 'inventory' ? t : 'inventory';
  });

  // Filter states for Detail pane
  const [invSearch, setInvSearch] = useState(
    () => (typeof initialSnapFilters?.invSearch === 'string' ? initialSnapFilters.invSearch : '')
  );
  const [lowStockOnly, setLowStockOnly] = useState(() => Boolean(initialSnapFilters?.lowStockOnly));

  const defaultRange = useMemo(() => getPresetDateRange('this_year'), []);
  const [movSearch, setMovSearch] = useState(
    () => (typeof initialSnapFilters?.movSearch === 'string' ? initialSnapFilters.movSearch : '')
  );
  const [movPreset, setMovPreset] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.movPreset as StandardDatePreset) || 'this_year'
  );
  const [movStartDate, setMovStartDate] = useState(
    () => (typeof initialSnapFilters?.movStartDate === 'string' ? initialSnapFilters.movStartDate : defaultRange.startDate)
  );
  const [movEndDate, setMovEndDate] = useState(
    () => (typeof initialSnapFilters?.movEndDate === 'string' ? initialSnapFilters.movEndDate : defaultRange.endDate)
  );
  const [movTypeFilter, setMovTypeFilter] = useState<string>(
    () => (typeof initialSnapFilters?.movTypeFilter === 'string' ? initialSnapFilters.movTypeFilter : 'ALL')
  );

  const [transferSearch, setTransferSearch] = useState(
    () => (typeof initialSnapFilters?.transferSearch === 'string' ? initialSnapFilters.transferSearch : '')
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'warehouses',
    subTab: detailTab,
    filters: {
      selectedStoreId,
      railSearch,
      invSearch,
      lowStockOnly,
      movSearch,
      movPreset,
      movStartDate,
      movEndDate,
      movTypeFilter,
      transferSearch,
    },
    onRestore: (snap) => {
      if (snap.subTab === 'inventory' || snap.subTab === 'transfers' || snap.subTab === 'movements') {
        setDetailTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.selectedStoreId === 'number' || f.selectedStoreId === null) setSelectedStoreId(f.selectedStoreId);
      if (typeof f.railSearch === 'string') setRailSearch(f.railSearch);
      if (typeof f.invSearch === 'string') setInvSearch(f.invSearch);
      if (typeof f.lowStockOnly === 'boolean') setLowStockOnly(f.lowStockOnly);
      if (typeof f.movSearch === 'string') setMovSearch(f.movSearch);
      if (f.movPreset) setMovPreset(f.movPreset as StandardDatePreset);
      if (typeof f.movStartDate === 'string') setMovStartDate(f.movStartDate);
      if (typeof f.movEndDate === 'string') setMovEndDate(f.movEndDate);
      if (typeof f.movTypeFilter === 'string') setMovTypeFilter(f.movTypeFilter);
      if (typeof f.transferSearch === 'string') setTransferSearch(f.transferSearch);
    },
  });

  // Inline rack/bin editing modal
  const [editingRackRow, setEditingRackRow] = useState<WarehouseInventoryRow | null>(null);
  const [rackBinValue, setRackBinValue] = useState('');
  const [minStockValue, setMinStockValue] = useState('0');

  // Inline AdjustStock modal item
  const [adjustModalItem, setAdjustModalItem] = useState<Item | null>(null);

  // Print target & sync toast
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useOverlayFocusRestore(
    Boolean(isStoreModalOpen || isTransferModalOpen || editingRackRow || adjustModalItem || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(isStoreModalOpen, closeStoreModal);
  useEscapeKeyDismiss(isTransferModalOpen, closeTransferModal);
  useEscapeKeyDismiss(Boolean(editingRackRow), () => setEditingRackRow(null));

  // Store Create/Edit Modal State
  const [storeName, setStoreName] = useState('');
  const [storeCode, setStoreCode] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeIsDefault, setStoreIsDefault] = useState(false);

  // Multi-Item Transfer Modal State
  const [fromStoreId, setFromStoreId] = useState<number>(1);
  const [toStoreId, setToStoreId] = useState<number>(2);
  const [transferDate, setTransferDate] = useState(new Date().toISOString().split('T')[0]);
  const [transferRefNo, setTransferRefNo] = useState('');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferItems, setTransferItems] = useState<{ item_id: number; quantity: number; batch_number?: string }[]>([
    { item_id: 0, quantity: 1, batch_number: '' },
  ]);
  const [transferError, setTransferError] = useState<string | null>(null);

  // Initial load + listen to data-changed
  useEffect(() => {
    loadStores();
    loadStockSummaries();
    loadWarehouseInventory(selectedStoreId || undefined);
    loadTransfers();
    loadStockMovements({ store_id: selectedStoreId || undefined });
    loadItems();
  }, [
    loadStores,
    loadStockSummaries,
    loadWarehouseInventory,
    loadTransfers,
    loadStockMovements,
    loadItems,
    selectedStoreId,
  ]);

  // Apply store selection to store state cleanly
  useEffect(() => {
    const matched = stores.find((s) => s.store_id === selectedStoreId) || null;
    if (matched?.store_id !== selectedStore?.store_id) {
      setSelectedStore(matched);
    }
  }, [selectedStoreId, stores, selectedStore, setSelectedStore]);

  // Hydrate Store modal
  useEffect(() => {
    if (editingStore) {
      setStoreName(editingStore.store_name);
      setStoreCode(editingStore.store_code);
      setStoreAddress(editingStore.address || '');
      setStorePhone(editingStore.phone || '');
      setStoreIsDefault(Boolean(editingStore.is_default));
    } else {
      setStoreName('');
      setStoreCode('');
      setStoreAddress('');
      setStorePhone('');
      setStoreIsDefault(false);
    }
  }, [editingStore, isStoreModalOpen]);

  // Hydrate Transfer modal defaults + prefill
  useEffect(() => {
    if (!isTransferModalOpen) return;
    setTransferError(null);
    setTransferDate(new Date().toISOString().split('T')[0]);
    setTransferRefNo('');
    setTransferNotes('');

    const defaultFrom =
      transferPrefill?.fromStoreId ||
      selectedStoreId ||
      stores.find((s) => s.is_default)?.store_id ||
      stores[0]?.store_id ||
      1;
    const altStore = stores.find((s) => s.store_id !== defaultFrom)?.store_id || defaultFrom;

    setFromStoreId(defaultFrom);
    setToStoreId(altStore);

    if (transferPrefill?.itemId) {
      setTransferItems([{ item_id: transferPrefill.itemId, quantity: 1, batch_number: '' }]);
    } else {
      setTransferItems([{ item_id: 0, quantity: 1, batch_number: '' }]);
    }
  }, [isTransferModalOpen, transferPrefill, selectedStoreId, stores]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  // KPI computations
  const consolidatedKpis = useMemo(() => {
    const totalWarehouses = stores.length;
    const totalValuation = stockSummaries.reduce((acc, s) => acc + (s.totalStockValue || 0), 0);
    const totalQty = stockSummaries.reduce((acc, s) => acc + (s.totalQuantity || 0), 0);
    const totalLowStock = stockSummaries.reduce((acc, s) => acc + (s.lowStockItemsCount || 0), 0);
    return { totalWarehouses, totalValuation, totalQty, totalLowStock };
  }, [stores.length, stockSummaries]);

  const filteredStores = useMemo(() => {
    const q = railSearch.trim().toLowerCase();
    if (!q) return stores;
    return stores.filter(
      (s) =>
        s.store_name.toLowerCase().includes(q) ||
        s.store_code.toLowerCase().includes(q) ||
        (s.address || '').toLowerCase().includes(q)
    );
  }, [stores, railSearch]);

  // Tab 1: Inventory rows filtered + sorted
  const filteredInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return warehouseInventory.filter((row) => {
      if (lowStockOnly && (row.min_stock_level <= 0 || row.quantity > row.min_stock_level)) {
        return false;
      }
      if (!q) return true;
      return (
        row.item_name.toLowerCase().includes(q) ||
        row.item_code.toLowerCase().includes(q) ||
        row.store_name.toLowerCase().includes(q) ||
        row.rack_bin_location.toLowerCase().includes(q)
      );
    });
  }, [warehouseInventory, invSearch, lowStockOnly]);

  const invSort = useTableSort<WarehouseInventoryRow, 'item_name' | 'store_name' | 'quantity' | 'purchase_price' | 'stock_value'>(
    filteredInventory,
    {
      item_name: (r) => r.item_name,
      store_name: (r) => r.store_name,
      quantity: (r) => r.quantity,
      purchase_price: (r) => r.purchase_price,
      stock_value: (r) => r.stock_value,
    }
  );

  // Tab 2: Transfers filtered
  const filteredTransfers = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    return transfers.filter((t) => {
      if (selectedStoreId && t.from_store_id !== selectedStoreId && t.to_store_id !== selectedStoreId) {
        return false;
      }
      if (!q) return true;
      return (
        t.transfer_number.toLowerCase().includes(q) ||
        t.from_store_name.toLowerCase().includes(q) ||
        t.to_store_name.toLowerCase().includes(q) ||
        (t.notes || '').toLowerCase().includes(q)
      );
    });
  }, [transfers, selectedStoreId, transferSearch]);

  const transferSort = useTableSort<StoreTransfer, 'transfer_number' | 'transfer_date' | 'items_count' | 'total_quantity'>(
    filteredTransfers,
    {
      transfer_number: (t) => t.transfer_number,
      transfer_date: (t) => t.transfer_date,
      items_count: (t) => t.items_count,
      total_quantity: (t) => t.total_quantity,
    }
  );

  // Tab 3: Stock Movements filtered
  const filteredMovements = useMemo(() => {
    const q = movSearch.trim().toLowerCase();
    return stockMovements.filter((m) => {
      if (selectedStoreId && m.store_id !== selectedStoreId) return false;
      if (movTypeFilter !== 'ALL' && m.movement_type !== movTypeFilter) return false;
      const d = (m.created_at || '').slice(0, 10);
      if (movStartDate && d && d < movStartDate) return false;
      if (movEndDate && d && d > movEndDate) return false;
      if (!q) return true;
      return (
        m.item_name.toLowerCase().includes(q) ||
        m.reference_number.toLowerCase().includes(q) ||
        m.store_name.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q)
      );
    });
  }, [stockMovements, selectedStoreId, movTypeFilter, movStartDate, movEndDate, movSearch]);

  // Helper: live stock in selected source store for transfer validation
  const getSourceAvailableQty = (itemId: number): number => {
    const item = items.find((i) => (i.item_id || i.id) === itemId);
    if (!item) return 0;
    const entry = item.warehouse_breakdown?.find((b) => b.store_id === fromStoreId);
    return entry ? entry.quantity : fromStoreId === 1 ? item.item_stock_quantity : 0;
  };

  const hasOverTransfer = useMemo(() => {
    if (fromStoreId === toStoreId) return true;
    return transferItems.some((ti) => {
      if (!ti.item_id || ti.quantity <= 0) return true;
      return ti.quantity > getSourceAvailableQty(ti.item_id);
    });
  }, [fromStoreId, toStoreId, transferItems, items]);

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeName.trim() || !storeCode.trim()) return;
    if (editingStore?.store_id) {
      await updateStore(editingStore.store_id, {
        store_name: storeName.trim(),
        store_code: storeCode.trim().toUpperCase(),
        address: storeAddress.trim(),
        phone: storePhone.trim(),
        is_default: storeIsDefault ? 1 : 0,
      });
      showToast(`Updated warehouse "${storeName.trim()}"`);
    } else {
      await createStore({
        store_name: storeName.trim(),
        store_code: storeCode.trim().toUpperCase(),
        address: storeAddress.trim(),
        phone: storePhone.trim(),
        is_default: storeIsDefault ? 1 : 0,
      });
      showToast(`Created warehouse "${storeName.trim()}"`);
    }
  };

  const handleShareTransferChallanWhatsApp = async (transferId: number) => {
    const full = await window.api.getStoreTransferById(transferId);
    if (!full) return;
    const compName = activeCompany?.name || 'Our Business';
    openWhatsAppShare({
      documentType: 'STOCK_TRANSFER',
      title: `Share Transfer Challan ${full.transfer_number}`,
      refNumber: full.transfer_number,
      date: full.transfer_date,
      defaultMessage: `*STOCK TRANSFER CHALLAN: ${full.transfer_number}* (${compName})\n• From: ${full.from_store_name}\n• To: ${full.to_store_name}\n• Date: ${full.transfer_date}\n• Items: ${full.items_count} SKUs | Total Qty: ${full.total_quantity}`,
      pdfHtmlBuilder: () =>
        buildGenericReportAttachmentHtml({
          title: `STOCK TRANSFER CHALLAN — ${full.transfer_number}`,
          subtitle: `${full.from_store_name} → ${full.to_store_name} | Date: ${full.transfer_date}`,
          companyName: compName,
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          summaryPairs: [
            { label: 'Source Warehouse', value: full.from_store_name },
            { label: 'Destination Warehouse', value: full.to_store_name },
            { label: 'Distinct SKUs', value: String(full.items_count) },
            { label: 'Total Quantity', value: String(full.total_quantity) },
          ],
          columns: [
            { key: 'sr', label: '#', align: 'center' },
            { key: 'item_code', label: 'SKU / Code' },
            { key: 'item_name', label: 'Item Description' },
            { key: 'batch_number', label: 'Batch No.' },
            { key: 'quantity', label: 'Transferred Qty', align: 'right' },
          ],
          rows: (full.items || []).map((it, idx) => ({
            sr: idx + 1,
            item_code: it.item_code || '—',
            item_name: it.item_name,
            batch_number: it.batch_number || '—',
            quantity: it.quantity,
          })),
        }),
      pdfFileName: full.transfer_number,
    });
  };

  const handleShareActiveWarehouseTabWhatsApp = () => {
    const scopeLabel = selectedStore ? `${selectedStore.store_name} (${selectedStore.store_code})` : 'All Warehouses (Consolidated)';
    const compName = activeCompany?.name || 'Our Business';
    const title =
      detailTab === 'inventory'
        ? `Godown Stock Inventory — ${scopeLabel}`
        : detailTab === 'movements'
          ? `Stock Movement Audit Log — ${scopeLabel}`
          : `Inter-Warehouse Stock Transfers — ${scopeLabel}`;

    openWhatsAppShare({
      documentType: 'REPORT',
      title: `Share ${title}`,
      refNumber: title.replace(/\s+/g, '_'),
      defaultMessage: `*${title}* — ${compName}\nGenerated: ${new Date().toISOString().split('T')[0]}`,
      pdfHtmlBuilder: () =>
        buildGenericReportAttachmentHtml({
          title,
          subtitle: scopeLabel,
          companyName: compName,
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          columns:
            detailTab === 'inventory'
              ? [
                  { key: 'item_name', label: 'Item Name' },
                  { key: 'store_name', label: 'Godown' },
                  { key: 'quantity', label: 'Qty', align: 'right' },
                  { key: 'stock_value', label: `Stock Value (${getActiveCurrencySymbol()})`, align: 'right' },
                ]
              : [
                  { key: 'date', label: 'Date' },
                  { key: 'ref', label: 'Ref #' },
                  { key: 'summary', label: 'Details' },
                  { key: 'qty', label: 'Qty', align: 'right' },
                ],
          rows:
            detailTab === 'inventory'
              ? invSort.sortedItems.map((r) => ({
                  item_name: r.item_name,
                  store_name: r.store_name,
                  quantity: `${r.quantity} ${r.unit_short_name}`,
                  stock_value: `${getActiveCurrencySymbol()}${Number(r.stock_value || 0).toFixed(2)}`,
                }))
              : detailTab === 'transfers'
                ? filteredTransfers.map((t) => ({
                    date: t.transfer_date,
                    ref: t.transfer_number,
                    summary: `${t.from_store_name} → ${t.to_store_name}`,
                    qty: t.total_quantity,
                  }))
                : filteredMovements.map((m: any) => ({
                    date: String(m.movement_date || m.created_at || '').slice(0, 10),
                    ref: m.reference_number || m.movement_type || '—',
                    summary: `${m.item_name || ''} (${m.store_name || ''})`,
                    qty: m.quantity_delta ?? m.quantity ?? 0,
                  })),
        }),
      pdfFileName: `Warehouse_${detailTab}_${new Date().toISOString().split('T')[0]}`,
    });
  };

  const openTransferChallanPrint = async (transferId: number) => {
    const full = await window.api.getStoreTransferById(transferId);
    if (!full) return;
    setPrintTarget({
      kind: 'report',
      report: {
        title: `STOCK TRANSFER CHALLAN — ${full.transfer_number}`,
        subtitle: `${full.from_store_name}  →  ${full.to_store_name}`,
        dateRange: `Transfer Date: ${full.transfer_date}`,
        filtersText: full.notes ? `Notes: ${full.notes}` : undefined,
        summaryCards: [
          { label: 'Source Godown', value: full.from_store_name, accent: 'default' },
          { label: 'Destination Godown', value: full.to_store_name, accent: 'blue' },
          { label: 'Distinct SKUs', value: String(full.items_count), accent: 'default' },
          { label: 'Total Quantity', value: String(full.total_quantity), accent: 'green' },
        ],
        columns: [
          { key: 'sr', label: '#', align: 'center' },
          { key: 'item_code', label: 'SKU / Code', isMono: true },
          { key: 'item_name', label: 'Item Description' },
          { key: 'batch_number', label: 'Batch No.', isMono: true },
          { key: 'quantity', label: 'Transferred Qty', align: 'right', isMono: true },
        ],
        rows: (full.items || []).map((it, idx) => ({
          sr: idx + 1,
          item_code: it.item_code || '—',
          item_name: it.item_name,
          batch_number: it.batch_number || '—',
          quantity: it.quantity,
        })),
        totalsRow: {
          sr: '',
          item_code: 'TOTAL',
          item_name: `${full.items?.length || 0} Line Items`,
          batch_number: '',
          quantity: full.total_quantity,
        },
        notes: full.notes || 'Internal Inter-Warehouse Stock Transfer Challan.',
      },
    });
  };

  const handleSubmitTransfer = async (andPrint = false) => {
    setTransferError(null);
    if (fromStoreId === toStoreId) {
      setTransferError('Source and Destination godowns must be different.');
      return;
    }
    const validItems = transferItems.filter((ti) => ti.item_id > 0 && ti.quantity > 0);
    if (validItems.length === 0) {
      setTransferError('Select at least one item with positive quantity.');
      return;
    }
    for (const ti of validItems) {
      const avail = getSourceAvailableQty(ti.item_id);
      if (ti.quantity > avail) {
        const itm = items.find((i) => (i.item_id || i.id) === ti.item_id);
        setTransferError(
          `Insufficient stock for "${itm?.item_name || ti.item_id}" in source godown. Available: ${avail}, Requested: ${ti.quantity}`
        );
        return;
      }
    }

    const payload: StoreTransferInput = {
      transfer_date: transferDate,
      from_store_id: fromStoreId,
      to_store_id: toStoreId,
      reference_no: transferRefNo.trim() || undefined,
      status: 'COMPLETED',
      notes: transferNotes.trim(),
      items: validItems,
    };

    const created = await transferStock(payload);
    if (created) {
      await loadItems();
      showToast(`Transferred ${created.total_quantity} units (${created.transfer_number})`);
      if (andPrint) {
        await openTransferChallanPrint(created.transfer_id);
      }
    }
  };

  const handleReconcile = async () => {
    const res = await reconcileStock();
    await loadItems();
    if (res) {
      showToast(
        res.reconciledItems > 0
          ? `Reconciled ${res.reconciledItems} items (${res.totalDeltaAllocated} units synced to Primary Godown)`
          : 'All warehouse balances already 100% synchronized with Global Stock!'
      );
    }
  };

  const handlePrintActiveTab = () => {
    const scopeLabel = selectedStore ? `${selectedStore.store_name} (${selectedStore.store_code})` : 'All Warehouses (Consolidated)';
    if (detailTab === 'inventory') {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Godown Stock Inventory Register',
          subtitle: scopeLabel,
          dateRange: `As of ${new Date().toISOString().split('T')[0]}`,
          summaryCards: [
            { label: 'SKUs Shown', value: String(invSort.sortedItems.length) },
            {
              label: 'Total Units',
              value: invSort.sortedItems.reduce((a, r) => a + r.quantity, 0).toLocaleString(getBaseCurrencyMeta().locale),
              accent: 'blue',
            },
            {
              label: 'Total Stock Value',
              value: `${getActiveCurrencySymbol()}${invSort.sortedItems.reduce((a, r) => a + r.stock_value, 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              accent: 'green',
            },
          ],
          columns: [
            { key: 'item_name', label: 'Item Name' },
            { key: 'store_name', label: 'Godown' },
            { key: 'rack_bin_location', label: 'Rack / Bin', isMono: true },
            { key: 'quantity', label: 'Qty', align: 'right', isMono: true },
            { key: 'purchase_price', label: 'Pur. Price', align: 'right', isCurrency: true },
            { key: 'stock_value', label: 'Stock Value', align: 'right', isCurrency: true },
          ],
          rows: invSort.sortedItems.map((r) => ({
            item_name: `${r.item_name}${r.item_code ? ` (${r.item_code})` : ''}`,
            store_name: r.store_name,
            rack_bin_location: r.rack_bin_location || '—',
            quantity: `${r.quantity} ${r.unit_short_name}`,
            purchase_price: r.purchase_price,
            stock_value: r.stock_value,
          })),
        },
      });
    } else if (detailTab === 'movements') {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Stock Movement Audit Ledger',
          subtitle: scopeLabel,
          dateRange: `${movStartDate} to ${movEndDate}`,
          columns: [
            { key: 'date', label: 'Date / Time', isMono: true },
            { key: 'store_name', label: 'Godown' },
            { key: 'item_name', label: 'Item' },
            { key: 'movement_type', label: 'Type' },
            { key: 'reference_number', label: 'Ref #', isMono: true },
            { key: 'quantity_delta', label: 'Delta', align: 'right', isMono: true },
            { key: 'balance_after', label: 'Balance', align: 'right', isMono: true },
          ],
          rows: filteredMovements.map((m) => ({
            date: m.created_at,
            store_name: m.store_name,
            item_name: m.item_name,
            movement_type: m.movement_type,
            reference_number: m.reference_number || '—',
            quantity_delta: m.quantity_delta > 0 ? `+${m.quantity_delta}` : `${m.quantity_delta}`,
            balance_after: m.balance_after,
          })),
        },
      });
    } else {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Inter-Warehouse Stock Transfer Register',
          subtitle: scopeLabel,
          columns: [
            { key: 'transfer_number', label: 'Transfer #', isMono: true },
            { key: 'transfer_date', label: 'Date', isMono: true },
            { key: 'route', label: 'Origin → Destination' },
            { key: 'items_count', label: 'Items', align: 'right', isMono: true },
            { key: 'total_quantity', label: 'Total Qty', align: 'right', isMono: true },
          ],
          rows: transferSort.sortedItems.map((t) => ({
            transfer_number: t.transfer_number,
            transfer_date: t.transfer_date,
            route: `${t.from_store_name} → ${t.to_store_name}`,
            items_count: t.items_count,
            total_quantity: t.total_quantity,
          })),
        },
      });
    }
  };

  const handleExportActiveTab = () => {
    if (detailTab === 'inventory') {
      exportReportToExcel('Godown_Stock_Inventory', [
        {
          name: 'Godown Stock',
          data: invSort.sortedItems.map((r) => ({
            'Item Name': r.item_name,
            SKU: r.item_code,
            Warehouse: r.store_name,
            'Rack / Bin': r.rack_bin_location || '',
            Quantity: r.quantity,
            Unit: r.unit_short_name,
            'Purchase Price': r.purchase_price,
            'Sale Price': r.sale_price,
            'Stock Value': r.stock_value,
          })),
        },
      ]);
    } else if (detailTab === 'transfers') {
      exportReportToExcel('Inter_Warehouse_Transfers', [
        {
          name: 'Transfers',
          data: transferSort.sortedItems.map((t) => ({
            'Transfer #': t.transfer_number,
            Date: t.transfer_date,
            'From Godown': t.from_store_name,
            'To Godown': t.to_store_name,
            Items: t.items_count,
            'Total Qty': t.total_quantity,
            Notes: t.notes || '',
          })),
        },
      ]);
    } else {
      exportReportToExcel('Stock_Movement_Audit_Log', [
        {
          name: 'Stock Movements',
          data: filteredMovements.map((m) => ({
            Timestamp: m.created_at,
            Godown: m.store_name,
            Item: m.item_name,
            Type: m.movement_type,
            Reference: m.reference_number,
            'Qty Delta': m.quantity_delta,
            'Balance After': m.balance_after,
            Notes: m.notes,
          })),
        },
      ]);
    }
  };

  return (
    <div className="min-h-full flex flex-col space-y-5 text-foreground">
      {/* Top Header */}
      <div className="rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Warehouse className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug">
              Godowns &amp; Stores Management
            </h1>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5">
              Single-source-of-truth per-warehouse physical inventory, rack/bin locations, and audited stock transfers
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {toastMsg && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-xs font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {toastMsg}
            </span>
          )}
          <Button variant="outline" size="sm" onClick={handleReconcile} disabled={isLoading} className="gap-1.5">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Sync All Stock
          </Button>
          <Button variant="outline" size="sm" onClick={() => openStoreModal()} className="gap-1.5">
            <Plus className="w-3.5 h-3.5" />
            Add Godown / Store
          </Button>
          <Button
            size="sm"
            onClick={() => openTransferModal({ fromStoreId: selectedStoreId || undefined })}
            disabled={stores.length < 2}
            className="gap-1.5"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            Transfer Stock
          </Button>
        </div>
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="px-6 py-3 grid grid-cols-2 lg:grid-cols-4 gap-3 border-b border-border bg-card/10">
        <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Active Godowns
            </span>
            <span className="text-xl font-bold font-mono text-foreground">{consolidatedKpis.totalWarehouses}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-primary/10 text-primary">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Net Stock Valuation
            </span>
            <span className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {getActiveCurrencySymbol()}{consolidatedKpis.totalValuation.toLocaleString(getBaseCurrencyMeta().locale, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <CurrencyIcon className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Total Stock Units
            </span>
            <span className="text-xl font-bold font-mono text-blue-600 dark:text-blue-400">
              {consolidatedKpis.totalQty.toLocaleString(getBaseCurrencyMeta().locale)}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <Boxes className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Low Stock Alerts
            </span>
            <span
              className={`text-xl font-bold font-mono ${consolidatedKpis.totalLowStock > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'
                }`}
            >
              {consolidatedKpis.totalLowStock}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Master-Detail Split-Pane Workspace (~28% Left Rail | ~72% Right Detail) */}
      <div className="flex-1 flex flex-col md:flex-row">
        {/* LEFT MASTER RAIL: Warehouses & Consolidated Selector */}
        <aside className="w-full md:w-72 xl:w-80 border-r border-border flex flex-col bg-card/20 shrink-0 md:sticky md:top-0 md:self-start md:max-h-[calc(100vh-5.5rem)]">
          <div className="p-3 border-b border-border space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
              <input
                type="text"
                value={railSearch}
                onChange={(e) => setRailSearch(e.target.value)}
                placeholder="Search godowns..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-secondary border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          <div data-scroll-key="warehouses-rail-list" className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
            {/* Consolidated All Warehouses Card */}
            <button
              type="button"
              onClick={() => setSelectedStoreId(null)}
              className={`w-full text-left p-3 rounded-xl border transition-all ${selectedStoreId === null
                ? 'border-primary bg-primary/10 shadow-xs'
                : 'border-border bg-card hover:bg-secondary/40'
                }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-primary" />
                  All Warehouses (Consolidated)
                </span>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {stores.length}
                </Badge>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                <span>Qty: {consolidatedKpis.totalQty.toLocaleString(getBaseCurrencyMeta().locale)}</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {getActiveCurrencySymbol()}{consolidatedKpis.totalValuation.toLocaleString(getBaseCurrencyMeta().locale, { maximumFractionDigits: 0 })}
                </span>
              </div>
            </button>

            {/* Individual Godown Cards */}
            {filteredStores.map((store) => {
              const summary = stockSummaries.find((s) => s.store_id === store.store_id);
              const isSelected = selectedStoreId === store.store_id;
              return (
                <div
                  key={store.store_id}
                  onClick={() => setSelectedStoreId(store.store_id ?? null)}
                  className={`p-3 rounded-xl border transition-all cursor-pointer group ${isSelected
                    ? 'border-primary bg-primary/10 shadow-xs'
                    : 'border-border bg-card hover:bg-secondary/40'
                    }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-foreground truncate">{store.store_name}</span>
                        {store.is_default === 1 && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-primary/15 text-primary">
                            Primary
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                        Code: {store.store_code}
                        {store.address ? ` • ${store.address}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openStoreModal(store);
                      }}
                      title="Edit Warehouse Details"
                      className="p-1 rounded-md text-muted-foreground hover:text-primary hover:bg-secondary transition-colors opacity-70 group-hover:opacity-100"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-border/60 grid grid-cols-3 gap-1 text-[11px] font-mono">
                    <div>
                      <span className="text-[9px] text-muted-foreground block font-sans">SKUs</span>
                      <span className="font-bold text-foreground">{summary?.totalItemsCount || 0}</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-muted-foreground block font-sans">Qty</span>
                      <span className="font-bold text-foreground">{summary?.totalQuantity || 0}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[9px] text-muted-foreground block font-sans">Value</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {getActiveCurrencySymbol()}{Math.round(summary?.totalStockValue || 0).toLocaleString(getBaseCurrencyMeta().locale)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* RIGHT DETAIL WORKSPACE */}
        <section className="flex-1 flex flex-col min-w-0 bg-background">
          {/* Workspace Sub-Tabs + Export/Print Toolbar */}
          <div className="px-5 py-2.5 border-b border-border bg-card/30 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 bg-secondary/60 p-1 rounded-xl border border-border">
              <button
                type="button"
                onClick={() => setDetailTab('inventory')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${detailTab === 'inventory'
                  ? 'bg-card text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <Boxes className="w-3.5 h-3.5" />
                Godown Stock Inventory ({filteredInventory.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('transfers')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${detailTab === 'transfers'
                  ? 'bg-card text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Inter-Warehouse Transfers ({filteredTransfers.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('movements')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${detailTab === 'movements'
                  ? 'bg-card text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <History className="w-3.5 h-3.5" />
                Stock Movement Audit Log ({filteredMovements.length})
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="sm" onClick={handleExportActiveTab} className="h-8 text-xs gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                Excel
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleShareActiveWarehouseTabWhatsApp}
                className="h-8 text-xs gap-1.5 text-emerald-600 border-emerald-500/40 hover:bg-emerald-500/10"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                WhatsApp
              </Button>
              <Button variant="outline" size="sm" onClick={handlePrintActiveTab} className="h-8 text-xs gap-1.5">
                <Printer className="w-3.5 h-3.5 text-primary" />
                Print
              </Button>
            </div>
          </div>

          {/* TAB 1: GODOWN STOCK INVENTORY */}
          {detailTab === 'inventory' && (
            <div className="flex flex-col">
              <div className="px-5 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-card/10">
                <div className="relative w-72">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <input
                    type="text"
                    value={invSearch}
                    onChange={(e) => setInvSearch(e.target.value)}
                    placeholder="Filter by item name, SKU, or rack..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-secondary border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(e) => setLowStockOnly(e.target.checked)}
                    className="rounded border-border text-primary focus:ring-primary"
                  />
                  Show Low Stock Only
                </label>
              </div>

              <div className="p-5">
                <div className="border border-border rounded-xl overflow-x-auto bg-card shadow-xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                      <tr>
                        <SortableTh label="Item / SKU" sortKey="item_name" sortState={invSort.sortState} onSort={invSort.toggleSort} />
                        {selectedStoreId === null && (
                          <SortableTh label="Godown" sortKey="store_name" sortState={invSort.sortState} onSort={invSort.toggleSort} />
                        )}
                        <th className="py-3 px-4">Rack / Bin</th>
                        <SortableTh label="Current Stock" sortKey="quantity" sortState={invSort.sortState} onSort={invSort.toggleSort} align="right" />
                        <SortableTh label="Pur. Price" sortKey="purchase_price" sortState={invSort.sortState} onSort={invSort.toggleSort} align="right" />
                        <SortableTh label="Stock Value" sortKey="stock_value" sortState={invSort.sortState} onSort={invSort.toggleSort} align="right" />
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {invSort.sortedItems.length === 0 ? (
                        <tr>
                          <td colSpan={selectedStoreId === null ? 7 : 6} className="py-12 text-center text-muted-foreground">
                            <Package className="w-8 h-8 mx-auto mb-2 opacity-30" />
                            No items stocked in this warehouse view yet.
                          </td>
                        </tr>
                      ) : (
                        invSort.sortedItems.map((row) => {
                          const isLow = row.min_stock_level > 0 && row.quantity <= row.min_stock_level;
                          return (
                            <tr key={`${row.store_id}-${row.item_id}`} className="hover:bg-secondary/30 transition-colors">
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-foreground">{row.item_name}</div>
                                <div className="text-[10px] font-mono text-muted-foreground">
                                  {row.item_code || 'No SKU'}
                                  {row.item_hsn_sac_code ? ` • HSN: ${row.item_hsn_sac_code}` : ''}
                                </div>
                              </td>
                              {selectedStoreId === null && (
                                <td className="py-2.5 px-4">
                                  <Badge variant="outline" className="text-[10px]">
                                    {row.store_name}
                                  </Badge>
                                </td>
                              )}
                              <td className="py-2.5 px-4">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRackRow(row);
                                    setRackBinValue(row.rack_bin_location || '');
                                    setMinStockValue(String(row.min_stock_level || 0));
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-secondary/40 hover:border-primary/40 text-[11px] font-mono text-foreground"
                                  title="Click to edit Rack / Bin & Min Level"
                                >
                                  <MapPin className="w-3 h-3 text-primary" />
                                  {row.rack_bin_location || 'Set Rack'}
                                </button>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono font-bold">
                                <span
                                  className={
                                    row.quantity <= 0
                                      ? 'text-rose-500'
                                      : isLow
                                        ? 'text-amber-500'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }
                                >
                                  {row.quantity} {row.unit_short_name}
                                </span>
                                {isLow && (
                                  <span className="block text-[9px] text-amber-500 font-sans">
                                    Min: {row.min_stock_level}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono text-muted-foreground">
                                {getActiveCurrencySymbol()}{row.purchase_price.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono font-semibold text-foreground">
                                {getActiveCurrencySymbol()}{row.stock_value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                              </td>
                              <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                                <RowActionMenu
                                  title="Warehouse Item Actions"
                                  items={[
                                    {
                                      id: 'transfer-item',
                                      label: 'Transfer to Another Godown',
                                      icon: <ArrowRightLeft className="w-3.5 h-3.5 text-sky-500" />,
                                      disabled: stores.length < 2 || row.quantity <= 0,
                                      onClick: () =>
                                        openTransferModal({ fromStoreId: row.store_id, itemId: row.item_id }),
                                    },
                                    {
                                      id: 'adjust-item',
                                      label: 'Adjust Warehouse Stock',
                                      icon: <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-500" />,
                                      onClick: () => {
                                        const fullItem = items.find((i) => (i.item_id || i.id) === row.item_id);
                                        if (fullItem) setAdjustModalItem(fullItem);
                                      },
                                    },
                                  ]}
                                />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: INTER-WAREHOUSE TRANSFER REGISTER */}
          {detailTab === 'transfers' && (
            <div className="flex flex-col">
              <div className="px-5 py-2.5 border-b border-border flex items-center justify-between gap-2 bg-card/10">
                <div className="relative w-72">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <input
                    type="text"
                    value={transferSearch}
                    onChange={(e) => setTransferSearch(e.target.value)}
                    placeholder="Search ST-0001, store, or remarks..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-secondary border border-border text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
                <Button
                  size="sm"
                  onClick={() => openTransferModal({ fromStoreId: selectedStoreId || undefined })}
                  disabled={stores.length < 2}
                  className="h-8 text-xs gap-1.5"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  New Stock Transfer
                </Button>
              </div>

              <div className="p-5">
                <div className="border border-border rounded-xl overflow-x-auto bg-card shadow-xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                      <tr>
                        <SortableTh label="Transfer #" sortKey="transfer_number" sortState={transferSort.sortState} onSort={transferSort.toggleSort} />
                        <SortableTh label="Date" sortKey="transfer_date" sortState={transferSort.sortState} onSort={transferSort.toggleSort} />
                        <th className="py-3 px-4">Route (Origin → Destination)</th>
                        <SortableTh label="Items" sortKey="items_count" sortState={transferSort.sortState} onSort={transferSort.toggleSort} align="right" />
                        <SortableTh label="Total Qty" sortKey="total_quantity" sortState={transferSort.sortState} onSort={transferSort.toggleSort} align="right" />
                        <th className="py-3 px-4">Notes</th>
                        <th className="py-3 px-4 text-right">Challan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {transferSort.sortedItems.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-muted-foreground">
                            No inter-warehouse transfers logged yet.
                          </td>
                        </tr>
                      ) : (
                        transferSort.sortedItems.map((t) => (
                          <tr key={t.transfer_id} className="hover:bg-secondary/30 transition-colors">
                            <td className="py-2.5 px-4 font-mono font-bold text-primary">{t.transfer_number}</td>
                            <td className="py-2.5 px-4 font-mono text-muted-foreground">{t.transfer_date}</td>
                            <td className="py-2.5 px-4">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                                <span>{t.from_store_name}</span>
                                <ArrowRight className="w-3.5 h-3.5 text-primary" />
                                <span>{t.to_store_name}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono">{t.items_count}</td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              {t.total_quantity}
                            </td>
                            <td className="py-2.5 px-4 text-muted-foreground truncate max-w-[200px]">{t.notes || '—'}</td>
                            <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  title="Print Transfer Challan"
                                  aria-label="Print Transfer Challan"
                                  onClick={() => openTransferChallanPrint(t.transfer_id)}
                                  className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <RowActionMenu
                                  title="Transfer Challan Actions"
                                  items={[
                                    {
                                      id: 'wa-challan',
                                      label: 'Share Challan on WhatsApp',
                                      icon: <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />,
                                      variant: 'success',
                                      onClick: () => void handleShareTransferChallanWhatsApp(t.transfer_id),
                                    },
                                  ]}
                                />
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: STOCK MOVEMENT AUDIT LOG */}
          {detailTab === 'movements' && (
            <div className="flex flex-col">
              <div className="px-5 py-3 border-b border-border bg-card/10">
                <TransactionFilterBar
                  searchQuery={movSearch}
                  onSearchChange={setMovSearch}
                  searchPlaceholder="Search item, voucher #, notes..."
                  activePreset={movPreset}
                  onPresetChange={(p, start, end) => {
                    setMovPreset(p);
                    setMovStartDate(start);
                    setMovEndDate(end);
                  }}
                  startDate={movStartDate}
                  endDate={movEndDate}
                  onStartDateChange={(d) => {
                    setMovPreset('custom');
                    setMovStartDate(d);
                  }}
                  onEndDateChange={(d) => {
                    setMovPreset('custom');
                    setMovEndDate(d);
                  }}
                  onAnalyticsClick={() =>
                    useUIStore.getState().openPageAnalytics({
                      module: 'WAREHOUSES',
                      title: 'Godowns & Warehouses Analytics',
                      sourceRoute: 'warehouses',
                      sourceLabel: 'Warehouses',
                      dateFrom: movStartDate,
                      dateTo: movEndDate,
                    })
                  }
                  analyticsTitle="Open Godowns & Stock Valuation Analytics"
                  onExportClick={handleExportActiveTab}
                  onPrintClick={handlePrintActiveTab}
                  extraLeftControls={
                    <ModernSelect
                      value={movTypeFilter}
                      onChange={(e) => setMovTypeFilter(e.target.value)}
                      className="h-8 px-2.5 text-xs rounded-lg bg-secondary border border-border text-foreground outline-none"
                    >
                      <option value="ALL">All Movements</option>
                      <option value="OPENING_STOCK">Opening Stock</option>
                      <option value="PURCHASE">Purchase Bill</option>
                      <option value="PURCHASE_RETURN">Purchase Return</option>
                      <option value="SALE">Sale Invoice</option>
                      <option value="POS_SALE">POS Bill</option>
                      <option value="DELIVERY_CHALLAN">Delivery Challan</option>
                      <option value="SALE_RETURN">Sale Return</option>
                      <option value="TRANSFER_IN">Transfer In</option>
                      <option value="TRANSFER_OUT">Transfer Out</option>
                      <option value="ADJUSTMENT">Manual Adjustment</option>
                      <option value="MANUFACTURING_IN">BOM Consumed</option>
                      <option value="MANUFACTURING_OUT">BOM Produced</option>
                      <option value="RECONCILE">Auto Reconcile</option>
                    </ModernSelect>
                  }
                />
              </div>

              <div className="p-5">
                <div className="border border-border rounded-xl overflow-x-auto bg-card shadow-xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                      <tr>
                        <th className="py-3 px-4">Timestamp</th>
                        <th className="py-3 px-4">Item</th>
                        <th className="py-3 px-4">Godown</th>
                        <th className="py-3 px-4">Movement Type</th>
                        <th className="py-3 px-4">Reference #</th>
                        <th className="py-3 px-4 text-right">Qty Delta</th>
                        <th className="py-3 px-4 text-right">Balance After</th>
                        <th className="py-3 px-4">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {filteredMovements.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-muted-foreground">
                            No stock movements recorded for the selected filters.
                          </td>
                        </tr>
                      ) : (
                        filteredMovements.map((m) => (
                          <tr key={m.movement_id} className="hover:bg-secondary/30 transition-colors">
                            <td className="py-2.5 px-4 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                              {m.created_at}
                            </td>
                            <td className="py-2.5 px-4 font-semibold text-foreground">{m.item_name}</td>
                            <td className="py-2.5 px-4">
                              <Badge variant="outline" className="text-[10px]">
                                {m.store_name}
                              </Badge>
                            </td>
                            <td className="py-2.5 px-4 font-mono text-[11px]">{m.movement_type}</td>
                            <td className="py-2.5 px-4 font-mono font-semibold text-primary">
                              {m.reference_number || '—'}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono font-bold ${m.quantity_delta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                                }`}
                            >
                              {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-foreground">
                              {m.balance_after} {m.unit_short_name || ''}
                            </td>
                            <td className="py-2.5 px-4 text-muted-foreground truncate max-w-[220px]" title={m.notes}>
                              {m.notes || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* ADD / EDIT WAREHOUSE MODAL */}
      {isStoreModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeStoreModal();
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Warehouse className="w-4 h-4 text-primary" />
                {editingStore ? 'Edit Godown / Warehouse' : 'Add New Godown / Warehouse'}
              </h3>
              <button onClick={closeStoreModal} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveStore} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Warehouse Name *</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="e.g. North Industrial Godown"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Short Code *</label>
                <input
                  type="text"
                  value={storeCode}
                  onChange={(e) => setStoreCode(e.target.value.toUpperCase())}
                  placeholder="e.g. GD-NORTH"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono uppercase text-foreground"
                  required
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Address / Location</label>
                <input
                  type="text"
                  value={storeAddress}
                  onChange={(e) => setStoreAddress(e.target.value)}
                  placeholder="Street, Area, City"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Manager Phone</label>
                <input
                  type="text"
                  value={storePhone}
                  onChange={(e) => setStorePhone(e.target.value)}
                  placeholder="Contact number"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono text-foreground"
                />
              </div>
              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={storeIsDefault}
                  onChange={(e) => setStoreIsDefault(e.target.checked)}
                />
                <span className="font-medium text-foreground">Set as Primary Default Warehouse</span>
              </label>
              <div className="pt-3 border-t border-border flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={closeStoreModal}>
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  {editingStore ? 'Update Warehouse' : 'Create Warehouse'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INLINE RACK / BIN EDITOR MODAL */}
      {editingRackRow && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingRackRow(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <MapPin className="w-4 h-4 text-primary" />
                Rack / Bin &amp; Min Stock
              </h3>
              <button onClick={() => setEditingRackRow(null)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-2.5 rounded-lg bg-secondary/40 border border-border">
                <div className="font-semibold text-foreground">{editingRackRow.item_name}</div>
                <div className="text-[11px] text-muted-foreground">Godown: {editingRackRow.store_name}</div>
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Rack / Shelf / Bin Location</label>
                <input
                  type="text"
                  value={rackBinValue}
                  onChange={(e) => setRackBinValue(e.target.value)}
                  placeholder="e.g. RACK-A2 / BIN-04"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Godown Min Stock Alert Level</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={minStockValue}
                  onChange={(e) => setMinStockValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono text-foreground"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditingRackRow(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={async () => {
                    await updateStoreRackBin(
                      editingRackRow.store_id,
                      editingRackRow.item_id,
                      rackBinValue.trim(),
                      parseFloat(minStockValue) || 0
                    );
                    await loadStockSummaries();
                    setEditingRackRow(null);
                    showToast('Updated Rack/Bin location');
                  }}
                >
                  Save Location
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MULTI-ITEM INTER-WAREHOUSE TRANSFER MODAL */}
      {isTransferModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeTransferModal();
          }}
        >
          <div className="bg-card border border-border rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-card/60">
              <div>
                <h3 className="text-base font-bold flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-primary" />
                  Inter-Warehouse Stock Transfer
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Moves physical stock atomically from Source Godown to Destination Godown with Challan audit trail
                </p>
              </div>
              <button onClick={closeTransferModal} className="text-muted-foreground hover:text-foreground">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {transferError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 font-medium">
                  {transferError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Origin Godown *</label>
                  <ModernSelect
                    value={fromStoreId}
                    onChange={(e) => setFromStoreId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                  >
                    {stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name}
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Destination Godown *</label>
                  <ModernSelect
                    value={toStoreId}
                    onChange={(e) => setToStoreId(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                  >
                    {stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name}
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Transfer Date *</label>
                  <CalendarDatePicker value={transferDate} onChange={setTransferDate} variant="form" />
                </div>

                <div>
                  <label className="font-semibold text-muted-foreground block mb-1">Vehicle / Ref No.</label>
                  <input
                    type="text"
                    value={transferRefNo}
                    onChange={(e) => setTransferRefNo(e.target.value)}
                    placeholder="Optional ref"
                    className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono text-foreground"
                  />
                </div>
              </div>

              {/* Line items */}
              <div className="border border-border rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-secondary/50 border-b border-border flex items-center justify-between">
                  <span className="font-bold text-foreground">Transfer Items</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setTransferItems([...transferItems, { item_id: 0, quantity: 1, batch_number: '' }])}
                    className="h-7 text-[11px] gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Item
                  </Button>
                </div>
                <div className="divide-y divide-border/60">
                  {transferItems.map((ti, idx) => {
                    const avail = ti.item_id ? getSourceAvailableQty(ti.item_id) : 0;
                    const overLimit = ti.item_id > 0 && ti.quantity > avail;
                    return (
                      <div key={idx} className="p-3 grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-5">
                          <ModernSelect
                            value={ti.item_id}
                            onChange={(e) => {
                              const next = [...transferItems];
                              next[idx] = { ...next[idx], item_id: Number(e.target.value) };
                              setTransferItems(next);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-secondary border border-border text-foreground"
                          >
                            <option value={0}>Select Item...</option>
                            {items
                              .filter((i) => i.item_type === 1)
                              .map((it) => {
                                const itId = it.item_id || it.id || 0;
                                const srcAvail = getSourceAvailableQty(itId);
                                return (
                                  <option key={itId} value={itId}>
                                    {it.item_name} (Avail: {srcAvail} {it.base_unit_short_name || ''})
                                  </option>
                                );
                              })}
                          </ModernSelect>
                        </div>
                        <div className="col-span-2 text-center font-mono text-[11px]">
                          <span className={avail > 0 ? 'text-emerald-600 font-bold' : 'text-rose-500 font-bold'}>
                            Avail: {avail}
                          </span>
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min="0.001"
                            step="any"
                            value={ti.quantity}
                            onChange={(e) => {
                              const next = [...transferItems];
                              next[idx] = { ...next[idx], quantity: parseFloat(e.target.value) || 0 };
                              setTransferItems(next);
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-lg bg-secondary border font-mono text-right ${overLimit ? 'border-rose-500 text-rose-500' : 'border-border text-foreground'
                              }`}
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="text"
                            value={ti.batch_number || ''}
                            onChange={(e) => {
                              const next = [...transferItems];
                              next[idx] = { ...next[idx], batch_number: e.target.value };
                              setTransferItems(next);
                            }}
                            placeholder="Batch (opt)"
                            className="w-full px-2 py-1.5 rounded-lg bg-secondary border border-border font-mono text-foreground"
                          />
                        </div>
                        <div className="col-span-1 text-right">
                          <button
                            type="button"
                            disabled={transferItems.length === 1}
                            onClick={() => setTransferItems(transferItems.filter((_, i) => i !== idx))}
                            className="p-1 text-muted-foreground hover:text-rose-500 disabled:opacity-30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Remarks / Notes</label>
                <input
                  type="text"
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  placeholder="Optional transfer notes"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-border bg-card/60 flex items-center justify-between gap-2">
              <span className="text-[11px] text-rose-500 font-medium">
                {fromStoreId === toStoreId
                  ? 'Origin and Destination cannot be the same warehouse.'
                  : hasOverTransfer
                    ? 'Ensure all items have sufficient stock in source warehouse.'
                    : ''}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={closeTransferModal}>
                  Cancel
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={hasOverTransfer || isLoading}
                  onClick={() => handleSubmitTransfer(true)}
                  className="gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Save &amp; Print Challan
                </Button>
                <Button
                  size="sm"
                  disabled={hasOverTransfer || isLoading}
                  onClick={() => handleSubmitTransfer(false)}
                  className="gap-1.5"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Complete Transfer
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Adjust Stock Modal for inline row adjustment */}
      <AdjustStockModal
        item={adjustModalItem}
        isOpen={Boolean(adjustModalItem)}
        onClose={() => setAdjustModalItem(null)}
        onSuccess={async () => {
          await Promise.all([
            loadItems(),
            loadStockSummaries(),
            loadWarehouseInventory(selectedStoreId || undefined),
            loadStockMovements({ store_id: selectedStoreId || undefined }),
          ]);
          showToast('Stock adjusted across warehouse ledger');
        }}
      />

      {/* Print Preview Modal */}
      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
