import { parentPort, workerData } from 'worker_threads';
import { SQLiteConnection } from './connection';
import { ReportsRepository } from './repositories/reports.repo';
import { GstComplianceRepository } from './repositories/gst-compliance.repo';
import { BankingRepository } from './repositories/banking.repo';
import { SalesRepository } from './repositories/sales.repo';
import { PurchaseRepository } from './repositories/purchase.repo';
import { PaymentRepository } from './repositories/payment.repo';
import { PartyRepository } from './repositories/party.repo';
import { ItemRepository } from './repositories/item.repo';
import { SearchService } from '../services/search.service';

type WorkerRequest =
  | { type: 'run'; id: number; op: string; payload?: any }
  | { type: 'close' };

let conn: SQLiteConnection | null = null;
let reportsRepo: ReportsRepository | null = null;
let gstRepo: GstComplianceRepository | null = null;
let bankingRepo: BankingRepository | null = null;
let salesRepo: SalesRepository | null = null;
let purchaseRepo: PurchaseRepository | null = null;
let paymentRepo: PaymentRepository | null = null;
let partyRepo: PartyRepository | null = null;
let itemRepo: ItemRepository | null = null;

async function ensureOpen(): Promise<void> {
  if (conn && conn.isOpen()) return;
  const dbPath = String(workerData?.dbPath || '').trim();
  if (!dbPath) {
    throw new Error('Read worker started without a database path.');
  }
  conn = await SQLiteConnection.open(dbPath, { readonly: true });
  reportsRepo = new ReportsRepository(conn);
  gstRepo = new GstComplianceRepository(conn);
  bankingRepo = new BankingRepository(conn);
  salesRepo = new SalesRepository(conn);
  purchaseRepo = new PurchaseRepository(conn);
  paymentRepo = new PaymentRepository(conn);
  partyRepo = new PartyRepository(conn);
  itemRepo = new ItemRepository(conn);
}

function executeOp(op: string, payload: any): any {
  if (!reportsRepo || !gstRepo || !bankingRepo || !salesRepo || !purchaseRepo || !paymentRepo || !partyRepo || !itemRepo) {
    throw new Error('Read worker repositories are not initialized.');
  }
  switch (op) {
    case 'reports:runReport':
      return reportsRepo.runReport(payload?.reportId, payload?.params || {});
    case 'reports:getProfitAndLoss':
      return reportsRepo.getProfitAndLoss(payload?.startDate, payload?.endDate);
    case 'reports:getBalanceSheet':
      return reportsRepo.getBalanceSheet(payload?.asOfDate);
    case 'reports:getCashFlowStatement':
      return reportsRepo.getCashFlowStatement(payload?.startDate, payload?.endDate);
    case 'reports:getBillWiseProfit':
      return reportsRepo.getBillWiseProfit(payload?.startDate, payload?.endDate);
    case 'reports:getStockSummary':
      return reportsRepo.getStockSummaryReport(payload?.startDate, payload?.endDate, payload?.categoryId);
    case 'reports:getItemStockDetailLedger':
      return reportsRepo.getItemStockDetailLedger(payload?.itemId, payload?.startDate, payload?.endDate);
    case 'reports:getPartyStatement':
      return reportsRepo.getPartyStatement(payload?.partyId, payload?.startDate, payload?.endDate);
    case 'reports:getPartyAging':
      return reportsRepo.getPartyAgingReport(payload?.type, payload?.asOfDate);
    case 'reports:getDashboardMetrics':
      return reportsRepo.getDashboardMetrics();
    case 'reports:getSalesGraphData':
      return reportsRepo.getSalesGraphData(payload?.period || 'this_month');
    case 'reports:getDeepBusinessAnalytics':
      return reportsRepo.getDeepBusinessAnalytics(payload?.startDate, payload?.endDate, payload?.mode);
    case 'reports:getAnalyticsDrilldown':
      return reportsRepo.getAnalyticsDrilldown(payload);
    case 'reports:getContextAnalytics':
      return reportsRepo.getContextAnalytics(payload);
    case 'gst:getGSTR1':
      return gstRepo.getGSTR1Report(payload?.startDate, payload?.endDate);
    case 'gst:getGSTR2':
      return gstRepo.getGSTR2Report(payload?.startDate, payload?.endDate);
    case 'gst:getGSTR3B':
      return gstRepo.getGSTR3BSummary(payload?.startDate, payload?.endDate);
    case 'gst:getGSTR4':
      return gstRepo.getGSTR4Summary(
        payload?.startDate,
        payload?.endDate,
        payload?.compositionRatePercent
      );
    case 'banking:get-cash-summary':
      return bankingRepo.getCashRegisterSummary(payload?.filter);
    case 'banking:get-account-statement':
      return bankingRepo.getAccountStatement(payload?.accountId, payload?.filter);
    case 'sales:list':
      return salesRepo.listSalesTransactions(payload?.filter);
    case 'purchase:list':
      return purchaseRepo.listPurchaseTransactions(payload?.filter);
    case 'payment:list':
      return paymentRepo.listPayments(payload?.filter);
    case 'payment:getSummaryStats':
      return paymentRepo.getPaymentSummaryStats(payload?.txnType, payload?.filter);
    case 'payment:list-expenses':
      return paymentRepo.listExpenses(payload?.filter);
    case 'party:list':
      return partyRepo.listParties(payload?.filter);
    case 'item:list':
      return itemRepo.listItems(payload?.filter);
    case 'search:itemsPaged':
      if (!conn) throw new Error('Read worker DB not open.');
      return SearchService.searchItemsPaged(conn, payload || {});
    case 'search:partiesPaged':
      if (!conn) throw new Error('Read worker DB not open.');
      return SearchService.searchPartiesPaged(conn, payload || {});
    case 'search:transactionsPaged':
      if (!conn) throw new Error('Read worker DB not open.');
      return SearchService.searchTransactionsPaged(conn, payload || {});
    default:
      throw new Error(`Unsupported read-worker operation: ${op}`);
  }
}

function closeConnection(): void {
  if (conn) {
    try {
      conn.close();
    } catch {
      // ignore close errors during teardown
    }
    conn = null;
    reportsRepo = null;
    gstRepo = null;
    bankingRepo = null;
    salesRepo = null;
    purchaseRepo = null;
    paymentRepo = null;
    partyRepo = null;
    itemRepo = null;
  }
}

if (parentPort) {
  parentPort.on('message', async (msg: WorkerRequest) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'close') {
      closeConnection();
      parentPort?.postMessage({ type: 'closed' });
      return;
    }
    if (msg.type === 'run') {
      try {
        await ensureOpen();
        const data = executeOp(msg.op, msg.payload);
        parentPort?.postMessage({ type: 'result', id: msg.id, ok: true, data });
      } catch (err: any) {
        parentPort?.postMessage({
          type: 'result',
          id: msg.id,
          ok: false,
          error: err?.message || String(err),
        });
      }
    }
  });
}
