/**
 * Pure-Node Optional BYOK Direct E-Way Bill GSP / NIC API Service.
 *
 * STRICT GUARANTEES:
 * 1. ZERO `electron` imports — safe inside worker_threads, tests, and MCP server.
 * 2. Strictly OFF by default (`DISABLED` error returned immediately with 0 HTTP calls).
 * 3. 6-hour (360-minute) in-memory auth token cache with 5-minute early-refresh safety buffer
 *    and single automatic re-auth retry on HTTP 401 / expired token.
 * 4. Double-click / idempotency mutex lock per `txnId` + hard block when invoice already has
 *    an active 12-digit `txn_eway_bill_number`.
 * 5. Local `validateForEWayBill()` pre-flight runs BEFORE any outbound HTTP call.
 */
import {
  ApiVaultService,
  EWayBillApiInternalConfig,
  validateAndNormalizeBaseUrl,
} from './api-vault.service';
import { buildNicEWayBillEntry, validateForEWayBill } from './eway-bill.service';

interface CachedToken {
  authToken: string;
  sek?: string;
  expiresAt: number;
}

export interface EWayBillApiTestResult {
  success: boolean;
  code?: 'DISABLED' | 'VAULT_LOCKED' | 'CONFIG_INVALID' | 'AUTH_FAILED' | 'NETWORK_ERROR';
  environment?: 'sandbox' | 'production';
  provider?: string;
  latencyMs?: number;
  message?: string;
  error?: string;
}

export interface LiveEWayBillGenerateResult {
  success: boolean;
  code?: 'DISABLED' | 'VAULT_LOCKED' | 'GSTIN_MISMATCH' | 'ALREADY_EXISTS' | 'IN_FLIGHT' | 'VALIDATION_FAILED' | 'API_ERROR' | 'NETWORK_ERROR';
  ewayBillNo?: string;
  ewayBillDate?: string;
  validUpto?: string;
  environment?: 'sandbox' | 'production';
  errors?: string[];
  error?: string;
}

export interface LiveEWayBillCancelResult {
  success: boolean;
  code?: 'DISABLED' | 'VAULT_LOCKED' | 'GSTIN_MISMATCH' | 'VALIDATION_FAILED' | 'API_ERROR' | 'NETWORK_ERROR';
  message?: string;
  error?: string;
}

const SIX_HOURS_MS = 360 * 60 * 1000;
const REFRESH_SAFETY_BUFFER_MS = 5 * 60 * 1000;

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 20000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function translateHttpError(status: number, bodyText: string, isJson: boolean): string {
  if (!isJson && /<html|<!doctype/i.test(bodyText)) {
    return `GSP / NIC returned HTTP ${status} (non-JSON response). Please try again later or use Export NIC JSON.`;
  }
  const snippet = bodyText.slice(0, 180).replace(/\s+/g, ' ').trim();
  if (status === 401) return 'Authentication failed (401). Check your GSP Client ID, Client Secret, Username, or Password.';
  if (status === 403) return 'Access denied (403). Confirm your GSP account is enabled for this GSTIN and environment.';
  if (status === 429) return 'Rate limit exceeded (429). Wait a moment and retry.';
  if (status >= 500) return `GSP / NIC server error (${status}). Please try again later or use Export NIC JSON.`;
  return snippet ? `GSP API error (${status}): ${snippet}` : `GSP API error (${status}).`;
}

function parseJsonSafe(raw: string): { ok: boolean; data: any } {
  if (!raw) return { ok: true, data: null };
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return { ok: false, data: null };
  }
}

function checkCompanyGstinMatch(configGstin: string, companyGstin: unknown): string | null {
  const apiG = String(configGstin || '').trim().toUpperCase();
  const compG = String(companyGstin || '').trim().toUpperCase();
  if (apiG && compG && apiG !== compG) {
    return `Active company GSTIN (${compG}) does not match API Settings GSTIN (${apiG}). Update your GSP GSTIN in Settings → API Settings before filing a live E-Way Bill.`;
  }
  return null;
}

function isTokenExpiredPayload(status: number, data: any): boolean {
  if (status === 401) return true;
  const msg = String(data?.message || data?.error || data?.status_desc || '').toLowerCase();
  return msg.includes('invalid auth token') || msg.includes('token expired') || msg.includes('authtoken');
}

function normalizeEwbDateToYmd(raw: unknown): string {
  const s = String(raw || '').trim();
  // DD/MM/YYYY [HH:mm:ss]
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  return new Date().toISOString().slice(0, 10);
}

export class EWayBillApiService {
  private readonly vault: ApiVaultService;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly nowFn: () => number;
  private readonly tokenCache = new Map<string, CachedToken>();
  private readonly inFlightTxnIds = new Set<number>();

  constructor(opts: {
    vault: ApiVaultService;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    nowFn?: () => number;
  }) {
    this.vault = opts.vault;
    this.fetchImpl = opts.fetchImpl || globalThis.fetch;
    this.timeoutMs = opts.timeoutMs ?? 20000;
    this.nowFn = opts.nowFn || (() => Date.now());
  }

  public clearTokenCache(): void {
    this.tokenCache.clear();
  }

  private getConfigOrError():
    | { ok: true; config: EWayBillApiInternalConfig }
    | { ok: false; code: 'DISABLED' | 'VAULT_LOCKED' | 'CONFIG_INVALID'; error: string } {
    const read = this.vault.readInternal();
    if (read.status === 'VAULT_LOCKED') {
      return { ok: false, code: 'VAULT_LOCKED', error: read.error || 'API Vault is locked.' };
    }
    const cfg = read.config.ewayBillApi;
    if (!cfg.featureEnabled || !cfg.enabled) {
      return {
        ok: false,
        code: 'DISABLED',
        error: 'Direct E-Way Bill API is disabled. Enable it in Settings → E-Way Bill or use free Export NIC JSON.',
      };
    }
    if (!cfg.baseUrl || !cfg.clientId || !cfg.clientSecret || !cfg.apiUsername || !cfg.apiPassword || !cfg.gstin) {
      return {
        ok: false,
        code: 'CONFIG_INVALID',
        error: 'Incomplete E-Way Bill API credentials. Configure Base URL, GSTIN, Client ID, Client Secret, API Username, and Password.',
      };
    }
    return { ok: true, config: cfg };
  }

  private cacheKey(cfg: EWayBillApiInternalConfig): string {
    return `${cfg.provider}:${cfg.environment}:${cfg.gstin}:${cfg.baseUrl}`;
  }

  private buildHeaders(cfg: EWayBillApiInternalConfig, authToken?: string): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      gstin: cfg.gstin,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      'x-cleartax-auth-token': cfg.clientSecret,
    };
    if (cfg.email) headers.email = cfg.email;
    if (authToken) headers.authtoken = authToken;
    return headers;
  }

  private async authenticate(cfg: EWayBillApiInternalConfig, forceRefresh = false): Promise<CachedToken> {
    const key = this.cacheKey(cfg);
    const cached = this.tokenCache.get(key);
    const now = this.nowFn();
    if (!forceRefresh && cached && cached.expiresAt - REFRESH_SAFETY_BUFFER_MS > now) {
      return cached;
    }

    const base = validateAndNormalizeBaseUrl(cfg.baseUrl);
    const authUrl = `${base}/authenticate`;
    const res = await fetchWithTimeout(
      this.fetchImpl,
      authUrl,
      {
        method: 'POST',
        headers: this.buildHeaders(cfg),
        body: JSON.stringify({
          username: cfg.apiUsername,
          password: cfg.apiPassword,
          gstin: cfg.gstin,
          email: cfg.email || undefined,
        }),
      },
      this.timeoutMs
    );

    const text = await res.text();
    const parsed = parseJsonSafe(text);
    const data = parsed.data;

    if (!res.ok) {
      throw new Error(translateHttpError(res.status, text, parsed.ok));
    }
    if (!parsed.ok) {
      throw new Error(`GSP / NIC returned HTTP ${res.status} (non-JSON response).`);
    }

    const token = String(
      data?.data?.AuthToken ||
        data?.data?.authtoken ||
        data?.AuthToken ||
        data?.authtoken ||
        data?.token ||
        ''
    ).trim();
    if (!token) {
      const msg = String(data?.message || data?.status_desc || 'Auth response missing AuthToken.');
      throw new Error(msg);
    }

    const entry: CachedToken = {
      authToken: token,
      sek: String(data?.data?.Sek || data?.Sek || '').trim() || undefined,
      expiresAt: now + SIX_HOURS_MS,
    };
    this.tokenCache.set(key, entry);
    return entry;
  }

  public async testConnection(): Promise<EWayBillApiTestResult> {
    const cfgRes = this.getConfigOrError();
    if (!cfgRes.ok) {
      return { success: false, code: cfgRes.code, error: cfgRes.error };
    }
    const start = this.nowFn();
    try {
      await this.authenticate(cfgRes.config, true);
      const latencyMs = Math.max(0, this.nowFn() - start);
      const envLabel = cfgRes.config.environment === 'production' ? 'Production (Live)' : 'Sandbox (Testing)';
      return {
        success: true,
        environment: cfgRes.config.environment,
        provider: cfgRes.config.provider,
        latencyMs,
        message: `Authenticated with ${cfgRes.config.provider} [${envLabel}] in ${latencyMs} ms. Token cached for 6 hours.`,
      };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'Connection timed out after 20s.' : err?.message || String(err);
      return {
        success: false,
        code: err?.name === 'AbortError' ? 'NETWORK_ERROR' : 'AUTH_FAILED',
        environment: cfgRes.config.environment,
        provider: cfgRes.config.provider,
        error: msg,
      };
    }
  }

  public async generateLiveEWayBill(params: {
    txnId: number;
    invoice: any;
    company: any;
    party: any;
    persistEwb: (data: { ewayBillNo: string; ewayBillDate: string }) => void;
  }): Promise<LiveEWayBillGenerateResult> {
    const cfgRes = this.getConfigOrError();
    if (!cfgRes.ok) {
      return { success: false, code: cfgRes.code === 'CONFIG_INVALID' ? 'API_ERROR' : cfgRes.code, error: cfgRes.error };
    }

    const txnId = Number(params.txnId);
    if (this.inFlightTxnIds.has(txnId)) {
      return {
        success: false,
        code: 'IN_FLIGHT',
        error: 'E-Way Bill generation is already in progress for this invoice. Please wait.',
      };
    }

    const existingEwb = String(params.invoice?.txn_eway_bill_number || '').replace(/\s+/g, '');
    if (/^\d{12}$/.test(existingEwb)) {
      return {
        success: false,
        code: 'ALREADY_EXISTS',
        error: `Invoice already has E-Way Bill #${existingEwb}. Cancel or clear it first.`,
      };
    }

    const gstinMismatch = checkCompanyGstinMatch(cfgRes.config.gstin, params.company?.firm_gstin_number);
    if (gstinMismatch) {
      return { success: false, code: 'GSTIN_MISMATCH', error: gstinMismatch };
    }

    // Run strict local validation BEFORE spending an API call
    const validation = validateForEWayBill(params.invoice, params.company, params.party);
    if (!validation.valid) {
      return {
        success: false,
        code: 'VALIDATION_FAILED',
        errors: validation.errors,
        error: validation.errors[0] || 'Invoice failed local E-Way Bill validation.',
      };
    }

    const entry = buildNicEWayBillEntry(params.invoice, params.company, params.party);
    const cfg = cfgRes.config;
    const base = validateAndNormalizeBaseUrl(cfg.baseUrl);
    const generateUrl = `${base}/genewaybill`;

    this.inFlightTxnIds.add(txnId);
    try {
      const execute = async (forceRefresh: boolean) => {
        const token = await this.authenticate(cfg, forceRefresh);
        const res = await fetchWithTimeout(
          this.fetchImpl,
          generateUrl,
          {
            method: 'POST',
            headers: this.buildHeaders(cfg, token.authToken),
            body: JSON.stringify(entry),
          },
          this.timeoutMs
        );
        const text = await res.text();
        const parsed = parseJsonSafe(text);
        return { res, text, data: parsed.data, isJson: parsed.ok };
      };

      let attempt = await execute(false);
      if (isTokenExpiredPayload(attempt.res.status, attempt.data)) {
        // Retry authentication ONCE on expired token
        attempt = await execute(true);
      }

      if (!attempt.res.ok) {
        return {
          success: false,
          code: 'API_ERROR',
          environment: cfg.environment,
          error: translateHttpError(attempt.res.status, attempt.text, attempt.isJson),
        };
      }
      if (!attempt.isJson) {
        return {
          success: false,
          code: 'API_ERROR',
          environment: cfg.environment,
          error: `GSP / NIC returned HTTP ${attempt.res.status} (non-JSON response).`,
        };
      }

      const payload = attempt.data?.data || attempt.data || {};
      const ewayBillNo = String(payload.ewayBillNo ?? payload.ewbNo ?? '').replace(/\s+/g, '');
      if (!/^\d{12}$/.test(ewayBillNo)) {
        const msg = String(
          attempt.data?.message || attempt.data?.status_desc || 'GSP response did not return a valid 12-digit E-Way Bill number.'
        );
        return {
          success: false,
          code: 'API_ERROR',
          environment: cfg.environment,
          error: msg,
        };
      }

      const rawDate = payload.ewayBillDate || payload.ewbDt || '';
      const ewayBillDate = normalizeEwbDateToYmd(rawDate);
      const validUpto = String(payload.validUpto || '').trim() || undefined;

      params.persistEwb({ ewayBillNo, ewayBillDate });

      return {
        success: true,
        ewayBillNo,
        ewayBillDate,
        validUpto,
        environment: cfg.environment,
      };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'GSP request timed out after 20s.' : err?.message || String(err);
      return {
        success: false,
        code: 'NETWORK_ERROR',
        environment: cfg.environment,
        error: msg,
      };
    } finally {
      this.inFlightTxnIds.delete(txnId);
    }
  }

  public async cancelLiveEWayBill(params: {
    txnId: number;
    ewayBillNo: string;
    companyGstin?: string;
    cancelRsnCode: 1 | 2 | 3 | 4;
    cancelRmrk: string;
    clearPersistedEwb: () => void;
  }): Promise<LiveEWayBillCancelResult> {
    const cfgRes = this.getConfigOrError();
    if (!cfgRes.ok) {
      return { success: false, code: cfgRes.code === 'CONFIG_INVALID' ? 'API_ERROR' : cfgRes.code, error: cfgRes.error };
    }
    const gstinMismatch = checkCompanyGstinMatch(cfgRes.config.gstin, params.companyGstin);
    if (gstinMismatch) {
      return { success: false, code: 'GSTIN_MISMATCH', error: gstinMismatch };
    }
    const ewbNo = String(params.ewayBillNo || '').replace(/\s+/g, '');
    if (!/^\d{12}$/.test(ewbNo)) {
      return { success: false, code: 'VALIDATION_FAILED', error: 'A valid 12-digit E-Way Bill number is required to cancel.' };
    }

    const cfg = cfgRes.config;
    const base = validateAndNormalizeBaseUrl(cfg.baseUrl);
    const cancelUrl = `${base}/canewb`;

    try {
      const execute = async (forceRefresh: boolean) => {
        const token = await this.authenticate(cfg, forceRefresh);
        const res = await fetchWithTimeout(
          this.fetchImpl,
          cancelUrl,
          {
            method: 'POST',
            headers: this.buildHeaders(cfg, token.authToken),
            body: JSON.stringify({
              ewbNo: Number(ewbNo),
              cancelRsnCode: params.cancelRsnCode,
              cancelRmrk: String(params.cancelRmrk || 'Cancelled by user').slice(0, 50),
            }),
          },
          this.timeoutMs
        );
        const text = await res.text();
        const parsed = parseJsonSafe(text);
        return { res, text, data: parsed.data, isJson: parsed.ok };
      };

      let attempt = await execute(false);
      if (isTokenExpiredPayload(attempt.res.status, attempt.data)) {
        attempt = await execute(true);
      }

      if (!attempt.res.ok) {
        return { success: false, code: 'API_ERROR', error: translateHttpError(attempt.res.status, attempt.text, attempt.isJson) };
      }
      if (!attempt.isJson) {
        return { success: false, code: 'API_ERROR', error: `GSP / NIC returned HTTP ${attempt.res.status} (non-JSON response).` };
      }

      params.clearPersistedEwb();
      return { success: true, message: `E-Way Bill #${ewbNo} cancelled on NIC/GSP portal.` };
    } catch (err: any) {
      const msg = err?.name === 'AbortError' ? 'GSP request timed out after 20s.' : err?.message || String(err);
      return { success: false, code: 'NETWORK_ERROR', error: msg };
    }
  }
}
