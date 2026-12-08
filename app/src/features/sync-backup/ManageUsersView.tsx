import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { CanonicalUserRole, CredentialType, User } from '../../types/user';
import {
  canRoleCreateStaff,
  canRoleEditUser,
  canRoleManageOAuthKeys,
  evaluateUserSwitchPermission,
  normalizeRole,
  ROLE_METADATA_MAP,
} from '../../utils/role-permissions';
import { Button } from '../../components/ui/button';
import { AddEditStaffUserModal } from './AddEditStaffUserModal';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { MultiUserLockedBanner } from '../../components/common/MultiUserLockedBanner';
import { SecuritySetupWizardModal } from '../settings/SecuritySetupWizardModal';
import { getInitialRouteSnapshot, useEscapeKeyDismiss, useOverlayFocusRestore, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

function getCredentialBadge(u: User): { label: string } {
  const mode: CredentialType =
    u.credential_type ||
    (u.role === 'COUNTER_BILLER' && !u.require_password ? 'NONE' : 'PASSWORD');

  switch (mode) {
    case 'PIN_4':
      return { label: '4-Digit PIN' };
    case 'PIN_6':
      return { label: '6-Digit PIN' };
    case 'NONE':
      return { label: '1-Click Counter' };
    default:
      return { label: 'Custom Password' };
  }
}

const ROLE_DOT_COLOR: Record<string, string> = {
  OWNER: 'bg-red-500',
  MANAGER: 'bg-blue-500',
  ACCOUNTANT: 'bg-emerald-500',
  COUNTER_BILLER: 'bg-amber-400',
};

export const ManageUsersView: React.FC = () => {
  const { currentUser, users, securityStatus, loadUsers, switchUser, logout, refreshSecurityStatus } = useAuthStore();
  const actorRole = normalizeRole(currentUser?.role);
  const isOwner = canRoleManageOAuthKeys(currentUser?.role);
  const canCreateStaff = canRoleCreateStaff(currentUser?.role);
  const isMultiUserEnabled = Boolean(securityStatus?.multiUserStaffEnabled);
  const isMultiUserLocked = !isMultiUserEnabled;
  const lockedBtnClass = 'opacity-50 pointer-events-none select-none cursor-not-allowed';

  const initialSnap = useMemo(() => getInitialRouteSnapshot('sync-manage-users'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [search, setSearch] = useState(
    () => (typeof initialSnapFilters?.search === 'string' ? initialSnapFilters.search : '')
  );

  const { captureForOverlay, restoreAfterOverlay } = useRouteNavigationState({
    route: 'sync-manage-users',
    filters: { search },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (f && !snap.isOverlayRestore && typeof f.search === 'string') {
        setSearch(f.search);
      }
    },
  });
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [setupWizardOpen, setSetupWizardOpen] = useState(false);
  const [editingStaffUser, setEditingStaffUser] = useState<User | null>(null);
  const [defaultModalRole, setDefaultModalRole] = useState<CanonicalUserRole>('COUNTER_BILLER');
  const [switchPromptUser, setSwitchPromptUser] = useState<User | null>(null);
  const [switchSecret, setSwitchSecret] = useState('');
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [purgePin, setPurgePin] = useState('');
  const [purgeBusy, setPurgeBusy] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);

  useOverlayFocusRestore(
    Boolean(staffModalOpen || setupWizardOpen || switchPromptUser || purgeModalOpen),
    captureForOverlay,
    restoreAfterOverlay
  );
  useEscapeKeyDismiss(Boolean(switchPromptUser), () => setSwitchPromptUser(null));
  useEscapeKeyDismiss(purgeModalOpen, () => setPurgeModalOpen(false));

  const refreshUsers = useCallback(async () => {
    await loadUsers(true);
  }, [loadUsers]);

  useEffect(() => {
    void refreshUsers();
  }, [refreshUsers]);

  const groupedCounts = useMemo(() => {
    const owners = users.filter((u) => u.role === 'OWNER');
    const managers = users.filter((u) => u.role === 'MANAGER' && u.is_active !== 0);
    const accountants = users.filter((u) => u.role === 'ACCOUNTANT' && u.is_active !== 0);
    const billers = users.filter((u) => u.role === 'COUNTER_BILLER' && u.is_active !== 0);
    return { owner: owners[0] || null, managers, accountants, billers };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (u.counter_terminal_name || '').toLowerCase().includes(q)
    );
  }, [users, search]);

  const openAddStaffModal = (role: CanonicalUserRole) => {
    setEditingStaffUser(null);
    setDefaultModalRole(role);
    setStaffModalOpen(true);
  };

  const openEditStaffModal = (u: User) => {
    setEditingStaffUser(u);
    setDefaultModalRole(u.role);
    setStaffModalOpen(true);
  };

  const handleDeleteStaff = async (u: User) => {
    if (u.role === 'OWNER') return;
    if (!confirm(`Delete staff user "${u.username}" (${u.role})? Existing invoices remain intact.`)) {
      return;
    }
    const res = await window.api.deleteUser(u.user_id);
    if (res.success) {
      setActionMessage({ type: 'success', text: `Deleted user "${u.username}".` });
      await refreshUsers();
    } else {
      setActionMessage({ type: 'error', text: res.error || 'Failed to delete user.' });
    }
  };

  const handleQuickSwitchAttempt = async (target: User) => {
    const targetHasSecret = Boolean(target.require_password || target.has_pin || target.has_password);
    const perm = evaluateUserSwitchPermission(actorRole, target.role, targetHasSecret);

    if (!perm.allowed) {
      setActionMessage({
        type: 'error',
        text: perm.reason || `Role "${actorRole}" cannot switch to "${target.role}".`,
      });
      return;
    }

    if (!perm.needsTargetSecret) {
      const ok = await switchUser(target);
      if (ok) {
        setActionMessage({
          type: 'success',
          text: `Switched active operator to ${target.username} [${target.role}].`,
        });
      } else {
        setActionMessage({ type: 'error', text: 'Unable to switch active operator.' });
      }
      return;
    }
    setSwitchPromptUser(target);
    setSwitchSecret('');
  };

  const handleConfirmSwitch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!switchPromptUser) return;
    const ok = await switchUser(switchPromptUser, switchSecret);
    if (ok) {
      setActionMessage({
        type: 'success',
        text: `Switched active operator to ${switchPromptUser.username} [${switchPromptUser.role}].`,
      });
      setSwitchPromptUser(null);
      setSwitchSecret('');
    } else {
      setActionMessage({ type: 'error', text: 'Incorrect PIN or password for selected user.' });
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      <StandardPageHeader
        icon={<Users className="w-5 h-5" />}
        iconClassName="bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20"
        title="Manage Users & Credentials"
        subtitle="Manage 4-tier staff logins, 4-Digit / 6-Digit PINs, Custom Passwords, and granular per-user access overrides."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-border bg-secondary/40 text-xs">
              <UserCheck className="w-4 h-4 text-primary" />
              <span>
                Signed in as <strong>{currentUser?.username || 'Owner'}</strong>
              </span>
              <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold bg-primary/15 text-primary">
                {actorRole}
              </span>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isMultiUserLocked}
              onClick={() => logout()}
              className={`h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 ${
                isMultiUserLocked ? lockedBtnClass : ''
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              Switch User / Lock
            </Button>

            {isOwner && (groupedCounts.managers.length + groupedCounts.accountants.length + groupedCounts.billers.length > 0) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setPurgePin('');
                  setPurgeError(null);
                  setPurgeModalOpen(true);
                }}
                className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5 border-rose-500/30 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Purge All Staff Profiles
              </Button>
            )}

            {canCreateStaff && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isMultiUserLocked}
                onClick={() => {
                  if (isMultiUserLocked) return;
                  openAddStaffModal('COUNTER_BILLER');
                }}
                className={`h-9 px-4 rounded-lg text-[13px] font-semibold ${
                  isMultiUserLocked ? lockedBtnClass : ''
                }`}
              >
                <Plus className="w-4 h-4 mr-1.5" />
                Add Staff User
              </Button>
            )}
          </div>
        }
      />

      {isMultiUserLocked && (
        <MultiUserLockedBanner onOpenSetupWizard={() => setSetupWizardOpen(true)} />
      )}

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

      {/* 4 Uniform Role Tier Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Singleton Owner */}
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" />
                Owner (1 / 1)
              </span>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-secondary text-foreground">
                Master
              </span>
            </div>
            <div className="text-sm font-bold text-foreground truncate">
              {groupedCounts.owner?.username || 'Master Owner'}
            </div>
            <div className="text-[11px] text-muted-foreground truncate">
              {groupedCounts.owner?.email || 'No email linked'}
            </div>
            <div className="text-[10px] font-semibold">
              {groupedCounts.owner?.two_factor_enabled ? (
                <span className="text-emerald-600 dark:text-emerald-400">
                  ✓ {groupedCounts.owner.two_factor_method || 'TOTP'} 2FA Active
                </span>
              ) : (
                <span className="text-muted-foreground">
                  {getCredentialBadge(groupedCounts.owner || ({ role: 'OWNER' } as User)).label}
                </span>
              )}
            </div>
          </div>
          {isOwner && groupedCounts.owner && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => openEditStaffModal(groupedCounts.owner!)}
              className="w-full text-xs font-semibold h-8"
            >
              <KeyRound className="w-3.5 h-3.5 mr-1.5" />
              Edit Owner Credentials
            </Button>
          )}
        </div>

        {/* Card 2: Managers */}
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shrink-0" />
                Managers
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-secondary text-foreground font-mono">
                {groupedCounts.managers.length} Active
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              PIN or Password protected • Full operations except Company Switcher, User Manager, FY Close &amp; Logs.
            </p>
          </div>
          {isOwner ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isMultiUserLocked}
              onClick={() => {
                if (isMultiUserLocked) return;
                openAddStaffModal('MANAGER');
              }}
              className={`w-full text-xs font-semibold h-8 ${isMultiUserLocked ? lockedBtnClass : ''}`}
            >
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Manager
            </Button>
          ) : (
            <div className="text-[11px] text-muted-foreground font-mono flex items-center gap-1">
              <Lock className="w-3 h-3" /> Owner manages Managers
            </div>
          )}
        </div>

        {/* Card 3: Accountants */}
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                Accountants
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-secondary text-foreground font-mono">
                {groupedCounts.accountants.length} Active
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              PIN or Password protected • Accounting, General Ledger, Reports &amp; GST Compliance access.
            </p>
          </div>
          {canCreateStaff && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isMultiUserLocked}
              onClick={() => {
                if (isMultiUserLocked) return;
                openAddStaffModal('ACCOUNTANT');
              }}
              className={`w-full text-xs font-semibold h-8 ${isMultiUserLocked ? lockedBtnClass : ''}`}
            >
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Accountant
            </Button>
          )}
        </div>

        {/* Card 4: Counter Billers */}
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground inline-flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 shrink-0" />
                Counter Billers
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-secondary text-foreground font-mono">
                {groupedCounts.billers.length} Active
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              4-Digit PIN, 6-Digit PIN, or 1-Click instant handover • Focused POS &amp; Invoices workspace.
            </p>
          </div>
          {canCreateStaff && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isMultiUserLocked}
              onClick={() => {
                if (isMultiUserLocked) return;
                openAddStaffModal('COUNTER_BILLER');
              }}
              className={`w-full text-xs font-semibold h-8 ${isMultiUserLocked ? lockedBtnClass : ''}`}
            >
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Counter Biller
            </Button>
          )}
        </div>
      </div>

      {/* Staff Directory Table */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Staff Access Directory ({filteredUsers.length})</h3>
            <p className="text-[11px] text-muted-foreground">
              Click the Edit button on any user to inspect, reveal, copy, or update their saved PIN/Password &amp; custom permissions.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user, role, counter..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-border bg-background"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] uppercase tracking-wider text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-3 font-semibold">User / Counter</th>
                <th className="px-4 py-3 font-semibold">Role Tier</th>
                <th className="px-4 py-3 font-semibold">Credential Mode</th>
                <th className="px-4 py-3 font-semibold">Custom Permissions</th>
                <th className="px-4 py-3 font-semibold">Status &amp; Last Login</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filteredUsers.map((u) => {
                const normRole = normalizeRole(u.role);
                const roleMeta = ROLE_METADATA_MAP[normRole];
                const dotColor = ROLE_DOT_COLOR[normRole] || 'bg-slate-400';
                const credBadge = getCredentialBadge(u);
                const isSelf = currentUser?.user_id === u.user_id;
                const canEdit = canRoleEditUser(actorRole, u.role);
                const perms = u.custom_permissions || {};
                const permTags: string[] = [];
                if (u.role === 'OWNER') {
                  permTags.push('Full Master Access');
                } else {
                  if (perms.show_purchase_cost_profit) permTags.push('Profit/Cost');
                  if (perms.allow_delete_void_bills) permTags.push('Void Bills');
                  if (perms.allow_data_export_backup) permTags.push('Export');
                  if (typeof perms.max_discount_percent === 'number' && perms.max_discount_percent > 0) {
                    permTags.push(`Max Disc ${perms.max_discount_percent}%`);
                  }
                }

                return (
                  <tr key={u.user_id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                        <span className="font-bold text-foreground">{u.username}</span>
                        {isSelf && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary/15 text-primary">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground pl-4">
                        {u.email || 'No email'}
                        {u.counter_terminal_name ? ` • ${u.counter_terminal_name}` : ''}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-secondary text-foreground">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                        {roleMeta?.label || normRole}
                      </span>
                    </td>

                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-secondary/70 text-foreground border border-border">
                          {credBadge.label}
                        </span>
                        {u.two_factor_enabled && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600">
                            <ShieldCheck className="w-3 h-3" /> 2FA
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      {permTags.length === 0 ? (
                        <span className="text-[11px] text-muted-foreground">Default Role Policy</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {permTags.map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded bg-secondary text-foreground text-[10px] font-medium border border-border"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <div>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            u.is_active !== 0
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {u.is_active !== 0 ? 'Active' : 'Suspended'}
                        </span>
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5">
                        {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never logged in'}
                      </div>
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!isSelf && u.is_active !== 0 && (() => {
                          const targetHasSecret = Boolean(u.require_password || u.has_pin || u.has_password);
                          const perm = evaluateUserSwitchPermission(actorRole, u.role, targetHasSecret);
                          const switchDisabled = isMultiUserLocked || !perm.allowed;
                          return (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={switchDisabled}
                              title={
                                isMultiUserLocked
                                  ? 'Enable Multi-User Staff PIN to switch operators'
                                  : !perm.allowed
                                    ? perm.reason
                                    : perm.needsTargetSecret
                                      ? 'Target Password/PIN required'
                                      : 'Direct 1-Click Switch'
                              }
                              onClick={() => {
                                if (switchDisabled) return;
                                void handleQuickSwitchAttempt(u);
                              }}
                              className={switchDisabled ? lockedBtnClass : ''}
                            >
                              {!perm.allowed ? 'Restricted' : perm.needsTargetSecret ? 'Switch 🔒' : 'Switch Now'}
                            </Button>
                          );
                        })()}
                        {canEdit && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isMultiUserLocked && u.role !== 'OWNER'}
                            onClick={() => {
                              if (isMultiUserLocked && u.role !== 'OWNER') return;
                              openEditStaffModal(u);
                            }}
                            className={isMultiUserLocked && u.role !== 'OWNER' ? lockedBtnClass : ''}
                            title={
                              isMultiUserLocked && u.role !== 'OWNER'
                                ? 'Enable Multi-User Staff PIN to edit staff credentials'
                                : 'Edit User & Reveal/Edit Credentials'
                            }
                          >
                            <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
                          </Button>
                        )}
                        {u.role !== 'OWNER' && canEdit && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isMultiUserLocked}
                            onClick={() => {
                              if (isMultiUserLocked) return;
                              void handleDeleteStaff(u);
                            }}
                            className={`text-rose-600 hover:bg-rose-500/10 ${
                              isMultiUserLocked ? lockedBtnClass : ''
                            }`}
                            title="Delete User"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Purge All Staff Profiles Confirmation Modal */}
      {purgeModalOpen && (
        <div
          onClick={() => setPurgeModalOpen(false)}
          className="fixed inset-0 z-[90] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-card border border-border rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-rose-600 flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                Purge All Staff Profiles
              </h3>
              <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                This will permanently delete all non-owner staff profiles (Managers, Accountants, Counter Billers) while keeping Master Owner and historical vouchers intact.
              </p>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPurgeError(null);
                setPurgeBusy(true);
                try {
                  const res = await window.api.purgeAllStaff(purgePin.trim() || undefined);
                  if (res.success) {
                    setPurgeModalOpen(false);
                    setPurgePin('');
                    setActionMessage({
                      type: 'success',
                      text: `Permanently purged ${res.purgedCount ?? 0} staff profile(s).`,
                    });
                    await refreshUsers();
                  } else {
                    setPurgeError(res.error || 'Incorrect Owner PIN or Password.');
                  }
                } catch (err: any) {
                  setPurgeError(err?.message || 'Failed to purge staff profiles.');
                } finally {
                  setPurgeBusy(false);
                }
              }}
              className="space-y-3"
            >
              <input
                type="password"
                autoFocus
                value={purgePin}
                onChange={(e) => setPurgePin(e.target.value)}
                placeholder="Enter Master Owner PIN / Password"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              {purgeError && <p className="text-xs font-medium text-rose-600">{purgeError}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setPurgeModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={purgeBusy}
                  className="bg-rose-600 hover:bg-rose-700 text-white"
                >
                  {purgeBusy ? 'Purging...' : 'Confirm Purge'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Staff User Modal (Pre-Fills Saved Credentials) */}
      <AddEditStaffUserModal
        isOpen={staffModalOpen}
        editingUser={editingStaffUser}
        defaultRole={defaultModalRole}
        actorRole={actorRole}
        onClose={() => setStaffModalOpen(false)}
        onSaved={(saved) => {
          setActionMessage({
            type: 'success',
            text: `Saved account & credentials for "${saved.username}" [${saved.role}].`,
          });
          void refreshUsers();
        }}
      />

      {/* Quick Switch Credential Prompt Modal */}
      {switchPromptUser && (
        <div
          onClick={() => setSwitchPromptUser(null)}
          className="fixed inset-0 z-[85] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-card border border-border rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Switch Operator to {switchPromptUser.username}
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Enter saved {getCredentialBadge(switchPromptUser).label} to switch active session.
              </p>
            </div>
            <form onSubmit={handleConfirmSwitch} className="space-y-3">
              <input
                type="password"
                autoFocus
                value={switchSecret}
                onChange={(e) => setSwitchSecret(e.target.value)}
                placeholder="Enter PIN or Password"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setSwitchPromptUser(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm">
                  Switch Operator
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <SecuritySetupWizardModal
        isOpen={setupWizardOpen}
        mode="MULTI_USER_STAFF"
        onClose={() => setSetupWizardOpen(false)}
        onActivated={async () => {
          setSetupWizardOpen(false);
          setActionMessage({
            type: 'success',
            text: 'Multi-User Staff PIN enabled with 4-Layer Recovery! All staff accounts and switching controls are now unlocked.',
          });
          await refreshSecurityStatus();
          await refreshUsers();
        }}
      />
    </div>
  );
};
