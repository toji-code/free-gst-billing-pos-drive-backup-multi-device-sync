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
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { ModernSelect } from '../../components/common/ModernSelect';
import { useUIStore } from '../../store/ui.store';

type ChatProvider = 'gemini' | 'openai' | 'anthropic' | 'openrouter' | 'ollama' | 'custom';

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
  const { setSettingsTargetTab } = useUIStore();
  const [loading, setLoading] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<'OK' | 'VAULT_LOCKED'>('OK');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [backend, setBackend] = useState<'os_keychain' | 'local_aes_0600'>('os_keychain');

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

  const applySanitized = useCallback((cfg: any) => {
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
  }, []);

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

  const handleToggleChatbot = async (nextVal: boolean) => {
    setChatEnabled(nextVal);
    setChatBusy(true);
    setChatFeedback(null);
    try {
      const res = await window.api?.saveChatbotApiConfig?.({
        enabled: nextVal,
        provider: chatProvider,
        model: chatModel,
        baseUrl: chatBaseUrl,
        apiKey: chatApiKeyInput.trim() || undefined,
        mcpReadOnlyOnly: true,
        maxToolSteps: chatMaxSteps,
      });
      if (!res?.success) {
        setChatFeedback({ type: 'err', text: res?.error || 'Could not update AI Chatbot toggle.' });
        return;
      }
      setChatApiKeyInput('');
      applySanitized(res.config);
      notifyChanged();
      setChatFeedback({
        type: 'ok',
        text: nextVal
          ? 'AI Business Chatbot turned ON. The AI Assistant button is now visible in the top bar.'
          : 'AI Business Chatbot turned OFF and completely hidden across the app.',
      });
    } finally {
      setChatBusy(false);
    }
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
      notifyChanged();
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
      setChatFeedback(
        res?.success
          ? { type: 'ok', text: res.message || 'Connected successfully.' }
          : { type: 'err', text: res?.error || 'Connection test failed.' }
      );
      setChatApiKeyInput('');
      await loadConfig();
      notifyChanged();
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
        notifyChanged();
        setChatFeedback({ type: 'ok', text: 'API key cleared and chatbot disabled.' });
      } else {
        setChatFeedback({ type: 'err', text: res?.error || 'Could not clear key.' });
      }
    } finally {
      setChatBusy(false);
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
      <div className="rounded-2xl border border-primary/25 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-foreground">
            <KeyRound className="w-4 h-4 text-primary shrink-0" />
            <span>AI &amp; MCP API Settings (Bring Your Own Key)</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Optional BYOK AI Chatbot configuration. <strong className="text-foreground">OFF by default.</strong> Keys are encrypted locally in{' '}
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
            <div className="mt-0.5">{vaultError}</div>
          </div>
        </div>
      )}

      {/* AI Business Chatbot (MCP Assistant) Card */}
      <Card className="rounded-2xl border-border shadow-xs">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  chatEnabled
                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-foreground">AI Business Chatbot (MCP Assistant)</h3>
                  <Badge variant="outline" className="text-[10px] gap-1 border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="w-3 h-3" /> Read-Only MCP
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Ask questions about sales, GST, overdue parties &amp; low stock. Completely hidden when OFF.
                </p>
              </div>
            </div>
            <ToggleSwitch
              checked={chatEnabled}
              onChange={(v) => void handleToggleChatbot(v)}
              disabled={chatBusy || vaultStatus === 'VAULT_LOCKED'}
              size="lg"
              activeColor="indigo"
              ariaLabel="Enable AI Business Chatbot"
            />
          </div>

          {!chatEnabled && (
            <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/8 px-3.5 py-2.5 text-xs text-indigo-800 dark:text-indigo-200 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>Chatbot is OFF — Turn ON the toggle above to add your API key and enable the AI Assistant.</span>
            </div>
          )}

          <fieldset
            disabled={!chatEnabled || vaultStatus === 'VAULT_LOCKED'}
            className={`space-y-4 transition-opacity ${!chatEnabled ? 'opacity-60 select-none' : ''}`}
          >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2 border-t border-border">
            <div>
              <label className="block text-[11px] font-semibold text-foreground mb-1">Provider</label>
              <ModernSelect
                disabled={!chatEnabled || vaultStatus === 'VAULT_LOCKED'}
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
              {chatFeedback.type === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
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
                disabled={chatBusy || !chatEnabled || vaultStatus === 'VAULT_LOCKED'}
                onClick={() => void handleSaveChatbot()}
                className="gap-1.5 text-xs"
              >
                <Save className="w-3.5 h-3.5" />
                Save Settings
              </Button>
            </div>
          </div>
          </fieldset>
        </CardContent>
      </Card>

      {/* Friendly Cross-Link to Settings → E-Way Bill */}
      <button
        type="button"
        onClick={() => setSettingsTargetTab('eway-bill' as any)}
        className="w-full text-left rounded-xl border border-border bg-card hover:bg-secondary/50 px-4 py-3 flex items-center justify-between gap-3 transition-colors group"
      >
        <div className="flex items-center gap-2.5 text-xs text-muted-foreground group-hover:text-foreground">
          <Truck className="w-4 h-4 text-primary shrink-0" />
          <span>
            Looking for E-Way Bill settings or Direct GSP API?{' '}
            <strong className="text-primary group-hover:underline">Open Settings → E-Way Bill</strong>
          </span>
        </div>
      </button>
    </div>
  );
};
