import { CompanyMeta } from '../types/company';
import { SyncMode } from '../types/sync';

export type CompanySyncKind = 'LOCAL_ONLY' | 'LAN_SYNCED' | 'CLOUD_SYNCED';

/**
 * Resolves the strictly isolated per-company sync classification.
 * Never lets a global sync flag leak onto other companies when switching.
 */
export function resolveCompanySyncKind(
  company:
    | Pick<CompanyMeta, 'companyUuid' | 'syncKind' | 'deviceRole' | 'hasCloudBackup'>
    | null
    | undefined,
  activeCompanyUuid?: string | null,
  activeLiveSyncMode?: SyncMode | string | null
): CompanySyncKind {
  const isActiveTarget = Boolean(
    company?.companyUuid && activeCompanyUuid && company.companyUuid === activeCompanyUuid
  );
  const liveLower =
    isActiveTarget && activeLiveSyncMode ? String(activeLiveSyncMode).toLowerCase() : '';

  if (
    liveLower === 'drive_delta' ||
    liveLower === 'hybrid' ||
    liveLower === 'drive' ||
    company?.syncKind === 'CLOUD_SYNCED' ||
    company?.syncKind === 'CLOUD' ||
    company?.hasCloudBackup === true
  ) {
    return 'CLOUD_SYNCED';
  }

  if (
    liveLower === 'lan_only' ||
    liveLower === 'lan' ||
    company?.syncKind === 'LAN_SYNCED' ||
    company?.syncKind === 'LAN' ||
    company?.deviceRole === 'HOST' ||
    company?.deviceRole === 'CLIENT'
  ) {
    return 'LAN_SYNCED';
  }

  return 'LOCAL_ONLY';
}

export function getCompanySyncLabel(kind: CompanySyncKind): string {
  if (kind === 'CLOUD_SYNCED') return 'Cloud DB';
  if (kind === 'LAN_SYNCED') return 'LAN DB';
  return 'Local DB';
}
