import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { CompanyProfile } from '../../../src/types/company';
import { recordSyncMutationLazy } from './sync-hook';

export interface CompanyExtendedMetadata {
  legal_name?: string;
  pan_number?: string;
  secondary_phone?: string;
  website?: string;
  city?: string;
  logo_data_url?: string;
  signature_data_url?: string;
}

const META_SETTINGS_KEYS: Array<[keyof CompanyExtendedMetadata, string]> = [
  ['legal_name', 'company_legal_name'],
  ['pan_number', 'company_pan_number'],
  ['secondary_phone', 'company_secondary_phone'],
  ['website', 'company_website'],
  ['city', 'company_city'],
  ['logo_data_url', 'company_logo_data_url'],
  ['signature_data_url', 'company_signature_data_url'],
];

export class CompanyRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  public getExtendedMetadata(): CompanyExtendedMetadata {
    const db = this.getConn();
    const out: CompanyExtendedMetadata = {};
    try {
      const keys = META_SETTINGS_KEYS.map(([, k]) => k);
      const placeholders = keys.map(() => '?').join(', ');
      const rows = db
        .prepare(`SELECT setting_key, setting_value FROM kb_settings WHERE setting_key IN (${placeholders})`)
        .all(...keys) as Array<{ setting_key: string; setting_value: string }>;
      const byKey = new Map(rows.map((r) => [r.setting_key, r.setting_value || '']));
      for (const [field, settingKey] of META_SETTINGS_KEYS) {
        if (byKey.has(settingKey)) {
          out[field] = byKey.get(settingKey) || '';
        }
      }
    } catch {
      // Ignore if kb_settings unavailable
    }
    return out;
  }

  public saveExtendedMetadata(meta?: CompanyExtendedMetadata): void {
    if (!meta) return;
    const db = this.getConn();
    for (const [field, settingKey] of META_SETTINGS_KEYS) {
      if (meta[field] === undefined) continue;
      const val = String(meta[field] ?? '');
      db.prepare(
        `INSERT INTO kb_settings (setting_key, setting_value) VALUES (?, ?)
         ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
      ).run(settingKey, val);
      const settingRow = db
        .prepare('SELECT setting_id FROM kb_settings WHERE setting_key = ?')
        .get(settingKey) as { setting_id: number } | undefined;
      if (settingRow?.setting_id && !settingKey.endsWith('_data_url')) {
        recordSyncMutationLazy(
          {
            tableName: 'kb_settings',
            pkValue: settingRow.setting_id,
            operation: 'UPSERT',
          },
          db
        );
      }
    }
  }

  public getProfile(): (CompanyProfile & { extended?: CompanyExtendedMetadata }) | null {
    const db = this.getConn();
    const row = db.prepare('SELECT * FROM kb_firms ORDER BY firm_id ASC LIMIT 1').get();
    if (!row) return null;
    const extended = this.getExtendedMetadata();
    return {
      ...(row as CompanyProfile),
      extended,
    };
  }

  public saveProfile(
    profile: CompanyProfile & { extended?: CompanyExtendedMetadata }
  ): CompanyProfile & { extended?: CompanyExtendedMetadata } {
    const db = this.getConn();
    const existing = this.getProfile();
    let savedFirmId: number;

    if (existing && existing.firm_id) {
      db.prepare(`
        UPDATE kb_firms SET
          firm_name = ?,
          firm_gstin_number = ?,
          firm_state = ?,
          firm_phone = ?,
          firm_email = ?,
          firm_address = ?,
          firm_pincode = ?,
          firm_invoice_prefix = ?,
          firm_tax_invoice_prefix = ?,
          firm_bank_name = ?,
          firm_bank_account_number = ?,
          firm_bank_ifsc_code = ?,
          firm_upi_bank_account_number = ?,
          firm_business_type = ?,
          firm_business_category = ?,
          firm_phone_secondary = ?,
          firm_date_modified = CURRENT_TIMESTAMP
        WHERE firm_id = ?
      `).run(
        profile.firm_name,
        profile.firm_gstin_number || '',
        profile.firm_state,
        profile.firm_phone || '',
        profile.firm_email || '',
        profile.firm_address || '',
        profile.firm_pincode || '',
        profile.firm_invoice_prefix || 'INV',
        profile.firm_tax_invoice_prefix || existing.firm_tax_invoice_prefix || 'TAX',
        profile.firm_bank_name || '',
        profile.firm_bank_account_number || '',
        profile.firm_bank_ifsc_code || '',
        profile.firm_upi_bank_account_number || '',
        profile.firm_business_type ?? 1,
        profile.firm_business_category || '',
        profile.extended?.secondary_phone ?? (existing as any).firm_phone_secondary ?? null,
        existing.firm_id
      );
      savedFirmId = existing.firm_id;
    } else {
      const res = db.prepare(`
        INSERT INTO kb_firms (
          firm_name, firm_gstin_number, firm_state, firm_phone, firm_email,
          firm_address, firm_pincode, firm_invoice_prefix, firm_tax_invoice_prefix, firm_bank_name,
          firm_bank_account_number, firm_bank_ifsc_code, firm_upi_bank_account_number,
          firm_business_type, firm_business_category, firm_phone_secondary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        profile.firm_name,
        profile.firm_gstin_number || '',
        profile.firm_state,
        profile.firm_phone || '',
        profile.firm_email || '',
        profile.firm_address || '',
        profile.firm_pincode || '',
        profile.firm_invoice_prefix || 'INV',
        profile.firm_tax_invoice_prefix || 'TAX',
        profile.firm_bank_name || '',
        profile.firm_bank_account_number || '',
        profile.firm_bank_ifsc_code || '',
        profile.firm_upi_bank_account_number || '',
        profile.firm_business_type ?? 1,
        profile.firm_business_category || '',
        profile.extended?.secondary_phone || null
      );
      savedFirmId = Number(res.lastInsertRowid);
    }

    if (profile.extended) {
      this.saveExtendedMetadata(profile.extended);
    }

    recordSyncMutationLazy(
      {
        tableName: 'kb_firms',
        pkValue: savedFirmId,
        operation: 'UPSERT',
      },
      db
    );

    const updated = this.getProfile();
    return updated || { ...profile, firm_id: savedFirmId };
  }

  public listPaymentTerms(): Array<{ payment_term_id: number; term_name: string; term_days: number; is_default: number }> {
    const db = this.getConn();
    try {
      const hasTbl = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='kb_payment_terms'")
        .get();
      if (!hasTbl) return [];
      return db
        .prepare('SELECT payment_term_id, term_name, term_days, is_default FROM kb_payment_terms ORDER BY is_default DESC, term_days ASC')
        .all() as Array<{ payment_term_id: number; term_name: string; term_days: number; is_default: number }>;
    } catch {
      return [];
    }
  }
}
