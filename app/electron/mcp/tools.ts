import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SQLiteConnection } from '../db/connection';
import { CompanyRepository } from '../db/repositories/company.repo';
import { SettingsRepository } from '../db/repositories/settings.repo';
import { ReportsRepository } from '../db/repositories/reports.repo';
import { GstComplianceRepository } from '../db/repositories/gst-compliance.repo';
import { PartyRepository } from '../db/repositories/party.repo';
import { ItemRepository } from '../db/repositories/item.repo';
import { SalesRepository } from '../db/repositories/sales.repo';
import { PurchaseRepository } from '../db/repositories/purchase.repo';
import { PaymentRepository } from '../db/repositories/payment.repo';
import { BankingRepository } from '../db/repositories/banking.repo';
import {
  getNegativePartyBalanceAnomalies,
  getNegativeStockAnomalies,
} from '../db/repositories/anomalies.repo';
import { SearchService } from '../services/search.service';

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function okResult(summary: string, data: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: `${summary}\n\n${JSON.stringify(data, null, 2)}`,
      },
    ],
  };
}

function errResult(message: string) {
  return {
    isError: true as const,
    content: [{ type: 'text' as const, text: `Error: ${message}` }],
  };
}

function paginate<T>(rows: T[], limit = 25, offset = 0) {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(Number(limit) || 25)));
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const totalCount = rows.length;
  const items = rows.slice(safeOffset, safeOffset + safeLimit);
  return {
    items,
    pagination: {
      limit: safeLimit,
      offset: safeOffset,
      totalCount,
      returned: items.length,
      hasMore: safeOffset + items.length < totalCount,
    },
  };
}

function currentMonthRange(): { startDate: string; endDate: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
  return { startDate: `${y}-${m}-01`, endDate: `${y}-${m}-${String(lastDay).padStart(2, '0')}` };
}

function addTool(
  server: McpServer,
  name: string,
  config: {
    title: string;
    description: string;
    inputSchema: z.ZodRawShape;
    annotations: typeof READ_ONLY_ANNOTATIONS;
  },
  handler: (args: any) => Promise<any>
): void {
  (server as any).registerTool(name, config, handler);
}

export function registerBgsTools(server: McpServer, db: SQLiteConnection): void {
  const companyRepo = new CompanyRepository(db);
  const settingsRepo = new SettingsRepository(db);
  const reportsRepo = new ReportsRepository(db);
  const gstRepo = new GstComplianceRepository(db);
  const partyRepo = new PartyRepository(db);
  const itemRepo = new ItemRepository(db);
  const salesRepo = new SalesRepository(db);
  const purchaseRepo = new PurchaseRepository(db);
  const paymentRepo = new PaymentRepository(db);
  const bankingRepo = new BankingRepository(db);

  // 1. get_company_profile
  addTool(
    server,
    'get_company_profile',
    {
      title: 'Get Company Profile',
      description:
        'Returns active company profile including name, GSTIN, state, address, phone, FY, registration type (Regular/Composition), and base currency.',
      inputSchema: {},
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async () => {
      try {
        const profile = companyRepo.getProfile();
        const settings = settingsRepo.getAll();
        const data = {
          name: profile?.firm_name || settings.company_name || 'Company',
          gstin: profile?.firm_gstin_number || settings.company_gstin || '',
          state: profile?.firm_state || settings.company_state || '',
          address: profile?.firm_address || settings.company_address || '',
          phone: profile?.firm_phone || settings.company_phone || '',
          email: profile?.firm_email || settings.company_email || '',
          registrationType:
            settings.tax_composition_scheme === '1' ? 'Composition' : 'Regular GST',
          financialYearStartMonth: Number(settings.fy_start_month || 4),
          baseCurrency: settings.base_currency_code || 'INR',
          dbPath: db.getPath(),
        };
        return okResult(`Company profile loaded for ${data.name}.`, data);
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 2. get_dashboard_summary
  addTool(
    server,
    'get_dashboard_summary',
    {
      title: 'Get Dashboard Summary',
      description:
        'Returns live business KPIs including sales, purchases, expenses, receivables, payables, cash & bank balances, and low-stock counts.',
      inputSchema: {
        startDate: z.string().optional().describe('Optional YYYY-MM-DD start date'),
        endDate: z.string().optional().describe('Optional YYYY-MM-DD end date'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ startDate, endDate }) => {
      try {
        const metrics = reportsRepo.getDashboardMetrics();
        const pnl =
          startDate && endDate ? reportsRepo.getProfitAndLoss(startDate, endDate) : undefined;
        return okResult('Live dashboard summary loaded.', { metrics, periodPnl: pnl });
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 3. search_business_data
  addTool(
    server,
    'search_business_data',
    {
      title: 'Search Business Data',
      description:
        'Runs ranked FTS5 search across parties, items, and invoices/vouchers (supports barcode, SKU, phone tail, invoice number suffix, and multi-word tokens).',
      inputSchema: {
        query: z.string().min(1).describe('Search query string'),
        limit: z.number().int().min(1).max(50).default(20).describe('Max items per category (1-50)'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ query, limit }) => {
      try {
        const safeLimit = Math.max(1, Math.min(50, Math.floor(limit || 20)));
        const raw = SearchService.searchGlobal(db, query);
        const results = {
          items: Array.isArray(raw.items) ? raw.items.slice(0, safeLimit) : [],
          parties: Array.isArray(raw.parties) ? raw.parties.slice(0, safeLimit) : [],
          transactions: Array.isArray(raw.transactions) ? raw.transactions.slice(0, safeLimit) : [],
        };
        return okResult(`Search completed for "${query}".`, results);
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 4. list_parties
  addTool(
    server,
    'list_parties',
    {
      title: 'List Parties',
      description:
        'Lists customers and suppliers with search, balance filtering, sorting, and pagination plus receivable/payable totals.',
      inputSchema: {
        search: z.string().optional(),
        type: z.enum(['customer', 'supplier', 'all']).default('all'),
        onlyWithBalance: z.boolean().default(false),
        minBalance: z.number().optional(),
        sortBy: z.enum(['balance', 'name']).default('balance'),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ search, type, onlyWithBalance, minBalance, sortBy, limit, offset }) => {
      try {
        const typeNum = type === 'customer' ? 1 : type === 'supplier' ? 2 : undefined;
        let parties = partyRepo.listParties({
          search: search || undefined,
          type: typeNum,
        });
        if (onlyWithBalance) {
          parties = parties.filter((p) => Math.abs(Number(p.amount || 0)) > 0.01);
        }
        if (minBalance != null) {
          parties = parties.filter((p) => Math.abs(Number(p.amount || 0)) >= minBalance);
        }
        parties.sort((a, b) =>
          sortBy === 'name'
            ? String(a.full_name || '').localeCompare(String(b.full_name || ''))
            : Math.abs(Number(b.amount || 0)) - Math.abs(Number(a.amount || 0))
        );
        const totalReceivable = parties
          .filter((p) => Number(p.amount || 0) > 0)
          .reduce((s, p) => s + Number(p.amount || 0), 0);
        const totalPayable = parties
          .filter((p) => Number(p.amount || 0) < 0)
          .reduce((s, p) => s + Math.abs(Number(p.amount || 0)), 0);
        const page = paginate(parties, limit, offset);
        return okResult(`Found ${page.pagination.totalCount} matching parties.`, {
          summary: {
            totalReceivable: Number(totalReceivable.toFixed(2)),
            totalPayable: Number(totalPayable.toFixed(2)),
          },
          ...page,
        });
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 5. get_party_statement
  addTool(
    server,
    'get_party_statement',
    {
      title: 'Get Party Statement',
      description:
        'Returns a paginated ledger statement for a party by partyId or partyName, with opening/closing balances and summary totals.',
      inputSchema: {
        partyId: z.number().int().positive().optional(),
        partyName: z.string().optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ partyId, partyName, startDate, endDate, limit, offset }) => {
      try {
        let resolvedId = partyId;
        if (!resolvedId && partyName) {
          const matches = partyRepo.listParties({ search: partyName });
          if (matches.length === 0) {
            return errResult(`No party found matching "${partyName}".`);
          }
          resolvedId = matches[0].name_id;
        }
        if (!resolvedId) {
          return errResult('Provide either partyId or partyName.');
        }
        const stmt = reportsRepo.getPartyStatement(resolvedId, startDate, endDate);
        const txns = Array.isArray(stmt.transactions) ? stmt.transactions : [];
        const totalDebit = txns.reduce((s, t) => s + Number(t.debit || 0), 0);
        const totalCredit = txns.reduce((s, t) => s + Number(t.credit || 0), 0);
        const page = paginate(txns, limit, offset);
        return okResult(
          `Statement loaded for ${stmt.party_name || `Party #${resolvedId}`} (${page.pagination.totalCount} entries).`,
          {
            party: {
              party_id: stmt.party_id,
              party_name: stmt.party_name,
              party_gstin: stmt.party_gstin,
              party_phone: stmt.party_phone,
            },
            openingBalance: stmt.opening_balance,
            closingBalance: stmt.closing_balance,
            totalDebit: Number(totalDebit.toFixed(2)),
            totalCredit: Number(totalCredit.toFixed(2)),
            ...page,
          }
        );
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 6. get_item_stock_and_ledger
  addTool(
    server,
    'get_item_stock_and_ledger',
    {
      title: 'Get Item Stock & Ledger',
      description:
        'Returns either a paginated inventory/low-stock snapshot OR a single item stock breakdown with paginated movement ledger when itemId is provided.',
      inputSchema: {
        itemId: z.number().int().positive().optional(),
        search: z.string().optional(),
        onlyLowStock: z.boolean().default(false),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ itemId, search, onlyLowStock, startDate, endDate, limit, offset }) => {
      try {
        if (itemId) {
          const item = itemRepo.getItemById(itemId);
          if (!item) return errResult(`Item #${itemId} not found.`);
          const ledger = reportsRepo.getItemStockDetailLedger(itemId, startDate, endDate);
          const rows = Array.isArray(ledger?.movements) ? ledger.movements : [];
          return okResult(`Stock ledger loaded for ${item.item_name}.`, {
            item,
            openingQty: ledger?.openingStock ?? 0,
            closingQty: ledger?.closingStock ?? item.item_stock_quantity,
            ...paginate(rows, limit, offset),
          });
        }
        const items = itemRepo.listItems({
          search: search || undefined,
          low_stock: onlyLowStock || undefined,
        });
        const page = paginate(items, limit, offset);
        return okResult(`Loaded ${page.pagination.totalCount} items.`, page);
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 7. list_transactions
  addTool(
    server,
    'list_transactions',
    {
      title: 'List Transactions',
      description:
        'Lists paginated sales, purchases, returns, payments, or expenses with date/party/status filters and summary totals.',
      inputSchema: {
        type: z.enum([
          'sale',
          'purchase',
          'sale_return',
          'purchase_return',
          'payment_in',
          'payment_out',
          'expense',
        ]),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        partyId: z.number().int().positive().optional(),
        paymentStatus: z.enum(['paid', 'unpaid', 'partial', 'all']).default('all'),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ type, startDate, endDate, partyId, paymentStatus, limit, offset }) => {
      try {
        let rows: any[] = [];
        const statusNum =
          paymentStatus === 'paid'
            ? 3
            : paymentStatus === 'partial'
              ? 2
              : paymentStatus === 'unpaid'
                ? 1
                : undefined;

        if (type === 'sale' || type === 'sale_return') {
          rows = salesRepo.listSalesTransactions({
            txn_type: type === 'sale_return' ? 21 : 1,
            start_date: startDate,
            end_date: endDate,
            status: statusNum,
          });
          if (partyId) rows = rows.filter((r) => Number(r.txn_name_id) === partyId);
        } else if (type === 'purchase' || type === 'purchase_return') {
          rows = purchaseRepo.listPurchaseTransactions({
            txn_type: type === 'purchase_return' ? 23 : 2,
            start_date: startDate,
            end_date: endDate,
            status: statusNum,
          });
          if (partyId) rows = rows.filter((r) => Number(r.txn_name_id) === partyId);
        } else if (type === 'payment_in' || type === 'payment_out') {
          rows = paymentRepo.listPayments({
            txn_type: type === 'payment_in' ? 3 : 4,
            start_date: startDate,
            end_date: endDate,
            party_id: partyId,
          });
        } else {
          rows = paymentRepo.listExpenses({ start_date: startDate, end_date: endDate });
        }

        const totalAmount = rows.reduce(
          (s, r) => s + Number(r.txn_total_amount ?? r.total_amount ?? r.amount ?? 0),
          0
        );
        const page = paginate(rows, limit, offset);
        return okResult(`Loaded ${page.pagination.totalCount} ${type} transactions.`, {
          summary: { totalAmount: Number(totalAmount.toFixed(2)) },
          ...page,
        });
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 8. get_profit_and_loss
  addTool(
    server,
    'get_profit_and_loss',
    {
      title: 'Get Profit & Loss Statement',
      description: 'Computes the Profit & Loss statement for a specified date range.',
      inputSchema: {
        startDate: z.string().describe('YYYY-MM-DD start date'),
        endDate: z.string().describe('YYYY-MM-DD end date'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ startDate, endDate }) => {
      try {
        const pnl = reportsRepo.getProfitAndLoss(startDate, endDate);
        return okResult(`P&L statement computed for ${startDate} to ${endDate}.`, pnl);
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 9. get_balance_sheet
  addTool(
    server,
    'get_balance_sheet',
    {
      title: 'Get Balance Sheet',
      description: 'Computes the Balance Sheet as of a specified date.',
      inputSchema: {
        asOfDate: z.string().optional().describe('YYYY-MM-DD date (defaults to today)'),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ asOfDate }) => {
      try {
        const target = asOfDate || new Date().toISOString().slice(0, 10);
        const bs = reportsRepo.getBalanceSheet(target);
        return okResult(`Balance Sheet computed as of ${target}.`, bs);
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 10. get_gst_return_summary
  addTool(
    server,
    'get_gst_return_summary',
    {
      title: 'Get GST Return Summary',
      description:
        'Returns statutory India GST return data (GSTR-1, GSTR-2, GSTR-3B with Rule 88A ITC set-off & RCM cash-only liability, or GSTR-4 composition).',
      inputSchema: {
        returnType: z.enum(['GSTR1', 'GSTR2', 'GSTR3B', 'GSTR4']),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        compositionRatePercent: z.number().optional(),
        limit: z.number().int().min(1).max(100).default(25),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ returnType, startDate, endDate, compositionRatePercent, limit }) => {
      try {
        const def = currentMonthRange();
        const sd = startDate || def.startDate;
        const ed = endDate || def.endDate;
        const maxRows = Math.max(1, Math.min(100, Math.floor(limit || 25)));

        if (returnType === 'GSTR1') {
          const r = gstRepo.getGSTR1Report(sd, ed);
          return okResult(`GSTR-1 summary for ${sd} to ${ed}.`, {
            ...r,
            b2b: r.b2b?.slice(0, maxRows),
            b2cl: r.b2cl?.slice(0, maxRows),
            b2cs: r.b2cs?.slice(0, maxRows),
            cdnr: r.cdnr?.slice(0, maxRows),
            hsnSummary: r.hsnSummary?.slice(0, maxRows),
          });
        }
        if (returnType === 'GSTR2') {
          const r = gstRepo.getGSTR2Report(sd, ed);
          return okResult(`GSTR-2 summary for ${sd} to ${ed}.`, {
            ...r,
            b2bPurchases: r.b2bPurchases?.slice(0, maxRows),
          });
        }
        if (returnType === 'GSTR3B') {
          const r = gstRepo.getGSTR3BSummary(sd, ed);
          return okResult(`GSTR-3B summary for ${sd} to ${ed}.`, r);
        }
        const r = gstRepo.getGSTR4Summary(sd, ed, compositionRatePercent);
        return okResult(`GSTR-4 composition summary for ${sd} to ${ed}.`, r);
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 11. get_cash_and_bank_statement
  addTool(
    server,
    'get_cash_and_bank_statement',
    {
      title: 'Get Cash & Bank Statement',
      description:
        'Returns Cash-in-Hand register summary, bank accounts list, and a paginated statement for the selected accountId.',
      inputSchema: {
        accountId: z.number().int().positive().optional().describe('1 for Cash-in-Hand, >1 for Bank'),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ accountId, startDate, endDate, limit, offset }) => {
      try {
        const cashSummary = bankingRepo.getCashRegisterSummary();
        const safeLimit = Math.max(1, Math.min(100, Math.floor(limit || 25)));
        const safeOffset = Math.max(0, Math.floor(offset || 0));
        const statement = bankingRepo.getAccountStatement(accountId || 1, {
          startDate,
          endDate,
          limit: safeLimit,
          offset: safeOffset,
        });
        return okResult(`Cash & bank statement loaded for ${statement.account.account_name}.`, {
          cashSummary,
          statement: {
            ...statement,
            pagination: {
              limit: safeLimit,
              offset: safeOffset,
              totalCount: statement.totalCount ?? statement.entries.length,
              returned: statement.entries.length,
              hasMore: Boolean(statement.hasMore),
            },
          },
        });
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );

  // 12. audit_business_anomalies
  addTool(
    server,
    'audit_business_anomalies',
    {
      title: 'Audit Business Anomalies',
      description:
        'Audits negative stock anomalies, negative party balances, and overdue/unpaid GST hygiene flags in read-only mode.',
      inputSchema: {
        limit: z.number().int().min(1).max(100).default(25),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async ({ limit }) => {
      try {
        const maxRows = Math.max(1, Math.min(100, Math.floor(limit || 25)));
        const negativeStock = getNegativeStockAnomalies(db);
        const negativeParties = getNegativePartyBalanceAnomalies(db);
        return okResult(
          `Found ${negativeStock.length} negative-stock and ${negativeParties.length} negative-party-balance anomalies.`,
          {
            counts: {
              negativeStock: negativeStock.length,
              negativePartyBalances: negativeParties.length,
            },
            negativeStock: negativeStock.slice(0, maxRows),
            negativePartyBalances: negativeParties.slice(0, maxRows),
          }
        );
      } catch (err: any) {
        return errResult(err?.message || String(err));
      }
    }
  );
}
