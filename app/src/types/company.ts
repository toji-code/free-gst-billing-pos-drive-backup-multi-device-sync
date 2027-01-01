import { z } from 'zod';

export const CompanyProfileSchema = z.object({
  firm_id: z.number().optional(),
  firm_name: z.string().min(1, 'Business name is required'),
  firm_gstin_number: z.string().regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid GSTIN format').or(z.literal('')).optional(),
  firm_state: z.string().min(1, 'State is required for GST determination'),
  firm_phone: z.string().optional(),
  firm_email: z.string().email('Invalid email').or(z.literal('')).optional(),
  firm_address: z.string().optional(),
  firm_pincode: z.string().optional(),
  firm_invoice_prefix: z.string().optional().default('INV'),
  firm_invoice_number: z.number().optional().default(0),
  firm_tax_invoice_prefix: z.string().optional().default('TAX'),
  firm_bank_name: z.string().optional(),
  firm_bank_account_number: z.string().optional(),
  firm_bank_ifsc_code: z.string().optional(),
  firm_upi_bank_account_number: z.string().optional(),
  firm_business_type: z.number().optional().default(1), // 1=Retail, 2=Wholesale, 3=Service, 4=Manufacturing
  firm_business_category: z.string().optional(),
  firm_phone_secondary: z.string().nullable().optional(),
  extended: z.object({
    legal_name: z.string().optional(),
    pan_number: z.string().optional(),
    secondary_phone: z.string().optional(),
    website: z.string().optional(),
    city: z.string().optional(),
    logo_data_url: z.string().optional(),
    signature_data_url: z.string().optional(),
  }).optional(),
  hasCloudBackup: z.boolean().optional(),
  lastCloudBackupAt: z.string().optional(),
});

export type CompanyProfile = z.infer<typeof CompanyProfileSchema>;
export type CompanyProfileInput = z.input<typeof CompanyProfileSchema>;

export type CompanySyncKindCanonical = 'LOCAL_ONLY' | 'LAN_SYNCED' | 'CLOUD_SYNCED' | 'CLOUD' | 'LAN' | 'LOCAL';
export type CompanyDeviceRole = 'STANDALONE' | 'HOST' | 'CLIENT' | 'OFFLINE';

export interface CompanyMeta {
  id: string;
  companyUuid?: string;
  deviceRole?: CompanyDeviceRole;
  syncKind?: CompanySyncKindCanonical;
  primaryHostDeviceId?: string;
  hasCloudBackup?: boolean;
  lastCloudBackupAt?: string;
  isDemo?: boolean;
  googleEmail?: string;
  name: string;
  gstin?: string;
  state: string;
  phone?: string;
  email?: string;
  address?: string;
  pincode?: string;
  logoDataUrl?: string | null;
  dbFileName: string;
  dbPath: string;
  createdAt: string;
  lastOpenedAt: string;
  fiscalYearLabel?: string;
  isFiscalArchive?: boolean;
  closedAt?: string;
  closingDate?: string;
  parentCompanyId?: string;
  netProfitClosed?: number;
}

export interface CloseFiscalYearInput {
  closingDate: string;
  closedFiscalYearLabel: string;
  newFiscalYearLabel: string;
  carryForwardBalances?: boolean;
}

export interface CloseFiscalYearResult {
  success: boolean;
  archivedCompany?: CompanyMeta;
  activeCompany?: CompanyMeta;
  netProfit?: number;
  totalSales?: number;
  totalPurchases?: number;
  totalExpenses?: number;
  closingDate?: string;
  error?: string;
}

export interface CompanyDeletionStats {
  companyId: string;
  companyName: string;
  invoiceCount: number;
  partiesCount: number;
  itemsCount: number;
  totalTurnover: number;
  isDuplicateOrDemo: boolean;
  isDemo: boolean;
  canDelete: boolean;
  requiresPin: boolean;
}

export interface CompanyRegistry {
  activeCompanyId: string | null;
  companies: CompanyMeta[];
}
