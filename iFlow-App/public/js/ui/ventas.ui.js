import { appState, setState, DEFAULT_CATEGORIES } from '../state.js';
import { formatCurrency, formatDate, formatDateTime, escapeHTML } from './utils.js';
import { showModal } from './modales.js';
import { generateAttributeInputHTML } from './inventario.ui.js';
import { openAddClientModal } from './clientes.ui.js';

/**
 * Renderiza la sección de "Nueva Venta".
 */
export function renderSalesSection(state) {
  if (!state.clients || !state.stock || !state.salespeople) return;
  const { clients, stock, sale, salespeople } = state;

  // 1. Buscador de Clientes
  const clientSearchInput = document.getElementById('client-search-input-sale');
  const clientSearchResults = document.getElementById('client-search-results');
  const selectedClientDisplay = document.getElementById('selected-client-display');
  const addClientBtn = document.getElementById('add-client-from-sale-btn');

  if (clientSearchInput && clientSearchResults && selectedClientDisplay && addClientBtn) {
    if (clientSearchInput.value !== sale.clientSearchTerm) {
      clientSearchInput.value = sale.clientSearchTerm;
    }

    if (sale.selectedClient) {
      selectedClientDisplay.innerHTML = `
        <div class="p-3 bg-green-100 border border-green-300 rounded-md flex justify-between items-center">
            <div>
                <p class="font-bold text-green-900">${escapeHTML(sale.selectedClient.name)}</p>
                <p class="text-sm text-green-700">${escapeHTML(
                  sale.selectedClient.phone || 'Sin teléfono'
                )}</p>
            </div>
            <button type="button" id="remove-selected-client-btn" class="text-red-500 hover:text-red-700 p-2">
                <i class="fas fa-times-circle fa-lg"></i>
            </button>
        </div>`;
      clientSearchInput.classList.add('hidden');
      addClientBtn.classList.add('hidden');
      clientSearchResults.classList.add('hidden');
    } else {
      selectedClientDisplay.innerHTML = '';
      clientSearchInput.classList.remove('hidden');
      addClientBtn.classList.remove('hidden');

      if (sale.clientSearchTerm && sale.clientSearchTerm.length > 0) {
        const filteredClients = clients.filter(
          (c) =>
            (c.name || '').toLowerCase().includes(sale.clientSearchTerm.toLowerCase()) ||
            (c.phone && c.phone.includes(sale.clientSearchTerm))
        );
        clientSearchResults.innerHTML =
          filteredClients.length > 0
            ? filteredClients
                .map(
                  (c) =>
                    `<div class="p-3 hover:bg-gray-100 cursor-pointer client-result-item border-b last:border-0" data-client='${JSON.stringify(
                      c
                    )}'>
                      <p class="font-medium">${escapeHTML(c.name)}</p>
                      <p class="text-xs text-gray-500">${escapeHTML(c.phone || '')}</p>
                   </div>`
                )
                .join('')
            : `<div class="p-3 text-gray-500 text-center">No se encontraron clientes.</div>`;
        clientSearchResults.classList.remove('hidden');
      } else {
        clientSearchResults.classList.add('hidden');
      }
    }
  }

  // 2. Buscador de Productos en Stock
  const stockSearchInput = document.getElementById('stock-search-input-sale');
  const stockSearchResults = document.getElementById('stock-search-results-sale');

  if (stockSearchInput && stockSearchResults) {
    if (stockSearchInput.value !== sale.stockSearchTerm) {
      stockSearchInput.value = sale.stockSearchTerm;
    }

    if (sale.stockSearchTerm && sale.stockSearchTerm.length > 0) {
      const itemsInCartIds = (sale.items || []).map((i) => i.id);

      const filteredStock = stock.filter((item) => {
        const attributesString = Object.values(item.attributes || {})
          .join(' ')
          .toLowerCase();
        const searchTerm = (sale.stockSearchTerm || '').toLowerCase();
        return (
          item.status !== 'reservado' &&
          (item.quantity || 0) > 0 &&
          !itemsInCartIds.includes(item.id) &&
          ((item.model || '').toLowerCase().includes(searchTerm) ||
            (item.serialNumber || '').toLowerCase().includes(searchTerm) ||
            item.category.toLowerCase().includes(searchTerm) ||
            attributesString.includes(searchTerm))
        );
      });

      stockSearchResults.innerHTML =
        filteredStock.length > 0
          ? filteredStock
              .map((item) => {
                const displayModel =
                  item.attributes?.['Producto'] || item.attributes?.['Modelo'] || item.model;
                return `
                    <div class="p-3 hover:bg-gray-100 cursor-pointer stock-result-item border-b last:border-0" data-stock='${JSON.stringify(
                      item
                    )}'>
                        <div class="flex justify-between items-center">
                            <div>
                                <p class="font-bold text-gray-800">${escapeHTML(
                                  displayModel
                                )} <span class="font-normal text-gray-500 text-sm">(${escapeHTML(
                  item.category
                )})</span></p>
                                <p class="text-xs text-gray-500 font-mono">${escapeHTML(
                                  item.serialNumber
                                )}</p>
                            </div>
                            <div class="text-right">
                                <p class="text-sm font-bold text-gray-700">Stock: ${
                                  item.quantity || 0
                                }</p>
                                <p class="text-xs text-green-600 font-medium">P. Sug: ${formatCurrency(
                                  item.suggestedSalePrice,
                                  'USD'
                                )}</p>
                            </div>
                        </div>
                    </div>`;
              })
              .join('')
          : `<div class="p-3 text-gray-500 text-center">No se encontraron productos en stock.</div>`;
      stockSearchResults.classList.remove('hidden');
    } else {
      stockSearchResults.classList.add('hidden');
    }
  }

  // 3. Carrito de Items
  const saleItemsList = document.getElementById('sale-items-list');
  if (saleItemsList) {
    if (sale.items && sale.items.length > 0) {
      saleItemsList.innerHTML = sale.items
        .map((item, index) => {
          const displayModel =
            item.attributes?.['Producto'] || item.attributes?.['Modelo'] || item.model;

          // NOTA: Aquí ya NO se muestran costos ni ganancias (Punto 5)
          return `
                <div class="p-3 bg-white border border-gray-200 rounded-lg flex flex-col gap-2 shadow-sm mb-2">
                    <div class="flex items-center justify-between gap-4">
                        <div class="flex-grow flex items-center gap-3">
                            <button type="button" class="view-item-details-btn text-blue-500 hover:text-blue-700" data-item-index="${index}" title="Ver detalles">
                                <i class="fas fa-info-circle fa-lg"></i>
                            </button>
                            <div>
                                <p class="font-semibold text-gray-800">${escapeHTML(
                                  displayModel
                                )}</p>
                                <p class="text-xs text-gray-500 font-mono">${escapeHTML(
                                  item.serialNumber
                                )}</p>
                            </div>
                        </div>
                        <div class="flex items-center gap-2">
                            <label class="text-sm font-medium text-gray-600">Precio:</label>
                            <input type="number" step="0.01" value="${
                              item.salePrice || item.suggestedSalePrice || 0
                            }" class="form-input p-2 w-32 text-right font-bold text-gray-800 border rounded sale-item-price" data-index="${index}">
                        </div>
                        <button type="button" class="remove-sale-item-btn text-red-500 hover:text-red-700 p-2" data-index="${index}" title="Quitar producto">
                            <i class="fas fa-trash fa-lg"></i>
                        </button>
                    </div>
                </div>
              `;
        })
        .join('');
    } else {
      saleItemsList.innerHTML = `<div class="text-center py-8 bg-gray-50 rounded-lg border border-dashed border-gray-300 text-gray-500">
            <i class="fas fa-shopping-cart fa-2x mb-2 opacity-50"></i>
            <p>El carrito está vacío. Busca productos arriba para agregarlos.</p>
        </div>`;
    }
  }

  // 4. Selector de Vendedores
  const salespersonSelector = document.getElementById('salesperson-selector');
  const commissionContainer = document.getElementById('commission-container');

  if (salespersonSelector && commissionContainer) {
    salespersonSelector.innerHTML = '<option value="">Ninguno (Venta Directa)</option>';
    salespeople.forEach((person) => {
      const option = document.createElement('option');
      option.value = person.id;
      option.textContent = person.name;
      if (sale.salespersonId === person.id) {
        option.selected = true;
      }
      salespersonSelector.appendChild(option);
    });

    commissionContainer.classList.toggle('hidden', !sale.salespersonId);

    const commissionInput = document.getElementById('commission-amount');
    if (commissionInput && !sale.salespersonId) {
      commissionInput.value = 0;
    }
  }

  // Limpieza
  const financeDiv = document.querySelector('#finance-fee-container');
  if (financeDiv) financeDiv.remove();

  // 5. Listeners de Tiempo Real
  const realtimeSelectors = [
    '.payment-input',
    '#commission-amount',
    '#sale-discount-input',
    '#sale-costs-input',
    '#trade-in-value',
    '#trade-in-sug-price',
  ];

  document.querySelectorAll(realtimeSelectors.join(', ')).forEach((input) => {
    // Usamos oninput para evitar acumulación de listeners y asegurar reacción inmediata
    input.oninput = () => updateSaleBalance(state);
  });

  document.querySelectorAll('.sale-item-price').forEach((input) => {
    input.oninput = (e) => {
      const index = parseInt(e.target.dataset.index, 10);
      const newPrice = parseFloat(e.target.value) || 0;
      const newItems = [...state.sale.items];
      if (newItems[index]) {
        newItems[index].salePrice = newPrice;
        state.sale.items = newItems;
      }
      updateSaleBalance(state);
    };
  });

  updateSaleBalance(state);
}

/**
 * Renderiza el historial de ventas.
 */
export function renderSalesHistory(state) {
  if (!state.sales) return;
  const container = document.getElementById('sales-list-container');
  const noSalesMessage = document.getElementById('no-sales-message');
  const searchInput = document.getElementById('sales-search-input');

  if (!container || !noSalesMessage || !searchInput) return;

  if (searchInput.value !== state.salesSearchTerm) {
    searchInput.value = state.salesSearchTerm;
  }

  const searchTerm = (state.salesSearchTerm || '').toLowerCase();
  const filteredSales = state.sales.filter((sale) => {
    if (!searchTerm) return true;
    const searchInClient = (sale.customerName || '').toLowerCase().includes(searchTerm);
    const searchInItems = (sale.items || []).some(
      (item) =>
        (item.model || '').toLowerCase().includes(searchTerm) ||
        (item.serialNumber && item.serialNumber.toLowerCase().includes(searchTerm))
    );
    return searchInClient || searchInItems;
  });

  noSalesMessage.classList.toggle('hidden', state.sales.length > 0);
  container.classList.toggle('hidden', filteredSales.length === 0 && searchTerm);

  if (filteredSales.length === 0) {
    container.innerHTML = searchTerm
      ? `<p class="text-center text-gray-500 py-8">No se encontraron ventas para "${escapeHTML(
          state.salesSearchTerm
        )}".</p>`
      : '';
    return;
  }

  const salesByDay = filteredSales.reduce((acc, sale) => {
    const date =
      sale.saleDate ||
      (sale.soldAt ? new Date(sale.soldAt.seconds * 1000).toISOString().split('T')[0] : 'nodate');
    if (!acc[date]) {
      acc[date] = [];
    }
    acc[date].push(sale);
    return acc;
  }, {});

  const sortedDays = Object.keys(salesByDay).sort((a, b) => new Date(b) - new Date(a));

  container.innerHTML = sortedDays
    .map((day) => {
      const salesOfTheDay = salesByDay[day];
      const dayTotal = salesOfTheDay.reduce((sum, s) => sum + (s.total || 0), 0);

      const dayProfit = salesOfTheDay.reduce((sum, s) => {
        const itemsCost = (s.items || []).reduce((itemSum, i) => itemSum + (i.phoneCost || 0), 0);
        const commission = s.commissionUSD || 0;
        const financeFee = s.financeFeeUSD || 0;
        return sum + ((s.total || 0) - itemsCost - commission - financeFee);
      }, 0);

      return `
        <div class="day-group mt-8 first:mt-0">
            <div class="flex justify-between items-center bg-gray-100 p-3 rounded-t-lg border-b">
                <h3 class="text-xl font-bold text-gray-700">${formatDate(day)}</h3>
                <div class="text-right">
                    <p class="text-sm text-gray-600">Total Día: <span class="font-semibold">${formatCurrency(
                      dayTotal,
                      'USD'
                    )}</span></p>
                    <p class="text-sm text-gray-600">Ganancia Neta Día: <span class="font-semibold ${
                      dayProfit >= 0 ? 'text-green-600' : 'text-red-600'
                    }">${formatCurrency(dayProfit, 'USD')}</span></p>
                </div>
            </div>
            <div class="space-y-4 p-4 bg-white rounded-b-lg shadow-sm border border-t-0">
                ${salesOfTheDay.map((sale) => renderSaleCard(sale)).join('')}
            </div>
        </div>
      `;
    })
    .join('');
}

function renderSaleCard(sale) {
  const itemsCost = (sale.items || []).reduce((sum, i) => sum + (i.phoneCost || 0), 0);
  const grossProfit = (sale.total || 0) - itemsCost;
  const netProfit = grossProfit - (sale.commissionUSD || 0) - (sale.financeFeeUSD || 0);

  let daysSinceSaleHtml =
    '<span class="text-xs bg-gray-200 text-gray-700 px-2 py-1 rounded-full">Garantía N/A</span>';
  const saleDate =
    sale.soldAt?.toDate() || (sale.saleDate ? new Date(sale.saleDate + 'T12:00:00Z') : null);

  if (saleDate && sale.warrantyDays) {
    const today = new Date();
    const expirationDate = new Date(saleDate);
    expirationDate.setDate(saleDate.getDate() + sale.warrantyDays);
    today.setHours(0, 0, 0, 0);
    expirationDate.setHours(23, 59, 59, 999);

    const diffTime = expirationDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays >= 0) {
      daysSinceSaleHtml = `<span class="text-xs bg-green-100 text-green-800 px-2 py-1 rounded-full" title="Vence el ${expirationDate.toLocaleDateString(
        'es-AR'
      )}">Garantía: ${diffDays} día(s)</span>`;
    } else {
      daysSinceSaleHtml = `<span class="text-xs bg-red-100 text-red-800 px-2 py-1 rounded-full" title="Venció el ${expirationDate.toLocaleDateString(
        'es-AR'
      )}">Garantía Vencida</span>`;
    }
  }

  return `
      <div class="sale-card border p-4 rounded-lg hover:shadow-md transition-shadow bg-white" data-sale-id="${
        sale.id
      }">
          <div class="flex justify-between items-start cursor-pointer" data-action="open-details">
              <div>
                  <p class="font-bold text-lg text-gray-800">${escapeHTML(sale.customerName)}</p>
                  <p class="text-sm text-gray-500">${(sale.items || [])
                    .map((i) =>
                      escapeHTML(i.attributes?.['Producto'] || i.attributes?.['Modelo'] || i.model)
                    )
                    .join(', ')}</p>
                  ${
                    sale.salespersonName
                      ? `<p class="text-xs text-blue-600 mt-1"><i class="fas fa-user-tie mr-1"></i> ${escapeHTML(
                          sale.salespersonName
                        )}</p>`
                      : ''
                  }
              </div>
              <div class="text-right flex-shrink-0 ml-4">
                  <p class="text-xl font-bold text-gray-900">${formatCurrency(
                    sale.total,
                    'USD'
                  )}</p>
                  <p class="text-sm ${
                    netProfit >= 0 ? 'text-green-600' : 'text-red-600'
                  }">Ganancia Neta: ${formatCurrency(netProfit, 'USD')}</p>
              </div>
          </div>
          <div class="mt-3 pt-3 border-t flex justify-between items-center">
              ${daysSinceSaleHtml}
              <div class="flex gap-2">
                   <button class="delete-sale-btn btn-danger text-xs py-1 px-2 rounded transition-colors hover:bg-red-600 hover:text-white" data-sale-id="${
                     sale.id
                   }">Anular Venta</button>
              </div>
          </div>
      </div>
    `;
}

/**
 * Actualiza el resumen de la venta en tiempo real.
 */
export function updateSaleBalance(state) {
  const { sale, exchangeRate } = state;
  const summaryEl = document.getElementById('sale-summary');

  if (!summaryEl || !exchangeRate) return;

  let subtotal = 0;
  const priceInputs = document.querySelectorAll('.sale-item-price');
  if (priceInputs.length > 0) {
    priceInputs.forEach((input) => {
      subtotal += parseFloat(input.value) || 0;
    });
  } else {
    subtotal = (sale.items || []).reduce((sum, item) => sum + (item.salePrice || 0), 0);
  }

  const commissionInput = document.getElementById('commission-amount');
  const commission = commissionInput ? parseFloat(commissionInput.value) || 0 : 0;
  const totalSalePrice = subtotal;
  const costTotal = (sale.items || []).reduce((sum, item) => sum + (item.phoneCost || 0), 0);
  const netProfit = totalSalePrice - costTotal - commission;

  const tradeInValueInput = document.getElementById('trade-in-value');
  const hasTradeInChecked = document.getElementById('has-trade-in')?.checked;
  const tradeInValueUSD =
    hasTradeInChecked && tradeInValueInput ? parseFloat(tradeInValueInput.value) || 0 : 0;

  let totalPaidViaMethods = 0;
  document.querySelectorAll('.payment-input').forEach((input) => {
    const value = parseFloat(input.value.replace(',', '.')) || 0;
    const type = input.dataset.payment;
    if (type === 'ars' || type === 'mp') {
      const valueUSD = value / exchangeRate;
      totalPaidViaMethods += valueUSD;
      const displayElement = document.getElementById(`${type}-usd-display`);
      if (displayElement) {
        displayElement.textContent = value > 0 ? `~ ${formatCurrency(valueUSD, 'USD')}` : '';
      }
    } else {
      totalPaidViaMethods += value;
    }
  });

  const totalReceived = totalPaidViaMethods + tradeInValueUSD;
  const balance = totalSalePrice - totalReceived;

  let balanceHtml = '';
  if (balance > 0.01) {
    balanceHtml = `
      <div class="flex justify-between items-center font-bold text-xl text-red-600 mt-4 p-3 border border-red-200 bg-red-50 rounded-lg">
          <span>Falta Pagar:</span> <span>${formatCurrency(balance, 'USD')}</span>
      </div>
      <p class="text-xs text-red-500 text-right mt-1">* La diferencia se registrará como deuda.</p>`;
  } else if (balance < -0.01) {
    const changeAmountUSD = Math.abs(balance);
    const previousSelection = document.getElementById('change-source-selector')?.value || 'ars';

    balanceHtml = `
      <div class="mt-4 p-4 bg-blue-50 border border-blue-200 rounded-lg shadow-sm">
          <div class="flex justify-between items-center font-bold text-xl text-blue-700 mb-3">
              <span>VUELTO A DAR:</span> <span>${formatCurrency(changeAmountUSD, 'USD')}</span>
          </div>
          
          <label class="block text-sm text-gray-700 mb-1 font-semibold">¿Desde qué caja sale el vuelto?</label>
          <select id="change-source-selector" class="form-select w-full p-2 border-blue-300 rounded text-blue-900 bg-white focus:ring-2 focus:ring-blue-500">
              <option value="ars" ${
                previousSelection === 'ars' ? 'selected' : ''
              }>Efectivo ARS (aprox. ${formatCurrency(
      changeAmountUSD * exchangeRate,
      'ARS'
    )})</option>
              <option value="usd" ${
                previousSelection === 'usd' ? 'selected' : ''
              }>Dólares USD (${formatCurrency(changeAmountUSD, 'USD')})</option>
              <option value="mp" ${
                previousSelection === 'mp' ? 'selected' : ''
              }>Mercado Pago (Digital)</option>
              <option value="usdt" ${previousSelection === 'usdt' ? 'selected' : ''}>USDT</option>
          </select>
          <p class="text-xs text-gray-500 mt-2"><i class="fas fa-info-circle mr-1"></i> El sistema restará automáticamente el vuelto de la caja seleccionada.</p>
      </div>`;
  } else {
    balanceHtml = `
      <div class="flex justify-between items-center font-bold text-xl text-green-600 mt-4 p-3 border border-green-200 bg-green-50 rounded-lg">
          <span>Pago Exacto:</span> <span>${formatCurrency(0, 'USD')}</span>
      </div>`;
  }

  // Resumen limpio
  summaryEl.innerHTML = `
      <div class="flex justify-between items-center text-sm text-gray-700">
          <span>Subtotal Productos:</span> 
          <span class="font-medium">${formatCurrency(subtotal, 'USD')}</span>
      </div>
      ${
        tradeInValueUSD > 0
          ? `<div class="flex justify-between items-center text-sm text-blue-600 font-medium mt-1">
                <span>Canje (Crédito a favor):</span> 
                <span>-${formatCurrency(tradeInValueUSD, 'USD')}</span>
             </div>`
          : ''
      }
      
      <div class="border-t my-3"></div>
      
      <div class="flex justify-between items-center font-bold text-2xl text-gray-900">
          <span>TOTAL A COBRAR:</span> 
          <span>${formatCurrency(totalSalePrice - tradeInValueUSD, 'USD')}</span>
      </div>
      
      <div class="flex justify-between items-center text-sm text-gray-600 mt-2">
          <span>Total Ingresado (Medios de Pago):</span> 
          <span class="font-medium text-gray-800">${formatCurrency(
            totalPaidViaMethods,
            'USD'
          )}</span>
      </div>
      
      ${balanceHtml}
    `;

  const changeSelector = document.getElementById('change-source-selector');
  if (changeSelector) {
    changeSelector.addEventListener('change', () => updateSaleBalance(state));
  }
}

export function toggleTradeInDetails() {
  const tradeInCheckbox = document.getElementById('has-trade-in');
  const tradeInDetailsEl = document.getElementById('trade-in-details');
  if (!tradeInCheckbox || !tradeInDetailsEl) return;
  const show = tradeInCheckbox.checked;

  if (show) {
    const allCategories = [...(appState.categories || []), ...DEFAULT_CATEGORIES].filter(
      (value, index, self) => index === self.findIndex((t) => t.id === value.id)
    );
    const categoryOptions =
      '<option value="">-- Seleccionar --</option>' +
      allCategories
        .map((cat) => `<option value="${escapeHTML(cat.name)}">${escapeHTML(cat.name)}</option>`)
        .join('');

    tradeInDetailsEl.innerHTML = `
          <h4 class="text-lg font-semibold text-gray-700 mb-2">Detalles del Equipo Recibido</h4>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                  <label class="text-sm">Categoría</label>
                  <select id="trade-in-category" class="form-select w-full p-2 mt-1 border rounded">${categoryOptions}</select>
              </div>
              <div>
                  <label class="text-sm">N/S (Opcional)</label>
                  <input type="text" id="trade-in-serial" class="form-input w-full p-2 mt-1 border rounded">
              </div>
              <div>
                  <label class="text-sm font-bold text-blue-700">Valor de Toma (USD)</label>
                  <input type="number" step="0.01" id="trade-in-value" class="form-input w-full p-2 mt-1 border border-blue-300 rounded font-bold" value="0" required>
              </div>
              <div>
                  <label class="text-sm">P. Venta Sugerido (USD)</label>
                  <input type="number" step="0.01" id="trade-in-sug-price" class="form-input w-full p-2 mt-1 border rounded">
              </div>
              <div class="md:col-span-2">
                  <label class="text-sm">Detalles Adicionales</label>
                  <textarea id="trade-in-details-input" rows="1" class="form-textarea w-full p-2 mt-1 border rounded"></textarea>
              </div>
          </div>
          <div id="trade-in-attributes-container" class="mt-4 pt-4 border-t grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"></div>
        `;

    const tradeInCategorySelect = document.getElementById('trade-in-category');
    if (tradeInCategorySelect) {
      tradeInCategorySelect.addEventListener('change', renderTradeInAttributes);
    }

    const tradeInValueInput = document.getElementById('trade-in-value');
    if (tradeInValueInput) {
      tradeInValueInput.addEventListener('input', () => updateSaleBalance(appState));
    }
  }

  tradeInDetailsEl.classList.toggle('hidden', !show);

  if (!show) {
    const tradeInValue = document.getElementById('trade-in-value');
    if (tradeInValue) {
      tradeInValue.value = 0;
    }
    tradeInDetailsEl.innerHTML = '';
  }

  updateSaleBalance(appState);
}

export function renderTradeInAttributes() {
  const categorySelect = document.getElementById('trade-in-category');
  const attributesContainer = document.getElementById('trade-in-attributes-container');
  if (!categorySelect || !attributesContainer) return;

  const currentValues = {};
  document
    .querySelectorAll(
      '#trade-in-details select, #trade-in-details input, #trade-in-details textarea'
    )
    .forEach((el) => {
      if (el.id) currentValues[el.id] = el.value;
    });

  const selectedCategoryName = categorySelect.value;
  if (!selectedCategoryName) {
    attributesContainer.innerHTML =
      '<p class="text-sm text-gray-400 col-span-full">Selecciona una categoría para ver sus atributos.</p>';
    return;
  }

  const allCategories = [...(appState.categories || []), ...DEFAULT_CATEGORIES].filter(
    (value, index, self) => index === self.findIndex((t) => t.id === value.id)
  );
  const selectedCategory = allCategories.find((c) => c.name === selectedCategoryName);

  if (selectedCategory && selectedCategory.attributes) {
    attributesContainer.innerHTML = selectedCategory.attributes
      .map((attr) => generateAttributeInputHTML(attr, currentValues, 'tradein'))
      .join('');
  } else {
    attributesContainer.innerHTML = '';
  }
}

export function renderReservationsSection(state) {
  if (!state.reservations) return;

  const container = document.getElementById('reservations-list-container');
  const noMessage = document.getElementById('no-reservations-message');
  const searchInput = document.getElementById('reservations-search-input');

  if (!container || !noMessage || !searchInput) return;

  if (searchInput.value !== state.reservationsSearchTerm) {
    searchInput.value = state.reservationsSearchTerm;
  }

  const searchTerm = (state.reservationsSearchTerm || '').toLowerCase();
  const filteredReservations = state.reservations.filter(
    (res) =>
      (res.customerName || '').toLowerCase().includes(searchTerm) ||
      (res.item?.model || '').toLowerCase().includes(searchTerm)
  );

  noMessage.classList.toggle('hidden', state.reservations.length > 0);
  container.classList.toggle('hidden', filteredReservations.length === 0 && searchTerm.length > 0);

  if (filteredReservations.length === 0) {
    if (searchTerm) {
      container.innerHTML = `<p class="text-center text-gray-500 py-8">No se encontraron reservas para "${escapeHTML(
        searchTerm
      )}".</p>`;
    } else {
      container.innerHTML = '';
    }
    return;
  }

  container.innerHTML = filteredReservations
    .map((res) => {
      const depositText = res.hasDeposit
        ? `<span class="font-semibold text-green-700">${formatCurrency(
            res.depositAmountUSD,
            'USD'
          )}</span>`
        : '<span class="text-gray-500">No</span>';

      const itemModel = res.item?.model || 'Producto Desconocido';
      const itemPrice = res.item?.suggestedSalePrice || 0;
      const isCustomBadge = res.isCustomItem
        ? '<span class="text-xs bg-blue-100 text-blue-800 px-2 rounded-full ml-2">Por Encargo</span>'
        : '';

      return `
            <div class="bg-white p-4 rounded-lg border shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div class="flex-grow">
                    <p class="font-bold text-lg">${escapeHTML(itemModel)}${isCustomBadge}</p>
                    <p class="text-sm text-gray-600">Para: <span class="font-semibold">${escapeHTML(
                      res.customerName
                    )}</span></p>
                    <p class="text-xs text-gray-500">Reservado el: ${formatDateTime(
                      res.createdAt
                    )}</p>
                    ${
                      res.notes
                        ? `<p class="text-xs text-gray-500 mt-1 italic">Nota: ${escapeHTML(
                            res.notes
                          )}</p>`
                        : ''
                    }
                </div>
                <div class="flex-shrink-0 text-left md:text-right">
                    <p class="text-sm">Precio Sug.: <span class="font-bold">${formatCurrency(
                      itemPrice,
                      'USD'
                    )}</span></p>
                    <p class="text-sm">Seña: ${depositText}</p>
                </div>
                <div class="flex-shrink-0 flex items-center gap-2 w-full md:w-auto mt-3 md:mt-0">
                    <button class="cancel-reservation-btn btn-danger py-2 px-3 text-sm flex-1 md:flex-none" data-id="${
                      res.id
                    }"><i class="fas fa-times mr-1"></i> Cancelar</button>
                    <button class="finalize-sale-from-reservation-btn btn-primary py-2 px-3 text-sm flex-1 md:flex-none" data-id="${
                      res.id
                    }"><i class="fas fa-check mr-1"></i> Finalizar Venta</button>
                </div>
            </div>
          `;
    })
    .join('');
}

export function renderSalespeopleSection(state) {
  if (!state.salespeople) return;

  const { salespeople, salespeopleSearchTerm, ui } = state;
  const listView = document.getElementById('salespeople-list-view');
  const detailView = document.getElementById('salesperson-detail-view');

  if (!listView || !detailView) return;

  if (ui.selectedSalespersonId) {
    listView.classList.add('hidden');
    detailView.classList.remove('hidden');
    renderSalespersonDetailView(state);
    return;
  }

  listView.classList.remove('hidden');
  detailView.classList.add('hidden');

  const container = document.getElementById('salespeople-list-container');
  const noMessage = document.getElementById('no-salespeople-message');
  const searchInput = document.getElementById('salespeople-search-input');

  if (!container || !noMessage || !searchInput) return;

  if (searchInput.value !== salespeopleSearchTerm) {
    searchInput.value = salespeopleSearchTerm;
  }

  const searchTerm = (salespeopleSearchTerm || '').toLowerCase();
  const filteredSalespeople = salespeople.filter((p) =>
    (p.name || '').toLowerCase().includes(searchTerm)
  );
  noMessage.classList.toggle('hidden', salespeople.length > 0);
  container.innerHTML = '';

  if (filteredSalespeople.length === 0) {
    if (searchTerm) {
      container.innerHTML = `<p class="text-center text-gray-500 py-8 col-span-full">No se encontraron vendedores para "${escapeHTML(
        searchTerm
      )}".</p>`;
    }
    return;
  }

  container.innerHTML = filteredSalespeople
    .map(
      (person) => `
            <div class="card p-4 flex flex-col justify-between hover:shadow-lg transition-shadow bg-white">
                <div class="flex-grow">
                    <p class="font-bold text-lg">${escapeHTML(person.name)}</p>
                    <p class="text-sm text-gray-500">${escapeHTML(
                      person.contact || 'Sin contacto'
                    )}</p>
                </div>
                <div class="flex items-center justify-between mt-4 border-t pt-3">
                    <button class="view-salesperson-details-btn btn-secondary text-xs py-1 px-3" data-id="${
                      person.id
                    }">Ver Detalles</button>
                    <div class="flex items-center">
                        <button class="edit-salesperson-btn text-gray-400 hover:text-blue-500 p-1" data-salesperson='${JSON.stringify(
                          person
                        )}'><i class="fas fa-edit"></i></button>
                        <button class="delete-salesperson-btn ml-2 text-gray-400 hover:text-red-500 p-1" data-id="${
                          person.id
                        }" data-name="${escapeHTML(
        person.name
      )}"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            </div>
          `
    )
    .join('');
}

function renderSalespersonDetailView(state) {
  const { salespeople, sales, ui } = state;
  const detailViewContainer = document.getElementById('salesperson-detail-view');
  if (!detailViewContainer) return;

  const selectedSalesperson = salespeople.find((p) => p.id === ui.selectedSalespersonId);
  if (!selectedSalesperson) {
    detailViewContainer.innerHTML = '';
    return;
  }

  const salespersonSales = sales.filter((s) => s.salespersonId === selectedSalesperson.id);
  const totalCommissions = salespersonSales.reduce((sum, s) => sum + (s.commissionUSD || 0), 0);
  const totalSalesValue = salespersonSales.reduce((sum, s) => sum + (s.total || 0), 0);

  const salesHistoryHtml =
    salespersonSales.length > 0
      ? `
    <div class="space-y-3 mt-4 max-h-96 overflow-y-auto pr-2">
        ${salespersonSales
          .sort((a, b) => (b.soldAt?.toDate() || 0) - (a.soldAt?.toDate() || 0))
          .map((sale) => {
            const netProfit =
              (sale.items || []).reduce(
                (sum, i) => sum + ((i.salePrice || 0) - (i.phoneCost || 0)),
                0
              ) -
              (sale.commissionUSD || 0) -
              (sale.financeFeeUSD || 0);
            return `
                      <div class="bg-white p-3 rounded-lg border flex justify-between items-center text-sm">
                          <div>
                              <p class="font-semibold">${(sale.items || [])
                                .map((i) =>
                                  escapeHTML(
                                    i.attributes?.['Producto'] ||
                                      i.attributes?.['Modelo'] ||
                                      i.model
                                  )
                                )
                                .join(', ')}</p>
                              <p class="text-xs text-gray-500">a ${escapeHTML(
                                sale.customerName
                              )} el ${formatDate(sale.saleDate)}</p>
                          </div>
                          <div class="text-right">
                              <p class="font-semibold text-blue-600">${formatCurrency(
                                sale.commissionUSD,
                                'USD'
                              )}</p>
                              <p class="text-xs">Ganancia Neta: ${formatCurrency(
                                netProfit,
                                'USD'
                              )}</p>
                          </div>
                      </div>
                    `;
          })
          .join('')}
    </div>
  `
      : `<p class="text-center text-gray-500 mt-6 py-4">Este vendedor aún no tiene ventas registradas.</p>`;

  detailViewContainer.innerHTML = `
      <div class="card p-6 md:p-8 bg-white rounded-xl shadow-lg">
          <div class="flex justify-between items-center mb-6 pb-4 border-b">
              <div>
                  <h3 class="text-3xl font-bold text-gray-900">${escapeHTML(
                    selectedSalesperson.name
                  )}</h3>
                  <p class="text-gray-500">${escapeHTML(
                    selectedSalesperson.contact || 'Sin contacto'
                  )}</p>
              </div>
              <button id="back-to-salespeople-list" class="btn-secondary py-2 px-4 flex items-center"><i class="fas fa-arrow-left mr-2"></i>Volver a la Lista</button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-4 text-center mb-8">
              <div class="bg-gray-50 p-4 rounded-lg border"><p class="text-sm text-gray-500">Ventas Realizadas</p><p class="text-2xl font-bold text-gray-800">${
                salespersonSales.length
              }</p></div>
              <div class="bg-gray-50 p-4 rounded-lg border"><p class="text-sm text-gray-500">Volumen de Venta</p><p class="text-2xl font-bold text-gray-800">${formatCurrency(
                totalSalesValue,
                'USD'
              )}</p></div>
              <div class="bg-gray-50 p-4 rounded-lg border border-green-200"><p class="text-sm text-gray-500">Comisiones Totales</p><p class="text-2xl font-bold text-green-600">${formatCurrency(
                totalCommissions,
                'USD'
              )}</p></div>
          </div>

          <h4 class="text-xl font-semibold text-gray-800 border-b pb-2 mb-4">Historial de Ventas</h4>
          ${salesHistoryHtml}
      </div>
    `;
}

export function openAddSalespersonModal() {
  const content = `<form id="salesperson-form-modal" class="space-y-4"><div><label class="block text-sm">Nombre</label><input type="text" id="salesperson-name-modal" class="form-input w-full" required></div><div><label class="block text-sm">Contacto (Teléfono/Email)</label><input type="text" id="salesperson-contact-modal" class="form-input w-full"></div></form>`;
  const footer = `<button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button><button type="submit" form="salesperson-form-modal" class="btn-primary px-4 py-2">Guardar</button>`;
  showModal(content, 'Añadir Nuevo Vendedor', footer);
}

export function openEditSalespersonModal(salesperson) {
  const content = `<form id="edit-salesperson-form-modal" class="space-y-4" data-id="${
    salesperson.id
  }"><div><label class="block text-sm">Nombre</label><input type="text" id="edit-salesperson-name-modal" class="form-input w-full" value="${escapeHTML(
    salesperson.name
  )}" required></div><div><label class="block text-sm">Contacto (Teléfono/Email)</label><input type="text" id="edit-salesperson-contact-modal" class="form-input w-full" value="${escapeHTML(
    salesperson.contact || ''
  )}"></div></form>`;
  const footer = `<button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button><button type="submit" form="edit-salesperson-form-modal" class="btn-primary px-4 py-2">Guardar Cambios</button>`;
  showModal(content, 'Editar Vendedor', footer);
}

export function openReservationModal(state) {
  const { clients, stock, reservationForm } = state;

  let selectedClientHtml = '';
  let clientSearchClass = '';
  if (reservationForm.selectedClient) {
    selectedClientHtml = `
            <div class="p-3 bg-green-100 border border-green-300 rounded-lg flex justify-between items-center mb-2">
                <div>
                    <p class="font-bold text-green-800">${escapeHTML(
                      reservationForm.selectedClient.name
                    )}</p>
                    <p class="text-sm text-green-700">${escapeHTML(
                      reservationForm.selectedClient.phone || 'Sin tel.'
                    )}</p>
                </div>
                <button type="button" id="remove-reservation-client-btn" class="text-red-500 hover:text-red-700 text-xl leading-none p-1">&times;</button>
            </div>`;
    clientSearchClass = 'hidden';
  }

  let itemSelectionHtml = '';
  const itemSearchContainerClass =
    reservationForm.selectedItem || reservationForm.isCustomItem ? 'hidden' : '';
  const customFormContainerClass = reservationForm.isCustomItem ? '' : 'hidden';
  const selectedItemContainerClass =
    reservationForm.selectedItem && !reservationForm.isCustomItem ? '' : 'hidden';

  const toggleButtonHtml = reservationForm.isCustomItem
    ? `<button type="button" id="toggle-custom-item-btn" class="btn-secondary py-2 px-4 text-sm w-full mt-3"><i class="fas fa-search mr-2"></i> Buscar Producto en Stock</button>`
    : `<button type="button" id="toggle-custom-item-btn" class="btn-secondary py-2 px-4 text-sm w-full mt-3"><i class="fas fa-plus mr-2"></i> Añadir Artículo por Encargo / Preventa</button>`;

  itemSelectionHtml += `
      <div id="reservation-stock-search-container" class="relative ${itemSearchContainerClass}">
           <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"></i>
           <input type="text" id="reservation-stock-search-input" class="form-input w-full pl-10" placeholder="Buscar producto disponible..." value="${escapeHTML(
             reservationForm.stockSearchTerm || ''
           )}">
           <div id="reservation-stock-search-results" class="absolute z-10 w-full bg-white border rounded-md mt-1 hidden max-h-48 overflow-y-auto shadow-lg"></div>
      </div>
    `;

  if (reservationForm.selectedItem && !reservationForm.isCustomItem) {
    const item = reservationForm.selectedItem;
    itemSelectionHtml += `
            <div id="selected-stock-item-details" class="p-3 bg-blue-50 border border-blue-200 rounded-lg ${selectedItemContainerClass}">
                <div class="flex justify-between items-start mb-2">
                    <div>
                        <p class="font-bold text-blue-800">${escapeHTML(item.model)}</p>
                        <p class="text-sm text-blue-700 font-mono">${escapeHTML(
                          item.serialNumber
                        )}</p>
                    </div>
                    <button type="button" id="remove-reservation-item-btn" class="text-red-500 hover:text-red-700 text-xl leading-none p-1">&times;</button>
                </div>
                <div class="grid grid-cols-2 gap-2 text-sm border-t border-blue-100 pt-2">
                    <div><span class="text-gray-500">Costo:</span><p class="font-semibold text-gray-800">${formatCurrency(
                      item.phoneCost,
                      'USD'
                    )}</p></div>
                    <div><span class="text-gray-500">P. Venta Sug.:</span><p class="font-semibold text-green-700">${formatCurrency(
                      item.suggestedSalePrice,
                      'USD'
                    )}</p></div>
                </div>
            </div>`;
  } else {
    itemSelectionHtml += `<div id="selected-stock-item-details" class="hidden"></div>`;
  }

  const allCategories = [...DEFAULT_CATEGORIES, ...(appState.categories || [])].filter(
    (value, index, self) => index === self.findIndex((t) => t.id === value.id)
  );
  const categoryOptionsHtml = allCategories
    .map(
      (cat) =>
        `<option value="${escapeHTML(cat.name)}" ${
          reservationForm.itemDetails?.category === cat.name ? 'selected' : ''
        }>${escapeHTML(cat.name)}</option>`
    )
    .join('');

  itemSelectionHtml += `
      <div id="custom-item-form-container" class="space-y-4 p-4 bg-gray-50 border rounded-lg ${customFormContainerClass}">
          <h5 class="font-semibold text-gray-700 text-center border-b pb-2">Artículo por Encargo (Sin Stock)</h5>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
               <div>
                   <label class="block text-sm font-medium text-gray-700">Modelo/Descripción <span class="text-red-500">*</span></label>
                   <input type="text" id="custom-item-model" class="form-input w-full mt-1" value="${escapeHTML(
                     reservationForm.itemDetails?.model || ''
                   )}">
               </div>
               <div>
                   <label class="block text-sm font-medium text-gray-700">Categoría <span class="text-red-500">*</span></label>
                   <select id="custom-item-category" class="form-select w-full mt-1">
                       <option value="">-- Selecciona --</option>
                       ${categoryOptionsHtml}
                   </select>
               </div>
          </div>
           <div>
               <label class="block text-sm font-medium text-gray-700">Precio Sugerido (USD) <span class="text-red-500">*</span></label>
               <input type="number" step="0.01" id="custom-item-price" class="form-input w-full mt-1" value="${
                 reservationForm.itemDetails?.suggestedSalePrice || ''
               }">
           </div>
           <div>
               <label class="block text-sm font-medium text-gray-700">Notas/Detalles (Opcional)</label>
               <textarea id="custom-item-notes" rows="2" class="form-textarea w-full mt-1">${escapeHTML(
                 reservationForm.itemDetails?.notes || ''
               )}</textarea>
           </div>
      </div>`;

  itemSelectionHtml += toggleButtonHtml;

  const content = `
        <form id="reservation-form" class="space-y-6">
            <div class="p-4 border rounded-lg bg-white shadow-sm">
                <h4 class="font-semibold text-gray-800 mb-3 border-b pb-2 flex items-center gap-2"><span class="bg-green-500 text-white rounded-full h-6 w-6 flex items-center justify-center text-xs font-bold">1</span> Cliente <span class="text-gray-400 text-sm font-normal">(Opcional)</span></h4>
                ${selectedClientHtml}
                <div id="client-input-container" class="${clientSearchClass}"> 
                    <div class="relative mb-2"> 
                        <i class="fas fa-search absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"></i>
                        <div class="flex items-center gap-2">
                            <input type="text" id="reservation-client-search-input" class="form-input w-full pl-10" placeholder="Buscar cliente existente..." value="${escapeHTML(
                              reservationForm.clientSearchTerm || ''
                            )}">
                            <button type="button" id="add-client-from-reservation-btn" class="btn-secondary p-2 flex-shrink-0" title="Añadir Nuevo Cliente (a la lista general)"><i class="fas fa-plus"></i></button>
                        </div>
                        <div id="reservation-client-search-results" class="absolute z-20 w-full bg-white border rounded-md mt-1 hidden max-h-48 overflow-y-auto shadow-lg"></div>
                    </div>
                    <div class="relative">
                         <span class="absolute left-1/2 -translate-x-1/2 top-[-0.7rem] bg-white px-2 text-xs text-gray-400">ó</span>
                         <input type="text" id="reservation-custom-client-name" class="form-input w-full mt-2 border-t pt-3" placeholder="Ingresar nombre manualmente para esta reserva">
                    </div>
                </div>
            </div>

            <div class="p-4 border rounded-lg bg-white shadow-sm">
                <h4 class="font-semibold text-gray-800 mb-3 border-b pb-2 flex items-center gap-2"><span class="bg-green-500 text-white rounded-full h-6 w-6 flex items-center justify-center text-xs font-bold">2</span> Producto a Reservar <span class="text-red-500">*</span></h4>
                <div class="relative">
                    ${itemSelectionHtml}
                </div>
            </div>

            <div class="p-4 border rounded-lg bg-white shadow-sm">
                 <h4 class="font-semibold text-gray-800 mb-3 border-b pb-2 flex items-center gap-2"><span class="bg-green-500 text-white rounded-full h-6 w-6 flex items-center justify-center text-xs font-bold">3</span> Seña (Opcional)</h4>
                 <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
                     <div><label class="block text-xs text-gray-600 mb-1">Efectivo (ARS)</label><input type="number" step="any" data-payment="ars" class="payment-input-reservation form-input w-full p-2" value="0"></div>
                     <div><label class="block text-xs text-gray-600 mb-1">Digital (ARS)</label><input type="number" step="any" data-payment="mp" class="payment-input-reservation form-input w-full p-2" value="0"></div>
                     <div><label class="block text-xs text-gray-600 mb-1">Dólares (USD)</label><input type="number" step="0.01" data-payment="usd" class="payment-input-reservation form-input w-full p-2" value="0"></div>
                     <div><label class="block text-xs text-gray-600 mb-1">USDT</label><input type="number" step="0.01" data-payment="usdt" class="payment-input-reservation form-input w-full p-2" value="0"></div>
                 </div>
            </div>

            <div class="p-4 border rounded-lg bg-white shadow-sm">
                <h4 class="font-semibold text-gray-800 mb-2 flex items-center gap-2"><span class="bg-green-500 text-white rounded-full h-6 w-6 flex items-center justify-center text-xs font-bold">4</span> Notas Adicionales</h4>
                <textarea id="reservation-notes" rows="3" class="form-textarea w-full" placeholder="Añade detalles o comentarios sobre la reserva..."></textarea>
            </div>
        </form>
      `;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-6 py-2">Cancelar</button>
        <button type="submit" form="reservation-form" class="btn-primary px-6 py-2">Guardar Reserva</button>
      `;
  showModal(content, 'Crear Nueva Reserva', footer);

  // --- Lógica para mostrar resultados de búsqueda ---
  if (reservationForm.clientSearchTerm) {
    const resultsContainer = document.getElementById('reservation-client-search-results');
    const filteredClients = clients.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(reservationForm.clientSearchTerm.toLowerCase()) ||
        (c.phone || '').includes(reservationForm.clientSearchTerm)
    );
    resultsContainer.innerHTML =
      filteredClients.length > 0
        ? filteredClients
            .map(
              (c) =>
                `<div class="p-3 hover:bg-gray-100 cursor-pointer reservation-client-result" data-client='${JSON.stringify(
                  c
                )}'>${escapeHTML(c.name)} <span class="text-xs text-gray-400">${escapeHTML(
                  c.phone || ''
                )}</span></div>`
            )
            .join('')
        : '<div class="p-3 text-gray-500">No se encontraron clientes.</div>';
    resultsContainer.classList.remove('hidden');
  }
  if (reservationForm.stockSearchTerm && !reservationForm.isCustomItem) {
    const resultsContainer = document.getElementById('reservation-stock-search-results');
    const filteredStock = stock.filter((item) => {
      const attributesString = Object.values(item.attributes || {})
        .join(' ')
        .toLowerCase();
      const searchTerm = (reservationForm.stockSearchTerm || '').toLowerCase();
      return (
        item.status !== 'reservado' &&
        (item.quantity || 0) > 0 &&
        ((item.model || '').toLowerCase().includes(searchTerm) ||
          (item.serialNumber || '').toLowerCase().includes(searchTerm) ||
          attributesString.includes(searchTerm))
      );
    });
    resultsContainer.innerHTML =
      filteredStock.length > 0
        ? filteredStock
            .map((item) => {
              const displayModel =
                item.attributes?.['Producto'] || item.attributes?.['Modelo'] || item.model;
              return `
                <div class="p-3 hover:bg-gray-100 cursor-pointer reservation-stock-result" data-stock='${JSON.stringify(
                  item
                )}'>
                    <div class="flex justify-between items-center">
                        <div>
                            <p class="font-semibold">${escapeHTML(displayModel)}</p>
                            <p class="text-xs text-gray-500">${escapeHTML(item.serialNumber)}</p>
                        </div>
                        <p class="text-sm font-bold text-green-600">${formatCurrency(
                          item.suggestedSalePrice,
                          'USD'
                        )}</p>
                    </div>
                </div>
              `;
            })
            .join('')
        : '<div class="p-3 text-gray-500">No hay productos en stock que coincidan.</div>';
    resultsContainer.classList.remove('hidden');
  }

  // --- Añadir listeners para campos custom ---
  const customModelInput = document.getElementById('custom-item-model');
  const customPriceInput = document.getElementById('custom-item-price');
  const customNotesInput = document.getElementById('custom-item-notes');
  const customCategorySelect = document.getElementById('custom-item-category');

  const updateCustomDetails = () => {
    setState({
      reservationForm: {
        ...appState.reservationForm,
        itemDetails: {
          model: customModelInput?.value.trim() || '',
          suggestedSalePrice: parseFloat(customPriceInput?.value) || 0,
          category: customCategorySelect?.value || '',
          notes: customNotesInput?.value.trim() || '',
        },
      },
    });
  };

  if (customModelInput) customModelInput.addEventListener('input', updateCustomDetails);
  if (customPriceInput) customPriceInput.addEventListener('input', updateCustomDetails);
  if (customNotesInput) customNotesInput.addEventListener('input', updateCustomDetails);
  if (customCategorySelect) customCategorySelect.addEventListener('change', updateCustomDetails);

  // Listener para el botón de añadir cliente DENTRO del modal de reserva
  const addClientFromReservationBtn = document.getElementById('add-client-from-reservation-btn');
  if (addClientFromReservationBtn) {
    addClientFromReservationBtn.replaceWith(addClientFromReservationBtn.cloneNode(true));
    document.getElementById('add-client-from-reservation-btn').addEventListener('click', () => {
      openAddClientModal('reservation');
    });
  }
}

/**
 * Muestra un modal con los detalles completos de una venta (Admin/Historial).
 * Aquí SÍ se muestran costos y ganancias.
 * @param {object} sale El objeto de la venta.
 */
export function showSaleDetailModal(sale) {
  if (!sale) return;
  const modalContainer = document.getElementById('modal-container');
  if (!modalContainer) return;

  const itemsCost = (sale.items || []).reduce((sum, item) => sum + (item.phoneCost || 0), 0);
  const grossProfit = (sale.total || 0) - itemsCost;
  const netProfit = grossProfit - (sale.commissionUSD || 0) - (sale.financeFeeUSD || 0);

  let warrantyHtml = `<p class="font-semibold text-gray-500">No especificada</p>`;
  if (sale.saleDate && sale.warrantyDays) {
    const saleDate = new Date(sale.saleDate + 'T12:00:00Z');
    const expirationDate = new Date(saleDate);
    expirationDate.setDate(saleDate.getDate() + sale.warrantyDays);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    expirationDate.setHours(23, 59, 59, 999);

    const diffTime = expirationDate - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays >= 0) {
      warrantyHtml = `<p class="font-bold text-green-600">${diffDays} día(s) restante(s)</p><p class="text-xs text-gray-400">Vence: ${expirationDate.toLocaleDateString(
        'es-AR'
      )}</p>`;
    } else {
      warrantyHtml = `<p class="font-bold text-red-600">Vencida hace ${Math.abs(
        diffDays
      )} día(s)</p><p class="text-xs text-gray-400">Venció: ${expirationDate.toLocaleDateString(
        'es-AR'
      )}</p>`;
    }
  }

  const commissionHtml =
    sale.commissionUSD > 0
      ? `<div class="flex justify-between text-sm text-red-600"><span>Comisión Vendedor (${escapeHTML(
          sale.salespersonName || 'N/A'
        )}):</span> <span>-${formatCurrency(sale.commissionUSD, 'USD')}</span></div>`
      : '';

  const financeFeeHtml =
    sale.financeFeeUSD > 0
      ? `<div class="flex justify-between text-sm text-orange-600"><span>Costo Financiero (${
          sale.financeFeePercent || '?'
        }%):</span> <span>-${formatCurrency(sale.financeFeeUSD, 'USD')}</span></div>`
      : '';

  const modalHTML = `
        <div id="sale-detail-modal-backdrop" class="modal-backdrop">
            <div class="modal-content max-w-2xl max-h-[85vh] flex flex-col p-0 bg-gray-50">
                <header class="p-4 border-b sticky top-0 bg-white z-10 flex justify-between items-center">
                    <h3 class="text-xl font-bold text-gray-800">Detalle de Venta</h3>
                    <button class="close-modal-btn text-gray-400 hover:text-gray-600 text-2xl">&times;</button>
                </header>
                <div class="p-6 space-y-5 overflow-y-auto">
                    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div class="bg-white p-3 rounded-lg border shadow-sm">
                            <p class="text-sm text-gray-500">Cliente</p>
                            <p class="font-bold text-lg text-gray-900">${escapeHTML(
                              sale.customerName
                            )}</p>
                        </div>
                        <div class="bg-white p-3 rounded-lg border shadow-sm">
                            <p class="text-sm text-gray-500">Fecha de Venta</p>
                            <p class="font-semibold text-gray-900">${
                              sale.soldAt
                                ? sale.soldAt.toDate().toLocaleString('es-AR', {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  })
                                : sale.saleDate
                                ? formatDate(sale.saleDate)
                                : 'N/A'
                            }</p>
                        </div>
                    </div>

                    <div class="bg-blue-50 border border-blue-200 p-3 rounded-lg text-center shadow-sm">
                        <p class="text-sm text-blue-800 font-semibold">Garantía</p>
                        ${warrantyHtml}
                    </div>

                    <div>
                        <h4 class="font-bold text-lg mb-2 text-gray-700">Productos Vendidos</h4>
                        <div class="space-y-2">
                            ${(sale.items || [])
                              .map((item, index) => {
                                const displayModel =
                                  item.attributes?.['Producto'] ||
                                  item.attributes?.['Modelo'] ||
                                  item.model;
                                const attributesHTML =
                                  item.attributes && Object.keys(item.attributes).length > 0
                                    ? Object.entries(item.attributes)
                                        .map(
                                          ([key, value]) =>
                                            `<div class="flex justify-between py-1"><span class="text-gray-600">${escapeHTML(
                                              key
                                            )}:</span><span class="font-semibold text-right">${escapeHTML(
                                              String(value)
                                            )}</span></div>`
                                        )
                                        .join('')
                                    : '';
                                return `
                                        <div class="bg-white border rounded-md overflow-hidden shadow-sm">
                                            <div class="sold-item-toggle flex justify-between items-center p-3 cursor-pointer hover:bg-gray-50">
                                                <span class="font-medium text-gray-800">- ${displayModel} <span class="text-gray-500 text-sm">(${
                                  item.serialNumber
                                })</span></span>
                                                <div class="flex items-center gap-4">
                                                    <span class="font-mono font-semibold text-gray-900">${formatCurrency(
                                                      item.salePrice,
                                                      'USD'
                                                    )}</span>
                                                    <i class="fas fa-chevron-down text-gray-400 transition-transform text-xs"></i>
                                                </div>
                                            </div>
                                            <div class="sold-item-details hidden p-4 border-t bg-gray-50 text-sm space-y-3">
                                                ${
                                                  attributesHTML
                                                    ? `<div><h5 class="font-semibold mb-1 text-gray-700">Atributos:</h5><div class="space-y-1">${attributesHTML}</div></div>`
                                                    : ''
                                                }
                                                <div><h5 class="font-semibold text-gray-700">Detalles Adicionales:</h5><p class="text-gray-600">${escapeHTML(
                                                  item.details || 'Sin detalles.'
                                                )}</p></div>
                                                <div class="border-t pt-2 mt-2 text-xs flex justify-end text-gray-500">
                                                    Costo Unitario: ${formatCurrency(
                                                      item.phoneCost || 0,
                                                      'USD'
                                                    )}
                                                </div>
                                            </div>
                                        </div>`;
                              })
                              .join('')}
                        </div>
                    </div>

                    <div>
                        <h4 class="font-bold text-lg mb-2 text-gray-700">Resumen Financiero</h4>
                        <div class="space-y-2 bg-white p-4 rounded-lg border shadow-sm text-sm">
                            <div class="flex justify-between"><span>Subtotal:</span> <span>${formatCurrency(
                              sale.subtotal,
                              'USD'
                            )}</span></div>
                            <div class="flex justify-between text-lg font-bold border-t pt-2 mt-2"><span>TOTAL VENTA:</span> <span>${formatCurrency(
                              sale.total,
                              'USD'
                            )}</span></div>
                        </div>
                        <div class="space-y-2 bg-green-50 p-4 rounded-lg mt-3 border border-green-200 text-sm">
                            <div class="flex justify-between"><span>Costo de Venta:</span> <span>-${formatCurrency(
                              itemsCost,
                              'USD'
                            )}</span></div>
                            ${commissionHtml}
                            ${financeFeeHtml}
                            <div class="flex justify-between text-xl font-extrabold border-t-2 border-green-300 pt-2 mt-2">
                                <span>GANANCIA NETA:</span>
                                <span class="${
                                  netProfit >= 0 ? 'text-green-700' : 'text-red-700'
                                }">${formatCurrency(netProfit, 'USD')}</span>
                            </div>
                        </div>
                    </div>

                    <div>
                        <h4 class="font-bold text-lg mb-2 text-gray-700">Detalles Adicionales</h4>
                        <div class="space-y-3 bg-white p-4 rounded-lg border shadow-sm text-sm">
                            <p><strong>Pagos Recibidos:</strong> ${Object.entries(
                              sale.paymentBreakdownOriginal || {}
                            )
                              .map(
                                ([key, val]) =>
                                  `${key.toUpperCase()}: ${formatCurrency(val, key.toUpperCase())}`
                              )
                              .join(' | ')}</p>
                            ${
                              sale.tradeInValueUSD
                                ? `<div class="bg-blue-100 p-2 rounded-md mt-2 border border-blue-200 text-blue-800"><p><strong>Canje Registrado:</strong> ${escapeHTML(
                                    sale.tradeIn?.model || 'Item'
                                  )} con valor de ${formatCurrency(
                                    sale.tradeInValueUSD,
                                    'USD'
                                  )}</p></div>`
                                : ''
                            }
                            <p class="mt-2 border-t pt-2"><strong>Notas:</strong> ${escapeHTML(
                              sale.notes || 'Sin notas'
                            )}</p>
                        </div>
                    </div>
                </div>
                <footer class="p-4 border-t bg-gray-100 sticky bottom-0 flex justify-end shadow-inner">
                    <button class="btn-primary close-modal-btn px-6 py-2">Cerrar</button>
                </footer>
            </div>
        </div>
      `;
  modalContainer.innerHTML = modalHTML;

  const modalBackdrop = modalContainer.querySelector('#sale-detail-modal-backdrop');
  modalBackdrop?.addEventListener('click', (e) => {
    if (e.target.id === 'sale-detail-modal-backdrop' || e.target.closest('.close-modal-btn')) {
      modalContainer.innerHTML = '';
    }

    const itemToggle = e.target.closest('.sold-item-toggle');
    if (itemToggle) {
      const details = itemToggle.nextElementSibling;
      const icon = itemToggle.querySelector('.fa-chevron-down');
      details.classList.toggle('hidden');
      icon.classList.toggle('rotate-180');
    }
  });
}
