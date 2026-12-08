import React, { useEffect, useState, useMemo, useRef } from 'react';
import { ArrowDownLeft, ArrowUpRight, Link2, Receipt, RefreshCw, X } from 'lucide-react';
import { useUIStore } from '../../store/ui.store';
import { restoreOverlaySnapshot, useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';
import { useDashboardStore } from '../../store/dashboard.store';
import { usePartyStore } from '../../store/party.store';
import { useBankingStore } from '../../store/banking.store';
import { usePaymentStore } from '../../store/payment.store';
import { useSalesStore } from '../../store/sales.store';
import { usePurchaseStore } from '../../store/purchase.store';
import { SalesTransaction, TXN_TYPE_PAYMENT_IN, TXN_TYPE_PAYMENT_OUT } from '../../types/transaction';
import { PurchaseTransaction } from '../../types/purchase';
import { ExpenseCategory, ExpenseTransaction, PaymentTransaction } from '../../types/payment';
import { SaleInvoiceFormView } from '../../features/sales/SaleInvoiceFormView';
import { PurchaseFormView } from '../../features/purchases/PurchaseFormView';
import { CalendarDatePicker } from './CalendarDatePicker';
import { Button } from '../ui/button';
import { toLocalYMD } from '../../utils/date';
import { ModernSelect } from './ModernSelect';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

const SALE_TYPES = new Set([1, 21, 24, 27, 30, 83, 101]);
const PURCHASE_TYPES = new Set([2, 23, 28]);

export const GlobalTransactionEditorModal: React.FC = () => {
  useActiveCurrencySymbol();
  const { globalEditorTarget, closeEditableTransaction } = useUIStore();
  const { loadMetrics } = useDashboardStore();
  const { parties, loadParties } = usePartyStore();
  const { accounts, loadAccounts } = useBankingStore();
  const { updatePayment, updateExpense, unpaidInvoices, loadUnpaidInvoices } = usePaymentStore();

  const [loading, setLoading] = useState(false);
  const [saleTxn, setSaleTxn] = useState<SalesTransaction | null>(null);
  const [purchaseTxn, setPurchaseTxn] = useState<PurchaseTransaction | null>(null);
  const [paymentTxn, setPaymentTxn] = useState<PaymentTransaction | null>(null);
  const [expenseTxn, setExpenseTxn] = useState<ExpenseTransaction | null>(null);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  // Payment edit state
  const [payForm, setPayForm] = useState({
    party_id: 0,
    payment_date: toLocalYMD(new Date()),
    total_amount: 0,
    payment_mode: 'CASH' as 'CASH' | 'BANK' | 'CHEQUE' | 'UPI',
    bank_account_id: 1,
    cheque_number: '',
    cheque_date: toLocalYMD(new Date()),
    cheque_bank_name: '',
    notes: '',
    auto_allocate_fifo: false,
  });
  const [showBillLinking, setShowBillLinking] = useState(false);
  const [billScope, setBillScope] = useState<'SALE' | 'PURCHASE' | 'ALL'>('ALL');
  const [manualAllocations, setManualAllocations] = useState<Record<number, number>>({});
  const lastSavedTxnIdRef = useRef<number | null>(null);

  // Expense edit state
  const [expForm, setExpForm] = useState({
    expense_date: toLocalYMD(new Date()),
    category_id: 1,
    amount: '',
    payment_mode: 'CASH' as 'CASH' | 'BANK',
    bank_account_id: 1,
    notes: '',
  });

  const allParties = useMemo(() => {
    return [...parties].sort((a, b) => (a.full_name || '').localeCompare(b.full_name || ''));
  }, [parties]);

  const handleCloseWithRestore = (overrideId?: number | null) => {
    const targetId = overrideId ?? lastSavedTxnIdRef.current ?? globalEditorTarget?.txnId;
    lastSavedTxnIdRef.current = null;
    const ui = useUIStore.getState();
    const top = ui.routeHistory[ui.routeHistory.length - 1];
    closeEditableTransaction();
    if (top && top.route === ui.currentRoute) {
      restoreOverlaySnapshot(
        {
          route: ui.currentRoute,
          scrollTop: top.scrollTop,
          innerScrolls: top.innerScrolls,
          subTab: top.subTab,
          filters: top.filters,
          lastInteractedId: targetId ?? top.lastInteractedId,
        },
        targetId ?? top.lastInteractedId
      );
    }
  };

  useEffect(() => {
    if (!paymentTxn && !expenseTxn) return;
    const onDoubleEsc = () => handleCloseWithRestore();
    window.addEventListener('bgs:double-esc-exit', onDoubleEsc);
    return () => window.removeEventListener('bgs:double-esc-exit', onDoubleEsc);
  }, [paymentTxn, expenseTxn, globalEditorTarget]);

  useEscapeKeyDismiss(
    Boolean(globalEditorTarget && !loading && !saleTxn && !purchaseTxn),
    () => handleCloseWithRestore()
  );

  useEffect(() => {
    if (!globalEditorTarget || !window.api) {
      setSaleTxn(null);
      setPurchaseTxn(null);
      setPaymentTxn(null);
      setExpenseTxn(null);
      setFormErr(null);
      return;
    }

    const { txnId, txnType } = globalEditorTarget;
    setLoading(true);
    setSaleTxn(null);
    setPurchaseTxn(null);
    setPaymentTxn(null);
    setExpenseTxn(null);
    setFormErr(null);

    if (SALE_TYPES.has(txnType)) {
      window.api
        .getSalesTransaction(txnId)
        .then((res) => setSaleTxn(res))
        .finally(() => setLoading(false));
    } else if (PURCHASE_TYPES.has(txnType)) {
      window.api
        .getPurchaseTransaction(txnId)
        .then((res) => setPurchaseTxn(res))
        .finally(() => setLoading(false));
    } else if (txnType === TXN_TYPE_PAYMENT_IN || txnType === TXN_TYPE_PAYMENT_OUT) {
      Promise.all([loadParties(), loadAccounts(), window.api.listPayments({ txn_type: txnType })])
        .then(([, , listRes]) => {
          const found = listRes.payments?.find((p) => p.txn_id === txnId) || null;
          setPaymentTxn(found);
          if (found) {
            setPayForm({
              party_id: found.party_id || 0,
              payment_date: (found.txn_date || '').slice(0, 10) || toLocalYMD(new Date()),
              total_amount: found.total_amount || 0,
              payment_mode: (found.payment_mode as any) || 'CASH',
              bank_account_id: found.bank_account_id || 1,
              cheque_number: found.cheque_number || '',
              cheque_date: found.cheque_date || toLocalYMD(new Date()),
              cheque_bank_name: '',
              notes: found.notes || '',
              auto_allocate_fifo: false,
            });
            const preAlloc: Record<number, number> = {};
            (found.allocated_invoices || []).forEach((a) => {
              preAlloc[a.invoice_txn_id] = a.allocated_amount;
            });
            setManualAllocations(preAlloc);
            setShowBillLinking((found.allocated_invoices || []).length > 0);
            const scope = found.txn_type === TXN_TYPE_PAYMENT_IN ? 'SALE' : 'PURCHASE';
            setBillScope(scope);
            if (found.party_id) {
              loadUnpaidInvoices(found.party_id, scope);
            }
          }
        })
        .finally(() => setLoading(false));
    } else if (txnType === 7) {
      Promise.all([loadAccounts(), window.api.listExpenses(), window.api.listExpenseCategories()])
        .then(([, expRes, catRes]) => {
          if (catRes.success && catRes.categories) setCategories(catRes.categories);
          const found = expRes.expenses?.find((e) => e.txn_id === txnId) || null;
          setExpenseTxn(found);
          if (found) {
            setExpForm({
              expense_date: (found.txn_date || '').slice(0, 10) || toLocalYMD(new Date()),
              category_id: found.category_id || 1,
              amount: String(found.amount || 0),
              payment_mode: (found.payment_mode as 'CASH' | 'BANK') || 'CASH',
              bank_account_id: found.bank_account_id || 1,
              notes: found.notes || '',
            });
          }
        })
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [globalEditorTarget, loadParties, loadAccounts, loadUnpaidInvoices]);

  if (!globalEditorTarget) return null;

  const notifySaved = () => {
    loadMetrics();
    useSalesStore.getState().loadTransactions();
    usePurchaseStore.getState().loadTransactions();
    window.dispatchEvent(new CustomEvent('bgs:data-changed'));
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-[90] bg-black/50 backdrop-blur-xs flex items-center justify-center">
        <div className="bg-card border border-border rounded-2xl px-6 py-5 shadow-2xl flex items-center gap-3 text-xs font-semibold text-foreground">
          <RefreshCw className="w-4 h-4 animate-spin text-primary" />
          <span>Opening editable transaction...</span>
        </div>
      </div>
    );
  }

  if (saleTxn) {
    return (
      <SaleInvoiceFormView
        editingTransaction={saleTxn}
        initialDocType={saleTxn.txn_type}
        onClose={() => handleCloseWithRestore()}
        onSuccess={(saved) => {
          lastSavedTxnIdRef.current = saved?.txn_id ?? saleTxn.txn_id;
          notifySaved();
        }}
      />
    );
  }

  if (purchaseTxn) {
    return (
      <PurchaseFormView
        editingTransaction={purchaseTxn}
        initialDocType={purchaseTxn.txn_type}
        onClose={() => handleCloseWithRestore()}
        onSuccess={(saved) => {
          lastSavedTxnIdRef.current = saved?.txn_id ?? purchaseTxn.txn_id;
          notifySaved();
        }}
      />
    );
  }

  if (paymentTxn) {
    const isPayIn = paymentTxn.txn_type === TXN_TYPE_PAYMENT_IN;
    const handleSavePayment = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!payForm.party_id || payForm.total_amount <= 0) {
        setFormErr('Please select a party and enter an amount greater than 0.');
        return;
      }
      setIsSaving(true);
      setFormErr(null);
      const allocations = payForm.auto_allocate_fifo
        ? []
        : Object.entries(manualAllocations)
            .filter(([, amt]) => Number(amt) > 0)
            .map(([invId, amt]) => ({ invoice_txn_id: Number(invId), allocated_amount: Number(amt) }));
      const ok = await updatePayment(paymentTxn.txn_id, {
        txn_type: isPayIn ? TXN_TYPE_PAYMENT_IN : TXN_TYPE_PAYMENT_OUT,
        party_id: payForm.party_id,
        total_amount: Number(payForm.total_amount),
        payment_date: payForm.payment_date,
        payment_mode: payForm.payment_mode,
        bank_account_id: payForm.payment_mode === 'CASH' ? 1 : payForm.bank_account_id || 1,
        cheque_number: payForm.payment_mode === 'CHEQUE' ? payForm.cheque_number : '',
        cheque_date: payForm.payment_mode === 'CHEQUE' ? payForm.cheque_date : '',
        cheque_bank_name: payForm.cheque_bank_name,
        reference_number: '',
        notes: payForm.notes,
        auto_allocate_fifo: payForm.auto_allocate_fifo,
        allocations,
      });
      setIsSaving(false);
      if (ok) {
        notifySaved();
        handleCloseWithRestore(paymentTxn.txn_id);
      } else {
        setFormErr(usePaymentStore.getState().error || 'Failed to update payment voucher.');
      }
    };

    return (
      <div
        onClick={() => handleCloseWithRestore()}
        className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-card border border-border rounded-2xl shadow-2xl max-w-lg w-full p-6 text-foreground max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-center justify-between pb-3 border-b border-border mb-4">
            <h3 className="font-bold text-base flex items-center gap-2">
              {isPayIn ? <ArrowDownLeft className="w-5 h-5 text-emerald-600" /> : <ArrowUpRight className="w-5 h-5 text-rose-600" />}
              <span>Edit {isPayIn ? 'Payment-In' : 'Payment-Out'} ({paymentTxn.txn_ref_number_char})</span>
            </h3>
            <button onClick={() => handleCloseWithRestore()} className="text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSavePayment} className="space-y-4 text-xs">
            {formErr && <div className="p-2.5 rounded-lg bg-rose-500/10 text-rose-600">{formErr}</div>}

            <div>
              <label className="block font-semibold mb-1">Party (All Parties) *</label>
              <ModernSelect
                value={payForm.party_id}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setPayForm((p) => ({ ...p, party_id: id }));
                  setManualAllocations({});
                  if (id > 0) loadUnpaidInvoices(id, billScope);
                }}
                required
                className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground"
              >
                <option value={0}>-- Select Party --</option>
                {allParties.map((p) => (
                  <option key={p.name_id} value={p.name_id}>
                    {p.full_name}
                  </option>
                ))}
              </ModernSelect>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Date *</label>
                <CalendarDatePicker
                  value={payForm.payment_date}
                  onChange={(d) => setPayForm((p) => ({ ...p, payment_date: d }))}
                  variant="form"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Mode *</label>
                <ModernSelect
                  value={payForm.payment_mode}
                  onChange={(e) => setPayForm((p) => ({ ...p, payment_mode: e.target.value as any }))}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground"
                >
                  <option value="CASH">Cash in Hand</option>
                  <option value="BANK">Bank Transfer / IMPS / NEFT</option>
                  <option value="UPI">UPI QR / Virtual Payment</option>
                  <option value="CHEQUE">Cheque</option>
                </ModernSelect>
              </div>
            </div>

            {payForm.payment_mode !== 'CASH' && (
              <div>
                <label className="block font-semibold mb-1">Bank Account *</label>
                <ModernSelect
                  value={payForm.bank_account_id}
                  onChange={(e) => setPayForm((p) => ({ ...p, bank_account_id: Number(e.target.value) }))}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2 text-foreground"
                >
                  {accounts.map((a) => (
                    <option key={a.account_id} value={a.account_id}>
                      {a.account_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-7">
                <label className="block font-semibold mb-1">Amount ({getActiveCurrencySymbol()}) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payForm.total_amount || ''}
                  onChange={(e) => setPayForm((p) => ({ ...p, total_amount: parseFloat(e.target.value) || 0 }))}
                  required
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2.5 text-base font-bold font-mono text-emerald-600"
                />
              </div>
              <div className="sm:col-span-5">
                <button
                  type="button"
                  onClick={() => {
                    setShowBillLinking((v) => !v);
                    setPayForm((p) => ({ ...p, auto_allocate_fifo: false }));
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-md transition-all"
                >
                  <Link2 className="w-4 h-4" />
                  <span>Link Payment</span>
                </button>
              </div>
            </div>

            {showBillLinking && payForm.party_id > 0 && (
              <div className="p-3 bg-secondary/20 border border-border rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Open Bills ({unpaidInvoices.length})</span>
                  <div className="inline-flex bg-background border border-border rounded-lg p-0.5 text-[10px]">
                    {(['SALE', 'PURCHASE', 'ALL'] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => {
                          setBillScope(sc);
                          loadUnpaidInvoices(payForm.party_id, sc);
                        }}
                        className={`px-2 py-0.5 rounded font-medium ${
                          billScope === sc ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                        }`}
                      >
                        {sc === 'SALE' ? 'Sales' : sc === 'PURCHASE' ? 'Purchases' : 'All'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="max-h-36 overflow-y-auto space-y-1.5">
                  {unpaidInvoices.map((inv) => {
                    const checked = (manualAllocations[inv.txn_id] || 0) > 0;
                    return (
                      <div key={inv.txn_id} className="flex items-center justify-between p-2 rounded border border-border bg-background">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = {
                                ...manualAllocations,
                                [inv.txn_id]: e.target.checked ? inv.txn_balance_amount : 0,
                              };
                              setManualAllocations(next);
                              const sum = Object.values(next).reduce((a, b) => a + (Number(b) || 0), 0);
                              if (sum > 0) setPayForm((p) => ({ ...p, total_amount: sum }));
                            }}
                          />
                          <span className="font-mono font-bold">{inv.txn_ref_number_char}</span>
                          <span className="text-[10px] text-muted-foreground">Due: {getActiveCurrencySymbol()}{inv.txn_balance_amount.toFixed(2)}</span>
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={manualAllocations[inv.txn_id] || ''}
                          onChange={(e) => {
                            const next = { ...manualAllocations, [inv.txn_id]: parseFloat(e.target.value) || 0 };
                            setManualAllocations(next);
                          }}
                          className="w-24 bg-secondary/40 border border-border rounded px-2 py-0.5 text-right font-mono"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block font-semibold mb-1">Notes</label>
              <input
                type="text"
                value={payForm.notes}
                onChange={(e) => setPayForm((p) => ({ ...p, notes: e.target.value }))}
                className="w-full bg-secondary/40 border border-border rounded-lg p-2"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <Button type="button" variant="outline" onClick={() => handleCloseWithRestore()}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving} className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
                {isSaving ? 'Updating...' : 'Update Payment'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (expenseTxn) {
    const handleSaveExpense = async (e: React.FormEvent) => {
      e.preventDefault();
      const amt = parseFloat(expForm.amount);
      if (!amt || amt <= 0) {
        setFormErr('Please enter a valid expense amount.');
        return;
      }
      setIsSaving(true);
      setFormErr(null);
      const ok = await updateExpense(expenseTxn.txn_id, {
        category_id: expForm.category_id,
        expense_date: expForm.expense_date,
        amount: amt,
        payment_mode: expForm.payment_mode,
        bank_account_id: expForm.payment_mode === 'BANK' ? expForm.bank_account_id : 1,
        tax_rate: expenseTxn.tax_rate || 0,
        is_tax_inclusive: Boolean((expenseTxn as any).is_tax_inclusive),
        vendor_name: expenseTxn.vendor_name || '',
        vendor_gstin: expenseTxn.vendor_gstin || '',
        reference_number: expenseTxn.reference_number || '',
        notes: expForm.notes,
      });
      setIsSaving(false);
      if (ok) {
        notifySaved();
        handleCloseWithRestore(expenseTxn.txn_id);
      } else {
        setFormErr(usePaymentStore.getState().error || 'Failed to update expense.');
      }
    };

    return (
      <div
        onClick={() => handleCloseWithRestore()}
        className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-card border border-border rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden text-foreground"
        >
          <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-secondary/30">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Receipt className="w-5 h-5 text-rose-600" />
              <span>Edit Expense ({expenseTxn.txn_ref_number_char})</span>
            </h3>
            <button onClick={() => handleCloseWithRestore()} className="text-muted-foreground hover:text-foreground">
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleSaveExpense} className="p-6 space-y-4 text-xs">
            {formErr && <div className="p-2.5 rounded-lg bg-rose-500/10 text-rose-600">{formErr}</div>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Expense Date *</label>
                <CalendarDatePicker
                  value={expForm.expense_date}
                  onChange={(d) => setExpForm((p) => ({ ...p, expense_date: d }))}
                  variant="form"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category *</label>
                <ModernSelect
                  value={expForm.category_id}
                  onChange={(e) => setExpForm((p) => ({ ...p, category_id: Number(e.target.value) }))}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2"
                >
                  {categories.map((c) => (
                    <option key={c.category_id} value={c.category_id}>
                      {c.category_name}
                    </option>
                  ))}
                </ModernSelect>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Amount ({getActiveCurrencySymbol()}) *</label>
                <input
                  type="number"
                  step="0.01"
                  value={expForm.amount}
                  onChange={(e) => setExpForm((p) => ({ ...p, amount: e.target.value }))}
                  required
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2 font-mono font-bold text-rose-600"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Mode</label>
                <ModernSelect
                  value={expForm.payment_mode}
                  onChange={(e) => setExpForm((p) => ({ ...p, payment_mode: e.target.value as 'CASH' | 'BANK' }))}
                  className="w-full bg-secondary/40 border border-border rounded-lg p-2"
                >
                  <option value="CASH">Cash in Hand</option>
                  <option value="BANK">Bank Account</option>
                </ModernSelect>
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">Notes</label>
              <textarea
                rows={2}
                value={expForm.notes}
                onChange={(e) => setExpForm((p) => ({ ...p, notes: e.target.value }))}
                className="w-full bg-secondary/40 border border-border rounded-lg p-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <Button type="button" variant="outline" onClick={() => handleCloseWithRestore()}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving} className="bg-rose-600 hover:bg-rose-700 text-white font-bold">
                {isSaving ? 'Updating...' : 'Update Expense'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={() => handleCloseWithRestore()}
      className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-border rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 text-foreground"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <h3 className="font-bold text-sm">Transaction Editor Notice</h3>
          <button onClick={() => handleCloseWithRestore()} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Contra, Bank/Cash Adjustment, or Stock Adjustment entries (type #{globalEditorTarget.txnType}) are edited from
          the Banking Ledger or Accounting Journal rather than the quick invoice modal.
        </p>
        <div className="flex justify-end">
          <Button type="button" size="sm" onClick={() => handleCloseWithRestore()}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
};
