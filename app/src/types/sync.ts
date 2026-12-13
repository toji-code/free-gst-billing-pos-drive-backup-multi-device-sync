export type SyncMode = 'OFFLINE' | 'LAN_ONLY' | 'DRIVE_DELTA' | 'HYBRID';
export type LanRole = 'HOST' | 'CLIENT';
export type DriveDeltaPollIntervalSec = 5 | 10 | 30 | 60;

export interface SyncDeviceConfig {
  deviceId: string;
  deviceName: string;
  terminalPrefix: string;
  syncMode: SyncMode;
  lanRole: LanRole;
  lanPort: number;
  lanPairingPin: string;
  lanAuthToken: string;
  pairedHostIp: string;
  pairedHostPort: number;
  pairedHostDeviceId?: string;
  pairedHostName?: string;
  pairedHostToken?: string;
  pairedCompanyUuid?: string;
  lastSyncedSeq?: number;
  autoSyncOnStartup?: boolean;
  revokedDeviceIds?: string[];
  drivePollIntervalSec: DriveDeltaPollIntervalSec;
  lastDriveDeltaCursorUtc?: string;
  lastSuccessfulSyncUtc?: string;
}

export interface DiscoveredCloudCompany {
  companyUuid: string;
  companySlug: string;
  companyName: string;
  gstin?: string;
  state?: string;
  hostDeviceId?: string;
  hostName?: string;
  hostMachineFingerprint?: string;
  heartbeatMs?: number;
  folderId: string;
  isPrimaryHostAlive: boolean;
  alreadyOnPc?: boolean;
  isCurrentPcPrimaryHost?: boolean;
}

export interface SyncTransferProgressEvent {
  direction: 'SEND' | 'RECEIVE';
  peerName: string;
  stage: string;
  percent: number;
  rowsProcessed?: number;
  totalRows?: number;
  cleared?: boolean;
  idle?: boolean;
}

export interface SyncOutboxEvent {
  outbox_id?: number;
  event_uuid: string;
  device_id: string;
  device_name: string;
  table_name: string;
  record_uuid: string;
  operation: 'UPSERT' | 'DELETE';
  payload_json: string;
  created_at_utc: string;
  lan_synced: number;
  drive_synced: number;
}

export interface SyncPeerDevice {
  device_id: string;
  device_name: string;
  role_label?: string | null;
  ip_address?: string | null;
  transport: 'LAN' | 'DRIVE';
  last_seen_utc: string;
  events_received: number;
  events_sent: number;
  status: string;
}

export interface DiscoveredLanHost {
  deviceId: string;
  deviceName: string;
  ip: string;
  port: number;
  companyName: string;
  companyUuid?: string;
  gstin?: string;
  lastSeenMs: number;
}

export interface ConnectedLanTerminalInfo {
  deviceId: string;
  deviceName: string;
  ip: string;
  transport: 'WS' | 'HTTP';
  lastPingAtUtc: string;
}

export interface ConnectedDeviceSummary {
  deviceId: string;
  deviceName: string;
  ip?: string;
  transport: 'LAN' | 'DRIVE' | 'HYBRID';
}

export interface SyncStatusSnapshot {
  config: SyncDeviceConfig;
  activeCompanyUuid?: string;
  activeCompanySyncKind?: 'LOCAL_ONLY' | 'LAN_SYNCED' | 'CLOUD_SYNCED';
  isCurrentPcPrimaryHost?: boolean;
  lanHostRunning: boolean;
  lanHostIps: string[];
  lanConnectedClientsCount: number;
  lanConnectedTerminals?: ConnectedLanTerminalInfo[];
  connectedDeviceCount: number;
  connectedDevices?: ConnectedDeviceSummary[];
  lanClientConnected: boolean;
  lanClientLatencyMs: number | null;
  lanClientError: string | null;
  lanLastSyncUtc?: string | null;
  drivePollingActive: boolean;
  driveLastSyncUtc: string | null;
  driveLastError: string | null;
  pendingLanCount: number;
  pendingDriveCount: number;
  peers: SyncPeerDevice[];
  recentEvents: Array<{
    event_uuid: string;
    table_name: string;
    operation: string;
    device_name: string;
    created_at_utc: string;
    direction: 'OUT' | 'IN';
  }>;
}
