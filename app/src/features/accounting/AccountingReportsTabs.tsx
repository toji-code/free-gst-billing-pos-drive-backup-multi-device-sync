import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Landmark,
  ShieldCheck,
  Search,
  Save,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Columns,
  AlignJustify,
} from 'lucide-react';
import { useLedgerStore } from '../../store/ledger.store';
import { ChartOfAccount } from '../../types/ledger';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { toLocalYMD } from '../../utils/date';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface StatementsTabProps {
  onDrillAccount: (accountId: number) => void;
  startDate: string;
  endDate: string;
  layout?: 'horizontal' | 'vertical';
  onLayoutChange?: (next: 'horizontal' | 'vertical') => void;
}

const fmtINR = (val: number) =>
  `${getActiveCurrencySymbol()}${Math.abs(Number(val) || 0).toLocaleString(getBaseCurrencyMeta().locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}${val < 0 ? ' (Dr/Loss)' : ''}`;

export const ProfitAndLossTab: React.FC<StatementsTabProps> = ({
  onDrillAccount,
  layout: propLayout,
  onLayoutChange,
}) => {
  useActiveCurrencySymbol();
  const { financialStatements, accounts } = useLedgerStore();
  const [localLayout, setLocalLayout] = useState<'horizontal' | 'vertical'>('horizontal');
  const layout = propLayout ?? localLayout;
  const setLayout = onLayoutChange ?? setLocalLayout;

  const drillByCode = (code: string, fallbackId: number) => {
    const match = accounts.find((a) => a.account_code === code);
    onDrillAccount(match ? match.account_id : fallbackId);
  };

  if (!financialStatements) {
    return <div className="p-8 text-center text-xs text-muted-foreground">Loading Profit &amp; Loss Statement...</div>;
  }

  const { tradingAccount: tr, profitAndLoss: pl } = financialStatements;
  const totalTradingSide = Math.max(
    tr.openingStock + tr.purchasesNet + tr.directExpenses + Math.max(0, tr.grossProfit),
    tr.salesNet + tr.directIncomes + tr.closingStock + Math.max(0, -tr.grossProfit)
  );
  const totalPnlSide = Math.max(
    Math.max(0, -tr.grossProfit) + pl.totalIndirectExpense + Math.max(0, pl.netProfit),
    Math.max(0, tr.grossProfit) + pl.totalIndirectIncome + Math.max(0, -pl.netProfit)
  );

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground">
            Trading &amp; Profit &amp; Loss Account ({financialStatements.startDate} to {financialStatements.endDate})
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Click any ledger line item to drill straight down into its General Ledger statement
          </p>
        </div>
        <div className="inline-flex bg-secondary/60 p-1 rounded-xl border border-border text-xs font-semibold">
          <button
            type="button"
            onClick={() => setLayout('horizontal')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              layout === 'horizontal' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Columns className="w-3.5 h-3.5" />
            Horizontal T-Format (Tally)
          </button>
          <button
            type="button"
            onClick={() => setLayout('vertical')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              layout === 'vertical' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <AlignJustify className="w-3.5 h-3.5" />
            Vertical Schedule III
          </button>
        </div>
      </div>

      {layout === 'horizontal' ? (
        <div className="space-y-5">
          {/* Trading Account T-Format */}
          <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs">
            <div className="px-4 py-2.5 bg-secondary/50 border-b border-border text-xs font-bold uppercase tracking-wider text-foreground">
              Part I — Trading Account
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border text-xs">
              {/* Debit Side (Particulars Dr) */}
              <div className="divide-y divide-border/50">
                <div className="px-4 py-2 bg-secondary/20 font-bold text-[10px] uppercase text-muted-foreground flex justify-between">
                  <span>Particulars (Dr.)</span>
                  <span>Amount ({getActiveCurrencySymbol()})</span>
                </div>
                <div onClick={() => drillByCode('1040', 4)} className="px-4 py-2.5 flex justify-between hover:bg-primary/5 cursor-pointer">
                  <span>To Opening Stock</span>
                  <span className="font-mono font-semibold">{fmtINR(tr.openingStock)}</span>
                </div>
                <div onClick={() => drillByCode('5010', 12)} className="px-4 py-2.5 flex justify-between hover:bg-primary/5 cursor-pointer">
                  <span>To Purchases (Net of Returns)</span>
                  <span className="font-mono font-semibold">{fmtINR(tr.purchasesNet)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between">
                  <span>To Direct Expenses</span>
                  <span className="font-mono font-semibold">{fmtINR(tr.directExpenses)}</span>
                </div>
                {tr.grossProfit >= 0 && (
                  <div className="px-4 py-2.5 flex justify-between bg-emerald-500/5 font-bold text-emerald-600 dark:text-emerald-400">
                    <span>To Gross Profit c/d</span>
                    <span className="font-mono">{fmtINR(tr.grossProfit)}</span>
                  </div>
                )}
                <div className="px-4 py-2.5 bg-secondary/30 font-bold flex justify-between font-mono">
                  <span>TOTAL</span>
                  <span>{fmtINR(totalTradingSide)}</span>
                </div>
              </div>

              {/* Credit Side (Particulars Cr) */}
              <div className="divide-y divide-border/50">
                <div className="px-4 py-2 bg-secondary/20 font-bold text-[10px] uppercase text-muted-foreground flex justify-between">
                  <span>Particulars (Cr.)</span>
                  <span>Amount ({getActiveCurrencySymbol()})</span>
                </div>
                <div onClick={() => drillByCode('4010', 10)} className="px-4 py-2.5 flex justify-between hover:bg-primary/5 cursor-pointer">
                  <span>By Sales Accounts (Net of Returns)</span>
                  <span className="font-mono font-semibold">{fmtINR(tr.salesNet)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between">
                  <span>By Direct Incomes</span>
                  <span className="font-mono font-semibold">{fmtINR(tr.directIncomes)}</span>
                </div>
                <div onClick={() => drillByCode('1040', 4)} className="px-4 py-2.5 flex justify-between hover:bg-primary/5 cursor-pointer">
                  <span>By Closing Stock (Godown Valuation)</span>
                  <span className="font-mono font-semibold">{fmtINR(tr.closingStock)}</span>
                </div>
                {tr.grossProfit < 0 && (
                  <div className="px-4 py-2.5 flex justify-between bg-rose-500/5 font-bold text-rose-500">
                    <span>By Gross Loss c/d</span>
                    <span className="font-mono">{fmtINR(-tr.grossProfit)}</span>
                  </div>
                )}
                <div className="px-4 py-2.5 bg-secondary/30 font-bold flex justify-between font-mono">
                  <span>TOTAL</span>
                  <span>{fmtINR(totalTradingSide)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Profit & Loss T-Format */}
          <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs">
            <div className="px-4 py-2.5 bg-secondary/50 border-b border-border text-xs font-bold uppercase tracking-wider text-foreground">
              Part II — Profit &amp; Loss Account
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border text-xs">
              <div className="divide-y divide-border/50">
                <div className="px-4 py-2 bg-secondary/20 font-bold text-[10px] uppercase text-muted-foreground flex justify-between">
                  <span>Expenses (Dr.)</span>
                  <span>Amount ({getActiveCurrencySymbol()})</span>
                </div>
                {tr.grossProfit < 0 && (
                  <div className="px-4 py-2.5 flex justify-between text-rose-500 font-semibold">
                    <span>To Gross Loss b/d</span>
                    <span className="font-mono">{fmtINR(-tr.grossProfit)}</span>
                  </div>
                )}
                {pl.indirectExpenses.length === 0 ? (
                  <div className="px-4 py-3 text-muted-foreground">No indirect expenses recorded in period.</div>
                ) : (
                  pl.indirectExpenses.map((e, idx) => (
                    <div
                      key={idx}
                      onClick={() => e.account_id && onDrillAccount(e.account_id)}
                      className={`px-4 py-2.5 flex justify-between ${e.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}`}
                    >
                      <span className="flex items-center gap-1">
                        To {e.label}
                        {e.account_id && <ExternalLink className="w-3 h-3 text-primary opacity-60" />}
                      </span>
                      <span className="font-mono font-semibold">{fmtINR(e.amount)}</span>
                    </div>
                  ))
                )}
                {pl.netProfit >= 0 && (
                  <div className="px-4 py-2.5 flex justify-between bg-emerald-500/10 font-bold text-emerald-600 dark:text-emerald-400">
                    <span>To Net Profit (Transferred to Capital A/c)</span>
                    <span className="font-mono">{fmtINR(pl.netProfit)}</span>
                  </div>
                )}
                <div className="px-4 py-2.5 bg-secondary/30 font-bold flex justify-between font-mono">
                  <span>TOTAL</span>
                  <span>{fmtINR(totalPnlSide)}</span>
                </div>
              </div>

              <div className="divide-y divide-border/50">
                <div className="px-4 py-2 bg-secondary/20 font-bold text-[10px] uppercase text-muted-foreground flex justify-between">
                  <span>Incomes (Cr.)</span>
                  <span>Amount ({getActiveCurrencySymbol()})</span>
                </div>
                {tr.grossProfit >= 0 && (
                  <div className="px-4 py-2.5 flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                    <span>By Gross Profit b/d</span>
                    <span className="font-mono">{fmtINR(tr.grossProfit)}</span>
                  </div>
                )}
                {pl.indirectIncomes.map((inc, idx) => (
                  <div
                    key={idx}
                    onClick={() => inc.account_id && onDrillAccount(inc.account_id)}
                    className={`px-4 py-2.5 flex justify-between ${inc.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}`}
                  >
                    <span className="flex items-center gap-1">
                      By {inc.label}
                      {inc.account_id && <ExternalLink className="w-3 h-3 text-primary opacity-60" />}
                    </span>
                    <span className="font-mono font-semibold">{fmtINR(inc.amount)}</span>
                  </div>
                ))}
                {pl.netProfit < 0 && (
                  <div className="px-4 py-2.5 flex justify-between bg-rose-500/10 font-bold text-rose-500">
                    <span>By Net Loss (Transferred to Capital A/c)</span>
                    <span className="font-mono">{fmtINR(-pl.netProfit)}</span>
                  </div>
                )}
                <div className="px-4 py-2.5 bg-secondary/30 font-bold flex justify-between font-mono">
                  <span>TOTAL</span>
                  <span>{fmtINR(totalPnlSide)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs text-xs">
          <table className="w-full text-left border-collapse">
            <thead className="bg-secondary/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
              <tr>
                <th className="py-3 px-4">Schedule III Statement Line</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4 text-right">Amount ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              <tr onClick={() => drillByCode('4010', 10)} className="hover:bg-primary/5 cursor-pointer font-semibold">
                <td className="py-2.5 px-4">I. Revenue from Operations (Sales Net)</td>
                <td className="py-2.5 px-4 text-muted-foreground">Direct Income</td>
                <td className="py-2.5 px-4 text-right font-mono">{fmtINR(tr.salesNet)}</td>
              </tr>
              <tr>
                <td className="py-2.5 px-4">II. Other Income (Direct &amp; Indirect)</td>
                <td className="py-2.5 px-4 text-muted-foreground">Other Income</td>
                <td className="py-2.5 px-4 text-right font-mono">{fmtINR(tr.directIncomes + pl.totalIndirectIncome)}</td>
              </tr>
              <tr className="bg-secondary/20 font-bold">
                <td className="py-2.5 px-4">III. Total Income (I + II)</td>
                <td className="py-2.5 px-4"></td>
                <td className="py-2.5 px-4 text-right font-mono">
                  {fmtINR(tr.salesNet + tr.directIncomes + pl.totalIndirectIncome)}
                </td>
              </tr>
              <tr onClick={() => drillByCode('5010', 12)} className="hover:bg-primary/5 cursor-pointer">
                <td className="py-2.5 px-4">Cost of Goods Sold (Op Stock + Purchases - Cl Stock)</td>
                <td className="py-2.5 px-4 text-muted-foreground">COGS</td>
                <td className="py-2.5 px-4 text-right font-mono">{fmtINR(tr.cogs)}</td>
              </tr>
              <tr className="bg-emerald-500/5 font-semibold text-emerald-700 dark:text-emerald-400">
                <td className="py-2.5 px-4">Gross Profit ({tr.grossMarginPercent.toFixed(1)}% Margin)</td>
                <td className="py-2.5 px-4">Trading Profit</td>
                <td className="py-2.5 px-4 text-right font-mono">{fmtINR(tr.grossProfit)}</td>
              </tr>
              {pl.indirectExpenses.map((e, idx) => (
                <tr
                  key={idx}
                  onClick={() => e.account_id && onDrillAccount(e.account_id)}
                  className={e.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}
                >
                  <td className="py-2.5 px-4 pl-8">{e.label}</td>
                  <td className="py-2.5 px-4 text-muted-foreground">Indirect Expense</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtINR(e.amount)}</td>
                </tr>
              ))}
              <tr
                className={`font-bold text-sm ${
                  pl.netProfit >= 0
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                    : 'bg-rose-500/10 text-rose-500'
                }`}
              >
                <td className="py-3 px-4">Net Profit / (Loss) for the Period ({pl.netMarginPercent.toFixed(1)}%)</td>
                <td className="py-3 px-4">Bottom Line</td>
                <td className="py-3 px-4 text-right font-mono">{fmtINR(pl.netProfit)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const BalanceSheetTab: React.FC<StatementsTabProps> = ({
  onDrillAccount,
  layout: propLayout,
  onLayoutChange,
}) => {
  useActiveCurrencySymbol();
  const { financialStatements } = useLedgerStore();
  const [localLayout, setLocalLayout] = useState<'horizontal' | 'vertical'>('horizontal');
  const layout = propLayout ?? localLayout;
  const setLayout = onLayoutChange ?? setLocalLayout;

  if (!financialStatements) {
    return <div className="p-8 text-center text-xs text-muted-foreground">Loading Balance Sheet...</div>;
  }

  const { balanceSheet: bs, endDate } = financialStatements;
  const { liabilitiesAndEquity: le, assets: as } = bs;

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Balance Sheet As Of {endDate}</h3>
            <p className="text-[11px] text-muted-foreground">
              Live Schedule III financial position synced with Inventory, Receivables, Payables &amp; Cash/Bank
            </p>
          </div>
          {bs.isBalanced ? (
            <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Assets = Liabilities + Equity
            </Badge>
          ) : (
            <Badge className="bg-rose-500/10 text-rose-500 border border-rose-500/20 gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Diff: {fmtINR(bs.difference)}
            </Badge>
          )}
        </div>

        <div className="inline-flex bg-secondary/60 p-1 rounded-xl border border-border text-xs font-semibold">
          <button
            type="button"
            onClick={() => setLayout('horizontal')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              layout === 'horizontal' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Columns className="w-3.5 h-3.5" />
            Horizontal T-Format
          </button>
          <button
            type="button"
            onClick={() => setLayout('vertical')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${
              layout === 'vertical' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <AlignJustify className="w-3.5 h-3.5" />
            Vertical Schedule III
          </button>
        </div>
      </div>

      {layout === 'horizontal' ? (
        <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border text-xs">
          {/* Liabilities & Equity Left */}
          <div className="divide-y divide-border/50">
            <div className="px-4 py-2.5 bg-secondary/50 font-bold text-[11px] uppercase tracking-wider flex justify-between">
              <span>Capital &amp; Liabilities</span>
              <span>Amount ({getActiveCurrencySymbol()})</span>
            </div>
            <div className="px-4 py-1.5 bg-secondary/20 text-[10px] font-bold uppercase text-primary">
              1. Shareholders&apos; / Owner&apos;s Funds
            </div>
            {le.capitalAndReserves.map((item, idx) => (
              <div
                key={idx}
                onClick={() => item.account_id && onDrillAccount(item.account_id)}
                className={`px-4 py-2.5 flex justify-between ${item.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}`}
              >
                <span>{item.label}</span>
                <span className="font-mono font-semibold">{fmtINR(item.amount)}</span>
              </div>
            ))}
            <div className="px-4 py-1.5 bg-secondary/20 text-[10px] font-bold uppercase text-primary">
              2. Non-Current Liabilities &amp; Borrowings
            </div>
            {le.nonCurrentLiabilities.map((item, idx) => (
              <div key={idx} className="px-4 py-2.5 flex justify-between">
                <span>{item.label}</span>
                <span className="font-mono font-semibold">{fmtINR(item.amount)}</span>
              </div>
            ))}
            <div className="px-4 py-1.5 bg-secondary/20 text-[10px] font-bold uppercase text-primary">
              3. Current Liabilities &amp; Provisions
            </div>
            {le.currentLiabilities.map((item, idx) => (
              <div
                key={idx}
                onClick={() => item.account_id && onDrillAccount(item.account_id)}
                className={`px-4 py-2.5 flex justify-between ${item.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}`}
              >
                <span>{item.label}</span>
                <span className="font-mono font-semibold">{fmtINR(item.amount)}</span>
              </div>
            ))}
            <div className="px-4 py-3 bg-primary/10 font-bold flex justify-between font-mono text-sm">
              <span>TOTAL LIABILITIES &amp; EQUITY</span>
              <span>{fmtINR(le.totalLiabilitiesAndEquity)}</span>
            </div>
          </div>

          {/* Assets Right */}
          <div className="divide-y divide-border/50">
            <div className="px-4 py-2.5 bg-secondary/50 font-bold text-[11px] uppercase tracking-wider flex justify-between">
              <span>Assets</span>
              <span>Amount ({getActiveCurrencySymbol()})</span>
            </div>
            <div className="px-4 py-1.5 bg-secondary/20 text-[10px] font-bold uppercase text-primary">
              1. Non-Current / Fixed Assets
            </div>
            {as.fixedAssets.map((item, idx) => (
              <div
                key={idx}
                onClick={() => item.account_id && onDrillAccount(item.account_id)}
                className={`px-4 py-2.5 flex justify-between ${item.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}`}
              >
                <span>{item.label}</span>
                <span className="font-mono font-semibold">{fmtINR(item.amount)}</span>
              </div>
            ))}
            <div className="px-4 py-1.5 bg-secondary/20 text-[10px] font-bold uppercase text-primary">
              2. Current Assets
            </div>
            {as.currentAssets.map((item, idx) => (
              <div
                key={idx}
                onClick={() => item.account_id && onDrillAccount(item.account_id)}
                className={`px-4 py-2.5 flex justify-between ${item.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}`}
              >
                <span>{item.label}</span>
                <span className="font-mono font-semibold">{fmtINR(item.amount)}</span>
              </div>
            ))}
            <div className="px-4 py-3 bg-emerald-500/10 font-bold flex justify-between font-mono text-sm text-emerald-700 dark:text-emerald-400">
              <span>TOTAL ASSETS</span>
              <span>{fmtINR(as.totalAssets)}</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs text-xs">
          <table className="w-full text-left border-collapse">
            <thead className="bg-secondary/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
              <tr>
                <th className="py-3 px-4">Schedule III Particulars</th>
                <th className="py-3 px-4">Head</th>
                <th className="py-3 px-4 text-right">Amount ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              <tr className="bg-secondary/30 font-bold">
                <td colSpan={3} className="py-2 px-4">I. EQUITY AND LIABILITIES</td>
              </tr>
              {[...le.capitalAndReserves, ...le.nonCurrentLiabilities, ...le.currentLiabilities].map((it, idx) => (
                <tr
                  key={`le-${idx}`}
                  onClick={() => it.account_id && onDrillAccount(it.account_id)}
                  className={it.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}
                >
                  <td className="py-2.5 px-4 pl-8">{it.label}</td>
                  <td className="py-2.5 px-4 text-muted-foreground">{it.group}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold">{fmtINR(it.amount)}</td>
                </tr>
              ))}
              <tr className="bg-primary/10 font-bold">
                <td className="py-2.5 px-4">TOTAL EQUITY &amp; LIABILITIES</td>
                <td></td>
                <td className="py-2.5 px-4 text-right font-mono">{fmtINR(le.totalLiabilitiesAndEquity)}</td>
              </tr>
              <tr className="bg-secondary/30 font-bold">
                <td colSpan={3} className="py-2 px-4">II. ASSETS</td>
              </tr>
              {[...as.fixedAssets, ...as.currentAssets].map((it, idx) => (
                <tr
                  key={`as-${idx}`}
                  onClick={() => it.account_id && onDrillAccount(it.account_id)}
                  className={it.account_id ? 'hover:bg-primary/5 cursor-pointer' : ''}
                >
                  <td className="py-2.5 px-4 pl-8">{it.label}</td>
                  <td className="py-2.5 px-4 text-muted-foreground">{it.group}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold">{fmtINR(it.amount)}</td>
                </tr>
              ))}
              <tr className="bg-emerald-500/10 font-bold text-emerald-700 dark:text-emerald-400">
                <td className="py-2.5 px-4">TOTAL ASSETS</td>
                <td></td>
                <td className="py-2.5 px-4 text-right font-mono">{fmtINR(as.totalAssets)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

interface BankReconciliationTabProps {
  accounts: ChartOfAccount[];
  selectedBankCoaId?: number;
  onSelectedBankCoaIdChange?: (id: number) => void;
  asOfDate?: string;
  onAsOfDateChange?: (d: string) => void;
}

export const BankReconciliationTab: React.FC<BankReconciliationTabProps> = ({
  accounts,
  selectedBankCoaId: propBankId,
  onSelectedBankCoaIdChange,
  asOfDate: propAsOfDate,
  onAsOfDateChange,
}) => {
  useActiveCurrencySymbol();
  const { bankReconciliation, loadBankReconciliation, reconcileBankLines, loading } = useLedgerStore();

  const bankLedgers = useMemo(
    () =>
      accounts.filter(
        (a) =>
          a.account_group === 'Bank Accounts' ||
          a.account_group === 'Cash-in-Hand' ||
          a.account_code.startsWith('101') ||
          a.account_code.startsWith('102')
      ),
    [accounts]
  );

  const [localBankCoaId, setLocalBankCoaId] = useState<number>(bankLedgers[0]?.account_id || 2);
  const [localAsOfDate, setLocalAsOfDate] = useState<string>(toLocalYMD(new Date()));
  const selectedBankCoaId = propBankId ?? localBankCoaId;
  const setSelectedBankCoaId = onSelectedBankCoaIdChange ?? setLocalBankCoaId;
  const asOfDate = propAsOfDate ?? localAsOfDate;
  const setAsOfDate = onAsOfDateChange ?? setLocalAsOfDate;
  const [draftDates, setDraftDates] = useState<Record<number, string>>({});
  const [draftRefs, setDraftRefs] = useState<Record<number, string>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (selectedBankCoaId) {
      loadBankReconciliation(selectedBankCoaId, asOfDate);
    }
  }, [selectedBankCoaId, asOfDate, loadBankReconciliation]);

  useEffect(() => {
    if (!bankReconciliation) return;
    const dMap: Record<number, string> = {};
    const rMap: Record<number, string> = {};
    for (const l of bankReconciliation.lines) {
      dMap[l.line_id] = l.reconciled_date || '';
      rMap[l.line_id] = l.bank_ref_no || '';
    }
    setDraftDates(dMap);
    setDraftRefs(rMap);
  }, [bankReconciliation]);

  const handleSaveBRS = async () => {
    if (!bankReconciliation) return;
    const updates = bankReconciliation.lines.map((l) => ({
      line_id: l.line_id,
      reconciled_date: draftDates[l.line_id] ? draftDates[l.line_id] : null,
      bank_ref_no: draftRefs[l.line_id] || '',
    }));
    const ok = await reconcileBankLines(updates);
    if (ok) {
      await loadBankReconciliation(selectedBankCoaId, asOfDate);
      setSavedNotice('Bank Reconciliation dates saved & logged in Audit Trail.');
      setTimeout(() => setSavedNotice(null), 3500);
    }
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">
              Bank / Cash Ledger
            </label>
            <ModernSelect
              value={selectedBankCoaId}
              onChange={(e) => setSelectedBankCoaId(Number(e.target.value))}
              className="h-9 px-3 rounded-lg bg-secondary border border-border font-semibold text-foreground"
            >
              {bankLedgers.map((b) => (
                <option key={b.account_id} value={b.account_id}>
                  [{b.account_code}] {b.account_name}
                </option>
              ))}
            </ModernSelect>
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase text-muted-foreground block mb-1">
              Reconciliation Statement Date
            </label>
            <CalendarDatePicker value={asOfDate} onChange={setAsOfDate} variant="form" />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {savedNotice && (
            <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{savedNotice}</span>
          )}
          <Button size="sm" onClick={handleSaveBRS} disabled={loading || !bankReconciliation} className="gap-1.5">
            <Save className="w-3.5 h-3.5" />
            Save Reconciliation Dates
          </Button>
        </div>
      </div>

      {bankReconciliation && (
        <>
          {/* Live BRS Reconciliation Bridge Box */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="bg-card border border-border rounded-xl p-4">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Balance as per Company Books
              </span>
              <span className="text-lg font-bold font-mono text-foreground">{fmtINR(bankReconciliation.bookBalance)}</span>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Less: Uncleared Deposits (Dr.)
              </span>
              <span className="text-lg font-bold font-mono text-amber-600">
                {fmtINR(bankReconciliation.unclearedDeposits)}
              </span>
            </div>
            <div className="bg-card border border-border rounded-xl p-4">
              <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                Add: Cheques Issued Not Cleared (Cr.)
              </span>
              <span className="text-lg font-bold font-mono text-blue-600">
                {fmtINR(bankReconciliation.unclearedWithdrawals)}
              </span>
            </div>
            <div className="bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-4">
              <span className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400 block">
                Balance as per Bank Statement
              </span>
              <span className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400">
                {fmtINR(bankReconciliation.bankStatementBalance)}
              </span>
            </div>
          </div>

          <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-secondary/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-3 px-4">Voucher Date</th>
                  <th className="py-3 px-4">Voucher #</th>
                  <th className="py-3 px-4">Contra Particulars</th>
                  <th className="py-3 px-4 text-right">Deposit (Dr)</th>
                  <th className="py-3 px-4 text-right">Withdrawal (Cr)</th>
                  <th className="py-3 px-4">Bank Ref / UTR #</th>
                  <th className="py-3 px-4">Bank Clearance Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {bankReconciliation.lines.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-muted-foreground">
                      <Landmark className="w-8 h-8 mx-auto mb-2 opacity-30" />
                      No bank journal entries found for this ledger up to {asOfDate}.
                    </td>
                  </tr>
                ) : (
                  bankReconciliation.lines.map((line) => (
                    <tr key={line.line_id} className="hover:bg-secondary/20">
                      <td className="py-2.5 px-4 font-mono">{line.entry_date}</td>
                      <td className="py-2.5 px-4 font-mono font-bold text-primary">{line.entry_number}</td>
                      <td className="py-2.5 px-4">{line.contra_particulars}</td>
                      <td className="py-2.5 px-4 text-right font-mono text-emerald-600">
                        {line.debit_amount > 0 ? fmtINR(line.debit_amount) : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-rose-500">
                        {line.credit_amount > 0 ? fmtINR(line.credit_amount) : '—'}
                      </td>
                      <td className="py-2 px-4">
                        <input
                          type="text"
                          value={draftRefs[line.line_id] || ''}
                          onChange={(e) => setDraftRefs({ ...draftRefs, [line.line_id]: e.target.value })}
                          placeholder="UTR / Chq #"
                          className="w-32 px-2 py-1 rounded bg-secondary border border-border font-mono text-xs"
                        />
                      </td>
                      <td className="py-2 px-4">
                        <div className="flex items-center gap-1.5">
                          <div className="w-36">
                            <CalendarDatePicker
                              value={draftDates[line.line_id] || ''}
                              onChange={(d) => setDraftDates({ ...draftDates, [line.line_id]: d })}
                              variant="form"
                            />
                          </div>
                          {!draftDates[line.line_id] && (
                            <button
                              type="button"
                              onClick={() => setDraftDates({ ...draftDates, [line.line_id]: line.entry_date })}
                              className="text-[10px] px-2 py-1 rounded bg-emerald-500/10 text-emerald-600 font-semibold hover:bg-emerald-500/20"
                            >
                              Match
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};

interface AuditAndTaxTabProps {
  search?: string;
  onSearchChange?: (q: string) => void;
  actionFilter?: string;
  onActionFilterChange?: (a: string) => void;
}

export const AuditAndTaxTab: React.FC<AuditAndTaxTabProps> = ({
  search: propSearch,
  onSearchChange,
  actionFilter: propAction,
  onActionFilterChange,
}) => {
  useActiveCurrencySymbol();
  const { auditLogs, financialStatements, loadAuditLogs } = useLedgerStore();
  const [localSearch, setLocalSearch] = useState('');
  const [localActionFilter, setLocalActionFilter] = useState('ALL');
  const search = propSearch ?? localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;
  const actionFilter = propAction ?? localActionFilter;
  const setActionFilter = onActionFilterChange ?? setLocalActionFilter;
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    loadAuditLogs({ search, action: actionFilter });
  }, [search, actionFilter, loadAuditLogs]);

  const tax = financialStatements?.taxSummary;

  return (
    <div className="p-6 space-y-5">
      {/* GST & TDS Statutory Summary Strip */}
      {tax && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <div className="bg-card border border-border rounded-xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">Output GST Liability</span>
            <span className="text-base font-bold font-mono text-rose-500">{fmtINR(tax.totalOutputGst)}</span>
            <span className="text-[10px] text-muted-foreground block font-mono">
              C:{tax.outputCgst.toFixed(0)} S:{tax.outputSgst.toFixed(0)} I:{tax.outputIgst.toFixed(0)}
            </span>
          </div>
          <div className="bg-card border border-border rounded-xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">Input Tax Credit (ITC)</span>
            <span className="text-base font-bold font-mono text-emerald-600">{fmtINR(tax.totalInputGst)}</span>
            <span className="text-[10px] text-muted-foreground block font-mono">
              C:{tax.inputCgst.toFixed(0)} S:{tax.inputSgst.toFixed(0)} I:{tax.inputIgst.toFixed(0)}
            </span>
          </div>
          <div className="bg-card border border-border rounded-xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">Net GST Payable / (Credit)</span>
            <span
              className={`text-base font-bold font-mono ${
                tax.netGstPayable >= 0 ? 'text-amber-600' : 'text-emerald-600'
              }`}
            >
              {fmtINR(tax.netGstPayable)}
            </span>
          </div>
          <div className="bg-card border border-border rounded-xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">TDS / TCS Payable</span>
            <span className="text-base font-bold font-mono text-foreground">{fmtINR(tax.tdsPayable)}</span>
          </div>
          <div className="bg-card border border-border rounded-xl p-3.5">
            <span className="text-[10px] uppercase font-bold text-muted-foreground block">TDS / TCS Receivable</span>
            <span className="text-base font-bold font-mono text-foreground">{fmtINR(tax.tdsReceivable)}</span>
          </div>
        </div>
      )}

      {/* MCA Statutory Edit Log Header & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-xl p-3.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-primary" />
          <span className="text-xs font-bold text-foreground">
            MCA Statutory Edit Log &amp; Audit Trail ({auditLogs.length})
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-60">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search voucher # or user..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-secondary border border-border"
            />
          </div>
          <ModernSelect
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-8 px-2.5 text-xs rounded-lg bg-secondary border border-border"
          >
            <option value="ALL">All Actions</option>
            <option value="CREATED">CREATED</option>
            <option value="EDITED">EDITED</option>
            <option value="DELETED">DELETED</option>
            <option value="RECONCILED">RECONCILED</option>
          </ModernSelect>
        </div>
      </div>

      <div className="border border-border rounded-xl overflow-hidden bg-card shadow-xs">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-secondary/60 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
            <tr>
              <th className="py-3 px-4 w-8"></th>
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Action</th>
              <th className="py-3 px-4">Entity Type</th>
              <th className="py-3 px-4">Voucher / Account #</th>
              <th className="py-3 px-4">Recorded By</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {auditLogs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-muted-foreground">
                  No accounting audit events recorded yet.
                </td>
              </tr>
            ) : (
              auditLogs.map((log) => {
                const isExp = expandedId === log.audit_id;
                return (
                  <React.Fragment key={log.audit_id}>
                    <tr
                      onClick={() => setExpandedId(isExp ? null : log.audit_id)}
                      className="hover:bg-secondary/30 cursor-pointer"
                    >
                      <td className="py-2.5 px-4 text-muted-foreground">
                        {isExp ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[11px] text-muted-foreground">
                        {String(log.created_at || '').replace('T', ' ').slice(0, 19)}
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold ${
                            log.action === 'CREATED'
                              ? 'text-emerald-600 border-emerald-500/30'
                              : log.action === 'EDITED'
                              ? 'text-amber-600 border-amber-500/30'
                              : log.action === 'DELETED'
                              ? 'text-rose-500 border-rose-500/30'
                              : 'text-blue-600 border-blue-500/30'
                          }`}
                        >
                          {log.action}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4 font-mono">{log.entity_type}</td>
                      <td className="py-2.5 px-4 font-mono font-bold text-primary">{log.voucher_number || `#${log.entity_id}`}</td>
                      <td className="py-2.5 px-4">{log.user_name}</td>
                    </tr>
                    {isExp && (
                      <tr className="bg-secondary/20">
                        <td colSpan={6} className="p-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono">
                            <div className="p-3 rounded-lg bg-card border border-border overflow-auto max-h-48">
                              <div className="font-sans font-bold text-muted-foreground mb-1">Before State</div>
                              <pre className="whitespace-pre-wrap break-all text-foreground">
                                {log.before_state_json || '— (Initial Creation)'}
                              </pre>
                            </div>
                            <div className="p-3 rounded-lg bg-card border border-border overflow-auto max-h-48">
                              <div className="font-sans font-bold text-muted-foreground mb-1">After State</div>
                              <pre className="whitespace-pre-wrap break-all text-foreground">
                                {log.after_state_json || '— (Deleted)'}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
