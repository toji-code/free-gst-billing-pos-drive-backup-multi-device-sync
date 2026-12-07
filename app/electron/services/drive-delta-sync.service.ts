import crypto from 'crypto';
import { getDatabaseConnection, hasActiveDatabaseConnection, SQLiteConnection } from '../db/connection';
import { CompanyManager } from '../main/company-manager';
import { DeviceIdentityService } from '../main/device-identity';
import { buildDriveMultipartBody } from './google-drive-backup.service';
import { SecureVaultService } from './secure-vault.service';
import { FullCompanySnapshot, SyncEngineService, syncEventBus } from './sync-engine.service';
import { DiscoveredCloudCompany, SyncOutboxEvent } from '../../src/types/sync';

const LIVE_SYNC_ROOT_FOLDER = 'BGS_Live_Sync';

export interface DriveDeltaPacket {
  schemaVersion: number;
  deviceId: string;
  deviceName: string;
  companySlug: string;
  generatedAtUtc: string;
  checksumSha256: string;
  events: SyncOutboxEvent[];
}

export class DriveDeltaSyncService {
  private static pollTimer: NodeJS.Timeout | null = null;
  private static isSyncing = false;
  private static lastError: string | null = null;
  private static cachedCompanyFolderMap: Map<string, string> = new Map();

  public static buildCompanySlug(companyName: string): string {
    return (
      String(companyName || 'company')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'default_company'
    );
  }

  public static serializeDeltaPacket(
    events: SyncOutboxEvent[],
    companySlug: string
  ): DriveDeltaPacket {
    const cfg = SecureVaultService.getSyncConfig();
    const eventsStr = JSON.stringify(events);
    const checksumSha256 = crypto.createHash('sha256').update(eventsStr).digest('hex');
    return {
      schemaVersion: 1,
      deviceId: cfg.deviceId,
      deviceName: cfg.deviceName,
      companySlug,
      generatedAtUtc: new Date().toISOString(),
      checksumSha256,
      events,
    };
  }

  private static async findOrCreateDriveFolder(
    token: string,
    name: string,
    parentId?: string
  ): Promise<string> {
    const parentCond = parentId ? `'${parentId}' in parents and ` : '';
    const q = `${parentCond}name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const listRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const listJson = (await listRes.json()) as any;
    if (!listRes.ok) {
      throw new Error(listJson?.error?.message || `Drive folder query failed (HTTP ${listRes.status})`);
    }
    if (Array.isArray(listJson.files) && listJson.files.length > 0) {
      return String(listJson.files[0].id);
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    const createJson = (await createRes.json()) as any;
    if (!createRes.ok || !createJson.id) {
      throw new Error(createJson?.error?.message || `Failed to create Drive folder ${name}`);
    }
    return String(createJson.id);
  }

  private static async ensureLiveSyncFolder(token: string, folderKey: string): Promise<string> {
    const cached = this.cachedCompanyFolderMap.get(folderKey);
    if (cached) return cached;

    const rootId = await this.findOrCreateDriveFolder(token, LIVE_SYNC_ROOT_FOLDER);
    const subId = await this.findOrCreateDriveFolder(token, folderKey, rootId);
    this.cachedCompanyFolderMap.set(folderKey, subId);
    return subId;
  }

  private static async upsertJsonFileInFolder(
    token: string,
    folderId: string,
    fileName: string,
    payload: unknown
  ): Promise<void> {
    const q = `'${folderId}' in parents and name = '${fileName}' and trashed = false`;
    const listRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const listJson = (await listRes.json().catch(() => ({}))) as any;
    const existingId = Array.isArray(listJson.files) && listJson.files[0]?.id ? String(listJson.files[0].id) : '';
    const buffer = Buffer.from(JSON.stringify(payload), 'utf-8');

    if (existingId) {
      await fetch(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=media`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: new Uint8Array(buffer),
      });
      return;
    }

    const { boundary, body } = buildDriveMultipartBody(
      { name: fileName, parents: [folderId], mimeType: 'application/json' },
      buffer,
      'application/json'
    );
    await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(body),
    });
  }

  public static async writeHostLeaseLock(
    token: string,
    folderId: string,
    meta: { companyUuid: string; companyName: string; gstin?: string; state?: string }
  ): Promise<void> {
    const identity = DeviceIdentityService.getOrCreateIdentity();
    const cfg = SecureVaultService.getSyncConfig();
    await this.upsertJsonFileInFolder(token, folderId, 'host_lock.json', {
      companyUuid: meta.companyUuid,
      companyName: meta.companyName,
      gstin: meta.gstin || '',
      state: meta.state || '29-Karnataka',
      hostDeviceId: identity.deviceUuid,
      hostName: identity.deviceName || cfg.deviceName,
      hostMachineFingerprint: identity.machineFingerprint,
      heartbeatMs: Date.now(),
      updatedAtUtc: new Date().toISOString(),
    });
  }

  public static async discoverCloudCompanies(
    companyManager?: CompanyManager
  ): Promise<DiscoveredCloudCompany[]> {
    const tokens = SecureVaultService.getGoogleTokens();
    if (!tokens?.access_token && !tokens?.refresh_token) return [];
    const accessToken = await SecureVaultService.getValidGoogleAccessToken();

    const rootQ = `name = '${LIVE_SYNC_ROOT_FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const rootRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(rootQ)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const rootJson = (await rootRes.json().catch(() => ({}))) as any;
    const rootId = rootJson?.files?.[0]?.id;
    if (!rootId) return [];

    const foldersQ = `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const foldersRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(foldersQ)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const foldersJson = (await foldersRes.json().catch(() => ({}))) as any;
    const folders = Array.isArray(foldersJson?.files) ? foldersJson.files : [];
    const localUuids = new Set(
      (companyManager?.listCompanies() || [])
        .filter((c) => !c.isFiscalArchive && c.companyUuid)
        .map((c) => c.companyUuid!)
    );

    const out: DiscoveredCloudCompany[] = [];
    for (const folder of folders) {
      const fId = String(folder.id);
      const lockQ = `'${fId}' in parents and name = 'host_lock.json' and trashed = false`;
      const lockListRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(lockQ)}&fields=files(id)&spaces=drive`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const lockList = (await lockListRes.json().catch(() => ({}))) as any;
      const lockFileId = lockList?.files?.[0]?.id;
      let lockData: any = null;
      if (lockFileId) {
        const dlRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(lockFileId)}?alt=media`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (dlRes.ok) {
          lockData = await dlRes.json().catch(() => null);
        }
      }
      const companyUuid = String(lockData?.companyUuid || folder.name || '').trim();
      if (!companyUuid) continue;
      const heartbeatMs = Number(lockData?.heartbeatMs || 0);
      const matchesThisPc = DeviceIdentityService.isMatchingHostLock(lockData);
      if (matchesThisPc && companyManager) {
        const existingLocal = companyManager
          .listCompanies()
          .find((c) => !c.isFiscalArchive && c.companyUuid === companyUuid);
        if (existingLocal && existingLocal.deviceRole !== 'HOST') {
          companyManager.updateCompanyRole(
            existingLocal.id,
            'HOST',
            tokens?.email,
            DeviceIdentityService.getOrCreateIdentity().deviceUuid
          );
        }
      }

      out.push({
        companyUuid,
        companySlug: String(folder.name || companyUuid),
        companyName: String(lockData?.companyName || folder.name || 'Cloud Company'),
        gstin: lockData?.gstin || undefined,
        state: lockData?.state || undefined,
        hostDeviceId: lockData?.hostDeviceId || undefined,
        hostName: lockData?.hostName || undefined,
        hostMachineFingerprint: lockData?.hostMachineFingerprint || undefined,
        heartbeatMs: heartbeatMs || undefined,
        folderId: fId,
        isPrimaryHostAlive: heartbeatMs > 0 && Date.now() - heartbeatMs < 180_000,
        alreadyOnPc: localUuids.has(companyUuid),
        isCurrentPcPrimaryHost: matchesThisPc,
      });
    }
    return out;
  }

  public static async joinOrPromoteCloudCompany(
    company: DiscoveredCloudCompany,
    mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST',
    companyManager: CompanyManager
  ): Promise<{ success: boolean; upsertedRows: number; error?: string }> {
    const token = await SecureVaultService.getValidGoogleAccessToken();
    const identity = DeviceIdentityService.getOrCreateIdentity();
    const isMatchedPrimaryHost = DeviceIdentityService.isMatchingHostLock(company);
    const effectiveMode: 'JOIN_TERMINAL' | 'PROMOTE_HOST' = isMatchedPrimaryHost ? 'PROMOTE_HOST' : mode;
    const isClient = effectiveMode === 'JOIN_TERMINAL';

    const ws = await companyManager.findOrCreateIsolatedWorkspaceForUuid({
      companyUuid: company.companyUuid,
      companyName: company.companyName,
      state: company.state || '29-Karnataka',
      gstin: company.gstin || '',
      deviceRole: isClient ? 'CLIENT' : 'HOST',
      syncKind: 'CLOUD_SYNCED',
      primaryHostDeviceId: isClient ? company.hostDeviceId : identity.deviceUuid,
      googleEmail: SecureVaultService.getGoogleTokens()?.email,
    });

    const curCfg = SecureVaultService.getSyncConfig();
    const assignedPrefix =
      isClient && !curCfg.terminalPrefix
        ? `T${Math.floor(2 + Math.random() * 8)}-`
        : curCfg.terminalPrefix;

    SecureVaultService.updateSyncConfig({
      syncMode: curCfg.syncMode === 'HYBRID' ? 'HYBRID' : 'DRIVE_DELTA',
      lanRole: isClient ? 'CLIENT' : 'HOST',
      terminalPrefix: assignedPrefix,
      pairedCompanyUuid: company.companyUuid,
      autoSyncOnStartup: true,
    });

    let upsertedRows = 0;
    const snapQ = `'${company.folderId}' in parents and name = 'company_snapshot.json' and trashed = false`;
    const snapListRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(snapQ)}&fields=files(id)&spaces=drive`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const snapList = (await snapListRes.json().catch(() => ({}))) as any;
    const snapFileId = snapList?.files?.[0]?.id;
    if (snapFileId) {
      const dlRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(snapFileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (dlRes.ok) {
        const snapshot = (await dlRes.json()) as FullCompanySnapshot;
        const applied = await SyncEngineService.applyFullCompanySnapshotAtomic(snapshot, ws.dbPath);
        upsertedRows = applied.upsertedRows;
      }
    }

    if (!isClient) {
      await this.writeHostLeaseLock(token, company.folderId, {
        companyUuid: company.companyUuid,
        companyName: company.companyName,
        gstin: company.gstin,
        state: company.state,
      });
    }

    const cycleRes = await this.syncDeltaCycle(getDatabaseConnection());
    return {
      success: !cycleRes.error,
      upsertedRows: upsertedRows + cycleRes.pulledCount,
      error: cycleRes.error,
    };
  }

  public static async syncDeltaCycle(conn?: SQLiteConnection): Promise<{
    pushedCount: number;
    pulledCount: number;
    error?: string;
  }> {
    if (this.isSyncing) return { pushedCount: 0, pulledCount: 0 };
    this.isSyncing = true;
    try {
      const db = conn || getDatabaseConnection();
      const cfg = SecureVaultService.getSyncConfig();
      const identity = DeviceIdentityService.getOrCreateIdentity();
      const tokens = SecureVaultService.getGoogleTokens();
      if (!tokens?.access_token && !tokens?.refresh_token) {
        this.lastError = 'Google Account is not signed in yet.';
        return { pushedCount: 0, pulledCount: 0, error: this.lastError };
      }

      const token = await SecureVaultService.getValidGoogleAccessToken();
      const firm = db
        .prepare('SELECT firm_name, firm_gstin_number, firm_state FROM kb_firms WHERE firm_id = 1')
        .get() as any;
      let companyUuid = '';
      try {
        const uuidRow = db
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
          .get() as any;
        companyUuid = String(uuidRow?.setting_value || '').trim();
      } catch {}
      const companySlug = this.buildCompanySlug(firm?.firm_name || 'company');
      const folderKey = companyUuid || companySlug;
      const folderId = await this.ensureLiveSyncFolder(token, folderKey);

      // Silently auto-recognize this PC if existing cloud host_lock.json matches our deviceUuid/fingerprint
      if (companyUuid && cfg.lanRole !== 'HOST') {
        try {
          const lockQ = `'${folderId}' in parents and name = 'host_lock.json' and trashed = false`;
          const lr = await fetch(
            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(lockQ)}&fields=files(id)&spaces=drive`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const lj = (await lr.json().catch(() => ({}))) as any;
          const lfId = lj?.files?.[0]?.id;
          if (lfId) {
            const dl = await fetch(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(lfId)}?alt=media`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            if (dl.ok) {
              const lockData = (await dl.json().catch(() => null)) as any;
              if (DeviceIdentityService.isMatchingHostLock(lockData)) {
                SecureVaultService.updateSyncConfig({ lanRole: 'HOST', pairedCompanyUuid: companyUuid });
                cfg.lanRole = 'HOST';
              }
            }
          }
        } catch {
          // ignore lock check errors
        }
      }

      if (cfg.lanRole === 'HOST' && companyUuid) {
        try {
          db.prepare(
            `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('primary_host_device_id', ?)
             ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
          ).run(identity.deviceUuid);
        } catch {}
        void this.writeHostLeaseLock(token, folderId, {
          companyUuid,
          companyName: String(firm?.firm_name || 'Company'),
          gstin: firm?.firm_gstin_number || '',
          state: firm?.firm_state || '29-Karnataka',
        }).catch(() => undefined);
      }

      // 1. Push unsynced local mutations (drive_synced = 0)
      let pushedCount = 0;
      const pending = SyncEngineService.getPendingOutboxEvents('drive', 200, db);
      if (pending.length > 0) {
        if (cfg.lanRole === 'HOST') {
          try {
            const snap = SyncEngineService.exportFullCompanySnapshot(db);
            await this.upsertJsonFileInFolder(token, folderId, 'company_snapshot.json', snap);
          } catch {}
        }
        const packet = this.serializeDeltaPacket(pending, companySlug);
        const fileName = `delta_${cfg.deviceId.slice(0, 8)}_${Date.now()}_${pending.length}.json`;
        const buffer = Buffer.from(JSON.stringify(packet), 'utf-8');
        const metadata = {
          name: fileName,
          parents: [folderId],
          mimeType: 'application/json',
          appProperties: {
            deviceId: cfg.deviceId,
            deviceName: cfg.deviceName.slice(0, 64),
            checksumSha256: packet.checksumSha256,
            generatedAtUtc: packet.generatedAtUtc,
          },
        };
        const { boundary, body } = buildDriveMultipartBody(metadata, buffer, 'application/json');
        const upRes = await fetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': `multipart/related; boundary=${boundary}`,
            },
            body: new Uint8Array(body),
          }
        );
        if (!upRes.ok) {
          const errJson = (await upRes.json().catch(() => ({}))) as any;
          throw new Error(errJson?.error?.message || `Drive delta upload failed (HTTP ${upRes.status})`);
        }
        SyncEngineService.markOutboxSynced(
          'drive',
          pending.map((p) => p.event_uuid),
          db
        );
        pushedCount = pending.length;
      }

      // 2. Pull delta packets from other devices created after cursor
      let pulledCount = 0;
      const cursor = cfg.lastDriveDeltaCursorUtc || '';
      const q = `'${folderId}' in parents and trashed = false`;
      const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=createdTime%20asc&fields=files(id,name,createdTime,appProperties)&pageSize=100`;
      const listRes = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const listJson = (await listRes.json()) as any;
      if (!listRes.ok) {
        throw new Error(listJson?.error?.message || `Failed listing Drive delta files (HTTP ${listRes.status})`);
      }

      const files = Array.isArray(listJson.files) ? listJson.files : [];
      let latestCursor = cursor;
      const compactionThresholdMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

      for (const f of files) {
        const fName = String(f.name || '');
        if (!fName.startsWith('delta_')) continue;

        const createdTime = String(f.createdTime || '');
        const createdMs = Date.parse(createdTime);
        if (!Number.isNaN(createdMs) && createdMs < compactionThresholdMs) {
          // Prune expired delta packet >7 days old cleanly
          await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => undefined);
          continue;
        }

        if (f.appProperties?.deviceId === cfg.deviceId) continue;
        if (cursor && createdTime && createdTime <= cursor) continue;

        const dlRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!dlRes.ok) continue;

        const packet = (await dlRes.json()) as DriveDeltaPacket;
        if (!Array.isArray(packet?.events)) continue;

        const expectedHash = crypto.createHash('sha256').update(JSON.stringify(packet.events)).digest('hex');
        if (packet.checksumSha256 && packet.checksumSha256 !== expectedHash) {
          continue;
        }

        const res = SyncEngineService.applyRemoteSyncBatch(
          packet.events,
          {
            deviceId: packet.deviceId || f.appProperties?.deviceId || 'drive-peer',
            deviceName: packet.deviceName || f.appProperties?.deviceName || 'Remote PC',
            transport: 'DRIVE',
          },
          db
        );
        pulledCount += res.applied;
        if (createdTime && (!latestCursor || createdTime > latestCursor)) {
          latestCursor = createdTime;
        }
      }

      SecureVaultService.updateSyncConfig({
        ...(latestCursor ? { lastDriveDeltaCursorUtc: latestCursor } : {}),
        lastSuccessfulSyncUtc: new Date().toISOString(),
      });

      this.lastError = null;
      syncEventBus.emit('status-changed');
      return { pushedCount, pulledCount };
    } catch (err: any) {
      this.lastError = err?.message || 'Google Drive delta sync error';
      syncEventBus.emit('status-changed');
      return { pushedCount: 0, pulledCount: 0, error: this.lastError ?? undefined };
    } finally {
      this.isSyncing = false;
    }
  }

  public static startPolling(): void {
    this.stopPolling();
    const cfg = SecureVaultService.getSyncConfig();
    if (cfg.syncMode !== 'DRIVE_DELTA' && cfg.syncMode !== 'HYBRID') return;
    if (!hasActiveDatabaseConnection()) return;

    const intervalMs = Math.max(5, Number(cfg.drivePollIntervalSec || 10)) * 1000;
    void this.syncDeltaCycle();
    this.pollTimer = setInterval(() => {
      void this.syncDeltaCycle();
    }, intervalMs);
    syncEventBus.emit('status-changed');
  }

  public static stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    syncEventBus.emit('status-changed');
  }

  public static getRuntimeState(): {
    pollingActive: boolean;
    lastSyncUtc: string | null;
    lastError: string | null;
  } {
    const cfg = SecureVaultService.getSyncConfig();
    return {
      pollingActive: Boolean(this.pollTimer),
      lastSyncUtc: cfg.lastSuccessfulSyncUtc || null,
      lastError: this.lastError,
    };
  }
}
