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

  // Quick-amount chips (Exact, +₹100, +₹500) must stay removed from BillingSummaryCard, Sale & Purchase
  for (const [label, src] of [
    ['BillingWorkspacePrimitives', primitivesSrc],
    ['SaleInvoiceFormView', saleSrc],
    ['PurchaseFormView', purchaseSrc],
  ]) {
    assert.equal(src.includes("label: 'Exact'"), false, `${label} must not render Exact quick-amount chip`);
    assert.equal(src.includes('displayMeta.symbol}100'), false, `${label} must not render +100 quick-amount chip`);
    assert.equal(src.includes('displayMeta.symbol}500'), false, `${label} must not render +500 quick-amount chip`);
    assert.equal(src.includes('+₹100'), false, `${label} must not render +₹100 quick-amount chip`);
    assert.equal(src.includes('+₹500'), false, `${label} must not render +₹500 quick-amount chip`);
  }
  assert.equal(primitivesSrc.includes('Balance Due'), true, 'Balance Due banner must remain');
  assert.equal(primitivesSrc.includes('settlementLabel'), true, 'Received/Paid settlement row must remain');

  // ItemSearchDropdown opaque soft-grey #E5E7EB spec + dynamic rightBoundaryRef portal width
  assert.equal(itemDropSrc.includes('bg-[#E5E7EB]'), true);
  assert.equal(itemDropSrc.includes('border-l-[#2563EB]'), true);
  assert.equal(itemDropSrc.includes('Add Item'), true);
  assert.equal(itemDropSrc.includes('createPortal('), true);
  assert.equal(itemDropSrc.includes('z-[9999]'), true);
  assert.equal(itemDropSrc.includes('computeFixedDropdownCoords'), true);
  assert.equal(itemDropSrc.includes('rightBoundaryRef'), true);
  assert.equal(itemDropSrc.includes('w-[680px]'), false, 'Dropdown must not be capped at 680px');
  assert.equal(itemDropSrc.includes('bg-white'), true);
  assert.equal(itemDropSrc.includes('Item Name ('), false, 'Dropdown header must not show old count clutter');

  // Fixes 1-6 + Visual Polish contracts across Sale, Purchase, PartySearchSelect, Primitives & Print templates
  const partyDropSrc = read('src/components/common/PartySearchSelect.tsx');
  const printIndexSrc = read('src/services/print-templates/index.ts');
  const printSharedSrc = read('src/services/print-templates/regular/shared.ts');
  const printStatSrc = read('src/services/print-templates/regular/statutory.ts');

  assert.equal(partyDropSrc.includes('createPortal('), true);
  assert.equal(partyDropSrc.includes('z-[9999]'), true);
  assert.equal(partyDropSrc.includes('computeFixedDropdownCoords'), true);
  assert.equal(primitivesSrc.includes('createPortal('), true);
  assert.equal(primitivesSrc.includes('Unsaved'), true);
  assert.equal(primitivesSrc.includes('settlementInputRef'), true);
  assert.equal(primitivesSrc.includes('overflow-y-hidden'), true);
  assert.equal(primitivesSrc.includes('[&::-webkit-scrollbar]:hidden'), true);
  assert.equal(primitivesSrc.includes('h-[88px]'), true);
  assert.equal(primitivesSrc.includes('border-dashed'), true);
  assert.equal(primitivesSrc.includes('Notes / Remarks'), true);
  assert.equal(primitivesSrc.includes('max-h-[360px]'), true);
  assert.equal(primitivesSrc.includes('Math.max(540'), true);
  assert.equal(primitivesSrc.includes('h-full bg-white'), true);
  assert.equal(primitivesSrc.includes('flex flex-col'), true);

  assert.equal(partyDropSrc.includes('billing-bare-input'), true);
  assert.equal(partyDropSrc.includes('focus-visible:outline-none'), true);
  assert.equal(partyDropSrc.includes('max-h-[360px]'), true);
  assert.equal(partyDropSrc.includes('Math.max(540'), true);
  assert.equal(itemDropSrc.includes('allowFlipUp'), true);
  assert.equal(itemDropSrc.includes('findScrollableAncestor'), true);
  assert.equal(read('src/index.css').includes('.billing-bare-input'), true);

  assert.equal(saleSrc.includes('sale_invoice_attachments_'), true);
  assert.equal(saleSrc.includes('checkDuplicateSalesInvoiceNumber'), true);
  assert.equal(saleSrc.includes('inferSavedAutoRoundOff'), true);
  assert.equal(saleSrc.includes('gstinInputRef'), true);
  assert.equal(saleSrc.includes('voucherNumberInputRef'), true);
  assert.equal(saleSrc.includes('settlementInputRef'), true);
  assert.equal(saleSrc.includes('pendingCloseTabId'), true);
  assert.equal(saleSrc.includes('overflow-x-auto'), true);
  assert.equal(saleSrc.includes('priceColHeaderRef'), true);
  assert.equal(saleSrc.includes('rightBoundaryRef={priceColHeaderRef}'), true);
  assert.equal(saleSrc.includes('allowFlipUp={false}'), true);
  assert.equal(saleSrc.includes('paddingBottom: activeItemDropdownIdx !== null'), true);
  assert.equal(saleSrc.includes('handleClearAllLines'), true);
  assert.equal(saleSrc.includes('Clear All'), true);
  assert.equal(saleSrc.includes('billing-bare-input'), true);
  assert.equal(saleSrc.includes('disabled={isBlank && activeDraft.lineItems.length <= 1}'), false);
  assert.equal(saleSrc.includes('items-stretch'), true);
  assert.equal(saleSrc.includes('useDiscountAxisSplit'), true);
  assert.equal(saleSrc.includes('tableCardRef'), true);
  assert.equal(saleSrc.includes('grid-cols-[minmax(0,60.5%)_minmax(0,1fr)]'), true);
  assert.equal(saleSrc.includes('ml-[40px]'), true);
  assert.equal(saleSrc.includes('opacity-0 pointer-events-none'), true);
  assert.equal(saleSrc.includes("e.key === 'F2'"), true);
  assert.equal(saleSrc.includes("e.key === 'F4'"), true);
  assert.equal(saleSrc.includes("e.key === 'F8'"), true);
  // Ensure handleAddLine does NOT auto-open/focus the newly added row dropdown
  const saleAddMatch = saleSrc.match(/const handleAddLine = \(\) => \{[\s\S]*?\n  \};/);
  assert.equal(Boolean(saleAddMatch && !saleAddMatch[0].includes('setActiveItemDropdownIdx') && !saleAddMatch[0].includes('.focus()')), true);

  assert.equal(purchaseSrc.includes('purchase_bill_attachments_'), true);
  assert.equal(purchaseSrc.includes('checkDuplicatePurchaseBillNumber'), true);
  assert.equal(purchaseSrc.includes('inferSavedAutoRoundOff'), true);
  assert.equal(purchaseSrc.includes('gstinInputRef'), true);
  assert.equal(purchaseSrc.includes('billNumberInputRef'), true);
  assert.equal(purchaseSrc.includes('settlementInputRef'), true);
  assert.equal(purchaseSrc.includes('pendingCloseTabId'), true);
  assert.equal(purchaseSrc.includes('overflow-x-auto'), true);
  assert.equal(purchaseSrc.includes('priceColHeaderRef'), true);
  assert.equal(purchaseSrc.includes('rightBoundaryRef={priceColHeaderRef}'), true);
  assert.equal(purchaseSrc.includes('allowFlipUp={false}'), true);
  assert.equal(purchaseSrc.includes('paddingBottom: activeItemDropdownIdx !== null'), true);
  assert.equal(purchaseSrc.includes('handleClearAllLines'), true);
  assert.equal(purchaseSrc.includes('Clear All'), true);
  assert.equal(purchaseSrc.includes('billing-bare-input'), true);
  assert.equal(purchaseSrc.includes('disabled={isBlank && activeDraft.lineItems.length <= 1}'), false);
  assert.equal(purchaseSrc.includes('items-stretch'), true);
  assert.equal(purchaseSrc.includes('useDiscountAxisSplit'), true);
  assert.equal(purchaseSrc.includes('tableCardRef'), true);
  assert.equal(purchaseSrc.includes('grid-cols-[minmax(0,60.5%)_minmax(0,1fr)]'), true);
  assert.equal(purchaseSrc.includes('ml-[40px]'), true);
  assert.equal(purchaseSrc.includes('opacity-0 pointer-events-none'), true);
  const purchaseAddMatch = purchaseSrc.match(/const handleAddLine = \(\) => \{[\s\S]*?\n  \};/);
  assert.equal(Boolean(purchaseAddMatch && !purchaseAddMatch[0].includes('setActiveItemDropdownIdx') && !purchaseAddMatch[0].includes('.focus()')), true);

  // Add Purchase focus flow: Supplier -> Bill No -> Date -> Item (Sale Customer -> Item unchanged!)
  const calPickerSrc = read('src/components/common/CalendarDatePicker.tsx');
  assert.equal(calPickerSrc.includes('focusRef?:'), true);
  assert.equal(calPickerSrc.includes('onEnterAdvance?:'), true);

  const purSelectMatch = purchaseSrc.match(/const handleSelectParty = \([\s\S]*?\n  \};/);
  assert.equal(
    Boolean(
      purSelectMatch &&
        purSelectMatch[0].includes('billNumberInputRef.current') &&
        !purSelectMatch[0].includes('itemInputRefs.current')
    ),
    true,
    'Purchase handleSelectParty must focus Bill No (not Item)'
  );
  assert.equal(purchaseSrc.includes('billDateRef.current?.focus()'), true);
  assert.equal(purchaseSrc.includes('focusRef={billDateRef}'), true);
  assert.equal(purchaseSrc.includes('onEnterAdvance={() => {'), true);

  const saleSelectMatch = saleSrc.match(/const handleSelectParty = \(party: Party \| null\) => \{[\s\S]*?\n  \};/);
  assert.equal(
    Boolean(saleSelectMatch && saleSelectMatch[0].includes('itemInputRefs.current[0]?.focus()')),
    true,
    'Sale handleSelectParty must still jump directly to Item'
  );
  assert.equal(purchaseSrc.includes("e.key === 'F2'"), true);
  assert.equal(purchaseSrc.includes("e.key === 'F4'"), true);
  assert.equal(purchaseSrc.includes("e.key === 'F8'"), true);

  assert.equal(printIndexSrc.includes('freeQty:'), true);
  assert.equal(printSharedSrc.includes('Free'), true);
  assert.equal(printStatSrc.includes('Free'), true);
});

test('Portal dropdown upward-flip math, edit-mode roundOff inference & attachment validation', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    // 1280x720 laptop: top row opens downward
    const row1 = mod.computeFixedDropdownCoords(
      { top: 240, bottom: 280, left: 80 },
      { width: 1280, height: 720 },
      { desiredWidth: 680, maxHeight: 348, footerClearance: 68 }
    );
    assert.equal(row1.openUpward, false);
    assert.equal(row1.top, 284);
    assert.equal(row1.left, 80);

    // Trailing row near 60px sticky footer auto-flips upward
    const row15 = mod.computeFixedDropdownCoords(
      { top: 610, bottom: 648, left: 1000 },
      { width: 1280, height: 720 },
      { desiredWidth: 680, maxHeight: 348, footerClearance: 68 }
    );
    assert.equal(row15.openUpward, true);
    assert.ok(row15.bottom >= 72);
    assert.ok(row15.left + row15.width <= 1280 - 8);

    // Saved Round Off inference preserves exact saved state (never forces ON)
    assert.equal(mod.inferSavedAutoRoundOff(0, 100.4), false);
    assert.equal(mod.inferSavedAutoRoundOff(0, 100), false);
    assert.equal(mod.inferSavedAutoRoundOff(0.4, 101), true);
    assert.equal(mod.inferSavedAutoRoundOff(-0.2, 100), true);

    // Attachment validation (<=10 MB & allowed file types)
    assert.equal(mod.validateAttachmentFile({ name: 'PO_Scan.pdf', type: 'application/pdf', size: 420000 }).ok, true);
    assert.equal(mod.validateAttachmentFile({ name: 'Challan.jpg', type: 'image/jpeg', size: 1200000 }).ok, true);
    assert.equal(mod.validateAttachmentFile({ name: 'huge.pdf', type: 'application/pdf', size: 11 * 1024 * 1024 }).ok, false);
    assert.equal(mod.validateAttachmentFile({ name: 'bad.exe', type: 'application/octet-stream', size: 1024 }).ok, false);
  } finally {
    cleanup();
  }
});

test('Real SQLite Free Qty stock round-trip (Sale 20 -> 13 -> 15 -> 20, Purchase 20 -> 33 -> 20) & duplicate Sale inv check', async () => {
  const { openDatabase, closeActiveDatabase } = require('../dist-electron/electron/db/connection');
  const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
  const { SalesRepository } = require('../dist-electron/electron/db/repositories/sales.repo');
  const { PurchaseRepository } = require('../dist-electron/electron/db/repositories/purchase.repo');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-free-qty-rt-'));
  try {
    const dbPath = path.join(dir, 'freeqty.sqlite');
    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.prepare(`
      INSERT OR REPLACE INTO kb_firms (firm_id, firm_name, firm_state)
      VALUES (1, 'TEST SHOP', '29-Karnataka')
    `).run();

    const partyId = Number(
      conn.prepare(`INSERT INTO kb_names (full_name, phone_number, name_type, name_is_active, amount) VALUES ('Real Customer', '9800000001', 1, 1, 0)`).run().lastInsertRowid
    );
    const supplierId = Number(
      conn.prepare(`INSERT INTO kb_names (full_name, phone_number, name_type, name_is_active, amount) VALUES ('Real Supplier', '9800000002', 2, 1, 0)`).run().lastInsertRowid
    );
    const itemId = Number(
      conn.prepare(`
        INSERT INTO kb_items (item_name, item_type, item_code, item_hsn_sac_code, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity, item_mrp, item_is_active)
        VALUES ('Widget Incl 18', 1, 'WDG-18', '8471', 100, 60, 20, 120, 1)
      `).run().lastInsertRowid
    );
    conn.prepare(`
      INSERT OR IGNORE INTO stores (store_id, store_code, store_name, is_default, is_active)
      VALUES (1, 'MAIN', 'Main Warehouse / Store', 1, 1)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO store_stock (store_id, item_id, quantity)
      VALUES (1, ?, 20)
    `).run(itemId);

    const readStock = () => Number(conn.prepare('SELECT item_stock_quantity FROM kb_items WHERE item_id = ?').get(itemId).item_stock_quantity);
    assert.equal(readStock(), 20);

    const salesRepo = new SalesRepository(conn);
    const purchaseRepo = new PurchaseRepository(conn);

    // 1) Create Sale: qty = 5, freeQty = 2 @ ₹100 Incl. 18% GST -> stock 20 -> 13, total = ₹500.00
    const sale = salesRepo.createSalesTransaction({
      txn_type: 1,
      txn_sub_type: 1,
      txn_ref_number_char: 'INV-FQ-001',
      txn_name_id: partyId,
      customer_name: 'Real Customer',
      txn_date: '2027-01-02',
      txn_place_of_supply: '29-Karnataka',
      txn_payment_type_id: 1,
      amount_received: 500,
      auto_round_off: true,
      store_id: 1,
      line_items: [
        {
          item_id: itemId,
          item_name: 'Widget Incl 18',
          quantity: 5,
          lineitem_free_quantity: 2,
          priceperunit: 100,
          discount_percent: 0,
          discount_amount: 0,
          tax_rate: 18,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
      ],
    });
    const afterSaleCreate = readStock();
    assert.equal(sale.line_items[0].lineitem_free_quantity, 2);
    assert.equal(sale.txn_total_amount, 500);
    assert.equal(Number((sale.line_items[0].lineitem_taxable_amount + sale.line_items[0].lineitem_tax_amount).toFixed(2)), 500);
    assert.equal(afterSaleCreate, 13);

    // Duplicate active Sale invoice check
    assert.equal(salesRepo.checkDuplicateInvoiceNumber('INV-FQ-001', 1).isDuplicate, true);
    assert.equal(salesRepo.checkDuplicateInvoiceNumber('INV-FQ-001', 1, sale.txn_id).isDuplicate, false);

    // 2) Update Sale: qty = 4, freeQty = 1 -> reverses 7, deducts 5 -> stock 15
    salesRepo.updateSalesTransaction(sale.txn_id, {
      txn_type: 1,
      txn_sub_type: 1,
      txn_ref_number_char: 'INV-FQ-001',
      txn_name_id: partyId,
      customer_name: 'Real Customer',
      txn_date: '2027-01-02',
      txn_place_of_supply: '29-Karnataka',
      txn_payment_type_id: 1,
      amount_received: 400,
      auto_round_off: true,
      store_id: 1,
      line_items: [
        {
          item_id: itemId,
          item_name: 'Widget Incl 18',
          quantity: 4,
          lineitem_free_quantity: 1,
          priceperunit: 100,
          discount_percent: 0,
          discount_amount: 0,
          tax_rate: 18,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
      ],
    });
    const afterSaleUpdate = readStock();
    assert.equal(afterSaleUpdate, 15);

    // 3) Cancel Sale -> restores all 5 -> stock back to 20, duplicate check now false
    assert.equal(salesRepo.cancelSalesTransaction(sale.txn_id), true);
    const afterSaleCancel = readStock();
    assert.equal(afterSaleCancel, 20);
    assert.equal(salesRepo.checkDuplicateInvoiceNumber('INV-FQ-001', 1).isDuplicate, false);

    // 4) Create Purchase: qty = 10, freeQty = 3 -> stock 20 -> 33, total = ₹600.00
    const purchase = purchaseRepo.createPurchaseTransaction({
      txn_type: 2,
      txn_name_id: supplierId,
      supplier_name: 'Real Supplier',
      supplier_invoice_number: 'SB-FQ-001',
      txn_date: '2027-01-02',
      txn_place_of_supply: '29-Karnataka',
      txn_payment_type_id: 1,
      amount_paid: 600,
      auto_round_off: true,
      store_id: 1,
      line_items: [
        {
          item_id: itemId,
          item_name: 'Widget Incl 18',
          quantity: 10,
          lineitem_free_quantity: 3,
          priceperunit: 60,
          discount_percent: 0,
          discount_amount: 0,
          tax_rate: 18,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
      ],
    });
    const afterPurCreate = readStock();
    assert.equal(purchase.line_items[0].lineitem_free_quantity, 3);
    assert.equal(purchase.txn_total_amount, 600);
    assert.equal(afterPurCreate, 33);

    // 5) Cancel Purchase -> restores all 13 -> stock back to 20
    assert.equal(purchaseRepo.cancelPurchaseTransaction(purchase.txn_id), true);
    const afterPurCancel = readStock();
    assert.equal(afterPurCancel, 20);

    console.log(
      `[SQLiteFreeQty] Sale: 20 -> ${afterSaleCreate} -> ${afterSaleUpdate} (edit) -> ${afterSaleCancel} (cancel), total=₹${sale.txn_total_amount.toFixed(2)} | Purchase: 20 -> ${afterPurCreate} -> ${afterPurCancel} (cancel)`
    );
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('computeSplitLeftCardWidthPx locks Row 1 & Row 3 to exact Price/Unit | DISCOUNT boundary', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    // 1440px viewport with 16px side padding -> containerWidth = 1408, axisOffset = 860, gap = 12 -> 848
    assert.equal(mod.computeSplitLeftCardWidthPx(16, 1408, 876, 12), 848);
    // Clamps cleanly within [52%, 66%] of containerWidth even with optional columns toggled
    assert.equal(mod.computeSplitLeftCardWidthPx(0, 1400, 400, 12), Math.round(1400 * 0.52));
    assert.equal(mod.computeSplitLeftCardWidthPx(0, 1400, 1200, 12), Math.round(1400 * 0.66));
    // Returns null below lg breakpoint (< 1024px)
    assert.equal(mod.computeSplitLeftCardWidthPx(16, 992, 620, 12), null);

    // allowFlipUp: false ALWAYS opens BELOW trigger even near bottom of viewport
    const forcedDown = mod.computeFixedDropdownCoords(
      { top: 580, bottom: 620, left: 60 },
      { width: 1280, height: 720 },
      { desiredWidth: 700, maxHeight: 316, footerClearance: 68, allowFlipUp: false }
    );
    assert.equal(forcedDown.openUpward, false);
    assert.equal(forcedDown.top, 624);
    assert.equal(forcedDown.bottom, undefined);
  } finally {
    cleanup();
  }
});

test('shouldIgnoreEnterBleed prevents stray Enter skip while allowing fast typing', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    assert.equal(mod.shouldIgnoreEnterBleed(0, 100, 80), false);
    assert.equal(mod.shouldIgnoreEnterBleed(1000, 1015, 80), true);
    assert.equal(mod.shouldIgnoreEnterBleed(1000, 1080, 80), true);
    assert.equal(mod.shouldIgnoreEnterBleed(1000, 1081, 80), false);
    assert.equal(mod.shouldIgnoreEnterBleed(1000, 999, 80), false);
  } finally {
    cleanup();
  }
});

test('removeLineAndShiftDrivers keeps discountDrivers & activeItemDropdownIdx aligned on every delete', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    const blank = () => ({ item_name: '', item_id: null, qty: 1 });
    const rows = [
      { item_name: 'A', item_id: 1, qty: 2 },
      { item_name: 'B', item_id: 2, qty: 3 },
      { item_name: 'C', item_id: 3, qty: 4 },
      blank(),
    ];
    const drivers = ['amount', 'percent', 'amount', 'percent'];

    // Delete row 0 while row 2 is open -> dropdown shifts 2 -> 1, drivers stay aligned with B & C
    const delAbove = mod.removeLineAndShiftDrivers(rows, drivers, 0, 2, blank);
    assert.deepEqual(
      delAbove.lineItems.map((r) => r.item_name),
      ['B', 'C', '']
    );
    assert.deepEqual(delAbove.discountDrivers, ['percent', 'amount', 'percent']);
    assert.equal(delAbove.nextActiveDropdownIdx, 1);

    // Delete the open row itself -> closes dropdown cleanly
    const delOpen = mod.removeLineAndShiftDrivers(rows, drivers, 1, 1, blank);
    assert.equal(delOpen.nextActiveDropdownIdx, null);
    assert.deepEqual(delOpen.discountDrivers, ['amount', 'amount', 'percent']);

    // Delete row below open row -> open row index stays untouched
    const delBelow = mod.removeLineAndShiftDrivers(rows, drivers, 2, 0, blank);
    assert.equal(delBelow.nextActiveDropdownIdx, 0);
    assert.deepEqual(
      delBelow.lineItems.map((r) => r.item_name),
      ['A', 'B', '']
    );

    // Delete the last remaining filled row -> leaves 1 clean blank trailing row
    const delLast = mod.removeLineAndShiftDrivers(
      [{ item_name: 'Solo', item_id: 9, qty: 1 }, blank()],
      ['amount', 'percent'],
      0,
      0,
      blank
    );
    assert.equal(delLast.lineItems.length, 1);
    assert.equal(delLast.lineItems[0].item_name, '');
    assert.deepEqual(delLast.discountDrivers, ['percent']);
    assert.equal(delLast.nextActiveDropdownIdx, null);
  } finally {
    cleanup();
  }
});

test('restoreUndoForTab isolates Undo strictly to originating tab & clamps short-viewport dropdowns', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    const blank = () => ({ item_name: '', item_id: null });
    const currentLines = [{ item_name: 'TabB Item', item_id: 22 }, blank()];
    const currentDrivers = ['percent', 'percent'];

    // Cross-tab restore MUST be rejected (returns null)
    const crossTab = mod.restoreUndoForTab(
      'tab-1',
      'tab-2',
      currentLines,
      currentDrivers,
      { lines: [{ item_name: 'TabA Item', item_id: 11 }], drivers: ['amount'], index: 0 },
      blank
    );
    assert.equal(crossTab, null);

    // Same-tab restore inserts before trailing blank row and preserves exact discountDrivers
    const sameTab = mod.restoreUndoForTab(
      'tab-1',
      'tab-1',
      [{ item_name: 'Existing', item_id: 5 }, blank()],
      ['percent', 'percent'],
      { lines: [{ item_name: 'Restored', item_id: 7 }], drivers: ['amount'], index: 1 },
      blank
    );
    assert.ok(sameTab);
    assert.deepEqual(
      sameTab.lineItems.map((r) => r.item_name),
      ['Existing', 'Restored', '']
    );
    assert.deepEqual(sameTab.discountDrivers, ['percent', 'amount', 'percent']);

    // Short 620px laptop window clamp checks for BillingPartyDropdown (maxHeight: 436) & ItemSearchDropdown (316)
    const partyShort = mod.computeFixedDropdownCoords(
      { top: 155, bottom: 189, left: 40 },
      { width: 1280, height: 620 },
      { desiredWidth: 540, maxHeight: 436, footerClearance: 68 }
    );
    assert.equal(partyShort.openUpward, false);
    assert.ok(partyShort.top + partyShort.maxHeight <= 620 - 68);

    const partyTight = mod.computeFixedDropdownCoords(
      { top: 20, bottom: 480, left: 40 },
      { width: 1280, height: 620 },
      { desiredWidth: 540, maxHeight: 436, footerClearance: 68 }
    );
    assert.equal(partyTight.maxHeight, 120);

    const itemShort = mod.computeFixedDropdownCoords(
      { top: 450, bottom: 490, left: 60 },
      { width: 1280, height: 620 },
      { desiredWidth: 700, maxHeight: 316, footerClearance: 68, allowFlipUp: false }
    );
    assert.equal(itemShort.openUpward, false);
    assert.equal(itemShort.top, 494);
  } finally {
    cleanup();
  }
});

test('Hardening contracts: Purchase focus timer cleanup, CalendarDatePicker Enter/Escape, double-rAF scroll, 420px padding & bare inputs', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const saleSrc = read('src/features/sales/SaleInvoiceFormView.tsx');
  const purchaseSrc = read('src/features/purchases/PurchaseFormView.tsx');
  const calPickerSrc = read('src/components/common/CalendarDatePicker.tsx');
  const itemDropSrc = read('src/components/common/ItemSearchDropdown.tsx');
  const primSrc = read('src/features/billing/BillingWorkspacePrimitives.tsx');

  // Check 1: Purchase cancels pending focus timer on repeat/unmount, uses Enter-bleed guard & modal-safe defer
  assert.equal(purchaseSrc.includes('cancelPendingBillNoFocus'), true);
  assert.equal(purchaseSrc.includes('pendingBillNoTimerRef'), true);
  assert.equal(purchaseSrc.includes('shouldIgnoreEnterBleed(lastSupplierEnterTsRef.current'), true);
  assert.equal(purchaseSrc.includes('triggeredByEnter: true'), true);
  assert.equal(purchaseSrc.includes('deferForModal: true'), true);
  assert.equal(purchaseSrc.includes('focus({ preventScroll: true })'), true);

  // Check 2: CalendarDatePicker captures Escape with stopPropagation & blocks day/footer Enter bubble
  assert.equal(calPickerSrc.includes("{ capture: true }"), true);
  assert.equal(calPickerSrc.includes('e.stopPropagation();'), true);
  assert.equal(calPickerSrc.includes('if (!isDisabled) handleSelectDay(cell);'), true);

  // Check 3: BillingPartyDropdown contains no nested <input>; host views carry .billing-bare-input; attachments wrap cleanly
  const partyDropdownBlock = primSrc.match(
    /export const BillingPartyDropdown[\s\S]*?\/\*\s*=+/
  );
  assert.ok(partyDropdownBlock && !partyDropdownBlock[0].includes('<input'));
  assert.equal(saleSrc.includes('billing-bare-input'), true);
  assert.equal(purchaseSrc.includes('billing-bare-input'), true);
  assert.equal(primSrc.includes('flex flex-wrap gap-2'), true);

  // Check 4: 420px open paddingBottom budget + double rAF auto-scroll commit
  assert.equal(saleSrc.includes("activeItemDropdownIdx !== null ? '420px' : '96px'"), true);
  assert.equal(purchaseSrc.includes("activeItemDropdownIdx !== null ? '420px' : '96px'"), true);
  assert.equal(itemDropSrc.includes('const raf1 = window.requestAnimationFrame(() => {'), true);
  assert.equal(itemDropSrc.includes('raf2 = window.requestAnimationFrame(() => {'), true);

  // Check 5: Tab-scoped Undo + removeLineAndShiftDrivers + restoreUndoForTab on both forms
  for (const src of [saleSrc, purchaseSrc]) {
    assert.equal(src.includes('tabId: originTabId'), true);
    assert.equal(src.includes('removeLineAndShiftDrivers('), true);
    assert.equal(src.includes('restoreUndoForTab('), true);
    assert.equal(src.includes('clearUndoToast()'), true);
  }
});

test('Verification pass: CalendarDatePicker Enter activates buttons, Add Party uses pointerdown/Tab cancel, portal flex clamp & Clear All hygiene', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const calPickerSrc = read('src/components/common/CalendarDatePicker.tsx');
  const primSrc = read('src/features/billing/BillingWorkspacePrimitives.tsx');
  const partySelectSrc = read('src/components/common/PartySearchSelect.tsx');
  const itemDropSrc = read('src/components/common/ItemSearchDropdown.tsx');
  const saleSrc = read('src/features/sales/SaleInvoiceFormView.tsx');
  const purchaseSrc = read('src/features/purchases/PurchaseFormView.tsx');

  // 1. Every open-popover Enter handler in CalendarDatePicker either invokes its action explicitly
  // alongside e.preventDefault() OR omits e.preventDefault() while stopping propagation.
  const openPopover = calPickerSrc.slice(calPickerSrc.indexOf('createPortal('));
  assert.equal(openPopover.includes('if (!isDisabled) handleSelectDay(cell);'), true);
  assert.equal(openPopover.includes('if (!isDateDisabled(todayYmd)) handleSelectToday();'), true);
  assert.equal(
    openPopover.includes("e.key === 'Enter' && !e.nativeEvent.isComposing) e.stopPropagation();"),
    true,
    'Header nav / month-grid buttons must stop Enter propagation without preventDefault()'
  );
  // Count preventDefault inside openPopover Enter handlers: must equal explicit actions (day, Today, Clear, Close = 4)
  const enterPreventCount = (openPopover.match(/if \(e\.key === 'Enter'[\s\S]*?e\.preventDefault\(\)/g) || []).length;
  assert.equal(enterPreventCount, 4);

  // 2. Purchase deferForModal cancels on user pointerdown/Tab (NOT synthetic focusin) + reveals scrolled-above rows
  assert.equal(purchaseSrc.includes("document.addEventListener('pointerdown', onUserPointerDown, true);"), true);
  assert.equal(purchaseSrc.includes("document.addEventListener('keydown', onUserTabKeyDown, true);"), true);
  assert.equal(purchaseSrc.includes("document.addEventListener('focusin'"), false);
  assert.equal(purchaseSrc.includes('if (rect.top < 110)'), true);

  // 3. Portal flex containment across all 3 dropdowns so clamped maxHeight never hides footers
  for (const [label, src] of [
    ['BillingPartyDropdown', primSrc.slice(primSrc.indexOf('export const BillingPartyDropdown'), primSrc.indexOf('4. Payments & Attachments Card'))],
    ['PartySearchSelect', partySelectSrc],
    ['ItemSearchDropdown', itemDropSrc],
  ]) {
    assert.equal(src.includes('overflow-hidden flex flex-col'), true, `${label} outer portal must use overflow-hidden flex flex-col`);
    assert.equal(src.includes('shrink-0 h-[42px]'), true, `${label} header must be shrink-0`);
    assert.equal(src.includes('shrink-0 h-[34px]'), true, `${label} footer must be shrink-0`);
    assert.equal(src.includes('flex-1 min-h-0'), true, `${label} scroll list must use flex-1 min-h-0`);
    assert.equal(src.includes('overflow-y-auto'), true, `${label} scroll list must use overflow-y-auto`);
  }

  // 4. handleClearAllLines resets activeItemDropdownIdx(null) & discountDrivers in both forms
  for (const [label, src] of [
    ['Sale', saleSrc],
    ['Purchase', purchaseSrc],
  ]) {
    const clearBlock = src.match(/const handleClearAllLines = \(\) => \{[\s\S]*?\n  \};/);
    assert.ok(clearBlock, `${label} missing handleClearAllLines`);
    assert.equal(clearBlock[0].includes('setActiveItemDropdownIdx(null);'), true, `${label} Clear All must close dropdown`);
    assert.equal(clearBlock[0].includes("discountDrivers: ['percent'],"), true, `${label} Clear All must reset discountDrivers`);
  }
});

test('MRP math helpers: % off MRP, Price > MRP warning, discount-on-MRP, decimal drafts & unit scaling', () => {
  const { mod, cleanup } = loadTranspiledMathModule();
  try {
    // computeMrpDiffPercent
    const disc10 = mod.computeMrpDiffPercent(15, 13.5);
    assert.deepEqual(disc10, { diffPercent: 10, diffAmount: 1.5, priceExceedsMrp: false });

    const zeroMrp = mod.computeMrpDiffPercent(0, 10);
    assert.deepEqual(zeroMrp, { diffPercent: null, diffAmount: 0, priceExceedsMrp: false });

    const exceeds = mod.computeMrpDiffPercent(15, 18);
    assert.equal(exceeds.priceExceedsMrp, true);
    assert.equal(exceeds.diffPercent, -20);
    assert.equal(exceeds.diffAmount, -3);

    // computePriceFromMrpDiscount (clamped 0..100%, negative MRP -> 0)
    assert.equal(mod.computePriceFromMrpDiscount(20, 10), 18);
    assert.equal(mod.computePriceFromMrpDiscount(20, 150), 0);
    assert.equal(mod.computePriceFromMrpDiscount(20, -10), 20);
    assert.equal(mod.computePriceFromMrpDiscount(-50, 10), 0);

    // parseDecimalDraft preserves mid-edit decimals and rejects invalid/negative input
    assert.deepEqual(mod.parseDecimalDraft('15.'), { display: '15.', numeric: 15, valid: true });
    assert.deepEqual(mod.parseDecimalDraft('15.50'), { display: '15.50', numeric: 15.5, valid: true });
    assert.deepEqual(mod.parseDecimalDraft('.'), { display: '0.', numeric: 0, valid: true });
    assert.deepEqual(mod.parseDecimalDraft(''), { display: '', numeric: 0, valid: true });
    assert.equal(mod.parseDecimalDraft('-5').valid, false);
    assert.equal(mod.parseDecimalDraft('12a').valid, false);

    // scalePriceAndMrpForUnit (PCS MRP ₹15 -> BOX of 12 => ₹180.00, no float noise)
    assert.deepEqual(mod.scalePriceAndMrpForUnit(15, 13.5, 1, 12), { mrp: 180, pricePerUnit: 162 });
    assert.deepEqual(mod.scalePriceAndMrpForUnit(180, 162, 12, 1), { mrp: 15, pricePerUnit: 13.5 });
  } finally {
    cleanup();
  }
});

test('Real SQLite multi-MRP Sale, Estimate->Sale conversion & Purchase MRP override leave catalog item_mrp untouched', async () => {
  const { openDatabase, closeActiveDatabase } = require('../dist-electron/electron/db/connection');
  const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
  const { SalesRepository } = require('../dist-electron/electron/db/repositories/sales.repo');
  const { PurchaseRepository } = require('../dist-electron/electron/db/repositories/purchase.repo');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-mrp-rt-'));
  try {
    const dbPath = path.join(dir, 'mrp.sqlite');
    const conn = await openDatabase(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.prepare(`
      INSERT OR REPLACE INTO kb_firms (firm_id, firm_name, firm_state)
      VALUES (1, 'TEST MRP SHOP', '29-Karnataka')
    `).run();

    const partyId = Number(
      conn.prepare(`INSERT INTO kb_names (full_name, phone_number, name_type, name_is_active, amount) VALUES ('MRP Customer', '9800000011', 1, 1, 0)`).run().lastInsertRowid
    );
    const supplierId = Number(
      conn.prepare(`INSERT INTO kb_names (full_name, phone_number, name_type, name_is_active, amount) VALUES ('MRP Supplier', '9800000012', 2, 1, 0)`).run().lastInsertRowid
    );
    const itemId = Number(
      conn.prepare(`
        INSERT INTO kb_items (item_name, item_type, item_code, item_hsn_sac_code, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity, item_mrp, item_is_active)
        VALUES ('Multi-MRP Biscuit', 1, 'MRP-01', '1905', 9, 6, 20, 10, 1)
      `).run().lastInsertRowid
    );
    conn.prepare(`
      INSERT OR IGNORE INTO stores (store_id, store_code, store_name, is_default, is_active)
      VALUES (1, 'MAIN', 'Main Warehouse / Store', 1, 1)
    `).run();
    conn.prepare(`
      INSERT OR REPLACE INTO store_stock (store_id, item_id, quantity)
      VALUES (1, ?, 20)
    `).run(itemId);

    const readStock = () => Number(conn.prepare('SELECT item_stock_quantity FROM kb_items WHERE item_id = ?').get(itemId).item_stock_quantity);
    const readCatalogMrp = () => Number(conn.prepare('SELECT item_mrp FROM kb_items WHERE item_id = ?').get(itemId).item_mrp);

    const salesRepo = new SalesRepository(conn);
    const purchaseRepo = new PurchaseRepository(conn);

    // 1) Sale Invoice with TWO lines of the same SKU at different MRPs (15 & 10)
    const sale = salesRepo.createSalesTransaction({
      txn_type: 1,
      txn_sub_type: 1,
      txn_ref_number_char: 'INV-MRP-001',
      txn_name_id: partyId,
      customer_name: 'MRP Customer',
      txn_date: '2027-01-02',
      txn_place_of_supply: '29-Karnataka',
      txn_payment_type_id: 1,
      amount_received: 36,
      auto_round_off: true,
      store_id: 1,
      line_items: [
        {
          item_id: itemId,
          item_name: 'Multi-MRP Biscuit',
          quantity: 2,
          priceperunit: 13.5,
          mrp: 15,
          tax_rate: 5,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
        {
          item_id: itemId,
          item_name: 'Multi-MRP Biscuit',
          quantity: 1,
          priceperunit: 9,
          mrp: 10,
          tax_rate: 5,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
      ],
    });
    const reloadedSale = salesRepo.getSalesTransactionById(sale.txn_id);
    assert.equal(reloadedSale.line_items.length, 2);
    assert.equal(reloadedSale.line_items[0].mrp, 15);
    assert.equal(reloadedSale.line_items[1].mrp, 10);
    assert.equal(readCatalogMrp(), 10, 'Sale must NOT mutate catalog item_mrp');
    const afterSaleStock = readStock();
    assert.equal(afterSaleStock, 17);

    // 2) Estimate -> Sale conversion preserves lineitem_mrp
    const estimate = salesRepo.createSalesTransaction({
      txn_type: 5,
      txn_sub_type: 1,
      txn_ref_number_char: 'EST-MRP-001',
      txn_name_id: partyId,
      customer_name: 'MRP Customer',
      txn_date: '2027-01-02',
      txn_place_of_supply: '29-Karnataka',
      txn_payment_type_id: 1,
      auto_round_off: true,
      store_id: 1,
      line_items: [
        {
          item_id: itemId,
          item_name: 'Multi-MRP Biscuit',
          quantity: 1,
          priceperunit: 18,
          mrp: 20,
          tax_rate: 5,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
      ],
    });
    const convertedSale = salesRepo.convertTransaction(estimate.txn_id, 1);
    assert.equal(convertedSale.line_items[0].mrp, 20, 'Estimate->Sale conversion must preserve lineitem_mrp');
    assert.equal(readCatalogMrp(), 10);

    // 3) Purchase Bill with overridden MRP = 25 (catalog stays 10)
    const purchase = purchaseRepo.createPurchaseTransaction({
      txn_type: 2,
      txn_name_id: supplierId,
      supplier_name: 'MRP Supplier',
      supplier_invoice_number: 'PB-MRP-001',
      txn_date: '2027-01-02',
      txn_place_of_supply: '29-Karnataka',
      txn_payment_type_id: 1,
      amount_paid: 20,
      auto_round_off: true,
      store_id: 1,
      line_items: [
        {
          item_id: itemId,
          item_name: 'Multi-MRP Biscuit',
          quantity: 1,
          priceperunit: 20,
          mrp: 25,
          tax_rate: 5,
          lineitem_tax_id: 1,
          lineitem_tax_type: 2,
          unit_name: 'PCS',
        },
      ],
    });
    const reloadedPurchase = purchaseRepo.getPurchaseTransactionById(purchase.txn_id);
    assert.equal(reloadedPurchase.line_items[0].mrp, 25);
    assert.equal(readCatalogMrp(), 10, 'Purchase must NOT mutate catalog item_mrp');

    console.log(
      `[SQLiteMultiMRP] Sale MRPs=[${reloadedSale.line_items.map((l) => l.mrp).join(', ')}] stock=20->${afterSaleStock} | Est->Sale MRP=${convertedSale.line_items[0].mrp} | Purchase MRP=${reloadedPurchase.line_items[0].mrp} | catalog item_mrp=${readCatalogMrp()}`
    );
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('2-Profile input focus border contracts (zero purple bleed, zero button changes, editable MRP)', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const css = read('src/index.css');

  // CSS tokens & scoped :focus-visible
  assert.equal(css.includes('--bgs-input-focus-color: #3B82F6;'), true);
  assert.equal(css.includes('--bgs-input-focus-width: 2px;'), true);
  assert.equal(css.includes('--bgs-input-focus-radius-square: 0px;'), true);
  assert.equal(css.includes('--bgs-input-focus-radius-curved: 7px;'), true);
  assert.equal(css.includes('.bgs-input-square'), true);
  assert.equal(css.includes('.bgs-input-curved'), true);
  assert.equal(/\n:focus-visible\s*\{/.test(css), false, 'Global bare :focus-visible must be scoped off inputs');

  // Editable MRP & both profiles in Sale and Purchase
  for (const rel of [
    'src/features/sales/SaleInvoiceFormView.tsx',
    'src/features/purchases/PurchaseFormView.tsx',
  ]) {
    const src = read(rel);
    assert.equal(src.includes('bgs-input-square'), true, `${rel} must use .bgs-input-square`);
    assert.equal(src.includes('bgs-input-curved'), true, `${rel} must use .bgs-input-curved`);
    assert.equal(src.includes('aria-label={`MRP row ${idx + 1}`}'), true, `${rel} must render editable MRP input`);
    assert.equal(src.includes('computeMrpDiffPercent('), true, `${rel} must compute % off MRP / Price > MRP`);
    assert.equal(src.includes('scalePriceAndMrpForUnit('), true, `${rel} must scale MRP/price on unit change`);
  }

  // Shared primitives & core screens adopt Profile 2 / Profile 1
  for (const rel of [
    'src/components/ui/input.tsx',
    'src/components/common/CalendarDatePicker.tsx',
    'src/components/common/ModernSelect.tsx',
    'src/components/common/PartySearchSelect.tsx',
    'src/features/sales/PaymentInView.tsx',
    'src/features/purchases/PaymentOutView.tsx',
    'src/features/parties/AddEditPartyModal.tsx',
    'src/features/items/AddEditItemModal.tsx',
    'src/features/banking/BankAccountsView.tsx',
    'src/features/expenses/ExpensesView.tsx',
    'src/features/accounting/AccountingVoucherModal.tsx',
    'src/features/manufacturing/ManufacturingView.tsx',
  ]) {
    assert.equal(read(rel).includes('bgs-input-curved'), true, `${rel} must adopt .bgs-input-curved`);
  }

  for (const rel of [
    'src/features/pos/POSBillingView.tsx',
    'src/features/utilities/UtilitiesOperationsWorkspace.tsx',
  ]) {
    assert.equal(read(rel).includes('bgs-input-square'), true, `${rel} must adopt .bgs-input-square`);
  }

  // Print renderer preserves explicit lineitem_mrp including 0
  const printRendererSrc = read('src/utils/invoice-print-renderer.tsx');
  assert.equal(printRendererSrc.includes('li.lineitem_mrp !== null && li.lineitem_mrp !== undefined'), true);

  // Action buttons in BillingStickyFooter are NOT styled with bgs-input-*
  const primSrc = read('src/features/billing/BillingWorkspacePrimitives.tsx');
  const footerStart = primSrc.indexOf('export const BillingStickyFooter');
  const footerBlock = primSrc.slice(footerStart);
  assert.equal(footerBlock.includes('bgs-input-'), false, 'Buttons in BillingStickyFooter must not use bgs-input-*');

  // Visual theme tokens & pills: #EBF1F9 item table header bar + #E6F6EC positive Balance/Margin wash
  assert.equal(css.includes('--bgs-item-thead-bg: #EBF1F9;'), true);
  assert.equal(css.includes('--bgs-item-thead-border: #D5E0EE;'), true);
  assert.equal(css.includes('--bgs-positive-pill-bg: #E6F6EC;'), true);
  assert.equal(css.includes('--bgs-positive-pill-text: #15803D;'), true);
  for (const rel of [
    'src/features/sales/SaleInvoiceFormView.tsx',
    'src/features/purchases/PurchaseFormView.tsx',
  ]) {
    const src = read(rel);
    assert.equal(src.includes('bg-[#EBF1F9]'), true, `${rel} must use #EBF1F9 item table header bar`);
    assert.equal(src.includes('border-[#D5E0EE]'), true, `${rel} must use #D5E0EE header hairline dividers`);
    assert.equal(src.includes('bg-[#E6F6EC]'), true, `${rel} must use #E6F6EC positive Balance/Margin pill wash`);
    assert.equal(src.includes('text-[#DC2626]'), true, `${rel} must keep negative Payable/Margin in red`);
  }
  assert.equal(read('src/features/sales/SaleInvoiceFormView.tsx').includes('bg-[#FEF2F2] dark:bg-rose-950/50 text-[#DC2626]'), true);
});
