import { ipcMain } from 'electron';
import { getDatabaseConnection, hasActiveDatabaseConnection } from '../db/connection';
import { SearchService } from '../services/search.service';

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
