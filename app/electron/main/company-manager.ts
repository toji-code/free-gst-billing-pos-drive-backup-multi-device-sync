import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import {
  CloseFiscalYearInput,
  CloseFiscalYearResult,
  CompanyDeletionStats,
  CompanyDeviceRole,
  CompanyMeta,
  CompanyProfile,
  CompanyRegistry,
  CompanySyncKindCanonical,
} from '../../src/types/company';
import { closeActiveDatabase, closeActiveDatabaseAsync, openDatabase, getDatabaseConnection, hasActiveDatabaseConnection } from '../db/connection';
import { SQL_TXN_TOTAL } from '../db/accounting-metrics';
import { MigrationRunner } from '../db/migrations/runner';
import { CompanyRepository } from '../db/repositories/company.repo';
import { UserRepository } from '../db/repositories/user.repo';
import { SecureVaultService } from '../services/secure-vault.service';
import { SecurityService } from '../services/security.service';
import { DeviceIdentityService } from './device-identity';

function computeDefaultFiscalYearLabel(refDate = new Date()): string {
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1; // 1-12
  const fyStart = month >= 4 ? year : year - 1;
  return `FY ${fyStart}-${String(fyStart + 1).slice(-2)}`;
}

export interface DeletedCompanyTombstone {
  companyUuid: string;
  companyName: string;
  slug: string;
  deletedAt: string;
}

export class CompanyManager {
  private baseDir: string;
  private companiesDir: string;
  private registryFile: string;
  private deletedCompaniesFile: string;
  private backupsDir: string;
  private registry: CompanyRegistry = { activeCompanyId: null, companies: [] };
  private startupCompanyPicked = false;
  private isRevoking = false;

  constructor() {
    // Isolated application directory in local app data: %APPDATA%/BillingApp
    try {
      this.baseDir = path.join(app.getPath('userData'), 'BillingApp');
    } catch {
      this.baseDir = path.join(process.cwd(), '.data');
    }

    this.companiesDir = path.join(this.baseDir, 'companies');
    this.backupsDir = path.join(this.baseDir, 'backups');
    this.registryFile = path.join(this.baseDir, 'companies.json');
    this.deletedCompaniesFile = path.join(this.baseDir, 'deleted_companies.json');

    this.ensureDirectories();
    this.loadRegistry();
  }

  private ensureDirectories(): void {
    [this.baseDir, this.companiesDir, this.backupsDir].forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  private loadRegistry(): void {
    if (fs.existsSync(this.registryFile)) {
      try {
        const raw = fs.readFileSync(this.registryFile, 'utf-8');
        this.registry = JSON.parse(raw);
        let changed = false;
        for (const c of this.registry.companies) {
          if (!c.companyUuid) {
            c.companyUuid = crypto.randomUUID();
            changed = true;
          }
          if (!c.deviceRole || c.deviceRole === 'OFFLINE') {
            c.deviceRole = 'STANDALONE';
            changed = true;
          }
          if (!c.syncKind || c.syncKind === 'LOCAL') {
            c.syncKind = c.deviceRole === 'HOST' || c.deviceRole === 'CLIENT' ? 'LAN_SYNCED' : 'LOCAL_ONLY';
            changed = true;
          } else if (c.syncKind === 'CLOUD') {
            c.syncKind = 'CLOUD_SYNCED';
            changed = true;
          } else if (c.syncKind === 'LAN') {
            c.syncKind = 'LAN_SYNCED';
            changed = true;
          }
        }
        if (this.deduplicateRegistrySync()) {
          changed = true;
        }
        if (changed) this.saveRegistry();
      } catch (err) {
        console.error('[CompanyManager] Error parsing companies.json, creating new:', err);
        this.registry = { activeCompanyId: null, companies: [] };
      }
    } else {
      this.registry = { activeCompanyId: null, companies: [] };
      this.saveRegistry();
    }
  }

  private saveRegistry(): void {
    fs.writeFileSync(this.registryFile, JSON.stringify(this.registry, null, 2), 'utf-8');
  }

  /**
   * Synchronous registry deduplication for exact same dbPath or identical companyUuid entries.
   */
  private deduplicateRegistrySync(): boolean {
    let changed = false;
    const seenPaths = new Map<string, CompanyMeta>();
    const seenRootUuids = new Map<string, CompanyMeta>();
    const kept: CompanyMeta[] = [];

    // Sort so active or most recently opened entries win cleanly
    const ordered = [...this.registry.companies].sort((a, b) => {
      if (a.id === this.registry.activeCompanyId) return -1;
      if (b.id === this.registry.activeCompanyId) return 1;
      return String(b.lastOpenedAt || b.createdAt || '').localeCompare(
        String(a.lastOpenedAt || a.createdAt || '')
      );
    });

    for (const c of ordered) {
      const resolvedPath = c.dbPath ? path.resolve(c.dbPath).toLowerCase() : '';
      if (resolvedPath && seenPaths.has(resolvedPath)) {
        const winner = seenPaths.get(resolvedPath)!;
        if (this.registry.activeCompanyId === c.id) {
          this.registry.activeCompanyId = winner.id;
        }
        changed = true;
        continue;
      }

      if (!c.isFiscalArchive && !c.parentCompanyId && c.companyUuid && seenRootUuids.has(c.companyUuid)) {
        const winner = seenRootUuids.get(c.companyUuid)!;
        if (this.registry.activeCompanyId === c.id) {
          this.registry.activeCompanyId = winner.id;
        }
        if (winner.syncKind === 'LOCAL_ONLY' && c.syncKind && c.syncKind !== 'LOCAL_ONLY') {
          winner.syncKind = c.syncKind;
        }
        if (c.hasCloudBackup && !winner.hasCloudBackup) {
          winner.hasCloudBackup = true;
          if (c.lastCloudBackupAt) winner.lastCloudBackupAt = c.lastCloudBackupAt;
        }
        changed = true;
        continue;
      }

      if (resolvedPath) seenPaths.set(resolvedPath, c);
      if (!c.isFiscalArchive && !c.parentCompanyId && c.companyUuid) {
        seenRootUuids.set(c.companyUuid, c);
      }
      kept.push(c);
    }

    if (changed) {
      this.registry.companies = kept;
    }
    return changed;
  }

  /**
   * One-time / startup audit: cleans up any duplicate root companies sharing the same normalized business name
   * when one is an empty/stale clone created by legacy Cloud restore or auto-seed bugs.
   */
  private async deduplicateDuplicateNamedCompanies(): Promise<void> {
    const roots = this.registry.companies.filter((c) => !c.isFiscalArchive && !c.parentCompanyId);
    const byName = new Map<string, CompanyMeta[]>();
    for (const c of roots) {
      const k = c.name.trim().toLowerCase();
      if (!k) continue;
      const list = byName.get(k) || [];
      list.push(c);
      byName.set(k, list);
    }

    const dupGroups = Array.from(byName.values()).filter((g) => g.length > 1);
    if (dupGroups.length === 0) return;

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3');
    let changed = false;

    const inspectScore = (c: CompanyMeta): { txns: number; items: number; parties: number; mtime: number } => {
      if (!c.dbPath || !fs.existsSync(c.dbPath)) return { txns: -1, items: 0, parties: 0, mtime: 0 };
      try {
        const tmp = new Database(c.dbPath, { readonly: true, fileMustExist: true });
        try {
          const scalar = (sql: string) => {
            const row = tmp.prepare(sql).get() as any;
            return row ? Number(row.cnt || 0) : 0;
          };
          return {
            txns: scalar('SELECT COUNT(*) AS cnt FROM kb_transactions WHERE COALESCE(is_deleted, 0) = 0'),
            items: scalar('SELECT COUNT(*) AS cnt FROM kb_items WHERE COALESCE(is_deleted, 0) = 0'),
            parties: scalar('SELECT COUNT(*) AS cnt FROM kb_parties WHERE COALESCE(is_deleted, 0) = 0'),
            mtime: Date.parse(c.lastOpenedAt || c.createdAt || '') || 0,
          };
        } finally {
          tmp.close();
        }
      } catch {
        return { txns: 0, items: 0, parties: 0, mtime: 0 };
      }
    };

    for (const group of dupGroups) {
      const scored = group.map((c) => ({ company: c, ...inspectScore(c) }));
      scored.sort((a, b) => {
        if (a.txns !== b.txns) return b.txns - a.txns;
        if (a.items !== b.items) return b.items - a.items;
        if (a.parties !== b.parties) return b.parties - a.parties;
        if (a.company.id === this.registry.activeCompanyId) return -1;
        if (b.company.id === this.registry.activeCompanyId) return 1;
        return b.mtime - a.mtime;
      });

      const keeper = scored[0].company;
      for (let i = 1; i < scored.length; i++) {
        const dupe = scored[i];
        const sameGstin =
          !keeper.gstin ||
          !dupe.company.gstin ||
          keeper.gstin.trim().toUpperCase() === dupe.company.gstin.trim().toUpperCase();
        // Only auto-remove empty duplicate clones or missing DB pointers so real separate books are never lost
        if (!sameGstin || (dupe.txns > 0 && dupe.company.companyUuid !== keeper.companyUuid)) {
          continue;
        }
        if (this.registry.activeCompanyId === dupe.company.id) {
          this.registry.activeCompanyId = keeper.id;
        }
        if (keeper.syncKind === 'LOCAL_ONLY' && dupe.company.syncKind && dupe.company.syncKind !== 'LOCAL_ONLY') {
          keeper.syncKind = dupe.company.syncKind;
        }
        if (dupe.company.hasCloudBackup && !keeper.hasCloudBackup) {
          keeper.hasCloudBackup = true;
          if (dupe.company.lastCloudBackupAt) keeper.lastCloudBackupAt = dupe.company.lastCloudBackupAt;
        }
        this.registry.companies = this.registry.companies.filter((x) => x.id !== dupe.company.id);
        changed = true;
        console.log(
          `[CompanyManager] Auto-deduplicated empty/stale duplicate company "${dupe.company.name}" (${dupe.company.id}) into "${keeper.name}" (${keeper.id})`
        );
      }
    }

    if (changed) {
      this.saveRegistry();
    }
  }

  public getRegistry(): CompanyRegistry {
    return this.registry;
  }

  public getBackupsDir(): string {
    const custom = this.getCustomBackupsDir();
    if (custom) {
      try {
        if (!fs.existsSync(custom)) fs.mkdirSync(custom, { recursive: true });
        return custom;
      } catch {
        // Disconnected drive or read-only folder — fall back safely to default AppData folder
      }
    }
    if (!fs.existsSync(this.backupsDir)) {
      fs.mkdirSync(this.backupsDir, { recursive: true });
    }
    return this.backupsDir;
  }

  public getDefaultBackupsDir(): string {
    return this.backupsDir;
  }

  private getBackupConfigPath(): string {
    return path.join(this.baseDir, 'backup-config.json');
  }

  public getCustomBackupsDir(): string {
    try {
      const cfgPath = this.getBackupConfigPath();
      if (!fs.existsSync(cfgPath)) return '';
      const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
      const dir = String(raw?.customBackupDirectory || '').trim();
      return dir;
    } catch {
      return '';
    }
  }

  private probeWritableDirectory(dirPath: string): { ok: boolean; exists: boolean; error?: string } {
    const clean = String(dirPath || '').trim();
    if (!clean) return { ok: false, exists: false, error: 'Folder path cannot be empty.' };
    if (process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(clean)) {
      return { ok: false, exists: false, error: 'Windows drive path is unavailable on this platform.' };
    }
    if (!path.isAbsolute(clean)) {
      return { ok: false, exists: false, error: 'Backup directory must be an absolute path.' };
    }
    try {
      const root = path.parse(path.resolve(clean)).root;
      if (root && !fs.existsSync(root)) {
        return { ok: false, exists: false, error: `Drive or mount point "${root}" is not connected.` };
      }
      if (!fs.existsSync(clean)) {
        fs.mkdirSync(clean, { recursive: true });
      }
      const stat = fs.statSync(clean);
      if (!stat.isDirectory()) {
        return { ok: false, exists: false, error: 'Selected path is not a folder.' };
      }
      const probe = path.join(clean, `.bgs-write-probe-${process.pid}-${Date.now()}.tmp`);
      fs.writeFileSync(probe, 'ok', 'utf-8');
      fs.unlinkSync(probe);
      return { ok: true, exists: true };
    } catch (err: any) {
      return {
        ok: false,
        exists: fs.existsSync(clean),
        error: `Selected folder is not writable — please choose another location. (${err?.code || err?.message || 'Permission denied'})`,
      };
    }
  }

  public getBackupDirectoryInfo(): {
    directory: string;
    defaultDirectory: string;
    isCustom: boolean;
    writable: boolean;
    exists: boolean;
    warning?: string;
  } {
    const custom = this.getCustomBackupsDir();
    if (custom) {
      const probe = this.probeWritableDirectory(custom);
      if (probe.ok) {
        return {
          directory: custom,
          defaultDirectory: this.backupsDir,
          isCustom: true,
          writable: true,
          exists: true,
        };
      }
      return {
        directory: this.backupsDir,
        defaultDirectory: this.backupsDir,
        isCustom: false,
        writable: true,
        exists: fs.existsSync(this.backupsDir),
        warning: `Custom backup folder "${custom}" unavailable (${probe.error}). Falling back to default folder.`,
      };
    }
    return {
      directory: this.backupsDir,
      defaultDirectory: this.backupsDir,
      isCustom: false,
      writable: this.probeWritableDirectory(this.backupsDir).ok,
      exists: fs.existsSync(this.backupsDir),
    };
  }

  public setCustomBackupDirectory(dirPath: string): {
    success: boolean;
    directory: string;
    defaultDirectory: string;
    isCustom: boolean;
    writable: boolean;
    exists: boolean;
    error?: string;
  } {
    const raw = String(dirPath || '').trim();
    if (!raw || (process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(raw)) || !path.isAbsolute(raw)) {
      const errMsg = !raw
        ? 'Folder path cannot be empty.'
        : process.platform !== 'win32' && /^[A-Za-z]:[\\/]/.test(raw)
        ? 'Windows drive path is unavailable on this platform.'
        : 'Backup directory must be an absolute path.';
      return {
        success: false,
        directory: this.getBackupsDir(),
        defaultDirectory: this.backupsDir,
        isCustom: Boolean(this.getCustomBackupsDir()),
        writable: false,
        exists: false,
        error: errMsg,
      };
    }
    const clean = path.resolve(raw);
    const probe = this.probeWritableDirectory(clean);
    if (!probe.ok) {
      return {
        success: false,
        directory: this.getBackupsDir(),
        defaultDirectory: this.backupsDir,
        isCustom: Boolean(this.getCustomBackupsDir()),
        writable: false,
        exists: probe.exists,
        error: probe.error,
      };
    }
    fs.writeFileSync(
      this.getBackupConfigPath(),
      JSON.stringify({ customBackupDirectory: clean, updatedAt: new Date().toISOString() }, null, 2),
      'utf-8'
    );
    return {
      success: true,
      directory: clean,
      defaultDirectory: this.backupsDir,
      isCustom: true,
      writable: true,
      exists: true,
    };
  }

  public resetBackupDirectory(): {
    success: boolean;
    directory: string;
    defaultDirectory: string;
    isCustom: boolean;
  } {
    try {
      const cfgPath = this.getBackupConfigPath();
      if (fs.existsSync(cfgPath)) fs.unlinkSync(cfgPath);
    } catch {
      // ignore
    }
    if (!fs.existsSync(this.backupsDir)) fs.mkdirSync(this.backupsDir, { recursive: true });
    return {
      success: true,
      directory: this.backupsDir,
      defaultDirectory: this.backupsDir,
      isCustom: false,
    };
  }

  public getCompaniesDir(): string {
    return this.companiesDir;
  }

  public getBaseDir(): string {
    return this.baseDir;
  }

  public listCompanies(): CompanyMeta[] {
    return this.registry.companies;
  }

  /**
   * Registers an already-validated `.sqlite` database file (e.g. Host LAN import)
   * as a brand-new separate company without modifying the currently active company.
   */
  public registerExistingCompanyDb(input: {
    name: string;
    dbPath: string;
    dbFileName: string;
    companyUuid?: string;
    gstin?: string;
    state?: string;
    phone?: string;
    suffixIfCollides?: string;
  }): CompanyMeta {
    const baseName = String(input.name || 'Host Company').trim() || 'Host Company';
    const hasCollision = (candidate: string) =>
      this.registry.companies.some(
        (c) => !c.isFiscalArchive && !c.parentCompanyId && c.name.trim().toLowerCase() === candidate.toLowerCase()
      );
    let resolvedName = baseName;
    if (hasCollision(resolvedName)) {
      const suffix = input.suffixIfCollides || 'Synced from Host';
      resolvedName = `${baseName} (${suffix})`;
      let counter = 2;
      while (hasCollision(resolvedName)) {
        resolvedName = `${baseName} (${suffix} ${counter})`;
        counter += 1;
      }
    }

    const id = 'COMP_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const meta: CompanyMeta = {
      id,
      companyUuid: input.companyUuid || crypto.randomUUID(),
      deviceRole: 'CLIENT',
      syncKind: 'LAN_SYNCED',
      name: resolvedName,
      gstin: input.gstin || undefined,
      state: input.state || '29-Karnataka',
      phone: input.phone || undefined,
      dbFileName: input.dbFileName,
      dbPath: input.dbPath,
      createdAt: new Date().toISOString(),
      lastOpenedAt: new Date().toISOString(),
      fiscalYearLabel: computeDefaultFiscalYearLabel(),
    };
    this.registry.companies.push(meta);
    this.saveRegistry();
    return meta;
  }

  public unregisterCompanyById(companyId: string): void {
    this.registry.companies = this.registry.companies.filter((c) => c.id !== companyId);
    this.saveRegistry();
  }

  public getActiveCompany(): CompanyMeta | null {
    if (!this.registry.activeCompanyId) return null;
    return this.registry.companies.find((c) => c.id === this.registry.activeCompanyId) || null;
  }

  public isStartupCompanyPicked(): boolean {
    if (this.registry.companies.length <= 1) return true;
    return this.startupCompanyPicked;
  }

  public markStartupCompanyPicked(): void {
    this.startupCompanyPicked = true;
  }

  public resetStartupCompanyPicked(): void {
    this.startupCompanyPicked = false;
  }

  public async initialize(): Promise<CompanyMeta | null> {
    await this.purgeRevokedCompaniesAtBoot();
    this.deduplicateRegistrySync();
    await this.deduplicateDuplicateNamedCompanies().catch((err) =>
      console.warn('[CompanyManager] Duplicate audit skipped:', err)
    );
    if (this.registry.companies.length === 0) {
      console.log('[CompanyManager] Zero local companies found — awaiting non-blocking Welcome onboarding.');
      this.registry.activeCompanyId = null;
      this.saveRegistry();
      return null;
    }

    const validCompanies = this.registry.companies.filter(
      (c) => Boolean(c.dbPath && fs.existsSync(c.dbPath))
    );
    if (validCompanies.length === 0) {
      console.warn('[CompanyManager] No valid SQLite databases found on disk — falling back to Welcome onboarding.');
      this.registry.activeCompanyId = null;
      this.saveRegistry();
      await closeActiveDatabaseAsync();
      return null;
    }

    let active = this.getActiveCompany();
    if (!active || !active.dbPath || !fs.existsSync(active.dbPath)) {
      active = validCompanies[0];
      this.registry.activeCompanyId = active.id;
      this.saveRegistry();
    }

    let changed = false;
    for (const c of this.registry.companies) {
      if (!c.companyUuid) {
        c.companyUuid = crypto.randomUUID();
        changed = true;
      }
      if (!c.deviceRole || c.deviceRole === 'OFFLINE') {
        c.deviceRole = 'STANDALONE';
        changed = true;
      }
      if (!c.syncKind || c.syncKind === 'LOCAL') {
        c.syncKind = c.deviceRole === 'HOST' || c.deviceRole === 'CLIENT' ? 'LAN_SYNCED' : 'LOCAL_ONLY';
        changed = true;
      } else if (c.syncKind === 'CLOUD') {
        c.syncKind = 'CLOUD_SYNCED';
        changed = true;
      } else if (c.syncKind === 'LAN') {
        c.syncKind = 'LAN_SYNCED';
        changed = true;
      }
      if (!c.fiscalYearLabel && !c.isFiscalArchive) {
        c.fiscalYearLabel = computeDefaultFiscalYearLabel();
        changed = true;
      }
    }
    if (changed) this.saveRegistry();

    try {
      await this.openCompanyDatabase(active);
      // Auto-open last active company on startup (LoginScreen still gates by Company PIN Lock if enabled)
      this.startupCompanyPicked = true;
      if (active.companyUuid) {
        SecureVaultService.syncRuntimeToCompany(active.companyUuid, {
          syncKind: active.syncKind,
          deviceRole: active.deviceRole,
          primaryHostDeviceId: active.primaryHostDeviceId,
        });
      }
      return active;
    } catch (openErr) {
      console.error('[CompanyManager] Failed opening startup company DB — falling back cleanly to Company Selector:', openErr);
      await closeActiveDatabaseAsync();
      this.startupCompanyPicked = false;
      return null;
    }
  }

  public async createCompany(
    profile: CompanyProfile,
    options?: {
      companyUuid?: string;
      deviceRole?: CompanyDeviceRole;
      syncKind?: CompanySyncKindCanonical;
      primaryHostDeviceId?: string;
      isDemo?: boolean;
      googleEmail?: string;
      skipDuplicateNameCheck?: boolean;
    }
  ): Promise<CompanyMeta> {
    const cleanName = String(profile.firm_name || '').trim();
    if (!cleanName) {
      throw new Error('Business name is required.');
    }

    if (!options?.skipDuplicateNameCheck) {
      const normalized = cleanName.toLowerCase();
      const dup = this.registry.companies.find(
        (c) =>
          !c.isFiscalArchive &&
          !c.parentCompanyId &&
          c.name.trim().toLowerCase() === normalized
      );
      if (dup) {
        throw new Error(
          'A company with this name already exists. Please choose a unique business name.'
        );
      }
    }

    const id = 'COMP_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const companyUuid = options?.companyUuid || crypto.randomUUID();
    const deviceRole: CompanyDeviceRole = options?.deviceRole || 'STANDALONE';
    // Every company defaults strictly to LOCAL_ONLY unless Cloud/LAN sync is explicitly joined/enabled for this UUID
    const syncKind: CompanySyncKindCanonical = options?.syncKind || 'LOCAL_ONLY';
    const sanitizedName = cleanName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 24);
    const dbFileName = `${sanitizedName}_${id}.sqlite`;
    const dbPath = path.join(this.companiesDir, dbFileName);

    const meta: CompanyMeta = {
      id,
      companyUuid,
      deviceRole,
      syncKind,
      ...(options?.primaryHostDeviceId ? { primaryHostDeviceId: options.primaryHostDeviceId } : {}),
      ...(options?.isDemo ? { isDemo: true } : {}),
      ...(options?.googleEmail ? { googleEmail: options.googleEmail } : {}),
      name: cleanName,
      gstin: profile.firm_gstin_number || undefined,
      state: profile.firm_state,
      phone: profile.firm_phone || undefined,
      email: profile.firm_email || undefined,
      address: profile.firm_address || undefined,
      pincode: profile.firm_pincode || undefined,
      dbFileName,
      dbPath,
      createdAt: new Date().toISOString(),
      lastOpenedAt: new Date().toISOString(),
      fiscalYearLabel: computeDefaultFiscalYearLabel(),
    };

    // Open DB, run migrations and seed data
    const conn = await openDatabase(dbPath);
    const runner = new MigrationRunner(conn);
    runner.runMigrations();

    // Save profile to kb_firms and record immutable company_uuid (+ sync_kind, device_role & optional is_demo flag)
    const companyRepo = new CompanyRepository();
    companyRepo.saveProfile({ ...profile, firm_name: cleanName });
    const upsertSetting = (k: string, v: string) =>
      conn
        .prepare(
          `INSERT INTO kb_settings (setting_key, setting_value)
           VALUES (?, ?)
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
        )
        .run(k, v);
    upsertSetting('company_uuid', companyUuid);
    upsertSetting('sync_kind', syncKind);
    upsertSetting('device_role', deviceRole);
    if (options?.primaryHostDeviceId) upsertSetting('primary_host_device_id', options.primaryHostDeviceId);
    if (options?.isDemo) upsertSetting('is_demo', '1');

    SecureVaultService.syncRuntimeToCompany(companyUuid, {
      syncKind,
      deviceRole,
      primaryHostDeviceId: options?.primaryHostDeviceId,
    });

    this.registry.companies.push(meta);
    this.registry.activeCompanyId = id;
    this.startupCompanyPicked = true;
    this.saveRegistry();

    console.log(`[CompanyManager] Company "${profile.firm_name}" (${companyUuid}) created at ${dbPath}`);
    return meta;
  }

  public async findOrCreateIsolatedWorkspaceForUuid(input: {
    companyUuid: string;
    companyName: string;
    state?: string;
    gstin?: string;
    phone?: string;
    deviceRole: CompanyDeviceRole;
    syncKind?: CompanySyncKindCanonical;
    primaryHostDeviceId?: string;
    googleEmail?: string;
  }): Promise<CompanyMeta> {
    const resolvedKind: CompanySyncKindCanonical =
      input.syncKind ||
      (input.googleEmail
        ? 'CLOUD_SYNCED'
        : input.deviceRole === 'HOST' || input.deviceRole === 'CLIENT'
          ? 'LAN_SYNCED'
          : 'LOCAL_ONLY');

    const normalizedCloudName = String(input.companyName || '').trim().toLowerCase();
    const normalizedCloudGstin = String(input.gstin || '').trim().toUpperCase();

    const existing =
      this.registry.companies.find(
        (c) => !c.isFiscalArchive && !c.parentCompanyId && c.companyUuid === input.companyUuid
      ) ||
      this.registry.companies.find(
        (c) =>
          !c.isFiscalArchive &&
          !c.parentCompanyId &&
          ((normalizedCloudName && c.name.trim().toLowerCase() === normalizedCloudName) ||
            (normalizedCloudGstin && c.gstin && c.gstin.trim().toUpperCase() === normalizedCloudGstin))
      );

    if (existing) {
      if (input.companyUuid) existing.companyUuid = input.companyUuid;
      if (input.companyName?.trim()) existing.name = input.companyName.trim();
      if (input.gstin !== undefined && input.gstin.trim()) existing.gstin = input.gstin.trim();
      if (input.state?.trim()) existing.state = input.state.trim();
      existing.deviceRole = input.deviceRole;
      existing.syncKind = resolvedKind;
      if (input.primaryHostDeviceId) existing.primaryHostDeviceId = input.primaryHostDeviceId;
      if (input.googleEmail) existing.googleEmail = input.googleEmail;
      this.saveRegistry();
      const switched = await this.switchCompany(existing.id);
      if (hasActiveDatabaseConnection() && input.companyUuid) {
        try {
          getDatabaseConnection()
            .prepare(
              `INSERT INTO kb_settings (setting_key, setting_value) VALUES ('company_uuid', ?)
               ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
            )
            .run(input.companyUuid);
        } catch {
          // ignore
        }
      }
      return switched;
    }

    return await this.createCompany(
      {
        firm_name: input.companyName || 'Synced Company',
        firm_state: input.state || '29-Karnataka',
        firm_gstin_number: input.gstin || '',
        firm_phone: input.phone || '',
        firm_invoice_prefix: 'INV',
        firm_invoice_number: 0,
        firm_tax_invoice_prefix: 'TAX',
        firm_business_type: 1,
      },
      {
        companyUuid: input.companyUuid,
        deviceRole: input.deviceRole,
        syncKind: resolvedKind,
        primaryHostDeviceId: input.primaryHostDeviceId,
        googleEmail: input.googleEmail,
        skipDuplicateNameCheck: true,
      }
    );
  }

  public async getOrCreateDemoSandbox(): Promise<CompanyMeta> {
    const existingDemo = this.registry.companies.find(
      (c) =>
        !c.isFiscalArchive &&
        !c.parentCompanyId &&
        (c.isDemo === true ||
          c.name.trim().toLowerCase() === 'demo store (sample workspace)')
    );
    if (existingDemo) {
      if (!existingDemo.isDemo) {
        existingDemo.isDemo = true;
        this.saveRegistry();
      }
      return await this.switchCompany(existingDemo.id);
    }

    return await this.createCompany(
      {
        firm_name: 'Demo Store (Sample Workspace)',
        firm_state: '29-Karnataka',
        firm_phone: '',
        firm_invoice_prefix: 'INV',
        firm_invoice_number: 0,
        firm_tax_invoice_prefix: 'TAX',
        firm_business_type: 1,
      },
      {
        deviceRole: 'STANDALONE',
        syncKind: 'LOCAL_ONLY',
        isDemo: true,
        skipDuplicateNameCheck: true,
      }
    );
  }

  public async createDefaultOfflineWorkspace(): Promise<CompanyMeta> {
    return await this.getOrCreateDemoSandbox();
  }

  public async switchCompany(companyId: string): Promise<CompanyMeta> {
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) {
      throw new Error(`Company with id "${companyId}" not found in registry.`);
    }

    this.startupCompanyPicked = true;
    await this.openCompanyDatabase(target);

    this.registry.activeCompanyId = companyId;
    target.lastOpenedAt = new Date().toISOString();
    this.saveRegistry();

    if (target.companyUuid) {
      SecureVaultService.syncRuntimeToCompany(target.companyUuid, {
        syncKind: target.syncKind,
        deviceRole: target.deviceRole,
        primaryHostDeviceId: target.primaryHostDeviceId,
      });
    }

    return target;
  }

  public updateCompanyRole(
    companyId: string,
    role: CompanyDeviceRole,
    googleEmail?: string,
    primaryHostDeviceId?: string
  ): void {
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) return;
    target.deviceRole = role;
    if (primaryHostDeviceId) {
      target.primaryHostDeviceId = primaryHostDeviceId;
    } else if (role === 'HOST') {
      target.primaryHostDeviceId = DeviceIdentityService.getOrCreateIdentity().deviceUuid;
    }
    if (googleEmail) {
      target.googleEmail = googleEmail;
      target.syncKind = 'CLOUD_SYNCED';
    } else if (role === 'HOST' || role === 'CLIENT') {
      target.syncKind = target.syncKind === 'CLOUD_SYNCED' ? 'CLOUD_SYNCED' : 'LAN_SYNCED';
    }
    this.saveRegistry();
  }

  public syncImportedCompanyProfile(
    companyId: string,
    profile: {
      name?: string;
      gstin?: string;
      state?: string;
      phone?: string;
      email?: string;
      address?: string;
      pincode?: string;
    }
  ): void {
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) return;
    let changed = false;
    const isPlaceholderName =
      !target.name?.trim() ||
      target.name.trim().toLowerCase() === 'my business enterprise' ||
      target.name.trim().toLowerCase() === 'imported company' ||
      target.name.trim().toLowerCase() === 'migrated company';
    if (profile.name?.trim() && isPlaceholderName) {
      target.name = profile.name.trim();
      changed = true;
    }
    if (profile.gstin?.trim() && !target.gstin?.trim()) {
      target.gstin = profile.gstin.trim();
      changed = true;
    }
    if (profile.state?.trim() && !target.state?.trim()) {
      target.state = profile.state.trim();
      changed = true;
    }
    if (profile.phone?.trim() && !target.phone?.trim()) {
      target.phone = profile.phone.trim();
      changed = true;
    }
    if (profile.email?.trim() && !target.email?.trim()) {
      target.email = profile.email.trim();
      changed = true;
    }
    if (profile.address?.trim() && !target.address?.trim()) {
      target.address = profile.address.trim();
      changed = true;
    }
    if (profile.pincode?.trim() && !target.pincode?.trim()) {
      target.pincode = profile.pincode.trim();
      changed = true;
    }
    if (changed) this.saveRegistry();
  }

  public updateCompanySyncKind(
    companyId: string,
    syncKind: CompanySyncKindCanonical,
    opts?: { deviceRole?: CompanyDeviceRole; googleEmail?: string; primaryHostDeviceId?: string }
  ): void {
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) return;
    target.syncKind = syncKind;
    if (opts?.deviceRole) target.deviceRole = opts.deviceRole;
    if (opts?.primaryHostDeviceId) {
      target.primaryHostDeviceId = opts.primaryHostDeviceId;
    } else if (opts?.deviceRole === 'HOST') {
      target.primaryHostDeviceId = DeviceIdentityService.getOrCreateIdentity().deviceUuid;
    }
    if (opts?.googleEmail) target.googleEmail = opts.googleEmail;
    this.saveRegistry();

    if (companyId === this.registry.activeCompanyId && hasActiveDatabaseConnection()) {
      try {
        const conn = getDatabaseConnection();
        const upsert = (k: string, v: string) =>
          conn
            .prepare(
              `INSERT INTO kb_settings (setting_key, setting_value)
               VALUES (?, ?)
               ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
            )
            .run(k, v);
        upsert('sync_kind', String(syncKind));
        if (target.deviceRole) upsert('device_role', String(target.deviceRole));
        if (target.primaryHostDeviceId) upsert('primary_host_device_id', target.primaryHostDeviceId);
      } catch {
        // ignore if kb_settings unavailable
      }
    }
  }

  /**
   * Persists verified cloud backup state strictly per companyUuid in companies.json.
   * Promotes hasCloudBackup when Drive/Hive returns verified file(s), and reverts cleanly
   * to Local DB when all cloud backups are removed (unless Live Drive Sync is active).
   */
  public markCompanyCloudBackedUp(
    companyUuid: string,
    backedUp: boolean,
    timestamp?: string
  ): CompanyMeta | null {
    const cleanUuid = String(companyUuid || '').trim();
    if (!cleanUuid) return null;

    const target =
      this.registry.companies.find(
        (c) => !c.isFiscalArchive && !c.parentCompanyId && (c.companyUuid === cleanUuid || c.id === cleanUuid)
      ) || this.registry.companies.find((c) => c.companyUuid === cleanUuid || c.id === cleanUuid);
    if (!target) return null;

    const resolvedUuid = target.companyUuid || cleanUuid;
    let changed = false;

    if (backedUp) {
      if (target.hasCloudBackup !== true) {
        target.hasCloudBackup = true;
        changed = true;
      }
      const nextTs = timestamp || new Date().toISOString();
      if (!target.lastCloudBackupAt || nextTs > target.lastCloudBackupAt) {
        target.lastCloudBackupAt = nextTs;
        changed = true;
      }
    } else {
      if (target.hasCloudBackup) {
        target.hasCloudBackup = false;
        changed = true;
      }
      if (target.lastCloudBackupAt) {
        delete target.lastCloudBackupAt;
        changed = true;
      }
      const syncCfg = SecureVaultService.getSyncConfig();
      const liveDriveActive =
        syncCfg?.pairedCompanyUuid === resolvedUuid &&
        (syncCfg?.syncMode === 'DRIVE_DELTA' || syncCfg?.syncMode === 'HYBRID');
      if (!liveDriveActive && target.syncKind === 'CLOUD_SYNCED') {
        target.syncKind =
          target.deviceRole === 'HOST' || target.deviceRole === 'CLIENT'
            ? 'LAN_SYNCED'
            : 'LOCAL_ONLY';
        changed = true;
        if (target.id === this.registry.activeCompanyId && hasActiveDatabaseConnection()) {
          try {
            getDatabaseConnection()
              .prepare(
                `INSERT INTO kb_settings (setting_key, setting_value)
                 VALUES ('sync_kind', ?)
                 ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
              )
              .run(String(target.syncKind));
          } catch {
            // ignore
          }
        }
      }
    }

    if (changed) {
      this.saveRegistry();
      if (target.companyUuid) {
        SecureVaultService.syncRuntimeToCompany(target.companyUuid, {
          syncKind: target.syncKind,
          deviceRole: target.deviceRole,
          primaryHostDeviceId: target.primaryHostDeviceId,
        });
      }
    }
    return target;
  }

  /**
   * Imports a restored backup SQLite buffer for a company_uuid not yet on this PC,
   * appending " (Restored)" if another companyUuid already owns the same display name.
   */
  public async importRestoredCompanyWorkspace(input: {
    companyUuid: string;
    companyName: string;
    gstin?: string;
    state?: string;
    phone?: string;
    dbBuffer: Buffer;
    fromCloud?: boolean;
    backupTimestamp?: string;
  }): Promise<CompanyMeta> {
    const cleanUuid = String(input.companyUuid || '').trim() || crypto.randomUUID();
    const existingByUuid = this.registry.companies.find(
      (c) => !c.isFiscalArchive && !c.parentCompanyId && c.companyUuid === cleanUuid
    );
    if (existingByUuid) {
      await closeActiveDatabaseAsync();
      fs.writeFileSync(existingByUuid.dbPath, input.dbBuffer);
      const switched = await this.switchCompany(existingByUuid.id);
      if (input.fromCloud) {
        this.markCompanyCloudBackedUp(cleanUuid, true, input.backupTimestamp);
      }
      return switched;
    }

    const baseName = String(input.companyName || 'Restored Company').trim() || 'Restored Company';
    const hasNameCollision = (candidate: string) =>
      this.registry.companies.some(
        (c) =>
          !c.isFiscalArchive &&
          !c.parentCompanyId &&
          c.companyUuid !== cleanUuid &&
          c.name.trim().toLowerCase() === candidate.toLowerCase()
      );

    let resolvedName = baseName;
    if (hasNameCollision(resolvedName)) {
      resolvedName = `${baseName} (Restored)`;
      let counter = 2;
      while (hasNameCollision(resolvedName)) {
        resolvedName = `${baseName} (Restored ${counter})`;
        counter += 1;
      }
    }

    const id = 'COMP_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const sanitizedName = resolvedName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 24) || 'Company';
    const dbFileName = `${sanitizedName}_${id}.sqlite`;
    const dbPath = path.join(this.companiesDir, dbFileName);
    fs.writeFileSync(dbPath, input.dbBuffer);

    const syncKind: CompanySyncKindCanonical = input.fromCloud ? 'CLOUD_SYNCED' : 'LOCAL_ONLY';
    const meta: CompanyMeta = {
      id,
      companyUuid: cleanUuid,
      deviceRole: 'STANDALONE',
      syncKind,
      ...(input.fromCloud
        ? { hasCloudBackup: true, lastCloudBackupAt: input.backupTimestamp || new Date().toISOString() }
        : {}),
      name: resolvedName,
      gstin: input.gstin || undefined,
      state: input.state || '29-Karnataka',
      phone: input.phone || undefined,
      dbFileName,
      dbPath,
      createdAt: new Date().toISOString(),
      lastOpenedAt: new Date().toISOString(),
      fiscalYearLabel: computeDefaultFiscalYearLabel(),
    };

    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();

    try {
      conn
        .prepare(
          `INSERT INTO kb_settings (setting_key, setting_value)
           VALUES ('company_uuid', ?)
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
        )
        .run(cleanUuid);
      if (resolvedName !== baseName) {
        conn.prepare('UPDATE kb_firms SET firm_name = ? WHERE firm_id = 1').run(resolvedName);
      }
      const firm = conn
        .prepare('SELECT firm_name, firm_gstin_number, firm_state, firm_phone, firm_email, firm_address, firm_pincode FROM kb_firms LIMIT 1')
        .get() as any;
      if (firm) {
        if (firm.firm_gstin_number) meta.gstin = firm.firm_gstin_number;
        if (firm.firm_state) meta.state = firm.firm_state;
        if (firm.firm_phone) meta.phone = firm.firm_phone;
        if (firm.firm_email) meta.email = firm.firm_email;
        if (firm.firm_address) meta.address = firm.firm_address;
        if (firm.firm_pincode) meta.pincode = firm.firm_pincode;
      }
    } catch {
      // ignore optional metadata read failures
    }

    this.registry.companies.push(meta);
    this.registry.activeCompanyId = meta.id;
    this.startupCompanyPicked = true;
    this.saveRegistry();

    SecureVaultService.syncRuntimeToCompany(cleanUuid, {
      syncKind: meta.syncKind,
      deviceRole: meta.deviceRole,
    });

    return meta;
  }

  public validateAndSyncProfileRename(profile: CompanyProfile): void {
    const active = this.getActiveCompany();
    if (!active) return;
    const cleanName = String(profile.firm_name || '').trim();
    if (!cleanName) {
      throw new Error('Business name is required.');
    }
    const activeRootId = active.parentCompanyId || active.id;
    const normalized = cleanName.toLowerCase();
    const collision = this.registry.companies.find(
      (c) =>
        !c.isFiscalArchive &&
        !c.parentCompanyId &&
        c.id !== activeRootId &&
        c.name.trim().toLowerCase() === normalized
    );
    if (collision) {
      throw new Error(
        'A company with this name already exists. Please choose a unique business name.'
      );
    }

    const rootMeta = this.registry.companies.find((c) => c.id === activeRootId);
    const hasLogoInProfile = Boolean((profile as any)?.extended && (profile as any).extended.logo_data_url !== undefined);
    const normalizedLogo = hasLogoInProfile
      ? (String((profile as any).extended.logo_data_url || '').trim() || null)
      : undefined;
    if (rootMeta) {
      rootMeta.name = cleanName;
      rootMeta.gstin = profile.firm_gstin_number || undefined;
      rootMeta.state = profile.firm_state;
      rootMeta.phone = profile.firm_phone || undefined;
      rootMeta.email = profile.firm_email || undefined;
      rootMeta.address = profile.firm_address || undefined;
      rootMeta.pincode = profile.firm_pincode || undefined;
      if (normalizedLogo !== undefined) {
        rootMeta.logoDataUrl = normalizedLogo;
      }
    }
    if (active.id !== activeRootId) {
      active.gstin = profile.firm_gstin_number || undefined;
      active.state = profile.firm_state;
      active.phone = profile.firm_phone || undefined;
      active.email = profile.firm_email || undefined;
      active.address = profile.firm_address || undefined;
      active.pincode = profile.firm_pincode || undefined;
      if (normalizedLogo !== undefined) {
        active.logoDataUrl = normalizedLogo;
      }
    }
    this.saveRegistry();
  }

  public syncActiveCompanyLogo(
    logoDataUrl: string | null | undefined,
    opts?: { onlyIfUnset?: boolean }
  ): void {
    const active = this.getActiveCompany();
    if (!active) return;
    if (opts?.onlyIfUnset && active.logoDataUrl !== undefined) return;
    const normalized = String(logoDataUrl || '').trim() || null;
    if (active.logoDataUrl === normalized) return;
    const activeRootId = active.parentCompanyId || active.id;
    const rootMeta = this.registry.companies.find((c) => c.id === activeRootId);
    let changed = false;
    if (rootMeta && (!opts?.onlyIfUnset || rootMeta.logoDataUrl === undefined)) {
      if (rootMeta.logoDataUrl !== normalized) {
        rootMeta.logoDataUrl = normalized;
        changed = true;
      }
    }
    if (active.id !== activeRootId && (!opts?.onlyIfUnset || active.logoDataUrl === undefined)) {
      if (active.logoDataUrl !== normalized) {
        active.logoDataUrl = normalized;
        changed = true;
      }
    }
    if (changed) this.saveRegistry();
  }

  public async getCompaniesDeletionStats(): Promise<Record<string, CompanyDeletionStats>> {
    const rootCompanies = this.registry.companies.filter((c) => !c.parentCompanyId);
    const nameCounts = new Map<string, number>();
    for (const c of rootCompanies) {
      const k = c.name.trim().toLowerCase();
      nameCounts.set(k, (nameCounts.get(k) || 0) + 1);
    }

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const Database = require('better-sqlite3');
    const out: Record<string, CompanyDeletionStats> = {};
    const deviceLockEnabled = SecureVaultService.getDeviceLockConfig().enabled;

    for (const c of rootCompanies) {
      let invoiceCount = 0;
      let partiesCount = 0;
      let itemsCount = 0;
      let totalTurnover = 0;
      let requiresPin = deviceLockEnabled;
      const isDuplicate = (nameCounts.get(c.name.trim().toLowerCase()) || 0) > 1;
      const isDemo = Boolean(c.isDemo) || c.name.trim().toLowerCase() === 'demo store (sample workspace)';

      const readCountsFromConn = (queryFn: (sql: string) => any) => {
        try {
          const txnRow = queryFn(
            'SELECT COUNT(*) AS cnt, COALESCE(SUM(txn_total_amount), 0) AS total FROM kb_transactions WHERE txn_type IN (1, 2, 9) AND COALESCE(is_deleted, 0) = 0'
          );
          invoiceCount = Number(txnRow?.cnt || 0);
          totalTurnover = Number(txnRow?.total || 0);
        } catch {
          invoiceCount = 0;
          totalTurnover = 0;
        }
        try {
          const pRow = queryFn('SELECT COUNT(*) AS cnt FROM kb_parties WHERE COALESCE(is_deleted, 0) = 0');
          partiesCount = Number(pRow?.cnt || 0);
        } catch {
          partiesCount = 0;
        }
        try {
          const iRow = queryFn('SELECT COUNT(*) AS cnt FROM kb_items WHERE COALESCE(is_deleted, 0) = 0');
          itemsCount = Number(iRow?.cnt || 0);
        } catch {
          itemsCount = 0;
        }
        try {
          const pinRow = queryFn("SELECT setting_value FROM kb_settings WHERE setting_key = 'multi_user_pin_enabled' LIMIT 1");
          if (String(pinRow?.setting_value || '0') === '1') {
            requiresPin = true;
          }
        } catch {
          // ignore
        }
      };

      if (c.id === this.registry.activeCompanyId && hasActiveDatabaseConnection()) {
        const db = getDatabaseConnection();
        readCountsFromConn((sql) => db.prepare(sql).get());
      } else if (c.dbPath && fs.existsSync(c.dbPath)) {
        try {
          const tmpDb = new Database(c.dbPath, { readonly: true, fileMustExist: true });
          try {
            readCountsFromConn((sql) => tmpDb.prepare(sql).get());
          } finally {
            tmpDb.close();
          }
        } catch {
          // keep zero counts
        }
      }

      const isDuplicateOrDemo = isDuplicate || isDemo;
      out[c.id] = {
        companyId: c.id,
        companyName: c.name,
        invoiceCount,
        partiesCount,
        itemsCount,
        totalTurnover,
        isDuplicateOrDemo,
        isDemo,
        canDelete: true,
        requiresPin,
      };
    }

    return out;
  }

  public getDeletedCompanyTombstones(): DeletedCompanyTombstone[] {
    if (!fs.existsSync(this.deletedCompaniesFile)) return [];
    try {
      const parsed = JSON.parse(fs.readFileSync(this.deletedCompaniesFile, 'utf-8'));
      return Array.isArray(parsed?.companies) ? parsed.companies : Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  public recordDeletedCompanyTombstone(entry: { companyUuid: string; companyName: string }): DeletedCompanyTombstone[] {
    const cleanUuid = String(entry.companyUuid || '').trim();
    const cleanName = String(entry.companyName || '').trim();
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'default_company';

    const list = this.getDeletedCompanyTombstones();
    const nextItem: DeletedCompanyTombstone = {
      companyUuid: cleanUuid,
      companyName: cleanName,
      slug,
      deletedAt: new Date().toISOString(),
    };
    const filtered = list.filter(
      (t) =>
        !(cleanUuid && t.companyUuid === cleanUuid) &&
        !(cleanName && t.companyName.trim().toLowerCase() === cleanName.toLowerCase())
    );
    filtered.unshift(nextItem);
    fs.writeFileSync(
      this.deletedCompaniesFile,
      JSON.stringify({ updatedAt: nextItem.deletedAt, companies: filtered }, null, 2),
      'utf-8'
    );
    return filtered;
  }

  public async deleteCompanySafely(input: {
    companyId: string;
    typedConfirm: string;
    consentAccepted: boolean;
    ownerPin?: string;
    deleteCloudData?: boolean;
  }): Promise<{ switchedToCompanyId?: string; zeroCompanies: boolean }> {
    const target = this.registry.companies.find((c) => c.id === input.companyId && !c.parentCompanyId);
    if (!target) {
      throw new Error(`Company "${input.companyId}" not found.`);
    }
    if (!input.consentAccepted) {
      throw new Error('Stage 2 Incomplete: You must accept the irreversible deletion consequence checkbox.');
    }
    if (String(input.typedConfirm || '').trim() !== 'CONFIRM') {
      throw new Error('Stage 3 Incomplete: Type exact CONFIRM (case-sensitive) to permanently delete.');
    }

    const stats = await this.getCompaniesDeletionStats();
    const info = stats[input.companyId];
    if (info?.requiresPin) {
      const pinVal = String(input.ownerPin || '').trim();
      if (!pinVal) {
        throw new Error('Owner PIN is required to permanently delete a company.');
      }
      const deviceLock = SecureVaultService.getDeviceLockConfig();
      if (deviceLock.enabled) {
        if (!SecureVaultService.verifyDeviceLockPin(pinVal)) {
          throw new Error('Incorrect App Lock PIN.');
        }
      } else if (hasActiveDatabaseConnection()) {
        const secStatus = SecurityService.getActiveSecurityStatus(getDatabaseConnection());
        if (secStatus.multiUserStaffEnabled) {
          const check = new UserRepository(getDatabaseConnection()).verifyOwnerSecret(pinVal);
          if (!check.valid) {
            throw new Error(check.error || 'Incorrect Owner PIN.');
          }
        }
      }
    }

    const groupBooks = this.registry.companies.filter(
      (c) => c.id === input.companyId || c.parentCompanyId === input.companyId
    );
    const remaining = this.registry.companies.filter(
      (c) => c.id !== input.companyId && c.parentCompanyId !== input.companyId
    );

    const activeWasInsideGroup = groupBooks.some((c) => c.id === this.registry.activeCompanyId);
    let switchedToCompanyId: string | undefined;

    if (activeWasInsideGroup) {
      const fallback = remaining.find((c) => !c.isFiscalArchive) || remaining[0];
      if (fallback) {
        await this.switchCompany(fallback.id);
        switchedToCompanyId = fallback.id;
      } else {
        await closeActiveDatabaseAsync();
        this.registry.activeCompanyId = null;
        this.startupCompanyPicked = false;
      }
    }

    this.registry.companies = remaining;
    this.saveRegistry();

    const targetUuid = target.companyUuid || target.id;
    const tombstones = this.recordDeletedCompanyTombstone({
      companyUuid: targetUuid,
      companyName: target.name,
    });

    const resolvedCompaniesDir = path.resolve(this.companiesDir);
    for (const book of groupBooks) {
      try {
        const resolvedDb = path.resolve(book.dbPath);
        if (resolvedDb.startsWith(resolvedCompaniesDir) && fs.existsSync(resolvedDb)) {
          fs.unlinkSync(resolvedDb);
        }
      } catch (err) {
        console.warn('[CompanyManager] Could not delete company DB file:', err);
      }
    }

    if (input.deleteCloudData !== false) {
      try {
        const { DriveDeltaSyncService } = await import('../services/drive-delta-sync.service');
        const { GoogleDriveBackupService } = await import('../services/google-drive-backup.service');
        await Promise.all([
          DriveDeltaSyncService.purgeDeletedCompanyFromCloud(
            { companyUuid: targetUuid, companyName: target.name },
            tombstones
          ),
          GoogleDriveBackupService.deleteCompanyDriveBackups(targetUuid, target.name),
        ]);
      } catch (err) {
        console.warn('[CompanyManager] Cloud purge after local delete warning:', err);
      }
    }

    return { switchedToCompanyId, zeroCompanies: remaining.length === 0 };
  }

  public async deleteEmptyCompany(
    companyId: string
  ): Promise<{ switchedToCompanyId?: string; zeroCompanies: boolean }> {
    return await this.deleteCompanySafely({
      companyId,
      typedConfirm: 'CONFIRM',
      consentAccepted: true,
      deleteCloudData: true,
    });
  }

  private async openCompanyDatabase(meta: CompanyMeta): Promise<void> {
    const conn = await openDatabase(meta.dbPath);
    try {
      const { assertDatabaseIntegrityQuickCheck, redactSensitiveString } = require('../services/governance-safety');
      try {
        assertDatabaseIntegrityQuickCheck(conn);
      } catch (integrityErr: any) {
        console.error('[CompanyManager] Startup quick_check failed:', redactSensitiveString(integrityErr?.message || integrityErr));
        try {
          conn.close();
        } catch {
          // ignore close error on corrupted DB
        }
        throw integrityErr;
      }
    } catch (err: any) {
      if (err?.code === 'DB_CORRUPTED') {
        throw err;
      }
    }
    const runner = new MigrationRunner(conn);
    runner.runMigrations();
    // Remove redundant ensureSearchIndexes call — openDatabase() already fast-paths it.

    // Boot-time revocation trap: verify this device hasn't been revoked in company_security_policy
    try {
      const identity = DeviceIdentityService.getOrCreateIdentity();
      const cfg = SecureVaultService.getSyncConfig();
      const policy = SecurityService.getCompanySecurityPolicy(conn);
      const isRevoked =
        SecureVaultService.isCompanyRevoked(meta.id) ||
        (meta.companyUuid ? SecureVaultService.isCompanyRevoked(meta.companyUuid) : false) ||
        policy.revokedDeviceIds.includes(identity.deviceUuid) ||
        (cfg.deviceId ? policy.revokedDeviceIds.includes(cfg.deviceId) : false);
      if (isRevoked) {
        await this.executeRevokeAndWipe(meta.companyUuid || meta.id);
        throw new Error('REVOKED_AND_WIPED: Terminal access was revoked by Host PC.');
      }
    } catch (err: any) {
      if (String(err?.message || '').includes('REVOKED_AND_WIPED')) {
        throw err;
      }
    }

    // Lazily hydrate legacy kb_settings logo into companies.json metadata if unset
    if (meta.logoDataUrl === undefined) {
      try {
        const row = conn
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_logo_data_url' LIMIT 1")
          .get() as { setting_value?: string } | undefined;
        const val = String(row?.setting_value || '').trim();
        if (val) {
          this.syncActiveCompanyLogo(val, { onlyIfUnset: true });
        }
      } catch {
        // Ignore if kb_settings not populated yet
      }
    }
  }

  public async backupActiveCompany(customDestDir?: string): Promise<string> {
    const active = this.getActiveCompany();
    if (!active) {
      throw new Error('No active company to backup.');
    }

    const conn = getDatabaseConnection();
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `BACKUP_${active.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_${timestamp}.sqlite`;
    let backupPath = '';
    const trimmed = String(customDestDir || '').trim();
    if (trimmed) {
      if (trimmed.toLowerCase().endsWith('.sqlite') || trimmed.toLowerCase().endsWith('.db')) {
        const parentDir = path.dirname(trimmed);
        if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });
        backupPath = trimmed;
      } else {
        if (!fs.existsSync(trimmed)) fs.mkdirSync(trimmed, { recursive: true });
        backupPath = path.join(trimmed, backupName);
      }
    } else {
      const targetDir = this.getBackupsDir();
      if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
      backupPath = path.join(targetDir, backupName);
    }

    conn.backup(backupPath);
    console.log(`[CompanyManager] Backup created at: ${backupPath}`);
    return backupPath;
  }

  private async unlinkFileWithRetry(filePath: string, retries = 4): Promise<void> {
    if (!filePath || !fs.existsSync(filePath)) return;
    for (let i = 0; i < retries; i++) {
      try {
        fs.unlinkSync(filePath);
        return;
      } catch (err: any) {
        const code = String(err?.code || '');
        if ((code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') && i < retries - 1) {
          await new Promise((r) => setTimeout(r, 120));
          continue;
        }
        console.warn(`[CompanyManager] Deferred cleanup (${code || err?.message}): ${filePath}`);
        return;
      }
    }
  }

  private async wipeCompanyDiskArtifacts(meta: CompanyMeta): Promise<void> {
    const resolvedCompaniesDir = path.resolve(this.companiesDir);
    const baseDb = meta.dbPath ? path.resolve(meta.dbPath) : '';
    const dbVariants = baseDb
      ? [
          baseDb,
          `${baseDb}-wal`,
          `${baseDb}-shm`,
          `${baseDb}.bak`,
          baseDb.replace(/\.sqlite$/i, '.db'),
          `${baseDb.replace(/\.sqlite$/i, '.db')}-wal`,
          `${baseDb.replace(/\.sqlite$/i, '.db')}-shm`,
        ]
      : [];
    for (const p of Array.from(new Set(dbVariants))) {
      if (p.startsWith(resolvedCompaniesDir)) {
        await this.unlinkFileWithRetry(p);
      }
    }

    const nameSlug = String(meta.name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const uuidLower = String(meta.companyUuid || '').toLowerCase();
    const idLower = String(meta.id || '').toLowerCase();
    const backupDirs = [
      this.backupsDir,
      SecureVaultService.getDriveBackupSettings().localBackupDir || '',
    ].filter(Boolean);

    for (const dir of backupDirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        const entries = fs.readdirSync(dir);
        for (const file of entries) {
          const lower = file.toLowerCase();
          if (!lower.endsWith('.bgs') && !lower.endsWith('.bgsbak') && !lower.endsWith('.sqlite') && !lower.endsWith('.db')) continue;
          const matchesUuid = uuidLower && lower.includes(uuidLower);
          const matchesId = idLower && lower.includes(idLower);
          const matchesSlug = nameSlug && nameSlug.length >= 3 && lower.includes(nameSlug);
          if (matchesUuid || matchesId || matchesSlug) {
            await this.unlinkFileWithRetry(path.join(dir, file));
          }
        }
      } catch {
        // ignore unreadable backup directory
      }
    }
  }

  public async purgeRevokedCompaniesAtBoot(): Promise<void> {
    const revokedIds = new Set(SecureVaultService.getRevokedCompanyIds());
    if (revokedIds.size === 0) return;

    const toPurge = this.registry.companies.filter(
      (c) => revokedIds.has(c.id) || (c.companyUuid && revokedIds.has(c.companyUuid))
    );
    if (toPurge.length === 0) return;

    for (const c of toPurge) {
      await this.wipeCompanyDiskArtifacts(c);
      if (c.companyUuid) {
        SecureVaultService.clearCompanySyncProfile(c.companyUuid);
        SecureVaultService.clearOfflineLease(c.companyUuid);
      }
    }

    const purgedIds = new Set(toPurge.map((c) => c.id));
    this.registry.companies = this.registry.companies.filter((c) => !purgedIds.has(c.id));
    if (this.registry.activeCompanyId && purgedIds.has(this.registry.activeCompanyId)) {
      this.registry.activeCompanyId = this.registry.companies[0]?.id || null;
      this.startupCompanyPicked = false;
    }
    this.saveRegistry();
  }

  public async executeRevokeAndWipe(companyIdOrUuid?: string): Promise<{
    wiped: boolean;
    companyUuid?: string;
    companyName?: string;
    zeroCompanies: boolean;
  }> {
    if (this.isRevoking) {
      return { wiped: false, zeroCompanies: this.registry.companies.length === 0 };
    }
    this.isRevoking = true;
    try {
      const targetKey = String(companyIdOrUuid || '').trim();
      const matched = targetKey
        ? this.registry.companies.filter(
            (c) => c.id === targetKey || c.companyUuid === targetKey || c.parentCompanyId === targetKey
          )
        : [];
      const fallbackActive = this.getActiveCompany();
      const targets = matched.length > 0 ? matched : fallbackActive ? [fallbackActive] : [];

      const wipedUuid = targets[0]?.companyUuid || targetKey || undefined;
      for (const t of targets) {
        SecureVaultService.markCompanyRevoked(t.id);
        if (t.companyUuid) SecureVaultService.markCompanyRevoked(t.companyUuid);
      }
      if (targetKey) SecureVaultService.markCompanyRevoked(targetKey);

      const wipedName = targets[0]?.name || 'this company';
      try {
        const { LanSyncService } = await import('../services/lan-sync.service');
        const { DriveDeltaSyncService } = await import('../services/drive-delta-sync.service');
        LanSyncService.disconnectClient();
        await LanSyncService.stopHost().catch(() => undefined);
        DriveDeltaSyncService.stopPolling();
      } catch {
        // ignore timer shutdown issues
      }

      // Never lock the client device with a mystery PIN/password on revoke — simply detach and wipe the revoked company cleanly
      await closeActiveDatabaseAsync();
      await new Promise((r) => setTimeout(r, 150));

      for (const t of targets) {
        await this.wipeCompanyDiskArtifacts(t);
        if (t.companyUuid) {
          SecureVaultService.clearCompanySyncProfile(t.companyUuid);
          SecureVaultService.clearOfflineLease(t.companyUuid);
        }
      }
      if (wipedUuid) {
        SecureVaultService.clearCompanySyncProfile(wipedUuid);
        SecureVaultService.clearOfflineLease(wipedUuid);
      }

      const targetIds = new Set(targets.map((t) => t.id));
      this.registry.companies = this.registry.companies.filter((c) => !targetIds.has(c.id));
      this.registry.activeCompanyId = null;
      this.startupCompanyPicked = false;
      this.saveRegistry();

      return {
        wiped: true,
        companyUuid: wipedUuid,
        companyName: wipedName,
        zeroCompanies: this.registry.companies.length === 0,
      };
    } finally {
      this.isRevoking = false;
    }
  }

  public async closeFiscalYearAndRollover(input: CloseFiscalYearInput): Promise<CloseFiscalYearResult> {
    const active = this.getActiveCompany();
    if (!active) {
      throw new Error('No active company found to close fiscal year.');
    }
    if (active.isFiscalArchive) {
      throw new Error('Cannot close an archived fiscal year. Please switch to your active fiscal year first.');
    }

    const conn = getDatabaseConnection();
    const closingDate = input.closingDate || new Date().toISOString().slice(0, 10);

    // 1. Compute Fiscal Year financial summary before archiving
    const salesRow = conn
      .prepare(`
        SELECT COALESCE(SUM(
          CASE WHEN t.txn_type IN (1, 101) THEN ${SQL_TXN_TOTAL('t')}
               WHEN t.txn_type = 21 THEN -(${SQL_TXN_TOTAL('t')})
               ELSE 0 END
        ), 0.0) AS total_sales
        FROM kb_transactions t
        WHERE t.txn_type IN (1, 101, 21) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND SUBSTR(t.txn_date, 1, 10) <= ?
      `)
      .get(closingDate) as any;

    const purchasesRow = conn
      .prepare(`
        SELECT COALESCE(SUM(
          CASE WHEN t.txn_type = 2 THEN ${SQL_TXN_TOTAL('t')}
               WHEN t.txn_type = 23 THEN -(${SQL_TXN_TOTAL('t')})
               ELSE 0 END
        ), 0.0) AS total_purchases
        FROM kb_transactions t
        WHERE t.txn_type IN (2, 23) AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND SUBSTR(t.txn_date, 1, 10) <= ?
      `)
      .get(closingDate) as any;

    const expensesRow = conn
      .prepare(`
        SELECT COALESCE(SUM(${SQL_TXN_TOTAL('t')}), 0.0) AS total_expenses
        FROM kb_transactions t
        WHERE t.txn_type = 7 AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0 AND SUBSTR(t.txn_date, 1, 10) <= ?
      `)
      .get(closingDate) as any;

    const totalSales = Math.round((Number(salesRow?.total_sales || 0)) * 100) / 100;
    const totalPurchases = Math.round((Number(purchasesRow?.total_purchases || 0)) * 100) / 100;
    const totalExpenses = Math.round((Number(expensesRow?.total_expenses || 0)) * 100) / 100;
    const netProfit = Math.round((totalSales - totalPurchases - totalExpenses) * 100) / 100;

    // 2. Freeze a complete copy of the closed fiscal year SQLite database
    const archiveId = 'FY_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
    const baseName = active.name.replace(/\s*\(FY.*?\)$/i, '').trim() || active.name;
    const sanitizedName = baseName.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 20);
    const sanitizedFy = input.closedFiscalYearLabel.replace(/[^a-zA-Z0-9_-]/g, '_').substring(0, 16);
    const archiveFileName = `${sanitizedName}_${sanitizedFy}_${archiveId}.sqlite`;
    const archiveDbPath = path.join(this.companiesDir, archiveFileName);

    const prevArchiveFlagRow = conn
      .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'fiscal_year_archive_readonly'")
      .get() as { setting_value?: string } | undefined;
    try {
      conn
        .prepare(
          `INSERT INTO kb_settings (setting_key, setting_value)
           VALUES ('fiscal_year_archive_readonly', '1')
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
        )
        .run();
      conn.backup(archiveDbPath);
    } finally {
      if (prevArchiveFlagRow?.setting_value !== undefined) {
        conn
          .prepare("UPDATE kb_settings SET setting_value = ? WHERE setting_key = 'fiscal_year_archive_readonly'")
          .run(prevArchiveFlagRow.setting_value);
      } else {
        conn.prepare("DELETE FROM kb_settings WHERE setting_key = 'fiscal_year_archive_readonly'").run();
      }
    }

    const archivedMeta: CompanyMeta = {
      id: archiveId,
      name: `${baseName} (${input.closedFiscalYearLabel})`,
      gstin: active.gstin,
      state: active.state,
      phone: active.phone,
      dbFileName: archiveFileName,
      dbPath: archiveDbPath,
      createdAt: active.createdAt,
      lastOpenedAt: new Date().toISOString(),
      fiscalYearLabel: input.closedFiscalYearLabel,
      isFiscalArchive: true,
      closedAt: new Date().toISOString(),
      closingDate,
      parentCompanyId: active.parentCompanyId || active.id,
      netProfitClosed: netProfit,
    };

    // 3. Roll over the active workspace cleanly:
    // Preserve Parties, Items/Stock/Units/Tax/Categories, Bank Accounts, Stores & Settings.
    // Clear Sales, Purchases, Expenses, Payments, Orders, Challans & Journal Entries for the fresh Fiscal Year.
    const safeDelete = (table: string) => {
      try {
        conn.prepare(`DELETE FROM ${table}`).run();
      } catch {
        // Optional table may not exist in older schemas
      }
    };

    conn.transaction(() => {
      safeDelete('kb_linked_transactions');
      safeDelete('kb_lineitems');
      safeDelete('kb_cheque_register');
      safeDelete('kb_cash_adjustments');
      safeDelete('journal_entry_lines');
      safeDelete('journal_entries');
      safeDelete('kb_item_adjustments');
      safeDelete('store_transfer_items');
      safeDelete('store_transfers');
      safeDelete('manufacturing_orders');
      safeDelete('kb_loan_transactions');
      safeDelete('kb_transactions');

      conn.prepare('UPDATE kb_prefix SET sequence_num = 1').run();
      conn.prepare('UPDATE kb_firms SET firm_invoice_number = 0').run();

      if (input.carryForwardBalances === false) {
        conn.prepare('UPDATE kb_names SET amount = 0.0').run();
        conn.prepare('UPDATE kb_bank_accounts SET opening_balance = 0.0, current_balance = 0.0').run();
        conn.prepare('UPDATE chart_of_accounts SET current_balance = 0.0').run();
      } else {
        conn.prepare('UPDATE kb_bank_accounts SET opening_balance = current_balance').run();
      }
    });

    // 4. Update Registry with new active FY label and archived previous FY entry
    active.fiscalYearLabel = input.newFiscalYearLabel;
    active.lastOpenedAt = new Date().toISOString();
    this.registry.companies.push(archivedMeta);
    this.saveRegistry();

    return {
      success: true,
      archivedCompany: archivedMeta,
      activeCompany: active,
      netProfit,
      totalSales,
      totalPurchases,
      totalExpenses,
      closingDate,
    };
  }

  public renameFiscalYear(companyId: string, newLabel: string): CompanyMeta {
    const clean = (newLabel || '').trim();
    if (!clean) {
      throw new Error('Fiscal year name cannot be empty.');
    }
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) {
      throw new Error(`Fiscal year entry "${companyId}" not found.`);
    }

    target.fiscalYearLabel = clean;
    if (target.isFiscalArchive) {
      const baseName = target.name.replace(/\s*\([^)]*\)\s*$/, '').trim() || target.name;
      target.name = `${baseName} (${clean})`;
    }
    this.saveRegistry();
    return target;
  }

  public setFiscalYearArchived(companyId: string, archived: boolean): CompanyMeta {
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) {
      throw new Error(`Fiscal year entry "${companyId}" not found.`);
    }

    target.isFiscalArchive = archived;
    const baseName = target.name.replace(/\s*\([^)]*\)\s*$/, '').trim() || target.name;
    if (archived && target.fiscalYearLabel) {
      target.name = `${baseName} (${target.fiscalYearLabel})`;
      if (!target.closedAt) target.closedAt = new Date().toISOString();
    } else if (!archived) {
      target.name = baseName;
    }

    this.saveRegistry();
    return target;
  }

  public async deleteFiscalYear(companyId: string): Promise<{ switchedToCompanyId?: string }> {
    const target = this.registry.companies.find((c) => c.id === companyId);
    if (!target) {
      throw new Error(`Fiscal year entry "${companyId}" not found.`);
    }

    const rootId = target.parentCompanyId || target.id;
    const companyBooks = this.registry.companies.filter((c) => (c.parentCompanyId || c.id) === rootId);
    if (companyBooks.length <= 1) {
      throw new Error('Cannot delete the only remaining fiscal year book for this company.');
    }

    const remaining = companyBooks.filter((c) => c.id !== companyId);
    const fallback = remaining.find((c) => !c.isFiscalArchive) || remaining[0];

    // If the deleted book was the root ID for sibling books, re-anchor siblings cleanly to the fallback ID
    if (target.id === rootId && fallback) {
      const newRootId = fallback.id;
      for (const c of remaining) {
        if (c.id === newRootId) {
          delete c.parentCompanyId;
        } else {
          c.parentCompanyId = newRootId;
        }
      }
    }

    let switchedToCompanyId: string | undefined;
    if (this.registry.activeCompanyId === companyId && fallback) {
      await this.switchCompany(fallback.id);
      switchedToCompanyId = fallback.id;
    }

    this.registry.companies = this.registry.companies.filter((c) => c.id !== companyId);
    this.saveRegistry();

    // Remove the isolated SQLite file if inside companiesDir
    try {
      const resolvedDb = path.resolve(target.dbPath);
      const resolvedCompaniesDir = path.resolve(this.companiesDir);
      if (resolvedDb.startsWith(resolvedCompaniesDir) && fs.existsSync(resolvedDb)) {
        fs.unlinkSync(resolvedDb);
      }
    } catch (err) {
      console.warn('[CompanyManager] Could not remove deleted fiscal year DB file:', err);
    }

    return { switchedToCompanyId };
  }
}
