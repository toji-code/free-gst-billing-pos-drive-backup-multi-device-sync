export const DEFAULT_PARTY_RULES_KEY = 'default_party_rules_json';

export type DefaultPartyModuleKey =
  | 'sales'
  | 'pos'
  | 'estimates'
  | 'sale_orders'
  | 'delivery_challans'
  | 'sale_returns'
  | 'purchases'
  | 'purchase_orders'
  | 'debit_notes';

export type DefaultPartyChoice =
  | { mode: 'first_asc' }
  | { mode: 'none' }
  | { mode: 'party'; partyId: number };

export type DefaultPartyRulesMap = Partial<Record<DefaultPartyModuleKey, DefaultPartyChoice>>;

export interface DefaultPartyModuleMeta {
  key: DefaultPartyModuleKey;
  label: string;
  partyKind: 'customer' | 'supplier';
}

export const DEFAULT_PARTY_MODULES: DefaultPartyModuleMeta[] = [
  { key: 'sales', label: 'Sale Invoices', partyKind: 'customer' },
  { key: 'pos', label: 'High-Speed POS', partyKind: 'customer' },
  { key: 'estimates', label: 'Estimates / Quotations', partyKind: 'customer' },
  { key: 'sale_orders', label: 'Sale Orders', partyKind: 'customer' },
  { key: 'delivery_challans', label: 'Delivery Challans', partyKind: 'customer' },
  { key: 'sale_returns', label: 'Credit Notes (Sale Return)', partyKind: 'customer' },
  { key: 'purchases', label: 'Purchase Bills', partyKind: 'supplier' },
  { key: 'purchase_orders', label: 'Purchase Orders', partyKind: 'supplier' },
  { key: 'debit_notes', label: 'Debit Notes (Purchase Return)', partyKind: 'supplier' },
];

export interface PartyLike {
  name_id?: number;
  id?: number;
  full_name?: string;
  name?: string;
  name_type?: number;
  phone_number?: string;
  address?: string;
  gstin?: string;
  state?: string;
  amount?: number;
}

export function getDefaultPartyModuleForDocType(txnType: number): DefaultPartyModuleKey {
  switch (txnType) {
    case 101:
      return 'pos';
    case 27:
      return 'estimates';
    case 24:
      return 'sale_orders';
    case 30:
      return 'delivery_challans';
    case 21:
      return 'sale_returns';
    case 2:
      return 'purchases';
    case 28:
      return 'purchase_orders';
    case 23:
      return 'debit_notes';
    default:
      return 'sales';
  }
}

export function parseDefaultPartyRules(rawJson?: string | null): DefaultPartyRulesMap {
  if (!rawJson || typeof rawJson !== 'string') return {};
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: DefaultPartyRulesMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object') continue;
      const obj = v as Record<string, unknown>;
      if (obj.mode === 'none') {
        out[k as DefaultPartyModuleKey] = { mode: 'none' };
      } else if (obj.mode === 'party' && Number.isFinite(Number(obj.partyId)) && Number(obj.partyId) > 0) {
        out[k as DefaultPartyModuleKey] = { mode: 'party', partyId: Number(obj.partyId) };
      } else {
        out[k as DefaultPartyModuleKey] = { mode: 'first_asc' };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function getDefaultPartyRule(
  rules: DefaultPartyRulesMap,
  moduleKey: DefaultPartyModuleKey
): DefaultPartyChoice {
  return rules[moduleKey] ?? { mode: 'first_asc' };
}

function getPartyId(p: PartyLike): number {
  return Number(p.name_id ?? p.id ?? 0);
}

function getPartyName(p: PartyLike): string {
  return String(p.full_name ?? p.name ?? '').trim();
}

function filterPartiesForModule<T extends PartyLike>(
  moduleKey: DefaultPartyModuleKey,
  partiesList: T[]
): T[] {
  const nonSynthetic = partiesList.filter(
    (p) => getPartyName(p).toLowerCase() !== 'cash sale'
  );
  const meta = DEFAULT_PARTY_MODULES.find((m) => m.key === moduleKey);
  if (!meta) return nonSynthetic;
  const targetType = meta.partyKind === 'supplier' ? 2 : 1;
  const typed = nonSynthetic.filter((p) => {
    const t = Number(p.name_type ?? 0);
    // Include explicit matching type (1=Customer, 2=Supplier) or dual/unset (0, 3)
    return t === targetType || t === 3 || t === 0;
  });
  return typed.length > 0 ? typed : nonSynthetic;
}

/**
 * Resolves the default party for a voucher creation module:
 * - mode === 'none'      -> returns null
 * - mode === 'party'     -> matching party by ID (falls back to first_asc if deleted)
 * - mode === 'first_asc' -> top party sorted alphabetically ascending (case-insensitive)
 */
export function getDefaultPartyForModule<T extends PartyLike>(
  moduleKey: DefaultPartyModuleKey,
  partiesList: T[],
  defaultPartyRules?: DefaultPartyRulesMap | string | null
): T | null {
  if (!Array.isArray(partiesList) || partiesList.length === 0) return null;

  const rules =
    typeof defaultPartyRules === 'string'
      ? parseDefaultPartyRules(defaultPartyRules)
      : defaultPartyRules ?? {};
  const choice = getDefaultPartyRule(rules, moduleKey);

  if (choice.mode === 'none') return null;

  if (choice.mode === 'party') {
    const found = partiesList.find((p) => getPartyId(p) === choice.partyId);
    if (found) return found;
  }

  // first_asc (default or deleted-party fallback)
  const candidates = filterPartiesForModule(moduleKey, partiesList);
  if (candidates.length === 0) return null;
  const sorted = [...candidates].sort((a, b) =>
    getPartyName(a).localeCompare(getPartyName(b), undefined, { sensitivity: 'base' })
  );
  return sorted[0] ?? null;
}
