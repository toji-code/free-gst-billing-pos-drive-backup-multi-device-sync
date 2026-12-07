import React, { useState } from 'react';
import {
  Smartphone,
  Globe,
  HelpCircle,
  FileKey2,
  ShieldAlert,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
} from 'lucide-react';
import { SecurityStatusSnapshot } from '../../types/user';
import { Button } from '../../components/ui/button';

interface PinRecoveryPanelProps {
  securityStatus?: SecurityStatusSnapshot | null;
  onCancel: () => void;
  onRecovered: (status?: SecurityStatusSnapshot) => void | Promise<void>;
}

type RecoveryMethodTab = 'TOTP' | 'GOOGLE' | 'QUESTIONS' | 'BGSKEY' | 'OS_ADMIN';

export const PinRecoveryPanel: React.FC<PinRecoveryPanelProps> = ({
  securityStatus,
  onCancel,
  onRecovered,
}) => {
  const [tab, setTab] = useState<RecoveryMethodTab>('TOTP');
  const [totpCode, setTotpCode] = useState('');
  const [answers, setAnswers] = useState<[string, string, string]>(['', '', '']);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [disableLockInstead, setDisableLockInstead] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const questions =
    securityStatus?.questionsList && securityStatus.questionsList.length >= 3
      ? securityStatus.questionsList
      : [
          'Security Question #1',
          'Security Question #2',
          'Security Question #3',
        ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (!disableLockInstead) {
      if (!/^\d{4,8}$/.test(newPin.trim())) {
        setError('Enter a new 4 to 8 digit PIN (or choose "Unlock & Disable Security Lock").');
        return;
      }
      if (newPin.trim() !== confirmPin.trim()) {
        setError('New PIN and Confirm PIN do not match.');
        return;
      }
    }

    if (tab === 'TOTP' && !/^\d{6}$/.test(totpCode.trim())) {
      setError('Enter the 6-digit code from your Authenticator App.');
      return;
    }
    if (tab === 'QUESTIONS' && answers.some((a) => a.trim().length < 2)) {
      setError('Please answer all 3 Security Questions.');
      return;
    }

    setBusy(true);
    try {
      const res = await window.api.verifyRecoveryAndResetPin({
        method: tab,
        code: tab === 'TOTP' ? totpCode.trim() : undefined,
        answers: tab === 'QUESTIONS' ? answers : undefined,
        newPin: disableLockInstead ? undefined : newPin.trim(),
        disableLockAfterVerify: disableLockInstead,
      });

      if (!res.success) {
        setError(res.error || 'Recovery verification failed.');
        setBusy(false);
        return;
      }

      setInfo(
        disableLockInstead
          ? 'Identity verified — Security Lock disabled.'
          : 'Identity verified — New PIN saved!'
      );
      await onRecovered(res.status);
    } catch (err: any) {
      setError(err?.message || 'Recovery verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const tabItems: Array<{ id: RecoveryMethodTab; label: string; icon: React.ReactNode }> = [
    { id: 'TOTP', label: '1. Authenticator App', icon: <Smartphone className="w-3.5 h-3.5" /> },
    { id: 'GOOGLE', label: '2. Google Sign-In', icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'QUESTIONS', label: '3A. Security Qs', icon: <HelpCircle className="w-3.5 h-3.5" /> },
    { id: 'BGSKEY', label: '3B. .bgskey File', icon: <FileKey2 className="w-3.5 h-3.5" /> },
    { id: 'OS_ADMIN', label: '4. OS Admin Rescue', icon: <ShieldAlert className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="w-full max-w-xl bg-card border border-border rounded-2xl shadow-2xl p-6 space-y-5 text-left">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-primary" />
            4-Layer PIN &amp; Lock Recovery
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Verify ownership using any of your 4 enrolled local recovery layers to reset your PIN offline or online.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground px-2.5 py-1.5 rounded-lg border border-border"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
      </div>

      {/* Layer Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        {tabItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setTab(item.id);
              setError(null);
            }}
            className={`px-2 py-2 rounded-xl text-[11px] font-semibold border transition-all flex flex-col items-center gap-1 text-center cursor-pointer ${
              tab === item.id
                ? 'border-primary bg-primary/10 text-primary shadow-sm'
                : 'border-border bg-secondary/30 text-muted-foreground hover:text-foreground'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {tab === 'TOTP' && (
          <div className="p-3.5 rounded-xl bg-secondary/30 border border-border space-y-2">
            <p className="text-xs font-semibold text-foreground">
              Layer 1: Mobile Authenticator TOTP (Offline / No Internet Needed)
            </p>
            <p className="text-[11px] text-muted-foreground">
              Open Google Authenticator, Microsoft Authenticator, or Authy and enter the current 6-digit code.
            </p>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit TOTP code"
              className="w-full h-10 px-3 text-center text-lg tracking-[0.35em] font-mono bg-background border border-border rounded-xl text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
        )}

        {tab === 'GOOGLE' && (
          <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/20 space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              Layer 2: Google Account Re-Verification
            </p>
            <p className="text-[11px] text-muted-foreground">
              Clicking Verify below opens your default browser to re-authenticate with Google OAuth PKCE. Requires active internet access.
            </p>
          </div>
        )}

        {tab === 'QUESTIONS' && (
          <div className="p-3.5 rounded-xl bg-secondary/30 border border-border space-y-3">
            <p className="text-xs font-semibold text-foreground">
              Layer 3A: 3 Offline Security Questions
            </p>
            {questions.slice(0, 3).map((q, idx) => (
              <div key={idx} className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground block">
                  Q{idx + 1}: {q}
                </label>
                <input
                  type="text"
                  value={answers[idx]}
                  onChange={(e) => {
                    const next: [string, string, string] = [...answers] as [string, string, string];
                    next[idx] = e.target.value;
                    setAnswers(next);
                  }}
                  placeholder={`Answer for Question #${idx + 1}`}
                  className="w-full h-9 px-3 text-xs bg-background border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            ))}
          </div>
        )}

        {tab === 'BGSKEY' && (
          <div className="p-3.5 rounded-xl bg-secondary/30 border border-border space-y-1.5">
            <p className="text-xs font-semibold text-foreground">
              Layer 3B: Master <span className="font-mono">.bgskey</span> Recovery Key File
            </p>
            <p className="text-[11px] text-muted-foreground">
              Click the button below to browse and select your saved <span className="font-mono">.bgskey</span> recovery file.
            </p>
          </div>
        )}

        {tab === 'OS_ADMIN' && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
            <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Layer 4: Emergency OS Administrator Rescue
            </p>
            <p className="text-[11px] text-muted-foreground">
              If your phone, Google access, Security Questions, and <span className="font-mono">.bgskey</span> file are unavailable, verify your Windows/macOS/Linux computer Administrator password to regain access.
            </p>
          </div>
        )}

        {/* New PIN or Disable Lock choice */}
        <div className="p-3.5 rounded-xl border border-border bg-secondary/20 space-y-3">
          <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={disableLockInstead}
              onChange={(e) => setDisableLockInstead(e.target.checked)}
              className="rounded border-border"
            />
            <span>Disable PIN Security Lock completely after verification</span>
          </label>

          {!disableLockInstead && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] text-muted-foreground font-medium block mb-1">
                  New PIN (4–8 digits)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Enter new PIN"
                  className="w-full h-9 px-3 text-sm font-mono tracking-widest bg-background border border-border rounded-lg text-foreground"
                />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground font-medium block mb-1">
                  Confirm New PIN
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  placeholder="Re-enter PIN"
                  className="w-full h-9 px-3 text-sm font-mono tracking-widest bg-background border border-border rounded-lg text-foreground"
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium">
            {error}
          </div>
        )}
        {info && (
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            {info}
          </div>
        )}

        <Button type="submit" disabled={busy} className="w-full h-10 text-xs font-semibold rounded-xl">
          {busy
            ? 'Verifying Identity...'
            : tab === 'GOOGLE'
              ? 'Verify with Google & Unlock'
              : tab === 'BGSKEY'
                ? 'Choose .bgskey File & Unlock'
                : tab === 'OS_ADMIN'
                  ? 'Verify OS Admin & Unlock'
                  : 'Verify & Unlock Workspace'}
        </Button>
      </form>
    </div>
  );
};
