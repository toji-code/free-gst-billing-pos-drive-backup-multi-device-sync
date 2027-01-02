const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  ApiVaultService,
  createLocalAesCipher,
  validateAndNormalizeBaseUrl,
} = require('../dist-electron/electron/services/api-vault.service');
const { EWayBillApiService } = require('../dist-electron/electron/services/eway-bill-api.service');
const { McpChatbotService } = require('../dist-electron/electron/services/mcp-chatbot.service');
const { createBgsToolRegistry } = require('../dist-electron/electron/mcp/tool-registry');
const { openDatabase, closeActiveDatabase } = require('../dist-electron/electron/db/connection');
const { MigrationRunner } = require('../dist-electron/electron/db/migrations/runner');

function mkTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMockResponse(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text;
    },
    async json() {
      return JSON.parse(text);
    },
  };
}

async function seedInvoiceDb(dir) {
  const dbPath = path.join(dir, 'company.sqlite');
  const conn = await openDatabase(dbPath);
  new MigrationRunner(conn).runMigrations();
  conn.prepare(`
    INSERT OR REPLACE INTO kb_firms (firm_id, firm_name, firm_gstin_number, firm_address, firm_pincode, firm_state)
    VALUES (1, 'BAGI GENERAL STORES', '29AKTPD1198F1ZT', '1371 BAZAR ROAD HUKKERI', '591309', 'Karnataka')
  `).run();
  const nameCols = conn.prepare('PRAGMA table_info(kb_names)').all().map((c) => c.name);
  const liCols = conn.prepare('PRAGMA table_info(kb_lineitems)').all().map((c) => c.name);
  const txnCols = conn.prepare('PRAGMA table_info(kb_transactions)').all().map((c) => c.name);

  const gstCol = nameCols.includes('gst_no') ? 'gst_no' : nameCols.includes('name_gstin_number') ? 'name_gstin_number' : null;
  const stateCol = nameCols.includes('name_state') ? 'name_state' : 'state';
  const partyCols = ['full_name', 'address', 'pincode', stateCol, 'name_type'].concat(gstCol ? [gstCol] : []);
  const partyVals = ['RAJGURU TRADERS', 'BELGAUM MAIN ROAD', '590001', 'Karnataka', 1].concat(gstCol ? ['29ABCDE1234F1Z5'] : []);
  const partyInfo = conn
    .prepare(`INSERT INTO kb_names (${partyCols.join(', ')}) VALUES (${partyCols.map(() => '?').join(', ')})`)
    .run(...partyVals);
  const partyId = Number(partyInfo.lastInsertRowid);

  const txnFields = [
    ['txn_firm_id', 1],
    ['txn_type', 1],
    ['txn_name_id', partyId],
    ['txn_ref_number_char', 'INV-5001'],
    ['txn_date', '2026-12-30'],
    ['txn_total_amount', 65000],
    ['txn_cash_amount', 65000],
    ['txn_balance_amount', 0],
    ['txn_status', 3],
    ['transport_mode', 'Road'],
    ['vehicle_number', 'KA23AB1234'],
    ['transport_distance_km', 65],
  ].filter(([k]) => txnCols.includes(k));
  const txnInfo = conn
    .prepare(`INSERT INTO kb_transactions (${txnFields.map(([k]) => k).join(', ')}) VALUES (${txnFields.map(() => '?').join(', ')})`)
    .run(...txnFields.map(([, v]) => v));
  const txnId = Number(txnInfo.lastInsertRowid);

  const liFields = [
    ['lineitem_txn_id', txnId],
    ['quantity', 25],
    ['priceperunit', 2476.19],
    ['lineitem_taxable_amount', 61904.76],
    ['lineitem_total_amount', 65000],
    ['lineitem_cgst_amount', 1547.62],
    ['lineitem_sgst_amount', 1547.62],
    ['lineitem_hsn_sac_code', '1701'],
  ].filter(([k]) => liCols.includes(k));
  conn
    .prepare(`INSERT INTO kb_lineitems (${liFields.map(([k]) => k).join(', ')}) VALUES (${liFields.map(() => '?').join(', ')})`)
    .run(...liFields.map(([, v]) => v));

  return { conn, dbPath, txnId, partyId };
}

test('API Vault defaults OFF, encrypts strictly outside SQLite, masks secrets & preserves locked ciphertext', () => {
  const dir = mkTempDir('bgs-vault-test-');
  try {
    const vaultPath = path.join(dir, 'api-vault.enc.json');
    const cipher = createLocalAesCipher('test-seed-1');
    const vault = new ApiVaultService({ vaultPath, cipher });

    // Defaults must have EWB print feature ON, BOTH BYOK API modules OFF, and EWB environment = sandbox
    const def = vault.getSanitizedConfig();
    assert.equal(def.status, 'OK');
    assert.equal(def.ewayBillApi.featureEnabled, true);
    assert.equal(def.ewayBillApi.enabled, false);
    assert.equal(def.ewayBillApi.environment, 'sandbox');
    assert.equal(def.aiChatbot.enabled, false);

    // Showcase-but-locked-until-enabled UI assertions
    const ewbViewSrc = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'features', 'settings', 'EWayBillSettingsView.tsx'),
      'utf8'
    );
    const apiViewSrc = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'features', 'settings', 'ApiSettingsView.tsx'),
      'utf8'
    );
    const printDesignerSrc = fs.readFileSync(
      path.join(__dirname, '..', 'src', 'features', 'settings', 'PrintSettingsDesigner.tsx'),
      'utf8'
    );
    assert.match(ewbViewSrc, /<fieldset\s+disabled=\{!/);
    assert.match(apiViewSrc, /<fieldset\s+disabled=\{!/);
    assert.match(printDesignerSrc, /Form GST EWB-01/);

    // Save real-looking secrets
    const saved = vault.saveChatbotConfig({
      enabled: true,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'AIzaSySUPERSECRETKEY9988',
    });
    assert.equal(saved.aiChatbot.enabled, true);
    assert.equal(saved.aiChatbot.hasApiKey, true);
    assert.equal(saved.aiChatbot.maskedApiKey, '••••9988');
    // Raw secret must NEVER appear in sanitized config
    assert.equal(JSON.stringify(saved).includes('SUPERSECRETKEY'), false);

    // File on disk must NOT contain plaintext secret
    const rawOnDisk = fs.readFileSync(vaultPath, 'utf8');
    assert.equal(rawOnDisk.includes('SUPERSECRETKEY'), false);

    // Saving with blank/masked apiKey preserves the existing secret
    vault.saveChatbotConfig({ apiKey: '' });
    assert.equal(vault.readInternal().config.aiChatbot.apiKey, 'AIzaSySUPERSECRETKEY9988');
    vault.saveChatbotConfig({ apiKey: '••••9988' });
    assert.equal(vault.readInternal().config.aiChatbot.apiKey, 'AIzaSySUPERSECRETKEY9988');

    // Snapshot ciphertext bytes right before simulating locked OS keychain
    const latestOnDisk = fs.readFileSync(vaultPath, 'utf8');

    // Simulated OS keychain locked error must return VAULT_LOCKED and PRESERVE file bytes!
    const lockedVault = new ApiVaultService({
      vaultPath,
      cipher: {
        backend: 'os_keychain',
        encryptString: (s) => s,
        decryptString: () => {
          throw new Error('Keyring locked');
        },
      },
    });
    const lockedCfg = lockedVault.getSanitizedConfig();
    assert.equal(lockedCfg.status, 'VAULT_LOCKED');
    assert.equal(fs.existsSync(vaultPath), true);
    assert.equal(fs.readFileSync(vaultPath, 'utf8'), latestOnDisk);
    assert.throws(() => lockedVault.saveChatbotConfig({ enabled: false }), /VAULT_LOCKED|locked/i);

    // Clear removes secret and disables module
    const cleared = vault.clearChatbotSecrets();
    assert.equal(cleared.aiChatbot.enabled, false);
    assert.equal(cleared.aiChatbot.hasApiKey, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EWayBillApiService enforces DISABLED guard, 6-hour token cache, 401 refresh, duplicate & local rule blocks', async () => {
  const dir = mkTempDir('bgs-ewb-api-');
  try {
    const vault = new ApiVaultService({
      vaultPath: path.join(dir, 'api-vault.enc.json'),
      cipher: createLocalAesCipher('test-ewb-seed'),
    });

    let httpCalls = 0;
    const svcDisabled = new EWayBillApiService({
      vault,
      fetchImpl: async () => {
        httpCalls++;
        return makeMockResponse(200, {});
      },
    });
    const disRes = await svcDisabled.testConnection();
    assert.equal(disRes.success, false);
    assert.equal(disRes.code, 'DISABLED');
    assert.equal(httpCalls, 0);

    // Enable with test credentials (both master featureEnabled and direct API enabled)
    vault.saveEWayBillConfig({
      featureEnabled: true,
      enabled: true,
      provider: 'whitebooks',
      environment: 'sandbox',
      baseUrl: 'https://mock.gsp.local/ewaybillapi/v1.03',
      gstin: '29AKTPD1198F1ZT',
      clientId: 'cid-1',
      clientSecret: 'csec-1234',
      apiUsername: 'u1',
      apiPassword: 'p1',
    });

    const validInvoice = {
      txn_id: 101,
      txn_type: 1,
      txn_status: 3,
      txn_ref_number_char: 'INV-101',
      txn_date: '2026-12-30',
      txn_total_amount: 65000,
      transport_mode: 'Road',
      vehicle_number: 'KA23AB1234',
      transport_distance_km: 50,
      line_items: [
        { item_name: 'Rice', lineitem_hsn_sac_code: '1006', quantity: 10, priceperunit: 6190.48, lineitem_taxable_amount: 61904.76, lineitem_cgst_amount: 1547.62, lineitem_sgst_amount: 1547.62, unit_name: 'BAG' },
      ],
    };
    const company = { firm_name: 'SHOP', firm_gstin_number: '29AKTPD1198F1ZT', firm_address: 'Hukkeri', firm_pincode: '591309', firm_state: 'Karnataka' };
    const party = { name_name: 'BUYER', name_gstin_number: '29ABCDE1234F1Z5', address: 'Belgaum', pincode: '590001', state: 'Karnataka' };

    // Local blocks: cancelled & services-only must make 0 HTTP calls
    let authCalls = 0;
    let genCalls = 0;
    let force401Once = false;
    const svc = new EWayBillApiService({
      vault,
      fetchImpl: async (url) => {
        if (String(url).endsWith('/authenticate')) {
          authCalls++;
          return makeMockResponse(200, { data: { AuthToken: `tok-${authCalls}` } });
        }
        if (String(url).endsWith('/genewaybill')) {
          genCalls++;
          if (force401Once) {
            force401Once = false;
            return makeMockResponse(401, { message: 'Invalid Auth Token' });
          }
          return makeMockResponse(200, {
            data: { ewayBillNo: 141000123456, ewayBillDate: '30/12/2026 10:15:00', validUpto: '31/12/2026 23:59:59' },
          });
        }
        return makeMockResponse(404, {});
      },
    });

    const cancelledRes = await svc.generateLiveEWayBill({
      txnId: 102,
      invoice: { ...validInvoice, txn_id: 102, txn_status: 4 },
      company,
      party,
      persistEwb: () => {},
    });
    assert.equal(cancelledRes.code, 'VALIDATION_FAILED');
    assert.equal(authCalls, 0);

    const servicesRes = await svc.generateLiveEWayBill({
      txnId: 103,
      invoice: { ...validInvoice, txn_id: 103, line_items: [{ ...validInvoice.line_items[0], lineitem_hsn_sac_code: '998311' }] },
      company,
      party,
      persistEwb: () => {},
    });
    assert.equal(servicesRes.code, 'VALIDATION_FAILED');
    assert.equal(authCalls, 0);

    // Existing 12-digit EWB blocks duplicate generation
    const dupRes = await svc.generateLiveEWayBill({
      txnId: 104,
      invoice: { ...validInvoice, txn_id: 104, txn_eway_bill_number: '141000999999' },
      company,
      party,
      persistEwb: () => {},
    });
    assert.equal(dupRes.code, 'ALREADY_EXISTS');
    assert.equal(authCalls, 0);

    // First generate authenticates once and persists 12-digit EWB
    let persisted = null;
    const gen1 = await svc.generateLiveEWayBill({
      txnId: 101,
      invoice: validInvoice,
      company,
      party,
      persistEwb: (d) => { persisted = d; },
    });
    assert.equal(gen1.success, true);
    assert.equal(gen1.ewayBillNo, '141000123456');
    assert.equal(gen1.ewayBillDate, '2026-12-30');
    assert.equal(persisted.ewayBillNo, '141000123456');
    assert.equal(authCalls, 1);

    // Second generate reuses cached 6-hour token (authCalls stays 1)
    const gen2 = await svc.generateLiveEWayBill({
      txnId: 105,
      invoice: { ...validInvoice, txn_id: 105 },
      company,
      party,
      persistEwb: () => {},
    });
    assert.equal(gen2.success, true);
    assert.equal(authCalls, 1);

    // On 401 expiry, auto-refreshes token ONCE and succeeds
    force401Once = true;
    const gen3 = await svc.generateLiveEWayBill({
      txnId: 106,
      invoice: { ...validInvoice, txn_id: 106 },
      company,
      party,
      persistEwb: () => {},
    });
    assert.equal(gen3.success, true);
    assert.equal(authCalls, 2);
    assert.ok(genCalls >= 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP Tool Registry & McpChatbotService enforce DISABLED, read-only tools, multi-provider loops & step cap', async () => {
  const dir = mkTempDir('bgs-chatbot-test-');
  let conn = null;
  try {
    const seeded = await seedInvoiceDb(dir);
    conn = seeded.conn;

    // Verify all 4 new read-only E-Way Bill MCP tools exist
    const toolNames = createBgsToolRegistry(conn, {
      getEWayBillApiStatus: () => ({ enabled: false }),
    }).map((t) => t.name);
    assert.ok(toolNames.includes('get_eway_bill_status'));
    assert.ok(toolNames.includes('list_pending_eway_bills'));
    assert.ok(toolNames.includes('validate_invoice_eway_bill'));
    assert.ok(toolNames.includes('build_invoice_eway_bill_json'));

    const vault = new ApiVaultService({
      vaultPath: path.join(dir, 'api-vault.enc.json'),
      cipher: createLocalAesCipher('test-chat-seed'),
    });

    // Disabled guard -> 0 HTTP calls
    let calls = 0;
    const botDisabled = new McpChatbotService({
      vault,
      fetchImpl: async () => {
        calls++;
        return makeMockResponse(200, {});
      },
    });
    const disRes = await botDisabled.sendMessage({
      db: conn,
      messages: [{ role: 'user', content: 'Hi' }],
    });
    assert.equal(disRes.success, false);
    assert.equal(disRes.code, 'DISABLED');
    assert.equal(calls, 0);

    // 1. Gemini provider tool-call round-trip executing list_pending_eway_bills
    vault.saveChatbotConfig({ enabled: true, provider: 'gemini', model: 'gemini-2.5-flash', apiKey: 'g-key-1234', maxToolSteps: 4 });
    let gemStep = 0;
    const gemBot = new McpChatbotService({
      vault,
      fetchImpl: async () => {
        gemStep++;
        if (gemStep === 1) {
          return makeMockResponse(200, {
            candidates: [{ content: { parts: [{ functionCall: { name: 'list_pending_eway_bills', args: { minAmount: 50000 } } }] } }],
          });
        }
        return makeMockResponse(200, {
          candidates: [{ content: { parts: [{ text: 'Found 1 pending E-Way Bill: INV-5001 (₹65,000).' }] } }],
        });
      },
    });
    const gemRes = await gemBot.sendMessage({
      db: conn,
      messages: [{ role: 'user', content: 'Show >50k bills pending E-Way Bill' }],
    });
    assert.equal(gemRes.success, true);
    assert.match(gemRes.reply, /INV-5001/);
    assert.equal(gemRes.toolsUsed[0].name, 'list_pending_eway_bills');

    // 2. OpenAI/Ollama provider rejects unknown/non-allowlisted tool call cleanly
    vault.saveChatbotConfig({ enabled: true, provider: 'ollama', model: 'llama3.2', baseUrl: 'http://127.0.0.1:11434/v1', maxToolSteps: 3 });
    let oaStep = 0;
    const oaBot = new McpChatbotService({
      vault,
      fetchImpl: async () => {
        oaStep++;
        if (oaStep === 1) {
          return makeMockResponse(200, {
            choices: [{ message: { role: 'assistant', tool_calls: [{ id: 'tc1', function: { name: 'drop_all_tables', arguments: '{}' } }] } }],
          });
        }
        return makeMockResponse(200, {
          choices: [{ message: { role: 'assistant', content: 'Action blocked by read-only MCP guard.' } }],
        });
      },
    });
    const oaRes = await oaBot.sendMessage({
      db: conn,
      messages: [{ role: 'user', content: 'Delete everything' }],
    });
    assert.equal(oaRes.success, true);
    assert.equal(oaRes.toolsUsed[0].isError, true);
    assert.match(oaRes.toolsUsed[0].summary, /Blocked non-allowlisted/);

    // 3. Anthropic provider enforces maxToolSteps cap
    vault.saveChatbotConfig({ enabled: true, provider: 'anthropic', model: 'claude-sonnet-4-5', apiKey: 'sk-ant-5678', maxToolSteps: 2 });
    const antBot = new McpChatbotService({
      vault,
      fetchImpl: async () =>
        makeMockResponse(200, {
          content: [{ type: 'tool_use', id: 'tu1', name: 'get_eway_bill_status', input: {} }],
        }),
    });
    const antRes = await antBot.sendMessage({
      db: conn,
      messages: [{ role: 'user', content: 'loop forever' }],
    });
    assert.equal(antRes.success, false);
    assert.equal(antRes.code, 'STEP_LIMIT');
    assert.equal(antRes.toolsUsed.length, 2);

    // 4. Clean 401 error translation
    const authFailBot = new McpChatbotService({
      vault,
      fetchImpl: async () => makeMockResponse(401, { error: 'Unauthorized' }),
    });
    const failRes = await authFailBot.sendMessage({
      db: conn,
      messages: [{ role: 'user', content: 'hi' }],
    });
    assert.equal(failRes.success, false);
    assert.equal(failRes.code, 'PROVIDER_ERROR');
    assert.match(failRes.error, /Invalid API key/i);
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore if not open
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Pure-Node boundary: zero static electron imports in BYOK vault, EWB API, chatbot & MCP tool registry', () => {
  const files = [
    'electron/services/api-vault.service.ts',
    'electron/services/eway-bill-api.service.ts',
    'electron/services/mcp-chatbot.service.ts',
    'electron/services/eway-bill.service.ts',
    'electron/mcp/tool-registry.ts',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.equal(
      /from\s+['"]electron['"]|require\(\s*['"]electron['"]\s*\)/.test(src),
      false,
      `${rel} must remain 100% pure-Node with zero electron imports`
    );
  }
});

test('Edge-case hardening: base URL SSRF guard, atomic vault write, cross-company GSTIN block, 502 HTML, parallel tools, RO isolation & AbortSignal', async () => {
  const dir = mkTempDir('bgs-hardening-');
  let writeConn = null;
  try {
    // 1. Base URL SSRF & normalization guard
    assert.throws(() => validateAndNormalizeBaseUrl('file:///etc/passwd'), /unsupported URL scheme/i);
    assert.throws(() => validateAndNormalizeBaseUrl('http://169.254.169.254/latest/meta-data'), /metadata host/i);
    assert.throws(() => validateAndNormalizeBaseUrl('http://evil.example.com/v1'), /Insecure http/i);
    assert.equal(validateAndNormalizeBaseUrl('http://127.0.0.1:11434/', { ensureOllamaV1: true }), 'http://127.0.0.1:11434/v1');
    assert.equal(validateAndNormalizeBaseUrl('https://api.openai.com/v1///'), 'https://api.openai.com/v1');

    // 2. Atomic vault write leaves 0 .tmp files
    const vaultPath = path.join(dir, 'api-vault.enc.json');
    const vault = new ApiVaultService({ vaultPath, cipher: createLocalAesCipher('harden-seed') });
    vault.saveEWayBillConfig({
      featureEnabled: true,
      enabled: true,
      provider: 'whitebooks',
      environment: 'sandbox',
      baseUrl: 'https://mock.gsp.local/ewaybillapi/v1.03/',
      gstin: '29AKTPD1198F1ZT',
      clientId: 'cid',
      clientSecret: 'csec',
      apiUsername: 'u1',
      apiPassword: 'p1',
    });
    const leftoverTmp = fs.readdirSync(dir).filter((f) => f.includes('.tmp'));
    assert.equal(leftoverTmp.length, 0);

    // 3. Cross-company GSTIN mismatch hard-blocks before ANY HTTP call
    let ewbHttpCalls = 0;
    const ewbSvc = new EWayBillApiService({
      vault,
      fetchImpl: async () => {
        ewbHttpCalls++;
        return makeMockResponse(502, '<html><body>502 Bad Gateway</body></html>');
      },
    });
    const mismatchGen = await ewbSvc.generateLiveEWayBill({
      txnId: 901,
      invoice: { txn_id: 901, txn_type: 1, txn_status: 3, txn_ref_number_char: 'INV-901', txn_date: '2026-12-30', txn_total_amount: 65000, transport_mode: 'Road', vehicle_number: 'KA23AB1234', transport_distance_km: 50, line_items: [{ item_name: 'Rice', lineitem_hsn_sac_code: '1006', quantity: 10, priceperunit: 6190.48, lineitem_taxable_amount: 61904.76, lineitem_cgst_amount: 1547.62, lineitem_sgst_amount: 1547.62 }] },
      company: { firm_name: 'OTHER CO', firm_gstin_number: '27ABCDE1234F1Z5', firm_address: 'Pune', firm_pincode: '411001', firm_state: 'Maharashtra' },
      party: { name_name: 'B', name_gstin_number: '27FGHIJ5678K1Z2', address: 'Mumbai', pincode: '400001', state: 'Maharashtra' },
      persistEwb: () => {},
    });
    assert.equal(mismatchGen.code, 'GSTIN_MISMATCH');
    assert.equal(ewbHttpCalls, 0);

    const mismatchCancel = await ewbSvc.cancelLiveEWayBill({
      txnId: 901,
      ewayBillNo: '141000123456',
      companyGstin: '27ABCDE1234F1Z5',
      cancelRsnCode: 2,
      cancelRmrk: 'test',
      clearPersistedEwb: () => {},
    });
    assert.equal(mismatchCancel.code, 'GSTIN_MISMATCH');
    assert.equal(ewbHttpCalls, 0);

    // 4. Non-JSON 502 HTML page returns clean error (no SyntaxError)
    const html502 = await ewbSvc.testConnection();
    assert.equal(html502.success, false);
    assert.match(html502.error, /502.*non-JSON/i);

    // 5. Short-lived RO SQLite isolation + parallel 2-tool turn + AbortSignal
    const seeded = await seedInvoiceDb(dir);
    writeConn = seeded.conn;
    const { SQLiteConnection } = require('../dist-electron/electron/db/connection');
    const openReadOnlyDb = async () => {
      const ro = await SQLiteConnection.open(seeded.dbPath, { readonly: true });
      ro.exec('PRAGMA query_only = ON;');
      return ro;
    };

    vault.saveChatbotConfig({
      enabled: true,
      provider: 'ollama',
      model: 'llama3.2',
      baseUrl: 'http://127.0.0.1:11434/',
      maxToolSteps: 4,
    });
    assert.equal(vault.readInternal().config.aiChatbot.baseUrl, 'http://127.0.0.1:11434/v1');

    let step = 0;
    let botHttpCalls = 0;
    const bot = new McpChatbotService({
      vault,
      fetchImpl: async () => {
        botHttpCalls++;
        step++;
        if (step === 1) {
          return makeMockResponse(200, {
            choices: [{
              message: {
                role: 'assistant',
                tool_calls: [
                  { id: 't1', function: { name: 'get_eway_bill_status', arguments: '{}' } },
                  { id: 't2', function: { name: 'list_pending_eway_bills', arguments: '{"minAmount":50000}' } },
                ],
              },
            }],
          });
        }
        return makeMockResponse(200, { choices: [{ message: { role: 'assistant', content: 'Parallel OK.' } }] });
      },
    });
    const parallelRes = await bot.sendMessage({
      openReadOnlyDb,
      messages: [{ role: 'user', content: 'status and pending?' }],
    });
    assert.equal(parallelRes.success, true);
    assert.equal(parallelRes.toolsUsed.length, 2);

    // Shared write DB must STILL have PRAGMA query_only = 0!
    const qo = writeConn.prepare('PRAGMA query_only').get();
    assert.equal(Number(qo?.query_only ?? 0), 0);

    // Pre-aborted AbortSignal makes 0 HTTP calls
    const aborted = new AbortController();
    aborted.abort();
    const beforeCalls = botHttpCalls;
    const abortRes = await bot.sendMessage({
      openReadOnlyDb,
      messages: [{ role: 'user', content: 'cancel me' }],
      signal: aborted.signal,
    });
    assert.equal(abortRes.code, 'ABORTED');
    assert.equal(botHttpCalls, beforeCalls);

    // Chatbot non-JSON 502 HTML handling
    const bot502 = new McpChatbotService({
      vault,
      fetchImpl: async () => makeMockResponse(502, '<!DOCTYPE html><html>Bad Gateway</html>'),
    });
    const res502 = await bot502.sendMessage({
      openReadOnlyDb,
      messages: [{ role: 'user', content: 'hello' }],
    });
    assert.equal(res502.success, false);
    assert.match(res502.error, /502.*non-JSON/i);

    // 6. Zero dangerouslySetInnerHTML in McpChatbotDrawer.tsx
    const drawerSrc = fs.readFileSync(path.join(__dirname, '../src/components/ai/McpChatbotDrawer.tsx'), 'utf8');
    assert.equal(drawerSrc.includes('dangerouslySetInnerHTML'), false);
  } finally {
    try {
      closeActiveDatabase();
    } catch {
      // ignore
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('UI hygiene: ToggleSwitch used, split E-Way Bill vs API Settings, no EWB filter tag & no duplicate print in 3-dot menus', () => {
  const apiView = fs.readFileSync(path.join(__dirname, '../src/features/settings/ApiSettingsView.tsx'), 'utf8');
  const ewbView = fs.readFileSync(path.join(__dirname, '../src/features/settings/EWayBillSettingsView.tsx'), 'utf8');
  const registry = fs.readFileSync(path.join(__dirname, '../src/features/settings/settings-registry.ts'), 'utf8');
  const salesList = fs.readFileSync(path.join(__dirname, '../src/features/sales/SalesListView.tsx'), 'utf8');

  assert.equal(apiView.includes('<ToggleSwitch'), true);
  assert.equal(ewbView.includes('<ToggleSwitch'), true);
  assert.equal(apiView.includes('type="checkbox"'), false);
  assert.equal(ewbView.includes('type="checkbox"'), false);
  assert.equal(registry.includes("label: 'E-Way Bill'"), true);
  assert.equal(registry.includes("label: 'API Settings'"), true);

  // EWB Pending filter pill permanently removed
  assert.equal(salesList.includes('EWB Pending'), false);
  assert.equal(salesList.includes('ewbPendingOnly'), false);

  // 3-dot menu has ZERO duplicate print / copy / E-Way Bill items (kept inside 🖨️ ▾ button)
  assert.equal(salesList.includes('Print 1 Copy (Original)'), false);
  assert.equal(salesList.includes('Print 3 Copies (Orig + Dup + Tri)'), false);
  assert.equal(salesList.includes('Custom Copies / Multi-Copy PDF...'), false);
  assert.equal(salesList.includes('Thermal Receipt'), true);
  assert.equal(salesList.includes('All 3 GST Copies'), true);
  assert.equal(salesList.includes('Custom Copies...'), true);
});
