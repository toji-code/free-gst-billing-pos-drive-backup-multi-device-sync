import { z } from 'zod';
import { TXN_TYPE_PAYMENT_IN, TXN_TYPE_PAYMENT_OUT, TXN_TYPE_EXPENSE } from './transaction';

export interface UnpaidInvoice {
  txn_id: number;
  txn_ref_number_char: string;
  txn_date: string;
  txn_due_date?: string | null;
  txn_type: number;
  txn_total_amount: number;
  txn_balance_amount: number;
  txn_status: number; // 1=Unpaid, 2=Partial
}

export const BillAllocationSchema = z.object({
  invoice_txn_id: z.number(),
  allocated_amount: z.number().positive(),
});

export type BillAllocation = z.infer<typeof BillAllocationSchema>;

export const CreatePaymentSchema = z.object({
  txn_type: z.union([z.literal(TXN_TYPE_PAYMENT_IN), z.literal(TXN_TYPE_PAYMENT_OUT)]),
  party_id: z.number({ required_error: 'Party is required' }),
  payment_date: z.string().min(1, 'Date is required'),
  total_amount: z.number().positive('Payment amount must be greater than 0'),
  payment_mode: z.enum(['CASH', 'BANK', 'CHEQUE', 'UPI']).default('CASH'),
  bank_account_id: z.number().optional().default(1),
  cheque_number: z.string().optional().default(''),
  cheque_date: z.string().optional().default(''),
  cheque_bank_name: z.string().optional().default(''),
  reference_number: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  auto_allocate_fifo: z.boolean().optional().default(true),
  allocations: z.array(BillAllocationSchema).optional().default([]),
});

export type CreatePaymentInput = z.infer<typeof CreatePaymentSchema>;

export interface PaymentTransaction {
  txn_id: number;
  txn_ref_number_char: string;
  txn_type: number; // 3 = Payment In, 4 = Payment Out
  txn_date: string;
  txn_date_created?: string;
  party_id: number;
  party_name: string;
  party_phone?: string;
  total_amount: number;
  payment_mode: string;
  bank_account_id: number;
  bank_account_name?: string;
  cheque_number?: string;
  cheque_date?: string;
  reference_number?: string;
  notes?: string;
  allocated_invoices: Array<{
    invoice_txn_id: number;
    invoice_ref: string;
    allocated_amount: number;
  }>;
}

export interface ExpenseCategory {
  category_id: number;
  category_name: string;
  description?: string;
  is_active: number;
}

export const CreateExpenseSchema = z.object({
  expense_date: z.string().min(1, 'Expense date is required'),
  category_id: z.number({ required_error: 'Expense category is required' }),
  amount: z.number().positive('Expense amount must be greater than 0'),
  tax_rate: z.number().optional().default(0),
  is_tax_inclusive: z.boolean().optional().default(false),
  payment_mode: z.enum(['CASH', 'BANK', 'CHEQUE', 'UPI']).default('CASH'),
  bank_account_id: z.number().optional().default(1),
  vendor_name: z.string().optional().default(''),
  vendor_gstin: z.string().optional().default(''),
  reference_number: z.string().optional().default(''),
  notes: z.string().optional().default(''),
});

export type CreateExpenseInput = z.infer<typeof CreateExpenseSchema>;

export interface ExpenseTransaction {
  txn_id: number;
  txn_ref_number_char: string;
  txn_date: string;
  txn_date_created?: string;
  category_id: number;
  category_name: string;
  amount: number;
  taxable_amount: number;
  tax_amount: number;
  tax_rate: number;
  payment_mode: string;
  bank_account_id: number;
  bank_account_name?: string;
  vendor_name?: string;
  vendor_gstin?: string;
  reference_number?: string;
  notes?: string;
}
