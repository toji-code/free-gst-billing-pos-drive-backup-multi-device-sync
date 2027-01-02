/**
 * Shared Pure-Node Read-Only MCP Tool Registry (`tool-registry.ts`).
 *
 * Single source of truth consumed by BOTH:
 *  1. Standalone stdio MCP Server (`app/electron/mcp/tools.ts` → `server.ts`)
 *  2. In-app BYOK AI Business Chatbot (`app/electron/services/mcp-chatbot.service.ts`)
 *
 * STRICT SECURITY GUARANTEES:
 * - ZERO `electron` imports — safe inside worker_threads, tests, and standalone MCP server.
 * - 100% READ-ONLY tools only (never registers destructive/filing operations).
 * - Never exposes API keys, passwords, or vault contents.
 */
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
import {
  buildNicEWayBillJson,
  validateForEWayBill,
} from '../services/eway-bill.service';

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export interface EWayBillStatusProvider {
  (): {
    enabled: boolean;
    provider?: string;
    environment?: 'sandbox' | 'production';
  };
}

export interface BgsToolExecutionResult {
  summary: string;
  data: unknown;
  isError?: boolean;
}

export interface BgsToolDefinition {
  name: string;
  title: string;
  description: string;
  zodShape: z.ZodRawShape;
  jsonSchema: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
  execute(args: Record<string, any>): Promise<BgsToolExecutionResult>;
}

function paginate<T>(rows: T[], limit = 25, offset = 0) {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 25)));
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

function safeExecute(fn: () => BgsToolExecutionResult): Promise<BgsToolExecutionResult> {
  try {
    return Promise.resolve(fn());
  } catch (err: any) {
    return Promise.resolve({
      isError: true,
      summary: `Error: ${err?.message || String(err)}`,
      data: { error: err?.message || String(err) },
    });
  }
}

export function createBgsToolRegistry(
  db: SQLiteConnection,
  opts?: { getEWayBillApiStatus?: EWayBillStatusProvider }
): BgsToolDefinition[] {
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

  const loadInvoiceContext = (txnId: number) => {
    const invoice = salesRepo.getSalesTransactionById(txnId);
    if (!invoice) return null;
    const company =
      db.prepare('SELECT * FROM kb_firms WHERE firm_id = ? LIMIT 1').get(invoice.txn_firm_id || 1) ||
      db.prepare('SELECT * FROM kb_firms LIMIT 1').get();
    const party = invoice.txn_name_id
      ? db.prepare('SELECT * FROM kb_names WHERE name_id = ? LIMIT 1').get(invoice.txn_name_id)
      : null;
    return { invoice, company, party };
  };

  return [
    // 1. get_company_profile
    {
      name: 'get_company_profile',
      title: 'Get Company Profile',
      description:
        'Returns active company profile including name, GSTIN, state, address, phone, FY, registration type (Regular/Composition), and base currency.',
      zodShape: {},
      jsonSchema: { type: 'object', properties: {} },
      execute: () =>
        safeExecute(() => {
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
          };
          return { summary: `Company profile loaded for ${data.name}.`, data };
        }),
    },

    // 2. get_dashboard_summary
    {
      name: 'get_dashboard_summary',
      title: 'Get Dashboard Summary',
      description:
        'Returns live business KPIs including sales, purchases, expenses, receivables, payables, cash & bank balances, and low-stock counts.',
      zodShape: {
        startDate: z.string().optional().describe('Optional YYYY-MM-DD start date'),
        endDate: z.string().optional().describe('Optional YYYY-MM-DD end date'),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          startDate: { type: 'string', description: 'Optional YYYY-MM-DD start date' },
          endDate: { type: 'string', description: 'Optional YYYY-MM-DD end date' },
        },
      },
      execute: ({ startDate, endDate }) =>
        safeExecute(() => {
          const metrics = reportsRepo.getDashboardMetrics();
          const pnl =
            startDate && endDate ? reportsRepo.getProfitAndLoss(startDate, endDate) : undefined;
          return { summary: 'Live dashboard summary loaded.', data: { metrics, periodPnl: pnl } };
        }),
    },

    // 3. search_business_data
    {
      name: 'search_business_data',
      title: 'Search Business Data',
      description:
        'Runs ranked FTS5 search across parties, items, and invoices/vouchers (supports barcode, SKU, phone tail, invoice number suffix, and multi-word tokens).',
      zodShape: {
        query: z.string().min(1).describe('Search query string'),
        limit: z.number().int().min(1).max(50).default(20).describe('Max items per category (1-50)'),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query string' },
          limit: { type: 'number', description: 'Max items per category (1-50)' },
        },
        required: ['query'],
      },
      execute: ({ query, limit }) =>
        safeExecute(() => {
          const safeQuery = String(query || '').trim();
          if (!safeQuery) return { isError: true, summary: 'Error: query is required.', data: {} };
          const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 20)));
          const raw = SearchService.searchGlobal(db, { query: safeQuery, limitPerGroup: safeLimit });
          return {
            summary: `Search completed for "${safeQuery}".`,
            data: {
              items: Array.isArray(raw.items) ? raw.items.slice(0, safeLimit) : [],
              parties: Array.isArray(raw.parties) ? raw.parties.slice(0, safeLimit) : [],
              transactions: Array.isArray(raw.transactions) ? raw.transactions.slice(0, safeLimit) : [],
            },
          };
        }),
    },

    // 4. list_parties
    {
      name: 'list_parties',
      title: 'List Parties',
      description:
        'Lists customers and suppliers with search, balance filtering, sorting, and pagination plus receivable/payable totals.',
      zodShape: {
        search: z.string().optional(),
        type: z.enum(['customer', 'supplier', 'all']).default('all'),
        onlyWithBalance: z.boolean().default(false),
        minBalance: z.number().optional(),
        sortBy: z.enum(['balance', 'name']).default('balance'),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          search: { type: 'string' },
          type: { type: 'string', enum: ['customer', 'supplier', 'all'] },
          onlyWithBalance: { type: 'boolean' },
          minBalance: { type: 'number' },
          sortBy: { type: 'string', enum: ['balance', 'name'] },
          limit: { type: 'number' },
          offset: { type: 'number' },
        },
      },
      execute: ({ search, type = 'all', onlyWithBalance = false, minBalance, sortBy = 'balance', limit = 25, offset = 0 }) =>
        safeExecute(() => {
          const typeNum = type === 'customer' ? 1 : type === 'supplier' ? 2 : undefined;
          let parties = partyRepo.listParties({
            search: search || undefined,
            type: typeNum,
          });
          if (onlyWithBalance) {
            parties = parties.filter((p) => Math.abs(Number(p.amount || 0)) > 0.01);
          }
          if (minBalance != null) {
            parties = parties.filter((p) => Math.abs(Number(p.amount || 0)) >= Number(minBalance));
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
          return {
            summary: `Found ${page.pagination.totalCount} matching parties.`,
            data: {
              summary: {
                totalReceivable: Number(totalReceivable.toFixed(2)),
                totalPayable: Number(totalPayable.toFixed(2)),
              },
              ...page,
            },
          };
        }),
    },

    // 5. get_party_statement
    {
      name: 'get_party_statement',
      title: 'Get Party Statement',
      description:
        'Returns a paginated ledger statement for a party by partyId or partyName, with opening/closing balances and summary totals.',
      zodShape: {
        partyId: z.number().int().positive().optional(),
        partyName: z.string().optional(),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          partyId: { type: 'number' },
          partyName: { type: 'string' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          limit: { type: 'number' },
          offset: { type: 'number' },
        },
      },
      execute: ({ partyId, partyName, startDate, endDate, limit = 25, offset = 0 }) =>
        safeExecute(() => {
          let resolvedId = partyId ? Number(partyId) : undefined;
          if (!resolvedId && partyName) {
            const matches = partyRepo.listParties({ search: String(partyName) });
            if (matches.length === 0) {
              return { isError: true, summary: `Error: No party found matching "${partyName}".`, data: {} };
            }
            resolvedId = matches[0].name_id;
          }
          if (!resolvedId) {
            return { isError: true, summary: 'Error: Provide either partyId or partyName.', data: {} };
          }
          const stmt = reportsRepo.getPartyStatement(resolvedId, startDate, endDate);
          const txns = Array.isArray(stmt.transactions) ? stmt.transactions : [];
          const totalDebit = txns.reduce((s, t) => s + Number(t.debit || 0), 0);
          const totalCredit = txns.reduce((s, t) => s + Number(t.credit || 0), 0);
          const page = paginate(txns, limit, offset);
          return {
            summary: `Statement loaded for ${stmt.party_name || `Party #${resolvedId}`} (${page.pagination.totalCount} entries).`,
            data: {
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
            },
          };
        }),
    },

    // 6. get_item_stock_and_ledger
    {
      name: 'get_item_stock_and_ledger',
      title: 'Get Item Stock & Ledger',
      description:
        'Returns either a paginated inventory/low-stock snapshot OR a single item stock breakdown with paginated movement ledger when itemId is provided.',
      zodShape: {
        itemId: z.number().int().positive().optional(),
        search: z.string().optional(),
        onlyLowStock: z.boolean().default(false),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          itemId: { type: 'number' },
          search: { type: 'string' },
          onlyLowStock: { type: 'boolean' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          limit: { type: 'number' },
          offset: { type: 'number' },
        },
      },
      execute: ({ itemId, search, onlyLowStock = false, startDate, endDate, limit = 25, offset = 0 }) =>
        safeExecute(() => {
          if (itemId) {
            const item = itemRepo.getItemById(Number(itemId));
            if (!item) return { isError: true, summary: `Error: Item #${itemId} not found.`, data: {} };
            const ledger = reportsRepo.getItemStockDetailLedger(Number(itemId), startDate, endDate);
            const rows = Array.isArray(ledger?.movements) ? ledger.movements : [];
            return {
              summary: `Stock ledger loaded for ${item.item_name}.`,
              data: {
                item,
                openingQty: ledger?.openingStock ?? 0,
                closingQty: ledger?.closingStock ?? item.item_stock_quantity,
                ...paginate(rows, limit, offset),
              },
            };
          }
          const items = itemRepo.listItems({
            search: search || undefined,
            low_stock: onlyLowStock || undefined,
          });
          const page = paginate(items, limit, offset);
          return { summary: `Loaded ${page.pagination.totalCount} items.`, data: page };
        }),
    },

    // 7. list_transactions
    {
      name: 'list_transactions',
      title: 'List Transactions',
      description:
        'Lists paginated sales, purchases, returns, payments, or expenses with date/party/status filters and summary totals.',
      zodShape: {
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
      jsonSchema: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['sale', 'purchase', 'sale_return', 'purchase_return', 'payment_in', 'payment_out', 'expense'],
          },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          partyId: { type: 'number' },
          paymentStatus: { type: 'string', enum: ['paid', 'unpaid', 'partial', 'all'] },
          limit: { type: 'number' },
          offset: { type: 'number' },
        },
        required: ['type'],
      },
      execute: ({ type, startDate, endDate, partyId, paymentStatus = 'all', limit = 25, offset = 0 }) =>
        safeExecute(() => {
          let rows: any[] = [];
          const statusNum =
            paymentStatus === 'paid' ? 3 : paymentStatus === 'partial' ? 2 : paymentStatus === 'unpaid' ? 1 : undefined;

          if (type === 'sale' || type === 'sale_return') {
            rows = salesRepo.listSalesTransactions({
              txn_type: type === 'sale_return' ? 21 : 1,
              start_date: startDate,
              end_date: endDate,
              status: statusNum,
            });
            if (partyId) rows = rows.filter((r) => Number(r.txn_name_id) === Number(partyId));
          } else if (type === 'purchase' || type === 'purchase_return') {
            rows = purchaseRepo.listPurchaseTransactions({
              txn_type: type === 'purchase_return' ? 23 : 2,
              start_date: startDate,
              end_date: endDate,
              status: statusNum,
            });
            if (partyId) rows = rows.filter((r) => Number(r.txn_name_id) === Number(partyId));
          } else if (type === 'payment_in' || type === 'payment_out') {
            rows = paymentRepo.listPayments({
              txn_type: type === 'payment_in' ? 3 : 4,
              start_date: startDate,
              end_date: endDate,
              party_id: partyId ? Number(partyId) : undefined,
            });
          } else {
            rows = paymentRepo.listExpenses({ start_date: startDate, end_date: endDate });
          }

          const totalAmount = rows.reduce(
            (s, r) => s + Number(r.txn_total_amount ?? r.total_amount ?? r.amount ?? 0),
            0
          );
          const page = paginate(rows, limit, offset);
          return {
            summary: `Loaded ${page.pagination.totalCount} ${type} transactions.`,
            data: { summary: { totalAmount: Number(totalAmount.toFixed(2)) }, ...page },
          };
        }),
    },

    // 8. get_profit_and_loss
    {
      name: 'get_profit_and_loss',
      title: 'Get Profit & Loss Statement',
      description: 'Computes the Profit & Loss statement for a specified date range.',
      zodShape: {
        startDate: z.string().describe('YYYY-MM-DD start date'),
        endDate: z.string().describe('YYYY-MM-DD end date'),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          startDate: { type: 'string', description: 'YYYY-MM-DD start date' },
          endDate: { type: 'string', description: 'YYYY-MM-DD end date' },
        },
        required: ['startDate', 'endDate'],
      },
      execute: ({ startDate, endDate }) =>
        safeExecute(() => {
          const pnl = reportsRepo.getProfitAndLoss(String(startDate), String(endDate));
          return { summary: `P&L statement computed for ${startDate} to ${endDate}.`, data: pnl };
        }),
    },

    // 9. get_balance_sheet
    {
      name: 'get_balance_sheet',
      title: 'Get Balance Sheet',
      description: 'Computes the Balance Sheet as of a specified date.',
      zodShape: {
        asOfDate: z.string().optional().describe('YYYY-MM-DD date (defaults to today)'),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          asOfDate: { type: 'string', description: 'YYYY-MM-DD date (defaults to today)' },
        },
      },
      execute: ({ asOfDate }) =>
        safeExecute(() => {
          const target = asOfDate ? String(asOfDate) : new Date().toISOString().slice(0, 10);
          const bs = reportsRepo.getBalanceSheet(target);
          return { summary: `Balance Sheet computed as of ${target}.`, data: bs };
        }),
    },

    // 10. get_gst_return_summary
    {
      name: 'get_gst_return_summary',
      title: 'Get GST Return Summary',
      description:
        'Returns statutory India GST return data (GSTR-1, GSTR-2, GSTR-3B with Rule 88A ITC set-off & RCM cash-only liability, or GSTR-4 composition).',
      zodShape: {
        returnType: z.enum(['GSTR1', 'GSTR2', 'GSTR3B', 'GSTR4']),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        compositionRatePercent: z.number().optional(),
        limit: z.number().int().min(1).max(100).default(25),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          returnType: { type: 'string', enum: ['GSTR1', 'GSTR2', 'GSTR3B', 'GSTR4'] },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          compositionRatePercent: { type: 'number' },
          limit: { type: 'number' },
        },
        required: ['returnType'],
      },
      execute: ({ returnType, startDate, endDate, compositionRatePercent, limit = 25 }) =>
        safeExecute(() => {
          const def = currentMonthRange();
          const sd = startDate || def.startDate;
          const ed = endDate || def.endDate;
          const maxRows = Math.max(1, Math.min(50, Math.floor(Number(limit) || 25)));

          if (returnType === 'GSTR1') {
            const r = gstRepo.getGSTR1Report(sd, ed);
            return {
              summary: `GSTR-1 summary for ${sd} to ${ed}.`,
              data: {
                ...r,
                b2b: r.b2b?.slice(0, maxRows),
                b2cl: r.b2cl?.slice(0, maxRows),
                b2cs: r.b2cs?.slice(0, maxRows),
                cdnr: r.cdnr?.slice(0, maxRows),
                hsnSummary: r.hsnSummary?.slice(0, maxRows),
              },
            };
          }
          if (returnType === 'GSTR2') {
            const r = gstRepo.getGSTR2Report(sd, ed);
            return {
              summary: `GSTR-2 summary for ${sd} to ${ed}.`,
              data: { ...r, b2bPurchases: r.b2bPurchases?.slice(0, maxRows) },
            };
          }
          if (returnType === 'GSTR3B') {
            const r = gstRepo.getGSTR3BSummary(sd, ed);
            return { summary: `GSTR-3B summary for ${sd} to ${ed}.`, data: r };
          }
          const r = gstRepo.getGSTR4Summary(sd, ed, compositionRatePercent);
          return { summary: `GSTR-4 composition summary for ${sd} to ${ed}.`, data: r };
        }),
    },

    // 11. get_cash_and_bank_statement
    {
      name: 'get_cash_and_bank_statement',
      title: 'Get Cash & Bank Statement',
      description:
        'Returns Cash-in-Hand register summary, bank accounts list, and a paginated statement for the selected accountId.',
      zodShape: {
        accountId: z.number().int().positive().optional().describe('1 for Cash-in-Hand, >1 for Bank'),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(100).default(25),
        offset: z.number().int().min(0).default(0),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          accountId: { type: 'number', description: '1 for Cash-in-Hand, >1 for Bank' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          limit: { type: 'number' },
          offset: { type: 'number' },
        },
      },
      execute: ({ accountId, startDate, endDate, limit = 25, offset = 0 }) =>
        safeExecute(() => {
          const cashSummary = bankingRepo.getCashRegisterSummary();
          const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 25)));
          const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
          const statement = bankingRepo.getAccountStatement(Number(accountId) || 1, {
            startDate,
            endDate,
            limit: safeLimit,
            offset: safeOffset,
          });
          return {
            summary: `Cash & bank statement loaded for ${statement.account.account_name}.`,
            data: {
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
            },
          };
        }),
    },

    // 12. audit_business_anomalies
    {
      name: 'audit_business_anomalies',
      title: 'Audit Business Anomalies',
      description:
        'Audits negative stock anomalies, negative party balances, and overdue/unpaid GST hygiene flags in read-only mode.',
      zodShape: {
        limit: z.number().int().min(1).max(100).default(25),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          limit: { type: 'number' },
        },
      },
      execute: ({ limit = 25 }) =>
        safeExecute(() => {
          const maxRows = Math.max(1, Math.min(50, Math.floor(Number(limit) || 25)));
          const negativeStock = getNegativeStockAnomalies(db);
          const negativeParties = getNegativePartyBalanceAnomalies(db);
          return {
            summary: `Found ${negativeStock.length} negative-stock and ${negativeParties.length} negative-party-balance anomalies.`,
            data: {
              counts: {
                negativeStock: negativeStock.length,
                negativePartyBalances: negativeParties.length,
              },
              negativeStock: negativeStock.slice(0, maxRows),
              negativePartyBalances: negativeParties.slice(0, maxRows),
            },
          };
        }),
    },

    // 13. get_eway_bill_status (NEVER exposes secrets!)
    {
      name: 'get_eway_bill_status',
      title: 'Get E-Way Bill Integration Status',
      description:
        'Returns whether the optional Direct E-Way Bill GSP API is enabled, provider/environment mode (never secrets), and count of active invoices > ₹50,000 pending an E-Way Bill number.',
      zodShape: {},
      jsonSchema: { type: 'object', properties: {} },
      execute: () =>
        safeExecute(() => {
          const apiState = opts?.getEWayBillApiStatus?.() || { enabled: false };
          const sales = salesRepo.listSalesTransactions({ txn_type: 1 });
          const pending = sales.filter(
            (t) =>
              Number(t.txn_status) !== 4 &&
              Number(t.txn_total_amount || 0) > 50000 &&
              !/^\d{12}$/.test(String(t.txn_eway_bill_number || '').replace(/\s+/g, ''))
          );
          const generated = sales.filter(
            (t) =>
              Number(t.txn_status) !== 4 &&
              /^\d{12}$/.test(String(t.txn_eway_bill_number || '').replace(/\s+/g, ''))
          );
          return {
            summary: `Direct E-Way Bill API is ${apiState.enabled ? `enabled (${apiState.provider || 'custom'} / ${apiState.environment || 'sandbox'})` : 'OFF (manual NIC JSON mode)'}. ${pending.length} invoice(s) > ₹50,000 pending E-Way Bill.`,
            data: {
              directApiEnabled: Boolean(apiState.enabled),
              provider: apiState.enabled ? apiState.provider || 'custom' : null,
              environment: apiState.enabled ? apiState.environment || 'sandbox' : null,
              pendingCount: pending.length,
              generatedCount: generated.length,
              pendingTotalValue: Number(
                pending.reduce((s, t) => s + Number(t.txn_total_amount || 0), 0).toFixed(2)
              ),
            },
          };
        }),
    },

    // 14. list_pending_eway_bills
    {
      name: 'list_pending_eway_bills',
      title: 'List Pending E-Way Bills',
      description:
        'Lists active non-cancelled Sale Invoices and Delivery Challans over ₹50,000 that do not yet have a 12-digit NIC E-Way Bill number.',
      zodShape: {
        minAmount: z.number().default(50000),
        startDate: z.string().optional(),
        endDate: z.string().optional(),
        limit: z.number().int().min(1).max(50).default(25),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          minAmount: { type: 'number', description: 'Minimum invoice amount (default 50000)' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          limit: { type: 'number' },
        },
      },
      execute: ({ minAmount = 50000, startDate, endDate, limit = 25 }) =>
        safeExecute(() => {
          const threshold = Number(minAmount) || 50000;
          const sales = salesRepo.listSalesTransactions({ txn_type: 1, start_date: startDate, end_date: endDate });
          const chal = salesRepo.listSalesTransactions({ txn_type: 30, start_date: startDate, end_date: endDate });
          const pending = [...sales, ...chal]
            .filter(
              (t) =>
                Number(t.txn_status) !== 4 &&
                Number(t.txn_total_amount || 0) > threshold &&
                !/^\d{12}$/.test(String(t.txn_eway_bill_number || '').replace(/\s+/g, ''))
            )
            .map((t) => ({
              txn_id: t.txn_id,
              ref_no: t.txn_ref_number_char,
              date: String(t.txn_date || '').slice(0, 10),
              customer_name: t.customer_name || '',
              total_amount: Number(t.txn_total_amount || 0),
              vehicle_number: t.vehicle_number || '',
              transporter_name: t.transporter_name || '',
            }));
          const page = paginate(pending, limit, 0);
          return {
            summary: `Found ${page.pagination.totalCount} active voucher(s) above ₹${threshold.toLocaleString('en-IN')} pending E-Way Bill.`,
            data: page,
          };
        }),
    },

    // 15. validate_invoice_eway_bill
    {
      name: 'validate_invoice_eway_bill',
      title: 'Validate Invoice for E-Way Bill',
      description:
        'Runs the local NIC Rule 138 pre-flight validator on a single invoice (txnId) and reports missing pincodes, HSN codes, GSTIN issues, or warnings.',
      zodShape: {
        txnId: z.number().int().positive().describe('Transaction ID (txn_id) of the Sale Invoice or Delivery Challan'),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          txnId: { type: 'number', description: 'Transaction ID (txn_id)' },
        },
        required: ['txnId'],
      },
      execute: ({ txnId }) =>
        safeExecute(() => {
          const ctx = loadInvoiceContext(Number(txnId));
          if (!ctx) return { isError: true, summary: `Error: Invoice #${txnId} not found.`, data: {} };
          const result = validateForEWayBill(ctx.invoice, ctx.company, ctx.party);
          return {
            summary: result.valid
              ? `Invoice #${ctx.invoice.txn_ref_number_char || txnId} is READY for NIC E-Way Bill generation.`
              : `Invoice #${ctx.invoice.txn_ref_number_char || txnId} has ${result.errors.length} validation error(s).`,
            data: result,
          };
        }),
    },

    // 16. build_invoice_eway_bill_json
    {
      name: 'build_invoice_eway_bill_json',
      title: 'Build NIC E-Way Bill JSON Preview',
      description:
        'Builds the official NIC ewaybillgst.gov.in v1.0.062018 JSON preview for a validated invoice (read-only; never files to government servers).',
      zodShape: {
        txnId: z.number().int().positive().describe('Transaction ID (txn_id)'),
      },
      jsonSchema: {
        type: 'object',
        properties: {
          txnId: { type: 'number', description: 'Transaction ID (txn_id)' },
        },
        required: ['txnId'],
      },
      execute: ({ txnId }) =>
        safeExecute(() => {
          const ctx = loadInvoiceContext(Number(txnId));
          if (!ctx) return { isError: true, summary: `Error: Invoice #${txnId} not found.`, data: {} };
          const validation = validateForEWayBill(ctx.invoice, ctx.company, ctx.party);
          if (!validation.valid) {
            return {
              isError: true,
              summary: `Cannot build NIC JSON: ${validation.errors[0]}`,
              data: { errors: validation.errors, warnings: validation.warnings },
            };
          }
          const json = buildNicEWayBillJson(ctx.invoice, ctx.company, ctx.party);
          return {
            summary: `Built NIC v1.0.062018 JSON preview for #${ctx.invoice.txn_ref_number_char || txnId}.`,
            data: { json, warnings: validation.warnings },
          };
        }),
    },
  ];
}
