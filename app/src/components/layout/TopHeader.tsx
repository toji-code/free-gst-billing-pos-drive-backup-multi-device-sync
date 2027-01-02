import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  Plus,
  Save,
  Search,
  Moon,
  Sun,
  Settings,
  Check,
  Shield,
  Lock,
  UserCheck,
  KeyRound,
  Keyboard,
  CalendarRange,
  LogOut,
  Power,
  RefreshCw,
  ExternalLink,
  Star,
  CloudUpload,
  CheckCircle2,
  Key,
  Loader2,
  Mail,
  Wifi,
  WifiOff,
  Cloud,
  Database,
  Zap,
  Bot,
} from 'lucide-react';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import { useAuthStore } from '../../store/auth.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { getCompanySyncLabel, resolveCompanySyncKind } from '../../utils/company-sync-badge';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { User } from '../../types/user';
import { SyncMode, SyncStatusSnapshot } from '../../types/sync';
import { ShortcutsModal } from './ShortcutsModal';
import { McpChatbotDrawer } from '../ai/McpChatbotDrawer';
import {
  canRoleManageCompanies,
  evaluateUserSwitchPermission,
  normalizeRole,
} from '../../utils/role-permissions';

export const TopHeader: React.FC = () => {
  const { companies, activeCompany, fetchCompanies, switchCompany, setCreateModalOpen, setFiscalYearModalOpen, backupCompany } =
    useCompanyStore();
  const { theme, toggleTheme, setCurrentRoute, setSearchOpen, setCompanyHubTargetTab } = useUIStore();
  const { currentUser, users, securityStatus, loadUsers, switchUser, lockScreen, logout, setUserPin, canAccessRoute, openCompanySwitcher } = useAuthStore();

  const getRoleDotClass = (role?: string) => {
    const r = String(role || '').toUpperCase();
    if (r === 'OWNER' || r === 'ADMIN') return 'bg-red-500';
    if (r === 'MANAGER') return 'bg-blue-500';
    if (r === 'ACCOUNTANT') return 'bg-emerald-500';
    return 'bg-amber-400';
  };
  const { waStatus, refreshWaStatus } = useWhatsAppShareStore();
  const appSettings = useAppSettingsStore((s) => s.settings);
  const actorRole = normalizeRole(currentUser?.role);
  const isOwnerActor = actorRole === 'OWNER';
  const canManageCompanies = canRoleManageCompanies(currentUser?.role);

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isUserDropdownOpen, setIsUserDropdownOpen] = useState(false);
  const [isSyncPopoverOpen, setIsSyncPopoverOpen] = useState(false);

  useEscapeKeyDismiss(isDropdownOpen, () => setIsDropdownOpen(false));
  const [syncBusyMode, setSyncBusyMode] = useState<SyncMode | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const syncPopoverRef = useRef<HTMLDivElement | null>(null);
  const [isWaPopoverOpen, setIsWaPopoverOpen] = useState(false);
  const [waBusy, setWaBusy] = useState(false);
  const waPopoverRef = useRef<HTMLDivElement | null>(null);
  const [isGooglePopoverOpen, setIsGooglePopoverOpen] = useState(false);
  const googlePopoverRef = useRef<HTMLDivElement | null>(null);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleUser, setGoogleUser] = useState<{ email?: string; name?: string; picture?: string } | null>(null);
  const [googleAvatarError, setGoogleAvatarError] = useState(false);
  const [googleBusy, setGoogleBusy] = useState<'connect' | 'backup' | 'logout' | null>(null);
  const [googleFeedback, setGoogleFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [aiChatConfig, setAiChatConfig] = useState<{ enabled: boolean; provider: string; model: string }>({
    enabled: false,
    provider: '',
    model: '',
  });
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);

  const [promptPinUser, setPromptPinUser] = useState<User | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [switchDeniedMsg, setSwitchDeniedMsg] = useState<string | null>(null);

  const [isSettingPin, setIsSettingPin] = useState(false);
  const [pinOwnerPassword, setPinOwnerPassword] = useState('');
  const [pinOwnerVerified, setPinOwnerVerified] = useState(false);
  const [pinSaveError, setPinSaveError] = useState<string | null>(null);
  const [newPinInput, setNewPinInput] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot | null>(null);

  useEscapeKeyDismiss(isUserDropdownOpen && !promptPinUser && !isSettingPin, () => setIsUserDropdownOpen(false));

  const refreshGoogleStatus = React.useCallback(async () => {
    try {
      const gRes = await window.api?.getGoogleCloudStatus?.();
      if (gRes?.isConnected && gRes.user) {
        setGoogleConnected(true);
        setGoogleUser(gRes.user);
        setGoogleAvatarError(false);
      } else {
        setGoogleConnected(false);
        setGoogleUser(null);
      }
    } catch {
      // keep existing status on transient IPC check failure
    }
  }, []);

  useEffect(() => {
    loadUsers();
    void refreshGoogleStatus();
    window.api?.getSyncStatus?.().then((res) => {
      if (res.success && res.status) setSyncStatus(res.status);
    });
    const unsubSync = window.api?.onSyncStatusChanged?.((st) => setSyncStatus(st));
    const onGoogleChanged = () => {
      void refreshGoogleStatus();
      void fetchCompanies();
    };
    window.addEventListener('bgs:google-auth-changed', onGoogleChanged);
    return () => {
      unsubSync?.();
      window.removeEventListener('bgs:google-auth-changed', onGoogleChanged);
    };
  }, [loadUsers, refreshGoogleStatus]);

  useEffect(() => {
    const handleOpenShortcuts = () => setIsShortcutsOpen(true);
    window.addEventListener('bgs:open-shortcuts', handleOpenShortcuts);
    return () => window.removeEventListener('bgs:open-shortcuts', handleOpenShortcuts);
  }, []);

  useEffect(() => {
    const loadAiState = async () => {
      try {
        const res = await window.api?.getApiSettingsConfig?.();
        const c = res?.config?.aiChatbot;
        if (res?.success && c?.enabled) {
          setAiChatConfig({ enabled: true, provider: String(c.provider || ''), model: String(c.model || '') });
        } else {
          setAiChatConfig({ enabled: false, provider: '', model: '' });
          setIsAiDrawerOpen(false);
        }
      } catch {
        setAiChatConfig({ enabled: false, provider: '', model: '' });
      }
    };
    void loadAiState();
    const onChanged = () => void loadAiState();
    window.addEventListener('bgs:api-settings-changed', onChanged);
    return () => window.removeEventListener('bgs:api-settings-changed', onChanged);
  }, []);

  useEffect(() => {
    if (!isSyncPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (syncPopoverRef.current && !syncPopoverRef.current.contains(e.target as Node)) {
        setIsSyncPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSyncPopoverOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [isSyncPopoverOpen]);

  useEffect(() => {
    if (!isWaPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (waPopoverRef.current && !waPopoverRef.current.contains(e.target as Node)) {
        setIsWaPopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsWaPopoverOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [isWaPopoverOpen]);

  useEffect(() => {
    if (!isGooglePopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (googlePopoverRef.current && !googlePopoverRef.current.contains(e.target as Node)) {
        setIsGooglePopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsGooglePopoverOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [isGooglePopoverOpen]);

  const handleHeaderGoogleConnect = async () => {
    setGoogleBusy('connect');
    setGoogleFeedback(null);
    try {
      const res = await window.api?.connectGoogleOAuth?.();
      if (res?.success && res.user) {
        await refreshGoogleStatus();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
        setGoogleFeedback({
          type: 'success',
          text: `Connected ${res.user.email || res.user.name || 'Google Account'}`,
        });
      } else {
        setGoogleFeedback({
          type: 'error',
          text: res?.error || 'Google Sign-In did not complete.',
        });
      }
    } catch (err: any) {
      setGoogleFeedback({
        type: 'error',
        text: err?.message || 'Error launching Google Sign-In.',
      });
    } finally {
      setGoogleBusy(null);
    }
  };

  const handleHeaderGoogleBackupNow = async () => {
    setGoogleBusy('backup');
    setGoogleFeedback(null);
    try {
      const res = await window.api?.createGoogleCloudBackup?.();
      if (res?.success) {
        await refreshGoogleStatus();
        await fetchCompanies();
        window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
        setGoogleFeedback({
          type: 'success',
          text: '✓ Backed up just now',
        });
      } else {
        setGoogleFeedback({
          type: 'error',
          text: res?.error || 'Google Drive backup failed.',
        });
      }
    } catch (err: any) {
      setGoogleFeedback({
        type: 'error',
        text: err?.message || 'Google Drive backup failed.',
      });
    } finally {
      setGoogleBusy(null);
    }
  };

  const handleHeaderGoogleSignOut = async () => {
    setGoogleBusy('logout');
    setGoogleFeedback(null);
    try {
      await window.api?.logoutGoogle?.();
      setGoogleConnected(false);
      setGoogleUser(null);
      window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
    } finally {
      setGoogleBusy(null);
    }
  };

  const openCloudAccountsRoute = (openCredentials = false) => {
    setIsGooglePopoverOpen(false);
    if (canAccessRoute('sync-backup')) {
      setCurrentRoute('sync-backup');
      if (openCredentials) {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('bgs:open-google-credentials'));
        }, 120);
      }
      return;
    }
    if (canAccessRoute('my-company')) {
      setCompanyHubTargetTab('security');
      setCurrentRoute('my-company');
      return;
    }
    if (canAccessRoute('settings')) {
      setCurrentRoute('settings');
    }
  };

  const formatHeaderWaPhone = (rawPhone?: string) => {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (!digits) return 'Linked';
    const mask = appSettings.wa_privacy_mask_header === '1';
    if (!mask || digits.length < 7) return `+${digits}`;
    const cc = digits.length > 10 ? digits.slice(0, digits.length - 10) : '';
    const tail = digits.slice(-10);
    return `${cc ? `+${cc} ` : ''}${tail.slice(0, 3)}••••${tail.slice(-3)}`;
  };

  const handleSwitchUser = async (targetUser: User) => {
    setSwitchDeniedMsg(null);
    const targetHasSecret = Boolean(targetUser.require_password || targetUser.has_pin || targetUser.has_password);
    const perm = evaluateUserSwitchPermission(actorRole, targetUser.role, targetHasSecret);

    if (!perm.allowed) {
      setSwitchDeniedMsg(perm.reason || 'Role switch not permitted for your account.');
      return;
    }

    if (perm.needsTargetSecret) {
      setPromptPinUser(targetUser);
      setPinInput('');
      setPinError(false);
    } else {
      const ok = await switchUser(targetUser);
      if (ok) {
        setIsUserDropdownOpen(false);
        setSwitchDeniedMsg(null);
      } else {
        setSwitchDeniedMsg('Could not switch to selected user.');
      }
    }
  };

  const handleConfirmPinSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptPinUser) return;
    const ok = await switchUser(promptPinUser, pinInput);
    if (ok) {
      setPromptPinUser(null);
      setIsUserDropdownOpen(false);
      setPinInput('');
      setPinError(false);
      setSwitchDeniedMsg(null);
    } else {
      setPinError(true);
    }
  };

  const handleVerifyOwnerForPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinSaveError(null);
    const res = await window.api.verifyOwnerPassword(pinOwnerPassword);
    if (res.success && res.valid) {
      setPinOwnerVerified(true);
    } else {
      setPinSaveError(res.error || 'Incorrect Master Owner Password or PIN.');
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setPinSaveError(null);
    const ok = await setUserPin(currentUser.user_id, newPinInput.trim() || null, pinOwnerPassword);
    if (!ok) {
      setPinSaveError(useAuthStore.getState().error || 'Invalid Owner Password or PIN format.');
      return;
    }
    setIsSettingPin(false);
    setPinOwnerVerified(false);
    setPinOwnerPassword('');
    setNewPinInput('');
    setIsUserDropdownOpen(false);
  };

  const handleSwitch = async (id: string) => {
    setIsDropdownOpen(false);
    await switchCompany(id);
  };

  const handleBackup = async () => {
    setIsDropdownOpen(false);
    setBackupStatus('Creating backup...');
    const path = await backupCompany();
    if (path) {
      setBackupStatus('Backup complete!');
      setTimeout(() => setBackupStatus(null), 3000);
    } else {
      setBackupStatus('Backup failed');
      setTimeout(() => setBackupStatus(null), 3000);
    }
  };

  return (
    <header className="h-14 border-b border-slate-800/80 bg-gradient-to-r from-[#0B132B] to-[#050816] px-4 flex items-center justify-between gap-2 select-none z-30 shadow-md">
      {/* Left: Company Switcher Dropdown */}
      <div className="relative shrink-0">
        <button
          onClick={() => setIsDropdownOpen(!isDropdownOpen)}
          title={
            activeCompany?.name
              ? `${activeCompany.name} — Switch / Manage Companies & Cloud Sync`
              : 'Switch / Manage Companies & Cloud Sync'
          }
          className="h-9 flex items-center gap-2 px-3 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 cursor-pointer text-[12.5px] font-semibold transition-all text-left group shadow-xs shrink-0"
        >
          <div className="w-6 h-6 rounded-md bg-white/10 border border-white/15 flex items-center justify-center overflow-hidden shrink-0 p-0.5">
            {activeCompany?.logoDataUrl ? (
              <img
                src={activeCompany.logoDataUrl}
                alt={activeCompany.name || 'Company Logo'}
                className="w-full h-full object-cover rounded-[3px]"
              />
            ) : (
              <img src="./icon.png" alt="BGS Logo" className="w-full h-full object-contain" />
            )}
          </div>
          <div className="flex flex-col min-w-0 justify-center">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="text-[12.5px] font-semibold text-white tracking-tight max-w-[155px] truncate leading-none"
                title={activeCompany?.name || 'Select Company'}
              >
                {activeCompany?.name || 'Select Company'}
              </span>
              {(() => {
                const activeSyncKind = resolveCompanySyncKind(
                  activeCompany,
                  syncStatus?.activeCompanyUuid || activeCompany?.companyUuid,
                  syncStatus?.config?.syncMode
                );
                const pillStyle =
                  activeSyncKind === 'CLOUD_SYNCED'
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                    : activeSyncKind === 'LAN_SYNCED'
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                      : 'bg-white/10 text-slate-200 border-white/20';
                const Icon =
                  activeSyncKind === 'CLOUD_SYNCED'
                    ? Cloud
                    : activeSyncKind === 'LAN_SYNCED'
                      ? Wifi
                      : Database;
                return (
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9px] font-bold leading-none shrink-0 ${pillStyle}`}
                    title={`Workspace storage: ${getCompanySyncLabel(activeSyncKind)}`}
                  >
                    <Icon className="w-2.5 h-2.5" />
                    <span>{getCompanySyncLabel(activeSyncKind)}</span>
                  </span>
                );
              })()}
              <ChevronDown className="w-3.5 h-3.5 text-white/80 group-hover:text-white transition-transform duration-200" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] text-white/70 uppercase font-medium">
                {activeCompany?.state || 'GST Ready'}
              </span>
              {activeCompany?.fiscalYearLabel && (
                <Badge
                  variant="default"
                  className={`text-[9px] px-1.5 py-0 h-3.5 leading-none font-mono border-none ${
                    activeCompany?.isFiscalArchive
                      ? 'bg-amber-500 text-slate-950 font-bold'
                      : 'bg-emerald-500/90 text-white'
                  }`}
                >
                  {activeCompany.isFiscalArchive ? `${activeCompany.fiscalYearLabel} Archive` : activeCompany.fiscalYearLabel}
                </Badge>
              )}
              {activeCompany?.gstin && (
                <Badge variant="default" className="text-[9px] px-1 py-0 h-3.5 leading-none font-mono bg-brand-600 text-white border-none">
                  {activeCompany.gstin.substring(0, 7)}...
                </Badge>
              )}
            </div>
          </div>
        </button>

        {/* Dropdown Menu (Company Switcher & Cloud/LAN Workspace Actions) */}
        {isDropdownOpen && (
          <div
            className="absolute left-0 top-full mt-1.5 w-80 rounded-xl border border-border bg-card shadow-xl p-1.5 flex flex-col gap-1 z-50 animate-in fade-in zoom-in-95 duration-100"
            onMouseLeave={() => setIsDropdownOpen(false)}
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
              <span>My Companies</span>
              <span className="text-[10px] font-mono text-primary font-bold">
                {activeCompany?.fiscalYearLabel || 'Active FY'}
              </span>
            </div>

            <div className="max-h-60 overflow-y-auto flex flex-col gap-0.5">
              {companies
                .filter((c) => !c.parentCompanyId)
                .map((c) => {
                  const activeRootId = activeCompany?.parentCompanyId || activeCompany?.id;
                  const isActiveCompanyGroup = c.id === activeRootId;
                  const shownFy = isActiveCompanyGroup ? activeCompany?.fiscalYearLabel : c.fiscalYearLabel;
                  const rowSyncKind = resolveCompanySyncKind(
                    c,
                    syncStatus?.activeCompanyUuid || activeCompany?.companyUuid,
                    syncStatus?.config?.syncMode
                  );
                  const rowSyncCls =
                    rowSyncKind === 'CLOUD_SYNCED'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : rowSyncKind === 'LAN_SYNCED'
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                        : 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/25';
                  const RowSyncIcon =
                    rowSyncKind === 'CLOUD_SYNCED' ? Cloud : rowSyncKind === 'LAN_SYNCED' ? Wifi : Database;
                  return (
                    <button
                      key={c.id}
                      onClick={() => handleSwitch(c.id)}
                      className={`flex items-center justify-between px-2.5 py-2 rounded-lg text-sm transition-colors text-left ${
                        isActiveCompanyGroup
                          ? 'bg-primary/10 text-primary font-medium'
                          : 'hover:bg-secondary text-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 overflow-hidden min-w-0 flex-1">
                        <div className="w-7 h-7 rounded-lg border border-border bg-secondary/40 flex items-center justify-center overflow-hidden shrink-0">
                          {c.logoDataUrl ? (
                            <img src={c.logoDataUrl} alt={c.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[11px] font-bold text-primary">
                              {c.name.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col overflow-hidden min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="truncate font-semibold">{c.name}</span>
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9px] font-bold leading-none shrink-0 ${rowSyncCls}`}
                            >
                              <RowSyncIcon className="w-2.5 h-2.5" />
                              <span>{getCompanySyncLabel(rowSyncKind)}</span>
                            </span>
                            {c.isDemo && (
                              <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 shrink-0 font-bold">
                                DEMO
                              </span>
                            )}
                            {isActiveCompanyGroup && activeCompany?.isFiscalArchive && (
                              <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-600 dark:text-amber-400 shrink-0">
                                Archive Open
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono truncate">
                            {shownFy ? `${shownFy} • ` : ''}
                            {c.gstin || c.state}
                          </span>
                        </div>
                      </div>
                      {isActiveCompanyGroup && <Check className="w-4 h-4 text-primary shrink-0 ml-2" />}
                    </button>
                  );
                })}
            </div>

            <div className="border-t border-border mt-1 pt-1 flex flex-col gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsDropdownOpen(false);
                  openCompanySwitcher();
                }}
                className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-foreground hover:bg-secondary transition-colors cursor-pointer"
              >
                <Cloud className="w-4 h-4 text-blue-500 shrink-0" />
                <div className="flex flex-col text-left">
                  <span className="font-semibold leading-tight">Switch / Manage Companies &amp; Cloud Sync</span>
                  <span className="text-[10px] text-muted-foreground">Open local, Cloud or LAN company workspaces</span>
                </div>
              </button>

              {canManageCompanies && (
                <>
                  <button
                    onClick={() => {
                      setIsDropdownOpen(false);
                      setFiscalYearModalOpen(true);
                    }}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-foreground hover:bg-secondary transition-colors"
                  >
                    <CalendarRange className="w-4 h-4 text-amber-500" />
                    <div className="flex flex-col text-left">
                      <span className="font-medium leading-tight">Manage Fiscal Years &amp; Companies</span>
                      <span className="text-[10px] text-muted-foreground">Close, archive or safely clean up empty companies</span>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      setIsDropdownOpen(false);
                      setCreateModalOpen(true);
                    }}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-foreground hover:bg-secondary transition-colors"
                  >
                    <Plus className="w-4 h-4 text-primary" />
                    <span className="font-medium">Create New Company</span>
                  </button>

                  <button
                    onClick={handleBackup}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-sm text-foreground hover:bg-secondary transition-colors"
                  >
                    <Save className="w-4 h-4 text-emerald-500" />
                    <span className="font-medium">Backup Company Now</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Center: Global Search Bar (Ctrl+K) */}
      <div className="flex-1 min-w-[170px] max-w-lg">
        <button
          onClick={() => setSearchOpen(true)}
          className="w-full h-9 rounded-xl border border-white/20 bg-white/15 hover:bg-white/25 px-3 flex items-center justify-between text-white/90 placeholder-white/70 text-[12.5px] font-semibold shadow-inner transition-colors group"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Search className="w-3.5 h-3.5 text-white/80 group-hover:text-white shrink-0" />
            <span className="text-white/80 group-hover:text-white truncate">Search parties, items, bills, or pages...</span>
          </div>
          <kbd className="pointer-events-none inline-flex h-5 shrink-0 select-none items-center gap-1 rounded border border-white/25 bg-white/20 px-1.5 font-mono text-[10px] font-medium text-white ml-2">
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Right: Live Sync Status Pill, User Switcher, Actions, Theme Toggle, Settings */}
      <div className="flex items-center gap-2 shrink-0">
        {backupStatus && (
          <span className="text-xs text-emerald-400 font-medium px-2 py-0.5 bg-emerald-500/20 rounded-md">
            {backupStatus}
          </span>
        )}

        {/* Phase 25 / 40 Live Sync Status Pill & Mode Switcher Dropdown */}
        {(() => {
          const cfg = syncStatus?.config;
          const mode = cfg?.syncMode || 'OFFLINE';
          let pillLabel = 'Sync Offline';
          let pillCls = 'border-white/15 bg-white/5 text-slate-300';
          let dotCls = 'bg-slate-400';

          if (mode === 'LAN_ONLY') {
            pillLabel = 'LAN Sync';
            pillCls = 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100';
            dotCls = 'bg-emerald-400 animate-pulse';
          } else if (mode === 'HYBRID') {
            pillLabel = 'Hybrid Sync';
            pillCls = 'border-teal-400/50 bg-teal-500/20 text-teal-100';
            dotCls = 'bg-teal-400 animate-pulse';
          } else if (mode === 'DRIVE_DELTA') {
            pillLabel = 'Drive Sync';
            pillCls = 'border-sky-400/40 bg-sky-500/20 text-sky-100';
            dotCls = 'bg-sky-400 animate-pulse';
          }

          const syncModeOptions: Array<{
            mode: SyncMode;
            label: string;
            desc: string;
            icon: React.ComponentType<{ className?: string }>;
            iconCls: string;
          }> = [
            {
              mode: 'OFFLINE',
              label: 'Sync Offline',
              desc: 'Local SQLite only — no network sync',
              icon: WifiOff,
              iconCls: 'bg-slate-500/15 text-slate-500 dark:text-slate-300',
            },
            {
              mode: 'LAN_ONLY',
              label: 'LAN Sync',
              desc: 'Real-time local Wi-Fi / Ethernet counters',
              icon: Wifi,
              iconCls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
            },
            {
              mode: 'DRIVE_DELTA',
              label: 'Drive Sync',
              desc: 'Google Drive live delta across internet',
              icon: Cloud,
              iconCls: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
            },
            {
              mode: 'HYBRID',
              label: 'Hybrid Sync',
              desc: 'Fast LAN counters + Drive cloud relay',
              icon: Zap,
              iconCls: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
            },
          ];

          const handleSwitchSyncMode = async (targetMode: SyncMode) => {
            setSyncBusyMode(targetMode);
            setSyncFeedback(null);
            try {
              const res = await window.api?.updateSyncConfig?.({ syncMode: targetMode });
              if (res?.success && res.status) {
                setSyncStatus(res.status);
                void fetchCompanies();
                setIsSyncPopoverOpen(false);
              } else {
                setSyncFeedback(res?.error || 'Could not switch sync mode.');
              }
            } catch (err) {
              setSyncFeedback(err instanceof Error ? err.message : 'Could not switch sync mode.');
            } finally {
              setSyncBusyMode(null);
            }
          };

          const canOpenSyncPage = canAccessRoute('sync-multi-pc') || canAccessRoute('sync-backup');
          const connectedDevices = syncStatus?.connectedDevices || [];
          const connectedCount = Number(syncStatus?.connectedDeviceCount || 0);
          const connectedTooltip =
            mode !== 'OFFLINE' && connectedCount > 0
              ? `Connected (${connectedCount}): ${connectedDevices
                  .map((d) => `${d.deviceName}${d.ip ? ` (${d.ip})` : ''} • ${d.transport}`)
                  .join(', ')}`
              : 'Click to switch Sync Mode or open Sync Page';

          return (
            <div className="relative hidden lg:block" ref={syncPopoverRef}>
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !isSyncPopoverOpen;
                  setIsSyncPopoverOpen(nextOpen);
                  setIsWaPopoverOpen(false);
                  setIsGooglePopoverOpen(false);
                  setIsUserDropdownOpen(false);
                  setSyncFeedback(null);
                }}
                title={connectedTooltip}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-all hover:opacity-95 cursor-pointer ${pillCls}`}
              >
                <span className={`w-2 h-2 rounded-full ${dotCls}`} />
                <span>{pillLabel}</span>
                {mode !== 'OFFLINE' && connectedCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-white/25 text-[11px] font-extrabold tabular-nums leading-none">
                    {connectedCount}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-80 shrink-0" />
              </button>

              {isSyncPopoverOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-border bg-card text-foreground shadow-2xl p-3 z-50 space-y-2 animate-in fade-in zoom-in-95 duration-100">
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-border">
                    <span className="text-xs font-extrabold tracking-wide text-foreground">
                      Sync Mode
                    </span>
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      {pillLabel}
                      {mode !== 'OFFLINE' && connectedCount > 0 ? ` · ${connectedCount} active` : ''}
                    </span>
                  </div>

                  {mode !== 'OFFLINE' && (
                    <div className="px-2.5 py-2 rounded-lg border border-border bg-muted/40 space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-foreground">
                        <span>Connected Devices</span>
                        <span className="tabular-nums text-primary">{connectedCount}</span>
                      </div>
                      {connectedCount > 0 ? (
                        <div className="space-y-1 max-h-28 overflow-y-auto">
                          {connectedDevices.map((dev) => (
                            <div
                              key={dev.deviceId}
                              className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground"
                            >
                              <span className="truncate font-medium text-foreground">
                                {dev.deviceName}
                                {dev.ip ? ` • ${dev.ip}` : ''}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-primary/10 text-primary text-[9.5px] font-bold shrink-0">
                                {dev.transport}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          No remote terminals active right now
                        </p>
                      )}
                    </div>
                  )}

                  {syncFeedback && (
                    <div className="px-2.5 py-2 rounded-lg text-[11px] font-medium border bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400">
                      {syncFeedback}
                    </div>
                  )}

                  <div className="space-y-1">
                    {syncModeOptions.map((opt) => {
                      const Icon = opt.icon;
                      const isActive = mode === opt.mode;
                      const isBusy = syncBusyMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          disabled={syncBusyMode !== null}
                          onClick={() => void handleSwitchSyncMode(opt.mode)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer disabled:opacity-60 ${
                            isActive
                              ? 'bg-primary/10 border border-primary/30 text-foreground'
                              : 'border border-transparent hover:bg-muted/70 text-foreground'
                          }`}
                        >
                          <div className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 ${opt.iconCls}`}>
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Icon className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold leading-tight">{opt.label}</div>
                            <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {opt.desc}
                            </div>
                          </div>
                          {isActive && <Check className="w-4 h-4 text-primary shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  {canOpenSyncPage && (
                    <div className="pt-2 border-t border-border">
                      <button
                        type="button"
                        onClick={() => {
                          setIsSyncPopoverOpen(false);
                          if (canAccessRoute('sync-multi-pc')) setCurrentRoute('sync-multi-pc');
                          else if (canAccessRoute('sync-backup')) setCurrentRoute('sync-backup');
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-bold bg-secondary hover:bg-secondary/80 text-foreground transition-colors cursor-pointer"
                      >
                        <span>Open Sync Page</span>
                        <ExternalLink className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Phase 26 + 38 Live WhatsApp Official Status Pill & Quick Control Popover */}
        {canAccessRoute('marketing') && (
          <div className="relative hidden lg:block" ref={waPopoverRef}>
            <button
              type="button"
              onClick={() => {
                setIsWaPopoverOpen((v) => !v);
                setIsSyncPopoverOpen(false);
                setIsGooglePopoverOpen(false);
                void refreshWaStatus();
              }}
              title={
                waStatus.status === 'CONNECTED'
                  ? 'WhatsApp Connected'
                  : waStatus.status === 'QR_READY'
                    ? 'WhatsApp — Scan QR to Link'
                    : waStatus.status === 'CONNECTING'
                      ? 'WhatsApp Connecting...'
                      : 'WhatsApp Disconnected'
              }
              aria-label="WhatsApp Status"
              className={`relative inline-flex items-center justify-center h-9 w-9 rounded-lg border shrink-0 transition-all cursor-pointer ${
                waStatus.status === 'CONNECTED'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/25 shadow-xs'
                  : waStatus.status === 'QR_READY' || waStatus.status === 'CONNECTING'
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30 hover:bg-amber-500/25'
                    : 'bg-white/5 text-slate-300 border-white/15 hover:bg-white/15'
              }`}
            >
              {/* Official circular WhatsApp phone-in-speech-bubble SVG */}
              <svg
                viewBox="0 0 32 32"
                className="w-5 h-5 shrink-0"
                aria-hidden="true"
              >
                <circle
                  cx="16"
                  cy="16"
                  r="15"
                  fill={waStatus.status === 'CONNECTED' ? '#25D366' : waStatus.status === 'QR_READY' ? '#F59E0B' : '#475569'}
                />
                <path
                  fill="#FFFFFF"
                  d="M16 6.8c-5.05 0-9.15 4.02-9.15 8.98 0 1.72.5 3.38 1.44 4.82L7.2 24.9l4.46-1.06c1.36.75 2.84 1.14 4.34 1.14 5.05 0 9.15-4.02 9.15-8.98 0-2.4-.95-4.65-2.68-6.35A9.17 9.17 0 0 0 16 6.8Zm5.3 12.7c-.22.61-1.29 1.17-1.78 1.24-.47.07-1.06.1-1.72-.11-.4-.13-.91-.3-1.57-.58-2.76-1.18-4.56-3.93-4.7-4.11-.13-.18-1.12-1.48-1.12-2.82 0-1.34.7-2 .95-2.27.25-.27.54-.34.72-.34.18 0 .36 0 .52.01.17.01.4-.06.62.47.22.54.76 1.85.83 1.98.07.14.11.3.02.48-.09.18-.13.3-.27.46-.13.16-.28.36-.4.48-.13.13-.27.28-.12.55.16.27.7 1.14 1.5 1.85 1.03.91 1.9 1.2 2.18 1.33.27.14.43.11.59-.07.16-.18.67-.78.85-1.05.18-.27.36-.22.61-.13.25.09 1.59.74 1.86.88.27.14.45.2.52.31.07.11.07.66-.15 1.28Z"
                />
              </svg>
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#050816] ${
                  waStatus.status === 'CONNECTED'
                    ? 'bg-emerald-400'
                    : waStatus.status === 'QR_READY' || waStatus.status === 'CONNECTING'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-slate-400'
                }`}
                aria-hidden="true"
              />
            </button>

            {isWaPopoverOpen && (
              <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-border bg-card text-foreground shadow-2xl p-3.5 z-50 space-y-3 animate-in fade-in zoom-in-95 duration-100">
                <div className="flex items-start justify-between gap-2 border-b border-border pb-2.5">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          waStatus.status === 'CONNECTED'
                            ? 'bg-emerald-500 animate-pulse'
                            : waStatus.status === 'QR_READY' || waStatus.status === 'CONNECTING'
                              ? 'bg-amber-500 animate-pulse'
                              : 'bg-slate-400'
                        }`}
                      />
                      <span className="text-xs font-extrabold uppercase tracking-wide">
                        {waStatus.status === 'CONNECTED'
                          ? 'WhatsApp Connected'
                          : waStatus.status === 'QR_READY'
                            ? 'Scan QR to Link'
                            : waStatus.status === 'CONNECTING'
                              ? 'Connecting Session...'
                              : 'WhatsApp Disconnected'}
                      </span>
                    </div>
                    {waStatus.status === 'CONNECTED' ? (
                      <div className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                        <div className="font-semibold text-foreground">
                          {waStatus.pushName || 'Business Device'} • {formatHeaderWaPhone(waStatus.phoneNumber)}
                        </div>
                        <div className="flex items-center gap-2 text-[10px]">
                          {waStatus.platform && <span>{waStatus.platform}</span>}
                          {typeof waStatus.battery === 'number' && <span>• Battery {waStatus.battery}%</span>}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {waStatus.lastError || 'Connect your business number to send invoices, posters & receipts.'}
                      </p>
                    )}
                  </div>
                </div>

                {waStatus.status === 'QR_READY' && waStatus.qrDataUrl && (
                  <div className="flex flex-col items-center p-2 bg-white rounded-lg border border-border">
                    <img
                      src={waStatus.qrDataUrl}
                      alt="WhatsApp QR"
                      onClick={() =>
                        useQrLightboxStore.getState().openQrLightbox({
                          title: 'WhatsApp Device Pairing QR',
                          subtitle: 'Scan via WhatsApp → Linked Devices',
                          src: waStatus.qrDataUrl!,
                          fileName: 'whatsapp-pairing-qr',
                        })
                      }
                      title="Click to enlarge WhatsApp QR"
                      className="w-40 h-40 object-contain cursor-pointer hover:ring-2 hover:ring-primary/50 rounded-md"
                    />
                    <span className="text-[10px] font-semibold text-slate-600 mt-1">
                      Click QR to enlarge • Linked Devices → Scan
                    </span>
                  </div>
                )}

                {waStatus.multiAccountEnabled && (waStatus.accounts?.length || 0) > 1 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">
                      Linked Failover Pool ({waStatus.connectedAccountsCount || 0} Online)
                    </div>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {waStatus.accounts!.map((acc) => (
                        <div
                          key={acc.id}
                          className="flex items-center justify-between px-2 py-1 rounded-md bg-secondary/50 text-[11px]"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                acc.status === 'CONNECTED' ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                            />
                            <span className="font-semibold truncate">{acc.label}</span>
                            {acc.isPrimary && (
                              <Star className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" />
                            )}
                          </div>
                          {!acc.isPrimary && (
                            <button
                              type="button"
                              onClick={async () => {
                                await window.api.setPrimaryWhatsAppAccount(acc.id);
                                await refreshWaStatus();
                              }}
                              className="text-[10px] font-bold text-primary hover:underline shrink-0"
                            >
                              Make Primary
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={waBusy}
                    onClick={async () => {
                      setWaBusy(true);
                      try {
                        await window.api.initWhatsAppSession();
                        await refreshWaStatus();
                      } finally {
                        setWaBusy(false);
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${waBusy ? 'animate-spin' : ''}`} />
                    {waStatus.status === 'CONNECTED' ? 'Reconnect' : 'Connect Now'}
                  </button>
                  <button
                    type="button"
                    disabled={waBusy || waStatus.status === 'DISCONNECTED'}
                    onClick={async () => {
                      setWaBusy(true);
                      try {
                        await window.api.logoutWhatsApp();
                        await refreshWaStatus();
                      } finally {
                        setWaBusy(false);
                      }
                    }}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold border border-rose-500/40 bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 disabled:opacity-40 cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsWaPopoverOpen(false);
                    setCurrentRoute('marketing-whatsapp');
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-secondary hover:bg-secondary/80 text-foreground transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-primary" />
                  Open WhatsApp Connect Studio →
                </button>
              </div>
            )}
          </div>
        )}

        {/* Conditional Lock App Button (Visible only when App Lock or Multi-User Staff PIN is ON) */}
        {(securityStatus?.appLockEnabled || securityStatus?.multiUserStaffEnabled || securityStatus?.policyLockMode === 'MULTI_USER_PIN') && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => lockScreen(false)}
            title={
              securityStatus?.multiUserStaffEnabled || securityStatus?.policyLockMode === 'MULTI_USER_PIN'
                ? 'Switch User / Lock Terminal (Ctrl+L)'
                : 'Lock Terminal (Ctrl+L)'
            }
            className="h-9 px-3 gap-1.5 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 text-white hover:text-white text-[12.5px] font-semibold whitespace-nowrap shrink-0 transition-all shadow-xs"
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">
              {securityStatus?.multiUserStaffEnabled || securityStatus?.policyLockMode === 'MULTI_USER_PIN'
                ? 'Switch User / Lock'
                : 'Lock App'}
            </span>
          </Button>
        )}

        {/* User Role Switcher Dropdown (Strictly hidden unless Multi-User Staff PIN is ON) */}
        {(securityStatus?.multiUserStaffEnabled || securityStatus?.policyLockMode === 'MULTI_USER_PIN') && (
        <div className="relative shrink-0">
          <button
            onClick={() => setIsUserDropdownOpen(!isUserDropdownOpen)}
            title={`${currentUser?.username || 'User'} (${currentUser?.role || 'OWNER'})`}
            className="h-9 flex items-center gap-2 px-3 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-[12.5px] font-semibold transition-all text-left shadow-xs group shrink-0"
          >
            <div className="w-5 h-5 rounded-md bg-white/15 text-white flex items-center justify-center text-xs font-bold relative shrink-0">
              <Shield className="w-3.5 h-3.5" />
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-1 ring-slate-900 ${getRoleDotClass(currentUser?.role)}`}
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[12.5px] font-semibold text-white leading-none max-w-[115px] truncate">
                {currentUser?.username || 'User'}
              </span>
              <span className="text-[9.5px] text-white/70 font-mono leading-none mt-0.5">
                {currentUser?.role || 'OWNER'}
              </span>
            </div>
            <ChevronDown className="w-3 h-3 text-white/80 group-hover:text-white shrink-0" />
          </button>

          {isUserDropdownOpen && (
            <div
              className="absolute right-0 top-full mt-1.5 w-64 rounded-xl border border-border bg-card shadow-xl p-1.5 flex flex-col gap-1 z-50 animate-in fade-in zoom-in-95 duration-100"
              onMouseLeave={() => {
                if (!promptPinUser && !isSettingPin) setIsUserDropdownOpen(false);
              }}
            >
              <div className="px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center justify-between">
                <span>
                  {securityStatus?.multiUserStaffEnabled ? 'Active Staff Session' : 'Session & Security'}
                </span>
                <span className="text-[10px] font-mono text-primary font-bold">
                  {securityStatus?.activeMode === 'MULTI_USER_STAFF'
                    ? 'STAFF PIN'
                    : securityStatus?.activeMode === 'APP_LOCK'
                      ? 'APP LOCK'
                      : 'OPEN'}
                </span>
              </div>
              {securityStatus?.multiUserStaffEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setIsUserDropdownOpen(false);
                    lockScreen(false);
                  }}
                  className="mx-1 mb-1 flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-colors cursor-pointer"
                >
                  <span>Switch User / Lock Terminal</span>
                  <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-background/70 border border-border">
                    Ctrl+L
                  </kbd>
                </button>
              )}

              {promptPinUser ? (
                <form onSubmit={handleConfirmPinSwitch} className="p-2 space-y-2">
                  <p className="text-xs font-semibold text-foreground">
                    {promptPinUser.role === 'OWNER'
                      ? `Password or Owner PIN for ${promptPinUser.username}:`
                      : `Enter Password for ${promptPinUser.username}:`}
                  </p>
                  <input
                    type="password"
                    autoFocus
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder={promptPinUser.role === 'OWNER' ? 'Password or PIN' : 'Password'}
                    className="w-full h-8 px-2 text-xs font-mono bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none"
                  />
                  {pinError && <p className="text-[10px] text-destructive">Incorrect credentials!</p>}
                  <div className="flex justify-end gap-1.5 pt-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setPromptPinUser(null)}
                      className="text-xs h-7"
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" className="text-xs h-7">
                      Unlock
                    </Button>
                  </div>
                </form>
              ) : isSettingPin ? (
                !pinOwnerVerified ? (
                  <form onSubmit={handleVerifyOwnerForPin} className="p-2 space-y-2">
                    <p className="text-xs font-semibold text-foreground">
                      Step 1: Verify Master Owner Password First
                    </p>
                    <p className="text-[10px] text-muted-foreground leading-snug">
                      Owner password is required before changing or removing any user PIN.
                    </p>
                    <input
                      type="password"
                      autoFocus
                      value={pinOwnerPassword}
                      onChange={(e) => setPinOwnerPassword(e.target.value)}
                      placeholder="Enter Master Owner Password / PIN"
                      className="w-full h-8 px-2 text-xs font-mono bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none"
                    />
                    {pinSaveError && <p className="text-[10px] text-destructive">{pinSaveError}</p>}
                    <div className="flex justify-end gap-1.5 pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setIsSettingPin(false);
                          setPinOwnerPassword('');
                          setPinSaveError(null);
                        }}
                        className="text-xs h-7"
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" disabled={!pinOwnerPassword.trim()} className="text-xs h-7">
                        Verify Owner
                      </Button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleSavePin} className="p-2 space-y-2">
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      Owner Verified — Set New PIN for {currentUser?.username}:
                    </p>
                    <input
                      type="password"
                      maxLength={8}
                      autoFocus
                      value={newPinInput}
                      onChange={(e) => setNewPinInput(e.target.value)}
                      placeholder="4-6 digit PIN (blank removes)"
                      className="w-full h-8 px-2 text-xs font-mono bg-secondary/50 border border-border rounded-lg text-foreground focus:outline-none"
                    />
                    {pinSaveError && <p className="text-[10px] text-destructive">{pinSaveError}</p>}
                    <div className="flex justify-end gap-1.5 pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setIsSettingPin(false);
                          setPinOwnerVerified(false);
                          setPinOwnerPassword('');
                          setPinSaveError(null);
                        }}
                        className="text-xs h-7"
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm" className="text-xs h-7">
                        Save PIN
                      </Button>
                    </div>
                  </form>
                )
              ) : (
                <>
                  {switchDeniedMsg && (
                    <div className="mx-1 mb-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                      {switchDeniedMsg}
                    </div>
                  )}
                  <div className="max-h-52 overflow-y-auto flex flex-col gap-0.5">
                    {users.map((u) => {
                      const isActive = u.user_id === currentUser?.user_id;
                      const targetHasSecret = Boolean(u.require_password || u.has_pin || u.has_password);
                      const perm = evaluateUserSwitchPermission(actorRole, u.role, targetHasSecret);
                      return (
                        <button
                          key={u.user_id}
                          disabled={!perm.allowed && !isActive}
                          title={!perm.allowed ? perm.reason : undefined}
                          onClick={() => handleSwitchUser(u)}
                          className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors text-left ${
                            isActive
                              ? 'bg-primary/10 text-primary font-medium'
                              : !perm.allowed
                                ? 'opacity-50 cursor-not-allowed text-muted-foreground'
                                : 'hover:bg-secondary text-foreground cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${getRoleDotClass(u.role)}`} />
                            <div className="flex flex-col min-w-0">
                              <span className="font-semibold truncate">{u.username}</span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {normalizeRole(u.role)}
                                {isActive
                                  ? ' • Active'
                                  : !perm.allowed
                                    ? ' • Restricted'
                                    : !perm.needsTargetSecret
                                      ? ' • Direct'
                                      : ' • 🔒 Pass/PIN'}
                              </span>
                            </div>
                          </div>
                          {isActive && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="border-t border-border mt-1 pt-1 flex flex-col gap-0.5">
                    {isOwnerActor && canAccessRoute('sync-manage-users') && (
                      <button
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setCurrentRoute('sync-manage-users');
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-foreground hover:bg-secondary transition-colors cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Manage Accounts &amp; Users</span>
                      </button>
                    )}
                    {isOwnerActor && canAccessRoute('my-company') && (
                      <button
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          setCompanyHubTargetTab('security');
                          setCurrentRoute('my-company');
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-foreground hover:bg-secondary transition-colors cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5 text-blue-500" />
                        <span>Account &amp; Security Settings</span>
                      </button>
                    )}
                    {(securityStatus?.appLockEnabled || securityStatus?.multiUserStaffEnabled) && (
                      <>
                        <button
                          onClick={() => {
                            setIsSettingPin(true);
                            setPinOwnerPassword('');
                            setPinOwnerVerified(false);
                            setPinSaveError(null);
                            setNewPinInput('');
                          }}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-foreground hover:bg-secondary transition-colors"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                          <span>{currentUser?.has_pin ? 'Change / Remove PIN' : 'Set User PIN'}</span>
                        </button>
                        <button
                          onClick={() => {
                            setIsUserDropdownOpen(false);
                            lockScreen(false);
                          }}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-foreground hover:bg-secondary transition-colors"
                        >
                          <Lock className="w-3.5 h-3.5 text-primary" />
                          <span>
                            {securityStatus?.multiUserStaffEnabled ? 'Switch User / Lock (Ctrl+L)' : 'Lock App Now'}
                          </span>
                        </button>
                      </>
                    )}
                    {securityStatus?.activeMode !== 'OFF' && (
                      <button
                        onClick={() => {
                          setIsUserDropdownOpen(false);
                          logout();
                        }}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-rose-600 hover:bg-rose-500/10 transition-colors font-semibold"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        )}

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setIsShortcutsOpen(true)}
          title="Keyboard Shortcuts Reference"
          className="h-9 w-9 p-0 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white hover:text-white text-[12.5px] font-semibold shrink-0 transition-colors"
        >
          <Keyboard className="w-4 h-4" />
        </Button>

        {appSettings.app_show_theme_button_topbar === '1' && (
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="h-9 w-9 p-0 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white hover:text-white text-[12.5px] font-semibold shrink-0 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-white" />}
          </Button>
        )}

        {aiChatConfig.enabled && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsAiDrawerOpen(true)}
            title="AI Business Assistant (Read-Only MCP)"
            className="h-9 px-2.5 gap-1.5 rounded-lg border border-indigo-300/40 bg-indigo-500/25 hover:bg-indigo-500/35 text-white hover:text-white text-[12px] font-semibold shrink-0 transition-colors"
          >
            <Bot className="w-4 h-4 text-indigo-100" />
            <span className="hidden xl:inline">AI Assistant</span>
          </Button>
        )}

        {canAccessRoute('settings') && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setCurrentRoute('settings')}
            title="Settings"
            className="h-9 w-9 p-0 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white hover:text-white text-[12.5px] font-semibold shrink-0 transition-colors"
          >
            <Settings className="w-4 h-4" />
          </Button>
        )}

        {/* Google Account Status Pill & Dropdown Popover (far right) */}
        <div className="relative shrink-0" ref={googlePopoverRef}>
          <button
            type="button"
            onClick={() => {
              const nextOpen = !isGooglePopoverOpen;
              setIsGooglePopoverOpen(nextOpen);
              setIsSyncPopoverOpen(false);
              setIsWaPopoverOpen(false);
              setIsUserDropdownOpen(false);
              if (nextOpen) {
                setGoogleFeedback(null);
                void refreshGoogleStatus();
              }
            }}
            title={
              googleConnected && googleUser
                ? `${googleUser.name ? `${googleUser.name} · ` : ''}${googleUser.email || 'Google Connected'} (Click for Drive Backup & Gmail Controls)`
                : 'Connect Google Account for Drive Backup & Gmail Invoices'
            }
            aria-label={
              googleConnected && googleUser
                ? `Google account: ${googleUser.name || googleUser.email}`
                : 'Sign in with Google'
            }
            className={`relative inline-flex items-center justify-center h-9 w-9 rounded-full border transition-all cursor-pointer shrink-0 ${
              googleConnected
                ? 'border-emerald-400/60 bg-emerald-500/15 hover:bg-emerald-500/25 shadow-xs'
                : 'border-white/25 bg-white/10 hover:bg-white/20'
            }`}
          >
            {googleConnected && googleUser ? (
              googleUser.picture && !googleAvatarError ? (
                <img
                  src={googleUser.picture}
                  alt={googleUser.name || googleUser.email || 'Google'}
                  onError={() => setGoogleAvatarError(true)}
                  className="w-full h-full rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="w-full h-full rounded-full bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center justify-center">
                  {(googleUser.name || googleUser.email || 'G').trim().charAt(0).toUpperCase()}
                </span>
              )
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.225 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.045 21.18 7.21 24 12 24Z" />
                <path fill="#FBBC05" d="M5.03 14.04A7.18 7.18 0 0 1 4.65 12c0-.71.13-1.4.38-2.04V6.82H1.03A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.03 5.18l4-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.045 2.82 1.03 6.82l4 3.14C6.01 6.94 8.76 4.75 12 4.75Z" />
              </svg>
            )}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#050816] ${
                googleConnected && googleUser ? 'bg-[#10b981]' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
          </button>

          {isGooglePopoverOpen && (
            <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-border bg-card text-foreground shadow-2xl p-3.5 z-50 space-y-3 animate-in fade-in zoom-in-95 duration-100">
              {!googleConnected || !googleUser ? (
                <>
                  <div className="border-b border-border pb-2.5 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                      <span className="text-xs font-extrabold tracking-wide text-foreground">
                        Google Cloud &amp; Gmail Integration
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Encrypted Drive Backups • 1-Click PDF Invoice Emails • OTP Recovery
                    </p>
                  </div>

                  {googleFeedback && (
                    <div
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-medium border ${
                        googleFeedback.type === 'success'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {googleFeedback.text}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={googleBusy === 'connect'}
                    onClick={() => void handleHeaderGoogleConnect()}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm disabled:opacity-60 cursor-pointer transition-colors"
                  >
                    {googleBusy === 'connect' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Connecting...</span>
                      </>
                    ) : (
                      <>
                        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 bg-white rounded-full p-0.5 shrink-0" aria-hidden="true">
                          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                          <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.225 1.18-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.045 21.18 7.21 24 12 24Z" />
                          <path fill="#FBBC05" d="M5.03 14.04A7.18 7.18 0 0 1 4.65 12c0-.71.13-1.4.38-2.04V6.82H1.03A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.03 5.18l4-3.14Z" />
                          <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.045 2.82 1.03 6.82l4 3.14C6.01 6.94 8.76 4.75 12 4.75Z" />
                        </svg>
                        <span>Sign in with Google</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsGooglePopoverOpen(false);
                      openCompanySwitcher();
                    }}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-secondary hover:bg-secondary/80 text-foreground transition-colors cursor-pointer"
                  >
                    <Cloud className="w-3 h-3 text-blue-500" />
                    <span>Switch / Manage Companies &amp; Cloud Sync</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openCloudAccountsRoute(true)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold text-muted-foreground hover:text-foreground hover:bg-secondary/70 transition-colors cursor-pointer"
                  >
                    <Key className="w-3 h-3" />
                    <span>Configure Custom Client ID</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2.5 border-b border-border pb-2.5">
                    {googleUser.picture && !googleAvatarError ? (
                      <img
                        src={googleUser.picture}
                        alt={googleUser.name || googleUser.email || 'Google Avatar'}
                        onError={() => setGoogleAvatarError(true)}
                        className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-emerald-600/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-extrabold text-sm flex items-center justify-center shrink-0">
                        {(googleUser.name || googleUser.email || 'G').trim().charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-foreground truncate">
                        {googleUser.name || 'Google Account'}
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">
                        {googleUser.email}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          <Check className="w-2.5 h-2.5" />
                          Drive Backup
                        </span>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-500/10 border border-brand-500/30 text-[10px] font-semibold text-brand-600 dark:text-blue-400">
                          <Mail className="w-2.5 h-2.5" />
                          Gmail Send
                        </span>
                      </div>
                    </div>
                  </div>

                  {googleFeedback && (
                    <div
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 ${
                        googleFeedback.type === 'success'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {googleFeedback.type === 'success' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">{googleFeedback.text}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled={googleBusy !== null}
                      onClick={() => void handleHeaderGoogleBackupNow()}
                      className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-60 cursor-pointer transition-colors"
                    >
                      {googleBusy === 'backup' ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Uploading Encrypted Backup...</span>
                        </>
                      ) : (
                        <>
                          <CloudUpload className="w-3.5 h-3.5" />
                          <span>Backup Now to Google Drive</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsGooglePopoverOpen(false);
                        openCompanySwitcher();
                      }}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-blue-500/10 hover:bg-blue-500/15 border border-brand-500/25 text-blue-700 dark:text-blue-300 transition-colors cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span>Switch / Manage Companies &amp; Cloud Sync</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openCloudAccountsRoute(false)}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-primary" />
                      <span>Manage Cloud &amp; Security Settings</span>
                    </button>
                  </div>

                  <div className="border-t border-border pt-2">
                    <button
                      type="button"
                      disabled={googleBusy !== null}
                      onClick={() => void handleHeaderGoogleSignOut()}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-50 cursor-pointer transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out / Disconnect Google</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
      {aiChatConfig.enabled && (
        <McpChatbotDrawer
          isOpen={isAiDrawerOpen}
          onClose={() => setIsAiDrawerOpen(false)}
          provider={aiChatConfig.provider}
          model={aiChatConfig.model}
        />
      )}
    </header>
  );
};
