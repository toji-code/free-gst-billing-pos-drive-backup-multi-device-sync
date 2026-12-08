import React, { useEffect, useState } from 'react';
import { PrintConfig, ThermalThemeId } from '../../types/print';
import { SalesTransaction } from '../../types/transaction';
import { PurchaseTransaction } from '../../types/purchase';
import { CompanyMeta } from '../../types/company';
import { BankAccount } from '../../types/banking';
import { generateQrDataUrl, generateUpiUrl } from '../../utils/upi-qr';
import {
  computeMrpSavings,
  formatINR,
  PrintableLineItemLike,
  resolveEffectiveUpi,
} from '../../utils/print-calculations';
import { formatVoucherDateTimePrint } from '../../utils/date';
import {
  formatQty,
  getActiveCurrencySymbol,
  resolveTransactionCurrencyMeta,
  stripCurrencyTag,
} from '../../utils/currency';
import { useAppSettingsStore } from '../../store/settings.store';

interface ThermalReceiptTemplateProps {
  kind: 'sale' | 'purchase';
  transaction: SalesTransaction | PurchaseTransaction;
  config: PrintConfig;
  company?: CompanyMeta | null;
  bankAccounts?: BankAccount[];
  previousPartyBalance?: number;
  overrideWidth?: '2inch' | '3inch' | '4inch' | 'custom';
  overrideTheme?: ThermalThemeId;
}

export const ThermalReceiptTemplate: React.FC<ThermalReceiptTemplateProps> = ({
  kind,
  transaction,
  config,
  company,
  bankAccounts = [],
  previousPartyBalance,
  overrideWidth,
  overrideTheme,
}) => {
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
  const includeInvoiceTime = Boolean(config.showInvoiceTime) && appSettings.txn_header_add_time !== '0';
  const theme = overrideTheme || config.thermalTheme;
  const widthMode = overrideWidth || config.thermalPageSize;

  const isSale = kind === 'sale';
  const saleTxn = isSale ? (transaction as SalesTransaction) : null;
  const purchTxn = !isSale ? (transaction as PurchaseTransaction) : null;

  const partyName = isSale
    ? saleTxn?.customer_name || 'Walk-in Cash'
    : purchTxn?.supplier_name || 'Supplier';
  const partyPhone = isSale ? saleTxn?.customer_phone : purchTxn?.supplier_phone;
  const partyAddress = isSale ? saleTxn?.customer_address : purchTxn?.supplier_address;

  const lineItems = (transaction.line_items || []) as PrintableLineItemLike[];
  const paidAmount = Number(transaction.txn_cash_amount) || 0;
  const balanceDue = Number(transaction.txn_balance_amount) || 0;
  const grandTotal = Number(transaction.txn_total_amount) || 0;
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

  const { totalMrpSavings } = computeMrpSavings(lineItems, transaction.txn_discount_amount);
  const subTotalTaxable = lineItems.reduce(
    (s, i) => s + (Number(i.lineitem_taxable_amount) || 0),
    0
  );
  const totalQty = lineItems.reduce((s, i) => s + (Number(i.quantity) || 0), 0);

  const resolvedUpi = resolveEffectiveUpi(config, company, bankAccounts);
  const shouldShowQr =
    config.thermalShowUpiQr &&
    isSale &&
    resolvedUpi.upiId.length > 0 &&
    (!config.upiQrOnlyWhenBalanceDue || balanceDue > 0);

  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!shouldShowQr || !resolvedUpi.upiId) {
      setQrDataUrl('');
      return;
    }
    const upiUrl = generateUpiUrl({
      upiId: resolvedUpi.upiId,
      payeeName: resolvedUpi.payeeName,
      amount: balanceDue > 0 ? balanceDue : undefined,
      transactionNote: transaction.txn_ref_number_char || 'Receipt',
    });
    generateQrDataUrl(upiUrl, { width: 128, margin: 1 }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [shouldShowQr, resolvedUpi.upiId, resolvedUpi.payeeName, balanceDue, transaction.txn_ref_number_char]);

  const widthPx =
    widthMode === '2inch'
      ? '220px'
      : widthMode === '4inch'
        ? '375px'
        : '295px'; // 3inch (80mm roll)

  const fontSizeClass =
    config.thermalTextSize === 'small'
      ? 'text-[9.5px]'
      : config.thermalTextSize === 'large'
        ? 'text-[12px]'
        : 'text-[10.5px]';

  const headerBold = config.thermalBoldHeaders ? 'font-bold' : 'font-semibold';
  const isFramed = theme === 'theme4';
  const isDetailed = theme === 'theme2' || theme === 'theme4';
  const isCompact = theme === 'theme3';

  return (
    <div
      className={`bg-white text-black font-mono mx-auto leading-tight p-2.5 ${fontSizeClass} ${
        isFramed ? 'border border-black' : ''
      }`}
      style={{ width: widthPx, boxSizing: 'border-box' }}
    >
      {/* Header */}
      <div className="text-center space-y-0.5 pb-1.5 border-b border-dashed border-black">
        {config.thermalShowLogo && config.logoDataUrl && (
          <img
            src={config.logoDataUrl}
            alt="Logo"
            className="h-9 mx-auto object-contain mb-1"
          />
        )}
        <div className={`text-[13px] uppercase tracking-wide ${headerBold}`}>
          {company?.name || 'MY BUSINESS ENTERPRISE'}
        </div>
        {config.thermalShowAddress && company?.state && (
          <div className="text-[9.5px]">{company.state}</div>
        )}
        {config.thermalShowPhone && company?.phone && (
          <div className="text-[9.5px]">Ph: {company.phone}</div>
        )}
        {config.thermalShowGstin && company?.gstin && (
          <div className="text-[9.5px]">GSTIN: {company.gstin}</div>
        )}
        <div className={`text-[10.5px] uppercase pt-0.5 ${headerBold}`}>
          {isSale ? config.customTitles.pos || 'Tax Invoice' : config.customTitles.purchase || 'Purchase Bill'}
        </div>
      </div>

      {/* Party & Invoice Info */}
      <div className="py-1.5 border-b border-dashed border-black space-y-0.5 text-[9.5px]">
        <div className="flex justify-between gap-2">
          <span className={headerBold}>No: {transaction.txn_ref_number_char}</span>
          <span>
            {includeInvoiceTime ? 'Date & Time: ' : 'Date: '}
            {formatVoucherDateTimePrint(transaction.txn_date, transaction.txn_date_created, includeInvoiceTime)}
          </span>
        </div>
        <div>
          <span>{isSale ? 'Bill To:' : 'From:'} </span>
          <span className={headerBold}>{partyName}</span>
        </div>
        {partyPhone && <div>Ph: {partyPhone}</div>}
        {config.showPartyAddress && partyAddress && (
          <div className="truncate">{partyAddress}</div>
        )}
      </div>

      {/* Item Table */}
      <div className="py-1 border-b border-dashed border-black">
        <div
          className={`flex justify-between border-b border-dashed border-black pb-0.5 mb-1 text-[9.5px] ${headerBold}`}
        >
          <span className="flex-1">Item</span>
          <span className="w-10 text-right">Qty</span>
          {!isCompact && <span className="w-12 text-right">Rate</span>}
          <span className="w-14 text-right">Amt</span>
        </div>

        <div className="space-y-1">
          {lineItems.map((item, idx) => {
            const hsn = item.hsn_sac_code || item.lineitem_hsn_sac_code;
            const metaParts: string[] = [];
            if (config.thermalShowHsn && hsn) metaParts.push(`HSN:${hsn}`);
            if (config.thermalShowMrp && Number(item.mrp) > 0) metaParts.push(`MRP:${item.mrp}`);
            if (config.thermalShowBatch && item.batch_number) metaParts.push(`B:${item.batch_number}`);
            if (config.thermalShowTax && Number(item.tax_rate) > 0) metaParts.push(`GST:${item.tax_rate}%`);

            return (
              <div key={idx}>
                <div className="flex justify-between items-baseline">
                  <span className="flex-1 pr-1 font-semibold break-words">
                    {isDetailed ? `${idx + 1}. ` : ''}
                    {item.item_name}
                  </span>
                  <span className="w-10 text-right shrink-0">
                    {formatQty(item.quantity, { settings: appSettings })}
                    {item.unit_name ? ` ${item.unit_name.slice(0, 3)}` : ''}
                  </span>
                  {!isCompact && (
                    <span className="w-12 text-right shrink-0">
                      {toDocAmount(item.priceperunit).toFixed(useForeignDocCurrency ? fxMeta.decimals : 0)}
                    </span>
                  )}
                  <span className="w-14 text-right font-bold shrink-0">
                    {fmtDoc(item.total_amount)}
                  </span>
                </div>
                {isDetailed && metaParts.length > 0 && (
                  <div className="text-[8.5px] text-slate-700 pl-2">
                    {metaParts.join(' | ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Totals */}
      <div className="py-1.5 border-b border-dashed border-black space-y-0.5">
        <div className="flex justify-between text-[9.5px]">
          <span>Items: {lineItems.length} (Qty: {formatQty(totalQty, { settings: appSettings })})</span>
          <span>SubTotal: {docSymbol}{fmtDoc(subTotalTaxable)}</span>
        </div>
        {config.thermalShowTax && (Number(transaction.txn_tax_amount) || 0) > 0 && (
          <div className="flex justify-between text-[9.5px]">
            <span>GST Total</span>
            <span>{docSymbol}{fmtDoc(transaction.txn_tax_amount)}</span>
          </div>
        )}
        {config.thermalShowDiscount && (Number(transaction.txn_discount_amount) || 0) > 0 && (
          <div className="flex justify-between text-[9.5px]">
            <span>Discount</span>
            <span>-{docSymbol}{fmtDoc(transaction.txn_discount_amount)}</span>
          </div>
        )}

        <div className={`flex justify-between text-[12.5px] pt-1 border-t border-black ${headerBold}`}>
          <span>NET TOTAL</span>
          <span>{docSymbol}{fmtDocGrandTotal}</span>
        </div>

        {useForeignDocCurrency && fxMeta.displayMode === 'dual_currency' && (
          <div className="text-[8.5px] pt-1 mt-0.5 border-t border-dotted border-black flex justify-between">
            <span>Rate: 1 {fxMeta.code} = {fxMeta.baseSymbol}{fxMeta.rateToBase.toFixed(2)}</span>
            <span className={headerBold}>Base: {fxMeta.baseSymbol}{formatINR(grandTotal)}</span>
          </div>
        )}

        <div className="flex justify-between text-[9.5px]">
          <span>{isSale ? 'Received' : 'Paid'}</span>
          <span>{docSymbol}{fmtDoc(paidAmount)}</span>
        </div>
        {balanceDue > 0 && (
          <div className={`flex justify-between text-[10px] ${headerBold}`}>
            <span>Balance Due</span>
            <span>{docSymbol}{fmtDoc(balanceDue)}</span>
          </div>
        )}

        {config.thermalShowYouSaved && totalMrpSavings > 0 && (
          <div className={`text-center border border-dashed border-black py-0.5 mt-1 text-[10px] ${headerBold}`}>
            *** YOU SAVED {docSymbol}{fmtDoc(totalMrpSavings)} ON MRP ***
          </div>
        )}

        {config.thermalShowPrevBalance &&
          previousPartyBalance !== undefined &&
          previousPartyBalance !== 0 && (
            <div className="text-[9px] pt-0.5 border-t border-dotted border-black flex justify-between">
              <span>Prev Bal: {getActiveCurrencySymbol()}{formatINR(previousPartyBalance)}</span>
              <span>Net Bal: {getActiveCurrencySymbol()}{formatINR(previousPartyBalance + balanceDue)}</span>
            </div>
          )}
      </div>

      {/* Dynamic UPI QR */}
      {shouldShowQr && (
        <div className="py-2 text-center border-b border-dashed border-black">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="UPI QR"
              className="w-24 h-24 mx-auto object-contain"
            />
          ) : (
            <div className="w-24 h-24 mx-auto border border-dashed border-black flex items-center justify-center text-[9px]">
              QR
            </div>
          )}
          <div className={`text-[9px] mt-0.5 ${headerBold}`}>
            SCAN & PAY {balanceDue > 0 ? `${getActiveCurrencySymbol()}${formatINR(balanceDue)}` : 'VIA UPI'}
          </div>
          <div className="text-[8.5px] truncate">{resolvedUpi.upiId}</div>
        </div>
      )}

      {/* Authorized Signatory Block */}
      {config.showSignature && (
        <div className="py-2 text-center border-b border-dashed border-black">
          {config.signatureDataUrl ? (
            <img
              src={config.signatureDataUrl}
              alt="Authorised Signature"
              className="max-h-14 max-w-[160px] object-contain mx-auto mb-1 grayscale contrast-150"
            />
          ) : (
            <div className="h-12" aria-hidden="true" />
          )}
          <div className="text-[8.5px] font-semibold">
            For {company?.name || 'Business'} • {config.signatureLabel || 'Authorised Signatory'}
          </div>
        </div>
      )}

      {/* Description / Terms / Footer */}
      <div className="pt-1.5 text-center space-y-1 text-[9px]">
        {config.thermalShowDescription && cleanNotesText && (
          <p className="text-left">Note: {cleanNotesText}</p>
        )}
        {config.thermalShowTerms && (transaction.txn_terms || config.defaultTerms) && (
          <p className="text-[8.5px]">T&C: {transaction.txn_terms || config.defaultTerms}</p>
        )}
        <p className={`pt-1 ${headerBold}`}>
          {config.thermalFooterText || '*** THANK YOU VISIT AGAIN ***'}
        </p>
      </div>

      {Array.from({ length: Math.min(6, Math.max(0, config.thermalExtraLines || 0)) }).map((_, i) => (
        <div key={`feed-${i}`} className="h-2" />
      ))}
    </div>
  );
};
