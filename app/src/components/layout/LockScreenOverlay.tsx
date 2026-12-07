import React, { useState } from 'react';
import { Lock, Unlock, ShieldAlert, HelpCircle, Users } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { PinRecoveryPanel } from '../../features/auth/PinRecoveryPanel';
import { Button } from '../ui/button';

export const LockScreenOverlay: React.FC = () => {
  const {
    isLocked,
    currentUser,
    users,
    securityStatus,
    lockMode,
    unlockScreen,
    switchUser,
    completeRecoveryUnlock,
  } = useAuthStore();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);

  if (!isLocked) return null;

  const effectiveMode = securityStatus?.activeMode || lockMode;
  const isStaffMode = effectiveMode === 'MULTI_USER_STAFF';

  const handleUnlock = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsVerifying(true);
    setError(null);

    const success = await unlockScreen(pin);
    if (!success) {
      setError('Incorrect PIN. Please try again.');
      setPin('');
    }
    setIsVerifying(false);
  };

  if (showRecovery) {
    return (
      <div className="fixed inset-0 top-10 z-50 flex items-center justify-center bg-background/95 backdrop-blur-xl p-6 overflow-y-auto">
        <PinRecoveryPanel
          securityStatus={securityStatus}
          onCancel={() => setShowRecovery(false)}
          onRecovered={async (status) => {
            setShowRecovery(false);
            setPin('');
            await completeRecoveryUnlock(status);
          }}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 top-10 z-50 flex items-center justify-center bg-background/95 backdrop-blur-xl animate-in fade-in-50 duration-200 p-4 overflow-y-auto">
      <div className="w-full max-w-md p-8 bg-card border border-border shadow-2xl rounded-3xl text-center space-y-5 animate-in zoom-in-95 duration-150">
        <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto shadow-inner">
          <Lock className="w-8 h-8" />
        </div>

        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground">
            {isStaffMode ? 'Switch User / Terminal Locked' : 'App Locked'}
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            {isStaffMode ? (
              <>
                Session active for <span className="font-semibold text-foreground">{currentUser?.username}</span> (
                <span className="font-mono text-primary font-semibold">{currentUser?.role}</span>)
              </>
            ) : (
              'Enter your device App Lock PIN to resume billing.'
            )}
          </p>
        </div>

        {isStaffMode && users.length > 1 && (
          <div className="space-y-1.5 text-left">
            <p className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Quick Switch Staff Profile
            </p>
            <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
              {users.map((u) => {
                const active = currentUser?.user_id === u.user_id;
                return (
                  <button
                    key={u.user_id}
                    type="button"
                    onClick={async () => {
                      if (u.user_id === currentUser?.user_id) return;
                      if (!u.has_pin && !u.has_password) {
                        await switchUser(u);
                      } else {
                        const ok = await switchUser(u, pin);
                        if (!ok) {
                          setError(`Enter PIN first, then click ${u.username} to switch.`);
                        }
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                      active
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border bg-secondary/40 text-foreground hover:bg-secondary'
                    }`}
                  >
                    <div className="truncate font-medium">{u.username}</div>
                    <div className="text-[10px] text-muted-foreground font-mono">{u.role}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-4">
          <div className="space-y-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              autoFocus
              value={pin}
              onChange={(e) => {
                setPin(e.target.value);
                setError(null);
              }}
              placeholder="Enter PIN to unlock"
              className="w-full h-12 text-center text-xl tracking-widest font-mono bg-secondary/50 border border-border rounded-xl text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
            {error && (
              <p className="text-xs text-destructive flex items-center justify-center gap-1.5 font-medium">
                <ShieldAlert className="w-3.5 h-3.5" />
                {error}
              </p>
            )}
          </div>

          <Button
            type="submit"
            disabled={isVerifying || ((effectiveMode === 'APP_LOCK' || currentUser?.has_pin) && !pin)}
            className="w-full h-11 text-sm font-semibold flex items-center justify-center gap-2 rounded-xl"
          >
            <Unlock className="w-4 h-4" />
            {isVerifying ? 'Verifying...' : 'Unlock Terminal'}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => setShowRecovery(true)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          Forgot PIN? Recover via TOTP / Google / Security Key
        </button>
      </div>
    </div>
  );
};
