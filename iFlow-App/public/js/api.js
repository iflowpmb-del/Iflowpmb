import { auth, db, functions } from './firebase-config.js';
import { signOut } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-functions.js';
import {
  collection,
  onSnapshot,
  doc,
  deleteDoc,
  addDoc,
  setDoc,
  updateDoc,
  getDocs,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
import {
  setState,
  addFirebaseListener,
  clearFirebaseListeners,
  appState,
  DEFAULT_CATEGORIES,
} from './state.js';
import { getAccess } from './subscription.js';

const submit = httpsCallable(functions, 'recordOperation');
const salesCatalog = httpsCallable(functions, 'salesCatalog');

function getUserId() {
  const id = appState.adminId;
  if (!id || !appState.user?.uid) throw new Error('Iniciá sesión nuevamente.');
  return id;
}

export function can(key) {
  return appState.role === 'admin' || appState.profile?.permissions?.[key] === true;
}

// Reuse the receipt on retries after a network interruption. Each completed
// submission gets its own ID, even when the next operation is identical.
const inFlight = new Map();
export async function recordOperation(type, data, key = type) {
  if (appState.isDataLoading || appState.syncError)
    throw new Error('Esperá que termine la sincronización.');
  const request = { type, ...data, rate: appState.exchangeRate };
  const actor = appState.user.uid;
  const owner = getUserId();
  const bytes = new TextEncoder().encode(JSON.stringify(request));
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('-');
  if (appState.user?.uid !== actor || appState.adminId !== owner) throw new Error('Cambió la sesión.');
  const storageKey = ['iflow', owner, actor, key, digest].join(':');
  if (inFlight.has(storageKey)) return inFlight.get(storageKey);
  const id = sessionStorage.getItem(storageKey) || crypto.randomUUID();
  sessionStorage.setItem(storageKey, id);
  const work = submit({ ...request, id })
    .then((result) => {
      sessionStorage.removeItem(storageKey);
      return result.data;
    })
    .catch((error) => {
      if (
        [
          'functions/failed-precondition',
          'functions/permission-denied',
          'functions/invalid-argument',
        ].includes(error.code)
      ) {
        sessionStorage.removeItem(storageKey);
      }
      throw error;
    })
    .finally(() => inFlight.delete(storageKey));
  inFlight.set(storageKey, work);
  return work;
}

async function marketPrices() {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 3000);
  try {
    const response = await fetch('https://dolarapi.com/v1/dolares/blue', { signal: abort.signal });
    if (!response.ok) return null;
    const { venta, compra } = await response.json();
    if (Number.isFinite(venta) && venta > 0 && Number.isFinite(compra) && compra > 0) {
      return { marketRate: venta, marketBuyRate: compra };
    }
  } catch (error) {
    console.warn('Se conserva la última cotización guardada.', error);
  } finally {
    clearTimeout(timeout);
  }
  return null;
}

function rows(snapshot) {
  return snapshot.docs
    .map((d) => ({ ...d.data(), id: d.id }))
    .filter((row) => !['reverted', 'archived'].includes(row.status));
}

const newest = (key) => (a, b) => (b[key]?.toMillis() || 0) - (a[key]?.toMillis() || 0);

export async function loadAllData(userId) {
  clearFirebaseListeners();
  setState({ isDataLoading: true, isInitialRender: true, syncError: false });
  const uid = appState.user.uid;
  const admin = appState.role === 'admin';
  const sales = can('canAccessSales');
  const capital = can('canAccessCapital');
  const reports = can('canAccessReports');
  const stock = can('canAccessStock');
  const root = 'users/' + userId + '/';
  const initial = [];
  let active = true;
  let catalogRequest = 0;
  const originalProfile = appState.profile;
  let business = {};
  let prices;
  const paymentListeners = new Map();
  addFirebaseListener(() => {
    active = false;
    for (const listener of paymentListeners.values()) listener.stop();
  });

  function fail(error) {
    if (!active) return;
    console.error('Error de sincronización', error);
    setState({ syncError: true, isDataLoading: true });
    const loader = document.getElementById('loading-container');
    if (loader)
      loader.innerHTML =
        '<p>No se pudieron sincronizar los datos.</p><button class="btn-primary p-3">Reintentar</button>';
    loader?.querySelector('button')?.addEventListener('click', () => location.reload());
  }

  function watch(ref, update) {
    initial.push(
      new Promise((resolve, reject) => {
        const error = (err) => {
          fail(err);
          reject(err);
        };
        addFirebaseListener(
          onSnapshot(
            ref,
            async (snapshot) => {
              if (!active) return;
              try {
                await update(snapshot);
                resolve();
              } catch (err) {
                error(err);
              }
            },
            error,
          ),
        );
        addFirebaseListener(resolve);
      }),
    );
  }

  function refreshProfile() {
    const profile = { ...business, ...prices };
    if (!admin)
      Object.assign(profile, {
        role: 'employee',
        permissions: originalProfile.permissions || {},
        status: originalProfile.status,
        adminId: userId,
        email: originalProfile.email,
      });
    const rate = (profile.marketRate || 0) + (profile.dolarOffset || 0);
    setState({ profile, exchangeRate: rate > 0 ? rate : 0, rateIsCurrent: !!prices });
  }

  if (!admin) {
    watch(doc(db, 'users/' + uid + '/profile/main'), (snapshot) => {
      const current = snapshot.data();
      if (
        !current ||
        current.status === 'disabled' ||
        current.adminId !== userId ||
        current.role !== 'employee' ||
        JSON.stringify(current.permissions) !== JSON.stringify(originalProfile.permissions)
      ) {
        return signOut(auth);
      }
    });
  }
  watch(doc(db, root + 'profile/main'), (snapshot) => {
    business = snapshot.data();
    if (!business || business.status === 'disabled' || !getAccess(business).allowed)
      return signOut(auth);
    refreshProfile();
  });
  if (capital) {
    watch(doc(db, root + 'capital/summary'), (snapshot) =>
      setState({
        capital: { ars: 0, usd: 0, usdt: 0, mp: 0, clientDebt: 0, debt: 0, ...snapshot.data() },
      }),
    );
  } else setState({ capital: {} });

  function watchPayments(name, records) {
    const key = name === 'sales' ? 'clientDebtPayments' : 'providerDebtPayments';
    const ids = new Set(records.map((row) => row.id));
    function publish() {
      const values = Array.from(paymentListeners.values()).filter((p) => p.key === key);
      setState({ [key]: values.flatMap((p) => p.rows) });
    }
    for (const [path, listener] of paymentListeners) {
      if (listener.key === key && !ids.has(listener.id)) {
        listener.stop();
        paymentListeners.delete(path);
      }
    }
    for (const row of records) {
      if (name === 'sales' && !row.debtSettled) continue;
      const path = root + name + '/' + row.id + '/payments';
      if (paymentListeners.has(path)) continue;
      const listener = { key, id: row.id, rows: [] };
      paymentListeners.set(path, listener);
      listener.stop = onSnapshot(
        collection(db, path),
        (snapshot) => {
          if (!active) return;
          listener.rows = rows(snapshot).map((payment) => ({ ...payment, parentId: row.id }));
          publish();
        },
        fail,
      );
    }
    publish();
  }

  const tables = [
    ['stock', 'stock', stock || capital || reports],
    ['clients', 'clients', sales || reports || can('canAccessClients')],
    ['categories', 'categories', sales || stock || reports || can('canAccessCategories')],
    ['fixedExpenses', 'fixed_expenses', capital],
    ['dailyExpenses', 'daily_expenses', capital || reports],
    ['providers', 'providers', can('canAccessUserProviders')],
    ['notes', 'notes', capital],
    ['capitalHistory', 'capital_history', capital],
    ['reservations', 'reservations', capital],
    ['planCanje', 'planCanje', can('canAccessPlanCanje')],
    ['salespeople', 'salespeople', sales || reports],
    ['userProviders', 'userProviders', stock || can('canAccessUserProviders')],
    ['sales', 'sales', capital || reports],
    ['debts', 'debts', capital],
  ];
  setState({ clientDebtPayments: [], providerDebtPayments: [] });
  for (const [key, name, enabled] of tables) {
    if (!enabled) {
      setState({ [key]: [] });
      continue;
    }
    watch(collection(db, name === 'providers' ? name : root + name), (snapshot) => {
      let data = rows(snapshot);
      if (key === 'categories' && !data.length) data = DEFAULT_CATEGORIES;
      if (key === 'reservations')
        data = data.filter((r) => !r.status || r.status === 'active').sort(newest('createdAt'));
      if (key === 'sales') data.sort(newest('soldAt'));
      if (key === 'capitalHistory') data.sort(newest('timestamp'));
      if (key === 'dailyExpenses') data.sort((a, b) => b.date.localeCompare(a.date));
      if (key === 'notes') data.sort(newest('updatedAt'));
      setState({ [key]: data });
      if (capital && (key === 'sales' || key === 'debts')) watchPayments(key, data);
    });
  }
  if (sales && !capital) {
    watch(doc(db, root + 'catalog/version'), async () => {
      const version = ++catalogRequest;
      const { data } = await salesCatalog();
      if (!active || version !== catalogRequest) return;
      setState({
        reservations: data.reservations,
        ...(!stock && !reports ? { stock: data.stock } : {}),
      });
    });
  }
  const [market] = await Promise.all([marketPrices(), ...initial]);
  if (!active || appState.syncError) return;
  prices = market;
  refreshProfile();
  if (
    admin &&
    prices &&
    (business.marketRate !== prices.marketRate || business.marketBuyRate !== prices.marketBuyRate)
  ) {
    setData('profile', 'main', prices, true).catch(fail);
  }
  setState({ isDataLoading: false });
}

export async function getSubcollectionData(path) {
  const querySnapshot = await getDocs(collection(db, path));
  const data = querySnapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  data.sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
  return data;
}

export async function addData(collectionName, data) {
  const userId = getUserId();
  const path = `users/${userId}/${collectionName}`;
  return await addDoc(collection(db, path), data);
}

export async function deleteFromDb(collectionName, docId) {
  const userId = getUserId();
  const path = `users/${userId}/${collectionName}/${docId}`;
  await deleteDoc(doc(db, path));
}

export async function updateData(collectionName, docId, data) {
  const userId = getUserId();
  const docRef = doc(db, `users/${userId}/${collectionName}`, docId);
  await updateDoc(docRef, data);
}

export async function setData(collectionName, docId, data, merge = false) {
  const userId = getUserId();
  await setDoc(doc(db, `users/${userId}/${collectionName}`, docId), data, { merge });
}
