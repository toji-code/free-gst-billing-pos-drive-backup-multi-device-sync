import { CompanyManager } from '../../main/company-manager';
import { VypImportOptions, VypImportResult } from '../../../src/types/migration';
import { VypMigrationService, VypProgressCallback } from '../../services/vyp-migration.service';

export class VypImporter {
  public static async importVyp(
    options: VypImportOptions,
    companyManager: CompanyManager,
    onProgress?: VypProgressCallback
  ): Promise<VypImportResult> {
    return VypMigrationService.migrateVypDatabase(options, companyManager, undefined, onProgress);
  }
}
