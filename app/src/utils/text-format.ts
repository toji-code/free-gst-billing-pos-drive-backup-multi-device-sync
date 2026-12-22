const UPPERCASE_ACRONYMS = new Set([
  'GST',
  'GSTIN',
  'HSN',
  'SAC',
  'SKU',
  'POS',
  'LED',
  'LCD',
  'USB',
  'HDMI',
  'PVC',
  'MRP',
  'TV',
  'AC',
  'HP',
  'KG',
  'GM',
  'ML',
  'LTR',
  'PCS',
  'BOX',
  'UPI',
  'NEFT',
  'RTGS',
  'IMPS',
  'B2B',
  'B2C',
  'LLC',
  'PVT',
  'LTD',
]);

/**
 * Formats display names (items, parties, categories) into clean Title Case while
 * preserving known uppercase acronyms and unit abbreviations.
 */
export function toTitleCase(input: string | null | undefined): string {
  const cleaned = String(input ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!cleaned) return '';

  return cleaned
    .split(' ')
    .map((word) => {
      // Preserve punctuation wrapper (e.g., "(gst)" -> "(GST)")
      const m = word.match(/^([^A-Za-z0-9]*)([A-Za-z0-9]+)([^A-Za-z0-9]*)$/);
      if (!m) return word;
      const [, prefix, core, suffix] = m;
      const upper = core.toUpperCase();
      if (UPPERCASE_ACRONYMS.has(upper)) {
        return `${prefix}${upper}${suffix}`;
      }
      if (/^\d+[A-Za-z]*$/.test(core)) {
        return `${prefix}${core.toLowerCase()}${suffix}`;
      }
      const formatted = core.charAt(0).toUpperCase() + core.slice(1).toLowerCase();
      return `${prefix}${formatted}${suffix}`;
    })
    .join(' ');
}
