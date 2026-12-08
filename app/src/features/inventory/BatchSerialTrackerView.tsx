import React, { useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  Barcode,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  Tag,
  ShieldCheck,
  RefreshCw,
  Warehouse,
} from 'lucide-react';
import { useInventoryStore } from '../../store/inventory.store';
import { useUIStore } from '../../store/ui.store';
import {
  ItemBatch,
  SERIAL_STATUS_DEFECTIVE,
  SERIAL_STATUS_IN_STOCK,
  SERIAL_STATUS_RETURNED,
  SERIAL_STATUS_SOLD,
  SerialDetail,
} from '../../types/inventory';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { TransactionFilterBar, StandardDatePreset, getPresetDateRange } from '../../components/common/TransactionFilterBar';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';
import { exportReportToExcel } from '../../utils/export-utils';
import { Button } from '../../components/ui/button';
import { ModernFilterSelect } from '../../components/common/ModernFilterSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

export const BatchSerialTrackerView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    batches,
    serials,
    stores,
    isLoading,
    loadBatches,
    loadSerials,
    loadStores,
    lookupSerial,
  } = useInventoryStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('batch-serial'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [activeTab, setActiveTab] = useState<'batches' | 'serials'>(() =>
    initialSnap?.subTab === 'serials' ? 'serials' : 'batches'
  );

  // Shared Filter Bar state
  const defaultRange = useMemo(() => getPresetDateRange('this_year'), []);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [activePreset, setActivePreset] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.activePreset as StandardDatePreset) || 'this_year'
  );
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : defaultRange.startDate)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : defaultRange.endDate)
  );

  // Batch & Serial Filters
  const [storeFilter, setStoreFilter] = useState<number>(() => Number(initialSnapFilters?.storeFilter || 0));
  const [expiryFilterDays, setExpiryFilterDays] = useState<number | undefined>(
    () => (typeof initialSnapFilters?.expiryFilterDays === 'number' ? initialSnapFilters.expiryFilterDays : undefined)
  );
  const [serialStatus, setSerialStatus] = useState<number | undefined>(
    () => (typeof initialSnapFilters?.serialStatus === 'number' ? initialSnapFilters.serialStatus : undefined)
  );
  const [serialLookupQuery, setSerialLookupQuery] = useState(
    () => (typeof initialSnapFilters?.serialLookupQuery === 'string' ? initialSnapFilters.serialLookupQuery : '')
  );

  useRouteNavigationState({
    route: 'batch-serial',
    subTab: activeTab,
    filters: {
      searchQuery,
      activePreset,
      startDate,
      endDate,
      storeFilter,
      expiryFilterDays,
      serialStatus,
      serialLookupQuery,
    },
    onRestore: (snap) => {
      if (snap.subTab === 'batches' || snap.subTab === 'serials') setActiveTab(snap.subTab);
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.activePreset) setActivePreset(f.activePreset as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (typeof f.storeFilter === 'number') setStoreFilter(f.storeFilter);
      if (f.expiryFilterDays !== undefined) setExpiryFilterDays(f.expiryFilterDays as number | undefined);
      if (f.serialStatus !== undefined) setSerialStatus(f.serialStatus as number | undefined);
      if (typeof f.serialLookupQuery === 'string') setSerialLookupQuery(f.serialLookupQuery);
    },
  });
  const [lookupResult, setLookupResult] = useState<SerialDetail | null | undefined>(undefined);

  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  useEffect(() => {
    loadStores();
    loadBatches();
    loadSerials();
  }, [loadStores, loadBatches, loadSerials]);

  const handleLookupSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serialLookupQuery.trim()) return;
    const res = await lookupSerial(serialLookupQuery.trim());
    setLookupResult(res);
  };

  // KPI metrics
  const expiredCount = useMemo(() => batches.filter((b) => b.expiry_status === 'expired').length, [batches]);
  const expiringSoonCount = useMemo(() => batches.filter((b) => b.expiry_status === 'expiring_soon').length, [batches]);
  const inStockSerials = useMemo(() => serials.filter((s) => s.status === SERIAL_STATUS_IN_STOCK).length, [serials]);

  // Filtered Batches (functional across Search, Warehouse, Expiry Window, and Date Range)
  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return batches.filter((b) => {
      if (storeFilter > 0 && Number(b.store_id) !== Number(storeFilter)) return false;
      if (expiryFilterDays !== undefined) {
        const dte = b.days_to_expiry;
        if (expiryFilterDays === 0) {
          if (b.expiry_status !== 'expired' && !(dte !== null && dte !== undefined && dte <= 0)) {
            return false;
          }
        } else if (dte !== null && dte !== undefined) {
          if (dte > expiryFilterDays) return false;
        } else if (b.expiry_status !== 'expiring_soon' && b.expiry_status !== 'expired') {
          return false;
        }
      }
      const batchDate = (b.created_at || b.mfg_date || '').slice(0, 10);
      if (startDate && batchDate && batchDate < startDate) return false;
      if (endDate && batchDate && batchDate > endDate) return false;
      if (!q) return true;
      return (
        b.batch_number.toLowerCase().includes(q) ||
        (b.item_name || '').toLowerCase().includes(q) ||
        (b.item_code || '').toLowerCase().includes(q) ||
        (b.store_name || '').toLowerCase().includes(q)
      );
    });
  }, [batches, searchQuery, storeFilter, expiryFilterDays, startDate, endDate]);

  const batchSort = useTableSort<ItemBatch, 'batch_number' | 'item_name' | 'store_name' | 'expiry_date' | 'available_qty' | 'mrp'>(
    filteredBatches,
    {
      batch_number: (b) => b.batch_number,
      item_name: (b) => b.item_name || '',
      store_name: (b) => b.store_name || '',
      expiry_date: (b) => b.expiry_date || '9999-12-31',
      available_qty: (b) => b.available_qty,
      mrp: (b) => b.mrp,
    }
  );

  // Filtered Serials
  const filteredSerials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return serials.filter((s) => {
      if (storeFilter > 0 && Number(s.store_id) !== Number(storeFilter)) return false;
      if (serialStatus !== undefined && Number(s.status) !== Number(serialStatus)) return false;
      const d = (s.created_at || '').slice(0, 10);
      if (startDate && d && d < startDate) return false;
      if (endDate && d && d > endDate) return false;
      if (!q) return true;
      return (
        s.serial_number.toLowerCase().includes(q) ||
        (s.item_name || '').toLowerCase().includes(q) ||
        (s.item_code || '').toLowerCase().includes(q) ||
        (s.store_name || '').toLowerCase().includes(q) ||
        (s.purchase_ref_number || '').toLowerCase().includes(q) ||
        (s.sale_ref_number || '').toLowerCase().includes(q)
      );
    });
  }, [serials, searchQuery, storeFilter, serialStatus, startDate, endDate]);

  const serialSort = useTableSort<SerialDetail, 'serial_number' | 'item_name' | 'store_name' | 'status' | 'created_at'>(
    filteredSerials,
    {
      serial_number: (s) => s.serial_number,
      item_name: (s) => s.item_name || '',
      store_name: (s) => s.store_name || '',
      status: (s) => s.status,
      created_at: (s) => s.created_at || '',
    }
  );

  const getSerialStatusBadge = (status: number) => {
    switch (status) {
      case SERIAL_STATUS_IN_STOCK:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" /> In Stock
          </span>
        );
      case SERIAL_STATUS_SOLD:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            <Tag className="w-3 h-3" /> Sold
          </span>
        );
      case SERIAL_STATUS_RETURNED:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <Clock className="w-3 h-3" /> Returned
          </span>
        );
      case SERIAL_STATUS_DEFECTIVE:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
            <XCircle className="w-3 h-3" /> Defective
          </span>
        );
      default:
        return null;
    }
  };

  const handleExportExcel = () => {
    if (activeTab === 'batches') {
      exportReportToExcel('Batch_Expiry_Register', [
        {
          name: 'Batches',
          data: batchSort.sortedItems.map((b) => ({
            'Batch #': b.batch_number,
            'Item Name': b.item_name || '',
            Warehouse: b.store_name || '',
            'MFG Date': b.mfg_date || '',
            'Expiry Date': b.expiry_date || '',
            Status: b.expiry_status || '',
            MRP: b.mrp,
            'Purchase Price': b.purchase_price,
            'Available Qty': b.available_qty,
          })),
        },
      ]);
    } else {
      exportReportToExcel('Serial_IMEI_Registry', [
        {
          name: 'Serials',
          data: serialSort.sortedItems.map((s) => ({
            'Serial / IMEI': s.serial_number,
            'Item Name': s.item_name || '',
            Warehouse: s.store_name || '',
            Status: s.status === 1 ? 'In Stock' : s.status === 2 ? 'Sold' : s.status === 3 ? 'Returned' : 'Defective',
            'Purchase Bill': s.purchase_ref_number || '',
            'Sale Invoice': s.sale_ref_number || '',
            'Logged Date': s.created_at,
          })),
        },
      ]);
    }
  };

  const handlePrint = () => {
    if (activeTab === 'batches') {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Batch & Shelf-Life Expiry Register',
          subtitle: `${batchSort.sortedItems.length} Active Batches`,
          summaryCards: [
            { label: 'Active Batches', value: String(batches.length) },
            { label: 'Expiring <= 60d', value: String(expiringSoonCount), accent: 'blue' },
            { label: 'Expired', value: String(expiredCount), accent: 'red' },
          ],
          columns: [
            { key: 'batch_number', label: 'Batch #', isMono: true },
            { key: 'item_name', label: 'Item Name' },
            { key: 'store_name', label: 'Godown' },
            { key: 'expiry_date', label: 'Expiry Date', isMono: true },
            { key: 'status', label: 'Status' },
            { key: 'available_qty', label: 'Qty', align: 'right', isMono: true },
          ],
          rows: batchSort.sortedItems.map((b) => ({
            batch_number: b.batch_number,
            item_name: b.item_name || '',
            store_name: b.store_name || '',
            expiry_date: b.expiry_date || '—',
            status: (b.expiry_status || 'healthy').toUpperCase(),
            available_qty: b.available_qty,
          })),
        },
      });
    } else {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Serial / IMEI Audit Registry',
          subtitle: `${serialSort.sortedItems.length} Serial Numbers`,
          columns: [
            { key: 'serial_number', label: 'Serial / IMEI', isMono: true },
            { key: 'item_name', label: 'Item Name' },
            { key: 'store_name', label: 'Godown' },
            { key: 'purchase_ref', label: 'Purchase Ref', isMono: true },
            { key: 'sale_ref', label: 'Sale Ref', isMono: true },
            { key: 'status', label: 'Status' },
          ],
          rows: serialSort.sortedItems.map((s) => ({
            serial_number: s.serial_number,
            item_name: s.item_name || '',
            store_name: s.store_name || '',
            purchase_ref: s.purchase_ref_number || '—',
            sale_ref: s.sale_ref_number || '—',
            status: s.status === 1 ? 'In Stock' : s.status === 2 ? 'Sold' : s.status === 3 ? 'Returned' : 'Defective',
          })),
        },
      });
    }
  };

  return (
    <div className="flex flex-col min-h-full space-y-5">
      {/* Top Header */}
      <div className="rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Barcode className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug">
              Batch, Expiry &amp; Serial Tracker
            </h1>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5">
              Real-time batch lifecycle, shelf-life monitoring, and serial / IMEI movement audit trail across godowns
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            loadBatches();
            loadSerials();
          }}
          disabled={isLoading}
          className="gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Active Batches
            </span>
            <span className="text-xl font-bold font-mono text-foreground">{batches.length}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-primary/10 text-primary">
            <Boxes className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Expiring Soon
            </span>
            <span className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400">
              {expiringSoonCount}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Expired Batches
            </span>
            <span className="text-xl font-bold font-mono text-rose-500">{expiredCount}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-rose-500/10 text-rose-500">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Serials In Stock
            </span>
            <span className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {inStockSerials} <span className="text-xs text-muted-foreground font-normal">/ {serials.length}</span>
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Barcode className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Main Tabs + Unified TransactionFilterBar */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1 bg-secondary/60 p-1 rounded-xl border border-border">
            <button
              type="button"
              onClick={() => setActiveTab('batches')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'batches'
                  ? 'bg-card text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Boxes className="w-3.5 h-3.5" />
              Batch &amp; Expiry Monitoring ({filteredBatches.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('serials')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'serials'
                  ? 'bg-card text-primary shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              Serial &amp; IMEI Lifecycle ({filteredSerials.length})
            </button>
          </div>
        </div>

        <TransactionFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={
            activeTab === 'batches'
              ? 'Search batch #, item, warehouse...'
              : 'Search serial/IMEI, item, bill ref...'
          }
          activePreset={activePreset}
          onPresetChange={(p, s, e) => {
            setActivePreset(p);
            setStartDate(s);
            setEndDate(e);
          }}
          startDate={startDate}
          endDate={endDate}
          onStartDateChange={(d) => {
            setActivePreset('custom');
            setStartDate(d);
          }}
          onEndDateChange={(d) => {
            setActivePreset('custom');
            setEndDate(d);
          }}
          onAnalyticsClick={() =>
            useUIStore.getState().openPageAnalytics({
              module: 'BATCH_SERIAL',
              title: 'Batch, Expiry & Serial Analytics',
              sourceRoute: 'batch-serial',
              sourceLabel: 'Batch & Serial',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          analyticsTitle="Open Batch & Expiry Analytics"
          onExportClick={handleExportExcel}
          onPrintClick={handlePrint}
        >
          {/* Row 2 Left: Modern Warehouse & Expiry / Status Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            <ModernFilterSelect
              value={String(storeFilter)}
              defaultValue="0"
              onChange={(val) => setStoreFilter(Number(val) || 0)}
              ariaLabel="Filter by Warehouse"
              icon={<Warehouse className="w-3.5 h-3.5" />}
              searchPlaceholder="Filter godowns..."
              showCountBadge
              options={[
                { value: '0', label: 'All Warehouses' },
                ...stores.map((s) => ({ value: String(s.store_id), label: s.store_name })),
              ]}
            />

            {activeTab === 'batches' ? (
              <ModernFilterSelect
                value={expiryFilterDays !== undefined ? String(expiryFilterDays) : ''}
                defaultValue=""
                onChange={(val) => setExpiryFilterDays(val === '' ? undefined : Number(val))}
                ariaLabel="Filter by Expiry Window"
                icon={<Clock className="w-3.5 h-3.5" />}
                options={[
                  { value: '', label: 'All Expiry Windows' },
                  { value: '0', label: 'Expired Only' },
                  { value: '30', label: 'Expiring <= 30 Days' },
                  { value: '60', label: 'Expiring <= 60 Days' },
                ]}
              />
            ) : (
              <ModernFilterSelect
                value={serialStatus !== undefined ? String(serialStatus) : ''}
                defaultValue=""
                onChange={(val) => setSerialStatus(val === '' ? undefined : Number(val))}
                ariaLabel="Filter by Serial Status"
                icon={<Tag className="w-3.5 h-3.5" />}
                options={[
                  { value: '', label: 'All Statuses' },
                  { value: String(SERIAL_STATUS_IN_STOCK), label: 'In Stock' },
                  { value: String(SERIAL_STATUS_SOLD), label: 'Sold' },
                  { value: String(SERIAL_STATUS_RETURNED), label: 'Returned' },
                  { value: String(SERIAL_STATUS_DEFECTIVE), label: 'Defective' },
                ]}
              />
            )}

            {(storeFilter > 0 || expiryFilterDays !== undefined || serialStatus !== undefined || searchQuery.trim() !== '') && (
              <button
                type="button"
                onClick={() => {
                  setStoreFilter(0);
                  setExpiryFilterDays(undefined);
                  setSerialStatus(undefined);
                  setSearchQuery('');
                }}
                className="h-8 px-2.5 rounded-lg text-xs font-medium border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors"
              >
                Reset Filters
              </button>
            )}
          </div>
        </TransactionFilterBar>
      </div>

      {/* Tab 1: Batches Table */}
      {activeTab === 'batches' && (
        <div>
          <div className="bg-card border border-border rounded-xl shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                <tr>
                  <SortableTh label="Batch Number" sortKey="batch_number" sortState={batchSort.sortState} onSort={batchSort.toggleSort} />
                  <SortableTh label="Item Name" sortKey="item_name" sortState={batchSort.sortState} onSort={batchSort.toggleSort} />
                  <SortableTh label="Godown" sortKey="store_name" sortState={batchSort.sortState} onSort={batchSort.toggleSort} />
                  <th className="py-3 px-4">MFG Date</th>
                  <SortableTh label="Expiry Date" sortKey="expiry_date" sortState={batchSort.sortState} onSort={batchSort.toggleSort} />
                  <th className="py-3 px-4 text-center">Shelf Status</th>
                  <SortableTh label="MRP" sortKey="mrp" sortState={batchSort.sortState} onSort={batchSort.toggleSort} align="right" />
                  <th className="py-3 px-4 text-right">Purchase Price</th>
                  <SortableTh label="Available Qty" sortKey="available_qty" sortState={batchSort.sortState} onSort={batchSort.toggleSort} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {batchSort.sortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-muted-foreground">
                      <Boxes className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      <p className="font-medium">No batches found</p>
                      <p className="text-[11px] mt-0.5">
                        Batches are created automatically upon Purchase Bills with Batch Numbers.
                      </p>
                    </td>
                  </tr>
                ) : (
                  batchSort.sortedItems.map((b) => (
                    <tr key={b.batch_id} className="hover:bg-secondary/30 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-foreground">{b.batch_number}</td>
                      <td className="py-2.5 px-4 font-semibold text-foreground">{b.item_name}</td>
                      <td className="py-2.5 px-4 text-muted-foreground">{b.store_name}</td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground">{b.mfg_date || '—'}</td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground">{b.expiry_date || '—'}</td>
                      <td className="py-2.5 px-4 text-center">
                        {b.expiry_status === 'expired' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-600 border border-rose-500/20">
                            <AlertTriangle className="w-3 h-3" /> Expired
                          </span>
                        ) : b.expiry_status === 'expiring_soon' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-600 border border-amber-500/20">
                            <Clock className="w-3 h-3" /> Expiring ({b.days_to_expiry}d)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                            <ShieldCheck className="w-3 h-3" /> Healthy
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">{getActiveCurrencySymbol()}{(b.mrp || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-4 text-right font-mono">{getActiveCurrencySymbol()}{(b.purchase_price || 0).toFixed(2)}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-foreground">{b.available_qty}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Serials / IMEI Audit + Quick Lookup */}
      {activeTab === 'serials' && (
        <div className="space-y-4">
          <div className="bg-card border border-border rounded-xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-primary" />
                Instant Serial / IMEI Audit Lookup
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Verify purchase origin, warranty trail, and current warehouse location for any serial or IMEI
              </p>
            </div>
            <form onSubmit={handleLookupSerial} className="flex gap-2 w-full md:w-auto">
              <input
                type="text"
                value={serialLookupQuery}
                onChange={(e) => setSerialLookupQuery(e.target.value)}
                placeholder="Enter exact Serial / IMEI..."
                className="px-3 py-1.5 text-xs bg-secondary border border-border rounded-lg font-mono w-full md:w-64 focus:outline-none"
              />
              <Button type="submit" size="sm" className="h-8 text-xs">
                Trace Serial
              </Button>
            </form>
          </div>

          {lookupResult !== undefined && (
            <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 flex flex-wrap items-center justify-between gap-4 text-xs">
              {lookupResult ? (
                <>
                  <div className="space-y-0.5">
                    <div className="font-mono font-bold text-sm text-foreground flex items-center gap-2">
                      {lookupResult.serial_number}
                      {getSerialStatusBadge(lookupResult.status)}
                    </div>
                    <div className="text-muted-foreground">
                      Item: <strong className="text-foreground">{lookupResult.item_name}</strong> • Godown:{' '}
                      <strong className="text-foreground">{lookupResult.store_name}</strong>
                    </div>
                  </div>
                  <div className="font-mono text-muted-foreground">
                    Pur: {lookupResult.purchase_ref_number || '—'} • Sale: {lookupResult.sale_ref_number || '—'}
                  </div>
                </>
              ) : (
                <span className="text-rose-500 font-medium">No matching Serial / IMEI found in inventory records.</span>
              )}
            </div>
          )}

          <div className="bg-card border border-border rounded-xl shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                <tr>
                  <SortableTh label="Serial / IMEI Number" sortKey="serial_number" sortState={serialSort.sortState} onSort={serialSort.toggleSort} />
                  <SortableTh label="Item Name" sortKey="item_name" sortState={serialSort.sortState} onSort={serialSort.toggleSort} />
                  <SortableTh label="Godown" sortKey="store_name" sortState={serialSort.sortState} onSort={serialSort.toggleSort} />
                  <th className="py-3 px-4">Purchase Bill Ref</th>
                  <th className="py-3 px-4">Sale Invoice Ref</th>
                  <SortableTh label="Status" sortKey="status" sortState={serialSort.sortState} onSort={serialSort.toggleSort} align="center" />
                  <SortableTh label="Logged At" sortKey="created_at" sortState={serialSort.sortState} onSort={serialSort.toggleSort} />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {serialSort.sortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-muted-foreground">
                      <Barcode className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      No serial numbers found.
                    </td>
                  </tr>
                ) : (
                  serialSort.sortedItems.map((s) => (
                    <tr key={s.serial_id} className="hover:bg-secondary/30 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-foreground">{s.serial_number}</td>
                      <td className="py-2.5 px-4 font-semibold text-foreground">{s.item_name}</td>
                      <td className="py-2.5 px-4 text-muted-foreground">{s.store_name}</td>
                      <td className="py-2.5 px-4 font-mono text-primary">{s.purchase_ref_number || '—'}</td>
                      <td className="py-2.5 px-4 font-mono text-primary">{s.sale_ref_number || '—'}</td>
                      <td className="py-2.5 px-4 text-center">{getSerialStatusBadge(s.status)}</td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground">{s.created_at}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
