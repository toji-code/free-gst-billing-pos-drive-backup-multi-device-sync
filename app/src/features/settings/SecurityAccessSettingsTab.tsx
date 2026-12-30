import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Users,
  CheckCircle2,
  Smartphone,
  Globe,
  HelpCircle,
  FileKey2,
  ShieldAlert,
  ArrowUpRight,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Clock,
  EyeOff,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { SecurityStatusSnapshot } from '../../types/user';
import { useAuthStore } from '../../store/auth.store';
import { useUIStore } from '../../store/ui.store';
import { useAppSettingsStore } from '../../store/settings.store';
import { normalizeRole, ROLE_SWITCH_RULES_SUMMARY } from '../../utils/role-permissions';
import { SettingToggleRow } from './SettingsCoreTabs';
import {
  SETTINGS_ACTION_BTN_CLASS,
  SETTINGS_SELECT_CLASS,
  SettingsSectionCard,
} from './SettingsPrimitives';
import { SecuritySetupWizardModal } from './SecuritySetupWizardModal';
import { PinRecoveryPanel } from '../auth/PinRecoveryPanel';
import { ModernSelect } from '../../components/common/ModernSelect';

export const SecurityAccessSettingsTab: React.FC<{ highlightKey?: string | null }> = ({
  highlightKey,
}) => {
  const { refreshSecurityStatus, checkAuthStatus, users, currentUser, loadUsers } = useAuthStore();
  const { setCurrentRoute } = useUIStore();
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const [status, setStatus] = useState<SecurityStatusSnapshot | null>(null);
  const [wizardMode, setWizardMode] = useState<'APP_LOCK' | 'MULTI_USER_STAFF' | null>(null);
  const [disableModalMode, setDisableModalMode] = useState<'APP_LOCK' | 'MULTI_USER_STAFF' | null>(null);
  const [disablePin, setDisablePin] = useState('');
  const [disableError, setDisableError] = useState<string | null>(null);
  const [showDisableRecovery, setShowDisableRecovery] = useState(false);
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgePin, setPurgePin] = useState('');
  const [purgeError, setPurgeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [freezeOwnerPin, setFreezeOwnerPin] = useState('');
  const [showFreezePinPrompt, setShowFreezePinPrompt] = useState(false);

  const isOwner = normalizeRole(currentUser?.role) === 'OWNER';
  const isPrimaryHost = status?.isPrimaryHost !== false;

  const loadStatus = async () => {
    const snap = await refreshSecurityStatus();
    if (snap) setStatus(snap);
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const roleCounts = useMemo(() => {
    const counts = { OWNER: 0, MANAGER: 0, ACCOUNTANT: 0, COUNTER_BILLER: 0 };
    for (const u of users) {
      const r = normalizeRole(u.role);
      if (r in counts) (counts as any)[r]++;
    }
    return counts;
  }, [users]);

  const handleToggleMode = (target: 'APP_LOCK' | 'MULTI_USER_STAFF') => {
    setFeedback(null);
    if (!status) return;
    const isAlreadyActive = status.activeMode === target;
    if (isAlreadyActive) {
      setDisablePin('');
      setDisableError(null);
      setShowDisableRecovery(false);
      setDisableModalMode(target);
      return;
    }

    setWizardMode(target);
  };

  const handleConfirmDisableWithPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisableError(null);
    const clean = disablePin.trim();
    if (!clean) {
      setDisableError('Enter your current PIN to disable security.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.api.disableAllLocks(clean);
      if (res.success && res.status) {
        setStatus(res.status);
        setDisableModalMode(null);
        setDisablePin('');
        await refreshSecurityStatus();
        await checkAuthStatus();
        setFeedback('Security lock verified and turned OFF — app opens directly into dashboard on startup.');
      } else {
        setDisableError(res.error || 'Incorrect PIN. Please try again or use 4-Layer Recovery.');
        setDisablePin('');
      }
    } finally {
      setBusy(false);
    }
  };

  const activeMode = status?.activeMode || 'OFF';
  const anyLockEnabled = activeMode === 'APP_LOCK' || activeMode === 'MULTI_USER_STAFF';
  const showStaffMatrix = activeMode === 'MULTI_USER_STAFF';

  const handleConfirmPurgeStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setPurgeError(null);
    setBusy(true);
    try {
      const res = await window.api.purgeAllStaff(purgePin.trim() || undefined);
      if (res.success) {
        setPurgeModalOpen(false);
        setPurgePin('');
        await loadUsers();
        await refreshSecurityStatus();
        setFeedback(`Purged ${res.purgedCount ?? 0} non-owner staff profile(s) permanently.`);
      } else {
        setPurgeError(res.error || 'Failed to purge staff profiles.');
      }
    } catch (err: any) {
      setPurgeError(err?.message || 'Failed to purge staff profiles.');
    } finally {
      setBusy(false);
    }
  };

  const isCostMasked = getBool('hide_cost_for_counter_staff', true);

  const handleCostMaskToggle = async (enabled: boolean) => {
    await setSetting('hide_cost_for_counter_staff', enabled);
  };

  return (
    <div className="space-y-5">
      {/* 1. Primary Security Mode Card (Mode A / Mode B + 4-Layer Recovery) */}
      <SettingsSectionCard
        icon={<ShieldCheck className="w-4 h-4" />}
        title="Security & Access Control (Zero-Friction by Default)"
        description="Both locks are OFF by default so offline accounting launches immediately. Mode A (Device App Lock) and Mode B (Multi-User Staff PIN) are mutually exclusive—enabling either requires completing the 3-Step Offline Recovery Setup."
        headerRight={
          <Badge
            variant={activeMode === 'OFF' ? 'secondary' : 'success'}
            className="text-[11px] font-mono"
          >
            {activeMode === 'APP_LOCK'
              ? 'MODE A: DEVICE APP LOCK ON'
              : activeMode === 'MULTI_USER_STAFF'
                ? 'MODE B: MULTI-USER STAFF PIN ON'
                : 'OPEN WORKSPACE (LOCKS OFF)'}
          </Badge>
        }
      >
        {feedback && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {feedback}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Mode A: App Lock */}
          <div
            className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-4 ${
              activeMode === 'APP_LOCK'
                ? 'border-primary bg-primary/5 shadow-sm'
                : 'border-border bg-secondary/25'
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[14px] font-semibold text-foreground flex items-center gap-2">
                  <Lock className="w-4 h-4 text-primary" />
                  App Lock (Device-Only PIN)
                </h4>
                <Badge variant={activeMode === 'APP_LOCK' ? 'success' : 'outline'}>
                  {activeMode === 'APP_LOCK' ? 'ON' : 'OFF'}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Locks BGS Billing on <strong>this PC only</strong> (encrypted in OS Credential Vault). Ideal for solo owners on shared computers. Never forces a lock onto other synced LAN/Drive terminals.
              </p>
              {activeMode === 'APP_LOCK' && (
                <p className="text-[11px] font-mono text-primary">
                  Active Auto-Lock:{' '}
                  {Number(getVal('app_inactivity_lock_mins', String(status?.appLockIdleMins || 0))) > 0
                    ? `${getVal('app_inactivity_lock_mins', String(status?.appLockIdleMins || 0))} minutes`
                    : 'Startup / Manual Lock'}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                variant={activeMode === 'APP_LOCK' ? 'danger' : 'primary'}
                onClick={() => void handleToggleMode('APP_LOCK')}
                className={SETTINGS_ACTION_BTN_CLASS}
              >
                {activeMode === 'APP_LOCK' ? 'Disable App Lock' : 'Enable App Lock (3-Step Setup)'}
              </Button>
              {activeMode === 'APP_LOCK' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setWizardMode('APP_LOCK')}
                  className={SETTINGS_ACTION_BTN_CLASS}
                >
                  Re-Enroll PIN / TOTP
                </Button>
              )}
            </div>
          </div>

          {/* Mode B: Multi-User Staff PIN */}
          <div
            className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-4 ${
              activeMode === 'MULTI_USER_STAFF'
                ? 'border-primary bg-primary/5 shadow-sm'
                : 'border-border bg-secondary/25'
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[14px] font-semibold text-foreground flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-500" />
                  Multi-User Staff PIN (Company-Wide)
                </h4>
                <Badge variant={activeMode === 'MULTI_USER_STAFF' ? 'success' : 'outline'}>
                  {activeMode === 'MULTI_USER_STAFF' ? 'ON' : 'OFF'}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Enables PIN-protected role accounts (Owner / Manager / Accountant / Counter Biller) stored inside the company database and synced across LAN &amp; Drive terminals. Enables top-bar <strong>Lock App (Ctrl+L)</strong> &amp; Switch User.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                variant={activeMode === 'MULTI_USER_STAFF' ? 'danger' : 'primary'}
                onClick={() => void handleToggleMode('MULTI_USER_STAFF')}
                className={SETTINGS_ACTION_BTN_CLASS}
              >
                {activeMode === 'MULTI_USER_STAFF'
                  ? 'Disable Staff PIN Mode'
                  : 'Enable Staff PIN Mode (3-Step Setup)'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCurrentRoute('sync-manage-users')}
                className={`${SETTINGS_ACTION_BTN_CLASS} gap-1`}
              >
                Manage Staff Profiles
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Cross-PC Global Company Lockdown (Synced Policy v${status?.policyVersion || 1}) */}
        {isOwner && (
          <div
            className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              status?.policyLockMode === 'GLOBAL_FREEZE'
                ? 'border-rose-500/50 bg-rose-500/10'
                : 'border-border bg-secondary/20'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                <h4 className="text-[13px] font-bold text-foreground">
                  Cross-PC Global Company Lockdown (Policy v{status?.policyVersion || 1})
                </h4>
                {!isPrimaryHost && (
                  <Badge variant="outline" className="text-[10px]">Primary Host Controls Global Lock</Badge>
                )}
                {status?.policyLockMode === 'GLOBAL_FREEZE' && (
                  <Badge variant="destructive" className="text-[10px]">FROZEN ACROSS ALL PCs</Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {isPrimaryHost ? (
                  <>
                    Instantly locks every connected LAN &amp; Google Drive terminal and requires the Master Owner PIN (or verified{' '}
                    <span className="font-semibold text-foreground">
                      {status?.ownerGoogleEmail || 'Owner Google account'}
                    </span>
                    ) to resume billing.
                  </>
                ) : (
                  'Primary Host Controls Global Lock. On secondary terminals, Owner PIN verification is required before altering company lock policy.'
                )}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2 shrink-0">
              {showFreezePinPrompt && !isPrimaryHost ? (
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={freezeOwnerPin}
                    onChange={(e) => setFreezeOwnerPin(e.target.value)}
                    placeholder="Owner PIN"
                    className="h-8 w-28 px-2.5 rounded-lg border border-border bg-background text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || !freezeOwnerPin.trim()}
                    variant={status?.policyLockMode === 'GLOBAL_FREEZE' ? 'outline' : 'danger'}
                    onClick={async () => {
                      setBusy(true);
                      setFeedback(null);
                      try {
                        const nextFreeze = status?.policyLockMode !== 'GLOBAL_FREEZE';
                        const res = await window.api?.setGlobalFreeze?.(nextFreeze, freezeOwnerPin.trim());
                        if (res?.success && res.status) {
                          setStatus(res.status);
                          useAuthStore.getState().applySyncedSecurityPolicy(res.status);
                          setShowFreezePinPrompt(false);
                          setFreezeOwnerPin('');
                          setFeedback(
                            nextFreeze
                              ? 'Global Company Lockdown activated across all synced PCs.'
                              : 'Global Company Lockdown released.'
                          );
                        } else if (res?.error) {
                          setFeedback(res.error);
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={SETTINGS_ACTION_BTN_CLASS}
                  >
                    Confirm
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowFreezePinPrompt(false);
                      setFreezeOwnerPin('');
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  variant={status?.policyLockMode === 'GLOBAL_FREEZE' ? 'outline' : 'danger'}
                  onClick={async () => {
                    if (!isPrimaryHost) {
                      setShowFreezePinPrompt(true);
                      setFeedback(null);
                      return;
                    }
                    setBusy(true);
                    setFeedback(null);
                    try {
                      const nextFreeze = status?.policyLockMode !== 'GLOBAL_FREEZE';
                      const res = await window.api?.setGlobalFreeze?.(nextFreeze);
                      if (res?.success && res.status) {
                        setStatus(res.status);
                        useAuthStore.getState().applySyncedSecurityPolicy(res.status);
                        setFeedback(
                          nextFreeze
                            ? 'Global Company Lockdown activated across all synced PCs.'
                            : 'Global Company Lockdown released.'
                        );
                      } else if (res?.error) {
                        setFeedback(res.error);
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={SETTINGS_ACTION_BTN_CLASS}
                >
                  {status?.policyLockMode === 'GLOBAL_FREEZE'
                    ? isPrimaryHost
                      ? 'Release Global Lockdown'
                      : 'Unlock with Owner PIN'
                    : isPrimaryHost
                      ? 'Lock All Synced PCs Now'
                      : 'Authorize Global Lock (Owner PIN)'}
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Active 4-Layer Recovery Summary */}
        <div className="p-4 rounded-xl border border-border bg-secondary/20 space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            4-Layer Zero-Lockout Recovery Enrollment Status
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-primary shrink-0" />
              <div>
                <p className="font-semibold">1. TOTP App</p>
                <p className="text-[10px] text-muted-foreground">
                  {status?.hasTotpConfigured ? 'Paired & Ready' : 'Paired during wizard'}
                </p>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-500 shrink-0" />
              <div>
                <p className="font-semibold">2. Google Sign-In</p>
                <p className="text-[10px] text-muted-foreground truncate max-w-[140px]">
                  {status?.googleConnected ? status.googleEmail || 'Connected' : 'Available when online'}
                </p>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
              <div className="flex items-center text-emerald-500 shrink-0">
                <HelpCircle className="w-3.5 h-3.5" />
                <FileKey2 className="w-3.5 h-3.5 -ml-0.5" />
              </div>
              <div>
                <p className="font-semibold">3. Questions &amp; .bgskey</p>
                <p className="text-[10px] text-muted-foreground">
                  {status?.hasSecurityQuestions && status?.hasRecoveryKeyFile
                    ? 'Enrolled & Saved'
                    : 'Enrolled during wizard'}
                </p>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <p className="font-semibold">4. OS Admin Rescue</p>
                <p className="text-[10px] text-muted-foreground">Always Ready Offline</p>
              </div>
            </div>
          </div>
        </div>
      </SettingsSectionCard>

      {/* 2. Consolidated Terminal Inactivity Auto-Lock & Cost Margin Privacy */}
      <SettingsSectionCard
        icon={<Clock className="w-4 h-4" />}
        title="Terminal Inactivity Lock & Counter Margin Privacy"
        description="Configure idle screen locking (active whenever App Lock or Multi-User Staff PIN is ON) and Counter Staff cost visibility."
        headerRight={
          <Badge variant={anyLockEnabled ? 'success' : 'outline'} className="text-[11px] font-semibold">
            {anyLockEnabled ? 'Idle Auto-Lock Armed' : 'Enable a Lock Mode Above to Arm Idle Lock'}
          </Badge>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          <div
            className={`p-3.5 rounded-xl border ${
              highlightKey === 'app_inactivity_lock_mins'
                ? 'border-amber-400 ring-2 ring-amber-400/30 bg-amber-500/5'
                : 'border-slate-200/80 dark:border-border bg-slate-50/50 dark:bg-secondary/20'
            } space-y-2`}
          >
            <label className="text-[13px] font-semibold text-slate-900 dark:text-foreground flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-primary" />
              Auto-Lock Terminal on Inactivity
            </label>
            <ModernSelect
              value={getVal('app_inactivity_lock_mins', '0')}
              onChange={(e) => void setSetting('app_inactivity_lock_mins', e.target.value)}
              disabled={!anyLockEnabled}
              className={`${SETTINGS_SELECT_CLASS} w-full disabled:opacity-60`}
            >
              <option value="0">Never Auto-Lock</option>
              <option value="5">After 5 Minutes Idle</option>
              <option value="15">After 15 Minutes Idle</option>
              <option value="30">After 30 Minutes Idle</option>
            </ModernSelect>
            <p className="text-[11px] text-muted-foreground">
              {anyLockEnabled
                ? 'Automatically opens the Lock App overlay without closing unsaved bills after idle timeout.'
                : 'Active whenever App Lock (Mode A) or Multi-User Staff PIN (Mode B) is enabled above.'}
            </p>
          </div>

          <div className="p-3.5 rounded-xl border border-border bg-secondary/20">
            <SettingToggleRow
              checked={isCostMasked}
              onChange={(v) => void handleCostMaskToggle(v)}
              label="Mask Purchase Cost & Profit Margins for Counter Staff"
              description="Hides buying cost & profit badges for Counter Billers on Sale & POS views"
              highlight={highlightKey === 'hide_cost_for_counter_staff'}
            />
            <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <EyeOff className="w-3 h-3 shrink-0" />
              <span>Owners, Managers &amp; Accountants retain full profit visibility.</span>
            </div>
          </div>
        </div>
      </SettingsSectionCard>

      {/* 3. Staff Accounts & Role Permission Matrix (Shown strictly when Multi-User Staff PIN is enabled) */}
      {showStaffMatrix && (
      <SettingsSectionCard
        icon={<Users className="w-4 h-4" />}
        title="Staff Accounts & Role Permission Matrix"
        description="Multi-User Staff PIN is active — review role distribution, startup operator policy, and credential rules."
        headerRight={
          isOwner ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setPurgePin('');
                  setPurgeError(null);
                  setPurgeModalOpen(true);
                }}
                className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5 border-rose-500/30 text-rose-600 hover:bg-rose-500/10 hover:text-rose-700`}
              >
                Purge All Staff Profiles
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCurrentRoute('sync-manage-users')}
                className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
              >
                Manage Staff Profiles
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          ) : undefined
        }
      >

            <div className="space-y-4 pt-2 border-t border-border/60">
              {/* 4 Role Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: 'Owners', count: roleCounts.OWNER, cls: 'text-primary' },
                  { label: 'Managers', count: roleCounts.MANAGER, cls: 'text-emerald-600' },
                  { label: 'Accountants', count: roleCounts.ACCOUNTANT, cls: 'text-amber-600' },
                  { label: 'Counter Billers', count: roleCounts.COUNTER_BILLER, cls: 'text-sky-600' },
                ].map((box) => (
                  <div key={box.label} className="p-3.5 rounded-xl border border-border bg-secondary/20">
                    <div className="text-[11px] text-muted-foreground font-semibold">{box.label}</div>
                    <div className={`text-2xl font-black font-mono mt-0.5 ${box.cls}`}>{box.count}</div>
                  </div>
                ))}
              </div>

              {/* Startup User & Owner Prompt Policy */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Default Startup User on App Open
                  </label>
                  <ModernSelect
                    value={getVal('startup_default_user_id', 'last')}
                    onChange={(e) => void setSetting('startup_default_user_id', e.target.value)}
                    className={`w-full h-9 px-3 text-[13px] font-medium border rounded-lg bg-white dark:bg-background text-slate-800 dark:text-foreground focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15 ${
                      highlightKey === 'startup_default_user_id'
                        ? 'border-amber-400 ring-2 ring-amber-400/30'
                        : 'border-slate-200 dark:border-border'
                    }`}
                  >
                    <option value="last">Remember Last Active Session</option>
                    <option value="owner">Always Load Master Owner First</option>
                    {users
                      .filter((u) => u.is_active !== 0)
                      .map((u) => (
                        <option key={u.user_id} value={String(u.user_id)}>
                          {u.username} ({normalizeRole(u.role)})
                          {normalizeRole(u.role) === 'COUNTER_BILLER' && !u.require_password && !u.has_pin
                            ? ' — 1-Click Start'
                            : ' — PIN/Pass Login'}
                        </option>
                      ))}
                  </ModernSelect>
                </div>

                <div>
                  <SettingToggleRow
                    checked={getBool('owner_require_password_on_startup', false)}
                    onChange={(v) => void setSetting('owner_require_password_on_startup', v)}
                    label="Require Owner PIN / Password Every Startup"
                    description="OFF by default unless Multi-User Staff PIN is active"
                    highlight={highlightKey === 'owner_require_password_on_startup'}
                  />
                </div>
              </div>

              {/* Active Staff List */}
              <div className="divide-y divide-border rounded-xl border border-border px-3.5 bg-background/40">
                {users.map((u) => (
                  <div key={u.user_id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-foreground truncate">{u.username}</span>
                      <Badge variant={normalizeRole(u.role) === 'OWNER' ? 'default' : 'secondary'} className="text-[10px]">
                        {normalizeRole(u.role)}
                      </Badge>
                      {u.has_pin && (
                        <span className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                          <KeyRound className="w-3 h-3" /> PIN Protected
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground font-mono shrink-0">
                      {u.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </div>
                ))}
              </div>

              {/* 4-Role Switching & Credential Policy Rules */}
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-primary" />
                    4-Role Switching &amp; Credential Policy Rules
                  </h4>
                  <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    Owner Password Required Before Resetting Any Role&apos;s PIN / Password
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {ROLE_SWITCH_RULES_SUMMARY.map((rule) => (
                    <div key={rule.role} className="p-3.5 rounded-xl border border-border bg-secondary/20 space-y-1.5">
                      <div className="font-bold text-xs text-foreground">{rule.title}</div>
                      <div className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong className="text-foreground">Role Switching:</strong> {rule.switchRule}
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong className="text-foreground">Password / PIN:</strong> {rule.protection}
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong className="text-foreground">Access Scope:</strong> {rule.restrictions}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
      </SettingsSectionCard>
      )}

      {/* Purge All Staff Profiles Confirmation Modal */}
      {purgeModalOpen && (
        <div
          className="fixed inset-0 z-[125] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPurgeModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden text-foreground"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-[#DC2626] to-[#B91C1C] text-white flex items-center gap-2.5">
              <Lock className="w-5 h-5 shrink-0" />
              <div>
                <h3 className="text-sm font-bold">Purge All Staff Profiles</h3>
                <p className="text-[11px] text-white/80">
                  Permanently deletes all Manager, Accountant &amp; Counter Biller accounts.
                </p>
              </div>
            </div>
            <form onSubmit={handleConfirmPurgeStaff} className="p-5 space-y-4">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Historical invoices and audit logs remain preserved under Master Owner. Enter your Owner PIN / Password to confirm.
              </p>
              <input
                type="password"
                autoFocus
                value={purgePin}
                onChange={(e) => setPurgePin(e.target.value)}
                placeholder="Enter Master Owner PIN or Password"
                className="w-full h-10 px-3 rounded-xl border border-border bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              {purgeError && (
                <p className="text-xs font-medium text-rose-600">{purgeError}</p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setPurgeModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={busy} className="bg-rose-600 hover:bg-rose-700 text-white">
                  {busy ? 'Purging...' : 'Confirm Purge'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SecuritySetupWizardModal
        isOpen={Boolean(wizardMode)}
        mode={wizardMode || 'APP_LOCK'}
        onClose={() => setWizardMode(null)}
        onActivated={async (nextStatus) => {
          setStatus(nextStatus);
          setWizardMode(null);
          await refreshSecurityStatus();
          await checkAuthStatus();
          setFeedback(
            nextStatus.activeMode === 'APP_LOCK'
              ? 'Device App Lock enabled with 4-layer recovery!'
              : 'Multi-User Staff PIN enabled with 4-layer recovery!'
          );
        }}
      />

      {/* Verify PIN (or 4-Layer Recovery) Modal Before Disabling Lock */}
      {disableModalMode && (
        <div
          className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => {
            setDisableModalMode(null);
            setShowDisableRecovery(false);
            setDisablePin('');
            setDisableError(null);
          }}
        >
          <div className="my-auto w-full max-w-[480px]" onClick={(e) => e.stopPropagation()}>
            {showDisableRecovery ? (
              <PinRecoveryPanel
                securityStatus={status}
                defaultDisableLockInstead={true}
                onCancel={() => setShowDisableRecovery(false)}
                onRecovered={async (nextStatus) => {
                  if (nextStatus) setStatus(nextStatus);
                  setShowDisableRecovery(false);
                  setDisableModalMode(null);
                  setDisablePin('');
                  await refreshSecurityStatus();
                  await checkAuthStatus();
                  setFeedback(
                    nextStatus?.activeMode === 'OFF'
                      ? '4-Layer Recovery verified — Security lock disabled.'
                      : '4-Layer Recovery verified — PIN updated cleanly.'
                  );
                }}
              />
            ) : (
              <div className="w-full max-w-[440px] mx-auto bg-card border border-border rounded-2xl shadow-2xl overflow-hidden text-foreground">
                <div className="px-5 py-4 bg-gradient-to-r from-[#DC2626] to-[#B91C1C] text-white flex items-center gap-2.5">
                  <Lock className="w-5 h-5 shrink-0" />
                  <div>
                    <h3 className="text-sm font-extrabold">
                      Verify PIN to Disable{' '}
                      {disableModalMode === 'APP_LOCK' ? 'App Lock' : 'Multi-User Staff PIN'}
                    </h3>
                    <p className="text-[11px] text-rose-100">
                      Owner or App Lock authentication is required to turn off terminal security
                    </p>
                  </div>
                </div>

                <form onSubmit={handleConfirmDisableWithPin} className="p-5 space-y-4 text-xs">
                  <div>
                    <label className="block font-bold text-foreground mb-1.5">
                      Enter Current {disableModalMode === 'APP_LOCK' ? 'App Lock PIN' : 'Owner PIN / Password'}:
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoFocus
                      maxLength={16}
                      value={disablePin}
                      onChange={(e) => {
                        setDisablePin(e.target.value);
                        setDisableError(null);
                      }}
                      placeholder="Enter current PIN"
                      className="w-full h-11 px-3 text-center text-lg font-mono tracking-widest bg-background border border-border rounded-xl text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  {disableError && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 font-medium">
                      {disableError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setDisableModalMode(null);
                        setDisablePin('');
                        setDisableError(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      variant="danger"
                      disabled={busy || !disablePin.trim()}
                      className="font-bold"
                    >
                      {busy ? 'Verifying...' : 'Verify PIN & Disable Lock'}
                    </Button>
                  </div>

                  <div className="pt-3 border-t border-border text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setDisableError(null);
                        setShowDisableRecovery(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      Forgot PIN? Use 4-Layer Recovery to Disable Lock →
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
