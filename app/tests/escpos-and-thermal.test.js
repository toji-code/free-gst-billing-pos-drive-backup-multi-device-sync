const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildEscPosQrCodeBuffer,
  buildThermalEscPosBuffer,
  buildThermalHtml,
  calculateYouSaved,
  sanitizeEscPosAscii,
} = require('../dist-electron/electron/services/escpos-builder');
const {
  DEFAULT_PRINT_CONFIG,
  DEFAULT_MODULE_ROUTING,
  resolvePrintRouteForModule,
} = require('../dist-electron/src/types/print');
const { isValidEscPosBuffer } = require('../dist-electron/electron/services/raw-spooler');

const SAMPLE_DOC = {
  companyName: 'Bagi General Stores',
  companyPhone: '9876543210',
  title: 'TAX INVOICE',
  refNumber: 'INV-101',
  date: '2026-12-23',
  partyName: 'Acme Corp',
  lines: [{ name: 'Sugar 1kg', qty: 2, rate: 45, amount: 90 }],
  taxAmount: 4.5,
  grandTotal: 94.5,
  footerNote: '',
};

test('sanitizeEscPosAscii converts Rupee symbol to Rs. and strips non-ASCII', () => {
  assert.equal(sanitizeEscPosAscii('Total ₹1,250 – “Paid”…'), 'Total Rs.1,250 - "Paid"...');
  assert.equal(sanitizeEscPosAscii('Item™ ★'), 'Item ');
});

test('buildThermalEscPosBuffer ends with GS V 66 0 when autoCut is true and omits when false', () => {
  const cutBuf = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '80mm', autoCut: true });
  assert.equal(isValidEscPosBuffer(cutBuf), true);
  assert.equal(cutBuf.subarray(-4).toString('hex'), '1d564200');

  const noCutBuf = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '58mm', autoCut: false });
  assert.equal(isValidEscPosBuffer(noCutBuf), true);
  assert.notEqual(noCutBuf.subarray(-4).toString('hex'), '1d564200');
});

test('buildThermalEscPosBuffer repeats receipt and auto-cut for multiple copies', () => {
  const buf = buildThermalEscPosBuffer(
    { ...SAMPLE_DOC, companyName: '₹ Store' },
    { rollWidth: '80mm', autoCut: true, copies: 2 }
  );
  const cutMarker = Buffer.from([0x1d, 0x56, 0x42, 0x00]);
  let cutCount = 0;
  let idx = 0;
  while ((idx = buf.indexOf(cutMarker, idx)) !== -1) {
    cutCount++;
    idx += cutMarker.length;
  }
  assert.equal(cutCount, 2);
  assert.equal(buf.toString('ascii').includes('Rs. Store'.toUpperCase()), true);
});

test('buildThermalEscPosBuffer emits native GS ( k UPI QR bytes only when enabled', () => {
  const qrPrefix = Buffer.from([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]);
  const upiUri = 'upi://pay?pa=store@upi&pn=Bagi%20Stores&am=94.50&cu=INR';

  const withQr = buildThermalEscPosBuffer(
    { ...SAMPLE_DOC, paidAmount: 0, balanceDue: 94.5, upiQrData: upiUri },
    { rollWidth: '80mm', showUpiQr: true, autoCut: true }
  );
  assert.equal(withQr.includes(qrPrefix), true);
  assert.equal(withQr.includes(Buffer.from(upiUri, 'ascii')), true);

  const withoutQr = buildThermalEscPosBuffer(
    { ...SAMPLE_DOC, paidAmount: 0, balanceDue: 94.5, upiQrData: upiUri },
    { rollWidth: '80mm', showUpiQr: false, autoCut: true }
  );
  assert.equal(withoutQr.includes(qrPrefix), false);

  assert.equal(buildEscPosQrCodeBuffer('').length, 0);
});

test('raw-spooler rejects raw %PDF payloads for safety', () => {
  assert.equal(isValidEscPosBuffer(Buffer.from('%PDF-1.4 raw bytes')), false);
});

test('buildThermalHtml uses pure #000000 ink and omits blank footer note', () => {
  const htmlBlank = buildThermalHtml(SAMPLE_DOC, { rollWidth: '80mm', darkness: 'dark' });
  assert.match(htmlBlank, /#000000/);
  assert.match(htmlBlank, /-webkit-font-smoothing:\s*none/);
  assert.doesNotMatch(htmlBlank, /data-testid="footer-note"/);

  const htmlWithNote = buildThermalHtml({ ...SAMPLE_DOC, footerNote: 'Visit again!' }, { rollWidth: '80mm' });
  assert.match(htmlWithNote, /data-testid="footer-note"/);
  assert.match(htmlWithNote, /Visit again!/);
});

test('default print config enables directPrintByDefault and configures default retail note & greeting', () => {
  assert.equal(DEFAULT_PRINT_CONFIG.directPrintByDefault, true);
  assert.equal(DEFAULT_PRINT_CONFIG.defaultTerms, '');
  assert.equal(DEFAULT_PRINT_CONFIG.showFooterNote, true);
  assert.equal(DEFAULT_PRINT_CONFIG.thermalFooterText, 'Note: Keep this bill safe.');
  assert.equal(DEFAULT_PRINT_CONFIG.thermalGreetingText, '*** THANK YOU VISIT AGAIN ***');
  assert.equal(DEFAULT_MODULE_ROUTING.sale, 'thermal');
  assert.equal(resolvePrintRouteForModule(DEFAULT_PRINT_CONFIG, 'reports').mode, 'normal');
});

test('buildThermalEscPosBuffer emits at most 1-2 leading newlines after ESC @ (compact 2-line top gap)', () => {
  for (const theme of ['thermal_gst_pro_boxed', 'thermal_gst_detailed', 'thermal_compact', 'thermal_minimal', 'thermal_ascii_matrix', 'thermal_supermarket_card', 'thermal_bill_of_supply']) {
    const buf = buildThermalEscPosBuffer(SAMPLE_DOC, { rollWidth: '80mm', thermalTheme: theme });
    assert.equal(buf[0], 0x1b);
    assert.equal(buf[1], 0x40);
    // Count consecutive LF bytes immediately following ESC @ before printable content
    let leadingLfs = 0;
    for (let i = 2; i < buf.length && i < 20; i++) {
      if (buf[i] === 0x0a) leadingLfs++;
      else if (buf[i] >= 0x21 && buf[i] <= 0x7e) break;
    }
    assert.ok(leadingLfs <= 2, `${theme} emitted ${leadingLfs} leading newlines after ESC @`);
  }
});

test('calculateYouSaved matches Vyapar Invoice #14763 (6.32, never 15.07), prevents line-discount double-count, supports zero-MRP + bill discount & suppresses purchases', () => {
  const inv14763Lines = [
    { name: 'SUNFEST GLUCOSE RS 10', qty: 1, mrp: 10, rate: 8.73, taxable: 8.73, taxAmt: 0.44, taxPercent: 5, amount: 9.17 },
    { name: 'RIN BAR 10RS', qty: 2, mrp: 10, rate: 7.77, taxable: 15.54, taxAmt: 2.8, taxPercent: 18, amount: 18.34 },
    { name: 'VIM BAR RS 5', qty: 2, mrp: 5, rate: 3.88, taxable: 7.77, taxAmt: 1.4, taxPercent: 18, amount: 9.17 },
    { name: 'TIDE PDR 10RS', qty: 1, mrp: 10, rate: 7.63, taxable: 7.63, taxAmt: 1.37, taxPercent: 18, amount: 9.0 },
    { name: 'NEO MAT LIQ 2 IN 1 RS 10', qty: 2, mrp: 10, rate: 7.63, taxable: 15.25, taxAmt: 2.75, taxPercent: 18, amount: 18.0 },
  ];
  assert.equal(calculateYouSaved(inv14763Lines, 0, false), 6.32);

  // Even if stored line amount is tax-exclusive (equals taxable), guard flips to taxable + taxAmt
  const taxExclLines = inv14763Lines.map((l) => ({ ...l, amount: l.taxable }));
  assert.equal(calculateYouSaved(taxExclLines, 0, false), 6.32);

  // ESC/POS renders 6.32 (never 15.07 or 15.08)
  const escTxt = buildThermalEscPosBuffer(
    {
      companyName: 'BAGI GENERAL STORES',
      companyAddress: '1371 Bazar Road Hukkeri',
      refNumber: '14763',
      date: '2026-12-30',
      lines: inv14763Lines,
      subtotal: 54.92,
      taxAmount: 8.76,
      grandTotal: 64,
      paidAmount: 64,
      balanceDue: 0,
    },
    { rollWidth: '3inch', thermalTheme: 'thermal_gst_pro_boxed', showYouSaved: true }
  ).toString('latin1');
  assert.ok(escTxt.includes('6.32'), `Expected ESC/POS You Saved 6.32, got:\n${escTxt}`);
  assert.equal(escTxt.includes('15.07'), false);
  assert.equal(escTxt.includes('15.08'), false);

  // No double-counting line discount: MRP 100, rate 90, lineDiscount 10, inclusive total 80 => 20 (NOT 30)
  assert.equal(
    calculateYouSaved([{ qty: 1, mrp: 100, rate: 90, discount: 10, amount: 80 }], 0, false),
    20
  );

  // Zero-MRP fallback + bill discount: lineDiscount 15 + billDiscount 25 => 40
  assert.equal(
    calculateYouSaved([{ qty: 1, mrp: 0, rate: 100, discount: 15, amount: 85 }], 25, false),
    40
  );

  // Purchase suppression => 0 and no YOU SAVED text in ESC/POS
  assert.equal(calculateYouSaved(inv14763Lines, 0, true), 0);
  const purchaseEsc = buildThermalEscPosBuffer(
    {
      companyName: 'BAGI GENERAL STORES',
      refNumber: 'PUR-1',
      date: '2026-12-30',
      lines: inv14763Lines,
      subtotal: 54.92,
      taxAmount: 8.76,
      grandTotal: 64,
    },
    { rollWidth: '3inch', isPurchaseDoc: true, showYouSaved: true }
  ).toString('latin1');
  assert.equal(purchaseEsc.includes('YOU SAVED'), false);
});
