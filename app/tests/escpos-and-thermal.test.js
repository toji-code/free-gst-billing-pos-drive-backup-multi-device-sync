const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildEscPosQrCodeBuffer,
  buildThermalEscPosBuffer,
  buildThermalHtml,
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
