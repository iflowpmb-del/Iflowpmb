import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  GoogleAuthProvider,
  signInWithPopup,
  sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import {
  doc,
  getDoc,
  writeBatch,
  setDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
// Asegúrate que la ruta a tu config de Firebase sea correcta
import { auth, db } from './firebase-config.js'; // Importar auth y db inicializados
// Ajusta rutas si es necesario
import {
  setState,
  resetState,
  clearFirebaseListeners,
  DEFAULT_CATEGORIES,
  appState,
} from './state.js';
import { loadAllData } from './api.js'; // Función que carga los datos principales
import { showModal } from './ui/modales.js';
import { setGlobalLoading } from './events.js'; // Para manejar loading global

// Función auxiliar para mostrar errores de autenticación
function showAuthError(message) {
  showModal(message, 'Error de Autenticación');
}

/**
 * Verifica el estado de la suscripción directamente en Firestore.
 * @param {string} userIdToCheck El UID del usuario CUYA suscripción queremos verificar (normalmente el admin).
 * @returns {Promise<boolean>} True si la suscripción está activa, false en caso contrario.
 */
async function checkSubscription(userIdToCheck) {
  console.log(`[Auth] Verificando suscripción Firestore para UID: ${userIdToCheck}`);
  if (!userIdToCheck) {
    console.error('[Auth] checkSubscription llamado sin userIdToCheck.');
    return false;
  }
  try {
    const profileRef = doc(db, `users/${userIdToCheck}/profile/main`);
    const profileDoc = await getDoc(profileRef);

    if (profileDoc.exists()) {
      const profileData = profileDoc.data();
      if (profileData.subscriptionStatus === 'active') {
        console.log(`[Auth] Suscripción activa encontrada en Firestore para ${userIdToCheck}.`);
        return true;
      } else {
        console.log(
          `[Auth] Suscripción NO activa en Firestore para ${userIdToCheck} (status: ${
            profileData.subscriptionStatus || 'no definido'
          }).`
        );
        return false;
      }
    } else {
      console.warn(`[Auth] Perfil no encontrado para ${userIdToCheck} durante checkSubscription.`);
      return false; // Si no hay perfil, no hay suscripción
    }
  } catch (error) {
    console.error(`[Auth] Error severo en checkSubscription para ${userIdToCheck}:`, error);
    return false; // Asumir no activa en caso de error
  }
}

// Muestra el modal de suscripción
function showSubscriptionPrompt(userId) {
  const modalContent = `<h3 class="text-xl font-bold mb-4">Acceso Restringido</h3><p>Necesitas una suscripción activa.</p><p class="mt-2">Puedes suscribirte haciendo clic abajo.</p>`;
  const footer = `<button id="modal-logout-btn" class="btn-secondary px-4 py-2 close-modal-btn">Cerrar Sesión</button><button id="modal-pay-btn" class="btn-primary px-4 py-2">Pagar Suscripción</button>`;
  showModal(modalContent, 'Suscripción Requerida', footer);
  const modalContainer = document.getElementById('modal-container');
  if (modalContainer) {
    modalContainer.removeEventListener('click', handleSubscriptionModalClick); // Limpiar listener
    modalContainer.addEventListener('click', handleSubscriptionModalClick); // Añadir listener
  }
}

// Handler para botones del modal de suscripción
function handleSubscriptionModalClick(event) {
  if (event.target.id === 'modal-logout-btn') {
    signOut(auth);
  } else if (event.target.id === 'modal-pay-btn') {
    const subscriptionUrl =
      'https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_plan_id=7685da0fece444b88083185c7cd69d53';
    window.location.href = subscriptionUrl;
  }
}

// Crea el perfil de admin y los datos iniciales para un usuario nuevo (email o Google)
async function createAdminProfile(user, email) {
  const batch = writeBatch(db);
  const profileRef = doc(db, `users/${user.uid}/profile/main`);
  batch.set(profileRef, {
    // Datos iniciales del admin
    businessName: 'Mi Negocio',
    subscriptionStatus: 'none',
    email: email,
    role: 'admin',
    adminId: user.uid,
    dolarOffset: 0,
    marketRate: 1000,
    marketBuyRate: 1000,
    status: 'enabled',
    createdAt: serverTimestamp(),
  });
  const capitalRef = doc(db, `users/${user.uid}/capital`, 'summary');
  batch.set(capitalRef, { ars: 0, usd: 0, usdt: 0, mp: 0, clientDebt: 0, debt: 0 });
  DEFAULT_CATEGORIES.forEach((category) => {
    const { id, ...data } = category;
    batch.set(doc(db, `users/${user.uid}/categories`, id), data);
  });
  await batch.commit();
}

// Mientras se completa el alta de un usuario nuevo con Google, onAuthStateChanged espera
// a que termine para no encontrar un perfil inexistente.
let pendingProfileSetup = null;

// Registro / inicio de sesión con Google (si es la primera vez, crea el perfil de admin)
export async function handleGoogleAuth() {
  let release;
  pendingProfileSetup = new Promise((resolve) => {
    release = resolve;
  });
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const { user } = await signInWithPopup(auth, provider);
    const profileSnap = await getDoc(doc(db, `users/${user.uid}/profile/main`));
    if (!profileSnap.exists()) {
      await createAdminProfile(user, user.email);
      console.log('[Auth] Registro con Google OK:', user.email);
    } else {
      console.log('[Auth] Login con Google OK:', user.email);
    }
  } catch (error) {
    console.error('[Auth] Error Google:', error);
    if (
      error.code !== 'auth/popup-closed-by-user' &&
      error.code !== 'auth/cancelled-popup-request'
    ) {
      let msg = 'No se pudo continuar con Google.';
      if (error.code === 'auth/popup-blocked')
        msg = 'El navegador bloqueó la ventana de Google. Permite los pop-ups e intenta de nuevo.';
      else if (error.code === 'auth/account-exists-with-different-credential')
        msg = 'Ya existe una cuenta con ese email. Inicia sesión con tu contraseña.';
      else if (error.code === 'auth/operation-not-allowed')
        msg = 'El acceso con Google aún no está habilitado.';
      else if (error.code === 'auth/unauthorized-domain')
        msg = 'Este dominio no está autorizado para iniciar sesión con Google.';
      showAuthError(msg);
    }
  } finally {
    release();
    pendingProfileSetup = null;
  }
}

// Función de registro (crea admin por defecto)
export async function handleRegistration(email, password) {
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    await createAdminProfile(userCredential.user, email);
    console.log('[Auth] Registro OK:', email);
  } catch (error) {
    console.error('[Auth] Error registro:', error); /* ... (manejo de errores) ... */
    let msg = 'Error en registro.';
    if (error.code === 'auth/email-already-in-use') msg = 'Email ya en uso.';
    else if (error.code === 'auth/weak-password') msg = 'Contraseña débil (mín. 6 chars).';
    else if (error.code === 'auth/invalid-email') msg = 'Email inválido.';
    showAuthError(msg);
    throw error;
  }
}

// Recuperar contraseña: envía el mail de restablecimiento al correo indicado
export async function handlePasswordReset(email) {
  const cleanEmail = (email || '').trim();
  if (!cleanEmail || !/^\S+@\S+\.\S+$/.test(cleanEmail)) {
    showAuthError('Escribe tu correo electrónico en el campo de arriba y vuelve a tocar "¿Olvidaste tu contraseña?".');
    return;
  }
  try {
    auth.languageCode = 'es';
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (error) {
    console.error('[Auth] Error recuperar contraseña:', error);
    if (error.code === 'auth/too-many-requests') {
      showAuthError('Demasiados intentos. Espera unos minutos e intenta de nuevo.');
      return;
    }
    if (error.code === 'auth/invalid-email') {
      showAuthError('Formato de correo inválido.');
      return;
    }
    // Para otros errores (p. ej. email inexistente) no se revela si la cuenta existe.
  }
  showModal(
    `Si <b>${cleanEmail.replace(/[<>&"]/g, '')}</b> tiene una cuenta, te enviamos un correo con un enlace para crear una nueva contraseña. Revisa también la carpeta de spam. Si te registraste con Google, ingresa con el botón "Continuar con Google".`,
    'Revisa tu correo'
  );
}

// Función de login
export async function handleLogin(email, password) {
  console.log('[Auth] Iniciando login:', email);
  try {
    await signInWithEmailAndPassword(auth, email, password);
    console.log('[Auth] Login OK:', email);
  } catch (error) {
    console.error('[Auth] Error login:', error); /* ... (manejo de errores) ... */
    let msg = 'Correo o contraseña incorrectos.';
    if (error.code === 'auth/invalid-email') msg = 'Formato de correo inválido.';
    else if (error.code === 'auth/invalid-credential') msg = 'Credenciales inválidas.';
    showAuthError(msg);
    throw error;
  }
}

// ===> FUNCIÓN PRINCIPAL DE AUTENTICACIÓN <===
export function initializeAuth() {
  const authContainer = document.getElementById('auth-container');
  const appContainer = document.getElementById('app-container');
  const initialLoadingContainer = document.getElementById('initial-loading-container');

  onAuthStateChanged(auth, async (user) => {
    if (pendingProfileSetup) await pendingProfileSetup; // Esperar alta de perfil (Google)
    initialLoadingContainer?.classList.add('hidden'); // Ocultar loading inicial siempre

    if (user) {
      // --- Usuario Logueado ---
      console.log('[Auth] Usuario detectado:', user.uid);
      setGlobalLoading(true); // <<<<<<< PONER LOADING GLOBAL AL INICIO >>>>>>>
      let userProfileData = null,
        userRole = null,
        userAdminId = null,
        userIdToCheckSubscription = null;
      let loginSuccessful = false; // Flag para controlar el finally

      try {
        // 1. Obtener Perfil
        const profileRef = doc(db, `users/${user.uid}/profile/main`);
        const profileDoc = await getDoc(profileRef);

        if (!profileDoc.exists()) throw new Error('Perfil no encontrado.'); // Error si no hay perfil

        userProfileData = profileDoc.data();
        console.log('[Auth] Perfil encontrado:', userProfileData);

        // 2. Determinar Rol y AdminId (Validando)
        userRole = userProfileData.role;
        userAdminId = userProfileData.adminId;

        if (userRole === 'admin') {
          if (!userAdminId || userAdminId !== user.uid) userAdminId = user.uid; // Corregir si es necesario
          userIdToCheckSubscription = user.uid;
        } else if (userRole === 'employee') {
          if (!userAdminId) throw new Error('Empleado sin adminId.'); // Error si falta adminId
          userIdToCheckSubscription = userAdminId;
        } else {
          throw new Error(`Rol desconocido ('${userRole}')`); // Error si rol inválido
        }
        console.log(
          `[Auth] Rol: ${userRole}, AdminID: ${userAdminId}, Verificando Sub de: ${userIdToCheckSubscription}`
        );

        // 3. Verificar Suscripción
        const hasActiveSubscription = await checkSubscription(userIdToCheckSubscription);

        // 4. Decidir Acceso
        if (hasActiveSubscription) {
          console.log('[Auth] Acceso CONCEDIDO.');
          authContainer?.classList.add('hidden');
          appContainer?.classList.remove('hidden');

          // Establecer estado global (ANTES de loadAllData)
          setState({
            user: { uid: user.uid, email: user.email },
            profile: userProfileData,
            role: userRole,
            adminId: userAdminId,
            isDataLoading: true, // Marcar para cargar
          });

          // 5. Cargar datos
          console.log(`[Auth] ===> Llamando a loadAllData(${userAdminId})...`);
          await loadAllData(userAdminId); // Pasar ID explícitamente
          console.log('[Auth] ===> loadAllData() completado (aparentemente).');
          // *** CORRECCIÓN CLAVE ***
          // Asegurarse de quitar isDataLoading DESPUÉS de que loadAllData termine,
          // incluso si loadAllData también lo intenta.
          setState({ isDataLoading: false });
          loginSuccessful = true; // Marcar éxito para el finally
        } else {
          // Suscripción NO activa
          console.warn('[Auth] Acceso DENEGADO: Suscripción inactiva.');
          authContainer?.classList.add('hidden');
          appContainer?.classList.add('hidden');
          showSubscriptionPrompt(user.uid);
          clearFirebaseListeners();
          resetState({
            user: { uid: user.uid, email: user.email },
            role: userRole,
            adminId: userAdminId,
          });
          // No marcamos loginSuccessful = true;
        }
      } catch (error) {
        // Captura errores de getDoc, validación de rol/adminId, checkSubscription, loadAllData
        console.error('[Auth] Error grave durante login/verificación:', error);
        showAuthError(`Error al verificar cuenta: ${error.message}`);
        signOut(auth); // Desloguear en caso de error grave
        // Estado ya reseteado por el signOut si ocurre
      } finally {
        // Quitar loading global SIEMPRE al final de todo el proceso de login/verificación
        // (o si falló y se deslogueó)
        setGlobalLoading(false); // <<<<<<<<<<<<< ASEGURAR QUITAR LOADING AQUÍ >>>>>>>>>>>>
        console.log('[Auth] Fin del proceso onAuthStateChanged para usuario logueado.');
      }
    } else {
      // --- No hay usuario logueado ---
      console.log('[Auth] No hay usuario logueado.');
      authContainer?.classList.remove('hidden');
      appContainer?.classList.add('hidden');
      clearFirebaseListeners();
      resetState();
      document.getElementById('modal-container').innerHTML = '';
      setGlobalLoading(false); // Asegurar quitar loading al desloguear
    }
  });
}

// Función para cambiar contraseña
export function openChangePasswordModal() {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) return;
  const currentPassword = prompt('Contraseña ACTUAL:');
  if (!currentPassword) return;
  const newPassword = prompt('NUEVA contraseña (mín. 6):');
  if (!newPassword || newPassword.length < 6) {
    showModal('Nueva: mín. 6 caracteres.', 'Error');
    return;
  }
  const confirmPassword = prompt('Confirma NUEVA:');
  if (newPassword !== confirmPassword) {
    showModal('Las nuevas no coinciden.', 'Error');
    return;
  }

  setGlobalLoading(true); // Poner loading
  const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
  reauthenticateWithCredential(currentUser, credential)
    .then(() => {
      console.log('[Auth] Reautenticación OK.');
      return updatePassword(currentUser, newPassword);
    })
    .then(() => {
      console.log('[Auth] Contraseña actualizada OK.');
      showModal('Contraseña actualizada.', 'Éxito');
    })
    .catch((error) => {
      console.error('[Auth] Error cambiar contraseña:', error); /* ... (manejo errores) ... */
      let msg = `Error: ${error.message}`;
      if (error.code === 'auth/wrong-password' || error.code === 'auth/invalid-credential')
        msg = 'Contraseña actual incorrecta.';
      else if (error.code === 'auth/weak-password') msg = 'Nueva contraseña débil.';
      showAuthError(msg);
    })
    .finally(() => {
      setGlobalLoading(false);
    }); // Quitar loading SIEMPRE
}
