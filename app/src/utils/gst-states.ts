/**
 * Canonical Indian GST State / UT Master & State Resolution Utilities
 *
 * Prevents JS object-key reordering bugs (where `Object.entries({'01': ..., '10': ...})`
 * yields `'10-Bihar'` at index 0 because ECMAScript puts canonical integer-index keys first).
 *
 * Shared across Renderer (React forms, Settings, Party/Company modals) and Electron main process.
 */

export interface GstStateEntry {
  code: string;
  name: string;
  label: string;
  /** True for the 5 Union Territories without a legislature (CGST + UTGST applies intra-UT). */
  isUtgst: boolean;
  aliases?: string[];
}

export const GST_STATES: readonly GstStateEntry[] = [
  { code: '01', name: 'Jammu & Kashmir', label: '01-Jammu & Kashmir', isUtgst: false, aliases: ['jammu and kashmir', 'j&k', 'jk'] },
  { code: '02', name: 'Himachal Pradesh', label: '02-Himachal Pradesh', isUtgst: false, aliases: ['hp'] },
  { code: '03', name: 'Punjab', label: '03-Punjab', isUtgst: false },
  { code: '04', name: 'Chandigarh', label: '04-Chandigarh', isUtgst: true },
  { code: '05', name: 'Uttarakhand', label: '05-Uttarakhand', isUtgst: false, aliases: ['uttaranchal', 'uk'] },
  { code: '06', name: 'Haryana', label: '06-Haryana', isUtgst: false },
  { code: '07', name: 'Delhi', label: '07-Delhi', isUtgst: false, aliases: ['new delhi', 'nct of delhi'] },
  { code: '08', name: 'Rajasthan', label: '08-Rajasthan', isUtgst: false },
  { code: '09', name: 'Uttar Pradesh', label: '09-Uttar Pradesh', isUtgst: false, aliases: ['up'] },
  { code: '10', name: 'Bihar', label: '10-Bihar', isUtgst: false },
  { code: '11', name: 'Sikkim', label: '11-Sikkim', isUtgst: false },
  { code: '12', name: 'Arunachal Pradesh', label: '12-Arunachal Pradesh', isUtgst: false },
  { code: '13', name: 'Nagaland', label: '13-Nagaland', isUtgst: false },
  { code: '14', name: 'Manipur', label: '14-Manipur', isUtgst: false },
  { code: '15', name: 'Mizoram', label: '15-Mizoram', isUtgst: false },
  { code: '16', name: 'Tripura', label: '16-Tripura', isUtgst: false },
  { code: '17', name: 'Meghalaya', label: '17-Meghalaya', isUtgst: false },
  { code: '18', name: 'Assam', label: '18-Assam', isUtgst: false },
  { code: '19', name: 'West Bengal', label: '19-West Bengal', isUtgst: false, aliases: ['wb'] },
  { code: '20', name: 'Jharkhand', label: '20-Jharkhand', isUtgst: false },
  { code: '21', name: 'Odisha', label: '21-Odisha', isUtgst: false, aliases: ['orissa'] },
  { code: '22', name: 'Chhattisgarh', label: '22-Chhattisgarh', isUtgst: false },
  { code: '23', name: 'Madhya Pradesh', label: '23-Madhya Pradesh', isUtgst: false, aliases: ['mp'] },
  { code: '24', name: 'Gujarat', label: '24-Gujarat', isUtgst: false },
  {
    code: '26',
    name: 'Dadra & Nagar Haveli and Daman & Diu',
    label: '26-Dadra & Nagar Haveli and Daman & Diu',
    isUtgst: true,
    aliases: [
      'dadra and nagar haveli and daman and diu',
      'dadra and nagar haveli',
      'dadra & nagar haveli',
      'daman and diu',
      'daman & diu',
      'dnhdd',
    ],
  },
  { code: '27', name: 'Maharashtra', label: '27-Maharashtra', isUtgst: false },
  { code: '29', name: 'Karnataka', label: '29-Karnataka', isUtgst: false },
  { code: '30', name: 'Goa', label: '30-Goa', isUtgst: false },
  { code: '31', name: 'Lakshadweep', label: '31-Lakshadweep', isUtgst: true },
  { code: '32', name: 'Kerala', label: '32-Kerala', isUtgst: false },
  { code: '33', name: 'Tamil Nadu', label: '33-Tamil Nadu', isUtgst: false, aliases: ['tn'] },
  { code: '34', name: 'Puducherry', label: '34-Puducherry', isUtgst: false, aliases: ['pondicherry'] },
  {
    code: '35',
    name: 'Andaman & Nicobar Islands',
    label: '35-Andaman & Nicobar Islands',
    isUtgst: true,
    aliases: ['andaman and nicobar islands', 'andaman and nicobar', 'andaman & nicobar'],
  },
  { code: '36', name: 'Telangana', label: '36-Telangana', isUtgst: false },
  { code: '37', name: 'Andhra Pradesh', label: '37-Andhra Pradesh', isUtgst: false, aliases: ['ap'] },
  { code: '38', name: 'Ladakh', label: '38-Ladakh', isUtgst: true },
  { code: '97', name: 'Other Territory', label: '97-Other Territory', isUtgst: false },
] as const;

/** All GST 2.0 primary/special slabs plus legacy 12% and 28% for historical .vyp / Tally records. */
export const GST_STANDARD_SLABS: readonly number[] = [0, 0.25, 3, 5, 12, 18, 28, 40];

/** Sorted select options (`01-Jammu & Kashmir` first — never `10-Bihar`). */
export const GST_STATE_OPTIONS: ReadonlyArray<{ value: string; label: string; code: string }> =
  GST_STATES.map((s) => ({ value: s.label, label: s.label, code: s.code }));

/** Lookup map by 2-digit code (always index directly by code; avoid iterating with Object.entries). */
export const GST_STATE_BY_CODE: Readonly<Record<string, GstStateEntry>> = Object.fromEntries(
  GST_STATES.map((s) => [s.code, s])
);

/** Legacy code→label map kept for compatibility. Prefer `GST_STATES` when rendering ordered lists. */
export const GST_STATE_MAP: Record<string, string> = Object.fromEntries(
  GST_STATES.map((s) => [s.code, s.label])
);

/** Union Territories without a legislature (subject to CGST + UTGST on intra-UT supplies). */
export const UTGST_STATE_CODES: ReadonlySet<string> = new Set(
  GST_STATES.filter((s) => s.isUtgst).map((s) => s.code)
);

const NORMALIZED_NAME_TO_CODE: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const st of GST_STATES) {
    map[normalizeNameKey(st.name)] = st.code;
    if (st.aliases) {
      for (const alias of st.aliases) {
        map[normalizeNameKey(alias)] = st.code;
      }
    }
  }
  // Legacy code 25 (merged Daman & Diu) maps to 26
  map['daman and diu'] = '26';
  return map;
})();

function normalizeNameKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts a canonical 2-digit Indian GST state code from a GSTIN prefix (first 2 digits).
 * Accepts partial GSTIN input while typing (2+ characters starting with valid state code).
 * Maps legacy code `25` (Daman & Diu) to merged code `26`.
 */
export function extractStateCodeFromGstin(gstin?: string | null): string {
  const clean = String(gstin || '').replace(/\s+/g, '').toUpperCase();
  if (clean.length < 2) return '';
  const prefix = clean.slice(0, 2);
  if (prefix === '25') return '26';
  return GST_STATE_BY_CODE[prefix] ? prefix : '';
}

/**
 * Returns the canonical `"29-Karnataka"` display label from a GSTIN prefix, or `""`.
 */
export function stateLabelFromGstin(gstin?: string | null): string {
  const code = extractStateCodeFromGstin(gstin);
  return code ? GST_STATE_BY_CODE[code].label : '';
}

/**
 * Extracts the 2-digit Indian GST state code from any state string or fallback GSTIN.
 * Handles `"29-Karnataka"`, `"29"`, `"Karnataka"`, `"Jammu and Kashmir"`, `"Orissa"`, etc.
 */
export function resolveIndianStateCode(stateStr?: string | null, gstin?: string | null): string {
  const raw = String(stateStr || '').trim();
  if (raw) {
    const codeMatch = raw.match(/^(\d{2})(?:\b|\s*[-–—])/);
    if (codeMatch) {
      const code = codeMatch[1] === '25' ? '26' : codeMatch[1];
      if (GST_STATE_BY_CODE[code]) return code;
    }
    const stripped = raw.replace(/^\d{1,2}\s*[-–—]\s*/, '').trim();
    const key = normalizeNameKey(stripped);
    if (key && NORMALIZED_NAME_TO_CODE[key]) {
      return NORMALIZED_NAME_TO_CODE[key];
    }
  }
  return extractStateCodeFromGstin(gstin);
}

/**
 * Normalizes any state representation (`"Karnataka"`, `"29"`, `"29-Karnataka"`, `"Jammu and Kashmir"`)
 * to its canonical GST display label (`"29-Karnataka"`). Returns `""` if unknown.
 */
export function normalizeGstState(stateStr?: string | null, fallbackGstin?: string | null): string {
  const code = resolveIndianStateCode(stateStr, fallbackGstin);
  return code ? GST_STATE_BY_CODE[code].label : '';
}

/**
 * Returns true if the given state label, name, or 2-digit code is one of the 5 UTs
 * without a legislature (`04`, `26`, `31`, `35`, `38`), where intra-UT tax is CGST + UTGST.
 */
export function isUtgstState(stateOrCode?: string | null, fallbackGstin?: string | null): boolean {
  const code = resolveIndianStateCode(stateOrCode, fallbackGstin);
  return code ? UTGST_STATE_CODES.has(code) : false;
}

export interface ResolveBillPlaceOfSupplyInput {
  partyGstin?: string | null;
  shipToState?: string | null;
  partyState?: string | null;
  defaultPlaceOfSupply?: string | null;
  companyGstin?: string | null;
  companyState?: string | null;
  autoDetectFromGstin?: boolean;
}

/**
 * Resolves the Place of Supply label for a new Sales / POS / Purchase bill using strict priority:
 *  1. Customer's GSTIN prefix (if auto-detect enabled)
 *  2. Customer's Ship-To state or Party state (normalized)
 *  3. Settings override `defaultPlaceOfSupply` (when not `'auto'` / blank)
 *  4. Active Company state (Company GSTIN prefix → Company Profile state → `'29-Karnataka'`)
 */
export function resolveBillPlaceOfSupply(input: ResolveBillPlaceOfSupplyInput): string {
  const autoDetect = input.autoDetectFromGstin !== false;

  if (autoDetect && input.partyGstin) {
    const fromPartyGstin = stateLabelFromGstin(input.partyGstin);
    if (fromPartyGstin) return fromPartyGstin;
  }

  if (input.shipToState) {
    const fromShipTo = normalizeGstState(input.shipToState);
    if (fromShipTo) return fromShipTo;
  }

  if (input.partyState) {
    const fromPartyState = normalizeGstState(input.partyState);
    if (fromPartyState) return fromPartyState;
  }

  const settingPos = String(input.defaultPlaceOfSupply || '').trim();
  if (settingPos && settingPos.toLowerCase() !== 'auto') {
    const fromSetting = normalizeGstState(settingPos);
    if (fromSetting) return fromSetting;
  }

  if (autoDetect && input.companyGstin) {
    const fromCompGstin = stateLabelFromGstin(input.companyGstin);
    if (fromCompGstin) return fromCompGstin;
  }

  const fromCompany = normalizeGstState(input.companyState, input.companyGstin);
  if (fromCompany) return fromCompany;

  return '29-Karnataka';
}
