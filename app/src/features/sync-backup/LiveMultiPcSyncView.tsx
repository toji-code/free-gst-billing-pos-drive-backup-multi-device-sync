import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Cloud, Wifi, WifiOff, Zap } from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { canRoleManageOAuthKeys } from '../../utils/role-permissions';
import { SyncStatusSnapshot } from '../../types/sync';
import { LiveSyncControlCenter } from './LiveSyncControlCenter';

export const LiveMultiPcSyncView: React.FC = () => {
  const currentUser = useAuthStore((s) => s.currentUser);
  const isOwner = canRoleManageOAuthKeys(currentUser?.role);

  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState('');
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadHeaderState = useCallback(async () => {
    try {
      const [gRes, sRes] = await Promise.all([
        window.api.getGoogleCloudStatus(),
        window.api.getSyncStatus(),
      ]);
      if (gRes.isConnected && gRes.user) {
        setIsGoogleConnected(true);
        setGoogleEmail(gRes.user.email || '');
      } else {
        setIsGoogleConnected(false);
        setGoogleEmail('');
      }
      if (sRes.success && sRes.status) {
        setSyncStatus(sRes.status);
      }
    } catch (err) {
      console.error('[LiveMultiPcSyncView] status load error:', err);
    }
  }, []);

  useEffect(() => {
    void loadHeaderState();
    const unsub = window.api.onSyncStatusChanged?.((next) => {
      setSyncStatus(next);
    });
    const onGoogleChanged = () => {
      void loadHeaderState();
    };
    window.addEventListener('bgs:google-auth-changed', onGoogleChanged);
    return () => {
      unsub?.();
      window.removeEventListener('bgs:google-auth-changed', onGoogleChanged);
    };
  }, [loadHeaderState]);

  const handleConnectGoogle = async () => {
    setActionMessage(null);
    const res = await window.api.connectGoogleOAuth();
    if (res.success && res.user) {
      setIsGoogleConnected(true);
      setGoogleEmail(res.user.email || '');
      setActionMessage({
        type: 'success',
        text: `Connected Google Account ${res.user.email} for Live Drive Delta Sync.`,
      });
      window.dispatchEvent(new CustomEvent('bgs:google-auth-changed'));
    } else {
      setActionMessage({
        type: 'error',
        text: res.error || 'Google OAuth authorization failed.',
      });
    }
  };

  const activeMode = syncStatus?.config?.syncMode || 'OFFLINE';
  const badgeInfo =
    activeMode === 'HYBRID'
      ? { label: 'Hybrid Dual Sync Active', icon: Zap, cls: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30' }
      : activeMode === 'LAN_ONLY'
        ? {
            label: syncStatus?.config?.lanRole === 'HOST' ? 'LAN Host Active' : 'LAN Terminal Active',
            icon: Wifi,
            cls: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
          }
        : activeMode === 'DRIVE_DELTA'
          ? { label: 'Drive Delta Sync Active', icon: Cloud, cls: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30' }
          : { label: 'Standalone Offline', icon: WifiOff, cls: 'bg-secondary text-muted-foreground border-border' };

  const BadgeIcon = badgeInfo.icon;

  return (
    <div className="flex flex-col gap-5 max-w-7xl mx-auto p-6 pb-12 animate-in fade-in duration-150">
      {/* Focused Header (Pure Multi-PC Sync) */}
      <div className="bg-card border border-border rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
            <Wifi className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">Live Multi-PC Sync</h1>
            <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
              Configure real-time LAN counter sync, Google Drive Delta sync, or Hybrid Dual-Sync across billing terminals.
            </p>
          </div>
        </div>

        <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border shrink-0 ${badgeInfo.cls}`}>
          <BadgeIcon className="w-3.5 h-3.5" />
          <span>{badgeInfo.label}</span>
        </span>
      </div>

      {/* Status Toast */}
      {actionMessage && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
            actionMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Pure Multi-PC Sync Architecture & Peer Terminals */}
      <LiveSyncControlCenter
        isOwner={isOwner}
        isGoogleConnected={isGoogleConnected}
        googleEmail={googleEmail}
        onConnectGoogle={handleConnectGoogle}
        onFeedback={(type, text) => setActionMessage({ type, text })}
      />
    </div>
  );
};
