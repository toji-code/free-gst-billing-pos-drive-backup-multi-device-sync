import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePartyStore } from '../../store/party.store';
import { useUIStore } from '../../store/ui.store';
import { Party } from '../../types/party';
import { PartyStatementItem } from '../../types/reports';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import {
  AlertCircle,
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Building2,
  Edit2,
  ExternalLink,
  FileText,
  Mail,
  MapPin,
  Phone,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  User,
  Users,
  MessageSquare,
  Trash2,
} from 'lucide-react';
import { RowActionMenu } from '../../components/common/RowActionMenu';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import { SmartSearchInput } from '../../components/search/SmartSearchInput';
import { useCompanyStore } from '../../store/company.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { buildGenericReportAttachmentHtml } from '../marketing/whatsapp-doc-pdf';
import { PrintPreviewTarget } from '../../types/print';
import { UniversalPrintPreviewModal } from '../../components/print/UniversalPrintPreviewModal';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { getInitialRouteSnapshot, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { useVirtualInfiniteList } from '../../hooks/useVirtualInfiniteList';
import { useSeamlessPagedQuery } from '../../hooks/useSeamlessPagedQuery';
import { CurrencyIcon } from '../../components/common/CurrencyIcon';
import { toTitleCase } from '../../utils/text-format';
import { TableSkeleton, TopProgressBar, useDeferredLoading } from '../../components/ui/DataLoader';

export const PartiesView: React.FC = () => {
  useActiveCurrencySymbol();
  const { openEditableTransaction, setCurrentRoute } = useUIStore();
  const { activeCompany } = useCompanyStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();
  const {
    parties,
    selectedParty,
    selectParty,
    stats,
    groups,
    filter,
    setFilter,
    balanceFilter,
    setBalanceFilter,
    loadParties,
    loadStats,
    loadGroups,
    openCreateModal,
    openEditModal,
    archiveParty,
    isLoading,
  } = usePartyStore();

  const initialSnap = useMemo(() => getInitialRouteSnapshot('parties'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [activeTab, setActiveTab] = useState<'profile' | 'transactions'>(() =>
    initialSnap?.subTab === 'profile' ? 'profile' : 'transactions'
  );
  const [partyTransactions, setPartyTransactions] = useState<PartyStatementItem[]>([]);
  const [isLoadingTxns, setIsLoadingTxns] = useState(false);
  const [txnError, setTxnError] = useState<string | null>(null);
  const [printTarget, setPrintTarget] = useState<PrintPreviewTarget | null>(null);
  const [visibleCount, setVisibleCount] = useState(100);
  const [visibleTxnCount, setVisibleTxnCount] = useState(100);
  const [searchInput, setSearchInput] = useState(() => String(initialSnapFilters?.search || ''));
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const partyTxnReqSeqRef = useRef(0);
  const partiesListScrollRef = useRef<HTMLDivElement>(null);
  const partyStatementScrollRef = useRef<HTMLDivElement>(null);
  const showDeferredTxnLoader = useDeferredLoading(isLoadingTxns, 120);

  useEffect(() => {
    setVisibleCount(100);
  }, [filter.type, balanceFilter]);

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

  useEffect(() => {
    if (initialSnapFilters) {
      if (typeof initialSnapFilters.search === 'string') setFilter({ search: initialSnapFilters.search });
      if (typeof initialSnapFilters.type === 'number') setFilter({ type: initialSnapFilters.type });
      if (
        initialSnapFilters.balanceFilter === 'all' ||
        initialSnapFilters.balanceFilter === 'receivable' ||
        initialSnapFilters.balanceFilter === 'payable'
      ) {
        setBalanceFilter(initialSnapFilters.balanceFilter);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const savedPartyId = Number(initialSnapFilters?.selectedPartyId || 0);
    if (savedPartyId > 0 && parties.length > 0 && selectedParty?.name_id !== savedPartyId) {
      const found = parties.find((p) => p.name_id === savedPartyId);
      if (found) selectParty(found);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parties]);

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'parties',
    subTab: activeTab,
    filters: {
      search: filter.search || '',
      type: filter.type ?? 0,
      balanceFilter,
      selectedPartyId: selectedParty?.name_id ?? null,
    },
    onRestore: (snap) => {
      if (snap.subTab === 'profile' || snap.subTab === 'transactions') {
        setActiveTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore) {
        if (typeof f.search === 'string') setFilter({ search: f.search });
        if (typeof f.type === 'number') setFilter({ type: f.type });
        if (f.balanceFilter === 'all' || f.balanceFilter === 'receivable' || f.balanceFilter === 'payable') {
          setBalanceFilter(f.balanceFilter);
        }
        const pid = Number(f.selectedPartyId || 0);
        if (pid > 0) {
          const found = parties.find((p) => p.name_id === pid);
          if (found) selectParty(found);
        }
      }
    },
  });

  useOverlayFocusRestore(Boolean(printTarget), captureForOverlay, restoreAfterOverlay, selectedParty?.name_id);

  const filteredAndSortedParties = useMemo(() => {
    let list = [...parties];
    if (balanceFilter === 'receivable') {
      list = list.filter((p) => (p.amount || 0) > 0);
      list.sort((a, b) => (b.amount || 0) - (a.amount || 0));
    } else if (balanceFilter === 'payable') {
      list = list.filter((p) => (p.amount || 0) < 0);
      list.sort((a, b) => Math.abs(b.amount || 0) - Math.abs(a.amount || 0));
    }
    return list;
  }, [parties, balanceFilter]);

  const hasPagedPartiesApi = typeof window !== 'undefined' && typeof window.api?.searchPartiesPaged === 'function';
  const isUnfilteredParties = balanceFilter === 'all' && (!filter.type || filter.type === 0);
  const pagedPartiesQuery = useSeamlessPagedQuery<Party>({
    query: searchInput,
    pageSize: 80,
    debounceMs: 90,
    enabled: hasPagedPartiesApi && isUnfilteredParties,
    cacheScope: 'parties',
    cacheKeyPrefix: 'parties-view',
    getRowKey: (p) => p.name_id || (p as any).id || p.full_name,
    fetcher: async ({ query: q, offset, limit, callerId }) => {
      const res = await window.api.searchPartiesPaged({ query: q, offset, limit, callerId });
      if (res?.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset, superseded: true };
      }
      if (!res?.success) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: offset };
      }
      const mapped = (res.items || []).map((r) => {
        const localHit = parties.find((p) => p.name_id === r.id);
        if (localHit) return localHit;
        return {
          name_id: r.id,
          id: r.id,
          full_name: r.name,
          phone_number: r.phone,
          email: r.email,
          name_gstin_number: r.gstin,
          amount: r.balance,
          name_type: r.type,
        } as unknown as Party;
      });
      return {
        items: mapped,
        totalCount: res.totalCount,
        hasMore: res.hasMore,
        nextOffset: res.nextOffset,
      };
    },
  });

  const displayParties =
    hasPagedPartiesApi && isUnfilteredParties && pagedPartiesQuery.items.length > 0
      ? pagedPartiesQuery.items
      : filteredAndSortedParties;

  const {
    visibleItems: virtualPartySlice,
    totalHeight: partiesTotalHeight,
    offsetY: partiesOffsetY,
    onScroll: onPartiesVirtualScroll,
  } = useVirtualInfiniteList<Party>({
    items: displayParties,
    rowHeight: 68,
    containerRef: partiesListScrollRef,
    overscan: 10,
    resetKey: `${searchInput}:${filter.type || 0}:${balanceFilter}`,
    hasMore: hasPagedPartiesApi && isUnfilteredParties && pagedPartiesQuery.hasMore,
    isLoadingMore: pagedPartiesQuery.isLoadingMore,
    onLoadMore: pagedPartiesQuery.loadNextPage,
  });

  useEffect(() => {
    loadParties();
    loadStats();
    loadGroups();
  }, [loadParties, loadStats, loadGroups]);

  useEffect(() => {
    const fetchStatement = () => {
      const reqSeq = ++partyTxnReqSeqRef.current;
      if (selectedParty && selectedParty.name_id && window.api) {
        setVisibleTxnCount(100);
        setIsLoadingTxns(true);
        setTxnError(null);
        window.api
          .getPartyStatement({ partyId: selectedParty.name_id })
          .then((res: any) => {
            if (reqSeq !== partyTxnReqSeqRef.current) return;
            if (res?.superseded) return;
            if (res.success && res.data) {
              setPartyTransactions(res.data.transactions || []);
            } else {
              setPartyTransactions([]);
              setTxnError(res.error || 'Failed to load party ledger.');
            }
            setIsLoadingTxns(false);
          })
          .catch((err: any) => {
            if (reqSeq !== partyTxnReqSeqRef.current) return;
            setPartyTransactions([]);
            setTxnError(err?.message || 'Failed to load party ledger.');
            setIsLoadingTxns(false);
          });
      } else {
        setPartyTransactions([]);
        setTxnError(null);
        setIsLoadingTxns(false);
      }
    };

    fetchStatement();
    const handleRefresh = () => {
      loadParties();
      fetchStatement();
    };
    window.addEventListener('bgs:data-changed', handleRefresh);
    return () => {
      partyTxnReqSeqRef.current++;
      window.removeEventListener('bgs:data-changed', handleRefresh);
    };
  }, [selectedParty, loadParties]);

  const partyRowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const handlePartySearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (displayParties.length === 0) return;
    const currentIdx = displayParties.findIndex((p) => p.name_id === selectedParty?.name_id);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % displayParties.length;
      selectParty(displayParties[nextIdx]);
      partyRowRefs.current[nextIdx]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx =
        currentIdx <= 0 ? displayParties.length - 1 : currentIdx - 1;
      selectParty(displayParties[prevIdx]);
      partyRowRefs.current[prevIdx]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = currentIdx >= 0 ? displayParties[currentIdx] : displayParties[0];
      if (target) selectParty(target);
    }
  };

  const handleOpenLedgerTransaction = (tx: PartyStatementItem) => {
    if (!tx.txn_id) return;
    openEditableTransaction(tx.txn_id, tx.txn_type || 1);
  };

  const handleArchive = async (party: Party) => {
    if (confirm(`Are you sure you want to archive "${party.full_name}"?`)) {
      if (party.name_id) {
        await archiveParty(party.name_id);
      }
    }
  };

  const getGroupTitle = (groupId?: number) => {
    const found = groups.find((g) => g.group_id === groupId);
    return found ? found.group_name : 'General';
  };

  const openPartyStatementPrint = (party: Party, txns: PartyStatementItem[]) => {
    setPrintTarget({
      kind: 'report',
      report: {
        title: `PARTY LEDGER STATEMENT — ${party.full_name}`,
        subtitle: `${party.name_state || ''} ${party.phone_number ? `• Ph: ${party.phone_number}` : ''} ${party.name_gstin_number ? `• GSTIN: ${party.name_gstin_number}` : ''}`.trim(),
        summaryCards: [
          { label: 'Total Entries', value: `${txns.length}` },
          {
            label: 'Closing Balance',
            value: `${getActiveCurrencySymbol()}${Math.abs(party.amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ${(party.amount || 0) >= 0 ? 'Rec.' : 'Pay.'}`,
          },
        ],
        columns: [
          { key: 'date', label: 'Date', isMono: true },
          { key: 'ref', label: 'Ref No', isMono: true },
          { key: 'type', label: 'Type' },
          { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
          { key: 'balance', label: `Running Bal (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
        ],
        rows: txns.map((tx) => ({
          date: tx.date,
          ref: tx.voucher_number || '—',
          type: tx.voucher_type || String(tx.txn_type || ''),
          debit: tx.debit > 0 ? `${getActiveCurrencySymbol()}${tx.debit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
          credit: tx.credit > 0 ? `${getActiveCurrencySymbol()}${tx.credit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
          balance: `${getActiveCurrencySymbol()}${tx.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
        })),
      },
    });
  };

  const sharePartyViaWhatsApp = async (party: Party, mode: 'REMINDER' | 'STATEMENT') => {
    const bal = Number(party.amount || 0);
    const absBal = Math.abs(bal);
    const compName = activeCompany?.name || 'Our Business';
    const isRec = bal >= 0;
    let txns = selectedParty?.name_id === party.name_id ? partyTransactions : [];
    if (txns.length === 0 && party.name_id && window.api?.getPartyStatement) {
      try {
        const res = await window.api.getPartyStatement({ partyId: party.name_id });
        if (res.success && res.data) txns = res.data.transactions || [];
      } catch {
        txns = [];
      }
    }
    openWhatsAppShare({
      documentType: mode === 'REMINDER' ? 'PARTY_REMINDER' : 'PARTY_STATEMENT',
      title:
        mode === 'REMINDER'
          ? `WhatsApp Balance Reminder — ${party.full_name}`
          : `Share Party Statement — ${party.full_name}`,
      refNumber: `${party.full_name.replace(/\s+/g, '_')}_Statement`,
      amount: absBal,
      balanceDue: isRec ? absBal : 0,
      defaultPartyId: party.name_id,
      defaultPartyName: party.full_name,
      defaultPhone: party.phone_number || '',
      defaultMessage:
        mode === 'REMINDER'
          ? `Dear ${party.full_name},\n\nFriendly payment reminder from ${compName}.\nYour current outstanding balance is ${getActiveCurrencySymbol()}${absBal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}.\n\nPlease find your ledger statement attached. Thank you!`
          : `Hello ${party.full_name},\n\nPlease find attached your Party Ledger Statement from ${compName}.\nClosing Balance: ${getActiveCurrencySymbol()}${absBal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ${isRec ? '(Receivable)' : '(Payable)'}.\n\nThank you for your association!`,
      pdfHtmlBuilder: () =>
        buildGenericReportAttachmentHtml({
          title: `PARTY LEDGER STATEMENT — ${party.full_name}`,
          subtitle: `Entries: ${txns.length} | Closing Balance: ${getActiveCurrencySymbol()}${absBal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ${isRec ? '(Receivable)' : '(Payable)'}`,
          companyName: compName,
          companyPhone: (activeCompany as any)?.phone || '',
          companyGstin: (activeCompany as any)?.gstin || '',
          columns: [
            { key: 'date', label: 'Date' },
            { key: 'ref', label: 'Ref No' },
            { key: 'type', label: 'Type' },
            { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right' },
            { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right' },
            { key: 'balance', label: `Running Bal (${getActiveCurrencySymbol()})`, align: 'right' },
          ],
          rows: txns.map((tx) => ({
            date: tx.date,
            ref: tx.voucher_number || '—',
            type: tx.voucher_type || String(tx.txn_type || ''),
            debit: tx.debit > 0 ? `${getActiveCurrencySymbol()}${tx.debit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
            credit: tx.credit > 0 ? `${getActiveCurrencySymbol()}${tx.credit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
            balance: `${getActiveCurrencySymbol()}${tx.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
          })),
        }),
      pdfFileName: `Statement_${party.full_name.replace(/\s+/g, '_')}`,
      includeUpiQrOption: isRec && absBal > 0,
      upiAmount: isRec ? absBal : 0,
    });
  };

  return (
    <div className="min-h-full w-full flex flex-col space-y-4 min-w-0">
      {/* Compact Header & KPI Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-foreground leading-tight">Parties &amp; Contacts</h1>
              <Badge variant="outline" className="font-mono text-[11px] tabular-nums">
                {stats?.totalParties ?? 0} parties
              </Badge>
            </div>
            <p className="text-xs text-slate-500 dark:text-muted-foreground mt-0.5 truncate">
              Customers, suppliers, ledger balances &amp; GSTIN directory
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Total To Receive */}
          <div className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-xs tabular-nums">
            <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-muted-foreground hidden sm:inline">To Receive:</span>
            <span className="font-bold font-mono text-emerald-600 dark:text-emerald-400">
              {getActiveCurrencySymbol()}{(stats?.totalToReceive ?? 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </span>
          </div>

          {/* Total To Pay */}
          <div className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs tabular-nums">
            <ArrowUpRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="text-muted-foreground hidden sm:inline">To Pay:</span>
            <span className="font-bold font-mono text-amber-600 dark:text-amber-400">
              {getActiveCurrencySymbol()}{(stats?.totalToPay ?? 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
            </span>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              useUIStore.getState().openPageAnalytics({
                module: 'PARTIES',
                title: 'Parties & Ledger Analytics',
                sourceRoute: 'parties',
                sourceLabel: 'Parties',
              })
            }
            className="h-9 rounded-lg px-3 text-xs font-medium gap-1.5"
            title="Open Parties Ledger Analytics"
          >
            <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
            <span>Analytics</span>
          </Button>

          <Button size="sm" onClick={openCreateModal} className="h-9 rounded-lg px-4 font-semibold gap-1.5">
            <Plus className="w-4 h-4" />
            Add Party
          </Button>
        </div>
      </div>

      {/* Main Split-Pane Container */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-w-0 items-start">
        {/* Left Master List */}
        <div className="w-full lg:w-[290px] xl:w-[320px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden shrink-0 lg:sticky lg:top-0 lg:h-[calc(100vh-14.5rem)]">
          {/* Search & Filter Bar */}
          <div className="p-3 border-b border-border space-y-2">
            <SmartSearchInput
              placeholder="Search name, phone, address, place, GSTIN..."
              value={searchInput}
              onChange={(v) => handleSearchChange(v)}
              onKeyDown={handlePartySearchKeyDown}
              inputClassName="h-8 text-xs rounded-md bg-secondary border-border"
            />

            {/* Type Filter Tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 bg-secondary rounded-md text-[11px] font-medium text-center">
              <button
                type="button"
                onClick={() => setFilter({ type: 0 })}
                className={`py-1 rounded ${filter.type === 0
                  ? 'bg-card text-foreground font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setFilter({ type: 1 })}
                className={`py-1 rounded ${filter.type === 1
                  ? 'bg-card text-foreground font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                Customers
              </button>
              <button
                type="button"
                onClick={() => setFilter({ type: 2 })}
                className={`py-1 rounded ${filter.type === 2
                  ? 'bg-card text-foreground font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                Suppliers
              </button>
            </div>
          </div>

          {/* Active Balance Filter Pill (Point 23) */}
          {balanceFilter !== 'all' && (
            <div className="flex items-center justify-between px-3 py-1.5 bg-blue-500/10 border-b border-blue-500/20 text-xs shrink-0">
              <span className="font-semibold text-blue-500 text-[11px]">
                {balanceFilter === 'receivable' ? 'Receivables Only (Amount > 0)' : 'Payables Only (Amount < 0)'}
              </span>
              <button
                type="button"
                onClick={() => setBalanceFilter('all')}
                className="text-slate-400 hover:text-white text-[10px] px-1.5 py-0.5 rounded bg-slate-800 transition-colors"
                title="Reset balance filter"
              >
                Clear ✕
              </button>
            </div>
          )}

          {/* Parties Scroll List (virtualized infinite scroll) */}
          <div
            ref={partiesListScrollRef}
            data-scroll-key="parties-master-list"
            onScroll={onPartiesVirtualScroll}
            className="flex-1 min-h-0 max-h-[70vh] lg:max-h-none overflow-y-auto relative"
          >
            {(isLoading || pagedPartiesQuery.isInitialLoading) && displayParties.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">Loading parties...</div>
            ) : displayParties.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <Users className="w-8 h-8 text-muted-foreground/40 mx-auto" />
                <p className="text-xs text-muted-foreground">No parties found</p>
                {balanceFilter !== 'all' ? (
                  <Button size="sm" variant="outline" onClick={() => setBalanceFilter('all')}>
                    Clear Filter
                  </Button>
                ) : (
                  <Button size="sm" variant="outline" onClick={openCreateModal}>
                    + Add First Party
                  </Button>
                )}
              </div>
            ) : (
              <div style={{ height: `${partiesTotalHeight}px`, position: 'relative' }}>
                <div
                  style={{
                    transform: `translateY(${partiesOffsetY}px)`,
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                  }}
                  className="divide-y divide-border/50"
                >
                {virtualPartySlice.map(({ item: party, index: pIdx }) => {
                  const isSelected = selectedParty?.name_id === party.name_id;
                  const isReceivable = party.amount > 0;
                  const isPayable = party.amount < 0;

                  return (
                    <div
                      key={party.name_id}
                      style={{ height: '68px' }}
                      ref={(el) => {
                        partyRowRefs.current[pIdx] = el;
                      }}
                      onClick={() => selectParty(party)}
                      className={`px-3.5 cursor-pointer transition-colors flex items-center justify-between gap-2 overflow-hidden ${isSelected
                        ? 'bg-blue-50/50 dark:bg-blue-950/30 border-l-2 border-l-blue-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border-l-2 border-l-transparent'
                        }`}
                    >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="font-semibold text-sm text-foreground truncate">
                          {toTitleCase(party.full_name)}
                        </span>
                        {party.name_type === 1 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-blue-500/10 text-blue-400 font-medium shrink-0">
                            Cust
                          </span>
                        )}
                        {party.name_type === 2 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-500/10 text-purple-400 font-medium shrink-0">
                            Supp
                          </span>
                        )}
                        {party.name_type === 3 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-400 font-medium shrink-0">
                            Both
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {party.phone_number || party.name_state || 'No phone'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        {isReceivable && (
                          <span className="text-xs font-semibold text-amber-500 block">
                            {getActiveCurrencySymbol()}{party.amount.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                          </span>
                        )}
                        {isPayable && (
                          <span className="text-xs font-semibold text-emerald-500 block">
                            {getActiveCurrencySymbol()}{Math.abs(party.amount).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                          </span>
                        )}
                        {!isReceivable && !isPayable && (
                          <span className="text-xs text-muted-foreground font-medium block">
                            Settled
                          </span>
                        )}
                        <span className="text-[10px] text-muted-foreground/70 block">
                          {isReceivable ? 'To Receive' : isPayable ? 'To Pay' : `${getActiveCurrencySymbol()}0.00`}
                        </span>
                      </div>

                      <button
                        type="button"
                        title="Print Statement"
                        aria-label="Print Statement"
                        onClick={async (e) => {
                          e.stopPropagation();
                          selectParty(party);
                          if (party.name_id && window.api?.getPartyStatement) {
                            const res = await window.api.getPartyStatement({ partyId: party.name_id });
                            if (res.success && res.data) {
                              openPartyStatementPrint(party, res.data.transactions || []);
                            }
                          }
                        }}
                        className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>

                      <RowActionMenu
                        title="Party Actions"
                        buttonClassName="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/80 transition-colors"
                        items={[
                          {
                            id: 'edit-party',
                            label: 'Edit Party',
                            icon: <Edit2 className="w-3.5 h-3.5 text-indigo-500" />,
                            onClick: () => openEditModal(party),
                          },
                          {
                            id: 'view-stmt',
                            label: 'View Party Statement',
                            icon: <FileText className="w-3.5 h-3.5 text-sky-500" />,
                            onClick: () => {
                              selectParty(party);
                              setActiveTab('transactions');
                            },
                          },
                          {
                            id: 'wa-reminder',
                            label: 'Send Balance Reminder',
                            icon: <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />,
                            variant: 'success',
                            hidden: !(isReceivable && party.amount > 0),
                            onClick: () => void sharePartyViaWhatsApp(party, 'REMINDER'),
                          },
                          {
                            id: 'wa-stmt',
                            label: 'Share Statement (WhatsApp)',
                            icon: <MessageSquare className="w-3.5 h-3.5 text-emerald-500" />,
                            variant: 'success',
                            onClick: () => void sharePartyViaWhatsApp(party, 'STATEMENT'),
                          },
                          {
                            id: 'rec-pay',
                            label: party.name_type === 2 || isPayable ? 'Record Payment-Out' : 'Record Payment-In',
                            icon: <CurrencyIcon className="w-3.5 h-3.5 text-primary" />,
                            onClick: () => {
                              selectParty(party);
                              setCurrentRoute(
                                party.name_type === 2 || isPayable ? 'purchase-payment-out' : 'sales-payment-in'
                              );
                            },
                          },
                          {
                            id: 'del-party',
                            label: 'Delete / Archive Party',
                            icon: <Trash2 className="w-3.5 h-3.5" />,
                            variant: 'danger',
                            dividerBefore: true,
                            onClick: () => void handleArchive(party),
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
            {pagedPartiesQuery.isLoadingMore && (
              <div className="py-2 text-center text-[11px] text-primary font-medium border-t border-border/50 bg-secondary/20">
                Loading more parties...
              </div>
            )}
          </div>
          {displayParties.length > 0 && (
            <div className="shrink-0 px-3 py-1.5 border-t border-border/70 bg-secondary/30 flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
              <span>
                Showing {displayParties.length.toLocaleString()} of{' '}
                {(hasPagedPartiesApi && isUnfilteredParties && pagedPartiesQuery.totalCount > 0
                  ? pagedPartiesQuery.totalCount
                  : displayParties.length
                ).toLocaleString()}
              </span>
              {hasPagedPartiesApi && isUnfilteredParties && pagedPartiesQuery.hasMore ? (
                <span className="text-primary">Scroll for more</span>
              ) : (
                <span>All loaded</span>
              )}
            </div>
          )}
        </div>

        {/* Right Details Pane */}
        <div className="flex-1 flex flex-col min-w-0 w-full space-y-4">
          {selectedParty ? (
            <div className="flex flex-col space-y-4 min-w-0">
              {/* Top Party Details + Inline Profile & Addresses */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-lg font-bold text-foreground truncate">
                        {toTitleCase(selectedParty.full_name)}
                      </h2>
                      <Badge variant={selectedParty.gst_type === 'Regular' ? 'default' : 'outline'} className="text-[10px] py-0 h-5">
                        {selectedParty.gst_type}
                      </Badge>
                      <Badge variant="outline" className="text-[10px] py-0 h-5 text-muted-foreground">
                        {getGroupTitle(selectedParty.party_group_id)}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground mt-1">
                      {selectedParty.phone_number && (
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-primary" />
                          {selectedParty.phone_number}
                        </span>
                      )}
                      {selectedParty.email && (
                        <span className="flex items-center gap-1">
                          <Mail className="w-3 h-3 text-primary" />
                          {selectedParty.email}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-primary" />
                        {selectedParty.name_state}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab(activeTab === 'profile' ? 'transactions' : 'profile')}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-colors flex items-center gap-1.5 ${
                        activeTab === 'profile'
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-secondary/60 text-foreground border-border hover:bg-secondary'
                      }`}
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>{activeTab === 'profile' ? 'Hide Profile' : 'Profile & Address'}</span>
                    </button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setPrintTarget({
                          kind: 'report',
                          report: {
                            title: `PARTY LEDGER STATEMENT — ${selectedParty.full_name}`,
                            subtitle: `${selectedParty.name_state || ''} ${selectedParty.phone_number ? `• Ph: ${selectedParty.phone_number}` : ''} ${selectedParty.name_gstin_number ? `• GSTIN: ${selectedParty.name_gstin_number}` : ''}`.trim(),
                            summaryCards: [
                              { label: 'Total Entries', value: `${partyTransactions.length}` },
                              {
                                label: 'Closing Balance',
                                value: `${getActiveCurrencySymbol()}${Math.abs(selectedParty.amount || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ${(selectedParty.amount || 0) >= 0 ? 'Rec.' : 'Pay.'}`,
                              },
                            ],
                            columns: [
                              { key: 'date', label: 'Date', isMono: true },
                              { key: 'ref', label: 'Ref No', isMono: true },
                              { key: 'type', label: 'Type' },
                              { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                              { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                              { key: 'balance', label: `Running Bal (${getActiveCurrencySymbol()})`, align: 'right', isCurrency: true },
                            ],
                            rows: partyTransactions.map((tx) => ({
                              date: tx.date,
                              ref: tx.voucher_number || '—',
                              type: tx.voucher_type || String(tx.txn_type || ''),
                              debit: tx.debit > 0 ? `${getActiveCurrencySymbol()}${tx.debit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
                              credit: tx.credit > 0 ? `${getActiveCurrencySymbol()}${tx.credit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
                              balance: `${getActiveCurrencySymbol()}${tx.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                            })),
                          },
                        })
                      }
                      className="h-7 px-2.5 text-[11px] gap-1"
                    >
                      <Printer className="w-3 h-3" />
                      Statement
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const bal = Number(selectedParty.amount || 0);
                        const absBal = Math.abs(bal);
                        const compName = activeCompany?.name || 'Our Business';
                        const isRec = bal >= 0;
                        openWhatsAppShare({
                          documentType: absBal > 0 && isRec ? 'PARTY_REMINDER' : 'PARTY_STATEMENT',
                          title:
                            absBal > 0 && isRec
                              ? `WhatsApp Balance Reminder — ${selectedParty.full_name}`
                              : `Share Party Statement — ${selectedParty.full_name}`,
                          refNumber: `${selectedParty.full_name.replace(/\s+/g, '_')}_Statement`,
                          amount: absBal,
                          balanceDue: isRec ? absBal : 0,
                          defaultPartyId: selectedParty.name_id,
                          defaultPartyName: selectedParty.full_name,
                          defaultPhone: selectedParty.phone_number || '',
                          defaultMessage:
                            absBal > 0 && isRec
                              ? `Dear ${selectedParty.full_name},\n\nFriendly payment reminder from ${compName}.\nYour current outstanding balance is ${getActiveCurrencySymbol()}${absBal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}.\n\nPlease find your ledger statement attached. Thank you!`
                              : `Hello ${selectedParty.full_name},\n\nPlease find attached your Party Ledger Statement from ${compName}.\nClosing Balance: ${getActiveCurrencySymbol()}${absBal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ${isRec ? '(Receivable)' : '(Payable)'}.\n\nThank you for your association!`,
                          pdfHtmlBuilder: () =>
                            buildGenericReportAttachmentHtml({
                              title: `PARTY LEDGER STATEMENT — ${selectedParty.full_name}`,
                              subtitle: `Entries: ${partyTransactions.length} | Closing Balance: ${getActiveCurrencySymbol()}${absBal.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })} ${isRec ? '(Receivable)' : '(Payable)'}`,
                              companyName: compName,
                              companyPhone: (activeCompany as any)?.phone || '',
                              companyGstin: (activeCompany as any)?.gstin || '',
                              columns: [
                                { key: 'date', label: 'Date' },
                                { key: 'ref', label: 'Ref No' },
                                { key: 'type', label: 'Type' },
                                { key: 'debit', label: `Debit (${getActiveCurrencySymbol()})`, align: 'right' },
                                { key: 'credit', label: `Credit (${getActiveCurrencySymbol()})`, align: 'right' },
                                { key: 'balance', label: `Running Bal (${getActiveCurrencySymbol()})`, align: 'right' },
                              ],
                              rows: partyTransactions.map((tx) => ({
                                date: tx.date,
                                ref: tx.voucher_number || '—',
                                type: tx.voucher_type || String(tx.txn_type || ''),
                                debit: tx.debit > 0 ? `${getActiveCurrencySymbol()}${tx.debit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
                                credit: tx.credit > 0 ? `${getActiveCurrencySymbol()}${tx.credit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '—',
                                balance: `${getActiveCurrencySymbol()}${tx.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}`,
                              })),
                            }),
                          pdfFileName: `Statement_${selectedParty.full_name.replace(/\s+/g, '_')}`,
                          includeUpiQrOption: isRec && absBal > 0,
                          upiAmount: isRec ? absBal : 0,
                        });
                      }}
                      className="h-7 px-2.5 text-[11px] gap-1 text-emerald-600 border-emerald-500/40 hover:bg-emerald-500/10"
                      title="Send Statement or Payment Reminder on WhatsApp"
                    >
                      <MessageSquare className="w-3 h-3" />
                      WhatsApp
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(selectedParty)}
                      className="h-7 px-2.5 text-[11px] gap-1"
                    >
                      <Edit2 className="w-3 h-3" />
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleArchive(selectedParty)}
                      className="h-7 px-2 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10"
                      title="Archive Party"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Compact KPI Strip: Balance | GSTIN | Credit Limit */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[10px] text-muted-foreground block">Net Current Balance</span>
                      <span
                        className={`text-sm font-bold font-mono ${
                          selectedParty.amount > 0
                            ? 'text-amber-500'
                            : selectedParty.amount < 0
                              ? 'text-emerald-500'
                              : 'text-foreground'
                        }`}
                      >
                        {getActiveCurrencySymbol()}{Math.abs(selectedParty.amount).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <span className="text-[10px] text-muted-foreground text-right">
                      {selectedParty.amount > 0
                        ? 'Receivable'
                        : selectedParty.amount < 0
                          ? 'Payable'
                          : 'Settled'}
                    </span>
                  </div>

                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] text-muted-foreground block">GSTIN & Status</span>
                      <span className="text-xs font-mono font-semibold text-foreground truncate block">
                        {selectedParty.name_gstin_number || 'Unregistered'}
                      </span>
                    </div>
                    <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                  </div>

                  <div className="px-3 py-2 rounded-lg bg-secondary/40 border border-border">
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                      <span>Credit Limit</span>
                      <span className="font-mono">
                        {selectedParty.credit_limit_enabled ? `Max ${getActiveCurrencySymbol()}${selectedParty.credit_limit.toLocaleString(getBaseCurrencyMeta().locale)}` : 'Disabled'}
                      </span>
                    </div>
                    {selectedParty.credit_limit_enabled ? (
                      <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden mt-1.5">
                        <div
                          className="bg-primary h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              (Math.max(0, selectedParty.amount) / (selectedParty.credit_limit || 1)) * 100
                            )}%`,
                          }}
                        />
                      </div>
                    ) : (
                      <span className="text-[11px] font-semibold text-muted-foreground block mt-0.5">
                        No restrictions
                      </span>
                    )}
                  </div>
                </div>

                {/* Addresses Inline Section ABOVE the Line */}
                {(activeTab === 'profile' || selectedParty.address || selectedParty.name_shipping_address) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1 text-[11px]">
                    <div className="px-3 py-1.5 rounded-lg bg-secondary/25 border border-border/70 flex items-start gap-2">
                      <Building2 className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground">Billing Address: </span>
                        <span className="text-muted-foreground">
                          {selectedParty.address || 'Not provided'}
                          {selectedParty.pincode ? ` (PIN: ${selectedParty.pincode})` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-secondary/25 border border-border/70 flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground">Shipping Address: </span>
                        <span className="text-muted-foreground">
                          {selectedParty.name_shipping_address || selectedParty.address || 'Same as billing'}
                          {selectedParty.name_shipping_pincode ? ` (PIN: ${selectedParty.name_shipping_pincode})` : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Dedicated Transaction Ledger Card */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40">
                  <div className="flex items-center gap-2 text-xs font-bold text-primary">
                    <FileText className="w-4 h-4" />
                    <span>Transaction Ledger</span>
                    <Badge variant="outline" className="text-[10px] font-mono tabular-nums">
                      {partyTransactions.length} entries
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    Click any row to open editable bill / voucher
                  </span>
                </div>

                <TopProgressBar active={showDeferredTxnLoader} />
                <div className="min-w-0">
                  {isLoadingTxns && showDeferredTxnLoader && partyTransactions.length === 0 ? (
                    <TableSkeleton rows={8} cols={7} label="Loading transaction history..." />
                  ) : isLoadingTxns && partyTransactions.length === 0 ? (
                    <div className="h-[220px]" />
                  ) : txnError ? (
                    <div className="m-4 p-6 text-center border border-rose-500/30 bg-rose-500/5 rounded-xl space-y-2">
                      <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                      <h3 className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                        Unable to Load Transaction Ledger
                      </h3>
                      <p className="text-xs text-muted-foreground max-w-sm mx-auto">{txnError}</p>
                    </div>
                  ) : partyTransactions.length === 0 ? (
                    <div className="m-4 p-8 text-center border border-dashed border-border rounded-xl space-y-2">
                      <FileText className="w-8 h-8 text-muted-foreground/40 mx-auto" />
                      <h3 className="text-xs font-semibold text-foreground">No Transactions Yet</h3>
                      <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                        Invoices, payments, and credit notes for {toTitleCase(selectedParty.full_name)} will automatically appear in this chronological ledger.
                      </p>
                    </div>
                  ) : (
                    <div ref={partyStatementScrollRef} className="overflow-x-auto max-h-[60vh] overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-muted-foreground uppercase text-[10.5px] font-semibold tracking-wider border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="py-2.5 px-3 whitespace-nowrap">Date</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Type</th>
                            <th className="py-2.5 px-3 font-mono whitespace-nowrap">Ref #</th>
                            <th className="py-2.5 px-3">Description</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">Debit ({getActiveCurrencySymbol()})</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">Credit ({getActiveCurrencySymbol()})</th>
                            <th className="py-2.5 px-3 text-right font-mono whitespace-nowrap">Balance ({getActiveCurrencySymbol()})</th>
                          </tr>
                        </thead>
                        <VirtualTableBody
                          items={partyTransactions}
                          rowHeight={42}
                          colCount={7}
                          containerRef={partyStatementScrollRef}
                          resetKey={selectedParty?.name_id || 0}
                          className="divide-y divide-slate-100 dark:divide-slate-800/70"
                          renderRow={(tx, idx) => {
                            const isClickable = !!tx.txn_id;
                            const cleanDesc = tx.description
                              ? toTitleCase(tx.description.replace(/^(Customer|Supplier|Party)\s*:\s*/i, ''))
                              : '—';
                            return (
                              <tr
                                key={tx.txn_id ? `${tx.txn_id}-${idx}` : idx}
                                data-row-id={tx.txn_id || undefined}
                                onClick={() => isClickable && handleOpenLedgerTransaction(tx)}
                                className={`transition-colors ${isClickable
                                  ? 'hover:bg-primary/5 cursor-pointer group'
                                  : 'hover:bg-secondary/30'
                                  }`}
                                title={isClickable ? 'Click to open full bill or voucher' : undefined}
                              >
                                <td className="py-2.5 px-3 font-mono text-muted-foreground whitespace-nowrap tabular-nums">{tx.date}</td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <Badge variant="outline" className="rounded-md px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap">
                                    {tx.voucher_type}
                                  </Badge>
                                </td>
                                <td className="py-2.5 px-3 font-mono font-semibold text-foreground whitespace-nowrap">
                                  <span className={isClickable ? 'inline-flex items-center gap-1 group-hover:text-primary transition-colors' : ''}>
                                    <span>{tx.voucher_number || '-'}</span>
                                    {isClickable && <ExternalLink className="w-3 h-3 opacity-50 group-hover:opacity-100 text-primary shrink-0" />}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-muted-foreground truncate max-w-[220px]" title={tx.description || undefined}>
                                  {cleanDesc}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap tabular-nums">
                                  {tx.debit > 0 ? `${getActiveCurrencySymbol()}${tx.debit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '-'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                                  {tx.credit > 0 ? `${getActiveCurrencySymbol()}${tx.credit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}` : '-'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                                  {getActiveCurrencySymbol()}{tx.running_balance.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                                </td>
                              </tr>
                            );
                          }}
                        />
                      </table>
                      {partyTransactions.length > 0 && (
                        <div className="px-4 py-1.5 text-center text-[10.5px] text-muted-foreground/80 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                          All {partyTransactions.length.toLocaleString()} entries virtualized — scroll smoothly
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Users className="w-12 h-12 text-muted-foreground/30" />
              <h3 className="text-sm font-semibold text-foreground">Select a Party</h3>
              <p className="text-xs text-muted-foreground max-w-xs">
                Choose a party from the left sidebar to inspect their profile, balances, credit terms, and transaction ledger.
              </p>
            </div>
          )}
        </div>
      </div>

      <UniversalPrintPreviewModal
        target={printTarget}
        isOpen={Boolean(printTarget)}
        onClose={() => setPrintTarget(null)}
      />
    </div>
  );
};
