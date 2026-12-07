import { CompanyMeta } from '../types/company';
import { SyncMode } from '../types/sync';

export type CompanySyncKind = 'CLOUD' | 'LAN' | 'LOCAL';

export function resolveCompanySyncKind(
  company: Pick<CompanyMeta, 'syncKind' | 'deviceRole' | 'googleEmail'> | null | undefined,
  isActiveCompany = false,
  liveSyncMode?: SyncMode | null
): CompanySyncKind {
  if (isActiveCompany && liveSyncMode) {
    if (liveSyncMode === 'DRIVE_DELTA' || liveSyncMode === 'HYBRID') return 'CLOUD';
    if (liveSyncMode === 'LAN_ONLY') return 'LAN';
    return 'LOCAL';
  }
  if (company?.syncKind === 'CLOUD' || company?.syncKind === 'LAN' || company?.syncKind === 'LOCAL') {
    return company.syncKind;
  }
  if (company?.googleEmail) return 'CLOUD';
  if (company?.deviceRole === 'HOST' || company?.deviceRole === 'CLIENT') return 'LAN';
  return 'LOCAL';
}

export function getCompanySyncLabel(kind: CompanySyncKind): string {
  if (kind === 'CLOUD') return 'Cloud Synced';
  if (kind === 'LAN') return 'LAN Synced';
  return 'Local DB';
}
