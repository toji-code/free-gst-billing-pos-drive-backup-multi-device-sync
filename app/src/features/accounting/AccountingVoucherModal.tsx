import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  X,
  Scale,
  Sparkles,
  FileText,
} from 'lucide-react';
import {
  ACCOUNTING_VOUCHER_META,
  AccountingVoucherKind,
  ChartOfAccount,
  CreateJournalEntryInput,
  JournalEntry,
} from '../../types/ledger';
import { useLedgerStore } from '../../store/ledger.store';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { Button } from '../../components/ui/button';
import { toLocalYMD } from '../../utils/date';
import { ModernSelect } from '../../components/common/ModernSelect';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

interface VoucherLineDraft {
  side: 'Dr' | 'Cr';
  account_id: number;
  cost_center: string;
  party_bill_ref: string;
  narration: string;
  debit_amount: number;
  credit_amount: number;
}

interface AccountingVoucherModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialKind?: AccountingVoucherKind;
  editingVoucher?: JournalEntry | null;
  duplicateFrom?: JournalEntry | null;
  onSaved?: (entry: JournalEntry) => void;
}

const VOUCHER_KINDS: AccountingVoucherKind[] = ['JV', 'CNTR', 'RCPT', 'PYMT', 'DN', 'CN', 'S-JV', 'P-JV'];

export const AccountingVoucherModal: React.FC<AccountingVoucherModalProps> = ({
  isOpen,
  onClose,
  initialKind = 'JV',
  editingVoucher,
  duplicateFrom,
  onSaved,
}) => {
  useActiveCurrencySymbol();
  useEscapeKeyDismiss(isOpen, onClose);
  const { accounts, createJournalEntry, updateJournalEntry, loading } = useLedgerStore();

  const [voucherType, setVoucherType] = useState<AccountingVoucherKind>(initialKind);
  const [entryDate, setEntryDate] = useState(toLocalYMD(new Date()));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [partyName, setPartyName] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lines, setLines] = useState<VoucherLineDraft[]>([]);

  const cashBankAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          a.account_group === 'Cash-in-Hand' ||
          a.account_group === 'Bank Accounts' ||
          a.account_code === '1010' ||
          a.account_code === '1020'
      ),
    [accounts]
  );

  const allowedAccountsForType = (kind: AccountingVoucherKind): ChartOfAccount[] => {
    if (kind === 'CNTR') {
      return cashBankAccounts.length >= 2 ? cashBankAccounts : accounts;
    }
    if (kind === 'RCPT' || kind === 'PYMT') {
      // Cash/Bank first, followed by all remaining ledgers
      const cbIds = new Set(cashBankAccounts.map((c) => c.account_id));
      return [...cashBankAccounts, ...accounts.filter((a) => !cbIds.has(a.account_id))];
    }
    return accounts;
  };

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);

    const src = editingVoucher || duplicateFrom;
    if (src) {
      setVoucherType(src.voucher_type || initialKind);
      setEntryDate(editingVoucher ? src.entry_date : toLocalYMD(new Date()));
      setReferenceNumber(editingVoucher ? src.reference_number || '' : '');
      setPartyName(src.party_name || '');
      setNotes(src.notes || '');
      setLines(
        src.lines.map((l) => ({
          side: l.debit_amount > 0 ? 'Dr' : 'Cr',
          account_id: l.account_id,
          cost_center: l.cost_center || '',
          party_bill_ref: l.party_bill_ref || '',
          narration: l.narration || '',
          debit_amount: Number(l.debit_amount || 0),
          credit_amount: Number(l.credit_amount || 0),
        }))
      );
      return;
    }

    setVoucherType(initialKind);
    setEntryDate(toLocalYMD(new Date()));
    setReferenceNumber('');
    setPartyName('');
    setNotes('');

    const firstCash = cashBankAccounts[0]?.account_id || accounts[0]?.account_id || 1;
    const secondAcc =
      initialKind === 'CNTR'
        ? cashBankAccounts[1]?.account_id || firstCash
        : accounts.find((a) => a.account_id !== firstCash)?.account_id || firstCash;

    setLines([
      { side: 'Dr', account_id: firstCash, cost_center: '', party_bill_ref: '', narration: '', debit_amount: 0, credit_amount: 0 },
      { side: 'Cr', account_id: secondAcc, cost_center: '', party_bill_ref: '', narration: '', debit_amount: 0, credit_amount: 0 },
    ]);
    // Intentionally initialize only when opening modal or changing source entry so background reloads preserve user draft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialKind, editingVoucher, duplicateFrom]);

  const { totalDebit, totalCredit, diff, isBalanced } = useMemo(() => {
    const td = Math.round(lines.reduce((s, l) => s + (l.debit_amount || 0), 0) * 100) / 100;
    const tc = Math.round(lines.reduce((s, l) => s + (l.credit_amount || 0), 0) * 100) / 100;
    const df = Math.round((td - tc) * 100) / 100;
    return {
      totalDebit: td,
      totalCredit: tc,
      diff: df,
      isBalanced: td > 0 && Math.abs(df) < 0.01,
    };
  }, [lines]);

  const handleSideChange = (idx: number, nextSide: 'Dr' | 'Cr') => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const amt = l.side === 'Dr' ? l.debit_amount : l.credit_amount;
        return {
          ...l,
          side: nextSide,
          debit_amount: nextSide === 'Dr' ? amt : 0,
          credit_amount: nextSide === 'Cr' ? amt : 0,
        };
      })
    );
  };

  const handleAmountChange = (idx: number, side: 'Dr' | 'Cr', val: number) => {
    const safeVal = Math.max(0, Number(val) || 0);
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        return {
          ...l,
          side,
          debit_amount: side === 'Dr' ? safeVal : 0,
          credit_amount: side === 'Cr' ? safeVal : 0,
        };
      })
    );
  };

  // Smart Auto-Balance when adding a new line
  const handleAddLine = () => {
    const rem = Math.round((totalDebit - totalCredit) * 100) / 100;
    const defaultSide: 'Dr' | 'Cr' = rem >= 0 ? 'Cr' : 'Dr';
    const defaultAmt = Math.abs(rem);
    const pool = allowedAccountsForType(voucherType);
    const defaultAcc = pool[0]?.account_id || accounts[0]?.account_id || 1;
    setLines((prev) => [
      ...prev,
      {
        side: defaultSide,
        account_id: defaultAcc,
        cost_center: '',
        party_bill_ref: '',
        narration: '',
        debit_amount: defaultSide === 'Dr' ? defaultAmt : 0,
        credit_amount: defaultSide === 'Cr' ? defaultAmt : 0,
      },
    ]);
  };

  const handleAutoBalanceLastLine = () => {
    if (lines.length < 2) return;
    const lastIdx = lines.length - 1;
    const drWithoutLast = lines.slice(0, lastIdx).reduce((s, l) => s + (l.debit_amount || 0), 0);
    const crWithoutLast = lines.slice(0, lastIdx).reduce((s, l) => s + (l.credit_amount || 0), 0);
    const needed = Math.round((drWithoutLast - crWithoutLast) * 100) / 100;
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== lastIdx) return l;
        if (needed >= 0) {
          return { ...l, side: 'Cr', debit_amount: 0, credit_amount: needed };
        }
        return { ...l, side: 'Dr', debit_amount: Math.abs(needed), credit_amount: 0 };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!isBalanced) {
      setErrorMsg(`Total Debits must strictly equal Total Credits and be greater than ${getActiveCurrencySymbol()}0.00.`);
      return;
    }

    const activeLines = lines.filter((l) => (l.debit_amount || 0) > 0 || (l.credit_amount || 0) > 0);
    if (activeLines.length < 2) {
      setErrorMsg('Please enter amounts for at least two Dr/Cr ledger lines.');
      return;
    }

    const payload: CreateJournalEntryInput = {
      voucher_type: voucherType,
      entry_date: entryDate,
      reference_number: referenceNumber.trim(),
      party_name: partyName.trim(),
      notes: notes.trim(),
      lines: activeLines.map((l) => ({
        account_id: Number(l.account_id),
        debit_amount: Number(l.debit_amount || 0),
        credit_amount: Number(l.credit_amount || 0),
        narration: l.narration.trim(),
        cost_center: l.cost_center.trim(),
        party_bill_ref: l.party_bill_ref.trim(),
      })),
    };

    const result = editingVoucher
      ? await updateJournalEntry(editingVoucher.entry_id, payload)
      : await createJournalEntry(payload);

    if (result) {
      onSaved?.(result);
      onClose();
    } else {
      setErrorMsg(useLedgerStore.getState().error || 'Failed to save accounting voucher.');
    }
  };

  if (!isOpen) return null;

  const meta = ACCOUNTING_VOUCHER_META[voucherType];
  const accountOptions = allowedAccountsForType(voucherType);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-card border border-border rounded-2xl w-full max-w-5xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-6 py-4 border-b border-border bg-card/70 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-foreground flex items-center gap-2">
              <Scale className="w-5 h-5 text-primary" />
              {editingVoucher ? `Edit Voucher (${editingVoucher.entry_number})` : 'New Accounting Voucher'}
            </h2>
            <p className="text-[11px] text-muted-foreground mt-0.5">{meta.helper}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* All 8 Voucher Type Selector Pills */}
        <div className="px-6 py-2.5 border-b border-border bg-secondary/25 flex flex-wrap items-center gap-1.5">
          {VOUCHER_KINDS.map((k) => {
            const m = ACCOUNTING_VOUCHER_META[k];
            const active = voucherType === k;
            return (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setVoucherType(k);
                  if (k === 'CNTR' && cashBankAccounts.length > 0) {
                    const validIds = new Set(cashBankAccounts.map((c) => c.account_id));
                    setLines((prev) =>
                      prev.map((l, idx) =>
                        validIds.has(l.account_id)
                          ? l
                          : {
                              ...l,
                              account_id:
                                (idx === 0 ? cashBankAccounts[0]?.account_id : cashBankAccounts[1]?.account_id) ||
                                cashBankAccounts[0].account_id,
                            }
                      )
                    );
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-secondary'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Voucher Header Fields */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Voucher Date *</label>
                <CalendarDatePicker value={entryDate} onChange={setEntryDate} variant="form" />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">
                  Reference / Cheque / UTR #
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="Optional Ref / UTR / Chq"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border font-mono text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Party / Counterparty Tag</label>
                <input
                  type="text"
                  value={partyName}
                  onChange={(e) => setPartyName(e.target.value)}
                  placeholder="Optional Party / Vendor"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                />
              </div>
              <div>
                <label className="font-semibold text-muted-foreground block mb-1">Overall Voucher Narration</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Reason / accounting remarks"
                  className="w-full px-3 py-2 rounded-lg bg-secondary border border-border text-foreground"
                />
              </div>
            </div>

            {/* Interactive Double-Entry Grid */}
            <div className="border border-border rounded-xl overflow-hidden bg-card">
              <div className="px-4 py-2.5 bg-secondary/50 border-b border-border flex items-center justify-between">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-primary" />
                  Ledger Distribution Lines (Dr / Cr)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAutoBalanceLastLine}
                    className="h-7 text-[11px] gap-1"
                    title="Fill remaining difference into the last row"
                  >
                    <Sparkles className="w-3 h-3 text-primary" />
                    Auto-Balance Last Line
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddLine}
                    className="h-7 text-[11px] gap-1"
                  >
                    <Plus className="w-3 h-3" /> Add Line
                  </Button>
                </div>
              </div>

              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-secondary/30 text-[10px] uppercase font-bold text-muted-foreground border-b border-border">
                  <tr>
                    <th className="py-2.5 px-3 w-20">Dr / Cr</th>
                    <th className="py-2.5 px-3">Account Ledger</th>
                    <th className="py-2.5 px-3 w-36">Cost Center / Bill Ref</th>
                    <th className="py-2.5 px-3 w-48">Line Narration</th>
                    <th className="py-2.5 px-3 w-32 text-right">Debit ({getActiveCurrencySymbol()})</th>
                    <th className="py-2.5 px-3 w-32 text-right">Credit ({getActiveCurrencySymbol()})</th>
                    <th className="py-2.5 px-2 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {lines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-secondary/20">
                      <td className="py-2 px-3">
                        <ModernSelect
                          value={line.side}
                          onChange={(e) => handleSideChange(idx, e.target.value as 'Dr' | 'Cr')}
                          className={`w-full px-2 py-1.5 rounded-lg border font-bold text-xs ${
                            line.side === 'Dr'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                              : 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          <option value="Dr">Dr</option>
                          <option value="Cr">Cr</option>
                        </ModernSelect>
                      </td>
                      <td className="py-2 px-3">
                        <ModernSelect
                          value={line.account_id}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, account_id: Number(e.target.value) } : l))
                            )
                          }
                          className="bgs-input-curved w-full px-2.5 py-1.5 rounded-[7px] bg-secondary border border-border text-foreground outline-none"
                        >
                          {accountOptions.map((a) => (
                            <option key={a.account_id} value={a.account_id}>
                              [{a.account_code}] {a.account_name} (Bal: {getActiveCurrencySymbol()}{Math.abs(a.current_balance).toLocaleString(getBaseCurrencyMeta().locale)})
                            </option>
                          ))}
                        </ModernSelect>
                      </td>
                      <td className="py-2 px-3 space-y-1">
                        <input
                          type="text"
                          value={line.cost_center}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, cost_center: e.target.value } : l))
                            )
                          }
                          placeholder="Dept / Branch"
                          className="bgs-input-curved w-full px-2.5 py-1 rounded-[7px] bg-secondary border border-border text-foreground text-[11px] outline-none"
                        />
                        <input
                          type="text"
                          value={line.party_bill_ref}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, party_bill_ref: e.target.value } : l))
                            )
                          }
                          placeholder="Bill Ref #"
                          className="bgs-input-curved w-full px-2.5 py-1 rounded-[7px] bg-secondary border border-border text-foreground font-mono text-[10.5px] outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={line.narration}
                          onChange={(e) =>
                            setLines((prev) =>
                              prev.map((l, i) => (i === idx ? { ...l, narration: e.target.value } : l))
                            )
                          }
                          placeholder="Line detail"
                          className="bgs-input-curved w-full px-2.5 py-1.5 rounded-[7px] bg-secondary border border-border text-foreground outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={line.side !== 'Dr'}
                          value={line.side === 'Dr' ? line.debit_amount || '' : ''}
                          onChange={(e) => handleAmountChange(idx, 'Dr', parseFloat(e.target.value) || 0)}
                          placeholder="0.00"
                          className="bgs-input-curved w-full px-2.5 py-1.5 rounded-[7px] bg-secondary border border-border font-mono text-right disabled:opacity-40 text-foreground outline-none"
                        />
                      </td>
                      <td className="py-2 px-3">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={line.side !== 'Cr'}
                          value={line.side === 'Cr' ? line.credit_amount || '' : ''}
                          onChange={(e) => handleAmountChange(idx, 'Cr', parseFloat(e.target.value) || 0)}
                          placeholder="0.00"
                          className="bgs-input-curved w-full px-2.5 py-1.5 rounded-[7px] bg-secondary border border-border font-mono text-right disabled:opacity-40 text-foreground outline-none"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          disabled={lines.length <= 2}
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1 text-muted-foreground hover:text-rose-500 disabled:opacity-30"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Strict Double-Entry Totals Footer */}
          <div className="px-6 py-4 border-t border-border bg-secondary/30 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5 text-xs font-mono">
              <div>
                <span className="text-muted-foreground font-sans mr-1.5">Total Debit:</span>
                <span className="font-bold text-foreground">
                  {getActiveCurrencySymbol()}{totalDebit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground font-sans mr-1.5">Total Credit:</span>
                <span className="font-bold text-foreground">
                  {getActiveCurrencySymbol()}{totalCredit.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {isBalanced ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-sans font-bold text-[11px]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {getActiveCurrencySymbol()}0.00 Balanced
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-500 border border-rose-500/20 font-sans font-bold text-[11px]">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Out of Balance: {getActiveCurrencySymbol()}{Math.abs(diff).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={!isBalanced || loading} className="gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {editingVoucher ? 'Update Voucher' : `Post ${meta.code} Voucher`}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
