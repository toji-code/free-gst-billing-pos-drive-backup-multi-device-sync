import fs from 'fs';
import path from 'path';
import type { SQLiteConnection } from '../db/connection';
import type { TallyExportOptions } from '../../src/types/migration';
import { isInterStateGstSupply } from '../../src/utils/gst-calculator';

export interface TallyExportWarning {
  txnId: number;
  refNo: string;
  txnType: string;
  party: string;
  date: string;
  reason: string;
}

export interface TallyExportStats {
  units: number;
  ledgers: number;
  stockItems: number;
  vouchers: number;
  vouchersByType: Record<string, number>;
  skippedCount: number;
}

export interface TallyBuildResult {
  companyName: string;
  mastersXml: string;
  vouchersXml: string;
  combinedXml: string;
  warnings: TallyExportWarning[];
  errorLogText: string;
  stats: TallyExportStats;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function round5(n: number): number {
  return Math.round((Number(n) || 0) * 100000) / 100000;
}

import { stripIllegalXmlControlChars } from './governance-safety';

function escapeXml(str: string | number | null | undefined): string {
  if (str === null || str === undefined) return '';
  return stripIllegalXmlControlChars(String(str))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function stripStateCodePrefix(rawState: unknown): string {
  return String(rawState || '').trim().replace(/^\d{1,2}\s*[-–:]\s*/, '').trim();
}

function formatTallyDate(dateStr: string): string {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}${m[2]}${m[3]}`;
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

function computeFyStartCompact(refDate?: string): string {
  const m = String(refDate || '').match(/^(\d{4})-(\d{2})/);
  const yr = m ? Number(m[1]) : new Date().getFullYear();
  const mo = m ? Number(m[2]) : new Date().getMonth() + 1;
  const fyStart = mo >= 4 ? yr : yr - 1;
  return `${fyStart}0401`;
}

const UQC_MAP: Record<string, string> = {
  PCS: 'PCS-PIECES',
  PC: 'PCS-PIECES',
  PIECE: 'PCS-PIECES',
  PIECES: 'PCS-PIECES',
  NOS: 'NOS-NUMBERS',
  NO: 'NOS-NUMBERS',
  NUM: 'NOS-NUMBERS',
  KGS: 'KGS-KILOGRAMS',
  KG: 'KGS-KILOGRAMS',
  KILOGRAM: 'KGS-KILOGRAMS',
  KILOGRAMS: 'KGS-KILOGRAMS',
  GMS: 'GMS-GRAMS',
  GM: 'GMS-GRAMS',
  G: 'GMS-GRAMS',
  GRAM: 'GMS-GRAMS',
  GRAMS: 'GMS-GRAMS',
  LTR: 'LTR-LITRES',
  LTRS: 'LTR-LITRES',
  LITRE: 'LTR-LITRES',
  LITRES: 'LTR-LITRES',
  ML: 'MLT-MILILITRE',
  MLT: 'MLT-MILILITRE',
  MTR: 'MTR-METERS',
  MTRS: 'MTR-METERS',
  METER: 'MTR-METERS',
  METERS: 'MTR-METERS',
  BOX: 'BOX-BOXES',
  BOXES: 'BOX-BOXES',
  PAC: 'PAC-PACKS',
  PACK: 'PAC-PACKS',
  PACKS: 'PAC-PACKS',
  PACKET: 'PAC-PACKS',
  PACKETS: 'PAC-PACKS',
  PKT: 'PAC-PACKS',
  BTL: 'BTL-BOTTLES',
  BOTTLE: 'BTL-BOTTLES',
  BOTTLES: 'BTL-BOTTLES',
  BOTTEL: 'BTL-BOTTLES',
  ROL: 'ROL-ROLLS',
  ROLL: 'ROL-ROLLS',
  ROLLS: 'ROL-ROLLS',
  CAN: 'CAN-CANS',
  CANS: 'CAN-CANS',
  BAG: 'BAG-BAGS',
  BAGS: 'BAG-BAGS',
  BDL: 'BDL-BUNDLES',
  BUNDLE: 'BDL-BUNDLES',
  BUNDLES: 'BDL-BUNDLES',
  CTN: 'CTN-CARTONS',
  CARTON: 'CTN-CARTONS',
  DOZ: 'DOZ-DOZENS',
  DOZEN: 'DOZ-DOZENS',
  SET: 'SET-SETS',
  SETS: 'SET-SETS',
  TIN: 'TIN-TIN',
  UNT: 'UNT-UNITS',
  UNIT: 'UNT-UNITS',
  UNITS: 'UNT-UNITS',
};

function normalizeUnitSymbol(rawUnit?: string | null): string {
  const cleaned = String(rawUnit || '')
    .trim()
    .replace(/[.\s]+$/g, '')
    .trim();
  if (!cleaned) return 'PCS';
  const upper = cleaned.toUpperCase();
  if (UQC_MAP[upper]) {
    // Keep canonical uppercase symbol when it maps cleanly (fixes Pcs. vs PCS mismatches)
    return UQC_MAP[upper].split('-')[0];
  }
  return cleaned.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'PCS';
}

function gstUqcForSymbol(unitSymbol: string): string {
  const key = unitSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return UQC_MAP[key] || `${unitSymbol.toUpperCase()}-${unitSymbol.toUpperCase()}`;
}

function isValidGstin(gstin?: string | null): boolean {
  const s = String(gstin || '').trim().toUpperCase();
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s);
}

function resolveGstRegType(party: any): string {
  const gstin = String(party?.name_gstin_number || '').trim();
  const rawType = String(party?.gst_type || '').toLowerCase();
  if (rawType.includes('comp')) return 'Composition';
  if (isValidGstin(gstin)) return 'Regular';
  return 'Unregistered';
}

function wrapEnvelope(companyName: string, reportName: string, messages: string[]): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>${escapeXml(reportName)}</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
${messages.join('\n')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
}

function formatErrorLog(companyName: string, warnings: TallyExportWarning[]): string {
  if (warnings.length === 0) return '';
  const lines = [
    `TallyPrime Export Error / Skipped Voucher Log`,
    `Company: ${companyName}`,
    `Generated: ${new Date().toISOString()}`,
    `Total Skipped: ${warnings.length}`,
    `--------------------------------------------------------------------------------`,
    ...warnings.map(
      (w, idx) =>
        `${idx + 1}. Txn Id: ${w.txnId} | Type: ${w.txnType} | Ref: ${w.refNo || '(empty)'} | Date: ${w.date} | Party: ${w.party || 'Cash'} | Reason: ${w.reason}`
    ),
    ``,
  ];
  return lines.join('\n');
}

export function buildTallyPrimeExport(
  conn: SQLiteConnection,
  options: TallyExportOptions
): TallyBuildResult {
  const warnings: TallyExportWarning[] = [];
  const vouchersByType: Record<string, number> = {};

  // 1. Company metadata
  let companyName = 'My Business Enterprise';
  let firmState = '29-Karnataka';
  let firmGstin = '';
  try {
    const firm = conn.prepare('SELECT firm_name, firm_state, firm_gstin_number FROM kb_firms LIMIT 1').get() as any;
    if (firm?.firm_name) companyName = String(firm.firm_name).trim();
    if (firm?.firm_state) firmState = String(firm.firm_state).trim();
    if (firm?.firm_gstin_number) firmGstin = String(firm.firm_gstin_number).trim();
  } catch {
    // ignore
  }
  const cleanFirmState = stripStateCodePrefix(firmState);
  const fyStart = computeFyStartCompact(options.fromDate);

  // Voucher-type filter toggles (default ALL true)
  const incSales = options.includeSales !== false;
  const incPurchases = options.includePurchases !== false;
  const incReceiptsPayments = options.includeReceiptsPayments !== false;
  const incExpenses = options.includeExpenses !== false;
  const includeOpeningBalances = Boolean(options.includeOpeningBalances);
  const activePeriodMastersOnly = Boolean(options.activePeriodMastersOnly);

  // 2. Load banks (NEVER expose "Cheque" as a Bank Accounts ledger!)
  const allBanks = (() => {
    try {
      return conn.prepare('SELECT * FROM kb_bank_accounts').all() as any[];
    } catch {
      return [];
    }
  })();

  const bankByAccountId = new Map<number, any>();
  const bankByPayTypeId = new Map<number, any>();
  for (const b of allBanks) {
    if (b.account_id != null) bankByAccountId.set(Number(b.account_id), b);
    if (b.payment_type_id != null) bankByPayTypeId.set(Number(b.payment_type_id), b);
  }

  const resolveBankLedgerName = (tx: any): string => {
    const byAcc = tx.bank_account_id != null ? bankByAccountId.get(Number(tx.bank_account_id)) : undefined;
    if (byAcc) {
      const nm = String(byAcc.account_display_name || byAcc.bank_name || '').trim();
      const isCash = Number(byAcc.account_type) === 2 || nm.toLowerCase() === 'cash';
      if (isCash) return 'Cash';
      if (nm && nm.toLowerCase() !== 'cheque') return nm;
    }
    const rawPt = Number(tx.txn_payment_type_id);
    if (rawPt === 1 || rawPt === 0 || Number.isNaN(rawPt)) return 'Cash';
    const byPt = bankByPayTypeId.get(rawPt) || bankByAccountId.get(rawPt);
    if (byPt) {
      const nm = String(byPt.account_display_name || byPt.bank_name || '').trim();
      const isCash = Number(byPt.account_type) === 2 || nm.toLowerCase() === 'cash';
      if (isCash) return 'Cash';
      if (nm && nm.toLowerCase() !== 'cheque') return nm;
    }
    // Fallback to first real non-cheque bank account for Bank Transfer (3/4/5/6)
    if ([3, 4, 5, 6].includes(rawPt)) {
      const firstReal = allBanks.find(
        (b) =>
          Number(b.account_id) > 1 &&
          Number(b.account_type) === 1 &&
          !String(b.account_display_name || b.bank_name || '').toLowerCase().includes('cheque')
      );
      if (firstReal) {
        return String(firstReal.account_display_name || firstReal.bank_name).trim();
      }
    }
    return 'Cash';
  };

  // 3. Load all parties (including soft-archived so referential integrity is 100%)
  const allParties = (() => {
    try {
      return conn.prepare('SELECT * FROM kb_names').all() as any[];
    } catch {
      return [];
    }
  })();
  const partyById = new Map<number, any>();
  const partyByLowerName = new Map<string, any>();
  for (const p of allParties) {
    const nm = String(p.full_name || '').trim();
    if (!nm) continue;
    partyById.set(Number(p.name_id), p);
    if (!partyByLowerName.has(nm.toLowerCase())) {
      partyByLowerName.set(nm.toLowerCase(), p);
    }
  }

  // 4. Analyze party transaction behavior to classify Sundry Debtors vs Sundry Creditors vs Indirect Expenses
  const partyStatsMap = new Map<number, { salesAmt: number; purAmt: number; hasExpense: boolean }>();
  try {
    const aggRows = conn
      .prepare(
        `SELECT txn_name_id, txn_type, SUM(COALESCE(txn_total_amount, txn_cash_amount + txn_balance_amount, 0)) AS amt
         FROM kb_transactions
         WHERE COALESCE(is_deleted, 0) = 0 AND COALESCE(txn_status, 1) != 4 AND txn_name_id IS NOT NULL
         GROUP BY txn_name_id, txn_type`
      )
      .all() as Array<{ txn_name_id: number; txn_type: number; amt: number }>;
    for (const r of aggRows) {
      const pid = Number(r.txn_name_id);
      const t = Number(r.txn_type);
      const st = partyStatsMap.get(pid) || { salesAmt: 0, purAmt: 0, hasExpense: false };
      if ([1, 10, 101, 21, 3].includes(t)) st.salesAmt += Number(r.amt) || 0;
      else if ([2, 23, 4].includes(t)) st.purAmt += Number(r.amt) || 0;
      else if (t === 7) st.hasExpense = true;
      partyStatsMap.set(pid, st);
    }
  } catch {
    // ignore
  }

  const classifyPartyGroup = (p: any): 'Sundry Debtors' | 'Sundry Creditors' | 'Indirect Expenses' => {
    const pid = Number(p?.name_id || 0);
    const nt = Number(p?.name_type || 1);
    const st = partyStatsMap.get(pid);
    if (nt === 4 || (st?.hasExpense && st.salesAmt === 0 && st.purAmt === 0)) {
      return 'Indirect Expenses';
    }
    if (nt === 2) return 'Sundry Creditors';
    if (st && st.purAmt > 0 && st.purAmt > st.salesAmt) return 'Sundry Creditors';
    return 'Sundry Debtors';
  };

  // 5. Load all stock items with tax rate and normalized unit symbol
  const allItems = (() => {
    try {
      return conn
        .prepare(
          `SELECT i.*, u.unit_short_name, tc.tax_rate, tc.tax_code_name, tc.tax_rate_type
           FROM kb_items i
           LEFT JOIN kb_item_units u ON i.base_unit_id = u.unit_id
           LEFT JOIN kb_tax_code tc ON i.item_tax_id = tc.tax_code_id`
        )
        .all() as any[];
    } catch {
      return [];
    }
  })();
  const itemById = new Map<number, any>();
  const itemByLowerName = new Map<string, any>();
  for (const it of allItems) {
    const nm = String(it.item_name || '').trim();
    if (!nm) continue;
    itemById.set(Number(it.item_id), it);
    if (!itemByLowerName.has(nm.toLowerCase())) {
      itemByLowerName.set(nm.toLowerCase(), it);
    }
  }

  // 6. Load linked payment references (for Agst Ref bill allocations on Receipts/Payments)
  // Queries BOTH directions (source->target and target->source) so reversed Vyapar kb_txn_links (2->4, 1->3) never drop.
  const linkedBillRefMap = new Map<number, Array<{ refNo: string; amount: number }>>();
  try {
    const links = conn
      .prepare(
        `SELECT l.link_id, l.source_txn_id, l.target_txn_id, l.linked_amount,
                t1.txn_type AS source_type, t1.txn_ref_number_char AS source_ref, t1.supplier_invoice_number AS source_supp_ref,
                t2.txn_type AS target_type, t2.txn_ref_number_char AS target_ref, t2.supplier_invoice_number AS target_supp_ref
         FROM kb_linked_transactions l
         JOIN kb_transactions t1 ON l.source_txn_id = t1.txn_id
         JOIN kb_transactions t2 ON l.target_txn_id = t2.txn_id`
      )
      .all() as any[];
    const seenLinkIds = new Set<number>();
    for (const lk of links) {
      const linkId = Number(lk.link_id || 0);
      if (linkId > 0) {
        if (seenLinkIds.has(linkId)) continue;
        seenLinkIds.add(linkId);
      }
      const srcType = Number(lk.source_type);
      const tgtType = Number(lk.target_type);
      const srcIsPay = srcType === 3 || srcType === 4;
      const tgtIsPay = tgtType === 3 || tgtType === 4;
      const amt = round2(Number(lk.linked_amount) || 0);
      if (srcIsPay) {
        const refNo = String(lk.target_ref || lk.target_supp_ref || lk.target_txn_id).trim();
        const arr = linkedBillRefMap.get(Number(lk.source_txn_id)) || [];
        arr.push({ refNo, amount: amt });
        linkedBillRefMap.set(Number(lk.source_txn_id), arr);
      } else if (tgtIsPay) {
        const refNo = String(lk.source_ref || lk.source_supp_ref || lk.source_txn_id).trim();
        const arr = linkedBillRefMap.get(Number(lk.target_txn_id)) || [];
        arr.push({ refNo, amount: amt });
        linkedBillRefMap.set(Number(lk.target_txn_id), arr);
      } else {
        const refNo = String(lk.target_ref || lk.target_supp_ref || lk.target_txn_id).trim();
        const arr = linkedBillRefMap.get(Number(lk.source_txn_id)) || [];
        arr.push({ refNo, amount: amt });
        linkedBillRefMap.set(Number(lk.source_txn_id), arr);
      }
    }
  } catch {
    // ignore
  }

  // Track every referenced master to guarantee 100% referential integrity
  const usedUnits = new Set<string>(['PCS']);
  const usedLedgerNames = new Set<string>();
  const referencedParties = new Set<string>();
  const referencedExpenses = new Set<string>();
  const referencedBanks = new Set<string>();
  const referencedItems = new Set<string>();
  let usedCess = false;

  // 7. Build Vouchers first (so we know every referenced master for activePeriodMastersOnly & integrity!)
  const voucherMessages: string[] = [];

  if (options.exportVouchers !== false) {
    let sql = `
      SELECT t.*, p.full_name as party_name, p.name_type as party_type,
             p.name_state as party_state, p.name_gstin_number as party_gstin,
             p.gst_type as party_gst_type
      FROM kb_transactions t
      LEFT JOIN kb_names p ON t.txn_name_id = p.name_id
      WHERE COALESCE(t.is_deleted, 0) = 0
        AND COALESCE(t.txn_status, 1) != 4
    `;
    const params: any[] = [];
    if (options.fromDate) {
      sql += ' AND DATE(SUBSTR(t.txn_date, 1, 10)) >= DATE(?)';
      params.push(options.fromDate);
    }
    if (options.toDate) {
      sql += ' AND DATE(SUBSTR(t.txn_date, 1, 10)) <= DATE(?)';
      params.push(options.toDate);
    }
    sql += ' ORDER BY t.txn_date ASC, t.txn_id ASC';

    const txns = conn.prepare(sql).all(...params) as any[];
    const liStmt = conn.prepare(`
      SELECT li.*, u.unit_short_name, tc.tax_code_name, tc.tax_rate, tc.tax_rate_type
      FROM kb_lineitems li
      LEFT JOIN kb_item_units u ON li.lineitem_unit_id = u.unit_id
      LEFT JOIN kb_tax_code tc ON li.lineitem_tax_id = tc.tax_code_id
      WHERE li.lineitem_txn_id = ? AND COALESCE(li.is_deleted, 0) = 0
      ORDER BY li.lineitem_id ASC
    `);

    for (const tx of txns) {
      const txnTypeNum = Number(tx.txn_type);
      const isSale = txnTypeNum === 1 || txnTypeNum === 10 || txnTypeNum === 101;
      const isCreditNote = txnTypeNum === 21;
      const isPurchase = txnTypeNum === 2;
      const isDebitNote = txnTypeNum === 23;
      const isReceipt = txnTypeNum === 3;
      const isPayment = txnTypeNum === 4;
      const isExpense = txnTypeNum === 7;

      if ((isSale || isCreditNote) && !incSales) continue;
      if ((isPurchase || isDebitNote) && !incPurchases) continue;
      if ((isReceipt || isPayment) && !incReceiptsPayments) continue;
      if (isExpense && !incExpenses) continue;
      if (!isSale && !isCreditNote && !isPurchase && !isDebitNote && !isReceipt && !isPayment && !isExpense) {
        continue; // Skip opening-balance pseudo-rows (txn_type = 5 / 6) & unknown types
      }

      const vchType = isSale
        ? 'Sales'
        : isCreditNote
          ? 'Credit Note'
          : isPurchase
            ? 'Purchase'
            : isDebitNote
              ? 'Debit Note'
              : isReceipt
                ? 'Receipt'
                : 'Payment';

      const tallyDate = formatTallyDate(tx.txn_date);
      const canonicalRef = String(
        tx.txn_ref_number_char || tx.supplier_invoice_number || `TXN-${tx.txn_id}`
      ).trim();
      const rawPartyName = String(tx.party_name || '').trim();
      const totalAmount = round2(
        Number(tx.txn_total_amount) || (Number(tx.txn_cash_amount) || 0) + (Number(tx.txn_balance_amount) || 0)
      );

      // Guard ₹0 broken vouchers (like Vyapar Txn Id: 82280) and log to tally-export-error-log.txt
      if (Math.abs(totalAmount) < 0.005) {
        warnings.push({
          txnId: Number(tx.txn_id),
          refNo: String(tx.txn_ref_number_char || tx.supplier_invoice_number || '').trim(),
          txnType: vchType,
          party: rawPartyName || 'Cash',
          date: String(tx.txn_date || '').slice(0, 10),
          reason: 'Skipped zero-amount (₹0.00) voucher',
        });
        continue;
      }

      const isInvoiceType = isSale || isCreditNote || isPurchase || isDebitNote;
      const liRows = isInvoiceType ? (liStmt.all(tx.txn_id) as any[]) : [];

      if (isInvoiceType && liRows.length === 0) {
        warnings.push({
          txnId: Number(tx.txn_id),
          refNo: String(tx.txn_ref_number_char || tx.supplier_invoice_number || '').trim(),
          txnType: vchType,
          party: rawPartyName || 'Cash',
          date: String(tx.txn_date || '').slice(0, 10),
          reason: `Skipped itemless ${vchType} voucher (no line items)`,
        });
        continue;
      }

      let partyLedger = rawPartyName || 'Cash';
      let counterLedger = isSale
        ? 'Sales'
        : isCreditNote
          ? 'Credit Note'
          : isPurchase
            ? 'Purchase'
            : isDebitNote
              ? 'Debit Note'
              : resolveBankLedgerName(tx);
      let isPartyDebit = isSale || isDebitNote || isPayment || isExpense;

      if (isExpense) {
        partyLedger =
          rawPartyName && rawPartyName.toLowerCase() !== 'cash'
            ? rawPartyName
            : String(tx.txn_category_name || '').trim() || 'General Expenses';
        referencedExpenses.add(partyLedger.toLowerCase());
        referencedBanks.add(counterLedger.toLowerCase());
      } else if (isReceipt || isPayment) {
        referencedBanks.add(counterLedger.toLowerCase());
        if (partyLedger.toLowerCase() !== 'cash') referencedParties.add(partyLedger.toLowerCase());
      } else {
        if (partyLedger.toLowerCase() !== 'cash') referencedParties.add(partyLedger.toLowerCase());
      }

      const partyAmt = isPartyDebit ? -Math.abs(totalAmount) : Math.abs(totalAmount);
      const partyDeemedPos = isPartyDebit ? 'Yes' : 'No';
      const itemDeemedPos = isPartyDebit ? 'No' : 'Yes';
      const posState = stripStateCodePrefix(tx.txn_place_of_supply || tx.party_state || firmState) || cleanFirmState;
      const partyGstin = String(tx.party_gstin || '').trim();

      // Determine inter-state vs intra-state accurately (Fixes ₹0 IGST bug!)
      const hasIgstLineTag = liRows.some(
        (li) =>
          String(li.tax_code_name || '').toUpperCase().includes('IGST') ||
          Number(li.tax_rate_type) === 3 ||
          Number(li.lineitem_igst_amount) > 0.001
      );
      const interState =
        hasIgstLineTag ||
        isInterStateGstSupply(firmState, tx.txn_place_of_supply || tx.party_state || firmState, partyGstin);

      // Resolve GST amounts accurately
      let cgst = round2(Number(tx.txn_cgst_amount) || 0);
      let sgst = round2(Number(tx.txn_sgst_amount) || 0);
      let igst = round2(Number(tx.txn_igst_amount) || 0);
      let cess = round2(Number(tx.txn_cess_amount) || 0);

      if (isInvoiceType) {
        let lineCgst = 0;
        let lineSgst = 0;
        let lineIgst = 0;
        let lineTaxSum = 0;
        let lineCess = 0;
        for (const li of liRows) {
          lineCgst += Number(li.lineitem_cgst_amount) || 0;
          lineSgst += Number(li.lineitem_sgst_amount) || 0;
          lineIgst += Number(li.lineitem_igst_amount) || 0;
          lineTaxSum += Number(li.lineitem_tax_amount) || 0;
          lineCess += Number(li.lineitem_additional_cess) || 0;
        }
        if (cess <= 0.001 && lineCess > 0.001) cess = round2(lineCess);

        const totalTax = round2(Math.max(cgst + sgst + igst, lineCgst + lineSgst + lineIgst, lineTaxSum, Number(tx.txn_tax_amount) || 0));
        if (interState && totalTax > 0.001) {
          // Force inter-state / IGST-tagged bills onto IGST (never wrongly split into CGST + SGST!)
          igst = totalTax;
          cgst = 0;
          sgst = 0;
        } else if (cgst + sgst + igst <= 0.001 && totalTax > 0.001) {
          cgst = round2(totalTax / 2);
          sgst = round2(totalTax - cgst);
          igst = 0;
        }
      }
      if (cess > 0.001) usedCess = true;

      const entryTag = isInvoiceType ? 'LEDGERENTRIES.LIST' : 'ALLLEDGERENTRIES.LIST';
      const objViewAttr = isInvoiceType ? ' OBJVIEW="Invoice Voucher View"' : ' OBJVIEW="Accounting Voucher View"';

      let entrySum = partyAmt;
      const ledgerLines: string[] = [];
      const pushLedgerLine = (name: string, signedAmt: number) => {
        const amt = round2(signedAmt);
        if (Math.abs(amt) < 0.005) return;
        entrySum = round2(entrySum + amt);
        ledgerLines.push(`            <${entryTag}>
              <LEDGERNAME>${escapeXml(name)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${amt < 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${amt.toFixed(2)}</AMOUNT>
            </${entryTag}>`);
      };

      // Bill allocations (real invoice numbers — beats Vyapar's hardcoded "7"!)
      let billAllocXml = '';
      if (isInvoiceType) {
        billAllocXml = `
              <BILLALLOCATIONS.LIST>
                <NAME>${escapeXml(canonicalRef)}</NAME>
                <BILLTYPE>New Ref</BILLTYPE>
                <AMOUNT>${partyAmt.toFixed(2)}</AMOUNT>
              </BILLALLOCATIONS.LIST>`;
      } else if (isReceipt || isPayment) {
        const linked = linkedBillRefMap.get(Number(tx.txn_id)) || [];
        if (linked.length > 0) {
          billAllocXml = linked
            .map((lk) => {
              const sAmt = isPartyDebit ? -Math.abs(lk.amount) : Math.abs(lk.amount);
              return `
              <BILLALLOCATIONS.LIST>
                <NAME>${escapeXml(lk.refNo)}</NAME>
                <BILLTYPE>Agst Ref</BILLTYPE>
                <AMOUNT>${sAmt.toFixed(2)}</AMOUNT>
              </BILLALLOCATIONS.LIST>`;
            })
            .join('');
        } else {
          billAllocXml = `
              <BILLALLOCATIONS.LIST>
                <NAME>${escapeXml(canonicalRef)}</NAME>
                <BILLTYPE>On Account</BILLTYPE>
                <AMOUNT>${partyAmt.toFixed(2)}</AMOUNT>
              </BILLALLOCATIONS.LIST>`;
        }
      }

      // Inventory lines WITH BOTH <BATCHALLOCATIONS.LIST> AND <ACCOUNTINGALLOCATIONS.LIST>!
      const invBlocks: string[] = [];
      if (isInvoiceType) {
        for (const li of liRows) {
          const itemObj =
            (li.item_id != null ? itemById.get(Number(li.item_id)) : undefined) ||
            itemByLowerName.get(String(li.item_name || '').trim().toLowerCase());
          const itemName = String(itemObj?.item_name || li.item_name || 'Item').trim();
          // Use the EXACT same normalized unit symbol as <STOCKITEM> master (zero Pcs. vs PCS mismatches!)
          const masterUnit = normalizeUnitSymbol(itemObj?.unit_short_name || li.unit_short_name || 'PCS');
          usedUnits.add(masterUnit);
          referencedItems.add(itemName.toLowerCase());

          const qty = round5(Number(li.quantity) || 0);
          const rawTaxable = Number(li.lineitem_taxable_amount);
          const liAmt = round2(
            rawTaxable > 0
              ? rawTaxable
              : (Number(li.total_amount) || 0) - (Number(li.lineitem_tax_amount) || 0)
          );
          const signedLiAmt = round2(isPartyDebit ? Math.abs(liAmt) : -Math.abs(liAmt));
          entrySum = round2(entrySum + signedLiAmt);
          const rate = qty > 0 ? round5(Math.abs(liAmt) / qty) : round5(Number(li.priceperunit) || 0);
          const discPct = round2(Number(li.lineitem_discount_percent) || 0);

          invBlocks.push(`            <ALLINVENTORYENTRIES.LIST>
              <STOCKITEMNAME>${escapeXml(itemName)}</STOCKITEMNAME>
              <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>
              <RATE>${rate}/${escapeXml(masterUnit)}</RATE>
              <DISCOUNT>${discPct}</DISCOUNT>
              <AMOUNT>${signedLiAmt.toFixed(2)}</AMOUNT>
              <ACTUALQTY> ${qty} ${escapeXml(masterUnit)}</ACTUALQTY>
              <BILLEDQTY> ${qty} ${escapeXml(masterUnit)}</BILLEDQTY>
              <BATCHALLOCATIONS.LIST>
                <GODOWNNAME>Main Location</GODOWNNAME>
                <BATCHNAME>Primary Batch</BATCHNAME>
                <AMOUNT>${signedLiAmt.toFixed(2)}</AMOUNT>
                <ACTUALQTY> ${qty} ${escapeXml(masterUnit)}</ACTUALQTY>
                <BILLEDQTY> ${qty} ${escapeXml(masterUnit)}</BILLEDQTY>
              </BATCHALLOCATIONS.LIST>
              <ACCOUNTINGALLOCATIONS.LIST>
                <LEDGERNAME>${escapeXml(counterLedger)}</LEDGERNAME>
                <ISDEEMEDPOSITIVE>${itemDeemedPos}</ISDEEMEDPOSITIVE>
                <AMOUNT>${signedLiAmt.toFixed(2)}</AMOUNT>
              </ACCOUNTINGALLOCATIONS.LIST>
            </ALLINVENTORYENTRIES.LIST>`);
        }

        if (cgst > 0.001) pushLedgerLine('CGST', isPartyDebit ? cgst : -cgst);
        if (sgst > 0.001) pushLedgerLine('SGST', isPartyDebit ? sgst : -sgst);
        if (igst > 0.001) pushLedgerLine('IGST', isPartyDebit ? igst : -igst);
        if (cess > 0.001) pushLedgerLine('GST Cess', isPartyDebit ? cess : -cess);

        // Auto-balance exact Dr/Cr residual (Round Off / Discount)
        const residual = round2(-entrySum);
        if (Math.abs(residual) >= 0.01) {
          const adjLedger =
            isSale || isCreditNote
              ? Math.abs(residual) <= 2.0 ? 'Round Off (Sales)' : 'Discount (Sales)'
              : Math.abs(residual) <= 2.0 ? 'Round Off (Purchase)' : 'Discount (Purchase)';
          pushLedgerLine(adjLedger, residual);
        }
      } else {
        pushLedgerLine(counterLedger, isPartyDebit ? Math.abs(totalAmount) : -Math.abs(totalAmount));
      }

      const referenceVal =
        isPurchase && tx.supplier_invoice_number
          ? String(tx.supplier_invoice_number).trim()
          : canonicalRef;

      voucherMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="${vchType}" ACTION="Create"${objViewAttr}>
            <DATE>${tallyDate}</DATE>
            <EFFECTIVEDATE>${tallyDate}</EFFECTIVEDATE>
            <VOUCHERTYPENAME>${vchType}</VOUCHERTYPENAME>
            <VOUCHERNUMBER>${escapeXml(canonicalRef)}</VOUCHERNUMBER>
            <REFERENCE>${escapeXml(referenceVal)}</REFERENCE>
            <REFERENCEDATE>${tallyDate}</REFERENCEDATE>
            <PARTYNAME>${escapeXml(partyLedger)}</PARTYNAME>
            <PARTYLEDGERNAME>${escapeXml(partyLedger)}</PARTYLEDGERNAME>
            <BASICBASEPARTYNAME>${escapeXml(partyLedger)}</BASICBASEPARTYNAME>
            <PARTYGSTIN>${escapeXml(partyGstin)}</PARTYGSTIN>
            <STATENAME>${escapeXml(posState)}</STATENAME>
            <PLACEOFSUPPLY>${escapeXml(posState)}</PLACEOFSUPPLY>
            <CONSIGNEESTATENAME>${escapeXml(posState)}</CONSIGNEESTATENAME>
            <COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>
            <PERSISTEDVIEW>${isInvoiceType ? 'Invoice Voucher View' : 'Accounting Voucher View'}</PERSISTEDVIEW>
            <ISINVOICE>${isInvoiceType ? 'Yes' : 'No'}</ISINVOICE>
            <NARRATION>${escapeXml(tx.txn_description || '')}</NARRATION>
            <${entryTag}>
              <LEDGERNAME>${escapeXml(partyLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${partyDeemedPos}</ISDEEMEDPOSITIVE>
              <ISPARTYLEDGER>Yes</ISPARTYLEDGER>
              <AMOUNT>${partyAmt.toFixed(2)}</AMOUNT>${billAllocXml}
            </${entryTag}>
${ledgerLines.join('\n')}
${invBlocks.join('\n')}
          </VOUCHER>
        </TALLYMESSAGE>`);

      vouchersByType[vchType] = (vouchersByType[vchType] || 0) + 1;
    }
  }

  // 8. Build Masters XML in strict TallyPrime dependency order
  const masterMessages: string[] = [];
  let ledgerCount = 0;
  let stockItemCount = 0;

  if (options.exportMasters !== false) {
    // A. Currency
    masterMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <CURRENCY NAME="₹" ACTION="Create">
            <NAME>₹</NAME>
            <MAILINGNAME>INR</MAILINGNAME>
            <DECIMALSYMBOL>paise</DECIMALSYMBOL>
            <DECIMALPLACES>2</DECIMALPLACES>
          </CURRENCY>
        </TALLYMESSAGE>`);

    // B. Godown(s)
    masterMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <GODOWN NAME="Main Location" ACTION="Create">
            <NAME>Main Location</NAME>
            <PARENT/>
          </GODOWN>
        </TALLYMESSAGE>`);

    // C. Collect all units needed by exported stock items
    for (const it of allItems) {
      const nm = String(it.item_name || '').trim();
      if (!nm) continue;
      if (activePeriodMastersOnly && !referencedItems.has(nm.toLowerCase())) continue;
      if (!activePeriodMastersOnly && Number(it.item_is_active ?? 1) === 0 && !referencedItems.has(nm.toLowerCase())) {
        continue;
      }
      usedUnits.add(normalizeUnitSymbol(it.unit_short_name));
    }

    // D. Emit <UNIT> definitions BEFORE <STOCKITEM>
    for (const unitSym of Array.from(usedUnits).sort()) {
      const uqc = gstUqcForSymbol(unitSym);
      masterMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <UNIT NAME="${escapeXml(unitSym)}" ACTION="Create">
            <NAME>${escapeXml(unitSym)}</NAME>
            <ISSIMPLEUNIT>Yes</ISSIMPLEUNIT>
            <DECIMALPLACES>2</DECIMALPLACES>
            <GSTREPUOM>${escapeXml(uqc)}</GSTREPUOM>
          </UNIT>
        </TALLYMESSAGE>`);
    }

    const emitLedger = (name: string, parent: string, extraXml = '') => {
      const key = name.trim().toLowerCase();
      if (!key || usedLedgerNames.has(key)) return;
      usedLedgerNames.add(key);
      ledgerCount++;
      masterMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <LEDGER NAME="${escapeXml(name)}" ACTION="Create">
            <NAME>${escapeXml(name)}</NAME>
            <PARENT>${escapeXml(parent)}</PARENT>
            <OPENINGBALANCE>0.00</OPENINGBALANCE>${extraXml}
          </LEDGER>
        </TALLYMESSAGE>`);
    };

    // E. System Ledgers with proper TallyPrime GST metadata
    emitLedger('Cash', 'Cash-in-Hand');
    emitLedger(
      'Sales',
      'Sales Accounts',
      `\n            <AFFECTSSTOCK>Yes</AFFECTSSTOCK>\n            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>\n            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>`
    );
    emitLedger(
      'Credit Note',
      'Sales Accounts',
      `\n            <AFFECTSSTOCK>Yes</AFFECTSSTOCK>\n            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>\n            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>`
    );
    emitLedger(
      'Purchase',
      'Purchase Accounts',
      `\n            <AFFECTSSTOCK>Yes</AFFECTSSTOCK>\n            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>\n            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>`
    );
    emitLedger(
      'Debit Note',
      'Purchase Accounts',
      `\n            <AFFECTSSTOCK>Yes</AFFECTSSTOCK>\n            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>\n            <GSTTYPEOFSUPPLY>Goods</GSTTYPEOFSUPPLY>`
    );
    emitLedger(
      'CGST',
      'Duties & Taxes',
      `\n            <TAXTYPE>GST</TAXTYPE>\n            <GSTDUTYHEAD>Central Tax</GSTDUTYHEAD>`
    );
    emitLedger(
      'SGST',
      'Duties & Taxes',
      `\n            <TAXTYPE>GST</TAXTYPE>\n            <GSTDUTYHEAD>State Tax</GSTDUTYHEAD>`
    );
    emitLedger(
      'IGST',
      'Duties & Taxes',
      `\n            <TAXTYPE>GST</TAXTYPE>\n            <GSTDUTYHEAD>Integrated Tax</GSTDUTYHEAD>`
    );
    if (usedCess) {
      emitLedger(
        'GST Cess',
        'Duties & Taxes',
        `\n            <TAXTYPE>GST</TAXTYPE>\n            <GSTDUTYHEAD>Cess</GSTDUTYHEAD>`
      );
    }
    emitLedger('Round Off (Sales)', 'Indirect Incomes');
    emitLedger('Discount (Sales)', 'Indirect Incomes');
    emitLedger('Round Off (Purchase)', 'Indirect Expenses');
    emitLedger('Discount (Purchase)', 'Indirect Expenses');
    emitLedger('General Expenses', 'Indirect Expenses');

    // F. Real Bank Accounts (NEVER emit "Cheque" as a Bank Accounts ledger!)
    for (const b of allBanks) {
      const nm = String(b.account_display_name || b.bank_name || '').trim();
      if (!nm) continue;
      if (Number(b.account_type) === 2 || nm.toLowerCase() === 'cash' || nm.toLowerCase() === 'cheque') continue;
      if (activePeriodMastersOnly && !referencedBanks.has(nm.toLowerCase())) continue;
      emitLedger(
        nm,
        'Bank Accounts',
        `\n            <BANKNAME>${escapeXml(b.bank_name || '')}</BANKNAME>\n            <ACCOUNTNUMBER>${escapeXml(b.account_number || '')}</ACCOUNTNUMBER>\n            <IFSCODE>${escapeXml(b.ifsc_code || '')}</IFSCODE>`
      );
    }

    // G. Party Ledgers (Sundry Debtors / Sundry Creditors / Indirect Expenses)
    for (const p of allParties) {
      const nm = String(p.full_name || '').trim();
      if (!nm || nm.toLowerCase() === 'cash') continue;
      const isRef = referencedParties.has(nm.toLowerCase()) || referencedExpenses.has(nm.toLowerCase());
      if (activePeriodMastersOnly && !isRef) continue;
      if (!activePeriodMastersOnly && Number(p.name_is_active ?? 1) === 0 && !isRef) continue;

      const parentGroup = referencedExpenses.has(nm.toLowerCase()) ? 'Indirect Expenses' : classifyPartyGroup(p);
      const gstin = String(p.name_gstin_number || '').trim();
      const gstRegType = resolveGstRegType(p);
      const cleanState = stripStateCodePrefix(p.name_state || '') || cleanFirmState;
      const opBal = includeOpeningBalances ? round2(Number(p.opening_balance) || 0) : 0;

      const extra =
        parentGroup === 'Indirect Expenses'
          ? ''
          : `\n            <MAILINGNAME.LIST><MAILINGNAME>${escapeXml(nm)}</MAILINGNAME></MAILINGNAME.LIST>` +
            `\n            <COUNTRYNAME>India</COUNTRYNAME>` +
            `\n            <COUNTRYOFRESIDENCE>India</COUNTRYOFRESIDENCE>` +
            `\n            <LEDSTATENAME>${escapeXml(cleanState)}</LEDSTATENAME>` +
            `\n            <PARTYGSTIN>${escapeXml(gstin)}</PARTYGSTIN>` +
            `\n            <GSTREGISTRATIONTYPE>${gstRegType}</GSTREGISTRATIONTYPE>` +
            `\n            <ISBILLWISEON>Yes</ISBILLWISEON>` +
            `\n            <LEDGERPHONE>${escapeXml(p.phone_number || '')}</LEDGERPHONE>` +
            `\n            <EMAIL>${escapeXml(p.email || '')}</EMAIL>` +
            `\n            <PINCODE>${escapeXml(p.pincode || '')}</PINCODE>` +
            (p.address ? `\n            <ADDRESS.LIST><ADDRESS>${escapeXml(p.address)}</ADDRESS></ADDRESS.LIST>` : '');

      const key = nm.toLowerCase();
      if (!usedLedgerNames.has(key)) {
        usedLedgerNames.add(key);
        ledgerCount++;
        masterMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <LEDGER NAME="${escapeXml(nm)}" ACTION="Create">
            <NAME>${escapeXml(nm)}</NAME>
            <PARENT>${parentGroup}</PARENT>
            <OPENINGBALANCE>${(opBal === 0 ? 0 : -opBal).toFixed(2)}</OPENINGBALANCE>${extra}
          </LEDGER>
        </TALLYMESSAGE>`);
      }
    }

    // H. Ensure 100% referential integrity for any voucher-referenced expense/party missing from kb_names
    for (const expLower of referencedExpenses) {
      if (!usedLedgerNames.has(expLower)) {
        emitLedger(expLower.replace(/\b\w/g, (c) => c.toUpperCase()), 'Indirect Expenses');
      }
    }
    for (const partyLower of referencedParties) {
      if (!usedLedgerNames.has(partyLower)) {
        const p = partyByLowerName.get(partyLower);
        const nm = p?.full_name || partyLower.toUpperCase();
        emitLedger(nm, p ? classifyPartyGroup(p) : 'Sundry Debtors');
      }
    }

    // I. Stock Items with full TallyPrime <GSTDETAILS.LIST>
    const emittedItems = new Set<string>();
    for (const it of allItems) {
      const nm = String(it.item_name || '').trim();
      if (!nm) continue;
      const lower = nm.toLowerCase();
      if (emittedItems.has(lower)) continue;
      if (activePeriodMastersOnly && !referencedItems.has(lower)) continue;
      if (!activePeriodMastersOnly && Number(it.item_is_active ?? 1) === 0 && !referencedItems.has(lower)) continue;

      emittedItems.add(lower);
      stockItemCount++;
      const unitSym = normalizeUnitSymbol(it.unit_short_name);
      const gstRate = round2(Number(it.tax_rate) || 0);
      const halfRate = round2(gstRate / 2);
      const taxability = gstRate > 0 ? 'Taxable' : 'Exempt';
      const supplyType = Number(it.item_type) === 2 ? 'Services' : 'Goods';
      const hsn = String(it.item_hsn_sac_code || '').trim();
      const opQty = includeOpeningBalances ? round5(Number(it.item_stock_quantity) || 0) : 0;
      const opRate = round5(Number(it.item_purchase_unit_price) || Number(it.item_sale_unit_price) || 0);
      const opVal = includeOpeningBalances ? round2(opQty * opRate) : 0;

      masterMessages.push(`        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <STOCKITEM NAME="${escapeXml(nm)}" ACTION="Create">
            <NAME>${escapeXml(nm)}</NAME>
            <PARENT>Primary</PARENT>
            <BASEUNITS>${escapeXml(unitSym)}</BASEUNITS>
            <GSTAPPLICABLE>&#4; Applicable</GSTAPPLICABLE>
            <GSTTYPEOFSUPPLY>${supplyType}</GSTTYPEOFSUPPLY>
            <GSTDETAILS.LIST>
              <APPLICABLEFROM>${fyStart}</APPLICABLEFROM>
              <CALCULATIONTYPE>On Value</CALCULATIONTYPE>
              <HSNCODE>${escapeXml(hsn)}</HSNCODE>
              <TAXABILITY>${taxability}</TAXABILITY>
              <STATEWISEDETAILS.LIST>
                <STATENAME>&#4; Any</STATENAME>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>Central Tax</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>${halfRate}</GSTRATE>
                </RATEDETAILS.LIST>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>State Tax</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>${halfRate}</GSTRATE>
                </RATEDETAILS.LIST>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>Integrated Tax</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>${gstRate}</GSTRATE>
                </RATEDETAILS.LIST>
                <RATEDETAILS.LIST>
                  <GSTRATEDUTYHEAD>Cess</GSTRATEDUTYHEAD>
                  <GSTRATEVALUATIONTYPE>Based on Value</GSTRATEVALUATIONTYPE>
                  <GSTRATE>0</GSTRATE>
                </RATEDETAILS.LIST>
              </STATEWISEDETAILS.LIST>
            </GSTDETAILS.LIST>
            <OPENINGBALANCE>${opQty} ${escapeXml(unitSym)}</OPENINGBALANCE>
            <OPENINGRATE>${opRate}/${escapeXml(unitSym)}</OPENINGRATE>
            <OPENINGVALUE>${opVal > 0 ? -opVal : 0}</OPENINGVALUE>
            <BATCHALLOCATIONS.LIST>
              <GODOWNNAME>Main Location</GODOWNNAME>
              <BATCHNAME>Primary Batch</BATCHNAME>
              <OPENINGBALANCE>${opQty} ${escapeXml(unitSym)}</OPENINGBALANCE>
              <OPENINGVALUE>${opVal > 0 ? -opVal : 0}</OPENINGVALUE>
            </BATCHALLOCATIONS.LIST>
          </STOCKITEM>
        </TALLYMESSAGE>`);
    }
  }

  const mastersXml = wrapEnvelope(companyName, 'All Masters', masterMessages);
  const vouchersXml = wrapEnvelope(companyName, 'Vouchers', voucherMessages);
  const combinedXml = wrapEnvelope(companyName, 'All Masters and Vouchers', [
    ...masterMessages,
    ...voucherMessages,
  ]);
  const errorLogText = formatErrorLog(companyName, warnings);

  return {
    companyName,
    mastersXml,
    vouchersXml,
    combinedXml,
    warnings,
    errorLogText,
    stats: {
      units: usedUnits.size,
      ledgers: ledgerCount,
      stockItems: stockItemCount,
      vouchers: voucherMessages.length,
      vouchersByType,
      skippedCount: warnings.length,
    },
  };
}

export function writeTallySplitFilesToFolder(
  conn: SQLiteConnection,
  outputDir: string,
  options: TallyExportOptions
): {
  success: boolean;
  outputDir: string;
  masterPath: string;
  voucherPath: string;
  errorLogPath?: string;
  stats: TallyExportStats;
  warnings: TallyExportWarning[];
} {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  const built = buildTallyPrimeExport(conn, options);
  const { checkDiskSpaceForBytes, writeFileAtomic } = require('./governance-safety');
  const estimatedBytes = Math.max(
    20 * 1024 * 1024,
    Math.ceil((Buffer.byteLength(built.mastersXml, 'utf8') + Buffer.byteLength(built.vouchersXml, 'utf8')) * 2.5)
  );
  const diskCheck = checkDiskSpaceForBytes(outputDir, estimatedBytes);
  if (!diskCheck.ok) {
    throw new Error(diskCheck.error || 'Insufficient disk space for TallyPrime XML export.');
  }
  const masterPath = path.join(outputDir, 'master.xml');
  const voucherPath = path.join(outputDir, 'voucher.xml');
  writeFileAtomic(masterPath, built.mastersXml);
  writeFileAtomic(voucherPath, built.vouchersXml);

  let errorLogPath: string | undefined;
  if (built.warnings.length > 0) {
    errorLogPath = path.join(outputDir, 'tally-export-error-log.txt');
    writeFileAtomic(errorLogPath, built.errorLogText);
  }

  return {
    success: true,
    outputDir,
    masterPath,
    voucherPath,
    errorLogPath,
    stats: built.stats,
    warnings: built.warnings,
  };
}
