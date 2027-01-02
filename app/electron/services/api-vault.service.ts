/**
 * Pure-Node Machine-Local Encrypted BYOK API Vault (`api-vault.enc.json`).
 *
 * STRICT SECURITY GUARANTEES:
 * 1. ZERO `electron` imports — safe inside worker_threads, tests, and MCP server.
 * 2. Stored strictly OUTSIDE company `.sqlite` / `.bgs` backups (`userData/BillingApp/api-vault.enc.json`).
 * 3. Uses an injected `SecretCipher` (Electron `safeStorage` in production; machine-bound AES-256-GCM fallback
 *    with POSIX `0o600` permissions on headless Linux/CI).
 * 4. Keychain-locked resilience: if ciphertext exists on disk but decryption fails, the file is NEVER
 *    overwritten or wiped — callers receive `{ status: 'VAULT_LOCKED' }`.
 * 5. `getSanitizedConfig()` NEVER returns plaintext secrets to the renderer — only `{ hasSecret, masked }`.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export type VaultStorageBackend = 'os_keychain' | 'local_aes_0600';
export type VaultStatus = 'OK' | 'VAULT_LOCKED';

export type EWayBillApiProvider = 'whitebooks' | 'cleartax' | 'nic_direct' | 'custom';
export type EWayBillApiEnv = 'sandbox' | 'production';
export type AiChatbotProvider = 'gemini' | 'openai' | 'anthropic' | 'openrouter' | 'ollama' | 'custom';

export interface SecretCipher {
  backend: VaultStorageBackend;
  encryptString(plainText: string): string;
  decryptString(cipherText: string): string;
}

export interface EWayBillApiConfigInput {
  /** Master UI feature toggle for E-Way Bill across the app (OFF by default). */
  featureEnabled?: boolean;
  /** Optional BYOK Direct GSP / NIC API toggle (OFF by default). */
  enabled?: boolean;
  provider?: EWayBillApiProvider;
  environment?: EWayBillApiEnv;
  baseUrl?: string;
  gstin?: string;
  clientId?: string;
  /** Pass undefined/empty string to keep existing encrypted secret; use clear API to delete. */
  clientSecret?: string;
  apiUsername?: string;
  /** Pass undefined/empty string to keep existing encrypted secret; use clear API to delete. */
  apiPassword?: string;
  email?: string;
  publicKeyPem?: string;
}

export interface AiChatbotConfigInput {
  enabled?: boolean;
  provider?: AiChatbotProvider;
  model?: string;
  baseUrl?: string;
  /** Pass undefined/empty string to keep existing encrypted secret; use clear API to delete. */
  apiKey?: string;
  mcpReadOnlyOnly?: boolean;
  maxToolSteps?: number;
}

export interface EWayBillApiInternalConfig {
  featureEnabled: boolean;
  enabled: boolean;
  provider: EWayBillApiProvider;
  environment: EWayBillApiEnv;
  baseUrl: string;
  gstin: string;
  clientId: string;
  clientSecret: string;
  apiUsername: string;
  apiPassword: string;
  email: string;
  publicKeyPem: string;
}

export interface AiChatbotInternalConfig {
  enabled: boolean;
  provider: AiChatbotProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  mcpReadOnlyOnly: boolean;
  maxToolSteps: number;
}

export interface ApiVaultInternalConfig {
  ewayBillApi: EWayBillApiInternalConfig;
  aiChatbot: AiChatbotInternalConfig;
}

export interface SanitizedEWayBillApiConfig {
  featureEnabled: boolean;
  enabled: boolean;
  provider: EWayBillApiProvider;
  environment: EWayBillApiEnv;
  baseUrl: string;
  gstin: string;
  clientId: string;
  hasClientSecret: boolean;
  maskedClientSecret: string;
  apiUsername: string;
  hasApiPassword: boolean;
  maskedApiPassword: string;
  email: string;
  hasPublicKeyPem: boolean;
}

export interface SanitizedAiChatbotConfig {
  enabled: boolean;
  provider: AiChatbotProvider;
  model: string;
  baseUrl: string;
  hasApiKey: boolean;
  maskedApiKey: string;
  mcpReadOnlyOnly: boolean;
  maxToolSteps: number;
}

export interface SanitizedApiVaultConfig {
  status: VaultStatus;
  error?: string;
  backend: VaultStorageBackend;
  vaultFileName: string;
  ewayBillApi: SanitizedEWayBillApiConfig;
  aiChatbot: SanitizedAiChatbotConfig;
}

interface StoredVaultEnvelope {
  version: 1;
  backend: VaultStorageBackend;
  updatedAt: string;
  ciphertext: string;
}

export const DEFAULT_EWB_BASE_URLS: Record<EWayBillApiProvider, Record<EWayBillApiEnv, string>> = {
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
  custom: {
    sandbox: '',
    production: '',
  },
};

export const DEFAULT_CHATBOT_MODELS: Record<AiChatbotProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-sonnet-4-5',
  openrouter: 'openai/gpt-4o-mini',
  ollama: 'llama3.2',
  custom: 'gpt-4o-mini',
};

export const DEFAULT_CHATBOT_BASE_URLS: Record<AiChatbotProvider, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://127.0.0.1:11434/v1',
  custom: '',
};

const EWB_PROVIDERS: EWayBillApiProvider[] = ['whitebooks', 'cleartax', 'nic_direct', 'custom'];
const CHAT_PROVIDERS: AiChatbotProvider[] = ['gemini', 'openai', 'anthropic', 'openrouter', 'ollama', 'custom'];

export function maskSecret(value?: string): string {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `••••${s.slice(-4)}`;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const BLOCKED_METADATA_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal', 'metadata.goog']);

/**
 * Validates and normalizes an external API Base URL:
 * - Rejects non-HTTP(S) schemes (`file://`, `javascript:`, `ftp://`, etc.) and malformed URLs.
 * - Blocks cloud metadata SSRF targets (`169.254.169.254`).
 * - Requires `https://` for remote hosts; permits `http://` only for loopback hosts (`localhost`, `127.0.0.1`, `::1`).
 * - Strips trailing slashes cleanly and ensures local Ollama URLs end with `/v1`.
 */
export function validateAndNormalizeBaseUrl(
  rawUrl: string,
  opts?: { allowEmpty?: boolean; ensureOllamaV1?: boolean }
): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    if (opts?.allowEmpty) return '';
    throw new Error('API Base URL cannot be empty.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid API Base URL: "${trimmed}". Expected https://...`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Blocked unsupported URL scheme "${parsed.protocol}". Only https:// (or loopback http://) is allowed.`);
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    throw new Error(`Blocked disallowed metadata host "${host}" in API Base URL.`);
  }
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(host)) {
    throw new Error(`Insecure http:// URL rejected for remote host "${host}". Use https:// (http:// is allowed only for localhost / 127.0.0.1).`);
  }
  let normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  if (opts?.ensureOllamaV1 && !normalized.endsWith('/v1')) {
    normalized = `${normalized}/v1`;
  }
  return normalized;
}

export function createDefaultInternalConfig(): ApiVaultInternalConfig {
  return {
    ewayBillApi: {
      featureEnabled: false,
      enabled: false,
      provider: 'whitebooks',
      environment: 'sandbox',
      baseUrl: DEFAULT_EWB_BASE_URLS.whitebooks.sandbox,
      gstin: '',
      clientId: '',
      clientSecret: '',
      apiUsername: '',
      apiPassword: '',
      email: '',
      publicKeyPem: '',
    },
    aiChatbot: {
      enabled: false,
      provider: 'gemini',
      model: DEFAULT_CHATBOT_MODELS.gemini,
      baseUrl: DEFAULT_CHATBOT_BASE_URLS.gemini,
      apiKey: '',
      mcpReadOnlyOnly: true,
      maxToolSteps: 5,
    },
  };
}

/**
 * Machine-bound AES-256-GCM fallback cipher for headless Linux, CI, or when OS keychain is unavailable.
 * Uses scrypt derivation scoped to machine identity + vault salt so files aren't stored in plaintext.
 */
export function createLocalAesCipher(machineSeed?: string): SecretCipher {
  const seed =
    machineSeed ||
    `bgs-api-vault-v1:${os.hostname()}:${os.userInfo().username}:${os.platform()}:${os.arch()}`;
  const key = crypto.scryptSync(seed, 'bgs-billing-byok-vault-salt-v1', 32);

  return {
    backend: 'local_aes_0600',
    encryptString(plainText: string): string {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `aes256gcm:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
    },
    decryptString(cipherText: string): string {
      const parts = String(cipherText || '').split(':');
      if (parts.length !== 4 || parts[0] !== 'aes256gcm') {
        throw new Error('Invalid local AES vault ciphertext format');
      }
      const iv = Buffer.from(parts[1], 'base64');
      const tag = Buffer.from(parts[2], 'base64');
      const data = Buffer.from(parts[3], 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    },
  };
}

function normalizeInternalConfig(raw: any): ApiVaultInternalConfig {
  const def = createDefaultInternalConfig();
  const ewb = raw?.ewayBillApi || {};
  const chat = raw?.aiChatbot || {};
  const ewbProvider: EWayBillApiProvider = EWB_PROVIDERS.includes(ewb.provider)
    ? ewb.provider
    : def.ewayBillApi.provider;
  const ewbEnv: EWayBillApiEnv = ewb.environment === 'production' ? 'production' : 'sandbox';
  const chatProvider: AiChatbotProvider = CHAT_PROVIDERS.includes(chat.provider)
    ? chat.provider
    : def.aiChatbot.provider;

  const rawSteps = Number(chat.maxToolSteps ?? def.aiChatbot.maxToolSteps);
  const clampedSteps = Number.isFinite(rawSteps) ? Math.max(1, Math.min(8, Math.round(rawSteps))) : 5;

  const ewbEnabled = Boolean(ewb.enabled);
  const ewbFeatureEnabled =
    typeof ewb.featureEnabled === 'boolean' ? ewb.featureEnabled : ewbEnabled;

  return {
    ewayBillApi: {
      featureEnabled: ewbFeatureEnabled,
      enabled: ewbFeatureEnabled ? ewbEnabled : false,
      provider: ewbProvider,
      environment: ewbEnv,
      baseUrl: String(ewb.baseUrl ?? DEFAULT_EWB_BASE_URLS[ewbProvider][ewbEnv]).trim(),
      gstin: String(ewb.gstin || '').trim().toUpperCase(),
      clientId: String(ewb.clientId || '').trim(),
      clientSecret: String(ewb.clientSecret || ''),
      apiUsername: String(ewb.apiUsername || '').trim(),
      apiPassword: String(ewb.apiPassword || ''),
      email: String(ewb.email || '').trim(),
      publicKeyPem: String(ewb.publicKeyPem || '').trim(),
    },
    aiChatbot: {
      enabled: Boolean(chat.enabled),
      provider: chatProvider,
      model: String(chat.model || DEFAULT_CHATBOT_MODELS[chatProvider]).trim(),
      baseUrl: String(chat.baseUrl ?? DEFAULT_CHATBOT_BASE_URLS[chatProvider]).trim(),
      apiKey: String(chat.apiKey || ''),
      mcpReadOnlyOnly: chat.mcpReadOnlyOnly === false ? false : true,
      maxToolSteps: clampedSteps,
    },
  };
}

export class ApiVaultService {
  private readonly vaultPath: string;
  private readonly cipher: SecretCipher;

  constructor(opts: { vaultPath: string; cipher: SecretCipher }) {
    this.vaultPath = opts.vaultPath;
    this.cipher = opts.cipher;
  }

  public getVaultPath(): string {
    return this.vaultPath;
  }

  public getBackend(): VaultStorageBackend {
    return this.cipher.backend;
  }

  private writeEnvelope(config: ApiVaultInternalConfig): void {
    const dir = path.dirname(this.vaultPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const serialized = JSON.stringify(config);
    const envelope: StoredVaultEnvelope = {
      version: 1,
      backend: this.cipher.backend,
      updatedAt: new Date().toISOString(),
      ciphertext: this.cipher.encryptString(serialized),
    };
    const tmpPath = `${this.vaultPath}.tmp.${process.pid}`;
    try {
      fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.vaultPath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
      throw err;
    }
    try {
      fs.chmodSync(this.vaultPath, 0o600);
    } catch {
      // chmod may be a no-op on Windows NTFS
    }
  }

  /**
   * Reads and decrypts the vault. NEVER overwrites or deletes the file on decryption failure.
   */
  public readInternal(): { status: VaultStatus; config: ApiVaultInternalConfig; backend: VaultStorageBackend; error?: string } {
    if (!fs.existsSync(this.vaultPath)) {
      return {
        status: 'OK',
        config: createDefaultInternalConfig(),
        backend: this.cipher.backend,
      };
    }

    let envelope: StoredVaultEnvelope;
    try {
      const raw = fs.readFileSync(this.vaultPath, 'utf8');
      envelope = JSON.parse(raw) as StoredVaultEnvelope;
      if (!envelope || typeof envelope.ciphertext !== 'string' || !envelope.ciphertext.length) {
        throw new Error('Malformed vault envelope');
      }
    } catch (err: any) {
      return {
        status: 'VAULT_LOCKED',
        config: createDefaultInternalConfig(),
        backend: this.cipher.backend,
        error: `Vault file could not be read (${err?.message || 'corrupt file'}). Existing file preserved safely.`,
      };
    }

    try {
      const plain = this.cipher.decryptString(envelope.ciphertext);
      const parsed = JSON.parse(plain);
      return {
        status: 'OK',
        config: normalizeInternalConfig(parsed),
        backend: envelope.backend || this.cipher.backend,
      };
    } catch (err: any) {
      return {
        status: 'VAULT_LOCKED',
        config: createDefaultInternalConfig(),
        backend: envelope.backend || this.cipher.backend,
        error: `OS keychain or decryption key unavailable (${err?.message || 'locked'}). Existing encrypted credentials were preserved without wiping.`,
      };
    }
  }

  public getSanitizedConfig(): SanitizedApiVaultConfig {
    const read = this.readInternal();
    const { ewayBillApi: e, aiChatbot: c } = read.config;
    return {
      status: read.status,
      ...(read.error ? { error: read.error } : {}),
      backend: read.backend,
      vaultFileName: path.basename(this.vaultPath),
      ewayBillApi: {
        featureEnabled: e.featureEnabled,
        enabled: e.featureEnabled && e.enabled,
        provider: e.provider,
        environment: e.environment,
        baseUrl: e.baseUrl,
        gstin: e.gstin,
        clientId: e.clientId,
        hasClientSecret: Boolean(e.clientSecret),
        maskedClientSecret: maskSecret(e.clientSecret),
        apiUsername: e.apiUsername,
        hasApiPassword: Boolean(e.apiPassword),
        maskedApiPassword: maskSecret(e.apiPassword),
        email: e.email,
        hasPublicKeyPem: Boolean(e.publicKeyPem),
      },
      aiChatbot: {
        enabled: c.enabled,
        provider: c.provider,
        model: c.model,
        baseUrl: c.baseUrl,
        hasApiKey: Boolean(c.apiKey),
        maskedApiKey: maskSecret(c.apiKey),
        mcpReadOnlyOnly: c.mcpReadOnlyOnly,
        maxToolSteps: c.maxToolSteps,
      },
    };
  }

  public saveEWayBillConfig(input: EWayBillApiConfigInput): SanitizedApiVaultConfig {
    const current = this.readInternal();
    if (current.status === 'VAULT_LOCKED') {
      throw new Error(current.error || 'VAULT_LOCKED: Unlock OS keychain before saving API settings.');
    }
    const prev = current.config.ewayBillApi;
    const provider: EWayBillApiProvider =
      input.provider && EWB_PROVIDERS.includes(input.provider) ? input.provider : prev.provider;
    const environment: EWayBillApiEnv =
      input.environment === 'production' || input.environment === 'sandbox'
        ? input.environment
        : prev.environment;

    const rawNextBaseUrl =
      typeof input.baseUrl === 'string'
        ? input.baseUrl.trim()
        : prev.provider !== provider || prev.environment !== environment
          ? DEFAULT_EWB_BASE_URLS[provider][environment]
          : prev.baseUrl;
    const nextBaseUrl = validateAndNormalizeBaseUrl(rawNextBaseUrl, { allowEmpty: true });

    const nextFeatureEnabled =
      typeof input.featureEnabled === 'boolean' ? input.featureEnabled : prev.featureEnabled;
    const nextDirectApiEnabled = nextFeatureEnabled
      ? typeof input.enabled === 'boolean'
        ? input.enabled
        : prev.enabled
      : false;

    const next: ApiVaultInternalConfig = {
      ...current.config,
      ewayBillApi: {
        featureEnabled: nextFeatureEnabled,
        enabled: nextDirectApiEnabled,
        provider,
        environment,
        baseUrl: nextBaseUrl,
        gstin: typeof input.gstin === 'string' ? input.gstin.trim().toUpperCase() : prev.gstin,
        clientId: typeof input.clientId === 'string' ? input.clientId.trim() : prev.clientId,
        // Keep existing secret if blank/omitted/masked
        clientSecret:
          typeof input.clientSecret === 'string' &&
          input.clientSecret.trim() !== '' &&
          !input.clientSecret.includes('••••')
            ? input.clientSecret.trim()
            : prev.clientSecret,
        apiUsername: typeof input.apiUsername === 'string' ? input.apiUsername.trim() : prev.apiUsername,
        apiPassword:
          typeof input.apiPassword === 'string' &&
          input.apiPassword.trim() !== '' &&
          !input.apiPassword.includes('••••')
            ? input.apiPassword.trim()
            : prev.apiPassword,
        email: typeof input.email === 'string' ? input.email.trim() : prev.email,
        publicKeyPem: typeof input.publicKeyPem === 'string' ? input.publicKeyPem.trim() : prev.publicKeyPem,
      },
    };
    this.writeEnvelope(next);
    return this.getSanitizedConfig();
  }

  public clearEWayBillSecrets(): SanitizedApiVaultConfig {
    const current = this.readInternal();
    if (current.status === 'VAULT_LOCKED') {
      throw new Error(current.error || 'VAULT_LOCKED: Unlock OS keychain before clearing API secrets.');
    }
    const next: ApiVaultInternalConfig = {
      ...current.config,
      ewayBillApi: {
        ...current.config.ewayBillApi,
        enabled: false,
        clientId: '',
        clientSecret: '',
        apiUsername: '',
        apiPassword: '',
        publicKeyPem: '',
      },
    };
    this.writeEnvelope(next);
    return this.getSanitizedConfig();
  }

  public saveChatbotConfig(input: AiChatbotConfigInput): SanitizedApiVaultConfig {
    const current = this.readInternal();
    if (current.status === 'VAULT_LOCKED') {
      throw new Error(current.error || 'VAULT_LOCKED: Unlock OS keychain before saving API settings.');
    }
    const prev = current.config.aiChatbot;
    const provider: AiChatbotProvider =
      input.provider && CHAT_PROVIDERS.includes(input.provider) ? input.provider : prev.provider;

    const rawSteps = input.maxToolSteps ?? prev.maxToolSteps;
    const maxToolSteps = Number.isFinite(Number(rawSteps))
      ? Math.max(1, Math.min(8, Math.round(Number(rawSteps))))
      : 5;

    const rawChatBaseUrl =
      typeof input.baseUrl === 'string'
        ? input.baseUrl.trim()
        : prev.baseUrl || DEFAULT_CHATBOT_BASE_URLS[provider];
    const normalizedChatBaseUrl = validateAndNormalizeBaseUrl(rawChatBaseUrl, {
      allowEmpty: true,
      ensureOllamaV1: provider === 'ollama',
    });

    const next: ApiVaultInternalConfig = {
      ...current.config,
      aiChatbot: {
        enabled: typeof input.enabled === 'boolean' ? input.enabled : prev.enabled,
        provider,
        model: typeof input.model === 'string' && input.model.trim() ? input.model.trim() : prev.model || DEFAULT_CHATBOT_MODELS[provider],
        baseUrl: normalizedChatBaseUrl,
        apiKey:
          typeof input.apiKey === 'string' &&
          input.apiKey.trim() !== '' &&
          !input.apiKey.includes('••••')
            ? input.apiKey.trim()
            : prev.apiKey,
        mcpReadOnlyOnly: typeof input.mcpReadOnlyOnly === 'boolean' ? input.mcpReadOnlyOnly : true,
        maxToolSteps,
      },
    };
    this.writeEnvelope(next);
    return this.getSanitizedConfig();
  }

  public clearChatbotSecrets(): SanitizedApiVaultConfig {
    const current = this.readInternal();
    if (current.status === 'VAULT_LOCKED') {
      throw new Error(current.error || 'VAULT_LOCKED: Unlock OS keychain before clearing API secrets.');
    }
    const next: ApiVaultInternalConfig = {
      ...current.config,
      aiChatbot: {
        ...current.config.aiChatbot,
        enabled: false,
        apiKey: '',
      },
    };
    this.writeEnvelope(next);
    return this.getSanitizedConfig();
  }
}
