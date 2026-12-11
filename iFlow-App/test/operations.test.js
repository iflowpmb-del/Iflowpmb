'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { recordOperation } = require('../functions/operations');
const { MemoryDb } = require('./memory-db');

let emulator;
if (process.env.FIRESTORE_EMULATOR_HOST) {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST, /^(localhost|127\.0\.0\.1):\d+$/);
  const fromFunctions = createRequire(require.resolve('../functions/index.js'));
  const { initializeApp, deleteApp } = fromFunctions('firebase-admin/app');
  const app = initializeApp({ projectId: 'demo-iflow' });
  emulator = fromFunctions('firebase-admin/firestore').getFirestore(app);
  after(() => deleteApp(app));
}

const phone = {
  model: 'iPhone 13',
  category: 'iPhone',
  serialNumber: 'a1',
  phoneCost: 400,
  suggestedSalePrice: 500,
  quantity: 1,
};
const sale = {
  clientId: 'client',
  items: [{ id: 'i', revision: 0, salePrice: 500 }],
  payment: { usd: 500 },
  commissionUSD: 0,
  financeFeePercent: 0,
  debtUSD: 0,
  changeUSD: 0,
  warrantyDays: 90,
  saleDate: '2026-12-11',
};

async function fixture(records = {}) {
  const owner = randomUUID();
  const base = 'users/' + owner + '/';
  const db = emulator || new MemoryDb();
  const read = (path) => db.runTransaction(async (tx) => (await tx.get(db.doc(base + path))).data());
  const seed = (path, row) => db.runTransaction(async (tx) => tx.set(db.doc(path), row));
  const values = {
    'profile/main': { role: 'admin', subscriptionStatus: 'active' },
    'clients/client': { name: 'Cliente de prueba' },
    'salespeople/person': { name: 'Vendedor' },
    'capital/summary': { usd: 2000, ars: 0, mp: 0, usdt: 0 },
    ...records,
  };
  for (const [path, row] of Object.entries(values)) await seed(base + path, row);
  const op = (type, data, uid = owner) =>
    recordOperation(db, uid, { type, rate: 1000, id: randomUUID(), ...data });
  const balances = async (...expected) => {
    const row = await read('capital/summary');
    assert.deepEqual(
      ['usd', 'mp', 'stockUSD', 'debt', 'clientDebt', 'depositsUSD'].map((k) => row[k]),
      expected,
    );
  };
  return { db, read, op, balances, seed, owner };
}

test('Compra parcial de dos equipos, seña, canje, comisión, deuda, cobros y anulación', async () => {
  const { op, read, balances } = await fixture();
  const purchase = await op('receiveStock', {
    mode: 'mixed',
    provider: 'Mayorista',
    item: { ...phone, quantity: 2, serialNumber: 'a1, b2' },
    payment: { usd: 500 },
  });
  const [i, j] = (await read('purchases/' + purchase.id)).stockIds;
  assert.equal((await read('stock/' + i)).serialNumber, 'A1');
  assert.equal((await read('stock/' + j)).serialNumber, 'B2');
  await balances(1500, 0, 800, 300, 0, 0);
  await op('settleProviderDebt', { targetId: purchase.id, payment: { usd: 300 } });
  const reservation = await op('reserve', { clientId: 'client', itemId: i, payment: { usd: 100 } });
  await balances(1300, 0, 800, 0, 0, 100);
  assert.equal((await read('capital_history/' + reservation.id)).totalCapital, 2000);
  const { id } = await op('sale', {
    ...sale,
    items: [{ id: i, revision: 1, salePrice: 500 }],
    reservationId: reservation.id,
    salespersonId: 'person',
    commissionUSD: 20,
    financeFeePercent: 2,
    costWallet: 'usd',
    tradeIn: { ...phone, serialNumber: 'c3', phoneCost: 150 },
    payment: { mp: 150000 },
    debtUSD: 100,
  });
  await balances(1270, 150000, 550, 0, 100, 0);
  const trade = (await read('sales/' + id)).tradeStockId;
  assert.equal((await read('stock/' + trade)).serialNumber, 'C3');
  assert.equal((await read('capital_history/' + id)).totalCapital, 2070);
  assert.equal(await read('stock/' + i), undefined);
  await assert.rejects(op('cancelReservation', { targetId: reservation.id }), /procesó/);
  await op('settleClientDebt', { targetId: id, payment: { usd: 60 } });
  await op('settleClientDebt', { targetId: id, payment: { mp: 40000 } });
  await balances(1330, 190000, 550, 0, 0, 0);
  await op('voidSale', { targetId: id, rate: 1500 });
  await balances(1200, 0, 800, 0, 0, 0);
  assert.equal((await read('stock/' + i)).status, 'disponible');
  assert.equal(await read('stock/' + trade), undefined);
  assert.equal((await read('sales/' + id)).status, 'reverted');
  await assert.rejects(op('voidSale', { targetId: id }), /anulada/);
});

test('Un mismo envío repetido tiene un único efecto y no acepta datos distintos', async () => {
  const { op, balances } = await fixture();
  const data = { id: randomUUID(), mode: 'paid', payment: { usd: 400 }, item: phone };
  await Promise.all([op('receiveStock', data), op('receiveStock', data)]);
  await op('receiveStock', data);
  await balances(1600, 0, 400, 0, 0, 0);
  await assert.rejects(op('receiveStock', { ...data, mode: 'credit' }), /otros datos/);
});

test('Dos ventas y dos cobros concurrentes no duplican el stock ni el cobro', async () => {
  const { db, op, balances } = await fixture({ 'stock/i': phone });
  const sell = () => op('sale', { ...sale, debtUSD: 100, payment: { usd: 400 } });
  const results = await Promise.allSettled([sell(), sell()]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  const targetId = results.find((x) => x.status === 'fulfilled').value.id;
  const collect = () => op('settleClientDebt', { targetId, payment: { usd: 60 } });
  const payments = await Promise.allSettled([collect(), collect()]);
  assert.equal(payments.filter((x) => x.status === 'fulfilled').length, 1);
  await balances(2460, 0, 0, 0, 40, 0);
  if (!emulator) assert.ok(db.retries >= 2);
});

test('Rechaza IMEI repetido, cantidad incompleta y compras sin fondos sin escrituras parciales', async () => {
  const { op, read } = await fixture({ 'stock/i': phone });
  const buy = (serialNumber, id = randomUUID()) =>
    op('receiveStock', {
      mode: 'paid',
      id,
      payment: { usd: 2400 },
      item: { ...phone, serialNumber, quantity: 6 },
    });
  await assert.rejects(buy('1,2,3,4,5,a1'), /en stock/);
  await assert.rejects(buy('1,2,3,4,5,5'), /repetidos/);
  await assert.rejects(buy('1'), /por unidad/);
  const id = randomUUID();
  await assert.rejects(buy('1,2,3,4,5,6', id), /insuficiente/);
  assert.equal(await read('purchases/' + id), undefined);
  assert.equal(await read('capital_history/' + id), undefined);
  assert.equal((await read('capital/summary')).ledgerVersion, undefined);
});

test('Una reserva a nombre manual genera cliente y devuelve la seña en su moneda al cancelar', async () => {
  const { op, read, balances } = await fixture({ 'stock/i': phone });
  const { id } = await op('reserve', { customerName: 'Ana', itemId: 'i', payment: { mp: 50000 } });
  const row = await read('reservations/' + id);
  assert.equal((await read('clients/' + row.clientId)).name, 'Ana');
  await assert.rejects(op('sale', sale), /disponibilidad/);
  await assert.rejects(op('sale', { ...sale, reservationId: id }), /otro cliente/);
  await op('cancelReservation', { targetId: id, rate: 1250 });
  await balances(2000, 0, 400, 0, 0, 0);
  await assert.rejects(op('sale', sale), /seleccionarlo/);
});

test('Encargo con costo, descuento, vuelto en otra moneda y devolución', async () => {
  const { op, read, balances } = await fixture();
  const { id } = await op('reserve', { clientId: 'client', item: phone, payment: { mp: 100000 } });
  const payload = {
    ...sale,
    reservationId: id,
    items: [{ isCustomItem: true, phoneCost: 400, salePrice: 520 }],
    discount: 20,
    payment: { usd: 420 },
    changeUSD: 20,
    changeWallet: 'mp',
    costWallet: 'usd',
  };
  const result = await op('sale', payload);
  await balances(2020, 80000, 0, 0, 0, 0);
  assert.equal((await read('capital_history/' + result.id)).totalCapital, 2100);
  await op('voidSale', { targetId: result.id });
  await balances(2000, 0, 0, 0, 0, 0);
});

test('Ajusta solamente la caja indicada y rechaza un saldo desactualizado', async () => {
  const { op, balances } = await fixture();
  const adjust = { balances: { mp: 10000 }, previous: { mp: 0 }, reason: 'Arqueo' };
  await op('adjust', adjust);
  await assert.rejects(op('adjust', adjust), /saldo cambió/);
  await balances(2000, 10000, 0, 0, 0, 0);
});

test('El empleado opera para su negocio y se respetan permisos y baja', async () => {
  const { op, seed, owner, balances } = await fixture({ 'stock/i': phone });
  const staff = randomUUID();
  const profile = { role: 'employee', adminId: owner, permissions: { canAccessSales: true } };
  await seed('users/' + staff + '/profile/main', profile);
  await assert.rejects(op('adjust', {}, staff), /permiso/);
  await op('sale', sale, staff);
  await balances(2500, 0, 0, 0, 0, 0);
  await seed('users/' + staff + '/profile/main', { ...profile, status: 'disabled' });
  await assert.rejects(op('sale', sale, staff), /deshabilitado/);
});

test('Gastos diarios y fijos con pago parcial, límite mensual y anulación', async () => {
  const { op, balances } = await fixture({
    'fixed_expenses/rent': { description: 'Alquiler', amount: 150000, currency: 'ARS' },
  });
  const pay = (usd, rate = 1000) => op('payFixedExpense', { targetId: 'rent', payment: { usd }, rate });
  await pay(50);
  const { id } = await pay(80, 1250);
  await assert.rejects(pay(1), /saldo/);
  await op('voidExpense', { targetId: id });
  await pay(100);
  const daily = await op('payDailyExpense', {
    payment: { usd: 14.55 },
    expense: {
      originalAmount: 14.55,
      originalCurrency: 'USD',
      description: 'Envío',
      date: '2026-12-10',
    },
  });
  await op('voidExpense', { targetId: daily.id });
  await assert.rejects(op('voidExpense', { targetId: daily.id }), /anulado/);
  await balances(1850, 0, 0, 0, 0, 0);
});

test('Mantiene deudas previas, protege pagos asociados y no permite sobrepagos', async () => {
  const { op, balances } = await fixture({
    'sales/legacy': {
      total: 500,
      tradeInValueUSD: 100,
      debtSettled: 10,
      paymentBreakdownUSD: { usd: 300, clientDebt: 100 },
      customerName: 'Ana',
    },
    'debts/legacy': { status: 'pendiente', amount: 30, debtorName: 'Proveedor' },
  });
  const { id } = await op('createDebt', { debtorName: 'Mayorista', amount: 100 });
  await balances(2000, 0, 0, 130, 90, 0);
  await op('editDebt', { targetId: id, revision: 1, amount: 150, debtorName: 'Mayorista' });
  await op('settleProviderDebt', { targetId: id, payment: { usd: 20 } });
  await assert.rejects(op('voidDebt', { targetId: id, revision: 3 }), /pagos/);
  await assert.rejects(op('settleProviderDebt', { targetId: id, payment: { usd: 131 } }), /saldo/);
  await balances(1980, 0, 0, 160, 90, 0);
});

test('Los ingresos iniciales no mueven caja y los IMEI son obligatorios solo en equipos', async () => {
  const { op, balances } = await fixture();
  const receive = (item) => op('receiveStock', { mode: 'initial', item });
  await assert.rejects(receive({ ...phone, serialNumber: '' }), /IMEI/);
  await receive({
    ...phone,
    category: 'Accesorios',
    model: 'Cable',
    serialNumber: '',
    quantity: 3,
    phoneCost: 5,
  });
  await receive(phone);
  await balances(2000, 0, 415, 0, 0, 0);
});

test('Divide un lote previo por IMEI y mantiene el valor total hasta la venta', async () => {
  const lot = { ...phone, serialNumber: 'A, B', quantity: 2 };
  const { op, read, balances } = await fixture({ 'stock/i': lot });
  await assert.rejects(op('sale', sale), /lote/);
  await op('editStock', { targetId: 'i', revision: 0, item: lot });
  await balances(2000, 0, 800, 0, 0, 0);
  assert.equal((await read('stock/i')).serialNumber, 'A');
  assert.equal((await read('stock/i')).quantity, 1);
  await op('sale', { ...sale, items: [{ id: 'i', salePrice: 500, revision: 1 }] });
  await balances(2500, 0, 400, 0, 0, 0);
});

test('La anulación de un ingreso se bloquea cuando hubo pagos posteriores', async () => {
  const { op, balances } = await fixture();
  const { id } = await op('receiveStock', { mode: 'credit', provider: 'Mayorista', item: phone });
  await op('settleProviderDebt', { targetId: id, payment: { usd: 100 } });
  await assert.rejects(op('voidPurchase', { targetId: id }), /pagó/);
  await balances(1900, 0, 400, 300, 0, 0);
});

test('Un canje revendido impide anular la primera venta y alterar los saldos', async () => {
  const { op, read, balances } = await fixture({ 'stock/i': phone });
  const { id } = await op('sale', {
    ...sale,
    payment: { usd: 300 },
    tradeIn: { ...phone, serialNumber: 'Z9', phoneCost: 200 },
  });
  const tradeId = (await read('sales/' + id)).tradeStockId;
  await op('sale', {
    ...sale,
    items: [{ id: tradeId, salePrice: 300, revision: 0 }],
    payment: { usd: 300 },
  });
  await assert.rejects(op('voidSale', { targetId: id }), /no está disponible/);
  await balances(2600, 0, 0, 0, 0, 0);
  assert.equal((await read('sales/' + id)).status, 'active');
});

test('Una reserva con formato anterior conserva la referencia y no admite archivar al cliente', async () => {
  const { op, read, balances } = await fixture({
    'stock/i': { ...phone, status: 'reservado' },
    'reservations/legacy': {
      clientId: 'client',
      customerName: 'Ana',
      item: { ...phone, id: 'i' },
      depositAmountUSD: 50,
      depositPaymentBreakdown: { usd: 50 },
    },
  });
  await assert.rejects(op('archiveClient', { targetId: 'client' }), /vinculadas/);
  await op('cancelReservation', { targetId: 'legacy' });
  assert.equal((await read('stock/i')).status, 'disponible');
  await op('archiveClient', { targetId: 'client' });
  await assert.rejects(op('sale', sale), /no está disponible/);
  await balances(1950, 0, 400, 0, 0, 0);
});

test('Dos pagos en pesos conservan los centavos aunque la cotización cambie', async () => {
  const { op, read, balances } = await fixture({
    'capital/summary': { usd: 0, mp: 100000 },
    'fixed_expenses/rent': { amount: 80000.71, currency: 'ARS', description: 'Alquiler' },
  });
  const pay = (mp, rate) => op('payFixedExpense', { targetId: 'rent', payment: { mp }, rate });
  await pay(35000.66, 1435);
  await assert.rejects(pay(45000.06, 1470), /saldo/);
  await pay(45000.05, 1470);
  await balances(0, 19999.29, 0, 0, 0, 0);
  assert.ok((await read('fixed_expenses/rent')).lastPaidMonth);
});

test('La baja conserva el equipo y el motivo sin simular un reintegro de caja', async () => {
  const { op, read, balances } = await fixture({ 'stock/i': phone });
  const { id } = await op('removeStock', { targetId: 'i', revision: 0, reason: 'Pérdida' });
  assert.equal((await read('stock_writeoffs/' + id)).item.serialNumber, phone.serialNumber);
  assert.equal((await read('stock_writeoffs/' + id)).reason, 'Pérdida');
  await balances(2000, 0, 0, 0, 0, 0);
});
