export interface PrintTypographyScale {
  fontFamily: string;
  fontFamilyMono: string;
  shopName: string;
  docTitle: string;
  body: string;
  tableHeader: string;
  tableHeaderDense: string;
  grandTotal: string;
  youSaved: string;
  taxSummary: string;
  footer: string;
  meta: string;
  bodyLineHeight: number;
  shopNameLineHeight: number;
}

const px = (base: number, scale: number): string => {
  const val = Math.round(base * scale * 10) / 10;
  return `${val}px`;
};

export const THERMAL_FONT_FAMILY = "'Segoe UI', 'Arial', 'Helvetica Neue', sans-serif";
export const THERMAL_FONT_FAMILY_MONO = "'Consolas', 'Courier New', monospace";
export const REGULAR_FONT_FAMILY = "'Segoe UI', 'Inter', 'Arial', 'Helvetica Neue', sans-serif";

/**
 * Single centralized typography scale for ALL 7 Thermal templates (80mm / 3-inch baseline).
 * Enforces a strict >= 11px readability floor on 80mm rolls (0.88x uniform scale on 58mm / 2-inch rolls).
 */
export function getThermalTypography(widthMm = 68): PrintTypographyScale {
  const scale = widthMm <= 58 ? 0.88 : 1;
  return {
    fontFamily: THERMAL_FONT_FAMILY,
    fontFamilyMono: THERMAL_FONT_FAMILY_MONO,
    shopName: px(16, scale),
    docTitle: px(13, scale),
    body: px(12, scale),
    tableHeader: px(11.5, scale),
    tableHeaderDense: px(11, scale),
    grandTotal: px(14, scale),
    youSaved: px(14, scale),
    taxSummary: px(11, scale),
    footer: px(11, scale),
    meta: px(11, scale),
    bodyLineHeight: 1.32,
    shopNameLineHeight: 1.18,
  };
}

export const THERMAL_TYPOGRAPHY: PrintTypographyScale = getThermalTypography(68);

/**
 * Single centralized typography scale for ALL 11 Regular (A4 / A5) templates.
 * Enforces a strict >= 10px readability floor (10.5px exception solely for dense 15-col Rule-7 headers).
 */
export function getRegularTypography(_paper: 'A4' | 'A5' = 'A4'): PrintTypographyScale {
  return {
    fontFamily: REGULAR_FONT_FAMILY,
    fontFamilyMono: THERMAL_FONT_FAMILY_MONO,
    shopName: '18px',
    docTitle: '13px',
    body: '11px',
    tableHeader: '11px',
    tableHeaderDense: '10.5px',
    grandTotal: '13.5px',
    youSaved: '11px',
    taxSummary: '10px',
    footer: '10px',
    meta: '10px',
    bodyLineHeight: 1.35,
    shopNameLineHeight: 1.18,
  };
}

export const REGULAR_TYPOGRAPHY: PrintTypographyScale = getRegularTypography('A4');
