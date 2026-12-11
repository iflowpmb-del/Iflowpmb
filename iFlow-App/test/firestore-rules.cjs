'use strict';

// Explicitly opt in to the local emulator. Never load real Firebase config.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, writeBatch } = require('firebase/firestore');

test('Alta, separación de negocios y permisos de ventas en el emulador', async (t) => {
  const address = process.env.FIRESTORE_EMULATOR_HOST || '';
  assert.match(address, /^(localhost|127\.0\.0\.1):\d+$/, 'Iniciá el emulador de Firestore.');
  const [host, port] = address.split(':');
  const env = await initializeTestEnvironment({
    projectId: 'demo-iflow',
    firestore: {
      host,
      port: Number(port),
      rules: readFileSync(join(__dirname, '../firestore.rules'), 'utf8'),
    },
  });
  t.after(() => env.cleanup());
  const admin = randomUUID();
  const employee = randomUUID();
  const owner = env.authenticatedContext(admin).firestore();
  const seller = env.authenticatedContext(employee).firestore();
  const other = env.authenticatedContext(randomUUID()).firestore();
  const path = 'users/' + admin + '/';
  const profile = path + 'profile/main';
  const staff = 'users/' + employee + '/profile/main';
  const start = writeBatch(owner);
  start.set(doc(owner, profile), {
    role: 'admin',
    adminId: admin,
    subscriptionStatus: 'none',
    status: 'enabled',
  });
  start.set(doc(owner, path + 'capital/summary'), {
    usd: 0,
    ars: 0,
    mp: 0,
    usdt: 0,
    debt: 0,
    clientDebt: 0,
  });
  start.set(doc(owner, path + 'categories/iphone'), { name: 'iPhone' });
  await assertSucceeds(start.commit());
  const hire = writeBatch(owner);
  hire.set(doc(owner, staff), {
    role: 'employee',
    status: 'enabled',
    adminId: admin,
    subscriptionStatus: 'inherited',
    permissions: { canAccessSales: true },
  });
  hire.set(doc(owner, 'users/' + employee + '/config/dataSource'), {
    adminId: admin,
    usesAdminData: true,
  });
  hire.update(doc(owner, profile), { managedEmployees: { [employee]: { role: 'employee' } } });
  await assertSucceeds(hire.commit());

  await assertSucceeds(getDoc(doc(seller, profile)));
  await assertSucceeds(getDoc(doc(seller, path + 'catalog/version')));
  await assertSucceeds(setDoc(doc(seller, path + 'clients/test'), { name: 'Ejemplo' }));
  await assertFails(getDoc(doc(seller, path + 'stock/test')));
  await assertFails(getDoc(doc(seller, path + 'capital/summary')));
  await assertFails(getDoc(doc(other, path + 'clients/test')));
  await assertFails(updateDoc(doc(seller, staff), { permissions: { canAccessCapital: true } }));
  await assertFails(updateDoc(doc(owner, profile), { subscriptionStatus: 'active' }));
  for (const key of [
    'capital/summary',
    'capital_history/test',
    'sales/test',
    'stock/test',
    'debts/test',
    'reservations/test',
  ]) {
    await assertFails(setDoc(doc(owner, path + key), { amount: 1 }));
    await assertFails(setDoc(doc(seller, path + key), { amount: 1 }));
  }
  await assertSucceeds(updateDoc(doc(owner, staff), { status: 'disabled' }));
  await assertFails(getDoc(doc(seller, path + 'clients/test')));
});
