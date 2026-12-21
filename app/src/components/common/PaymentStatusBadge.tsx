import React from 'react';
import { AlertCircle, CheckCircle2, Clock, XCircle } from 'lucide-react';

export type PaymentStatusKind = 'PAID' | 'PARTIAL' | 'UNPAID' | 'CANCELLED';

export function resolvePaymentStatus(
  balanceDue: number,
  received: number,
  txnStatus?: number
): PaymentStatusKind {
  if (txnStatus === 4) return 'CANCELLED';
  const bal = Number(balanceDue) || 0;
  const rec = Number(received) || 0;
  if (bal <= 0.01) return 'PAID';
  if (rec > 0.01) return 'PARTIAL';
  return 'UNPAID';
}

export function getBalanceDueColorClass(balanceDue: number, received: number): string {
  const bal = Number(balanceDue) || 0;
  const rec = Number(received) || 0;
  if (bal <= 0.01) return 'text-emerald-600 dark:text-emerald-400 font-semibold';
  if (rec > 0.01) return 'text-amber-600 dark:text-amber-400 font-semibold';
  return 'text-rose-600 dark:text-rose-400 font-semibold';
}

interface PaymentStatusBadgeProps {
  status: PaymentStatusKind;
  className?: string;
}

export const PaymentStatusBadge: React.FC<PaymentStatusBadgeProps> = ({ status, className = '' }) => {
  if (status === 'PAID') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 whitespace-nowrap ${className}`}
      >
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Paid</span>
      </span>
    );
  }
  if (status === 'PARTIAL') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tracking-wide bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap ${className}`}
      >
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Partial</span>
      </span>
    );
  }
  if (status === 'CANCELLED') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tracking-wide bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 whitespace-nowrap ${className}`}
      >
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>Cancelled</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold tracking-wide bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800 whitespace-nowrap ${className}`}
    >
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      <span>Unpaid</span>
    </span>
  );
};
