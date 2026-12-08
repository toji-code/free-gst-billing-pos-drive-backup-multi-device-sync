import React, { useEffect, useState } from 'react';
import { Database, DownloadCloud, FileCode, FileSpreadsheet } from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { UtilitiesPageShell, cx, useUtilitiesFeedback } from './UtilitiesPageShell';
import { ExportMastersAndDataWorkspace, TallyXmlWorkspace } from './UtilitiesImportersWorkspace';

type ExportTab = 'tally' | 'masters' | 'full_data';

function resolveInitialExportTab(route: string): ExportTab {
  if (route === 'utilities-export-masters') return 'masters';
  if (route === 'utilities-export-data') return 'full_data';
  return 'tally';
}

export const UtilitiesExportView: React.FC = () => {
  const { currentRoute, setCurrentSubTab } = useUIStore();
  const [activeTab, setActiveTab] = useState<ExportTab>(() => {
    const snap = getInitialRouteSnapshot('utilities-export');
    if (snap?.subTab === 'tally' || snap?.subTab === 'masters' || snap?.subTab === 'full_data') {
      return snap.subTab;
    }
    return resolveInitialExportTab(currentRoute);
  });
  const { feedback, pushFeedback, clearFeedback } = useUtilitiesFeedback();

  useEffect(() => {
    setCurrentSubTab(activeTab);
  }, [activeTab, setCurrentSubTab]);

  useRouteNavigationState({
    subTab: activeTab,
    onRestore: (snap) => {
      if (snap.subTab === 'tally' || snap.subTab === 'masters' || snap.subTab === 'full_data') {
        setActiveTab(snap.subTab);
      }
    },
  });

  useEffect(() => {
    if (
      currentRoute === 'utilities-export-tally' ||
      currentRoute === 'utilities-export-masters' ||
      currentRoute === 'utilities-export-data'
    ) {
      setActiveTab(resolveInitialExportTab(currentRoute));
    }
  }, [currentRoute]);

  const tabs: Array<{ id: ExportTab; label: string; desc: string; icon: React.ReactNode }> = [
    {
      id: 'tally',
      label: 'Export to Tally (XML)',
      desc: 'TallyPrime Masters, Sales, Purchases & Journal XML',
      icon: <FileCode className="w-4 h-4" />,
    },
    {
      id: 'masters',
      label: 'Export Items & Parties',
      desc: 'Clean Excel (.xlsx) & CSV Spreadsheets',
      icon: <FileSpreadsheet className="w-4 h-4" />,
    },
    {
      id: 'full_data',
      label: 'Export Full Company Data',
      desc: 'Complete JSON Snapshot & SQLite Database Backup',
      icon: <Database className="w-4 h-4" />,
    },
  ];

  return (
    <UtilitiesPageShell
      title="Export Data Hub"
      subtitle="Export TallyPrime XML vouchers & ledgers, spreadsheet item/party catalogs, or complete structured JSON and SQLite backups."
      icon={<DownloadCloud className="w-5 h-5" />}
      iconBgClass="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
      feedback={feedback}
      onClearFeedback={clearFeedback}
    >
      {/* Unified 3-Tab Export Hub Switcher */}
      <div className="bg-card border border-border rounded-2xl p-1.5 mb-5 grid grid-cols-1 md:grid-cols-3 gap-1.5">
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
        {activeTab === 'tally' && <TallyXmlWorkspace mode="export" onFeedback={pushFeedback} />}
        {activeTab === 'masters' && <ExportMastersAndDataWorkspace mode="masters" onFeedback={pushFeedback} />}
        {activeTab === 'full_data' && <ExportMastersAndDataWorkspace mode="full_data" onFeedback={pushFeedback} />}
      </div>
    </UtilitiesPageShell>
  );
};
