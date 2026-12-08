import { BrowserWindow, Notification } from 'electron';
import { getDatabaseConnection } from '../db/connection';
import {
  DEFAULT_ORDER_RELAY_URL,
  OnlineStoreRepository,
} from '../db/repositories/online-store.repo';
import { OnlineStoreOrder } from '../../src/types/marketing';
import { WhatsAppService } from './whatsapp.service';

export interface WebsiteOrderSyncResult {
  success: boolean;
  importedCount: number;
  importedOrders: OnlineStoreOrder[];
  lastCheckedAt: string;
  relayStatus: 'ACTIVE' | 'OFFLINE' | 'DISABLED' | 'UNCONFIGURED';
  error?: string;
}

export class StoreOrderSyncService {
  private static pollTimer: NodeJS.Timeout | null = null;
  private static initialTimer: NodeJS.Timeout | null = null;
  private static isPolling = false;
  private static dispatchedOtpIds: Set<string> = new Set();
  private static lastResult: WebsiteOrderSyncResult = {
    success: true,
    importedCount: 0,
    importedOrders: [],
    lastCheckedAt: '',
    relayStatus: 'ACTIVE',
  };

  public static getLastSyncStatus(): WebsiteOrderSyncResult {
    return this.lastResult;
  }

  public static broadcastOrdersUpdated(): void {
    try {
      const pendingCount = new OnlineStoreRepository().getPendingOrdersCount();
      BrowserWindow.getAllWindows().forEach((w) => {
        if (!w.isDestroyed()) {
          w.webContents.send('store:orders-updated', { pendingCount });
        }
      });
    } catch {
      // ignore headless/test environments
    }
  }

  public static async flushPendingStatusOutbox(): Promise<number> {
    let flushed = 0;
    try {
      getDatabaseConnection();
      const repo = new OnlineStoreRepository();
      const cfg = repo.getConfig();
      const relayUrl = String(cfg.order_relay_url || DEFAULT_ORDER_RELAY_URL)
        .trim()
        .replace(/\/+$/, '');
      if (!relayUrl || !cfg.store_uid || !cfg.store_api_secret) return 0;

      const rows = repo.listPendingStatusOutbox();
      for (const row of rows) {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 8000);
        try {
          const fType = ['PICKUP', 'STORE_PICKUP', 'SELF_PICKUP', 'TAKEAWAY'].includes(
            String(row.fulfillment_mode || 'DELIVERY').trim().toUpperCase()
          )
            ? 'PICKUP'
            : 'DELIVERY';
          const res = await fetch(`${relayUrl}/order/status`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              storeId: cfg.store_uid,
              storeUid: cfg.store_uid,
              storeSecret: cfg.store_api_secret,
              orderId: row.order_code,
              orderNumber: row.order_code,
              status: row.status,
              fulfillmentType: fType,
              fulfillmentMode: fType,
              updatedAt: new Date().toISOString(),
              invoiceNumber: row.invoice_number || undefined,
              paymentReceived: row.payment_received === 1,
            }),
            signal: ctrl.signal,
          });
          if (res.ok) {
            repo.deleteStatusOutbox(row.outbox_id);
            flushed++;
          } else {
            const errTxt = await res.text().catch(() => '');
            repo.markStatusOutboxFailed(row.outbox_id, `HTTP ${res.status}: ${errTxt}`);
          }
        } catch (err: any) {
          repo.markStatusOutboxFailed(row.outbox_id, err?.message || String(err));
        } finally {
          clearTimeout(timeout);
        }
      }
    } catch {
      // ignore if DB unavailable
    }
    return flushed;
  }

  public static async syncPendingWebsiteOrders(force = false): Promise<WebsiteOrderSyncResult> {
    const nowIso = new Date().toISOString();
    if (this.isPolling) {
      return this.lastResult;
    }

    this.isPolling = true;
    try {
      try {
        getDatabaseConnection();
      } catch {
        this.lastResult = {
          success: false,
          importedCount: 0,
          importedOrders: [],
          lastCheckedAt: nowIso,
          relayStatus: 'UNCONFIGURED',
        };
        return this.lastResult;
      }

      const repo = new OnlineStoreRepository();
      const cfg = repo.getConfig();
      const relayUrl = String(cfg.order_relay_url || DEFAULT_ORDER_RELAY_URL)
        .trim()
        .replace(/\/+$/, '');

      if (!cfg.is_live || cfg.enable_direct_web_orders === false) {
        if (!force) {
          this.lastResult = {
            success: true,
            importedCount: 0,
            importedOrders: [],
            lastCheckedAt: nowIso,
            relayStatus: 'DISABLED',
          };
          return this.lastResult;
        }
      }

      if (!relayUrl || !cfg.store_uid || !cfg.store_api_secret) {
        this.lastResult = {
          success: false,
          importedCount: 0,
          importedOrders: [],
          lastCheckedAt: nowIso,
          relayStatus: 'UNCONFIGURED',
          error: 'Store relay identity not initialized.',
        };
        return this.lastResult;
      }

      const waState = WhatsAppService.getStatus();
      const waReady = waState.status === 'CONNECTED' || (waState.accounts || []).some((a) => a.status === 'CONNECTED');

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      let res: Response;
      try {
        res = await fetch(
          `${relayUrl}/orders?storeId=${encodeURIComponent(cfg.store_uid)}&waReady=${waReady ? 1 : 0}`,
          {
            method: 'GET',
            headers: {
              'X-Store-Secret': cfg.store_api_secret,
              Accept: 'application/json',
            },
            signal: controller.signal,
          }
        );
      } finally {
        clearTimeout(timeout);
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        this.lastResult = {
          success: false,
          importedCount: 0,
          importedOrders: [],
          lastCheckedAt: nowIso,
          relayStatus: 'OFFLINE',
          error: `Relay HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`,
        };
        return this.lastResult;
      }

      await this.flushPendingStatusOutbox();

      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        orders?: Array<{ id?: string | number; payload_json?: string; created_at?: string }>;
        cancelledIds?: Array<string | number>;
        otpQueue?: Array<{
          id?: string | number;
          phone?: string;
          recipient?: string;
          message_text?: string;
          message?: string;
          code?: string;
        }>;
      };

      const rawOrders = Array.isArray(json?.orders) ? json.orders : [];
      const cancelledIds = Array.isArray(json?.cancelledIds) ? json.cancelledIds : [];
      const otpQueue = Array.isArray(json?.otpQueue) ? json.otpQueue : [];
      let importedCount = 0;
      let cancelledCount = 0;
      let importedOrders: OnlineStoreOrder[] = [];
      let ackOrderIds: Array<string | number> = [];
      const sentOtpIds: Array<string | number> = [];

      if (cancelledIds.length > 0) {
        cancelledCount = repo.processCancelledIdsFromRelay(cancelledIds);
      }

      if (otpQueue.length > 0 && waReady) {
        for (const otp of otpQueue) {
          const otpIdRaw = otp?.id;
          const otpIdKey = otpIdRaw != null ? String(otpIdRaw) : '';
          if (!otpIdKey) continue;
          if (this.dispatchedOtpIds.has(otpIdKey)) {
            sentOtpIds.push(otpIdRaw!);
            continue;
          }
          const targetPhone = String(otp.phone || otp.recipient || '').trim();
          const messageBody =
            String(otp.message_text || otp.message || '').trim() ||
            (otp.code
              ? `Your verification code for ${cfg.store_name || 'Online Store'} is *${otp.code}*. Valid for 10 minutes.`
              : '');
          if (!targetPhone || !messageBody) {
            sentOtpIds.push(otpIdRaw!);
            continue;
          }
          try {
            const sendRes = await WhatsAppService.sendTextMessage(targetPhone, messageBody);
            if (sendRes.success) {
              this.dispatchedOtpIds.add(otpIdKey);
              if (this.dispatchedOtpIds.size > 500) {
                const first = this.dispatchedOtpIds.values().next().value;
                if (first) this.dispatchedOtpIds.delete(first);
              }
              sentOtpIds.push(otpIdRaw!);
            }
          } catch {
            // keep unacknowledged so next poll retries cleanly
          }
        }
      }

      if (rawOrders.length > 0) {
        const ingested = repo.ingestWebsiteOrders(rawOrders);
        importedCount = ingested.importedCount;
        importedOrders = ingested.importedOrders;
        ackOrderIds = ingested.ackIds;
      }

      if (ackOrderIds.length > 0 || sentOtpIds.length > 0) {
        const ackCtrl = new AbortController();
        const ackTimeout = setTimeout(() => ackCtrl.abort(), 8000);
        try {
          await fetch(`${relayUrl}/ack`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              storeId: cfg.store_uid,
              storeSecret: cfg.store_api_secret,
              ids: ackOrderIds,
              otpIds: sentOtpIds,
            }),
            signal: ackCtrl.signal,
          });
        } finally {
          clearTimeout(ackTimeout);
        }
      }

      if (importedCount > 0 || cancelledCount > 0) {
        this.broadcastOrdersUpdated();
      }
      if (importedCount > 0) {
        const payload = { importedCount, orders: importedOrders };
        try {
          BrowserWindow.getAllWindows().forEach((w) => {
            if (!w.isDestroyed()) {
              w.webContents.send('store:new-orders', payload);
            }
          });
        } catch {
          // ignore headless/test environment without BrowserWindow
        }

        try {
          if (Notification && typeof Notification.isSupported === 'function' && Notification.isSupported()) {
            const latest = importedOrders[0];
            let sym = '₹';
            try {
              const r = getDatabaseConnection()
                .prepare(`SELECT setting_value FROM kb_settings WHERE setting_key = 'app_currency_symbol'`)
                .get() as { setting_value?: string } | undefined;
              if (r?.setting_value) sym = r.setting_value;
            } catch {
              // fallback symbol
            }
            const notif = new Notification({
              title: `${importedCount} New Online Store Order${importedCount > 1 ? 's' : ''}!`,
              body: latest
                ? `${latest.order_code} from ${latest.customer_name} • ${sym}${Number(latest.total_amount || 0).toFixed(2)}`
                : 'Click Customer Orders to review and convert to a GST invoice.',
            });
            notif.on('click', () => {
              try {
                const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed());
                if (win) {
                  if (win.isMinimized()) win.restore();
                  if (!win.isVisible()) win.show();
                  win.focus();
                  win.webContents.send('store:open-online-orders', {
                    orderNumber: latest?.order_code || '',
                  });
                }
              } catch {
                // ignore focus errors
              }
            });
            notif.show();
          }
        } catch {
          // ignore notification errors on unsupported shells
        }
      }

      this.lastResult = {
        success: true,
        importedCount,
        importedOrders,
        lastCheckedAt: nowIso,
        relayStatus: 'ACTIVE',
      };
      return this.lastResult;
    } catch (err: any) {
      this.lastResult = {
        success: false,
        importedCount: 0,
        importedOrders: [],
        lastCheckedAt: nowIso,
        relayStatus: 'OFFLINE',
        error: err?.name === 'AbortError' ? 'Relay timeout (8s) — offline billing unaffected' : err?.message || 'Relay unreachable',
      };
      return this.lastResult;
    } finally {
      this.isPolling = false;
    }
  }

  public static startBackgroundPolling(): void {
    this.stopBackgroundPolling();
    this.initialTimer = setTimeout(() => {
      void this.syncPendingWebsiteOrders(false);
    }, 4000);
    this.pollTimer = setInterval(() => {
      void this.syncPendingWebsiteOrders(false);
    }, 15_000);
  }

  public static stopBackgroundPolling(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
