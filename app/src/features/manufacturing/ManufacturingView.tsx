import React, { useEffect, useState, useMemo } from 'react';
import {
  Factory,
  Plus,
  Play,
  Trash2,
  Boxes,
  Layers,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  PackageCheck,
  Printer,
} from 'lucide-react';
import { useManufacturingStore } from '../../store/manufacturing.store';
import { useUIStore } from '../../store/ui.store';
import { useItemStore } from '../../store/item.store';
import { useInventoryStore } from '../../store/inventory.store';
import {
  BOMHeaderDetail,
  CreateBOMInput,
  ExecuteProductionInput,
  ManufacturingOrder,
} from '../../types/manufacturing';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { TransactionFilterBar, StandardDatePreset, getPresetDateRange } from '../../components/common/TransactionFilterBar';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { PrintPreviewTarget } from '../../types/print';
import { exportReportToExcel } from '../../utils/export-utils';
import { Button } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

export const ManufacturingView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    boms,
    orders,
    activeTab,
    isBOMModalOpen,
    isProduceModalOpen,
    producingBOM,
    isLoading,
    loadBOMs,
    loadOrders,
    createBOM,
    deleteBOM,
    executeProduction,
    setActiveTab,
    openBOMModal,
    closeBOMModal,
    openProduceModal,
    closeProduceModal,
  } = useManufacturingStore();

  const { items, loadItems } = useItemStore();
  const { stores, loadStores } = useInventoryStore();

  // Create BOM Modal State
  const [bomName, setBomName] = useState('');
  const [finishedItemId, setFinishedItemId] = useState<number>(0);
  const [outputQuantity, setOutputQuantity] = useState<number>(1);
  const [additionalCost, setAdditionalCost] = useState<number>(0);
  const [bomNotes, setBomNotes] = useState('');
  const [components, setComponents] = useState<
    { raw_item_id: number; quantity_per_batch: number; unit_id: number }[]
  >([{ raw_item_id: 0, quantity_per_batch: 1, unit_id: 1 }]);

  // Production Run Modal State
  const [batchMultiplier, setBatchMultiplier] = useState<number>(1.0);
  const [productionStoreId, setProductionStoreId] = useState<number>(1);
  const [finishedStoreId, setFinishedStoreId] = useState<number>(1);
  const [productionDate, setProductionDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [prodAdditionalCost, setProdAdditionalCost] = useState<number>(0);
  const [productionNotes, setProductionNotes] = useState<string>('');

  // Unified Filter & Print State
  const initialSnap = useMemo(() => getInitialRouteSnapshot('manufacturing'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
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
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'manufacturing',
    subTab: activeTab,
    filters: { searchQuery, activePreset, startDate, endDate },
    onRestore: (snap) => {
      if (snap.subTab === 'recipes' || snap.subTab === 'production_runs') {
        setActiveTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.activePreset) setActivePreset(f.activePreset as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
    },
  });

  useOverlayFocusRestore(
    Boolean(isBOMModalOpen || isProduceModalOpen || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(isBOMModalOpen, closeBOMModal);
  useEscapeKeyDismiss(isProduceModalOpen, closeProduceModal);

  useEffect(() => {
    loadBOMs();
    loadOrders();
    loadItems();
    loadStores();
  }, [loadBOMs, loadOrders, loadItems, loadStores]);

  useEffect(() => {
    if (producingBOM) {
      setProdAdditionalCost(producingBOM.additional_cost || 0);
      setBatchMultiplier(1.0);
      setProductionNotes(`Produced from BOM: ${producingBOM.bom_name}`);
    }
  }, [producingBOM]);

  const handleAddComponent = () => {
    setComponents([
      ...components,
      { raw_item_id: 0, quantity_per_batch: 1, unit_id: 1 },
    ]);
  };

  const handleRemoveComponent = (idx: number) => {
    if (components.length === 1) return;
    setComponents(components.filter((_, i) => i !== idx));
  };

  const handleSaveBOM = async (e: React.FormEvent) => {
    e.preventDefault();
    if (finishedItemId === 0) {
      alert('Please select a finished product');
      return;
    }
    const validComps = components.filter(
      (c) => c.raw_item_id > 0 && c.quantity_per_batch > 0
    );
    if (validComps.length === 0) {
      alert('Please add at least one valid raw material component');
      return;
    }

    const payload: CreateBOMInput = {
      bom_name: bomName.trim() || 'Standard Recipe',
      finished_item_id: finishedItemId,
      output_quantity: outputQuantity,
      additional_cost: additionalCost,
      notes: bomNotes,
      components: validComps,
    };

    const success = await createBOM(payload);
    if (success) {
      setBomName('');
      setFinishedItemId(0);
      setOutputQuantity(1);
      setAdditionalCost(0);
      setComponents([{ raw_item_id: 0, quantity_per_batch: 1, unit_id: 1 }]);
    }
  };

  const handleDeleteBOM = async (id: number, name: string) => {
    if (window.confirm(`Are you sure you want to delete BOM recipe "${name}"?`)) {
      await deleteBOM(id);
    }
  };

  // Live stock check for production modal strictly against selected Raw Material warehouse
  const productionStockCheck = useMemo(() => {
    if (!producingBOM) return { isReady: false, items: [] };

    let allAvailable = true;
    const checked = producingBOM.components.map((comp) => {
      const required = Number(comp.quantity_per_batch) * Number(batchMultiplier);
      const itemRecord = items.find((i) => (i.item_id || i.id) === comp.raw_item_id);
      const storeEntry = itemRecord?.warehouse_breakdown?.find((b) => b.store_id === productionStoreId);
      const available = storeEntry
        ? Number(storeEntry.quantity) || 0
        : productionStoreId === 1
        ? Number(comp.current_stock) || 0
        : 0;
      const isSufficient = available >= required;
      if (!isSufficient) allAvailable = false;

      return {
        ...comp,
        requiredQty: required,
        availableQty: available,
        isSufficient,
      };
    });

    return {
      isReady: allAvailable,
      items: checked,
    };
  }, [producingBOM, batchMultiplier, productionStoreId, items]);

  const handleRunProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!producingBOM) return;

    if (!productionStockCheck.isReady) {
      alert(
        'Cannot proceed: Raw materials are insufficient in selected source warehouse. Please adjust, transfer, or purchase components first.'
      );
      return;
    }

    const payload: ExecuteProductionInput = {
      bom_id: producingBOM.bom_id,
      batch_multiplier: batchMultiplier,
      store_id: finishedStoreId,
      raw_store_id: productionStoreId,
      finished_store_id: finishedStoreId,
      mfg_date: productionDate,
      additional_cost: prodAdditionalCost,
      notes: productionNotes,
    };

    const success = await executeProduction(payload);
    if (success) {
      await Promise.all([loadItems(), useInventoryStore.getState().loadStockSummaries()]);
    }
  };

  // Filtered BOMs & Orders + 3-state sort
  const filteredBoms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return boms;
    return boms.filter(
      (b) =>
        b.bom_name.toLowerCase().includes(q) ||
        b.finished_item_name.toLowerCase().includes(q)
    );
  }, [boms, searchQuery]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (startDate && o.mfg_date < startDate) return false;
      if (endDate && o.mfg_date > endDate) return false;
      if (!q) return true;
      return (
        o.mfg_number.toLowerCase().includes(q) ||
        o.finished_item_name.toLowerCase().includes(q) ||
        o.bom_name.toLowerCase().includes(q) ||
        (o.store_name || '').toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, startDate, endDate]);

  const orderSort = useTableSort<
    ManufacturingOrder,
    'mfg_number' | 'mfg_date' | 'finished_item_name' | 'produced_qty' | 'total_production_cost' | 'unit_cost'
  >(filteredOrders, {
    mfg_number: (o) => o.mfg_number,
    mfg_date: (o) => o.mfg_date,
    finished_item_name: (o) => o.finished_item_name,
    produced_qty: (o) => o.produced_qty,
    total_production_cost: (o) => o.total_production_cost,
    unit_cost: (o) => o.unit_cost,
  });

  const kpis = useMemo(() => {
    const totalProduced = orders.reduce((acc, o) => acc + (o.produced_qty || 0), 0);
    const totalSpend = orders.reduce((acc, o) => acc + (o.total_production_cost || 0), 0);
    return {
      bomCount: boms.length,
      runCount: orders.length,
      totalProduced,
      totalSpend,
    };
  }, [boms.length, orders]);

  const handleExportExcel = () => {
    if (activeTab === 'recipes') {
      exportReportToExcel('BOM_Recipes', [
        {
          name: 'BOM Recipes',
          data: filteredBoms.map((b) => ({
            'Recipe Name': b.bom_name,
            'Finished Product': b.finished_item_name,
            'Output Qty': b.output_quantity,
            'Raw Cost': b.raw_material_cost,
            'Overheads': b.additional_cost,
            'Batch Total Cost': b.total_batch_cost,
            'Unit Cost': b.estimated_unit_cost,
          })),
        },
      ]);
    } else {
      exportReportToExcel('Manufacturing_Production_Runs', [
        {
          name: 'Production Runs',
          data: orderSort.sortedItems.map((o) => ({
            'Order #': o.mfg_number,
            Date: o.mfg_date,
            'Finished Product': o.finished_item_name,
            Recipe: o.bom_name,
            Godown: o.store_name || 'Main Warehouse',
            Multiplier: o.batch_multiplier,
            'Produced Qty': o.produced_qty,
            'Total Cost': o.total_production_cost,
            'Unit Cost': o.unit_cost,
          })),
        },
      ]);
    }
  };

  const handlePrint = () => {
    if (activeTab === 'recipes') {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Bill of Materials (BOM) Catalog',
          subtitle: `${filteredBoms.length} Active Assembly Recipes`,
          columns: [
            { key: 'bom_name', label: 'Recipe Name' },
            { key: 'finished_item', label: 'Finished Product' },
            { key: 'output_qty', label: 'Batch Output', align: 'right', isMono: true },
            { key: 'raw_cost', label: 'Raw Cost', align: 'right', isCurrency: true },
            { key: 'total_cost', label: 'Total Cost', align: 'right', isCurrency: true },
            { key: 'unit_cost', label: 'Unit Cost', align: 'right', isCurrency: true },
          ],
          rows: filteredBoms.map((b) => ({
            bom_name: b.bom_name,
            finished_item: b.finished_item_name,
            output_qty: b.output_quantity,
            raw_cost: b.raw_material_cost,
            total_cost: b.total_batch_cost,
            unit_cost: b.estimated_unit_cost,
          })),
        },
      });
    } else {
      setPrintTarget({
        kind: 'report',
        report: {
          title: 'Manufacturing Production Run Ledger',
          dateRange: `${startDate} to ${endDate}`,
          summaryCards: [
            { label: 'Runs', value: String(orderSort.sortedItems.length) },
            {
              label: 'Units Produced',
              value: orderSort.sortedItems.reduce((a, o) => a + o.produced_qty, 0).toLocaleString(getBaseCurrencyMeta().locale),
              accent: 'green',
            },
            {
              label: 'Total Cost',
              value: `${getActiveCurrencySymbol()}${orderSort.sortedItems.reduce((a, o) => a + o.total_production_cost, 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
              accent: 'blue',
            },
          ],
          columns: [
            { key: 'mfg_number', label: 'Order #', isMono: true },
            { key: 'mfg_date', label: 'Date', isMono: true },
            { key: 'finished_item_name', label: 'Finished Product' },
            { key: 'store_name', label: 'Godown' },
            { key: 'produced_qty', label: 'Produced', align: 'right', isMono: true },
            { key: 'total_production_cost', label: 'Total Cost', align: 'right', isCurrency: true },
            { key: 'unit_cost', label: 'Unit Cost', align: 'right', isCurrency: true },
          ],
          rows: orderSort.sortedItems.map((o) => ({
            mfg_number: o.mfg_number,
            mfg_date: o.mfg_date,
            finished_item_name: o.finished_item_name,
            store_name: o.store_name || 'Main Warehouse',
            produced_qty: o.produced_qty,
            total_production_cost: o.total_production_cost,
            unit_cost: o.unit_cost,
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
            <Factory className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug">
              Manufacturing &amp; Bill of Materials (BOM)
            </h1>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5">
              Define assembly recipes, validate godown raw component availability, deduct inputs &amp; produce finished goods
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              loadBOMs();
              loadOrders();
            }}
            disabled={isLoading}
            className="gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button size="sm" onClick={() => openBOMModal()} className="gap-1.5">
            <Plus className="w-3.5 h-3.5" />
            Create BOM Recipe
          </Button>
        </div>
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="px-6 py-3 grid grid-cols-2 lg:grid-cols-4 gap-3 border-b border-border bg-card/10">
        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Active BOM Recipes
            </span>
            <span className="text-xl font-bold font-mono text-foreground">{kpis.bomCount}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-primary/10 text-primary">
            <Layers className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Production Runs
            </span>
            <span className="text-xl font-bold font-mono text-foreground">{kpis.runCount}</span>
          </div>
          <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <Factory className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Units Manufactured
            </span>
            <span className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {kpis.totalProduced.toLocaleString(getBaseCurrencyMeta().locale)}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Boxes className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-card border border-border rounded-xl px-4 py-3 flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Production Cost
            </span>
            <span className="text-xl font-bold font-mono text-foreground">
              {getActiveCurrencySymbol()}{kpis.totalSpend.toLocaleString(getBaseCurrencyMeta().locale, { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div className="p-2.5 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <CurrencyIcon className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Tabs + TransactionFilterBar */}
      <div className="px-6 pt-3 pb-3 border-b border-border space-y-3 bg-card/20">
        <div className="inline-flex items-center gap-1 bg-secondary/60 p-1 rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setActiveTab('recipes')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'recipes'
                ? 'bg-card text-primary shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>BOM Recipes ({filteredBoms.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('production_runs')}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'production_runs'
                ? 'bg-card text-primary shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Factory className="w-3.5 h-3.5" />
            <span>Production Run History ({filteredOrders.length})</span>
          </button>
        </div>

        <TransactionFilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search recipe, finished good, or MFG-#..."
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
              module: 'MANUFACTURING',
              title: 'Manufacturing & BOM Analytics',
              sourceRoute: 'manufacturing',
              sourceLabel: 'Manufacturing (BOM)',
              dateFrom: startDate,
              dateTo: endDate,
            })
          }
          analyticsTitle="Open Manufacturing Analytics"
          onExportClick={handleExportExcel}
          onPrintClick={handlePrint}
        />
      </div>

      {/* Tab 1: BOM Recipes List */}
      {activeTab === 'recipes' && (
        <div className="p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredBoms.length === 0 ? (
              <div className="col-span-3 py-16 text-center text-muted-foreground bg-card border border-border rounded-2xl">
                <Factory className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="font-semibold text-base text-foreground">
                  No Manufacturing Recipes Found
                </p>
                <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                  Create a Bill of Materials (BOM) linking finished products to raw components, packaging materials, and labor overheads.
                </p>
                <button
                  onClick={() => openBOMModal()}
                  className="mt-4 px-4 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-xl"
                >
                  Create First Recipe
                </button>
              </div>
            ) : (
              filteredBoms.map((bom) => (
                <div
                  key={bom.bom_id}
                  className="bg-card border border-border rounded-2xl p-5 shadow-sm space-y-4 hover:border-primary/40 transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                          BOM Recipe
                        </span>
                        <h3 className="font-bold text-base text-foreground mt-2">
                          {bom.bom_name}
                        </h3>
                        <p className="text-xs font-semibold text-muted-foreground">
                          Output: {bom.output_quantity}x {bom.finished_item_name}
                        </p>
                      </div>
                      <button
                        onClick={() => handleDeleteBOM(bom.bom_id, bom.bom_name)}
                        className="text-muted-foreground hover:text-rose-500 p-1 transition-colors"
                        title="Delete BOM"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Components preview */}
                    <div className="mt-4 space-y-1.5 border-t border-border/60 pt-3">
                      <div className="text-[11px] font-semibold text-muted-foreground">
                        Raw Components ({bom.components_count}):
                      </div>
                      <div className="space-y-1 max-h-24 overflow-y-auto">
                        {bom.components.map((c) => (
                          <div
                            key={c.id}
                            className="flex justify-between text-[11px] text-muted-foreground"
                          >
                            <span className="truncate max-w-[180px]">{c.raw_item_name}</span>
                            <span className="font-mono">
                              {c.quantity_per_batch} {c.unit_name}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Costing & Action */}
                  <div className="pt-3 border-t border-border/80 space-y-3">
                    <div className="grid grid-cols-2 gap-2 text-xs bg-muted/20 p-2.5 rounded-xl">
                      <div>
                        <span className="text-[10px] text-muted-foreground block">
                          Total Batch Cost:
                        </span>
                        <span className="font-bold font-mono text-foreground">
                          {getActiveCurrencySymbol()}{bom.total_batch_cost.toFixed(2)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground block">
                          Unit Cost:
                        </span>
                        <span className="font-bold font-mono text-primary">
                          {getActiveCurrencySymbol()}{bom.estimated_unit_cost.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <button
                      onClick={() => openProduceModal(bom)}
                      className="w-full flex items-center justify-center gap-2 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-xl hover:bg-primary/90 shadow-sm transition-all"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Run Production</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Production Run History */}
      {activeTab === 'production_runs' && (
        <div className="p-6">
          <div className="bg-card border border-border rounded-2xl shadow-sm overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-secondary/60 text-[10px] uppercase font-bold tracking-wider text-muted-foreground border-b border-border">
                <tr>
                  <SortableTh label="Order #" sortKey="mfg_number" sortState={orderSort.sortState} onSort={orderSort.toggleSort} />
                  <SortableTh label="Date" sortKey="mfg_date" sortState={orderSort.sortState} onSort={orderSort.toggleSort} />
                  <SortableTh label="Finished Product" sortKey="finished_item_name" sortState={orderSort.sortState} onSort={orderSort.toggleSort} />
                  <th className="py-3 px-4">Recipe Used</th>
                  <th className="py-3 px-4">Finished Godown</th>
                  <th className="py-3 px-4 text-center">Multiplier</th>
                  <SortableTh label="Produced Qty" sortKey="produced_qty" sortState={orderSort.sortState} onSort={orderSort.toggleSort} align="right" />
                  <SortableTh label="Total Cost" sortKey="total_production_cost" sortState={orderSort.sortState} onSort={orderSort.toggleSort} align="right" />
                  <SortableTh label="Unit Cost" sortKey="unit_cost" sortState={orderSort.sortState} onSort={orderSort.toggleSort} align="right" />
                  <th className="py-3 px-4 text-right">Slip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {orderSort.sortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-muted-foreground">
                      <Factory className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      <p className="font-medium">No manufacturing runs executed yet</p>
                      <p className="text-[11px] mt-0.5">
                        Run a production order from the BOM Recipes tab to produce items.
                      </p>
                    </td>
                  </tr>
                ) : (
                  orderSort.sortedItems.map((o) => (
                    <tr key={o.mfg_id} className="hover:bg-secondary/30 transition-colors">
                      <td className="py-2.5 px-4 font-mono font-bold text-primary">
                        {o.mfg_number}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-muted-foreground whitespace-nowrap">
                        {o.mfg_date}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-foreground">
                        {o.finished_item_name}
                      </td>
                      <td className="py-2.5 px-4 text-muted-foreground">{o.bom_name}</td>
                      <td className="py-2.5 px-4 text-muted-foreground">
                        {o.store_name || 'Main Warehouse'}
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono">{o.batch_multiplier}x</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        +{o.produced_qty}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-medium text-foreground">
                        {getActiveCurrencySymbol()}{o.total_production_cost.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-primary">
                        {getActiveCurrencySymbol()}{o.unit_cost.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setPrintTarget({
                              kind: 'report',
                              report: {
                                title: `PRODUCTION ORDER SLIP — ${o.mfg_number}`,
                                subtitle: `${o.bom_name} • ${o.finished_item_name}`,
                                dateRange: `Production Date: ${o.mfg_date}`,
                                summaryCards: [
                                  { label: 'Destination Godown', value: o.store_name || 'Main Warehouse' },
                                  { label: 'Batch Multiplier', value: `${o.batch_multiplier}x` },
                                  { label: 'Produced Qty', value: `+${o.produced_qty}`, accent: 'green' },
                                  { label: 'Unit Cost', value: `${getActiveCurrencySymbol()}${o.unit_cost.toFixed(2)}`, accent: 'blue' },
                                ],
                                columns: [
                                  { key: 'desc', label: 'Cost Component' },
                                  { key: 'val', label: `Amount (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                                ],
                                rows: [
                                  { desc: 'Raw Material Consumption Cost', val: o.raw_material_cost },
                                  { desc: 'Labor / Overhead Additional Cost', val: o.additional_cost },
                                ],
                                totalsRow: { desc: 'TOTAL PRODUCTION COST', val: o.total_production_cost },
                                notes: o.notes,
                              },
                            })
                          }
                          className="p-1.5 rounded-md border border-border hover:bg-primary/10 text-muted-foreground hover:text-primary"
                          title="Print Production Slip"
                        >
                          <Printer className="w-3.5 h-3.5" />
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

      {/* Create BOM Modal */}
      {isBOMModalOpen && (
        <div
          onClick={closeBOMModal}
          className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-2xl shadow-xl p-6 max-w-2xl w-full space-y-4 max-h-[92vh] flex flex-col"
          >
            <div className="flex justify-between items-center border-b border-border pb-3">
              <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                <Layers className="w-5 h-5 text-primary" />
                Define Bill of Materials (BOM) Recipe
              </h3>
              <button
                type="button"
                onClick={closeBOMModal}
                className="text-muted-foreground hover:text-foreground"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveBOM} className="space-y-4 flex-1 overflow-y-auto">
              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 md:col-span-1">
                  <label className="text-xs font-medium text-muted-foreground">
                    Finished Good / Product <span className="text-rose-500">*</span>
                  </label>
                  <ModernSelect
                    value={finishedItemId}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      setFinishedItemId(id);
                      const it = items.find((x) => x.item_id === id);
                      if (it && !bomName) {
                        setBomName(`Assembly Recipe for ${it.item_name}`);
                      }
                    }}
                    className="w-full mt-1 px-3 py-2 text-xs bg-background border border-border rounded-xl"
                  >
                    <option value={0}>-- Select Finished Product --</option>
                    {items.map((it) => (
                      <option key={it.item_id} value={it.item_id}>
                        {it.item_name}
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div className="col-span-2 md:col-span-1">
                  <label className="text-xs font-medium text-muted-foreground">
                    Recipe Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={bomName}
                    onChange={(e) => setBomName(e.target.value)}
                    placeholder="e.g. Standard 100-Unit Batch"
                    className="w-full mt-1 px-3 py-2 text-xs bg-background border border-border rounded-xl"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Output Quantity Produced
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={outputQuantity}
                    onChange={(e) => setOutputQuantity(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 text-xs font-semibold bg-background border border-border rounded-xl"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-muted-foreground">
                    Labor / Overheads Additional Cost ({getActiveCurrencySymbol()})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={additionalCost}
                    onChange={(e) => setAdditionalCost(Number(e.target.value))}
                    className="w-full mt-1 px-3 py-2 text-xs font-mono bg-background border border-border rounded-xl"
                  />
                </div>
              </div>

              {/* Components */}
              <div className="border border-border rounded-xl p-4 space-y-3 bg-muted/20">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-semibold text-foreground">
                    Raw Material Components
                  </span>
                  <button
                    type="button"
                    onClick={handleAddComponent}
                    className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Component
                  </button>
                </div>

                {components.map((comp, idx) => (
                  <div key={idx} className="flex items-center gap-3">
                    <ModernSelect
                      value={comp.raw_item_id}
                      onChange={(e) => {
                        const updated = [...components];
                        updated[idx].raw_item_id = Number(e.target.value);
                        setComponents(updated);
                      }}
                      className="flex-1 px-2.5 py-1.5 text-xs bg-background border border-border rounded-lg"
                    >
                      <option value={0}>-- Select Raw Component --</option>
                      {items
                        .filter((it) => it.item_id !== finishedItemId)
                        .map((it) => (
                          <option key={it.item_id} value={it.item_id}>
                            {it.item_name} (Cost: {getActiveCurrencySymbol()}{it.item_purchase_unit_price || 0})
                          </option>
                        ))}
                    </ModernSelect>

                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      placeholder="Qty"
                      value={comp.quantity_per_batch}
                      onChange={(e) => {
                        const updated = [...components];
                        updated[idx].quantity_per_batch = Number(e.target.value);
                        setComponents(updated);
                      }}
                      className="bgs-input-curved w-24 px-2 py-1.5 text-xs text-right font-semibold bg-background border border-border rounded-[7px] outline-none"
                    />

                    <button
                      type="button"
                      onClick={() => handleRemoveComponent(idx)}
                      className="text-muted-foreground hover:text-rose-500 p-1"
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={closeBOMModal}
                  className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold bg-primary text-primary-foreground rounded-xl"
                >
                  Save Recipe
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Production Run Execution Modal */}
      {isProduceModalOpen && producingBOM && (
        <div
          onClick={closeProduceModal}
          className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-card border border-border rounded-2xl shadow-xl p-6 max-w-xl w-full space-y-4 max-h-[92vh] flex flex-col"
          >
            <div className="flex justify-between items-center border-b border-border pb-3">
              <div>
                <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                  <Play className="w-5 h-5 text-primary" />
                  Execute Production Run
                </h3>
                <p className="text-xs text-muted-foreground">
                  Recipe: {producingBOM.bom_name} &bull; Output: {producingBOM.finished_item_name}
                </p>
              </div>
              <button
                type="button"
                onClick={closeProduceModal}
                className="text-muted-foreground hover:text-foreground"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleRunProduction} className="space-y-4 flex-1 overflow-y-auto">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-muted-foreground block mb-1">
                    Batch Multiplier (Runs)
                  </label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={batchMultiplier}
                    onChange={(e) => setBatchMultiplier(Number(e.target.value))}
                    className="bgs-input-curved w-full px-3 py-2 text-xs font-bold bg-background border border-border rounded-[7px] outline-none"
                  />
                </div>

                <div>
                  <label className="text-muted-foreground block mb-1">
                    Source Godown (Raw Materials)
                  </label>
                  <ModernSelect
                    value={productionStoreId}
                    onChange={(e) => setProductionStoreId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-background border border-border rounded-xl"
                  >
                    {stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name} ({s.store_code})
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div>
                  <label className="text-muted-foreground block mb-1">
                    Destination Godown (Finished Good)
                  </label>
                  <ModernSelect
                    value={finishedStoreId}
                    onChange={(e) => setFinishedStoreId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-background border border-border rounded-xl"
                  >
                    {stores.map((s) => (
                      <option key={s.store_id} value={s.store_id}>
                        {s.store_name} ({s.store_code})
                      </option>
                    ))}
                  </ModernSelect>
                </div>

                <div>
                  <label className="text-muted-foreground block mb-1">Production Date</label>
                  <CalendarDatePicker
                    value={productionDate}
                    onChange={setProductionDate}
                    variant="form"
                    title="Select Production Date"
                  />
                </div>

                <div>
                  <label className="text-muted-foreground block mb-1">Overhead Cost ({getActiveCurrencySymbol()})</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={prodAdditionalCost}
                    onChange={(e) => setProdAdditionalCost(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono bg-background border border-border rounded-xl"
                  />
                </div>
              </div>

              {/* Raw Material Verification Table */}
              <div className="border border-border rounded-xl p-3 bg-muted/20 space-y-2">
                <div className="flex justify-between items-center text-xs font-semibold text-foreground">
                  <span>Raw Material Stock Availability</span>
                  {productionStockCheck.isReady ? (
                    <span className="text-[11px] text-emerald-600 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> All components available
                    </span>
                  ) : (
                    <span className="text-[11px] text-rose-600 flex items-center gap-1 font-bold">
                      <AlertTriangle className="w-3.5 h-3.5" /> Shortage detected!
                    </span>
                  )}
                </div>

                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="text-muted-foreground border-b border-border/60 pb-1">
                      <th className="text-left font-medium">Component</th>
                      <th className="text-right font-medium">Required</th>
                      <th className="text-right font-medium">In Stock</th>
                      <th className="text-center font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {productionStockCheck.items.map((item) => (
                      <tr key={item.id} className="border-b border-border/40 py-1">
                        <td className="py-1 font-medium">{item.raw_item_name}</td>
                        <td className="py-1 text-right font-mono font-bold">
                          {item.requiredQty} {item.unit_name}
                        </td>
                        <td className="py-1 text-right font-mono">
                          {item.availableQty} {item.unit_name}
                        </td>
                        <td className="py-1 text-center">
                          {item.isSufficient ? (
                            <span className="text-emerald-600 font-bold">✓ Ready</span>
                          ) : (
                            <span className="text-rose-600 font-bold">✗ Short</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Estimated Production Output Box */}
              <div className="bg-primary/10 border border-primary/20 rounded-xl p-3 flex justify-between items-center text-xs">
                <div>
                  <span className="text-muted-foreground block text-[10px]">
                    Net Finished Output:
                  </span>
                  <span className="font-bold text-base text-foreground font-mono">
                    +{producingBOM.output_quantity * batchMultiplier}{' '}
                    {producingBOM.finished_item_name}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-muted-foreground block text-[10px]">
                    Estimated Batch Cost:
                  </span>
                  <span className="font-bold text-base text-primary font-mono">
                    {getActiveCurrencySymbol()}
                    {(
                      producingBOM.raw_material_cost * batchMultiplier +
                      prodAdditionalCost
                    ).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={closeProduceModal}
                  className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!productionStockCheck.isReady}
                  className={`px-5 py-2 text-xs font-semibold rounded-xl flex items-center gap-1.5 shadow-sm transition-all ${productionStockCheck.isReady
                    ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                    : 'bg-muted text-muted-foreground cursor-not-allowed'
                    }`}
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Execute & Deduct Stock</span>
                </button>
              </div>
            </form>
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
