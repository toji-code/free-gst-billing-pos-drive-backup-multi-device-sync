import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Globe,
  Keyboard,
  Loader2,
  Megaphone,
  MessageSquare,
  Package,
  PanelLeft,
  Printer,
  Receipt,
  RotateCcw,
  ScanBarcode,
  Search,
  ShieldCheck,
  Sliders,
  Upload,
  Users,
  X,
} from 'lucide-react';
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
import { SidebarCustomizationPanel } from './SidebarCustomizationPanel';

const CATEGORY_ICONS: Record<SettingsCategoryId, React.ComponentType<{ className?: string }>> = {
  general: Sliders,
  'taskbar-sidebar': PanelLeft,
  transaction: Receipt,
  pos: ScanBarcode,
  print: Printer,
  taxes: FileSpreadsheet,
  message: MessageSquare,
  'marketing-store': Megaphone,
  party: Users,
  item: Package,
  accounting: BookOpen,
  'multi-currency': Globe,
  'security-access': ShieldCheck,
  shortcuts: Keyboard,
};

export const SettingsView: React.FC = () => {
  const { activeCompany } = useCompanyStore();
  const { setCurrentRoute, settingsTargetTab, setSettingsTargetTab } = useUIStore();
  const { loadTaxCodes } = useTaxStore();
  const { loadUnits, loadCategories } = useItemStore();
  const { loadUsers } = useAuthStore();
  const {
    loadAllSettings,
    loaded,
    isSaving,
    lastSavedAt,
    resetKeysToDefaults,
    exportSettingsProfileJson,
    importSettingsProfileJson,
  } = useAppSettingsStore();

  const [activeCategory, setActiveCategory] = useState<SettingsCategoryId>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!settingsTargetTab) return;
    if (SETTINGS_CATEGORIES.some((c) => c.id === settingsTargetTab)) {
      setActiveCategory(settingsTargetTab as SettingsCategoryId);
    }
    setSettingsTargetTab(null);
  }, [settingsTargetTab, setSettingsTargetTab]);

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
      case 'taskbar-sidebar':
        return <SidebarCustomizationPanel highlightKey={highlightKey} />;
      case 'transaction':
        return <TransactionSettingsTab highlightKey={highlightKey} />;
      case 'pos':
        return <PosHardwareSettingsTab highlightKey={highlightKey} />;
      case 'print':
        return <PrintSettingsDesigner />;
      case 'taxes':
        return <TaxesGstSettingsTab highlightKey={highlightKey} />;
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
        return <MultiCurrencySettingsTab highlightKey={highlightKey} />;
      case 'security-access':
        return <SecurityAccessSettingsTab highlightKey={highlightKey} />;
      case 'shortcuts':
        return <KeyboardShortcutsSettingsTab highlightKey={highlightKey} />;
      default:
        return <GeneralSettingsTab highlightKey={highlightKey} />;
    }
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleImportProfile}
      />

      {/* Top Command Header */}
      <Card className="border-border/80 bg-card/90">
        <CardContent className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
              <Sliders className="h-5 w-5 text-primary" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-foreground">
                  Settings &amp; System Preferences
                </h1>
                {activeCompany?.name && (
                  <Badge variant="outline" className="text-[11px] font-semibold">
                    {activeCompany.name}
                  </Badge>
                )}
                {activeCompany?.fiscalYearLabel && (
                  <Badge variant="success" className="text-[10px]">
                    {activeCompany.fiscalYearLabel}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {activeCategoryMeta.subtitle} — changes take effect immediately across billing, POS, inventory, and accounting.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Instant Global Search */}
            <div className="relative w-full sm:w-72">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 95+ settings, prefixes, GST..."
                className="h-8 pl-8 pr-7 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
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
              className="h-8 text-xs gap-1.5 font-semibold"
              onClick={() => setCurrentRoute('dashboard')}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Home
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5"
              onClick={handleExportProfile}
            >
              <Download className="h-3.5 w-3.5" /> Export JSON
            </Button>

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs gap-1.5"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" /> Import JSON
            </Button>

            {activeCategoryMeta.keys.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5"
                onClick={handleResetActiveTab}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Tab
              </Button>
            )}

            <Badge
              variant={isSaving || !loaded ? 'outline' : 'success'}
              className="h-8 px-2.5 text-[11px] font-medium gap-1.5"
            >
              {isSaving || !loaded ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" /> Saving to SQLite...
                </>
              ) : (
                <>
                  <Check className="h-3 w-3" /> All Changes Saved to SQLite
                  {lastSavedAt ? '' : ''}
                </>
              )}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {bannerMessage && (
        <div className="px-3.5 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center justify-between">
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

      {/* Split Workspace: 12-Tab Rail + Content / Global Search */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card className="lg:col-span-3 xl:col-span-3 border-border/80 overflow-hidden">
          <CardContent className="p-2 space-y-1">
            {SETTINGS_CATEGORIES.map((cat) => {
              const Icon = CATEGORY_ICONS[cat.id];
              const isActive = !searchQuery.trim() && activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat.id);
                    setSearchQuery('');
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-left text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-foreground/85 hover:bg-secondary/70 hover:text-foreground'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{cat.label}</span>
                  </span>
                  <ChevronRight
                    className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                      isActive ? 'opacity-100 translate-x-0.5' : 'opacity-40'
                    }`}
                  />
                </button>
              );
            })}
          </CardContent>
        </Card>

        <div className="lg:col-span-9 xl:col-span-9 min-w-0">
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
            renderCategoryContent()
          )}
        </div>
      </div>
    </div>
  );
};
