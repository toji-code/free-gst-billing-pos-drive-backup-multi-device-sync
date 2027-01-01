export interface ThermalDocumentLine {
  name: string;
  qty: number;
  unit?: string;
  mrp?: number;
  rate: number;
  taxable?: number;
  discount?: number;
  taxPercent?: number;
  taxAmt?: number;
  cessAmt?: number;
  amount: number;
  hsn?: string;
}

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Canonical Vyapar-parity You Saved calculator (mirrored with print-templates/helpers.ts).
 * - Hard-returns 0 on Purchase / Purchase-Return documents.
 * - Compares tax-inclusive MRP * qty against the post-discount tax-inclusive line total.
 * - Guards against tax-exclusive stored line totals by falling back to taxable + tax + cess.
 * - Never double-counts line discount on top of (MRP * qty - lineInclusiveTotal).
 */
export function calculateYouSaved(
  lines: Array<{
    qty?: number;
    mrp?: number;
    rate?: number;
    taxable?: number;
    discount?: number;
    taxAmt?: number;
    cessAmt?: number;
    amount?: number;
  }>,
  billDiscount = 0,
  isPurchaseDoc = false
): number {
  if (isPurchaseDoc) return 0;
  let lineSavings = 0;
  for (const li of lines || []) {
    const qty = Number(li.qty ?? 0) || 0;
    const mrp = Number(li.mrp ?? 0) || 0;
    const disc = Math.max(0, Number(li.discount ?? 0) || 0);
    const taxable = Math.max(0, Number(li.taxable ?? 0) || 0);
    const tax = Math.max(0, Number(li.taxAmt ?? 0) || 0);
    const cess = Math.max(0, Number(li.cessAmt ?? 0) || 0);
    const rawTotal = Number(li.amount ?? 0) || 0;
    const inclusiveFallback = taxable > 0 ? round2(taxable + tax + cess) : 0;

    let lineInclusiveTotal = rawTotal;
    if (tax > 0 && inclusiveFallback > 0) {
      if (rawTotal <= 0 || Math.abs(rawTotal - taxable) < 0.02) {
        lineInclusiveTotal = inclusiveFallback;
      }
    } else if (lineInclusiveTotal <= 0) {
      lineInclusiveTotal =
        inclusiveFallback > 0
          ? inclusiveFallback
          : Math.max(0, round2((Number(li.rate ?? 0) || 0) * qty - disc));
    }

    if (mrp > 0) {
      lineSavings += Math.max(0, round2(mrp * qty - lineInclusiveTotal));
    } else {
      lineSavings += disc;
    }
  }
  return round2(lineSavings + Math.max(0, round2(Number(billDiscount) || 0)));
}

export interface ThermalDocumentData {
  companyName: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  companyGstin?: string;
  title?: string;
  refNumber: string;
  date: string;
  partyName?: string;
  paymentMode?: string;
  originalInvoiceNo?: string;
  originalInvoiceDate?: string;
  isInterState?: boolean;
  isUtgst?: boolean;
  isComposition?: boolean;
  reverseCharge?: boolean;
  lines: ThermalDocumentLine[];
  subtotal?: number;
  discountAmount?: number;
  taxAmount?: number;
  cessAmount?: number;
  roundOff?: number;
  grandTotal: number;
  paidAmount?: number;
  cashTendered?: number;
  balanceDue?: number;
  previousBalance?: number;
  currentBalance?: number;
  youSaved?: number;
  amountInWords?: string;
  termsAndConditionsText?: string;
  greetingText?: string;
  footerNote?: string;
  upiQrData?: string;
  upiId?: string;
}

export interface ThermalBuildOptions {
  rollWidth?: '58mm' | '80mm' | '2inch' | '3inch' | '4inch' | 'custom';
  customChars?: number;
  darkness?: 'normal' | 'dark' | 'extra-dark';
  thermalTheme?: string;
  autoCut?: boolean;
  extraLines?: number;
  openDrawer?: boolean;
  showUpiQr?: boolean;
  isPurchaseDoc?: boolean;
  showPaymentMode?: boolean;
  showYouSaved?: boolean;
  showCompanyName?: boolean;
  showCompanyAddress?: boolean;
  showCompanyPhone?: boolean;
  showCompanyEmail?: boolean;
  showCompanyGstin?: boolean;
  showCustomerDetails?: boolean;
  showItemSNo?: boolean;
  showHsn?: boolean;
  showMrp?: boolean;
  showDiscount?: boolean;
  showUnit?: boolean;
  showTotalQty?: boolean;
  showDecimal?: boolean;
  showTaxBreakup?: boolean;
  showPreviousBalance?: boolean;
  showCashTendered?: boolean;
  showCess?: boolean;
  showFooterNote?: boolean;
  showGreeting?: boolean;
  showAmountInWords?: boolean;
  showTermsAndConditions?: boolean;
  termsAndConditionsText?: string;
  copies?: number;
}

/**
 * Sanitizes UTF-8 text into safe CP437/ASCII for Indian thermal printers.
 * Converts ₹ → Rs., smart quotes/dashes to ASCII, and strips unsupported multi-byte characters.
 */
export function sanitizeEscPosAscii(input: string): string {
  return String(input || '')
    .replace(/₹/g, 'Rs.')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x20-\x7e]/g, '');
}

const ESC = 0x1b;
const GS = 0x1d;

/**
 * Builds standard ESC/POS native QR code command sequence using GS ( k (Model 2, ECC level M).
 * Renders razor-sharp, scannable QR codes directly in thermal printer firmware.
 */
export function buildEscPosQrCodeBuffer(data: string, moduleSize = 6): Buffer {
  const payload = Buffer.from(sanitizeEscPosAscii(data), 'ascii');
  if (payload.length === 0) return Buffer.alloc(0);
  const clampedSize = Math.max(3, Math.min(8, Math.floor(moduleSize)));
  const storeLen = payload.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  return Buffer.concat([
    // Function 165: Select QR Code model 2 (n1=50, n2=0)
    Buffer.from([GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]),
    // Function 167: Set module size
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, clampedSize]),
    // Function 169: Set error correction level M (49)
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]),
    // Function 180: Store data in symbol storage area
    Buffer.from([GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]),
    payload,
    // Function 181: Print the QR code symbol
    Buffer.from([GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]),
  ]);
}

function padRight(str: string, width: number): string {
  const s = str.slice(0, width);
  return s + ' '.repeat(Math.max(0, width - s.length));
}

function padLeft(str: string, width: number): string {
  const s = str.slice(0, width);
  return ' '.repeat(Math.max(0, width - s.length)) + s;
}

function linePair(left: string, right: string, width: number): string {
  const r = right.slice(0, width);
  const maxLeft = Math.max(1, width - r.length - 1);
  const l = left.slice(0, maxLeft);
  const gap = Math.max(1, width - l.length - r.length);
  return `${l}${' '.repeat(gap)}${r}`;
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Pure deterministic ESC/POS buffer builder for 58mm (32 chars) and 80mm (48 chars) thermal printers.
 * Always starts with ESC @ (initialize) and ends with GS V 66 0 when autoCut is true.
 */
export function buildThermalEscPosBuffer(
  doc: ThermalDocumentData,
  opts: ThermalBuildOptions = {}
): Buffer {
  const cols =
    opts.rollWidth === '58mm' || opts.rollWidth === '2inch'
      ? 32
      : opts.rollWidth === '4inch'
        ? 64
        : opts.rollWidth === 'custom' && opts.customChars
          ? Math.max(24, Math.min(80, Math.floor(opts.customChars)))
          : 48;
  const copyCount = Math.max(1, Math.min(10, Math.floor(Number(opts.copies || 1))));
  const extraFeed = Math.max(0, Math.min(5, Math.floor(Number(opts.extraLines ?? 0))));
  const theme = String(opts.thermalTheme || 'thermal_gst_pro_boxed');
  const isCompact = theme === 'theme3' || theme === 'thermal_compact';
  const isDetailedGst = theme === 'theme2' || theme === 'thermal_gst_detailed';
  const isMinimal = theme === 'theme1' || theme === 'thermal_minimal';
  const isAsciiMatrix = theme === 'thermal_ascii_matrix';
  const isSupermarketCard = theme === 'thermal_supermarket_card';
  const isGstProBoxed =
    theme === 'thermal_gst_pro_boxed' || theme === 'thermal_bold_header' || theme === 'theme4';
  const isBillOfSupply = theme === 'thermal_bill_of_supply';
  const isComp = Boolean(doc.isComposition || isBillOfSupply);
  const stateTaxLbl = doc.isInterState ? 'IGST' : doc.isUtgst ? 'UTGST' : 'SGST';
  const chunks: Buffer[] = [];
  const push = (...bytes: number[]) => chunks.push(Buffer.from(bytes));
  const text = (s: string) => chunks.push(Buffer.from(`${sanitizeEscPosAscii(s)}\n`, 'ascii'));
  const divider = (ch = '-') => text(ch.repeat(cols));

  for (let copyIdx = 0; copyIdx < copyCount; copyIdx++) {
    // Initialize printer (0 leading newlines for tight top margin)
    push(ESC, 0x40); // ESC @

    // Store header — exact 5-line order (Vyapar structure, zero PAN):
    // 1. Name -> 2. Address -> 3. Phone -> 4. Email -> 5. GSTIN
    const fmt = (val: number) => (opts.showDecimal === false ? String(Math.round(Number(val) || 0)) : (Number(val) || 0).toFixed(2));
    push(ESC, 0x61, 0x01); // center
    push(ESC, 0x45, 0x01); // bold ON
    if (opts.showCompanyName !== false) {
      if (isSupermarketCard) {
        text(`[ ${(doc.companyName || 'BG').trim().slice(0, 2).toUpperCase()} ]`);
        push(GS, 0x21, 0x01);
        text(sanitizeEscPosAscii(doc.companyName || 'BUSINESS').toUpperCase().slice(0, cols));
        push(GS, 0x21, 0x00);
      } else {
        if (!isMinimal && !isAsciiMatrix) {
          push(GS, 0x21, 0x01);
        }
        text(sanitizeEscPosAscii(doc.companyName || 'BUSINESS').toUpperCase().slice(0, cols));
        push(GS, 0x21, 0x00); // normal size
      }
    }
    push(ESC, 0x45, 0x00); // bold OFF
    if (opts.showCompanyAddress !== false && doc.companyAddress) text(sanitizeEscPosAscii(doc.companyAddress).slice(0, cols));
    if (opts.showCompanyPhone !== false && doc.companyPhone) text(`Ph: ${sanitizeEscPosAscii(doc.companyPhone)}`.slice(0, cols));
    if (opts.showCompanyEmail !== false && doc.companyEmail) text(`Email: ${sanitizeEscPosAscii(doc.companyEmail)}`.slice(0, cols));
    if (opts.showCompanyGstin !== false && doc.companyGstin) {
      text(`GSTIN: ${sanitizeEscPosAscii(doc.companyGstin)}`.slice(0, cols));
    }
    if (isAsciiMatrix) {
      divider('=');
      push(ESC, 0x61, 0x01);
      text(opts.isPurchaseDoc ? '=== SUPPLIER (FROM) ===' : '=== PARTY DETAILS ===');
    } else if (isGstProBoxed) {
      divider('-');
      push(ESC, 0x61, 0x01);
      push(ESC, 0x45, 0x01);
      text(sanitizeEscPosAscii(opts.isPurchaseDoc ? (doc.title || 'PURCHASE VOUCHER') : (doc.title || 'TAX INVOICE')));
      push(ESC, 0x45, 0x00);
    } else if (!isCompact) {
      divider(isMinimal ? '.' : '-');
    }
    if (isComp) {
      push(ESC, 0x61, 0x01);
      text('BILL OF SUPPLY');
      text('Composition taxable person, not eligible');
      text('to collect tax on supplies');
      divider('-');
    }
    if (doc.reverseCharge) {
      push(ESC, 0x61, 0x01);
      text('Tax payable on Reverse Charge basis');
    }

    // Invoice meta
    push(ESC, 0x61, 0x00); // left align
    if (!isCompact && !isMinimal && !isComp && !isGstProBoxed && doc.title) {
      push(ESC, 0x45, 0x01);
      text(sanitizeEscPosAscii(doc.title).toUpperCase());
      push(ESC, 0x45, 0x00);
    }
    text(linePair(`Bill: ${doc.refNumber}`, doc.date, cols));
    if (doc.originalInvoiceNo) {
      text(`Orig. Inv: ${sanitizeEscPosAscii(doc.originalInvoiceNo)}${doc.originalInvoiceDate ? ` (${doc.originalInvoiceDate})` : ''}`.slice(0, cols));
    }
    if (opts.showCustomerDetails !== false && doc.partyName) {
      const partyLbl = opts.isPurchaseDoc ? 'Supplier (From)' : 'Party';
      text(`${partyLbl}: ${sanitizeEscPosAscii(doc.partyName)}`.slice(0, cols));
      if (opts.isPurchaseDoc && doc.companyName) {
        text(`Buyer (To): ${sanitizeEscPosAscii(doc.companyName)}`.slice(0, cols));
      }
    }
    divider('-');

    const showEscMrpCol =
      isGstProBoxed &&
      cols >= 44 &&
      opts.showMrp !== false &&
      doc.lines.some((l) => (Number(l.mrp) || 0) > 0);
    // Column headers (template-specific structures)
    push(ESC, 0x45, 0x01);
    if (isMinimal && cols >= 44) {
      text(`${padRight('SN', 3)}${padRight('ITEM', 21)}${padLeft('QTY', 5)}${padLeft('PRC', 9)}${padLeft('AMT', 10)}`);
    } else if (isGstProBoxed) {
      text('# Items');
      if (showEscMrpCol) {
        const wRest = cols - 2;
        const wQty = Math.floor(wRest * 0.28);
        const wMrp = Math.floor(wRest * 0.23);
        const wRate = Math.floor(wRest * 0.23);
        const wAmt = wRest - wQty - wMrp - wRate;
        text(`  ${padRight('Qty', wQty)}${padLeft('MRP', wMrp)}${padLeft('Rate', wRate)}${padLeft('Amount', wAmt)}`);
      } else {
        text(`  ${padRight('Qty', Math.floor(cols / 3))}${padLeft('Price', Math.floor(cols / 3))}${padLeft('Amount', cols - 2 - Math.floor(cols / 3) * 2)}`);
      }
    } else if (isAsciiMatrix) {
      text(`${padRight('Items/HSN', cols - 19)}${padLeft('Tax+%', 9)}${padLeft('Total', 10)}`);
    } else if (isCompact || isBillOfSupply || cols === 32) {
      text(`${padRight('ITEM', cols - 17)} ${padLeft('QTY', 4)} ${padLeft('AMT', 11)}`);
    } else {
      text(`${padRight('ITEM', 22)} ${padLeft('QTY', 5)} ${padLeft('RATE', 9)} ${padLeft('AMT', 9)}`);
    }
    push(ESC, 0x45, 0x00);
    if (!isCompact) divider(isAsciiMatrix ? '=' : '-');

    // Line items
    let totalQtySum = 0;
    for (let idx = 0; idx < doc.lines.length; idx++) {
      const li = doc.lines[idx];
      totalQtySum += Number(li.qty) || 0;
      const snoPrefix = opts.showItemSNo === true ? `${idx + 1}. ` : '';
      const hsnSuffix = !isComp && (opts.showHsn !== undefined ? opts.showHsn : isDetailedGst) && li.hsn ? ` [${li.hsn}]` : '';
      const mrpSuffix = opts.showMrp !== false && li.mrp && li.mrp > 0 ? ` MRP:${fmt(li.mrp)}` : '';
      const discSuffix = opts.showDiscount !== false && li.discount && li.discount > 0 ? ` -${fmt(li.discount)}` : '';
      const qtyStr = opts.showUnit !== false && li.unit ? `${li.qty}${li.unit}` : String(li.qty);
      const cleanName = sanitizeEscPosAscii(`${snoPrefix}${li.name}${hsnSuffix}`);
      const isThreeColLayout = isCompact || isBillOfSupply || isAsciiMatrix || cols === 32;
      const rateSub = isThreeColLayout ? `Rate:${fmt(li.rate)}` : '';
      if (isGstProBoxed) {
        text(cleanName.slice(0, cols));
        const inlineMrp = !showEscMrpCol && opts.showMrp !== false && li.mrp && li.mrp > 0 ? `MRP:${fmt(li.mrp)}` : '';
        const otherSubMeta: string[] = [];
        if (!isComp && opts.showTaxBreakup !== false && li.taxPercent) otherSubMeta.push(`GST ${li.taxPercent}%`);
        if (opts.showHsn && li.hsn) otherSubMeta.push(`HSN:${li.hsn}`);
        if (inlineMrp) {
          chunks.push(Buffer.from('  ', 'ascii'));
          push(ESC, 0x45, 0x01); // bold ON for MRP
          chunks.push(Buffer.from(sanitizeEscPosAscii(inlineMrp), 'ascii'));
          push(ESC, 0x45, 0x00); // bold OFF
          text(otherSubMeta.length ? ` ${sanitizeEscPosAscii(otherSubMeta.join(' '))}`.slice(0, Math.max(0, cols - inlineMrp.length - 2)) : '');
        } else if (otherSubMeta.length) {
          text(`  ${sanitizeEscPosAscii(otherSubMeta.join(' '))}`.slice(0, cols));
        }
        if (showEscMrpCol) {
          const wRest = cols - 2;
          const wQty = Math.floor(wRest * 0.28);
          const wMrp = Math.floor(wRest * 0.23);
          const wRate = Math.floor(wRest * 0.23);
          const wAmt = wRest - wQty - wMrp - wRate;
          const mrpTxt = li.mrp && li.mrp > 0 ? fmt(li.mrp) : '-';
          chunks.push(Buffer.from(sanitizeEscPosAscii(`  ${padRight(qtyStr, wQty)}`), 'ascii'));
          push(ESC, 0x45, 0x01); // bold ON for MRP
          chunks.push(Buffer.from(sanitizeEscPosAscii(padLeft(mrpTxt, wMrp)), 'ascii'));
          push(ESC, 0x45, 0x00); // bold OFF
          text(`${padLeft(fmt(li.rate), wRate)}${padLeft(fmt(li.amount), wAmt)}`);
        } else {
          text(`  ${padRight(qtyStr, Math.floor(cols / 3))}${padLeft(fmt(li.rate), Math.floor(cols / 3))}${padLeft(fmt(li.amount), cols - 2 - Math.floor(cols / 3) * 2)}`);
        }
      } else if (isMinimal && cols >= 44) {
        const sn = opts.showItemSNo === false ? '  ' : padRight(String(idx + 1), 3);
        text(`${sn}${padRight(sanitizeEscPosAscii(li.name), 21)}${padLeft(qtyStr, 5)}${padLeft(fmt(li.rate), 9)}${padLeft(fmt(li.amount), 10)}`);
      } else if (isAsciiMatrix) {
        const pct = !isComp && opts.showTaxBreakup !== false && li.taxPercent ? `+${li.taxPercent}%` : '';
        text(`${padRight(cleanName, cols - 19)}${padLeft(pct, 9)}${padLeft(fmt(li.amount), 10)}`);
      } else if (isCompact || isBillOfSupply || cols === 32) {
        text(`${padRight(cleanName, cols - 17)} ${padLeft(qtyStr, 4)} ${padLeft(fmt(li.amount), 11)}`);
      } else {
        text(`${padRight(cleanName, 22)} ${padLeft(qtyStr, 5)} ${padLeft(fmt(li.rate), 9)} ${padLeft(fmt(li.amount), 9)}`);
      }
      if (!isGstProBoxed && (rateSub || mrpSuffix || discSuffix)) {
        const prefix = sanitizeEscPosAscii(rateSub ? `  ${rateSub}` : '  ');
        const boldMrp = mrpSuffix ? sanitizeEscPosAscii(mrpSuffix) : '';
        const tail = discSuffix ? sanitizeEscPosAscii(discSuffix) : '';
        if (boldMrp) {
          chunks.push(Buffer.from(prefix, 'ascii'));
          push(ESC, 0x45, 0x01); // bold ON for MRP
          chunks.push(Buffer.from(boldMrp, 'ascii'));
          push(ESC, 0x45, 0x00); // bold OFF
          text(tail.slice(0, Math.max(0, cols - prefix.length - boldMrp.length)));
        } else {
          text(`${prefix}${tail}`.slice(0, cols));
        }
      }
    }
    if (isAsciiMatrix) {
      push(ESC, 0x61, 0x01);
      text('=== SUMMARY ===');
      push(ESC, 0x61, 0x00);
    } else {
      divider('-');
    }

    // Totals
    if (opts.showTotalQty !== false) {
      text(linePair('Total Items / Qty', `${doc.lines.length} / ${totalQtySum}`, cols));
    }
    if (!isMinimal && doc.subtotal != null && doc.subtotal !== doc.grandTotal) {
      text(linePair('Subtotal', fmt(doc.subtotal), cols));
    }
    if (opts.showDiscount !== false && !isMinimal && doc.discountAmount && doc.discountAmount > 0) {
      text(linePair('Discount', `-${fmt(doc.discountAmount)}`, cols));
    }
    if (!isComp && opts.showTaxBreakup !== false && doc.taxAmount && doc.taxAmount > 0) {
      const taxLbl = doc.isInterState ? 'IGST Tax' : `GST (CGST+${stateTaxLbl})`;
      text(linePair(taxLbl, fmt(doc.taxAmount), cols));
      if (opts.showCess !== false && doc.cessAmount && doc.cessAmount > 0.001) {
        text(linePair('Cess', fmt(doc.cessAmount), cols));
      }
      text(linePair('Total GST', fmt(doc.taxAmount + (doc.cessAmount || 0)), cols));
    }

    push(ESC, 0x45, 0x01);
    push(GS, 0x21, 0x01); // double height for Grand Total
    text(linePair('TOTAL', `Rs. ${fmt(doc.grandTotal)}`, cols));
    push(GS, 0x21, 0x00);
    push(ESC, 0x45, 0x00);

    // Amount in Words immediately beneath TOTAL (before You Saved, Received, Balance, Terms & Footer)
    if (opts.showAmountInWords === true && doc.grandTotal > 0 && doc.amountInWords) {
      push(ESC, 0x61, 0x01);
      text(sanitizeEscPosAscii(doc.amountInWords).trim());
      push(ESC, 0x61, 0x00);
    }

    // Working You Saved banner (canonical Vyapar-parity tax-inclusive formula) — suppressed on purchase docs
    const computedSavings = opts.isPurchaseDoc
      ? 0
      : doc.youSaved != null
        ? round2(Math.max(0, Number(doc.youSaved) || 0))
        : calculateYouSaved(doc.lines, doc.discountAmount || 0, false);
    if (!opts.isPurchaseDoc && opts.showYouSaved !== false && computedSavings > 0.01) {
      push(ESC, 0x61, 0x01);
      push(ESC, 0x45, 0x01);
      text(`*** YOU SAVED Rs. ${computedSavings.toFixed(2)} ***`);
      push(ESC, 0x45, 0x00);
      push(ESC, 0x61, 0x00);
    }

    if (doc.paidAmount != null && doc.paidAmount > 0) {
      text(linePair(isCompact ? 'Cash :' : 'Received', fmt(doc.paidAmount), cols));
    }
    if (opts.showCashTendered === true && (doc.cashTendered ?? 0) > 0) {
      const tendered = Number(doc.cashTendered) || 0;
      text(linePair('Cash tendered:', fmt(tendered), cols));
      if (tendered > doc.grandTotal + 0.01) {
        text(linePair('Change return:', fmt(tendered - doc.grandTotal), cols));
      }
    }
    if (doc.balanceDue != null && doc.balanceDue > 0) {
      text(linePair('Balance Due', fmt(doc.balanceDue), cols));
    }
    if (opts.showPreviousBalance === true && (doc.previousBalance || doc.currentBalance)) {
      text(linePair('Previous Balance', fmt(Number(doc.previousBalance) || 0), cols));
      text(linePair('Current Balance', fmt(Number(doc.currentBalance) || 0), cols));
    }
    if (opts.showPaymentMode !== false && doc.paymentMode) {
      const cleanMode = sanitizeEscPosAscii(doc.paymentMode).trim();
      if (cleanMode) text(`Mode: ${cleanMode}`.slice(0, cols));
    }
    if (isCompact) {
      push(ESC, 0x61, 0x02);
      text('E & O.E');
      push(ESC, 0x61, 0x00);
    }

    // Smart Unpaid-Only Native ESC/POS UPI QR code (GS ( k) — enforces all 3 gates + Purchase suppression
    const computedDue = Math.max(
      0,
      doc.balanceDue !== undefined && doc.balanceDue !== null
        ? Number(doc.balanceDue) || 0
        : Number(doc.grandTotal || 0) - Number(doc.paidAmount ?? doc.grandTotal ?? 0)
    );
    const cleanQr = String(doc.upiQrData || '').trim();
    const cleanUpiId = String(doc.upiId || '').trim();
    const hasValidUpi = cleanQr.startsWith('upi://') && (!cleanUpiId || cleanUpiId.includes('@'));
    if (!opts.isPurchaseDoc && opts.showUpiQr === true && computedDue > 0.01 && hasValidUpi) {
      divider('-');
      push(ESC, 0x61, 0x01); // center
      text(`Scan to Pay Rs.${computedDue.toFixed(2)}`);
      chunks.push(buildEscPosQrCodeBuffer(cleanQr, opts.rollWidth === '58mm' ? 5 : 6));
      push(0x0a); // newline after QR
      if (cleanUpiId) text(sanitizeEscPosAscii(cleanUpiId).slice(0, cols));
      push(ESC, 0x61, 0x00); // left
    }

    // Terms & Conditions (customizable & optional, suppressed on purchase docs)
    const rawEscTerms = opts.isPurchaseDoc
      ? ''
      : String(opts.termsAndConditionsText ?? doc.termsAndConditionsText ?? '').trim();
    if (!opts.isPurchaseDoc && opts.showTermsAndConditions !== false && rawEscTerms) {
      const termLines = sanitizeEscPosAscii(rawEscTerms)
        .split(/\r?\n/)
        .map((ln) => ln.trim())
        .filter(Boolean);
      if (termLines.length > 0) {
        divider('-');
        push(ESC, 0x61, 0x00);
        push(ESC, 0x45, 0x01);
        text('Terms & Conditions');
        push(ESC, 0x45, 0x00);
        for (const ln of termLines) {
          text(ln.slice(0, cols));
        }
      }
    }

    // Bill Note / Terms (above) + single Closing Greeting (sales only, deduplicated)
    const rawEscFooter = opts.isPurchaseDoc
      ? 'Internal Accounting Record - Retain Original Supplier Invoice'
      : (doc.footerNote || '');
    const cleanFooter = opts.showFooterNote === false ? '' : sanitizeEscPosAscii(rawEscFooter).trim();
    const cleanGreeting =
      opts.isPurchaseDoc || opts.showGreeting === false
        ? ''
        : sanitizeEscPosAscii(doc.greetingText || '').trim();
    const footerAlreadyHasGreeting =
      Boolean(cleanGreeting) &&
      cleanFooter.toLowerCase().includes(cleanGreeting.replace(/\*/g, '').trim().toLowerCase());
    const finalFooter = footerAlreadyHasGreeting ? '' : cleanFooter;
    if (finalFooter || cleanGreeting) {
      divider('-');
      push(ESC, 0x61, 0x01);
      if (finalFooter) text(finalFooter);
      if (cleanGreeting) text(cleanGreeting);
      push(ESC, 0x61, 0x00);
    }

    // Feed lines before cut (0-5 configurable, default 0 for zero paper waste)
    if (extraFeed > 0) {
      push(ESC, 0x64, extraFeed);
    }

    // Optional cash drawer kick only on the first copy (ESC p 0 25 250)
    if (opts.openDrawer && copyIdx === 0) {
      push(ESC, 0x70, 0x00, 0x19, 0xfa);
    }

    // Hardware auto-cut per copy (GS V 66 0)
    if (opts.autoCut) {
      push(GS, 0x56, 0x42, 0x00);
    }
  }

  return Buffer.concat(chunks);
}

/**
 * Pure deterministic high-contrast 1-bit HTML builder for thermal driver printing.
 * Uses pure #000000 ink, zero grays, disabled antialiasing, bold weights, and omits blank footer notes.
 */
export function buildThermalHtml(
  doc: ThermalDocumentData,
  opts: ThermalBuildOptions = {}
): string {
  const widthMm = opts.rollWidth === '58mm' ? '58mm' : '80mm';
  const baseWeight =
    opts.darkness === 'extra-dark' ? 800 : opts.darkness === 'normal' ? 600 : 700;
  const cleanFooter = String(doc.footerNote || '').trim();

  const rowsHtml = doc.lines
    .map(
      (li) => `
      <tr>
        <td style="text-align:left;padding:2px 0;vertical-align:top;">${escapeHtml(li.name)}</td>
        <td style="text-align:right;padding:2px 4px;white-space:nowrap;">${li.qty}</td>
        <td style="text-align:right;padding:2px 0;white-space:nowrap;">${li.amount.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(doc.refNumber)}</title>
<style>
  @page { size: ${widthMm} auto; margin: 0; }
  * {
    box-sizing: border-box;
    color: #000000 !important;
    background: #FFFFFF !important;
    -webkit-font-smoothing: none !important;
    text-rendering: geometricPrecision !important;
  }
  html, body {
    margin: 0;
    padding: 1.5mm 2mm 2mm;
    width: ${widthMm};
    font-family: "Segoe UI", Arial, "Helvetica Neue", sans-serif;
    font-size: ${opts.rollWidth === '58mm' ? '10.6px' : '12px'};
    font-weight: ${baseWeight};
    line-height: 1.32;
  }
  .center { text-align: center; }
  .bold { font-weight: 800; }
  .hr { border: 0; border-top: 1.5px dashed #000000; margin: 4px 0; }
  .hr-solid { border: 0; border-top: 1.5px solid #000000; margin: 4px 0; }
  table { width: 100%; border-collapse: collapse; }
  .row { display: flex; justify-content: space-between; margin: 1px 0; }
</style>
</head>
<body>
  <div class="center bold" style="font-size:${opts.rollWidth === '58mm' ? '14.1px' : '16px'};text-transform:uppercase;">${escapeHtml(doc.companyName)}</div>
  ${doc.companyAddress ? `<div class="center">${escapeHtml(doc.companyAddress)}</div>` : ''}
  ${doc.companyPhone ? `<div class="center">Ph: ${escapeHtml(doc.companyPhone)}</div>` : ''}
  ${doc.companyEmail ? `<div class="center">Email: ${escapeHtml(doc.companyEmail)}</div>` : ''}
  ${doc.companyGstin ? `<div class="center">GSTIN: ${escapeHtml(doc.companyGstin)}</div>` : ''}
  <hr class="hr-solid" />
  ${doc.title ? `<div class="center bold">${escapeHtml(doc.title)}</div>` : ''}
  <div class="row"><span>Bill: ${escapeHtml(doc.refNumber)}</span><span>${escapeHtml(doc.date)}</span></div>
  ${doc.partyName ? `<div>Party: ${escapeHtml(doc.partyName)}</div>` : ''}
  <hr class="hr" />
  <table>
    <thead>
      <tr style="border-bottom:1.5px solid #000000;">
        <th style="text-align:left;padding-bottom:2px;">ITEM</th>
        <th style="text-align:right;padding:0 4px 2px;">QTY</th>
        <th style="text-align:right;padding-bottom:2px;">AMT</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <hr class="hr" />
  ${doc.taxAmount && doc.taxAmount > 0 ? `<div class="row"><span>GST Tax</span><span>${doc.taxAmount.toFixed(2)}</span></div>` : ''}
  <div class="row bold" style="font-size:1.2em;"><span>TOTAL</span><span>Rs ${doc.grandTotal.toFixed(2)}</span></div>
  ${doc.paidAmount && doc.paidAmount > 0 ? `<div class="row"><span>Received</span><span>${doc.paidAmount.toFixed(2)}</span></div>` : ''}
  ${doc.balanceDue && doc.balanceDue > 0 ? `<div class="row"><span>Balance Due</span><span>${doc.balanceDue.toFixed(2)}</span></div>` : ''}
  ${cleanFooter ? `<hr class="hr" /><div class="center" data-testid="footer-note">${escapeHtml(cleanFooter)}</div>` : ''}
</body>
</html>`;
}
