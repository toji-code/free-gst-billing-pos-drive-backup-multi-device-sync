import http from 'http';
import net from 'net';
import type { Duplex } from 'stream';
import dgram from 'dgram';
import crypto from 'crypto';
import os from 'os';
import { getDatabaseConnection, hasActiveDatabaseConnection, SQLiteConnection } from '../db/connection';
import { CompanyManager } from '../main/company-manager';
import { SecureVaultService } from './secure-vault.service';
import { SyncEngineService, syncEventBus } from './sync-engine.service';
import { DiscoveredLanHost, SyncOutboxEvent } from '../../src/types/sync';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const UDP_DISCOVERY_PORT = 47821;

interface ConnectedWsClient {
  id: string;
  deviceId: string;
  deviceName: string;
  ip: string;
  socket: Duplex;
  connectedAtUtc: string;
}

// Minimal RFC 6455 WebSocket Frame Helpers (zero external dependencies)
function encodeWsTextFrame(text: string, mask = false): Buffer {
  const payload = Buffer.from(text, 'utf-8');
  const len = payload.length;
  let headerLen = 2;
  if (len >= 126 && len < 65536) headerLen = 4;
  else if (len >= 65536) headerLen = 10;

  const maskBytes = mask ? 4 : 0;
  const buf = Buffer.alloc(headerLen + maskBytes + len);
  buf[0] = 0x81; // FIN + Text opcode

  if (len < 126) {
    buf[1] = (mask ? 0x80 : 0x00) | len;
  } else if (len < 65536) {
    buf[1] = (mask ? 0x80 : 0x00) | 126;
    buf.writeUInt16BE(len, 2);
  } else {
    buf[1] = (mask ? 0x80 : 0x00) | 127;
    buf.writeBigUInt64BE(BigInt(len), 2);
  }

  if (mask) {
    const maskKey = crypto.randomBytes(4);
    maskKey.copy(buf, headerLen);
    for (let i = 0; i < len; i++) {
      buf[headerLen + 4 + i] = payload[i] ^ maskKey[i % 4];
    }
  } else {
    payload.copy(buf, headerLen);
  }

  return buf;
}

function encodeWsControlFrame(opcode: number, payload = Buffer.alloc(0), mask = false): Buffer {
  const maskBit = mask ? 0x80 : 0x00;
  const maskKey = mask ? crypto.randomBytes(4) : null;
  const buf = Buffer.alloc(2 + (mask ? 4 : 0) + payload.length);
  buf[0] = 0x80 | (opcode & 0x0f);
  buf[1] = maskBit | (payload.length & 0x7f);
  let off = 2;
  if (mask && maskKey) {
    maskKey.copy(buf, off);
    off += 4;
    for (let i = 0; i < payload.length; i++) {
      buf[off + i] = payload[i] ^ maskKey[i % 4];
    }
  } else {
    payload.copy(buf, off);
  }
  return buf;
}

function attachWsFrameParser(
  socket: Duplex,
  onMessage: (text: string) => void,
  onClose: () => void
): void {
  let buffer = Buffer.alloc(0);

  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const byte1 = buffer[0];
      const byte2 = buffer[1];
      const opcode = byte1 & 0x0f;
      const isMasked = (byte2 & 0x80) !== 0;
      let payloadLen = byte2 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buffer.length < 4) return;
        payloadLen = buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buffer.length < 10) return;
        payloadLen = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = isMasked ? 4 : 0;
      if (buffer.length < offset + maskLen + payloadLen) return;

      let payload = buffer.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (isMasked) {
        const maskKey = buffer.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ maskKey[i % 4];
        }
        payload = unmasked;
      }

      buffer = buffer.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        // Close frame
        socket.end();
        onClose();
        return;
      } else if (opcode === 0x9) {
        // Ping -> reply Pong
        if (!socket.destroyed) socket.write(encodeWsControlFrame(0x0a, payload, false));
      } else if (opcode === 0x1 || opcode === 0x0) {
        try {
          onMessage(payload.toString('utf-8'));
        } catch {
          // Ignore malformed WS text
        }
      }
    }
  });

  socket.on('close', onClose);
  socket.on('error', () => onClose());
}

export class LanSyncService {
  private static server: http.Server | null = null;
  private static hostPort = 47820;
  private static hostClients: Map<string, ConnectedWsClient> = new Map();
  private static hostDbOverride: SQLiteConnection | null = null;
  private static udpBroadcastSocket: dgram.Socket | null = null;
  private static udpBroadcastTimer: NodeJS.Timeout | null = null;

  private static clientSocket: net.Socket | null = null;
  private static clientConnected = false;
  private static clientLatencyMs: number | null = null;
  private static clientError: string | null = null;
  private static clientReconnectTimer: NodeJS.Timeout | null = null;
  private static clientHeartbeatTimer: NodeJS.Timeout | null = null;
  private static clientDbOverride: SQLiteConnection | null = null;
  private static udpDiscoveryListener: dgram.Socket | null = null;
  private static discoveredHosts: Map<string, DiscoveredLanHost> = new Map();
  private static outboxHookRegistered = false;

  public static getLocalIpv4Addresses(): string[] {
    const nets = os.networkInterfaces();
    const out: string[] = [];
    for (const entries of Object.values(nets)) {
      if (!entries) continue;
      for (const info of entries) {
        if (info.family === 'IPv4' && !info.internal) {
          out.push(info.address);
        }
      }
    }
    return out;
  }

  public static getDiscoveredHosts(): DiscoveredLanHost[] {
    const cutoff = Date.now() - 15_000;
    for (const [k, v] of this.discoveredHosts.entries()) {
      if (v.lastSeenMs < cutoff) this.discoveredHosts.delete(k);
    }
    return Array.from(this.discoveredHosts.values());
  }

  public static startLanDiscoveryListener(): void {
    if (this.udpDiscoveryListener) return;
    try {
      const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      sock.on('message', (msg, rinfo) => {
        try {
          const parsed = JSON.parse(msg.toString('utf-8'));
          if (parsed?.magic !== 'BGS_SYNC_HOST_V1') return;
          const myCfg = SecureVaultService.getSyncConfig();
          if (parsed.deviceId === myCfg.deviceId) return;
          this.discoveredHosts.set(parsed.deviceId, {
            deviceId: parsed.deviceId,
            deviceName: parsed.deviceName || rinfo.address,
            ip: rinfo.address,
            port: Number(parsed.port || 47820),
            companyName: parsed.companyName || 'Company',
            companyUuid: parsed.companyUuid || undefined,
            gstin: parsed.gstin || undefined,
            lastSeenMs: Date.now(),
          });

          // Auto-reconnect on DHCP IP change if this PC is permanently paired as CLIENT to this Host
          if (
            (myCfg.syncMode === 'LAN_ONLY' || myCfg.syncMode === 'HYBRID') &&
            myCfg.lanRole === 'CLIENT' &&
            myCfg.autoSyncOnStartup !== false &&
            myCfg.pairedHostDeviceId &&
            myCfg.pairedHostToken &&
            parsed.deviceId === myCfg.pairedHostDeviceId
          ) {
            const newPort = Number(parsed.port || 47820);
            const ipChanged = myCfg.pairedHostIp !== rinfo.address || myCfg.pairedHostPort !== newPort;
            if (ipChanged) {
              SecureVaultService.updateSyncConfig({
                pairedHostIp: rinfo.address,
                pairedHostPort: newPort,
              });
            }
            if (!this.clientConnected || ipChanged) {
              void this.connectClient();
            }
          }
        } catch {
          // ignore invalid datagrams
        }
      });
      sock.on('error', () => undefined);
      sock.bind(UDP_DISCOVERY_PORT, () => {
        try {
          sock.setBroadcast(true);
        } catch {
          // ignore
        }
      });
      this.udpDiscoveryListener = sock;
    } catch {
      // ignore UDP listener failures in restricted sandboxes
    }
  }

  public static stopLanDiscoveryListener(): void {
    if (this.udpDiscoveryListener) {
      try {
        this.udpDiscoveryListener.close();
      } catch {
        // ignore
      }
      this.udpDiscoveryListener = null;
    }
  }

  private static ensureOutboxListener(): void {
    if (this.outboxHookRegistered) return;
    this.outboxHookRegistered = true;
    syncEventBus.on('outbox-queued', (ev: SyncOutboxEvent) => {
      const cfg = SecureVaultService.getSyncConfig();
      if (cfg.syncMode !== 'LAN_ONLY' && cfg.syncMode !== 'HYBRID') return;
      if (cfg.lanRole === 'HOST' && this.server) {
        this.broadcastEventsToClients([ev], cfg.deviceId);
      } else if (cfg.lanRole === 'CLIENT' && this.clientConnected) {
        this.pushOutboxAsClient();
      }
    });
  }

  public static async startHost(
    portOverride?: number,
    dbOverride?: SQLiteConnection,
    enableUdpBeacon = true
  ): Promise<{ port: number; ips: string[] }> {
    await this.stopHost();
    this.ensureOutboxListener();
    this.hostDbOverride = dbOverride || null;

    const cfg = SecureVaultService.getSyncConfig();
    const targetPort = portOverride !== undefined ? portOverride : cfg.lanPort || 47820;

    const server = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      try {
        const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${this.hostPort}`);
        const liveCfg = SecureVaultService.getSyncConfig();
        const db = this.hostDbOverride || getDatabaseConnection();

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/pair') {
          const body = await this.readJsonBody(req);
          if (String(body.pairingPin || '').trim() !== String(liveCfg.lanPairingPin)) {
            res.statusCode = 401;
            res.end(JSON.stringify({ success: false, error: 'Invalid 6-digit Pairing PIN.' }));
            return;
          }
          const firm = db
            .prepare('SELECT firm_name, firm_state, firm_gstin_number FROM kb_firms WHERE firm_id = 1')
            .get() as any;
          let companyUuid = '';
          try {
            const uuidRow = db
              .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
              .get() as { setting_value?: string } | undefined;
            companyUuid = String(uuidRow?.setting_value || '').trim();
          } catch {}
          if (!companyUuid) {
            companyUuid = crypto.randomUUID();
            try {
              db.prepare(
                `INSERT INTO kb_settings (setting_key, setting_value)
                 VALUES ('company_uuid', ?)
                 ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
              ).run(companyUuid);
            } catch {}
          }

          const clientDevId = String(body.deviceId || 'unknown').trim();
          const clientDevName = String(body.deviceName || 'LAN Client').trim();
          if (Array.isArray(liveCfg.revokedDeviceIds) && liveCfg.revokedDeviceIds.includes(clientDevId)) {
            SecureVaultService.updateSyncConfig({
              revokedDeviceIds: liveCfg.revokedDeviceIds.filter((id) => id !== clientDevId),
            });
          }

          const clientIp = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
          this.upsertLanPeer(db, clientDevId, clientDevName, clientIp);
          syncEventBus.emit('peer-activity', {
            deviceId: clientDevId,
            deviceName: clientDevName,
            ip: clientIp,
            action: 'PAIRED',
          });
          syncEventBus.emit('status-changed');

          res.end(
            JSON.stringify({
              success: true,
              authToken: liveCfg.lanAuthToken,
              hostDeviceId: liveCfg.deviceId,
              hostDeviceName: liveCfg.deviceName,
              companyName: firm?.firm_name || 'Company',
              companyUuid,
              companyState: firm?.firm_state || '29-Karnataka',
              companyGstin: firm?.firm_gstin_number || '',
            })
          );
          return;
        }

        // Authenticate Bearer token for all data endpoints
        const authHeader = req.headers.authorization || '';
        const tokenParam = parsedUrl.searchParams.get('token') || '';
        const clientIdHeader = String(req.headers['x-device-id'] || parsedUrl.searchParams.get('deviceId') || '').trim();
        const suppliedToken = authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : tokenParam.trim();
        if (!suppliedToken || suppliedToken !== liveCfg.lanAuthToken) {
          res.statusCode = 403;
          res.end(JSON.stringify({ success: false, error: 'Unauthorized LAN Sync token.' }));
          return;
        }
        if (clientIdHeader && (liveCfg.revokedDeviceIds || []).includes(clientIdHeader)) {
          res.statusCode = 403;
          res.end(JSON.stringify({ success: false, error: 'Terminal access was revoked by Host PC. Re-pair with PIN.' }));
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/progress') {
          const body = await this.readJsonBody(req);
          syncEventBus.emit('transfer-progress', {
            direction: 'SEND',
            peerName: String(body.peerName || 'Terminal'),
            stage: String(body.stage || 'Syncing...'),
            percent: Number(body.percent || 0),
          });
          res.end(JSON.stringify({ success: true }));
          return;
        }

        if (req.method === 'GET' && parsedUrl.pathname === '/api/sync/bootstrap') {
          syncEventBus.emit('transfer-progress', {
            direction: 'SEND',
            peerName: 'LAN Terminal',
            stage: 'Exporting Company Snapshot',
            percent: 15,
          });
          const snapshot = SyncEngineService.exportFullCompanySnapshot(db);
          res.end(JSON.stringify({ success: true, snapshot }));
          return;
        }

        if (req.method === 'GET' && parsedUrl.pathname === '/api/sync/pull') {
          const sinceSeqRaw = parsedUrl.searchParams.get('sinceSeq');
          const since = parsedUrl.searchParams.get('since') || '';
          let events: SyncOutboxEvent[];
          if (sinceSeqRaw !== null && sinceSeqRaw !== '' && Number(sinceSeqRaw) > 0) {
            events = SyncEngineService.getEventsSinceSeq(Number(sinceSeqRaw), 500, db);
          } else {
            events = SyncEngineService.getEventsSince(since, 500, db);
          }
          const latestSeq = events.length > 0 ? Number(events[events.length - 1].outbox_id || 0) : Number(sinceSeqRaw || 0);
          res.end(JSON.stringify({ success: true, events, latestSeq }));
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/push') {
          const body = await this.readJsonBody(req);
          const events = Array.isArray(body.events) ? (body.events as SyncOutboxEvent[]) : [];
          const sourceIp = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
          const result = SyncEngineService.applyRemoteSyncBatch(
            events,
            {
              deviceId: body.sourceDeviceId || 'lan-client',
              deviceName: body.sourceDeviceName || 'LAN Client',
              ipAddress: sourceIp,
              transport: 'LAN',
            },
            db
          );
          if (result.applied > 0) {
            this.broadcastEventsToClients(events, body.sourceDeviceId);
          }
          res.end(JSON.stringify({ success: true, ...result }));
          return;
        }

        res.statusCode = 404;
        res.end(JSON.stringify({ success: false, error: 'Unknown LAN Sync route.' }));
      } catch (err: any) {
        res.statusCode = 500;
        res.end(JSON.stringify({ success: false, error: err?.message || 'Internal Host error' }));
      }
    });

    server.on('upgrade', (req, socket) => {
      try {
        const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${this.hostPort}`);
        if (parsedUrl.pathname !== '/ws/sync') {
          socket.destroy();
          return;
        }
        const liveCfg = SecureVaultService.getSyncConfig();
        const token = (parsedUrl.searchParams.get('token') || '').trim();
        if (!token || token !== liveCfg.lanAuthToken) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }

        const clientDeviceId = parsedUrl.searchParams.get('deviceId') || crypto.randomUUID();
        if ((liveCfg.revokedDeviceIds || []).includes(clientDeviceId)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }

        const key = req.headers['sec-websocket-key'];
        if (!key || typeof key !== 'string') {
          socket.destroy();
          return;
        }
        const accept = crypto
          .createHash('sha1')
          .update(key + WS_GUID)
          .digest('base64');

        socket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
        );

        const clientDeviceName = parsedUrl.searchParams.get('deviceName') || 'Counter Terminal';
        const clientIp = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
        const clientId = `${clientDeviceId}:${crypto.randomBytes(4).toString('hex')}`;

        const clientObj: ConnectedWsClient = {
          id: clientId,
          deviceId: clientDeviceId,
          deviceName: clientDeviceName,
          ip: clientIp,
          socket,
          connectedAtUtc: new Date().toISOString(),
        };
        this.hostClients.set(clientId, clientObj);
        const db = this.hostDbOverride || getDatabaseConnection();
        this.upsertLanPeer(db, clientDeviceId, clientDeviceName, clientIp);
        syncEventBus.emit('peer-activity', {
          deviceId: clientDeviceId,
          deviceName: clientDeviceName,
          ip: clientIp,
          action: 'CONNECTED',
        });
        syncEventBus.emit('status-changed');

        attachWsFrameParser(
          socket,
          (text) => {
            try {
              const msg = JSON.parse(text);
              if (msg?.type === 'PING') {
                if (!socket.destroyed) {
                  socket.write(encodeWsTextFrame(JSON.stringify({ type: 'PONG', ts: msg.ts }), false));
                }
              } else if (msg?.type === 'PUSH_EVENTS' && Array.isArray(msg.events)) {
                const targetDb = this.hostDbOverride || getDatabaseConnection();
                const res = SyncEngineService.applyRemoteSyncBatch(
                  msg.events,
                  {
                    deviceId: msg.sourceDeviceId || clientDeviceId,
                    deviceName: msg.sourceDeviceName || clientDeviceName,
                    ipAddress: clientIp,
                    transport: 'LAN',
                  },
                  targetDb
                );
                if (!socket.destroyed) {
                  socket.write(
                    encodeWsTextFrame(
                      JSON.stringify({
                        type: 'ACK_EVENTS',
                        eventUuids: msg.events.map((e: SyncOutboxEvent) => e.event_uuid),
                        ...res,
                      }),
                      false
                    )
                  );
                }
                if (res.applied > 0) {
                  this.broadcastEventsToClients(msg.events, clientDeviceId);
                }
              }
            } catch {
              // ignore malformed message
            }
          },
          () => {
            this.hostClients.delete(clientId);
            syncEventBus.emit('status-changed');
          }
        );
      } catch {
        socket.destroy();
      }
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(targetPort, '0.0.0.0', () => {
        const addr = server.address();
        this.hostPort = typeof addr === 'object' && addr ? addr.port : targetPort;
        this.server = server;
        resolve();
      });
    });

    if (enableUdpBeacon) {
      this.startHostUdpBeacon();
    }
    syncEventBus.emit('status-changed');
    return { port: this.hostPort, ips: this.getLocalIpv4Addresses() };
  }

  private static startHostUdpBeacon(): void {
    try {
      const sock = dgram.createSocket('udp4');
      sock.bind(() => {
        try {
          sock.setBroadcast(true);
        } catch {
          // ignore
        }
      });
      this.udpBroadcastSocket = sock;

      const sendBeacon = () => {
        if (!this.udpBroadcastSocket || !this.server) return;
        const cfg = SecureVaultService.getSyncConfig();
        let companyName = 'Company';
        let companyUuid = '';
        let gstin = '';
        try {
          if (this.hostDbOverride || hasActiveDatabaseConnection()) {
            const db = this.hostDbOverride || getDatabaseConnection();
            const row = db.prepare('SELECT firm_name, firm_gstin_number FROM kb_firms WHERE firm_id = 1').get() as any;
            if (row?.firm_name) companyName = row.firm_name;
            if (row?.firm_gstin_number) gstin = row.firm_gstin_number;
            const uuidRow = db
              .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
              .get() as any;
            if (uuidRow?.setting_value) companyUuid = String(uuidRow.setting_value);
          }
        } catch {
          // ignore
        }
        const payload = Buffer.from(
          JSON.stringify({
            magic: 'BGS_SYNC_HOST_V1',
            deviceId: cfg.deviceId,
            deviceName: cfg.deviceName,
            port: this.hostPort,
            companyName,
            companyUuid,
            gstin,
          }),
          'utf-8'
        );
        try {
          this.udpBroadcastSocket.send(payload, 0, payload.length, UDP_DISCOVERY_PORT, '255.255.255.255');
        } catch {
          // ignore broadcast failure
        }
      };

      sendBeacon();
      this.udpBroadcastTimer = setInterval(sendBeacon, 3000);
    } catch {
      // ignore UDP beacon errors
    }
  }

  public static async stopHost(): Promise<void> {
    if (this.udpBroadcastTimer) {
      clearInterval(this.udpBroadcastTimer);
      this.udpBroadcastTimer = null;
    }
    if (this.udpBroadcastSocket) {
      try {
        this.udpBroadcastSocket.close();
      } catch {
        // ignore
      }
      this.udpBroadcastSocket = null;
    }
    for (const c of this.hostClients.values()) {
      try {
        c.socket.destroy();
      } catch {
        // ignore
      }
    }
    this.hostClients.clear();
    if (this.server) {
      const srv = this.server;
      this.server = null;
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    syncEventBus.emit('status-changed');
  }

  public static broadcastEventsToClients(events: SyncOutboxEvent[], excludeDeviceId?: string): void {
    if (!this.server || events.length === 0) return;
    const cfg = SecureVaultService.getSyncConfig();
    const frame = encodeWsTextFrame(
      JSON.stringify({
        type: 'SYNC_EVENTS',
        sourceDeviceId: cfg.deviceId,
        sourceDeviceName: cfg.deviceName,
        events,
      }),
      false
    );

    const db = this.hostDbOverride || getDatabaseConnection();
    let delivered = false;
    for (const client of this.hostClients.values()) {
      if (excludeDeviceId && client.deviceId === excludeDeviceId) continue;
      if (!client.socket.destroyed) {
        client.socket.write(frame);
        delivered = true;
      }
    }
    if (delivered) {
      SyncEngineService.markOutboxSynced(
        'lan',
        events.map((e) => e.event_uuid),
        db
      );
    }
  }

  // =========================================================================
  // LAN Client Mode
  // =========================================================================

  public static async pairWithHost(
    hostIp: string,
    hostPort: number,
    pairingPin: string,
    runBootstrap = true,
    dbOverride?: SQLiteConnection,
    companyManager?: CompanyManager
  ): Promise<{ success: boolean; hostDeviceName?: string; companyUuid?: string; upsertedRows?: number; error?: string }> {
    const cfg = SecureVaultService.getSyncConfig();
    const pairRes = await fetch(`http://${hostIp}:${hostPort}/api/sync/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingPin: pairingPin.trim(),
        deviceId: cfg.deviceId,
        deviceName: cfg.deviceName,
      }),
    });
    const pairJson = (await pairRes.json()) as any;
    if (!pairRes.ok || !pairJson.success || !pairJson.authToken) {
      return { success: false, error: pairJson.error || `Pairing failed (HTTP ${pairRes.status})` };
    }

    // Rule 5A: Isolate joined Host company into its own company_uuid workspace (never merge into unrelated company)
    let targetDb = dbOverride;
    let targetDbPath: string | undefined;
    if (companyManager && pairJson.companyUuid) {
      const workspace = await companyManager.findOrCreateIsolatedWorkspaceForUuid({
        companyUuid: String(pairJson.companyUuid),
        companyName: String(pairJson.companyName || 'Synced Company'),
        state: String(pairJson.companyState || '29-Karnataka'),
        gstin: String(pairJson.companyGstin || ''),
        deviceRole: 'CLIENT',
      });
      targetDbPath = workspace.dbPath;
      targetDb = getDatabaseConnection();
    }

    SecureVaultService.updateSyncConfig({
      syncMode: cfg.syncMode === 'HYBRID' ? 'HYBRID' : 'LAN_ONLY',
      lanRole: 'CLIENT',
      pairedHostIp: hostIp,
      pairedHostPort: hostPort,
      pairedHostToken: pairJson.authToken,
      pairedHostDeviceId: pairJson.hostDeviceId,
      pairedHostName: pairJson.hostDeviceName,
      pairedCompanyUuid: pairJson.companyUuid || cfg.pairedCompanyUuid,
      autoSyncOnStartup: cfg.autoSyncOnStartup ?? true,
    });

    // Always run full atomic snapshot bootstrap during Pair & Sync Full Company Data (Rule 5B)
    let upsertedRows = 0;
    if (runBootstrap !== false) {
      const bootRes = await this.pullBootstrapFromHost(targetDb, targetDbPath);
      if (!bootRes.success) {
        return { success: false, error: bootRes.error || 'Full company snapshot sync failed.' };
      }
      upsertedRows = bootRes.upsertedRows;
    }

    await this.connectClient(targetDb);
    return {
      success: true,
      hostDeviceName: pairJson.hostDeviceName,
      companyUuid: pairJson.companyUuid,
      upsertedRows,
    };
  }

  private static async notifyProgress(stage: string, percent: number): Promise<void> {
    const cfg = SecureVaultService.getSyncConfig();
    syncEventBus.emit('transfer-progress', {
      direction: 'RECEIVE',
      peerName: cfg.pairedHostName || 'Host PC',
      stage,
      percent,
    });
    if (cfg.pairedHostIp && cfg.pairedHostToken) {
      try {
        await fetch(`http://${cfg.pairedHostIp}:${cfg.pairedHostPort}/api/sync/progress`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.pairedHostToken}`,
            'x-device-id': cfg.deviceId,
          },
          body: JSON.stringify({
            peerName: cfg.deviceName,
            stage,
            percent,
          }),
        });
      } catch {
        // non-fatal progress telemetry failure
      }
    }
  }

  public static async pullBootstrapFromHost(
    dbOverride?: SQLiteConnection,
    targetDbPath?: string
  ): Promise<{ success: boolean; upsertedRows: number; error?: string }> {
    const cfg = SecureVaultService.getSyncConfig();
    if (!cfg.pairedHostIp || !cfg.pairedHostToken) {
      return { success: false, upsertedRows: 0, error: 'Host IP or pairing token missing.' };
    }
    await this.notifyProgress('Downloading Company Snapshot', 15);
    const res = await fetch(
      `http://${cfg.pairedHostIp}:${cfg.pairedHostPort}/api/sync/bootstrap`,
      {
        headers: {
          Authorization: `Bearer ${cfg.pairedHostToken}`,
          'x-device-id': cfg.deviceId,
        },
      }
    );
    const json = (await res.json()) as any;
    if (!res.ok || !json.success || !json.snapshot) {
      return { success: false, upsertedRows: 0, error: json.error || 'Bootstrap download failed.' };
    }

    const onStage = (stage: string, percent: number) => {
      void this.notifyProgress(stage, percent);
    };

    if (targetDbPath) {
      const applied = await SyncEngineService.applyFullCompanySnapshotAtomic(
        json.snapshot,
        targetDbPath,
        onStage
      );
      await this.notifyProgress('Sync Complete', 100);
      return { success: true, upsertedRows: applied.upsertedRows };
    }

    const db = dbOverride || this.clientDbOverride || getDatabaseConnection();
    const applied = SyncEngineService.applyFullCompanySnapshot(json.snapshot, db, onStage);
    await this.notifyProgress('Sync Complete', 100);
    return { success: true, upsertedRows: applied.upsertedRows };
  }

  public static async connectClient(dbOverride?: SQLiteConnection): Promise<void> {
    this.disconnectClient(false);
    this.ensureOutboxListener();
    if (dbOverride) this.clientDbOverride = dbOverride;

    const cfg = SecureVaultService.getSyncConfig();
    if (!cfg.pairedHostIp || !cfg.pairedHostToken) {
      this.clientError = 'Pair with a LAN Host PC first using Host IP & 6-digit PIN.';
      syncEventBus.emit('status-changed');
      return;
    }

    await new Promise<void>((resolve) => {
      const socket = net.connect(cfg.pairedHostPort || 47820, cfg.pairedHostIp);
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const wsKey = crypto.randomBytes(16).toString('base64');
      let handshakeDone = false;
      let handshakeBuf = '';

      socket.once('connect', () => {
        const pathUrl = `/ws/sync?token=${encodeURIComponent(cfg.pairedHostToken || '')}&deviceId=${encodeURIComponent(cfg.deviceId)}&deviceName=${encodeURIComponent(cfg.deviceName)}`;
        socket.write(
          `GET ${pathUrl} HTTP/1.1\r\n` +
            `Host: ${cfg.pairedHostIp}:${cfg.pairedHostPort}\r\n` +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            `Sec-WebSocket-Key: ${wsKey}\r\n` +
            'Sec-WebSocket-Version: 13\r\n\r\n'
        );
      });

      const onInitialData = (chunk: Buffer) => {
        if (handshakeDone) return;
        handshakeBuf += chunk.toString('utf-8');
        const headerEnd = handshakeBuf.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;

        const headerPart = handshakeBuf.slice(0, headerEnd);
        if (!headerPart.startsWith('HTTP/1.1 101')) {
          this.clientError = 'Host rejected LAN WebSocket connection (check Pairing PIN).';
          this.clientConnected = false;
          socket.destroy();
          done();
          return;
        }

        handshakeDone = true;
        socket.removeListener('data', onInitialData);
        this.clientSocket = socket;
        this.clientConnected = true;
        this.clientError = null;
        syncEventBus.emit('status-changed');

        const remaining = Buffer.from(handshakeBuf.slice(headerEnd + 4), 'utf-8');
        attachWsFrameParser(
          socket,
          (text) => this.handleClientWsMessage(text),
          () => this.handleClientDisconnect()
        );
        if (remaining.length > 0) {
          socket.emit('data', remaining);
        }

        // Flush any offline pending outbox events & start heartbeat
        void this.pushOutboxAsClient();
        void this.pullCatchupAsClient();
        this.startClientHeartbeat();
        done();
      };

      socket.on('data', onInitialData);
      socket.on('error', (err) => {
        this.clientConnected = false;
        this.clientError = err.message;
        syncEventBus.emit('status-changed');
        done();
      });
    });
  }

  private static handleClientWsMessage(text: string): void {
    try {
      const msg = JSON.parse(text);
      const cfg = SecureVaultService.getSyncConfig();
      const db = this.clientDbOverride || getDatabaseConnection();
      if (msg?.type === 'PONG' && typeof msg.ts === 'number') {
        this.clientLatencyMs = Math.max(1, Date.now() - msg.ts);
        syncEventBus.emit('status-changed');
      } else if (msg?.type === 'ACK_EVENTS' && Array.isArray(msg.eventUuids)) {
        SyncEngineService.markOutboxSynced('lan', msg.eventUuids, db);
      } else if (msg?.type === 'SYNC_EVENTS' && Array.isArray(msg.events)) {
        SyncEngineService.applyRemoteSyncBatch(
          msg.events,
          {
            deviceId: msg.sourceDeviceId || cfg.pairedHostDeviceId || 'lan-host',
            deviceName: msg.sourceDeviceName || cfg.pairedHostName || 'LAN Host',
            ipAddress: cfg.pairedHostIp,
            transport: 'LAN',
          },
          db
        );
      }
    } catch {
      // ignore malformed frame
    }
  }

  private static handleClientDisconnect(): void {
    this.clientConnected = false;
    this.clientSocket = null;
    if (this.clientHeartbeatTimer) {
      clearInterval(this.clientHeartbeatTimer);
      this.clientHeartbeatTimer = null;
    }
    syncEventBus.emit('status-changed');

    const cfg = SecureVaultService.getSyncConfig();
    if (
      (cfg.syncMode === 'LAN_ONLY' || cfg.syncMode === 'HYBRID') &&
      cfg.lanRole === 'CLIENT' &&
      cfg.pairedHostIp &&
      !this.clientReconnectTimer
    ) {
      this.clientReconnectTimer = setTimeout(() => {
        this.clientReconnectTimer = null;
        void this.connectClient();
      }, 5000);
    }
  }

  private static startClientHeartbeat(): void {
    if (this.clientHeartbeatTimer) clearInterval(this.clientHeartbeatTimer);
    const sendPing = () => {
      if (this.clientSocket && !this.clientSocket.destroyed && this.clientConnected) {
        this.clientSocket.write(encodeWsTextFrame(JSON.stringify({ type: 'PING', ts: Date.now() }), true));
      }
    };
    sendPing();
    this.clientHeartbeatTimer = setInterval(sendPing, 5000);
  }

  public static async pushOutboxAsClient(dbOverride?: SQLiteConnection): Promise<number> {
    const db = dbOverride || this.clientDbOverride || getDatabaseConnection();
    const cfg = SecureVaultService.getSyncConfig();
    const pending = SyncEngineService.getPendingOutboxEvents('lan', 200, db);
    if (pending.length === 0) return 0;

    if (this.clientSocket && !this.clientSocket.destroyed && this.clientConnected) {
      this.clientSocket.write(
        encodeWsTextFrame(
          JSON.stringify({
            type: 'PUSH_EVENTS',
            sourceDeviceId: cfg.deviceId,
            sourceDeviceName: cfg.deviceName,
            events: pending,
          }),
          true
        )
      );
      return pending.length;
    }

    if (cfg.pairedHostIp && cfg.pairedHostToken) {
      const res = await fetch(`http://${cfg.pairedHostIp}:${cfg.pairedHostPort}/api/sync/push`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.pairedHostToken}`,
        },
        body: JSON.stringify({
          sourceDeviceId: cfg.deviceId,
          sourceDeviceName: cfg.deviceName,
          events: pending,
        }),
      });
      if (res.ok) {
        SyncEngineService.markOutboxSynced(
          'lan',
          pending.map((p) => p.event_uuid),
          db
        );
        return pending.length;
      }
    }
    return 0;
  }

  public static async pullCatchupAsClient(dbOverride?: SQLiteConnection): Promise<number> {
    const cfg = SecureVaultService.getSyncConfig();
    if (!cfg.pairedHostIp || !cfg.pairedHostToken) return 0;
    const db = dbOverride || this.clientDbOverride || getDatabaseConnection();
    const since = cfg.lastSuccessfulSyncUtc || '';
    const sinceSeq = Number(cfg.lastSyncedSeq || 0);
    try {
      const qs = new URLSearchParams();
      if (since) qs.set('since', since);
      if (sinceSeq > 0) qs.set('sinceSeq', String(sinceSeq));
      const res = await fetch(
        `http://${cfg.pairedHostIp}:${cfg.pairedHostPort}/api/sync/pull?${qs.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${cfg.pairedHostToken}`,
            'x-device-id': cfg.deviceId,
          },
        }
      );
      const json = (await res.json()) as any;
      if (res.ok && json.success && Array.isArray(json.events)) {
        let appliedCount = 0;
        if (json.events.length > 0) {
          const applied = SyncEngineService.applyRemoteSyncBatch(
            json.events,
            {
              deviceId: cfg.pairedHostDeviceId || 'lan-host',
              deviceName: cfg.pairedHostName || 'LAN Host',
              ipAddress: cfg.pairedHostIp,
              transport: 'LAN',
            },
            db
          );
          appliedCount = applied.applied;
        }
        if (Number(json.latestSeq || 0) > sinceSeq) {
          SecureVaultService.updateSyncConfig({ lastSyncedSeq: Number(json.latestSeq) });
        }
        return appliedCount;
      }
    } catch {
      // ignore catchup error if offline
    }
    return 0;
  }

  public static revokeClientAccess(deviceId: string, conn?: SQLiteConnection): void {
    const cleanId = String(deviceId || '').trim();
    if (!cleanId) return;
    const cfg = SecureVaultService.getSyncConfig();
    const existingRevoked = new Set(cfg.revokedDeviceIds || []);
    existingRevoked.add(cleanId);
    SecureVaultService.updateSyncConfig({
      revokedDeviceIds: Array.from(existingRevoked),
    });

    for (const [key, client] of this.hostClients.entries()) {
      if (client.deviceId === cleanId) {
        try {
          client.socket.destroy();
        } catch {}
        this.hostClients.delete(key);
      }
    }

    try {
      const db = conn || this.hostDbOverride || (hasActiveDatabaseConnection() ? getDatabaseConnection() : null);
      db?.prepare(`UPDATE sync_peer_devices SET status = 'REVOKED' WHERE device_id = ?`).run(cleanId);
    } catch {}

    syncEventBus.emit('status-changed');
  }

  public static getActiveConnectedClientIds(): string[] {
    return Array.from(new Set(Array.from(this.hostClients.values()).map((c) => c.deviceId)));
  }

  public static disconnectClient(clearReconnect = true): void {
    if (clearReconnect && this.clientReconnectTimer) {
      clearTimeout(this.clientReconnectTimer);
      this.clientReconnectTimer = null;
    }
    if (this.clientHeartbeatTimer) {
      clearInterval(this.clientHeartbeatTimer);
      this.clientHeartbeatTimer = null;
    }
    if (this.clientSocket) {
      try {
        this.clientSocket.destroy();
      } catch {
        // ignore
      }
      this.clientSocket = null;
    }
    this.clientConnected = false;
    this.clientLatencyMs = null;
    syncEventBus.emit('status-changed');
  }

  public static getLanRuntimeState(): {
    hostRunning: boolean;
    hostIps: string[];
    connectedClientsCount: number;
    clientConnected: boolean;
    clientLatencyMs: number | null;
    clientError: string | null;
  } {
    return {
      hostRunning: Boolean(this.server),
      hostIps: this.server ? this.getLocalIpv4Addresses() : [],
      connectedClientsCount: this.hostClients.size,
      clientConnected: this.clientConnected,
      clientLatencyMs: this.clientLatencyMs,
      clientError: this.clientError,
    };
  }

  private static upsertLanPeer(
    db: SQLiteConnection,
    deviceId: string,
    deviceName: string,
    ipAddress: string
  ): void {
    try {
      const nowUtc = new Date().toISOString();
      const existing = db
        .prepare('SELECT device_id FROM sync_peer_devices WHERE device_id = ?')
        .get(deviceId);
      if (existing) {
        db.prepare(
          `UPDATE sync_peer_devices SET device_name = ?, ip_address = ?, transport = 'LAN', last_seen_utc = ?, status = 'ONLINE' WHERE device_id = ?`
        ).run(deviceName, ipAddress, nowUtc, deviceId);
      } else {
        db.prepare(
          `INSERT INTO sync_peer_devices (device_id, device_name, role_label, ip_address, transport, last_seen_utc, events_received, events_sent, status)
           VALUES (?, ?, 'LAN Terminal', ?, 'LAN', ?, 0, 0, 'ONLINE')`
        ).run(deviceId, deviceName, ipAddress, nowUtc);
      }
    } catch {
      // ignore
    }
  }

  private static readJsonBody(req: http.IncomingMessage): Promise<any> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf-8');
          resolve(text ? JSON.parse(text) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }
}
