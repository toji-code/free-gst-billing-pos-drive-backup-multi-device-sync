import React, { useEffect, useMemo, useState } from 'react';
import {
  Landmark,
  Plus,
  TrendingDown,
  Layers,
  CheckCircle2,
  Edit2,
  Trash2,
  XCircle,
  RefreshCw,
  Printer,
  MessageCircle,
  ArrowRightLeft,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { useBankingStore } from '../../store/banking.store';
import { useUIStore } from '../../store/ui.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { FixedAsset } from '../../types/banking';
import { PrintPreviewTarget } from '../../types/print';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import {
  getPresetDateRange,
  StandardDatePreset,
  TransactionFilterBar,
} from '../../components/common/TransactionFilterBar';
import { SortableTh, useTableSort } from '../../components/common/SortableTableHeader';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { exportReportToExcel } from '../../utils/export-utils';
import { toLocalYMD } from '../../utils/date';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

const ASSET_CATEGORIES = [
  'Machinery & Equipment',
  'Computers & IT',
  'Vehicles',
  'Furniture & Fixtures',
  'Building & Land',
];

type AssetSortCol = 'name' | 'category' | 'date' | 'cost' | 'rate' | 'accum' | 'book' | 'status';

export const FixedAssetsView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    accounts,
    fixedAssets,
    loadAccounts,
    loadFixedAssets,
    createFixedAsset,
    updateFixedAsset,
    recordAssetDepreciation,
    runAnnualDepreciation,
    disposeFixedAsset,
    deleteFixedAsset,
  } = useBankingStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('banking-assets'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const defaultRange = useMemo(() => getPresetDateRange('this_year'), []);
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [dateFilter, setDateFilter] = useState<StandardDatePreset>(
    () => (initialSnapFilters?.dateFilter as StandardDatePreset) || 'this_year'
  );
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : defaultRange.startDate)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : defaultRange.endDate)
  );
  const [selectedCategory, setSelectedCategory] = useState<string>(
    () => (typeof initialSnapFilters?.selectedCategory === 'string' ? initialSnapFilters.selectedCategory : 'ALL')
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'banking-assets',
    filters: { searchQuery, dateFilter, startDate, endDate, selectedCategory },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.searchQuery === 'string') setSearchQuery(f.searchQuery);
      if (f.dateFilter) setDateFilter(f.dateFilter as StandardDatePreset);
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (typeof f.selectedCategory === 'string') setSelectedCategory(f.selectedCategory);
    },
  });

  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<FixedAsset | null>(null);
  const [assetForm, setAssetForm] = useState({
    asset_name: '',
    category: 'Machinery & Equipment',
    serial_number: '',
    purchase_date: toLocalYMD(new Date()),
    purchase_cost: 0,
    current_value: 0,
    depreciation_rate: 15,
    depreciation_method: 'SLM',
    notes: '',
  });

  const [disposeAsset, setDisposeAsset] = useState<FixedAsset | null>(null);
  const [disposeForm, setDisposeForm] = useState({
    disposal_amount: 0,
    disposed_date: toLocalYMD(new Date()),
    bank_account_id: 2,
    notes: '',
  });

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);

  useOverlayFocusRestore(
    Boolean(isAssetModalOpen || disposeAsset || printTarget),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(isAssetModalOpen, () => setIsAssetModalOpen(false));
  useEscapeKeyDismiss(Boolean(disposeAsset), () => setDisposeAsset(null));

  useEffect(() => {
    loadAccounts();
    loadFixedAssets();
  }, [loadAccounts, loadFixedAssets]);

  const kpis = useMemo(() => {
    let grossCost = 0;
    let accumDep = 0;
    let netBook = 0;
    let activeCount = 0;
    for (const a of fixedAssets) {
      grossCost += Number(a.purchase_cost || 0);
      accumDep += Number(a.accumulated_depreciation || 0);
      if (a.status !== 'DISPOSED') {
        activeCount++;
        netBook += Number(a.current_value || 0);
      }
    }
    return { grossCost, accumDep, netBook, activeCount };
  }, [fixedAssets]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fixedAssets.filter((a) => {
      if (selectedCategory !== 'ALL' && a.category !== selectedCategory) return false;
      const pDate = String(a.purchase_date || '').slice(0, 10);
      if (startDate && pDate && pDate < startDate) return false;
      if (endDate && pDate && pDate > endDate) return false;
      if (!q) return true;
      return (
        a.asset_name.toLowerCase().includes(q) ||
        (a.serial_number || '').toLowerCase().includes(q) ||
        (a.category || '').toLowerCase().includes(q)
      );
    });
  }, [fixedAssets, selectedCategory, searchQuery, startDate, endDate]);

  const { sortState, toggleSort, sortedItems } = useTableSort<FixedAsset, AssetSortCol>(
    filteredAssets,
    {
      name: (a) => a.asset_name,
      category: (a) => a.category,
      date: (a) => a.purchase_date,
      cost: (a) => a.purchase_cost,
      rate: (a) => a.depreciation_rate,
      accum: (a) => a.accumulated_depreciation,
      book: (a) => a.current_value,
      status: (a) => a.status,
    }
  );

  const notify = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  const openAddModal = () => {
    setEditingAsset(null);
    setAssetForm({
      asset_name: '',
      category: 'Machinery & Equipment',
      serial_number: '',
      purchase_date: toLocalYMD(new Date()),
      purchase_cost: 0,
      current_value: 0,
      depreciation_rate: 15,
      depreciation_method: 'SLM',
      notes: '',
    });
    setIsAssetModalOpen(true);
  };

  const openEditModal = (a: FixedAsset) => {
    setEditingAsset(a);
    setAssetForm({
      asset_name: a.asset_name,
      category: a.category || 'Machinery & Equipment',
      serial_number: a.serial_number || '',
      purchase_date: a.purchase_date,
      purchase_cost: a.purchase_cost,
      current_value: a.current_value,
      depreciation_rate: a.depreciation_rate,
      depreciation_method: a.depreciation_method || 'SLM',
      notes: a.notes || '',
    });
    setIsAssetModalOpen(true);
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingAsset) {
      await updateFixedAsset(editingAsset.asset_id, assetForm);
      notify(`Updated ${assetForm.asset_name}`);
    } else {
      await createFixedAsset({
        ...assetForm,
        current_value: assetForm.current_value || assetForm.purchase_cost,
      });
      notify(`Added Fixed Asset: ${assetForm.asset_name}`);
    }
    setIsAssetModalOpen(false);
  };

  const handleRunAnnualDepreciation = async () => {
    if (!window.confirm('Run period depreciation across all active fixed assets based on their rate & method?')) {
      return;
    }
    const res = await runAnnualDepreciation(toLocalYMD(new Date()));
    if (res) {
      notify(
        `Depreciated ${res.updatedCount} assets (Total: ${getActiveCurrencySymbol()}${res.totalDepreciation.toLocaleString(getBaseCurrencyMeta().locale)})`
      );
    }
  };

  const handleConfirmDispose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disposeAsset) return;
    await disposeFixedAsset({
      asset_id: disposeAsset.asset_id,
      ...disposeForm,
    });
    notify(`Disposed ${disposeAsset.asset_name}`);
    setDisposeAsset(null);
  };

  const handlePrint = () => {
    setPrintTarget({
      kind: 'report',
      report: {
        title: 'FIXED ASSETS & DEPRECIATION REGISTER',
        dateRange: `As of ${toLocalYMD(new Date())}`,
        summaryCards: [
          {
            label: 'Total Gross Cost',
            value: `${getActiveCurrencySymbol()}${kpis.grossCost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Accumulated Dep.',
            value: `${getActiveCurrencySymbol()}${kpis.accumDep.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          {
            label: 'Net Book Value',
            value: `${getActiveCurrencySymbol()}${kpis.netBook.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          },
          { label: 'Active Assets', value: `${kpis.activeCount}` },
        ],
        columns: [
          { key: 'name', label: 'Asset Name / Tag' },
          { key: 'category', label: 'Category' },
          { key: 'date', label: 'Purchase Date', isMono: true },
          { key: 'cost', label: 'Purchase Cost', align: 'right', isCurrency: true },
          { key: 'rate', label: 'Dep %', align: 'right', isMono: true },
          { key: 'accum', label: 'Accum. Dep', align: 'right', isCurrency: true },
          { key: 'book', label: 'Net Book Value', align: 'right', isCurrency: true },
          { key: 'status', label: 'Status' },
        ],
        rows: sortedItems.map((a) => ({
          name: `${a.asset_name}${a.serial_number ? ` (${a.serial_number})` : ''}`,
          category: a.category,
          date: a.purchase_date,
          cost: `${getActiveCurrencySymbol()}${a.purchase_cost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          rate: `${a.depreciation_rate}% ${a.depreciation_method}`,
          accum: `${getActiveCurrencySymbol()}${a.accumulated_depreciation.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          book: `${getActiveCurrencySymbol()}${a.current_value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          status: a.status,
        })),
      },
    });
  };

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<Landmark className="w-5 h-5" />}
        iconClassName="bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20"
        title="Fixed Assets"
        subtitle="Machinery, IT equipment, vehicles, SLM / WDV depreciation & disposal accounting"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {toastMsg && (
              <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-500 text-[11.5px] font-semibold leading-none whitespace-nowrap inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> {toastMsg}
              </span>
            )}
            <button
              type="button"
              onClick={handleRunAnnualDepreciation}
              className="h-9 px-3.5 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-[13px] font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
              <span>Run Depreciation</span>
            </button>

            <button
              type="button"
              onClick={openAddModal}
              className="h-9 px-4 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-[13px] font-semibold inline-flex items-center gap-2 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Add Fixed Asset</span>
            </button>
          </div>
        }
      />

      {/* 4 Asset KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Total Gross Asset Cost</span>
            <Layers className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5">
            {getActiveCurrencySymbol()}{kpis.grossCost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Accumulated Depreciation</span>
            <TrendingDown className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-amber-600">
            {getActiveCurrencySymbol()}{kpis.accumDep.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Net Current Book Value</span>
            <Landmark className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5 text-emerald-600 dark:text-emerald-400">
            {getActiveCurrencySymbol()}{kpis.netBook.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <span>Active Fixed Assets</span>
            <CheckCircle2 className="w-4 h-4 text-teal-500" />
          </div>
          <div className="text-[22px] font-bold tracking-tight tabular-nums mt-1.5">{kpis.activeCount}</div>
        </div>
      </div>

      {/* Filter Bar + Category Pills */}
      <TransactionFilterBar
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search asset name, serial number, category..."
        activePreset={dateFilter}
        onPresetChange={(p, s, e) => {
          setDateFilter(p);
          setStartDate(s);
          setEndDate(e);
        }}
        startDate={startDate}
        endDate={endDate}
        onStartDateChange={(d) => {
          setStartDate(d);
          setDateFilter('custom');
        }}
        onEndDateChange={(d) => {
          setEndDate(d);
          setDateFilter('custom');
        }}
        onAnalyticsClick={() =>
          useUIStore.getState().openPageAnalytics({
            module: 'FIXED_ASSETS',
            title: 'Fixed Assets & Depreciation Analytics',
            sourceRoute: 'banking-assets',
            sourceLabel: 'Fixed Assets',
            dateFrom: startDate,
            dateTo: endDate,
          })
        }
        analyticsTitle="Open Fixed Assets Analytics"
        onExportClick={() =>
          exportReportToExcel('Fixed_Assets_Register', [
            {
              name: 'Fixed Assets',
              data: sortedItems.map((a) => ({
                'Asset Name': a.asset_name,
                'Serial / Tag': a.serial_number || '',
                Category: a.category,
                'Purchase Date': a.purchase_date,
                [`Purchase Cost (${getActiveCurrencySymbol()})`]: a.purchase_cost,
                'Depreciation Rate (%)': a.depreciation_rate,
                Method: a.depreciation_method,
                [`Accumulated Depreciation (${getActiveCurrencySymbol()})`]:
                  a.accumulated_depreciation,
                [`Net Book Value (${getActiveCurrencySymbol()})`]: a.current_value,
                Status: a.status,
              })),
            },
          ])
        }
        onPrintClick={handlePrint}
        printTitle="Print Fixed Assets Register"
      >
        <div className="flex items-center gap-1.5 overflow-x-auto text-xs">
          {['ALL', ...ASSET_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1 rounded-lg font-medium shrink-0 ${
                selectedCategory === cat
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary/50 text-muted-foreground hover:bg-secondary'
              }`}
            >
              {cat === 'ALL' ? 'All Assets' : cat}
            </button>
          ))}
        </div>
      </TransactionFilterBar>

      {/* Fixed Assets Table */}
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-secondary/60 text-muted-foreground border-b border-border uppercase text-[10.5px] font-semibold">
              <tr>
                <SortableTh label="Asset Name & Tag" sortKey="name" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Category" sortKey="category" sortState={sortState} onSort={toggleSort} />
                <SortableTh label="Purchase Date" sortKey="date" sortState={sortState} onSort={toggleSort} />
                <SortableTh label={`Purchase Cost (${getActiveCurrencySymbol()})`} sortKey="cost" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label="Dep Rate" sortKey="rate" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Accum. Dep (${getActiveCurrencySymbol()})`} sortKey="accum" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label={`Net Book Value (${getActiveCurrencySymbol()})`} sortKey="book" sortState={sortState} onSort={toggleSort} align="right" />
                <SortableTh label="Status" sortKey="status" sortState={sortState} onSort={toggleSort} align="center" />
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {sortedItems.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-muted-foreground">
                    No fixed assets recorded. Click <strong>+ Add Fixed Asset</strong> to register company assets.
                  </td>
                </tr>
              ) : (
                sortedItems.map((a) => {
                  const isDisposed = a.status === 'DISPOSED';
                  return (
                    <tr key={a.asset_id} className="hover:bg-primary/5">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-foreground">{a.asset_name}</div>
                        {a.serial_number && (
                          <div className="text-[10.5px] font-mono text-muted-foreground">
                            SN: {a.serial_number}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">{a.category}</td>
                      <td className="py-2.5 px-3 font-mono text-muted-foreground">{a.purchase_date}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold">
                        {getActiveCurrencySymbol()}{a.purchase_cost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {a.depreciation_rate}% ({a.depreciation_method})
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-600">
                        {getActiveCurrencySymbol()}{a.accumulated_depreciation.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {getActiveCurrencySymbol()}{a.current_value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isDisposed
                              ? 'bg-slate-500/20 text-slate-400'
                              : 'bg-emerald-500/15 text-emerald-600'
                          }`}
                        >
                          {a.status || 'ACTIVE'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Print Asset Register Card"
                            aria-label="Print Asset Register Card"
                            onClick={() =>
                              setPrintTarget({
                                kind: 'report',
                                report: {
                                  title: `FIXED ASSET CARD — ${a.asset_name}`,
                                  subtitle: `${a.category}${a.serial_number ? ` • SN: ${a.serial_number}` : ''}`,
                                  dateRange: `Purchased ${a.purchase_date}`,
                                  summaryCards: [
                                    {
                                      label: 'Purchase Cost',
                                      value: `${getActiveCurrencySymbol()}${a.purchase_cost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                    },
                                    {
                                      label: 'Accumulated Dep.',
                                      value: `${getActiveCurrencySymbol()}${a.accumulated_depreciation.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                    },
                                    {
                                      label: 'Net Book Value',
                                      value: `${getActiveCurrencySymbol()}${a.current_value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                    },
                                    { label: 'Status', value: a.status || 'ACTIVE' },
                                  ],
                                  columns: [
                                    { key: 'name', label: 'Asset' },
                                    { key: 'category', label: 'Category' },
                                    { key: 'rate', label: 'Dep Rate' },
                                    { key: 'cost', label: `Cost (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                                    { key: 'book', label: `Book Value (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                                  ],
                                  rows: [
                                    {
                                      name: a.asset_name,
                                      category: a.category,
                                      rate: `${a.depreciation_rate}% ${a.depreciation_method}`,
                                      cost: `${getActiveCurrencySymbol()}${a.purchase_cost.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                      book: `${getActiveCurrencySymbol()}${a.current_value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                    },
                                  ],
                                },
                              })
                            }
                            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <RowActionMenu
                            title="Fixed Asset Actions"
                          items={[
                            {
                              id: 'depreciate',
                              label: 'Post Period Depreciation',
                              icon: <TrendingDown className="w-3.5 h-3.5 text-amber-500" />,
                              variant: 'warning',
                              hidden: isDisposed,
                              onClick: async () => {
                                await recordAssetDepreciation({
                                  asset_id: a.asset_id,
                                  dep_date: toLocalYMD(new Date()),
                                });
                                notify(`Recorded depreciation for ${a.asset_name}`);
                              },
                            },
                            {
                              id: 'dispose',
                              label: 'Record Asset Sale / Disposal',
                              icon: <ArrowRightLeft className="w-3.5 h-3.5 text-sky-500" />,
                              hidden: isDisposed,
                              onClick: () => {
                                setDisposeForm({
                                  disposal_amount: a.current_value,
                                  disposed_date: toLocalYMD(new Date()),
                                  bank_account_id: accounts.find((acc) => acc.account_id > 1)?.account_id || 1,
                                  notes: '',
                                });
                                setDisposeAsset(a);
                              },
                            },
                            {
                              id: 'edit-asset',
                              label: 'Edit Asset Details',
                              icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                              dividerBefore: !isDisposed,
                              onClick: () => openEditModal(a),
                            },
                            {
                              id: 'wa-asset',
                              label: 'Share on WhatsApp',
                              icon: <MessageCircle className="w-3.5 h-3.5 text-emerald-500" />,
                              variant: 'success',
                              onClick: () =>
                                openWhatsAppShare({
                                  documentType: 'REPORT',
                                  title: `Fixed Asset — ${a.asset_name}`,
                                  refNumber: a.serial_number || `AST-${a.asset_id}`,
                                  date: a.purchase_date,
                                  amount: a.current_value,
                                  defaultMessage: `Fixed Asset: ${a.asset_name} (${a.category})\nPurchase Cost: ${getActiveCurrencySymbol()}${a.purchase_cost.toLocaleString(getBaseCurrencyMeta().locale)}\nNet Book Value: ${getActiveCurrencySymbol()}${a.current_value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                                }),
                            },
                            {
                              id: 'delete-asset',
                              label: 'Delete Asset',
                              icon: <Trash2 className="w-3.5 h-3.5" />,
                              variant: 'danger',
                              dividerBefore: true,
                              onClick: async () => {
                                if (window.confirm(`Delete asset "${a.asset_name}"?`)) {
                                  await deleteFixedAsset(a.asset_id);
                                }
                              },
                            },
                          ]}
                        />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ADD / EDIT FIXED ASSET MODAL */}
      {isAssetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsAssetModalOpen(false);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">
                {editingAsset ? 'Edit Fixed Asset' : 'Add Fixed Asset'}
              </h3>
              <button onClick={() => setIsAssetModalOpen(false)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveAsset} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Asset Name *</label>
                  <input
                    required
                    value={assetForm.asset_name}
                    onChange={(e) => setAssetForm({ ...assetForm, asset_name: e.target.value })}
                    placeholder="e.g. HP LaserJet Pro Printer"
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Category</label>
                  <ModernSelect
                    value={assetForm.category}
                    onChange={(e) => setAssetForm({ ...assetForm, category: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  >
                    {ASSET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </ModernSelect>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Serial / Tag No.</label>
                  <input
                    value={assetForm.serial_number}
                    onChange={(e) => setAssetForm({ ...assetForm, serial_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Purchase Date</label>
                  <CalendarDatePicker
                    value={assetForm.purchase_date}
                    onChange={(val) => setAssetForm({ ...assetForm, purchase_date: val })}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Purchase Cost ({getActiveCurrencySymbol()}) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="any"
                    value={assetForm.purchase_cost || ''}
                    onChange={(e) => {
                      const v = Number(e.target.value) || 0;
                      setAssetForm({
                        ...assetForm,
                        purchase_cost: v,
                        current_value: editingAsset ? assetForm.current_value : v,
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Depreciation Rate (% p.a.)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={assetForm.depreciation_rate}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, depreciation_rate: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Method</label>
                  <ModernSelect
                    value={assetForm.depreciation_method}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, depreciation_method: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                  >
                    <option value="SLM">Straight Line (SLM)</option>
                    <option value="WDV">Written Down Value (WDV)</option>
                  </ModernSelect>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setIsAssetModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  {editingAsset ? 'Update Asset' : 'Save Fixed Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DISPOSE / SELL ASSET MODAL */}
      {disposeAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDisposeAsset(null);
          }}
        >
          <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-muted/40">
              <h3 className="font-bold text-base">Dispose / Sell — {disposeAsset.asset_name}</h3>
              <button onClick={() => setDisposeAsset(null)} className="text-muted-foreground">
                <XCircle className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmDispose} className="p-6 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Sale Proceeds ({getActiveCurrencySymbol()})</label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="any"
                    value={disposeForm.disposal_amount}
                    onChange={(e) =>
                      setDisposeForm({ ...disposeForm, disposal_amount: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">Disposal Date</label>
                  <CalendarDatePicker
                    value={disposeForm.disposed_date}
                    onChange={(val) => setDisposeForm({ ...disposeForm, disposed_date: val })}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">Deposit Proceeds To</label>
                <ModernSelect
                  value={disposeForm.bank_account_id}
                  onChange={(e) =>
                    setDisposeForm({ ...disposeForm, bank_account_id: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border"
                >
                  {accounts.map((a) => (
                    <option key={a.account_id} value={a.account_id}>
                      {a.account_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setDisposeAsset(null)}
                  className="px-4 py-2 rounded-lg bg-secondary font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-rose-600 text-white font-bold"
                >
                  Confirm Asset Disposal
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
