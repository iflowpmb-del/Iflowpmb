// Load the real browser modules in an isolated DOM. All Firebase and market calls
// stay local. Financial requests use the same recordOperation as the callable.
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const pause = () => new Promise((res) => setImmediate(res));
const app = fs.readFileSync(path.join(__dirname, '../public/app.html'), 'utf8');
const item = {
  id: 'item1',
  model: 'iPhone 13',
  category: 'iPhone',
  phoneCost: 400,
  quantity: 1,
  serialNumber: 'EJEMPLO',
  suggestedSalePrice: 500,
  attributes: { Producto: 'iPhone 13' },
};
const client = { id: 'client1', name: 'Cliente ficticio', phone: '000000' };
const owner = {
  role: 'admin',
  adminId: 'local',
  subscriptionStatus: 'active',
  businessName: 'Pruebas',
  marketRate: 1000,
  marketBuyRate: 900,
  dolarOffset: 0,
};
const employee = {
  role: 'employee',
  adminId: 'local',
  subscriptionStatus: 'inherited',
  permissions: { canAccessSales: true, canAccessCapital: false, canAccessReports: false },
  status: 'enabled',
};
const capital = { ars: 100000, mp: 50000, usd: 200, usdt: 50, clientDebt: 100 };
const stamp = (date = '2026-12-11T15:00:00Z') => ({
  toMillis: () => Date.parse(date),
  toDate: () => new Date(date),
});
const { MemoryDb } = require('./memory-db.js');
const { recordOperation } = require('../functions/operations.js');
async function makeApp() {
  const db = new MemoryDb({
    'users/local/profile/main': owner,
    'users/local/capital/summary': { ...capital, usd: 2000, clientDebt: 0 },
    'users/local/stock/item1': { ...item, status: 'disponible' },
    'users/local/clients/client1': client,
  });
  const get = (key) => db.rows.get('users/local/' + key);
  const docs = (key) =>
    Array.from(db.rows)
      .filter(
        ([k, v]) =>
          k.slice(0, k.lastIndexOf('/')) === 'users/local/' + key &&
          !['reverted', 'cancelled', 'sold', 'archived'].includes(v.status),
      )
      .map(([k, v]) => ({ ...v, id: k.split('/').at(-1) }));
  const problems = [],
    calls = [],
    reads = [],
    listeners = [],
    modules = new Map();
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => problems.push(e.message));
  virtualConsole.on('error', (...a) =>
    problems.push(a.map((e) => e?.stack?.split('\n').slice(0, 3).join(' ') || String(e)).join(' ')),
  );
  const dom = new JSDOM(app, {
    url: 'https://demo.invalid/app.html',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const ctx = dom.getInternalVMContext();
  const w = dom.window,
    d = w.document;
  w.TextEncoder = TextEncoder;
  Object.defineProperty(w, 'crypto', { value: require('node:crypto').webcrypto });
  w.confirm = () => true;
  const $ = (sel) => d.querySelector(sel);
  const $$ = (sel) => Array.from(d.querySelectorAll(sel));
  const value = (sel) => $(sel)?.textContent?.trim().replace(/\s+/g, ' ');
  const dialog = () => value('.modal-body');
  const type = (sel, v, evt = 'input') => {
    const el = $(sel);
    if (!el) throw new Error('Falta ' + sel);
    el.value = v;
    el.dispatchEvent(new w.Event(evt, { bubbles: true }));
  };
  const click = async (sel) => {
    if (!$(sel)) throw new Error('No existe ' + sel);
    $(sel).click();
    await pause();
    for (let i = 0; i < 200 && state.appState.isGlobalLoading; i++)
      await new Promise((res) => setTimeout(res, 5));
    if (state.appState.isGlobalLoading) throw Error('No terminó de guardar ' + sel);
  };
  w.HTMLCanvasElement.prototype.getContext = function () {
    return {
      clearRect() {},
      canvas: this,
      fillText() {},
      measureText() {
        return { width: 0 };
      },
    };
  };
  w.Chart = class {
    constructor(ctx, config) {
      this.data = config.data;
    }
    destroy() {}
  };
  w.Sortable = class {};
  w.fetch = async (url) => {
    if (!url.includes('dolarapi.com')) throw Error('Unexpected remote');
    return { ok: true, json: async () => ({ venta: 1000, compra: 900 }) };
  };
  let authChange,
    uid = 0,
    sessionProfile = owner;
  const auth = { currentUser: null };
  const stub = () => {};
  const ref = (...ps) => ({
    path: ps
      .map((p) => p?.path || p)
      .filter((p) => typeof p === 'string')
      .join('/'),
  });
  const doc = (...ps) => (ps.length === 1 ? ref(ps[0], 'd' + ++uid) : ref(...ps));
  const op = (kind) => (r, data, opt) => calls.push({ kind, path: r?.path, data, opt });
  const sdk = {
    deleteApp: async () => {},
    deleteUser: async () => {},
    initializeApp: () => ({}),
    getAuth: () => auth,
    getFunctions: () => ({}),
    getFirestore: () => ({}),
    onAuthStateChanged: (a, f) => {
      authChange = f;
    },
    signOut: async () => {
      calls.push({ kind: 'signOut' });
    },
    signInWithEmailAndPassword: stub,
    createUserWithEmailAndPassword: stub,
    updatePassword: stub,
    reauthenticateWithCredential: stub,
    EmailAuthProvider: {},
    GoogleAuthProvider: class {},
    signInWithPopup: stub,
    sendPasswordResetEmail: stub,
    httpsCallable: (_, name) => async (data) => {
      calls.push({ name, data });
      if (name === 'recordOperation')
        return { data: await recordOperation(db, 'local', JSON.parse(JSON.stringify(data))) };
      return { data: { stock: docs('stock'), reservations: docs('reservations') } };
    },
    collection: ref,
    doc,
    query: (r) => r,
    onSnapshot: (r, cb) => {
      listeners.push([r.path, cb]);
      return stub;
    },
    writeBatch: () => ({
      set: op('set'),
      update: op('update'),
      delete: op('delete'),
      commit: async () => {
        calls.push({ kind: 'commit' });
      },
    }),
    setDoc: op('set'),
    updateDoc: op('update'),
    deleteDoc: op('delete'),
    addDoc: op('add'),
    serverTimestamp: () => stamp(),
    Timestamp: class {},
    collectionGroup: stub,
    where: stub,
    deleteField: stub,
    getDocs: async () => ({ docs: [], empty: true }),
    getDoc: async (r) => {
      reads.push(r.path);
      return {
        exists: () => true,
        data: () => (r.path === 'users/emp/profile/main' ? sessionProfile : owner),
      };
    },
  };
  function loadModule(id) {
    if (modules.has(id)) return modules.get(id);
    let mod;
    if (id.startsWith('https://www.gstatic.com/firebasejs/')) {
      mod = new vm.SyntheticModule(
        Object.keys(sdk),
        function () {
          for (const [k, v] of Object.entries(sdk)) this.setExport(k, v);
        },
        { context: ctx, identifier: id },
      );
    } else {
      const code = fs.readFileSync(path.join(__dirname, '../public/', id), 'utf8');
      mod = new vm.SourceTextModule(code, { context: ctx, identifier: id });
    }
    modules.set(id, mod);
    return mod;
  }
  const main = loadModule('js/main.js');
  await main.link((name, parent) =>
    loadModule(
      name.startsWith('https://') ? name : path.posix.join(path.posix.dirname(parent.identifier), name),
    ),
  );
  await main.evaluate();
  d.dispatchEvent(new w.Event('DOMContentLoaded'));
  await authChange(null);
  const mod = (name) => modules.get('js/' + name + '.js').namespace;
  const state = mod('state'),
    ui = mod('ui'),
    sub = mod('subscription');
  const sample = {
    user: { uid: 'local', email: 'test@example.invalid' },
    profile: owner,
    adminId: 'local',
    role: 'admin',
    isDataLoading: false,
    stock: [item],
    clients: [client],
    sales: [],
    providers: [],
    capital,
    debts: [],
    categories: state.DEFAULT_CATEGORIES,
    notes: [],
    dailyExpenses: [],
    fixedExpenses: [],
    planCanje: [],
    salespeople: [],
    reservations: [],
    capitalHistory: [],
    clientDebtPayments: [],
    providerDebtPayments: [],
    userProviders: [],
    exchangeRate: 1000,
  };
  async function login(profile) {
    sessionProfile = profile;
    auth.currentUser = {
      uid: profile.role === 'employee' ? 'emp' : 'local',
      email: 'test@example.invalid',
    };
    await authChange(auth.currentUser);
    await pause();
  }
  return {
    dom,
    w,
    d,
    docs,
    get,
    refresh: () =>
      state.setState({
        stock: docs('stock'),
        reservations: docs('reservations'),
        sales: docs('sales'),
        clients: docs('clients'),
        capital: get('capital/summary'),
        capitalHistory: docs('capital_history'),
        debts: docs('debts'),
      }),
    $,
    $$,
    value,
    dialog,
    type,
    click,
    mod,
    login,
    sub,
    auth,
    calls,
    reads,
    listeners,
    problems,
    state,
    ui,
    sample,
    render: (more = {}) => {
      state.setState({ ...sample, ...more });
    },
    close: () => w.close(),
  };
}
module.exports = { makeApp, item, client, owner, employee, capital, stamp, pause, JSDOM };
