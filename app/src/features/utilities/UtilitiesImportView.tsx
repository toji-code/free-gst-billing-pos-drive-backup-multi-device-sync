import React, { useEffect, useState } from 'react';
import { Database, FileCode, PackagePlus, UploadCloud, Users } from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { UtilitiesPageShell, cx, useUtilitiesFeedback } from './UtilitiesPageShell';
import { ImportItemsWorkspace, ImportPartiesWorkspace, TallyXmlWorkspace } from './UtilitiesImportersWorkspace';
import { VyaparMigrationWorkspace } from './VyaparMigrationWorkspace';

type ImportTab = 'items' | 'parties' | 'tally' | 'vyapar';

function resolveInitialImportTab(route: string): ImportTab {
  if (route === 'utilities-import-items') return 'items';
  if (route === 'utilities-import-parties') return 'parties';
  if (route === 'utilities-import-tally') return 'tally';
  if (route === 'utilities-import-vyapar') return 'vyapar';
  return 'vyapar';
}

export const UtilitiesImportView: React.FC = () => {
  const { currentRoute, setCurrentSubTab } = useUIStore();
  const initialSnap = React.useMemo(() => getInitialRouteSnapshot('utilities-import'), []);
  const initialFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [activeTab, setActiveTab] = useState<ImportTab>(() => {
    if (
      initialSnap?.subTab === 'items' ||
      initialSnap?.subTab === 'parties' ||
      initialSnap?.subTab === 'tally' ||
      initialSnap?.subTab === 'vyapar'
    ) {
      return initialSnap.subTab;
    }
    return resolveInitialImportTab(currentRoute);
  });
  const [vyaparStep, setVyaparStep] = useState<1 | 2 | 3 | 4>(() => {
    const st = Number(initialFilters?.vyaparStep);
    return st === 2 || st === 3 || st === 4 ? st : 1;
  });
  const { feedback, pushFeedback, clearFeedback } = useUtilitiesFeedback();

  useEffect(() => {
    setCurrentSubTab(activeTab);
  }, [activeTab, setCurrentSubTab]);

  useRouteNavigationState({
    subTab: activeTab,
    filters: { vyaparStep },
    onRestore: (snap) => {
      if (
        snap.subTab === 'items' ||
        snap.subTab === 'parties' ||
        snap.subTab === 'tally' ||
        snap.subTab === 'vyapar'
      ) {
        setActiveTab(snap.subTab);
      }
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore) {
        const st = Number(f.vyaparStep);
        if (st === 1 || st === 2 || st === 3 || st === 4) setVyaparStep(st);
      }
    },
  });

  useEffect(() => {
    if (
      currentRoute === 'utilities-import-items' ||
      currentRoute === 'utilities-import-parties' ||
      currentRoute === 'utilities-import-tally' ||
      currentRoute === 'utilities-import-vyapar'
    ) {
      setActiveTab(resolveInitialImportTab(currentRoute));
    }
  }, [currentRoute]);

  const tabs: Array<{ id: ImportTab; label: string; desc: string; icon: React.ReactNode }> = [
    {
      id: 'vyapar',
      label: 'Import From Vyapar (.vyb / .vyp / .zip)',
      desc: 'Read-Only .vyb, .vyp & .zip Migration Engine',
      icon: <Database className="w-4 h-4" />,
    },
    {
      id: 'items',
      label: 'Import Items',
      desc: 'Excel / CSV, Barcode Scanner & Store Stock',
      icon: <PackagePlus className="w-4 h-4" />,
    },
    {
      id: 'parties',
      label: 'Import Parties',
      desc: 'Customers & Suppliers with GSTIN Validation',
      icon: <Users className="w-4 h-4" />,
    },
    {
      id: 'tally',
      label: 'Import From Tally',
      desc: 'TallyPrime XML Masters & Ledgers',
      icon: <FileCode className="w-4 h-4" />,
    },
  ];

  return (
    <UtilitiesPageShell
      title="Import Data Hub"
      subtitle="Bulk import items, customers & suppliers, TallyPrime XML ledgers, or migrate complete companies from Vyapar (.vyb / .vyp / .zip) backups."
      icon={<UploadCloud className="w-5 h-5" />}
      iconBgClass="bg-blue-500/15 text-blue-600 dark:text-blue-400"
      feedback={feedback}
      onClearFeedback={clearFeedback}
    >
      {/* Unified 4-Tab Hub Switcher */}
      <div className="bg-card border border-border rounded-2xl p-2 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                clearFeedback();
              }}
              className={cx(
                'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-left transition-all border',
                isActive
                  ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                  : 'bg-transparent border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              <span
                className={cx(
                  'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                  isActive ? 'bg-white/15 text-white' : 'bg-muted text-muted-foreground'
                )}
              >
                {tab.icon}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{tab.label}</div>
                <div
                  className={cx(
                    'text-[10px] truncate mt-0.5',
                    isActive ? 'text-primary-foreground/80' : 'text-muted-foreground'
                  )}
                >
                  {tab.desc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div>
        {activeTab === 'items' && <ImportItemsWorkspace onFeedback={pushFeedback} />}
        {activeTab === 'parties' && <ImportPartiesWorkspace onFeedback={pushFeedback} />}
        {activeTab === 'tally' && <TallyXmlWorkspace mode="import" onFeedback={pushFeedback} />}
        {activeTab === 'vyapar' && (
        <VyaparMigrationWorkspace
          onFeedback={pushFeedback}
          step={vyaparStep}
          onStepChange={setVyaparStep}
        />
      )}
      </div>
    </UtilitiesPageShell>
  );
};
