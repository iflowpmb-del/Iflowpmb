/**
 * iFlow Pro - Suscripciones (prueba de 7 días + Mercado Pago).
 * Reemplaza al servidor externo "Api-Mp" (Vercel).
 *
 * Funciones:
 *  - startTrial          (callable)  inicia la prueba gratis de 7 días (una sola vez por email).
 *  - createSubscription  (callable)  crea la suscripción en Mercado Pago y devuelve el link de pago.
 *  - syncSubscription    (callable)  consulta Mercado Pago y actualiza el estado del usuario.
 *  - mpWebhook           (HTTP)      recibe las notificaciones (IPN/webhook) de Mercado Pago.
 *
 * El token de Mercado Pago vive en Secret Manager (MP_ACCESS_TOKEN), nunca en el repo.
 */

const { setGlobalOptions } = require('firebase-functions/v2');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const admin = require('firebase-admin');
const crypto = require('crypto');

admin.initializeApp();
const db = admin.firestore();

setGlobalOptions({ maxInstances: 10, region: 'us-central1' });

// Las funciones de pago usan el secreto MP_ACCESS_TOKEN (Secret Manager).
const PAYMENTS = true;
const MP_ACCESS_TOKEN = PAYMENTS ? defineSecret('MP_ACCESS_TOKEN') : null;
// Clave secreta del webhook (panel de Mercado Pago > Webhooks): valida la firma de cada notificación.
const MP_WEBHOOK_SECRET = defineSecret('MP_WEBHOOK_SECRET');

const PROJECT_ID = 'iflowapp-94b0b';
const TRIAL_DAYS = 7;
const PRICE_USD = 25;
const APP_URL = `https://${PROJECT_ID}.web.app/app.html`;

// Estados de perfil desde los que se puede iniciar la prueba.
const TRIAL_ELIGIBLE = [undefined, null, 'none', 'pending_trial_setup', 'pending_payment_validation'];

const profileRef = (uid) => db.doc(`users/${uid}/profile/main`);

function emailKey(email) {
  return crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest('hex');
}

async function mpFetch(path, token, options = {}) {
  const res = await fetch(`https://api.mercadopago.com${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`Mercado Pago ${res.status}`);
    err.status = res.status;
    err.details = data;
    throw err;
  }
  return data;
}

// Traduce el estado de Mercado Pago al estado interno. null = no cambiar nada.
function mapMpStatus(mpStatus) {
  switch (mpStatus) {
    case 'authorized':
      return 'active';
    case 'paused':
      return 'paused';
    case 'cancelled':
      return 'cancelled';
    default:
      return null; // 'pending' u otros: todavía no hay cambios
  }
}

async function applyPreapproval(preapproval) {
  const uid = preapproval.external_reference;
  if (!uid) {
    logger.warn('Suscripción sin external_reference', { id: preapproval.id });
    return null;
  }
  const ref = profileRef(uid);
  const snap = await ref.get();
  if (!snap.exists) {
    logger.warn('Perfil inexistente para la suscripción', { uid, id: preapproval.id });
    return null;
  }
  const newStatus = mapMpStatus(preapproval.status);
  const update = {
    mp_preapprovalId: preapproval.id,
    lastSubscriptionCheck: admin.firestore.FieldValue.serverTimestamp(),
  };
  if (newStatus) update.subscriptionStatus = newStatus;
  await ref.update(update);
  logger.info('Suscripción actualizada', { uid, mpStatus: preapproval.status, newStatus });
  return newStatus || snap.data().subscriptionStatus || null;
}


// Valida la firma x-signature que Mercado Pago agrega a cada webhook (HMAC-SHA256).
function verifyMpSignature(req, secret) {
  const signature = req.get('x-signature');
  if (!signature || !secret) return false;
  const parts = {};
  signature.split(',').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) parts[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  });
  if (!parts.ts || !parts.v1) return false;

  let dataId = (req.query && req.query['data.id']) || (req.body && req.body.data && req.body.data.id);
  if (dataId !== undefined && dataId !== null) {
    dataId = String(dataId);
    if (/^[a-z0-9]+$/i.test(dataId)) dataId = dataId.toLowerCase();
  }
  const requestId = req.get('x-request-id');
  let manifest = '';
  if (dataId) manifest += `id:${dataId};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${parts.ts};`;

  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(parts.v1));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function requireAuth(request) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Debes iniciar sesión.');
  return request.auth;
}

// ---------------------------------------------------------------------------
// Prueba gratis de 7 días
// ---------------------------------------------------------------------------
exports.startTrial = onCall(async (request) => {
  const { uid, token } = requireAuth(request);
  const email = token.email;
  if (!email) throw new HttpsError('failed-precondition', 'La cuenta no tiene email.');

  const ref = profileRef(uid);
  const trialRef = db.doc(`_trials/${emailKey(email)}`);

  return db.runTransaction(async (tx) => {
    const [profileSnap, trialSnap] = await Promise.all([tx.get(ref), tx.get(trialRef)]);
    if (!profileSnap.exists) throw new HttpsError('not-found', 'Perfil no encontrado.');
    const profile = profileSnap.data();

    // Empleados heredan la suscripción del admin; no tienen prueba propia.
    if (profile.role !== 'admin') return { status: profile.subscriptionStatus || 'inherited' };

    // Ya tiene prueba o suscripción: devolver el estado actual sin tocar nada.
    if (profile.trialEndsAt || !TRIAL_ELIGIBLE.includes(profile.subscriptionStatus)) {
      return {
        status: profile.subscriptionStatus,
        trialEndsAt: profile.trialEndsAt ? profile.trialEndsAt.toMillis() : null,
      };
    }

    // El email ya usó una prueba (por ejemplo, borró su cuenta y se volvió a registrar).
    if (trialSnap.exists) {
      tx.update(ref, { subscriptionStatus: 'expired' });
      return { status: 'expired', trialEndsAt: null };
    }

    const now = admin.firestore.Timestamp.now();
    const endsAt = admin.firestore.Timestamp.fromMillis(
      now.toMillis() + TRIAL_DAYS * 24 * 60 * 60 * 1000
    );
    tx.update(ref, { subscriptionStatus: 'trial', trialStartedAt: now, trialEndsAt: endsAt });
    tx.set(trialRef, { uid, email: String(email).toLowerCase(), startedAt: now });
    logger.info('Prueba iniciada', { uid });
    return { status: 'trial', trialEndsAt: endsAt.toMillis() };
  });
});

// ---------------------------------------------------------------------------
// Crear suscripción en Mercado Pago
// ---------------------------------------------------------------------------
if (PAYMENTS) exports.createSubscription = onCall({ secrets: [MP_ACCESS_TOKEN] }, async (request) => {
  const { uid, token } = requireAuth(request);
  const email = token.email;

  const snap = await profileRef(uid).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Perfil no encontrado.');
  if (snap.data().role !== 'admin') {
    throw new HttpsError('permission-denied', 'Solo el administrador puede suscribirse.');
  }
  if (snap.data().subscriptionStatus === 'active') {
    throw new HttpsError('failed-precondition', 'Ya tienes una suscripción activa.');
  }

  try {
    // Precio en ARS según dólar blue (+5%), igual que el servidor anterior.
    const dolar = await fetch('https://dolarapi.com/v1/dolares/blue').then((r) => r.json());
    const amountArs = Math.ceil(PRICE_USD * dolar.venta * 1.05);

    const preapproval = await mpFetch('/preapproval', MP_ACCESS_TOKEN.value(), {
      method: 'POST',
      body: JSON.stringify({
        reason: 'Suscripción iFlow Pro',
        auto_recurring: {
          frequency: 1,
          frequency_type: 'months',
          transaction_amount: amountArs,
          currency_id: 'ARS',
        },
        back_url: `${APP_URL}?mp=return`,
        external_reference: uid,
        payer_email: email,
        status: 'pending', // suscripción sin plan: Mercado Pago devuelve el link de pago (init_point)
      }),
    });
    return { checkout_url: preapproval.init_point };
  } catch (error) {
    logger.error('Error creando suscripción', { status: error.status, details: error.details });
    throw new HttpsError('internal', 'No se pudo crear el link de pago. Intenta de nuevo.');
  }
});

// ---------------------------------------------------------------------------
// Sincronizar estado con Mercado Pago (al volver del checkout)
// ---------------------------------------------------------------------------
if (PAYMENTS) exports.syncSubscription = onCall({ secrets: [MP_ACCESS_TOKEN] }, async (request) => {
  const { uid } = requireAuth(request);
  const snap = await profileRef(uid).get();
  if (!snap.exists) throw new HttpsError('not-found', 'Perfil no encontrado.');
  const token = MP_ACCESS_TOKEN.value();

  try {
    let preapproval = null;
    const knownId = snap.data().mp_preapprovalId;
    if (knownId) {
      preapproval = await mpFetch(`/preapproval/${encodeURIComponent(knownId)}`, token);
    } else {
      const found = await mpFetch(
        `/preapproval/search?external_reference=${encodeURIComponent(uid)}&sort=date_created:desc&limit=1`,
        token
      );
      preapproval = (found.results || [])[0] || null;
    }
    if (!preapproval) return { status: snap.data().subscriptionStatus || 'none' };
    // La suscripción debe pertenecer a este usuario.
    if (preapproval.external_reference !== uid) {
      throw new HttpsError('permission-denied', 'La suscripción no pertenece a este usuario.');
    }
    const status = await applyPreapproval(preapproval);
    return { status, mpStatus: preapproval.status };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    logger.error('Error sincronizando suscripción', { status: error.status, details: error.details });
    throw new HttpsError('internal', 'No se pudo verificar el pago todavía.');
  }
});

// ---------------------------------------------------------------------------
// Webhook de Mercado Pago
// ---------------------------------------------------------------------------
if (PAYMENTS) exports.mpWebhook = onRequest({ secrets: [MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET] }, async (req, res) => {
  // Solo se aceptan notificaciones firmadas por Mercado Pago.
  if (!verifyMpSignature(req, MP_WEBHOOK_SECRET.value())) {
    logger.warn('Webhook rechazado: firma inválida o ausente');
    return res.status(401).send('Firma inválida');
  }
  const body = req.body || {};
  const query = req.query || {};
  const type = body.type || query.type || query.topic;
  const id = (body.data && body.data.id) || query['data.id'] || query.id;

  if (!['preapproval', 'subscription_preapproval'].includes(type) || !id) {
    // Otros tipos (payment, plan, etc.) no cambian el acceso.
    return res.status(200).send('OK (ignorado)');
  }

  try {
    // Se consulta siempre a Mercado Pago: no se confía en el contenido de la notificación.
    const preapproval = await mpFetch(
      `/preapproval/${encodeURIComponent(id)}`,
      MP_ACCESS_TOKEN.value()
    );
    await applyPreapproval(preapproval);
    return res.status(200).send('OK');
  } catch (error) {
    if (error.status === 404) {
      // La suscripción no existe (p. ej. notificación de prueba): no tiene sentido reintentar.
      logger.warn('Webhook para una suscripción inexistente', { id });
      return res.status(200).send('OK (suscripción no encontrada)');
    }
    logger.error('Error procesando webhook', { id, status: error.status, details: error.details });
    // 500 para que Mercado Pago reintente.
    return res.status(500).send('Error');
  }
});

const { recordOperation, access } = require('./operations');

exports.recordOperation = onCall(async request => {
  const { uid } = requireAuth(request);
  return recordOperation(db, uid, request.data);
});

// Sales-only staff can pick a device without downloading purchase costs.
exports.salesCatalog = onCall(async request => {
  const { uid } = requireAuth(request);
  return db.runTransaction(async tx => {
    const { business, can } = await access(tx, db, uid);
    if (!can('canAccessSales')) throw new HttpsError('permission-denied', 'Sin permiso de ventas.');
    const [stock, reservations] = await Promise.all(
      ['stock', 'reservations'].map(name => tx.get(business.collection(name)))
    );
    function device(item = {}) {
      const { model, category, attributes, serialNumber, suggestedSalePrice, quantity, status, revision } = item;
      return { model: model || '', category: category || '', attributes: attributes || {},
        serialNumber: serialNumber || '', financeFeePercent: item.financeFeePercent || 0,
        suggestedSalePrice: suggestedSalePrice || 0,
        quantity: quantity ?? 1, status: status || 'disponible', revision: revision || 0 };
    }
    return {
      stock: stock.docs.map(doc => ({ id: doc.id, ...device(doc.data()) })),
      reservations: reservations.docs.filter(doc => (doc.data().status || 'active') === 'active')
        .map(doc => {
          const row = doc.data();
          return { ...row, id: doc.id, createdAt: null, item: { ...device(row.item), id: row.itemId || row.item?.id || null } };
        }),
    };
  });
});
