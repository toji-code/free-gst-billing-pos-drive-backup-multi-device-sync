const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');

const APP_ROOT = path.join(__dirname, '..');

function loadTranspiledMathModule() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-billing-math-'));
  const compile = (relSrc, outName) => {
    const srcPath = path.join(APP_ROOT, relSrc);
    const source = fs.readFileSync(srcPath, 'utf8');
    const transpiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
      fileName: srcPath,
    });
    const outPath = path.join(tmpDir, outName);
    fs.writeFileSync(outPath, transpiled.outputText, 'utf8');
    return outPath;
  };

  compile('src/utils/gst-states.ts', 'gst-states.js');
  compile('src/utils/gst-calculator.ts', 'gst-calculator.js');
  const mathOut = compile('src/utils/billing-form-math.ts', 'billing-form-math.js');
  return {
    mod: require(mathOut),
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }),
  };
}

test('Inclusive tax back-calculation matches exact paisa for CGST+SGST (intrastate) and IGST (interstate)', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    // 5 x ₹52,000 (incl. 18% GST) with 2% line discount = ₹2,60,000 - ₹5,200 = ₹2,54,800 net
    const intra = mod.calculateBillingSummary({
      lines: [
        { quantity: 5, freeQuantity: 1, pricePerUnit: 52000, discountPercent: 2, discountDriver: 'percent', taxRatePercent: 18 },
        { quantity: 10, freeQuantity: 0, pricePerUnit: 7200, discountPercent: 0, discountDriver: 'percent', taxRatePercent: 18 },
        { quantity: 8, freeQuantity: 1, pricePerUnit: 16500, discountAmount: 500, discountDriver: 'amount', taxRatePercent: 18 },
      ],
      priceIncludesTax: true,
      autoRoundOff: true,
      isInterState: false,
      isMarkedAsPaid: true,
    });

    assert.equal(intra.lines[0].grossAmount, 260000);
    assert.equal(intra.lines[0].discountAmount, 5200);
    assert.equal(intra.lines[0].lineTotal, 254800);
    assert.equal(intra.lines[2].grossAmount, 132000);
    assert.equal(intra.lines[2].discountAmount, 500);
    assert.equal(intra.lines[2].lineTotal, 131500);
    assert.equal(intra.finalTotal, Math.round(intra.rawTotal));
    assert.equal(
      Number((intra.subtotalTaxable + intra.totalTax).toFixed(2)),
      intra.rawTotal
    );
    assert.equal(intra.totalCgst, intra.totalSgst);
    // Verified gst-calculator.ts enforces strict CGST === SGST symmetry (odd-paisa tax rounds both halves symmetrically <= 0.01)
    assert.ok(Math.abs(Number((intra.totalCgst + intra.totalSgst).toFixed(2)) - intra.totalTax) <= 0.01);
    assert.equal(intra.totalIgst, 0);

    // Even-paisa tax bill splits with zero symmetric drift (₹118 incl. 18% GST -> ₹100 + ₹9 CGST + ₹9 SGST)
    const exactEven = mod.calculateBillingSummary({
      lines: [
        { quantity: 1, freeQuantity: 0, pricePerUnit: 118, discountPercent: 0, taxRatePercent: 18 },
      ],
      priceIncludesTax: true,
      autoRoundOff: true,
      isInterState: false,
    });
    assert.equal(exactEven.subtotalTaxable, 100);
    assert.equal(exactEven.totalCgst, 9);
    assert.equal(exactEven.totalSgst, 9);
    assert.equal(Number((exactEven.totalCgst + exactEven.totalSgst).toFixed(2)), exactEven.totalTax);

    // Same bill interstate -> 100% IGST, 0 CGST/SGST
    const inter = mod.calculateBillingSummary({
      lines: [
        { quantity: 5, freeQuantity: 1, pricePerUnit: 52000, discountPercent: 2, discountDriver: 'percent', taxRatePercent: 18 },
        { quantity: 10, freeQuantity: 0, pricePerUnit: 7200, discountPercent: 0, discountDriver: 'percent', taxRatePercent: 18 },
        { quantity: 8, freeQuantity: 1, pricePerUnit: 16500, discountAmount: 500, discountDriver: 'amount', taxRatePercent: 18 },
      ],
      priceIncludesTax: true,
      autoRoundOff: true,
      isInterState: true,
    });

    assert.equal(inter.totalCgst, 0);
    assert.equal(inter.totalSgst, 0);
    assert.equal(inter.totalIgst, inter.totalTax);
    assert.equal(inter.finalTotal, intra.finalTotal);

    // Free Qty tracks stock units while adding ₹0 to taxable value
    assert.equal(intra.totalQty, 23);
    assert.equal(intra.totalFreeQty, 2);
    assert.equal(intra.totalStockUnits, 25);
    assert.equal(mod.computeRowStockTotal(5, 1), 6);
  } finally {
    cleanup();
  }
});

test('Bi-directional discount sync clamps cleanly with zero NaN', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    const byPct = mod.syncDiscountFromPercent(5, 52000, 2);
    assert.equal(byPct.discountPercent, 2);
    assert.equal(byPct.discountAmount, 5200);
    assert.equal(byPct.driver, 'percent');

    const byAmt = mod.syncDiscountFromAmount(8, 16500, 500);
    assert.equal(byAmt.discountAmount, 500);
    assert.equal(byAmt.discountPercent, 0.38);
    assert.equal(byAmt.driver, 'amount');

    // Out-of-bounds & NaN clamping
    const overPct = mod.syncDiscountFromPercent(2, 100, 150);
    assert.equal(overPct.discountPercent, 100);
    assert.equal(overPct.discountAmount, 200);

    const overAmt = mod.syncDiscountFromAmount(2, 100, 999);
    assert.equal(overAmt.discountAmount, 200);
    assert.equal(overAmt.discountPercent, 100);

    const nanPct = mod.syncDiscountFromPercent(2, 100, Number.NaN);
    assert.equal(nanPct.discountPercent, 0);
    assert.equal(nanPct.discountAmount, 0);
    assert.equal(Number.isNaN(nanPct.discountAmount), false);
  } finally {
    cleanup();
  }
});

test('Settlement transitions handle Paid, Partial, Overpayment Change, and Unpaid', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    const checked = mod.computeSettlementState(454800, 0, true);
    assert.equal(checked.enteredAmount, 454800);
    assert.equal(checked.balanceDue, 0);
    assert.equal(checked.changeToReturn, 0);
    assert.equal(checked.status, 'PAID');

    const partial = mod.computeSettlementState(454800, '100000', false);
    assert.equal(partial.balanceDue, 354800);
    assert.equal(partial.changeToReturn, 0);
    assert.equal(partial.status, 'PARTIAL');

    const overpaid = mod.computeSettlementState(1450, '2000', false);
    assert.equal(overpaid.balanceDue, 0);
    assert.equal(overpaid.changeToReturn, 550);
    assert.equal(overpaid.ledgerSettledAmount, 1450);
    assert.equal(overpaid.status, 'PAID');

    const unpaid = mod.computeSettlementState(454800, '', false);
    assert.equal(unpaid.balanceDue, 454800);
    assert.equal(unpaid.changeToReturn, 0);
    assert.equal(unpaid.status, 'UNPAID');
  } finally {
    cleanup();
  }
});

test('Due date computation, GSTIN validation, trailing blank row & safe calculator', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    assert.equal(mod.computeDueDateFromTerms('2027-01-02', 'Due On Receipt'), '2027-01-02');
    assert.equal(mod.computeDueDateFromTerms('2027-01-02', 'Net 15'), '2027-01-17');
    assert.equal(mod.computeDueDateFromTerms('2027-01-02', 'Net 30'), '2027-02-01');
    assert.equal(mod.isValidGstin('27ABCDE1234F1Z5'), true);
    assert.equal(mod.isValidGstin('INVALID'), false);
    assert.equal(mod.isValidGstin(''), true);

    const lines = mod.ensureTrailingBlankRow(
      [
        { item_name: 'Item A', item_id: 1 },
        { item_name: '', item_id: null },
        { item_name: '', item_id: null },
      ],
      () => ({ item_name: '', item_id: null })
    );
    assert.equal(lines.length, 2);
    assert.equal(lines[1].item_name, '');

    assert.equal(mod.evaluateQuickCalculatorExpression('1500 * 1.18'), '1770');
    assert.equal(mod.evaluateQuickCalculatorExpression('(100 + 50) / 3'), '50');
    assert.equal(mod.evaluateQuickCalculatorExpression('alert(1)'), null);
  } finally {
    cleanup();
  }
});

test('Static UI contract assertions on redesigned Sale, Purchase, Primitives & ItemSearchDropdown', () => {
  const read = (rel) => fs.readFileSync(path.join(APP_ROOT, rel), 'utf8');

  const saleSrc = read('src/features/sales/SaleInvoiceFormView.tsx');
  const purchaseSrc = read('src/features/purchases/PurchaseFormView.tsx');
  const primitivesSrc = read('src/features/billing/BillingWorkspacePrimitives.tsx');
  const itemDropSrc = read('src/components/common/ItemSearchDropdown.tsx');

  // Zero SaaS marketing clutter & no Scan Barcode button
  for (const [name, src] of [
    ['SaleInvoiceFormView', saleSrc],
    ['PurchaseFormView', purchaseSrc],
    ['BillingWorkspacePrimitives', primitivesSrc],
  ]) {
    for (const forbidden of [
      'VyaparPro',
      'TaxFlow',
      "Today's Sales",
      'Auto-saved to cloud',
      'Scan Barcode',
    ]) {
      assert.equal(src.includes(forbidden), false, `${name} must not contain "${forbidden}"`);
    }
    assert.equal(src.includes('tabular-nums'), true, `${name} must enforce tabular-nums`);
  }

  // Default inclusive tax & Round Off ON by default on both forms
  assert.match(saleSrc, /priceIncludesTax:\s*true/);
  assert.match(purchaseSrc, /priceIncludesTax:\s*true/);
  assert.match(purchaseSrc, /autoRoundOff:\s*true/);

  // Exact split column headers (QTY | FREE, DISCOUNT % | AMOUNT, TAX % | AMOUNT) and zero per-row CGST/SGST columns
  for (const [name, src] of [
    ['SaleInvoiceFormView', saleSrc],
    ['PurchaseFormView', purchaseSrc],
  ]) {
    assert.equal(src.includes('>QTY<'), true, `${name} missing QTY sub-header`);
    assert.equal(src.includes('>FREE<'), true, `${name} missing FREE sub-header`);
    assert.equal(src.includes('DISCOUNT'), true, `${name} missing DISCOUNT header`);
    assert.equal(src.includes('TAX'), true, `${name} missing TAX header`);
    assert.equal(src.includes('>CGST<'), false, `${name} must not have per-row CGST column`);
    assert.equal(src.includes('>SGST<'), false, `${name} must not have per-row SGST column`);
    assert.equal(src.includes('overflow-visible'), true, `${name} must keep overflow-visible on item table`);
    assert.equal(src.includes('Type item name or scan barcode...'), true, `${name} missing trailing row placeholder`);
  }

  // Action button hex colors & double-submit lock
  assert.equal(primitivesSrc.includes('bg-[#2563EB]'), true, 'Save button must use #2563EB');
  assert.equal(primitivesSrc.includes('bg-[#16A34A]'), true, 'Save & Print button must use #16A34A');
  assert.equal(primitivesSrc.includes('disabled={isSubmitting}'), true, 'Save buttons must have double-submit guard');
  assert.equal(primitivesSrc.includes('Change to Return'), true, 'Missing Change to Return badge');
  assert.equal(primitivesSrc.includes('h-[60px]'), true, 'Sticky bottom bar must be 60px');

  // ItemSearchDropdown opaque soft-grey #E5E7EB spec
  assert.equal(itemDropSrc.includes('bg-[#E5E7EB]'), true);
  assert.equal(itemDropSrc.includes('border-l-[#2563EB]'), true);
  assert.equal(itemDropSrc.includes('Add Item'), true);
  assert.equal(itemDropSrc.includes('z-50'), true);
  assert.equal(itemDropSrc.includes('bg-white'), true);
  assert.equal(itemDropSrc.includes('w-[680px]'), true);
  assert.equal(itemDropSrc.includes('Item Name ('), false, 'Dropdown header must not show old count clutter');
});
