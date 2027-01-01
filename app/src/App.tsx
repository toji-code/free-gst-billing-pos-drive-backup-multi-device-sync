import React, { useEffect, useRef } from 'react';
import { AppShell } from './components/layout/AppShell';
import { ViewErrorBoundary } from './components/common/ViewErrorBoundary';
import { CustomTitleBar } from './components/layout/CustomTitleBar';
import { LoginScreen } from './features/auth/LoginScreen';
import { DashboardView } from './features/dashboard/DashboardView';
import { SalesAnalyticsView } from './features/dashboard/SalesAnalyticsView';
import { PageAnalyticsView } from './features/reports/PageAnalyticsView';
import { AllTransactionsView } from './features/dashboard/AllTransactionsView';
import { NegativeStockAnomaliesView } from './features/dashboard/NegativeStockAnomaliesView';
import { SettingsView } from './features/settings/SettingsView';
import { PartiesView } from './features/parties/PartiesView';
import { ItemsView } from './features/items/ItemsView';
import { SalesListView } from './features/sales/SalesListView';
import { PaymentInView } from './features/sales/PaymentInView';
import { POSSalesListView } from './features/pos/POSSalesListView';
import { POSBillingView } from './features/pos/POSBillingView';
import { PurchasesListView } from './features/purchases/PurchasesListView';
import { PaymentOutView } from './features/purchases/PaymentOutView';
import { ExpensesView } from './features/expenses/ExpensesView';
import { WarehousesView } from './features/inventory/WarehousesView';
import { BatchSerialTrackerView } from './features/inventory/BatchSerialTrackerView';
import { ManufacturingView } from './features/manufacturing/ManufacturingView';
import { BankAccountsView } from './features/banking/BankAccountsView';
import { BusinessUpiView } from './features/banking/BusinessUpiView';
import { CashInHandView } from './features/banking/CashInHandView';
import { ChequesSettlementsView } from './features/banking/ChequesSettlementsView';
import { LoanAccountsView } from './features/banking/LoanAccountsView';
import { FixedAssetsView } from './features/banking/FixedAssetsView';
import { AccountingView } from './features/accounting/AccountingView';
import { ReportsView } from './features/reports/ReportsView';
import { DataPortabilityView } from './features/data-portability/DataPortabilityView';
import { LiveMultiPcSyncView } from './features/sync-backup/LiveMultiPcSyncView';
import { BackupRecoveryHubView } from './features/sync-backup/BackupRecoveryHubView';
import { ManageUsersView } from './features/sync-backup/ManageUsersView';
import { ActivityLogsView } from './features/activity-logs/ActivityLogsView';
import { UtilitiesImportView } from './features/utilities/UtilitiesImportView';
import { UtilitiesExportView } from './features/utilities/UtilitiesExportView';
import { AccountantAccessView } from './features/utilities/AccountantAccessView';
import { BarcodeGeneratorView } from './features/utilities/BarcodeGeneratorView';
import { BulkItemUpdateView } from './features/utilities/BulkItemUpdateView';
import { VerifyHealDataView } from './features/utilities/VerifyHealDataView';
import { RecycleBinView } from './features/utilities/RecycleBinView';
import { CloseFinancialYearView } from './features/utilities/CloseFinancialYearView';
import { WhatsAppConnectView } from './features/marketing/WhatsAppConnectView';
import { PosterStudioView } from './features/marketing/PosterStudioView';
import { BroadcastingDeskView } from './features/marketing/BroadcastingDeskView';
import { OnlineStoreView } from './features/marketing/OnlineStoreView';
import { MyCompanyView } from './features/company/MyCompanyView';
import { useUIStore, AppRoute } from './store/ui.store';
import { useAuthStore } from './store/auth.store';
import { useCompanyStore } from './store/company.store';
import { useAppSettingsStore } from './store/settings.store';
import { purgeOversizedLegacyLocalStorageBlobs } from './store/print.store';
import { useBaseCurrency } from './utils/currency';
import { getDefaultRouteForRole } from './utils/role-permissions';

export const App: React.FC = () => {
  const { currentRoute, setCurrentRoute } = useUIStore();
  const { authInitialized, isAuthenticated, isLocked, currentUser, canAccessRoute, checkAuthStatus } =
    useAuthStore();
  useBaseCurrency();
  const settingsLoaded = useAppSettingsStore((s) => s.loaded);
  const startupPageSetting = useAppSettingsStore((s) => s.settings.app_startup_page);
  const activeCompanyId = useCompanyStore((s) => s.activeCompany?.id || 'none');
  const workspaceEpoch = useCompanyStore((s) => s.workspaceEpoch);
  const startupAppliedRef = useRef(false);

  useEffect(() => {
    purgeOversizedLegacyLocalStorageBlobs();
    checkAuthStatus();
    void useAppSettingsStore.getState().loadAllSettings();

    // Prevent Electron/Chromium Ctrl+P / Cmd+P from ever triggering raw window.print() on the app shell
    const handleGlobalPrintShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('bgs:ctrl-p'));
      }
    };
    window.addEventListener('keydown', handleGlobalPrintShortcut, true);

    const unsubPolicy = window.api?.onSecurityPolicyChanged?.((status) => {
      useAuthStore.getState().applySyncedSecurityPolicy(status);
    });
    const unsubRemoteApplied = window.api?.onSyncRemoteApplied?.(() => {
      void window.api?.getSecurityStatus?.().then((res) => {
        if (res?.success && res.status) {
          useAuthStore.getState().applySyncedSecurityPolicy(res.status);
        }
      });
    });
    const unsubUsersSynced = window.api?.onUsersSynced?.(() => {
      void useAuthStore.getState().loadUsers();
    });
    const unsubRevoked = window.api?.onRevokedWiped?.(() => {
      void useAuthStore.getState().handleRevokedAndWiped();
    });
    return () => {
      window.removeEventListener('keydown', handleGlobalPrintShortcut, true);
      unsubPolicy?.();
      unsubRemoteApplied?.();
      unsubUsersSynced?.();
      unsubRevoked?.();
    };
  }, [checkAuthStatus]);

  const routeAllowed = canAccessRoute(currentRoute);

  useEffect(() => {
    if (isAuthenticated && currentUser && !routeAllowed) {
      setCurrentRoute(getDefaultRouteForRole(currentUser.role));
    }
  }, [isAuthenticated, currentUser, routeAllowed, setCurrentRoute]);

  useEffect(() => {
    if (!isAuthenticated) {
      startupAppliedRef.current = false;
      return;
    }
    if (!currentUser || !settingsLoaded || startupAppliedRef.current) return;
    startupAppliedRef.current = true;
    const startupRouteMap: Record<string, AppRoute> = {
      dashboard: 'dashboard',
      pos: 'pos',
      sales: 'sales-invoices',
      accounting: 'accounting',
    };
    const desired = startupRouteMap[startupPageSetting || 'dashboard'];
    if (desired && desired !== currentRoute && currentRoute === 'dashboard' && canAccessRoute(desired)) {
      setCurrentRoute(desired);
    }
  }, [isAuthenticated, currentUser, settingsLoaded, startupPageSetting, currentRoute, canAccessRoute, setCurrentRoute]);

  const renderMainViewport = () => {
    if (!authInitialized) {
      return (
        <div
          className="flex-1 min-h-0 bg-[#FAFAFC] text-slate-800 flex flex-col items-center justify-center gap-3 pt-12 text-sm"
          style={{
            backgroundImage:
              'radial-gradient(circle at 80% 15%, rgba(220, 38, 38, 0.07), transparent 45%)',
          }}
        >
          <div className="w-8 h-8 border-2 border-[#DC2626] border-t-transparent rounded-full animate-spin" />
          <p className="text-xs text-slate-500 font-medium">Loading BGS Billing workspace...</p>
        </div>
      );
    }
    if (!isAuthenticated) {
      return <LoginScreen />;
    }
    return <AppShell key={`${activeCompanyId}:${workspaceEpoch}`}>{renderContent()}</AppShell>;
  };

  const renderContent = () => {
    if (!routeAllowed && currentUser) {
      return (
        <div className="max-w-md mx-auto my-20 p-6 rounded-2xl border border-amber-500/30 bg-card text-center space-y-2">
          <h2 className="text-sm font-bold text-foreground">Access Restricted for {currentUser.role}</h2>
          <p className="text-xs text-muted-foreground">
            Redirecting to your permitted workspace...
          </p>
        </div>
      );
    }
    switch (currentRoute) {
      case 'dashboard':
        return <DashboardView key={`${activeCompanyId}:${workspaceEpoch}`} />;
      case 'sales-analytics':
        return <SalesAnalyticsView />;
      case 'page-analytics':
        return <PageAnalyticsView />;
      case 'all-transactions':
        return <AllTransactionsView />;
      case 'negative-stock-anomalies':
        return <NegativeStockAnomaliesView />;
      case 'parties':
        return <PartiesView />;
      case 'items':
        return <ItemsView />;
      case 'sales':
      case 'sales-invoices':
      case 'sales-estimates':
      case 'sales-proforma':
      case 'sales-orders':
      case 'sales-challans':
      case 'sales-returns':
        return <SalesListView />;
      case 'sales-payment-in':
        return <PaymentInView />;
      case 'sales-pos':
        return <POSSalesListView />;
      case 'pos':
        return <POSBillingView />;
      case 'purchases':
      case 'purchase-bills':
      case 'purchase-orders':
      case 'purchase-returns':
        return <PurchasesListView />;
      case 'purchase-payment-out':
        return <PaymentOutView />;
      case 'purchase-expenses':
        return <ExpensesView />;
      case 'banking':
      case 'banking-banks':
        return <BankAccountsView />;
      case 'banking-upi':
        return <BusinessUpiView />;
      case 'banking-cash':
        return <CashInHandView />;
      case 'banking-cheques':
        return <ChequesSettlementsView />;
      case 'banking-loans':
        return <LoanAccountsView />;
      case 'banking-assets':
        return <FixedAssetsView />;
      case 'warehouses':
        return <WarehousesView />;
      case 'batch-serial':
        return <BatchSerialTrackerView />;
      case 'manufacturing':
        return <ManufacturingView />;
      case 'accounting':
        return (
          <ViewErrorBoundary title="Accounting & Ledger">
            <AccountingView />
          </ViewErrorBoundary>
        );
      case 'reports':
        return (
          <ViewErrorBoundary title="Reports & GST">
            <ReportsView />
          </ViewErrorBoundary>
        );
      case 'data-portability':
        return <DataPortabilityView />;
      case 'sync-multi-pc':
      case 'sync-backup-accounts':
        return <LiveMultiPcSyncView />;
      case 'sync-backup':
      case 'backup':
        return <BackupRecoveryHubView />;
      case 'sync-manage-users':
        return <ManageUsersView />;
      case 'activity-logs':
        return <ActivityLogsView />;
      case 'utilities':
      case 'utilities-import':
      case 'utilities-import-items':
      case 'utilities-import-vyapar':
      case 'utilities-import-tally':
      case 'utilities-import-parties':
      case 'utilities-setup-business':
      case 'utilities-salesmen':
        return <UtilitiesImportView />;
      case 'utilities-export':
      case 'utilities-export-tally':
      case 'utilities-export-masters':
      case 'utilities-export-data':
        return <UtilitiesExportView />;
      case 'utilities-ca-access':
        return <AccountantAccessView />;
      case 'utilities-barcode':
        return <BarcodeGeneratorView />;
      case 'utilities-bulk-update':
      case 'utilities-bulk-items':
        return <BulkItemUpdateView />;
      case 'utilities-verify-heal':
      case 'utilities-verify-data':
        return <VerifyHealDataView />;
      case 'utilities-recycle-bin':
        return <RecycleBinView />;
      case 'utilities-close-year':
      case 'utilities-close-fy':
        return <CloseFinancialYearView />;
      case 'online-store-orders':
      case 'marketing-online-store':
        return <OnlineStoreView initialTab="orders" />;
      case 'online-store-designer':
        return <OnlineStoreView initialTab="designer" />;
      case 'online-store-inventory':
        return <OnlineStoreView initialTab="catalog" />;
      case 'marketing':
      case 'marketing-poster-studio':
        return <PosterStudioView />;
      case 'marketing-whatsapp':
        return <WhatsAppConnectView />;
      case 'marketing-broadcast':
        return <BroadcastingDeskView initialTab="bulk" />;
      case 'marketing-reminders':
        return <BroadcastingDeskView initialTab="reminders" />;
      case 'marketing-invoices':
        return <BroadcastingDeskView initialTab="documents" />;
      case 'marketing-logs':
        return <BroadcastingDeskView initialTab="logs" />;
      case 'my-company':
        return <MyCompanyView />;
      case 'settings':
        return <SettingsView />;
      default:
        return <DashboardView key={`${activeCompanyId}:${workspaceEpoch}`} />;
    }
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground">
      <CustomTitleBar lockOrLoginMode={!authInitialized || !isAuthenticated || isLocked} />
      {renderMainViewport()}
    </div>
  );
};
