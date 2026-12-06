import React, { useCallback, useEffect, useState } from 'react';
import {
  BatteryCharging,
  CheckCircle2,
  Cpu,
  History,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Wifi,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { InteractiveQrCode } from '../../components/shared/InteractiveQrCode';
import { useAppSettingsStore } from '../../store/settings.store';
import {
  WhatsAppAutomationSettings,
  WhatsAppSessionLogRecord,
} from '../../types/marketing';
import {
  MarketingPageHeader,
  useMarketingToast,
  useWhatsAppLiveStatus,
} from './marketing-shared';

type ConnectTab = 'device' | 'logs';

export const WhatsAppConnectView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ConnectTab>('device');
  const waState = useWhatsAppLiveStatus();
  const { toast, showToast } = useMarketingToast();
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const { getBool, setSetting } = useAppSettingsStore();
  const multiAccountEnabled = getBool('wa_multi_account_enabled', false);
  const [newSlotLabel, setNewSlotLabel] = useState('');

  // Automation settings persisted in kb_settings
  const [settings, setSettings] = useState<WhatsAppAutomationSettings>({
    minDelayMs: 3500,
    maxDelayMs: 7500,
    defaultSignature: '',
    autoAttachUpiQr: true,
    autoListenStoreOrders: true,
  });

  // Scoped Connection & Session Logs
  const [sessionLogs, setSessionLogs] = useState<WhatsAppSessionLogRecord[]>([]);
  const [logsStatus, setLogsStatus] = useState('ALL');
  const [logsSearch, setLogsSearch] = useState('');
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const s = await window.api.getWhatsAppAutomationSettings();
      if (s) setSettings(s);
    } catch {
      // ignore initial settings read failure
    }
  }, []);

  const loadSessionLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const rows = await window.api.listWhatsAppSessionLogs({
        status: logsStatus,
        search: logsSearch.trim() || undefined,
        limit: 200,
      });
      setSessionLogs(Array.isArray(rows) ? rows : []);
    } finally {
      setLoadingLogs(false);
    }
  }, [logsStatus, logsSearch]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (activeTab === 'logs') {
      void loadSessionLogs();
    }
  }, [activeTab, loadSessionLogs]);

  const handleInitSession = async () => {
    setBusyAction('init');
    try {
      const res = await window.api.initWhatsAppSession();
      if (!res.success && res.error) {
        showToast('error', res.error);
      } else {
        showToast(
          'info',
          'WhatsApp Web Chromium session starting... Scan the QR code when ready.'
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    setBusyAction('logout');
    try {
      const res = await window.api.logoutWhatsApp();
      if (res.success) {
        showToast('success', 'Logged out and cleared WhatsApp device pairing.');
      } else {
        showToast('error', res.error || 'Logout warning');
      }
      if (activeTab === 'logs') void loadSessionLogs();
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetSession = async () => {
    setBusyAction('reset');
    try {
      const res = await window.api.resetWhatsAppSession();
      if (res.success) {
        showToast(
          'info',
          'Cleared stuck Chromium session cache and generating a fresh QR code...'
        );
      } else {
        showToast('error', res.error || 'Reset failed.');
      }
      if (activeTab === 'logs') void loadSessionLogs();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSelfTest = async () => {
    setBusyAction('test');
    try {
      const res = await window.api.sendWhatsAppSelfTest();
      if (res.success) {
        showToast(
          'success',
          `Verification ping sent to your connected WhatsApp (+${waState.phoneNumber})!`
        );
      } else {
        showToast('error', res.error || 'Test message failed.');
      }
      if (activeTab === 'logs') void loadSessionLogs();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSettings = async () => {
    setBusyAction('saveSettings');
    try {
      const res = await window.api.saveWhatsAppAutomationSettings(settings);
      if (res.success) {
        showToast('success', 'Anti-ban intervals & WhatsApp automation settings saved.');
        if (res.settings) setSettings(res.settings);
      } else {
        showToast('error', res.error || 'Failed to save preferences.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const initials = (waState.pushName || 'WA')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="p-5 max-w-[1440px] mx-auto space-y-4">
      <MarketingPageHeader
        title="WhatsApp Connect & Device Health"
        subtitle="Link WhatsApp Business via multi-device QR, inspect device status, configure anti-ban delays, and enable automatic Online Store order detection."
        icon={<Smartphone className="w-5 h-5" />}
        waState={waState}
        toast={toast}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        equalWidthTabs
        tabs={[
          {
            id: 'device',
            label: 'Device Connection & Settings',
            icon: <QrCode className="w-3.5 h-3.5" />,
          },
          {
            id: 'logs',
            label: 'Connection & Session Logs',
            icon: <History className="w-3.5 h-3.5" />,
          },
        ]}
      />

      {/* Storefront Customer Phone OTP Status Notice */}
      <div
        className={`rounded-xl border px-4 py-2.5 flex items-center gap-2.5 text-xs ${
          waState.status === 'CONNECTED'
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
            : 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
        }`}
      >
        <MessageSquare
          className={`w-4 h-4 shrink-0 ${
            waState.status === 'CONNECTED' ? 'text-emerald-600' : 'text-amber-600'
          }`}
        />
        <span className="font-semibold">
          {waState.status === 'CONNECTED'
            ? 'WhatsApp Connected — Customer Phone OTP Login is LIVE on your storefront (dispatches automatically every poll).'
            : 'WhatsApp Not Connected — Customer Phone OTP Login is disabled on your storefront until you connect WhatsApp (Customers can still use Email OTP & Google Sign-In).'}
        </span>
      </div>

      {activeTab === 'device' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Device Pairing & Profile Status */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  {waState.profilePicUrl ? (
                    <img
                      src={waState.profilePicUrl}
                      alt={waState.pushName}
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-500/40 shadow"
                    />
                  ) : (
                    <div
                      className={`w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-black border-2 ${
                        waState.status === 'CONNECTED'
                          ? 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                          : 'bg-slate-500/10 text-muted-foreground border-border'
                      }`}
                    >
                      {waState.status === 'CONNECTED' ? (
                        initials || 'WA'
                      ) : (
                        <MessageSquare className="w-7 h-7" />
                      )}
                    </div>
                  )}

                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-extrabold text-foreground">
                        {waState.status === 'CONNECTED'
                          ? waState.pushName || 'WhatsApp Business'
                          : 'WhatsApp Not Paired'}
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          waState.status === 'CONNECTED'
                            ? 'bg-emerald-500/15 text-emerald-600'
                            : waState.status === 'ERROR'
                              ? 'bg-rose-500/15 text-rose-600'
                              : 'bg-amber-500/15 text-amber-600'
                        }`}
                      >
                        {waState.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                      {waState.phoneNumber
                        ? `+${waState.phoneNumber}`
                        : 'Scan multi-device QR from your phone'}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-muted-foreground">
                      {waState.platform && (
                        <span className="flex items-center gap-1">
                          <Wifi className="w-3 h-3 text-emerald-500" /> {waState.platform}
                        </span>
                      )}
                      {typeof waState.battery === 'number' && (
                        <span className="flex items-center gap-1">
                          <BatteryCharging className="w-3 h-3 text-amber-500" /> {waState.battery}%
                        </span>
                      )}
                      {waState.connectedAt && (
                        <span>
                          Since {new Date(waState.connectedAt).toLocaleTimeString('en-IN')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* QR Display / Connected Card */}
              <div className="rounded-xl border border-border bg-muted/30 p-5 flex flex-col items-center justify-center min-h-[270px] text-center">
                {waState.status === 'QR_READY' && waState.qrDataUrl ? (
                  <div className="space-y-3">
                    <InteractiveQrCode
                      src={waState.qrDataUrl}
                      title="WhatsApp Multi-Device Pairing QR"
                      subtitle="Open WhatsApp on phone → Linked Devices → Link a Device"
                      size={224}
                      fileName="whatsapp-pairing-qr"
                    />
                    <p className="text-xs font-bold text-foreground">
                      Open WhatsApp on your phone → Linked Devices → Link a Device (Click QR to Enlarge)
                    </p>
                  </div>
                ) : waState.status === 'CONNECTING' || waState.status === 'AUTHENTICATED' ? (
                  <div className="space-y-3">
                    <Loader2 className="w-10 h-10 text-primary animate-spin mx-auto" />
                    <p className="text-sm font-bold text-foreground">
                      {waState.status === 'AUTHENTICATED'
                        ? 'Authenticated! Syncing chats & media engine...'
                        : 'Launching local Chromium multi-device bridge...'}
                    </p>
                    <p className="text-xs text-muted-foreground max-w-sm">
                      Sessions stay saved locally in AppData — no cloud relay servers or fees.
                    </p>
                  </div>
                ) : waState.status === 'CONNECTED' ? (
                  <div className="space-y-3">
                    <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center mx-auto">
                      <CheckCircle2 className="w-8 h-8" />
                    </div>
                    <div className="text-sm font-extrabold text-foreground">
                      Multi-Device Bridge Active & Ready
                    </div>
                    <p className="text-xs text-muted-foreground max-w-md">
                      Poster Studio images, GST Invoice PDFs, UPI Payment Reminders, Bulk
                      Campaigns, and Incoming Online Store Orders flow live through this session.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      <Button
                        size="sm"
                        onClick={() => void handleSelfTest()}
                        disabled={busyAction !== null}
                      >
                        {busyAction === 'test' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                        ) : (
                          <Send className="w-3.5 h-3.5 mr-1.5" />
                        )}
                        Send Test Ping to Self
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <QrCode className="w-12 h-12 text-muted-foreground/60 mx-auto" />
                    <div className="text-sm font-bold text-foreground">
                      Pair Your Business WhatsApp
                    </div>
                    <p className="text-xs text-muted-foreground max-w-md">
                      Click Connect below to generate a scannable WhatsApp Web QR code using your
                      installed Chrome or Microsoft Edge runtime.
                    </p>
                    {waState.lastError && (
                      <div className="text-xs text-rose-500 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2 max-w-md">
                        {waState.lastError}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {waState.status !== 'CONNECTED' && (
                    <Button
                      onClick={() => void handleInitSession()}
                      disabled={busyAction !== null}
                    >
                      {busyAction === 'init' ? (
                        <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                      ) : (
                        <QrCode className="w-4 h-4 mr-1.5" />
                      )}
                      {waState.status === 'QR_READY'
                        ? 'Regenerate QR'
                        : 'Connect / Generate QR'}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => void window.api.getWhatsAppStatus()}
                    disabled={busyAction !== null}
                  >
                    <RefreshCw className="w-4 h-4 mr-1.5" /> Refresh Status
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void handleResetSession()}
                    disabled={busyAction !== null}
                    title="Force clear stuck headless Chromium session cache"
                  >
                    <RotateCcw className="w-4 h-4 mr-1.5" />
                    Reset Stuck Session
                  </Button>
                  {waState.status === 'CONNECTED' && (
                    <Button
                      variant="danger"
                      onClick={() => void handleLogout()}
                      disabled={busyAction !== null}
                    >
                      <LogOut className="w-4 h-4 mr-1.5" />
                      Disconnect & Logout
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-muted-foreground bg-muted/30 rounded-lg px-3 py-2 border border-border">
                <span className="flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-primary" /> Browser Runtime:
                </span>
                <span className="font-mono truncate max-w-[340px]">
                  {waState.browserDetected || 'Not detected (Chrome / Edge needed)'}
                </span>
              </div>

              {/* Phase 38 Multi-WhatsApp Account Failover Switch + Manager */}
              <div className="pt-2 border-t border-border space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-foreground">
                      Multi-WhatsApp Failover Mode
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Off = single WhatsApp (default). Turn ON to pair backup numbers for automatic failover.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !multiAccountEnabled;
                      void setSetting('wa_multi_account_enabled', next);
                      void window.api.getWhatsAppStatus();
                    }}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      multiAccountEnabled
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-secondary text-muted-foreground border-border'
                    }`}
                  >
                    {multiAccountEnabled ? 'Multi-Account ON' : 'Single Mode'}
                  </button>
                </div>

                {multiAccountEnabled && (
                  <div className="p-3.5 rounded-xl bg-muted/30 border border-border space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-foreground">
                        WhatsApp Number Pool ({waState.connectedAccountsCount || 0} Connected)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={newSlotLabel}
                          onChange={(e) => setNewSlotLabel(e.target.value)}
                          placeholder="e.g. Dispatch Desk"
                          className="h-7 px-2 text-xs rounded-md border border-input bg-background w-36"
                        />
                        <Button
                          size="sm"
                          type="button"
                          onClick={async () => {
                            setBusyAction('addSlot');
                            try {
                              const res = await window.api.addWhatsAppAccount(
                                newSlotLabel.trim() || `WhatsApp #${(waState.accounts?.length || 1) + 1}`
                              );
                              if (res.success) {
                                setNewSlotLabel('');
                                showToast('success', 'Added new WhatsApp failover slot. Click Connect QR on it.');
                              } else if (res.error) {
                                showToast('error', res.error);
                              }
                            } finally {
                              setBusyAction(null);
                            }
                          }}
                          disabled={busyAction !== null}
                          className="h-7 text-[11px]"
                        >
                          <Plus className="w-3 h-3 mr-1" /> Add Number
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {(waState.accounts || []).map((acc) => (
                        <div
                          key={acc.id}
                          className="p-2.5 rounded-lg bg-card border border-border flex flex-col gap-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                  acc.status === 'CONNECTED'
                                    ? 'bg-emerald-500'
                                    : acc.status === 'QR_READY' || acc.status === 'CONNECTING'
                                      ? 'bg-amber-500 animate-pulse'
                                      : 'bg-slate-400'
                                }`}
                              />
                              <span className="text-xs font-bold text-foreground truncate">
                                {acc.label}
                              </span>
                              {acc.isPrimary && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                  <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                                  Primary
                                </span>
                              )}
                              <span className="text-[11px] font-mono text-muted-foreground">
                                {acc.phoneNumber ? `+${acc.phoneNumber}` : acc.status}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {!acc.isPrimary && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await window.api.setPrimaryWhatsAppAccount(acc.id);
                                    showToast('success', `Set "${acc.label}" as ★ Primary Number.`);
                                  }}
                                  className="px-2 py-1 rounded border border-border text-[10px] font-bold hover:bg-secondary cursor-pointer"
                                >
                                  Set Primary
                                </button>
                              )}
                              {acc.status !== 'CONNECTED' ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await window.api.initWhatsAppSession(acc.id);
                                  }}
                                  className="px-2 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold hover:bg-emerald-700 cursor-pointer"
                                >
                                  Connect QR
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await window.api.logoutWhatsApp(acc.id);
                                  }}
                                  className="px-2 py-1 rounded border border-rose-500/40 text-rose-600 text-[10px] font-bold hover:bg-rose-500/10 cursor-pointer"
                                >
                                  Disconnect
                                </button>
                              )}
                              {acc.id !== 'default' && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await window.api.removeWhatsAppAccount(acc.id);
                                  }}
                                  className="p-1 rounded text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                                  title="Remove slot"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {acc.status === 'QR_READY' && acc.qrDataUrl && acc.id !== waState.activeAccountId && (
                            <div className="flex items-center gap-3 p-2 bg-white rounded border border-border">
                              <InteractiveQrCode
                                src={acc.qrDataUrl}
                                title={`WhatsApp QR — ${acc.label}`}
                                subtitle="Scan with secondary WhatsApp device"
                                size={112}
                                fileName={`whatsapp-${acc.id}-qr`}
                              />
                              <span className="text-[11px] text-slate-700 font-semibold">
                                Scan with your secondary WhatsApp device (click QR to enlarge).
                              </span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right: Anti-Ban & Automation Settings */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-card border border-border rounded-xl p-6 shadow-sm space-y-5">
              <div className="flex items-center gap-2.5 border-b border-border pb-3">
                <Settings2 className="w-5 h-5 text-primary" />
                <div>
                  <h2 className="text-sm font-extrabold text-foreground">
                    Anti-Ban Dispatch & Automation Preferences
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Persisted in local SQLite (`kb_settings`) for bulk campaigns and live order
                    monitoring.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-background border border-input space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>Minimum Delay Between Messages</span>
                    <span className="text-primary font-mono">
                      {(settings.minDelayMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1000}
                    max={15000}
                    step={500}
                    value={settings.minDelayMs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setSettings((s) => ({
                        ...s,
                        minDelayMs: v,
                        maxDelayMs: Math.max(v, s.maxDelayMs),
                      }));
                    }}
                    className="w-full accent-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Recommended minimum: 3.0s for safe retail broadcasting.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-background border border-input space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>Maximum Delay Between Messages</span>
                    <span className="text-primary font-mono">
                      {(settings.maxDelayMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={settings.minDelayMs}
                    max={25000}
                    step={500}
                    value={settings.maxDelayMs}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        maxDelayMs: Math.max(s.minDelayMs, Number(e.target.value)),
                      }))
                    }
                    className="w-full accent-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Each message waits a randomized duration in [Min, Max].
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground block">
                  Default Business Signature (Appended Automatically)
                </label>
                <textarea
                  rows={3}
                  value={settings.defaultSignature}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, defaultSignature: e.target.value }))
                  }
                  placeholder="e.g., Regards, My Business Enterprise | Visit our 24x7 Online Store!"
                  className="w-full px-3 py-2 text-xs bg-background border border-input rounded-lg focus:outline-none focus:border-primary"
                />
              </div>

              <div className="space-y-3">
                <label className="flex items-start gap-3 p-3.5 rounded-xl bg-background border border-input cursor-pointer hover:border-primary/40">
                  <input
                    type="checkbox"
                    checked={settings.autoAttachUpiQr}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, autoAttachUpiQr: e.target.checked }))
                    }
                    className="mt-0.5 rounded accent-primary"
                  />
                  <div>
                    <div className="text-xs font-bold text-foreground">
                      Auto-Attach Dynamic UPI Payment QR on Payment Reminders
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Generates exact-rupee UPI QR PNGs (`upi://pay?am=...`) prefilled with the
                      customer’s pending receivable balance.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3.5 rounded-xl bg-background border border-input cursor-pointer hover:border-primary/40">
                  <input
                    type="checkbox"
                    checked={settings.autoListenStoreOrders}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, autoListenStoreOrders: e.target.checked }))
                    }
                    className="mt-0.5 rounded accent-primary"
                  />
                  <div>
                    <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                      Auto-Capture Incoming Online Store Orders from WhatsApp
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Parses incoming customer carts (`🛍️ NEW ONLINE ORDER`) automatically into
                      your Online Store Orders Inbox for 1-click GST billing.
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  100% Local Session — zero third-party message forwarding
                </div>
                <Button
                  onClick={() => void handleSaveSettings()}
                  disabled={busyAction !== null}
                >
                  {busyAction === 'saveSettings' ? (
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  ) : (
                    <Save className="w-4 h-4 mr-1.5" />
                  )}
                  Save Preferences
                </Button>
              </div>
            </div>

            <div className="bg-amber-500/5 border border-amber-500/25 rounded-xl p-4 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <div className="font-bold text-foreground">WhatsApp Safety Best Practices</div>
                <p>
                  Use randomized delays (3.5s–7.5s+), avoid identical spam messages to un-saved
                  strangers, and send GST invoice PDFs or festive flyers primarily to parties in
                  your ledger (`kb_names`).
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <History className="w-4 h-4 text-primary" />
              <div>
                <h2 className="text-sm font-extrabold text-foreground">
                  Connection & Session Logs (`whatsapp_session_logs`)
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Device pairing, QR generation, disconnections, self-tests & incoming store order
                  listener events.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={logsSearch}
                  onChange={(e) => setLogsSearch(e.target.value)}
                  placeholder="Filter events or phone..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-background border border-input rounded-lg focus:outline-none focus:border-primary w-52"
                />
              </div>
              <div className="flex items-center gap-1">
                {(['ALL', 'SUCCESS', 'INFO', 'WARNING', 'ERROR'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setLogsStatus(st)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold ${
                      logsStatus === st
                        ? 'bg-primary text-white'
                        : 'bg-background border border-input text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void loadSessionLogs()}
                disabled={loadingLogs}
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[540px]">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-3 px-4 font-bold">Timestamp</th>
                  <th className="py-2.5 px-4 font-bold">Event</th>
                  <th className="py-2.5 px-4 font-bold">Device / Phone</th>
                  <th className="py-2.5 px-4 font-bold">Details</th>
                  <th className="py-2.5 px-4 font-bold text-right">Severity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {sessionLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      No WhatsApp connection or session events logged yet.
                    </td>
                  </tr>
                ) : (
                  sessionLogs.map((log) => (
                    <tr key={log.session_log_id} className="hover:bg-muted/40">
                      <td className="py-2.5 px-4 whitespace-nowrap text-[11px] text-muted-foreground">
                        {log.created_at}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] font-bold text-foreground">
                        {log.event_type}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        {log.push_name || '—'}
                        {log.phone_number && (
                          <span className="ml-1.5 font-mono text-[11px] text-muted-foreground">
                            (+{log.phone_number})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{log.details || '—'}</td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            log.status === 'SUCCESS'
                              ? 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                              : log.status === 'ERROR'
                                ? 'bg-rose-500/15 text-rose-600 border-rose-500/30'
                                : log.status === 'WARNING'
                                  ? 'bg-amber-500/15 text-amber-600 border-amber-500/30'
                                  : 'bg-blue-500/15 text-blue-600 border-blue-500/30'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
