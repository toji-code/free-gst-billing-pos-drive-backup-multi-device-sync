import crypto from 'crypto';
import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { SalesRepository } from './sales.repo';
import { PartyRepository } from './party.repo';
import {
  OnlineStoreConfig,
  OnlineStoreItemRow,
  OnlineStoreOrder,
  OnlineStoreOrderItem,
  OnlineStoreOrderStatus,
  OnlineStoreSyncLog,
} from '../../../src/types/marketing';
import { TXN_TYPE_SALE_INVOICE, TXN_TYPE_SALE_ORDER } from '../../../src/types/transaction';

export const DEFAULT_PUBLIC_STORE_BASE_URL = 'https://bgsbilling.pages.dev/store/';
export const DEFAULT_ORDER_RELAY_URL = 'https://bgs-order-relay.mrxunknowngaming.workers.dev';
export const STOREFRONT_GOOGLE_WEB_CLIENT_ID =
  '655126991651-igv46u0i74h3iedf2uv4s1gkk061us5d.apps.googleusercontent.com';

export function sanitizeOrderRelayUrl(raw?: string | null): string {
  const val = String(raw || '').trim().replace(/\/+$/, '');
  if (
    !val ||
    /^https?:\/\/bgs-order-relay\.toji-code\.workers\.dev$/i.test(val)
  ) {
    return DEFAULT_ORDER_RELAY_URL;
  }
  return /^https?:\/\//i.test(val) ? val : `https://${val}`;
}

export function resolveDefaultGitHubPagesUrl(): string {
  return DEFAULT_PUBLIC_STORE_BASE_URL;
}

export function sanitizePublicBaseUrl(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (
    !val ||
    /127\.0\.0\.1|localhost/i.test(val) ||
    /^https?:\/\/toji-code\.github\.io(\/.*)?$/i.test(val)
  ) {
    return DEFAULT_PUBLIC_STORE_BASE_URL;
  }
  const normalized = /^https?:\/\//i.test(val) ? val : `https://${val}`;
  return normalized.endsWith('/') ? normalized : `${normalized}/`;
}

export interface ParsedWhatsAppOrder {
  orderCode: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerNotes: string;
  paymentMode: 'COD' | 'UPI' | 'PAY_LATER';
  items: OnlineStoreOrderItem[];
  subtotalAmount: number;
  deliveryCharge: number;
  totalAmount: number;
}

export class OnlineStoreRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private ensureRelayColumns(conn: SQLiteConnection): void {
    try {
      const cols = conn
        .prepare('PRAGMA table_info(online_store_config)')
        .all() as Array<{ name: string }>;
      const names = new Set(cols.map((c) => c.name));
      if (!names.has('store_uid')) {
        conn.exec('ALTER TABLE online_store_config ADD COLUMN store_uid TEXT;');
      }
      if (!names.has('store_api_secret')) {
        conn.exec('ALTER TABLE online_store_config ADD COLUMN store_api_secret TEXT;');
      }
      if (!names.has('order_relay_url')) {
        conn.exec(
          "ALTER TABLE online_store_config ADD COLUMN order_relay_url TEXT DEFAULT 'https://bgs-order-relay.mrxunknowngaming.workers.dev';"
        );
      }
      if (!names.has('enable_direct_web_orders')) {
        conn.exec(
          'ALTER TABLE online_store_config ADD COLUMN enable_direct_web_orders INTEGER NOT NULL DEFAULT 1;'
        );
      }
      if (!names.has('theme_fill_mode')) {
        conn.exec("ALTER TABLE online_store_config ADD COLUMN theme_fill_mode TEXT DEFAULT 'GRADIENT';");
      }
      if (!names.has('theme_secondary_color')) {
        conn.exec("ALTER TABLE online_store_config ADD COLUMN theme_secondary_color TEXT DEFAULT '#0F172A';");
      }
      if (!names.has('theme_gradient_angle')) {
        conn.exec('ALTER TABLE online_store_config ADD COLUMN theme_gradient_angle INTEGER DEFAULT 135;');
      }
      if (!names.has('theme_opacity')) {
        conn.exec('ALTER TABLE online_store_config ADD COLUMN theme_opacity INTEGER DEFAULT 100;');
      }
      if (!names.has('accept_delivery')) {
        conn.exec('ALTER TABLE online_store_config ADD COLUMN accept_delivery INTEGER NOT NULL DEFAULT 1;');
      }

      const ordCols = conn
        .prepare('PRAGMA table_info(online_store_orders)')
        .all() as Array<{ name: string }>;
      const ordNames = new Set(ordCols.map((c) => c.name));
      try {
        const itemCols = conn
          .prepare('PRAGMA table_info(online_store_items)')
          .all() as Array<{ name: string }>;
        if (!new Set(itemCols.map((c) => c.name)).has('tile_color')) {
          conn.exec("ALTER TABLE online_store_items ADD COLUMN tile_color TEXT DEFAULT '';");
        }
      } catch {
        // ignore if table not yet created
      }
      if (!ordNames.has('fulfillment_mode')) {
        conn.exec("ALTER TABLE online_store_orders ADD COLUMN fulfillment_mode TEXT DEFAULT 'DELIVERY';");
      }
      if (!ordNames.has('payment_received')) {
        conn.exec('ALTER TABLE online_store_orders ADD COLUMN payment_received INTEGER NOT NULL DEFAULT 0;');
      }
      if (!ordNames.has('gst_bill_sent')) {
        conn.exec('ALTER TABLE online_store_orders ADD COLUMN gst_bill_sent INTEGER NOT NULL DEFAULT 0;');
      }
      if (!ordNames.has('accepted_at')) {
        conn.exec("ALTER TABLE online_store_orders ADD COLUMN accepted_at TEXT DEFAULT '';");
      }
      if (!ordNames.has('packed_dispatched_at')) {
        conn.exec("ALTER TABLE online_store_orders ADD COLUMN packed_dispatched_at TEXT DEFAULT '';");
      }
      if (!ordNames.has('delivered_at')) {
        conn.exec("ALTER TABLE online_store_orders ADD COLUMN delivered_at TEXT DEFAULT '';");
      }
      if (!ordNames.has('cancelled_at')) {
        conn.exec("ALTER TABLE online_store_orders ADD COLUMN cancelled_at TEXT DEFAULT '';");
      }
      conn.exec(`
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
      `);
    } catch {
      // ignore if table absent
    }
  }

  private ensureDefaultConfigRow(conn: SQLiteConnection): void {
    const existing = conn
      .prepare('SELECT config_id FROM online_store_config WHERE config_id = 1')
      .get();
    if (existing) return;

    const firm = conn.prepare('SELECT * FROM kb_firms WHERE firm_id = 1').get() as any;
    let primaryUpi = '';
    try {
      const upiRow = conn
        .prepare(
          'SELECT upi_id FROM business_upi_ids WHERE is_active = 1 ORDER BY is_primary DESC, id ASC LIMIT 1'
        )
        .get() as any;
      primaryUpi = String(upiRow?.upi_id || '');
    } catch {
      primaryUpi = '';
    }
    if (!primaryUpi) {
      const setRow = conn
        .prepare("SELECT setting_value FROM kb_settings WHERE setting_key = 'business_upi_id'")
        .get() as any;
      primaryUpi = String(setRow?.setting_value || '');
    }

    const storeName = String(firm?.firm_name || 'My Online Store').trim() || 'My Online Store';
    const waNumber = String(firm?.firm_phone || '').replace(/\D/g, '');
    const logoUrl =
      firm?.firm_logo_base64 && String(firm.firm_logo_base64).length > 0
        ? String(firm.firm_logo_base64).startsWith('data:')
          ? String(firm.firm_logo_base64)
          : `data:image/png;base64,${firm.firm_logo_base64}`
        : '';

    const defaultBaseUrl = resolveDefaultGitHubPagesUrl();
    conn
      .prepare(
        `
        INSERT INTO online_store_config (
          config_id, store_name, tagline, whatsapp_number, upi_id, theme_color,
          logo_data_url, banner_message, accept_cod, accept_upi, accept_pickup, delivery_eta,
          min_order_amount, delivery_charge, free_delivery_above,
          custom_store_base_url, is_live
        ) VALUES (1, ?, 'Quality Products • Direct WhatsApp Ordering', ?, ?, '#2563EB', ?, 'Fast Dispatch & Direct GST Billing', 1, 1, 1, 'Same-Day Delivery', 0, 0, 0, ?, 1)
      `
      )
      .run(storeName, waNumber, primaryUpi, logoUrl, defaultBaseUrl);
  }

  public getConfig(): OnlineStoreConfig {
    const conn = this.getConn();
    this.ensureRelayColumns(conn);
    this.ensureDefaultConfigRow(conn);
    const r = conn
      .prepare('SELECT * FROM online_store_config WHERE config_id = 1')
      .get() as any;

    const rawBaseUrl = String(r?.custom_store_base_url || '').trim();
    const resolvedBaseUrl = sanitizePublicBaseUrl(rawBaseUrl);
    const storeUid = String(r?.store_uid || '').trim() || crypto.randomUUID();
    const storeApiSecret = String(r?.store_api_secret || '').trim() || crypto.randomBytes(16).toString('hex');
    const rawRelayUrl = String(r?.order_relay_url || '').trim();
    const relayUrl = sanitizeOrderRelayUrl(rawRelayUrl);

    if (
      rawBaseUrl !== resolvedBaseUrl ||
      !r?.store_uid ||
      !r?.store_api_secret ||
      !rawRelayUrl ||
      rawRelayUrl !== relayUrl
    ) {
      conn
        .prepare(
          `UPDATE online_store_config
           SET custom_store_base_url = ?, store_uid = ?, store_api_secret = ?, order_relay_url = ?
           WHERE config_id = 1`
        )
        .run(resolvedBaseUrl, storeUid, storeApiSecret, relayUrl);
    }

    return {
      config_id: 1,
      store_name: String(r?.store_name || 'My Online Store'),
      tagline: String(r?.tagline || ''),
      whatsapp_number: String(r?.whatsapp_number || ''),
      upi_id: String(r?.upi_id || ''),
      theme_color: String(r?.theme_color || '#2563EB'),
      theme_fill_mode: String(r?.theme_fill_mode || 'GRADIENT').toUpperCase() === 'SOLID' ? 'SOLID' : 'GRADIENT',
      theme_secondary_color: String(r?.theme_secondary_color || '#0F172A'),
      theme_gradient_angle: Number(r?.theme_gradient_angle ?? 135) || 135,
      theme_opacity: Math.min(100, Math.max(50, Number(r?.theme_opacity ?? 100) || 100)),
      logo_data_url: String(r?.logo_data_url || ''),
      banner_message: String(r?.banner_message || ''),
      accept_cod: Number(r?.accept_cod ?? 1) === 1,
      accept_upi: Number(r?.accept_upi ?? 1) === 1,
      accept_delivery: Number(r?.accept_delivery ?? 1) === 1,
      accept_pickup:
        Number(r?.accept_delivery ?? 1) === 0 ? true : Number(r?.accept_pickup ?? 1) === 1,
      delivery_eta: String(r?.delivery_eta || 'Same-Day Delivery'),
      min_order_amount: Number(r?.min_order_amount || 0),
      delivery_charge: Number(r?.delivery_charge || 0),
      free_delivery_above: Number(r?.free_delivery_above || 0),
      custom_store_base_url: resolvedBaseUrl,
      drive_file_id: String(r?.drive_file_id || ''),
      drive_folder_id: String(r?.drive_folder_id || ''),
      drive_public_url: String(r?.drive_public_url || ''),
      last_published_at: String(r?.last_published_at || ''),
      is_live: Number(r?.is_live ?? 1) === 1,
      store_uid: storeUid,
      store_api_secret: storeApiSecret,
      order_relay_url: relayUrl,
      enable_direct_web_orders: Number(r?.enable_direct_web_orders ?? 1) === 1,
      updated_at: String(r?.updated_at || ''),
    };
  }

  public saveConfig(partial: Partial<OnlineStoreConfig>, logAction = true): OnlineStoreConfig {
    const conn = this.getConn();
    const cur = this.getConfig();
    const acceptDelivery =
      partial.accept_delivery !== undefined ? Boolean(partial.accept_delivery) : cur.accept_delivery;
    let acceptPickup =
      partial.accept_pickup !== undefined ? Boolean(partial.accept_pickup) : cur.accept_pickup;
    if (!acceptDelivery && !acceptPickup) {
      acceptPickup = true;
    }
    const next: OnlineStoreConfig = {
      ...cur,
      ...partial,
      accept_delivery: acceptDelivery,
      accept_pickup: acceptPickup,
      custom_store_base_url: sanitizePublicBaseUrl(
        partial.custom_store_base_url !== undefined
          ? partial.custom_store_base_url
          : cur.custom_store_base_url
      ),
      order_relay_url: sanitizeOrderRelayUrl(
        partial.order_relay_url !== undefined ? partial.order_relay_url : cur.order_relay_url
      ),
      store_uid: cur.store_uid || crypto.randomUUID(),
      store_api_secret: cur.store_api_secret || crypto.randomBytes(16).toString('hex'),
      config_id: 1,
    };

    conn
      .prepare(
        `
        UPDATE online_store_config SET
          store_name = ?,
          tagline = ?,
          whatsapp_number = ?,
          upi_id = ?,
          theme_color = ?,
          theme_fill_mode = ?,
          theme_secondary_color = ?,
          theme_gradient_angle = ?,
          theme_opacity = ?,
          logo_data_url = ?,
          banner_message = ?,
          accept_cod = ?,
          accept_upi = ?,
          accept_delivery = ?,
          accept_pickup = ?,
          delivery_eta = ?,
          min_order_amount = ?,
          delivery_charge = ?,
          free_delivery_above = ?,
          custom_store_base_url = ?,
          drive_file_id = ?,
          drive_folder_id = ?,
          drive_public_url = ?,
          last_published_at = ?,
          is_live = ?,
          store_uid = ?,
          store_api_secret = ?,
          order_relay_url = ?,
          enable_direct_web_orders = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE config_id = 1
      `
      )
      .run(
        next.store_name,
        next.tagline,
        next.whatsapp_number,
        next.upi_id,
        next.theme_color,
        next.theme_fill_mode === 'SOLID' ? 'SOLID' : 'GRADIENT',
        next.theme_secondary_color || '#0F172A',
        Number(next.theme_gradient_angle ?? 135),
        Math.min(100, Math.max(50, Number(next.theme_opacity ?? 100))),
        next.logo_data_url,
        next.banner_message,
        next.accept_cod ? 1 : 0,
        next.accept_upi ? 1 : 0,
        next.accept_delivery ? 1 : 0,
        next.accept_pickup ? 1 : 0,
        next.delivery_eta || 'Same-Day Delivery',
        Number(next.min_order_amount || 0),
        Number(next.delivery_charge || 0),
        Number(next.free_delivery_above || 0),
        next.custom_store_base_url,
        next.drive_file_id,
        next.drive_folder_id,
        next.drive_public_url,
        next.last_published_at,
        next.is_live ? 1 : 0,
        next.store_uid,
        next.store_api_secret,
        next.order_relay_url,
        next.enable_direct_web_orders !== false ? 1 : 0
      );

    if (logAction) {
      this.addSyncLog({
        action: 'CONFIG_UPDATED',
        status: 'SUCCESS',
        itemsCount: 0,
        details: `Updated store profile "${next.store_name}" (WA: ${next.whatsapp_number || 'unset'})`,
      });
    }

    return this.getConfig();
  }

  public listCatalogItems(filter?: {
    search?: string;
    onlyVisible?: boolean;
    category?: string;
  }): OnlineStoreItemRow[] {
    const conn = this.getConn();
    let sql = `
      SELECT
        i.item_id,
        i.item_name,
        COALESCE(i.item_code, '') AS item_code,
        COALESCE(i.item_hsn_sac_code, '') AS item_hsn_sac_code,
        COALESCE(NULLIF(TRIM(c.category_name), ''), 'General') AS category_name,
        COALESCE(NULLIF(TRIM(u.unit_short_name), ''), NULLIF(TRIM(u.unit_name), ''), 'PCS') AS unit_short_name,
        COALESCE(i.item_mrp, 0) AS mrp,
        COALESCE(i.item_sale_unit_price, 0) AS sale_price,
        COALESCE(t.tax_rate, 0) AS tax_rate,
        COALESCE((SELECT SUM(ss.quantity) FROM store_stock ss JOIN stores s ON ss.store_id = s.store_id WHERE ss.item_id = i.item_id AND s.is_active = 1), i.item_stock_quantity, 0) AS stock_qty,
        COALESCE(osi.is_visible, 1) AS is_visible,
        COALESCE(osi.is_featured, 0) AS is_featured,
        osi.store_price_override,
        COALESCE(osi.store_description, '') AS store_description,
        COALESCE(osi.badge_text, '') AS badge_text,
        COALESCE(osi.tile_color, '') AS tile_color,
        COALESCE(osi.sort_order, 0) AS sort_order
      FROM kb_items i
      LEFT JOIN kb_item_categories c ON i.category_id = c.category_id
      LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
      LEFT JOIN kb_tax_code t ON i.item_tax_id = t.tax_code_id
      LEFT JOIN online_store_items osi ON osi.item_id = i.item_id
      WHERE COALESCE(i.is_deleted, 0) = 0
        AND COALESCE(i.item_is_active, 1) = 1
    `;
    const params: any[] = [];

    if (filter?.onlyVisible) {
      sql += ' AND COALESCE(osi.is_visible, 1) = 1';
    }
    if (filter?.category && filter.category !== 'ALL') {
      sql += ' AND COALESCE(NULLIF(TRIM(c.category_name), \'\'), \'General\') = ?';
      params.push(filter.category);
    }
    if (filter?.search && filter.search.trim().length > 0) {
      sql += ' AND (i.item_name LIKE ? OR i.item_code LIKE ? OR c.category_name LIKE ?)';
      const term = `%${filter.search.trim()}%`;
      params.push(term, term, term);
    }

    sql += ' ORDER BY COALESCE(osi.is_featured, 0) DESC, COALESCE(osi.sort_order, 0) ASC, i.item_name ASC';
    const rows = conn.prepare(sql).all(...params) as any[];

    return rows.map((r) => {
      const salePrice = Number(r.sale_price || 0);
      const override =
        r.store_price_override != null && Number(r.store_price_override) > 0
          ? Number(r.store_price_override)
          : null;
      return {
        item_id: Number(r.item_id),
        item_name: String(r.item_name || ''),
        item_code: String(r.item_code || ''),
        item_hsn_sac_code: String(r.item_hsn_sac_code || ''),
        category_name: String(r.category_name || 'General'),
        unit_short_name: String(r.unit_short_name || 'PCS'),
        mrp: Number(r.mrp || 0),
        sale_price: salePrice,
        effective_price: override ?? salePrice,
        stock_qty: Number(r.stock_qty || 0),
        tax_rate: Number(r.tax_rate || 0),
        is_visible: Number(r.is_visible ?? 1) === 1,
        is_featured: Number(r.is_featured ?? 0) === 1,
        store_price_override: override,
        store_description: String(r.store_description || ''),
        badge_text: String(r.badge_text || ''),
        tile_color: String(r.tile_color || ''),
        sort_order: Number(r.sort_order || 0),
      };
    });
  }

  public updateItemConfig(input: {
    itemId: number;
    isVisible?: boolean;
    isFeatured?: boolean;
    storePriceOverride?: number | null;
    storeDescription?: string;
    badgeText?: string;
    tileColor?: string;
    sortOrder?: number;
  }): OnlineStoreItemRow | null {
    const conn = this.getConn();
    const cur = conn
      .prepare('SELECT * FROM online_store_items WHERE item_id = ?')
      .get(input.itemId) as any;

    const nextVisible =
      input.isVisible !== undefined ? (input.isVisible ? 1 : 0) : Number(cur?.is_visible ?? 1);
    const nextFeatured =
      input.isFeatured !== undefined ? (input.isFeatured ? 1 : 0) : Number(cur?.is_featured ?? 0);
    const nextOverride =
      input.storePriceOverride !== undefined
        ? input.storePriceOverride != null && Number(input.storePriceOverride) > 0
          ? Number(input.storePriceOverride)
          : null
        : cur?.store_price_override ?? null;
    const nextDesc =
      input.storeDescription !== undefined
        ? String(input.storeDescription)
        : String(cur?.store_description || '');
    const nextBadge =
      input.badgeText !== undefined ? String(input.badgeText) : String(cur?.badge_text || '');
    const nextTileColor =
      input.tileColor !== undefined ? String(input.tileColor).trim() : String(cur?.tile_color || '');
    const nextSort =
      input.sortOrder !== undefined ? Number(input.sortOrder) : Number(cur?.sort_order || 0);

    conn
      .prepare(
        `
        INSERT INTO online_store_items (
          item_id, is_visible, is_featured, store_price_override, store_description, badge_text, tile_color, sort_order, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(item_id) DO UPDATE SET
          is_visible = excluded.is_visible,
          is_featured = excluded.is_featured,
          store_price_override = excluded.store_price_override,
          store_description = excluded.store_description,
          badge_text = excluded.badge_text,
          tile_color = excluded.tile_color,
          sort_order = excluded.sort_order,
          updated_at = CURRENT_TIMESTAMP
      `
      )
      .run(input.itemId, nextVisible, nextFeatured, nextOverride, nextDesc, nextBadge, nextTileColor, nextSort);

    const rows = this.listCatalogItems({});
    return rows.find((r) => r.item_id === Number(input.itemId)) || null;
  }

  public bulkUpdateVisibility(itemIds: number[], isVisible: boolean): number {
    const conn = this.getConn();
    const ids = (itemIds || []).map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
    if (ids.length === 0) return 0;

    conn.transaction(() => {
      const stmt = conn.prepare(`
        INSERT INTO online_store_items (item_id, is_visible, updated_at)
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(item_id) DO UPDATE SET
          is_visible = excluded.is_visible,
          updated_at = CURRENT_TIMESTAMP
      `);
      for (const id of ids) {
        stmt.run(id, isVisible ? 1 : 0);
      }
    });

    return ids.length;
  }

  public buildStoreCatalogPayload(compact = false): Record<string, any> {
    const conn = this.getConn();
    const cfg = this.getConfig();
    const items = this.listCatalogItems({ onlyVisible: true });

    let fallbackPhone = '';
    let firmGstin = '';
    let firmAddress = '';
    let currencySymbol = '₹';
    let currencyCode = 'INR';
    let numberSystem: 'indian' | 'international' = 'indian';
    try {
      const firm = conn
        .prepare('SELECT firm_phone, firm_gstin_number, firm_address FROM kb_firms LIMIT 1')
        .get() as
        | { firm_phone?: string; firm_gstin_number?: string; firm_address?: string }
        | undefined;
      fallbackPhone = String(firm?.firm_phone || '').trim();
      firmGstin = String(firm?.firm_gstin_number || '').trim();
      firmAddress = String(firm?.firm_address || '').trim();
    } catch {
      // ignore if table not initialized
    }
    try {
      const curRows = conn
        .prepare(
          `SELECT setting_key, setting_value FROM kb_settings
           WHERE setting_key IN ('app_currency_symbol', 'currency_base_code', 'app_number_system')`
        )
        .all() as Array<{ setting_key: string; setting_value: string }>;
      const curMap = new Map(curRows.map((r) => [r.setting_key, r.setting_value]));
      const rawSym = String(curMap.get('app_currency_symbol') || '').trim();
      const rawCode = String(curMap.get('currency_base_code') || 'INR').trim().toUpperCase();
      const symMap: Record<string, string> = {
        INR: '₹',
        USD: '$',
        EUR: '€',
        GBP: '£',
        AED: 'د.إ',
        SGD: 'S$',
      };
      currencyCode = rawCode || 'INR';
      currencySymbol = rawSym || symMap[currencyCode] || '₹';
      if (curMap.get('app_number_system') === 'international') {
        numberSystem = 'international';
      } else if (currencyCode !== 'INR' && !curMap.get('app_number_system')) {
        numberSystem = 'international';
      }
    } catch {
      // ignore if kb_settings unavailable
    }
    const effectiveWhatsapp = String(cfg.whatsapp_number || fallbackPhone || '').trim();

    const mappedItems = (compact ? items.slice(0, 120) : items).map((it) => {
      const descText = String(it.store_description || '').trim();
      const obj: Record<string, any> = {
        id: it.item_id,
        name: it.item_name,
        category: it.category_name,
        unit: it.unit_short_name,
        price: it.effective_price,
        inStock: it.stock_qty > 0,
        stockQty: it.stock_qty,
        taxRate: it.tax_rate,
      };
      if (it.mrp > it.effective_price) obj.mrp = it.mrp;
      if (it.is_featured) obj.featured = true;
      if (it.badge_text) obj.badge = it.badge_text;
      if (it.tile_color) obj.tileColor = it.tile_color;
      if (it.item_code) obj.code = it.item_code;
      if (descText) {
        obj.desc = compact ? descText.slice(0, 180) : descText;
        if (!compact) obj.description = descText;
      }
      return obj;
    });

    return {
      version: 2,
      generatedAt: new Date().toISOString(),
      store: {
        storeId: cfg.store_uid,
        storeUid: cfg.store_uid,
        storeSecret: cfg.store_api_secret,
        relayUrl: cfg.order_relay_url || DEFAULT_ORDER_RELAY_URL,
        enableDirectWebOrders: cfg.enable_direct_web_orders !== false,
        name: cfg.store_name,
        tagline: cfg.tagline,
        gstin: firmGstin,
        address: firmAddress,
        whatsappNumber: effectiveWhatsapp,
        whatsapp: effectiveWhatsapp,
        phone: effectiveWhatsapp,
        upiId: cfg.upi_id,
        themeColor: cfg.theme_color,
        themeFillMode: cfg.theme_fill_mode || 'GRADIENT',
        themeSecondaryColor: cfg.theme_secondary_color || '#0F172A',
        themeGradientAngle: cfg.theme_gradient_angle ?? 135,
        themeOpacity: cfg.theme_opacity ?? 100,
        bannerMessage: cfg.banner_message,
        logoDataUrl: compact ? '' : cfg.logo_data_url,
        acceptCod: cfg.accept_cod,
        acceptUpi: cfg.accept_upi !== false,
        acceptDelivery: cfg.accept_delivery !== false,
        acceptPickup: cfg.accept_pickup !== false,
        deliveryEta: cfg.delivery_eta,
        minOrderAmount: cfg.min_order_amount,
        deliveryCharge: cfg.delivery_charge,
        freeDeliveryAbove: cfg.free_delivery_above,
        googleClientId: STOREFRONT_GOOGLE_WEB_CLIENT_ID,
        currency: currencyCode,
        currencySymbol,
        numberSystem,
        isLive: cfg.is_live,
      },
      items: mappedItems,
    };
  }

  /**
   * Generates ultra-compact v3 positional tuple payload (~60% smaller than v2 JSON keys)
   * so WhatsApp & QR storefront links stay short and never truncate on mobile browsers.
   */
  public buildCompactV3TuplePayload(): Record<string, any> {
    const v2 = this.buildStoreCatalogPayload(true);
    const s = v2.store || {};
    const items = Array.isArray(v2.items) ? v2.items : [];
    return {
      v: 3,
      t: Date.now(),
      s: [
        s.name || 'Online Store',
        s.tagline || '',
        s.whatsappNumber || '',
        s.upiId || '',
        s.themeColor || '#4F46E5',
        s.themeSecondaryColor || '#0F172A',
        s.themeGradientAngle ?? 135,
        s.themeFillMode || 'GRADIENT',
        s.themeOpacity ?? 100,
        s.deliveryEta || 'Same-Day Delivery',
        s.minOrderAmount || 0,
        s.deliveryCharge || 0,
        s.freeDeliveryAbove || 0,
        s.storeUid || s.storeId || '',
        s.storeSecret || '',
        s.relayUrl || DEFAULT_ORDER_RELAY_URL,
        s.bannerMessage || '',
        s.gstin || '',
        s.acceptDelivery !== false ? 1 : 0,
        s.acceptPickup !== false ? 1 : 0,
        s.currencySymbol || '₹',
        s.currency || 'INR',
        s.numberSystem || 'indian',
      ],
      i: items.map((it: any) => [
        it.id,
        it.name,
        it.category || 'General',
        it.unit || 'PCS',
        it.price || 0,
        it.mrp || 0,
        it.stockQty || 0,
        it.taxRate || 0,
        it.featured ? 1 : 0,
        it.badge || '',
        it.code || '',
        it.desc ? String(it.desc).slice(0, 90) : '',
        it.tileColor || '',
      ]),
    };
  }

  public parseIncomingWhatsAppOrder(
    rawText: string,
    fallbackPhone = '',
    fallbackName = ''
  ): ParsedWhatsAppOrder | null {
    const text = String(rawText || '').trim();
    if (!text) return null;

    const looksLikeStoreOrder =
      /NEW ONLINE ORDER|STORE ORDER|🛍️|ORDER\s*ID:|ORDER\s*#/i.test(text);
    if (!looksLikeStoreOrder) return null;

    const orderCodeMatch = text.match(/ORDER\s*(?:ID|CODE|#)\s*[:\-]\s*([A-Z0-9\-_]+)/i);
    const customerMatch = text.match(/(?:Customer|Name)\s*[:\-]\s*(.+)/i);
    const phoneMatch = text.match(/(?:Phone|Mobile|WhatsApp)\s*[:\-]\s*([^\n\r]+)/i);
    const addressMatch = text.match(/(?:Address|Delivery Address|Location)\s*[:\-]\s*(.+)/i);
    const notesMatch = text.match(/(?:Notes|Instructions|Remarks)\s*[:\-]\s*(.+)/i);
    const paymentMatch = text.match(/(?:Payment|Pay Mode|Mode)\s*[:\-]\s*(.+)/i);
    const deliveryMatch = text.match(/(?:Delivery(?:\s*Charge)?|Shipping)\s*[:\-]\s*₹?\s*([\d,.]+)/i);
    const totalMatch = text.match(/(?:Grand\s*Total|Total(?:\s*Amount)?)\s*[:\-]\s*₹?\s*([\d,.]+)/i);

    const conn = this.getConn();
    const dbItems = conn
      .prepare(
        'SELECT item_id, item_name, COALESCE(item_sale_unit_price, 0) AS sale_price FROM kb_items WHERE COALESCE(is_deleted, 0) = 0'
      )
      .all() as Array<{ item_id: number; item_name: string; sale_price: number }>;

    const findMatchedItem = (name: string) => {
      const needle = name.trim().toLowerCase();
      return (
        dbItems.find((d) => d.item_name.trim().toLowerCase() === needle) ||
        dbItems.find(
          (d) =>
            needle.includes(d.item_name.trim().toLowerCase()) ||
            d.item_name.trim().toLowerCase().includes(needle)
        ) ||
        null
      );
    };

    const parsedItems: OnlineStoreOrderItem[] = [];
    const lines = text.split(/\r?\n/);

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // Pattern 1: "1. Basmati Rice × 2 = ₹440" or "- Basmati Rice x 2 @ ₹220 = ₹440"
      const m1 = line.match(
        /^(?:\d+[.)]|[-*•])\s+(.+?)\s*[×x*]\s*(\d+(?:\.\d+)?)(?:\s*@\s*₹?\s*([\d,.]+))?(?:\s*=\s*₹?\s*([\d,.]+))?$/i
      );
      if (m1) {
        const itemName = m1[1].trim();
        const qty = Math.max(0.001, Number(m1[2]) || 1);
        const amountRaw = m1[4] ? Number(m1[4].replace(/,/g, '')) : NaN;
        const rateRaw = m1[3] ? Number(m1[3].replace(/,/g, '')) : NaN;
        const matched = findMatchedItem(itemName);
        const rate = Number.isFinite(rateRaw)
          ? rateRaw
          : Number.isFinite(amountRaw)
            ? Math.round((amountRaw / qty) * 100) / 100
            : Number(matched?.sale_price || 0);
        const amount = Number.isFinite(amountRaw) ? amountRaw : Math.round(qty * rate * 100) / 100;

        parsedItems.push({
          item_id: matched ? Number(matched.item_id) : null,
          item_name: matched ? matched.item_name : itemName,
          qty,
          rate,
          amount,
        });
      }
    }

    if (parsedItems.length === 0) {
      return null;
    }

    const subtotal = parsedItems.reduce((acc, it) => acc + Number(it.amount || 0), 0);
    const deliveryCharge = deliveryMatch ? Number(deliveryMatch[1].replace(/,/g, '')) || 0 : 0;
    const totalAmount = totalMatch
      ? Number(totalMatch[1].replace(/,/g, '')) || subtotal + deliveryCharge
      : subtotal + deliveryCharge;

    const rawPay = (paymentMatch?.[1] || '').toUpperCase();
    const paymentMode: 'COD' | 'UPI' | 'PAY_LATER' = rawPay.includes('UPI')
      ? 'UPI'
      : rawPay.includes('CREDIT') || rawPay.includes('LATER')
        ? 'PAY_LATER'
        : 'COD';

    const cleanPhone = (phoneMatch?.[1] || fallbackPhone || '').replace(/[^0-9+]/g, '');

    return {
      orderCode:
        orderCodeMatch?.[1]?.trim() ||
        `WEB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`,
      customerName: (customerMatch?.[1] || fallbackName || 'Online Customer').trim(),
      customerPhone: cleanPhone,
      customerAddress: (addressMatch?.[1] || '').trim(),
      customerNotes: (notesMatch?.[1] || '').trim(),
      paymentMode,
      items: parsedItems,
      subtotalAmount: Math.round(subtotal * 100) / 100,
      deliveryCharge: Math.round(deliveryCharge * 100) / 100,
      totalAmount: Math.round(totalAmount * 100) / 100,
    };
  }

  public bulkUpdateItems(
    itemIds: number[],
    options: {
      isVisible?: boolean;
      isFeatured?: boolean;
      discountPct?: number;
      clearPriceOverride?: boolean;
    }
  ): number {
    const conn = this.getConn();
    const ids = (itemIds || []).filter((id) => Number.isFinite(Number(id)));
    if (ids.length === 0) return 0;

    let updated = 0;
    conn.transaction(() => {
      for (const itemId of ids) {
        const existing = conn
          .prepare('SELECT item_sale_unit_price FROM kb_items WHERE item_id = ?')
          .get(itemId) as { item_sale_unit_price?: number } | undefined;
        const salePrice = Number(existing?.item_sale_unit_price || 0);

        let nextOverride: number | null | undefined = undefined;
        if (options.clearPriceOverride) {
          nextOverride = null;
        } else if (options.discountPct !== undefined && Number(options.discountPct) > 0 && salePrice > 0) {
          const pct = Math.min(90, Math.max(1, Number(options.discountPct)));
          nextOverride = Math.round(salePrice * (1 - pct / 100) * 100) / 100;
        }

        const curRow = conn
          .prepare('SELECT * FROM online_store_items WHERE item_id = ?')
          .get(itemId) as any;

        const isVisible =
          options.isVisible !== undefined ? (options.isVisible ? 1 : 0) : curRow ? curRow.is_visible : 1;
        const isFeatured =
          options.isFeatured !== undefined ? (options.isFeatured ? 1 : 0) : curRow ? curRow.is_featured : 0;
        const finalPrice =
          nextOverride !== undefined ? nextOverride : curRow ? curRow.store_price_override : null;

        conn
          .prepare(
            `INSERT INTO online_store_items (
               item_id, is_visible, is_featured, store_price_override, updated_at
             ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(item_id) DO UPDATE SET
               is_visible = excluded.is_visible,
               is_featured = excluded.is_featured,
               store_price_override = excluded.store_price_override,
               updated_at = CURRENT_TIMESTAMP`
          )
          .run(itemId, isVisible, isFeatured, finalPrice);
        updated++;
      }
    });

    return updated;
  }

  private resolveCustomerAndLines(
    order: {
      customer_name: string;
      customer_phone: string;
      customer_address: string;
      items: OnlineStoreOrderItem[];
    }
  ): { partyId: number | null; lineItems: any[] } {
    const conn = this.getConn();
    const partyRepo = new PartyRepository(conn);

    const phoneDigits = String(order.customer_phone || '').replace(/\D/g, '').slice(-10);
    let partyId: number | null = null;
    if (phoneDigits.length >= 6) {
      const existingPhone = conn
        .prepare(
          "SELECT name_id FROM kb_names WHERE name_is_active = 1 AND REPLACE(REPLACE(REPLACE(phone_number, ' ', ''), '-', ''), '+', '') LIKE ? LIMIT 1"
        )
        .get(`%${phoneDigits}`) as { name_id?: number } | undefined;
      if (existingPhone?.name_id) partyId = Number(existingPhone.name_id);
    }
    if (!partyId && String(order.customer_name || '').trim()) {
      const existingName = conn
        .prepare(
          'SELECT name_id FROM kb_names WHERE name_is_active = 1 AND LOWER(TRIM(full_name)) = LOWER(TRIM(?)) LIMIT 1'
        )
        .get(order.customer_name) as { name_id?: number } | undefined;
      if (existingName?.name_id) partyId = Number(existingName.name_id);
    }
    if (!partyId) {
      const created = partyRepo.createParty({
        full_name: order.customer_name || 'Online Store Customer',
        phone_number: order.customer_phone || '',
        address: order.customer_address || '',
        name_type: 1,
        gst_type: 'Unregistered',
      });
      partyId = created.name_id ?? null;
    }

    const lineItems = order.items.map((it) => {
      let itemRow: any = null;
      if (it.item_id) {
        itemRow = conn
          .prepare(
            `SELECT i.item_id, i.item_name, i.base_unit_id, i.item_tax_id, i.item_tax_type,
                    i.item_hsn_sac_code, i.item_mrp, COALESCE(t.tax_rate, 0) AS tax_rate,
                    COALESCE(u.unit_short_name, 'PCS') AS unit_name
             FROM kb_items i
             LEFT JOIN kb_tax_code t ON i.item_tax_id = t.tax_code_id
             LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
             WHERE i.item_id = ? AND COALESCE(i.is_deleted, 0) = 0`
          )
          .get(it.item_id);
      }
      if (!itemRow && it.item_name) {
        itemRow = conn
          .prepare(
            `SELECT i.item_id, i.item_name, i.base_unit_id, i.item_tax_id, i.item_tax_type,
                    i.item_hsn_sac_code, i.item_mrp, COALESCE(t.tax_rate, 0) AS tax_rate,
                    COALESCE(u.unit_short_name, 'PCS') AS unit_name
             FROM kb_items i
             LEFT JOIN kb_tax_code t ON i.item_tax_id = t.tax_code_id
             LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
             WHERE LOWER(TRIM(i.item_name)) = LOWER(TRIM(?)) AND COALESCE(i.is_deleted, 0) = 0
             LIMIT 1`
          )
          .get(it.item_name);
      }

      const qty = Math.max(0.001, Number(it.qty) || 1);
      const price = Math.max(
        0,
        Number(it.rate) > 0 ? Number(it.rate) : Number(it.amount || 0) / qty
      );

      return {
        item_id: itemRow ? Number(itemRow.item_id) : null,
        item_name: itemRow ? String(itemRow.item_name) : String(it.item_name),
        quantity: qty,
        priceperunit: price,
        lineitem_unit_id: itemRow?.base_unit_id ? Number(itemRow.base_unit_id) : 1,
        unit_name: itemRow?.unit_name || it.unit_name || 'PCS',
        lineitem_tax_id: itemRow?.item_tax_id ? Number(itemRow.item_tax_id) : 1,
        tax_rate: itemRow ? Number(itemRow.tax_rate || 0) : Number(it.tax_rate || 0),
        lineitem_tax_type: (Number(itemRow?.item_tax_type) === 2 ? 2 : 1) as 1 | 2,
        hsn_sac_code: String(itemRow?.item_hsn_sac_code || ''),
        mrp: Number(itemRow?.item_mrp || 0),
      };
    });

    return { partyId, lineItems };
  }

  private createLinkedSaleOrder(
    orderId: number,
    orderCode: string,
    payload: {
      customerName: string;
      customerPhone: string;
      customerAddress: string;
      customerNotes: string;
      paymentMode: 'COD' | 'UPI' | 'PAY_LATER';
      deliveryCharge: number;
      items: OnlineStoreOrderItem[];
    }
  ): { txnId: number; refNumber: string } | null {
    const conn = this.getConn();
    try {
      const { partyId, lineItems } = this.resolveCustomerAndLines({
        customer_name: payload.customerName,
        customer_phone: payload.customerPhone,
        customer_address: payload.customerAddress,
        items: payload.items,
      });
      if (lineItems.length === 0) return null;

      const salesRepo = new SalesRepository(conn);
      const additionalCharges =
        payload.deliveryCharge > 0
          ? [{ name: 'Delivery Charge', baseAmount: payload.deliveryCharge, taxRatePercent: 0 }]
          : [];

      let resolvedPayTypeId = payload.paymentMode === 'UPI' ? 2 : 1;
      try {
        const ptExists = conn
          .prepare('SELECT payment_type_id FROM kb_paymentTypes WHERE payment_type_id = ? LIMIT 1')
          .get(resolvedPayTypeId);
        if (!ptExists) {
          const fallbackPt = conn
            .prepare('SELECT payment_type_id FROM kb_paymentTypes ORDER BY payment_type_id ASC LIMIT 1')
            .get() as { payment_type_id?: number } | undefined;
          resolvedPayTypeId = Number(fallbackPt?.payment_type_id || 1);
        }
      } catch {
        resolvedPayTypeId = 1;
      }

      const nowLocalDate = (() => {
        const d = new Date();
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      })();

      const so = salesRepo.createSalesTransaction({
        txn_type: TXN_TYPE_SALE_ORDER,
        txn_name_id: partyId,
        customer_name: payload.customerName,
        customer_phone: payload.customerPhone,
        customer_address: payload.customerAddress,
        txn_date: nowLocalDate,
        txn_payment_type_id: resolvedPayTypeId,
        amount_received: 0,
        auto_round_off: true,
        additional_charges: additionalCharges,
        txn_notes: `Online Store Order ${orderCode}${payload.customerNotes ? ` | ${payload.customerNotes}` : ''}`,
        is_online_order: 1,
        online_order_id: orderId,
        line_items: lineItems,
      });

      conn
        .prepare(
          'UPDATE online_store_orders SET linked_sale_order_txn_id = ?, linked_sale_order_ref = ? WHERE order_id = ?'
        )
        .run(so.txn_id, so.txn_ref_number_char, orderId);

      return { txnId: so.txn_id, refNumber: so.txn_ref_number_char };
    } catch (err) {
      console.warn(`[OnlineStoreRepo] Failed creating linked Sale Order for ${orderCode}:`, err);
      return null;
    }
  }

  /**
   * Unlinked from B2B Sale Orders: Online orders are managed exclusively in Online Orders.
   */
  public ensureMissingLinkedSaleOrders(): number {
    return 0;
  }

  public normalizeOrderStatus(raw?: string | null): OnlineStoreOrderStatus {
    const up = String(raw || 'PLACED').trim().toUpperCase();
    if (up === 'NEW') return 'PLACED';
    if (up === 'CONFIRMED') return 'ACCEPTED';
    if (up === 'DISPATCHED') return 'PACKED_DISPATCHED';
    if (
      up === 'PLACED' ||
      up === 'ACCEPTED' ||
      up === 'PACKED_DISPATCHED' ||
      up === 'DELIVERED' ||
      up === 'CONVERTED' ||
      up === 'CANCELLED'
    ) {
      return up;
    }
    return 'PLACED';
  }

  public createOrImportOrder(input: {
    orderCode?: string;
    customerName: string;
    customerPhone: string;
    customerAddress?: string;
    customerNotes?: string;
    paymentMode?: 'COD' | 'UPI' | 'PAY_LATER';
    items: OnlineStoreOrderItem[];
    deliveryCharge?: number;
    source?: 'WHATSAPP' | 'MANUAL' | 'STOREFRONT' | 'DIRECT_WEBSITE';
    rawMessage?: string;
  }): OnlineStoreOrder {
    const conn = this.getConn();
    const items = (input.items || []).filter((it) => it.item_name && Number(it.qty) > 0);
    if (items.length === 0) {
      throw new Error('Online order must contain at least one item.');
    }

    const subtotal = items.reduce((s, it) => {
      const amt = Number(it.amount) > 0 ? Number(it.amount) : Number(it.qty) * Number(it.rate || 0);
      return s + amt;
    }, 0);
    const delivery = Number(input.deliveryCharge || 0);
    const total = Math.round((subtotal + delivery) * 100) / 100;

    let orderCode =
      (input.orderCode || '').trim() ||
      `ORD-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

    const duplicate = conn
      .prepare('SELECT order_id FROM online_store_orders WHERE order_code = ?')
      .get(orderCode);
    if (duplicate) {
      orderCode = `${orderCode}-${Math.floor(100 + Math.random() * 900)}`;
    }

    const res = conn
      .prepare(
        `
        INSERT INTO online_store_orders (
          order_code, customer_name, customer_phone, customer_address, customer_notes,
          payment_mode, fulfillment_mode, items_json, subtotal_amount, delivery_charge, total_amount,
          status, source, raw_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLACED', ?, ?)
      `
      )
      .run(
        orderCode,
        input.customerName.trim() || 'Online Customer',
        input.customerPhone.trim(),
        (input.customerAddress || '').trim(),
        (input.customerNotes || '').trim(),
        input.paymentMode || 'COD',
        /pickup/i.test(input.customerAddress || '') ? 'PICKUP' : 'DELIVERY',
        JSON.stringify(items),
        Math.round(subtotal * 100) / 100,
        Math.round(delivery * 100) / 100,
        total,
        input.source || 'MANUAL',
        input.rawMessage || ''
      );

    const newId = Number(res.lastInsertRowid);
    this.addSyncLog({
      action: 'ORDER_IMPORTED',
      status: 'SUCCESS',
      itemsCount: items.length,
      details: `Order ${orderCode} from ${input.customerName} (${input.customerPhone || 'No phone'}) — ₹${total.toFixed(2)}`,
    });

    const row = this.getOrderById(newId);
    if (!row) throw new Error('Failed to load saved order.');
    return row;
  }

  public ingestWebsiteOrders(
    rawRelayRows: Array<{ id?: string | number; payload_json?: string | any; created_at?: string } | Record<string, any>>
  ): {
    importedCount: number;
    importedOrders: OnlineStoreOrder[];
    ackIds: Array<string | number>;
  } {
    const conn = this.getConn();
    const importedOrders: OnlineStoreOrder[] = [];
    const ackIds: Array<string | number> = [];

    for (const row of rawRelayRows || []) {
      const relayId = (row as any)?.id;
      let orderObj: any = row;
      if ((row as any)?.payload_json !== undefined) {
        try {
          orderObj =
            typeof (row as any).payload_json === 'string'
              ? JSON.parse((row as any).payload_json)
              : (row as any).payload_json;
        } catch {
          if (relayId !== undefined) ackIds.push(relayId);
          continue;
        }
      }
      if (!orderObj || typeof orderObj !== 'object') {
        if (relayId !== undefined) ackIds.push(relayId);
        continue;
      }

      const rawCode = String(orderObj.orderCode || orderObj.order_code || '').trim();
      const orderCode =
        rawCode ||
        `WEB-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${relayId ?? Math.floor(1000 + Math.random() * 9000)}`;

      // Strict deduplication by order_code for idempotent relay sync
      const existing = conn
        .prepare('SELECT order_id FROM online_store_orders WHERE order_code = ?')
        .get(orderCode) as { order_id?: number } | undefined;
      if (existing?.order_id) {
        if (relayId !== undefined) ackIds.push(relayId);
        continue;
      }

      const rawItems = Array.isArray(orderObj.items) ? orderObj.items : [];
      const mappedItems: OnlineStoreOrderItem[] = rawItems
        .map((it: any) => {
          const qty = Number(it.qty ?? it.quantity ?? 0);
          const rate = Number(it.price ?? it.rate ?? 0);
          const amt = Number(it.amt ?? it.amount ?? Math.round(qty * rate * 100) / 100);
          return {
            item_id: Number(it.id ?? it.item_id ?? 0) || null,
            item_name: String(it.name ?? it.item_name ?? '').trim(),
            qty,
            rate,
            amount: amt,
          };
        })
        .filter((it: OnlineStoreOrderItem) => it.item_name && it.qty > 0);

      if (mappedItems.length === 0) {
        if (relayId !== undefined) ackIds.push(relayId);
        continue;
      }

      const subtotal =
        Number(orderObj.subtotal ?? orderObj.subtotal_amount) ||
        mappedItems.reduce((s, it) => s + Number(it.amount || 0), 0);
      const deliveryCharge = Number(orderObj.deliveryFee ?? orderObj.deliveryCharge ?? orderObj.delivery_charge ?? 0);
      const totalAmount =
        Number(orderObj.grandTotal ?? orderObj.totalAmount ?? orderObj.total_amount) ||
        Math.round((subtotal + deliveryCharge) * 100) / 100;

      const payRaw = String(orderObj.paymentPreference || orderObj.paymentMode || orderObj.payment_mode || 'COD').toUpperCase();
      const paymentMode: 'COD' | 'UPI' | 'PAY_LATER' = payRaw.includes('UPI')
        ? 'UPI'
        : payRaw.includes('LATER') || payRaw.includes('CREDIT')
          ? 'PAY_LATER'
          : 'COD';

      const customerName = String(orderObj.customerName || orderObj.customer_name || 'Website Customer').trim();
      const customerPhone = String(orderObj.customerPhone || orderObj.customer_phone || '').trim();
      const customerAddress = String(
        orderObj.deliveryAddress || orderObj.customerAddress || orderObj.customer_address || ''
      ).trim();
      const customerNotes = String(orderObj.notes || orderObj.customerNotes || orderObj.customer_notes || '').trim();

      const rawFulfill = String(
        orderObj.fulfillmentType ||
          orderObj.fulfillment_type ||
          orderObj.fulfillmentMode ||
          orderObj.fulfillment_mode ||
          orderObj.deliveryMode ||
          orderObj.delivery_mode ||
          ''
      )
        .trim()
        .toUpperCase();
      const fulfillmentMode =
        ['PICKUP', 'STORE_PICKUP', 'SELF_PICKUP', 'TAKEAWAY'].includes(rawFulfill) ||
        /^store pickup$/i.test(customerAddress)
          ? 'PICKUP'
          : 'DELIVERY';

      const res = conn
        .prepare(
          `
          INSERT INTO online_store_orders (
            order_code, customer_name, customer_phone, customer_address, customer_notes,
            payment_mode, fulfillment_mode, items_json, subtotal_amount, delivery_charge, total_amount,
            status, source, raw_message
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLACED', 'DIRECT_WEBSITE', ?)
        `
        )
        .run(
          orderCode,
          customerName,
          customerPhone,
          customerAddress,
          customerNotes,
          paymentMode,
          fulfillmentMode,
          JSON.stringify(mappedItems),
          Math.round(subtotal * 100) / 100,
          Math.round(deliveryCharge * 100) / 100,
          Math.round(totalAmount * 100) / 100,
          JSON.stringify(orderObj)
        );

      const newId = Number(res.lastInsertRowid);
      this.addSyncLog({
        action: 'WEBSITE_ORDER_RECEIVED',
        status: 'SUCCESS',
        itemsCount: mappedItems.length,
        details: `Direct website order ${orderCode} from ${customerName} (${customerPhone || 'No phone'}) — ₹${totalAmount.toFixed(2)} [${paymentMode}]`,
      });

      const saved = this.getOrderById(newId);
      if (saved) importedOrders.push(saved);
      if (relayId !== undefined) ackIds.push(relayId);
    }

    return {
      importedCount: importedOrders.length,
      importedOrders,
      ackIds,
    };
  }

  public getOrderById(orderId: number): OnlineStoreOrder | null {
    const conn = this.getConn();
    const r = conn
      .prepare('SELECT * FROM online_store_orders WHERE order_id = ?')
      .get(orderId) as any;
    if (!r) return null;
    return this.mapOrderRow(r);
  }

  public listOrders(filter?: {
    status?: string;
    search?: string;
    limit?: number;
  }): OnlineStoreOrder[] {
    const conn = this.getConn();
    let sql = 'SELECT * FROM online_store_orders WHERE 1=1';
    const params: any[] = [];

    if (filter?.status && filter.status !== 'ALL') {
      const normalized = this.normalizeOrderStatus(filter.status);
      if (normalized === 'PLACED') {
        sql += " AND UPPER(COALESCE(status, 'PLACED')) IN ('PLACED', 'NEW')";
      } else if (normalized === 'ACCEPTED') {
        sql += " AND UPPER(COALESCE(status, '')) IN ('ACCEPTED', 'CONFIRMED')";
      } else if (normalized === 'PACKED_DISPATCHED') {
        sql += " AND UPPER(COALESCE(status, '')) IN ('PACKED_DISPATCHED', 'DISPATCHED')";
      } else {
        sql += ' AND UPPER(status) = ?';
        params.push(normalized);
      }
    }
    if (filter?.search && filter.search.trim().length > 0) {
      sql +=
        ' AND (order_code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ? OR customer_address LIKE ?)';
      const term = `%${filter.search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY datetime(created_at) DESC, order_id DESC LIMIT ?';
    params.push(filter?.limit || 150);

    const rows = conn.prepare(sql).all(...params) as any[];
    return rows.map((r) => this.mapOrderRow(r));
  }

  private mapOrderRow(r: any): OnlineStoreOrder {
    let items: OnlineStoreOrderItem[] = [];
    try {
      const parsed = JSON.parse(r.items_json || '[]');
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      items = [];
    }

    let deliveryLat: number | null =
      r.delivery_lat != null && Number.isFinite(Number(r.delivery_lat)) ? Number(r.delivery_lat) : null;
    let deliveryLng: number | null =
      r.delivery_lng != null && Number.isFinite(Number(r.delivery_lng)) ? Number(r.delivery_lng) : null;
    let addressDetails: OnlineStoreOrder['address_details'] = null;
    const rawStr = String(r.raw_message || '');
    if (rawStr.trim().startsWith('{')) {
      try {
        const rawObj = JSON.parse(rawStr);
        const coords = rawObj?.deliveryCoords || rawObj?.delivery_coords;
        if (coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng))) {
          if (deliveryLat == null) deliveryLat = Number(coords.lat);
          if (deliveryLng == null) deliveryLng = Number(coords.lng);
        }
        if (rawObj?.addressDetails && typeof rawObj.addressDetails === 'object') {
          addressDetails = rawObj.addressDetails;
        }
      } catch {
        // ignore non-JSON raw_message
      }
    }

    return {
      order_id: Number(r.order_id),
      order_code: String(r.order_code || ''),
      customer_name: String(r.customer_name || ''),
      customer_phone: String(r.customer_phone || ''),
      customer_address: String(r.customer_address || ''),
      delivery_lat: deliveryLat,
      delivery_lng: deliveryLng,
      address_details: addressDetails,
      customer_notes: String(r.customer_notes || ''),
      payment_mode: (r.payment_mode || 'COD') as OnlineStoreOrder['payment_mode'],
      fulfillment_mode: (['PICKUP', 'STORE_PICKUP', 'SELF_PICKUP', 'TAKEAWAY'].includes(
        String(r.fulfillment_mode || 'DELIVERY').trim().toUpperCase()
      )
        ? 'PICKUP'
        : 'DELIVERY') as 'DELIVERY' | 'PICKUP',
      items,
      subtotal_amount: Number(r.subtotal_amount || 0),
      delivery_charge: Number(r.delivery_charge || 0),
      total_amount: Number(r.total_amount || 0),
      status: this.normalizeOrderStatus(r.status),
      payment_received: Number(r.payment_received || 0) === 1,
      gst_bill_sent: Number(r.gst_bill_sent || 0) === 1,
      accepted_at: String(r.accepted_at || ''),
      packed_dispatched_at: String(r.packed_dispatched_at || ''),
      delivered_at: String(r.delivered_at || ''),
      cancelled_at: String(r.cancelled_at || ''),
      converted_txn_id: r.converted_txn_id != null ? Number(r.converted_txn_id) : null,
      converted_ref_number: String(r.converted_ref_number || ''),
      linked_sale_order_txn_id:
        r.linked_sale_order_txn_id != null ? Number(r.linked_sale_order_txn_id) : null,
      linked_sale_order_ref: String(r.linked_sale_order_ref || ''),
      source: (r.source || 'WHATSAPP') as OnlineStoreOrder['source'],
      raw_message: String(r.raw_message || ''),
      created_at: String(r.created_at || ''),
      updated_at: String(r.updated_at || ''),
    };
  }

  public getPendingOrdersCount(): number {
    const conn = this.getConn();
    try {
      const row = conn
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM online_store_orders
           WHERE UPPER(COALESCE(status, 'PLACED')) IN ('PLACED', 'NEW', 'ACCEPTED', 'CONFIRMED', 'PACKED_DISPATCHED', 'DISPATCHED')`
        )
        .get() as { cnt?: number } | undefined;
      return Number(row?.cnt || 0);
    } catch {
      return 0;
    }
  }

  public enqueueStatusOutbox(input: {
    orderId: number;
    orderCode: string;
    status: string;
    invoiceNumber?: string;
    paymentReceived?: boolean;
  }): void {
    const conn = this.getConn();
    try {
      conn
        .prepare('DELETE FROM online_store_status_outbox WHERE order_id = ?')
        .run(input.orderId);
      conn
        .prepare(
          `INSERT INTO online_store_status_outbox (
             order_id, order_code, status, invoice_number, payment_received
           ) VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          input.orderId,
          input.orderCode,
          input.status,
          input.invoiceNumber || '',
          input.paymentReceived ? 1 : 0
        );
    } catch {
      // ignore if outbox table not ready
    }
  }

  public listPendingStatusOutbox(): Array<{
    outbox_id: number;
    order_id: number;
    order_code: string;
    status: string;
    invoice_number: string;
    payment_received: number;
    fulfillment_mode: string;
    attempts: number;
  }> {
    const conn = this.getConn();
    try {
      return conn
        .prepare(
          `SELECT ob.*, COALESCE(o.fulfillment_mode, 'DELIVERY') AS fulfillment_mode
           FROM online_store_status_outbox ob
           LEFT JOIN online_store_orders o ON o.order_id = ob.order_id
           ORDER BY ob.outbox_id ASC LIMIT 50`
        )
        .all() as any[];
    } catch {
      return [];
    }
  }

  public deleteStatusOutbox(outboxId: number): void {
    try {
      this.getConn().prepare('DELETE FROM online_store_status_outbox WHERE outbox_id = ?').run(outboxId);
    } catch {}
  }

  public markStatusOutboxFailed(outboxId: number, lastError: string): void {
    try {
      this.getConn()
        .prepare(
          'UPDATE online_store_status_outbox SET attempts = attempts + 1, last_error = ? WHERE outbox_id = ?'
        )
        .run(lastError.slice(0, 300), outboxId);
    } catch {}
  }

  public processCancelledIdsFromRelay(cancelledIds: Array<string | number>): number {
    if (!Array.isArray(cancelledIds) || cancelledIds.length === 0) return 0;
    const conn = this.getConn();
    const nowIso = new Date().toISOString();
    let updated = 0;

    for (const rawId of cancelledIds) {
      const needle = String(rawId || '').trim();
      if (!needle) continue;
      const row = conn
        .prepare(
          'SELECT order_id, order_code, status FROM online_store_orders WHERE order_code = ? OR CAST(order_id AS TEXT) = ? LIMIT 1'
        )
        .get(needle, needle) as { order_id: number; order_code: string; status: string } | undefined;
      if (!row) continue;

      const curStatus = this.normalizeOrderStatus(row.status);
      if (curStatus === 'PLACED' || curStatus === 'ACCEPTED') {
        conn
          .prepare(
            `UPDATE online_store_orders
             SET status = 'CANCELLED', cancelled_at = ?, updated_at = CURRENT_TIMESTAMP
             WHERE order_id = ?`
          )
          .run(nowIso, row.order_id);
        this.addSyncLog({
          action: 'ORDER_CANCELLED_BY_CUSTOMER',
          status: 'SUCCESS',
          details: `Order ${row.order_code} marked CANCELLED via storefront sync`,
        });
        updated++;
      }
    }
    return updated;
  }

  public updateOrderStatus(
    orderId: number,
    rawStatus: OnlineStoreOrderStatus,
    extra?: { paymentReceived?: boolean; gstBillSent?: boolean }
  ): OnlineStoreOrder | null {
    const conn = this.getConn();
    const existing = this.getOrderById(orderId);
    if (!existing) {
      throw new Error(`Order #${orderId} not found.`);
    }

    const curStatus = this.normalizeOrderStatus(existing.status);
    const nextStatus = this.normalizeOrderStatus(rawStatus);
    const nowIso = new Date().toISOString();

    if (nextStatus === 'CANCELLED' && curStatus !== 'PLACED' && curStatus !== 'ACCEPTED') {
      throw new Error(`Cannot cancel order after status reached ${curStatus}.`);
    }

    const paymentReceived =
      nextStatus === 'DELIVERED' || nextStatus === 'CONVERTED'
        ? true
        : extra?.paymentReceived ?? Boolean(existing.payment_received);
    const gstBillSent =
      nextStatus === 'DELIVERED' || nextStatus === 'CONVERTED'
        ? true
        : extra?.gstBillSent ?? Boolean(existing.gst_bill_sent);

    conn
      .prepare(
        `UPDATE online_store_orders SET
          status = ?,
          payment_received = ?,
          gst_bill_sent = ?,
          accepted_at = CASE WHEN ? = 'ACCEPTED' AND COALESCE(accepted_at, '') = '' THEN ? ELSE accepted_at END,
          packed_dispatched_at = CASE WHEN ? = 'PACKED_DISPATCHED' AND COALESCE(packed_dispatched_at, '') = '' THEN ? ELSE packed_dispatched_at END,
          delivered_at = CASE WHEN ? = 'DELIVERED' AND COALESCE(delivered_at, '') = '' THEN ? ELSE delivered_at END,
          cancelled_at = CASE WHEN ? = 'CANCELLED' AND COALESCE(cancelled_at, '') = '' THEN ? ELSE cancelled_at END,
          updated_at = CURRENT_TIMESTAMP
         WHERE order_id = ?`
      )
      .run(
        nextStatus,
        paymentReceived ? 1 : 0,
        gstBillSent ? 1 : 0,
        nextStatus,
        nowIso,
        nextStatus,
        nowIso,
        nextStatus,
        nowIso,
        nextStatus,
        nowIso,
        orderId
      );

    this.enqueueStatusOutbox({
      orderId,
      orderCode: existing.order_code,
      status: nextStatus,
      invoiceNumber: existing.converted_ref_number || '',
      paymentReceived,
    });

    this.addSyncLog({
      action:
        nextStatus === 'ACCEPTED'
          ? 'ORDER_ACCEPTED'
          : nextStatus === 'PACKED_DISPATCHED'
            ? 'ORDER_PACKED_DISPATCHED'
            : nextStatus === 'DELIVERED'
              ? 'ORDER_DELIVERED'
              : nextStatus === 'CANCELLED'
                ? 'ORDER_CANCELLED'
                : 'ORDER_STATUS_UPDATED',
      status: 'SUCCESS',
      details: `Order ${existing.order_code} marked ${nextStatus}${paymentReceived ? ' (Payment Received & GST Bill Sent)' : ''}`,
    });

    return this.getOrderById(orderId);
  }

  public convertOrderToSaleInvoice(
    orderId: number,
    options?: {
      markPaid?: boolean;
      paymentTypeId?: number; // 1 = Cash, 2 = Bank/UPI
      invoiceDate?: string;
    }
  ): { order: OnlineStoreOrder; txnId: number; refNumber: string } {
    const conn = this.getConn();
    const order = this.getOrderById(orderId);
    if (!order) {
      throw new Error(`Online order #${orderId} not found.`);
    }
    if (order.converted_txn_id) {
      throw new Error(
        `Order ${order.order_code} was already converted to Invoice ${order.converted_ref_number}.`
      );
    }

    const salesRepo = new SalesRepository(conn);
    const { partyId, lineItems } = this.resolveCustomerAndLines(order);

    const payTypeId =
      options?.paymentTypeId ?? (order.payment_mode === 'UPI' ? 2 : 1);
    const markPaid = options?.markPaid ?? (order.payment_mode === 'UPI');
    const invoiceDate = options?.invoiceDate || new Date().toISOString().slice(0, 10);

    const additionalCharges =
      order.delivery_charge > 0
        ? [{ name: 'Delivery Charge', baseAmount: order.delivery_charge, taxRatePercent: 0 }]
        : [];

    const createdTxn = salesRepo.createSalesTransaction({
      txn_type: TXN_TYPE_SALE_INVOICE,
      txn_name_id: partyId,
      customer_name: order.customer_name,
      customer_phone: order.customer_phone,
      customer_address: order.customer_address,
      txn_date: invoiceDate,
      txn_payment_type_id: payTypeId,
      amount_received: markPaid ? order.total_amount : 0,
      auto_round_off: true,
      additional_charges: additionalCharges,
      converted_from_txn_id: order.linked_sale_order_txn_id || undefined,
      is_online_order: 1,
      online_order_id: orderId,
      txn_notes: `Converted from Online Store Order ${order.order_code}${order.customer_notes ? ` | ${order.customer_notes}` : ''}`,
      line_items: lineItems,
    });

    if (order.linked_sale_order_txn_id) {
      conn
        .prepare('UPDATE kb_transactions SET txn_status = 3 WHERE txn_id = ?')
        .run(order.linked_sale_order_txn_id);
    }

    const nowIso = new Date().toISOString();
    conn
      .prepare(
        `
        UPDATE online_store_orders SET
          status = 'CONVERTED',
          payment_received = CASE WHEN ? = 1 THEN 1 ELSE payment_received END,
          gst_bill_sent = 1,
          delivered_at = CASE WHEN COALESCE(delivered_at, '') = '' THEN ? ELSE delivered_at END,
          converted_txn_id = ?,
          converted_ref_number = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE order_id = ?
      `
      )
      .run(
        markPaid ? 1 : 0,
        nowIso,
        createdTxn.txn_id,
        createdTxn.txn_ref_number_char,
        orderId
      );

    this.enqueueStatusOutbox({
      orderId,
      orderCode: order.order_code,
      status: 'CONVERTED',
      invoiceNumber: createdTxn.txn_ref_number_char,
      paymentReceived: markPaid || Boolean(order.payment_received),
    });

    this.addSyncLog({
      action: 'CONVERTED_TO_INVOICE',
      status: 'SUCCESS',
      itemsCount: lineItems.length,
      details: `Converted Order ${order.order_code} -> Sale Invoice ${createdTxn.txn_ref_number_char} (₹${createdTxn.txn_total_amount.toFixed(2)})`,
    });

    const updatedOrder = this.getOrderById(orderId)!;
    return {
      order: updatedOrder,
      txnId: createdTxn.txn_id,
      refNumber: createdTxn.txn_ref_number_char,
    };
  }

  public addSyncLog(input: {
    action: string;
    status?: 'SUCCESS' | 'FAILED';
    itemsCount?: number;
    driveFileId?: string;
    shareUrl?: string;
    details?: string;
  }): number {
    const conn = this.getConn();
    const res = conn
      .prepare(
        `
        INSERT INTO online_store_sync_logs (
          action, status, items_count, drive_file_id, share_url, details
        ) VALUES (?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        input.action,
        input.status || 'SUCCESS',
        Number(input.itemsCount || 0),
        input.driveFileId || '',
        input.shareUrl || '',
        input.details || ''
      );
    return Number(res.lastInsertRowid);
  }

  public listSyncLogs(limit = 120): OnlineStoreSyncLog[] {
    const conn = this.getConn();
    const rows = conn
      .prepare(
        'SELECT * FROM online_store_sync_logs ORDER BY datetime(created_at) DESC, sync_log_id DESC LIMIT ?'
      )
      .all(limit) as any[];

    return rows.map((r) => ({
      sync_log_id: Number(r.sync_log_id),
      action: String(r.action || ''),
      status: (r.status === 'FAILED' ? 'FAILED' : 'SUCCESS') as 'SUCCESS' | 'FAILED',
      items_count: Number(r.items_count || 0),
      drive_file_id: String(r.drive_file_id || ''),
      share_url: String(r.share_url || ''),
      details: String(r.details || ''),
      created_at: String(r.created_at || ''),
    }));
  }

  public hasPendingStatusOutbox(orderId: number): boolean {
    try {
      const row = this.getConn()
        .prepare('SELECT COUNT(*) AS cnt FROM online_store_status_outbox WHERE order_id = ?')
        .get(orderId) as { cnt: number } | undefined;
      return Number(row?.cnt || 0) > 0;
    } catch {
      return false;
    }
  }
}
