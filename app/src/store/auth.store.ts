import { create } from 'zustand';
import { SecurityLockMode, SecurityStatusSnapshot, TwoFactorMethod, User } from '../types/user';
import { CompanyMeta, CompanyProfile } from '../types/company';
import { DiscoveredCloudCompany } from '../types/sync';
import { AppRoute } from './ui.store';
import { canRoleAccessRoute, getDefaultRouteForRole } from '../utils/role-permissions';
import { useUIStore } from './ui.store';

interface Pending2FAChallenge {
  challengeToken: string;
  method: TwoFactorMethod;
  maskedEmail?: string;
}

interface AuthState {
  authInitialized: boolean;
  zeroCompanies: boolean;
  needsCompanyPicker: boolean;
  needsOnboarding: boolean;
  isAuthenticated: boolean;
  hasGoogleOAuthConfigured: boolean;
  smtpConfigured: boolean;
  pending2FA: Pending2FAChallenge | null;

  companies: CompanyMeta[];
  activeCompany: CompanyMeta | null;
  lockMode: SecurityLockMode;
  securityStatus: SecurityStatusSnapshot | null;

  currentUser: User | null;
  switcherReturnUser: User | null;
  startupSuggestedUser: User | null;
  users: User[];
  isLocked: boolean;
  isLoading: boolean;
  error: string | null;

  checkAuthStatus: () => Promise<void>;
  openCompanySwitcher: () => void;
  cancelCompanySwitcher: () => void;
  pickStartupCompany: (companyId: string) => Promise<boolean>;
  onboardingCreateCompany: (profile: CompanyProfile) => Promise<boolean>;
  onboardingSkip: () => Promise<boolean>;
  onboardingGoogle: (forceReauth?: boolean) => Promise<{ googleUser?: any; cloudCompanies: DiscoveredCloudCompany[]; reusedSession?: boolean } | null>;
  refreshSecurityStatus: () => Promise<SecurityStatusSnapshot | null>;
  completeRecoveryUnlock: (status?: SecurityStatusSnapshot) => Promise<void>;
  completeOnboarding: (input: {
    username: string;
    email: string;
    password: string;
    rememberDevice?: boolean;
  }) => Promise<boolean>;
  loginWithPassword: (input: {
    identifier: string;
    password: string;
    rememberDevice?: boolean;
  }) => Promise<boolean>;
  loginWithQuickUser: (input: {
    userId: number;
    passwordOrPin?: string;
    rememberDevice?: boolean;
  }) => Promise<boolean>;
  verifyAppLockPin: (pin: string) => Promise<boolean>;
  loginWithGoogle: (rememberDevice?: boolean) => Promise<boolean>;
  verify2FALogin: (code: string) => Promise<boolean>;
  resend2FAEmailOtp: () => Promise<boolean>;
  cancel2FAChallenge: () => void;
  logout: () => Promise<void>;

  loadUsers: (includeInactive?: boolean) => Promise<void>;
  switchUser: (user: User, secretOrPin?: string) => Promise<boolean>;
  lockScreen: (propagateAcrossSync?: boolean) => void;
  unlockScreen: (pin: string) => Promise<boolean>;
  unlockTerminalSession: (input: {
    userId?: number;
    asOwner?: boolean;
    pin?: string;
  }) => Promise<{ success: boolean; error?: string }>;
  applySyncedSecurityPolicy: (status: SecurityStatusSnapshot) => void;
  handleRevokedAndWiped: (companyName?: string) => Promise<void>;
  setUserPin: (userId: number, pin: string | null, ownerPassword?: string) => Promise<boolean>;
  setCurrentUser: (user: User) => void;
  canAccessRoute: (route: AppRoute) => boolean;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  authInitialized: false,
  zeroCompanies: false,
  needsCompanyPicker: false,
  needsOnboarding: false,
  isAuthenticated: false,
  hasGoogleOAuthConfigured: false,
  smtpConfigured: false,
  pending2FA: null,

  companies: [],
  activeCompany: null,
  lockMode: 'OFF',
  securityStatus: null,

  currentUser: null,
  switcherReturnUser: null,
  startupSuggestedUser: null,
  users: [],
  isLocked: false,
  isLoading: false,
  error: null,

  openCompanySwitcher: () => {
    const cur = get().currentUser;
    set({
      switcherReturnUser: cur,
      isAuthenticated: false,
      needsCompanyPicker: true,
      error: null,
    });
    void window.api
      ?.listCompanies?.()
      .then((res: any) => {
        if (res?.success && Array.isArray(res.companies)) {
          set({
            companies: res.companies,
            ...(res.activeCompany ? { activeCompany: res.activeCompany } : {}),
          });
        }
      })
      .catch(() => undefined);
  },

  cancelCompanySwitcher: () => {
    const retUser = get().switcherReturnUser;
    const active = get().activeCompany;
    if (retUser && active) {
      set({
        isAuthenticated: true,
        needsCompanyPicker: false,
        currentUser: retUser,
        switcherReturnUser: null,
        error: null,
      });
    } else {
      void get().checkAuthStatus();
    }
  },

  checkAuthStatus: async () => {
    set({ isLoading: true, error: null });
    try {
      const timeoutPromise = new Promise<never>((_, reject) =>
        window.setTimeout(() => reject(new Error('Startup security check timed out after 8s')), 8000)
      );
      const status = await Promise.race([window.api.getAuthStatus(), timeoutPromise]);
      const listRes =
        !status.zeroCompanies && !status.needsCompanyPicker
          ? await window.api.listUsers().catch(() => ({ success: false, users: [] as User[] }))
          : { success: false, users: [] as User[] };
      const users = listRes.success && listRes.users ? listRes.users : [];
      const lockMode: SecurityLockMode = status.lockMode || 'OFF';

      if (status.zeroCompanies || status.needsCompanyPicker) {
        set({
          authInitialized: true,
          zeroCompanies: Boolean(status.zeroCompanies),
          needsCompanyPicker: Boolean(status.needsCompanyPicker),
          needsOnboarding: false,
          isAuthenticated: false,
          isLocked: false,
          companies: status.companies || [],
          activeCompany: status.activeCompany || null,
          lockMode,
          securityStatus: status.securityStatus || null,
          currentUser: null,
          startupSuggestedUser: null,
          users: [],
          hasGoogleOAuthConfigured: status.hasGoogleOAuthConfigured,
          smtpConfigured: status.smtpConfigured,
          isLoading: false,
        });
        return;
      }

      const ownerFirst = users.find((u) => u.role === 'OWNER') || null;
      const isMultiUser = Boolean(status.securityStatus?.multiUserStaffEnabled);
      const secSnap = status.securityStatus || null;
      const shouldStartLocked = Boolean(
        secSnap?.workspaceLocked ||
          secSnap?.policyLockMode === 'GLOBAL_FREEZE' ||
          secSnap?.clockTampered ||
          secSnap?.offlineLeaseInvalid
      );

      if (lockMode === 'OFF' && !shouldStartLocked && status.hasRememberedSession && status.rememberedUser) {
        const effectiveUser = !isMultiUser && ownerFirst ? ownerFirst : status.rememberedUser;
        set({
          authInitialized: true,
          zeroCompanies: false,
          needsCompanyPicker: false,
          needsOnboarding: false,
          isAuthenticated: true,
          isLocked: false,
          companies: status.companies || [],
          activeCompany: status.activeCompany || null,
          lockMode,
          securityStatus: secSnap,
          currentUser: effectiveUser,
          startupSuggestedUser: status.startupSuggestedUser || effectiveUser,
          users,
          hasGoogleOAuthConfigured: status.hasGoogleOAuthConfigured,
          smtpConfigured: status.smtpConfigured,
          isLoading: false,
        });
        const ui = useUIStore.getState();
        if (!canRoleAccessRoute(effectiveUser.role, ui.currentRoute)) {
          ui.setCurrentRoute(getDefaultRouteForRole(effectiveUser.role));
        }
        return;
      }

      if (shouldStartLocked && status.hasRememberedSession && status.rememberedUser) {
        const effectiveUser = !isMultiUser && ownerFirst ? ownerFirst : status.rememberedUser;
        set({
          authInitialized: true,
          zeroCompanies: false,
          needsCompanyPicker: false,
          needsOnboarding: false,
          isAuthenticated: true,
          isLocked: true,
          companies: status.companies || [],
          activeCompany: status.activeCompany || null,
          lockMode,
          securityStatus: secSnap,
          currentUser: effectiveUser,
          startupSuggestedUser: status.startupSuggestedUser || effectiveUser,
          users,
          hasGoogleOAuthConfigured: status.hasGoogleOAuthConfigured,
          smtpConfigured: status.smtpConfigured,
          isLoading: false,
        });
        return;
      }

      set({
        authInitialized: true,
        zeroCompanies: false,
        needsCompanyPicker: false,
        needsOnboarding: status.needsOnboarding,
        isAuthenticated: false,
        isLocked: false,
        companies: status.companies || [],
        activeCompany: status.activeCompany || null,
        lockMode,
        securityStatus: status.securityStatus || null,
        currentUser: null,
        startupSuggestedUser: status.startupSuggestedUser || null,
        users,
        hasGoogleOAuthConfigured: status.hasGoogleOAuthConfigured,
        smtpConfigured: status.smtpConfigured,
        isLoading: false,
      });
    } catch (err: any) {
      set({
        authInitialized: true,
        isAuthenticated: false,
        isLoading: false,
        error: err.message || 'Failed to inspect security status.',
      });
    }
  },

  pickStartupCompany: async (companyId: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.pickStartupCompany(companyId);
      if (!res.success) {
        set({ isLoading: false, error: res.error || 'Could not open selected company.' });
        return false;
      }
      set({ switcherReturnUser: null });
      await get().checkAuthStatus();
      return true;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Could not open company.' });
      return false;
    }
  },

  onboardingCreateCompany: async (profile: CompanyProfile) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.onboardingCreateCompany(profile);
      if (!res.success) {
        set({ isLoading: false, error: res.error || 'Failed to create company.' });
        return false;
      }
      await get().checkAuthStatus();
      return true;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Failed to create company.' });
      return false;
    }
  },

  onboardingSkip: async () => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.onboardingSkip();
      if (!res.success) {
        set({ isLoading: false, error: res.error || 'Failed to launch workspace.' });
        return false;
      }
      await get().checkAuthStatus();
      return true;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Failed to launch workspace.' });
      return false;
    }
  },

  onboardingGoogle: async (forceReauth = false) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.onboardingGoogle({ forceReauth });
      if (!res.success) {
        set({ isLoading: false, error: res.error || 'Google sign-in failed.' });
        return null;
      }
      set({ isLoading: false, error: null });
      return {
        googleUser: res.googleUser,
        cloudCompanies: res.cloudCompanies || [],
        reusedSession: Boolean(res.reusedSession),
      };
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Google sign-in failed.' });
      return null;
    }
  },

  refreshSecurityStatus: async () => {
    try {
      const res = await window.api.getSecurityStatus();
      if (res.success && res.status) {
        set({ securityStatus: res.status, lockMode: res.status.activeMode });
        await get().loadUsers();
        if (!res.status.multiUserStaffEnabled) {
          const allUsers = get().users;
          const masterOwner = allUsers.find((u) => u.role === 'OWNER') || null;
          if (masterOwner && get().currentUser?.user_id !== masterOwner.user_id) {
            set({ currentUser: masterOwner });
          }
        }
        return res.status;
      }
      return null;
    } catch {
      return null;
    }
  },

  completeRecoveryUnlock: async (status?: SecurityStatusSnapshot) => {
    if (status) {
      set({ securityStatus: status, lockMode: status.activeMode, isLocked: false, error: null });
    } else {
      await get().refreshSecurityStatus();
    }
    const curUser = get().currentUser;
    if (curUser) {
      set({ isAuthenticated: true, isLocked: false, error: null });
      return;
    }
    const listRes = await window.api.listUsers().catch(() => ({ success: false, users: [] as User[] }));
    const users = listRes.success && listRes.users ? listRes.users : [];
    const owner = users.find((u) => u.role === 'OWNER') || users[0] || null;
    if (owner) {
      set({
        isAuthenticated: true,
        isLocked: false,
        currentUser: owner,
        users,
        error: null,
      });
    } else {
      await get().checkAuthStatus();
    }
  },

  verifyAppLockPin: async (pin: string) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.verifyDevicePin(pin);
      if (!res.valid) {
        set({ isLoading: false, error: 'Incorrect App Lock PIN.' });
        return false;
      }
      const listRes = await window.api.listUsers().catch(() => ({ success: false, users: [] as User[] }));
      const users = listRes.success && listRes.users ? listRes.users : [];
      const owner = users.find((u) => u.role === 'OWNER') || users[0] || get().startupSuggestedUser || null;
      set({
        isAuthenticated: true,
        isLocked: false,
        currentUser: owner,
        users,
        ...(res.status ? { securityStatus: res.status, lockMode: res.status.activeMode } : {}),
        isLoading: false,
        error: null,
      });
      return true;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'PIN verification failed.' });
      return false;
    }
  },

  completeOnboarding: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.completeOnboarding(input);
      if (res.success && res.user) {
        await get().loadUsers();
        set({
          needsOnboarding: false,
          isAuthenticated: true,
          currentUser: res.user,
          pending2FA: null,
          isLoading: false,
          error: null,
        });
        return true;
      }
      set({ isLoading: false, error: res.error || 'Failed to complete onboarding.' });
      return false;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Onboarding failed.' });
      return false;
    }
  },

  loginWithPassword: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.loginWithPassword(input);
      if (res.success && res.requires2FA && res.challengeToken) {
        set({
          pending2FA: {
            challengeToken: res.challengeToken,
            method: res.twoFactorMethod || 'TOTP',
            maskedEmail: res.maskedEmail,
          },
          isLoading: false,
          error: null,
        });
        return true;
      }
      if (res.success && res.user) {
        await get().loadUsers();
        set({
          isAuthenticated: true,
          needsOnboarding: false,
          currentUser: res.user,
          pending2FA: null,
          isLoading: false,
          error: null,
        });
        const ui = useUIStore.getState();
        if (!canRoleAccessRoute(res.user.role, ui.currentRoute)) {
          ui.setCurrentRoute(getDefaultRouteForRole(res.user.role));
        }
        return true;
      }
      set({ isLoading: false, error: res.error || 'Login failed.' });
      return false;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Login failed.' });
      return false;
    }
  },

  loginWithQuickUser: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.loginWithQuickUser(input);
      if (res.success && res.requires2FA && res.challengeToken) {
        set({
          pending2FA: {
            challengeToken: res.challengeToken,
            method: res.twoFactorMethod || 'TOTP',
            maskedEmail: res.maskedEmail,
          },
          isLoading: false,
          error: null,
        });
        return true;
      }
      if (res.success && res.user) {
        await get().loadUsers();
        set({
          isAuthenticated: true,
          needsOnboarding: false,
          currentUser: res.user,
          pending2FA: null,
          isLoading: false,
          error: null,
        });
        const ui = useUIStore.getState();
        if (!canRoleAccessRoute(res.user.role, ui.currentRoute)) {
          ui.setCurrentRoute(getDefaultRouteForRole(res.user.role));
        }
        return true;
      }
      set({ isLoading: false, error: res.error || 'Quick sign-in failed.' });
      return false;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Quick sign-in failed.' });
      return false;
    }
  },

  loginWithGoogle: async (rememberDevice = true) => {
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.loginWithGoogle(rememberDevice);
      if (res.success && res.requires2FA && res.challengeToken) {
        set({
          pending2FA: {
            challengeToken: res.challengeToken,
            method: res.twoFactorMethod || 'TOTP',
            maskedEmail: res.maskedEmail,
          },
          isLoading: false,
          error: null,
        });
        return true;
      }
      if (res.success && res.user) {
        await get().loadUsers();
        set({
          isAuthenticated: true,
          needsOnboarding: false,
          currentUser: res.user,
          pending2FA: null,
          isLoading: false,
          error: null,
        });
        return true;
      }
      set({ isLoading: false, error: res.error || 'Google Sign-In failed.' });
      return false;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Google Sign-In failed.' });
      return false;
    }
  },

  verify2FALogin: async (code) => {
    const challenge = get().pending2FA;
    if (!challenge) return false;
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.verify2FALogin({
        challengeToken: challenge.challengeToken,
        code,
      });
      if (res.success && res.user) {
        await get().loadUsers();
        set({
          isAuthenticated: true,
          currentUser: res.user,
          pending2FA: null,
          isLoading: false,
          error: null,
        });
        const ui = useUIStore.getState();
        if (!canRoleAccessRoute(res.user.role, ui.currentRoute)) {
          ui.setCurrentRoute(getDefaultRouteForRole(res.user.role));
        }
        return true;
      }
      set({ isLoading: false, error: res.error || 'Invalid 2FA verification code.' });
      return false;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || '2FA verification failed.' });
      return false;
    }
  },

  resend2FAEmailOtp: async () => {
    const challenge = get().pending2FA;
    if (!challenge) return false;
    set({ isLoading: true, error: null });
    try {
      const res = await window.api.resend2FAEmailOtp(challenge.challengeToken);
      set({ isLoading: false, error: res.success ? null : res.error || 'Failed to resend OTP.' });
      return res.success;
    } catch (err: any) {
      set({ isLoading: false, error: err.message || 'Failed to resend OTP.' });
      return false;
    }
  },

  cancel2FAChallenge: () => set({ pending2FA: null, error: null }),

  logout: async () => {
    try {
      await window.api.logoutSession();
    } catch {
      // ignore
    }
    set({
      isAuthenticated: false,
      currentUser: null,
      pending2FA: null,
      isLocked: false,
      error: null,
    });
  },

  loadUsers: async (includeInactive = false) => {
    try {
      const res = await window.api.listUsers(includeInactive);
      if (res.success && res.users) {
        const sec = get().securityStatus;
        const current = get().currentUser;
        const masterOwner = res.users.find((u) => u.role === 'OWNER') || null;
        const refreshedCurrent =
          sec && !sec.multiUserStaffEnabled && masterOwner
            ? masterOwner
            : current
              ? res.users.find((u) => u.user_id === current.user_id) || masterOwner || current
              : null;
        set({
          users: res.users,
          currentUser: refreshedCurrent,
        });
      }
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  switchUser: async (user: User, secretOrPin?: string) => {
    if (!get().securityStatus?.multiUserStaffEnabled) {
      set({ error: 'Multi-User Staff PIN is disabled' });
      return false;
    }
    try {
      const res = await window.api.switchActiveUser({
        userId: user.user_id,
        secretOrPin,
      });
      if (!res.success || !res.user) {
        set({ error: res.error || 'Unable to switch user.' });
        return false;
      }
      const nextUser = res.user;
      set({ currentUser: nextUser, isLocked: false, error: null });
      const ui = useUIStore.getState();
      if (!canRoleAccessRoute(nextUser.role, ui.currentRoute)) {
        ui.setCurrentRoute(getDefaultRouteForRole(nextUser.role));
      }
      return true;
    } catch (err: any) {
      set({ error: err.message || 'Unable to switch user.' });
      return false;
    }
  },

  lockScreen: (propagateAcrossSync = false) => {
    void window.api?.lockWorkspace?.(propagateAcrossSync);
    if (get().isLocked) return;
    set({ isLocked: true });
  },

  applySyncedSecurityPolicy: (status: SecurityStatusSnapshot) => {
    const state = get();
    const shouldLock = Boolean(
      status.workspaceLocked ||
        status.clockTampered ||
        status.offlineLeaseInvalid ||
        (status.policyLockMode && status.policyLockMode !== 'NONE' && status.workspaceLocked !== false)
    );
    const lockReleasedByHost =
      !shouldLock &&
      !status.workspaceLocked &&
      (status.policyLockMode === 'NONE' ||
        (state.securityStatus?.policyLockMode === 'GLOBAL_FREEZE' && status.policyLockMode !== 'GLOBAL_FREEZE'));
    set({
      securityStatus: status,
      lockMode: status.activeMode,
      isLocked: state.isAuthenticated
        ? shouldLock
          ? true
          : lockReleasedByHost
            ? false
            : state.isLocked
        : false,
    });
    if (status.multiUserStaffEnabled || status.policyLockMode === 'MULTI_USER_PIN') {
      void get().loadUsers();
    }
  },

  handleRevokedAndWiped: async (companyName?: string) => {
    await get().checkAuthStatus();
    set({
      isAuthenticated: false,
      isLocked: false,
      error: `Access to ${companyName || 'this company'} was revoked by the Host PC.`,
    });
  },

  unlockTerminalSession: async (input: { userId?: number; asOwner?: boolean; pin?: string }) => {
    try {
      const res = await window.api.unlockTerminal(input);
      if (res.success && res.user) {
        await get().loadUsers();
        set({
          currentUser: res.user,
          isLocked: false,
          error: null,
          ...(res.status ? { securityStatus: res.status, lockMode: res.status.activeMode } : {}),
        });
        const ui = useUIStore.getState();
        if (!canRoleAccessRoute(res.user.role, ui.currentRoute)) {
          ui.setCurrentRoute(getDefaultRouteForRole(res.user.role));
        }
        return { success: true };
      }
      return { success: false, error: res.error || 'Incorrect PIN. Please try again.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to unlock terminal.' };
    }
  },

  unlockScreen: async (pin: string) => {
    const { currentUser, lockMode, securityStatus } = get();
    const activeMode = securityStatus?.activeMode || lockMode;
    const forceOwnerVerify =
      activeMode === 'APP_LOCK' ||
      securityStatus?.policyLockMode === 'GLOBAL_FREEZE' ||
      securityStatus?.policyLockMode === 'OWNER_PIN' ||
      !currentUser;
    const res = await get().unlockTerminalSession({
      userId: currentUser?.user_id,
      asOwner: forceOwnerVerify,
      pin,
    });
    return res.success;
  },

  setUserPin: async (userId: number, pin: string | null, ownerPassword?: string) => {
    const res = await window.api.setUserPin(userId, pin, ownerPassword);
    if (res.success) {
      await get().loadUsers();
      set({ error: null });
      return true;
    }
    set({ error: res.error || 'Could not update user PIN.' });
    return false;
  },

  setCurrentUser: (user: User) => set({ currentUser: user }),

  canAccessRoute: (route: AppRoute) => {
    const { currentUser } = get();
    if (!currentUser) return false;
    return canRoleAccessRoute(currentUser.role, route);
  },
}));
