/**
 * Pure-Node Government E-Way Bill (NIC ewaybillgst.gov.in) Validator & Bulk JSON Builder.
 * STRICT RULE: ZERO 'electron' imports — safe inside worker_threads, tests, and MCP server.
 */

export interface EWayBillDetailsInput {
  txn_eway_bill_number?: string;
  txn_eway_bill_date?: string;
  transporter_name?: string;
  transporter_id?: string;
  vehicle_number?: string;
  transport_distance_km?: number;
  transport_mode?: string;
}

export interface EWayBillValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  preview?: {
    docNo: string;
    docDate: string;
    fromGstin: string;
    fromPincode: number | null;
    toGstin: string;
    toPincode: number | null;
    totInvValue: number;
    itemCount: number;
    requiresEwb: boolean;
  };
}

export interface NicEWayBillItem {
  productName: string;
  productDesc: string;
  hsnCode: number;
  quantity: number;
  qtyUnit: string;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cessRate: number;
  cessNonAdvol: number;
  taxableAmount: number;
}

export interface NicEWayBillJson {
  version: '1.0.062018';
  billLists: Array<{
    userGstin: string;
    supplyType: 'O';
    subSupplyType: number;
    docType: 'INV';
    docNo: string;
    docDate: string;
    fromGstin: string;
    fromTrdName: string;
    fromAddr1: string;
    fromAddr2: string;
    fromPlace: string;
    fromPincode: number;
    fromStateCode: number;
    actualFromStateCode: number;
    toGstin: string;
    toTrdName: string;
    toAddr1: string;
    toAddr2: string;
    toPlace: string;
    toPincode: number;
    toStateCode: number;
    actualToStateCode: number;
    totalValue: number;
    cgstValue: number;
    sgstValue: number;
    igstValue: number;
    cessValue: number;
    totInvValue: number;
    transMode: number;
    transDistance: number;
    transporterName: string;
    transporterId: string;
    transDocNo: string;
    transDocDate: string;
    vehicleNo: string;
    vehicleType: 'R';
    itemList: NicEWayBillItem[];
  }>;
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PINCODE_RE = /\b([1-9][0-9]{5})\b/;
const VEHICLE_RE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$/;
const HSN_RE = /^\d{4}(\d{2}(\d{2})?)?$/;

const NIC_VALID_UQCS = new Set([
  'BAG', 'BAL', 'BDL', 'BKL', 'BOU', 'BOX', 'BTL', 'BUN', 'CAN', 'CBM', 'CCM',
  'CMS', 'CTN', 'DOZ', 'DRM', 'GGK', 'GMS', 'GRS', 'GYD', 'KGS', 'KLR', 'KME',
  'LTR', 'MLT', 'MTR', 'MTS', 'NOS', 'OTH', 'PAC', 'PCS', 'PRS', 'QTL', 'ROL',
  'SET', 'SQF', 'SQM', 'SQY', 'TBS', 'TGM', 'THD', 'TON', 'TUB', 'UGS', 'UNT', 'YDS',
]);

const UQC_ALIASES: Record<string, string> = {
  PC: 'PCS', PCS: 'PCS', PIECE: 'PCS', PIECES: 'PCS', EA: 'PCS', EACH: 'PCS',
  HUR: 'PCS', // Guard against legacy Vyapar unit collision
  NO: 'NOS', NUM: 'NOS', NUMBER: 'NOS', NUMBERS: 'NOS',
  BAG: 'BAG', BAGS: 'BAG',
  KG: 'KGS', KILO: 'KGS', KILOGRAM: 'KGS', KILOGRAMS: 'KGS',
  GM: 'GMS', GRAM: 'GMS', GRAMS: 'GMS',
  L: 'LTR', LT: 'LTR', LTRS: 'LTR', LITER: 'LTR', LITERS: 'LTR', LITRE: 'LTR', LITRES: 'LTR',
  ML: 'MLT',
  M: 'MTR', MTRS: 'MTR', METER: 'MTR', METERS: 'MTR', METRE: 'MTR', METRES: 'MTR',
  BOX: 'BOX', BOXES: 'BOX', BX: 'BOX',
  BTL: 'BTL', BOTTLE: 'BTL', BOTTLES: 'BTL',
  CAN: 'CAN', CANS: 'CAN',
  CTN: 'CTN', CARTON: 'CTN', CTNS: 'CTN',
  DOZ: 'DOZ', DOZEN: 'DOZ',
  PKT: 'PAC', PKTS: 'PAC', PACK: 'PAC', PACKS: 'PAC', PACKET: 'PAC', STRIP: 'PAC',
  ROL: 'ROL', ROLL: 'ROL', ROLLS: 'ROL',
  SET: 'SET', SETS: 'SET',
  TON: 'TON', TONS: 'TON',
  UNT: 'UNT', UNIT: 'UNT', UNITS: 'UNT',
  QTL: 'QTL', QUINTAL: 'QTL',
  PRS: 'PRS', PAIR: 'PRS', PAIRS: 'PRS',
  TUB: 'TUB', TUBE: 'TUB',
};

const STATE_NAME_TO_CODE: Record<string, number> = {
  'jammu and kashmir': 1, 'himachal pradesh': 2, punjab: 3, chandigarh: 4, uttarakhand: 5,
  haryana: 6, delhi: 7, rajasthan: 8, 'uttar pradesh': 9, bihar: 10, sikkim: 11,
  'arunachal pradesh': 12, nagaland: 13, manipur: 14, mizoram: 15, tripura: 16,
  meghalaya: 17, assam: 18, 'west bengal': 19, jharkhand: 20, odisha: 21, chhattisgarh: 22,
  'madhya pradesh': 23, gujarat: 24, 'dadra and nagar haveli': 26, maharashtra: 27,
  karnataka: 29, goa: 30, lakshadweep: 31, kerala: 32, 'tamil nadu': 33, puducherry: 34,
  'andaman and nicobar islands': 35, telangana: 36, 'andhra pradesh': 37, ladakh: 38,
};

function round2(n: unknown): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function normalizeNicUqc(raw?: string | null): string {
  const clean = String(raw || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return 'PCS';
  if (UQC_ALIASES[clean]) return UQC_ALIASES[clean];
  if (NIC_VALID_UQCS.has(clean)) return clean;
  return 'OTH';
}

export function resolveTransportModeCode(mode?: string | number | null): number {
  const s = String(mode ?? '1').trim().toLowerCase();
  if (s === '1' || s === 'road') return 1;
  if (s === '2' || s === 'rail') return 2;
  if (s === '3' || s === 'air') return 3;
  if (s === '4' || s === 'ship' || s === 'sea') return 4;
  return 0;
}

export function formatNicDocDate(rawDate?: string | null): string {
  const s = String(rawDate || '').trim().slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return s;
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
}

export function extractPincode(explicit?: string | number | null, addressFallback?: string | null): number | null {
  const direct = String(explicit ?? '').trim();
  if (/^[1-9][0-9]{5}$/.test(direct)) return Number(direct);
  const m = String(addressFallback || '').match(PINCODE_RE);
  return m ? Number(m[1]) : null;
}

export function resolveStateCodeNum(stateStr?: string | null, gstin?: string | null): number {
  const g = String(gstin || '').trim().toUpperCase();
  if (/^\d{2}/.test(g) && g !== 'URP') {
    const code = Number(g.slice(0, 2));
    if (code >= 1 && code <= 38) return code;
  }
  const s = String(stateStr || '').trim();
  const leadNum = s.match(/^(\d{1,2})\s*[-–—]/);
  if (leadNum) return Number(leadNum[1]);
  const key = s.toLowerCase().replace(/^\d{1,2}\s*[-–—]\s*/, '').trim();
  return STATE_NAME_TO_CODE[key] || 29;
}

export function normalizeVehicleNumber(raw?: string | null): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function resolvePlace(address?: string | null, state?: string | null): string {
  const parts = String(address || '')
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^\d{6}$/.test(p));
  if (parts.length >= 1) return parts[parts.length - 1].slice(0, 50);
  return String(state || 'INDIA').replace(/^\d{1,2}\s*[-–—]\s*/, '').trim().slice(0, 50) || 'INDIA';
}

export function validateForEWayBill(invoice: any, company: any, party?: any): EWayBillValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const fromGstin = String(company?.firm_gstin_number || company?.gstin || invoice?.firm_gstin_number || '').trim().toUpperCase();
  if (!GSTIN_RE.test(fromGstin)) {
    errors.push('Supplier (Company) 15-character GSTIN is missing or invalid in Company Profile.');
  }

  const fromAddress = String(company?.firm_address || company?.address || invoice?.firm_address || '').trim();
  const fromPincode = extractPincode(company?.firm_pincode ?? company?.pincode ?? invoice?.firm_pincode, fromAddress);
  if (!fromPincode) {
    errors.push('Supplier (Company) 6-digit pincode is required by NIC E-Way Bill portal — please add it in Company Profile.');
  }

  const rawToGstin = String(party?.name_gstin_number || party?.gstin || invoice?.customer_gstin || '').trim().toUpperCase();
  const toGstin = rawToGstin ? rawToGstin : 'URP';
  if (toGstin !== 'URP' && !GSTIN_RE.test(toGstin)) {
    errors.push(`Buyer GSTIN "${toGstin}" is invalid — must be a valid 15-char GSTIN or blank for URP.`);
  }

  const toAddress = String(invoice?.ship_to_address || party?.address || invoice?.customer_address || '').trim();
  const toPincode = extractPincode(
    invoice?.ship_to_pin ?? party?.name_shipping_pincode ?? party?.pincode ?? invoice?.customer_pincode,
    toAddress
  );
  if (!toPincode) {
    errors.push('Buyer 6-digit pincode is required by NIC E-Way Bill portal — please add it in Party details.');
  }

  const lines: any[] = Array.isArray(invoice?.line_items) ? invoice.line_items : [];
  if (lines.length === 0) {
    errors.push('Invoice has no line items.');
  }
  lines.forEach((li, idx) => {
    const hsn = String(li?.lineitem_hsn_sac_code || li?.item_hsn_sac_code || li?.master_hsn_sac_code || li?.hsn || '').replace(/\s+/g, '');
    if (!HSN_RE.test(hsn)) {
      errors.push(`Line ${idx + 1} ("${li?.item_name || 'Item'}") is missing a valid 4, 6, or 8-digit numeric HSN code.`);
    }
  });

  const modeCode = resolveTransportModeCode(invoice?.transport_mode);
  if (modeCode === 0) {
    errors.push('Transport mode must be Road, Rail, Air, or Ship.');
  }

  const dist = Number(invoice?.transport_distance_km ?? 0);
  if (!Number.isFinite(dist) || dist < 0) {
    errors.push('Transport distance (km) must be a non-negative integer.');
  }

  const vehicleNo = normalizeVehicleNumber(invoice?.vehicle_number || invoice?.vehicle_no);
  if (vehicleNo && !VEHICLE_RE.test(vehicleNo)) {
    errors.push(`Vehicle number "${invoice?.vehicle_number}" does not match Indian format (e.g. KA23AB1234).`);
  }

  const totInvValue = round2(
    Number(invoice?.txn_total_amount) > 0
      ? invoice.txn_total_amount
      : (Number(invoice?.txn_cash_amount) || 0) + (Number(invoice?.txn_balance_amount) || 0)
  );
  if (totInvValue <= 50000) {
    warnings.push('Invoice total is ₹50,000 or less — E-Way Bill is optional under GST rules unless generated voluntarily.');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    preview: {
      docNo: String(invoice?.txn_ref_number_char || invoice?.txn_id || '').trim(),
      docDate: formatNicDocDate(invoice?.txn_date),
      fromGstin,
      fromPincode,
      toGstin,
      toPincode,
      totInvValue,
      itemCount: lines.length,
      requiresEwb: totInvValue > 50000,
    },
  };
}

export function buildNicEWayBillJson(invoice: any, company: any, party?: any): NicEWayBillJson {
  const fromGstin = String(company?.firm_gstin_number || company?.gstin || invoice?.firm_gstin_number || '').trim().toUpperCase();
  const fromAddress = String(company?.firm_address || company?.address || invoice?.firm_address || '').trim();
  const fromState = String(company?.firm_state || company?.state || invoice?.firm_state || 'Karnataka').trim();
  const fromStateCode = resolveStateCodeNum(fromState, fromGstin);
  const fromPincode = extractPincode(company?.firm_pincode ?? company?.pincode ?? invoice?.firm_pincode, fromAddress) || 0;

  const rawToGstin = String(party?.name_gstin_number || party?.gstin || invoice?.customer_gstin || '').trim().toUpperCase();
  const toGstin = rawToGstin && GSTIN_RE.test(rawToGstin) ? rawToGstin : 'URP';
  const toAddress = String(invoice?.ship_to_address || party?.address || invoice?.customer_address || '').trim();
  const toState = String(invoice?.txn_place_of_supply || party?.name_state || invoice?.customer_state || fromState).trim();
  const toStateCode = resolveStateCodeNum(toState, toGstin);
  const toPincode = extractPincode(
    invoice?.ship_to_pin ?? party?.name_shipping_pincode ?? party?.pincode ?? invoice?.customer_pincode,
    toAddress
  ) || 0;

  const isInterState = fromStateCode !== toStateCode || (Number(invoice?.txn_igst_amount) || 0) > 0.01;
  const lines: any[] = Array.isArray(invoice?.line_items) ? invoice.line_items : [];

  let totalValue = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalCess = 0;

  const itemList: NicEWayBillItem[] = lines.map((li) => {
    const qty = Number(li?.quantity ?? li?.lineitem_qty ?? 1) || 1;
    const rawTotal = round2(li?.total_amount ?? li?.lineitem_total_amount ?? 0);
    const rawTax = round2(li?.lineitem_tax_amount ?? 0);
    const cess = round2(li?.lineitem_cess_amount ?? 0);
    const taxable = round2(
      li?.lineitem_taxable_amount != null ? Number(li.lineitem_taxable_amount) : rawTotal - rawTax - cess
    );
    const taxRate = round2(
      li?.tax_rate ?? li?.lineitem_tax_percent ?? (taxable > 0.01 && rawTax > 0 ? (rawTax / taxable) * 100 : 0)
    );
    const hsnClean = String(li?.lineitem_hsn_sac_code || li?.item_hsn_sac_code || li?.master_hsn_sac_code || li?.hsn || '').replace(/\D/g, '');
    const qtyUnit = normalizeNicUqc(li?.unit_short_name || li?.unit_name || li?.unit || 'PCS');

    totalValue += taxable;
    totalCess += cess;
    if (isInterState) {
      totalIgst += rawTax;
    } else {
      const half = round2(rawTax / 2);
      totalCgst += half;
      totalSgst += half;
    }

    return {
      productName: String(li?.item_name || 'Item').trim().slice(0, 100),
      productDesc: String(li?.item_name || 'Item').trim().slice(0, 100),
      hsnCode: Number(hsnClean) || 0,
      quantity: round2(qty),
      qtyUnit,
      cgstRate: isInterState ? 0 : round2(taxRate / 2),
      sgstRate: isInterState ? 0 : round2(taxRate / 2),
      igstRate: isInterState ? taxRate : 0,
      cessRate: 0,
      cessNonAdvol: 0,
      taxableAmount: taxable,
    };
  });

  totalValue = round2(totalValue);
  totalCess = round2(totalCess);
  if (isInterState) {
    totalIgst = round2(totalIgst);
    totalCgst = 0;
    totalSgst = 0;
  } else {
    const symHalf = round2((totalCgst + totalSgst) / 2);
    totalCgst = symHalf;
    totalSgst = symHalf;
    totalIgst = 0;
  }

  const totInvValue = round2(
    Number(invoice?.txn_total_amount) > 0
      ? invoice.txn_total_amount
      : totalValue + totalCgst + totalSgst + totalIgst + totalCess
  );

  const transDocDate = invoice?.txn_eway_bill_date ? formatNicDocDate(invoice.txn_eway_bill_date) : '';

  return {
    version: '1.0.062018',
    billLists: [
      {
        userGstin: fromGstin,
        supplyType: 'O',
        subSupplyType: 1,
        docType: 'INV',
        docNo: String(invoice?.txn_ref_number_char || invoice?.txn_id || '').trim().slice(0, 16),
        docDate: formatNicDocDate(invoice?.txn_date),
        fromGstin,
        fromTrdName: String(company?.firm_name || company?.name || '').trim().slice(0, 100),
        fromAddr1: fromAddress.slice(0, 120),
        fromAddr2: '',
        fromPlace: resolvePlace(fromAddress, fromState),
        fromPincode,
        fromStateCode,
        actualFromStateCode: fromStateCode,
        toGstin,
        toTrdName: String(party?.full_name || invoice?.customer_name || 'Unregistered Buyer').trim().slice(0, 100),
        toAddr1: toAddress.slice(0, 120),
        toAddr2: '',
        toPlace: resolvePlace(toAddress, toState),
        toPincode,
        toStateCode,
        actualToStateCode: toStateCode,
        totalValue,
        cgstValue: totalCgst,
        sgstValue: totalSgst,
        igstValue: totalIgst,
        cessValue: totalCess,
        totInvValue,
        transMode: resolveTransportModeCode(invoice?.transport_mode) || 1,
        transDistance: Math.max(0, Math.round(Number(invoice?.transport_distance_km || 0))),
        transporterName: String(invoice?.transporter_name || '').trim().slice(0, 100),
        transporterId: String(invoice?.transporter_id || '').trim().toUpperCase().slice(0, 15),
        transDocNo: '',
        transDocDate,
        vehicleNo: normalizeVehicleNumber(invoice?.vehicle_number || invoice?.vehicle_no),
        vehicleType: 'R',
        itemList,
      },
    ],
  };
}
