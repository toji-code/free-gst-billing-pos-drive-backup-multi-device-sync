'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SQLiteConnection, closeActiveDatabaseAsync } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { SalesRepository } = require('../dist-electron/electron/db/repositories/sales.repo');
const { PurchaseRepository } = require('../dist-electron/electron/db/repositories/purchase.repo');
const { PaymentRepository } = require('../dist-electron/electron/db/repositories/payment.repo');
const { BankingRepository } = require('../dist-electron/electron/db/repositories/banking.repo');
const { PartyRepository } = require('../dist-electron/electron/db/repositories/party.repo');
const { ItemRepository } = require('../dist-electron/electron/db/repositories/item.repo');
const { LedgerRepository } = require('../dist-electron/electron/db/repositories/ledger.repo');
const { ReportsRepository } = require('../dist-electron/electron/db/repositories/reports.repo');
const { GstComplianceRepository } = require('../dist-electron/electron/db/repositories/gst-compliance.repo');
const { repairCoaMetadata, syncOpeningBalanceJournals } = require('../dist-electron/electron/db/repositories/ledger-posting');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function ensureTaxId(conn, rate) {
  const row = conn.prepare('SELECT tax_code_id FROM kb_tax_code WHERE ABS(tax_rate - ?) < 0.001 AND COALESCE(tax_rate_type, 1) IN (1, 2) ORDER BY tax_code_id ASC LIMIT 1').get(rate);
  if (row) return row.tax_code_id;
  const ins = conn.prepare("INSERT INTO kb_tax_code (tax_code_name, tax_rate, tax_rate_type, is_active) VALUES (?, ?, 1, 1)").run(`GST@${rate}%`, rate);
  return Number(ins.lastInsertRowid);
}

test('Enterprise 10-Pillar Fixes: CRUD deletePayment, Cheque Bounce, Read-Worker query_only, Direct/Indirect Expenses, Cash Flow phantom-free, Empty-Month COALESCE', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-ent-fixes-'));
  const dbPath = path.join(tmpDir, 'ent.sqlite');
  let conn = null;
  let roConn = null;

  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();
    conn.prepare("INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number) VALUES (1, 'Ent Fix Firm', 'Karnataka', '29ABCDE1234F1Z5')").run();
    conn.prepare("INSERT OR IGNORE INTO kb_bank_accounts (account_id, account_name, account_display_name, account_type, opening_balance, current_balance, is_active) VALUES (1, 'Cash-in-Hand', 'Cash-in-Hand', 2, 100000, 100000, 1)").run();
    conn.prepare("UPDATE kb_bank_accounts SET opening_balance = 100000, current_balance = 100000 WHERE account_id = 1").run();

    const partyRepo = new PartyRepository(conn);
    const itemRepo = new ItemRepository(conn);
    const salesRepo = new SalesRepository(conn);
    const purRepo = new PurchaseRepository(conn);
    const payRepo = new PaymentRepository(conn);
    const bankRepo = new BankingRepository(conn);
    const ledger = new LedgerRepository(conn);
    const reports = new ReportsRepository(conn);
    const gst = new GstComplianceRepository(conn);

    const bank = bankRepo.createBankAccount({
      account_name: 'HDFC Test Bank',
      bank_name: 'HDFC',
      opening_balance: 100000,
      account_type: 'BANK',
      is_default: true,
    });
    const cust = partyRepo.createParty({ full_name: 'Cust Alpha', name_type: 1, state: 'Karnataka', name_gstin_number: '29AABCU9603R1ZM', opening_balance: 0 });
    const supp = partyRepo.createParty({ full_name: 'Supp Beta', name_type: 2, state: 'Karnataka', name_gstin_number: '29AABCS1429B1ZB', opening_balance: 0 });
    const tax18 = ensureTaxId(conn, 18);
    const tax5 = ensureTaxId(conn, 5);
    const item = itemRepo.createItem({
      item_name: 'Widget X',
      item_type: 1,
      item_sale_unit_price: 500,
      item_purchase_unit_price: 1000,
      item_hsn_sac_code: '8471',
      item_tax_id: tax18,
      opening_stock_quantity: 10,
      opening_stock_price: 400,
    });

    const getStock = () => itemRepo.getItemById(item.item_id).item_stock_quantity;
    const getCust = () => r2(partyRepo.getPartyById(cust.name_id).amount);
    const getSupp = () => r2(partyRepo.getPartyById(supp.name_id).amount);
    const getCash = () => r2(bankRepo.getAccountStatement(1, { limit: 10000 }).closingBalance);
    const getBank = () => r2(bankRepo.getAccountStatement(bank.account_id, { limit: 10000 }).closingBalance);

    // 1. Full Sale CRUD Reversibility (Create -> Edit -> Partial Pay-In -> Full Pay-In -> deletePayment -> Cancel Sale)
    const sale = salesRepo.createSalesTransaction({
      txn_type: 1,
      txn_name_id: cust.name_id,
      customer_name: cust.full_name,
      customer_gstin: '29AABCU9603R1ZM',
      txn_place_of_supply: 'Karnataka',
      txn_date: '2026-12-10',
      bank_account_id: 1,
      amount_received: 0,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 2, priceperunit: 500, lineitem_tax_id: tax18, tax_rate: 18, hsn_sac_code: '8471' }],
    });
    assert.equal(sale.txn_total_amount, 1180);
    salesRepo.updateSalesTransaction(sale.txn_id, {
      txn_type: 1,
      txn_name_id: cust.name_id,
      customer_name: cust.full_name,
      customer_gstin: '29AABCU9603R1ZM',
      txn_place_of_supply: 'Karnataka',
      txn_date: '2026-12-10',
      bank_account_id: 1,
      amount_received: 0,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 3, priceperunit: 500, lineitem_tax_id: tax18, tax_rate: 18, hsn_sac_code: '8471' }],
    });
    assert.equal(getStock(), 7);
    assert.equal(getCust(), 1770);

    const payIn = payRepo.recordPayment({
      txn_type: 3,
      party_id: cust.name_id,
      payment_date: '2026-12-11',
      total_amount: 1000,
      payment_mode: 'BANK',
      bank_account_id: bank.account_id,
      auto_allocate_fifo: false,
      allocations: [{ invoice_txn_id: sale.txn_id, allocated_amount: 1000 }],
    });
    assert.equal(getBank(), 101000, 'Partial Bank Pay-In must credit bank EXACTLY once (+1000, never double-counted with invoice!)');
    assert.equal(salesRepo.getSalesTransactionById(sale.txn_id).txn_cash_amount, 0, 'Credit invoice txn_cash_amount must stay 0 after linked Payment-In!');
    assert.equal(salesRepo.getSalesTransactionById(sale.txn_id).txn_balance_amount, 770);

    payRepo.updatePayment(payIn.txn_id, {
      txn_type: 3,
      party_id: cust.name_id,
      payment_date: '2026-12-11',
      total_amount: 1770,
      payment_mode: 'BANK',
      bank_account_id: bank.account_id,
      auto_allocate_fifo: false,
      allocations: [{ invoice_txn_id: sale.txn_id, allocated_amount: 1770 }],
    });
    assert.equal(getBank(), 101770);
    assert.equal(salesRepo.getSalesTransactionById(sale.txn_id).txn_status, 3);
    assert.equal(salesRepo.getSalesTransactionById(sale.txn_id).txn_balance_amount, 0);

    // Cash Flow Statement must show EXACT +1770 operating inflow (NO phantom double-count!)
    const cfMid = reports.getCashFlowStatement('2026-12-01', '2026-12-31');
    assert.equal(cfMid.operatingActivities.receiptsFromCustomers, 1770, `Cash flow receipts must be 1770 (not 3540!), got ${cfMid.operatingActivities.receiptsFromCustomers}`);
    assert.equal(cfMid.openingCashAndBank, 200000);
    assert.equal(cfMid.closingCashAndBank, 201770);

    // Delete Payment-In (was crashing on double-quoted " [CANCELLED]"!)
    assert.equal(payRepo.deletePayment(payIn.txn_id), true);
    assert.equal(getBank(), 100000);
    assert.equal(getCust(), 1770);
    assert.equal(salesRepo.getSalesTransactionById(sale.txn_id).txn_status, 1);
    assert.equal(salesRepo.getSalesTransactionById(sale.txn_id).txn_balance_amount, 1770);

    salesRepo.cancelSalesTransaction(sale.txn_id);
    assert.equal(getCust(), 0);
    assert.equal(getStock(), 10);
    assert.equal(getBank(), 100000);
    assert.equal(gst.getGSTR1Report('2026-12-01', '2026-12-31').summary.totalTax, 0);

    // 2. Full Purchase CRUD Reversibility
    const pur = purRepo.createPurchaseTransaction({
      txn_type: 2,
      txn_name_id: supp.name_id,
      supplier_name: supp.full_name,
      supplier_gstin: '29AABCS1429B1ZB',
      txn_date: '2026-12-12',
      bank_account_id: 1,
      amount_paid: 0,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 2, priceperunit: 1000, lineitem_tax_id: tax5, tax_rate: 5, hsn_sac_code: '8471' }],
    });
    assert.equal(pur.txn_total_amount, 2100);
    const payOut = payRepo.recordPayment({
      txn_type: 4,
      party_id: supp.name_id,
      payment_date: '2026-12-13',
      total_amount: 1000,
      payment_mode: 'CASH',
      bank_account_id: 1,
      auto_allocate_fifo: false,
      allocations: [{ invoice_txn_id: pur.txn_id, allocated_amount: 1000 }],
    });
    assert.equal(getCash(), 99000);
    assert.equal(payRepo.deletePayment(payOut.txn_id), true);
    assert.equal(getCash(), 100000);
    assert.equal(getSupp(), -2100);
    purRepo.cancelPurchaseTransaction(pur.txn_id);
    assert.equal(getSupp(), 0);
    assert.equal(getStock(), 10);
    assert.equal(gst.getGSTR2Report('2026-12-01', '2026-12-31').summary.totalEligibleItc, 0);

    // 3. Direct vs Indirect Expense classification + unmapped NULL category in P&L + deletePayment
    const catDirect = payRepo.createExpenseCategory('Freight Direct Test');
    const catIndirect = payRepo.createExpenseCategory('Rent Indirect Test');
    const exp1 = payRepo.recordExpense({ expense_date: '2026-12-16', category_id: catDirect.category_id, amount: 1200, payment_mode: 'CASH', bank_account_id: 1 });
    const exp2 = payRepo.recordExpense({ expense_date: '2026-12-16', category_id: catIndirect.category_id, amount: 3000, payment_mode: 'BANK', bank_account_id: bank.account_id });
    const expStats = payRepo.getPaymentSummaryStats(7, { start_date: '2026-12-01', end_date: '2026-12-31' });
    assert.equal(expStats.directAmount, 1200, `Expected direct=1200, got ${expStats.directAmount}`);
    assert.equal(expStats.indirectAmount, 3000, `Expected indirect=3000 (not matched by LIKE '%direct%'!), got ${expStats.indirectAmount}`);
    // Also insert an unmapped expense (expense_category_id = NULL) and prove P&L still includes it via LEFT JOIN
    conn.prepare("INSERT INTO kb_transactions (txn_type, txn_date, txn_cash_amount, txn_total_amount, txn_balance_amount, txn_status, bank_account_id, expense_category_id, txn_description) VALUES (7, '2026-12-16', 500, 500, 0, 3, 1, NULL, 'Unmapped Vyapar Exp')").run();
    const pnlWithExp = reports.getProfitAndLoss('2026-12-01', '2026-12-31');
    assert.equal(pnlWithExp.pnlAccount.totalIndirectExpenses, 4700, `P&L must include mapped + NULL-category expenses (4700), got ${pnlWithExp.pnlAccount.totalIndirectExpenses}`);
    conn.prepare("DELETE FROM kb_transactions WHERE txn_description = 'Unmapped Vyapar Exp'").run();
    assert.equal(payRepo.deletePayment(exp1.txn_id), true);
    assert.equal(payRepo.deletePayment(exp2.txn_id), true);
    assert.equal(getCash(), 100000);
    assert.equal(getBank(), 100000);
    assert.equal(reports.getProfitAndLoss('2026-12-01', '2026-12-31').pnlAccount.totalIndirectExpenses, 0);

    // 4. Cheque Bounce on linked invoice with billing-time cash paid (reversed link too!)
    const partialCashSale = salesRepo.createSalesTransaction({
      txn_type: 1,
      txn_name_id: cust.name_id,
      customer_name: cust.full_name,
      txn_date: '2026-12-18',
      bank_account_id: 1,
      amount_received: 200,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 2, priceperunit: 500, lineitem_tax_id: tax18, tax_rate: 18, hsn_sac_code: '8471' }],
    });
    const chqPay = payRepo.recordPayment({
      txn_type: 3,
      party_id: cust.name_id,
      payment_date: '2026-12-19',
      total_amount: 500,
      payment_mode: 'CHEQUE',
      cheque_number: '998877',
      cheque_date: '2026-12-19',
      bank_account_id: bank.account_id,
      auto_allocate_fifo: false,
      allocations: [{ invoice_txn_id: partialCashSale.txn_id, allocated_amount: 500 }],
    });
    // Flip link direction to prove bidirectional bounce handling
    conn.prepare('UPDATE kb_linked_transactions SET source_txn_id = ?, target_txn_id = ? WHERE payment_txn_id = ?').run(partialCashSale.txn_id, chqPay.txn_id, chqPay.txn_id);
    const chqRow = conn.prepare('SELECT cheque_id FROM kb_cheque_register WHERE txn_id = ?').get(chqPay.txn_id);
    assert.equal(bankRepo.updateChequeStatus({ cheque_id: chqRow.cheque_id, new_status: 4, bounce_reason: 'Funds insufficient' }), true);
    const bouncedInv = salesRepo.getSalesTransactionById(partialCashSale.txn_id);
    assert.equal(bouncedInv.txn_cash_amount, 200, 'Cheque bounce MUST preserve original billing-time txn_cash_amount (200)!');
    assert.equal(bouncedInv.txn_balance_amount, 980, 'Cheque bounce must restore balance from 480 back to 980!');
    assert.equal(bouncedInv.txn_status, 2, 'Partial billing-time cash sale must revert to Partial (2)');
    salesRepo.cancelSalesTransaction(partialCashSale.txn_id);

    // 5. Empty-month getSalesSummaryStats returns 0 (never null)
    const emptyStats = salesRepo.getSalesSummaryStats({ start_date: '2027-01-01', end_date: '2027-01-31' });
    assert.equal(emptyStats.paidInvoicesCount, 0);
    assert.equal(emptyStats.unpaidInvoicesCount, 0);
    assert.equal(emptyStats.partialInvoicesCount, 0);

    // 5b. Timestamp Boundary Parity (P1 #1): YYYY-MM-DD, 00:00:00, and 23:59:59 all included with bare end_date
    const tsDates = ['2026-09-15', '2026-09-15 00:00:00', '2026-09-15 23:59:59'];
    const tsSaleIds = [];
    const tsPurIds = [];
    for (const d of tsDates) {
      const tsS = salesRepo.createSalesTransaction({
        txn_type: 1,
        txn_name_id: cust.name_id,
        customer_name: cust.full_name,
        txn_date: d,
        txn_payment_type_id: 1,
        bank_account_id: 1,
        amount_received: 0,
        line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 1, priceperunit: 100, lineitem_tax_id: tax5, tax_rate: 5, hsn_sac_code: '8471' }],
      });
      tsSaleIds.push(tsS.txn_id);
      const tsP = purRepo.createPurchaseTransaction({
        txn_type: 2,
        txn_name_id: supp.name_id,
        supplier_name: supp.full_name,
        txn_date: d,
        bank_account_id: 1,
        amount_paid: 0,
        line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 1, priceperunit: 100, lineitem_tax_id: tax5, tax_rate: 5, hsn_sac_code: '8471' }],
      });
      tsPurIds.push(tsP.txn_id);
    }
    const tsFilter = { start_date: '2026-09-15', end_date: '2026-09-15' };
    assert.equal(salesRepo.listSalesTransactions(tsFilter).length, 3, 'listSalesTransactions must include all 3 timestamped rows on bare end_date');
    assert.equal(salesRepo.getSalesSummaryStats(tsFilter).totalInvoicesCount, 3);
    assert.equal(purRepo.listPurchaseTransactions(tsFilter).length, 3, 'listPurchaseTransactions must include all 3 timestamped rows on bare end_date');
    assert.equal(purRepo.getPurchaseSummaryStats(tsFilter).totalBillsCount, 3);
    for (const id of tsSaleIds) salesRepo.cancelSalesTransaction(id);
    for (const id of tsPurIds) purRepo.cancelPurchaseTransaction(id);

    // 5c. Negative Net GST Balance Sheet Conservation (P1 #2): Sale Return (21) + Purchase Return (23) + Contra
    const srNeg = salesRepo.createSalesTransaction({
      txn_type: 21,
      txn_name_id: cust.name_id,
      customer_name: cust.full_name,
      txn_date: '2026-12-21',
      txn_payment_type_id: 1,
      bank_account_id: 1,
      amount_received: 0,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 1, priceperunit: 500, lineitem_tax_id: tax18, tax_rate: 18, hsn_sac_code: '8471' }],
    });
    const prNeg = purRepo.createPurchaseTransaction({
      txn_type: 23,
      txn_name_id: supp.name_id,
      supplier_name: supp.full_name,
      txn_date: '2026-12-21',
      bank_account_id: 1,
      amount_paid: 0,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 1, priceperunit: 400, lineitem_tax_id: tax5, tax_rate: 5, hsn_sac_code: '8471' }],
    });
    bankRepo.transferBankToBank({ from_account_id: bank.account_id, to_account_id: 1, amount: 5000, transfer_date: '2026-12-21', description: 'Contra neg GST test' });
    const negGstBs = reports.getBalanceSheet('2027-03-31');
    assert.equal(negGstBs.difference, 0, `Negative net GST BS must balance to 0.00 (was -70.00!), got ${negGstBs.difference}`);
    assert.equal(negGstBs.isBalanced, true);
    const negGstFs = ledger.getFinancialStatements('2026-04-01', '2027-03-31');
    assert.ok(negGstFs.balanceSheet.assets.currentAssets.some((x) => x.label.includes('Output GST Refundable') && Math.abs(x.amount - 90) < 0.01));
    assert.ok(negGstFs.balanceSheet.liabilitiesAndEquity.currentLiabilities.some((x) => x.label.includes('Input GST Reversal Payable') && Math.abs(x.amount - 20) < 0.01));
    salesRepo.cancelSalesTransaction(srNeg.txn_id);
    purRepo.cancelPurchaseTransaction(prNeg.txn_id);
    // Reverse contra transfer so section 6 starts from clean 100000 Cash / 100000 Bank
    bankRepo.transferBankToBank({ from_account_id: 1, to_account_id: bank.account_id, amount: 5000, transfer_date: '2026-12-21', description: 'Reverse contra test' });

    // 6. Strict Read-Only Lockdown (PRAGMA query_only = ON) on P&L, BS, TB, FS + stale kb_bank_accounts.current_balance
    repairCoaMetadata(conn);
    syncOpeningBalanceJournals(conn);
    // Deliberately make cached current_balance stale BEFORE closing to prove RO reports compute live ledger balances!
    conn.prepare('UPDATE kb_bank_accounts SET current_balance = opening_balance').run();
    const saleForRo = salesRepo.createSalesTransaction({
      txn_type: 1,
      txn_name_id: cust.name_id,
      customer_name: cust.full_name,
      txn_date: '2026-12-20',
      txn_payment_type_id: 2,
      bank_account_id: bank.account_id,
      amount_received: 590,
      line_items: [{ item_id: item.item_id, item_name: item.item_name, quantity: 1, priceperunit: 500, lineitem_tax_id: tax18, tax_rate: 18, hsn_sac_code: '8471' }],
    });
    // Force stale cached column again after sale creation so RO worker hits stale current_balance
    conn.prepare('UPDATE kb_bank_accounts SET current_balance = opening_balance').run();
    assert.equal(saleForRo.txn_total_amount, 590);
    conn.close();
    conn = null;

    roConn = await SQLiteConnection.open(dbPath, { readonly: true });
    roConn.exec('PRAGMA query_only = ON;');
    const roReports = new ReportsRepository(roConn);
    const roLedger = new LedgerRepository(roConn);
    const roBanking = new BankingRepository(roConn);
    assert.ok(roReports.getProfitAndLoss('2026-04-01', '2027-03-31'));
    const roBs = roReports.getBalanceSheet('2027-03-31');
    assert.equal(roBs.assets.currentAssets.cashInHand, 100000, `RO BS cashInHand must be 100000, got ${roBs.assets.currentAssets.cashInHand}`);
    assert.equal(roBs.assets.currentAssets.bankBalances, 100590, `RO BS bankBalances must compute live 100590 (not stale 100000), got ${roBs.assets.currentAssets.bankBalances}`);
    assert.equal(roBs.isBalanced, true, `RO BS must balance to 0.00, got diff=${roBs.difference}`);
    const roCf = roReports.getCashFlowStatement('2026-12-01', '2026-12-31');
    assert.equal(roCf.closingCashAndBank, 200590, `RO Cash Flow closing must compute live 200590 (not stale 200000), got ${roCf.closingCashAndBank}`);
    assert.equal(roCf.openingCashAndBank, 200000);
    const roBankAcc = roBanking.listBankAccounts().find((a) => a.account_id === bank.account_id);
    assert.equal(roBankAcc.current_balance, 100590, `RO listBankAccounts must return live 100590 (not stale 100000), got ${roBankAcc.current_balance}`);
    assert.equal(roLedger.getTrialBalance('2027-03-31', '2026-04-01').is_balanced, true);
    assert.ok(roLedger.listChartOfAccounts().length > 0);
    assert.ok(roLedger.getFinancialStatements('2026-04-01', '2027-03-31'));

    console.log('[EnterpriseAuditFixes] PASSED (CRUD deletePayment, Cheque Bounce, Cash Flow phantom-free, Direct/Indirect + NULL expenses, query_only 4/4 + live RO Cash/Bank, Timestamp 3/3, Negative-GST BS 0.00, COALESCE 0)!');
  } finally {
    await closeActiveDatabaseAsync();
    if (roConn) try { roConn.close(); } catch {}
    if (conn) try { conn.close(); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
