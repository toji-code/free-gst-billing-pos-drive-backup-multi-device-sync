import { app, ipcMain, safeStorage } from 'electron';
import path from 'path';
import { getActiveDatabasePath, getDatabaseConnection, SQLiteConnection } from '../db/connection';
import { logVoucherAudit } from '../db/audit-log';
import { redactSensitiveString } from '../services/governance-safety';
import { SalesRepository } from '../db/repositories/sales.repo';
import {
  AiChatbotConfigInput,
  ApiVaultService,
  createLocalAesCipher,
  EWayBillApiConfigInput,
  SecretCipher,
} from '../services/api-vault.service';
import { EWayBillApiService } from '../services/eway-bill-api.service';
import { ChatbotMessage, McpChatbotService } from '../services/mcp-chatbot.service';

function resolveVaultCipher(): SecretCipher {
  try {
    if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
      // On Linux without Secret Service, Electron may return 'basic_text' (plaintext wrapper).
      // Use our machine-bound AES-256-GCM + 0600 fallback instead of weak basic_text!
      const backendName =
        typeof (safeStorage as any).getSelectedStorageBackend === 'function'
          ? String((safeStorage as any).getSelectedStorageBackend() || '')
          : '';
      if (process.platform === 'linux' && backendName === 'basic_text') {
        return createLocalAesCipher();
      }
      return {
        backend: 'os_keychain',
        encryptString: (plain: string) => safeStorage.encryptString(plain).toString('base64'),
        decryptString: (cipherText: string) => safeStorage.decryptString(Buffer.from(cipherText, 'base64')),
      };
    }
  } catch {
    // Fallback to machine-bound AES-256-GCM with 0600 permissions
  }
  return createLocalAesCipher();
}

function resolveVaultPath(): string {
  let userDataDir = process.cwd();
  try {
    userDataDir = app.getPath('userData');
  } catch {
    userDataDir = path.join(process.cwd(), '.data');
  }
  return path.join(userDataDir, 'BillingApp', 'api-vault.enc.json');
}

const activeChatbotControllers = new Map<string, AbortController>();

export function abortAllChatbotRequests(): void {
  for (const [, controller] of activeChatbotControllers) {
    try {
      controller.abort();
    } catch {
      // ignore abort errors
    }
  }
  activeChatbotControllers.clear();
}

export function registerApiSettingsIPC(): void {
  const vault = new ApiVaultService({
    vaultPath: resolveVaultPath(),
    cipher: resolveVaultCipher(),
  });
  const ewbApi = new EWayBillApiService({ vault });
  const chatbot = new McpChatbotService({ vault });

  const openShortLivedReadOnlyDb = async (): Promise<SQLiteConnection> => {
    const dbPath = getActiveDatabasePath();
    if (!dbPath) {
      throw new Error('Open or import a company first to ask questions about your business data.');
    }
    const roConn = await SQLiteConnection.open(dbPath, { readonly: true });
    roConn.exec('PRAGMA query_only = ON;');
    roConn.exec('PRAGMA busy_timeout = 5000;');
    roConn.exec('PRAGMA temp_store = MEMORY;');
    return roConn;
  };

  const getEWayBillApiStatus = () => {
    const read = vault.readInternal();
    const featureEnabled = read.status === 'OK' && read.config.ewayBillApi.featureEnabled;
    return {
      featureEnabled,
      enabled: featureEnabled && read.config.ewayBillApi.enabled,
      provider: read.config.ewayBillApi.provider,
      environment: read.config.ewayBillApi.environment,
    };
  };

  ipcMain.handle('apiSettings:getConfig', async () => {
    try {
      return { success: true, config: vault.getSanitizedConfig() };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('apiSettings:saveEWayBillConfig', async (_, input: EWayBillApiConfigInput) => {
    try {
      const config = vault.saveEWayBillConfig(input || {});
      ewbApi.clearTokenCache();
      return { success: true, config };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('apiSettings:clearEWayBillSecrets', async () => {
    try {
      const config = vault.clearEWayBillSecrets();
      ewbApi.clearTokenCache();
      return { success: true, config };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('apiSettings:testEWayBillConnection', async () => {
    try {
      return await ewbApi.testConnection();
    } catch (err: any) {
      return { success: false, code: 'NETWORK_ERROR', error: err?.message || String(err) };
    }
  });

  ipcMain.handle('apiSettings:saveChatbotConfig', async (_, input: AiChatbotConfigInput) => {
    try {
      const config = vault.saveChatbotConfig(input || {});
      return { success: true, config };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('apiSettings:clearChatbotSecrets', async () => {
    try {
      const config = vault.clearChatbotSecrets();
      return { success: true, config };
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('apiSettings:testChatbotConnection', async () => {
    try {
      return await chatbot.testConnection();
    } catch (err: any) {
      return { success: false, code: 'NETWORK_ERROR', error: err?.message || String(err) };
    }
  });

  ipcMain.handle('ewayBillApi:generateLive', async (_, txnId: number) => {
    try {
      const id = Number(txnId);
      if (!Number.isFinite(id) || id <= 0) {
        return { success: false, code: 'VALIDATION_FAILED', error: 'Invalid transaction ID.' };
      }
      const conn = getDatabaseConnection();
      const salesRepo = new SalesRepository(conn);
      const invoice = salesRepo.getSalesTransactionById(id);
      if (!invoice) {
        return { success: false, code: 'VALIDATION_FAILED', error: `Invoice #${id} not found.` };
      }
      const company =
        conn.prepare('SELECT * FROM kb_firms WHERE firm_id = ? LIMIT 1').get(invoice.txn_firm_id || 1) ||
        conn.prepare('SELECT * FROM kb_firms LIMIT 1').get();
      const party = invoice.txn_name_id
        ? conn.prepare('SELECT * FROM kb_names WHERE name_id = ? LIMIT 1').get(invoice.txn_name_id)
        : null;

      const res = await ewbApi.generateLiveEWayBill({
        txnId: id,
        invoice,
        company,
        party,
        persistEwb: ({ ewayBillNo, ewayBillDate }) => {
          conn
            .prepare(
              `UPDATE kb_transactions
               SET txn_eway_bill_number = ?, txn_eway_bill_date = ?, txn_date_modified = CURRENT_TIMESTAMP
               WHERE txn_id = ?`
            )
            .run(ewayBillNo, ewayBillDate, id);
        },
      });
      if (res.success) {
        const updated = salesRepo.getSalesTransactionById(id);
        logVoucherAudit(conn, {
          entityType: 'SALE',
          entityId: id,
          refNumber: updated?.txn_ref_number_char || String(id),
          action: 'UPDATE',
          after: {
            ewb_live_generate: true,
            ewayBillNo: res.ewayBillNo,
            ewayBillDate: res.ewayBillDate,
            environment: res.environment,
          },
        });
        return { ...res, transaction: updated };
      }
      return { ...res, error: res.error ? redactSensitiveString(res.error) : res.error };
    } catch (err: any) {
      return { success: false, code: 'NETWORK_ERROR', error: redactSensitiveString(err?.message || String(err)) };
    }
  });

  ipcMain.handle(
    'ewayBillApi:cancelLive',
    async (_, txnId: number, payload: { cancelRsnCode: 1 | 2 | 3 | 4; cancelRmrk: string }) => {
      try {
        const id = Number(txnId);
        if (!Number.isFinite(id) || id <= 0) {
          return { success: false, code: 'VALIDATION_FAILED', error: 'Invalid transaction ID.' };
        }
        const conn = getDatabaseConnection();
        const salesRepo = new SalesRepository(conn);
        const invoice = salesRepo.getSalesTransactionById(id);
        if (!invoice) {
          return { success: false, code: 'VALIDATION_FAILED', error: `Invoice #${id} not found.` };
        }
        const company =
          conn.prepare('SELECT * FROM kb_firms WHERE firm_id = ? LIMIT 1').get(invoice.txn_firm_id || 1) ||
          conn.prepare('SELECT * FROM kb_firms LIMIT 1').get();
        const code = ([1, 2, 3, 4].includes(Number(payload?.cancelRsnCode))
          ? Number(payload.cancelRsnCode)
          : 2) as 1 | 2 | 3 | 4;
        const res = await ewbApi.cancelLiveEWayBill({
          txnId: id,
          ewayBillNo: String(invoice.txn_eway_bill_number || ''),
          companyGstin: company?.firm_gstin_number,
          cancelRsnCode: code,
          cancelRmrk: String(payload?.cancelRmrk || 'Cancelled by user'),
          clearPersistedEwb: () => {
            conn
              .prepare(
                `UPDATE kb_transactions
                 SET txn_eway_bill_number = '', txn_eway_bill_date = '', txn_date_modified = CURRENT_TIMESTAMP
                 WHERE txn_id = ?`
              )
              .run(id);
          },
        });
        if (res.success) {
          const updated = salesRepo.getSalesTransactionById(id);
          logVoucherAudit(conn, {
            entityType: 'SALE',
            entityId: id,
            refNumber: updated?.txn_ref_number_char || String(id),
            action: 'UPDATE',
            after: {
              ewb_live_cancel: true,
              cancelledEwbNo: String(invoice.txn_eway_bill_number || ''),
              cancelRsnCode: code,
              cancelRmrk: String(payload?.cancelRmrk || 'Cancelled by user').slice(0, 50),
            },
          });
          return { ...res, transaction: updated };
        }
        return { ...res, error: res.error ? redactSensitiveString(res.error) : res.error };
      } catch (err: any) {
        return { success: false, code: 'NETWORK_ERROR', error: redactSensitiveString(err?.message || String(err)) };
      }
    }
  );

  ipcMain.handle('chatbot:sendMessage', async (_, messages: ChatbotMessage[], requestId?: string) => {
    const reqKey = typeof requestId === 'string' && requestId.trim() ? requestId.trim() : '';
    const controller = reqKey ? new AbortController() : undefined;
    if (reqKey && controller) {
      activeChatbotControllers.get(reqKey)?.abort();
      activeChatbotControllers.set(reqKey, controller);
    }
    try {
      const safeMsgs: ChatbotMessage[] = Array.isArray(messages)
        ? messages
            .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
            .slice(-20)
        : [];
      if (safeMsgs.length === 0) {
        return { success: false, code: 'CONFIG_INVALID', error: 'Message list cannot be empty.' };
      }
      if (!getActiveDatabasePath()) {
        return {
          success: false,
          code: 'CONFIG_INVALID',
          error: 'Open or import a company first to ask questions about your business data.',
        };
      }
      return await chatbot.sendMessage({
        openReadOnlyDb: openShortLivedReadOnlyDb,
        messages: safeMsgs,
        getEWayBillApiStatus,
        signal: controller?.signal,
      });
    } catch (err: any) {
      return { success: false, code: 'NETWORK_ERROR', error: err?.message || String(err) };
    } finally {
      if (reqKey && activeChatbotControllers.get(reqKey) === controller) {
        activeChatbotControllers.delete(reqKey);
      }
    }
  });

  ipcMain.handle('chatbot:abort', async (_, requestId: string) => {
    const reqKey = typeof requestId === 'string' ? requestId.trim() : '';
    const controller = activeChatbotControllers.get(reqKey);
    if (controller) {
      controller.abort();
      activeChatbotControllers.delete(reqKey);
      return { success: true, aborted: true };
    }
    return { success: true, aborted: false };
  });

  ipcMain.handle('chatbot:listTools', async () => {
    let roConn: SQLiteConnection | null = null;
    try {
      if (!getActiveDatabasePath()) {
        return { success: true, tools: [] };
      }
      roConn = await openShortLivedReadOnlyDb();
      const tools = chatbot.listAvailableTools(roConn, getEWayBillApiStatus);
      return { success: true, tools };
    } catch (err: any) {
      return { success: false, tools: [], error: err?.message || String(err) };
    } finally {
      if (roConn) {
        try {
          roConn.close();
        } catch {
          // ignore
        }
      }
    }
  });
}
