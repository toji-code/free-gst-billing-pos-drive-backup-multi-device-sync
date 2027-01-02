import { z } from 'zod';
import { AdditionalChargeInput, AdditionalChargeResult, LineItemResult } from '../utils/gst-calculator';

// Transaction Type Constants
export const TXN_TYPE_SALE_INVOICE = 1;
export const TXN_TYPE_PURCHASE_BILL = 2;
export const TXN_TYPE_PAYMENT_IN = 3;
export const TXN_TYPE_PAYMENT_OUT = 4;
export const TXN_TYPE_EXPENSE = 7;
export const TXN_TYPE_STOCK_ADD = 11;
export const TXN_TYPE_STOCK_REDUCE = 12;
export const TXN_TYPE_CASH_ADD = 19;
export const TXN_TYPE_CASH_REDUCE = 20;
export const TXN_TYPE_SALE_RETURN = 21; // Credit Note
export const TXN_TYPE_PURCHASE_RETURN = 23; // Debit Note
export const TXN_TYPE_SALE_ORDER = 24;
export const TXN_TYPE_BANK_TO_BANK = 25; // Contra
export const TXN_TYPE_ESTIMATE = 27; // Quotation
export const TXN_TYPE_PURCHASE_ORDER = 28;
export const TXN_TYPE_DELIVERY_CHALLAN = 30;
export const TXN_TYPE_JOURNAL_ENTRY = 40;
export const TXN_TYPE_CHEQUE_TRANSFER = 45;
export const TXN_TYPE_MANUFACTURING_OUT = 52;
export const TXN_TYPE_MANUFACTURING_IN = 53;
export const TXN_TYPE_CANCELLED_INVOICE = 65;
export const TXN_TYPE_STOCK_TRANSFER = 66;
export const TXN_TYPE_PROFORMA_INVOICE = 83;
export const TXN_TYPE_POS_SALE = 101;

// Sub Types
export const TXN_SUB_TYPE_STANDARD = 1;
export const TXN_SUB_TYPE_POS = 3;
export const TXN_SUB_TYPE_LITE = 5;

// Status Constants
export const TXN_STATUS_UNPAID = 1;
export const TXN_STATUS_PARTIAL = 2;
export const TXN_STATUS_PAID = 3;
export const TXN_STATUS_CANCELLED = 4;

export const LineItemSchema = z.object({
  lineitem_id: z.number().optional(),
  item_id: z.number().nullable().optional(),
  item_name: z.string().min(1, 'Item name is required'),
  quantity: z.number().positive('Quantity must be greater than 0'),
  lineitem_free_quantity: z.number().min(0).optional().default(0),
  priceperunit: z.number().min(0, 'Price must be non-negative'),
  discount_percent: z.number().min(0).max(100).optional().default(0),
  discount_amount: z.number().min(0).optional().default(0),
  lineitem_unit_id: z.number().optional().default(1),
  unit_name: z.string().optional(),
  lineitem_tax_id: z.number().optional().default(1),
  tax_rate: z.number().optional().default(0),
  lineitem_tax_type: z.union([z.literal(1), z.literal(2)]).optional().default(1), // 1=Exclusive, 2=Inclusive
  cess_percent: z.number().optional().default(0),
  cess_per_unit: z.number().optional().default(0),
  hsn_sac_code: z.string().optional().default(''),
  batch_number: z.string().optional(),
  mfg_date: z.string().optional(),
  expiry_date: z.string().optional(),
  mrp: z.number().optional().default(0),
  serial_numbers: z.array(z.string()).optional().default([]),
  serial_number: z.string().optional(),
  conversion_rate: z.number().optional().default(1.0),
  lineitem_store_id: z.number().nullable().optional(),
});

export type CreateLineItemInput = z.input<typeof LineItemSchema>;

export const CreateSalesTransactionSchema = z.object({
  txn_type: z.number().default(TXN_TYPE_SALE_INVOICE),
  txn_sub_type: z.number().default(TXN_SUB_TYPE_STANDARD),
  txn_ref_number_char: z.string().optional(),
  txn_name_id: z.number().nullable().optional(),
  customer_name: z.string().optional(),
  customer_phone: z.string().optional(),
  customer_email: z.string().optional(),
  customer_address: z.string().optional(),
  customer_gstin: z.string().optional(),
  customer_state: z.string().optional(),
  txn_date: z.string().min(1, 'Invoice date is required'),
  txn_due_date: z.string().optional(),
  txn_place_of_supply: z.string().optional(),
  txn_reverse_charge: z.number().default(0),
  txn_payment_type_id: z.number().default(1),
  bank_account_id: z.number().nullable().optional(),
  amount_received: z.number().default(0),
  bill_discount_percent: z.number().default(0),
  bill_discount_amount: z.number().default(0),
  auto_round_off: z.boolean().default(true),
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
  txn_notes: z.string().optional().default(''),
  txn_terms: z.string().optional().default(''),
  store_id: z.number().optional().default(1),
  salesman_id: z.number().nullable().optional(),
  converted_from_txn_id: z.number().nullable().optional(),
  is_online_order: z.number().optional().default(0),
  online_order_id: z.number().nullable().optional(),
  txn_currency_code: z.string().max(12).optional().default(''),
  txn_exchange_rate: z.number().positive().optional().default(1),
  txn_foreign_total: z.number().min(0).optional().default(0),
  line_items: z.array(LineItemSchema).min(1, 'At least one line item is required'),
});

export type CreateSalesTransactionInput = z.input<typeof CreateSalesTransactionSchema>;

export interface TransactionLineItem extends z.infer<typeof LineItemSchema> {
  lineitem_id: number;
  lineitem_txn_id: number;
  total_amount: number;
  lineitem_tax_amount: number;
  lineitem_taxable_amount: number;
  lineitem_cgst_amount: number;
  lineitem_sgst_amount: number;
  lineitem_igst_amount: number;
  lineitem_cess_amount: number;
  lineitem_hsn_sac_code?: string;
  item_code?: string;
}

export interface SalesTransaction {
  txn_id: number;
  txn_date_created: string;
  txn_date_modified: string;
  txn_name_id: number | null;
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string;
  customer_gstin?: string;
  customer_address?: string;
  customer_shipping_address?: string;
  customer_shipping_pincode?: string;
  customer_pincode?: string;
  customer_state?: string;
  txn_firm_id: number;
  txn_cash_amount: number;      // Amount Received
  txn_balance_amount: number;   // Balance Due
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
  txn_place_of_supply?: string;
  txn_round_off_amount: number;
  txn_payment_type_id: number;
  bank_account_id?: number | null;
  payment_type_name?: string;
  txn_description?: string;
  txn_notes?: string;
  txn_terms?: string;
  store_id?: number;
  store_name?: string;
  salesman_id?: number | null;
  converted_from_txn_id?: number | null;
  converted_from_ref_number?: string;
  converted_to_ref_number?: string;
  is_online_order?: number;
  online_order_id?: number | null;
  online_order_code?: string;
  online_order_status?: string;
  txn_currency_code?: string;
  txn_exchange_rate?: number;
  txn_foreign_total?: number;
  txn_eway_bill_number?: string;
  txn_eway_bill_date?: string;
  transporter_name?: string;
  transporter_id?: string;
  vehicle_number?: string;
  transport_distance_km?: number;
  transport_mode?: string;
  additional_charges: AdditionalChargeResult[];
  line_items: TransactionLineItem[];
}

export interface SalesSummaryStats {
  totalSalesAmount: number;
  totalReceivedAmount: number;
  totalBalanceDue: number;
  totalInvoicesCount: number;
  paidInvoicesCount: number;
  unpaidInvoicesCount: number;
  partialInvoicesCount: number;
}

export interface SalesFilter {
  txn_type?: number;
  sub_type?: number;
  status?: number;
  name_id?: number;
  start_date?: string;
  end_date?: string;
  search?: string;
}
