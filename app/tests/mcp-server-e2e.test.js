'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { SQLiteConnection } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');
const { ensurePerformanceIndexes } = require('../dist-electron/electron/db/perf-indexes');

test('bgs-billing-mcp stdio e2e: serves 12 read-only tools, 3 resources, 3 prompts, paginates cleanly & releases Windows DB locks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgs-mcp-e2e-'));
  const dbPath = path.join(tmpDir, 'mcp-test.sqlite');

  // 1. Seed a realistic WAL SQLite DB
  const conn = await SQLiteConnection.open(dbPath);
  try {
    new MigrationRunner(conn).runMigrations();
    ensurePerformanceIndexes(conn);

    conn.exec(`
      INSERT OR IGNORE INTO kb_firms (firm_id, firm_name, firm_state, firm_gstin_number, firm_phone, firm_address)
      VALUES (1, 'Bagi MCP Test Stores', '29-Karnataka', '29AKTPD1198F1ZT', '9448755660', '1371 Bazar Road Hukkeri');
      INSERT OR REPLACE INTO kb_settings (setting_key, setting_value)
      VALUES ('company_name', 'Bagi MCP Test Stores'), ('company_gstin', '29AKTPD1198F1ZT'), ('company_state', '29-Karnataka');
      INSERT INTO kb_names (name_id, full_name, name_type, phone_number, name_gstin_number, name_state, amount, is_deleted)
      VALUES
        (201, 'Rajesh Traders', 1, '9876543210', '29ABCDE1234F1Z5', '29-Karnataka', 1500, 0),
        (202, 'Karnataka Suppliers', 2, '9123456780', '29FGHIJ5678K1Z2', '29-Karnataka', -500, 0);
      INSERT INTO kb_items (item_id, item_name, item_is_active, is_deleted, item_type, item_sale_unit_price, item_purchase_unit_price, item_stock_quantity, item_min_stock_quantity)
      VALUES (10, 'Basmati Rice 5kg', 1, 0, 1, 580, 450, 2, 10);
    `);

    const insTxn = conn.prepare(`
      INSERT INTO kb_transactions (
        txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
        txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount,
        txn_status, txn_place_of_supply, is_deleted
      ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, '29-Karnataka', 0)
    `);
    const insLine = conn.prepare(`
      INSERT INTO kb_lineitems (
        lineitem_txn_id, item_id, item_name, quantity, priceperunit,
        total_amount, lineitem_tax_amount, lineitem_taxable_amount, is_deleted
      ) VALUES (?, 10, 'Basmati Rice 5kg', 1, 100, 105, 5, 100, 0)
    `);

    conn.transaction(() => {
      for (let i = 1; i <= 150; i++) {
        const day = String(((i - 1) % 28) + 1).padStart(2, '0');
        const r = insTxn.run(201, 1, `2026-12-${day}`, `INV-${i}`, 105, 100, 5, 5, 2);
        if (i <= 5) insLine.run(r.lastInsertRowid);
      }
      // Purchase with RCM (txn_reverse_charge = 1)
      conn.prepare(`
        INSERT INTO kb_transactions (
          txn_name_id, txn_firm_id, txn_type, txn_date, txn_ref_number_char,
          txn_total_amount, txn_cash_amount, txn_balance_amount, txn_tax_amount,
          txn_status, txn_place_of_supply, txn_reverse_charge, is_deleted
        ) VALUES (202, 1, 2, '2026-12-10', 'PUR-RCM-1', 1180, 0, 1180, 180, 1, '29-Karnataka', 1, 0)
      `).run();
    });
    conn.checkpoint('PASSIVE');
  } finally {
    conn.close();
  }

  // 2. Spawn the real compiled MCP server over stdio JSON-RPC
  const serverPath = path.join(__dirname, '..', 'dist-electron', 'electron', 'mcp', 'server.js');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, '--db', dbPath],
    stderr: 'pipe',
  });
  const client = new Client({ name: 'bgs-mcp-e2e-test', version: '1.0.0' });

  try {
    await client.connect(transport);

    // Verify all 16 tools (12 core + 4 E-Way Bill) with readOnlyHint: true
    const toolsRes = await client.listTools();
    assert.equal(toolsRes.tools.length, 16, `Expected 16 tools, got ${toolsRes.tools.length}`);
    for (const tool of toolsRes.tools) {
      assert.equal(tool.annotations?.readOnlyHint, true, `Tool ${tool.name} must set readOnlyHint: true`);
    }

    // Verify 3 resources (2 static + 1 template) and 3 prompts
    const resList = await client.listResources();
    const resTpl = await client.listResourceTemplates();
    assert.equal(resList.resources.length + resTpl.resourceTemplates.length, 3);
    const promptsRes = await client.listPrompts();
    assert.equal(promptsRes.prompts.length, 3);

    // Call get_company_profile
    const profCall = await client.callTool({ name: 'get_company_profile', arguments: {} });
    assert.ok(!profCall.isError, 'get_company_profile must succeed');
    assert.ok(profCall.content[0].text.includes('Bagi MCP Test Stores'));

    // Call get_dashboard_summary
    const dashCall = await client.callTool({ name: 'get_dashboard_summary', arguments: {} });
    assert.ok(!dashCall.isError, 'get_dashboard_summary must succeed');

    // Call get_party_statement with strict pagination cap (limit: 10 out of 150)
    const stmtCall = await client.callTool({
      name: 'get_party_statement',
      arguments: { partyId: 201, limit: 10, offset: 0 },
    });
    assert.ok(!stmtCall.isError, 'get_party_statement must succeed');
    const stmtJson = JSON.parse(stmtCall.content[0].text.split('\n\n').slice(1).join('\n\n'));
    assert.equal(stmtJson.items.length, 10, 'limit: 10 must return exactly 10 entries');
    assert.equal(stmtJson.pagination.totalCount, 150);
    assert.equal(stmtJson.pagination.hasMore, true);

    // Call get_gst_return_summary (GSTR1 & GSTR3B)
    const g1 = await client.callTool({
      name: 'get_gst_return_summary',
      arguments: { returnType: 'GSTR1', startDate: '2026-12-01', endDate: '2026-12-31', limit: 10 },
    });
    assert.ok(!g1.isError, 'GSTR1 must succeed');
    const g3b = await client.callTool({
      name: 'get_gst_return_summary',
      arguments: { returnType: 'GSTR3B', startDate: '2026-12-01', endDate: '2026-12-31' },
    });
    assert.ok(!g3b.isError, 'GSTR3B must succeed');

    // Call get_cash_and_bank_statement
    const cbCall = await client.callTool({
      name: 'get_cash_and_bank_statement',
      arguments: { accountId: 1, limit: 10 },
    });
    assert.ok(!cbCall.isError, 'get_cash_and_bank_statement must succeed');

    // Call audit_business_anomalies
    const anomCall = await client.callTool({ name: 'audit_business_anomalies', arguments: {} });
    assert.ok(!anomCall.isError, 'audit_business_anomalies must succeed');

    // Read bgs://company/profile resource
    const profRes = await client.readResource({ uri: 'bgs://company/profile' });
    assert.ok(profRes.contents[0].text.includes('29AKTPD1198F1ZT'));
  } finally {
    await client.close();
    // Give Windows a brief moment to reap the child stdio process handle
    await new Promise((r) => setTimeout(r, 150));
    fs.rmSync(tmpDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(dbPath), false, 'Temp DB must delete cleanly with zero Windows EBUSY lock');
  }
});
