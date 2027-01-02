import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  Trash2,
  Truck,
  Zap,
} from 'lucide-react';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { ModernSelect } from '../../components/common/ModernSelect';
import { useCompanyStore } from '../../store/company.store';

type EwbProvider = 'whitebooks' | 'cleartax' | 'nic_direct' | 'custom';
type EwbEnv = 'sandbox' | 'production';
type ChatProvider = 'gemini' | 'openai' | 'anthropic' | 'openrouter' | 'ollama' | 'custom';

const EWB_PROVIDER_OPTIONS = [
  { value: 'whitebooks', label: 'WhiteBooks / MasterGST' },
  { value: 'cleartax', label: 'ClearTax GSP' },
  { value: 'nic_direct', label: 'NIC Direct Portal API' },
  { value: 'custom', label: 'Custom GSP Endpoint' },
];

const EWB_ENV_OPTIONS = [
  { value: 'sandbox', label: 'Sandbox (Testing — Safe)' },
  { value: 'production', label: 'Production (Live Govt Filing)' },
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

const CHAT_PROVIDER_OPTIONS = [
  { value: 'gemini', label: 'Google Gemini' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic Claude' },
  { value: 'openrouter', label: 'OpenRouter' },
  { value: 'ollama', label: 'Local Ollama (100% Offline)' },
  { value: 'custom', label: 'Custom OpenAI-Compatible' },
];

const CHAT_DEFAULT_MODELS: Record<ChatProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-5',
  openrouter: 'openai/gpt-4o-mini',
  ollama: 'llama3.2',
  custom: 'gpt-4o-mini',
};

const CHAT_DEFAULT_URLS: Record<ChatProvider, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://127.0.0.1:11434/v1',
  custom: '',
};

export const ApiSettingsView: React.FC = () => {
  const activeCompany = useCompanyStore((s) => s.activeCompany);
  const [loading, setLoading] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<'OK' | 'VAULT_LOCKED'>('OK');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [backend, setBackend] = useState<'os_keychain' | 'local_aes_0600'>('os_keychain');

  // Card 1: AI Chatbot
  const [chatEnabled, setChatEnabled] = useState(false);
  const [chatProvider, setChatProvider] = useState<ChatProvider>('gemini');
  const [chatModel, setChatModel] = useState(CHAT_DEFAULT_MODELS.gemini);
  const [chatBaseUrl, setChatBaseUrl] = useState(CHAT_DEFAULT_URLS.gemini);
  const [chatApiKeyInput, setChatApiKeyInput] = useState('');
  const [chatShowKey, setChatShowKey] = useState(false);
  const [chatHasKey, setChatHasKey] = useState(false);
  const [chatMaskedKey, setChatMaskedKey] = useState('');
  const [chatMaxSteps, setChatMaxSteps] = useState(5);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatFeedback, setChatFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Card 2: Direct E-Way Bill GSP API
  const [ewbEnabled, setEwbEnabled] = useState(false);
  const [ewbProvider, setEwbProvider] = useState<EwbProvider>('whitebooks');
  const [ewbEnv, setEwbEnv] = useState<EwbEnv>('sandbox');
  const [ewbBaseUrl, setEwbBaseUrl] = useState(EWB_DEFAULT_URLS.whitebooks.sandbox);
  const [ewbGstin, setEwbGstin] = useState('');
  const [ewbClientId, setEwbClientId] = useState('');
  const [ewbClientSecretInput, setEwbClientSecretInput] = useState('');
  const [ewbHasSecret, setEwbHasSecret] = useState(false);
  const [ewbMaskedSecret, setEwbMaskedSecret] = useState('');
  const [ewbUsername, setEwbUsername] = useState('');
  const [ewbPasswordInput, setEwbPasswordInput] = useState('');
  const [ewbHasPassword, setEwbHasPassword] = useState(false);
  const [ewbMaskedPassword, setEwbMaskedPassword] = useState('');
  const [ewbEmail, setEwbEmail] = useState('');
  const [ewbShowSecrets, setEwbShowSecrets] = useState(false);
  const [ewbBusy, setEwbBusy] = useState(false);
  const [ewbFeedback, setEwbFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const applySanitized = useCallback(
    (cfg: any) => {
      if (!cfg) return;
      setVaultStatus(cfg.status === 'VAULT_LOCKED' ? 'VAULT_LOCKED' : 'OK');
      setVaultError(cfg.error || null);
      setBackend(cfg.backend === 'local_aes_0600' ? 'local_aes_0600' : 'os_keychain');

      const c = cfg.aiChatbot || {};
      setChatEnabled(Boolean(c.enabled));
      setChatProvider((c.provider as ChatProvider) || 'gemini');
      setChatModel(c.model || CHAT_DEFAULT_MODELS.gemini);
      setChatBaseUrl(c.baseUrl || CHAT_DEFAULT_URLS[(c.provider as ChatProvider) || 'gemini']);
      setChatHasKey(Boolean(c.hasApiKey));
      setChatMaskedKey(String(c.maskedApiKey || ''));
      setChatMaxSteps(Number(c.maxToolSteps || 5));

      const e = cfg.ewayBillApi || {};
      setEwbEnabled(Boolean(e.enabled));
      setEwbProvider((e.provider as EwbProvider) || 'whitebooks');
      setEwbEnv((e.environment as EwbEnv) || 'sandbox');
      setEwbBaseUrl(e.baseUrl || EWB_DEFAULT_URLS[(e.provider as EwbProvider) || 'whitebooks'][(e.environment as EwbEnv) || 'sandbox']);
      setEwbGstin(e.gstin || String((activeCompany as any)?.gstin || ''));
      setEwbClientId(e.clientId || '');
      setEwbHasSecret(Boolean(e.hasClientSecret));
      setEwbMaskedSecret(String(e.maskedClientSecret || ''));
      setEwbUsername(e.apiUsername || '');
      setEwbHasPassword(Boolean(e.hasApiPassword));
      setEwbMaskedPassword(String(e.maskedApiPassword || ''));
      setEwbEmail(e.email || '');
    },
    [activeCompany]
  );

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.api?.getApiSettingsConfig?.();
      if (res?.success && res.config) {
        applySanitized(res.config);
      }
    } finally {
      setLoading(false);
    }
  }, [applySanitized]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const notifyApiConfigChanged = () => {
    window.dispatchEvent(new CustomEvent('bgs:api-settings-changed'));
  };

  const handleSaveChatbot = async () => {
    setChatBusy(true);
    setChatFeedback(null);
    try {
      const res = await window.api?.saveChatbotApiConfig?.({
        enabled: chatEnabled,
        provider: chatProvider,
        model: chatModel,
        baseUrl: chatBaseUrl,
        apiKey: chatApiKeyInput.trim() || undefined,
        mcpReadOnlyOnly: true,
        maxToolSteps: chatMaxSteps,
      });
      if (!res?.success) {
        setChatFeedback({ type: 'err', text: res?.error || 'Could not save AI Chatbot settings.' });
        return;
      }
      setChatApiKeyInput('');
      applySanitized(res.config);
      notifyApiConfigChanged();
      setChatFeedback({
        type: 'ok',
        text: `Saved AI Chatbot settings (${res.config.aiChatbot.enabled ? 'ON' : 'OFF'}).`,
      });
    } finally {
      setChatBusy(false);
    }
  };

  const handleTestChatbot = async () => {
    setChatBusy(true);
    setChatFeedback(null);
    try {
      await window.api?.saveChatbotApiConfig?.({
        enabled: chatEnabled,
        provider: chatProvider,
        model: chatModel,
        baseUrl: chatBaseUrl,
        apiKey: chatApiKeyInput.trim() || undefined,
        mcpReadOnlyOnly: true,
        maxToolSteps: chatMaxSteps,
      });
      const res = await window.api?.testChatbotApiConnection?.();
      if (res?.success) {
        setChatFeedback({ type: 'ok', text: res.message || 'Connected successfully.' });
      } else {
        setChatFeedback({ type: 'err', text: res?.error || 'Connection test failed.' });
      }
      setChatApiKeyInput('');
      await loadConfig();
      notifyApiConfigChanged();
    } finally {
      setChatBusy(false);
    }
  };

  const handleClearChatbotKey = async () => {
    setChatBusy(true);
    setChatFeedback(null);
    try {
      const res = await window.api?.clearChatbotApiSecrets?.();
      if (res?.success) {
        setChatApiKeyInput('');
        applySanitized(res.config);
        notifyApiConfigChanged();
        setChatFeedback({ type: 'ok', text: 'API key cleared and chatbot disabled.' });
      } else {
        setChatFeedback({ type: 'err', text: res?.error || 'Could not clear key.' });
      }
    } finally {
      setChatBusy(false);
    }
  };

  const handleSaveEwb = async () => {
    setEwbBusy(true);
    setEwbFeedback(null);
    try {
      const res = await window.api?.saveEWayBillApiConfig?.({
        enabled: ewbEnabled,
        provider: ewbProvider,
        environment: ewbEnv,
        baseUrl: ewbBaseUrl,
        gstin: ewbGstin,
        clientId: ewbClientId,
        clientSecret: ewbClientSecretInput.trim() || undefined,
        apiUsername: ewbUsername,
        apiPassword: ewbPasswordInput.trim() || undefined,
        email: ewbEmail,
      });
      if (!res?.success) {
        setEwbFeedback({ type: 'err', text: res?.error || 'Could not save E-Way Bill API settings.' });
        return;
      }
      setEwbClientSecretInput('');
      setEwbPasswordInput('');
      applySanitized(res.config);
      notifyApiConfigChanged();
      setEwbFeedback({
        type: 'ok',
        text: `Saved E-Way Bill API settings (${res.config.ewayBillApi.enabled ? 'ON' : 'OFF'} • ${res.config.ewayBillApi.environment}).`,
      });
    } finally {
      setEwbBusy(false);
    }
  };

  const handleTestEwb = async () => {
    setEwbBusy(true);
    setEwbFeedback(null);
    try {
      await window.api?.saveEWayBillApiConfig?.({
        enabled: ewbEnabled,
        provider: ewbProvider,
        environment: ewbEnv,
        baseUrl: ewbBaseUrl,
        gstin: ewbGstin,
        clientId: ewbClientId,
        clientSecret: ewbClientSecretInput.trim() || undefined,
        apiUsername: ewbUsername,
        apiPassword: ewbPasswordInput.trim() || undefined,
        email: ewbEmail,
      });
      const res = await window.api?.testEWayBillApiConnection?.();
      if (res?.success) {
        setEwbFeedback({ type: 'ok', text: res.message || 'Auth token verified.' });
      } else {
        setEwbFeedback({ type: 'err', text: res?.error || 'Auth token test failed.' });
      }
      setEwbClientSecretInput('');
      setEwbPasswordInput('');
      await loadConfig();
      notifyApiConfigChanged();
    } finally {
      setEwbBusy(false);
    }
  };

  const handleClearEwb = async () => {
    setEwbBusy(true);
    setEwbFeedback(null);
    try {
      const res = await window.api?.clearEWayBillApiSecrets?.();
      if (res?.success) {
        setEwbClientSecretInput('');
        setEwbPasswordInput('');
        applySanitized(res.config);
        notifyApiConfigChanged();
        setEwbFeedback({ type: 'ok', text: 'GSP credentials cleared and Direct API disabled.' });
      } else {
        setEwbFeedback({ type: 'err', text: res?.error || 'Could not clear credentials.' });
      }
    } finally {
      setEwbBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground gap-2 text-xs">
        <Loader2 className="w-4 h-4 animate-spin" />
        Loading encrypted local API vault…
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 overflow-x-hidden">
      {/* Intro Security Banner */}
      <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-foreground">
            <KeyRound className="w-4 h-4 text-primary shrink-0" />
            <span>Optional Bring-Your-Own-Key (BYOK) Integrations</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Both integrations are <strong className="text-foreground">OFF by default</strong>. BGS ships zero built-in API keys. Your keys are encrypted locally in{' '}
            <code className="px-1 py-0.5 rounded bg-secondary font-mono text-[11px]">api-vault.enc.json</code> and{' '}
            <strong className="text-foreground">never stored in .sqlite or .bgs backups</strong>.
          </p>
        </div>
        <Badge
          variant="outline"
          className="shrink-0 gap-1.5 text-[11px] font-semibold border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10"
        >
          <Lock className="w-3 h-3" />
          {backend === 'os_keychain' ? 'OS Keychain' : 'Local Encrypted File (0600)'}
        </Badge>
      </div>

      {vaultStatus === 'VAULT_LOCKED' && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Encrypted API Vault Is Locked</div>
            <div className="mt-0.5">{vaultError || 'Unlock your OS keychain to read or update saved API credentials. Existing keys have been preserved safely.'}</div>
          </div>
        </div>
      )}

      {/* Card 1: AI Business Chatbot (MCP Assistant) */}
      <Card className="border-border shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Bot className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-foreground">AI Business Chatbot (MCP Assistant)</h3>
                  <Badge variant="outline" className="text-[10px] gap-1 border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="w-3 h-3" /> Read-Only MCP
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Ask questions about sales, GST, overdue parties, low stock &amp; pending E-Way Bills. Completely hidden when OFF.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 select-none">
              <span className="text-xs font-semibold text-foreground">{chatEnabled ? 'ON' : 'OFF'}</span>
              <input
                type="checkbox"
                checked={chatEnabled}
                onChange={(e) => setChatEnabled(e.target.checked)}
                className="h-4 w-4 accent-primary cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Provider</label>
              <ModernSelect
                value={chatProvider}
                onChange={(e) => {
                  const p = e.target.value as ChatProvider;
                  setChatProvider(p);
                  setChatModel(CHAT_DEFAULT_MODELS[p]);
                  setChatBaseUrl(CHAT_DEFAULT_URLS[p]);
                }}
                options={CHAT_PROVIDER_OPTIONS}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Model Name</label>
              <Input
                value={chatModel}
                onChange={(e) => setChatModel(e.target.value)}
                placeholder={CHAT_DEFAULT_MODELS[chatProvider]}
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">
                Base URL {chatProvider === 'ollama' ? '(Local Ollama)' : '(Optional Override)'}
              </label>
              <Input
                value={chatBaseUrl}
                onChange={(e) => setChatBaseUrl(e.target.value)}
                placeholder={CHAT_DEFAULT_URLS[chatProvider]}
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">
                API Key {chatProvider === 'ollama' ? '(Optional for local Ollama)' : ''}
                {chatHasKey && (
                  <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-mono font-normal">
                    Saved ({chatMaskedKey})
                  </span>
                )}
              </label>
              <div className="relative">
                <Input
                  type={chatShowKey ? 'text' : 'password'}
                  value={chatApiKeyInput}
                  onChange={(e) => setChatApiKeyInput(e.target.value)}
                  placeholder={chatHasKey ? 'Leave blank to keep saved key' : 'Enter your API key'}
                  className="text-xs font-mono pr-9"
                />
                <button
                  type="button"
                  onClick={() => setChatShowKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Toggle API key visibility"
                >
                  {chatShowKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Max MCP Tool Steps per Reply (1–8)</label>
              <Input
                type="number"
                min={1}
                max={8}
                value={chatMaxSteps}
                onChange={(e) => setChatMaxSteps(Math.max(1, Math.min(8, Number(e.target.value) || 5)))}
                className="text-xs font-mono w-32"
              />
            </div>
          </div>

          {chatFeedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border flex items-center gap-2 ${
                chatFeedback.type === 'ok'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {chatFeedback.type === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
              <span className="break-words">{chatFeedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={chatBusy || !chatHasKey}
              onClick={() => void handleClearChatbotKey()}
              className="text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 gap-1.5 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Key
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={chatBusy || !chatEnabled}
                onClick={() => void handleTestChatbot()}
                className="gap-1.5 text-xs"
              >
                {chatBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                Test Connection
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={chatBusy || vaultStatus === 'VAULT_LOCKED'}
                onClick={() => void handleSaveChatbot()}
                className="gap-1.5 text-xs"
              >
                <Save className="w-3.5 h-3.5" />
                Save Settings
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Card 2: Direct E-Way Bill GSP / NIC API */}
      <Card className="border-border shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Truck className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-foreground">Direct E-Way Bill GSP / NIC API</h3>
                  {ewbEnv === 'production' ? (
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300">
                      Production (Live Govt)
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px] border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300">
                      Sandbox (Testing)
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  1-click live E-Way Bill generation using your own GSP account. When OFF, free offline NIC Bulk JSON Export continues working.
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 select-none">
              <span className="text-xs font-semibold text-foreground">{ewbEnabled ? 'ON' : 'OFF'}</span>
              <input
                type="checkbox"
                checked={ewbEnabled}
                onChange={(e) => setEwbEnabled(e.target.checked)}
                className="h-4 w-4 accent-primary cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">GSP Provider</label>
              <ModernSelect
                value={ewbProvider}
                onChange={(e) => {
                  const p = e.target.value as EwbProvider;
                  setEwbProvider(p);
                  setEwbBaseUrl(EWB_DEFAULT_URLS[p][ewbEnv]);
                }}
                options={EWB_PROVIDER_OPTIONS}
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Environment</label>
              <ModernSelect
                value={ewbEnv}
                onChange={(e) => {
                  const env = e.target.value as EwbEnv;
                  setEwbEnv(env);
                  setEwbBaseUrl(EWB_DEFAULT_URLS[ewbProvider][env]);
                }}
                options={EWB_ENV_OPTIONS}
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-foreground mb-1">API Base URL</label>
              <Input
                value={ewbBaseUrl}
                onChange={(e) => setEwbBaseUrl(e.target.value)}
                placeholder="https://apisandbox.whitebooks.in/ewaybillapi/v1.03"
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Company GSTIN</label>
              <Input
                value={ewbGstin}
                onChange={(e) => setEwbGstin(e.target.value.toUpperCase())}
                placeholder="29AKTPD1198F1ZT"
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Registered Email (Optional)</label>
              <Input
                value={ewbEmail}
                onChange={(e) => setEwbEmail(e.target.value)}
                placeholder="gst@example.com"
                className="text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Client ID</label>
              <Input
                value={ewbClientId}
                onChange={(e) => setEwbClientId(e.target.value)}
                placeholder="GSP client_id"
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">
                Client Secret
                {ewbHasSecret && (
                  <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-mono font-normal">
                    Saved ({ewbMaskedSecret})
                  </span>
                )}
              </label>
              <Input
                type={ewbShowSecrets ? 'text' : 'password'}
                value={ewbClientSecretInput}
                onChange={(e) => setEwbClientSecretInput(e.target.value)}
                placeholder={ewbHasSecret ? 'Leave blank to keep saved secret' : 'Enter client_secret'}
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">NIC API Username</label>
              <Input
                value={ewbUsername}
                onChange={(e) => setEwbUsername(e.target.value)}
                placeholder="API username from ewaybillgst.gov.in"
                className="text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">
                NIC API Password
                {ewbHasPassword && (
                  <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-mono font-normal">
                    Saved ({ewbMaskedPassword})
                  </span>
                )}
              </label>
              <div className="relative">
                <Input
                  type={ewbShowSecrets ? 'text' : 'password'}
                  value={ewbPasswordInput}
                  onChange={(e) => setEwbPasswordInput(e.target.value)}
                  placeholder={ewbHasPassword ? 'Leave blank to keep saved password' : 'Enter API password'}
                  className="text-xs font-mono pr-9"
                />
                <button
                  type="button"
                  onClick={() => setEwbShowSecrets((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Toggle secret visibility"
                >
                  {ewbShowSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {ewbFeedback && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border flex items-center gap-2 ${
                ewbFeedback.type === 'ok'
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {ewbFeedback.type === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
              <span className="break-words">{ewbFeedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={ewbBusy || (!ewbHasSecret && !ewbHasPassword)}
              onClick={() => void handleClearEwb()}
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
                disabled={ewbBusy || !ewbEnabled}
                onClick={() => void handleTestEwb()}
                className="gap-1.5 text-xs"
              >
                {ewbBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                Test Auth Token
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={ewbBusy || vaultStatus === 'VAULT_LOCKED'}
                onClick={() => void handleSaveEwb()}
                className="gap-1.5 text-xs"
              >
                <Save className="w-3.5 h-3.5" />
                Save Settings
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
