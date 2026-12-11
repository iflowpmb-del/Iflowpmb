'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, owner, client, item, employee, pause } = require('./browser-fixture');

async function open(t, render = true) {
  const a = await makeApp();
  t.after(() => {
    a.close();
    assert.deepEqual(a.problems, []);
  });
  if (render) {
    a.render();
    a.refresh();
  }
  return a;
}

test('La reserva manual aplica la seña una vez y se puede cobrar y anular desde la pantalla', async (t) => {
  const a = await open(t);
  a.ui.switchTab('ventas');
  a.ui.switchSubTab('ventas', 'reservas');
  await a.click('#add-reservation-btn');
  a.type('#reservation-custom-client-name', "María O'Brien");
  a.type('.payment-input-reservation[data-payment="usd"]', 100);
  a.type('#reservation-stock-search-input', 'iPhone');
  await a.click('.reservation-stock-result');
  await a.click('button[form="reservation-form"]');
  a.refresh();
  assert.equal(a.get('capital/summary').usd, 2100);
  await a.click('.finalize-sale-from-reservation-btn');
  assert.equal(a.state.appState.sale.selectedClient.name, "María O'Brien");
  assert.match(a.value('#sale-summary'), /A cobrar al entregarUS\$\s*400/);
  a.type('#sale-form [data-payment="usd"]', 300);
  await a.click('#sale-form button[type=submit]');
  a.refresh();
  assert.equal(a.get('capital/summary').clientDebt, 100);
  assert.equal(a.get('capital/summary').usd, 2400);
  assert.equal(a.docs('stock').length, 0);
  await a.click('.settle-client-debt-btn');
  a.type('#payment-form-modal [data-wallet="mp"]', 60000);
  await a.click('[form="payment-form-modal"][type=submit]');
  a.refresh();
  assert.equal(a.get('capital/summary').clientDebt, 40);
  await a.click('.delete-sale-btn');
  await a.click('#confirm-ok');
  a.refresh();
  assert.equal(a.get('capital/summary').usd, 2000);
  assert.equal(a.get('capital/summary').mp, 50000);
  assert.equal(a.get('capital/summary').clientDebt, 0);
  assert.equal(a.docs('stock')[0].serialNumber, item.serialNumber);
});

test('El ingreso parcial refleja el costo por unidad, proveedor, caja y reversión del lote', async (t) => {
  const a = await open(t);
  a.ui.switchTab('inventario');
  a.ui.switchSubTab('inventario', 'registrar');
  a.type('#attr_model_reg', 'iPhone 13', 'change');
  a.type('#stock-serial-reg', 'IMEI-A,IMEI-B');
  a.type('#stock-quantity-reg', 2);
  a.type('#stock-cost-reg', 400);
  a.type('#stock-price-reg', 500);
  a.type('#stock-finance-fee-reg', 5);
  a.type('#stock-entry-mode', 'mixed', 'change');
  a.type('#purchase-provider', "O'Brien");
  a.type('#purchase-usd', 500);
  assert.match(a.value('#purchase-summary'), /800.*500.*300/);
  assert.equal(a.$('#stock-form-register').checkValidity(), true);
  await a.click('#stock-form-register button[type=submit]');
  a.refresh();
  assert.equal(a.get('capital/summary').debt, 300);
  assert.equal(a.get('capital/summary').usd, 1500);
  assert.equal(a.docs('debts')[0].debtorName, "O'Brien");
  assert.equal(a.docs('stock').length, 3);
  const row = a.docs('stock').find((s) => s.serialNumber === 'IMEI-B');
  assert.equal(row.financeFeePercent, 5);
  await a.click('.edit-stock-btn[data-id="' + row.id + '"]');
  await a.click('.void-purchase-btn');
  await a.click('#confirm-ok');
  a.refresh();
  assert.equal(a.docs('stock').length, 1);
  assert.equal(a.get('capital/summary').usd, 2000);
  assert.equal(a.get('capital/summary').debt, 0);
});

test('Precio, descuento, costo financiero y vuelto coinciden con el asiento', async (t) => {
  const a = await open(t);
  a.ui.switchTab('ventas');
  a.type('#client-search-input-sale', 'Cliente');
  await a.click('.client-result-item');
  a.type('#stock-search-input-sale', 'iPhone');
  await a.click('.stock-result-item');
  a.type('.sale-item-price', 520);
  a.type('#sale-discount-input', 20);
  a.type('#finance-fee-percent', 2);
  a.type('#sale-form [data-payment="usd"]', 530);
  a.type('#change-source-selector', 'mp', 'change');
  assert.match(a.value('#sale-summary'), /Vuelto a entregarUS\$\s*30/);
  await a.click('#sale-form button[type=submit]');
  assert.equal(a.docs('sales')[0].total, 500);
  assert.equal(a.get('capital/summary').usd, 2520);
  assert.equal(a.get('capital/summary').mp, 20000);
  assert.equal(a.docs('sales')[0].change.mp, 30000);
});

test('El acceso de ventas espera la sincronización y se cierra si revocan el permiso', async (t) => {
  const a = await open(t, false);
  const login = a.login(employee);
  await pause();
  assert.equal(a.state.appState.isDataLoading, true);
  const updates = [...a.listeners];
  for (const [path, callback] of updates) {
    await callback({ data: () => (path.includes('users/emp/') ? employee : owner), docs: [] });
  }
  await login;
  assert.equal(a.state.appState.isDataLoading, false);
  assert.deepEqual(
    a
      .$$('.main-tab-btn')
      .filter((b) => b.style.display !== 'none')
      .map((b) => b.dataset.section),
    ['ventas'],
  );
  assert.ok(!updates.some(([path]) => path.includes('capital') || path.endsWith('/stock')));
  const [, profileChanged] = updates.find(([path]) => path === 'users/emp/profile/main');
  await profileChanged({ data: () => ({ ...employee, status: 'disabled' }) });
  assert.ok(a.calls.some((c) => c.kind === 'signOut'));
});

test('Descartar la confirmación de deuda mantiene el carrito y la caja', async (t) => {
  const a = await open(t);
  a.state.setState({ sale: { selectedClient: client, items: [{ ...item, salePrice: 500 }] } });
  a.w.confirm = () => false;
  await a.click('#sale-form button[type=submit]');
  assert.equal(a.docs('sales').length, 0);
  assert.equal(a.state.appState.sale.items.length, 1);
  assert.equal(a.get('capital/summary').usd, 2000);
});

test('La garantía vence según la fecha argentina y el último día sigue vigente', async (t) => {
  const a = await open(t, false);
  const rules = a.mod('business');
  const receipt = { saleDate: '2026-12-11', warrantyDays: 30 };
  assert.equal(rules.warranty(receipt, '2026-12-11').diffDays, 30);
  assert.equal(rules.warranty(receipt, '2027-01-10').diffDays, 0);
  assert.equal(rules.warranty(receipt, '2027-01-11').diffDays, -1);
  assert.equal(rules.localDay(new Date('2026-12-12T01:30:00Z')), '2026-12-11');
  assert.equal(rules.money(10.075), 10.08);
  assert.equal(rules.money(-10.075), -10.08);
});
