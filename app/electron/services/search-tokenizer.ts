export interface SearchCandidate {
  name: string;
  code?: string;
  hsn?: string;
  phone?: string;
  gstin?: string;
  address?: string;
  category?: string;
  extra?: string;
}

const UNIT_ALIAS_GROUPS: Record<string, string[]> = {
  g: ['g', 'gm', 'gms', 'gram', 'grams'],
  gm: ['g', 'gm', 'gms', 'gram', 'grams'],
  gms: ['g', 'gm', 'gms', 'gram', 'grams'],
  gram: ['g', 'gm', 'gms', 'gram', 'grams'],
  grams: ['g', 'gm', 'gms', 'gram', 'grams'],
  kg: ['kg', 'kgs', 'kilo', 'kilogram'],
  kgs: ['kg', 'kgs', 'kilo', 'kilogram'],
  ml: ['ml', 'mls'],
  l: ['l', 'lt', 'ltr', 'ltrs', 'litre', 'liter'],
  lt: ['l', 'lt', 'ltr', 'ltrs', 'litre', 'liter'],
  ltr: ['l', 'lt', 'ltr', 'ltrs', 'litre', 'liter'],
  ltrs: ['l', 'lt', 'ltr', 'ltrs', 'litre', 'liter'],
  pc: ['pc', 'pcs', 'piece', 'pieces', 'nos'],
  pcs: ['pc', 'pcs', 'piece', 'pieces', 'nos'],
  nos: ['pc', 'pcs', 'piece', 'pieces', 'nos'],
  pkt: ['pkt', 'pack', 'pac', 'packet'],
  pack: ['pkt', 'pack', 'pac', 'packet'],
  pac: ['pkt', 'pack', 'pac', 'packet'],
};

/**
 * Normalizes text into punctuation-agnostic lowercase alphanumeric tokens.
 * Splits on &, -, /, ., ,, (, ), +, :, ;, ', ", ₹ and whitespace.
 * Preserves 1-character tokens so initials like "G & L" -> ["g", "l"].
 */
export function normalizeTokens(text: string): string[] {
  const cleaned = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097F]+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/).filter(Boolean);
}

/**
 * Expands glued number+unit tokens ("15gm" -> ["15gm", "15", "gm", "15g", "g"])
 * and common unit aliases ("gm" <-> "g", "ltr" <-> "l").
 */
export function expandUnitTokens(tokens: string[]): string[] {
  const out = new Set<string>();
  for (const t of tokens) {
    out.add(t);
    const numUnit = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(t);
    if (numUnit) {
      const [, num, unit] = numUnit;
      out.add(num);
      out.add(unit);
      const aliases = UNIT_ALIAS_GROUPS[unit];
      if (aliases) {
        for (const a of aliases) {
          out.add(a);
          out.add(`${num}${a}`);
        }
      }
    }
    const aliases = UNIT_ALIAS_GROUPS[t];
    if (aliases) {
      for (const a of aliases) out.add(a);
    }
  }
  // Also merge adjacent number + unit pairs ("15" + "g" -> "15g", "15gm")
  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (/^\d+(?:\.\d+)?$/.test(a) && /^[a-z]+$/.test(b)) {
      out.add(`${a}${b}`);
      const aliases = UNIT_ALIAS_GROUPS[b];
      if (aliases) {
        for (const al of aliases) out.add(`${a}${al}`);
      }
    } else if ((a === 'rs' || a === 'inr') && /^\d+(?:\.\d+)?$/.test(b)) {
      out.add(`${a}${b}`);
      out.add(b);
    }
  }
  return Array.from(out);
}

/** Builds a space-free compact key for collapsed initials ("G & L" -> "gl", "Parle-G" -> "parleg"). */
function compactKey(tokens: string[]): string {
  return tokens.join('');
}

/** Builds the acronym/initial-run key from the leading tokens ("M.D.H. Garam Masala" -> "mdhgm"). */
function initialsKey(tokens: string[]): string {
  return tokens.map((t) => t[0] || '').join('');
}

/** Bounded Levenshtein edit distance for lightweight typo tolerance ("britania" -> "Britannia"). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[b.length];
}

function tokenMatchesPrefix(queryTok: string, targetTokens: string[]): boolean {
  for (const tt of targetTokens) {
    if (tt === queryTok || tt.startsWith(queryTok)) return true;
  }
  return false;
}

/**
 * 6-Tier Retail Search Scorer (higher = better, 0 = no match).
 * - Tier 1 (600): Exact barcode / item code / SKU / phone / GSTIN
 * - Tier 2 (500): Literal phrase prefix OR consecutive word-prefix from word 0 ("g l" -> "G & L...")
 * - Tier 3 (400): All query tokens match word-starts in any order ("30 g l" -> "G & L 15gm Rs 30")
 * - Tier 4 (300): Collapsed initials / unit-normalized match ("gl" -> "G & L", "15 g" -> "15gm", "parleg" -> "Parle-G")
 * - Tier 5 (200): Token substring / barcode-tail / phone-tail ("2415" -> "8909106102415", "3210" -> "9876543210")
 * - Tier 6 (100): Bounded typo/fuzzy match ("britania" -> "Britannia")
 *
 * Explicitly avoids false cross-word space-bridging hits like "hangin[g l]ink" for "g l".
 */
export function scoreSearchMatch(candidate: SearchCandidate, rawQuery: string): number {
  const qRaw = String(rawQuery || '').trim().toLowerCase();
  if (!qRaw) return 1;

  const qTokens = normalizeTokens(qRaw);
  const nameRaw = String(candidate.name || '').trim().toLowerCase();
  const codeRaw = String(candidate.code || '').trim().toLowerCase();
  const hsnRaw = String(candidate.hsn || '').trim().toLowerCase();
  const phoneRaw = String(candidate.phone || '').trim().toLowerCase();
  const gstinRaw = String(candidate.gstin || '').trim().toLowerCase();

  // Tier 1: Exact identifier match (barcode, SKU, phone, GSTIN)
  if (
    (codeRaw && codeRaw === qRaw) ||
    (phoneRaw && phoneRaw === qRaw) ||
    (gstinRaw && gstinRaw === qRaw) ||
    (hsnRaw && hsnRaw === qRaw)
  ) {
    return 600;
  }

  // Punctuation-only query (e.g., "&" or "---")
  if (qTokens.length === 0) {
    return nameRaw.includes(qRaw) ? 200 : 0;
  }

  const nameTokens = normalizeTokens(nameRaw);
  const fullText = [
    candidate.name,
    candidate.code,
    candidate.hsn,
    candidate.phone,
    candidate.gstin,
    candidate.address,
    candidate.category,
    candidate.extra,
  ]
    .filter(Boolean)
    .join(' ');
  const allTokens = normalizeTokens(fullText);
  const expandedTarget = expandUnitTokens(allTokens);
  const expandedQuery = expandUnitTokens(qTokens);

  // Tier 2: Literal raw prefix (boosts "g &" on "G & L 15gm Rs 30") OR consecutive word-prefix from word 0
  if (nameRaw.startsWith(qRaw)) {
    return 520;
  }
  if (
    qTokens.length <= nameTokens.length &&
    qTokens.every((qt, idx) => nameTokens[idx] === qt || nameTokens[idx].startsWith(qt))
  ) {
    // Exact full word matches boost slightly over prefix matches
    const exactWordBonus = qTokens.every((qt, idx) => nameTokens[idx] === qt) ? 10 : 0;
    return 500 + exactWordBonus;
  }

  // Tier 3: Every query token matches a word-start in target tokens (any order)
  const allMatchWordStart = qTokens.every((qt) => tokenMatchesPrefix(qt, allTokens));
  if (allMatchWordStart) {
    // Bonus when all tokens appear in the item/party name itself
    const allInName = qTokens.every((qt) => tokenMatchesPrefix(qt, nameTokens));
    // Bonus for consecutive ordered sequence anywhere in nameTokens
    let orderedBonus = 0;
    for (let start = 0; start <= nameTokens.length - qTokens.length; start++) {
      if (qTokens.every((qt, i) => nameTokens[start + i].startsWith(qt))) {
        orderedBonus = 30;
        break;
      }
    }
    return 400 + (allInName ? 40 : 0) + orderedBonus;
  }

  // Tier 4: Collapsed initials / compact string / unit-normalized match ("gl" -> "G & L", "parleg" -> "Parle-G", "15 g" -> "15gm")
  const qCompact = compactKey(qTokens);
  const nameCompact = compactKey(nameTokens);
  const nameInitials = initialsKey(nameTokens);

  // Check unit-normalized multi-token match ("15 g" -> "15gm", "gl 80" -> "G & L 80g")
  const unitAllMatch = qTokens.every((qt) => {
    if (tokenMatchesPrefix(qt, expandedTarget)) return true;
    // Allow 2-3 char collapsed acronym token inside multi-token query (e.g., "gl" in "gl 80")
    if (qt.length >= 2 && qt.length <= 4 && /^[a-z]+$/.test(qt)) {
      if (nameInitials.startsWith(qt)) return true;
      for (let i = 0; i < nameTokens.length - 1; i++) {
        const pair = nameTokens[i] + nameTokens[i + 1];
        if (pair === qt) return true;
        if (i < nameTokens.length - 2 && pair + nameTokens[i + 2] === qt) return true;
      }
    }
    return false;
  });
  if (unitAllMatch) {
    return 340;
  }

  if (qCompact.length >= 2) {
    if (nameCompact.startsWith(qCompact)) return 320;
    if (nameInitials.startsWith(qCompact)) return 310;
    // Check collapsed query against expanded tokens (e.g., "rs30" -> "Rs 30")
    if (expandedQuery.some((eq) => tokenMatchesPrefix(eq, expandedTarget) && eq === qCompact)) {
      return 300;
    }
  }

  // Tier 5: Barcode tail / phone tail / HSN prefix / single-token substring
  if (/^\d{3,}$/.test(qRaw)) {
    if (codeRaw && codeRaw.endsWith(qRaw)) return 260;
    if (phoneRaw && phoneRaw.endsWith(qRaw)) return 260;
    if (codeRaw && codeRaw.includes(qRaw)) return 240;
    if (hsnRaw && hsnRaw.startsWith(qRaw)) return 240;
    if (phoneRaw && phoneRaw.includes(qRaw)) return 230;
  }
  if (qTokens.length === 1 && qTokens[0].length >= 2) {
    const qt = qTokens[0];
    if (allTokens.some((tt) => tt.includes(qt))) {
      return 200;
    }
    if (gstinRaw && gstinRaw.includes(qt)) {
      return 200;
    }
  }

  // Tier 6: Bounded typo/fuzzy fallback (only for single-word queries length >= 4)
  if (qTokens.length === 1 && qTokens[0].length >= 4) {
    const qt = qTokens[0];
    const maxDist = qt.length >= 7 ? 2 : 1;
    for (const tt of nameTokens) {
      if (tt.length < 3) continue;
      if (levenshtein(qt, tt) <= maxDist) return 100;
      if (tt.length > qt.length && levenshtein(qt, tt.slice(0, qt.length)) <= 1) return 90;
    }
  }

  return 0;
}
