export type HiveAccountRole = 'PRIMARY_ACTIVE' | 'STANDBY' | 'COLD_ARCHIVE';

export type HiveTokenHealth = 'HEALTHY' | 'NEEDS_REAUTH' | 'QUOTA_EXCEEDED' | 'UNKNOWN';

export interface HiveQuotaSnapshot {
  limitBytes: number;
  usageBytes: number;
  usageInDriveBytes: number;
  freeBytes: number;
  usagePercent: number;
  fetchedAt: string;
}

export interface HiveAccountPublicSummary {
  accountId: string;
  googleSub: string;
  email: string;
  name: string;
  picture?: string;
  role: HiveAccountRole;
  tokenHealth: HiveTokenHealth;
  lastError?: string;
  connectedAt: string;
  lastCheckedAt?: string;
  lastBackupUploadedAt?: string;
  backupFolderId?: string;
  quota: HiveQuotaSnapshot;
}

export type HiveHandoverItemStatus = 'PENDING' | 'DOWNLOADED' | 'UPLOADED' | 'VERIFIED' | 'FAILED';

export interface HiveHandoverQueueItem {
  fileName: string;
  companyUuid: string;
  companyName: string;
  sourceFileId?: string;
  localTempPath?: string;
  expectedSha256?: string;
  sizeBytes: number;
  status: HiveHandoverItemStatus;
  error?: string;
}

export interface HiveHandoverState {
  inProgress: boolean;
  phase: 'IDLE' | 'PHASE_1_PRECHECK' | 'PHASE_2_SEEDING' | 'PHASE_3_COMMIT' | 'COMPLETED' | 'ABORTED';
  trigger: 'MANUAL' | 'AUTO_ROLLOVER';
  fromAccountId?: string;
  fromEmail?: string;
  toAccountId?: string;
  toEmail?: string;
  companyUuid?: string;
  companyName?: string;
  totalItems: number;
  completedItems: number;
  message: string;
  startedAt?: string;
  updatedAt?: string;
  items: HiveHandoverQueueItem[];
}

export interface HiveRemoteIndexPointer {
  companyUuid: string;
  companyName?: string;
  latestBackupAt: string;
  latestFileName?: string;
  primaryAccountEmail: string;
  primaryGoogleSub: string;
  sourceAccountEmail?: string;
  updatedAt: string;
}

export interface HiveStatusSnapshot {
  accounts: HiveAccountPublicSummary[];
  maxAccounts: number;
  autoRolloverEnabled: boolean;
  lastHealthCheckUtc?: string;
  collectiveLimitBytes: number;
  collectiveUsedBytes: number;
  collectiveFreeBytes: number;
  collectiveUsagePercent: number;
  allAccountsNearFull: boolean; // true when >= 1 linked account exists & every healthy account >= 95%
  hasResumableHandover: boolean;
  handover: HiveHandoverState;
  remoteIndexHints: HiveRemoteIndexPointer[];
}

export interface HiveUploadResult {
  success: boolean;
  accountEmail?: string;
  googleSub?: string;
  fileId?: string;
  fileName?: string;
  sizeBytes?: number;
  rolledOverToEmail?: string;
  localFallbackSaved?: boolean;
  fullHiveWarning?: boolean;
  error?: string;
}
