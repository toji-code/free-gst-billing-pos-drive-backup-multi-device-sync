import { app, BrowserWindow } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import QRCode from 'qrcode';
import {
  MarketingCampaignLogRecord,
  OnlineStoreOrder,
  WhatsAppAccountSlotSummary,
  WhatsAppAutomationSettings,
  WhatsAppBulkProgressEvent,
  WhatsAppConnectionStatus,
  WhatsAppMediaPayload,
  WhatsAppSendBulkRequest,
  WhatsAppSendSingleRequest,
  WhatsAppSessionState,
} from '../../src/types/marketing';
import {
  buildWhatsAppChatId,
  MarketingRepository,
  sanitizePhoneForWhatsApp,
} from '../db/repositories/marketing.repo';
import { OnlineStoreRepository } from '../db/repositories/online-store.repo';
import { SettingsRepository } from '../db/repositories/settings.repo';
import { PrintService } from './print.service';
import { ActivityLoggerService } from './activity-logger.service';

function releaseStaleBrowserLockForSessionDir(slotSessionFolder: string): Promise<void> {
  return new Promise((resolve) => {
    const cleanFiles = () => {
      const lockNames = [
        'SingletonLock',
        'SingletonSocket',
        'SingletonCookie',
        'DevToolsActivePort',
        'lockfile',
      ];
      const dirsToCheck = [slotSessionFolder, path.join(slotSessionFolder, 'Default')];
      for (const dir of dirsToCheck) {
        for (const fname of lockNames) {
          const fpath = path.join(dir, fname);
          try {
            if (fs.existsSync(fpath)) fs.unlinkSync(fpath);
          } catch {
            // ignore if file already removed or inaccessible
          }
        }
      }
      resolve();
    };

    const marker = path.basename(slotSessionFolder);
    if (!marker) {
      cleanFiles();
      return;
    }

    if (process.platform === 'win32') {
      const safeMarker = marker.replace(/'/g, "''");
      const psScript = `Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { ($_.Name -match 'chrome|msedge') -and $_.CommandLine -like '*${safeMarker}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        { timeout: 3500, windowsHide: true },
        () => {
          setTimeout(cleanFiles, 250);
        }
      );
      return;
    }

    execFile('pkill', ['-f', marker], { timeout: 2500 }, () => {
      setTimeout(cleanFiles, 200);
    });
  });
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');

export interface PersistedWaAccountMeta {
  id: string;
  label: string;
  clientId: string;
}

interface SlotRuntime {
  id: string;
  label: string;
  clientId: string;
  client: any | null;
  initPromise: Promise<WhatsAppSessionState> | null;
  recoveryPromise: Promise<boolean> | null;
  dispatchQueue: Promise<unknown>;
  status: WhatsAppConnectionStatus;
  phoneNumber: string;
  pushName: string;
  qrDataUrl: string | null;
  lastError: string | null;
  connectedAt: string | null;
  profilePicUrl: string | null;
  battery: number | null;
  platform: string | null;
}

const MAX_WHATSAPP_MEDIA_BYTES = 64 * 1024 * 1024;
const WHATSAPP_SEND_TIMEOUT_MS = 45000;
const WHATSAPP_RECOVERY_TIMEOUT_MS = 35000;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function isTransientPuppeteerFrameError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /detached frame|frame was detached|execution context was destroyed|cannot find context|target closed|session closed|protocol error|browser has disconnected|inspector\.detached|markedUnread|navigation failed/i.test(
    msg
  );
}

export function formatWhatsAppDispatchError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (!trimmed) return 'WhatsApp dispatch failed.';
  if (/data:text\/html/i.test(trimmed) || (/ERR_INVALID_URL/i.test(trimmed) && trimmed.length > 180)) {
    return 'Failed to generate document layout for WhatsApp PDF.';
  }
  if (/markedUnread/i.test(trimmed)) {
    return 'WhatsApp Web rejected mark-seen state. Click Reconnect in Marketing → WhatsApp Connect and retry.';
  }
  if (/No LID for user|invalid wid/i.test(trimmed)) {
    return 'WhatsApp could not open a chat for this phone number. Verify the 10-digit WhatsApp number or message this contact once from your phone.';
  }
  if (isTransientPuppeteerFrameError(trimmed)) {
    return 'WhatsApp Web session frame disconnected temporarily. Please click Send again (or Reconnect QR in Marketing → WhatsApp Connect).';
  }
  return trimmed.length > 260 ? `${trimmed.slice(0, 220)}…` : trimmed;
}

export async function resolveRecipientChatId(
  client: any,
  sanitizedDigits: string
): Promise<{ chatId: string; registered: boolean }> {
  const fallbackChatId = `${sanitizedDigits}@c.us`;
  if (!client || typeof client.getNumberId !== 'function') {
    return { chatId: fallbackChatId, registered: true };
  }

  try {
    const numberId = await withTimeout(
      Promise.resolve(client.getNumberId(sanitizedDigits)),
      6000,
      'WhatsApp recipient lookup timed out'
    );
    if (numberId && typeof numberId === 'object' && numberId._serialized) {
      return { chatId: String(numberId._serialized), registered: true };
    }
    if (numberId === null) {
      return { chatId: fallbackChatId, registered: false };
    }
    return { chatId: fallbackChatId, registered: true };
  } catch (err) {
    if (isTransientPuppeteerFrameError(err)) {
      throw err;
    }
    return { chatId: fallbackChatId, registered: true };
  }
}

const DEFAULT_ACCOUNT_META: PersistedWaAccountMeta = {
  id: 'default',
  label: 'Primary Business',
  clientId: 'bgs-billing-session',
};

export function detectChromiumExecutablePath(): string | undefined {
  const envPath = process.env.CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH;
  const homeDir = process.env.HOME || process.env.USERPROFILE || '';

  const winCandidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')
            : undefined,
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
        ]
      : [];

  const macCandidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
          '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          homeDir ? path.join(homeDir, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome') : undefined,
        ]
      : [];

  const linuxCandidates =
    process.platform === 'linux'
      ? [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/snap/bin/chromium',
          '/usr/bin/microsoft-edge',
          '/usr/bin/brave-browser',
        ]
      : [];

  const candidates = [envPath, ...winCandidates, ...macCandidates, ...linuxCandidates].filter(
    (p): p is string => Boolean(p)
  );

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore unreachable candidate paths
    }
  }

  // Fallback to Puppeteer's bundled/cached Chromium if available
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const puppeteer = require('puppeteer');
    const bundled = typeof puppeteer?.executablePath === 'function' ? puppeteer.executablePath() : '';
    if (bundled && fs.existsSync(bundled)) {
      return bundled;
    }
  } catch {
    // Ignore if bundled Chromium is not downloaded
  }

  return undefined;
}

function getModernDesktopUserAgent(): string {
  if (process.platform === 'darwin') {
    return 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  }
  if (process.platform === 'linux') {
    return 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
  }
  return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
}

export function randomHumanDelayMs(minMs = 3000, maxMs = 7000): number {
  const safeMin = Math.max(500, Number(minMs) || 3000);
  const safeMax = Math.max(safeMin, Number(maxMs) || 7000);
  return Math.floor(Math.random() * (safeMax - safeMin + 1)) + safeMin;
}

function stripBase64Prefix(raw: string): string {
  const idx = raw.indexOf('base64,');
  return idx >= 0 ? raw.slice(idx + 7) : raw;
}

function getSessionStorageDir(): string {
  try {
    return path.join(app.getPath('userData'), 'whatsapp-session');
  } catch {
    return path.join(process.cwd(), '.wwebjs_auth');
  }
}

/**
 * Pure priority/failover slot resolver (exported for unit verification):
 * - Always prefers the Primary connected slot first.
 * - If Multi-Account Failover is enabled, returns remaining connected slots as backups.
 * - If Multi-Account is OFF, strictly restricts to the Primary slot only.
 */
export function resolveDispatchSlotsPriority<
  T extends { id: string; isPrimary?: boolean; status: string }
>(slots: T[], primaryAccountId: string, multiAccountEnabled: boolean): T[] {
  const connected = slots.filter((s) => s.status === 'CONNECTED');
  const primary = connected.find((s) => s.id === primaryAccountId || s.isPrimary);
  if (!multiAccountEnabled) {
    return primary ? [primary] : [];
  }
  const rest = connected.filter((s) => s.id !== primary?.id);
  return primary ? [primary, ...rest] : rest;
}

class WhatsAppServiceImpl {
  private slots = new Map<string, SlotRuntime>();
  private activeJob: {
    jobId: string;
    campaignId: number;
    paused: boolean;
    cancelled: boolean;
  } | null = null;

  constructor() {
    this.ensureSlotRuntime(DEFAULT_ACCOUNT_META);
  }

  private getBrowserDetected(): string | null {
    return detectChromiumExecutablePath() || null;
  }

  private isMultiAccountEnabled(): boolean {
    try {
      return new SettingsRepository().get('wa_multi_account_enabled', '0') === '1';
    } catch {
      return false;
    }
  }

  private getPrimaryAccountId(): string {
    try {
      const saved = new SettingsRepository().get('wa_primary_account_id', 'default');
      return saved && this.slots.has(saved) ? saved : 'default';
    } catch {
      return 'default';
    }
  }

  private loadPersistedAccounts(): PersistedWaAccountMeta[] {
    try {
      const raw = new SettingsRepository().get('wa_accounts_meta_json', '');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed
            .filter((x: any) => x && typeof x.id === 'string' && typeof x.clientId === 'string')
            .map((x: any) => ({
              id: String(x.id),
              label: String(x.label || x.id),
              clientId: String(x.clientId),
            }));
          if (!valid.some((x) => x.id === 'default')) {
            valid.unshift(DEFAULT_ACCOUNT_META);
          }
          return valid;
        }
      }
    } catch {
      // fallback to default slot
    }
    return [DEFAULT_ACCOUNT_META];
  }

  private savePersistedAccounts(list: PersistedWaAccountMeta[]): void {
    try {
      new SettingsRepository().set('wa_accounts_meta_json', JSON.stringify(list));
    } catch {
      // ignore if DB not active yet
    }
  }

  private syncSlotsWithSettings(): void {
    const metaList = this.loadPersistedAccounts();
    for (const meta of metaList) {
      const slot = this.ensureSlotRuntime(meta);
      slot.label = meta.label;
      slot.clientId = meta.clientId;
    }
  }

  private ensureSlotRuntime(meta: PersistedWaAccountMeta): SlotRuntime {
    let slot = this.slots.get(meta.id);
    if (!slot) {
      slot = {
        id: meta.id,
        label: meta.label,
        clientId: meta.clientId,
        client: null,
        initPromise: null,
        recoveryPromise: null,
        dispatchQueue: Promise.resolve(),
        status: 'DISCONNECTED',
        phoneNumber: '',
        pushName: '',
        qrDataUrl: null,
        lastError: null,
        connectedAt: null,
        profilePicUrl: null,
        battery: null,
        platform: null,
      };
      this.slots.set(meta.id, slot);
    }
    return slot;
  }

  public getAccounts(): WhatsAppAccountSlotSummary[] {
    this.syncSlotsWithSettings();
    const primaryId = this.getPrimaryAccountId();
    const list: WhatsAppAccountSlotSummary[] = [];
    for (const slot of this.slots.values()) {
      list.push({
        id: slot.id,
        label: slot.label,
        clientId: slot.clientId,
        isPrimary: slot.id === primaryId,
        status: slot.status,
        phoneNumber: slot.phoneNumber,
        pushName: slot.pushName,
        qrDataUrl: slot.qrDataUrl,
        lastError: slot.lastError,
        connectedAt: slot.connectedAt,
        profilePicUrl: slot.profilePicUrl,
        battery: slot.battery,
        platform: slot.platform,
      });
    }
    return list;
  }

  private getDisplaySlot(): SlotRuntime {
    this.syncSlotsWithSettings();
    const primaryId = this.getPrimaryAccountId();
    const primary = this.slots.get(primaryId);
    if (primary && primary.status === 'CONNECTED') return primary;
    for (const s of this.slots.values()) {
      if (s.status === 'CONNECTED') return s;
    }
    if (primary && (primary.status === 'QR_READY' || primary.status === 'CONNECTING' || primary.status === 'AUTHENTICATED')) {
      return primary;
    }
    for (const s of this.slots.values()) {
      if (s.status === 'QR_READY' || s.status === 'CONNECTING' || s.status === 'AUTHENTICATED') return s;
    }
    return primary || this.slots.get('default')!;
  }

  public getStatus(): WhatsAppSessionState {
    const accounts = this.getAccounts();
    const primaryId = this.getPrimaryAccountId();
    const multiEnabled = this.isMultiAccountEnabled();
    const display = this.getDisplaySlot();
    const connectedCount = accounts.filter((a) => a.status === 'CONNECTED').length;

    return {
      status: display.status,
      phoneNumber: display.phoneNumber,
      pushName: display.pushName,
      qrDataUrl: display.qrDataUrl,
      lastError: display.lastError,
      browserDetected: this.getBrowserDetected(),
      connectedAt: display.connectedAt,
      profilePicUrl: display.profilePicUrl,
      battery: display.battery,
      platform: display.platform,
      listeningForOrders: this.getAutomationSettings().autoListenStoreOrders,
      activeAccountId: display.id,
      primaryAccountId: primaryId,
      multiAccountEnabled: multiEnabled,
      connectedAccountsCount: connectedCount,
      accounts,
    };
  }

  private emitSendProgress(evt: {
    percent: number;
    stage: string;
    status: 'sending' | 'sent' | 'error';
    error?: string;
  }): void {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('whatsapp:send-progress', evt);
      }
    });
  }

  private emitState(): void {
    const snapshot = this.getStatus();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('whatsapp:status-changed', snapshot);
      }
    }
  }

  private emitBulkProgress(progress: WhatsAppBulkProgressEvent): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('whatsapp:bulk-progress', progress);
      }
    }
  }

  private emitStoreOrderReceived(order: OnlineStoreOrder): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('whatsapp:store-order-received', order);
      }
    }
  }

  public getAutomationSettings(): WhatsAppAutomationSettings {
    try {
      const settingsRepo = new SettingsRepository();
      const minDelayMs = Number(settingsRepo.get('wa_min_delay_ms', '3500')) || 3500;
      const maxDelayMs = Math.max(
        minDelayMs,
        Number(settingsRepo.get('wa_max_delay_ms', '7500')) || 7500
      );
      return {
        minDelayMs,
        maxDelayMs,
        defaultSignature: settingsRepo.get('wa_default_signature', ''),
        autoAttachUpiQr: settingsRepo.get('wa_auto_attach_upi_qr', '1') !== '0',
        autoListenStoreOrders: settingsRepo.get('wa_auto_listen_store_orders', '1') !== '0',
      };
    } catch {
      return {
        minDelayMs: 3500,
        maxDelayMs: 7500,
        defaultSignature: '',
        autoAttachUpiQr: true,
        autoListenStoreOrders: true,
      };
    }
  }

  public saveAutomationSettings(
    partial: Partial<WhatsAppAutomationSettings>
  ): WhatsAppAutomationSettings {
    const current = this.getAutomationSettings();
    const next: WhatsAppAutomationSettings = {
      ...current,
      ...partial,
      minDelayMs: Math.max(500, Number(partial.minDelayMs ?? current.minDelayMs) || 3500),
      maxDelayMs: Math.max(
        Math.max(500, Number(partial.minDelayMs ?? current.minDelayMs) || 3500),
        Number(partial.maxDelayMs ?? current.maxDelayMs) || 7500
      ),
    };

    try {
      const settingsRepo = new SettingsRepository();
      settingsRepo.setMany({
        wa_min_delay_ms: String(next.minDelayMs),
        wa_max_delay_ms: String(next.maxDelayMs),
        wa_default_signature: String(next.defaultSignature || ''),
        wa_auto_attach_upi_qr: next.autoAttachUpiQr ? '1' : '0',
        wa_auto_listen_store_orders: next.autoListenStoreOrders ? '1' : '0',
      });
      const display = this.getDisplaySlot();
      new MarketingRepository().recordSessionLog({
        eventType: 'SETTINGS_SAVED',
        status: 'SUCCESS',
        phoneNumber: display.phoneNumber,
        pushName: display.pushName,
        details: `Delay ${next.minDelayMs}-${next.maxDelayMs}ms | Order Listener: ${next.autoListenStoreOrders ? 'ON' : 'OFF'}`,
      });
    } catch {
      // Ignore if DB not initialized
    }

    this.emitState();
    return next;
  }

  private safeRecordSessionLog(input: {
    eventType: string;
    status?: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO';
    phoneNumber?: string;
    pushName?: string;
    details?: string;
  }): void {
    try {
      new MarketingRepository().recordSessionLog(input);
    } catch {
      // Ignore if DB not active yet
    }
  }

  public async addAccountSlot(label: string): Promise<{
    success: boolean;
    account?: WhatsAppAccountSlotSummary;
    error?: string;
  }> {
    this.syncSlotsWithSettings();
    const cleanLabel = String(label || '').trim() || `WhatsApp #${this.slots.size + 1}`;
    if (this.slots.size >= 4) {
      return { success: false, error: 'Maximum 4 linked WhatsApp slots supported simultaneously.' };
    }
    const idx = this.slots.size + 1;
    const id = `account_${Date.now().toString().slice(-4)}_${idx}`;
    const clientId = `bgs-wa-${id}`;
    const current = this.loadPersistedAccounts();
    const nextMeta = [...current, { id, label: cleanLabel, clientId }];
    this.savePersistedAccounts(nextMeta);
    this.ensureSlotRuntime({ id, label: cleanLabel, clientId });
    try {
      new SettingsRepository().set('wa_multi_account_enabled', '1');
    } catch {
      // ignore
    }
    this.emitState();
    return {
      success: true,
      account: this.getAccounts().find((a) => a.id === id),
    };
  }

  public async setPrimaryAccount(accountId: string): Promise<WhatsAppSessionState> {
    this.syncSlotsWithSettings();
    if (!this.slots.has(accountId)) {
      throw new Error(`WhatsApp account slot '${accountId}' not found.`);
    }
    try {
      new SettingsRepository().set('wa_primary_account_id', accountId);
    } catch {
      // ignore
    }
    const slot = this.slots.get(accountId)!;
    this.safeRecordSessionLog({
      eventType: 'PRIMARY_SWITCH',
      status: 'INFO',
      phoneNumber: slot.phoneNumber,
      pushName: slot.pushName,
      details: `Set "${slot.label}" (${accountId}) as ★ Primary WhatsApp number.`,
    });
    this.emitState();
    return this.getStatus();
  }

  public async removeAccountSlot(accountId: string): Promise<WhatsAppSessionState> {
    if (accountId === 'default') {
      throw new Error('Cannot delete the default WhatsApp slot; use Disconnect instead.');
    }
    await this.logout(accountId);
    const remaining = this.loadPersistedAccounts().filter((m) => m.id !== accountId);
    this.savePersistedAccounts(remaining);
    this.slots.delete(accountId);
    if (this.getPrimaryAccountId() === accountId) {
      try {
        new SettingsRepository().set('wa_primary_account_id', 'default');
      } catch {
        // ignore
      }
    }
    this.emitState();
    return this.getStatus();
  }

  public async autoReconnectOnStartup(): Promise<void> {
    try {
      const settingsRepo = new SettingsRepository();
      if (settingsRepo.get('wa_auto_reconnect', '1') === '0') {
        return;
      }
      const sessionDir = getSessionStorageDir();
      if (!fs.existsSync(sessionDir)) return;

      this.syncSlotsWithSettings();
      const multiEnabled = this.isMultiAccountEnabled();
      const primaryId = this.getPrimaryAccountId();

      const candidates = Array.from(this.slots.values()).filter((s) =>
        multiEnabled ? true : s.id === primaryId
      );

      for (const slot of candidates) {
        const savedFolder = path.join(sessionDir, `session-${slot.clientId}`);
        if (fs.existsSync(savedFolder)) {
          this.safeRecordSessionLog({
            eventType: 'AUTO_RECONNECT_BOOT',
            status: 'INFO',
            details: `Found saved session for "${slot.label}". Auto-reconnecting in background...`,
          });
          void this.initSession(slot.id).catch((err) => {
            console.warn(`[WhatsApp] Auto-reconnect skipped for ${slot.id}:`, err);
          });
        }
      }
    } catch (err) {
      console.warn('[WhatsApp] autoReconnectOnStartup warning:', err);
    }
  }

  public async initSession(accountId?: string, force = false): Promise<WhatsAppSessionState> {
    this.syncSlotsWithSettings();
    const targetId = accountId && this.slots.has(accountId) ? accountId : this.getPrimaryAccountId();
    const slot = this.slots.get(targetId) || this.ensureSlotRuntime(DEFAULT_ACCOUNT_META);

    if (!force && slot.status === 'CONNECTED' && slot.client) {
      return this.getStatus();
    }
    if (slot.initPromise) {
      return slot.initPromise;
    }
    if (slot.client) {
      try {
        await slot.client.destroy();
      } catch {
        // ignore stale handle when regenerating session
      }
      slot.client = null;
    }

    slot.initPromise = this._startClientInternal(slot, 0).finally(() => {
      slot.initPromise = null;
    });
    return slot.initPromise;
  }

  private async _startClientInternal(slot: SlotRuntime, attempt = 0): Promise<WhatsAppSessionState> {
    const browserPath = detectChromiumExecutablePath();
    slot.status = 'CONNECTING';
    slot.qrDataUrl = null;
    slot.lastError = null;
    this.emitState();

    if (!browserPath) {
      slot.status = 'ERROR';
      slot.lastError =
        'Chrome or Microsoft Edge browser binary not found on this PC. Install Edge/Chrome to enable QR linking.';
      this.emitState();
      return this.getStatus();
    }

    if (slot.client) {
      try {
        await slot.client.destroy();
      } catch {
        // Ignore stale client cleanup failure
      }
      slot.client = null;
    }

    const sessionDir = getSessionStorageDir();
    const webCacheDir = path.join(sessionDir, '.wwebjs_cache');
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.mkdirSync(webCacheDir, { recursive: true });
    const slotSessionFolder = path.join(sessionDir, `session-${slot.clientId}`);
    await releaseStaleBrowserLockForSessionDir(slotSessionFolder);

    const client = new Client({
      authStrategy: new LocalAuth({
        clientId: slot.clientId,
        dataPath: sessionDir,
      }),
      userAgent: getModernDesktopUserAgent(),
      authTimeoutMs: 60000,
      qrMaxRetries: 5,
      takeoverOnConflict: true,
      takeoverTimeoutMs: 10000,
      webVersionCache: {
        type: 'local',
        path: webCacheDir,
      },
      puppeteer: {
        executablePath: browserPath,
        headless: true,
        defaultViewport: null,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-extensions',
          '--disable-background-timer-throttling',
          '--disable-backgrounding-occluded-windows',
          '--disable-renderer-backgrounding',
          '--disable-blink-features=AutomationControlled',
          '--window-size=1280,800',
        ],
      },
    });

    let startupWatchdog: NodeJS.Timeout | null = setTimeout(() => {
      if (slot.client === client && slot.status === 'CONNECTING') {
        slot.status = 'ERROR';
        slot.lastError =
          'WhatsApp Web startup timed out after 65s. Check internet access and click "Reset Stuck Session" to retry.';
        this.safeRecordSessionLog({
          eventType: 'INIT_TIMEOUT',
          status: 'ERROR',
          details: `[${slot.label}] ${slot.lastError}`,
        });
        this.emitState();
        void client.destroy().catch(() => {});
        if (slot.client === client) slot.client = null;
      }
    }, 65000);
    const clearWatchdog = () => {
      if (startupWatchdog) {
        clearTimeout(startupWatchdog);
        startupWatchdog = null;
      }
    };

    client.on('qr', async (qrString: string) => {
      clearWatchdog();
      try {
        const dataUrl = await QRCode.toDataURL(qrString, {
          width: 300,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        slot.status = 'QR_READY';
        slot.qrDataUrl = dataUrl;
        slot.lastError = null;
        this.safeRecordSessionLog({
          eventType: 'QR_READY',
          status: 'INFO',
          details: `[${slot.label}] WhatsApp multi-device pairing QR code generated.`,
        });
        this.emitState();
      } catch (err: any) {
        slot.status = 'ERROR';
        slot.lastError = `Failed to render WhatsApp QR: ${err?.message || String(err)}`;
        this.safeRecordSessionLog({
          eventType: 'QR_ERROR',
          status: 'ERROR',
          details: slot.lastError || 'QR render failed',
        });
        this.emitState();
      }
    });

    client.on('authenticated', () => {
      clearWatchdog();
      slot.status = 'AUTHENTICATED';
      slot.qrDataUrl = null;
      slot.lastError = null;
      this.emitState();
    });

    client.on('ready', async () => {
      clearWatchdog();
      const info = client.info || {};
      const phone = info?.wid?.user ? String(info.wid.user) : '';
      const push = info?.pushname ? String(info.pushname) : 'WhatsApp Business';
      const platform = info?.platform ? String(info.platform) : 'WhatsApp Web';
      let profilePicUrl: string | null = null;
      let battery: number | null = null;

      try {
        if (info?.wid?._serialized) {
          profilePicUrl = (await client.getProfilePicUrl(info.wid._serialized)) || null;
        }
      } catch {
        profilePicUrl = null;
      }

      try {
        if (typeof info?.getBatteryStatus === 'function') {
          const bat = await info.getBatteryStatus();
          if (bat && typeof bat.battery === 'number') battery = bat.battery;
        }
      } catch {
        battery = null;
      }

      slot.status = 'CONNECTED';
      slot.phoneNumber = phone;
      slot.pushName = push;
      slot.qrDataUrl = null;
      slot.lastError = null;
      slot.connectedAt = new Date().toISOString();
      slot.profilePicUrl = profilePicUrl;
      slot.battery = battery;
      slot.platform = platform;

      const handleUnexpectedTeardown = (why: string) => {
        if (slot.client !== client) return;
        console.warn(`[WhatsApp] ${why} for slot "${slot.label}" — marking disconnected.`);
        slot.client = null;
        slot.status = 'DISCONNECTED';
        slot.qrDataUrl = null;
        slot.lastError = why;
        this.emitState();
      };
      try {
        client.pupBrowser?.once?.('disconnected', () =>
          handleUnexpectedTeardown('WhatsApp background browser closed unexpectedly')
        );
        client.pupPage?.once?.('close', () =>
          handleUnexpectedTeardown('WhatsApp Web tab closed unexpectedly')
        );
      } catch {
        // Ignore if Puppeteer emitters are unavailable
      }

      this.safeRecordSessionLog({
        eventType: 'CONNECTED',
        status: 'SUCCESS',
        phoneNumber: phone,
        pushName: push,
        details: `[${slot.label}] Connected (${platform})`,
      });
      this.emitState();
    });

    client.on('auth_failure', (msg: string) => {
      clearWatchdog();
      slot.status = 'ERROR';
      slot.qrDataUrl = null;
      slot.lastError = `WhatsApp authentication failed: ${msg || 'Session rejected'}`;
      this.safeRecordSessionLog({
        eventType: 'AUTH_FAILURE',
        status: 'ERROR',
        details: `[${slot.label}] ${slot.lastError || 'Auth failed'}`,
      });
      this.emitState();
    });

    client.on('disconnected', (reason: string) => {
      clearWatchdog();
      slot.status = 'DISCONNECTED';
      slot.phoneNumber = '';
      slot.pushName = '';
      slot.qrDataUrl = null;
      slot.connectedAt = null;
      slot.profilePicUrl = null;
      slot.battery = null;
      slot.platform = null;
      slot.lastError = reason ? `Disconnected: ${reason}` : null;
      slot.client = null;
      this.safeRecordSessionLog({
        eventType: 'DISCONNECTED',
        status: 'WARNING',
        details: `[${slot.label}] ${reason ? `Disconnected: ${reason}` : 'Disconnected'}`,
      });
      this.emitState();
    });

    // Listen for incoming Online Store orders on WhatsApp
    client.on('message', async (msg: any) => {
      try {
        if (!msg || msg.fromMe) return;
        const body = String(msg.body || '');
        if (!body) return;

        const autoCfg = this.getAutomationSettings();
        if (!autoCfg.autoListenStoreOrders) return;

        const storeRepo = new OnlineStoreRepository();
        const senderRaw = String(msg.from || '').replace(/@c\.us$/i, '');
        let contactName = '';
        try {
          const contact = await msg.getContact();
          contactName = contact?.pushname || contact?.name || '';
        } catch {
          contactName = '';
        }

        const parsed = storeRepo.parseIncomingWhatsAppOrder(body, senderRaw, contactName);
        if (!parsed) return;

        const savedOrder = storeRepo.createOrImportOrder({
          orderCode: parsed.orderCode,
          customerName: parsed.customerName,
          customerPhone: parsed.customerPhone || senderRaw,
          customerAddress: parsed.customerAddress,
          customerNotes: parsed.customerNotes,
          paymentMode: parsed.paymentMode,
          items: parsed.items,
          deliveryCharge: parsed.deliveryCharge,
          source: 'WHATSAPP',
          rawMessage: body,
        });

        try {
          new MarketingRepository().createCampaignLog({
            partyName: savedOrder.customer_name,
            phoneNumber: savedOrder.customer_phone,
            messageType: 'STORE_ORDER',
            refNumber: savedOrder.order_code,
            messagePreview: `Incoming order: ${savedOrder.items.length} items — ₹${savedOrder.total_amount.toFixed(2)}`,
            status: 'SENT',
          });
        } catch {
          // ignore log failure
        }

        this.safeRecordSessionLog({
          eventType: 'ORDER_DETECTED',
          status: 'SUCCESS',
          phoneNumber: savedOrder.customer_phone,
          pushName: savedOrder.customer_name,
          details: `[${slot.label}] Auto-imported WhatsApp Store Order ${savedOrder.order_code} (₹${savedOrder.total_amount.toFixed(2)})`,
        });

        this.emitStoreOrderReceived(savedOrder);
      } catch (err) {
        console.warn('[WhatsApp] Incoming order parse warning:', err);
      }
    });

    slot.client = client;

    try {
      client.initialize().catch(async (err: any) => {
        const msg = err?.message || String(err);
        const isBrowserLock =
          /already running|userDataDir|SingletonLock|Target closed|Failed to launch/i.test(msg);
        if (isBrowserLock && attempt === 0) {
          console.warn(`[WhatsApp] Detected stale browser lock (${slot.id}); clearing lock & retrying once...`);
          try {
            await client.destroy();
          } catch {
            // ignore
          }
          if (slot.client === client) slot.client = null;
          await releaseStaleBrowserLockForSessionDir(slotSessionFolder);
          await new Promise((r) => setTimeout(r, 400));
          await this._startClientInternal(slot, 1);
          return;
        }
        clearWatchdog();
        console.error(`[WhatsApp] Client initialize error (${slot.id}):`, err);
        slot.client = null;
        slot.status = 'ERROR';
        slot.qrDataUrl = null;
        slot.lastError = msg;
        this.emitState();
      });
    } catch (err: any) {
      clearWatchdog();
      slot.client = null;
      slot.status = 'ERROR';
      slot.lastError = err?.message || String(err);
      this.emitState();
    }

    return this.getStatus();
  }

  public async shutdownAll(): Promise<void> {
    for (const slot of this.slots.values()) {
      if (slot.client) {
        try {
          await slot.client.destroy();
        } catch {
          // ignore on app shutdown
        }
        slot.client = null;
      }
    }
  }

  public async logout(accountId?: string): Promise<WhatsAppSessionState> {
    this.syncSlotsWithSettings();
    const targetId = accountId && this.slots.has(accountId) ? accountId : this.getDisplaySlot().id;
    const slot = this.slots.get(targetId);
    if (!slot) return this.getStatus();

    if (this.activeJob && !accountId) {
      this.activeJob.cancelled = true;
    }

    if (slot.client) {
      try {
        await slot.client.logout();
      } catch {
        // Continue to destroy if session already expired
      }
      try {
        await slot.client.destroy();
      } catch {
        // Ignore cleanup errors
      }
      slot.client = null;
    }

    const sessionDir = getSessionStorageDir();
    const slotSessionFolder = path.join(sessionDir, `session-${slot.clientId}`);
    try {
      if (fs.existsSync(slotSessionFolder)) {
        fs.rmSync(slotSessionFolder, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn('[WhatsApp] Session folder cleanup warning:', err);
    }

    slot.status = 'DISCONNECTED';
    slot.phoneNumber = '';
    slot.pushName = '';
    slot.qrDataUrl = null;
    slot.lastError = null;
    slot.connectedAt = null;
    slot.profilePicUrl = null;
    slot.battery = null;
    slot.platform = null;

    this.safeRecordSessionLog({
      eventType: 'LOGOUT',
      status: 'INFO',
      details: `[${slot.label}] Disconnected and cleared WhatsApp session folder.`,
    });
    this.emitState();
    return this.getStatus();
  }

  public async resetSession(accountId?: string): Promise<WhatsAppSessionState> {
    this.syncSlotsWithSettings();
    const targetId = accountId && this.slots.has(accountId) ? accountId : this.getDisplaySlot().id;
    const slot = this.slots.get(targetId);
    if (!slot) return this.getStatus();

    if (this.activeJob && !accountId) {
      this.activeJob.cancelled = true;
    }
    slot.initPromise = null;
    if (slot.client) {
      try {
        await slot.client.destroy();
      } catch {
        // Ignore cleanup failure
      }
      slot.client = null;
    }
    const sessionDir = getSessionStorageDir();
    const slotSessionFolder = path.join(sessionDir, `session-${slot.clientId}`);
    await releaseStaleBrowserLockForSessionDir(slotSessionFolder);
    try {
      if (fs.existsSync(slotSessionFolder)) {
        fs.rmSync(slotSessionFolder, { recursive: true, force: true });
      }
    } catch (err) {
      console.warn('[WhatsApp] Reset session cleanup warning:', err);
    }

    slot.status = 'DISCONNECTED';
    slot.phoneNumber = '';
    slot.pushName = '';
    slot.qrDataUrl = null;
    slot.lastError = null;
    slot.connectedAt = null;
    slot.profilePicUrl = null;
    slot.battery = null;
    slot.platform = null;

    this.safeRecordSessionLog({
      eventType: 'SESSION_RESET',
      status: 'WARNING',
      details: `[${slot.label}] Cleared stuck WhatsApp session cache; regenerating pairing QR...`,
    });
    this.emitState();
    return this.initSession(targetId);
  }

  public async sendSelfTestMessage(): Promise<{ success: boolean; error?: string }> {
    const candidates = resolveDispatchSlotsPriority(
      Array.from(this.slots.values()).map((s) => ({
        ...s,
        isPrimary: s.id === this.getPrimaryAccountId(),
      })),
      this.getPrimaryAccountId(),
      this.isMultiAccountEnabled()
    );
    const target = candidates[0];
    if (!target || !target.client || !target.phoneNumber) {
      return { success: false, error: 'Connect WhatsApp via QR scan before sending a test ping.' };
    }
    const msg = `✅ *WhatsApp Connection Test Passed!*\nConnected Device: ${target.pushName || target.label} (+${target.phoneNumber})\nTimestamp: ${new Date().toLocaleString('en-IN')}\n\nYour BGS Billing Software Marketing & Online Store dispatcher is ready.`;
    const res = await this.sendMessage({
      partyName: target.pushName || 'Self Test',
      phoneNumber: target.phoneNumber,
      message: msg,
      messageType: 'CUSTOM_BROADCAST',
      refNumber: 'SELF-TEST',
    });
    this.safeRecordSessionLog({
      eventType: 'SELF_TEST',
      status: res.success ? 'SUCCESS' : 'ERROR',
      phoneNumber: target.phoneNumber,
      pushName: target.pushName,
      details: res.success
        ? `[${target.label}] Sent self-test verification message.`
        : res.error || 'Self-test failed',
    });
    return { success: res.success, error: res.error };
  }

  private hasSavedSessionFolder(slot: SlotRuntime): boolean {
    try {
      const slotSessionFolder = path.join(getSessionStorageDir(), `session-${slot.clientId}`);
      return fs.existsSync(slotSessionFolder);
    } catch {
      return false;
    }
  }

  private enqueueSlotDispatch<T>(slot: SlotRuntime, task: () => Promise<T>): Promise<T> {
    const run = slot.dispatchQueue.then(task, task);
    slot.dispatchQueue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private async isSlotClientHealthy(slot: SlotRuntime): Promise<boolean> {
    const client = slot.client;
    if (!client || slot.status !== 'CONNECTED') return false;

    try {
      const pupPage = client.pupPage;
      if (pupPage) {
        if (typeof pupPage.isClosed === 'function' && pupPage.isClosed()) {
          return false;
        }
        const mainFrame = typeof pupPage.mainFrame === 'function' ? pupPage.mainFrame() : null;
        if (mainFrame && typeof mainFrame.isDetached === 'function' && mainFrame.isDetached()) {
          return false;
        }
        if (typeof pupPage.evaluate === 'function') {
          const alive = await withTimeout(
            pupPage.evaluate('Boolean(typeof document !== "undefined" && document.body)'),
            2500,
            'WhatsApp Web frame ping timed out'
          );
          if (!alive) return false;
        }
      }

      if (typeof client.getState === 'function') {
        const waState = await withTimeout(
          Promise.resolve(client.getState()),
          2500,
          'WhatsApp state probe timed out'
        );
        if (waState === 'UNPAIRED' || waState === 'UNPAIRED_IDLE') {
          return false;
        }
      }
      return true;
    } catch (err) {
      console.warn(`[WhatsApp] Health check failed for "${slot.label}":`, err);
      return false;
    }
  }

  private async recoverSlotSession(slot: SlotRuntime): Promise<boolean> {
    if (slot.recoveryPromise) {
      return slot.recoveryPromise;
    }

    slot.recoveryPromise = (async () => {
      if (!this.hasSavedSessionFolder(slot)) {
        return false;
      }

      const oldClient = slot.client;
      slot.client = null;
      if (oldClient) {
        try {
          await withTimeout(oldClient.destroy(), 5000, 'Destroy stale WhatsApp client timed out');
        } catch {
          // Proceed with process lock cleanup even if destroy hung
        }
      }

      const slotSessionFolder = path.join(getSessionStorageDir(), `session-${slot.clientId}`);
      await releaseStaleBrowserLockForSessionDir(slotSessionFolder);

      this.safeRecordSessionLog({
        eventType: 'SESSION_RECOVERING',
        status: 'WARNING',
        phoneNumber: slot.phoneNumber,
        pushName: slot.pushName,
        details: `[${slot.label}] Detected detached WhatsApp Web frame; auto-reconnecting saved session...`,
      });

      slot.initPromise = null;
      void this.initSession(slot.id, true);

      const deadline = Date.now() + WHATSAPP_RECOVERY_TIMEOUT_MS;
      while (Date.now() < deadline) {
        if (slot.status === 'CONNECTED' && slot.client) {
          this.safeRecordSessionLog({
            eventType: 'SESSION_RECOVERED',
            status: 'SUCCESS',
            phoneNumber: slot.phoneNumber,
            pushName: slot.pushName,
            details: `[${slot.label}] Auto-recovered WhatsApp Web session cleanly.`,
          });
          return true;
        }
        if (slot.status === 'QR_READY') {
          slot.lastError =
            'WhatsApp pairing expired or was logged out on phone. Scan QR code in Marketing → WhatsApp Connect.';
          return false;
        }
        if (slot.initPromise === null && (slot.status === 'ERROR' || slot.status === 'DISCONNECTED')) {
          return false;
        }
        await new Promise((r) => setTimeout(r, 350));
      }

      return false;
    })().finally(() => {
      slot.recoveryPromise = null;
    });

    return slot.recoveryPromise;
  }

  private buildMessageMedia(media?: WhatsAppMediaPayload | null): any | null {
    if (!media || !media.base64Data) return null;
    const cleanBase64 = stripBase64Prefix(String(media.base64Data)).replace(/\s+/g, '');
    if (!cleanBase64) {
      throw new Error('Attachment payload is empty and cannot be sent on WhatsApp.');
    }
    const approxBytes = Buffer.byteLength(cleanBase64, 'base64');
    if (approxBytes === 0) {
      throw new Error('Attachment binary payload is empty.');
    }
    if (approxBytes > MAX_WHATSAPP_MEDIA_BYTES) {
      throw new Error('Attachment exceeds WhatsApp 64 MB document limit.');
    }
    return new MessageMedia(
      media.mimeType || 'application/octet-stream',
      cleanBase64,
      media.filename || 'attachment'
    );
  }

  private async sendOnSlotWithRetry(
    slot: SlotRuntime,
    sanitizedDigits: string,
    req: WhatsAppSendSingleRequest
  ): Promise<void> {
    await this.enqueueSlotDispatch(slot, async () => {
      const mediaObj = this.buildMessageMedia(req.media);
      const captionOrText = req.message || '';
      if (!mediaObj && !captionOrText.trim()) {
        throw new Error('Cannot send an empty WhatsApp message.');
      }

      const executeAttempt = async (): Promise<void> => {
        const client = slot.client;
        if (!client || slot.status !== 'CONNECTED') {
          throw new Error(slot.lastError || 'WhatsApp Web session is not connected.');
        }

        this.emitSendProgress({
          percent: 35,
          stage: mediaObj ? 'Preparing PDF / media attachment...' : 'Verifying WhatsApp recipient...',
          status: 'sending',
        });

        const { chatId, registered } = await resolveRecipientChatId(client, sanitizedDigits);
        if (!registered) {
          this.emitSendProgress({
            percent: 100,
            stage: 'Recipient not on WhatsApp',
            status: 'error',
            error: `Phone number +${sanitizedDigits} is not registered on WhatsApp.`,
          });
          throw new Error(`Phone number +${sanitizedDigits} is not registered on WhatsApp.`);
        }

        this.emitSendProgress({
          percent: 60,
          stage: 'Connected — queuing message...',
          status: 'sending',
        });

        if (mediaObj) {
          const isDoc =
            req.media?.mimeType === 'application/pdf' ||
            !String(req.media?.mimeType || '').startsWith('image/');
          this.emitSendProgress({
            percent: 85,
            stage: 'Uploading media & sending via WhatsApp...',
            status: 'sending',
          });
          await withTimeout(
            Promise.resolve(
              client.sendMessage(chatId, mediaObj, {
                caption: captionOrText,
                sendMediaAsDocument: isDoc,
                sendSeen: false,
              })
            ),
            WHATSAPP_SEND_TIMEOUT_MS,
            'WhatsApp attachment dispatch timed out'
          );
        } else {
          this.emitSendProgress({
            percent: 85,
            stage: 'Sending message via WhatsApp...',
            status: 'sending',
          });
          await withTimeout(
            Promise.resolve(
              client.sendMessage(chatId, captionOrText, {
                sendSeen: false,
              })
            ),
            WHATSAPP_SEND_TIMEOUT_MS,
            'WhatsApp message dispatch timed out'
          );
        }

        this.emitSendProgress({
          percent: 100,
          stage: 'Sent successfully!',
          status: 'sent',
        });
      };

      // Pre-flight Puppeteer frame check avoids hitting detached Frame errors on stale sessions
      const healthy = await this.isSlotClientHealthy(slot);
      if (!healthy) {
        const recovered = await this.recoverSlotSession(slot);
        if (!recovered) {
          throw new Error(
            slot.lastError ||
              'WhatsApp Web session disconnected. Please reconnect in Marketing → WhatsApp Connect.'
          );
        }
      }

      try {
        await executeAttempt();
      } catch (err) {
        if (isTransientPuppeteerFrameError(err)) {
          console.warn(`[WhatsApp] Transient frame error on "${slot.label}"; recovering and retrying once...`);
          const recovered = await this.recoverSlotSession(slot);
          if (recovered) {
            await executeAttempt();
            return;
          }
        }
        throw err;
      }
    });
  }

  public async sendTextMessage(phoneNumber: string, text: string): Promise<{
    success: boolean;
    error?: string;
    sanitizedPhone?: string;
  }> {
    return this.sendMessage({
      phoneNumber,
      message: text,
      partyName: 'Store Customer',
      messageType: 'STORE_CONFIRMATION',
    });
  }

  public async sendMessage(req: WhatsAppSendSingleRequest): Promise<{
    success: boolean;
    logId?: number;
    error?: string;
    sanitizedPhone?: string;
    accountUsed?: string;
    failoverUsed?: boolean;
  }> {
    this.syncSlotsWithSettings();
    const repo = new MarketingRepository();
    const sanitized = sanitizePhoneForWhatsApp(req.phoneNumber);
    const chatId = buildWhatsAppChatId(req.phoneNumber);

    this.emitSendProgress({ percent: 10, stage: 'Preparing message & recipient...', status: 'sending' });

    if (!sanitized || !chatId) {
      this.emitSendProgress({
        percent: 100,
        stage: 'Invalid phone number',
        status: 'error',
        error: 'Invalid phone number for WhatsApp.',
      });
      const logId = repo.createCampaignLog({
        campaignId: req.campaignId ?? null,
        partyId: req.partyId ?? null,
        partyName: req.partyName,
        phoneNumber: req.phoneNumber,
        messageType: req.messageType || 'PROMO_POSTER',
        refNumber: req.refNumber,
        attachmentName: req.media?.filename || '',
        messagePreview: req.message,
        status: 'FAILED',
        errorMessage: 'Invalid phone number (must have 10–15 digits)',
      });
      return { success: false, logId, error: 'Invalid phone number for WhatsApp.' };
    }

    const primaryId = this.getPrimaryAccountId();
    const multiEnabled = this.isMultiAccountEnabled();
    let candidateSlots = resolveDispatchSlotsPriority(
      Array.from(this.slots.values())
        .filter((s) => Boolean(s.client))
        .map((s) => ({ ...s, isPrimary: s.id === primaryId })),
      primaryId,
      multiEnabled
    );

    // If background Puppeteer died while a saved LocalAuth pairing still exists, recover transparently before failing
    if (candidateSlots.length === 0) {
      const recoverableSlots = Array.from(this.slots.values()).filter(
        (s) =>
          (multiEnabled || s.id === primaryId) &&
          s.status !== 'QR_READY' &&
          this.hasSavedSessionFolder(s)
      );
      for (const s of recoverableSlots) {
        const ok = await this.recoverSlotSession(s);
        if (ok) break;
      }
      candidateSlots = resolveDispatchSlotsPriority(
        Array.from(this.slots.values())
          .filter((s) => Boolean(s.client))
          .map((s) => ({ ...s, isPrimary: s.id === primaryId })),
        primaryId,
        multiEnabled
      );
    }

    if (candidateSlots.length === 0) {
      const logId = repo.createCampaignLog({
        campaignId: req.campaignId ?? null,
        partyId: req.partyId ?? null,
        partyName: req.partyName,
        phoneNumber: sanitized,
        messageType: req.messageType || 'PROMO_POSTER',
        refNumber: req.refNumber,
        attachmentName: req.media?.filename || '',
        messagePreview: req.message,
        status: 'FAILED',
        errorMessage: 'WhatsApp Web session is not linked',
      });
      return {
        success: false,
        logId,
        sanitizedPhone: sanitized,
        error: 'WhatsApp Web is not connected. Scan QR code in WhatsApp Connect or use wa.me fallback.',
      };
    }

    let lastErr = '';
    for (let idx = 0; idx < candidateSlots.length; idx++) {
      const slot = candidateSlots[idx];
      const isFailover = slot.id !== primaryId && multiEnabled;
      try {
        await this.sendOnSlotWithRetry(slot, sanitized, req);

        if (isFailover) {
          this.safeRecordSessionLog({
            eventType: 'FAILOVER_DISPATCH',
            status: 'WARNING',
            phoneNumber: slot.phoneNumber,
            pushName: slot.pushName,
            details: `Primary unavailable/failed; auto-failed over to "${slot.label}" (+${slot.phoneNumber}) for ${req.partyName}`,
          });
        }

        const logId = repo.createCampaignLog({
          campaignId: req.campaignId ?? null,
          partyId: req.partyId ?? null,
          partyName: req.partyName,
          phoneNumber: sanitized,
          messageType: req.messageType || 'PROMO_POSTER',
          refNumber: req.refNumber,
          attachmentName: req.media?.filename || '',
          messagePreview: req.message,
          status: 'SENT',
        });

        try {
          ActivityLoggerService.log({
            actionType: 'EXPORT',
            moduleName: 'WhatsApp',
            description: `Sent WhatsApp${isFailover ? ` [Failover: ${slot.label}]` : ''} ${
              req.media?.filename ? `with ${req.media.filename}` : 'message'
            } to ${req.partyName} (+${sanitized})${req.refNumber ? ` [${req.refNumber}]` : ''}`,
            entityType: 'whatsapp',
            entityId: logId,
          });
        } catch {
          // Ignore audit failure
        }

        return {
          success: true,
          logId,
          sanitizedPhone: sanitized,
          accountUsed: slot.id,
          failoverUsed: isFailover,
        };
      } catch (err: any) {
        lastErr = formatWhatsAppDispatchError(err);
        if (/not registered on WhatsApp/i.test(lastErr)) {
          break;
        }
      }
    }

    const logId = repo.createCampaignLog({
      campaignId: req.campaignId ?? null,
      partyId: req.partyId ?? null,
      partyName: req.partyName,
      phoneNumber: sanitized,
      messageType: req.messageType || 'PROMO_POSTER',
      refNumber: req.refNumber,
      attachmentName: req.media?.filename || '',
      messagePreview: req.message,
      status: 'FAILED',
      errorMessage: lastErr,
    });
    return { success: false, logId, sanitizedPhone: sanitized, error: lastErr };
  }

  public async renderHtmlPdfBase64(params: {
    htmlContent: string;
    fileName: string;
    paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch';
    isThermal?: boolean;
  }): Promise<{
    success: boolean;
    base64Data?: string;
    mimeType: 'application/pdf';
    filename: string;
    sizeBytes?: number;
    error?: string;
  }> {
    const safeName = (params.fileName || 'Document').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Document';
    if (!params.htmlContent || !params.htmlContent.trim()) {
      return {
        success: false,
        mimeType: 'application/pdf',
        filename: `${safeName}.pdf`,
        error: 'Document HTML layout is empty and cannot be converted to PDF.',
      };
    }

    const tempDir = path.join(app.getPath('temp'), 'bgs-wa-pdfs');
    fs.mkdirSync(tempDir, { recursive: true });
    const outPath = path.join(tempDir, `${safeName}-${Date.now()}.pdf`);

    try {
      const pdfRes = await PrintService.exportPdf(params.htmlContent, {
        outputPath: outPath,
        paperSize: params.paperSize || 'A4',
        isThermal: Boolean(params.isThermal),
      });

      if (!pdfRes.success || !pdfRes.filePath || !fs.existsSync(pdfRes.filePath)) {
        return {
          success: false,
          mimeType: 'application/pdf',
          filename: `${safeName}.pdf`,
          error: formatWhatsAppDispatchError(pdfRes.error || 'Failed to render PDF attachment.'),
        };
      }

      const pdfBuffer = fs.readFileSync(pdfRes.filePath);
      if (pdfBuffer.byteLength === 0) {
        return {
          success: false,
          mimeType: 'application/pdf',
          filename: `${safeName}.pdf`,
          error: 'Generated PDF file is empty.',
        };
      }

      return {
        success: true,
        base64Data: pdfBuffer.toString('base64'),
        mimeType: 'application/pdf',
        filename: `${safeName}.pdf`,
        sizeBytes: pdfBuffer.length,
      };
    } catch (err: any) {
      return {
        success: false,
        mimeType: 'application/pdf',
        filename: `${safeName}.pdf`,
        error: formatWhatsAppDispatchError(err),
      };
    } finally {
      try {
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      } catch {
        // Ignore temp file cleanup errors
      }
    }
  }

  public async sendInvoicePdf(params: {
    htmlContent: string;
    fileName: string;
    paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch';
    isThermal?: boolean;
    partyId?: number | null;
    partyName: string;
    phoneNumber: string;
    message: string;
    refNumber: string;
    messageType?: WhatsAppSendSingleRequest['messageType'];
  }): Promise<{ success: boolean; error?: string; pdfPath?: string; failoverUsed?: boolean }> {
    const sanitized = sanitizePhoneForWhatsApp(params.phoneNumber);
    if (!sanitized) {
      return { success: false, error: 'Invalid phone number for WhatsApp (must have 10–15 digits).' };
    }
    if (!params.htmlContent || !params.htmlContent.trim()) {
      return { success: false, error: 'Invoice HTML layout is empty and cannot be rendered to PDF.' };
    }

    const tempDir = path.join(app.getPath('temp'), 'bgs-wa-pdfs');
    fs.mkdirSync(tempDir, { recursive: true });
    const safeName = (params.fileName || 'Document').replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Document';
    const outPath = path.join(tempDir, `${safeName}-${Date.now()}.pdf`);

    try {
      const pdfRes = await PrintService.exportPdf(params.htmlContent, {
        outputPath: outPath,
        paperSize: params.paperSize || 'A4',
        isThermal: Boolean(params.isThermal),
      });

      if (!pdfRes.success || !pdfRes.filePath || !fs.existsSync(pdfRes.filePath)) {
        return {
          success: false,
          error: formatWhatsAppDispatchError(pdfRes.error || 'Failed to render invoice PDF'),
        };
      }

      const pdfBuffer = fs.readFileSync(pdfRes.filePath);
      if (pdfBuffer.byteLength === 0) {
        return { success: false, error: 'Rendered invoice PDF file is empty.' };
      }

      const sendRes = await this.sendMessage({
        partyId: params.partyId,
        partyName: params.partyName,
        phoneNumber: sanitized,
        message: params.message,
        messageType: params.messageType || 'INVOICE_PDF',
        refNumber: params.refNumber,
        media: {
          base64Data: pdfBuffer.toString('base64'),
          mimeType: 'application/pdf',
          filename: `${safeName}.pdf`,
        },
      });

      return {
        success: sendRes.success,
        error: sendRes.error,
        pdfPath: pdfRes.filePath,
        failoverUsed: sendRes.failoverUsed,
      };
    } catch (err: any) {
      return { success: false, error: formatWhatsAppDispatchError(err) };
    } finally {
      try {
        if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
      } catch {
        // Ignore temp file cleanup errors
      }
    }
  }

  public async startBulkCampaign(req: WhatsAppSendBulkRequest): Promise<{
    success: boolean;
    jobId?: string;
    campaignId?: number;
    error?: string;
  }> {
    this.syncSlotsWithSettings();
    const candidates = resolveDispatchSlotsPriority(
      Array.from(this.slots.values())
        .filter((s) => Boolean(s.client))
        .map((s) => ({ ...s, isPrimary: s.id === this.getPrimaryAccountId() })),
      this.getPrimaryAccountId(),
      this.isMultiAccountEnabled()
    );

    if (candidates.length === 0) {
      return {
        success: false,
        error: 'WhatsApp Web is not connected. Link a device via QR code first.',
      };
    }

    if (this.activeJob) {
      return {
        success: false,
        error: 'Another bulk WhatsApp campaign is currently running.',
      };
    }

    if (!req.recipients || req.recipients.length === 0) {
      return { success: false, error: 'Select at least one recipient.' };
    }

    const repo = new MarketingRepository();
    const campaignId = repo.createCampaign({
      title: req.campaignTitle || 'WhatsApp Bulk Broadcast',
      category: req.category || 'PROMO_POSTER',
      messageText: req.messageTemplate,
      posterConfigJson: req.posterConfigJson || '{}',
      totalRecipients: req.recipients.length,
      status: 'RUNNING',
    });

    const jobId = `wa-job-${campaignId}-${Date.now()}`;
    this.activeJob = {
      jobId,
      campaignId,
      paused: false,
      cancelled: false,
    };

    void this._runBulkQueue(jobId, campaignId, req);

    return { success: true, jobId, campaignId };
  }

  private async _runBulkQueue(
    jobId: string,
    campaignId: number,
    req: WhatsAppSendBulkRequest
  ): Promise<void> {
    const repo = new MarketingRepository();
    const total = req.recipients.length;
    let sent = 0;
    let failed = 0;
    let skipped = 0;

    try {
      for (let i = 0; i < total; i++) {
        if (!this.activeJob || this.activeJob.cancelled) {
          break;
        }

        while (this.activeJob && this.activeJob.paused && !this.activeJob.cancelled) {
          this.emitBulkProgress({
            jobId,
            campaignId,
            status: 'PAUSED',
            total,
            sent,
            failed,
            skipped,
            remaining: total - (sent + failed + skipped),
            currentPartyName: req.recipients[i]?.partyName || '',
            currentPhone: req.recipients[i]?.phoneNumber || '',
          });
          await new Promise((r) => setTimeout(r, 400));
        }

        if (!this.activeJob || this.activeJob.cancelled) {
          break;
        }

        const recipient = req.recipients[i];
        const sanitized = sanitizePhoneForWhatsApp(recipient.phoneNumber);

        if (!sanitized) {
          skipped += 1;
          repo.createCampaignLog({
            campaignId,
            partyId: recipient.partyId ?? null,
            partyName: recipient.partyName,
            phoneNumber: recipient.phoneNumber || '',
            messageType:
              req.category === 'PAYMENT_REMINDER' ? 'PAYMENT_REMINDER' : 'PROMO_POSTER',
            attachmentName: req.media?.filename || '',
            messagePreview: recipient.renderedMessage,
            status: 'SKIPPED',
            errorMessage: 'Missing or invalid phone number',
          });

          this.emitBulkProgress({
            jobId,
            campaignId,
            status: 'RUNNING',
            total,
            sent,
            failed,
            skipped,
            remaining: total - (sent + failed + skipped),
            currentPartyName: recipient.partyName,
            currentPhone: recipient.phoneNumber || '',
            lastLog: {
              partyId: recipient.partyId,
              partyName: recipient.partyName,
              phoneNumber: recipient.phoneNumber || '',
              status: 'SKIPPED',
              errorMessage: 'Invalid phone number',
            },
          });
          continue;
        }

        const effectiveMsgType =
          req.messageType ||
          (req.category === 'PAYMENT_REMINDER' ? 'PAYMENT_REMINDER' : 'PROMO_POSTER');

        const res = await this.sendMessage({
          campaignId,
          partyId: recipient.partyId ?? null,
          partyName: recipient.partyName,
          phoneNumber: sanitized,
          message: recipient.renderedMessage,
          messageType: effectiveMsgType,
          refNumber: recipient.refNumber || req.refNumber,
          media: req.media || null,
        });

        if (res.success) {
          sent += 1;
        } else {
          failed += 1;
        }

        repo.updateCampaignCounts(campaignId, {
          sentCount: sent,
          failedCount: failed,
          status: 'RUNNING',
        });

        this.emitBulkProgress({
          jobId,
          campaignId,
          status: 'RUNNING',
          total,
          sent,
          failed,
          skipped,
          remaining: total - (sent + failed + skipped),
          currentPartyName: recipient.partyName,
          currentPhone: sanitized,
          lastLog: {
            partyId: recipient.partyId,
            partyName: recipient.partyName,
            phoneNumber: sanitized,
            status: res.success ? 'SENT' : 'FAILED',
            errorMessage: res.error,
          },
        });

        if (i < total - 1 && this.activeJob && !this.activeJob.cancelled) {
          const autoCfg = this.getAutomationSettings();
          const minD = req.minDelayMs ?? autoCfg.minDelayMs;
          const maxD = req.maxDelayMs ?? autoCfg.maxDelayMs;
          const delay = randomHumanDelayMs(minD, maxD);
          await new Promise((r) => setTimeout(r, delay));
        }
      }

      const finalStatus = this.activeJob?.cancelled ? 'CANCELLED' : 'COMPLETED';
      repo.updateCampaignCounts(campaignId, {
        sentCount: sent,
        failedCount: failed,
        status: finalStatus,
      });

      this.emitBulkProgress({
        jobId,
        campaignId,
        status: finalStatus,
        total,
        sent,
        failed,
        skipped,
        remaining: Math.max(0, total - (sent + failed + skipped)),
        currentPartyName: '',
        currentPhone: '',
      });
    } catch (err: any) {
      repo.updateCampaignCounts(campaignId, {
        sentCount: sent,
        failedCount: failed,
        status: 'ERROR',
      });
      this.emitBulkProgress({
        jobId,
        campaignId,
        status: 'ERROR',
        total,
        sent,
        failed,
        skipped,
        remaining: Math.max(0, total - (sent + failed + skipped)),
        currentPartyName: '',
        currentPhone: err?.message || '',
      });
    } finally {
      this.activeJob = null;
    }
  }

  public pauseBulkJob(): boolean {
    if (!this.activeJob) return false;
    this.activeJob.paused = true;
    return true;
  }

  public resumeBulkJob(): boolean {
    if (!this.activeJob) return false;
    this.activeJob.paused = false;
    return true;
  }

  public cancelBulkJob(): boolean {
    if (!this.activeJob) return false;
    this.activeJob.cancelled = true;
    this.activeJob.paused = false;
    return true;
  }
}

export const WhatsAppService = new WhatsAppServiceImpl();

export type { MarketingCampaignLogRecord };
