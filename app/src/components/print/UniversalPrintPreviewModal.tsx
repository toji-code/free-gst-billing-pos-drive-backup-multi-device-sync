import React, { useEffect, useRef, useState } from 'react';
import {
  Printer,
  X,
  FileText,
  Receipt,
  Download,
  CheckCircle,
  ZoomIn,
  ZoomOut,
  Copy,
  Sparkles,
  FileSpreadsheet,
  MessageSquare,
  Mail,
} from 'lucide-react';
import {
  PaperSizeRegular,
  PaperSizeThermal,
  PrintModuleKey,
  PrintPreviewTarget,
  REGULAR_THEMES,
  RegularThemeId,
  resolvePrintRouteForModule,
  THERMAL_THEMES,
  ThermalThemeId,
} from '../../types/print';
import { usePrintStore } from '../../store/print.store';
import { useCompanyStore } from '../../store/company.store';
import { useBankingStore } from '../../store/banking.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { useEmailShareStore } from '../../store/email-share.store';
import { RegularInvoiceTemplate } from './RegularInvoiceTemplate';
import { ThermalReceiptTemplate } from './ThermalReceiptTemplate';
import { VoucherPrintTemplate } from './VoucherPrintTemplate';
import { ReportAndRegisterPrintTemplate } from './ReportAndRegisterPrintTemplate';
import { buildPrintableHtmlDocument } from '../../utils/print-calculations';
import { ModernSelect } from '../common/ModernSelect';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

interface UniversalPrintPreviewModalProps {
  target: PrintPreviewTarget | null;
  isOpen: boolean;
  onClose: () => void;
}

// Double-click guard: prevent duplicate silent spools for the exact same document within 1000 ms.
const DIRECT_PRINT_COOLDOWN_MS = 1000;
let lastDirectPrintKey = '';
let lastDirectPrintAt = 0;

export const UniversalPrintPreviewModal: React.FC<UniversalPrintPreviewModalProps> = ({
  target,
  isOpen,
  onClose,
}) => {
  useActiveCurrencySymbol();
  const { config, loadConfig, printers, loadPrinters } = usePrintStore();
  const { activeCompany } = useCompanyStore();
  const { accounts, loadAccounts } = useBankingStore();
  const { parties, loadParties } = usePartyStore();
  const { items: catalogItems, loadItems } = useItemStore();
  const { openWhatsAppShare } = useWhatsAppShareStore();

  const [mode, setMode] = useState<'regular' | 'thermal'>('regular');
  const [regularTheme, setRegularTheme] = useState<RegularThemeId>(config.regularTheme);
  const [thermalTheme, setThermalTheme] = useState<ThermalThemeId>(config.thermalTheme);
  const [paperSize, setPaperSize] = useState<PaperSizeRegular>(config.paperSize);
  const [thermalWidth, setThermalWidth] = useState<PaperSizeThermal>(config.thermalPageSize);
  const [copies, setCopies] = useState<number>(config.copies || 1);
  const [zoom, setZoom] = useState<number>(100);
  const [selectedPrinter, setSelectedPrinter] = useState<string>('');

  // Ephemeral quick preview toggles
  const [showYouSaved, setShowYouSaved] = useState(config.showYouSaved);
  const [showHsnSummary, setShowHsnSummary] = useState(config.showHsnSummary);
  const [showUpiQr, setShowUpiQr] = useState(config.showUpiQr);
  const [showPrevBal, setShowPrevBal] = useState(config.showPreviousBalance);

  const [isPrinting, setIsPrinting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [toastKind, setToastKind] = useState<'info' | 'success' | 'error'>('info');
  const directPrintTriggeredRef = useRef(false);

  useEscapeKeyDismiss(isOpen && Boolean(target), onClose);

  const resolvedModuleKey: PrintModuleKey = (() => {
    if (!target) return 'reports';
    if (target.kind === 'sale') {
      return Number((target.transaction as any)?.txn_sub_type) === 101 ? 'pos' : 'sale';
    }
    if (target.kind === 'purchase') return 'purchase';
    if (target.kind === 'voucher') return 'accounting';
    return 'reports';
  })();

  const routedPrint = resolvePrintRouteForModule(config, resolvedModuleKey);

  // Direct Print is ON by default; users can disable it in Settings → Print Settings to show preview first
  const isDirectSalesPrint = Boolean(isOpen && target && config.directPrintByDefault !== false);

  useEffect(() => {
    if (!isOpen) {
      directPrintTriggeredRef.current = false;
      setStatusMessage(null);
      setToastKind('info');
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      loadConfig();
      loadAccounts();
      loadPrinters();
      if (parties.length === 0) loadParties();
      if (catalogItems.length === 0) loadItems();
    }
  }, [isOpen, loadConfig, loadAccounts, loadPrinters, parties.length, loadParties, catalogItems.length, loadItems]);

  useEffect(() => {
    if (!target) return;
    if (target.kind === 'sale' || target.kind === 'purchase') {
      const initialMode: 'regular' | 'thermal' =
        target.forceMode || (routedPrint.mode === 'thermal' ? 'thermal' : 'regular');
      setMode(initialMode);
      setSelectedPrinter(
        initialMode === 'thermal' ? config.thermalPrinterName : config.defaultRegularPrinter
      );
    } else {
      setMode(routedPrint.mode === 'thermal' ? 'thermal' : 'regular');
      setSelectedPrinter(routedPrint.deviceName);
    }
    setRegularTheme(config.regularTheme);
    setThermalTheme(config.thermalTheme);
    setPaperSize(config.paperSize);
    setThermalWidth(config.thermalPageSize);
    setCopies(config.copies || 1);
    setShowYouSaved(config.showYouSaved);
    setShowHsnSummary(config.showHsnSummary);
    setShowUpiQr(config.showUpiQr);
    setShowPrevBal(config.showPreviousBalance);
  }, [target, config]);

  useEffect(() => {
    if (!isDirectSalesPrint || !target || directPrintTriggeredRef.current) return;
    directPrintTriggeredRef.current = true;

    const timer = window.setTimeout(async () => {
      let closeDelayMs = 1200;
      try {
        const container = document.getElementById('universal-print-document-root');
        if (!container || container.innerHTML.trim().length < 20) {
          setToastKind('error');
          setStatusMessage('Document layout was not ready to print. Please try again.');
          closeDelayMs = 2400;
          return;
        }
        const effectiveRoute =
          (target.kind === 'sale' || target.kind === 'purchase') && target.forceMode
            ? {
                ...routedPrint,
                mode: target.forceMode === 'thermal' ? ('thermal' as const) : ('normal' as const),
                isThermal: target.forceMode === 'thermal',
                deviceName:
                  target.forceMode === 'thermal'
                    ? String(config.thermalPrinterName || '').trim()
                    : String(config.defaultRegularPrinter || '').trim(),
                paperSize:
                  target.forceMode === 'thermal'
                    ? (config.thermalPageSize as '2inch' | '3inch' | '4inch') || '3inch'
                    : (config.paperSize as 'A4' | 'A5' | 'Letter') || 'A4',
              }
            : routedPrint;

        const title =
          target.kind === 'sale'
            ? `Invoice ${target.transaction.txn_ref_number_char || 'Doc'}`
            : target.kind === 'purchase'
              ? `Purchase ${target.transaction.txn_ref_number_char || 'Doc'}`
              : target.kind === 'voucher'
                ? target.voucher.payment?.txn_ref_number_char ||
                  target.voucher.expense?.txn_ref_number_char ||
                  'Voucher'
                : target.report.title;

        const now = Date.now();
        const dedupeKey = `${resolvedModuleKey}:${title}:${effectiveRoute.mode}:${effectiveRoute.deviceName || ''}`;
        if (lastDirectPrintKey === dedupeKey && now - lastDirectPrintAt < DIRECT_PRINT_COOLDOWN_MS) {
          return;
        }
        lastDirectPrintKey = dedupeKey;
        lastDirectPrintAt = now;

        const html = buildPrintableHtmlDocument({
          bodyHtml: container.innerHTML,
          title,
          isThermal: effectiveRoute.isThermal,
          paperSize: effectiveRoute.paperSize,
          orientation: config.orientation,
          marginTopMm: effectiveRoute.isThermal ? 0 : config.marginTopMm,
          marginBottomMm: effectiveRoute.isThermal ? 0 : config.marginBottomMm,
          marginLeftMm: effectiveRoute.isThermal ? 0 : config.marginLeftMm,
          marginRightMm: effectiveRoute.isThermal ? 0 : config.marginRightMm,
        });

        const apiAny = window.api as any;
        if (typeof apiAny?.printDirectHtml === 'function') {
          const res = await apiAny.printDirectHtml({
            html,
            mode: effectiveRoute.mode,
            deviceName: effectiveRoute.deviceName || undefined,
            paperSize: effectiveRoute.paperSize,
            copies: effectiveRoute.copies,
            autoCut: effectiveRoute.isThermal ? Boolean(config.thermalAutoCut) : false,
            darkness: config.thermalDarkness || 'dark',
          });
          if (res?.success) {
            setToastKind('success');
            setStatusMessage(`Sent ${title} to ${res.printerUsed || effectiveRoute.deviceName || effectiveRoute.mode}`);
            closeDelayMs = 1400;
          } else {
            setToastKind('error');
            setStatusMessage(
              res?.error || 'Printer not configured — open Settings → Print Settings.'
            );
            closeDelayMs = 2800;
          }
        } else if (window.api?.printHtml) {
          const res = await window.api.printHtml(html, {
            silent: true,
            deviceName: effectiveRoute.deviceName || undefined,
            isThermal: effectiveRoute.isThermal,
            paperSize: effectiveRoute.paperSize,
            orientation: config.orientation,
            copies: effectiveRoute.copies,
          });
          setToastKind(res?.success ? 'success' : 'error');
          setStatusMessage(
            res?.success
              ? `Sent ${title} to ${effectiveRoute.deviceName || 'Default Printer'}`
              : res?.error || 'Print failed'
          );
          closeDelayMs = res?.success ? 1400 : 2800;
        }
      } catch (err: any) {
        console.error('[UniversalPrintPreview] Direct silent print failed:', err);
        setToastKind('error');
        setStatusMessage(err?.message || 'Direct silent print failed.');
        closeDelayMs = 2800;
      } finally {
        window.setTimeout(() => onClose(), closeDelayMs);
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [isDirectSalesPrint, target, config, routedPrint, onClose]);

  if (!isOpen || !target) return null;

  const isInvoiceTarget = target.kind === 'sale' || target.kind === 'purchase';
  const effectiveConfig = {
    ...config,
    regularTheme,
    thermalTheme,
    paperSize,
    thermalPageSize: thermalWidth,
    showYouSaved,
    showHsnSummary,
    showUpiQr,
    thermalShowUpiQr: showUpiQr,
    thermalShowYouSaved: showYouSaved,
    showPreviousBalance: showPrevBal,
    thermalShowPrevBalance: showPrevBal,
  };

  const docTitle =
    target.kind === 'sale' || target.kind === 'purchase'
      ? `${target.transaction.txn_ref_number_char || 'Document'}`
      : target.kind === 'voucher'
        ? target.voucher.payment?.txn_ref_number_char ||
          target.voucher.expense?.txn_ref_number_char ||
          'Voucher'
        : target.report.title;

  // Automatically enrich line items with item_mrp/HSN from Item Master if missing, and compute previous party balance
  const enrichedTransaction = (() => {
    if (!isInvoiceTarget) return null;
    const raw = target.transaction;
    if (!raw.line_items || catalogItems.length === 0) return raw;
    const itemById = new Map(catalogItems.map((it) => [it.item_id, it]));
    const enrichedLines = raw.line_items.map((li: any) => {
      const cat = li.item_id ? itemById.get(li.item_id) : undefined;
      if (!cat) return li;
      return {
        ...li,
        mrp: Number(li.mrp) > 0 ? li.mrp : Number(cat.item_mrp || 0),
        hsn_sac_code: li.hsn_sac_code || li.lineitem_hsn_sac_code || cat.item_hsn_sac_code || '',
        item_code: li.item_code || cat.item_code || '',
      };
    });
    return { ...raw, line_items: enrichedLines };
  })();

  const resolvedPreviousPartyBalance = (() => {
    if (!isInvoiceTarget) return target.kind === 'voucher' ? target.previousPartyBalance : undefined;
    if (target.previousPartyBalance !== undefined) return target.previousPartyBalance;
    const txn = target.transaction;
    if (!txn.txn_name_id) return undefined;
    const party = parties.find((p) => p.name_id === txn.txn_name_id);
    if (!party) return undefined;
    const rawBal = Number(party.amount) || 0;
    const isSaved = Number(txn.txn_id) > 0;
    const txnBal = Number(txn.txn_balance_amount) || 0;
    if (target.kind === 'sale') {
      return isSaved ? rawBal - txnBal : rawBal;
    }
    return isSaved ? Math.abs(rawBal) - txnBal : Math.abs(rawBal);
  })();

  const containerId = 'universal-print-document-root';

  const getBuiltHtml = () => {
    const container = document.getElementById(containerId);
    if (!container) return '';
    return buildPrintableHtmlDocument({
      bodyHtml: container.innerHTML,
      title: docTitle,
      isThermal: isInvoiceTarget && mode === 'thermal',
      paperSize: isInvoiceTarget && mode === 'thermal' ? thermalWidth : paperSize,
      orientation: effectiveConfig.orientation,
      marginTopMm: effectiveConfig.marginTopMm,
      marginBottomMm: effectiveConfig.marginBottomMm,
      marginLeftMm: effectiveConfig.marginLeftMm,
      marginRightMm: effectiveConfig.marginRightMm,
    });
  };

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 3200);
  };

  const handlePrint = async () => {
    setIsPrinting(true);
    try {
      const html = getBuiltHtml();
      const isThermalMode = isInvoiceTarget && mode === 'thermal';
      if (html && window.api?.printHtml) {
        const res = await window.api.printHtml(html, {
          silent: Boolean(effectiveConfig.directSilentPrint && selectedPrinter),
          deviceName: selectedPrinter || undefined,
          isThermal: isThermalMode,
          paperSize: isThermalMode ? thermalWidth : paperSize,
          orientation: effectiveConfig.orientation,
          copies: 1, // Copies are rendered cleanly per copy page label if regular copies > 1, or pass copies for thermal
          marginTopMm: effectiveConfig.marginTopMm,
          marginBottomMm: effectiveConfig.marginBottomMm,
          marginLeftMm: effectiveConfig.marginLeftMm,
          marginRightMm: effectiveConfig.marginRightMm,
        });
        if (res.success) {
          showToast('Document sent to printer');
        } else {
          showToast(res.error || 'Print cancelled');
        }
      } else {
        window.print();
      }
    } catch (err: any) {
      console.error('[UniversalPrintPreview] Print error:', err);
      window.print();
    } finally {
      setIsPrinting(false);
    }
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    try {
      const html = getBuiltHtml();
      const isThermalMode = isInvoiceTarget && mode === 'thermal';
      if (html && window.api?.exportPdf) {
        const res = await window.api.exportPdf(html, {
          defaultFileName: docTitle.replace(/\s+/g, '_'),
          isThermal: isThermalMode,
          paperSize: isThermalMode ? thermalWidth : paperSize,
          orientation: effectiveConfig.orientation,
          marginTopMm: effectiveConfig.marginTopMm,
          marginBottomMm: effectiveConfig.marginBottomMm,
          marginLeftMm: effectiveConfig.marginLeftMm,
          marginRightMm: effectiveConfig.marginRightMm,
        });
        if (res.success && res.filePath) {
          showToast(`Saved PDF: ${res.filePath}`);
        } else if (!res.canceled && res.error) {
          showToast(`PDF error: ${res.error}`);
        }
      } else {
        window.print();
      }
    } catch (err: any) {
      showToast(err?.message || 'PDF export failed');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleShareEmail = () => {
    const html = getBuiltHtml();
    const isThermalMode = isInvoiceTarget && mode === 'thermal';
    const rawPaper = isThermalMode ? thermalWidth : paperSize;
    const selectedPaper: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch' =
      rawPaper === 'custom' ? 'A4' : rawPaper;
    const compName = activeCompany?.name || 'Our Business';

    if (target.kind === 'sale' || target.kind === 'purchase') {
      const txn: any = target.transaction;
      const partyName =
        target.kind === 'sale'
          ? txn.customer_name || 'Customer'
          : txn.supplier_name || 'Supplier';
      const partyEmail =
        target.kind === 'sale' ? txn.customer_email || '' : txn.supplier_email || '';
      const refNum = txn.txn_ref_number_char || 'Document';
      const label = target.kind === 'sale' ? 'Invoice' : 'Purchase Bill';

      void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
        invoiceNumber: refNum,
        docLabel: label,
        companyName: compName,
        invoiceDate: txn.txn_date,
        totalAmount: Number(txn.txn_total_amount || 0),
        balanceDue: Number(txn.txn_balance_amount || 0),
        partyId: txn.txn_name_id || null,
        customerName: partyName,
        defaultEmail: partyEmail,
        pdfHtml: html,
        pdfFileName: refNum,
        paperSize: selectedPaper,
        isThermal: isThermalMode,
      });
      return;
    }

    if (target.kind === 'voucher') {
      const pay = target.voucher.payment;
      const exp = target.voucher.expense;
      if (pay) {
        const isIn = target.voucher.kind === 'payment_in';
        const refNum = pay.txn_ref_number_char || 'Receipt';
        void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
          invoiceNumber: refNum,
          docLabel: isIn ? 'Payment Receipt' : 'Payment Voucher',
          companyName: compName,
          invoiceDate: pay.txn_date,
          totalAmount: Number(pay.total_amount || 0),
          partyId: pay.party_id || null,
          customerName: pay.party_name || 'Customer',
          pdfHtml: html,
          pdfFileName: refNum,
          paperSize: selectedPaper,
        });
        return;
      }
      if (exp) {
        const refNum = exp.txn_ref_number_char || 'EXP';
        void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
          invoiceNumber: refNum,
          docLabel: 'Expense Voucher',
          companyName: compName,
          invoiceDate: exp.txn_date,
          totalAmount: Number(exp.amount || 0),
          customerName: exp.vendor_name || exp.category_name,
          pdfHtml: html,
          pdfFileName: refNum,
          paperSize: selectedPaper,
        });
        return;
      }
    }

    if (target.kind === 'report') {
      void useEmailShareStore.getState().sendOrPromptInvoiceEmail({
        invoiceNumber: target.report.title,
        docLabel: 'Report',
        companyName: compName,
        customerName: 'Recipient',
        pdfHtml: html,
        pdfFileName: target.report.title.replace(/\s+/g, '_'),
        paperSize: selectedPaper,
      });
    }
  };

  const handleShareWhatsApp = () => {
    const html = getBuiltHtml();
    const isThermalMode = isInvoiceTarget && mode === 'thermal';
    const rawPaper = isThermalMode ? thermalWidth : paperSize;
    const selectedPaper: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch' =
      rawPaper === 'custom' ? 'A4' : rawPaper;
    const compName = activeCompany?.name || 'Our Business';

    if (target.kind === 'sale' || target.kind === 'purchase') {
      const txn: any = target.transaction;
      const partyName =
        target.kind === 'sale'
          ? txn.customer_name || 'Customer'
          : txn.supplier_name || 'Supplier';
      const partyPhone =
        target.kind === 'sale' ? txn.customer_phone || '' : txn.supplier_phone || '';
      const refNum = txn.txn_ref_number_char || 'Document';
      const totalAmt = Number(txn.txn_total_amount || 0);
      const balDue = Number(txn.txn_balance_amount || 0);
      const label = target.kind === 'sale' ? 'Invoice / Bill' : 'Purchase Bill';

      openWhatsAppShare({
        documentType: target.kind === 'sale' ? 'SALE_INVOICE' : 'PURCHASE_BILL',
        title: `Share ${label} ${refNum}`,
        refNumber: refNum,
        date: txn.txn_date,
        amount: totalAmt,
        balanceDue: balDue,
        defaultPartyId: txn.txn_name_id || null,
        defaultPartyName: partyName,
        defaultPhone: partyPhone,
        defaultMessage: `Hello ${partyName},\n\nPlease find your ${label.toLowerCase()} details from ${compName}:\n• Document #: ${refNum}\n• Date: ${String(txn.txn_date || '').slice(0, 10)}\n• Total Amount: ${getActiveCurrencySymbol()}${totalAmt.toFixed(2)}${balDue > 0 ? `\n• Balance Due: ${getActiveCurrencySymbol()}${balDue.toFixed(2)}` : ''}\n\nThank you for your business!`,
        pdfHtml: html,
        pdfFileName: refNum,
        paperSize: selectedPaper,
        isThermal: isThermalMode,
        includeUpiQrOption: target.kind === 'sale',
        upiAmount: balDue > 0 ? balDue : totalAmt,
      });
      return;
    }

    if (target.kind === 'voucher') {
      const pay = target.voucher.payment;
      const exp = target.voucher.expense;
      if (pay) {
        const isIn = target.voucher.kind === 'payment_in';
        const refNum = pay.txn_ref_number_char || 'Receipt';
        openWhatsAppShare({
          documentType: isIn ? 'PAYMENT_IN' : 'PAYMENT_OUT',
          title: `Share ${isIn ? 'Payment Receipt' : 'Payment Voucher'} ${refNum}`,
          refNumber: refNum,
          date: pay.txn_date,
          amount: pay.total_amount,
          defaultPartyId: pay.party_id || null,
          defaultPartyName: pay.party_name,
          defaultPhone: pay.party_phone || '',
          defaultMessage: `Hello ${pay.party_name},\n\n${isIn ? 'Payment Receipt' : 'Payment Voucher'} from ${compName}:\n• Voucher #: ${refNum}\n• Date: ${String(pay.txn_date || '').slice(0, 10)}\n• Amount: ${getActiveCurrencySymbol()}${Number(pay.total_amount || 0).toFixed(2)}\n• Mode: ${pay.payment_mode}\n\nThank you!`,
          pdfHtml: html,
          pdfFileName: refNum,
          paperSize,
        });
        return;
      }
      if (exp) {
        const refNum = exp.txn_ref_number_char || 'EXP';
        openWhatsAppShare({
          documentType: 'EXPENSE',
          title: `Share Expense Voucher ${refNum}`,
          refNumber: refNum,
          date: exp.txn_date,
          amount: exp.amount,
          defaultPartyName: exp.vendor_name || exp.category_name,
          defaultMessage: `Expense Voucher from ${compName}:\n• Voucher #: ${refNum}\n• Date: ${String(exp.txn_date || '').slice(0, 10)}\n• Category: ${exp.category_name}\n• Amount: ${getActiveCurrencySymbol()}${Number(exp.amount || 0).toFixed(2)}${exp.vendor_name ? `\n• Paid To: ${exp.vendor_name}` : ''}`,
          pdfHtml: html,
          pdfFileName: refNum,
          paperSize,
        });
        return;
      }
    }

    if (target.kind === 'report') {
      openWhatsAppShare({
        documentType: 'REPORT',
        title: `Share ${target.report.title}`,
        refNumber: target.report.title,
        defaultMessage: `*${target.report.title}* — ${compName}${target.report.dateRange ? `\nPeriod: ${target.report.dateRange}` : ''}${target.report.subtitle ? `\n${target.report.subtitle}` : ''}`,
        pdfHtml: html,
        pdfFileName: target.report.title.replace(/\s+/g, '_'),
        paperSize,
      });
    }
  };

  const copyCount = isInvoiceTarget && mode === 'regular' ? Math.max(1, Math.min(3, copies)) : 1;

  if (isDirectSalesPrint) {
    const directDevice =
      routedPrint.deviceName ||
      (routedPrint.isThermal ? 'Thermal Printer' : 'Normal Printer');

    return (
      <>
        <div
          className={`fixed bottom-4 right-4 z-[120] px-4 py-2.5 rounded-xl shadow-2xl border flex items-center gap-2 text-xs font-semibold ${
            toastKind === 'error'
              ? 'bg-rose-950 text-rose-100 border-rose-700'
              : toastKind === 'success'
                ? 'bg-emerald-950 text-emerald-100 border-emerald-700'
                : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          <Printer
            className={`w-4 h-4 shrink-0 ${
              toastKind === 'error'
                ? 'text-rose-400'
                : toastKind === 'success'
                  ? 'text-emerald-400'
                  : 'text-sky-400 animate-pulse'
            }`}
          />
          <span>{statusMessage || `Sending ${docTitle} to ${directDevice}...`}</span>
        </div>
        <div className="fixed -left-[10000px] top-0 pointer-events-none opacity-0" aria-hidden="true">
          <div id={containerId}>
            {target.kind === 'sale' || target.kind === 'purchase' ? (
              mode === 'thermal' ? (
                <ThermalReceiptTemplate
                  kind={target.kind}
                  transaction={enrichedTransaction || target.transaction}
                  config={effectiveConfig}
                  company={activeCompany}
                  bankAccounts={accounts}
                  previousPartyBalance={resolvedPreviousPartyBalance}
                />
              ) : (
                Array.from({ length: copyCount }).map((_, idx) => (
                  <div key={idx} className="print-copy-page bg-white">
                    <RegularInvoiceTemplate
                      kind={target.kind}
                      transaction={enrichedTransaction || target.transaction}
                      config={effectiveConfig}
                      company={activeCompany}
                      bankAccounts={accounts}
                      previousPartyBalance={resolvedPreviousPartyBalance}
                      copyLabel={
                        copyCount > 1
                          ? effectiveConfig.copyLabels[idx] || `COPY ${idx + 1}`
                          : undefined
                      }
                    />
                  </div>
                ))
              )
            ) : target.kind === 'voucher' ? (
              <VoucherPrintTemplate
                voucher={target.voucher}
                config={effectiveConfig}
                company={activeCompany}
                previousPartyBalance={target.previousPartyBalance}
              />
            ) : (
              <ReportAndRegisterPrintTemplate
                report={target.report}
                config={effectiveConfig}
                company={activeCompany}
              />
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 md:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-2xl w-full max-w-6xl h-[93vh] flex flex-col overflow-hidden text-slate-100">
        {/* TOP TOOLBAR */}
        <div className="px-4 py-3 border-b border-slate-700 bg-slate-900/95 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-indigo-500/20 rounded-lg text-indigo-400">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Print &amp; PDF Preview</span>
                <span className="text-xs font-mono text-indigo-300 bg-indigo-500/15 px-2 py-0.5 rounded">
                  {docTitle}
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                Live format switcher, copy labels &amp; native Chromium PDF export
              </p>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {isInvoiceTarget && (
              <div className="flex items-center bg-slate-800 p-0.5 rounded-lg border border-slate-700">
                <button
                  onClick={() => {
                    setMode('regular');
                    setSelectedPrinter(config.defaultRegularPrinter);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    mode === 'regular'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Regular
                </button>
                <button
                  onClick={() => {
                    setMode('thermal');
                    setSelectedPrinter(config.thermalPrinterName);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    mode === 'thermal'
                      ? 'bg-indigo-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  Thermal
                </button>
              </div>
            )}

            {/* Theme / Width Select */}
            {isInvoiceTarget && mode === 'regular' && (
              <>
                <ModernSelect
                  value={regularTheme}
                  onChange={(e) => setRegularTheme(e.target.value as RegularThemeId)}
                  className="h-8 px-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                  title="Invoice Theme"
                >
                  {REGULAR_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </ModernSelect>

                <ModernSelect
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PaperSizeRegular)}
                  className="h-8 px-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                  title="Paper Size"
                >
                  <option value="A4">A4</option>
                  <option value="A5">A5</option>
                  <option value="Letter">Letter</option>
                </ModernSelect>

                <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-lg px-2 h-8 text-xs">
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <ModernSelect
                    value={copies}
                    onChange={(e) => setCopies(Number(e.target.value))}
                    className="bg-transparent text-slate-100 focus:outline-none"
                    title="Number of Copies"
                  >
                    <option value={1} className="bg-slate-900">1 Copy</option>
                    <option value={2} className="bg-slate-900">2 Copies</option>
                    <option value={3} className="bg-slate-900">3 Copies</option>
                  </ModernSelect>
                </div>
              </>
            )}

            {isInvoiceTarget && mode === 'thermal' && (
              <>
                <ModernSelect
                  value={thermalTheme}
                  onChange={(e) => setThermalTheme(e.target.value as ThermalThemeId)}
                  className="h-8 px-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  {THERMAL_THEMES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.subtitle})
                    </option>
                  ))}
                </ModernSelect>
                <ModernSelect
                  value={thermalWidth}
                  onChange={(e) => setThermalWidth(e.target.value as PaperSizeThermal)}
                  className="h-8 px-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="2inch">2&quot; (58mm)</option>
                  <option value="3inch">3&quot; (80mm)</option>
                  <option value="4inch">4&quot; (104mm)</option>
                </ModernSelect>
              </>
            )}

            {printers.length > 0 && (
              <ModernSelect
                value={selectedPrinter}
                onChange={(e) => setSelectedPrinter(e.target.value)}
                className="h-8 px-2 text-xs bg-slate-800 border border-slate-700 rounded-lg text-slate-100 max-w-[165px]"
                title="Target Printer"
              >
                <option value="">System Default / Prompt</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name}
                  </option>
                ))}
              </ModernSelect>
            )}

            <button
              onClick={handleShareWhatsApp}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold transition-all shadow-sm"
              title="Share PDF & message via WhatsApp"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              WhatsApp
            </button>

            <button
              onClick={handleShareEmail}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-semibold transition-all shadow-sm"
              title="Email this PDF directly via Gmail or SMTP"
            >
              <Mail className="w-3.5 h-3.5" />
              Email PDF
            </button>

            <button
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 rounded-lg text-xs font-semibold transition-all disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              {isExportingPdf ? 'Saving...' : 'Save PDF'}
            </button>

            <button
              onClick={handlePrint}
              disabled={isPrinting}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold shadow-lg shadow-indigo-500/20 transition-all disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              {isPrinting ? 'Printing...' : 'Print Now'}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              aria-label="Close Preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* QUICK TOGGLES & ZOOM SUB-BAR */}
        <div className="px-4 py-2 bg-slate-900/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {isInvoiceTarget && (
              <>
                <span className="text-slate-400 font-semibold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Quick Toggles:
                </span>
                <label className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showYouSaved}
                    onChange={(e) => setShowYouSaved(e.target.checked)}
                    className="rounded accent-indigo-500"
                  />
                  <span>You Saved</span>
                </label>
                <label className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showHsnSummary}
                    onChange={(e) => setShowHsnSummary(e.target.checked)}
                    className="rounded accent-indigo-500"
                  />
                  <span>HSN Summary</span>
                </label>
                <label className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showUpiQr}
                    onChange={(e) => setShowUpiQr(e.target.checked)}
                    className="rounded accent-indigo-500"
                  />
                  <span>UPI QR</span>
                </label>
                <label className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-slate-800 border border-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPrevBal}
                    onChange={(e) => setShowPrevBal(e.target.checked)}
                    className="rounded accent-indigo-500"
                  />
                  <span>Prev. Balance Box</span>
                </label>
              </>
            )}
            {target.kind === 'report' && (
              <span className="text-slate-400 flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                Repeating Table Headers enabled automatically on multi-page PDF &amp; printouts
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {statusMessage && (
              <span className="text-emerald-400 font-semibold flex items-center gap-1 mr-2">
                <CheckCircle className="w-3.5 h-3.5" />
                {statusMessage}
              </span>
            )}
            <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded-md px-1.5 py-0.5">
              <button
                onClick={() => setZoom((z) => Math.max(60, z - 10))}
                className="p-0.5 hover:text-white text-slate-400"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-[11px] w-10 text-center">{zoom}%</span>
              <button
                onClick={() => setZoom((z) => Math.min(140, z + 10))}
                className="p-0.5 hover:text-white text-slate-400"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* PRINT CANVAS VIEWPORT */}
        <div className="flex-1 overflow-y-auto p-6 bg-slate-950/90 flex justify-center">
          <div
            style={{
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'top center',
              width:
                isInvoiceTarget && mode === 'thermal'
                  ? 'fit-content'
                  : paperSize === 'A5'
                    ? '640px'
                    : '820px',
            }}
          >
            <div id={containerId} className="space-y-6">
              {target.kind === 'sale' || target.kind === 'purchase' ? (
                mode === 'thermal' ? (
                  <div className="shadow-2xl rounded-sm overflow-hidden bg-white">
                    <ThermalReceiptTemplate
                      kind={target.kind}
                      transaction={enrichedTransaction || target.transaction}
                      config={effectiveConfig}
                      company={activeCompany}
                      bankAccounts={accounts}
                      previousPartyBalance={resolvedPreviousPartyBalance}
                    />
                  </div>
                ) : (
                  Array.from({ length: copyCount }).map((_, idx) => (
                    <div
                      key={idx}
                      className="print-copy-page shadow-2xl bg-white"
                    >
                      <RegularInvoiceTemplate
                        kind={target.kind}
                        transaction={enrichedTransaction || target.transaction}
                        config={effectiveConfig}
                        company={activeCompany}
                        bankAccounts={accounts}
                        previousPartyBalance={resolvedPreviousPartyBalance}
                        copyLabel={
                          copyCount > 1
                            ? effectiveConfig.copyLabels[idx] || `COPY ${idx + 1}`
                            : undefined
                        }
                      />
                    </div>
                  ))
                )
              ) : target.kind === 'voucher' ? (
                <div className="shadow-2xl bg-white">
                  <VoucherPrintTemplate
                    voucher={target.voucher}
                    config={effectiveConfig}
                    company={activeCompany}
                    previousPartyBalance={target.previousPartyBalance}
                  />
                </div>
              ) : (
                <div className="shadow-2xl bg-white">
                  <ReportAndRegisterPrintTemplate
                    report={target.report}
                    config={effectiveConfig}
                    company={activeCompany}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
