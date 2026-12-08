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

interface UIState {
  theme: 'dark' | 'light';
  textSize: TextSizeOption;
  sidebarSize: SidebarSizeOption;
  sidebarCollapsed: boolean;
  sidebarCollapsedBeforeSettings: boolean | null;
  currentRoute: AppRoute;
  previousRoute: AppRoute | null;
  routeHistory: AppRoute[];
  analyticsMode: 'sales' | 'purchase';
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
  setCurrentRoute: (route: AppRoute) => void;
  goBack: (fallback?: AppRoute) => void;
  setAnalyticsMode: (mode: 'sales' | 'purchase') => void;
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
  routeHistory: ['dashboard'],
  analyticsMode: 'sales',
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
  setCurrentRoute: (route: AppRoute) => {
    set((state) => {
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

      const nextHistory =
        state.currentRoute !== route
          ? [...state.routeHistory.filter((_, idx) => idx < state.routeHistory.length), route].slice(-20)
          : state.routeHistory;

      return {
        currentRoute: route,
        previousRoute: state.currentRoute !== route ? state.currentRoute : state.previousRoute,
        routeHistory: nextHistory,
        sidebarCollapsed: nextCollapsed,
        sidebarCollapsedBeforeSettings: nextSavedBefore,
      };
    });
  },
  goBack: (fallback: AppRoute = 'dashboard') => {
    set((state) => {
      const trimmed =
        state.routeHistory.length > 1
          ? state.routeHistory.slice(0, state.routeHistory.length - 1)
          : [fallback];
      const targetRoute = trimmed[trimmed.length - 1] || fallback;
      const prevAfter = trimmed.length > 1 ? trimmed[trimmed.length - 2] : null;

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
        sidebarCollapsed: nextCollapsed,
        sidebarCollapsedBeforeSettings: nextSavedBefore,
      };
    });
  },
  setAnalyticsMode: (mode: 'sales' | 'purchase') => set({ analyticsMode: mode }),
  openPageAnalytics: (ctx: PageAnalyticsContext) => {
    set({ pageAnalyticsContext: ctx });
    useUIStore.getState().setCurrentRoute('page-analytics');
  },
  setUpiBankFilterId: (bankId: number | null) => set({ upiBankFilterId: bankId }),
  navigateToBusinessUpiForBank: (bankId: number | null) => {
    set({ upiBankFilterId: bankId });
    useUIStore.getState().setCurrentRoute('banking-upi');
  },
  setSearchOpen: (open: boolean) => set({ isSearchOpen: open }),
  setCompanyProfileModalOpen: (open: boolean) => set({ isCompanyProfileModalOpen: open }),
  openEditableTransaction: (txnId: number, txnType: number) =>
    set({ globalEditorTarget: { txnId, txnType, openedAt: Date.now() } }),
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
