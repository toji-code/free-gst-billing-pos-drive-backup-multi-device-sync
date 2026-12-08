import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  CloudUpload,
  FileArchive,
  FolderOpen,
  KeyRound,
  Loader2,
  Mail,
  MessageCircle,
  Power,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { useCompanyStore } from '../../store/company.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { UtilitiesPageShell, useUtilitiesFeedback } from './UtilitiesPageShell';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';

function getCurrentFyDates(): { startDate: string; endDate: string } {
  const now = new Date();
  const yr = now.getFullYear();
  const mo = now.getMonth() + 1;
  const startYr = mo >= 4 ? yr : yr - 1;
  return {
    startDate: `${startYr}-04-01`,
    endDate: now.toISOString().slice(0, 10),
  };
}

export const AccountantAccessView: React.FC = () => {
  const { activeCompany } = useCompanyStore();
  const { feedback, pushFeedback, clearFeedback } = useUtilitiesFeedback();

  // CA / Accountant accounts
  const [caUsers, setCaUsers] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  const initialSnap = useMemo(() => getInitialRouteSnapshot('utilities-ca-access'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;

  // Create CA login form
  const [showCreateForm, setShowCreateForm] = useState(
    () => Boolean(initialSnapFilters?.showCreateForm)
  );
  const [username, setUsername] = useState('ca_auditor');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('4488');
  const [creating, setCreating] = useState(false);

  // Reset Password/PIN modal state
  const [resetTarget, setResetTarget] = useState<any | null>(null);
  const [resetOwnerPassword, setResetOwnerPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetPin, setResetPin] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  // Audit package filter & state
  const defaults = useMemo(() => getCurrentFyDates(), []);
  const [startDate, setStartDate] = useState(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : defaults.startDate)
  );
  const [endDate, setEndDate] = useState(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : defaults.endDate)
  );
  const [generatingPkg, setGeneratingPkg] = useState(false);
  const [lastPkgResult, setLastPkgResult] = useState<{
    packageDir: string;
    filesCreated: string[];
  } | null>(null);

  // Share via email / Drive
  const [caDispatchEmail, setCaDispatchEmail] = useState(
    () => (typeof initialSnapFilters?.caDispatchEmail === 'string' ? initialSnapFilters.caDispatchEmail : '')
  );

  useRouteNavigationState({
    route: 'utilities-ca-access',
    filters: { startDate, endDate, caDispatchEmail, showCreateForm },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
      if (typeof f.caDispatchEmail === 'string') setCaDispatchEmail(f.caDispatchEmail);
      if (typeof f.showCreateForm === 'boolean') setShowCreateForm(f.showCreateForm);
    },
  });
  const [sendingEmail, setSendingEmail] = useState(false);
  const [driveStatus, setDriveStatus] = useState<any>(null);
  const [driveAvatarFailed, setDriveAvatarFailed] = useState(false);
  const [uploadingDrive, setUploadingDrive] = useState(false);

  const loadData = async () => {
    setLoadingUsers(true);
    try {
      const [uRes, gRes] = await Promise.all([
        window.api.listUsers(true),
        window.api.getGoogleCloudStatus?.(),
      ]);
      if (uRes.success && Array.isArray(uRes.users)) {
        const accountants = uRes.users.filter((u: any) => u.role === 'ACCOUNTANT');
        setCaUsers(accountants);
        if (!caDispatchEmail && accountants[0]?.email) {
          setCaDispatchEmail(accountants[0].email);
        }
      }
      if (gRes) setDriveStatus(gRes);
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleCreateCaUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      pushFeedback('error', 'Enter a CA username.');
      return;
    }
    setCreating(true);
    try {
      const res = await window.api.createUser({
        username: username.trim(),
        email: email.trim() || undefined,
        password: password || undefined,
        role: 'ACCOUNTANT',
        pin: pin.trim() || undefined,
      });
      if (res.success) {
        pushFeedback('success', `Read-only ACCOUNTANT login "${username.trim()}" created cleanly.`);
        setShowCreateForm(false);
        setPassword('');
        await loadData();
      } else {
        pushFeedback('error', res.error || 'Could not create CA account.');
      }
    } finally {
      setCreating(false);
    }
  };

  const handleSaveReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (!resetOwnerPassword.trim()) {
      pushFeedback('error', 'Master Owner Password / PIN is required first before resetting CA credentials.');
      return;
    }
    if (!resetPassword.trim() && !resetPin.trim()) {
      pushFeedback('error', 'Enter a new password or quick 4-digit PIN.');
      return;
    }
    setSavingReset(true);
    try {
      const payload: any = { owner_auth_password: resetOwnerPassword };
      if (resetPassword.trim()) payload.password = resetPassword.trim();
      if (resetPin.trim()) payload.pin = resetPin.trim();
      const res = await window.api.updateUser(Number(resetTarget.user_id), payload);
      if (res.success) {
        pushFeedback('success', `Updated credentials for CA user "${resetTarget.username}".`);
        setResetTarget(null);
        setResetOwnerPassword('');
        setResetPassword('');
        setResetPin('');
        await loadData();
      } else {
        pushFeedback('error', res.error || 'Could not update CA credentials.');
      }
    } finally {
      setSavingReset(false);
    }
  };

  const handleToggleCaActive = async (user: any) => {
    const nextActive = user.is_active ? 0 : 1;
    const res = await window.api.updateUser(Number(user.user_id), { is_active: nextActive } as any);
    if (res.success) {
      pushFeedback(
        'info',
        `CA account "${user.username}" is now ${nextActive ? 'Enabled (Active)' : 'Suspended (Disabled)'}.`
      );
      await loadData();
    } else {
      pushFeedback('error', res.error || 'Could not change CA account status.');
    }
  };

  const handleGenerateAuditPackage = async () => {
    setGeneratingPkg(true);
    try {
      const res = await window.api.generateCaAuditPackage({ startDate, endDate });
      if (res.canceled) return;
      if (res.success && res.packageDir) {
        setLastPkgResult({
          packageDir: res.packageDir,
          filesCreated: res.filesCreated || [],
        });
        pushFeedback(
          'success',
          `Generated ${res.filesCreated?.length || 8} CA Audit & GST files inside "${res.packageDir}".`
        );
      } else {
        pushFeedback('error', res.error || 'Audit package generation failed.');
      }
    } finally {
      setGeneratingPkg(false);
    }
  };

  const handleWhatsAppShare = () => {
    const compName = activeCompany?.name || 'My Business';
    const fileList = (lastPkgResult?.filesCreated || [])
      .map((f) => `• ${f.split(/[/\\]/).pop()}`)
      .join('\n');
    const summaryMsg =
      `Hello CA / Auditor,\n\n` +
      `Statutory Audit & GST Filing Package for *${compName}* (${startDate} to ${endDate}) is ready.\n\n` +
      (fileList ? `Included Files:\n${fileList}\n\n` : '') +
      `Please review and let us know if any clarifications are needed.`;

    useWhatsAppShareStore.getState().openWhatsAppShare({
      documentType: 'REPORT',
      title: `CA Audit Bundle (${startDate} to ${endDate})`,
      date: endDate,
      defaultMessage: summaryMsg,
    });
  };

  const handleEmailDispatch = async () => {
    const targetEmail = caDispatchEmail.trim();
    if (!targetEmail) {
      pushFeedback('error', 'Enter your CA email address below before sending.');
      return;
    }
    if (!lastPkgResult?.packageDir) {
      pushFeedback('info', 'Generate the CA Audit Bundle first so files can be attached.');
      return;
    }
    setSendingEmail(true);
    try {
      const res = await window.api.sendCaAuditPackageEmail({
        toEmail: targetEmail,
        packageDir: lastPkgResult.packageDir,
        filesCreated: lastPkgResult.filesCreated,
        periodLabel: `${startDate} to ${endDate}`,
      });
      if (res.success) {
        pushFeedback('success', `Emailed CA Audit Bundle (${res.attachedCount} attachments) to ${targetEmail}.`);
      } else if (res.needsConfig) {
        const subject = encodeURIComponent(
          `${activeCompany?.name || 'Company'} — CA Audit & GST Package (${startDate} to ${endDate})`
        );
        const body = encodeURIComponent(
          `Hello,\n\nOur CA Audit & GST Package for ${startDate} to ${endDate} has been generated at:\n${lastPkgResult.packageDir}\n\nFiles included:\n${lastPkgResult.filesCreated
            .map((f) => `- ${f.split(/[/\\]/).pop()}`)
            .join('\n')}\n`
        );
        window.open(`mailto:${encodeURIComponent(targetEmail)}?subject=${subject}&body=${body}`, '_blank');
        pushFeedback('info', 'SMTP is not configured locally — opened your default email client with audit details.');
      } else {
        pushFeedback('error', res.error || 'Email dispatch failed.');
      }
    } finally {
      setSendingEmail(false);
    }
  };

  const handleUploadDriveBackup = async () => {
    setUploadingDrive(true);
    try {
      const res = await window.api.createGoogleCloudBackup();
      if (res.success) {
        pushFeedback('success', 'Uploaded encrypted company audit snapshot to Google Drive cleanly.');
      } else {
        pushFeedback('error', res.error || 'Connect Google Drive in Sync & Backup first.');
      }
    } finally {
      setUploadingDrive(false);
    }
  };

  return (
    <UtilitiesPageShell
      title="Accountant / CA Access"
      subtitle="Grant read-only statutory access to your Chartered Accountant and generate 1-click GST & Trial Balance audit bundles."
      icon={<ShieldCheck className="w-5 h-5" />}
      iconBgClass="bg-indigo-500/15 text-indigo-600 dark:text-indigo-400"
      headerRight={
        <Button size="sm" variant="primary" onClick={() => setShowCreateForm((v) => !v)}>
          <UserPlus className="w-4 h-4 mr-1.5" />
          {showCreateForm ? 'Hide Creation Form' : '+ Create CA / Accountant Login'}
        </Button>
      }
      feedback={feedback}
      onClearFeedback={clearFeedback}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: CA Staff Accounts & Permissions */}
        <div className="lg:col-span-5 space-y-4">
          {showCreateForm && (
            <div className="bg-card border border-indigo-200 dark:border-indigo-900/50 rounded-2xl p-5 shadow-sm">
              <h3 className="text-sm font-bold text-foreground mb-1">New Read-Only CA / Auditor Account</h3>
              <p className="text-[11px] text-muted-foreground mb-3">
                Restricted exclusively to <span className="font-semibold">Dashboard, Accounting & Reports</span> (`ACCOUNTANT` role).
              </p>
              <form onSubmit={handleCreateCaUser} className="space-y-3">
                <Input
                  label="CA Username *"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. sharma_ca"
                />
                <Input
                  label="CA Email (Optional)"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ca.firm@example.com"
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Login Password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Optional password"
                  />
                  <Input
                    label="4-Digit Quick PIN"
                    value={pin}
                    maxLength={6}
                    onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="4488"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowCreateForm(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={creating}>
                    {creating ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <UserPlus className="w-4 h-4 mr-1.5" />}
                    Create CA Login
                  </Button>
                </div>
              </form>
            </div>
          )}

          {resetTarget && (
            <div className="bg-card border border-amber-300 dark:border-amber-800 rounded-2xl p-5 shadow-sm">
              <h3 className="text-sm font-bold text-foreground mb-1">
                Reset Password / PIN for <span className="font-mono text-primary">{resetTarget.username}</span>
              </h3>
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                Enter Master Owner Password / PIN first to authorize changing this Accountant&apos;s credentials.
              </p>
              <form onSubmit={handleSaveReset} className="space-y-3 mt-3">
                <Input
                  label="Step 1: Master Owner Password / PIN *"
                  type="password"
                  value={resetOwnerPassword}
                  onChange={(e) => setResetOwnerPassword(e.target.value)}
                  placeholder="Enter Owner Password or PIN first"
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="New Password"
                    type="password"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="Leave blank to keep"
                  />
                  <Input
                    label="New Quick PIN"
                    value={resetPin}
                    maxLength={6}
                    onChange={(e) => setResetPin(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="e.g. 5678"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setResetTarget(null);
                      setResetOwnerPassword('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={savingReset}>
                    {savingReset && <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />}
                    Verify Owner &amp; Save Credentials
                  </Button>
                </div>
              </form>
            </div>
          )}

          <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">Authorized Accountants ({caUsers.length})</h3>
                  <p className="text-[11px] text-muted-foreground">Read-only RBAC logins from SQLite (`urp_users`)</p>
                </div>
              </div>
              {loadingUsers && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
            </div>

            {caUsers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-6 text-center space-y-2">
                <p className="text-xs font-medium text-muted-foreground">No CA / Accountant logins created yet.</p>
                <Button size="sm" variant="outline" onClick={() => setShowCreateForm(true)}>
                  + Add Your Chartered Accountant
                </Button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {caUsers.map((u) => (
                  <div
                    key={u.user_id}
                    className="rounded-xl border border-border bg-background/60 p-3.5 flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-foreground">{u.username}</span>
                          <Badge variant={u.is_active ? 'success' : 'secondary'}>
                            {u.is_active ? 'Active' : 'Disabled'}
                          </Badge>
                          <Badge variant="outline">ACCOUNTANT</Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {u.email || 'No email set'} • {u.pin_hash ? 'PIN Enabled' : 'No Quick PIN'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-1 border-t border-border/60">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setResetTarget(u);
                          setResetPassword('');
                          setResetPin('');
                        }}
                      >
                        <KeyRound className="w-3 h-3 mr-1" />
                        Reset Password / PIN
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleToggleCaActive(u)}
                        className={u.is_active ? 'text-amber-600 hover:text-amber-700' : 'text-emerald-600'}
                      >
                        <Power className="w-3 h-3 mr-1" />
                        {u.is_active ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Date-Filtered 1-Click CA Audit & GST Bundle + Direct Share */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <FileArchive className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">1-Click CA Statutory Audit & GST Package</h3>
                  <p className="text-xs text-muted-foreground">
                    Exports Trial Balance, Day Book, Parties, Stock Valuation, P&L & Balance Sheet, GSTR-1 JSON, GSTR-3B, Tally XML & MCA Audit Trail.
                  </p>
                </div>
              </div>
            </div>

            {/* Period Filter */}
            <div className="bg-muted/40 border border-border rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1 mb-1">
                  <Calendar className="w-3 h-3" /> Period From
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1 mb-1">
                  <Calendar className="w-3 h-3" /> Period To
                </label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-border bg-background text-foreground"
                />
              </div>
            </div>

            {/* File Checklist */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              {[
                'Trial_Balance.xlsx',
                'Day_Book.xlsx',
                'Party_Outstanding.xlsx',
                'Stock_Valuation.xlsx',
                'Profit_Loss_and_Balance_Sheet.xlsx',
                'GSTR1_Report.json',
                'GSTR3B_Summary.xlsx',
                'TallyPrime_Export.xml',
                'MCA_Audit_Trail.xlsx',
              ].map((file) => (
                <div
                  key={file}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-border bg-background/60 text-muted-foreground truncate"
                  title={file}
                >
                  <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                  <span className="truncate font-mono text-[10px]">{file}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button variant="primary" disabled={generatingPkg} onClick={handleGenerateAuditPackage}>
                {generatingPkg ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <FileArchive className="w-4 h-4 mr-1.5" />
                )}
                Generate Complete CA Audit Folder
              </Button>
              {lastPkgResult && (
                <Button
                  variant="outline"
                  onClick={() => window.api.openBackupFolder(lastPkgResult.packageDir)}
                >
                  <FolderOpen className="w-4 h-4 mr-1.5" />
                  Open Output Folder
                </Button>
              )}
            </div>

            {lastPkgResult && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/20 p-3.5 text-xs space-y-1">
                <div className="font-bold text-emerald-800 dark:text-emerald-300">
                  Generated {lastPkgResult.filesCreated.length} audit files cleanly:
                </div>
                <div className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400 break-all">
                  {lastPkgResult.packageDir}
                </div>
              </div>
            )}
          </div>

          {/* Direct CA Dispatch Card (WhatsApp, SMTP Email, Google Drive) */}
          <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-foreground">Share Package Directly With Your CA</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Dispatch generated statutory statements via WhatsApp, attached SMTP email, or encrypted Google Drive sync.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end">
              <div className="flex-1">
                <Input
                  label="CA Recipient Email"
                  type="email"
                  value={caDispatchEmail}
                  onChange={(e) => setCaDispatchEmail(e.target.value)}
                  placeholder="auditor@cafirm.in"
                />
              </div>
              <Button
                variant="outline"
                onClick={handleEmailDispatch}
                disabled={sendingEmail}
                className="shrink-0"
              >
                {sendingEmail ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Mail className="w-4 h-4 mr-1.5" />}
                Email Package {driveStatus?.smtpConfigured ? '(SMTP)' : '(Draft)'}
              </Button>
            </div>

            <div className="flex flex-wrap gap-3 pt-1 border-t border-border/60">
              <Button variant="outline" size="sm" onClick={handleWhatsAppShare}>
                <MessageCircle className="w-4 h-4 mr-1.5 text-emerald-600" />
                Send Summary via WhatsApp
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={uploadingDrive}
                onClick={handleUploadDriveBackup}
                className="gap-1.5"
              >
                {uploadingDrive ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : driveStatus?.isConnected && driveStatus?.user?.picture && !driveAvatarFailed ? (
                  <img
                    src={driveStatus.user.picture}
                    alt={driveStatus.user.name || 'Google Profile'}
                    referrerPolicy="no-referrer"
                    onError={() => setDriveAvatarFailed(true)}
                    className="w-4 h-4 rounded-full object-cover shrink-0"
                  />
                ) : driveStatus?.isConnected ? (
                  <span className="w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                    {(driveStatus.user?.email || 'G')[0].toUpperCase()}
                  </span>
                ) : (
                  <CloudUpload className="w-4 h-4 text-blue-600" />
                )}
                {driveStatus?.isConnected
                  ? `Backup to Drive (${driveStatus.user?.email})`
                  : 'Upload Encrypted Snapshot to Google Drive'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </UtilitiesPageShell>
  );
};
