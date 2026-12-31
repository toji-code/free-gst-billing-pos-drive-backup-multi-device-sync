import type { SQLiteConnection } from '../connection';

function getSyncEngine(): any {
  try {
    // Dynamically loaded only on write paths so read-worker / MCP never pull in electron
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('../../services/sync-engine.service');
    return mod?.SyncEngineService || null;
  } catch {
    return null;
  }
}

function isReadOnlyConn(conn?: SQLiteConnection | null): boolean {
  return Boolean(conn && typeof (conn as any).isReadOnly === 'function' && (conn as any).isReadOnly());
}

export function recordSyncMutationLazy(input: any, conn?: SQLiteConnection): void {
  if (isReadOnlyConn(conn)) return;
  const svc = getSyncEngine();
  if (svc?.recordSyncMutation) {
    svc.recordSyncMutation(input, conn);
  }
}

export function recordJournalGraphLazy(
  entryId: number,
  conn?: SQLiteConnection,
  operation?: 'UPSERT' | 'DELETE'
): void {
  if (isReadOnlyConn(conn)) return;
  const svc = getSyncEngine();
  if (svc?.recordJournalGraph) {
    svc.recordJournalGraph(entryId, conn, operation);
  }
}

export function recordTransactionGraphLazy(
  txnId: number,
  conn?: SQLiteConnection,
  isDelete?: boolean
): void {
  if (isReadOnlyConn(conn)) return;
  const svc = getSyncEngine();
  if (svc?.recordTransactionGraph) {
    svc.recordTransactionGraph(txnId, conn, isDelete);
  }
}

export function recordItemGraphLazy(itemId: number, conn?: SQLiteConnection): void {
  if (isReadOnlyConn(conn)) return;
  const svc = getSyncEngine();
  if (svc?.recordItemGraph) {
    svc.recordItemGraph(itemId, conn);
  }
}

export function getTerminalVoucherPrefixLazy(): string {
  const svc = getSyncEngine();
  return svc?.getTerminalVoucherPrefix ? svc.getTerminalVoucherPrefix() : '';
}
