import React from 'react';
import { Globe } from 'lucide-react';
import { useAppSettingsStore } from '../../store/settings.store';
import {
  formatAmountInMeta,
  getActiveCurrenciesList,
  getBaseCurrencyMeta,
} from '../../utils/currency';
import { ModernSelect } from './ModernSelect';

interface CurrencySelectorPillProps {
  scope: 'sales' | 'purchase' | 'pos';
  selectedCode: string;
  onChangeCode: (code: string) => void;
  amountInBase: number;
  exchangeRate?: number;
  onChangeExchangeRate?: (rate: number) => void;
  compact?: boolean;
}

export const CurrencySelectorPill: React.FC<CurrencySelectorPillProps> = ({
  scope,
  selectedCode,
  onChangeCode,
  amountInBase,
  exchangeRate,
  onChangeExchangeRate,
  compact = false,
}) => {
  const settings = useAppSettingsStore((s) => s.settings);

  const multiEnabled =
    settings.currency_multi_enabled === '1' ||
    (settings as unknown as Record<string, string>).enable_multi_currency === '1';
  if (!multiEnabled) return null;
  if (scope === 'sales' && settings.currency_enable_sales === '0') return null;
  if (scope === 'purchase' && settings.currency_enable_purchase === '0') return null;
  if (scope === 'pos' && settings.currency_enable_pos === '0') return null;

  const base = getBaseCurrencyMeta(settings);
  const currencies = getActiveCurrenciesList(settings);
  if (currencies.length === 0) return null;

  const activeCode = (selectedCode || base.code).toUpperCase();
  const activeForeign = currencies.find((c) => c.code.toUpperCase() === activeCode);
  const isForeign = Boolean(activeForeign && activeCode !== base.code.toUpperCase());
  const effectiveRate =
    exchangeRate && exchangeRate > 0
      ? exchangeRate
      : Number(activeForeign?.rateToInr || 1);

  const fxConvertedAmount =
    isForeign && effectiveRate > 0 ? amountInBase / effectiveRate : amountInBase;
  const fxFormatted = activeForeign
    ? formatAmountInMeta(fxConvertedAmount, {
        symbol: activeForeign.symbol,
        decimals: activeForeign.decimals ?? base.decimals,
        locale: 'en-US',
      })
    : '';
  const baseFormatted = formatAmountInMeta(amountInBase, base);

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <div
        className={`inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-card shadow-2xs ${
          compact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
        }`}
      >
        <Globe className="w-3.5 h-3.5 text-brand-600 dark:text-blue-400 shrink-0" />
        {!compact && (
          <span className="text-[11px] font-semibold text-slate-500 dark:text-muted-foreground whitespace-nowrap">
            Currency:
          </span>
        )}
        <ModernSelect
          value={isForeign ? activeCode : base.code}
          onChange={(e) => onChangeCode(e.target.value)}
          aria-label="Transaction Currency"
          className="bg-transparent font-bold text-slate-900 dark:text-foreground outline-none cursor-pointer h-7 px-1 text-xs"
        >
          <option value={base.code}>
            {base.code} ({base.symbol})
          </option>
          {currencies.map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} ({c.symbol})
            </option>
          ))}
        </ModernSelect>
      </div>

      {isForeign && onChangeExchangeRate && (
        <div className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50/75 dark:bg-blue-950/35 text-xs shadow-2xs">
          <span className="font-semibold text-blue-800 dark:text-blue-300 tabular-nums whitespace-nowrap">
            1 {activeCode} =
          </span>
          <input
            type="number"
            step="0.01"
            min="0.0001"
            aria-label={`Exchange rate from ${activeCode} to ${base.code}`}
            value={effectiveRate}
            onChange={(e) => {
              const next = parseFloat(e.target.value);
              if (Number.isFinite(next) && next > 0) {
                onChangeExchangeRate(next);
              }
            }}
            className="w-20 h-7 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card px-2 text-right font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/15"
          />
          <span className="font-semibold text-blue-800 dark:text-blue-300 whitespace-nowrap">
            {base.code}
          </span>
        </div>
      )}

      {isForeign && !onChangeExchangeRate && (
        <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-mono text-xs font-bold border border-blue-200 dark:border-blue-800 whitespace-nowrap tabular-nums">
          <span>{fxFormatted}</span>
          <span className="text-blue-400">•</span>
          <span>Base {baseFormatted}</span>
        </span>
      )}
    </div>
  );
};
