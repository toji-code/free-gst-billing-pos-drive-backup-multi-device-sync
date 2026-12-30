import { z } from 'zod';
import { GST_STATE_MAP } from '../utils/gst-states';

export { GST_STATE_MAP };

export const PartySchema = z.object({
  name_id: z.number().optional(),
  full_name: z.string().min(1, 'Party name is required'),
  phone_number: z.string().regex(/^[0-9]{10}$/, 'Phone number must be 10 digits').or(z.literal('')).optional(),
  email: z.string().email('Invalid email address').or(z.literal('')).optional(),
  amount: z.number().default(0.0), // Running balance: +ve = Receivable, -ve = Payable
  opening_balance: z.number().default(0.0),
  opening_balance_type: z.enum(['to_receive', 'to_pay']).default('to_receive'),
  address: z.string().optional(),
  pincode: z.string().regex(/^[0-9]{6}$/, 'PIN code must be 6 digits').or(z.literal('')).optional(),
  name_gstin_number: z.string().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid 15-character GSTIN format').or(z.literal('')).optional(),
  gst_type: z.enum(['Unregistered', 'Regular', 'Composition', 'Overseas']).default('Unregistered'),
  name_state: z.string().default('29-Karnataka'),
  name_shipping_address: z.string().optional(),
  name_shipping_pincode: z.string().regex(/^[0-9]{6}$/, 'PIN code must be 6 digits').or(z.literal('')).optional(),
  name_type: z.number().default(1), // 1=Customer, 2=Supplier, 3=Both
  credit_limit: z.number().default(0),
  credit_limit_enabled: z.number().default(0), // 0=Disabled, 1=Enabled
  party_group_id: z.number().default(1),
  name_is_active: z.number().default(1),
  name_date_created: z.string().optional(),
  name_date_modified: z.string().optional(),
});

export type Party = z.infer<typeof PartySchema>;
export type PartyInput = z.input<typeof PartySchema>;

export interface PartyGroup {
  group_id: number;
  group_name: string;
  group_description?: string;
  created_at?: string;
}

export interface PartySummaryStats {
  totalToReceive: number;
  totalToPay: number;
  totalParties: number;
  customerCount: number;
  supplierCount: number;
}

export interface PartyFilter {
  search?: string;
  type?: number; // 0=All, 1=Customer, 2=Supplier
  group_id?: number;
}
