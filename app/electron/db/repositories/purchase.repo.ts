import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { z } from 'zod';
import {
  CreatePurchaseTransactionInput,
  CreatePurchaseTransactionSchema,
  PurchaseFilter,
  PurchaseSummaryStats,
  PurchaseTransaction,
  PurchaseLineItem,
  TXN_STATUS_CANCELLED,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../../../src/types/purchase';
import { calculateInvoice, isInterStateGstSupply, round2 } from '../../../src/utils/gst-calculator';
import { SERIAL_STATUS_IN_STOCK, SERIAL_STATUS_RETURNED } from '../../../src/types/inventory';
import { applyBatchStockDelta, applyWarehouseStockDelta, getPrimaryStoreId } from './stock-sync';
import { SettingsRepository } from './settings.repo';
import { SQL_BILL_BALANCE_DUE, SQL_BILL_SETTLED_AMOUNT, SQL_TXN_TOTAL } from '../accounting-metrics';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { logVoucherAudit } from '../audit-log';
import { assertPeriodNotLocked } from '../period-lock';
import { recordTransactionGraphLazy } from './sync-hook';
import { ensureVoucherSequenceCurrent, resolveUniqueVoucherNumber } from './voucher-number';
import {
  deleteJournalsByTxnId,
  postBalancedJournal,
  resolveStandardCoaId,
  todayLocalYMD,
  round2 as round2Ledger,
} from './ledger-posting';

export class PurchaseRepository {
  private db?: SQLiteConnection;

  constructor(db?: SQLiteConnection) {
    this.db = db;
  }

  private getConn(): SQLiteConnection {
    return this.db || getDatabaseConnection();
  }

  private resolveSettlementAccountId(
    conn: SQLiteConnection,
    payType: number,
    explicitBankId?: number | null
  ): number | null {
    if (payType === 1) return 1;
    if (explicitBankId && explicitBankId > 1) return explicitBankId;
    const bankCols = conn.prepare('PRAGMA table_info(kb_bank_accounts)').all() as any[];
    const hasDeleted = bankCols.some((c) => c.name === 'is_deleted');
    const row = conn
      .prepare(
        `SELECT account_id FROM kb_bank_accounts
         WHERE account_id > 1 AND is_active = 1 ${hasDeleted ? 'AND COALESCE(is_deleted, 0) = 0' : ''}
         ORDER BY is_default DESC, account_id ASC LIMIT 1`
      )
      .get() as { account_id?: number } | undefined;
    return row?.account_id ? Number(row.account_id) : null;
  }

  private getCompanyState(): string {
    const conn = this.getConn();
    const firm = conn.prepare('SELECT firm_state FROM kb_firms WHERE firm_id = 1').get() as any;
    return firm?.firm_state || '29-Karnataka';
  }

  public getNextVoucherNumber(txnType: number): { refNumber: string; prefixVal: string } {
    const conn = this.getConn();
    let defaultPrefix = 'PB-';
    if (txnType === TXN_TYPE_PURCHASE_ORDER) defaultPrefix = 'PO-';
    else if (txnType === TXN_TYPE_PURCHASE_RETURN) defaultPrefix = 'DN-';

    const prefixRow = ensureVoucherSequenceCurrent(conn, txnType, 1, defaultPrefix);

    const nextSeq = prefixRow.sequence_num || 1;
    const padLen = prefixRow.padLen > 0 ? prefixRow.padLen : 4;
    const rawCandidate = `${prefixRow.prefix_val}${String(nextSeq).padStart(padLen, '0')}`;
    const resolved = resolveUniqueVoucherNumber(conn, {
      firmId: 1,
      txnType,
      candidateRef: rawCandidate,
      prefixVal: prefixRow.prefix_val,
      padLength: padLen,
      syncPrefixSequence: false,
    });
    return { refNumber: resolved.refNumber, prefixVal: prefixRow.prefix_val };
  }

  private incrementVoucherSequence(txnType: number): void {
    const conn = this.getConn();
    conn
      .prepare('UPDATE kb_prefix SET sequence_num = sequence_num + 1 WHERE voucher_type = ?')
      .run(txnType);
  }

  public checkDuplicateBillNumber(supplierId: number, billNumber: string): boolean {
    const conn = this.getConn();
    const cleanNum = billNumber.trim();
    if (!cleanNum || !supplierId) return false;
    const existing = conn
      .prepare(`
        SELECT txn_id
        FROM kb_transactions
        WHERE txn_type = 2 AND txn_name_id = ? AND txn_status != 4 AND COALESCE(is_deleted, 0) = 0
          AND (supplier_invoice_number = ? OR txn_ref_number_char = ?)
        LIMIT 1
      `)
      .get(supplierId, cleanNum, cleanNum);
    return !!existing;
  }

  public createPurchaseTransaction(rawInput: CreatePurchaseTransactionInput): PurchaseTransaction {
    const input = CreatePurchaseTransactionSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.txn_date);
      assertPeriodNotLocked(conn, input.txn_date, 'create');
      // Validate unique Purchase Bill Number per Supplier
      if (input.txn_type === TXN_TYPE_PURCHASE_BILL && input.txn_name_id) {
        const billNumToCheck = (input.supplier_invoice_number || input.txn_ref_number_char || '').trim();
        if (billNumToCheck) {
          const existing = conn
            .prepare(`
              SELECT txn_id, txn_ref_number_char, supplier_invoice_number
              FROM kb_transactions
              WHERE txn_type = ? AND txn_name_id = ? AND txn_status != 4
                AND (supplier_invoice_number = ? OR txn_ref_number_char = ?)
              LIMIT 1
            `)
            .get(input.txn_type, input.txn_name_id, billNumToCheck, billNumToCheck) as any;

          if (existing) {
            throw new Error(
              `Duplicate Bill Number: Supplier already has a Purchase Bill with number "${billNumToCheck}".`
            );
          }
        }
      }

      const companyState = this.getCompanyState();
      const placeOfSupply = input.txn_place_of_supply || input.supplier_state || companyState;
      const isInterState = isInterStateGstSupply(companyState, placeOfSupply, input.supplier_gstin);

      // 1. Calculate line items and bill totals
      const calcLines = input.line_items.map((li) => ({
        quantity: li.quantity,
        pricePerUnit: li.priceperunit,
        discountPercent: li.discount_percent,
        discountAmount: li.discount_amount,
        taxRatePercent: li.tax_rate || 0,
        taxType: li.lineitem_tax_type || 1,
        cessPercent: li.cess_percent,
        cessPerUnit: li.cess_per_unit,
        isInterState,
      }));

      const calc = calculateInvoice({
        lineItems: calcLines,
        additionalCharges: input.additional_charges,
        billDiscountPercent: input.bill_discount_percent,
        billDiscountAmount: input.bill_discount_amount,
        autoRoundOff: input.auto_round_off !== false,
        amountReceived: input.amount_paid,
        isInterState,
      });

      // 2. Generate & enforce unique Reference Number
      const { refNumber: generatedRef, prefixVal } = this.getNextVoucherNumber(input.txn_type);
      const uniqueRes = resolveUniqueVoucherNumber(conn, {
        firmId: 1,
        txnType: input.txn_type,
        candidateRef: (input.txn_ref_number_char || input.supplier_invoice_number || '').trim() || generatedRef,
        prefixVal,
        padLength: 4,
      });
      const refNumber = uniqueRes.refNumber;
      if (!uniqueRes.collided) {
        this.incrementVoucherSequence(input.txn_type);
      }

      const payType = Number(input.txn_payment_type_id || 1);
      const bankAccountId =
        calc.amountReceived > 0 || input.bank_account_id
          ? this.resolveSettlementAccountId(conn, payType, input.bank_account_id)
          : payType === 1
            ? 1
            : null;

      // 3. Insert Header into kb_transactions
      const insertTxnStmt = conn.prepare(`
        INSERT INTO kb_transactions (
          txn_name_id, txn_firm_id, bank_account_id, txn_cash_amount, txn_balance_amount, txn_total_amount,
          txn_type, txn_sub_type, txn_date, txn_due_date, txn_discount_percent,
          txn_discount_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_igst_amount,
          txn_cess_amount, txn_ref_number_char, txn_status, txn_reverse_charge, txn_itc_applicable,
          supplier_invoice_number, supplier_invoice_date, store_id, txn_place_of_supply,
          txn_round_off_amount, txn_payment_type_id, txn_additional_charges_json, txn_notes, txn_terms,
          converted_from_txn_id, txn_description,
          txn_currency_code, txn_exchange_rate, txn_foreign_total
        ) VALUES (
          ?, 1, ?, ?, ?, ?,
          ?, 1, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?,
          ?, ?, ?
        )
      `);

      const normalizedCurrencyCode = String(input.txn_currency_code || '').trim().toUpperCase();
      const normalizedExchangeRate =
        Number(input.txn_exchange_rate) > 0 ? Number(input.txn_exchange_rate) : 1;
      const normalizedForeignTotal = Number(input.txn_foreign_total || 0);

      const txnRes = insertTxnStmt.run(
        input.txn_name_id || null,
        bankAccountId,
        calc.amountReceived, // paid
        calc.balanceDue,     // payable
        calc.finalTotal,
        input.txn_type,
        input.txn_date,
        input.txn_due_date || input.txn_date,
        input.bill_discount_percent || 0,
        calc.billDiscountAmount || 0,
        calc.totalTax,
        calc.totalCgst,
        calc.totalSgst,
        calc.totalIgst,
        calc.totalCess,
        refNumber,
        calc.paymentStatus,
        input.txn_reverse_charge || 0,
        input.txn_itc_applicable !== undefined ? input.txn_itc_applicable : 1,
        input.supplier_invoice_number || '',
        input.supplier_invoice_date || '',
        input.store_id || 1,
        placeOfSupply,
        calc.roundOffAmount,
        input.txn_payment_type_id || 1,
        JSON.stringify(calc.additionalCharges),
        input.txn_notes || '',
        input.txn_terms || '',
        input.converted_from_txn_id || null,
        `Purchase ${refNumber}`,
        normalizedCurrencyCode,
        normalizedExchangeRate,
        normalizedForeignTotal
      );

      const txnId = txnRes.lastInsertRowid;

      // 4. Insert Line Items
      const insertLineStmt = conn.prepare(`
        INSERT INTO kb_lineitems (
          lineitem_txn_id, item_id, item_name, quantity, lineitem_free_quantity, priceperunit,
          lineitem_discount_percent, lineitem_discount_amount, total_amount, lineitem_unit_id,
          lineitem_tax_id, lineitem_tax_type, lineitem_tax_amount,
          lineitem_taxable_amount, lineitem_cgst_amount, lineitem_sgst_amount,
          lineitem_igst_amount, lineitem_cess_percent, lineitem_cess_amount,
          lineitem_hsn_sac_code, lineitem_unit_conversion_rate,
          lineitem_batch_number, lineitem_expiry_date, lineitem_manufacturing_date,
          lineitem_mrp, lineitem_serial_number, lineitem_store_id
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?,
          ?, ?, ?,
          ?, ?, ?
        )
      `);

      const headerStoreId = input.store_id && input.store_id > 0 ? input.store_id : getPrimaryStoreId(conn);
      for (let i = 0; i < input.line_items.length; i++) {
        const itemInput = input.line_items[i];
        const lineCalc = calc.lines[i];
        const serialsJson = JSON.stringify(itemInput.serial_numbers || []);
        const rawBatch = (itemInput.batch_number || '').trim();
        const rawExp = (itemInput.expiry_date || '').trim();
        const rawMfg = (itemInput.mfg_date || '').trim();
        const resolvedBatch =
          rawBatch ||
          (rawExp ? `EXP-${rawExp.replace(/-/g, '')}` : rawMfg ? `B-${refNumber}-${i + 1}` : '');
        const lineStoreId =
          itemInput.lineitem_store_id && itemInput.lineitem_store_id > 0
            ? itemInput.lineitem_store_id
            : headerStoreId;

        insertLineStmt.run(
          txnId,
          itemInput.item_id || null,
          itemInput.item_name,
          itemInput.quantity,
          itemInput.lineitem_free_quantity || 0,
          itemInput.priceperunit,
          itemInput.discount_percent || 0,
          lineCalc.discountAmount,
          lineCalc.lineTotal,
          itemInput.lineitem_unit_id || 1,
          itemInput.lineitem_tax_id || 1,
          itemInput.lineitem_tax_type || 1,
          lineCalc.taxAmount,
          lineCalc.taxableAmount,
          lineCalc.cgst,
          lineCalc.sgst,
          lineCalc.igst,
          itemInput.cess_percent || 0,
          lineCalc.cessAmount,
          itemInput.hsn_sac_code || '',
          itemInput.conversion_rate || 1.0,
          resolvedBatch,
          rawExp || null,
          rawMfg || null,
          itemInput.mrp || 0,
          serialsJson,
          lineStoreId
        );
      }

      // 5. Apply Accounting, Inventory, Batch & Serial Side Effects
      this.applyAccountingAndInventoryEffects(
        input.txn_type,
        { ...input, bank_account_id: bankAccountId },
        calc,
        txnId,
        refNumber
      );

      recordTransactionGraphLazy(txnId, conn, false);
      const created = this.getPurchaseTransactionById(txnId)!;
      ActivityLoggerService.log(
        {
          actionType: 'CREATE',
          moduleName: 'Purchase',
          description: `Created Purchase document ${created.txn_ref_number_char} (Supplier: ${created.supplier_name || 'Vendor'}, Amount: ₹${Number(created.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'purchase',
          entityId: created.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'PURCHASE',
        entityId: txnId,
        refNumber: created.txn_ref_number_char,
        action: 'CREATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        after: { txn_date: created.txn_date, total: created.txn_total_amount, balance: created.txn_balance_amount, party: created.supplier_name },
      });
      return created;
    });
  }

  private applyAccountingAndInventoryEffects(
    txnType: number,
    input: z.infer<typeof CreatePurchaseTransactionSchema>,
    calc: any,
    txnId: number,
    refNumber = ''
  ): void {
    const conn = this.getConn();
    const storeId = input.store_id && input.store_id > 0 ? input.store_id : getPrimaryStoreId(conn);

    // RULE 1: Purchase Order (28) -> 0 stock deduction, 0 supplier balance impact
    if (txnType === TXN_TYPE_PURCHASE_ORDER) {
      return;
    }

    // RULE 2: Purchase Bill (2) -> Increases stock via store_stock + kb_items + kb_stock_movements
    if (txnType === TXN_TYPE_PURCHASE_BILL) {
      for (let i = 0; i < input.line_items.length; i++) {
        const item = input.line_items[i];
        if (!item.item_id) continue;

        const totalInwardQty = (item.quantity || 0) + (item.lineitem_free_quantity || 0);
        const lineStoreId = item.lineitem_store_id && item.lineitem_store_id > 0
          ? item.lineitem_store_id
          : storeId;

        applyWarehouseStockDelta(conn, {
          itemId: item.item_id,
          storeId: lineStoreId,
          quantityDelta: totalInwardQty,
          movementType: 'PURCHASE',
          referenceTxnId: txnId,
          referenceNumber: refNumber,
          notes: `Purchase Bill ${refNumber || txnId}`,
          overridePurchaseUnitPrice:
            input.update_purchase_price && item.priceperunit > 0 ? item.priceperunit : undefined,
        });

        // E. Batch & Expiry Tracking (auto-links even if only expiry/mfg date is supplied)
        applyBatchStockDelta(conn, {
          itemId: item.item_id,
          storeId: lineStoreId,
          batchNumber: item.batch_number,
          mfgDate: item.mfg_date,
          expiryDate: item.expiry_date,
          mrp: item.mrp || item.priceperunit,
          purchasePrice: item.priceperunit,
          quantityDelta: totalInwardQty,
          fallbackRef: `${refNumber || txnId}-${i + 1}`,
        });

        // F. Serial / IMEI Tracking
        if (item.serial_numbers && item.serial_numbers.length > 0) {
          const insertSerialStmt = conn.prepare(`
            INSERT OR REPLACE INTO kb_serial_details (
              item_id, store_id, serial_number, status, purchase_txn_id
            ) VALUES (?, ?, ?, ?, ?)
          `);
          for (const s of item.serial_numbers) {
            if (s && s.trim()) {
              insertSerialStmt.run(item.item_id, lineStoreId, s.trim(), SERIAL_STATUS_IN_STOCK, txnId);
            }
          }
        }
      }

      const payType = Number(input.txn_payment_type_id ?? 1);
      const settleAccId = this.resolveSettlementAccountId(conn, payType, input.bank_account_id);

      // G. Supplier Ledger Impact: Unpaid balance decreases supplier balance (making it negative / payable)
      if (input.txn_name_id && calc.balanceDue > 0) {
        conn
          .prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?')
          .run(calc.balanceDue, input.txn_name_id);
      }

      // H. Cash / Bank Drawer balance decrement when Purchase Bill is paid at billing
      if (calc.amountReceived > 0 && settleAccId) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
          .run(calc.amountReceived, settleAccId);
      }

      // I. Double-Entry GL Journal for Purchase Bill (2)
      const total = round2Ledger(calc.finalTotal);
      if (total > 0) {
        const purId = resolveStandardCoaId(conn, '5010');
        const itcId = resolveStandardCoaId(conn, '1050');
        const apId = resolveStandardCoaId(conn, '2010');
        const cashOrBankId = resolveStandardCoaId(conn, payType === 1 ? '1010' : '1020');

        const itcEligible = (input.txn_itc_applicable ?? 1) === 1;
        const taxAmt = itcEligible ? Math.min(total, Math.max(0, round2Ledger(calc.totalTax))) : 0;
        const netPurchaseAmt = round2Ledger(total - taxAmt);
        const paidAmt = Math.min(total, Math.max(0, round2Ledger(calc.amountReceived)));
        const dueAmt = round2Ledger(total - paidAmt);

        postBalancedJournal(conn, {
          entryNumber: `JV-${refNumber || `TXN-${txnId}`}`,
          entryDate: input.txn_date,
          referenceNumber: refNumber || `TXN-${txnId}`,
          txnId,
          voucherType: 'P-JV',
          partyName: input.supplier_name || 'Vendor / Supplier',
          notes: input.txn_notes || `Purchase Bill ${refNumber}`,
          lines: [
            { accountId: purId, debitAmount: netPurchaseAmt, narration: `Purchase ${refNumber}` },
            { accountId: itcId, debitAmount: taxAmt, narration: `Input GST ITC ${refNumber}` },
            { accountId: cashOrBankId, creditAmount: paidAmt, narration: `Paid via ${payType === 1 ? 'Cash' : 'Bank'}` },
            { accountId: apId, creditAmount: dueAmt, narration: `Payable ${refNumber}` },
          ],
        });
      }
    }

    // RULE 3: Purchase Return / Debit Note (23) -> Decreases physical stock via store_stock + kb_items
    if (txnType === TXN_TYPE_PURCHASE_RETURN) {
      const payType = Number(input.txn_payment_type_id ?? 1);
      const settleAccId = this.resolveSettlementAccountId(conn, payType, input.bank_account_id);
      for (const item of input.line_items) {
        if (!item.item_id) continue;

        const totalOutQty = (item.quantity || 0) + (item.lineitem_free_quantity || 0);
        const lineStoreId = item.lineitem_store_id && item.lineitem_store_id > 0
          ? item.lineitem_store_id
          : storeId;

        applyWarehouseStockDelta(conn, {
          itemId: item.item_id,
          storeId: lineStoreId,
          quantityDelta: -totalOutQty,
          movementType: 'PURCHASE_RETURN',
          referenceTxnId: txnId,
          referenceNumber: refNumber,
          notes: `Purchase Return / Debit Note ${refNumber || txnId}`,
        });

        // Batch decrement
        if (item.batch_number && item.batch_number.trim()) {
          conn
            .prepare(
              'UPDATE kb_item_batches SET available_qty = MAX(0, available_qty - ?) WHERE item_id = ? AND store_id = ? AND batch_number = ?'
            )
            .run(totalOutQty, item.item_id, lineStoreId, item.batch_number.trim());
        }

        // Serials marked RETURNED
        if (item.serial_numbers && item.serial_numbers.length > 0) {
          const updateSerialStmt = conn.prepare(`
            UPDATE kb_serial_details SET status = ? WHERE serial_number = ? AND item_id = ?
          `);
          for (const s of item.serial_numbers) {
            if (s && s.trim()) {
              updateSerialStmt.run(SERIAL_STATUS_RETURNED, s.trim(), item.item_id);
            }
          }
        }
      }

      // Supplier ledger impact: only unpaid/credit portion reduces supplier payable; cash/bank refund hits cash/bank
      if (input.txn_name_id && calc.balanceDue > 0) {
        conn
          .prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?')
          .run(calc.balanceDue, input.txn_name_id);
      }

      // Cash / Bank Drawer balance increment when Purchase Return refund received at return time
      if (calc.amountReceived > 0 && settleAccId) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
          .run(calc.amountReceived, settleAccId);
      }

      // Double-Entry GL Journal for Purchase Return (23)
      const total = round2Ledger(calc.finalTotal);
      if (total > 0) {
        const purId = resolveStandardCoaId(conn, '5010');
        const itcId = resolveStandardCoaId(conn, '1050');
        const apId = resolveStandardCoaId(conn, '2010');
        const cashOrBankId = resolveStandardCoaId(conn, payType === 1 ? '1010' : '1020');

        const itcEligible = (input.txn_itc_applicable ?? 1) === 1;
        const taxAmt = itcEligible ? Math.min(total, Math.max(0, round2Ledger(calc.totalTax))) : 0;
        const netPurchaseAmt = round2Ledger(total - taxAmt);
        const refundAmt = Math.min(total, Math.max(0, round2Ledger(calc.amountReceived)));
        const apReducedAmt = round2Ledger(total - refundAmt);

        postBalancedJournal(conn, {
          entryNumber: `JV-${refNumber || `TXN-${txnId}`}`,
          entryDate: input.txn_date,
          referenceNumber: refNumber || `TXN-${txnId}`,
          txnId,
          voucherType: 'DN',
          partyName: input.supplier_name || 'Vendor / Supplier',
          notes: input.txn_notes || `Purchase Return ${refNumber}`,
          lines: [
            { accountId: cashOrBankId, debitAmount: refundAmt, narration: `Refund received ${refNumber}` },
            { accountId: apId, debitAmount: apReducedAmt, narration: `Debit Note ${refNumber}` },
            { accountId: purId, creditAmount: netPurchaseAmt, narration: `Purchase Return ${refNumber}` },
            { accountId: itcId, creditAmount: taxAmt, narration: `Input GST ITC Reversal ${refNumber}` },
          ],
        });
      }
    }
  }

  public convertPurchaseOrderToBill(poTxnId: number): PurchaseTransaction {
    const conn = this.getConn();
    const source = this.getPurchaseTransactionById(poTxnId);
    if (!source) {
      throw new Error(`Purchase order ${poTxnId} not found`);
    }

    return this.createPurchaseTransaction({
      txn_type: TXN_TYPE_PURCHASE_BILL,
      txn_name_id: source.txn_name_id,
      supplier_name: source.supplier_name,
      supplier_phone: source.supplier_phone,
      supplier_gstin: source.supplier_gstin,
      supplier_address: source.supplier_address,
      supplier_invoice_number: source.supplier_invoice_number || '',
      supplier_invoice_date: source.supplier_invoice_date || '',
      txn_itc_applicable: source.txn_itc_applicable,
      txn_reverse_charge: source.txn_reverse_charge,
      store_id: source.store_id || 1,
      txn_date: todayLocalYMD(),
      txn_due_date: todayLocalYMD(),
      txn_place_of_supply: source.txn_place_of_supply,
      txn_payment_type_id: source.txn_payment_type_id,
      amount_paid: 0,
      bill_discount_percent: source.txn_discount_percent,
      bill_discount_amount: source.txn_discount_amount,
      auto_round_off: true,
      update_purchase_price: false,
      additional_charges: (source.additional_charges || []).map((ac) => ({
        name: ac.name,
        baseAmount: ac.baseAmount,
        taxRatePercent: ac.taxRatePercent,
        sacCode: ac.sacCode,
      })),
      txn_notes: source.txn_notes || `Converted from Purchase Order ${source.txn_ref_number_char}`,
      txn_terms: source.txn_terms || '',
      converted_from_txn_id: poTxnId,
      line_items: source.line_items.map((li) => ({
        item_id: li.item_id,
        item_name: li.item_name,
        quantity: li.quantity,
        priceperunit: li.priceperunit,
        discount_percent: li.discount_percent,
        discount_amount: li.discount_amount,
        lineitem_unit_id: li.lineitem_unit_id,
        unit_name: li.unit_name,
        lineitem_tax_id: li.lineitem_tax_id,
        tax_rate: li.tax_rate,
        lineitem_tax_type: (li.lineitem_tax_type === 2 ? 2 : 1) as 1 | 2,
        cess_percent: li.cess_percent,
        cess_per_unit: li.cess_per_unit,
        hsn_sac_code: li.hsn_sac_code || '',
        conversion_rate: li.conversion_rate || 1.0,
        lineitem_store_id: li.lineitem_store_id || source.store_id || 1,
        batch_number: li.batch_number,
        mfg_date: li.mfg_date,
        expiry_date: li.expiry_date,
        mrp: li.mrp,
        serial_numbers: li.serial_numbers || [],
      })),
    });
  }

  public convertPurchaseOrder(poTxnId: number): PurchaseTransaction {
    return this.convertPurchaseOrderToBill(poTxnId);
  }

  private reverseAccountingAndInventoryEffects(txn: PurchaseTransaction): void {
    const conn = this.getConn();
    const storeId = txn.store_id && txn.store_id > 0 ? txn.store_id : getPrimaryStoreId(conn);

    if (txn.txn_type === TXN_TYPE_PURCHASE_BILL) {
      for (const li of txn.line_items) {
        if (!li.item_id) continue;
        const totalInwardQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
        const lineStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : storeId;

        applyWarehouseStockDelta(conn, {
          itemId: li.item_id,
          storeId: lineStoreId,
          quantityDelta: -totalInwardQty,
          movementType: 'ADJUSTMENT',
          referenceTxnId: txn.txn_id,
          referenceNumber: txn.txn_ref_number_char,
          notes: `Purchase Bill reversed on edit/cancel of ${txn.txn_ref_number_char}`,
        });

        if (li.batch_number && li.batch_number.trim()) {
          conn
            .prepare(
              'UPDATE kb_item_batches SET available_qty = MAX(0, available_qty - ?) WHERE item_id = ? AND store_id = ? AND batch_number = ?'
            )
            .run(totalInwardQty, li.item_id, lineStoreId, li.batch_number.trim());
        }

        if (li.serial_numbers && li.serial_numbers.length > 0) {
          for (const s of li.serial_numbers) {
            conn
              .prepare('DELETE FROM kb_serial_details WHERE serial_number = ? AND item_id = ?')
              .run(s.trim(), li.item_id);
          }
        }
      }

      if (txn.txn_name_id && txn.txn_balance_amount > 0) {
        conn
          .prepare('UPDATE kb_names SET amount = amount + ? WHERE name_id = ?')
          .run(txn.txn_balance_amount, txn.txn_name_id);
      }

      const prevPayType = Number(txn.txn_payment_type_id ?? 1);
      const prevSettleAccId =
        prevPayType === 1 ? 1 : txn.bank_account_id && txn.bank_account_id > 1 ? txn.bank_account_id : null;
      if ((txn.txn_cash_amount || 0) > 0 && prevSettleAccId) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
          .run(txn.txn_cash_amount, prevSettleAccId);
      }
    } else if (txn.txn_type === TXN_TYPE_PURCHASE_RETURN) {
      for (const li of txn.line_items) {
        if (!li.item_id) continue;
        const totalOutQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
        const lineStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : storeId;

        applyWarehouseStockDelta(conn, {
          itemId: li.item_id,
          storeId: lineStoreId,
          quantityDelta: totalOutQty,
          movementType: 'ADJUSTMENT',
          referenceTxnId: txn.txn_id,
          referenceNumber: txn.txn_ref_number_char,
          notes: `Purchase Return reversed on edit/cancel of ${txn.txn_ref_number_char}`,
        });

        if (li.batch_number && li.batch_number.trim()) {
          conn
            .prepare(
              'UPDATE kb_item_batches SET available_qty = available_qty + ? WHERE item_id = ? AND store_id = ? AND batch_number = ?'
            )
            .run(totalOutQty, li.item_id, lineStoreId, li.batch_number.trim());
        }
      }

      if (txn.txn_name_id && txn.txn_balance_amount > 0) {
        conn
          .prepare('UPDATE kb_names SET amount = amount - ? WHERE name_id = ?')
          .run(txn.txn_balance_amount, txn.txn_name_id);
      }

      const prevPayType = Number(txn.txn_payment_type_id ?? 1);
      const prevSettleAccId =
        prevPayType === 1 ? 1 : txn.bank_account_id && txn.bank_account_id > 1 ? txn.bank_account_id : null;
      if ((txn.txn_cash_amount || 0) > 0 && prevSettleAccId) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
          .run(txn.txn_cash_amount, prevSettleAccId);
      }
    }
    deleteJournalsByTxnId(conn, txn.txn_id);
  }

  public updatePurchaseTransaction(txnId: number, rawInput: CreatePurchaseTransactionInput): PurchaseTransaction {
    const input = CreatePurchaseTransactionSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const settingsRepo = new SettingsRepository(conn);
      settingsRepo.assertDateNotLocked(input.txn_date);
      assertPeriodNotLocked(conn, input.txn_date, 'update');
      const existing = this.getPurchaseTransactionById(txnId);
      if (!existing) {
        throw new Error(`Purchase transaction #${txnId} not found.`);
      }
      settingsRepo.assertDateNotLocked(existing.txn_date);
      assertPeriodNotLocked(conn, existing.txn_date, 'edit');
      if (existing.txn_status === TXN_STATUS_CANCELLED) {
        throw new Error('Cancelled purchase bills cannot be edited.');
      }

      if (existing.txn_type === TXN_TYPE_PURCHASE_BILL && input.txn_name_id) {
        const billNumToCheck = (input.supplier_invoice_number || '').trim();
        if (billNumToCheck) {
          const dup = conn
            .prepare(`
              SELECT txn_id FROM kb_transactions
              WHERE txn_type = ? AND txn_name_id = ? AND txn_status != 4 AND txn_id != ?
                AND (supplier_invoice_number = ? OR txn_ref_number_char = ?)
              LIMIT 1
            `)
            .get(existing.txn_type, input.txn_name_id, txnId, billNumToCheck, billNumToCheck);
          if (dup) {
            throw new Error(`Duplicate Bill Number: Supplier already has a Purchase Bill with number "${billNumToCheck}".`);
          }
        }
      }

      this.reverseAccountingAndInventoryEffects(existing);

      const companyState = this.getCompanyState();
      const placeOfSupply = input.txn_place_of_supply || input.supplier_state || companyState;
      const isInterState = isInterStateGstSupply(companyState, placeOfSupply, input.supplier_gstin);

      const calcLines = input.line_items.map((li) => ({
        quantity: li.quantity,
        pricePerUnit: li.priceperunit,
        discountPercent: li.discount_percent,
        discountAmount: li.discount_amount,
        taxRatePercent: li.tax_rate || 0,
        taxType: li.lineitem_tax_type || 1,
        cessPercent: li.cess_percent,
        cessPerUnit: li.cess_per_unit,
        isInterState,
      }));

      const calc = calculateInvoice({
        lineItems: calcLines,
        additionalCharges: input.additional_charges,
        billDiscountPercent: input.bill_discount_percent,
        billDiscountAmount: input.bill_discount_amount,
        autoRoundOff: input.auto_round_off !== false,
        amountReceived: input.amount_paid,
        isInterState,
      });

      const refNumber = (input.txn_ref_number_char || '').trim() || existing.txn_ref_number_char;
      const payType = Number(input.txn_payment_type_id || 1);
      const bankAccountId =
        calc.amountReceived > 0 || input.bank_account_id
          ? this.resolveSettlementAccountId(conn, payType, input.bank_account_id ?? existing.bank_account_id)
          : payType === 1
            ? 1
            : null;

      const normalizedCurrencyCode = String(input.txn_currency_code || '').trim().toUpperCase();
      const normalizedExchangeRate =
        Number(input.txn_exchange_rate) > 0 ? Number(input.txn_exchange_rate) : 1;
      const normalizedForeignTotal = Number(input.txn_foreign_total || 0);

      conn
        .prepare(`
          UPDATE kb_transactions SET
            txn_name_id = ?, bank_account_id = ?, txn_cash_amount = ?, txn_balance_amount = ?, txn_total_amount = ?,
            txn_date = ?, txn_due_date = ?, txn_discount_percent = ?, txn_discount_amount = ?,
            txn_tax_amount = ?, txn_cgst_amount = ?, txn_sgst_amount = ?, txn_igst_amount = ?,
            txn_cess_amount = ?, txn_ref_number_char = ?, txn_status = ?, txn_reverse_charge = ?,
            txn_itc_applicable = ?, supplier_invoice_number = ?, supplier_invoice_date = ?,
            store_id = ?, txn_place_of_supply = ?, txn_round_off_amount = ?, txn_payment_type_id = ?,
            txn_additional_charges_json = ?, txn_notes = ?, txn_terms = ?,
            txn_currency_code = ?, txn_exchange_rate = ?, txn_foreign_total = ?,
            txn_date_modified = CURRENT_TIMESTAMP
          WHERE txn_id = ?
        `)
        .run(
          input.txn_name_id || null,
          bankAccountId,
          calc.amountReceived,
          calc.balanceDue,
          calc.finalTotal,
          input.txn_date,
          input.txn_due_date || input.txn_date,
          input.bill_discount_percent || 0,
          calc.billDiscountAmount || 0,
          calc.totalTax,
          calc.totalCgst,
          calc.totalSgst,
          calc.totalIgst,
          calc.totalCess,
          refNumber,
          calc.paymentStatus,
          input.txn_reverse_charge || 0,
          input.txn_itc_applicable !== undefined ? input.txn_itc_applicable : 1,
          input.supplier_invoice_number || '',
          input.supplier_invoice_date || '',
          input.store_id || 1,
          placeOfSupply,
          calc.roundOffAmount,
          input.txn_payment_type_id || 1,
          JSON.stringify(calc.additionalCharges),
          input.txn_notes || '',
          input.txn_terms || '',
          normalizedCurrencyCode,
          normalizedExchangeRate,
          normalizedForeignTotal,
          txnId
        );

      conn.prepare('DELETE FROM kb_lineitems WHERE lineitem_txn_id = ?').run(txnId);

      const insertLineStmt = conn.prepare(`
        INSERT INTO kb_lineitems (
          lineitem_txn_id, item_id, item_name, quantity, lineitem_free_quantity, priceperunit,
          lineitem_discount_percent, lineitem_discount_amount, total_amount, lineitem_unit_id,
          lineitem_tax_id, lineitem_tax_type, lineitem_tax_amount,
          lineitem_taxable_amount, lineitem_cgst_amount, lineitem_sgst_amount,
          lineitem_igst_amount, lineitem_cess_percent, lineitem_cess_amount,
          lineitem_hsn_sac_code, lineitem_unit_conversion_rate,
          lineitem_batch_number, lineitem_expiry_date, lineitem_manufacturing_date,
          lineitem_mrp, lineitem_serial_number, lineitem_store_id
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?,
          ?, ?,
          ?, ?, ?,
          ?, ?, ?
        )
      `);

      const headerStoreId = input.store_id && input.store_id > 0 ? input.store_id : getPrimaryStoreId(conn);
      for (let i = 0; i < input.line_items.length; i++) {
        const itemInput = input.line_items[i];
        const lineCalc = calc.lines[i];
        const serialsJson = JSON.stringify(itemInput.serial_numbers || []);
        const rawBatch = (itemInput.batch_number || '').trim();
        const rawExp = (itemInput.expiry_date || '').trim();
        const rawMfg = (itemInput.mfg_date || '').trim();
        const resolvedBatch =
          rawBatch ||
          (rawExp ? `EXP-${rawExp.replace(/-/g, '')}` : rawMfg ? `B-${refNumber}-${i + 1}` : '');
        const lineStoreId =
          itemInput.lineitem_store_id && itemInput.lineitem_store_id > 0
            ? itemInput.lineitem_store_id
            : headerStoreId;

        insertLineStmt.run(
          txnId,
          itemInput.item_id || null,
          itemInput.item_name,
          itemInput.quantity,
          itemInput.lineitem_free_quantity || 0,
          itemInput.priceperunit,
          itemInput.discount_percent || 0,
          lineCalc.discountAmount,
          lineCalc.lineTotal,
          itemInput.lineitem_unit_id || 1,
          itemInput.lineitem_tax_id || 1,
          itemInput.lineitem_tax_type || 1,
          lineCalc.taxAmount,
          lineCalc.taxableAmount,
          lineCalc.cgst,
          lineCalc.sgst,
          lineCalc.igst,
          itemInput.cess_percent || 0,
          lineCalc.cessAmount,
          itemInput.hsn_sac_code || '',
          itemInput.conversion_rate || 1.0,
          resolvedBatch,
          rawExp || null,
          rawMfg || null,
          itemInput.mrp || 0,
          serialsJson,
          lineStoreId
        );
      }

      this.applyAccountingAndInventoryEffects(
        existing.txn_type,
        { ...input, bank_account_id: bankAccountId },
        calc,
        txnId,
        refNumber
      );

      recordTransactionGraphLazy(txnId, conn, false);
      const updated = this.getPurchaseTransactionById(txnId)!;
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Purchase',
          description: `Updated Purchase document ${updated.txn_ref_number_char} (Supplier: ${updated.supplier_name || 'Vendor'}, Amount: ₹${Number(updated.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'purchase',
          entityId: updated.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'PURCHASE',
        entityId: txnId,
        refNumber: updated.txn_ref_number_char,
        action: 'UPDATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: existing.txn_date, total: existing.txn_total_amount, balance: existing.txn_balance_amount, party: existing.supplier_name },
        after: { txn_date: updated.txn_date, total: updated.txn_total_amount, balance: updated.txn_balance_amount, party: updated.supplier_name },
      });
      return updated;
    });
  }

  public cancelPurchaseTransaction(txnId: number): boolean {
    const conn = this.getConn();
    return conn.transaction(() => {
      const txn = this.getPurchaseTransactionById(txnId);
      if (!txn || txn.txn_status === TXN_STATUS_CANCELLED) {
        return false;
      }
      new SettingsRepository(conn).assertDateNotLocked(txn.txn_date);
      assertPeriodNotLocked(conn, txn.txn_date, 'cancel');

      this.reverseAccountingAndInventoryEffects(txn);

      // Mark transaction as Cancelled
      conn
        .prepare('UPDATE kb_transactions SET txn_status = ? WHERE txn_id = ?')
        .run(TXN_STATUS_CANCELLED, txnId);

      recordTransactionGraphLazy(txnId, conn, true);
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: 'Purchase',
          description: `Cancelled Purchase document ${txn.txn_ref_number_char || `#${txnId}`} (Supplier: ${txn.supplier_name || 'Vendor'}, Amount: ₹${Number(txn.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'purchase',
          entityId: txn.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'PURCHASE',
        entityId: txnId,
        refNumber: txn.txn_ref_number_char,
        action: 'CANCEL',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: txn.txn_date, total: txn.txn_total_amount, balance: txn.txn_balance_amount, party: txn.supplier_name },
      });
      return true;
    });
  }

  public getPurchaseTransactionById(txnId: number): PurchaseTransaction | null {
    const conn = this.getConn();
    const row = conn
      .prepare(`
        SELECT 
          t.*,
          n.full_name as supplier_name,
          n.phone_number as supplier_phone,
          n.name_gstin_number as supplier_gstin,
          n.address as supplier_address,
          s.store_name,
          p.payment_type_name
        FROM kb_transactions t
        LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
        LEFT JOIN stores s ON t.store_id = s.store_id
        LEFT JOIN kb_paymentTypes p ON t.txn_payment_type_id = p.payment_type_id
        WHERE t.txn_id = ?
      `)
      .get(txnId) as any;

    if (!row) return null;

    const lineRows = conn
      .prepare(`
        SELECT 
          l.*,
          i.item_code,
          i.item_hsn_sac_code AS master_hsn_sac_code,
          u.unit_name,
          tc.tax_rate AS master_tax_rate,
          s_line.store_name AS line_store_name
        FROM kb_lineitems l
        LEFT JOIN kb_items i ON l.item_id = i.item_id
        LEFT JOIN kb_item_units u ON l.lineitem_unit_id = u.unit_id
        LEFT JOIN kb_tax_code tc ON l.lineitem_tax_id = tc.tax_code_id
        LEFT JOIN stores s_line ON COALESCE(l.lineitem_store_id, ?) = s_line.store_id
        WHERE l.lineitem_txn_id = ?
        ORDER BY l.lineitem_id ASC
      `)
      .all(row.store_id || 1, txnId) as any[];

    let additionalCharges: any[] = [];
    try {
      if (row.txn_additional_charges_json) {
        additionalCharges = JSON.parse(row.txn_additional_charges_json);
      }
    } catch {}

    const lineItems: PurchaseLineItem[] = lineRows.map((lr) => {
      let serials: string[] = [];
      try {
        if (lr.lineitem_serial_number && lr.lineitem_serial_number.startsWith('[')) {
          serials = JSON.parse(lr.lineitem_serial_number);
        }
      } catch {}

      const calcTaxRate =
        lr.master_tax_rate !== null && lr.master_tax_rate !== undefined
          ? Number(lr.master_tax_rate)
          : lr.lineitem_tax_amount && lr.lineitem_taxable_amount
          ? Math.round((lr.lineitem_tax_amount / lr.lineitem_taxable_amount) * 10000) / 100
          : 0;

      return {
        lineitem_id: lr.lineitem_id,
        lineitem_txn_id: lr.lineitem_txn_id,
        item_id: lr.item_id,
        item_name: lr.item_name,
        item_code: lr.item_code,
        quantity: lr.quantity,
        lineitem_free_quantity: lr.lineitem_free_quantity || 0,
        priceperunit: lr.priceperunit,
        discount_percent: lr.lineitem_discount_percent || 0,
        discount_amount: lr.lineitem_discount_amount || 0,
        tax_rate: calcTaxRate,
        lineitem_tax_id: lr.lineitem_tax_id,
        lineitem_tax_type: lr.lineitem_tax_type,
        cess_percent: lr.lineitem_cess_percent,
        cess_per_unit: lr.lineitem_cess_amount ? lr.lineitem_cess_amount / (lr.quantity || 1) : 0,
        hsn_sac_code:
          String(lr.lineitem_hsn_sac_code || '').trim() ||
          String(lr.master_hsn_sac_code || '').trim() ||
          '',
        unit_name: lr.unit_name,
        lineitem_unit_id: lr.lineitem_unit_id,
        conversion_rate: lr.lineitem_unit_conversion_rate,
        lineitem_store_id: lr.lineitem_store_id || row.store_id || 1,
        store_name: lr.line_store_name || row.store_name || 'Main Warehouse / Store',
        batch_number: lr.lineitem_batch_number || '',
        mfg_date: lr.lineitem_manufacturing_date || '',
        expiry_date: lr.lineitem_expiry_date || '',
        mrp: lr.lineitem_mrp || 0,
        serial_numbers: serials,
        total_amount: lr.total_amount,
        lineitem_tax_amount: lr.lineitem_tax_amount,
        lineitem_taxable_amount: lr.lineitem_taxable_amount,
        lineitem_cgst_amount: lr.lineitem_cgst_amount,
        lineitem_sgst_amount: lr.lineitem_sgst_amount,
        lineitem_igst_amount: lr.lineitem_igst_amount,
        lineitem_cess_amount: lr.lineitem_cess_amount,
      };
    });

    return {
      txn_id: row.txn_id,
      txn_date_created: row.txn_date_created,
      txn_date_modified: row.txn_date_modified,
      txn_name_id: row.txn_name_id,
      supplier_name: row.supplier_name,
      supplier_phone: row.supplier_phone,
      supplier_gstin: row.supplier_gstin,
      supplier_address: row.supplier_address,
      supplier_invoice_number: row.supplier_invoice_number,
      supplier_invoice_date: row.supplier_invoice_date,
      txn_firm_id: row.txn_firm_id,
      store_id: row.store_id || 1,
      store_name: row.store_name || 'Main Warehouse',
      txn_cash_amount: row.txn_cash_amount,
      txn_balance_amount: row.txn_balance_amount,
      txn_total_amount: row.txn_total_amount,
      txn_type: row.txn_type,
      txn_sub_type: row.txn_sub_type,
      txn_date: row.txn_date,
      txn_due_date: row.txn_due_date,
      txn_discount_percent: row.txn_discount_percent,
      txn_discount_amount: row.txn_discount_amount,
      txn_tax_amount: row.txn_tax_amount,
      txn_cgst_amount: row.txn_cgst_amount,
      txn_sgst_amount: row.txn_sgst_amount,
      txn_igst_amount: row.txn_igst_amount,
      txn_cess_amount: row.txn_cess_amount,
      txn_ref_number_char: row.txn_ref_number_char,
      txn_status: row.txn_status,
      txn_reverse_charge: row.txn_reverse_charge,
      txn_itc_applicable: row.txn_itc_applicable,
      txn_place_of_supply: row.txn_place_of_supply,
      txn_round_off_amount: row.txn_round_off_amount,
      txn_payment_type_id: row.txn_payment_type_id,
      bank_account_id: row.bank_account_id ?? null,
      payment_type_name: row.payment_type_name,
      txn_notes: row.txn_notes,
      txn_terms: row.txn_terms,
      converted_from_txn_id: row.converted_from_txn_id,
      txn_currency_code: row.txn_currency_code || '',
      txn_exchange_rate: Number(row.txn_exchange_rate) > 0 ? Number(row.txn_exchange_rate) : 1,
      txn_foreign_total: Number(row.txn_foreign_total || 0),
      additional_charges: additionalCharges,
      line_items: lineItems,
    };
  }

  public listPurchaseTransactions(filter: PurchaseFilter = {}): PurchaseTransaction[] {
    const conn = this.getConn();
    const whereClauses: string[] = ['COALESCE(t.is_deleted, 0) = 0'];
    const params: any[] = [];

    if (filter.txn_type) {
      whereClauses.push('t.txn_type = ?');
      params.push(filter.txn_type);
    } else {
      whereClauses.push(
        `t.txn_type IN (${TXN_TYPE_PURCHASE_BILL}, ${TXN_TYPE_PURCHASE_ORDER}, ${TXN_TYPE_PURCHASE_RETURN})`
      );
    }

    if (filter.status !== undefined && filter.status !== null) {
      whereClauses.push('t.txn_status = ?');
      params.push(filter.status);
    }

    if (filter.name_id) {
      whereClauses.push('t.txn_name_id = ?');
      params.push(filter.name_id);
    }

    if (filter.store_id) {
      whereClauses.push('t.store_id = ?');
      params.push(filter.store_id);
    }

    if (filter.start_date) {
      whereClauses.push('t.txn_date >= ?');
      params.push(filter.start_date);
    }

    if (filter.end_date) {
      const end = String(filter.end_date).trim();
      const normalizedEnd = /^\d{4}-\d{2}-\d{2}$/.test(end) ? `${end} 23:59:59` : end;
      whereClauses.push('t.txn_date <= ?');
      params.push(normalizedEnd);
    }

    if (filter.search && filter.search.trim()) {
      whereClauses.push(
        '(t.txn_ref_number_char LIKE ? OR t.supplier_invoice_number LIKE ? OR n.full_name LIKE ?)'
      );
      const s = `%${filter.search.trim()}%`;
      params.push(s, s, s);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const rawLimit = Number((filter as any)?.limit);
    const rawOffset = Number((filter as any)?.offset);
    let limitSql = '';
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      limitSql = ' LIMIT ? OFFSET ?';
      params.push(Math.min(5000, Math.floor(rawLimit)), Math.max(0, Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0));
    } else {
      limitSql = ' LIMIT 500';
    }

    // Single indexed query (eliminates N+1 getPurchaseTransactionById loop)
    const sql = `
      SELECT t.*,
             COALESCE(NULLIF(TRIM(t.txn_ref_number_char), ''), NULLIF(TRIM(t.supplier_invoice_number), '')) AS txn_ref_number_char,
             COALESCE(NULLIF(TRIM(t.supplier_invoice_number), ''), NULLIF(TRIM(t.txn_ref_number_char), '')) AS supplier_invoice_number,
             n.full_name AS supplier_name,
             n.phone_number AS supplier_phone,
             n.name_gstin_number AS supplier_gstin,
             n.name_state AS supplier_state,
             s.store_name AS store_name,
             p.payment_type_name AS payment_type_name
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN stores s ON t.store_id = s.store_id
      LEFT JOIN kb_paymentTypes p ON t.txn_payment_type_id = p.payment_type_id
      ${whereSql}
      ORDER BY t.txn_date DESC, t.txn_id DESC${limitSql}
    `;

    const rows = conn.prepare(sql).all(...params) as any[];
    return rows.map((row) => ({
      ...row,
      supplier_name: row.supplier_name || 'Cash Supplier',
      supplier_phone: row.supplier_phone || '',
      supplier_gstin: row.supplier_gstin || '',
      supplier_state: row.supplier_state || '',
      store_name: row.store_name || '',
      payment_type_name: row.payment_type_name || 'Cash',
      lineitems: [],
    })) as PurchaseTransaction[];
  }

  public getPurchaseSummaryStats(filter?: PurchaseFilter): PurchaseSummaryStats {
    const conn = this.getConn();
    const where: string[] = [
      `txn_status != ${TXN_STATUS_CANCELLED}`,
      'COALESCE(is_deleted, 0) = 0',
    ];
    const params: any[] = [];

    if (filter?.txn_type) {
      where.push('txn_type = ?');
      params.push(filter.txn_type);
    } else {
      where.push(`txn_type = ${TXN_TYPE_PURCHASE_BILL}`);
    }
    if (filter?.status !== undefined && filter?.status !== null) {
      where.push('txn_status = ?');
      params.push(filter.status);
    }
    if (filter?.name_id) {
      where.push('txn_name_id = ?');
      params.push(filter.name_id);
    }
    if (filter?.store_id) {
      where.push('store_id = ?');
      params.push(filter.store_id);
    }
    if (filter?.start_date) {
      where.push('SUBSTR(txn_date, 1, 10) >= ?');
      params.push(filter.start_date);
    }
    if (filter?.end_date) {
      where.push('SUBSTR(txn_date, 1, 10) <= ?');
      params.push(filter.end_date);
    }
    if (filter?.search && filter.search.trim()) {
      const s = `%${filter.search.trim()}%`;
      where.push(`(txn_ref_number_char LIKE ? OR supplier_invoice_number LIKE ? OR EXISTS (SELECT 1 FROM kb_names n WHERE n.name_id = kb_transactions.txn_name_id AND n.full_name LIKE ?))`);
      params.push(s, s, s);
    }

    const tTotal = SQL_TXN_TOTAL('kb_transactions');
    const tSettled = SQL_BILL_SETTLED_AMOUNT('kb_transactions');
    const tBal = SQL_BILL_BALANCE_DUE('kb_transactions');
    const statsRow = conn
      .prepare(`
        SELECT 
          COALESCE(SUM(${tTotal}), 0) as totalPurchases,
          COALESCE(SUM(${tSettled}), 0) as totalPaid,
          COALESCE(SUM(${tBal}), 0) as totalBalanceDue,
          COALESCE(SUM(CASE WHEN txn_itc_applicable = 1 THEN txn_tax_amount ELSE 0 END), 0) as totalITC,
          COUNT(txn_id) as totalBills,
          COUNT(CASE WHEN txn_status = ${TXN_STATUS_PAID} THEN 1 END) as paidCount,
          COUNT(CASE WHEN txn_status = ${TXN_STATUS_UNPAID} THEN 1 END) as unpaidCount,
          COUNT(CASE WHEN txn_status = ${TXN_STATUS_PARTIAL} THEN 1 END) as partialCount
        FROM kb_transactions
        WHERE ${where.join(' AND ')}
      `)
      .get(...params) as any;

    return {
      totalPurchasesAmount: round2(statsRow?.totalPurchases || 0),
      totalPaidAmount: round2(statsRow?.totalPaid || 0),
      totalBalanceDue: round2(statsRow?.totalBalanceDue || 0),
      totalEligibleITC: round2(statsRow?.totalITC || 0),
      totalBillsCount: statsRow?.totalBills || 0,
      paidBillsCount: statsRow?.paidCount || 0,
      unpaidBillsCount: statsRow?.unpaidCount || 0,
      partialBillsCount: statsRow?.partialCount || 0,
    };
  }
}
