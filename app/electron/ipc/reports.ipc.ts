import { ipcMain } from 'electron';
import { SQLiteConnection } from '../db/connection';
import { ReportsRepository } from '../db/repositories/reports.repo';
import { GstComplianceRepository } from '../db/repositories/gst-compliance.repo';
import { GstTaxReportExportService } from '../services/gst-tax-report-export.service';
import { getDatabaseConnection } from '../db/connection';
import {
  getNegativePartyBalanceAnomalies,
  getNegativeStockAnomalies,
  resolveAllNegativeStockAnomalies,
  resolveNegativeStockAnomaly,
} from '../db/repositories/anomalies.repo';

export function registerReportsIPC(db?: SQLiteConnection): void {
  const reportsRepo = new ReportsRepository(db);
  const gstRepo = new GstComplianceRepository(db);

  // -------------------------------------------------------------
  // UNIFIED PHASE 21 REPORTS SUITE & FINANCIAL ANALYTICS
  // -------------------------------------------------------------

  ipcMain.handle('reports:runReport', async (_event, payload: { reportId: any; params?: any }) => {
    try {
      const data = reportsRepo.runReport(payload.reportId, payload.params || {});
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:runReport error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getProfitAndLoss', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const data = reportsRepo.getProfitAndLoss(filter?.startDate, filter?.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getProfitAndLoss error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getBalanceSheet', async (_event, asOfDate?: string) => {
    try {
      const data = reportsRepo.getBalanceSheet(asOfDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getBalanceSheet error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getCashFlowStatement', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const data = reportsRepo.getCashFlowStatement(filter?.startDate, filter?.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getCashFlowStatement error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getBillWiseProfit', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const data = reportsRepo.getBillWiseProfit(filter?.startDate, filter?.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getBillWiseProfit error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getStockSummary', async (_event, filter?: { startDate?: string; endDate?: string; categoryId?: number }) => {
    try {
      const data = reportsRepo.getStockSummaryReport(filter?.startDate, filter?.endDate, filter?.categoryId);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getStockSummary error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getItemStockDetailLedger', async (_event, payload: { itemId: number; startDate?: string; endDate?: string }) => {
    try {
      const data = reportsRepo.getItemStockDetailLedger(payload.itemId, payload.startDate, payload.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getItemStockDetailLedger error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getPartyStatement', async (_event, payload: { partyId: number; startDate?: string; endDate?: string }) => {
    try {
      const data = reportsRepo.getPartyStatement(payload.partyId, payload.startDate, payload.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getPartyStatement error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getPartyAging', async (_event, payload: { type: 'RECEIVABLE' | 'PAYABLE'; asOfDate?: string }) => {
    try {
      const data = reportsRepo.getPartyAgingReport(payload.type, payload.asOfDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getPartyAging error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getDashboardMetrics', async () => {
    try {
      const data = reportsRepo.getDashboardMetrics();
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getDashboardMetrics error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getSalesGraphData', async (_event, payload?: { period?: any }) => {
    try {
      const period = payload?.period || 'this_month';
      const data = reportsRepo.getSalesGraphData(period);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getSalesGraphData error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getDeepBusinessAnalytics', async (_event, filter?: { startDate?: string; endDate?: string; mode?: 'sales' | 'purchase' }) => {
    try {
      const data = reportsRepo.getDeepBusinessAnalytics(filter?.startDate, filter?.endDate, filter?.mode);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getDeepBusinessAnalytics error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getAnalyticsDrilldown', async (_event, req: any) => {
    try {
      const data = reportsRepo.getAnalyticsDrilldown(req);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getAnalyticsDrilldown error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('reports:getContextAnalytics', async (_event, input: { module: any; dateFrom?: string; dateTo?: string; statusFilter?: string }) => {
    try {
      const data = reportsRepo.getContextAnalytics(input);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] reports:getContextAnalytics error:', err);
      return { success: false, error: err.message };
    }
  });

  // -------------------------------------------------------------
  // STATUTORY GST COMPLIANCE & NIC PAYLOADS
  // -------------------------------------------------------------

  ipcMain.handle('gst:getGSTR1', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const data = gstRepo.getGSTR1Report(filter?.startDate, filter?.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] gst:getGSTR1 error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('gst:getGSTR2', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const data = gstRepo.getGSTR2Report(filter?.startDate, filter?.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] gst:getGSTR2 error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('gst:getGSTR3B', async (_event, filter?: { startDate?: string; endDate?: string }) => {
    try {
      const data = gstRepo.getGSTR3BSummary(filter?.startDate, filter?.endDate);
      return { success: true, data };
    } catch (err: any) {
      console.error('[IPC] gst:getGSTR3B error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle(
    'gst:getGSTR4',
    async (_event, filter?: { startDate?: string; endDate?: string; compositionRatePercent?: number }) => {
      try {
        const data = gstRepo.getGSTR4Summary(
          filter?.startDate,
          filter?.endDate,
          filter?.compositionRatePercent
        );
        return { success: true, data };
      } catch (err: any) {
        console.error('[IPC] gst:getGSTR4 error:', err);
        return { success: false, error: err.message };
      }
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
