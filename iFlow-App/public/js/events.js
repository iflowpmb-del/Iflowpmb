import { readWallets, money, localDay, saleAmounts, fixedBalance } from './business.js';
import { escapeHTML } from './ui/utils.js';
import { recordOperation, can } from './api.js';
import { switchTab, switchSubTab, switchDebtView } from './ui.js';
import { showModal, openConfirmModal, openPaymentModal } from './ui/modales.js';
import { formatCurrency } from './ui/utils.js';
import { openAdjustCapitalModal } from './ui/capital.ui.js';
import {
  updateSaleBalance,
  toggleTradeInDetails,
  renderTradeInAttributes,
  showSaleDetailModal,
  openReservationModal,
  openAddSalespersonModal,
  openEditSalespersonModal,
} from './ui/ventas.ui.js';
import {
  renderAddStockForm, updatePurchaseSummary, generateAttributeInputHTML,
  openEditStockModal,
  showItemDetailsModal,
  openEditAttributeModal,
  openEditProductOptionsModal,
} from './ui/inventario.ui.js';
import {
  openAddClientModal,
  openEditClientModal,
  showClientHistoryModal,
} from './ui/clientes.ui.js';
import {
  openEditDebtModal,
  openEditFixedExpenseModal,
  openNoteModal,
} from './ui/operaciones.ui.js';
import { renderIntelligentAnalysisSection } from './ui/reportes.ui.js';
import { openAddProviderModal, openEditProviderModal } from './ui/proveedores.ui.js';
import { appState, setState, WALLET_CONFIG, DEFAULT_CATEGORIES } from './state.js';
import { addData, deleteFromDb, updateData, setData } from './api.js';
import { startCheckout } from './subscription.js';
import {
  handleLogin,
  handleRegistration,
  handleGoogleAuth,
  handlePasswordReset,
  openChangePasswordModal,
} from './auth.js';
import { serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
import {
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import { auth } from './firebase-config.js';
import { showCanjeFormModal, renderPlanCanjeSection } from './ui/plancanje.ui.js';
// Variable para el temporizador del ajuste del dólar (debounce)
let dolarOffsetTimer;

async function submitMovement(type, data, message) {
  if (appState.isGlobalLoading) return;
  setGlobalLoading(true);
  try {
    await recordOperation(type, data, type + ':' + data.targetId);
    showModal(message);
  } catch (error) {
    showModal(escapeHTML(error.message), 'Operación pendiente');
  } finally {
    setGlobalLoading(false);
  }
}

/**
 * Gestiona el estado de carga global de la aplicación.
 * @param {boolean} isLoading - True para mostrar el overlay, false para ocultarlo.
 * @param {HTMLElement|null} button - El botón que inició la acción (opcional).
 * @param {string} loadingText - El texto a mostrar en el botón mientras carga (opcional).
 */
export function setGlobalLoading(isLoading, button = null, loadingText = 'Guardando...') {
  setState({ isGlobalLoading: isLoading });

  if (button) {
    if (isLoading) {
      button.dataset.originalText = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<i class="fas fa-spinner spinner mr-2"></i> ${loadingText}`;
    } else {
      if (button.dataset.originalText) {
        button.innerHTML = button.dataset.originalText;
      }
      button.disabled = false;
    }
  }
}

function handleManualDelete(collectionName, docId, entityName) {
  const message = '¿Eliminar ' + entityName + ' de la lista? Se conservarán los pagos ya registrados.';
  openConfirmModal(message, async () => {
    setGlobalLoading(true);
    try {
      await deleteFromDb(collectionName, docId);
      showModal(`${entityName} eliminado con éxito.`);
    } catch (error) {
      showModal(`Error al eliminar: ${error.message}`, 'Error');
    } finally {
      setGlobalLoading(false);
    }
  });
}

async function handleProcessPayment(form) {
  const button = form.querySelector('button[type="submit"]');
  setGlobalLoading(true, button, 'Procesando...');
  try {
    const { paymentType, targetId, expenseData } = form.dataset;
    const payment = readWallets(form, '.payment-input-modal');
    const payload = { targetId, payment };
    if (expenseData) payload.expense = JSON.parse(expenseData);
    await recordOperation(paymentType, payload, paymentType + ':' + targetId);
    if (paymentType === 'payDailyExpense') {
      document.getElementById('daily-expense-form-register')?.reset();
      const date = document.getElementById('daily-expense-date-reg');
      if (date) date.value = localDay();
    }
    showModal('Pago registrado con éxito.');
  } catch (error) {
    console.error('Error al procesar el pago:', error);
    showModal(`No se pudo procesar el pago: ${error.message}`, 'Error');
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handlePayFixedExpense(expenseId) {
  const { fixedExpenses, dailyExpenses, exchangeRate, user } = appState;
  const expense = fixedExpenses.find((exp) => exp.id === expenseId);
  if (!expense) {
    return showModal('No se pudo encontrar el gasto fijo seleccionado.', 'Error');
  }

  const period = localDay().slice(0, 7);
  const remainingAmount = fixedBalance(expense, dailyExpenses, exchangeRate, period);
  const pesos = expense.currency === 'ARS'
    ? fixedBalance(expense, dailyExpenses, 1, period) : null;

  if (remainingAmount < 0.01) {
    return showModal('Este gasto ya ha sido cubierto para el mes actual.', 'Información');
  }

  openPaymentModal({
    paymentType: 'payFixedExpense',
    targetId: expense.id,
    totalAmount: remainingAmount, originalARS: pesos,
    entityName: `Gasto Fijo: ${expense.description}`,
    allowPartial: true, // Permitir pagos parciales
  });
}

function handleSettleProviderDebt(debtId) {
  const debt = appState.debts.find((d) => d.id === debtId);
  if (debt) {
    openPaymentModal({
      paymentType: 'settleProviderDebt',
      targetId: debt.id,
      totalAmount: debt.amount,
      entityName: `Deuda a ${debt.debtorName}`,
      allowPartial: true,
      paymentHistoryCollection: `users/${appState.adminId}/debts/${debtId}/payments`,
    });
  } else {
    showModal('No se pudo encontrar la deuda seleccionada.', 'Error');
  }
}

function handleSettleClientDebt(saleId, balance) {
  const sale = appState.sales.find((s) => s.id === saleId);
  if (sale) {
    openPaymentModal({
      paymentType: 'settleClientDebt',
      targetId: sale.id,
      totalAmount: balance,
      entityName: `Deuda de ${sale.customerName}`,
      allowPartial: true,
      paymentHistoryCollection: `users/${appState.adminId}/sales/${saleId}/payments`,
    });
  } else {
    showModal('No se pudo encontrar la venta asociada a la deuda.', 'Error');
  }
}

function handleAddDailyExpense(form) {
  const amount = parseFloat(form.querySelector('#daily-expense-amount-reg').value) || 0;
  const currency = form.querySelector('#daily-expense-currency-reg').value;
  const amountInUSD = currency === 'ARS' ? amount / appState.exchangeRate : amount;
  const expenseData = {
    description: form.querySelector('#daily-expense-description-reg').value.trim(),
    amountUSD: amountInUSD,
    date: form.querySelector('#daily-expense-date-reg').value,
    originalAmount: amount,
    originalCurrency: currency,
  };
  if (!expenseData.date) {
    return showModal('Por favor, selecciona una fecha para el gasto.');
  }

  openPaymentModal({
    paymentType: 'payDailyExpense',
    targetId: null,
    totalAmount: expenseData.amountUSD, originalARS: currency === 'ARS' ? amount : null,
    entityName: `Gasto: ${expenseData.description}`,
    allowPartial: false,
    expenseData: expenseData,
  });
  form.reset();
}

async function handleAdjustCapital(form, reason) {
  const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
  setGlobalLoading(true, button);
  try {
    const balances = {};
    const previous = {};
    for (const input of form.querySelectorAll('input[type="number"]')) {
      const key = input.id.replace('adjust-', '');
      if (Number(input.value) === Number(input.defaultValue)) continue;
      balances[key] = Number(input.value);
      previous[key] = Number(input.defaultValue);
    }
    await recordOperation('adjust', { balances, previous, reason });
    document.getElementById('modal-container').innerHTML = '';
    showModal('Saldos de capital actualizados con éxito.');
  } catch (error) {
    console.error('Error al ajustar el capital:', error);
    showModal(`Ocurrió un error al guardar los saldos: ${error.message}`);
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleAnnulSale(saleId) {
  const sale = appState.sales.find((s) => s.id === saleId);
  if (!sale) {
    return showModal('No se pudo encontrar la venta para anular.', 'Error');
  }

  const message = '¿Anular la venta de ' + escapeHTML(sale.customerName) +
    '? Se restaurará el stock y se revertirán las cajas, las señas, los cobros posteriores, el canje y la deuda. Confirmá solo si también se devolvieron esos importes y equipos.';
  openConfirmModal(message, () => submitMovement('voidSale', { targetId: saleId }, 'Venta anulada y saldos actualizados.'));
}

async function handleFinalizeSaleFromReservation(reservationId) {
  const { reservations, clients } = appState;
  const reservation = reservations.find((r) => r.id === reservationId);

  if (!reservation) {
    showModal('No se pudo encontrar la reserva.', 'Error');
    return;
  }

  const saleClient = clients.find(c => c.id === reservation.clientId);
  if (!saleClient && reservation.clientId) return showModal('El cliente de la reserva no está disponible.');
  const saleItem = reservation.isCustomItem ? reservation.item :
    appState.stock.find(item => item.id === (reservation.itemId || reservation.item?.id));
  if (!saleItem) return showModal('No se encontró el equipo reservado.');
  const form = document.getElementById('sale-form');
  form.reset();
  toggleTradeInDetails();
  document.getElementById('notes').value = reservation.notes || '';
  document.getElementById('finance-fee-percent').value = saleItem.financeFeePercent || 0;
  document.getElementById('sale-date').value = localDay();

  setState({
    sale: {
      clientSearchTerm: '',
      stockSearchTerm: '',
      selectedClient: saleClient || null,
      items: [
        {
          ...saleItem,
          salePrice: saleItem.suggestedSalePrice || 0,
          // Propiedad para diferenciar stock real de preventa
          isCustomItem: reservation.isCustomItem || false,
        },
      ],
      discount: 0,
      saleCosts: 0,
      financeFeePercent: 0, // Reset
      salespersonId: null,
      commissionUSD: 0,
      depositUSD: reservation.depositAmountUSD || 0,
      reservationId: reservationId,
    },
  });

  document.getElementById('modal-container').innerHTML = '';

  switchTab('ventas');
  switchSubTab('ventas', 'nueva');
}

function getStockItemDataFromForm(formElement, formSuffix) {
  const attributes = {};
  const modelParts = [];

  formElement.querySelectorAll(`[id^="attr_"][id$="_${formSuffix}"]`).forEach((input) => {
    const attrName = input.dataset.attrName;
    if (attrName) {
      let value = input.type === 'checkbox' ? input.checked : input.value.trim();
      if (value !== '' && value !== null && value !== false) {
        attributes[attrName] = value;
        if (
          ['Producto', 'Configuración', 'Especificación', 'Almacenamiento', 'RAM', 'Tipo'].includes(
            attrName
          )
        ) {
          modelParts.push(value);
        }
      }
    }
  });

  const modelName = modelParts.length > 0 ? modelParts.join(' ') : 'Producto Personalizado';

  const stockItemData = {
    category: formElement.querySelector(
      `#stock-category-${formSuffix}, #edit-stock-category, #trade-in-category`
    ).value,
    model: modelName,
    serialNumber: (
      formElement.querySelector(`#stock-serial-${formSuffix}, #edit-stock-serial, #trade-in-serial`)
        ?.value || ''
    )
      .trim()
      .toUpperCase(),
    phoneCost:
      parseFloat(
        formElement.querySelector(`#stock-cost-${formSuffix}, #edit-stock-cost, #trade-in-value`)
          ?.value
      ) || 0,
    suggestedSalePrice:
      parseFloat(
        formElement.querySelector(
          `#stock-price-${formSuffix}, #edit-stock-price, #trade-in-sug-price`
        )?.value
      ) || 0,
    financeFeePercent: Number(formElement.querySelector('#stock-finance-fee-reg, #edit-stock-finance-fee')?.value || 0),
    quantity:
      parseInt(
        formElement.querySelector(`#stock-quantity-${formSuffix}, #edit-stock-quantity`)?.value,
        10
      ) || 1,
    details:
      formElement
        .querySelector(`#stock-details-${formSuffix}, #edit-stock-details, #trade-in-details-input`)
        ?.value.trim() || '',
    attributes: attributes,
    providerId:
      formElement.querySelector(`#stock-provider-${formSuffix}, #edit-stock-provider`)?.value ||
      'no-asignar',
  };

  if (stockItemData.providerId !== 'no-asignar' && stockItemData.providerId !== 'parte-de-pago') {
    const provider = appState.userProviders.find((p) => p.id === stockItemData.providerId);
    stockItemData.providerName = provider ? provider.name : '';
  } else {
    stockItemData.providerName =
      stockItemData.providerId === 'parte-de-pago' ? 'Parte de pago/Otro' : '';
  }

  return stockItemData;
}

async function saveStockItem(form, docId = null) {
  const isEditing = !!docId;
  const button = form.querySelector('button[type="submit"]');
  setGlobalLoading(true, button, isEditing ? 'Actualizando...' : 'Añadiendo...');

  try {
    const formSuffix = isEditing ? 'edit' : 'reg';
    const stockItemData = getStockItemDataFromForm(form, formSuffix);

    if (isEditing) {
      if (!docId) throw new Error('No se proporcionó un ID de documento para la actualización.');
      await recordOperation('editStock', { targetId: docId, item: stockItemData,
        revision: Number(form.dataset.revision || 0) }, 'editStock:' + docId);
      document.getElementById('modal-container').innerHTML = '';
      showModal('Producto actualizado con éxito.');
    } else {
      const mode = form.querySelector('#stock-entry-mode').value;
      const payment = ['paid', 'mixed'].includes(mode) ? readWallets(form, '.purchase-payment') : {};
      const provider = form.querySelector('#purchase-provider').value.trim();
      await recordOperation('receiveStock', { item: stockItemData, mode, payment, provider });
      form.replaceChildren();
      setState({ addStockForm: { productSearchTerm: '', autofillData: null } });
      renderAddStockForm(appState);
      showModal('Ingreso registrado. Revisá los equipos en Stock.');
    }
  } catch (error) {
    console.error('Error al guardar en stock:', error);
    showModal(`Error al guardar el producto: ${error.message}`);
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleAddClient(form) {
  const button = form.querySelector('button[type="submit"]');
  setGlobalLoading(true, button, 'Añadiendo...');
  try {
    const newClient = {
      name: form.querySelector('#client-name-reg').value.trim(),
      phone: form.querySelector('#client-phone-reg').value.trim(),
      details: form.querySelector('#client-details-reg').value.trim(),
      createdAt: serverTimestamp(),
    };
    await addData('clients', newClient);
    showModal('Cliente añadido con éxito.');
    form.reset();
    document.getElementById('add-client-form-container').classList.add('hidden');
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleAddFixedExpense(form) {
  const button = form.querySelector('button[type="submit"]');
  setGlobalLoading(true, button, 'Añadiendo...');
  try {
    const amount = parseFloat(form.querySelector('#fixed-expense-amount-reg').value) || 0;
    const currency = form.querySelector('#fixed-expense-currency-reg').value;

    const newExpense = {
      description: form.querySelector('#fixed-expense-description-reg').value.trim(),
      amount: amount,
      currency: currency,
      paymentDay: parseInt(form.querySelector('#fixed-expense-day-reg').value, 10),
      createdAt: serverTimestamp(),
    };
    await addData('fixed_expenses', newExpense);
    showModal('Gasto fijo añadido con éxito.');
    form.reset();
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleAddDebt(form) {
  const button = form.querySelector('button[type="submit"]');
  setGlobalLoading(true, button, 'Añadiendo...');
  try {
    const amount = parseFloat(form.querySelector('#debt-amount').value) || 0;
    const currency = form.querySelector('#debt-currency').value;
    const amountInUSD = currency === 'ARS' ? amount / appState.exchangeRate : amount;
    const newDebt = {
      debtorName: form.querySelector('#debtor-name').value.trim(),
      description: form.querySelector('#debt-desc').value.trim(),
      amount: money(amountInUSD),
    };
    await recordOperation('createDebt', newDebt);
    showModal('Deuda a proveedor añadida con éxito.');
    form.reset();
    document.getElementById('add-debt-form-container').classList.add('hidden');
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleModalClient(form) {
  const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
  setGlobalLoading(true, button);
  try {
    const newClient = {
      name: form.querySelector('#client-name-modal').value.trim(),
      phone: form.querySelector('#client-phone-modal').value.trim(),
      details: form.querySelector('#client-details-modal').value.trim(),
      createdAt: serverTimestamp(),
    };
    const docRef = await addData('clients', newClient);
    const selectedClient = { id: docRef.id, ...newClient };
    if (form.dataset.origin === 'reservation') {
      setState({ reservationForm: { ...appState.reservationForm, selectedClient } });
      openReservationModal(appState);
    } else {
      setState({ sale: { selectedClient, clientSearchTerm: '' } });
      showModal('Cliente creado y seleccionado para la venta.');
    }
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleSaveBusinessName() {
  const display = document.getElementById('business-name-display');
  const input = document.getElementById('business-name-input');

  if (display && input) {
    const newName = input.value.trim();
    if (newName) {
      await setData('profile', 'main', { businessName: newName }, true);
      display.textContent = newName;
    }
    input.classList.add('hidden');
    display.classList.remove('hidden');
  }
}

async function handleSaveExchangeRate() {
  const input = document.getElementById('exchange-rate-input');
  if (input) {
    const newRate = parseFloat(input.value);
    if (newRate && newRate > 0) {
      await setData('profile', 'main', { exchangeRate: newRate }, true);
      setState({ exchangeRate: newRate });
    }
  }
}

async function handleChangePassword(form) {
  const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
  setGlobalLoading(true, button);
  try {
    const currentPassword = form.querySelector('#current-password').value;
    const newPassword = form.querySelector('#new-password').value;
    const confirmPassword = form.querySelector('#confirm-password').value;
    if (newPassword.length < 6) {
      showModal('La nueva contraseña debe tener al menos 6 caracteres.', 'Error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showModal('Las nuevas contraseñas no coinciden.', 'Error');
      return;
    }

    const user = auth.currentUser;
    if (!user) {
      showModal('No se ha podido identificar al usuario.', 'Error');
      return;
    }

    const credential = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, newPassword);
    document.getElementById('modal-container').innerHTML = '';
    showModal('Tu contraseña ha sido actualizada con éxito.', 'Éxito');
  } catch (error) {
    let friendlyMessage = 'Ocurrió un error. Inténtalo de nuevo.';
    if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential') {
      friendlyMessage = 'La contraseña actual es incorrecta.';
    }
    showModal(friendlyMessage, 'Error de Autenticación');
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleSaveSale() {
  const form = document.getElementById('sale-form');
  const button = form.querySelector('button[type="submit"]');
  const { sale } = appState;
  if (!sale.selectedClient || !sale.items.length) return showModal('Seleccioná un cliente y al menos un producto.');
  const values = saleAmounts(appState);
  const debtUSD = Math.max(values.balance, 0);
  if (debtUSD && !window.confirm('Quedarán ' + formatCurrency(debtUSD, 'USD') +
    ' por cobrar a ' + sale.selectedClient.name + '. ¿Confirmás la venta a crédito?')) return;
  const tradeIn = document.getElementById('has-trade-in').checked
    ? getStockItemDataFromForm(document.getElementById('trade-in-details'), 'tradein') : null;
  const payload = {
    clientId: sale.selectedClient.id,
    items: sale.items.map(item => item.isCustomItem
      ? { isCustomItem: true, phoneCost: values.customCost, salePrice: item.salePrice }
      : { id: item.id, revision: item.revision || 0, salePrice: item.salePrice }),
    discount: values.discount,
    reservationId: sale.reservationId || null, tradeIn,
    saleDate: document.getElementById('sale-date').value,
    warrantyDays: Number(document.getElementById('warranty-days').value),
    notes: document.getElementById('notes').value.trim(),
    salespersonId: document.getElementById('salesperson-selector').value || null,
    commissionUSD: values.commission, financeFeePercent: values.percent,
    costWallet: document.getElementById('sale-cost-wallet').value,
    payment: values.payment, debtUSD, changeUSD: Math.max(0, -values.balance),
    changeWallet: document.getElementById('change-source-selector')?.value || null,
  };
  setGlobalLoading(true, button, 'Finalizando...');
  try {
    await recordOperation('sale', payload);
    clearSale();
    showModal('Venta registrada. Se actualizaron stock, caja y deuda.');
  } catch (error) {
    showModal(escapeHTML(error.message), 'No se pudo confirmar la venta');
  } finally {
    setGlobalLoading(false, button);
  }
}

function clearSale() {
  document.getElementById('sale-form').reset();
  document.getElementById('sale-date').value = localDay();
  setState({ sale: { clientSearchTerm: '', stockSearchTerm: '', selectedClient: null,
    items: [], discount: 0, depositUSD: 0, salespersonId: null, reservationId: null } });
  toggleTradeInDetails();
}

async function handleEditClient(form) {
  const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
  setGlobalLoading(true, button);
  try {
    const clientId = form.dataset.id;
    const updatedData = {
      name: form.querySelector('#edit-client-name').value.trim(),
      phone: form.querySelector('#edit-client-phone').value.trim(),
      details: form.querySelector('#edit-client-details').value.trim(),
    };
    await updateData('clients', clientId, updatedData);
    document.getElementById('modal-container').innerHTML = '';
    showModal('Cliente actualizado con éxito.');
  } catch (error) {
    showModal(`Error al actualizar el cliente: ${error.message}`);
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleEditDebt(form) {
  const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
  setGlobalLoading(true, button);
  try {
    const debtId = form.dataset.id;
    const amount = parseFloat(form.querySelector('#edit-debt-amount').value) || 0;
    const currency = form.querySelector('#edit-debt-currency').value;
    const amountInUSD = currency === 'ARS' ? amount / appState.exchangeRate : amount;
    const updatedData = {
      debtorName: form.querySelector('#edit-debtor-name').value.trim(),
      description: form.querySelector('#edit-debt-desc').value.trim(),
      amount: money(amountInUSD),
    };
    await recordOperation('editDebt', { ...updatedData, targetId: debtId,
      revision: Number(form.dataset.revision || 0) }, 'editDebt:' + debtId);
    document.getElementById('modal-container').innerHTML = '';
    showModal('Deuda actualizada con éxito.');
  } catch (error) {
    showModal(`Error al actualizar la deuda: ${error.message}`);
  } finally {
    setGlobalLoading(false, button);
  }
}

async function handleEditFixedExpense(form) {
  const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
  setGlobalLoading(true, button);
  try {
    const expenseId = form.dataset.id;
    const amount = parseFloat(form.querySelector('#edit-fixed-expense-amount').value) || 0;
    const currency = form.querySelector('#edit-fixed-expense-currency').value;

    const updatedData = {
      description: form.querySelector('#edit-fixed-expense-description').value.trim(),
      amount: amount,
      currency: currency,
      paymentDay: parseInt(form.querySelector('#edit-fixed-expense-day').value, 10),
    };
    await updateData('fixed_expenses', expenseId, updatedData);
    document.getElementById('modal-container').innerHTML = '';
    showModal('Gasto fijo actualizado con éxito.');
  } catch (error) {
    showModal(`Error al actualizar el gasto: ${error.message}`);
  } finally {
    setGlobalLoading(false, button);
  }
}

export function setupEventListeners() {
  document.body.addEventListener('submit', async (e) => {
    const form = e.target;
    if (appState.isGlobalLoading) {
      e.preventDefault();
      return;
    }

    if (form.id === 'plan-canje-form') {
      e.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      setGlobalLoading(true, button, 'Guardando...');

      try {
        const itemId = form.dataset.id;
        const newModel = form.querySelector('#canje-modelo-input').value.trim();

        if (!newModel) {
          throw new Error('El modelo es obligatorio.');
        }

        const itemData = { modelo: newModel };

        if (itemId) {
          // Editar existente
          await updateData('planCanje', itemId, itemData);
          showModal('Modelo de canje actualizado con éxito.', 'Éxito');
        } else {
          // Añadir nuevo
          itemData['89_or_less'] = Number(form.querySelector('#canje-89-input').value);
          itemData['90_or_more'] = Number(form.querySelector('#canje-90-input').value);
          itemData.createdAt = serverTimestamp();
          await addData('planCanje', itemData);
          showModal('Modelo de canje agregado con éxito.', 'Éxito');
        }
      } catch (error) {
        console.error('Error al guardar ítem de canje:', error);
        showModal(`Error al guardar el modelo: ${error.message}`, 'Error');
      } finally {
        setGlobalLoading(false, button);
      }
      return;
    }

    if (
      form.closest('.modal-content') ||
      [
        'login-form',
        'register-form',
        'sale-form',
        'stock-form-register',
        'client-form-register',
        'fixed-expense-form-register',
        'daily-expense-form-register',
        'debt-form',
        'add-attribute-form',
        'payment-form-modal',
        'edit-attribute-form',
        'reservation-form',
        'edit-product-options-form',
        'add-dependent-attribute-form',
      ].includes(form.id)
    ) {
      e.preventDefault();
    } else {
      return;
    }

    try {
      switch (form.id) {
        case 'login-form':
        case 'register-form': {
          const email = form.querySelector('input[type="email"]').value;
          const password = form.querySelector('input[type="password"]').value;
          const button = form.querySelector('button[type="submit"]');
          setGlobalLoading(true, button, 'Ingresando...');
          try {
            if (form.id === 'login-form') await handleLogin(email, password);
            else await handleRegistration(email, password);
          } catch (err) {
            // El error ya se muestra en un modal, no es necesario hacer nada aquí.
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'payment-form-modal':
          await handleProcessPayment(form);
          break;
        case 'sale-form':
          await handleSaveSale();
          break;
        case 'password-change-form':
          await handleChangePassword(form);
          break;
        case 'stock-form-register':
          await saveStockItem(form);
          break;
        case 'client-form-register':
          await handleAddClient(form);
          break;
        case 'fixed-expense-form-register':
          await handleAddFixedExpense(form);
          break;
        case 'daily-expense-form-register':
          handleAddDailyExpense(form);
          break;
        case 'debt-form':
          await handleAddDebt(form);
          break;
        case 'client-form-modal':
          await handleModalClient(form);
          break;
        case 'adjust-capital-form': {
          const reasonInput = form.querySelector('#adjust-capital-reason');
          const reason = reasonInput.value.trim();
          if (!reason) {
            showModal('Debes especificar un motivo para el ajuste de capital.', 'Error');
            reasonInput.focus();
            return;
          }
          await handleAdjustCapital(form, reason);
          break;
        }
        case 'note-form': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const noteData = {
              title: form.querySelector('#note-title').value.trim(),
              content: form.querySelector('#note-content').value.trim(),
              updatedAt: serverTimestamp(),
            };
            const noteId = form.dataset.id;
            if (noteId) {
              await updateData('notes', noteId, noteData);
            } else {
              noteData.createdAt = serverTimestamp();
              await addData('notes', noteData);
            }
            document.getElementById('modal-container').innerHTML = '';
            showModal('Nota guardada con éxito.');
          } catch (err) {
            showModal(`Error al guardar la nota: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'edit-stock-form':
          await saveStockItem(form, form.dataset.id);
          break;
        case 'edit-client-form':
          await handleEditClient(form);
          break;
        case 'edit-debt-form':
          await handleEditDebt(form);
          break;
        case 'edit-fixed-expense-form':
          await handleEditFixedExpense(form);
          break;
        case 'add-attribute-form': {
          const { selectedCategoryId } = appState.categoryManager;
          const category = appState.categories.find((c) => c.id === selectedCategoryId);
          if (!category) return;

          const name = form.querySelector('#new-attribute-name').value.trim();
          const type = form.querySelector('#new-attribute-type').value;
          const options = form
            .querySelector('#new-attribute-options')
            .value.split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const newAttribute = { id: `attr-${Date.now()}`, name, type };
          if (type === 'select' && options.length > 0) {
            newAttribute.options = options;
          }

          const updatedAttributes = [...(category.attributes || []), newAttribute];
          await updateData('categories', category.id, { attributes: updatedAttributes });
          form.reset();
          break;
        }
        case 'edit-attribute-form': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const { categoryId, attrId } = form.dataset;
            const category = appState.categories.find((c) => c.id === categoryId);
            if (!category) throw new Error('Categoría no encontrada');
            const updatedAttributes = category.attributes.map((attr) => {
              if (attr.id === attrId) {
                const newName = form.querySelector('#edit-attribute-name').value.trim();
                const newType = form.querySelector('#edit-attribute-type').value;
                const newOptions = form
                  .querySelector('#edit-attribute-options')
                  .value.split(',')
                  .map((s) => s.trim())
                  .filter(Boolean);

                const updatedAttr = { ...attr, name: newName, type: newType };
                if (newType === 'select') {
                  updatedAttr.options = newOptions;
                } else {
                  delete updatedAttr.options;
                }
                return updatedAttr;
              }
              return attr;
            });
            await updateData('categories', categoryId, { attributes: updatedAttributes });
            document.getElementById('modal-container').innerHTML = '';
            showModal('Atributo actualizado con éxito.');
          } catch (err) {
            showModal(`Error al actualizar el atributo: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'salesperson-form-modal': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const salespersonData = {
              name: form.querySelector('#salesperson-name-modal').value.trim(),
              contact: form.querySelector('#salesperson-contact-modal').value.trim(),
              createdAt: serverTimestamp(),
            };
            await addData('salespeople', salespersonData);
            document.getElementById('modal-container').innerHTML = '';
            showModal('Vendedor añadido con éxito.');
          } catch (err) {
            showModal(`Error al guardar el vendedor: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'edit-salesperson-form-modal': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const salespersonId = form.dataset.id;
            const updatedData = {
              name: form.querySelector('#edit-salesperson-name-modal').value.trim(),
              contact: form.querySelector('#edit-salesperson-contact-modal').value.trim(),
            };
            await updateData('salespeople', salespersonId, updatedData);
            document.getElementById('modal-container').innerHTML = '';
            showModal('Vendedor actualizado con éxito.');
          } catch (err) {
            showModal(`Error al actualizar el vendedor: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'provider-form-modal': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const providerData = {
              name: form.querySelector('#provider-name-modal').value.trim(),
              contact: form.querySelector('#provider-contact-modal').value.trim(),
              notes: form.querySelector('#provider-notes-modal').value.trim(),
              createdAt: serverTimestamp(),
            };
            await addData('userProviders', providerData);
            document.getElementById('modal-container').innerHTML = '';
            showModal('Proveedor añadido con éxito.');
          } catch (err) {
            showModal(`Error al guardar el proveedor: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'edit-provider-form-modal': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const providerId = form.dataset.id;
            const updatedData = {
              name: form.querySelector('#edit-provider-name-modal').value.trim(),
              contact: form.querySelector('#edit-provider-contact-modal').value.trim(),
              notes: form.querySelector('#edit-provider-notes-modal').value.trim(),
            };
            await updateData('userProviders', providerId, updatedData);
            document.getElementById('modal-container').innerHTML = '';
            showModal('Proveedor actualizado con éxito.');
          } catch (err) {
            showModal(`Error al actualizar el proveedor: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        // Dentro del listener 'submit' en js/events.js

        // Dentro del listener 'submit' en js/events.js

        case 'reservation-form': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button, 'Guardando...'); // Muestra estado de carga

          try {
            const { selectedClient, selectedItem, isCustomItem } = appState.reservationForm;
            const customerName = selectedClient?.name || form.querySelector('#reservation-custom-client-name').value.trim();
            if (!customerName) throw new Error('Seleccioná un cliente o escribí su nombre.');
            if (!isCustomItem && !selectedItem) throw new Error('Seleccioná el equipo a reservar.');
            const item = isCustomItem ? {
              model: form.querySelector('#custom-item-model').value.trim(),
              category: form.querySelector('#custom-item-category').value,
              suggestedSalePrice: Number(form.querySelector('#custom-item-price').value),
              phoneCost: 0, details: form.querySelector('#custom-item-notes')?.value || '',
            } : null;
            await recordOperation('reserve', {
              clientId: selectedClient?.id || null, customerName,
              itemId: isCustomItem ? null : selectedItem.id, item,
              revision: isCustomItem ? 0 : selectedItem.revision || 0,
              payment: readWallets(form, '.payment-input-reservation'),
              notes: form.querySelector('#reservation-notes').value.trim(),
            });
            document.getElementById('modal-container').innerHTML = '';
            showModal('Reserva creada con éxito.');

            setState({
              reservationForm: {
                // Resetear el estado
                selectedClient: null,
                clientSearchTerm: '',
                stockSearchTerm: '',
                selectedItem: null,
                isCustomItem: false,
                itemDetails: { model: '', category: '', suggestedSalePrice: 0, notes: '' },
              },
            });
          } catch (error) {
            showModal(`Error al guardar la reserva: ${error.message}`, 'Error');
            console.error('Error detallado al guardar reserva:', error);
          } finally {
            setGlobalLoading(false, button);
          }
          break; // Fin del case
        }

        case 'edit-product-options-form': {
          const button = document.querySelector(`button[type="submit"][form="${form.id}"]`);
          setGlobalLoading(true, button);
          try {
            const { categoryId, productAttributeId, productName } = form.dataset;
            const category = appState.categories.find((c) => c.id === categoryId);
            if (!category) throw new Error('Categoría no encontrada.');

            const updatedAttributes = JSON.parse(JSON.stringify(category.attributes));

            form.querySelectorAll('.dependent-attribute-editor').forEach((editor) => {
              const dependentAttrId = editor.dataset.attrId;
              const newOptions = Array.from(editor.querySelectorAll('.attribute-option-item'))
                .map((item) => item.dataset.optionValue)
                .filter(Boolean);

              const attributeToUpdate = updatedAttributes.find(
                (attr) => attr.id === dependentAttrId
              );
              if (attributeToUpdate && typeof attributeToUpdate.options === 'object') {
                attributeToUpdate.options[productName] = newOptions;
              }
            });

            await updateData('categories', categoryId, { attributes: updatedAttributes });
            document.getElementById('modal-container').innerHTML = '';
            showModal(`Opciones para "${productName}" actualizadas con éxito.`);
          } catch (err) {
            showModal(`Error al guardar las opciones: ${err.message}`);
          } finally {
            setGlobalLoading(false, button);
          }
          break;
        }
        case 'add-dependent-attribute-form': {
          const { categoryId, productAttributeId, productName } = form.dataset;
          const category = appState.categories.find((c) => c.id === categoryId);
          if (!category) return;

          const name = form.querySelector('#new-dependent-attr-name').value.trim();
          if (!name) {
            showModal('El nombre del atributo no puede estar vacío.', 'Error');
            return;
          }

          const newAttribute = {
            id: `attr-${Date.now()}`,
            name: name,
            type: 'select',
            dependsOn: productAttributeId,
            options: { [productName]: [] },
          };

          const updatedAttributes = [...category.attributes, newAttribute];
          await updateData('categories', category.id, { attributes: updatedAttributes });
          openEditProductOptionsModal(categoryId, productName);
          break;
        }
      }
    } catch (err) {
      showModal(escapeHTML(err.message), 'No se pudo guardar');
    }
  });

  document.body.addEventListener('click', async (e) => {
    const target = e.target;

    if (target.id === 'add-canje-item-btn') {
      showCanjeFormModal(); // Abre modal para agregar
      return;
    }

    const editBtn = target.closest('.edit-canje-btn');
    if (editBtn) {
      const itemData = JSON.parse(editBtn.dataset.item);
      showCanjeFormModal(itemData); // Abre modal para editar
      return;
    }

    const deleteBtn = target.closest('.delete-canje-btn');
    if (deleteBtn) {
      const id = deleteBtn.dataset.id;
      const modelo = deleteBtn.dataset.modelo;
      openConfirmModal(
        `¿Estás seguro de que quieres eliminar el modelo ${modelo} de tu lista de plan canje?`,
        async () => {
          setGlobalLoading(true);
          try {
            await deleteFromDb('planCanje', id);
            showModal('Modelo eliminado correctamente.');
          } catch (error) {
            showModal(`Error al eliminar: ${error.message}`, 'Error');
          } finally {
            setGlobalLoading(false);
          }
        }
      );
      return;
    }

    const loadMoreButton = target.closest('.load-more-btn');
    if (loadMoreButton) {
      const listKey = loadMoreButton.dataset.listKey;
      if (listKey && appState.ui.pages[listKey]) {
        const currentPage = appState.ui.pages[listKey];
        setState({
          ui: {
            pages: {
              ...appState.ui.pages,
              [listKey]: currentPage + 1,
            },
          },
        });
      }
      return;
    }

    if (target.closest('.delete-attribute-option-btn')) {
      const button = target.closest('.delete-attribute-option-btn');
      const { categoryId, productName, attrId, optionValue } = button.dataset;
      const category = appState.categories.find((c) => c.id === categoryId);
      if (!category) return;

      const updatedAttributes = JSON.parse(JSON.stringify(category.attributes));
      const attributeToUpdate = updatedAttributes.find((attr) => attr.id === attrId);

      if (
        attributeToUpdate &&
        typeof attributeToUpdate.options === 'object' &&
        attributeToUpdate.options[productName]
      ) {
        attributeToUpdate.options[productName] = attributeToUpdate.options[productName].filter(
          (opt) => opt !== optionValue
        );
        await updateData('categories', categoryId, { attributes: updatedAttributes });
        openEditProductOptionsModal(categoryId, productName);
      }
      return;
    }

    if (target.closest('.delete-dependent-attribute-btn')) {
      const button = target.closest('.delete-dependent-attribute-btn');
      const { categoryId, productName, attrIdToDelete } = button.dataset;
      const category = appState.categories.find((c) => c.id === categoryId);
      if (!category) return;

      openConfirmModal(
        `¿Seguro que quieres eliminar este atributo y todas sus opciones para este producto?`,
        async () => {
          const updatedAttributes = category.attributes.filter(
            (attr) => attr.id !== attrIdToDelete
          );
          await updateData('categories', categoryId, { attributes: updatedAttributes });
          openEditProductOptionsModal(categoryId, productName);
        }
      );
      return;
    }

    if (target.closest('.add-attribute-option-btn')) {
      const button = target.closest('.add-attribute-option-btn');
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
      return;
    }

    const element = target.closest(
      'button, a, div[data-client], div[data-stock], div[data-category-id], i#edit-business-name-icon, .product-search-result'
    );

    if (element && element.classList.contains('product-search-result')) {
      const category = element.dataset.category;
      const product = element.dataset.product;

      const allCategories = [...(appState.categories || []), ...DEFAULT_CATEGORIES];
      const selectedCategoryObj = allCategories.find((c) => c.name === category);

      const productAttribute = selectedCategoryObj?.attributes.find(
        (attr) => attr.id === 'model' || attr.id === 'product'
      );

      const autofillData = {
        category: category,
      };

      if (productAttribute) {
        autofillData[productAttribute.id] = product;
      }

      setState({
        addStockForm: {
          productSearchTerm: '',
          autofillData: autofillData,
        },
      });

      const searchResults = document.getElementById('product-search-results-reg');
      if (searchResults) searchResults.classList.add('hidden');

      return;
    }

    if (target.closest('.toggle-payment-history')) {
      const historyContainer = target
        .closest('.debt-card-container')
        .querySelector('.payment-history-details');
      const icon = target.closest('.toggle-payment-history').querySelector('i');
      if (historyContainer) {
        historyContainer.classList.toggle('hidden');
        icon.classList.toggle('fa-chevron-down');
        icon.classList.toggle('fa-chevron-up');
      }
      return;
    }

    if (target.closest('[data-action="open-details"]')) {
      const saleId = target.closest('.sale-card')?.dataset.saleId;
      const sale = appState.sales?.find((s) => s.id === saleId);
      if (sale) showSaleDetailModal(sale);
      return;
    }
    if (target.closest('.client-result-item')) {
      setState({
        sale: {
          selectedClient: JSON.parse(target.closest('.client-result-item').dataset.client),
          clientSearchTerm: '',
        },
      });
      return;
    }
    if (target.closest('.stock-result-item')) {
      const currentItems = appState.sale.items || [];
      const newItem = JSON.parse(target.closest('.stock-result-item').dataset.stock);
      if (!currentItems.length) document.getElementById('finance-fee-percent').value = newItem.financeFeePercent || 0;
      setState({
        sale: {
          items: [...currentItems, { ...newItem, salePrice: newItem.suggestedSalePrice || 0 }],
          stockSearchTerm: '',
        },
      });
      return;
    }

    if (target.closest('.reservation-client-result')) {
      const client = JSON.parse(target.closest('.reservation-client-result').dataset.client);
      setState({
        reservationForm: {
          ...appState.reservationForm,
          selectedClient: client,
          clientSearchTerm: '',
        },
      });
      openReservationModal(appState);
      return;
    }
    if (target.closest('.reservation-stock-result')) {
      const item = JSON.parse(target.closest('.reservation-stock-result').dataset.stock);
      setState({
        reservationForm: {
          ...appState.reservationForm,
          selectedItem: item,
          stockSearchTerm: '',
          isCustomItem: false,
        },
      });
      openReservationModal(appState);
      return;
    }
    if (target.id === 'remove-reservation-client-btn') {
      setState({ reservationForm: { ...appState.reservationForm, selectedClient: null } });
      openReservationModal(appState);
      return;
    }
    if (target.id === 'remove-reservation-item-btn') {
      setState({ reservationForm: { ...appState.reservationForm, selectedItem: null } });
      openReservationModal(appState);
      return;
    }
    // Manejo de alternancia de item de Encargo/Custom
    if (target.id === 'toggle-custom-item-btn') {
      const isCurrentlyCustom = appState.reservationForm.isCustomItem;
      setState({
        reservationForm: {
          ...appState.reservationForm,
          isCustomItem: !isCurrentlyCustom,
          selectedItem: null, // Aseguramos que no hay item de stock seleccionado
          stockSearchTerm: '',
        },
      });
      openReservationModal(appState);
      return;
    }

    if (!element) {
      if (!target.closest('#user-menu-button') && !target.closest('#user-menu-dropdown')) {
        document.getElementById('user-menu-dropdown')?.classList.add('hidden');
      }
      if (
        !target.closest('#client-search-input-sale') &&
        !target.closest('#client-search-results')
      ) {
        document.getElementById('client-search-results')?.classList.add('hidden');
      }
      if (
        !target.closest('#stock-search-input-sale') &&
        !target.closest('#stock-search-results-sale')
      ) {
        document.getElementById('stock-search-results-sale')?.classList.add('hidden');
      }
      if (
        !target.closest('#product-search-reg') &&
        !target.closest('#product-search-results-reg')
      ) {
        const searchResults = document.getElementById('product-search-results-reg');
        if (searchResults) searchResults.classList.add('hidden');
      }
      if (
        !target.closest('#reservation-client-search-input') &&
        !target.closest('#reservation-client-search-results')
      ) {
        const results = document.getElementById('reservation-client-search-results');
        if (results) results.classList.add('hidden');
      }
      if (
        !target.closest('#reservation-stock-search-input') &&
        !target.closest('#reservation-stock-search-results')
      ) {
        const results = document.getElementById('reservation-stock-search-results');
        if (results) results.classList.add('hidden');
      }
      return;
    }

    if (element.id === 'user-menu-button') {
      document.getElementById('user-menu-dropdown')?.classList.toggle('hidden');
      return;
    }

    const { dataset } = element;
    const actionMap = {
      'clear-sale': () => clearSale(),
      'show-register': () => {
        document.getElementById('login-form')?.classList.add('hidden');
        document.getElementById('register-form')?.classList.remove('hidden');
        document.getElementById('show-register')?.classList.add('hidden');
        document.getElementById('show-login')?.classList.remove('hidden');
      },
      'show-login': () => {
        document.getElementById('login-form')?.classList.remove('hidden');
        document.getElementById('register-form')?.classList.add('hidden');
        document.getElementById('show-register')?.classList.remove('hidden');
        document.getElementById('show-login')?.classList.add('hidden');
      },
      'forgot-password-btn': () =>
        handlePasswordReset(document.getElementById('login-email')?.value),
      'google-login-btn': () => handleGoogleAuth(),
      'google-register-btn': () => handleGoogleAuth(),
      'logout-from-trial-screen': () => signOut(auth),
      'change-password-btn': () => openChangePasswordModal(),
      'logout-button': () => signOut(auth),
      'manage-subscription-btn': () => {
        showModal(
          `Para gestionar tu suscripción (cambiar método de pago, cancelar, etc.), por favor sigue estos pasos:<br><br>
          1. Ingresa a tu cuenta de <b>Mercado Pago</b>.<br>
          2. Ve a la sección "<b>Suscripciones</b>".<br>
          3. Busca la suscripción de <b>iFlow</b> y selecciona "<b>Cancelar suscripción</b>".`,
          'Gestionar Suscripción'
        );
      },
      'edit-business-name-icon': () => {
        const display = document.getElementById('business-name-display');
        const input = document.getElementById('business-name-input');
        if (display && input) {
          display.classList.add('hidden');
          input.classList.remove('hidden');
          input.value = display.textContent.trim();
          input.focus();
        }
      },
      'start-trial-btn': (button) => startCheckout(button),
      'subscribe-now-btn': (button) => startCheckout(button),
      'logout-from-subscription-modal': () => {
        document.getElementById('modal-container').innerHTML = '';
        signOut(auth);
      },
      'toggle-sale-form-btn': () =>
        document.getElementById('add-sale-form-container')?.classList.toggle('hidden'),
      'toggle-stock-form-btn': () =>
        setState({ addStockForm: { isFormVisible: !appState.addStockForm.isFormVisible } }),
      'toggle-client-form-btn': () =>
        document.getElementById('add-client-form-container')?.classList.toggle('hidden'),
      'toggle-debt-form-btn': () =>
        document.getElementById('add-debt-form-container')?.classList.toggle('hidden'),
      'adjust-capital-btn': () => openAdjustCapitalModal(appState),
      'add-client-from-sale-btn': () => openAddClientModal(),
      'remove-selected-client-btn': () =>
        setState({ sale: { selectedClient: null, clientSearchTerm: '' } }),
      'dashboard-apply-custom-filter-btn': () => {
        const startDate = document.getElementById('dashboard-custom-start-date').value;
        const endDate = document.getElementById('dashboard-custom-end-date').value;
        setState({
          ui: {
            dashboard: { dashboardCustomStartDate: startDate, dashboardCustomEndDate: endDate },
          },
        });
      },
      'capital-apply-custom-filter-btn': () => {
        const startDate = document.getElementById('capital-custom-start-date').value;
        const endDate = document.getElementById('capital-custom-end-date').value;
        setState({
          ui: {
            capital: { capitalCustomStartDate: startDate, capitalCustomEndDate: endDate },
          },
        });
      },
      'analysis-apply-custom-filter-btn': () => {
        const startDate = document.getElementById('analysis-custom-start-date').value;
        const endDate = document.getElementById('analysis-custom-end-date').value;
        setState({
          ui: { analysis: { analysisCustomStartDate: startDate, analysisCustomEndDate: endDate } },
        });
      },
      'add-note-btn': () => openNoteModal(),
      'add-new-category-btn': async () => {
        const name = prompt('Nombre de la nueva categoría:');
        if (name && name.trim()) {
          const newId = name.trim().toLowerCase().replace(/\s+/g, '-');
          const mainProductAttrName = prompt(
            '¿Cómo se llama el atributo principal de esta categoría? (Ej: Producto, Modelo, Título)'
          );
          if (!mainProductAttrName || !mainProductAttrName.trim()) {
            showModal('Se requiere un nombre para el atributo principal.', 'Error');
            return;
          }
          const newCategoryData = {
            name: name.trim(),
            attributes: [
              {
                id: `attr-product-${Date.now()}`,
                name: mainProductAttrName.trim(),
                type: 'select',
                options: [],
                required: true,
              },
            ],
          };
          await setData('categories', newId, newCategoryData);
        }
      },
      'edit-category-name-btn': () =>
        setState({ categoryManager: { isEditingCategoryName: true } }),
      'save-category-name-btn': async () => {
        const { selectedCategoryId } = appState.categoryManager;
        const newName = document.getElementById('edit-category-name-input')?.value.trim();
        if (newName && selectedCategoryId) {
          await updateData('categories', selectedCategoryId, { name: newName });
          setState({ categoryManager: { isEditingCategoryName: false } });
        }
      },
      'delete-category-btn': () => {
        const { selectedCategoryId } = appState.categoryManager;
        const category = appState.categories.find((c) => c.id === selectedCategoryId);
        if (!category) return;

        const isCategoryInUse = appState.stock.some((item) => item.category === category.name);
        if (isCategoryInUse) {
          return showModal(
            `No se puede eliminar la categoría "${category.name}" porque está siendo utilizada por productos en el stock.`
          );
        }

        openConfirmModal(
          `¿Seguro que quieres eliminar la categoría "${category.name}"?`,
          async () => {
            await deleteFromDb('categories', selectedCategoryId);
            setState({ categoryManager: { selectedCategoryId: null } });
          }
        );
      },
      'add-reservation-btn': () => {
        setState({
          reservationForm: {
            itemDetails: {},
            clientSearchTerm: '',
            stockSearchTerm: '',
            selectedClient: null,
            selectedItem: null,
            isCustomItem: false,
          },
        });
        openReservationModal(appState);
        return;
      },
      'add-salesperson-btn': () => openAddSalespersonModal(),
      'add-provider-btn': () => openAddProviderModal(),
      'back-to-salespeople-list': () =>
        setState({ ui: { ...appState.ui, selectedSalespersonId: null } }),
      'add-new-product-to-category-btn': async () => {
        const { selectedCategoryId } = appState.categoryManager;
        const category = appState.categories.find((c) => c.id === selectedCategoryId);
        if (!category) return;
        const newProductName = prompt(`Añadir nuevo producto a la categoría "${category.name}":`);
        if (newProductName && newProductName.trim()) {
          const productAttribute = category.attributes.find(
            (attr) => attr.id.startsWith('attr-product-') || attr.name === 'Producto'
          );
          if (productAttribute && Array.isArray(productAttribute.options)) {
            const updatedOptions = [newProductName.trim(), ...productAttribute.options];
            const updatedAttributes = category.attributes.map((attr) =>
              attr.id === productAttribute.id ? { ...attr, options: updatedOptions } : attr
            );
            await updateData('categories', category.id, { attributes: updatedAttributes });
          }
        }
      },
    };
    if (element.id && actionMap[element.id]) {
      e.preventDefault();
      return actionMap[element.id](element);
    }

    const classActionMap = {
      'debt-view-btn': () => {
        const { hub, view } = dataset;
        if (hub === 'operaciones-deudas') {
          setState({ ui: { ...appState.ui, activeOperacionesDebtsTab: view } });
        } else if (hub === 'clientes-deudas') {
          setState({ ui: { ...appState.ui, activeClientesDebtsTab: view } });
        }
      },
      'edit-product-options-btn': () => {
        const { productName } = dataset;
        const { selectedCategoryId } = appState.categoryManager;
        openEditProductOptionsModal(selectedCategoryId, productName);
      },
      'delete-product-from-category-btn': async () => {
        const { productName } = dataset;
        const { selectedCategoryId } = appState.categoryManager;
        const category = appState.categories.find((c) => c.id === selectedCategoryId);
        if (!category) return;

        openConfirmModal(
          `¿Seguro que quieres eliminar el producto "${productName}" de la lista? Esto no afectará a los items ya registrados en stock.`,
          async () => {
            const productAttribute = category.attributes.find(
              (attr) => attr.id.startsWith('attr-product-') || attr.name === 'Producto'
            );
            if (productAttribute && Array.isArray(productAttribute.options)) {
              const updatedOptions = productAttribute.options.filter((opt) => opt !== productName);
              const updatedAttributes = category.attributes.map((attr) => {
                if (attr.id === productAttribute.id) {
                  return { ...attr, options: updatedOptions };
                }
                if (attr.dependsOn === productAttribute.id && typeof attr.options === 'object') {
                  const newDependentOptions = { ...attr.options };
                  delete newDependentOptions[productName];
                  return { ...attr, options: newDependentOptions };
                }
                return attr;
              });
              await updateData('categories', category.id, { attributes: updatedAttributes });
            }
          }
        );
      },
      'filter-btn': () => {
        const { hub, period } = dataset;
        if (hub === 'dashboard') {
          setState({
            ui: {
              ...appState.ui,
              dashboard: { ...appState.ui.dashboard, dashboardPeriod: period },
            },
          });
        } else if (hub === 'analysis') {
          setState({
            ui: { ...appState.ui, analysis: { ...appState.ui.analysis, analysisPeriod: period } },
          });
        } else if (hub === 'capital') {
          setState({
            ui: { ...appState.ui, capital: { ...appState.ui.capital, capitalPeriod: period } },
          });
        }
      },
      'category-manager-item': () => {
        if (dataset.categoryId) {
          setState({
            categoryManager: {
              selectedCategoryId: dataset.categoryId,
              isEditingCategoryName: false,
            },
          });
        }
      },
      'delete-attribute-btn': async () => {
        const { selectedCategoryId } = appState.categoryManager;
        const category = appState.categories.find((c) => c.id === selectedCategoryId);
        if (!category) return;

        const updatedAttributes = category.attributes.filter((attr) => attr.id !== dataset.attrId);
        await updateData('categories', category.id, { attributes: updatedAttributes });
      },
      'edit-attribute-btn': () => {
        const { attrId } = dataset;
        const { selectedCategoryId } = appState.categoryManager;
        const category = appState.categories.find((c) => c.id === selectedCategoryId);
        if (category) {
          const attribute = category.attributes.find((a) => a.id === attrId);
          if (attribute) {
            openEditAttributeModal(category.id, attribute);
          }
        }
      },
      'toggle-section-btn': () => {
        const section = dataset.section;
        if (section && appState.ui.collapsedSections.hasOwnProperty(section)) {
          const currentSections = appState.ui.collapsedSections;
          setState({
            ui: {
              collapsedSections: {
                ...currentSections,
                [section]: !currentSections[section],
              },
            },
          });
        }
      },
      'remove-sale-item-btn': () => {
        if (appState.sale.reservationId && Number(dataset.index) === 0) {
          if (window.confirm('¿Limpiar la venta? La reserva y su seña seguirán vigentes.')) clearSale();
          return;
        }
        const newItems = appState.sale.items.filter(
          (_, index) => index !== parseInt(dataset.index, 10)
        );
        setState({ sale: { items: newItems } });
      },
      'main-tab-btn': () => switchTab(dataset.section),
      'sub-tab-btn': () => switchSubTab(dataset.hub, dataset.subTab),
      'delete-sale-btn': () => handleAnnulSale(dataset.saleId),
      'void-purchase-btn': () => {
        const item = appState.stock.find(s => s.id === dataset.id);
        if (!item?.purchaseId) return showModal('El equipo ya no está disponible.');
        const message = '¿Anular el ingreso completo de ' + item.lotSize + ' unidad(es) de ' +
          escapeHTML(item.model) + '? Se retira todo el lote, se reintegra el pago original a cada caja ' +
          'y se cancela el saldo al proveedor. Solo se admite si el lote sigue intacto.';
        openConfirmModal(message, () => submitMovement('voidPurchase',
          { targetId: item.purchaseId }, 'Ingreso anulado. Se actualizaron stock, caja y deuda.'));
      },
      'delete-stock-btn': () => {
        const item = appState.stock.find(s => s.id === dataset.id);
        const reason = window.prompt('Baja de ' + item.model + ' (' + item.quantity +
          ' unidades). Se reduce el stock sin reintegro de dinero. Indicá el motivo.');
        if (reason?.trim()) submitMovement('removeStock', { targetId: item.id, revision: item.revision || 0, reason }, 'Baja registrada.');
      },
      'edit-stock-btn': () => {
        const itemId = dataset.id;
        if (!itemId) {
          showModal('Error: No se pudo identificar el producto para editar.');
          return;
        }
        const item = appState.stock.find((s) => s.id === itemId);
        if (item) {
          openEditStockModal(item, appState);
        } else {
          showModal('Error: No se pudo encontrar el producto para editar.');
        }
      },
      'delete-client-btn': () => openConfirmModal('¿Archivar la ficha de ' + escapeHTML(dataset.name) +
        '? Se conservarán los clientes con ventas o reservas vinculadas.', () =>
        submitMovement('archiveClient', { targetId: dataset.id }, 'Cliente archivado.')),
      'edit-client-btn': () => openEditClientModal(JSON.parse(dataset.client)),
      'view-client-history-btn': () => showClientHistoryModal(dataset.clientId, appState),
      'delete-debt-btn': () => openConfirmModal('¿Anular esta deuda sin pagos?', () =>
        submitMovement('voidDebt', { targetId: dataset.id, revision: appState.debts.find(d => d.id === dataset.id)?.revision || 0 }, 'Deuda anulada.')),
      'edit-debt-btn': () => openEditDebtModal(JSON.parse(dataset.debt)),
      'delete-fixed-expense-btn': () =>
        handleManualDelete('fixed_expenses', dataset.id, 'el gasto fijo'),
      'edit-fixed-expense-btn': () => openEditFixedExpenseModal(JSON.parse(dataset.expense)),
      'pay-fixed-expense-btn': () => handlePayFixedExpense(dataset.id),
      'delete-daily-expense-btn': () => openConfirmModal('¿Anular este gasto y reintegrar el pago a sus cajas?', () =>
        submitMovement('voidExpense', { targetId: dataset.id }, 'Gasto anulado.')),
      'settle-our-debt-btn': () => handleSettleProviderDebt(dataset.debtId),
      'settle-client-debt-btn': () =>
        handleSettleClientDebt(dataset.saleId, parseFloat(dataset.balance)),
      'edit-note-btn': () => {
        const note = appState.notes.find((n) => n.id === dataset.noteId);
        if (note) openNoteModal(note);
      },
      'delete-note-btn': () => {
        openConfirmModal(
          '¿Estás seguro de que quieres eliminar esta nota? Esta acción no se puede deshacer.',
          () => deleteFromDb('notes', dataset.noteId)
        );
      },
      'view-item-details-btn': () => {
        const itemIndex = parseInt(dataset.itemIndex, 10);
        const item = appState.sale.items[itemIndex];
        if (item) showItemDetailsModal(item);
      },
      'edit-salesperson-btn': () => openEditSalespersonModal(JSON.parse(dataset.salesperson)),
      'delete-salesperson-btn': () => {
        openConfirmModal(`¿Seguro que quieres eliminar a ${dataset.name}?`, () =>
          deleteFromDb('salespeople', dataset.id)
        );
      },
      'edit-provider-btn': () => openEditProviderModal(JSON.parse(dataset.provider)),
      'delete-provider-btn': () => {
        openConfirmModal(`¿Seguro que quieres eliminar a ${dataset.name}?`, () =>
          deleteFromDb('userProviders', dataset.id)
        );
      },
      'cancel-reservation-btn': () => openConfirmModal('¿Cancelar la reserva y devolver la seña por las mismas cajas?', () =>
        submitMovement('cancelReservation', { targetId: dataset.id }, 'Reserva cancelada.')),
      'finalize-sale-from-reservation-btn': () => {
        handleFinalizeSaleFromReservation(dataset.id);
      },
      'view-salesperson-details-btn': () => {
        setState({ ui: { ...appState.ui, selectedSalespersonId: dataset.id } });
      },
    };
    for (const className in classActionMap) {
      if (element.classList.contains(className)) {
        e.preventDefault();
        return classActionMap[className]();
      }
    }
  });

  document.body.addEventListener('input', (e) => {
    const target = e.target;
    if (target.closest('#stock-form-register')) updatePurchaseSummary(appState);
    if (target.id === 'dolar-widget-offset-input') {
      const newOffset = parseFloat(target.value) || 0;
      const marketRate = appState.profile?.marketRate || 0;
      const newEffectiveRate = marketRate + newOffset;
      if (!can('canAccessProfile') || appState.role !== 'admin' || newEffectiveRate <= 0) return;
      setState({
        exchangeRate: newEffectiveRate,
        profile: {
          ...appState.profile,
          dolarOffset: newOffset,
        },
      });

      clearTimeout(dolarOffsetTimer);
      const uid = appState.user.uid;
      dolarOffsetTimer = setTimeout(() => {
        if (appState.user?.uid !== uid || appState.role !== 'admin') return;
        setData('profile', 'main', { dolarOffset: newOffset }, true)
          .catch(() => showModal('No se pudo guardar la cotización. Actualizá antes de operar.'));
      }, 1000);
      return;
    }

    // Manejo de datos del ítem custom en el formulario de reserva
    if (target.closest('#custom-item-form-container')) {
      const itemDetails = { ...appState.reservationForm.itemDetails };
      if (target.id === 'custom-item-model') itemDetails.model = target.value;
      if (target.id === 'custom-item-category') itemDetails.category = target.value;
      if (target.id === 'custom-item-price')
        itemDetails.suggestedSalePrice = parseFloat(target.value) || 0;

      setState({ reservationForm: { ...appState.reservationForm, itemDetails: itemDetails } });
    }

    if (target.id === 'product-search-reg') {
      setState({ addStockForm: { productSearchTerm: target.value } });
      renderAddStockForm(appState);
    }

    if (target.id === 'reservation-client-search-input') {
      setState({
        reservationForm: { ...appState.reservationForm, clientSearchTerm: target.value },
      });
      openReservationModal(appState);
    }
    if (target.id === 'reservation-stock-search-input') {
      setState({
        reservationForm: { ...appState.reservationForm, stockSearchTerm: target.value },
      });
      openReservationModal(appState);
    }

    if (target.classList.contains('payment-input-modal')) {
      const form = target.closest('form');
      if (!form) return;
      const totalAmountDue = parseFloat(form.dataset.totalAmount) || 0;
      const exchangeRate = appState.exchangeRate;

      let totalPaidInUSD = 0;
      form.querySelectorAll('.payment-input-modal').forEach((input) => {
        const value = parseFloat(input.value) || 0;
        const walletType = input.dataset.wallet;
        const isArs = walletType === 'ars' || walletType === 'mp';
        totalPaidInUSD += isArs ? value / exchangeRate : value;
      });

      const balance = totalAmountDue - totalPaidInUSD;

      const totalPaidEl = form.querySelector('#payment-summary-paid');
      const balanceEl = form.querySelector('#payment-summary-balance');

      if (totalPaidEl) totalPaidEl.textContent = formatCurrency(totalPaidInUSD, 'USD');
      if (balanceEl) {
        balanceEl.textContent = formatCurrency(balance, 'USD');
        balanceEl.classList.toggle('text-red-600', balance > 0.01);
        balanceEl.classList.toggle('text-green-600', balance < -0.01);
        balanceEl.classList.toggle('text-gray-500', Math.abs(balance) <= 0.01);
      }
      return;
    }

    if (target.classList.contains('currency-input')) {
      const formType = target.dataset.formType;
      const amountInput = document.querySelector(`.currency-input[data-form-type="${formType}"]`);
      const currencySelect = document.querySelector(
        `.currency-select[data-form-type="${formType}"]`
      );
      const conversionEl = document.getElementById(`${formType}-conversion`);

      if (!amountInput || !currencySelect || !conversionEl) return;

      const amount = parseFloat(amountInput.value) || 0;
      const currency = currencySelect.value;
      const { exchangeRate } = appState;
      if (currency === 'ARS' && amount > 0) {
        conversionEl.textContent = `~ ${formatCurrency(amount / exchangeRate, 'USD')}`;
      } else {
        conversionEl.textContent = '';
      }
      return;
    }

    if (!target.id && !target.classList.contains('provider-price-list-search')) return;

    if (target.classList.contains('provider-price-list-search')) {
      const searchTerm = target.value.toLowerCase();
      const providerCard = target.closest('.card');
      if (!providerCard) return;

      const priceListContainer = providerCard.querySelector('.price-list-container');
      if (!priceListContainer) return;

      const categories = priceListContainer.querySelectorAll('.price-list-category');
      categories.forEach((category) => {
        const items = category.querySelectorAll('.price-list-item');
        let categoryHasVisibleItems = false;

        items.forEach((item) => {
          const itemNameElement = item.querySelector('.item-name');
          if (itemNameElement) {
            const itemName = itemNameElement.textContent.toLowerCase();
            const isVisible = itemName.includes(searchTerm);
            item.style.display = isVisible ? '' : 'none';
            if (isVisible) {
              categoryHasVisibleItems = true;
            }
          }
        });

        category.style.display = categoryHasVisibleItems ? '' : 'none';
      });
      return;
    }

    const actionMap = {
      'client-search-input-sale': () =>
        setState({ sale: { clientSearchTerm: target.value, selectedClient: null } }),
      'stock-search-input-sale': () => setState({ sale: { stockSearchTerm: target.value } }),
      'stock-search-input': () => setState({ stockSearchTerm: target.value }),
      'client-search-input': () => setState({ clientSearchTerm: target.value }),
      'sales-search-input': () =>
        setState({
          salesSearchTerm: target.value,
          ui: { pages: { ...appState.ui.pages, sales: 1 } },
        }),
      'expenses-search-input': () =>
        setState({
          expensesSearchTerm: target.value,
          ui: { pages: { ...appState.ui.pages, dailyExpenses: 1 } },
        }),
      'notes-search-input': () =>
        setState({
          notesSearchTerm: target.value,
          ui: { pages: { ...appState.ui.pages, notes: 1 } },
        }),
      'public-providers-search-input': () => setState({ providersSearchTerm: target.value }),
      'user-providers-search-input': () =>
        setState({
          userProvidersSearchTerm: target.value,
          ui: { pages: { ...appState.ui.pages, userProviders: 1 } },
        }),
      'salespeople-search-input': () =>
        setState({
          salespeopleSearchTerm: target.value,
          ui: { pages: { ...appState.ui.pages, salespeople: 1 } },
        }),
      'reservations-search-input': () =>
        setState({
          reservationsSearchTerm: target.value,
          ui: { pages: { ...appState.ui.pages, reservations: 1 } },
        }),
    };
    if (actionMap[target.id]) actionMap[target.id]();
  });

  document.body.addEventListener('change', async (e) => {
    const target = e.target;
    if (target.classList.contains('canje-price-input')) {
      const price = target.valueAsNumber;
      if (!Number.isFinite(price) || price < 0) {
        target.value = target.defaultValue;
        return showModal('Ingresá un importe válido.');
      }
      try {
        await updateData('planCanje', target.dataset.id, { [target.dataset.field]: price });
        target.defaultValue = target.value;
      } catch (error) {
        target.value = target.defaultValue;
        showModal(escapeHTML(error.message), 'No se pudo guardar el precio');
      }
      return;
    }
    // Lógica para actualizar el estado del ítem custom en el modal de reserva
    if (target.id === 'custom-item-category') {
      const itemDetails = { ...appState.reservationForm.itemDetails, category: target.value };
      setState({ reservationForm: { ...appState.reservationForm, itemDetails: itemDetails } });
      openReservationModal(appState); // Forzar re-render si hay lógica dependiente (aunque no se necesita aquí)
      return;
    }

    if (target.id === 'analysis-area-selector') {
      const newArea = target.value;
      setState({
        ui: {
          analysis: {
            ...appState.ui.analysis,
            analysisArea: newArea,
            analysisGroupby: null,
            analysisMetric: null,
          },
        },
      });
      return;
    }

    if (target.id === 'stock-sort-selector') {
      setState({ stockSort: target.value });
      return;
    }

    if (target.id === 'stock-provider-filter-selector') {
      setState({ stockProviderFilter: target.value });
      return;
    }

    if (target.id === 'analysis-groupby-selector') {
      setState({ ui: { analysis: { ...appState.ui.analysis, analysisGroupby: target.value } } });
      return;
    }

    if (target.id === 'analysis-metric-selector') {
      setState({ ui: { analysis: { ...appState.ui.analysis, analysisMetric: target.value } } });
      return;
    }

    if (target.closest('#trade-in-attributes-container') && target.matches('select')) {
      renderTradeInAttributes();
      return;
    }

    if (target.id === 'salesperson-selector') {
      const salespersonId = target.value;
      setState({ sale: { ...appState.sale, salespersonId: salespersonId || null } });
      updateSaleBalance(appState);
      return;
    }


    if (target.id === 'reservation-has-deposit') {
      const detailsEl = document.getElementById('reservation-deposit-details');
      if (detailsEl) {
        detailsEl.classList.toggle('hidden', !target.checked);
      }
    }

    if (target.closest('#stock-form-register')) {
      if (target.matches('select:not(#stock-entry-mode, #stock-provider-reg)')) renderAddStockForm(appState);
      updatePurchaseSummary(appState);
      return;
    }

    if (target.matches('#edit-stock-form select')) {
      const form = target.closest('#edit-stock-form');
      const item = appState.stock.find((s) => s.id === form.dataset.id);

      if (item) {
        const currentValues = {};
        form.querySelectorAll('select, input, textarea').forEach((el) => {
          if (el.id) currentValues[el.id] = el.value;
        });
        if ((item.revision || 0) !== Number(form.dataset.revision)) {
          return showModal('Cambió el equipo. Volvé a abrirlo antes de editar.');
        }
        openEditStockModal(item, appState, currentValues);
      }
      return;
    }

    if (target.classList.contains('currency-select')) {
      const formType = target.dataset.formType;
      const amountInput = document.querySelector(`.currency-input[data-form-type="${formType}"]`);
      const currencySelect = document.querySelector(
        `.currency-select[data-form-type="${formType}"]`
      );
      const conversionEl = document.getElementById(`${formType}-conversion`);

      if (!amountInput || !currencySelect || !conversionEl) return;

      const amount = parseFloat(amountInput.value) || 0;
      const currency = currencySelect.value;
      const { exchangeRate } = appState;
      if (currency === 'ARS' && amount > 0) {
        conversionEl.textContent = `~ ${formatCurrency(amount / exchangeRate, 'USD')}`;
      } else {
        conversionEl.textContent = '';
      }
      return;
    }

    if (target.id === 'stock-category-modal') {
      const allCategories = [...(appState.categories || []), ...DEFAULT_CATEGORIES];
      const selectedCategory = allCategories.find((c) => c.name === target.value);
      const container = document.getElementById('dynamic-attributes-container-modal');
      if (container) {
        container.innerHTML =
          selectedCategory?.attributes?.map((attr) => generateAttributeInputHTML(attr)).join('') ||
          '';
      }
    }

    if (target.id === 'new-attribute-type' || target.id === 'edit-attribute-type') {
      const form = target.closest('form');
      const optionsContainer = form.querySelector('[id$="-attribute-options-container"]');
      if (optionsContainer) {
        optionsContainer.classList.toggle('hidden', target.value !== 'select');
      }
    }

    if (
      target.matches(
        '.payment-input, #trade-in-value, #sale-discount-input, .sale-item-price, #sale-costs-input, #commission-amount, #finance-fee-percent'
      )
    ) {
      // Manejar la actualización del estado de la comisión financiera
      if (target.id === 'finance-fee-percent') {
        setState({ sale: { financeFeePercent: parseFloat(target.value) || 0 } });
      }

      if (target.id === 'sale-discount-input')
        setState({ sale: { discount: parseFloat(target.value) || 0 } });
      if (target.id === 'sale-costs-input')
        setState({ sale: { saleCosts: parseFloat(target.value) || 0 } });
      if (target.matches('.sale-item-price')) {
        const index = parseInt(target.dataset.index, 10);
        const newPrice = parseFloat(target.value) || 0;
        const newItems = [...appState.sale.items];
        if (newItems[index]) newItems[index].salePrice = newPrice;
        setState({ sale: { items: newItems } });
      }
      updateSaleBalance(appState);
    } else if (target.id === 'has-trade-in') {
      toggleTradeInDetails();
    }
  });

  document.body.addEventListener('keydown', (e) => {
    if (e.target.id === 'business-name-input' && e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    }
    if (e.target.id === 'edit-category-name-input' && e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('save-category-name-btn')?.click();
    }
    if (e.target.matches('.add-option-input') && e.key === 'Enter') {
      e.preventDefault();
      const button = e.target.nextElementSibling;
      if (button) button.click();
    }
  });
}
