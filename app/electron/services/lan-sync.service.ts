import fs from 'fs';
import http from 'http';
import net from 'net';
import type { Duplex } from 'stream';
import dgram from 'dgram';
import crypto from 'crypto';
import os from 'os';
import zlib from 'zlib';
import { getDatabaseConnection, hasActiveDatabaseConnection, SQLiteConnection } from '../db/connection';
import { CompanyManager } from '../main/company-manager';
import { SecureVaultService } from './secure-vault.service';
import { SecurityService } from './security.service';
import { DeviceIdentityService } from '../main/device-identity';
import { SyncEngineService, syncEventBus } from './sync-engine.service';
import { DiscoveredLanHost, SyncOutboxEvent } from '../../src/types/sync';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const UDP_DISCOVERY_PORT = 47821;
const VIRTUAL_ADAPTER_RE = /loopback|vethernet|wsl|hyper-v|docker|tailscale|zerotier|vmware|virtualbox/i;

/**
 * Unwraps Node 22 / undici generic "fetch failed" errors to expose real network cause codes.
 */
export function formatLanFetchError(err: any, hostIp: string, hostPort: number): string {
  const code = String(err?.cause?.code || err?.code || '').toUpperCase();
  const name = String(err?.name || '');
  const baseMsg = String(err?.message || 'Network error');

  if (code === 'ECONNREFUSED') {
    return `Connection refused by ${hostIp}:${hostPort}. Make sure the Host PC app is open and Host Mode is enabled.`;
  }
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || name === 'AbortError') {
    return `Connection timed out reaching ${hostIp}:${hostPort}. Check that the Host IP hasn't changed and Windows Firewall allows TCP ${hostPort}.`;
  }
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return `Host ${hostIp} is unreachable. Verify both PCs are on the same Wi-Fi/LAN network.`;
  }
  if (code === 'UND_ERR_HEADERS_TIMEOUT' || code === 'UND_ERR_BODY_TIMEOUT' || code === 'ECONNRESET') {
    return `Host ${hostIp} took too long or dropped the connection during transfer. Please retry.`;
  }
  return code ? `${baseMsg} (${code})` : baseMsg;
}

/** Computes an IPv4 directed subnet broadcast address from an IP and dotted netmask. */
export function computeDirectedBroadcast(ip: string, netmask: string): string | null {
  const ipParts = String(ip || '').trim().split('.').map(Number);
  const maskParts = String(netmask || '').trim().split('.').map(Number);
  if (ipParts.length !== 4 || maskParts.length !== 4) return null;
  if ([...ipParts, ...maskParts].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;

  const ipInt =
    (((ipParts[0] << 24) | (ipParts[1] << 16) | (ipParts[2] << 8) | ipParts[3]) >>> 0);
  const maskInt =
    (((maskParts[0] << 24) | (maskParts[1] << 16) | (maskParts[2] << 8) | maskParts[3]) >>> 0);
  const bcastInt = (ipInt | (~maskInt >>> 0)) >>> 0;

  return [
    (bcastInt >>> 24) & 0xff,
    (bcastInt >>> 16) & 0xff,
    (bcastInt >>> 8) & 0xff,
    bcastInt & 0xff,
  ].join('.');
}

/** Returns deduplicated directed subnet broadcast IPs for active non-virtual IPv4 NICs + 255.255.255.255. */
export function getDirectedBroadcastAddresses(): string[] {
  const targets = new Set<string>(['255.255.255.255']);
  const nets = os.networkInterfaces();
  for (const [ifaceName, entries] of Object.entries(nets)) {
    if (!entries || VIRTUAL_ADAPTER_RE.test(ifaceName)) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal || !info.netmask) continue;
      const bcast = computeDirectedBroadcast(info.address, info.netmask);
      if (bcast) targets.add(bcast);
    }
  }
  return Array.from(targets);
}

interface ConnectedClient {
  connId: string;
  deviceId: string;
  deviceName: string;
  ip: string;
  socket: Duplex | null;
  transport: 'WS' | 'HTTP';
  connectedAtUtc: string;
  lastPingAt: number;
}

const WS_STALE_TIMEOUT_MS = 25_000;
const LAN_HYSTERESIS_MS = 20_000;
const STATUS_EMIT_DEBOUNCE_MS = 1000;
const HOST_SWEEP_INTERVAL_MS = 10_000;
const CLIENT_HTTP_FALLBACK_INTERVAL_MS = 5_000;
const CLIENT_RECONNECT_BACKOFF_MS = [2_000, 3_500, 5_000];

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
  onClose: () => void,
  onPong?: (payload: Buffer) => void,
  maskOutgoing = false
): void {
  let buffer = Buffer.alloc(0);
  let fragmentChunks: Buffer[] = [];
  let collectingFragments = false;
  let closed = false;

  const safeClose = () => {
    if (closed) return;
    closed = true;
    onClose();
  };

  socket.on('data', (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const byte1 = buffer[0];
      const byte2 = buffer[1];
      const isFin = (byte1 & 0x80) !== 0;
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
        try {
          if (!socket.destroyed) socket.end();
        } catch {}
        safeClose();
        return;
      } else if (opcode === 0x9) {
        // Ping -> reply Pong & mark active
        try {
          if (!socket.destroyed) {
            socket.write(encodeWsControlFrame(0x0a, payload.subarray(0, 125), maskOutgoing));
          }
        } catch {}
        onPong?.(payload);
      } else if (opcode === 0x0a) {
        // Pong frame
        onPong?.(payload);
      } else if (opcode === 0x1 || opcode === 0x0) {
        if (opcode === 0x1 && !isFin) {
          fragmentChunks = [Buffer.from(payload)];
          collectingFragments = true;
        } else if (opcode === 0x0 && collectingFragments) {
          fragmentChunks.push(Buffer.from(payload));
          if (isFin) {
            const fullBuf = Buffer.concat(fragmentChunks);
            fragmentChunks = [];
            collectingFragments = false;
            try {
              onMessage(fullBuf.toString('utf-8'));
            } catch {
              // Ignore malformed WS text
            }
          }
        } else if (isFin) {
          fragmentChunks = [];
          collectingFragments = false;
          try {
            onMessage(payload.toString('utf-8'));
          } catch {
            // Ignore malformed WS text
          }
        }
      }
    }
  });

  socket.on('close', safeClose);
  socket.on('error', safeClose);
}

export class LanSyncService {
  private static server: http.Server | null = null;
  private static hostPort = 47820;
  private static connectedClientsByDeviceId: Map<string, ConnectedClient> = new Map();
  private static hostDbOverride: SQLiteConnection | null = null;
  private static hostSweepTimer: NodeJS.Timeout | null = null;
  private static udpBroadcastSocket: dgram.Socket | null = null;
  private static udpBroadcastTimer: NodeJS.Timeout | null = null;

  private static clientSocket: net.Socket | null = null;
  private static clientConnected = false;
  private static clientLatencyMs: number | null = null;
  private static clientError: string | null = null;
  private static lanLastSyncUtc: string | null = null;
  private static clientLastPongAt = 0;
  private static clientLastLanSuccessAt = 0;
  private static statusEmitDebounceTimer: NodeJS.Timeout | null = null;
  private static clientReconnectAttempts = 0;
  private static clientConnecting = false;
  private static clientHttpSyncInFlight = false;
  private static clientReconnectTimer: NodeJS.Timeout | null = null;
  private static clientHeartbeatTimer: NodeJS.Timeout | null = null;
  private static clientHttpSyncTimer: NodeJS.Timeout | null = null;
  private static clientDbOverride: SQLiteConnection | null = null;
  private static udpDiscoveryListener: dgram.Socket | null = null;
  private static discoveredHosts: Map<string, DiscoveredLanHost> = new Map();
  private static outboxHookRegistered = false;
  private static isBootstrapping = false;
  private static clientProgressSeq = 0;
  private static activeHostBootstrapByDeviceId: Map<
    string,
    { peerName: string; maxPercent: number; lastSeq: number; updatedAt: number }
  > = new Map();

  private static getHostSecurityPolicyRow(db?: SQLiteConnection | null): Record<string, any> | null {
    if (!db || !db.isOpen()) return null;
    try {
      const row = db
        .prepare('SELECT * FROM company_security_policy WHERE is_deleted = 0 ORDER BY firm_id ASC LIMIT 1')
        .get() as Record<string, any> | undefined;
      return row || null;
    } catch {
      return null;
    }
  }

  private static scheduleStatusChangedEmit(): void {
    if (this.statusEmitDebounceTimer) {
      clearTimeout(this.statusEmitDebounceTimer);
    }
    this.statusEmitDebounceTimer = setTimeout(() => {
      this.statusEmitDebounceTimer = null;
      syncEventBus.emit('status-changed');
    }, STATUS_EMIT_DEBOUNCE_MS);
  }

  private static clearHostBootstrapProgress(deviceId?: string, peerNameFallback?: string): void {
    if (deviceId) {
      const existing = this.activeHostBootstrapByDeviceId.get(deviceId);
      if (!existing) return;
      this.activeHostBootstrapByDeviceId.delete(deviceId);
      syncEventBus.emit('transfer-progress', {
        direction: 'SEND',
        peerName: existing.peerName || peerNameFallback || 'LAN Terminal',
        stage: 'idle',
        percent: 100,
        cleared: true,
        idle: true,
      });
      return;
    }

    if (this.activeHostBootstrapByDeviceId.size > 0) {
      const first = Array.from(this.activeHostBootstrapByDeviceId.values())[0];
      this.activeHostBootstrapByDeviceId.clear();
      syncEventBus.emit('transfer-progress', {
        direction: 'SEND',
        peerName: first?.peerName || peerNameFallback || 'LAN Terminal',
        stage: 'idle',
        percent: 100,
        cleared: true,
        idle: true,
      });
    }
  }

  private static resolveHostDb(dbOverride?: SQLiteConnection): SQLiteConnection | null {
    if (dbOverride && dbOverride.isOpen()) return dbOverride;
    if (this.hostDbOverride) {
      if (this.hostDbOverride.isOpen()) return this.hostDbOverride;
      this.hostDbOverride = null;
    }
    return hasActiveDatabaseConnection() ? getDatabaseConnection() : null;
  }

  private static resolveClientDb(dbOverride?: SQLiteConnection): SQLiteConnection | null {
    if (dbOverride && dbOverride.isOpen()) return dbOverride;
    if (this.clientDbOverride) {
      if (this.clientDbOverride.isOpen()) return this.clientDbOverride;
      this.clientDbOverride = null;
    }
    return hasActiveDatabaseConnection() ? getDatabaseConnection() : null;
  }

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
      sock.on('error', (err) => {
        console.warn('[LAN-Sync] UDP discovery listener error:', err?.message || err);
      });
      sock.bind(UDP_DISCOVERY_PORT, () => {
        try {
          sock.setBroadcast(true);
        } catch (err: any) {
          console.warn('[LAN-Sync] Failed to enable UDP broadcast on listener:', err?.message || err);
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
      if (this.isBootstrapping) return;
      const cfg = SecureVaultService.getSyncConfig();
      if (cfg.syncMode !== 'LAN_ONLY' && cfg.syncMode !== 'HYBRID') return;
      if (cfg.lanRole === 'HOST' && this.server) {
        this.broadcastEventsToClients([ev], cfg.deviceId);
      } else if (cfg.lanRole === 'CLIENT' && this.clientConnected) {
        void this.pushOutboxAsClient();
      }
    });
  }

  private static upsertConnectedTerminal(params: {
    deviceId: string;
    deviceName?: string;
    ip?: string;
    socket?: Duplex | null;
    connId?: string;
    transport?: 'WS' | 'HTTP';
  }): { isNewDevice: boolean; connId: string } {
    const cleanId = String(params.deviceId || '').trim();
    const myCfg = SecureVaultService.getSyncConfig();
    if (!cleanId || cleanId === myCfg.deviceId || (myCfg.revokedDeviceIds || []).includes(cleanId)) {
      return { isNewDevice: false, connId: '' };
    }

    const nowMs = Date.now();
    const existing = this.connectedClientsByDeviceId.get(cleanId);
    const nextConnId = params.connId || existing?.connId || crypto.randomBytes(4).toString('hex');

    if (params.socket && existing?.socket && existing.socket !== params.socket) {
      try {
        existing.socket.destroy();
      } catch {
        // ignore superseded socket teardown error
      }
    }

    const activeWs =
      params.socket !== undefined
        ? params.socket
        : existing?.socket && !existing.socket.destroyed
          ? existing.socket
          : null;

    const record: ConnectedClient = {
      connId: nextConnId,
      deviceId: cleanId,
      deviceName: String(params.deviceName || existing?.deviceName || 'LAN Terminal').trim() || 'LAN Terminal',
      ip: String(params.ip || existing?.ip || '').replace(/^::ffff:/, ''),
      socket: activeWs,
      transport: activeWs && !activeWs.destroyed ? 'WS' : params.transport || 'HTTP',
      connectedAtUtc: existing?.connectedAtUtc || new Date(nowMs).toISOString(),
      lastPingAt: nowMs,
    };

    this.connectedClientsByDeviceId.set(cleanId, record);
    return { isNewDevice: !existing, connId: nextConnId };
  }

  private static startHostSweepTimer(): void {
    if (this.hostSweepTimer) clearInterval(this.hostSweepTimer);
    this.hostSweepTimer = setInterval(() => {
      if (!this.server) return;
      const now = Date.now();
      let changed = false;

      // Auto-expire orphaned bootstrap progress bars on Host if no update arrived for 12s
      for (const [devId, prog] of this.activeHostBootstrapByDeviceId.entries()) {
        if (now - prog.updatedAt > 12_000) {
          this.clearHostBootstrapProgress(devId, prog.peerName);
        }
      }

      for (const [devId, client] of this.connectedClientsByDeviceId.entries()) {
        // Suppress idle watchdog teardown while client is actively bootstrapping a snapshot
        if (this.activeHostBootstrapByDeviceId.has(devId)) {
          client.lastPingAt = now;
        }
        if (now - client.lastPingAt > WS_STALE_TIMEOUT_MS) {
          if (client.socket && !client.socket.destroyed) {
            try {
              client.socket.destroy();
            } catch {
              // ignore
            }
          }
          this.connectedClientsByDeviceId.delete(devId);
          try {
            const db = this.resolveHostDb();
            db?.prepare("UPDATE sync_peer_devices SET status = 'OFFLINE' WHERE device_id = ?").run(devId);
          } catch {
            // ignore
          }
          changed = true;
          continue;
        }

        if (client.socket && !client.socket.destroyed) {
          try {
            client.socket.write(encodeWsControlFrame(0x09, Buffer.from(String(now)), false));
          } catch {
            try {
              client.socket.destroy();
            } catch {}
            this.connectedClientsByDeviceId.delete(devId);
            changed = true;
          }
        }
      }

      if (changed) {
        syncEventBus.emit('status-changed');
      }
    }, HOST_SWEEP_INTERVAL_MS);
  }

  public static async startHost(
    portOverride?: number,
    dbOverride?: SQLiteConnection,
    enableUdpBeacon = true
  ): Promise<{ port: number; ips: string[] }> {
    this.ensureOutboxListener();
    const cfg = SecureVaultService.getSyncConfig();
    const targetPort = portOverride !== undefined ? portOverride : cfg.lanPort || 47820;
    const nextDbOverride = dbOverride || null;

    // Keep the running LAN Host & connected terminals uninterrupted across LAN_ONLY <-> HYBRID switches
    if (this.server && this.server.listening && this.hostPort === targetPort && this.hostDbOverride === nextDbOverride) {
      if (enableUdpBeacon && !this.udpBroadcastTimer) {
        this.startHostUdpBeacon();
      }
      this.startHostSweepTimer();
      syncEventBus.emit('status-changed');
      return { port: this.hostPort, ips: this.getLocalIpv4Addresses() };
    }

    await this.stopHost();
    this.hostDbOverride = nextDbOverride;

    const server = http.createServer(async (req, res) => {
      res.setHeader('Content-Type', 'application/json');
      try {
        const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${this.hostPort}`);
        const liveCfg = SecureVaultService.getSyncConfig();

        if (req.method === 'GET' && (parsedUrl.pathname === '/health' || parsedUrl.pathname === '/api/sync/health')) {
          res.end(
            JSON.stringify({
              ok: true,
              service: 'bgs-lan-sync',
              deviceId: liveCfg.deviceId,
              deviceName: liveCfg.deviceName,
              port: this.hostPort,
              hostIps: this.getLocalIpv4Addresses(),
              connectedClientsCount: this.connectedClientsByDeviceId.size,
              timestampUtc: new Date().toISOString(),
            })
          );
          return;
        }

        const db = this.resolveHostDb();
        if (!db) {
          res.statusCode = 503;
          res.end(JSON.stringify({ success: false, error: 'Host company database not initialized yet.' }));
          return;
        }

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
        const clientNameHeader = String(req.headers['x-device-name'] || parsedUrl.searchParams.get('deviceName') || '').trim();
        const suppliedToken = authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : tokenParam.trim();
        if (!suppliedToken || suppliedToken !== liveCfg.lanAuthToken) {
          res.statusCode = 403;
          res.end(JSON.stringify({ success: false, error: 'Unauthorized LAN Sync token.' }));
          return;
        }
        if (clientIdHeader) {
          const policy = SecurityService.getCompanySecurityPolicy(db);
          const policyRevoked = new Set(policy.revokedDeviceIds || []);
          const vaultRevoked = new Set(liveCfg.revokedDeviceIds || []);
          if (vaultRevoked.has(clientIdHeader) || policyRevoked.has(clientIdHeader)) {
            let activeCompUuid = String(liveCfg.pairedCompanyUuid || '');
            try {
              const uuidRow = db
                .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
                .get() as { setting_value?: string } | undefined;
              if (uuidRow?.setting_value) activeCompUuid = String(uuidRow.setting_value).trim();
            } catch {}
            res.statusCode = 403;
            res.end(
              JSON.stringify({
                success: false,
                revoked: true,
                companyUuid: activeCompUuid,
                error: 'REVOKED_AND_WIPED: Terminal access was revoked by Host PC. Local workspace will be wiped.',
              })
            );
            return;
          }
        }
        const requestIp = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
        if (clientIdHeader && clientIdHeader !== liveCfg.deviceId) {
          this.upsertConnectedTerminal({
            deviceId: clientIdHeader,
            deviceName: clientNameHeader || 'LAN Terminal',
            ip: requestIp,
            transport: 'HTTP',
          });
          this.upsertLanPeer(db, clientIdHeader, clientNameHeader || 'LAN Terminal', requestIp);
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/heartbeat') {
          if (clientIdHeader) {
            this.clearHostBootstrapProgress(clientIdHeader, clientNameHeader || 'LAN Terminal');
          }
          syncEventBus.emit('status-changed');
          res.end(
            JSON.stringify({
              success: true,
              serverTimeUtc: new Date().toISOString(),
              hostDeviceId: liveCfg.deviceId,
              hostDeviceName: liveCfg.deviceName,
              connectedClientsCount: this.connectedClientsByDeviceId.size,
              securityPolicy: this.getHostSecurityPolicyRow(db),
            })
          );
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/progress') {
          const body = await this.readJsonBody(req);
          const peerName = String(body.peerName || clientNameHeader || 'Terminal');
          const stage = String(body.stage || 'Syncing...');
          const percent = Number(body.percent || 0);
          const seq = Number(body.seq || 0);
          const isCleared = Boolean(body.cleared || body.idle || stage === 'idle' || percent >= 100);
          const key = clientIdHeader || peerName;

          if (clientIdHeader) {
            const curClient = this.connectedClientsByDeviceId.get(clientIdHeader);
            if (curClient) curClient.lastPingAt = Date.now();
          }

          if (isCleared) {
            this.activeHostBootstrapByDeviceId.delete(key);
            syncEventBus.emit('transfer-progress', {
              direction: 'SEND',
              peerName,
              stage: 'idle',
              percent: 100,
              cleared: true,
              idle: true,
            });
            res.end(JSON.stringify({ success: true, cleared: true }));
            return;
          }

          const existingProg = this.activeHostBootstrapByDeviceId.get(key);
          // Drop stale out-of-order HTTP progress packets arriving behind a newer stage
          if (
            existingProg &&
            ((seq > 0 && existingProg.lastSeq > 0 && seq < existingProg.lastSeq) ||
              percent < existingProg.maxPercent)
          ) {
            existingProg.updatedAt = Date.now();
            res.end(JSON.stringify({ success: true, ignoredStale: true }));
            return;
          }

          this.activeHostBootstrapByDeviceId.set(key, {
            peerName,
            maxPercent: Math.max(existingProg?.maxPercent ?? 0, percent),
            lastSeq: Math.max(existingProg?.lastSeq ?? 0, seq),
            updatedAt: Date.now(),
          });

          syncEventBus.emit('transfer-progress', {
            direction: 'SEND',
            peerName,
            stage,
            percent,
          });
          res.end(JSON.stringify({ success: true }));
          return;
        }

        if (req.method === 'GET' && parsedUrl.pathname === '/api/sync/bootstrap') {
          const bootKey = clientIdHeader || 'lan-terminal';
          const bootName = clientNameHeader || 'LAN Terminal';
          if (clientIdHeader) {
            const curClient = this.connectedClientsByDeviceId.get(clientIdHeader);
            if (curClient) curClient.lastPingAt = Date.now();
          }
          this.activeHostBootstrapByDeviceId.set(bootKey, {
            peerName: bootName,
            maxPercent: 15,
            lastSeq: 0,
            updatedAt: Date.now(),
          });
          syncEventBus.emit('transfer-progress', {
            direction: 'SEND',
            peerName: bootName,
            stage: 'Exporting Company Snapshot',
            percent: 15,
          });
          try {
            res.setTimeout(180_000);
            const snapshot = SyncEngineService.exportFullCompanySnapshot(db);
            const curProg = this.activeHostBootstrapByDeviceId.get(bootKey);
            if (curProg) curProg.updatedAt = Date.now();
            const rawBuf = Buffer.from(JSON.stringify({ success: true, snapshot }), 'utf-8');
            const acceptEnc = String(req.headers['accept-encoding'] || '');
            if (acceptEnc.includes('gzip') && rawBuf.byteLength > 4096) {
              zlib.gzip(rawBuf, (gzErr, gzBuf) => {
                if (gzErr || !gzBuf) {
                  res.setHeader('Content-Length', rawBuf.byteLength);
                  res.end(rawBuf);
                  return;
                }
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Content-Length', gzBuf.byteLength);
                res.end(gzBuf);
              });
            } else {
              res.setHeader('Content-Length', rawBuf.byteLength);
              res.end(rawBuf);
            }
          } catch (bootErr) {
            this.clearHostBootstrapProgress(bootKey, bootName);
            throw bootErr;
          }
          return;
        }

        if (req.method === 'GET' && (parsedUrl.pathname === '/api/sync/pull' || parsedUrl.pathname === '/api/sync/deltas')) {
          const hasSinceSeq = parsedUrl.searchParams.has('sinceSeq') || parsedUrl.searchParams.has('since');
          const sinceSeqRaw = parsedUrl.searchParams.get('sinceSeq');
          const since = parsedUrl.searchParams.get('since') || '';
          let events: SyncOutboxEvent[];
          if (sinceSeqRaw !== null && sinceSeqRaw !== '') {
            events = SyncEngineService.getEventsSinceSeq(Number(sinceSeqRaw), 500, db);
          } else if (hasSinceSeq) {
            events = SyncEngineService.getEventsSince(since, 500, db);
          } else {
            events = SyncEngineService.getEventsSinceSeq(0, 500, db);
          }
          const latestSeq =
            events.length > 0 ? Number(events[events.length - 1].outbox_id || 0) : Number(sinceSeqRaw || 0);
          if (events.length > 0) {
            this.lanLastSyncUtc = new Date().toISOString();
          }
          res.end(JSON.stringify({ success: true, events, latestSeq, securityPolicy: this.getHostSecurityPolicyRow(db) }));
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/push') {
          const body = await this.readJsonBody(req);
          const events = Array.isArray(body.events) ? (body.events as SyncOutboxEvent[]) : [];
          const sourceDevId = String(body.sourceDeviceId || clientIdHeader || '').trim();
          const sourceDevName = String(body.sourceDeviceName || clientNameHeader || 'LAN Client').trim();
          if (sourceDevId) {
            this.clearHostBootstrapProgress(sourceDevId, sourceDevName);
          }
          const result = SyncEngineService.applyRemoteSyncBatch(
            events,
            {
              deviceId: sourceDevId || 'lan-client',
              deviceName: sourceDevName,
              ipAddress: requestIp,
              transport: 'LAN',
            },
            db
          );
          if (sourceDevId && sourceDevId !== liveCfg.deviceId) {
            this.upsertConnectedTerminal({
              deviceId: sourceDevId,
              deviceName: sourceDevName,
              ip: requestIp,
              transport: 'HTTP',
            });
          }
          if (result.applied > 0) {
            this.lanLastSyncUtc = new Date().toISOString();
            this.broadcastEventsToClients(events, sourceDevId || undefined);
          }
          res.end(JSON.stringify({ success: true, ...result }));
          return;
        }

        if (req.method === 'POST' && parsedUrl.pathname === '/api/sync/exchange') {
          const body = await this.readJsonBody(req);
          const incoming = Array.isArray(body.events) ? (body.events as SyncOutboxEvent[]) : [];
          const sourceDevId = String(body.sourceDeviceId || clientIdHeader || '').trim();
          const sourceDevName = String(body.sourceDeviceName || clientNameHeader || 'LAN Client').trim();
          if (sourceDevId) {
            this.clearHostBootstrapProgress(sourceDevId, sourceDevName);
          }
          let pushRes = { applied: 0, skipped: 0, deferred: 0 };
          if (incoming.length > 0) {
            pushRes = SyncEngineService.applyRemoteSyncBatch(
              incoming,
              {
                deviceId: sourceDevId || 'lan-client',
                deviceName: sourceDevName,
                ipAddress: requestIp,
                transport: 'LAN',
              },
              db
            );
            if (pushRes.applied > 0) {
              this.broadcastEventsToClients(incoming, sourceDevId || undefined);
            }
          }
          if (sourceDevId && sourceDevId !== liveCfg.deviceId) {
            this.upsertConnectedTerminal({
              deviceId: sourceDevId,
              deviceName: sourceDevName,
              ip: requestIp,
              transport: 'HTTP',
            });
          }
          const sinceSeqVal = body.sinceSeq;
          const sinceUtcVal = String(body.since || '');
          const outgoing =
            sinceSeqVal !== undefined && sinceSeqVal !== null && sinceSeqVal !== ''
              ? SyncEngineService.getEventsSinceSeq(Number(sinceSeqVal), 500, db)
              : SyncEngineService.getEventsSince(sinceUtcVal, 500, db);
          const latestSeq =
            outgoing.length > 0
              ? Number(outgoing[outgoing.length - 1].outbox_id || 0)
              : Number(sinceSeqVal || 0);
          if (pushRes.applied > 0 || outgoing.length > 0) {
            this.lanLastSyncUtc = new Date().toISOString();
          }
          res.end(JSON.stringify({ success: true, ...pushRes, events: outgoing, latestSeq, securityPolicy: this.getHostSecurityPolicyRow(db) }));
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
        const upgradePolicyRevoked = new Set(SecurityService.getCompanySecurityPolicy().revokedDeviceIds || []);
        if ((liveCfg.revokedDeviceIds || []).includes(clientDeviceId) || upgradePolicyRevoked.has(clientDeviceId)) {
          socket.write('HTTP/1.1 403 Forbidden\r\nX-BGS-Revoked: 1\r\n\r\n');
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

        const clientDeviceName = (parsedUrl.searchParams.get('deviceName') || 'Counter Terminal').trim();
        const clientIp = req.socket.remoteAddress?.replace(/^::ffff:/, '') || '';
        const { connId } = this.upsertConnectedTerminal({
          deviceId: clientDeviceId,
          deviceName: clientDeviceName,
          ip: clientIp,
          socket,
          transport: 'WS',
        });

        const db = this.resolveHostDb();
        if (db) {
          this.upsertLanPeer(db, clientDeviceId, clientDeviceName, clientIp);
        }
        syncEventBus.emit('peer-activity', {
          deviceId: clientDeviceId,
          deviceName: clientDeviceName,
          ip: clientIp,
          action: 'CONNECTED',
        });
        syncEventBus.emit('status-changed');

        const touchClient = () => {
          const cur = this.connectedClientsByDeviceId.get(clientDeviceId);
          if (cur && cur.connId === connId) {
            cur.lastPingAt = Date.now();
          }
        };

        attachWsFrameParser(
          socket,
          (text) => {
            touchClient();
            try {
              const msg = JSON.parse(text);
              if (msg?.type === 'PING' || msg?.type === 'HELLO' || msg?.type === 'HEARTBEAT') {
                this.clearHostBootstrapProgress(clientDeviceId, clientDeviceName);
                if (!socket.destroyed) {
                  const hostDb = this.resolveHostDb();
                  socket.write(
                    encodeWsTextFrame(
                      JSON.stringify({
                        type: 'PONG',
                        ts: msg.ts || Date.now(),
                        securityPolicy: this.getHostSecurityPolicyRow(hostDb),
                      }),
                      false
                    )
                  );
                }
              } else if (msg?.type === 'PUSH_EVENTS' && Array.isArray(msg.events)) {
                this.clearHostBootstrapProgress(clientDeviceId, clientDeviceName);
                const targetDb = this.resolveHostDb();
                if (!targetDb) return;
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
                  this.lanLastSyncUtc = new Date().toISOString();
                  this.broadcastEventsToClients(msg.events, clientDeviceId);
                }
              }
            } catch {
              // ignore malformed message
            }
          },
          () => {
            const cur = this.connectedClientsByDeviceId.get(clientDeviceId);
            if (cur && cur.connId === connId) {
              this.clearHostBootstrapProgress(clientDeviceId, clientDeviceName);
              const withinHysteresis = Date.now() - cur.lastPingAt < LAN_HYSTERESIS_MS;
              if (withinHysteresis) {
                cur.socket = null;
                cur.transport = 'HTTP';
              } else {
                this.connectedClientsByDeviceId.delete(clientDeviceId);
              }
              this.scheduleStatusChangedEmit();
            }
          },
          () => {
            touchClient();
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
        console.log(`[LAN-Sync] Host listening on 0.0.0.0:${this.hostPort} (IPs: ${this.getLocalIpv4Addresses().join(', ') || 'none'})`);
        resolve();
      });
    });

    this.startHostSweepTimer();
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
          const db = this.resolveHostDb();
          if (db) {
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
        const targets = getDirectedBroadcastAddresses();
        for (const targetIp of targets) {
          try {
            this.udpBroadcastSocket.send(payload, 0, payload.length, UDP_DISCOVERY_PORT, targetIp, (err) => {
              if (err && targetIp === '255.255.255.255') {
                console.warn(`[LAN-Sync] UDP beacon send failed (${targetIp}:${UDP_DISCOVERY_PORT}):`, err.message);
              }
            });
          } catch (err: any) {
            console.warn(`[LAN-Sync] UDP beacon exception (${targetIp}:${UDP_DISCOVERY_PORT}):`, err?.message || err);
          }
        }
      };

      sendBeacon();
      this.udpBroadcastTimer = setInterval(sendBeacon, 3000);
    } catch {
      // ignore UDP beacon errors
    }
  }

  public static async stopHost(): Promise<void> {
    if (this.hostSweepTimer) {
      clearInterval(this.hostSweepTimer);
      this.hostSweepTimer = null;
    }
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
    for (const c of this.connectedClientsByDeviceId.values()) {
      if (c.socket) {
        try {
          c.socket.destroy();
        } catch {
          // ignore
        }
      }
    }
    this.connectedClientsByDeviceId.clear();
    this.clearHostBootstrapProgress();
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

    const db = this.resolveHostDb();
    if (!db) return;
    let delivered = false;
    for (const [devId, client] of this.connectedClientsByDeviceId.entries()) {
      if (excludeDeviceId && devId === excludeDeviceId) continue;
      if (client.socket && !client.socket.destroyed) {
        try {
          client.socket.write(frame);
          delivered = true;
        } catch {
          try {
            client.socket.destroy();
          } catch {}
          this.connectedClientsByDeviceId.delete(devId);
        }
      }
    }
    if (delivered) {
      this.lanLastSyncUtc = new Date().toISOString();
      SyncEngineService.markOutboxSynced(
        'lan',
        events.map((e) => e.event_uuid),
        db
      );
    }
  }

  public static broadcastSecurityPolicyToClients(policy: Record<string, any>): void {
    if (!this.server) return;
    const cfg = SecureVaultService.getSyncConfig();
    const frame = encodeWsTextFrame(
      JSON.stringify({
        type: 'SECURITY_POLICY',
        sourceDeviceId: cfg.deviceId,
        policy,
      }),
      false
    );
    for (const [, client] of this.connectedClientsByDeviceId.entries()) {
      if (client.socket && !client.socket.destroyed) {
        try {
          client.socket.write(frame);
        } catch {
          // HTTP delta loop handles fallback
        }
      }
    }
  }

  // =========================================================================
  // LAN Client Mode
  // =========================================================================

  public static async handleNetworkOnline(): Promise<void> {
    const cfg = SecureVaultService.getSyncConfig();
    if (cfg.syncMode !== 'LAN_ONLY' && cfg.syncMode !== 'HYBRID') return;
    if (cfg.lanRole === 'CLIENT' && cfg.pairedHostIp && cfg.pairedHostToken) {
      this.clientReconnectAttempts = 0;
      if (this.clientReconnectTimer) {
        clearTimeout(this.clientReconnectTimer);
        this.clientReconnectTimer = null;
      }
      await this.connectClient();
      await this.runClientHttpDeltaExchange();
    } else if (cfg.lanRole === 'HOST' && hasActiveDatabaseConnection()) {
      await this.startHost(cfg.lanPort || 47820);
    }
  }

  public static async pairWithHost(
    hostIp: string,
    hostPort: number,
    pairingPin: string,
    runBootstrap = true,
    dbOverride?: SQLiteConnection,
    companyManager?: CompanyManager
  ): Promise<{ success: boolean; hostDeviceName?: string; companyUuid?: string; upsertedRows?: number; error?: string }> {
    const cfg = SecureVaultService.getSyncConfig();
    let pairRes: Response;
    const pairCtrl = new AbortController();
    const pairTimer = setTimeout(() => pairCtrl.abort(), 10_000);
    try {
      pairRes = await fetch(`http://${hostIp}:${hostPort}/api/sync/pair`, {
        method: 'POST',
        signal: pairCtrl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingPin: pairingPin.trim(),
          deviceId: cfg.deviceId,
          deviceName: cfg.deviceName,
        }),
      }).finally(() => clearTimeout(pairTimer));
    } catch (err: any) {
      return { success: false, error: formatLanFetchError(err, hostIp, hostPort) };
    }
    const pairJson = (await pairRes.json()) as any;
    if (!pairRes.ok || !pairJson.success || !pairJson.authToken) {
      return { success: false, error: pairJson.error || `Pairing failed (HTTP ${pairRes.status})` };
    }

    // Rule 5A: Isolate joined Host company into its own company_uuid workspace (never merge into unrelated company)
    this.clientDbOverride = null;
    let targetDbPath: string | undefined;
    if (pairJson.companyUuid) {
      SecureVaultService.unmarkCompanyRevoked(String(pairJson.companyUuid));
    }
    if (companyManager && pairJson.companyUuid) {
      const workspace = await companyManager.findOrCreateIsolatedWorkspaceForUuid({
        companyUuid: String(pairJson.companyUuid),
        companyName: String(pairJson.companyName || 'Synced Company'),
        state: String(pairJson.companyState || '29-Karnataka'),
        gstin: String(pairJson.companyGstin || ''),
        deviceRole: 'CLIENT',
      });
      targetDbPath = workspace.dbPath;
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
      const bootRes = await this.pullBootstrapFromHost(dbOverride, targetDbPath);
      if (!bootRes.success) {
        return { success: false, error: bootRes.error || 'Full company snapshot sync failed.' };
      }
      upsertedRows = bootRes.upsertedRows;
    }

    const freshDb = this.resolveClientDb(dbOverride);
    await this.connectClient(freshDb || undefined);
    return {
      success: true,
      hostDeviceName: pairJson.hostDeviceName,
      companyUuid: pairJson.companyUuid,
      upsertedRows,
    };
  }

  private static async notifyProgress(stage: string, percent: number, cleared = false): Promise<void> {
    const cfg = SecureVaultService.getSyncConfig();
    const seq = ++this.clientProgressSeq;
    const isIdle = cleared || stage === 'idle' || percent >= 100;
    this.clientLastPongAt = Date.now();
    syncEventBus.emit('transfer-progress', {
      direction: 'RECEIVE',
      peerName: cfg.pairedHostName || 'Host PC',
      stage: isIdle ? 'idle' : stage,
      percent: isIdle ? 100 : percent,
      cleared: isIdle,
      idle: isIdle,
    });
    if (cfg.pairedHostIp && cfg.pairedHostToken) {
      try {
        await fetch(`http://${cfg.pairedHostIp}:${cfg.pairedHostPort}/api/sync/progress`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.pairedHostToken}`,
            'x-device-id': cfg.deviceId,
            'x-device-name': cfg.deviceName,
          },
          body: JSON.stringify({
            peerName: cfg.deviceName,
            stage: isIdle ? 'idle' : stage,
            percent: isIdle ? 100 : percent,
            seq,
            cleared: isIdle,
            idle: isIdle,
          }),
        });
      } catch {
        // non-fatal progress telemetry failure
      }
    }
  }

  public static async pullBootstrapFromHost(
    dbOverride?: SQLiteConnection,
    targetDbPath?: string,
    mode: 'import_new' | 'replace_current' = 'replace_current',
    companyManager?: any
  ): Promise<{
    success: boolean;
    upsertedRows: number;
    mode?: 'import_new' | 'replace_current';
    newCompanyId?: string;
    newCompanyName?: string;
    error?: string;
  }> {
    if (this.isBootstrapping) {
      return { success: false, upsertedRows: 0, error: 'Company snapshot bootstrap is already in progress.' };
    }
    const cfg = SecureVaultService.getSyncConfig();
    if (!cfg.pairedHostIp || !cfg.pairedHostToken) {
      return { success: false, upsertedRows: 0, error: 'Host IP or pairing token missing.' };
    }

    this.isBootstrapping = true;
    this.clientDbOverride = null;
    this.clientLastPongAt = Date.now();
    let succeeded = false;
    try {
      await this.notifyProgress('Downloading Company Snapshot', 15);
      const bootCtrl = new AbortController();
      const bootTimer = setTimeout(() => bootCtrl.abort(), 120_000);
      let res: Response;
      try {
        res = await fetch(
          `http://${cfg.pairedHostIp}:${cfg.pairedHostPort}/api/sync/bootstrap`,
          {
            signal: bootCtrl.signal,
            headers: {
              Authorization: `Bearer ${cfg.pairedHostToken}`,
              'Accept-Encoding': 'gzip',
              'x-device-id': cfg.deviceId,
              'x-device-name': cfg.deviceName,
            },
          }
        ).finally(() => clearTimeout(bootTimer));
      } catch (err: any) {
        return {
          success: false,
          upsertedRows: 0,
          error: formatLanFetchError(err, cfg.pairedHostIp, cfg.pairedHostPort || 47820),
        };
      }
      let json: any = await res.json();
      if (!res.ok || !json.success || !json.snapshot) {
        json = null;
        return { success: false, upsertedRows: 0, error: 'Bootstrap download failed.' };
      }
      let snapshot: any = json.snapshot;
      const expectedSha256 = typeof json.sha256 === 'string' ? json.sha256 : undefined;
      json = null;

      const onStage = (stage: string, percent: number) => {
        this.clientLastPongAt = Date.now();
        void this.notifyProgress(stage, percent);
      };

      const releaseBootstrapHeap = async () => {
        snapshot = null;
        json = null;
        await new Promise((r) => setImmediate(r));
        if (typeof (global as any).gc === 'function') {
          try {
            (global as any).gc();
          } catch {}
        }
      };

      // Mode: Import Host as a brand-new separate company (preserves currently running company untouched)
      if (mode === 'import_new' && companyManager?.getCompaniesDir) {
        const imported = await SyncEngineService.importFullCompanySnapshotAsNew(
          snapshot,
          companyManager.getCompaniesDir(),
          {
            hostCompanyName: snapshot?.tables?.kb_firms?.[0]?.firm_name,
            onProgress: onStage,
            expectedSha256,
          }
        );
        await releaseBootstrapHeap();

        let registeredMeta: any = null;
        try {
          registeredMeta = companyManager.registerExistingCompanyDb({
            name: imported.hostCompanyName,
            dbPath: imported.dbPath,
            dbFileName: imported.dbFileName,
            companyUuid: imported.companyUuid,
            gstin: imported.gstin,
            state: imported.state,
            phone: imported.phone,
            suffixIfCollides: 'Synced from Host',
          });
          await companyManager.switchCompany(registeredMeta.id);
          if (hasActiveDatabaseConnection()) {
            this.clientDbOverride = getDatabaseConnection();
          }
        } catch (regErr) {
          if (registeredMeta?.id && typeof companyManager.unregisterCompanyById === 'function') {
            companyManager.unregisterCompanyById(registeredMeta.id);
          }
          try {
            if (fs.existsSync(imported.dbPath)) fs.unlinkSync(imported.dbPath);
          } catch {}
          throw regErr;
        }

        syncEventBus.emit('sync:completed', {
          source: 'full_swap_new',
          applied: imported.upsertedRows,
          skipped: 0,
          deferred: 0,
          affectedPartyIds: [],
          affectedItemIds: [],
          affectedPeriods: [],
        });

        succeeded = true;
        return {
          success: true,
          upsertedRows: imported.upsertedRows,
          mode: 'import_new',
          newCompanyId: registeredMeta.id,
          newCompanyName: registeredMeta.name,
        };
      }

      const resolvedTargetPath =
        targetDbPath || (hasActiveDatabaseConnection() ? getDatabaseConnection().getPath() : undefined);

      if (resolvedTargetPath) {
        const applied = await SyncEngineService.applyFullCompanySnapshotAtomic(
          snapshot,
          resolvedTargetPath,
          onStage
        );
        await releaseBootstrapHeap();
        if (hasActiveDatabaseConnection()) {
          this.clientDbOverride = getDatabaseConnection();
        }
        succeeded = true;
        return { success: true, upsertedRows: applied.upsertedRows, mode: 'replace_current' };
      }

      const db = this.resolveClientDb(dbOverride);
      if (!db) {
        await releaseBootstrapHeap();
        return { success: false, upsertedRows: 0, error: 'Database not initialized yet — skipping bootstrap.' };
      }
      const applied = SyncEngineService.applyFullCompanySnapshot(snapshot, db, onStage);
      await releaseBootstrapHeap();
      succeeded = true;
      return { success: true, upsertedRows: applied.upsertedRows };
    } finally {
      this.isBootstrapping = false;
      this.clientLastPongAt = Date.now();
      await this.notifyProgress('idle', 100, true);

      if (succeeded) {
        // Send immediate post-bootstrap HELLO/HEARTBEAT + delta exchange so client stabilizes instantly
        if (this.clientConnected && this.clientSocket && !this.clientSocket.destroyed) {
          try {
            const liveCfg = SecureVaultService.getSyncConfig();
            this.clientSocket.write(
              encodeWsTextFrame(
                JSON.stringify({
                  type: 'HEARTBEAT',
                  deviceId: liveCfg.deviceId,
                  deviceName: liveCfg.deviceName,
                  ts: Date.now(),
                }),
                true
              )
            );
          } catch {
            this.handleClientDisconnect();
          }
        }
        void this.runClientHttpDeltaExchange();
      }
    }
  }

  public static async connectClient(dbOverride?: SQLiteConnection): Promise<void> {
    if (this.clientConnecting) return;
    this.disconnectClient(false);
    this.ensureOutboxListener();
    if (dbOverride && dbOverride.isOpen()) this.clientDbOverride = dbOverride;

    const cfg = SecureVaultService.getSyncConfig();
    if (!cfg.pairedHostIp || !cfg.pairedHostToken) {
      this.clientError = 'Pair with a LAN Host PC first using Host IP & 6-digit PIN.';
      syncEventBus.emit('status-changed');
      return;
    }

    // Always run guaranteed 5s HTTP delta exchange fallback whenever paired as LAN Client
    this.startClientHttpFallbackLoop();
    this.clientConnecting = true;

    try {
      await new Promise<void>((resolve) => {
        const socket = net.connect(cfg.pairedHostPort || 47820, cfg.pairedHostIp);
        socket.setNoDelay(true);
        let settled = false;
        const done = () => {
          if (!settled) {
            settled = true;
            socket.setTimeout(0);
            resolve();
          }
        };

        socket.setTimeout(5000, () => {
          if (!settled) {
            this.clientConnected = false;
            this.clientError = `TCP connect timed out (${cfg.pairedHostIp}:${cfg.pairedHostPort || 47820}).`;
            try {
              socket.destroy();
            } catch {}
            done();
            this.scheduleClientReconnect();
          }
        });

        const wsKey = crypto.randomBytes(16).toString('base64');
        let handshakeDone = false;
        let handshakeRaw = Buffer.alloc(0);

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
          handshakeRaw = Buffer.concat([handshakeRaw, chunk]);
          const headerEnd = handshakeRaw.indexOf(Buffer.from('\r\n\r\n'));
          if (headerEnd === -1) return;

          const headerPart = handshakeRaw.subarray(0, headerEnd).toString('utf-8');
          if (!headerPart.startsWith('HTTP/1.1 101')) {
            if (headerPart.includes('403') && headerPart.includes('X-BGS-Revoked: 1')) {
              this.clientError = 'Terminal access was revoked by Host PC.';
              this.clientConnected = false;
              socket.destroy();
              done();
              syncEventBus.emit('device-revoked', {
                companyUuid: cfg.pairedCompanyUuid || '',
                deviceId: cfg.deviceId,
                source: 'LAN_WS_UPGRADE',
              });
              return;
            }
            this.clientError = 'Host rejected LAN WebSocket connection (check Pairing PIN).';
            this.clientConnected = false;
            socket.destroy();
            done();
            this.scheduleClientReconnect();
            return;
          }

          handshakeDone = true;
          socket.setTimeout(0);
          socket.removeListener('data', onInitialData);
          this.clientSocket = socket;
          this.clientConnected = true;
          this.clientError = null;
          const nowConnected = Date.now();
          this.clientLastPongAt = nowConnected;
          this.clientLastLanSuccessAt = nowConnected;
          this.clientReconnectAttempts = 0;
          this.scheduleStatusChangedEmit();

          const remaining = handshakeRaw.subarray(headerEnd + 4);
          attachWsFrameParser(
            socket,
            (text) => this.handleClientWsMessage(text),
            () => this.handleClientDisconnect(),
            () => {
              const nowPong = Date.now();
              this.clientLastPongAt = nowPong;
              this.clientLastLanSuccessAt = nowPong;
            },
            true
          );
          if (remaining.length > 0) {
            socket.emit('data', remaining);
          }

          // Send immediate HELLO + post-connect delta exchange & keep WS heartbeat active
          try {
            const liveCfg = SecureVaultService.getSyncConfig();
            socket.write(
              encodeWsTextFrame(
                JSON.stringify({
                  type: 'HELLO',
                  deviceId: liveCfg.deviceId,
                  deviceName: liveCfg.deviceName,
                  ts: Date.now(),
                }),
                true
              )
            );
          } catch {
            // ignore
          }
          void this.runClientHttpDeltaExchange();
          this.startClientHeartbeat();
          done();
        };

        socket.on('data', onInitialData);
        socket.on('error', (err) => {
          this.clientConnected = false;
          this.clientError = err.message;
          syncEventBus.emit('status-changed');
          done();
          this.scheduleClientReconnect();
        });
      });
    } finally {
      this.clientConnecting = false;
    }
  }

  private static handleClientWsMessage(text: string): void {
    try {
      const nowMsg = Date.now();
      this.clientLastPongAt = nowMsg;
      this.clientLastLanSuccessAt = nowMsg;
      const msg = JSON.parse(text);
      const cfg = SecureVaultService.getSyncConfig();
      if (msg?.type === 'REVOKE_AND_WIPE') {
        const identity = DeviceIdentityService.getOrCreateIdentity();
        const targetId = String(msg.deviceId || '').trim();
        if (!targetId || targetId === cfg.deviceId || targetId === identity.deviceUuid) {
          syncEventBus.emit('device-revoked', {
            companyUuid: String(msg.companyUuid || cfg.pairedCompanyUuid || ''),
            deviceId: identity.deviceUuid,
            source: 'LAN_WS',
          });
        }
        return;
      }
      if (msg?.type === 'SECURITY_POLICY') {
        const dbForPolicy = this.resolveClientDb();
        if (dbForPolicy && msg.policy) {
          SyncEngineService.applyIncomingSecurityPolicyRow(msg.policy, dbForPolicy);
        }
        void this.runClientHttpDeltaExchange();
        return;
      }
      const db = this.resolveClientDb();
      if (!db || this.isBootstrapping) return;
      if (msg?.securityPolicy) {
        SyncEngineService.applyIncomingSecurityPolicyRow(msg.securityPolicy, db);
      }
      if (msg?.type === 'PONG' && typeof msg.ts === 'number') {
        const nextLatency = Math.max(1, Date.now() - msg.ts);
        const prevLatency = this.clientLatencyMs ?? 0;
        this.clientLatencyMs = nextLatency;
        // Avoid pushing full SyncStatusSnapshot IPC on every routine 5s heartbeat tick
        if (Math.abs(nextLatency - prevLatency) > 25) {
          this.scheduleStatusChangedEmit();
        }
      } else if (msg?.type === 'ACK_EVENTS' && Array.isArray(msg.eventUuids)) {
        syncEventBus.emit('transfer-progress', {
          direction: 'RECEIVE',
          peerName: cfg.pairedHostName || 'Host PC',
          stage: 'idle',
          percent: 100,
          cleared: true,
          idle: true,
        });
        const deferredSet = new Set<string>(Array.isArray(msg.deferredEventUuids) ? msg.deferredEventUuids : []);
        const syncedUuids = (msg.eventUuids as string[]).filter((id) => !deferredSet.has(id));
        if (syncedUuids.length > 0) {
          SyncEngineService.markOutboxSynced('lan', syncedUuids, db);
          this.lanLastSyncUtc = new Date().toISOString();
          syncEventBus.emit('status-changed');
        }
      } else if (msg?.type === 'SYNC_EVENTS' && Array.isArray(msg.events)) {
        const applied = SyncEngineService.applyRemoteSyncBatch(
          msg.events,
          {
            deviceId: msg.sourceDeviceId || cfg.pairedHostDeviceId || 'lan-host',
            deviceName: msg.sourceDeviceName || cfg.pairedHostName || 'LAN Host',
            ipAddress: cfg.pairedHostIp,
            transport: 'LAN',
          },
          db
        );
        const maxSeq = msg.events.reduce(
          (mx: number, e: any) => Math.max(mx, Number(e?.outbox_id || 0)),
          Number(cfg.lastSyncedSeq || 0)
        );
        if (maxSeq > Number(cfg.lastSyncedSeq || 0)) {
          SecureVaultService.updateSyncConfig({ lastSyncedSeq: maxSeq });
        }
        this.lanLastSyncUtc = new Date().toISOString();
        if (applied.applied > 0) {
          syncEventBus.emit('status-changed');
        }
      }
    } catch {
      // ignore malformed frame
    }
  }

  private static scheduleClientReconnect(): void {
    const cfg = SecureVaultService.getSyncConfig();
    if (
      (cfg.syncMode !== 'LAN_ONLY' && cfg.syncMode !== 'HYBRID') ||
      cfg.lanRole !== 'CLIENT' ||
      !cfg.pairedHostIp ||
      !cfg.pairedHostToken ||
      this.clientReconnectTimer ||
      this.clientConnected
    ) {
      return;
    }

    const delayMs =
      CLIENT_RECONNECT_BACKOFF_MS[
        Math.min(this.clientReconnectAttempts, CLIENT_RECONNECT_BACKOFF_MS.length - 1)
      ];
    this.clientReconnectAttempts++;
    this.clientReconnectTimer = setTimeout(() => {
      this.clientReconnectTimer = null;
      void this.connectClient();
    }, delayMs);
  }

  private static handleClientDisconnect(): void {
    this.clientConnected = false;
    this.clientSocket = null;
    if (this.clientHeartbeatTimer) {
      clearInterval(this.clientHeartbeatTimer);
      this.clientHeartbeatTimer = null;
    }
    this.scheduleStatusChangedEmit();
    this.scheduleClientReconnect();
  }

  private static startClientHeartbeat(): void {
    if (this.clientHeartbeatTimer) clearInterval(this.clientHeartbeatTimer);
    this.clientLastPongAt = Date.now();
    const sendPing = () => {
      if (!this.clientSocket || this.clientSocket.destroyed || !this.clientConnected) return;
      if (this.isBootstrapping) {
        // Suppress idle pong watchdog teardown while snapshot transfer/import is running
        this.clientLastPongAt = Date.now();
        return;
      }
      if (Date.now() - this.clientLastPongAt > WS_STALE_TIMEOUT_MS) {
        try {
          this.clientSocket.destroy();
        } catch {}
        this.handleClientDisconnect();
        return;
      }
      try {
        // Send single lightweight binary WS ping frame (avoids duplicate JSON PING/PONG traffic every 5s)
        this.clientSocket.write(encodeWsControlFrame(0x09, Buffer.from(String(Date.now())), true));
      } catch {
        this.handleClientDisconnect();
      }
    };
    sendPing();
    this.clientHeartbeatTimer = setInterval(sendPing, 5000);
  }

  private static startClientHttpFallbackLoop(): void {
    if (this.clientHttpSyncTimer) return;
    this.clientHttpSyncTimer = setInterval(() => {
      // Skip redundant HTTP polling while the live WebSocket tunnel is healthy
      if (this.clientSocket && !this.clientSocket.destroyed && this.clientSocket.writable) {
        return;
      }
      void this.runClientHttpDeltaExchange();
    }, CLIENT_HTTP_FALLBACK_INTERVAL_MS);
  }

  public static async runClientHttpDeltaExchange(dbOverride?: SQLiteConnection): Promise<{ pushed: number; pulled: number; ok: boolean }> {
    if (this.isBootstrapping || this.clientHttpSyncInFlight) return { pushed: 0, pulled: 0, ok: false };
    const cfg = SecureVaultService.getSyncConfig();
    if (
      (cfg.syncMode !== 'LAN_ONLY' && cfg.syncMode !== 'HYBRID') ||
      cfg.lanRole !== 'CLIENT' ||
      !cfg.pairedHostIp ||
      !cfg.pairedHostToken
    ) {
      return { pushed: 0, pulled: 0, ok: false };
    }
    const db = this.resolveClientDb(dbOverride);
    if (!db) return { pushed: 0, pulled: 0, ok: false };

    this.clientHttpSyncInFlight = true;
    const pending = SyncEngineService.getPendingOutboxEvents('lan', 200, db);
    const sinceSeq = typeof cfg.lastSyncedSeq === 'number' ? cfg.lastSyncedSeq : undefined;
    const since = cfg.lastSuccessfulSyncUtc || '';
    const startedMs = Date.now();

    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(`http://${cfg.pairedHostIp}:${cfg.pairedHostPort || 47820}/api/sync/exchange`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.pairedHostToken}`,
          'x-device-id': cfg.deviceId,
          'x-device-name': cfg.deviceName,
        },
        body: JSON.stringify({
          sourceDeviceId: cfg.deviceId,
          sourceDeviceName: cfg.deviceName,
          events: pending,
          ...(sinceSeq !== undefined ? { sinceSeq } : {}),
          ...(since ? { since } : {}),
        }),
      }).finally(() => clearTimeout(timeout));

      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !json.success) {
        if (res.status === 403 && json?.revoked) {
          this.clientError = 'Terminal access revoked & wiped by Host PC.';
          syncEventBus.emit('device-revoked', {
            companyUuid: String(json.companyUuid || cfg.pairedCompanyUuid || ''),
            deviceId: cfg.deviceId,
            source: 'LAN_HTTP',
          });
          return { pushed: 0, pulled: 0, ok: false };
        }
        this.clientError = json.error || `Host returned HTTP ${res.status}`;
        syncEventBus.emit('status-changed');
        return { pushed: 0, pulled: 0, ok: false };
      }

      if (pending.length > 0) {
        const deferredSet = new Set<string>(Array.isArray(json.deferredEventUuids) ? json.deferredEventUuids : []);
        const syncedUuids = pending.map((p) => p.event_uuid).filter((id) => !deferredSet.has(id));
        if (syncedUuids.length > 0) {
          SyncEngineService.markOutboxSynced('lan', syncedUuids, db);
        }
      }

      let pulledCount = 0;
      const incoming = Array.isArray(json.events) ? (json.events as SyncOutboxEvent[]) : [];
      if (incoming.length > 0) {
        const applied = SyncEngineService.applyRemoteSyncBatch(
          incoming,
          {
            deviceId: cfg.pairedHostDeviceId || 'lan-host',
            deviceName: cfg.pairedHostName || 'LAN Host',
            ipAddress: cfg.pairedHostIp,
            transport: 'LAN',
          },
          db
        );
        pulledCount = applied.applied;
      }

      if (typeof json.latestSeq === 'number' && json.latestSeq > (sinceSeq ?? 0)) {
        SecureVaultService.updateSyncConfig({ lastSyncedSeq: Number(json.latestSeq) });
      }
      if (json.securityPolicy) {
        SyncEngineService.applyIncomingSecurityPolicyRow(json.securityPolicy, db);
      }

      this.clientLatencyMs = Math.max(1, Date.now() - startedMs);
      this.clientError = null;
      const nowOk = Date.now();
      this.clientLastPongAt = nowOk;
      this.clientLastLanSuccessAt = nowOk;
      this.lanLastSyncUtc = new Date().toISOString();

      // If WS dropped while HTTP recovered, trigger fast WS reconnect
      if (!this.clientConnected && !this.clientConnecting) {
        this.clientReconnectAttempts = 0;
        void this.connectClient(db);
      } else if (pending.length > 0 || pulledCount > 0) {
        this.scheduleStatusChangedEmit();
      }

      return { pushed: pending.length, pulled: pulledCount, ok: true };
    } catch (err: any) {
      const stale = !this.clientLastLanSuccessAt || Date.now() - this.clientLastLanSuccessAt >= LAN_HYSTERESIS_MS;
      if (!this.clientConnected && stale) {
        this.clientError = formatLanFetchError(err, cfg.pairedHostIp, cfg.pairedHostPort || 47820);
        this.scheduleStatusChangedEmit();
      }
      return { pushed: 0, pulled: 0, ok: false };
    } finally {
      this.clientHttpSyncInFlight = false;
    }
  }

  public static async pushOutboxAsClient(dbOverride?: SQLiteConnection): Promise<number> {
    if (this.isBootstrapping) return 0;
    const db = this.resolveClientDb(dbOverride);
    if (!db) return 0;
    const cfg = SecureVaultService.getSyncConfig();
    const pending = SyncEngineService.getPendingOutboxEvents('lan', 200, db);
    if (pending.length === 0) return 0;

    if (this.clientSocket && !this.clientSocket.destroyed && this.clientConnected) {
      try {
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
      } catch {
        this.handleClientDisconnect();
      }
    }

    if (cfg.pairedHostIp && cfg.pairedHostToken) {
      const pushCtrl = new AbortController();
      const pushTimer = setTimeout(() => pushCtrl.abort(), 10_000);
      try {
        const res = await fetch(`http://${cfg.pairedHostIp}:${cfg.pairedHostPort || 47820}/api/sync/push`, {
          method: 'POST',
          signal: pushCtrl.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.pairedHostToken}`,
            'x-device-id': cfg.deviceId,
            'x-device-name': cfg.deviceName,
          },
          body: JSON.stringify({
            sourceDeviceId: cfg.deviceId,
            sourceDeviceName: cfg.deviceName,
            events: pending,
          }),
        }).finally(() => clearTimeout(pushTimer));
        const pushJson = (await res.json().catch(() => ({}))) as any;
        if (res.ok && pushJson.success !== false) {
          const deferredSet = new Set<string>(Array.isArray(pushJson.deferredEventUuids) ? pushJson.deferredEventUuids : []);
          const syncedUuids = pending.map((p) => p.event_uuid).filter((id) => !deferredSet.has(id));
          if (syncedUuids.length > 0) {
            SyncEngineService.markOutboxSynced('lan', syncedUuids, db);
          }
          this.lanLastSyncUtc = new Date().toISOString();
          return syncedUuids.length;
        }
      } catch (err: any) {
        this.clientError = formatLanFetchError(err, cfg.pairedHostIp, cfg.pairedHostPort || 47820);
        this.scheduleStatusChangedEmit();
      }
    }
    return 0;
  }

  public static async pullCatchupAsClient(dbOverride?: SQLiteConnection): Promise<number> {
    if (this.isBootstrapping) return 0;
    const cfg = SecureVaultService.getSyncConfig();
    if (!cfg.pairedHostIp || !cfg.pairedHostToken) return 0;
    const db = this.resolveClientDb(dbOverride);
    if (!db) return 0;
    const since = cfg.lastSuccessfulSyncUtc || '';
    const sinceSeq = typeof cfg.lastSyncedSeq === 'number' ? cfg.lastSyncedSeq : 0;
    try {
      const qs = new URLSearchParams();
      if (since) qs.set('since', since);
      qs.set('sinceSeq', String(sinceSeq));
      const pullCtrl = new AbortController();
      const pullTimer = setTimeout(() => pullCtrl.abort(), 10_000);
      const res = await fetch(
        `http://${cfg.pairedHostIp}:${cfg.pairedHostPort || 47820}/api/sync/deltas?${qs.toString()}`,
        {
          signal: pullCtrl.signal,
          headers: {
            Authorization: `Bearer ${cfg.pairedHostToken}`,
            'x-device-id': cfg.deviceId,
            'x-device-name': cfg.deviceName,
          },
        }
      ).finally(() => clearTimeout(pullTimer));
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
        this.lanLastSyncUtc = new Date().toISOString();
        return appliedCount;
      }
    } catch {
      // ignore catchup error if offline
    }
    return 0;
  }

  public static async testLanConnection(
    hostIpOverride?: string,
    hostPortOverride?: number
  ): Promise<{
    success: boolean;
    hostIp: string;
    hostPort: number;
    latencyMs?: number;
    hostDeviceName?: string;
    hostDeviceId?: string;
    connectedClientsCount?: number;
    error?: string;
    diagnostic?: string;
  }> {
    const cfg = SecureVaultService.getSyncConfig();
    const hostIp = String(hostIpOverride || cfg.pairedHostIp || '').trim();
    const hostPort = Number(hostPortOverride || cfg.pairedHostPort || 47820) || 47820;
    if (!hostIp) {
      return {
        success: false,
        hostIp: '',
        hostPort,
        error: 'Enter or pair a Host IP address first.',
        diagnostic: 'On Host PC, copy the Host LAN IP shown under Local Wi-Fi / LAN Sync Topology.',
      };
    }

    const startedMs = Date.now();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4000);
      const res = await fetch(`http://${hostIp}:${hostPort}/health`, {
        signal: ctrl.signal,
        headers: { 'x-device-id': cfg.deviceId, 'x-device-name': cfg.deviceName },
      }).finally(() => clearTimeout(t));
      const latencyMs = Math.max(1, Date.now() - startedMs);
      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !json?.ok) {
        return {
          success: false,
          hostIp,
          hostPort,
          latencyMs,
          error: `Host responded with HTTP ${res.status}`,
          diagnostic: `Verify port ${hostPort} belongs to BGS Billing LAN Host and not another local service.`,
        };
      }

      this.clientLatencyMs = latencyMs;
      this.clientError = null;
      if (
        cfg.lanRole === 'CLIENT' &&
        cfg.pairedHostIp === hostIp &&
        cfg.pairedHostToken &&
        !this.clientConnected
      ) {
        void this.connectClient();
      }
      syncEventBus.emit('status-changed');

      return {
        success: true,
        hostIp,
        hostPort,
        latencyMs,
        hostDeviceId: json.deviceId,
        hostDeviceName: json.deviceName || 'LAN Host',
        connectedClientsCount: Number(json.connectedClientsCount || 0),
        diagnostic: `Reachable (${latencyMs}ms). Host "${json.deviceName || hostIp}" listening on :${hostPort}.`,
      };
    } catch (err: any) {
      const msg = formatLanFetchError(err, hostIp, hostPort);
      return {
        success: false,
        hostIp,
        hostPort,
        error: msg,
        diagnostic:
          `Windows Firewall / Wi-Fi Check: Click "Allow in Windows Firewall" on the Host PC (${hostIp}) to enable TCP ${hostPort} & UDP 47821, set Wi-Fi profile to "Private", and verify both PCs are on the same subnet.`,
      };
    }
  }

  public static revokeClientAccess(deviceId: string, conn?: SQLiteConnection, ownerPin?: string): void {
    const cleanId = String(deviceId || '').trim();
    if (!cleanId) return;
    const db = this.resolveHostDb(conn);
    if (db) {
      SecurityService.assertHostOrOwnerAuthority(db, ownerPin);
    }
    const cfg = SecureVaultService.getSyncConfig();
    const existingRevoked = new Set(cfg.revokedDeviceIds || []);
    existingRevoked.add(cleanId);
    SecureVaultService.updateSyncConfig({
      revokedDeviceIds: Array.from(existingRevoked),
    });

    let companyUuid = String(cfg.pairedCompanyUuid || '');
    if (db) {
      try {
        const uuidRow = db
          .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'company_uuid' LIMIT 1")
          .get() as { setting_value?: string } | undefined;
        if (uuidRow?.setting_value) companyUuid = String(uuidRow.setting_value).trim();
      } catch {}
      SecurityService.appendRevokedDeviceToPolicy(cleanId, db, ownerPin);
      try {
        db.prepare(`UPDATE sync_peer_devices SET status = 'REVOKED' WHERE device_id = ?`).run(cleanId);
      } catch {}
    }

    const client = this.connectedClientsByDeviceId.get(cleanId);
    if (client) {
      if (client.socket && !client.socket.destroyed) {
        try {
          client.socket.write(
            encodeWsTextFrame(
              JSON.stringify({
                type: 'REVOKE_AND_WIPE',
                deviceId: cleanId,
                companyUuid,
                revokedAtUtc: new Date().toISOString(),
              }),
              false
            )
          );
        } catch {}
        setTimeout(() => {
          try {
            client.socket?.destroy();
          } catch {}
        }, 120);
      }
      this.connectedClientsByDeviceId.delete(cleanId);
    }

    syncEventBus.emit('status-changed');
  }

  public static getActiveConnectedClientIds(): string[] {
    return Array.from(this.connectedClientsByDeviceId.keys());
  }

  public static disconnectClient(clearReconnect = true): void {
    if (clearReconnect && this.clientReconnectTimer) {
      clearTimeout(this.clientReconnectTimer);
      this.clientReconnectTimer = null;
    }
    if (clearReconnect && this.clientHttpSyncTimer) {
      clearInterval(this.clientHttpSyncTimer);
      this.clientHttpSyncTimer = null;
    }
    if (clearReconnect) {
      this.clientReconnectAttempts = 0;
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
    if (clearReconnect) {
      this.clientLatencyMs = null;
      this.clientLastLanSuccessAt = 0;
    }
    syncEventBus.emit('status-changed');
  }

  public static getLanRuntimeState(): {
    hostRunning: boolean;
    hostIps: string[];
    connectedClientsCount: number;
    connectedTerminals: Array<{
      deviceId: string;
      deviceName: string;
      ip: string;
      transport: 'WS' | 'HTTP';
      lastPingAtUtc: string;
    }>;
    clientConnected: boolean;
    clientLatencyMs: number | null;
    clientError: string | null;
    lanLastSyncUtc: string | null;
    clientLastLanSuccessAt: number;
  } {
    const cfg = SecureVaultService.getSyncConfig();
    const nowMs = Date.now();
    const revokedSet = new Set(cfg.revokedDeviceIds || []);
    const terminalMap = new Map<string, {
      deviceId: string;
      deviceName: string;
      ip: string;
      transport: 'WS' | 'HTTP';
      lastPingAtUtc: string;
    }>();

    for (const c of this.connectedClientsByDeviceId.values()) {
      if (!c.deviceId || c.deviceId === cfg.deviceId || revokedSet.has(c.deviceId)) continue;
      if (!c.socket && nowMs - c.lastPingAt >= LAN_HYSTERESIS_MS) continue;
      terminalMap.set(c.deviceId, {
        deviceId: c.deviceId,
        deviceName: c.deviceName,
        ip: c.ip,
        transport: c.socket && !c.socket.destroyed ? 'WS' : c.transport,
        lastPingAtUtc: new Date(c.lastPingAt).toISOString(),
      });
    }

    // Include recently active HTTP LAN peers seen within 20s hysteresis window
    if (this.server && cfg.lanRole === 'HOST') {
      try {
        const peers = SyncEngineService.listPeerDevices();
        for (const p of peers) {
          if (!p.device_id || p.device_id === cfg.deviceId || revokedSet.has(p.device_id)) continue;
          if (p.transport !== 'LAN' || p.status === 'REVOKED') continue;
          const seenMs = Date.parse(String(p.last_seen_utc || ''));
          if (Number.isNaN(seenMs) || nowMs - seenMs >= LAN_HYSTERESIS_MS) continue;
          if (!terminalMap.has(p.device_id)) {
            terminalMap.set(p.device_id, {
              deviceId: p.device_id,
              deviceName: p.device_name || 'LAN Terminal',
              ip: p.ip_address || '',
              transport: 'HTTP',
              lastPingAtUtc: new Date(seenMs).toISOString(),
            });
          }
        }
      } catch {}
    }

    const terminals = Array.from(terminalMap.values());
    const hasBlockingErr = Boolean(
      this.clientError &&
        /revoked|pin|rejected/i.test(this.clientError)
    );
    const effectiveClientConnected = Boolean(
      this.clientConnected ||
        (!hasBlockingErr &&
          Boolean(cfg.pairedHostIp) &&
          this.clientLastLanSuccessAt > 0 &&
          nowMs - this.clientLastLanSuccessAt < LAN_HYSTERESIS_MS)
    );

    return {
      hostRunning: Boolean(this.server),
      hostIps: this.server ? this.getLocalIpv4Addresses() : [],
      connectedClientsCount: terminals.length,
      connectedTerminals: terminals,
      clientConnected: effectiveClientConnected,
      clientLatencyMs: this.clientLatencyMs,
      clientError: effectiveClientConnected ? null : this.clientError,
      lanLastSyncUtc: this.lanLastSyncUtc,
      clientLastLanSuccessAt: this.clientLastLanSuccessAt,
    };
  }

  private static upsertLanPeer(
    db: SQLiteConnection,
    deviceId: string,
    deviceName: string,
    ipAddress: string
  ): void {
    try {
      const cfg = SecureVaultService.getSyncConfig();
      if (!deviceId || deviceId === cfg.deviceId) return;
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
      if (deviceName) {
        try {
          db.prepare(
            `DELETE FROM sync_peer_devices
             WHERE device_id != ?
               AND LOWER(TRIM(device_name)) = LOWER(TRIM(?))
               AND (COALESCE(ip_address, '') = '' OR COALESCE(ip_address, '') = COALESCE(?, ''))`
          ).run(deviceId, deviceName, ipAddress || '');
        } catch {}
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
