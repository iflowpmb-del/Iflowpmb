import { appState, setState } from '../state.js'; 
import { formatCurrency, escapeHTML } from './utils.js';
import { showModal, openConfirmModal } from './modales.js';
import { updateData, deleteFromDb, addData, setData } from '../api.js'; 
import { serverTimestamp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
import { setGlobalLoading } from '../events.js'; 

/**
 * Renderiza la sección de Plan Canje.
 */
export function renderPlanCanjeSection(state) {
  const { planCanje, profile } = state;
  if (planCanje === null) return;

  const container = document.getElementById('canje-list-container');
  const noMessage = document.getElementById('no-canje-message');

  if (!container || !noMessage) return;

  const items = Object.entries(planCanje).map(([id, data]) => ({ id, ...data }));
  items.sort((a, b) => (a.modelo || '').localeCompare(b.modelo || ''));

  const hasItems = items.length > 0;
  noMessage.classList.toggle('hidden', hasItems);
  container.classList.toggle('hidden', !hasItems);

  // --- LEER CONFIGURACIÓN DE PORCENTAJES ---
  const lowBatteryLabel = profile?.planCanjeLowLabel || '89% o Menos';
  const highBatteryLabel = profile?.planCanjeHighLabel || '90% o Más';

  // Botón de configuración (reutilizable)
  const configIcon = `<i class="fas fa-cog"></i>`;
  
  // Botón Izquierdo
  const configButtonLow = `
    <button id="config-canje-low-btn" class="text-gray-400 hover:text-blue-600 text-xs ml-2 transition-colors" title="Configurar etiqueta">
        ${configIcon}
    </button>
  `;

  // Botón Derecho (Nuevo)
  const configButtonHigh = `
    <button id="config-canje-high-btn" class="text-green-500 hover:text-green-800 text-xs ml-2 transition-colors" title="Configurar etiqueta">
        ${configIcon}
    </button>
  `;

  if (hasItems) {
    container.innerHTML = `
            <div class="overflow-x-auto rounded-lg border shadow-lg">
                <table class="min-w-full divide-y divide-gray-200">
                    <thead class="bg-gray-50">
                        <tr>
                            <th class="px-6 py-3 text-left text-xs font-bold text-gray-700 uppercase tracking-wider w-1/3">Modelo</th>
                            
                            <th class="px-6 py-3 text-center text-xs font-bold text-gray-700 uppercase tracking-wider w-1/4">
                                <div class="flex items-center justify-center">
                                    Batería ${escapeHTML(lowBatteryLabel)} ${configButtonLow}
                                </div>
                                <span class="text-gray-400 font-normal block mt-1">(Precio de Toma USD)</span>
                            </th>

                            <th class="px-6 py-3 text-center text-xs font-bold text-green-700 uppercase tracking-wider w-1/4">
                                <div class="flex items-center justify-center">
                                    Batería ${escapeHTML(highBatteryLabel)} ${configButtonHigh}
                                </div>
                                <span class="text-green-600 font-normal block mt-1">(Precio de Toma USD)</span>
                            </th>

                            <th class="px-6 py-3 text-center text-xs font-bold text-gray-700 uppercase tracking-wider">Acciones</th>
                        </tr>
                    </thead>
                    <tbody class="bg-white divide-y divide-gray-200">
                        ${items
                          .map(
                            (item) => `
                            <tr class="hover:bg-gray-50 transition-colors">
                                <td class="px-6 py-4 whitespace-nowrap text-sm font-bold text-gray-800">
                                    ${escapeHTML(item.modelo)}
                                </td>
                                <td class="px-6 py-2 whitespace-nowrap text-center">
                                    <div class="relative rounded-md shadow-sm max-w-[120px] mx-auto">
                                        <div class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                                            <span class="text-gray-500 sm:text-sm">$</span>
                                        </div>
                                        <input type="number" 
                                               step="0.01" min="0" class="canje-price-input block w-full rounded-md border-gray-300 pl-7 pr-2 focus:border-blue-500 focus:ring-blue-500 sm:text-sm font-bold text-gray-700 py-2"
                                               placeholder="0"
                                               value="${item['89_or_less'] || ''}"
                                               data-id="${item.id}"
                                               data-field="89_or_less">
                                    </div>
                                </td>
                                <td class="px-6 py-2 whitespace-nowrap text-center">
                                    <div class="relative rounded-md shadow-sm max-w-[120px] mx-auto">
                                        <div class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3">
                                            <span class="text-green-600 sm:text-sm">$</span>
                                        </div>
                                        <input type="number" 
                                               step="0.01" min="0" class="canje-price-input block w-full rounded-md border-green-300 pl-7 pr-2 focus:border-green-500 focus:ring-green-500 sm:text-sm font-bold text-green-700 py-2"
                                               placeholder="0"
                                               value="${item['90_or_more'] || ''}"
                                               data-id="${item.id}"
                                               data-field="90_or_more">
                                    </div>
                                </td>
                                <td class="px-6 py-4 whitespace-nowrap text-center text-sm font-medium">
                                    <button class="edit-canje-btn text-gray-400 hover:text-blue-600 mr-3 transition-colors" title="Editar Nombre" data-id="${item.id}" data-item='${escapeHTML(JSON.stringify(item))}'>
                                        <i class="fas fa-pencil-alt"></i>
                                    </button>
                                    <button class="delete-canje-btn text-red-300 hover:text-red-600 transition-colors" title="Eliminar Modelo" data-id="${item.id}" data-modelo="${escapeHTML(item.modelo)}">
                                        <i class="fas fa-trash"></i>
                                    </button>
                                </td>
                            </tr>
                        `
                          )
                          .join('')}
                    </tbody>
                </table>
            </div>
        `;
        
    // Listeners para AMBOS botones de configuración
    const configBtnLow = document.getElementById('config-canje-low-btn');
    const configBtnHigh = document.getElementById('config-canje-high-btn');
    
    if (configBtnLow) configBtnLow.addEventListener('click', openConfigCanjeModal);
    if (configBtnHigh) configBtnHigh.addEventListener('click', openConfigCanjeModal);
  }
}

/**
 * Abre el modal para configurar los textos de los porcentajes de batería.
 */
function openConfigCanjeModal() {
    const { profile } = appState;
    const currentLow = profile?.planCanjeLowLabel || '89% o Menos';
    const currentHigh = profile?.planCanjeHighLabel || '90% o Más';

    const content = `
        <form id="config-canje-form" class="space-y-4">
            <p class="text-sm text-gray-600">Personaliza los rangos de batería que se muestran en la tabla.</p>
            <div>
                <label class="block text-sm font-medium text-gray-700">Etiqueta Batería Baja (Izquierda)</label>
                <input type="text" id="config-low-label" class="form-input w-full p-2" value="${escapeHTML(currentLow)}" placeholder="Ej: 85% o Menos">
            </div>
            <div>
                <label class="block text-sm font-medium text-green-700">Etiqueta Batería Alta (Derecha)</label>
                <input type="text" id="config-high-label" class="form-input w-full p-2" value="${escapeHTML(currentHigh)}" placeholder="Ej: 86% o Más">
            </div>
        </form>
    `;
    
    const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="config-canje-form" class="btn-primary px-4 py-2">Guardar Configuración</button>
    `;

    showModal(content, 'Configurar Columnas de Canje', footer);

    // Listener para guardar configuración
    setTimeout(() => {
        const form = document.getElementById('config-canje-form');
        if (form) {
            form.addEventListener('submit', async (e) => {
                e.preventDefault();
                const btn = form.querySelector('button[type="submit"]');
                setGlobalLoading(true, btn, 'Guardando...');
                
                try {
                    const newLow = document.getElementById('config-low-label').value.trim();
                    const newHigh = document.getElementById('config-high-label').value.trim();
                    
                    await setData('profile', 'main', {
                        planCanjeLowLabel: newLow,
                        planCanjeHighLabel: newHigh
                    }, true); 
                    
                    setState({
                        profile: {
                            ...appState.profile,
                            planCanjeLowLabel: newLow,
                            planCanjeHighLabel: newHigh
                        }
                    });
                    
                    renderPlanCanjeSection(appState);
                    document.getElementById('modal-container').innerHTML = '';
                    
                } catch (error) {
                    console.error(error);
                    alert('Error al guardar configuración');
                } finally {
                    setGlobalLoading(false, btn);
                }
            });
        }
    }, 100);
}

/**
 * Muestra un formulario modal SOLAMENTE para agregar o editar el NOMBRE del modelo.
 */
export function showCanjeFormModal(item = null) {
  const { profile } = appState;
  const lowLabel = profile?.planCanjeLowLabel || '89% o Menos';
  const highLabel = profile?.planCanjeHighLabel || '90% o Más';

  const isEditing = !!item;
  const title = isEditing ? `Editar Nombre del Modelo` : 'Agregar Nuevo Modelo';

  const content = `
        <form id="plan-canje-form" ${isEditing ? `data-id="${item.id}"` : ''} class="space-y-4">
            <div>
                <label class="block text-sm font-medium text-gray-700">Modelo del Dispositivo</label>
                <input type="text" id="canje-modelo-input" required class="form-input w-full p-3 text-lg" 
                    placeholder="Ej: iPhone 13 128GB" value="${
                      isEditing ? escapeHTML(item.modelo) : ''
                    }">
            </div>
            ${
              !isEditing
                ? `
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700">Precio (${escapeHTML(lowLabel)})</label>
                    <input type="number" min="0" step="0.01" id="canje-89-input" class="form-input w-full p-2" placeholder="0">
                </div>
                <div>
                    <label class="block text-sm font-medium text-green-700">Precio (${escapeHTML(highLabel)})</label>
                    <input type="number" min="0" step="0.01" id="canje-90-input" class="form-input w-full p-2" placeholder="0">
                </div>
            </div>
            <p class="text-xs text-gray-500">* Podrás editar los precios fácilmente desde la lista después.</p>
            `
                : ''
            }
        </form>
    `;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="plan-canje-form" class="btn-primary px-4 py-2">${
          isEditing ? 'Guardar Nombre' : 'Crear Modelo'
        }</button>
    `;
  showModal(content, title, footer);
}
