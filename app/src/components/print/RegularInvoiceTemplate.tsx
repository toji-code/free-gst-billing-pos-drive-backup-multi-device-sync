import React, { useEffect, useState } from 'react';
import {
  PrintConfig,
  RegularThemeId,
} from '../../types/print';
import {
  SalesTransaction,
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../types/transaction';
import {
  PurchaseTransaction,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../../types/purchase';
import { CompanyMeta } from '../../types/company';
import { BankAccount } from '../../types/banking';
import { numberToCurrencyWords, numberToWordsINR } from '../../utils/gst-calculator';
import { generateQrDataUrl, generateUpiUrl } from '../../utils/upi-qr';
import {
  buildHsnSummary,
  computeMrpSavings,
  formatINR,
  PrintableLineItemLike,
  resolveEffectiveUpi,
} from '../../utils/print-calculations';
import { formatDisplayDate, formatVoucherDateTimePrint } from '../../utils/date';
import {
  formatQty,
  getActiveCurrencySymbol,
  getCurrencyUnitNames,
  resolveTransactionCurrencyMeta,
  stripCurrencyTag,
} from '../../utils/currency';
import { useAppSettingsStore } from '../../store/settings.store';

interface RegularInvoiceTemplateProps {
  kind: 'sale' | 'purchase';
  transaction: SalesTransaction | PurchaseTransaction;
  config: PrintConfig;
  company?: CompanyMeta | null;
  bankAccounts?: BankAccount[];
  previousPartyBalance?: number;
  copyLabel?: string;
  previewOverrideTheme?: RegularThemeId;
  preGeneratedQrDataUrl?: string;
}

function getDocumentTitle(
  kind: 'sale' | 'purchase',
  txnType: number,
  config: PrintConfig
): string {
  const c = config.customTitles;
  if (kind === 'purchase') {
    if (txnType === TXN_TYPE_PURCHASE_ORDER) return c.purchaseOrder || 'PURCHASE ORDER';
    if (txnType === TXN_TYPE_PURCHASE_RETURN) return c.debitNote || 'DEBIT NOTE / PURCHASE RETURN';
    if (txnType === TXN_TYPE_PURCHASE_BILL) return c.purchase || 'PURCHASE BILL';
    return c.purchase || 'PURCHASE BILL';
  }
  switch (txnType) {
    case TXN_TYPE_ESTIMATE:
      return c.estimate || 'ESTIMATE / QUOTATION';
    case TXN_TYPE_PROFORMA_INVOICE:
      return c.proforma || 'PROFORMA INVOICE';
    case TXN_TYPE_SALE_ORDER:
      return c.saleOrder || 'SALE ORDER';
    case TXN_TYPE_DELIVERY_CHALLAN:
      return c.deliveryChallan || 'DELIVERY CHALLAN';
    case TXN_TYPE_SALE_RETURN:
      return c.creditNote || 'CREDIT NOTE / SALE RETURN';
    case TXN_TYPE_SALE_INVOICE:
    default:
      return c.sale || 'TAX INVOICE';
  }
}

export const RegularInvoiceTemplate: React.FC<RegularInvoiceTemplateProps> = ({
  kind,
  transaction,
  config,
  company,
  bankAccounts = [],
  previousPartyBalance,
  copyLabel,
  previewOverrideTheme,
  preGeneratedQrDataUrl,
}) => {
  const rawTheme = previewOverrideTheme || config.regularTheme;
  const theme = (rawTheme as string) === 'vyapar' ? 'bgs-standard' : rawTheme;
  const isMono = config.blackAndWhiteMode || theme === 'mono-contrast';
  const accent = isMono ? '#000000' : config.accentColor || '#1d4ed8';
  const tintBg = isMono ? '#ffffff' : `${accent}10`;
  const borderCol =
    isMono ||
    theme === 'tally' ||
    theme === 'double-border' ||
    theme === 'superstore-gst' ||
    theme === 'distributor-grid' ||
    theme === 'einvoice-logistics'
      ? '#1e293b'
      : '#cbd5e1';

  const isSale = kind === 'sale';
  const saleTxn = isSale ? (transaction as SalesTransaction) : null;
  const purchTxn = !isSale ? (transaction as PurchaseTransaction) : null;

  const partyName = isSale
    ? saleTxn?.customer_name || 'Walk-in Cash Customer'
    : purchTxn?.supplier_name || 'Cash Supplier';
  const partyPhone = isSale ? saleTxn?.customer_phone : purchTxn?.supplier_phone;
  const partyGstin = isSale ? saleTxn?.customer_gstin : purchTxn?.supplier_gstin;
  const partyAddress = isSale ? saleTxn?.customer_address : purchTxn?.supplier_address;

  const docTitle = getDocumentTitle(kind, transaction.txn_type, config);
  const lineItems = (transaction.line_items || []) as PrintableLineItemLike[];

  const paidAmount = Number(transaction.txn_cash_amount) || 0;
  const balanceDue = Number(transaction.txn_balance_amount) || 0;
  const grandTotal = Number(transaction.txn_total_amount) || 0;

  const isInterState =
    (Number(transaction.txn_igst_amount) || 0) > 0 &&
    (Number(transaction.txn_cgst_amount) || 0) === 0;

  const hsnRows = buildHsnSummary(lineItems);
  const { totalMrpSavings } = computeMrpSavings(lineItems, transaction.txn_discount_amount);

  const subTotalTaxable = lineItems.reduce(
    (sum, item) => sum + (Number(item.lineitem_taxable_amount) || 0),
    0
  );
  const appSettings = useAppSettingsStore((s) => s.settings);
  const fxMeta = resolveTransactionCurrencyMeta(transaction, appSettings);
  const useForeignDocCurrency = fxMeta.isForeign && fxMeta.displayMode !== 'base_only';
  const docSymbol = useForeignDocCurrency ? fxMeta.symbol : getActiveCurrencySymbol(appSettings);
  const toDocAmount = (baseVal: number | undefined | null): number => {
    const n = Number(baseVal) || 0;
    return useForeignDocCurrency && fxMeta.rateToBase > 0 ? n / fxMeta.rateToBase : n;
  };
  const fmtDoc = (baseVal: number | undefined | null): string => {
    const conv = toDocAmount(baseVal);
    return useForeignDocCurrency
      ? conv.toLocaleString(fxMeta.locale, {
          minimumFractionDigits: fxMeta.decimals,
          maximumFractionDigits: fxMeta.decimals,
        })
      : formatINR(conv);
  };
  const docGrandTotal =
    useForeignDocCurrency && Number(transaction.txn_foreign_total) > 0
      ? Number(transaction.txn_foreign_total)
      : toDocAmount(grandTotal);
  const fmtDocGrandTotal = useForeignDocCurrency
    ? docGrandTotal.toLocaleString(fxMeta.locale, {
        minimumFractionDigits: fxMeta.decimals,
        maximumFractionDigits: fxMeta.decimals,
      })
    : formatINR(grandTotal);
  const cleanNotesText = stripCurrencyTag(transaction.txn_notes);
  const amountInWordsText = useForeignDocCurrency
    ? numberToCurrencyWords(docGrandTotal, getCurrencyUnitNames(fxMeta.code))
    : numberToWordsINR(grandTotal);

  const includeInvoiceTime = Boolean(config.showInvoiceTime) && appSettings.txn_header_add_time !== '0';
  const totalQty = lineItems.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
  const totalFreeQty = lineItems.reduce(
    (sum, item) => sum + (Number(item.lineitem_free_quantity) || 0),
    0
  );

  // Resolve UPI ID & Bank
  const resolvedUpi = resolveEffectiveUpi(config, company, bankAccounts);
  const shouldShowQr =
    config.showUpiQr &&
    isSale &&
    resolvedUpi.upiId.length > 0 &&
    (!config.upiQrOnlyWhenBalanceDue || balanceDue > 0);

  const [qrDataUrl, setQrDataUrl] = useState<string>(preGeneratedQrDataUrl || '');

  useEffect(() => {
    if (preGeneratedQrDataUrl !== undefined) {
      setQrDataUrl(preGeneratedQrDataUrl);
      return;
    }
    let active = true;
    if (!shouldShowQr || !resolvedUpi.upiId) {
      setQrDataUrl('');
      return;
    }
    const upiUrl = generateUpiUrl({
      upiId: resolvedUpi.upiId,
      payeeName: resolvedUpi.payeeName,
      amount: balanceDue > 0 ? balanceDue : undefined,
      transactionNote: transaction.txn_ref_number_char || 'Invoice Payment',
    });
    generateQrDataUrl(upiUrl, { width: 140, margin: 1 }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [shouldShowQr, resolvedUpi.upiId, resolvedUpi.payeeName, balanceDue, transaction.txn_ref_number_char]);

  const effectiveBankName =
    config.bankName || resolvedUpi.bankAccount?.bank_name || resolvedUpi.bankAccount?.account_name || '';
  const effectiveBankAcc = config.bankAccountNumber || resolvedUpi.bankAccount?.account_number || '';
  const effectiveIfsc = config.bankIfsc || resolvedUpi.bankAccount?.ifsc_code || '';
  const effectiveBranch = config.bankBranch || '';
  const hasBankInfo = Boolean(effectiveBankName || effectiveBankAcc || effectiveIfsc);

  // Typography sizing
  const baseFontClass =
    theme === 'compact-half' || config.paperSize === 'A5' || config.textSizeScale === 'small'
      ? 'text-[10px]'
      : config.textSizeScale === 'large'
        ? 'text-[12.5px]'
        : 'text-[11px]';

  // Empty filler rows when enabled
  const emptyRowCount = config.expandTableToPage
    ? Math.max(0, Math.max(config.minEmptyRows, 8) - lineItems.length)
    : Math.max(0, (config.minEmptyRows || 0) - lineItems.length);

  // Prev balance reminder (strictly separate from Grand Total)
  const prevBal = previousPartyBalance ?? 0;
  const showPrevBalanceCard =
    config.showPreviousBalance &&
    Boolean(transaction.txn_name_id) &&
    (previousPartyBalance !== undefined && (prevBal !== 0 || balanceDue > 0));
  const netClosingBalance = prevBal + balanceDue;

  const isDoubleBorder = theme === 'double-border';
  const isBoldStrip = theme === 'bold-strip';
  const isMinimal = theme === 'minimal' || theme === 'service-consultancy';
  const isModern = theme === 'modern';
  const isTally = theme === 'tally' || theme === 'mono-contrast';
  const isBgsStandard = theme === 'bgs-standard';
  const isCorporateBanner = theme === 'corporate-banner';
  const isEcommerceRetail = theme === 'ecommerce-retail';
  const isEditorialStripe = theme === 'editorial-stripe';
  const isSuperstoreGst = theme === 'superstore-gst';
  const isDistributorGrid = theme === 'distributor-grid';
  const isServiceConsultancy = theme === 'service-consultancy';
  const isEinvoiceLogistics = theme === 'einvoice-logistics';
  const isSolidTableHeader = isBoldStrip || isModern || isCorporateBanner || isEditorialStripe;
  const isHairlineRows = isMinimal || isEcommerceRetail || isEditorialStripe || isServiceConsultancy;

  const outerFrameClass = isDoubleBorder
    ? 'border-4 border-double border-slate-900 p-4'
    : isMinimal || isEditorialStripe || isEcommerceRetail
      ? 'p-5'
      : isModern || isCorporateBanner
        ? 'border border-slate-200 rounded-lg p-5 shadow-none'
        : 'border border-slate-800 p-4';

  const logoElement =
    config.showLogo && config.logoDataUrl ? (
      <img
        src={config.logoDataUrl}
        alt="Business Logo"
        className="max-h-14 max-w-[110px] object-contain shrink-0"
      />
    ) : null;

  return (
    <div
      className={`bg-white text-slate-900 font-sans leading-snug ${baseFontClass} ${outerFrameClass}`}
      style={{
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* Multi-copy & Document Type Strip */}
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
          {transaction.txn_reverse_charge === 1 ? 'Tax Payable Under Reverse Charge: Yes' : ''}
        </span>
        {copyLabel && (
          <span
            className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 border rounded-sm"
            style={{ borderColor: borderCol, color: accent }}
          >
            {copyLabel}
          </span>
        )}
      </div>

      {/* HEADER */}
      {isCorporateBanner ? (
        <div className="mb-3 space-y-2.5">
          <div
            className="rounded-t-md px-4 py-3 text-white flex items-center justify-between"
            style={{ backgroundColor: accent }}
          >
            <div className="flex items-center gap-3">
              {logoElement && <div className="bg-white p-1 rounded">{logoElement}</div>}
              <div>
                <div className="text-base font-black uppercase tracking-wider leading-tight">
                  {config.showCompanyName ? company?.name || 'My Business Enterprise' : docTitle}
                </div>
                <div className="text-[10px] tracking-widest uppercase opacity-90 font-semibold">
                  {docTitle}
                </div>
              </div>
            </div>
            <div className="text-right text-[10px] font-mono opacity-95">
              {config.showCompanyGstin && company?.gstin && <div>GSTIN: {company.gstin}</div>}
              {config.showCompanyPhone && company?.phone && <div>Mobile: {company.phone}</div>}
              {config.showCompanyAddress && company?.state && <div>{company.state}</div>}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded px-2.5 py-1.5 bg-slate-100 text-[10px]">
              <span className="text-slate-500 font-semibold">Invoice #: </span>
              <span className="font-mono font-bold text-slate-900">{transaction.txn_ref_number_char}</span>
            </div>
            <div className="rounded px-2.5 py-1.5 bg-slate-100 text-[10px] text-center">
              <span className="text-slate-500 font-semibold">Date &amp; Time: </span>
              <span className="font-bold text-slate-900">
                {formatVoucherDateTimePrint(transaction.txn_date, transaction.txn_date_created, includeInvoiceTime)}
              </span>
            </div>
            <div className="rounded px-2.5 py-1.5 bg-slate-100 text-[10px] text-right">
              <span className="text-slate-500 font-semibold">Due Date: </span>
              <span className="font-bold text-slate-900">{formatDisplayDate(transaction.txn_due_date || transaction.txn_date, transaction.txn_due_date || transaction.txn_date)}</span>
            </div>
          </div>
        </div>
      ) : isEditorialStripe ? (
        <div className="pb-3 mb-3 border-b-[3px]" style={{ borderColor: accent }}>
          <div className="flex items-start justify-between gap-4">
            <div>
              {logoElement}
              <div className="text-sm font-black uppercase tracking-widest mt-1" style={{ color: accent }}>
                {docTitle}
              </div>
            </div>
            <div className="text-right">
              {config.showCompanyName && (
                <h1 className="text-base font-black text-slate-950 uppercase tracking-tight">
                  {company?.name || 'My Business Enterprise'}
                </h1>
              )}
              {config.showCompanyGstin && company?.gstin && (
                <div className="text-[10px] font-mono font-semibold text-slate-800">GSTIN {company.gstin}</div>
              )}
              {config.showCompanyAddress && company?.state && (
                <div className="text-[10px] text-slate-600">{company.state}</div>
              )}
              {config.showCompanyPhone && company?.phone && (
                <div className="text-[10px] font-mono text-slate-600">Mobile: {company.phone}</div>
              )}
            </div>
          </div>
        </div>
      ) : isEcommerceRetail ? (
        <div className="pb-3 mb-3 border-b border-slate-300">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm font-black uppercase tracking-wider" style={{ color: accent }}>
              {docTitle}
            </span>
            <span className="text-[9.5px] font-bold uppercase tracking-widest text-slate-500">
              {copyLabel || 'ORIGINAL FOR RECIPIENT'}
            </span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              {config.showCompanyName && (
                <h1 className="text-base font-black text-slate-950 uppercase">
                  {company?.name || 'My Business Enterprise'}
                </h1>
              )}
              {config.showCompanyGstin && company?.gstin && (
                <div className="text-[10px] font-mono font-bold text-slate-800">GSTIN: {company.gstin}</div>
              )}
              {config.showCompanyAddress && company?.state && (
                <div className="text-[10px] text-slate-600">{company.state}</div>
              )}
              {config.showCompanyPhone && company?.phone && (
                <div className="text-[10px] font-mono text-slate-600">Mobile: {company.phone}</div>
              )}
            </div>
            {logoElement && <div className="shrink-0">{logoElement}</div>}
          </div>
        </div>
      ) : isSuperstoreGst ? (
        <div className="mb-2 border-b pb-2.5" style={{ borderColor: borderCol }}>
          <div className="text-center font-black uppercase tracking-wider text-sm mb-2" style={{ color: accent }}>
            {docTitle}
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="w-24 shrink-0">{logoElement}</div>
            <div className="flex-1 text-center">
              {config.showCompanyName && (
                <h1 className="text-base font-black uppercase text-slate-950">
                  {company?.name || 'My Business Enterprise'}
                </h1>
              )}
              {config.showCompanyGstin && company?.gstin && (
                <div className="text-[10px] font-mono font-semibold">GSTIN: {company.gstin}</div>
              )}
              {config.showCompanyAddress && company?.state && (
                <div className="text-[10px] text-slate-600">{company.state}</div>
              )}
              {config.showCompanyPhone && company?.phone && (
                <div className="text-[10px] font-mono text-slate-700">Mobile: {company.phone}</div>
              )}
            </div>
            <div className="w-24 shrink-0 text-right text-[9.5px] font-semibold text-slate-600">
              {copyLabel || 'ORIGINAL'}
            </div>
          </div>
        </div>
      ) : isDistributorGrid ? (
        <div className="mb-0 border" style={{ borderColor: borderCol }}>
          <div className="text-center font-bold uppercase text-xs py-1 border-b" style={{ borderColor: borderCol, color: accent }}>
            {docTitle}
          </div>
          <div className="grid grid-cols-12">
            <div className="col-span-6 p-2.5 border-r flex items-start gap-2.5" style={{ borderColor: borderCol }}>
              {logoElement}
              <div>
                {config.showCompanyName && (
                  <h1 className="text-sm font-black uppercase text-slate-950">{company?.name || 'My Business Enterprise'}</h1>
                )}
                {config.showCompanyGstin && company?.gstin && (
                  <div className="text-[9.5px] font-mono font-bold">GSTIN {company.gstin}</div>
                )}
                {config.showCompanyAddress && company?.state && (
                  <div className="text-[9.5px] text-slate-600">{company.state}</div>
                )}
                {config.showCompanyPhone && company?.phone && (
                  <div className="text-[9.5px] font-mono text-slate-600">Mobile: {company.phone}</div>
                )}
              </div>
            </div>
            <div className="col-span-6 grid grid-cols-2 text-[10px]">
              <div className="p-2 border-r border-b" style={{ borderColor: borderCol }}>
                <div className="text-slate-500">Invoice #:</div>
                <div className="font-mono font-bold">{transaction.txn_ref_number_char}</div>
              </div>
              <div className="p-2 border-b" style={{ borderColor: borderCol }}>
                <div className="text-slate-500">Date &amp; Time:</div>
                <div className="font-bold">
                  {formatVoucherDateTimePrint(transaction.txn_date, transaction.txn_date_created, includeInvoiceTime)}
                </div>
              </div>
              <div className="p-2 border-r" style={{ borderColor: borderCol }}>
                <div className="text-slate-500">Place of Supply:</div>
                <div className="font-bold">{transaction.txn_place_of_supply || company?.state || 'Local'}</div>
              </div>
              <div className="p-2">
                <div className="text-slate-500">Due Date:</div>
                <div className="font-bold">{formatDisplayDate(transaction.txn_due_date || transaction.txn_date, transaction.txn_due_date || transaction.txn_date)}</div>
              </div>
            </div>
          </div>
        </div>
      ) : isEinvoiceLogistics ? (
        <div className="pb-2.5 mb-2.5 border-b" style={{ borderColor: borderCol }}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 flex-1">
              {logoElement}
              <div>
                {config.showCompanyName && (
                  <h1 className="text-base font-black uppercase text-slate-950">{company?.name || 'My Business Enterprise'}</h1>
                )}
                {config.showCompanyAddress && company?.state && (
                  <div className="text-[10px] text-slate-600">{company.state}</div>
                )}
                <div className="flex flex-wrap gap-3 text-[10px] font-mono mt-0.5">
                  {config.showCompanyGstin && company?.gstin && <span className="font-bold">GSTIN: {company.gstin}</span>}
                  {config.showCompanyPhone && company?.phone && <span>Mobile: {company.phone}</span>}
                </div>
                {(saleTxn as { txn_irn_number?: string } | null)?.txn_irn_number && (
                  <div className="text-[9px] font-mono text-slate-600 mt-1">
                    IRN: {(saleTxn as { txn_irn_number?: string } | null)?.txn_irn_number}
                  </div>
                )}
              </div>
            </div>
            <div className="text-right shrink-0 flex flex-col items-end gap-1">
              <div className="text-sm font-black uppercase tracking-wider" style={{ color: accent }}>
                {docTitle}
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt="IRN / UPI QR"
                  className="w-16 h-16 border border-slate-300 p-0.5 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      ) : isBoldStrip ? (
        <div
          className="rounded-md px-4 py-3 mb-3 flex items-center justify-between text-white"
          style={{ backgroundColor: accent }}
        >
          <div className="flex items-center gap-3">
            {logoElement && (
              <div className="bg-white p-1 rounded">{logoElement}</div>
            )}
            <div>
              {config.showCompanyName && (
                <h1 className="text-lg font-black uppercase tracking-tight leading-tight">
                  {company?.name || 'My Business Enterprise'}
                </h1>
              )}
              {config.showCompanyAddress && company?.state && (
                <p className="text-[10px] opacity-90">{company.state}</p>
              )}
              <div className="flex flex-wrap gap-3 text-[10px] opacity-95 mt-0.5 font-mono">
                {config.showCompanyGstin && company?.gstin && <span>GSTIN: {company.gstin}</span>}
                {config.showCompanyPhone && company?.phone && <span>Ph: {company.phone}</span>}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-base font-black uppercase tracking-wider">{docTitle}</div>
            <div className="text-[11px] font-mono font-bold mt-0.5">
              #{transaction.txn_ref_number_char}
            </div>
            <div className="text-[10px] opacity-90">
              {includeInvoiceTime ? 'Date & Time: ' : 'Date: '}
              {formatVoucherDateTimePrint(transaction.txn_date, transaction.txn_date_created, includeInvoiceTime)}
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`flex justify-between items-start gap-4 pb-3 mb-3 ${
            isMinimal ? 'border-b border-slate-200' : 'border-b-2'
          }`}
          style={!isMinimal ? { borderColor: accent } : undefined}
        >
          <div
            className={`flex items-start gap-3 flex-1 ${
              config.logoPosition === 'center' ? 'justify-center text-center flex-col items-center' : ''
            }`}
          >
            {config.logoPosition !== 'right' && logoElement}
            <div>
              {config.showCompanyName && (
                <h1
                  className="text-lg font-black uppercase tracking-tight leading-tight"
                  style={{ color: isTally ? '#000000' : accent }}
                >
                  {company?.name || 'My Business Enterprise'}
                </h1>
              )}
              {config.showCompanyAddress && company?.state && (
                <p className="text-slate-600 mt-0.5">State / Origin: {company.state}</p>
              )}
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5 font-mono text-[10px] text-slate-700">
                {config.showCompanyGstin && company?.gstin && (
                  <span className="font-semibold text-slate-900">GSTIN: {company.gstin}</span>
                )}
                {config.showCompanyPhone && company?.phone && <span>Phone: {company.phone}</span>}
              </div>
            </div>
            {config.logoPosition === 'right' && logoElement}
          </div>

          <div className="text-right shrink-0">
            <div
              className="text-base font-black uppercase tracking-wider"
              style={{ color: accent }}
            >
              {docTitle}
            </div>
            <div className="mt-1 space-y-0.5 text-[10.5px]">
              <div>
                <span className="text-slate-500">{isSale ? 'Invoice No:' : 'Voucher No:'}</span>{' '}
                <span className="font-mono font-bold text-slate-900">
                  {transaction.txn_ref_number_char}
                </span>
              </div>
              <div>
                <span className="text-slate-500">{includeInvoiceTime ? 'Date & Time:' : 'Date:'}</span>{' '}
                <span className="font-semibold text-slate-900">
                  {formatVoucherDateTimePrint(transaction.txn_date, transaction.txn_date_created, includeInvoiceTime)}
                </span>
              </div>
              {purchTxn?.supplier_invoice_number && (
                <div>
                  <span className="text-slate-500">Supplier Inv:</span>{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {purchTxn.supplier_invoice_number}
                  </span>
                </div>
              )}
              {transaction.txn_due_date && (
                <div>
                  <span className="text-slate-500">Due Date:</span>{' '}
                  <span className="font-semibold text-slate-900">{formatDisplayDate(transaction.txn_due_date, transaction.txn_due_date)}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PARTY & METADATA GRID */}
      <div
        className={`grid grid-cols-12 gap-3 mb-3 ${
          isMinimal || isServiceConsultancy
            ? 'pb-2.5 border-b border-slate-200'
            : isModern || isCorporateBanner
              ? 'rounded-md border border-slate-200 p-2.5'
              : isDistributorGrid
                ? 'border-x border-b p-2.5 mb-3'
                : 'border p-2.5'
        }`}
        style={
          !isMinimal && !isServiceConsultancy
            ? {
                borderColor: borderCol,
                backgroundColor: isModern || isBgsStandard ? tintBg : '#ffffff',
              }
            : undefined
        }
      >
        <div className="col-span-7 pr-2 border-r border-slate-300">
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-500 mb-0.5">
            {isSale ? 'Bill To / Customer Details' : 'Supplier / Vendor Details'}
          </div>
          <div className="font-bold text-[12px] text-slate-950">{partyName}</div>
          {config.showPartyAddress && partyAddress && (
            <p className="text-slate-600 mt-0.5 whitespace-pre-line">{partyAddress}</p>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-[10px]">
            {config.showPartyPhone && partyPhone && (
              <span>
                <span className="text-slate-500">Ph:</span>{' '}
                <span className="font-mono">{partyPhone}</span>
              </span>
            )}
            {config.showPartyGstin && partyGstin && (
              <span>
                <span className="text-slate-500">GSTIN:</span>{' '}
                <span className="font-mono font-semibold">{partyGstin}</span>
              </span>
            )}
          </div>
        </div>

        <div className="col-span-5 pl-1 space-y-1 text-[10.5px]">
          {config.showPlaceOfSupply && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Place of Supply:</span>
              <span className="font-semibold text-right">
                {transaction.txn_place_of_supply || company?.state || 'Local'}
              </span>
            </div>
          )}
          {config.showPaymentTerms && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Payment Mode:</span>
              <span className="font-semibold text-right">
                {transaction.payment_type_name || (balanceDue > 0 ? 'Credit / Partial' : 'Cash')}
              </span>
            </div>
          )}
          {transaction.converted_from_ref_number && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Converted From:</span>
              <span className="font-mono font-semibold text-right">
                {transaction.converted_from_ref_number}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Status:</span>
            <span className="font-bold uppercase text-right">
              {balanceDue <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL PAID' : 'UNPAID'}
            </span>
          </div>
        </div>
      </div>

      {/* ITEMS TABLE */}
      <table
        className="w-full border-collapse mb-3"
        style={{ borderColor: borderCol }}
      >
        <thead>
          <tr
            className="text-[10px] font-bold uppercase"
            style={{
              backgroundColor: isMono
                ? '#f8fafc'
                : isSolidTableHeader
                  ? accent
                  : isServiceConsultancy
                    ? '#ffffff'
                    : tintBg,
              color: isSolidTableHeader ? (isMono ? '#000000' : '#ffffff') : '#0f172a',
              borderTop: isHairlineRows ? '1px solid #cbd5e1' : `1px solid ${borderCol}`,
              borderBottom: isHairlineRows ? `2px solid ${accent}` : `1px solid ${borderCol}`,
            }}
          >
            <th className="py-1.5 px-1.5 text-center border-x" style={{ borderColor: borderCol, width: 26 }}>
              #
            </th>
            <th className="py-1.5 px-2 text-left border-r" style={{ borderColor: borderCol }}>
              Item Description
            </th>
            {config.colHsn && (
              <th className="py-1.5 px-1.5 text-center border-r" style={{ borderColor: borderCol }}>
                HSN/SAC
              </th>
            )}
            {config.colMrp && (
              <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
                MRP
              </th>
            )}
            {config.colQty && (
              <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
                Qty
              </th>
            )}
            {config.colFreeQty && (
              <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
                Free
              </th>
            )}
            {config.colUnit && (
              <th className="py-1.5 px-1.5 text-center border-r" style={{ borderColor: borderCol }}>
                Unit
              </th>
            )}
            <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
              Rate
            </th>
            {config.colDiscount && (
              <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
                Disc
              </th>
            )}
            {config.colTaxPercent && (
              <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
                GST %
              </th>
            )}
            {config.colTaxAmount && (
              <th className="py-1.5 px-1.5 text-right border-r" style={{ borderColor: borderCol }}>
                GST Amt
              </th>
            )}
            <th className="py-1.5 px-2 text-right border-r" style={{ borderColor: borderCol }}>
              Amount ({docSymbol})
            </th>
          </tr>
        </thead>
        <tbody>
          {lineItems.map((item, idx) => {
            const hsn = item.hsn_sac_code || item.lineitem_hsn_sac_code || '—';
            const subMeta: string[] = [];
            if (config.colBatch && item.batch_number) subMeta.push(`Batch: ${item.batch_number}`);
            if (config.colExpiry && item.expiry_date) subMeta.push(`Exp: ${item.expiry_date}`);
            if (item.serial_number) subMeta.push(`S/N: ${item.serial_number}`);

            return (
              <tr
                key={idx}
                className="border-b"
                style={{
                  borderColor: isHairlineRows ? '#e2e8f0' : borderCol,
                  backgroundColor:
                    (isBgsStandard || isSuperstoreGst) && idx % 2 === 1 && !isMono ? '#f8fafc' : '#ffffff',
                }}
              >
                <td className="py-1.5 px-1.5 text-center font-mono border-x" style={{ borderColor: borderCol }}>
                  {idx + 1}
                </td>
                <td className="py-1.5 px-2 border-r" style={{ borderColor: borderCol }}>
                  <div className="font-semibold text-slate-900">{item.item_name}</div>
                  {config.colItemDescription && item.item_code && (
                    <div className="text-[9.5px] text-slate-500">Code: {item.item_code}</div>
                  )}
                  {subMeta.length > 0 && (
                    <div className="text-[9.5px] font-mono text-slate-600">{subMeta.join(' | ')}</div>
                  )}
                </td>
                {config.colHsn && (
                  <td className="py-1.5 px-1.5 text-center font-mono border-r" style={{ borderColor: borderCol }}>
                    {hsn}
                  </td>
                )}
                {config.colMrp && (
                  <td className="py-1.5 px-1.5 text-right font-mono text-slate-600 border-r" style={{ borderColor: borderCol }}>
                    {Number(item.mrp) > 0 ? fmtDoc(item.mrp) : '—'}
                  </td>
                )}
                {config.colQty && (
                  <td className="py-1.5 px-1.5 text-right font-mono font-semibold border-r" style={{ borderColor: borderCol }}>
                    {formatQty(item.quantity, { settings: appSettings })}
                  </td>
                )}
                {config.colFreeQty && (
                  <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                    {formatQty(item.lineitem_free_quantity || 0, { settings: appSettings })}
                  </td>
                )}
                {config.colUnit && (
                  <td className="py-1.5 px-1.5 text-center text-slate-700 border-r" style={{ borderColor: borderCol }}>
                    {item.unit_name || 'PCS'}
                  </td>
                )}
                <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                  {fmtDoc(item.priceperunit)}
                </td>
                {config.colDiscount && (
                  <td className="py-1.5 px-1.5 text-right font-mono text-slate-600 border-r" style={{ borderColor: borderCol }}>
                    {Number(item.discount_amount) > 0 ? fmtDoc(item.discount_amount) : '—'}
                  </td>
                )}
                {config.colTaxPercent && (
                  <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                    {Number(item.tax_rate) > 0 ? `${item.tax_rate}%` : '0%'}
                  </td>
                )}
                {config.colTaxAmount && (
                  <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                    {fmtDoc(item.lineitem_tax_amount)}
                  </td>
                )}
                <td className="py-1.5 px-2 text-right font-mono font-bold border-r" style={{ borderColor: borderCol }}>
                  {fmtDoc(item.total_amount)}
                </td>
              </tr>
            );
          })}

          {Array.from({ length: emptyRowCount }).map((_, i) => (
            <tr key={`empty-${i}`} className="border-b" style={{ borderColor: isMinimal ? '#f1f5f9' : borderCol }}>
              <td className="py-2 px-1.5 border-x" style={{ borderColor: borderCol }}>&nbsp;</td>
              <td className="py-2 px-2 border-r" style={{ borderColor: borderCol }}>&nbsp;</td>
              {config.colHsn && <td className="border-r" style={{ borderColor: borderCol }} />}
              {config.colMrp && <td className="border-r" style={{ borderColor: borderCol }} />}
              {config.colQty && <td className="border-r" style={{ borderColor: borderCol }} />}
              {config.colFreeQty && <td className="border-r" style={{ borderColor: borderCol }} />}
              {config.colUnit && <td className="border-r" style={{ borderColor: borderCol }} />}
              <td className="border-r" style={{ borderColor: borderCol }} />
              {config.colDiscount && <td className="border-r" style={{ borderColor: borderCol }} />}
              {config.colTaxPercent && <td className="border-r" style={{ borderColor: borderCol }} />}
              {config.colTaxAmount && <td className="border-r" style={{ borderColor: borderCol }} />}
              <td className="border-r" style={{ borderColor: borderCol }} />
            </tr>
          ))}

          {/* Table Totals Bar */}
          <tr
            className="font-bold border-b"
            style={{ borderColor: borderCol, backgroundColor: isMono ? '#ffffff' : '#f8fafc' }}
          >
            <td colSpan={2 + (config.colHsn ? 1 : 0) + (config.colMrp ? 1 : 0)} className="py-1.5 px-2 text-right border-x" style={{ borderColor: borderCol }}>
              Total ({lineItems.length} Items)
            </td>
            {config.colQty && (
              <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                {formatQty(totalQty, { settings: appSettings })}
              </td>
            )}
            {config.colFreeQty && (
              <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                {formatQty(totalFreeQty, { settings: appSettings })}
              </td>
            )}
            {config.colUnit && <td className="border-r" style={{ borderColor: borderCol }} />}
            <td className="border-r" style={{ borderColor: borderCol }} />
            {config.colDiscount && <td className="border-r" style={{ borderColor: borderCol }} />}
            {config.colTaxPercent && <td className="border-r" style={{ borderColor: borderCol }} />}
            {config.colTaxAmount && (
              <td className="py-1.5 px-1.5 text-right font-mono border-r" style={{ borderColor: borderCol }}>
                {fmtDoc(transaction.txn_tax_amount)}
              </td>
            )}
            <td className="py-1.5 px-2 text-right font-mono border-r" style={{ borderColor: borderCol }}>
              {fmtDocGrandTotal}
            </td>
          </tr>
        </tbody>
      </table>

      {/* MIDDLE SPLIT: BANK / QR / WORDS (LEFT) + TOTALS & YOU SAVED (RIGHT) */}
      <div className="grid grid-cols-12 gap-3 mb-3 items-start">
        {/* Left column: Amount in Words, Bank Details, UPI QR, Previous Balance Reminder */}
        <div className="col-span-7 space-y-2">
          {config.showAmountInWords && (
            <div className="border p-2 rounded-sm" style={{ borderColor: borderCol, backgroundColor: isMono ? '#fff' : '#f8fafc' }}>
              <span className="text-[9.5px] font-bold uppercase text-slate-500 block">
                Invoice Amount In Words
              </span>
              <span className="font-semibold text-slate-900">
                {amountInWordsText}
              </span>
            </div>
          )}

          {/* Bank Details + Dynamic UPI QR */}
          {((config.showBankDetails && hasBankInfo) || shouldShowQr) && (
            <div className="flex items-center justify-between gap-3 border p-2 rounded-sm" style={{ borderColor: borderCol }}>
              {config.showBankDetails && hasBankInfo && (
                <div className="text-[10px] space-y-0.5 flex-1">
                  <div className="font-bold uppercase text-slate-700 text-[9.5px]">Bank Details</div>
                  {effectiveBankName && <div><span className="text-slate-500">Bank:</span> <span className="font-semibold">{effectiveBankName}</span></div>}
                  {effectiveBankAcc && <div><span className="text-slate-500">A/C No:</span> <span className="font-mono font-semibold">{effectiveBankAcc}</span></div>}
                  {effectiveIfsc && <div><span className="text-slate-500">IFSC:</span> <span className="font-mono font-semibold">{effectiveIfsc}</span> {effectiveBranch ? `(${effectiveBranch})` : ''}</div>}
                  {resolvedUpi.upiId && <div><span className="text-slate-500">UPI ID:</span> <span className="font-mono font-semibold">{resolvedUpi.upiId}</span></div>}
                </div>
              )}

              {shouldShowQr && (
                <div className="flex flex-col items-center text-center shrink-0 pl-2 border-l border-slate-200">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="UPI Payment QR"
                      className="w-20 h-20 object-contain border border-slate-300 p-0.5 bg-white"
                    />
                  ) : (
                    <div className="w-20 h-20 border border-dashed border-slate-400 flex items-center justify-center text-[9px] text-slate-400">
                      UPI QR
                    </div>
                  )}
                  <span className="text-[8.5px] font-bold mt-0.5 text-slate-700">
                    Scan to Pay {balanceDue > 0 ? `${getActiveCurrencySymbol()}${formatINR(balanceDue)}` : ''}
                  </span>
                  <span className="text-[8px] font-mono text-slate-500 max-w-[96px] truncate">
                    {resolvedUpi.upiId}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Previous Party Balance Reminder (Strict Accounting Separation) */}
          {showPrevBalanceCard && (
            <div
              className="border p-2 rounded-sm flex items-center justify-between gap-2 text-[10px]"
              style={{ borderColor: borderCol, backgroundColor: isMono ? '#fff' : '#fffbeb' }}
            >
              <div>
                <div className="font-bold text-slate-800 uppercase text-[9px]">
                  Party Account Balance Reminder (Separate from Invoice Total)
                </div>
                <div className="text-slate-600 mt-0.5">
                  Prev. Balance: <span className="font-mono font-semibold">{getActiveCurrencySymbol()}{formatINR(prevBal)}</span>
                  {' • '}Current Unpaid: <span className="font-mono font-semibold">{getActiveCurrencySymbol()}{formatINR(balanceDue)}</span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[9px] uppercase text-slate-500 block">Net Receivable</span>
                <span className="font-mono font-black text-slate-950">{getActiveCurrencySymbol()}{formatINR(netClosingBalance)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Right column: Summary Breakdown + You Saved */}
        <div className="col-span-5 border rounded-sm overflow-hidden" style={{ borderColor: borderCol }}>
          <div className="p-2 space-y-1 font-mono text-[10.5px]">
            <div className="flex justify-between">
              <span className="font-sans text-slate-600">Taxable Value</span>
              <span>{docSymbol}{fmtDoc(subTotalTaxable)}</span>
            </div>

            {config.showTaxBreakup && (
              <>
                {isInterState ? (
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-600">IGST</span>
                    <span>{docSymbol}{fmtDoc(transaction.txn_igst_amount)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-600">CGST</span>
                      <span>{docSymbol}{fmtDoc(transaction.txn_cgst_amount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-600">SGST</span>
                      <span>{docSymbol}{fmtDoc(transaction.txn_sgst_amount)}</span>
                    </div>
                  </>
                )}
                {(Number(transaction.txn_cess_amount) || 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="font-sans text-slate-600">Cess</span>
                    <span>{docSymbol}{fmtDoc(transaction.txn_cess_amount)}</span>
                  </div>
                )}
              </>
            )}

            {(transaction.additional_charges || []).map((ch, idx) => (
              <div key={idx} className="flex justify-between">
                <span className="font-sans text-slate-600">{ch.name}</span>
                <span>{docSymbol}{fmtDoc(ch.totalAmount)}</span>
              </div>
            ))}

            {(Number(transaction.txn_discount_amount) || 0) > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span className="font-sans">Bill Discount</span>
                <span>-{docSymbol}{fmtDoc(transaction.txn_discount_amount)}</span>
              </div>
            )}

            {Math.abs(Number(transaction.txn_round_off_amount) || 0) > 0.001 && (
              <div className="flex justify-between text-slate-500">
                <span className="font-sans">Round Off</span>
                <span>{fmtDoc(transaction.txn_round_off_amount)}</span>
              </div>
            )}
          </div>

          <div
            className="px-2.5 py-2 flex justify-between items-center font-black text-[12.5px] border-t"
            style={{
              borderColor: borderCol,
              backgroundColor: isSolidTableHeader ? accent : isServiceConsultancy ? tintBg : tintBg,
              color: isSolidTableHeader ? (isMono ? '#000' : '#fff') : '#0f172a',
            }}
          >
            <span>GRAND TOTAL</span>
            <span className="font-mono">{docSymbol}{fmtDocGrandTotal}</span>
          </div>

          {useForeignDocCurrency && fxMeta.displayMode === 'dual_currency' && (
            <div
              className="px-2.5 py-1.5 border-t text-[9.5px] flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: borderCol, backgroundColor: isMono ? '#ffffff' : '#f8fafc' }}
            >
              <span className="font-semibold text-slate-600">
                Exchange Rate: 1 {fxMeta.code} = {fxMeta.baseSymbol}{fxMeta.rateToBase.toFixed(2)} {fxMeta.baseCode}
              </span>
              <span className="font-mono font-bold text-slate-900">
                Base Equivalent: {fxMeta.baseSymbol}{formatINR(grandTotal)}
              </span>
            </div>
          )}

          {config.showReceivedBalance && (
            <div className="px-2.5 py-1.5 border-t space-y-0.5 text-[10.5px] font-mono bg-white" style={{ borderColor: borderCol }}>
              <div className="flex justify-between">
                <span className="font-sans text-slate-600">{isSale ? 'Received' : 'Paid'}</span>
                <span className="font-semibold text-emerald-700">{docSymbol}{fmtDoc(paidAmount)}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span className="font-sans text-slate-800">Balance Due</span>
                <span style={{ color: balanceDue > 0 ? '#b91c1c' : '#047857' }}>
                  {docSymbol}{fmtDoc(balanceDue)}
                </span>
              </div>
            </div>
          )}

          {config.showYouSaved && totalMrpSavings > 0 && (
            <div
              className="px-2.5 py-1.5 border-t flex justify-between items-center font-bold text-[10.5px]"
              style={{
                borderColor: borderCol,
                backgroundColor: isMono ? '#ffffff' : '#ecfdf5',
                color: isMono ? '#000000' : '#065f46',
              }}
            >
              <span>You Saved (on MRP / Disc.)</span>
              <span className="font-mono">{docSymbol}{fmtDoc(totalMrpSavings)}</span>
            </div>
          )}
        </div>
      </div>

      {/* HSN / SAC STATUTORY TAX SUMMARY TABLE */}
      {config.showHsnSummary && hsnRows.length > 0 && (
        <div className="mb-3">
          <div className="text-[9.5px] font-bold uppercase text-slate-600 mb-1">
            HSN / SAC Tax Summary
          </div>
          <table className="w-full border-collapse text-[9.5px] font-mono" style={{ borderColor: borderCol }}>
            <thead>
              <tr className="border-y font-sans font-bold bg-slate-50" style={{ borderColor: borderCol }}>
                <th className="py-1 px-2 text-left border-x" style={{ borderColor: borderCol }}>HSN / SAC</th>
                <th className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>Taxable Value</th>
                {isInterState ? (
                  <th className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>IGST Amount</th>
                ) : (
                  <>
                    <th className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>CGST</th>
                    <th className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>SGST</th>
                  </>
                )}
                <th className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>Total Tax</th>
              </tr>
            </thead>
            <tbody>
              {hsnRows.map((row, idx) => (
                <tr key={idx} className="border-b" style={{ borderColor: borderCol }}>
                  <td className="py-1 px-2 border-x" style={{ borderColor: borderCol }}>
                    {row.hsn} <span className="text-slate-500">({row.taxRate}%)</span>
                  </td>
                  <td className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>
                    {docSymbol}{fmtDoc(row.taxableValue)}
                  </td>
                  {isInterState ? (
                    <td className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>
                      {docSymbol}{fmtDoc(row.igstAmount)}
                    </td>
                  ) : (
                    <>
                      <td className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>
                        {docSymbol}{fmtDoc(row.cgstAmount)}
                      </td>
                      <td className="py-1 px-2 text-right border-r" style={{ borderColor: borderCol }}>
                        {docSymbol}{fmtDoc(row.sgstAmount)}
                      </td>
                    </>
                  )}
                  <td className="py-1 px-2 text-right font-bold border-r" style={{ borderColor: borderCol }}>
                    {docSymbol}{fmtDoc(row.totalTaxAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* FOOTER: TERMS, DESCRIPTION & SIGNATURES */}
      <div className="grid grid-cols-12 gap-3 pt-2 border-t items-end" style={{ borderColor: borderCol }}>
        <div className="col-span-7 space-y-1.5 text-[9.5px] text-slate-600">
          {config.showDescription && (cleanNotesText || saleTxn?.txn_description) && (
            <div>
              <span className="font-bold text-slate-800">Notes / Description: </span>
              <span>{cleanNotesText || saleTxn?.txn_description}</span>
            </div>
          )}
          {config.showTerms && (transaction.txn_terms || config.defaultTerms) && (
            <div>
              <span className="font-bold text-slate-800 block">Terms & Conditions:</span>
              <p className="whitespace-pre-line">{transaction.txn_terms || config.defaultTerms}</p>
            </div>
          )}
          <div className="flex flex-wrap gap-4 pt-2 text-[9px] font-semibold text-slate-700">
            {config.showReceivedBy && <span>Received By: ________________</span>}
            {config.showDeliveredBy && <span>Delivered By: ________________</span>}
            {config.showCustomerSignature && <span>Customer Signature: ________________</span>}
          </div>
        </div>

        <div className="col-span-5 text-right flex flex-col items-end justify-end">
          {config.showSignature && (
            <div className="text-center min-w-[148px]">
              {config.signatureDataUrl ? (
                <img
                  src={config.signatureDataUrl}
                  alt="Authorised Signature"
                  className="max-h-14 max-w-[160px] object-contain mx-auto mb-1"
                />
              ) : (
                <div className="h-12" aria-hidden="true" />
              )}
              <div className="text-[9px] font-semibold text-slate-600 mb-0.5">
                For {company?.name || 'Business'}
              </div>
              <div className="border-t border-slate-500 pt-0.5 text-[9.5px] font-bold text-slate-900">
                {config.signatureLabel || 'Authorised Signatory'}
              </div>
            </div>
          )}
        </div>
      </div>

      {(config.showJurisdiction || config.showComputerGeneratedNote) && (
        <div className="mt-2 pt-1.5 border-t border-slate-200 flex justify-between text-[8.5px] text-slate-500">
          <span>{config.showJurisdiction ? config.jurisdictionText : ''}</span>
          <span>
            {config.showComputerGeneratedNote ? 'This is a computer-generated invoice.' : ''}
          </span>
        </div>
      )}
    </div>
  );
};
