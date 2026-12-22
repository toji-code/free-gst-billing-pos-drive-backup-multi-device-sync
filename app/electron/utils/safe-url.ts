import { shell } from 'electron';

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

/**
 * Opens an external URL strictly after validating its protocol against an allowlist
 * (https:, http:, mailto:). Rejects file:, javascript:, cmd:, custom dangerous schemes.
 */
export async function openSafeExternalUrl(rawUrl: string): Promise<void> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Blocked empty external URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Blocked invalid external URL: ${trimmed}`);
  }
  if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Blocked disallowed URL protocol: ${parsed.protocol}`);
  }
  await shell.openExternal(parsed.toString());
}
