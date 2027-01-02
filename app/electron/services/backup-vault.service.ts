import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { CompanyManager } from '../main/company-manager';
import { closeActiveDatabaseAsync, getDatabaseConnection } from '../db/connection';
import { ActivityLoggerService } from './activity-logger.service';
import {
  checkDiskSpaceForBytes,
  LATEST_SCHEMA_MIGRATION,
  LATEST_SCHEMA_MIGRATION_NUM,
  parseMigrationNumber,
  writeFileAtomic,
} from './governance-safety';
import {
  BackupVersionMeta,
  BackupManifest,
  CreateBackupOptions,
  RestoreBackupOptions,
  RestoreBackupResult,
} from '../../src/types/migration';

const MAGIC_HEADER_V1 = Buffer.from('BGSBAK01', 'utf-8'); // 8 bytes (legacy)
const MAGIC_HEADER_V2 = Buffer.from('BGSBAK02', 'utf-8'); // 8 bytes (JSON header + crypto)
const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const MAX_BACKUP_VERSIONS = 10;

export interface BgsBackupHeader {
  formatVersion: 2;
  companyUuid: string;
  companyName: string;
  gstin?: string;
  financialYear?: string;
  schemaVersion?: string;
  appVersion?: string;
  createdAt: string;
  sha256: string;
}

interface ParsedEncryptedPackage {
  formatVersion: 1 | 2;
  header?: BgsBackupHeader;
  salt: Buffer;
  iv: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
}

function parseEncryptedPackage(rawPackage: Buffer): ParsedEncryptedPackage | { error: string } {
  if (rawPackage.length < 8 + SALT_LENGTH + IV_LENGTH + TAG_LENGTH + 1) {
    return { error: 'File is not a valid encrypted backup package (truncated).' };
  }

  const magic = rawPackage.subarray(0, 8);
  let offset = 8;
  let formatVersion: 1 | 2 = 1;
  let header: BgsBackupHeader | undefined;

  if (magic.equals(MAGIC_HEADER_V2)) {
    formatVersion = 2;
    if (rawPackage.length < offset + 4) {
      return { error: 'Corrupted BGSBAK02 header length.' };
    }
    const headerLen = rawPackage.readUInt32BE(offset);
    offset += 4;
    if (headerLen <= 0 || headerLen > 1024 * 64 || rawPackage.length < offset + headerLen + SALT_LENGTH + IV_LENGTH + TAG_LENGTH + 1) {
      return { error: 'Corrupted BGSBAK02 header payload.' };
    }
    try {
      const parsed = JSON.parse(rawPackage.subarray(offset, offset + headerLen).toString('utf-8'));
      header = {
        formatVersion: 2,
        companyUuid: String(parsed?.companyUuid || ''),
        companyName: String(parsed?.companyName || ''),
        gstin: parsed?.gstin ? String(parsed.gstin) : undefined,
        financialYear: parsed?.financialYear ? String(parsed.financialYear) : undefined,
        schemaVersion: parsed?.schemaVersion ? String(parsed.schemaVersion) : undefined,
        appVersion: parsed?.appVersion ? String(parsed.appVersion) : undefined,
        createdAt: parsed?.createdAt ? String(parsed.createdAt) : new Date().toISOString(),
        sha256: parsed?.sha256 ? String(parsed.sha256) : '',
      };
    } catch {
      return { error: 'Invalid JSON inside BGSBAK02 backup header.' };
    }
    offset += headerLen;
  } else if (!magic.equals(MAGIC_HEADER_V1)) {
    return { error: 'Invalid backup package format: missing BGSBAK01/BGSBAK02 header.' };
  }

  const salt = rawPackage.subarray(offset, offset + SALT_LENGTH);
  offset += SALT_LENGTH;
  const iv = rawPackage.subarray(offset, offset + IV_LENGTH);
  offset += IV_LENGTH;
  const tag = rawPackage.subarray(offset, offset + TAG_LENGTH);
  offset += TAG_LENGTH;
  const ciphertext = rawPackage.subarray(offset);

  return { formatVersion, header, salt, iv, tag, ciphertext };
}

async function inspectSqliteSnapshotMetadata(dbBuffer: Buffer): Promise<{
  companyUuid?: string;
  companyName?: string;
  gstin?: string;
  state?: string;
  phone?: string;
  integrityOk: boolean;
  missingTables: string[];
  latestMigration?: string;
}> {
  const os = require('os');
  const tmpPath = path.join(os.tmpdir(), `bgs-meta-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
  const REQUIRED_CORE_TABLES = ['kb_firms', 'kb_transactions', 'kb_items', 'kb_names'];
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3');
    fs.writeFileSync(tmpPath, dbBuffer);
    const tmpDb = new Database(tmpPath, { readonly: true, fileMustExist: true });
    try {
      let integrityOk = false;
      try {
        const chk = tmpDb.prepare('PRAGMA quick_check(1)').get() as any;
        integrityOk = String(chk?.quick_check || '').toLowerCase() === 'ok';
      } catch {
        integrityOk = false;
      }
      const existingTables = new Set<string>(
        (tmpDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as any[]).map((r) => String(r.name))
      );
      const missingTables = REQUIRED_CORE_TABLES.filter((t) => !existingTables.has(t));
      let latestMigration: string | undefined;
      if (existingTables.has('schema_migrations')) {
        try {
          const mRow = tmpDb
            .prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1')
            .get() as any;
          if (mRow?.version) latestMigration = String(mRow.version);
        } catch {
          // ignore
        }
      }
      let companyUuid: string | undefined;
      try {
        const row = tmpDb.prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1").get() as any;
        const val = String(row?.setting_value || '').trim();
        if (val) companyUuid = val;
      } catch {
        // ignore if kb_settings unavailable
      }
      let companyName: string | undefined;
      let gstin: string | undefined;
      let state: string | undefined;
      let phone: string | undefined;
      try {
        const row = tmpDb.prepare('SELECT firm_name, firm_gstin_number, firm_state, firm_phone FROM kb_firms LIMIT 1').get() as any;
        if (row?.firm_name) companyName = String(row.firm_name);
        if (row?.firm_gstin_number) gstin = String(row.firm_gstin_number);
        if (row?.firm_state) state = String(row.firm_state);
        if (row?.firm_phone) phone = String(row.firm_phone);
      } catch {
        // ignore if kb_firms unavailable
      }
      return { companyUuid, companyName, gstin, state, phone, integrityOk, missingTables, latestMigration };
    } finally {
      tmpDb.close();
    }
  } catch {
    return { integrityOk: false, missingTables: REQUIRED_CORE_TABLES };
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
  }
}

export class BackupVaultService {
  private static getManifestPath(companyManager: CompanyManager): string {
    return path.join(companyManager.getBackupsDir(), 'backups_manifest.json');
  }

  private static loadManifest(companyManager: CompanyManager): BackupManifest {
    const manifestPath = this.getManifestPath(companyManager);
    if (fs.existsSync(manifestPath)) {
      try {
        const raw = fs.readFileSync(manifestPath, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          lastBackupAt: parsed.lastBackupAt || '',
          totalVersions: parsed.totalVersions || parsed.versions?.length || 0,
          versions: parsed.versions || [],
        };
      } catch (err) {
        console.error('[BackupVaultService] Error loading manifest:', err);
      }
    }
    return { versions: [], lastBackupAt: '', totalVersions: 0 };
  }

  private static saveManifest(manifest: BackupManifest, companyManager: CompanyManager): void {
    const manifestPath = this.getManifestPath(companyManager);
    manifest.totalVersions = manifest.versions.length;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
  }

  /**
   * Creates an AES-256-GCM encrypted backup package (.bgs) or raw .sqlite snapshot of the active company.
   * Backwards-compatible: restore accepts both .bgs and legacy .bgsbak archives (BGSBAK01/BGSBAK02).
   */
  public static async createEncryptedBackup(
    options: CreateBackupOptions & { format?: 'bgs' | 'bgsbak' | 'sqlite' },
    companyManager: CompanyManager
  ): Promise<BackupVersionMeta> {
    const active = companyManager.getActiveCompany();
    if (!active) {
      throw new Error('No active company selected for backup.');
    }

    const format = options.format === 'sqlite' ? 'sqlite' : 'bgs';
    if (format === 'bgs' && (!options.passphrase || options.passphrase.length < 4)) {
      throw new Error('Passphrase must be at least 4 characters long.');
    }

    // Create a consistent, atomic, compacted SQLite snapshot via VACUUM INTO
    // (never reads a live WAL database file directly).
    const conn = getDatabaseConnection();
    const os = require('os');
    const tmpSnapshotPath = path.join(
      os.tmpdir(),
      `bgs-bak-snap-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
    );
    let dbBuffer: Buffer;
    try {
      conn.backup(tmpSnapshotPath);
      dbBuffer = fs.readFileSync(tmpSnapshotPath);
    } finally {
      try {
        if (fs.existsSync(tmpSnapshotPath)) fs.unlinkSync(tmpSnapshotPath);
      } catch {
        // ignore temp cleanup error
      }
    }

    // Read authoritative companyName & GSTIN from kb_firms inside active DB (fallback to companies.json registry)
    let headerCompanyName = active.name;
    let headerGstin = active.gstin || '';
    try {
      const firm = conn.prepare('SELECT firm_name, firm_gstin_number FROM kb_firms LIMIT 1').get() as
        | { firm_name?: string; firm_gstin_number?: string }
        | undefined;
      if (firm?.firm_name?.trim()) headerCompanyName = firm.firm_name.trim();
      if (firm?.firm_gstin_number?.trim()) headerGstin = firm.firm_gstin_number.trim();
    } catch {
      // non-fatal: fall back to registry metadata
    }

    // Compute SHA-256 of plain database buffer
    const sha256 = crypto.createHash('sha256').update(dbBuffer).digest('hex');
    const createdAt = new Date().toISOString();
    const companyUuid = active.companyUuid || active.id;

    let outputBuffer: Buffer;
    if (format === 'sqlite') {
      outputBuffer = dbBuffer;
    } else {
      let schemaVersion = LATEST_SCHEMA_MIGRATION;
      try {
        const mRow = conn.prepare('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1').get() as any;
        if (mRow?.version) schemaVersion = String(mRow.version);
      } catch {
        // keep default
      }
      const headerObj: BgsBackupHeader = {
        formatVersion: 2,
        companyUuid,
        companyName: headerCompanyName,
        ...(headerGstin ? { gstin: headerGstin } : {}),
        ...(active.fiscalYearLabel ? { financialYear: active.fiscalYearLabel } : {}),
        schemaVersion,
        appVersion: '1.0.15',
        createdAt,
        sha256,
      };
      const headerJsonBuf = Buffer.from(JSON.stringify(headerObj), 'utf-8');
      const headerLenBuf = Buffer.alloc(4);
      headerLenBuf.writeUInt32BE(headerJsonBuf.length, 0);

      const salt = crypto.randomBytes(SALT_LENGTH);
      const key = crypto.scryptSync(options.passphrase, salt, 32);
      const iv = crypto.randomBytes(IV_LENGTH);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(dbBuffer), cipher.final()]);
      const tag = cipher.getAuthTag();
      outputBuffer = Buffer.concat([MAGIC_HEADER_V2, headerLenBuf, headerJsonBuf, salt, iv, tag, encrypted]);
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const sanitizedName = headerCompanyName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 24);
    const ext = format === 'sqlite' ? 'sqlite' : 'bgs';
    const defaultFileName = `BACKUP_${sanitizedName}_${timestamp}.${ext}`;

    let filePath = '';
    let fileName = defaultFileName;
    if (options.customDestDir) {
      const trimmedDest = String(options.customDestDir).trim();
      const lower = trimmedDest.toLowerCase();
      try {
        if (process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(trimmedDest)) {
          throw new Error('Windows drive path is unavailable on this platform');
        }
        if (!path.isAbsolute(trimmedDest)) {
          throw new Error('Backup directory must be an absolute path');
        }
        if (lower.endsWith('.bgs') || lower.endsWith('.bgsbak') || lower.endsWith('.sqlite') || lower.endsWith('.db')) {
          filePath = trimmedDest;
          fileName = path.basename(filePath);
          const parentDir = path.dirname(filePath);
          if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });
          if (!fs.statSync(parentDir).isDirectory()) {
            throw new Error('Backup parent path is not a directory');
          }
        } else {
          if (!fs.existsSync(trimmedDest)) {
            fs.mkdirSync(trimmedDest, { recursive: true });
          }
          if (!fs.statSync(trimmedDest).isDirectory()) {
            throw new Error('Selected backup path is not a directory');
          }
          filePath = path.join(trimmedDest, defaultFileName);
        }
        // Verify write access before writing the full snapshot
        const probePath = path.join(path.dirname(filePath), `.bgs-bak-probe-${process.pid}-${Date.now()}.tmp`);
        fs.writeFileSync(probePath, 'ok', 'utf-8');
        fs.unlinkSync(probePath);
      } catch (dirErr: any) {
        if (String(options.notes || '').toLowerCase().includes('scheduled')) {
          console.warn(
            `[BackupVaultService] Custom backup folder "${options.customDestDir}" unavailable (${dirErr?.code || dirErr?.message}). Falling back to default AppData folder.`
          );
          const fallbackDir = companyManager.getDefaultBackupsDir();
          if (!fs.existsSync(fallbackDir)) fs.mkdirSync(fallbackDir, { recursive: true });
          fileName = defaultFileName;
          filePath = path.join(fallbackDir, defaultFileName);
        } else {
          throw new Error(
            `Selected backup folder "${options.customDestDir}" is unavailable or not writable (${dirErr?.code || dirErr?.message}). Please choose another location.`
          );
        }
      }
    } else {
      const targetDir = companyManager.getBackupsDir();
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      filePath = path.join(targetDir, defaultFileName);
    }

    const diskCheck = checkDiskSpaceForBytes(path.dirname(filePath), Math.ceil(outputBuffer.length * 2.5));
    if (!diskCheck.ok) {
      throw new Error(diskCheck.error || 'Insufficient disk space on target drive.');
    }
    writeFileAtomic(filePath, outputBuffer);

    const manifest = this.loadManifest(companyManager);
    const nextVersion = manifest.versions.length + 1;

    const versionMeta: BackupVersionMeta = {
      id: 'BAK_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6),
      version: nextVersion,
      companyId: active.id,
      companyUuid,
      companyName: headerCompanyName,
      fileName,
      filePath,
      sizeBytes: outputBuffer.length,
      checksumSha256: sha256,
      encrypted: format === 'bgs',
      createdAt,
      notes: options.notes,
    };

    // Update manifest and enforce version retention
    manifest.versions.unshift(versionMeta);
    manifest.lastBackupAt = versionMeta.createdAt;

    // Prune old backups for this company beyond MAX_BACKUP_VERSIONS
    const companyVersions = manifest.versions.filter((v) => v.companyId === active.id);
    if (companyVersions.length > MAX_BACKUP_VERSIONS) {
      const toRemove = companyVersions.slice(MAX_BACKUP_VERSIONS);
      toRemove.forEach((rem) => {
        if (fs.existsSync(rem.filePath) && rem.filePath.startsWith(companyManager.getBackupsDir())) {
          try {
            fs.unlinkSync(rem.filePath);
            console.log(`[BackupVaultService] Pruned old backup: ${rem.fileName}`);
          } catch (e) {
            console.warn('[BackupVaultService] Could not remove pruned backup file:', e);
          }
        }
      });
      manifest.versions = manifest.versions.filter((v) => !toRemove.some((r) => r.id === v.id));
    }

    this.saveManifest(manifest, companyManager);
    console.log(`[BackupVaultService] Local backup created: ${filePath} (${outputBuffer.length} bytes)`);
    ActivityLoggerService.log({
      actionType: 'BACKUP',
      moduleName: 'Sync & Accounts',
      description: `Created local ${format.toUpperCase()} backup "${fileName}" (${outputBuffer.length} bytes)`,
      entityType: 'backup',
      entityId: versionMeta.id,
    });

    return versionMeta;
  }

  /**
   * Restores an AES-256-GCM encrypted backup package.
   */
  public static async restoreEncryptedBackup(
    options: RestoreBackupOptions,
    companyManager: CompanyManager
  ): Promise<RestoreBackupResult> {
    let backupFilePath = options.backupFilePath;
    if (!backupFilePath && options.backupId) {
      const manifest = this.loadManifest(companyManager);
      const found = manifest.versions.find((v) => v.id === options.backupId);
      if (found) backupFilePath = found.filePath;
    }

    if (!backupFilePath || !fs.existsSync(backupFilePath)) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: `Backup file does not exist: ${backupFilePath || 'Unknown'}`,
      };
    }

    const rawPackage = fs.readFileSync(backupFilePath);
    const parsedPkg = parseEncryptedPackage(rawPackage);
    if ('error' in parsedPkg) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: parsedPkg.error,
      };
    }

    // Derive key & decrypt
    let decryptedBuffer: Buffer;
    try {
      const key = crypto.scryptSync(options.passphrase, parsedPkg.salt, 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, parsedPkg.iv);
      decipher.setAuthTag(parsedPkg.tag);
      decryptedBuffer = Buffer.concat([decipher.update(parsedPkg.ciphertext), decipher.final()]);
    } catch {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: 'Decryption failed: Incorrect passphrase or corrupted backup archive.',
      };
    }

    // Validate decrypted buffer is SQLite 3 format
    const magic = decryptedBuffer.toString('utf-8', 0, 15);
    if (!magic.startsWith('SQLite format 3')) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: 'Decrypted data is not a valid SQLite database.',
      };
    }

    // Validate header SHA-256 integrity if present (BGSBAK02) before touching live DB
    if (parsedPkg.header?.sha256) {
      const actualSha = crypto.createHash('sha256').update(decryptedBuffer).digest('hex');
      if (actualSha !== parsedPkg.header.sha256) {
        return {
          success: false,
          companyId: '',
          companyName: '',
          checksumSha256: actualSha,
          restoredAt: new Date().toISOString(),
          error: 'Backup integrity check failed: SHA-256 mismatch (archive may be corrupted or tampered with).',
        };
      }
    }

    // Forward-schema compatibility guard on header before touching live DB
    if (parsedPkg.header?.schemaVersion && parseMigrationNumber(parsedPkg.header.schemaVersion) > LATEST_SCHEMA_MIGRATION_NUM) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: `This backup was created by a newer version of BGS Billing Software (${parsedPkg.header.schemaVersion}) — please update the app before restoring.`,
      };
    }

    return await this.applyRestoredDatabaseBuffer(
      decryptedBuffer,
      {
        companyUuid: parsedPkg.header?.companyUuid,
        companyName: parsedPkg.header?.companyName || options.targetCompanyName,
        gstin: parsedPkg.header?.gstin,
        createdAt: parsedPkg.header?.createdAt,
        sourceName: path.basename(backupFilePath),
        entityId: options.backupId || path.basename(backupFilePath),
        passphrase: options.passphrase,
        skipSafetySnapshot: options.skipSafetySnapshot,
        fromCloud: options.fromCloud,
      },
      companyManager
    );
  }

  private static async applyRestoredDatabaseBuffer(
    decryptedBuffer: Buffer,
    meta: {
      companyUuid?: string;
      companyName?: string;
      gstin?: string;
      createdAt?: string;
      sourceName: string;
      entityId: string;
      passphrase: string;
      skipSafetySnapshot?: boolean;
      fromCloud?: boolean;
    },
    companyManager: CompanyManager
  ): Promise<RestoreBackupResult> {
    const checksumSha256 = crypto.createHash('sha256').update(decryptedBuffer).digest('hex');
    const sqliteMeta = await inspectSqliteSnapshotMetadata(decryptedBuffer);
    if (!sqliteMeta.integrityOk) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256,
        restoredAt: new Date().toISOString(),
        error: 'Backup validation failed in sandbox: SQLite integrity check did not return OK. Live company data was untouched.',
      };
    }
    if (sqliteMeta.missingTables.length > 0) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256,
        restoredAt: new Date().toISOString(),
        error: `Backup validation failed: missing core tables (${sqliteMeta.missingTables.join(', ')}). Live company data was untouched.`,
      };
    }
    if (sqliteMeta.latestMigration && parseMigrationNumber(sqliteMeta.latestMigration) > LATEST_SCHEMA_MIGRATION_NUM) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256,
        restoredAt: new Date().toISOString(),
        error: `This backup was created by a newer version of BGS Billing Software (${sqliteMeta.latestMigration}) — please update the app before restoring.`,
      };
    }
    const snapshotUuid = String(meta.companyUuid || sqliteMeta.companyUuid || '').trim();
    const resolvedSnapshotName =
      String(meta.companyName || sqliteMeta.companyName || 'Restored Company').trim() || 'Restored Company';

    const companies = companyManager.listCompanies();
    const matchedByUuid = snapshotUuid
      ? companies.find(
          (c) => !c.isFiscalArchive && !c.parentCompanyId && c.companyUuid === snapshotUuid
        )
      : undefined;

    try {
      if (matchedByUuid || !snapshotUuid) {
        const target = matchedByUuid || companyManager.getActiveCompany();
        if (!target) {
          return {
            success: false,
            companyId: '',
            companyName: '',
            checksumSha256: '',
            restoredAt: new Date().toISOString(),
            error: 'No active company found to restore into.',
          };
        }

        // Ensure safety snapshot targets the matched company before overwriting its DB file
        if (target.id !== companyManager.getActiveCompany()?.id) {
          await companyManager.switchCompany(target.id);
        }
        if (!meta.skipSafetySnapshot) {
          await this.createEncryptedBackup(
            { passphrase: meta.passphrase || 'DefaultBGSBackupPassword2026', notes: 'Pre-Restore Safety Snapshot' },
            companyManager
          ).catch(() => undefined);
        }

        // Close active better-sqlite3 DB handle (and read worker) before atomically replacing target.dbPath.
        await closeActiveDatabaseAsync();
        const preRestoreBakPath = `${target.dbPath}.pre-restore.bak`;
        const restoreTmpPath = `${target.dbPath}.restore.tmp`;
        const hadOriginal = fs.existsSync(target.dbPath);
        if (hadOriginal) {
          try {
            fs.copyFileSync(target.dbPath, preRestoreBakPath);
          } catch {
            // continue; pre-restore encrypted snapshot already exists
          }
        }
        try {
          fs.writeFileSync(restoreTmpPath, decryptedBuffer);
          // Remove stale WAL/SHM sidecars so SQLite never replays old frames over the restored file.
          for (const sidecar of [`${target.dbPath}-wal`, `${target.dbPath}-shm`]) {
            try {
              if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
            } catch {
              // ignore stale sidecar cleanup warning
            }
          }
          fs.renameSync(restoreTmpPath, target.dbPath);
          await companyManager.switchCompany(target.id);
        } catch (swapErr: any) {
          // Automatic rollback to pre-restore.bak if swap or reopen fails!
          if (hadOriginal && fs.existsSync(preRestoreBakPath)) {
            try {
              await closeActiveDatabaseAsync();
              fs.copyFileSync(preRestoreBakPath, target.dbPath);
              await companyManager.switchCompany(target.id);
            } catch {
              // ignore nested rollback error
            }
          }
          throw swapErr;
        } finally {
          for (const leftover of [restoreTmpPath, preRestoreBakPath]) {
            try {
              if (fs.existsSync(leftover)) fs.unlinkSync(leftover);
            } catch {
              // ignore temp cleanup warning
            }
          }
        }

        // Sync companies.json registry name & GSTIN from restored kb_firms when placeholder/default
        try {
          const restoredFirm = getDatabaseConnection()
            .prepare('SELECT firm_name, firm_gstin_number, firm_state FROM kb_firms LIMIT 1')
            .get() as { firm_name?: string; firm_gstin_number?: string; firm_state?: string } | undefined;
          if (restoredFirm?.firm_name) {
            companyManager.syncImportedCompanyProfile(target.id, {
              name: restoredFirm.firm_name,
              gstin: restoredFirm.firm_gstin_number,
              state: restoredFirm.firm_state,
            });
          }
        } catch {
          // non-fatal
        }

        // Preserve local UUID inside restored SQLite if snapshot came from legacy BGSBAK01 without UUID
        if (target.companyUuid) {
          try {
            getDatabaseConnection()
              .prepare(
                `INSERT INTO kb_settings (setting_key, setting_value)
                 VALUES ('company_uuid', ?)
                 ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
              )
              .run(target.companyUuid);
          } catch {
            // ignore
          }
        }
        if (meta.fromCloud && (target.companyUuid || snapshotUuid)) {
          companyManager.markCompanyCloudBackedUp(
            target.companyUuid || snapshotUuid,
            true,
            meta.createdAt
          );
        }

        ActivityLoggerService.log({
          actionType: 'BACKUP',
          moduleName: 'Sync & Accounts',
          description: `Restored company "${target.name}" from backup "${meta.sourceName}"`,
          entityType: 'backup',
          entityId: meta.entityId,
        });

        return {
          success: true,
          companyId: target.id,
          companyUuid: target.companyUuid,
          companyName: target.name,
          checksumSha256,
          restoredAt: new Date().toISOString(),
        };
      }

      // Restore for a companyUuid not yet registered on this PC (with name-collision guard)
      const imported = await companyManager.importRestoredCompanyWorkspace({
        companyUuid: snapshotUuid,
        companyName: resolvedSnapshotName,
        gstin: meta.gstin || sqliteMeta.gstin,
        state: sqliteMeta.state,
        phone: sqliteMeta.phone,
        dbBuffer: decryptedBuffer,
        fromCloud: meta.fromCloud,
        backupTimestamp: meta.createdAt,
      });

      ActivityLoggerService.log({
        actionType: 'BACKUP',
        moduleName: 'Sync & Accounts',
        description: `Imported & restored company "${imported.name}" (${imported.companyUuid}) from backup "${meta.sourceName}"`,
        entityType: 'backup',
        entityId: meta.entityId,
      });

      return {
        success: true,
        companyId: imported.id,
        companyUuid: imported.companyUuid,
        companyName: imported.name,
        checksumSha256,
        restoredAt: new Date().toISOString(),
      };
    } catch (err: any) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: `Failed to restore database to file: ${err.message}`,
      };
    }
  }

  /**
   * Lists available backup snapshots recorded in manifest.
   */
  public static listBackupVersions(companyManager: CompanyManager, companyId?: string): BackupVersionMeta[] {
    const manifest = this.loadManifest(companyManager);
    // Filter out missing files
    const valid = manifest.versions.filter((v) => fs.existsSync(v.filePath));
    if (companyId) {
      return valid.filter((v) => v.companyId === companyId);
    }
    return valid;
  }

  /**
   * Exports an existing backup snapshot to an external destination folder or file.
   */
  public static exportBackupPackage(backupId: string, destPath: string, companyManager: CompanyManager): string {
    const manifest = this.loadManifest(companyManager);
    const version = manifest.versions.find((v) => v.id === backupId);
    if (!version) {
      throw new Error(`Backup version id "${backupId}" not found.`);
    }

    if (!fs.existsSync(version.filePath)) {
      throw new Error(`Backup file does not exist on disk: ${version.filePath}`);
    }

    fs.copyFileSync(version.filePath, destPath);
    return destPath;
  }

  public static verifyBackupIntegrity(
    backupIdOrPath: string,
    companyManager: CompanyManager,
    passphrase = 'DefaultBGSBackupPassword2026'
  ): {
    valid: boolean;
    checksumSha256: string;
    expectedSha256?: string;
    encrypted: boolean;
    fileName: string;
    sizeBytes: number;
    error?: string;
  } {
    const manifest = this.loadManifest(companyManager);
    const meta = manifest.versions.find((v) => v.id === backupIdOrPath || v.filePath === backupIdOrPath);
    const targetPath = meta ? meta.filePath : backupIdOrPath;
    if (!targetPath || !fs.existsSync(targetPath)) {
      return {
        valid: false,
        checksumSha256: '',
        expectedSha256: meta?.checksumSha256,
        encrypted: false,
        fileName: meta?.fileName || 'Unknown',
        sizeBytes: 0,
        error: 'Backup file missing on disk.',
      };
    }

    const raw = fs.readFileSync(targetPath);
    const isEncrypted =
      raw.length >= 8 &&
      (raw.subarray(0, 8).equals(MAGIC_HEADER_V1) || raw.subarray(0, 8).equals(MAGIC_HEADER_V2));

    if (!isEncrypted) {
      const magic = raw.toString('utf-8', 0, 15);
      if (!magic.startsWith('SQLite format 3')) {
        return {
          valid: false,
          checksumSha256: '',
          expectedSha256: meta?.checksumSha256,
          encrypted: false,
          fileName: path.basename(targetPath),
          sizeBytes: raw.length,
          error: 'File is not a valid SQLite 3 database snapshot.',
        };
      }
      const checksumSha256 = crypto.createHash('sha256').update(raw).digest('hex');
      const matches = !meta?.checksumSha256 || meta.checksumSha256 === checksumSha256;
      return {
        valid: matches,
        checksumSha256,
        expectedSha256: meta?.checksumSha256,
        encrypted: false,
        fileName: path.basename(targetPath),
        sizeBytes: raw.length,
        error: matches ? undefined : 'SHA-256 checksum mismatch.',
      };
    }

    const parsedPkg = parseEncryptedPackage(raw);
    if ('error' in parsedPkg) {
      return {
        valid: false,
        checksumSha256: '',
        expectedSha256: meta?.checksumSha256,
        encrypted: true,
        fileName: path.basename(targetPath),
        sizeBytes: raw.length,
        error: parsedPkg.error,
      };
    }

    const tryPassphrases = Array.from(
      new Set([passphrase, 'DefaultBGSBackupPassword2026', 'bgs-cloud-vault', 'bgs-auto-local-vault'].filter(Boolean))
    );
    for (const pass of tryPassphrases) {
      try {
        const key = crypto.scryptSync(pass, parsedPkg.salt, 32);
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, parsedPkg.iv);
        decipher.setAuthTag(parsedPkg.tag);
        const decrypted = Buffer.concat([decipher.update(parsedPkg.ciphertext), decipher.final()]);
        if (!decrypted.toString('utf-8', 0, 15).startsWith('SQLite format 3')) continue;
        const checksumSha256 = crypto.createHash('sha256').update(decrypted).digest('hex');
        const expected = meta?.checksumSha256 || parsedPkg.header?.sha256;
        const matches = !expected || expected === checksumSha256;
        return {
          valid: matches,
          checksumSha256,
          expectedSha256: expected,
          encrypted: true,
          fileName: path.basename(targetPath),
          sizeBytes: raw.length,
          error: matches ? undefined : 'SHA-256 checksum mismatch against manifest.',
        };
      } catch {
        // Try next passphrase
      }
    }

    return {
      valid: false,
      checksumSha256: '',
      expectedSha256: meta?.checksumSha256,
      encrypted: true,
      fileName: path.basename(targetPath),
      sizeBytes: raw.length,
      error: 'Unable to decrypt backup package (wrong passphrase or corrupted auth tag).',
    };
  }

  public static async restoreSqliteSnapshot(
    sqlitePath: string,
    companyManager: CompanyManager
  ): Promise<RestoreBackupResult> {
    if (!fs.existsSync(sqlitePath)) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: `SQLite file not found: ${sqlitePath}`,
      };
    }

    const buf = fs.readFileSync(sqlitePath);
    if (!buf.toString('utf-8', 0, 15).startsWith('SQLite format 3')) {
      return {
        success: false,
        companyId: '',
        companyName: '',
        checksumSha256: '',
        restoredAt: new Date().toISOString(),
        error: 'Selected file is not a valid SQLite 3 database.',
      };
    }

    return await this.applyRestoredDatabaseBuffer(
      buf,
      {
        sourceName: path.basename(sqlitePath),
        entityId: path.basename(sqlitePath),
        passphrase: 'DefaultBGSBackupPassword2026',
      },
      companyManager
    );
  }
}
