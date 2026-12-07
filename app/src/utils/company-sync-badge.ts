import { CompanyMeta } from '../types/company';
import { SyncMode } from '../types/sync';

export type CompanySyncKind = 'LOCAL_ONLY' | 'LAN_SYNCED' | 'CLOUD_SYNCED';

/**
 * Resolves the strictly isolated per-company sync classification.
 * Never lets a global sync flag leak onto other companies when switching.
 */
export function resolveCompanySyncKind(
  company: Pick<CompanyMeta, 'companyUuid' | 'syncKind' | 'deviceRole'> | null | undefined,
  activeCompanyUuid?: string | null,
  activeLiveSyncMode?: SyncMode | null
): CompanySyncKind {
  if (
    company?.companyUuid &&
    activeCompanyUuid &&
    company.companyUuid === activeCompanyUuid &&
    activeLiveSyncMode
  ) {
    if (activeLiveSyncMode === 'DRIVE_DELTA' || activeLiveSyncMode === 'HYBRID') return 'CLOUD_SYNCED';
    if (activeLiveSyncMode === 'LAN_ONLY') return 'LAN_SYNCED';
    return 'LOCAL_ONLY';
  }

  const raw = company?.syncKind;
  if (raw === 'CLOUD_SYNCED' || raw === 'CLOUD') return 'CLOUD_SYNCED';
  if (raw === 'LAN_SYNCED' || raw === 'LAN') return 'LAN_SYNCED';
  if (raw === 'LOCAL_ONLY' || raw === 'LOCAL') return 'LOCAL_ONLY';

  if (company?.deviceRole === 'HOST' || company?.deviceRole === 'CLIENT') return 'LAN_SYNCED';
  return 'LOCAL_ONLY';
}

export function getCompanySyncLabel(kind: CompanySyncKind): string {
  if (kind === 'CLOUD_SYNCED') return 'Cloud Synced';
  if (kind === 'LAN_SYNCED') return 'LAN Synced';
  return 'Local DB';
}
