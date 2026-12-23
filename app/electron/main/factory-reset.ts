import fs from 'fs';
import path from 'path';

export const FACTORY_RESET_SENTINEL = '.factory_reset_pending';

function safeRm(targetPath: string): boolean {
  if (!fs.existsSync(targetPath)) return true;
  try {
    fs.rmSync(targetPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    return !fs.existsSync(targetPath);
  } catch {
    return false;
  }
}

function getResetTargets(userDataDir: string): string[] {
  const billingDir = path.join(userDataDir, 'BillingApp');
  return [
    path.join(billingDir, 'companies'),
    path.join(billingDir, 'companies.json'),
    path.join(billingDir, 'deleted_companies.json'),
    path.join(billingDir, 'backups'),
  ];
}

/**
 * Runs at startup before any SQLite DB or BrowserWindow opens.
 * If a previous factory reset hit a locked Windows file, finishes wiping leftovers and removes the sentinel.
 */
export function applyPendingFactoryResetIfPresent(userDataDir: string): boolean {
  const sentinelPath = path.join(userDataDir, FACTORY_RESET_SENTINEL);
  if (!fs.existsSync(sentinelPath)) return false;

  let allClean = true;
  for (const target of getResetTargets(userDataDir)) {
    if (!safeRm(target)) allClean = false;
  }
  if (allClean) {
    safeRm(sentinelPath);
  }
  return true;
}

/**
 * Deletes local company SQLite databases, registry, and local backup folders.
 * Always writes the sentinel if any file could not be immediately removed (e.g. Windows EBUSY).
 */
export function performLocalDataWipe(userDataDir: string): {
  wiped: boolean;
  sentinelWritten: boolean;
  remaining: string[];
} {
  const remaining: string[] = [];
  for (const target of getResetTargets(userDataDir)) {
    if (!safeRm(target)) {
      remaining.push(target);
    }
  }

  let sentinelWritten = false;
  const sentinelPath = path.join(userDataDir, FACTORY_RESET_SENTINEL);
  if (remaining.length > 0) {
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(
        sentinelPath,
        JSON.stringify({ requestedAt: new Date().toISOString(), remaining }, null, 2),
        'utf-8'
      );
      sentinelWritten = true;
    } catch {
      // ignore sentinel write error
    }
  } else {
    safeRm(sentinelPath);
  }

  return {
    wiped: remaining.length === 0,
    sentinelWritten,
    remaining,
  };
}
