import { app, BrowserWindow, dialog, WebContents } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DEFAULT_MODULE_ROUTING,
  resolvePrintRouteForModule,
} from '../../src/types/print';
import {
  buildEscPosQrCodeBuffer,
  buildThermalEscPosBuffer,
  buildThermalHtml,
  sanitizeEscPosAscii,
  ThermalBuildOptions,
  ThermalDocumentData,
} from './escpos-builder';
import { sendRawCutCommand, sendRawEscPosToPrinter } from './raw-spooler';

export {
  DEFAULT_MODULE_ROUTING,
  resolvePrintRouteForModule,
  buildEscPosQrCodeBuffer,
  buildThermalEscPosBuffer,
  buildThermalHtml,
  sanitizeEscPosAscii,
};

const PRINT_TIMEOUT_MS = 10_000;
const PRINTER_STATUS_OFFLINE = 0x00000080;
const PRINTER_STATUS_PAPER_OUT = 0x00000010;
const PRINTER_STATUS_ERROR = 0x00000002;

function getPrinterOfflineError(printer: any): string | null {
  if (!printer) return null;
  const status = Number(printer.status || 0);
  if (status & PRINTER_STATUS_OFFLINE) {
    return `Printer "${printer.displayName || printer.name}" appears offline. Please check power and USB cable.`;
  }
  if (status & PRINTER_STATUS_PAPER_OUT) {
    return `Printer "${printer.displayName || printer.name}" is out of paper.`;
  }
  if (status & PRINTER_STATUS_ERROR) {
    return `Printer "${printer.displayName || printer.name}" reported an error state.`;
  }
  return null;
}

export interface NativePrintHtmlOptions {
  silent?: boolean;
  deviceName?: string;
  isThermal?: boolean;
  paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch' | 'custom';
  orientation?: 'portrait' | 'landscape';
  copies?: number;
  marginTopMm?: number;
  marginBottomMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
  thermalHeightMm?: number;
}

export interface ExportPdfOptions {
  defaultFileName?: string;
  outputPath?: string; // When supplied (e.g., automated verification or direct save), skip Save Dialog
  isThermal?: boolean;
  paperSize?: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch' | 'custom';
  orientation?: 'portrait' | 'landscape';
  marginTopMm?: number;
  marginBottomMm?: number;
  marginLeftMm?: number;
  marginRightMm?: number;
}

function resolveThermalWidthMm(paperSize?: string, customWidthMm?: number): number {
  if (paperSize === '2inch') return 48;
  if (paperSize === '4inch') return 88;
  if (paperSize === 'custom' && customWidthMm && customWidthMm > 30) {
    return Math.min(120, Math.max(32, Math.round(customWidthMm)));
  }
  return 68; // default 3inch (fits standard 80mm rolls with zero edge clipping)
}

/**
 * Resolves Electron WebContents.print pageSize (either standard string or { width, height } in microns).
 */
function resolveElectronPrintPageSize(options: NativePrintHtmlOptions):
  | 'A4'
  | 'A5'
  | 'Letter'
  | { width: number; height: number } {
  if (options.isThermal || options.paperSize === '2inch' || options.paperSize === '3inch' || options.paperSize === '4inch') {
    const widthMm = resolveThermalWidthMm(options.paperSize);
    const heightMm = Math.max(120, Math.min(2000, options.thermalHeightMm || 297));
    return {
      width: Math.round(widthMm * 1000),
      height: Math.round(heightMm * 1000),
    };
  }
  if (options.paperSize === 'A5') return 'A5';
  if (options.paperSize === 'Letter') return 'Letter';
  return 'A4';
}

/**
 * Resolves Electron WebContents.printToPDF pageSize (standard name or { width, height } in inches).
 */
function resolvePdfPageSize(options: ExportPdfOptions):
  | 'A4'
  | 'A5'
  | 'Letter'
  | { width: number; height: number } {
  if (options.isThermal || options.paperSize === '2inch' || options.paperSize === '3inch' || options.paperSize === '4inch') {
    const widthInches = resolveThermalWidthMm(options.paperSize) / 25.4;
    return {
      width: Number(widthInches.toFixed(3)),
      height: 11.69, // continuous thermal roll PDF page length
    };
  }
  if (options.paperSize === 'A5') return 'A5';
  if (options.paperSize === 'Letter') return 'Letter';
  return 'A4';
}

const PRINT_HTML_TEMP_SUBDIR = 'bgs-print-html';
const STALE_TEMP_HTML_MAX_AGE_MS = 60 * 60 * 1000;

export function getPrintHtmlTempDir(): string {
  try {
    return path.join(app.getPath('temp'), PRINT_HTML_TEMP_SUBDIR);
  } catch {
    return path.join(os.tmpdir(), PRINT_HTML_TEMP_SUBDIR);
  }
}

export function cleanupTempPrintFile(filePath?: string | null): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore transient Windows file lock during temp cleanup
  }
}

function pruneStaleTempPrintHtmlFiles(dirPath: string): void {
  try {
    const cutoff = Date.now() - STALE_TEMP_HTML_MAX_AGE_MS;
    for (const entry of fs.readdirSync(dirPath)) {
      if (!entry.endsWith('.html')) continue;
      const fullPath = path.join(dirPath, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.mtimeMs < cutoff) fs.unlinkSync(fullPath);
      } catch {
        // Ignore locked or already-removed entries
      }
    }
  } catch {
    // Ignore cleanup errors
  }
}

export function writeTempPrintHtmlFile(htmlContent: string, tempDirOverride?: string): string {
  if (typeof htmlContent !== 'string' || htmlContent.trim().length === 0) {
    throw new Error('Document HTML layout is empty and cannot be rendered.');
  }

  const tempDir = tempDirOverride || getPrintHtmlTempDir();
  fs.mkdirSync(tempDir, { recursive: true });
  pruneStaleTempPrintHtmlFiles(tempDir);

  const uniqueName = `bgs-print-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`;
  const tempPath = path.join(tempDir, uniqueName);
  fs.writeFileSync(tempPath, htmlContent, 'utf8');
  return tempPath;
}

export function sanitizeRenderErrorMessage(err: unknown, fallback = 'PDF rendering failed'): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  // Never dump huge HTML or data: URLs back into UI banners
  if (/data:text\/html/i.test(trimmed) || trimmed.length > 260) {
    if (/ERR_INVALID_URL/i.test(trimmed)) {
      return 'Failed to load document layout for PDF rendering. Please try again.';
    }
    return `${trimmed.slice(0, 220)}…`;
  }
  return trimmed;
}

async function createHiddenRenderWindow(htmlContent: string): Promise<BrowserWindow> {
  const tempHtmlPath = writeTempPrintHtmlFile(htmlContent);
  const printWindow = new BrowserWindow({
    show: false,
    width: 1024,
    height: 1400,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  printWindow.once('closed', () => cleanupTempPrintFile(tempHtmlPath));

  try {
    // Load via UTF-8 temp file rather than a data: URL so Chromium never fails with ERR_INVALID_URL (-300) on large templates
    await printWindow.loadFile(tempHtmlPath);

    // Ensure fonts and embedded data: images (logos, signatures, QR codes) finish decoding before print/PDF
    await printWindow.webContents.executeJavaScript(`
      (async () => {
        try {
          if (document.fonts && document.fonts.ready) {
            await Promise.race([
              document.fonts.ready,
              new Promise((r) => setTimeout(r, 1200))
            ]);
          }
          const imgs = Array.from(document.images || []);
          await Promise.all(imgs.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise((res) => {
              img.addEventListener('load', res, { once: true });
              img.addEventListener('error', res, { once: true });
              setTimeout(res, 1500);
            });
          }));
          await new Promise((r) => setTimeout(r, 100));
        } catch {
          // Proceed with render even if optional font/image loading times out offline
        }
      })()
    `);

    return printWindow;
  } catch (err) {
    cleanupTempPrintFile(tempHtmlPath);
    if (!printWindow.isDestroyed()) {
      printWindow.destroy();
    }
    throw new Error(sanitizeRenderErrorMessage(err, 'Failed to prepare print/PDF preview window.'));
  }
}

export class PrintService {
  static async listPrinters(sender: WebContents) {
    const printers = await sender.getPrintersAsync();
    return printers;
  }

  static async printEscPos(
    sender: WebContents,
    doc: ThermalDocumentData,
    options: ThermalBuildOptions & { deviceName?: string } = {}
  ): Promise<{ success: boolean; printerUsed: string; error?: string }> {
    const requestedName = String(options.deviceName || '').trim();
    const printers = await sender.getPrintersAsync();
    let resolvedDevice = '';
    if (requestedName) {
      const match = printers.find(
        (p) => p.name === requestedName || p.displayName === requestedName
      );
      if (!match) {
        return {
          success: false,
          printerUsed: '',
          error: `Configured printer "${requestedName}" not found. Please select a printer in Settings → Print Settings.`,
        };
      }
      const offlineErr = getPrinterOfflineError(match);
      if (offlineErr) {
        return { success: false, printerUsed: match.name, error: offlineErr };
      }
      resolvedDevice = match.name;
    } else {
      const defPrinter = printers.find((p) => Boolean((p as any).isDefault)) || printers[0];
      const offlineErr = getPrinterOfflineError(defPrinter);
      if (offlineErr) {
        return { success: false, printerUsed: defPrinter?.name || '', error: offlineErr };
      }
      resolvedDevice = defPrinter?.name || '';
      if (!resolvedDevice) {
        return {
          success: false,
          printerUsed: '',
          error: 'No default printer found. Select a printer in Print & Templates.',
        };
      }
    }

    const payload = buildThermalEscPosBuffer(doc, options);
    const res = await sendRawEscPosToPrinter(resolvedDevice, payload);
    return {
      success: res.success,
      printerUsed: resolvedDevice,
      ...(res.error ? { error: res.error } : {}),
    };
  }

  static async printDirectHtml(
    sender: WebContents,
    params: {
      html: string;
      mode: 'thermal' | 'normal';
      deviceName?: string;
      paperSize?: 'A4' | 'A5' | '58mm' | '80mm' | '2inch' | '3inch' | '4inch' | 'custom';
      customWidthMm?: number;
      copies?: number;
      autoCut?: boolean;
      forceDriverRawCut?: boolean;
      darkness?: 'normal' | 'dark' | 'extra-dark';
    }
  ): Promise<{ success: boolean; printerUsed: string; error?: string }> {
    const requestedName = String(params.deviceName || '').trim();
    const printers = await sender.getPrintersAsync();

    let resolvedDevice = '';
    if (requestedName) {
      const match = printers.find(
        (p) => p.name === requestedName || p.displayName === requestedName
      );
      if (!match) {
        return {
          success: false,
          printerUsed: '',
          error: `Configured printer "${requestedName}" not found. Please select a printer in Settings → Print Settings.`,
        };
      }
      const offlineErr = getPrinterOfflineError(match);
      if (offlineErr) {
        return { success: false, printerUsed: match.name, error: offlineErr };
      }
      resolvedDevice = match.name;
    } else {
      const defPrinter = printers.find((p) => Boolean((p as any).isDefault)) || printers[0];
      const offlineErr = getPrinterOfflineError(defPrinter);
      if (offlineErr) {
        return { success: false, printerUsed: defPrinter?.name || '', error: offlineErr };
      }
      resolvedDevice = defPrinter?.name || '';
      if (!resolvedDevice) {
        return {
          success: false,
          printerUsed: '',
          error: 'No default printer found. Select a printer in Print & Templates.',
        };
      }
    }

    const mappedSize: NativePrintHtmlOptions['paperSize'] =
      params.paperSize === '58mm'
        ? '2inch'
        : params.paperSize === '80mm'
          ? '3inch'
          : (params.paperSize as NativePrintHtmlOptions['paperSize']) ||
            (params.mode === 'thermal' ? '3inch' : 'A4');

    // Inject high-contrast pure #000000 thermal CSS so Windows thermal drivers never dither grays
    let finalHtml = params.html;
    if (params.mode === 'thermal' && finalHtml && !finalHtml.includes('data-bgs-dark-thermal')) {
      const weight =
        params.darkness === 'extra-dark' ? 800 : params.darkness === 'normal' ? 600 : 700;
      const thermalOverride = `<style data-bgs-dark-thermal="1">
        * { color: #000000 !important; -webkit-font-smoothing: none !important; text-rendering: geometricPrecision !important; }
        body, td, th, div, span, p { font-weight: ${weight} !important; }
        hr, table, tr, td, th { border-color: #000000 !important; }
      </style>`;
      finalHtml = finalHtml.includes('</head>')
        ? finalHtml.replace('</head>', `${thermalOverride}</head>`)
        : `${thermalOverride}${finalHtml}`;
    }

    const res = await this.printHtml(finalHtml, {
      silent: true,
      deviceName: resolvedDevice,
      isThermal: params.mode === 'thermal',
      paperSize: mappedSize,
      copies: params.copies ?? 1,
    });

    // Only fire an extra raw cut in Driver Mode when explicitly enabled (prevents double-cut paper waste)
    if (res.success && params.mode === 'thermal' && params.autoCut && params.forceDriverRawCut) {
      await sendRawCutCommand(resolvedDevice).catch(() => undefined);
    }

    return {
      success: res.success,
      printerUsed: resolvedDevice,
      ...(res.error ? { error: res.error } : {}),
    };
  }

  static async printHtml(
    htmlContent: string,
    options: NativePrintHtmlOptions = {}
  ): Promise<{ success: boolean; error?: string }> {
    let printWindow: BrowserWindow | null = null;
    try {
      printWindow = await createHiddenRenderWindow(htmlContent);

      // Guard against spooling to an unknown/missing deviceName (prevents wrong-driver garbage pages & silent '' failures on Windows)
      const requestedDevice = String(options.deviceName || '').trim();
      const installed = await printWindow.webContents.getPrintersAsync();
      if (requestedDevice) {
        const found = installed.find(
          (p) => p.name === requestedDevice || p.displayName === requestedDevice
        );
        if (!found) {
          return {
            success: false,
            error: `Configured printer "${requestedDevice}" not found. Please select a printer in Print & Templates.`,
          };
        }
        options = { ...options, deviceName: found.name };
      } else {
        const defPrinter = installed.find((p) => Boolean((p as any).isDefault)) || installed[0];
        if (!defPrinter?.name) {
          return {
            success: false,
            error: 'No default printer found. Select a printer in Print & Templates.',
          };
        }
        options = { ...options, deviceName: defPrinter.name };
      }

      let pageSize = resolveElectronPrintPageSize(options);
      const isThermal = Boolean(
        options.isThermal ||
          options.paperSize === '2inch' ||
          options.paperSize === '3inch' ||
          options.paperSize === '4inch'
      );

      // Measure exact rendered content height for thermal roll so Windows drivers leave ~2 lines top gap and zero blank tail
      if (isThermal && !options.thermalHeightMm) {
        try {
          const measuredPx = await printWindow.webContents.executeJavaScript(
            'Math.ceil(Math.max(document.body?.scrollHeight || 0, document.documentElement?.scrollHeight || 0))'
          );
          if (typeof measuredPx === 'number' && measuredPx > 20) {
            const widthMm = resolveThermalWidthMm(options.paperSize);
            const heightMicrons = Math.max(
              30_000,
              Math.min(2_000_000, Math.round(measuredPx * 264.583 + 1_500))
            );
            pageSize = { width: Math.round(widthMm * 1000), height: heightMicrons };
          }
        } catch {
          // keep fallback pageSize
        }
      }

      const mmToMicrons = (mm: number) => Math.max(0, Math.round(mm * 1000));
      const margins = isThermal
        ? {
            marginType: 'custom' as const,
            top: mmToMicrons(2),
            bottom: mmToMicrons(2),
            left: mmToMicrons(0),
            right: mmToMicrons(0),
          }
        : {
            marginType: 'custom' as const,
            top: mmToMicrons(options.marginTopMm ?? 6),
            bottom: mmToMicrons(options.marginBottomMm ?? 6),
            left: mmToMicrons(options.marginLeftMm ?? 6),
            right: mmToMicrons(options.marginRightMm ?? 6),
          };

      return await new Promise((resolve) => {
        if (!printWindow) {
          resolve({ success: false, error: 'Print window failed to initialize' });
          return;
        }

        let settled = false;
        const finish = (result: { success: boolean; error?: string }) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          if (printWindow && !printWindow.isDestroyed()) {
            printWindow.close();
          }
          resolve(result);
        };

        const timeoutId = setTimeout(() => {
          finish({
            success: false,
            error: 'Printer appears offline or timed out (10s).',
          });
        }, PRINT_TIMEOUT_MS);

        printWindow.webContents.print(
          {
            silent: options.silent ?? false,
            printBackground: true,
            deviceName: options.deviceName || '',
            copies: Math.max(1, Math.min(20, options.copies || 1)),
            landscape: isThermal ? false : options.orientation === 'landscape',
            pageSize: pageSize as any,
            margins,
          },
          (success, failureReason) => {
            if (!success) {
              finish({ success: false, error: failureReason || 'Print cancelled or failed' });
            } else {
              finish({ success: true });
            }
          }
        );
      });
    } catch (err: any) {
      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.close();
      }
      return { success: false, error: err?.message || 'Print failed' };
    }
  }

  static async renderHtmlToPdfBuffer(
    htmlContent: string,
    options: Omit<ExportPdfOptions, 'outputPath' | 'defaultFileName'> = {}
  ): Promise<Buffer> {
    let printWindow: BrowserWindow | null = null;
    try {
      printWindow = await createHiddenRenderWindow(htmlContent);
      const isThermal = Boolean(
        options.isThermal ||
          options.paperSize === '2inch' ||
          options.paperSize === '3inch' ||
          options.paperSize === '4inch'
      );

      const mmToInches = (mm: number) => Math.max(0, Number((mm / 25.4).toFixed(3)));
      const pdfBuffer = await printWindow.webContents.printToPDF({
        printBackground: true,
        landscape: isThermal ? false : options.orientation === 'landscape',
        pageSize: resolvePdfPageSize(options) as any,
        margins: isThermal
          ? { top: 0.05, bottom: 0.05, left: 0.05, right: 0.05 }
          : {
              top: mmToInches(options.marginTopMm ?? 6),
              bottom: mmToInches(options.marginBottomMm ?? 6),
              left: mmToInches(options.marginLeftMm ?? 6),
              right: mmToInches(options.marginRightMm ?? 6),
            },
        preferCSSPageSize: false,
      });
      if (!pdfBuffer || pdfBuffer.byteLength === 0) {
        throw new Error('Rendered PDF document is empty.');
      }
      return pdfBuffer;
    } finally {
      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.close();
      }
    }
  }

  static async exportPdf(
    htmlContent: string,
    options: ExportPdfOptions = {}
  ): Promise<{ success: boolean; filePath?: string; byteLength?: number; canceled?: boolean; error?: string }> {
    try {
      let targetPath = options.outputPath;
      if (!targetPath) {
        const sanitizedName = (options.defaultFileName || 'document')
          .replace(/[<>:"/\\|?*]+/g, '_')
          .trim();
        const saveRes = await dialog.showSaveDialog({
          title: 'Save Document as PDF',
          defaultPath: `${sanitizedName || 'document'}.pdf`,
          filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
        });
        if (saveRes.canceled || !saveRes.filePath) {
          return { success: false, canceled: true };
        }
        targetPath = saveRes.filePath;
      }

      const pdfBuffer = await this.renderHtmlToPdfBuffer(htmlContent, options);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, pdfBuffer);
      return {
        success: true,
        filePath: targetPath,
        byteLength: pdfBuffer.byteLength,
      };
    } catch (err: any) {
      return { success: false, error: sanitizeRenderErrorMessage(err, 'PDF export failed') };
    }
  }
}
