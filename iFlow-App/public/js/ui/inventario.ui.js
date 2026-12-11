import { paidUSD, money, readWallets } from '../business.js';
import { appState, setState, DEFAULT_CATEGORIES, COLOR_MAP } from '../state.js';
import { formatCurrency, escapeHTML } from './utils.js';
import { showModal } from './modales.js';
import { updateData, can } from '../api.js';

/**
 * Renderiza todas las sub-secciones de la pestaña de Inventario.
 */
export function renderInventorySections(state) {
  renderStockSection(state);
  renderAddStockForm(state);
  renderCategoryManagerSection(state);
}

/**
 * Renderiza la lista de productos en stock.
 */
function renderStockSection(state) {
  const { stock, stockSearchTerm, stockSort, stockProviderFilter, userProviders } = state;
  if (!stock || !userProviders) return;

  const stockListContainer = document.getElementById('stock-list-container-consultas');
  const noStockMessage = document.getElementById('no-stock-message-consultas');

  // 1. FILTRO POR BÚSQUEDA
  let filteredStock = stock.filter((item) => {
    const searchTerm = (stockSearchTerm || '').toLowerCase();
    const attributesString = Object.values(item.attributes || {})
      .join(' ')
      .toLowerCase();

    return (
      (item.model || '').toLowerCase().includes(searchTerm) ||
      (item.serialNumber || '').toLowerCase().includes(searchTerm) ||
      (item.category || '').toLowerCase().includes(searchTerm) ||
      attributesString.includes(searchTerm)
    );
  });

  // 2. FILTRO POR PROVEEDOR
  if (stockProviderFilter !== 'all') {
    filteredStock = filteredStock.filter((item) => item.providerId === stockProviderFilter);
  }

  // 3. ORDENAMIENTO
  if (stockSort !== 'none') {
    filteredStock.sort((a, b) => {
      const dateA = a.createdAt?.toDate()?.getTime() || 0;
      const dateB = b.createdAt?.toDate()?.getTime() || 0;
      const priceA = a.suggestedSalePrice || 0;
      const priceB = b.suggestedSalePrice || 0;

      switch (stockSort) {
        case 'price_asc':
          return priceA - priceB;
        case 'price_desc':
          return priceB - priceA;
        case 'date_asc':
          return dateA - dateB;
        case 'date_desc':
          return dateB - dateA;
        default:
          return 0;
      }
    });
  }

  // --- Renderizado de Controles ---
  const searchInput = document.getElementById('stock-search-input');
  if (searchInput && searchInput.value !== stockSearchTerm) {
    searchInput.value = stockSearchTerm;
  }

  const providerOptions =
    `<option value="all">Todos los Proveedores</option>` +
    (userProviders || [])
      .map(
        (p) =>
          `<option value="${p.id}" ${stockProviderFilter === p.id ? 'selected' : ''}>${escapeHTML(
            p.name
          )}</option>`
      )
      .join('');

  const sortOptions = `
        <option value="none" ${stockSort === 'none' ? 'selected' : ''}>Sin Orden</option>
        <option value="price_asc" ${
          stockSort === 'price_asc' ? 'selected' : ''
        }>Precio (Menor a Mayor)</option>
        <option value="price_desc" ${
          stockSort === 'price_desc' ? 'selected' : ''
        }>Precio (Mayor a Menor)</option>
        <option value="date_desc" ${
          stockSort === 'date_desc' ? 'selected' : ''
        }>Fecha (Más Reciente)</option>
        <option value="date_asc" ${
          stockSort === 'date_asc' ? 'selected' : ''
        }>Fecha (Más Antiguo)</option>
    `;

  const stockSectionCard = document.querySelector('#inventario-sub-stock .card');
  if (stockSectionCard) {
    let controlsDiv = stockSectionCard.querySelector('.stock-controls-container');
    if (!controlsDiv) {
      controlsDiv = document.createElement('div');
      controlsDiv.className =
        'flex flex-wrap gap-3 mb-8 p-4 bg-gray-50 rounded-lg border stock-controls-container';
      const searchInputEl = stockSectionCard.querySelector('#stock-search-input');
      if (searchInputEl) {
        searchInputEl.parentElement.after(controlsDiv);
      }
    }

    controlsDiv.innerHTML = `
            <div class="flex-1 min-w-[150px]">
                <label for="stock-sort-selector" class="block text-xs font-medium text-gray-700 mb-1">Ordenar por</label>
                <select id="stock-sort-selector" class="form-select w-full py-2 px-3">
                    ${sortOptions}
                </select>
            </div>
            <div class="flex-1 min-w-[200px]">
                <label for="stock-provider-filter-selector" class="block text-xs font-medium text-gray-700 mb-1">Filtrar por Proveedor</label>
                <select id="stock-provider-filter-selector" class="form-select w-full py-2 px-3">
                    ${providerOptions}
                </select>
            </div>
        `;
  }

  // --- Renderizado de la Lista ---
  const groupedStock = filteredStock.reduce((acc, item) => {
    const category = item.category || 'Sin Categoría';
    if (!acc[category]) acc[category] = [];
    acc[category].push(item);
    return acc;
  }, {});

  const sortedCategories = Object.keys(groupedStock).sort();
  const hasResults = filteredStock.length > 0;

  noStockMessage.classList.toggle('hidden', hasResults || stock.length === 0);

  if (!hasResults && stock.length > 0) {
    stockListContainer.innerHTML = `<p class="text-center text-gray-500 py-8">No se encontraron productos.</p>`;
    return;
  } else if (stock.length === 0) {
    stockListContainer.innerHTML = '';
    return;
  }

  if (sortedCategories.length > 0) {
    stockListContainer.innerHTML = sortedCategories
      .map((category) => {
        // Cards (Móvil)
        const cardsHTML = groupedStock[category]
          .map((item) => {
            const displayModel =
              item.attributes?.['Producto'] || item.attributes?.['Modelo'] || item.model;
            const isReserved = item.status === 'reservado';
            const cardClass = isReserved ? 'opacity-60 bg-yellow-50' : 'bg-white';
            const reservedTag = isReserved
              ? '<span class="text-xs bg-yellow-400 text-yellow-900 font-bold px-2 py-1 rounded-full absolute top-2 right-2">Reservado</span>'
              : '';
            const providerHtml = item.providerName
              ? `<p class="text-xs text-gray-500 mt-1"><i class="fas fa-truck mr-1"></i> ${escapeHTML(
                  item.providerName
                )}</p>`
              : '';

            const attributesHtml = item.attributes
              ? Object.entries(item.attributes)
                  .filter(([key, value]) => value)
                  .sort((a, b) => a[0].localeCompare(b[0]))
                  .map(([key, value]) => {
                    // Color
                    if (key.toLowerCase() === 'color' && COLOR_MAP) {
                      const colorKey = String(value).toLowerCase();
                      const hex = COLOR_MAP[colorKey] || '#e5e7eb';
                      return `<span class="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-gray-100 border border-gray-200 text-xs text-gray-700" title="${escapeHTML(
                        String(value)
                      )}">
                                    <span class="w-3 h-3 rounded-full border border-gray-300 shadow-sm" style="background-color: ${hex};"></span>
                                    ${escapeHTML(String(value))}
                                  </span>`;
                    }
                    return `<span class="text-xs bg-gray-200 text-gray-700 px-2 py-1 rounded-full">${escapeHTML(
                      key
                    )}: ${escapeHTML(String(value))}</span>`;
                  })
                  .join(' ')
              : '';

            return `
                    <div class="stock-item-card card p-4 relative ${cardClass} hover:shadow-lg transition-shadow">
                        ${reservedTag}
                        <div class="flex-grow">
                            <p class="font-bold text-lg pr-20">${escapeHTML(displayModel)}</p>
                            <p class="text-sm text-gray-500 font-mono">${escapeHTML(
                              item.serialNumber || 'S/N Pendiente'
                            )}</p>
                            ${providerHtml}
                            <div class="flex flex-wrap gap-1 mt-2">
                                ${attributesHtml}
                            </div>
                        </div>
                        <div class="grid grid-cols-3 gap-2 mt-4 pt-4 border-t text-center">
                            <div><p class="text-xs text-gray-500">Cant.</p><p class="font-bold text-lg">${
                              item.quantity
                            }</p></div>
                            <div><p class="text-xs text-gray-500">Costo</p><p class="font-semibold">${formatCurrency(
                              item.phoneCost,
                              'USD'
                            )}</p></div>
                            <div><p class="text-xs text-gray-500">Venta</p><p class="font-semibold text-green-600">${formatCurrency(
                              item.suggestedSalePrice || 0,
                              'USD'
                            )}</p></div>
                        </div>
                        <div class="absolute top-2 right-2 flex items-center gap-2">
                            <button class="edit-stock-btn text-blue-500 hover:text-blue-700 p-2" data-id="${
                              item.id
                            }"><i class="fas fa-edit"></i></button>
                            <button class="delete-stock-btn text-red-500 hover:text-red-700 p-2" data-id="${
                              item.id
                            }"><i class="fas fa-trash-alt"></i></button>
                        </div>
                    </div>`;
          })
          .join('');

        // Tabla (Escritorio)
        const rowsHTML = groupedStock[category]
          .map((item) => {
            const displayModel =
              item.attributes?.['Producto'] || item.attributes?.['Modelo'] || item.model;
            const isReserved = item.status === 'reservado';
            const reservedDesktopTag = isReserved
              ? '<span class="text-xs bg-yellow-200 text-yellow-800 px-2 rounded-full ml-2">Reservado</span>'
              : '';

            const attributesHtml = item.attributes
              ? Object.entries(item.attributes)
                  .filter(([key, value]) => value)
                  .map(([key, value]) => {
                    if (key.toLowerCase() === 'color' && COLOR_MAP) {
                      const colorKey = String(value).toLowerCase();
                      const hex = COLOR_MAP[colorKey] || '#e5e7eb';
                      return `<span class="inline-flex items-center gap-1" title="${escapeHTML(
                        String(value)
                      )}">
                                    Color: <span class="w-3 h-3 rounded-full border border-gray-300 shadow-sm inline-block" style="background-color: ${hex};"></span>
                                  </span>`;
                    }
                    return `${escapeHTML(key)}: ${escapeHTML(String(value))}`;
                  })
                  .join(', ')
              : '';

            return `
                    <tr class="stock-item-row ${isReserved ? 'bg-yellow-50' : ''}">
                        <td>
                            <p class="font-semibold">${escapeHTML(
                              displayModel
                            )}${reservedDesktopTag}</p>
                            <p class="text-xs text-gray-500 font-mono">${escapeHTML(
                              item.serialNumber || 'S/N Pendiente'
                            )}</p>
                            <p class="text-xs text-gray-500 flex items-center gap-2 flex-wrap">${attributesHtml}</p>
                        </td>
                        <td class="text-center">${item.quantity}</td>
                        <td class="text-center text-green-600 font-semibold">${formatCurrency(
                          item.suggestedSalePrice || 0,
                          'USD'
                        )}</td>
                        <td class="text-right whitespace-nowrap">
                            <button class="edit-stock-btn text-blue-500 hover:text-blue-700 p-2" data-id="${
                              item.id
                            }"><i class="fas fa-edit"></i></button>
                            <button class="delete-stock-btn text-red-500 hover:text-red-700 p-2" data-id="${
                              item.id
                            }"><i class="fas fa-trash-alt"></i></button>
                        </td>
                    </tr>`;
          })
          .join('');

        return `
                <div class="category-group">
                    <h4 class="text-xl font-bold text-gray-700 mb-3 pb-2 border-b">${escapeHTML(
                      category
                    )}</h4>
                    <div class="stock-list-grid space-y-4">${cardsHTML}</div>
                    <table class="stock-table-container w-full mt-4">
                        <thead class="stock-table-header">
                            <tr><th>Producto</th><th class="text-center">Cant.</th><th class="text-center">Venta</th><th class="text-right">Acciones</th></tr>
                        </thead>
                        <tbody>${rowsHTML}</tbody>
                    </table>
                </div>`;
      })
      .join('');
  }
}

/**
 * Renderiza el formulario para añadir un nuevo producto al stock.
 * CORRECCIÓN CRÍTICA: Combina categorías por defecto con las del usuario.
 */
export function updatePurchaseSummary(state) {
  const form = document.getElementById('stock-form-register');
  const mode = form?.querySelector('#stock-entry-mode')?.value;
  if (!form?.querySelector('#purchase-summary')) return;
  const paying = ['paid', 'mixed'].includes(mode);
  const owes = ['credit', 'mixed'].includes(mode);
  const provider = form.querySelector('#stock-provider-reg').value;
  const needsName = owes && (!provider || ['no-asignar', 'parte-de-pago'].includes(provider));
  form.querySelector('#purchase-cajas').hidden = !paying;
  form.querySelector('#purchase-provider-label').hidden = !needsName;
  form.querySelector('#purchase-provider').required = needsName;
  const summary = form.querySelector('#purchase-summary');
  const total = money(Number(form.querySelector('#stock-cost-reg').value) *
    Number(form.querySelector('#stock-quantity-reg').value));
  try {
    const payment = paying ? readWallets(form, '.purchase-payment') : {};
    const paid = paidUSD(payment, state.exchangeRate);
    const remaining = mode === 'initial' ? 0 : money(total - paid);
    const usd = value => formatCurrency(value, 'USD');
    summary.textContent = mode ? 'Costo total ' + usd(total) + ' · Sale de caja ' + usd(paid) +
      ' · Pendiente ' + usd(remaining) : 'Indicá cómo ingresó la mercadería.';
    if (mode === 'paid' && remaining !== 0) summary.textContent += ' · Completá el pago exacto.';
    if (mode === 'mixed' && !(remaining > 0 && paid > 0)) summary.textContent += ' · Revisá el pago parcial.';
  } catch (error) { summary.textContent = error.message; }
}

export function renderAddStockForm(state) {
  const form = document.getElementById('stock-form-register');
  if (!form) return;

  const { addStockForm, categories, userProviders } = state;
  const { productSearchTerm, autofillData } = addStockForm;

  // --- COMBINACIÓN DE CATEGORÍAS ---
  // Empezamos con las por defecto
  let allCategories = [...DEFAULT_CATEGORIES];

  // Si hay categorías guardadas por el usuario (traídas de Firebase), las mezclamos
  if (categories && categories.length > 0) {
    // Creamos un mapa para acceso rápido por ID
    const defaultCatsMap = new Map(allCategories.map((c) => [c.id, c]));

    categories.forEach((userCat) => {
      if (defaultCatsMap.has(userCat.id)) {
        // Si existe, la reemplazamos con la versión del usuario (que puede tener atributos editados)
        // PERO mantenemos la estructura si el usuario la borró parcialmente
        // Aquí priorizamos la del usuario:
        const index = allCategories.findIndex((c) => c.id === userCat.id);
        if (index !== -1) allCategories[index] = userCat;
      } else {
        // Si es nueva, la agregamos
        allCategories.push(userCat);
      }
    });
  }
  // -----------------------------------------------------

  const currentValues = {};
  form.querySelectorAll('select, input, textarea').forEach((el) => {
    if (el.id) currentValues[el.id] = el.value;
  });

  const selectedCategoryName =
    autofillData?.category || currentValues['stock-category-reg'] || 'iPhone';

  // Buscar la categoría seleccionada en la lista combinada
  const selectedCategory =
    allCategories.find((c) => c.name === selectedCategoryName) || allCategories[0];

  // Lógica buscador
  const searchInput = document.getElementById('product-search-reg');
  const searchResultsContainer = document.getElementById('product-search-results-reg');
  if (searchInput && searchResultsContainer) {
    if (searchInput.value !== productSearchTerm) {
      searchInput.value = productSearchTerm;
    }

    if (productSearchTerm && productSearchTerm.length > 2) {
      const results = [];
      allCategories.forEach((cat) => {
        const productAttr = cat.attributes.find(
          (attr) => attr.id === 'model' || attr.id === 'product' || attr.name === 'Producto'
        );
        if (productAttr && Array.isArray(productAttr.options)) {
          productAttr.options.forEach((prodName) => {
            if (prodName.toLowerCase().includes(productSearchTerm.toLowerCase())) {
              results.push({ category: cat.name, product: prodName });
            }
          });
        }
      });
      searchResultsContainer.innerHTML =
        results.length > 0
          ? results
              .map(
                (r) =>
                  `<div class="p-3 hover:bg-gray-100 cursor-pointer product-search-result" data-category="${escapeHTML(
                    r.category
                  )}" data-product="${escapeHTML(r.product)}">${escapeHTML(
                    r.product
                  )} <span class="text-xs text-gray-500">(${escapeHTML(r.category)})</span></div>`
              )
              .join('')
          : '<div class="p-3 text-gray-500">No se encontraron productos.</div>';
      searchResultsContainer.classList.remove('hidden');
    } else {
      searchResultsContainer.classList.add('hidden');
    }
  }

  const selectedProviderId = currentValues['stock-provider-reg'];
  const providerOptions = `
        <option value="no-asignar" ${
          selectedProviderId === 'no-asignar' ? 'selected' : ''
        }>No Asignar</option>
        <option value="parte-de-pago" ${
          selectedProviderId === 'parte-de-pago' ? 'selected' : ''
        }>Parte de pago/Otro</option>
        ${(userProviders || [])
          .map(
            (p) =>
              `<option value="${p.id}" ${
                selectedProviderId === p.id ? 'selected' : ''
              }>${escapeHTML(p.name)}</option>`
          )
          .join('')}
    `;

  const formHTML = `
        <div class="flex justify-end mb-4 -mt-2">
            <button type="button" id="reset-stock-form-btn" class="flex items-center text-red-500 hover:text-red-700 px-3 py-1 rounded-md hover:bg-red-50 transition-colors text-sm font-medium" title="Limpiar formulario">
                <i class="fas fa-trash-alt mr-2"></i> Limpiar Campos
            </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Categoría</label>
                <select id="stock-category-reg" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" required>
                    ${allCategories
                      .map(
                        (cat) =>
                          `<option value="${escapeHTML(cat.name)}" ${
                            cat.name === selectedCategoryName ? 'selected' : ''
                          }>${escapeHTML(cat.name)}</option>`
                      )
                      .join('')}
                </select>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Serie o IMEI <span class="text-xs text-gray-500">Una por equipo, separadas por comas o renglones</span></label>
                <textarea id="stock-serial-reg" ${['iPhone','iPad','MacBook','Apple Watch'].includes(selectedCategoryName) ? 'required' : ''} class="form-textarea w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors font-mono text-sm" rows="2" placeholder="Ej: IMEI1, IMEI2, IMEI3...">${escapeHTML(currentValues['stock-serial-reg'] || '')}</textarea>
            </div>
        </div>
        <div class="border-t my-6"></div>
        <div id="dynamic-attributes-container" class="space-y-4">
            ${
              selectedCategory?.attributes
                ?.map((attr) =>
                  generateAttributeInputHTML(attr, currentValues, 'reg', autofillData)
                )
                .join('') || ''
            }
        </div>
        <div class="border-t my-6"></div>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Cantidad (Total)</label>
                <input type="number" id="stock-quantity-reg" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                  currentValues['stock-quantity-reg'] || '1'
                }" min="1" required>
                <p class="text-xs text-gray-400">Se crearán N productos individuales.</p>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Costo unitario (USD)</label>
                <input type="number" min="0" step="0.01" id="stock-cost-reg" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                  currentValues['stock-cost-reg'] || ''
                }" required>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">P. Venta Sugerido (USD)</label>
                <input type="number" min="0" step="0.01" id="stock-price-reg" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                  currentValues['stock-price-reg'] || ''
                }">
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Costo financiero sugerido al vender (%)</label>
                <input type="number" step="0.01" id="stock-finance-fee-reg" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                  currentValues['stock-finance-fee-reg'] || '0'
                }">
            </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Asignar Proveedor</label>
                <select id="stock-provider-reg" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors">${providerOptions}</select>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Detalles Adicionales</label>
                <textarea id="stock-details-reg" class="form-textarea w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" rows="3">${
                  currentValues['stock-details-reg'] || ''
                }</textarea>
            </div>
        </div>
        <fieldset class="bg-green-50 border rounded-xl p-4 space-y-3">
          <legend class="font-semibold px-1">Ingreso de mercadería</legend>
          <select id="stock-entry-mode" class="form-select w-full p-2" required>
            <option value="">Elegí el tipo de ingreso</option>
            <option value="paid">Compra pagada</option>
            <option value="mixed">Pago parcial y deuda con proveedor</option>
            <option value="credit">Todo a deuda con proveedor</option>
            <option value="initial">Stock inicial o ya contabilizado, sin mover caja</option>
          </select>
          <label id="purchase-provider-label" hidden>Nombre del proveedor
            <input id="purchase-provider" class="form-input w-full p-2" type="text">
          </label>
          <div id="purchase-cajas" hidden>
            <p class="text-sm mb-2">Pago total del lote por caja</p>
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-2">
              ${Object.entries({usd:'USD', ars:'Efectivo ARS', mp:'Mercado Pago ARS', usdt:'USDT'}).map(([key, name]) =>
                `<label class="text-sm">${name}<input type="number" min="0" step="0.01" id="purchase-${key}"
                  class="purchase-payment form-input w-full p-2" data-wallet="${key}" placeholder="0"></label>`).join('')}
            </div>
          </div>
          <p class="text-sm font-semibold" id="purchase-summary" aria-live="polite"></p>
        </fieldset>
        <div class="flex justify-end mt-6 pt-4 border-t">
            <button type="submit" class="btn-primary py-2 px-6 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors">Añadir a Stock</button>
        </div>
    `;
  form.innerHTML = formHTML;
  for (const el of form.querySelectorAll('#stock-entry-mode, #purchase-provider, .purchase-payment')) {
    if (currentValues[el.id] !== undefined) el.value = currentValues[el.id];
  }
  updatePurchaseSummary(state);

  if (autofillData) {
    setTimeout(() => {
      setState({ addStockForm: { autofillData: null } });
    }, 0);
  }
}

/**
 * Genera el HTML para un campo de atributo dinámico.
 */
export function generateAttributeInputHTML(
  attribute,
  currentValues = {},
  formSuffix = 'reg',
  autofillData = null
) {
  const { id, name, type, options, dependsOn, required } = attribute;
  const inputId = `attr_${id}_${formSuffix}`;

  let value = autofillData?.[id] || currentValues[inputId] || '';

  const label = `<label for="${inputId}" class="block text-sm font-medium text-gray-700 mb-1">${escapeHTML(
    name
  )}</label>`;

  // Hacemos obligatorios solo Modelo y Producto. El resto opcional para carga rápida.
  const isMandatory = id === 'model' || id === 'product' || name === 'Producto';
  const requiredAttr = required && isMandatory ? 'required' : '';

  let inputHTML = '';
  let isDisabled = false;
  if (id === 'battery') {
    const gradeValue = autofillData?.grade || currentValues[`attr_grade_${formSuffix}`] || '';
    if (gradeValue === 'Caja Sellada') {
      isDisabled = true;
      value = 100;
    }
  }

  let currentOptions = Array.isArray(options) ? options : [];
  if (dependsOn && typeof options === 'object') {
    const parentInput = document.getElementById(`attr_${dependsOn}_${formSuffix}`);
    const parentValue = parentInput
      ? parentInput.value
      : autofillData?.[dependsOn] || currentValues[`attr_${dependsOn}_${formSuffix}`];

    if (parentValue && options[parentValue]) {
      currentOptions = options[parentValue];
    } else if (parentValue) {
      const fallbackInputId = `attr_${id}_${formSuffix}`;
      const fallbackValue = currentValues[fallbackInputId] || '';
      const fallbackLabel = `<label for="${fallbackInputId}" class="block text-sm font-medium text-gray-700 mb-1">${escapeHTML(
        name
      )}</label>`;
      const fallbackInputHTML = `<input type="text" id="${fallbackInputId}" data-attr-id="${id}" data-attr-name="${name}" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${escapeHTML(
        fallbackValue
      )}" placeholder="Valor personalizado" ${requiredAttr}>`;
      return `<div>${fallbackLabel}${fallbackInputHTML}</div>`;
    } else {
      // Para asegurar que siempre se muestre algo, buscamos en todas las categorías
      const allCategories = [...DEFAULT_CATEGORIES];
      const parentAttr = allCategories.flatMap((c) => c.attributes).find((a) => a.id === dependsOn);
      const parentName = parentAttr ? parentAttr.name : 'la opción anterior';
      return `<div>${label}<select id="${inputId}" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg" disabled><option>Selecciona primero ${parentName}</option></select></div>`;
    }
  }

  switch (type) {
    case 'text':
      inputHTML = `<input type="text" id="${inputId}" data-attr-id="${id}" data-attr-name="${name}" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${escapeHTML(
        value
      )}" ${requiredAttr} ${isDisabled ? 'disabled' : ''}>`;
      break;
    case 'number':
      inputHTML = `<input type="number" ${id === 'battery' ? 'min="0" max="100" step="1"' : ''} id="${inputId}" data-attr-id="${id}" data-attr-name="${name}" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${escapeHTML(
        value
      )}" ${requiredAttr} ${isDisabled ? 'disabled' : ''}>`;
      break;
    case 'select':
      const optionsHTML = currentOptions
        .map(
          (opt) =>
            `<option value="${escapeHTML(opt)}" ${opt === value ? 'selected' : ''}>${escapeHTML(
              opt
            )}</option>`
        )
        .join('');
      inputHTML = `<select id="${inputId}" data-attr-id="${id}" data-attr-name="${name}" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" ${requiredAttr} ${
        isDisabled ? 'disabled' : ''
      }><option value="">-- Seleccionar --</option>${optionsHTML}</select>`;
      break;
  }

  return `<div>${label}${inputHTML}</div>`;
}

/**
 * Renderiza la sección de gestión de categorías.
 */
export function renderCategoryManagerSection(state) {
  const { categories, categoryManager } = state;
  // Combinar categorías por defecto + usuario
  let allCategories = [...DEFAULT_CATEGORIES];
  if (categories && categories.length > 0) {
    const defaultCatsMap = new Map(allCategories.map((c) => [c.id, c]));
    categories.forEach((userCat) => {
      if (defaultCatsMap.has(userCat.id)) {
        const index = allCategories.findIndex((c) => c.id === userCat.id);
        if (index !== -1) allCategories[index] = userCat;
      } else {
        allCategories.push(userCat);
      }
    });
  }

  const listContainer = document.getElementById('category-manager-list');
  if (!listContainer) return;

  listContainer.innerHTML = allCategories
    .map(
      (cat) =>
        `<div class="category-manager-item p-3 rounded-lg flex justify-between items-center cursor-pointer border-2 ${
          categoryManager.selectedCategoryId === cat.id
            ? 'border-green-500 bg-green-50'
            : 'border-transparent hover:bg-gray-100'
        }" data-category-id="${cat.id}"><span class="font-semibold">${escapeHTML(
          cat.name
        )}</span></div>`
    )
    .join('');

  const attributesContainer = document.getElementById('category-attributes-manager');
  const placeholder = document.getElementById('category-manager-placeholder');
  if (!attributesContainer || !placeholder) return;

  const selectedCategory = allCategories.find((c) => c.id === categoryManager.selectedCategoryId);

  if (selectedCategory) {
    attributesContainer.classList.remove('hidden');
    placeholder.classList.add('hidden');
    renderCategoryProductsAndAttributes(selectedCategory);
  } else {
    attributesContainer.classList.add('hidden');
    placeholder.classList.remove('hidden');
  }
}

/**
 * Renderiza el panel derecho del gestor de categorías.
 */
export function renderCategoryProductsAndAttributes(category) {
  const container = document.getElementById('category-attributes-content');
  if (!container) return;

  const { categoryManager } = appState;
  const isEditingName = categoryManager.isEditingCategoryName;

  const nameDisplay = isEditingName
    ? `<input type="text" id="edit-category-name-input" class="text-2xl font-bold form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" value="${escapeHTML(
        category.name
      )}">`
    : `<h3 class="text-2xl font-bold text-gray-800">${escapeHTML(category.name)}</h3>`;

  const productAttribute = category.attributes.find(
    (attr) => attr.id.startsWith('attr-product-') || attr.name === 'Producto'
  );
  const productList = productAttribute ? productAttribute.options : [];

  const productListHTML =
    productList.length > 0
      ? productList
          .map(
            (productName) => `
            <div class="product-list-item bg-white p-3 rounded-lg flex justify-between items-center border border-gray-200 hover:shadow-sm transition-shadow" data-product-name="${escapeHTML(
              productName
            )}">
                <div class="flex items-center gap-2">
                    <i class="fas fa-grip-vertical drag-handle text-gray-400 cursor-move hover:text-gray-600" title="Arrastrar para reordenar"></i>
                    <span class="font-medium text-gray-700">${escapeHTML(productName)}</span>
                </div>
                <div class="flex items-center gap-2">
                    <button class="edit-product-options-btn btn-secondary text-xs py-1 px-3 bg-gray-600 hover:bg-gray-700 text-white rounded" data-product-name="${escapeHTML(
                      productName
                    )}">Editar Opciones</button>
                    <button class="delete-product-from-category-btn text-gray-400 hover:text-red-500 transition-colors" data-product-name="${escapeHTML(
                      productName
                    )}"><i class="fas fa-trash"></i></button>
                </div>
            </div>`
          )
          .join('')
      : '<p class="text-gray-400 text-center py-4">Aún no hay productos en esta categoría. ¡Añade uno!</p>';

  const generalAttributes = category.attributes.filter(
    (attr) => !attr.dependsOn && attr.id !== productAttribute?.id
  );

  const generalAttributesHTML =
    generalAttributes.length > 0
      ? generalAttributes
          .map(
            (attr) => `
            <div class="bg-gray-50 p-3 rounded-lg flex justify-between items-center border border-gray-200">
                <p class="font-medium text-gray-700">${escapeHTML(
                  attr.name
                )} <span class="text-xs text-gray-500">(${attr.type})</span></p>
                <div class="flex items-center gap-2">
                    <button class="edit-attribute-btn text-blue-500 hover:text-blue-700 transition-colors" data-attr-id="${
                      attr.id
                    }"><i class="fas fa-edit"></i></button>
                    <button class="delete-attribute-btn text-red-500 hover:text-red-700 transition-colors" data-attr-id="${
                      attr.id
                    }"><i class="fas fa-times"></i></button>
                </div>
            </div>`
          )
          .join('')
      : '<p class="text-gray-400 text-center py-4">No hay atributos generales.</p>';

  container.innerHTML = `
        <div class="flex justify-between items-start mb-6">
            <div class="flex items-center gap-3">
                ${nameDisplay}
                ${
                  isEditingName
                    ? `<button id="save-category-name-btn" class="text-green-600 hover:text-green-800 transition-colors"><i class="fas fa-check-circle fa-lg"></i></button>`
                    : `<button id="edit-category-name-btn" class="text-gray-400 hover:text-gray-600 transition-colors"><i class="fas fa-pencil-alt"></i></button>`
                }
            </div>
            <button id="delete-category-btn" class="btn-danger py-1 px-3 text-sm bg-red-600 hover:bg-red-700 text-white rounded transition-colors"><i class="fas fa-trash"></i> Eliminar Categoría</button>
        </div>

        <div class="space-y-6">
            <div>
                <div class="flex justify-between items-center mb-3">
                    <h4 class="font-semibold text-lg text-gray-800">Productos en "${escapeHTML(
                      category.name
                    )}"</h4>
                    <button id="add-new-product-to-category-btn" class="btn-primary py-1 px-3 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"><i class="fas fa-plus"></i> Añadir Producto</button>
                </div>
                <div id="product-list-container" class="space-y-2">${productListHTML}</div>
            </div>

            <div class="border-t pt-6">
                <h4 class="font-semibold text-lg text-gray-800 mb-3">Atributos Generales de la Categoría</h4>
                <div class="space-y-2 mb-4">${generalAttributesHTML}</div>
                <form id="add-attribute-form" class="grid grid-cols-1 md:grid-cols-3 gap-4 items-end bg-gray-50 p-4 rounded-lg border border-gray-200">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Nombre del Atributo</label>
                        <input type="text" id="new-attribute-name" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500" required>
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Tipo de Campo</label>
                        <select id="new-attribute-type" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500">
                            <option value="text">Texto</option>
                            <option value="number">Número</option>
                            <option value="select">Lista Desplegable</option>
                        </select>
                    </div>
                    <div id="new-attribute-options-container" class="hidden">
                        <label class="block text-sm font-medium text-gray-700 mb-1">Opciones (separadas por coma)</label>
                        <input type="text" id="new-attribute-options" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500">
                    </div>
                    <div class="md:col-span-3">
                        <button type="submit" class="btn-primary py-2 px-6 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors">Añadir Atributo General</button>
                    </div>
                </form>
            </div>
        </div>
    `;

  // Inicializar SortableJS
  const productListContainer = document.getElementById('product-list-container');
  if (productListContainer && typeof Sortable !== 'undefined') {
    new Sortable(productListContainer, {
      handle: '.drag-handle',
      animation: 150,
      ghostClass: 'sortable-ghost',
      onEnd: async (evt) => {
        const { categoryManager } = appState;
        const selectedCategory =
          appState.categories.find((c) => c.id === categoryManager.selectedCategoryId) ||
          DEFAULT_CATEGORIES.find((c) => c.id === categoryManager.selectedCategoryId);
        if (!selectedCategory) return;

        const productAttribute = selectedCategory.attributes.find(
          (attr) => attr.id.startsWith('attr-product-') || attr.name === 'Producto'
        );
        if (!productAttribute) return;

        const items = evt.target.querySelectorAll('.product-list-item');
        const newOrder = Array.from(items).map((item) => item.dataset.productName);

        const updatedAttributes = selectedCategory.attributes.map((attr) => {
          if (attr.id === productAttribute.id) {
            return { ...attr, options: newOrder };
          }
          return attr;
        });

        try {
          await updateData('categories', selectedCategory.id, { attributes: updatedAttributes });
        } catch (error) {
          console.error('Error al guardar el nuevo orden:', error);
          showModal('No se pudo guardar el nuevo orden de los productos.', 'Error');
          renderCategoryProductsAndAttributes(selectedCategory);
        }
      },
    });
  }
}

/**
 * Abre el modal para editar un producto del stock.
 */
export function openEditStockModal(item, state, formValues = null) {
  const { categories, userProviders } = state;
  let allCategories = [...DEFAULT_CATEGORIES];

  if (categories && categories.length > 0) {
    const defaultCatsMap = new Map(allCategories.map((c) => [c.id, c]));
    categories.forEach((userCat) => {
      if (defaultCatsMap.has(userCat.id)) {
        const index = allCategories.findIndex((c) => c.id === userCat.id);
        if (index !== -1) allCategories[index] = userCat;
      } else {
        allCategories.push(userCat);
      }
    });
  }

  const currentCategoryName = formValues ? formValues['edit-stock-category'] : item.category;
  const itemCategory = allCategories.find((c) => c.name === currentCategoryName);

  const currentValues = {};
  if (formValues) {
    Object.assign(currentValues, formValues);
  } else {
    currentValues[`edit-stock-category`] = item.category;
    currentValues[`edit-stock-serial`] = item.serialNumber;
    currentValues[`edit-stock-quantity`] = item.quantity;
    currentValues[`edit-stock-cost`] = item.phoneCost;
    currentValues[`edit-stock-price`] = item.suggestedSalePrice;
    currentValues[`edit-stock-finance-fee`] = item.financeFeePercent || 0;
    currentValues[`edit-stock-details`] = item.details;
    currentValues[`edit-stock-provider`] = item.providerId;
    if (itemCategory && itemCategory.attributes) {
      itemCategory.attributes.forEach((attr) => {
        const inputId = `attr_${attr.id}_edit`;
        if (item.attributes && item.attributes[attr.name] !== undefined) {
          currentValues[inputId] = item.attributes[attr.name];
        }
      });
    }
  }

  const providerOptions = `
        <option value="no-asignar" ${
          !currentValues['edit-stock-provider'] ||
          currentValues['edit-stock-provider'] === 'no-asignar'
            ? 'selected'
            : ''
        }>No Asignar</option>
        <option value="parte-de-pago" ${
          currentValues['edit-stock-provider'] === 'parte-de-pago' ? 'selected' : ''
        }>Parte de pago/Otro</option>
        ${(userProviders || [])
          .map(
            (p) =>
              `<option value="${p.id}" ${
                currentValues['edit-stock-provider'] === p.id ? 'selected' : ''
              }>${escapeHTML(p.name)}</option>`
          )
          .join('')}
    `;

  const content = `
        <form id="edit-stock-form" data-revision="${item.revision || 0}" class="space-y-4" data-id="${item.id}">
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Categoría</label>
                    <select id="edit-stock-category" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" required>
                        ${allCategories
                          .map(
                            (cat) =>
                              `<option value="${escapeHTML(cat.name)}" ${
                                currentCategoryName === cat.name ? 'selected' : ''
                              }>${escapeHTML(cat.name)}</option>`
                          )
                          .join('')}
                    </select>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">N/S (Número de Serie)</label>
                    <input type="text" id="edit-stock-serial" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${escapeHTML(
                      currentValues['edit-stock-serial'] || ''
                    )}">
                    ${item.quantity > 1 ? '<p class="text-sm">Al guardar una serie por unidad, separadas por comas, el lote se divide en equipos individuales.</p>' : ''}
                </div>
            </div>
            <div class="border-t my-6"></div>
            <div id="dynamic-attributes-container-modal" class="space-y-4">
                ${
                  itemCategory?.attributes
                    ?.map((attr) => generateAttributeInputHTML(attr, currentValues, 'edit'))
                    .join('') || ''
                }
            </div>
            <div class="border-t my-6"></div>
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Cantidad</label>
                    <input type="number" id="edit-stock-quantity" readonly class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                      currentValues['edit-stock-quantity'] || 1
                    }" min="0" required>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Costo unitario (USD)</label>
                    <input type="number" min="0" step="0.01" id="edit-stock-cost" ${item.purchaseId || item.originSaleId ? 'readonly' : ''} class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                      currentValues['edit-stock-cost'] || 0
                    }" required>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">P. Venta (USD)</label>
                    <input type="number" min="0" step="0.01" id="edit-stock-price" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                      currentValues['edit-stock-price'] || 0
                    }">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Costo financiero sugerido al vender (%)</label>
                    <input type="number" step="0.01" id="edit-stock-finance-fee" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${
                      currentValues['edit-stock-finance-fee'] || 0
                    }">
                </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Proveedor</label>
                    <select id="edit-stock-provider" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors">${providerOptions}</select>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Detalles</label>
                    <textarea id="edit-stock-details" class="form-textarea w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" rows="3">${escapeHTML(
                      currentValues['edit-stock-details'] || ''
                    )}</textarea>
                </div>
            </div>
        </form>
    `;

  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded transition-colors">Cancelar</button>
        ${item.purchaseId && can('canAccessCapital') && can('canAccessStock') && !item.revision ?
          '<button type="button" class="void-purchase-btn btn-danger px-3 py-2" data-id="' + escapeHTML(item.id) +
          '">Anular ingreso completo (' + item.lotSize + ')</button>' : ''}
        <button type="submit" form="edit-stock-form" class="btn-primary px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors">Guardar Cambios</button>
    `;
  showModal(content, `Editar Producto`, footer);
}

/**
 * Muestra un modal con los detalles de un producto.
 */
export function showItemDetailsModal(item) {
  if (!item) return;
  const displayModel = item.attributes?.['Producto'] || item.attributes?.['Modelo'] || item.model;

  const attributesHTML =
    item.attributes && Object.keys(item.attributes).length > 0
      ? Object.entries(item.attributes)
          .map(
            ([key, value]) =>
              `<div class="flex justify-between py-1"><span class="text-gray-600">${escapeHTML(
                key
              )}:</span><span class="font-semibold">${escapeHTML(String(value))}</span></div>`
          )
          .join('')
      : '<p class="text-gray-500">No hay atributos específicos para este producto.</p>';

  const providerHTML = item.providerName
    ? `<div class="border-t pt-3"><h4 class="font-semibold mb-1">Proveedor</h4><p class="text-sm text-gray-600">${escapeHTML(
        item.providerName
      )}</p></div>`
    : '';

  const content = `
        <div class="space-y-3">
            <div class="bg-gray-100 p-3 rounded-lg">
                <div class="flex justify-between text-lg"><span class="font-bold">${escapeHTML(
                  displayModel
                )}</span><span class="text-gray-500">${escapeHTML(item.category)}</span></div>
                <div class="text-sm text-center text-gray-500 font-mono">${escapeHTML(
                  item.serialNumber
                )}</div>
            </div>
            <div class="border-t pt-3">
                <h4 class="font-semibold mb-2">Atributos</h4>
                <div class="text-sm space-y-1">${attributesHTML}</div>
            </div>
            ${providerHTML}
            <div class="border-t pt-3">
                <h4 class="font-semibold mb-2">Detalles Adicionales</h4>
                <p class="text-sm text-gray-600">${escapeHTML(
                  item.details || 'Sin detalles adicionales.'
                )}</p>
            </div>
        </div>
    `;
  showModal(content, 'Detalles del Producto');
}

/**
 * Abre el modal para editar un atributo de una categoría.
 */
export function openEditAttributeModal(categoryId, attribute) {
  const isSelect = attribute.type === 'select';
  const optionsValue =
    attribute.options && Array.isArray(attribute.options) ? attribute.options.join(', ') : '';
  const content = `
        <form id="edit-attribute-form" class="space-y-4" data-category-id="${categoryId}" data-attr-id="${
    attribute.id
  }">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Nombre del Atributo</label>
                <input type="text" id="edit-attribute-name" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${escapeHTML(
                  attribute.name
                )}" required>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Tipo de Campo</label>
                <select id="edit-attribute-type" class="form-select w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors">
                    <option value="text" ${
                      attribute.type === 'text' ? 'selected' : ''
                    }>Texto</option>
                    <option value="number" ${
                      attribute.type === 'number' ? 'selected' : ''
                    }>Número</option>
                    <option value="select" ${
                      attribute.type === 'select' ? 'selected' : ''
                    }>Lista Desplegable</option>
                </select>
            </div>
            <div id="edit-attribute-options-container" class="${isSelect ? '' : 'hidden'}">
                <label class="block text-sm font-medium text-gray-700 mb-1">Opciones (separadas por coma)</label>
                <input type="text" id="edit-attribute-options" class="form-input w-full py-2 px-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors" value="${escapeHTML(
                  optionsValue
                )}">
            </div>
        </form>
    `;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded transition-colors">Cancelar</button>
        <button type="submit" form="edit-attribute-form" class="btn-primary px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors">Guardar Cambios</button>
    `;
  showModal(content, `Editar Atributo: ${attribute.name}`, footer);
}

/**
 * Abre un modal para editar las opciones de los atributos dependientes.
 */
export function openEditProductOptionsModal(categoryId, productName) {
  // CORRECCIÓN: Buscar primero en appState, y si no existe, usar DEFAULT_CATEGORIES
  let category = appState.categories ? appState.categories.find((c) => c.id === categoryId) : null;

  if (!category) {
    // Si no está en las del usuario, buscamos en las por defecto
    category = DEFAULT_CATEGORIES.find((c) => c.id === categoryId);
  }

  // Si aún así no existe, salimos para evitar el error
  if (!category) {
    console.error('Categoría no encontrada:', categoryId);
    return;
  }

  // --- El resto de la función sigue igual ---
  const productAttribute = category.attributes.find(
    (attr) => attr.id.startsWith('attr-product-') || attr.name === 'Producto'
  );

  if (!productAttribute) return;

  const dependentAttributes = category.attributes.filter(
    (attr) => attr.dependsOn === productAttribute.id
  );

  const editorsHTML = dependentAttributes
    .map((attr) => {
      const currentOptions =
        typeof attr.options === 'object' && attr.options[productName]
          ? attr.options[productName]
          : [];
      const optionsListHTML = currentOptions
        .map(
          (opt) => `
            <div class="attribute-option-item flex items-center justify-between bg-gray-100 p-2 rounded" data-option-value="${escapeHTML(
              opt
            )}">
                <span>${escapeHTML(opt)}</span>
                <button type="button" class="delete-attribute-option-btn text-red-500 hover:text-red-700 transition-colors"
                        data-category-id="${categoryId}" data-product-name="${escapeHTML(
            productName
          )}" data-attr-id="${attr.id}" data-option-value="${escapeHTML(opt)}">
                    <i class="fas fa-times"></i>
                </button>
            </div>`
        )
        .join('');

      return `
            <div class="dependent-attribute-editor border border-gray-200 p-3 rounded-lg bg-white" data-attr-id="${
              attr.id
            }">
                <div class="flex justify-between items-center mb-2">
                    <label class="block text-sm font-medium text-gray-700">${escapeHTML(
                      attr.name
                    )}</label>
                    <button type="button" class="delete-dependent-attribute-btn text-gray-400 hover:text-red-600 transition-colors" title="Eliminar este atributo"
                            data-category-id="${categoryId}" data-product-name="${escapeHTML(
        productName
      )}" data-attr-id-to-delete="${attr.id}">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </div>
                <div class="space-y-2 mb-2">${optionsListHTML}</div>
                <div class="flex items-center gap-2 mt-3 pt-3 border-t">
                    <input type="text" class="add-option-input form-input flex-grow p-2 text-sm border border-gray-300 rounded focus:ring-2 focus:ring-blue-500 focus:border-blue-500" placeholder="Añadir nueva opción...">
                    <button type="button" class="add-attribute-option-btn btn-secondary py-2 px-3 text-sm bg-gray-600 hover:bg-gray-700 text-white rounded transition-colors"
                            data-category-id="${categoryId}" data-product-name="${escapeHTML(
        productName
      )}" data-attr-id="${attr.id}">
                        <i class="fas fa-plus"></i>
                    </button>
                </div>
            </div>`;
    })
    .join('');

  const content = `
        <form id="edit-product-options-form" class="space-y-4" data-category-id="${categoryId}" data-product-attribute-id="${
    productAttribute.id
  }" data-product-name="${escapeHTML(productName)}">
            <p class="text-gray-600">Define las opciones disponibles para cada atributo cuando el producto seleccionado sea <strong>${escapeHTML(
              productName
            )}</strong>.</p>
            ${editorsHTML}
        </form>
        <div class="border-t pt-4 mt-4">
            <h4 class="font-semibold text-sm mb-2 text-gray-800">Añadir Nuevo Atributo Dependiente</h4>
            <form id="add-dependent-attribute-form" class="flex items-end gap-2" data-category-id="${categoryId}" data-product-attribute-id="${
    productAttribute.id
  }" data-product-name="${escapeHTML(productName)}">
                <div class="flex-grow">
                    <label class="block text-xs font-medium text-gray-700 mb-1">Nombre del Atributo</label>
                    <input type="text" id="new-dependent-attr-name" class="form-input w-full p-2 text-sm border border-gray-300 rounded focus:ring-2 focus:ring-blue-500 focus:border-blue-500" required>
                </div>
                <button type="submit" class="btn-primary py-2 px-3 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"><i class="fas fa-plus"></i></button>
            </form>
        </div>
    `;

  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded transition-colors">Cancelar</button>
        <button type="submit" form="edit-product-options-form" class="btn-primary px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors">Guardar Opciones</button>
    `;

  showModal(content, `Editar Opciones de ${productName}`, footer);

  const modal = document.getElementById('app-modal');
  if (modal) {
    modal.addEventListener('click', async (e) => {
      if (e.target.closest('.add-attribute-option-btn')) {
        const button = e.target.closest('.add-attribute-option-btn');
        const { categoryId, productName, attrId } = button.dataset;
        const input = button.previousElementSibling;
        const newOptionValue = input.value.trim();

        if (newOptionValue) {
          const category = appState.categories.find((c) => c.id === categoryId);
          if (!category) return;

          const updatedAttributes = JSON.parse(JSON.stringify(category.attributes));
          const attributeToUpdate = updatedAttributes.find((attr) => attr.id === attrId);

          if (attributeToUpdate && typeof attributeToUpdate.options === 'object') {
            if (!attributeToUpdate.options[productName]) {
              attributeToUpdate.options[productName] = [];
            }
            if (!attributeToUpdate.options[productName].includes(newOptionValue)) {
              attributeToUpdate.options[productName].push(newOptionValue);
              await updateData('categories', categoryId, { attributes: updatedAttributes });
              openEditProductOptionsModal(categoryId, productName);
            } else {
              input.value = '';
            }
          }
        }
      }
    });
  }
}
