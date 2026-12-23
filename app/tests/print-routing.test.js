const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_MODULE_ROUTING,
  DEFAULT_PRINT_CONFIG,
  resolvePrintRouteForModule,
} = require('../dist-electron/src/types/print');

test('default print routing sends sale & pos to thermal and others to normal', () => {
  assert.equal(DEFAULT_MODULE_ROUTING.sale, 'thermal');
  assert.equal(DEFAULT_MODULE_ROUTING.pos, 'thermal');
  assert.equal(DEFAULT_MODULE_ROUTING.purchase, 'normal');
  assert.equal(DEFAULT_MODULE_ROUTING.reports, 'normal');
  assert.equal(DEFAULT_MODULE_ROUTING.accounting, 'normal');
  assert.equal(DEFAULT_MODULE_ROUTING.analytics, 'normal');

  const saleRoute = resolvePrintRouteForModule(DEFAULT_PRINT_CONFIG, 'sale');
  assert.equal(saleRoute.mode, 'thermal');
  assert.equal(saleRoute.isThermal, true);

  const reportRoute = resolvePrintRouteForModule(DEFAULT_PRINT_CONFIG, 'reports');
  assert.equal(reportRoute.mode, 'normal');
  assert.equal(reportRoute.isThermal, false);
});

test('custom user overrides in moduleRouting resolve to configured printer & paper size', () => {
  const customCfg = {
    ...DEFAULT_PRINT_CONFIG,
    defaultRegularPrinter: 'HP LaserJet A4',
    thermalPrinterName: 'EPSON TM-T82',
    paperSize: 'A5',
    thermalPageSize: '2inch',
    moduleRouting: {
      ...DEFAULT_MODULE_ROUTING,
      sale: 'normal',
      reports: 'thermal',
    },
  };

  const saleRoute = resolvePrintRouteForModule(customCfg, 'sale');
  assert.equal(saleRoute.mode, 'normal');
  assert.equal(saleRoute.deviceName, 'HP LaserJet A4');
  assert.equal(saleRoute.paperSize, 'A5');

  const reportRoute = resolvePrintRouteForModule(customCfg, 'reports');
  assert.equal(reportRoute.mode, 'thermal');
  assert.equal(reportRoute.deviceName, 'EPSON TM-T82');
  assert.equal(reportRoute.paperSize, '2inch');
});
