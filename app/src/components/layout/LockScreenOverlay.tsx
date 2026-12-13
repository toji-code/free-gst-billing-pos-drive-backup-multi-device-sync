import React, { useEffect, useState } from 'react';
import { Lock, Unlock, ShieldAlert, HelpCircle, Users, Delete, ChevronRight } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { PinRecoveryPanel } from '../../features/auth/PinRecoveryPanel';
import { LockLoginBottomStrip } from './LockLoginBottomStrip';

const getMonogram = (name?: string) => {
  const words = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] || 'U').slice(0, 2).toUpperCase();
};

export const LockScreenOverlay: React.FC = () => {
  const {
    isLocked,
    currentUser,
    users,
    securityStatus,
    lockMode,
    loadUsers,
    unlockTerminalSession,
    completeRecoveryUnlock,
  } = useAuthStore();
  const [pin, setPin] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<number>(0);
  const [unlockAsOwner, setUnlockAsOwner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);

  useEffect(() => {
    if (isLocked) {
      setPin('');
      setError(null);
      setShowRecovery(false);
      setUnlockAsOwner(false);
      setSelectedUserId(currentUser?.user_id || users[0]?.user_id || 0);
      void loadUsers();
    }
  }, [isLocked, currentUser?.user_id]);

  useEffect(() => {
    if (!selectedUserId && users.length > 0) {
      setSelectedUserId(currentUser?.user_id || users[0].user_id);
    }
  }, [users, selectedUserId, currentUser?.user_id]);

  if (!isLocked) return null;

  const effectiveMode = securityStatus?.activeMode || lockMode;
  const isGlobalFreeze = securityStatus?.policyLockMode === 'GLOBAL_FREEZE';
  const isStaffMode =
    !isGlobalFreeze &&
    (securityStatus?.policyLockMode === 'MULTI_USER_PIN' || effectiveMode === 'MULTI_USER_STAFF');
  const activeUsers = users.filter((u) => Number(u.is_active) === 1);
  const selectedUser =
    activeUsers.find((u) => u.user_id === selectedUserId) ||
    activeUsers[0] ||
    currentUser ||
    null;

  const handleUnlock = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const candidatePin = pin;
    setIsVerifying(true);
    setPin('');
    setError(null);

    const res = await unlockTerminalSession({
      userId: selectedUser?.user_id,
      asOwner: !isStaffMode || unlockAsOwner,
      pin: candidatePin,
    });
    if (!res.success) {
      setError(res.error || 'Incorrect PIN. Please try again.');
      setPin('');
    }
    setIsVerifying(false);
  };

  const backdropStyle: React.CSSProperties = {
    backgroundImage: [
      'radial-gradient(circle at 85% 12%, rgba(220, 38, 38, 0.08), transparent 42%)',
      'radial-gradient(circle at 12% 88%, rgba(225, 29, 72, 0.06), transparent 44%)',
      'linear-gradient(to right, rgba(226, 232, 240, 0.45) 1px, transparent 1px)',
      'linear-gradient(to bottom, rgba(226, 232, 240, 0.45) 1px, transparent 1px)',
    ].join(', '),
    backgroundSize: '100% 100%, 100% 100%, 28px 28px, 28px 28px',
  };

  if (showRecovery) {
    return (
      <div
        className="fixed inset-0 z-[9500] flex items-center justify-center bg-[#FAFAFC] p-6 overflow-y-auto"
        style={backdropStyle}
      >
        <div className="w-full max-w-[480px] my-auto">
          <PinRecoveryPanel
            securityStatus={securityStatus}
            onCancel={() => setShowRecovery(false)}
            onRecovered={async (status) => {
              setShowRecovery(false);
              setPin('');
              setError(null);
              await completeRecoveryUnlock(status);
            }}
          />
        </div>
        <LockLoginBottomStrip />
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[9500] flex items-center justify-center bg-[#FAFAFC] animate-in fade-in-50 duration-200 p-4 overflow-y-auto"
      style={backdropStyle}
    >
      <div className="w-full max-w-[440px] my-auto bg-white border border-slate-200/90 rounded-[28px] shadow-[0_24px_64px_-16px_rgba(220,38,38,0.16),0_6px_20px_-4px_rgba(15,23,42,0.06)] overflow-hidden animate-in zoom-in-95 duration-150">
        {/* Vibrant Crimson Lock Header */}
        <div className="relative bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#B91C1C] px-6 py-5 text-white overflow-hidden">
          <div className="pointer-events-none absolute -right-8 -top-8 w-28 h-28 rounded-full bg-white/10" />
          <div className="relative flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-white/90">
                BGS Security Lock
              </div>
              <h2 className="text-lg font-extrabold tracking-tight text-white truncate">
                {isGlobalFreeze
                  ? 'Global Company Lockdown Active'
                  : isStaffMode
                    ? 'Switch User / Terminal Locked'
                    : 'App Locked'}
              </h2>
              <p className="text-[11.5px] text-rose-100/95 truncate">
                {isGlobalFreeze
                  ? 'Locked across all synced PCs — Master Owner PIN required'
                  : isStaffMode
                    ? `Active: ${currentUser?.username || 'Staff'} (${currentUser?.role || 'OWNER'})`
                    : 'Enter your device App Lock PIN to resume billing'}
              </p>
            </div>
          </div>
        </div>

        {/* Crisp White Card Body */}
        <div className="p-6 space-y-4 text-slate-900">
          {(securityStatus?.clockTampered || securityStatus?.offlineLeaseInvalid || isGlobalFreeze) && (
            <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#DC2626]" />
              <span>
                {securityStatus?.clockTampered
                  ? 'System clock rollback detected while validating security lease. Restore device time or reconnect to Host PC, then unlock with Owner PIN.'
                  : securityStatus?.offlineLeaseInvalid
                    ? `Offline sync lease (${securityStatus.offlineLeaseReason || 'EXPIRED'}). Reconnect to Host PC / Google Drive Sync or unlock with Owner PIN.`
                    : 'Global Company Lockdown was triggered across all connected devices. Enter the Master Owner PIN or recover via verified Owner Google account.'}
              </span>
            </div>
          )}

          {isStaffMode && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#DC2626]" />
                  {unlockAsOwner ? 'Owner Override Unlock' : 'Select Profile to Unlock Terminal'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setUnlockAsOwner((v) => !v);
                    setError(null);
                    setPin('');
                  }}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors cursor-pointer ${
                    unlockAsOwner
                      ? 'bg-[#DC2626] text-white border-[#DC2626]'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:border-red-300'
                  }`}
                >
                  {unlockAsOwner ? 'Back to Staff Profiles' : 'Unlock as Owner'}
                </button>
              </div>
              {!unlockAsOwner && activeUsers.length > 0 && (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                  {activeUsers.map((u) => {
                    const active = selectedUser?.user_id === u.user_id;
                    return (
                      <button
                        key={u.user_id}
                        type="button"
                        onClick={() => {
                          setSelectedUserId(u.user_id);
                          setUnlockAsOwner(false);
                          setError(null);
                        }}
                        className={`w-full p-2.5 rounded-2xl border text-left transition-all flex items-center justify-between gap-2.5 cursor-pointer ${
                          active
                            ? 'border-[#DC2626] bg-red-50/60 ring-2 ring-red-500/15'
                            : 'border-slate-200 bg-white hover:border-red-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl font-extrabold text-[11px] flex items-center justify-center shrink-0 ${
                              active ? 'bg-[#DC2626] text-white' : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {getMonogram(u.username)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">{u.username}</div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {u.role}
                              {!u.has_pin && !u.has_password ? ' • 1-Click Unlock' : ''}
                            </div>
                          </div>
                        </div>
                        {active ? (
                          <span className="px-2 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-bold">
                            Selected
                          </span>
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <form onSubmit={handleUnlock} className="space-y-3.5">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
              <input
                type="password"
                inputMode="numeric"
                maxLength={12}
                autoFocus
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value.slice(0, 12));
                  setError(null);
                }}
                placeholder={
                  unlockAsOwner || !isStaffMode
                    ? 'Enter Master Owner PIN'
                    : selectedUser && !selectedUser.has_pin && !selectedUser.has_password
                      ? `No PIN set — click Unlock for ${selectedUser.username}`
                      : `Enter PIN for ${selectedUser?.username || 'user'}`
                }
                className="w-full h-11 text-center text-xl tracking-[0.4em] font-mono bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
              />
            </div>

            {!isStaffMode && (
              <div className="grid grid-cols-3 gap-2">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    onClick={() => {
                      if (pin.length < 8) setPin((p) => p + digit);
                      setError(null);
                    }}
                    className="h-10 rounded-xl border border-slate-200 bg-white hover:border-red-300 hover:bg-red-50/40 active:scale-95 text-sm font-extrabold text-slate-800 transition-all cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setPin('');
                    setError(null);
                  }}
                  className="h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-600 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (pin.length < 8) setPin((p) => p + '0');
                    setError(null);
                  }}
                  className="h-10 rounded-xl border border-slate-200 bg-white hover:border-red-300 hover:bg-red-50/40 active:scale-95 text-sm font-extrabold text-slate-800 transition-all cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPin((p) => p.slice(0, -1));
                    setError(null);
                  }}
                  aria-label="Backspace"
                  className="h-10 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                >
                  <Delete className="w-4 h-4" />
                </button>
              </div>
            )}

            {error && (
              <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-2.5 flex items-center justify-center gap-1.5 font-medium">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={
                isVerifying ||
                (!pin &&
                  (unlockAsOwner ||
                    !isStaffMode ||
                    Boolean(selectedUser?.has_pin || selectedUser?.has_password)))
              }
              className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-red-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Unlock className="w-4 h-4" />
              {isVerifying
                ? 'Verifying...'
                : unlockAsOwner
                  ? 'Unlock as Master Owner'
                  : isStaffMode && selectedUser
                    ? `Unlock as ${selectedUser.username}`
                    : 'Unlock Terminal'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => setShowRecovery(true)}
            className="w-full py-1 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Forgot PIN? (4-Layer Recovery)
          </button>
        </div>
      </div>
      <LockLoginBottomStrip />
    </div>
  );
};
