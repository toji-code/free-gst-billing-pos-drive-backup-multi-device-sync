import { SalesTransaction } from './transaction';
import { PurchaseTransaction } from './purchase';
import { PaymentTransaction, ExpenseTransaction } from './payment';

export type RegularThemeId =
  | 'regular_corporate_teal'
  | 'regular_visual_studio'
  | 'regular_tally_einvoice'
  | 'regular_modern_garments'
  | 'regular_sky_executive'
  | 'regular_rule7_statutory'
  | 'regular_simple_retail'
  | 'regular_crimson_retail'
  | 'regular_wave_premium'
  | 'regular_mono_laser'
  | 'regular_compact_a5'
  | 'regular_classic_gst'
  | 'regular_blueprint_grid'
  | 'tally'
  | 'modern'
  | 'minimal'
  | 'bgs-standard'
  | 'bold-strip'
  | 'compact-half'
  | 'double-border'
  | 'mono-contrast'
  | 'corporate-banner'
  | 'ecommerce-retail'
  | 'editorial-stripe'
  | 'superstore-gst'
  | 'distributor-grid'
  | 'service-consultancy'
  | 'einvoice-logistics';

export type ThermalThemeId =
  | 'thermal_gst_detailed'
  | 'thermal_compact'
  | 'thermal_minimal'
  | 'thermal_gst_pro_boxed'
  | 'thermal_ascii_matrix'
  | 'thermal_bold_header'
  | 'thermal_supermarket_card'
  | 'thermal_bill_of_supply'
  | 'theme1'
  | 'theme2'
  | 'theme3'
  | 'theme4';

export type PaperSizeRegular = 'A4' | 'A5' | 'Letter';
export type PaperSizeThermal = '2inch' | '3inch' | '4inch' | 'custom';
export type PrintOrientation = 'portrait' | 'landscape';
export type PrintTextSize = 'small' | 'medium' | 'large';

export interface RegularThemeMeta {
  id: RegularThemeId;
  name: string;
  subtitle: string;
}

export interface ThermalThemeMeta {
  id: ThermalThemeId;
  name: string;
  subtitle: string;
}

export const REGULAR_THEMES: RegularThemeMeta[] = [
  { id: 'bgs-standard', name: 'BGS Standard', subtitle: 'Balanced GST layout' },
  { id: 'tally', name: 'Classic GST Tally', subtitle: 'Crisp boxed grid' },
  { id: 'modern', name: 'Modern Executive', subtitle: 'Navy banner & cards' },
  { id: 'minimal', name: 'Minimalist Clean', subtitle: 'Airy borderless' },
  { id: 'bold-strip', name: 'Bold Header Strip', subtitle: 'Full-width accent' },
  { id: 'compact-half', name: 'Compact A5 Half', subtitle: 'Dense half-page' },
  { id: 'double-border', name: 'Double-Border Classic', subtitle: 'Framed traditional' },
  { id: 'mono-contrast', name: 'Monochrome Laser', subtitle: 'Zero-fill B&W' },
  { id: 'corporate-banner', name: 'Corporate Blue Banner', subtitle: 'Full-bleed top banner & pills' },
  { id: 'ecommerce-retail', name: 'E-Commerce Retail Sheet', subtitle: 'Right logo & 3-col delivery' },
  { id: 'editorial-stripe', name: 'Vibrant Accent Editorial', subtitle: 'Stripe rule & payment ledger' },
  { id: 'superstore-gst', name: 'Boxed Superstore GST', subtitle: 'Framed retail + HSN matrix' },
  { id: 'distributor-grid', name: 'FMCG Distributor Grid', subtitle: 'Split meta & Rate/Per ledger' },
  { id: 'service-consultancy', name: 'Enterprise Consultancy', subtitle: 'Airy rules & bold Total box' },
  { id: 'einvoice-logistics', name: 'E-Invoice & E-Way Pro', subtitle: 'IRN QR header & dispatch box' },
];

export const THERMAL_THEMES: ThermalThemeMeta[] = [
  { id: 'theme1', name: 'Theme 1', subtitle: 'Classic Slip' },
  { id: 'theme2', name: 'Theme 2', subtitle: 'Detailed MRP/Batch' },
  { id: 'theme3', name: 'Theme 3', subtitle: 'Compact Express' },
  { id: 'theme4', name: 'Theme 4', subtitle: 'Framed GST' },
];

export const ACCENT_COLOR_PRESETS = [
  { name: 'Cobalt Navy', hex: '#1d4ed8' },
  { name: 'Slate Charcoal', hex: '#1e293b' },
  { name: 'Deep Forest', hex: '#047857' },
  { name: 'Crimson Ruby', hex: '#b91c1c' },
  { name: 'Royal Indigo', hex: '#4338ca' },
  { name: 'Warm Amber', hex: '#b45309' },
  { name: 'Pure Black', hex: '#000000' },
];

export interface CustomTransactionTitles {
  sale: string;
  pos: string;
  estimate: string;
  proforma: string;
  saleOrder: string;
  deliveryChallan: string;
  creditNote: string;
  purchase: string;
  purchaseOrder: string;
  debitNote: string;
  paymentIn: string;
  paymentOut: string;
  expense: string;
}

export type PrintModuleKey =
  | 'sale'
  | 'pos'
  | 'purchase'
  | 'reports'
  | 'accounting'
  | 'analytics';

export type PrintModuleRoute = 'thermal' | 'normal';

export const DEFAULT_MODULE_ROUTING: Record<PrintModuleKey, PrintModuleRoute> = {
  sale: 'thermal',
  pos: 'thermal',
  purchase: 'normal',
  reports: 'normal',
  accounting: 'normal',
  analytics: 'normal',
};

export interface ResolvedPrintRoute {
  mode: PrintModuleRoute;
  isThermal: boolean;
  deviceName: string;
  paperSize: 'A4' | 'A5' | 'Letter' | '2inch' | '3inch' | '4inch';
  copies: number;
}

export function resolvePrintRouteForModule(
  config: Partial<PrintConfig> | null | undefined,
  moduleKey: PrintModuleKey
): ResolvedPrintRoute {
  const mode: PrintModuleRoute =
    config?.moduleRouting?.[moduleKey] || DEFAULT_MODULE_ROUTING[moduleKey] || 'normal';
  const isThermal = mode === 'thermal';
  return {
    mode,
    isThermal,
    deviceName: isThermal
      ? String(config?.thermalPrinterName || '').trim()
      : String(config?.defaultRegularPrinter || '').trim(),
    paperSize: isThermal
      ? (config?.thermalPageSize as '2inch' | '3inch' | '4inch') || '3inch'
      : (config?.paperSize as 'A4' | 'A5' | 'Letter') || 'A4',
    copies: Math.max(
      1,
      Math.min(20, Number(isThermal ? config?.thermalCopies : config?.copies) || 1)
    ),
  };
}

export interface PrintConfig {
  // General mode & hardware
  defaultMode: 'regular' | 'thermal';
  posDefaultPrintMode: 'thermal' | 'regular';
  moduleRouting?: Record<PrintModuleKey, PrintModuleRoute>;
  regularTheme: RegularThemeId;
  paperSize: PaperSizeRegular;
  orientation: PrintOrientation;
  marginTopMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  textSizeScale: PrintTextSize;
  minEmptyRows: number;
  expandTableToPage: boolean;
  defaultRegularPrinter: string;
  directSilentPrint: boolean;
  directPrintByDefault?: boolean;
  autoPrintOnSave?: boolean;
  copies: number;
  copyLabels: [string, string, string];
  accentColor: string;
  templateColors?: Record<string, string>;
  blackAndWhiteMode: boolean;

  customTitles: CustomTransactionTitles;

  // Header & Party
  showLogo: boolean;
  logoDataUrl: string;
  logoPosition: 'left' | 'right' | 'center';
  showCompanyName: boolean;
  showCompanyAddress: boolean;
  showCompanyPhone: boolean;
  showCompanyEmail: boolean;
  showCompanyGstin: boolean;
  showInclusiveUnitPrice?: boolean;
  showCustomerDetails?: boolean;
  showPartyAddress: boolean;
  showPartyPhone: boolean;
  showPartyGstin: boolean;
  showPlaceOfSupply: boolean;
  showInvoiceTime: boolean;
  showPaymentTerms: boolean;
  showPreviousBalance: boolean;
  showShipTo?: boolean;
  showTransportDetails?: boolean;
  showReverseCharge?: boolean;
  showIrnBlock?: boolean;
  showTaxInWords?: boolean;
  showExtraCharges?: boolean;
  showCopyCheckboxes?: boolean;
  showDeclaration?: boolean;
  showItemImage?: boolean;
  showCashTendered?: boolean;
  showCess?: boolean;

  // Item table columns
  colHsn: boolean;
  colMrp: boolean;
  colQty: boolean;
  colFreeQty: boolean;
  colUnit: boolean;
  colBatch: boolean;
  colExpiry: boolean;
  colDiscount: boolean;
  colTaxPercent: boolean;
  colTaxAmount: boolean;
  colItemDescription: boolean;

  // Totals, Savings, Bank & UPI QR
  showYouSaved: boolean;
  showTaxBreakup: boolean;
  showHsnSummary: boolean;
  showAmountInWords: boolean;
  showPaymentMode: boolean;
  showReceivedBalance: boolean;
  showBankDetails: boolean;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  showUpiQr: boolean;
  upiQrOnlyWhenBalanceDue: boolean;
  upiId: string;
  upiPayeeName: string;

  // Footer & Signatures
  showTerms: boolean;
  defaultTerms: string;
  showTermsAndConditions?: boolean;
  termsAndConditionsText?: string;
  showDescription: boolean;
  showSignature: boolean;
  signatureLabel: string;
  signatureDataUrl: string;
  showCustomerSignature: boolean;
  showReceivedBy: boolean;
  showDeliveredBy: boolean;
  showJurisdiction: boolean;
  jurisdictionText: string;
  showComputerGeneratedNote: boolean;

  // Thermal Printer Settings
  thermalTheme: ThermalThemeId;
  printDefaultsVersion?: number;
  thermalMakeDefault: boolean;
  thermalPageSize: PaperSizeThermal;
  thermalCustomWidthMm?: number;
  thermalCustomChars: number;
  thermalPrinterName: string;
  thermalEngine?: 'driver' | 'escpos';
  thermalDarkness?: 'normal' | 'dark' | 'extra-dark';
  thermalTextSize: PrintTextSize;
  thermalBoldHeaders: boolean;
  thermalAutoCut: boolean;
  forceDriverRawCut?: boolean;
  thermalOpenCashDrawer: boolean;
  thermalExtraLines: number;
  thermalShowGreeting?: boolean;
  thermalGreetingText?: string;
  showFooterNote?: boolean;
  thermalShowTotalQty?: boolean;
  thermalShowAmountInWords?: boolean;
  thermalShowPaymentMode?: boolean;
  thermalShowDecimal?: boolean;
  thermalShowItemSNo?: boolean;
  thermalShowUnit?: boolean;
  thermalShowExpDate?: boolean;
  thermalShowMfgDate?: boolean;
  thermalShowSize?: boolean;
  thermalShowModelNo?: boolean;
  thermalShowSerialNo?: boolean;
  thermalCopies: number;
  thermalShowLogo: boolean;
  thermalShowAddress: boolean;
  thermalShowGstin: boolean;
  thermalShowPhone: boolean;
  thermalShowCustomerDetails?: boolean;
  thermalShowHsn: boolean;
  thermalShowMrp: boolean;
  thermalShowBatch: boolean;
  thermalShowTax: boolean;
  thermalShowDiscount: boolean;
  thermalShowYouSaved: boolean;
  thermalShowPrevBalance: boolean;
  thermalShowUpiQr: boolean;
  thermalShowTerms: boolean;
  thermalShowDescription: boolean;
  thermalFooterText: string;
}

export const DEFAULT_PRINT_CONFIG: PrintConfig = {
  defaultMode: 'regular',
  posDefaultPrintMode: 'thermal',
  moduleRouting: { ...DEFAULT_MODULE_ROUTING },
  regularTheme: 'regular_rule7_statutory',
  paperSize: 'A4',
  orientation: 'portrait',
  marginTopMm: 8,
  marginBottomMm: 8,
  marginLeftMm: 8,
  marginRightMm: 8,
  textSizeScale: 'medium',
  minEmptyRows: 4,
  expandTableToPage: false,
  defaultRegularPrinter: '',
  directSilentPrint: true,
  directPrintByDefault: true,
  autoPrintOnSave: false,
  copies: 1,
  copyLabels: [
    'ORIGINAL FOR RECIPIENT',
    'DUPLICATE FOR TRANSPORTER',
    'TRIPLICATE FOR SUPPLIER',
  ],
  accentColor: '#dc2626',
  templateColors: {},
  blackAndWhiteMode: false,

  customTitles: {
    sale: 'TAX INVOICE',
    pos: 'TAX INVOICE / POS RECEIPT',
    estimate: 'ESTIMATE / QUOTATION',
    proforma: 'PROFORMA INVOICE',
    saleOrder: 'SALE ORDER',
    deliveryChallan: 'DELIVERY CHALLAN',
    creditNote: 'CREDIT NOTE / SALE RETURN',
    purchase: 'PURCHASE BILL / INVOICE',
    purchaseOrder: 'PURCHASE ORDER',
    debitNote: 'DEBIT NOTE / PURCHASE RETURN',
    paymentIn: 'PAYMENT RECEIPT',
    paymentOut: 'PAYMENT VOUCHER',
    expense: 'EXPENSE VOUCHER',
  },

  showLogo: true,
  logoDataUrl: '',
  logoPosition: 'left',
  showCompanyName: true,
  showCompanyAddress: true,
  showCompanyPhone: true,
  showCompanyEmail: true,
  showCompanyGstin: true,
  showInclusiveUnitPrice: true,
  showCustomerDetails: true,
  showPartyAddress: true,
  showPartyPhone: true,
  showPartyGstin: true,
  showPlaceOfSupply: true,
  showInvoiceTime: false,
  showPaymentTerms: true,
  showPreviousBalance: true,
  showShipTo: true,
  showTransportDetails: true,
  showReverseCharge: true,
  showIrnBlock: true,
  showTaxInWords: true,
  showExtraCharges: true,
  showCopyCheckboxes: true,
  showDeclaration: true,
  showItemImage: true,
  showCashTendered: true,
  showCess: true,

  colHsn: true,
  colMrp: true,
  colQty: true,
  colFreeQty: false,
  colUnit: true,
  colBatch: false,
  colExpiry: false,
  colDiscount: true,
  colTaxPercent: true,
  colTaxAmount: true,
  colItemDescription: false,

  showYouSaved: false,
  showTaxBreakup: true,
  showHsnSummary: true,
  showAmountInWords: true,
  showPaymentMode: true,
  showReceivedBalance: true,
  showBankDetails: false,
  bankName: '',
  bankAccountNumber: '',
  bankIfsc: '',
  bankBranch: '',
  showUpiQr: true,
  upiQrOnlyWhenBalanceDue: true,
  upiId: '',
  upiPayeeName: '',

  showTerms: true,
  defaultTerms: '',
  showTermsAndConditions: true,
  termsAndConditionsText: '1. Goods once sold will not be taken back.',
  showDescription: true,
  showSignature: true,
  signatureLabel: 'Authorized Signatory',
  signatureDataUrl: '',
  showCustomerSignature: true,
  showReceivedBy: false,
  showDeliveredBy: false,
  showJurisdiction: false,
  jurisdictionText: 'Subject to local jurisdiction only.',
  showComputerGeneratedNote: false,

  thermalTheme: 'thermal_gst_pro_boxed',
  printDefaultsVersion: 5,
  thermalMakeDefault: false,
  thermalPageSize: '3inch',
  thermalCustomWidthMm: 68,
  thermalCustomChars: 48,
  thermalPrinterName: '',
  thermalEngine: 'driver',
  thermalDarkness: 'dark',
  thermalTextSize: 'medium',
  thermalBoldHeaders: true,
  thermalAutoCut: true,
  forceDriverRawCut: false,
  thermalOpenCashDrawer: false,
  thermalExtraLines: 0,
  thermalShowGreeting: true,
  thermalGreetingText: '*** THANK YOU VISIT AGAIN ***',
  showFooterNote: true,
  thermalShowTotalQty: true,
  thermalShowAmountInWords: true,
  thermalShowPaymentMode: true,
  thermalShowDecimal: true,
  thermalShowItemSNo: true,
  thermalShowUnit: true,
  thermalShowExpDate: false,
  thermalShowMfgDate: false,
  thermalShowSize: false,
  thermalShowModelNo: false,
  thermalShowSerialNo: false,
  thermalCopies: 1,
  thermalShowLogo: false,
  thermalShowAddress: true,
  thermalShowGstin: true,
  thermalShowPhone: true,
  thermalShowCustomerDetails: true,
  thermalShowHsn: true,
  thermalShowMrp: true,
  thermalShowBatch: false,
  thermalShowTax: true,
  thermalShowDiscount: true,
  thermalShowYouSaved: true,
  thermalShowPrevBalance: true,
  thermalShowUpiQr: true,
  thermalShowTerms: true,
  thermalShowDescription: true,
  thermalFooterText: 'Note: Keep this bill safe.',
};

export interface PrintableReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  isCurrency?: boolean;
  isMono?: boolean;
}

export interface PrintableReportSummaryCard {
  label: string;
  value: string;
  accent?: 'default' | 'green' | 'red' | 'blue';
}

export interface PrintableReportData {
  title: string;
  subtitle?: string;
  dateRange?: string;
  filtersText?: string;
  summaryCards?: PrintableReportSummaryCard[];
  columns: PrintableReportColumn[];
  rows: Record<string, string | number>[];
  totalsRow?: Record<string, string | number>;
  notes?: string;
}

export interface PrintableVoucherData {
  kind: 'payment_in' | 'payment_out' | 'expense';
  payment?: PaymentTransaction;
  expense?: ExpenseTransaction;
}

export type InvoiceCopyType = 'ORIGINAL' | 'DUPLICATE' | 'TRIPLICATE' | 'EXTRA';

export type PrintPreviewTarget =
  | {
      kind: 'sale';
      transaction: SalesTransaction;
      previousPartyBalance?: number;
      forceMode?: 'regular' | 'thermal';
      selectedCopies?: InvoiceCopyType[];
    }
  | { kind: 'eway_bill'; transaction: SalesTransaction; ewayQrDataUrl?: string }
  | { kind: 'purchase'; transaction: PurchaseTransaction; previousPartyBalance?: number; forceMode?: 'regular' | 'thermal' }
  | { kind: 'voucher'; voucher: PrintableVoucherData; previousPartyBalance?: number }
  | { kind: 'report'; report: PrintableReportData };
