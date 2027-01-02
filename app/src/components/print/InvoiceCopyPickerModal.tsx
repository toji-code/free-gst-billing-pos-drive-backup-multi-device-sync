import React, { useEffect, useState } from 'react';
import { Check, Copy, FileDown, Printer, X } from 'lucide-react';
import { InvoiceCopyType } from '../../types/print';
import { SalesTransaction } from '../../types/transaction';
import { dispatchExportPdf, dispatchPrint } from '../../services/print-dispatcher';

interface InvoiceCopyPickerModalProps {
  isOpen: boolean;
  transaction: SalesTransaction | null;
  onClose: () => void;
}

const COPY_OPTIONS: Array<{ key: InvoiceCopyType; label: string; subtitle: string }> = [
  { key: 'ORIGINAL', label: 'Original for Recipient', subtitle: 'Given to the buyer' },
  { key: 'DUPLICATE', label: 'Duplicate for Transporter', subtitle: 'Handed to driver / logistics' },
  { key: 'TRIPLICATE', label: 'Triplicate for Supplier', subtitle: 'Kept for shop / CA file' },
  { key: 'EXTRA', label: 'Extra Copy (OC)', subtitle: 'Optional internal / office copy' },
];

export const InvoiceCopyPickerModal: React.FC<InvoiceCopyPickerModalProps> = ({
  isOpen,
  transaction,
  onClose,
}) => {
  const [selected, setSelected] = useState<InvoiceCopyType[]>(['ORIGINAL']);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelected(['ORIGINAL']);
      setStatusMsg(null);
      setBusy(false);
    }
  }, [isOpen, transaction?.txn_id]);

  if (!isOpen || !transaction) return null;

  const toggleCopy = (key: InvoiceCopyType) => {
    setSelected((prev) => {
      if (prev.includes(key)) {
        return prev.filter((k) => k !== key);
      }
      const order: InvoiceCopyType[] = ['ORIGINAL', 'DUPLICATE', 'TRIPLICATE', 'EXTRA'];
      return order.filter((k) => k === key || prev.includes(k));
    });
  };

  const applyPreset = (copies: InvoiceCopyType[]) => {
    setSelected(copies);
    setStatusMsg(null);
  };

  const buildCopyFilename = (ref: string, copies: InvoiceCopyType[]): string => {
    const labelMap: Record<InvoiceCopyType, string> = {
      ORIGINAL: 'Orig',
      DUPLICATE: 'Dup',
      TRIPLICATE: 'Tri',
      EXTRA: 'Extra',
    };
    if (copies.length === 1) {
      const fullMap: Record<InvoiceCopyType, string> = {
        ORIGINAL: 'Original',
        DUPLICATE: 'Duplicate',
        TRIPLICATE: 'Triplicate',
        EXTRA: 'Extra',
      };
      return `INV_${ref}_${fullMap[copies[0]]}.pdf`;
    }
    return `INV_${ref}_${copies.map((c) => labelMap[c]).join('_')}.pdf`;
  };

  const handlePrint = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const fullTxn = (await window.api?.getSalesTransaction?.(transaction.txn_id)) || transaction;
      const res = await dispatchPrint({
        module: 'sale',
        kind: 'sale',
        data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: selected },
        title: `${fullTxn.txn_ref_number_char || 'Invoice'}-${selected.join('-')}`,
        forceMode: 'normal',
        selectedCopies: selected,
      });
      if (res.success) {
        onClose();
      } else {
        setStatusMsg({ type: 'err', text: res.error || 'Printer unavailable — check Settings → Print.' });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'Failed to print selected copies.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExportPdf = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const fullTxn = (await window.api?.getSalesTransaction?.(transaction.txn_id)) || transaction;
      const safeRef = String(fullTxn.txn_ref_number_char || fullTxn.txn_id).replace(/[^A-Za-z0-9_-]/g, '_');
      const res = await dispatchExportPdf({
        kind: 'sale',
        data: { kind: 'sale', transaction: fullTxn, forceMode: 'regular', selectedCopies: selected },
        filename: buildCopyFilename(safeRef, selected),
        selectedCopies: selected,
      });
      if (res.success) {
        setStatusMsg({ type: 'ok', text: `Saved PDF: ${res.filePath || 'Export complete'}` });
      } else if (res.error) {
        setStatusMsg({ type: 'err', text: res.error });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err?.message || 'PDF export failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Copy className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-foreground truncate">Print Invoice Copies</h3>
              <p className="text-[11px] text-muted-foreground truncate">
                {transaction.txn_ref_number_char} • Each page auto-ticks its own GST Rule-48 copy box
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quick Presets</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset(['ORIGINAL'])}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  selected.length === 1 && selected[0] === 'ORIGINAL'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-secondary/50 text-foreground border-border hover:bg-secondary'
                }`}
              >
                Original Only
              </button>
              <button
                type="button"
                onClick={() => applyPreset(['ORIGINAL', 'DUPLICATE'])}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  selected.length === 2 && selected.includes('ORIGINAL') && selected.includes('DUPLICATE')
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-secondary/50 text-foreground border-border hover:bg-secondary'
                }`}
              >
                Original + Duplicate
              </button>
              <button
                type="button"
                onClick={() => applyPreset(['ORIGINAL', 'DUPLICATE', 'TRIPLICATE'])}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  selected.length === 3 &&
                  selected.includes('ORIGINAL') &&
                  selected.includes('DUPLICATE') &&
                  selected.includes('TRIPLICATE')
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-secondary/50 text-foreground border-border hover:bg-secondary'
                }`}
              >
                All 3 GST Copies
              </button>
            </div>
          </div>

          <div className="space-y-2">
            {COPY_OPTIONS.map((opt) => {
              const checked = selected.includes(opt.key);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => toggleCopy(opt.key)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl border text-left transition-colors ${
                    checked
                      ? 'border-primary/60 bg-primary/8'
                      : 'border-border bg-background hover:bg-secondary/50'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                      checked ? 'bg-primary border-primary text-primary-foreground' : 'border-muted-foreground/40 bg-card'
                    }`}
                  >
                    {checked && <Check className="w-3 h-3 stroke-[3]" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-foreground">{opt.label}</div>
                    <div className="text-[11px] text-muted-foreground">{opt.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {statusMsg && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium border ${
                statusMsg.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {statusMsg.text}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-secondary/20">
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border bg-card hover:bg-secondary text-xs font-semibold text-foreground disabled:opacity-50 transition-colors"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Multi-Copy PDF
          </button>
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary hover:bg-primary/90 text-xs font-semibold text-primary-foreground disabled:opacity-50 transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Selected ({selected.length})
          </button>
        </div>
      </div>
    </div>
  );
};
