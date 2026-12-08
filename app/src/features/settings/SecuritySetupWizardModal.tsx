import React, { useEffect, useState } from 'react';
import {
  Smartphone,
  FileKey2,
  ShieldAlert,
  CheckCircle2,
  Copy,
  Download,
  Lock,
  ArrowRight,
  ArrowLeft,
  X,
} from 'lucide-react';
import { SecurityStatusSnapshot } from '../../types/user';
import { Button } from '../../components/ui/button';
import { ModernSelect } from '../../components/common/ModernSelect';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

interface SecuritySetupWizardModalProps {
  isOpen: boolean;
  mode: 'APP_LOCK' | 'MULTI_USER_STAFF';
  onClose: () => void;
  onActivated: (status: SecurityStatusSnapshot) => void | Promise<void>;
}

const DEFAULT_QUESTION_PRESETS = [
  "What was your childhood pet's name?",
  'What is the name of the town where you grew up?',
  'What was the name of your first school?',
  'What is your favorite family recipe or dish?',
  'In what city did your business first open?',
  "What is your mother's maiden middle name?",
];

export const SecuritySetupWizardModal: React.FC<SecuritySetupWizardModalProps> = ({
  isOpen,
  mode,
  onClose,
  onActivated,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [idleLockMins, setIdleLockMins] = useState<number>(15);

  // Step 1: TOTP
  const [totpSecret, setTotpSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpVerified, setTotpVerified] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Step 2: 3 Security Questions + .bgskey
  const [q1, setQ1] = useState(DEFAULT_QUESTION_PRESETS[0]);
  const [a1, setA1] = useState('');
  const [q2, setQ2] = useState(DEFAULT_QUESTION_PRESETS[1]);
  const [a2, setA2] = useState('');
  const [q3, setQ3] = useState(DEFAULT_QUESTION_PRESETS[2]);
  const [a3, setA3] = useState('');
  const [recoveryKeyHash, setRecoveryKeyHash] = useState('');
  const [savedKeyPath, setSavedKeyPath] = useState('');

  // Step 3: Consent
  const [consentChecked, setConsentChecked] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canDismissWizard = isOpen && step === 1 && !totpVerified && !busy;
  useEscapeKeyDismiss(canDismissWizard, onClose);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setPin('');
    setConfirmPin('');
    setTotpCode('');
    setTotpVerified(false);
    setRecoveryKeyHash('');
    setSavedKeyPath('');
    setConsentChecked(false);
    setError(null);
    setA1('');
    setA2('');
    setA3('');

    void (async () => {
      try {
        const res = await window.api.beginTotpSetup();
        if (res.success && res.secret) {
          setTotpSecret(res.secret);
          setQrDataUrl(res.qrDataUrl || '');
        } else {
          setError(res.error || 'Could not initialize Authenticator QR.');
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to generate TOTP secret.');
      }
    })();
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const handleVerifyTotp = async () => {
    setError(null);
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError('Enter the 6-digit code shown in your Authenticator app.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.api.verifyTotpCode({
        secret: totpSecret,
        code: totpCode.trim(),
      });
      if (res.success && res.valid) {
        setTotpVerified(true);
      } else {
        setTotpVerified(false);
        setError('Code did not match (checked ±60s window). Please check device clock & retry.');
      }
    } catch (err: any) {
      setError(err?.message || 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep1Next = () => {
    setError(null);
    if (!/^\d{4,8}$/.test(pin.trim())) {
      setError('Enter a numeric 4 to 8 digit PIN.');
      return;
    }
    if (pin.trim() !== confirmPin.trim()) {
      setError('PIN and Confirm PIN do not match.');
      return;
    }
    if (!totpVerified) {
      setError('Verify your 6-digit Authenticator App code before proceeding.');
      return;
    }
    setStep(2);
  };

  const handleSaveRecoveryKey = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await window.api.saveRecoveryKeyFile({
        mode,
        totpSecret,
      });
      if (res.canceled) {
        setError('Saving the .bgskey Recovery Key file is mandatory to unlock Step 3.');
      } else if (res.success && res.recoveryKeyHash) {
        setRecoveryKeyHash(res.recoveryKeyHash);
        setSavedKeyPath(res.filePath || 'Saved (.bgskey)');
      } else {
        setError(res.error || 'Could not save .bgskey file.');
      }
    } catch (err: any) {
      setError(err?.message || 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStep2Next = () => {
    setError(null);
    const qs = [
      { q: q1.trim(), a: a1.trim() },
      { q: q2.trim(), a: a2.trim() },
      { q: q3.trim(), a: a3.trim() },
    ];
    if (qs.some((x) => x.q.length < 4 || x.a.length < 2)) {
      setError('Choose and answer all 3 Security Questions (minimum 2 characters per answer).');
      return;
    }
    if (new Set(qs.map((x) => x.q.toLowerCase())).size < 3) {
      setError('All 3 Security Questions must be distinct.');
      return;
    }
    if (!recoveryKeyHash) {
      setError('Click "Download Recovery Key (.bgskey)" and save the file before proceeding.');
      return;
    }
    setStep(3);
  };

  const handleActivate = async () => {
    setError(null);
    if (!consentChecked) {
      setError('You must check the acknowledgment consent box to activate Security Lock.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.api.activateSecurityMode({
        mode,
        pin: pin.trim(),
        idleLockMins: mode === 'APP_LOCK' ? idleLockMins : 0,
        totpSecret,
        totpCode: totpCode.trim(),
        questions: [
          { question: q1.trim(), answer: a1.trim() },
          { question: q2.trim(), answer: a2.trim() },
          { question: q3.trim(), answer: a3.trim() },
        ],
        recoveryKeyHash,
        consentAccepted: true,
      });
      if (!res.success || !res.status) {
        setError(res.error || 'Could not activate security lock.');
        setBusy(false);
        return;
      }
      await onActivated(res.status);
    } catch (err: any) {
      setError(err?.message || 'Activation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && canDismissWizard) onClose();
      }}
      className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl bg-card border border-border rounded-3xl shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-4 bg-secondary/40 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                {mode === 'APP_LOCK'
                  ? 'Enable App Lock (Device-Only PIN) — Mandatory 3-Step Setup'
                  : 'Enable Multi-User Staff PIN — Mandatory 3-Step Setup'}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Step {step} of 3 • Offline-proof 4-layer recovery enrollment required before locking
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground p-1 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="grid grid-cols-3 border-b border-border text-[11px] font-semibold">
          {[
            { num: 1, label: '1. PIN & Authenticator' },
            { num: 2, label: '2. Questions & .bgskey' },
            { num: 3, label: '3. Liability Consent' },
          ].map((item) => (
            <div
              key={item.num}
              className={`py-2 text-center border-b-2 transition-colors ${
                step === item.num
                  ? 'border-primary text-primary bg-primary/5'
                  : step > item.num
                    ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : 'border-transparent text-muted-foreground'
              }`}
            >
              {item.label}
            </div>
          ))}
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* STEP 1 */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    {mode === 'APP_LOCK' ? 'Set App Lock PIN (4–8 digits) *' : 'Set Master Owner PIN (4–8 digits) *'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="4–8 digits"
                    className="w-full h-10 px-3 font-mono tracking-widest bg-secondary/40 border border-border rounded-xl text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Confirm PIN *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="Re-enter PIN"
                    className="w-full h-10 px-3 font-mono tracking-widest bg-secondary/40 border border-border rounded-xl text-foreground"
                  />
                </div>
              </div>

              {mode === 'APP_LOCK' && (
                <div>
                  <label className="text-xs font-semibold text-foreground block mb-1">
                    Idle Auto-Lock Timeout
                  </label>
                  <ModernSelect
                    value={idleLockMins}
                    onChange={(e) => setIdleLockMins(Number(e.target.value))}
                    className="w-full h-9 px-3 text-xs bg-secondary/40 border border-border rounded-xl text-foreground"
                  >
                    <option value={0}>Startup only (Never lock while idle)</option>
                    <option value={5}>Lock after 5 minutes of inactivity</option>
                    <option value={15}>Lock after 15 minutes of inactivity</option>
                    <option value={30}>Lock after 30 minutes of inactivity</option>
                  </ModernSelect>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-secondary/30 border border-border flex flex-col sm:flex-row items-center gap-4">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="TOTP Authenticator QR Code"
                    className="w-36 h-36 rounded-xl bg-white p-2 border border-border shrink-0"
                  />
                ) : (
                  <div className="w-36 h-36 rounded-xl bg-secondary animate-pulse shrink-0" />
                )}

                <div className="flex-1 space-y-2.5 text-left">
                  <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Smartphone className="w-4 h-4 text-primary" />
                    Mandatory Mobile Authenticator Pairing (RFC 6238 TOTP)
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Scan this QR code in Google Authenticator, Microsoft Authenticator, or Authy. Works 100% offline!
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="px-2 py-1 rounded bg-background border border-border text-[11px] font-mono select-all truncate max-w-[230px]">
                      {totpSecret || 'Loading...'}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        if (!totpSecret) return;
                        void navigator.clipboard.writeText(totpSecret);
                        setCopiedSecret(true);
                        window.setTimeout(() => setCopiedSecret(false), 1800);
                      }}
                      className="text-[11px] px-2 py-1 rounded border border-border hover:bg-secondary flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedSecret ? 'Copied' : 'Copy'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => {
                        setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                        setTotpVerified(false);
                      }}
                      placeholder="6-digit code"
                      className="w-32 h-9 px-3 text-center font-mono tracking-widest bg-background border border-border rounded-lg text-sm"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={busy || totpCode.length !== 6}
                      onClick={() => void handleVerifyTotp()}
                      variant={totpVerified ? 'primary' : 'secondary'}
                    >
                      {totpVerified ? 'Verified ✓' : 'Verify Code'}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="space-y-3">
                <p className="text-xs font-bold text-foreground">
                  Configure 3 Offline Security Questions (Case-Insensitive Salted SHA-256)
                </p>
                {[
                  { idx: 1, q: q1, setQ: setQ1, a: a1, setA: setA1 },
                  { idx: 2, q: q2, setQ: setQ2, a: a2, setA: setA2 },
                  { idx: 3, q: q3, setQ: setQ3, a: a3, setA: setA3 },
                ].map((item) => (
                  <div key={item.idx} className="p-3 rounded-xl bg-secondary/30 border border-border space-y-2">
                    <ModernSelect
                      value={item.q}
                      onChange={(e) => item.setQ(e.target.value)}
                      className="w-full h-8 px-2.5 text-xs bg-background border border-border rounded-lg text-foreground"
                    >
                      {DEFAULT_QUESTION_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </ModernSelect>
                    <input
                      type="text"
                      value={item.a}
                      onChange={(e) => item.setA(e.target.value)}
                      placeholder={`Answer #${item.idx}...`}
                      className="w-full h-9 px-3 text-xs bg-background border border-border rounded-lg text-foreground"
                    />
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-2xl border border-primary/30 bg-primary/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <FileKey2 className="w-4 h-4 text-primary" />
                    Mandatory Recovery Key File (.bgskey)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {savedKeyPath
                      ? `Saved cleanly: ${savedKeyPath}`
                      : 'Save this signed key to USB, Desktop, or Google Drive before continuing.'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleSaveRecoveryKey()}
                  className="shrink-0 flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  {recoveryKeyHash ? 'Saved ✓ (Re-save)' : 'Download .bgskey'}
                </Button>
              </div>
            </div>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
                <h4 className="text-sm font-bold text-amber-700 dark:text-amber-300 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  Critical Security &amp; Data Recovery Warning
                </h4>
                <p className="text-xs text-foreground leading-relaxed">
                  <strong>Your Security Is Completely Local &amp; Private:</strong> All PINs, passwords, security answers, and TOTP secrets are encrypted strictly on this device using hardware-bound OS encryption and cryptographic hashing. BGS Billing Software has <strong>no central password server</strong> and <strong>cannot remotely unlock or reset</strong> a locked database on your behalf.
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Your 4 recovery protections — <strong>(1) Authenticator App (TOTP)</strong>, <strong>(2) Linked Google Account</strong>, <strong>(3) 3 Security Questions &amp; .bgskey Recovery File</strong>, and <strong>(4) OS Administrator Verification</strong> — are now enrolled.
                </p>
              </div>

              <label className="p-3.5 rounded-xl border border-border bg-secondary/30 flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 rounded border-border"
                />
                <span className="text-xs font-medium text-foreground leading-relaxed">
                  I understand that BGS Billing encrypts my lock credentials locally on my device and never stores my PIN or passwords on external servers. I have paired my Authenticator App, saved my <span className="font-mono">.bgskey</span> recovery file, and answered my security questions safely.
                </span>
              </label>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-secondary/30 border-t border-border flex items-center justify-between gap-2">
          {step > 1 ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setError(null);
                setStep((s) => (s === 3 ? 2 : 1));
              }}
              className="text-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1" />
              Previous
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={onClose} className="text-xs">
              Cancel
            </Button>
          )}

          {step === 1 && (
            <Button type="button" onClick={handleStep1Next} className="text-xs">
              Continue to Step 2
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          )}
          {step === 2 && (
            <Button type="button" onClick={handleStep2Next} className="text-xs">
              Continue to Consent (Step 3)
              <ArrowRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          )}
          {step === 3 && (
            <Button
              type="button"
              disabled={busy || !consentChecked}
              onClick={() => void handleActivate()}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
              {busy
                ? 'Enabling Lock...'
                : mode === 'APP_LOCK'
                  ? 'Activate Device App Lock'
                  : 'Activate Multi-User Staff PIN'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
