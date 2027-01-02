import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileJson,
  Info,
  Loader2,
  Lock,
  Printer,
  Save,
  Trash2,
  Truck,
  Zap,
} from 'lucide-react';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { ModernSelect } from '../../components/common/ModernSelect';
import { useCompanyStore } from '../../store/company.store';

type EwbProvider = 'whitebooks' | 'cleartax' | 'nic_direct' | 'custom';
type EwbEnv = 'sandbox' | 'production';

const EWB_PROVIDER_OPTIONS = [
  { value: 'whitebooks', label: 'WhiteBooks / MasterGST' },
  { value: 'cleartax', label: 'ClearTax GSP' },
  { value: 'nic_direct', label: 'NIC Direct Portal API' },
  { value: 'custom', label: 'Custom GSP Endpoint' },
];

const EWB_DEFAULT_URLS: Record<EwbProvider, Record<EwbEnv, string>> = {
  whitebooks: {
    sandbox: 'https://apisandbox.whitebooks.in/ewaybillapi/v1.03',
    production: 'https://api.whitebooks.in/ewaybillapi/v1.03',
  },
  cleartax: {
    sandbox: 'https://sandbox.cleartax.in/ewb/v1.03',
    production: 'https://api.cleartax.in/ewb/v1.03',
  },
  nic_direct: {
    sandbox: 'https://einv-apisandbox.nic.in/ewaybillapi/v1.03',
    production: 'https://ewbapi.nic.in/ewaybillapi/v1.03',
  },
  custom: { sandbox: '', production: '' },
};

export const EWayBillSettingsView: React.FC = () => {
  const activeCompany = useCompanyStore((s) => s.activeCompany);
  const [loading, setLoading] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<'OK' | 'VAULT_LOCKED'>('OK');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [backend, setBackend] = useState<'os_keychain' | 'local_aes_0600'>('os_keychain');

  const [featureEnabled, setFeatureEnabled] = useState(true);
  const [apiEnabled, setApiEnabled] = useState(false);
  const [provider, setProvider] = useState<EwbProvider>('whitebooks');
  const [env, setEnv] = useState<EwbEnv>('sandbox');
  const [baseUrl, setBaseUrl] = useState(EWB_DEFAULT_URLS.whitebooks.sandbox);
  const [gstin, setGstin] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [hasSecret, setHasSecret] = useState(false);
  const [maskedSecret, setMaskedSecret] = useState('');
  const [username, setUsername] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [hasPassword, setHasPassword] = useState(false);
  const [maskedPassword, setMaskedPassword] = useState('');
  const [email, setEmail] = useState('');
  const [showSecrets, setShowSecrets] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const applySanitized = useCallback(
    (cfg: any) => {
      if (!cfg) return;
      setVaultStatus(cfg.status === 'VAULT_LOCKED' ? 'VAULT_LOCKED' : 'OK');
      setVaultError(cfg.error || null);
      setBackend(cfg.backend === 'local_aes_0600' ? 'local_aes_0600' : 'os_keychain');
      const e = cfg.ewayBillApi || {};
      setFeatureEnabled(Boolean(e.featureEnabled));
      setApiEnabled(Boolean(e.enabled));
      setProvider((e.provider as EwbProvider) || 'whitebooks');
      setEnv((e.environment as EwbEnv) || 'sandbox');
      setBaseUrl(
        e.baseUrl || EWB_DEFAULT_URLS[(e.provider as EwbProvider) || 'whitebooks'][(e.environment as EwbEnv) || 'sandbox']
      );
      setGstin(e.gstin || String((activeCompany as any)?.gstin || ''));
      setClientId(e.clientId || '');
      setHasSecret(Boolean(e.hasClientSecret));
      setMaskedSecret(String(e.maskedClientSecret || ''));
      setUsername(e.apiUsername || '');
      setHasPassword(Boolean(e.hasApiPassword));
      setMaskedPassword(String(e.maskedApiPassword || ''));
      setEmail(e.email || '');
    },
    [activeCompany]
  );

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api?.getApiSettingsConfig?.();
      if (res?.success && res.config) applySanitized(res.config);
    } finally {
      setLoading(false);
    }
  }, [applySanitized]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const notifyChanged = () => {
    window.dispatchEvent(new CustomEvent('bgs:api-settings-changed'));
  };

  const handleToggleMaster = async (nextVal: boolean) => {
    setFeatureEnabled(nextVal);
    if (!nextVal) setApiEnabled(false);
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.api?.saveEWayBillApiConfig?.({
        featureEnabled: nextVal,
        enabled: nextVal ? apiEnabled : false,
      });
      if (!res?.success) {
        setFeedback({ type: 'err', text: res?.error || 'Could not update E-Way Bill module toggle.' });
        return;
      }
      applySanitized(res.config);
      notifyChanged();
      setFeedback({
        type: 'ok',
        text: nextVal
          ? 'E-Way Bill module turned ON. Form GST EWB-01 is now available inside the 🖨️ Print menu.'
          : 'E-Way Bill module turned OFF and hidden across the app.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDirectApi = async (nextVal: boolean) => {
    setApiEnabled(nextVal);
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.api?.saveEWayBillApiConfig?.({
        featureEnabled: true,
        enabled: nextVal,
      });
      if (!res?.success) {
        setFeedback({ type: 'err', text: res?.error || 'Could not update Direct GSP API toggle.' });
        return;
      }
      applySanitized(res.config);
      notifyChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.api?.saveEWayBillApiConfig?.({
        featureEnabled,
        enabled: featureEnabled ? apiEnabled : false,
        provider,
        environment: env,
        baseUrl,
        gstin,
        clientId,
        clientSecret: clientSecretInput.trim() || undefined,
        apiUsername: username,
        apiPassword: passwordInput.trim() || undefined,
        email,
      });
      if (!res?.success) {
        setFeedback({ type: 'err', text: res?.error || 'Could not save E-Way Bill settings.' });
        return;
      }
      setClientSecretInput('');
      setPasswordInput('');
      applySanitized(res.config);
      notifyChanged();
      setFeedback({
        type: 'ok',
        text: `Saved E-Way Bill settings (${res.config.ewayBillApi.featureEnabled ? 'Module ON' : 'Module OFF'}${res.config.ewayBillApi.enabled ? ` • Direct API ${res.config.ewayBillApi.environment}` : ''}).`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await window.api?.saveEWayBillApiConfig?.({
        featureEnabled,
        enabled: featureEnabled ? apiEnabled : false,
        provider,
        environment: env,
        baseUrl,
        gstin,
        clientId,
        clientSecret: clientSecretInput.trim() || undefined,
        apiUsername: username,
        apiPassword: passwordInput.trim() || undefined,
        email,
      });
      const res = await window.api?.testEWayBillApiConnection?.();
      setFeedback(
        res?.success
          ? { type: 'ok', text: res.message || 'Auth token verified.' }
          : { type: 'err', text: res?.error || 'Auth token test failed.' }
      );
      setClientSecretInput('');
      setPasswordInput('');
      await loadConfig();
      notifyChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.api?.clearEWayBillApiSecrets?.();
      if (res?.success) {
        setClientSecretInput('');
        setPasswordInput('');
        applySanitized(res.config);
        notifyChanged();
        setFeedback({ type: 'ok', text: 'GSP credentials cleared and Direct API disabled.' });
      } else {
        setFeedback({ type: 'err', text: res?.error || 'Could not clear credentials.' });
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading E-Way Bill settings…
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 overflow-x-hidden">
      {vaultStatus === 'VAULT_LOCKED' && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Encrypted API Vault Is Locked</div>
            <div className="mt-0.5">{vaultError}</div>
          </div>
        </div>
      )}

      {/* Top Master Toggle Card */}
      <Card className="rounded-2xl border-border shadow-xs overflow-hidden">
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                featureEnabled
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Truck className="w-5 h-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-foreground">Enable E-Way Bill Module</h3>
                <Badge
                  variant="outline"
                  className="text-[10px] gap-1 border-emerald-500/35 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10"
                >
                  <Lock className="w-2.5 h-2.5" />
                  {backend === 'os_keychain' ? 'OS Keychain' : 'Local Encrypted (0600)'}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {featureEnabled
                  ? 'E-Way Bill is active. Form GST EWB-01 printing and NIC JSON export appear inside the 🖨️ Print menu.'
                  : 'E-Way Bill features are hidden across the app. Turn ON to enable Form GST EWB-01 printing, NIC Bulk JSON export, and optional Direct GSP API.'}
              </p>
            </div>
          </div>
          <ToggleSwitch
            checked={featureEnabled}
            onChange={(v) => void handleToggleMaster(v)}
            disabled={busy || vaultStatus === 'VAULT_LOCKED'}
            size="lg"
            activeColor="emerald"
            ariaLabel="Enable E-Way Bill Module"
          />
        </CardContent>
      </Card>

      {featureEnabled && (
        <div className="space-y-5 animate-in fade-in-0 duration-200">
          {/* Built-in Free Offline NIC Workflow */}
          <div className="rounded-2xl border border-sky-500/25 bg-sky-500/5 p-4 flex items-start gap-3">
            <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-xs">
              <div className="font-bold text-foreground">
                Free Offline NIC Workflow Ready — No API Key Required
              </div>
              <p className="text-muted-foreground leading-relaxed">
                Built-in free <strong className="text-foreground">NIC Bulk JSON export</strong> and{' '}
                <strong className="text-foreground">Form GST EWB-01 printing</strong> work offline without any API key once E-Way Bill is turned ON. Only turn on Direct GSP API below if you have your own GSP/NIC API credentials.
              </p>
              <div className="flex flex-wrap gap-3 pt-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
                <span className="inline-flex items-center gap-1">
                  <Printer className="w-3.5 h-3.5" /> Inside Sale Row 🖨️ ▾ Print Menu
                </span>
                <span className="inline-flex items-center gap-1">
                  <FileJson className="w-3.5 h-3.5" /> ewaybillgst.gov.in Bulk JSON
                </span>
              </div>
            </div>
          </div>

          {/* Nested Optional Direct GSP / NIC API (BYOK) Card */}
          <Card className="rounded-2xl border-border shadow-xs">
            <CardContent className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-foreground">Direct E-Way Bill GSP / NIC API (BYOK)</h4>
                    {env === 'production' ? (
                      <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Production (Live Govt)
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                        Sandbox (Testing)
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Optional 1-click live E-Way Bill generation &amp; cancellation using your own GSP credentials. Encrypted locally in api-vault.enc.json.
                  </p>
                </div>
                <ToggleSwitch
                  checked={apiEnabled}
                  onChange={(v) => void handleToggleDirectApi(v)}
                  disabled={busy || vaultStatus === 'VAULT_LOCKED'}
                  activeColor="indigo"
                  ariaLabel="Enable Direct E-Way Bill GSP API"
                />
              </div>

              <div className="space-y-4 pt-3 border-t border-border">
                {!apiEnabled && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>API is OFF — Turn ON the toggle above to enter your GSP/NIC credentials and enable 1-click live E-Way Bill generation.</span>
                  </div>
                )}
                <fieldset
                  disabled={!apiEnabled || vaultStatus === 'VAULT_LOCKED'}
                  className={`space-y-4 transition-opacity ${!apiEnabled ? 'opacity-60 select-none' : ''}`}
                >
                  {/* Segmented Sandbox / Production Switcher */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-foreground">API Environment</span>
                    <div className="inline-flex rounded-xl border border-border bg-secondary/50 p-1">
                      <button
                        type="button"
                        disabled={!apiEnabled}
                        onClick={() => {
                          setEnv('sandbox');
                          setBaseUrl(EWB_DEFAULT_URLS[provider].sandbox);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all disabled:cursor-not-allowed ${
                          env === 'sandbox'
                            ? 'bg-sky-600 text-white shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Sandbox (Testing)
                      </button>
                      <button
                        type="button"
                        disabled={!apiEnabled}
                        onClick={() => {
                          setEnv('production');
                          setBaseUrl(EWB_DEFAULT_URLS[provider].production);
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all disabled:cursor-not-allowed ${
                          env === 'production'
                            ? 'bg-amber-600 text-white shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        Production (Live)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">GSP Provider</label>
                      <ModernSelect
                        disabled={!apiEnabled || vaultStatus === 'VAULT_LOCKED'}
                        value={provider}
                        onChange={(e) => {
                          const p = e.target.value as EwbProvider;
                          setProvider(p);
                          setBaseUrl(EWB_DEFAULT_URLS[p][env]);
                        }}
                        options={EWB_PROVIDER_OPTIONS}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">Company GSTIN</label>
                      <Input
                        value={gstin}
                        onChange={(e) => setGstin(e.target.value.toUpperCase())}
                        placeholder="29AKTPD1198F1ZT"
                        className="text-xs font-mono"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-semibold text-foreground mb-1">API Base URL</label>
                      <Input
                        value={baseUrl}
                        onChange={(e) => setBaseUrl(e.target.value)}
                        placeholder="https://apisandbox.whitebooks.in/ewaybillapi/v1.03"
                        className="text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">Client ID</label>
                      <Input
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        placeholder="GSP client_id"
                        className="text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">
                        Client Secret
                        {hasSecret && (
                          <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-mono font-normal">
                            Saved ({maskedSecret})
                          </span>
                        )}
                      </label>
                      <Input
                        type={showSecrets ? 'text' : 'password'}
                        value={clientSecretInput}
                        onChange={(e) => setClientSecretInput(e.target.value)}
                        placeholder={hasSecret ? 'Leave blank to keep saved secret' : 'Enter client_secret'}
                        className="text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">NIC API Username</label>
                      <Input
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="API username from ewaybillgst.gov.in"
                        className="text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">
                        NIC API Password
                        {hasPassword && (
                          <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-mono font-normal">
                            Saved ({maskedPassword})
                          </span>
                        )}
                      </label>
                      <div className="relative">
                        <Input
                          type={showSecrets ? 'text' : 'password'}
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          placeholder={hasPassword ? 'Leave blank to keep saved password' : 'Enter API password'}
                          className="text-xs font-mono pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSecrets((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label="Toggle secret visibility"
                        >
                          {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-foreground mb-1">Registered Email (Optional)</label>
                      <Input
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="gst@example.com"
                        className="text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy || (!hasSecret && !hasPassword)}
                      onClick={() => void handleClear()}
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 gap-1.5 text-xs"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Credentials
                    </Button>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy || !apiEnabled}
                        onClick={() => void handleTest()}
                        className="gap-1.5 text-xs"
                      >
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                        Test Auth Token
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy || !apiEnabled || vaultStatus === 'VAULT_LOCKED'}
                        onClick={() => void handleSave()}
                        className="gap-1.5 text-xs"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save Settings
                      </Button>
                    </div>
                  </div>
                </fieldset>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}
    </div>
  );
};
