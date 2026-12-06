import { formatCurrency, formatDate, formatDateTime, escapeHTML } from './utils.js';
import { showModal } from './modales.js';

/**
 * Renderiza las sub-secciones de la pestaña de Clientes.
 * @param {object} state El estado actual de la aplicación.
 */
export function renderClientsSections(state) {
  renderClientsListSection(state);
  renderClientDebtsSection(state);
  renderClientDebtsHistory(state);
}

/**
 * Renderiza la lista de clientes en la sub-pestaña "Lista de Clientes".
 * AHORA INCLUYE EL ESTADO DE DEUDA EN ROJO.
 */
function renderClientsListSection(state) {
  if (!state.clients) return;

  const searchTerm = state.clientSearchTerm || '';
  let filteredClients = state.clients;
  if (searchTerm) {
    filteredClients = state.clients.filter(
      (client) =>
        (client.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (client.phone && client.phone.includes(searchTerm))
    );
  }
  const clientsList = document.getElementById('clients-list-consultas');
  const noClientsMessage = document.getElementById('no-clients-message-consultas');
  if (!clientsList || !noClientsMessage) return;

  noClientsMessage.classList.toggle('hidden', state.clients.length > 0);

  if (filteredClients.length > 0) {
    clientsList.innerHTML = filteredClients
      .map((client) => {
        // --- CÁLCULO DE DEUDA TOTAL DEL CLIENTE ---
        let totalClientDebt = 0;
        if (state.sales) {
          const clientSales = state.sales.filter((s) => s.clientId === client.id);
          clientSales.forEach((sale) => {
            const payments = sale.paymentBreakdownUSD || {};
            let totalPaidExcludingDebt = 0;
            for (const method in payments) {
              if (method !== 'clientDebt' && method !== 'debtSettled') {
                totalPaidExcludingDebt += payments[method];
              }
            }
            totalPaidExcludingDebt += sale.tradeInValueUSD || 0;

            const debtAmount = sale.total - totalPaidExcludingDebt;
            const settledAmount = sale.debtSettled || 0;
            const outstanding = debtAmount - settledAmount;

            if (outstanding > 0.01) {
              totalClientDebt += outstanding;
            }
          });
        }

        // --- HTML DEL ESTADO DE DEUDA ---
        let debtStatusHtml = '';
        if (totalClientDebt > 0.01) {
          debtStatusHtml = `
                  <div class="mt-3 p-2 bg-red-50 border border-red-200 rounded text-center">
                      <p class="text-xs text-red-500 font-semibold uppercase">Saldo Pendiente</p>
                      <p class="text-xl font-bold text-red-600">${formatCurrency(
                        totalClientDebt,
                        'USD'
                      )}</p>
                  </div>
              `;
        } else {
          debtStatusHtml = `
                  <div class="mt-3 flex items-center gap-2 text-green-600 text-sm font-medium">
                      <i class="fas fa-check-circle"></i> Al día
                  </div>
              `;
        }

        return `
            <div class="card p-4 rounded-lg flex flex-col justify-between hover:shadow-md transition-shadow bg-white border border-gray-100">
                <div>
                    <div class="flex justify-between items-start">
                        <div>
                            <p class="font-bold text-lg text-gray-800">${escapeHTML(
                              client.name
                            )}</p>
                            <p class="text-sm text-gray-500">${escapeHTML(
                              client.phone || 'Sin teléfono'
                            )}</p>
                        </div>
                        <button class="edit-client-btn text-gray-400 hover:text-blue-500 p-1" data-client='${JSON.stringify(
                          client
                        )}'>
                            <i class="fas fa-pencil-alt"></i>
                        </button>
                    </div>
                    <p class="text-xs text-gray-400 mt-1 italic">${escapeHTML(
                      client.details || ''
                    )}</p>
                    
                    ${debtStatusHtml} </div>
                
                <div class="flex items-center justify-between mt-4 pt-3 border-t">
                    <button class="view-client-history-btn btn-secondary text-xs py-1.5 px-3" data-client-id="${
                      client.id
                    }">
                        <i class="fas fa-history mr-1"></i> Historial
                    </button>
                    <button class="delete-client-btn text-red-400 hover:text-red-600 p-1" data-id="${
                      client.id
                    }" data-name="${escapeHTML(client.name)}">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
            </div>`;
      })
      .join('');
  } else {
    clientsList.innerHTML = '';
    if (noClientsMessage) noClientsMessage.classList.remove('hidden');
  }
}

/**
 * Renderiza la lista de deudas de clientes PENDIENTES con historial de pagos parciales.
 */
function renderClientDebtsSection(state) {
  const container = document.getElementById('client-debts-section-container');
  const noMessage = document.getElementById('no-client-debts-message');

  if (!container || !noMessage || !state.sales || !state.clientDebtPayments) return;

  const clientDebts = state.sales
    .map((sale) => {
      const payments = sale.paymentBreakdownUSD || {};
      let totalPaidExcludingDebt = 0;
      for (const method in payments) {
        if (method !== 'clientDebt' && method !== 'debtSettled') {
          totalPaidExcludingDebt += payments[method];
        }
      }
      totalPaidExcludingDebt += sale.tradeInValueUSD || 0;
      const debtAmount = sale.total - totalPaidExcludingDebt;
      const settledAmount = sale.debtSettled || 0;
      const outstandingBalance = debtAmount - settledAmount;

      return { ...sale, debtAmount, outstandingBalance };
    })
    .filter((sale) => sale.outstandingBalance > 0.01);

  noMessage.classList.toggle('hidden', clientDebts.length > 0);

  if (clientDebts.length === 0) {
    container.innerHTML = '';
    return;
  }

  const paymentsBySaleId = state.clientDebtPayments.reduce((acc, payment) => {
    const parentId = payment.parentId;
    if (!acc[parentId]) {
      acc[parentId] = [];
    }
    acc[parentId].push(payment);
    return acc;
  }, {});

  container.innerHTML = clientDebts
    .map((debt) => {
      const payments = paymentsBySaleId[debt.id] || [];

      const paymentHistoryHtml =
        payments.length > 0
          ? `
            <div class="payment-history-details hidden mt-3 pt-3 border-t bg-gray-50 -mx-4 px-4 pb-2">
                <h5 class="text-xs font-bold uppercase text-gray-500 mb-2">Historial de Pagos Recibidos</h5>
                <div class="space-y-2">
                    ${payments
                      .sort(
                        (a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)
                      )
                      .map(
                        (p) => `
                        <div class="bg-white border p-2 rounded-md text-xs flex justify-between items-center">
                            <div>
                                <span class="font-semibold text-green-700">+ ${formatCurrency(
                                  p.amountUSD,
                                  'USD'
                                )}</span>
                                <span class="text-gray-400 mx-1">|</span>
                                <span class="text-gray-500">${formatDateTime(p.createdAt)}</span>
                            </div>
                            <div class="text-gray-400 italic">
                                ${Object.keys(p.breakdown || {}).join(', ')}
                            </div>
                        </div>
                    `
                      )
                      .join('')}
                </div>
            </div>
        `
          : '';

      const buttonText =
        payments.length > 0 ? `Ver Pagos (${payments.length})` : 'Sin Pagos Parciales';

      return `
            <div class="debt-card-container card p-4 border-l-4 border-l-red-500 shadow-sm">
                <div class="flex justify-between items-start">
                    <div>
                        <p class="font-bold text-lg text-gray-800">${escapeHTML(
                          debt.customerName
                        )}</p>
                        <p class="text-sm text-gray-500">Venta: ${(debt.items || [])
                          .map((i) => i.model)
                          .join(', ')}</p>
                        <p class="text-xs text-gray-400">Fecha: ${formatDate(debt.saleDate)}</p>
                    </div>
                    <div class="text-right">
                        <p class="text-xs text-red-500 font-bold uppercase tracking-wide">Falta Cobrar</p>
                        <p class="font-extrabold text-3xl text-red-600">${formatCurrency(
                          debt.outstandingBalance,
                          'USD'
                        )}</p>
                        <p class="text-xs text-gray-400 mt-1">Deuda Original: ${formatCurrency(
                          debt.debtAmount,
                          'USD'
                        )}</p>
                    </div>
                </div>
                
                <div class="mt-4 pt-4 border-t flex justify-between items-center">
                    <button class="toggle-payment-history text-sm text-blue-600 hover:text-blue-800 font-medium flex items-center gap-1" ${
                      payments.length === 0 ? 'disabled style="opacity:0.5; cursor:default;"' : ''
                    }>
                        ${buttonText}
                        ${
                          payments.length > 0
                            ? '<i class="fas fa-chevron-down text-xs transition-transform"></i>'
                            : ''
                        }
                    </button>
                    <button class="settle-client-debt-btn btn-primary py-2 px-5 text-sm shadow-md bg-red-600 hover:bg-red-700 text-white transition-colors" data-sale-id="${
                      debt.id
                    }" data-balance="${debt.outstandingBalance}">
                        <i class="fas fa-hand-holding-dollar mr-2"></i> Cobrar Ahora
                    </button>
                </div>
                
                ${paymentHistoryHtml}
            </div>
        `;
    })
    .join('');
}

/**
 * Renderiza el historial de deudas de clientes SALDADAS (Pagadas por completo).
 */
function renderClientDebtsHistory(state) {
  const container = document.getElementById('client-debts-history-container');
  const noMessage = document.getElementById('no-client-debts-history-message');
  if (!container || !noMessage || !state.sales || !state.clientDebtPayments) return;

  const settledClientDebts = state.sales
    .map((sale) => {
      const payments = sale.paymentBreakdownUSD || {};
      let totalPaidExcludingDebt = 0;
      for (const method in payments) {
        if (method !== 'clientDebt' && method !== 'debtSettled') {
          totalPaidExcludingDebt += payments[method];
        }
      }
      totalPaidExcludingDebt += sale.tradeInValueUSD || 0;
      const debtAmount = sale.total - totalPaidExcludingDebt;
      const settledAmount = sale.debtSettled || 0;
      const outstandingBalance = debtAmount - settledAmount;

      if (debtAmount > 0.01 && outstandingBalance < 0.01) {
        return { ...sale, debtAmount };
      }
      return null;
    })
    .filter(Boolean);

  noMessage.classList.toggle('hidden', settledClientDebts.length > 0);
  if (settledClientDebts.length === 0) {
    container.innerHTML = '';
    return;
  }

  const paymentsBySaleId = state.clientDebtPayments.reduce((acc, payment) => {
    const parentId = payment.parentId;
    if (!acc[parentId]) acc[parentId] = [];
    acc[parentId].push(payment);
    return acc;
  }, {});

  container.innerHTML = settledClientDebts
    .sort((a, b) => (b.soldAt?.toMillis() || 0) - (a.soldAt?.toMillis() || 0))
    .map((debt) => {
      const payments = paymentsBySaleId[debt.id] || [];

      const paymentHistoryHtml =
        payments.length > 0
          ? `
                <div class="payment-history-details hidden mt-3 pt-3 border-t bg-white p-2 rounded border">
                    <h5 class="text-xs font-bold uppercase text-gray-500 mb-2">Detalle de Pagos (Saldado)</h5>
                    <div class="space-y-1">
                        ${payments
                          .sort(
                            (a, b) =>
                              (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0)
                          )
                          .map(
                            (p) => `
                            <div class="flex justify-between items-center text-xs text-gray-600 border-b border-gray-100 pb-1 last:border-0">
                                <span>${formatDateTime(p.createdAt)}</span>
                                <span class="font-mono font-bold text-green-600">${formatCurrency(
                                  p.amountUSD,
                                  'USD'
                                )}</span>
                            </div>
                        `
                          )
                          .join('')}
                    </div>
                </div>
              `
          : '<div class="hidden"></div>';

      return `
            <div class="debt-card-container card p-4 bg-green-50 border border-green-200 opacity-90">
                <div class="flex justify-between items-start">
                    <div>
                        <p class="font-bold text-lg text-gray-700">${escapeHTML(
                          debt.customerName
                        )}</p>
                        <p class="text-sm text-gray-500">Deuda original: ${formatCurrency(
                          debt.debtAmount,
                          'USD'
                        )}</p>
                    </div>
                    <div class="text-right">
                        <p class="font-bold text-lg text-green-700 flex items-center justify-end">
                            <i class="fas fa-check-circle mr-1"></i> Saldada
                        </p>
                        <p class="text-xs text-gray-400">${formatDate(debt.saleDate)}</p>
                    </div>
                </div>
                
                <div class="mt-3 pt-2 border-t">
                    <button class="toggle-payment-history text-xs text-gray-500 hover:text-gray-700 flex items-center gap-1 w-full justify-center">
                        Ver historial de pagos <i class="fas fa-chevron-down transition-transform"></i>
                    </button>
                </div>
                
                ${paymentHistoryHtml}
            </div>
        `;
    })
    .join('');
}

// --- Modales Específicos de Clientes ---

export function openAddClientModal() {
  const content = `<form id="client-form-modal" class="space-y-4"><div><label class="block text-sm">Nombre</label><input type="text" id="client-name-modal" class="form-input w-full" required></div><div><label class="block text-sm">Teléfono</label><input type="text" id="client-phone-modal" class="form-input w-full"></div><div><label class="block text-sm">Detalles</label><textarea id="client-details-modal" class="form-textarea w-full"></textarea></div></form>`;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="client-form-modal" class="btn-primary px-4 py-2">Guardar</button>
    `;
  showModal(content, 'Añadir Nuevo Cliente', footer);
}

export function openEditClientModal(client) {
  const content = `<form id="edit-client-form" class="space-y-4" data-id="${
    client.id
  }"><div><label class="block text-sm">Nombre</label><input type="text" id="edit-client-name" class="form-input w-full" value="${escapeHTML(
    client.name
  )}" required></div><div><label class="block text-sm">Teléfono</label><input type="text" id="edit-client-phone" class="form-input w-full" value="${escapeHTML(
    client.phone || ''
  )}"></div><div><label class="block text-sm">Detalles</label><textarea id="edit-client-details" class="form-textarea w-full">${escapeHTML(
    client.details || ''
  )}</textarea></div></form>`;

  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="edit-client-form" class="btn-primary px-4 py-2">Guardar</button>
    `;
  showModal(content, `Editar Cliente`, footer);
}

export function showClientHistoryModal(clientId, state) {
  const client = state.clients.find((c) => c.id === clientId);
  if (!client) return;

  const clientSales = state.sales.filter((s) => s.clientId === clientId);
  const salesHtml =
    clientSales.length > 0
      ? clientSales
          .map((sale) => {
            const profitUSD = (sale.items || []).reduce(
              (sum, item) => sum + (item.salePrice - item.phoneCost),
              0
            );
            return `<div class="bg-gray-100 p-3 rounded-md border"><p class="font-semibold">${(
              sale.items || []
            )
              .map((i) => i.model)
              .join(', ')} - ${formatDate(
              sale.saleDate
            )}</p><p class="text-sm">Venta: ${formatCurrency(
              sale.total,
              'USD'
            )} | Ganancia: ${formatCurrency(profitUSD, 'USD')}</p></div>`;
          })
          .join('')
      : '<p class="text-gray-500">Este cliente no tiene compras registradas.</p>';

  const content = `<div class="space-y-4 text-left"><p><strong>Teléfono:</strong> ${escapeHTML(
    client.phone || 'N/A'
  )}</p><p><strong>Detalles:</strong> ${escapeHTML(
    client.details || 'N/A'
  )}</p><hr><h4 class="font-semibold text-lg">Historial de Compras</h4><div class="space-y-2 max-h-64 overflow-y-auto">${salesHtml}</div></div>`;
  const footer = `<div class="text-center mt-6"><button class="btn-primary close-modal-btn px-4 py-2">Cerrar</button></div>`;
  showModal(content, `Historial de ${client.name}`, footer);
}
