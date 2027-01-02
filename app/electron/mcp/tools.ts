import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SQLiteConnection } from '../db/connection';
import { createBgsToolRegistry, READ_ONLY_ANNOTATIONS } from './tool-registry';

/**
 * Registers all read-only BGS tools on the stdio MCP Server from the shared pure-Node registry.
 */
export function registerBgsTools(server: McpServer, db: SQLiteConnection): void {
  const registry = createBgsToolRegistry(db);
  for (const tool of registry) {
    (server as any).registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.zodShape,
        annotations: READ_ONLY_ANNOTATIONS,
      },
      async (args: any) => {
        const res = await tool.execute(args || {});
        if (res.isError) {
          return {
            isError: true as const,
            content: [{ type: 'text' as const, text: res.summary }],
          };
        }
        return {
          content: [
            {
              type: 'text' as const,
              text: `${res.summary}\n\n${JSON.stringify(res.data, null, 2)}`,
            },
          ],
        };
      }
    );
  }
}
