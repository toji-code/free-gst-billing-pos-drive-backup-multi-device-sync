import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
function tryLoadElectron(): typeof import('electron') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('electron');
    return mod && typeof mod === 'object' ? mod : null;
  } catch {
    return null;
  }
}

export interface PersistentDeviceIdentity {
  deviceUuid: string;
  deviceName: string;
  machineFingerprint: string;
  createdAtUtc: string;
}

function computeMachineFingerprint(): string {
  const ifaces = os.networkInterfaces();
  const macs: string[] = [];
  for (const list of Object.values(ifaces)) {
    if (!list) continue;
    for (const item of list) {
      if (!item.internal && item.mac && item.mac !== '00:00:00:00:00:00') {
        macs.push(item.mac.toLowerCase());
      }
    }
  }
  macs.sort();
  const cpuModel = os.cpus()?.[0]?.model || 'cpu';
  const raw = `${os.hostname()}|${os.platform()}|${os.arch()}|${cpuModel}|${macs[0] || 'nomac'}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function getIdentityFilePath(): string {
  let userDataDir = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'BGS-Billing');
  try {
    const electron = tryLoadElectron();
    if (electron?.app?.getPath) {
      userDataDir = electron.app.getPath('userData');
    }
  } catch {
    userDataDir = path.join(os.homedir() || os.tmpdir(), '.bgs-billing');
  }
  return path.join(userDataDir, 'device_identity.json');
}

export class DeviceIdentityService {
  private static cached: PersistentDeviceIdentity | null = null;

  public static getOrCreateIdentity(): PersistentDeviceIdentity {
    if (this.cached) return this.cached;

    const filePath = getIdentityFilePath();
    const currentFingerprint = computeMachineFingerprint();
    const currentHostname = os.hostname() || 'Billing-PC';

    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<PersistentDeviceIdentity>;
        if (parsed?.deviceUuid) {
          const updated: PersistentDeviceIdentity = {
            deviceUuid: String(parsed.deviceUuid),
            deviceName: String(parsed.deviceName || currentHostname),
            machineFingerprint: currentFingerprint,
            createdAtUtc: String(parsed.createdAtUtc || new Date().toISOString()),
          };
          if (parsed.machineFingerprint !== currentFingerprint) {
            fs.writeFileSync(filePath, JSON.stringify(updated, null, 2), 'utf-8');
          }
          this.cached = updated;
          return updated;
        }
      } catch {
        // Re-create malformed identity file below
      }
    }

    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const created: PersistentDeviceIdentity = {
      deviceUuid: crypto.randomUUID(),
      deviceName: currentHostname,
      machineFingerprint: currentFingerprint,
      createdAtUtc: new Date().toISOString(),
    };
    fs.writeFileSync(filePath, JSON.stringify(created, null, 2), 'utf-8');
    this.cached = created;
    return created;
  }

  public static isMatchingHostLock(lockData: {
    hostDeviceId?: string;
    hostMachineFingerprint?: string;
  } | null | undefined): boolean {
    if (!lockData) return false;
    const local = this.getOrCreateIdentity();
    if (lockData.hostDeviceId && lockData.hostDeviceId === local.deviceUuid) {
      return true;
    }
    if (
      lockData.hostMachineFingerprint &&
      local.machineFingerprint &&
      lockData.hostMachineFingerprint === local.machineFingerprint
    ) {
      return true;
    }
    return false;
  }
}
