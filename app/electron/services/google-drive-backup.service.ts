import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CompanyManager } from '../main/company-manager';
import { BackupVaultService } from './backup-vault.service';
import { SecureVaultService } from './secure-vault.service';
import { ActivityLoggerService } from './activity-logger.service';

export const DRIVE_BACKUP_FOLDER_NAME = 'BGS_Billing_Backups';

export interface DriveBackupItem {
  id: string;
  fileName: string;
  createdTime: string;
  sizeBytes: number;
  companyName: string;
  companyUuid?: string;
  sha256?: string;
}

export interface CompanyDriveMatchInput {
  id?: string;
  companyUuid?: string;
  name?: string;
}

export function doesDriveBackupMatchCompany(
  backup: Pick<DriveBackupItem, 'fileName' | 'companyName' | 'companyUuid'> & { companyId?: string },
  company?: CompanyDriveMatchInput | null
): boolean {
  if (!company) return true;
  if (company.companyUuid && backup.companyUuid) {
    return backup.companyUuid === company.companyUuid;
  }
  if (company.id && backup.companyId && backup.companyId === company.id) {
    return true;
  }
  const cleanName = String(company.name || '').trim();
  if (cleanName) {
    const sanitized = cleanName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 24).toLowerCase();
    if (sanitized && backup.fileName.toLowerCase().startsWith(`backup_${sanitized}_`)) {
      return true;
    }
    if (backup.companyName.trim().toLowerCase() === cleanName.toLowerCase()) {
      return true;
    }
  }
  return false;
}

export interface DriveAccountQuota {
  limitBytes: number;
  usageBytes: number;
  usageInDriveBytes: number;
  emailAddress?: string;
  displayName?: string;
}

/**
 * Constructs an RFC 2387 multipart/related payload for Google Drive v3 uploads.
 */
export function buildDriveMultipartBody(
  metadata: Record<string, any>,
  fileBuffer: Buffer,
  contentType = 'application/octet-stream',
  boundary = `bgs_boundary_${crypto.randomBytes(12).toString('hex')}`
): { boundary: string; body: Buffer } {
  const part1 = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
    'utf-8'
  );
  const closing = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
  return {
    boundary,
    body: Buffer.concat([part1, fileBuffer, closing]),
  };
}

export class GoogleDriveBackupService {
  /**
   * Finds or creates the dedicated BGS_Billing_Backups folder in Google Drive.
   */
  public static async ensureBackupFolder(accessToken?: string): Promise<string> {
    const token = accessToken || (await SecureVaultService.getValidGoogleAccessToken());
    const settings = SecureVaultService.getDriveBackupSettings();

    if (settings.driveFolderId) {
      try {
        const verifyRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(settings.driveFolderId)}?fields=id,trashed`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (verifyRes.ok) {
          const verified = (await verifyRes.json()) as any;
          if (verified?.id && !verified.trashed) {
            return verified.id;
          }
        }
      } catch {
        // Re-query folder below
      }
    }

    const q = `name = '${DRIVE_BACKUP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`;
    const listRes = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const listJson = (await listRes.json()) as any;
    if (!listRes.ok) {
      throw new Error(listJson?.error?.message || `Failed to query Google Drive folder (HTTP ${listRes.status})`);
    }

    if (Array.isArray(listJson.files) && listJson.files.length > 0) {
      const folderId = listJson.files[0].id as string;
      SecureVaultService.updateDriveBackupSettings({ driveFolderId: folderId });
      return folderId;
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: DRIVE_BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const createJson = (await createRes.json()) as any;
    if (!createRes.ok || !createJson.id) {
      throw new Error(createJson?.error?.message || 'Failed to create BGS_Billing_Backups folder in Google Drive.');
    }

    SecureVaultService.updateDriveBackupSettings({ driveFolderId: createJson.id });
    return createJson.id as string;
  }

  /**
   * Finds or creates per-company subfolder BGS_Billing_Backups/<companyUuid>.
   */
  public static async ensureCompanyBackupFolder(
    companyUuid?: string,
    accessToken?: string
  ): Promise<string> {
    const token = accessToken || (await SecureVaultService.getValidGoogleAccessToken());
    const rootFolderId = await this.ensureBackupFolder(token);
    const cleanUuid = String(companyUuid || '').trim();
    if (!cleanUuid) return rootFolderId;

    const safeUuid = cleanUuid.replace(/'/g, "\\'");
    const q = `name = '${safeUuid}' and '${rootFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const listRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const listJson = (await listRes.json().catch(() => ({}))) as any;
    if (listRes.ok && Array.isArray(listJson.files) && listJson.files.length > 0) {
      return String(listJson.files[0].id);
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: cleanUuid,
        parents: [rootFolderId],
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const createJson = (await createRes.json().catch(() => ({}))) as any;
    if (!createRes.ok || !createJson?.id) {
      return rootFolderId;
    }
    return String(createJson.id);
  }

  /**
   * Fetches Google Drive user info & live quota telemetry.
   */
  public static async getDriveQuota(): Promise<DriveAccountQuota | null> {
    const token = await SecureVaultService.getValidGoogleAccessToken();
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage,usageInDrive)',
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as any;
    return {
      limitBytes: Number(json?.storageQuota?.limit || 0),
      usageBytes: Number(json?.storageQuota?.usage || 0),
      usageInDriveBytes: Number(json?.storageQuota?.usageInDrive || 0),
      emailAddress: json?.user?.emailAddress,
      displayName: json?.user?.displayName,
    };
  }

  /**
   * Creates an AES-256-GCM .bgsbak snapshot of the active company SQLite database
   * and uploads it directly to Google Drive via multipart/related API v3.
   */
  public static async uploadBackupToDrive(
    companyManager: CompanyManager,
    passphrase = 'bgs-cloud-vault'
  ): Promise<DriveBackupItem> {
    const token = await SecureVaultService.getValidGoogleAccessToken();
    const active = companyManager.getActiveCompany();
    const companyUuid = active?.companyUuid || active?.id || '';
    const folderId = await this.ensureCompanyBackupFolder(companyUuid, token);

    const meta = await BackupVaultService.createEncryptedBackup(
      { passphrase, notes: 'Live Google Drive Cloud Backup' },
      companyManager
    );
    const resolvedUuid = companyUuid || meta.companyUuid || meta.companyId;

    const fileBuffer = fs.readFileSync(meta.filePath);
    const driveMetadata = {
      name: meta.fileName,
      parents: [folderId],
      mimeType: 'application/octet-stream',
      appProperties: {
        companyUuid: resolvedUuid,
        companyName: meta.companyName.slice(0, 64),
        companyId: meta.companyId,
        sha256: meta.checksumSha256,
        app: 'BGS_BILLING',
        appVersion: '1.0.10',
        createdAt: meta.createdAt,
      },
    };

    const { boundary, body } = buildDriveMultipartBody(driveMetadata, fileBuffer);

    const uploadRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,createdTime,appProperties',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: new Uint8Array(body),
      }
    );

    const uploaded = (await uploadRes.json()) as any;
    if (!uploadRes.ok || !uploaded.id) {
      throw new Error(uploaded?.error?.message || `Google Drive upload failed (HTTP ${uploadRes.status})`);
    }

    const syncedAt = uploaded.createdTime || meta.createdAt || new Date().toISOString();
    const settings = SecureVaultService.updateDriveBackupSettings({ lastSyncedAt: syncedAt });

    // Promote verified Cloud DB state strictly for this company_uuid after confirmed Drive fileId
    if (resolvedUuid) {
      companyManager.markCompanyCloudBackedUp(resolvedUuid, true, syncedAt);
    }

    // Scoped retention cleanup on Google Drive for THIS company only
    const retention = Number(settings.retentionLimit || 10);
    if (retention > 0) {
      try {
        const companyDriveBackups = await this.listDriveBackups({
          companyUuid: resolvedUuid,
          id: meta.companyId,
          name: meta.companyName,
        });
        if (companyDriveBackups.length > retention) {
          const extras = companyDriveBackups.slice(retention);
          for (const extra of extras) {
            await this.deleteDriveBackup(extra.id, token).catch(() => undefined);
          }
        }
      } catch {
        // Ignore retention pruning error
      }
    }

    ActivityLoggerService.log({
      actionType: 'BACKUP',
      moduleName: 'Sync & Accounts',
      description: `Uploaded encrypted backup "${uploaded.name || meta.fileName}" to Google Drive`,
      entityType: 'backup',
      entityId: uploaded.id,
    });

    return {
      id: uploaded.id,
      fileName: uploaded.name || meta.fileName,
      createdTime: syncedAt,
      sizeBytes: Number(uploaded.size || fileBuffer.length),
      companyName: uploaded.appProperties?.companyName || meta.companyName,
      companyUuid: uploaded.appProperties?.companyUuid || resolvedUuid,
      sha256: uploaded.appProperties?.sha256 || meta.checksumSha256,
    };
  }

  public static async deleteDriveBackup(fileId: string, accessToken?: string): Promise<{ success: boolean }> {
    const token = accessToken || (await SecureVaultService.getValidGoogleAccessToken());
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok && res.status !== 204) {
      const json = (await res.json().catch(() => ({}))) as any;
      throw new Error(json?.error?.message || `Failed to delete Drive backup (HTTP ${res.status})`);
    }
    ActivityLoggerService.log({
      actionType: 'DELETE',
      moduleName: 'Sync & Accounts',
      description: `Deleted cloud backup snapshot (Drive ID: ${fileId}) from Google Drive`,
      entityType: 'backup',
      entityId: fileId,
    });
    return { success: true };
  }

  /**
   * Deletes all Drive backup snapshots & the per-company subfolder in BGS_Billing_Backups
   * belonging to a permanently deleted company. Never throws if Google is disconnected.
   */
  public static async deleteCompanyDriveBackups(
    companyUuid: string,
    companyName?: string
  ): Promise<number> {
    const tokens = SecureVaultService.getGoogleTokens();
    if (!tokens?.access_token && !tokens?.refresh_token) return 0;

    let deletedCount = 0;
    try {
      const token = await SecureVaultService.getValidGoogleAccessToken();
      const rootFolderId = await this.ensureBackupFolder(token);
      const rootQ = `'${rootFolderId}' in parents and trashed = false`;
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          rootQ
        )}&fields=files(id,name,mimeType,appProperties)&pageSize=100`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) return 0;
      const json = (await res.json().catch(() => ({}))) as any;
      const entries = Array.isArray(json.files) ? json.files : [];

      for (const entry of entries) {
        const entryId = String(entry?.id || '');
        const entryName = String(entry?.name || '');
        if (!entryId) continue;

        if (entry.mimeType === 'application/vnd.google-apps.folder') {
          if (companyUuid && entryName === companyUuid) {
            await this.deleteDriveBackup(entryId, token).catch(() => undefined);
            deletedCount += 1;
          }
          continue;
        }

        const item: DriveBackupItem & { companyId?: string } = {
          id: entryId,
          fileName: entryName,
          createdTime: '',
          sizeBytes: 0,
          companyName: entry.appProperties?.companyName || '',
          companyUuid: entry.appProperties?.companyUuid,
          companyId: entry.appProperties?.companyId,
        };
        if (doesDriveBackupMatchCompany(item, { companyUuid, name: companyName })) {
          await this.deleteDriveBackup(entryId, token).catch(() => undefined);
          deletedCount += 1;
        }
      }
    } catch (err) {
      console.warn('[GoogleDriveBackup] Failed purging Drive backups for deleted company:', err);
    }
    return deletedCount;
  }

  /**
   * Lists live backup files stored inside BGS_Billing_Backups (both per-company subfolder
   * and legacy top-level snapshots), filtered cleanly to the requested company when provided.
   */
  public static async listDriveBackups(
    filterCompany?: CompanyDriveMatchInput | null
  ): Promise<DriveBackupItem[]> {
    const token = await SecureVaultService.getValidGoogleAccessToken();
    const rootFolderId = await this.ensureBackupFolder(token);

    const rootQ = `'${rootFolderId}' in parents and trashed = false`;
    const rootUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      rootQ
    )}&orderBy=createdTime%20desc&fields=files(id,name,mimeType,size,createdTime,appProperties)&pageSize=100`;

    const res = await fetch(rootUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as any;
    if (!res.ok) {
      throw new Error(json?.error?.message || `Failed to list Google Drive backups (HTTP ${res.status})`);
    }

    const rootEntries = Array.isArray(json.files) ? json.files : [];
    const byId = new Map<string, DriveBackupItem & { companyId?: string }>();

    const pushFile = (f: any, fallbackUuid?: string) => {
      const name = String(f?.name || '');
      if (!/\.(bgsbak|bgs|sqlite|db)$/i.test(name)) return;
      const id = String(f.id);
      if (byId.has(id)) return;
      byId.set(id, {
        id,
        fileName: name,
        createdTime: f.createdTime,
        sizeBytes: Number(f.size || 0),
        companyName: f.appProperties?.companyName || 'Company Snapshot',
        companyUuid: f.appProperties?.companyUuid || fallbackUuid,
        companyId: f.appProperties?.companyId,
        sha256: f.appProperties?.sha256,
      });
    };

    const foldersToInspect: Array<{ id: string; folderUuid?: string }> = [];
    for (const f of rootEntries) {
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        if (!filterCompany?.companyUuid || f.name === filterCompany.companyUuid) {
          foldersToInspect.push({ id: String(f.id), folderUuid: String(f.name) });
        }
      } else {
        pushFile(f);
      }
    }

    for (const folder of foldersToInspect) {
      try {
        const subQ = `'${folder.id}' in parents and trashed = false`;
        const subUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          subQ
        )}&orderBy=createdTime%20desc&fields=files(id,name,mimeType,size,createdTime,appProperties)&pageSize=50`;
        const subRes = await fetch(subUrl, { headers: { Authorization: `Bearer ${token}` } });
        if (!subRes.ok) continue;
        const subJson = (await subRes.json().catch(() => ({}))) as any;
        const subFiles = Array.isArray(subJson.files) ? subJson.files : [];
        for (const sf of subFiles) {
          pushFile(sf, folder.folderUuid);
        }
      } catch {
        // ignore unreachable subfolder
      }
    }

    const allItems = Array.from(byId.values()).sort((a, b) =>
      String(b.createdTime || '').localeCompare(String(a.createdTime || ''))
    );

    const filtered = filterCompany
      ? allItems.filter((item) => doesDriveBackupMatchCompany(item, filterCompany))
      : allItems;

    return filtered.map(({ companyId: _cid, ...rest }) => rest);
  }

  /**
   * Downloads a backup file from Google Drive, verifies AES-256-GCM integrity + SHA-256,
   * takes a pre-restore local safety snapshot on the matching company_uuid, and restores in-place.
   */
  public static async restoreFromDriveBackup(
    fileIdOrName: string,
    companyManager: CompanyManager,
    passphrase = 'bgs-cloud-vault'
  ): Promise<{ success: boolean; message: string; checksumSha256?: string }> {
    const token = await SecureVaultService.getValidGoogleAccessToken();
    const backups = await this.listDriveBackups();
    const target = backups.find((b) => b.id === fileIdOrName || b.fileName === fileIdOrName);
    const fileId = target?.id || fileIdOrName;

    // Download binary .bgsbak from Drive
    const downloadRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!downloadRes.ok) {
      throw new Error(`Failed to download backup from Google Drive (HTTP ${downloadRes.status})`);
    }

    const downloadedBuffer = Buffer.from(await downloadRes.arrayBuffer());
    const tempPath = path.join(companyManager.getBackupsDir(), `_tmp_drive_restore_${Date.now()}.bgsbak`);

    try {
      fs.writeFileSync(tempPath, downloadedBuffer);

      const restoreRes = await BackupVaultService.restoreEncryptedBackup(
        {
          backupFilePath: tempPath,
          passphrase,
          targetCompanyName: target?.companyName,
          fromCloud: true,
        },
        companyManager
      );

      if (!restoreRes.success) {
        throw new Error(restoreRes.error || 'Backup decryption or SQLite integrity verification failed.');
      }

      if (target?.sha256 && restoreRes.checksumSha256 && target.sha256 !== restoreRes.checksumSha256) {
        throw new Error('SHA-256 checksum mismatch between Drive metadata and restored database.');
      }

      ActivityLoggerService.log({
        actionType: 'BACKUP',
        moduleName: 'Sync & Accounts',
        description: `Restored company "${restoreRes.companyName}" from Google Drive snapshot "${target?.fileName || fileId}"`,
        entityType: 'backup',
        entityId: fileId,
      });

      return {
        success: true,
        checksumSha256: restoreRes.checksumSha256,
        message: `Successfully restored "${restoreRes.companyName}" from Google Drive file "${target?.fileName || fileId}" (Safety snapshot created).`,
      };
    } finally {
      if (fs.existsSync(tempPath)) {
        try {
          fs.unlinkSync(tempPath);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }
}
