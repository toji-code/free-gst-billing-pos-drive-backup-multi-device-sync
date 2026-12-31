import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  BalanceSheetReport,
  CashFlowStatement,
  EInvoicePayload,
  EWayBillPayload,
  GSTR1Report,
  GSTR2Report,
  GSTR3BSummary,
  ProfitAndLossReport,
} from '../../types/reports';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { exportJsonFile } from '../../utils/export-utils';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { useUIStore } from '../../store/ui.store';
import { toTitleCase } from '../../utils/text-format';

const inr = (n: number): string =>
  `${getActiveCurrencySymbol()} ${(Number(n) || 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatReportPeriod = (startDate?: string, endDate?: string): string => {
  if (!startDate || !endDate || startDate === '1970-01-01' || endDate === '2099-12-31') {
    return 'All Time';
  }
  return `${startDate} to ${endDate}`;
};

export const ProfitAndLossView: React.FC<{ pnl: ProfitAndLossReport; query?: string }> = ({ pnl, query = '' }) => {
  useActiveCurrencySymbol();
  const q = query.trim().toLowerCase();
  const expenses = q
    ? pnl.pnlAccount.indirectExpenses.filter((e) => e.category_name.toLowerCase().includes(q))
    : pnl.pnlAccount.indirectExpenses;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Trading &amp; Profit and Loss Statement</h2>
          <p className="text-xs text-muted-foreground">
            Double-entry financial performance for {pnl.startDate} to {pnl.endDate} (Synced with Accounting Engine)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-mono">
            Gross Margin: {pnl.tradingAccount.grossProfitMargin}%
          </Badge>
          <Badge variant={pnl.pnlAccount.netProfit >= 0 ? 'success' : 'destructive'} className="text-xs font-mono">
            Net Margin: {pnl.pnlAccount.netProfitMargin}%
          </Badge>
        </div>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] font-semibold uppercase text-muted-foreground">Net Sales Revenue</div>
          <div className="text-lg font-bold font-mono mt-1 text-blue-600 dark:text-blue-400">
            {inr(pnl.tradingAccount.salesRevenue)}
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] font-semibold uppercase text-muted-foreground">Cost of Goods Sold</div>
          <div className="text-lg font-bold font-mono mt-1 text-amber-600 dark:text-amber-400">
            {inr(pnl.tradingAccount.costOfGoodsSold)}
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] font-semibold uppercase text-muted-foreground">Gross Profit</div>
          <div className="text-lg font-bold font-mono mt-1 text-emerald-600 dark:text-emerald-400">
            {inr(pnl.tradingAccount.grossProfit)}
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] font-semibold uppercase text-muted-foreground">Net Profit / (Loss)</div>
          <div
            className={`text-lg font-bold font-mono mt-1 ${
              pnl.pnlAccount.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
            }`}
          >
            {inr(pnl.pnlAccount.netProfit)}
          </div>
        </div>
      </div>

      {/* Horizontal Trading & P&L Grids */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-rose-500">
                <TrendingDown className="w-4 h-4" /> Trading Debits (COGS)
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">Cost Side</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Opening Stock Value</span>
              <span className="font-mono">{inr(pnl.tradingAccount.openingStockValue)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Gross Purchases</span>
              <span className="font-mono">{inr(pnl.tradingAccount.grossPurchases)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Less: Purchase Returns (Debit Notes)</span>
              <span className="font-mono text-emerald-600">(-) {inr(pnl.tradingAccount.purchaseReturns)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Direct Expenses</span>
              <span className="font-mono">{inr(pnl.tradingAccount.directExpenses)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Less: Closing Stock Valuation</span>
              <span className="font-mono text-emerald-600">(-) {inr(pnl.tradingAccount.closingStockValue)}</span>
            </div>
            <div className="flex justify-between py-2 font-bold bg-secondary/50 px-2.5 rounded-lg">
              <span>Cost of Goods Sold (COGS)</span>
              <span className="font-mono">{inr(pnl.tradingAccount.costOfGoodsSold)}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="w-4 h-4" /> Trading Credits (Revenue)
              </span>
              <span className="text-[11px] font-normal text-muted-foreground">Income Side</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Gross Sales (Invoices + POS, Ex-Tax)</span>
              <span className="font-mono">{inr(pnl.tradingAccount.grossSales)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Less: Sale Returns (Credit Notes)</span>
              <span className="font-mono text-rose-500">(-) {inr(pnl.tradingAccount.saleReturns)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Net Sales Revenue</span>
              <span className="font-mono font-bold">{inr(pnl.tradingAccount.salesRevenue)}</span>
            </div>
            <div className="flex justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Direct Incomes</span>
              <span className="font-mono">{inr(pnl.tradingAccount.directIncomes)}</span>
            </div>
            <div className="flex justify-between py-2 font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2.5 rounded-lg border border-emerald-500/20">
              <span>Gross Profit</span>
              <span className="font-mono">{inr(pnl.tradingAccount.grossProfit)}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Indirect Expenses & Final Net Profit */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold">Indirect Expenses, Other Income &amp; Net Profit</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex justify-between py-1.5 border-b border-border/50 font-semibold">
            <span>Gross Profit Brought Down</span>
            <span className="font-mono text-emerald-600 dark:text-emerald-400">{inr(pnl.tradingAccount.grossProfit)}</span>
          </div>
          <div className="flex justify-between py-1.5 border-b border-border/50">
            <span className="text-muted-foreground">Add: Other / Indirect Incomes</span>
            <span className="font-mono text-emerald-600">(+) {inr(pnl.pnlAccount.otherIncomes)}</span>
          </div>
          {expenses.length > 0 ? (
            <div className="space-y-1 py-1">
              <div className="text-[10.5px] uppercase font-bold text-muted-foreground">Indirect Operating Expenses</div>
              {expenses.map((exp, i) => (
                <div key={i} className="flex justify-between py-1 pl-3 border-b border-border/40">
                  <span className="text-muted-foreground">{exp.category_name}</span>
                  <span className="font-mono text-rose-500">(-) {inr(exp.amount)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-2 text-muted-foreground italic">No indirect expenses recorded for this range.</div>
          )}
          <div className="flex justify-between py-1.5 border-t border-border font-semibold">
            <span>Total Indirect Expenses</span>
            <span className="font-mono text-rose-500">(-) {inr(pnl.pnlAccount.totalIndirectExpenses)}</span>
          </div>
          <div
            className={`flex justify-between py-3 px-3 rounded-xl border text-sm font-black ${
              pnl.pnlAccount.netProfit >= 0
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
            }`}
          >
            <span>NET {pnl.pnlAccount.netProfit >= 0 ? 'PROFIT' : 'LOSS'}</span>
            <span className="font-mono">{inr(pnl.pnlAccount.netProfit)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export const BalanceSheetView: React.FC<{ bs: BalanceSheetReport }> = ({ bs }) => (
  <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
      <div>
        <h2 className="text-lg font-bold tracking-tight">Balance Sheet (Schedule III Equilibrium)</h2>
        <p className="text-xs text-muted-foreground">Financial position as of {bs.asOfDate} (Synced with General Ledger)</p>
      </div>
      <Badge variant={bs.isBalanced ? 'success' : 'destructive'} className="text-xs font-mono">
        {bs.isBalanced ? `Balanced (Diff: ${getActiveCurrencySymbol()}0.00)` : `Variance: ${inr(bs.difference)}`}
      </Badge>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold flex justify-between">
            <span>Liabilities &amp; Owner&apos;s Equity</span>
            <span className="font-mono text-rose-500">{inr(bs.liabilitiesAndEquity.totalLiabilitiesAndEquity)}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="text-[10.5px] uppercase font-bold text-muted-foreground">Capital &amp; Equity</div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Owner&apos;s Capital Account</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.equity.ownersCapital)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Retained Earnings &amp; Net Profit</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.equity.retainedEarnings)}</span>
          </div>
          <div className="text-[10.5px] uppercase font-bold text-muted-foreground pt-2">Current &amp; Non-Current Liabilities</div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Sundry Creditors (Accounts Payable)</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.currentLiabilities.sundryCreditors)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Output GST Payable</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.currentLiabilities.outputGstPayable)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Loans &amp; Borrowings</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.currentLiabilities.loansAndBorrowings)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">TDS / Other Current Liabilities</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.currentLiabilities.otherCurrentLiabilities)}</span>
          </div>
          <div className="flex justify-between py-2.5 px-2.5 bg-secondary/50 rounded-lg font-bold">
            <span>TOTAL LIABILITIES &amp; EQUITY</span>
            <span className="font-mono">{inr(bs.liabilitiesAndEquity.totalLiabilitiesAndEquity)}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold flex justify-between">
            <span>Assets (Fixed &amp; Current)</span>
            <span className="font-mono text-emerald-600 dark:text-emerald-400">{inr(bs.assets.totalAssets)}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="text-[10.5px] uppercase font-bold text-muted-foreground">Non-Current Assets</div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Net Fixed Assets (PPE)</span>
            <span className="font-mono">{inr(bs.assets.fixedAssets)}</span>
          </div>
          <div className="text-[10.5px] uppercase font-bold text-muted-foreground pt-2">Current Assets</div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Closing Inventory Valuation</span>
            <span className="font-mono">{inr(bs.assets.currentAssets.closingStockValue)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Sundry Debtors (Receivables)</span>
            <span className="font-mono">{inr(bs.assets.currentAssets.sundryDebtors)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Cash-in-Hand</span>
            <span className="font-mono">{inr(bs.assets.currentAssets.cashInHand)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Bank Account Balances</span>
            <span className="font-mono">{inr(bs.assets.currentAssets.bankBalances)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Input Tax Credit (GST ITC)</span>
            <span className="font-mono">{inr(bs.assets.currentAssets.itcReceivable)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">TDS / Other Current Assets</span>
            <span className="font-mono">{inr(bs.assets.currentAssets.otherCurrentAssets)}</span>
          </div>
          <div className="flex justify-between py-2.5 px-2.5 bg-secondary/50 rounded-lg font-bold">
            <span>TOTAL ASSETS</span>
            <span className="font-mono">{inr(bs.assets.totalAssets)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
);

export const CashFlowView: React.FC<{ cashFlow: CashFlowStatement }> = ({ cashFlow }) => (
  <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
      <div>
        <h2 className="text-lg font-bold tracking-tight">Cash Flow Statement</h2>
        <p className="text-xs text-muted-foreground">
          Operating, Investing &amp; Financing Inflows/Outflows ({cashFlow.startDate} to {cashFlow.endDate})
        </p>
      </div>
      <Badge variant={cashFlow.netCashFlow >= 0 ? 'success' : 'destructive'} className="font-mono text-xs">
        Net Cash Change: {inr(cashFlow.netCashFlow)}
      </Badge>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div className="p-4 bg-card border border-border rounded-xl">
        <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Opening Cash + Bank</div>
        <div className="text-lg font-bold font-mono mt-1">{inr(cashFlow.openingCashAndBank)}</div>
      </div>
      <div className="p-4 bg-primary/10 border border-primary/20 rounded-xl">
        <div className="text-[10.5px] text-primary uppercase font-semibold">Net Cash Change</div>
        <div className="text-lg font-bold font-mono mt-1 text-primary">{inr(cashFlow.netCashFlow)}</div>
      </div>
      <div className="p-4 bg-card border border-border rounded-xl">
        <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Closing Cash + Bank</div>
        <div className="text-lg font-bold font-mono mt-1 text-emerald-600 dark:text-emerald-400">
          {inr(cashFlow.closingCashAndBank)}
        </div>
      </div>
    </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-bold uppercase text-muted-foreground">1. Operating Activities</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Receipts from Customers</span>
            <span className="font-mono text-emerald-600">+ {inr(cashFlow.operatingActivities.receiptsFromCustomers)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Payments to Suppliers</span>
            <span className="font-mono text-rose-500">- {inr(cashFlow.operatingActivities.paymentsToSuppliers)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Operating Expenses Paid</span>
            <span className="font-mono text-rose-500">- {inr(cashFlow.operatingActivities.operatingExpensesPaid)}</span>
          </div>
          <div className="flex justify-between py-1.5 font-bold bg-secondary/40 px-2 rounded">
            <span>Net Operating</span>
            <span className="font-mono">{inr(cashFlow.operatingActivities.netOperatingCashFlow)}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-bold uppercase text-muted-foreground">2. Investing Activities</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Fixed Asset Additions</span>
            <span className="font-mono text-rose-500">- {inr(cashFlow.investingActivities.fixedAssetPurchases)}</span>
          </div>
          <div className="flex justify-between py-1.5 font-bold bg-secondary/40 px-2 rounded">
            <span>Net Investing</span>
            <span className="font-mono">{inr(cashFlow.investingActivities.netInvestingCashFlow)}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-xs font-bold uppercase text-muted-foreground">3. Financing Activities</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Cash / Capital Inflow</span>
            <span className="font-mono text-emerald-600">+ {inr(cashFlow.financingActivities.capitalIntroduced)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-border/50">
            <span className="text-muted-foreground">Cash Reduction / Drawings</span>
            <span className="font-mono text-rose-500">- {inr(cashFlow.financingActivities.drawingsOrDividends)}</span>
          </div>
          <div className="flex justify-between py-1.5 font-bold bg-secondary/40 px-2 rounded">
            <span>Net Financing</span>
            <span className="font-mono">{inr(cashFlow.financingActivities.netFinancingCashFlow)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
);

export const Gstr1View: React.FC<{ gstr1: GSTR1Report; query?: string; companyGstin?: string }> = ({
  gstr1,
  query = '',
  companyGstin = '',
}) => {
  useActiveCurrencySymbol();
  const { openEditableTransaction } = useUIStore();
  const [tab, setTab] = useState<'all' | 'b2b' | 'b2cl' | 'b2cs' | 'cdnr' | 'exemp' | 'hsn' | 'docs'>('all');
  const [hsnScope, setHsnScope] = useState<'all' | 'b2b' | 'b2c'>('all');
  const [b2csFilter, setB2csFilter] = useState<{ placeOfSupply: string; taxRate: number } | null>(null);
  const q = query.trim().toLowerCase();
  const match = (...vals: any[]) => !q || vals.some((v) => String(v ?? '').toLowerCase().includes(q));

  const rawInvoices = gstr1.invoices || [];
  const allInvoices = rawInvoices.filter((r) => {
    if (
      b2csFilter &&
      (r.placeOfSupply !== b2csFilter.placeOfSupply || r.taxRate !== b2csFilter.taxRate)
    ) {
      return false;
    }
    return match(r.gstin, r.partyName, r.invoiceNumber, r.placeOfSupply, r.category);
  });
  const b2b = gstr1.b2b.filter((r) => match(r.gstin, r.partyName, r.invoiceNumber, r.placeOfSupply));
  const b2cl = gstr1.b2cl.filter((r) => match(r.invoiceNumber, r.placeOfSupply));
  const b2cs = gstr1.b2cs.filter((r) => match(r.placeOfSupply, r.taxRate));
  const cdnr = gstr1.cdnr.filter((r) => match(r.gstin, r.partyName, r.noteNumber));
  const hsn = gstr1.hsnSummary.filter((r) => match(r.hsnCode, r.description, r.uqc));

  const exportGstnFormat = () => {
    const dtParts = String(gstr1.endDate || gstr1.startDate || '').split('-');
    const fp = dtParts.length >= 2 ? `${dtParts[1]}${dtParts[0]}` : '042026';
    const b2bGrouped = new Map<string, any[]>();
    for (const inv of gstr1.b2b) {
      const list = b2bGrouped.get(inv.gstin) || [];
      const halfRate = inv.igst > 0 ? inv.taxRate : inv.taxRate / 2;
      list.push({
        inum: inv.invoiceNumber,
        idt: inv.invoiceDate.split('-').reverse().join('-'),
        val: inv.invoiceValue,
        pos: inv.placeOfSupply.slice(0, 2) || '29',
        rchrg: inv.reverseCharge ? 'Y' : 'N',
        inv_typ: 'R',
        itms: [
          {
            num: 1,
            itm_det: {
              rt: inv.taxRate,
              txval: inv.taxableValue,
              iamt: inv.igst,
              camt: inv.cgst,
              samt: inv.sgst,
              csamt: inv.cess || 0,
              ...(halfRate >= 0 ? {} : {}),
            },
          },
        ],
      });
      b2bGrouped.set(inv.gstin, list);
    }
    const payload = {
      gstin: companyGstin || '29AAACB0000A1Z5',
      fp,
      version: 'GST3.1.6',
      b2b: Array.from(b2bGrouped.entries()).map(([ctin, inv]) => ({ ctin, inv })),
      b2cl: gstr1.b2cl.map((inv) => ({
        pos: inv.placeOfSupply.slice(0, 2) || '27',
        inv: [{ inum: inv.invoiceNumber, idt: inv.invoiceDate.split('-').reverse().join('-'), val: inv.invoiceValue, itms: [{ num: 1, itm_det: { rt: inv.taxRate, txval: inv.taxableValue, iamt: inv.igst, csamt: 0 } }] }],
      })),
      b2cs: gstr1.b2cs.map((r) => ({
        sply_ty: r.igst > 0 ? 'INTER' : 'INTRA',
        rt: r.taxRate,
        typ: 'OE',
        pos: r.placeOfSupply.slice(0, 2) || '29',
        txval: r.taxableValue,
        iamt: r.igst,
        camt: r.cgst,
        samt: r.sgst,
        csamt: 0,
      })),
      cdnr: gstr1.cdnr.map((n) => ({
        ctin: n.gstin,
        nt: [{
          ntty: n.noteType || 'C',
          nt_num: n.noteNumber,
          nt_dt: n.noteDate.split('-').reverse().join('-'),
          val: n.noteValue,
          itms: [{
            num: 1,
            itm_det: {
              rt: n.taxableValue > 0 ? Math.round(((n.cgst + n.sgst + n.igst) / n.taxableValue) * 100) : 0,
              txval: n.taxableValue,
              iamt: n.igst,
              camt: n.cgst,
              samt: n.sgst,
              csamt: 0,
            },
          }],
        }],
      })),
      nil: {
        inv: (gstr1.exemp || []).map((e) => ({
          sply_ty:
            e.description.includes('Inter-State') && e.description.includes('unregistered')
              ? 'INTERB2C'
              : e.description.includes('Inter-State')
                ? 'INTERB2B'
                : e.description.includes('unregistered')
                  ? 'INTRAB2C'
                  : 'INTRAB2B',
          nil_amt: e.nilRated,
          expt_amt: e.exempted,
          ngsup_amt: e.nonGst,
        })),
      },
      hsn: {
        hsn_b2b: (gstr1.hsnB2b || []).map((h, i) => ({
          num: i + 1,
          hsn_sc: h.hsnCode,
          desc: h.description,
          uqc: String(h.uqc || 'OTH-OTHERS').split('-')[0],
          qty: h.totalQty,
          rt: h.rate ?? 0,
          val: h.totalValue,
          txval: h.taxableValue,
          iamt: h.igst,
          camt: h.cgst,
          samt: h.sgst,
          csamt: h.cess || 0,
        })),
        hsn_b2c: (gstr1.hsnB2c || []).map((h, i) => ({
          num: i + 1,
          hsn_sc: h.hsnCode,
          desc: h.description,
          uqc: String(h.uqc || 'OTH-OTHERS').split('-')[0],
          qty: h.totalQty,
          rt: h.rate ?? 0,
          val: h.totalValue,
          txval: h.taxableValue,
          iamt: h.igst,
          camt: h.cgst,
          samt: h.sgst,
          csamt: h.cess || 0,
        })),
      },
      doc_issue: {
        doc_det: (gstr1.docs || []).map((d, i) => ({
          doc_num: i + 1,
          docs: [
            {
              num: 1,
              from: d.srNoFrom,
              to: d.srNoTo,
              totnum: d.totalNumber,
              cancel: d.cancelled,
              net_issue: d.netIssued,
            },
          ],
        })),
      },
    };
    exportJsonFile(`GSTR1_GSTN_${gstr1.startDate}_${gstr1.endDate}`, payload);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-500" />
            GSTR-1 (Outward Supplies Return)
          </h2>
          <p className="text-xs text-muted-foreground">Period: {formatReportPeriod(gstr1.startDate, gstr1.endDate)}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={exportGstnFormat}
          className="no-print gap-1.5 text-xs"
        >
          <Download className="w-3.5 h-3.5 text-blue-500" />
          Export GSTR-1 JSON
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Invoices Covered</div>
          <div className="text-lg font-bold font-mono mt-0.5">{gstr1.summary.totalInvoices}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Taxable Value</div>
          <div className="text-lg font-bold font-mono mt-0.5">{inr(gstr1.summary.totalTaxableValue)}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Total Output GST</div>
          <div className="text-lg font-bold font-mono mt-0.5 text-amber-600">{inr(gstr1.summary.totalTax)}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Gross Invoice Value</div>
          <div className="text-lg font-bold font-mono mt-0.5 text-emerald-600">{inr(gstr1.summary.totalInvoiceValue)}</div>
        </div>
      </div>

      {(gstr1.validationWarnings || []).length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 space-y-1">
          <div className="font-bold">
            Pre-Filing Validation Warnings ({(gstr1.validationWarnings || []).length})
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
            {(gstr1.validationWarnings || []).slice(0, 5).map((w, idx) => (
              <li key={idx}>
                <span className="font-mono font-semibold">[{w.code}]</span> {w.message}
              </li>
            ))}
            {(gstr1.validationWarnings || []).length > 5 && (
              <li className="italic">
                + {(gstr1.validationWarnings || []).length - 5} more warning(s) included in the exported Excel <code>Validation Warnings</code> tab.
              </li>
            )}
          </ul>
        </div>
      )}

      <div className="no-print flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border w-fit">
          {(
            [
              { id: 'all', label: `All Invoices (${allInvoices.length})` },
              { id: 'b2b', label: `B2B (${b2b.length})` },
              { id: 'b2cl', label: `B2CL (${b2cl.length})` },
              { id: 'b2cs', label: `B2CS (${b2cs.length})` },
              { id: 'cdnr', label: `CDNR Notes (${cdnr.length})` },
              { id: 'exemp', label: `Nil/Exempt (${(gstr1.exemp || []).length})` },
              { id: 'hsn', label: `HSN (${hsnScope === 'b2b' ? (gstr1.hsnB2b || []).length : hsnScope === 'b2c' ? (gstr1.hsnB2c || []).length : hsn.length})` },
              { id: 'docs', label: `Doc Summary (${(gstr1.docs || []).length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id !== 'all') setB2csFilter(null);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                tab === t.id ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'all' && b2csFilter && (
          <button
            type="button"
            onClick={() => setB2csFilter(null)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
          >
            <span>Filtered: {b2csFilter.placeOfSupply} @ {b2csFilter.taxRate}%</span>
            <span>×</span>
          </button>
        )}
      </div>

      <div className="border border-border rounded-xl overflow-x-auto bg-card">
        {tab === 'all' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5 whitespace-nowrap">Invoice #</th>
                <th className="p-2.5 whitespace-nowrap">Date</th>
                <th className="p-2.5">Party Name</th>
                <th className="p-2.5 whitespace-nowrap">GSTIN</th>
                <th className="p-2.5 whitespace-nowrap">POS</th>
                <th className="p-2.5 text-center whitespace-nowrap">Category</th>
                <th className="p-2.5 text-right whitespace-nowrap">Taxable ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right whitespace-nowrap">CGST</th>
                <th className="p-2.5 text-right whitespace-nowrap">SGST</th>
                <th className="p-2.5 text-right whitespace-nowrap">IGST</th>
                <th className="p-2.5 text-right whitespace-nowrap">Total ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {allInvoices.length === 0 ? (
                <tr><td colSpan={11} className="p-6 text-center text-muted-foreground">No outward supply invoices in this period.</td></tr>
              ) : (
                allInvoices.map((r) => (
                  <tr
                    key={`${r.txnId}-${r.invoiceNumber}`}
                    onClick={() => r.txnId && openEditableTransaction(r.txnId, r.txnType || 1)}
                    className="hover:bg-primary/5 cursor-pointer transition-colors"
                    title="Click to open invoice editor"
                  >
                    <td className="p-2.5 font-mono font-semibold text-primary whitespace-nowrap">{r.invoiceNumber}</td>
                    <td className="p-2.5 font-mono text-muted-foreground whitespace-nowrap tabular-nums">{r.invoiceDate}</td>
                    <td className="p-2.5 font-medium truncate max-w-[190px]">{toTitleCase(r.partyName || 'Walk-in')}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap text-muted-foreground">{r.gstin || 'URP'}</td>
                    <td className="p-2.5 whitespace-nowrap">{r.placeOfSupply}</td>
                    <td className="p-2.5 text-center whitespace-nowrap">
                      <Badge variant={r.category === 'B2B' ? 'default' : r.category === 'B2CL' ? 'secondary' : 'outline'} className="text-[10px] rounded-md px-2 py-0.5 whitespace-nowrap">
                        {r.category}
                      </Badge>
                    </td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.taxableValue.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.cgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.sgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.igst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right font-bold whitespace-nowrap tabular-nums">{r.invoiceValue.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'b2b' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5">GSTIN</th>
                <th className="p-2.5">Receiver Name</th>
                <th className="p-2.5">Invoice #</th>
                <th className="p-2.5">Date</th>
                <th className="p-2.5">POS</th>
                <th className="p-2.5 text-right">Rate %</th>
                <th className="p-2.5 text-right">Taxable ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">CGST</th>
                <th className="p-2.5 text-right">SGST</th>
                <th className="p-2.5 text-right">IGST</th>
                <th className="p-2.5 text-right">Invoice Val ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {b2b.length === 0 ? (
                <tr><td colSpan={11} className="p-6 text-center text-muted-foreground">No B2B GSTIN invoices in this period.</td></tr>
              ) : (
                b2b.map((r, i) => (
                  <tr
                    key={i}
                    onClick={() => r.txnId && openEditableTransaction(r.txnId, r.txnType || 1)}
                    className={`hover:bg-primary/5 transition-colors ${r.txnId ? 'cursor-pointer' : ''}`}
                  >
                    <td className="p-2.5 font-mono text-primary font-semibold whitespace-nowrap">{r.gstin}</td>
                    <td className="p-2.5 font-medium truncate max-w-[190px]">{toTitleCase(r.partyName)}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.invoiceNumber}</td>
                    <td className="p-2.5 font-mono text-muted-foreground whitespace-nowrap tabular-nums">{r.invoiceDate}</td>
                    <td className="p-2.5 whitespace-nowrap">{r.placeOfSupply}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.taxRate}%</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.taxableValue.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.cgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.sgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.igst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right font-bold whitespace-nowrap tabular-nums">{r.invoiceValue.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'b2cl' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5">Invoice #</th>
                <th className="p-2.5">Date</th>
                <th className="p-2.5">Place of Supply</th>
                <th className="p-2.5 text-right">Rate %</th>
                <th className="p-2.5 text-right">Taxable ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Invoice Value ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {b2cl.length === 0 ? (
                <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No Inter-state B2CL (&gt;{getActiveCurrencySymbol()}2.5L) invoices.</td></tr>
              ) : (
                b2cl.map((r, i) => (
                  <tr
                    key={i}
                    onClick={() => r.txnId && openEditableTransaction(r.txnId, r.txnType || 1)}
                    className={`hover:bg-primary/5 transition-colors ${r.txnId ? 'cursor-pointer' : ''}`}
                  >
                    <td className="p-2.5 font-mono whitespace-nowrap">{r.invoiceNumber}</td>
                    <td className="p-2.5 font-mono whitespace-nowrap tabular-nums">{r.invoiceDate}</td>
                    <td className="p-2.5 whitespace-nowrap">{r.placeOfSupply}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.taxRate}%</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.taxableValue.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.igst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right font-bold whitespace-nowrap tabular-nums">{r.invoiceValue.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'b2cs' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5">Place of Supply</th>
                <th className="p-2.5 text-right">GST Rate (%)</th>
                <th className="p-2.5 text-right">Taxable Value ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">CGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">SGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Cess ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {b2cs.length === 0 ? (
                <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">No B2CS unregistered supplies.</td></tr>
              ) : (
                b2cs.map((r, i) => (
                  <tr
                    key={i}
                    onClick={() => {
                      setB2csFilter({ placeOfSupply: r.placeOfSupply, taxRate: r.taxRate });
                      setTab('all');
                    }}
                    className="hover:bg-primary/5 cursor-pointer transition-colors"
                    title="Click to inspect invoices in this B2CS tax bucket"
                  >
                    <td className="p-2.5 font-medium whitespace-nowrap">{r.placeOfSupply}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.taxRate}%</td>
                    <td className="p-2.5 font-mono text-right font-bold whitespace-nowrap tabular-nums">{r.taxableValue.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.cgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.sgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.igst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{r.cess.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'cdnr' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5">Note #</th>
                <th className="p-2.5">Date</th>
                <th className="p-2.5">Party Name</th>
                <th className="p-2.5">GSTIN</th>
                <th className="p-2.5 text-right">Taxable ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">CGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">SGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Note Value ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {cdnr.length === 0 ? (
                <tr><td colSpan={9} className="p-6 text-center text-muted-foreground">No Credit / Debit notes in this period.</td></tr>
              ) : (
                cdnr.map((r, i) => (
                  <tr key={i} className="hover:bg-secondary/30">
                    <td className="p-2.5 font-mono font-bold">{r.noteNumber}</td>
                    <td className="p-2.5 font-mono">{r.noteDate}</td>
                    <td className="p-2.5">{r.partyName}</td>
                    <td className="p-2.5 font-mono">{r.gstin || 'URP'}</td>
                    <td className="p-2.5 font-mono text-right">{r.taxableValue.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right">{r.cgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right">{r.sgst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right">{r.igst.toFixed(2)}</td>
                    <td className="p-2.5 font-mono text-right font-bold">{r.noteValue.toFixed(2)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'exemp' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5">Description (Table 8)</th>
                <th className="p-2.5 text-right">Nil Rated ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Exempted ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Non-GST ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {(gstr1.exemp || []).map((e, i) => (
                <tr key={i} className="hover:bg-secondary/30">
                  <td className="p-2.5 font-medium">{e.description}</td>
                  <td className="p-2.5 font-mono text-right">{e.nilRated.toFixed(2)}</td>
                  <td className="p-2.5 font-mono text-right">{e.exempted.toFixed(2)}</td>
                  <td className="p-2.5 font-mono text-right">{e.nonGst.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'hsn' && (
          <div>
            <div className="no-print flex items-center gap-1.5 px-3 py-2 border-b border-border bg-secondary/30 text-[11px]">
              <span className="text-muted-foreground font-semibold mr-1">Table 12 Split:</span>
              {(['all', 'b2b', 'b2c'] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setHsnScope(sc)}
                  className={`px-2 py-0.5 rounded font-semibold uppercase ${
                    hsnScope === sc ? 'bg-primary text-primary-foreground' : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {sc === 'all' ? `Combined (${hsn.length})` : sc === 'b2b' ? `HSN B2B (${(gstr1.hsnB2b || []).length})` : `HSN B2C (${(gstr1.hsnB2c || []).length})`}
                </button>
              ))}
            </div>
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
                <tr>
                  <th className="p-2.5">HSN</th>
                  <th className="p-2.5">Description</th>
                  <th className="p-2.5">UQC</th>
                  <th className="p-2.5 text-right">Rate %</th>
                  <th className="p-2.5 text-right">Qty</th>
                  <th className="p-2.5 text-right">Taxable ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5 text-right">CGST ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5 text-right">SGST ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
                  <th className="p-2.5 text-right">Total Value ({getActiveCurrencySymbol()})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {(hsnScope === 'b2b' ? (gstr1.hsnB2b || []) : hsnScope === 'b2c' ? (gstr1.hsnB2c || []) : hsn).length === 0 ? (
                  <tr><td colSpan={10} className="p-6 text-center text-muted-foreground">No HSN outward summary entries.</td></tr>
                ) : (
                  (hsnScope === 'b2b' ? (gstr1.hsnB2b || []) : hsnScope === 'b2c' ? (gstr1.hsnB2c || []) : hsn).map((h, i) => (
                    <tr key={i} className="hover:bg-secondary/30">
                      <td className="p-2.5 font-mono font-bold text-primary">{h.hsnCode || '—'}</td>
                      <td className="p-2.5">{h.description || '—'}</td>
                      <td className="p-2.5 font-mono">{h.uqc}</td>
                      <td className="p-2.5 font-mono text-right">{h.rate ?? 0}%</td>
                      <td className="p-2.5 font-mono text-right">{h.totalQty}</td>
                      <td className="p-2.5 font-mono text-right">{h.taxableValue.toFixed(2)}</td>
                      <td className="p-2.5 font-mono text-right">{h.cgst.toFixed(2)}</td>
                      <td className="p-2.5 font-mono text-right">{h.sgst.toFixed(2)}</td>
                      <td className="p-2.5 font-mono text-right">{h.igst.toFixed(2)}</td>
                      <td className="p-2.5 font-mono text-right font-bold">{h.totalValue.toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'docs' && (
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
              <tr>
                <th className="p-2.5">Nature of Document (Table 13)</th>
                <th className="p-2.5">Sr. No. From</th>
                <th className="p-2.5">Sr. No. To</th>
                <th className="p-2.5 text-right">Total Number</th>
                <th className="p-2.5 text-right">Cancelled</th>
                <th className="p-2.5 text-right">Net Issued</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {(gstr1.docs || []).length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">No documents issued in this period.</td></tr>
              ) : (
                (gstr1.docs || []).map((d, idx) => (
                  <tr key={idx} className="hover:bg-secondary/30">
                    <td className="p-2.5 font-medium">{d.natureOfDocument}</td>
                    <td className="p-2.5 font-mono">{d.srNoFrom}</td>
                    <td className="p-2.5 font-mono">{d.srNoTo}</td>
                    <td className="p-2.5 font-mono text-right">{d.totalNumber}</td>
                    <td className="p-2.5 font-mono text-right">{d.cancelled}</td>
                    <td className="p-2.5 font-mono text-right font-bold">{d.netIssued}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export const Gstr2View: React.FC<{ gstr2: GSTR2Report; query?: string }> = ({ gstr2, query = '' }) => {
  useActiveCurrencySymbol();
  const { openEditableTransaction } = useUIStore();
  const q = query.trim().toLowerCase();
  const bills = q
    ? gstr2.b2bPurchases.filter((b) =>
        [b.supplierGstin, b.supplierName, b.billNumber, b.itcEligibility].some((v) =>
          String(v ?? '').toLowerCase().includes(q)
        )
      )
    : gstr2.b2bPurchases;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">GSTR-2 (Inward Supplies &amp; ITC Eligibility)</h2>
          <p className="text-xs text-muted-foreground">Period: {formatReportPeriod(gstr2.startDate, gstr2.endDate)}</p>
        </div>
        <Badge variant="outline" className="font-mono text-xs">{bills.length} Purchase Bills</Badge>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Taxable Inward Value</div>
          <div className="text-lg font-bold font-mono mt-0.5">{inr(gstr2.summary.totalTaxableValue)}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Eligible ITC</div>
          <div className="text-lg font-bold font-mono mt-0.5 text-emerald-600">{inr(gstr2.summary.totalEligibleItc)}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Ineligible ITC</div>
          <div className="text-lg font-bold font-mono mt-0.5 text-rose-500">{inr(gstr2.summary.totalIneligibleItc)}</div>
        </div>
        <div className="p-3.5 rounded-xl border border-border bg-card">
          <div className="text-[10.5px] text-muted-foreground uppercase font-semibold">Gross Bill Value</div>
          <div className="text-lg font-bold font-mono mt-0.5">{inr(gstr2.summary.totalBillValue)}</div>
        </div>
      </div>

      <div className="border border-border rounded-xl overflow-x-auto bg-card">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] font-semibold border-b border-border">
            <tr>
              <th className="p-2.5">Supplier GSTIN</th>
              <th className="p-2.5">Supplier Name</th>
              <th className="p-2.5">Bill #</th>
              <th className="p-2.5">Date</th>
              <th className="p-2.5 text-right">Taxable ({getActiveCurrencySymbol()})</th>
              <th className="p-2.5 text-right">CGST ({getActiveCurrencySymbol()})</th>
              <th className="p-2.5 text-right">SGST ({getActiveCurrencySymbol()})</th>
              <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
              <th className="p-2.5 text-right">Bill Total ({getActiveCurrencySymbol()})</th>
              <th className="p-2.5 text-center">ITC Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {bills.length === 0 ? (
              <tr><td colSpan={10} className="p-6 text-center text-muted-foreground">No inward purchase bills in this range.</td></tr>
            ) : (
              bills.map((b, i) => (
                <tr
                  key={i}
                  onClick={() => b.txnId && openEditableTransaction(b.txnId, b.txnType || 2)}
                  className={`hover:bg-primary/5 transition-colors ${b.txnId ? 'cursor-pointer' : ''}`}
                  title={b.txnId ? 'Click to open purchase bill editor' : undefined}
                >
                  <td className="p-2.5 font-mono text-primary whitespace-nowrap">{b.supplierGstin || 'URP'}</td>
                  <td className="p-2.5 font-medium truncate max-w-[190px]">{toTitleCase(b.supplierName)}</td>
                  <td className="p-2.5 font-mono whitespace-nowrap">{b.billNumber}</td>
                  <td className="p-2.5 font-mono text-muted-foreground whitespace-nowrap tabular-nums">{b.billDate}</td>
                  <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{b.taxableValue.toFixed(2)}</td>
                  <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{b.cgst.toFixed(2)}</td>
                  <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{b.sgst.toFixed(2)}</td>
                  <td className="p-2.5 font-mono text-right whitespace-nowrap tabular-nums">{b.igst.toFixed(2)}</td>
                  <td className="p-2.5 font-mono text-right font-bold whitespace-nowrap tabular-nums">{b.billValue.toFixed(2)}</td>
                  <td className="p-2.5 text-center whitespace-nowrap">
                    <Badge variant={b.itcEligibility === 'ELIGIBLE' ? 'success' : 'destructive'} className="text-[10px] rounded-md whitespace-nowrap">
                      {b.itcEligibility}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const Gstr3BView: React.FC<{ gstr3b: GSTR3BSummary }> = ({ gstr3b }) => {
  useActiveCurrencySymbol();
  const cashPayableTotal =
    gstr3b.table61_paymentOfTax.taxPayableInCash.igst +
    gstr3b.table61_paymentOfTax.taxPayableInCash.cgst +
    gstr3b.table61_paymentOfTax.taxPayableInCash.sgst +
    gstr3b.table61_paymentOfTax.taxPayableInCash.cess;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">GSTR-3B Monthly Tax Summary</h2>
          <p className="text-xs text-muted-foreground">Official Tables 3.1, 4 &amp; 6.1 ({gstr3b.startDate} to {gstr3b.endDate})</p>
        </div>
        <Badge variant={cashPayableTotal > 0 ? 'destructive' : 'success'} className="font-mono text-xs">
          Net Cash Payable: {inr(cashPayableTotal)}
        </Badge>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold">Table 3.1 — Outward Supplies &amp; Tax Liability</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] border-b border-border">
              <tr>
                <th className="p-2.5">Nature of Supplies</th>
                <th className="p-2.5 text-right">Taxable Value ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">CGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">SGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Cess ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              <tr>
                <td className="p-2.5 font-medium">(a) Outward taxable supplies</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.taxableOutward.taxableValue.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.taxableOutward.igst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.taxableOutward.cgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.taxableOutward.sgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.taxableOutward.cess.toFixed(2)}</td>
              </tr>
              <tr>
                <td className="p-2.5 font-medium">(b) Zero-rated / Exports</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.zeroRated.taxableValue.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.zeroRated.igst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">0.00</td>
                <td className="p-2.5 font-mono text-right">0.00</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table31_outwardSupplies.zeroRated.cess.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-bold">Table 4 &amp; Table 6.1 — Eligible ITC &amp; Cash Offset</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-secondary/60 text-muted-foreground uppercase text-[10px] border-b border-border">
              <tr>
                <th className="p-2.5">Tax Settlement Head</th>
                <th className="p-2.5 text-right">IGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">CGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">SGST ({getActiveCurrencySymbol()})</th>
                <th className="p-2.5 text-right">Cess ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              <tr>
                <td className="p-2.5 font-medium">Total Tax Liability Payable</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.totalTaxPayable.igst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.totalTaxPayable.cgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.totalTaxPayable.sgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.totalTaxPayable.cess.toFixed(2)}</td>
              </tr>
              <tr>
                <td className="p-2.5 font-medium text-emerald-600">Net Eligible ITC Available</td>
                <td className="p-2.5 font-mono text-right text-emerald-600">{gstr3b.table4_eligibleItc.netItcAvailable.igst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right text-emerald-600">{gstr3b.table4_eligibleItc.netItcAvailable.cgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right text-emerald-600">{gstr3b.table4_eligibleItc.netItcAvailable.sgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right text-emerald-600">{gstr3b.table4_eligibleItc.netItcAvailable.cess.toFixed(2)}</td>
              </tr>
              <tr>
                <td className="p-2.5 font-medium">Paid Through ITC Offset</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.paidThroughItc.igst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.paidThroughItc.cgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.paidThroughItc.sgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.paidThroughItc.cess.toFixed(2)}</td>
              </tr>
              <tr className="bg-amber-500/10 font-bold">
                <td className="p-2.5">Net GST Payable in Cash (Challan PMT-06)</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.taxPayableInCash.igst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.taxPayableInCash.cgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.taxPayableInCash.sgst.toFixed(2)}</td>
                <td className="p-2.5 font-mono text-right">{gstr3b.table61_paymentOfTax.taxPayableInCash.cess.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
};

export const NicPayloadInspector: React.FC<{
  ewayPayload: EWayBillPayload | null;
  einvoicePayload: EInvoicePayload | null;
  selectedTxnId?: number;
}> = ({ ewayPayload, einvoicePayload, selectedTxnId }) => {
  useActiveCurrencySymbol();
  const [mode, setMode] = useState<'eway' | 'einvoice'>('eway');
  const [copied, setCopied] = useState(false);

  if (!selectedTxnId) return null;
  const activePayload = mode === 'eway' ? ewayPayload : einvoicePayload;

  return (
    <Card className="no-print mt-4 border-primary/20">
      <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-xs font-bold flex items-center gap-2">
          <FileJson className="w-4 h-4 text-primary" />
          NIC Compliance JSON Payload (Click any invoice row above to inspect)
        </CardTitle>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('eway')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
              mode === 'eway' ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'
            }`}
          >
            E-Way Bill JSON
          </button>
          <button
            type="button"
            onClick={() => setMode('einvoice')}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
              mode === 'einvoice' ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'
            }`}
          >
            E-Invoice IRN JSON
          </button>
          {activePayload && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(JSON.stringify(activePayload, null, 2));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
                className="h-7 px-2 text-xs gap-1"
              >
                {copied ? <CheckCircle2 className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportJsonFile(
                    mode === 'eway'
                      ? `EWayBill_${ewayPayload?.docNo || selectedTxnId}`
                      : `EInvoice_${einvoicePayload?.DocDtls?.No || selectedTxnId}`,
                    activePayload
                  )
                }
                className="h-7 px-2 text-xs gap-1"
              >
                <Download className="w-3 h-3 text-blue-500" />
                JSON
              </Button>
            </>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {activePayload ? (
          <pre className="p-3 rounded-lg bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto max-h-72">
            {JSON.stringify(activePayload, null, 2)}
          </pre>
        ) : (
          <div className="p-4 text-xs text-muted-foreground flex items-center gap-2">
            <AlertCircle className="w-4 h-4" /> Click an invoice row above to generate NIC JSON payload.
          </div>
        )}
      </CardContent>
    </Card>
  );
};
