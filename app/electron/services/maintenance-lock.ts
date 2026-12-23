let activeLockCount = 0;
let activeReason: string | null = null;

/**
 * Returns true while an import, full-company restore, or factory reset holds the maintenance lock.
 * Background workers (auto-backup, sync polling, WhatsApp scheduler) must skip ticks while active.
 */
export function isMaintenanceActive(): boolean {
  return activeLockCount > 0;
}

export function getMaintenanceReason(): string | null {
  return activeLockCount > 0 ? activeReason : null;
}

/**
 * Runs an async operation inside a global maintenance mutex so background workers
 * never collide with bulk imports, atomic DB swaps, or factory resets.
 */
export async function withMaintenanceLock<T>(
  reason: string,
  fn: () => Promise<T>
): Promise<T> {
  if (activeLockCount > 0) {
    throw new Error(`Another maintenance operation is already in progress: ${activeReason || 'unknown'}`);
  }
  activeLockCount = 1;
  activeReason = reason;
  try {
    return await fn();
  } finally {
    activeLockCount = 0;
    activeReason = null;
  }
}
