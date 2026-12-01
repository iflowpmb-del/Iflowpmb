import { db } from './firebase-config.js';
import {
  collection,
  onSnapshot,
  query,
  doc,
  deleteDoc,
  addDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  Timestamp,
  getDocs,
  collectionGroup,
  where,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';
import {
  setState,
  addFirebaseListener,
  clearFirebaseListeners,
  appState,
  DEFAULT_CATEGORIES,
} from './state.js';

async function logCapitalState(reason) {
  try {
    setTimeout(async () => {
      const { stock, capital, debts, exchangeRate } = appState;
      if (!stock || !capital || !debts) {
        return;
      }

      const stockValueUSD = stock.reduce(
        (sum, item) => sum + (item.phoneCost || 0) * (item.quantity || 1),
        0
      );
      const totalDebtUSD = debts.reduce((sum, debt) => sum + (debt.amount || 0), 0);
      const arsWalletsUSD = ((capital.ars || 0) + (capital.mp || 0)) / exchangeRate;
      const usdWallets = (capital.usd || 0) + (capital.usdt || 0);
      const totalCapital =
        arsWalletsUSD + usdWallets + stockValueUSD + (capital.clientDebt || 0) - totalDebtUSD;
      const historyEntry = {
        totalCapital: totalCapital,
        reason: reason,
        timestamp: serverTimestamp(),
      };
      await addData('capital_history', historyEntry);
    }, 100);
  } catch (error) {
    console.error('Error al registrar el estado del capital:', error);
  }
}

async function fetchAndSetDolarData() {
  let marketSellRate = null;
  let marketBuyRate = null;

  try {
    const response = await fetch('https://dolarapi.com/v1/dolares/blue');
    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }
    const data = await response.json();

    const sellPrice = data.venta;
    const buyPrice = data.compra;

    if (sellPrice && typeof sellPrice === 'number' && sellPrice > 0) {
      marketSellRate = sellPrice;
    }
    if (buyPrice && typeof buyPrice === 'number' && buyPrice > 0) {
      marketBuyRate = buyPrice;
    }
  } catch (error) {
    console.error('Error fetching dollar rate:', error);
  }

  const userProfile = appState.profile;
  const lastKnownMarketRate = marketSellRate || userProfile?.marketRate || 1000;
  const lastKnownMarketBuyRate = marketBuyRate || userProfile?.marketBuyRate || 1000;
  const userOffset = userProfile?.dolarOffset || 0;
  const effectiveRate = lastKnownMarketRate + userOffset;

  if (marketSellRate && userProfile?.marketRate && marketSellRate !== userProfile.marketRate) {
    logCapitalState(`API Dollar Update: ${marketSellRate}`);
  }

  setState({
    exchangeRate: effectiveRate,
    profile: {
      ...userProfile,
      marketRate: lastKnownMarketRate,
      marketBuyRate: lastKnownMarketBuyRate,
      dolarOffset: userOffset,
    },
  });

  if ((marketSellRate !== null || marketBuyRate !== null) && appState.user?.uid) {
    const dataToUpdate = {};
    if (marketSellRate !== null) dataToUpdate.marketRate = marketSellRate;
    if (marketBuyRate !== null) dataToUpdate.marketBuyRate = marketBuyRate;
    setData('profile', 'main', dataToUpdate, true);
  }
}

export function loadAllData(userId) {
  if (!userId) return;

  clearFirebaseListeners();
  setState({ isDataLoading: true, isInitialRender: true });

  const collectionsToLoad = {
    profile: {
      type: 'doc',
      path: `users/${userId}/profile/main`,
      default: {
        businessName: 'Mi Negocio',
        subscriptionStatus: 'none',
        dolarOffset: 0,
        marketRate: 1000,
        marketBuyRate: 1000,
      },
    },
    capital: {
      type: 'doc',
      path: `users/${userId}/capital/summary`,
      default: { ars: 0, usd: 0, usdt: 0, mp: 0, clientDebt: 0, debt: 0 },
    },
    stock: { type: 'collection', path: `users/${userId}/stock` },
    clients: { type: 'collection', path: `users/${userId}/clients` },
    categories: { type: 'collection', path: `users/${userId}/categories` },
    fixedExpenses: { type: 'collection', path: `users/${userId}/fixed_expenses` },
    dailyExpenses: {
      type: 'collection',
      path: `users/${userId}/daily_expenses`,
      sorter: (a, b) => new Date(b.date) - new Date(a.date),
    },
    providers: { type: 'collection', path: 'providers' },
    notes: {
      type: 'collection',
      path: `users/${userId}/notes`,
      sorter: (a, b) => (b.updatedAt?.toMillis() || 0) - (a.updatedAt?.toMillis() || 0),
    },
    capitalHistory: {
      type: 'collection',
      path: `users/${userId}/capital_history`,
      sorter: (a, b) => (b.timestamp?.toMillis() || 0) - (a.timestamp?.toMillis() || 0),
    },
    reservations: {
      type: 'collection',
      path: `users/${userId}/reservations`,
      sorter: (a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0),
    },
    planCanje: { type: 'collection', path: `users/${userId}/planCanje` },
    salespeople: { type: 'collection', path: `users/${userId}/salespeople` },
    userProviders: { type: 'collection', path: `users/${userId}/userProviders` },
  };

  for (const [key, config] of Object.entries(collectionsToLoad)) {
    // Lógica especial para categories
    if (key === 'categories') {
      const categoriesCollectionRef = collection(db, `users/${userId}/categories`);
      const categoriesUnsubscribe = onSnapshot(
        query(categoriesCollectionRef),
        async (snapshot) => {
          if (snapshot.empty && initialLoadFlags.categories) {
            // ... (Lógica para cargar categorías por defecto en un batch)
          } else {
            let data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

            // Lógica para migración de 'other' a 'universal'
            const oldCategoryIndex = data.findIndex((cat) => cat.id === 'other');
            if (oldCategoryIndex > -1) {
              // ... (Lógica de migración con batch)
            } else {
              setState({ categories: data });
            }
          }
          onInitialLoad('categories');
        },
        (error) => {
          onInitialLoad('categories', error);
          setState({ categories: [] });
        }
      );
      addFirebaseListener(categoriesUnsubscribe);
      continue;
    }

    // Lógica estándar para colecciones y documentos (incluye planCanje, stock, clients, etc.)
    let queryRef =
      config.type === 'doc' ? doc(db, config.path) : query(collection(db, config.path));

    const unsubscribe = onSnapshot(
      queryRef,
      (snapshot) => {
        let data;
        if (config.type === 'doc') {
          data = snapshot.exists() ? { ...config.default, ...snapshot.data() } : config.default;
        } else {
          data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
          if (config.sorter) data.sort(config.sorter);
        }

        // Si la clave es 'planCanje', los datos se asignan aquí
        setState({ [key]: data });
        onInitialLoad(key);
      },
      (error) => {
        onInitialLoad(key, error);
        if (config.type !== 'doc') setState({ [key]: [] });
      }
    );
    addFirebaseListener(unsubscribe);
  }

  let initialLoadsPending = Object.keys(collectionsToLoad).length + 2; // +2 for sales and debts
  let initialLoadFlags = {
    ...Object.keys(collectionsToLoad).reduce((acc, key) => ({ ...acc, [key]: true }), {}),
    sales: true,
    debts: true,
  };
  let profileLoaded = false;

  const onInitialLoad = async (collectionName, error = null) => {
    if (error) {
      console.error(`[API Error] Initial load failed for '${collectionName}':`, error);
    }

    if (collectionName === 'profile') {
      profileLoaded = true;
      await fetchAndSetDolarData();
    }

    if (initialLoadFlags[collectionName]) {
      initialLoadFlags[collectionName] = false;
      initialLoadsPending--;
    }

    if (initialLoadsPending === 0) {
      console.log('[API] All initial loads complete. Unlocking UI.');
      setTimeout(() => setState({ isDataLoading: false }), 100);
    }
  };

  const salesQuery = query(collection(db, `users/${userId}/sales`));
  let allClientPayments = {};
  const salesUnsubscribe = onSnapshot(
    salesQuery,
    (salesSnapshot) => {
      const salesData = salesSnapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      salesData.sort((a, b) => (b.soldAt?.toMillis() || 0) - (a.soldAt?.toMillis() || 0));
      setState({ sales: salesData });

      if (salesSnapshot.docs.length === 0) {
        setState({ clientDebtPayments: [] });
      }

      salesSnapshot.docs.forEach((saleDoc) => {
        const paymentsQuery = query(collection(db, saleDoc.ref.path, 'payments'));
        const paymentsUnsubscribe = onSnapshot(paymentsQuery, (paymentsSnapshot) => {
          allClientPayments[saleDoc.id] = paymentsSnapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data(),
            parentId: saleDoc.id,
          }));
          const flattenedPayments = Object.values(allClientPayments).flat();
          setState({ clientDebtPayments: flattenedPayments });
        });
        addFirebaseListener(paymentsUnsubscribe);
      });
      onInitialLoad('sales');
    },
    (error) => {
      onInitialLoad('sales', error);
      setState({ sales: [], clientDebtPayments: [] });
    }
  );
  addFirebaseListener(salesUnsubscribe);

  const debtsQuery = query(collection(db, `users/${userId}/debts`));
  let allProviderPayments = {};
  const debtsUnsubscribe = onSnapshot(
    debtsQuery,
    (debtsSnapshot) => {
      const debtsData = debtsSnapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      setState({ debts: debtsData });

      if (debtsSnapshot.docs.length === 0) {
        setState({ providerDebtPayments: [] });
      }

      debtsSnapshot.docs.forEach((debtDoc) => {
        const paymentsQuery = query(collection(db, debtDoc.ref.path, 'payments'));
        const paymentsUnsubscribe = onSnapshot(paymentsQuery, (paymentsSnapshot) => {
          allProviderPayments[debtDoc.id] = paymentsSnapshot.docs.map((doc) => ({
            id: doc.id,
            ...doc.data(),
            parentId: debtDoc.id,
          }));
          const flattenedPayments = Object.values(allProviderPayments).flat();
          setState({ providerDebtPayments: flattenedPayments });
        });
        addFirebaseListener(paymentsUnsubscribe);
      });
      onInitialLoad('debts');
    },
    (error) => {
      onInitialLoad('debts', error);
      setState({ debts: [], providerDebtPayments: [] });
    }
  );
  addFirebaseListener(debtsUnsubscribe);

  for (const [key, config] of Object.entries(collectionsToLoad)) {
    if (key === 'categories') {
      const categoriesCollectionRef = collection(db, `users/${userId}/categories`);
      const categoriesUnsubscribe = onSnapshot(
        query(categoriesCollectionRef),
        async (snapshot) => {
          if (snapshot.empty && initialLoadFlags.categories) {
            const batch = writeBatch(db);
            DEFAULT_CATEGORIES.forEach((category) => {
              const categoryRef = doc(db, `users/${userId}/categories`, category.id);
              const { id, ...categoryData } = category;
              batch.set(categoryRef, categoryData);
            });
            await batch.commit();
          } else {
            let data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

            const oldCategoryIndex = data.findIndex((cat) => cat.id === 'other');
            if (oldCategoryIndex > -1) {
              const newUniversalCategory = DEFAULT_CATEGORIES.find((cat) => cat.id === 'universal');

              if (newUniversalCategory) {
                const batch = writeBatch(db);
                const oldDocRef = doc(db, `users/${userId}/categories`, 'other');
                batch.delete(oldDocRef);
                const newDocRef = doc(db, `users/${userId}/categories`, 'universal');
                const { id, ...categoryData } = newUniversalCategory;
                batch.set(newDocRef, categoryData);
                await batch.commit();
              }
            } else {
              setState({ categories: data });
            }
          }
          onInitialLoad('categories');
        },
        (error) => {
          onInitialLoad('categories', error);
          setState({ categories: [] });
        }
      );
      addFirebaseListener(categoriesUnsubscribe);
      continue;
    }

    let queryRef =
      config.type === 'doc' ? doc(db, config.path) : query(collection(db, config.path));
    const unsubscribe = onSnapshot(
      queryRef,
      (snapshot) => {
        let data;
        if (config.type === 'doc') {
          data = snapshot.exists() ? { ...config.default, ...snapshot.data() } : config.default;
        } else {
          data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
          if (config.sorter) data.sort(config.sorter);
        }
        setState({ [key]: data });
        onInitialLoad(key);
      },
      (error) => {
        onInitialLoad(key, error);
        if (config.type !== 'doc') setState({ [key]: [] });
      }
    );
    addFirebaseListener(unsubscribe);
  }
}

function getUserId() {
  const userId = appState.user?.uid;
  if (!userId) throw new Error('User not authenticated.');
  return userId;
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

export async function runBatch(writeOperations) {
  const userId = getUserId();
  const batch = writeBatch(db);
  await writeOperations(batch, db, userId);
  await batch.commit();
}
