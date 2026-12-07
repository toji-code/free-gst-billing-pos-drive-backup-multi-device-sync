export type WhatsAppConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'QR_READY'
  | 'AUTHENTICATED'
  | 'CONNECTED'
  | 'ERROR';

export interface WhatsAppAccountSlotSummary {
  id: string;
  label: string;
  clientId: string;
  isPrimary: boolean;
  status: WhatsAppConnectionStatus;
  phoneNumber: string;
  pushName: string;
  qrDataUrl: string | null;
  lastError: string | null;
  connectedAt: string | null;
  profilePicUrl?: string | null;
  battery?: number | null;
  platform?: string | null;
}

export interface WhatsAppSessionState {
  status: WhatsAppConnectionStatus;
  phoneNumber: string;
  pushName: string;
  qrDataUrl: string | null;
  lastError: string | null;
  browserDetected: string | null;
  connectedAt: string | null;
  profilePicUrl?: string | null;
  battery?: number | null;
  platform?: string | null;
  listeningForOrders?: boolean;
  activeAccountId?: string;
  primaryAccountId?: string;
  multiAccountEnabled?: boolean;
  connectedAccountsCount?: number;
  accounts?: WhatsAppAccountSlotSummary[];
}

export type MarketingMessageType =
  | 'PROMO_POSTER'
  | 'POSTER_EXPORT'
  | 'CUSTOM_BROADCAST'
  | 'INVOICE_PDF'
  | 'PAYMENT_REMINDER'
  | 'PAYMENT_RECEIPT'
  | 'STORE_ORDER'
  | 'STORE_CONFIRMATION'
  | 'LEDGER_STATEMENT'
  | 'REPORT_PDF'
  | 'TRANSFER_CHALLAN';

export interface WhatsAppAutomationSettings {
  minDelayMs: number;
  maxDelayMs: number;
  defaultSignature: string;
  autoAttachUpiQr: boolean;
  autoListenStoreOrders: boolean;
}

export interface WhatsAppSessionLogRecord {
  session_log_id: number;
  event_type: string;
  status: 'SUCCESS' | 'WARNING' | 'ERROR' | 'INFO';
  phone_number: string;
  push_name: string;
  details: string;
  created_at: string;
}

export interface WhatsAppMediaPayload {
  base64Data: string; // Base64 without data URL prefix (or full data URL, sanitized in service)
  mimeType: string; // e.g. 'image/png' | 'application/pdf'
  filename: string;
}

export interface WhatsAppSendSingleRequest {
  partyId?: number | null;
  partyName: string;
  phoneNumber: string;
  message: string;
  messageType?: MarketingMessageType;
  refNumber?: string;
  campaignId?: number | null;
  media?: WhatsAppMediaPayload | null;
}

export interface WhatsAppBulkRecipient {
  partyId?: number | null;
  partyName: string;
  phoneNumber: string;
  balance?: number;
  renderedMessage: string;
  refNumber?: string;
}

export interface WhatsAppSendBulkRequest {
  campaignTitle: string;
  category?: string;
  messageType?: MarketingMessageType;
  refNumber?: string;
  messageTemplate: string;
  posterConfigJson?: string;
  recipients: WhatsAppBulkRecipient[];
  media?: WhatsAppMediaPayload | null;
  minDelayMs?: number; // Default 3000ms anti-ban
  maxDelayMs?: number; // Default 7000ms anti-ban
}

export interface WhatsAppBulkProgressEvent {
  jobId: string;
  campaignId: number;
  status: 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | 'ERROR';
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  remaining: number;
  currentPartyName: string;
  currentPhone: string;
  lastLog?: {
    partyId?: number | null;
    partyName: string;
    phoneNumber: string;
    status: 'SENT' | 'FAILED' | 'SKIPPED';
    errorMessage?: string;
  };
}

export interface MarketingCampaignRecord {
  campaign_id: number;
  title: string;
  category: string;
  message_text: string;
  poster_config_json: string;
  poster_image_path: string;
  total_recipients: number;
  sent_count: number;
  failed_count: number;
  status: string;
  created_at: string;
}

export interface MarketingCampaignLogRecord {
  log_id: number;
  campaign_id: number | null;
  party_id: number | null;
  party_name: string;
  phone_number: string;
  message_type: MarketingMessageType;
  ref_number: string;
  attachment_name: string;
  message_preview: string;
  status: 'SENT' | 'FAILED' | 'SKIPPED' | 'WA_FALLBACK';
  error_message: string;
  sent_at: string;
}

export interface MarketingSavedDesign {
  design_id: number;
  name: string;
  category: string;
  design_json: string;
  thumbnail_data_url: string;
  created_at: string;
}

// Poster Studio Types
export type PosterCategory =
  | 'All'
  | 'Festivals'
  | 'Item Offers & B1G1'
  | 'Cashback & Coupons'
  | 'New Arrivals'
  | 'Congratulations'
  | 'Notices'
  | 'Suvichar'
  | 'Custom';

export type OfferFormulaType =
  | 'NONE'
  | 'B1G1'
  | 'B2G1'
  | 'BUY_A_GET_B'
  | 'FLAT_OFF'
  | 'PERCENT_OFF'
  | 'COMBO_DEAL'
  | 'CASHBACK_SLAB'
  | 'FREE_DELIVERY'
  | 'WHOLESALE_PACK';

export type PosterAspectRatio = '1080x1080' | '1080x1350' | '1080x1920';
export type PosterFontStyle = 'modern-sans' | 'editorial-serif' | 'bold-display' | 'impact-promo' | 'script-festive';
export type PosterBadgeShape = 'pill' | 'starburst' | 'ribbon' | 'stamp' | 'shield';
export type PosterGraphicOverlay = 'none' | 'corners' | 'diwali-diyas' | 'confetti' | 'geometric-grid' | 'sunburst';
export type PosterLogoPosition = 'footer-left' | 'top-left' | 'top-center';

export interface DesignerPalette {
  id: string;
  name: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
  accentText: string;
  textPrimary: string;
  textMuted: string;
  cardBg: string;
  isLight?: boolean;
}

export interface PosterPreset {
  id: string;
  category: Exclude<PosterCategory, 'All'>;
  title: string;
  headline: string;
  subHeadline: string;
  badgeText: string;
  ctaText: string;
  formulaType: OfferFormulaType;
  paletteId: string;
  badgeShape: PosterBadgeShape;
  fontStyle: PosterFontStyle;
  couponCode?: string;
  minSpendAmount?: number;
  cashbackAmount?: number;
  flatDiscountAmount?: number;
  percentOff?: number;
  decorativeMotif?: string;
}

export interface PosterFeaturedItem {
  item_id: number;
  item_name: string;
  mrp: number;
  sale_price: number;
  unit_short_name: string;
}

export interface PosterDesignState {
  presetId: string;
  category: Exclude<PosterCategory, 'All'>;
  aspectRatio: PosterAspectRatio;
  paletteId: string;
  fontStyle: PosterFontStyle;
  badgeShape: PosterBadgeShape;
  badgeText: string;
  headline: string;
  subHeadline: string;
  offerBannerText: string;
  formulaType: OfferFormulaType;
  couponCode: string;
  validityText: string;
  ctaText: string;
  customBgDataUrl: string | null;
  bgOpacity?: number;
  graphicOverlay?: PosterGraphicOverlay;
  // Catalog links
  featuredItems: PosterFeaturedItem[];
  giftItem: PosterFeaturedItem | null;
  minSpendAmount: number;
  cashbackAmount: number;
  flatDiscountAmount: number;
  percentOff: number;
  // Business footer toggles synced with kb_firms / PrintConfig
  showLogo: boolean;
  logoScale?: number;
  logoPosition?: PosterLogoPosition;
  showBusinessName: boolean;
  showPhone: boolean;
  showAddress: boolean;
  showGstin: boolean;
  showUpiQr: boolean;
  showStoreQr?: boolean;
  businessNameOverride: string;
  phoneOverride: string;
  addressOverride: string;
  gstinOverride: string;
  upiIdOverride: string;
  storeUrlOverride?: string;
  logoDataUrl: string | null;
}

export interface InvoiceDispatchRow {
  txn_id: number;
  txn_ref_number_char: string;
  txn_type: number;
  txn_date: string;
  txn_total_amount: number;
  txn_cash_amount: number;
  txn_balance_amount: number;
  txn_status: number;
  party_id: number | null;
  party_name: string;
  party_phone: string;
  party_email?: string;
  party_gstin: string;
}

export interface PaymentReceiptDispatchRow {
  txn_id: number;
  txn_ref_number_char: string;
  txn_type: number; // 3 = Payment-In, 4 = Payment-Out
  txn_date: string;
  total_amount: number;
  payment_mode: string;
  reference_number: string;
  party_id: number | null;
  party_name: string;
  party_phone: string;
  party_email?: string;
  party_balance: number;
}

// =============================================================================
// Phase 33: 1-Click Online Store & Auto-Order Receiver Types
// =============================================================================

export interface OnlineStoreConfig {
  config_id: number;
  store_name: string;
  tagline: string;
  whatsapp_number: string;
  upi_id: string;
  theme_color: string;
  theme_fill_mode?: 'SOLID' | 'GRADIENT';
  theme_secondary_color?: string;
  theme_gradient_angle?: number;
  theme_opacity?: number;
  logo_data_url: string;
  banner_message: string;
  accept_cod: boolean;
  accept_upi: boolean;
  accept_delivery: boolean;
  accept_pickup: boolean;
  delivery_eta: string;
  min_order_amount: number;
  delivery_charge: number;
  free_delivery_above: number;
  custom_store_base_url: string;
  drive_file_id: string;
  drive_folder_id: string;
  drive_public_url: string;
  last_published_at: string;
  is_live: boolean;
  store_uid?: string;
  store_api_secret?: string;
  order_relay_url?: string;
  enable_direct_web_orders?: boolean;
  updated_at?: string;
}

export interface OnlineStoreItemRow {
  item_id: number;
  item_name: string;
  item_code: string;
  item_hsn_sac_code: string;
  category_name: string;
  unit_short_name: string;
  mrp: number;
  sale_price: number;
  effective_price: number;
  stock_qty: number;
  tax_rate: number;
  is_visible: boolean;
  is_featured: boolean;
  store_price_override: number | null;
  store_description: string;
  badge_text: string;
  tile_color?: string;
  sort_order: number;
}

export interface OnlineStoreOrderItem {
  item_id: number | null;
  item_name: string;
  qty: number;
  rate: number;
  amount: number;
  unit_name?: string;
  tax_rate?: number;
}

export type OnlineStoreOrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PACKED_DISPATCHED'
  | 'DELIVERED'
  | 'CONVERTED'
  | 'CANCELLED'
  | 'NEW'
  | 'CONFIRMED'
  | 'DISPATCHED';

export interface OnlineStoreOrder {
  order_id: number;
  order_code: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  delivery_lat?: number | null;
  delivery_lng?: number | null;
  address_details?: {
    houseNo?: string;
    landmark?: string;
    street?: string;
    city?: string;
    pincode?: string;
  } | null;
  customer_notes: string;
  payment_mode: 'COD' | 'UPI' | 'PAY_LATER';
  fulfillment_mode?: 'DELIVERY' | 'PICKUP';
  items: OnlineStoreOrderItem[];
  subtotal_amount: number;
  delivery_charge: number;
  total_amount: number;
  status: OnlineStoreOrderStatus;
  payment_received?: boolean;
  gst_bill_sent?: boolean;
  accepted_at?: string;
  packed_dispatched_at?: string;
  delivered_at?: string;
  cancelled_at?: string;
  converted_txn_id: number | null;
  converted_ref_number: string;
  linked_sale_order_txn_id?: number | null;
  linked_sale_order_ref?: string;
  source: 'WHATSAPP' | 'MANUAL' | 'STOREFRONT' | 'DIRECT_WEBSITE';
  raw_message: string;
  created_at: string;
  updated_at: string;
}

export interface OnlineStoreSyncLog {
  sync_log_id: number;
  action: string;
  status: 'SUCCESS' | 'FAILED';
  items_count: number;
  drive_file_id: string;
  share_url: string;
  details: string;
  created_at: string;
}
