import { formatCurrency, escapeHTML } from './utils.js';
import { showModal } from './modales.js';

/**
 * Formatea un timestamp de Firebase a un formato de "hace X tiempo".
 */
function formatTimeAgo(timestamp) {
  if (!timestamp || !timestamp.toDate) {
    return null;
  }
  const now = new Date();
  const date = timestamp.toDate();
  const seconds = Math.floor((now - date) / 1000);
  let interval = seconds / 31536000;
  if (interval > 1) return `hace ${Math.floor(interval)} años`;
  interval = seconds / 2592000;
  if (interval > 1) return `hace ${Math.floor(interval)} meses`;
  interval = seconds / 86400;
  if (interval > 1) return `hace ${Math.floor(interval)} días`;
  interval = seconds / 3600;
  if (interval > 1) return `hace ${Math.floor(interval)} horas`;
  interval = seconds / 60;
  if (interval > 1) return `hace ${Math.floor(interval)} minutos`;
  return 'hace unos segundos';
}

/**
 * Renderiza la sección de proveedores públicos recomendados.
 */
export function renderPublicProvidersSection(state) {
  // Aunque no haya providers en la BD, permitimos renderizar para mostrar los manuales
  const dbProviders = state.providers || [];

  const container = document.getElementById('public-providers-list-container');
  const noProvidersMessage = document.getElementById('no-public-providers-message');
  const searchInput = document.getElementById('public-providers-search-input');

  if (!container || !noProvidersMessage || !searchInput) return;

  if (searchInput.value !== state.providersSearchTerm) {
    searchInput.value = state.providersSearchTerm;
  }

  // --- GESTIÓN MANUAL DE PROVEEDORES ---
  
  // 1. Filtramos para eliminar "Flashstore" (insensible a mayúsculas/minúsculas)
  let displayProviders = dbProviders.filter(p => 
      !p.name.toLowerCase().includes('flashstore')
  );

  // 2. Definimos el nuevo proveedor GOATECH.IMPORTS
  const goatechProvider = {
      id: 'manual-goatech', 
      name: 'GOATECH.IMPORTS',
      instagram: 'goatech.imports',
      // Link directo al perfil
      instagramUrl: 'https://www.instagram.com/goatech.imports?igsh=Y3M5NXJtOWd2Nm5s', 
      whatsapp: '+54 9 11 2330-9472',
      // Link específico de mensaje solicitado
      customWhatsAppLink: 'https://wa.me/message/SXZY5XBS6JUXO1', 
      tagline: 'Proveedor Verificado',
      isVerified: true,
      lastUpdatedAt: null, 
      // Logo generado dinámicamente con las iniciales para evitar error 404 de imagen local
      logoUrl: 'https://ui-avatars.com/api/?name=Goatech+Imports&background=0D8ABC&color=fff&size=128',
      priceList: [] 
  };

  // 3. Lo agregamos al principio de la lista si no existe ya (evitar duplicados si la BD se actualiza)
  const exists = displayProviders.some(p => p.name === goatechProvider.name);
  if (!exists) {
      displayProviders.unshift(goatechProvider);
  }
  // -----------------------------------------------------

  const searchTerm = (state.providersSearchTerm || '').toLowerCase();
  const filteredProviders = displayProviders.filter(
    (p) =>
      p.name.toLowerCase().includes(searchTerm) ||
      (p.tagline && p.tagline.toLowerCase().includes(searchTerm))
  );

  noProvidersMessage.classList.toggle('hidden', displayProviders.length > 0);
  container.innerHTML = '';

  if (filteredProviders.length === 0) {
    if (searchTerm) {
      container.innerHTML = `<p class="text-center text-gray-500 py-8 col-span-full">No se encontraron proveedores para "${escapeHTML(
        searchTerm
      )}".</p>`;
    }
    return;
  }

  filteredProviders.forEach((provider) => {
    const providerCard = document.createElement('div');
    providerCard.className = 'card flex flex-col';

    // Lógica mejorada para el link de WhatsApp
    const whatsappLink = provider.customWhatsAppLink 
        ? provider.customWhatsAppLink 
        : `https://wa.me/${provider.whatsapp.replace(/\D/g, '')}`;

    // Lógica para el link de Instagram
    const instagramLink = provider.instagramUrl
        ? provider.instagramUrl
        : `https://instagram.com/${provider.instagram.replace('@', '')}`;

    const verifiedBadge = provider.isVerified
      ? `<i class="fas fa-check-circle text-blue-500 ml-2" title="Proveedor Verificado"></i>`
      : '';

    const lastUpdated = formatTimeAgo(provider.lastUpdatedAt);

    const priceList = provider.priceList || [];
    let priceListHtml = '';

    if (priceList.length > 0) {
      const groupedByCategory = priceList.reduce((acc, item) => {
        const category = item.category || 'General';
        if (!acc[category]) {
          acc[category] = [];
        }
        acc[category].push(item);
        return acc;
      }, {});

      const sortedCategories = Object.keys(groupedByCategory).sort();

      priceListHtml = sortedCategories
        .map(
          (category) => `
                <div class="mb-4 price-list-category">
                    <h5 class="font-semibold text-md text-gray-700 bg-gray-100 p-2 rounded-t-md sticky top-0">${escapeHTML(
                      category
                    )}</h5>
                    <table class="min-w-full text-sm">
                        <tbody>
                            ${groupedByCategory[category]
                              .map(
                                (item) => `
                                <tr class="border-b price-list-item">
                                    <td class="p-2 item-name">${escapeHTML(item.name)}</td>
                                    <td class="p-2 text-right font-mono">${formatCurrency(
                                      item.price,
                                      'USD'
                                    )}</td>
                                </tr>
                            `
                              )
                              .join('')}
                        </tbody>
                    </table>
                </div>
            `
        )
        .join('');
    } else {
      // Mensaje amigable si no hay lista de precios cargada
      priceListHtml = '<div class="flex flex-col items-center justify-center py-8 text-gray-400 bg-gray-50 rounded-b-xl border-t"><i class="fas fa-clipboard-list fa-2x mb-2 opacity-50"></i><p>Consulta precios por WhatsApp</p></div>';
    }

    // Placeholder robusto para el logo si no tiene uno definido
    const logoSrc = '../../images/logo.jpg' || `https://ui-avatars.com/api/?name=${encodeURIComponent(provider.name)}&background=random&color=fff&size=128`;

    providerCard.innerHTML = `
            <div class="p-6">
                <div class="flex items-start mb-4">
                    <img src="${logoSrc}" alt="Logo de ${escapeHTML(provider.name)}" class="w-16 h-16 rounded-full mr-4 border object-cover bg-white shadow-sm">
                    <div class="flex-1">
                        <div class="flex items-center">
                            <h3 class="text-2xl font-bold text-gray-800 leading-tight">${escapeHTML(
                              provider.name
                            )}</h3>
                            ${verifiedBadge}
                        </div>
                        <p class="text-gray-500 text-sm mt-1">${escapeHTML(provider.tagline || 'Distribuidor')}</p>
                    </div>
                </div>
                
                <div class="grid grid-cols-2 gap-3 my-4">
                    <a href="${whatsappLink}" target="_blank" class="btn-primary text-center py-2.5 px-4 flex items-center justify-center gap-2 rounded-lg hover:scale-[1.02] transition-transform shadow-md">
                        <i class="fab fa-whatsapp text-xl"></i> 
                        <span class="font-medium">WhatsApp</span>
                    </a>
                    <a href="${instagramLink}" target="_blank" class="btn-secondary text-center py-2.5 px-4 flex items-center justify-center gap-2 rounded-lg hover:scale-[1.02] transition-transform bg-gray-100 hover:bg-gray-200 text-gray-800 shadow-sm border">
                        <i class="fab fa-instagram text-xl text-pink-600"></i>
                        <span class="font-medium">Instagram</span>
                    </a>
                </div>
            </div>
            
            <div class="flex-grow border-t bg-white rounded-b-xl flex flex-col">
                ${ priceList.length > 0 ? `
                <div class="p-4 pb-0">
                    <div class="flex flex-col sm:flex-row justify-between items-center mb-3 gap-2">
                        <div class="flex items-center">
                            <h4 class="font-semibold text-gray-700">Lista de Precios</h4>
                            ${
                              lastUpdated
                                ? `<span class="text-xs text-gray-400 ml-2" title="${provider.lastUpdatedAt
                                    ?.toDate()
                                    .toLocaleString()}">Act. ${lastUpdated}</span>`
                                : ''
                            }
                        </div>
                        <div class="relative w-full sm:w-auto">
                            <input type="text" class="form-input w-full sm:w-40 p-1.5 pl-7 text-xs provider-price-list-search bg-gray-50" placeholder="Filtrar..." data-provider-id="${
                              provider.id
                            }">
                            <i class="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs"></i>
                        </div>
                    </div>
                </div>
                <div class="overflow-y-auto max-h-64 px-4 pb-4 price-list-container custom-scrollbar">
                    ${priceListHtml}
                </div>` : priceListHtml }
            </div>
        `;
    container.appendChild(providerCard);
  });
}

/**
 * Renderiza la sección de los proveedores personales del usuario.
 */
export function renderUserProvidersSection(state) {
  if (!state.userProviders) return;
  const { userProviders, userProvidersSearchTerm } = state;
  const container = document.getElementById('user-providers-list-container');
  const noMessage = document.getElementById('no-user-providers-message');
  const searchInput = document.getElementById('user-providers-search-input');
  if (!container || !noMessage || !searchInput) return;

  if (searchInput.value !== userProvidersSearchTerm) {
    searchInput.value = userProvidersSearchTerm;
  }

  const searchTerm = (userProvidersSearchTerm || '').toLowerCase();
  const filteredProviders = userProviders.filter(
    (p) =>
      (p.name || '').toLowerCase().includes(searchTerm) ||
      (p.contact || '').toLowerCase().includes(searchTerm)
  );
  noMessage.classList.toggle('hidden', userProviders.length > 0);
  container.innerHTML = '';

  if (filteredProviders.length === 0) {
    if (searchTerm) {
      container.innerHTML = `<p class="text-center text-gray-500 py-8 col-span-full">No se encontraron proveedores para "${escapeHTML(
        searchTerm
      )}".</p>`;
    }
    return;
  }

  container.innerHTML = filteredProviders
    .map(
      (provider) => `
        <div class="card p-4 flex flex-col justify-between hover:shadow-md transition-shadow">
            <div>
                <div class="flex justify-between items-start">
                    <div class="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-400 text-xl mr-3 flex-shrink-0">
                        <i class="fas fa-user-tag"></i>
                    </div>
                    <div class="flex-1 min-w-0">
                        <p class="font-bold text-lg truncate" title="${escapeHTML(provider.name)}">${escapeHTML(provider.name)}</p>
                        <p class="text-sm text-gray-500 truncate">${escapeHTML(
                          provider.contact || 'Sin contacto'
                        )}</p>
                    </div>
                </div>
                <p class="text-xs text-gray-500 mt-3 bg-gray-50 p-2 rounded border border-gray-100 line-clamp-3 min-h-[3rem]">${escapeHTML(
                  provider.notes || 'Sin notas adicionales.'
                )}</p>
            </div>
            <div class="flex items-center justify-end mt-4 pt-3 border-t gap-2">
                <button class="edit-provider-btn text-gray-400 hover:text-blue-500 p-2 rounded hover:bg-blue-50 transition-colors" data-provider='${JSON.stringify(
                  provider
                )}' title="Editar"><i class="fas fa-edit"></i></button>
                <button class="delete-provider-btn text-gray-400 hover:text-red-500 p-2 rounded hover:bg-red-50 transition-colors" data-id="${
                  provider.id
                }" data-name="${escapeHTML(provider.name)}" title="Eliminar"><i class="fas fa-trash"></i></button>
            </div>
        </div>
    `
    )
    .join('');
}

// --- Modales Específicos de Proveedores ---

export function openAddProviderModal() {
  const content = `
        <form id="provider-form-modal" class="space-y-4">
            <div><label class="block text-sm">Nombre del Proveedor</label><input type="text" id="provider-name-modal" class="form-input w-full" required></div>
            <div><label class="block text-sm">Contacto (Teléfono/Email)</label><input type="text" id="provider-contact-modal" class="form-input w-full"></div>
            <div><label class="block text-sm">Notas</label><textarea id="provider-notes-modal" class="form-textarea w-full"></textarea></div>
        </form>`;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="provider-form-modal" class="btn-primary px-4 py-2">Guardar Proveedor</button>
    `;
  showModal(content, 'Añadir Nuevo Proveedor', footer);
}

export function openEditProviderModal(provider) {
  const content = `
        <form id="edit-provider-form-modal" class="space-y-4" data-id="${provider.id}">
            <div><label class="block text-sm">Nombre del Proveedor</label><input type="text" id="edit-provider-name-modal" class="form-input w-full" value="${escapeHTML(
              provider.name
            )}" required></div>
            <div><label class="block text-sm">Contacto (Teléfono/Email)</label><input type="text" id="edit-provider-contact-modal" class="form-input w-full" value="${escapeHTML(
              provider.contact || ''
            )}"></div>
            <div><label class="block text-sm">Notas</label><textarea id="edit-provider-notes-modal" class="form-textarea w-full">${escapeHTML(
              provider.notes || ''
            )}</textarea></div>
        </form>`;
  const footer = `
        <button type="button" class="btn-secondary close-modal-btn px-4 py-2">Cancelar</button>
        <button type="submit" form="edit-provider-form-modal" class="btn-primary px-4 py-2">Guardar Cambios</button>
    `;
  showModal(content, 'Editar Proveedor', footer);
}