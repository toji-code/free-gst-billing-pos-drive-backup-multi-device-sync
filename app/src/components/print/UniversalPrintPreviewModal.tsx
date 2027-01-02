import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { PrintModuleKey, PrintPreviewTarget } from '../../types/print';
import { dispatchPrint } from '../../services/print-dispatcher';

interface UniversalPrintPreviewModalProps {
  target: PrintPreviewTarget | null;
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Zero-preview direct print dispatcher wrapper.
 * Preserves drop-in compatibility for all views while eliminating preview modals,
 * DOM scraping, and noisy "Sent to printer" banners.
 * Shows only a minimal circling spinner while spooling, or an error toast if printing fails.
 */
export const UniversalPrintPreviewModal: React.FC<UniversalPrintPreviewModalProps> = ({
  target,
  isOpen,
  onClose,
}) => {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const triggeredRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      triggeredRef.current = false;
      setBusy(false);
      setErrorMsg(null);
      return;
    }
    if (!target || triggeredRef.current) return;
    triggeredRef.current = true;

    const moduleKey: PrintModuleKey =
      target.kind === 'sale'
        ? Number((target.transaction as any)?.txn_sub_type) === 101
          ? 'pos'
          : 'sale'
        : target.kind === 'purchase'
          ? 'purchase'
          : target.kind === 'voucher'
            ? 'accounting'
            : 'reports';

    const title =
      target.kind === 'sale'
        ? target.transaction.txn_ref_number_char || 'Sale Invoice'
        : target.kind === 'eway_bill'
          ? `EWB-${target.transaction.txn_ref_number_char || 'Draft'}`
          : target.kind === 'purchase'
            ? target.transaction.txn_ref_number_char || 'Purchase Bill'
            : target.kind === 'voucher'
              ? target.voucher.payment?.txn_ref_number_char ||
                target.voucher.expense?.txn_ref_number_char ||
                'Voucher'
              : target.report.title;

    const forceMode =
      target.kind === 'eway_bill'
        ? 'normal'
        : (target.kind === 'sale' || target.kind === 'purchase') && target.forceMode
          ? target.forceMode === 'thermal'
            ? 'thermal'
            : 'normal'
          : undefined;

    const selectedCopies = target.kind === 'sale' ? target.selectedCopies : undefined;

    setBusy(true);
    setErrorMsg(null);

    void dispatchPrint({
      module: moduleKey,
      kind: target.kind,
      data: target,
      title,
      forceMode,
      selectedCopies,
    }).then((res) => {
      setBusy(false);
      if (res.success) {
        onClose();
      } else {
        setErrorMsg(res.error || 'Printer offline or not configured in Settings → Print.');
        window.setTimeout(() => onClose(), 3200);
      }
    });
  }, [isOpen, target, onClose]);

  if (!isOpen || (!busy && !errorMsg)) return null;

  return (
    <div className="fixed bottom-5 right-5 z-[9999] pointer-events-auto">
      {busy ? (
        <div className="h-10 w-10 rounded-full bg-card border border-border shadow-lg flex items-center justify-center" aria-label="Printing">
          <Loader2 className="w-5 h-5 text-primary animate-spin" />
        </div>
      ) : errorMsg ? (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/95 px-3.5 py-2.5 text-xs font-medium text-rose-100 shadow-xl max-w-sm">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}
    </div>
  );
};
