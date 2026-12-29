import React, { useEffect, useState } from 'react';
import {
  Database,
  FileSpreadsheet,
  ShieldCheck,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  FolderOpen,
  Lock,
  Eye,
  EyeOff,
  Building2,
  Package,
  Users,
  FileText,
  ArrowRight,
  HardDrive,
  Copy,
} from 'lucide-react';
import { useMigrationStore, MigrationTab } from '../../store/migration.store';
import { useUIStore } from '../../store/ui.store';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button, cn } from '../../components/ui/button';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

export const DataPortabilityView: React.FC = () => {
  useActiveCurrencySymbol();
  const {
    activeTab,
    setActiveTab,

    // VYP
    selectedVypPath,
    vypPreview,
    targetCompanyName,
    isInspecting,
    isImporting,
    importResult,
    inspectError,
    selectVypFile,
    setTargetCompanyName,
    runVypImport,
    resetVypState,

    // Excel
    activeExcelEntity,
    selectedExcelPath,
    excelPreview,
    isValidatingExcel,
    isCommittingExcel,
    excelCommitResult,
    setActiveExcelEntity,
    downloadTemplate,
    selectAndPreviewExcel,
    commitExcelImport,
    resetExcelState,

    // Tally
    tallyExportOptions,
    setTallyExportOptions,
    isExportingTally,
    exportedTallyXml,
    isImportingTally,
    tallyImportResult,
    exportTallyXml,
    saveTallyXmlToFile,
    selectAndImportTallyXml,

    // Backup
    backups,
    isLoadingBackups,
    backupPassphrase,
    backupDescription,
    isCreatingBackup,
    lastCreatedBackup,
    isRestoring,
    restoreResult,
    setBackupPassphrase,
    setBackupDescription,
    loadBackups,
    createBackup,
    restoreBackupFromFile,
    exportBackupToFile,
  } = useMigrationStore();

  const { setCurrentRoute, setCurrentSubTab } = useUIStore();

  useEffect(() => {
    const snap = getInitialRouteSnapshot('data-portability');
    const st = snap?.subTab;
    if (st === 'vyp-migration' || st === 'excel-tally' || st === 'encrypted-backups') {
      setActiveTab(st);
    }
  }, [setActiveTab]);

  useEffect(() => {
    setCurrentSubTab(activeTab);
  }, [activeTab, setCurrentSubTab]);

  useRouteNavigationState({
    route: 'data-portability',
    subTab: activeTab,
    onRestore: (snap) => {
      if (
        snap.subTab === 'vyp-migration' ||
        snap.subTab === 'excel-tally' ||
        snap.subTab === 'encrypted-backups'
      ) {
        setActiveTab(snap.subTab);
      }
    },
  });

  const [showPassphrase, setShowPassphrase] = useState(false);
  const [restorePassInput, setRestorePassInput] = useState('');
  const [activeRestoreBackupId, setActiveRestoreBackupId] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab === 'encrypted-backups') {
      loadBackups();
    }
  }, [activeTab, loadBackups]);

  return (
    <div className="space-y-5">
      <StandardPageHeader
        icon={<Database className="w-5 h-5" />}
        title="Data Portability & Migration Engine"
        subtitle="1-Click Vyapar .vyp database migration, Tally XML & Excel bulk exchange, and AES-256 encrypted backups."
        actions={
          <div className="flex flex-wrap bg-secondary/80 p-1 rounded-xl border border-border gap-1">
            <button
              onClick={() => setActiveTab('vyp-migration')}
              className={cn(
                'flex items-center gap-2 h-8 px-3 rounded-lg text-[12.5px] font-semibold transition-all whitespace-nowrap',
                activeTab === 'vyp-migration'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Building2 className="w-3.5 h-3.5" />
              Vyapar .vyp Migration
            </button>
            <button
              onClick={() => setActiveTab('excel-tally')}
              className={cn(
                'flex items-center gap-2 h-8 px-3 rounded-lg text-[12.5px] font-semibold transition-all whitespace-nowrap',
                activeTab === 'excel-tally'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel &amp; Tally XML
            </button>
            <button
              onClick={() => setActiveTab('encrypted-backups')}
              className={cn(
                'flex items-center gap-2 h-8 px-3 rounded-lg text-[12.5px] font-semibold transition-all whitespace-nowrap',
                activeTab === 'encrypted-backups'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Encrypted Backups Vault
            </button>
          </div>
        }
      />

      {/* Main Tab Content */}
      <div>
        {/* ======================================================== */}
        {/* TAB 1: 1-CLICK VYAPAR (.VYP) MIGRATION WIZARD            */}
        {/* ======================================================== */}
        {activeTab === 'vyp-migration' && (
          <div className="space-y-5">
            {/* Step 1: Select File */}
            <Card className="border-border/80 bg-card/70 shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-bold flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs">
                      1
                    </span>
                    Select Vyapar Desktop Database (.vyp)
                  </span>
                  {selectedVypPath && (
                    <Button variant="ghost" size="sm" onClick={resetVypState} className="text-xs h-7">
                      Clear Selection
                    </Button>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-4 p-4 border-2 border-dashed border-border rounded-xl bg-secondary/20">
                  <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <HardDrive className="w-6 h-6" />
                  </div>
                  <div className="flex-1 text-center sm:text-left">
                    <p className="text-sm font-semibold text-foreground">
                      {selectedVypPath ? selectedVypPath.split(/[/\\]/).pop() : 'Choose a .vyp or .sqlite backup file'}
                    </p>
                    <p className="text-xs text-muted-foreground truncate max-w-xl">
                      {selectedVypPath
                        ? selectedVypPath
                        : 'Vyapar backup files are located in your Vyaparapp backup folder or desktop export.'}
                    </p>
                  </div>
                  <Button
                    onClick={selectVypFile}
                    disabled={isInspecting || isImporting}
                    className="shrink-0 flex items-center gap-2 text-xs h-9 font-semibold"
                  >
                    <FolderOpen className="w-4 h-4" />
                    {selectedVypPath ? 'Change File' : 'Browse .vyp File'}
                  </Button>
                </div>

                {inspectError && (
                  <div className="flex items-center gap-3 p-3 bg-destructive/10 text-destructive rounded-lg text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{inspectError}</span>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Step 2: Inspection Preview & Configuration */}
            {vypPreview && (
              <Card className="border-border/80 bg-card/70 shadow-sm animate-in fade-in-50">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center text-xs">
                      2
                    </span>
                    Source Database Inspection & Target Company
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                  {/* Entity Counts Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-secondary/40 rounded-xl border border-border/50">
                      <div className="flex items-center gap-2 text-muted-foreground text-xs">
                        <Users className="w-3.5 h-3.5" />
                        Parties
                      </div>
                      <p className="text-lg font-bold text-foreground mt-1">
                        {vypPreview.totalParties}
                        <span className="text-[11px] font-normal text-muted-foreground ml-1.5">
                          ({vypPreview.totalCustomers} Cust / {vypPreview.totalSuppliers} Supp)
                        </span>
                      </p>
                    </div>

                    <div className="p-3 bg-secondary/40 rounded-xl border border-border/50">
                      <div className="flex items-center gap-2 text-muted-foreground text-xs">
                        <Package className="w-3.5 h-3.5" />
                        Items & Stock
                      </div>
                      <p className="text-lg font-bold text-foreground mt-1">{vypPreview.totalItems}</p>
                    </div>

                    <div className="p-3 bg-secondary/40 rounded-xl border border-border/50">
                      <div className="flex items-center gap-2 text-muted-foreground text-xs">
                        <FileText className="w-3.5 h-3.5" />
                        Invoices & Txns
                      </div>
                      <p className="text-lg font-bold text-foreground mt-1">
                        {vypPreview.totalTransactions}
                        <span className="text-[11px] font-normal text-muted-foreground ml-1.5">
                          ({vypPreview.totalInvoices} Invoices)
                        </span>
                      </p>
                    </div>

                    <div className="p-3 bg-secondary/40 rounded-xl border border-border/50">
                      <div className="flex items-center gap-2 text-muted-foreground text-xs">
                        <Building2 className="w-3.5 h-3.5" />
                        Bank Accounts
                      </div>
                      <p className="text-lg font-bold text-foreground mt-1">{vypPreview.totalBankAccounts}</p>
                    </div>
                  </div>

                  {/* Company Details Strip */}
                  <div className="p-3 bg-primary/5 rounded-xl border border-primary/20 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="text-muted-foreground">Detected Company: </span>
                      <span className="font-semibold text-foreground">{vypPreview.companyName || 'Unknown'}</span>
                    </div>
                    {vypPreview.gstin && (
                      <div>
                        <span className="text-muted-foreground">GSTIN: </span>
                        <span className="font-mono font-semibold text-foreground">{vypPreview.gstin}</span>
                      </div>
                    )}
                    {vypPreview.state && (
                      <div>
                        <span className="text-muted-foreground">State: </span>
                        <span className="font-semibold text-foreground">{vypPreview.state}</span>
                      </div>
                    )}
                    <div>
                      <span className="text-muted-foreground">File Size: </span>
                      <span className="font-mono text-foreground">
                        {(vypPreview.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
                      </span>
                    </div>
                  </div>

                  {/* Target Company Name Configuration */}
                  <div className="space-y-1.5 max-w-lg">
                    <label className="text-xs font-semibold text-foreground">Target Company Name in Application</label>
                    <input
                      type="text"
                      value={targetCompanyName}
                      onChange={(e) => setTargetCompanyName(e.target.value)}
                      placeholder="e.g. Acme Enterprises (Migrated)"
                      className="w-full h-9 px-3 text-sm bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      An isolated new SQLite company database will be created without overwriting existing companies.
                    </p>
                  </div>

                  {/* Trigger Import Button */}
                  <div className="pt-2">
                    <Button
                      onClick={runVypImport}
                      disabled={isImporting || !targetCompanyName.trim()}
                      className="flex items-center gap-2 text-sm h-10 px-6 font-semibold"
                    >
                      {isImporting ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          Ingesting Entities & Auditing Parity...
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" />
                          Execute 1-Click Migration
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Step 3: 4-Point Zero-Data-Loss Reconciliation Report */}
            {importResult && (
              <Card
                className={cn(
                  'border-border/80 shadow-md animate-in fade-in-50',
                  importResult.success ? 'bg-card/80 border-emerald-500/30' : 'bg-card/80 border-destructive/30'
                )}
              >
                <CardHeader className="pb-3 border-b border-border/50">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base font-bold flex items-center gap-2">
                      {importResult.success ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      ) : (
                        <XCircle className="w-5 h-5 text-destructive" />
                      )}
                      Migration Audit & 4-Point Reconciliation Scorecard
                    </CardTitle>
                    <span
                      className={cn(
                        'text-xs px-2.5 py-1 rounded-full font-semibold',
                        importResult.reconciliation.overallPassed
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                          : 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                      )}
                    >
                      {importResult.reconciliation.overallPassed ? 'PARITY VERIFIED (100%)' : 'VARIANCE DETECTED'}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="pt-4 space-y-4">
                  {/* Imported Stats Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                    <div className="p-2 bg-secondary/30 rounded-lg">
                      <span className="text-muted-foreground">Parties Ingested: </span>
                      <span className="font-bold text-foreground">{importResult.importedStats.parties}</span>
                    </div>
                    <div className="p-2 bg-secondary/30 rounded-lg">
                      <span className="text-muted-foreground">Items Ingested: </span>
                      <span className="font-bold text-foreground">{importResult.importedStats.items}</span>
                    </div>
                    <div className="p-2 bg-secondary/30 rounded-lg">
                      <span className="text-muted-foreground">Transactions Ingested: </span>
                      <span className="font-bold text-foreground">{importResult.importedStats.transactions}</span>
                    </div>
                    <div className="p-2 bg-secondary/30 rounded-lg">
                      <span className="text-muted-foreground">Lineitems Ingested: </span>
                      <span className="font-bold text-foreground">{importResult.importedStats.lineitems}</span>
                    </div>
                  </div>

                  {/* 4-Point Audit Checklist Table */}
                  <div className="border border-border/60 rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-secondary/40 text-muted-foreground font-semibold border-b border-border/50">
                        <tr>
                          <th className="py-2.5 px-3">Audit Metric</th>
                          <th className="py-2.5 px-3">Source (.vyp)</th>
                          <th className="py-2.5 px-3">Target (New DB)</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Verification Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40">
                        {/* 1. Party Balance */}
                        <tr className="hover:bg-secondary/20">
                          <td className="py-2.5 px-3 font-semibold text-foreground">Party Balance Equilibrium</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.partyBalance.sourceValue)}</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.partyBalance.targetValue)}</td>
                          <td className="py-2.5 px-3">
                            {importResult.reconciliation.audits.partyBalance.passed ? (
                              <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                              </span>
                            ) : (
                              <span className="text-amber-500 font-semibold flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" /> Fail
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {importResult.reconciliation.audits.partyBalance.message}
                          </td>
                        </tr>

                        {/* 2. Stock Quantity */}
                        <tr className="hover:bg-secondary/20">
                          <td className="py-2.5 px-3 font-semibold text-foreground">Stock Quantity Units</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.stockQuantity.sourceValue)}</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.stockQuantity.targetValue)}</td>
                          <td className="py-2.5 px-3">
                            {importResult.reconciliation.audits.stockQuantity.passed ? (
                              <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                              </span>
                            ) : (
                              <span className="text-amber-500 font-semibold flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" /> Fail
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {importResult.reconciliation.audits.stockQuantity.message}
                          </td>
                        </tr>

                        {/* 3. Stock Valuation */}
                        <tr className="hover:bg-secondary/20">
                          <td className="py-2.5 px-3 font-semibold text-foreground">Stock Valuation Balance</td>
                          <td className="py-2.5 px-3 font-mono">{getActiveCurrencySymbol()}{String(importResult.reconciliation.audits.stockValuation.sourceValue)}</td>
                          <td className="py-2.5 px-3 font-mono">{getActiveCurrencySymbol()}{String(importResult.reconciliation.audits.stockValuation.targetValue)}</td>
                          <td className="py-2.5 px-3">
                            {importResult.reconciliation.audits.stockValuation.passed ? (
                              <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                              </span>
                            ) : (
                              <span className="text-amber-500 font-semibold flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" /> Fail
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {importResult.reconciliation.audits.stockValuation.message}
                          </td>
                        </tr>

                        {/* 4. Transaction Turnover */}
                        <tr className="hover:bg-secondary/20">
                          <td className="py-2.5 px-3 font-semibold text-foreground">Turnover & Counts</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.transactionTurnover.sourceValue)}</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.transactionTurnover.targetValue)}</td>
                          <td className="py-2.5 px-3">
                            {importResult.reconciliation.audits.transactionTurnover.passed ? (
                              <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                              </span>
                            ) : (
                              <span className="text-amber-500 font-semibold flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" /> Fail
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {importResult.reconciliation.audits.transactionTurnover.message}
                          </td>
                        </tr>

                        {/* 5. Sequence Continuity */}
                        <tr className="hover:bg-secondary/20">
                          <td className="py-2.5 px-3 font-semibold text-foreground">Sequence Continuity</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.sequenceContinuity.sourceValue)}</td>
                          <td className="py-2.5 px-3 font-mono">{String(importResult.reconciliation.audits.sequenceContinuity.targetValue)}</td>
                          <td className="py-2.5 px-3">
                            {importResult.reconciliation.audits.sequenceContinuity.passed ? (
                              <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                              </span>
                            ) : (
                              <span className="text-amber-500 font-semibold flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" /> Fail
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-muted-foreground">
                            {importResult.reconciliation.audits.sequenceContinuity.message}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  {/* Complete Action Button */}
                  <div className="pt-2 flex justify-end">
                    <Button
                      onClick={() => setCurrentRoute('dashboard')}
                      className="flex items-center gap-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white"
                    >
                      Open Migrated Company Dashboard
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: EXCEL & TALLY XML BULK EXCHANGE                  */}
        {/* ======================================================== */}
        {activeTab === 'excel-tally' && (
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Section 1: Excel Bulk Import */}
            <Card className="border-border/80 bg-card/70 shadow-sm">
              <CardHeader className="pb-3 border-b border-border/50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-500" />
                    Excel / CSV Bulk Master Import
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <div className="bg-secondary/80 p-0.5 rounded-lg border border-border flex">
                      <button
                        onClick={() => setActiveExcelEntity('items')}
                        className={cn(
                          'px-2.5 py-1 text-xs font-semibold rounded-md transition-all',
                          activeExcelEntity === 'items'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        Items & Stock
                      </button>
                      <button
                        onClick={() => setActiveExcelEntity('parties')}
                        className={cn(
                          'px-2.5 py-1 text-xs font-semibold rounded-md transition-all',
                          activeExcelEntity === 'parties'
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        Parties (Cust / Supp)
                      </button>
                    </div>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => downloadTemplate(activeExcelEntity)}
                      className="text-xs h-7 flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download Template
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-4 space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-4 p-4 border-2 border-dashed border-border rounded-xl bg-secondary/10">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div className="flex-1 text-center sm:text-left">
                    <p className="text-sm font-semibold text-foreground">
                      {selectedExcelPath
                        ? selectedExcelPath.split(/[/\\]/).pop()
                        : `Upload populated ${activeExcelEntity === 'items' ? 'Items' : 'Parties'} spreadsheet (.xlsx)`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Automatic phone normalization, 15-char GSTIN syntax check, and state auto-detection applied.
                    </p>
                  </div>
                  <Button
                    onClick={selectAndPreviewExcel}
                    disabled={isValidatingExcel || isCommittingExcel}
                    className="shrink-0 flex items-center gap-2 text-xs h-9 font-semibold"
                  >
                    <FolderOpen className="w-4 h-4" />
                    Browse & Validate
                  </Button>
                </div>

                {/* Excel Preview Results */}
                {excelPreview && (
                  <div className="space-y-3 animate-in fade-in-50">
                    <div className="flex items-center justify-between text-xs bg-secondary/30 p-2.5 rounded-lg border border-border">
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-foreground">Total Rows: {excelPreview.totalRows}</span>
                        <span className="text-emerald-500 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> {excelPreview.validRows} Valid
                        </span>
                        {excelPreview.invalidRows > 0 && (
                          <span className="text-destructive font-semibold flex items-center gap-1">
                            <XCircle className="w-3.5 h-3.5" /> {excelPreview.invalidRows} Invalid
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button variant="ghost" size="sm" onClick={resetExcelState} className="text-xs h-7">
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          disabled={excelPreview.validRows === 0 || isCommittingExcel}
                          onClick={commitExcelImport}
                          className="text-xs h-7 font-semibold"
                        >
                          {isCommittingExcel ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            `Commit ${excelPreview.validRows} Rows`
                          )}
                        </Button>
                      </div>
                    </div>

                    {/* Commit Success Banner */}
                    {excelCommitResult && (
                      <div
                        className={cn(
                          'p-3 rounded-lg text-xs flex items-center gap-2',
                          excelCommitResult.success
                            ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                            : 'bg-destructive/10 text-destructive border border-destructive/20'
                        )}
                      >
                        {excelCommitResult.success ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            Successfully imported {excelCommitResult.committedCount} {activeExcelEntity} into database!
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4" />
                            {excelCommitResult.error}
                          </>
                        )}
                      </div>
                    )}

                    {/* Row Level Preview Table */}
                    <div className="border border-border rounded-lg max-h-56 overflow-y-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-secondary/40 text-muted-foreground sticky top-0 font-semibold border-b border-border">
                          <tr>
                            <th className="p-2 w-16">Row</th>
                            <th className="p-2">Name / Title</th>
                            <th className="p-2">Key Attributes</th>
                            <th className="p-2 w-24">Status</th>
                            <th className="p-2">Errors / Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/50">
                          {excelPreview.rows.map((row) => (
                            <tr key={row.rowNumber} className={row.isValid ? '' : 'bg-destructive/5'}>
                              <td className="p-2 font-mono">{row.rowNumber}</td>
                              <td className="p-2 font-semibold text-foreground">
                                {row.data.name || 'Unnamed'}
                              </td>
                              <td className="p-2 text-muted-foreground">
                                {activeExcelEntity === 'items'
                                  ? `${getActiveCurrencySymbol()}${row.data.salePrice || 0} | Unit: ${row.data.unit || 'PCS'} | Tax: ${row.data.taxRate || 0}%`
                                  : `Type: ${row.data.nameType === 2 ? 'Supplier' : 'Customer'} | ${row.data.phone || 'No Phone'} | ${row.data.gstin || 'Unregistered'}`}
                              </td>
                              <td className="p-2">
                                {row.isValid ? (
                                  <span className="text-emerald-500 font-semibold flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                                  </span>
                                ) : (
                                  <span className="text-destructive font-semibold flex items-center gap-1">
                                    <XCircle className="w-3.5 h-3.5" /> Error
                                  </span>
                                )}
                              </td>
                              <td className="p-2 text-destructive text-[11px]">
                                {row.errors.join(', ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Section 2: TallyPrime XML Bridge */}
            <Card className="border-border/80 bg-card/70 shadow-sm">
              <CardHeader className="pb-3 border-b border-border/50">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Database className="w-4 h-4 text-primary" />
                  TallyPrime / Tally.ERP 9 XML Bridge
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Export To Tally */}
                <div className="space-y-4 p-4 border border-border/80 rounded-xl bg-secondary/10">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-foreground">Export To Tally XML</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-primary/10 text-primary font-mono">
                      &lt;ENVELOPE&gt;
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Export Sundry Debtors, Sundry Creditors, Stock Items, and Sales/Purchase Vouchers in Tally schema.
                  </p>

                  <div className="space-y-2 text-xs">
                    <label className="flex items-center gap-2 text-foreground">
                      <input
                        type="checkbox"
                        checked={tallyExportOptions.exportMasters}
                        onChange={(e) => setTallyExportOptions({ exportMasters: e.target.checked })}
                        className="rounded border-border"
                      />
                      Export Masters (Parties & Stock Items)
                    </label>
                    <label className="flex items-center gap-2 text-foreground">
                      <input
                        type="checkbox"
                        checked={tallyExportOptions.exportVouchers}
                        onChange={(e) => setTallyExportOptions({ exportVouchers: e.target.checked })}
                        className="rounded border-border"
                      />
                      Export Vouchers (Sales, Purchases, Payments, Receipts)
                    </label>
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <Button
                      onClick={exportTallyXml}
                      disabled={isExportingTally}
                      size="sm"
                      className="text-xs font-semibold flex items-center gap-1.5"
                    >
                      {isExportingTally ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      Generate XML
                    </Button>
                    {exportedTallyXml && (
                      <Button
                        variant="outline"
                        onClick={saveTallyXmlToFile}
                        size="sm"
                        className="text-xs font-semibold flex items-center gap-1.5"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        Save to File
                      </Button>
                    )}
                  </div>

                  {exportedTallyXml && (
                    <div className="bg-card p-2.5 rounded-lg border border-border text-[11px] font-mono text-muted-foreground max-h-32 overflow-y-auto">
                      <pre className="whitespace-pre-wrap">{exportedTallyXml.substring(0, 400)}...</pre>
                    </div>
                  )}
                </div>

                {/* Import From Tally */}
                <div className="space-y-4 p-4 border border-border/80 rounded-xl bg-secondary/10">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-foreground">Import Tally XML</span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-500 font-mono">
                      &lt;LEDGER&gt;
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Import existing Ledgers and Stock Items exported from Tally into your active database.
                  </p>

                  <div className="pt-4">
                    <Button
                      onClick={selectAndImportTallyXml}
                      disabled={isImportingTally}
                      size="sm"
                      className="text-xs font-semibold flex items-center gap-1.5"
                    >
                      {isImportingTally ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5" />
                      )}
                      Select & Ingest Tally XML
                    </Button>
                  </div>

                  {tallyImportResult && (
                    <div
                      className={cn(
                        'p-3 rounded-lg text-xs space-y-1',
                        tallyImportResult.success
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                          : 'bg-destructive/10 text-destructive border border-destructive/20'
                      )}
                    >
                      <p className="font-semibold">
                        {tallyImportResult.success ? 'Tally Masters Ingested Successfully' : 'Import Finished with Warnings'}
                      </p>
                      <p className="text-[11px]">
                        Ledgers: {tallyImportResult.importedLedgers} | Items: {tallyImportResult.importedItems}
                      </p>
                      {tallyImportResult.errors.length > 0 && (
                        <p className="text-[10px] text-destructive">{tallyImportResult.errors.slice(0, 2).join(', ')}</p>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: AES-256 ENCRYPTED BACKUP VAULT                    */}
        {/* ======================================================== */}
        {activeTab === 'encrypted-backups' && (
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Create Encrypted Backup Section */}
            <Card className="border-border/80 bg-card/70 shadow-sm">
              <CardHeader className="pb-3 border-b border-border/50">
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Lock className="w-4 h-4 text-primary" />
                  Create AES-256-GCM Encrypted Snapshot
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Passphrase Input */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span>Encryption Passphrase *</span>
                      <button
                        type="button"
                        onClick={() => setShowPassphrase(!showPassphrase)}
                        className="text-muted-foreground hover:text-foreground text-[11px] flex items-center gap-1"
                      >
                        {showPassphrase ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        {showPassphrase ? 'Hide' : 'Show'}
                      </button>
                    </label>
                    <input
                      type={showPassphrase ? 'text' : 'password'}
                      value={backupPassphrase}
                      onChange={(e) => setBackupPassphrase(e.target.value)}
                      placeholder="Minimum 4 characters"
                      className="w-full h-9 px-3 text-sm bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Key derived using scrypt. Passphrase is not stored anywhere.
                    </p>
                  </div>

                  {/* Description Input */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">Snapshot Description (Optional)</label>
                    <input
                      type="text"
                      value={backupDescription}
                      onChange={(e) => setBackupDescription(e.target.value)}
                      placeholder="e.g. Pre-audit close FY25"
                      className="w-full h-9 px-3 text-sm bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between">
                  <Button
                    onClick={createBackup}
                    disabled={isCreatingBackup || backupPassphrase.length < 4}
                    className="flex items-center gap-2 text-xs h-9 font-semibold"
                  >
                    {isCreatingBackup ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    Generate Encrypted Snapshot (.bgsbak)
                  </Button>

                  <Button
                    variant="outline"
                    onClick={() => {
                      if (!restorePassInput) {
                        alert('Please enter the decryption passphrase below first.');
                        return;
                      }
                      restoreBackupFromFile(undefined, restorePassInput);
                    }}
                    disabled={isRestoring}
                    className="flex items-center gap-2 text-xs h-9 font-semibold"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Restore External .bgs / .bgsbak
                  </Button>
                </div>

                {/* Last Created Success Banner */}
                {lastCreatedBackup && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 rounded-lg text-xs space-y-1 animate-in fade-in-50">
                    <div className="flex items-center gap-2 font-semibold">
                      <CheckCircle2 className="w-4 h-4" />
                      Encrypted Snapshot Created Successfully!
                    </div>
                    <div className="text-[11px] font-mono text-muted-foreground">
                      File: {lastCreatedBackup.fileName} ({(lastCreatedBackup.sizeBytes / 1024).toFixed(1)} KB)
                    </div>
                    <div className="text-[11px] font-mono text-muted-foreground truncate">
                      SHA-256: {lastCreatedBackup.checksumSha256}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Version History Manifest Table */}
            <Card className="border-border/80 bg-card/70 shadow-sm">
              <CardHeader className="pb-3 border-b border-border/50">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-primary" />
                    Snapshot Version History (Retains last 10)
                  </CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={loadBackups}
                    disabled={isLoadingBackups}
                    className="text-xs h-7 flex items-center gap-1.5"
                  >
                    <RefreshCw className={cn('w-3 h-3', isLoadingBackups && 'animate-spin')} />
                    Refresh
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-4">
                {backups.length === 0 ? (
                  <div className="text-center py-8 text-xs text-muted-foreground">
                    No backup snapshots recorded in manifest. Create your first encrypted backup above.
                  </div>
                ) : (
                  <div className="border border-border rounded-xl overflow-hidden">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-secondary/40 text-muted-foreground font-semibold border-b border-border">
                        <tr>
                          <th className="py-2.5 px-3">Snapshot Name</th>
                          <th className="py-2.5 px-3">Created</th>
                          <th className="py-2.5 px-3">Size</th>
                          <th className="py-2.5 px-3">SHA-256</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {backups.map((b) => (
                          <tr key={b.id} className="hover:bg-secondary/20">
                            <td className="py-2.5 px-3 font-semibold text-foreground">
                              {b.fileName}
                              {b.notes && (
                                <p className="text-[10px] text-muted-foreground font-normal">{b.notes}</p>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-muted-foreground">
                              {new Date(b.createdAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 font-mono">{(b.sizeBytes / 1024).toFixed(1)} KB</td>
                            <td className="py-2.5 px-3 font-mono text-[11px] text-muted-foreground truncate max-w-[120px]">
                              {b.checksumSha256.substring(0, 12)}...
                            </td>
                            <td className="py-2.5 px-3 text-right space-x-1.5">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => exportBackupToFile(b.id)}
                                className="text-[11px] h-6 px-2"
                              >
                                Export
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => setActiveRestoreBackupId(b.id)}
                                className="text-[11px] h-6 px-2 font-semibold"
                              >
                                Restore
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Inline Restore Dialog / Trigger */}
                {activeRestoreBackupId && (
                  <div className="mt-4 p-4 border border-primary/30 rounded-xl bg-primary/5 space-y-3 animate-in fade-in-50">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-foreground">
                        Restore Snapshot: {backups.find((b) => b.id === activeRestoreBackupId)?.fileName}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setActiveRestoreBackupId(null)}
                        className="text-xs h-6"
                      >
                        Cancel
                      </Button>
                    </div>

                    <div className="flex items-center gap-2 max-w-md">
                      <input
                        type="password"
                        placeholder="Enter decryption passphrase"
                        value={restorePassInput}
                        onChange={(e) => setRestorePassInput(e.target.value)}
                        className="flex-1 h-8 px-3 text-xs bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                      <Button
                        size="sm"
                        disabled={isRestoring || !restorePassInput}
                        onClick={async () => {
                          const item = backups.find((b) => b.id === activeRestoreBackupId);
                          if (item) {
                            await restoreBackupFromFile(item.filePath, restorePassInput);
                            setActiveRestoreBackupId(null);
                            setRestorePassInput('');
                          }
                        }}
                        className="h-8 text-xs font-semibold"
                      >
                        {isRestoring ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Confirm Restore'}
                      </Button>
                    </div>

                    {restoreResult && (
                      <div
                        className={cn(
                          'p-2.5 rounded-lg text-xs',
                          restoreResult.success ? 'bg-emerald-500/10 text-emerald-500' : 'bg-destructive/10 text-destructive'
                        )}
                      >
                        {restoreResult.success
                          ? 'Snapshot successfully restored into active company!'
                          : `Restore failed: ${restoreResult.error}`}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
};
