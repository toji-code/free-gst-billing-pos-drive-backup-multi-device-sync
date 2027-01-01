import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { openSafeExternalUrl } from '../utils/safe-url';
import { fetchWithTimeout } from '../utils/fetch-with-timeout';
import { UtilitiesRepository } from '../db/repositories/utilities.repo';
import { ActivityLoggerService } from '../services/activity-logger.service';
import { EmailDispatchService } from '../services/email-dispatch.service';
import {
  BulkSpreadsheetItemUpdate,
  DuplicateImportPolicy,
  ItemBatchImportRow,
  PartyBatchImportRow,
} from '../../src/types/utilities';

export function registerUtilitiesIPC(): void {
  const repo = new UtilitiesRepository();

  ipcMain.handle('utilities:getRecycleBin', async () => {
    try {
      const data = repo.getRecycleBin();
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] utilities:getRecycleBin error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle(
    'utilities:restore',
    async (_, entityType: 'transaction' | 'item' | 'party', id: number) => {
      try {
        const ok = repo.restoreFromRecycleBin(entityType, id);
        return { success: ok };
      } catch (err: any) {
        console.error('[IPC] utilities:restore error:', err);
        return { success: false, error: err.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'utilities:purge',
    async (_, entityType: 'transaction' | 'item' | 'party', id: number) => {
      try {
        const actor = ActivityLoggerService.getCurrentActor();
        if (actor.userRole !== 'OWNER') {
          return { success: false, error: 'Access denied: Only OWNER can permanently purge records.' };
        }
        const ok = repo.purgeFromRecycleBin(entityType, id);
        return { success: ok };
      } catch (err: any) {
        console.error('[IPC] utilities:purge error:', err);
        return { success: false, error: err.message || String(err) };
      }
    }
  );

  ipcMain.handle('utilities:verifyData', async () => {
    try {
      const report = repo.verifyData();
      return { success: true, report };
    } catch (err: any) {
      console.error('[IPC] utilities:verifyData error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('utilities:autoFix', async () => {
    try {
      const result = repo.autoFixDataIssues();
      return { success: true, ...result };
    } catch (err: any) {
      console.error('[IPC] utilities:autoFix error:', err);
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle(
    'utilities:closeYear',
    async (
      _,
      closingDate: string,
      options?: { resetVoucherSequences?: boolean; lockClosedBooks?: boolean; nextFyLabel?: string }
    ) => {
      try {
        const actor = ActivityLoggerService.getCurrentActor();
        if (actor.userRole !== 'OWNER') {
          return { success: false, error: 'Access denied: Only OWNER can close the financial year.' };
        }
        const result = repo.closeFinancialYear(closingDate, options);
        return { success: true, ...result };
      } catch (err: any) {
        console.error('[IPC] utilities:closeYear error:', err);
        return { success: false, error: err.message || String(err) };
      }
    }
  );

  ipcMain.handle('utilities:getYearEndPreview', async (_, closingDate: string) => {
    try {
      const preview = repo.getYearEndPreview(closingDate);
      return { success: true, preview };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  // Multi-Mode Importers & Bulk Spreadsheet Editor
  ipcMain.handle(
    'utilities:importItemsBatch',
    async (_, rows: ItemBatchImportRow[], duplicateMode: DuplicateImportPolicy = 'skip') => {
      try {
        return repo.importItemsBatch(rows, duplicateMode);
      } catch (err: any) {
        return {
          success: false,
          insertedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          errors: [err.message || String(err)],
        };
      }
    }
  );

  ipcMain.handle(
    'utilities:importPartiesBatch',
    async (_, rows: PartyBatchImportRow[], duplicateMode: DuplicateImportPolicy = 'skip') => {
      try {
        return repo.importPartiesBatch(rows, duplicateMode);
      } catch (err: any) {
        return {
          success: false,
          insertedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          errors: [err.message || String(err)],
        };
      }
    }
  );

  ipcMain.handle('utilities:previewVypItems', async (_, vypFilePath: string) => {
    return repo.previewVypItems(vypFilePath);
  });

  ipcMain.handle(
    'utilities:saveBulkSpreadsheet',
    async (_, updates: BulkSpreadsheetItemUpdate[]) => {
      try {
        return repo.saveBulkItemSpreadsheetEdits(updates);
      } catch (err: any) {
        return { success: false, updatedCount: 0, error: err.message || String(err) };
      }
    }
  );

  // Salesman Tracker
  ipcMain.handle('utilities:listSalesmen', async () => {
    try {
      return repo.listSalesmen();
    } catch (err) {
      console.error('[IPC] utilities:listSalesmen error:', err);
      return [];
    }
  });

  ipcMain.handle('utilities:upsertSalesman', async (_, input: any) => {
    try {
      const salesman = repo.upsertSalesman(input);
      return { success: true, salesman };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('utilities:deleteSalesman', async (_, salesmanId: number) => {
    try {
      return { success: repo.deleteSalesman(salesmanId) };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle(
    'utilities:getSalesmanPerformance',
    async (_, filter?: { startDate?: string; endDate?: string }) => {
      try {
        return repo.getSalesmanPerformance(filter);
      } catch (err) {
        console.error('[IPC] utilities:getSalesmanPerformance error:', err);
        return [];
      }
    }
  );

  // Setup Business Checklist, Full JSON Export & CA Audit Package
  ipcMain.handle('utilities:getBusinessSetupStatus', async () => {
    try {
      return { success: true, checklist: repo.getBusinessSetupStatus() };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('utilities:exportFullJson', async () => {
    try {
      return { success: true, data: repo.exportFullBusinessJson() };
    } catch (err: any) {
      return { success: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle(
    'utilities:generateCaAuditPackage',
    async (_, filter?: { startDate?: string; endDate?: string }) => {
      try {
        const dirRes = await dialog.showOpenDialog({
          title: 'Choose Destination Folder For CA Statutory Audit Package',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (dirRes.canceled || !dirRes.filePaths?.[0]) {
          return { success: false, canceled: true };
        }
        return repo.generateCaAuditPackage(dirRes.filePaths[0], filter);
      } catch (err: any) {
        return { success: false, error: err.message || String(err) };
      }
    }
  );

  ipcMain.handle(
    'utilities:sendCaAuditPackageEmail',
    async (
      _,
      input: {
        toEmail: string;
        caName?: string;
        packageDir: string;
        filesCreated?: string[];
        periodLabel?: string;
      }
    ) => {
      try {
        const cleanEmail = (input.toEmail || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return { success: false, error: 'Please enter a valid CA email address.' };
        }

        const attachments = (input.filesCreated || [])
          .filter((fp) => fp && fs.existsSync(fp))
          .map((fp) => ({
            filename: path.basename(fp),
            path: fp,
          }));

        const sendRes = await EmailDispatchService.sendEmail({
          to: cleanEmail,
          subject: `CA Statutory Audit & GST Compliance Package${input.periodLabel ? ` (${input.periodLabel})` : ''}`,
          text:
            `Hello ${input.caName || 'Chartered Accountant'},\n\n` +
            `Please find attached the statutory audit & GST compliance bundle (${attachments.length} files).\n` +
            `Generated by BGS Billing Software.\n`,
          fromName: 'BGS Billing Accounting',
          attachments,
        });

        if (!sendRes.success) {
          return {
            success: false,
            needsConfig: sendRes.error?.includes('No email sender is connected'),
            error: sendRes.error,
          };
        }

        ActivityLoggerService.log({
          actionType: 'EXPORT',
          moduleName: 'Utilities',
          description: `Emailed CA Audit Package (${attachments.length} files) to ${cleanEmail} via ${sendRes.provider?.toUpperCase()}`,
          entityType: 'ca_audit_package',
          entityId: cleanEmail,
        });

        return { success: true, attachedCount: attachments.length, provider: sendRes.provider };
      } catch (err: any) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  // Built-in App Version & GitHub Releases Auto-Updater IPC
  const GITHUB_RELEASES_REPO = 'toji-code/free-gst-billing-pos-drive-backup-multi-device-sync';
  const GITHUB_LATEST_API = `https://api.github.com/repos/${GITHUB_RELEASES_REPO}/releases/latest`;
  const GITHUB_RELEASES_FALLBACK = `https://github.com/${GITHUB_RELEASES_REPO}/releases/latest`;

  const normalizeVersion = (v?: string): string => String(v || '').trim().replace(/^v/i, '');

  const isRemoteVersionNewer = (remoteVer: string, currentVer: string): boolean => {
    const parse = (v: string) =>
      normalizeVersion(v)
        .split(/[.+-]/)
        .slice(0, 3)
        .map((n) => Number.parseInt(n, 10) || 0);
    const [rMaj = 0, rMin = 0, rPat = 0] = parse(remoteVer);
    const [cMaj = 0, cMin = 0, cPat = 0] = parse(currentVer);
    if (rMaj !== cMaj) return rMaj > cMaj;
    if (rMin !== cMin) return rMin > cMin;
    return rPat > cPat;
  };

  interface ReleaseAsset {
    name?: string;
    browser_download_url?: string;
    size?: number;
  }

  const pickPlatformAsset = (assets: ReleaseAsset[]): ReleaseAsset | undefined => {
    const byRegex = (rx: RegExp) => assets.find((a) => rx.test(String(a?.name || '')) && a?.browser_download_url);
    if (process.platform === 'win32') {
      return (
        byRegex(/setup.*\.exe$/i) ||
        byRegex(/^(?!.*portable).*\.exe$/i) ||
        byRegex(/\.exe$/i)
      );
    }
    if (process.platform === 'darwin') {
      const archRx =
        process.arch === 'arm64'
          ? /(arm64|aarch64|universal).*\.dmg$/i
          : /(x64|x86_64|universal).*\.dmg$/i;
      return byRegex(archRx) || byRegex(/\.dmg$/i);
    }
    return byRegex(/\.AppImage$/i) || byRegex(/\.deb$/i);
  };

  const broadcastUpdateProgress = (payload: {
    status: 'downloading' | 'launching' | 'fallback' | 'error';
    percent: number;
    receivedBytes: number;
    totalBytes: number;
    message?: string;
  }) => {
    BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) {
        w.webContents.send('app:updateProgress', payload);
      }
    });
  };

  ipcMain.handle('app:getVersion', async () => app.getVersion());

  ipcMain.handle('app:checkForUpdates', async () => {
    const currentVersion = normalizeVersion(app.getVersion());
    try {
      const res = await fetchWithTimeout(GITHUB_LATEST_API, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'BGS-BILLING-GST-SOFTWARE-Updater',
        },
      });
      if (!res.ok) {
        return {
          success: false,
          currentVersion,
          latestVersion: currentVersion,
          hasUpdate: false,
          releaseUrl: GITHUB_RELEASES_FALLBACK,
          downloadUrl: '',
          releaseNotes: '',
          error: `GitHub returned HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        tag_name?: string;
        html_url?: string;
        body?: string;
        assets?: ReleaseAsset[];
      };
      const latestVersion = normalizeVersion(data?.tag_name) || currentVersion;
      const assets = Array.isArray(data?.assets) ? data.assets : [];
      const matched = pickPlatformAsset(assets);
      return {
        success: true,
        currentVersion,
        latestVersion,
        hasUpdate: isRemoteVersionNewer(latestVersion, currentVersion),
        releaseUrl: data?.html_url || GITHUB_RELEASES_FALLBACK,
        downloadUrl: matched?.browser_download_url || '',
        assetName: matched?.name || '',
        assetSize: matched?.size || 0,
        releaseNotes: typeof data?.body === 'string' ? data.body : '',
      };
    } catch (err: any) {
      return {
        success: false,
        currentVersion,
        latestVersion: currentVersion,
        hasUpdate: false,
        releaseUrl: GITHUB_RELEASES_FALLBACK,
        downloadUrl: '',
        releaseNotes: '',
        error: err?.message || 'Unable to reach GitHub Releases.',
      };
    }
  });

  ipcMain.handle(
    'app:installUpdate',
    async (
      _,
      payload?: { downloadUrl?: string; releaseUrl?: string; assetName?: string }
    ) => {
      const releaseUrl = payload?.releaseUrl || GITHUB_RELEASES_FALLBACK;
      const downloadUrl = (payload?.downloadUrl || '').trim();
      if (!downloadUrl) {
        await openSafeExternalUrl(releaseUrl);
        return { success: true, openedExternal: true };
      }

      const rawName = payload?.assetName || path.basename(downloadUrl.split('?')[0]) || 'BGS-BILLING-GST-SOFTWARE-Update.exe';
      const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const destPath = path.join(app.getPath('temp'), safeName);

      try {
        const res = await fetchWithTimeout(
          downloadUrl,
          { headers: { 'User-Agent': 'BGS-BILLING-GST-SOFTWARE-Updater' } },
          120000
        );
        if (!res.ok || !res.body) {
          throw new Error(`Installer download failed (HTTP ${res.status})`);
        }

        const totalBytes = Number(res.headers.get('content-length') || '0') || 0;
        let receivedBytes = 0;
        let lastBroadcastPct = -1;

        const outStream = fs.createWriteStream(destPath);
        const reader = res.body.getReader();

        await new Promise<void>(async (resolve, reject) => {
          outStream.on('error', reject);
          outStream.on('finish', resolve);
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.byteLength > 0) {
                receivedBytes += value.byteLength;
                const canContinue = outStream.write(Buffer.from(value));
                if (!canContinue) {
                  await new Promise<void>((drainResolve) => outStream.once('drain', drainResolve));
                }
                const pct = totalBytes > 0 ? Math.min(99, Math.floor((receivedBytes / totalBytes) * 100)) : 0;
                if (pct !== lastBroadcastPct) {
                  lastBroadcastPct = pct;
                  broadcastUpdateProgress({
                    status: 'downloading',
                    percent: pct,
                    receivedBytes,
                    totalBytes,
                  });
                }
              }
            }
            outStream.end();
          } catch (streamErr) {
            outStream.destroy();
            reject(streamErr);
          }
        });

        broadcastUpdateProgress({
          status: 'launching',
          percent: 100,
          receivedBytes,
          totalBytes: totalBytes || receivedBytes,
          message: 'Launching installer...',
        });

        const openErr = await shell.openPath(destPath);
        if (openErr) {
          throw new Error(openErr);
        }

        return { success: true, filePath: destPath, launched: true };
      } catch (err: any) {
        const message = err?.message || 'Failed to download installer.';
        broadcastUpdateProgress({
          status: 'fallback',
          percent: 0,
          receivedBytes: 0,
          totalBytes: 0,
          message,
        });
        await openSafeExternalUrl(releaseUrl).catch(() => undefined);
        return { success: false, fallbackOpened: true, error: message };
      }
    }
  );
}
