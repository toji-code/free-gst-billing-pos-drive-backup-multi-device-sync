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
const { ReportsRepository } = require('../dist-electron/electron/db/repositories/reports.repo');
const { isPaymentModeStubAccount, resolveDisplayPaymentMode } = require('../dist-electron/electron/db/accounting-metrics');
const { buildTallyPrimeExport } = require('../dist-electron/electron/services/tally-export-builder');

test('Single Source of Truth Parity: zero LIMIT 500 KPI truncation, zero phantom Cash, Analytics = Registers = Dashboard, Cheque hidden', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-ssot-'));
  const dbPath = path.join(tmpDir, 'ssot.sqlite');
  let conn = null;

  try {
    conn = await SQLiteConnection.open(dbPath);
    new MigrationRunner(conn).runMigrations();

    conn.exec('PRAGMA foreign_keys = OFF;');
    conn.transaction(() => {
      // Ensure firm, cash (id=1), real bank (id=2), and dummy Cheque stub (id=3)
      conn.exec(`INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state) VALUES (1, 'SSOT Test Firm', 'Karnataka');`);
      conn.exec(`
        DELETE FROM kb_bank_accounts;
        INSERT INTO kb_bank_accounts (account_id, account_name, account_display_name, account_type, opening_balance, current_balance, is_active) VALUES
          (1, 'Cash-in-Hand', 'Cash-in-Hand', 2, 10000, 10000, 1),
          (2, 'YES BANK C A', 'YES BANK C A', 1, 5000, 5000, 1),
          (3, 'Cheque', 'Cheque', 1, 0, 0, 1);
        INSERT INTO kb_names (name_id, full_name, name_type, amount, name_is_active) VALUES
          (1, 'Customer A', 1, 1000, 1),
          (2, 'Supplier B', 2, -2000, 1),
          (3, 'Epsilon Party', 2, -0.004, 1);
      `);

      // Seed 600 Sales (550 cash sales @ ₹100 + 50 Bank-settled credit sales @ ₹200 with txn_cash_amount=0, status=3)
      // Total Sales = 550*100 + 50*200 = 65,000 | True Cash Sales = 55,000 (Bank-settled 10,000 MUST NOT enter Cash!)
      const insTxn = conn.prepare(`
        INSERT INTO kb_transactions (
          txn_id, txn_date_created, txn_name_id, txn_firm_id, txn_cash_amount, txn_balance_amount,
          txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status,
          txn_payment_type_id, bank_account_id
        ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      `);
      for (let i = 1; i <= 550; i++) {
        insTxn.run(i, '2026-12-10 10:00:00', 1, 100, 0, 100, 1, '2026-12-10', `INV-${i}`, 3, 1, 1);
      }
      for (let i = 551; i <= 600; i++) {
        // Bank-settled credit sale: origCash=0, balance=0, status=3, default payment_type=1 (MUST add ₹0 to Cash!)
        insTxn.run(i, '2026-12-11 10:00:00', 1, 0, 0, 200, 1, '2026-12-11', `INV-${i}`, 3, 1, 2);
      }

      // Seed 10 Purchases: 1 cash ₹500 + 9 bank-settled credit purchases @ ₹1,000 (origCash=0, bal=0, status=3)
      // Total Purchases = 9,500 | Paid = 9,500 | Balance = 0 | True Cash Out = 500 (NOT 9,500!)
      insTxn.run(1001, '2026-12-12 10:00:00', 2, 500, 0, 500, 2, '2026-12-12', 'PUR-1', 3, 1, 1);
      for (let i = 2; i <= 10; i++) {
        insTxn.run(1000 + i, '2026-12-12 11:00:00', 2, 0, 0, 1000, 2, '2026-12-12', `PUR-${i}`, 3, 1, 2);
      }

      // Seed 520 Payment-Out + 100 Payment-In (total 620 > LIMIT 500!)
      for (let i = 1; i <= 520; i++) {
        insTxn.run(2000 + i, '2026-12-15 10:00:00', 2, 10, 0, 10, 4, '2026-12-15', `PO-${i}`, 3, 3, 2);
      }
      for (let i = 1; i <= 100; i++) {
        insTxn.run(3000 + i, '2026-12-15 11:00:00', 1, 20, 0, 20, 3, '2026-12-15', `PI-${i}`, 3, 3, 2);
      }

      // Seed bidirectional links:
      //  - Forward Payment-Out -> Purchase (2001 -> 1002, ₹10)
      //  - Reversed Purchase -> Payment-Out (1003 -> 2002, ₹10)
      //  - Forward Payment-In -> Sale (3001 -> 551, ₹20)
      //  - Reversed Sale -> Payment-In (552 -> 3002, ₹20)
      conn.exec(`
        INSERT INTO kb_linked_transactions (link_id, source_txn_id, target_txn_id, linked_amount) VALUES
          (1, 2001, 1002, 10),
          (2, 1003, 2002, 10),
          (3, 3001, 551, 20),
          (4, 552, 3002, 20);
      `);

      // Seed Expenses (1 Direct Freight ₹150 + 2 Indirect Rent ₹350)
      conn.exec(`
        INSERT OR IGNORE INTO kb_expense_categories (category_id, category_name, is_active) VALUES
          (10, 'Freight Direct', 1),
          (11, 'Shop Rent', 1);
      `);
      const insExp = conn.prepare(`
        INSERT INTO kb_transactions (
          txn_id, txn_date_created, txn_name_id, txn_firm_id, txn_cash_amount, txn_balance_amount,
          txn_total_amount, txn_type, txn_date, txn_tax_amount, txn_ref_number_char, txn_status,
          txn_payment_type_id, bank_account_id, expense_category_id, txn_description
        ) VALUES (?, '2026-12-16 10:00:00', NULL, 1, ?, 0, ?, 7, '2026-12-16', 0, ?, 3, 3, 2, ?, ?)
      `);
      insExp.run(4001, 150, 150, 'EXP-1', 10, 'Truck freight');
      insExp.run(4002, 200, 200, 'EXP-2', 11, 'Dec rent part 1');
      insExp.run(4003, 150, 150, 'EXP-3', 11, 'Dec rent part 2');
    });
    conn.exec('PRAGMA foreign_keys = ON;');

    // 1. Sales SSOT (> 500 rows, zero LIMIT 500 truncation!)
    const salesStats = new SalesRepository(conn).getSalesSummaryStats({ start_date: '2026-04-01', end_date: '2027-03-31' });
    assert.equal(salesStats.totalInvoicesCount, 600, `Expected 600 sales, got ${salesStats.totalInvoicesCount}`);
    assert.equal(salesStats.totalSalesAmount, 65000, `Expected 65000 sales, got ${salesStats.totalSalesAmount}`);
    assert.equal(salesStats.totalReceivedAmount, 65000, `Expected 65000 received, got ${salesStats.totalReceivedAmount}`);
    assert.equal(salesStats.totalBalanceDue, 0);

    // 2. Purchases SSOT + Context Analytics Paid + Due === Total
    const purStats = new PurchaseRepository(conn).getPurchaseSummaryStats({ start_date: '2026-04-01', end_date: '2027-03-31' });
    assert.equal(purStats.totalBillsCount, 10);
    assert.equal(purStats.totalPurchasesAmount, 9500);
    assert.equal(purStats.totalPaidAmount, 9500, 'Paid must include settled credit purchases (9500, not 500!)');
    assert.equal(purStats.totalBalanceDue, 0);

    const purAnalytics = new ReportsRepository(conn).getContextAnalytics({
      module: 'PURCHASES',
      dateFrom: '2026-04-01',
      dateTo: '2027-03-31',
    });
    const paidKpi = purAnalytics.kpis.find((k) => /paid/i.test(k.label));
    assert.ok(paidKpi && String(paidKpi.value).includes('9,500'), `Purchases Analytics Paid KPI must show 9,500 (not 500!), got ${JSON.stringify(paidKpi)}`);

    // 3. Payment-Out & Payment-In filtered BEFORE LIMIT + bidirectional link resolution
    const payRepo = new PaymentRepository(conn);
    const payOuts = payRepo.listPayments({ txn_type: 4 });
    assert.equal(payOuts.length, 520, `Payment-Out must return all 520 vouchers, got ${payOuts.length}`);
    const reversedPo = payOuts.find((p) => p.txn_id === 2002);
    assert.ok(reversedPo && reversedPo.allocated_invoices.some((inv) => inv.invoice_ref === 'PUR-3' && inv.allocated_amount === 10), 'Reversed 2->4 Payment-Out link must resolve PUR-3');

    const payIns = payRepo.listPayments({ txn_type: 3 });
    assert.equal(payIns.length, 100);
    const reversedPi = payIns.find((p) => p.txn_id === 3002);
    assert.ok(reversedPi && reversedPi.allocated_invoices.some((inv) => inv.invoice_ref === 'INV-552' && inv.allocated_amount === 20), 'Reversed 1->3 Payment-In link must resolve INV-552');

    // 3b. Full-period SQL getPaymentSummaryStats (3 | 4 | 7) with bidirectional links & Direct/Indirect split
    const poStats = payRepo.getPaymentSummaryStats(4, { start_date: '2026-04-01', end_date: '2027-03-31' });
    assert.equal(poStats.totalCount, 520);
    assert.equal(poStats.totalAmount, 5200);
    assert.equal(poStats.linkedToBillsAmount, 20, `Payment-Out bidirectional linked total must be 20 (forward 10 + reversed 10), got ${poStats.linkedToBillsAmount}`);
    assert.equal(poStats.unlinkedAmount, 5180);

    const piStats = payRepo.getPaymentSummaryStats(3, { start_date: '2026-04-01', end_date: '2027-03-31' });
    assert.equal(piStats.totalCount, 100);
    assert.equal(piStats.totalAmount, 2000);
    assert.equal(piStats.linkedToBillsAmount, 40, `Payment-In bidirectional linked total must be 40 (forward 20 + reversed 20), got ${piStats.linkedToBillsAmount}`);
    assert.equal(piStats.unlinkedAmount, 1960);

    const expStatsAll = payRepo.getPaymentSummaryStats(7, { start_date: '2026-04-01', end_date: '2027-03-31' });
    assert.equal(expStatsAll.totalCount, 3);
    assert.equal(expStatsAll.totalAmount, 500);
    assert.equal(expStatsAll.directAmount, 150);
    assert.equal(expStatsAll.indirectAmount, 350);

    const expStatsCat = payRepo.getPaymentSummaryStats(7, { start_date: '2026-04-01', end_date: '2027-03-31', category_name: 'Shop Rent' });
    assert.equal(expStatsCat.totalCount, 2);
    assert.equal(expStatsCat.totalAmount, 350);
    assert.equal(expStatsCat.directAmount, 0);
    assert.equal(expStatsCat.indirectAmount, 350);

    // 3c. TallyPrime export resolves reversed links as Agst Ref
    const tally = buildTallyPrimeExport(conn, {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      includeReceiptsAndPayments: true,
    });
    assert.ok(tally.vouchersXml.includes('<NAME>PUR-3</NAME>'), 'Tally voucher XML must include Agst Ref PUR-3 from reversed 2->4 link');
    assert.ok(tally.vouchersXml.includes('<NAME>INV-552</NAME>'), 'Tally voucher XML must include Agst Ref INV-552 from reversed 1->3 link');

    // 4. Cash-in-Hand ZERO Phantom Cash + Full-Period Summary + Entry Counts + Period Scoping
    const cashSummary = new BankingRepository(conn).getCashRegisterSummary();
    assert.equal(cashSummary.openingCash, 10000);
    assert.equal(cashSummary.periodOpeningBalance, 10000);
    assert.equal(cashSummary.totalCashSalesAndPos, 55000, `Cash sales must be 55000 (bank-settled 10000 excluded!), got ${cashSummary.totalCashSalesAndPos}`);
    assert.equal(cashSummary.totalCashPurchasesAndExpenses, 500, `Cash purchases must be 500 (bank-settled 9000 excluded!), got ${cashSummary.totalCashPurchasesAndExpenses}`);
    assert.equal(cashSummary.inflowCount, 550, `Expected 550 cash inflows, got ${cashSummary.inflowCount}`);
    assert.equal(cashSummary.outflowCount, 1, `Expected 1 cash outflow, got ${cashSummary.outflowCount}`);
    assert.equal(cashSummary.totalEntryCount, 551);
    assert.equal(cashSummary.cashInHandBalance, 64500, `Cash closing must be 10000+55000-500=64500, got ${cashSummary.cashInHandBalance}`);

    const cashPeriodSummary = new BankingRepository(conn).getCashRegisterSummary({
      startDate: '2026-12-12',
      endDate: '2026-12-31',
    });
    assert.equal(cashPeriodSummary.periodOpeningBalance, 65000, 'Period opening before 2026-12-12 must be 10000+55000=65000');
    assert.equal(cashPeriodSummary.inflowCount, 0);
    assert.equal(cashPeriodSummary.outflowCount, 1);
    assert.equal(cashPeriodSummary.totalEntryCount, 1);
    assert.equal(cashPeriodSummary.totalCashPurchasesAndExpenses, 500);
    assert.equal(cashPeriodSummary.cashInHandBalance, 64500);

    // 5. Dashboard matches Sales, Purchases, Cash & excludes float-epsilon party (-0.004)
    const dash = new ReportsRepository(conn).getDashboardMetrics();
    assert.equal(dash.totalSales, salesStats.totalSalesAmount);
    assert.equal(dash.totalPurchases, purStats.totalPurchasesAmount);
    assert.equal(dash.cashInHand, cashSummary.cashInHandBalance);
    assert.equal(dash.partyCountPayable, 1, `Float-epsilon party (-0.004) must be excluded from payable count, got ${dash.partyCountPayable}`);

    // 6. Bank Accounts hides dummy 'Cheque' stub
    const bankAccs = new BankingRepository(conn).listBankAccounts();
    assert.equal(bankAccs.some((a) => isPaymentModeStubAccount(a.account_name, a.account_type)), false, 'Dummy Cheque account must be hidden from Bank Accounts');

    // 7. Credit bill payment mode helper
    assert.equal(resolveDisplayPaymentMode(0, 5000, 'Cash'), 'Credit');
    assert.equal(resolveDisplayPaymentMode(5000, 0, 'Cash'), 'Cash');

    console.log('[SSOTParity] PASSED (600 sales, 520 payment-outs, cash=64500 zero phantom cash, analytics=9500, epsilon party=1, Cheque hidden)!');
  } finally {
    await closeActiveDatabaseAsync();
    if (conn) conn.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
