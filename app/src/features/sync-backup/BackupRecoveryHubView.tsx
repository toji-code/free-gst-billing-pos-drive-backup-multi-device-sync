import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  DownloadCloud,
  FolderOpen,
  HardDrive,
  Key,
  Loader2,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Wifi,
} from 'lucide-react';
import { GoogleDriveBackupFile } from '../../../electron/services/google-cloud.service';
import { useAuthStore } from '../../store/auth.store';
import { useCompanyStore } from '../../store/company.store';
import { BackupVersionMeta } from '../../types/migration';
import { SyncStatusSnapshot } from '../../types/sync';
import { getCompanySyncLabel, resolveCompanySyncKind } from '../../utils/company-sync-badge';
import { canRoleManageOAuthKeys } from '../../utils/role-permissions';
import { Button } from '../../components/ui/button';
import { CloudCredentialsModal } from './CloudCredentialsModal';
import { StorageHivePanel } from './StorageHivePanel';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getInitialRouteSnapshot, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

type DriveInterval = 'HOURLY' | 'EVERY_6_HOURS' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'ON_SAVE';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const BackupRecoveryHubView: React.FC = () => {
  const currentUser = useAuthStore((s) => s.currentUser);
  const activeCompany = useCompanyStore((s) => s.activeCompany);
  const isOwner = canRoleManageOAuthKeys(currentUser?.role);
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot | null>(null);

  const isDemoWorkspace =
    Boolean(activeCompany?.isDemo) ||
    (activeCompany?.name || '').trim().toLowerCase() === 'demo store (sample workspace)';
  const activeSyncKind = resolveCompanySyncKind(
    activeCompany,
    syncStatus?.activeCompanyUuid || activeCompany?.companyUuid,
    syncStatus?.config?.syncMode
  );

  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [backingUpBoth, setBackingUpBoth] = useState(false);

  // Google Cloud State
  const [isConnected, setIsConnected] = useState(false);
  const [hasOAuthClient, setHasOAuthClient] = useState(false);
  const [userEmail, setUserEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [userPicture, setUserPicture] = useState<string | undefined>(undefined);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState('');
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(true);
  const [backupOnClose, setBackupOnClose] = useState(false);
  const [backupFrequency, setBackupFrequency] = useState<DriveInterval>('DAILY');
  const [retentionLimit, setRetentionLimit] = useState<number>(15);
  const [scheduleTime, setScheduleTime] = useState<string>('21:00');
  const [scheduleDayOfWeek, setScheduleDayOfWeek] = useState<number>(0);
  const [scheduleDayOfMonth, setScheduleDayOfMonth] = useState<number>(1);
  const [localAutoBackupEnabled, setLocalAutoBackupEnabled] = useState<boolean>(false);
  const [nextBackupAt, setNextBackupAt] = useState<string | null>(null);
  const [driveQuota, setDriveQuota] = useState<{ limitBytes: number; usageBytes: number } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [isCredModalOpen, setIsCredModalOpen] = useState(false);
  const initialSnap = useMemo(() => getInitialRouteSnapshot('sync-backup'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  const [cloudBackups, setCloudBackups] = useState<GoogleDriveBackupFile[]>([]);
  const [cloudSearch, setCloudSearch] = useState(
    () => (typeof initialSnapFilters?.cloudSearch === 'string' ? initialSnapFilters.cloudSearch : '')
  );
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [isBackingUpCloud, setIsBackingUpCloud] = useState(false);
  const [isRestoringId, setIsRestoringId] = useState<string | null>(null);
  const [deletingDriveId, setDeletingDriveId] = useState<string | null>(null);

  // Local Encrypted Vault State
  const [localBackups, setLocalBackups] = useState<BackupVersionMeta[]>([]);
  const [localSearch, setLocalSearch] = useState(
    () => (typeof initialSnapFilters?.localSearch === 'string' ? initialSnapFilters.localSearch : '')
  );
  const [backupsDir, setBackupsDir] = useState('');
  const [localFormat, setLocalFormat] = useState<'bgs' | 'bgsbak' | 'sqlite'>(() =>
    initialSnapFilters?.localFormat === 'sqlite' ? 'sqlite' : 'bgs'
  );
  const [customBackupFolder, setCustomBackupFolder] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [verifyStatusMap, setVerifyStatusMap] = useState<Record<string, { valid: boolean; msg: string }>>({});

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'sync-backup',
    filters: { cloudSearch, localSearch, localFormat },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.cloudSearch === 'string') setCloudSearch(f.cloudSearch);
      if (typeof f.localSearch === 'string') setLocalSearch(f.localSearch);
      if (f.localFormat === 'bgs' || f.localFormat === 'bgsbak' || f.localFormat === 'sqlite') setLocalFormat(f.localFormat);
    },
  });
  useOverlayFocusRestore(isCredModalOpen, captureForOverlay, restoreAfterOverlay);

  const loadCloudBackups = useCallback(async () => {
    setLoadingBackups(true);
    try {
      const [listRes, quotaRes] = await Promise.all([
        window.api.listGoogleCloudBackups(),
        window.api.getGoogleDriveQuota?.(),
      ]);
      if (listRes.success) {
        setCloudBackups(listRes.backups || []);
        await useCompanyStore.getState().loadCompanies();
      } else if (listRes.error) {
        setActionMessage({ type: 'error', text: listRes.error });
      }
      if (quotaRes?.success && quotaRes.quota) {
        setDriveQuota({
          limitBytes: quotaRes.quota.limitBytes,
          usageBytes: quotaRes.quota.usageBytes,
        });
      }
    } catch (err) {
      console.error('[BackupRecoveryHub] cloud list error:', err);
    } finally {
      setLoadingBackups(false);
    }
  }, []);

  const checkGoogleStatus = useCallback(async () => {
    try {
      const res = await window.api.getGoogleCloudStatus();
      setHasOAuthClient(Boolean(res.hasOAuthClient));
      if (res.isConnected && res.user) {
        setIsConnected(true);
        setUserEmail(res.user.email);
        setUserName(res.user.name);
        setAvatarLoadError(false);
        setUserPicture(res.user.picture);
        setLastSyncedAt(res.user.lastSyncedAt || '');
        setAutoBackupEnabled(res.user.autoBackupEnabled ?? true);
        setBackupOnClose(res.user.backupOnClose ?? false);
        setBackupFrequency((res.user.backupFrequency as DriveInterval) || 'DAILY');
        setRetentionLimit(res.user.retentionLimit ?? 15);
        setScheduleTime(res.user.scheduleTime || '21:00');
        setScheduleDayOfWeek(res.user.scheduleDayOfWeek ?? 0);
        setScheduleDayOfMonth(res.user.scheduleDayOfMonth ?? 1);
        setLocalAutoBackupEnabled(Boolean(res.user.localAutoBackupEnabled));
        setNextBackupAt(res.user.nextBackupAt || null);
        if (res.user.localBackupDir && !customBackupFolder) {
          setCustomBackupFolder(res.user.localBackupDir);
        }
        void loadCloudBackups();
      } else {
        setIsConnected(false);
        setCloudBackups([]);
        setDriveQuota(null);
      }
    } catch (err) {
      console.error('[BackupRecoveryHub] google status error:', err);
    }
  }, [loadCloudBackups]);

  const loadLocalBackups = useCallback(async () => {
    try {
      const [res, dirInfo] = await Promise.all([
        window.api.listBackupVersions(),
        window.api.getBackupDirectory ? window.api.getBackupDirectory() : Promise.resolve(null),
      ]);
      if (res.success) {
        setLocalBackups(res.backups || []);
        if (res.backupsDir) setBackupsDir(res.backupsDir);
      }
      if (dirInfo && dirInfo.success) {
        setBackupsDir(dirInfo.directory);
        setCustomBackupFolder(dirInfo.isCustom ? dirInfo.directory : '');
        if (dirInfo.warning) {
          setActionMessage({ type: 'error', text: dirInfo.warning });
        }
      }
    } catch (err) {
      console.error('[BackupRecoveryHub] local list error:', err);
    }
  }, []);

  useEffect(() => {
    void checkGoogleStatus();
    void loadLocalBackups();
    window.api?.getSyncStatus?.().then((res) => {
      if (res.success && res.status) setSyncStatus(res.status);
    });
    const unsubSync = window.api?.onSyncStatusChanged?.((st) => setSyncStatus(st));
    const onGoogleChanged = () => {
      void checkGoogleStatus();
    };
    const onOpenCredentials = () => {
      setIsCredModalOpen(true);
    };
    window.addEventListener('bgs:google-auth-changed', onGoogleChanged);
    window.addEventListener('bgs:open-google-credentials', onOpenCredentials);
    return () => {
      unsubSync?.();
      window.removeEventListener('bgs:google-auth-changed', onGoogleChanged);
      window.removeEventListener('bgs:open-google-credentials', onOpenCredentials);
    };
  }, [checkGoogleStatus, loadLocalBackups]);

  useEffect(() => {
    if (!activeCompany?.id) return;
    if (isConnected) void loadCloudBackups();
    void loadLocalBackups();
  }, [activeCompany?.id, activeCompany?.companyUuid, isConnected, loadCloudBackups, loadLocalBackups]);

  const handleConnectGoogleOAuth = async () => {
    setAuthError(null);
    setActionMessage(null);
    setAuthLoading(true);
    try {
      const res = await window.api.connectGoogleOAuth();
      if (res.success && res.user) {
        setActionMessage({
          type: 'success',
          text: `Connected Google Account ${res.user.email} via OAuth 2.0 PKCE!`,
        });
        await checkGoogleStatus();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
      } else {
        setAuthError(res.error || 'Google OAuth authorization failed.');
      }
    } catch (err: any) {
      setAuthError(err.message || 'Error launching Google OAuth browser login.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogout = async () => {
    if (!confirm('Sign out / disconnect this Google Account? Cloud backups will pause until reconnected.')) {
      return;
    }
    await window.api.logoutGoogle();
    setIsConnected(false);
    setUserEmail('');
    setUserName('');
    setUserPicture(undefined);
    setCloudBackups([]);
    setDriveQuota(null);
    setActionMessage({ type: 'success', text: 'Google Account disconnected cleanly.' });
    window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
  };

  const handleUpdateSchedule = async (partial: {
    autoBackupEnabled?: boolean;
    backupOnClose?: boolean;
    backupFrequency?: DriveInterval;
    retentionLimit?: number;
    scheduleTime?: string;
    scheduleDayOfWeek?: number;
    scheduleDayOfMonth?: number;
    localAutoBackupEnabled?: boolean;
    localBackupDir?: string;
  }) => {
    if (partial.autoBackupEnabled !== undefined) setAutoBackupEnabled(partial.autoBackupEnabled);
    if (partial.backupOnClose !== undefined) setBackupOnClose(partial.backupOnClose);
    if (partial.backupFrequency !== undefined) setBackupFrequency(partial.backupFrequency);
    if (partial.retentionLimit !== undefined) setRetentionLimit(partial.retentionLimit);
    if (partial.scheduleTime !== undefined) setScheduleTime(partial.scheduleTime);
    if (partial.scheduleDayOfWeek !== undefined) setScheduleDayOfWeek(partial.scheduleDayOfWeek);
    if (partial.scheduleDayOfMonth !== undefined) setScheduleDayOfMonth(partial.scheduleDayOfMonth);
    if (partial.localAutoBackupEnabled !== undefined) setLocalAutoBackupEnabled(partial.localAutoBackupEnabled);
    if (partial.localBackupDir !== undefined) setCustomBackupFolder(partial.localBackupDir);
    const res = await window.api.updateGoogleBackupSettings?.(partial);
    if (res?.nextBackupAt !== undefined) {
      setNextBackupAt(res.nextBackupAt);
    }
  };

  const handleCreateDriveBackup = async () => {
    if (
      isDemoWorkspace &&
      !confirm(
        'Demo Sandbox Mode: You are currently inside "Demo Store (Sample Workspace)". Back up sample demo data to Google Drive anyway? (Recommended: Create your real company first.)'
      )
    ) {
      return;
    }
    setIsBackingUpCloud(true);
    setActionMessage(null);
    try {
      const res = await window.api.createGoogleCloudBackup();
      if (res.success && res.backup) {
        setActionMessage({
          type: 'success',
          text: `Encrypted snapshot uploaded to Google Drive: ${res.backup.fileName}`,
        });
        await useCompanyStore.getState().loadCompanies();
        await checkGoogleStatus();
        await loadLocalBackups();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Failed to upload backup to Google Drive.' });
      }
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err.message || 'Cloud backup error.' });
    } finally {
      setIsBackingUpCloud(false);
    }
  };

  const handleBackupBothNow = async () => {
    if (
      isConnected &&
      isDemoWorkspace &&
      !confirm(
        'Demo Sandbox Mode: Uploading from "Demo Store (Sample Workspace)" will push sample data to Google Drive. Create your real company first, or click OK to continue anyway.'
      )
    ) {
      return;
    }
    setBackingUpBoth(true);
    setActionMessage(null);
    try {
      const localRes = await window.api.createEncryptedBackup({
        passphrase: 'DefaultBGSBackupPassword2026',
        format: localFormat,
        customDestDir: customBackupFolder || undefined,
        notes: 'Dual Vault Sync Snapshot',
      });
      await loadLocalBackups();

      if (isConnected) {
        const cloudRes = await window.api.createGoogleCloudBackup();
        await useCompanyStore.getState().loadCompanies();
        await checkGoogleStatus();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
        if (localRes.success && cloudRes.success) {
          setActionMessage({
            type: 'success',
            text: `Saved BOTH Local (.${localFormat}) and Google Drive encrypted backups cleanly!`,
          });
        } else {
          setActionMessage({
            type: localRes.success ? 'success' : 'error',
            text: `Local: ${localRes.success ? 'Saved ✓' : localRes.error} • Cloud: ${cloudRes.success ? 'Uploaded ✓' : cloudRes.error}`,
          });
        }
      } else {
        if (localRes.success && localRes.backup) {
          setActionMessage({
            type: 'success',
            text: `Local backup "${localRes.backup.fileName}" created! Connect Google Drive below to enable dual cloud + local redundancy.`,
          });
        } else {
          setActionMessage({ type: 'error', text: localRes.error || 'Failed to create local backup.' });
        }
      }
    } finally {
      setBackingUpBoth(false);
    }
  };

  const handleRestoreDriveBackup = async (bak: GoogleDriveBackupFile) => {
    if (
      !confirm(
        `CAUTION: Restoring "${bak.fileName}" will replace current active company data (a local safety snapshot is saved automatically first). Continue?`
      )
    ) {
      return;
    }
    setIsRestoringId(bak.id);
    setActionMessage(null);
    try {
      const res = await window.api.restoreGoogleCloudBackup(bak.id);
      if (res.success) {
        setActionMessage({
          type: 'success',
          text: res.message || 'Database restored successfully from Google Drive!',
        });
        await useCompanyStore.getState().loadCompanies();
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        await loadLocalBackups();
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Failed to restore Google Drive backup.' });
      }
    } finally {
      setIsRestoringId(null);
    }
  };

  const handleDeleteDriveBackup = async (bak: GoogleDriveBackupFile) => {
    if (!confirm(`Permanently delete cloud snapshot "${bak.fileName}" from Google Drive?`)) return;
    setDeletingDriveId(bak.id);
    try {
      const res = await window.api.deleteGoogleCloudBackup(bak.id);
      if (res.success) {
        setActionMessage({ type: 'success', text: `Deleted cloud backup "${bak.fileName}".` });
        await loadCloudBackups();
        await useCompanyStore.getState().loadCompanies();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Failed to delete cloud backup.' });
      }
    } finally {
      setDeletingDriveId(null);
    }
  };

  const handlePickCustomFolder = async () => {
    if (window.api.chooseBackupDirectory) {
      const res = await window.api.chooseBackupDirectory();
      if (res.canceled) return;
      if (res.success && res.directory) {
        setCustomBackupFolder(res.directory);
        setBackupsDir(res.directory);
        setActionMessage({ type: 'success', text: `Backup storage folder updated to: ${res.directory}` });
        await loadLocalBackups();
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Selected folder is not writable — please choose another location.' });
      }
      return;
    }
    const dirRes = await window.api.openDirDialog();
    if (!dirRes.canceled && dirRes.filePaths[0]) {
      setCustomBackupFolder(dirRes.filePaths[0]);
      await handleUpdateSchedule({ localBackupDir: dirRes.filePaths[0] });
    }
  };

  const handleResetBackupFolder = async () => {
    if (!window.api.resetBackupDirectory) return;
    const res = await window.api.resetBackupDirectory();
    if (res.success && res.directory) {
      setCustomBackupFolder('');
      setBackupsDir(res.directory);
      setActionMessage({ type: 'success', text: `Reset backup storage folder to default: ${res.directory}` });
      await loadLocalBackups();
    }
  };

  const handleCreateLocalSnapshot = async () => {
    setLocalBusy(true);
    setActionMessage(null);
    try {
      const res = await window.api.createEncryptedBackup({
        passphrase: 'DefaultBGSBackupPassword2026',
        format: localFormat,
        customDestDir: customBackupFolder || undefined,
        notes: `Manual ${localFormat.toUpperCase()} Local Snapshot`,
      });
      if (res.success && res.backup) {
        setActionMessage({
          type: 'success',
          text: `Saved ${localFormat.toUpperCase()} snapshot "${res.backup.fileName}" (SHA-256: ${res.backup.checksumSha256.slice(0, 12)}...)`,
        });
        await loadLocalBackups();
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Failed to create local backup.' });
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const handleRestoreFromAnyFile = async () => {
    const openRes = await window.api.openFileDialog('backup_any');
    if (openRes.canceled || !openRes.filePaths[0]) return;
    const filePath = openRes.filePaths[0];
    if (!confirm(`Restore database from "${filePath}"? An automatic safety snapshot will be saved first.`)) {
      return;
    }
    setLocalBusy(true);
    try {
      const res = await window.api.restoreEncryptedBackup({
        backupFilePath: filePath,
        passphrase: 'DefaultBGSBackupPassword2026',
      });
      if (res.success) {
        setActionMessage({
          type: 'success',
          text: `Restored "${res.companyName}" cleanly! (Checksum: ${(res.checksumSha256 || '').slice(0, 14)})`,
        });
        await useCompanyStore.getState().loadCompanies();
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
        await loadLocalBackups();
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Failed to restore selected file.' });
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const handleVerifyLocalBackup = async (bak: BackupVersionMeta) => {
    const res = await window.api.verifyBackupIntegrity(bak.id, 'DefaultBGSBackupPassword2026');
    setVerifyStatusMap((prev) => ({
      ...prev,
      [bak.id]: {
        valid: res.valid,
        msg: res.valid ? `SHA-256 Valid ✓ (${res.checksumSha256.slice(0, 10)})` : res.error || 'Checksum Failed',
      },
    }));
  };

  const handleExportLocalBackup = async (bak: BackupVersionMeta) => {
    const saveRes = await window.api.saveFileDialog(bak.fileName, bak.fileName.endsWith('.sqlite') ? 'sqlite' : 'bgs');
    if (saveRes.canceled || !saveRes.filePath) return;
    const res = await window.api.exportBackupPackage(bak.id, saveRes.filePath);
    if (res.success) {
      setActionMessage({ type: 'success', text: `Exported backup copy to: ${res.destPath || saveRes.filePath}` });
    } else {
      setActionMessage({ type: 'error', text: res.error || 'Failed to export backup copy.' });
    }
  };

  const handleRestoreLocalHistoryItem = async (bak: BackupVersionMeta) => {
    if (!confirm(`Restore company from local snapshot "${bak.fileName}"?`)) return;
    setLocalBusy(true);
    try {
      const res = await window.api.restoreEncryptedBackup({
        backupId: bak.id,
        backupFilePath: bak.filePath,
        passphrase: 'DefaultBGSBackupPassword2026',
      });
      if (res.success) {
        setActionMessage({ type: 'success', text: `Restored "${bak.fileName}" cleanly!` });
        await useCompanyStore.getState().loadCompanies();
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      } else {
        setActionMessage({ type: 'error', text: res.error || 'Restore failed.' });
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const quotaPct =
    driveQuota && driveQuota.limitBytes > 0
      ? Math.min(100, Math.round((driveQuota.usageBytes / driveQuota.limitBytes) * 100))
      : 0;

  const totalLocalBytes = useMemo(
    () => localBackups.reduce((acc, b) => acc + Number(b.sizeBytes || 0), 0),
    [localBackups]
  );

  const lastLocalTime = localBackups[0]?.createdAt
    ? new Date(localBackups[0].createdAt).toLocaleString()
    : 'Never';

  const filteredCloud = useMemo(() => {
    const q = cloudSearch.trim().toLowerCase();
    if (!q) return cloudBackups;
    return cloudBackups.filter((b) => JSON.stringify(b).toLowerCase().includes(q));
  }, [cloudBackups, cloudSearch]);

  const filteredLocal = useMemo(() => {
    const q = localSearch.trim().toLowerCase();
    if (!q) return localBackups;
    return localBackups.filter((b) => JSON.stringify(b).toLowerCase().includes(q));
  }, [localBackups, localSearch]);

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      <StandardPageHeader
        icon={<ShieldCheck className="w-5 h-5" />}
        iconClassName="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
        title="Backup & Disaster Recovery Center"
        subtitle="Unified Google Cloud Drive auto-backups and local AES-256-GCM encrypted vault with SHA-256 verification and 1-click recovery."
        badge={
          activeCompany && (() => {
            const BadgeIcon =
              activeSyncKind === 'CLOUD_SYNCED'
                ? Cloud
                : activeSyncKind === 'LAN_SYNCED'
                  ? Wifi
                  : Database;
            const badgeCls =
              activeSyncKind === 'CLOUD_SYNCED'
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : activeSyncKind === 'LAN_SYNCED'
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  : 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/25';
            return (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] font-semibold leading-none whitespace-nowrap ${badgeCls}`}
                title={`Active Workspace (${activeCompany.companyUuid || activeCompany.id})`}
              >
                <BadgeIcon className="w-3.5 h-3.5" />
                <span>
                  {activeCompany.name} [{getCompanySyncLabel(activeSyncKind)}]
                </span>
              </span>
            );
          })()
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" disabled={backingUpBoth} onClick={() => void handleBackupBothNow()} className="h-9 px-4 rounded-lg text-[13px] font-semibold">
              {backingUpBoth ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <UploadCloud className="w-4 h-4 mr-1.5" />}
              Backup Both (Cloud + Local)
            </Button>
            <Button variant="outline" size="sm" disabled={localBusy} onClick={() => void handleRestoreFromAnyFile()} className="h-9 px-3.5 rounded-lg text-[13px] font-semibold">
              <DownloadCloud className="w-4 h-4 mr-1.5 text-emerald-600" />
              Restore from File
            </Button>
            {isOwner && (
              <Button variant="outline" size="sm" onClick={() => setIsCredModalOpen(true)} className="h-9 px-3.5 rounded-lg text-[13px] font-semibold">
                <Settings2 className="w-4 h-4 mr-1.5" />
                OAuth &amp; SMTP
              </Button>
            )}
          </div>
        }
      />

      {/* Demo Sandbox Guard */}
      {isDemoWorkspace && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 font-medium">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            <strong>Demo Sandbox Mode</strong> — Create your real company before backing up to Google Drive.
          </span>
        </div>
      )}

      {/* Dual-Vault Health Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Cloud Vault Card */}
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Cloud className="w-4 h-4 text-sky-500" />
              <span>Cloud Vault (Google Drive)</span>
            </div>
            <span
              className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                isConnected
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                  : 'bg-secondary text-muted-foreground border-border'
              }`}
            >
              {isConnected ? 'OAuth Active' : 'Disconnected'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-foreground">{isConnected ? userEmail : 'No Google account linked'}</span>
            <span className="text-[11px] text-muted-foreground">
              Last Sync: {lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Never'}
            </span>
          </div>
          {driveQuota && driveQuota.limitBytes > 0 ? (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>Cloud Snapshots: {cloudBackups.length}</span>
                <span className="font-mono">
                  {formatBytes(driveQuota.usageBytes)} / {formatBytes(driveQuota.limitBytes)} ({quotaPct}%)
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
                <div className="h-full bg-sky-500 rounded-full" style={{ width: `${quotaPct}%` }} />
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-muted-foreground">
              {isConnected ? `${cloudBackups.length} encrypted backup files on Google Drive` : 'Sign in with Google below to enable cloud redundancy'}
            </div>
          )}
        </div>

        {/* Local Vault Card */}
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <HardDrive className="w-4 h-4 text-blue-600" />
              <span>Local Encrypted Vault (.bgs / .sqlite)</span>
            </div>
            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30">
              {localBackups.length} Snapshots ({formatBytes(totalLocalBytes)})
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
            <span className="truncate" title={backupsDir}>
              Vault Path: {backupsDir || 'Default App Backups Folder'}
            </span>
            <span className={`shrink-0 text-[9.5px] font-bold px-2 py-0.5 rounded-full border ${
              customBackupFolder
                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                : 'bg-secondary text-muted-foreground border-border'
            }`}>
              {customBackupFolder ? 'Custom' : 'Default'}
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Last Local Snapshot: {lastLocalTime}</span>
            <button
              type="button"
              onClick={() => void window.api.openBackupFolder()}
              className="text-primary font-semibold hover:underline inline-flex items-center gap-1"
            >
              <FolderOpen className="w-3 h-3" /> Open Folder
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {actionMessage && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            actionMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionMessage.text}</span>
          </div>
          <button type="button" onClick={() => setActionMessage(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Unified Side-by-Side Cloud + Local Backup Hub */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        {/* PANEL A: Google Cloud Drive Backups & Scheduler */}
        <div className="space-y-5">
            <div className="bg-card border border-border rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <div className="flex items-center gap-2.5">
                  {userPicture && !avatarLoadError ? (
                    <img
                      src={userPicture}
                      alt={userName || 'Google Profile'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarLoadError(true)}
                      className="w-9 h-9 rounded-full border border-border object-cover shrink-0"
                    />
                  ) : isConnected && (userName || userEmail) ? (
                    <div className="w-9 h-9 rounded-full bg-blue-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {(userName || userEmail || 'G')[0].toUpperCase()}
                    </div>
                  ) : (
                    <div className="p-2 bg-sky-500/10 text-sky-600 rounded-xl shrink-0">
                      <Mail className="w-5 h-5" />
                    </div>
                  )}
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Google Account &amp; Cloud Drive</h3>
                    <p className="text-[11px] text-muted-foreground">Live OAuth 2.0 PKCE • Folder: BGS_Billing_Backups</p>
                  </div>
                </div>
                {isConnected && (
                  <Button variant="primary" size="sm" disabled={isBackingUpCloud} onClick={handleCreateDriveBackup}>
                    {isBackingUpCloud ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5 mr-1" />}
                    Backup to Drive
                  </Button>
                )}
              </div>

              {isConnected ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-secondary/40 border border-border rounded-xl px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {userPicture && !avatarLoadError ? (
                        <img
                          src={userPicture}
                          alt={userName || 'Google Account'}
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarLoadError(true)}
                          className="w-8 h-8 rounded-full border border-border object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-blue-600 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                          {(userName || userEmail || 'G')[0].toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-foreground truncate">{userName}</div>
                        <div className="text-[11px] text-muted-foreground truncate">{userEmail}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" size="sm" onClick={handleConnectGoogleOAuth} disabled={authLoading}>
                        <RefreshCw className="w-3 h-3 mr-1" /> Switch
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleGoogleLogout}
                        className="text-rose-600 hover:bg-rose-500/10"
                      >
                        <LogOut className="w-3 h-3 mr-1" /> Sign Out
                      </Button>
                    </div>
                  </div>

                  {/* Custom Multi-Channel Backup Scheduler */}
                  <div className="rounded-xl border border-border/80 bg-background/60 p-3.5 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-foreground uppercase tracking-wider text-[10px]">
                        Custom Automated Backup Scheduler
                      </span>
                      {nextBackupAt && (autoBackupEnabled || localAutoBackupEnabled) && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                          Next: {new Date(nextBackupAt).toLocaleString()}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="flex items-center justify-between gap-2 p-2 rounded-lg border border-border/70 bg-card/50 cursor-pointer">
                        <span className="font-medium text-foreground">Cloud Drive Schedule</span>
                        <input
                          type="checkbox"
                          checked={autoBackupEnabled}
                          onChange={(e) => void handleUpdateSchedule({ autoBackupEnabled: e.target.checked })}
                          className="w-4 h-4 accent-primary"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 p-2 rounded-lg border border-border/70 bg-card/50 cursor-pointer">
                        <span className="font-medium text-foreground">Local Vault Schedule</span>
                        <input
                          type="checkbox"
                          checked={localAutoBackupEnabled}
                          onChange={(e) => void handleUpdateSchedule({ localAutoBackupEnabled: e.target.checked })}
                          className="w-4 h-4 accent-primary"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-1">Cadence / Frequency</label>
                        <ModernSelect
                          value={backupFrequency}
                          onChange={(e) => void handleUpdateSchedule({ backupFrequency: e.target.value as DriveInterval })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs"
                        >
                          <option value="HOURLY">Every 1 Hour</option>
                          <option value="EVERY_6_HOURS">Every 6 Hours</option>
                          <option value="DAILY">Daily at Custom Time</option>
                          <option value="WEEKLY">Weekly (Custom Day &amp; Time)</option>
                          <option value="MONTHLY">Monthly (Custom Date &amp; Time)</option>
                        </ModernSelect>
                      </div>
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-1">Cloud Retention Limit</label>
                        <ModernSelect
                          value={retentionLimit}
                          onChange={(e) => void handleUpdateSchedule({ retentionLimit: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs"
                        >
                          <option value={5}>Keep Last 5</option>
                          <option value={10}>Keep Last 10</option>
                          <option value={15}>Keep Last 15</option>
                          <option value={25}>Keep Last 25</option>
                          <option value={0}>Keep All</option>
                        </ModernSelect>
                      </div>
                    </div>

                    {(backupFrequency === 'DAILY' ||
                      backupFrequency === 'WEEKLY' ||
                      backupFrequency === 'MONTHLY') && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                        <div>
                          <label className="text-[10px] text-muted-foreground block mb-1">
                            Preferred Time (HH:MM)
                          </label>
                          <input
                            type="time"
                            value={scheduleTime}
                            onChange={(e) => void handleUpdateSchedule({ scheduleTime: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-mono"
                          />
                        </div>
                        {backupFrequency === 'WEEKLY' && (
                          <div>
                            <label className="text-[10px] text-muted-foreground block mb-1">Day of Week</label>
                            <ModernSelect
                              value={scheduleDayOfWeek}
                              onChange={(e) => void handleUpdateSchedule({ scheduleDayOfWeek: Number(e.target.value) })}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs"
                            >
                              {WEEKDAYS.map((day, idx) => (
                                <option key={day} value={idx}>
                                  {day}
                                </option>
                              ))}
                            </ModernSelect>
                          </div>
                        )}
                        {backupFrequency === 'MONTHLY' && (
                          <div>
                            <label className="text-[10px] text-muted-foreground block mb-1">Day of Month</label>
                            <ModernSelect
                              value={scheduleDayOfMonth}
                              onChange={(e) => void handleUpdateSchedule({ scheduleDayOfMonth: Number(e.target.value) })}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs"
                            >
                              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                                <option key={d} value={d}>
                                  Day {d} of Month
                                </option>
                              ))}
                              <option value={31}>Last Day of Month</option>
                            </ModernSelect>
                          </div>
                        )}
                      </div>
                    )}

                    <label className="flex items-center justify-between cursor-pointer pt-0.5">
                      <span className="text-[11px] text-muted-foreground">Auto-Backup on App Exit</span>
                      <input
                        type="checkbox"
                        checked={backupOnClose}
                        onChange={(e) => void handleUpdateSchedule({ backupOnClose: e.target.checked })}
                        className="w-4 h-4 accent-primary"
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Connect a Google Account via official OAuth 2.0 PKCE to enable encrypted cloud snapshots and automatic retention.
                  </p>
                  {!hasOAuthClient && isOwner && (
                    <div className="p-3 bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs rounded-xl flex items-center justify-between">
                      <span>Google OAuth Client ID Required</span>
                      <button type="button" onClick={() => setIsCredModalOpen(true)} className="underline font-bold">
                        Configure
                      </button>
                    </div>
                  )}
                  {authError && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-600 text-xs rounded-xl">
                      {authError}
                    </div>
                  )}
                  <Button variant="primary" className="w-full" disabled={authLoading} onClick={handleConnectGoogleOAuth}>
                    <Key className="w-4 h-4 mr-1.5" />
                    {authLoading ? 'Waiting for Browser Sign-In...' : 'Sign in with Google'}
                  </Button>
                </div>
              )}

              {/* Cloud Snapshots List */}
              <div className="pt-2 border-t border-border/60 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-foreground">
                    Live Drive Snapshots ({filteredCloud.length})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="relative">
                      <Search className="w-3 h-3 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={cloudSearch}
                        onChange={(e) => setCloudSearch(e.target.value)}
                        placeholder="Search cloud..."
                        className="pl-7 pr-2.5 py-1 text-[11px] rounded-lg border border-border bg-background w-36"
                      />
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => void loadCloudBackups()} disabled={loadingBackups}>
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingBackups ? 'animate-spin' : ''}`} />
                    </Button>
                  </div>
                </div>

                {filteredCloud.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
                    {isConnected ? 'No cloud snapshots uploaded yet.' : 'Connect Google Drive to view cloud snapshots.'}
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {filteredCloud.map((bak) => (
                      <div
                        key={bak.id}
                        className="p-3 rounded-xl border border-border bg-background/60 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-foreground truncate" title={bak.fileName}>
                            {bak.fileName}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {bak.createdTime ? new Date(bak.createdTime).toLocaleString() : 'Cloud Snapshot'} • {formatBytes(Number(bak.sizeBytes || 0))}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isRestoringId === bak.id}
                            onClick={() => void handleRestoreDriveBackup(bak)}
                          >
                            {isRestoringId === bak.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              'Restore'
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={deletingDriveId === bak.id}
                            onClick={() => void handleDeleteDriveBackup(bak)}
                            className="text-rose-600 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
        </div>

        {/* PANEL B: Local Encrypted Vault & Recovery */}
        <div className="space-y-5">
            <div className="bg-card border border-border rounded-2xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-blue-500/10 text-blue-600 rounded-xl">
                    <HardDrive className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Local Encrypted Vault &amp; Recovery</h3>
                    <p className="text-[11px] text-muted-foreground">Portable AES-256-GCM .bgs (restores on any PC with your passphrase) or raw .sqlite + SHA-256</p>
                  </div>
                </div>
                <Button variant="primary" size="sm" disabled={localBusy} onClick={() => void handleCreateLocalSnapshot()}>
                  {localBusy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <HardDrive className="w-3.5 h-3.5 mr-1" />}
                  Create Local Backup
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-[11px] font-semibold block mb-1">Snapshot Format</label>
                  <ModernSelect
                    value={localFormat}
                    onChange={(e) => setLocalFormat(e.target.value as 'bgs' | 'sqlite')}
                    className="w-full px-3 py-1.5 rounded-xl bg-background border border-border text-xs"
                  >
                    <option value="bgs">AES-256 Archive (.bgs)</option>
                    <option value="sqlite">Raw SQLite Copy (.sqlite)</option>
                  </ModernSelect>
                </div>
                <div>
                  <label className="text-[11px] font-semibold block mb-1">Destination Directory</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={customBackupFolder || backupsDir || 'Default Backups Folder'}
                      className="flex-1 px-2.5 py-1.5 rounded-xl bg-secondary/40 border border-border text-[11px] font-mono truncate"
                    />
                    <Button variant="outline" size="sm" onClick={() => void handlePickCustomFolder()}>
                      Browse Folder...
                    </Button>
                    {customBackupFolder && (
                      <Button variant="ghost" size="sm" onClick={() => void handleResetBackupFolder()} title="Reset to default AppData backup folder">
                        Reset
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Local Snapshots History */}
              <div className="pt-2 border-t border-border/60 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-foreground">
                    Local Snapshots ({filteredLocal.length})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="relative">
                      <Search className="w-3 h-3 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={localSearch}
                        onChange={(e) => setLocalSearch(e.target.value)}
                        placeholder="Search local..."
                        className="pl-7 pr-2.5 py-1 text-[11px] rounded-lg border border-border bg-background w-36"
                      />
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => void loadLocalBackups()}>
                      <RefreshCw className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {filteredLocal.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
                    No local snapshots created yet. Click &ldquo;Create Local Backup&rdquo; above.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {filteredLocal.map((bak) => {
                      const vStat = verifyStatusMap[bak.id];
                      return (
                        <div
                          key={bak.id}
                          className="p-3 rounded-xl border border-border bg-background/60 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-foreground truncate" title={bak.fileName}>
                                {bak.fileName}
                              </div>
                              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-2 mt-0.5">
                                <span>{new Date(bak.createdAt).toLocaleString()}</span>
                                <span>• {formatBytes(bak.sizeBytes)}</span>
                                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-secondary">
                                  SHA256: {(bak.checksumSha256 || '').slice(0, 8)}
                                </span>
                              </div>
                            </div>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                                bak.encrypted
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-secondary text-muted-foreground'
                              }`}
                            >
                              {bak.encrypted ? 'AES-256' : 'SQLite'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/50">
                            <div className="text-[10px] font-semibold">
                              {vStat && (
                                <span className={vStat.valid ? 'text-emerald-600' : 'text-rose-600'}>{vStat.msg}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button size="sm" variant="ghost" onClick={() => void handleVerifyLocalBackup(bak)}>
                                Verify SHA-256
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => void handleExportLocalBackup(bak)}>
                                <Download className="w-3 h-3 mr-1" /> Export
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={localBusy}
                                onClick={() => void handleRestoreLocalHistoryItem(bak)}
                              >
                                Restore
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
      </div>

      {/* Collective Storage Hive (Multi-Gmail Backup Pool) */}
      <StorageHivePanel
        isOwner={isOwner}
        onFeedback={(type, text) => setActionMessage({ type, text })}
      />

      {/* OAuth & SMTP Configuration Modal (Owner Only) */}
      {isCredModalOpen && (
        <CloudCredentialsModal
          isOpen={isCredModalOpen}
          onClose={() => setIsCredModalOpen(false)}
          onSaved={() => {
            setIsCredModalOpen(false);
            void checkGoogleStatus();
          }}
        />
      )}
    </div>
  );
};
