import { ForeignCurrencyConfig, SettingsMap } from '../types/settings';
import { DEFAULT_FOREIGN_CURRENCIES, useAppSettingsStore } from '../store/settings.store';

export interface BaseCurrencyOption {
  code: string;
  symbol: string;
  name: string;
  unitName: string;
  subUnitName: string;
  numberSystem: 'indian' | 'international';
}

export const BASE_CURRENCY_OPTIONS: BaseCurrencyOption[] = [
  { code: 'INR', symbol: '₹', name: 'Indian Rupee (INR)', unitName: 'Rupees', subUnitName: 'Paise', numberSystem: 'indian' },
  { code: 'USD', symbol: '$', name: 'US Dollar (USD)', unitName: 'Dollars', subUnitName: 'Cents', numberSystem: 'international' },
  { code: 'EUR', symbol: '€', name: 'Euro (EUR)', unitName: 'Euros', subUnitName: 'Cents', numberSystem: 'international' },
  { code: 'GBP', symbol: '£', name: 'British Pound (GBP)', unitName: 'Pounds', subUnitName: 'Pence', numberSystem: 'international' },
  { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham (AED)', unitName: 'Dirhams', subUnitName: 'Fils', numberSystem: 'international' },
  { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar (SGD)', unitName: 'Dollars', subUnitName: 'Cents', numberSystem: 'international' },
];

export function resolveBaseCurrencyOption(codeOrSymbol?: string): BaseCurrencyOption {
  const raw = String(codeOrSymbol || '').trim();
  const upper = raw.toUpperCase();
  if (upper === 'AED') return BASE_CURRENCY_OPTIONS[4];
  return (
    BASE_CURRENCY_OPTIONS.find((b) => b.code === upper || b.symbol === raw) ||
    BASE_CURRENCY_OPTIONS[0]
  );
}

export function parseForeignCurrencies(rawJson?: string): ForeignCurrencyConfig[] {
  if (!rawJson) return DEFAULT_FOREIGN_CURRENCIES;
  try {
    const parsed = JSON.parse(rawJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // ignore malformed json
  }
  return DEFAULT_FOREIGN_CURRENCIES;
}

export function getActiveCurrenciesList(settings: SettingsMap): ForeignCurrencyConfig[] {
  return parseForeignCurrencies(settings.currency_rates_json).filter((c) => c.isActive !== false);
}

export function getBaseCurrencyMeta(settingsInput?: SettingsMap): {
  code: string;
  symbol: string;
  unitName: string;
  subUnitName: string;
  decimals: number;
  locale: string;
  numberSystem: 'indian' | 'international';
} {
  const settings = settingsInput ?? useAppSettingsStore.getState().settings;
  const rawSym = String(settings.app_currency_symbol || '').trim();
  const rawCode = String(settings.currency_base_code || '').trim().toUpperCase();
  const matchedByCode = rawCode ? BASE_CURRENCY_OPTIONS.find((b) => b.code === rawCode) : undefined;
  const matchedBySym = rawSym ? BASE_CURRENCY_OPTIONS.find((b) => b.symbol === rawSym || (rawSym.toUpperCase() === 'AED' && b.code === 'AED')) : undefined;
  const effectiveOpt =
    (rawSym && matchedBySym && rawSym !== matchedByCode?.symbol ? matchedBySym : matchedByCode || matchedBySym) ||
    BASE_CURRENCY_OPTIONS[0];

  const code = effectiveOpt.code;
  const symbol = rawSym || effectiveOpt.symbol || '₹';
  const rawDec = Number(settings.app_amount_decimals ?? 2);
  const decimals = Number.isFinite(rawDec) ? Math.min(3, Math.max(0, rawDec)) : 2;
  const numberSystem: 'indian' | 'international' =
    settings.app_number_system === 'international' ? 'international' : 'indian';
  const locale = numberSystem === 'international' ? 'en-US' : 'en-IN';
  return {
    code,
    symbol,
    unitName: effectiveOpt.unitName,
    subUnitName: effectiveOpt.subUnitName,
    decimals,
    locale,
    numberSystem,
  };
}

export function getActiveCurrencySymbol(settingsInput?: SettingsMap): string {
  return getBaseCurrencyMeta(settingsInput).symbol;
}

export function useActiveCurrencyMeta() {
  const settings = useAppSettingsStore((s) => s.settings);
  return getBaseCurrencyMeta(settings);
}

export function useActiveCurrencySymbol(): string {
  return useActiveCurrencyMeta().symbol;
}

export function formatCurrency(
  amount: number | undefined | null,
  options?: {
    currencyCode?: string | null;
    symbol?: string;
    decimals?: number;
    rate?: number | null;
    settings?: SettingsMap;
    compact?: boolean;
    includeSpace?: boolean;
  }
): string {
  const num = Number(amount || 0);
  const settings = options?.settings ?? useAppSettingsStore.getState().settings;
  if (
    options?.currencyCode &&
    settings.currency_multi_enabled === '1' &&
    options.currencyCode.toUpperCase() !== getBaseCurrencyMeta(settings).code
  ) {
    return formatMultiCurrencyValue(num, settings, options.currencyCode, options.rate);
  }
  const base = getBaseCurrencyMeta(settings);
  const sym = options?.symbol ?? base.symbol;
  const dec = options?.decimals ?? base.decimals;
  const spacer = options?.includeSpace ? ' ' : '';

  if (options?.compact) {
    const abs = Math.abs(num);
    const sign = num < 0 ? '-' : '';
    if (abs >= 1_00_00_000) return `${sign}${sym}${spacer}${(abs / 1_00_00_000).toFixed(2)}Cr`;
    if (abs >= 1_00_000 && base.numberSystem === 'indian') return `${sign}${sym}${spacer}${(abs / 1_00_000).toFixed(2)}L`;
    if (abs >= 1_000_000 && base.numberSystem === 'international') return `${sign}${sym}${spacer}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}${sym}${spacer}${(abs / 1_000).toFixed(1)}K`;
  }

  return `${sym}${spacer}${num.toLocaleString(base.locale, {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })}`;
}

/**
 * Formats an inventory / line-item quantity using configured `app_qty_decimals` (0, 2, or 3).
 * Keeps integer counts crisp while honoring configured decimal precision for fractional quantities.
 */
export function formatQty(
  qty: number | undefined | null,
  options?: { decimals?: number; settings?: SettingsMap }
): string {
  const num = Number(qty) || 0;
  const settings = options?.settings ?? useAppSettingsStore.getState().settings;
  const rawDec = options?.decimals ?? Number(settings.app_qty_decimals ?? 2);
  const dec = Number.isFinite(rawDec) ? Math.min(3, Math.max(0, Math.round(rawDec))) : 2;
  const numberSystem = settings.app_number_system === 'international' ? 'international' : 'indian';
  const locale = numberSystem === 'international' ? 'en-US' : 'en-IN';
  if (dec === 0) {
    return Math.round(num).toLocaleString(locale, { maximumFractionDigits: 0 });
  }
  const isWhole = Math.abs(num - Math.round(num)) < 1e-9;
  return num.toLocaleString(locale, {
    minimumFractionDigits: isWhole ? 0 : Math.min(dec, 2),
    maximumFractionDigits: dec,
  });
}

export function useBaseCurrency() {
  const settings = useAppSettingsStore((s) => s.settings);
  const meta = getBaseCurrencyMeta(settings);
  return {
    ...meta,
    format: (amount: number | undefined | null, includeSpace = false) =>
      formatCurrency(amount, { settings, includeSpace }),
    formatAmount: (amount: number | undefined | null, overrideDecimals?: number) => {
      const dec = overrideDecimals ?? meta.decimals;
      return (Number(amount) || 0).toLocaleString(meta.locale, {
        minimumFractionDigits: dec,
        maximumFractionDigits: dec,
      });
    },
  };
}

/**
 * Formats a monetary value recorded in base ledger currency.
 * If `foreignCurrencyCode` is specified and differs from base currency, converts using its exchange rate.
 */
export function formatMultiCurrencyValue(
  baseAmount: number,
  settings: SettingsMap,
  foreignCurrencyCode?: string | null,
  customRate?: number | null
): string {
  const num = Number(baseAmount || 0);
  const base = getBaseCurrencyMeta(settings);
  const multiEnabled = settings.currency_multi_enabled === '1';

  if (
    !multiEnabled ||
    !foreignCurrencyCode ||
    foreignCurrencyCode.toUpperCase() === base.code
  ) {
    return `${base.symbol}${num.toLocaleString(base.locale, {
      minimumFractionDigits: base.decimals,
      maximumFractionDigits: base.decimals,
    })}`;
  }

  const list = parseForeignCurrencies(settings.currency_rates_json);
  const target = list.find((c) => c.code.toUpperCase() === foreignCurrencyCode.toUpperCase());
  const rate = customRate && customRate > 0 ? customRate : Number(target?.rateToInr || 1);
  const symbol = target?.symbol || `${foreignCurrencyCode} `;
  const dec = target?.decimals ?? base.decimals;
  const converted = rate > 0 ? num / rate : num;
  const formattedFx = `${symbol}${converted.toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })}`;

  if (settings.currency_display_mode === 'foreign_primary') {
    return formattedFx;
  }

  const formattedBase = `${base.symbol}${num.toLocaleString(base.locale, {
    minimumFractionDigits: base.decimals,
    maximumFractionDigits: base.decimals,
  })}`;

  return `${formattedFx} (${formattedBase})`;
}

const CURRENCY_NOTE_REGEX = /\[Currency:[^\]]+\]\s*/g;

export function extractCurrencyCodeFromNote(notes?: string): string | null {
  const match = String(notes || '').match(/\[Currency:\s*([A-Z]{3})\b/);
  return match ? match[1].toUpperCase() : null;
}

export function stripCurrencyTag(notes?: string): string {
  return String(notes || '').replace(CURRENCY_NOTE_REGEX, '').trim();
}

export function buildCurrencyNoteTag(
  currencyCode: string,
  symbol: string,
  rateToBase: number,
  baseTotal: number,
  baseCode: string
): string {
  if (!currencyCode || currencyCode.toUpperCase() === baseCode.toUpperCase() || rateToBase <= 0) {
    return '';
  }
  const fxTotal = (baseTotal / rateToBase).toFixed(2);
  return `[Currency: ${currencyCode} ${symbol}${fxTotal} @ 1 ${currencyCode} = ${rateToBase.toFixed(2)} ${baseCode}]`;
}
