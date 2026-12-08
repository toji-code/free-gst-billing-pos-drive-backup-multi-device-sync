import React, { useEffect, useState } from 'react';
import { X, KeyRound, Mail, CheckCircle2, AlertCircle, ShieldCheck, ExternalLink } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

interface CloudCredentialsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

export const CloudCredentialsModal: React.FC<CloudCredentialsModalProps> = ({ isOpen, onClose, onSaved }) => {
  const [activeTab, setActiveTab] = useState<'oauth' | 'smtp'>('oauth');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [hasExistingSecret, setHasExistingSecret] = useState(false);

  const [smtpHost, setSmtpHost] = useState('smtp.gmail.com');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [smtpFromName, setSmtpFromName] = useState('BGS Billing Security');

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEscapeKeyDismiss(isOpen, onClose);

  useEffect(() => {
    if (!isOpen || !window.api) return;
    setStatusMsg(null);
    window.api.getGoogleOAuthConfig?.().then((res) => {
      if (res.success) {
        setClientId(res.clientId || '');
        setHasExistingSecret(res.hasClientSecret);
      }
    });
    window.api.getSmtpConfig?.().then((res) => {
      if (res.success && res.configured) {
        setSmtpHost(res.host || 'smtp.gmail.com');
        setSmtpPort(String(res.port || 465));
        setSmtpSecure(res.secure ?? true);
        setSmtpUser(res.user || '');
        setSmtpFromName(res.fromName || 'BGS Billing Security');
      }
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveOAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await window.api.setGoogleOAuthConfig({
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || undefined,
      });
      if (res.success) {
        setStatusMsg({ type: 'success', text: 'Google OAuth credentials encrypted & stored via Windows DPAPI.' });
        onSaved?.();
      } else {
        setStatusMsg({ type: 'error', text: res.error || 'Failed to save OAuth configuration.' });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to save OAuth configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await window.api.setSmtpConfig({
        host: smtpHost.trim(),
        port: Number(smtpPort) || 465,
        secure: smtpSecure,
        user: smtpUser.trim(),
        pass: smtpPass,
        fromName: smtpFromName.trim() || 'BGS Billing Security',
      });
      if (res.success) {
        setStatusMsg({ type: 'success', text: 'SMTP credentials encrypted & stored via Windows DPAPI.' });
        onSaved?.();
      } else {
        setStatusMsg({ type: 'error', text: res.error || 'Failed to save SMTP settings.' });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err.message || 'Failed to save SMTP settings.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl overflow-hidden text-foreground"
      >
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-secondary/30">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-primary/10 text-primary">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Cloud API & Live Email Setup</h3>
              <p className="text-[11px] text-muted-foreground">Stored locally using Windows DPAPI OS-level encryption</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4 flex gap-2 border-b border-border/60">
          <button
            type="button"
            onClick={() => {
              setActiveTab('oauth');
              setStatusMsg(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'oauth'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Google OAuth 2.0 (Drive & Sign-In)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('smtp');
              setStatusMsg(null);
            }}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'smtp'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            <span>SMTP Mailer (Email OTPs)</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {statusMsg && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                statusMsg.type === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              }`}
            >
              {statusMsg.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {activeTab === 'oauth' ? (
            <form onSubmit={handleSaveOAuth} className="space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] leading-relaxed">
                <strong className="block mb-0.5">Built-In Zero-Config Google Sign-In Active</strong>
                BGS Billing ships with a pre-configured Desktop OAuth 2.0 Client ID (PKCE) so 1-click Google Drive backups &amp; Gmail sending work out of the box. Custom credentials below are strictly optional for self-hosters.
              </div>

              <details className="p-3 rounded-xl bg-secondary/40 border border-border/80 text-[11px] text-muted-foreground">
                <summary className="font-semibold text-foreground cursor-pointer select-none">
                  Advanced: How to use your own Google Cloud OAuth 2.0 Client ID
                </summary>
                <div className="space-y-1.5 mt-2">
                  <ol className="list-decimal ml-4 space-y-0.5">
                    <li>Open Google Cloud Console &rarr; APIs &amp; Services &rarr; Enable <strong>Google Drive API</strong> &amp; <strong>Gmail API</strong>.</li>
                    <li>Go to <strong>Credentials &rarr; Create Credentials &rarr; OAuth client ID</strong>.</li>
                    <li>Select Application Type: <strong>Desktop app</strong> (loopback <code className="px-1 bg-muted rounded">127.0.0.1</code> is automatic).</li>
                    <li>Copy your Client ID (and Client Secret if shown) below.</li>
                  </ol>
                  <a
                    href="https://console.cloud.google.com/apis/credentials"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-primary font-semibold hover:underline pt-1"
                  >
                    <span>Open Google Cloud Credentials Console</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </details>

              <div>
                <label className="block font-semibold mb-1">Google OAuth Client ID *</label>
                <input
                  type="text"
                  required
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="1234567890-abcdef.apps.googleusercontent.com"
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  Client Secret {hasExistingSecret ? '(optional — leave blank to keep or clear for PKCE)' : '(optional — blank for Zero-Secret PKCE)'}
                </label>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder="Optional GOCSPX-... (leave blank for Public/PKCE Client)"
                  className="w-full px-3 py-2 rounded-xl bg-background border border-border font-mono text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Close
                </Button>
                <Button type="submit" size="sm" disabled={saving || !clientId.trim()}>
                  {saving ? 'Encrypting...' : 'Save OAuth Credentials'}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSaveSmtp} className="space-y-3 text-xs">
              <p className="text-[11px] text-muted-foreground">
                Used to send real 6-digit OTP &amp; password-reset emails via SMTP (e.g. Gmail App Password or Zoho/Outlook SMTP) even before linking Google OAuth.
              </p>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block font-semibold mb-1">SMTP Host *</label>
                  <input
                    type="text"
                    required
                    value={smtpHost}
                    onChange={(e) => setSmtpHost(e.target.value)}
                    placeholder="smtp.gmail.com"
                    className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Port *</label>
                  <input
                    type="number"
                    required
                    value={smtpPort}
                    onChange={(e) => setSmtpPort(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">SMTP Email / Username *</label>
                  <input
                    type="email"
                    required
                    value={smtpUser}
                    onChange={(e) => setSmtpUser(e.target.value)}
                    placeholder="owner@gmail.com"
                    className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">App Password *</label>
                  <input
                    type="password"
                    required
                    value={smtpPass}
                    onChange={(e) => setSmtpPass(e.target.value)}
                    placeholder="16-char App Password"
                    className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs font-mono"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smtpSecure}
                    onChange={(e) => setSmtpSecure(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Use SSL/TLS (port 465)</span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Close
                </Button>
                <Button type="submit" size="sm" disabled={saving || !smtpHost.trim() || !smtpUser.trim() || !smtpPass}>
                  {saving ? 'Encrypting...' : 'Save SMTP Settings'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
