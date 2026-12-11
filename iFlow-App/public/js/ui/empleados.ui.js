// --- IMPORTACIONES CORREGIDAS ---
import { appState, setState } from '../state.js';
// Asegúrate de que firebase-config.js exporta 'app', 'auth' Y 'firebaseConfig'
import { db, auth, firebaseConfig } from '../firebase-config.js';
import { setGlobalLoading } from '../events.js';
import { escapeHTML } from './utils.js';
import { showModal, openConfirmModal } from './modales.js';

// Imports de Firebase
import {
  collection,
  query,
  where,
  getDocs,
  getDoc,
  deleteDoc,
  doc,
  updateDoc,
  setDoc,
  serverTimestamp,
  writeBatch,
  deleteField,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

// --- ¡NUEVA IMPORTACIÓN DE APP! ---
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';

import {
  createUserWithEmailAndPassword,
  deleteUser,
  signOut,
  getAuth, // <-- ¡NUEVA IMPORTACIÓN DE AUTH!
  // No necesitamos signInWithEmailAndPassword aquí si el admin reloguea manually
  // EmailAuthProvider, // Comentado si no se usa
  // reauthenticateWithCredential, // Comentado si no se usa
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
// --- FIN DE IMPORTACIONES ---

// Variable global del módulo para almacenar los empleados cargados
let currentEmployees = [];

// Lista de permisos disponibles (Declaración correcta)
const PERMISSIONS_LIST = [
  { key: 'canAccessSales', label: 'Ventas', icon: 'fa-chart-line' },
  { key: 'canAccessStock', label: 'Stock', icon: 'fa-cubes' },
  { key: 'canAccessClients', label: 'Clientes', icon: 'fa-address-book' },
  { key: 'canAccessCapital', label: 'Capital', icon: 'fa-wallet' },
  { key: 'canAccessReports', label: 'Reportes', icon: 'fa-chart-pie' }, // <--- NUEVO
  { key: 'canAccessUserProviders', label: 'Proveedores', icon: 'fa-truck-loading' },
  { key: 'canAccessCategories', label: 'Categorías', icon: 'fa-tags' },
  { key: 'canAccessProfile', label: 'Mi Perfil', icon: 'fa-user-cog' },
  { key: 'canAccessPlanCanje', label: 'Plan Canje', icon: 'fa-exchange-alt' },
];

// Función principal para renderizar la sección (se llama desde ui.js)
export async function renderEmpleadosSection(state) {
  // --- Guarda de Sesión ---
  const currentUser = auth.currentUser;
  if (!currentUser) {
    const sectionExists = document.getElementById('section-empleados');
    if (sectionExists)
      sectionExists.innerHTML =
        '<div class="p-6 text-center text-gray-500 card">Sesión cerrada. Por favor, inicia sesión para ver esta sección.</div>';
    return;
  }

  // Comprobación de rol
  // Usar el estado actual puede ser más fiable que el appState si acaba de cambiar
  const currentRole = state.role;
  if (currentRole !== 'admin') {
    const section = document.getElementById('section-empleados');
    if (section) section.innerHTML = ''; // Limpiar si no es admin
    return;
  }

  const adminUid = currentUser.uid;
  const section = document.getElementById('section-empleados');
  if (!section) {
    return;
  }

  // --- Renderizado del HTML (si no existe ya) ---
  if (!section.querySelector('#add-employee-form')) {
    section.innerHTML = `
      <div class="card p-6 md:p-8">
        <h2 class="text-3xl font-extrabold text-gray-900 mb-8 border-b pb-4 flex items-center">
          <i class="fas fa-users-cog mr-3 text-green-600"></i>
          Gestión de Empleados
        </h2>
        
        <form id="add-employee-form" class="space-y-4 bg-white p-6 md:p-8 rounded-xl border border-green-100 shadow-2xl shadow-green-50/50 mb-10">
          <h3 class="text-xl font-bold text-green-700 md:col-span-2 border-b pb-3 mb-4 flex items-center">
            <i class="fas fa-user-plus mr-2"></i>
            Añadir Nuevo Empleado
          </h3>
          
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="space-y-4">
              <div>
                <label for="employee-email" class="block text-sm font-medium text-gray-700">Correo Electrónico <span class="text-red-500">*</span></label>
                <input type="email" id="employee-email" name="employee-email" class="form-input w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 transition duration-150" required placeholder="ejemplo@correo.com" autocomplete="off">
              </div>
              <div>
                <label for="employee-password" class="block text-sm font-medium text-gray-700">Contraseña Inicial <span class="text-red-500">*</span></label>
                <input type="password" id="employee-password" name="employee-password" class="form-input w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 transition duration-150" placeholder="Mínimo 6 caracteres" required minlength="6" autocomplete="new-password">
              </div>
            </div>

            <div class="space-y-4">
              <div>
                <label for="employee-first-name" class="block text-sm font-medium text-gray-700">Nombre (Opcional)</label>
                <input type="text" id="employee-first-name" name="employee-first-name" class="form-input w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 transition duration-150" autocomplete="off">
              </div>
              <div>
                <label for="employee-last-name" class="block text-sm font-medium text-gray-700">Apellido (Opcional)</label>
                <input type="text" id="employee-last-name" name="employee-last-name" class="form-input w-full mt-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 transition duration-150" autocomplete="off">
              </div>
            </div>
          </div>
          
          <div class="pt-6 text-center"> 
            <button type="submit" id="add-employee-submit-btn" class="btn-primary py-2.5 px-8 text-base shadow-lg shadow-green-500/50 hover:shadow-xl hover:shadow-green-500/60 transition duration-300">
              <i class="fas fa-plus-circle mr-2"></i>
              Crear Cuenta de Empleado
            </button>
          </div>
        </form>

        <h3 class="text-2xl font-bold text-gray-800 mb-6 mt-10 border-t pt-6">Empleados Actuales</h3>
        <div id="employees-list-container" class="space-y-4">
          <p class="text-gray-500"><i class="fas fa-spinner fa-spin mr-2"></i>Cargando...</p>
        </div>
        <div id="no-employees-message" class="text-center py-12 text-gray-400 hidden">
          <i class="fas fa-users-slash fa-5x mb-4"></i>
          <p class="text-lg font-medium">No has añadido empleados.</p>
        </div>
      </div>`;

    // Añadir Listener al Formulario recién creado
    const addEmployeeForm = document.getElementById('add-employee-form');
    if (addEmployeeForm) {
      addEmployeeForm.reset();
      addEmployeeForm.removeEventListener('submit', handleAddEmployee); // Prevenir duplicados
      addEmployeeForm.addEventListener('submit', handleAddEmployee);
      addEmployeeForm.setAttribute('data-listener-added', 'true'); // Marcar
    } else {
    }
  } else {
    // Si el HTML ya existe, solo asegurar listener
    const addEmployeeForm = document.getElementById('add-employee-form');
    if (addEmployeeForm && !addEmployeeForm.hasAttribute('data-listener-added')) {
      addEmployeeForm.removeEventListener('submit', handleAddEmployee);
      addEmployeeForm.addEventListener('submit', handleAddEmployee);
      addEmployeeForm.setAttribute('data-listener-added', 'true');
    }
  }

  // --- Carga de la Lista de Empleados ---
  await loadAndRenderEmployeesList(adminUid);
}

/**
 * ========================================================================
 * FUNCIÓN DE CREACIÓN DE EMPLEADO (SOLUCIÓN 2: APP TEMPORAL)
 * ========================================================================
 */
async function handleAddEmployee(event) {
  event.preventDefault();
  const submitButton = document.getElementById('add-employee-submit-btn');
  if (submitButton) submitButton.disabled = true;
  setGlobalLoading(true);

  const form = event.target;
  const emailInput = form.querySelector('#employee-email');
  const passwordInput = form.querySelector('#employee-password');
  const firstNameInput = form.querySelector('#employee-first-name');
  const lastNameInput = form.querySelector('#employee-last-name');

  const email = emailInput?.value.trim();
  const password = passwordInput?.value;
  const firstName = firstNameInput?.value.trim();
  const lastName = lastNameInput?.value.trim();

  if (!email || !password || password.length < 6) {
    showModal(
      'Correo electrónico y contraseña (mínimo 6 caracteres) son obligatorios.',
      'Error de Validación'
    );
    if (submitButton) submitButton.disabled = false;
    setGlobalLoading(false);
    return;
  }

  // --- OBTENER ADMIN (DE LA APP PRINCIPAL) ---
  const adminUser = auth.currentUser; // 'auth' es el principal
  const adminUid = adminUser?.uid;
  const adminProfileData = appState.profile; // Usar perfil del estado global

  if (!adminUid || !adminProfileData) {
    showModal(
      'Error crítico: No se pudo identificar al administrador o sus datos. Refresca e intenta de nuevo.',
      'Error de Sesión'
    );
    if (submitButton) submitButton.disabled = false;
    setGlobalLoading(false);
    return;
  }

  let employeeUid = null;
  let saved = false;
  let tempAuth = null; 
  let tempApp = null; 

  // Valores predeterminados de permisos para un nuevo empleado
  // AHORA INCLUYE REPORTES EN FALSE POR DEFECTO
  const defaultPermissions = {
    canAccessCapital: false,
    canAccessSales: true, 
    canAccessReports: false, // <--- NUEVO PERMISO
    canAccessClients: false,
    canAccessStock: false,
    canAccessUserProviders: false,
    canAccessCategories: false,
    canAccessProfile: true,
  };

  try {
    const tempAppName = 'temp-employee-creation-' + Date.now();
    tempApp = initializeApp(firebaseConfig, tempAppName);
    tempAuth = getAuth(tempApp);

    // 1. Crear Auth 
    const newEmployeeCredential = await createUserWithEmailAndPassword(tempAuth, email, password);
    employeeUid = newEmployeeCredential.user.uid;

    const batch = writeBatch(db); 

    // 2. Escribir perfil Firestore
    const employeeProfileRef = doc(db, 'users', employeeUid, 'profile', 'main');

    batch.set(employeeProfileRef, {
      adminId: adminUid, 
      email: email,
      firstName: firstName || null,
      lastName: lastName || null,
      role: 'employee',
      status: 'enabled',
      createdAt: serverTimestamp(),
      permissions: defaultPermissions,
      businessName: adminProfileData.businessName || 'Negocio (Heredado)',
      subscriptionStatus: 'inherited',
      marketRate: adminProfileData.marketRate || 0,
      marketBuyRate: adminProfileData.marketBuyRate || 0,
      dolarOffset: adminProfileData.dolarOffset || 0,
    });

    // 3. Crear config
    const employeeDataRef = doc(db, 'users', employeeUid, 'config', 'dataSource');
    batch.set(employeeDataRef, {
      adminId: adminUid,
      usesAdminData: true,
      createdAt: serverTimestamp(),
    });

    // 4. Actualizar mapa del admin
    const adminProfileRefUpdate = doc(db, 'users', adminUid, 'profile', 'main');

    batch.update(adminProfileRefUpdate, {
      [`managedEmployees.${employeeUid}`]: {
        email: email,
        firstName: firstName || null,
        lastName: lastName || null,
        role: 'employee',
        adminId: adminUid,
        status: 'enabled',
        permissions: defaultPermissions,
      },
    });

    // 5. Ejecutar batch
    await batch.commit();
    saved = true;

    // 6. Desloguear app temporal
    await signOut(tempAuth);

    if (form) form.reset();
    showModal(`Empleado ${escapeHTML(email)} creado exitosamente.`, 'Éxito', 'success');

    await loadAndRenderEmployeesList(adminUid);
  } catch (error) {
    let message = `Error al crear empleado: ${error.message}`;

    if (error.code === 'auth/email-already-in-use') {
      message = 'El correo electrónico ingresado ya está registrado. Intenta con otro.';
    } else if (error.code === 'auth/weak-password') {
      message = 'La contraseña es demasiado débil (mín. 6 caracteres).';
    }

    if (!saved && employeeUid && tempAuth?.currentUser?.uid === employeeUid) {
      try {
        const existing = await getDoc(doc(db, 'users', employeeUid, 'profile', 'main'));
        if (!existing.exists()) await deleteUser(tempAuth.currentUser);
      } catch {
        message += ' Revisá el perfil del empleado antes de volver a crearlo.';
      }
    }

    showModal(message, 'Error Crítico');

    try {
      if (tempAuth && tempAuth.currentUser) await signOut(tempAuth);
    } catch (signOutError) {}
  } finally {
    if (tempApp) await deleteApp(tempApp).catch(console.error);
    setGlobalLoading(false);
    if (submitButton) submitButton.disabled = false;
  }
}

/**
 * Carga la lista de empleados cuyo perfil apunta al admin actual y la renderiza.
 * Se basa en consultar perfiles con el adminId correcto.
 * @param {string} adminId - El UID del administrador.
 */
async function loadAndRenderEmployeesList(adminId) {
  const listContainer = document.getElementById('employees-list-container');
  const noEmployeesMessage = document.getElementById('no-employees-message');
  if (!listContainer || !noEmployeesMessage) {
    return;
  }

  listContainer.innerHTML = `<p class="text-gray-500"><i class="fas fa-spinner fa-spin mr-2"></i>Consultando empleados...</p>`;
  noEmployeesMessage.classList.add('hidden');
  currentEmployees = []; // Resetear

  try {
    // --- SOLUCIÓN MÁS SIMPLE Y SEGURA: Leer mapa admin y luego perfiles ---
    const adminProfileRef = doc(db, 'users', adminId, 'profile', 'main');
    const adminProfileSnap = await getDoc(adminProfileRef);

    if (!adminProfileSnap.exists()) {
      if (listContainer)
        listContainer.innerHTML = `<p class="text-red-500 font-semibold">Error: No se pudo cargar perfil admin.</p>`;
      renderEmployeeListHTML([]);
      return;
    }

    const adminData = adminProfileSnap.data();
    const managedEmployeesMap = adminData.managedEmployees || {};
    const employeeUids = Object.keys(managedEmployeesMap);

    if (employeeUids.length === 0) {
      currentEmployees = [];
      renderEmployeeListHTML([]);
      return;
    }

    const employeeProfilesPromises = employeeUids.map(async (uid) => {
      try {
        const profileRef = doc(db, 'users', uid, 'profile', 'main');
        const profileSnap = await getDoc(profileRef);

        if (profileSnap.exists()) {
          const employeeData = profileSnap.data();
          // Doble chequeo: ¿El perfil realmente pertenece a ESTE admin?
          if (employeeData.adminId === adminId) {
            // Asegurar que el objeto permissions existe, usando el mapa como fallback si es inconsistente
            employeeData.permissions =
              employeeData.permissions || managedEmployeesMap[uid]?.permissions || {};
            return { id: uid, ...employeeData };
          } else {
            // Inconsistencia, ignorar
            return null;
          }
        } else {
          const basicData = managedEmployeesMap[uid] || {};
          // Usar permisos del mapa como fallback si el perfil no existe
          const fallbackPermissions = basicData.permissions || {};

          return {
            id: uid,
            email: basicData.email || '???',
            firstName: basicData.firstName,
            lastName: basicData.lastName,
            status: basicData.status || 'unknown',
            role: 'employee (Perfil Faltante)',
            permissions: fallbackPermissions, // Usar fallback
          };
        }
      } catch (error) {
        const basicData = managedEmployeesMap[uid] || {};
        const fallbackPermissions = basicData.permissions || {};
        return {
          // Devolver info básica para no perderlo de vista
          id: uid,
          email: basicData.email || '???',
          firstName: basicData.firstName,
          lastName: basicData.lastName,
          status: basicData.status || 'error',
          role: 'employee (Error Carga)',
          permissions: fallbackPermissions,
        };
      }
    });

    const resolvedProfiles = await Promise.all(employeeProfilesPromises);
    currentEmployees = resolvedProfiles.filter((profile) => profile !== null); // Filtrar nulos

    // Renderizar la lista final
    renderEmployeeListHTML(currentEmployees);
  } catch (error) {
    if (listContainer)
      listContainer.innerHTML = `<p class="text-red-500 font-semibold">Error inesperado al cargar lista: ${error.message}</p>`;
    if (noEmployeesMessage) noEmployeesMessage.classList.add('hidden');
    currentEmployees = [];
    // Si el error es por permisos, asegurar que el usuario esté deslogueado visualmente
    if (error.code === 'permission-denied' && !auth.currentUser) {
      if (listContainer)
        listContainer.innerHTML = `<p class="text-orange-500">Sesión cerrada. Inicia sesión para ver los empleados.</p>`;
    }
  }
}

/**
 * Renderiza el HTML de la lista de empleados con un diseño moderno y compacto.
 * @param {Array} employees - Array de objetos de empleado.
 */
function renderEmployeeListHTML(employees) {
  const listContainer = document.getElementById('employees-list-container');
  const noEmployeesMessage = document.getElementById('no-employees-message');
  if (!listContainer || !noEmployeesMessage) {
    return;
  }

  employees.sort((a, b) => {
    const nameA =
      `${a.firstName || ''} ${a.lastName || ''}`.trim().toLowerCase() ||
      a.email?.toLowerCase() ||
      '';
    const nameB =
      `${b.firstName || ''} ${b.lastName || ''}`.trim().toLowerCase() ||
      b.email?.toLowerCase() ||
      '';
    return nameA.localeCompare(nameB);
  });

  const hasEmployees = employees.length > 0;
  noEmployeesMessage.classList.toggle('hidden', hasEmployees);
  listContainer.classList.toggle('hidden', !hasEmployees);

  if (hasEmployees) {
    listContainer.innerHTML = employees
      .map((emp) => {
        const emailDisplay = emp.email || '???';
        let displayName = `${emp.firstName || ''} ${emp.lastName || ''}`.trim() || emailDisplay;

        const roleText =
          emp.role === 'admin'
            ? 'Administrador'
            : (emp.role || 'Rol Desconocido')
                .replace('(Perfil Faltante)', ' (Error)')
                .replace('(Error Carga)', ' (Error)');
        const roleColor =
          emp.role === 'admin' ? 'text-blue-600 bg-blue-100' : 'text-green-700 bg-green-100';
        const roleIcon = emp.role === 'admin' ? 'fas fa-shield-alt' : 'fas fa-briefcase';

        const isDisabled = emp.status === 'disabled';
        const statusText = isDisabled ? 'Deshabilitado' : 'Habilitado';
        const statusClass = isDisabled ? 'text-red-600 bg-red-100' : 'text-green-600 bg-green-100';
        const statusIcon = isDisabled ? 'fas fa-lock' : 'fas fa-check-circle';

        const isAdminButtonsVisible = emp.role?.startsWith('employee');

        const rowClasses = `bg-white p-4 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center border border-gray-200 shadow-md transition duration-200 hover:shadow-lg ${
          isDisabled ? 'opacity-70 bg-gray-50 border-red-300' : 'hover:border-green-300'
        }`;

        // Generar HTML para los checkboxes de permisos
        const permissionsHtml = PERMISSIONS_LIST.map((p) => {
          const isChecked = emp.permissions ? !!emp.permissions[p.key] : false;
          return `
                <div class="flex items-center space-x-1 whitespace-nowrap" title="Permiso para ${
                  p.label
                }">
                    <input type="checkbox" id="perm-${emp.id}-${p.key}" 
                           class="permission-checkbox form-checkbox h-4 w-4 text-green-600 border-gray-300 rounded focus:ring-green-500 cursor-pointer"
                           data-employee-id="${emp.id}" 
                           data-permission-key="${p.key}" 
                           ${isChecked ? 'checked' : ''}
                           ${!isAdminButtonsVisible ? 'disabled' : ''}>
                    <label for="perm-${emp.id}-${
            p.key
          }" class="text-xs text-gray-700 font-medium cursor-pointer flex items-center">
                        <i class="fas ${p.icon} mr-1 text-green-500"></i> ${p.label}
                    </label>
                </div>
            `;
        }).join('');

        return `
          <div class="${rowClasses}" data-employee-id="${emp.id}">
            <div class="mb-2 sm:mb-0 min-w-0 mr-4 flex-grow">
              <p class="font-bold text-lg text-gray-800 truncate" title="${escapeHTML(
                displayName
              )}">${escapeHTML(displayName)}</p>
              <p class="text-sm text-gray-500 truncate">${escapeHTML(emailDisplay)}</p>
              
              <div class="flex flex-col gap-3 mt-3">
                <div class="flex flex-wrap gap-2">
                  <span class="inline-flex items-center px-3 py-1 text-xs font-semibold rounded-full ${roleColor}">
                    <i class="${roleIcon} mr-1"></i> ${roleText}
                  </span>
                  <span class="inline-flex items-center px-3 py-1 text-xs font-semibold rounded-full ${statusClass}">
                    <i class="${statusIcon} mr-1"></i> ${statusText}
                  </span>
                </div>

                <div class="flex flex-wrap gap-x-4 gap-y-2 p-2 border border-gray-100 rounded-lg bg-gray-50">
                    ${permissionsHtml}
                </div>
              </div>

            </div>
            
            <div class="flex items-center gap-2 w-full sm:w-auto justify-end flex-shrink-0 mt-3 sm:mt-0">
              ${
                isAdminButtonsVisible
                  ? `
                      ${
                        !isDisabled
                          ? `<button class="disable-employee-btn btn-secondary text-xs py-2 px-4 whitespace-nowrap" data-employee-id="${emp.id}" title="Deshabilitar Acceso"><i class="fas fa-user-lock"></i> Desh.</button>`
                          : `<button class="enable-employee-btn btn-success text-xs py-2 px-4 whitespace-nowrap" data-employee-id="${emp.id}" title="Habilitar Acceso"><i class="fas fa-user-check"></i> Hab.</button>`
                      }
                      <button class="delete-employee-btn btn-danger text-xs py-2 px-4 whitespace-nowrap" data-employee-id="${
                        emp.id
                      }" data-employee-email="${escapeHTML(
                      emailDisplay
                    )}" title="Eliminar Perfil"><i class="fas fa-trash-alt"></i> Elim.</button>
                    `
                  : `<span class="text-sm font-bold ${
                      emp.role === 'admin' ? 'text-blue-600' : 'text-gray-600'
                    } uppercase px-3 py-2 border rounded-full">${roleText}</span>`
              }
            </div>
          </div>`;
      })
      .join('');
    reAddButtonListeners(listContainer);
  } else {
    listContainer.innerHTML = '';
  }
}

/**
 * Re-añade listeners a botones Y checkboxes de permisos.
 */
function reAddButtonListeners(container) {
  if (!container) return;
  // Deshabilitar
  container.querySelectorAll('.disable-employee-btn').forEach((btn) => {
    const clonedBtn = btn.cloneNode(true);
    btn.replaceWith(clonedBtn);
    clonedBtn.addEventListener('click', () => {
      const id = clonedBtn.dataset.employeeId;
      if (id) disableEmployee(id);
      else console.error('Btn disable sin ID');
    });
  });
  // Habilitar
  container.querySelectorAll('.enable-employee-btn').forEach((btn) => {
    const clonedBtn = btn.cloneNode(true);
    btn.replaceWith(clonedBtn);
    clonedBtn.addEventListener('click', () => {
      const id = clonedBtn.dataset.employeeId;
      if (id) enableEmployee(id);
      else console.error('Btn enable sin ID');
    });
  });
  // Eliminar
  container.querySelectorAll('.delete-employee-btn').forEach((btn) => {
    const clonedBtn = btn.cloneNode(true);
    btn.replaceWith(clonedBtn);
    clonedBtn.addEventListener('click', () => {
      const id = clonedBtn.dataset.employeeId;
      const email = clonedBtn.dataset.employeeEmail;
      if (id && email) deleteEmployee(id, email);
      else console.error('Btn delete sin ID/Email');
    });
  });

  // AÑADIDO: Listener para los Checkboxes de Permisos
  container.querySelectorAll('.permission-checkbox').forEach((checkbox) => {
    // Clona y reemplaza para asegurar que no haya duplicados de listeners
    const clonedCheckbox = checkbox.cloneNode(true);
    checkbox.replaceWith(clonedCheckbox);

    clonedCheckbox.addEventListener('change', (event) => {
      const employeeId = event.target.dataset.employeeId;
      const permissionKey = event.target.dataset.permissionKey;
      const isEnabled = event.target.checked;
      handlePermissionToggle(employeeId, permissionKey, isEnabled);
    });
  });
}

/**
 * ========================================================================
 * FUNCIÓN PARA CAMBIAR PERMISOS DEL EMPLEADO (CORREGIDA PARA FALLOS LOCALES)
 * ========================================================================
 */
async function handlePermissionToggle(employeeId, permissionKey, isEnabled) {
  if (!employeeId || !permissionKey) return;
  setGlobalLoading(true);

  const adminUid = auth.currentUser?.uid;
  if (!adminUid) {
    showModal('Error: Sesión admin perdida. Recarga la página.', 'Error');
    setGlobalLoading(false);
    return;
  }

  let targetEmployee = currentEmployees.find((emp) => emp.id === employeeId);
  const permissionLabel =
    PERMISSIONS_LIST.find((p) => p.key === permissionKey)?.label || permissionKey;

  // Lógica de recuperación: si no se encuentra localmente, recargar la lista
  if (!targetEmployee) {
    // Recargar la lista de empleados para sincronizar
    await loadAndRenderEmployeesList(adminUid);

    // Reintentar la búsqueda local
    targetEmployee = currentEmployees.find((emp) => emp.id === employeeId);

    if (!targetEmployee) {
      // Si sigue fallando después de recargar, muestra el error de la imagen
      showModal(
        `Error: Empleado ${employeeId} no encontrado localmente. Vuelve a intentar o recarga la página.`,
        'Error Crítico'
      );
      setGlobalLoading(false);
      return;
    }
  }

  try {
    const batch = writeBatch(db);

    // 1. Actualizar el perfil del empleado
    const employeeProfileRef = doc(db, `users/${employeeId}/profile/main`);
    batch.update(employeeProfileRef, {
      [`permissions.${permissionKey}`]: isEnabled,
    });

    // 2. Actualizar el mapa del administrador
    const adminProfileRef = doc(db, 'users', adminUid, 'profile', 'main');
    batch.update(adminProfileRef, {
      [`managedEmployees.${employeeId}.permissions.${permissionKey}`]: isEnabled,
    });

    await batch.commit();

    // Actualizar UI local
    targetEmployee.permissions = targetEmployee.permissions || {};
    targetEmployee.permissions[permissionKey] = isEnabled;

    const action = isEnabled ? 'habilitado' : 'deshabilitado';
    showModal(
      `Permiso '${permissionLabel}' ${action} para ${targetEmployee.email || employeeId}.`,
      'Permisos Actualizados',
      'success'
    );
  } catch (error) {
    // Si falla, revertir el estado del checkbox en la UI
    const checkbox = document.querySelector(
      `[data-employee-id="${employeeId}"][data-permission-key="${permissionKey}"]`
    );
    if (checkbox) checkbox.checked = !isEnabled;

    showModal(
      `Error al actualizar permiso: ${error.message}. Inténtalo de nuevo.`,
      'Error de Firestore'
    );
  } finally {
    setGlobalLoading(false);
  }
}

// --- FUNCIONES DE ACCIÓN (con mejoras en manejo de errores y actualización local) ---

export async function disableEmployee(employeeId) {
  if (!employeeId) return;
  const employee = currentEmployees.find((emp) => emp.id === employeeId);
  if (!employee || !employee.role?.startsWith('employee')) {
    showModal(`Acción no permitida (${employeeId}).`, 'Error');
    return;
  }
  const employeeIdentifier = employee.email || employeeId;

  openConfirmModal(
    `¿Deshabilitar a <strong>${escapeHTML(employeeIdentifier)}</strong>? Esto impedirá su acceso.`,
    async () => {
      setGlobalLoading(true);
      const adminUid = auth.currentUser?.uid; // Re-chequear admin actual
      if (!adminUid) {
        showModal('Error: Sesión admin perdida.', 'Error');
        setGlobalLoading(false);
        return;
      }
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, `users/${employeeId}/profile/main`), { status: 'disabled' });
        batch.update(doc(db, 'users', adminUid, 'profile', 'main'), {
          [`managedEmployees.${employeeId}.status`]: 'disabled',
        });
        await batch.commit();
        showModal(`${employeeIdentifier} deshabilitado.`, 'Éxito');
        // Actualizar UI local
        const target = currentEmployees.find((e) => e.id === employeeId);
        if (target) target.status = 'disabled';
        renderEmployeeListHTML(currentEmployees);
      } catch (error) {
        showModal(`Error: ${error.message}`, 'Error');
      } finally {
        setGlobalLoading(false);
      }
    },
    'Confirmar Deshabilitación'
  );
}

export async function enableEmployee(employeeId) {
  if (!employeeId) return;
  const employee = currentEmployees.find((emp) => emp.id === employeeId);
  if (!employee || !employee.role?.startsWith('employee')) {
    showModal(`Acción no permitida (${employeeId}).`, 'Error');
    return;
  }
  const employeeIdentifier = employee.email || employeeId;

  openConfirmModal(
    `¿Habilitar a <strong>${escapeHTML(employeeIdentifier)}</strong>?`,
    async () => {
      setGlobalLoading(true);
      const adminUid = auth.currentUser?.uid;
      if (!adminUid) {
        showModal('Error: Sesión admin perdida.', 'Error');
        setGlobalLoading(false);
        return;
      }
      try {
        const batch = writeBatch(db);
        batch.update(doc(db, `users/${employeeId}/profile/main`), { status: 'enabled' });
        batch.update(doc(db, 'users', adminUid, 'profile', 'main'), {
          [`managedEmployees.${employeeId}.status`]: 'enabled',
        });
        await batch.commit();
        showModal(`${employeeIdentifier} habilitado.`, 'Éxito');
        // Actualizar UI local
        const target = currentEmployees.find((e) => e.id === employeeId);
        if (target) target.status = 'enabled';
        renderEmployeeListHTML(currentEmployees);
      } catch (error) {
        showModal(`Error: ${error.message}`, 'Error');
      } finally {
        setGlobalLoading(false);
      }
    },
    'Confirmar Habilitación'
  );
}

export async function deleteEmployee(employeeId, employeeEmail) {
  if (!employeeId || !employeeEmail) return;
  const employee = currentEmployees.find((emp) => emp.id === employeeId);
  if (!employee || !employee.role?.startsWith('employee')) {
    showModal(`Acción no permitida (${employeeId}).`, 'Error');
    return;
  }

  openConfirmModal(
    `<strong>¿Eliminar datos de ${escapeHTML(
      employeeEmail
    )}?</strong><br><br><u>NO</u> borra su cuenta de Auth.<br>Irreversible.`,
    async () => {
      setGlobalLoading(true);
      const adminUid = auth.currentUser?.uid;
      if (!adminUid) {
        showModal('Error: Sesión admin perdida.', 'Error');
        setGlobalLoading(false);
        return;
      }
      const batch = writeBatch(db);
      try {
        batch.delete(doc(db, `users/${employeeId}/profile/main`));
        batch.delete(doc(db, `users/${employeeId}/config/dataSource`));
        // Intentar borrar del mapa, no es crítico si falla (ej. si perfil admin no existe)
        try {
          const adminProfileRef = doc(db, 'users', adminUid, 'profile', 'main');
          const adminSnap = await getDoc(adminProfileRef);
          if (adminSnap.exists()) {
            batch.update(adminProfileRef, { [`managedEmployees.${employeeId}`]: deleteField() });
          } else {
          }
        } catch (mapError) {}

        await batch.commit();
        // Actualizar UI local
        currentEmployees = currentEmployees.filter((emp) => emp.id !== employeeId);
        renderEmployeeListHTML(currentEmployees);
        showModal(`Datos de ${employeeEmail} eliminados de iFlow.`, 'Éxito', 'success');
      } catch (error) {
        showModal(`Error: ${error.message}`, 'Error');
      } finally {
        setGlobalLoading(false);
      }
    },
    'Confirmar Eliminación de Datos'
  );
}
