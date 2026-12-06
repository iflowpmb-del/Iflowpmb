import { charts, appState } from '../state.js';
import { formatCurrency, escapeHTML } from './utils.js';

// ===============================================================
// Configuración central para el módulo de Análisis Inteligente
// ===============================================================
const ANALYSIS_CONFIG = {
  ventas: {
    label: 'Ventas',
    groups: {
      category: 'Categoría',
      product: 'Producto Específico',
      salesperson: 'Vendedor',
    },
    metrics: {
      revenue: 'Total Facturado (USD)',
      units: 'Unidades Vendidas',
      grossProfit: 'Ganancia Bruta (USD)', // Ganancia antes de comisiones y costos financieros
    },
  },
  rentabilidad: {
    label: 'Rentabilidad',
    groups: {
      category: 'Categoría',
      product: 'Producto Específico',
      salesperson: 'Vendedor',
    },
    metrics: {
      netProfit: 'Ganancia Neta (USD)', // Ganancia después de comisiones y costos financieros
      margin: 'Margen de Ganancia Neta (%)', // Basado en Ganancia Neta
    },
  },
  inventario: {
    label: 'Inventario',
    groups: {
      category: 'Categoría',
      provider: 'Proveedor',
      grade: 'Grado del Producto',
    },
    metrics: {
      costValue: 'Valor de Costo Total (USD)',
      units: 'Cantidad de Unidades',
      age: 'Antigüedad Promedio (días)',
    },
  },
  clientes: {
    label: 'Clientes',
    groups: {
      top_revenue: 'Mayor Volumen de Compra (USD)',
      top_purchases: 'Mayor Cantidad de Compras',
      top_profit: 'Mayor Ganancia Neta Generada (USD)', // Ahora basado en ganancia neta
    },
    metrics: {
      value: 'Valor',
    },
  },
  gastos: {
    label: 'Gastos',
    groups: {
      type: 'Tipo de Gasto', // Incluye comisiones y costos financieros como tipos implícitos
    },
    metrics: {
      totalSpent: 'Monto Total Gastado (USD)',
    },
  },
};

/**
 * Renderiza la sección de Análisis Inteligente, poblando los selectores y mostrando los resultados.
 * @param {object} state El estado actual de la aplicación.
 */
export function renderIntelligentAnalysisSection(state) {
  const { sales, stock, clients, salespeople, dailyExpenses, categories, ui } = state;
  // Añadir chequeo para dailyExpenses por si acaso
  if (!sales || !stock || !clients || !dailyExpenses || !ui.analysis) return;

  const areaSelector = document.getElementById('analysis-area-selector');
  const groupbySelector = document.getElementById('analysis-groupby-selector');
  const metricSelector = document.getElementById('analysis-metric-selector');
  const resultsContainer = document.getElementById('analysis-results-container');

  if (!areaSelector || !groupbySelector || !metricSelector || !resultsContainer) return;

  // Actualizar estado visual de botones de filtro
  const { analysisPeriod, analysisCustomStartDate, analysisCustomEndDate } = ui.analysis;
  document
    .querySelectorAll('.filter-btn[data-hub="analysis"]')
    .forEach((btn) =>
      btn.classList.toggle('filter-btn-active', btn.dataset.period === analysisPeriod)
    );
  const customControls = document.getElementById('analysis-custom-date-range-controls');
  if (customControls) {
    customControls.classList.toggle('hidden', analysisPeriod !== 'custom');
  }

  const {
    analysisArea = 'ventas', // Valor por defecto
    analysisGroupby,
    analysisMetric,
  } = ui.analysis;

  // 1. Poblar selectores (si es la primera vez)
  if (areaSelector.options.length <= 1) {
    areaSelector.innerHTML = Object.entries(ANALYSIS_CONFIG)
      .map(
        ([key, config]) =>
          `<option value="${key}" ${analysisArea === key ? 'selected' : ''}>${
            config.label
          }</option>`
      )
      .join('');
  } else {
    // Asegurar que el valor seleccionado coincida con el estado
    if (areaSelector.value !== analysisArea) areaSelector.value = analysisArea;
  }

  // 2. Poblar selectores dependientes (Agrupación y Métrica)
  const currentConfig = ANALYSIS_CONFIG[analysisArea];
  // Usar el primer grupo/métrica como default si no hay uno seleccionado en el estado
  const selectedGroupby = analysisGroupby || Object.keys(currentConfig.groups)[0];
  const selectedMetric = analysisMetric || Object.keys(currentConfig.metrics)[0];

  groupbySelector.innerHTML = Object.entries(currentConfig.groups)
    .map(
      ([key, label]) =>
        `<option value="${key}" ${selectedGroupby === key ? 'selected' : ''}>${label}</option>`
    )
    .join('');

  metricSelector.innerHTML = Object.entries(currentConfig.metrics)
    .map(
      ([key, label]) =>
        `<option value="${key}" ${selectedMetric === key ? 'selected' : ''}>${label}</option>`
    )
    .join('');

  // Asegurar que los selectores reflejen el estado actual (importante si se cambia el área)
  if (groupbySelector.value !== selectedGroupby) groupbySelector.value = selectedGroupby;
  if (metricSelector.value !== selectedMetric) metricSelector.value = selectedMetric;

  // 3. Filtrar datos por rango de fechas
  const now = new Date();
  let startDate, endDate;
  switch (analysisPeriod) {
    case 'today':
      startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
      break;
    case 'week':
      const dayW = now.getDay();
      startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - dayW + (dayW === 0 ? -6 : 1)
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
      startDate = analysisCustomStartDate
        ? new Date(analysisCustomStartDate + 'T00:00:00Z')
        : new Date(0);
      endDate = analysisCustomEndDate ? new Date(analysisCustomEndDate + 'T23:59:59Z') : new Date();
      break;
    default:
      startDate = new Date(0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
  }

  const salesInPeriod = sales.filter((s) => {
    const saleDate = s.soldAt?.toDate() || new Date(s.saleDate + 'T12:00:00Z'); // Asegurar interpretación UTC
    return saleDate >= startDate && saleDate <= endDate;
  });
  const expensesInPeriod = dailyExpenses.filter((e) => {
    if (!e.date) return false;
    const expenseDate = new Date(e.date + 'T12:00:00Z'); // Asegurar interpretación UTC
    return expenseDate >= startDate && expenseDate <= endDate;
  });
  // Filtrar stock no necesita fecha, se usa el estado actual

  // 4. Calcular resultados
  let results = [];
  let headers = ['Grupo', currentConfig.metrics[selectedMetric] || 'Valor']; // Encabezado por defecto

  try {
    switch (analysisArea) {
      case 'ventas':
      case 'rentabilidad': {
        const data = {};
        salesInPeriod.forEach((sale) => {
          (sale.items || []).forEach((item) => {
            let key;
            switch (selectedGroupby) {
              case 'category':
                key = item.category || 'Sin Categoría';
                break;
              case 'product':
                key = item.model || 'Producto Desconocido';
                break;
              case 'salesperson':
                key = sale.salespersonName || 'Sin Vendedor';
                break;
              default:
                key = 'General'; // Fallback
            }
            if (!data[key])
              data[key] = { revenue: 0, units: 0, cost: 0, commission: 0, financeFee: 0 }; // NUEVO: financeFee

            const itemCount = sale.items.length || 1; // Para prorratear gastos
            data[key].revenue += item.salePrice || 0;
            data[key].units++;
            data[key].cost += item.phoneCost || 0;
            data[key].commission += (sale.commissionUSD || 0) / itemCount;
            // MODIFICADO: Sumar costo financiero prorrateado
            data[key].financeFee += (sale.financeFeeUSD || 0) / itemCount;
          });
        });

        results = Object.entries(data).map(([key, values]) => {
          const grossProfit = values.revenue - values.cost;
          // MODIFICADO: Restar también el costo financiero para la ganancia neta
          const netProfit = grossProfit - values.commission - values.financeFee;
          let metricValue;
          switch (selectedMetric) {
            case 'revenue':
              metricValue = values.revenue;
              break;
            case 'units':
              metricValue = values.units;
              break;
            case 'grossProfit':
              metricValue = grossProfit;
              break; // Ganancia bruta se mantiene igual
            case 'netProfit':
              metricValue = netProfit;
              break; // Ganancia neta ahora incluye costo financiero
            case 'margin':
              // MODIFICADO: Calcular margen sobre costo usando ganancia neta
              metricValue =
                values.cost > 0 ? (netProfit / values.cost) * 100 : netProfit > 0 ? Infinity : 0; // Manejar costo cero
              break;
            default:
              metricValue = 0; // Fallback
          }
          return { group: key, value: metricValue };
        });
        break;
      } // Fin case ventas/rentabilidad

      case 'inventario': {
        const invData = {};
        stock.forEach((item) => {
          let key;
          switch (selectedGroupby) {
            case 'category':
              key = item.category || 'Sin Categoría';
              break;
            case 'provider':
              key = item.providerName || 'No Asignado';
              break;
            case 'grade':
              key = item.attributes?.Grado || 'Sin Grado';
              break;
            default:
              key = 'General';
          }
          if (!invData[key]) invData[key] = { costValue: 0, units: 0, totalAge: 0, countForAge: 0 };
          const quantity = item.quantity || 1;
          invData[key].costValue += (item.phoneCost || 0) * quantity;
          invData[key].units += quantity;
          if (item.createdAt?.toDate) {
            const age = (new Date() - item.createdAt.toDate()) / (1000 * 3600 * 24);
            invData[key].totalAge += age * quantity;
            invData[key].countForAge += quantity;
          }
        });

        results = Object.entries(invData).map(([key, values]) => {
          let metricValue;
          switch (selectedMetric) {
            case 'costValue':
              metricValue = values.costValue;
              break;
            case 'units':
              metricValue = values.units;
              break;
            case 'age':
              metricValue = values.countForAge > 0 ? values.totalAge / values.countForAge : 0;
              break;
            default:
              metricValue = 0;
          }
          return { group: key, value: metricValue };
        });
        break;
      } // Fin case inventario

      case 'clientes': {
        const clientData = {};
        salesInPeriod.forEach((sale) => {
          const id = sale.clientId;
          if (!id) return; // Saltar ventas sin cliente asignado
          if (!clientData[id])
            clientData[id] = { name: sale.customerName, purchases: 0, revenue: 0, profit: 0 };
          clientData[id].purchases++;
          clientData[id].revenue += sale.total || 0;
          // MODIFICADO: Calcular ganancia NETA por venta para el ranking
          const saleGrossProfit = (sale.items || []).reduce(
            (sum, i) => sum + ((i.salePrice || 0) - (i.phoneCost || 0)),
            0
          );
          const saleNetProfit =
            saleGrossProfit - (sale.commissionUSD || 0) - (sale.financeFeeUSD || 0);
          clientData[id].profit += saleNetProfit;
        });

        results = Object.values(clientData).map((c) => {
          let metricValue;
          switch (selectedGroupby) {
            case 'top_revenue':
              metricValue = c.revenue;
              break;
            case 'top_purchases':
              metricValue = c.purchases;
              break;
            case 'top_profit':
              metricValue = c.profit;
              break; // Ahora usa ganancia neta
            default:
              metricValue = 0;
          }
          return { group: c.name, value: metricValue };
        });
        headers = ['Cliente', currentConfig.groups[selectedGroupby] || 'Valor']; // Usar etiqueta del grupo como cabecera
        break;
      } // Fin case clientes

      case 'gastos': {
        const expenseData = {
          'Comisiones Venta': 0,
          'Costos Financieros Venta': 0,
          'Pagos Fijos': 0,
          'Gastos Diarios/Variables': 0,
        };
        // Sumar gastos directos
        expensesInPeriod.forEach((expense) => {
          if (expense.isFixedPayment) {
            expenseData['Pagos Fijos'] += expense.amountUSD || 0;
          } else {
            expenseData['Gastos Diarios/Variables'] += expense.amountUSD || 0;
          }
        });
        // Sumar comisiones y costos financieros de las ventas en el período
        salesInPeriod.forEach((sale) => {
          expenseData['Comisiones Venta'] += sale.commissionUSD || 0;
          expenseData['Costos Financieros Venta'] += sale.financeFeeUSD || 0;
        });

        results = Object.entries(expenseData)
          .filter(([key, value]) => value > 0) // Solo mostrar tipos con gasto > 0
          .map(([key, value]) => ({ group: key, value }));
        break;
      } // Fin case gastos
    } // Fin switch(analysisArea)
  } catch (error) {
    console.error('Error al calcular el análisis:', error);
    resultsContainer.innerHTML = `<p class="text-center text-red-500 py-6">Ocurrió un error al generar el análisis.</p>`;
    return;
  }

  // 5. Renderizar resultados
  results.sort((a, b) => b.value - a.value); // Ordenar siempre descendente por valor

  if (results.length === 0) {
    resultsContainer.innerHTML = `<p class="text-center text-gray-500 py-8">No hay datos suficientes para mostrar en el período seleccionado.</p>`;
    return;
  }

  // Función de formato (ajustada para manejar Infinity)
  const formatValue = (value, metric) => {
    if (value === Infinity) return '∞ %'; // Mostrar símbolo infinito para margen con costo 0
    if (metric === 'units' || metric === 'top_purchases') return value.toFixed(0);
    if (metric === 'margin') return `${value.toFixed(1)}%`; // Reducir a 1 decimal para margen
    if (metric === 'age') return `${value.toFixed(0)} días`;
    return formatCurrency(value, 'USD'); // Formato moneda para el resto
  };

  resultsContainer.innerHTML = `
        <div class="overflow-x-auto mt-6 border rounded-lg shadow-sm">
            <table class="min-w-full text-sm bg-white">
                <thead class="bg-gray-100">
                    <tr>
                        <th class="p-3 text-left font-semibold text-gray-600 uppercase tracking-wider">${
                          headers[0]
                        }</th>
                        <th class="p-3 text-right font-semibold text-gray-600 uppercase tracking-wider">${
                          headers[1]
                        }</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-gray-200">
                    ${results
                      .map(
                        (r) => `
                        <tr class="hover:bg-gray-50">
                            <td class="p-3 whitespace-nowrap">${escapeHTML(r.group)}</td>
                            <td class="p-3 text-right font-semibold whitespace-nowrap">${formatValue(
                              r.value,
                              selectedMetric
                            )}</td>
                        </tr>
                    `
                      )
                      .join('')}
                </tbody>
            </table>
        </div>
    `;
}
// ===============================================================
// FIN DE MODIFICACIÓN: Análisis Inteligente
// ===============================================================

/**
 * Renderiza las sub-secciones de la pestaña de Reportes.
 * @param {object} state El estado actual de la aplicación.
 */
export function renderReportsSections(state) {
  renderDashboardSection(state);
  renderIntelligentAnalysisSection(state); // Llamada añadida para renderizar siempre
}

/**
 * Renderiza el Dashboard principal con sus métricas y gráficos.
 * @param {object} state El estado actual de la aplicación.
 */
function renderDashboardSection(state) {
  if (!state.sales || !state.dailyExpenses) return;
  const { sales, dailyExpenses, ui } = state;
  const { dashboardPeriod, dashboardCustomStartDate, dashboardCustomEndDate } = ui.dashboard;

  const activeSales = sales.filter((s) => s.status !== 'reverted'); // Excluir anuladas
  const customControls = document.getElementById('dashboard-custom-date-range-controls');
  if (customControls) {
    customControls.classList.toggle('hidden', dashboardPeriod !== 'custom');
  }
  document
    .querySelectorAll('.filter-btn[data-hub="dashboard"]')
    .forEach((btn) =>
      btn.classList.toggle('filter-btn-active', btn.dataset.period === dashboardPeriod)
    );

  // Lógica de filtrado de fechas (sin cambios)
  const now = new Date();
  let startDate, endDate;
  switch (dashboardPeriod) {
    case 'today':
      startDate = new Date();
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
      break;
    case 'week':
      const dayW = now.getDay();
      startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - dayW + (dayW === 0 ? -6 : 1)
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
      startDate = dashboardCustomStartDate
        ? new Date(dashboardCustomStartDate + 'T00:00:00Z')
        : new Date(0);
      endDate = dashboardCustomEndDate
        ? new Date(dashboardCustomEndDate + 'T23:59:59Z')
        : new Date();
      break;
    default:
      startDate = new Date(0);
      endDate = new Date();
      endDate.setHours(23, 59, 59, 999);
  }

  const salesInPeriod = activeSales.filter((s) => {
    const saleDate = s.soldAt?.toDate() || new Date(s.saleDate + 'T12:00:00Z'); // Asegurar UTC
    return saleDate >= startDate && saleDate <= endDate;
  });
  const dailyExpensesInPeriod = dailyExpenses.filter((e) => {
    if (!e.date) return false;
    const expenseDate = new Date(e.date + 'T12:00:00Z'); // Asegurar UTC
    return expenseDate >= startDate && expenseDate <= endDate;
  });

  // Cálculos de Resumen (MODIFICADOS)
  const totalSales = salesInPeriod.reduce((sum, s) => sum + (s.total || 0), 0);
  const grossProfit = salesInPeriod.reduce((sum, s) => {
    const itemsCost = (s.items || []).reduce((itemSum, i) => itemSum + (i.phoneCost || 0), 0);
    return sum + ((s.total || 0) - itemsCost);
  }, 0);
  const dailyCosts = dailyExpensesInPeriod.reduce((sum, e) => sum + (e.amountUSD || 0), 0);
  const totalCommissions = salesInPeriod.reduce((sum, s) => sum + (s.commissionUSD || 0), 0);
  // MODIFICADO: Sumar también los costos financieros
  const totalFinanceFees = salesInPeriod.reduce((sum, s) => sum + (s.financeFeeUSD || 0), 0);
  const totalExpenses = dailyCosts + totalCommissions + totalFinanceFees; // Gastos directos + comisiones + costos financieros
  const netProfit = grossProfit - totalExpenses; // Ganancia Neta final

  // Renderizado de Resumen (sin cambios en HTML, solo valores)
  document.getElementById('summary-sales').textContent = formatCurrency(totalSales, 'USD');
  document.getElementById('summary-gross-profit').textContent = formatCurrency(grossProfit, 'USD');
  document.getElementById('summary-expenses').textContent = formatCurrency(totalExpenses, 'USD'); // Ahora incluye todo
  const netProfitEl = document.getElementById('summary-net-profit');
  if (netProfitEl) {
    netProfitEl.textContent = formatCurrency(netProfit, 'USD');
    netProfitEl.className = `text-2xl font-bold ${
      netProfit >= 0 ? 'profit-positive' : 'profit-negative'
    }`;
  }

  // --- Renderizado de Gráficos (con cálculos actualizados) ---
  renderPerformanceChart(salesInPeriod, dailyExpensesInPeriod, startDate, endDate); // Modificado internamente
  const executedFixedExpenses = dailyExpensesInPeriod
    .filter((e) => e.isFixedPayment)
    .reduce((sum, e) => sum + e.amountUSD, 0);
  const pureDailyExpenses = dailyCosts - executedFixedExpenses; // Gastos diarios sin los fijos
  renderExpenseBreakdownChart(
    totalCommissions,
    totalFinanceFees,
    executedFixedExpenses,
    pureDailyExpenses
  ); // Modificado para incluir financeFees
  renderNetProfitCategoryChart(salesInPeriod); // Modificado internamente
  renderSalesMetricsChart(salesInPeriod); // Modificado internamente
}

/**
 * Renderiza el gráfico de rendimiento (Ingresos vs Gastos).
 * @param {Array} salesInPeriod Ventas en el período seleccionado.
 * @param {Array} dailyExpensesInPeriod Gastos en el período seleccionado.
 * @param {Date} startDate Fecha de inicio del período.
 * @param {Date} endDate Fecha de fin del período.
 */
function renderPerformanceChart(salesInPeriod, dailyExpensesInPeriod, startDate, endDate) {
  const ctxEl = document.getElementById('performance-chart');
  if (!ctxEl) return;
  const ctx = ctxEl.getContext('2d');
  if (charts.performance) charts.performance.destroy();
  const timeDiffDays = (endDate - startDate) / (1000 * 3600 * 24);
  const timeUnit = timeDiffDays > 90 ? 'month' : timeDiffDays > 7 ? 'week' : 'day'; // Añadido 'week'

  // Función para obtener la clave de agrupación
  const getGroupKey = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth(); // 0-11
    if (timeUnit === 'day') {
      const day = String(date.getDate()).padStart(2, '0');
      return `${year}-${String(month + 1).padStart(2, '0')}-${day}`;
    }
    if (timeUnit === 'week') {
      const firstDayOfWeek = new Date(date);
      firstDayOfWeek.setDate(date.getDate() - date.getDay() + (date.getDay() === 0 ? -6 : 1)); // Lunes
      const weekMonth = String(firstDayOfWeek.getMonth() + 1).padStart(2, '0');
      const weekDay = String(firstDayOfWeek.getDate()).padStart(2, '0');
      return `${firstDayOfWeek.getFullYear()}-W${weekMonth}-${weekDay}`; // Clave única para la semana
    }
    // month
    return `${year}-${String(month + 1).padStart(2, '0')}`;
  };

  // Crear estructura de datos agrupados inicial
  const groupedData = {};
  let currentDate = new Date(startDate);
  while (currentDate <= endDate) {
    const key = getGroupKey(currentDate);
    if (!groupedData[key]) {
      const labelFormat = {
        day: (d) => d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }),
        week: (d) => {
          // Etiqueta para semana
          const firstDay = new Date(d);
          firstDay.setDate(d.getDate() - d.getDay() + (d.getDay() === 0 ? -6 : 1));
          const lastDay = new Date(firstDay);
          lastDay.setDate(firstDay.getDate() + 6);
          return `${firstDay.getDate()} ${firstDay.toLocaleString('es-ES', {
            month: 'short',
          })} - ${lastDay.getDate()} ${lastDay.toLocaleString('es-ES', { month: 'short' })}`;
        },
        month: (d) => d.toLocaleString('es-ES', { month: 'short', year: 'numeric' }),
      };
      groupedData[key] = {
        label: labelFormat[timeUnit](new Date(currentDate)),
        income: 0,
        expenses: 0,
        grossProfit: 0,
        commissions: 0,
        financeFees: 0, // NUEVO: financeFees
        date: new Date(currentDate), // Guardar fecha para ordenar
      };
    }
    // Incrementar fecha según unidad de tiempo
    if (timeUnit === 'day') currentDate.setDate(currentDate.getDate() + 1);
    else if (timeUnit === 'week') currentDate.setDate(currentDate.getDate() + 7);
    else currentDate.setMonth(currentDate.getMonth() + 1);
  }

  // Agrupar ventas
  salesInPeriod.forEach((sale) => {
    const saleDate = sale.soldAt?.toDate() || new Date(sale.saleDate + 'T12:00:00Z');
    const key = getGroupKey(saleDate);
    if (groupedData[key]) {
      const itemsCost = (sale.items || []).reduce((sum, i) => sum + (i.phoneCost || 0), 0);
      groupedData[key].income += sale.total || 0;
      groupedData[key].grossProfit += (sale.total || 0) - itemsCost;
      groupedData[key].commissions += sale.commissionUSD || 0;
      // MODIFICADO: Acumular costos financieros
      groupedData[key].financeFees += sale.financeFeeUSD || 0;
    }
  });
  // Agrupar gastos diarios
  dailyExpensesInPeriod.forEach((expense) => {
    const expenseDate = new Date(expense.date + 'T12:00:00Z');
    const key = getGroupKey(expenseDate);
    if (groupedData[key]) {
      groupedData[key].expenses += expense.amountUSD || 0;
    }
  });

  const sortedGroups = Object.values(groupedData).sort((a, b) => a.date - b.date);

  charts.performance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: sortedGroups.map((g) => g.label),
      datasets: [
        {
          label: 'Ingresos',
          data: sortedGroups.map((g) => g.income),
          backgroundColor: 'rgba(52, 199, 89, 0.7)',
          order: 1,
        },
        {
          label: 'Gastos (Directos)',
          data: sortedGroups.map((g) => g.expenses),
          backgroundColor: 'rgba(255, 149, 0, 0.7)',
          order: 1,
        }, // Cambiado color gastos directos
        {
          label: 'Costos Venta (Com+Fin)',
          data: sortedGroups.map((g) => g.commissions + g.financeFees),
          backgroundColor: 'rgba(255, 59, 48, 0.7)',
          order: 1,
        }, // NUEVO: Barra para Comisiones + Financieros
        {
          label: 'Ganancia Bruta',
          data: sortedGroups.map((g) => g.grossProfit),
          borderColor: '#00aaff',
          borderWidth: 2,
          type: 'line',
          tension: 0.3,
          fill: false,
          order: 0,
        },
        {
          label: 'Ganancia Neta',
          // MODIFICADO: Restar gastos directos, comisiones Y costos financieros
          data: sortedGroups.map((g) => g.grossProfit - g.expenses - g.commissions - g.financeFees),
          borderColor: '#5856d6',
          borderWidth: 2,
          type: 'line',
          tension: 0.3,
          fill: false,
          order: 0,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { position: 'top' }, tooltip: { mode: 'index', intersect: false } }, // Tooltip mejorado
      scales: { x: { stacked: false }, y: { beginAtZero: true, stacked: false } }, // Asegurar que no esté stackeado
    },
  });
}

/**
 * Renderiza el gráfico de desglose de gastos.
 * @param {number} commissions Comisiones totales de vendedores.
 * @param {number} financeFees Costos financieros totales de ventas. // NUEVO PARÁMETRO
 * @param {number} executedFixed Gastos fijos pagados.
 * @param {number} daily Gastos diarios puros (sin fijos). // Ajustado
 */
function renderExpenseBreakdownChart(commissions, financeFees, executedFixed, daily) {
  // Modificado
  const chartContainer = document.getElementById('expense-chart-container');
  if (!chartContainer) return;

  chartContainer.innerHTML = '<canvas id="expense-breakdown-chart"></canvas>'; // Limpiar siempre
  const ctxEl = document.getElementById('expense-breakdown-chart');
  if (!ctxEl) return;

  const totalExpenses = commissions + financeFees + executedFixed + daily; // Modificado

  if (totalExpenses < 0.01) {
    // Usar comparación con tolerancia
    if (charts.expenseBreakdown) {
      charts.expenseBreakdown.destroy();
      charts.expenseBreakdown = null;
    }
    chartContainer.innerHTML =
      '<div class="flex items-center justify-center h-full text-gray-400">Sin datos de gastos.</div>';
    const summaryContainer = document.getElementById('expense-breakdown-summary');
    if (summaryContainer) summaryContainer.innerHTML = '';
    return;
  }

  if (charts.expenseBreakdown) {
    charts.expenseBreakdown.destroy();
  }

  // Datos y etiquetas actualizados
  const labels = ['Comisiones', 'C. Financieros', 'Pagos Fijos', 'Gastos Diarios'];
  const data = [commissions, financeFees, executedFixed, daily];
  const backgroundColors = ['#5856d6', '#ff9500', '#ff3b30', '#ffcc00']; // Nuevos colores

  charts.expenseBreakdown = new Chart(ctxEl.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [
        { data: data, backgroundColor: backgroundColors, borderColor: '#ffffff', borderWidth: 2 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } }, // Leyenda abajo
    },
  });

  // Resumen actualizado
  const summaryContainer = document.getElementById('expense-breakdown-summary');
  if (summaryContainer) {
    summaryContainer.innerHTML = `
          <ul class="space-y-1 text-sm mt-3">
              ${labels
                .map((label, index) =>
                  data[index] > 0
                    ? `
                  <li class="flex justify-between items-center py-1">
                      <span><i class="fas fa-circle mr-2" style="color: ${
                        backgroundColors[index]
                      };"></i>${label}</span>
                      <span class="font-semibold">${formatCurrency(data[index], 'USD')}</span>
                  </li>`
                    : ''
                )
                .join('')}
              <li class="flex justify-between items-center py-1 border-t mt-2 font-bold text-base">
                  <span>TOTAL GASTOS</span>
                  <span>${formatCurrency(totalExpenses, 'USD')}</span>
              </li>
          </ul>`;
  }
}

/**
 * Renderiza el gráfico de ganancia neta por categoría.
 * @param {Array} salesInPeriod Ventas en el período seleccionado.
 */
function renderNetProfitCategoryChart(salesInPeriod) {
  const ctxEl = document.getElementById('net-profit-category-chart');
  if (!ctxEl) return;
  const ctx = ctxEl.getContext('2d');
  const profitsByCat = {};

  salesInPeriod.forEach((sale) => {
    const itemCount = sale.items?.length || 1; // Para prorratear gastos
    (sale.items || []).forEach((item) => {
      const category = item.category || 'Sin Categoría';
      if (!profitsByCat[category]) profitsByCat[category] = 0;
      const itemGrossProfit = (item.salePrice || 0) - (item.phoneCost || 0);
      // MODIFICADO: Restar comisión y costo financiero prorrateados
      const itemCommission = (sale.commissionUSD || 0) / itemCount;
      const itemFinanceFee = (sale.financeFeeUSD || 0) / itemCount;
      const itemNetProfit = itemGrossProfit - itemCommission - itemFinanceFee;
      profitsByCat[category] += itemNetProfit;
    });
  });

  const labels = Object.keys(profitsByCat);
  const netProfitData = labels.map((label) => profitsByCat[label]);

  if (charts.netProfitCategory) charts.netProfitCategory.destroy();

  // No renderizar si no hay datos
  if (labels.length === 0) {
    ctxEl.style.display = 'none'; // Ocultar canvas
    // Opcional: mostrar mensaje
    const container = ctxEl.closest('.card');
    if (container && !container.querySelector('.no-data-message')) {
      const noDataMsg = document.createElement('p');
      noDataMsg.className = 'text-center text-gray-400 py-4 no-data-message';
      noDataMsg.textContent = 'Sin datos de ganancia neta por categoría.';
      container.appendChild(noDataMsg);
    }
    return;
  } else {
    ctxEl.style.display = 'block'; // Asegurar que sea visible
    const container = ctxEl.closest('.card');
    container?.querySelector('.no-data-message')?.remove(); // Quitar mensaje si existía
  }

  charts.netProfitCategory = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Ganancia Neta (USD)', // Etiqueta actualizada
          data: netProfitData,
          backgroundColor: netProfitData.map((p) =>
            p >= 0 ? 'rgba(52, 199, 89, 0.7)' : 'rgba(255, 59, 48, 0.7)'
          ), // Verde o Rojo
          borderColor: netProfitData.map((p) =>
            p >= 0 ? 'rgba(52, 199, 89, 1)' : 'rgba(255, 59, 48, 1)'
          ),
          borderWidth: 1,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      plugins: { legend: { display: false } }, // Ocultar leyenda redundante
      scales: { x: { beginAtZero: true } },
    },
  });
}

/**
 * Renderiza el gráfico de métricas de venta.
 * @param {Array} salesInPeriod Ventas en el período seleccionado.
 */
function renderSalesMetricsChart(salesInPeriod) {
  const ctxEl = document.getElementById('sales-metrics-chart');
  if (!ctxEl) return;
  const ctx = ctxEl.getContext('2d');
  const salesCount = salesInPeriod.length;

  let totalNetProfit = 0;
  let totalGrossProfit = 0; // Añadido para comparación
  const totalSalesValue = salesInPeriod.reduce((sum, s) => sum + (s.total || 0), 0);

  salesInPeriod.forEach((sale) => {
    const itemsCost = (sale.items || []).reduce((itemSum, i) => itemSum + (i.phoneCost || 0), 0);
    const saleGrossProfit = (sale.total || 0) - itemsCost;
    // MODIFICADO: Calcular ganancia neta restando comisiones Y costos financieros
    const saleNetProfit = saleGrossProfit - (sale.commissionUSD || 0) - (sale.financeFeeUSD || 0);
    totalGrossProfit += saleGrossProfit;
    totalNetProfit += saleNetProfit;
  });

  const avgSaleValue = salesCount > 0 ? totalSalesValue / salesCount : 0;
  const avgGrossProfit = salesCount > 0 ? totalGrossProfit / salesCount : 0; // Añadido
  const avgNetProfit = salesCount > 0 ? totalNetProfit / salesCount : 0; // Modificado

  if (charts.salesMetrics) charts.salesMetrics.destroy();

  // No renderizar si no hay datos
  if (salesCount === 0) {
    ctxEl.style.display = 'none'; // Ocultar canvas
    const container = ctxEl.closest('.card');
    if (container && !container.querySelector('.no-data-message')) {
      const noDataMsg = document.createElement('p');
      noDataMsg.className = 'text-center text-gray-400 py-4 no-data-message';
      noDataMsg.textContent = 'Sin datos de métricas de venta.';
      container.appendChild(noDataMsg);
    }
    return;
  } else {
    ctxEl.style.display = 'block';
    const container = ctxEl.closest('.card');
    container?.querySelector('.no-data-message')?.remove();
  }

  charts.salesMetrics = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: [
        'Ventas Totales',
        'G. Bruta Total',
        'G. Neta Total',
        'Venta Prom.',
        'G. Bruta Prom.',
        'G. Neta Prom.',
      ], // Añadido G. Bruta
      datasets: [
        {
          label: 'Métricas (USD)',
          data: [
            totalSalesValue,
            totalGrossProfit,
            totalNetProfit,
            avgSaleValue,
            avgGrossProfit,
            avgNetProfit,
          ], // Añadido G. Bruta
          backgroundColor: [
            // Esquema de colores ajustado
            'rgba(0, 122, 255, 0.7)', // Ventas
            'rgba(88, 86, 214, 0.7)', // G. Bruta
            'rgba(52, 199, 89, 0.7)', // G. Neta
            'rgba(0, 122, 255, 0.5)', // Venta Prom
            'rgba(88, 86, 214, 0.5)', // G. Bruta Prom
            'rgba(52, 199, 89, 0.5)', // G. Neta Prom
          ],
        },
      ],
    },
    options: {
      responsive: true,
      plugins: { legend: { display: false } },
      scales: { x: { ticks: { font: { size: 10 } } }, y: { beginAtZero: true } },
    },
  });
}
