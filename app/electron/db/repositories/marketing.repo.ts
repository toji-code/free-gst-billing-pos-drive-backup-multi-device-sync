import { getDatabaseConnection, SQLiteConnection } from '../connection';
import {
  InvoiceDispatchRow,
  MarketingCampaignLogRecord,
  MarketingCampaignRecord,
  MarketingMessageType,
  MarketingSavedDesign,
  PaymentReceiptDispatchRow,
  WhatsAppSessionLogRecord,
} from '../../../src/types/marketing';

/**
 * Sanitizes an Indian or International phone number to WhatsApp E.164 digit-only format.
 * Examples:
 * - "9876543210" -> "919876543210"
 * - "+91 98765-43210" -> "919876543210"
 * - "09876543210" -> "919876543210"
 * - "+1 (415) 555-2671" -> "14155552671"
 */
export function sanitizePhoneForWhatsApp(rawPhone: string, defaultCountryCode = '91'): string | null {
  if (!rawPhone || typeof rawPhone !== 'string') return null;

  // Support party fields that store multiple slash/comma separated phone numbers by picking the first valid candidate
  const segments = rawPhone
    .split(/[,;/|\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments.length > 0 ? segments : [rawPhone.trim()]) {
    const hasPlus = segment.startsWith('+');
    let digits = segment.replace(/\D/g, '');
    if (!digits) continue;

    // Strip leading 00 international exit prefix if entered without +
    if (!hasPlus && digits.startsWith('00') && digits.length > 10) {
      digits = digits.slice(2);
    }

    // Strip single leading trunk 0 on 11-digit Indian number (e.g., 09876543210 -> 9876543210)
    if (!hasPlus && digits.length === 11 && digits.startsWith('0')) {
      digits = digits.slice(1);
    }

    // Fix accidental trunk 0 after India country code (e.g., 9109876543210 -> 919876543210)
    if (defaultCountryCode === '91' && digits.length === 13 && digits.startsWith('910')) {
      digits = `91${digits.slice(3)}`;
    }

    // Prepend default country code (91) for 10-digit non-zero numbers
    if (/^0+$/.test(digits)) {
      continue;
    }

    if (digits.length === 10) {
      digits = `${defaultCountryCode}${digits}`;
    }

    // Valid E.164 numbers are between 10 and 15 digits
    if (digits.length >= 10 && digits.length <= 15) {
      return digits;
    }
  }

  return null;
}

export function buildWhatsAppChatId(rawPhone: string, defaultCountryCode = '91'): string | null {
  const digits = sanitizePhoneForWhatsApp(rawPhone, defaultCountryCode);
  return digits ? `${digits}@c.us` : null;
}

export class MarketingRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  public createCampaign(input: {
    title: string;
    category?: string;
    messageText?: string;
    posterConfigJson?: string;
    posterImagePath?: string;
    totalRecipients: number;
    status?: string;
  }): number {
    const conn = this.getConn();
    const res = conn
      .prepare(
        `
        INSERT INTO marketing_campaigns (
          title, category, message_text, poster_config_json, poster_image_path,
          total_recipients, sent_count, failed_count, status
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)
      `
      )
      .run(
        input.title || 'WhatsApp Campaign',
        input.category || 'PROMO_POSTER',
        input.messageText || '',
        input.posterConfigJson || '{}',
        input.posterImagePath || '',
        Math.max(0, Number(input.totalRecipients) || 0),
        input.status || 'RUNNING'
      );
    return Number(res.lastInsertRowid);
  }

  public updateCampaignCounts(
    campaignId: number,
    updates: { sentCount: number; failedCount: number; status: string }
  ): void {
    const conn = this.getConn();
    conn
      .prepare(
        `
        UPDATE marketing_campaigns
        SET sent_count = ?, failed_count = ?, status = ?
        WHERE campaign_id = ?
      `
      )
      .run(updates.sentCount, updates.failedCount, updates.status, campaignId);
  }

  public listCampaigns(limit = 50): MarketingCampaignRecord[] {
    const conn = this.getConn();
    const rows = conn
      .prepare(
        `
        SELECT * FROM marketing_campaigns
        ORDER BY datetime(created_at) DESC, campaign_id DESC
        LIMIT ?
      `
      )
      .all(limit) as any[];

    return rows.map((r) => ({
      campaign_id: Number(r.campaign_id),
      title: String(r.title || ''),
      category: String(r.category || 'PROMO_POSTER'),
      message_text: String(r.message_text || ''),
      poster_config_json: String(r.poster_config_json || '{}'),
      poster_image_path: String(r.poster_image_path || ''),
      total_recipients: Number(r.total_recipients || 0),
      sent_count: Number(r.sent_count || 0),
      failed_count: Number(r.failed_count || 0),
      status: String(r.status || 'COMPLETED'),
      created_at: String(r.created_at || ''),
    }));
  }

  public createCampaignLog(input: {
    campaignId?: number | null;
    partyId?: number | null;
    partyName: string;
    phoneNumber: string;
    messageType: MarketingMessageType;
    refNumber?: string;
    attachmentName?: string;
    messagePreview?: string;
    status: 'SENT' | 'FAILED' | 'SKIPPED' | 'WA_FALLBACK';
    errorMessage?: string;
  }): number {
    const conn = this.getConn();
    const res = conn
      .prepare(
        `
        INSERT INTO marketing_campaign_logs (
          campaign_id, party_id, party_name, phone_number, message_type,
          ref_number, attachment_name, message_preview, status, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        input.campaignId ?? null,
        input.partyId ?? null,
        input.partyName || 'Unknown Party',
        input.phoneNumber || '',
        input.messageType || 'PROMO_POSTER',
        input.refNumber || '',
        input.attachmentName || '',
        (input.messagePreview || '').slice(0, 500),
        input.status,
        input.errorMessage || ''
      );
    return Number(res.lastInsertRowid);
  }

  public listCampaignLogs(filter?: {
    campaignId?: number;
    messageType?: string;
    messageTypes?: string[];
    status?: string;
    search?: string;
    limit?: number;
  }): MarketingCampaignLogRecord[] {
    const conn = this.getConn();
    let sql = 'SELECT * FROM marketing_campaign_logs WHERE 1=1';
    const params: any[] = [];

    if (filter?.campaignId && filter.campaignId > 0) {
      sql += ' AND campaign_id = ?';
      params.push(filter.campaignId);
    }
    if (filter?.messageTypes && filter.messageTypes.length > 0) {
      const placeholders = filter.messageTypes.map(() => '?').join(', ');
      sql += ` AND message_type IN (${placeholders})`;
      params.push(...filter.messageTypes);
    } else if (filter?.messageType && filter.messageType !== 'ALL') {
      sql += ' AND message_type = ?';
      params.push(filter.messageType);
    }
    if (filter?.status && filter.status !== 'ALL') {
      sql += ' AND status = ?';
      params.push(filter.status);
    }
    if (filter?.search && filter.search.trim().length > 0) {
      sql +=
        ' AND (party_name LIKE ? OR phone_number LIKE ? OR ref_number LIKE ? OR message_preview LIKE ?)';
      const term = `%${filter.search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY datetime(sent_at) DESC, log_id DESC LIMIT ?';
    params.push(filter?.limit || 250);

    const rows = conn.prepare(sql).all(...params) as any[];
    return rows.map((r) => ({
      log_id: Number(r.log_id),
      campaign_id: r.campaign_id != null ? Number(r.campaign_id) : null,
      party_id: r.party_id != null ? Number(r.party_id) : null,
      party_name: String(r.party_name || ''),
      phone_number: String(r.phone_number || ''),
      message_type: (r.message_type || 'PROMO_POSTER') as MarketingMessageType,
      ref_number: String(r.ref_number || ''),
      attachment_name: String(r.attachment_name || ''),
      message_preview: String(r.message_preview || ''),
      status: r.status || 'SENT',
      error_message: String(r.error_message || ''),
      sent_at: String(r.sent_at || ''),
    }));
  }

  public listSavedDesigns(): MarketingSavedDesign[] {
    const conn = this.getConn();
    const rows = conn
      .prepare(
        `
        SELECT * FROM marketing_saved_designs
        ORDER BY datetime(created_at) DESC, design_id DESC
        LIMIT 100
      `
      )
      .all() as any[];

    return rows.map((r) => ({
      design_id: Number(r.design_id),
      name: String(r.name || ''),
      category: String(r.category || 'Custom'),
      design_json: String(r.design_json || '{}'),
      thumbnail_data_url: String(r.thumbnail_data_url || ''),
      created_at: String(r.created_at || ''),
    }));
  }

  public saveDesign(input: {
    name: string;
    category: string;
    designJson: string;
    thumbnailDataUrl?: string;
  }): MarketingSavedDesign {
    const conn = this.getConn();
    const res = conn
      .prepare(
        `
        INSERT INTO marketing_saved_designs (name, category, design_json, thumbnail_data_url)
        VALUES (?, ?, ?, ?)
      `
      )
      .run(
        input.name || 'Saved Offer Design',
        input.category || 'Custom',
        input.designJson || '{}',
        input.thumbnailDataUrl || ''
      );

    const id = Number(res.lastInsertRowid);
    const row = conn
      .prepare('SELECT * FROM marketing_saved_designs WHERE design_id = ?')
      .get(id) as any;

    return {
      design_id: Number(row.design_id),
      name: String(row.name || ''),
      category: String(row.category || 'Custom'),
      design_json: String(row.design_json || '{}'),
      thumbnail_data_url: String(row.thumbnail_data_url || ''),
      created_at: String(row.created_at || ''),
    };
  }

  public deleteSavedDesign(designId: number): boolean {
    const conn = this.getConn();
    const res = conn
      .prepare('DELETE FROM marketing_saved_designs WHERE design_id = ?')
      .run(designId);
    return res.changes > 0;
  }

  public listDispatchableInvoices(filter?: {
    search?: string;
    txnTypes?: number[];
    limit?: number;
  }): InvoiceDispatchRow[] {
    const conn = this.getConn();
    const types =
      filter?.txnTypes && filter.txnTypes.length > 0
        ? filter.txnTypes.map((n) => Number(n)).filter((n) => Number.isFinite(n))
        : [1, 101, 27];
    const placeholders = types.map(() => '?').join(', ');

    let sql = `
      SELECT
        t.txn_id,
        COALESCE(NULLIF(TRIM(t.txn_ref_number_char), ''),
          CASE t.txn_type WHEN 101 THEN 'POS-' WHEN 27 THEN 'EST-' ELSE 'INV-' END || t.txn_id
        ) AS txn_ref_number_char,
        t.txn_type,
        t.txn_date,
        t.txn_total_amount,
        t.txn_cash_amount,
        t.txn_balance_amount,
        t.txn_status,
        t.txn_name_id AS party_id,
        COALESCE(
          NULLIF(TRIM(n.full_name), ''),
          NULLIF(TRIM(REPLACE(t.txn_description, 'Customer: ', '')), ''),
          'Walk-in / Cash Customer'
        ) AS party_name,
        COALESCE(NULLIF(TRIM(n.phone_number), ''), '') AS party_phone,
        COALESCE(NULLIF(TRIM(n.email), ''), '') AS party_email,
        COALESCE(n.name_gstin_number, '') AS party_gstin
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      WHERE t.txn_type IN (${placeholders})
        AND COALESCE(t.is_deleted, 0) = 0
        AND COALESCE(t.txn_status, 1) != 4
    `;
    const params: any[] = [...types];

    if (filter?.search && filter.search.trim().length > 0) {
      sql +=
        ' AND (t.txn_ref_number_char LIKE ? OR n.full_name LIKE ? OR n.phone_number LIKE ? OR t.txn_description LIKE ?)';
      const term = `%${filter.search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC LIMIT ?';
    params.push(filter?.limit || 150);

    const rows = conn.prepare(sql).all(...params) as any[];
    return rows.map((r) => ({
      txn_id: Number(r.txn_id),
      txn_ref_number_char: String(r.txn_ref_number_char || ''),
      txn_type: Number(r.txn_type || 1),
      txn_date: String(r.txn_date || ''),
      txn_total_amount: Number(r.txn_total_amount || 0),
      txn_cash_amount: Number(r.txn_cash_amount || 0),
      txn_balance_amount: Number(r.txn_balance_amount || 0),
      txn_status: Number(r.txn_status || 1),
      party_id: r.party_id != null ? Number(r.party_id) : null,
      party_name: String(r.party_name || 'Walk-in / Cash Customer'),
      party_phone: String(r.party_phone || ''),
      party_email: String(r.party_email || ''),
      party_gstin: String(r.party_gstin || ''),
    }));
  }

  public listDispatchablePayments(filter?: {
    search?: string;
    limit?: number;
  }): PaymentReceiptDispatchRow[] {
    const conn = this.getConn();
    let sql = `
      SELECT
        t.txn_id,
        COALESCE(t.txn_ref_number_char, CASE WHEN t.txn_type = 3 THEN 'RCPT-' ELSE 'PAY-' END || t.txn_id) AS txn_ref_number_char,
        t.txn_type,
        t.txn_date,
        t.txn_total_amount AS total_amount,
        COALESCE(b.account_display_name, b.account_name, 'Cash-in-Hand') AS account_label,
        COALESCE(t.cheque_number, '') AS cheque_number,
        COALESCE(t.txn_description, '') AS txn_description,
        t.txn_name_id AS party_id,
        COALESCE(NULLIF(TRIM(n.full_name), ''), 'Party') AS party_name,
        COALESCE(n.phone_number, '') AS party_phone,
        COALESCE(NULLIF(TRIM(n.email), ''), '') AS party_email,
        COALESCE(n.amount, 0) AS party_balance
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN kb_bank_accounts b ON t.bank_account_id = b.account_id
      WHERE t.txn_type IN (3, 4)
        AND COALESCE(t.is_deleted, 0) = 0
        AND COALESCE(t.txn_status, 1) != 4
    `;
    const params: any[] = [];

    if (filter?.search && filter.search.trim().length > 0) {
      sql +=
        ' AND (t.txn_ref_number_char LIKE ? OR n.full_name LIKE ? OR n.phone_number LIKE ? OR t.txn_description LIKE ?)';
      const term = `%${filter.search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) DESC, t.txn_id DESC LIMIT ?';
    params.push(filter?.limit || 150);

    const rows = conn.prepare(sql).all(...params) as any[];
    return rows.map((r) => {
      const desc = String(r.txn_description || '');
      let mode = String(r.account_label || 'Cash');
      if (r.cheque_number) mode = `Cheque (${r.cheque_number})`;
      else if (/\bUPI\b/i.test(desc)) mode = 'UPI';
      else if (/\bNEFT|RTGS|IMPS|BANK\b/i.test(desc)) mode = 'Bank Transfer';
      else if (/\bCASH\b/i.test(desc)) mode = 'Cash';

      return {
        txn_id: Number(r.txn_id),
        txn_ref_number_char: String(r.txn_ref_number_char || ''),
        txn_type: Number(r.txn_type || 3),
        txn_date: String(r.txn_date || ''),
        total_amount: Number(r.total_amount || 0),
        payment_mode: mode,
        reference_number: String(r.cheque_number || ''),
        party_id: r.party_id != null ? Number(r.party_id) : null,
        party_name: String(r.party_name || 'Party'),
        party_phone: String(r.party_phone || ''),
        party_email: String(r.party_email || ''),
        party_balance: Number(r.party_balance || 0),
      };
    });
  }

  public recordSessionLog(input: {
    eventType: string;
    status?: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO';
    phoneNumber?: string;
    pushName?: string;
    details?: string;
  }): number {
    const conn = this.getConn();
    try {
      const hasTable = conn
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='whatsapp_session_logs'")
        .get();
      if (!hasTable) return 0;

      const res = conn
        .prepare(
          `
          INSERT INTO whatsapp_session_logs (
            event_type, status, phone_number, push_name, details
          ) VALUES (?, ?, ?, ?, ?)
        `
        )
        .run(
          String(input.eventType || 'INFO'),
          input.status || 'INFO',
          String(input.phoneNumber || ''),
          String(input.pushName || ''),
          String(input.details || '')
        );
      return Number(res.lastInsertRowid);
    } catch {
      return 0;
    }
  }

  public listSessionLogs(filter?: {
    status?: string;
    search?: string;
    limit?: number;
  }): WhatsAppSessionLogRecord[] {
    const conn = this.getConn();
    const hasTable = conn
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='whatsapp_session_logs'")
      .get();
    if (!hasTable) return [];

    let sql = 'SELECT * FROM whatsapp_session_logs WHERE 1=1';
    const params: any[] = [];

    if (filter?.status && filter.status !== 'ALL') {
      sql += ' AND status = ?';
      params.push(filter.status);
    }
    if (filter?.search && filter.search.trim().length > 0) {
      sql += ' AND (event_type LIKE ? OR phone_number LIKE ? OR push_name LIKE ? OR details LIKE ?)';
      const term = `%${filter.search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY datetime(created_at) DESC, session_log_id DESC LIMIT ?';
    params.push(filter?.limit || 150);

    const rows = conn.prepare(sql).all(...params) as any[];
    return rows.map((r) => ({
      session_log_id: Number(r.session_log_id),
      event_type: String(r.event_type || 'INFO'),
      status: (r.status || 'INFO') as WhatsAppSessionLogRecord['status'],
      phone_number: String(r.phone_number || ''),
      push_name: String(r.push_name || ''),
      details: String(r.details || ''),
      created_at: String(r.created_at || ''),
    }));
  }
}
