export type CanonicalRegularTemplateId =
  | 'regular_corporate_teal'
  | 'regular_visual_studio'
  | 'regular_tally_einvoice'
  | 'regular_modern_garments'
  | 'regular_sky_executive'
  | 'regular_rule7_statutory'
  | 'regular_simple_retail'
  | 'regular_crimson_retail'
  | 'regular_wave_premium'
  | 'regular_mono_laser'
  | 'regular_compact_a5';

export type CanonicalThermalTemplateId =
  | 'thermal_gst_detailed'
  | 'thermal_compact'
  | 'thermal_minimal'
  | 'thermal_gst_pro_boxed'
  | 'thermal_ascii_matrix'
  | 'thermal_bold_header'
  | 'thermal_supermarket_card'
  | 'thermal_bill_of_supply';

export type TemplateCategory =
  | 'Simple / Retail'
  | 'Standard GST'
  | 'Tally / Statutory'
  | 'Modern / Visual'
  | 'Compact / POS';

export const TEMPLATE_CATEGORIES: TemplateCategory[] = [
  'Simple / Retail',
  'Standard GST',
  'Tally / Statutory',
  'Modern / Visual',
  'Compact / POS',
];

export interface PrintTemplateDefinition<T extends string = string> {
  id: T;
  name: string;
  shortLabel: string;
  description: string;
  category: TemplateCategory;
  structureBadge: string;
  defaultAccent: string;
  defaultAccentLabel?: string;
  tags: string[];
  supportsLogo: boolean;
  supportsColor: boolean;
  paperHint?: 'A4' | 'A5' | 'Thermal';
  defaultFlags: Record<string, boolean>;
}

export interface AccentPreset {
  id: string;
  label: string;
  hex: string | undefined;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'indigo', label: 'Royal Indigo', hex: '#4338ca' },
  { id: 'crimson', label: 'Crimson', hex: '#dc2626' },
  { id: 'royal', label: 'Royal Blue', hex: '#1d4ed8' },
  { id: 'navy', label: 'Navy', hex: '#1e3a5f' },
  { id: 'teal', label: 'Teal', hex: '#0f766e' },
  { id: 'emerald', label: 'Emerald', hex: '#047857' },
  { id: 'purple', label: 'Royal Purple', hex: '#6d28d9' },
  { id: 'sky', label: 'Sky Blue', hex: '#0284c7' },
  { id: 'rose', label: 'Rose Crimson', hex: '#be123c' },
  { id: 'amber', label: 'Amber', hex: '#d97706' },
  { id: 'slate', label: 'Steel Slate', hex: '#334155' },
  { id: 'charcoal', label: 'Charcoal', hex: '#1f2937' },
];

export const REGULAR_TEMPLATES: PrintTemplateDefinition<CanonicalRegularTemplateId>[] = [
  {
    id: 'regular_corporate_teal',
    name: 'Industrial Corporate',
    shortLabel: 'Corporate Teal',
    description: 'Heavy masthead, tagline bar, 8-col tax-split grid, dispatch meta, Customer Sig & generated watermark.',
    category: 'Modern / Visual',
    structureBadge: '8-Col',
    defaultAccent: '#0f766e',
    defaultAccentLabel: 'Teal',
    tags: ['A4', 'B2B', 'Transport', 'Watermark'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: false,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: true,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: true,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_visual_studio',
    name: 'Visual Product Studio',
    shortLabel: 'Photo Studio',
    description: 'Logo-left header, 8-col table with product thumbnail image slot, sub-description & HSN/GST split.',
    category: 'Modern / Visual',
    structureBadge: '8-Col Photo',
    defaultAccent: '#6d28d9',
    defaultAccentLabel: 'Royal Purple',
    tags: ['A4', 'Thumbnails', 'Catalog'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: false,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: true,
      showCess: true,
    },
  },
  {
    id: 'regular_tally_einvoice',
    name: 'Tally e-Invoice Standard',
    shortLabel: 'Tally e-Invoice',
    description: 'IRN/Ack header & e-Invoice QR slot, 2×7 Tally grid, 8-col inline CGST/SGST rows, HSN matrix & Tax in Words.',
    category: 'Tally / Statutory',
    structureBadge: 'e-Invoice',
    defaultAccent: '#111827',
    defaultAccentLabel: 'Classic Charcoal',
    tags: ['A4', 'IRN', 'Tally Grid'],
    supportsLogo: false,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: true,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: true,
      showTransportDetails: true,
      showReverseCharge: false,
      showIrnBlock: true,
      showAmountInWords: true,
      showTaxInWords: true,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: true,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_modern_garments',
    name: 'Retail Apparel Pro',
    shortLabel: 'Apparel Pro',
    description: 'Clean header, tinted meta card, 10-col Size/MRP/Rate/Disc/Taxable/Tax% table & Net Payable card.',
    category: 'Modern / Visual',
    structureBadge: '10-Col',
    defaultAccent: '#1d4ed8',
    defaultAccentLabel: 'Royal Blue',
    tags: ['A4', 'Retail', 'Net Payable'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: true,
      colDiscount: true,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: true,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_sky_executive',
    name: 'Sky Tint Executive',
    shortLabel: 'Sky Executive',
    description: 'Tinted Bill To / Ship To stack, 9-col GST table with Sub-Total, SUMMARY block & centered UPI QR footer.',
    category: 'Standard GST',
    structureBadge: '9-Col',
    defaultAccent: '#0284c7',
    defaultAccentLabel: 'Sky Blue',
    tags: ['A4', 'Executive', 'Ship To'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: false,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: true,
      showTransportDetails: true,
      showReverseCharge: true,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: true,
      showCopyCheckboxes: false,
      showDeclaration: true,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_rule7_statutory',
    name: 'Rule-7 Statutory 15-Col',
    shortLabel: 'Rule-7 15-Col',
    description: '4 copy checkboxes, Receiver/Consignee state codes, full 15-col CGST/SGST/UTGST/IGST grid & Freight/Insurance rows.',
    category: 'Tally / Statutory',
    structureBadge: '15-Col',
    defaultAccent: '#4338ca',
    defaultAccentLabel: 'Royal Indigo',
    tags: ['A4', 'Statutory', 'Full GST'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: true,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: true,
      showTransportDetails: true,
      showReverseCharge: true,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: true,
      showCopyCheckboxes: true,
      showDeclaration: true,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_simple_retail',
    name: 'Simple Retail / Bill of Supply',
    shortLabel: 'Simple 5-Col',
    description: 'Clean framed 5-column layout ideal for non-GST shops, Composition dealers & quick retail bills.',
    category: 'Simple / Retail',
    structureBadge: '5-Col',
    defaultAccent: '#1e3a5f',
    defaultAccentLabel: 'Navy',
    tags: ['A4', 'Bill of Supply', 'Clean'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: false,
      colMrp: false,
      colDiscount: false,
      showTaxBreakup: false,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: false,
    },
  },
  {
    id: 'regular_crimson_retail',
    name: 'Crimson Retail GST',
    shortLabel: 'Crimson Retail',
    description: 'Solid accent header bar, 4-cell payment/balance strip, Remark block & full HSN summary matrix.',
    category: 'Standard GST',
    structureBadge: '7-Col Strip',
    defaultAccent: '#dc2626',
    defaultAccentLabel: 'Crimson',
    tags: ['A4', 'Retail', 'Balance Strip'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: true,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: true,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: false,
      showPreviousBalance: true,
      showCess: true,
    },
  },
  {
    id: 'regular_wave_premium',
    name: 'Crimson Wave Modern',
    shortLabel: 'Wave Modern',
    description: 'Dark charcoal header & curved SVG wave footer, modern 9-col grid, stacked slab card & rounded Net Total.',
    category: 'Modern / Visual',
    structureBadge: '9-Col Wave',
    defaultAccent: '#be123c',
    defaultAccentLabel: 'Rose Crimson',
    tags: ['A4', 'Premium', 'SVG Wave'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: true,
      colDiscount: true,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: true,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_mono_laser',
    name: 'Monochrome Laser Clean',
    shortLabel: 'Mono Laser',
    description: 'Zero-fill ink-saver grayscale layout with sharp 1px rules designed for B&W office laser printers.',
    category: 'Simple / Retail',
    structureBadge: '6-Col B&W',
    defaultAccent: '#1f2937',
    defaultAccentLabel: 'Charcoal',
    tags: ['A4', 'B&W', 'Ink Saver'],
    supportsLogo: true,
    supportsColor: false,
    paperHint: 'A4',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: false,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: true,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
  {
    id: 'regular_compact_a5',
    name: 'Executive Compact A5',
    shortLabel: 'Compact A5',
    description: 'Space-engineered half-page A5 sheet fitting 12–15 line items cleanly with compact HSN summary.',
    category: 'Compact / POS',
    structureBadge: '6-Col A5',
    defaultAccent: '#334155',
    defaultAccentLabel: 'Steel Slate',
    tags: ['A5', 'Half-Page', 'Dense'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A5',
    defaultFlags: {
      colHsn: true,
      colMrp: false,
      colDiscount: false,
      showTaxBreakup: true,
      showYouSaved: false,
      showBankDetails: false,
      showShipTo: false,
      showTransportDetails: false,
      showReverseCharge: false,
      showIrnBlock: false,
      showAmountInWords: false,
      showTaxInWords: false,
      showExtraCharges: false,
      showCopyCheckboxes: false,
      showDeclaration: false,
      showCustomerSignature: false,
      showItemImage: false,
      showCess: true,
    },
  },
];

export const THERMAL_TEMPLATES: PrintTemplateDefinition<CanonicalThermalTemplateId>[] = [
  {
    id: 'thermal_gst_detailed',
    name: 'Detailed GST Slip',
    shortLabel: 'Detailed GST',
    description: 'Balanced kirana/retail 4-col slip with S.No, MRP, Qty, Rate, Savings & unpaid UPI QR.',
    category: 'Standard GST',
    structureBadge: '4-Col',
    defaultAccent: '#000000',
    tags: ['Default', 'GST Ready', 'Savings'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: true,
      thermalShowHsn: false,
      thermalShowMrp: true,
      thermalShowDiscount: false,
      thermalShowUnit: true,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: false,
      thermalShowYouSaved: true,
      thermalShowPaymentMode: true,
      showCashTendered: false,
    },
  },
  {
    id: 'thermal_compact',
    name: 'Express POS Slip',
    shortLabel: 'Express POS',
    description: 'Compact 3-col Item | Qty | Amt with Cash tendered, Change return, discount & E & O.E.',
    category: 'Compact / POS',
    structureBadge: '3-Col POS',
    defaultAccent: '#000000',
    tags: ['Paper Saver', 'Cash Tendered'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: false,
      thermalShowHsn: false,
      thermalShowMrp: false,
      thermalShowDiscount: true,
      thermalShowUnit: false,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: true,
      thermalShowYouSaved: false,
      thermalShowPaymentMode: true,
      showCashTendered: true,
    },
  },
  {
    id: 'thermal_minimal',
    name: 'Sleek Minimal',
    shortLabel: 'Sleek 5-Col',
    description: 'Corner accent mark, 5-col SN | Item | Qty | Price | Amt & right-aligned per-slab tax stack.',
    category: 'Simple / Retail',
    structureBadge: '5-Col',
    defaultAccent: '#0284c7',
    tags: ['Boutique', '5-Col', 'Slabs'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: true,
      thermalShowHsn: false,
      thermalShowMrp: false,
      thermalShowDiscount: false,
      thermalShowUnit: false,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: true,
      thermalShowYouSaved: false,
      thermalShowPaymentMode: false,
      showCashTendered: false,
    },
  },
  {
    id: 'thermal_gst_pro_boxed',
    name: 'GST Tax Invoice Pro',
    shortLabel: 'Ledger Slip',
    description: '3-line stacked ledger rows (Name / GST+HSN / Qty-Price-Amt), Previous/Current Balance & numbered Terms.',
    category: 'Standard GST',
    structureBadge: '3-Line Ledger',
    defaultAccent: '#000000',
    tags: ['B2B', 'Prev Balance', 'Terms'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: true,
      thermalShowHsn: true,
      thermalShowMrp: false,
      thermalShowDiscount: false,
      thermalShowUnit: true,
      thermalShowTotalQty: false,
      thermalShowDecimal: true,
      thermalShowTax: true,
      thermalShowYouSaved: false,
      thermalShowPaymentMode: true,
      showPreviousBalance: true,
      thermalShowPrevBalance: true,
      showCashTendered: false,
    },
  },
  {
    id: 'thermal_ascii_matrix',
    name: 'Dot-Matrix Classic',
    shortLabel: 'Dot-Matrix',
    description: 'Pure monospace === BILLED TO ===, 3-col Taxable + GST% / Total stack & === SUMMARY ===.',
    category: 'Tally / Statutory',
    structureBadge: '3-Col ASCII',
    defaultAccent: '#000000',
    tags: ['Monospace', 'ASCII', 'Tax Stack'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: false,
      thermalShowHsn: true,
      thermalShowMrp: false,
      thermalShowDiscount: false,
      thermalShowUnit: true,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: true,
      thermalShowYouSaved: false,
      thermalShowPaymentMode: true,
      showCashTendered: false,
    },
  },
  {
    id: 'thermal_bold_header',
    name: 'Bold Storefront',
    shortLabel: 'Bold Banner',
    description: 'Inverted black header banner (GS B 1 / GS B 0), Bill # pill & double-rule Grand Total.',
    category: 'Modern / Visual',
    structureBadge: '3-Col Bold',
    defaultAccent: '#000000',
    tags: ['High Contrast', 'Inverted'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: false,
      thermalShowHsn: false,
      thermalShowMrp: true,
      thermalShowDiscount: true,
      thermalShowUnit: true,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: true,
      thermalShowYouSaved: true,
      thermalShowPaymentMode: true,
      showCashTendered: false,
    },
  },
  {
    id: 'thermal_supermarket_card',
    name: 'Supermarket Card Pro',
    shortLabel: 'Supermarket',
    description: 'Centered Logo/monogram badge, boxed meta card, strikethrough MRP & boxed Total Savings.',
    category: 'Modern / Visual',
    structureBadge: '3-Col Card',
    defaultAccent: '#1d4ed8',
    tags: ['Logo', 'MRP', 'Card UI'],
    supportsLogo: true,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: false,
      thermalShowHsn: false,
      thermalShowMrp: true,
      thermalShowDiscount: true,
      thermalShowUnit: true,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: true,
      thermalShowYouSaved: true,
      thermalShowPaymentMode: true,
      showCashTendered: false,
    },
  },
  {
    id: 'thermal_bill_of_supply',
    name: 'Bill of Supply Simple',
    shortLabel: 'Bill of Supply',
    description: 'Zero-tax clean slip for Composition dealers & unregistered shops with mandatory statutory notice.',
    category: 'Simple / Retail',
    structureBadge: '3-Col Simple',
    defaultAccent: '#000000',
    tags: ['Composition', 'Non-GST', 'Simple'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
    defaultFlags: {
      thermalShowItemSNo: false,
      thermalShowHsn: false,
      thermalShowMrp: false,
      thermalShowDiscount: false,
      thermalShowUnit: true,
      thermalShowTotalQty: true,
      thermalShowDecimal: true,
      thermalShowTax: false,
      thermalShowYouSaved: false,
      thermalShowPaymentMode: true,
      showCashTendered: false,
    },
  },
];

const REGULAR_ALIAS_MAP: Record<string, CanonicalRegularTemplateId> = {
  regular_corporate_teal: 'regular_corporate_teal',
  'corporate-banner': 'regular_corporate_teal',
  regular_visual_studio: 'regular_visual_studio',
  regular_tally_einvoice: 'regular_tally_einvoice',
  'einvoice-logistics': 'regular_tally_einvoice',
  regular_modern_garments: 'regular_modern_garments',
  'ecommerce-retail': 'regular_modern_garments',
  regular_sky_executive: 'regular_sky_executive',
  modern: 'regular_sky_executive',
  regular_executive: 'regular_sky_executive',
  regular_rule7_statutory: 'regular_rule7_statutory',
  regular_simple_retail: 'regular_simple_retail',
  regular_blueprint_grid: 'regular_simple_retail',
  regular_ledger_grid: 'regular_simple_retail',
  regular_crimson_retail: 'regular_crimson_retail',
  'bold-strip': 'regular_crimson_retail',
  'editorial-stripe': 'regular_crimson_retail',
  regular_classic_gst: 'regular_crimson_retail',
  'bgs-standard': 'regular_crimson_retail',
  tally: 'regular_crimson_retail',
  'double-border': 'regular_crimson_retail',
  'distributor-grid': 'regular_crimson_retail',
  'superstore-gst': 'regular_crimson_retail',
  regular_wave_premium: 'regular_wave_premium',
  regular_mono_laser: 'regular_mono_laser',
  'mono-contrast': 'regular_mono_laser',
  minimal: 'regular_mono_laser',
  regular_modern_minimal: 'regular_mono_laser',
  'service-consultancy': 'regular_mono_laser',
  regular_compact_a5: 'regular_compact_a5',
  'compact-half': 'regular_compact_a5',
};

const THERMAL_ALIAS_MAP: Record<string, CanonicalThermalTemplateId> = {
  thermal_gst_detailed: 'thermal_gst_detailed',
  theme2: 'thermal_gst_detailed',
  thermal_compact: 'thermal_compact',
  theme3: 'thermal_compact',
  thermal_minimal: 'thermal_minimal',
  theme1: 'thermal_minimal',
  thermal_gst_pro_boxed: 'thermal_gst_pro_boxed',
  thermal_ascii_matrix: 'thermal_ascii_matrix',
  thermal_bold_header: 'thermal_bold_header',
  theme4: 'thermal_bold_header',
  thermal_supermarket_card: 'thermal_supermarket_card',
  thermal_bill_of_supply: 'thermal_bill_of_supply',
};

export function normalizeTemplateId(
  id: string | undefined | null,
  kind: 'regular' | 'thermal'
): CanonicalRegularTemplateId | CanonicalThermalTemplateId {
  const key = String(id || '').trim();
  if (kind === 'thermal') {
    return THERMAL_ALIAS_MAP[key] || 'thermal_gst_detailed';
  }
  return REGULAR_ALIAS_MAP[key] || 'regular_crimson_retail';
}

export function getTemplateAccent(
  id: string | undefined,
  kind: 'regular' | 'thermal',
  overrideAccent?: string
): string {
  if (overrideAccent && /^#[0-9a-fA-F]{3,8}$/.test(overrideAccent.trim())) {
    return overrideAccent.trim();
  }
  const canonical = normalizeTemplateId(id, kind);
  if (kind === 'thermal') {
    return THERMAL_TEMPLATES.find((t) => t.id === canonical)?.defaultAccent || '#000000';
  }
  return REGULAR_TEMPLATES.find((t) => t.id === canonical)?.defaultAccent || '#4338ca';
}

/**
 * Resolves the effective accent color for a specific template:
 *  1. Per-template user override in `config.templateColors[canonicalId]`
 *  2. The template's own curated signature `defaultAccent`
 */
export function resolveTemplateAccent(
  id: string | undefined,
  config?: { templateColors?: Record<string, string>; accentColor?: string } | null,
  kind: 'regular' | 'thermal' = 'regular'
): string {
  const canonical = normalizeTemplateId(id, kind);
  const override = config?.templateColors?.[canonical] || (id ? config?.templateColors?.[id] : undefined);
  if (override && /^#[0-9a-fA-F]{3,8}$/.test(override.trim())) {
    return override.trim();
  }
  return getTemplateAccent(canonical, kind);
}

export function getTemplateDefinition(
  id: string | undefined,
  kind: 'regular' | 'thermal'
): PrintTemplateDefinition {
  const canonical = normalizeTemplateId(id, kind);
  if (kind === 'thermal') {
    return THERMAL_TEMPLATES.find((t) => t.id === canonical) || THERMAL_TEMPLATES[0];
  }
  return REGULAR_TEMPLATES.find((t) => t.id === canonical) || REGULAR_TEMPLATES[0];
}
