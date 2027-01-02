import { app, BrowserWindow, ipcMain, Menu, session } from 'electron';
import fs from 'fs';
import path from 'path';
import { CompanyManager } from './company-manager';
import { applyPendingFactoryResetIfPresent, performLocalDataWipe } from './factory-reset';
import { closeActiveDatabaseAsync, checkpointWal } from '../db/connection';
import { redactSensitiveString } from '../services/governance-safety';
import { closeReadWorker } from '../db/read-worker-client';
import { isMaintenanceActive } from '../services/maintenance-lock';
import { registerCompanyIPC } from '../ipc/company.ipc';
import { registerSettingsIPC } from '../ipc/settings.ipc';
import { registerDatabaseIPC } from '../ipc/db.ipc';
import { registerPartyIPC } from '../ipc/party.ipc';
import { registerItemIPC } from '../ipc/item.ipc';
import { registerTaxIPC } from '../ipc/tax.ipc';
import { registerSalesIPC } from '../ipc/sales.ipc';
import { registerPurchaseIPC } from '../ipc/purchase.ipc';
import { registerInventoryIPC } from '../ipc/inventory.ipc';
import { registerManufacturingIPC } from '../ipc/manufacturing.ipc';
import { registerBankingIPC } from '../ipc/banking.ipc';
import { registerPaymentIPC } from '../ipc/payment.ipc';
import { registerLedgerIPC } from '../ipc/ledger.ipc';
import { registerReportsIPC } from '../ipc/reports.ipc';
import { registerMigrationIPC } from '../ipc/migration.ipc';
import { registerUserIPC } from '../ipc/user.ipc';
import { registerSearchIPC } from '../ipc/search.ipc';
import { registerPrintIPC } from '../ipc/print.ipc';
import { registerUtilitiesIPC } from '../ipc/utilities.ipc';
import { registerGoogleIPC } from '../ipc/google.ipc';
import { registerWhatsAppIPC } from '../ipc/whatsapp.ipc';
import { registerOnlineStoreIPC } from '../ipc/online-store.ipc';
import { registerActivityLogsIPC } from '../ipc/logs.ipc';
import { registerSyncIPC, applySyncRuntimeFromConfig, buildSyncStatusSnapshot } from '../ipc/sync.ipc';
import { registerCompanyHubIPC } from '../ipc/company-hub.ipc';
import { abortAllChatbotRequests, registerApiSettingsIPC } from '../ipc/api-settings.ipc';
import { installWorkspaceLockGuard } from '../ipc/workspace-guard';
import { SecurityService } from '../services/security.service';
import { SecureVaultService } from '../services/secure-vault.service';
import { GoogleDriveBackupService } from '../services/google-drive-backup.service';
import { BackupVaultService } from '../services/backup-vault.service';
import { shouldRunScheduledBackup } from '../services/google-cloud.service';
import { syncEventBus } from '../services/sync-engine.service';
import { LanSyncService } from '../services/lan-sync.service';
import { DriveDeltaSyncService } from '../services/drive-delta-sync.service';
import { StoreOrderSyncService } from '../services/store-order-sync.service';
import { WhatsAppService } from '../services/whatsapp.service';
import { AutoWhatsAppSchedulerService } from '../services/auto-whatsapp-scheduler.service';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { StorageHiveService, hiveEventBus } from '../services/storage-hive.service';

let mainWindow: BrowserWindow | null = null;
let companyManager: CompanyManager | null = null;
let autoBackupTimer: NodeJS.Timeout | null = null;
let fullScreenTimer: NodeJS.Timeout | null = null;
let closeBackupDone = false;
let windowControlsRegistered = false;

function getStartupPaths() {
  let userDataDir = process.cwd();
  try {
    userDataDir = app.getPath('userData');
  } catch {
    userDataDir = path.join(process.cwd(), '.data');
  }
  const billingDir = path.join(userDataDir, 'BillingApp');
  return {
    userDataDir,
    billingDir,
    startupLogPath: path.join(userDataDir, 'startup.log'),
    gpuFlagPath: path.join(billingDir, 'gpu_safety.json'),
  };
}

function appendStartupLog(level: 'INFO' | 'WARN' | 'ERROR', message: string): void {
  try {
    const { userDataDir, startupLogPath } = getStartupPaths();
    if (!fs.existsSync(userDataDir)) {
      fs.mkdirSync(userDataDir, { recursive: true });
    }
    const line = `[${new Date().toISOString()}] [${level}] ${message}\n`;
    fs.appendFileSync(startupLogPath, line, 'utf-8');
  } catch {
    // ignore logging failure
  }
}

function isSafeGpuModeEnabled(): boolean {
  if (process.env.BGS_SAFE_GPU === '1') return true;
  try {
    const { gpuFlagPath } = getStartupPaths();
    if (!fs.existsSync(gpuFlagPath)) return false;
    const raw = JSON.parse(fs.readFileSync(gpuFlagPath, 'utf-8'));
    return Number(raw?.safe_gpu_mode || 0) === 1 || raw?.safeGpuMode === true;
  } catch {
    return false;
  }
}

function persistSafeGpuMode(reason: string): void {
  try {
    const { billingDir, gpuFlagPath } = getStartupPaths();
    if (!fs.existsSync(billingDir)) {
      fs.mkdirSync(billingDir, { recursive: true });
    }
    fs.writeFileSync(
      gpuFlagPath,
      JSON.stringify({ safe_gpu_mode: 1, reason, updatedAt: new Date().toISOString() }, null, 2),
      'utf-8'
    );
    appendStartupLog('WARN', `Persisted safe_gpu_mode=1 (${reason})`);
  } catch {
    // ignore write failure
  }
}

process.on('uncaughtException', (err) => {
  appendStartupLog('ERROR', `uncaughtException: ${err?.stack || err?.message || String(err)}`);
  console.error('[Main] Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? reason.stack || reason.message : String(reason);
  appendStartupLog('ERROR', `unhandledRejection: ${msg}`);
  console.error('[Main] Unhandled rejection:', reason);
});

// Apply Chromium GPU resilience switches BEFORE app.whenReady()
if (isSafeGpuModeEnabled()) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
  appendStartupLog('INFO', 'Startup safe_gpu_mode=1 active (disabled GPU + GPU compositing)');
} else if (process.platform === 'win32') {
  app.commandLine.appendSwitch('disable-gpu-compositing');
  appendStartupLog('INFO', 'Startup applied win32 disable-gpu-compositing switch for dual-GPU resilience');
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  appendStartupLog('INFO', 'Second instance detected while lock held; exiting cleanly.');
  app.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  } else if (app.isReady()) {
    void createWindow();
  }
});

app.on('child-process-gone', (_event, details) => {
  if (details.type === 'GPU' && details.reason !== 'clean-exit') {
    persistSafeGpuMode(`GPU process exited unexpectedly (${details.reason})`);
  }
});

function notifyWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('window:state-changed', {
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: mainWindow.isFullScreen(),
  });
}

function registerWindowControlIPC(): void {
  if (windowControlsRegistered) return;
  windowControlsRegistered = true;

  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { isMaximized: false, isFullScreen: false };
    }
    const nextFullScreen = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(nextFullScreen);
    if (!nextFullScreen && !mainWindow.isMaximized()) {
      mainWindow.maximize();
    }
    return {
      isMaximized: mainWindow.isMaximized(),
      isFullScreen: mainWindow.isFullScreen(),
    };
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.handle('window:isMaximized', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
  });

  ipcMain.handle('window:isFullScreen', () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
  });

  ipcMain.handle('window:revealTaskbar', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { isMaximized: false, isFullScreen: false };
    }
    if (fullScreenTimer) {
      clearTimeout(fullScreenTimer);
      fullScreenTimer = null;
    }
    if (mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false);
    }
    if (!mainWindow.isMaximized()) {
      mainWindow.maximize();
    }
    notifyWindowState();
    return {
      isMaximized: mainWindow.isMaximized(),
      isFullScreen: mainWindow.isFullScreen(),
    };
  });

  ipcMain.handle('window:enterFullScreen', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return { isMaximized: false, isFullScreen: false };
    }
    if (!mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(true);
    }
    notifyWindowState();
    return {
      isMaximized: mainWindow.isMaximized(),
      isFullScreen: mainWindow.isFullScreen(),
    };
  });
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(app.getAppPath(), 'dist/icon.png'),
    path.join(app.getAppPath(), 'public/icon.png'),
    path.join(app.getAppPath(), 'build/icon.png'),
    path.join(process.cwd(), 'public/icon.png'),
    path.join(process.cwd(), 'build/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

async function createWindow(): Promise<BrowserWindow> {
  Menu.setApplicationMenu(null);
  const iconPath = resolveAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    frame: false,
    autoHideMenuBar: true,
    title: 'BGS-BILLING-GST-SOFTWARE',
    backgroundColor: '#09090b',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.on('maximize', notifyWindowState);
  mainWindow.on('unmaximize', notifyWindowState);
  mainWindow.on('enter-full-screen', notifyWindowState);
  mainWindow.on('leave-full-screen', notifyWindowState);

  let windowPainted = false;
  const paintWatchdog = setTimeout(() => {
    if (windowPainted) return;
    persistSafeGpuMode('Main window failed to paint within 4000ms watchdog');
    try {
      app.disableHardwareAcceleration();
    } catch {
      // ignore if already past ready
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.maximize();
      mainWindow.show();
      notifyWindowState();
    }
  }, 4000);

  mainWindow.once('ready-to-show', () => {
    windowPainted = true;
    clearTimeout(paintWatchdog);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.maximize();
    mainWindow.show();
    notifyWindowState();
    appendStartupLog('INFO', 'Main window ready-to-show completed.');
    if (fullScreenTimer) clearTimeout(fullScreenTimer);
    fullScreenTimer = setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isFullScreen()) {
        mainWindow.setFullScreen(true);
      }
    }, 2500);
  });

  // Forward native Chromium/OS trackpad scroll-phase events for true finger-lift navigation
  const wc = mainWindow.webContents as any;
  wc.on('scroll-touch-begin', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nav:gesture-begin');
    }
  });
  wc.on('scroll-touch-end', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nav:gesture-end');
    }
  });
  wc.on('scroll-touch-edge', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('nav:gesture-end');
    }
  });
  (mainWindow as any).on('swipe', (_event: unknown, swipeDirection: string) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (swipeDirection === 'left' || swipeDirection === 'right') {
        mainWindow.webContents.send('nav:swipe', swipeDirection);
      }
    }
  });

  // If in dev mode, load Vite dev server; otherwise load built dist/index.html
  const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';

  if (isDev) {
    const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
    console.log(`[Main] Loading dev server: ${devServerUrl}`);
    mainWindow.loadURL(devServerUrl).catch((err) => {
      console.warn('[Main] Dev server not ready yet, retrying in 1s...', err);
      setTimeout(() => {
        mainWindow?.loadURL(devServerUrl);
      }, 1000);
    });
  } else {
    mainWindow.loadFile(path.join(app.getAppPath(), 'dist/index.html'));
  }

  mainWindow.on('closed', () => {
    clearTimeout(paintWatchdog);
    if (fullScreenTimer) {
      clearTimeout(fullScreenTimer);
      fullScreenTimer = null;
    }
    mainWindow = null;
  });

  return mainWindow;
}

app.whenReady().then(async () => {
  const { userDataDir } = getStartupPaths();
  if (applyPendingFactoryResetIfPresent(userDataDir)) {
    appendStartupLog('INFO', 'Completed pending factory reset wipe before startup.');
  }

  console.log('[Main] App is ready. Initializing Company Manager...');
  companyManager = new CompanyManager();

  // Initialize active company and database safely (never exit silently if first-run DB isn't ready)
  try {
    await companyManager.initialize();
  } catch (err: any) {
    console.error('[Main] Startup CompanyManager init failed — falling back to Welcome screen:', err);
    appendStartupLog('ERROR', `CompanyManager startup fallback triggered: ${err?.message || err}`);
  }

  // Install centralized workspace lock guard before registering IPCs
  installWorkspaceLockGuard();

  // Register domain-separated IPC handlers
  registerWindowControlIPC();
  registerCompanyIPC(companyManager);
  registerSettingsIPC();
  registerDatabaseIPC(companyManager);
  registerPartyIPC();
  registerItemIPC();
  registerTaxIPC();
  registerSalesIPC();
  registerPurchaseIPC();
  registerInventoryIPC();
  registerManufacturingIPC();
  registerBankingIPC();
  registerPaymentIPC();
  registerLedgerIPC();
  registerReportsIPC();
  registerMigrationIPC(companyManager);
  registerUserIPC(companyManager);
  registerSearchIPC();
  registerPrintIPC();
  registerUtilitiesIPC();
  registerGoogleIPC(companyManager);
  registerWhatsAppIPC();
  registerOnlineStoreIPC();
  registerActivityLogsIPC();
  registerSyncIPC(companyManager);
  registerCompanyHubIPC();
  registerApiSettingsIPC();

  ipcMain.handle('app:factoryResetLocalData', async () => {
    try {
      if (autoBackupTimer) {
        clearInterval(autoBackupTimer);
        autoBackupTimer = null;
      }
      DriveDeltaSyncService.stopPolling();
      StoreOrderSyncService.stopBackgroundPolling();
      AutoWhatsAppSchedulerService.stop();
      void WhatsAppService.shutdownAll().catch(() => undefined);
      LanSyncService.disconnectClient();
      LanSyncService.stopLanDiscoveryListener();
      void LanSyncService.stopHost().catch(() => undefined);

      await closeActiveDatabaseAsync();

      try {
        await session.defaultSession.clearStorageData();
        await session.defaultSession.clearCache();
      } catch (err) {
        console.warn('[FactoryReset] clearStorageData/clearCache warning:', err);
      }

      const { userDataDir: resetUserData } = getStartupPaths();
      const wipeResult = performLocalDataWipe(resetUserData);
      appendStartupLog('WARN', `Factory reset executed (wiped=${wipeResult.wiped}, sentinel=${wipeResult.sentinelWritten})`);

      closeBackupDone = true;
      setTimeout(() => {
        app.relaunch();
        app.exit(0);
      }, 250);
      return { success: true, ...wipeResult };
    } catch (err: any) {
      console.error('[FactoryReset] Failed:', err);
      return { success: false, error: err?.message || 'Factory reset failed' };
    }
  });

  await createWindow();

  // Start lightweight 15s background polling for Direct Website Checkout orders via Cloudflare Relay
  StoreOrderSyncService.startBackgroundPolling();

  // Phase 38: Automatically reconnect saved WhatsApp session on startup if paired
  setTimeout(() => {
    void WhatsAppService.autoReconnectOnStartup();
  }, 2200);

  // Start safe background Auto-WhatsApp scheduler (no-ops unless a scope toggle is ON)
  AutoWhatsAppSchedulerService.start();

  // Initialize Multi-PC Sync runtime + relay status/data-changed events to Renderer windows
  await applySyncRuntimeFromConfig().catch((err) =>
    console.warn('[Sync] Failed initializing Multi-PC sync runtime:', err)
  );
  syncEventBus.on('status-changed', () => {
    const snap = buildSyncStatusSnapshot(false, companyManager || undefined);
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('sync:status-changed', snap);
    });
  });
  syncEventBus.on('remote-applied', (detail) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('sync:remote-applied', detail);
    });
  });
  syncEventBus.on('transfer-progress', (progress) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('sync:transfer-progress', progress);
    });
  });
  syncEventBus.on('full-company-progress', (progress) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('sync:fullCompanyProgress', progress);
    });
  });
  syncEventBus.on('cloud-progress', (progress) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('auth:cloud-progress', progress);
    });
  });
  syncEventBus.on('peer-activity', (activity) => {
    try {
      ActivityLoggerService.log({
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: activity?.message || `Peer ${activity?.deviceName || ''} ${activity?.type || ''}`,
        entityType: 'sync_peer',
        entityId: activity?.deviceId || null,
      });
    } catch {
      /* ignore logger errors when no active DB */
    }
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('sync:peer-activity', activity);
    });
  });

  syncEventBus.on('users-synced', () => {
    try {
      SecurityService.validateActiveTerminalSessionUser();
    } catch {
      // ignore validation issues
    }
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('sync:users-synced');
    });
  });

  syncEventBus.on('security-policy-changed', (policy) => {
    try {
      const cfg = SecureVaultService.getSyncConfig();
      if ((cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID') && cfg.lanRole === 'HOST') {
        LanSyncService.broadcastSecurityPolicyToClients(policy || {});
      }
      if (cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID') {
        void DriveDeltaSyncService.syncDeltaCycle().catch(() => undefined);
      }
    } catch {
      // ignore broadcast fallback
    }
    const status = SecurityService.getActiveSecurityStatus();
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) {
        w.webContents.send('sync:security-policy-changed', status);
      }
    });
  });

  syncEventBus.on('device-revoked', async (payload) => {
    try {
      const wipeRes = await companyManager?.executeRevokeAndWipe(payload?.companyUuid);
      const snap = buildSyncStatusSnapshot(false, companyManager || undefined);
      BrowserWindow.getAllWindows().forEach((w) => {
        if (!w.isDestroyed()) {
          w.webContents.send('sync:revoked-wiped', {
            ...(payload || {}),
            ...(wipeRes || {}),
          });
          w.webContents.send('sync:status-changed', snap);
        }
      });
    } catch (err) {
      console.error('[Security] Failed executing REVOKE_AND_WIPE:', err);
    }
  });

  // Forward Collective Storage Hive status updates & run weekly background health check
  hiveEventBus.on('status-changed', (snap) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send('hive:status-changed', snap);
    });
  });
  setTimeout(() => {
    void StorageHiveService.runWeeklyTokenHealthCheckIfDue(false).catch((err) =>
      console.warn('[StorageHive] Initial background health check failed:', err)
    );
  }, 5500);

  // Periodic automatic cloud & local backup check (every 5 minutes against custom scheduler slot)
  autoBackupTimer = setInterval(async () => {
    try {
      if (isMaintenanceActive()) return;
      if (!companyManager || !companyManager.getActiveCompany()) return;
      const now = new Date();
      const tokens = SecureVaultService.getGoogleTokens();
      const settings = SecureVaultService.getDriveBackupSettings();

      if (
        tokens?.access_token &&
        settings.autoBackupEnabled &&
        shouldRunScheduledBackup(settings, now, 'drive')
      ) {
        console.log('[AutoBackup] Running scheduled Google Drive backup...');
        await GoogleDriveBackupService.uploadBackupToDrive(companyManager);
      }

      // Also run scheduled Collective Storage Hive backup & weekly token check if accounts exist
      const hiveSnap = StorageHiveService.getStatusSnapshot();
      if (
        hiveSnap.accounts.length > 0 &&
        settings.autoBackupEnabled &&
        shouldRunScheduledBackup(settings, now, 'drive')
      ) {
        await StorageHiveService.uploadCompanyBackupToHive(companyManager).catch((err) =>
          console.warn('[StorageHive] Scheduled Hive upload warning:', err)
        );
      }
      void StorageHiveService.runWeeklyTokenHealthCheckIfDue(false).catch(() => {});

      if (
        settings.localAutoBackupEnabled &&
        shouldRunScheduledBackup(settings, now, 'local')
      ) {
        console.log('[AutoBackup] Running scheduled Local encrypted backup...');
        const effectiveLocalDir = settings.localBackupDir || companyManager.getCustomBackupsDir() || undefined;
        await BackupVaultService.createEncryptedBackup(
          {
            passphrase: 'bgs-auto-local-vault',
            customDestDir: effectiveLocalDir,
            notes: `Scheduled Auto Backup (${settings.backupFrequency})`,
          },
          companyManager
        );
        SecureVaultService.updateDriveBackupSettings({
          lastLocalBackupAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      console.warn('[AutoBackup] Scheduled backup skipped:', err);
    }
  }, 300_000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', async (event) => {
  if (fullScreenTimer) {
    clearTimeout(fullScreenTimer);
    fullScreenTimer = null;
  }
  if (autoBackupTimer) {
    clearInterval(autoBackupTimer);
    autoBackupTimer = null;
  }
  DriveDeltaSyncService.stopPolling();
  StoreOrderSyncService.stopBackgroundPolling();
  AutoWhatsAppSchedulerService.stop();
  abortAllChatbotRequests();
  void WhatsAppService.shutdownAll().catch(() => undefined);
  void closeReadWorker().catch(() => undefined);
  LanSyncService.disconnectClient();
  LanSyncService.stopLanDiscoveryListener();
  void LanSyncService.stopHost().catch(() => undefined);
  try {
    checkpointWal();
  } catch {
    // ignore shutdown checkpoint warnings
  }
  if (closeBackupDone || !companyManager) {
    await closeActiveDatabaseAsync().catch(() => undefined);
    return;
  }
  const tokens = SecureVaultService.getGoogleTokens();
  const settings = SecureVaultService.getDriveBackupSettings();
  if (tokens?.access_token && settings.backupOnClose) {
    event.preventDefault();
    closeBackupDone = true;
    try {
      console.log('[AutoBackup] Performing backup-on-close to Google Drive...');
      await Promise.race([
        GoogleDriveBackupService.uploadBackupToDrive(companyManager),
        new Promise<void>((resolve) => setTimeout(resolve, 12_000)),
      ]);
    } catch (err) {
      console.warn('[AutoBackup] Backup-on-close failed:', err);
    } finally {
      app.quit();
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// DPDP Act 2023 hygiene: redact any potential API keys/tokens in global crash logs
process.on('uncaughtException', (err) => {
  appendStartupLog('ERROR', `uncaughtException: ${redactSensitiveString(err?.stack || err?.message || String(err))}`);
});
process.on('unhandledRejection', (reason: any) => {
  appendStartupLog('ERROR', `unhandledRejection: ${redactSensitiveString(reason?.stack || reason?.message || String(reason))}`);
});
