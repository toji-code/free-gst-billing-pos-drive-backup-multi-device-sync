import { ipcMain } from 'electron';
import { openSafeExternalUrl } from '../utils/safe-url';
import QRCode from 'qrcode';
import {
  OnlineStoreConfig,
  OnlineStoreOrderItem,
  OnlineStoreOrderStatus,
} from '../../src/types/marketing';
import { OnlineStoreRepository } from '../db/repositories/online-store.repo';
import { DriveStoreService } from '../services/drive-store.service';
import { StoreOrderSyncService } from '../services/store-order-sync.service';
import { ActivityLoggerService } from '../services/activity-logger.service';

export function registerOnlineStoreIPC(): void {
  const repo = new OnlineStoreRepository();

  ipcMain.handle('onlineStore:getConfig', async () => {
    try {
      return { success: true, config: repo.getConfig() };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('onlineStore:saveConfig', async (_, partial: Partial<OnlineStoreConfig>) => {
    try {
      const config = repo.saveConfig(partial, true);
      return { success: true, config };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle(
    'onlineStore:listItems',
    async (_, filter?: { search?: string; onlyVisible?: boolean; category?: string }) => {
      try {
        return repo.listCatalogItems(filter);
      } catch (err) {
        console.error('[IPC] onlineStore:listItems error:', err);
        return [];
      }
    }
  );

  ipcMain.handle(
    'onlineStore:updateItemConfig',
    async (
      _,
      input: {
        itemId: number;
        isVisible?: boolean;
        isFeatured?: boolean;
        storePriceOverride?: number | null;
        storeDescription?: string;
        badgeText?: string;
        tileColor?: string;
        sortOrder?: number;
      }
    ) => {
      try {
        const item = repo.updateItemConfig(input);
        return { success: true, item };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'onlineStore:bulkVisibility',
    async (_, payload: { itemIds: number[]; isVisible: boolean }) => {
      try {
        const updated = repo.bulkUpdateVisibility(payload.itemIds, payload.isVisible);
        return { success: true, updated };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'onlineStore:bulkUpdateItems',
    async (
      _,
      payload: {
        itemIds: number[];
        isVisible?: boolean;
        isFeatured?: boolean;
        discountPct?: number;
        clearPriceOverride?: boolean;
      }
    ) => {
      try {
        const updated = repo.bulkUpdateItems(payload.itemIds, payload);
        return { success: true, updated };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle('onlineStore:publishToDrive', async () => {
    return DriveStoreService.publishCatalogToDrive();
  });

  ipcMain.handle('onlineStore:getShareUrls', async () => {
    try {
      await DriveStoreService.ensureLocalPreviewServer();
      const urls = DriveStoreService.buildShareUrls();
      const qrTarget = urls.hostedUrl || urls.compactLinkUrl;
      const qrDataUrl = qrTarget
        ? await QRCode.toDataURL(qrTarget, {
            width: 320,
            margin: 1,
            color: { dark: '#0f172a', light: '#ffffff' },
          })
        : '';
      return { success: true, ...urls, qrDataUrl };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('onlineStore:openPreviewBrowser', async () => {
    try {
      const srv = await DriveStoreService.ensureLocalPreviewServer();
      if (!srv.success || !srv.url) {
        return { success: false, error: srv.error || 'Could not start preview server.' };
      }
      const previewFullUrl = `${srv.url}?local=1`;
      await openSafeExternalUrl(previewFullUrl);
      return { success: true, url: previewFullUrl };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('onlineStore:openPublicBrowser', async () => {
    try {
      const urls = DriveStoreService.buildShareUrls();
      const target = urls.hostedUrl || urls.compactLinkUrl;
      await openSafeExternalUrl(target);
      return { success: true, url: target };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle(
    'onlineStore:listOrders',
    async (_, filter?: { status?: string; search?: string; limit?: number }) => {
      try {
        return repo.listOrders(filter);
      } catch (err) {
        console.error('[IPC] onlineStore:listOrders error:', err);
        return [];
      }
    }
  );

  ipcMain.handle(
    'onlineStore:importOrderText',
    async (_, payload: { rawMessage: string; fallbackPhone?: string; fallbackName?: string }) => {
      try {
        const parsed = repo.parseIncomingWhatsAppOrder(
          payload.rawMessage,
          payload.fallbackPhone || '',
          payload.fallbackName || ''
        );
        if (!parsed) {
          return {
            success: false,
            error:
              'Could not recognize online order format. Ensure message includes "NEW ONLINE ORDER" and item lines like "1. Item Name × 2 = ₹200".',
          };
        }
        const order = repo.createOrImportOrder({
          ...parsed,
          source: 'WHATSAPP',
          rawMessage: payload.rawMessage,
        });
        StoreOrderSyncService.broadcastOrdersUpdated();
        return { success: true, order };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'onlineStore:createManualOrder',
    async (
      _,
      payload: {
        customerName: string;
        customerPhone: string;
        customerAddress?: string;
        customerNotes?: string;
        paymentMode?: 'COD' | 'UPI' | 'PAY_LATER';
        deliveryCharge?: number;
        items: OnlineStoreOrderItem[];
      }
    ) => {
      try {
        const order = repo.createOrImportOrder({
          ...payload,
          source: 'MANUAL',
        });
        StoreOrderSyncService.broadcastOrdersUpdated();
        return { success: true, order };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'onlineStore:updateOrderStatus',
    async (_, payload: { orderId: number; status: OnlineStoreOrderStatus; paymentReceived?: boolean; gstBillSent?: boolean }) => {
      try {
        const order = repo.updateOrderStatus(payload.orderId, payload.status, {
          paymentReceived: payload.paymentReceived,
          gstBillSent: payload.gstBillSent,
        });
        await StoreOrderSyncService.flushPendingStatusOutbox();
        const syncedToCustomer = !repo.hasPendingStatusOutbox(payload.orderId);
        StoreOrderSyncService.broadcastOrdersUpdated();
        return { success: true, order, syncedToCustomer };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'onlineStore:convertToInvoice',
    async (
      _,
      payload: { orderId: number; markPaid?: boolean; paymentTypeId?: number; invoiceDate?: string }
    ) => {
      try {
        const res = repo.convertOrderToSaleInvoice(payload.orderId, payload);
        await StoreOrderSyncService.flushPendingStatusOutbox();
        const syncedToCustomer = !repo.hasPendingStatusOutbox(payload.orderId);
        StoreOrderSyncService.broadcastOrdersUpdated();
        try {
          ActivityLoggerService.log({
            actionType: 'CREATE',
            moduleName: 'Online Store',
            description: `Converted Online Order ${res.order.order_code} to GST Sale Invoice ${res.refNumber}`,
            entityType: 'transaction',
            entityId: res.txnId,
          });
        } catch {
          // ignore audit log failure
        }
        return { success: true, ...res, syncedToCustomer };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle('onlineStore:listSyncLogs', async (_, limit?: number) => {
    try {
      return repo.listSyncLogs(limit);
    } catch (err) {
      console.error('[IPC] onlineStore:listSyncLogs error:', err);
      return [];
    }
  });

  ipcMain.handle('onlineStore:getPendingCount', async () => {
    try {
      return { success: true, count: repo.getPendingOrdersCount() };
    } catch {
      return { success: false, count: 0 };
    }
  });

  ipcMain.handle('onlineStore:syncOrdersNow', async () => {
    return StoreOrderSyncService.syncPendingWebsiteOrders(true);
  });
}
