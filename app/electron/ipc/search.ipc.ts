import { ipcMain } from 'electron';
import { getActiveDatabasePath, getDatabaseConnection, hasActiveDatabaseConnection } from '../db/connection';
import { readWorkerClient } from '../db/read-worker-client';
import { SearchService } from '../services/search.service';

async function runPagedReadWorker<T>(
  op: 'search:itemsPaged' | 'search:partiesPaged' | 'search:transactionsPaged',
  params: any,
  fallback: () => T
): Promise<T> {
  const dbPath = getActiveDatabasePath();
  if (readWorkerClient.isAvailable(dbPath)) {
    try {
      const channel = params?.callerId ? `${op}:${String(params.callerId)}` : op;
      return await readWorkerClient.run<T>(dbPath!, op, params, { channel });
    } catch (err: any) {
      if (err?.superseded) {
        return { items: [], totalCount: 0, hasMore: false, nextOffset: 0, superseded: true } as unknown as T;
      }
      // Graceful fallback to main read connection on unexpected worker error
    }
  }
  return fallback();
}

export function registerSearchIPC(): void {
  ipcMain.handle(
    'search:items',
    async (_, params: { query: string; limit?: number; inStockOnly?: boolean }) => {
      if (!hasActiveDatabaseConnection()) return { success: true, results: [] };
      try {
        const db = getDatabaseConnection();
        return { success: true, results: SearchService.searchItems(db, params) };
      } catch (err: any) {
        return { success: false, results: [], error: err?.message || 'Item search failed' };
      }
    }
  );

  ipcMain.handle(
    'search:parties',
    async (_, params: { query: string; limit?: number; type?: number }) => {
      if (!hasActiveDatabaseConnection()) return { success: true, results: [] };
      try {
        const db = getDatabaseConnection();
        return { success: true, results: SearchService.searchParties(db, params) };
      } catch (err: any) {
        return { success: false, results: [], error: err?.message || 'Party search failed' };
      }
    }
  );

  ipcMain.handle(
    'search:transactions',
    async (_, params: { query: string; limit?: number; txnType?: number }) => {
      if (!hasActiveDatabaseConnection()) return { success: true, results: [] };
      try {
        const db = getDatabaseConnection();
        return { success: true, results: SearchService.searchTransactions(db, params) };
      } catch (err: any) {
        return { success: false, results: [], error: err?.message || 'Transaction search failed' };
      }
    }
  );

  ipcMain.handle(
    'search:itemsPaged',
    async (
      _,
      params: { query?: string; offset?: number; limit?: number; inStockOnly?: boolean; categoryId?: number; callerId?: string }
    ) => {
      if (!hasActiveDatabaseConnection()) {
        return { success: true, items: [], totalCount: 0, hasMore: false, nextOffset: 0 };
      }
      try {
        const res = await runPagedReadWorker('search:itemsPaged', params || {}, () =>
          SearchService.searchItemsPaged(getDatabaseConnection(), params || {})
        );
        return { success: true, ...res };
      } catch (err: any) {
        return {
          success: false,
          items: [],
          totalCount: 0,
          hasMore: false,
          nextOffset: 0,
          error: err?.message || 'Paged item search failed',
        };
      }
    }
  );

  ipcMain.handle(
    'search:partiesPaged',
    async (_, params: { query?: string; offset?: number; limit?: number; callerId?: string }) => {
      if (!hasActiveDatabaseConnection()) {
        return { success: true, items: [], totalCount: 0, hasMore: false, nextOffset: 0 };
      }
      try {
        const res = await runPagedReadWorker('search:partiesPaged', params || {}, () =>
          SearchService.searchPartiesPaged(getDatabaseConnection(), params || {})
        );
        return { success: true, ...res };
      } catch (err: any) {
        return {
          success: false,
          items: [],
          totalCount: 0,
          hasMore: false,
          nextOffset: 0,
          error: err?.message || 'Paged party search failed',
        };
      }
    }
  );

  ipcMain.handle(
    'search:transactionsPaged',
    async (_, params: { query?: string; txnTypes?: number[]; offset?: number; limit?: number; callerId?: string }) => {
      if (!hasActiveDatabaseConnection()) {
        return { success: true, items: [], totalCount: 0, hasMore: false, nextOffset: 0 };
      }
      try {
        const res = await runPagedReadWorker('search:transactionsPaged', params || {}, () =>
          SearchService.searchTransactionsPaged(getDatabaseConnection(), params || {})
        );
        return { success: true, ...res };
      } catch (err: any) {
        return {
          success: false,
          items: [],
          totalCount: 0,
          hasMore: false,
          nextOffset: 0,
          error: err?.message || 'Paged transaction search failed',
        };
      }
    }
  );

  ipcMain.handle(
    'search:global',
    async (_, params: { query: string; limitPerGroup?: number }) => {
      if (!hasActiveDatabaseConnection()) {
        return { success: true, items: [], parties: [], transactions: [] };
      }
      try {
        const db = getDatabaseConnection();
        return { success: true, ...SearchService.searchGlobal(db, params) };
      } catch (err: any) {
        return {
          success: false,
          items: [],
          parties: [],
          transactions: [],
          error: err?.message || 'Global search failed',
        };
      }
    }
  );
}
