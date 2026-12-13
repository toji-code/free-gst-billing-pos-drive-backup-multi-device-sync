export type CanonicalUserRole = 'OWNER' | 'MANAGER' | 'ACCOUNTANT' | 'COUNTER_BILLER';
export type UserRole = CanonicalUserRole | 'ADMIN' | 'BILLER';
export type TwoFactorMethod = 'TOTP' | 'EMAIL' | 'BOTH';
export type CredentialType = 'PIN_4' | 'PIN_6' | 'PASSWORD' | 'NONE';

export interface CentralSecuritySummary {
  recoveryEmail: string;
  googleOAuthConnected: boolean;
  googleEmail: string | null;
  googleName: string | null;
  googleGmailEnabled: boolean;
  googleDriveEnabled: boolean;
  googleOtpEnabled: boolean;
  smtpConfigured: boolean;
  smtpUser: string | null;
  totpEnabled: boolean;
  email2faEnabled: boolean;
  hasMasterRecoveryKey: boolean;
  lastRecoveryKeyCreatedAt: string | null;
}

export interface CustomUserPermissions {
  allow_delete_void_bills?: boolean;
  allow_backdated_entries?: boolean;
  show_purchase_cost_profit?: boolean;
  max_discount_percent?: number;
  allow_data_export_backup?: boolean;
  allow_online_store_whatsapp?: boolean;
}

export interface User {
  user_id: number;
  username: string;
  email?: string;
  role: CanonicalUserRole;
  require_password: boolean;
  has_pin: boolean;
  has_password?: boolean;
  credential_type?: CredentialType;
  custom_permissions?: CustomUserPermissions;
  require_auth_on_switch?: boolean;
  has_saved_credential?: boolean;
  counter_terminal_name?: string;
  created_by_user_id?: number | null;
  two_factor_enabled?: boolean;
  two_factor_method?: TwoFactorMethod;
  email_verified?: boolean;
  last_login_at?: string;
  totp_enabled?: boolean;
  email_2fa_enabled?: boolean;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface CreateUserInput {
  username: string;
  email?: string;
  password?: string;
  role: UserRole;
  require_password?: boolean;
  pin?: string;
  credential_type?: CredentialType;
  credential_value?: string;
  custom_permissions?: CustomUserPermissions;
  require_auth_on_switch?: boolean;
  counter_terminal_name?: string;
  is_active?: number;
  created_by_user_id?: number | null;
  owner_auth_password?: string;
}

export type ActivityActionType =
  | 'PAGE_VIEW'
  | 'FEATURE_CLICK'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'AUTH'
  | 'BACKUP'
  | 'EXPORT';

export type SecurityLockMode = 'OFF' | 'APP_LOCK' | 'MULTI_USER_STAFF';
export type CompanyPolicyLockMode = 'NONE' | 'OWNER_PIN' | 'MULTI_USER_PIN' | 'GLOBAL_FREEZE';

export interface SecurityQuestionEntry {
  question: string;
  answerHash: string;
  answerSalt: string;
}

export interface SecurityStatusSnapshot {
  activeMode: SecurityLockMode;
  appLockEnabled: boolean;
  appLockIdleMins: number;
  multiUserStaffEnabled: boolean;
  hasTotpConfigured: boolean;
  hasSecurityQuestions: boolean;
  hasRecoveryKeyFile: boolean;
  consentAcceptedAt?: string;
  googleConnected: boolean;
  googleEmail?: string;
  questionsList: string[];
  policyLockMode?: CompanyPolicyLockMode;
  policyVersion?: number;
  lockedByDeviceId?: string;
  primaryHostDeviceId?: string;
  isPrimaryHost?: boolean;
  ownerGoogleEmail?: string;
  offlineLeaseHours?: number;
  revokedDeviceIds?: string[];
  workspaceLocked?: boolean;
  clockTampered?: boolean;
  offlineLeaseInvalid?: boolean;
  offlineLeaseReason?: string;
}

export interface ActivityLogRecord {
  log_id: number;
  user_id: number | null;
  user_name: string;
  user_role: string;
  action_type: ActivityActionType;
  module_name: string;
  description: string;
  entity_type?: string | null;
  entity_id?: string | null;
  metadata_json?: string | null;
  created_at: string;
}

export interface ActivityLogFilter {
  search?: string;
  userId?: number | null;
  role?: string;
  actionType?: string;
  moduleName?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}
