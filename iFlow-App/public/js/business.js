export function money(value) {
  const magnitude = Math.abs(value);
  const cents = Math.round((magnitude + magnitude * Number.EPSILON) * 100);
  return cents === 0 ? 0 : (Math.sign(value) * cents) / 100;
}

export function localDay(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).format(date);
}

export function saleDay(sale) {
  return sale.saleDate || (sale.soldAt?.toDate ? localDay(sale.soldAt.toDate()) : '');
}

export function warranty(sale, today = localDay()) {
  const start = saleDay(sale);
  if (!start || !sale.warrantyDays) return null;
  const expires = Date.parse(start) + Number(sale.warrantyDays) * 86400000;
  if (!Number.isFinite(expires)) return null;
  return {
    expirationDate: new Date(expires).toISOString().slice(0, 10),
    diffDays: (expires - Date.parse(today)) / 86400000,
  };
}

export function saleDebt(sale) {
  const paidUSD = Object.entries(sale.paymentBreakdownUSD || {})
    .filter(([key]) => !['clientDebt', 'debtSettled'].includes(key))
    .reduce((sum, [, value]) => sum + value, 0);
  const debtAmount = sale.debtUSD ?? money(sale.total - paidUSD - (sale.tradeInValueUSD || 0));
  const outstandingBalance = Math.max(0, money(debtAmount - (sale.debtSettled || 0)));
  return { ...sale, debtAmount, outstandingBalance };
}

export function fixedBalance(expense, expenses, rate, period) {
  const paid = expenses
    .filter(
      (row) =>
        row.fixedExpenseParentId === expense.id &&
        row.date.startsWith(period) &&
        row.status !== 'reverted',
    )
    .reduce(
      (total, row) =>
        total +
        (expense.currency === 'ARS'
          ? (row.paidARS ?? row.amountUSD * (row.exchangeRateAtPayment || rate))
          : row.amountUSD),
      0,
    );
  return Math.max(0, money((expense.amount - paid) / (expense.currency === 'ARS' ? rate : 1)));
}

export function readWallets(form, selector) {
  const payment = {};
  for (const el of form.querySelectorAll(selector)) {
    const key = el.dataset.wallet || el.dataset.payment;
    const value = Number(el.value);
    if (value < 0 || !Number.isFinite(value)) throw new Error('Revisá los importes de pago.');
    if (value && key !== 'clientDebt') payment[key] = value;
  }
  return payment;
}

export function paidUSD(payment, rate) {
  return money(
    Object.entries(payment).reduce(
      (total, [key, value]) => total + (key === 'ars' || key === 'mp' ? value / rate : value),
      0,
    ),
  );
}

export function saleAmounts(state) {
  const form = document.getElementById('sale-form');
  const payment = readWallets(form, '.payment-input');
  const discount = Number(form.querySelector('#sale-discount-input').value);
  const total = money(state.sale.items.reduce((sum, item) => sum + item.salePrice, 0) - discount);
  const deposit = state.sale.depositUSD || 0;
  const trade = Number(form.querySelector('#trade-in-value')?.value || 0);
  const paid = paidUSD(payment, state.exchangeRate);
  const balance = money(total - deposit - trade - paid);
  const commission = Number(form.querySelector('#commission-amount').value);
  const percent = Number(form.querySelector('#finance-fee-percent').value);
  const fee = money((total * percent) / 100);
  const customCost = Number(form.querySelector('#custom-sale-cost')?.value || 0);
  return {
    total,
    discount,
    payment,
    deposit,
    trade,
    paid,
    balance,
    commission,
    percent,
    fee,
    customCost,
  };
}
