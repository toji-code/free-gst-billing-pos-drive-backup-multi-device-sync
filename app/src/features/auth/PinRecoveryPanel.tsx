import React, { useEffect, useState } from 'react';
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

interface PinRecoveryPanelProps {
  securityStatus?: SecurityStatusSnapshot | null;
  defaultDisableLockInstead?: boolean;
  onCancel: () => void;
  onRecovered: (status?: SecurityStatusSnapshot) => void | Promise<void>;
}

type RecoveryMethodTab = 'TOTP' | 'GOOGLE' | 'QUESTIONS' | 'BGSKEY' | 'OS_ADMIN';

export const PinRecoveryPanel: React.FC<PinRecoveryPanelProps> = ({
  securityStatus,
  defaultDisableLockInstead = false,
  onCancel,
  onRecovered,
}) => {
  const [tab, setTab] = useState<RecoveryMethodTab>('TOTP');
  const [totpCode, setTotpCode] = useState('');
  const [answers, setAnswers] = useState<[string, string, string]>(['', '', '']);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [disableLockInstead, setDisableLockInstead] = useState(Boolean(defaultDisableLockInstead));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [osAdminInfo, setOsAdminInfo] = useState<{
    platform: string;
    hostname: string;
    username: string;
    qualifiedUsername: string;
  } | null>(null);

  useEffect(() => {
    window.api
      ?.getOsAdminInfo?.()
      .then((res) => {
        if (res?.success) {
          setOsAdminInfo(res);
        }
      })
      .catch(() => undefined);
  }, []);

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
    <div className="w-full max-w-[480px] bg-white border border-slate-200/90 rounded-[28px] shadow-[0_24px_64px_-16px_rgba(220,38,38,0.16),0_6px_20px_-4px_rgba(15,23,42,0.06)] overflow-hidden text-left text-slate-900">
      <div className="bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#B91C1C] px-6 py-4 text-white flex items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold flex items-center gap-2">
            <KeyRound className="w-4 h-4" />
            4-Layer PIN &amp; Lock Recovery
          </h3>
          <p className="text-[11px] text-rose-100/95 mt-0.5">
            Verify identity using any enrolled recovery method below
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-xl border border-white/25 cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
      </div>

      <div className="p-6 space-y-4">
        {/* Layer Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {tabItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setError(null);
              }}
              className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border transition-all flex items-center justify-center gap-1.5 text-center cursor-pointer ${
                tab === item.id
                  ? 'border-[#DC2626] bg-red-50 text-[#DC2626] shadow-xs'
                  : 'border-slate-200 bg-slate-50/70 text-slate-600 hover:border-red-200 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {tab === 'TOTP' && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <p className="text-xs font-bold text-slate-900">
                Layer 1: Mobile Authenticator TOTP (Offline)
              </p>
              <p className="text-[11px] text-slate-500">
                Enter the current 6-digit code from Google / Microsoft Authenticator or Authy.
              </p>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full h-11 px-3 text-center text-xl tracking-[0.4em] font-mono bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
              />
            </div>
          )}

          {tab === 'GOOGLE' && (
            <div className="p-3.5 rounded-2xl bg-red-50/60 border border-red-200 space-y-1.5">
              <p className="text-xs font-bold text-slate-900">
                Layer 2: Google Account Re-Verification
              </p>
              <p className="text-[11px] text-slate-600">
                Opens your default browser to verify ownership via Google OAuth PKCE.
              </p>
            </div>
          )}

          {tab === 'QUESTIONS' && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <p className="text-xs font-bold text-slate-900">
                Layer 3A: 3 Offline Security Questions
              </p>
              {questions.slice(0, 3).map((q, idx) => (
                <div key={idx} className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 block">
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
                    placeholder={`Answer #${idx + 1}`}
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                  />
                </div>
              ))}
            </div>
          )}

          {tab === 'BGSKEY' && (
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              <p className="text-xs font-bold text-slate-900">
                Layer 3B: Master <span className="font-mono text-[#DC2626]">.bgskey</span> Recovery File
              </p>
              <p className="text-[11px] text-slate-600">
                Click the button below to select your saved <span className="font-mono">.bgskey</span> recovery key file.
              </p>
            </div>
          )}

          {tab === 'OS_ADMIN' && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2">
              <p className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Layer 4: Emergency OS Administrator Rescue
              </p>
              {osAdminInfo?.qualifiedUsername && (
                <div className="px-2.5 py-1.5 rounded-xl bg-white border border-amber-300/80 text-[11px] font-bold text-slate-900 flex items-center justify-between gap-2">
                  <span>Detected System Account:</span>
                  <span className="font-mono text-[#DC2626] select-all">{osAdminInfo.qualifiedUsername}</span>
                </div>
              )}
              <p className="text-[11px] text-amber-900/85 leading-relaxed">
                Enter your Windows local account password (or Microsoft Account password if linked to Windows login) in the system prompt.
              </p>
            </div>
          )}

          {/* New PIN or Disable Lock choice */}
          <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={disableLockInstead}
                onChange={(e) => setDisableLockInstead(e.target.checked)}
                className="rounded border-slate-300 accent-[#DC2626]"
              />
              <span>Disable PIN Security Lock completely after verification</span>
            </label>

            {!disableLockInstead && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-slate-600 font-semibold block mb-1">
                    New PIN (4–8 digits)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="New PIN"
                    className="w-full h-9 px-3 text-sm font-mono tracking-widest bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-600 font-semibold block mb-1">
                    Confirm New PIN
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="Re-enter"
                    className="w-full h-9 px-3 text-sm font-mono tracking-widest bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                  />
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium">
              {error}
            </div>
          )}
          {info && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {info}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-xs font-bold shadow-lg shadow-red-600/25 transition-all cursor-pointer"
          >
            {busy
              ? 'Verifying Identity...'
              : tab === 'GOOGLE'
                ? 'Verify with Google & Unlock'
                : tab === 'BGSKEY'
                  ? 'Choose .bgskey File & Unlock'
                  : tab === 'OS_ADMIN'
                    ? 'Verify OS Admin & Unlock'
                    : 'Verify & Unlock Workspace'}
          </button>
        </form>
      </div>
    </div>
  );
};
