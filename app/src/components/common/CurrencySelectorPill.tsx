import React from 'react';
import { Globe } from 'lucide-react';
import { useAppSettingsStore } from '../../store/settings.store';
import {
  formatMultiCurrencyValue,
  getActiveCurrenciesList,
  getBaseCurrencyMeta,
} from '../../utils/currency';
import { ModernSelect } from './ModernSelect';

interface CurrencySelectorPillProps {
  scope: 'sales' | 'purchase' | 'pos';
  selectedCode: string;
  onChangeCode: (code: string) => void;
  amountInBase: number;
  compact?: boolean;
}

export const CurrencySelectorPill: React.FC<CurrencySelectorPillProps> = ({
  scope,
  selectedCode,
  onChangeCode,
  amountInBase,
  compact = false,
}) => {
  const settings = useAppSettingsStore((s) => s.settings);

  if (settings.currency_multi_enabled !== '1') return null;
  if (scope === 'sales' && settings.currency_enable_sales === '0') return null;
  if (scope === 'purchase' && settings.currency_enable_purchase === '0') return null;
  if (scope === 'pos' && settings.currency_enable_pos !== '1') return null;

  const base = getBaseCurrencyMeta(settings);
  const currencies = getActiveCurrenciesList(settings).filter(
    (c) => c.code.toUpperCase() !== base.code.toUpperCase()
  );
  if (currencies.length === 0) return null;

  const activeCode = selectedCode || base.code;
  const isForeign = activeCode.toUpperCase() !== base.code.toUpperCase();

  return (
    <div
      className={`inline-flex items-center gap-2 rounded-lg border border-border bg-card shadow-2xs ${
        compact ? 'px-2 py-1 text-xs' : 'px-2.5 py-1.5 text-xs'
      }`}
    >
      <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
      <ModernSelect
        value={activeCode}
        onChange={(e) => onChangeCode(e.target.value)}
        aria-label="Transaction Currency"
        className="bg-transparent font-bold text-foreground outline-none cursor-pointer"
      >
        <option value={base.code}>
          {base.code} ({base.symbol}) Base
        </option>
        {currencies.map((c) => (
          <option key={c.code} value={c.code}>
            {c.code} ({c.symbol}) @ {Number(c.rateToInr || 1).toFixed(2)}
          </option>
        ))}
      </ModernSelect>
      {isForeign && amountInBase > 0 && (
        <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-mono font-bold border border-blue-200 dark:border-blue-800 whitespace-nowrap">
          {formatMultiCurrencyValue(amountInBase, settings, activeCode)}
        </span>
      )}
    </div>
  );
};
