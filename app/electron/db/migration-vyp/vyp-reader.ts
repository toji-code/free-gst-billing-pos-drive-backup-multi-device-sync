import { VypPreviewSummary } from '../../../src/types/migration';
import { VypMigrationService, VypProgressCallback } from '../../services/vyp-migration.service';

/**
 * Delegates to VypMigrationService to inspect a .vyb (ZIP), .zip, or .vyp SQLite file strictly read-only.
 */
export class VypReader {
  public static async inspect(
    vypFilePath: string,
    onProgress?: VypProgressCallback
  ): Promise<VypPreviewSummary> {
    return VypMigrationService.inspectVypFile(vypFilePath, onProgress);
  }
}
