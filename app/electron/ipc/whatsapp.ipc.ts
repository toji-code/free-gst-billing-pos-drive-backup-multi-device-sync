import { ipcMain } from 'electron';
import { openSafeExternalUrl } from '../utils/safe-url';
import {
  WhatsAppAutomationSettings,
  WhatsAppSendBulkRequest,
  WhatsAppSendSingleRequest,
} from '../../src/types/marketing';
import {
  MarketingRepository,
  sanitizePhoneForWhatsApp,
} from '../db/repositories/marketing.repo';
import { WhatsAppService } from '../services/whatsapp.service';
import { ActivityLoggerService } from '../services/activity-logger.service';

export function registerWhatsAppIPC(): void {
  const repo = new MarketingRepository();

  // WhatsApp Web Multi-Device Lifecycle (Single + Optional Multi-Account Failover)
  ipcMain.handle('whatsapp:init-session', async (_, accountId?: string) => {
    try {
      const state = await WhatsAppService.initSession(accountId);
      return { success: true, state };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err), state: WhatsAppService.getStatus() };
    }
  });

  ipcMain.handle('whatsapp:get-status', async () => {
    return WhatsAppService.getStatus();
  });

  ipcMain.handle('whatsapp:list-accounts', async () => {
    return WhatsAppService.getAccounts();
  });

  ipcMain.handle('whatsapp:add-account', async (_, label: string) => {
    return WhatsAppService.addAccountSlot(label);
  });

  ipcMain.handle('whatsapp:set-primary-account', async (_, accountId: string) => {
    try {
      const state = await WhatsAppService.setPrimaryAccount(accountId);
      return { success: true, state };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err), state: WhatsAppService.getStatus() };
    }
  });

  ipcMain.handle('whatsapp:remove-account', async (_, accountId: string) => {
    try {
      const state = await WhatsAppService.removeAccountSlot(accountId);
      return { success: true, state };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err), state: WhatsAppService.getStatus() };
    }
  });

  ipcMain.handle('whatsapp:logout', async (_, accountId?: string) => {
    try {
      const state = await WhatsAppService.logout(accountId);
      return { success: true, state };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err), state: WhatsAppService.getStatus() };
    }
  });

  const resetHandler = async (_: any, accountId?: string) => {
    try {
      const state = await WhatsAppService.resetSession(accountId);
      return { success: true, state };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err), state: WhatsAppService.getStatus() };
    }
  };
  ipcMain.handle('whatsapp:reset-session', resetHandler);
  ipcMain.handle('whatsapp:resetSession', resetHandler);

  ipcMain.handle('whatsapp:send-self-test', async () => {
    return WhatsAppService.sendSelfTestMessage();
  });

  ipcMain.handle('whatsapp:get-automation-settings', async () => {
    return WhatsAppService.getAutomationSettings();
  });

  ipcMain.handle(
    'whatsapp:save-automation-settings',
    async (_, partial: Partial<WhatsAppAutomationSettings>) => {
      try {
        const settings = WhatsAppService.saveAutomationSettings(partial);
        return { success: true, settings };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle('whatsapp:list-session-logs', async (_, filter?: any) => {
    try {
      return repo.listSessionLogs(filter);
    } catch (err) {
      console.error('[IPC] whatsapp:list-session-logs error:', err);
      return [];
    }
  });

  // Single & Bulk Dispatch
  ipcMain.handle('whatsapp:send-message', async (_, payload: WhatsAppSendSingleRequest) => {
    return WhatsAppService.sendMessage(payload);
  });

  ipcMain.handle('whatsapp:send-invoice-pdf', async (_, payload: {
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
  }) => {
    return WhatsAppService.sendInvoicePdf(payload);
  });

  ipcMain.handle('whatsapp:render-html-pdf-base64', async (_, payload: {
    htmlContent: string;
    fileName: string;
    paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch';
    isThermal?: boolean;
  }) => {
    return WhatsAppService.renderHtmlPdfBase64(payload);
  });

  ipcMain.handle('whatsapp:send-bulk', async (_, payload: WhatsAppSendBulkRequest) => {
    return WhatsAppService.startBulkCampaign(payload);
  });

  ipcMain.handle('whatsapp:bulk-pause', async () => {
    return { success: WhatsAppService.pauseBulkJob() };
  });

  ipcMain.handle('whatsapp:bulk-resume', async () => {
    return { success: WhatsAppService.resumeBulkJob() };
  });

  ipcMain.handle('whatsapp:bulk-cancel', async () => {
    return { success: WhatsAppService.cancelBulkJob() };
  });

  // Fallback wa.me dispatcher when QR isn't linked yet
  ipcMain.handle('whatsapp:open-fallback', async (_, payload: {
    phoneNumber: string;
    message: string;
    partyId?: number | null;
    partyName: string;
    messageType?: WhatsAppSendSingleRequest['messageType'];
    refNumber?: string;
  }) => {
    const sanitized = sanitizePhoneForWhatsApp(payload.phoneNumber);
    if (!sanitized) {
      return { success: false, error: 'Invalid phone number (must be 10–15 digits).' };
    }
    const url = `https://wa.me/${sanitized}?text=${encodeURIComponent(payload.message || '')}`;
    await openSafeExternalUrl(url);
    repo.createCampaignLog({
      partyId: payload.partyId ?? null,
      partyName: payload.partyName,
      phoneNumber: sanitized,
      messageType: payload.messageType || 'PROMO_POSTER',
      refNumber: payload.refNumber || '',
      messagePreview: payload.message,
      status: 'WA_FALLBACK',
    });
    try {
      ActivityLoggerService.log({
        actionType: 'EXPORT',
        moduleName: 'WhatsApp',
        description: `Opened wa.me share for ${payload.partyName} (+${sanitized})${payload.refNumber ? ` [${payload.refNumber}]` : ''}`,
        entityType: 'whatsapp',
        entityId: payload.partyId ?? null,
      });
    } catch {
      // ignore if no active DB
    }
    return { success: true, url, sanitizedPhone: sanitized };
  });

  // SQLite Marketing Campaigns, Logs, Designs & Direct Desk Data
  ipcMain.handle('marketing:listCampaigns', async (_, limit?: number) => {
    try {
      return repo.listCampaigns(limit);
    } catch (err) {
      console.error('[IPC] marketing:listCampaigns error:', err);
      return [];
    }
  });

  ipcMain.handle('marketing:listLogs', async (_, filter?: any) => {
    try {
      return repo.listCampaignLogs(filter);
    } catch (err) {
      console.error('[IPC] marketing:listLogs error:', err);
      return [];
    }
  });

  ipcMain.handle('marketing:listSavedDesigns', async () => {
    try {
      return repo.listSavedDesigns();
    } catch (err) {
      console.error('[IPC] marketing:listSavedDesigns error:', err);
      return [];
    }
  });

  ipcMain.handle('marketing:saveDesign', async (_, payload: {
    name: string;
    category: string;
    designJson: string;
    thumbnailDataUrl?: string;
  }) => {
    try {
      const design = repo.saveDesign(payload);
      return { success: true, design };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('marketing:deleteSavedDesign', async (_, designId: number) => {
    try {
      return { success: repo.deleteSavedDesign(designId) };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('marketing:listInvoices', async (_, filter?: any) => {
    try {
      return repo.listDispatchableInvoices(filter);
    } catch (err) {
      console.error('[IPC] marketing:listInvoices error:', err);
      return [];
    }
  });

  ipcMain.handle('marketing:listPayments', async (_, filter?: any) => {
    try {
      return repo.listDispatchablePayments(filter);
    } catch (err) {
      console.error('[IPC] marketing:listPayments error:', err);
      return [];
    }
  });

  ipcMain.handle('marketing:recordPosterExport', async (_, payload: {
    action: string;
    attachmentName: string;
    headline?: string;
  }) => {
    try {
      const logId = repo.createCampaignLog({
        partyName: payload.action || 'Poster Studio Export',
        phoneNumber: '',
        messageType: 'POSTER_EXPORT',
        refNumber: payload.action || 'EXPORT',
        attachmentName: payload.attachmentName || 'poster.png',
        messagePreview: payload.headline || 'Exported promotional poster',
        status: 'SENT',
      });
      return { success: true, logId };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });
}
