import { fetchWithTimeout } from '../utils/fetch-with-timeout';
import crypto from 'crypto';
import { getDatabaseConnection, hasActiveDatabaseConnection, SQLiteConnection } from '../db/connection';
import { CompanyManager } from '../main/company-manager';
import { DeviceIdentityService } from '../main/device-identity';
import { buildDriveMultipartBody } from './google-drive-backup.service';
import { SecureVaultService } from './secure-vault.service';
import { SecurityService } from './security.service';
import { FullCompanySnapshot, SyncEngineService, syncEventBus, withSyncBatchLock } from './sync-engine.service';
import { DiscoveredCloudCompany, SyncOutboxEvent } from '../../src/types/sync';

const LIVE_SYNC_ROOT_FOLDER = 'BGS_Live_Sync';
const TOMBSTONE_FILE_NAME = 'deleted_companies.json';

export interface CloudProgressPayload {
  phase: 'DISCOVERY' | 'LAUNCH';
  percent: number;
  message: string;
}

export function emitCloudProgress(
  phase: 'DISCOVERY' | 'LAUNCH',
  percent: number,
  message: string
): void {
  syncEventBus.emit('cloud-progress', { phase, percent, message } satisfies CloudProgressPayload);
}

export interface DeletedCompanyTombstone {
  companyUuid: string;
  companyName: string;
  slug: string;
  deletedAt: string;
}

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
    const listRes = await fetchWithTimeout(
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

    const createRes = await fetchWithTimeout('https://www.googleapis.com/drive/v3/files?fields=id,name', {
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
    const listRes = await fetchWithTimeout(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const listJson = (await listRes.json().catch(() => ({}))) as any;
    const existingId = Array.isArray(listJson.files) && listJson.files[0]?.id ? String(listJson.files[0].id) : '';
    const buffer = Buffer.from(JSON.stringify(payload), 'utf-8');

    if (existingId) {
      await fetchWithTimeout(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingId)}?uploadType=media`, {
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
    await fetchWithTimeout('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: new Uint8Array(body),
    });
  }

  public static async upsertCloudCompanyManifest(
    token: string,
    folderId: string,
    meta: {
      companyUuid: string;
      companyName: string;
      gstin?: string;
      state?: string;
      phone?: string;
      revokedDeviceIds?: string[];
      policyVersion?: number;
      lockMode?: string;
    }
  ): Promise<void> {
    await this.upsertJsonFileInFolder(token, folderId, 'manifest.json', {
      schema: 'bgs-sync-manifest-v1',
      companyUuid: meta.companyUuid,
      companyName: meta.companyName,
      gstin: meta.gstin || '',
      state: meta.state || '29-Karnataka',
      phone: meta.phone || '',
      ...(Array.isArray(meta.revokedDeviceIds) ? { revokedDeviceIds: meta.revokedDeviceIds } : {}),
      ...(meta.policyVersion ? { policyVersion: meta.policyVersion } : {}),
      ...(meta.lockMode ? { lockMode: meta.lockMode } : {}),
      updatedAtUtc: new Date().toISOString(),
    });
  }

  public static async writeHostLeaseLock(
    token: string,
    folderId: string,
    meta: {
      companyUuid: string;
      companyName: string;
      gstin?: string;
      state?: string;
      phone?: string;
      revokedDeviceIds?: string[];
      policyVersion?: number;
      lockMode?: string;
    }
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
    await this.upsertCloudCompanyManifest(token, folderId, meta);
  }

  private static async deleteDriveResource(token: string, fileId: string): Promise<void> {
    const res = await fetchWithTimeout(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!res.ok && res.status !== 204 && res.status !== 404) {
      await fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trashed: true }),
      }).catch(() => undefined);
    }
  }

  private static async readDeletedTombstonesFromDrive(
    token: string,
    rootId: string
  ): Promise<DeletedCompanyTombstone[]> {
    try {
      const q = `'${rootId}' in parents and name = '${TOMBSTONE_FILE_NAME}' and trashed = false`;
      const listRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!listRes.ok) return [];
      const listJson = (await listRes.json().catch(() => ({}))) as any;
      const fileId = listJson?.files?.[0]?.id;
      if (!fileId) return [];
      const dlRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!dlRes.ok) return [];
      const parsed = (await dlRes.json().catch(() => null)) as any;
      return Array.isArray(parsed?.companies) ? parsed.companies : [];
    } catch {
      return [];
    }
  }

  private static mergeTombstones(
    ...lists: DeletedCompanyTombstone[][]
  ): DeletedCompanyTombstone[] {
    const byKey = new Map<string, DeletedCompanyTombstone>();
    for (const list of lists) {
      for (const item of list) {
        if (!item) continue;
        const uuid = String(item.companyUuid || '').trim();
        const name = String(item.companyName || '').trim();
        const slug = String(item.slug || this.buildCompanySlug(name)).trim().toLowerCase();
        const key = uuid || slug;
        if (!key) continue;
        const prev = byKey.get(key);
        if (!prev || String(item.deletedAt || '') > String(prev.deletedAt || '')) {
          byKey.set(key, {
            companyUuid: uuid,
            companyName: name,
            slug,
            deletedAt: item.deletedAt || new Date().toISOString(),
          });
        }
      }
    }
    return Array.from(byKey.values());
  }

  /**
   * Immediately propagates a local company rename / GSTIN / state edit to /BGS_Live_Sync/<company_uuid>/
   * (`manifest.json` + `host_lock.json`), migrating legacy slug folders cleanly and deleting stale duplicates.
   */
  public static async syncRenamedCompanyMetadata(meta: {
    companyUuid?: string;
    oldName?: string;
    companyName: string;
    gstin?: string;
    state?: string;
    phone?: string;
  }): Promise<void> {
    try {
      const tokens = SecureVaultService.getGoogleTokens();
      if (!tokens?.access_token && !tokens?.refresh_token) return;
      const accessToken = await SecureVaultService.getValidGoogleAccessToken();
      if (!meta.companyUuid) return;

      const rootQ = `name = '${LIVE_SYNC_ROOT_FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const rootRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(rootQ)}&fields=files(id)&spaces=drive`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const rootJson = (await rootRes.json().catch(() => ({}))) as any;
      const rootId = rootJson?.files?.[0]?.id;
      if (!rootId) return;

      const foldersQ = `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const foldersRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(foldersQ)}&fields=files(id,name)&spaces=drive`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const foldersJson = (await foldersRes.json().catch(() => ({}))) as any;
      const folders = Array.isArray(foldersJson?.files) ? foldersJson.files : [];

      const oldSlug = meta.oldName ? this.buildCompanySlug(meta.oldName) : '';
      const newSlug = this.buildCompanySlug(meta.companyName);

      const inspected: Array<{ id: string; name: string; matchesUuid: boolean; matchesLegacySlug: boolean; lockData: any }> = [];

      for (const folder of folders) {
        const fName = String(folder.name || '');
        const fId = String(folder.id || '');
        if (!fId) continue;

        let matchesUuid = fName === meta.companyUuid;
        let lockData: any = null;
        if (!matchesUuid) {
          const lockQ = `'${fId}' in parents and (name = 'host_lock.json' or name = 'manifest.json') and trashed = false`;
          const lockRes = await fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(lockQ)}&fields=files(id,name)&spaces=drive`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          const lockJson = (await lockRes.json().catch(() => ({}))) as any;
          const filesArr: Array<{ id: string; name: string }> = Array.isArray(lockJson?.files) ? lockJson.files : [];
          const targetMetaId =
            filesArr.find((f) => f.name === 'host_lock.json')?.id ||
            filesArr.find((f) => f.name === 'manifest.json')?.id;
          if (targetMetaId) {
            const dl = await fetchWithTimeout(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(targetMetaId)}?alt=media`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (dl.ok) {
              lockData = await dl.json().catch(() => null);
              if (lockData?.companyUuid === meta.companyUuid) {
                matchesUuid = true;
              }
            }
          }
        }

        const matchesLegacySlug = Boolean(
          !matchesUuid &&
            ((oldSlug && fName.toLowerCase() === oldSlug.toLowerCase()) ||
              (newSlug && fName.toLowerCase() === newSlug.toLowerCase()))
        );

        if (matchesUuid || matchesLegacySlug) {
          inspected.push({ id: fId, name: fName, matchesUuid, matchesLegacySlug, lockData });
        }
      }

      if (inspected.length === 0) return;

      // Pick canonical UUID folder (or first matching folder to promote to companyUuid)
      const canonical =
        inspected.find((x) => x.name === meta.companyUuid) ||
        inspected.find((x) => x.matchesUuid) ||
        inspected[0];

      if (canonical.name !== meta.companyUuid) {
        await fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(canonical.id)}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: meta.companyUuid }),
        }).catch(() => undefined);
      }

      await this.upsertCloudCompanyManifest(accessToken, canonical.id, {
        companyUuid: meta.companyUuid,
        companyName: meta.companyName,
        gstin: meta.gstin,
        state: meta.state,
        phone: meta.phone,
      });

      const donorLock = canonical.lockData || inspected.find((x) => x.lockData)?.lockData;
      if (donorLock) {
        await this.upsertJsonFileInFolder(accessToken, canonical.id, 'host_lock.json', {
          ...donorLock,
          companyUuid: meta.companyUuid,
          companyName: meta.companyName,
          gstin: meta.gstin ?? donorLock.gstin ?? '',
          state: meta.state ?? donorLock.state ?? '29-Karnataka',
          updatedAtUtc: new Date().toISOString(),
        });
      } else {
        await this.writeHostLeaseLock(accessToken, canonical.id, {
          companyUuid: meta.companyUuid,
          companyName: meta.companyName,
          gstin: meta.gstin,
          state: meta.state,
          phone: meta.phone,
        });
      }

      // Delete any stale legacy slug folders or duplicate UUID folders on Drive
      for (const extra of inspected) {
        if (extra.id === canonical.id) continue;
        await this.deleteDriveResource(accessToken, extra.id).catch(() => undefined);
      }

      this.cachedCompanyFolderMap.set(meta.companyUuid, canonical.id);
      if (oldSlug) this.cachedCompanyFolderMap.delete(oldSlug);
      if (newSlug) this.cachedCompanyFolderMap.delete(newSlug);
    } catch (err) {
      console.warn('[DriveDeltaSync] Could not propagate company rename to Drive:', err);
    }
  }

  /**
   * Permanently removes a deleted company's /BGS_Live_Sync/<company_uuid>/ folder (plus any legacy
   * slug folders) and writes deleted_companies.json tombstone to Drive so it never ghosts back.
   */
  public static async purgeDeletedCompanyFromCloud(
    target: { companyUuid: string; companyName: string },
    localTombstones: DeletedCompanyTombstone[] = []
  ): Promise<void> {
    try {
      const tokens = SecureVaultService.getGoogleTokens();
      if (!tokens?.access_token && !tokens?.refresh_token) return;
      const accessToken = await SecureVaultService.getValidGoogleAccessToken();

      const rootId = await this.findOrCreateDriveFolder(accessToken, LIVE_SYNC_ROOT_FOLDER);
      const targetSlug = this.buildCompanySlug(target.companyName);
      const targetNameNorm = target.companyName.trim().toLowerCase();

      const remoteTombstones = await this.readDeletedTombstonesFromDrive(accessToken, rootId);
      const merged = this.mergeTombstones(remoteTombstones, localTombstones, [
        {
          companyUuid: target.companyUuid,
          companyName: target.companyName,
          slug: targetSlug,
          deletedAt: new Date().toISOString(),
        },
      ]);
      await this.upsertJsonFileInFolder(accessToken, rootId, TOMBSTONE_FILE_NAME, {
        schema: 'bgs-deleted-tombstones-v1',
        updatedAtUtc: new Date().toISOString(),
        companies: merged,
      });

      const foldersQ = `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const foldersRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(foldersQ)}&fields=files(id,name)&spaces=drive`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const foldersJson = (await foldersRes.json().catch(() => ({}))) as any;
      const folders = Array.isArray(foldersJson?.files) ? foldersJson.files : [];

      for (const folder of folders) {
        const fId = String(folder.id || '');
        const fName = String(folder.name || '').trim();
        if (!fId) continue;

        let shouldDelete =
          (target.companyUuid && fName === target.companyUuid) ||
          (targetSlug && fName.toLowerCase() === targetSlug.toLowerCase()) ||
          (targetNameNorm && fName.toLowerCase() === targetNameNorm);

        if (!shouldDelete) {
          const metaQ = `'${fId}' in parents and (name = 'manifest.json' or name = 'host_lock.json') and trashed = false`;
          const metaRes = await fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(metaQ)}&fields=files(id,name)&spaces=drive`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          const metaJson = (await metaRes.json().catch(() => ({}))) as any;
          const filesArr: Array<{ id: string; name: string }> = Array.isArray(metaJson?.files) ? metaJson.files : [];
          for (const mf of filesArr) {
            const dl = await fetchWithTimeout(
              `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(mf.id)}?alt=media`,
              { headers: { Authorization: `Bearer ${accessToken}` } }
            );
            if (!dl.ok) continue;
            const parsed = (await dl.json().catch(() => null)) as any;
            if (
              (target.companyUuid && parsed?.companyUuid === target.companyUuid) ||
              (targetNameNorm && String(parsed?.companyName || '').trim().toLowerCase() === targetNameNorm)
            ) {
              shouldDelete = true;
              break;
            }
          }
        }

        if (shouldDelete) {
          await this.deleteDriveResource(accessToken, fId);
        }
      }

      if (target.companyUuid) this.cachedCompanyFolderMap.delete(target.companyUuid);
      if (targetSlug) this.cachedCompanyFolderMap.delete(targetSlug);
    } catch (err) {
      console.warn('[DriveDeltaSync] Could not purge deleted company from Drive:', err);
    }
  }

  public static async discoverCloudCompanies(
    companyManager?: CompanyManager
  ): Promise<DiscoveredCloudCompany[]> {
    const tokens = SecureVaultService.getGoogleTokens();
    if (!tokens?.access_token && !tokens?.refresh_token) return [];
    const accessToken = await SecureVaultService.getValidGoogleAccessToken();

    emitCloudProgress('DISCOVERY', 40, 'Scanning /BGS_Live_Sync/ cloud workspaces...');

    const rootQ = `name = '${LIVE_SYNC_ROOT_FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const rootRes = await fetchWithTimeout(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(rootQ)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const rootJson = (await rootRes.json().catch(() => ({}))) as any;
    const rootId = rootJson?.files?.[0]?.id;
    if (!rootId) return [];

    const foldersQ = `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const foldersRes = await fetchWithTimeout(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(foldersQ)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const foldersJson = (await foldersRes.json().catch(() => ({}))) as any;
    const folders = Array.isArray(foldersJson?.files) ? foldersJson.files : [];
    const localCompanies = (companyManager?.listCompanies() || []).filter(
      (c) => !c.isFiscalArchive && !c.parentCompanyId
    );
    const localUuids = new Set(localCompanies.map((c) => c.companyUuid).filter(Boolean) as string[]);
    const localNames = new Set(localCompanies.map((c) => c.name.trim().toLowerCase()));

    const localTombstones = companyManager?.getDeletedCompanyTombstones?.() || [];
    const driveTombstones = await this.readDeletedTombstonesFromDrive(accessToken, rootId);
    const allTombstones = this.mergeTombstones(localTombstones, driveTombstones);
    emitCloudProgress('DISCOVERY', 70, 'Filtering tombstones & checking host locks...');
    const deletedUuids = new Set(
      allTombstones.map((t) => t.companyUuid).filter(Boolean)
    );
    const deletedSlugs = new Set(
      allTombstones
        .map((t) => (t.slug || this.buildCompanySlug(t.companyName)).toLowerCase())
        .filter(Boolean)
    );
    const deletedNames = new Set(
      allTombstones.map((t) => t.companyName.trim().toLowerCase()).filter(Boolean)
    );

    const dedupedByUuid = new Map<string, DiscoveredCloudCompany>();
    for (const folder of folders) {
      const fId = String(folder.id);
      const metaQ = `'${fId}' in parents and (name = 'host_lock.json' or name = 'manifest.json') and trashed = false`;
      const metaListRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(metaQ)}&fields=files(id,name)&spaces=drive`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const metaList = (await metaListRes.json().catch(() => ({}))) as any;
      const filesArr: Array<{ id: string; name: string }> = Array.isArray(metaList?.files)
        ? metaList.files
        : [];
      const lockFileId = filesArr.find((f) => f.name === 'host_lock.json')?.id;
      const manifestFileId = filesArr.find((f) => f.name === 'manifest.json')?.id;

      let lockData: any = null;
      let manifestData: any = null;
      if (lockFileId) {
        const dlRes = await fetchWithTimeout(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(lockFileId)}?alt=media`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (dlRes.ok) lockData = await dlRes.json().catch(() => null);
      }
      if (manifestFileId) {
        const dlRes = await fetchWithTimeout(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(manifestFileId)}?alt=media`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (dlRes.ok) manifestData = await dlRes.json().catch(() => null);
      }

      const rawFolderName = String(folder.name || '').trim();
      let companyUuid = String(
        manifestData?.companyUuid || lockData?.companyUuid || rawFolderName
      ).trim();
      if (!companyUuid) continue;

      const resolvedName = String(
        manifestData?.companyName || lockData?.companyName || rawFolderName || 'Cloud Company'
      ).trim();

      // If an older Drive folder still only had a mutable slug and matches an active local UUID by name, bind it
      if (!manifestData?.companyUuid && !lockData?.companyUuid) {
        const localBySlug = localCompanies.find(
          (c) => this.buildCompanySlug(c.name) === rawFolderName.toLowerCase()
        );
        if (localBySlug?.companyUuid) {
          companyUuid = localBySlug.companyUuid;
        }
      }

      // Exclude deleted tombstones (UUID always; legacy folder slug/name when not bound to an active local UUID)
      if (deletedUuids.has(companyUuid)) {
        continue;
      }
      if (
        !localUuids.has(companyUuid) &&
        (deletedSlugs.has(rawFolderName.toLowerCase()) ||
          deletedNames.has(resolvedName.toLowerCase()))
      ) {
        continue;
      }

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

      const candidate: DiscoveredCloudCompany = {
        companyUuid,
        companySlug: rawFolderName || companyUuid,
        companyName: resolvedName,
        gstin: manifestData?.gstin || lockData?.gstin || undefined,
        state: manifestData?.state || lockData?.state || undefined,
        hostDeviceId: lockData?.hostDeviceId || undefined,
        hostName: lockData?.hostName || undefined,
        hostMachineFingerprint: lockData?.hostMachineFingerprint || undefined,
        heartbeatMs: heartbeatMs || undefined,
        folderId: fId,
        isPrimaryHostAlive: heartbeatMs > 0 && Date.now() - heartbeatMs < 180_000,
        alreadyOnPc:
          localUuids.has(companyUuid) || localNames.has(resolvedName.toLowerCase()),
        isCurrentPcPrimaryHost: matchesThisPc,
      };

      const prev = dedupedByUuid.get(companyUuid);
      // Prefer canonical UUID-named folder or more recent heartbeat
      if (
        !prev ||
        (candidate.companySlug === companyUuid && prev.companySlug !== companyUuid) ||
        (candidate.heartbeatMs || 0) > (prev.heartbeatMs || 0)
      ) {
        dedupedByUuid.set(companyUuid, candidate);
      }
    }
    emitCloudProgress('DISCOVERY', 95, 'Preparing workspace cards...');
    return Array.from(dedupedByUuid.values());
  }

  public static async joinOrPromoteCloudCompany(
    company: DiscoveredCloudCompany,
    mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST',
    companyManager: CompanyManager
  ): Promise<{ success: boolean; upsertedRows: number; error?: string }> {
    emitCloudProgress('LAUNCH', 15, 'Connecting to company cloud manifest...');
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
    SecureVaultService.updateSyncConfig({
      syncMode: curCfg.syncMode === 'HYBRID' ? 'HYBRID' : 'DRIVE_DELTA',
      lanRole: isClient ? 'CLIENT' : 'HOST',
      terminalPrefix: curCfg.terminalPrefix || '',
      pairedCompanyUuid: company.companyUuid,
      autoSyncOnStartup: true,
    });

    emitCloudProgress('LAUNCH', 40, 'Downloading & verifying SQLite snapshot...');
    let upsertedRows = 0;
    const snapQ = `'${company.folderId}' in parents and name = 'company_snapshot.json' and trashed = false`;
    const snapListRes = await fetchWithTimeout(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(snapQ)}&fields=files(id)&spaces=drive`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const snapList = (await snapListRes.json().catch(() => ({}))) as any;
    const snapFileId = snapList?.files?.[0]?.id;
    if (snapFileId) {
      const dlRes = await fetchWithTimeout(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(snapFileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (dlRes.ok) {
        emitCloudProgress('LAUNCH', 70, 'Validating ledger tables & foreign keys...');
        const snapshot = (await dlRes.json()) as FullCompanySnapshot;
        const applied = await SyncEngineService.applyFullCompanySnapshotAtomic(snapshot, ws.dbPath);
        upsertedRows = applied.upsertedRows;
      }
    } else {
      emitCloudProgress('LAUNCH', 70, 'Validating ledger tables & foreign keys...');
    }

    if (!isClient) {
      await this.writeHostLeaseLock(token, company.folderId, {
        companyUuid: company.companyUuid,
        companyName: company.companyName,
        gstin: company.gstin,
        state: company.state,
      });
    }

    emitCloudProgress('LAUNCH', 90, 'Mounting workspace & loading dashboard...');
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
      const db =
        conn && conn.isOpen()
          ? conn
          : hasActiveDatabaseConnection()
            ? getDatabaseConnection()
            : null;
      if (!db) {
        return { pushedCount: 0, pulledCount: 0 };
      }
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
          const lr = await fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(lockQ)}&fields=files(id)&spaces=drive`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const lj = (await lr.json().catch(() => ({}))) as any;
          const lfId = lj?.files?.[0]?.id;
          if (lfId) {
            const dl = await fetchWithTimeout(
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

      // Check Drive manifest for remote revocation before exchanging deltas
      try {
        const manQ = `'${folderId}' in parents and name = 'manifest.json' and trashed = false`;
        const mr = await fetchWithTimeout(
          `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(manQ)}&fields=files(id)&spaces=drive`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const mj = (await mr.json().catch(() => ({}))) as any;
        const mfId = mj?.files?.[0]?.id;
        if (mfId) {
          const dlMan = await fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(mfId)}?alt=media`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (dlMan.ok) {
            const manData = (await dlMan.json().catch(() => null)) as any;
            const revokedArr: string[] = Array.isArray(manData?.revokedDeviceIds) ? manData.revokedDeviceIds : [];
            if (revokedArr.includes(identity.deviceUuid) || (cfg.deviceId && revokedArr.includes(cfg.deviceId))) {
              syncEventBus.emit('device-revoked', {
                companyUuid: companyUuid || String(manData?.companyUuid || ''),
                deviceId: identity.deviceUuid,
                source: 'DRIVE_MANIFEST',
              });
              return { pushedCount: 0, pulledCount: 0, error: 'REVOKED_AND_WIPED' };
            }
          }
        }
      } catch {
        // Non-blocking manifest check
      }

      if (cfg.lanRole === 'HOST' && companyUuid) {
        const policy = SecurityService.getCompanySecurityPolicy(db);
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
          revokedDeviceIds: policy.revokedDeviceIds,
          policyVersion: policy.policyVersion,
          lockMode: policy.lockMode,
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
        const upRes = await fetchWithTimeout(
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
      const listRes = await fetchWithTimeout(listUrl, {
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
          await fetchWithTimeout(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => undefined);
          continue;
        }

        if (f.appProperties?.deviceId === cfg.deviceId) continue;
        if (cursor && createdTime && createdTime <= cursor) continue;

        const dlRes = await fetchWithTimeout(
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

        const res = await withSyncBatchLock(() =>
          SyncEngineService.applyRemoteSyncBatch(
            packet.events,
            {
              deviceId: packet.deviceId || f.appProperties?.deviceId || 'drive-peer',
              deviceName: packet.deviceName || f.appProperties?.deviceName || 'Remote PC',
              transport: 'DRIVE',
            },
            db
          )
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
