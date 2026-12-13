import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  ArrowRight,
  Lock,
  Users,
  ShieldCheck,
  CheckCircle2,
  Laptop,
  Server,
  HardDrive,
  HelpCircle,
  ArrowLeft,
  ChevronRight,
  Delete,
  Sparkles,
  Cloud,
  Wifi,
  Database,
  Loader2,
} from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { getCompanySyncLabel, resolveCompanySyncKind } from '../../utils/company-sync-badge';
import { DiscoveredCloudCompany } from '../../types/sync';
import { User } from '../../types/user';
import { PinRecoveryPanel } from './PinRecoveryPanel';
import { LockLoginBottomStrip } from '../../components/layout/LockLoginBottomStrip';
import { ModernSelect } from '../../components/common/ModernSelect';

const INDIAN_STATES = [
  '01-Jammu & Kashmir',
  '02-Himachal Pradesh',
  '03-Punjab',
  '04-Chandigarh',
  '05-Uttarakhand',
  '06-Haryana',
  '07-Delhi',
  '08-Rajasthan',
  '09-Uttar Pradesh',
  '10-Bihar',
  '11-Sikkim',
  '12-Arunachal Pradesh',
  '13-Nagaland',
  '14-Manipur',
  '15-Mizoram',
  '16-Tripura',
  '17-Meghalaya',
  '18-Assam',
  '19-West Bengal',
  '20-Jharkhand',
  '21-Odisha',
  '22-Chhattisgarh',
  '23-Madhya Pradesh',
  '24-Gujarat',
  '27-Maharashtra',
  '29-Karnataka',
  '30-Goa',
  '32-Kerala',
  '33-Tamil Nadu',
  '36-Telangana',
  '37-Andhra Pradesh',
  '38-Ladakh',
];

const GoogleColorLogo: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#EA4335"
      d="M12 5.04c1.94 0 3.51.79 4.58 1.79l3.15-3.15C17.8 1.88 15.17 1 12 1 7.36 1 3.39 3.66 1.54 7.51l3.67 2.85C6.13 7.32 8.83 5.04 12 5.04z"
    />
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.86-.08-1.69-.22-2.49H12v4.71h6.44a5.5 5.5 0 0 1-2.39 3.61l3.67 2.85c2.15-1.98 3.77-4.91 3.77-8.68z"
    />
    <path
      fill="#FBBC05"
      d="M5.21 14.64A7 7 0 0 1 4.84 12c0-.91.16-1.8.37-2.64L1.54 6.51A11.96 11.96 0 0 0 0 12c0 1.94.46 3.77 1.54 5.49l3.67-2.85z"
    />
    <path
      fill="#34A853"
      d="M12 23c3.24 0 5.95-1.07 7.94-2.9l-3.67-2.85c-1.07.72-2.45 1.15-4.27 1.15-3.17 0-5.87-2.28-6.79-5.32l-3.67 2.85C3.39 20.34 7.36 23 12 23z"
    />
  </svg>
);

const BgsBrandMark: React.FC = () => (
  <div className="w-11 h-11 rounded-2xl bg-white/15 backdrop-blur-xs border border-white/25 flex items-center justify-center shadow-inner shrink-0">
    <svg viewBox="0 0 32 32" className="w-6 h-6 text-white" fill="none">
      <rect x="4" y="4" width="24" height="24" rx="6" stroke="currentColor" strokeWidth="2.2" />
      <path d="M10 11h12M10 16h9M10 21h6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="21" cy="21" r="2.5" fill="currentColor" />
    </svg>
  </div>
);

const getRoleBadge = (role?: string) => {
  switch (role) {
    case 'PRIMARY_HOST':
      return {
        label: 'Primary Host',
        icon: <Server className="w-3 h-3" />,
        className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    case 'SECONDARY_TERMINAL':
      return {
        label: 'Secondary Terminal',
        icon: <Laptop className="w-3 h-3" />,
        className: 'bg-sky-50 text-sky-700 border-sky-200',
      };
    default:
      return {
        label: 'Offline',
        icon: <HardDrive className="w-3 h-3" />,
        className: 'bg-slate-100 text-slate-600 border-slate-200',
      };
  }
};

const getMonogram = (name: string) => {
  const words = String(name || 'B').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] || 'B').slice(0, 2).toUpperCase();
};

export const LoginScreen: React.FC = () => {
  const {
    zeroCompanies,
    needsCompanyPicker,
    companies,
    activeCompany,
    lockMode,
    securityStatus,
    users,
    startupSuggestedUser,
    pending2FA,
    isLoading,
    error,
    pickStartupCompany,
    onboardingCreateCompany,
    onboardingSkip,
    onboardingGoogle,
    verifyAppLockPin,
    loginWithQuickUser,
    verify2FALogin,
    resend2FAEmailOtp,
    cancel2FAChallenge,
    completeRecoveryUnlock,
    checkAuthStatus,
    switcherReturnUser,
    cancelCompanySwitcher,
  } = useAuthStore();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [forceWelcomeScreen, setForceWelcomeScreen] = useState(false);
  const [firmName, setFirmName] = useState('');
  const [firmState, setFirmState] = useState('29-Karnataka');
  const [firmGstin, setFirmGstin] = useState('');
  const [googleStep, setGoogleStep] = useState<{
    email?: string;
    name?: string;
    cloudCompanies: DiscoveredCloudCompany[];
  } | null>(null);
  const [joiningCloudUuid, setJoiningCloudUuid] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [cloudProgress, setCloudProgress] = useState<{
    phase: 'DISCOVERY' | 'LAUNCH';
    title: string;
    subtitle: string;
    targetPercent: number;
    displayPercent: number;
    message: string;
    startedAtMs: number;
  } | null>(null);

  const [appLockPin, setAppLockPin] = useState('');
  const [selectedStaff, setSelectedStaff] = useState<User | null>(null);
  const [staffPin, setStaffPin] = useState('');
  const [twoFaCode, setTwoFaCode] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);

  const [connectedGoogleEmail, setConnectedGoogleEmail] = useState<string | null>(null);

  const visibleCompanies = useMemo(
    () => companies.filter((c) => !c.isFiscalArchive),
    [companies]
  );

  useEffect(() => {
    if (!zeroCompanies && !needsCompanyPicker && !forceWelcomeScreen) return;
    window.api
      ?.getGoogleAuthStatus?.()
      .then((st) => {
        if (st?.isAuthenticated && st.email) {
          setConnectedGoogleEmail(st.email);
        } else {
          setConnectedGoogleEmail(null);
        }
      })
      .catch(() => undefined);
  }, [zeroCompanies, needsCompanyPicker, forceWelcomeScreen]);

  useEffect(() => {
    const unsub = window.api?.onCloudProgress?.((ev) => {
      setCloudProgress((prev) => {
        if (!prev) return prev;
        if (ev.phase !== prev.phase) return prev;
        return {
          ...prev,
          targetPercent: Math.max(prev.targetPercent, Math.min(100, Number(ev.percent || 0))),
          message: ev.message || prev.message,
        };
      });
    });
    return () => unsub?.();
  }, []);

  const isCloudProgressActive = Boolean(cloudProgress);
  useEffect(() => {
    if (!isCloudProgressActive) return;
    const timer = window.setInterval(() => {
      setCloudProgress((prev) => {
        if (!prev) return null;
        if (prev.targetPercent >= 100) {
          if (prev.displayPercent >= 100) return prev;
          return { ...prev, displayPercent: Math.min(100, prev.displayPercent + 5) };
        }
        const softCeiling =
          prev.targetPercent >= 95
            ? 98
            : prev.targetPercent >= 70
              ? 89
              : prev.targetPercent >= 40
                ? 65
                : prev.targetPercent >= 15
                  ? 36
                  : 22;
        const desired = Math.max(prev.targetPercent, Math.min(softCeiling, prev.displayPercent + 0.45));
        const delta = desired - prev.displayPercent;
        const step = delta > 4 ? delta * 0.28 : Math.max(0.25, delta);
        return { ...prev, displayPercent: Math.min(softCeiling, prev.displayPercent + step) };
      });
    }, 50);
    return () => window.clearInterval(timer);
  }, [isCloudProgressActive]);

  const beginCloudProgress = (
    phase: 'DISCOVERY' | 'LAUNCH',
    title: string,
    subtitle: string,
    message: string
  ) => {
    setCloudProgress({
      phase,
      title,
      subtitle,
      targetPercent: 12,
      displayPercent: 4,
      message,
      startedAtMs: Date.now(),
    });
  };

  const finishCloudProgress = async (finalMessage: string) => {
    setCloudProgress((prev) =>
      prev ? { ...prev, targetPercent: 100, displayPercent: 100, message: finalMessage } : null
    );
    await new Promise((r) => setTimeout(r, 220));
  };

  const handleGoogleOnboarding = async (forceReauth = false) => {
    setLocalError(null);
    beginCloudProgress(
      'DISCOVERY',
      'Connecting to Google Drive',
      forceReauth ? 'Switching Google account & scanning workspaces' : 'Scanning your synced cloud workspaces',
      'Verifying Google Drive credentials...'
    );
    try {
      if (!forceReauth) {
        await window.api?.getGoogleAuthStatus?.().catch(() => null);
      }
      const res = await onboardingGoogle(forceReauth);
      if (!res) {
        setCloudProgress(null);
        return;
      }
      await finishCloudProgress('Cloud discovery complete');
      setCloudProgress(null);
      setConnectedGoogleEmail(res.googleUser?.email || connectedGoogleEmail);
      setForceWelcomeScreen(true);
      setShowCreateForm(false);
      setGoogleStep({
        email: res.googleUser?.email,
        name: res.googleUser?.name,
        cloudCompanies: res.cloudCompanies || [],
      });
    } catch {
      setCloudProgress(null);
    }
  };

  const handleJoinCloudCompany = async (
    company: DiscoveredCloudCompany,
    mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST'
  ) => {
    if (joiningCloudUuid) return;
    setLocalError(null);
    setJoiningCloudUuid(company.companyUuid);
    beginCloudProgress(
      'LAUNCH',
      `Opening ${company.companyName}`,
      mode === 'JOIN_TERMINAL' ? 'Joining as synced terminal' : 'Restoring Primary Host workspace',
      'Connecting to company cloud manifest...'
    );
    try {
      const res = await window.api.joinCloudCompany({ company, mode });
      if (!res.success) {
        setCloudProgress(null);
        setLocalError(res.error || 'Could not sync cloud company.');
        setJoiningCloudUuid(null);
        return;
      }
      await finishCloudProgress('Ready — opening dashboard...');
      await checkAuthStatus();
    } catch (err: any) {
      setCloudProgress(null);
      setLocalError(err?.message || 'Cloud sync failed.');
    } finally {
      setJoiningCloudUuid(null);
      setCloudProgress(null);
    }
  };

  const handlePickStartupCompany = async (companyId: string, companyName: string) => {
    if (isLoading || cloudProgress) return;
    setLocalError(null);
    beginCloudProgress(
      'LAUNCH',
      `Opening ${companyName}`,
      'Mounting isolated SQLite accounting workspace',
      'Connecting to company workspace...'
    );
    try {
      const ok = await pickStartupCompany(companyId);
      if (!ok) {
        setCloudProgress(null);
        return;
      }
      await finishCloudProgress('Ready — opening dashboard...');
    } catch {
      setCloudProgress(null);
    } finally {
      setCloudProgress(null);
    }
  };

  const handleCreateOfflineCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!firmName.trim()) {
      setLocalError('Business Name is required.');
      return;
    }
    await onboardingCreateCompany({
      firm_name: firmName.trim(),
      firm_state: firmState,
      firm_gstin_number: firmGstin.trim().toUpperCase(),
      firm_invoice_prefix: 'INV-',
      firm_invoice_number: 1,
      firm_tax_invoice_prefix: 'TAX-',
      firm_business_type: 1,
    });
  };

  const displayError = localError || error;

  useEffect(() => {
    setAppLockPin('');
    setStaffPin('');
    setLocalError(null);
  }, [lockMode, activeCompany?.id]);

  // Ambient Red & Crisp White full-bleed backdrop wrapper (hover top/bottom edges reveal controls)
  const renderBackdrop = (
    content: React.ReactNode,
    wide = false
  ) => (
    <div
      className="fixed inset-0 z-[9500] flex items-center justify-center bg-[#FAFAFC] text-slate-900 py-8 px-4 overflow-y-auto"
      style={{
        backgroundImage: [
          'radial-gradient(circle at 85% 12%, rgba(220, 38, 38, 0.08), transparent 42%)',
          'radial-gradient(circle at 12% 88%, rgba(225, 29, 72, 0.06), transparent 44%)',
          'linear-gradient(to right, rgba(226, 232, 240, 0.45) 1px, transparent 1px)',
          'linear-gradient(to bottom, rgba(226, 232, 240, 0.45) 1px, transparent 1px)',
        ].join(', '),
        backgroundSize: '100% 100%, 100% 100%, 28px 28px, 28px 28px',
      }}
    >
      <div
        className={`w-full ${
          wide ? 'max-w-[480px]' : 'max-w-[440px]'
        } transition-all duration-300 my-auto`}
      >
        {content}
      </div>
      <LockLoginBottomStrip />
    </div>
  );

  const renderCardFrame = (
    title: string,
    subtitle: string,
    body: React.ReactNode,
    headerAction?: React.ReactNode
  ) => (
    <div className="bg-white border border-slate-200/90 rounded-[28px] shadow-[0_24px_64px_-16px_rgba(220,38,38,0.16),0_6px_20px_-4px_rgba(15,23,42,0.06)] overflow-hidden">
      {/* Vibrant Crimson Header Banner */}
      <div className="relative bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#B91C1C] px-6 py-5 text-white overflow-hidden">
        <div className="pointer-events-none absolute -right-8 -top-8 w-28 h-28 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute right-10 -bottom-10 w-20 h-20 rounded-full bg-white/10" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BgsBrandMark />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-white/90">
                  BGS Billing
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] font-semibold">
                  <Sparkles className="w-2.5 h-2.5" />
                  GST Ready • Offline-First
                </span>
              </div>
              <h1 className="text-lg font-extrabold tracking-tight text-white truncate mt-0.5">
                {title}
              </h1>
              <p className="text-[11.5px] text-rose-100/95 truncate">{subtitle}</p>
            </div>
          </div>
          {headerAction}
        </div>
      </div>

      {/* Pure White Card Body */}
      <div className="p-6 space-y-4 bg-white">{body}</div>
    </div>
  );

  // ── 4-Layer Recovery Screen ──
  if (showRecovery) {
    return renderBackdrop(
      <PinRecoveryPanel
        securityStatus={securityStatus}
        onCancel={() => setShowRecovery(false)}
        onRecovered={async (status) => {
          setShowRecovery(false);
          await completeRecoveryUnlock(status);
        }}
      />,
      true
    );
  }

  // ── Real-Time Sliding Progress Card (Cloud Discovery OR Company Launch) ──
  if (cloudProgress) {
    const pct = Math.min(100, Math.max(0, Math.round(cloudProgress.displayPercent)));
    const elapsedSec = Math.max(0, (Date.now() - cloudProgress.startedAtMs) / 1000);
    const etaText =
      pct >= 98
        ? 'Finishing up...'
        : elapsedSec < 1.5
          ? 'Usually takes 3–6 seconds'
          : `~${Math.max(1, Math.round(((100 - pct) / Math.max(pct, 12)) * elapsedSec))}s remaining`;
    const stages =
      cloudProgress.phase === 'DISCOVERY'
        ? [
            { label: 'Credentials', threshold: 15 },
            { label: 'Drive Scan', threshold: 40 },
            { label: 'Host Check', threshold: 70 },
            { label: 'Ready', threshold: 95 },
          ]
        : [
            { label: 'Manifest', threshold: 15 },
            { label: 'Snapshot', threshold: 40 },
            { label: 'Verify DB', threshold: 70 },
            { label: 'Dashboard', threshold: 90 },
          ];

    return renderBackdrop(
      renderCardFrame(
        cloudProgress.title,
        cloudProgress.subtitle,
        <div className="space-y-5 py-1">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                {cloudProgress.phase === 'DISCOVERY' ? (
                  <GoogleColorLogo className="w-5 h-5" />
                ) : (
                  <Loader2 className="w-5 h-5 text-[#DC2626] animate-spin" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 truncate">
                  {cloudProgress.message}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{etaText}</div>
              </div>
            </div>
            <div className="text-2xl font-black text-[#DC2626] tabular-nums shrink-0">
              {pct}%
            </div>
          </div>

          {/* Sliding Crimson Gradient Progress Bar with Shimmer */}
          <div className="h-3 w-full rounded-full bg-red-50 border border-red-200/80 overflow-hidden p-0.5">
            <div
              className="relative h-full rounded-full bg-gradient-to-r from-[#DC2626] via-[#E11D48] to-[#B91C1C] transition-all duration-300 ease-out overflow-hidden shadow-xs"
              style={{ width: `${Math.max(4, pct)}%` }}
            >
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/35 to-transparent animate-pulse" />
            </div>
          </div>

          {/* Live Stage Indicators */}
          <div className="grid grid-cols-4 gap-1.5 pt-1">
            {stages.map((st, idx) => {
              const done = pct >= st.threshold;
              const active = !done && (idx === 0 || pct >= stages[idx - 1].threshold);
              return (
                <div
                  key={st.label}
                  className={`px-2 py-1.5 rounded-xl border text-center text-[10px] font-bold transition-colors ${
                    done
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : active
                        ? 'bg-red-50 border-red-300 text-[#DC2626]'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  {done ? '✓ ' : ''}
                  {st.label}
                </div>
              );
            })}
          </div>
        </div>
      )
    );
  }

  // ── 2FA Verification Challenge ──
  if (pending2FA) {
    return renderBackdrop(
      renderCardFrame(
        'Two-Factor Verification',
        pending2FA.method === 'EMAIL'
          ? `Enter the 6-digit OTP sent to ${pending2FA.maskedEmail}`
          : 'Enter the 6-digit Authenticator App code',
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await verify2FALogin(twoFaCode.trim());
          }}
          className="space-y-4"
        >
          <input
            type="text"
            inputMode="numeric"
            autoFocus
            maxLength={6}
            value={twoFaCode}
            onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full h-12 text-center text-2xl font-mono tracking-[0.4em] bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
          />

          {displayError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {displayError}
            </div>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="submit"
              disabled={isLoading || twoFaCode.length < 6}
              className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-red-600/20 transition-all cursor-pointer"
            >
              {isLoading ? 'Verifying...' : 'Verify & Continue'}
            </button>
            <div className="flex gap-2">
              {pending2FA.method === 'EMAIL' && (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void resend2FAEmailOtp()}
                  className="flex-1 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Resend OTP
                </button>
              )}
              <button
                type="button"
                onClick={cancel2FAChallenge}
                className="flex-1 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      )
    );
  }

  // ── Case A: Welcome / Onboarding (0 Companies OR "+ Create / Google" clicked) ──
  if (zeroCompanies || forceWelcomeScreen) {
    const isExpandedForm = showCreateForm || Boolean(googleStep);
    return renderBackdrop(
      renderCardFrame(
        showCreateForm
          ? 'Create Business Profile'
          : googleStep
            ? 'Cloud Workspace Discovery'
            : 'Start Billing in Seconds',
        showCreateForm
          ? 'Offline SQLite accounting with optional GSTIN'
          : googleStep
            ? `Signed in as ${googleStep.email || 'Google Account'}`
            : 'Choose how you want to set up this computer',
        <>
          {displayError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {displayError}
            </div>
          )}

          {googleStep ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-xs font-bold text-emerald-800 truncate">
                    {googleStep.email || 'Google Connected'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => void handleGoogleOnboarding(true)}
                  className="text-[11px] font-semibold text-emerald-800 hover:text-[#DC2626] underline underline-offset-2 shrink-0 cursor-pointer"
                >
                  Change / Switch Google Account
                </button>
              </div>

              {googleStep.cloudCompanies.length > 0 ? (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-0.5">
                  <p className="text-xs font-semibold text-slate-600">
                    Found synced companies in Google Drive (<code className="text-[#DC2626]">/BGS_Live_Sync/</code>):
                  </p>
                  {googleStep.cloudCompanies.map((cc) => (
                    <div
                      key={cc.companyUuid}
                      className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#DC2626] to-[#B91C1C] text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                          {getMonogram(cc.companyName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-slate-900 truncate">{cc.companyName}</p>
                            {cc.isCurrentPcPrimaryHost ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-bold shrink-0">
                                Primary Host (This PC)
                              </span>
                            ) : cc.alreadyOnPc ? (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold shrink-0">
                                Already on This PC
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] font-mono text-slate-500 truncate">
                            {cc.gstin || 'No GSTIN'} • {cc.state || 'India'}
                            {cc.hostName && !cc.isCurrentPcPrimaryHost ? ` • Host: ${cc.hostName}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {cc.isCurrentPcPrimaryHost ? (
                          <button
                            type="button"
                            disabled={joiningCloudUuid === cc.companyUuid}
                            onClick={() => void handleJoinCloudCompany(cc, 'PROMOTE_HOST')}
                            className="w-full h-9 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                          >
                            {joiningCloudUuid === cc.companyUuid
                              ? 'Opening Primary Host...'
                              : 'Open / Restore as Primary Host (This PC)'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={joiningCloudUuid === cc.companyUuid}
                              onClick={() => void handleJoinCloudCompany(cc, 'JOIN_TERMINAL')}
                              className="w-full h-9 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                            >
                              {joiningCloudUuid === cc.companyUuid
                                ? 'Syncing Company...'
                                : 'Join as Secondary Terminal (Recommended)'}
                            </button>
                            <button
                              type="button"
                              disabled={joiningCloudUuid === cc.companyUuid}
                              onClick={() => void handleJoinCloudCompany(cc, 'PROMOTE_HOST')}
                              className="w-full h-8 rounded-xl border border-slate-200 bg-white hover:border-red-300 hover:bg-red-50/40 text-xs font-semibold text-slate-700 transition-all cursor-pointer"
                            >
                              Reclaim / Promote Primary Host
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  No existing cloud companies found in Drive. Create your company below—it will sync automatically!
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setGoogleStep(null);
                  setShowCreateForm(true);
                }}
                className="w-full h-11 rounded-2xl border border-slate-200 bg-white hover:border-red-400 hover:bg-red-50/30 text-sm font-bold text-slate-800 flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 text-[#DC2626]" />
                Create New Company Instead
              </button>
            </div>
          ) : showCreateForm ? (
            <form onSubmit={handleCreateOfflineCompany} className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Business / Firm Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={firmName}
                  onChange={(e) => setFirmName(e.target.value)}
                  placeholder="e.g., Shree Ganesh Enterprises"
                  className="w-full h-11 px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  State / Place of Supply *
                </label>
                <ModernSelect
                  value={firmState}
                  onChange={(e) => setFirmState(e.target.value)}
                  className="w-full h-11 px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </ModernSelect>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  GSTIN <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={firmGstin}
                  onChange={(e) => setFirmGstin(e.target.value.toUpperCase())}
                  placeholder="15-digit GSTIN (optional)"
                  className="w-full h-11 px-3.5 text-sm font-mono uppercase bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
                />
              </div>

              <div className="pt-1 flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-sm font-bold shadow-lg shadow-red-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  {isLoading ? 'Creating Workspace...' : 'Create Company & Open Dashboard'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="w-full h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Options
                </button>
              </div>
            </form>
          ) : (
            /* 3 Crisp Vertical Stacked Option Cards */
            <div className="space-y-3">
              {/* 1. Primary Hero Card: Continue with Google */}
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void handleGoogleOnboarding(false)}
                className="w-full p-4 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] active:scale-[0.99] disabled:opacity-60 text-white text-left shadow-lg shadow-red-600/25 transition-all flex items-center gap-3.5 group cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shadow-sm shrink-0">
                  <GoogleColorLogo className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-extrabold leading-tight">
                    {isLoading
                      ? 'Checking Cloud Workspaces...'
                      : connectedGoogleEmail
                        ? `Continue with Google (${connectedGoogleEmail})`
                        : 'Continue with Google'}
                  </div>
                  <div className="text-[11.5px] text-rose-100 mt-0.5 leading-snug">
                    {connectedGoogleEmail
                      ? 'Already signed in — open Cloud Discovery instantly without re-login'
                      : 'Sync across PCs, auto-backup to Drive & restore companies'}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-white/90 group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              {/* 2. Secondary Vertical Card: Create New Company */}
              <button
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setLocalError(null);
                  setShowCreateForm(true);
                }}
                className="w-full p-4 rounded-2xl border border-slate-200 bg-white hover:border-red-400 hover:bg-red-50/40 hover:shadow-md hover:shadow-red-500/5 active:scale-[0.99] text-left transition-all flex items-center gap-3.5 group cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-100 text-[#DC2626] flex items-center justify-center shrink-0">
                  <Plus className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-slate-900 leading-tight">
                    Create New Company
                  </div>
                  <div className="text-[11.5px] text-slate-500 mt-0.5 leading-snug">
                    Set up Business Name, State &amp; GSTIN in 15 seconds
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#DC2626] group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>

              <div className="flex items-center gap-3 py-0.5">
                <div className="h-px flex-1 bg-slate-100" />
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Or try offline
                </span>
                <div className="h-px flex-1 bg-slate-100" />
              </div>

              {/* 3. Tertiary Vertical Card: Explore Demo Sandbox */}
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void onboardingSkip()}
                className="w-full px-4 py-3.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 hover:bg-rose-50/40 hover:border-red-300 text-left transition-all flex items-center justify-between gap-3 group cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800 leading-tight">
                    Explore Demo Sandbox
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Open reusable demo workspace without creating duplicate companies
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#DC2626] group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            </div>
          )}
        </>,
        forceWelcomeScreen ? (
          <button
            type="button"
            onClick={() => {
              setForceWelcomeScreen(false);
              setGoogleStep(null);
              setShowCreateForm(false);
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>
        ) : undefined
      ),
      isExpandedForm
    );
  }

  // ── Case B: Returning Multi-Company Vertical Picker (2+ Companies) ──
  if (needsCompanyPicker) {
    return renderBackdrop(
      renderCardFrame(
        'Select Company Workspace',
        `${visibleCompanies.length} isolated company databases available on this PC`,
        <>
          {displayError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {displayError}
            </div>
          )}

          {/* Sleek Vertical Stacked List */}
          <div className="space-y-2.5 max-h-[48vh] overflow-y-auto pr-0.5">
            {visibleCompanies.map((c) => {
              const badge = getRoleBadge(c.deviceRole);
              const syncKind = resolveCompanySyncKind(c);
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={isLoading || Boolean(cloudProgress)}
                  onClick={() => void handlePickStartupCompany(c.id, c.name)}
                  className="w-full p-3.5 rounded-2xl border border-slate-200 bg-white hover:border-red-400 hover:bg-red-50/35 hover:shadow-md hover:shadow-red-500/5 text-left transition-all flex items-center gap-3.5 group cursor-pointer shadow-xs"
                >
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#DC2626] to-[#B91C1C] text-white font-extrabold text-xs flex items-center justify-center shrink-0 shadow-sm overflow-hidden border border-slate-200/70">
                    {c.logoDataUrl ? (
                      <img src={c.logoDataUrl} alt={c.name} className="w-full h-full object-cover" />
                    ) : (
                      getMonogram(c.name)
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 truncate">{c.name}</p>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                          c.isDemo
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : badge.className
                        }`}
                      >
                        {c.isDemo ? 'DEMO' : badge.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          syncKind === 'CLOUD_SYNCED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : syncKind === 'LAN_SYNCED'
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                        }`}
                      >
                        {syncKind === 'CLOUD_SYNCED' ? (
                          <Cloud className="w-2.5 h-2.5" />
                        ) : syncKind === 'LAN_SYNCED' ? (
                          <Wifi className="w-2.5 h-2.5" />
                        ) : (
                          <Database className="w-2.5 h-2.5" />
                        )}
                        <span>{getCompanySyncLabel(syncKind)}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 truncate">
                        {c.gstin ? `GSTIN: ${c.gstin}` : 'Unregistered / Non-GST'}
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[#DC2626] group-hover:translate-x-0.5 transition-all shrink-0" />
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                setForceWelcomeScreen(true);
                setShowCreateForm(true);
              }}
              className="w-full h-11 rounded-2xl border border-slate-200 bg-white hover:border-red-400 hover:bg-red-50/35 text-xs font-bold text-slate-800 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4 text-[#DC2626]" />
              <span>Create New Company</span>
            </button>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void handleGoogleOnboarding(false)}
              className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold shadow-md shadow-red-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer"
            >
              <span className="w-5 h-5 rounded-md bg-white flex items-center justify-center">
                <GoogleColorLogo className="w-3.5 h-3.5" />
              </span>
              <span>
                {connectedGoogleEmail
                  ? `Continue with Google (${connectedGoogleEmail})`
                  : 'Continue with Google (Restore / Sync)'}
              </span>
            </button>
          </div>
        </>,
        switcherReturnUser && activeCompany ? (
          <button
            type="button"
            onClick={() => cancelCompanySwitcher()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Workspace
          </button>
        ) : undefined
      )
    );
  }

  // ── Case C: Mode A (Owner / App Lock PIN) or Global Lockdown PIN Pad ──
  const isGlobalFreeze = securityStatus?.policyLockMode === 'GLOBAL_FREEZE';
  if (lockMode === 'APP_LOCK' || isGlobalFreeze) {
    const appendDigit = (d: string) => {
      if (appLockPin.length < 8) setAppLockPin((p) => p + d);
    };
    return renderBackdrop(
      renderCardFrame(
        isGlobalFreeze ? 'Global Company Lockdown' : 'App Lock Enabled',
        activeCompany ? `Unlock ${activeCompany.name}` : 'Enter your Owner / App Lock PIN',
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const candidatePin = appLockPin;
            setAppLockPin('');
            setLocalError(null);
            await verifyAppLockPin(candidatePin);
          }}
          className="space-y-4"
        >
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <Lock className="w-3.5 h-3.5 text-[#DC2626]" />
              4–8 Digit Device PIN
            </div>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={appLockPin}
              onChange={(e) => setAppLockPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="••••"
              className="w-full h-11 text-center text-2xl font-mono tracking-[0.45em] bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
            />
          </div>

          {/* Crisp Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendDigit(digit)}
                className="h-11 rounded-xl border border-slate-200 bg-white hover:border-red-300 hover:bg-red-50/40 active:scale-95 text-sm font-extrabold text-slate-800 transition-all cursor-pointer"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAppLockPin('')}
              className="h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-600 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => appendDigit('0')}
              className="h-11 rounded-xl border border-slate-200 bg-white hover:border-red-300 hover:bg-red-50/40 active:scale-95 text-sm font-extrabold text-slate-800 transition-all cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => setAppLockPin((p) => p.slice(0, -1))}
              aria-label="Backspace"
              className="h-11 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
            >
              <Delete className="w-4 h-4" />
            </button>
          </div>

          {displayError && (
            <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-2.5 text-center font-medium">
              {displayError}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading || appLockPin.length < 4}
            className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-red-600/25 transition-all cursor-pointer"
          >
            {isLoading ? 'Unlocking...' : 'Unlock Workspace'}
          </button>

          <button
            type="button"
            onClick={() => setShowRecovery(true)}
            className="w-full py-1.5 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Forgot PIN? (4-Layer Recovery)
          </button>
        </form>
      )
    );
  }

  // ── Case D: Mode B — Multi-User Staff Vertical Card List ──
  const targetUser = selectedStaff || startupSuggestedUser || users[0] || null;
  return renderBackdrop(
    renderCardFrame(
      'Staff Profile Sign-In',
      activeCompany?.name || 'Select your staff profile and enter PIN',
      <div className="space-y-4">
        <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
          {users.map((u) => {
            const active = targetUser?.user_id === u.user_id;
            return (
              <button
                key={u.user_id}
                type="button"
                onClick={() => {
                  setSelectedStaff(u);
                  setStaffPin('');
                  setLocalError(null);
                }}
                className={`w-full p-3 rounded-2xl border text-left transition-all flex items-center justify-between gap-3 cursor-pointer ${
                  active
                    ? 'border-[#DC2626] bg-red-50/60 ring-2 ring-red-500/15'
                    : 'border-slate-200 bg-white hover:border-red-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center shrink-0 ${
                      active
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {getMonogram(u.username)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">{u.username}</div>
                    <div className="text-[10px] font-mono text-slate-500 uppercase">{u.role}</div>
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

        {targetUser && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const entered = staffPin;
              setStaffPin('');
              setLocalError(null);
              await loginWithQuickUser({
                userId: targetUser.user_id,
                passwordOrPin: entered,
                rememberDevice: true,
              });
            }}
            className="space-y-3 pt-2 border-t border-slate-100"
          >
            <label className="text-xs font-bold text-slate-700 block">
              PIN / Password for <span className="text-[#DC2626]">{targetUser.username}</span>
            </label>
            <input
              type="password"
              autoFocus
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value)}
              placeholder={
                targetUser.has_pin || targetUser.has_password
                  ? 'Enter Staff PIN or Password'
                  : 'No PIN set — click Sign In'
              }
              className="w-full h-11 px-4 text-center text-lg font-mono tracking-widest bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
            />
            {displayError && (
              <p className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl p-2.5 font-medium">
                {displayError}
              </p>
            )}
            <button
              type="submit"
              disabled={isLoading || ((targetUser.has_pin || targetUser.has_password) && !staffPin)}
              className="w-full h-11 rounded-2xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-red-600/25 transition-all cursor-pointer"
            >
              {isLoading ? 'Verifying...' : `Continue as ${targetUser.username}`}
            </button>
          </form>
        )}

        <button
          type="button"
          onClick={() => setShowRecovery(true)}
          className="w-full py-1 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-[#DC2626] hover:text-[#B91C1C] cursor-pointer"
        >
          <HelpCircle className="w-3.5 h-3.5" />
          Forgot PIN? (4-Layer Recovery)
        </button>
      </div>,
      <Users className="w-5 h-5 text-white/90 shrink-0" />
    )
  );
};
