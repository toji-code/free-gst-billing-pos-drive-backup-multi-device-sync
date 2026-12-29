import { ipcMain, powerMonitor } from 'electron';
import { execFile } from 'child_process';
import { CompanyManager } from '../main/company-manager';
import { DeviceIdentityService } from '../main/device-identity';
import { hasActiveDatabaseConnection } from '../db/connection';
import { SecureVaultService } from '../services/secure-vault.service';
import { SyncEngineService } from '../services/sync-engine.service';
import { LanSyncService } from '../services/lan-sync.service';
import { DriveDeltaSyncService } from '../services/drive-delta-sync.service';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { normalizeRole } from '../../src/utils/role-permissions';
import { ConnectedDeviceSummary, DiscoveredCloudCompany, SyncDeviceConfig, SyncPeerDevice, SyncStatusSnapshot } from '../../src/types/sync';

export async function applySyncRuntimeFromConfig(): Promise<void> {
  const cfg = SecureVaultService.getSyncConfig();

  // Stop inactive subsystems cleanly first
  if (cfg.syncMode === 'OFFLINE') {
    await LanSyncService.stopHost();
    LanSyncService.disconnectClient();
    LanSyncService.stopLanDiscoveryListener();
    DriveDeltaSyncService.stopPolling();
    return;
  }

  if (!hasActiveDatabaseConnection()) {
    await LanSyncService.stopHost();
    LanSyncService.disconnectClient();
    DriveDeltaSyncService.stopPolling();
    return;
  }

  // LAN Engine
  if (cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID') {
    if (cfg.lanRole === 'HOST') {
      LanSyncService.disconnectClient();
      LanSyncService.stopLanDiscoveryListener();
      await LanSyncService.startHost(cfg.lanPort || 47820);
    } else {
      await LanSyncService.stopHost();
      LanSyncService.startLanDiscoveryListener();
      if (cfg.pairedHostIp && cfg.pairedHostToken && cfg.autoSyncOnStartup !== false) {
        void LanSyncService.connectClient();
      }
    }
  } else {
    await LanSyncService.stopHost();
    LanSyncService.disconnectClient();
    LanSyncService.stopLanDiscoveryListener();
  }

  // Google Drive Delta Polling Engine
  if (cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID') {
    if (cfg.syncMode === 'HYBRID' && cfg.lanRole === 'CLIENT') {
      // In Hybrid mode, Host relays LAN changes to Drive; Clients also poll Drive if disconnected or if desired
      DriveDeltaSyncService.startPolling();
    } else {
      DriveDeltaSyncService.startPolling();
    }
  } else {
    DriveDeltaSyncService.stopPolling();
  }
}

export function buildSyncStatusSnapshot(
  forOwner = true,
  companyManager?: CompanyManager
): SyncStatusSnapshot {
  const rawCfg = SecureVaultService.getSyncConfig();
  const cfg = forOwner
    ? rawCfg
    : { ...rawCfg, lanPairingPin: '••••••', lanAuthToken: '' };

  const activeCompany = companyManager?.getActiveCompany();
  const identity = DeviceIdentityService.getOrCreateIdentity();
  const activeCompanyUuid = activeCompany?.companyUuid || rawCfg.pairedCompanyUuid || '';
  const activeCompanySyncKind =
    cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID'
      ? 'CLOUD_SYNCED'
      : cfg.syncMode === 'LAN_ONLY'
        ? 'LAN_SYNCED'
        : 'LOCAL_ONLY';
  const isCurrentPcPrimaryHost =
    cfg.lanRole === 'HOST' ||
    (Boolean(activeCompany?.primaryHostDeviceId) &&
      activeCompany?.primaryHostDeviceId === identity.deviceUuid);

  const lan = LanSyncService.getLanRuntimeState();
  const drive = DriveDeltaSyncService.getRuntimeState();
  const pending = SyncEngineService.getPendingCounts();
  const activeClientIds = new Set([
    ...LanSyncService.getActiveConnectedClientIds(),
    ...lan.connectedTerminals.map((t) => t.deviceId),
  ]);
  const revokedIds = new Set(rawCfg.revokedDeviceIds || []);
  const localIds = new Set([rawCfg.deviceId, identity.deviceUuid].filter(Boolean));
  const nowHysteresisMs = Date.now();
  const rawPeers = SyncEngineService.listPeerDevices()
    .filter((p) => p.device_id && !localIds.has(p.device_id))
    .map((p) => {
      const seenMs = Date.parse(String(p.last_seen_utc || ''));
      const seenRecently = !Number.isNaN(seenMs) && nowHysteresisMs - seenMs < 20_000;
      const computedStatus = revokedIds.has(p.device_id)
        ? 'REVOKED'
        : activeClientIds.has(p.device_id) || (p.transport === 'LAN' && seenRecently)
          ? 'ONLINE'
          : p.transport === 'LAN' && rawCfg.lanRole === 'HOST'
            ? 'OFFLINE'
            : p.status;
      return {
        ...p,
        status: computedStatus as SyncPeerDevice['status'],
      };
    });

  // Collapse historical duplicate peer entries sharing device_name + ip_address
  const peerMap = new Map<string, SyncPeerDevice>();
  rawPeers.sort((a, b) => {
    const aOnline = a.status === 'ONLINE' ? 0 : 1;
    const bOnline = b.status === 'ONLINE' ? 0 : 1;
    if (aOnline !== bOnline) return aOnline - bOnline;
    return String(b.last_seen_utc || '').localeCompare(String(a.last_seen_utc || ''));
  });
  for (const p of rawPeers) {
    const nameKey = String(p.device_name || '').trim().toLowerCase();
    const ipKey = String(p.ip_address || '').trim();
    const key = nameKey ? `${nameKey}::${ipKey || '*'}` : p.device_id;
    if (nameKey && !ipKey) {
      const hasWithIp = Array.from(peerMap.values()).some(
        (existing) =>
          String(existing.device_name || '').trim().toLowerCase() === nameKey &&
          String(existing.ip_address || '').trim() !== ''
      );
      if (hasWithIp) continue;
    }
    if (!peerMap.has(key)) {
      peerMap.set(key, p);
    }
  }
  const peers = Array.from(peerMap.values());

  // Compute deduplicated live connectedDeviceCount & breakdown across LAN, DRIVE, and HYBRID
  const connectedDeviceMap = new Map<string, ConnectedDeviceSummary>();
  if (cfg.syncMode !== 'OFFLINE') {
    const usesLan = cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID';
    const usesDrive = cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID';
    if (usesLan) {
      if (cfg.lanRole === 'HOST') {
        for (const t of lan.connectedTerminals) {
          if (!t.deviceId || localIds.has(t.deviceId) || revokedIds.has(t.deviceId)) continue;
          connectedDeviceMap.set(t.deviceId, {
            deviceId: t.deviceId,
            deviceName: t.deviceName || 'LAN Terminal',
            ip: t.ip,
            transport: 'LAN',
          });
        }
      } else if (lan.clientConnected) {
        const hostId = rawCfg.pairedHostDeviceId || rawCfg.pairedHostIp || 'lan-host';
        if (!localIds.has(hostId) && !revokedIds.has(hostId)) {
          connectedDeviceMap.set(hostId, {
            deviceId: hostId,
            deviceName: rawCfg.pairedHostName || 'Host PC',
            ip: rawCfg.pairedHostIp || undefined,
            transport: 'LAN',
          });
        }
      }
    }
    if (usesDrive) {
      const nowMs = Date.now();
      for (const p of peers) {
        if (!p.device_id || localIds.has(p.device_id) || revokedIds.has(p.device_id)) continue;
        if (p.status !== 'ONLINE') continue;
        const seenMs = Date.parse(String(p.last_seen_utc || ''));
        if (Number.isNaN(seenMs) || nowMs - seenMs > 60_000) continue;
        const existing = connectedDeviceMap.get(p.device_id);
        if (existing) {
          existing.transport = 'HYBRID';
          if (!existing.ip && p.ip_address) existing.ip = p.ip_address;
        } else {
          connectedDeviceMap.set(p.device_id, {
            deviceId: p.device_id,
            deviceName: p.device_name || 'Drive Peer',
            ip: p.ip_address || undefined,
            transport: 'DRIVE',
          });
        }
      }
    }
  }
  const connectedDevices = Array.from(connectedDeviceMap.values());

  return {
    config: cfg,
    activeCompanyUuid,
    activeCompanySyncKind,
    isCurrentPcPrimaryHost,
    lanHostRunning: lan.hostRunning,
    lanHostIps: lan.hostIps.length > 0 ? lan.hostIps : LanSyncService.getLocalIpv4Addresses(),
    lanConnectedClientsCount: lan.connectedClientsCount,
    lanConnectedTerminals: lan.connectedTerminals,
    connectedDeviceCount: connectedDevices.length,
    connectedDevices,
    lanClientConnected: lan.clientConnected,
    lanClientLatencyMs: lan.clientLatencyMs,
    lanClientError: lan.clientError,
    lanLastSyncUtc: lan.lanLastSyncUtc,
    drivePollingActive: drive.pollingActive,
    driveLastSyncUtc: drive.lastSyncUtc,
    driveLastError: drive.lastError,
    pendingLanCount: pending.lanPending,
    pendingDriveCount: pending.drivePending,
    peers,
    recentEvents: SyncEngineService.getRecentEvents(),
  };
}

export function registerSyncIPC(companyManager?: CompanyManager): void {
  ipcMain.handle('sync:getStatus', async () => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      const isOwner = normalizeRole(actor.userRole) === 'OWNER';
      return { success: true, status: buildSyncStatusSnapshot(isOwner, companyManager) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sync:reconnectLan', async () => {
    try {
      await LanSyncService.handleNetworkOnline();
      return { success: true, status: buildSyncStatusSnapshot(false, companyManager) };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed reconnecting LAN sync' };
    }
  });

  if (powerMonitor && typeof powerMonitor.on === 'function') {
    powerMonitor.on('resume', () => {
      void LanSyncService.handleNetworkOnline().catch(() => undefined);
    });
  }

  ipcMain.handle(
    'sync:testLanConnection',
    async (_, input?: { hostIp?: string; hostPort?: number }) => {
      try {
        const actor = ActivityLoggerService.getCurrentActor();
        const role = normalizeRole(actor.userRole);
        const res = await LanSyncService.testLanConnection(input?.hostIp, input?.hostPort);
        return { ...res, status: buildSyncStatusSnapshot(role === 'OWNER', companyManager) };
      } catch (err: any) {
        return {
          success: false,
          hostIp: input?.hostIp || '',
          hostPort: Number(input?.hostPort || 47820),
          error: err.message || 'Failed to test LAN connection',
        };
      }
    }
  );

  ipcMain.handle('sync:discoverLanHosts', async () => {
    try {
      LanSyncService.startLanDiscoveryListener();
      return { success: true, hosts: LanSyncService.getDiscoveredHosts() };
    } catch (err: any) {
      return { success: false, hosts: [], error: err.message };
    }
  });

  ipcMain.handle('sync:allowWindowsFirewall', async () => {
    if (process.platform !== 'win32') {
      return { success: false, message: 'Windows Firewall rules apply only on Windows PCs.' };
    }
    const cfg = SecureVaultService.getSyncConfig();
    const port = Number(cfg.lanPort || 47820) || 47820;
    const netshArgs =
      `/c netsh advfirewall firewall delete rule name="BGS Billing LAN Sync (TCP ${port})" >nul 2>&1 & ` +
      `netsh advfirewall firewall add rule name="BGS Billing LAN Sync (TCP ${port})" dir=in action=allow protocol=TCP localport=${port} profile=private,domain & ` +
      `netsh advfirewall firewall delete rule name="BGS Billing LAN Discovery (UDP 47821)" >nul 2>&1 & ` +
      `netsh advfirewall firewall add rule name="BGS Billing LAN Discovery (UDP 47821)" dir=in action=allow protocol=UDP localport=47821 profile=private,domain`;
    const psCmd = `Start-Process -FilePath 'cmd.exe' -ArgumentList '${netshArgs.replace(/'/g, "''")}' -Verb RunAs -Wait -WindowStyle Hidden`;

    return await new Promise<{ success: boolean; message: string }>((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
        { timeout: 60_000 },
        (err) => {
          if (err) {
            resolve({
              success: false,
              message: `Firewall rule update cancelled or failed: ${err.message}`,
            });
          } else {
            resolve({
              success: true,
              message: `Windows Firewall rules enabled for TCP ${port} and UDP 47821 (Private & Domain).`,
            });
          }
        }
      );
    });
  });

  ipcMain.handle('sync:updateConfig', async (_, partial: Partial<SyncDeviceConfig>) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (normalizeRole(actor.userRole) !== 'OWNER') {
        return {
          success: false,
          error: 'Only the Master Owner can modify multi-PC sync modes or topology.',
        };
      }
      const activeCompany = companyManager?.getActiveCompany();
      const next = SecureVaultService.updateSyncConfig({
        ...partial,
        ...(activeCompany?.companyUuid ? { pairedCompanyUuid: activeCompany.companyUuid } : {}),
      });
      if (activeCompany) {
        const nextKind =
          next.syncMode === 'DRIVE_DELTA' || next.syncMode === 'HYBRID'
            ? 'CLOUD_SYNCED'
            : next.syncMode === 'LAN_ONLY'
              ? 'LAN_SYNCED'
              : 'LOCAL_ONLY';
        const nextRole =
          next.syncMode === 'OFFLINE'
            ? 'STANDALONE'
            : next.lanRole === 'CLIENT'
              ? 'CLIENT'
              : 'HOST';
        companyManager?.updateCompanySyncKind(activeCompany.id, nextKind, {
          deviceRole: nextRole,
          ...(nextRole === 'HOST'
            ? { primaryHostDeviceId: DeviceIdentityService.getOrCreateIdentity().deviceUuid }
            : {}),
        });
      }
      await applySyncRuntimeFromConfig();
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Sync & Accounts',
        description: `Updated Multi-PC Sync configuration (Mode: ${next.syncMode}, Role: ${next.lanRole})`,
        entityType: 'sync_config',
      });
      return { success: true, status: buildSyncStatusSnapshot(true, companyManager) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sync:regeneratePin', async () => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (normalizeRole(actor.userRole) !== 'OWNER') {
        return { success: false, error: 'Only the Master Owner can regenerate the LAN Pairing PIN.' };
      }
      SecureVaultService.regenerateLanPairingPin();
      ActivityLoggerService.log({
        actionType: 'UPDATE',
        moduleName: 'Sync & Accounts',
        description: 'Regenerated 6-digit LAN Sync Pairing PIN & Host token',
        entityType: 'sync_config',
      });
      return { success: true, status: buildSyncStatusSnapshot(true, companyManager) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'sync:pairLanHost',
    async (_, input: { hostIp: string; hostPort: number; pairingPin: string; bootstrap?: boolean }) => {
      try {
        const actor = ActivityLoggerService.getCurrentActor();
        if (normalizeRole(actor.userRole) !== 'OWNER') {
          return { success: false, error: 'Only the Master Owner can pair this PC with a LAN Host.' };
        }
        const res = await LanSyncService.pairWithHost(
          input.hostIp.trim(),
          Number(input.hostPort || 47820),
          input.pairingPin.trim(),
          input.bootstrap !== false,
          undefined,
          companyManager
        );
        if (res.success) {
          ActivityLoggerService.log({
            actionType: 'BACKUP',
            moduleName: 'Sync & Accounts',
            description: `Paired as LAN Client with Host ${input.hostIp}:${input.hostPort} (${res.upsertedRows || 0} rows synced)`,
            entityType: 'lan_sync',
          });
        }
        return { ...res, status: buildSyncStatusSnapshot(true, companyManager) };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('sync:getPreSwapSummary', async () => {
    try {
      const activeDbPath = companyManager?.getActiveCompany()?.dbPath;
      const summary = SyncEngineService.getPreSwapSyncSummary(activeDbPath);
      return { success: true, summary };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to inspect pre-swap sync status.' };
    }
  });

  ipcMain.handle('sync:pullBootstrap', async (_, mode?: 'import_new' | 'replace_current') => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      const role = normalizeRole(actor.userRole);
      if (role !== 'OWNER' && role !== 'MANAGER') {
        return { success: false, error: 'Only Owner or Manager can force full company sync.' };
      }
      const resolvedMode: 'import_new' | 'replace_current' =
        mode === 'replace_current' ? 'replace_current' : 'import_new';
      const activeDbPath = companyManager?.getActiveCompany()?.dbPath;
      const res = await LanSyncService.pullBootstrapFromHost(
        undefined,
        activeDbPath,
        resolvedMode,
        companyManager
      );
      return { ...res, status: buildSyncStatusSnapshot(role === 'OWNER', companyManager) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sync:syncNow', async () => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      const role = normalizeRole(actor.userRole);
      if (role !== 'OWNER' && role !== 'MANAGER') {
        return { success: false, error: 'Only Owner or Manager can trigger manual sync.' };
      }
      const cfg = SecureVaultService.getSyncConfig();
      let lanPushed = 0;
      let lanPulled = 0;
      let drivePushed = 0;
      let drivePulled = 0;

      if ((cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID') && cfg.lanRole === 'CLIENT') {
        const exchange = await LanSyncService.runClientHttpDeltaExchange();
        lanPushed = exchange.pushed;
        lanPulled = exchange.pulled;
        if (!exchange.ok && cfg.syncMode === 'LAN_ONLY') {
          return {
            success: false,
            error: LanSyncService.getLanRuntimeState().clientError || 'Unable to reach LAN Host PC.',
            status: buildSyncStatusSnapshot(role === 'OWNER', companyManager),
          };
        }
      } else if ((cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID') && cfg.lanRole === 'HOST') {
        const pendingLan = SyncEngineService.getPendingOutboxEvents('lan', 200);
        LanSyncService.broadcastEventsToClients(pendingLan);
        lanPushed = pendingLan.length;
      }

      if (cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID') {
        const driveRes = await DriveDeltaSyncService.syncDeltaCycle();
        drivePushed = driveRes.pushedCount;
        drivePulled = driveRes.pulledCount;
        if (driveRes.error) {
          return {
            success: false,
            error: driveRes.error,
            status: buildSyncStatusSnapshot(role === 'OWNER', companyManager),
          };
        }
      }

      return {
        success: true,
        lanPushed,
        lanPulled,
        drivePushed,
        drivePulled,
        status: buildSyncStatusSnapshot(role === 'OWNER'),
      };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sync:revokePeerAccess', async (_, deviceId: string, ownerPin?: string) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (normalizeRole(actor.userRole) !== 'OWNER' && !ownerPin) {
        return { success: false, error: 'Only the Master Owner (or verified Owner PIN) can revoke connected terminal access.' };
      }
      LanSyncService.revokeClientAccess(deviceId, undefined, ownerPin);
      const cfg = SecureVaultService.getSyncConfig();
      if (cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID') {
        void DriveDeltaSyncService.syncDeltaCycle().catch(() => undefined);
      }
      ActivityLoggerService.log({
        actionType: 'AUTH',
        moduleName: 'Sync & Accounts',
        description: `Revoked sync access & triggered remote wipe for terminal ${deviceId}`,
        entityType: 'sync_peer',
        entityId: deviceId,
      });
      return { success: true, status: buildSyncStatusSnapshot(true, companyManager) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('sync:discoverCloudCompanies', async () => {
    try {
      const companies = await DriveDeltaSyncService.discoverCloudCompanies(companyManager);
      return { success: true, companies };
    } catch (err: any) {
      return { success: false, companies: [], error: err.message };
    }
  });

  ipcMain.handle(
    'sync:joinCloudCompany',
    async (_, payload: { company: DiscoveredCloudCompany; mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST' }) => {
      try {
        if (!companyManager) {
          return { success: false, error: 'CompanyManager unavailable.' };
        }
        const res = await DriveDeltaSyncService.joinOrPromoteCloudCompany(
          payload.company,
          payload.mode,
          companyManager
        );
        if (res.success) {
          const { emitCloudProgress } = require('../services/drive-delta-sync.service');
          emitCloudProgress('LAUNCH', 100, 'Ready');
        }
        return { ...res, status: buildSyncStatusSnapshot(true, companyManager) };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );
}
