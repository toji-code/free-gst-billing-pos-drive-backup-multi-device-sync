import { ipcMain } from 'electron';
import { getActiveDatabasePath } from '../db/connection';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import { ItemRepository } from '../db/repositories/item.repo';
import { PartyRateRepository, BulkUpdateItemPayload } from '../db/repositories/party_rate.repo';
import { ItemFilter, ItemInput, ItemSchema, StockAdjustmentInput, StockAdjustmentSchema } from '../../src/types/item';

export function registerItemIPC(): void {
  const repo = new ItemRepository();
  const partyRateRepo = new PartyRateRepository();

  ipcMain.handle('item:list', async (_, filter?: ItemFilter) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (readWorkerClient.isAvailable(dbPath)) {
        try {
          return await readWorkerClient.run(dbPath!, 'item:list', { filter }, { channel: 'item:list' });
        } catch (workerErr) {
          if (!isSupersededTaskError(workerErr)) {
            console.warn('[IPC] item:list worker fallback:', (workerErr as any)?.message || workerErr);
          }
        }
      }
      return repo.listItems(filter);
    } catch (err: any) {
      console.error('[IPC] item:list error:', err);
      return [];
    }
  });

  ipcMain.handle('item:get', async (_, id: number) => {
    try {
      return repo.getItemById(id);
    } catch (err: any) {
      console.error(`[IPC] item:get(${id}) error:`, err);
      return null;
    }
  });

  ipcMain.handle('item:create', async (_, data: ItemInput) => {
    try {
      const parsed = ItemSchema.parse(data);
      const item = repo.createItem(parsed);
      return { success: true, item };
    } catch (err: any) {
      console.error('[IPC] item:create error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:update', async (_, id: number, data: ItemInput) => {
    try {
      const parsed = ItemSchema.parse(data);
      const item = repo.updateItem(id, parsed);
      return { success: true, item };
    } catch (err: any) {
      console.error(`[IPC] item:update(${id}) error:`, err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:archive', async (_, id: number) => {
    try {
      const success = repo.archiveItem(id);
      return { success };
    } catch (err: any) {
      console.error(`[IPC] item:archive(${id}) error:`, err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:adjustStock', async (_, data: StockAdjustmentInput) => {
    try {
      const parsed = StockAdjustmentSchema.parse(data);
      const result = repo.adjustStock(parsed);
      return { success: true, ...result };
    } catch (err: any) {
      console.error('[IPC] item:adjustStock error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:listUnits', async () => {
    try {
      return repo.listUnits();
    } catch (err: any) {
      console.error('[IPC] item:listUnits error:', err);
      return [];
    }
  });

  ipcMain.handle('item:createUnit', async (_, data: { name: string; short_name: string }) => {
    try {
      const unit = repo.createUnit(data);
      return { success: true, unit };
    } catch (err: any) {
      console.error('[IPC] item:createUnit error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:listConversions', async (_, item_id?: number) => {
    try {
      return repo.listUnitConversions(item_id);
    } catch (err: any) {
      console.error('[IPC] item:listConversions error:', err);
      return [];
    }
  });

  ipcMain.handle('item:listCategories', async () => {
    try {
      return repo.listCategories();
    } catch (err: any) {
      console.error('[IPC] item:listCategories error:', err);
      return [];
    }
  });

  ipcMain.handle('item:createCategory', async (_, name: string, description?: string) => {
    try {
      const category = repo.createCategory(name, description);
      return { success: true, category };
    } catch (err: any) {
      console.error('[IPC] item:createCategory error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:stats', async () => {
    try {
      return repo.getInventorySummaryStats();
    } catch (err: any) {
      console.error('[IPC] item:stats error:', err);
      return {
        totalStockValue: 0,
        lowStockCount: 0,
        totalItems: 0,
        goodsCount: 0,
        servicesCount: 0,
      };
    }
  });

  ipcMain.handle('item:getHistory', async (_, itemId: number, itemName?: string) => {
    try {
      return repo.getItemTransactionHistory(itemId, itemName);
    } catch (err: any) {
      console.error('[IPC] item:getHistory error:', err);
      return [];
    }
  });

  // --- PARTY-WISE ITEM RATES ---
  ipcMain.handle('item:getPartyRate', async (_, partyId: number, itemId: number) => {
    try {
      const customRate = partyRateRepo.getPartyRate(partyId, itemId);
      return { success: true, customRate };
    } catch (err: any) {
      console.error('[IPC] item:getPartyRate error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:setPartyRate', async (_, partyId: number, itemId: number, customRate: number) => {
    try {
      const ok = partyRateRepo.setPartyRate(partyId, itemId, customRate);
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] item:setPartyRate error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:listPartyRates', async (_, partyId: number) => {
    try {
      const rates = partyRateRepo.listPartyRates(partyId);
      return { success: true, rates };
    } catch (err: any) {
      console.error('[IPC] item:listPartyRates error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('item:deletePartyRate', async (_, partyId: number, itemId: number) => {
    try {
      const ok = partyRateRepo.deletePartyRate(partyId, itemId);
      return { success: ok };
    } catch (err: any) {
      console.error('[IPC] item:deletePartyRate error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  // --- BULK UPDATE ITEMS ---
  ipcMain.handle('item:bulkUpdate', async (_, payload: BulkUpdateItemPayload) => {
    try {
      const result = partyRateRepo.bulkUpdateItems(payload);
      return { success: true, ...result };
    } catch (err: any) {
      console.error('[IPC] item:bulkUpdate error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });
}
