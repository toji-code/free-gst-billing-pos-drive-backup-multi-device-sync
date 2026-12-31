#!/usr/bin/env node
/**
 * Standalone Read-Only WAL MCP Server (`bgs-billing-mcp`)
 *
 * CRITICAL: In stdio MCP transport, stdout is strictly reserved for JSON-RPC 2.0 frames.
 * Redirect console.log / console.info / console.debug to stderr BEFORE importing any app module.
 */
const toStderr = (...args: unknown[]) => {
  console.error(...args);
};
console.log = toStderr;
console.info = toStderr;
console.debug = toStderr;

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { SQLiteConnection } from '../db/connection';
import { openReadOnlyMcpDatabase, resolveTargetDbPath } from './db-bridge';
import { registerBgsTools } from './tools';
import { registerBgsResources } from './resources';
import { registerBgsPrompts } from './prompts';

export const BGS_MCP_SERVER_NAME = 'bgs-billing-mcp';
export const BGS_MCP_SERVER_VERSION = '1.0.14';

/**
 * Creates a configured McpServer instance backed by a read-only SQLiteConnection.
 * Exported for direct unit/integration testing without spawning a child process.
 */
export function createBgsMcpServer(db: SQLiteConnection): McpServer {
  const server = new McpServer({
    name: BGS_MCP_SERVER_NAME,
    version: BGS_MCP_SERVER_VERSION,
  });

  registerBgsTools(server, db);
  registerBgsResources(server, db);
  registerBgsPrompts(server);

  return server;
}

async function main(): Promise<void> {
  const dbPath = resolveTargetDbPath();
  if (!dbPath) {
    console.error(
      '[bgs-billing-mcp] No SQLite database found. Usage: node dist-electron/electron/mcp/server.js --db <path-to-company.sqlite> (or set BGS_DB_PATH).'
    );
    process.exit(1);
  }

  let db: SQLiteConnection | null = null;
  let closed = false;

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close errors during shutdown
      }
      db = null;
    }
  };

  process.once('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
  process.stdin.once('close', () => {
    cleanup();
  });

  db = await openReadOnlyMcpDatabase(dbPath);
  const server = createBgsMcpServer(db);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[bgs-billing-mcp] Connected (read-only WAL) to ${dbPath}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[bgs-billing-mcp] Fatal startup error:', err);
    process.exit(1);
  });
}
