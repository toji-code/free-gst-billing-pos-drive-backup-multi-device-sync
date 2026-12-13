import { ipcMain } from 'electron';
import { CompanyManager } from '../main/company-manager';
import { hasActiveDatabaseConnection } from '../db/connection';
import { UserRepository } from '../db/repositories/user.repo';
import { CompanyProfile } from '../../src/types/company';
import { CreateUserInput, CredentialType } from '../../src/types/user';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { SecurityService } from '../services/security.service';
import { SecureVaultService } from '../services/secure-vault.service';
import { GoogleOAuthService } from '../services/google-oauth.service';
import { DriveDeltaSyncService, emitCloudProgress } from '../services/drive-delta-sync.service';
import { canRoleCreateStaff } from '../../src/utils/role-permissions';

export function registerUserIPC(companyManager?: CompanyManager): void {
  const repo = new UserRepository();

  ipcMain.handle('user:list', async (_, includeInactive = false) => {
    try {
      if (!hasActiveDatabaseConnection()) return { success: true, users: [] };
      const users = repo.listUsers(Boolean(includeInactive));
      return { success: true, users };
    } catch (err: any) {
      return { success: false, users: [], error: err.message };
    }
  });

  ipcMain.handle('user:verifyPin', async (_, userId: number, pin: string) => {
    try {
      const policy = SecurityService.getCompanySecurityPolicy();
      const targetUser = repo.getUser(userId);
      if (
        policy.lockMode === 'GLOBAL_FREEZE' &&
        String(targetUser?.role || '').toUpperCase() !== 'OWNER'
      ) {
        return {
          success: false,
          isValid: false,
          error: 'Workspace is under Global Company Lockdown. Only the Master Owner PIN can unlock.',
        };
      }
      const isValid = repo.verifyPin(userId, pin);
      if (isValid) {
        SecurityService.setActiveTerminalSessionUser({ userId });
        SecurityService.markSessionUnlocked();
      }
      return { success: true, isValid };
    } catch (err: any) {
      return { success: false, isValid: false, error: err.message };
    }
  });

  ipcMain.handle('user:setPin', async (_, userId: number, pin: string | null, ownerPassword?: string) => {
    try {
      const changed = repo.setPin(userId, pin, ownerPassword);
      if (changed) {
        try {
          const targetUser = repo.getUser(userId);
          if (targetUser && String(targetUser.role || '').toUpperCase() === 'OWNER') {
            const policy = SecurityService.getCompanySecurityPolicy();
            if (pin && /^\d{4,6}$/.test(pin.trim())) {
              const { hash, salt } = SecureVaultService.hashSecret(pin.trim());
              SecurityService.upsertCompanySecurityPolicy({
                lockMode: policy.lockMode === 'NONE' ? 'MULTI_USER_PIN' : policy.lockMode,
                pinHash: hash,
                pinSalt: salt,
                keepLocalUnlocked: true,
              });
            }
          }
        } catch {}
      }
      return { success: changed };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('user:verifyOwnerPassword', async (_, ownerPassword: string) => {
    try {
      const res = repo.verifyOwnerSecret(ownerPassword);
      return {
        success: true,
        valid: res.valid,
        ownerName: res.ownerName,
        error: res.error,
      };
    } catch (err: any) {
      return { success: false, valid: false, error: err.message };
    }
  });

  ipcMain.handle('user:create', async (_, input: CreateUserInput) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (!canRoleCreateStaff(actor.userRole)) {
        return { success: false, error: 'Permission denied: Only Owner or Manager can create staff users.' };
      }
      if ((!input.role || input.role !== 'OWNER') && !SecurityService.getActiveSecurityStatus().multiUserStaffEnabled) {
        return {
          success: false,
          error: 'Multi-User Staff PIN is disabled. Enable Multi-User Staff PIN in Security & Access first.',
        };
      }
      const user = repo.createUser({ ...input, created_by_user_id: actor.userId });
      return { success: true, user };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('user:update', async (_, userId: number, input: Partial<CreateUserInput>) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      const target = repo.getUser(userId);
      if (target && target.role !== 'OWNER' && !SecurityService.getActiveSecurityStatus().multiUserStaffEnabled) {
        return {
          success: false,
          error: 'Multi-User Staff PIN is disabled. Enable Multi-User Staff PIN in Security & Access first.',
        };
      }
      const user = repo.updateUser(userId, input, actor.userRole);
      return { success: true, user };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('user:delete', async (_, userId: number) => {
    try {
      if (!SecurityService.getActiveSecurityStatus().multiUserStaffEnabled) {
        return {
          success: false,
          error: 'Multi-User Staff PIN is disabled. Enable Multi-User Staff PIN in Security & Access first.',
        };
      }
      const actor = ActivityLoggerService.getCurrentActor();
      const deleted = repo.deleteUser(userId, actor.userRole);
      return { success: deleted };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('user:purgeAllStaff', async (_, ownerPasswordOrPin?: string) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (actor.userRole !== 'OWNER') {
        return { success: false, error: 'Permission denied: Only Master Owner can purge staff profiles.' };
      }
      const res = repo.purgeAllStaffProfiles(ownerPasswordOrPin);
      return { success: true, ...res };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('user:getEditableCredential', async (_, userId: number) => {
    try {
      const actor = ActivityLoggerService.getCurrentActor();
      if (actor.userRole !== 'OWNER' && !canRoleCreateStaff(actor.userRole)) {
        return { success: false, error: 'Permission denied: Only Owner or Manager can inspect staff credentials.' };
      }
      const target = repo.getUser(userId);
      if (!target) {
        return { success: false, error: 'User account not found.' };
      }
      if (target.role === 'OWNER' && actor.userRole !== 'OWNER') {
        return { success: false, error: 'Permission denied: Only Owner can view Master Owner credentials.' };
      }
      if (target.role !== 'OWNER' && !SecurityService.getActiveSecurityStatus().multiUserStaffEnabled) {
        return {
          success: false,
          error: 'Multi-User Staff PIN is disabled. Enable Multi-User Staff PIN in Security & Access first.',
        };
      }
      return { success: true, ...repo.getEditableCredential(userId) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'auth:loginQuickUser',
    async (_, input: { userId: number; passwordOrPin?: string; rememberDevice?: boolean }) => {
      try {
        const policy = SecurityService.getCompanySecurityPolicy();
        const res = await repo.loginWithQuickUser(input);
        if (res.success && !res.requires2FA) {
          if (
            policy.lockMode === 'GLOBAL_FREEZE' &&
            String(res.user?.role || '').toUpperCase() !== 'OWNER'
          ) {
            return {
              success: false,
              error: 'Workspace is locked under Global Company Lockdown. Only the Master Owner PIN can unlock.',
            };
          }
          if (res.user?.user_id) {
            SecurityService.setActiveTerminalSessionUser({ userId: res.user.user_id });
          }
          SecurityService.markSessionUnlocked();
        }
        return res;
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('auth:switchUser', async (_, input: { userId: number; secretOrPin?: string }) => {
    try {
      const policy = SecurityService.getCompanySecurityPolicy();
      if (!SecurityService.getActiveSecurityStatus().multiUserStaffEnabled) {
        throw new Error('Multi-User Staff PIN is disabled');
      }
      const actor = ActivityLoggerService.getCurrentActor();
      const res = repo.switchActiveUser(input.userId, input.secretOrPin, actor.userRole);
      if (res?.success) {
        if (
          policy.lockMode === 'GLOBAL_FREEZE' &&
          String(res.user?.role || '').toUpperCase() !== 'OWNER'
        ) {
          return {
            success: false,
            error: 'Global Company Lockdown is active. Only the Master Owner can unlock.',
          };
        }
        if (res.user?.user_id) {
          SecurityService.setActiveTerminalSessionUser({ userId: res.user.user_id });
        }
        SecurityService.markSessionUnlocked();
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  // Live App Auth, Onboarding, Company Picker & Multi-Layer Security IPC
  ipcMain.handle('auth:getStatus', async () => {
    try {
      const companies = companyManager?.listCompanies() || [];
      const activeCompany = companyManager?.getActiveCompany() || null;

      if (companies.length === 0) {
        return {
          success: true,
          zeroCompanies: true,
          needsCompanyPicker: false,
          needsOnboarding: true,
          hasRememberedSession: false,
          rememberedUser: null,
          startupSuggestedUser: null,
          companies: [],
          activeCompany: null,
          lockMode: 'OFF',
          securityStatus: SecurityService.getActiveSecurityStatus(),
          hasGoogleOAuthConfigured: Boolean(SecureVaultService.getGoogleOAuthClient()?.clientId),
          smtpConfigured: Boolean(SecureVaultService.getSmtpConfig()),
        };
      }

      if (companies.length >= 2 && companyManager && !companyManager.isStartupCompanyPicked()) {
        return {
          success: true,
          zeroCompanies: false,
          needsCompanyPicker: true,
          needsOnboarding: false,
          hasRememberedSession: false,
          rememberedUser: null,
          startupSuggestedUser: null,
          companies,
          activeCompany,
          lockMode: 'OFF',
          securityStatus: SecurityService.getActiveSecurityStatus(),
          hasGoogleOAuthConfigured: Boolean(SecureVaultService.getGoogleOAuthClient()?.clientId),
          smtpConfigured: Boolean(SecureVaultService.getSmtpConfig()),
        };
      }

      const bootstrap = repo.getAuthBootstrapStatus();
      return {
        success: true,
        zeroCompanies: false,
        needsCompanyPicker: false,
        companies,
        activeCompany,
        securityStatus: SecurityService.getActiveSecurityStatus(),
        ...bootstrap,
      };
    } catch (err: any) {
      return {
        success: false,
        zeroCompanies: false,
        needsCompanyPicker: false,
        needsOnboarding: false,
        hasRememberedSession: false,
        rememberedUser: null,
        hasGoogleOAuthConfigured: false,
        smtpConfigured: false,
        lockMode: 'OFF',
        error: err.message,
      };
    }
  });

  ipcMain.handle('auth:onboardingCreateCompany', async (_, profile: CompanyProfile) => {
    try {
      if (!companyManager) return { success: false, error: 'CompanyManager unavailable.' };
      const company = await companyManager.createCompany(profile, { deviceRole: 'OFFLINE' });
      const bootstrap = repo.getAuthBootstrapStatus();
      return { success: true, company, ...bootstrap };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:onboardingSkip', async () => {
    try {
      if (!companyManager) return { success: false, error: 'CompanyManager unavailable.' };
      const company = await companyManager.createDefaultOfflineWorkspace();
      const bootstrap = repo.getAuthBootstrapStatus();
      return { success: true, company, ...bootstrap };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:onboardingGoogle', async (_event, options?: { forceReauth?: boolean }) => {
    try {
      emitCloudProgress('DISCOVERY', 15, 'Verifying Google Drive credentials...');
      let bundle = !options?.forceReauth ? SecureVaultService.getGoogleTokens() : null;
      if (bundle) {
        try {
          await SecureVaultService.getValidGoogleAccessToken(false);
          bundle = SecureVaultService.getGoogleTokens();
        } catch {
          bundle = null;
        }
      }
      const reusedSession = Boolean(bundle?.access_token);
      if (!bundle) {
        bundle = await GoogleOAuthService.startGoogleOAuthFlow();
        emitCloudProgress('DISCOVERY', 28, 'Google sign-in verified — preparing workspace scan...');
      }
      if (hasActiveDatabaseConnection() && bundle?.email) {
        try {
          const primaryOwner = repo.consolidateSingleMasterOwner();
          const conn = (repo as any).getConn();
          const rawDisplayName = String(bundle.name || '').trim();
          const displayName = rawDisplayName.toLowerCase() === 'administrator' ? '' : rawDisplayName;
          const email = String(bundle.email || '').trim().toLowerCase();
          conn
            .prepare(
              `UPDATE urp_users
               SET username = COALESCE(NULLIF(?, ''), username),
                   email = COALESCE(NULLIF(email, ''), ?),
                   email_verified = 1,
                   role = 'OWNER',
                   is_active = 1,
                   updated_at = CURRENT_TIMESTAMP
               WHERE user_id = ?`
            )
            .run(displayName, email, primaryOwner.user_id);
        } catch {
          // ignore if no company DB open yet
        }
      }
      const cloudCompanies = await DriveDeltaSyncService.discoverCloudCompanies(companyManager).catch(() => []);
      emitCloudProgress('DISCOVERY', 100, 'Cloud discovery complete');
      return { success: true, googleUser: bundle, cloudCompanies, reusedSession };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:getStatus', async () => {
    try {
      return { success: true, status: SecurityService.getActiveSecurityStatus() };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:beginTotpSetup', async (_, accountLabel?: string) => {
    try {
      const activeCompany = companyManager?.getActiveCompany();
      const res = await SecurityService.beginTotpSetup(accountLabel || activeCompany?.name || 'Owner');
      return { success: true, ...res };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:verifyTotpCode', async (_, payload: { secret: string; code: string }) => {
    try {
      const valid = SecurityService.verifyTotpToken(payload.secret, payload.code);
      return { success: true, valid };
    } catch (err: any) {
      return { success: false, valid: false, error: err.message };
    }
  });

  ipcMain.handle(
    'security:saveRecoveryKeyFile',
    async (_, payload: { mode: 'APP_LOCK' | 'MULTI_USER_STAFF'; totpSecret: string }) => {
      try {
        const activeCompany = companyManager?.getActiveCompany();
        return await SecurityService.saveRecoveryKeyFile({
          companyUuid: activeCompany?.companyUuid,
          companyName: activeCompany?.name,
          mode: payload.mode,
          totpSecret: payload.totpSecret,
        });
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('security:activateMode', async (_, input: any) => {
    try {
      return SecurityService.activateSecurityMode(input);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:getOsAdminInfo', async () => {
    try {
      return { success: true, ...SecurityService.getOsAdminInfo() };
    } catch (err: any) {
      return { success: false, platform: process.platform, hostname: '', username: '', qualifiedUsername: '', error: err.message };
    }
  });

  ipcMain.handle('security:disableAllLocks', async (_, currentPin?: string) => {
    try {
      const current = SecurityService.getActiveSecurityStatus();
      if (current.activeMode !== 'OFF') {
        const cleanPin = String(currentPin || '').trim();
        if (!cleanPin) {
          return { success: false, error: 'Current Owner / App Lock PIN is required to disable security.' };
        }
        if (current.activeMode === 'APP_LOCK') {
          if (!SecureVaultService.verifyDeviceLockPin(cleanPin)) {
            return { success: false, error: 'Incorrect App Lock PIN.' };
          }
        } else if (current.activeMode === 'MULTI_USER_STAFF') {
          const check = repo.verifyOwnerSecret(cleanPin);
          if (!check.valid) {
            return { success: false, error: check.error || 'Incorrect Owner PIN.' };
          }
        }
      }
      const status = SecurityService.disableAllLocks(undefined, { ownerPin: currentPin });
      return { success: true, status };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:verifyDevicePin', async (_, pin: string) => {
    try {
      const cleanPin = String(pin || '').trim();
      const deviceValid = SecureVaultService.getDeviceLockConfig().enabled
        ? SecureVaultService.verifyDeviceLockPin(cleanPin)
        : false;
      const ownerCheck = repo.verifyOwnerSecret(cleanPin);
      const policy = SecurityService.getCompanySecurityPolicy();
      const policyHashValid =
        Boolean(policy.pinHash && policy.pinSalt) &&
        SecureVaultService.verifySecret(cleanPin, policy.pinHash, policy.pinSalt);

      const valid = Boolean(deviceValid || (cleanPin && (ownerCheck.valid || policyHashValid)));
      if (valid) {
        SecurityService.markSessionUnlocked();
      }
      return {
        success: true,
        valid,
        status: valid ? SecurityService.getActiveSecurityStatus() : undefined,
      };
    } catch (err: any) {
      return { success: false, valid: false, error: err.message };
    }
  });

  ipcMain.handle('security:setGlobalFreeze', async (_, enabled: boolean, ownerPin?: string) => {
    try {
      return SecurityService.setGlobalFreeze(Boolean(enabled), undefined, ownerPin);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:lockWorkspace', async (_, propagateAcrossSync = false) => {
    try {
      SecurityService.lockSession(undefined, Boolean(propagateAcrossSync));
      return { success: true, status: SecurityService.getActiveSecurityStatus() };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'security:unlockTerminal',
    async (_, input: { userId?: number; asOwner?: boolean; pin?: string }) => {
      try {
        const policy = SecurityService.getCompanySecurityPolicy();
        const status = SecurityService.getActiveSecurityStatus();
        const cleanPin = String(input?.pin || '').trim();
        const isGlobalFreeze = policy.lockMode === 'GLOBAL_FREEZE';
        const isOwnerOnlyMode =
          Boolean(input?.asOwner) ||
          isGlobalFreeze ||
          policy.lockMode === 'OWNER_PIN' ||
          status.activeMode === 'APP_LOCK';

        if (isOwnerOnlyMode) {
          const deviceValid = SecureVaultService.getDeviceLockConfig().enabled
            ? SecureVaultService.verifyDeviceLockPin(cleanPin)
            : false;
          const ownerCheck = repo.verifyOwnerSecret(cleanPin);
          const policyHashValid =
            Boolean(policy.pinHash && policy.pinSalt) &&
            SecureVaultService.verifySecret(cleanPin, policy.pinHash, policy.pinSalt);
          if (!cleanPin || (!deviceValid && !ownerCheck.valid && !policyHashValid)) {
            return { success: false, error: 'Incorrect Master Owner PIN.' };
          }
          const ownerUser = repo.ensureSingleMasterOwner();
          const mappedOwner = repo.getUser(ownerUser.user_id)!;
          ActivityLoggerService.setCurrentActor({
            userId: mappedOwner.user_id,
            userName: mappedOwner.username,
            userRole: mappedOwner.role,
          });
          SecurityService.setActiveTerminalSessionUser({ userId: mappedOwner.user_id });
          SecurityService.markSessionUnlocked();
          return {
            success: true,
            user: mappedOwner,
            status: SecurityService.getActiveSecurityStatus(),
          };
        }

        const targetUserId = Number(input?.userId || 0);
        if (!targetUserId) {
          return { success: false, error: 'Select a user profile to unlock this terminal.' };
        }
        const res = await repo.loginWithQuickUser({
          userId: targetUserId,
          passwordOrPin: cleanPin,
          rememberDevice: true,
        });
        if (!res.success || !res.user) {
          return { success: false, error: res.error || 'Incorrect PIN or Password.' };
        }
        SecurityService.setActiveTerminalSessionUser({ userId: res.user.user_id });
        SecurityService.markSessionUnlocked();
        return {
          success: true,
          user: res.user,
          status: SecurityService.getActiveSecurityStatus(),
        };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Unable to unlock terminal.' };
      }
    }
  );

  ipcMain.handle('security:verifyRecoveryAndResetPin', async (_, input: any) => {
    try {
      const res = await SecurityService.verifyRecoveryAndResetPin(input);
      if (res.success) {
        SecurityService.markSessionUnlocked();
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'auth:completeOnboarding',
    async (_, input: { username: string; email: string; password: string; rememberDevice?: boolean }) => {
      try {
        const res = repo.completeOnboarding(input);
        SecurityService.markSessionUnlocked();
        return { success: true, user: res.user };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'auth:loginWithPassword',
    async (_, input: { identifier: string; password: string; rememberDevice?: boolean }) => {
      try {
        const policy = SecurityService.getCompanySecurityPolicy();
        const res = await repo.loginWithPassword(input);
        if (res.success && !res.requires2FA) {
          if (
            policy.lockMode === 'GLOBAL_FREEZE' &&
            String(res.user?.role || '').toUpperCase() !== 'OWNER'
          ) {
            return {
              success: false,
              error: 'Workspace is frozen under Global Company Lockdown. Only the Master Owner can unlock.',
            };
          }
          SecurityService.markSessionUnlocked();
        }
        return res;
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('auth:loginWithGoogle', async (_, rememberDevice = true) => {
    try {
      const res = await repo.loginWithGoogle(rememberDevice);
      if (res.success && !res.requires2FA) {
        SecurityService.markSessionUnlocked();
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:verify2FA', async (_, input: { challengeToken: string; code: string }) => {
    try {
      const res = await repo.verify2FALogin(input);
      if (res.success) {
        SecurityService.markSessionUnlocked();
      }
      return res;
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:resend2FAEmailOtp', async (_, challengeToken: string) => {
    try {
      return await repo.resend2FAEmailOtp(challengeToken);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('auth:sendPasswordResetOtp', async (_, email: string) => {
    try {
      return await repo.sendPasswordResetOtp(email);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'auth:resetPasswordWithOtp',
    async (_, input: { email: string; otp: string; newPassword: string; credentialType?: CredentialType }) => {
      try {
        return repo.resetPasswordWithOtp(input);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('auth:logout', async () => {
    try {
      SecurityService.lockSession();
      repo.logoutSession();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('twoFactor:startTotpSetup', async (_, userId: number) => {
    try {
      const setup = await repo.startTotpSetup(userId);
      return { success: true, ...setup };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('twoFactor:verifyEnableTotp', async (_, userId: number, code: string) => {
    try {
      return repo.verifyAndEnableTotp(userId, code);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('twoFactor:sendEmailVerifyOtp', async (_, userId: number, email: string) => {
    try {
      return await repo.sendEmailVerificationOtp(userId, email);
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'twoFactor:confirmEmailVerifyOtp',
    async (_, userId: number, email: string, otp: string, enableAs2FA = true) => {
      try {
        return repo.confirmEmailAndEnable2FA(userId, email, otp, enableAs2FA);
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'twoFactor:disable',
    async (_, userId: number, passwordOrCode: string, channel?: 'ALL' | 'TOTP' | 'EMAIL') => {
      try {
        return repo.disableTwoFactor(userId, passwordOrCode, channel || 'ALL');
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('security:getCentralSummary', async (_, userId?: number) => {
    try {
      return { success: true, summary: repo.getCentralSecuritySummary(userId) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'security:saveGoogleToggles',
    async (
      _,
      input: { googleGmailEnabled?: boolean; googleDriveEnabled?: boolean; googleOtpEnabled?: boolean }
    ) => {
      try {
        return { success: true, summary: repo.saveGoogleServiceToggles(input) };
      } catch (err: any) {
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('security:saveRecoveryEmail', async (_, email: string) => {
    try {
      return { success: true, summary: repo.saveRecoveryEmail(email) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('security:generateMasterRecoveryKey', async () => {
    try {
      return { success: true, ...repo.generateMasterRecoveryKey() };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  });
}
