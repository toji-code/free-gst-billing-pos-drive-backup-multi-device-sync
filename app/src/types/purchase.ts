import { z } from 'zod';
import {
  LineItemSchema,
  TXN_STATUS_CANCELLED,
  TXN_STATUS_PAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_UNPAID,
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from './transaction';
import { AdditionalChargeInput, AdditionalChargeResult } from '../utils/gst-calculator';

export {
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
  TXN_STATUS_UNPAID,
  TXN_STATUS_PARTIAL,
  TXN_STATUS_PAID,
  TXN_STATUS_CANCELLED,
};

export const CreatePurchaseTransactionSchema = z.object({
  txn_type: z
    .union([
      z.literal(TXN_TYPE_PURCHASE_BILL),
      z.literal(TXN_TYPE_PURCHASE_ORDER),
      z.literal(TXN_TYPE_PURCHASE_RETURN),
    ])
    .default(TXN_TYPE_PURCHASE_BILL),
  txn_ref_number_char: z.string().optional(),
  txn_name_id: z.number().nullable().optional(),
  supplier_name: z.string().nullable().optional(),
  supplier_phone: z.string().nullable().optional(),
  supplier_gstin: z.string().nullable().optional(),
  supplier_state: z.string().nullable().optional(),
  supplier_address: z.string().nullable().optional(),
  supplier_invoice_number: z.string().nullable().optional().default(''),
  supplier_invoice_date: z.string().nullable().optional().default(''),
  txn_itc_applicable: z.number().default(1), // 1 = Eligible, 0 = Ineligible / Blocked Sec 17(5)
  txn_reverse_charge: z.number().default(0),
  store_id: z.number().default(1), // Warehouse
  txn_date: z.string().min(1, 'Purchase date is required'),
  txn_due_date: z.string().nullable().optional(),
  txn_place_of_supply: z.string().nullable().optional(),
  txn_payment_type_id: z.number().default(1),
  bank_account_id: z.number().nullable().optional(),
  amount_paid: z.number().default(0),
  bill_discount_percent: z.number().default(0),
  bill_discount_amount: z.number().default(0),
  auto_round_off: z.boolean().default(true),
  update_purchase_price: z.boolean().default(false),
  additional_charges: z
    .array(
      z.object({
        name: z.string(),
        baseAmount: z.number(),
        taxRatePercent: z.number().optional().default(0),
        sacCode: z.string().optional(),
      })
    )
    .optional()
    .default([]),
  txn_notes: z.string().nullable().optional().default(''),
  txn_terms: z.string().nullable().optional().default(''),
  converted_from_txn_id: z.number().nullable().optional(),
  txn_currency_code: z.string().max(12).optional().default(''),
  txn_exchange_rate: z.number().positive().optional().default(1),
  txn_foreign_total: z.number().min(0).optional().default(0),
  line_items: z.array(LineItemSchema).min(1, 'At least one line item is required'),
});

export type CreatePurchaseTransactionInput = z.input<typeof CreatePurchaseTransactionSchema>;

export interface PurchaseLineItem {
  lineitem_id: number;
  lineitem_txn_id: number;
  item_id?: number | null;
  item_name: string;
  item_code?: string;
  quantity: number;
  lineitem_free_quantity?: number;
  priceperunit: number;
  discount_percent: number;
  discount_amount: number;
  tax_rate: number;
  lineitem_tax_id: number;
  lineitem_tax_type: 1 | 2;
  cess_percent: number;
  cess_per_unit: number;
  hsn_sac_code?: string;
  unit_name?: string;
  lineitem_unit_id: number;
  conversion_rate: number;
  lineitem_store_id?: number;
  store_name?: string;
  batch_number?: string;
  mfg_date?: string;
  expiry_date?: string;
  mrp?: number;
  serial_numbers?: string[];
  total_amount: number;
  lineitem_tax_amount: number;
  lineitem_taxable_amount: number;
  lineitem_cgst_amount: number;
  lineitem_sgst_amount: number;
  lineitem_igst_amount: number;
  lineitem_cess_amount: number;
}

export interface PurchaseTransaction {
  txn_id: number;
  txn_date_created: string;
  txn_date_modified: string;
  txn_name_id: number | null;
  supplier_name?: string;
  supplier_phone?: string;
  supplier_gstin?: string;
  supplier_address?: string;
  supplier_invoice_number?: string;
  supplier_invoice_date?: string;
  txn_firm_id: number;
  store_id: number;
  store_name?: string;
  txn_cash_amount: number;      // Amount Paid
  txn_balance_amount: number;   // Balance Due (Payable)
  txn_total_amount: number;     // Grand Total
  txn_type: number;
  txn_sub_type: number;
  txn_date: string;
  txn_due_date?: string;
  txn_discount_percent: number;
  txn_discount_amount: number;
  txn_tax_amount: number;
  txn_cgst_amount: number;
  txn_sgst_amount: number;
  txn_igst_amount: number;
  txn_cess_amount: number;
  txn_ref_number_char: string;
  txn_status: number;
  txn_reverse_charge: number;
  txn_itc_applicable: number;
  txn_place_of_supply?: string;
  txn_round_off_amount: number;
  txn_payment_type_id: number;
  bank_account_id?: number | null;
  payment_type_name?: string;
  txn_notes?: string;
  txn_terms?: string;
  converted_from_txn_id?: number | null;
  converted_from_ref_number?: string;
  txn_currency_code?: string;
  txn_exchange_rate?: number;
  txn_foreign_total?: number;
  additional_charges: AdditionalChargeResult[];
  line_items: PurchaseLineItem[];
}

export interface PurchaseSummaryStats {
  totalPurchasesAmount: number;
  totalPaidAmount: number;
  totalBalanceDue: number; // Accounts Payable
  totalEligibleITC: number;
  totalBillsCount: number;
  paidBillsCount: number;
  unpaidBillsCount: number;
  partialBillsCount: number;
}

export interface PurchaseFilter {
  txn_type?: number;
  status?: number;
  name_id?: number;
  store_id?: number;
  search?: string;
  start_date?: string;
  end_date?: string;
}
