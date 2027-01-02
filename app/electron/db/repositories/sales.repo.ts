import { getDatabaseConnection, SQLiteConnection } from '../connection';
import { z } from 'zod';
import {
  CreateSalesTransactionInput,
  CreateSalesTransactionSchema,
  SalesFilter,
  SalesSummaryStats,
  SalesTransaction,
  TransactionLineItem,
  TXN_STATUS_CANCELLED,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_SUB_TYPE_POS,
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_POS_SALE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../../src/types/transaction';
import { calculateInvoice, isInterStateGstSupply, round2 } from '../../../src/utils/gst-calculator';
import { applyBatchStockDelta, applyWarehouseStockDelta, getPrimaryStoreId } from './stock-sync';
import { SettingsRepository } from './settings.repo';
import { SQL_BILL_BALANCE_DUE, SQL_BILL_SETTLED_AMOUNT, SQL_TXN_TOTAL } from '../accounting-metrics';
import { ActivityLoggerService } from '../../services/activity-logger.service';
import { logVoucherAudit } from '../audit-log';
import { assertPeriodNotLocked } from '../period-lock';
import { getTerminalVoucherPrefixLazy, recordTransactionGraphLazy } from './sync-hook';
import { ensureVoucherSequenceCurrent, resolveUniqueVoucherNumber } from './voucher-number';
import {
  deleteJournalsByTxnId,
  postBalancedJournal,
  resolveStandardCoaId,
  todayLocalYMD,
  round2 as round2Ledger,
} from './ledger-posting';

export class SalesRepository {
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
    let defaultPrefix = '';
    if (txnType === TXN_TYPE_SALE_INVOICE) defaultPrefix = '';
    else if (txnType === TXN_TYPE_ESTIMATE) defaultPrefix = 'EST-';
    else if (txnType === TXN_TYPE_SALE_ORDER) defaultPrefix = 'SO-';
    else if (txnType === TXN_TYPE_DELIVERY_CHALLAN) defaultPrefix = 'DC-';
    else if (txnType === TXN_TYPE_SALE_RETURN) defaultPrefix = 'CN-';
    else if (txnType === TXN_TYPE_PROFORMA_INVOICE) defaultPrefix = 'PI-';
    else if (txnType === TXN_TYPE_POS_SALE) defaultPrefix = 'POS-';

    const prefixRow = ensureVoucherSequenceCurrent(conn, txnType, 1, defaultPrefix);

    const seq = prefixRow.sequence_num || 1;
    const padLen = prefixRow.padLen > 0 ? prefixRow.padLen : 5;
    const padded = String(seq).padStart(padLen, '0');
    const baseRef = prefixRow.prefix_val ? `${prefixRow.prefix_val}${padded}` : padded;
    const terminalPrefix = getTerminalVoucherPrefixLazy();
    const rawCandidate =
      terminalPrefix && !baseRef.startsWith(terminalPrefix) ? `${terminalPrefix}${baseRef}` : baseRef;
    const resolved = resolveUniqueVoucherNumber(conn, {
      firmId: 1,
      txnType,
      candidateRef: rawCandidate,
      prefixVal: terminalPrefix ? `${terminalPrefix}${prefixRow.prefix_val || ''}` : prefixRow.prefix_val || '',
      padLength: padLen,
      syncPrefixSequence: false,
    });
    return { refNumber: resolved.refNumber, prefixVal: prefixRow.prefix_val || '' };
  }

  private incrementVoucherSequence(txnType: number): void {
    const conn = this.getConn();
    conn
      .prepare('UPDATE kb_prefix SET sequence_num = sequence_num + 1 WHERE voucher_type = ?')
      .run(txnType);
  }

  public checkDuplicateInvoiceNumber(
    refNumber: string,
    txnType = TXN_TYPE_SALE_INVOICE,
    excludeTxnId?: number
  ): { isDuplicate: boolean; existingTxnId?: number } {
    const conn = this.getConn();
    const cleanNum = String(refNumber || '').trim();
    if (!cleanNum) return { isDuplicate: false };
    const row = excludeTxnId
      ? (conn
          .prepare(
            `SELECT txn_id FROM kb_transactions
             WHERE txn_type = ? AND UPPER(TRIM(txn_ref_number_char)) = UPPER(?)
               AND txn_status != ? AND COALESCE(is_deleted, 0) = 0 AND txn_id != ?
             LIMIT 1`
          )
          .get(txnType, cleanNum, TXN_STATUS_CANCELLED, excludeTxnId) as { txn_id?: number } | undefined)
      : (conn
          .prepare(
            `SELECT txn_id FROM kb_transactions
             WHERE txn_type = ? AND UPPER(TRIM(txn_ref_number_char)) = UPPER(?)
               AND txn_status != ? AND COALESCE(is_deleted, 0) = 0
             LIMIT 1`
          )
          .get(txnType, cleanNum, TXN_STATUS_CANCELLED) as { txn_id?: number } | undefined);
    return row?.txn_id ? { isDuplicate: true, existingTxnId: Number(row.txn_id) } : { isDuplicate: false };
  }

  public createSalesTransaction(rawInput: CreateSalesTransactionInput): SalesTransaction {
    const input = CreateSalesTransactionSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      new SettingsRepository(conn).assertDateNotLocked(input.txn_date);
      assertPeriodNotLocked(conn, input.txn_date, 'create');
      const companyState = this.getCompanyState();
      const placeOfSupply = input.txn_place_of_supply || input.customer_state || companyState;
      const isInterState = isInterStateGstSupply(companyState, placeOfSupply, input.customer_gstin);

      // 1. Calculate line items and bill totals with pure GST calculator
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
        amountReceived: input.amount_received,
        isInterState,
      });

      // 2. Generate & enforce unique Reference Voucher Number
      const rawCandidateRef = (input.txn_ref_number_char || '').trim();
      const nextVoucher = this.getNextVoucherNumber(input.txn_type);
      const uniqueRes = resolveUniqueVoucherNumber(conn, {
        firmId: 1,
        txnType: input.txn_type,
        candidateRef: rawCandidateRef || nextVoucher.refNumber,
        prefixVal: nextVoucher.prefixVal,
        padLength: 5,
      });
      const refNumber = uniqueRes.refNumber;
      if (!uniqueRes.collided) {
        this.incrementVoucherSequence(input.txn_type);
      }

      const headerStoreId = input.store_id && input.store_id > 0 ? input.store_id : getPrimaryStoreId(conn);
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
          txn_name_id, txn_firm_id, store_id, salesman_id, bank_account_id, txn_cash_amount, txn_balance_amount, txn_total_amount,
          txn_type, txn_sub_type, txn_date, txn_due_date, txn_discount_percent,
          txn_discount_amount, txn_tax_amount, txn_cgst_amount, txn_sgst_amount, txn_igst_amount,
          txn_cess_amount, txn_ref_number_char, txn_status, txn_reverse_charge, txn_place_of_supply,
          txn_round_off_amount, txn_payment_type_id, txn_additional_charges_json, txn_notes, txn_terms,
          converted_from_txn_id, is_online_order, online_order_id, txn_description,
          txn_currency_code, txn_exchange_rate, txn_foreign_total
        ) VALUES (
          ?, 1, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?
        )
      `);

      const normalizedCurrencyCode = String(input.txn_currency_code || '').trim().toUpperCase();
      const normalizedExchangeRate =
        Number(input.txn_exchange_rate) > 0 ? Number(input.txn_exchange_rate) : 1;
      const normalizedForeignTotal = Number(input.txn_foreign_total || 0);

      const res = insertTxnStmt.run(
        input.txn_name_id || null,
        headerStoreId,
        input.salesman_id || null,
        bankAccountId,
        calc.amountReceived,
        calc.balanceDue,
        calc.finalTotal,
        input.txn_type,
        input.txn_sub_type || 1,
        input.txn_date,
        input.txn_due_date || input.txn_date,
        input.bill_discount_percent || 0,
        calc.billDiscountAmount,
        calc.totalTax,
        calc.totalCgst,
        calc.totalSgst,
        calc.totalIgst,
        calc.totalCess,
        refNumber,
        calc.paymentStatus,
        input.txn_reverse_charge || 0,
        placeOfSupply,
        calc.roundOffAmount,
        input.txn_payment_type_id || 1,
        JSON.stringify(calc.additionalCharges),
        input.txn_notes || '',
        input.txn_terms || '',
        input.converted_from_txn_id || null,
        input.is_online_order ? 1 : 0,
        input.online_order_id ?? null,
        input.customer_name ? `Customer: ${input.customer_name}` : '',
        normalizedCurrencyCode,
        normalizedExchangeRate,
        normalizedForeignTotal
      );

      const txnId = res.lastInsertRowid;

      // 4. Insert Line Items into kb_lineitems
      const insertLineStmt = conn.prepare(`
        INSERT INTO kb_lineitems (
          lineitem_txn_id, item_id, item_name, quantity, lineitem_free_quantity, priceperunit,
          total_amount, lineitem_tax_amount, lineitem_taxable_amount, lineitem_cgst_amount,
          lineitem_sgst_amount, lineitem_igst_amount, lineitem_cess_amount, lineitem_discount_amount,
          lineitem_discount_percent, lineitem_unit_id, lineitem_tax_id, lineitem_tax_type,
          lineitem_cess_percent, lineitem_additional_cess, lineitem_hsn_sac_code, lineitem_unit_conversion_rate,
          lineitem_store_id, lineitem_batch_number, lineitem_expiry_date, lineitem_mrp
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?
        )
      `);

      for (let i = 0; i < input.line_items.length; i++) {
        const itemInput = input.line_items[i];
        const itemCalc = calc.lines[i];

        insertLineStmt.run(
          txnId,
          itemInput.item_id || null,
          itemInput.item_name,
          itemInput.quantity,
          itemInput.lineitem_free_quantity || 0,
          itemInput.priceperunit,
          itemCalc.lineTotal,
          itemCalc.taxAmount,
          itemCalc.taxableAmount,
          itemCalc.cgst,
          itemCalc.sgst,
          itemCalc.igst,
          itemCalc.cessAmount,
          itemCalc.discountAmount,
          itemInput.discount_percent || 0,
          itemInput.lineitem_unit_id || 1,
          itemInput.lineitem_tax_id || 1,
          itemInput.lineitem_tax_type || 1,
          itemInput.cess_percent || 0,
          itemInput.cess_per_unit || 0,
          itemInput.hsn_sac_code || '',
          itemInput.conversion_rate || 1.0,
          itemInput.lineitem_store_id || headerStoreId,
          itemInput.batch_number || '',
          itemInput.expiry_date || null,
          itemInput.mrp || 0
        );
      }

      // 5. Accounting & Inventory Side Effects
      this.applyAccountingAndInventoryEffects(
        input.txn_type,
        { ...input, store_id: headerStoreId, bank_account_id: bankAccountId },
        calc,
        txnId,
        refNumber
      );

      recordTransactionGraphLazy(txnId, conn, false);
      const created = this.getSalesTransactionById(txnId)!;
      ActivityLoggerService.log(
        {
          actionType: 'CREATE',
          moduleName: 'Sale',
          description: `Created Sale document ${created.txn_ref_number_char} (Customer: ${created.customer_name || 'Walk-in'}, Amount: ₹${Number(created.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'invoice',
          entityId: created.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'SALE',
        entityId: txnId,
        refNumber: created.txn_ref_number_char,
        action: 'CREATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        after: { txn_date: created.txn_date, total: created.txn_total_amount, balance: created.txn_balance_amount, party: created.customer_name },
      });
      return created;
    });
  }

  private applyAccountingAndInventoryEffects(
    txnType: number,
    input: z.infer<typeof CreateSalesTransactionSchema>,
    calc: any,
    txnId: number,
    refNumber = ''
  ): void {
    const conn = this.getConn();
    const headerStoreId = input.store_id && input.store_id > 0 ? input.store_id : getPrimaryStoreId(conn);

    // Check if stock was already deducted by a prior Delivery Challan
    let alreadyDeductedByChallan = false;
    if (input.converted_from_txn_id) {
      const sourceTxn = conn
        .prepare('SELECT txn_type FROM kb_transactions WHERE txn_id = ?')
        .get(input.converted_from_txn_id) as any;
      if (sourceTxn && sourceTxn.txn_type === TXN_TYPE_DELIVERY_CHALLAN) {
        alreadyDeductedByChallan = true;
      }
    }

    if (txnType === TXN_TYPE_DELIVERY_CHALLAN) {
      // DELIVERY CHALLAN: Deducts physical stock from store_stock + kb_items, zero party balance change
      for (const li of input.line_items) {
        if (li.item_id) {
          const totalQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
          const targetStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : headerStoreId;
          applyWarehouseStockDelta(conn, {
            itemId: li.item_id,
            storeId: targetStoreId,
            quantityDelta: -totalQty,
            movementType: 'DELIVERY_CHALLAN',
            referenceTxnId: txnId,
            referenceNumber: refNumber,
            notes: `Delivery Challan ${refNumber || txnId}`,
          });
        }
      }
    } else if (txnType === TXN_TYPE_SALE_INVOICE || txnType === TXN_TYPE_POS_SALE) {
      // SALE INVOICE / POS SALE:
      // A. Deduct stock from store_stock + kb_items only if not already deducted by Delivery Challan
      if (!alreadyDeductedByChallan) {
        for (const li of input.line_items) {
          if (li.item_id) {
            const totalQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
            const targetStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : headerStoreId;
            applyWarehouseStockDelta(conn, {
              itemId: li.item_id,
              storeId: targetStoreId,
              quantityDelta: -totalQty,
              movementType: txnType === TXN_TYPE_POS_SALE ? 'POS_SALE' : 'SALE',
              referenceTxnId: txnId,
              referenceNumber: refNumber,
              notes: txnType === TXN_TYPE_POS_SALE ? `POS Bill ${refNumber || txnId}` : `Sale Invoice ${refNumber || txnId}`,
            });
            if (li.batch_number && li.batch_number.trim()) {
              applyBatchStockDelta(conn, {
                itemId: li.item_id,
                storeId: targetStoreId,
                batchNumber: li.batch_number,
                quantityDelta: -totalQty,
              });
            }
          }
        }
      }

      // B. Update Party Ledger Balance (Receivable increases by balanceDue)
      if (input.txn_name_id && calc.balanceDue > 0) {
        conn
          .prepare('UPDATE kb_names SET amount = amount + ?, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?')
          .run(calc.balanceDue, input.txn_name_id);
      }
    } else if (txnType === TXN_TYPE_SALE_RETURN) {
      // SALE RETURN (Credit Note):
      // A. Restock physical inventory in target warehouse
      for (const li of input.line_items) {
        if (li.item_id) {
          const totalQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
          const targetStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : headerStoreId;
          applyWarehouseStockDelta(conn, {
            itemId: li.item_id,
            storeId: targetStoreId,
            quantityDelta: totalQty,
            movementType: 'SALE_RETURN',
            referenceTxnId: txnId,
            referenceNumber: refNumber,
            notes: `Credit Note / Sale Return ${refNumber || txnId}`,
          });
        }
      }

      // B. Credit Party Ledger (Receivable decreases by balanceDue)
      if (input.txn_name_id && calc.balanceDue > 0) {
        conn
          .prepare('UPDATE kb_names SET amount = amount - ?, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?')
          .run(calc.balanceDue, input.txn_name_id);
      }
    }
    const payType = Number(input.txn_payment_type_id ?? 1);
    const settleAccId = this.resolveSettlementAccountId(conn, payType, input.bank_account_id);
    if (txnType === TXN_TYPE_SALE_INVOICE || txnType === TXN_TYPE_POS_SALE) {
      if (calc.amountReceived > 0 && settleAccId) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
          .run(calc.amountReceived, settleAccId);
      }
    } else if (txnType === TXN_TYPE_SALE_RETURN) {
      if (calc.amountReceived > 0 && settleAccId) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
          .run(calc.amountReceived, settleAccId);
      }
    }

    // Double-Entry GL Journal Posting for Financial Sales Docs (Sale 1, POS 101, Sale Return 21)
    if (txnType === TXN_TYPE_SALE_INVOICE || txnType === TXN_TYPE_POS_SALE || txnType === TXN_TYPE_SALE_RETURN) {
      const total = round2Ledger(calc.finalTotal);
      if (total > 0) {
        const cashOrBankId = resolveStandardCoaId(conn, payType === 1 ? '1010' : '1020');
        const arId = resolveStandardCoaId(conn, '1030');
        const salesId = resolveStandardCoaId(conn, '4010');
        const outGstId = resolveStandardCoaId(conn, '2020');

        const paidAmt = Math.min(total, Math.max(0, round2Ledger(calc.amountReceived)));
        const dueAmt = round2Ledger(total - paidAmt);
        const taxAmt = Math.min(total, Math.max(0, round2Ledger(calc.totalTax)));
        const netSalesAmt = round2Ledger(total - taxAmt);
        const isReturn = txnType === TXN_TYPE_SALE_RETURN;

        const lines = isReturn
          ? [
              { accountId: salesId, debitAmount: netSalesAmt, narration: `Sale Return ${refNumber}` },
              { accountId: outGstId, debitAmount: taxAmt, narration: `Output GST Reversal ${refNumber}` },
              { accountId: cashOrBankId, creditAmount: paidAmt, narration: `Refund via ${payType === 1 ? 'Cash' : 'Bank'}` },
              { accountId: arId, creditAmount: dueAmt, narration: `Credit Note ${refNumber}` },
            ]
          : [
              { accountId: cashOrBankId, debitAmount: paidAmt, narration: `Received via ${payType === 1 ? 'Cash' : 'Bank/UPI'}` },
              { accountId: arId, debitAmount: dueAmt, narration: `Receivable ${refNumber}` },
              { accountId: salesId, creditAmount: netSalesAmt, narration: `${txnType === TXN_TYPE_POS_SALE ? 'POS Sale' : 'Sale Invoice'} ${refNumber}` },
              { accountId: outGstId, creditAmount: taxAmt, narration: `Output GST ${refNumber}` },
            ];

        postBalancedJournal(conn, {
          entryNumber: `JV-${refNumber || `TXN-${txnId}`}`,
          entryDate: input.txn_date,
          referenceNumber: refNumber || `TXN-${txnId}`,
          txnId,
          voucherType: isReturn ? 'CN' : 'S-JV',
          partyName: input.customer_name || 'Walk-in Cash Customer',
          notes: input.txn_notes || (isReturn ? `Sale Return ${refNumber}` : `Sale ${refNumber}`),
          lines,
        });
      }
    }
    // ESTIMATE (27), PROFORMA (83), SALE_ORDER (24), DELIVERY_CHALLAN (30): zero GL posting.
  }

  private reverseAccountingAndInventoryEffects(txn: SalesTransaction): void {
    const conn = this.getConn();

    let stockWasDeducted = false;
    if (txn.txn_type === TXN_TYPE_DELIVERY_CHALLAN) {
      stockWasDeducted = true;
    } else if (txn.txn_type === TXN_TYPE_SALE_INVOICE || txn.txn_type === TXN_TYPE_POS_SALE) {
      let convertedFromChallan = false;
      if (txn.converted_from_txn_id) {
        const source = conn
          .prepare('SELECT txn_type FROM kb_transactions WHERE txn_id = ?')
          .get(txn.converted_from_txn_id) as any;
        if (source && source.txn_type === TXN_TYPE_DELIVERY_CHALLAN) {
          convertedFromChallan = true;
        }
      }
      if (!convertedFromChallan) {
        stockWasDeducted = true;
      }
    }

    const headerStoreId = txn.store_id && txn.store_id > 0 ? txn.store_id : getPrimaryStoreId(conn);

    if (stockWasDeducted) {
      for (const li of txn.line_items) {
        if (li.item_id) {
          const totalQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
          const targetStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : headerStoreId;
          applyWarehouseStockDelta(conn, {
            itemId: li.item_id,
            storeId: targetStoreId,
            quantityDelta: totalQty,
            movementType: 'ADJUSTMENT',
            referenceTxnId: txn.txn_id,
            referenceNumber: txn.txn_ref_number_char,
            notes: `Stock restored on edit/cancel of ${txn.txn_ref_number_char}`,
          });
        }
      }
    } else if (txn.txn_type === TXN_TYPE_SALE_RETURN) {
      for (const li of txn.line_items) {
        if (li.item_id) {
          const totalQty = (li.quantity || 0) + (li.lineitem_free_quantity || 0);
          const targetStoreId = li.lineitem_store_id && li.lineitem_store_id > 0 ? li.lineitem_store_id : headerStoreId;
          applyWarehouseStockDelta(conn, {
            itemId: li.item_id,
            storeId: targetStoreId,
            quantityDelta: -totalQty,
            movementType: 'ADJUSTMENT',
            referenceTxnId: txn.txn_id,
            referenceNumber: txn.txn_ref_number_char,
            notes: `Sale return reversed on edit/cancel of ${txn.txn_ref_number_char}`,
          });
        }
      }
    }

    if (txn.txn_name_id && txn.txn_balance_amount > 0) {
      if (txn.txn_type === TXN_TYPE_SALE_INVOICE || txn.txn_type === TXN_TYPE_POS_SALE) {
        conn
          .prepare('UPDATE kb_names SET amount = amount - ?, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?')
          .run(txn.txn_balance_amount, txn.txn_name_id);
      } else if (txn.txn_type === TXN_TYPE_SALE_RETURN) {
        conn
          .prepare('UPDATE kb_names SET amount = amount + ?, name_date_modified = CURRENT_TIMESTAMP WHERE name_id = ?')
          .run(txn.txn_balance_amount, txn.txn_name_id);
      }
    }

    const prevPayType = Number(txn.txn_payment_type_id ?? 1);
    const prevSettleAccId =
      prevPayType === 1 ? 1 : txn.bank_account_id && txn.bank_account_id > 1 ? txn.bank_account_id : null;
    if ((txn.txn_cash_amount || 0) > 0 && prevSettleAccId) {
      if (txn.txn_type === TXN_TYPE_SALE_INVOICE || txn.txn_type === TXN_TYPE_POS_SALE) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance - ? WHERE account_id = ?')
          .run(txn.txn_cash_amount, prevSettleAccId);
      } else if (txn.txn_type === TXN_TYPE_SALE_RETURN) {
        conn
          .prepare('UPDATE kb_bank_accounts SET current_balance = current_balance + ? WHERE account_id = ?')
          .run(txn.txn_cash_amount, prevSettleAccId);
      }
    }

    deleteJournalsByTxnId(conn, txn.txn_id);
  }

  public updateSalesTransaction(txnId: number, rawInput: CreateSalesTransactionInput): SalesTransaction {
    const input = CreateSalesTransactionSchema.parse(rawInput);
    const conn = this.getConn();

    return conn.transaction(() => {
      const settingsRepo = new SettingsRepository(conn);
      settingsRepo.assertDateNotLocked(input.txn_date);
      assertPeriodNotLocked(conn, input.txn_date, 'update');
      const existing = this.getSalesTransactionById(txnId);
      if (!existing) {
        throw new Error(`Transaction #${txnId} not found.`);
      }
      settingsRepo.assertDateNotLocked(existing.txn_date);
      assertPeriodNotLocked(conn, existing.txn_date, 'edit');
      if (existing.txn_status === TXN_STATUS_CANCELLED) {
        throw new Error('Cancelled transactions cannot be edited.');
      }

      this.reverseAccountingAndInventoryEffects(existing);

      const companyState = this.getCompanyState();
      const placeOfSupply = input.txn_place_of_supply || input.customer_state || companyState;
      const isInterState = isInterStateGstSupply(companyState, placeOfSupply, input.customer_gstin);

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
        amountReceived: input.amount_received,
        isInterState,
      });

      const headerStoreId = input.store_id && input.store_id > 0 ? input.store_id : (existing.store_id || getPrimaryStoreId(conn));
      const desiredRef = (input.txn_ref_number_char || '').trim() || existing.txn_ref_number_char;
      const refNumber = resolveUniqueVoucherNumber(conn, {
        firmId: existing.txn_firm_id || 1,
        txnType: existing.txn_type,
        candidateRef: desiredRef,
        padLength: 5,
        excludeTxnId: txnId,
        syncPrefixSequence: false,
      }).refNumber;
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
            txn_name_id = ?, store_id = ?, salesman_id = ?, bank_account_id = ?, txn_cash_amount = ?, txn_balance_amount = ?, txn_total_amount = ?,
            txn_date = ?, txn_due_date = ?, txn_discount_percent = ?, txn_discount_amount = ?,
            txn_tax_amount = ?, txn_cgst_amount = ?, txn_sgst_amount = ?, txn_igst_amount = ?,
            txn_cess_amount = ?, txn_ref_number_char = ?, txn_status = ?, txn_reverse_charge = ?,
            txn_place_of_supply = ?, txn_round_off_amount = ?, txn_payment_type_id = ?,
            txn_additional_charges_json = ?, txn_notes = ?, txn_terms = ?,
            txn_description = ?, txn_currency_code = ?, txn_exchange_rate = ?, txn_foreign_total = ?,
            txn_date_modified = CURRENT_TIMESTAMP
          WHERE txn_id = ?
        `)
        .run(
          input.txn_name_id || null,
          headerStoreId,
          input.salesman_id || null,
          bankAccountId,
          calc.amountReceived,
          calc.balanceDue,
          calc.finalTotal,
          input.txn_date,
          input.txn_due_date || input.txn_date,
          input.bill_discount_percent || 0,
          calc.billDiscountAmount,
          calc.totalTax,
          calc.totalCgst,
          calc.totalSgst,
          calc.totalIgst,
          calc.totalCess,
          refNumber,
          calc.paymentStatus,
          input.txn_reverse_charge || 0,
          placeOfSupply,
          calc.roundOffAmount,
          input.txn_payment_type_id || 1,
          JSON.stringify(calc.additionalCharges),
          input.txn_notes || '',
          input.txn_terms || '',
          input.customer_name ? `Customer: ${input.customer_name}` : '',
          normalizedCurrencyCode,
          normalizedExchangeRate,
          normalizedForeignTotal,
          txnId
        );

      conn.prepare('DELETE FROM kb_lineitems WHERE lineitem_txn_id = ?').run(txnId);

      const insertLineStmt = conn.prepare(`
        INSERT INTO kb_lineitems (
          lineitem_txn_id, item_id, item_name, quantity, lineitem_free_quantity, priceperunit,
          total_amount, lineitem_tax_amount, lineitem_taxable_amount, lineitem_cgst_amount,
          lineitem_sgst_amount, lineitem_igst_amount, lineitem_cess_amount, lineitem_discount_amount,
          lineitem_discount_percent, lineitem_unit_id, lineitem_tax_id, lineitem_tax_type,
          lineitem_cess_percent, lineitem_additional_cess, lineitem_hsn_sac_code, lineitem_unit_conversion_rate,
          lineitem_store_id, lineitem_batch_number, lineitem_expiry_date, lineitem_mrp
        ) VALUES (
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?, ?
        )
      `);

      for (let i = 0; i < input.line_items.length; i++) {
        const itemInput = input.line_items[i];
        const itemCalc = calc.lines[i];
        insertLineStmt.run(
          txnId,
          itemInput.item_id || null,
          itemInput.item_name,
          itemInput.quantity,
          itemInput.lineitem_free_quantity || 0,
          itemInput.priceperunit,
          itemCalc.lineTotal,
          itemCalc.taxAmount,
          itemCalc.taxableAmount,
          itemCalc.cgst,
          itemCalc.sgst,
          itemCalc.igst,
          itemCalc.cessAmount,
          itemCalc.discountAmount,
          itemInput.discount_percent || 0,
          itemInput.lineitem_unit_id || 1,
          itemInput.lineitem_tax_id || 1,
          itemInput.lineitem_tax_type || 1,
          itemInput.cess_percent || 0,
          itemInput.cess_per_unit || 0,
          itemInput.hsn_sac_code || '',
          itemInput.conversion_rate || 1.0,
          itemInput.lineitem_store_id || headerStoreId,
          itemInput.batch_number || '',
          itemInput.expiry_date || null,
          itemInput.mrp || 0
        );
      }

      this.applyAccountingAndInventoryEffects(
        existing.txn_type,
        {
          ...input,
          store_id: headerStoreId,
          bank_account_id: bankAccountId,
          converted_from_txn_id: existing.converted_from_txn_id || undefined,
        },
        calc,
        txnId,
        refNumber
      );

      recordTransactionGraphLazy(txnId, conn, false);
      const updated = this.getSalesTransactionById(txnId)!;
      ActivityLoggerService.log(
        {
          actionType: 'UPDATE',
          moduleName: 'Sale',
          description: `Updated Sale document ${updated.txn_ref_number_char} (Customer: ${updated.customer_name || 'Walk-in'}, Amount: ₹${Number(updated.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'invoice',
          entityId: updated.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'SALE',
        entityId: txnId,
        refNumber: updated.txn_ref_number_char,
        action: 'UPDATE',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: existing.txn_date, total: existing.txn_total_amount, balance: existing.txn_balance_amount, party: existing.customer_name },
        after: { txn_date: updated.txn_date, total: updated.txn_total_amount, balance: updated.txn_balance_amount, party: updated.customer_name },
      });
      return updated;
    });
  }

  public cancelSalesTransaction(txnId: number): boolean {
    const conn = this.getConn();

    return conn.transaction(() => {
      const txn = this.getSalesTransactionById(txnId);
      if (!txn || txn.txn_status === TXN_STATUS_CANCELLED) {
        return false;
      }
      new SettingsRepository(conn).assertDateNotLocked(txn.txn_date);
      assertPeriodNotLocked(conn, txn.txn_date, 'cancel');

      this.reverseAccountingAndInventoryEffects(txn);

      // 3. Mark transaction as Cancelled
      conn
        .prepare('UPDATE kb_transactions SET txn_status = ?, txn_date_modified = CURRENT_TIMESTAMP WHERE txn_id = ?')
        .run(TXN_STATUS_CANCELLED, txnId);

      recordTransactionGraphLazy(txnId, conn, true);
      ActivityLoggerService.log(
        {
          actionType: 'DELETE',
          moduleName: 'Sale',
          description: `Cancelled Sale document ${txn.txn_ref_number_char || `#${txnId}`} (Customer: ${txn.customer_name || 'Walk-in'}, Amount: ₹${Number(txn.txn_total_amount || 0).toFixed(2)})`,
          entityType: 'invoice',
          entityId: txn.txn_ref_number_char || txnId,
        },
        conn
      );
      logVoucherAudit(conn, {
        entityType: 'SALE',
        entityId: txnId,
        refNumber: txn.txn_ref_number_char,
        action: 'CANCEL',
        actor: ActivityLoggerService.getCurrentActor()?.userName || 'Owner',
        before: { txn_date: txn.txn_date, total: txn.txn_total_amount, balance: txn.txn_balance_amount, party: txn.customer_name },
      });
      return true;
    });
  }

  public convertTransaction(sourceTxnId: number, targetTxnType: number): SalesTransaction {
    const source = this.getSalesTransactionById(sourceTxnId);
    if (!source) {
      throw new Error(`Source transaction #${sourceTxnId} not found.`);
    }

    const payload: CreateSalesTransactionInput = {
      txn_type: targetTxnType,
      txn_sub_type: source.txn_sub_type,
      txn_name_id: source.txn_name_id,
      customer_name: source.customer_name,
      customer_phone: source.customer_phone,
      customer_address: source.customer_address,
      customer_gstin: source.customer_gstin,
      customer_state: source.txn_place_of_supply,
      txn_date: todayLocalYMD(),
      txn_due_date: todayLocalYMD(),
      txn_place_of_supply: source.txn_place_of_supply,
      txn_reverse_charge: source.txn_reverse_charge,
      txn_payment_type_id: source.txn_payment_type_id,
      amount_received: 0,
      bill_discount_percent: source.txn_discount_percent,
      bill_discount_amount: source.txn_discount_amount,
      auto_round_off: true,
      additional_charges: (source.additional_charges || []).map((ac) => ({
        name: ac.name,
        baseAmount: ac.baseAmount,
        taxRatePercent: ac.taxRatePercent,
        sacCode: ac.sacCode,
      })),
      txn_notes: source.txn_notes || `Converted from ${source.txn_ref_number_char}`,
      txn_terms: source.txn_terms || '',
      store_id: source.store_id || 1,
      converted_from_txn_id: sourceTxnId,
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
        hsn_sac_code: li.hsn_sac_code,
        conversion_rate: li.conversion_rate,
        mrp: li.mrp || 0,
        lineitem_free_quantity: li.lineitem_free_quantity || 0,
        batch_number: li.batch_number || '',
        expiry_date: li.expiry_date || undefined,
        lineitem_store_id: li.lineitem_store_id || source.store_id || 1,
      })),
    };

    const createdTxn = this.createSalesTransaction(payload);

    // Bidirectional Sync (Phase 38): Converting an Online Sale Order into a Sale Invoice
    // also updates the linked record in online_store_orders and logs conversion atomically.
    const conn = this.getConn();
    if (
      (targetTxnType === TXN_TYPE_SALE_INVOICE || targetTxnType === TXN_TYPE_POS_SALE) &&
      source.txn_type === TXN_TYPE_SALE_ORDER
    ) {
      try {
        conn
          .prepare('UPDATE kb_transactions SET txn_status = ? WHERE txn_id = ?')
          .run(TXN_STATUS_PAID, sourceTxnId);

        const onlineId =
          source.online_order_id != null
            ? Number(source.online_order_id)
            : (conn
                .prepare(
                  'SELECT order_id FROM online_store_orders WHERE linked_sale_order_txn_id = ? LIMIT 1'
                )
                .get(sourceTxnId) as { order_id?: number } | undefined)?.order_id;

        if (onlineId) {
          conn
            .prepare(
              `UPDATE online_store_orders SET
                 status = 'CONVERTED',
                 converted_txn_id = ?,
                 converted_ref_number = ?,
                 updated_at = CURRENT_TIMESTAMP
               WHERE order_id = ?`
            )
            .run(createdTxn.txn_id, createdTxn.txn_ref_number_char, onlineId);

          conn
            .prepare(
              `INSERT INTO online_store_sync_logs (action, status, items_count, details)
               VALUES ('CONVERTED_FROM_SALE_ORDER', 'SUCCESS', ?, ?)`
            )
            .run(
              createdTxn.line_items?.length || source.line_items.length,
              `Sale Order ${source.txn_ref_number_char} converted to Invoice ${createdTxn.txn_ref_number_char}; linked Online Order #${onlineId} marked CONVERTED.`
            );
        }
      } catch (err) {
        console.warn('[SalesRepo] Online order bidirectional sync warning:', err);
      }
    }

    return createdTxn;
  }

  public getSalesTransactionById(txnId: number): SalesTransaction | null {
    const conn = this.getConn();
    const query = `
      SELECT t.*, 
             n.full_name AS customer_name,
             n.phone_number AS customer_phone,
             n.email AS customer_email,
             n.name_gstin_number AS customer_gstin,
             n.address AS customer_address,
             n.name_shipping_address AS customer_shipping_address,
             n.name_shipping_pincode AS customer_shipping_pincode,
             n.pincode AS customer_pincode,
             n.name_state AS customer_state,
             p.payment_type_name,
             s.store_name,
             parent.txn_ref_number_char AS converted_from_ref_number,
             oso.order_code AS online_order_code,
             oso.status AS online_order_status
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN kb_paymentTypes p ON t.txn_payment_type_id = p.payment_type_id
      LEFT JOIN stores s ON COALESCE(t.store_id, 1) = s.store_id
      LEFT JOIN kb_transactions parent ON t.converted_from_txn_id = parent.txn_id
      LEFT JOIN online_store_orders oso ON t.online_order_id = oso.order_id
      WHERE t.txn_id = ?
    `;

    const row = conn.prepare(query).get(txnId) as any;
    if (!row) return null;

    // Load line items
    const lineQuery = `
      SELECT l.*,
             u.unit_name,
             u.unit_short_name,
             t.tax_code_name,
             t.tax_rate,
             i.item_code,
             i.item_hsn_sac_code AS master_hsn_sac_code
      FROM kb_lineitems l
      LEFT JOIN kb_item_units u ON l.lineitem_unit_id = u.unit_id
      LEFT JOIN kb_tax_code t ON l.lineitem_tax_id = t.tax_code_id
      LEFT JOIN kb_items i ON l.item_id = i.item_id
      WHERE l.lineitem_txn_id = ?
      ORDER BY l.lineitem_id ASC
    `;

    const lines = conn.prepare(lineQuery).all(txnId) as any[];

    let additionalCharges: any[] = [];
    try {
      if (row.txn_additional_charges_json) {
        additionalCharges = JSON.parse(row.txn_additional_charges_json);
      }
    } catch {
      additionalCharges = [];
    }

    // Load split payment rows from txn_payment_splits (for imported/split-paid bills) without duplicating txn_cash_amount
    let payments: Array<{ mode: string; amount: number; reference?: string; bank_account_id?: number }> = [];
    try {
      const hasSplitsTable = conn
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='txn_payment_splits'")
        .get();
      if (hasSplitsTable) {
        const splitRows = conn
          .prepare(`
            SELECT s.bank_account_id, s.amount, s.payment_reference,
                   COALESCE(NULLIF(TRIM(b.account_display_name), ''), 'Cash') AS mode_name
            FROM txn_payment_splits s
            LEFT JOIN kb_bank_accounts b ON s.bank_account_id = b.account_id
            WHERE s.txn_id = ?
            ORDER BY s.id ASC
          `)
          .all(txnId) as Array<{
          bank_account_id: number;
          amount: number;
          payment_reference?: string;
          mode_name: string;
        }>;
        payments = splitRows.map((sr) => ({
          mode: sr.mode_name || 'Cash',
          amount: Number(sr.amount) || 0,
          reference: sr.payment_reference || '',
          bank_account_id: Number(sr.bank_account_id) || 1,
        }));
      }
    } catch {
      payments = [];
    }

    return {
      txn_id: row.txn_id,
      txn_date_created: row.txn_date_created,
      txn_date_modified: row.txn_date_modified,
      txn_name_id: row.txn_name_id,
      customer_name: row.customer_name || (row.txn_description?.replace('Customer: ', '') || 'Walk-in Cash Customer'),
      customer_phone: row.customer_phone || '',
      customer_email: row.customer_email || '',
      customer_gstin: row.customer_gstin || '',
      customer_address: row.customer_address || '',
      txn_firm_id: row.txn_firm_id,
      store_id: row.store_id || 1,
      store_name: row.store_name || 'Main Warehouse / Store',
      txn_cash_amount: row.txn_cash_amount,
      txn_balance_amount: row.txn_balance_amount,
      txn_total_amount: row.txn_total_amount,
      txn_type: row.txn_type,
      txn_sub_type: row.txn_sub_type || 1,
      txn_date: row.txn_date,
      txn_due_date: row.txn_due_date,
      txn_discount_percent: row.txn_discount_percent,
      txn_discount_amount: row.txn_discount_amount,
      txn_tax_amount: row.txn_tax_amount,
      txn_cgst_amount: row.txn_cgst_amount || 0,
      txn_sgst_amount: row.txn_sgst_amount || 0,
      txn_igst_amount: row.txn_igst_amount || 0,
      txn_cess_amount: row.txn_cess_amount || 0,
      txn_ref_number_char: row.txn_ref_number_char,
      txn_status: row.txn_status,
      txn_reverse_charge: row.txn_reverse_charge,
      txn_place_of_supply: row.txn_place_of_supply,
      txn_round_off_amount: row.txn_round_off_amount,
      txn_payment_type_id: row.txn_payment_type_id,
      bank_account_id: row.bank_account_id ?? null,
      is_online_order: Number(row.is_online_order || 0),
      online_order_id: row.online_order_id ?? null,
      online_order_code: row.online_order_code || '',
      online_order_status: row.online_order_status || '',
      converted_to_ref_number: row.converted_to_ref_number || '',
      payment_type_name: row.payment_type_name || 'Cash',
      txn_description: row.txn_description,
      txn_notes: row.txn_notes || '',
      txn_terms: row.txn_terms || '',
      converted_from_txn_id: row.converted_from_txn_id,
      converted_from_ref_number: row.converted_from_ref_number,
      txn_currency_code: row.txn_currency_code || '',
      txn_exchange_rate: Number(row.txn_exchange_rate) > 0 ? Number(row.txn_exchange_rate) : 1,
      txn_foreign_total: Number(row.txn_foreign_total || 0),
      additional_charges: additionalCharges,
      ...(payments.length > 0 ? { payments } : {}),
      line_items: lines.map((l) => ({
        lineitem_id: l.lineitem_id,
        lineitem_txn_id: l.lineitem_txn_id,
        item_id: l.item_id,
        item_name: l.item_name,
        quantity: l.quantity,
        lineitem_free_quantity: l.lineitem_free_quantity || 0,
        priceperunit: l.priceperunit,
        total_amount: l.total_amount,
        lineitem_tax_amount: l.lineitem_tax_amount,
        lineitem_taxable_amount: l.lineitem_taxable_amount,
        lineitem_cgst_amount: l.lineitem_cgst_amount,
        lineitem_sgst_amount: l.lineitem_sgst_amount,
        lineitem_igst_amount: l.lineitem_igst_amount,
        lineitem_cess_amount: l.lineitem_cess_amount,
        lineitem_discount_amount: l.lineitem_discount_amount,
        discount_percent: l.lineitem_discount_percent,
        discount_amount: l.lineitem_discount_amount,
        lineitem_unit_id: l.lineitem_unit_id,
        unit_name: l.unit_name || 'PCS',
        lineitem_tax_id: l.lineitem_tax_id,
        tax_rate: l.tax_rate || 0,
        lineitem_tax_type: (l.lineitem_tax_type === 2 ? 2 : 1) as 1 | 2,
        cess_percent: l.lineitem_cess_percent || 0,
        cess_per_unit: l.lineitem_additional_cess || 0,
        hsn_sac_code:
          String(l.lineitem_hsn_sac_code || '').trim() ||
          String(l.master_hsn_sac_code || '').trim() ||
          '',
        item_code: l.item_code || '',
        conversion_rate: l.lineitem_unit_conversion_rate || 1.0,
        lineitem_store_id: l.lineitem_store_id || row.store_id || 1,
        batch_number: l.lineitem_batch_number || '',
        expiry_date: l.lineitem_expiry_date || '',
        mrp: l.lineitem_mrp || 0,
        serial_numbers: [],
      })),
    };
  }

  public listSalesTransactions(filter?: SalesFilter): SalesTransaction[] {
    const conn = this.getConn();
    let query = `
      SELECT t.*, 
             n.full_name AS customer_name,
             n.phone_number AS customer_phone,
             n.email AS customer_email,
             n.name_gstin_number AS customer_gstin,
             p.payment_type_name,
             parent.txn_ref_number_char AS converted_from_ref_number,
             oso.order_code AS online_order_code,
             oso.status AS online_order_status
      FROM kb_transactions t
      LEFT JOIN kb_names n ON t.txn_name_id = n.name_id
      LEFT JOIN kb_paymentTypes p ON t.txn_payment_type_id = p.payment_type_id
      LEFT JOIN kb_transactions parent ON t.converted_from_txn_id = parent.txn_id
      LEFT JOIN online_store_orders oso ON t.online_order_id = oso.order_id
      WHERE COALESCE(t.is_deleted, 0) = 0
    `;
    const params: any[] = [];

    if (filter?.txn_type === TXN_TYPE_POS_SALE) {
      query += ` AND (t.txn_type = ${TXN_TYPE_POS_SALE} OR (t.txn_type = ${TXN_TYPE_SALE_INVOICE} AND t.txn_sub_type = ${TXN_SUB_TYPE_POS}))`;
    } else if (filter?.txn_type === TXN_TYPE_SALE_ORDER) {
      query += ' AND t.txn_type = ? AND COALESCE(t.is_online_order, 0) = 0';
      params.push(filter.txn_type);
    } else if (filter?.txn_type) {
      query += ' AND t.txn_type = ?';
      params.push(filter.txn_type);
    } else {
      // Default to sales related documents (excluding legacy auto-linked online sale orders)
      query += ` AND (t.txn_type IN (${TXN_TYPE_SALE_INVOICE}, ${TXN_TYPE_ESTIMATE}, ${TXN_TYPE_DELIVERY_CHALLAN}, ${TXN_TYPE_SALE_RETURN}, ${TXN_TYPE_PROFORMA_INVOICE}, ${TXN_TYPE_POS_SALE}) OR (t.txn_type = ${TXN_TYPE_SALE_ORDER} AND COALESCE(t.is_online_order, 0) = 0))`;
    }

    if (filter?.sub_type) {
      query += ' AND t.txn_sub_type = ?';
      params.push(filter.sub_type);
    }

    if (filter?.status) {
      query += ' AND t.txn_status = ?';
      params.push(filter.status);
    }

    if (filter?.name_id) {
      query += ' AND t.txn_name_id = ?';
      params.push(filter.name_id);
    }

    if (filter?.start_date) {
      query += ' AND t.txn_date >= ?';
      params.push(filter.start_date);
    }

    if (filter?.end_date) {
      const end = String(filter.end_date).trim();
      const normalizedEnd = /^\d{4}-\d{2}-\d{2}$/.test(end) ? `${end} 23:59:59` : end;
      query += ' AND t.txn_date <= ?';
      params.push(normalizedEnd);
    }

    if (filter?.search && filter.search.trim()) {
      const term = `%${filter.search.trim()}%`;
      query += ' AND (t.txn_ref_number_char LIKE ? OR n.full_name LIKE ? OR n.phone_number LIKE ?)';
      params.push(term, term, term);
    }

    query += ' ORDER BY t.txn_date DESC, t.txn_id DESC';

    const rawLimit = Number((filter as any)?.limit);
    const rawOffset = Number((filter as any)?.offset);
    if (Number.isFinite(rawLimit) && rawLimit > 0) {
      query += ' LIMIT ? OFFSET ?';
      params.push(Math.min(5000, Math.floor(rawLimit)), Math.max(0, Number.isFinite(rawOffset) ? Math.floor(rawOffset) : 0));
    } else {
      // Always bound list queries to prevent pulling 14,000+ rows over IPC on wide date/search filters
      query += ' LIMIT 500';
    }

    const rows = conn.prepare(query).all(...params) as any[];

    // Single batched lookup for converted_to_ref_number (replaces O(N^2) correlated subquery)
    const convertedToMap = new Map<number, string>();
    if (rows.length > 0) {
      const ids = rows.map((r) => Number(r.txn_id)).filter((id) => Number.isFinite(id) && id > 0);
      if (ids.length > 0) {
        const CHUNK = 500;
        for (let i = 0; i < ids.length; i += CHUNK) {
          const slice = ids.slice(i, i + CHUNK);
          const placeholders = slice.map(() => '?').join(',');
          const childRows = conn
            .prepare(
              `SELECT converted_from_txn_id, txn_ref_number_char
               FROM kb_transactions
               WHERE converted_from_txn_id IN (${placeholders})
                 AND COALESCE(is_deleted, 0) = 0
                 AND txn_type IN (${TXN_TYPE_SALE_INVOICE}, ${TXN_TYPE_POS_SALE})
               ORDER BY txn_id DESC`
            )
            .all(...slice) as Array<{ converted_from_txn_id: number; txn_ref_number_char: string }>;
          for (const cr of childRows) {
            if (!convertedToMap.has(cr.converted_from_txn_id)) {
              convertedToMap.set(cr.converted_from_txn_id, cr.txn_ref_number_char || '');
            }
          }
        }
      }
    }

    return rows.map((row) => {
      let additionalCharges: any[] = [];
      try {
        if (row.txn_additional_charges_json) {
          additionalCharges = JSON.parse(row.txn_additional_charges_json);
        }
      } catch {
        additionalCharges = [];
      }

      return {
        txn_id: row.txn_id,
        txn_date_created: row.txn_date_created,
        txn_date_modified: row.txn_date_modified,
        txn_name_id: row.txn_name_id,
        customer_name: row.customer_name || (row.txn_description?.replace('Customer: ', '') || 'Walk-in Cash Customer'),
        customer_phone: row.customer_phone || '',
        customer_email: row.customer_email || '',
        customer_gstin: row.customer_gstin || '',
        customer_address: '',
        txn_firm_id: row.txn_firm_id,
        txn_cash_amount: row.txn_cash_amount,
        txn_balance_amount: row.txn_balance_amount,
        txn_total_amount: row.txn_total_amount,
        txn_type: row.txn_type,
        txn_sub_type: row.txn_sub_type || 1,
        txn_date: row.txn_date,
        txn_due_date: row.txn_due_date,
        txn_discount_percent: row.txn_discount_percent,
        txn_discount_amount: row.txn_discount_amount,
        txn_tax_amount: row.txn_tax_amount,
        txn_cgst_amount: row.txn_cgst_amount || 0,
        txn_sgst_amount: row.txn_sgst_amount || 0,
        txn_igst_amount: row.txn_igst_amount || 0,
        txn_cess_amount: row.txn_cess_amount || 0,
        txn_ref_number_char: row.txn_ref_number_char,
        txn_status: row.txn_status,
        txn_reverse_charge: row.txn_reverse_charge,
        txn_place_of_supply: row.txn_place_of_supply,
        txn_round_off_amount: row.txn_round_off_amount,
        txn_payment_type_id: row.txn_payment_type_id,
        bank_account_id: row.bank_account_id ?? null,
        payment_type_name: row.payment_type_name || 'Cash',
        txn_description: row.txn_description,
        txn_notes: row.txn_notes || '',
        txn_terms: row.txn_terms || '',
        converted_from_txn_id: row.converted_from_txn_id,
        converted_from_ref_number: row.converted_from_ref_number,
        converted_to_ref_number: convertedToMap.get(Number(row.txn_id)) || '',
        is_online_order: Number(row.is_online_order || 0),
        online_order_id: row.online_order_id ?? null,
        online_order_code: row.online_order_code || '',
        online_order_status: row.online_order_status || '',
        txn_currency_code: row.txn_currency_code || '',
        txn_exchange_rate: Number(row.txn_exchange_rate) > 0 ? Number(row.txn_exchange_rate) : 1,
        txn_foreign_total: Number(row.txn_foreign_total || 0),
        additional_charges: additionalCharges,
        line_items: [], // Left empty for list performance; load in getById
      };
    });
  }

  public getSalesSummaryStats(filter?: SalesFilter): SalesSummaryStats {
    const conn = this.getConn();
    const where: string[] = [
      `txn_status != ${TXN_STATUS_CANCELLED}`,
      'COALESCE(is_deleted, 0) = 0',
    ];
    const params: any[] = [];

    if (filter?.txn_type === TXN_TYPE_POS_SALE) {
      where.push(`(txn_type = ${TXN_TYPE_POS_SALE} OR (txn_type = ${TXN_TYPE_SALE_INVOICE} AND txn_sub_type = ${TXN_SUB_TYPE_POS}))`);
    } else if (filter?.txn_type) {
      where.push('txn_type = ?');
      params.push(filter.txn_type);
    } else {
      where.push(`txn_type IN (${TXN_TYPE_SALE_INVOICE}, ${TXN_TYPE_POS_SALE})`);
    }
    if (filter?.status) {
      where.push('txn_status = ?');
      params.push(filter.status);
    }
    if (filter?.name_id) {
      where.push('txn_name_id = ?');
      params.push(filter.name_id);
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
      const term = `%${filter.search.trim()}%`;
      where.push(`(txn_ref_number_char LIKE ? OR EXISTS (SELECT 1 FROM kb_names n WHERE n.name_id = kb_transactions.txn_name_id AND (n.full_name LIKE ? OR n.phone_number LIKE ?)))`);
      params.push(term, term, term);
    }

    const tTotal = SQL_TXN_TOTAL('kb_transactions');
    const tSettled = SQL_BILL_SETTLED_AMOUNT('kb_transactions');
    const tBal = SQL_BILL_BALANCE_DUE('kb_transactions');
    const query = `
      SELECT 
        COALESCE(SUM(${tTotal}), 0) AS total_sales,
        COALESCE(SUM(${tSettled}), 0) AS total_received,
        COALESCE(SUM(${tBal}), 0) AS total_balance,
        COUNT(txn_id) AS total_count,
        COALESCE(SUM(CASE WHEN txn_status = ${TXN_STATUS_PAID} THEN 1 ELSE 0 END), 0) AS paid_count,
        COALESCE(SUM(CASE WHEN txn_status = ${TXN_STATUS_UNPAID} THEN 1 ELSE 0 END), 0) AS unpaid_count,
        COALESCE(SUM(CASE WHEN txn_status = ${TXN_STATUS_PARTIAL} THEN 1 ELSE 0 END), 0) AS partial_count
      FROM kb_transactions
      WHERE ${where.join(' AND ')}
    `;

    const row = conn.prepare(query).get(...params) as any;

    return {
      totalSalesAmount: row ? row.total_sales : 0,
      totalReceivedAmount: row ? row.total_received : 0,
      totalBalanceDue: row ? row.total_balance : 0,
      totalInvoicesCount: row ? row.total_count : 0,
      paidInvoicesCount: row ? row.paid_count : 0,
      unpaidInvoicesCount: row ? row.unpaid_count : 0,
      partialInvoicesCount: row ? row.partial_count : 0,
    };
  }

  public listPaymentTypes(): { payment_type_id: number; payment_type_name: string }[] {
    const conn = this.getConn();
    return conn
      .prepare('SELECT payment_type_id, payment_type_name FROM kb_paymentTypes WHERE is_active = 1 ORDER BY payment_type_id ASC')
      .all() as any[];
  }

  public listPrefixes(): { prefix_id: number; voucher_type: number; prefix_val: string; sequence_num: number }[] {
    const conn = this.getConn();
    return conn.prepare('SELECT * FROM kb_prefix ORDER BY prefix_id ASC').all() as any[];
  }
}
