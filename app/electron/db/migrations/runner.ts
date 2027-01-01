import fs from 'fs';
import path from 'path';
import { toTitleCase } from '../../../src/utils/text-format';
import crypto from 'crypto';
import { SQLiteConnection } from '../connection';
import { reconcileAllWarehouseStock } from '../repositories/stock-sync';

interface SeedDataBundle {
  DEFAULT_TAXES: Array<{
    tax_code_id: number;
    tax_code_name: string;
    tax_rate: number;
    tax_code_type: number;
    tax_rate_type: number | null;
  }>;
  DEFAULT_TAX_MAPPINGS: Array<{
    tax_mapping_id: number;
    tax_mapping_group_id: number;
    tax_mapping_code_id: number;
  }>;
  DEFAULT_UNITS: Array<{
    unit_id: number;
    unit_name: string;
    unit_short_name: string;
    unit_full_name_editable: number;
    unit_deletable: number;
  }>;
  DEFAULT_PAYMENT_TYPES: Array<{
    payment_type_id: number;
    payment_type_name: string;
    is_active: number;
  }>;
  DEFAULT_SETTINGS: Array<{
    setting_key: string;
    setting_value: string;
  }>;
}

const FALLBACK_SEED_BUNDLE: SeedDataBundle = {
  DEFAULT_TAXES: [
    { tax_code_id: 1, tax_code_name: 'GST@0%', tax_rate: 0, tax_code_type: 1, tax_rate_type: null },
    { tax_code_id: 2, tax_code_name: 'GST@5%', tax_rate: 5, tax_code_type: 1, tax_rate_type: null },
    { tax_code_id: 3, tax_code_name: 'GST@12%', tax_rate: 12, tax_code_type: 1, tax_rate_type: null },
    { tax_code_id: 4, tax_code_name: 'GST@18%', tax_rate: 18, tax_code_type: 1, tax_rate_type: null },
    { tax_code_id: 5, tax_code_name: 'GST@28%', tax_rate: 28, tax_code_type: 1, tax_rate_type: null },
  ],
  DEFAULT_TAX_MAPPINGS: [],
  DEFAULT_UNITS: [
    { unit_id: 1, unit_name: 'PIECES', unit_short_name: 'PCS', unit_full_name_editable: 0, unit_deletable: 0 },
    { unit_id: 2, unit_name: 'BOX', unit_short_name: 'BOX', unit_full_name_editable: 0, unit_deletable: 1 },
  ],
  DEFAULT_PAYMENT_TYPES: [
    { payment_type_id: 1, payment_type_name: 'Cash', is_active: 1 },
    { payment_type_id: 2, payment_type_name: 'Cheque', is_active: 1 },
    { payment_type_id: 3, payment_type_name: 'Bank Transfer / UPI', is_active: 1 },
  ],
  DEFAULT_SETTINGS: [
    { setting_key: 'app_currency_symbol', setting_value: '₹' },
    { setting_key: 'app_amount_decimals', setting_value: '2' },
    { setting_key: 'tax_gst_enabled', setting_value: '1' },
  ],
};

function loadSeedBundle(): SeedDataBundle {
  const candidates = [
    path.resolve(__dirname, '../seed/default_data.js'),
    path.resolve(__dirname, '../seed/default_data.ts'),
    path.resolve(__dirname, '../seed/default_data.example.js'),
    path.resolve(__dirname, '../seed/default_data.example.ts'),
  ];
  for (const p of candidates) {
    if (!fs.existsSync(p)) continue;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const mod = require(p);
      if (mod && Array.isArray(mod.DEFAULT_TAXES)) {
        return {
          DEFAULT_TAXES: mod.DEFAULT_TAXES || FALLBACK_SEED_BUNDLE.DEFAULT_TAXES,
          DEFAULT_TAX_MAPPINGS: mod.DEFAULT_TAX_MAPPINGS || [],
          DEFAULT_UNITS: mod.DEFAULT_UNITS || FALLBACK_SEED_BUNDLE.DEFAULT_UNITS,
          DEFAULT_PAYMENT_TYPES: mod.DEFAULT_PAYMENT_TYPES || FALLBACK_SEED_BUNDLE.DEFAULT_PAYMENT_TYPES,
          DEFAULT_SETTINGS: mod.DEFAULT_SETTINGS || FALLBACK_SEED_BUNDLE.DEFAULT_SETTINGS,
        };
      }
    } catch {
      // Fallback safely to next candidate or built-in defaults
    }
  }
  return FALLBACK_SEED_BUNDLE;
}

export class MigrationRunner {
  private db: SQLiteConnection;

  constructor(db: SQLiteConnection) {
    this.db = db;
  }

  public runMigrations(): void {
    // 1. Ensure migrations ledger exists
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(64) PRIMARY KEY,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 2. Check if 001_initial_schema is applied
    const applied = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('001_initial_schema');

    if (!applied) {
      console.log('[Migration] Applying 001_initial_schema.sql...');
      this.applyInitialSchema();
      this.seedInitialData();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('001_initial_schema');
      console.log('[Migration] 001_initial_schema applied successfully.');
    } else {
      console.log('[Migration] 001_initial_schema is already applied.');
    }

    // 3. Check if 002_master_data_enhancements is applied
    const applied002 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('002_master_data_enhancements');

    if (!applied002) {
      console.log('[Migration] Applying 002_master_data_enhancements.sql...');
      this.applyMasterDataEnhancements();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('002_master_data_enhancements');
      console.log('[Migration] 002_master_data_enhancements applied successfully.');
    } else {
      console.log('[Migration] 002_master_data_enhancements is already applied.');
    }

    // 4. Check if 003_sales_and_transactions is applied
    const applied003 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('003_sales_and_transactions');

    if (!applied003) {
      console.log('[Migration] Applying 003_sales_and_transactions.sql...');
      this.applySalesAndTransactions();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('003_sales_and_transactions');
      console.log('[Migration] 003_sales_and_transactions applied successfully.');
    } else {
      console.log('[Migration] 003_sales_and_transactions is already applied.');
    }

    // 5. Check if 004_purchases_inventory_bom is applied
    const applied004 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('004_purchases_inventory_bom');

    if (!applied004) {
      console.log('[Migration] Applying 004_purchases_inventory_bom.sql...');
      this.applyPurchasesInventoryBOM();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('004_purchases_inventory_bom');
      console.log('[Migration] 004_purchases_inventory_bom applied successfully.');
    } else {
      console.log('[Migration] 004_purchases_inventory_bom is already applied.');
    }

    // 6. Check if 005_banking_settlement_ledger is applied
    const applied005 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('005_banking_settlement_ledger');

    if (!applied005) {
      console.log('[Migration] Applying 005_banking_settlement_ledger.sql...');
      this.applyBankingSettlementLedger();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('005_banking_settlement_ledger');
      console.log('[Migration] 005_banking_settlement_ledger applied successfully.');
    } else {
      console.log('[Migration] 005_banking_settlement_ledger is already applied.');
    }

    // 7. Check if 006_reports_and_gst_compliance is applied
    const applied006 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('006_reports_and_gst_compliance');

    if (!applied006) {
      console.log('[Migration] Applying 006_reports_and_gst_compliance.sql...');
      this.applyReportsAndGstCompliance();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('006_reports_and_gst_compliance');
      console.log('[Migration] 006_reports_and_gst_compliance applied successfully.');
    } else {
      console.log('[Migration] 006_reports_and_gst_compliance is already applied.');
    }

    // 8. Check if 008_roles_and_polish is applied
    const applied008 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('008_roles_and_polish');

    if (!applied008) {
      console.log('[Migration] Applying 008_roles_and_polish.sql...');
      this.applyRolesAndPolish();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('008_roles_and_polish');
      console.log('[Migration] 008_roles_and_polish applied successfully.');
    } else {
      console.log('[Migration] 008_roles_and_polish is already applied.');
    }

    // 9. Check if 009_vyapar_gap_closure is applied
    const applied009 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('009_vyapar_gap_closure');

    if (!applied009) {
      console.log('[Migration] Applying 009_vyapar_gap_closure.sql...');
      this.applyVyaparGapClosure();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('009_vyapar_gap_closure');
      console.log('[Migration] 009_vyapar_gap_closure applied successfully.');
    } else {
      console.log('[Migration] 009_vyapar_gap_closure is already applied.');
    }

    // 10. Check if 010_auth_and_2fa is applied
    const applied010 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('010_auth_and_2fa');

    if (!applied010) {
      console.log('[Migration] Applying 010_auth_and_2fa.sql...');
      this.applyAuthAnd2FA();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('010_auth_and_2fa');
      console.log('[Migration] 010_auth_and_2fa applied successfully.');
    } else {
      console.log('[Migration] 010_auth_and_2fa is already applied.');
    }

    // 11. Check if 011_phase18_treasury is applied
    const applied011 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('011_phase18_treasury');

    if (!applied011) {
      console.log('[Migration] Applying 011_phase18_treasury.sql...');
      this.applyPhase18Treasury();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('011_phase18_treasury');
      console.log('[Migration] 011_phase18_treasury applied successfully.');
    } else {
      console.log('[Migration] 011_phase18_treasury is already applied.');
    }

    // 12. Check if 012_inventory_warehouse_sync is applied
    const applied012 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('012_inventory_warehouse_sync');

    if (!applied012) {
      console.log('[Migration] Applying 012_inventory_warehouse_sync.sql...');
      this.applyPhase19InventorySync();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('012_inventory_warehouse_sync');
      console.log('[Migration] 012_inventory_warehouse_sync applied successfully.');
    } else {
      console.log('[Migration] 012_inventory_warehouse_sync is already applied.');
    }

    // 13. Check if 013_accounting_engine_pro is applied
    const applied013 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('013_accounting_engine_pro');

    if (!applied013) {
      console.log('[Migration] Applying 013_accounting_engine_pro.sql...');
      this.applyPhase20AccountingPro();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('013_accounting_engine_pro');
      console.log('[Migration] 013_accounting_engine_pro applied successfully.');
    } else {
      console.log('[Migration] 013_accounting_engine_pro is already applied.');
    }

    // 14. Check if 014_marketing_whatsapp is applied
    const applied014 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('014_marketing_whatsapp');

    if (!applied014) {
      console.log('[Migration] Applying 014_marketing_whatsapp.sql...');
      this.applyPhase22MarketingWhatsApp();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('014_marketing_whatsapp');
      console.log('[Migration] 014_marketing_whatsapp applied successfully.');
    } else {
      console.log('[Migration] 014_marketing_whatsapp is already applied.');
    }

    // 15. Check if 015_utilities_salesmen is applied
    const applied015 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('015_utilities_salesmen');

    if (!applied015) {
      console.log('[Migration] Applying 015_utilities_salesmen.sql...');
      this.applyPhase23UtilitiesSalesmen();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('015_utilities_salesmen');
      console.log('[Migration] 015_utilities_salesmen applied successfully.');
    } else {
      console.log('[Migration] 015_utilities_salesmen is already applied.');
    }

    // 16. Check if 016_rbac_and_activity_logs is applied
    const applied016 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('016_rbac_and_activity_logs');

    if (!applied016) {
      console.log('[Migration] Applying 016_rbac_and_activity_logs.sql...');
      this.applyPhase24RbacAndActivityLogs();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('016_rbac_and_activity_logs');
      console.log('[Migration] 016_rbac_and_activity_logs applied successfully.');
    } else {
      console.log('[Migration] 016_rbac_and_activity_logs is already applied.');
    }

    // 17. Check if 017_multi_device_sync is applied
    const applied017 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('017_multi_device_sync');

    if (!applied017) {
      console.log('[Migration] Applying 017_multi_device_sync.sql...');
      this.applyPhase25MultiDeviceSync();
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('017_multi_device_sync');
      console.log('[Migration] 017_multi_device_sync applied successfully.');
    } else {
      console.log('[Migration] 017_multi_device_sync is already applied.');
    }

    // 18. Check if 018_settings_tax_enhancements is applied
    const applied018 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('018_settings_tax_enhancements');

    if (!applied018) {
      console.log('[Migration] Applying 018_settings_tax_enhancements...');
      this.db.transaction(() => {
        this.ensureColumn('kb_tax_code', 'is_active', 'INTEGER DEFAULT 1');
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('018_settings_tax_enhancements');
      console.log('[Migration] 018_settings_tax_enhancements applied successfully.');
    }

    // 19. Check if 019_company_social_hub is applied
    const applied019 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('019_company_social_hub');

    if (!applied019) {
      console.log('[Migration] Applying 019_company_social_hub...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS company_social_channels (
            platform VARCHAR(32) PRIMARY KEY,
            is_connected INTEGER DEFAULT 0,
            handle_or_url VARCHAR(512) DEFAULT '',
            account_name VARCHAR(256) DEFAULT '',
            followers_label VARCHAR(64) DEFAULT '',
            auth_mode VARCHAR(32) DEFAULT 'NONE',
            encrypted_token_ref VARCHAR(512) DEFAULT '',
            last_synced_at DATETIME DEFAULT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS company_social_posts (
            post_id INTEGER PRIMARY KEY AUTOINCREMENT,
            title VARCHAR(256) DEFAULT '',
            message TEXT NOT NULL,
            media_path VARCHAR(1024) DEFAULT '',
            media_type VARCHAR(32) DEFAULT 'NONE',
            target_platforms_json TEXT NOT NULL DEFAULT '[]',
            results_json TEXT NOT NULL DEFAULT '{}',
            created_by VARCHAR(128) DEFAULT 'Owner',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          INSERT OR IGNORE INTO company_social_channels (platform, is_connected, auth_mode) VALUES
            ('whatsapp', 0, 'NONE'),
            ('youtube', 0, 'NONE'),
            ('instagram', 0, 'NONE'),
            ('twitter', 0, 'NONE'),
            ('facebook', 0, 'NONE'),
            ('google_business', 0, 'NONE');
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('019_company_social_hub');
      console.log('[Migration] 019_company_social_hub applied successfully.');
    }

    // 20. Check if 020_business_upi_ids is applied
    const applied020 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('020_business_upi_ids');

    if (!applied020) {
      console.log('[Migration] Applying 020_business_upi_ids.sql...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS business_upi_ids (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            upi_id TEXT NOT NULL,
            payee_name TEXT NOT NULL,
            label TEXT DEFAULT '',
            bank_account_id INTEGER NULL REFERENCES kb_bank_accounts(account_id) ON DELETE SET NULL,
            notes TEXT DEFAULT '',
            is_primary INTEGER NOT NULL DEFAULT 0,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE INDEX IF NOT EXISTS idx_business_upi_bank ON business_upi_ids(bank_account_id);
          CREATE INDEX IF NOT EXISTS idx_business_upi_primary ON business_upi_ids(is_primary);
          CREATE INDEX IF NOT EXISTS idx_business_upi_active ON business_upi_ids(is_active);
        `);

        // Migrate legacy JSON business_upi_profiles or single business_upi_id from kb_settings
        const existingCount = Number(
          (this.db.prepare('SELECT COUNT(*) as c FROM business_upi_ids').get() as any)?.c || 0
        );
        if (existingCount === 0) {
          const profilesRow = this.db
            .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'business_upi_profiles'")
            .get() as any;
          let inserted = 0;
          if (profilesRow?.setting_value) {
            try {
              const parsed = JSON.parse(profilesRow.setting_value);
              if (Array.isArray(parsed)) {
                const insStmt = this.db.prepare(`
                  INSERT INTO business_upi_ids (
                    upi_id, payee_name, label, bank_account_id, notes, is_primary, is_active
                  ) VALUES (?, ?, ?, ?, ?, ?, 1)
                `);
                for (const p of parsed) {
                  if (!p?.upi_id || !String(p.upi_id).includes('@')) continue;
                  const bankId =
                    p.bank_account_id &&
                    this.db
                      .prepare('SELECT account_id FROM kb_bank_accounts WHERE account_id = ? AND is_active = 1')
                      .get(Number(p.bank_account_id))
                      ? Number(p.bank_account_id)
                      : null;
                  insStmt.run(
                    String(p.upi_id).trim(),
                    String(p.payee_name || 'Business Merchant').trim(),
                    String(p.label || p.upi_id).trim(),
                    bankId,
                    String(p.notes || '').trim(),
                    p.is_primary ? 1 : 0
                  );
                  inserted++;
                }
              }
            } catch {
              // Ignore malformed legacy setting JSON
            }
          }

          if (inserted === 0) {
            const legacyUpiRow = this.db
              .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'business_upi_id'")
              .get() as any;
            const legacyPayeeRow = this.db
              .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'business_upi_payee_name'")
              .get() as any;
            const legacyUpi = String(legacyUpiRow?.setting_value || '').trim();
            if (legacyUpi && legacyUpi.includes('@')) {
              this.db
                .prepare(`
                  INSERT INTO business_upi_ids (
                    upi_id, payee_name, label, bank_account_id, notes, is_primary, is_active
                  ) VALUES (?, ?, 'Primary Business UPI', NULL, 'Migrated from Print Settings', 1, 1)
                `)
                .run(legacyUpi, String(legacyPayeeRow?.setting_value || 'Business Merchant').trim());
            }
          }
        }
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('020_business_upi_ids');
      console.log('[Migration] 020_business_upi_ids applied successfully.');
    }

    // 21. Check if 021_online_store is applied
    const applied021 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('021_online_store');

    if (!applied021) {
      console.log('[Migration] Applying 021_online_store.sql...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS online_store_config (
            config_id INTEGER PRIMARY KEY CHECK (config_id = 1),
            store_name TEXT NOT NULL DEFAULT 'My Online Store',
            tagline TEXT DEFAULT '',
            whatsapp_number TEXT DEFAULT '',
            upi_id TEXT DEFAULT '',
            theme_color TEXT DEFAULT '#2563EB',
            logo_data_url TEXT DEFAULT '',
            banner_message TEXT DEFAULT '',
            accept_cod INTEGER NOT NULL DEFAULT 1,
            accept_upi INTEGER NOT NULL DEFAULT 1,
            min_order_amount REAL NOT NULL DEFAULT 0,
            delivery_charge REAL NOT NULL DEFAULT 0,
            free_delivery_above REAL NOT NULL DEFAULT 0,
            custom_store_base_url TEXT DEFAULT '',
            drive_file_id TEXT DEFAULT '',
            drive_folder_id TEXT DEFAULT '',
            drive_public_url TEXT DEFAULT '',
            last_published_at TEXT DEFAULT '',
            is_live INTEGER NOT NULL DEFAULT 1,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS online_store_items (
            item_id INTEGER PRIMARY KEY REFERENCES kb_items(item_id) ON DELETE CASCADE,
            is_visible INTEGER NOT NULL DEFAULT 1,
            store_price_override REAL,
            store_description TEXT DEFAULT '',
            badge_text TEXT DEFAULT '',
            sort_order INTEGER NOT NULL DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE INDEX IF NOT EXISTS idx_online_store_items_visible
            ON online_store_items(is_visible, sort_order);

          CREATE TABLE IF NOT EXISTS online_store_orders (
            order_id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_code TEXT NOT NULL UNIQUE,
            customer_name TEXT NOT NULL DEFAULT 'Online Customer',
            customer_phone TEXT NOT NULL DEFAULT '',
            customer_address TEXT DEFAULT '',
            customer_notes TEXT DEFAULT '',
            payment_mode TEXT NOT NULL DEFAULT 'COD',
            items_json TEXT NOT NULL DEFAULT '[]',
            subtotal_amount REAL NOT NULL DEFAULT 0,
            delivery_charge REAL NOT NULL DEFAULT 0,
            total_amount REAL NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'NEW',
            converted_txn_id INTEGER NULL REFERENCES kb_transactions(txn_id) ON DELETE SET NULL,
            converted_ref_number TEXT DEFAULT '',
            source TEXT NOT NULL DEFAULT 'WHATSAPP',
            raw_message TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE INDEX IF NOT EXISTS idx_online_store_orders_status
            ON online_store_orders(status, created_at DESC);

          CREATE TABLE IF NOT EXISTS online_store_sync_logs (
            sync_log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            action TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'SUCCESS',
            items_count INTEGER NOT NULL DEFAULT 0,
            drive_file_id TEXT DEFAULT '',
            share_url TEXT DEFAULT '',
            details TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE INDEX IF NOT EXISTS idx_online_store_sync_logs_created
            ON online_store_sync_logs(created_at DESC);

          CREATE TABLE IF NOT EXISTS whatsapp_session_logs (
            session_log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'INFO',
            phone_number TEXT DEFAULT '',
            push_name TEXT DEFAULT '',
            details TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE INDEX IF NOT EXISTS idx_whatsapp_session_logs_created
            ON whatsapp_session_logs(created_at DESC);
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('021_online_store');
      console.log('[Migration] 021_online_store applied successfully.');
    }

    // 22. Check if 022_online_store_pro is applied
    const applied022 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('022_online_store_pro');

    if (!applied022) {
      console.log('[Migration] Applying 022_online_store_pro...');
      this.db.transaction(() => {
        this.ensureColumn('online_store_config', 'delivery_eta', "TEXT DEFAULT 'Same-Day Delivery'");
        this.ensureColumn('online_store_config', 'accept_pickup', 'INTEGER NOT NULL DEFAULT 1');
        this.ensureColumn('online_store_items', 'is_featured', 'INTEGER NOT NULL DEFAULT 0');
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('022_online_store_pro');
      console.log('[Migration] 022_online_store_pro applied successfully.');
    }

    // 23. Check if 023_user_credential_modes is applied
    const applied023 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('023_user_credential_modes');

    if (!applied023) {
      console.log('[Migration] Applying 023_user_credential_modes...');
      this.db.transaction(() => {
        this.ensureColumn('urp_users', 'credential_type', "TEXT NOT NULL DEFAULT 'PASSWORD'");
        this.ensureColumn('urp_users', 'credential_plain_enc', 'TEXT');
        this.ensureColumn('urp_users', 'custom_permissions_json', 'TEXT');
        this.ensureColumn('urp_users', 'require_auth_on_switch', 'INTEGER NOT NULL DEFAULT 1');
        this.db.exec(`
          UPDATE urp_users
          SET credential_type = 'NONE'
          WHERE UPPER(role) IN ('COUNTER_BILLER', 'BILLER')
            AND COALESCE(require_password, 0) = 0
            AND (password_hash IS NULL OR password_hash = '')
            AND (pin_hash IS NULL OR pin_hash = '');
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('023_user_credential_modes');
      console.log('[Migration] 023_user_credential_modes applied successfully.');
    }

    // 24. Check if 024_store_api_relay is applied
    const applied024 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('024_store_api_relay');

    if (!applied024) {
      console.log('[Migration] Applying 024_store_api_relay...');
      this.db.transaction(() => {
        this.ensureColumn('online_store_config', 'store_uid', 'TEXT');
        this.ensureColumn('online_store_config', 'store_api_secret', 'TEXT');
        this.ensureColumn(
          'online_store_config',
          'order_relay_url',
          "TEXT DEFAULT 'https://bgs-order-relay.mrxunknowngaming.workers.dev'"
        );
        this.ensureColumn(
          'online_store_config',
          'enable_direct_web_orders',
          'INTEGER NOT NULL DEFAULT 1'
        );
        this.db.exec(`
          UPDATE online_store_config
          SET order_relay_url = 'https://bgs-order-relay.mrxunknowngaming.workers.dev'
          WHERE order_relay_url IS NULL OR TRIM(order_relay_url) = '';
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('024_store_api_relay');
      console.log('[Migration] 024_store_api_relay applied successfully.');
    }

    // 25. Check if 025_online_sale_orders is applied
    const applied025 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('025_online_sale_orders');

    if (!applied025) {
      console.log('[Migration] Applying 025_online_sale_orders...');
      this.db.transaction(() => {
        this.ensureColumn('kb_transactions', 'is_online_order', 'INTEGER DEFAULT 0');
        this.ensureColumn('kb_transactions', 'online_order_id', 'INTEGER');
        this.ensureColumn('online_store_orders', 'linked_sale_order_txn_id', 'INTEGER');
        this.ensureColumn('online_store_orders', 'linked_sale_order_ref', "TEXT DEFAULT ''");
        this.db.exec(
          'CREATE INDEX IF NOT EXISTS idx_kb_txn_online_order ON kb_transactions(online_order_id);'
        );
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('025_online_sale_orders');
      console.log('[Migration] 025_online_sale_orders applied successfully.');
    }

    // 26. Check if 026_online_store_lifecycle is applied
    const applied026 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('026_online_store_lifecycle');

    if (!applied026) {
      console.log('[Migration] Applying 026_online_store_lifecycle...');
      this.db.transaction(() => {
        this.ensureColumn('online_store_config', 'accept_delivery', 'INTEGER NOT NULL DEFAULT 1');
        this.ensureColumn('online_store_orders', 'fulfillment_mode', "TEXT DEFAULT 'DELIVERY'");
        this.ensureColumn('online_store_orders', 'payment_received', 'INTEGER NOT NULL DEFAULT 0');
        this.ensureColumn('online_store_orders', 'gst_bill_sent', 'INTEGER NOT NULL DEFAULT 0');
        this.ensureColumn('online_store_orders', 'accepted_at', "TEXT DEFAULT ''");
        this.ensureColumn('online_store_orders', 'packed_dispatched_at', "TEXT DEFAULT ''");
        this.ensureColumn('online_store_orders', 'delivered_at', "TEXT DEFAULT ''");
        this.ensureColumn('online_store_orders', 'cancelled_at', "TEXT DEFAULT ''");
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS online_store_status_outbox (
            outbox_id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER NOT NULL,
            order_code TEXT NOT NULL,
            status TEXT NOT NULL,
            invoice_number TEXT DEFAULT '',
            payment_received INTEGER NOT NULL DEFAULT 0,
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
          );
          UPDATE online_store_orders SET status = 'PLACED' WHERE UPPER(COALESCE(status, '')) = 'NEW';
          UPDATE online_store_orders SET status = 'ACCEPTED' WHERE UPPER(COALESCE(status, '')) = 'CONFIRMED';
          UPDATE online_store_orders SET status = 'PACKED_DISPATCHED' WHERE UPPER(COALESCE(status, '')) = 'DISPATCHED';
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('026_online_store_lifecycle');
      console.log('[Migration] 026_online_store_lifecycle applied successfully.');
    }

    // 27. Check if 027_multi_currency_billing is applied
    const applied027 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('027_multi_currency_billing');

    if (!applied027) {
      console.log('[Migration] Applying 027_multi_currency_billing...');
      this.db.transaction(() => {
        this.ensureColumn('kb_transactions', 'txn_currency_code', "VARCHAR(8) DEFAULT ''");
        this.ensureColumn('kb_transactions', 'txn_exchange_rate', 'REAL DEFAULT 1.0');
        this.ensureColumn('kb_transactions', 'txn_foreign_total', 'REAL DEFAULT 0.0');
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('027_multi_currency_billing');
      console.log('[Migration] 027_multi_currency_billing applied successfully.');
    }

    const applied028 = this.db
      .prepare('SELECT 1 FROM schema_migrations WHERE version = ?')
      .get('028_company_security_policy');

    if (!applied028) {
      console.log('[Migration] Applying 028_company_security_policy...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS company_security_policy (
            firm_id INTEGER PRIMARY KEY,
            lock_mode TEXT NOT NULL DEFAULT 'NONE',
            pin_hash TEXT NOT NULL DEFAULT '',
            pin_salt TEXT NOT NULL DEFAULT '',
            policy_version INTEGER NOT NULL DEFAULT 1,
            locked_by_device_id TEXT NOT NULL DEFAULT '',
            owner_google_email TEXT NOT NULL DEFAULT '',
            offline_lease_hours INTEGER NOT NULL DEFAULT 72,
            revoked_device_ids_json TEXT NOT NULL DEFAULT '[]',
            updated_at_utc TEXT NOT NULL DEFAULT '',
            sync_uuid TEXT NOT NULL DEFAULT '',
            origin_device_id TEXT NOT NULL DEFAULT '',
            sync_version INTEGER NOT NULL DEFAULT 1,
            primary_host_device_id TEXT NOT NULL DEFAULT '',
            owner_auth_sig TEXT NOT NULL DEFAULT '',
            is_deleted INTEGER NOT NULL DEFAULT 0
          );
        `);

        const firmRow = this.db
          .prepare('SELECT firm_id FROM kb_firms ORDER BY firm_id ASC LIMIT 1')
          .get() as { firm_id?: number } | undefined;
        const defaultFirmId = Number(firmRow?.firm_id || 1);

        let initialLockMode = 'NONE';
        let ownerPinHash = '';
        let ownerPinSalt = '';
        let ownerGoogleEmail = '';
        try {
          const multiSetting = this.db
            .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'multi_user_pin_enabled' LIMIT 1")
            .get() as { setting_value?: string } | undefined;
          if (String(multiSetting?.setting_value || '') === '1') {
            initialLockMode = 'MULTI_USER_PIN';
          }
          const ownerUser = this.db
            .prepare(
              `SELECT email, pin_hash, pin_salt, password_hash, password_salt
               FROM urp_users
               WHERE UPPER(COALESCE(role, '')) IN ('OWNER', 'ADMIN')
               ORDER BY user_id ASC LIMIT 1`
            )
            .get() as any;
          if (ownerUser) {
            ownerGoogleEmail = String(ownerUser.email || '').trim().toLowerCase();
            if (initialLockMode !== 'NONE') {
              ownerPinHash = String(ownerUser.password_hash || ownerUser.pin_hash || '');
              ownerPinSalt = String(ownerUser.password_salt || ownerUser.pin_salt || '');
            }
          }
          if (!ownerGoogleEmail) {
            const recEmail = this.db
              .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'security_recovery_email' LIMIT 1")
              .get() as { setting_value?: string } | undefined;
            ownerGoogleEmail = String(recEmail?.setting_value || '').trim().toLowerCase();
          }
        } catch {
          // Optional seed fallback
        }

        const nowUtc = new Date().toISOString();
        this.db
          .prepare(
            `INSERT OR IGNORE INTO company_security_policy (
              firm_id, lock_mode, pin_hash, pin_salt, policy_version,
              locked_by_device_id, owner_google_email, offline_lease_hours,
              revoked_device_ids_json, updated_at_utc, sync_uuid, is_deleted
            ) VALUES (?, ?, ?, ?, 1, '', ?, 72, '[]', ?, ?, 0)`
          )
          .run(
            defaultFirmId,
            initialLockMode,
            ownerPinHash,
            ownerPinSalt,
            ownerGoogleEmail,
            nowUtc,
            `policy-firm-${defaultFirmId}`
          );
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('028_company_security_policy');
      console.log('[Migration] 028_company_security_policy applied successfully.');
    }

    // Ensure sync metadata columns exist on company_security_policy even for DBs migrated earlier
    try {
      const hasPolicyTable = this.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'company_security_policy'")
        .get();
      if (hasPolicyTable) {
        this.ensureColumn('company_security_policy', 'origin_device_id', "TEXT DEFAULT ''");
        this.ensureColumn('company_security_policy', 'sync_version', 'INTEGER DEFAULT 1');
        this.ensureColumn('company_security_policy', 'primary_host_device_id', "TEXT DEFAULT ''");
        this.ensureColumn('company_security_policy', 'owner_auth_sig', "TEXT DEFAULT ''");
      }
    } catch {
      // ignore if table absent
    }

    // Migration 029: Composite Performance Indexes for sub-20ms queries on 95MB+ databases
    const applied029 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('029_performance_composite_indexes');
    if (!applied029) {
      console.log('[Migration] Applying 029_performance_composite_indexes...');
      const indexStatements = [
        'CREATE INDEX IF NOT EXISTS idx_txn_firm_type_date ON kb_transactions (txn_firm_id, txn_type, txn_date DESC)',
        'CREATE INDEX IF NOT EXISTS idx_txn_name_type_date ON kb_transactions (txn_name_id, txn_type, txn_date DESC)',
        'CREATE INDEX IF NOT EXISTS idx_txn_type_status_date ON kb_transactions (txn_type, txn_status, txn_date DESC)',
        'CREATE INDEX IF NOT EXISTS idx_txn_ref_number_char ON kb_transactions (txn_ref_number_char)',
        'CREATE INDEX IF NOT EXISTS idx_txn_converted_from ON kb_transactions (converted_from_txn_id)',
        'CREATE INDEX IF NOT EXISTS idx_lineitems_txn_id ON kb_lineitems (lineitem_txn_id)',
        'CREATE INDEX IF NOT EXISTS idx_lineitems_item_id ON kb_lineitems (item_id)',
        'CREATE INDEX IF NOT EXISTS idx_linked_txn_source ON kb_linked_transactions (source_txn_id)',
        'CREATE INDEX IF NOT EXISTS idx_linked_txn_dest ON kb_linked_transactions (target_txn_id)',
        'CREATE INDEX IF NOT EXISTS idx_names_active_type_name ON kb_names (name_is_active, name_type, full_name)',
        'CREATE INDEX IF NOT EXISTS idx_items_active_name ON kb_items (item_is_active, item_name)',
        'CREATE INDEX IF NOT EXISTS idx_item_adj_item_id ON kb_item_adjustments (item_id)',
        'CREATE INDEX IF NOT EXISTS idx_item_adj_date ON kb_item_adjustments (adjustment_date)',
        'CREATE INDEX IF NOT EXISTS idx_txn_date_type_firm ON kb_transactions (txn_date, txn_type, txn_firm_id)',
      ];
      this.db.transaction(() => {
        for (const sql of indexStatements) {
          try {
            this.db.exec(sql);
          } catch {
            // Skip gracefully if a table/column is absent
          }
        }
        try {
          this.db.exec('ANALYZE;');
        } catch {
          // non-fatal
        }
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('029_performance_composite_indexes');
      console.log('[Migration] 029_performance_composite_indexes applied successfully.');
    }

    // Migration 030: Covering ORDER BY / POS / Item-History indexes (eliminates TEMP B-TREE sorts)
    const applied030 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('030_covering_order_and_pos_indexes');
    if (!applied030) {
      console.log('[Migration] Applying 030_covering_order_and_pos_indexes...');
      const idx030 = [
        'CREATE INDEX IF NOT EXISTS idx_txn_type_date_id ON kb_transactions (txn_type, txn_date DESC, txn_id DESC)',
        'CREATE INDEX IF NOT EXISTS idx_txn_type_sub_date_id ON kb_transactions (txn_type, txn_sub_type, txn_date DESC, txn_id DESC)',
        'CREATE INDEX IF NOT EXISTS idx_txn_firm_type_date_id ON kb_transactions (txn_firm_id, txn_type, txn_date DESC, txn_id DESC)',
        'CREATE INDEX IF NOT EXISTS idx_txn_name_type_date_id ON kb_transactions (txn_name_id, txn_type, txn_date DESC, txn_id DESC)',
        'CREATE INDEX IF NOT EXISTS idx_lineitems_item_txn ON kb_lineitems (item_id, lineitem_txn_id)',
        'CREATE INDEX IF NOT EXISTS idx_item_adj_item_date ON kb_item_adjustments (item_id, adjustment_date DESC)',
      ];
      this.db.transaction(() => {
        for (const sql of idx030) {
          try {
            this.db.exec(sql);
          } catch {
            // Skip gracefully if a table/column is absent
          }
        }
        try {
          this.db.exec('ANALYZE;');
        } catch {
          // non-fatal
        }
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('030_covering_order_and_pos_indexes');
      console.log('[Migration] 030_covering_order_and_pos_indexes applied successfully.');
    }

    // Migration 031: Prune 4 redundant overlapping indexes on kb_transactions
    // superseded by the _id / _char composite versions from migrations 029 & 030.
    const applied031 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('031_prune_redundant_txn_indexes');
    if (!applied031) {
      console.log('[Migration] Applying 031_prune_redundant_txn_indexes...');
      const existing = new Set<string>(
        (this.db.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='kb_transactions'`).all() as any[]).map(
          (r) => String(r.name)
        )
      );
      const replacements: Array<[string, string]> = [
        ['idx_txn_type_date', 'idx_txn_type_date_id'],
        ['idx_txn_firm_type_date', 'idx_txn_firm_type_date_id'],
        ['idx_txn_name_type_date', 'idx_txn_name_type_date_id'],
        ['idx_txn_ref_num', 'idx_txn_ref_number_char'],
      ];
      this.db.transaction(() => {
        for (const [oldIdx, newIdx] of replacements) {
          if (existing.has(oldIdx) && existing.has(newIdx)) {
            try {
              this.db.exec(`DROP INDEX IF EXISTS ${oldIdx}`);
            } catch {
              // non-fatal
            }
          }
        }
        try {
          this.db.exec('ANALYZE;');
        } catch {
          // non-fatal
        }
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('031_prune_redundant_txn_indexes');
      console.log('[Migration] 031_prune_redundant_txn_indexes applied successfully.');
    }

    // Migration 032: FTS5 virtual tables for instant global search (transactions, names, items)
    const applied032 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('032_fts5_global_search');
    if (!applied032) {
      console.log('[Migration] Applying 032_fts5_global_search...');
      const ftsStatements = [
        // Transactions FTS5
        `CREATE VIRTUAL TABLE IF NOT EXISTS fts_transactions USING fts5(
          txn_ref_number_char,
          txn_description,
          content='kb_transactions',
          content_rowid='txn_id'
        )`,
        `INSERT INTO fts_transactions(rowid, txn_ref_number_char, txn_description)
         SELECT txn_id, COALESCE(txn_ref_number_char, ''), COALESCE(txn_description, '') FROM kb_transactions`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_txn_ai AFTER INSERT ON kb_transactions BEGIN
           INSERT INTO fts_transactions(rowid, txn_ref_number_char, txn_description)
           VALUES (new.txn_id, COALESCE(new.txn_ref_number_char, ''), COALESCE(new.txn_description, ''));
         END`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_txn_ad AFTER DELETE ON kb_transactions BEGIN
           INSERT INTO fts_transactions(fts_transactions, rowid, txn_ref_number_char, txn_description)
           VALUES ('delete', old.txn_id, COALESCE(old.txn_ref_number_char, ''), COALESCE(old.txn_description, ''));
         END`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_txn_au AFTER UPDATE ON kb_transactions BEGIN
           INSERT INTO fts_transactions(fts_transactions, rowid, txn_ref_number_char, txn_description)
           VALUES ('delete', old.txn_id, COALESCE(old.txn_ref_number_char, ''), COALESCE(old.txn_description, ''));
           INSERT INTO fts_transactions(rowid, txn_ref_number_char, txn_description)
           VALUES (new.txn_id, COALESCE(new.txn_ref_number_char, ''), COALESCE(new.txn_description, ''));
         END`,
        // Names / Parties FTS5
        `CREATE VIRTUAL TABLE IF NOT EXISTS fts_names USING fts5(
          full_name,
          phone_number,
          email,
          gstin,
          content='kb_names',
          content_rowid='name_id'
        )`,
        `INSERT INTO fts_names(rowid, full_name, phone_number, email, gstin)
         SELECT name_id, COALESCE(full_name, ''), COALESCE(phone_number, ''), COALESCE(email, ''), COALESCE(gstin, '') FROM kb_names`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_names_ai AFTER INSERT ON kb_names BEGIN
           INSERT INTO fts_names(rowid, full_name, phone_number, email, gstin)
           VALUES (new.name_id, COALESCE(new.full_name, ''), COALESCE(new.phone_number, ''), COALESCE(new.email, ''), COALESCE(new.gstin, ''));
         END`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_names_ad AFTER DELETE ON kb_names BEGIN
           INSERT INTO fts_names(fts_names, rowid, full_name, phone_number, email, gstin)
           VALUES ('delete', old.name_id, COALESCE(old.full_name, ''), COALESCE(old.phone_number, ''), COALESCE(old.email, ''), COALESCE(old.gstin, ''));
         END`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_names_au AFTER UPDATE ON kb_names BEGIN
           INSERT INTO fts_names(fts_names, rowid, full_name, phone_number, email, gstin)
           VALUES ('delete', old.name_id, COALESCE(old.full_name, ''), COALESCE(old.phone_number, ''), COALESCE(old.email, ''), COALESCE(old.gstin, ''));
           INSERT INTO fts_names(rowid, full_name, phone_number, email, gstin)
           VALUES (new.name_id, COALESCE(new.full_name, ''), COALESCE(new.phone_number, ''), COALESCE(new.email, ''), COALESCE(new.gstin, ''));
         END`,
        // Items FTS5
        `CREATE VIRTUAL TABLE IF NOT EXISTS fts_items USING fts5(
          item_name,
          item_code,
          item_hsn_sac_code,
          content='kb_items',
          content_rowid='item_id'
        )`,
        `INSERT INTO fts_items(rowid, item_name, item_code, item_hsn_sac_code)
         SELECT item_id, COALESCE(item_name, ''), COALESCE(item_code, ''), COALESCE(item_hsn_sac_code, '') FROM kb_items`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_items_ai AFTER INSERT ON kb_items BEGIN
           INSERT INTO fts_items(rowid, item_name, item_code, item_hsn_sac_code)
           VALUES (new.item_id, COALESCE(new.item_name, ''), COALESCE(new.item_code, ''), COALESCE(new.item_hsn_sac_code, ''));
         END`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_items_ad AFTER DELETE ON kb_items BEGIN
           INSERT INTO fts_items(fts_items, rowid, item_name, item_code, item_hsn_sac_code)
           VALUES ('delete', old.item_id, COALESCE(old.item_name, ''), COALESCE(old.item_code, ''), COALESCE(old.item_hsn_sac_code, ''));
         END`,
        `CREATE TRIGGER IF NOT EXISTS trg_fts_items_au AFTER UPDATE ON kb_items BEGIN
           INSERT INTO fts_items(fts_items, rowid, item_name, item_code, item_hsn_sac_code)
           VALUES ('delete', old.item_id, COALESCE(old.item_name, ''), COALESCE(old.item_code, ''), COALESCE(old.item_hsn_sac_code, ''));
           INSERT INTO fts_items(rowid, item_name, item_code, item_hsn_sac_code)
           VALUES (new.item_id, COALESCE(new.item_name, ''), COALESCE(new.item_code, ''), COALESCE(new.item_hsn_sac_code, ''));
         END`,
      ];
      for (const sql of ftsStatements) {
        try {
          this.db.exec(sql);
        } catch (err) {
          console.warn('[Migration 032] FTS5 statement skipped:', (err as any)?.message || err);
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('032_fts5_global_search');
      console.log('[Migration] 032_fts5_global_search applied successfully.');
    }

    // Migration 033: Append-only voucher audit trail (kb_audit_log)
    const applied033 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('033_voucher_audit_log');
    if (!applied033) {
      console.log('[Migration] Applying 033_voucher_audit_log...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS kb_audit_log (
            audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_id INTEGER,
            ref_number TEXT,
            action TEXT NOT NULL,
            actor TEXT NOT NULL DEFAULT 'Owner',
            before_json TEXT,
            after_json TEXT,
            created_at_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
          );
          CREATE INDEX IF NOT EXISTS idx_audit_entity ON kb_audit_log(entity_type, entity_id, created_at_utc DESC);
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('033_voucher_audit_log');
      console.log('[Migration] 033_voucher_audit_log applied successfully.');
    }

    // Migration 034: Fix fts_names column mismatch (kb_names uses name_gstin_number, not gstin)
    const applied034 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('034_fix_fts_names');
    if (!applied034) {
      console.log('[Migration] Applying 034_fix_fts_names...');
      this.db.transaction(() => {
        this.db.exec(`
          DROP TRIGGER IF EXISTS trg_fts_names_ai;
          DROP TRIGGER IF EXISTS trg_fts_names_ad;
          DROP TRIGGER IF EXISTS trg_fts_names_au;
          DROP TABLE IF EXISTS fts_names;
          CREATE VIRTUAL TABLE fts_names USING fts5(
            full_name,
            phone_number,
            email,
            name_gstin_number,
            content='kb_names',
            content_rowid='name_id'
          );
          INSERT INTO fts_names(rowid, full_name, phone_number, email, name_gstin_number)
          SELECT name_id, COALESCE(full_name, ''), COALESCE(phone_number, ''), COALESCE(email, ''), COALESCE(name_gstin_number, '')
          FROM kb_names;
          CREATE TRIGGER trg_fts_names_ai AFTER INSERT ON kb_names BEGIN
            INSERT INTO fts_names(rowid, full_name, phone_number, email, name_gstin_number)
            VALUES (new.name_id, COALESCE(new.full_name, ''), COALESCE(new.phone_number, ''), COALESCE(new.email, ''), COALESCE(new.name_gstin_number, ''));
          END;
          CREATE TRIGGER trg_fts_names_ad AFTER DELETE ON kb_names BEGIN
            INSERT INTO fts_names(fts_names, rowid, full_name, phone_number, email, name_gstin_number)
            VALUES ('delete', old.name_id, COALESCE(old.full_name, ''), COALESCE(old.phone_number, ''), COALESCE(old.email, ''), COALESCE(old.name_gstin_number, ''));
          END;
          CREATE TRIGGER trg_fts_names_au AFTER UPDATE ON kb_names BEGIN
            INSERT INTO fts_names(fts_names, rowid, full_name, phone_number, email, name_gstin_number)
            VALUES ('delete', old.name_id, COALESCE(old.full_name, ''), COALESCE(old.phone_number, ''), COALESCE(old.email, ''), COALESCE(old.name_gstin_number, ''));
            INSERT INTO fts_names(rowid, full_name, phone_number, email, name_gstin_number)
            VALUES (new.name_id, COALESCE(new.full_name, ''), COALESCE(new.phone_number, ''), COALESCE(new.email, ''), COALESCE(new.name_gstin_number, ''));
          END;
        `);
      });
      this.db
        .prepare('INSERT INTO schema_migrations (version) VALUES (?)')
        .run('034_fix_fts_names');
      console.log('[Migration] 034_fix_fts_names applied successfully.');
    }

    // 35. Idempotent one-time Title Case normalization for item, category & party display names
    const applied035 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('035_normalize_title_case');
    if (!applied035) {
      console.log('[Migration] Applying 035_normalize_title_case...');
      this.db.transaction(() => {
        const tableCols = (tbl: string): Set<string> => {
          try {
            const rows = this.db.prepare(`PRAGMA table_info("${tbl}")`).all() as Array<{ name: string }>;
            return new Set(rows.map((r) => String(r.name || '').toLowerCase()));
          } catch {
            return new Set();
          }
        };

        const itemCols = tableCols('kb_items');
        if (itemCols.has('item_id') && itemCols.has('item_name')) {
          const items = this.db.prepare('SELECT item_id, item_name FROM kb_items').all() as Array<{
            item_id: number;
            item_name: string;
          }>;
          const updItem = this.db.prepare('UPDATE kb_items SET item_name = ? WHERE item_id = ?');
          for (const it of items) {
            const next = toTitleCase(it.item_name);
            if (next && next !== it.item_name) {
              updItem.run(next, it.item_id);
            }
          }
        }

        const catCols = tableCols('kb_item_categories');
        if (catCols.has('category_id') && catCols.has('category_name')) {
          const cats = this.db
            .prepare('SELECT category_id, category_name FROM kb_item_categories')
            .all() as Array<{ category_id: number; category_name: string }>;
          const updCat = this.db.prepare('UPDATE kb_item_categories SET category_name = ? WHERE category_id = ?');
          for (const c of cats) {
            const next = toTitleCase(c.category_name);
            if (next && next !== c.category_name) {
              updCat.run(next, c.category_id);
            }
          }
        }

        const nameCols = tableCols('kb_names');
        if (nameCols.has('name_id') && nameCols.has('full_name')) {
          const names = this.db.prepare('SELECT name_id, full_name FROM kb_names').all() as Array<{
            name_id: number;
            full_name: string;
          }>;
          const updName = this.db.prepare('UPDATE kb_names SET full_name = ? WHERE name_id = ?');
          for (const n of names) {
            const next = toTitleCase(n.full_name);
            if (next && next !== n.full_name) {
              updName.run(next, n.name_id);
            }
          }
        }

        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('035_normalize_title_case');
      });
      console.log('[Migration] 035_normalize_title_case applied successfully.');
    }

    // 36. Idempotent cleanup: remove synthetic 'Cash Sale' party row(s) while preserving transactions
    const applied036 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('036_remove_cash_sale_party');

    if (!applied036) {
      console.log('[Migration] Applying 036_remove_cash_sale_party...');
      this.db.transaction(() => {
        const cashRows = this.db
          .prepare("SELECT name_id FROM kb_names WHERE LOWER(TRIM(full_name)) = 'cash sale'")
          .all() as Array<{ name_id: number }>;

        if (cashRows.length > 0) {
          const nullTxnStmt = this.db.prepare(
            'UPDATE kb_transactions SET txn_name_id = NULL WHERE txn_name_id = ?'
          );
          const delPartyStmt = this.db.prepare('DELETE FROM kb_names WHERE name_id = ?');
          for (const row of cashRows) {
            nullTxnStmt.run(row.name_id);
            delPartyStmt.run(row.name_id);
          }
          console.log(`[Migration] Removed ${cashRows.length} synthetic 'Cash Sale' party row(s).`);
        }

        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('036_remove_cash_sale_party');
      });
      console.log('[Migration] 036_remove_cash_sale_party applied successfully.');
    }

    // 37. Drop redundant duplicate lineitem indexes & ensure ANALYZE stats are fresh
    const applied037 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('037_cleanup_duplicate_lineitem_indexes');

    if (!applied037) {
      console.log('[Migration] Applying 037_cleanup_duplicate_lineitem_indexes...');
      this.db.transaction(() => {
        this.db.exec(`
          DROP INDEX IF EXISTS idx_lineitems_txn_id;
          DROP INDEX IF EXISTS idx_lineitems_item_id;
          DROP INDEX IF EXISTS idx_lineitems_item_txn;
          CREATE INDEX IF NOT EXISTS idx_txn_converted_from ON kb_transactions(converted_from_txn_id);
        `);
        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('037_cleanup_duplicate_lineitem_indexes');
      });
      try {
        this.db.exec('ANALYZE;');
      } catch {
        // non-fatal
      }
      console.log('[Migration] 037_cleanup_duplicate_lineitem_indexes applied successfully.');
    }

    // 38. Strip duplicated base64 logo/signature blobs from print_config_v2 JSON & reclaim space
    const applied038 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('038_strip_print_config_blobs');

    if (!applied038) {
      console.log('[Migration] Applying 038_strip_print_config_blobs...');
      let strippedPrintConfig = false;
      this.db.transaction(() => {
        try {
          const cfgRow = this.db
            .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'print_config_v2'")
            .get() as { setting_value?: string } | undefined;
          if (cfgRow?.setting_value) {
            const parsed = JSON.parse(cfgRow.setting_value);
            if (parsed && typeof parsed === 'object') {
              let changed = false;
              if (typeof parsed.logoDataUrl === 'string' && parsed.logoDataUrl.length > 0) {
                parsed.logoDataUrl = '';
                changed = true;
              }
              if (typeof parsed.signatureDataUrl === 'string' && parsed.signatureDataUrl.length > 0) {
                parsed.signatureDataUrl = '';
                changed = true;
              }
              if (changed) {
                this.db
                  .prepare("UPDATE kb_settings SET setting_value = ? WHERE setting_key = 'print_config_v2'")
                  .run(JSON.stringify(parsed));
                strippedPrintConfig = true;
              }
            }
          }
        } catch {
          // non-fatal if kb_settings doesn't exist or JSON is malformed
        }

        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('038_strip_print_config_blobs');
      });
      if (strippedPrintConfig) {
        try {
          this.db.exec('PRAGMA incremental_vacuum;');
        } catch {
          // non-fatal
        }
      }
      console.log('[Migration] 038_strip_print_config_blobs applied successfully.');
    }

    // 39. Composite partial indexes for fast bank statement queries & backfill blank bank names / unmapped bank txns
    const applied039 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('039_bank_statement_indexes');

    if (!applied039) {
      console.log('[Migration] Applying 039_bank_statement_indexes...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE INDEX IF NOT EXISTS idx_txn_bank_date_id
            ON kb_transactions(bank_account_id, txn_date DESC, txn_id DESC)
            WHERE COALESCE(is_deleted, 0) = 0;
          CREATE INDEX IF NOT EXISTS idx_txn_payment_type_date_id
            ON kb_transactions(txn_payment_type_id, txn_date DESC, txn_id DESC)
            WHERE COALESCE(is_deleted, 0) = 0;
        `);

        // Ensure bank accounts imported from Vyapar have account_name populated
        try {
          this.db.exec(`
            UPDATE kb_bank_accounts
            SET account_name = account_display_name
            WHERE COALESCE(TRIM(account_name), '') = ''
              AND COALESCE(TRIM(account_display_name), '') != '';
          `);
        } catch {
          // non-fatal
        }

        // Backfill unmapped bank-mode transactions (3=Bank, 4=UPI, 5=Credit Card, 6=Debit Card) to default bank account
        try {
          const defaultBank = this.db
            .prepare(`
              SELECT account_id FROM kb_bank_accounts
              WHERE account_id > 1 AND account_type = 1 AND is_active = 1
                AND LOWER(COALESCE(account_display_name, '')) NOT LIKE '%cheque%'
              ORDER BY is_default DESC, account_id ASC
              LIMIT 1
            `)
            .get() as { account_id?: number } | undefined;
          if (defaultBank?.account_id) {
            this.db
              .prepare(`
                UPDATE kb_transactions
                SET bank_account_id = ?
                WHERE txn_payment_type_id IN (3, 4, 5, 6)
                  AND (bank_account_id IS NULL OR bank_account_id = 1)
                  AND COALESCE(is_deleted, 0) = 0
              `)
              .run(defaultBank.account_id);
          }
        } catch {
          // non-fatal
        }

        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('039_bank_statement_indexes');
      });
      try {
        this.db.exec('ANALYZE;');
      } catch {
        // non-fatal
      }
      console.log('[Migration] 039_bank_statement_indexes applied successfully.');
    }

    // 40. App-wide composite indexes for sub-50ms Day Book, Items, Parties & Lineitem lookups
    const applied040 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('040_appwide_performance_indexes');

    if (!applied040) {
      console.log('[Migration] Applying 040_appwide_performance_indexes...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE INDEX IF NOT EXISTS idx_txn_date_id
            ON kb_transactions(txn_date DESC, txn_id DESC)
            WHERE COALESCE(is_deleted, 0) = 0;
          CREATE INDEX IF NOT EXISTS idx_txn_type_status_date_id
            ON kb_transactions(txn_type, txn_status, txn_date DESC, txn_id DESC)
            WHERE COALESCE(is_deleted, 0) = 0;
          CREATE INDEX IF NOT EXISTS idx_lineitems_txn_item
            ON kb_lineitems(lineitem_txn_id, item_id);
          CREATE INDEX IF NOT EXISTS idx_items_active_name
            ON kb_items(item_is_active, item_name);
          CREATE INDEX IF NOT EXISTS idx_names_active_name
            ON kb_names(name_is_active, full_name);
        `);
        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('040_appwide_performance_indexes');
      });
      try {
        this.db.exec('ANALYZE;');
      } catch {
        // non-fatal
      }
      console.log('[Migration] 040_appwide_performance_indexes applied successfully.');
    }

    const applied041 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get('041_audit_query_plan_indexes');

    if (!applied041) {
      console.log('[Migration] Applying 041_audit_query_plan_indexes...');
      this.db.transaction(() => {
        this.db.exec(`
          CREATE INDEX IF NOT EXISTS idx_names_type_active_amount
            ON kb_names(name_type, name_is_active, amount);
          CREATE INDEX IF NOT EXISTS idx_linked_txn_payment
            ON kb_linked_transactions(payment_txn_id);
          CREATE INDEX IF NOT EXISTS idx_linked_txn_invoice
            ON kb_linked_transactions(invoice_txn_id);
          CREATE INDEX IF NOT EXISTS idx_txn_cash_register
            ON kb_transactions(bank_account_id, txn_payment_type_id, is_deleted, txn_status, txn_date DESC, txn_id DESC);
        `);
        this.db
          .prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)')
          .run('041_audit_query_plan_indexes');
      });
      console.log('[Migration] 041_audit_query_plan_indexes applied successfully.');
    }

    // Idempotent startup cleanup: remove legacy 'Administrator' & consolidate strictly ONE Master OWNER
    this.consolidateSingleMasterOwner();
  }

  private consolidateSingleMasterOwner(): void {
    const hasUsers = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='urp_users'")
      .get();
    if (!hasUsers) return;

    const candidates = this.db
      .prepare(
        `SELECT *
         FROM urp_users
         WHERE UPPER(COALESCE(role, '')) IN ('OWNER', 'ADMIN')
            OR LOWER(TRIM(COALESCE(username, ''))) = 'administrator'
         ORDER BY
           CASE WHEN LOWER(TRIM(COALESCE(username, ''))) NOT IN ('', 'owner', 'admin', 'administrator') THEN 0 ELSE 1 END,
           CASE WHEN COALESCE(email, '') <> '' THEN 0 ELSE 1 END,
           CASE WHEN is_active = 1 THEN 0 ELSE 1 END,
           user_id ASC`
      )
      .all() as any[];

    if (candidates.length === 0) {
      this.db
        .prepare(
          `INSERT INTO urp_users (username, role, is_active)
           VALUES ('Owner', 'OWNER', 1)`
        )
        .run();
      return;
    }

    const primary = candidates[0];
    const generic = new Set(['', 'owner', 'admin', 'administrator']);
    const rawName = String(primary.username || '').trim();
    const nextUsername = generic.has(rawName.toLowerCase()) ? 'Owner' : rawName;

    const needsCleanup =
      candidates.length > 1 ||
      String(primary.role || '').toUpperCase() !== 'OWNER' ||
      Number(primary.is_active) !== 1 ||
      rawName.toLowerCase() === 'administrator';

    if (!needsCleanup) return;

    this.db.transaction(() => {
      for (const dup of candidates.slice(1)) {
        try {
          this.db.prepare('UPDATE urp_users SET created_by_user_id = ? WHERE created_by_user_id = ?').run(
            primary.user_id,
            dup.user_id
          );
        } catch {
          // column may not exist on very old DBs
        }
        try {
          this.db.prepare('UPDATE kb_activity_logs SET user_id = ? WHERE user_id = ?').run(
            primary.user_id,
            dup.user_id
          );
        } catch {
          // activity logs table may not exist yet
        }
        this.db.prepare('DELETE FROM urp_users WHERE user_id = ?').run(dup.user_id);
      }

      this.db
        .prepare(
          `UPDATE urp_users
           SET username = ?, role = 'OWNER', is_active = 1, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = ?`
        )
        .run(nextUsername, primary.user_id);
    });
  }

  private ensureColumn(table: string, column: string, colDef: string): void {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
    const hasCol = cols.some((c: any) => c.name === column);
    if (!hasCol) {
      console.log(`[Migration] Adding column ${column} to ${table}...`);
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colDef};`);
    }
  }

  private applyMasterDataEnhancements(): void {
    const possiblePaths = [
      path.join(__dirname, '002_master_data_enhancements.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/002_master_data_enhancements.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/002_master_data_enhancements.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/002_master_data_enhancements.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/002_master_data_enhancements.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 002_master_data_enhancements.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);

      // Ensure columns in kb_names
      this.ensureColumn('kb_names', 'opening_balance', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_names', 'opening_balance_type', "VARCHAR(20) DEFAULT 'to_receive'");
      this.ensureColumn('kb_names', 'gst_type', "VARCHAR(32) DEFAULT 'Unregistered'");
      this.ensureColumn('kb_names', 'party_group_id', 'INTEGER DEFAULT 1');

      // Ensure columns in kb_items
      this.ensureColumn('kb_items', 'category_id', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_items', 'item_location', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('kb_items', 'opening_stock_quantity', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_items', 'opening_stock_price', 'DOUBLE DEFAULT 0.0');
    });
  }

  private applySalesAndTransactions(): void {
    const possiblePaths = [
      path.join(__dirname, '003_sales_and_transactions.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/003_sales_and_transactions.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/003_sales_and_transactions.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/003_sales_and_transactions.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/003_sales_and_transactions.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 003_sales_and_transactions.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);

      // Ensure columns in kb_transactions
      this.ensureColumn('kb_transactions', 'txn_total_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_transactions', 'txn_sub_type', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_transactions', 'converted_from_txn_id', 'INTEGER');
      this.ensureColumn('kb_transactions', 'txn_cgst_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_transactions', 'txn_sgst_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_transactions', 'txn_igst_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_transactions', 'txn_cess_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_transactions', 'txn_additional_charges_json', "TEXT DEFAULT '[]'");
      this.ensureColumn('kb_transactions', 'txn_notes', "TEXT DEFAULT ''");
      this.ensureColumn('kb_transactions', 'txn_terms', "TEXT DEFAULT ''");

      // Ensure columns in kb_lineitems
      this.ensureColumn('kb_lineitems', 'lineitem_tax_type', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_lineitems', 'lineitem_cgst_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_lineitems', 'lineitem_sgst_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_lineitems', 'lineitem_igst_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_lineitems', 'lineitem_taxable_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_lineitems', 'lineitem_cess_percent', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_lineitems', 'lineitem_cess_amount', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('kb_lineitems', 'lineitem_hsn_sac_code', "VARCHAR(32) DEFAULT ''");
      this.ensureColumn('kb_lineitems', 'lineitem_unit_conversion_rate', 'DOUBLE DEFAULT 1.0');
    });
  }

  private applyPurchasesInventoryBOM(): void {
    const possiblePaths = [
      path.join(__dirname, '004_purchases_inventory_bom.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/004_purchases_inventory_bom.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/004_purchases_inventory_bom.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/004_purchases_inventory_bom.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/004_purchases_inventory_bom.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 004_purchases_inventory_bom.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);

      // Ensure purchases & ITC columns in kb_transactions
      this.ensureColumn('kb_transactions', 'txn_itc_applicable', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_transactions', 'supplier_invoice_number', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'supplier_invoice_date', "VARCHAR(32) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'store_id', 'INTEGER DEFAULT 1');

      // Ensure batch & serial tracking flags in kb_items
      this.ensureColumn('kb_items', 'track_batch', 'INTEGER DEFAULT 0');
      this.ensureColumn('kb_items', 'track_serial', 'INTEGER DEFAULT 0');

      // Ensure lineitem batch & serial fields in kb_lineitems
      this.ensureColumn('kb_lineitems', 'lineitem_batch_number', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('kb_lineitems', 'lineitem_serial_number', "VARCHAR(256) DEFAULT ''");
    });
  }

  private applyBankingSettlementLedger(): void {
    const possiblePaths = [
      path.join(__dirname, '005_banking_settlement_ledger.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/005_banking_settlement_ledger.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/005_banking_settlement_ledger.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/005_banking_settlement_ledger.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/005_banking_settlement_ledger.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 005_banking_settlement_ledger.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);

      // Ensure bank accounts columns
      this.ensureColumn('kb_bank_accounts', 'account_name', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('kb_bank_accounts', 'upi_id', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('kb_bank_accounts', 'is_default', 'INTEGER DEFAULT 0');

      // Populate account_name from account_display_name if empty
      this.db.exec(`
        UPDATE kb_bank_accounts 
        SET account_name = account_display_name 
        WHERE (account_name IS NULL OR account_name = '') AND account_display_name IS NOT NULL;
      `);

      // Ensure transaction bank, payment mode, and expense columns
      this.ensureColumn('kb_transactions', 'bank_account_id', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_transactions', 'cheque_number', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'cheque_date', "VARCHAR(32) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'expense_category_id', 'INTEGER DEFAULT NULL');

      // Ensure linked transaction fields for bill-by-bill settlement
      this.ensureColumn('kb_linked_transactions', 'payment_txn_id', 'INTEGER DEFAULT 0');
      this.ensureColumn('kb_linked_transactions', 'invoice_txn_id', 'INTEGER DEFAULT 0');
      this.ensureColumn('kb_linked_transactions', 'allocated_amount', 'DOUBLE DEFAULT 0.0');

      // Sync existing links if any
      this.db.exec(`
        UPDATE kb_linked_transactions 
        SET payment_txn_id = source_txn_id, 
            invoice_txn_id = target_txn_id, 
            allocated_amount = linked_amount 
        WHERE payment_txn_id = 0 AND source_txn_id IS NOT NULL;
      `);
    });
  }

  private applyReportsAndGstCompliance(): void {
    const possiblePaths = [
      path.join(__dirname, '006_reports_and_gst_compliance.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/006_reports_and_gst_compliance.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/006_reports_and_gst_compliance.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/006_reports_and_gst_compliance.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/006_reports_and_gst_compliance.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 006_reports_and_gst_compliance.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);

      // Ensure E-Way Bill & E-Invoice fields in kb_transactions
      this.ensureColumn('kb_transactions', 'txn_eway_bill_number', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'txn_eway_bill_date', "VARCHAR(32) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'transporter_name', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'transporter_id', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'vehicle_number', "VARCHAR(32) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'transport_distance_km', 'REAL DEFAULT 0.0');
      this.ensureColumn('kb_transactions', 'transport_mode', "VARCHAR(32) DEFAULT 'Road'");
      this.ensureColumn('kb_transactions', 'txn_irn_number', "VARCHAR(256) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'txn_ack_number', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'txn_ack_date', "VARCHAR(32) DEFAULT ''");
      this.ensureColumn('kb_transactions', 'txn_einvoice_qr', "TEXT DEFAULT ''");
    });
  }

  private applyRolesAndPolish(): void {
    const possiblePaths = [
      path.join(__dirname, '008_roles_and_polish.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/008_roles_and_polish.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/008_roles_and_polish.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/008_roles_and_polish.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/008_roles_and_polish.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 008_roles_and_polish.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);
    });
  }

  private applyVyaparGapClosure(): void {
    const possiblePaths = [
      path.join(__dirname, '009_vyapar_gap_closure.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/009_vyapar_gap_closure.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/009_vyapar_gap_closure.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/009_vyapar_gap_closure.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/009_vyapar_gap_closure.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 009_vyapar_gap_closure.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);
    });
  }

  private applyAuthAnd2FA(): void {
    const possiblePaths = [
      path.join(__dirname, '010_auth_and_2fa.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/010_auth_and_2fa.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/010_auth_and_2fa.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/010_auth_and_2fa.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/010_auth_and_2fa.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 010_auth_and_2fa.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.ensureColumn('urp_users', 'email', 'TEXT');
      this.ensureColumn('urp_users', 'password_hash', 'TEXT');
      this.ensureColumn('urp_users', 'password_salt', 'TEXT');
      this.ensureColumn('urp_users', 'two_factor_enabled', 'INTEGER DEFAULT 0');
      this.ensureColumn('urp_users', 'two_factor_method', "TEXT DEFAULT 'TOTP'");
      this.ensureColumn('urp_users', 'totp_secret_enc', 'TEXT');
      this.ensureColumn('urp_users', 'email_verified', 'INTEGER DEFAULT 0');
      this.ensureColumn('urp_users', 'failed_attempts', 'INTEGER DEFAULT 0');
      this.ensureColumn('urp_users', 'locked_until', 'TEXT');
      this.ensureColumn('urp_users', 'last_login_at', 'TEXT');
      this.db.exec(sqlContent);
    });
  }

  private applyPhase18Treasury(): void {
    const possiblePaths = [
      path.join(__dirname, '011_phase18_treasury.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/011_phase18_treasury.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/011_phase18_treasury.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/011_phase18_treasury.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/011_phase18_treasury.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 011_phase18_treasury.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.ensureColumn('kb_transactions', 'from_bank_account_id', 'INTEGER DEFAULT NULL');
      this.ensureColumn('kb_loans', 'bank_account_id', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_loan_transactions', 'bank_account_id', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_loan_transactions', 'txn_kind', "VARCHAR(32) DEFAULT 'EMI'");
      this.ensureColumn('kb_fixed_assets', 'category', "VARCHAR(64) DEFAULT 'Machinery & Equipment'");
      this.ensureColumn('kb_fixed_assets', 'serial_number', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('kb_fixed_assets', 'accumulated_depreciation', 'REAL DEFAULT 0.0');
      this.ensureColumn('kb_fixed_assets', 'status', "VARCHAR(32) DEFAULT 'ACTIVE'");
      this.ensureColumn('kb_fixed_assets', 'disposed_date', 'VARCHAR(32) DEFAULT NULL');
      this.ensureColumn('kb_fixed_assets', 'disposal_amount', 'REAL DEFAULT 0.0');
      this.db.exec(sqlContent);
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_txn_from_bank_acc ON kb_transactions(from_bank_account_id);');
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_fixed_assets_status ON kb_fixed_assets(status);');
    });
  }

  private applyPhase19InventorySync(): void {
    const possiblePaths = [
      path.join(__dirname, '012_inventory_warehouse_sync.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/012_inventory_warehouse_sync.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/012_inventory_warehouse_sync.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/012_inventory_warehouse_sync.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/012_inventory_warehouse_sync.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 012_inventory_warehouse_sync.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.ensureColumn('store_stock', 'min_stock_level', 'REAL DEFAULT 0.0');
      this.ensureColumn('store_stock', 'rack_bin_location', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('store_stock', 'updated_at', 'TIMESTAMP DEFAULT NULL');
      this.ensureColumn('store_transfers', 'reference_no', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('store_transfers', 'status', "VARCHAR(32) DEFAULT 'COMPLETED'");
      this.ensureColumn('kb_transactions', 'store_id', 'INTEGER DEFAULT 1');
      this.ensureColumn('kb_lineitems', 'lineitem_store_id', 'INTEGER DEFAULT NULL');
      this.db.exec(sqlContent);
      reconcileAllWarehouseStock(this.db, false);
    });
  }

  private applyPhase20AccountingPro(): void {
    const possiblePaths = [
      path.join(__dirname, '013_accounting_engine_pro.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/013_accounting_engine_pro.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/013_accounting_engine_pro.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/013_accounting_engine_pro.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/013_accounting_engine_pro.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 013_accounting_engine_pro.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      // Extend chart_of_accounts
      this.ensureColumn('chart_of_accounts', 'account_group', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('chart_of_accounts', 'sub_group', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('chart_of_accounts', 'schedule_iii_head', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('chart_of_accounts', 'opening_balance', 'DOUBLE DEFAULT 0.0');
      this.ensureColumn('chart_of_accounts', 'opening_balance_type', "VARCHAR(10) DEFAULT 'DEBIT'");
      this.ensureColumn('chart_of_accounts', 'bank_account_id', 'INTEGER DEFAULT NULL');
      this.ensureColumn('chart_of_accounts', 'description', "TEXT DEFAULT ''");

      // Extend journal_entries
      this.ensureColumn('journal_entries', 'voucher_type', "VARCHAR(16) DEFAULT 'JV'");
      this.ensureColumn('journal_entries', 'party_id', 'INTEGER DEFAULT NULL');
      this.ensureColumn('journal_entries', 'party_name', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('journal_entries', 'is_cancelled', 'INTEGER DEFAULT 0');
      this.ensureColumn('journal_entries', 'updated_at', 'TIMESTAMP DEFAULT NULL');

      // Extend journal_entry_lines
      this.ensureColumn('journal_entry_lines', 'cost_center', "VARCHAR(64) DEFAULT ''");
      this.ensureColumn('journal_entry_lines', 'reconciled_date', 'VARCHAR(32) DEFAULT NULL');
      this.ensureColumn('journal_entry_lines', 'bank_ref_no', "VARCHAR(128) DEFAULT ''");
      this.ensureColumn('journal_entry_lines', 'party_bill_ref', "VARCHAR(64) DEFAULT ''");

      this.db.exec(sqlContent);
    });
  }

  private applyPhase22MarketingWhatsApp(): void {
    const possiblePaths = [
      path.join(__dirname, '014_marketing_whatsapp.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/014_marketing_whatsapp.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/014_marketing_whatsapp.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/014_marketing_whatsapp.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/014_marketing_whatsapp.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 014_marketing_whatsapp.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.db.exec(sqlContent);
    });
  }

  private applyPhase23UtilitiesSalesmen(): void {
    const possiblePaths = [
      path.join(__dirname, '015_utilities_salesmen.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/015_utilities_salesmen.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/015_utilities_salesmen.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/015_utilities_salesmen.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/015_utilities_salesmen.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 015_utilities_salesmen.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.ensureColumn('kb_transactions', 'salesman_id', 'INTEGER DEFAULT NULL');
      this.db.exec(sqlContent);
    });
  }

  private applyPhase24RbacAndActivityLogs(): void {
    const possiblePaths = [
      path.join(__dirname, '016_rbac_and_activity_logs.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/016_rbac_and_activity_logs.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/016_rbac_and_activity_logs.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/016_rbac_and_activity_logs.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/016_rbac_and_activity_logs.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 016_rbac_and_activity_logs.sql in any of: ${possiblePaths.join(', ')}`);
    }

    this.db.transaction(() => {
      this.ensureColumn('urp_users', 'require_password', 'INTEGER DEFAULT 1');
      this.ensureColumn('urp_users', 'pin_salt', 'TEXT');
      this.ensureColumn('urp_users', 'counter_terminal_name', "TEXT DEFAULT ''");
      this.ensureColumn('urp_users', 'created_by_user_id', 'INTEGER');
      this.db.exec(sqlContent);
    });
  }

  private static makeDeterministicUuid(seed: string): string {
    const hex = crypto.createHash('sha256').update(seed).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }

  private applyPhase25MultiDeviceSync(): void {
    const possiblePaths = [
      path.join(__dirname, '017_multi_device_sync.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/017_multi_device_sync.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/017_multi_device_sync.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/017_multi_device_sync.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/017_multi_device_sync.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 017_multi_device_sync.sql in any of: ${possiblePaths.join(', ')}`);
    }

    const syncedTables: Array<{ table: string; pk: string; systemKeyCol?: string }> = [
      { table: 'kb_firms', pk: 'firm_id' },
      { table: 'urp_users', pk: 'user_id', systemKeyCol: 'username' },
      { table: 'stores', pk: 'store_id', systemKeyCol: 'store_code' },
      { table: 'kb_salesmen', pk: 'salesman_id' },
      { table: 'kb_names', pk: 'name_id' },
      { table: 'kb_items', pk: 'item_id' },
      { table: 'kb_bank_accounts', pk: 'account_id' },
      { table: 'chart_of_accounts', pk: 'account_id', systemKeyCol: 'account_code' },
      { table: 'kb_loans', pk: 'loan_id' },
      { table: 'kb_fixed_assets', pk: 'asset_id' },
      { table: 'store_stock', pk: 'id' },
      { table: 'store_transfers', pk: 'transfer_id' },
      { table: 'store_transfer_items', pk: 'id' },
      { table: 'kb_transactions', pk: 'txn_id' },
      { table: 'kb_lineitems', pk: 'lineitem_id' },
      { table: 'kb_stock_movements', pk: 'movement_id' },
      { table: 'kb_cheque_register', pk: 'cheque_id' },
      { table: 'kb_loan_transactions', pk: 'txn_id' },
      { table: 'journal_entries', pk: 'entry_id' },
      { table: 'journal_entry_lines', pk: 'line_id' },
    ];

    const nowUtc = new Date().toISOString();

    this.db.transaction(() => {
      for (const meta of syncedTables) {
        this.ensureColumn(meta.table, 'sync_uuid', 'TEXT');
        this.ensureColumn(meta.table, 'origin_device_id', "TEXT DEFAULT 'local-seed'");
        this.ensureColumn(meta.table, 'updated_at_utc', 'TEXT');
        this.ensureColumn(meta.table, 'sync_version', 'INTEGER DEFAULT 1');
        this.ensureColumn(meta.table, 'is_deleted', 'INTEGER DEFAULT 0');

        const rows = this.db
          .prepare(`SELECT ${meta.pk}${meta.systemKeyCol ? `, ${meta.systemKeyCol}` : ''} FROM ${meta.table} WHERE sync_uuid IS NULL OR sync_uuid = ''`)
          .all() as any[];

        const updStmt = this.db.prepare(
          `UPDATE ${meta.table} SET sync_uuid = ?, updated_at_utc = COALESCE(updated_at_utc, ?), sync_version = COALESCE(sync_version, 1) WHERE ${meta.pk} = ?`
        );

        for (const r of rows) {
          const pkVal = r[meta.pk];
          const isSystemSeed =
            meta.table === 'kb_firms' ||
            (meta.table === 'kb_bank_accounts' && Number(pkVal) === 1) ||
            Boolean(meta.systemKeyCol && r[meta.systemKeyCol] && Number(pkVal) <= 50);

          const uuid = isSystemSeed
            ? MigrationRunner.makeDeterministicUuid(
                `${meta.table}:${meta.systemKeyCol ? r[meta.systemKeyCol] : pkVal}`
              )
            : crypto.randomUUID();
          updStmt.run(uuid, nowUtc, pkVal);
        }

        this.db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${meta.table}_sync_uuid ON ${meta.table}(sync_uuid);`);
      }

      this.db.exec(sqlContent);
    });
  }

  private applyInitialSchema(): void {
    // Read 001_initial_schema.sql from potential locations
    const possiblePaths = [
      path.join(__dirname, '001_initial_schema.sql'),
      path.resolve(__dirname, '../../electron/db/migrations/001_initial_schema.sql'),
      path.resolve(process.cwd(), 'electron/db/migrations/001_initial_schema.sql'),
      path.resolve(process.cwd(), 'app/electron/db/migrations/001_initial_schema.sql'),
      path.resolve(__dirname, '../../../electron/db/migrations/001_initial_schema.sql'),
    ];
    let sqlContent = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        sqlContent = fs.readFileSync(p, 'utf-8');
        break;
      }
    }
    if (!sqlContent) {
      throw new Error(`Cannot locate 001_initial_schema.sql in any of: ${possiblePaths.join(', ')}`);
    }

    // Execute schema statements in a transaction
    this.db.transaction(() => {
      this.db.exec(sqlContent);
    });
  }

  private seedInitialData(): void {
    console.log('[Seed] Seeding default GST tax slabs, units, settings, and payment types...');
    const seed = loadSeedBundle();

    this.db.transaction(() => {
      // 1. Seed Tax Codes
      const taxStmt = this.db.prepare(`
        INSERT OR IGNORE INTO kb_tax_code 
        (tax_code_id, tax_code_name, tax_rate, tax_code_type, tax_rate_type) 
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const t of seed.DEFAULT_TAXES) {
        taxStmt.run(t.tax_code_id, t.tax_code_name, t.tax_rate, t.tax_code_type, t.tax_rate_type);
      }

      // 2. Seed Tax Mappings
      const mapStmt = this.db.prepare(`
        INSERT OR IGNORE INTO kb_tax_mapping
        (tax_mapping_id, tax_mapping_group_id, tax_mapping_code_id)
        VALUES (?, ?, ?)
      `);
      for (const m of seed.DEFAULT_TAX_MAPPINGS) {
        mapStmt.run(m.tax_mapping_id, m.tax_mapping_group_id, m.tax_mapping_code_id);
      }

      // 3. Seed Units
      const unitStmt = this.db.prepare(`
        INSERT OR IGNORE INTO kb_item_units
        (unit_id, unit_name, unit_short_name, unit_full_name_editable, unit_deletable)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const u of seed.DEFAULT_UNITS) {
        unitStmt.run(u.unit_id, u.unit_name, u.unit_short_name, u.unit_full_name_editable, u.unit_deletable);
      }

      // 4. Seed Payment Types
      const paymentStmt = this.db.prepare(`
        INSERT OR IGNORE INTO kb_paymentTypes
        (payment_type_id, payment_type_name, is_active)
        VALUES (?, ?, ?)
      `);
      for (const p of seed.DEFAULT_PAYMENT_TYPES) {
        paymentStmt.run(p.payment_type_id, p.payment_type_name, p.is_active);
      }

      // 5. Seed Default Settings
      const settingStmt = this.db.prepare(`
        INSERT OR IGNORE INTO kb_settings
        (setting_key, setting_value)
        VALUES (?, ?)
      `);
      for (const s of seed.DEFAULT_SETTINGS) {
        settingStmt.run(s.setting_key, s.setting_value);
      }
    });

    console.log('[Seed] Seeding completed.');
  }
}
