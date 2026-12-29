export type CanonicalRegularTemplateId =
  | 'regular_classic_gst'
  | 'regular_crimson_retail'
  | 'regular_corporate_teal'
  | 'regular_tally_einvoice'
  | 'regular_wave_premium'
  | 'regular_sky_executive'
  | 'regular_blueprint_grid'
  | 'regular_modern_garments'
  | 'regular_mono_laser'
  | 'regular_compact_a5';

export type CanonicalThermalTemplateId =
  | 'thermal_gst_detailed'
  | 'thermal_compact'
  | 'thermal_bold_header'
  | 'thermal_minimal'
  | 'thermal_ascii_matrix'
  | 'thermal_supermarket_card'
  | 'thermal_gst_pro_boxed';

export type TemplateCategory =
  | 'GST / Tally'
  | 'Modern / Color'
  | 'Minimal / Laser'
  | 'Compact / POS';

export interface PrintTemplateDefinition<T extends string = string> {
  id: T;
  name: string;
  shortLabel: string;
  description: string;
  category: TemplateCategory;
  defaultAccent: string;
  tags: string[];
  supportsLogo: boolean;
  supportsColor: boolean;
  paperHint?: 'A4' | 'A5' | 'Thermal';
}

export interface AccentPreset {
  id: string;
  label: string;
  hex: string | undefined;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'crimson', label: 'Crimson (Default)', hex: '#dc2626' },
  { id: 'royal', label: 'Royal Blue', hex: '#1d4ed8' },
  { id: 'navy', label: 'Navy', hex: '#1e3a5f' },
  { id: 'teal', label: 'Teal', hex: '#0f766e' },
  { id: 'emerald', label: 'Emerald', hex: '#047857' },
  { id: 'indigo', label: 'Indigo', hex: '#4338ca' },
  { id: 'amber', label: 'Amber', hex: '#d97706' },
  { id: 'charcoal', label: 'Charcoal', hex: '#1f2937' },
];

export const REGULAR_TEMPLATES: PrintTemplateDefinition<CanonicalRegularTemplateId>[] = [
  {
    id: 'regular_classic_gst',
    name: 'Classic GST Grid',
    shortLabel: 'Classic GST',
    description: 'Crisp Tally/Vyapar-style bordered GST tax invoice with HSN matrix & bank block.',
    category: 'GST / Tally',
    defaultAccent: '#1e3a5f',
    tags: ['A4', 'GST Grid', 'HSN'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_crimson_retail',
    name: 'Crimson Retail GST',
    shortLabel: 'Crimson Retail',
    description: 'Bold crimson brand title, solid header bar, 4-cell balance strip & HSN matrix.',
    category: 'Modern / Color',
    defaultAccent: '#dc2626',
    tags: ['A4', 'Retail', 'Balance Strip'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_corporate_teal',
    name: 'Industrial Corporate',
    shortLabel: 'Corporate Teal',
    description: 'Heavy display masthead, tagline ribbon, 3-col dispatch metadata & double-border tax table.',
    category: 'Modern / Color',
    defaultAccent: '#0f766e',
    tags: ['A4', 'B2B', 'Transport'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_tally_einvoice',
    name: 'Tally e-Invoice Standard',
    shortLabel: 'Tally e-Invoice',
    description: 'Top e-Invoice QR slot, IRN/Ack strip, stacked Buyer/Consignee & inline tax rows.',
    category: 'GST / Tally',
    defaultAccent: '#111827',
    tags: ['A4', 'IRN', 'e-Invoice'],
    supportsLogo: false,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_wave_premium',
    name: 'Crimson Wave Modern',
    shortLabel: 'Wave Modern',
    description: 'Asymmetric charcoal & curved SVG wave header/footer with 10-col grid & summary card.',
    category: 'Modern / Color',
    defaultAccent: '#be123c',
    tags: ['A4', 'Premium', 'SVG Wave'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_sky_executive',
    name: 'Sky Tint Executive',
    shortLabel: 'Sky Executive',
    description: 'Soft sky-tinted section bars, Reverse Charge/Vehicle grid & centered UPI QR footer.',
    category: 'Modern / Color',
    defaultAccent: '#0284c7',
    tags: ['A4', 'Executive', 'Sky Tint'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_blueprint_grid',
    name: 'Sky Blueprint Ledger',
    shortLabel: 'Blueprint Ledger',
    description: 'Full-bleed soft blue-framed formal sheet with centered masthead & stretched vertical grid.',
    category: 'GST / Tally',
    defaultAccent: '#2563eb',
    tags: ['A4', 'Bill of Supply', 'Framed'],
    supportsLogo: false,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_modern_garments',
    name: 'Retail Apparel Pro',
    shortLabel: 'Apparel Pro',
    description: 'Category badge header, Size/MRP/List Price/Disc/Tax grid & highlighted Grand Total card.',
    category: 'Modern / Color',
    defaultAccent: '#1d4ed8',
    tags: ['A4', 'Garments', 'MRP'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A4',
  },
  {
    id: 'regular_mono_laser',
    name: 'Monochrome Laser Clean',
    shortLabel: 'Mono Laser',
    description: 'Pure grayscale ink-saver layout for B&W office laser printers with zero heavy toner fills.',
    category: 'Minimal / Laser',
    defaultAccent: '#1f2937',
    tags: ['A4', 'B&W', 'Ink Saver'],
    supportsLogo: true,
    supportsColor: false,
    paperHint: 'A4',
  },
  {
    id: 'regular_compact_a5',
    name: 'Executive Compact A5',
    shortLabel: 'Compact A5',
    description: 'Space-engineered single-page A5 sheet fitting 12–15 items with inline HSN summary.',
    category: 'Compact / POS',
    defaultAccent: '#334155',
    tags: ['A5', 'Half-Page', 'Dense'],
    supportsLogo: true,
    supportsColor: true,
    paperHint: 'A5',
  },
];

export const THERMAL_TEMPLATES: PrintTemplateDefinition<CanonicalThermalTemplateId>[] = [
  {
    id: 'thermal_gst_detailed',
    name: 'Detailed GST Slip',
    shortLabel: 'Detailed GST',
    description: 'Balanced kirana/retail GST slip with S.No, MRP, Qty, Rate, Savings & unpaid QR.',
    category: 'GST / Tally',
    defaultAccent: '#000000',
    tags: ['Default', 'GST Ready', 'Savings'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
  },
  {
    id: 'thermal_compact',
    name: 'Express POS Slip',
    shortLabel: 'Express POS',
    description: 'Paper-saving single-line Item | Qty | Amt with Cash Tendered & Change Return.',
    category: 'Compact / POS',
    defaultAccent: '#000000',
    tags: ['Paper Saver', 'Fast', 'Change'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
  },
  {
    id: 'thermal_bold_header',
    name: 'Bold Storefront',
    shortLabel: 'Bold Banner',
    description: 'Solid inverted black header banner, oversized Bill # pill & double-rule Grand Total.',
    category: 'Modern / Color',
    defaultAccent: '#000000',
    tags: ['High Contrast', 'Inverted'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
  },
  {
    id: 'thermal_minimal',
    name: 'Sleek Minimal',
    shortLabel: 'Sleek Minimal',
    description: 'Boutique/cafe receipt with generous whitespace, dotted dividers & slab GST summary.',
    category: 'Minimal / Laser',
    defaultAccent: '#111827',
    tags: ['Boutique', 'Minimal', 'Slabs'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
  },
  {
    id: 'thermal_ascii_matrix',
    name: 'Dot-Matrix Classic',
    shortLabel: 'Dot-Matrix',
    description: 'Pure monospace === / --- ASCII rules, === BILLED TO === & 3-col Tax/Total grid.',
    category: 'GST / Tally',
    defaultAccent: '#000000',
    tags: ['Monospace', 'ASCII', 'Classic'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
  },
  {
    id: 'thermal_supermarket_card',
    name: 'Supermarket Card Pro',
    shortLabel: 'Supermarket',
    description: 'Centered Logo/monogram badge, boxed meta card, strikethrough MRP & boxed QR card.',
    category: 'Modern / Color',
    defaultAccent: '#1d4ed8',
    tags: ['Logo', 'MRP', 'Card UI'],
    supportsLogo: true,
    supportsColor: false,
    paperHint: 'Thermal',
  },
  {
    id: 'thermal_gst_pro_boxed',
    name: 'GST Tax Invoice Pro',
    shortLabel: 'GST Pro Boxed',
    description: 'Micro-header ORIGINAL FOR RECIPIENT, full BILL TO GSTIN/POS & boxed Total/Due card.',
    category: 'GST / Tally',
    defaultAccent: '#000000',
    tags: ['GSTIN', 'Boxed', 'B2B'],
    supportsLogo: false,
    supportsColor: false,
    paperHint: 'Thermal',
  },
];

const REGULAR_ALIAS_MAP: Record<string, CanonicalRegularTemplateId> = {
  regular_classic_gst: 'regular_classic_gst',
  'bgs-standard': 'regular_classic_gst',
  tally: 'regular_classic_gst',
  'double-border': 'regular_classic_gst',
  'distributor-grid': 'regular_classic_gst',
  'superstore-gst': 'regular_classic_gst',
  regular_crimson_retail: 'regular_crimson_retail',
  'bold-strip': 'regular_crimson_retail',
  'editorial-stripe': 'regular_crimson_retail',
  regular_corporate_teal: 'regular_corporate_teal',
  'corporate-banner': 'regular_corporate_teal',
  regular_tally_einvoice: 'regular_tally_einvoice',
  'einvoice-logistics': 'regular_tally_einvoice',
  regular_wave_premium: 'regular_wave_premium',
  regular_sky_executive: 'regular_sky_executive',
  modern: 'regular_sky_executive',
  regular_executive: 'regular_sky_executive',
  regular_blueprint_grid: 'regular_blueprint_grid',
  regular_ledger_grid: 'regular_blueprint_grid',
  regular_modern_garments: 'regular_modern_garments',
  'ecommerce-retail': 'regular_modern_garments',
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
  thermal_bold_header: 'thermal_bold_header',
  theme4: 'thermal_bold_header',
  thermal_minimal: 'thermal_minimal',
  theme1: 'thermal_minimal',
  thermal_ascii_matrix: 'thermal_ascii_matrix',
  thermal_supermarket_card: 'thermal_supermarket_card',
  thermal_gst_pro_boxed: 'thermal_gst_pro_boxed',
};

export function normalizeTemplateId(
  id: string | undefined | null,
  kind: 'regular' | 'thermal'
): CanonicalRegularTemplateId | CanonicalThermalTemplateId {
  const key = String(id || '').trim();
  if (kind === 'thermal') {
    return THERMAL_ALIAS_MAP[key] || 'thermal_gst_detailed';
  }
  return REGULAR_ALIAS_MAP[key] || 'regular_classic_gst';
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
  return REGULAR_TEMPLATES.find((t) => t.id === canonical)?.defaultAccent || '#dc2626';
}
