import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Hash,
  KeyRound,
  Lock,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  CanonicalUserRole,
  CredentialType,
  CustomUserPermissions,
  User,
} from '../../types/user';
import { ROLE_METADATA_MAP } from '../../utils/role-permissions';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

interface AddEditStaffUserModalProps {
  isOpen: boolean;
  editingUser: User | null;
  defaultRole?: CanonicalUserRole;
  actorRole: CanonicalUserRole;
  onClose: () => void;
  onSaved: (savedUser: User) => void;
}

const ASSIGNABLE_ROLES: CanonicalUserRole[] = ['COUNTER_BILLER', 'ACCOUNTANT', 'MANAGER'];

function getDefaultCustomPermissions(role: CanonicalUserRole): CustomUserPermissions {
  if (role === 'OWNER') {
    return {
      allow_delete_void_bills: true,
      allow_backdated_entries: true,
      show_purchase_cost_profit: true,
      max_discount_percent: 100,
      allow_data_export_backup: true,
      allow_online_store_whatsapp: true,
    };
  }
  if (role === 'MANAGER') {
    return {
      allow_delete_void_bills: true,
      allow_backdated_entries: true,
      show_purchase_cost_profit: true,
      max_discount_percent: 50,
      allow_data_export_backup: true,
      allow_online_store_whatsapp: true,
    };
  }
  if (role === 'ACCOUNTANT') {
    return {
      allow_delete_void_bills: false,
      allow_backdated_entries: true,
      show_purchase_cost_profit: true,
      max_discount_percent: 0,
      allow_data_export_backup: true,
      allow_online_store_whatsapp: false,
    };
  }
  return {
    allow_delete_void_bills: false,
    allow_backdated_entries: false,
    show_purchase_cost_profit: false,
    max_discount_percent: 10,
    allow_data_export_backup: false,
    allow_online_store_whatsapp: false,
  };
}

function generateStrongPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!_';
  const all = upper + lower + digits + symbols;
  const picks = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    digits[Math.floor(Math.random() * digits.length)],
    symbols[Math.floor(Math.random() * symbols.length)],
  ];
  while (picks.length < length) {
    picks.push(all[Math.floor(Math.random() * all.length)]);
  }
  for (let i = picks.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [picks[i], picks[j]] = [picks[j], picks[i]];
  }
  return picks.join('');
}

function evaluatePasswordStrength(val: string): { label: string; pct: number; color: string } {
  if (!val) return { label: 'Empty', pct: 0, color: 'bg-secondary' };
  let score = 0;
  if (val.length >= 6) score += 25;
  if (val.length >= 10) score += 20;
  if (/[A-Z]/.test(val) && /[a-z]/.test(val)) score += 20;
  if (/[0-9]/.test(val)) score += 15;
  if (/[^A-Za-z0-9]/.test(val)) score += 20;
  const pct = Math.min(100, score);
  if (pct >= 80) return { label: 'Very Strong', pct, color: 'bg-emerald-500' };
  if (pct >= 55) return { label: 'Good', pct, color: 'bg-sky-500' };
  if (pct >= 30) return { label: 'Moderate', pct, color: 'bg-amber-500' };
  return { label: 'Weak', pct: Math.max(15, pct), color: 'bg-rose-500' };
}

export const AddEditStaffUserModal: React.FC<AddEditStaffUserModalProps> = ({
  isOpen,
  editingUser,
  defaultRole = 'COUNTER_BILLER',
  actorRole,
  onClose,
  onSaved,
}) => {
  const isEditingOwner = editingUser?.role === 'OWNER';

  const [role, setRole] = useState<CanonicalUserRole>(defaultRole);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [counterTerminalName, setCounterTerminalName] = useState('');
  const [isActive, setIsActive] = useState(true);

  // Credential Mode & Saved Secret Retrieval
  const [credentialType, setCredentialType] = useState<CredentialType>(
    defaultRole === 'COUNTER_BILLER' ? 'NONE' : 'PASSWORD'
  );
  const [credentialValue, setCredentialValue] = useState('');
  const [initialCredentialType, setInitialCredentialType] = useState<CredentialType>('PASSWORD');
  const [hasLegacyHashOnly, setHasLegacyHashOnly] = useState(false);
  const [loadingCreds, setLoadingCreds] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Granular Per-User Overrides & Security
  const [requireAuthOnSwitch, setRequireAuthOnSwitch] = useState(true);
  const [customPerms, setCustomPerms] = useState<CustomUserPermissions>(() =>
    getDefaultCustomPermissions(defaultRole)
  );

  // Master Owner Password Authorization Gate when editing/resetting existing user credentials
  const [ownerAuthPassword, setOwnerAuthPassword] = useState('');
  const [ownerCredUnlocked, setOwnerCredUnlocked] = useState(false);
  const [verifyingOwner, setVerifyingOwner] = useState(false);
  const [ownerVerifyError, setOwnerVerifyError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeKeyDismiss(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setError(null);
    setShowSecret(false);
    setCopiedSecret(false);
    setOwnerAuthPassword('');
    setOwnerCredUnlocked(!editingUser);
    setOwnerVerifyError(null);

    if (editingUser) {
      setRole(editingUser.role);
      setUsername(editingUser.username);
      setEmail(editingUser.email || '');
      setCounterTerminalName(editingUser.counter_terminal_name || '');
      setIsActive(editingUser.is_active !== 0);
      setRequireAuthOnSwitch(editingUser.require_auth_on_switch ?? true);
      const mergedDefaults = {
        ...getDefaultCustomPermissions(editingUser.role),
        ...(editingUser.custom_permissions || {}),
      };
      setCustomPerms(mergedDefaults);
      const fallbackType: CredentialType =
        editingUser.credential_type ||
        (editingUser.role === 'COUNTER_BILLER' && !editingUser.require_password ? 'NONE' : 'PASSWORD');
      setCredentialType(fallbackType);
      setInitialCredentialType(fallbackType);
      setCredentialValue('');
      setHasLegacyHashOnly(false);

      // Fetch persisted encrypted credential + exact saved mode from main process (OWNER / permitted Manager only)
      if (window.api.getUserEditableCredential) {
        setLoadingCreds(true);
        void window.api
          .getUserEditableCredential(editingUser.user_id)
          .then((res) => {
            if (cancelled || !res?.success) return;
            const fetchedType = res.credential_type || fallbackType;
            setCredentialType(fetchedType);
            setInitialCredentialType(fetchedType);
            setCredentialValue(res.credential_value || '');
            setHasLegacyHashOnly(Boolean(res.has_legacy_hash_only));
            setRequireAuthOnSwitch(res.require_auth_on_switch ?? true);
            if (res.custom_permissions) {
              setCustomPerms({
                ...getDefaultCustomPermissions(editingUser.role),
                ...res.custom_permissions,
              });
            }
          })
          .finally(() => {
            if (!cancelled) setLoadingCreds(false);
          });
      }
    } else {
      const startRole: CanonicalUserRole =
        actorRole === 'MANAGER' && defaultRole === 'MANAGER'
          ? 'COUNTER_BILLER'
          : defaultRole === 'OWNER'
            ? 'MANAGER'
            : defaultRole;
      setRole(startRole);
      setUsername('');
      setEmail('');
      setCounterTerminalName('');
      setIsActive(true);
      const defaultCred: CredentialType = startRole === 'COUNTER_BILLER' ? 'PIN_4' : 'PASSWORD';
      setCredentialType(defaultCred);
      setInitialCredentialType(defaultCred);
      setCredentialValue('');
      setHasLegacyHashOnly(false);
      setRequireAuthOnSwitch(true);
      setCustomPerms(getDefaultCustomPermissions(startRole));
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, editingUser, defaultRole, actorRole]);

  const strength = useMemo(() => evaluatePasswordStrength(credentialValue), [credentialValue]);

  if (!isOpen) return null;

  const availableRoles =
    actorRole === 'OWNER'
      ? ASSIGNABLE_ROLES
      : ASSIGNABLE_ROLES.filter((r) => r !== 'MANAGER');

  const handleSelectRole = (nextRole: CanonicalUserRole) => {
    setRole(nextRole);
    if (!editingUser) {
      setCustomPerms(getDefaultCustomPermissions(nextRole));
      if (nextRole !== 'COUNTER_BILLER' && credentialType === 'NONE') {
        setCredentialType('PASSWORD');
        setCredentialValue('');
      }
    } else if (nextRole !== 'COUNTER_BILLER' && credentialType === 'NONE') {
      setCredentialType('PASSWORD');
      setCredentialValue('');
    }
  };

  const handleSelectCredentialMode = (nextMode: CredentialType) => {
    setError(null);
    if (nextMode !== credentialType) {
      setCredentialType(nextMode);
      if (nextMode === 'NONE') {
        setCredentialValue('');
      } else if (nextMode === 'PIN_4') {
        setCredentialValue((prev) => prev.replace(/\D/g, '').slice(0, 4));
      } else if (nextMode === 'PIN_6') {
        setCredentialValue((prev) => prev.replace(/\D/g, '').slice(0, 6));
      }
    }
  };

  const handleCopyCredential = async () => {
    if (!credentialValue) return;
    await navigator.clipboard.writeText(credentialValue);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 1800);
  };

  const roleMeta = ROLE_METADATA_MAP[role];

  const handleVerifyOwnerForCredEdit = async () => {
    if (!ownerAuthPassword.trim()) {
      setOwnerVerifyError('Enter Master Owner Password or PIN first.');
      return;
    }
    setVerifyingOwner(true);
    setOwnerVerifyError(null);
    try {
      const res = await window.api.verifyOwnerPassword(ownerAuthPassword);
      if (res.success && res.valid) {
        setOwnerCredUnlocked(true);
        setOwnerVerifyError(null);
      } else {
        setOwnerCredUnlocked(false);
        setOwnerVerifyError(res.error || 'Incorrect Master Owner Password or PIN.');
      }
    } finally {
      setVerifyingOwner(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (username.trim().length < 2) {
      setError('Full name / username must be at least 2 characters.');
      return;
    }

    const effectiveMode: CredentialType = role !== 'COUNTER_BILLER' && credentialType === 'NONE'
      ? 'PASSWORD'
      : credentialType;
    const isPreservingLegacy =
      Boolean(editingUser) &&
      hasLegacyHashOnly &&
      !credentialValue &&
      effectiveMode === initialCredentialType &&
      effectiveMode !== 'NONE';

    if (!editingUser || ownerCredUnlocked) {
      if (!isPreservingLegacy) {
        if (effectiveMode === 'PIN_4' && !/^\d{4}$/.test(credentialValue)) {
          setError('4-Digit PIN must be exactly 4 numeric digits (0-9).');
          return;
        }
        if (effectiveMode === 'PIN_6' && !/^\d{6}$/.test(credentialValue)) {
          setError('6-Digit PIN must be exactly 6 numeric digits (0-9).');
          return;
        }
        if (effectiveMode === 'PASSWORD' && (credentialValue.trim().length === 0 || credentialValue.length < 4)) {
          setError('Custom Password must be at least 4 characters (letters, numbers, symbols, spaces allowed).');
          return;
        }
      }
    }

    setSaving(true);
    try {
      const payload: any = {
        username: username.trim(),
        email: email.trim() || undefined,
        role: isEditingOwner ? 'OWNER' : role,
        counter_terminal_name: counterTerminalName.trim(),
        custom_permissions: customPerms,
        is_active: isEditingOwner ? 1 : isActive ? 1 : 0,
      };
      if (!editingUser || ownerCredUnlocked) {
        payload.credential_type = effectiveMode;
        payload.require_password = effectiveMode !== 'NONE';
        payload.require_auth_on_switch = effectiveMode === 'NONE' ? false : requireAuthOnSwitch;
        if (effectiveMode !== 'NONE' && credentialValue.length > 0) {
          payload.credential_value = credentialValue;
        }
        if (editingUser) {
          payload.owner_auth_password = ownerAuthPassword;
        }
      }

      const res = editingUser
        ? await window.api.updateUser(editingUser.user_id, payload)
        : await window.api.createUser(payload);

      if (!res.success || !res.user) {
        setError(res.error || 'Failed to save staff account.');
        return;
      }

      onSaved(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Error saving user account.');
    } finally {
      setSaving(false);
    }
  };

  const credModeCards: Array<{
    id: CredentialType;
    label: string;
    desc: string;
    icon: React.FC<{ className?: string }>;
    counterOnly?: boolean;
  }> = [
    { id: 'PIN_4', label: '4-Digit PIN', desc: 'Fast 4-digit numeric PIN', icon: Hash },
    { id: 'PIN_6', label: '6-Digit PIN', desc: 'High-security 6-digit PIN', icon: KeyRound },
    { id: 'PASSWORD', label: 'Custom Password', desc: 'Any length, symbols & spaces', icon: Lock },
    { id: 'NONE', label: 'No Password (1-Click)', desc: 'Counter instant handover', icon: Zap, counterOnly: true },
  ];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden text-foreground max-h-[92vh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-border bg-secondary/30 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">
                {editingUser ? `Edit User & Credentials: ${editingUser.username}` : 'Create Staff Account & Credentials'}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Configure 4-Digit PIN, 6-Digit PIN, or unrestricted Custom Password plus granular module permissions
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 font-medium">
              {error}
            </div>
          )}

          {/* Role Selector Cards */}
          {!isEditingOwner ? (
            <div className="space-y-2">
              <label className="block font-bold text-foreground">1. Role Tier *</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {availableRoles.map((rKey) => {
                  const meta = ROLE_METADATA_MAP[rKey];
                  const active = role === rKey;
                  return (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => handleSelectRole(rKey)}
                      className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                        active
                          ? 'border-primary bg-primary/10 ring-1 ring-primary shadow-xs'
                          : 'border-border bg-secondary/20 hover:bg-secondary/50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground">{meta.label}</span>
                        {rKey === 'COUNTER_BILLER' ? (
                          <Zap className="w-3.5 h-3.5 text-amber-500" />
                        ) : (
                          <Shield className="w-3.5 h-3.5 text-primary" />
                        )}
                      </div>
                      <span className="text-[10px] text-muted-foreground leading-snug">{meta.passwordPolicy}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-red-600" />
                <div>
                  <div className="font-bold text-foreground">Master Owner Account (Singleton)</div>
                  <div className="text-[11px] text-muted-foreground">Unrestricted proprietor access across all modules &amp; forensic logs</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-600 text-white">OWNER</span>
            </div>
          )}

          {/* Account Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Full Name / Username *</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  role === 'COUNTER_BILLER'
                    ? 'e.g. Counter Biller 1'
                    : role === 'ACCOUNTANT'
                      ? 'e.g. CA Sharma'
                      : 'e.g. Store Manager Ravi'
                }
                className="w-full px-3 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">
                Email / Login ID {role === 'COUNTER_BILLER' ? '(Optional)' : '(Recommended)'}
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@company.com"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Counter / Desk Terminal Label</label>
              <input
                type="text"
                value={counterTerminalName}
                onChange={(e) => setCounterTerminalName(e.target.value)}
                placeholder="e.g. Counter 1 - Ground Floor"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            {!isEditingOwner && (
              <div className="flex items-center justify-between p-2.5 rounded-xl border border-border bg-background">
                <div>
                  <div className="font-semibold">Account Status</div>
                  <div className="text-[10px] text-muted-foreground">
                    {isActive ? 'Active & able to sign in' : 'Suspended (blocked from login)'}
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4 accent-primary cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* 2. Authentication Credential Type & Saved Value Manager */}
          <div className="p-4 rounded-xl border border-border bg-secondary/20 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-primary" />
                <span>2. Authentication Credential Mode</span>
              </div>
              {loadingCreds && <span className="text-[11px] text-muted-foreground">Loading saved credential...</span>}
            </div>

            {editingUser && !ownerCredUnlocked ? (
              <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2.5">
                <div className="flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-foreground">
                      Master Owner Password Required to Edit or Reset Role PIN / Password
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      For security across all roles ({roleMeta.label}), verify the Master Owner Password first to reveal or modify this account&apos;s PIN or Password. You can still save non-credential details without unlocking.
                    </div>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="password"
                    value={ownerAuthPassword}
                    onChange={(e) => {
                      setOwnerAuthPassword(e.target.value);
                      setOwnerVerifyError(null);
                    }}
                    placeholder="Enter Master Owner Password or PIN"
                    className="flex-1 px-3 py-2 rounded-xl bg-background border border-border text-xs font-mono focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={verifyingOwner || !ownerAuthPassword.trim()}
                    onClick={() => void handleVerifyOwnerForCredEdit()}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0"
                  >
                    {verifyingOwner ? 'Verifying...' : 'Verify Owner & Unlock Credentials'}
                  </Button>
                </div>
                {ownerVerifyError && (
                  <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{ownerVerifyError}</p>
                )}
              </div>
            ) : (
              <>
                {editingUser && ownerCredUnlocked && (
                  <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Owner password verified — credential editing &amp; PIN reset unlocked.</span>
                  </div>
                )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {credModeCards
                .filter((c) => !c.counterOnly || role === 'COUNTER_BILLER')
                .map((card) => {
                  const Icon = card.icon;
                  const active = credentialType === card.id;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => handleSelectCredentialMode(card.id)}
                      className={`p-2.5 rounded-xl border text-left transition-all ${
                        active
                          ? 'border-primary bg-primary/10 ring-1 ring-primary'
                          : 'border-border bg-background hover:bg-secondary/40'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold text-foreground">
                        <Icon className="w-3.5 h-3.5 text-primary shrink-0" />
                        <span className="truncate text-[11px]">{card.label}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5 truncate">{card.desc}</div>
                    </button>
                  );
                })}
            </div>

            {credentialType !== 'NONE' ? (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-foreground">
                    {credentialType === 'PIN_4'
                      ? '4-Digit Numeric PIN *'
                      : credentialType === 'PIN_6'
                        ? '6-Digit Numeric PIN *'
                        : 'Custom Password (Any Length & Symbols) *'}
                  </label>
                  <div className="flex items-center gap-2">
                    {credentialType === 'PASSWORD' && (
                      <button
                        type="button"
                        onClick={() => {
                          setCredentialValue(generateStrongPassword());
                          setShowSecret(true);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                      >
                        <RefreshCw className="w-3 h-3" /> Generate Strong Password
                      </button>
                    )}
                    {credentialValue && (
                      <button
                        type="button"
                        onClick={() => void handleCopyCredential()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 hover:underline"
                      >
                        {copiedSecret ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copiedSecret ? 'Copied!' : 'Copy'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    inputMode={credentialType === 'PIN_4' || credentialType === 'PIN_6' ? 'numeric' : 'text'}
                    maxLength={credentialType === 'PIN_4' ? 4 : credentialType === 'PIN_6' ? 6 : undefined}
                    value={credentialValue}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (credentialType === 'PIN_4') {
                        setCredentialValue(val.replace(/\D/g, '').slice(0, 4));
                      } else if (credentialType === 'PIN_6') {
                        setCredentialValue(val.replace(/\D/g, '').slice(0, 6));
                      } else {
                        setCredentialValue(val);
                      }
                    }}
                    placeholder={
                      hasLegacyHashOnly && !credentialValue
                        ? 'Existing saved password preserved (enter new to change/reveal)'
                        : credentialType === 'PIN_4'
                          ? 'Enter 4 digits (e.g. 1234)'
                          : credentialType === 'PIN_6'
                            ? 'Enter 6 digits (e.g. 482910)'
                            : 'Enter custom password (letters, numbers, @#$%&*!, spaces)'
                    }
                    className={`w-full pl-3 pr-10 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-2 focus:ring-primary ${
                      credentialType !== 'PASSWORD' ? 'font-mono tracking-[0.35em] text-sm' : 'font-mono'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    title={showSecret ? 'Hide Credential' : 'Reveal Saved Credential'}
                    className="absolute right-2.5 top-2 text-muted-foreground hover:text-foreground p-0.5"
                  >
                    {showSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {editingUser && hasLegacyHashOnly && !credentialValue && credentialType === initialCredentialType && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    Legacy password preserved automatically — leave blank to keep unchanged, or type a new PIN/Password to reveal &amp; edit in future sessions.
                  </p>
                )}

                {credentialType === 'PASSWORD' && credentialValue && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-muted-foreground">Password Strength ({credentialValue.length} chars)</span>
                      <span className="font-bold text-foreground">{strength.label}</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
                      <div className={`h-full transition-all ${strength.color}`} style={{ width: `${strength.pct}%` }} />
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between pt-1 cursor-pointer text-[11px]">
                  <span className="text-muted-foreground font-medium">
                    Require credential verification when switching user or launching app
                  </span>
                  <input
                    type="checkbox"
                    checked={requireAuthOnSwitch}
                    onChange={(e) => setRequireAuthOnSwitch(e.target.checked)}
                    className="w-4 h-4 accent-primary"
                  />
                </label>
              </div>
            ) : (
              <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px]">
                1-Click Counter Login enabled — cashier signs in cleanly without typing a PIN/password.
              </div>
            )}
              </>
            )}
          </div>

          {/* 3. Granular User Permission Overrides */}
          <div className="p-4 rounded-xl border border-border bg-secondary/15 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-foreground flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-primary" />
                <span>3. Granular Access Controls &amp; Overrides</span>
              </div>
              <span className="text-[10px] text-muted-foreground">{roleMeta.label} Policy</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {[
                {
                  key: 'show_purchase_cost_profit' as const,
                  label: 'Show Purchase Cost & Profit Margins',
                },
                {
                  key: 'allow_delete_void_bills' as const,
                  label: 'Allow Bill Deletion / Void',
                },
                {
                  key: 'allow_backdated_entries' as const,
                  label: 'Allow Backdated Entries',
                },
                {
                  key: 'allow_data_export_backup' as const,
                  label: 'Allow Data Export & Backup',
                },
                {
                  key: 'allow_online_store_whatsapp' as const,
                  label: 'Allow Online Store & WhatsApp Broadcast',
                },
              ].map((perm) => (
                <label
                  key={perm.key}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-background/70 cursor-pointer"
                >
                  <span className="text-[11px] font-medium text-foreground">{perm.label}</span>
                  <input
                    type="checkbox"
                    disabled={isEditingOwner}
                    checked={Boolean(customPerms[perm.key])}
                    onChange={(e) =>
                      setCustomPerms((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                    }
                    className="w-4 h-4 accent-primary cursor-pointer"
                  />
                </label>
              ))}

              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-border bg-background/70">
                <span className="text-[11px] font-medium text-foreground">Max Line Discount (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={isEditingOwner}
                  value={Number(customPerms.max_discount_percent ?? 0)}
                  onChange={(e) =>
                    setCustomPerms((prev) => ({
                      ...prev,
                      max_discount_percent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                    }))
                  }
                  className="w-20 px-2 py-1 rounded-lg border border-border bg-background text-xs font-mono text-right"
                />
              </div>
            </div>

            {/* Live Base Role Module Reference */}
            <div className="pt-2 border-t border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Base Role Modules
                </div>
                {roleMeta.allowedModules.slice(0, 3).map((item) => (
                  <div key={item} className="flex items-start gap-1.5 text-muted-foreground">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  Restricted Modules
                </div>
                {roleMeta.lockedModules.length === 0 ? (
                  <div className="text-muted-foreground">None — full master access</div>
                ) : (
                  roleMeta.lockedModules.slice(0, 3).map((item) => (
                    <div key={item} className="flex items-start gap-1.5 text-muted-foreground">
                      <Lock className="w-3 h-3 text-rose-500 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="font-bold bg-primary text-primary-foreground">
              {saving ? 'Saving...' : editingUser ? 'Save Account & Credentials' : `Create ${roleMeta.label}`}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
