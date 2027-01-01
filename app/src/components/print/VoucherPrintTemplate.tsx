import React from 'react';
import { PrintConfig, PrintableVoucherData } from '../../types/print';
import { CompanyMeta } from '../../types/company';
import { numberToWordsINR } from '../../utils/gst-calculator';
import { formatINR } from '../../utils/print-calculations';
import { formatVoucherDateTimePrint } from '../../utils/date';
import { getDocumentSemantics, resolvePrintDocumentType } from '../../utils/print-templates/print-document-semantics';
import { formatShopAddress } from '../../services/print-templates/helpers';

import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

interface VoucherPrintTemplateProps {
  voucher: PrintableVoucherData;
  config: PrintConfig;
  company?: CompanyMeta | null;
  previousPartyBalance?: number;
}

export const VoucherPrintTemplate: React.FC<VoucherPrintTemplateProps> = ({
  voucher,
  config,
  company,
  previousPartyBalance,
}) => {
  useActiveCurrencySymbol();
  const isMono = config.blackAndWhiteMode;
  const accent = isMono ? '#000000' : config.accentColor || '#1d4ed8';

  const payment = voucher.payment;
  const expense = voucher.expense;

  const isPaymentIn = voucher.kind === 'payment_in';
  const isPaymentOut = voucher.kind === 'payment_out';
  const semantics = getDocumentSemantics(
    resolvePrintDocumentType({ kind: voucher.kind })
  );

  const title = isPaymentIn
    ? config.customTitles.paymentIn || semantics.title
    : isPaymentOut
      ? config.customTitles.paymentOut || semantics.title
      : config.customTitles.expense || semantics.title;
  const fullCompanyAddress = formatShopAddress(
    (company as any)?.address,
    (company as any)?.pincode,
    company?.state
  );

  const refNo = payment?.txn_ref_number_char || expense?.txn_ref_number_char || '—';
  const txnDate = payment?.txn_date || expense?.txn_date || '';
  const txnCreatedAt = payment?.txn_date_created || expense?.txn_date_created || '';
  const partyOrPayee = payment?.party_name || expense?.vendor_name || expense?.category_name || 'Cash / General';
  const amount = payment?.total_amount ?? expense?.amount ?? 0;
  const mode = payment?.payment_mode || expense?.payment_mode || 'CASH';
  const accountName = payment?.bank_account_name || expense?.bank_account_name || 'Cash Drawer';
  const notes = payment?.notes || expense?.notes || '';
  const reference = payment?.reference_number || expense?.reference_number || '';

  return (
    <div className="bg-white text-slate-900 font-sans text-[11px] border border-slate-800 p-5 w-full box-border">
      {/* Header */}
      <div
        className="flex justify-between items-start pb-3 mb-4 border-b-2"
        style={{ borderColor: accent }}
      >
        <div className="flex items-start gap-3">
          {config.showLogo && config.logoDataUrl && (
            <img src={config.logoDataUrl} alt="Logo" className="max-h-12 max-w-[96px] object-contain" />
          )}
          <div className="py-1.5 flex flex-col gap-0.5">
            <h1 className="text-lg font-bold uppercase tracking-tight" style={{ color: accent }}>
              {company?.name || 'My Business Enterprise'}
            </h1>
            {config.showCompanyAddress && fullCompanyAddress && (
              <p className="text-[10px] text-slate-700">{fullCompanyAddress}</p>
            )}
            {config.showCompanyPhone && company?.phone && (
              <p className="text-[10px] text-slate-700">Ph: {company.phone}</p>
            )}
            {config.showCompanyEmail !== false && (company as any)?.email && (
              <p className="text-[10px] text-slate-700">Email: {(company as any).email}</p>
            )}
            {config.showCompanyGstin && company?.gstin && (
              <p className="text-[10px] font-semibold text-slate-800">GSTIN: {company.gstin}</p>
            )}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[13px] font-bold uppercase tracking-wider" style={{ color: accent }}>
            {title}
          </div>
          <div className="text-[10px] text-slate-600">{semantics.statutorySubtitle}</div>
          <div className="font-mono font-bold text-slate-900 mt-1">{semantics.billNumberLabel}: {refNo}</div>
          <div className="text-[10px] text-slate-600">
            {semantics.billDateLabel}: {formatVoucherDateTimePrint(txnDate, txnCreatedAt)}
          </div>
        </div>
      </div>

      {/* Main Details Box */}
      <div className="grid grid-cols-12 gap-4 border border-slate-300 p-3 rounded-sm mb-4 bg-slate-50/60">
        <div className="col-span-8 space-y-1.5">
          <div>
            <span className="text-[10px] uppercase font-bold text-slate-500 block">
              {semantics.primaryPartySectionLabel}
            </span>
            <span className="text-sm font-bold text-slate-950">{partyOrPayee}</span>
            {payment?.party_phone && (
              <span className="ml-2 text-[10px] font-mono text-slate-600">({payment.party_phone})</span>
            )}
          </div>

          {expense && (
            <div className="text-[10.5px]">
              <span className="text-slate-500">Expense Head: </span>
              <span className="font-semibold">{expense.category_name}</span>
              {expense.vendor_gstin && (
                <span className="ml-3 font-mono text-slate-600">GSTIN: {expense.vendor_gstin}</span>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[10.5px]">
            <div>
              <span className="text-slate-500">Payment Mode: </span>
              <span className="font-bold">{mode}</span>
            </div>
            <div>
              <span className="text-slate-500">Account: </span>
              <span className="font-semibold">{accountName}</span>
            </div>
            {reference && (
              <div>
                <span className="text-slate-500">Ref / UTR: </span>
                <span className="font-mono font-semibold">{reference}</span>
              </div>
            )}
            {payment?.cheque_number && (
              <div>
                <span className="text-slate-500">Cheque #: </span>
                <span className="font-mono font-semibold">
                  {payment.cheque_number} {payment.cheque_date ? `(${payment.cheque_date})` : ''}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="col-span-4 border-l border-slate-300 pl-3 flex flex-col justify-center items-end text-right">
          <span className="text-[9.5px] uppercase font-bold text-slate-500">Amount</span>
          <span className="text-xl font-black font-mono" style={{ color: accent }}>
            {getActiveCurrencySymbol()}{formatINR(amount)}
          </span>
          {expense && expense.tax_amount > 0 && (
            <span className="text-[9.5px] text-slate-500 font-mono">
              (Incl. GST {getActiveCurrencySymbol()}{formatINR(expense.tax_amount)} @ {expense.tax_rate}%)
            </span>
          )}
        </div>
      </div>

      {/* Amount in Words */}
      <div className="border border-slate-300 p-2.5 rounded-sm mb-3">
        <span className="text-[9.5px] font-bold uppercase text-slate-500 block">
          Amount In Words
        </span>
        <span className="font-semibold text-slate-900">{numberToWordsINR(amount)}</span>
      </div>

      {/* Linked Invoices Table (if any) */}
      {payment?.allocated_invoices && payment.allocated_invoices.length > 0 && (
        <div className="mb-3">
          <div className="text-[9.5px] font-bold uppercase text-slate-600 mb-1">
            Bill Settlement Allocation
          </div>
          <table className="w-full border-collapse border border-slate-300 text-[10px]">
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300">
                <th className="py-1 px-2 text-left border-r border-slate-300">#</th>
                <th className="py-1 px-2 text-left border-r border-slate-300">Invoice / Bill Ref</th>
                <th className="py-1 px-2 text-right">Adjusted Amount ({getActiveCurrencySymbol()})</th>
              </tr>
            </thead>
            <tbody>
              {payment.allocated_invoices.map((alloc, idx) => (
                <tr key={idx} className="border-b border-slate-200">
                  <td className="py-1 px-2 border-r border-slate-200 font-mono">{idx + 1}</td>
                  <td className="py-1 px-2 border-r border-slate-200 font-mono font-semibold">
                    {alloc.invoice_ref}
                  </td>
                  <td className="py-1 px-2 text-right font-mono font-bold">
                    {getActiveCurrencySymbol()}{formatINR(alloc.allocated_amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {previousPartyBalance !== undefined && (
        <div className="mb-3 p-2 border border-slate-300 rounded-sm bg-amber-50/60 flex justify-between text-[10px]">
          <span className="font-semibold text-slate-700">Current Party Ledger Balance:</span>
          <span className="font-mono font-bold text-slate-900">{getActiveCurrencySymbol()}{formatINR(previousPartyBalance)}</span>
        </div>
      )}

      {notes && (
        <div className="mb-4 text-[10px] text-slate-700">
          <span className="font-bold">Remarks / Narration: </span>
          <span>{notes}</span>
        </div>
      )}

      {/* Signatures */}
      <div className="grid grid-cols-2 gap-6 pt-8 mt-4 border-t border-slate-300 text-[10px] items-end">
        <div>
          <div className="h-12" aria-hidden="true" />
          <div className="border-t border-slate-500 pt-1 w-48 text-center font-semibold text-slate-700">
            {semantics.leftSignatureLabel}
          </div>
        </div>
        {config.showSignature && (
          <div className="flex flex-col items-end">
            <div className="w-52 text-center">
              {config.signatureDataUrl ? (
                <img
                  src={config.signatureDataUrl}
                  alt={semantics.rightSignatureLabel}
                  className="max-h-14 max-w-[160px] object-contain mx-auto mb-1"
                />
              ) : (
                <div className="h-12" aria-hidden="true" />
              )}
              <div className="text-[10px] font-semibold text-slate-600 mb-0.5">
                {semantics.secondaryPartySectionLabel}: {company?.name || 'Business'}
              </div>
              <div className="border-t border-slate-500 pt-1 text-center font-bold text-slate-900">
                {semantics.rightSignatureLabel}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
