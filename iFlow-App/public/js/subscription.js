// =================================================================================
// SUSCRIPCIÓN: prueba gratis de 7 días + pago con Mercado Pago (vía Cloud Functions)
// =================================================================================
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-functions.js';
import { functions } from './firebase-config.js';
import { showModal } from './ui/modales.js';

const call = (name) => httpsCallable(functions, name);
const DAY_MS = 24 * 60 * 60 * 1000;

// Estados desde los que corresponde iniciar la prueba gratis (usuarios nuevos o anteriores a este sistema).
const TRIAL_PENDING = [undefined, null, 'none', 'pending_trial_setup', 'pending_payment_validation'];

function toMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  if (typeof ts === 'number') return ts;
  return null;
}

/**
 * Decide si el perfil (del admin) tiene acceso.
 * @returns {{allowed:boolean, kind:'active'|'trial'|'expired'|'cancelled'|'paused'|'none', daysLeft?:number}}
 */
export function getAccess(profile) {
  const status = profile?.subscriptionStatus;
  if (status === 'active' || status === 'paid') return { allowed: true, kind: 'active' };
  if (status === 'trial') {
    const endsAt = toMillis(profile.trialEndsAt);
    if (endsAt && endsAt > Date.now()) {
      return { allowed: true, kind: 'trial', daysLeft: Math.max(1, Math.ceil((endsAt - Date.now()) / DAY_MS)) };
    }
    return { allowed: false, kind: 'expired' };
  }
  if (status === 'cancelled' || status === 'paused' || status === 'expired') {
    return { allowed: false, kind: status };
  }
  return { allowed: false, kind: 'none' };
}

/** Inicia la prueba si el admin todavía no la tiene. Devuelve true si cambió algo. */
export async function ensureTrial(profile) {
  if (!TRIAL_PENDING.includes(profile?.subscriptionStatus) || profile?.trialEndsAt) return false;
  try {
    await call('startTrial')();
    return true;
  } catch (error) {
    console.error('[Subscription] No se pudo iniciar la prueba:', error);
    return false;
  }
}

/** Crea la suscripción en Mercado Pago y redirige al checkout. */
export async function startCheckout(button) {
  const original = button?.textContent;
  if (button) {
    button.disabled = true;
    button.textContent = 'Abriendo Mercado Pago...';
  }
  try {
    const { data } = await call('createSubscription')();
    if (!data?.checkout_url) throw new Error('Sin link de pago');
    window.location.href = data.checkout_url;
  } catch (error) {
    console.error('[Subscription] Error al crear el pago:', error);
    showModal(
      'No pudimos abrir el pago en este momento. Intenta de nuevo en unos minutos.',
      'Error de pago'
    );
    if (button) {
      button.disabled = false;
      button.textContent = original;
    }
  }
}

/** Respaldo: si hay una suscripción iniciada que aún no figura activa, la verifica con Mercado Pago. */
export async function syncIfPending(profile) {
  if (!profile?.mp_preapprovalId || profile.subscriptionStatus === 'active') return null;
  try {
    const { data } = await call('syncSubscription')();
    return data?.status || null;
  } catch (error) {
    console.warn('[Subscription] No se pudo verificar la suscripción pendiente:', error);
    return null;
  }
}

/** Al volver de Mercado Pago (?mp=return): verifica el estado del pago. Devuelve el estado o null. */
export async function syncAfterCheckout() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('mp') !== 'return') return null;
  window.history.replaceState({}, '', window.location.pathname);
  try {
    const { data } = await call('syncSubscription')();
    return data?.status || null;
  } catch (error) {
    console.error('[Subscription] No se pudo verificar el pago:', error);
    return null;
  }
}

/** Banner fijo con los días de prueba que quedan. */
export function renderTrialBanner(access) {
  document.getElementById('trial-banner')?.remove();
  if (!access || access.kind !== 'trial') return;
  const days = access.daysLeft;
  const banner = document.createElement('div');
  banner.id = 'trial-banner';
  banner.className =
    'fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 bg-gray-900 text-white text-sm rounded-full pl-5 pr-2 py-2 shadow-xl';
  banner.innerHTML = `
    <span><i class="fas fa-gift text-green-400 mr-2"></i>Prueba gratis: te ${days === 1 ? 'queda' : 'quedan'} <b>${days} ${days === 1 ? 'día' : 'días'}</b></span>
    <button type="button" id="subscribe-now-btn" class="bg-green-600 hover:bg-green-500 text-white font-semibold rounded-full px-4 py-1.5 transition-colors">Suscribirme</button>`;
  document.body.appendChild(banner);
}

export function removeTrialBanner() {
  document.getElementById('trial-banner')?.remove();
}

/** Pantalla cuando la prueba terminó o la suscripción no está activa. */
export function showPaywall(kind) {
  const texts = {
    expired: ['Tu prueba gratuita terminó', 'Gracias por probar iFlow Pro. Suscríbete para seguir usando todas las funciones; tus datos están guardados y te esperan.'],
    cancelled: ['Tu suscripción está cancelada', 'Vuelve a suscribirte para recuperar el acceso. Tus datos siguen guardados.'],
    paused: ['Tu suscripción está pausada', 'Reactívala desde Mercado Pago o suscríbete de nuevo para recuperar el acceso.'],
    none: ['Activa tu cuenta', 'Suscríbete para empezar a usar iFlow Pro.'],
  };
  const [title, text] = texts[kind] || texts.none;
  const content = `<h3 class="text-xl font-bold mb-3">${title}</h3><p class="text-gray-600">${text}</p>`;
  const footer = `<button id="logout-from-subscription-modal" class="btn-secondary px-4 py-2">Cerrar sesión</button><button id="subscribe-now-btn" class="btn-primary px-4 py-2">Suscribirme con Mercado Pago</button>`;
  showModal(content, 'iFlow Pro', footer);
}
