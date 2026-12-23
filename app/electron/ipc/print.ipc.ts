import { ipcMain } from 'electron';
import { ExportPdfOptions, NativePrintHtmlOptions, PrintService } from '../services/print.service';

export type PrintHtmlOptions = NativePrintHtmlOptions;

export function registerPrintIPC(): void {
  // 1. List installed Windows Printers
  ipcMain.handle('print:listPrinters', async (event) => {
    try {
      const printers = await PrintService.listPrinters(event.sender);
      return { success: true, printers };
    } catch (err: any) {
      return { success: false, printers: [], error: err.message };
    }
  });

  ipcMain.handle('print:getPrinters', async (event) => {
    try {
      const printers = await PrintService.listPrinters(event.sender);
      return { success: true, printers };
    } catch (err: any) {
      return { success: false, printers: [], error: err.message };
    }
  });

  // 2. Unified safe silent direct print (hidden offscreen BrowserWindow — never raw bytes)
  ipcMain.handle(
    'print:directHtml',
    async (
      event,
      params: {
        html: string;
        mode: 'thermal' | 'normal';
        deviceName?: string;
        paperSize?: 'A4' | 'A5' | '58mm' | '80mm' | '2inch' | '3inch' | '4inch';
        copies?: number;
        autoCut?: boolean;
        darkness?: 'normal' | 'dark' | 'extra-dark';
      }
    ) => {
      return PrintService.printDirectHtml(event.sender, params);
    }
  );

  // 2b. Native ESC/POS thermal receipt spool (pure ESC/POS bytes + optional GS V 66 0 cut)
  ipcMain.handle(
    'print:escpos',
    async (event, doc: any, options: any = {}) => {
      return PrintService.printEscPos(event.sender, doc, options);
    }
  );

  // 3. Print HTML directly (Thermal receipt or standard A4/A5 invoice)
  ipcMain.handle(
    'print:html',
    async (_, htmlContent: string, options: NativePrintHtmlOptions = {}) => {
      return PrintService.printHtml(htmlContent, options);
    }
  );

  // 3. Export HTML natively to PDF using Chromium printToPDF()
  ipcMain.handle(
    'print:exportPdf',
    async (_, htmlContent: string, options: ExportPdfOptions = {}) => {
      return PrintService.exportPdf(htmlContent, options);
    }
  );
}
