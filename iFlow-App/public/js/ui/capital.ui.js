import { saleDebt, money } from '../business.js';
import { WALLET_CONFIG, setState, appState, charts } from '../state.js';
import { formatCurrency, formatDateTime, escapeHTML } from './utils.js';
import { showModal } from './modales.js';

const ITEMS_PER_PAGE = 15;

function getColorClass(value, positiveClass, neutralClass, negativeClass) {
  if (value > 0.01) {
    return positiveClass;
  } else if (value < -0.01) {
    return negativeClass;
  } else {
    return neutralClass;
  }
}

export function renderCapitalSection(state) {
  const { stock, capital, debts, exchangeRate, capitalHistory, ui } = state;
  if (!stock || !capital || !debts || !exchangeRate || !capitalHistory || !ui.capital) return;

  const { capitalPeriod, capitalCustomStartDate, capitalCustomEndDate } = ui.capital;

  document
    .querySelectorAll('.filter-btn[data-hub="capital"]')
    .forEach((btn) =>
      btn.classList.toggle('filter-btn-active', btn.dataset.period === capitalPeriod)
    );

  const customControls = document.getElementById('capital-custom-date-range-controls');
  if (customControls) {
    customControls.classList.toggle('hidden', capitalPeriod !== 'custom');
  }

  const now = new Date();
  let startDate, endDate;
  switch (capitalPeriod) {
    case 'today':
      startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
      break;
    case 'week':
      const day = now.getDay();
      startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - day + (day === 0 ? -6 : 1)
      );
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
      break;
    case 'month':
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
      break;
    case 'year':
      startDate = new Date(now.getFullYear(), 0, 1);
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date(now.getFullYear(), 11, 31);
      endDate.setHours(23, 59, 59, 999);
      break;
    case 'custom':
      startDate = capitalCustomStartDate
        ? new Date(capitalCustomStartDate + 'T00:00:00')
        : new Date(0);
      endDate = capitalCustomEndDate ? new Date(capitalCustomEndDate + 'T23:59:59') : new Date();
      break;
    default:
      startDate = new Date(0);
      endDate = new Date();
  }

  const filteredHistory = capitalHistory.filter((entry) => {
    if (!entry.timestamp || !entry.timestamp.toDate) return false;
    const entryDate = entry.timestamp.toDate();
    return entryDate >= startDate && entryDate <= endDate;
  });

  const stockValueUSD = stock.reduce(
    (sum, item) => sum + (item.phoneCost || 0) * (item.quantity ?? 1),
    0
  );
  const pendingDebts = debts.filter((debt) => debt.status !== 'saldada');
  const totalDebtUSD = pendingDebts.reduce((sum, debt) => sum + (debt.amount || 0), 0);
  const arsWalletsUSD = ((capital.ars || 0) + (capital.mp || 0)) / exchangeRate;
  const usdWallets = (capital.usd || 0) + (capital.usdt || 0);
  const deposits = (state.reservations || []).reduce((sum, r) => sum + (r.depositAmountUSD || 0), 0);
  const receivable = money((state.sales || []).reduce((sum, row) => sum + saleDebt(row).outstandingBalance, 0));
  const totalCapital = money(arsWalletsUSD + usdWallets + stockValueUSD + receivable - totalDebtUSD - deposits);
  const liquidCapitalUSD = arsWalletsUSD + usdWallets;

  const liquidCapitalEl = document.getElementById('capital-liquid');
  if (liquidCapitalEl) {
    liquidCapitalEl.textContent = formatCurrency(liquidCapitalUSD, 'USD');
    liquidCapitalEl.classList.remove(
      'text-red-600',
      'text-green-600',
      'text-gray-900',
      'text-teal-600'
    );
    liquidCapitalEl.classList.add(
      getColorClass(liquidCapitalUSD, 'text-green-600', 'text-gray-900', 'text-red-600')
    );
  }
  const capitalTotalEl = document.getElementById('capital-total');
  if (capitalTotalEl) {
    capitalTotalEl.textContent = formatCurrency(totalCapital, 'USD');
    capitalTotalEl.classList.remove('text-red-600', 'text-gray-900');
    capitalTotalEl.classList.add(
      getColorClass(totalCapital, 'text-gray-900', 'text-gray-900', 'text-red-600')
    );
  }
  const stockValueEl = document.getElementById('capital-stock-value');
  if (stockValueEl) {
    stockValueEl.textContent = formatCurrency(stockValueUSD, 'USD');
    stockValueEl.classList.remove('text-red-600', 'text-blue-600');
    stockValueEl.classList.add(
      getColorClass(stockValueUSD, 'text-blue-600', 'text-blue-600', 'text-red-600')
    );
  }

  const walletsGridEl = document.getElementById('wallets-grid');
  if (walletsGridEl)
    walletsGridEl.innerHTML = Object.entries(WALLET_CONFIG)
      .filter(([k, c]) => !c.type)
      .map(([key, config]) => {
        const value = capital[key] || 0;
        const mainColorClass = getColorClass(
          value,
          'text-gray-800',
          'text-gray-800',
          'text-red-600'
        );

        let usdConversionHtml = '';
        if (config.currency === 'ARS') {
          const valueInUSD = value / exchangeRate;
          const usdColorClass = getColorClass(
            valueInUSD,
            'text-lg text-gray-500',
            'text-lg text-gray-500',
            'text-lg text-red-600'
          );
          usdConversionHtml = ` <span class="${usdColorClass}">(${formatCurrency(
            valueInUSD,
            'USD'
          )})</span>`;
        }

        return `<div class="bg-gray-50 p-4 rounded-lg border"><p class="text-sm text-gray-500 flex items-center"><i class="${
          config.icon
        } mr-2"></i>${
          config.name
        }</p><p class="text-2xl font-semibold mt-1 ${mainColorClass}">${formatCurrency(
          value,
          config.currency
        )}${usdConversionHtml}</p></div>`;
      })
      .join('');

  const debtData = { clientDebt: receivable, debt: totalDebtUSD, depositsUSD: deposits };
  const debtsGridEl = document.getElementById('debts-grid');
  if (debtsGridEl)
    debtsGridEl.innerHTML = Object.entries(WALLET_CONFIG)
      .filter(([k, c]) => c.type)
      .map(
        ([key, config]) =>
          `<div class="bg-gray-50 p-4 rounded-lg border"><p class="text-sm text-gray-500 flex items-center"><i class="${
            config.icon
          } mr-2"></i>${config.name}</p><p class="text-2xl font-semibold mt-1 ${
            config.type === 'asset' ? 'asset' : 'liability'
          }">${formatCurrency(debtData[key] || 0, config.currency)}</p></div>`
      )
      .join('');

  renderClientDebtsList(state);
  renderOurDebtsList(state, pendingDebts);

  renderCapitalHistoryList(state, filteredHistory);
  renderCapitalEvolutionChart(filteredHistory);
}

function renderCapitalHistoryList(state, filteredHistory) {
  const container = document.getElementById('capital-history-list-container');
  const noHistoryMessage = document.getElementById('no-capital-history-message');

  if (!container || !noHistoryMessage) return;

  const page = state.ui?.pages?.capitalHistory || 1;
  const totalItemsToShow = page * ITEMS_PER_PAGE;

  noHistoryMessage.classList.toggle('hidden', filteredHistory.length > 0);
  container.classList.toggle('hidden', filteredHistory.length === 0);

  if (filteredHistory.length > 0) {
    const visibleHistory = filteredHistory.slice(0, totalItemsToShow);

    container.innerHTML = `
            <div class="overflow-x-auto">
                <table class="min-w-full text-sm">
                    <thead class="bg-gray-100">
                        <tr>
                            <th class="p-3 text-left">Fecha y Hora</th>
                            <th class="p-3 text-left">Motivo / Descripción</th>
                            <th class="p-3 text-right">Capital Total Resultante</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${visibleHistory
                          .map((entry) => {
                            const capitalValue = entry.totalCapital || 0;
                            const capitalColorClass = getColorClass(
                              capitalValue,
                              'text-gray-900',
                              'text-gray-900',
                              'text-red-600'
                            );
                            return `
                                    <tr class="border-b hover:bg-gray-50">
                                        <td class="p-3 whitespace-nowrap">${formatDateTime(
                                          entry.timestamp
                                        )}</td>
                                        <td class="p-3">${escapeHTML(entry.reason)}
          <small class="block">${escapeHTML(entry.actorName || entry.actor || '')}</small>
          <small class="block">${Object.entries(entry.delta || {}).map(([k,v]) =>
            escapeHTML(k.toUpperCase()) + ' ' + formatCurrency(v, k === 'mp' ? 'ARS' : k.toUpperCase())).join(' · ')}</small></td>
                                        <td class="p-3 text-right font-semibold ${capitalColorClass}">${formatCurrency(
                              capitalValue,
                              'USD'
                            )}</td>
                                    </tr>
                                `;
                          })
                          .join('')}
                    </tbody>
                </table>
            </div>
            ${
              filteredHistory.length > totalItemsToShow
                ? `<div class="mt-6 text-center">
                      <button class="load-more-btn btn-secondary py-2 px-6" data-list-key="capitalHistory">Mostrar más</button>
                   </div>`
                : ''
            }
        `;
  } else {
    container.innerHTML = '';
  }
}

function renderClientDebtsList(state) {
  if (!state.sales) return;
  const clientDebts = state.sales.map(saleDebt)
    .map(row => ({ ...row, balanceUSD: row.outstandingBalance }))
    .filter(row => row.balanceUSD > 0);

  const clientDebtsListEl = document.getElementById('client-debts-list');
  if (!clientDebtsListEl) return;
  clientDebtsListEl.innerHTML =
    clientDebts.length === 0
      ? `<p class="text-gray-500 text-center py-4">No hay deudas de clientes.</p>`
      : clientDebts
          .map(
            (debt) => `
            <div class="bg-gray-50 p-3 rounded-lg flex justify-between items-center border">
                <div>
                    <p class="font-semibold">${escapeHTML(debt.customerName)}</p>
                    <p class="text-xs text-gray-500">${(debt.items || [])
                      .map((i) => i.model)
                      .join(', ')}</p>
                </div>
                <div class="flex items-center gap-2">
                    <p class="font-bold text-yellow-500">${formatCurrency(
                      debt.balanceUSD,
                      'USD'
                    )}</p>
                    <button class="settle-client-debt-btn btn-primary text-xs py-1 px-2" data-sale-id="${
                      debt.id
                    }" data-balance="${debt.balanceUSD}">Saldar</button>
                </div>
            </div>`
          )
          .join('');
}

function renderOurDebtsList(state, pendingDebts) {
  const ourDebtsListEl = document.getElementById('our-debts-list');
  if (!ourDebtsListEl || !pendingDebts) return;

  ourDebtsListEl.innerHTML =
    pendingDebts.length === 0
      ? `<p class="text-gray-500 text-center py-4">No hay deudas a proveedores.</p>`
      : pendingDebts
          .map(
            (debt) => `
            <div class="bg-gray-50 p-3 rounded-lg flex justify-between items-center border">
                <div>
                    <p class="font-semibold">${escapeHTML(debt.debtorName)}</p>
                    <p class="text-xs text-gray-500">${escapeHTML(debt.description)}</p>
                </div>
                <div class="flex items-center gap-2">
                    <p class="font-bold text-red-500">${formatCurrency(debt.amount, 'USD')}</p>
                    <button class="settle-our-debt-btn btn-primary text-xs py-1 px-2" data-debt-id="${
                      debt.id
                    }">Saldar</button>
                </div>
            </div>`
          )
          .join('');
}

/**
 * Abre el modal para ajustar los saldos de capital.
 * (CLIENT DEBT ELIMINADO DEL MAPEO)
 */
export function openAdjustCapitalModal(state) {
  const content = `
         <form id="adjust-capital-form" class="space-y-4">
           <p class="text-sm">Ingresá el saldo final de las cajas a corregir. Se guardan solo las que cambies.</p>
            ${Object.entries(WALLET_CONFIG)
              // Filtramos para que NO muestre 'clientDebt'
              .filter(([k, c]) => !c.type)
              .map(
                ([key, config]) =>
                  `<div>
                            <label class="block text-sm">${config.name}</label>
                 <input type="number" min="0" step="0.01" required id="adjust-${key}" class="form-input w-full" value="${state.capital[key] || 0}">
                        </div>`
              )
              .join('')}
            <div>
                <label class="block text-sm font-medium text-gray-700">Motivo del Ajuste</label>
                <textarea id="adjust-capital-reason" class="form-textarea w-full mt-1" rows="3" placeholder="Ej: Corrección de caja, inversión inicial..." required></textarea>
            </div>
        </form>
    `;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="adjust-capital-form" class="btn-primary px-4 py-2">Guardar</button>
    `;
  showModal(content, 'Ajustar Saldos', footer);
}

function renderCapitalEvolutionChart(filteredHistory) {
  const canvasEl = document.getElementById('capital-evolution-chart');
  if (!canvasEl) return;

  const ctx = canvasEl.getContext('2d');

  if (charts.capitalEvolution) {
    charts.capitalEvolution.destroy();
    charts.capitalEvolution = null;
  }

  if (filteredHistory.length === 0) {
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    return;
  }

  const chronologicalHistory = [...filteredHistory].reverse();
  const labels = chronologicalHistory.map((entry) => entry.timestamp.toDate());
  const dataPoints = chronologicalHistory.map((entry) => entry.totalCapital);

  charts.capitalEvolution = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Capital Total (USD)',
          data: dataPoints,
          borderColor: '#16a34a',
          backgroundColor: 'rgba(22, 163, 74, 0.1)',
          fill: true,
          tension: 0.3,
          pointBackgroundColor: '#16a34a',
          pointRadius: dataPoints.length < 50 ? 4 : 2,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      scales: {
        x: {
          type: 'time',
          time: {
            unit: 'day',
            tooltipFormat: 'dd/MM/yyyy HH:mm',
            displayFormats: {
              day: 'dd MMM',
            },
          },
          title: {
            display: true,
            text: 'Fecha',
          },
          grid: {
            display: false,
          },
        },
        y: {
          title: {
            display: true,
            text: 'Capital Total (USD)',
          },
          ticks: {
            callback: function (value, index, values) {
              return new Intl.NumberFormat('en-US', {
                style: 'currency',
                currency: 'USD',
                notation: 'compact',
              }).format(value);
            },
          },
        },
      },
      plugins: {
        legend: {
          display: false,
        },
        tooltip: {
          callbacks: {
            title: function (context) {
              return context[0].label;
            },
            label: function (context) {
              let label = context.dataset.label || '';
              if (label) {
                label += ': ';
              }
              if (context.parsed.y !== null) {
                label += formatCurrency(context.parsed.y, 'USD');
              }
              return label;
            },
          },
        },
      },
    },
  });
}
