import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { cleanYMD, round2 } from './ledger-posting';
import { isInterStateGstSupply, resolveIndianStateCode } from '../../../src/utils/gst-calculator';
import { roundMoney } from '../../../src/utils/money';
import {
  GSTR1Report,
  Gstr1B2bItem,
  Gstr1B2clItem,
  Gstr1B2csItem,
  Gstr1CdnrItem,
  Gstr1HsnItem,
  Gstr1InvoiceItem,
  GSTR2Report,
  Gstr2B2bItem,
  GSTR3BSummary,
  EWayBillPayload,
  EInvoicePayload,
} from '../../../src/types/reports';

const GST_STANDARD_UQCS = new Set([
  'BAG', 'BAL', 'BDL', 'BKL', 'BOU', 'BOX', 'BTL', 'BUN', 'CAN', 'CBM', 'CCM',
  'CMS', 'CTN', 'DOZ', 'DRM', 'GGK', 'GMS', 'GRS', 'GYD', 'KGS', 'KLR', 'KME',
  'LTR', 'MLT', 'MTR', 'MTS', 'NOS', 'OTH', 'PAC', 'PCS', 'PRS', 'QTL', 'ROL',
  'SET', 'SQF', 'SQM', 'SQY', 'TBS', 'TGM', 'THD', 'TON', 'TUB', 'UGS', 'UNT', 'YDS',
]);

const GST_UQC_ALIASES: Record<string, string> = {
  PC: 'PCS',
  PIECE: 'PCS',
  PIECES: 'PCS',
  NO: 'NOS',
  NUM: 'NOS',
  NUMBER: 'NOS',
  NUMBERS: 'NOS',
  EA: 'PCS',
  EACH: 'PCS',
  BAGS: 'BAG',
  KG: 'KGS',
  KILO: 'KGS',
  KILOGRAM: 'KGS',
  KILOGRAMS: 'KGS',
  GM: 'GMS',
  GRAM: 'GMS',
  GRAMS: 'GMS',
  L: 'LTR',
  LT: 'LTR',
  LTRS: 'LTR',
  LITER: 'LTR',
  LITERS: 'LTR',
  LITRE: 'LTR',
  LITRES: 'LTR',
  ML: 'MLT',
  M: 'MTR',
  MT: 'TON',
  MTRS: 'MTR',
  METER: 'MTR',
  METERS: 'MTR',
  METRE: 'MTR',
  METRES: 'MTR',
  SQMTR: 'SQM',
  'SQ.M': 'SQM',
  SQFT: 'SQF',
  'SQ.FT': 'SQF',
  BOXES: 'BOX',
  BX: 'BOX',
  BOTTLE: 'BTL',
  BOTTLES: 'BTL',
  BOTTEL: 'BTL',
  CANS: 'CAN',
  CARTON: 'CTN',
  CTNS: 'CTN',
  DOZEN: 'DOZ',
  PACK: 'PAC',
  PACKS: 'PAC',
  PKT: 'PAC',
  PKTS: 'PAC',
  PACKET: 'PAC',
  ROLL: 'ROL',
  ROLLS: 'ROL',
  SETS: 'SET',
  TONS: 'TON',
  UNIT: 'UNT',
  UNITS: 'UNT',
  QUINTAL: 'QTL',
  PAIR: 'PRS',
  PAIRS: 'PRS',
  TUBE: 'TUB',
  STRIP: 'PAC',
  JAR: 'OTH',
  HUR: 'OTH',
  DAY: 'OTH',
  KMT: 'OTH',
  SER: 'OTH',
  MTQ: 'OTH',
};

export function normalizeGstUqc(rawUqc: string | null | undefined): string {
  const clean = String(rawUqc || '').trim().toUpperCase().replace(/[^A-Z.]/g, '');
  if (!clean) return 'OTH';
  if (GST_UQC_ALIASES[clean]) return GST_UQC_ALIASES[clean];
  if (GST_STANDARD_UQCS.has(clean)) return clean;
  return 'OTH';
}

export class GstComplianceRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  // Helper to get firm state code and name
  private getFirmDetails(): { gstin: string; name: string; state: string; stateCode: number; address: string; pincode: number } {
    const firm = this.getConn().prepare(`SELECT * FROM kb_firms WHERE firm_id = 1`).get() as any;
    const gstin = firm?.firm_gstin_number || firm?.firm_gstin || '29AAAAA0000A1Z5';
    const rawState = firm?.firm_state || '';
    const resolvedCode = resolveIndianStateCode(rawState, gstin);
    const stateCode = parseInt(resolvedCode, 10) || parseInt(String(gstin).substring(0, 2), 10) || 29;
    const state = rawState || '29-Karnataka';
    return {
      gstin,
      name: firm?.firm_name || 'My Business',
      state,
      stateCode,
      address: firm?.firm_address || 'Main Road',
      pincode: parseInt(firm?.firm_pincode, 10) || 560001,
    };
  }

  private isInterStateSupply(
    placeOfSupply: string | null | undefined,
    partyGstin: string | null | undefined,
    firmState: string,
    _firmStateCode: number
  ): boolean {
    return isInterStateGstSupply(firmState, placeOfSupply, partyGstin);
  }

  private splitTaxBreakdown(
    taxAmt: number,
    explicitIgst: number,
    explicitCgst: number,
    explicitSgst: number,
    isInter: boolean
  ): { igst: number; cgst: number; sgst: number } {
    const expSum = Number(explicitIgst || 0) + Number(explicitCgst || 0) + Number(explicitSgst || 0);
    if (expSum > 0.001) {
      return {
        igst: round2(explicitIgst),
        cgst: round2(explicitCgst),
        sgst: round2(explicitSgst),
      };
    }
    const tot = round2(taxAmt);
    if (tot <= 0) return { igst: 0, cgst: 0, sgst: 0 };
    if (isInter) return { igst: tot, cgst: 0, sgst: 0 };
    const cgst = round2(tot / 2);
    const sgst = round2(tot - cgst);
    return { igst: 0, cgst, sgst };
  }

  // -------------------------------------------------------------
  // 1. GSTR-1 REPORT
  // -------------------------------------------------------------

  public getGSTR1Report(startDate?: string, endDate?: string): GSTR1Report {
    const sDate = startDate ? cleanYMD(startDate) : '1970-01-01';
    const eDate = endDate ? cleanYMD(endDate) : '2099-12-31';
    const firm = this.getFirmDetails();

    // Fetch all non-deleted, non-cancelled sales (Sale Invoice 1 & POS 101)
    const salesInvoices = this.getConn()
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_type,
          t.txn_ref_number_char as invoice_number,
          SUBSTR(t.txn_date, 1, 10) as invoice_date,
          (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) as invoice_value,
          COALESCE(NULLIF(TRIM(t.txn_place_of_supply), ''), NULLIF(TRIM(n.name_state), ''), ?) as place_of_supply,
          COALESCE(t.txn_reverse_charge, 0) as reverse_charge,
          COALESCE(t.txn_tax_amount, 0.0) as txn_tax_amount,
          COALESCE(t.txn_cgst_amount, 0.0) as txn_cgst_amount,
          COALESCE(t.txn_sgst_amount, 0.0) as txn_sgst_amount,
          COALESCE(t.txn_igst_amount, 0.0) as txn_igst_amount,
          COALESCE(t.txn_cess_amount, 0.0) as txn_cess_amount,
          COALESCE(t.txn_round_off_amount, 0.0) as txn_round_off_amount,
          COALESCE(n.full_name, 'Walk-in') as party_name,
          COALESCE(n.name_gstin_number, '') as gstin
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type IN (1, 101)
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) ASC, t.txn_id ASC
      `)
      .all(firm.state, sDate, eDate) as any[];

    const lineitemsStmt = this.getConn().prepare(`
      SELECT 
        tc.tax_rate as joined_tax_rate,
        COALESCE(l.lineitem_taxable_amount, (l.quantity * l.priceperunit)) as taxable_amount,
        COALESCE(l.lineitem_tax_amount, 0.0) as tax_amount,
        COALESCE(l.lineitem_igst_amount, 0.0) as lineitem_igst_amount,
        COALESCE(l.lineitem_cgst_amount, 0.0) as lineitem_cgst_amount,
        COALESCE(l.lineitem_sgst_amount, 0.0) as lineitem_sgst_amount,
        COALESCE(l.lineitem_cess_amount, 0.0) as cess_amount
      FROM kb_lineitems l
      LEFT JOIN kb_tax_code tc ON l.lineitem_tax_id = tc.tax_code_id
      WHERE l.lineitem_txn_id = ? AND COALESCE(l.is_deleted, 0) = 0
    `);

    const b2b: Gstr1B2bItem[] = [];
    const b2cl: Gstr1B2clItem[] = [];
    const b2csMap = new Map<string, Gstr1B2csItem>();
    const invoices: Gstr1InvoiceItem[] = [];

    let totalTaxableValue = 0.0;
    let totalIgst = 0.0;
    let totalCgst = 0.0;
    let totalSgst = 0.0;
    let totalCess = 0.0;
    let totalInvoiceValue = 0.0;

    for (const inv of salesInvoices) {
      totalInvoiceValue += Number(inv.invoice_value || 0);
      const gstinClean = String(inv.gstin || '').replace(/\s+/g, '').toUpperCase();
      const hasGstin = gstinClean.length === 15;
      const isRcm = Number(inv.reverse_charge || 0) === 1;
      const isInterState = this.isInterStateSupply(inv.place_of_supply, gstinClean, firm.state, firm.stateCode);
      const lines = lineitemsStmt.all(inv.txn_id) as any[];

      const fallbackTaxable = round2(
        Math.max(
          0,
          Number(inv.invoice_value || 0) -
            Number(inv.txn_tax_amount || 0) -
            Number(inv.txn_cess_amount || 0) -
            Number(inv.txn_round_off_amount || 0)
        )
      );
      const inferredRate =
        Number(inv.txn_tax_amount || 0) > 0 && fallbackTaxable > 0
          ? Math.round((Number(inv.txn_tax_amount) / fallbackTaxable) * 1000) / 10
          : 0;

      const lineRows =
        lines.length > 0
          ? lines
          : [
              {
                joined_tax_rate: inferredRate,
                taxable_amount: fallbackTaxable,
                tax_amount: Number(inv.txn_tax_amount || 0),
                lineitem_igst_amount: Number(inv.txn_igst_amount || 0),
                lineitem_cgst_amount: Number(inv.txn_cgst_amount || 0),
                lineitem_sgst_amount: Number(inv.txn_sgst_amount || 0),
                cess_amount: Number(inv.txn_cess_amount || 0),
              },
            ];

      let invTaxable = 0.0;
      let invCgst = 0.0;
      let invSgst = 0.0;
      let invIgst = 0.0;
      let invCess = 0.0;
      let invPrimaryRate = 0;
      let invCategory: 'B2B' | 'B2CL' | 'B2CS' = hasGstin ? 'B2B' : 'B2CS';

      for (const line of lineRows) {
        const taxable = round2(line.taxable_amount);
        const taxAmt = round2(line.tax_amount);
        const isInter = Number(line.lineitem_igst_amount || 0) > 0 || isInterState;
        const split = this.splitTaxBreakdown(
          taxAmt,
          line.lineitem_igst_amount,
          line.lineitem_cgst_amount,
          line.lineitem_sgst_amount,
          isInter
        );
        let { igst, cgst, sgst } = split;
        const lineTaxSum = round2(igst + cgst + sgst);
        let taxRate =
          line.joined_tax_rate !== null && line.joined_tax_rate !== undefined
            ? Number(line.joined_tax_rate)
            : 0;
        if (taxRate <= 0 && lineTaxSum > 0.01 && taxable > 0) {
          const pct = (lineTaxSum / taxable) * 100;
          const standardSlabs = [0.25, 3, 5, 12, 18, 28, 40];
          const nearest = standardSlabs.find((s) => Math.abs(pct - s) <= 0.75);
          taxRate = nearest !== undefined ? nearest : Math.round(pct * 10) / 10;
        }
        if (taxRate <= 0 && lineTaxSum <= 0.01) {
          igst = 0;
          cgst = 0;
          sgst = 0;
        }
        const cess = round2(line.cess_amount);

        invTaxable += taxable;
        invIgst += igst;
        invCgst += cgst;
        invSgst += sgst;
        invCess += cess;
        if (taxRate >= invPrimaryRate) invPrimaryRate = taxRate;

        totalTaxableValue += taxable;
        if (!isRcm) {
          totalIgst += igst;
          totalCgst += cgst;
          totalSgst += sgst;
          totalCess += cess;
        }

        if (hasGstin) {
          invCategory = 'B2B';
          b2b.push({
            txnId: Number(inv.txn_id),
            txnType: Number(inv.txn_type || 1),
            gstin: gstinClean,
            partyName: inv.party_name,
            invoiceNumber: inv.invoice_number || `INV-${inv.txn_id}`,
            invoiceDate: inv.invoice_date,
            invoiceValue: round2(inv.invoice_value),
            placeOfSupply: inv.place_of_supply,
            reverseCharge: isRcm,
            taxRate,
            taxableValue: taxable,
            igst,
            cgst,
            sgst,
            cess,
          });
        } else if (isInter && Number(inv.invoice_value || 0) > 100000) {
          invCategory = 'B2CL';
          b2cl.push({
            txnId: Number(inv.txn_id),
            txnType: Number(inv.txn_type || 1),
            invoiceNumber: inv.invoice_number || `INV-${inv.txn_id}`,
            invoiceDate: inv.invoice_date,
            invoiceValue: round2(inv.invoice_value),
            placeOfSupply: inv.place_of_supply,
            taxRate,
            taxableValue: taxable,
            igst,
            cess,
          });
        } else {
          const key = `${inv.place_of_supply}_${taxRate}`;
          if (!b2csMap.has(key)) {
            b2csMap.set(key, {
              placeOfSupply: inv.place_of_supply,
              taxRate,
              taxableValue: 0.0,
              igst: 0.0,
              cgst: 0.0,
              sgst: 0.0,
              cess: 0.0,
            });
          }
          const item = b2csMap.get(key)!;
          item.taxableValue += taxable;
          item.igst += igst;
          item.cgst += cgst;
          item.sgst += sgst;
          item.cess += cess;
        }
      }

      invoices.push({
        txnId: Number(inv.txn_id),
        txnType: Number(inv.txn_type || 1),
        invoiceNumber: inv.invoice_number || `INV-${inv.txn_id}`,
        invoiceDate: inv.invoice_date,
        partyName: inv.party_name || 'Walk-in',
        gstin: gstinClean,
        placeOfSupply: inv.place_of_supply,
        category: invCategory,
        taxRate: invPrimaryRate,
        taxableValue: round2(invTaxable),
        cgst: round2(invCgst),
        sgst: round2(invSgst),
        igst: round2(invIgst),
        cess: round2(invCess),
        invoiceValue: round2(inv.invoice_value),
      });
    }

    const b2cs: Gstr1B2csItem[] = Array.from(b2csMap.values()).map((b) => ({
      placeOfSupply: b.placeOfSupply,
      taxRate: b.taxRate,
      taxableValue: round2(b.taxableValue),
      igst: round2(b.igst),
      cgst: round2(b.cgst),
      sgst: round2(b.sgst),
      cess: round2(b.cess),
    }));

    // Credit / Debit Notes (txn_type = 21 for Sale Returns / Credit Notes)
    const returns = this.getConn()
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_ref_number_char as note_number,
          SUBSTR(t.txn_date, 1, 10) as note_date,
          (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) as note_value,
          COALESCE(t.txn_tax_amount, 0.0) as txn_tax_amount,
          COALESCE(t.txn_cgst_amount, 0.0) as txn_cgst_amount,
          COALESCE(t.txn_sgst_amount, 0.0) as txn_sgst_amount,
          COALESCE(t.txn_igst_amount, 0.0) as txn_igst_amount,
          COALESCE(t.txn_cess_amount, 0.0) as txn_cess_amount,
          COALESCE(t.txn_round_off_amount, 0.0) as txn_round_off_amount,
          (SELECT COALESCE(SUM(l.lineitem_taxable_amount), 0.0) FROM kb_lineitems l WHERE l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0) as lines_taxable_sum,
          COALESCE(NULLIF(TRIM(t.txn_place_of_supply), ''), NULLIF(TRIM(n.name_state), ''), ?) as place_of_supply,
          COALESCE(n.full_name, 'Customer') as party_name,
          COALESCE(n.name_gstin_number, '') as gstin
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type = 21
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) ASC, t.txn_id ASC
      `)
      .all(firm.state, sDate, eDate) as any[];

    const cdnr: Gstr1CdnrItem[] = [];
    for (const r of returns) {
      const noteVal = round2(r.note_value);
      const linesTaxable = round2(r.lines_taxable_sum);
      const taxableVal =
        linesTaxable > 0
          ? linesTaxable
          : round2(
              Math.max(
                0,
                noteVal -
                  Number(r.txn_tax_amount || 0) -
                  Number(r.txn_cess_amount || 0) -
                  Number(r.txn_round_off_amount || 0)
              )
            );
      const gstinClean = String(r.gstin || '').trim().toUpperCase();
      const isInter = this.isInterStateSupply(r.place_of_supply, gstinClean, firm.state, firm.stateCode);
      const { igst, cgst, sgst } = this.splitTaxBreakdown(
        Number(r.txn_tax_amount || 0),
        Number(r.txn_igst_amount || 0),
        Number(r.txn_cgst_amount || 0),
        Number(r.txn_sgst_amount || 0),
        isInter
      );
      const cess = round2(r.txn_cess_amount);

      // Subtract Credit Notes from net Outward GSTR-1 summary totals
      totalInvoiceValue -= noteVal;
      totalTaxableValue -= taxableVal;
      totalIgst -= igst;
      totalCgst -= cgst;
      totalSgst -= sgst;
      totalCess -= cess;

      cdnr.push({
        gstin: gstinClean,
        partyName: r.party_name,
        noteType: 'C',
        noteNumber: r.note_number || `CR-${r.txn_id}`,
        noteDate: r.note_date,
        origInvoiceNumber: '',
        origInvoiceDate: '',
        noteValue: noteVal,
        taxableValue: taxableVal,
        igst,
        cgst,
        sgst,
        cess,
      });
    }

    // Table 12: HSN Summary (per-line computation supporting legacy rows, inter-state, non-master items & sale returns)
    const rawHsnLines = this.getConn()
      .prepare(`
        SELECT 
          t.txn_type,
          COALESCE(NULLIF(TRIM(l.lineitem_hsn_sac_code), ''), NULLIF(TRIM(i.item_hsn_sac_code), ''), '9999') as hsn_code,
          COALESCE(i.item_name, l.item_name, 'Item') as description,
          COALESCE(u.unit_short_name, 'PCS') as uqc,
          COALESCE(l.quantity, 0.0) as qty,
          COALESCE(l.total_amount, 0.0) as line_total,
          COALESCE(l.lineitem_taxable_amount, l.quantity * l.priceperunit, 0.0) as taxable_val,
          COALESCE(l.lineitem_tax_amount, 0.0) as tax_amount,
          COALESCE(l.lineitem_igst_amount, 0.0) as igst,
          COALESCE(l.lineitem_cgst_amount, 0.0) as cgst,
          COALESCE(l.lineitem_sgst_amount, 0.0) as sgst,
          COALESCE(l.lineitem_cess_amount, 0.0) as cess,
          COALESCE(NULLIF(TRIM(t.txn_place_of_supply), ''), NULLIF(TRIM(n.name_state), ''), ?) as place_of_supply,
          COALESCE(n.name_gstin_number, '') as party_gstin
        FROM kb_lineitems l
        JOIN kb_transactions t ON l.lineitem_txn_id = t.txn_id
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_units u ON COALESCE(l.lineitem_unit_id, i.base_unit_id) = u.unit_id
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_type IN (1, 101, 21)
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND COALESCE(l.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .all(firm.state, sDate, eDate) as any[];

    const hsnMap = new Map<string, Gstr1HsnItem>();
    for (const h of rawHsnLines) {
      const sign = h.txn_type === 21 ? -1 : 1;
      const isInter =
        Number(h.igst || 0) > 0 ||
        this.isInterStateSupply(h.place_of_supply, h.party_gstin, firm.state, firm.stateCode);
      const { igst, cgst, sgst } = this.splitTaxBreakdown(
        Number(h.tax_amount || 0),
        Number(h.igst || 0),
        Number(h.cgst || 0),
        Number(h.sgst || 0),
        isInter
      );
      const normalizedUqc = normalizeGstUqc(h.uqc);
      const key = `${h.hsn_code}||${h.description}||${normalizedUqc}`;
      if (!hsnMap.has(key)) {
        hsnMap.set(key, {
          hsnCode: h.hsn_code,
          description: h.description,
          uqc: normalizedUqc,
          totalQty: 0,
          totalValue: 0,
          taxableValue: 0,
          igst: 0,
          cgst: 0,
          sgst: 0,
          cess: 0,
        });
      }
      const bucket = hsnMap.get(key)!;
      bucket.totalQty = round2(bucket.totalQty + sign * Number(h.qty || 0));
      bucket.totalValue = round2(bucket.totalValue + sign * Number(h.line_total || 0));
      bucket.taxableValue = round2(bucket.taxableValue + sign * Number(h.taxable_val || 0));
      bucket.igst = round2(bucket.igst + sign * igst);
      bucket.cgst = round2(bucket.cgst + sign * cgst);
      bucket.sgst = round2(bucket.sgst + sign * sgst);
      bucket.cess = round2(bucket.cess + sign * Number(h.cess || 0));
    }
    const hsnSummary: Gstr1HsnItem[] = Array.from(hsnMap.values()).sort((a, b) =>
      a.hsnCode.localeCompare(b.hsnCode)
    );

    const netIgst = round2(Math.max(0, totalIgst));
    const netCgst = round2(Math.max(0, totalCgst));
    const netSgst = round2(Math.max(0, totalSgst));
    const netCess = round2(Math.max(0, totalCess));
    const totalTax = round2(netIgst + netCgst + netSgst + netCess);

    return {
      startDate: sDate,
      endDate: eDate,
      summary: {
        totalInvoices: salesInvoices.length,
        totalTaxableValue: round2(Math.max(0, totalTaxableValue)),
        totalIgst: netIgst,
        totalCgst: netCgst,
        totalSgst: netSgst,
        totalCess: netCess,
        totalTax,
        totalInvoiceValue: round2(Math.max(0, totalInvoiceValue)),
      },
      invoices,
      b2b,
      b2cl,
      b2cs,
      cdnr,
      hsnSummary,
    };
  }

  // -------------------------------------------------------------
  // 2. GSTR-2 REPORT
  // -------------------------------------------------------------

  public getGSTR2Report(startDate?: string, endDate?: string): GSTR2Report {
    const sDate = startDate ? cleanYMD(startDate) : '1970-01-01';
    const eDate = endDate ? cleanYMD(endDate) : '2099-12-31';
    const firm = this.getFirmDetails();

    const purchaseBills = this.getConn()
      .prepare(`
        SELECT 
          t.txn_id,
          t.txn_type,
          t.txn_ref_number_char as bill_number,
          SUBSTR(t.txn_date, 1, 10) as bill_date,
          (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) as bill_value,
          COALESCE(t.txn_tax_amount, 0.0) as txn_tax_amount,
          COALESCE(t.txn_cgst_amount, 0.0) as txn_cgst_amount,
          COALESCE(t.txn_sgst_amount, 0.0) as txn_sgst_amount,
          COALESCE(t.txn_igst_amount, 0.0) as txn_igst_amount,
          COALESCE(t.txn_cess_amount, 0.0) as txn_cess_amount,
          COALESCE(t.txn_round_off_amount, 0.0) as txn_round_off_amount,
          (SELECT COALESCE(SUM(l.lineitem_taxable_amount), 0.0) FROM kb_lineitems l WHERE l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0) as lines_taxable_sum,
          COALESCE(t.txn_itc_applicable, 1) as txn_itc_applicable,
          COALESCE(t.txn_reverse_charge, 0) as txn_reverse_charge,
          COALESCE(NULLIF(TRIM(t.txn_place_of_supply), ''), NULLIF(TRIM(n.name_state), ''), ?) as place_of_supply,
          COALESCE(n.full_name, CASE WHEN t.txn_type = 7 THEN 'Direct Expense' ELSE 'Supplier' END) as supplier_name,
          COALESCE(n.name_gstin_number, '') as supplier_gstin
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE ((t.txn_type IN (2, 23)) OR (t.txn_type = 7 AND COALESCE(t.txn_tax_amount, 0) > 0))
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
        ORDER BY DATE(SUBSTR(t.txn_date, 1, 10)) ASC, t.txn_id ASC
      `)
      .all(firm.state, sDate, eDate) as any[];

    let totalTaxableValue = 0.0;
    let totalIgst = 0.0;
    let totalCgst = 0.0;
    let totalSgst = 0.0;
    let totalCess = 0.0;
    let totalBillValue = 0.0;
    let totalEligibleItc = 0.0;
    let totalIneligibleItc = 0.0;

    const b2bPurchases: Gstr2B2bItem[] = purchaseBills.map((b) => {
      const sign = b.txn_type === 23 ? -1 : 1;
      const isInter = this.isInterStateSupply(b.place_of_supply, b.supplier_gstin, firm.state, firm.stateCode);
      const billVal = round2(b.bill_value);
      const tax = round2(b.txn_tax_amount);
      const cess = round2(b.txn_cess_amount);
      const linesTaxable = round2(b.lines_taxable_sum);
      const taxableVal =
        linesTaxable > 0
          ? linesTaxable
          : round2(Math.max(0, billVal - tax - cess - Number(b.txn_round_off_amount || 0)));
      const { igst, cgst, sgst } = this.splitTaxBreakdown(
        tax,
        Number(b.txn_igst_amount || 0),
        Number(b.txn_cgst_amount || 0),
        Number(b.txn_sgst_amount || 0),
        isInter
      );
      const isEligible = Number(b.txn_itc_applicable) === 1;

      totalBillValue += sign * billVal;
      totalTaxableValue += sign * taxableVal;
      totalIgst += sign * igst;
      totalCgst += sign * cgst;
      totalSgst += sign * sgst;
      totalCess += sign * cess;

      const totalLineTax = round2(igst + cgst + sgst + cess);
      if (isEligible) {
        totalEligibleItc += sign * totalLineTax;
      } else {
        totalIneligibleItc += sign * totalLineTax;
      }

      return {
        txnId: Number(b.txn_id),
        txnType: Number(b.txn_type || 2),
        supplierGstin: b.supplier_gstin,
        supplierName: b.supplier_name,
        billNumber: b.bill_number || `BILL-${b.txn_id}`,
        billDate: b.bill_date,
        billValue: round2(sign * billVal),
        taxableValue: round2(sign * taxableVal),
        igst: round2(sign * igst),
        cgst: round2(sign * cgst),
        sgst: round2(sign * sgst),
        cess: round2(sign * cess),
        itcEligibility: isEligible ? 'ELIGIBLE' : 'INELIGIBLE',
      };
    });

    const netIgst = round2(Math.max(0, totalIgst));
    const netCgst = round2(Math.max(0, totalCgst));
    const netSgst = round2(Math.max(0, totalSgst));
    const netCess = round2(Math.max(0, totalCess));
    const totalTax = round2(netIgst + netCgst + netSgst + netCess);

    return {
      startDate: sDate,
      endDate: eDate,
      summary: {
        totalBills: purchaseBills.length,
        totalTaxableValue: round2(Math.max(0, totalTaxableValue)),
        totalIgst: netIgst,
        totalCgst: netCgst,
        totalSgst: netSgst,
        totalCess: netCess,
        totalTax,
        totalBillValue: round2(Math.max(0, totalBillValue)),
        totalEligibleItc: round2(Math.max(0, totalEligibleItc)),
        totalIneligibleItc: round2(Math.max(0, totalIneligibleItc)),
      },
      b2bPurchases,
    };
  }

  // -------------------------------------------------------------
  // 3. GSTR-3B SUMMARY
  // -------------------------------------------------------------

  public getGSTR3BSummary(startDate?: string, endDate?: string): GSTR3BSummary {
    const sDate = startDate ? cleanYMD(startDate) : '1970-01-01';
    const eDate = endDate ? cleanYMD(endDate) : '2099-12-31';
    const gstr1 = this.getGSTR1Report(sDate, eDate);
    const firm = this.getFirmDetails();

    // Table 3.1: Outward Supplies (net of Credit Notes & excluding outward RCM)
    const taxableOutward = {
      taxableValue: gstr1.summary.totalTaxableValue,
      igst: gstr1.summary.totalIgst,
      cgst: gstr1.summary.totalCgst,
      sgst: gstr1.summary.totalSgst,
      cess: gstr1.summary.totalCess,
    };

    const zeroRated = { taxableValue: 0.0, igst: 0.0, cess: 0.0 };
    const nilRatedExempt = { taxableValue: 0.0 };

    // Query Inward Purchases (2), Debit Notes (23), and Expenses (7) for RCM & Ineligible split
    const inwardRows = this.getConn()
      .prepare(`
        SELECT 
          t.txn_type,
          (CASE WHEN t.txn_total_amount > 0 THEN t.txn_total_amount ELSE (t.txn_cash_amount + t.txn_balance_amount) END) as total_val,
          COALESCE(t.txn_tax_amount, 0.0) as txn_tax_amount,
          COALESCE(t.txn_cgst_amount, 0.0) as txn_cgst_amount,
          COALESCE(t.txn_sgst_amount, 0.0) as txn_sgst_amount,
          COALESCE(t.txn_igst_amount, 0.0) as txn_igst_amount,
          COALESCE(t.txn_cess_amount, 0.0) as txn_cess_amount,
          COALESCE(t.txn_round_off_amount, 0.0) as txn_round_off_amount,
          (SELECT COALESCE(SUM(l.lineitem_taxable_amount), 0.0) FROM kb_lineitems l WHERE l.lineitem_txn_id = t.txn_id AND COALESCE(l.is_deleted, 0) = 0) as lines_taxable_sum,
          COALESCE(t.txn_itc_applicable, 1) as txn_itc_applicable,
          COALESCE(t.txn_reverse_charge, 0) as txn_reverse_charge,
          COALESCE(NULLIF(TRIM(t.txn_place_of_supply), ''), NULLIF(TRIM(n.name_state), ''), ?) as place_of_supply,
          COALESCE(n.name_gstin_number, '') as supplier_gstin
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE ((t.txn_type IN (2, 23)) OR (t.txn_type = 7 AND COALESCE(t.txn_tax_amount, 0) > 0))
          AND t.txn_status != 4
          AND COALESCE(t.is_deleted, 0) = 0
          AND DATE(SUBSTR(t.txn_date, 1, 10)) BETWEEN DATE(?) AND DATE(?)
      `)
      .all(firm.state, sDate, eDate) as any[];

    let rcmTaxable = 0;
    let rcmIgst = 0;
    let rcmCgst = 0;
    let rcmSgst = 0;
    let rcmCess = 0;

    let otherItcIgst = 0;
    let otherItcCgst = 0;
    let otherItcSgst = 0;
    let otherItcCess = 0;

    let blockedIgst = 0;
    let blockedCgst = 0;
    let blockedSgst = 0;
    let blockedCess = 0;

    for (const r of inwardRows) {
      const sign = r.txn_type === 23 ? -1 : 1;
      const isInter = this.isInterStateSupply(r.place_of_supply, r.supplier_gstin, firm.state, firm.stateCode);
      const totVal = round2(r.total_val);
      const taxAmt = round2(r.txn_tax_amount);
      const cess = round2(r.txn_cess_amount);
      const linesTaxable = round2(r.lines_taxable_sum);
      const taxableVal =
        linesTaxable > 0
          ? linesTaxable
          : round2(Math.max(0, totVal - taxAmt - cess - Number(r.txn_round_off_amount || 0)));
      const { igst, cgst, sgst } = this.splitTaxBreakdown(
        taxAmt,
        Number(r.txn_igst_amount || 0),
        Number(r.txn_cgst_amount || 0),
        Number(r.txn_sgst_amount || 0),
        isInter
      );
      const isRcm = Number(r.txn_reverse_charge || 0) === 1;
      const isEligible = Number(r.txn_itc_applicable) === 1;

      if (isRcm) {
        rcmTaxable += sign * taxableVal;
        rcmIgst += sign * igst;
        rcmCgst += sign * cgst;
        rcmSgst += sign * sgst;
        rcmCess += sign * cess;
      } else if (isEligible) {
        otherItcIgst += sign * igst;
        otherItcCgst += sign * cgst;
        otherItcSgst += sign * sgst;
        otherItcCess += sign * cess;
      } else {
        blockedIgst += sign * igst;
        blockedCgst += sign * cgst;
        blockedSgst += sign * sgst;
        blockedCess += sign * cess;
      }
    }

    const inwardRcm = {
      taxableValue: round2(Math.max(0, rcmTaxable)),
      igst: round2(Math.max(0, rcmIgst)),
      cgst: round2(Math.max(0, rcmCgst)),
      sgst: round2(Math.max(0, rcmSgst)),
      cess: round2(Math.max(0, rcmCess)),
    };

    const allOtherItc = {
      igst: round2(Math.max(0, otherItcIgst)),
      cgst: round2(Math.max(0, otherItcCgst)),
      sgst: round2(Math.max(0, otherItcSgst)),
      cess: round2(Math.max(0, otherItcCess)),
    };

    const inwardRcmItc = {
      igst: inwardRcm.igst,
      cgst: inwardRcm.cgst,
      sgst: inwardRcm.sgst,
      cess: inwardRcm.cess,
    };

    const itcReversedOrBlocked = {
      igst: round2(Math.max(0, blockedIgst)),
      cgst: round2(Math.max(0, blockedCgst)),
      sgst: round2(Math.max(0, blockedSgst)),
      cess: round2(Math.max(0, blockedCess)),
    };

    const netItcAvailable = {
      igst: round2(allOtherItc.igst + inwardRcmItc.igst),
      cgst: round2(allOtherItc.cgst + inwardRcmItc.cgst),
      sgst: round2(allOtherItc.sgst + inwardRcmItc.sgst),
      cess: round2(allOtherItc.cess + inwardRcmItc.cess),
    };

    // Table 6.1: Outward + Inward RCM Tax Payable vs Net ITC
    const totalTaxPayable = {
      igst: round2(taxableOutward.igst + inwardRcm.igst),
      cgst: round2(taxableOutward.cgst + inwardRcm.cgst),
      sgst: round2(taxableOutward.sgst + inwardRcm.sgst),
      cess: round2(taxableOutward.cess + inwardRcm.cess),
    };

    const paidThroughItc = {
      igst: round2(Math.min(totalTaxPayable.igst, netItcAvailable.igst)),
      cgst: round2(Math.min(totalTaxPayable.cgst, netItcAvailable.cgst)),
      sgst: round2(Math.min(totalTaxPayable.sgst, netItcAvailable.sgst)),
      cess: round2(Math.min(totalTaxPayable.cess, netItcAvailable.cess)),
    };

    const taxPayableInCash = {
      igst: round2(Math.max(0, totalTaxPayable.igst - paidThroughItc.igst)),
      cgst: round2(Math.max(0, totalTaxPayable.cgst - paidThroughItc.cgst)),
      sgst: round2(Math.max(0, totalTaxPayable.sgst - paidThroughItc.sgst)),
      cess: round2(Math.max(0, totalTaxPayable.cess - paidThroughItc.cess)),
    };

    return {
      startDate: sDate,
      endDate: eDate,
      table31_outwardSupplies: {
        taxableOutward,
        zeroRated,
        nilRatedExempt,
        inwardRcm,
      },
      table4_eligibleItc: {
        itcAvailable: {
          allOtherItc,
          inwardRcmItc,
        },
        itcReversedOrBlocked,
        netItcAvailable,
      },
      table61_paymentOfTax: {
        totalTaxPayable,
        paidThroughItc,
        taxPayableInCash,
      },
    };
  }

  // -------------------------------------------------------------
  // 4. NIC E-WAY BILL & E-INVOICE PAYLOAD GENERATION
  // -------------------------------------------------------------

  public generateEWayBillJson(txnId: number): EWayBillPayload {
    const txn = this.getConn()
      .prepare(`
        SELECT 
          t.*,
          COALESCE(n.full_name, 'Customer') as party_name,
          COALESCE(n.name_gstin_number, '') as party_gstin,
          COALESCE(n.address, '') as party_address,
          COALESCE(n.pincode, '560001') as party_pincode,
          COALESCE(t.txn_place_of_supply, 'Karnataka') as place_of_supply
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_id = ? AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
      `)
      .get(txnId) as any;

    if (!txn) {
      throw new Error(`Transaction ${txnId} not found.`);
    }

    const firm = this.getFirmDetails();
    const toGstin = txn.party_gstin || 'URP';
    const toStateCode = parseInt(toGstin.substring(0, 2), 10) || firm.stateCode;
    const invInter = this.isInterStateSupply(txn.place_of_supply, toGstin, firm.state, firm.stateCode);

    const lineitems = this.getConn()
      .prepare(`
        SELECT 
          l.*,
          COALESCE(i.item_name, l.item_name, 'Item') as item_name,
          COALESCE(NULLIF(TRIM(l.lineitem_hsn_sac_code), ''), NULLIF(TRIM(i.item_hsn_sac_code), ''), '9999') as item_hsn,
          COALESCE(u.unit_short_name, 'PCS') as unit_name,
          COALESCE(tc.tax_rate, 0.0) as lineitem_tax_rate,
          COALESCE(l.lineitem_igst_amount, 0.0) as lineitem_igst_amount,
          COALESCE(l.lineitem_cgst_amount, 0.0) as lineitem_cgst_amount,
          COALESCE(l.lineitem_sgst_amount, 0.0) as lineitem_sgst_amount
        FROM kb_lineitems l
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_units u ON COALESCE(l.lineitem_unit_id, i.base_unit_id) = u.unit_id
        LEFT JOIN kb_tax_code tc ON l.lineitem_tax_id = tc.tax_code_id
        WHERE l.lineitem_txn_id = ? AND COALESCE(l.is_deleted, 0) = 0
      `)
      .all(txnId) as any[];

    let totTaxable = 0.0;
    let totCgst = 0.0;
    let totSgst = 0.0;
    let totIgst = 0.0;
    let totCess = 0.0;

    const itemList = lineitems.map((line, idx) => {
      const isInter = Number(line.lineitem_igst_amount || 0) > 0 || invInter;
      const rate = line.lineitem_tax_rate || 0;
      const tax = line.lineitem_tax_amount || 0;
      const cess = line.lineitem_cess_amount || 0;
      const { igst: igstVal, cgst: cgstVal, sgst: sgstVal } = this.splitTaxBreakdown(
        tax,
        line.lineitem_igst_amount,
        line.lineitem_cgst_amount,
        line.lineitem_sgst_amount,
        isInter
      );

      totTaxable += line.lineitem_taxable_amount;
      totCgst += cgstVal;
      totSgst += sgstVal;
      totIgst += igstVal;
      totCess += cess;

      return {
        itemNo: idx + 1,
        productName: line.item_name,
        productDesc: line.item_name,
        hsnCode: parseInt(line.item_hsn, 10) || 9999,
        quantity: line.quantity,
        qtyUnit: line.unit_name,
        taxableAmount: round2(line.lineitem_taxable_amount),
        cgstRate: !isInter ? rate / 2 : 0,
        sgstRate: !isInter ? rate / 2 : 0,
        igstRate: isInter ? rate : 0,
        cessRate: 0,
      };
    });

    const totInvVal = round2(txn.txn_total_amount > 0 ? txn.txn_total_amount : txn.txn_cash_amount + txn.txn_balance_amount);

    return {
      supplyType: 'O', // Outward
      subSupplyType: '1', // Supply
      docType: 'INV',
      docNo: txn.txn_ref_number_char || `INV-${txn.txn_id}`,
      docDate: cleanYMD(txn.txn_date).split('-').reverse().join('/'),
      fromGstin: firm.gstin,
      fromTrdName: firm.name,
      fromAddr1: firm.address,
      fromPlace: firm.state,
      fromPincode: firm.pincode,
      fromStateCode: firm.stateCode,
      toGstin,
      toTrdName: txn.party_name,
      toAddr1: txn.party_address || txn.place_of_supply,
      toPlace: txn.place_of_supply,
      toPincode: parseInt(txn.party_pincode, 10) || firm.pincode,
      toStateCode,
      totalValue: roundMoney(totTaxable),
      cgstValue: roundMoney(totCgst),
      sgstValue: roundMoney(totSgst),
      igstValue: roundMoney(totIgst),
      cessValue: roundMoney(totCess),
      totInvValue: totInvVal,
      transporterId: txn.transporter_id || '',
      transporterName: txn.transporter_name || '',
      transMode: txn.transport_mode || '1',
      distance: txn.transport_distance_km || 50,
      vehicleNo: txn.vehicle_number || '',
      itemList,
    };
  }

  public generateEInvoiceIrnPayload(txnId: number): EInvoicePayload {
    const txn = this.getConn()
      .prepare(`
        SELECT 
          t.*,
          COALESCE(n.full_name, 'Customer') as party_name,
          COALESCE(n.name_gstin_number, '') as party_gstin,
          COALESCE(n.address, '') as party_address,
          COALESCE(n.pincode, '560001') as party_pincode,
          COALESCE(t.txn_place_of_supply, 'Karnataka') as place_of_supply
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        WHERE t.txn_id = ? AND t.txn_status != 4 AND COALESCE(t.is_deleted, 0) = 0
      `)
      .get(txnId) as any;

    if (!txn) {
      throw new Error(`Transaction ${txnId} not found.`);
    }

    const firm = this.getFirmDetails();
    const toGstin = txn.party_gstin || '29BBBBB0000B1Z6';
    const toStateCodeStr = toGstin.substring(0, 2);
    const invInter = this.isInterStateSupply(txn.place_of_supply, toGstin, firm.state, firm.stateCode);

    const lineitems = this.getConn()
      .prepare(`
        SELECT 
          l.*,
          COALESCE(i.item_name, l.item_name, 'Item') as item_name,
          COALESCE(NULLIF(TRIM(l.lineitem_hsn_sac_code), ''), NULLIF(TRIM(i.item_hsn_sac_code), ''), '9999') as item_hsn,
          COALESCE(u.unit_short_name, 'PCS') as unit_name,
          COALESCE(tc.tax_rate, 0.0) as lineitem_tax_rate,
          COALESCE(l.lineitem_igst_amount, 0.0) as lineitem_igst_amount,
          COALESCE(l.lineitem_cgst_amount, 0.0) as lineitem_cgst_amount,
          COALESCE(l.lineitem_sgst_amount, 0.0) as lineitem_sgst_amount
        FROM kb_lineitems l
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_units u ON COALESCE(l.lineitem_unit_id, i.base_unit_id) = u.unit_id
        LEFT JOIN kb_tax_code tc ON l.lineitem_tax_id = tc.tax_code_id
        WHERE l.lineitem_txn_id = ? AND COALESCE(l.is_deleted, 0) = 0
      `)
      .all(txnId) as any[];

    let assVal = 0.0;
    let cgstVal = 0.0;
    let sgstVal = 0.0;
    let igstVal = 0.0;
    let cesVal = 0.0;

    const ItemList = lineitems.map((line, idx) => {
      const isInter = Number(line.lineitem_igst_amount || 0) > 0 || invInter;
      const rate = line.lineitem_tax_rate || 0;
      const tax = line.lineitem_tax_amount || 0;
      const cess = line.lineitem_cess_amount || 0;
      const { igst, cgst, sgst } = this.splitTaxBreakdown(
        tax,
        line.lineitem_igst_amount,
        line.lineitem_cgst_amount,
        line.lineitem_sgst_amount,
        isInter
      );

      assVal += line.lineitem_taxable_amount;
      cgstVal += cgst;
      sgstVal += sgst;
      igstVal += igst;
      cesVal += cess;

      return {
        SlNo: `${idx + 1}`,
        PrdDesc: line.item_name,
        IsServc: 'N',
        HsnCd: line.item_hsn,
        Qty: line.quantity,
        Unit: line.unit_name,
        UnitPrice: line.priceperunit,
        TotAmt: line.total_amount,
        Discount: line.lineitem_discount_amount || 0,
        AssAmt: line.lineitem_taxable_amount,
        GstRt: rate,
        IgstAmt: round2(igst),
        CgstAmt: round2(cgst),
        SgstAmt: round2(sgst),
        CesAmt: round2(cess),
        TotItemVal: round2(line.total_amount),
      };
    });

    const totInvVal = round2(txn.txn_total_amount > 0 ? txn.txn_total_amount : txn.txn_cash_amount + txn.txn_balance_amount);

    return {
      Version: '1.1',
      TranDtls: {
        TaxSch: 'GST',
        SupTyp: 'B2B',
        RegRev: txn.txn_reverse_charge === 1 ? 'Y' : 'N',
      },
      DocDtls: {
        Typ: 'INV',
        No: txn.txn_ref_number_char || `INV-${txn.txn_id}`,
        Dt: cleanYMD(txn.txn_date).split('-').reverse().join('/'),
      },
      SellerDtls: {
        Gstin: firm.gstin,
        LglNm: firm.name,
        TrdNm: firm.name,
        Addr1: firm.address,
        Loc: firm.state,
        Pin: firm.pincode,
        Stcd: firm.stateCode.toString().padStart(2, '0'),
      },
      BuyerDtls: {
        Gstin: toGstin,
        LglNm: txn.party_name,
        TrdNm: txn.party_name,
        Pos: toStateCodeStr,
        Addr1: txn.party_address || txn.place_of_supply,
        Loc: txn.place_of_supply,
        Pin: parseInt(txn.party_pincode, 10) || firm.pincode,
        Stcd: toStateCodeStr,
      },
      ValDtls: {
        AssVal: roundMoney(assVal),
        CgstVal: roundMoney(cgstVal),
        SgstVal: roundMoney(sgstVal),
        IgstVal: roundMoney(igstVal),
        CesVal: roundMoney(cesVal),
        RndOffAmt: txn.txn_round_off_amount || 0,
        TotInvVal: totInvVal,
      },
      ItemList,
    };
  }

  public updateEWayBillDetails(
    txnId: number,
    details: {
      ewayBillNumber: string;
      ewayBillDate: string;
      vehicleNumber?: string;
      transporterId?: string;
      transporterName?: string;
      distanceKm?: number;
      transportMode?: string;
    }
  ): { success: boolean } {
    this.getConn()
      .prepare(`
        UPDATE kb_transactions 
        SET 
          txn_eway_bill_number = ?,
          txn_eway_bill_date = ?,
          vehicle_number = COALESCE(?, vehicle_number),
          transporter_id = COALESCE(?, transporter_id),
          transporter_name = COALESCE(?, transporter_name),
          transport_distance_km = COALESCE(?, transport_distance_km),
          transport_mode = COALESCE(?, transport_mode),
          txn_date_modified = CURRENT_TIMESTAMP
        WHERE txn_id = ?
      `)
      .run(
        details.ewayBillNumber,
        details.ewayBillDate,
        details.vehicleNumber || null,
        details.transporterId || null,
        details.transporterName || null,
        details.distanceKm || null,
        details.transportMode || null,
        txnId
      );

    return { success: true };
  }

  public updateEInvoiceDetails(
    txnId: number,
    details: {
      irnNumber: string;
      ackNumber: string;
      ackDate: string;
      signedQrCode?: string;
    }
  ): { success: boolean } {
    this.getConn()
      .prepare(`
        UPDATE kb_transactions 
        SET 
          txn_irn_number = ?,
          txn_ack_number = ?,
          txn_ack_date = ?,
          txn_einvoice_qr = COALESCE(?, txn_einvoice_qr),
          txn_date_modified = CURRENT_TIMESTAMP
        WHERE txn_id = ?
      `)
      .run(
        details.irnNumber,
        details.ackNumber,
        details.ackDate,
        details.signedQrCode || null,
        txnId
      );

    return { success: true };
  }
}
