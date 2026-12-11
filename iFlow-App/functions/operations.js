'use strict';

const { HttpsError } = require('firebase-functions/v2/https');
const { Timestamp } = require('firebase-admin/firestore');
const { createHash } = require('node:crypto');

const wallets = ['ars', 'mp', 'usd', 'usdt'];
const permissions = {
  archiveClient: 'canAccessClients',
  sale: 'canAccessSales',
  reserve: 'canAccessSales',
  cancelReservation: 'canAccessSales',
  receiveStock: 'canAccessStock',
  editStock: 'canAccessStock',
  removeStock: 'canAccessStock',
  settleClientDebt: 'canAccessCapital',
  settleProviderDebt: 'canAccessCapital',
  payDailyExpense: 'canAccessCapital',
  payFixedExpense: 'canAccessCapital',
  voidExpense: 'canAccessCapital',
  createDebt: 'canAccessCapital',
  editDebt: 'canAccessCapital',
  voidDebt: 'canAccessCapital',
  voidSale: 'canAccessCapital',
  voidPurchase: 'canAccessCapital',
  adjust: 'canAccessCapital',
};

function check(condition, message) {
  if (!condition) throw new HttpsError('failed-precondition', message);
}

function validId(value) {
  check(
    typeof value === 'string' && /^[^/]{1,200}$/.test(value) && !['.', '..'].includes(value),
    'Falta identificar el registro.',
  );
  return value;
}

function round(value) {
  check(Number.isFinite(value) && Math.abs(value) < 1e13, 'Importe fuera de rango.');
  const magnitude = Math.abs(value);
  const cents = Math.round((magnitude + magnitude * Number.EPSILON) * 100);
  return cents === 0 ? 0 : (Math.sign(value) * cents) / 100;
}

function amount(value, allowZero = true) {
  check(
    typeof value === 'number' &&
      value >= 0 &&
      (allowZero || value > 0) &&
      Math.abs(round(value) - value) < 1e-7,
    'Ingresá un importe válido con hasta dos decimales.',
  );
  return round(value);
}

function label(value) {
  check(
    typeof value === 'string' && value.trim() && value.length <= 500,
    'Completá los datos requeridos.',
  );
  return value.trim();
}

function businessDate(date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).format(date);
}

function validDate(day) {
  check(
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      Number.isFinite(Date.parse(day)) &&
      new Date(day).toISOString().slice(0, 10) === day,
    'Fecha inválida.',
  );
  return day;
}

function pesos(key) {
  return key === 'mp' || key === 'ars';
}

function payments(values = {}) {
  const result = {};
  for (const [key, value] of Object.entries(values)) {
    check(wallets.includes(key), 'Caja desconocida.');
    if (amount(value)) result[key] = value;
  }
  return result;
}

function inUSD(values, rate) {
  return round(
    Object.entries(values).reduce(
      (total, [key, value]) => total + (pesos(key) ? value / rate : value),
      0,
    ),
  );
}

function fromUSD(key, value, rate) {
  check(wallets.includes(key), 'Seleccioná una caja.');
  return { [key]: round(pesos(key) ? value * rate : value) };
}

function addWallets(target, payment, sign = 1) {
  for (const key of wallets) {
    if (payment[key]) target[key] = round((target[key] || 0) + sign * payment[key]);
  }
}

function outstanding(sale) {
  if (sale.status === 'reverted') return 0;
  const paid = Object.entries(sale.paymentBreakdownUSD || {})
    .filter(([key]) => !['clientDebt', 'debtSettled'].includes(key))
    .reduce((sum, [, value]) => sum + value, 0);
  const original = sale.debtUSD ?? sale.total - paid - (sale.tradeInValueUSD || 0);
  return Math.max(0, round(original - (sale.debtSettled || 0)));
}

async function access(tx, db, uid) {
  const profile = (await tx.get(db.doc('users/' + validId(uid) + '/profile/main'))).data();
  check(profile && profile.status !== 'disabled', 'Usuario deshabilitado o inexistente.');
  const admin = profile.role === 'admin';
  check(admin || profile.role === 'employee', 'Perfil inválido.');
  const owner = admin ? uid : validId(profile.adminId);
  const business = db.collection('users').doc(owner);
  const account = admin ? profile : (await tx.get(business.collection('profile').doc('main'))).data();
  check(account?.role === 'admin' && account.status !== 'disabled', 'Negocio inactivo.');
  const active =
    ['active', 'paid'].includes(account.subscriptionStatus) ||
    (account.subscriptionStatus === 'trial' && account.trialEndsAt?.toMillis() > Date.now());
  check(active, 'La cuenta del negocio está inactiva.');
  return {
    business,
    admin,
    actorName: profile.email || uid,
    can: (key) => admin || profile.permissions?.[key] === true,
  };
}

// Initialize from existing records once. All subsequent changes share the same
// transaction as the wallet summary, including changes that leave cash untouched.
async function openingBalances(tx, business, capital) {
  if (capital.ledgerVersion === 1) return { ...capital };
  const [stock, debts, sales, reservations] = await Promise.all(
    ['stock', 'debts', 'sales', 'reservations'].map((name) => tx.get(business.collection(name))),
  );
  function sum(snapshot, value) {
    return round(snapshot.docs.reduce((total, doc) => total + value(doc.data()), 0));
  }
  return {
    ...capital,
    ledgerVersion: 1,
    previousBalances: {
      clientDebt: capital.clientDebt ?? null,
      debt: capital.debt ?? null,
      stockUSD: capital.stockUSD ?? null,
      depositsUSD: capital.depositsUSD ?? null,
    },
    stockUSD: sum(stock, (item) => (item.quantity ?? 1) * (item.phoneCost || 0)),
    clientDebt: sum(sales, outstanding),
    debt: sum(debts, (debt) => (['saldada', 'reverted'].includes(debt.status) ? 0 : debt.amount)),
    depositsUSD: sum(reservations, (reservation) =>
      !reservation.status || reservation.status === 'active' ? reservation.depositAmountUSD || 0 : 0,
    ),
  };
}

function product(input) {
  const item = {
    model: label(input.model),
    category: label(input.category),
    serialNumber: (input.serialNumber || '').trim().toUpperCase(),
    attributes: input.attributes || {},
    details: input.details || '',
    phoneCost: amount(input.phoneCost),
    suggestedSalePrice: amount(input.suggestedSalePrice ?? 0),
    financeFeePercent: amount(input.financeFeePercent ?? 0),
    providerId: input.providerId || 'no-asignar',
    providerName: input.providerName || '',
    quantity: 1,
    status: 'disponible',
  };
  const battery = item.attributes['Batería (%)'];
  if (battery !== undefined && battery !== '') {
    check(
      Number.isInteger(Number(battery)) && Number(battery) >= 0 && Number(battery) <= 100,
      'El porcentaje de batería tiene que estar entre 0 y 100.',
    );
  }
  check(item.financeFeePercent <= 100, 'El porcentaje financiero no puede superar el 100%.');
  return item;
}

function needsSerial(item) {
  return /^(iphone|macbook|ipad|apple watch)$/i.test(item.category);
}

function serials(item) {
  return (item.serialNumber || '')
    .split(/[,;\n]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

async function checkSerials(ctx, numbers, exceptId) {
  if (!numbers.length) return;
  const unique = new Set(numbers);
  check(unique.size === numbers.length, 'Hay números de serie o IMEI repetidos.');
  const stock = await ctx.tx.get(ctx.collection('stock'));
  for (const doc of stock.docs) {
    if (doc.id === exceptId) continue;
    check(
      !serials(doc.data()).some((value) => unique.has(value)),
      'Ya hay un equipo con ese IMEI o serie en stock.',
    );
  }
}

async function receiveStock(ctx, input) {
  const { tx, collection, now, capital, delta, rate, id } = ctx;
  const item = product(input.item);
  const count = input.item.quantity;
  check(Number.isInteger(count) && count >= 1 && count <= 400, 'Ingresá de 1 a 400 unidades.');
  const numbers = serials(item);
  check(
    (!numbers.length && !needsSerial(item)) || numbers.length === count,
    'Ingresá exactamente una serie o IMEI por unidad.',
  );
  await checkSerials(ctx, numbers);
  const total = round(item.phoneCost * count);
  const paid = payments(input.payment);
  const paidUSD = inUSD(paid, rate);
  const balance = round(total - paidUSD);
  const mode = input.mode;
  check(['initial', 'paid', 'credit', 'mixed'].includes(mode), 'Elegí cómo ingresó la mercadería.');
  if (mode === 'paid') check(balance === 0, 'El pago debe cubrir el costo total.');
  if (mode === 'mixed') check(paidUSD > 0 && balance > 0, 'Ingresá un pago menor al costo total.');
  if (mode === 'credit' || mode === 'initial')
    check(!Object.keys(paid).length, 'Este ingreso no admite pagos.');
  if (mode !== 'initial') {
    check(total > 0, 'La compra debe tener costo.');
    addWallets(delta, paid, -1);
    if (balance) {
      const provider = label(
        item.providerId === 'parte-de-pago' ? input.provider : item.providerName || input.provider,
      );
      if (item.providerId === 'parte-de-pago') item.providerId = 'no-asignar';
      item.providerName = provider;
      tx.create(collection('debts').doc(id), {
        amount: balance,
        originalAmountUSD: balance,
        debtorName: provider,
        purchaseId: id,
        description: 'Compra de ' + count + ' × ' + item.model,
        status: 'pendiente',
        createdAt: now,
      });
      capital.debt += balance;
    }
  }
  const stockIds = [];
  for (let i = 0; i < count; i++) {
    const ref = collection('stock').doc();
    stockIds.push(ref.id);
    tx.create(ref, {
      ...item,
      serialNumber: numbers[i] || '',
      createdAt: now,
      purchaseId: id,
      lotSize: count,
    });
  }
  tx.create(collection('purchases').doc(id), {
    stockIds,
    item,
    mode,
    total,
    paid,
    paidUSD,
    provider: item.providerName,
    exchangeRate: rate,
    pendingUSD: mode === 'initial' ? 0 : balance,
    createdAt: now,
    userId: ctx.uid,
  });
  capital.stockUSD += total;
  return (mode === 'initial' ? 'Stock inicial' : 'Compra') + ' · ' + count + ' × ' + item.model;
}

// Only an intact purchase can be undone. A write-off has a different
// meaning and never returns cash or cancels an outstanding provider balance.
async function voidPurchase(ctx, input) {
  const { tx, capital, delta, now } = ctx;
  const { ref, data } = await ctx.read('purchases', input.targetId);
  check(data.status !== 'reverted', 'Este ingreso ya fue anulado.');
  const units = [];
  for (const id of data.stockIds) {
    const unit = await ctx.read('stock', id);
    check(
      unit.data.purchaseId === ref.id &&
        unit.data.status === 'disponible' &&
        unit.data.quantity === 1 &&
        !unit.data.revision,
      'El ingreso ya tuvo movimientos. Revisá el lote.',
    );
    units.push(unit.ref);
  }
  if (data.pendingUSD) {
    const debt = await ctx.read('debts', ref.id);
    check(
      debt.data.purchaseId === ref.id &&
        debt.data.status === 'pendiente' &&
        debt.data.amount === data.pendingUSD &&
        !debt.data.revision,
      'Ya se pagó una parte de la deuda.',
    );
    tx.update(debt.ref, { status: 'reverted', revertedAt: now, revertedBy: ctx.uid });
    capital.debt -= data.pendingUSD;
  }
  for (const unit of units) tx.delete(unit);
  addWallets(delta, data.paid);
  capital.stockUSD -= data.total;
  tx.update(ref, { status: 'reverted', revertedAt: now, revertedBy: ctx.uid, reversalId: ctx.id });
  return 'Anulación de ingreso · ' + units.length + ' × ' + data.item.model;
}

async function changeStock(ctx, input) {
  const { ref, data } = await ctx.read('stock', input.targetId);
  check(data.status !== 'reservado', 'Cancelá la reserva antes de modificar el equipo.');
  check((data.revision || 0) === input.revision, 'Otro usuario modificó el equipo. Volvé a abrirlo.');
  const qty = data.quantity ?? 1;
  if (input.type === 'removeStock') {
    ctx.tx.create(ctx.collection('stock_writeoffs').doc(ctx.id), {
      item: data,
      stockId: ref.id,
      userId: ctx.uid,
      createdAt: ctx.now,
      reason: label(input.reason),
    });
    ctx.tx.delete(ref);
    ctx.capital.stockUSD -= data.phoneCost * qty;
    return 'Baja de inventario · ' + data.model + ' · ' + label(input.reason);
  }
  const item = product(input.item);
  check(input.item.quantity === qty, 'Registrá las compras y las bajas por separado.');
  check(
    (!data.purchaseId && !data.originSaleId) || item.phoneCost === data.phoneCost,
    'El costo está vinculado a un movimiento. Corregí el movimiento original.',
  );
  const numbers = serials(item);
  check(
    (!needsSerial(item) && !numbers.length) || numbers.length === qty,
    'Ingresá una serie por unidad.',
  );
  await checkSerials(ctx, numbers, ref.id);
  if (numbers.length > 1) {
    check(!data.purchaseId && !data.originSaleId && qty <= 400, 'Revisá el lote original.');
    for (const serialNumber of numbers.slice(1)) {
      ctx.tx.create(ctx.collection('stock').doc(), { ...data, ...item, serialNumber, revision: 0 });
    }
    item.serialNumber = numbers[0];
  }
  ctx.tx.update(ref, { ...item, quantity: numbers.length ? 1 : qty, revision: input.revision + 1 });
  ctx.capital.stockUSD += (item.phoneCost - data.phoneCost) * qty;
  return 'Corrección de stock · ' + item.model;
}

async function archiveClient(ctx, input) {
  const { ref, data } = await ctx.read('clients', input.targetId);
  const [sales, reservations] = await Promise.all(
    ['sales', 'reservations'].map((name) =>
      ctx.tx.get(ctx.collection(name).where('clientId', '==', ref.id)),
    ),
  );
  check(
    !sales.docs.some((doc) => doc.data().status !== 'reverted') &&
      !reservations.docs.some((doc) => !doc.data().status || doc.data().status === 'active'),
    'El cliente tiene ventas o reservas vinculadas. Se conservó su ficha.',
  );
  ctx.tx.update(ref, { status: 'archived', archivedBy: ctx.uid, archivedAt: ctx.now });
  return 'Archivo de cliente · ' + data.name;
}

async function reserve(ctx, input) {
  const { tx, collection, now, delta, capital, id, rate } = ctx;
  const selected = input.clientId ? await ctx.read('clients', input.clientId) : null;
  const customerName = label(selected ? selected.data.name : input.customerName);
  const clientRef = selected?.ref || collection('clients').doc();
  let item;
  if (input.itemId) {
    const stock = await ctx.read('stock', input.itemId);
    check(stock.data.status !== 'reservado' && (stock.data.quantity ?? 1) > 0, 'Equipo no disponible.');
    check(
      (stock.data.quantity ?? 1) === 1 || !stock.data.serialNumber,
      'Abrí el lote en Inventario y guardá una serie por equipo antes de reservar.',
    );
    check(
      (stock.data.revision || 0) === (input.revision || 0),
      'El equipo cambió. Volvé a seleccionarlo.',
    );
    item = { ...stock.data, id: stock.ref.id };
  } else {
    item = product(input.item);
    check(item.suggestedSalePrice > 0, 'Completá el precio del encargo.');
  }
  const deposit = payments(input.payment);
  const depositUSD = inUSD(deposit, rate);
  check(!Object.keys(deposit).length || depositUSD > 0, 'Seña demasiado pequeña.');
  check(
    !item.suggestedSalePrice || depositUSD <= item.suggestedSalePrice,
    'La seña supera el precio de venta.',
  );
  if (!selected) tx.create(clientRef, { name: customerName, phone: '', details: '', createdAt: now });
  if (input.itemId) {
    const ref = collection('stock').doc(input.itemId);
    tx.update(ref, { status: 'reservado', reservationId: id, revision: (item.revision || 0) + 1 });
  }
  tx.create(collection('reservations').doc(id), {
    clientId: clientRef.id,
    customerName,
    itemId: input.itemId || null,
    item,
    isCustomItem: !input.itemId,
    createdAt: now,
    notes: input.notes || '',
    status: 'active',
    depositPaymentBreakdown: deposit,
    hasDeposit: depositUSD > 0,
    depositAmountUSD: depositUSD,
    exchangeRateAtDeposit: rate,
    userId: ctx.uid,
  });
  addWallets(delta, deposit);
  capital.depositsUSD += depositUSD;
  return 'Reserva · ' + customerName;
}

async function activeReservation(ctx, id) {
  const reservation = await ctx.read('reservations', id);
  check(!reservation.data.status || reservation.data.status === 'active', 'La reserva ya se procesó.');
  if (!reservation.data.isCustomItem) {
    reservation.data.itemId = validId(reservation.data.itemId || reservation.data.item?.id);
  }
  return reservation;
}

async function cancelReservation(ctx, input) {
  const { ref, data } = await activeReservation(ctx, input.targetId);
  if (data.itemId && !data.isCustomItem) {
    const stock = await ctx.read('stock', data.itemId);
    check(
      stock.data.status === 'reservado' &&
        (!stock.data.reservationId || stock.data.reservationId === ref.id),
      'Cambió el equipo reservado. Revisá el stock.',
    );
    ctx.tx.update(stock.ref, {
      status: 'disponible',
      reservationId: null,
      revision: (stock.data.revision || 0) + 1,
    });
  }
  check(
    !data.depositAmountUSD || Object.keys(data.depositPaymentBreakdown || {}).length,
    'No se identificó la caja de la seña. Revisá la reserva.',
  );
  addWallets(ctx.delta, data.depositPaymentBreakdown || {}, -1);
  ctx.capital.depositsUSD -= data.depositAmountUSD || 0;
  ctx.tx.update(ref, { status: 'cancelled', closedAt: ctx.now, closedBy: ctx.uid });
  return 'Cancelación de reserva · ' + data.customerName;
}

async function sell(ctx, input) {
  const { tx, collection, now, delta, capital, rate, id } = ctx;
  const client = await ctx.read('clients', input.clientId);
  const reservation = input.reservationId ? await activeReservation(ctx, input.reservationId) : null;
  const reserved = reservation?.data;
  if (reserved) {
    check(!reserved.clientId || reserved.clientId === client.ref.id, 'La reserva es de otro cliente.');
    check(
      input.items.some((item) =>
        reserved.isCustomItem ? item.isCustomItem : item.id === reserved.itemId,
      ),
      'Debe incluirse el equipo reservado.',
    );
  }
  const seller = input.salespersonId ? await ctx.read('salespeople', input.salespersonId) : null;
  const depositUSD = reserved?.depositAmountUSD || 0;
  check(
    !depositUSD || Object.keys(reserved.depositPaymentBreakdown || {}).length,
    'La seña no tiene caja de origen. Se requiere conciliación.',
  );
  const seen = new Set();
  const stockChanges = [];
  const items = [];
  check(input.items.length > 0 && input.items.length <= 200, 'Revisá la cantidad de equipos.');
  for (const requested of input.items) {
    const salePrice = amount(requested.salePrice, false);
    if (requested.isCustomItem) {
      check(reserved?.isCustomItem && !seen.has(null), 'El encargo no corresponde a la reserva.');
      seen.add(null);
      const cost = amount(requested.phoneCost, false);
      items.push({ ...reserved.item, isCustomItem: true, phoneCost: cost, salePrice });
      continue;
    }
    const { ref, data } = await ctx.read('stock', requested.id);
    const quantity = data.quantity ?? 1;
    check(!seen.has(ref.id) && quantity > 0, 'Equipo repetido o agotado.');
    seen.add(ref.id);
    const isReserved = reserved?.itemId === ref.id;
    check(
      isReserved
        ? data.status === 'reservado' &&
            (!data.reservationId || data.reservationId === reservation.ref.id)
        : data.status !== 'reservado',
      'Cambió la disponibilidad del equipo.',
    );
    check((data.revision || 0) === requested.revision, 'Cambió el equipo. Volvé a seleccionarlo.');
    check(
      serials(data).length <= 1 && (quantity === 1 || !data.serialNumber),
      'Abrí el lote en Inventario y guardá una serie por equipo antes de vender.',
    );
    items.push({ ...data, id: ref.id, quantity: 1, salePrice, isCustomItem: false });
    stockChanges.push({ ref, quantity, revision: data.revision || 0 });
    capital.stockUSD -= data.phoneCost || 0;
  }
  const subtotal = round(items.reduce((sum, item) => sum + item.salePrice, 0));
  const discount = amount(input.discount || 0);
  const total = amount(round(subtotal - discount), false);
  const commissionUSD = amount(input.commissionUSD);
  check(!commissionUSD || seller, 'Seleccioná el vendedor para la comisión.');
  const fee = amount(input.financeFeePercent);
  check(fee <= 100, 'El porcentaje financiero debe estar entre 0 y 100.');
  const financeFeeUSD = round((total * fee) / 100);
  const costs = round(
    commissionUSD +
      financeFeeUSD +
      items.filter((item) => item.isCustomItem).reduce((sum, item) => sum + item.phoneCost, 0),
  );
  const trade = input.tradeIn ? product(input.tradeIn) : null;
  const tradeValue = trade?.phoneCost || 0;
  if (trade) {
    check(
      tradeValue > 0 && (serials(trade).length === 1 || (!needsSerial(trade) && !serials(trade).length)),
      'Revisá la serie o IMEI del equipo recibido y su valor de toma.',
    );
    await checkSerials(ctx, serials(trade));
    trade.providerId = 'parte-de-pago';
    trade.providerName = 'Parte de pago';
  }
  const paid = payments(input.payment);
  const balance = round(total - depositUSD - tradeValue - inUSD(paid, rate));
  const debtUSD = Math.max(0, balance);
  check(debtUSD === amount(input.debtUSD), 'Revisá el saldo que quedará como deuda del cliente.');
  check(round(Math.max(0, -balance)) === amount(input.changeUSD), 'Revisá el vuelto.');
  const change = balance < 0 ? fromUSD(input.changeWallet, -balance, rate) : {};
  const expenses = costs ? fromUSD(input.costWallet, costs, rate) : {};
  addWallets(delta, paid);
  addWallets(delta, change, -1);
  addWallets(delta, expenses, -1);
  capital.clientDebt += debtUSD;
  capital.depositsUSD -= depositUSD;
  capital.stockUSD += tradeValue;
  const paymentBreakdownUSD = {};
  for (const [key, value] of Object.entries(paid)) {
    paymentBreakdownUSD[pesos(key) ? key + '_in_usd' : key] = pesos(key) ? value / rate : value;
  }
  if (debtUSD) paymentBreakdownUSD.clientDebt = debtUSD;
  const tradeRef = trade ? collection('stock').doc() : null;
  check(Number.isInteger(input.warrantyDays), 'La garantía debe indicarse en días enteros.');
  const sale = {
    clientId: client.ref.id,
    customerName: client.data.name,
    userId: ctx.uid,
    items,
    subtotal,
    discount,
    total,
    saleDate: validDate(input.saleDate),
    soldAt: now,
    notes: input.notes || '',
    warrantyDays: amount(input.warrantyDays),
    exchangeRateAtSale: rate,
    status: 'active',
    paymentBreakdownUSD,
    paymentBreakdownOriginal: { ...paid, clientDebt: debtUSD },
    walletDelta: delta,
    change,
    expenses,
    debtUSD,
    debtSettled: 0,
    depositUSD,
    depositPaymentBreakdown: reserved?.depositPaymentBreakdown || {},
    reservationId: reservation?.ref.id || null,
    tradeIn: trade,
    tradeInValueUSD: tradeValue,
    tradeStockId: tradeRef?.id || null,
    salespersonId: seller?.ref.id || null,
    salespersonName: seller?.data.name || null,
    commissionUSD,
    financeFeePercent: fee,
    financeFeeUSD,
  };
  for (const { ref, quantity, revision } of stockChanges) {
    if (quantity === 1) tx.delete(ref);
    else
      tx.update(ref, {
        quantity: quantity - 1,
        status: 'disponible',
        revision: revision + 1,
        reservationId: null,
      });
  }
  if (trade) tx.create(tradeRef, { ...trade, originSaleId: id, createdAt: now });
  if (reservation)
    tx.update(reservation.ref, { status: 'sold', saleId: id, closedAt: now, closedBy: ctx.uid });
  tx.create(collection('sales').doc(id), sale);
  return 'Venta · ' + sale.customerName;
}

async function voidSale(ctx, input) {
  const { tx, collection, capital, delta, now } = ctx;
  const { ref, data: sale } = await ctx.read('sales', input.targetId);
  check(sale.status !== 'reverted', 'La venta ya fue anulada.');
  check(
    sale.walletDelta && Array.isArray(sale.items) && sale.items.length,
    'Venta anterior sin detalle completo de caja. Se requiere conciliación antes de anular.',
  );
  const receipts = await tx.get(ref.collection('payments'));
  let settled = 0;
  for (const doc of receipts.docs) {
    const payment = doc.data();
    check(payment.breakdown, 'Falta la caja de un cobro posterior.');
    addWallets(delta, payment.breakdown, -1);
    settled += payment.amountUSD;
  }
  check(
    round(settled) === round(sale.debtSettled || 0),
    'El historial de cobros requiere conciliación.',
  );
  addWallets(delta, sale.walletDelta, -1);
  addWallets(delta, sale.depositPaymentBreakdown || {}, -1);
  capital.clientDebt -= outstanding(sale);
  let tradeRef;
  if (sale.tradeInValueUSD) {
    check(sale.tradeStockId, 'Canje antiguo sin vínculo al equipo. Se requiere conciliación.');
    const trade = await ctx.read('stock', sale.tradeStockId);
    check(
      trade.data.originSaleId === ref.id && trade.data.status !== 'reservado',
      'El canje ya se vendió o está reservado.',
    );
    tradeRef = trade.ref;
    capital.stockUSD -= trade.data.phoneCost;
  }
  const restore = [];
  for (const item of sale.items || []) {
    if (item.isCustomItem) continue;
    const stockRef = collection('stock').doc(validId(item.id));
    const existing = (await tx.get(stockRef)).data();
    check(
      !existing ||
        (!item.serialNumber &&
          !existing.serialNumber &&
          existing.phoneCost === item.phoneCost &&
          existing.model === item.model),
      'El equipo ya está en stock.',
    );
    if (!existing) await checkSerials(ctx, serials(item));
    const { id, salePrice, isCustomItem, ...original } = item;
    const restored = existing || { ...original, status: 'disponible', reservationId: null };
    restore.push([
      stockRef,
      {
        ...restored,
        quantity: existing ? (existing.quantity ?? 1) + 1 : 1,
        revision: (restored.revision || 0) + 1,
      },
    ]);
    capital.stockUSD += item.phoneCost || 0;
  }
  if (tradeRef) tx.delete(tradeRef);
  for (const [stockRef, item] of restore) tx.set(stockRef, item);
  tx.update(ref, { status: 'reverted', revertedAt: now, revertedBy: ctx.uid, reversalId: ctx.id });
  return 'Anulación de venta · ' + sale.customerName;
}

async function settle(ctx, input) {
  const { tx, delta, capital, rate, now } = ctx;
  const client = input.type === 'settleClientDebt';
  const { ref, data } = await ctx.read(client ? 'sales' : 'debts', input.targetId);
  const payment = payments(input.payment);
  const amountUSD = amount(inUSD(payment, rate), false);
  const due = client ? outstanding(data) : data.amount;
  const remaining = round(due - amountUSD);
  check(
    !['reverted', 'saldada'].includes(data.status) && remaining >= 0,
    'El saldo cambió. Revisá los pagos registrados.',
  );
  if (client) {
    tx.update(ref, { debtSettled: round((data.debtSettled || 0) + amountUSD) });
    capital.clientDebt -= amountUSD;
  } else {
    tx.update(ref, {
      amount: remaining,
      status: remaining ? 'pendiente' : 'saldada',
      settledAt: remaining ? null : now,
      revision: (data.revision || 0) + 1,
    });
    capital.debt -= amountUSD;
  }
  tx.create(ref.collection('payments').doc(ctx.id), {
    userId: ctx.uid,
    amountUSD,
    breakdown: payment,
    exchangeRateAtPayment: rate,
    createdAt: now,
  });
  addWallets(delta, payment, client ? 1 : -1);
  return client ? 'Cobro · ' + data.customerName : 'Pago a proveedor · ' + data.debtorName;
}

async function expense(ctx, input) {
  const { tx, collection, delta, rate, now } = ctx;
  const payment = payments(input.payment);
  const amountUSD = amount(inUSD(payment, rate), false);
  const fixed = input.type === 'payFixedExpense';
  const today = businessDate(now.toDate());
  const row = {
    amountUSD,
    paidFromBreakdown: payment,
    exchangeRateAtPayment: rate,
    createdAt: now,
    isFixedPayment: fixed,
    userId: ctx.uid,
  };
  if (fixed) {
    const { ref, data } = await ctx.read('fixed_expenses', input.targetId);
    const period = today.slice(0, 7);
    const previous = await tx.get(
      collection('daily_expenses').where('fixedExpenseParentId', '==', ref.id),
    );
    const paid = previous.docs
      .map((doc) => doc.data())
      .filter((e) => e.status !== 'reverted' && e.date.startsWith(period))
      .reduce(
        (sum, e) =>
          sum +
          (data.currency === 'ARS' ? (e.paidARS ?? e.amountUSD * e.exchangeRateAtPayment) : e.amountUSD),
        0,
      );
    const remaining = round(data.amount - paid);
    row.paidARS = round(
      (payment.ars || 0) + (payment.mp || 0) + ((payment.usd || 0) + (payment.usdt || 0)) * rate,
    );
    const paidNow = data.currency === 'ARS' ? row.paidARS : amountUSD;
    check(
      paidNow <= remaining && data.lastPaidMonth !== period,
      'El gasto del mes ya se pagó o cambió su saldo.',
    );
    if (paidNow === remaining) tx.update(ref, { lastPaidMonth: period });
    Object.assign(row, {
      date: today,
      description: 'Pago de gasto fijo: ' + data.description,
      originalAmount: data.amount,
      originalCurrency: data.currency,
      fixedExpenseParentId: ref.id,
    });
  } else {
    const data = input.expense;
    const original = amount(data.originalAmount, false);
    const paidARS = round(
      (payment.ars || 0) + (payment.mp || 0) + ((payment.usd || 0) + (payment.usdt || 0)) * rate,
    );
    check(
      ['USD', 'ARS'].includes(data.originalCurrency) &&
        (data.originalCurrency === 'ARS' ? paidARS : amountUSD) === original,
      'Revisá el total del gasto en su moneda original.',
    );
    Object.assign(row, {
      date: validDate(data.date),
      description: label(data.description),
      originalAmount: original,
      originalCurrency: data.originalCurrency,
    });
  }
  tx.create(collection('daily_expenses').doc(ctx.id), row);
  addWallets(delta, payment, -1);
  return 'Gasto · ' + row.description;
}

async function voidExpense(ctx, input) {
  const { ref, data } = await ctx.read('daily_expenses', input.targetId);
  check(data.status !== 'reverted' && data.paidFromBreakdown, 'Gasto anulado o sin detalle de pago.');
  if (data.fixedExpenseParentId) {
    const fixed = ctx.collection('fixed_expenses').doc(validId(data.fixedExpenseParentId));
    if ((await ctx.tx.get(fixed)).data()?.lastPaidMonth === data.date.slice(0, 7)) {
      ctx.tx.update(fixed, { lastPaidMonth: null });
    }
  }
  addWallets(ctx.delta, data.paidFromBreakdown);
  ctx.tx.update(ref, { status: 'reverted', revertedBy: ctx.uid, revertedAt: ctx.now });
  return 'Anulación de gasto · ' + data.description;
}

async function debt(ctx, input) {
  const create = input.type === 'createDebt';
  const cancel = input.type === 'voidDebt';
  const { ref, data } = create
    ? { ref: ctx.collection('debts').doc(ctx.id), data: { amount: 0 } }
    : await ctx.read('debts', input.targetId);
  check(
    !data.purchaseId &&
      (!data.status || data.status === 'pendiente') &&
      (data.revision || 0) === (input.revision || 0),
    'Deuda modificada, cancelada o vinculada a una compra.',
  );
  if (!create) {
    const payments = await ctx.tx.get(ref.collection('payments').limit(1));
    check(payments.empty, 'La deuda ya tiene pagos asociados.');
  }
  if (cancel) {
    ctx.tx.update(ref, { status: 'reverted', revertedAt: ctx.now, revertedBy: ctx.uid });
    ctx.capital.debt -= data.amount;
    return 'Anulación de deuda · ' + data.debtorName;
  }
  const fields = {
    debtorName: label(input.debtorName),
    amount: amount(input.amount, false),
    description: input.description || '',
    revision: (data.revision || 0) + 1,
  };
  ctx.capital.debt += fields.amount - data.amount;
  if (create) ctx.tx.create(ref, { ...fields, status: 'pendiente', createdAt: ctx.now });
  else ctx.tx.update(ref, fields);
  return 'Deuda · ' + fields.debtorName;
}

function adjust(ctx, input) {
  for (const [key, balance] of Object.entries(input.balances)) {
    check(
      wallets.includes(key) && (ctx.capital[key] || 0) === input.previous[key],
      'El saldo cambió. Abrí el ajuste nuevamente.',
    );
    ctx.delta[key] = round(amount(balance) - (ctx.capital[key] || 0));
  }
  check(Object.keys(ctx.delta).length, 'No cambiaste ningún saldo.');
  return 'Ajuste de caja · ' + label(input.reason);
}

const handlers = {
  archiveClient,
  sale: sell,
  reserve,
  cancelReservation,
  voidSale,
  receiveStock,
  voidPurchase,
  editStock: changeStock,
  removeStock: changeStock,
  settleClientDebt: settle,
  settleProviderDebt: settle,
  payDailyExpense: expense,
  payFixedExpense: expense,
  voidExpense,
  createDebt: debt,
  editDebt: debt,
  voidDebt: debt,
  adjust,
};

async function recordOperation(db, uid, input) {
  const { type, rate, id } = input;
  check(Object.hasOwn(handlers, type), 'Operación desconocida.');
  check(Number.isFinite(rate) && rate > 0, 'Revisá la cotización del dólar.');
  check(
    typeof id === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(id),
    'Falta el identificador de la operación.',
  );
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return db.runTransaction(async (tx) => {
    const { business, actorName, can } = await access(tx, db, uid);
    check(can(permissions[type]), 'No tenés permiso para esta operación.');
    if (type === 'voidPurchase') check(can('canAccessStock'), 'Necesitás permiso de inventario.');
    const collection = (name) => business.collection(name);
    const history = collection('capital_history').doc(id);
    const previous = (await tx.get(history)).data();
    if (previous) {
      check(
        previous.actor === uid && previous.fingerprint === fingerprint,
        'La operación ya existe con otros datos.',
      );
      return { id };
    }
    const summary = collection('capital').doc('summary');
    const capital = await openingBalances(tx, business, (await tx.get(summary)).data() || {});
    const now = Timestamp.now();
    const delta = {};
    async function read(name, key) {
      const ref = collection(name).doc(validId(key));
      const data = (await tx.get(ref)).data();
      check(
        data && data.status !== 'archived',
        'El registro ya no está disponible. Actualizá la pantalla.',
      );
      return { ref, data };
    }
    const reason = await handlers[type](
      { tx, uid, collection, delta, capital, now, id, rate, read },
      input,
    );
    addWallets(capital, delta);
    for (const key of wallets) {
      check(
        !(delta[key] < 0 && capital[key] < 0),
        'Saldo insuficiente en ' + key.toUpperCase() + '. Revisá la caja.',
      );
    }
    for (const key of ['clientDebt', 'debt', 'stockUSD', 'depositsUSD']) {
      capital[key] = round(capital[key]);
      check(capital[key] >= 0, 'Saldo inconsistente. Revisá los movimientos anteriores.');
    }
    const totalCapital = round(
      inUSD(Object.fromEntries(wallets.map((k) => [k, capital[k] || 0])), rate) +
        capital.stockUSD +
        capital.clientDebt -
        capital.debt -
        capital.depositsUSD,
    );
    tx.set(summary, capital, { merge: true });
    if (
      [
        'sale',
        'voidSale',
        'receiveStock',
        'voidPurchase',
        'editStock',
        'removeStock',
        'reserve',
        'cancelReservation',
      ].includes(type)
    ) {
      tx.set(collection('catalog').doc('version'), { id });
    }
    tx.create(history, {
      timestamp: now,
      type,
      reason,
      actor: uid,
      actorName,
      fingerprint,
      delta,
      targetId: input.targetId || id,
      exchangeRate: rate,
      totalCapital,
    });
    return { id };
  });
}

module.exports = { recordOperation, access };
