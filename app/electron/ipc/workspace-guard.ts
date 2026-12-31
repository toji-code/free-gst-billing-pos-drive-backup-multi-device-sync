import { ipcMain, IpcMainInvokeEvent } from 'electron';
import { SecurityService } from '../services/security.service';

const GUARDED_PREFIXES = [
  'sales:',
  'purchase:',
  'item:',
  'party:',
  'ledger:',
  'accounting:',
  'reports:',
  'gst:',
  'payment:',
  'banking:',
  'inventory:',
  'manufacturing:',
];

const GUARDED_EXACT_CHANNELS = new Set<string>([
  'migration:createBackup',
  'migration:restoreBackup',
  'migration:exportBackup',
  'migration:exportTallyXml',
  'migration:saveTallyExportToFile',
  'migration:importVyp',
  'migration:importTallyXml',
  'migration:importTallyXmlFile',
  'utilities:exportFullJson',
  'utilities:autoFix',
  'utilities:getYearEndPreview',
  'google:uploadBackup',
  'google:restoreBackup',
  'google:uploadCloudBackup',
]);

let guardInstalled = false;

export function isWorkspaceGuardedChannel(channel: string): boolean {
  if (GUARDED_EXACT_CHANNELS.has(channel)) return true;
  return GUARDED_PREFIXES.some((prefix) => channel.startsWith(prefix));
}

/**
 * Installs a centralized ipcMain.handle wrapper so locked workspaces cannot read, mutate,
 * or export sensitive accounting/inventory/report/backup data—even via DevTools or shortcuts.
 */
export function installWorkspaceLockGuard(): void {
  if (guardInstalled) return;
  guardInstalled = true;

  const originalHandle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = ((
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: any[]) => any
  ) => {
    if (!isWorkspaceGuardedChannel(channel)) {
      return originalHandle(channel, listener);
    }
    return originalHandle(channel, async (event: IpcMainInvokeEvent, ...args: any[]) => {
      // Allow creating a brand-new isolated company from a Vyapar backup even from the fresh login screen
      if (channel === 'migration:importVyp') {
        const opts = args[0] as { conflictMode?: string } | undefined;
        if (!opts?.conflictMode || opts.conflictMode === 'clean_company') {
          return await listener(event, ...args);
        }
      }
      SecurityService.requireUnlockedWorkspace(channel);
      return await listener(event, ...args);
    });
  }) as typeof ipcMain.handle;
}
