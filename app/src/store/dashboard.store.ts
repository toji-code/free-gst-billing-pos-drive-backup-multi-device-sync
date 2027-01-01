import { create } from 'zustand';
import { DashboardMetrics, SalesGraphPeriod, SalesGraphResponse } from '../types/reports';

interface DashboardState {
  metrics: DashboardMetrics | null;
  salesGraphData: SalesGraphResponse | null;
  selectedGraphPeriod: SalesGraphPeriod;
  selectedChartType: 'spline' | 'bar' | 'pie';
  pieBreakdownMode: 'party' | 'payment';
  loading: boolean;
  graphLoading: boolean;
  error?: string;
  setGraphPeriod: (period: SalesGraphPeriod) => Promise<void>;
  setChartType: (type: 'spline' | 'bar' | 'pie') => void;
  setPieBreakdownMode: (mode: 'party' | 'payment') => void;
  loadMetrics: () => Promise<void>;
  loadSalesGraphData: (period?: SalesGraphPeriod) => Promise<void>;
  refreshAll: () => Promise<void>;
}

const VALID_GRAPH_PERIODS: ReadonlySet<string> = new Set([
  'today',
  'this_week',
  'this_month',
  'last_month',
  'this_quarter',
  'half_year',
  'this_year',
]);

function getInitialGraphPeriod(): SalesGraphPeriod {
  if (typeof localStorage === 'undefined') return 'this_month';
  const saved = localStorage.getItem('setting_default_period_home') || '';
  return VALID_GRAPH_PERIODS.has(saved) ? (saved as SalesGraphPeriod) : 'this_month';
}

let metricsReqSeq = 0;
let graphReqSeq = 0;

function getCurrentWorkspaceEpoch(): number {
  try {
    // Lazy access avoids circular import with company.store
    const raw = (globalThis as any).__BGS_WORKSPACE_EPOCH__;
    return typeof raw === 'number' ? raw : 0;
  } catch {
    return 0;
  }
}

export const useDashboardStore = create<DashboardState>((set, get) => ({
  metrics: null,
  salesGraphData: null,
  selectedGraphPeriod: getInitialGraphPeriod(),
  selectedChartType: 'spline',
  pieBreakdownMode: 'party',
  loading: false,
  graphLoading: false,

  setChartType: (type: 'spline' | 'bar' | 'pie') => {
    set({ selectedChartType: type });
  },

  setPieBreakdownMode: (mode: 'party' | 'payment') => {
    set({ pieBreakdownMode: mode });
  },

  setGraphPeriod: async (period: SalesGraphPeriod) => {
    set({ selectedGraphPeriod: period });
    await get().loadSalesGraphData(period);
  },

  loadMetrics: async () => {
    const reqId = ++metricsReqSeq;
    const epochAtStart = getCurrentWorkspaceEpoch();
    set({ loading: true, error: undefined });
    try {
      if (window.api?.getDashboardMetrics) {
        const res: any = await window.api.getDashboardMetrics();
        if (reqId !== metricsReqSeq || epochAtStart !== getCurrentWorkspaceEpoch()) return;
        if (res?.superseded) return;
        if (res?.success && res.data) {
          set({ metrics: res.data, loading: false, error: undefined });
        } else {
          set({ error: res?.error || 'Failed to load dashboard metrics', loading: false });
        }
      } else {
        if (reqId === metricsReqSeq) set({ loading: false });
      }
    } catch (err: any) {
      if (reqId !== metricsReqSeq || epochAtStart !== getCurrentWorkspaceEpoch()) return;
      if (err?.superseded || err?.name === 'SupersededTaskError') return;
      set({ error: err.message, loading: false });
    }
  },

  loadSalesGraphData: async (periodOverride?: SalesGraphPeriod) => {
    const reqId = ++graphReqSeq;
    const epochAtStart = getCurrentWorkspaceEpoch();
    const period = periodOverride || get().selectedGraphPeriod || 'this_month';
    set({ graphLoading: true });
    try {
      if (window.api?.getSalesGraphData) {
        const res: any = await window.api.getSalesGraphData(period);
        if (reqId !== graphReqSeq || epochAtStart !== getCurrentWorkspaceEpoch()) return;
        if (res?.superseded) return;
        if (res?.success && res.data) {
          set({ salesGraphData: res.data, graphLoading: false });
        } else {
          set({ graphLoading: false });
        }
      } else {
        if (reqId === graphReqSeq) set({ graphLoading: false });
      }
    } catch (err: any) {
      if (reqId !== graphReqSeq || epochAtStart !== getCurrentWorkspaceEpoch()) return;
      if (err?.superseded || err?.name === 'SupersededTaskError') return;
      console.error('[DashboardStore] loadSalesGraphData error:', err);
      set({ graphLoading: false });
    }
  },

  refreshAll: async () => {
    await Promise.all([get().loadMetrics(), get().loadSalesGraphData()]);
  },
}));

// Listen to universal data mutation events for immediate reactive updates
if (typeof window !== 'undefined') {
  window.addEventListener('bgs:data-changed', () => {
    useDashboardStore.getState().refreshAll();
  });
}
