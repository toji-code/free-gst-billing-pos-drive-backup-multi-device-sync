import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { DiscoveredLanHost } from '../../types/sync';
import { useCompanyStore } from '../../store/company.store';

interface JoinHostOnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCompanyReady: () => Promise<void> | void;
}

type ModalPhase = 'discover' | 'syncing' | 'done' | 'error';

const STAGES = [
  'Connecting & authenticating with Host PC',
  'Downloading company snapshot',
  'Verifying SHA-256 & SQLite integrity',
  'Initializing isolated workspace & WAL',
  'Finalizing indexes & client pairing',
];

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const JoinHostOnboardingModal: React.FC<JoinHostOnboardingModalProps> = ({
  isOpen,
  onClose,
  onCompanyReady,
}) => {
  const [phase, setPhase] = useState<ModalPhase>('discover');
  const [hosts, setHosts] = useState<DiscoveredLanHost[]>([]);
  const [scanning, setScanning] = useState(false);
  const [hostIp, setHostIp] = useState('');
  const [hostPort, setHostPort] = useState('47820');
  const [pairingPin, setPairingPin] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [progress, setProgress] = useState({ percent: 0, stage: STAGES[0], detail: '' });
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [doneInfo, setDoneInfo] = useState<{
    hostName: string;
    companyName: string;
    companyUuid?: string;
    upsertedRows: number;
  } | null>(null);
  const timerRef = useRef<number | null>(null);

  const isLocked = phase === 'syncing';

  const scanHosts = async () => {
    setScanning(true);
    try {
      const res = await window.api?.discoverLanHosts?.();
      if (res?.success && Array.isArray(res.hosts)) {
        setHosts(res.hosts);
      }
    } catch {
      // ignore transient UDP scan error
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setPhase('discover');
      setTestResult(null);
      setErrorMsg('');
      setProgress({ percent: 0, stage: STAGES[0], detail: '' });
      setElapsedSec(0);
      setDoneInfo(null);
      return;
    }
    void scanHosts();
    const id = window.setInterval(() => {
      if (phase === 'discover') void scanHosts();
    }, 3000);
    return () => window.clearInterval(id);
  }, [isOpen, phase]);

  useEffect(() => {
    if (phase !== 'syncing') {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    setElapsedSec(0);
    timerRef.current = window.setInterval(() => setElapsedSec((p) => p + 1), 1000);
    return () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [phase]);

  useEffect(() => {
    if (!isOpen || phase !== 'syncing') return;
    const unsub = window.api?.onFullCompanySyncProgress?.((payload: any) => {
      setProgress({
        percent: Math.max(0, Math.min(100, Number(payload?.percent || 0))),
        stage: String(payload?.stage || payload?.label || 'Syncing...'),
        detail: String(payload?.detail || ''),
      });
    });
    return () => {
      unsub?.();
    };
  }, [isOpen, phase]);

  const handleTestConnection = async () => {
    const ip = hostIp.trim();
    const port = Number(hostPort) || 47820;
    if (!ip) {
      setTestResult({ ok: false, msg: 'Enter or select a Host IP address first.' });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const r = await window.api.testLanConnection({ hostIp: ip, hostPort: port });
      if (r.success) {
        setTestResult({
          ok: true,
          msg: `Reachable (${r.latencyMs ?? 1}ms) — ${r.hostDeviceName || ip}`,
        });
      } else {
        setTestResult({ ok: false, msg: r.error || `Cannot reach ${ip}:${port}` });
      }
    } catch (err: any) {
      setTestResult({ ok: false, msg: err?.message || 'Connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  const handleAllowFirewall = async () => {
    try {
      const r = await window.api.allowWindowsFirewall();
      setTestResult({ ok: r.success, msg: r.message });
    } catch (err: any) {
      setTestResult({ ok: false, msg: err?.message || 'Failed to update Windows Firewall rules.' });
    }
  };

  const handleStartSync = async () => {
    const ip = hostIp.trim();
    const port = Number(hostPort) || 47820;
    const pin = pairingPin.trim();
    if (!ip || pin.length !== 6) {
      setTestResult({ ok: false, msg: 'Enter Host IP Address and 6-Digit Pairing PIN.' });
      return;
    }

    setPhase('syncing');
    setErrorMsg('');
    setProgress({ percent: 10, stage: STAGES[0], detail: `${ip}:${port}` });

    try {
      const pairRes = await window.api.pairLanHost({
        hostIp: ip,
        hostPort: port,
        pairingPin: pin,
        bootstrap: true,
      });

      if (!pairRes?.success) {
        setErrorMsg(pairRes?.error || 'Could not authenticate or sync from Host PC.');
        setPhase('error');
        return;
      }

      setProgress({ percent: 100, stage: 'Sync completed!', detail: '' });
      setDoneInfo({
        hostName: pairRes.hostDeviceName || ip,
        companyName: pairRes.status?.config?.pairedHostName || pairRes.hostDeviceName || 'Synced Company',
        companyUuid: pairRes.companyUuid,
        upsertedRows: Number(pairRes.upsertedRows || 0),
      });
      setPhase('done');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unexpected error while syncing from Host PC.');
      setPhase('error');
    }
  };

  const handleOpenSynced = async () => {
    await useCompanyStore.getState().fetchCompanies();
    window.dispatchEvent(new CustomEvent('bgs:data-changed'));
    await onCompanyReady();
    onClose();
  };

  const activeStageIdx = progress.percent >= 90 ? 4 : progress.percent >= 70 ? 3 : progress.percent >= 45 ? 2 : progress.percent >= 20 ? 1 : 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isLocked) onClose();
      }}
      title={
        phase === 'syncing'
          ? 'Syncing from Host PC...'
          : phase === 'done'
            ? 'Sync Completed Successfully'
            : phase === 'error'
              ? 'Could Not Sync from Host'
              : 'Sync from Host Device (LAN)'
      }
      description={
        phase === 'discover'
          ? 'Connect this PC as a counter terminal to an existing Host PC on your Wi-Fi / LAN.'
          : phase === 'syncing'
            ? 'Please keep the app open and stay connected to Wi-Fi.'
            : undefined
      }
      maxWidth="2xl"
      locked={isLocked}
    >
      {phase === 'discover' && (
        <div className="space-y-4 py-1">
          {/* Auto-Discovered LAN Hosts */}
          <div className="rounded-xl border border-border bg-secondary/25 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <Wifi className={`w-3.5 h-3.5 text-emerald-500 ${scanning ? 'animate-pulse' : ''}`} />
                <span>Auto-Discovered LAN Hosts on Wi-Fi (UDP 47821)</span>
              </div>
              <button
                type="button"
                onClick={() => void scanHosts()}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                <RefreshCw className={`w-3 h-3 ${scanning ? 'animate-spin' : ''}`} />
                Scan
              </button>
            </div>
            {hosts.length === 0 ? (
              <div className="text-[11px] text-muted-foreground py-2">
                0 hosts found yet — make sure Host Mode is ON on the main PC, or enter its IP below.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {hosts.map((h) => (
                  <button
                    key={h.deviceId}
                    type="button"
                    onClick={() => {
                      setHostIp(h.ip);
                      setHostPort(String(h.port || 47820));
                    }}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      hostIp === h.ip
                        ? 'border-primary bg-primary/10'
                        : 'border-border bg-card hover:border-primary/40'
                    }`}
                  >
                    <div className="text-xs font-bold text-foreground truncate">{h.deviceName}</div>
                    <div className="text-[10.5px] text-muted-foreground truncate">{h.companyName}</div>
                    <div className="text-[10px] font-mono text-primary mt-0.5">
                      {h.ip}:{h.port || 47820}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Manual Host Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
            <div className="sm:col-span-6">
              <label className="block font-semibold mb-1 text-foreground">Host IP Address *</label>
              <input
                type="text"
                value={hostIp}
                onChange={(e) => setHostIp(e.target.value)}
                placeholder="e.g. 192.168.31.142"
                className="w-full h-9 px-3 rounded-lg bg-background border border-input font-mono text-foreground"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold mb-1 text-foreground">Port</label>
              <input
                type="number"
                value={hostPort}
                onChange={(e) => setHostPort(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-background border border-input font-mono text-foreground"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block font-semibold mb-1 text-foreground">6-Digit PIN *</label>
              <input
                type="text"
                maxLength={6}
                value={pairingPin}
                onChange={(e) => setPairingPin(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="w-full h-9 px-3 rounded-lg bg-background border border-input font-mono tracking-widest text-foreground"
              />
            </div>
          </div>

          {testResult && (
            <div
              className={`p-2.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 flex-wrap ${
                testResult.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              <span>{testResult.msg}</span>
              {!testResult.ok && (
                <button
                  type="button"
                  onClick={handleAllowFirewall}
                  className="inline-flex items-center gap-1 rounded border border-rose-500/40 px-2 py-0.5 text-[10.5px] font-semibold hover:bg-rose-500/20"
                >
                  <ShieldCheck className="w-3 h-3" />
                  Allow in Windows Firewall
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleTestConnection} disabled={testing} className="gap-1.5 text-xs">
                <Wifi className={`w-3.5 h-3.5 ${testing ? 'animate-pulse' : ''}`} />
                <span>{testing ? 'Testing...' : 'Test LAN Connection'}</span>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleAllowFirewall} className="gap-1.5 text-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                <span>Allow in Windows Firewall</span>
              </Button>
            </div>
            <Button type="button" onClick={handleStartSync} className="gap-1.5 text-xs">
              <span>Sync Full Company Data from Host</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      )}

      {phase === 'syncing' && (
        <div className="space-y-4 py-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">{progress.stage}</span>
            <span className="font-mono text-muted-foreground">
              {progress.percent}% • {formatElapsed(elapsedSec)}
            </span>
          </div>
          <div className="w-full h-3 rounded-full bg-secondary overflow-hidden">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${Math.max(5, progress.percent)}%` }}
            />
          </div>
          <div className="space-y-1.5 pt-1">
            {STAGES.map((label, idx) => {
              const done = idx < activeStageIdx;
              const active = idx === activeStageIdx;
              return (
                <div key={label} className="flex items-center gap-2 text-xs">
                  {done ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : active ? (
                    <Loader2 className="w-3.5 h-3.5 text-primary animate-spin shrink-0" />
                  ) : (
                    <div className="w-3.5 h-3.5 rounded-full border border-border shrink-0" />
                  )}
                  <span className={done || active ? 'text-foreground font-medium' : 'text-muted-foreground'}>
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Sync in progress — do not close the app or disconnect from Wi-Fi.</span>
          </div>
        </div>
      )}

      {phase === 'done' && doneInfo && (
        <div className="space-y-4 py-1">
          <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-3">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <div className="text-sm font-bold text-foreground">{doneInfo.companyName}</div>
              <div className="text-xs text-emerald-700 dark:text-emerald-300">
                Connected to Host &quot;{doneInfo.hostName}&quot; • {doneInfo.upsertedRows.toLocaleString()} records synced
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl border border-border bg-card">
              <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Role</div>
              <div className="font-bold text-foreground mt-0.5 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-primary" />
                Counter Terminal (Client)
              </div>
            </div>
            <div className="p-3 rounded-xl border border-border bg-card">
              <div className="text-[10.5px] uppercase tracking-wider text-muted-foreground">Status</div>
              <div className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                SQLite Integrity: OK • WAL Mode Active
              </div>
            </div>
            {doneInfo.companyUuid && (
              <div className="sm:col-span-2 p-2.5 rounded-xl border border-border bg-secondary/30 font-mono text-[11px] text-muted-foreground">
                Company ID: {doneInfo.companyUuid}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-border">
            <Button type="button" onClick={handleOpenSynced} className="gap-1.5">
              <span>Open Synced Company</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {phase === 'error' && (
        <div className="space-y-4 py-2">
          <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Could not complete LAN sync</div>
              <div className="mt-1">{errorMsg}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setPhase('discover')} className="gap-1.5 text-xs">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={handleAllowFirewall} className="gap-1.5 text-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                Allow in Windows Firewall
              </Button>
              <Button type="button" size="sm" onClick={handleStartSync} className="text-xs">
                Retry
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
