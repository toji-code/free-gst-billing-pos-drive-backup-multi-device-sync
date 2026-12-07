import React, { useMemo, useState } from 'react';
import {
  Building2,
  Globe,
  PlusCircle,
  ArrowRight,
  Lock,
  Users,
  ShieldCheck,
  CheckCircle2,
  Sparkles,
  Laptop,
  Server,
  HardDrive,
  HelpCircle,
  ArrowLeft,
} from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { DiscoveredCloudCompany } from '../../types/sync';
import { User } from '../../types/user';
import { PinRecoveryPanel } from './PinRecoveryPanel';
import { Button } from '../../components/ui/button';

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

const getRoleBadge = (role?: string) => {
  switch (role) {
    case 'PRIMARY_HOST':
      return {
        label: 'Primary Host',
        icon: <Server className="w-3 h-3" />,
        className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      };
    case 'SECONDARY_TERMINAL':
      return {
        label: 'Secondary Terminal',
        icon: <Laptop className="w-3 h-3" />,
        className: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
      };
    default:
      return {
        label: 'Offline',
        icon: <HardDrive className="w-3 h-3" />,
        className: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
      };
  }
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
  } = useAuthStore();

  // Welcome sub-panel state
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

  // Lock screen PIN / Staff states
  const [appLockPin, setAppLockPin] = useState('');
  const [selectedStaff, setSelectedStaff] = useState<User | null>(null);
  const [staffPin, setStaffPin] = useState('');
  const [twoFaCode, setTwoFaCode] = useState('');
  const [showRecovery, setShowRecovery] = useState(false);

  const visibleCompanies = useMemo(
    () => companies.filter((c) => !c.isFiscalArchive),
    [companies]
  );

  const handleGoogleOnboarding = async () => {
    setLocalError(null);
    const res = await onboardingGoogle();
    if (!res) return;
    setGoogleStep({
      email: res.googleUser?.email,
      name: res.googleUser?.name,
      cloudCompanies: res.cloudCompanies || [],
    });
  };

  const handleJoinCloudCompany = async (
    company: DiscoveredCloudCompany,
    mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST'
  ) => {
    setLocalError(null);
    setJoiningCloudUuid(company.companyUuid);
    try {
      const res = await window.api.joinCloudCompany({ company, mode });
      if (!res.success) {
        setLocalError(res.error || 'Could not sync cloud company.');
        setJoiningCloudUuid(null);
        return;
      }
      await checkAuthStatus();
    } catch (err: any) {
      setLocalError(err?.message || 'Cloud sync failed.');
    } finally {
      setJoiningCloudUuid(null);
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

  // ── 4-Layer Recovery View ──
  if (showRecovery) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-[#060913] text-slate-100 p-6 overflow-y-auto">
        <PinRecoveryPanel
          securityStatus={securityStatus}
          onCancel={() => setShowRecovery(false)}
          onRecovered={async (status) => {
            setShowRecovery(false);
            await completeRecoveryUnlock(status);
          }}
        />
      </div>
    );
  }

  // ── 2FA Challenge Screen ──
  if (pending2FA) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-[#060913] text-slate-100 p-6 overflow-y-auto">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await verify2FALogin(twoFaCode.trim());
          }}
          className="w-full max-w-md bg-[#0E1525] border border-white/10 rounded-3xl p-7 shadow-2xl space-y-5"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-red-600/20 text-red-400 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">Two-Factor Verification</h2>
              <p className="text-xs text-slate-400">
                Enter your 6-digit {pending2FA.method === 'EMAIL' ? `Email OTP (${pending2FA.maskedEmail})` : 'Authenticator code'}
              </p>
            </div>
          </div>

          <input
            type="text"
            inputMode="numeric"
            autoFocus
            maxLength={6}
            value={twoFaCode}
            onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="000000"
            className="w-full h-12 text-center text-2xl font-mono tracking-[0.4em] bg-[#141D31] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-red-500"
          />

          {displayError && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
              {displayError}
            </p>
          )}

          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={cancel2FAChallenge} className="flex-1">
              Cancel
            </Button>
            {pending2FA.method === 'EMAIL' && (
              <Button type="button" variant="secondary" onClick={() => void resend2FAEmailOtp()} disabled={isLoading}>
                Resend OTP
              </Button>
            )}
            <Button type="submit" disabled={isLoading || twoFaCode.length < 6} className="flex-1 bg-red-600 hover:bg-red-700 text-white">
              {isLoading ? 'Verifying...' : 'Verify'}
            </Button>
          </div>
        </form>
      </div>
    );
  }

  // ── Case A: First-Run Welcome (Zero companies OR "+ Create / Join Company" clicked) ──
  if (zeroCompanies || forceWelcomeScreen) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-gradient-to-br from-[#060913] via-[#0B1222] to-[#111827] text-slate-100 p-6 overflow-y-auto">
        <div className="w-full max-w-2xl bg-[#0F172A]/95 border border-white/10 rounded-3xl p-8 shadow-2xl space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-red-500/15 border border-red-500/25 text-red-300 text-[11px] font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                Zero-Friction Offline-First GST Billing
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">
                Welcome to BGS Billing Software
              </h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                Start immediately offline, restore a synced company from Google Drive, or create your business profile below. No mandatory passwords or 2FA required.
              </p>
            </div>
            {forceWelcomeScreen && (
              <button
                type="button"
                onClick={() => {
                  setForceWelcomeScreen(false);
                  setGoogleStep(null);
                  setShowCreateForm(false);
                }}
                className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white px-3 py-1.5 rounded-xl border border-white/10"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Companies
              </button>
            )}
          </div>

          {displayError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {displayError}
            </div>
          )}

          {/* Google Cloud Discovery Results */}
          {googleStep && (
            <div className="p-4 rounded-2xl bg-[#131D33] border border-blue-500/25 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-blue-300 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    Signed in as {googleStep.email || 'Google Account'}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {googleStep.cloudCompanies.length > 0
                      ? 'Found synced company backups in /BGS_Live_Sync/:'
                      : 'No existing /BGS_Live_Sync/ companies found on this Drive. Create your company below.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setGoogleStep(null)}
                  className="text-[11px] text-slate-400 hover:text-white"
                >
                  Dismiss
                </button>
              </div>

              {googleStep.cloudCompanies.length > 0 && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {googleStep.cloudCompanies.map((cc) => (
                    <div
                      key={cc.companyUuid}
                      className="p-3 rounded-xl bg-[#0B1222] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-sm font-bold text-white">{cc.companyName}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          {cc.gstin || 'No GSTIN'} • {cc.state || 'India'} •{' '}
                          {cc.isPrimaryHostAlive
                            ? `Active Host: ${cc.hostName || 'Online'}`
                            : 'Primary Host offline / eligible to promote'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          disabled={joiningCloudUuid === cc.companyUuid}
                          onClick={() => void handleJoinCloudCompany(cc, 'JOIN_TERMINAL')}
                          className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
                        >
                          {joiningCloudUuid === cc.companyUuid
                            ? 'Syncing...'
                            : 'Join as Secondary Terminal (Recommended)'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={joiningCloudUuid === cc.companyUuid}
                          onClick={() => void handleJoinCloudCompany(cc, 'PROMOTE_HOST')}
                          className="text-xs border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
                        >
                          Promote Host
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Create New Company Inline Form */}
          {showCreateForm ? (
            <form onSubmit={handleCreateOfflineCompany} className="p-5 rounded-2xl bg-[#131D33] border border-white/10 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-red-400" />
                  Create New Local Company Workspace
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="text-[11px] text-slate-300 font-medium block mb-1">
                    Business / Firm Name *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={firmName}
                    onChange={(e) => setFirmName(e.target.value)}
                    placeholder="e.g., Shree Ganesh Enterprises"
                    className="w-full h-10 px-3 text-sm bg-[#0B1222] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 font-medium block mb-1">
                    State / Place of Supply *
                  </label>
                  <select
                    value={firmState}
                    onChange={(e) => setFirmState(e.target.value)}
                    className="w-full h-10 px-3 text-xs bg-[#0B1222] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-red-500"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 font-medium block mb-1">
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={firmGstin}
                    onChange={(e) => setFirmGstin(e.target.value.toUpperCase())}
                    placeholder="15-digit GSTIN (optional)"
                    className="w-full h-10 px-3 text-xs font-mono uppercase bg-[#0B1222] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-red-500"
                  />
                </div>
              </div>
              <Button
                type="submit"
                disabled={isLoading}
                className="w-full h-10 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl"
              >
                {isLoading ? 'Creating Workspace...' : 'Create Company & Open Dashboard'}
              </Button>
            </form>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void handleGoogleOnboarding()}
                className="p-4 rounded-2xl bg-[#131D33] hover:bg-[#192642] border border-blue-500/30 text-left transition-all flex flex-col justify-between gap-4 cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Continue with Google</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Connect Drive &amp; restore synced cloud company
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => setShowCreateForm(true)}
                className="p-4 rounded-2xl bg-[#131D33] hover:bg-[#192642] border border-red-500/30 text-left transition-all flex flex-col justify-between gap-4 cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-red-500/20 text-red-400 flex items-center justify-center">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">+ Create New Company</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Enter Business Name, State &amp; optional GSTIN
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={() => void onboardingSkip()}
                className="p-4 rounded-2xl bg-[#131D33] hover:bg-[#192642] border border-emerald-500/30 text-left transition-all flex flex-col justify-between gap-4 cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <ArrowRight className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Skip &amp; Explore App</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Offline Mode — jump right into billing now
                  </p>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Case B: Returning Company Picker (2+ companies) ──
  if (needsCompanyPicker) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-[#060913] text-slate-100 p-6 overflow-y-auto">
        <div className="w-full max-w-2xl bg-[#0E1525] border border-white/10 rounded-3xl p-8 shadow-2xl space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h1 className="text-xl font-extrabold text-white flex items-center gap-2">
                <Building2 className="w-5 h-5 text-red-500" />
                Select Company Workspace
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Each company runs in an isolated database. Choose a workspace or add a new one.
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => {
                setForceWelcomeScreen(true);
                setShowCreateForm(false);
              }}
              className="bg-red-600 hover:bg-red-700 text-white text-xs rounded-xl"
            >
              + Create / Join Company
            </Button>
          </div>

          {displayError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {displayError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[58vh] overflow-y-auto pr-1">
            {visibleCompanies.map((c) => {
              const badge = getRoleBadge(c.deviceRole);
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={isLoading}
                  onClick={() => void pickStartupCompany(c.id)}
                  className="p-4 rounded-2xl bg-[#131D33] hover:bg-[#192642] border border-white/10 hover:border-red-500/40 text-left transition-all flex flex-col justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">{c.name}</p>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                        {c.gstin ? `GSTIN: ${c.gstin}` : 'Unregistered / Non-GST'}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${badge.className}`}
                    >
                      {badge.icon}
                      {badge.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="truncate font-mono">ID: {c.companyUuid?.slice(0, 8) || c.id}</span>
                    <span className="text-red-400 font-semibold flex items-center gap-1">
                      Open <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ── Case C: Mode A — Device-Local App Lock PIN ──
  if (lockMode === 'APP_LOCK') {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center bg-[#060913] text-slate-100 p-6 overflow-y-auto">
        <div className="w-full max-w-sm bg-[#0E1525] border border-white/10 rounded-3xl p-8 shadow-2xl text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-red-600/20 text-red-400 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-white">App Lock Enabled</h2>
            <p className="text-xs text-slate-400 mt-1">
              {activeCompany ? `Opening ${activeCompany.name}` : 'Enter your device App Lock PIN'}
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await verifyAppLockPin(appLockPin);
            }}
            className="space-y-4"
          >
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={appLockPin}
              onChange={(e) => setAppLockPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="Enter 4–8 digit PIN"
              className="w-full h-12 text-center text-2xl font-mono tracking-[0.4em] bg-[#141D31] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-red-500"
            />
            {displayError && (
              <p className="text-xs text-red-400">{displayError}</p>
            )}
            <Button
              type="submit"
              disabled={isLoading || appLockPin.length < 4}
              className="w-full h-11 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl"
            >
              {isLoading ? 'Unlocking...' : 'Unlock App'}
            </Button>
          </form>

          <button
            type="button"
            onClick={() => setShowRecovery(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Forgot PIN? Recover via TOTP / Google / Key
          </button>
        </div>
      </div>
    );
  }

  // ── Case D: Mode B — Multi-User Staff PIN Tiles ──
  const targetUser = selectedStaff || startupSuggestedUser || users[0] || null;
  return (
    <div className="flex-1 min-h-0 flex items-center justify-center bg-[#060913] text-slate-100 p-6 overflow-y-auto">
      <div className="w-full max-w-lg bg-[#0E1525] border border-white/10 rounded-3xl p-8 shadow-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-extrabold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-red-500" />
              Staff Profile Sign-In
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {activeCompany?.name || 'Select staff profile and enter PIN'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRecovery(true)}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 flex items-center gap-1"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Forgot PIN?
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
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
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-red-500 bg-red-500/15 text-white'
                    : 'border-white/10 bg-[#131D33] text-slate-300 hover:bg-[#192642]'
                }`}
              >
                <p className="text-xs font-bold truncate">{u.username}</p>
                <p className="text-[10px] font-mono text-slate-400 mt-0.5">{u.role}</p>
              </button>
            );
          })}
        </div>

        {targetUser && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await loginWithQuickUser({
                userId: targetUser.user_id,
                passwordOrPin: staffPin,
                rememberDevice: true,
              });
            }}
            className="space-y-3"
          >
            <label className="text-xs font-medium text-slate-300 block">
              Enter PIN / Password for <span className="font-bold text-white">{targetUser.username}</span>
            </label>
            <input
              type="password"
              autoFocus
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value)}
              placeholder={targetUser.has_pin || targetUser.has_password ? 'Enter Staff PIN or Password' : 'No PIN set — click Sign In'}
              className="w-full h-11 px-4 text-center text-lg font-mono tracking-widest bg-[#141D31] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-red-500"
            />
            {displayError && (
              <p className="text-xs text-red-400">{displayError}</p>
            )}
            <Button
              type="submit"
              disabled={isLoading || ((targetUser.has_pin || targetUser.has_password) && !staffPin)}
              className="w-full h-11 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl"
            >
              {isLoading ? 'Verifying...' : `Continue as ${targetUser.username}`}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};
