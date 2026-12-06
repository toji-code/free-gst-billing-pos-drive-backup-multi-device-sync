import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { app } from 'electron';
import QRCode from 'qrcode';
import { SecureVaultService } from './secure-vault.service';
import { buildDriveMultipartBody } from './google-drive-backup.service';
import {
  DEFAULT_PUBLIC_STORE_BASE_URL,
  OnlineStoreRepository,
  sanitizeOrderRelayUrl,
  sanitizePublicBaseUrl,
} from '../db/repositories/online-store.repo';

const DRIVE_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const STORE_FOLDER_NAME = 'BGS_Online_Store';
const CATALOG_FILENAME = 'store_catalog.json';

export class DriveStoreService {
  private static previewServer: http.Server | null = null;
  private static previewPort: number | null = null;

  private static resolveStorefrontHtmlPath(): string | null {
    const candidates = [
      path.resolve(process.cwd(), 'storefront-web', 'index.html'),
      path.resolve(process.cwd(), '..', 'storefront-web', 'index.html'),
      path.resolve(app.getAppPath(), '..', 'storefront-web', 'index.html'),
      path.resolve(app.getAppPath(), 'storefront-web', 'index.html'),
      path.resolve(__dirname, '../../../storefront-web/index.html'),
      path.resolve(__dirname, '../../../../storefront-web/index.html'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  public static encodeCompactPayload(payload: Record<string, any>): string {
    const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf-8');
    const deflated = zlib.deflateRawSync(jsonBuf);
    return deflated.toString('base64url');
  }

  public static decodeCompactPayload(encoded: string): Record<string, any> {
    const buf = Buffer.from(encoded, 'base64url');
    const inflated = zlib.inflateRawSync(buf);
    return JSON.parse(inflated.toString('utf-8'));
  }

  /**
   * Builds public HTTPS links (never 127.0.0.1!) combining optional Google Drive file ID
   * with a CORS-free compressed catalog payload (`?d=...`).
   */
  public static buildShareUrls(): {
    previewUrl: string;
    hostedUrl: string;
    compactLinkUrl: string;
    driveDirectUrl: string;
    defaultPagesBaseUrl: string;
    qrDataUrl?: string;
  } {
    const repo = new OnlineStoreRepository();
    const cfg = repo.getConfig();
    const compactPayload = repo.buildCompactV3TuplePayload();
    const compressed = this.encodeCompactPayload(compactPayload);

    const defaultPagesBaseUrl = DEFAULT_PUBLIC_STORE_BASE_URL;
    const publicBase = sanitizePublicBaseUrl(cfg.custom_store_base_url || defaultPagesBaseUrl);
    const compressedParam = `d=${compressed}`;
    const storeId = String(cfg.store_uid || '').trim();

    // Primary URL is short & permanent (?id=<STORE_ID>) backed by Cloudflare D1
    // so shopkeepers never have to reprint QR codes when updating prices or stock.
    const useHashForData = compressedParam.length > 1800;
    const compactLinkUrl = useHashForData
      ? `${publicBase}#${compressedParam}`
      : `${publicBase}?${compressedParam}`;
    const hostedUrl = storeId
      ? `${publicBase}?id=${encodeURIComponent(storeId)}`
      : compactLinkUrl;
    const previewUrl = `http://127.0.0.1:${this.previewPort || 49152}/`;
    const driveDirectUrl = cfg.drive_file_id
      ? `https://drive.google.com/uc?export=download&id=${encodeURIComponent(cfg.drive_file_id)}`
      : '';

    return {
      previewUrl,
      hostedUrl,
      compactLinkUrl,
      driveDirectUrl,
      defaultPagesBaseUrl,
    };
  }

  public static async ensureLocalPreviewServer(): Promise<{
    success: boolean;
    url: string;
    port: number;
    error?: string;
  }> {
    if (this.previewServer && this.previewPort) {
      return {
        success: true,
        url: `http://127.0.0.1:${this.previewPort}/`,
        port: this.previewPort,
      };
    }

    const htmlPath = this.resolveStorefrontHtmlPath();
    if (!htmlPath) {
      return {
        success: false,
        url: '',
        port: 0,
        error: 'Could not locate storefront-web/index.html in workspace.',
      };
    }

    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        const reqUrl = (req.url || '/').split('?')[0];
        if (reqUrl === '/catalog.json') {
          try {
            const repo = new OnlineStoreRepository();
            const payload = repo.buildStoreCatalogPayload(false);
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'no-store',
            });
            res.end(JSON.stringify(payload));
          } catch (err: any) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err?.message || 'Catalog error' }));
          }
          return;
        }

        if (reqUrl === '/logo.png') {
          const logoPath = path.resolve(path.dirname(htmlPath), 'logo.png');
          if (fs.existsSync(logoPath)) {
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
            fs.createReadStream(logoPath).pipe(res);
            return;
          }
        }

        try {
          const html = fs.readFileSync(htmlPath, 'utf-8');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(html);
        } catch (err: any) {
          res.writeHead(500, { 'Content-Type': 'text/plain' });
          res.end(`Failed to read storefront HTML: ${err?.message || err}`);
        }
      });

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 49152;
        this.previewServer = server;
        this.previewPort = port;
        resolve({
          success: true,
          url: `http://127.0.0.1:${port}/`,
          port,
        });
      });

      server.on('error', (err) => {
        resolve({
          success: false,
          url: '',
          port: 0,
          error: err.message,
        });
      });
    });
  }

  private static async findOrCreateStoreFolder(accessToken: string): Promise<string> {
    const q = `name='${STORE_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const searchRes = await fetch(
      `${DRIVE_API}?q=${encodeURIComponent(q)}&fields=files(id,name)&spaces=drive`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!searchRes.ok) {
      throw new Error(`Drive folder query failed (${searchRes.status}): ${await searchRes.text()}`);
    }
    const searchJson = (await searchRes.json()) as { files?: Array<{ id: string }> };
    if (searchJson.files && searchJson.files.length > 0) {
      return searchJson.files[0].id;
    }

    const createRes = await fetch(DRIVE_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: STORE_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    if (!createRes.ok) {
      throw new Error(`Drive folder create failed (${createRes.status}): ${await createRes.text()}`);
    }
    const folder = (await createRes.json()) as { id: string };
    return folder.id;
  }

  public static async publishCatalogToDrive(): Promise<{
    success: boolean;
    fileId?: string;
    publicUrl?: string;
    hostedUrl?: string;
    compactLinkUrl?: string;
    qrDataUrl?: string;
    itemsCount?: number;
    cloudSynced?: boolean;
    cloudError?: string;
    driveSynced?: boolean;
    error?: string;
  }> {
    const repo = new OnlineStoreRepository();
    const cfg = repo.getConfig();
    const payload = repo.buildStoreCatalogPayload(false);
    const itemsCount = Array.isArray(payload.items) ? payload.items.length : 0;
    const relayUrl = sanitizeOrderRelayUrl(cfg.order_relay_url);

    try {
      // 1. Push full live catalog to Cloudflare D1 (/catalog) for instant short URL (?id=<STORE_ID>)
      let cloudSynced = false;
      let cloudError = '';
      if (cfg.store_uid && cfg.store_api_secret) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        try {
          const cfRes = await fetch(`${relayUrl}/catalog`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              storeId: cfg.store_uid,
              storeSecret: cfg.store_api_secret,
              catalog: payload,
            }),
            signal: ctrl.signal,
          });
          const cfJson = (await cfRes.json().catch(() => ({}))) as { ok?: boolean; error?: string };
          if (!cfRes.ok || cfJson.ok === false) {
            cloudError = cfJson.error || `Cloudflare D1 HTTP ${cfRes.status}`;
          } else {
            cloudSynced = true;
          }
        } catch (netErr: any) {
          const rawMsg = netErr?.name === 'AbortError'
            ? 'Cloudflare D1 sync timed out'
            : netErr?.message || String(netErr);
          cloudError = `Offline or Cloudflare Worker unreachable (${rawMsg})`;
        } finally {
          clearTimeout(timer);
        }
      }

      // 2. Optional Google Drive JSON mirror when Google account is connected
      const accessToken = await SecureVaultService.getValidGoogleAccessToken();
      let fileId = cfg.drive_file_id;
      let folderId = cfg.drive_folder_id;
      let drivePublicUrl = cfg.drive_public_url;
      let driveSynced = false;

      if (accessToken) {
        folderId = cfg.drive_folder_id || (await this.findOrCreateStoreFolder(accessToken));
        const jsonBuffer = Buffer.from(JSON.stringify(payload, null, 2), 'utf-8');

        let uploaded: any = null;
        if (fileId) {
          const { body, boundary } = buildDriveMultipartBody(
            { name: CATALOG_FILENAME, mimeType: 'application/json' },
            jsonBuffer,
            'application/json'
          );
          const patchRes = await fetch(
            `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,webContentLink,webViewLink`,
            {
              method: 'PATCH',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
              },
              body,
            }
          );
          if (patchRes.ok) {
            uploaded = await patchRes.json();
          } else {
            fileId = '';
          }
        }

        if (!uploaded) {
          const { body, boundary } = buildDriveMultipartBody(
            {
              name: CATALOG_FILENAME,
              mimeType: 'application/json',
              parents: [folderId],
            },
            jsonBuffer,
            'application/json'
          );
          const createRes = await fetch(
            `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,webContentLink,webViewLink`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
              },
              body,
            }
          );
          if (!createRes.ok) {
            throw new Error(`Drive upload failed (${createRes.status}): ${await createRes.text()}`);
          }
          uploaded = await createRes.json();
          fileId = uploaded.id;
        }

        await fetch(`${DRIVE_API}/${encodeURIComponent(fileId)}/permissions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ role: 'reader', type: 'anyone' }),
        }).catch(() => {});

        drivePublicUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
        driveSynced = true;
      }

      const nowIso = new Date().toISOString();
      if (cloudSynced || driveSynced) {
        repo.saveConfig(
          {
            drive_folder_id: folderId,
            drive_file_id: fileId,
            drive_public_url: drivePublicUrl,
            last_published_at: nowIso,
          },
          false
        );
      }

      await this.ensureLocalPreviewServer();
      const urls = this.buildShareUrls();
      const targetForQr = urls.hostedUrl || urls.compactLinkUrl;
      const qrDataUrl = await QRCode.toDataURL(targetForQr, {
        width: 340,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });

      const okOverall = cloudSynced || driveSynced;
      repo.addSyncLog({
        action: cloudSynced ? 'PUBLISH_CLOUDFLARE_D1' : driveSynced ? 'PUBLISH_DRIVE' : 'PUBLISH_PUBLIC_LINK',
        status: okOverall ? 'SUCCESS' : 'FAILED',
        itemsCount,
        driveFileId: fileId,
        shareUrl: targetForQr,
        details: cloudSynced
          ? `Published ${itemsCount} live items to Cloudflare D1 (${urls.hostedUrl})${driveSynced ? ' + Google Drive mirror' : ''}`
          : cloudError || `Generated public HTTPS storefront link (${itemsCount} items).`,
      });

      if (!okOverall) {
        return {
          success: false,
          cloudSynced: false,
          cloudError,
          driveSynced: false,
          hostedUrl: urls.hostedUrl,
          compactLinkUrl: urls.compactLinkUrl,
          qrDataUrl,
          itemsCount,
          error: cloudError || 'Could not reach Cloudflare Worker to sync catalog. Check your internet connection.',
        };
      }

      return {
        success: true,
        fileId,
        publicUrl: drivePublicUrl,
        hostedUrl: urls.hostedUrl,
        compactLinkUrl: urls.compactLinkUrl,
        qrDataUrl,
        itemsCount,
        cloudSynced,
        cloudError: cloudError || undefined,
        driveSynced,
      };
    } catch (err: any) {
      const msg = err?.message || String(err);
      repo.addSyncLog({
        action: 'PUBLISH_CLOUDFLARE_D1',
        status: 'FAILED',
        itemsCount,
        details: msg,
      });
      return { success: false, error: msg };
    }
  }
}
