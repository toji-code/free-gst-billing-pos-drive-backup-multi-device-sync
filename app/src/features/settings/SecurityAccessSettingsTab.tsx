import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Users,
  CheckCircle2,
  Smartphone,
  Globe,
  HelpCircle,
  FileKey2,
  ShieldAlert,
  ArrowUpRight,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { SecurityStatusSnapshot } from '../../types/user';
import { useAuthStore } from '../../store/auth.store';
import { useUIStore } from '../../store/ui.store';
import { SecuritySetupWizardModal } from './SecuritySetupWizardModal';

export const SecurityAccessSettingsTab: React.FC<{ highlightKey?: string | null }> = () => {
  const { refreshSecurityStatus, checkAuthStatus } = useAuthStore();
  const { setCurrentRoute } = useUIStore();
  const [status, setStatus] = useState<SecurityStatusSnapshot | null>(null);
  const [wizardMode, setWizardMode] = useState<'APP_LOCK' | 'MULTI_USER_STAFF' | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadStatus = async () => {
    const snap = await refreshSecurityStatus();
    if (snap) setStatus(snap);
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleToggleMode = async (target: 'APP_LOCK' | 'MULTI_USER_STAFF') => {
    setFeedback(null);
    if (!status) return;
    const isAlreadyActive = status.activeMode === target;
    if (isAlreadyActive) {
      setBusy(true);
      try {
        const res = await window.api.disableAllLocks();
        if (res.success && res.status) {
          setStatus(res.status);
          await refreshSecurityStatus();
          setFeedback('Security lock turned OFF — app opens directly into dashboard on startup.');
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    setWizardMode(target);
  };

  const activeMode = status?.activeMode || 'OFF';

  return (
    <div className="space-y-4">
      <Card className="border-border/80 bg-card/90">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base font-extrabold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              Security &amp; Access Control (Zero-Friction by Default)
            </CardTitle>
            <Badge
              variant={activeMode === 'OFF' ? 'secondary' : 'success'}
              className="text-xs font-mono"
            >
              {activeMode === 'APP_LOCK'
                ? 'MODE A: DEVICE APP LOCK ON'
                : activeMode === 'MULTI_USER_STAFF'
                  ? 'MODE B: MULTI-USER STAFF PIN ON'
                  : 'OPEN WORKSPACE (LOCKS OFF)'}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Both locks are OFF by default so offline accounting launches immediately. Mode A (Device App Lock) and Mode B (Multi-User Staff PIN) are mutually exclusive—enabling either requires completing the 3-Step Offline Recovery Setup.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {feedback && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {feedback}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Mode A: App Lock */}
            <div
              className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-4 ${
                activeMode === 'APP_LOCK'
                  ? 'border-primary bg-primary/5 shadow-sm'
                  : 'border-border bg-secondary/25'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Lock className="w-4 h-4 text-primary" />
                    App Lock (Device-Only PIN)
                  </h4>
                  <Badge variant={activeMode === 'APP_LOCK' ? 'success' : 'outline'}>
                    {activeMode === 'APP_LOCK' ? 'ON' : 'OFF'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Locks BGS Billing on <strong>this PC only</strong> (encrypted in OS Credential Vault). Ideal for solo owners on shared computers. Never forces a lock onto other synced LAN/Drive terminals.
                </p>
                {activeMode === 'APP_LOCK' && (
                  <p className="text-[11px] font-mono text-primary">
                    Idle Auto-Lock:{' '}
                    {status?.appLockIdleMins ? `${status.appLockIdleMins} minutes` : 'Startup only'}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  variant={activeMode === 'APP_LOCK' ? 'danger' : 'primary'}
                  onClick={() => void handleToggleMode('APP_LOCK')}
                  className="text-xs"
                >
                  {activeMode === 'APP_LOCK' ? 'Disable App Lock' : 'Enable App Lock (3-Step Setup)'}
                </Button>
                {activeMode === 'APP_LOCK' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setWizardMode('APP_LOCK')}
                    className="text-xs"
                  >
                    Re-Enroll PIN / TOTP
                  </Button>
                )}
              </div>
            </div>

            {/* Mode B: Multi-User Staff PIN */}
            <div
              className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-4 ${
                activeMode === 'MULTI_USER_STAFF'
                  ? 'border-primary bg-primary/5 shadow-sm'
                  : 'border-border bg-secondary/25'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Users className="w-4 h-4 text-blue-500" />
                    Multi-User Staff PIN (Company-Wide)
                  </h4>
                  <Badge variant={activeMode === 'MULTI_USER_STAFF' ? 'success' : 'outline'}>
                    {activeMode === 'MULTI_USER_STAFF' ? 'ON' : 'OFF'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Enables PIN-protected role accounts (Admin / Manager / Cashier / Accountant) stored inside the company database and synced across LAN &amp; Drive terminals. Adds <strong>Switch User (Ctrl+L)</strong> to top bar.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  variant={activeMode === 'MULTI_USER_STAFF' ? 'danger' : 'primary'}
                  onClick={() => void handleToggleMode('MULTI_USER_STAFF')}
                  className="text-xs"
                >
                  {activeMode === 'MULTI_USER_STAFF'
                    ? 'Disable Staff PIN Mode'
                    : 'Enable Staff PIN Mode (3-Step Setup)'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentRoute('sync-manage-users')}
                  className="text-xs flex items-center gap-1"
                >
                  Manage Staff Profiles
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>

          {/* Active 4-Layer Recovery Summary */}
          <div className="p-4 rounded-2xl border border-border bg-secondary/20 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              4-Layer Zero-Lockout Recovery Enrollment Status
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <p className="font-semibold">1. TOTP App</p>
                  <p className="text-[10px] text-muted-foreground">
                    {status?.hasTotpConfigured ? 'Paired & Ready' : 'Paired during wizard'}
                  </p>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
                <Globe className="w-4 h-4 text-blue-500 shrink-0" />
                <div>
                  <p className="font-semibold">2. Google Sign-In</p>
                  <p className="text-[10px] text-muted-foreground truncate max-w-[140px]">
                    {status?.googleConnected ? status.googleEmail || 'Connected' : 'Available when online'}
                  </p>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
                <div className="flex items-center text-emerald-500 shrink-0">
                  <HelpCircle className="w-3.5 h-3.5" />
                  <FileKey2 className="w-3.5 h-3.5 -ml-0.5" />
                </div>
                <div>
                  <p className="font-semibold">3. Questions &amp; .bgskey</p>
                  <p className="text-[10px] text-muted-foreground">
                    {status?.hasSecurityQuestions && status?.hasRecoveryKeyFile
                      ? 'Enrolled & Saved'
                      : 'Enrolled during wizard'}
                  </p>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-background/70 border border-border flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
                <div>
                  <p className="font-semibold">4. OS Admin Rescue</p>
                  <p className="text-[10px] text-muted-foreground">Always Ready Offline</p>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <SecuritySetupWizardModal
        isOpen={Boolean(wizardMode)}
        mode={wizardMode || 'APP_LOCK'}
        onClose={() => setWizardMode(null)}
        onActivated={async (nextStatus) => {
          setStatus(nextStatus);
          setWizardMode(null);
          await refreshSecurityStatus();
          await checkAuthStatus();
          setFeedback(
            nextStatus.activeMode === 'APP_LOCK'
              ? 'Device App Lock enabled with 4-layer recovery!'
              : 'Multi-User Staff PIN enabled with 4-layer recovery!'
          );
        }}
      />
    </div>
  );
};
