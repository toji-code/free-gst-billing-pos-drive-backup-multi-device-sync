import { create } from 'zustand';
import {
  BalanceSheetReport,
  CashFlowStatement,
  EInvoicePayload,
  EWayBillPayload,
  GSTR1Report,
  GSTR2Report,
  GSTR3BSummary,
  ProfitAndLossReport,
  REPORT_CATALOG,
  ReportCategory,
  ReportQueryResult,
  ReportType,
} from '../types/reports';
import { toLocalYMD } from '../utils/date';

export type { ReportCategory, ReportType };

export type DatePreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'half_year'
  | 'this_year'
  | 'this_fy'
  | 'all_time'
  | 'custom';

export function getDateRangeFromPreset(
  preset: DatePreset,
  fyStartMonth: number = 4,
  fyStartDay: number = 1
): {
  startDate: string;
  endDate: string;
  isAllTime?: boolean;
} {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const safeFyStartZero = Math.min(11, Math.max(0, (Number(fyStartMonth) || 4) - 1));
  const rawDay = Math.max(1, Math.min(31, Number(fyStartDay) || 1));
  const clampFyDay = (yr: number) => Math.min(rawDay, new Date(yr, safeFyStartZero + 1, 0).getDate());

  switch (preset) {
    case 'today': {
      const t = toLocalYMD(now);
      return { startDate: t, endDate: t };
    }
    case 'this_week': {
      const dow = now.getDay();
      const diffToMon = dow === 0 ? -6 : 1 - dow;
      const mon = new Date(year, month, now.getDate() + diffToMon);
      const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
      return { startDate: toLocalYMD(mon), endDate: toLocalYMD(sun) };
    }
    case 'this_month': {
      return {
        startDate: toLocalYMD(new Date(year, month, 1)),
        endDate: toLocalYMD(new Date(year, month + 1, 0)),
      };
    }
    case 'last_month': {
      return {
        startDate: toLocalYMD(new Date(year, month - 1, 1)),
        endDate: toLocalYMD(new Date(year, month, 0)),
      };
    }
    case 'this_quarter': {
      const qStartMonth = Math.floor(month / 3) * 3;
      return {
        startDate: toLocalYMD(new Date(year, qStartMonth, 1)),
        endDate: toLocalYMD(new Date(year, qStartMonth + 3, 0)),
      };
    }
    case 'half_year': {
      return {
        startDate: toLocalYMD(new Date(year, month - 5, 1)),
        endDate: toLocalYMD(new Date(year, month + 1, 0)),
      };
    }
    case 'this_year': {
      return { startDate: `${year}-01-01`, endDate: `${year}-12-31` };
    }
    case 'this_fy': {
      const todayDay = now.getDate();
      const thisYrDay = clampFyDay(year);
      const fyStart = month > safeFyStartZero || (month === safeFyStartZero && todayDay >= thisYrDay) ? year : year - 1;
      const startObj = new Date(fyStart, safeFyStartZero, clampFyDay(fyStart));
      const nextStartObj = new Date(fyStart + 1, safeFyStartZero, clampFyDay(fyStart + 1));
      const endObj = new Date(nextStartObj.getFullYear(), nextStartObj.getMonth(), nextStartObj.getDate() - 1);
      return {
        startDate: toLocalYMD(startObj),
        endDate: toLocalYMD(endObj),
      };
    }
    case 'all_time': {
      return { startDate: '1970-01-01', endDate: toLocalYMD(now), isAllTime: true };
    }
    case 'custom':
    default: {
      return {
        startDate: toLocalYMD(new Date(year, month, 1)),
        endDate: toLocalYMD(now),
      };
    }
  }
}

interface ReportsState {
  category: ReportCategory;
  report: ReportType;
  preset: DatePreset;
  startDate: string;
  endDate: string;
  isAllTime: boolean;

  // Context Entity & Filter Controls
  selectedPartyId?: number;
  selectedItemId?: number;
  selectedBankAccountId?: number;
  selectedStoreId?: number;
  selectedTxnId?: number;
  voucherTypeFilter: string;
  paymentModeFilter: string;
  statusFilter: string;
  fyStartMonth: number;
  fyStartDay: number;

  loading: boolean;
  error?: string;

  // Unified Report Query Result
  activeResult: ReportQueryResult | null;

  // Custom Structured Reports
  pnl: ProfitAndLossReport | null;
  balanceSheet: BalanceSheetReport | null;
  cashFlow: CashFlowStatement | null;
  gstr1: GSTR1Report | null;
  gstr2: GSTR2Report | null;
  gstr3b: GSTR3BSummary | null;
  ewayPayload: EWayBillPayload | null;
  einvoicePayload: EInvoicePayload | null;

  // Actions
  setCategory: (cat: ReportCategory) => void;
  setReport: (rep: ReportType) => void;
  setDatePreset: (preset: DatePreset) => void;
  setDateRange: (start: string, end: string) => void;
  setFyStartMonth: (month: number, day?: number) => void;
  setSelectedPartyId: (id?: number) => void;
  setSelectedItemId: (id?: number) => void;
  setSelectedBankAccountId: (id?: number) => void;
  setSelectedStoreId: (id?: number) => void;
  setSelectedTxnId: (id?: number) => void;
  setVoucherTypeFilter: (val: string) => void;
  setPaymentModeFilter: (val: string) => void;
  setStatusFilter: (val: string) => void;
  loadActiveReport: () => Promise<void>;
  generateEWayBill: (txnId: number) => Promise<void>;
  generateEInvoice: (txnId: number) => Promise<void>;
}

const VALID_REPORT_PRESETS: ReadonlySet<string> = new Set([
  'today',
  'this_week',
  'this_month',
  'last_month',
  'this_quarter',
  'half_year',
  'this_year',
  'this_fy',
  'all_time',
]);

let activeReportReqSeq = 0;

function getInitialReportPreset(): DatePreset {
  if (typeof localStorage === 'undefined') return 'this_month';
  const saved = localStorage.getItem('setting_default_period_reports') || '';
  return VALID_REPORT_PRESETS.has(saved) ? (saved as DatePreset) : 'this_month';
}

const initialPreset = getInitialReportPreset();
const initialDates = getDateRangeFromPreset(initialPreset);

function findCategoryForReport(rep: ReportType): ReportCategory {
  for (const g of REPORT_CATALOG) {
    if (g.items.some((i) => i.id === rep)) return g.category;
  }
  return 'TRANSACTION';
}

export const useReportsStore = create<ReportsState>((set, get) => ({
  category: 'TRANSACTION',
  report: 'sale_register',
  preset: initialPreset,
  startDate: initialDates.startDate,
  endDate: initialDates.endDate,
  isAllTime: Boolean(initialDates.isAllTime),

  voucherTypeFilter: 'ALL',
  paymentModeFilter: 'ALL',
  statusFilter: 'ALL',
  fyStartMonth: 4,
  fyStartDay: 1,
  loading: false,

  activeResult: null,
  pnl: null,
  balanceSheet: null,
  cashFlow: null,
  gstr1: null,
  gstr2: null,
  gstr3b: null,
  ewayPayload: null,
  einvoicePayload: null,

  setCategory: (category) => {
    const group = REPORT_CATALOG.find((g) => g.category === category);
    const firstRep = group?.items[0]?.id || 'sale_register';
    set({
      category,
      report: firstRep,
      voucherTypeFilter: 'ALL',
      paymentModeFilter: 'ALL',
      statusFilter: 'ALL',
    });
    void get().loadActiveReport();
  },

  setReport: (report) => {
    const category = findCategoryForReport(report);
    set({
      category,
      report,
      voucherTypeFilter: 'ALL',
      paymentModeFilter: 'ALL',
      statusFilter: 'ALL',
      selectedTxnId: undefined,
      ewayPayload: null,
      einvoicePayload: null,
    });
    void get().loadActiveReport();
  },

  setDatePreset: (preset) => {
    const dates = getDateRangeFromPreset(preset, get().fyStartMonth, get().fyStartDay);
    set({
      preset,
      startDate: dates.startDate,
      endDate: dates.endDate,
      isAllTime: Boolean(dates.isAllTime),
    });
    void get().loadActiveReport();
  },

  setDateRange: (startDate, endDate) => {
    set({ preset: 'custom', startDate, endDate, isAllTime: false });
    void get().loadActiveReport();
  },

  setFyStartMonth: (fyStartMonth, fyStartDay) => {
    const clampedM = Math.min(12, Math.max(1, Number(fyStartMonth) || 4));
    const clampedD = Math.min(31, Math.max(1, Number(fyStartDay ?? get().fyStartDay) || 1));
    set({ fyStartMonth: clampedM, fyStartDay: clampedD });
    if (get().preset === 'this_fy') {
      const dates = getDateRangeFromPreset('this_fy', clampedM, clampedD);
      set({ startDate: dates.startDate, endDate: dates.endDate, isAllTime: false });
    }
  },

  setSelectedPartyId: (selectedPartyId) => {
    set({ selectedPartyId });
    if (get().report === 'party_statement') void get().loadActiveReport();
  },

  setSelectedItemId: (selectedItemId) => {
    set({ selectedItemId });
    if (get().report === 'stock_ledger') void get().loadActiveReport();
  },

  setSelectedBankAccountId: (selectedBankAccountId) => {
    set({ selectedBankAccountId });
    if (get().report === 'bank_statement') void get().loadActiveReport();
  },

  setSelectedStoreId: (selectedStoreId) => {
    set({ selectedStoreId });
    if (get().report === 'warehouse_stock') void get().loadActiveReport();
  },

  setSelectedTxnId: (selectedTxnId) => {
    set({ selectedTxnId, ewayPayload: null, einvoicePayload: null });
    if (selectedTxnId && get().report === 'eway_bill') {
      void get().generateEWayBill(selectedTxnId);
      void get().generateEInvoice(selectedTxnId);
    }
  },

  setVoucherTypeFilter: (voucherTypeFilter) => {
    set({ voucherTypeFilter });
    void get().loadActiveReport();
  },

  setPaymentModeFilter: (paymentModeFilter) => {
    set({ paymentModeFilter });
    void get().loadActiveReport();
  },

  setStatusFilter: (statusFilter) => {
    set({ statusFilter });
    void get().loadActiveReport();
  },

  loadActiveReport: async () => {
    const reqId = ++activeReportReqSeq;
    const epochAtStart = Number((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0);
    const isStale = () =>
      reqId !== activeReportReqSeq ||
      epochAtStart !== Number((globalThis as any).__BGS_WORKSPACE_EPOCH__ || 0);
    const s = get();
    const rep = s.report;
    const range = s.isAllTime
      ? { startDate: '1970-01-01', endDate: '2099-12-31' }
      : { startDate: s.startDate, endDate: s.endDate };

    set({ loading: true, error: undefined });
    try {
      const isSuperseded = (r: any) => Boolean(r?.superseded);
      if (rep === 'pnl') {
        const res = await window.api.getProfitAndLoss(range);
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) set({ pnl: res.data, activeResult: null, loading: false });
        else set({ error: res.error, loading: false });
      } else if (rep === 'balance_sheet') {
        const res = await window.api.getBalanceSheet(s.isAllTime ? toLocalYMD() : s.endDate);
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) set({ balanceSheet: res.data, activeResult: null, loading: false });
        else set({ error: res.error, loading: false });
      } else if (rep === 'cash_flow') {
        const res = await window.api.getCashFlowStatement(range);
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) set({ cashFlow: res.data, activeResult: null, loading: false });
        else set({ error: res.error, loading: false });
      } else if (rep === 'gstr1') {
        const res = await window.api.getGSTR1Report(range);
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) set({ gstr1: res.data, activeResult: null, loading: false });
        else set({ error: res.error, loading: false });
      } else if (rep === 'gstr2') {
        const res = await window.api.getGSTR2Report(range);
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) set({ gstr2: res.data, activeResult: null, loading: false });
        else set({ error: res.error, loading: false });
      } else if (rep === 'gstr3b') {
        const res = await window.api.getGSTR3BSummary(range);
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) set({ gstr3b: res.data, activeResult: null, loading: false });
        else set({ error: res.error, loading: false });
      } else {
        // Unified SQLite Query Engine for all tabular/register/statutory/stock/party/banking/audit reports
        const res = await window.api.runReport(rep, {
          startDate: range.startDate,
          endDate: range.endDate,
          isAllTime: s.isAllTime,
          partyId: s.selectedPartyId,
          itemId: s.selectedItemId,
          bankAccountId: s.selectedBankAccountId,
          storeId: s.selectedStoreId,
          txnId: s.selectedTxnId,
          voucherType: s.voucherTypeFilter,
          paymentMode: s.paymentModeFilter,
          status: s.statusFilter,
        });
        if (isStale() || isSuperseded(res)) return;
        if (res.success && res.data) {
          set({ activeResult: res.data, loading: false });
        } else {
          set({ error: res.error || 'Failed to load report', loading: false });
        }
      }
    } catch (err: any) {
      if (isStale() || err?.superseded || err?.name === 'SupersededTaskError') return;
      set({ error: err?.message || 'Report execution failed', loading: false });
    }
  },

  generateEWayBill: async (txnId: number) => {
    try {
      const res = await window.api.generateEWayBillJson(txnId);
      if (res.success && res.data) set({ ewayPayload: res.data });
    } catch (err: any) {
      set({ error: err?.message });
    }
  },

  generateEInvoice: async (txnId: number) => {
    try {
      const res = await window.api.generateEInvoicePayload(txnId);
      if (res.success && res.data) set({ einvoicePayload: res.data });
    } catch (err: any) {
      set({ error: err?.message });
    }
  },
}));
