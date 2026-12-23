import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { indexedDB as fakeIndexedDB } from 'fake-indexeddb';

const __dirname = dirname(fileURLToPath(import.meta.url));

const html = readFileSync(resolve(__dirname, '../zenit-week.html'), 'utf8');

// Extract the main app <script id="app-script">…</script> block
const match = html.match(/<script\s+id="app-script">([\s\S]*?)<\/script>/);
if (!match) throw new Error('Could not extract <script id="app-script"> block from zenit-week.html');
// The shared host check lives in its own head script; the app script calls it.
const hostMatch = html.match(/<script\s+id="host-script">([\s\S]*?)<\/script>/);
if (!hostMatch) throw new Error('Could not extract <script id="host-script"> block from zenit-week.html');
const scriptCode = hostMatch[1] + '\n' + match[1];

// Reusable stub for DOM elements returned by getElementById / createElement
function elementStub() {
  const classes = new Set();
  const listeners = {};
  return {
    // Recorded so a test can fire what a control is wired to (see listenersOf).
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    _listeners: listeners,
    removeEventListener: () => {},
    // A row's click as the page fires it (the rows' own handlers take an event).
    click() { (listeners.click || []).forEach(fn => fn({ stopPropagation() {} })); },
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      contains: (c) => classes.has(c),
      toggle: (c, force) => {
        // Honor the optional force argument like the real DOMTokenList.
        const add = force === undefined ? !classes.has(c) : !!force;
        if (add) classes.add(c);
        else classes.delete(c);
        return add;
      }
    },
    // setProperty so a custom property is readable as style['--name'].
    style: { setProperty(k, v) { this[k] = v; } },
    title: '',
    ariaLabel: '',
    placeholder: '',
    contains: () => false,
    value: '',
    textContent: '',
    innerHTML: '',
    // Attributes are kept so a test can read one back (the Vision tab's aria-label).
    setAttribute(k, v) { (this._attrs ||= {})[k] = String(v); },
    removeAttribute(k) { if (this._attrs) delete this._attrs[k]; },
    getAttribute(k) { return this._attrs && k in this._attrs ? this._attrs[k] : null; },
    // Children are recorded (and kept in order) so a test can read the rows a
    // list was built from; nothing else reads them.
    children: [],
    appendChild(k) { this.children.push(k); return k; },
    append(...kids) { kids.forEach(k => this.children.push(k)); },
    // Like the DOM: the element's text becomes its new children's text.
    replaceChildren(...kids) { this.children = kids; this.textContent = kids.map(k => (typeof k === 'string' ? k : k?.textContent || '')).join(''); },
    removeChild: () => {},
    insertBefore: () => {},
    querySelector: () => null,
    querySelectorAll: (selector) => {
      const all = Object.values(sandbox._elCache || {});
      if (selector === '[data-i18n]') {
        return all.filter(el => el.dataset.i18n);
      }
      if (selector === '[data-i18n-title]') {
        return all.filter(el => el.dataset.i18nTitle);
      }
      // The context menu's rows: every element looked up under a ctx- id.
      if (selector === '.ctx-item, .ctx-separator') {
        return Object.entries(sandbox._elCache || {}).filter(([k]) => k.startsWith('ctx-')).map(([, el]) => el);
      }
      return [];
    },
    focus: () => {},
    select: () => {},
    scrollWidth: 0,
    offsetWidth: 0,
    offsetHeight: 0,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600 }),
    dataset: {},
  };
}

// Minimal sandbox - only what the pure functions need.
// window.addEventListener is stubbed so the 'load' callback never fires.
const sandboxMediaQueries = {};
const sandbox = {
  // Nothing is styled here: every element reads as laid out and unstyled.
  getComputedStyle: () => ({ display: '', getPropertyValue: () => '' }),
  crypto: globalThis.crypto,
  structuredClone: globalThis.structuredClone,
  URL: globalThis.URL,
  URLSearchParams: globalThis.URLSearchParams,
  // netFetch() attaches AbortSignal.timeout() to every request; exposing the
  // real thing keeps the timed path under test rather than the fallback.
  AbortController: globalThis.AbortController,
  AbortSignal: globalThis.AbortSignal,
  fetch: (url, options) => {
    const finalUrl = (typeof url === 'string' && url.startsWith('/'))
      ? `http://localhost${url}`
      : url;
    return globalThis.fetch(finalUrl, options);
  },
  console,
  // Minimal CSS.escape: backslash-escapes everything outside [A-Za-z0-9_-].
  CSS: { escape: (v) => String(v).replace(/[^A-Za-z0-9_-]/g, c => '\\' + c) },
  CustomEvent: class {
    constructor(type) { this.type = type; }
  },
  window: {
    addEventListener: () => {},
    dispatchEvent: () => {},
    location: { origin: 'http://localhost', pathname: '/' },
    fetch: null, // populated below
    innerWidth: 1280,
    innerHeight: 768,
    // One object per query, so a test can flip `matches` and fire the
    // `change` listeners the app registered (see _mediaQueries).
    matchMedia: (query) => {
      const mq = sandboxMediaQueries[query] ||= {
        matches: false,
        listeners: [],
        addEventListener: (type, fn) => { if (type === 'change') mq.listeners.push(fn); },
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
      };
      return mq;
    },
    _mediaQueries: null, // set below
  },
  BroadcastChannel: class {
    constructor(name) { if (name === 'zenit-week-tabs') sandbox._tabChannel = this; }
    // Recorded so a test can read what a save told peer tabs.
    postMessage(m) { (sandbox._tabPosts ||= []).push(m); }
    close() {}
  },
  document: {
    addEventListener: () => {},
    getElementById: (id) => {
      if (id === 'cp-sb-canvas') {
        const grad = { addColorStop: () => {} };
        const ctx2d = {
          fillStyle: '',
          fillRect: () => {},
          createLinearGradient: () => grad,
          arc: () => {}, beginPath: () => {}, stroke: () => {},
          strokeStyle: '', lineWidth: 0,
        };
        return { ...elementStub(), getContext: () => ctx2d, width: 160, height: 120 };
      }
      // Return a cached stub per ID so tests can verify side effects (like .style.display)
      if (!sandbox._elCache) sandbox._elCache = {};
      if (!sandbox._elCache[id]) sandbox._elCache[id] = elementStub();
      return sandbox._elCache[id];
    },
    querySelector: () => null,
    querySelectorAll: (selector) => {
      const all = Object.values(sandbox._elCache || {});
      if (selector === '[data-i18n]') {
        return all.filter(el => el.dataset.i18n);
      }
      if (selector === '[data-i18n-title]') {
        return all.filter(el => el.dataset.i18nTitle);
      }
      return [];
    },
    documentElement: { ...elementStub(), dataset: { theme: 'light' } },
    createTextNode: (text) => ({ nodeType: 3, textContent: text }),
    createElement: (tag) => {
      if (tag === 'canvas') {
        return { getContext: () => ({ measureText: () => ({ width: 0 }), font: '' }) };
      }
      return elementStub();
    },
    createElementNS: (_ns, _tag) => elementStub(),
    body: elementStub(),
  },
  _lsStore: {},
  localStorage: {
    getItem(k)    { return sandbox._lsStore[k] ?? null; },
    setItem(k, v) { sandbox._lsStore[k] = v; },
    removeItem(k) { delete sandbox._lsStore[k]; },
    key(i)        { return Object.keys(sandbox._lsStore)[i] ?? null; },
    get length()  { return Object.keys(sandbox._lsStore).length; },
  },
  // The OAuth callback reads its PKCE record from here (handleAuthCode).
  _ssStore: {},
  sessionStorage: {
    getItem(k)    { return sandbox._ssStore[k] ?? null; },
    setItem(k, v) { sandbox._ssStore[k] = String(v); },
    removeItem(k) { delete sandbox._ssStore[k]; },
    clear()       { sandbox._ssStore = {}; },
  },
  location: { hash: '' },
  // The app strips the hash on today's week via history.replaceState (and never
  // pushes). Both stubs mirror the browser's observable effect for our call
  // sites - every one passes pathname + search, i.e. a hash-less URL.
  history: {
    replaceState: () => { sandbox.location.hash = ''; },
    pushState:    () => { sandbox.location.hash = ''; },
  },
  navigator: { userAgentData: null, userAgent: '' },
  performance: { now: () => 0 },
  requestAnimationFrame: () => {},
  // Agent bridge: HMAC and base64url. WebSocket is installed per test.
  TextEncoder: globalThis.TextEncoder,
  btoa: globalThis.btoa,
  atob: globalThis.atob,
  // Read at call time, so vi.useFakeTimers() reaches the app's timers too.
  setTimeout: (...a) => globalThis.setTimeout(...a),
  clearTimeout: (...a) => globalThis.clearTimeout(...a),
  // Unref'd so a top-level interval in the app (the foreground update check)
  // never keeps the test worker alive.
  setInterval: (fn, ms) => { const t = setInterval(fn, ms); if (t.unref) t.unref(); return t; },
  clearInterval,
  // Date getter - re-reads host global on each access so withFrozenDate()
  // overrides propagate into the VM sandbox.
  get Date() { return globalThis.Date; },
  indexedDB: fakeIndexedDB,
  _dbMock: {
    objectStoreNames: { contains: () => true },
    createObjectStore: () => {},
    transaction: () => ({
      objectStore: () => ({
        get: () => ({ onsuccess: null }),
        put: () => ({}),
        delete: () => ({}),
        getAllKeys: () => ({ onsuccess: null }),
      }),
      oncomplete: null,
      onerror: null,
    }),
  },
  _idbStore: {},
  // Test state bridge - populated by the appended accessor snippet below
  _state: {},
};
sandbox.window.fetch = sandbox.fetch;
sandbox.window._mediaQueries = sandboxMediaQueries;

vm.createContext(sandbox);

// Append state accessors so tests can read/write let-scoped app variables
const stateAccessors = `
const _origExchangeToken = exchangeToken;
exchangeToken = async function(params) {
  return _origExchangeToken(params);
};

const _origSilentRefresh = silentRefresh;
silentRefresh = async function(token) {
  return _origSilentRefresh(token);
};

const _origSyncWeekFromDrive = syncWeekFromDrive;
syncWeekFromDrive = async function(...args) {
  return _origSyncWeekFromDrive(...args);
};

const _origSyncWeekToDrive = syncWeekToDrive;
syncWeekToDrive = async function(...args) {
  return _origSyncWeekToDrive(...args);
};

const _origPollDriveMeta = pollDriveMeta;
pollDriveMeta = async function(...args) {
  return _origPollDriveMeta(...args);
};

const _origMergeWeekData = mergeWeekData;
mergeWeekData = function(l, r) {
  return _origMergeWeekData(l, r);
};

const _origApplyRemoteMerge = applyRemoteMerge;
applyRemoteMerge = function(w, d, j, h, s, r) {
  return _origApplyRemoteMerge(w, d, j, h, s, r);
};

// Mock IDB functions by default to keep existing tests synchronous and stable.
// Opt out with _state.useRealIDB(true) - required for anything testing the
// async read-modify-write behaviour of week records, since the synchronous
// localStorage stand-ins below make those look atomic.
//
// The _real* captures MUST come before any override: capturing them afterwards
// meant useRealIDB(true) restored the IDB primitives but left loadWeek/saveWeek
// pointing at the localStorage stand-ins, so "real IDB" tests still wrote to
// localStorage. The overrides are applied by the updateIDBMethods() call below.
let _useMockIDB = true;

const _realOpenDB = openDB;
const _realLoadWeekIDB = loadWeekIDB;
const _realSaveWeekIDB = saveWeekIDB;
const _realDeleteWeekIDB = deleteWeekIDB;
const _realListWeekKeysIDB = listWeekKeysIDB;
const _realLoadValueIDB = loadValueIDB;
const _realSaveValueIDB = saveValueIDB;
const _realDeleteValueIDB = deleteValueIDB;

const _realLoadWeek = loadWeek;
const _realSaveWeek = saveWeek;

function updateIDBMethods() {
  if (_useMockIDB) {
    openDB = () => Promise.resolve(_dbMock);
    loadWeekIDB = (wk) => Promise.resolve(_idbStore['week-' + wk] ?? null);
    saveWeekIDB = (wk, data) => {
      _idbStore['week-' + wk] = data;
      return Promise.resolve();
    };
    deleteWeekIDB = (wk) => {
      delete _idbStore['week-' + wk];
      return Promise.resolve();
    };
    listWeekKeysIDB = () => Promise.resolve(Object.keys(_idbStore).filter(k => k.startsWith('week-')).map(k => k.slice(5)));
    loadValueIDB = (key) => Promise.resolve(_idbStore['val-' + key] ?? null);
    saveValueIDB = (key, val) => {
      _idbStore['val-' + key] = val;
      return Promise.resolve();
    };
    deleteValueIDB = (key) => {
      delete _idbStore['val-' + key];
      return Promise.resolve();
    };

    // Sync overrides for tests because existing tests are synchronous
    loadWeek = function(wk) {
      const raw = localStorage.getItem('zenit-week-' + wk);
      if (raw) {
        try {
          const data = JSON.parse(raw);
          return migrateCrdt(validateAndRepair(migrateDayCounters(data)));
        } catch(e) {}
      }
      // Mirrors findBranchModelWeek: nearest earlier stored week first, then
      // the nearest later one, so a new week copies the user's own branches.
      const stored = weekKeysByProximity(
        Object.keys(localStorage)
          .filter(k => /^zenit-week-\d{4}-\d{1,2}$/.test(k))
          .map(k => k.slice('zenit-week-'.length)),
        wk,
      );
      for (const k of stored) {
        const prevRaw = localStorage.getItem('zenit-week-' + k);
        if (!prevRaw) continue;
        try {
          const prevData = JSON.parse(prevRaw);
          const prevBranches = (prevData.nodes || []).filter(n => n.type === 'branch');
          if (prevBranches.length > 0) {
            prevBranches.forEach(b => {
              if (!BRANCH_COLORS[b.id]) {
                BRANCH_COLORS[b.id] = deriveBranchPalette((BRANCH_COLORS[b.id] || {}).main || pickBranchColor());
              }
            });
            const newWeek = { nodes: prevBranches.map(b => ({ ...b, children: [] })) };
            if (prevData.baseline) newWeek.baseline = prevData.baseline;
            return newWeek;
          }
        } catch(e) {}
      }
      return defaultWeekData();
    };

    saveWeek = function(wk, data) {
      data.savedAt = Date.now();
      data.crdtVersion = (data.crdtVersion || 0) + 1;
      if (!Array.isArray(data.tombstones)) data.tombstones = [];
      localStorage.setItem('zenit-week-' + wk, JSON.stringify(data));
      // The real saveWeekIDB drops the Later tab's cached tombstone view for
      // this week; this stub bypasses it, so do the same here.
      invalidateLaterBuried(wk);
    };
  } else {
    openDB = _realOpenDB;
    loadWeekIDB = _realLoadWeekIDB;
    saveWeekIDB = _realSaveWeekIDB;
    deleteWeekIDB = _realDeleteWeekIDB;
    listWeekKeysIDB = _realListWeekKeysIDB;
    loadValueIDB = _realLoadValueIDB;
    saveValueIDB = _realSaveValueIDB;
    deleteValueIDB = _realDeleteValueIDB;
    loadWeek = _realLoadWeek;
    saveWeek = _realSaveWeek;
  }
}

updateIDBMethods();

// UI/DOM Stubs to prevent crashes in VM
render = () => {};
patchMap = () => {};
applyAutoLayout = () => {};
updateColorDots = () => {};
updateSvgFilters = () => {};
// syncBranchConfig is pure data (reads node.side → BRANCH_CONFIG, backfills side);
// kept real so tests exercise branch-side propagation through merges.
updateThemeColor = () => {};
scheduleColorsSync = () => {};
isAtomicOpActive = () => false;
stopDrivePoll = () => {};
startDrivePoll = () => {};
// Kept for the account-change guard tests, which drive the real ordering.
const _realStartDriveSession = startDriveSession;
startDriveSession = () => {};
onTokensReceived = async (token) => {
  googleAccessToken = token;
  _tokenReceivedAt = Date.now();
  _cancelRefreshRetry();   // mirrors the real one - a token ends the retry loop
};
forcePushAllToDrive = () => {};
const _realInitDriveSync = initDriveSync;
initDriveSync = () => Promise.resolve();
scheduleDriveSync = () => {};
todayWeekKey = () => _todayWeekKeyOverride || currentWeekKey;
let _todayWeekKeyOverride = null;

// Network guards - the constants are top-level \`const\`s, which live in the
// context's lexical scope rather than on the global object, so they need an
// accessor like the module-level \`let\`s below.
_state.getNetTimeouts = function() {
  return { NET_TIMEOUT_MS, NET_PROBE_TIMEOUT_MS, PROBE_MIN_INTERVAL_MS };
};
_state.getLastProbeAt = function() { return _lastProbeAt; };
_state.setLastProbeAt = function(v) { _lastProbeAt = v; };
_state.getPendingReload = function() { return _pendingReload; };
// An update owed long enough that the banner may show (no quiet reload runs here).
_state.owePendingReload = function() { _pendingReload = true; _pendingReloadSince = Date.now() - UPDATE_BANNER_DELAY_MS - 1000; _updateBannerDismissed = false; };
_state.maybeShowUpdateBanner = function() { _maybeShowUpdateBanner(); };
_state.resetPendingReload = function() { _pendingReload = false; _pendingReloadSince = 0; _disarmPendingReload(); };

// Reveal-pan guard: the tween's target and in-flight flag are module-level.
_state.getPanState = function() {
  return { animating: _panAnimating, tx: _panTargetX, ty: _panTargetY };
};
_state.endPan = function() { _panAnimating = false; _panTargetX = _panTargetY = null; };

_state.get       = function() { return weekData; };
_state.set       = function(v) { weekData = v; rebuildNodeMap(); };
_state.setWeekKey = function(k) { currentWeekKey = k; };
_state.getWeekKey = function() { return currentWeekKey; };
_state.reset     = function() { undoStack = []; redoStack = []; visionUndoStack = []; visionRedoStack = []; };
_state.getVisionUndoStack = function() { return visionUndoStack; };
_state.getMapDirty = function() { return _mapDirty; };
_state.setMapDirty = function(v) { _mapDirty = v; };
_state.getToastText = function() { return _toast.textContent; };
_state.getToastIsAgent = function() { return _toast.classList.contains('agent'); };
_state.clearToast = function() { _toast.textContent = ''; _toast.classList.remove('visible'); };
_state.getVisionRedoStack = function() { return visionRedoStack; };
_state.getUndoStack = function() { return undoStack; };
_state.getRedoStack = function() { return redoStack; };
_state.getBridgeStatus = function() { return bridgeStatus; };
_state.getBridgeQueueBusy = function() { return _bridgeBusy; };
_state.getBridgeTools = function() { return Object.fromEntries(Object.entries(BRIDGE_TOOLS).map(([k, d]) => [k, { read: !!d.read }])); };
_state.flushPendingMerge = function() { return _flushPendingMerge(); };
_state.getNextWeekRawCache = function() { return _nextWeekRawCache; };
_state.setNextWeekRawCache = function(v) { _nextWeekRawCache = v; };
_state.refreshNextWeekCache = function() { return refreshNextWeekCache(); };
_state.moveNodeToWeek = function(id, opts) { return moveNodeToWeek(id, opts); };
_state.withWeekLock = function(wk, fn) { return withWeekLock(wk, fn); };
_state.loadAndRender = function(wk) { return loadAndRender(wk); };
_state.setLang   = function(l) { 
  currentLang = l; 
  localStorage.setItem('zenit-week-lang', l);
};
_state.setAutoLayout = function(v) { autoLayout = v; };
_state.getEditState = function() { return editState; };
_state.getInlineInput = function() { return inlineInput; };
_state.setVisionServing = function(v) { _visionServing = v; };
_state.setEditState = function(v, inputVal) {
  editState = v;
  if (inputVal !== undefined) inlineInput.value = inputVal;
};
_state.setLocalStorage = function(key, data) {
  _lsStore[key] = JSON.stringify(data);
};
_state.clearLocalStorage = function() {
  for (const k in _lsStore) delete _lsStore[k];
};
_state.getLocalStorage = function(key) {
  return _lsStore[key];
};
_state.getPlaygroundSeed = function() { return PLAYGROUND_SEED; };
_state.getHints = function() { return HINTS; };
// Seed the in-app tips state the way a session that has shown hints would.
_state.setTipsSeen = function(seen) {
  _tipsSeen = seen;
  writeTipsSeen(seen);
};
_state.getDocument = function() { return document; };
_state.getCurrentView = function() { return currentView; };
_state.resetCommentEditorLoad = function() { commentEditorLoad = null; };
_state.setReloadFresh = function(v) { _reloadFresh = v; };
_state.setRestoreRead = function(v) { _restoreRead = v; };
_state.setBootView = function(v) { currentView = setBootView(v); };
_state.getBootIntoVision = function() { return _bootIntoVision; };
_state.clearBootIntoVision = function() { _bootIntoVision = false; };
_state.setCommentTyped = function(v) { commentTyped = v; };
_state.getRestoreKey = function() { return RESTORE_KEY; };
_state.getCommentEditor = function() { return commentEditor; };
_state.setCurrentView = function(v) { currentView = v; };
_state.setAgendaTickCtx = function(ctx) { agendaTickCtx = ctx; };
// The record descriptor and the view flip together in the app (switchView);
// tests that stage the Vision without a switch set both.
_state.setMapKind = function(kind) { mapRecord = { kind }; currentView = kind === 'vision' ? 'vision' : (currentView === 'vision' ? 'mindmap' : currentView); };
_state.getMapKind = function() { return mapRecord.kind; };
_state.setWeekBehindVisionUnopened = function(v) { _weekBehindVisionUnopened = v; };
_state.setStatsPanelOpen = function(v) { _statsPanelOpen = v; };
_state.getRecordSwapSeq = function() { return _recordSwapSeq; };
_state.isSwapPending = function() { return _recordSwapsInFlight > 0; };
_state.setWindowInnerWidth = function(v) { window.innerWidth = v; };
_state.triggerKeydown = function(e) { _windowKeydownHandler(e); };
// hoveredNodeId / kbFocusId are module-level \`let\`s - the hotkeys read the first
// and the arrow keys write the second, so both need an accessor to test.
_state.setHoveredNode = function(id) { hoveredNodeId = id; };
_state.getHoveredNode = function() { return hoveredNodeId; };
_state.getKbFocus = function() { return kbFocusId; };
// The mouse position and the hit test behind resyncHoverToPointer: the mock
// document has neither a pointer nor a layout to ask.
_state.setMouseOver = function(nodeId) {
  _mousePos = nodeId === undefined ? null : { x: 10, y: 10 };
  document.elementFromPoint = () => (nodeId ? { closest: () => ({ getAttribute: () => nodeId }) } : null);
};
_state.resyncHover = function() { resyncHoverToPointer(); };
_state.setKbFocusId = function(id) { kbFocusId = id; };
_state.getDayFilter = function() { return activeDayFilter; };
_state.getElement = function(id) { return document.getElementById(id); };
_state.openSettings = function() { openSettings(); };
_state.closeSettings = function() { closeSettings(); };
_state.isSettingsOpen = function() { return isSettingsOpen(); };
_state.selectSettingsTab = function(name) { selectSettingsTab(name); };
_state.getSettingsTab = function() { return settingsActiveTab; };
_state.animateSettingsHeight = function() { animateSettingsHeight(); };
_state.refreshDataSummary = function() { return refreshDataSummary(); };
_state.setActiveDayFilter = function(v) { activeDayFilter = v; };
_state.setHorizonFilter = function(v) { activeHorizonFilter = v; };
_state.getHorizonFilter = function() { return activeHorizonFilter; };
_state.getHorizonFilterOrder = function() { return HORIZON_FILTER_ORDER; };
_state.getVisionWeekOnlyFields = function() { return VISION_WEEK_ONLY_FIELDS; };
_state.setViewLevel = function(v) { currentViewLevel = v; pebblesExtraDepth = 0; };
_state.closeViewLevels = function() { closeViewLevels(); };
_state.getViewLevel = function() { return currentViewLevel; };
_state.getZoom = function() { return zoom; };
_state.setZoom = function(v) { zoom = v; };
_state.applyTransform = function() { applyTransform(); };
_state.getPan = function() { return { x: panX, y: panY }; };
_state.setPan = function(x, y) { panX = x; panY = y; };
_state.getZoomBounds = function() { return { ZOOM_MIN, ZOOM_MAX, ZOOM_DEFAULT }; };
_state.getActiveDayFilter = function() { return activeDayFilter; };
_state.setAgendaActiveTab = function(v) { agendaActiveTab = v; };
_state.getAgendaActiveTab = function() { return agendaActiveTab; };
_state.setTodayWeekKey   = function(k) { _todayWeekKeyOverride = k; };
_state.getLoadWeekIDB = function() { return loadWeekIDB; };
_state.setLoadWeekIDB = function(f) { loadWeekIDB = f; };
_state.resetNameMemory = function() { resetNameMemory(); };
_state.setLastKnownDate = function(day, wk) { _lastKnownDay = day; _lastKnownWeekKey = wk; };
_state.getLastKnownDate = function() { return { day: _lastKnownDay, weekKey: _lastKnownWeekKey }; };
_state.clearTodayWeekKeyOverride = function() { _todayWeekKeyOverride = null; };
_state.resetView         = async function() { return resetView(); };
_state.getIDBStore = function() { return _idbStore; };
_state.clearIDBStore = function() { for (const k in _idbStore) delete _idbStore[k]; };
_state.getBranchConfig = function() { return BRANCH_CONFIG; };
_state.getBranchColors = function() { return BRANCH_COLORS; };
_state.getViewTabs = function() { return VIEW_TABS; };
_state.resetPlaygroundNudge = function() { _playgroundNudgeDone = false; _playgroundNudgeShown = false; _playgroundNudgeOwed = false; _visionNudgeDone = false; _visionNudgeShown = false; _playgroundNudgeKind = null; };
_state.setPlaygroundNudgeDone = function(v) { _playgroundNudgeDone = v; };
_state.resetTips = function() { _tipsEnabled = true; _tipsSeen = {}; _coachmarkVisible = false; };
_state.setCoachmarkVisible = function(v) { _coachmarkVisible = v; };
_state.setColorPickerBranch = function(v) { colorPickerBranch = v; };
// Signed-in identity for the root node's derived name. Both '' = signed out.
_state.setGoogleUser = function(displayName, email, photoLink) {
  googleUserName  = displayName || '';
  googleUserEmail = email || '';
  googleUserPhoto = photoLink || '';
  // Mirrors showSignedInAvatar, so the initials tiers behave as they do live.
  googleUserInitials = (displayName || email) ? getInitials(displayName || email) : '';
};
_state.resetSyncState = function() {
  googleAccessToken = null;
  _driveSessionStarted = false;
  driveFileIdCache.clear();
  lastSyncedHash.clear();
  lastSeenRemoteHash.clear();
  etagCache.clear();
  colorsSyncedHash = null;
  lastSeenRemoteColorsHash = null;
  visionSyncedHash = null;
  lastSeenRemoteVisionHash = null;
  visionHistorySyncedHash = null;
  visionHistoryPulled = false;
  lastSeenRemoteVisionHistoryHash = null;
  forgetVisionHistory();
  _changesPageToken = null;
  _undoRedoForcePush = new Set();
  _remoteOriginIds.clear();
  clearAllSyncDebounceTimers();
  if (tokenRenewalTimer) { clearInterval(tokenRenewalTimer); tokenRenewalTimer = null; }
  _cancelRefreshRetry();
  syncStatus = 'disconnected';
  _identityGate = null;
  _interactiveSignIn = false;
};
_state.getIdentityGate = function() { return _identityGate; };
_state.startDriveSessionReal = function() { return _realStartDriveSession(); };
_state.setInteractiveSignIn = function(v) { _interactiveSignIn = !!v; };
_state.getChangesPageToken = function() { return _changesPageToken; };
_state.setChangesPageToken = function(t) { _changesPageToken = t; };
_state.getSyncStatus = function() { return syncStatus; };
_state.setSyncStatus = function(s) { syncStatus = s; };
_state.getDriveSessionStarted = function() { return _driveSessionStarted; };
_state.verifyRenewedIdentity = function() { return _verifyRenewedIdentity(); };
_state.setDriveSessionStarted = function(v) { _driveSessionStarted = !!v; };
_state.pkceSessionKey = PKCE_SESSION_KEY;
_state.hasRefreshRetryPending = function() { return _refreshRetryTimer !== null; };
_state.getUndoRedoForcePush = function() { return _undoRedoForcePush; };
_state.recordRemoteArrivals = function(wk, local, merged) { _recordRemoteArrivals(wk, local, merged); };
_state.getRemoteOriginIds = function(wk) { return _remoteOriginIds.get(wk) || null; };
_state.clearRemoteOriginIds = function() { _remoteOriginIds.clear(); };
_state.isImportPending = function() { return isImportPending(); };
_state.flushAllPendingSyncToDrive = function() { return flushAllPendingSyncToDrive(); };
_state.getSyncDebounceTimerKeys = function() { return [...syncDebounceTimers.keys()]; };
_state.setSyncDebounceTimer = function(wk) {
  syncDebounceTimers.set(wk, setTimeout(() => {}, 60000));
};
// Run fn with a signed-in token and syncWeekToDrive/syncColorsToDrive replaced
// by recorders, so teardown-flush tests can assert which weeks were pushed.
_state.withStubbedUploads = async function(collector, fn) {
  const prevToken = googleAccessToken;
  const prevWeek = syncWeekToDrive;
  const prevColors = syncColorsToDrive;
  googleAccessToken = 'test-token';
  syncWeekToDrive = async (wk) => { collector.push(wk); };
  syncColorsToDrive = async () => {};
  try { return await fn(); }
  finally {
    googleAccessToken = prevToken;
    syncWeekToDrive = prevWeek;
    syncColorsToDrive = prevColors;
  }
};
_state.setUndoRedoForcePush = function(v) {
  _undoRedoForcePush = (v == null) ? new Set() : (v instanceof Set ? v : new Set([v]));
};
_state.getAccessToken = () => googleAccessToken;
_state.setAccessToken = (t) => { googleAccessToken = t; };
_state.takeSnapshot = function() { return takeSnapshot(); };
_state.realInitDriveSync = function(...a) { return _realInitDriveSync(...a); };
_state.forgetDriveAccountCaches = function() { _forgetDriveAccountCaches(); };
_state.setLastSeenRemoteVisionHistoryHash = function(v) { lastSeenRemoteVisionHistoryHash = v; };
// Resolves when every save and merge queued on the history record's own lock has
// landed, the saves a decision queues after it included: a test waits on the
// real thing instead of a timer.
_state.settleVisionHistory = async function() {
  for (let i = 0; i < 50; i++) {
    await Promise.resolve();
    const tail = _weekLocks.get(VISION_HISTORY_KEY);
    if (!tail) return;
    await tail;
  }
};
_state.startVisionHistoryWhenIdle = function() { return startVisionHistoryWhenIdle(); };
_state.handleResetTokenMismatch = function(tok) { return _handleResetTokenMismatch(tok); };
_state.getDriveFileMissKeys = function() { return [..._driveFileMissSince.keys()]; };
_state.useRealIDB = function(v) {
  _useMockIDB = !v;
  _db = null;
  _dbPromise = null;
  updateIDBMethods();
};
_state.getScheduleSyncedHash = function() { return scheduleSyncedHash; };
_state.getVisionSyncedHash = function() { return visionSyncedHash; };
_state.setVisionSyncedHash = function(v) { visionSyncedHash = v; };
_state.getLastSeenRemoteVisionHash = function() { return lastSeenRemoteVisionHash; };
_state.getReviewBarOn = function() { return _reviewBarOn; };
_state.getReviewStepId = function() { return _reviewStepId; };
_state.getReviewCommitAnswer = function() { return _reviewCommitAnswer; };
_state.setReviewEditId = function(v) { _reviewEditId = v; };
_state.getFocusedBranchId = function() { return focusedBranchId; };
_state.getVisionHistoryPulled = function() { return visionHistoryPulled; };
_state.setVisionHistoryPulled = function(v) { visionHistoryPulled = v; };
_state.getVisionHistorySyncedHash = function() { return visionHistorySyncedHash; };
_state.setVisionHistorySyncedHash = function(v) { visionHistorySyncedHash = v; };
_state.getLastSeenRemoteVisionHistoryHash = function() { return lastSeenRemoteVisionHistoryHash; };
_state.getVisionHistory = function() { return visionHistory; };
_state.setVisionHistory = function(v) { visionHistory = v; };
_state.getVisionHistorySyncTimer = function() { return visionHistorySyncDebounceTimer; };
_state.getDataRecords = function() { return DATA_RECORDS; };
_state.getVisionSyncTimer = function() { return visionSyncDebounceTimer; };
_state.clearVisionSyncTimer = function() {
  if (visionSyncDebounceTimer) clearTimeout(visionSyncDebounceTimer);
  visionSyncDebounceTimer = null;
};
_state.wKeyForDriveFileName = function(name) { return _wKeyForDriveFileName(name); };
_state.getAgendaTabOrder = function() { return AGENDA_TAB_ORDER; };
_state.getVisibleAgendaTabOrder = function() { return agendaTabOrder(); };
_state.getVisibleDayFilterOrder = function() { return dayFilterOrder(); };
_state.setDayFilter = function(d) { activeDayFilter = d; };
_state.getSchedule = function() { return scheduleData; };
_state.setSchedule = function(v) { scheduleData = v; };
_state.resetIDB = function() {
  _db = null;
  _dbPromise = null;
};
_state.saveWeekIDB = function(wk, data) {
  _idbStore['week-' + wk] = data;
  return Promise.resolve();
};
_state.loadWeekIDB = function(wk) {
  return Promise.resolve(_idbStore['week-' + wk] ?? null);
};
_state.saveValueIDB = function(key, val) {
  _idbStore['val-' + key] = val;
  return Promise.resolve();
};
_state.loadValueIDB = function(key) {
  return Promise.resolve(_idbStore['val-' + key] ?? null);
};
_state.setDriveFileId = function(wk, id) {
  driveFileIdCache.set(wk, id);
};
_state.getDriveFileId = function(wk) {
  return driveFileIdCache.get(wk) ?? null;
};
_state.persistDriveFileIds = function() { persistDriveFileIds(); };
_state.loadDriveFileIds = function(email) { loadDriveFileIds(email); };
_state.forgetDriveFileId = function(key) { forgetDriveFileId(key); };
_state.resolveDriveFileId = function(wk) { return getDriveFileId(wk); };
_state.setLastSyncedHash = function(wk, hash) {
  lastSyncedHash.set(wk, hash);
};
_state.getLastSeenRemoteHash = function(wk) {
  return lastSeenRemoteHash.has(wk) ? lastSeenRemoteHash.get(wk) : null;
};
_state.getPendingRemoteMerge = function() { return pendingRemoteMerge; };
_state.clearPendingRemoteMerge = function() { pendingRemoteMerge = null; };
_state.setPendingRemoteMerge = function(wKey, remoteData) {
  pendingRemoteMerge = { wKey, remoteData };
};

// Atomic-op depth and the upload keys it parks are module-level \`let\`s; the
// visibility teardown has to be able to prove it drained both.
_state.getAtomicOpsDepth = function() { return _atomicOpsDepth; };
_state.setAtomicOpsDepth = function(v) { _atomicOpsDepth = v; };
_state.getPendingUploadKeys = function() { return [..._pendingUploadKeys]; };
_state.addPendingUploadKey = function(wk) { _pendingUploadKeys.add(wk); };
// isAtomicOpActive is stubbed to false above so existing tests stay simple;
// restore the real one where the depth is what is under test.
_state.useRealAtomicOpGuard = function(v) {
  isAtomicOpActive = v ? (() => _atomicOpsDepth > 0) : (() => false);
};
_state.fireVisibilityChange = function(state) {
  document.visibilityState = state;
  return _syncVisibilityHandler();
};
_state.flushOnTeardown = function() { return _flushOnTeardown(); };
_state.getOfflineUploadQueue = function() { return [..._offlineUploadQueue]; };
_state.offlineQueueSettled = function() { return _offlineQueueWrite; };
_state.clearOfflineUploadQueue = function() { _offlineUploadQueue.clear(); };
_state.abortActiveDrag = function() { return abortActiveDrag(); };
_state.getDragState = function() { return dragState; };
// Viewport vars are module-level \`let\`s; tests that convert client → world
// coordinates need to pin them (zoom defaults to 0.6).
_state.setViewport = function({ panX: px = 0, panY: py = 0, zoom: z = 1 } = {}) {
  panX = px; panY = py; zoom = z;
};
// Stages a press that began on the root node, then resolves it exactly as the
// pointerup handler does. panStart* are module-level \`let\`s, so the pan origin
// has to be pinned from in here.
_state.endCenterPan = function({ startX = 0, startY = 0, clientX = 0, clientY = 0, pointerType = 'mouse' } = {}) {
  panningFromCenter = true;
  panStartX = startX; panStartY = startY;
  panStartPanX = panX; panStartPanY = panY;
  endCenterPan({ clientX, clientY, pointerType });
};

// dragState is a module-level \`let\`, so it is invisible on the sandbox object.
// Expose a setter so drag/drop tests can stage a drag without real pointer events.
_state.setDragState = function(patch) {
  dragState = {
    activeNodeId: null,
    startX: 0, startY: 0,
    rectLeft: 0, rectTop: 0,
    cursorStartWorldX: 0, cursorStartWorldY: 0,
    initialPositions: {},
    layoutPositions: {},
    descendantSet: new Set(),
    ...patch,
  };
};

// Initialize app state
currentLang = 'en';
currentWeekKey = '2026-01';
weekData = defaultWeekData();
rebuildNodeMap();
`;

vm.runInContext(scriptCode + stateAccessors, sandbox);

sandbox._state.sandbox = sandbox;

// Re-export the pure utility functions for use in tests
export const openDB = (...args) => sandbox.openDB(...args);
export const loadWeekIDB = (...args) => sandbox.loadWeekIDB(...args);
export const saveWeekIDB = (...args) => sandbox.saveWeekIDB(...args);
export const deleteWeekIDB = (...args) => sandbox.deleteWeekIDB(...args);
export const listWeekKeysIDB = (...args) => sandbox.listWeekKeysIDB(...args);
export const loadValueIDB = (...args) => sandbox.loadValueIDB(...args);
export const saveValueIDB = (...args) => sandbox.saveValueIDB(...args);
export const deleteValueIDB = (...args) => sandbox.deleteValueIDB(...args);
export const loadWeek = (...args) => sandbox.loadWeek(...args);
export const saveWeek = (...args) => sandbox.saveWeek(...args);
export const runMigrationIfNeeded = (...args) => sandbox.runMigrationIfNeeded(...args);
export const maybeSeedPlayground = (...args) => sandbox.maybeSeedPlayground(...args);
export const clearWeek = (...args) => sandbox.clearWeek(...args);
export const checkDateRollover = (...args) => sandbox.checkDateRollover(...args);

export const {
  isDevResetAllowed,
  normalizeImportPending,
  importPushDecision,
  hoverHintId,
  hintIdsByPriority,
  getISOWeek,
  weeksInYear,
  offsetWeek,
  weekKey,
  parseWeekKey,
  weekKeysByProximity,
  // Occurrence math
  nextOccurrence,
  occurrencesInRange,
  occurrencesBefore,
  // Schedule store
  canSendToDate,
  sendSubtreeOverCap,
  sendNodeToDate,
  updateScheduleEntry,
  setEntryPriority,
  renameScheduleEntry,
  pullOccurrenceIntoWeek,
  // Drive sync
  scheduleContentHash,
  mergeSchedule,
  syncScheduleToDrive,
  syncScheduleFromDrive,
  // Vision record
  emptyVision,
  stripVisionNode,
  validateAndRepairVision,
  loadVision,
  saveVision,
  effectiveVisionLink,
  resolveVisionLink,
  visionLookup,
  refreshVisionLookup,
  _setVisionLookup,
  rememberedVisionLink,
  buildNameMemory,
  refreshNameMemoryWeek,
  refreshNameMemoryWeekFromIDB,
  mergeRemoteVision,
  onPeerVisionSaved,
  syncVisionToDrive,
  syncVisionFromDrive,
  // Vision history record
  emptyVisionHistory,
  validateAndRepairVisionHistory,
  mergeVisionHistory,
  visionHistoryContentHash,
  visionHistoryReady,
  loadVisionHistory,
  saveVisionHistory,
  forgetVisionHistory,
  clearVisionHistory,
  flushAllPendingSyncToDrive,
  mergeRemoteVisionHistory,
  onPeerVisionHistorySaved,
  visionReviewOrder,
  visionReviewPending,
  takeVisionSnapshot,
  startVisionReview,
  recordReviewDecision,
  pauseVisionReview,
  finishVisionReview,
  visionReviewCounts,
  discardVisionReview,
  visionReviewMenuState,
  visionDotReason,
  visionReviewState,
  visionReviewReason,
  syncCenterReviewDot,
  centerReviewDotRadius,
  readVisionOpened,
  refreshVisionDot,
  showNextStepNudge,
  syncVisionHistoryToDrive,
  syncVisionHistoryFromDrive,
  importCarriesRecord,
  isVisionInView,
  isWeekInMemory,
  saveMapRecord,
  seedVisionFromWeek,
  loadVisionForView,
  openVisionIntoView,
  swapMapRecordFor,
  onPeerWeekSaved,
  weekActionClearWeek,
  openBaselinePanel,
  setHorizon,
  setCollapsed,
  collapsedCount,
  edgeEndpoints,
  focusBranch,
  clearBranchFocus,
  focusedNodeIds,
  isCollapsedInView,
  expandInView,
  mindmapNodeBounds,
  applyHorizon,
  applyExtendHorizon,
  extendHorizon,
  isHorizonDue,
  canExtendHorizon,
  isGoalHorizon,
  canBeAchieved,
  horizonFilterKey,
  horizonFilterMatchSet,
  visionHorizonIcon,
  visionDueIcon,
  weekAnchorIcon,
  addIntentionToWeek,
  computeVisionShare,
  renderStatsPanel,
  // Vision serving
  computeVisionServing,
  visionServing,
  refreshVisionServing,
  clearVisionServing,
  scanWeekVisionLinks,
  servingLineText,
  visionStarvingIcon,
  weekKeyForDate,
  isStatsLeaf,
  setVisionLink,
  visionHasIntention,
  visionPickerRows,
  filterVisionPickerRows,
  openVisionLinkPicker,
  isVisionLinkPickerOpen,
  effectiveHorizon,
  // Delete semantics
  weekKeyForDayString,
  deleteOccurrence,
  deleteScheduleSeries,
  isSeriesEntry,
  confirmDeleteOccurrence,
  // Later tab
  getLaterOccurrences,
  primeLaterBuried,
  laterFloorDate,
  formatDayLabel,
  laterMonthKey,
  laterMonthLabel,
  formatLaterRowDate,
  laterRowNode,
  materialiseWeek,
  weekDayStrings,
  emptySchedule,
  occurrenceNodeId,
  validateAndRepairSchedule,
  loadSchedule,
  saveSchedule,
  genId,
  isValidNodeId,
  nodeGroupEl,
  defaultWeekData,
  validateAndRepair,
  animatePanTo,
  // Status-propagation functions
  startAddNode,
  // Agent bridge (phase b)
  bridgeRunTool,
  bridgeHandleCall,
  bridgeConnect,
  bridgeDisconnect,
  bridgeHmac,
  bridgeSocketUrl,
  bridgePairCode,
  bridgeUnpair,
  bridgeUpdateHintKey,
  bridgeServerVerdict,
  bridgeCompareVersions,
  bridgeUnknownToolMessage,
  bridgeManifest,
  bridgeAddCmd,
  loadBridgeRecord,
  saveBridgeRecord,
  forgetBridge,
  projectWeek,
  projectTask,
  projectIntention,
  commentHasUnsafeLink,
  bridgeNotifyWeekSaved,
  bridgeNotifyVisionHistorySaved,
  // Shared action bodies (agent bridge phase a)
  createTask,
  insertChildTask,
  applyLabelEdit,
  applyStatus,
  setPriority,
  cyclePriority,
  setReusable,
  toggleReusableNode,
  createBranch,
  setBranchColor,
  writeComment,
  computeAgendaGroups,
  liveOccurrenceEntry,
  cancelEdit,
  deleteNode,
  setStatus,
  syncStatusUp,
  subtreeHasDropped,
  findNode,
  rebuildNodeMap,
  isLeafActivity,
  getCounterChild,
  getTickInfo,
  nextOpenTick,
  pickRepresentativeTick,
  createTickChild,
  sortTickChildren,
  setTickDay,
  getScheduledTickRows,
  getPriorityScale,
  getPriorityWeight,
  getDescendantIds,
  // Day-child functions
  dayFilterMatches,
  dayFilterMatchSet,
  parseTodoDays,
  stripDayGroups,
  localizeDayGroups,
  nodeDisplayLabel,
  dayAbbr,
  resolveMagicDayTokens,
  magicTokenTargetWeek,
  hasNowToken,
  pinToTopOfAgenda,
  restoreToAgendaOrder,
  agendaRowsForNode,
  setActivityDays,
  createDayChild,
  dayLeafNodeId,
  taskDayMode,
  repairMixedDayForm,
  commitEdit,
  applyMagicLabel,
  migrateDayCounters,
  transferReusable,
  computeLayout,
  stepPebbles,
  cycleViewLevel,
  getNodeSize,
  makeNodeGroup,
  ensureVisionServing,
  settleVisionServing,
  servingLineFor,
  updateCounter,
  addBranch,
  deleteBranch,
  applyBranchColor,
  updateSummary,
  _computeSummarySignature,
  computeWeekStats,
  _weekCompletion,
  openStatsPanel,
  closeStatsPanel,
  applyTranslations,
  // Agenda helpers
  isoWeekPos,
  sortDayChildren,
  getAgendaAncestorChain,
  getAgendaNodeLabel,
  getAgendaItems,
  getOverdueItems,
  getAnyDayItems,
  getDroppedItems,
  isAgendaRowNode,
  computeDayReschedule,
  applyDayReschedule,
  rescheduleTargetKind,
  rescheduleWeekMoves,
  weekDistance,
  localDateStr,
  tabDateString,
  // Agenda group ordering
  loadAgendaGroupOrder,
  saveAgendaGroupOrder,
  applyAgendaOrder,
  // CRDT & Sync
  mergeWeekData,
  migrateCrdt,
  withWeekLock,
  // Multi-tab (Option B) - local sync peer
  _weekContentSig,
  hasEditingNode,
  applyRemoteMerge,
  // Drag & drop
  handleNodeDrop,
  rebindNode,
  // Transfers
  transferUnfinished,
  moveNodeToWeek,
  canMoveToPrevWeek,
  orderedInsertIndex,
  // Onboarding _demo drop-on-touch
  touchNode,
  // Layout stamp (_posTs) - position changes, never content
  touchLayout,
  // Onboarding cleanup
  clearExampleTasks,
  hasDemoActivityNodes,
  relabelDemoNodes,
  // Onboarding nudge
  shouldShowPlaygroundNudge,
  playgroundUserNodeCount,
  dismissPlaygroundNudge,
  // Coachmark hints (Part B)
  tipsEnabled,
  setTipsEnabled,
  isHintSeen,
  markHintSeen,
  shouldShowHint,
  replayTips,
  // History
  takeSnapshot,
  undo,
  redo,
  // Node comments
  planCommentWrite,
  openCommentDialog,
  openEntryCommentDialog,
  closeCommentDialog,
  persistCommentDraft,
  loadCommentEditor,
  buildCommentSchema,
  commentTextToDoc,
  commentDocToText,
  commentTextSlice,
  toggleCommentCheck,
  commentEnterCommand,
  commentLiftAtStart,
  commentToggleAtCaret,
  commentInputRuleList,
  commentBlockToggle,
  shouldPrefetchCommentEditor,
  commentEditorText,
  commentViewportBox,
  shouldPinPanelCaption,
  readViewRestore,
  saveViewStateOnLeave,
  reloadApp,
  reloadAppFresh,
  refreshOpenComment,
  cssFontSizeInPt,
  commentToolbarState,
  isTypingTarget,
  tokenizeComment,
  serializeComment,
  isSafeCommentUrl,
  buildCommentInline,
  commentVisibleLength,
  commentPreview,
  // UI & Action Logic
  showContextMenu,
  hideContextMenu,
  applyTheme,
  currentThemePref,
  resolveTheme,
  migrateThemeToSystem,
  getThemeColors,
  deriveBranchPalette,
  t,
  recordKey,
  // Center node + week bar
  canShowAvatarPhoto,
  formatWeekParts,
  formatWeekLabel,
  roundedRectPathD,
  // Storage
  fnv1a32,
  weekContentHash,
  colorsContentHash,
  sanitizeColorsData, isKnownLang,
  onboardingSettings,
  mergeRemoteOnboarding,
  readBoolPref,
  writeBoolPref,
  readTipsSeen,
  writeTipsSeen,
  loadBranchColors,
  saveBranchColors,
  bootstrapColorsSettings,
  // Color picker
  hexToHsv,
  hsvToHex,
  // View switching
  switchView, setLanguage, viewTabTarget, setViewTabPress,
  // Edge drawing
  taperedPathD,
  // Zoom
  zoomAt,
  recomputeZoomBounds,
  // Import
  normalizeImportKey,
  // Network guards
  netFetch,
  isDefinitelyOffline,
  requestAssetUpdateCheck,
  checkForAssetUpdate,
  requestPersistentStorage,
  // Quiet Refresh
  parseAssetVersionHeaders,
  buildRestorePayload,
  validateRestorePayload,
  isAppQuiescent,
  isPendingReloadOwed,
  _noteStaleShell,
  _noteProbedVersion,
  shouldShowUpdateBanner,
  // Google Drive Sync
  attemptSilentRestore,
  verifyDriveIdentity,
  handleAuthCode,
  // Duplicate-file resolution
  pickDriveSurvivor,
  listAllDriveWeekFiles,
  authFetch,
  driveApiRequest,
  syncWeekFromDrive,
  syncWeekToDrive,
  syncColorsFromDrive,
  _uploadColorsToDrive,
  pollDriveMeta,
  pollDriveChanges,
  silentRefresh,
  exchangeToken,
  purgeLegacyRefreshToken,
  signOut,
  signOutAndClear,
  devResetApp,
  importAllData,
  exportAllData,
  shouldRefitForExtentChange,
  mindmapContentExtent,
  fitMindmapView,
  refitForResize,
  viewMovedSinceFit,
  _state,
} = sandbox;

export const triggerKeydown = (e) => sandbox._state.triggerKeydown(e);
export const setHoveredNode = (id) => sandbox._state.setHoveredNode(id);
export const getHoveredNode = () => sandbox._state.getHoveredNode();
export const panState = () => sandbox._state.getPanState();
export const endPan = () => sandbox._state.endPan();
export const sandboxGlobal = sandbox;

export const BRANCH_CONFIG = sandbox._state.getBranchConfig();
export const BRANCH_COLORS = sandbox._state.getBranchColors();
