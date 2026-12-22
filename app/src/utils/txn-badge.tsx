import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ClipboardList,
  FileText,
  Receipt,
  RotateCcw,
  ShoppingBag,
  Wallet,
} from 'lucide-react';

export interface TxnBadgeMeta {
  icon: React.ComponentType<{ className?: string }>;
  boxClass: string;
  label: string;
  direction: 'in' | 'out' | 'neutral';
}

export function getTxnBadgeMeta(txnType: number): TxnBadgeMeta {
  switch (Number(txnType)) {
    case 1:
      return {
        icon: FileText,
        boxClass: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20',
        label: 'Sale Invoice',
        direction: 'in',
      };
    case 101:
      return {
        icon: Receipt,
        boxClass: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20',
        label: 'POS Bill',
        direction: 'in',
      };
    case 2:
      return {
        icon: ShoppingBag,
        boxClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20',
        label: 'Purchase Bill',
        direction: 'out',
      };
    case 28:
      return {
        icon: ShoppingBag,
        boxClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20',
        label: 'Purchase Order',
        direction: 'neutral',
      };
    case 3:
      return {
        icon: ArrowDownLeft,
        boxClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20',
        label: 'Payment In',
        direction: 'in',
      };
    case 4:
      return {
        icon: ArrowUpRight,
        boxClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20',
        label: 'Payment Out',
        direction: 'out',
      };
    case 7:
      return {
        icon: Wallet,
        boxClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20',
        label: 'Expense',
        direction: 'out',
      };
    case 21:
      return {
        icon: RotateCcw,
        boxClass: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20',
        label: 'Sale Return',
        direction: 'out',
      };
    case 23:
      return {
        icon: RotateCcw,
        boxClass: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20',
        label: 'Purchase Return',
        direction: 'in',
      };
    default:
      return {
        icon: ClipboardList,
        boxClass: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20',
        label: 'Voucher',
        direction: 'neutral',
      };
  }
}

export function formatShortTxnDate(raw?: string): string {
  if (!raw) return '—';
  const ymd = String(raw).slice(0, 10);
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return raw;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
