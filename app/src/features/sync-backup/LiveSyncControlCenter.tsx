import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  DownloadCloud,
  Laptop,
  Network,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  DiscoveredCloudCompany,
  DiscoveredLanHost,
  DriveDeltaPollIntervalSec,
  LanRole,
  SyncMode,
  SyncStatusSnapshot,
  SyncTransferProgressEvent,
} from '../../types/sync';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { FullCompanySyncModal, FullCompanySyncProgressState } from './FullCompanySyncModal';

interface LiveSyncControlCenterProps {
  isOwner: boolean;
  isGoogleConnected: boolean;
  googleEmail: string;
  onConnectGoogle: () => Promise<void>;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

const SYNC_MODE_CARDS: Array<{
  mode: SyncMode;
  title: string;
  badge: string;
  desc: string;
  diagram: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    mode: 'OFFLINE',
    title: 'None (Standalone Offline PC)',
    badge: 'Single PC',
    desc: '100% local offline billing with zero network sync traffic.',
    diagram: 'This PC -> Local SQLite Vault',
    icon: WifiOff,
  },
  {
    mode: 'LAN_ONLY',
    title: 'Local Wi-Fi / LAN Sync Only',
    badge: '<15ms Real-Time',
    desc: 'Instant peer-to-peer sync between shop counters over Wi-Fi/Ethernet. Zero internet needed.',
    diagram: 'LAN Host PC <-> WebSocket <-> Counter Terminals',
    icon: Wifi,
  },
  {
    mode: 'DRIVE_DELTA',
    title: 'Google Drive Live Delta Sync',
    badge: 'Cross-Internet',
    desc: 'Polls compact JSON delta packets via Google Drive for shop-to-home or CA PCs.',
    diagram: 'PC A -> /BGS_Live_Sync/ -> PC B (5-15s)',
    icon: Cloud,
  },
  {
    mode: 'HYBRID',
    title: 'Hybrid Dual Sync (LAN + Drive)',
    badge: 'Maximum Power',
    desc: 'Counters sync in <15ms on LAN while Host relays deltas to Google Drive for remote Owner PCs.',
    diagram: 'Counters <-> Host PC <-> Google Drive <-> Remote PC',
    icon: Zap,
  },
];

export const LiveSyncControlCenter: React.FC<LiveSyncControlCenterProps> = ({
  isOwner,
  isGoogleConnected,
  googleEmail,
  onConnectGoogle,
  onFeedback,
}) => {
  const [status, setStatus] = useState<SyncStatusSnapshot | null>(null);
  const [discoveredHosts, setDiscoveredHosts] = useState<DiscoveredLanHost[]>([]);
  const [busy, setBusy] = useState(false);
  const [preSwapModal, setPreSwapModal] = useState<{
    pendingOutboxCount: number;
    latestLocalTxnRef: string | null;
    latestLocalTxnDate: string | null;
    companyDbSizeBytes: number;
  } | null>(null);

  // Editable device identity
  const [deviceName, setDeviceName] = useState('');
  const [terminalPrefix, setTerminalPrefix] = useState('');
  const [lanPortInput, setLanPortInput] = useState('47820');

  // Client pairing inputs
  const initialSnap = useMemo(() => getInitialRouteSnapshot('sync-multi-pc'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [pairIp, setPairIp] = useState(
    () => (typeof initialSnapFilters?.pairIp === 'string' ? initialSnapFilters.pairIp : '')
  );
  const [pairPort, setPairPort] = useState(
    () => (typeof initialSnapFilters?.pairPort === 'string' ? initialSnapFilters.pairPort : '47820')
  );
  const [pairPin, setPairPin] = useState('');

  useRouteNavigationState({
    route: 'sync-multi-pc',
    filters: { pairIp, pairPort },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.pairIp === 'string') setPairIp(f.pairIp);
      if (typeof f.pairPort === 'string') setPairPort(f.pairPort);
    },
  });

  // Live transfer progress, host peer activity notification & cloud discovery
  const [transferProgress, setTransferProgress] = useState<SyncTransferProgressEvent | null>(null);
  const [peerNotice, setPeerNotice] = useState<string | null>(null);
  const [cloudCompanies, setCloudCompanies] = useState<DiscoveredCloudCompany[]>([]);
  const [discoveringCloud, setDiscoveringCloud] = useState(false);
  const [testingLan, setTestingLan] = useState(false);
  const [lanTestResult, setLanTestResult] = useState<{
    success: boolean;
    message: string;
    diagnostic?: string;
  } | null>(null);

  // Large Full-Company Sync Progress Modal state
  const { activeCompany, fetchCompanies, switchCompany } = useCompanyStore();
  const { setCurrentRoute } = useUIStore();
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncModalRunning, setSyncModalRunning] = useState(false);
  const [syncModalMode, setSyncModalMode] = useState<'import_new' | 'replace_current'>('import_new');
  const [syncModalError, setSyncModalError] = useState<string | null>(null);
  const [syncModalResultCompanyId, setSyncModalResultCompanyId] = useState<string | null>(null);
  const [syncModalProgress, setSyncModalProgress] = useState<FullCompanySyncProgressState>({
    percent: 0,
    stageId: 'connecting',
    stageLabel: 'Connecting to Host PC...',
    detail: 'Preparing atomic database sync.',
  });

  useEffect(() => {
    const apiAny = window.api as any;
    if (typeof apiAny?.onFullCompanySyncProgress !== 'function') return;
    const unsubscribe = apiAny.onFullCompanySyncProgress((payload: FullCompanySyncProgressState) => {
      setSyncModalProgress((prev) => ({
        ...prev,
        ...payload,
        percent: Math.min(100, Math.max(0, Math.round(Number(payload?.percent || 0)))),
      }));
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const runFullCompanySyncWithModal = async (choice: 'import_new' | 'replace_current') => {
    setPreSwapModal(null);
    setSyncModalMode(choice);
    setSyncModalError(null);
    setSyncModalResultCompanyId(null);
    setSyncModalProgress({
      percent: 10,
      stageId: 'connecting',
      stageLabel: 'Connecting to Host PC & pausing background jobs...',
      detail: 'Acquiring maintenance lock.',
      hostName: cfg.pairedHostName || cfg.pairedHostIp || 'LAN Host',
      companyName: activeCompany?.name || 'Host Company',
      companyUuid: activeCompany?.companyUuid,
      mode: choice === 'import_new' ? 'created' : 'updated',
    });
    setSyncModalOpen(true);
    setSyncModalRunning(true);
    setBusy(true);
    try {
      const r = await window.api.pullLanBootstrap(choice);
      if (r.success) {
        await fetchCompanies();
        setSyncModalResultCompanyId(r.newCompanyId || activeCompany?.id || null);
        setSyncModalProgress((prev) => ({
          ...prev,
          percent: 100,
          stageId: 'completed',
          stageLabel: 'Sync Completed Successfully',
          detail:
            choice === 'import_new'
              ? `Imported "${r.newCompanyName || 'Host Company'}" as a new isolated company.`
              : `Updated current company (${r.upsertedRows || 0} rows synced).`,
          companyName: r.newCompanyName || prev.companyName,
          mode: choice === 'import_new' ? 'created' : 'updated',
        }));
        onFeedback(
          'success',
          choice === 'import_new'
            ? `Imported "${r.newCompanyName || 'Host Company'}" as a new company (${r.upsertedRows || 0} rows).`
            : `Full company sync replaced current company (${r.upsertedRows || 0} rows pulled).`
        );
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      } else {
        const msg = r.error || 'Full-company sync failed.';
        setSyncModalError(msg);
        setSyncModalProgress((prev) => ({
          ...prev,
          stageId: 'error',
          stageLabel: 'Sync Failed',
          detail: msg,
          error: msg,
        }));
        onFeedback('error', msg);
      }
    } catch (err: any) {
      const msg = err?.message || 'Full-company sync failed unexpectedly.';
      setSyncModalError(msg);
      setSyncModalProgress((prev) => ({
        ...prev,
        stageId: 'error',
        stageLabel: 'Sync Failed',
        detail: msg,
        error: msg,
      }));
      onFeedback('error', msg);
    } finally {
      setSyncModalRunning(false);
      setBusy(false);
    }
  };

  const refreshStatus = useCallback(async () => {
    try {
      const [stRes, discRes] = await Promise.all([
        window.api.getSyncStatus(),
        window.api.discoverLanHosts(),
      ]);
      if (stRes.success && stRes.status) {
        setStatus(stRes.status);
        setDeviceName(stRes.status.config.deviceName || '');
        setTerminalPrefix(stRes.status.config.terminalPrefix || '');
        setLanPortInput(String(stRes.status.config.lanPort || 47820));
        if (stRes.status.config.pairedHostIp && !pairIp) {
          setPairIp(stRes.status.config.pairedHostIp);
          setPairPort(String(stRes.status.config.pairedHostPort || 47820));
        }
      }
      if (discRes.success) {
        setDiscoveredHosts(discRes.hosts || []);
      }
    } catch (err) {
      console.error('[LiveSyncControlCenter] Failed fetching sync status:', err);
    }
  }, [pairIp]);

  useEffect(() => {
    void refreshStatus();
    const unsub = window.api.onSyncStatusChanged?.((next) => {
      setStatus(next);
    });
    const unsubProgress = window.api.onSyncTransferProgress?.((prog) => {
      const done = Boolean(prog.cleared || prog.idle || prog.stage === 'idle' || prog.percent >= 100);
      setTransferProgress(done ? null : prog);
      if (done) {
        void refreshStatus();
      }
    });
    const unsubPeer = window.api.onSyncPeerActivity?.((act) => {
      if (act?.message) {
        setPeerNotice(act.message);
        onFeedback('success', act.message);
      }
      void refreshStatus();
    });
    const timer = setInterval(() => {
      void window.api.discoverLanHosts().then((r) => {
        if (r.success) setDiscoveredHosts(r.hosts || []);
      });
    }, 4000);
    return () => {
      unsub?.();
      unsubProgress?.();
      unsubPeer?.();
      clearInterval(timer);
    };
  }, [refreshStatus, onFeedback]);

  // Safety auto-clear if a streaming banner does not receive an update within 12s
  useEffect(() => {
    if (!transferProgress) return;
    const timeout = setTimeout(() => setTransferProgress(null), 12_000);
    return () => clearTimeout(timeout);
  }, [transferProgress]);

  const updateCfg = async (partial: Record<string, any>, message?: string) => {
    if (!isOwner) {
      onFeedback('error', 'Only the Master Owner can modify multi-PC sync settings.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.api.updateSyncConfig(partial);
      if (res.success && res.status) {
        setStatus(res.status);
        if (message) onFeedback('success', message);
      } else {
        onFeedback('error', res.error || 'Failed updating sync configuration.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateCfg(
      {
        deviceName: deviceName.trim() || 'Billing-PC',
        terminalPrefix: terminalPrefix.trim().toUpperCase(),
        lanPort: Number(lanPortInput) || 47820,
      },
      'Updated local PC identity and terminal voucher prefix.'
    );
  };

  const handlePairClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (!pairIp.trim() || !pairPin.trim()) {
      onFeedback('error', 'Enter Host IP Address and 6-Digit Pairing PIN.');
      return;
    }
    setBusy(true);
    try {
      const res = await window.api.pairLanHost({
        hostIp: pairIp.trim(),
        hostPort: Number(pairPort) || 47820,
        pairingPin: pairPin.trim(),
        bootstrap: true,
      });
      if (res.success) {
        if (res.status) setStatus(res.status);
        setPairPin('');
        onFeedback(
          'success',
          `Paired with LAN Host "${res.hostDeviceName}" & synchronized ${res.upsertedRows || 0} records!`
        );
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      } else {
        onFeedback('error', res.error || 'LAN pairing failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    try {
      const res = await window.api.syncNow();
      if (res.status) setStatus(res.status);
      if (res.success) {
        onFeedback(
          'success',
          `Sync complete! LAN (↑${res.lanPushed || 0} ↓${res.lanPulled || 0}) • Drive (↑${res.drivePushed || 0} ↓${res.drivePulled || 0})`
        );
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      } else {
        onFeedback('error', res.error || 'Sync failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegeneratePin = async () => {
    if (!isOwner) return;
    setBusy(true);
    try {
      const res = await window.api.regenerateLanPairingPin();
      if (res.success && res.status) {
        setStatus(res.status);
        onFeedback('success', 'Generated new 6-digit LAN Pairing PIN.');
      } else {
        onFeedback('error', res.error || 'Could not regenerate PIN.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDiscoverCloud = async () => {
    setDiscoveringCloud(true);
    try {
      const res = await window.api.discoverCloudCompanies();
      if (res.success) {
        setCloudCompanies(res.companies || []);
        onFeedback(
          'success',
          `Found ${res.companies?.length || 0} synced company folder(s) in /BGS_Live_Sync/.`
        );
      } else {
        onFeedback('error', res.error || 'Could not scan Google Drive.');
      }
    } finally {
      setDiscoveringCloud(false);
    }
  };

  const handleJoinCloud = async (
    company: DiscoveredCloudCompany,
    mode: 'JOIN_TERMINAL' | 'PROMOTE_HOST'
  ) => {
    setBusy(true);
    try {
      const res = await window.api.joinCloudCompany({ company, mode });
      if (res.success) {
        if (res.status) setStatus(res.status);
        onFeedback(
          'success',
          mode === 'PROMOTE_HOST'
            ? `Promoted to Primary Host for "${company.companyName}" (${res.upsertedRows || 0} rows synced).`
            : `Joined "${company.companyName}" as Secondary Terminal (${res.upsertedRows || 0} rows synced).`
        );
        window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      } else {
        onFeedback('error', res.error || 'Could not join cloud company.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePeer = async (deviceId: string, deviceNameLabel: string) => {
    setBusy(true);
    try {
      const res = await window.api.revokePeerAccess(deviceId);
      if (res.success && res.status) {
        setStatus(res.status);
        onFeedback('success', `Revoked sync access & triggered remote wipe for "${deviceNameLabel}".`);
      } else {
        onFeedback('error', res.error || 'Failed revoking peer access.');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!status) {
    return (
      <div className="p-8 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
        Initializing Multi-PC Sync Engine telemetry...
      </div>
    );
  }

  const cfg = status.config;
  const usesLan = cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID';
  const usesDrive = cfg.syncMode === 'DRIVE_DELTA' || cfg.syncMode === 'HYBRID';

  return (
    <div className="space-y-6">
      {/* 1. 4-Mode Strategy Selector */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-foreground">
              Choose Multi-PC Synchronization Architecture
            </h3>
            <p className="text-[11px] text-muted-foreground">
              {isOwner
                ? 'Run standalone offline, instant Wi-Fi LAN between shop counters, Google Drive Delta across cities, or Hybrid Dual Sync'
                : 'Manager view: live sync status & manual Sync Now enabled (Owner controls topology)'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={refreshStatus}
              className="text-xs gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </Button>
            {cfg.syncMode !== 'OFFLINE' && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={handleSyncNow}
                className="text-xs font-bold gap-1.5 bg-primary text-primary-foreground"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{busy ? 'Syncing...' : 'Sync Now'}</span>
              </Button>
            )}
          </div>
        </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {SYNC_MODE_CARDS.map((card) => {
            const Icon = card.icon;
            const selected = cfg.syncMode === card.mode;
            const needsGoogle =
              (card.mode === 'DRIVE_DELTA' || card.mode === 'HYBRID') && !isGoogleConnected;
            return (
              <button
                key={card.mode}
                type="button"
                disabled={!isOwner || busy}
                onClick={() => updateCfg({ syncMode: card.mode }, `Switched sync mode to ${card.title}`)}
                className={`p-4 rounded-2xl border text-left transition-all flex flex-col justify-between gap-3 ${
                  selected
                    ? 'border-primary bg-primary/10 ring-1 ring-primary shadow-sm'
                    : 'border-border bg-card hover:bg-secondary/40'
                } ${!isOwner ? 'opacity-85 cursor-default' : 'cursor-pointer'}`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`p-2 rounded-xl ${
                        selected ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-secondary text-foreground font-mono">
                      {needsGoogle ? 'Sign in with Google' : card.badge}
                    </span>
                  </div>
                  <div className="font-bold text-xs text-foreground">{card.title}</div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">{card.desc}</p>
                </div>
                <div className="text-[10px] font-mono px-2 py-1 rounded-lg bg-secondary/60 text-muted-foreground truncate">
                  {card.diagram}
                </div>
              </button>
            );
          })}
        </div>

        {/* Synchronized Live Snapshot Transfer Progress Bar (Host & Client) */}
        {transferProgress && (
          <div className="p-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-300">
              <span>
                {transferProgress.direction === 'SEND' ? 'Streaming to' : 'Receiving from'}{' '}
                {transferProgress.peerName}: {transferProgress.stage}
              </span>
              <span className="font-mono">{transferProgress.percent}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-background/70 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, transferProgress.percent))}%` }}
              />
            </div>
            {transferProgress.rowsProcessed !== undefined && transferProgress.totalRows !== undefined && (
              <p className="text-[11px] font-mono text-muted-foreground">
                {transferProgress.rowsProcessed} / {transferProgress.totalRows} records processed atomically
              </p>
            )}
          </div>
        )}

        {peerNotice && (
          <div className="px-4 py-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300 flex items-center justify-between gap-2">
            <span>{peerNotice}</span>
            <button type="button" onClick={() => setPeerNotice(null)} className="text-[10px] underline">
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* 2. Dynamic Configuration Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Device Identity + Drive Delta Controls (5 cols) */}
        <div className="lg:col-span-5 space-y-5">
          {/* Device Identity Card */}
          <form
            onSubmit={handleSaveIdentity}
            className="bg-card border border-border rounded-2xl p-5 shadow-xs space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
              <div className="flex items-center gap-2">
                <Laptop className="w-4 h-4 text-primary" />
                <h4 className="text-sm font-bold text-foreground">This PC Identity &amp; Voucher Prefix</h4>
              </div>
              <div className="flex items-center gap-1.5">
                {status.isCurrentPcPrimaryHost && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                    Primary Host (This PC)
                  </span>
                )}
                <span className="font-mono text-[10px] text-muted-foreground">
                  ID: {cfg.deviceId.slice(0, 8)}
                </span>
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">This PC Name</label>
              <input
                type="text"
                disabled={!isOwner}
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="e.g. Main Counter PC"
                className="w-full px-3 py-2 rounded-xl bg-background border border-border disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block font-semibold">Terminal Voucher Prefix</label>
                  {isOwner && terminalPrefix.trim() !== '' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setTerminalPrefix('');
                        void updateCfg(
                          { terminalPrefix: '' },
                          'Cleared terminal voucher prefix — using unified sequential numbering.'
                        );
                      }}
                      className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Reset / Clear Prefix
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  disabled={!isOwner}
                  maxLength={8}
                  value={terminalPrefix}
                  onChange={(e) => setTerminalPrefix(e.target.value.toUpperCase())}
                  placeholder="Optional e.g. C2- (blank = unified INV-)"
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">LAN Server Port</label>
                <input
                  type="number"
                  disabled={!isOwner}
                  value={lanPortInput}
                  onChange={(e) => setLanPortInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono disabled:opacity-60"
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Leaving this blank uses unified <code>INV-00001</code> numbering across PCs (collisions resolve automatically on sync), while setting <code>C2-</code> prefixes that counter&apos;s bills.
            </p>

            <label className="flex items-center justify-between p-2.5 rounded-xl bg-secondary/35 border border-border cursor-pointer">
              <div>
                <div className="font-semibold text-foreground">Auto-Sync on App Startup</div>
                <div className="text-[10px] text-muted-foreground">
                  Reconnect &amp; catch up missed deltas automatically on launch
                </div>
              </div>
              <input
                type="checkbox"
                disabled={!isOwner || busy}
                checked={cfg.autoSyncOnStartup !== false}
                onChange={(e) =>
                  void updateCfg(
                    { autoSyncOnStartup: e.target.checked },
                    e.target.checked ? 'Enabled Auto-Sync on Startup' : 'Disabled Auto-Sync on Startup'
                  )
                }
                className="rounded border-border"
              />
            </label>

            {isOwner && (
              <Button type="submit" size="sm" variant="outline" disabled={busy} className="w-full font-bold">
                Save Device Identity &amp; Prefix
              </Button>
            )}
          </form>

          {/* Google Drive Live Delta Sync Controls */}
          {usesDrive && (
            <div className="bg-card border border-sky-500/30 rounded-2xl p-5 shadow-xs space-y-4 text-xs">
              <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-sky-500" />
                  <h4 className="text-sm font-bold text-foreground">Google Drive Live Delta Relay</h4>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    status.drivePollingActive
                      ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                      : 'bg-secondary text-muted-foreground'
                  }`}
                >
                  {status.drivePollingActive ? `Polling ${cfg.drivePollIntervalSec}s` : 'Paused'}
                </span>
              </div>

              {!isGoogleConnected ? (
                <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 space-y-2">
                  <div className="font-bold text-amber-700 dark:text-amber-300">
                    Connect Google Account First
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Delta packets are written cleanly to <code>/BGS_Live_Sync/</code> without overwriting your <code>.bgsbak</code> snapshots.
                  </p>
                  <Button type="button" size="sm" onClick={onConnectGoogle} className="w-full text-xs font-bold">
                    Sign in with Google to Unlock Cloud Sync
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-secondary/40 border border-border space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Connected Gmail:</span>
                      <span className="font-bold text-foreground">{googleEmail}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Pending Outbox Deltas:</span>
                      <span className="font-mono font-bold text-primary">{status.pendingDriveCount} packet(s)</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Last Cloud Delta Sync:</span>
                      <span className="font-mono">
                        {status.driveLastSyncUtc ? new Date(status.driveLastSyncUtc).toLocaleTimeString() : 'Never'}
                      </span>
                    </div>
                  </div>

                  {status.driveLastError && (
                    <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 text-[11px]">
                      {status.driveLastError}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Cloud Polling Interval</span>
                    <ModernSelect
                      disabled={!isOwner}
                      value={cfg.drivePollIntervalSec}
                      onChange={(e) =>
                        updateCfg(
                          { drivePollIntervalSec: Number(e.target.value) as DriveDeltaPollIntervalSec },
                          `Drive delta polling set to every ${e.target.value}s`
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-background border border-border font-medium"
                    >
                      <option value={5}>Every 5 seconds</option>
                      <option value={10}>Every 10 seconds</option>
                      <option value={30}>Every 30 seconds</option>
                      <option value={60}>Every 60 seconds</option>
                    </ModernSelect>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={handleSyncNow}
                    className="w-full font-bold gap-1.5 bg-sky-600 hover:bg-sky-700 text-white"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                    <span>Sync Delta Packets Now</span>
                  </Button>

                  <div className="pt-2 border-t border-border/60 space-y-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={discoveringCloud || busy}
                      onClick={() => void handleDiscoverCloud()}
                      className="w-full text-xs font-semibold"
                    >
                      {discoveringCloud ? 'Scanning /BGS_Live_Sync/...' : 'Discover / Join Cloud Company'}
                    </Button>
                    {cloudCompanies.length > 0 && (
                      <div className="space-y-3 max-h-72 overflow-y-auto pr-0.5">
                        {cloudCompanies.some((c) => c.alreadyOnPc) && (
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              Already on This PC
                            </div>
                            {cloudCompanies
                              .filter((c) => c.alreadyOnPc)
                              .map((cc) => (
                                <div
                                  key={cc.companyUuid}
                                  className="p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="font-bold text-foreground truncate">{cc.companyName}</div>
                                    <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                                      {cc.isCurrentPcPrimaryHost ? 'Primary Host (This PC)' : 'Already on This PC'}
                                    </span>
                                  </div>
                                  <div className="text-[10px] font-mono text-muted-foreground">
                                    {cc.gstin || 'No GSTIN'} •{' '}
                                    {cc.isCurrentPcPrimaryHost
                                      ? 'Auto-recognized by persistent device identity'
                                      : cc.isPrimaryHostAlive
                                      ? `Primary Host: ${cc.hostName || 'Online'}`
                                      : 'Primary Host offline'}
                                  </div>
                                  {!cc.isCurrentPcPrimaryHost && (
                                    <div className="flex gap-1.5 pt-0.5">
                                      <Button
                                        type="button"
                                        size="sm"
                                        disabled={busy}
                                        onClick={() => void handleJoinCloud(cc, 'JOIN_TERMINAL')}
                                        className="flex-1 h-7 text-[10px]"
                                      >
                                        Join Secondary Terminal (T2-)
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        disabled={busy}
                                        onClick={() => void handleJoinCloud(cc, 'PROMOTE_HOST')}
                                        className="h-7 text-[10px]"
                                      >
                                        Reclaim Primary Host
                                      </Button>
                                    </div>
                                  )}
                                </div>
                              ))}
                          </div>
                        )}

                        {cloudCompanies.some((c) => !c.alreadyOnPc) && (
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                              Available in Google Drive to Join / Restore
                            </div>
                            {cloudCompanies
                              .filter((c) => !c.alreadyOnPc)
                              .map((cc) => (
                                <div
                                  key={cc.companyUuid}
                                  className="p-2.5 rounded-xl bg-secondary/40 border border-border space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="font-bold text-foreground truncate">{cc.companyName}</div>
                                    {cc.isCurrentPcPrimaryHost && (
                                      <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                                        Primary Host (This PC)
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-muted-foreground">
                                    {cc.isCurrentPcPrimaryHost
                                      ? 'Matches this PC hardware identity. Ready to restore directly as Primary Host.'
                                      : cc.hostName
                                      ? `Company "${cc.companyName}" is currently hosted by "${cc.hostName}". Join as Secondary Terminal (Recommended, auto-assigns T2- prefix) or Reclaim / Promote This PC to Primary Host?`
                                      : `${cc.gstin || 'No GSTIN'} • Cloud Sync Available`}
                                  </div>
                                  <div className="flex gap-1.5">
                                    {!cc.isCurrentPcPrimaryHost && (
                                      <Button
                                        type="button"
                                        size="sm"
                                        disabled={busy}
                                        onClick={() => void handleJoinCloud(cc, 'JOIN_TERMINAL')}
                                        className="flex-1 h-7 text-[10px]"
                                      >
                                        Join Secondary Terminal (Recommended)
                                      </Button>
                                    )}
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={cc.isCurrentPcPrimaryHost ? 'primary' : 'outline'}
                                      disabled={busy}
                                      onClick={() => void handleJoinCloud(cc, 'PROMOTE_HOST')}
                                      className="h-7 text-[10px]"
                                    >
                                      {cc.isCurrentPcPrimaryHost
                                        ? 'Restore as Primary Host (This PC)'
                                        : 'Promote Primary Host'}
                                    </Button>
                                  </div>
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: LAN Host/Client Controls + Peer Diagnostics (7 cols) */}
        <div className="lg:col-span-7 space-y-5">
          {usesLan && (
            <div className="bg-card border border-emerald-500/30 rounded-2xl p-5 shadow-xs space-y-4 text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <Network className="w-5 h-5 text-emerald-500" />
                  <div>
                    <h4 className="text-sm font-bold text-foreground">Local Wi-Fi / LAN Sync Topology</h4>
                    <p className="text-[11px] text-muted-foreground">
                      Embedded HTTP + WebSocket sync with UDP subnet discovery
                    </p>
                  </div>
                </div>

                {/* Role Toggle */}
                <div className="inline-flex rounded-xl border border-border bg-secondary/40 p-1">
                  {(['HOST', 'CLIENT'] as LanRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      disabled={!isOwner || busy}
                      onClick={() => updateCfg({ lanRole: r }, `Configured PC as LAN ${r}`)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        cfg.lanRole === r
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {r === 'HOST' ? 'LAN Host (Primary PC)' : 'LAN Client (Terminal)'}
                    </button>
                  ))}
                </div>
              </div>

              {cfg.lanRole === 'HOST' ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl border border-border bg-secondary/35 space-y-1.5">
                      <div className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1.5">
                        <Server className="w-3.5 h-3.5 text-emerald-500" /> Host LAN Address(es)
                      </div>
                      <div className="font-mono font-bold text-sm text-foreground space-y-0.5">
                        {(status.lanHostIps.length > 0 ? status.lanHostIps : ['127.0.0.1']).map((ip) => (
                          <div key={ip} className="flex items-center justify-between">
                            <span>
                              {ip}:{cfg.lanPort}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard?.writeText(`${ip}:${cfg.lanPort}`);
                                onFeedback('success', `Copied ${ip}:${cfg.lanPort}`);
                              }}
                              className="p-1 hover:bg-secondary rounded"
                              title="Copy IP:Port"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl border border-border bg-secondary/35 space-y-1.5">
                      <div className="text-[11px] text-muted-foreground font-semibold">
                        6-Digit Pairing PIN (Give to Client PCs)
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-2xl font-extrabold font-mono tracking-widest text-primary">
                          {cfg.lanPairingPin}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(cfg.lanPairingPin);
                              onFeedback('success', 'Copied Pairing PIN');
                            }}
                            className="p-1.5 rounded-lg border border-border hover:bg-secondary"
                            title="Copy PIN"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          {isOwner && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={handleRegeneratePin}
                              className="h-7 px-2 text-[11px]"
                            >
                              Regenerate
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
                    <div className="flex items-start sm:items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold">
                      <Radio className="w-4 h-4 animate-pulse shrink-0 mt-0.5 sm:mt-0" />
                      <div>
                        <div>
                          {status.lanHostRunning
                            ? status.lanConnectedTerminals && status.lanConnectedTerminals.length > 0
                              ? `LAN Host Active — ${status.lanConnectedClientsCount} Connected Terminal(s): ${status.lanConnectedTerminals
                                  .map((t) => `${t.deviceName}${t.ip ? ` • ${t.ip}` : ''}`)
                                  .join(', ')}`
                              : `LAN Host Active — ${status.lanConnectedClientsCount} Connected Terminal(s)`
                            : 'Starting LAN Host Server...'}
                        </div>
                        {status.lanLastSyncUtc && (
                          <div className="text-[10px] font-normal text-emerald-700/80 dark:text-emerald-300/80 font-mono">
                            Last LAN Sync: {new Date(status.lanLastSyncUtc).toLocaleTimeString()}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 shrink-0">
                      UDP Beacon :47821
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-secondary/40 border border-border text-[11px] text-muted-foreground flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong>Windows Firewall Tip:</strong> On first Host startup, click <em>"Allow access on Private networks"</em> if Windows Security prompts so shop counter PCs can discover this PC automatically.
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Auto-discovered hosts */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-foreground">Auto-Discovered LAN Hosts on Wi-Fi</span>
                      <span className="text-[11px] text-muted-foreground">{discoveredHosts.length} found</span>
                    </div>
                    {discoveredHosts.length === 0 ? (
                      <div className="p-3 rounded-xl border border-dashed border-border text-muted-foreground text-[11px]">
                        Scanning local subnet (UDP 47821)... Or enter Host IP &amp; PIN manually below.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {discoveredHosts.map((h) => (
                          <button
                            key={h.deviceId}
                            type="button"
                            onClick={() => {
                              setPairIp(h.ip);
                              setPairPort(String(h.port));
                            }}
                            className="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 hover:bg-emerald-500/10 text-left flex items-center justify-between"
                          >
                            <div>
                              <div className="font-bold text-foreground">{h.deviceName}</div>
                              <div className="text-[10px] text-muted-foreground font-mono">
                                {h.ip}:{h.port} • {h.companyName}
                              </div>
                            </div>
                            <span className="text-[10px] font-bold text-emerald-600">Select</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Manual Pairing Form */}
                  <form onSubmit={handlePairClient} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-3">
                      <label className="block font-semibold mb-1">Host IP Address *</label>
                      <input
                        type="text"
                        required
                        disabled={!isOwner}
                        value={pairIp}
                        onChange={(e) => setPairIp(e.target.value)}
                        placeholder="e.g. 192.168.1.15"
                        className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-semibold mb-1">Port</label>
                      <input
                        type="number"
                        disabled={!isOwner}
                        value={pairPort}
                        onChange={(e) => setPairPort(e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl bg-background border border-border font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block font-semibold mb-1">6-Digit PIN *</label>
                      <input
                        type="text"
                        maxLength={6}
                        disabled={!isOwner}
                        value={pairPin}
                        onChange={(e) => setPairPin(e.target.value.replace(/\D/g, ''))}
                        placeholder="123456"
                        className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono tracking-widest"
                      />
                    </div>
                  </form>

                  {/* Client Status Strip */}
                  <div className="p-3 rounded-xl border border-border bg-secondary/35 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-start gap-2">
                        {status.lanClientConnected ||
                        (status.lanLastSyncUtc &&
                          Date.now() - new Date(status.lanLastSyncUtc).getTime() < 15000 &&
                          !status.lanClientError) ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-bold">
                            {status.lanClientConnected
                              ? `Connected to Host ${cfg.pairedHostName || cfg.pairedHostIp} (${cfg.pairedHostIp}:${cfg.pairedHostPort || 47820} • ${status.lanClientLatencyMs ?? 1}ms)`
                              : cfg.pairedHostIp &&
                                  status.lanLastSyncUtc &&
                                  Date.now() - new Date(status.lanLastSyncUtc).getTime() < 15000 &&
                                  !status.lanClientError
                                ? `5s HTTP LAN Sync Active with ${cfg.pairedHostName || cfg.pairedHostIp} (${cfg.pairedHostIp}:${cfg.pairedHostPort || 47820})`
                                : status.lanClientError || 'Not connected to LAN Host'}
                          </div>
                          <div className="text-[10px] text-muted-foreground font-mono">
                            Pending LAN Outbox: {status.pendingLanCount} event(s)
                            {status.lanLastSyncUtc
                              ? ` • Last LAN Sync: ${new Date(status.lanLastSyncUtc).toLocaleTimeString()}`
                              : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy || testingLan || (!pairIp.trim() && !cfg.pairedHostIp)}
                          onClick={async () => {
                            const targetIp = pairIp.trim() || cfg.pairedHostIp;
                            const targetPort = Number(pairPort) || cfg.pairedHostPort || 47820;
                            setTestingLan(true);
                            setLanTestResult(null);
                            try {
                              const r = await window.api.testLanConnection({
                                hostIp: targetIp,
                                hostPort: targetPort,
                              });
                              if (r.status) setStatus(r.status);
                              if (r.success) {
                                setLanTestResult({
                                  success: true,
                                  message: `LAN Host Reachable (${r.latencyMs ?? 1}ms) — ${r.hostDeviceName || targetIp} (${r.hostIp}:${r.hostPort})`,
                                  diagnostic: r.diagnostic,
                                });
                                onFeedback('success', r.diagnostic || `Host ${r.hostIp}:${r.hostPort} reachable!`);
                              } else {
                                setLanTestResult({
                                  success: false,
                                  message: r.error || `Cannot reach ${targetIp}:${targetPort}`,
                                  diagnostic: r.diagnostic,
                                });
                                onFeedback('error', r.error || `LAN Host ${targetIp}:${targetPort} unreachable.`);
                              }
                            } finally {
                              setTestingLan(false);
                            }
                          }}
                          className="text-xs gap-1.5"
                        >
                          <Wifi className={`w-3.5 h-3.5 text-indigo-500 ${testingLan ? 'animate-pulse' : ''}`} />
                          <span>{testingLan ? 'Testing...' : 'Test LAN Connection'}</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={async () => {
                            try {
                              const r = await window.api.allowWindowsFirewall();
                              onFeedback(r.success ? 'success' : 'error', r.message);
                            } catch (err: any) {
                              onFeedback('error', err?.message || 'Failed to update Windows Firewall rules.');
                            }
                          }}
                          className="text-xs gap-1.5"
                          title="Add Windows Defender Firewall allow rules for TCP 47820 and UDP 47821"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                          <span>Allow in Windows Firewall</span>
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy || !isOwner}
                          onClick={async () => {
                            const targetIp = pairIp.trim() || cfg.pairedHostIp;
                            const targetPort = Number(pairPort) || cfg.pairedHostPort || 47820;
                            const needsPair =
                              !cfg.pairedHostIp ||
                              !cfg.pairedHostToken ||
                              (pairIp.trim() && pairIp.trim() !== cfg.pairedHostIp) ||
                              (pairPin.trim().length > 0 && targetPort !== (cfg.pairedHostPort || 47820));

                            setBusy(true);
                            try {
                              if (needsPair) {
                                if (!targetIp || pairPin.trim().length !== 6) {
                                  onFeedback('error', 'Enter Host IP Address and 6-Digit Pairing PIN first.');
                                  return;
                                }
                                const pairRes = await window.api.pairLanHost({
                                  hostIp: targetIp,
                                  hostPort: targetPort,
                                  pairingPin: pairPin.trim(),
                                  bootstrap: false,
                                });
                                if (!pairRes.success) {
                                  onFeedback('error', pairRes.error || 'LAN pairing failed.');
                                  return;
                                }
                                if (pairRes.status) setStatus(pairRes.status);
                                setPairPin('');
                              }

                              const pre = await window.api.getPreSwapSyncSummary();
                              if (pre.success && pre.summary) {
                                setPreSwapModal(pre.summary);
                              } else {
                                setPreSwapModal({
                                  pendingOutboxCount: 0,
                                  latestLocalTxnRef: null,
                                  latestLocalTxnDate: null,
                                  companyDbSizeBytes: 0,
                                });
                              }
                            } finally {
                              setBusy(false);
                            }
                          }}
                          className="text-xs gap-1.5"
                        >
                          <DownloadCloud className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Sync Full Company Data from Host</span>
                        </Button>

                        {cfg.lanRole === 'CLIENT' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                const res = await window.api.updateSyncConfig({ lanRole: 'HOST' });
                                if (res.success && res.status) {
                                  setStatus(res.status);
                                  onFeedback('success', 'This PC has been promoted to LAN Host and is now broadcasting on the local network.');
                                } else {
                                  onFeedback('error', res.error || 'Failed to promote this PC as Host.');
                                }
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="text-xs gap-1.5"
                            title="Switch this PC to Host role if it holds the newer working database"
                          >
                            <Server className="w-3.5 h-3.5 text-amber-500" />
                            <span>Promote This PC as Host</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    {lanTestResult && (
                      <div
                        className={`p-2.5 rounded-lg border text-[11px] leading-relaxed ${
                          lanTestResult.success
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        <div className="font-bold">{lanTestResult.message}</div>
                        {lanTestResult.diagnostic && <div className="mt-0.5 opacity-90">{lanTestResult.diagnostic}</div>}
                        {!lanTestResult.success && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const r = await window.api.allowWindowsFirewall();
                                onFeedback(r.success ? 'success' : 'error', r.message);
                              } catch (err: any) {
                                onFeedback('error', err?.message || 'Failed to update Windows Firewall rules.');
                              }
                            }}
                            className="mt-2 inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-200"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Allow in Windows Firewall</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Peer Diagnostics & Recent Packet Stream */}
          <div className="bg-card border border-border rounded-2xl p-5 shadow-xs space-y-4 text-xs">
            <div className="flex items-center justify-between pb-2.5 border-b border-border/60">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-indigo-500" />
                <h4 className="text-sm font-bold text-foreground">Live Peer Devices &amp; Sync Activity</h4>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground">
                {status.peers.length} Peer(s) • {status.recentEvents.length} Recent Packet(s)
              </span>
            </div>

            {status.peers.length === 0 ? (
              <div className="py-4 text-center text-muted-foreground text-[11px]">
                No remote PCs paired or synced yet. Pair another terminal via LAN or Google Drive Delta Sync.
              </div>
            ) : (
              <div className="overflow-x-auto border border-border rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-secondary/50 text-[10px] uppercase text-muted-foreground border-b border-border">
                    <tr>
                      <th className="p-2.5">Peer Device</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5">Transport</th>
                      <th className="p-2.5">Address</th>
                      <th className="p-2.5 text-right">Received</th>
                      <th className="p-2.5">Last Seen</th>
                      {isOwner && <th className="p-2.5 text-right">Access</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {status.peers.map((peer) => {
                      const peerStatus = (peer.status || 'OFFLINE').toUpperCase();
                      const isRevoked = peerStatus === 'REVOKED';
                      const isOnline = peerStatus === 'ONLINE';
                      return (
                        <tr key={peer.device_id}>
                          <td className="p-2.5 font-semibold text-foreground">{peer.device_name}</td>
                          <td className="p-2.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isOnline
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : isRevoked
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                    : 'bg-slate-500/15 text-muted-foreground'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isOnline ? 'bg-emerald-500' : isRevoked ? 'bg-rose-500' : 'bg-slate-400'
                                }`}
                              />
                              {peerStatus}
                            </span>
                          </td>
                          <td className="p-2.5">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-primary/10 text-primary">
                              {peer.transport}
                            </span>
                          </td>
                          <td className="p-2.5 font-mono text-muted-foreground">{peer.ip_address || '-'}</td>
                          <td className="p-2.5 text-right font-mono font-bold">{peer.events_received}</td>
                          <td className="p-2.5 font-mono text-[11px] text-muted-foreground">
                            {new Date(peer.last_seen_utc).toLocaleTimeString()}
                          </td>
                          {isOwner && (
                            <td className="p-2.5 text-right">
                              {!isRevoked && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="danger"
                                  disabled={busy}
                                  onClick={() => void handleRevokePeer(peer.device_id, peer.device_name)}
                                  className="h-6 px-2 text-[10px]"
                                  title="Revoke access and remotely wipe local company data on this terminal"
                                >
                                  Revoke &amp; Wipe
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {status.recentEvents.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Recent Sync Packets
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-border/50 border border-border rounded-xl">
                  {status.recentEvents.slice(0, 12).map((ev) => (
                    <div key={ev.event_uuid} className="px-3 py-1.5 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.2 rounded font-mono font-bold text-[10px] ${
                            ev.direction === 'OUT'
                              ? 'bg-blue-500/15 text-blue-600'
                              : 'bg-emerald-500/15 text-emerald-600'
                          }`}
                        >
                          {ev.direction === 'OUT' ? 'PUSH ↑' : 'PULL ↓'}
                        </span>
                        <Database className="w-3 h-3 text-muted-foreground" />
                        <span className="font-mono font-semibold">{ev.table_name}</span>
                        <span className="text-muted-foreground">({ev.operation})</span>
                      </div>
                      <span className="font-mono text-muted-foreground">
                        {ev.device_name} • {new Date(ev.created_at_utc).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {preSwapModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Sync Full Company Data from Host
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Choose whether to keep your currently running company untouched and import the Host as a
                <strong> new separate company</strong>, or replace the active company in place (saves a{' '}
                <code className="font-mono">pre_sync_*.sqlite</code> backup first).
              </p>
            </div>

            {preSwapModal.pendingOutboxCount > 0 ? (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200">
                <span className="font-semibold">
                  {preSwapModal.pendingOutboxCount} unsynced local change(s) detected
                </span>
                {preSwapModal.latestLocalTxnRef && (
                  <div className="mt-1 opacity-90">
                    Latest local voucher: <span className="font-mono font-medium">{preSwapModal.latestLocalTxnRef}</span>
                    {preSwapModal.latestLocalTxnDate ? ` (${preSwapModal.latestLocalTxnDate})` : ''}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200">
                No unsynced local changes pending. Safe to sync from Host.
              </div>
            )}

            <div className="flex flex-col gap-2 pt-2">
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => void runFullCompanySyncWithModal('import_new')}
              >
                Import as New Company (Recommended)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void runFullCompanySyncWithModal('replace_current')}
              >
                Replace Current Company
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => setPreSwapModal(null)}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      <FullCompanySyncModal
        isOpen={syncModalOpen}
        isSyncing={syncModalRunning}
        hostName={cfg.pairedHostName || cfg.pairedHostIp || 'LAN Host'}
        companyName={syncModalProgress.companyName || activeCompany?.name || 'Host Company'}
        companyUuid={syncModalProgress.companyUuid || activeCompany?.companyUuid}
        mode={syncModalMode === 'import_new' ? 'created' : 'updated'}
        progress={syncModalProgress}
        errorMessage={syncModalError}
        onClose={() => {
          setSyncModalOpen(false);
          setSyncModalError(null);
        }}
        onRetry={() => void runFullCompanySyncWithModal(syncModalMode)}
        onOpenSyncedCompany={async () => {
          if (syncModalResultCompanyId && syncModalResultCompanyId !== activeCompany?.id) {
            await switchCompany(syncModalResultCompanyId);
          }
          setSyncModalOpen(false);
          setCurrentRoute('dashboard');
        }}
      />
    </div>
  );
};
