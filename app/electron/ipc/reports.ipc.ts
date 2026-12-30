import { ipcMain } from 'electron';
import { SQLiteConnection } from '../db/connection';
import { ReportsRepository } from '../db/repositories/reports.repo';
import { GstComplianceRepository } from '../db/repositories/gst-compliance.repo';
import { GstTaxReportExportService } from '../services/gst-tax-report-export.service';
import { getActiveDatabasePath, getDatabaseConnection } from '../db/connection';
import { isSupersededTaskError, readWorkerClient } from '../db/read-worker-client';
import {
  getNegativePartyBalanceAnomalies,
  getNegativeStockAnomalies,
  resolveAllNegativeStockAnomalies,
  resolveNegativeStockAnomaly,
} from '../db/repositories/anomalies.repo';

export function registerReportsIPC(db?: SQLiteConnection): void {
  const reportsRepo = new ReportsRepository(db);
  const gstRepo = new GstComplianceRepository(db);

  async function runHeavyRead<T>(
    op: string,
    payload: any,
    channel: string | undefined,
    fallback: () => T
  ): Promise<{ success: true; data: T } | { success: false; superseded?: boolean; error: string }> {
    try {
      const dbPath = !db ? getActiveDatabasePath() : null;
      if (dbPath && readWorkerClient.isAvailable(dbPath)) {
        const data = await readWorkerClient.run<T>(dbPath, op, payload, { channel });
        return { success: true, data };
      }
      const data = fallback();
      return { success: true, data };
    } catch (err: any) {
      if (isSupersededTaskError(err)) {
        return { success: false, superseded: true, error: err.message };
      }
      console.error(`[IPC] ${op} error:`, err);
      return { success: false, error: err?.message || String(err) };
    }
  }

  // -------------------------------------------------------------
  // UNIFIED PHASE 21 REPORTS SUITE & FINANCIAL ANALYTICS
  // -------------------------------------------------------------

  ipcMain.handle('reports:runReport', async (_event, payload: { reportId: any; params?: any }) => {
    return runHeavyRead('reports:runReport', payload, 'report-view', () =>
      reportsRepo.runReport(payload.reportId, payload.params || {})
    );
  });

  ipcMain.handle('reports:getProfitAndLoss', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    return runHeavyRead('reports:getProfitAndLoss', filter, 'report-view', () =>
      reportsRepo.getProfitAndLoss(filter?.startDate, filter?.endDate)
    );
  });

  ipcMain.handle('reports:getBalanceSheet', async (_event, asOfDate?: string) => {
    return runHeavyRead('reports:getBalanceSheet', { asOfDate }, 'report-view', () =>
      reportsRepo.getBalanceSheet(asOfDate)
    );
  });

  ipcMain.handle('reports:getCashFlowStatement', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    return runHeavyRead('reports:getCashFlowStatement', filter, 'report-view', () =>
      reportsRepo.getCashFlowStatement(filter?.startDate, filter?.endDate)
    );
  });

  ipcMain.handle('reports:getBillWiseProfit', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    return runHeavyRead('reports:getBillWiseProfit', filter, 'report-view', () =>
      reportsRepo.getBillWiseProfit(filter?.startDate, filter?.endDate)
    );
  });

  ipcMain.handle('reports:getStockSummary', async (_event, filter?: { startDate?: string; endDate?: string; categoryId?: number }) => {
    return runHeavyRead('reports:getStockSummary', filter, 'report-view', () =>
      reportsRepo.getStockSummaryReport(filter?.startDate, filter?.endDate, filter?.categoryId)
    );
  });

  ipcMain.handle('reports:getItemStockDetailLedger', async (_event, payload: { itemId: number; startDate?: string; endDate?: string }) => {
    return runHeavyRead('reports:getItemStockDetailLedger', payload, 'item-ledger', () =>
      reportsRepo.getItemStockDetailLedger(payload.itemId, payload.startDate, payload.endDate)
    );
  });

  ipcMain.handle('reports:getPartyStatement', async (_event, payload: { partyId: number; startDate?: string; endDate?: string }) => {
    return runHeavyRead('reports:getPartyStatement', payload, 'party-statement', () =>
      reportsRepo.getPartyStatement(payload.partyId, payload.startDate, payload.endDate)
    );
  });

  ipcMain.handle('reports:getPartyAging', async (_event, payload: { type: 'RECEIVABLE' | 'PAYABLE'; asOfDate?: string }) => {
    return runHeavyRead('reports:getPartyAging', payload, 'report-view', () =>
      reportsRepo.getPartyAgingReport(payload.type, payload.asOfDate)
    );
  });

  ipcMain.handle('reports:getDashboardMetrics', async () => {
    return runHeavyRead('reports:getDashboardMetrics', undefined, 'dashboard-metrics', () =>
      reportsRepo.getDashboardMetrics()
    );
  });

  ipcMain.handle('reports:getSalesGraphData', async (_event, payload?: { period?: any }) => {
    const period = payload?.period || 'this_month';
    return runHeavyRead('reports:getSalesGraphData', { period }, 'dashboard-graph', () =>
      reportsRepo.getSalesGraphData(period)
    );
  });

  ipcMain.handle('reports:getDeepBusinessAnalytics', async (_event, filter?: { startDate?: string; endDate?: string; mode?: 'sales' | 'purchase' }) => {
    return runHeavyRead('reports:getDeepBusinessAnalytics', filter, 'analytics-view', () =>
      reportsRepo.getDeepBusinessAnalytics(filter?.startDate, filter?.endDate, filter?.mode)
    );
  });

  ipcMain.handle('reports:getAnalyticsDrilldown', async (_event, req: any) => {
    return runHeavyRead('reports:getAnalyticsDrilldown', req, 'analytics-drilldown', () =>
      reportsRepo.getAnalyticsDrilldown(req)
    );
  });

  ipcMain.handle('reports:getContextAnalytics', async (_event, input: { module: any; dateFrom?: string; dateTo?: string; statusFilter?: string }) => {
    return runHeavyRead('reports:getContextAnalytics', input, 'context-analytics', () =>
      reportsRepo.getContextAnalytics(input)
    );
  });

  // -------------------------------------------------------------
  // STATUTORY GST COMPLIANCE & NIC PAYLOADS
  // -------------------------------------------------------------

  ipcMain.handle('gst:getGSTR1', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    return runHeavyRead('gst:getGSTR1', filter, 'gst-report', () =>
      gstRepo.getGSTR1Report(filter?.startDate, filter?.endDate)
    );
  });

  ipcMain.handle('gst:getGSTR2', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    return runHeavyRead('gst:getGSTR2', filter, 'gst-report', () =>
      gstRepo.getGSTR2Report(filter?.startDate, filter?.endDate)
    );
  });

  ipcMain.handle('gst:getGSTR3B', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    return runHeavyRead('gst:getGSTR3B', filter, 'gst-report', () =>
      gstRepo.getGSTR3BSummary(filter?.startDate, filter?.endDate)
    );
  });

  ipcMain.handle(
    'gst:getGSTR4',
    async (_event, filter?: { startDate?: string; endDate?: string; compositionRatePercent?: number }) => {
      return runHeavyRead('gst:getGSTR4', filter, 'gst-report', () =>
        gstRepo.getGSTR4Summary(
          filter?.startDate,
          filter?.endDate,
          filter?.compositionRatePercent
        )
      );
    }
  );

  ipcMain.handle('gst:generateEWayBillJson', async (_event, txnId: number) => {
    try {
      const data = gstRepo.generateEWayBillJson(txnId);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] gst:generateEWayBillJson error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('gst:generateEInvoicePayload', async (_event, txnId: number) => {
    try {
      const data = gstRepo.generateEInvoiceIrnPayload(txnId);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] gst:generateEInvoicePayload error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('gst:updateEWayBill', async (_event, payload: { txnId: number; details: any }) => {
    try {
      const result = gstRepo.updateEWayBillDetails(payload.txnId, payload.details);
      return { ...result };
    } catch (err: any) {
      console.error('[IPC] gst:updateEWayBill error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('gst:updateEInvoice', async (_event, payload: { txnId: number; details: any }) => {
    try {
      const result = gstRepo.updateEInvoiceDetails(payload.txnId, payload.details);
      return { ...result };
    } catch (err: any) {
      console.error('[IPC] gst:updateEInvoice error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'reports:exportGstTaxReportExcel',
    async (_event, payload: { fromDate: string; toDate: string; outputPath: string }) => {
      try {
        const res = GstTaxReportExportService.exportToExcel(
          payload.fromDate,
          payload.toDate,
          payload.outputPath
        );
        return { success: true, ...res };
      } catch (err: any) {
        console.error('[IPC] reports:exportGstTaxReportExcel error:', err);
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle('anomalies:getNegativeStock', async () => {
    try {
      const conn = getDatabaseConnection();
      const data = getNegativeStockAnomalies(conn);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] anomalies:getNegativeStock error:', err);
      return { success: false, error: err.message, data: [] };
    }
  });

  ipcMain.handle('anomalies:getNegativePartyBalances', async () => {
    try {
      const conn = getDatabaseConnection();
      const data = getNegativePartyBalanceAnomalies(conn);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] anomalies:getNegativePartyBalances error:', err);
      return { success: false, error: err.message, data: [] };
    }
  });

  ipcMain.handle(
    'anomalies:resolveNegativeStock',
    async (
      _event,
      payload: { txnId: number; lineItemId: number; trimQty: number; allowGstin?: boolean }
    ) => {
      try {
        const conn = getDatabaseConnection();
        return resolveNegativeStockAnomaly(conn, payload);
      } catch (err: any) {
        console.error('[IPC] anomalies:resolveNegativeStock error:', err);
        return { success: false, error: err.message };
      }
    }
  );

  ipcMain.handle(
    'anomalies:resolveAllNegativeStock',
    async (_event, payload: { skipGstin: boolean }) => {
      try {
        const conn = getDatabaseConnection();
        return resolveAllNegativeStockAnomalies(conn, { skipGstin: Boolean(payload?.skipGstin) });
      } catch (err: any) {
        console.error('[IPC] anomalies:resolveAllNegativeStock error:', err);
        return { success: false, error: err.message, resolvedCount: 0, skippedGstinCount: 0, totalQtyTrimmed: 0 };
      }
    }
  );
}
