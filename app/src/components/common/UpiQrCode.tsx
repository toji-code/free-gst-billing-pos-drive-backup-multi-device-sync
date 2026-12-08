import React, { useEffect, useState } from 'react';
import { generateUpiUrl, generateQrDataUrl } from '../../utils/upi-qr';
import { QrCode, Check, Copy, Maximize2 } from 'lucide-react';
import { useQrLightboxStore } from '../../store/qr-lightbox.store';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

interface UpiQrCodeProps {
  upiId: string;
  payeeName: string;
  amount?: number;
  transactionNote?: string;
  size?: number;
  showDetails?: boolean;
}

export const UpiQrCode: React.FC<UpiQrCodeProps> = ({
  upiId,
  payeeName,
  amount,
  transactionNote,
  size = 180,
  showDetails = true,
}) => {
  useActiveCurrencySymbol();
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const upiUrl = generateUpiUrl({
    upiId,
    payeeName,
    amount,
    transactionNote,
  });

  useEffect(() => {
    if (!upiId) return;
    let isMounted = true;
    generateQrDataUrl(upiUrl, { width: size }).then((url) => {
      if (isMounted) setDataUrl(url);
    });
    return () => {
      isMounted = false;
    };
  }, [upiUrl, size, upiId]);

  if (!upiId) {
    return (
      <div className="flex flex-col items-center justify-center p-4 border border-dashed border-zinc-700 rounded-lg text-zinc-500 text-xs">
        <QrCode className="w-8 h-8 mb-1 opacity-40" />
        <span>No UPI ID configured</span>
      </div>
    );
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(upiId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col items-center bg-white p-3 rounded-xl border border-zinc-200 shadow-sm text-zinc-900">
      {dataUrl ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            useQrLightboxStore.getState().openQrLightbox({
              title: amount && amount > 0 ? `UPI Payment QR — ${getActiveCurrencySymbol()}${amount.toLocaleString(getBaseCurrencyMeta().locale)}` : `UPI Payment QR — ${payeeName}`,
              subtitle: `Scan with any UPI app to pay ${payeeName}`,
              value: upiUrl,
              src: dataUrl,
              captionText: upiId,
              shareMessage: `Pay ${payeeName}${amount && amount > 0 ? ` ${getActiveCurrencySymbol()}${amount.toLocaleString(getBaseCurrencyMeta().locale)}` : ''} via UPI: ${upiId}\n${upiUrl}`,
              fileName: `upi-qr-${payeeName}`,
            });
          }}
          title="Click to enlarge, share & download High-DPI QR"
          className="group relative rounded-lg hover:ring-2 hover:ring-primary/60 transition-all cursor-pointer"
        >
          <img
            src={dataUrl}
            alt={`UPI QR for ${payeeName}`}
            className="rounded-lg object-contain"
            style={{ width: size, height: size }}
          />
          <span className="absolute bottom-1 right-1 inline-flex items-center gap-0.5 rounded bg-slate-900/80 px-1.5 py-0.5 text-[9px] font-bold text-white opacity-85 group-hover:opacity-100">
            <Maximize2 className="w-2.5 h-2.5" />
          </span>
        </button>
      ) : (
        <div
          className="animate-pulse bg-zinc-100 rounded-lg flex items-center justify-center"
          style={{ width: size, height: size }}
        >
          <QrCode className="w-8 h-8 text-zinc-400" />
        </div>
      )}

      {showDetails && (
        <div className="mt-2 text-center w-full">
          <p className="text-xs font-semibold text-zinc-800 truncate">{payeeName}</p>
          <div className="flex items-center justify-center gap-1.5 mt-0.5">
            <span className="text-[11px] font-mono text-zinc-600 truncate max-w-[150px]">{upiId}</span>
            <button
              onClick={handleCopy}
              className="p-1 hover:bg-zinc-100 rounded text-zinc-500 hover:text-zinc-800 transition"
              title="Copy UPI ID"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
            </button>
          </div>
          {amount !== undefined && amount > 0 && (
            <p className="text-xs font-bold text-emerald-700 mt-1">{getActiveCurrencySymbol()}{amount.toLocaleString(getBaseCurrencyMeta().locale)}</p>
          )}
          <p className="text-[10px] text-zinc-400 mt-0.5">Scan to pay with any UPI App</p>
        </div>
      )}
    </div>
  );
};
