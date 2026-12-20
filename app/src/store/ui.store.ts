import { create } from 'zustand';
import { DatabaseHealth } from '../types/database';
import { AppRoute } from '../types/route';
import { AnalyticsModuleId } from '../types/reports';
import { ROUTE_TITLES } from '../utils/role-permissions';

export interface PageAnalyticsContext {
  module: AnalyticsModuleId;
  title: string;
  subtitle?: string;
  sourceRoute: AppRoute;
  sourceLabel: string;
  dateFrom?: string;
  dateTo?: string;
  statusFilter?: string;
}

export type { AppRoute };

export type TextSizeOption = 'compact' | 'comfortable' | 'large' | 'extra-large';
export type SidebarSizeOption = 'standard' | 'large' | 'extra-large';

export interface RouteHistoryEntry {
  route: AppRoute;
  scrollTop: number;
  innerScrolls?: Record<string, number>;
  subTab?: string;
  filters?: Record<string, unknown>;
  lastInteractedId?: string | number;
  params?: Record<string, unknown>;
  pageAnalyticsContext?: PageAnalyticsContext | null;
  analyticsMode?: 'sales' | 'purchase';
  analyticsDrilldownView?: string | null;
}

export interface ScrollSnapshot {
  scrollTop: number;
  innerScrolls?: Record<string, number>;
  subTab?: string;
  filters?: Record<string, unknown>;
  lastInteractedId?: string | number;
  params?: Record<string, unknown>;
}

export interface PendingScrollRestore extends ScrollSnapshot {
  route: AppRoute;
  nonce: number;
  /** When true, only flash/scroll-if-needed for the interacted row without overriding untouched filters */
  isOverlayRestore?: boolean;
}

export type PendingViewRestore = PendingScrollRestore;

export type ViewStateProvider = () => Partial<Omit<ScrollSnapshot, 'scrollTop' | 'innerScrolls'>>;

const viewStateProviders = new Map<AppRoute, Set<ViewStateProvider>>();

export const registerViewStateProvider = (
  route: AppRoute,
  provider: ViewStateProvider
): (() => void) => {
  let bucket = viewStateProviders.get(route);
  if (!bucket) {
    bucket = new Set();
    viewStateProviders.set(route, bucket);
  }
  bucket.add(provider);
  return () => {
    const current = viewStateProviders.get(route);
    if (!current) return;
    current.delete(provider);
    if (current.size === 0) viewStateProviders.delete(route);
  };
};

const readRegisteredViewState = (
  route: AppRoute
): Partial<Omit<ScrollSnapshot, 'scrollTop' | 'innerScrolls'>> => {
  const bucket = viewStateProviders.get(route);
  if (!bucket || bucket.size === 0) return {};
  const merged: Partial<Omit<ScrollSnapshot, 'scrollTop' | 'innerScrolls'>> = {};
  bucket.forEach((fn) => {
    try {
      const part = fn();
      if (!part) return;
      if (part.subTab !== undefined) merged.subTab = part.subTab;
      if (part.lastInteractedId !== undefined) merged.lastInteractedId = part.lastInteractedId;
      if (part.filters !== undefined) {
        merged.filters = { ...(merged.filters || {}), ...part.filters };
      }
      if (part.params !== undefined) {
        merged.params = { ...(merged.params || {}), ...part.params };
      }
    } catch {
      // Ignore provider read failures during unmount transitions
    }
  });
  return merged;
};

export const readDomScrollSnapshot = (): {
  scrollTop: number;
  innerScrolls?: Record<string, number>;
} => {
  if (typeof document === 'undefined') return { scrollTop: 0 };
  const mainEl = document.querySelector('[data-main-scroll="true"]') as HTMLElement | null;
  const scrollTop = mainEl ? Math.max(0, Math.round(mainEl.scrollTop)) : 0;
  let innerScrolls: Record<string, number> | undefined;
  document.querySelectorAll('[data-scroll-key], [data-scroll-restore]').forEach((node) => {
    if (node instanceof HTMLElement) {
      const key = node.dataset.scrollKey || node.dataset.scrollRestore;
      if (key && node.scrollTop > 0) {
        if (!innerScrolls) innerScrolls = {};
        innerScrolls[key] = Math.round(node.scrollTop);
      }
    }
  });
  return { scrollTop, innerScrolls };
};

interface UIState {
  theme: 'dark' | 'light';
  textSize: TextSizeOption;
  sidebarSize: SidebarSizeOption;
  sidebarCollapsed: boolean;
  sidebarCollapsedBeforeSettings: boolean | null;
  currentRoute: AppRoute;
  previousRoute: AppRoute | null;
  routeHistory: RouteHistoryEntry[];
  forwardHistory: RouteHistoryEntry[];
  pendingScrollRestore: PendingScrollRestore | null;
  analyticsMode: 'sales' | 'purchase';
  analyticsDrilldownView: string | null;
  backInterceptor: (() => boolean) | null;
  pageAnalyticsContext: PageAnalyticsContext | null;
  upiBankFilterId: number | null;
  companyHubTargetTab: 'profile' | 'health' | 'security' | 'social' | null;
  settingsTargetTab: string | null;
  highlightedOnlineOrderNumber: string | null;
  isSearchOpen: boolean;
  isCompanyProfileModalOpen: boolean;
  dbHealth: DatabaseHealth | null;
  globalEditorTarget: { txnId: number; txnType: number; openedAt: number } | null;

  toggleTheme: () => void;
  setTheme: (theme: 'dark' | 'light', syncSettings?: boolean) => void;
  setTextSize: (size: TextSizeOption) => void;
  setSidebarSize: (size: SidebarSizeOption) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setCompanyHubTargetTab: (tab: 'profile' | 'health' | 'security' | 'social' | null) => void;
  setSettingsTargetTab: (tab: string | null) => void;
  setHighlightedOnlineOrderNumber: (orderNumber: string | null) => void;
  navigateToOnlineOrders: (orderNumber?: string | null) => void;
  captureCurrentScrollSnapshot: (patch?: Partial<ScrollSnapshot>) => void;
  setCurrentSubTab: (subTab?: string, params?: Record<string, unknown>) => void;
  setCurrentFilters: (filters?: Record<string, unknown>, lastInteractedId?: string | number) => void;
  setLastInteractedId: (id?: string | number) => void;
  setPendingScrollRestore: (
    snapshot: (Partial<ScrollSnapshot> & { route?: AppRoute; isOverlayRestore?: boolean }) | null
  ) => void;
  navigateTo: (
    route: AppRoute,
    options?: {
      subTab?: string;
      filters?: Record<string, unknown>;
      params?: Record<string, unknown>;
      fresh?: boolean;
    }
  ) => void;
  setCurrentRoute: (
    route: AppRoute,
    options?: {
      subTab?: string;
      filters?: Record<string, unknown>;
      params?: Record<string, unknown>;
      fresh?: boolean;
    }
  ) => void;
  goBack: (fallback?: AppRoute) => void;
  goForward: () => void;
  returnHome: () => void;
  setAnalyticsMode: (mode: 'sales' | 'purchase', options?: { pushHistory?: boolean }) => void;
  openAnalyticsDrilldown: (view: string) => void;
  setAnalyticsDrilldownView: (view: string | null) => void;
  setBackInterceptor: (fn: (() => boolean) | null) => void;
  openPageAnalytics: (ctx: PageAnalyticsContext) => void;
  setUpiBankFilterId: (bankId: number | null) => void;
  navigateToBusinessUpiForBank: (bankId: number | null) => void;
  setSearchOpen: (open: boolean) => void;
  setCompanyProfileModalOpen: (open: boolean) => void;
  openEditableTransaction: (txnId: number, txnType: number) => void;
  closeEditableTransaction: () => void;
  fetchDbHealth: () => Promise<void>;
}

const applyTextSize = (size: TextSizeOption) => {
  const customPct = getInitialStorage('setting_app_font_scale_pct');
  if (customPct && Number.isFinite(parseFloat(customPct))) {
    const pctStr = `${parseFloat(customPct)}%`;
    document.documentElement.style.setProperty('--app-font-scale', pctStr);
    document.documentElement.style.fontSize = pctStr;
    return;
  }
  const sizeMap: Record<TextSizeOption, string> = {
    compact: '95%',
    comfortable: '112.5%', // Phase 38 senior-friendly large default
    large: '125%',
    'extra-large': '135%',
  };
  const nextScale = sizeMap[size] || '112.5%';
  document.documentElement.style.setProperty('--app-font-scale', nextScale);
  document.documentElement.style.fontSize = nextScale;
};

// Initial setup from localStorage
const getInitialStorage = (key: string) => {
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  return null;
};

const initialTheme = (getInitialStorage('billing_theme_v2') as 'dark' | 'light') || 'light';
const initialTextSize = (getInitialStorage('billing_text_size') as TextSizeOption) || 'comfortable';
const initialSidebarSize = (getInitialStorage('billing_sidebar_size') as SidebarSizeOption) || 'large';

if (typeof document !== 'undefined') {
  applyTextSize(initialTextSize);
}

export const useUIStore = create<UIState>((set) => ({
  theme: initialTheme,
  textSize: initialTextSize,
  sidebarSize: initialSidebarSize,
  sidebarCollapsed: false,
  sidebarCollapsedBeforeSettings: null,
  currentRoute: 'dashboard',
  previousRoute: null,
  routeHistory: [{ route: 'dashboard', scrollTop: 0 }],
  forwardHistory: [],
  pendingScrollRestore: null,
  analyticsMode: 'sales',
  analyticsDrilldownView: null,
  backInterceptor: null,
  pageAnalyticsContext: null,
  upiBankFilterId: null,
  companyHubTargetTab: null,
  settingsTargetTab: null,
  highlightedOnlineOrderNumber: null,
  isSearchOpen: false,
  isCompanyProfileModalOpen: false,
  dbHealth: null,
  globalEditorTarget: null,

  toggleTheme: () =>
    set((state) => {
      const next = state.theme === 'dark' ? 'light' : 'dark';
      localStorage.setItem('billing_theme_v2', next);
      localStorage.setItem('setting_app_theme_mode', next);
      if (next === 'dark') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      void import('./settings.store').then(({ useAppSettingsStore }) => {
        const store = useAppSettingsStore.getState();
        if (store.settings.app_theme_mode !== next) {
          void store.setSetting('app_theme_mode', next);
        }
      });
      return { theme: next };
    }),

  setTheme: (theme: 'dark' | 'light', syncSettings = true) => {
    localStorage.setItem('billing_theme_v2', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    set({ theme });
    if (syncSettings) {
      localStorage.setItem('setting_app_theme_mode', theme);
      void import('./settings.store').then(({ useAppSettingsStore }) => {
        const store = useAppSettingsStore.getState();
        if (store.settings.app_theme_mode !== theme) {
          void store.setSetting('app_theme_mode', theme);
        }
      });
    }
  },

  setTextSize: (size: TextSizeOption) => {
    localStorage.setItem('billing_text_size', size);
    applyTextSize(size);
    set({ textSize: size });
  },

  setSidebarSize: (size: SidebarSizeOption) => {
    localStorage.setItem('billing_sidebar_size', size);
    set({ sidebarSize: size });
  },

  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed: boolean) => set({ sidebarCollapsed: collapsed }),
  setCompanyHubTargetTab: (tab) => set({ companyHubTargetTab: tab }),
  setSettingsTargetTab: (tab) => set({ settingsTargetTab: tab }),
  setHighlightedOnlineOrderNumber: (orderNumber) => set({ highlightedOnlineOrderNumber: orderNumber }),
  navigateToOnlineOrders: (orderNumber) => {
    set({ highlightedOnlineOrderNumber: orderNumber || null });
    useUIStore.getState().setCurrentRoute('online-store-orders');
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('bgs:expand-sidebar-group', { detail: { group: 'online-store' } }));
    }
  },
  captureCurrentScrollSnapshot: (patch) => {
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      const providerSnap = readRegisteredViewState(state.currentRoute);
      const history = state.routeHistory.length
        ? [...state.routeHistory]
        : [{ route: state.currentRoute, scrollTop: 0 }];
      const lastIdx = history.length - 1;
      const cur = history[lastIdx];
      history[lastIdx] = {
        ...cur,
        scrollTop: patch?.scrollTop ?? domSnap.scrollTop,
        innerScrolls: patch?.innerScrolls ?? domSnap.innerScrolls ?? cur.innerScrolls,
        ...(patch?.subTab !== undefined
          ? { subTab: patch.subTab }
          : providerSnap.subTab !== undefined
            ? { subTab: providerSnap.subTab }
            : {}),
        ...(patch?.filters !== undefined
          ? { filters: patch.filters }
          : providerSnap.filters !== undefined
            ? { filters: providerSnap.filters }
            : {}),
        ...(patch?.lastInteractedId !== undefined
          ? { lastInteractedId: patch.lastInteractedId }
          : providerSnap.lastInteractedId !== undefined
            ? { lastInteractedId: providerSnap.lastInteractedId }
            : {}),
        ...(patch?.params !== undefined
          ? { params: patch.params }
          : providerSnap.params !== undefined
            ? { params: providerSnap.params }
            : {}),
      };
      return { routeHistory: history };
    });
  },
  setCurrentSubTab: (subTab, params) => {
    set((state) => {
      const history = state.routeHistory.length
        ? [...state.routeHistory]
        : [{ route: state.currentRoute, scrollTop: 0 }];
      const lastIdx = history.length - 1;
      const cur = history[lastIdx];
      if (cur.subTab === subTab && params === undefined) return {};
      history[lastIdx] = {
        ...cur,
        subTab,
        ...(params !== undefined ? { params } : {}),
      };
      return { routeHistory: history };
    });
  },
  setCurrentFilters: (filters, lastInteractedId) => {
    set((state) => {
      const history = state.routeHistory.length
        ? [...state.routeHistory]
        : [{ route: state.currentRoute, scrollTop: 0 }];
      const lastIdx = history.length - 1;
      const cur = history[lastIdx];
      history[lastIdx] = {
        ...cur,
        ...(filters !== undefined ? { filters } : {}),
        ...(lastInteractedId !== undefined ? { lastInteractedId } : {}),
      };
      return { routeHistory: history };
    });
  },
  setLastInteractedId: (id) => {
    set((state) => {
      const history = state.routeHistory.length
        ? [...state.routeHistory]
        : [{ route: state.currentRoute, scrollTop: 0 }];
      const lastIdx = history.length - 1;
      history[lastIdx] = {
        ...history[lastIdx],
        lastInteractedId: id,
      };
      return { routeHistory: history };
    });
  },
  setPendingScrollRestore: (snapshot) => {
    if (!snapshot) {
      set({ pendingScrollRestore: null });
      return;
    }
    set((state) => ({
      pendingScrollRestore: {
        route: snapshot.route ?? state.currentRoute,
        scrollTop: Math.max(0, Math.round(snapshot.scrollTop ?? 0)),
        innerScrolls: snapshot.innerScrolls,
        subTab: snapshot.subTab,
        filters: snapshot.filters,
        lastInteractedId: snapshot.lastInteractedId,
        params: snapshot.params,
        isOverlayRestore: snapshot.isOverlayRestore,
        nonce: Date.now() + Math.random(),
      },
    }));
  },
  navigateTo: (route, options) => {
    useUIStore.getState().setCurrentRoute(route, options);
  },
  setCurrentRoute: (route: AppRoute, options) => {
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      const providerSnap = readRegisteredViewState(state.currentRoute);
      if (state.currentRoute !== route && typeof window !== 'undefined' && window.api?.recordActivityLog) {
        const meta = ROUTE_TITLES[route];
        void window.api
          .recordActivityLog({
            actionType: 'PAGE_VIEW',
            moduleName: meta?.moduleName || 'Navigation',
            description: `Opened ${meta?.pageTitle || route}`,
            entityType: 'route',
            entityId: route,
          })
          .catch(() => undefined);
      }
      const autoCollapsePref =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('setting_settings_auto_collapse_sidebar')
          : null;
      const autoCollapseEnabled = autoCollapsePref !== '0';

      let nextCollapsed = state.sidebarCollapsed;
      let nextSavedBefore = state.sidebarCollapsedBeforeSettings;

      if (route === 'settings' && state.currentRoute !== 'settings') {
        nextSavedBefore = state.sidebarCollapsed;
        if (autoCollapseEnabled) {
          nextCollapsed = true;
        }
      } else if (state.currentRoute === 'settings' && route !== 'settings') {
        if (autoCollapseEnabled) {
          nextCollapsed = state.sidebarCollapsedBeforeSettings === true ? true : false;
        }
        nextSavedBefore = null;
      }

      if (state.currentRoute === route) {
        if (options?.fresh) {
          const hist = [...state.routeHistory];
          const topIdx = hist.length - 1;
          if (topIdx >= 0) {
            hist[topIdx] = {
              route,
              scrollTop: 0,
              subTab: options.subTab,
              filters: options.filters,
              params: options.params,
            };
          }
          return {
            routeHistory: hist,
            pendingScrollRestore: {
              route,
              scrollTop: 0,
              subTab: options.subTab,
              filters: options.filters,
              params: options.params,
              nonce: Date.now() + Math.random(),
            },
            sidebarCollapsed: nextCollapsed,
            sidebarCollapsedBeforeSettings: nextSavedBefore,
          };
        }
        if (options?.subTab !== undefined || options?.filters !== undefined || options?.params !== undefined) {
          const hist = [...state.routeHistory];
          const topIdx = hist.length - 1;
          if (topIdx >= 0) {
            hist[topIdx] = {
              ...hist[topIdx],
              ...(options.subTab !== undefined ? { subTab: options.subTab } : {}),
              ...(options.filters !== undefined ? { filters: options.filters } : {}),
              ...(options.params !== undefined ? { params: options.params } : {}),
            };
          }
          return {
            routeHistory: hist,
            sidebarCollapsed: nextCollapsed,
            sidebarCollapsedBeforeSettings: nextSavedBefore,
          };
        }
        return {};
      }

      const outgoingHistory: RouteHistoryEntry[] = state.routeHistory.length
        ? state.routeHistory.map((entry, idx) =>
            idx === state.routeHistory.length - 1
              ? {
                  ...entry,
                  scrollTop: domSnap.scrollTop,
                  innerScrolls: domSnap.innerScrolls,
                  pageAnalyticsContext: state.pageAnalyticsContext,
                  analyticsMode: state.analyticsMode,
                  analyticsDrilldownView: state.analyticsDrilldownView,
                  ...(providerSnap.subTab !== undefined ? { subTab: providerSnap.subTab } : {}),
                  ...(providerSnap.filters !== undefined ? { filters: providerSnap.filters } : {}),
                  ...(providerSnap.lastInteractedId !== undefined
                    ? { lastInteractedId: providerSnap.lastInteractedId }
                    : {}),
                  ...(providerSnap.params !== undefined ? { params: providerSnap.params } : {}),
                }
              : entry
          )
        : [
            {
              route: state.currentRoute,
              scrollTop: domSnap.scrollTop,
              innerScrolls: domSnap.innerScrolls,
              pageAnalyticsContext: state.pageAnalyticsContext,
              analyticsMode: state.analyticsMode,
              analyticsDrilldownView: state.analyticsDrilldownView,
              ...providerSnap,
            },
          ];

      const nextHistory: RouteHistoryEntry[] = [
        ...outgoingHistory,
        {
          route,
          scrollTop: 0,
          subTab: options?.subTab,
          filters: options?.filters,
          params: options?.params,
          analyticsDrilldownView: route === 'sales-analytics' ? null : state.analyticsDrilldownView,
        },
      ].slice(-50);

      return {
        currentRoute: route,
        previousRoute: state.currentRoute,
        routeHistory: nextHistory,
        forwardHistory: [],
        pendingScrollRestore: null,
        ...(route !== 'sales-analytics' ? { analyticsDrilldownView: null } : { analyticsDrilldownView: null }),
        sidebarCollapsed: nextCollapsed,
        sidebarCollapsedBeforeSettings: nextSavedBefore,
      };
    });
  },
  goBack: (_fallback: AppRoute = 'dashboard') => {
    const interceptor = useUIStore.getState().backInterceptor;
    if (interceptor && interceptor()) {
      return;
    }
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      // Never force-redirect to Home when already at root of history stack
      if (state.routeHistory.length <= 1) return {};
      const providerSnap = readRegisteredViewState(state.currentRoute);
      const currentEntry = state.routeHistory[state.routeHistory.length - 1];
      const outgoingEntry: RouteHistoryEntry = {
        ...currentEntry,
        scrollTop: domSnap.scrollTop,
        innerScrolls: domSnap.innerScrolls,
        pageAnalyticsContext: state.pageAnalyticsContext,
        analyticsMode: state.analyticsMode,
        analyticsDrilldownView: state.analyticsDrilldownView,
        ...(providerSnap.subTab !== undefined ? { subTab: providerSnap.subTab } : {}),
        ...(providerSnap.filters !== undefined ? { filters: providerSnap.filters } : {}),
        ...(providerSnap.lastInteractedId !== undefined
          ? { lastInteractedId: providerSnap.lastInteractedId }
          : {}),
        ...(providerSnap.params !== undefined ? { params: providerSnap.params } : {}),
      };
      const trimmed: RouteHistoryEntry[] = state.routeHistory.slice(0, state.routeHistory.length - 1);
      const nextForward = [outgoingEntry, ...state.forwardHistory].slice(0, 50);
      const targetEntry = trimmed[trimmed.length - 1];
      const targetRoute = targetEntry.route;
      const prevAfter = trimmed.length > 1 ? trimmed[trimmed.length - 2].route : null;

      const autoCollapsePref =
        typeof localStorage !== 'undefined'
          ? localStorage.getItem('setting_settings_auto_collapse_sidebar')
          : null;
      const autoCollapseEnabled = autoCollapsePref !== '0';

      let nextCollapsed = state.sidebarCollapsed;
      let nextSavedBefore = state.sidebarCollapsedBeforeSettings;

      if (targetRoute === 'settings' && state.currentRoute !== 'settings') {
        nextSavedBefore = state.sidebarCollapsed;
        if (autoCollapseEnabled) {
          nextCollapsed = true;
        }
      } else if (state.currentRoute === 'settings' && targetRoute !== 'settings') {
        if (autoCollapseEnabled) {
          nextCollapsed = state.sidebarCollapsedBeforeSettings === true ? true : false;
        }
        nextSavedBefore = null;
      }

      return {
        currentRoute: targetRoute,
        previousRoute: prevAfter,
        routeHistory: trimmed,
        forwardHistory: nextForward,
        pendingScrollRestore: {
          route: targetRoute,
          scrollTop: targetEntry.scrollTop,
          innerScrolls: targetEntry.innerScrolls,
          subTab: targetEntry.subTab,
          filters: targetEntry.filters,
          lastInteractedId: targetEntry.lastInteractedId,
          params: targetEntry.params,
          nonce: Date.now() + Math.random(),
        },
        ...(targetEntry.pageAnalyticsContext !== undefined
          ? { pageAnalyticsContext: targetEntry.pageAnalyticsContext }
          : {}),
        ...(targetEntry.analyticsMode !== undefined
          ? { analyticsMode: targetEntry.analyticsMode }
          : {}),
        analyticsDrilldownView:
          targetRoute === 'sales-analytics' ? (targetEntry.analyticsDrilldownView ?? null) : null,
        ...(targetRoute === 'my-company' && targetEntry.subTab
          ? { companyHubTargetTab: targetEntry.subTab as UIState['companyHubTargetTab'] }
          : {}),
        ...(targetRoute === 'settings' && targetEntry.subTab
          ? { settingsTargetTab: targetEntry.subTab }
          : {}),
        sidebarCollapsed: nextCollapsed,
        sidebarCollapsedBeforeSettings: nextSavedBefore,
      };
    });
  },
  goForward: () => {
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      if (state.forwardHistory.length === 0) return {};
      const providerSnap = readRegisteredViewState(state.currentRoute);
      const updatedCurrentHistory: RouteHistoryEntry[] = state.routeHistory.length
        ? state.routeHistory.map((entry, idx) =>
            idx === state.routeHistory.length - 1
              ? {
                  ...entry,
                  scrollTop: domSnap.scrollTop,
                  innerScrolls: domSnap.innerScrolls,
                  pageAnalyticsContext: state.pageAnalyticsContext,
                  analyticsMode: state.analyticsMode,
                  analyticsDrilldownView: state.analyticsDrilldownView,
                  ...(providerSnap.subTab !== undefined ? { subTab: providerSnap.subTab } : {}),
                  ...(providerSnap.filters !== undefined ? { filters: providerSnap.filters } : {}),
                  ...(providerSnap.lastInteractedId !== undefined
                    ? { lastInteractedId: providerSnap.lastInteractedId }
                    : {}),
                  ...(providerSnap.params !== undefined ? { params: providerSnap.params } : {}),
                }
              : entry
          )
        : [
            {
              route: state.currentRoute,
              scrollTop: domSnap.scrollTop,
              innerScrolls: domSnap.innerScrolls,
              pageAnalyticsContext: state.pageAnalyticsContext,
              analyticsMode: state.analyticsMode,
              analyticsDrilldownView: state.analyticsDrilldownView,
              ...providerSnap,
            },
          ];
      const [nextEntry, ...restForward] = state.forwardHistory;
      const nextHistory = [...updatedCurrentHistory, nextEntry].slice(-50);
      const prevAfter = nextHistory.length > 1 ? nextHistory[nextHistory.length - 2].route : null;
      return {
        currentRoute: nextEntry.route,
        previousRoute: prevAfter,
        routeHistory: nextHistory,
        forwardHistory: restForward,
        pendingScrollRestore: {
          route: nextEntry.route,
          scrollTop: nextEntry.scrollTop,
          innerScrolls: nextEntry.innerScrolls,
          subTab: nextEntry.subTab,
          filters: nextEntry.filters,
          lastInteractedId: nextEntry.lastInteractedId,
          params: nextEntry.params,
          nonce: Date.now() + Math.random(),
        },
        ...(nextEntry.pageAnalyticsContext !== undefined
          ? { pageAnalyticsContext: nextEntry.pageAnalyticsContext }
          : {}),
        ...(nextEntry.analyticsMode !== undefined
          ? { analyticsMode: nextEntry.analyticsMode }
          : {}),
        analyticsDrilldownView:
          nextEntry.route === 'sales-analytics' ? (nextEntry.analyticsDrilldownView ?? null) : null,
        ...(nextEntry.route === 'my-company' && nextEntry.subTab
          ? { companyHubTargetTab: nextEntry.subTab as UIState['companyHubTargetTab'] }
          : {}),
        ...(nextEntry.route === 'settings' && nextEntry.subTab
          ? { settingsTargetTab: nextEntry.subTab }
          : {}),
      };
    });
  },
  returnHome: () => {
    // Non-destructive: preserve outgoing page snapshot & full history so Back returns right where user left off
    useUIStore.getState().setCurrentRoute('dashboard');
  },
  setBackInterceptor: (fn: (() => boolean) | null) => set({ backInterceptor: fn }),
  setAnalyticsDrilldownView: (view: string | null) => set({ analyticsDrilldownView: view }),
  openAnalyticsDrilldown: (view: string) => {
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      if (state.currentRoute === 'sales-analytics' && state.analyticsDrilldownView === view) {
        return {};
      }
      const providerSnap = readRegisteredViewState(state.currentRoute);
      const outgoingHistory: RouteHistoryEntry[] = state.routeHistory.length
        ? state.routeHistory.map((entry, idx) =>
            idx === state.routeHistory.length - 1
              ? {
                  ...entry,
                  scrollTop: domSnap.scrollTop,
                  innerScrolls: domSnap.innerScrolls,
                  analyticsMode: state.analyticsMode,
                  analyticsDrilldownView: state.analyticsDrilldownView,
                  ...(providerSnap.subTab !== undefined ? { subTab: providerSnap.subTab } : {}),
                  ...(providerSnap.filters !== undefined ? { filters: providerSnap.filters } : {}),
                }
              : entry
          )
        : [
            {
              route: state.currentRoute,
              scrollTop: domSnap.scrollTop,
              innerScrolls: domSnap.innerScrolls,
              analyticsMode: state.analyticsMode,
              analyticsDrilldownView: state.analyticsDrilldownView,
              ...providerSnap,
            },
          ];
      return {
        currentRoute: 'sales-analytics' as const,
        previousRoute: state.currentRoute,
        analyticsDrilldownView: view,
        routeHistory: [
          ...outgoingHistory,
          {
            route: 'sales-analytics' as const,
            scrollTop: 0,
            analyticsMode: state.analyticsMode,
            analyticsDrilldownView: view,
          },
        ].slice(-50),
        forwardHistory: [],
        pendingScrollRestore: null,
      };
    });
  },
  setAnalyticsMode: (mode: 'sales' | 'purchase', options?: { pushHistory?: boolean }) => {
    if (!options?.pushHistory) {
      set({ analyticsMode: mode });
      return;
    }
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      if (state.analyticsMode === mode) return {};
      if (state.currentRoute !== 'sales-analytics') {
        return { analyticsMode: mode };
      }
      const providerSnap = readRegisteredViewState(state.currentRoute);
      const outgoingHistory: RouteHistoryEntry[] = state.routeHistory.length
        ? state.routeHistory.map((entry, idx) =>
            idx === state.routeHistory.length - 1
              ? {
                  ...entry,
                  scrollTop: domSnap.scrollTop,
                  innerScrolls: domSnap.innerScrolls,
                  analyticsMode: state.analyticsMode,
                  analyticsDrilldownView: state.analyticsDrilldownView,
                  ...(providerSnap.subTab !== undefined ? { subTab: providerSnap.subTab } : {}),
                  ...(providerSnap.filters !== undefined ? { filters: providerSnap.filters } : {}),
                }
              : entry
          )
        : [
            {
              route: state.currentRoute,
              scrollTop: domSnap.scrollTop,
              innerScrolls: domSnap.innerScrolls,
              analyticsMode: state.analyticsMode,
              analyticsDrilldownView: state.analyticsDrilldownView,
              ...providerSnap,
            },
          ];
      return {
        analyticsMode: mode,
        analyticsDrilldownView: null,
        routeHistory: [
          ...outgoingHistory,
          {
            route: 'sales-analytics' as const,
            scrollTop: 0,
            analyticsMode: mode,
            analyticsDrilldownView: null,
          },
        ].slice(-50),
        forwardHistory: [],
        pendingScrollRestore: null,
      };
    });
  },
  openPageAnalytics: (ctx: PageAnalyticsContext) => {
    const domSnap = readDomScrollSnapshot();
    set((state) => {
      const providerSnap = readRegisteredViewState(state.currentRoute);
      // Skip duplicate push if already viewing the exact same analytics module
      if (
        state.currentRoute === 'page-analytics' &&
        state.pageAnalyticsContext?.module === ctx.module &&
        state.pageAnalyticsContext?.dateFrom === ctx.dateFrom &&
        state.pageAnalyticsContext?.dateTo === ctx.dateTo
      ) {
        return { pageAnalyticsContext: ctx };
      }
      const outgoingHistory: RouteHistoryEntry[] = state.routeHistory.length
        ? state.routeHistory.map((entry, idx) =>
            idx === state.routeHistory.length - 1
              ? {
                  ...entry,
                  scrollTop: domSnap.scrollTop,
                  innerScrolls: domSnap.innerScrolls,
                  pageAnalyticsContext: state.pageAnalyticsContext,
                  analyticsMode: state.analyticsMode,
                  ...(providerSnap.subTab !== undefined ? { subTab: providerSnap.subTab } : {}),
                  ...(providerSnap.filters !== undefined ? { filters: providerSnap.filters } : {}),
                  ...(providerSnap.lastInteractedId !== undefined
                    ? { lastInteractedId: providerSnap.lastInteractedId }
                    : {}),
                  ...(providerSnap.params !== undefined ? { params: providerSnap.params } : {}),
                }
              : entry
          )
        : [
            {
              route: state.currentRoute,
              scrollTop: domSnap.scrollTop,
              innerScrolls: domSnap.innerScrolls,
              pageAnalyticsContext: state.pageAnalyticsContext,
              analyticsMode: state.analyticsMode,
              ...providerSnap,
            },
          ];
      return {
        currentRoute: 'page-analytics',
        previousRoute: state.currentRoute,
        pageAnalyticsContext: ctx,
        routeHistory: [
          ...outgoingHistory,
          {
            route: 'page-analytics' as const,
            scrollTop: 0,
            pageAnalyticsContext: ctx,
          },
        ].slice(-50),
        forwardHistory: [],
        pendingScrollRestore: null,
      };
    });
  },
  setUpiBankFilterId: (bankId: number | null) => set({ upiBankFilterId: bankId }),
  navigateToBusinessUpiForBank: (bankId: number | null) => {
    set({ upiBankFilterId: bankId });
    useUIStore.getState().setCurrentRoute('banking-upi');
  },
  setSearchOpen: (open: boolean) => {
    if (open) {
      useUIStore.getState().captureCurrentScrollSnapshot();
    }
    set({ isSearchOpen: open });
  },
  setCompanyProfileModalOpen: (open: boolean) => set({ isCompanyProfileModalOpen: open }),
  openEditableTransaction: (txnId: number, txnType: number) => {
    useUIStore.getState().captureCurrentScrollSnapshot({ lastInteractedId: txnId });
    set({ globalEditorTarget: { txnId, txnType, openedAt: Date.now() } });
  },
  closeEditableTransaction: () => set({ globalEditorTarget: null }),

  fetchDbHealth: async () => {
    try {
      if (window.api) {
        const health = await window.api.getDbHealth();
        set({ dbHealth: health });
      }
    } catch (err) {
      console.error('Failed to get DB health:', err);
    }
  },
}));

export const useUiStore = useUIStore;
