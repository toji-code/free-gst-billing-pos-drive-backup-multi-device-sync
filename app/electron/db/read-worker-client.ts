import fs from 'fs';
import path from 'path';
import { Worker } from 'worker_threads';

export class SupersededTaskError extends Error {
  public readonly superseded = true;
  constructor(channel: string) {
    super(`Read task superseded on channel "${channel}".`);
    this.name = 'SupersededTaskError';
  }
}

interface PendingTask {
  id: number;
  op: string;
  payload: any;
  channel?: string;
  resolve: (value: any) => void;
  reject: (err: any) => void;
}

class ReadWorkerClient {
  private worker: Worker | null = null;
  private workerDbPath: string | null = null;
  private nextId = 1;
  private inFlight: PendingTask | null = null;
  private queue: PendingTask[] = [];
  private closingPromise: Promise<void> | null = null;

  private resolveWorkerScriptPath(): string | null {
    const candidate = path.join(__dirname, 'read-worker.js');
    return fs.existsSync(candidate) ? candidate : null;
  }

  public isAvailable(dbPath?: string | null): boolean {
    if (!dbPath || dbPath === ':memory:' || !fs.existsSync(dbPath)) return false;
    return this.resolveWorkerScriptPath() !== null;
  }

  private ensureWorker(dbPath: string): Worker {
    if (this.worker && this.workerDbPath === dbPath) {
      return this.worker;
    }
    if (this.worker) {
      // Force-detach old worker synchronously if DB path switched without explicit close
      const stale = this.worker;
      this.worker = null;
      this.workerDbPath = null;
      this.rejectAllPending(new Error('Database switched before read task completed.'));
      void stale.terminate().catch(() => undefined);
    }

    const scriptPath = this.resolveWorkerScriptPath();
    if (!scriptPath) {
      throw new Error('Compiled read-worker.js not found.');
    }

    const worker = new Worker(scriptPath, {
      workerData: { dbPath },
    });
    this.worker = worker;
    this.workerDbPath = dbPath;

    worker.on('message', (msg: any) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'result' && this.inFlight && msg.id === this.inFlight.id) {
        const finished = this.inFlight;
        this.inFlight = null;
        if (msg.ok) {
          finished.resolve(msg.data);
        } else {
          finished.reject(new Error(msg.error || 'Read worker query failed.'));
        }
        this.pumpQueue();
      }
    });

    worker.on('error', (err) => {
      console.error('[ReadWorker] Worker thread error:', err?.message || err);
      if (this.worker === worker) {
        this.worker = null;
        this.workerDbPath = null;
      }
      this.rejectAllPending(err);
    });

    worker.on('exit', () => {
      if (this.worker === worker) {
        this.worker = null;
        this.workerDbPath = null;
      }
      if (this.inFlight) {
        const stale = this.inFlight;
        this.inFlight = null;
        stale.reject(new Error('Read worker exited unexpectedly.'));
      }
    });

    return worker;
  }

  private rejectAllPending(err: Error): void {
    if (this.inFlight) {
      const task = this.inFlight;
      this.inFlight = null;
      task.reject(err);
    }
    const q = this.queue;
    this.queue = [];
    for (const task of q) {
      task.reject(err);
    }
  }

  private pumpQueue(): void {
    if (this.inFlight || this.queue.length === 0 || !this.worker) return;
    const next = this.queue.shift()!;
    this.inFlight = next;
    try {
      this.worker.postMessage({
        type: 'run',
        id: next.id,
        op: next.op,
        payload: next.payload,
      });
    } catch (err) {
      this.inFlight = null;
      next.reject(err);
      this.pumpQueue();
    }
  }

  /**
   * Queues a read-only SQLite operation on the background worker thread.
   * When `channel` is supplied, any older *queued* (not-yet-started) task on that
   * same channel is immediately superseded so rapid Party/Report clicking never stalls.
   */
  public async run<T = any>(
    dbPath: string,
    op: string,
    payload?: any,
    options?: { channel?: string }
  ): Promise<T> {
    if (this.closingPromise) {
      await this.closingPromise;
    }

    const channel = options?.channel;
    if (channel) {
      const remaining: PendingTask[] = [];
      for (const task of this.queue) {
        if (task.channel === channel) {
          task.reject(new SupersededTaskError(channel));
        } else {
          remaining.push(task);
        }
      }
      this.queue = remaining;
    }

    this.ensureWorker(dbPath);

    return new Promise<T>((resolve, reject) => {
      const task: PendingTask = {
        id: this.nextId++,
        op,
        payload,
        channel,
        resolve,
        reject,
      };
      this.queue.push(task);
      this.pumpQueue();
    });
  }

  /**
   * Forces a clean tear-down of any existing worker thread and binds strictly to `dbPath`
   * (even when oldDbPath === newDbPath, e.g., overwrite/merge imports on the same file).
   */
  public async forceRebind(dbPath: string): Promise<void> {
    if (this.worker) {
      await this.close();
    }
    this.ensureWorker(dbPath);
  }

  /**
   * Re-binds the read worker strictly to `dbPath` and runs lightweight warm-up queries
   * so the first frame after opening/switching/importing a company is 100% populated.
   * Retries once after a brief delay if Windows antivirus/HDD briefly locks the fresh WAL file.
   */
  public async warmForCompany(
    dbPath: string,
    graphPeriod = 'this_month'
  ): Promise<{ dashboardMetrics: any; salesGraphData: any }> {
    const runProbe = async () => {
      await this.forceRebind(dbPath);
      const [dashboardMetrics, salesGraphData] = await Promise.all([
        this.run(dbPath, 'reports:getDashboardMetrics'),
        this.run(dbPath, 'reports:getSalesGraphData', { period: graphPeriod }),
      ]);
      return { dashboardMetrics, salesGraphData };
    };
    try {
      return await runProbe();
    } catch (firstErr) {
      await new Promise((r) => setTimeout(r, 200));
      return await runProbe();
    }
  }

  /**
   * Cleanly closes the worker's SQLite handle and terminates the thread.
   * Must be awaited before company switch, backup restore, .vyp/Tally import, compaction, or quit
   * so Windows never hits EBUSY/EPERM locks on .db / -wal / -shm files.
   */
  public async close(): Promise<void> {
    if (this.closingPromise) {
      return this.closingPromise;
    }
    if (!this.worker) {
      this.rejectAllPending(new Error('Read worker closed.'));
      return;
    }

    const worker = this.worker;
    this.worker = null;
    this.workerDbPath = null;
    this.rejectAllPending(new Error('Read worker closed.'));

    this.closingPromise = (async () => {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, 2500);
        const onMsg = (msg: any) => {
          if (msg?.type === 'closed') {
            worker.off('message', onMsg);
            finish();
          }
        };
        worker.on('message', onMsg);
        try {
          worker.postMessage({ type: 'close' });
        } catch {
          finish();
        }
      });

      try {
        await worker.terminate();
      } catch {
        // ignore termination errors
      }
    })().finally(() => {
      this.closingPromise = null;
    });

    return this.closingPromise;
  }
}

export const readWorkerClient = new ReadWorkerClient();

export async function closeReadWorker(): Promise<void> {
  await readWorkerClient.close();
}

export function isSupersededTaskError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as any).superseded === true);
}
