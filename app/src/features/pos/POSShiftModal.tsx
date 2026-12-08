import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Clock, Lock, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Badge } from '../../components/ui/badge';
import { usePOSStore } from '../../store/pos.store';
import { useAuthStore } from '../../store/auth.store';
import { getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

export const POSShiftModal: React.FC = () => {
  useActiveCurrencySymbol();
  const { isShiftModalOpen, toggleShiftModal, shift, openShift, recordShiftMovement, closeShift } =
    usePOSStore();
  const { currentUser } = useAuthStore();

  const [openingFloatInput, setOpeningFloatInput] = useState('2000');
  const [movementType, setMovementType] = useState<'CASH_DROP' | 'CASH_IN'>('CASH_DROP');
  const [movementAmount, setMovementAmount] = useState('');
  const [movementReason, setMovementReason] = useState('');
  const [countedCashInput, setCountedCashInput] = useState('');

  const { cashDrops, cashIns, expectedDrawerCash } = useMemo(() => {
    const drops = shift.movements
      .filter((m) => m.type === 'CASH_DROP')
      .reduce((s, m) => s + m.amount, 0);
    const ins = shift.movements
      .filter((m) => m.type === 'CASH_IN')
      .reduce((s, m) => s + m.amount, 0);
    return {
      cashDrops: drops,
      cashIns: ins,
      expectedDrawerCash: shift.openingFloat + shift.cashSalesTotal + ins - drops,
    };
  }, [shift]);

  return (
    <Modal
      isOpen={isShiftModalOpen}
      onClose={() => toggleShiftModal(false)}
      title="POS Cash Register & Shift Management"
      size="lg"
    >
      <div className="space-y-4">
        {!shift.isOpen ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-primary/25 bg-primary/5 flex items-start gap-3">
              <Clock className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-foreground">Open Counter Shift</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Enter opening cash drawer float to track live counter cash sales, petty cash drops, and Z-Report reconciliation.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="text-xs font-bold text-foreground block mb-1">
                  Opening Cash Float ({getActiveCurrencySymbol()})
                </label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={openingFloatInput}
                  onChange={(e) => setOpeningFloatInput(e.target.value)}
                  className="font-mono font-bold"
                />
              </div>
              <Button
                type="button"
                onClick={() => openShift(parseFloat(openingFloatInput) || 0, currentUser?.username || 'Counter')}
                className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Banknote className="w-4 h-4" /> Open POS Shift Now
              </Button>
            </div>

            {shift.lastClosedZReport && (
              <div className="p-4 rounded-xl border border-border bg-secondary/20 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Previous Shift Z-Report Summary
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    Closed {new Date(shift.lastClosedZReport.closedAt).toLocaleString()}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div>
                    <span className="text-muted-foreground block">Expected Cash</span>
                    <strong className="font-mono">{getActiveCurrencySymbol()}{shift.lastClosedZReport.expectedCash.toFixed(2)}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Counted Cash</span>
                    <strong className="font-mono">{getActiveCurrencySymbol()}{shift.lastClosedZReport.countedCash.toFixed(2)}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Variance</span>
                    <strong
                      className={`font-mono ${
                        shift.lastClosedZReport.variance === 0
                          ? 'text-emerald-600'
                          : 'text-amber-600'
                      }`}
                    >
                      {shift.lastClosedZReport.variance >= 0 ? '+' : ''}{getActiveCurrencySymbol()}
                      {shift.lastClosedZReport.variance.toFixed(2)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Total Bills</span>
                    <strong className="font-mono">{shift.lastClosedZReport.totalBillsCount}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span className="text-xs font-bold text-emerald-800 dark:text-emerald-200">
                  Shift Open ({shift.openedBy}) since{' '}
                  {shift.openedAt ? new Date(shift.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                </span>
              </div>
              <Badge variant="success" className="font-mono">
                {shift.totalBillsCount} Bills Completed
              </Badge>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
              <div className="p-2.5 rounded-lg border border-border bg-secondary/20">
                <span className="text-[10px] text-muted-foreground block">Opening Float</span>
                <span className="text-sm font-bold font-mono">{getActiveCurrencySymbol()}{shift.openingFloat.toFixed(0)}</span>
              </div>
              <div className="p-2.5 rounded-lg border border-border bg-secondary/20">
                <span className="text-[10px] text-muted-foreground block">Cash Sales</span>
                <span className="text-sm font-bold font-mono text-emerald-600">
                  +{getActiveCurrencySymbol()}{shift.cashSalesTotal.toFixed(0)}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-border bg-secondary/20">
                <span className="text-[10px] text-muted-foreground block">UPI / QR Sales</span>
                <span className="text-sm font-bold font-mono text-blue-600">
                  {getActiveCurrencySymbol()}{shift.upiSalesTotal.toFixed(0)}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-border bg-secondary/20">
                <span className="text-[10px] text-muted-foreground block">Card / Credit</span>
                <span className="text-sm font-bold font-mono">
                  {getActiveCurrencySymbol()}{(shift.cardSalesTotal + shift.creditSalesTotal).toFixed(0)}
                </span>
              </div>
              <div className="p-2.5 rounded-lg border border-primary/40 bg-primary/10">
                <span className="text-[10px] text-primary font-bold block">Drawer Expected</span>
                <span className="text-sm font-extrabold font-mono text-primary">
                  {getActiveCurrencySymbol()}{expectedDrawerCash.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Cash Drop / Petty Cash Top-up */}
            <div className="p-3.5 rounded-xl border border-border bg-secondary/20 space-y-2.5">
              <div className="text-xs font-bold text-foreground">Record Petty Cash Drop / Float Addition</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-3 flex rounded-lg border border-border overflow-hidden text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setMovementType('CASH_DROP')}
                    className={`flex-1 py-1.5 flex items-center justify-center gap-1 ${
                      movementType === 'CASH_DROP' ? 'bg-rose-600 text-white' : 'bg-background text-muted-foreground'
                    }`}
                  >
                    <TrendingDown className="w-3 h-3" /> Drop
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType('CASH_IN')}
                    className={`flex-1 py-1.5 flex items-center justify-center gap-1 ${
                      movementType === 'CASH_IN' ? 'bg-emerald-600 text-white' : 'bg-background text-muted-foreground'
                    }`}
                  >
                    <TrendingUp className="w-3 h-3" /> Top-Up
                  </button>
                </div>
                <Input
                  type="number"
                  min={1}
                  placeholder={`Amount ${getActiveCurrencySymbol()}`}
                  value={movementAmount}
                  onChange={(e) => setMovementAmount(e.target.value)}
                  className="sm:col-span-3 h-8 text-xs font-mono"
                />
                <Input
                  type="text"
                  placeholder="Reason (e.g. Tea/Petty, Safe Drop)"
                  value={movementReason}
                  onChange={(e) => setMovementReason(e.target.value)}
                  className="sm:col-span-4 h-8 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    const amt = parseFloat(movementAmount) || 0;
                    if (amt <= 0) return;
                    recordShiftMovement(movementType, amt, movementReason);
                    setMovementAmount('');
                    setMovementReason('');
                  }}
                  className="sm:col-span-2 h-8 text-xs gap-1"
                >
                  <Plus className="w-3 h-3" /> Add
                </Button>
              </div>
              {shift.movements.length > 0 && (
                <div className="max-h-28 overflow-y-auto space-y-1 pt-1">
                  {shift.movements.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-background/80 border border-border/50"
                    >
                      <span>
                        <strong className={m.type === 'CASH_DROP' ? 'text-rose-500' : 'text-emerald-600'}>
                          {m.type === 'CASH_DROP' ? '-CASH DROP' : '+TOP-UP'}
                        </strong>{' '}
                        • {m.reason}
                      </span>
                      <span className="font-mono font-bold">{getActiveCurrencySymbol()}{m.amount.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="text-[11px] text-muted-foreground flex justify-between pt-1 border-t border-border/50">
                <span>Additions: +{getActiveCurrencySymbol()}{cashIns.toFixed(2)}</span>
                <span>Drops: -{getActiveCurrencySymbol()}{cashDrops.toFixed(2)}</span>
              </div>
            </div>

            {/* Close Shift Z-Report */}
            <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2.5">
              <div className="text-xs font-bold text-foreground">Close Shift &amp; Generate Z-Report</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="text-[11px] text-muted-foreground block mb-1">
                    Physical Counted Cash in Drawer ({getActiveCurrencySymbol()})
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    placeholder={String(expectedDrawerCash)}
                    value={countedCashInput}
                    onChange={(e) => setCountedCashInput(e.target.value)}
                    className="h-9 font-mono font-bold"
                  />
                </div>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => closeShift(parseFloat(countedCashInput || String(expectedDrawerCash)) || 0)}
                  className="gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" /> End Shift &amp; Reconcile
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
