import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Cloud,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCheck,
  Users,
  Wifi,
} from 'lucide-react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { CentralSecuritySummary, User } from '../../types/user';
import { SyncMode, SyncStatusSnapshot } from '../../types/sync';
import { useAuthStore } from '../../store/auth.store';
import { useUIStore } from '../../store/ui.store';
import { evaluateUserSwitchPermission, normalizeRole, ROLE_METADATA_MAP } from '../../utils/role-permissions';
import { MultiUserLockedBanner } from '../../components/common/MultiUserLockedBanner';
import { SecuritySetupWizardModal } from '../settings/SecuritySetupWizardModal';

interface AccountSecurityTabProps {
  currentUser: User | null;
  users: User[];
  isOwner: boolean;
  googleStatus: any;
  googleBusy: boolean;
  syncStatus: SyncStatusSnapshot | null;
  syncBusy: boolean;
  onGoogleConnectOrSwitch: (switchFirst?: boolean) => Promise<void>;
  onGoogleBackupNow: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onChangeSyncMode: (mode: SyncMode) => Promise<void>;
  onRefreshState: () => Promise<void>;
  onSwitchOperator: (user: User) => Promise<void>;
  onOpenAddStaff: () => void;
  onEditStaffUser: (user: User) => void;
  onOpenCredModal: () => void;
  onUpdateCurrentUser: (user: User) => void;
  onUpdateUserPin: (userId: number, pin: string | null, ownerPassword?: string) => Promise<boolean>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const ROLE_DOT_COLOR: Record<string, string> = {
  OWNER: 'bg-red-500',
  MANAGER: 'bg-blue-500',
  ACCOUNTANT: 'bg-emerald-500',
  COUNTER_BILLER: 'bg-amber-400',
};

const CRED_LABEL: Record<string, string> = {
  PIN_4: '4-Digit PIN',
  PIN_6: '6-Digit PIN',
  PASSWORD: 'Password',
  NONE: 'Quick Tap',
};

export const AccountSecurityTab: React.FC<AccountSecurityTabProps> = ({
  currentUser,
  users,
  isOwner,
  googleStatus,
  googleBusy,
  syncStatus,
  syncBusy,
  onGoogleConnectOrSwitch,
  onGoogleBackupNow,
  onGoogleSignOut,
  onChangeSyncMode,
  onRefreshState,
  onSwitchOperator,
  onOpenAddStaff,
  onEditStaffUser,
  onOpenCredModal: _onOpenCredModal,
  onUpdateCurrentUser: _onUpdateCurrentUser,
  onUpdateUserPin: _onUpdateUserPin,
  onNotify,
}) => {
  const { setCurrentRoute, setSettingsTargetTab } = useUIStore();
  const { securityStatus, lockMode, refreshSecurityStatus } = useAuthStore();
  const [summary, setSummary] = useState<CentralSecuritySummary | null>(null);
  const [googleAvatarFailed, setGoogleAvatarFailed] = useState(false);
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const isMultiUserEnabled = Boolean(securityStatus?.multiUserStaffEnabled);
  const isMultiUserLocked = !isMultiUserEnabled;
  const lockedBtnClass = 'opacity-50 pointer-events-none select-none cursor-not-allowed';

  useEffect(() => {
    setGoogleAvatarFailed(false);
  }, [googleStatus?.user?.picture]);

  // Custom SMTP collapsible fallback
  const [showSmtpPanel, setShowSmtpPanel] = useState(false);
  const [smtpForm, setSmtpForm] = useState({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    user: '',
    pass: '',
    fromName: 'BGS Billing Security',
  });

  const [secBusy, setSecBusy] = useState(false);
  const [secMessage, setSecMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadCentralSummary = useCallback(async () => {
    try {
      const [sRes, smtpRes] = await Promise.all([
        window.api?.getCentralSecuritySummary?.(currentUser?.user_id),
        window.api?.getSmtpConfig?.(),
      ]);
      if (sRes?.success && sRes.summary) {
        setSummary(sRes.summary);
      }
      if (smtpRes?.configured) {
        setSmtpForm((prev) => ({
          ...prev,
          host: smtpRes.host || prev.host,
          port: smtpRes.port || prev.port,
          secure: Boolean(smtpRes.secure),
          user: smtpRes.user || '',
          fromName: smtpRes.fromName || prev.fromName,
        }));
      }
    } catch (err) {
      console.error('[AccountSecurityTab] load summary error:', err);
    }
  }, [currentUser?.user_id]);

  useEffect(() => {
    void loadCentralSummary();
  }, [loadCentralSummary]);

  const handleToggleGoogleService = async (
    key: 'googleGmailEnabled' | 'googleDriveEnabled' | 'googleOtpEnabled',
    nextVal: boolean
  ) => {
    setSecBusy(true);
    try {
      const res = await window.api?.saveGoogleServiceToggles?.({ [key]: nextVal });
      if (res?.success && res.summary) {
        setSummary(res.summary);
        onNotify('Google Workspace capability setting saved!');
      }
    } finally {
      setSecBusy(false);
    }
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!smtpForm.host.trim() || !smtpForm.user.trim()) {
      onNotify('Enter SMTP host and email username.', true);
      return;
    }
    setSecBusy(true);
    try {
      const res = await window.api?.setSmtpConfig?.({
        host: smtpForm.host.trim(),
        port: Number(smtpForm.port) || 465,
        secure: smtpForm.secure,
        user: smtpForm.user.trim(),
        pass: smtpForm.pass,
        fromName: smtpForm.fromName.trim() || 'BGS Billing Security',
      });
      if (res?.success) {
        onNotify('Custom SMTP email relay saved cleanly!');
        setShowSmtpPanel(false);
        await loadCentralSummary();
        await onRefreshState();
      } else {
        onNotify(res?.error || 'Could not save SMTP config', true);
      }
    } finally {
      setSecBusy(false);
    }
  };

  const activeSecurityMode = securityStatus?.activeMode || lockMode || 'OFF';
  const idleMins = Number(securityStatus?.appLockIdleMins || 0);
  const modeLabel =
    activeSecurityMode === 'APP_LOCK'
      ? 'APP LOCK ON'
      : activeSecurityMode === 'MULTI_USER_STAFF'
        ? 'MULTI-USER STAFF PIN'
        : 'LOCKS OFF (OPEN)';
  const modeDescription =
    activeSecurityMode === 'APP_LOCK'
      ? 'Mode A: Device-only PIN lock is active on this PC (OS Credential Vault).'
      : activeSecurityMode === 'MULTI_USER_STAFF'
        ? 'Mode B: Multi-User Staff PIN & role permissions are enforced.'
        : 'Open workspace mode — startup opens directly without a lock screen.';

  return (
    <div className="space-y-6">
      {secMessage && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            secMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {secMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 shrink-0" />
          )}
          <span>{secMessage.text}</span>
          <button
            type="button"
            onClick={() => setSecMessage(null)}
            className="ml-auto text-[11px] opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* TOP 2-COLUMN GRID: CENTRAL GOOGLE WORKSPACE + UNIFIED SECURITY & ACCESS SUMMARY */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. UNIFIED GOOGLE WORKSPACE & SMTP EMAIL TRANSPORT */}
        <Card className="p-5 rounded-xl bg-card border-border shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0">
                <Cloud className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-foreground">
                  Central Google Account &amp; Cloud Services
                </h3>
                <p className="text-[12px] text-muted-foreground">
                  Independent workspace OAuth for Gmail, Drive Backup &amp; Cloud Sync
                </p>
              </div>
            </div>
            <span
              className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase ${
                googleStatus?.isConnected
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              {googleStatus?.isConnected ? 'Google Connected' : 'Not Connected'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-secondary/30 border border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {googleStatus?.user?.picture && !googleAvatarFailed ? (
                <img
                  src={googleStatus.user.picture}
                  alt={googleStatus?.user?.name || 'Google Profile'}
                  referrerPolicy="no-referrer"
                  onError={() => setGoogleAvatarFailed(true)}
                  className="w-9 h-9 rounded-full border border-border object-cover shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                  {googleStatus?.user?.email?.[0]?.toUpperCase() || 'G'}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground truncate">
                  {googleStatus?.isConnected
                    ? googleStatus?.user?.name || googleStatus?.user?.email
                    : 'No Central Google Account Linked'}
                </div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {googleStatus?.isConnected
                    ? googleStatus?.user?.email
                    : 'Sign in once to unlock Drive Snapshots, Gmail Invoices & Recovery'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={googleBusy}
                onClick={() => void onGoogleConnectOrSwitch(Boolean(googleStatus?.isConnected))}
                className="text-xs h-8"
              >
                {googleBusy
                  ? 'Wait...'
                  : googleStatus?.isConnected
                    ? 'Switch Google'
                    : 'Connect Google'}
              </Button>
              {googleStatus?.isConnected && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    disabled={googleBusy}
                    onClick={() => void onGoogleBackupNow()}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-xs h-8 gap-1"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Drive Backup</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={googleBusy}
                    onClick={() => void onGoogleSignOut()}
                    className="text-xs h-8 text-rose-600 border-rose-500/30"
                  >
                    Sign Out
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Independent Google Service Toggles */}
          <div className="space-y-2 text-xs">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              Workspace Capability Toggles
            </div>
            {(
              [
                [
                  'googleGmailEnabled',
                  'Gmail Dispatch',
                  'Send invoice PDFs, payment reminders & customer statements via Gmail API',
                  summary?.googleGmailEnabled ?? true,
                ],
                [
                  'googleDriveEnabled',
                  'Google Drive Cloud Backup & Online Store Catalog',
                  'Encrypted SQLite snapshots + instant static store catalog JSON hosting',
                  summary?.googleDriveEnabled ?? true,
                ],
                [
                  'googleOtpEnabled',
                  'Email Notifications via Gmail API',
                  'Use Gmail API to deliver security & account verification emails (falls back to SMTP if OFF)',
                  summary?.googleOtpEnabled ?? true,
                ],
              ] as const
            ).map(([key, title, desc, checked]) => (
              <label
                key={key}
                className="flex items-start justify-between gap-3 p-2.5 rounded-xl border border-border bg-secondary/15 cursor-pointer hover:bg-secondary/30"
              >
                <div>
                  <div className="font-semibold text-foreground">{title}</div>
                  <div className="text-[10px] text-muted-foreground">{desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={secBusy}
                  onChange={(e) => void handleToggleGoogleService(key, e.target.checked)}
                  className="mt-0.5 rounded accent-blue-600 w-4 h-4 shrink-0"
                />
              </label>
            ))}
          </div>

          {/* Optional Custom SMTP Collapsible */}
          <div className="pt-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => setShowSmtpPanel((p) => !p)}
              className="text-xs font-semibold text-primary hover:underline flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>
                {showSmtpPanel ? 'Hide Custom SMTP Fallback' : 'Configure Custom SMTP Fallback'} (
                {summary?.smtpConfigured ? `Configured: ${summary.smtpUser}` : 'Optional'})
              </span>
            </button>

            {showSmtpPanel && (
              <form
                onSubmit={handleSaveSmtp}
                className="mt-3 p-3 rounded-xl bg-secondary/30 border border-border grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
              >
                <input
                  type="text"
                  placeholder="SMTP Host (smtp.gmail.com)"
                  value={smtpForm.host}
                  onChange={(e) => setSmtpForm({ ...smtpForm, host: e.target.value })}
                  className="bg-background border border-border rounded-lg p-2"
                />
                <input
                  type="number"
                  placeholder="Port (465 or 587)"
                  value={smtpForm.port}
                  onChange={(e) => setSmtpForm({ ...smtpForm, port: Number(e.target.value) })}
                  className="bg-background border border-border rounded-lg p-2"
                />
                <input
                  type="email"
                  placeholder="SMTP Username / Email"
                  value={smtpForm.user}
                  onChange={(e) => setSmtpForm({ ...smtpForm, user: e.target.value })}
                  className="bg-background border border-border rounded-lg p-2"
                />
                <input
                  type="password"
                  placeholder="App Password"
                  value={smtpForm.pass}
                  onChange={(e) => setSmtpForm({ ...smtpForm, pass: e.target.value })}
                  className="bg-background border border-border rounded-lg p-2"
                />
                <div className="sm:col-span-2 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={smtpForm.secure}
                      onChange={(e) => setSmtpForm({ ...smtpForm, secure: e.target.checked })}
                      className="rounded accent-blue-600"
                    />
                    <span>Use TLS / SSL (Port 465)</span>
                  </label>
                  <Button type="submit" size="sm" disabled={secBusy} className="text-xs h-8">
                    Save SMTP Relay
                  </Button>
                </div>
              </form>
            )}
          </div>
        </Card>

        {/* 2. UNIFIED SECURITY & ACCESS SUMMARY (SOURCE OF TRUTH: Settings -> SECURITY & ACCESS) */}
        <Card className="p-5 rounded-xl bg-card border-border shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-[15px] font-semibold text-foreground">
                    App Lock, Staff PIN &amp; Recovery Status
                  </h3>
                  <p className="text-[12px] text-muted-foreground">
                    Unified lock modes, TOTP Authenticator &amp; 4-Layer recovery live in Security &amp; Access
                  </p>
                </div>
              </div>
              <span
                className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase ${
                  activeSecurityMode === 'OFF'
                    ? 'bg-muted text-muted-foreground'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {modeLabel}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-secondary/25 border border-border space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-primary" />
                  <span>Active Protection Mode</span>
                </span>
                <span className="font-mono text-[11px] font-bold text-foreground">
                  {activeSecurityMode}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">{modeDescription}</p>
              {activeSecurityMode !== 'OFF' && (
                <div className="text-[11px] font-mono text-primary">
                  Auto-Lock Idle Timeout:{' '}
                  {idleMins > 0 ? `${idleMins} minutes` : 'Startup / Manual Lock Only'}
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <KeyRound className="w-3 h-3" />
                <span>4-Layer Offline Recovery &amp; Verification Status</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  ['Authenticator TOTP', Boolean(securityStatus?.hasTotpConfigured)],
                  ['Security Questions (3)', Boolean(securityStatus?.hasSecurityQuestions)],
                  ['Recovery Key File (.bgskey)', Boolean(securityStatus?.hasRecoveryKeyFile)],
                  ['Google Identity Linked', Boolean(securityStatus?.googleConnected ?? googleStatus?.isConnected)],
                ].map(([label, ready]) => (
                  <div
                    key={String(label)}
                    className="p-2.5 rounded-xl border border-border bg-secondary/15 flex items-center justify-between gap-2"
                  >
                    <span className="text-[11px] font-medium text-foreground truncate">{label}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                        ready
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {ready ? 'READY' : 'NOT SET'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-muted-foreground">
              Manage App Lock, Staff PIN mode, inactivity lock &amp; cost masking in one place.
            </span>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setSettingsTargetTab('security-access');
                setCurrentRoute('settings');
              }}
              className="gap-1.5 text-xs font-bold shrink-0"
            >
              <span>Open Security &amp; Access Settings</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </Card>
      </div>

      {/* MIDDLE CARD: MULTI-PC LIVE SYNC */}
      <Card className="p-5 rounded-xl bg-card border-border shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-purple-500/10 text-purple-600 flex items-center justify-center shrink-0">
              <Wifi className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-semibold text-foreground">Multi-PC Live Sync</h3>
              <p className="text-[12px] text-muted-foreground">
                Pending Sync Queue: {(syncStatus?.pendingLanCount || 0) + (syncStatus?.pendingDriveCount || 0)} ops • Mode:{' '}
                {syncStatus?.config?.syncMode || 'OFFLINE'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCurrentRoute('sync-multi-pc')}
              className="h-8 px-3 rounded-lg text-xs font-semibold"
            >
              Sync Center →
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={syncBusy}
              onClick={async () => {
                const res = await window.api?.syncNow?.();
                if (res?.success) onNotify('Live Multi-PC Sync triggered cleanly!');
                await onRefreshState();
              }}
              className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
              <span>Sync Now</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {(
            [
              ['OFFLINE', 'Standalone Offline', Lock],
              ['LAN_ONLY', 'LAN Sync', Server],
              ['DRIVE_DELTA', 'Drive Delta', Cloud],
              ['HYBRID', 'Hybrid Mesh', Wifi],
            ] as const
          ).map(([mode, label, Icon]) => {
            const active = (syncStatus?.config?.syncMode || 'OFFLINE') === mode;
            return (
              <button
                key={mode}
                type="button"
                disabled={syncBusy}
                onClick={() => void onChangeSyncMode(mode)}
                className={`p-2.5 rounded-xl border text-left transition-colors ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-xs font-bold'
                    : 'bg-secondary/30 text-foreground border-border hover:bg-secondary/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 mb-1" />
                <div className="text-[11px] leading-tight">{label}</div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* BOTTOM CARD: UNIFORM CLEAN STAFF USERS & RBAC DIRECTORY */}
      <Card className="p-5 rounded-xl bg-card border-border shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-slate-500/10 text-foreground flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-semibold text-foreground">
                Authorized Staff &amp; Role Access ({users.length})
              </h3>
              <p className="text-[12px] text-muted-foreground">
                Uniform directory for 1-click counter operator switching and credential edits
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCurrentRoute('sync-manage-users')}
              className="text-xs h-8 font-semibold"
            >
              Manage All Users →
            </Button>
            {isOwner && (
              <Button
                type="button"
                size="sm"
                disabled={isMultiUserLocked}
                onClick={() => {
                  if (isMultiUserLocked) return;
                  onOpenAddStaff();
                }}
                className={`text-xs h-8 gap-1 bg-primary hover:bg-primary/90 text-white font-bold ${
                  isMultiUserLocked ? lockedBtnClass : ''
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Staff</span>
              </Button>
            )}
          </div>
        </div>

        {isMultiUserLocked && (
          <MultiUserLockedBanner onOpenSetupWizard={() => setSetupWizardOpen(true)} />
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {users.map((u) => {
            const isCurrent = u.user_id === currentUser?.user_id;
            const normRole = normalizeRole(u.role);
            const meta = ROLE_METADATA_MAP[normRole];
            const dotColor = ROLE_DOT_COLOR[normRole] || 'bg-slate-400';
            const credLabel = CRED_LABEL[u.credential_type || 'PASSWORD'] || 'Password';

            return (
              <div
                key={u.user_id}
                className="p-3.5 rounded-xl bg-card border border-border hover:border-primary/40 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                      <span className="text-xs font-bold text-foreground truncate">
                        {u.username}
                      </span>
                      {isCurrent && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-primary/15 text-primary font-bold">
                          ACTIVE
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-1 truncate">
                      {u.email || u.counter_terminal_name || 'Local Terminal User'}
                    </div>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-foreground font-semibold shrink-0">
                    {meta?.label || normRole}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                  <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                    <span className="px-1.5 py-0.5 rounded bg-secondary/60 text-foreground font-medium">
                      {credLabel}
                    </span>
                    {u.two_factor_enabled && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold">
                        2FA
                      </span>
                    )}
                    {!u.is_active && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 font-semibold">
                        Inactive
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {isOwner && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isMultiUserLocked && u.role !== 'OWNER'}
                        onClick={() => {
                          if (isMultiUserLocked && u.role !== 'OWNER') return;
                          onEditStaffUser(u);
                        }}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold ${
                          isMultiUserLocked && u.role !== 'OWNER' ? lockedBtnClass : ''
                        }`}
                      >
                        Edit Credentials
                      </Button>
                    )}
                    {!isCurrent && u.is_active === 1 && (() => {
                      const actorRole = normalizeRole(currentUser?.role);
                      const targetHasSecret = Boolean(u.require_password || u.has_pin || u.has_password);
                      const perm = evaluateUserSwitchPermission(actorRole, u.role, targetHasSecret);
                      const switchDisabled = isMultiUserLocked || !perm.allowed;
                      return (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={switchDisabled}
                          title={
                            isMultiUserLocked
                              ? 'Enable Multi-User Staff PIN to switch operators'
                              : !perm.allowed
                                ? perm.reason
                                : perm.needsTargetSecret
                                  ? 'Password/PIN required'
                                  : 'Direct 1-Click Switch'
                          }
                          onClick={() => {
                            if (switchDisabled) return;
                            void onSwitchOperator(u);
                          }}
                          className={`h-8 px-3 rounded-lg text-xs font-semibold gap-1 ${
                            switchDisabled ? lockedBtnClass : 'text-primary border-primary/30'
                          }`}
                        >
                          <UserCheck className="w-3 h-3" />
                          <span>{!perm.allowed ? 'Restricted' : perm.needsTargetSecret ? 'Switch 🔒' : 'Switch'}</span>
                        </Button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <SecuritySetupWizardModal
        isOpen={setupWizardOpen}
        mode="MULTI_USER_STAFF"
        onClose={() => setSetupWizardOpen(false)}
        onActivated={async () => {
          setSetupWizardOpen(false);
          onNotify('Multi-User Staff PIN enabled cleanly with 4-Layer Recovery!');
          await refreshSecurityStatus();
          await onRefreshState();
        }}
      />
    </div>
  );
};
