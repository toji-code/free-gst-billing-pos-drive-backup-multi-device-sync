/**
 * Centralized zero-dependency integer minor-unit (paise) money utility.
 * Shared across Electron main/repositories and React renderer to guarantee
 * identical, deterministic GST and financial rounding with zero float drift.
 */

export function toPaise(amount: number | string | null | undefined): number {
  const n = typeof amount === 'string' ? Number(amount.trim()) : Number(amount);
  if (!Number.isFinite(n)) return 0;
  // Bias slightly by sign*EPSILON to avoid IEEE-754 binary half-cent drift (e.g. 1.005 * 100 = 100.49999999999999)
  const scaled = n * 100;
  return Math.round(scaled + (scaled >= 0 ? 1e-9 : -1e-9));
}

export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function roundMoney(amount: number | string | null | undefined): number {
  return fromPaise(toPaise(amount));
}

export function addMoney(...amounts: Array<number | string | null | undefined>): number {
  let sumPaise = 0;
  for (const amt of amounts) {
    sumPaise += toPaise(amt);
  }
  return fromPaise(sumPaise);
}

export function subMoney(
  a: number | string | null | undefined,
  b: number | string | null | undefined
): number {
  return fromPaise(toPaise(a) - toPaise(b));
}

export function mulMoney(
  amount: number | string | null | undefined,
  multiplier: number | string | null | undefined
): number {
  const basePaise = toPaise(amount);
  const m = Number(multiplier);
  if (!Number.isFinite(m)) return 0;
  const prod = basePaise * m;
  return fromPaise(Math.round(prod + (prod >= 0 ? 1e-9 : -1e-9)));
}

export function pctOf(
  amount: number | string | null | undefined,
  percent: number | string | null | undefined
): number {
  const p = Number(percent);
  if (!Number.isFinite(p) || p === 0) return 0;
  const basePaise = toPaise(amount);
  const taxPaise = (basePaise * p) / 100;
  return fromPaise(Math.round(taxPaise + (taxPaise >= 0 ? 1e-9 : -1e-9)));
}

export interface SplitGstResult {
  totalTaxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalTaxRupees: number;
  cgstRupees: number;
  sgstRupees: number;
  igstRupees: number;
}

/**
 * Splits GST deterministically in integer paise so CGST + SGST === totalTaxPaise always.
 */
export function splitGst(
  taxablePaise: number,
  ratePercent: number,
  isInterstate: boolean
): SplitGstResult {
  const base = Number.isFinite(taxablePaise) ? Math.round(taxablePaise) : 0;
  const rate = Number.isFinite(ratePercent) ? ratePercent : 0;
  const rawTax = (base * rate) / 100;
  const totalTaxPaise = Math.round(rawTax + (rawTax >= 0 ? 1e-9 : -1e-9));

  if (isInterstate) {
    return {
      totalTaxPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: totalTaxPaise,
      totalTaxRupees: fromPaise(totalTaxPaise),
      cgstRupees: 0,
      sgstRupees: 0,
      igstRupees: fromPaise(totalTaxPaise),
    };
  }

  const cgstPaise = Math.round(totalTaxPaise / 2);
  const sgstPaise = totalTaxPaise - cgstPaise;
  return {
    totalTaxPaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0,
    totalTaxRupees: fromPaise(totalTaxPaise),
    cgstRupees: fromPaise(cgstPaise),
    sgstRupees: fromPaise(sgstPaise),
    igstRupees: 0,
  };
}

export interface RoundOffResult {
  roundedTotalPaise: number;
  roundOffPaise: number;
  roundedTotalRupees: number;
  roundOffRupees: number;
}

/**
 * Computes nearest-rupee invoice round-off strictly in integer paise.
 */
export function computeRoundOff(grandTotalPaise: number): RoundOffResult {
  const exactPaise = Number.isFinite(grandTotalPaise) ? Math.round(grandTotalPaise) : 0;
  const roundedTotalPaise = Math.round(exactPaise / 100) * 100;
  const roundOffPaise = roundedTotalPaise - exactPaise;
  return {
    roundedTotalPaise,
    roundOffPaise,
    roundedTotalRupees: fromPaise(roundedTotalPaise),
    roundOffRupees: fromPaise(roundOffPaise),
  };
}
