import { z } from 'zod';

export const ACCOUNT_TYPE_BANK = 'BANK';
export const ACCOUNT_TYPE_CASH = 'CASH';
export const ACCOUNT_TYPE_OD_LOAN = 'OD_LOAN';

export interface BankAccount {
  account_id: number;
  account_name: string;
  account_display_name: string;
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  upi_id?: string;
  opening_balance: number;
  current_balance: number;
  account_type: 'BANK' | 'CASH' | 'OD_LOAN' | number | string;
  is_default: number;
  is_active: number;
}

export const CreateBankAccountSchema = z.object({
  account_name: z.string().min(1, 'Account name is required'),
  bank_name: z.string().optional().default(''),
  account_number: z.string().optional().default(''),
  ifsc_code: z.string().optional().default(''),
  upi_id: z.string().optional().default(''),
  opening_balance: z.number().default(0),
  account_type: z.enum(['BANK', 'CASH', 'OD_LOAN']).default('BANK'),
  is_default: z.boolean().optional().default(false),
});

export type CreateBankAccountInput = z.infer<typeof CreateBankAccountSchema>;

export const UpdateBankAccountSchema = CreateBankAccountSchema.partial();
export type UpdateBankAccountInput = z.infer<typeof UpdateBankAccountSchema>;

export interface CashAdjustment {
  adj_id: number;
  adj_date: string;
  adj_type: number; // 19 = Cash Add, 20 = Cash Reduce
  amount: number;
  description: string;
  created_at: string;
}

export const AdjustCashSchema = z.object({
  adj_date: z.string().min(1, 'Date is required'),
  adj_type: z.union([z.literal(19), z.literal(20)]), // 19=Add, 20=Reduce
  amount: z.number().positive('Amount must be positive'),
  description: z.string().optional().default(''),
});

export type AdjustCashInput = z.infer<typeof AdjustCashSchema>;

export const BankTransferSchema = z.object({
  from_account_id: z.number({ required_error: 'Source account is required' }),
  to_account_id: z.number({ required_error: 'Destination account is required' }),
  amount: z.number().positive('Transfer amount must be positive'),
  transfer_date: z.string().min(1, 'Transfer date is required'),
  reference_number: z.string().optional().default(''),
  description: z.string().optional().default(''),
});

export type BankTransferInput = z.infer<typeof BankTransferSchema>;

export const CHEQUE_STATUS_PENDING = 1;
export const CHEQUE_STATUS_DEPOSITED = 2;
export const CHEQUE_STATUS_CLEARED = 3;
export const CHEQUE_STATUS_BOUNCED = 4;

export interface ChequeRecord {
  cheque_id: number;
  txn_id?: number | null;
  party_id?: number | null;
  party_name?: string;
  cheque_number: string;
  cheque_date: string;
  bank_name?: string;
  direction: 'INWARD' | 'OUTWARD';
  amount: number;
  status: 1 | 2 | 3 | 4;
  target_bank_id?: number | null;
  target_bank_name?: string;
  cleared_date?: string | null;
  bounce_reason?: string | null;
  created_at: string;
}

export const UpdateChequeStatusSchema = z.object({
  cheque_id: z.number(),
  new_status: z.union([
    z.literal(CHEQUE_STATUS_PENDING),
    z.literal(CHEQUE_STATUS_DEPOSITED),
    z.literal(CHEQUE_STATUS_CLEARED),
    z.literal(CHEQUE_STATUS_BOUNCED),
  ]),
  target_bank_id: z.number().optional().nullable(),
  cleared_date: z.string().optional().nullable(),
  bounce_reason: z.string().optional().nullable(),
});

export type UpdateChequeStatusInput = z.infer<typeof UpdateChequeStatusSchema>;

export interface CashRegisterSummary {
  cashInHandBalance: number;
  openingCash?: number;
  periodOpeningBalance?: number;
  inflowCount?: number;
  outflowCount?: number;
  totalEntryCount?: number;
  totalCashSalesAndPos?: number;
  totalCashPaymentIn?: number;
  totalCashAdjustmentsIn?: number;
  totalCashPurchasesAndExpenses?: number;
  totalCashPaymentOut?: number;
  totalCashAdjustmentsOut?: number;
  netCashInHand?: number;
  totalBankBalance: number;
  pendingChequesInwardCount: number;
  pendingChequesInwardAmount: number;
  pendingChequesOutwardCount: number;
  pendingChequesOutwardAmount: number;
  recentAdjustments: CashAdjustment[];
}

export interface AccountStatementEntry {
  id: string;
  txn_id?: number | null;
  txn_type?: number | null;
  adj_id?: number | null;
  adj_type?: number | null;
  is_reconciled?: boolean;
  type_label: string;
  ref_number: string;
  party_or_desc: string;
  entry_date: string;
  deposit_amount: number;
  withdrawal_amount: number;
  running_balance: number;
}

export interface AccountStatementResult {
  account: BankAccount;
  openingBalance: number;
  closingBalance: number;
  totalDeposits: number;
  totalWithdrawals: number;
  entries: AccountStatementEntry[];
  totalCount?: number;
  hasMore?: boolean;
  openingBeforeRange?: number;
  hasAnyEntries?: boolean;
}

export const AdjustBankBalanceSchema = z.object({
  account_id: z.number(),
  adj_date: z.string().min(1),
  direction: z.enum(['ADD', 'REDUCE']),
  reason: z.enum(['INTEREST', 'CHARGES', 'OPENING_ADJ', 'OTHER']).default('OTHER'),
  amount: z.number().positive('Adjustment amount must be positive'),
  description: z.string().optional().default(''),
});

export type AdjustBankBalanceInput = z.infer<typeof AdjustBankBalanceSchema>;

export const CreateChequeSchema = z.object({
  cheque_number: z.string().min(1, 'Cheque number is required'),
  cheque_date: z.string().min(1, 'Cheque date is required'),
  direction: z.enum(['INWARD', 'OUTWARD']),
  amount: z.number().positive('Cheque amount must be positive'),
  party_id: z.number().nullable().optional(),
  bank_name: z.string().optional().default(''),
  target_bank_id: z.number().nullable().optional(),
});

export type CreateChequeInput = z.infer<typeof CreateChequeSchema>;

export interface LoanTransactionRecord {
  txn_id: number;
  loan_id: number;
  payment_date: string;
  txn_kind: 'DISBURSAL' | 'EMI' | 'TOP_UP';
  principal_paid: number;
  interest_paid: number;
  total_amount?: number;
  payment_mode: string;
  bank_account_id?: number;
  bank_account_name?: string;
  ref_no?: string;
  notes?: string;
  remaining_after?: number;
  created_at?: string;
}

export interface LoanAccount {
  loan_id: number;
  account_name: string;
  lender_borrower_name: string;
  loan_type: 'BORROWED' | 'LENT';
  principal_amount: number;
  interest_rate: number;
  term_months: number;
  current_balance: number;
  remaining_balance?: number;
  total_principal_paid?: number;
  total_interest_paid?: number;
  payment_count?: number;
  account_number?: string;
  processing_fee?: number;
  start_date: string;
  bank_account_id?: number;
  notes?: string;
  is_closed: number;
  payments?: LoanTransactionRecord[];
  created_at?: string;
}

export interface FixedAsset {
  asset_id: number;
  asset_name: string;
  category: string;
  serial_number?: string;
  purchase_date: string;
  purchase_cost: number;
  current_value: number;
  accumulated_depreciation: number;
  depreciation_rate: number;
  depreciation_method: 'SLM' | 'WDV' | string;
  status: 'ACTIVE' | 'DISPOSED' | string;
  disposed_date?: string | null;
  disposal_amount?: number;
  notes?: string;
  created_at?: string;
}

export const UPI_VPA_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z0-9.-]{2,64}$/;

export interface BusinessUpiId {
  id: number;
  upi_id: string;
  payee_name: string;
  label: string;
  bank_account_id: number | null;
  bank_account_name?: string | null;
  bank_name?: string | null;
  bank_account_number?: string | null;
  notes: string;
  is_primary: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export const CreateBusinessUpiSchema = z.object({
  upi_id: z
    .string()
    .trim()
    .regex(UPI_VPA_REGEX, 'Enter a valid UPI ID / VPA (e.g. name@okicici or 8197124565@ybl)'),
  payee_name: z.string().trim().min(1, 'Payee / merchant name is required'),
  label: z.string().trim().optional().default(''),
  bank_account_id: z.number().int().positive().nullable().optional().default(null),
  notes: z.string().trim().optional().default(''),
  is_primary: z.boolean().optional().default(false),
  is_active: z.boolean().optional().default(true),
});

export type CreateBusinessUpiInput = z.input<typeof CreateBusinessUpiSchema>;

export const UpdateBusinessUpiSchema = CreateBusinessUpiSchema.partial();
export type UpdateBusinessUpiInput = z.input<typeof UpdateBusinessUpiSchema>;
