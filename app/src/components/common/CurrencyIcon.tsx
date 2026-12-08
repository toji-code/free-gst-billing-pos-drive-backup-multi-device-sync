import React from 'react';
import { DollarSign, Euro, IndianRupee, PoundSterling } from 'lucide-react';
import { useActiveCurrencyMeta } from '../../utils/currency';

export interface CurrencyIconProps {
  className?: string;
}

/**
 * Dynamic currency icon synced with the active Base Business Currency setting.
 */
export const CurrencyIcon: React.FC<CurrencyIconProps> = ({ className = 'w-4 h-4' }) => {
  const { code, symbol } = useActiveCurrencyMeta();
  const normCode = String(code || '').trim().toUpperCase();
  const normSym = String(symbol || '').trim();

  if (normCode === 'INR' || normSym === '₹') {
    return <IndianRupee className={className} />;
  }
  if (normCode === 'USD' || normSym === '$') {
    return <DollarSign className={className} />;
  }
  if (normCode === 'EUR' || normSym === '€') {
    return <Euro className={className} />;
  }
  if (normCode === 'GBP' || normSym === '£') {
    return <PoundSterling className={className} />;
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center leading-none font-bold tabular-nums tracking-tight ${className}`}
      style={{ fontSize: normSym.length > 2 ? '0.68em' : '0.88em' }}
    >
      {normSym || normCode}
    </span>
  );
};
