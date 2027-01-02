import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Keyboard,
  Loader2,
  Megaphone,
  MessageSquare,
  Package,
  Palette,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Receipt,
  RotateCcw,
  ScanBarcode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  Truck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { Card, CardContent } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { useTaxStore } from '../../store/tax.store';
import { useItemStore } from '../../store/item.store';
import { useCompanyStore } from '../../store/company.store';
import { useAuthStore } from '../../store/auth.store';
import { useUIStore } from '../../store/ui.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { PrintSettingsDesigner } from './PrintSettingsDesigner';
import {
  SETTINGS_CATEGORIES,
  SETTINGS_GROUPS,
  SETTINGS_SEARCH_INDEX,
  SettingsCategoryId,
} from './settings-registry';
import {
  GeneralSettingsTab,
  PosHardwareSettingsTab,
  TaxesGstSettingsTab,
  TransactionSettingsTab,
} from './SettingsCoreTabs';
import {
  AccountingSettingsTab,
  ItemInventorySettingsTab,
  KeyboardShortcutsSettingsTab,
  MarketingStoreSettingsTab,
  MessageSettingsTab,
  MultiCurrencySettingsTab,
  PartySettingsTab,
} from './SettingsAdvancedTabs';
import { SecurityAccessSettingsTab } from './SecurityAccessSettingsTab';
import { ApiSettingsView } from './ApiSettingsView';
import { EWayBillSettingsView } from './EWayBillSettingsView';
import { SidebarCustomizationPanel } from './SidebarCustomizationPanel';
import { ThemeSettingsTab } from './ThemeSettingsTab';

const CATEGORY_ICONS: Record<SettingsCategoryId, React.ComponentType<{ className?: string }>> = {
  general: Sliders,
  theme: Palette,
  'taskbar-sidebar': PanelLeft,
  transaction: Receipt,
  pos: ScanBarcode,
  print: Printer,
  taxes: FileSpreadsheet,
  'eway-bill': Truck,
  message: MessageSquare,
  'marketing-store': Megaphone,
  party: Users,
  item: Package,
  accounting: BookOpen,
  'multi-currency': Globe,
  'security-access': ShieldCheck,
  'api-settings': KeyRound,
  shortcuts: Keyboard,
};

export const SettingsView: React.FC = () => {
  const { activeCompany } = useCompanyStore();
  const { settingsTargetTab, setSettingsTargetTab, setCurrentSubTab, pendingScrollRestore } = useUIStore();
  const { loadTaxCodes } = useTaxStore();
  const { loadUnits, loadCategories } = useItemStore();
  const { loadUsers } = useAuthStore();
  const {
    loadAllSettings,
    loaded,
    isSaving,
    resetKeysToDefaults,
    exportSettingsProfileJson,
    importSettingsProfileJson,
  } = useAppSettingsStore();

  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>(() => {
    const st = useUIStore.getState();
    const restored =
      st.pendingScrollRestore?.route === 'settings'
        ? st.pendingScrollRestore.subTab
        : st.routeHistory[st.routeHistory.length - 1]?.route === 'settings'
          ? st.routeHistory[st.routeHistory.length - 1]?.subTab
          : undefined;
    if (restored && SETTINGS_CATEGORIES.some((c) => c.id === restored)) {
      return restored as SettingsCategoryId;
    }
    return 'general';
  });
  const initialSnap = useMemo(() => getInitialRouteSnapshot('settings'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [searchQuery, setSearchQuery] = useState(
    () => (typeof initialSnapFilters?.searchQuery === 'string' ? initialSnapFilters.searchQuery : '')
  );
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [isSettingsNavCollapsed, setIsSettingsNavCollapsed] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);

  const handleFactoryReset = async () => {
    if (resetConfirmText.trim() !== 'DELETE' || isResetting) return;
    setIsResetting(true);
    try {
      const apiAny = window.api as any;
      if (typeof apiAny?.factoryResetLocalData === 'function') {
        await apiAny.factoryResetLocalData();
      }
    } catch (err: any) {
      setBannerMessage(`Factory reset failed: ${err?.message || 'Unknown error'}`);
      setIsResetting(false);
    }
  };

  useRouteNavigationState({
    route: 'settings',
    subTab: activeCategory,
    filters: { searchQuery },
    onRestore: (snap) => {
      if (snap.subTab && SETTINGS_CATEGORIES.some((c) => c.id === snap.subTab)) {
        setActiveCategory(snap.subTab as SettingsCategoryId);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore && typeof f.searchQuery === 'string') {
        setSearchQuery(f.searchQuery);
      }
    },
  });

  useEffect(() => {
    if (!settingsTargetTab) return;
    if (SETTINGS_CATEGORIES.some((c) => c.id === settingsTargetTab)) {
      setActiveCategory(settingsTargetTab as SettingsCategoryId);
    }
    setSettingsTargetTab(null);
  }, [settingsTargetTab, setSettingsTargetTab]);

  useEffect(() => {
    if (
      pendingScrollRestore?.route === 'settings' &&
      pendingScrollRestore.subTab &&
      SETTINGS_CATEGORIES.some((c) => c.id === pendingScrollRestore.subTab)
    ) {
      setActiveCategory(pendingScrollRestore.subTab as SettingsCategoryId);
    }
  }, [pendingScrollRestore]);

  useEffect(() => {
    setCurrentSubTab(activeCategory);
  }, [activeCategory, setCurrentSubTab]);

  // Always scroll Settings content pane back to top when switching Settings tabs
  useEffect(() => {
    contentScrollRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    const mainEl = contentScrollRef.current?.closest('main') || document.querySelector('[data-main-scroll="true"]');
    if (mainEl instanceof HTMLElement) {
      mainEl.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeCategory]);

  useEffect(() => {
    void Promise.all([
      loadAllSettings(),
      loadTaxCodes(),
      loadUnits(),
      loadCategories(),
      loadUsers(),
    ]);
  }, [loadAllSettings, loadTaxCodes, loadUnits, loadCategories, loadUsers]);

  useEffect(() => {
    if (!highlightKey) return;
    const timer = window.setTimeout(() => setHighlightKey(null), 3500);
    return () => window.clearTimeout(timer);
  }, [highlightKey]);

  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const ui = useUIStore.getState();
      if (ui.isSearchOpen || ui.isCompanyProfileModalOpen || ui.globalEditorTarget) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (searchQuery) {
        e.preventDefault();
        setSearchQuery('');
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      ui.goBack('dashboard');
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [searchQuery]);

  const showToast = (msg: string) => {
    setBannerMessage(msg);
    window.setTimeout(() => {
      setBannerMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const activeCategoryMeta = useMemo(
    () => SETTINGS_CATEGORIES.find((c) => c.id === activeCategory) || SETTINGS_CATEGORIES[0],
    [activeCategory],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_SEARCH_INDEX.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.section.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q),
    );
  }, [searchQuery]);

  const groupedSearchResults = useMemo(() => {
    const groups = new Map<SettingsCategoryId, typeof searchResults>();
    for (const item of searchResults) {
      const existing = groups.get(item.category) || [];
      existing.push(item);
      groups.set(item.category, existing);
    }
    return Array.from(groups.entries());
  }, [searchResults]);

  const handleExportProfile = () => {
    try {
      const json = exportSettingsProfileJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const slug = (activeCompany?.name || 'bgs').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      a.download = `bgs-settings-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Settings profile exported (.json)');
    } catch (err) {
      console.error('Failed to export settings profile:', err);
      showToast('Failed to export settings profile');
    }
  };

  const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importSettingsProfileJson(text);
      if (res.success) {
        showToast(`Imported ${res.count} settings into SQLite`);
      } else {
        showToast(res.error || 'Invalid settings JSON file');
      }
    } catch (err) {
      console.error('Failed to import settings profile:', err);
      showToast(err instanceof Error ? err.message : 'Invalid settings JSON file');
    } finally {
      e.target.value = '';
    }
  };

  const handleResetActiveTab = async () => {
    if (activeCategoryMeta.keys.length === 0) {
      showToast('Reset is handled inside this designer tab.');
      return;
    }
    const ok = window.confirm(
      `Reset all preferences in "${activeCategoryMeta.label}" back to default values?`,
    );
    if (!ok) return;
    await resetKeysToDefaults(activeCategoryMeta.keys);
    showToast(`Reset ${activeCategoryMeta.label} settings to defaults`);
  };

  const renderCategoryContent = () => {
    switch (activeCategory) {
      case 'general':
        return <GeneralSettingsTab highlightKey={highlightKey} />;
      case 'theme':
        return <ThemeSettingsTab highlightKey={highlightKey} />;
      case 'taskbar-sidebar':
        return <SidebarCustomizationPanel highlightKey={highlightKey} />;
      case 'transaction':
        return <TransactionSettingsTab highlightKey={highlightKey} />;
      case 'pos':
        return <PosHardwareSettingsTab highlightKey={highlightKey} onNavigateCategory={setActiveCategory} />;
      case 'print':
        return <PrintSettingsDesigner />;
      case 'taxes':
        return <TaxesGstSettingsTab highlightKey={highlightKey} />;
      case 'eway-bill':
        return <EWayBillSettingsView />;
      case 'message':
        return <MessageSettingsTab highlightKey={highlightKey} />;
      case 'marketing-store':
        return <MarketingStoreSettingsTab highlightKey={highlightKey} />;
      case 'party':
        return <PartySettingsTab highlightKey={highlightKey} />;
      case 'item':
        return <ItemInventorySettingsTab highlightKey={highlightKey} />;
      case 'accounting':
        return <AccountingSettingsTab highlightKey={highlightKey} />;
      case 'multi-currency':
        return <MultiCurrencySettingsTab highlightKey={highlightKey} onNavigateCategory={setActiveCategory} />;
      case 'security-access':
        return <SecurityAccessSettingsTab highlightKey={highlightKey} />;
      case 'api-settings':
        return <ApiSettingsView />;
      case 'shortcuts':
        return <KeyboardShortcutsSettingsTab highlightKey={highlightKey} />;
      default:
        return <GeneralSettingsTab highlightKey={highlightKey} />;
    }
  };

  const ActiveTabIcon = CATEGORY_ICONS[activeCategoryMeta.id];

  return (
    <div className="flex flex-col lg:flex-row gap-4 lg:gap-5 items-stretch h-full min-h-0 min-w-0 w-full overflow-hidden">
      {/* Left Settings Sidebar — independent vertical scroll rail preserving text-sm font size */}
      <aside
        className={`w-full shrink-0 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2 shadow-xs transition-all duration-200 lg:h-full lg:min-h-0 overflow-hidden ${
          isSettingsNavCollapsed ? 'lg:w-14' : 'lg:w-72 xl:w-[296px]'
        }`}
      >
        {/* Fixed Collapse / Expand header button */}
        <div
          className={`hidden lg:flex shrink-0 items-center pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800 ${
            isSettingsNavCollapsed ? 'justify-center' : 'justify-between px-1.5'
          }`}
        >
          {!isSettingsNavCollapsed && (
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Settings
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsSettingsNavCollapsed((v) => !v)}
            title={isSettingsNavCollapsed ? 'Expand Settings Sidebar' : 'Collapse Settings Sidebar'}
            className="h-7 w-7 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
          >
            {isSettingsNavCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Independently scrollable nav list */}
        <nav className="flex lg:flex-col gap-1.5 lg:gap-0 lg:space-y-3 flex-1 min-h-0 overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto overscroll-contain lg:pr-0.5 lg:pb-4">
          {SETTINGS_GROUPS.map((group) => {
            const cats = SETTINGS_CATEGORIES.filter((c) => c.group === group.id);
            if (cats.length === 0) return null;
            return (
              <div key={group.id} className="flex lg:flex-col gap-1 lg:gap-0 lg:space-y-1 shrink-0">
                {!isSettingsNavCollapsed && (
                  <div className="hidden lg:block px-2.5 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {group.label}
                  </div>
                )}
                {cats.map((cat) => {
                  const Icon = CATEGORY_ICONS[cat.id];
                  const isActive = !searchQuery.trim() && activeCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      title={isSettingsNavCollapsed ? cat.label : undefined}
                      onClick={() => {
                        setActiveCategory(cat.id);
                        setSearchQuery('');
                      }}
                      className={`h-9 shrink-0 lg:w-full flex items-center rounded-lg text-left text-sm font-medium transition-all ${
                        isSettingsNavCollapsed
                          ? 'justify-center px-2 lg:px-0'
                          : 'justify-between gap-1.5 px-2.5'
                      } ${
                        isActive
                          ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span className={`flex items-center min-w-0 ${isSettingsNavCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                        <Icon className="h-4 w-4 shrink-0" />
                        {!isSettingsNavCollapsed && <span className="truncate whitespace-nowrap">{cat.label}</span>}
                      </span>
                      {!isSettingsNavCollapsed && (
                        <ChevronRight
                          className={`hidden lg:block h-3.5 w-3.5 shrink-0 transition-transform ${
                            isActive ? 'opacity-100 translate-x-0.5' : 'opacity-30'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </aside>

      {/* Right Content Area — independent vertical scroll pane */}
      <div
        ref={contentScrollRef}
        className="flex-1 min-w-0 w-full h-full min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-4 pr-0.5 pb-6"
      >
        {/* Right-Side Header Bar (Active Tab Title + Search + Actions) */}
        <header className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 shadow-xs flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
              <ActiveTabIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
                {searchQuery.trim() ? 'Search Settings' : activeCategoryMeta.label}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {searchQuery.trim()
                  ? `Showing matching settings across all ${SETTINGS_CATEGORIES.length} tabs`
                  : activeCategoryMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative w-full sm:w-52">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search settings..."
                className="h-9 w-full pl-8 pr-7 rounded-lg text-[13px] border-slate-200 dark:border-slate-700"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  title="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-[12.5px] gap-1.5 font-semibold"
              onClick={handleExportProfile}
            >
              <Download className="h-3.5 w-3.5" /> Export
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-[12.5px] gap-1.5 font-semibold"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" /> Import
            </Button>

            {activeCategoryMeta.keys.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-[12.5px] gap-1.5 font-semibold"
                onClick={handleResetActiveTab}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Tab
              </Button>
            )}

            <Badge
              variant={isSaving || !loaded ? 'outline' : 'success'}
              className="h-9 px-3 text-[12px] font-semibold gap-1.5 rounded-lg whitespace-nowrap"
            >
              {isSaving || !loaded ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" /> Saved
                </>
              )}
            </Badge>
          </div>
        </header>

        {bannerMessage && (
          <div className="px-4 py-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[13px] font-medium flex items-center justify-between">
            <span>{bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-current opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="w-full min-w-0">
          {searchQuery.trim() ? (
            <Card className="border-border/80">
              <CardContent className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
                  <div>
                    <h2 className="text-sm font-bold text-foreground">
                      Search Results for "{searchQuery.trim()}"
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Found {searchResults.length} matching setting{searchResults.length === 1 ? '' : 's'} across all {SETTINGS_CATEGORIES.length} categories. Click any result to jump directly to it.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => setSearchQuery('')}
                  >
                    Back to {activeCategoryMeta.label}
                  </Button>
                </div>

                {groupedSearchResults.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted-foreground">
                    No matching preferences found. Try keywords like{' '}
                    <span className="font-semibold text-foreground">prefix</span>,{' '}
                    <span className="font-semibold text-foreground">gst</span>,{' '}
                    <span className="font-semibold text-foreground">barcode</span>,{' '}
                    <span className="font-semibold text-foreground">whatsapp</span>,{' '}
                    <span className="font-semibold text-foreground">credit</span>, or{' '}
                    <span className="font-semibold text-foreground">lock</span>.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedSearchResults.map(([catId, entries]) => {
                      const catMeta = SETTINGS_CATEGORIES.find((c) => c.id === catId);
                      const CatIcon = CATEGORY_ICONS[catId];
                      return (
                        <div key={catId} className="space-y-2">
                          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                            <CatIcon className="h-3.5 w-3.5 text-primary" />
                            <span>{catMeta?.label || catId}</span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {entries.map((entry) => (
                              <button
                                key={`${entry.category}-${entry.key}`}
                                type="button"
                                onClick={() => {
                                  setActiveCategory(entry.category);
                                  setHighlightKey(entry.key);
                                  setSearchQuery('');
                                }}
                                className="text-left p-3 rounded-lg border border-border bg-secondary/20 hover:bg-secondary/50 hover:border-primary/40 transition-all group"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-foreground group-hover:text-primary">
                                    {entry.title}
                                  </span>
                                  <Badge variant="outline" className="text-[10px] shrink-0">
                                    {entry.section}
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-1">
                                  {entry.description}
                                </p>
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              {renderCategoryContent()}

              {activeCategory === 'general' && (
                <Card className="border-rose-500/35 bg-rose-500/5">
                  <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-bold text-rose-600 dark:text-rose-400">
                        <ShieldAlert className="w-4 h-4" />
                        <span>Danger Zone — Erase All Local App Data</span>
                      </div>
                      <p className="text-xs text-muted-foreground max-w-2xl">
                        Permanently removes all local company SQLite databases, settings, registries, and browser caches on this PC, then restarts the app fresh.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 shrink-0 gap-1.5"
                      onClick={() => {
                        setResetConfirmText('');
                        setIsResetModalOpen(true);
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Erase All Local Data...
                    </Button>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>
      </div>

      {isResetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isResetting) setIsResetModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-card shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-border bg-rose-500/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-sm">
                <ShieldAlert className="w-4 h-4" />
                <span>Erase All Local App Data (Factory Reset)</span>
              </div>
              {!isResetting && (
                <button type="button" onClick={() => setIsResetModalOpen(false)} className="text-muted-foreground hover:text-foreground">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="p-5 space-y-4 text-xs">
              <ul className="space-y-2 text-muted-foreground list-disc pl-4">
                <li>Permanently deletes <strong className="text-foreground">all local company SQLite databases</strong>, settings, and caches on this PC.</li>
                <li>Does <strong className="text-foreground">not</strong> delete data already synced to Cloud/Host, but any unsynced local changes will be lost forever.</li>
                <li>We strongly recommend taking a backup before continuing.</li>
              </ul>
              <div className="space-y-1.5">
                <label className="font-semibold text-foreground block">
                  Type <code className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono">DELETE</code> to confirm
                </label>
                <Input
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  disabled={isResetting}
                  className="font-mono"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button type="button" variant="ghost" onClick={() => setIsResetModalOpen(false)} disabled={isResetting}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={resetConfirmText.trim() !== 'DELETE' || isResetting}
                  onClick={handleFactoryReset}
                  className="bg-rose-600 hover:bg-rose-700 text-white gap-1.5"
                >
                  {isResetting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Erasing local data &amp; restarting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      Confirm Factory Reset
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        hidden
        className="hidden"
        onChange={handleImportProfile}
      />
    </div>
  );
};
