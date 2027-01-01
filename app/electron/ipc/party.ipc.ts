import { ipcMain } from 'electron';
import { getActiveDatabasePath } from '../db/connection';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import { PartyRepository } from '../db/repositories/party.repo';
import { PartyFilter, PartyInput, PartySchema } from '../../src/types/party';

export function registerPartyIPC(): void {
  const repo = new PartyRepository();

  ipcMain.handle('party:list', async (_, filter?: PartyFilter) => {
    try {
      const dbPath = getActiveDatabasePath();
      if (readWorkerClient.isAvailable(dbPath)) {
        try {
          return await readWorkerClient.run(dbPath!, 'party:list', { filter }, { channel: 'party:list' });
        } catch (workerErr) {
          if (!isSupersededTaskError(workerErr)) {
            console.warn('[IPC] party:list worker fallback:', (workerErr as any)?.message || workerErr);
          }
        }
      }
      return repo.listParties(filter);
    } catch (err: any) {
      console.error('[IPC] party:list error:', err);
      return [];
    }
  });

  ipcMain.handle('party:get', async (_, id: number) => {
    try {
      return repo.getPartyById(id);
    } catch (err: any) {
      console.error(`[IPC] party:get(${id}) error:`, err);
      return null;
    }
  });

  ipcMain.handle('party:create', async (_, data: PartyInput) => {
    try {
      const parsed = PartySchema.parse(data);
      const party = repo.createParty(parsed);
      return { success: true, party };
    } catch (err: any) {
      console.error('[IPC] party:create error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('party:update', async (_, id: number, data: PartyInput) => {
    try {
      const parsed = PartySchema.parse(data);
      const party = repo.updateParty(id, parsed);
      return { success: true, party };
    } catch (err: any) {
      console.error(`[IPC] party:update(${id}) error:`, err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('party:archive', async (_, id: number) => {
    try {
      const success = repo.archiveParty(id);
      return { success };
    } catch (err: any) {
      console.error(`[IPC] party:archive(${id}) error:`, err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('party:stats', async () => {
    try {
      return repo.getPartySummaryStats();
    } catch (err: any) {
      console.error('[IPC] party:stats error:', err);
      return {
        totalToReceive: 0,
        totalToPay: 0,
        totalParties: 0,
        customerCount: 0,
        supplierCount: 0,
      };
    }
  });

  ipcMain.handle('party:listGroups', async () => {
    try {
      return repo.listPartyGroups();
    } catch (err: any) {
      console.error('[IPC] party:listGroups error:', err);
      return [];
    }
  });

  ipcMain.handle('party:createGroup', async (_, name: string, description?: string) => {
    try {
      const group = repo.createPartyGroup(name, description);
      return { success: true, group };
    } catch (err: any) {
      console.error('[IPC] party:createGroup error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });
}
