// Agent bridge, page side (docs/specs/agent-bridge.md): handshake, loopback
// only, queue order, every tool through the app's own functions, one undo
// entry per write, projection, week lock.
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  _state, genId, defaultWeekData, findNode, rebuildNodeMap, getTickInfo,
  bridgeRunTool, bridgeConnect, bridgeDisconnect, bridgeUnpair, bridgeUpdateHintKey,
  bridgeServerVerdict, bridgeCompareVersions, bridgeUnknownToolMessage, bridgeManifest,
  bridgeSocketUrl, bridgeAddCmd, loadBridgeRecord, saveBridgeRecord, projectWeek, commentHasUnsafeLink, bridgeNotifyWeekSaved,
  withWeekLock, undo, redo, setActivityDays, offsetWeek, BRANCH_COLORS,
  mergeWeekData, applyRemoteMerge, weekContentHash, reloadAppFresh,
  emptyVisionHistory, loadVisionHistory, forgetVisionHistory, startVisionReview, pauseVisionReview,
  saveVisionHistory, bridgeNotifyVisionHistorySaved, visionReviewState,
} from './setup.js';

// The Vision's first-open tip is the coachmarks' to test; here it would only
// sit over the view and take the first Esc.
beforeEach(() => _state.setTipsSeen({ vision: true }));
import nodeCrypto from 'node:crypto';
import nodeFs from 'node:fs';
import { Relay, memoryPairings } from '../mcp/core.js';

const sandbox = _state.sandbox;

// ── Wire: page sockets to real relays (mcp/core.js) ──
// A FakeSocket to a port with a relay behind it talks to that relay in
// process, so the page's WebCrypto and the server's node:crypto meet for real.
// A port without one never opens, like nothing listening.
const ORIGIN = 'http://localhost:5000';
let sockets;
let servers; // port -> { relay, tab, ws }
class FakeSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = null;
    sockets.push(this);
    const srv = servers.get(this.port);
    if (srv) queueMicrotask(() => this._attach(srv));
  }
  get port() { return Number(new URL(this.url).port); }
  _attach(srv) {
    const page = this;
    srv.ws = {
      send: s => { const f = JSON.parse(s); queueMicrotask(() => page.receive(f)); },
      // Frames sent before the close still arrive, as on a real socket.
      close: (code, reason) => queueMicrotask(() => { page.closed = { code, reason }; page.drop(reason, code); }),
    };
    srv.tab = srv.relay.onOpen(srv.ws, srv.origin || ORIGIN);
    this.srv = srv;
    this.onopen && this.onopen();
  }
  send(s) { const f = JSON.parse(s); this.sent.push(f); if (this.srv && !this.closed) this.srv.relay.onMessage(this.srv.tab, s); }
  close(code, reason) {
    if (this.closed) return;
    this.closed = { code, reason };
    if (this.srv) this.srv.relay.onClose(this.srv.tab);
    queueMicrotask(() => this.drop(reason, code));
  }
  async receive(frame) { if (!this.closed || frame.type === 'call') await this.onmessage({ data: JSON.stringify(frame) }); }
  async drop(reason = '', code = 1006) { if (this._dropped) return; this._dropped = true; await this.onclose({ reason, code }); }
}

const settle = () => new Promise(r => setTimeout(r, 2));
async function until(cond, ms = 2000) {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('timed out waiting'); await settle(); }
}

// The server release the page knows; a test server is current unless told otherwise.
const SERVER_LATEST = JSON.parse(nodeFs.readFileSync(new URL('../mcp/package.json', import.meta.url), 'utf8')).version;
function serve(port, { client = 'claude-code', pairings = memoryPairings(), version = SERVER_LATEST, install = 'npx' } = {}) {
  const srv = { relay: new Relay({ pairings, clientName: () => client, version, install }), tab: null, ws: null };
  servers.set(port, srv);
  return srv;
}
const socketOn = port => sockets.filter(s => s.port === port).at(-1);

// The confirm dialog, stubbed: the last one shown, and whether it is open.
let dialog;
function stubDialog() {
  dialog = null;
  sandbox.showAppConfirm = opts => { dialog = { ...opts, open: true }; };
  sandbox.window.isAppConfirmOpen = id => !!dialog?.open && (!id || id === dialog.id);
  sandbox.window.closeAppConfirm = () => { if (dialog?.open) { dialog.open = false; dialog.onCancel?.(); } };
}
const allow = () => { dialog.open = false; return dialog.onConfirm(); };
const deny = () => sandbox.window.closeAppConfirm();

function turnOn() {
  saveBridgeRecord({ ...loadBridgeRecord(), enabled: true, explained: true });
  bridgeConnect();
}

// Pairs through the server on `port` and returns the page's socket to it.
async function pairVia(port) {
  const srv = servers.get(port);
  await until(() => srv.tab && srv.relay.hasAnyTab());
  const req = await srv.relay.requestPairing();
  expect(req.kind).toBe('pairing');
  await until(() => dialog?.open);
  await allow();
  await until(() => srv.relay.pickTab());
  return { ws: socketOn(port), req, srv };
}

// A second agent app on a paired computer: the page asks once, by name.
async function letIn(srv) {
  await until(() => dialog?.open && dialog.id === 'bridge-agent', 5000);
  await allow();
  await until(() => srv.relay.pickTab());
}

async function pairedSocket() {
  serve(47831);
  turnOn();
  return (await pairVia(47831)).ws;
}
// A call as the server sends it; resolves when the page has answered.
const serverCall = (ws, frame) => ws.receive({ type: 'call', ...frame });

// ── Week fixture ──
const branchId = () => _state.get().nodes.find(n => n.type === 'branch').id;
function addActivity(label, props = {}, parentId = branchId()) {
  const id = genId();
  const parent = findNode(parentId);
  _state.get().nodes.push({
    id, type: 'activity', branch: parent.branch || parent.id, label, parent: parentId,
    children: [], done: false, unplanned: false, priority: null, reusable: false, _ts: 1, ...props,
  });
  parent.children.push(id);
  rebuildNodeMap();
  return id;
}
// validateAndRepair, run on every snapshot, writes the missing `_posTs: 0`
// default; it is no change of content, so the comparison leaves it out.
const weekJson = () => JSON.stringify(_state.get().nodes.map(({ _posTs, ...n }) => (_posTs ? { ...n, _posTs } : n)));
const undoDepth = () => _state.getUndoStack().length;
const call = (tool, args) => bridgeRunTool(tool, args);
const codeOf = p => p.then(() => 'ok', e => e.code);

// The app's own timers (reconnect backoff, the busy-user poll) run at 1/100
// speed of their real delays, so the real retry path is exercised without
// waiting a second for it. Fake-timer tests see the true delays.
const TIME_SCALE = 100;
const realSandboxSetTimeout = sandbox.setTimeout;

beforeEach(() => {
  sandbox.setTimeout = (fn, ms = 0, ...a) =>
    globalThis.setTimeout(fn, vi.isFakeTimers() ? ms : ms / TIME_SCALE, ...a);
  sockets = [];
  servers = new Map();
  sandbox.WebSocket = FakeSocket;
  sandbox.document.visibilityState = 'visible';
  sandbox.location.host = 'localhost:5000';
  stubDialog();
  _state.reset();
  _state.clearLocalStorage();
  _state.set(defaultWeekData());
  _state.setWeekKey('2026-45');
  _state.setActiveDayFilter(null);
  _state.setEditState(null);
  _state.setSchedule({ entries: [], tombstones: [], crdtVersion: 0 });
});

afterEach(() => {
  bridgeDisconnect();
  sandbox.setTimeout = realSandboxSetTimeout;
  vi.useRealTimers();
});

describe('record', () => {
  test('a v1 record keeps its switch and drops port and token', () => {
    _state.setLocalStorage('zenit-week-bridge', { enabled: true, port: 47831, token: 'abcdefghijklmnopqrstuvwxyz012345' });
    expect(loadBridgeRecord()).toEqual({ enabled: true, explained: true, pairingId: '', key: '', pairedAt: '', agents: null });
  });

  test('a tampered record falls back to safe values', () => {
    _state.setLocalStorage('zenit-week-bridge', { enabled: true, pairingId: '<script>', key: 'x' });
    expect(loadBridgeRecord()).toMatchObject({ enabled: true, pairingId: '', key: '' });
  });

  test('sign-out and reset (reloadAppFresh) clear the record', () => {
    saveBridgeRecord({ enabled: true, explained: true });
    const realReload = sandbox.location.reload;
    sandbox.location.reload = () => {};
    try { reloadAppFresh(); } finally { sandbox.location.reload = realReload; }
    expect(_state.getLocalStorage('zenit-week-bridge')).toBeFalsy();
  });
});

describe('connection', () => {
  test('off is off: no socket without an enabled record', () => {
    bridgeConnect();
    expect(sockets).toHaveLength(0);
  });

  test('one scan opens a socket to every port of the range, loopback only', () => {
    turnOn();
    expect(sockets.map(s => s.port)).toEqual([47831, 47832, 47833, 47834, 47835, 47836, 47837, 47838]);
    expect(sockets.every(s => new URL(s.url).hostname === '127.0.0.1')).toBe(true);
    expect(new URL(bridgeSocketUrl(47838)).hostname).toBe('127.0.0.1');
    expect(() => bridgeSocketUrl(1234)).toThrow();
    expect(() => bridgeSocketUrl(47839)).toThrow();
  });

  test('before pairing the page sends only its protocol and visibility', async () => {
    const srv = serve(47831);
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'waiting-agent');
    const sent = socketOn(47831).sent;
    expect(sent).toEqual([{ type: 'open', protocol: 2, visible: true, focused: true }]);
    expect(srv.relay.pickTab()).toBeNull();
  });

  test('presence events reach an unpaired server without the week', async () => {
    serve(47831);
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'waiting-agent');
    _state.fireVisibilityChange('hidden');
    const ws = socketOn(47831);
    expect(JSON.stringify(ws.sent)).not.toContain('2026-45');
  });

  test('a v1 server reads as Update your server; a newer one as Reload', async () => {
    servers.set(47831, { relay: { onOpen: () => ({}), onMessage: () => {}, onClose: () => {} }, tab: null });
    turnOn();
    const ws = await (async () => { await until(() => socketOn(47831).srv); return socketOn(47831); })();
    await ws.drop('handshake timeout', 4002);
    expect(_state.getBridgeStatus().state).toBe('update-server');
    expect(_state.getBridgeStatus().agents).toEqual([{ port: 47831, client: '', state: 'old', install: null }]);
    expect(bridgeUpdateHintKey(_state.getBridgeStatus().agents)).toBe('bridge.state.update-server');
    bridgeDisconnect();
    sockets = [];
    servers = new Map();
    servers.set(47832, { relay: { onOpen: () => ({}), onMessage: () => {}, onClose: () => {} }, tab: null });
    turnOn();
    await until(() => socketOn(47832).srv);
    await socketOn(47832).drop('protocol', 4003);
    expect(_state.getBridgeStatus().state).toBe('reload-app');
  });
});

describe('protocol mismatch names the side to update (setup spec 4.5)', () => {
  test('an older server says how it was installed; the hint follows it', async () => {
    const relay = new Relay({ pairings: memoryPairings(), install: 'mcpb' });
    relay.onMessage = (tab, text) => {
      // A server one protocol behind: what core.js sends on a mismatch.
      if (JSON.parse(text).type === 'open') { tab.ws.send(JSON.stringify({ type: 'mismatch', protocol: 1, install: 'mcpb' })); tab.ws.close(4003, 'protocol'); }
    };
    relay.onOpen = ws => ({ ws });
    servers.set(47831, { relay, tab: null });
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'update-server');
    expect(_state.getBridgeStatus().agents).toEqual([{ port: 47831, client: '', state: 'old', install: 'mcpb' }]);
    expect(bridgeUpdateHintKey(_state.getBridgeStatus().agents)).toBe('bridge.state.update-server-mcpb');
  });

  test('a newer server reads as Reload Zenit Week', async () => {
    const relay = { onOpen: ws => ({ ws }), onClose: () => {}, onMessage: (tab, text) => {
      if (JSON.parse(text).type === 'open') { tab.ws.send(JSON.stringify({ type: 'mismatch', protocol: 3, install: 'npx' })); tab.ws.close(4003, 'protocol'); }
    } };
    servers.set(47831, { relay, tab: null });
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'reload-app');
  });

  test('hints: one per shared install path, both when any cannot say', () => {
    const old = install => ({ port: 1, client: '', state: 'old', install });
    expect(bridgeUpdateHintKey([old('npx'), old('npx')])).toBe('bridge.state.update-server-npx');
    expect(bridgeUpdateHintKey([old('repo')])).toBe('bridge.state.update-server-repo');
    expect(bridgeUpdateHintKey([old('npx'), old('mcpb')])).toBe('bridge.state.update-server');
    expect(bridgeUpdateHintKey([old(null)])).toBe('bridge.state.update-server');
  });
});

describe('pairing (setup spec section 4)', () => {
  test('Allow: both sides show one code, store the key, and the tab becomes ready', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings });
    turnOn();
    const { req, srv } = await pairVia(47831);
    expect(dialog.highlight).toBe(`${req.code.slice(0, 3)} ${req.code.slice(3)}`);
    expect(dialog.body).toContain('claude-code');
    expect(await req.settled).toBe('paired');
    const rec = loadBridgeRecord();
    expect(rec.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pairings.get(ORIGIN)).toMatchObject({ pairingId: rec.pairingId, key: rec.key, origin: ORIGIN });
    expect(srv.relay.pickTab().week).toBe('2026-45');
    expect(_state.getBridgeStatus()).toMatchObject({ state: 'connected', clients: ['claude-code'] });
    // The key never crosses the socket.
    expect(JSON.stringify(socketOn(47831).sent)).not.toContain(rec.key);
  });

  test('repeated requests during one pairing get the same code and one dialog', async () => {
    const srv = serve(47831);
    turnOn();
    await until(() => srv.relay.hasAnyTab());
    let shown = 0;
    const real = sandbox.showAppConfirm;
    sandbox.showAppConfirm = o => { shown++; real(o); };
    const a = await srv.relay.requestPairing();
    const b = await srv.relay.requestPairing();
    expect(b.code).toBe(a.code);
    await until(() => dialog?.open);
    expect(shown).toBe(1);
  });

  test('Deny: no key on either side, and the next request has a new pairing', async () => {
    const pairings = memoryPairings();
    const srv = serve(47831, { pairings });
    turnOn();
    await until(() => srv.relay.hasAnyTab());
    const a = await srv.relay.requestPairing();
    await until(() => dialog?.open);
    deny();
    expect(await a.settled).toBe('denied');
    expect(loadBridgeRecord().key).toBe('');
    expect(pairings.list()).toEqual([]);
    const b = await srv.relay.requestPairing();
    expect(b.kind).toBe('pairing');
    expect(b.settled).not.toBe(a.settled);
  });

  test('a hidden tab gets no dialog', async () => {
    const srv = serve(47831);
    sandbox.document.visibilityState = 'hidden';
    turnOn();
    await until(() => srv.relay.hasAnyTab());
    expect((await srv.relay.requestPairing()).kind).toBe('hidden');
    expect(dialog).toBeNull();
  });

  test('the dialog waits while the user edits', async () => {
    const srv = serve(47831);
    turnOn();
    await until(() => srv.relay.hasAnyTab());
    _state.setEditState({ nodeId: 'x' });
    await srv.relay.requestPairing();
    await new Promise(r => setTimeout(r, 30)); // several busy polls
    expect(dialog).toBeNull();
    _state.setEditState(null);
    await until(() => dialog?.open);
  });

  test('later sessions connect silently with the stored key', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings });
    turnOn();
    await pairVia(47831);
    bridgeDisconnect();
    dialog = null;
    const srv = serve(47831, { pairings });
    turnOn();
    await until(() => srv.relay.pickTab());
    expect(dialog).toBeNull();
    expect(_state.getBridgeStatus().state).toBe('connected');
  });

  test('a site paired through one agent app is paired for the other', async () => {
    const pairings = memoryPairings(); // the shared pairings.json
    serve(47831, { pairings, client: 'claude-ai' });
    const other = serve(47832, { pairings, client: 'claude-code' });
    turnOn();
    await until(() => other.relay.hasAnyTab());
    await pairVia(47831);
    await letIn(other);
    expect(_state.getBridgeStatus().clients).toEqual(['claude-ai', 'claude-code']);
  });

  test('unpaired on the agent side: the page shows it and keeps its key', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings });
    turnOn();
    await pairVia(47831);
    const key = loadBridgeRecord().key;
    bridgeDisconnect();
    pairings.delete(ORIGIN); // zenit-week-mcp unpair
    serve(47831, { pairings });
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'unpaired-remote');
    expect(loadBridgeRecord().key).toBe(key);
  });

  test('Settings Unpair removes the pairing on the server and the key in the page', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings });
    turnOn();
    await pairVia(47831);
    bridgeUnpair();
    expect(pairings.list()).toEqual([]);
    expect(loadBridgeRecord()).toMatchObject({ enabled: true, key: '', pairingId: '' });
  });

  test('a relay in the middle with its own keys: the two codes differ', async () => {
    // The attacker plays page to the real server and server to the page.
    const real = new Relay({ pairings: memoryPairings(), clientName: () => 'claude-code' });
    const attacker = { ws: null, tab: null };
    const toPage = [];
    const realTab = real.onOpen({ send: s => toPage.push(JSON.parse(s)), close: () => {} }, ORIGIN);
    real.onMessage(realTab, JSON.stringify({ type: 'open', protocol: 2, visible: true, focused: true }));
    // The page side: an ordinary server on 47831 the attacker controls.
    const ecdh = nodeCrypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const attNonce = nodeCrypto.randomBytes(32);
    const commit = nodeCrypto.createHash('sha256').update(Buffer.concat([ecdh.getPublicKey(), attNonce])).digest('base64url');
    const fake = {
      relay: {
        onOpen: () => ({}),
        onClose: () => {},
        onMessage: (_t, s) => {
          const f = JSON.parse(s);
          if (f.type === 'open') fake.ws.send(JSON.stringify({ type: 'welcome', protocol: 2, install: 'npx', client: 'claude-code', nonce: 'n'.repeat(43), paired: false }));
          if (f.type === 'pair-key') {
            attacker.pagePub = Buffer.from(f.pub, 'base64url');
            attacker.pageNonce = Buffer.from(f.nonce, 'base64url');
            fake.ws.send(JSON.stringify({ type: 'pair-reveal', pub: ecdh.getPublicKey().toString('base64url'), nonce: attNonce.toString('base64url') }));
          }
        },
      },
    };
    servers.set(47831, fake);
    turnOn();
    await until(() => fake.ws);
    await until(() => _state.getBridgeStatus().state === 'waiting-agent');
    const realReq = real.requestPairing();
    // The attacker answers the real server with a key of its own.
    const ecdh2 = nodeCrypto.createECDH('prime256v1');
    ecdh2.generateKeys();
    real.onMessage(realTab, JSON.stringify({ type: 'pair-key', pub: ecdh2.getPublicKey().toString('base64url'), nonce: nodeCrypto.randomBytes(32).toString('base64url') }));
    fake.ws.send(JSON.stringify({ type: 'pair-start', commit, client: 'claude-code' }));
    await until(() => dialog?.open);
    const serverCode = (await realReq).code;
    expect(dialog.highlight.replace(' ', '')).not.toBe(serverCode);
  });
});

describe('per-agent access', () => {
  // Pairs through claude-code; claude-ai then connects on the paired computer.
  async function twoApps() {
    const pairings = memoryPairings();
    serve(47831, { pairings, client: 'claude-code' });
    const b = serve(47832, { pairings, client: 'claude-ai' });
    turnOn();
    await pairVia(47831);
    await until(() => dialog?.open && dialog.id === 'bridge-agent', 5000);
    return b;
  }
  const ready = () => _state.getBridgeStatus().clients;

  test('the agent that showed the code is allowed; the next one is asked by name', async () => {
    await twoApps();
    expect(loadBridgeRecord().agents).toEqual({ 'claude-code': 'allowed' });
    expect(dialog.title).toContain('claude-ai');
    expect(ready()).toEqual(['claude-code']);
  });

  test('Block shuts the agent out and keeps it out without asking again', async () => {
    const b = await twoApps();
    dialog.open = false;
    dialog.onSecondary();
    await until(() => loadBridgeRecord().agents['claude-ai'] === 'blocked');
    await settle();
    expect(b.relay.pickTab()).toBeFalsy();
    dialog = null;
    sandbox.bridgeConnect();
    await settle(); await settle();
    expect(dialog).toBe(null);
    expect(ready()).toEqual(['claude-code']);
  });

  test('Not now keeps it out for now without recording an answer', async () => {
    const b = await twoApps();
    deny();
    await settle();
    expect(b.relay.pickTab()).toBeFalsy();
    expect(loadBridgeRecord().agents['claude-ai']).toBeUndefined();
  });

  test('Block from the list closes a connected agent; Allow lets it back without a question', async () => {
    const b = await twoApps();
    await allow();
    await until(() => b.relay.pickTab());
    sandbox.bridgeBlockAgent('claude-ai');
    await until(() => ready().length === 1);
    expect(ready()).toEqual(['claude-code']);
    dialog = null;
    sandbox.bridgeAllowAgent('claude-ai');
    await until(() => b.relay.pickTab(), 5000);
    expect(dialog).toBe(null);
  });

  test('a record from before per-agent access lets every agent in once, and remembers them', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings, client: 'claude-code' });
    const b = serve(47832, { pairings, client: 'claude-ai' });
    turnOn();
    await pairVia(47831);
    await letIn(b);
    bridgeDisconnect();
    const { agents, ...legacy } = loadBridgeRecord();
    _state.setLocalStorage('zenit-week-bridge', legacy);
    dialog = null;
    turnOn();
    await until(() => ready().length === 2, 5000);
    expect(dialog).toBe(null);
    expect(loadBridgeRecord().agents).toEqual({ 'claude-code': 'allowed', 'claude-ai': 'allowed' });
  });

  test('Unpair all forgets every answer', async () => {
    await twoApps();
    dialog.open = false;
    dialog.onSecondary();
    bridgeUnpair();
    expect(loadBridgeRecord().agents).toEqual({});
  });
});

describe('several agent apps (setup spec section 5)', () => {
  test('events reach every server; a result goes only to the server that called', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings, client: 'claude-code' });
    const b = serve(47832, { pairings, client: 'claude-ai' });
    turnOn();
    const { ws: a } = await pairVia(47831);
    await letIn(b);
    const bws = socketOn(47832);
    bridgeNotifyWeekSaved('2026-45', { nodes: [{ id: 'x', type: 'activity', label: 'A' }] });
    expect(a.sent.filter(f => f.event === 'week-saved')).toHaveLength(1);
    expect(bws.sent.filter(f => f.event === 'week-saved')).toHaveLength(1);
    await serverCall(bws, { id: 7, tool: 'get_stats', args: {} });
    expect(bws.sent.filter(f => f.type === 'result').map(f => f.id)).toEqual([7]);
    expect(a.sent.some(f => f.type === 'result')).toBe(false);
  });

  test('writes from two servers queue: one at a time, in arrival order', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings });
    const b = serve(47832, { pairings, client: 'claude-ai' });
    turnOn();
    const { ws: a } = await pairVia(47831);
    await letIn(b);
    const bws = socketOn(47832);
    const br = branchId();
    await Promise.all([
      serverCall(a, { id: 1, tool: 'add_task', args: { branch: br, label: 'From A' } }),
      serverCall(bws, { id: 1, tool: 'add_task', args: { branch: br, label: 'From B' } }),
    ]);
    const labels = findNode(br).children.map(id => findNode(id).label);
    expect(labels.indexOf('From A')).toBeLessThan(labels.indexOf('From B'));
  });

  test('a call through the real relay comes back to its agent', async () => {
    const srv = serve(47831);
    turnOn();
    await pairVia(47831);
    const stats = await srv.relay.call('get_stats', {});
    expect(stats.week).toBe('2026-45');
  });

  test('one server quitting leaves the other connected', async () => {
    const pairings = memoryPairings();
    serve(47831, { pairings, client: 'claude-code' });
    const b = serve(47832, { pairings, client: 'claude-ai' });
    turnOn();
    const { ws: a } = await pairVia(47831);
    await letIn(b);
    servers.delete(47831); // it quit: nothing listens there any more
    a.close(1001, 'gone');
    await until(() => _state.getBridgeStatus().clients.length === 1);
    expect(_state.getBridgeStatus().clients).toEqual(['claude-ai']);
  });

  test('disconnect closes every socket', async () => {
    const ws = await pairedSocket();
    bridgeDisconnect();
    expect(ws.closed).toBeTruthy();
    expect(_state.getBridgeStatus().state).toBe('off');
  });
});

describe('dispatch', () => {
  test('unknown tool and unknown argument are refused by the page', async () => {
    const ws = await pairedSocket();
    await serverCall(ws, { id: 1, tool: 'eval', args: {} });
    expect(ws.sent.at(-1)).toMatchObject({ id: 1, ok: false, error: { code: 'unknown_tool' } });
    expect(await codeOf(call('add_task', { branch: branchId(), label: 'x', js: 1 }))).toBe('bad_args');
  });

  test('calls arriving together run in order', async () => {
    const ws = await pairedSocket();
    const b = branchId();
    await Promise.all([
      serverCall(ws, { id: 1, tool: 'add_task', args: { branch: b, label: 'First' } }),
      serverCall(ws, { id: 2, tool: 'add_task', args: { branch: b, label: 'Second' } }),
    ]);
    const results = ws.sent.filter(f => f.type === 'result');
    expect(results.map(r => r.id)).toEqual([1, 2]);
    const labels = findNode(b).children.map(id => findNode(id).label);
    expect(labels.indexOf('First')).toBeLessThan(labels.indexOf('Second'));
  });

  test('a write waits for the week lock held by a merge', async () => {
    const id = addActivity('Gym');
    let release;
    const held = withWeekLock('2026-45', () => new Promise(r => { release = r; }));
    const p = call('set_status', { id, status: 'done' });
    await new Promise(r => setTimeout(r, 20));
    expect(findNode(id).done).toBe(false);
    release();
    await held;
    await p;
    expect(findNode(id).done).toBe(true);
  });

  test('a write waits while the user edits, and fails with user_busy after 30 s', async () => {
    vi.useFakeTimers();
    const id = addActivity('Gym');
    findNode(id)._editing = true;
    const p = codeOf(call('set_status', { id, status: 'done' }));
    await vi.advanceTimersByTimeAsync(31000);
    expect(await p).toBe('user_busy');
    delete findNode(id)._editing;
  });

  test('reads are not held back by an editing user', async () => {
    const id = addActivity('Gym');
    findNode(id)._editing = true;
    const week = await call('read_week', {});
    expect(week.week).toBe('2026-45');
    delete findNode(id)._editing;
  });
});

describe('one call, one undo entry', () => {
  test('add_task Pushups (10x): ten ticks, one entry, undo restores, redo reapplies', async () => {
    const before = weekJson();
    const task = await call('add_task', { branch: branchId(), label: 'Pushups (10x)' });
    expect(task.ticks).toEqual({ done: 0, total: 10 });
    expect(task.label).toBe('Pushups');
    expect(undoDepth()).toBe(1);
    const after = weekJson();
    await undo();
    expect(weekJson()).toBe(before);
    await redo();
    expect(findNode(task.id)).toBeTruthy();
    expect(getTickInfo(findNode(task.id)).total).toBe(10);
    expect(weekJson().length).toBeGreaterThan(before.length);
    expect(after).toBeTruthy();
  });

  test('add_task with days, priority and a comment is one entry', async () => {
    const before = weekJson();
    const task = await call('add_task', { branch: branchId(), label: 'Run', days: [1, 3, 5], priority: 'high', comment: '- [ ] 5 km' });
    expect(task.days).toEqual([1, 3, 5]);
    expect(task.priority).toBe('high');
    expect(task.comments).toBe('- [ ] 5 km');
    expect(undoDepth()).toBe(1);
    await undo();
    expect(weekJson()).toBe(before);
  });

  test('tick_task n=3 is one entry; too many is refused whole', async () => {
    const task = await call('add_task', { branch: branchId(), label: 'Squats (4x)' });
    const depth = undoDepth();
    const r = await call('tick_task', { id: task.id, n: 3 });
    expect(r.ticks).toEqual({ done: 3, total: 4 });
    expect(undoDepth()).toBe(depth + 1);
    expect(await codeOf(call('tick_task', { id: task.id, n: 2 }))).toBe('bad_args');
    expect(findNode(task.id).children.map(findNode).filter(c => c.done)).toHaveLength(3);
    await call('tick_task', { id: task.id, n: -1 });
    expect(getTickInfo(findNode(task.id)).done).toBe(2);
    await undo(); await undo();
    expect(getTickInfo(findNode(task.id)).done).toBe(0);
  });

  test('add_branch with label and colour is one entry without an editing flag', async () => {
    const r = await call('add_branch', { label: 'Health', color: '#00aa55' });
    expect(undoDepth()).toBe(1);
    expect(findNode(r.id)._editing).toBeUndefined();
    expect(BRANCH_COLORS[r.id].main.toLowerCase()).toBe('#00aa55');
    await undo();
    expect(findNode(r.id)).toBeFalsy();
  });

  test('transfer_unfinished is one entry', async () => {
    _state.setLocalStorage('zenit-week-' + offsetWeek('2026-45', -1), {
      nodes: [
        { id: 'center', type: 'center' },
        { id: 'b1', type: 'branch', parent: 'center', label: 'Work', children: ['a2'] },
        { id: 'a2', type: 'activity', parent: 'b1', branch: 'b1', label: 'Carry me', done: false, children: [] },
      ],
    });
    _state.set({ nodes: [{ id: 'center', type: 'center' }, { id: 'b1', type: 'branch', parent: 'center', label: 'Work', children: [] }] });
    const before = weekJson();
    await call('transfer_unfinished', {});
    expect(_state.get().nodes.some(n => n.label === 'Carry me')).toBe(true);
    expect(undoDepth()).toBe(1);
    await undo();
    expect(JSON.parse(weekJson()).map(n => n.id)).toEqual(JSON.parse(before).map(n => n.id));
  });

  test('a failure after the snapshot rolls back without touching redo', async () => {
    const id = addActivity('Gym');
    await call('set_status', { id, status: 'done' });
    await undo();
    expect(_state.getRedoStack()).toHaveLength(1);
    const before = weekJson();
    const real = sandbox.writeComment;
    sandbox.writeComment = () => { throw new Error('boom'); };
    try {
      await expect(call('add_task', { branch: branchId(), label: 'X', comment: 'c' })).rejects.toThrow('boom');
    } finally {
      sandbox.writeComment = real;
    }
    expect(weekJson()).toBe(before);
    expect(undoDepth()).toBe(0);
    expect(_state.getRedoStack()).toHaveLength(1);
  });

  test('undo reports which action it reversed', async () => {
    await call('add_task', { branch: branchId(), label: 'Read' });
    expect((await call('undo', {})).undone).toBe('Added Read');
    expect((await call('redo', {})).redone).toBe('Added Read');
  });
});

describe('tool rules', () => {
  test('days with an Nx label and relative days are refused, leaving nothing', async () => {
    const b = branchId();
    expect(await codeOf(call('add_task', { branch: b, label: 'Pushups (10x)', days: [1] }))).toBe('bad_args');
    expect(await codeOf(call('add_task', { branch: b, label: 'Call (tomorrow)' }))).toBe('bad_args');
    expect(await codeOf(call('rename_task', { id: addActivity('A'), label: 'A (today)' }))).toBe('bad_args');
    expect(undoDepth()).toBe(0);
  });

  test("the user's day filter does not stamp an agent task", async () => {
    _state.setActiveDayFilter(2);
    const t1 = await call('add_task', { branch: branchId(), label: 'Plain' });
    expect(t1.days).toEqual([]);
    const t2 = await call('add_task', { branch: branchId(), label: 'Run', days: [1, 3, 5] });
    expect(t2.days).toEqual([1, 3, 5]);
  });

  test('set_priority is absolute; the same value is a no-op', async () => {
    const id = addActivity('Report', { priority: 'high' });
    const r = await call('set_priority', { id, priority: 'high' });
    expect(r.priority).toBe('high');
    expect(undoDepth()).toBe(0);
  });

  test('set_status undone reopens a done and a dropped task', async () => {
    const a = addActivity('A');
    const b = addActivity('B');
    await call('set_status', { id: a, status: 'done' });
    await call('set_status', { id: b, status: 'dropped' });
    expect((await call('set_status', { id: a, status: 'undone' })).done).toBe(false);
    expect((await call('set_status', { id: b, status: 'undone' })).dropped).toBe(false);
  });

  test('set_comment refuses an unsafe link and stores anything else byte for byte', async () => {
    const id = addActivity('Read', { comments: 'old' });
    expect(await codeOf(call('set_comment', { id, markdown: '[x](javascript:alert(1))' }))).toBe('bad_args');
    expect(findNode(id).comments).toBe('old');
    const text = '# H\n*  odd** [ok](https://example.com)  \n\tliteral';
    await call('set_comment', { id, markdown: text });
    expect(findNode(id).comments).toBe(text);
    expect(commentHasUnsafeLink('[a](mailto:x@y.z)')).toBe(false);
  });

  test('set_days replaces the days and says when ticks went', async () => {
    const task = await call('add_task', { branch: branchId(), label: 'Plank (3x)' });
    const r = await call('set_days', { id: task.id, days: [2, 4] });
    expect(r.days).toEqual([2, 4]);
    expect(r.ticks).toBeNull();
    expect(r.ticksRemoved).toBe(true);
  });

  test('set_reusable is idempotent', async () => {
    const id = addActivity('Laundry');
    await call('set_reusable', { id, on: true });
    await call('set_reusable', { id, on: true });
    expect(undoDepth()).toBe(1);
  });

  test('tick_task on a task without ticks is wrong_type; unknown id is not_found', async () => {
    expect(await codeOf(call('tick_task', { id: addActivity('Plain') }))).toBe('wrong_type');
    expect(await codeOf(call('set_status', { id: 'nope', status: 'done' }))).toBe('not_found');
  });

  test('delete_task on a repeating occurrence without scope asks for one', async () => {
    _state.setSchedule({
      entries: [{ id: 's1', label: 'Gym', branch: branchId(), anchor: '2026-11-02',
        repeat: { every: 1, unit: 'week' }, end: { type: 'never' }, plantedThrough: '2026-11-08', planted: [], _ts: 1 }],
      tombstones: [], crdtVersion: 0,
    });
    const id = addActivity('Gym (mo)', { schedId: 's1', schedDate: '2026-11-02' });
    expect(await codeOf(call('delete_task', { id }))).toBe('needs_choice');
    expect(findNode(id)).toBeTruthy();
  });

  test('delete_task on a plain task deletes at once, one entry', async () => {
    const id = addActivity('Old');
    await call('delete_task', { id });
    expect(findNode(id)).toBeFalsy();
    expect(undoDepth()).toBe(1);
  });
});

describe('move_task', () => {
  const branches = () => _state.get().nodes.filter(n => n.type === 'branch').map(n => n.id);
  const taskIds = parentId => findNode(parentId).children.filter(id => !findNode(id).dayChild && !findNode(id).tickChild);

  test('cross-branch with the subtree keeps ids, status, stamps, days, ticks and comments; one undo entry', async () => {
    const [b1, b2] = branches();
    const parent = addActivity('Project', { reusable: true, priority: 'high', comments: '# Why\nBecause.' }, b1);
    const done = addActivity('Draft', { done: true, doneAt: '2026-11-03T08:00:00.000Z' }, parent);
    const ticks = await call('add_task', { branch: b1, label: 'Pushups (3x)', parent });
    await call('tick_task', { id: ticks.id, n: 1 });
    const ticksBefore = findNode(ticks.id).children.slice();
    const daysTask = await call('add_task', { branch: b1, label: 'Run', parent, days: [1, 3] });
    const depth = undoDepth();
    const toasts = [];
    const realToast = sandbox.showToast;
    sandbox.showToast = msg => toasts.push(msg);
    let r;
    try { r = await call('move_task', { id: parent, branch: b2 }); } finally { sandbox.showToast = realToast; }
    expect(undoDepth()).toBe(depth + 1);
    expect(toasts).toHaveLength(1);
    expect(r).toMatchObject({ id: parent, parent: b2, branch: b2, reusable: true, priority: 'high', comments: '# Why\nBecause.' });
    expect(taskIds(b1)).not.toContain(parent);
    expect(taskIds(b2).at(-1)).toBe(parent);
    for (const id of [parent, done, ticks.id, daysTask.id, ...ticksBefore]) expect(findNode(id).branch).toBe(b2);
    expect(findNode(done)).toMatchObject({ done: true, doneAt: '2026-11-03T08:00:00.000Z', parent });
    expect(findNode(ticks.id).children).toEqual(ticksBefore);
    expect(getTickInfo(findNode(ticks.id))).toMatchObject({ done: 1, total: 3 });
    expect(r.children.find(c => c.id === daysTask.id).days).toEqual([1, 3]);
  });

  test('under another task, reorder via index, and the same place is a no-op', async () => {
    const b = branchId();
    const a = addActivity('A', {}, b);
    const c = addActivity('C', {}, b);
    const host = addActivity('Host', {}, b);
    const x = addActivity('X', {}, host);
    const r = await call('move_task', { id: a, parent: host, index: 0 });
    expect(r).toMatchObject({ parent: host, index: 0 });
    expect(taskIds(host)).toEqual([a, x]);
    await call('move_task', { id: host, branch: b, index: 0 });
    expect(taskIds(b)).toEqual([host, c]);
    const depth = undoDepth();
    expect((await call('move_task', { id: host, branch: b, index: 0 })).index).toBe(0);
    expect((await call('move_task', { id: c, branch: b })).index).toBe(1);
    expect(undoDepth()).toBe(depth);
    // An index past the end lands last.
    await call('move_task', { id: host, branch: b, index: 99 });
    expect(taskIds(b)).toEqual([c, host]);
  });

  test('index counts tasks only: a day leaf under the new parent is no sibling', async () => {
    const b = branchId();
    const host = (await call('add_task', { branch: b, label: 'Host', days: [1, 2] })).id;
    const kid = addActivity('Kid', {}, host);
    const a = addActivity('A', {}, b);
    expect((await call('move_task', { id: a, parent: host, index: 1 })).index).toBe(1);
    expect(taskIds(host)).toEqual([kid, a]);
  });

  test('done roll-up recomputes on the old and the new parent', async () => {
    const b = branchId();
    const oldP = addActivity('Old', {}, b);
    addActivity('Finished', { done: true, doneAt: '2026-11-03T08:00:00.000Z' }, oldP);
    const open = addActivity('Open', {}, oldP);
    const newP = addActivity('New', {}, b);
    const closed = addActivity('Closed', { done: true, doneAt: '2026-11-03T08:00:00.000Z' }, newP);
    expect(findNode(oldP).done).toBeFalsy();
    await call('set_status', { id: newP, status: 'done' });
    expect(findNode(newP).done).toBe(true);
    await call('move_task', { id: open, parent: newP });
    expect(findNode(oldP).done).toBe(true);
    expect(findNode(newP).done).toBe(false);
    expect(findNode(closed).done).toBe(true);
  });

  test('a cycle, both or neither target, a bad index and a leaf are refused with nothing left behind', async () => {
    const b = branchId();
    const top = addActivity('Top', {}, b);
    const mid = addActivity('Mid', {}, top);
    const ticks = await call('add_task', { branch: b, label: 'Sit-ups (2x)' });
    const tick = findNode(ticks.id).children[0];
    const depth = undoDepth();
    const before = weekJson();
    expect(await codeOf(call('move_task', { id: top, parent: top }))).toBe('bad_args');
    expect(await codeOf(call('move_task', { id: top, parent: mid }))).toBe('bad_args');
    expect(await codeOf(call('move_task', { id: mid, parent: top, branch: b }))).toBe('bad_args');
    expect(await codeOf(call('move_task', { id: mid }))).toBe('bad_args');
    expect(await codeOf(call('move_task', { id: mid, branch: b, index: -1 }))).toBe('bad_args');
    expect(await codeOf(call('move_task', { id: mid, parent: tick }))).toBe('wrong_type');
    expect(await codeOf(call('move_task', { id: tick, branch: b }))).toBe('wrong_type');
    expect(await codeOf(call('move_task', { id: mid, branch: 'nope' }))).toBe('not_found');
    expect(undoDepth()).toBe(depth);
    expect(weekJson()).toBe(before);
  });

  test('undo restores the old place; redo moves it again', async () => {
    const [b1, b2] = branches();
    const a = addActivity('A', {}, b1);
    const kid = addActivity('Kid', {}, a);
    // Undo re-stamps what it restores; the structure is what must come back.
    const shape = () => JSON.stringify(_state.get().nodes.map(({ _ts, _posTs, ...n }) => n));
    const before = shape();
    await call('move_task', { id: a, branch: b2 });
    expect((await call('undo', {})).undone).toMatch(/^Moved A to /);
    expect(shape()).toBe(before);
    expect(findNode(kid).branch).toBe(b1);
    await call('redo', {});
    expect(findNode(a).parent).toBe(b2);
    expect(findNode(kid).branch).toBe(b2);
  });
});

describe('set_branch_color', () => {
  const main = id => BRANCH_COLORS[id]?.main;

  test('recolors a week branch in place: same id, derived palette, one entry, one toast', async () => {
    const b = branchId();
    const label = findNode(b).label;
    const toasts = [];
    const realToast = sandbox.showToast;
    sandbox.showToast = msg => toasts.push(msg);
    let r;
    try { r = await call('set_branch_color', { branch: label, color: '#00AA55' }); } finally { sandbox.showToast = realToast; }
    expect(r).toEqual({ id: b, label, color: '#00aa55' });
    expect(findNode(b)).toBeTruthy();
    expect(BRANCH_COLORS[b]).toEqual(sandbox.deriveBranchPalette('#00aa55'));
    expect(undoDepth()).toBe(1);
    expect(toasts).toHaveLength(1);
  });

  test('the same colour is a no-op, in any case', async () => {
    const b = branchId();
    await call('set_branch_color', { branch: b, color: '#123456' });
    await call('set_branch_color', { branch: b, color: '#123456' });
    await call('set_branch_color', { branch: b, color: '#123456'.toUpperCase() });
    expect(undoDepth()).toBe(1);
  });

  test('an invalid colour or an unknown branch is refused, leaving nothing', async () => {
    const b = branchId();
    const before = main(b);
    for (const color of ['red', '#12345', '#1234567', '123456', '#gggggg', undefined]) {
      expect(await codeOf(call('set_branch_color', { branch: b, color }))).toBe('bad_args');
    }
    expect(await codeOf(call('set_branch_color', { branch: 'nope', color: '#123456' }))).toBe('not_found');
    expect(main(b)).toBe(before);
    expect(undoDepth()).toBe(0);
  });

  test('one undo restores the old colour, redo reapplies it', async () => {
    const b = branchId();
    const before = main(b);
    await call('set_branch_color', { branch: b, color: '#abcdef' });
    await call('undo', {});
    expect(main(b)).toBe(before);
    await call('redo', {});
    expect(main(b)).toBe('#abcdef');
  });

  test('another week holding the same branch id reads the new colour', async () => {
    const b = branchId();
    const other = offsetWeek('2026-45', -1);
    _state.useRealIDB(true);
    try {
      await sandbox.saveWeekIDB(other, {
        nodes: [{ id: 'center', type: 'center' }, { id: b, type: 'branch', branch: b, parent: 'center', label: 'Old', children: [] }],
      });
      await call('set_branch_color', { branch: b, color: '#0a0b0c' });
      const week = await call('read_week', { week: other });
      expect(week.branches.find(x => x.id === b).color).toBe('#0a0b0c');
    } finally {
      _state.useRealIDB(false);
    }
  });
});

describe('get_stats', () => {
  test('counts only: no raw leaves, no internal stamps', async () => {
    addActivity('Gym', { done: true, doneAt: '2026-11-03T08:00:00.000Z' });
    addActivity('Read');
    const stats = await call('get_stats', {});
    expect(Object.keys(stats).sort()).toEqual(['global', 'perBranch', 'week']);
    expect(stats.global).toMatchObject({ total: 2, done: 1 });
    expect(JSON.stringify(stats)).not.toMatch(/_ts|_posTs|leaves/);
  });
});

describe('projection', () => {
  test('omits internal stamps and folds day and tick leaves', () => {
    const run = addActivity('Run', { offX: 5, _posTs: 9 });
    setActivityDays(run, new Set([1, 0]));
    const p = projectWeek(_state.get(), '2026-45');
    const json = JSON.stringify(p);
    for (const k of ['_ts', '_posTs', 'offX', 'offY', '_demo', '_editing', 'dayChild', 'tickChild']) expect(json).not.toContain(`"${k}"`);
    const task = p.branches.flatMap(b => b.tasks).find(t => t.id === run);
    expect(task.days).toEqual([1, 7]);
    expect(task.children).toEqual([]);
    expect(p.range).toBe('2026-11-02/2026-11-08');
  });

  test('the week in view is read from memory', async () => {
    const id = addActivity('Unsaved');
    const week = await call('read_week', { week: '2026-45' });
    expect(week.branches.flatMap(b => b.tasks).some(t => t.id === id)).toBe(true);
  });

  test('read_agenda returns the day in render order', async () => {
    const gym = addActivity('Gym');
    setActivityDays(gym, new Set([3]));
    const ag = await call('read_agenda', { day: 3 });
    expect(ag.groups.map(g => g.group)).toEqual(['pending', 'done', 'anyday', 'dropped']);
    expect(ag.groups[0].rows[0].task.label).toBe('Gym');
  });

  test('read_agenda done rows are what the user closed, in order, each with its doneAt', async () => {
    // Wednesday of 2026-45. The parent was closed by the roll-up a moment after
    // its last child: it carries the newest doneAt but is not a row of its own.
    const parent = addActivity('Clients', { done: true, doneAt: '2026-11-04T09:05:00.001Z' });
    addActivity('Call Ann', { done: true, doneAt: '2026-11-04T09:00:00.000Z' }, parent);
    addActivity('Mail Bob', { done: true, doneAt: '2026-11-04T09:05:00.000Z' }, parent);
    const ag = await call('read_agenda', { day: 3 });
    const done = ag.groups.find(g => g.group === 'done').rows;
    expect(done.map(r => [r.task.label, r.doneAt])).toEqual([
      ['Call Ann', '2026-11-04T09:00:00.000Z'],
      ['Mail Bob', '2026-11-04T09:05:00.000Z'],
    ]);
    expect(ag.groups.find(g => g.group === 'pending').rows.every(r => !('doneAt' in r))).toBe(true);
  });
});

describe('week lock', () => {
  test('no wrapped write body re-enters the lock it runs under', async () => {
    const real = sandbox.withWeekLock;
    const held = new Set();
    const reentries = [];
    sandbox.withWeekLock = (wk, fn) => {
      if (held.has(wk)) reentries.push(wk);
      held.add(wk);
      return real(wk, async () => { try { return await fn(); } finally { held.delete(wk); } });
    };
    try {
      const b = branchId();
      const task = await call('add_task', { branch: b, label: 'Squats (3x)' });
      const plain = await call('add_task', { branch: b, label: 'Plain' });
      await call('rename_task', { id: plain.id, label: 'Plain two' });
      await call('set_status', { id: plain.id, status: 'done' });
      await call('set_priority', { id: plain.id, priority: 'critical' });
      await call('set_days', { id: plain.id, days: [1] });
      await call('tick_task', { id: task.id, n: 2 });
      await call('set_comment', { id: plain.id, markdown: 'hi' });
      await call('set_reusable', { id: plain.id, on: true });
      await call('add_branch', { label: 'Side' });
      await call('delete_task', { id: plain.id });
    } finally {
      sandbox.withWeekLock = real;
    }
    expect(reentries).toEqual([]);
  });
});

// Spec 7.2 and 9, against real IndexedDB so the merge has a genuine await gap
// between reading the week and assigning weekData.
describe('merge window and week-saved events (real IDB)', () => {
  const WK = '2026-45';
  let realSaveWeek;
  beforeEach(() => {
    _state.useRealIDB(true);
    realSaveWeek = sandbox.saveWeek;
  });
  afterEach(() => {
    sandbox.saveWeek = realSaveWeek;
    _state.useRealIDB(false);
  });

  function twoTasks() {
    const a = addActivity('Local A', { _ts: 1 });
    const b = addActivity('Shared B', { _ts: 1 });
    return { a, b };
  }
  function remoteWith(id, patch) {
    const remote = JSON.parse(JSON.stringify(_state.get()));
    Object.assign(remote.nodes.find(n => n.id === id), patch, { _ts: Date.now() + 60000 });
    return remote;
  }

  test('a write issued inside a merge waits for it, and both changes survive', async () => {
    const { a, b } = twoTasks();
    _state.setPendingRemoteMerge(WK, remoteWith(b, { label: 'Remote B' }));
    const merge = _state.flushPendingMerge();          // takes the lock now, commits after its IDB write
    const write = call('set_status', { id: a, status: 'done' }); // issued inside that window
    await Promise.all([merge, write]);
    expect(findNode(a).done).toBe(true);                // the agent's write was not overwritten
    expect(findNode(b).label).toBe('Remote B');         // nor was the remote change
  });

  test('user, agent, second tab and Drive each produce one week-saved event; a no-op merge none', async () => {
    const ws = await pairedSocket();
    const events = () => ws.sent.filter(f => f.event === 'week-saved').length;
    const settle = () => new Promise(r => setTimeout(r, 30));
    const { b } = twoTasks();

    await sandbox.saveWeek(WK, _state.get());           // the user's own save
    expect(events()).toBe(1);

    await call('add_task', { branch: branchId(), label: 'From agent' });
    await settle();
    expect(events()).toBe(2);

    _state.setPendingRemoteMerge(WK, remoteWith(b, { label: 'From tab' }));
    await _state.flushPendingMerge();                   // a peer tab's save, merged here
    expect(events()).toBe(3);

    const remote = remoteWith(b, { label: 'From Drive' });
    const merged = mergeWeekData(JSON.parse(JSON.stringify(_state.get())), remote, WK);
    await applyRemoteMerge(WK, merged, JSON.stringify(merged), weekContentHash(merged), false, remote);
    expect(events()).toBe(4);

    const same = JSON.parse(JSON.stringify(_state.get()));
    await applyRemoteMerge(WK, same, JSON.stringify(same), weekContentHash(same), false, same);
    expect(events()).toBe(4);
  });
});

// ── Vision Canvas (docs/specs/vision-canvas.md, section 6) ──
describe('vision', () => {
  const WK = '2026-45';
  const vb = (id, children = []) => ({ id, type: 'branch', branch: id, label: 'Sea', children, side: 'left', _ts: 1 });
  const intent = (id, parent, extra = {}) => ({ id, type: 'activity', branch: 'nvb1', parent, label: 'Live by the sea', children: [], _ts: 1, ...extra });
  const visionUndo = () => _state.getVisionUndoStack().length;
  const node = id => _state.get().nodes.find(n => n.id === id);

  beforeEach(async () => {
    _state.useRealIDB(true);
    const db = await sandbox.openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['weeks', 'misc'], 'readwrite');
      tx.objectStore('weeks').clear();
      tx.objectStore('misc').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    _state.setMapKind('week');
    _state.setCurrentView('mindmap');
    _state.setWindowInnerWidth(1280);
    const week = defaultWeekData();
    await sandbox.saveWeekIDB(WK, structuredClone(week));
    await sandbox.saveValueIDB('vision', { nodes: [vb('nvb1', ['nv1']), intent('nv1', 'nvb1')], tombstones: [], crdtVersion: 1 });
    _state.set(week);
  });
  afterEach(async () => {
    if (_state.getMapKind() === 'vision') await sandbox.switchView('mindmap');
    _state.useRealIDB(false);
  });

  test('read_vision projects the stored vision without opening it', async () => {
    const v = await call('read_vision', {});
    expect(_state.getMapKind()).toBe('week');
    expect(v.branches[0].intentions[0]).toEqual({
      id: 'nv1', label: 'Live by the sea', priority: 'normal', horizon: null, horizonAt: null, due: false,
      letGo: false, letGoAt: null, achieved: false, achievedAt: null, comments: '', children: [],
      // The serving is settled before a read (vision-link spec 6, row 4).
      served: { done4w: 0, rollup4w: 0, lastServedWeek: null, starving: false },
    });
  });

  test('open_vision navigates with no undo entry; open_week comes back', async () => {
    const v = await call('open_vision', {});
    expect(_state.getMapKind()).toBe('vision');
    expect(v.branches.map(b => b.id)).toEqual(['nvb1']);
    expect(visionUndo()).toBe(0);
    await call('open_week', { week: WK });
    expect(_state.getMapKind()).toBe('week');
    expect(_state.getCurrentView()).toBe('mindmap');
  });

  test('a vision id while a week is in view answers not_in_view, and vice versa', async () => {
    await expect(codeOf(call('rename_task', { id: 'nv1', label: 'x' }))).resolves.toBe('not_in_view');
    const weekBranch = branchId();
    await call('open_vision', {});
    await expect(codeOf(call('add_task', { branch: weekBranch, label: 'x' }))).resolves.toBe('not_in_view');
  });

  test('add_task with a comment, then set_horizon: one undo entry each, on the vision stack', async () => {
    await call('open_vision', {});
    const added = await call('add_task', { branch: 'nvb1', label: 'Sail across', comment: '# Why\nFreedom.' });
    expect(added).toMatchObject({ label: 'Sail across', comments: '# Why\nFreedom.', horizon: null });
    const h = await call('set_horizon', { id: added.id, horizon: 'someday' });
    expect(h.horizon).toBe('someday');
    expect(visionUndo()).toBe(2);
    expect(_state.getUndoStack()).toHaveLength(0);
    // Same value: no-op, no snapshot.
    await call('set_horizon', { id: added.id, horizon: 'someday' });
    expect(visionUndo()).toBe(2);
  });

  test('add_task refuses days and Nx on the Vision; a relative word is just text', async () => {
    await call('open_vision', {});
    await expect(codeOf(call('add_task', { branch: 'nvb1', label: 'Run', days: [1] }))).resolves.toBe('bad_args');
    await expect(codeOf(call('add_task', { branch: 'nvb1', label: 'Pushups (10x)' }))).resolves.toBe('bad_args');
    const t = await call('add_task', { branch: 'nvb1', label: 'Call home tomorrow' });
    expect(t.label).toBe('Call home tomorrow');
  });

  test('move_task works on the Vision and keeps horizon and let-go; a vision id from a week is not_in_view', async () => {
    await expect(codeOf(call('move_task', { id: 'nv1', branch: 'nvb1' }))).resolves.toBe('not_in_view');
    await call('open_vision', {});
    const area = await call('add_branch', { label: 'Health' });
    await call('set_horizon', { id: 'nv1', horizon: 'someday' });
    const kid = await call('add_task', { branch: 'nvb1', parent: 'nv1', label: 'Boat licence' });
    await call('set_status', { id: 'nv1', status: 'dropped' });
    const depth = visionUndo();
    const r = await call('move_task', { id: 'nv1', branch: area.id });
    expect(r).toMatchObject({ id: 'nv1', parent: area.id, branch: area.id, horizon: 'someday', letGo: true });
    expect(node(kid.id).branch).toBe(area.id);
    expect(visionUndo()).toBe(depth + 1);
    expect(_state.getUndoStack()).toHaveLength(0);
    await call('undo', {});
    expect(node('nv1').parent).toBe('nvb1');
  });

  test('rename is literal', async () => {
    await call('open_vision', {});
    await call('rename_task', { id: 'nv1', label: 'Run (mo) (3x)' });
    expect(node('nv1').label).toBe('Run (mo) (3x)');
    expect(node('nv1').children).toEqual([]);
  });

  test('rename_branch is literal, one vision undo entry; the same label is a no-op', async () => {
    await expect(codeOf(call('rename_branch', { branch: 'nvb1', label: 'x' }))).resolves.toBe('not_in_view');
    await call('open_vision', {});
    expect(await call('rename_branch', { branch: 'nvb1', label: 'Sea (3x) (mo)' })).toEqual({ id: 'nvb1', label: 'Sea (3x) (mo)' });
    expect(node('nvb1').label).toBe('Sea (3x) (mo)');
    expect(visionUndo()).toBe(1);
    await call('rename_branch', { branch: 'nvb1', label: 'Sea (3x) (mo)' });
    expect(visionUndo()).toBe(1);
  });

  test('set_branch_color recolors a vision branch in place: one vision undo entry, undo restores', async () => {
    await expect(codeOf(call('set_branch_color', { branch: 'nvb1', color: '#112233' }))).resolves.toBe('not_in_view');
    await call('open_vision', {});
    const before = BRANCH_COLORS.nvb1?.main;
    expect(await call('set_branch_color', { branch: 'Sea', color: '#112233' })).toEqual({ id: 'nvb1', label: 'Sea', color: '#112233' });
    expect(node('nvb1')).toBeTruthy();
    expect(BRANCH_COLORS.nvb1.main).toBe('#112233');
    expect(visionUndo()).toBe(1);
    expect(_state.getUndoStack()).toHaveLength(0);
    await call('undo', {});
    expect(BRANCH_COLORS.nvb1?.main).toBe(before);
  });

  test('delete_branch takes the subtree, refuses the last branch, and one undo restores it', async () => {
    await call('open_vision', {});
    await expect(codeOf(call('delete_branch', { branch: 'nvb1' }))).resolves.toBe('wrong_type');
    expect(visionUndo()).toBe(0);
    const other = await call('add_branch', { label: 'Health' });
    expect(await call('delete_branch', { branch: 'nvb1' })).toEqual({ deleted: 'nvb1' });
    expect(node('nvb1')).toBeFalsy();
    expect(node('nv1')).toBeFalsy();
    expect(visionUndo()).toBe(2);
    await call('undo', {});
    expect(node('nvb1')).toBeTruthy();
    expect(node('nv1')).toBeTruthy();
    expect(node(other.id)).toBeTruthy();
  });

  test('set_status: dropped lets go, undone takes back, done is wrong_type', async () => {
    await call('open_vision', {});
    expect((await call('set_status', { id: 'nv1', status: 'dropped' })).letGo).toBe(true);
    expect((await call('set_status', { id: 'nv1', status: 'undone' })).letGo).toBe(false);
    for (const s of ['done', 'unplanned', 'planned']) {
      await expect(codeOf(call('set_status', { id: 'nv1', status: s }))).resolves.toBe('wrong_type');
    }
    expect(node('nv1').done).toBeFalsy();
  });

  test('set_status achieved: a goal with a horizon is achieved, shown in zenit://vision; undone takes it back', async () => {
    await call('open_vision', {});
    await call('set_horizon', { id: 'nv1', horizon: '12m' });
    const depth = visionUndo();
    const r = await call('set_status', { id: 'nv1', status: 'achieved' });
    expect(r).toMatchObject({ id: 'nv1', achieved: true, letGo: false });
    expect(typeof r.achievedAt).toBe('string');
    expect(visionUndo()).toBe(depth + 1);
    const again = await call('set_status', { id: 'nv1', status: 'achieved' });
    expect(again.achievedAt).toBe(r.achievedAt);
    expect(visionUndo()).toBe(depth + 1);
    const v = await call('read_vision', {});
    expect(v.branches[0].intentions[0]).toMatchObject({ achieved: true, achievedAt: r.achievedAt });
    const back = await call('set_status', { id: 'nv1', status: 'undone' });
    expect(back).toMatchObject({ achieved: false, achievedAt: null, letGo: false });
  });

  test('set_status achieved is wrong_type on an intention without a horizon, and on a week', async () => {
    await call('open_vision', {});
    const e = await call('set_status', { id: 'nv1', status: 'achieved' }).catch(x => x);
    expect(e.code).toBe('wrong_type');
    expect(e.message).toMatch(/horizon/);
    expect(node('nv1').achieved).toBeFalsy();
    expect(visionUndo()).toBe(0);
    await call('open_week', { week: WK });
    const id = addActivity('Gym');
    await expect(codeOf(call('set_status', { id, status: 'achieved' }))).resolves.toBe('wrong_type');
  });

  test('achieved and let go exclude each other through set_status', async () => {
    await call('open_vision', {});
    await call('set_horizon', { id: 'nv1', horizon: 'someday' });
    await call('set_status', { id: 'nv1', status: 'achieved' });
    const dropped = await call('set_status', { id: 'nv1', status: 'dropped' });
    expect(dropped).toMatchObject({ letGo: true, achieved: false, achievedAt: null });
    const achieved = await call('set_status', { id: 'nv1', status: 'achieved' });
    expect(achieved).toMatchObject({ letGo: false, letGoAt: null, achieved: true });
  });

  test('week-only tools are wrong_type while the Vision is in view', async () => {
    await call('open_vision', {});
    for (const [tool, args] of [
      ['set_days', { id: 'nv1', days: [1] }],
      ['tick_task', { id: 'nv1' }],
      ['set_reusable', { id: 'nv1', on: true }],
      ['send_to_date', { id: 'nv1', date: '2030-01-01' }],
      ['transfer_unfinished', {}],
      ['transfer_reusable', {}],
    ]) {
      await expect(codeOf(call(tool, args))).resolves.toBe('wrong_type');
    }
    expect(visionUndo()).toBe(0);
  });

  test('set_horizon takes 3m, 12m, someday, none; year and the retired years are bad_args; read_vision shows horizonAt and due', async () => {
    await call('open_vision', {});
    const err = await call('set_horizon', { id: 'nv1', horizon: 'year' }).catch(e => e);
    expect(err.code).toBe('bad_args');
    expect(err.message).toMatch(/3m/);
    expect(err.message).toMatch(/12m/);
    const gone = await call('set_horizon', { id: 'nv1', horizon: 'years' }).catch(e => e);
    expect(gone.code).toBe('bad_args');
    expect(gone.message).not.toMatch(/years/);
    const r = await call('set_horizon', { id: 'nv1', horizon: '3m' });
    expect(r.horizon).toBe('3m');
    expect(typeof r.horizonAt).toBe('string');
    expect(r.due).toBe(false);
    node('nv1').horizonAt = new Date(Date.now() - 100 * 86400000).toISOString();
    expect((await call('read_vision', {})).branches[0].intentions[0]).toMatchObject({ horizon: '3m', due: true });
    node('nv1').horizon = 'year';
    expect((await call('read_vision', {})).branches[0].intentions[0]).toMatchObject({ horizon: 'year', due: false });
    node('nv1').horizon = 'decade';
    expect((await call('read_vision', {})).branches[0].intentions[0]).toMatchObject({ horizon: null, horizonAt: null, due: false });
    await expect(codeOf(call('set_horizon', { id: 'nv1', horizon: 'none' }))).resolves.not.toBe('bad_args');
  });

  test('set_horizon on a week node is wrong_type', async () => {
    const id = addActivity('Gym');
    await expect(codeOf(call('set_horizon', { id, horizon: '12m' }))).resolves.toBe('wrong_type');
  });

  test('week reads of the week in view say not_in_view on the Vision', async () => {
    await call('open_vision', {});
    await expect(codeOf(call('get_stats', {}))).resolves.toBe('not_in_view');
    await expect(codeOf(call('read_agenda', { day: 1 }))).resolves.toBe('not_in_view');
    // A stored week is still readable.
    expect((await call('read_week', { week: WK })).week).toBe(WK);
  });

  test('undo acts on the record in view and names it', async () => {
    await call('open_vision', {});
    await call('set_priority', { id: 'nv1', priority: 'high' });
    const u = await call('undo', {});
    expect(u.record).toBe('vision');
    expect(node('nv1').priority).toBeFalsy();
  });

  test('a vision save tells the agent once, under the key vision', async () => {
    const ws = await pairedSocket();
    await call('open_vision', {});
    ws.sent.length = 0;
    await call('set_priority', { id: 'nv1', priority: 'critical' });
    await new Promise(r => setTimeout(r, 30));
    const ev = ws.sent.filter(f => f.type === 'event' && f.event === 'week-saved');
    expect(ev.map(f => f.wk)).toEqual(['vision']);
  });

  // show_task ("show me"): opens the record holding the node, no undo entry.
  test('show_task on a task in view stays on the week, with no undo entry', async () => {
    const task = _state.get().nodes.find(n => n.type === 'branch');
    const r = await call('show_task', { id: task.id });
    expect(r).toMatchObject({ shown: task.id, record: WK });
    expect(_state.getMapKind()).toBe('week');
    expect(_state.getCurrentView()).toBe('mindmap');
    expect(_state.getUndoStack()).toHaveLength(0);
  });

  test('show_task on an intention opens the Vision; from the Vision a week task comes back', async () => {
    const weekBranch = _state.get().nodes.find(n => n.type === 'branch').id;
    const r = await call('show_task', { id: 'nv1' });
    expect(r).toMatchObject({ shown: 'nv1', record: 'vision', label: 'Live by the sea' });
    expect(_state.getMapKind()).toBe('vision');
    expect(_state.getCurrentView()).toBe('vision');
    expect(visionUndo()).toBe(0);
    const back = await call('show_task', { id: weekBranch });
    expect(back.record).toBe(WK);
    expect(_state.getMapKind()).toBe('week');
  });

  test('show_task from the Agenda goes to the Mindmap', async () => {
    _state.setCurrentView('agenda');
    const task = _state.get().nodes.find(n => n.type === 'branch');
    await call('show_task', { id: task.id });
    expect(_state.getCurrentView()).toBe('mindmap');
  });

  test('show_task finds a node in another stored week, or with week given', async () => {
    const other = '2026-40';
    const week = defaultWeekData();
    const b = week.nodes.find(n => n.type === 'branch');
    week.nodes.push({ id: 'old1', type: 'activity', branch: b.branch, parent: b.id, label: 'Old', children: [], _ts: 1 });
    b.children.push('old1');
    await sandbox.saveWeekIDB(other, week);
    expect((await call('show_task', { id: 'old1' })).record).toBe(other);
    expect(_state.getWeekKey()).toBe(other);
    await call('open_week', { week: WK });
    expect((await call('show_task', { id: 'old1', week: other })).record).toBe(other);
  });

  test('show_task on an unknown id, or one missing from the week given, answers not_found', async () => {
    await expect(codeOf(call('show_task', { id: 'nope' }))).resolves.toBe('not_found');
    await expect(codeOf(call('show_task', { id: 'nv1', week: WK }))).resolves.toBe('not_found');
    await expect(codeOf(call('show_task', {}))).resolves.toBe('bad_args');
  });

  // ── Vision link, agent surface (docs/specs/vision-link.md section 6) ──
  describe('vision link', () => {
    const vnode = (id, parent, extra = {}) => ({ id, type: 'activity', branch: 'nvb1', parent, label: id, children: [], _ts: 1, ...extra });
    const VISION = () => ({
      nodes: [
        vb('nvb1', ['nv1', 'nv2']),
        vnode('nv1', 'nvb1', { children: ['nv1a'], label: 'Live by the sea' }),
        vnode('nv1a', 'nv1', { label: 'Buy a boat' }),
        vnode('nv2', 'nvb1', { label: 'Read more' }),
      ],
      tombstones: [], crdtVersion: 1,
    });
    const wkey = n => offsetWeek(sandbox.weekKeyForDate(new Date()), -n);
    const weekRec = tasks => ({
      nodes: [
        { id: 'wb', type: 'branch', branch: 'wb', label: 'Work', children: tasks.filter(t => !t.parent).map(t => t.id), side: 'left', _ts: 0 },
        ...tasks.map(t => ({ type: 'activity', branch: 'wb', parent: 'wb', children: [], done: false, _ts: 1, ...t })),
      ],
      tombstones: [], crdtVersion: 1,
    });
    const doneAt = (n, hh = '10') => {
      const d = new Date(); d.setDate(d.getDate() - 7 * n); d.setUTCHours(+hh, 0, 0, 0);
      return d.toISOString();
    };
    beforeEach(async () => {
      await sandbox.saveValueIDB('vision', VISION());
      sandbox._setVisionLookup(null);
      sandbox.clearVisionServing();
    });
    // An agent toast stays visible for 3 s and holds back the update toast of a
    // later test.
    afterEach(() => _state.clearToast());

    test('projectTask: null, an anchor, an inherited link, none, dangling and an unloaded lookup', () => {
      const lookup = new Map(VISION().nodes.map(n => [n.id, n]));
      const nodes = [
        { id: 'wb', type: 'branch', children: ['a', 'b', 'c', 'd'] },
        { id: 'a', type: 'activity', parent: 'wb', label: 'A', vision: 'nv1', children: ['a1'] },
        { id: 'a1', type: 'activity', parent: 'a', label: 'A1', children: [] },
        { id: 'b', type: 'activity', parent: 'wb', label: 'B', vision: 'none', children: ['b1'] },
        { id: 'b1', type: 'activity', parent: 'b', label: 'B1', children: [] },
        { id: 'c', type: 'activity', parent: 'wb', label: 'C', vision: 'gone', children: [] },
        { id: 'd', type: 'activity', parent: 'wb', label: 'D', children: [] },
      ];
      const byId = new Map(nodes.map(n => [n.id, n]));
      const p = (id, l = lookup) => sandbox.projectTask(byId.get(id), byId, l);
      expect(p('a').vision).toEqual({ id: 'nv1', label: 'Live by the sea', inherited: false });
      expect(p('a').children[0].vision).toEqual({ id: 'nv1', label: 'Live by the sea', inherited: true });
      expect(p('b').vision).toEqual({ none: true, inherited: false });
      expect(p('b').children[0].vision).toEqual({ none: true, inherited: true });
      expect(p('c').vision).toBeNull();
      expect(p('d').vision).toBeNull();
      expect(p('a', null).vision).toBeNull();
    });

    test('a week read carries the link, for the week in view and for a stored week', async () => {
      const id = addActivity('Sail', { vision: 'nv1' });
      sandbox._setVisionLookup(VISION());
      const inView = await call('read_week', {});
      expect(inView.branches.flatMap(b => b.tasks).find(t => t.id === id).vision).toMatchObject({ id: 'nv1', inherited: false });
      await sandbox.saveWeekIDB('2026-30', weekRec([{ id: 'x', label: 'X', vision: 'nv2' }]));
      const stored = await call('read_week', { week: '2026-30' });
      expect(stored.branches[0].tasks[0].vision).toEqual({ id: 'nv2', label: 'Read more', inherited: false });
    });

    test('add_task with vision links the new task, in one undo step', async () => {
      const t = await call('add_task', { branch: branchId(), label: 'Row', vision: 'nv1' });
      expect(t.vision).toMatchObject({ id: 'nv1', inherited: false });
      expect(findNode(t.id).vision).toBe('nv1');
      expect(undoDepth()).toBe(1);
      await undo();
      expect(findNode(t.id)).toBeFalsy();
      const n = await call('add_task', { branch: branchId(), label: 'Admin', vision: 'none' });
      expect(n.vision).toEqual({ none: true, inherited: false });
    });

    test('add_task vision: an id that is not an intention, a week id and a branch id answer bad_args; so does the Vision in view', async () => {
      const own = addActivity('Mine');
      for (const v of ['nvb1', own, 'nope', 5, null]) {
        await expect(codeOf(call('add_task', { branch: branchId(), label: 'X', vision: v })), String(v)).resolves.toBe('bad_args');
      }
      expect(undoDepth()).toBe(0);
      await call('open_vision', {});
      await expect(codeOf(call('add_task', { branch: 'nvb1', label: 'X', vision: 'nv1' }))).resolves.toBe('bad_args');
      await expect(codeOf(call('add_task', { branch: 'nvb1', label: 'X', vision: 'none' }))).resolves.toBe('bad_args');
    });

    test('a link write while the vision lookup cannot load answers the retryable not_ready, never a false bad_args', async () => {
      sandbox._setVisionLookup(null);
      const real = sandbox.refreshVisionLookup;
      sandbox.refreshVisionLookup = async () => null;
      try {
        const err = await call('add_task', { branch: branchId(), label: 'X', vision: 'nv1' }).catch(e => e);
        expect(err.code).toBe('not_ready');
        expect(undoDepth()).toBe(0);
      } finally { sandbox.refreshVisionLookup = real; }
      sandbox._setVisionLookup(VISION());
      expect((await call('add_task', { branch: branchId(), label: 'X', vision: 'nv1' })).vision).toMatchObject({ id: 'nv1' });
    });

    test('add_task: an explicit vision wins over a remembered name; without it the memory still applies', async () => {
      await sandbox.saveWeekIDB('2026-44', weekRec([{ id: 'm', label: 'Read daily', vision: 'none' }, { id: 'm2', label: 'Sail often', vision: 'nv1' }]));
      sandbox._setVisionLookup(VISION());
      await sandbox.buildNameMemory();
      const explicit = await call('add_task', { branch: branchId(), label: 'Read daily', vision: 'nv2' });
      expect(findNode(explicit.id).vision).toBe('nv2');
      const remembered = await call('add_task', { branch: branchId(), label: 'Sail often' });
      expect(findNode(remembered.id).vision).toBe('nv1');
    });

    test('add_task loads the vision lookup when it has not arrived', async () => {
      expect(sandbox.visionLookup()).toBeNull();
      const t = await call('add_task', { branch: branchId(), label: 'Row', vision: 'nv2' });
      expect(findNode(t.id).vision).toBe('nv2');
    });

    test('set_vision_link links, marks none and clears, each one undo step with an agent toast', async () => {
      const id = addActivity('Row');
      _state.clearToast();
      const linked = await call('set_vision_link', { id, vision: 'nv1' });
      expect(linked.vision).toMatchObject({ id: 'nv1', inherited: false });
      expect(findNode(id).vision).toBe('nv1');
      expect(undoDepth()).toBe(1);
      expect(_state.getToastText()).toContain('Row');
      expect(_state.getToastText()).toContain('linked to Live by the sea');
      expect(_state.getToastIsAgent()).toBe(true);
      await call('set_vision_link', { id, vision: 'none' });
      expect(findNode(id).vision).toBe('none');
      expect(undoDepth()).toBe(2);
      expect(_state.getToastText()).toContain('operations, no link');
      const cleared = await call('set_vision_link', { id, vision: null });
      expect(cleared.vision).toBeNull();
      expect(_state.getToastText()).toContain('link cleared');
      expect(findNode(id).vision).toBeUndefined();
      await call('set_vision_link', { id, vision: 'nv2' });
      await call('set_vision_link', { id, vision: 'clear' });
      expect(findNode(id).vision).toBeUndefined();
      await undo();
      expect(findNode(id).vision).toBe('nv2');
    });

    test('set_vision_link: the same value is a no-op, no snapshot, no toast', async () => {
      const id = addActivity('Row', { vision: 'nv1' });
      sandbox._setVisionLookup(VISION());
      _state.clearToast();
      await call('set_vision_link', { id, vision: 'nv1' });
      await call('set_vision_link', { id: addActivity('Plain'), vision: null });
      expect(undoDepth()).toBe(0);
      expect(_state.getToastText()).toBe('');
    });

    test('set_vision_link: a sub-task takes its own value over the inherited one', async () => {
      const parent = addActivity('Parent', { vision: 'nv1' });
      const kid = addActivity('Kid', {}, parent);
      sandbox._setVisionLookup(VISION());
      expect((await call('set_vision_link', { id: kid, vision: 'nv1' })).vision).toMatchObject({ inherited: false });
      expect(findNode(kid).vision).toBe('nv1');
    });

    test('set_vision_link refuses a branch, a day leaf, a tick leaf and a counter with wrong_type', async () => {
      const run = addActivity('Run');
      setActivityDays(run, new Set([1]));
      setActivityDays(addActivity('Gym'), new Set([2, 3]));
      const leaf = _state.get().nodes.find(n => n.dayChild);
      const pushups = await call('add_task', { branch: branchId(), label: 'Pushups (3x)' });
      const tick = _state.get().nodes.find(n => n.tickChild);
      const parent = addActivity('Old');
      const counter = genId();
      _state.get().nodes.push({ id: counter, type: 'counter', branch: branchId(), parent, label: '', children: [], val: 0, max: 3, _ts: 1 });
      findNode(parent).children.push(counter);
      rebuildNodeMap();
      expect(pushups.id).toBeTruthy();
      for (const id of [branchId(), leaf.id, tick.id, counter]) {
        await expect(codeOf(call('set_vision_link', { id, vision: 'nv1' })), id).resolves.toBe('wrong_type');
      }
      expect(undoDepth()).toBe(1);
    });

    test('set_vision_link answers bad_args for a non-intention or a missing value, not_found for an unknown id', async () => {
      const id = addActivity('Row');
      for (const vision of ['nvb1', id, 'nope', 7]) {
        await expect(codeOf(call('set_vision_link', { id, vision })), String(vision)).resolves.toBe('bad_args');
      }
      await expect(codeOf(call('set_vision_link', { id }))).resolves.toBe('bad_args');
      await expect(codeOf(call('set_vision_link', { id: 'nope', vision: 'none' }))).resolves.toBe('not_found');
      expect(undoDepth()).toBe(0);
    });

    test('set_vision_link: a vision id answers not_in_view from a week; on the Vision it is wrong_type', async () => {
      await expect(codeOf(call('set_vision_link', { id: 'nv1', vision: 'none' }))).resolves.toBe('not_in_view');
      await call('open_vision', {});
      await expect(codeOf(call('set_vision_link', { id: 'nv1', vision: 'none' }))).resolves.toBe('wrong_type');
      await expect(codeOf(call('set_vision_link', { id: 'nvb1', vision: 'none' }))).resolves.toBe('wrong_type');
      expect(visionUndo()).toBe(0);
    });

    test('a week id from the Vision answers not_in_view for set_vision_link too', async () => {
      const id = addActivity('Row');
      await sandbox.saveWeekIDB(WK, structuredClone(_state.get()));
      await call('open_vision', {});
      await expect(codeOf(call('set_vision_link', { id, vision: 'nv1' }))).resolves.toBe('not_in_view');
    });

    test('projectIntention: served from the cache, null while none is computed', async () => {
      const vis = new Map(VISION().nodes.map(n => [n.id, n]));
      const cold = sandbox.projectIntention(vis.get('nv1'), vis);
      expect(cold.served).toBeNull();
      await sandbox.saveWeekIDB(wkey(0), weekRec([
        { id: 't1', label: 'Row', vision: 'nv1a', done: true, doneAt: doneAt(0) },
        { id: 't2', label: 'Read', vision: 'nv2', done: true, doneAt: doneAt(0, '11') },
      ]));
      const v = await call('read_vision', {});
      const byId = {};
      const walk = i => { byId[i.id] = i; i.children.forEach(walk); };
      v.branches[0].intentions.forEach(walk);
      expect(byId.nv1a.served).toEqual({ done4w: 1, rollup4w: 1, lastServedWeek: wkey(0), starving: false });
      expect(byId.nv1.served).toEqual({ done4w: 0, rollup4w: 1, lastServedWeek: wkey(0), starving: false });
      expect(byId.nv2.served.done4w).toBe(1);
    });

    test('read_vision and open_vision settle the serving first, so the first read is not empty-handed', async () => {
      await sandbox.saveWeekIDB(wkey(0), weekRec([{ id: 't1', label: 'Row', vision: 'nv2', done: true, doneAt: doneAt(0) }]));
      expect(sandbox.visionServing()).toBeNull();
      expect((await call('read_vision', {})).branches[0].intentions[1].served).toMatchObject({ done4w: 1 });
      sandbox.clearVisionServing();
      expect((await call('open_vision', {})).branches[0].intentions[1].served).toMatchObject({ done4w: 1 });
    });

    test('a critical intention that received nothing reads starving', async () => {
      await sandbox.saveValueIDB('vision', { ...VISION(), nodes: VISION().nodes.map(n => (n.id === 'nv1' ? { ...n, priority: 'critical' } : n)) });
      await sandbox.saveWeekIDB(wkey(0), weekRec([{ id: 't1', label: 'Read', vision: 'nv2', done: true, doneAt: doneAt(0) }]));
      const v = await call('read_vision', {});
      expect(v.branches[0].intentions[0].served.starving).toBe(true);
      expect(v.branches[0].intentions[1].served.starving).toBe(false);
    });

    test('vision_activity: done leaves per intention and ancestor, newest first, as { week, label, doneAt, taskId }', async () => {
      await sandbox.saveWeekIDB(wkey(0), weekRec([
        { id: 't1', label: 'Row on Sunday', vision: 'nv1a', done: true, doneAt: doneAt(0, '08') },
        { id: 't2', label: 'Open task', vision: 'nv1a' },
        { id: 't3', label: 'Unlinked', done: true, doneAt: doneAt(0) },
        { id: 't4', label: 'Ops', vision: 'none', done: true, doneAt: doneAt(0) },
      ]));
      await sandbox.saveWeekIDB(wkey(2), weekRec([{ id: 't5', label: 'Read a chapter', vision: 'nv2', done: true, doneAt: doneAt(2) }, { id: 't6', label: 'Sail', vision: 'nv1', done: true, doneAt: doneAt(2, '12') }]));
      const r = await call('vision_activity', {});
      expect(r).toMatchObject({ weeks: 4, from: wkey(3), to: wkey(0) });
      const by = Object.fromEntries(r.intentions.map(i => [i.id, i]));
      expect(by.nv1a.done).toEqual([{ week: wkey(0), label: 'Row on Sunday', doneAt: doneAt(0, '08'), taskId: 't1' }]);
      // The parent intention receives its own and its descendants', newest first.
      expect(by.nv1.done.map(d => d.taskId)).toEqual(['t1', 't6']);
      expect(by.nv2.done.map(d => d.taskId)).toEqual(['t5']);
      expect(r.intentions.map(i => i.id).sort()).toEqual(['nv1', 'nv1a', 'nv2']);
    });

    test('vision_activity sorts by week first: a done leaf with no doneAt in the newest week leads', async () => {
      await sandbox.saveWeekIDB(wkey(0), weekRec([{ id: 'n1', label: 'No stamp', vision: 'nv1', done: true }]));
      await sandbox.saveWeekIDB(wkey(2), weekRec([{ id: 'o1', label: 'Older', vision: 'nv1', done: true, doneAt: doneAt(2) }]));
      const r = await call('vision_activity', { id: 'nv1' });
      expect(r.intentions[0].done.map(d => d.taskId)).toEqual(['n1', 'o1']);
    });

    test('vision_activity with an id returns that intention only, empty when it received nothing', async () => {
      await sandbox.saveWeekIDB(wkey(1), weekRec([{ id: 't1', label: 'Row', vision: 'nv1a', done: true, doneAt: doneAt(1) }]));
      const one = await call('vision_activity', { id: 'nv1' });
      expect(one.intentions).toHaveLength(1);
      expect(one.intentions[0]).toMatchObject({ id: 'nv1', label: 'Live by the sea' });
      expect(one.intentions[0].done.map(d => d.taskId)).toEqual(['t1']);
      const none = await call('vision_activity', { id: 'nv2' });
      expect(none.intentions).toEqual([{ id: 'nv2', label: 'Read more', done: [] }]);
    });

    test('vision_activity: weeks default 4, up to 26; out of range is bad_args; an unknown id not_found', async () => {
      // The weeks seeded here are counted back from today, and a week that is the
      // one in view is read from memory, not from IndexedDB. Park the view on next
      // week, which the window never reaches, so no calendar week makes the fixed
      // week of the shared setup coincide with a seeded one.
      _state.setWeekKey(wkey(-1));
      await sandbox.saveWeekIDB(wkey(4), weekRec([{ id: 't1', label: 'Old', vision: 'nv2', done: true, doneAt: doneAt(4) }]));
      await sandbox.saveWeekIDB(wkey(20), weekRec([{ id: 't2', label: 'Older', vision: 'nv2', done: true, doneAt: doneAt(20) }]));
      expect((await call('vision_activity', {})).intentions).toEqual([]);
      expect((await call('vision_activity', { weeks: 5 })).intentions[0].done.map(d => d.taskId)).toEqual(['t1']);
      const wide = await call('vision_activity', { weeks: 26, id: 'nv2' });
      expect(wide.intentions[0].done.map(d => d.taskId)).toEqual(['t1', 't2']);
      for (const weeks of [0, 27, 1.5, '4', -1]) {
        await expect(codeOf(call('vision_activity', { weeks })), String(weeks)).resolves.toBe('bad_args');
      }
      await expect(codeOf(call('vision_activity', { id: 'nope' }))).resolves.toBe('not_found');
      await expect(codeOf(call('vision_activity', { id: 'nvb1' }))).resolves.toBe('wrong_type');
      await expect(codeOf(call('vision_activity', { extra: 1 }))).resolves.toBe('bad_args');
    });

    test('vision_activity reports a tick as its task and reads the week in view from memory, opening nothing', async () => {
      // The week in view is today's week (so it never leaves the window) and unsaved here.
      const WK = wkey(0);
      _state.setWeekKey(WK);
      const parent = addActivity('Pushups (3x)', { vision: 'nv2' });
      addActivity('1', { tickChild: true, tickIndex: 1, done: true, doneAt: doneAt(0, '09') }, parent);
      addActivity('2', { tickChild: true, tickIndex: 2, done: true, doneAt: doneAt(0, '10') }, parent);
      const r = await call('vision_activity', { id: 'nv2', weeks: 6 });
      expect(r.intentions[0].done).toEqual([
        { week: WK, label: 'Pushups (3x)', doneAt: doneAt(0, '10'), taskId: parent },
        { week: WK, label: 'Pushups (3x)', doneAt: doneAt(0, '09'), taskId: parent },
      ]);
      expect(_state.getWeekKey()).toBe(WK);
      expect(_state.getMapKind()).toBe('week');
      expect(undoDepth()).toBe(0);
    });

    test('vision_activity reports a done legacy counter as its task, not its own id', async () => {
      _state.setWeekKey(wkey(0));
      const parent = addActivity('Read 5 pages', { vision: 'nv2' });
      addActivity('', { type: 'counter', val: 5, max: 5, done: true, doneAt: doneAt(0, '09') }, parent);
      const r = await call('vision_activity', { id: 'nv2' });
      expect(r.intentions[0].done).toEqual([{ week: wkey(0), label: 'Read 5 pages', doneAt: doneAt(0, '09'), taskId: parent }]);
    });

    test('vision_activity: a non-string id is bad_args; a week that fails to read counts as empty', async () => {
      await expect(codeOf(call('vision_activity', { id: 5 }))).resolves.toBe('bad_args');
      await sandbox.saveWeekIDB(wkey(1), weekRec([{ id: 't1', label: 'Row', vision: 'nv2', done: true, doneAt: doneAt(1) }]));
      await sandbox.saveWeekIDB(wkey(2), weekRec([{ id: 't2', label: 'Other', vision: 'nv2', done: true, doneAt: doneAt(2) }]));
      const real = sandbox.loadWeekIDB;
      sandbox.loadWeekIDB = wk => (wk === wkey(1) ? Promise.reject(new Error('boom')) : real(wk));
      try {
        const r = await call('vision_activity', { id: 'nv2' });
        expect(r.intentions[0].done.map(d => d.taskId)).toEqual(['t2']);
      } finally { sandbox.loadWeekIDB = real; }
    });

    test('vision_activity works while the Vision is in view', async () => {
      await sandbox.saveWeekIDB(wkey(0), weekRec([{ id: 't1', label: 'Row', vision: 'nv2', done: true, doneAt: doneAt(0) }]));
      await call('open_vision', {});
      const r = await call('vision_activity', { id: 'nv2' });
      expect(r.intentions[0].done.map(d => d.taskId)).toEqual(['t1']);
      expect(_state.getMapKind()).toBe('vision');
    });
  });
});

describe('agent add commands follow the site', () => {
  const base = 'claude mcp add --scope user zenit-week -- npx -y zenit-week-mcp@1';
  const once = `claude mcp get zenit-week >/dev/null 2>&1 || ${base}`;
  test.each(['https://zenitweek.com', 'https://www.zenitweek.com', 'http://localhost:8080', 'http://127.0.0.1:5000'])(
    'built-in site %s adds Claude Code only when it is missing', o => expect(bridgeAddCmd('claude-code', o, false)).toBe(once));
  test('on Windows Claude Code gets the plain command (PowerShell 5 has no ||)', () => {
    expect(bridgeAddCmd('claude-code', 'https://zenitweek.com', true)).toBe(base);
    expect(bridgeAddCmd('claude-code', 'https://abc.ngrok-free.dev', true))
      .toBe(`npx -y zenit-week-mcp@1 origins add https://abc.ngrok-free.dev && ${base}`);
  });
  test('a tunnel adds its own site after the agent is in place', () => {
    expect(bridgeAddCmd('claude-code', 'https://abc.ngrok-free.dev', false))
      .toBe(`${once} && npx -y zenit-week-mcp@1 origins add https://abc.ngrok-free.dev`);
  });
  test('a site the server cannot add (not https) copies the plain command', () => {
    expect(bridgeAddCmd('claude-code', 'http://192.168.1.5:8080', false)).toBe(once);
  });
  test('Grok Build gets its own command', () => {
    expect(bridgeAddCmd('grok', 'https://zenitweek.com')).toBe('grok mcp add zenit-week -- npx -y zenit-week-mcp@1');
  });
  test('Codex and Gemini CLI get their own commands', () => {
    expect(bridgeAddCmd('codex', 'https://zenitweek.com')).toBe('codex mcp add zenit-week -- npx -y zenit-week-mcp@1');
    expect(bridgeAddCmd('gemini', 'https://abc.ngrok-free.dev'))
      .toBe('npx -y zenit-week-mcp@1 origins add https://abc.ngrok-free.dev && gemini mcp add --scope user zenit-week npx zenit-week-mcp@1');
  });
  test('a dev copy installs its own checkout as zenit-week-dev, not the published package', () => {
    const dev = '/Users/dev/zenit-week/mcp/server.js';
    const add = `claude mcp add --scope user zenit-week-dev -- node "${dev}"`;
    const replace = 'claude mcp remove --scope user zenit-week-dev >/dev/null 2>&1;';
    expect(bridgeAddCmd('claude-code', 'https://abc.ngrok-free.dev', false, dev))
      .toBe(`${replace} ${add} && node "${dev}" origins add https://abc.ngrok-free.dev`);
    expect(bridgeAddCmd('claude-code', 'http://localhost:3000', false, dev)).toBe(`${replace} ${add}`);
    expect(bridgeAddCmd('gemini', 'http://localhost:3000', false, dev)).toBe(`gemini mcp add --scope user zenit-week-dev node "${dev}"`);
  });
});

describe('server version (mcp-updates.md section 5)', () => {
  const bump = (v, d) => v.split('.').map((n, i) => (i === 1 ? Number(n) + d : n)).join('.');
  const ahead = bump(SERVER_LATEST, 1);
  let toasts;
  beforeEach(() => {
    toasts = [];
    // Only the update toasts (the agent's); "Paired with" is another one.
    sandbox.showToast = (msg, ms, opts) => { if (opts?.agent) toasts.push({ msg, ms, ...opts }); };
  });

  test('versions compare by number; a missing one is older than any', () => {
    expect(bridgeCompareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(bridgeCompareVersions('1.2.0', '1.2.0')).toBe(0);
    expect(bridgeCompareVersions(null, '1.0.0')).toBe(-1);
    expect(bridgeCompareVersions('x', '1.0.0')).toBe(-1);
  });

  test('section 5.1: needed below minServer, available below latest, reload above, none when equal', () => {
    expect(bridgeServerVerdict('1.1.0', { minServer: '1.2.0', latest: '1.3.0' })).toBe('needed');
    expect(bridgeServerVerdict('1.2.0', { minServer: '1.2.0', latest: '1.3.0' })).toBe('available');
    expect(bridgeServerVerdict(null, { latest: '1.2.0' })).toBe('available');
    expect(bridgeServerVerdict('1.3.0', { latest: '1.3.0' })).toBeNull();
    expect(bridgeServerVerdict('1.4.0', { latest: '1.3.0' })).toBe('reload');
  });

  test('ready names the latest server release; a current server reads Connected with its version', async () => {
    const ws = await pairedSocket();
    expect(ws.sent.find(f => f.type === 'ready').serverLatest).toBe(SERVER_LATEST);
    expect(_state.getBridgeStatus().state).toBe('connected');
    expect(_state.getBridgeStatus().agents[0]).toMatchObject({ version: SERVER_LATEST, install: 'npx', update: null });
    expect(toasts).toEqual([]);
  });

  test('a server before 1.2.0 (no version) cannot read the manifest: update-needed, its install hint, one toast per release', async () => {
    serve(47831, { version: null, install: 'mcpb' });
    turnOn();
    await pairVia(47831);
    await until(() => _state.getBridgeStatus().state === 'update-needed');
    const { agents } = _state.getBridgeStatus();
    expect(agents[0]).toMatchObject({ version: null, install: 'mcpb', update: 'needed' });
    expect(bridgeUpdateHintKey(agents)).toBe('bridge.state.update-server-mcpb');
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toMatchObject({ agent: true });
    expect(toasts[0].msg).toContain(SERVER_LATEST);
    expect(_state.getLocalStorage('zenit-week-bridge-update-toast')).toBe(SERVER_LATEST);
    // Reconnecting, or the tab coming back, does not repeat it.
    bridgeDisconnect();
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'update-needed');
    bridgeConnect();
    expect(toasts).toHaveLength(1);
  });

  test('a hidden tab waits with the toast until it is in front', async () => {
    serve(47831, { version: null });
    turnOn();
    await pairVia(47831);
    await until(() => _state.getBridgeStatus().state === 'update-needed');
    bridgeDisconnect();
    toasts = [];
    sandbox.localStorage.removeItem('zenit-week-bridge-update-toast');
    sandbox.document.visibilityState = 'hidden';
    turnOn();
    await until(() => _state.getBridgeStatus().state === 'update-needed');
    expect(toasts).toEqual([]);
    // Back in front: the visibility handler's refresh shows it.
    sandbox.document.visibilityState = 'visible';
    bridgeConnect();
    expect(toasts).toHaveLength(1);
  });

  test('a server newer than the page reads Reload Zenit Week', async () => {
    serve(47831, { version: ahead });
    turnOn();
    await pairVia(47831);
    await until(() => _state.getBridgeStatus().state === 'reload-app');
    expect(toasts).toEqual([]);
  });

  test('unknown_tool names the side to fix', async () => {
    expect(bridgeUnknownToolMessage('new_tool', { version: ahead, install: 'npx' })).toMatch(/reload Zenit Week/);
    expect(bridgeUnknownToolMessage('old_tool', { version: null, install: 'repo' })).toMatch(/update it: pull the Zenit Week repository/);
    expect(bridgeUnknownToolMessage('x', { version: SERVER_LATEST, install: 'npx' })).not.toMatch(/reload|update/);
    serve(47831, { version: ahead });
    turnOn();
    const { ws } = await pairVia(47831);
    await serverCall(ws, { id: 1, tool: 'new_tool', args: {} });
    expect(ws.sent.at(-1).error.message).toMatch(/^new_tool .*reload Zenit Week/);
  });
});

describe('manifest (mcp-updates.md section 3)', () => {
  test('sent right after ready, to a paired server only', async () => {
    const ws = await pairedSocket();
    await until(() => ws.sent.some(f => f.type === 'manifest'));
    const types = ws.sent.map(f => f.type);
    expect(types.indexOf('manifest')).toBe(types.indexOf('ready') + 1);
    const { manifest } = ws.sent.find(f => f.type === 'manifest');
    expect(manifest.manifestVersion).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(manifest.tools.map(t => t.name)).toEqual(bridgeManifest().tools.map(t => t.name));
    expect(servers.get(47831).tab.manifest.tools.length).toBe(manifest.tools.length);
  });

  test('every tool an agent sees runs here; every write tool is described; resources name read tools', () => {
    const tools = _state.getBridgeTools();
    const m = bridgeManifest();
    for (const t of m.tools) {
      expect(tools[t.name], t.name).toBeTruthy();
      expect(t.description, t.name).toMatch(/\w.*\.$/);
      expect(t.inputSchema.type, t.name).toBe('object');
      expect(typeof t.annotations.readOnlyHint, t.name).toBe('boolean');
    }
    const listed = new Set(m.tools.map(t => t.name));
    const viaResource = new Set(m.resources.map(r => r.tool).filter(Boolean));
    for (const [name, def] of Object.entries(tools)) {
      expect(listed.has(name) || (def.read && viaResource.has(name)), `${name} is neither listed nor read by a resource`).toBe(true);
    }
    for (const r of m.resources) if (r.tool) expect(tools[r.tool]?.read, r.name).toBe(true);
  });
});

// The review's agent surface (docs/specs/vision-review.md section 6, rows 3 to 10):
// the app holds the state, the bridge reads it and stores what the user said in
// conversation; nothing here finishes or discards a review.
describe('vision review (spec section 6)', () => {
  const WK = '2026-45';
  const DAY = 86400000;
  const iso = ms => new Date(ms).toISOString();
  const vb = (id, children = []) => ({ id, type: 'branch', branch: id, label: 'Sea', children, side: 'left', _ts: 1 });
  const intent = (id, parent, extra = {}) => ({ id, type: 'activity', branch: 'nvb1', parent, label: 'L ' + id, children: [], _ts: 1, ...extra });
  // Order of the walk: r1 (3m, due), r2 (legacy year), r3, r3x. r4 achieved and r5 let go are skipped.
  const RECORD = () => ({
    nodes: [
      vb('nvb1', ['r1', 'r2', 'r3', 'r4', 'r5']),
      intent('r1', 'nvb1', { horizon: '3m', horizonAt: iso(Date.now() - 100 * DAY) }),
      intent('r2', 'nvb1', { horizon: 'year' }),
      intent('r3', 'nvb1', { children: ['r3x'] }), intent('r3x', 'r3'),
      intent('r4', 'nvb1', { achieved: true, achievedAt: iso(Date.now() - DAY), horizon: '3m', horizonAt: iso(Date.now() - 2 * DAY) }),
      intent('r5', 'nvb1', { dropped: true }),
    ],
    tombstones: [], crdtVersion: 1,
  });
  const node = id => _state.get().nodes.find(n => n.id === id);
  const visionUndo = () => _state.getVisionUndoStack().length;
  const hist = () => _state.getVisionHistory();
  const barUp = () => _state.getElement('vision-review-bar').classList.contains('visible');
  const settleIO = () => _state.settleVisionHistory();
  const ids = r => r.pending.map(p => p.id);
  // The app's own Keep for a due or legacy intention, which the bridge's confirm_intention refuses.
  const keepIntention = id => sandbox.recordReviewDecision(id, 'keep');

  beforeEach(async () => {
    _state.setTipsSeen({ vision: true });
    _state.useRealIDB(true);
    const db = await sandbox.openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['weeks', 'misc'], 'readwrite');
      tx.objectStore('weeks').clear();
      tx.objectStore('misc').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    forgetVisionHistory();
    _state.setMapKind('week');
    _state.setCurrentView('mindmap');
    _state.setWindowInnerWidth(1280);
    const week = defaultWeekData();
    await sandbox.saveWeekIDB(WK, structuredClone(week));
    await sandbox.saveValueIDB('vision', RECORD());
    _state.set(week);
    _state.clearToast();
    await loadVisionHistory();
  });
  afterEach(async () => {
    await settleIO();
    pauseVisionReview();
    if (_state.getMapKind() === 'vision') await sandbox.switchView('mindmap');
    forgetVisionHistory();
    _state.useRealIDB(false);
  });

  const inView = async () => { await call('open_vision', {}); _state.clearToast(); };

  test('row 3: read_vision_review from a week view lists the whole order with a reason each, and opens nothing', async () => {
    const r = await call('read_vision_review', {});
    expect(_state.getMapKind()).toBe('week');
    expect(Object.keys(r).sort()).toEqual(['decided', 'due', 'inProgress', 'lastReviewAt', 'pending', 'snapshots', 'total']);
    expect(r).toMatchObject({ lastReviewAt: null, inProgress: false, total: 4, decided: 0, snapshots: [] });
    expect(r.pending).toEqual([
      { id: 'r1', label: 'L r1', branch: 'Sea', reason: 'due' },
      { id: 'r2', label: 'L r2', branch: 'Sea', reason: 'legacy-horizon' },
      { id: 'r3', label: 'L r3', branch: 'Sea', reason: 'open' },
      { id: 'r3x', label: 'L r3x', branch: 'Sea', reason: 'open' },
    ]);
    expect(visionUndo()).toBe(0);
    expect(hist().current).toBeNull();
  });

  test('row 3: the reason is the bar\'s own, a starving intention included', async () => {
    const week = sandbox.weekKeyForDate(new Date());
    _state.setVisionServing({
      anchorWeek: week, anyLink: true,
      byId: new Map([['r3', { done4w: 0, rollup4w: 0, lastServedWeek: null, starving: true }]]),
    });
    const r = await call('read_vision_review', {});
    expect(r.pending.find(p => p.id === 'r3').reason).toBe('starving');
    // One function, two readers: the pending list and the bar's hint.
    expect(sandbox.visionReviewReason(node('r3') || RECORD().nodes.find(n => n.id === 'r3'))).toBe('starving');
  });

  test('row 3: due follows the dot\'s rule (lastReviewAt older than 91 days)', async () => {
    expect((await call('read_vision_review', {})).due).toBe(false);
    const h = emptyVisionHistory();
    h.lastReviewAt = iso(Date.now() - 92 * DAY);
    await saveVisionHistory(h);
    const r = await call('read_vision_review', {});
    expect(r).toMatchObject({ due: true, lastReviewAt: h.lastReviewAt });
    const fresh = emptyVisionHistory();
    fresh.lastReviewAt = iso(Date.now() - 90 * DAY);
    await saveVisionHistory(fresh);
    expect((await call('read_vision_review', {})).due).toBe(false);
  });

  test('row 3: with a walk in progress, pending drops what holds a decision, and snapshots list id, at, kind, counts', async () => {
    await inView();
    await call('start_vision_review', {});
    keepIntention('r1');
    const r = await call('read_vision_review', {});
    expect(r).toMatchObject({ inProgress: true, total: 4, decided: 1 });
    expect(ids(r)).toEqual(['r2', 'r3', 'r3x']);
    expect(r.snapshots).toHaveLength(1);
    expect(Object.keys(r.snapshots[0]).sort()).toEqual(['at', 'counts', 'id', 'kind']);
    expect(r.snapshots[0].kind).toBe('before-first-review');
  });

  test('row 3: read from a week view while a walk is in progress, nothing opened', async () => {
    await inView();
    await call('start_vision_review', {});
    keepIntention('r1');
    await call('open_week', { week: WK });
    const r = await call('read_vision_review', {});
    expect(_state.getMapKind()).toBe('week');
    expect(r).toMatchObject({ inProgress: true, decided: 1 });
    expect(ids(r)).toEqual(['r2', 'r3', 'r3x']);
  });

  test('row 3: a vision with no open intention reads empty pending', async () => {
    await sandbox.saveValueIDB('vision', { nodes: [vb('nvb1', [])], tombstones: [], crdtVersion: 1 });
    sandbox.clearVisionServing();
    await sandbox.refreshVisionLookup();
    const r = await call('read_vision_review', {});
    expect(r).toMatchObject({ pending: [], total: 0, due: false, inProgress: false });
  });

  test('row 4: start_vision_review opens the Vision, takes the first snapshot, shows the bar, answers row 3\'s resource; one agent toast; no vision undo entry', async () => {
    const r = await call('start_vision_review', {});
    expect(_state.getMapKind()).toBe('vision');
    expect(hist().current).toMatchObject({ decisions: {} });
    expect(hist().snapshots.map(sn => sn.kind)).toEqual(['before-first-review']);
    expect(barUp()).toBe(true);
    expect(_state.getReviewStepId()).toBe('r1');
    expect(r).toMatchObject({ inProgress: true, total: 4, decided: 0 });
    expect(ids(r)).toEqual(['r1', 'r2', 'r3', 'r3x']);
    expect(visionUndo()).toBe(0);
    expect(_state.getToastIsAgent()).toBe(true);
  });

  test('row 4: with one paused it resumes it, not a second walk', async () => {
    await call('start_vision_review', {});
    keepIntention('r1');
    const startedId = hist().current.id;
    pauseVisionReview();
    expect(barUp()).toBe(false);
    const r = await call('start_vision_review', {});
    expect(hist().current.id).toBe(startedId);
    expect(barUp()).toBe(true);
    expect(_state.getReviewStepId()).toBe('r2');
    expect(r).toMatchObject({ decided: 1 });
    expect(hist().snapshots).toHaveLength(1);
  });

  test('row 4: no open intention is wrong_type, and nothing starts', async () => {
    await sandbox.saveValueIDB('vision', { nodes: [vb('nvb1', ['r5']), intent('r5', 'nvb1', { dropped: true })], tombstones: [], crdtVersion: 1 });
    const err = await call('start_vision_review', {}).catch(e => e);
    expect(err.code).toBe('wrong_type');
    expect(err.message).toMatch(/no open intention/);
    expect(hist().current).toBeNull();
    expect(barUp()).toBe(false);
  });

  test('row 5: confirm_intention stores keep, advances the bar and shows an agent toast', async () => {
    await call('start_vision_review', {});
    keepIntention('r1');
    keepIntention('r2');
    // The app's timers run fast here, so the toast is caught as it is shown.
    const toasts = [];
    const realToast = sandbox.showToast;
    sandbox.showToast = (text, ms, opts) => { toasts.push([text, opts]); return realToast(text, ms, opts); };
    let r;
    try { r = await call('confirm_intention', { id: 'r3' }); } finally { sandbox.showToast = realToast; }
    expect(hist().current.decisions).toEqual({ r1: 'keep', r2: 'keep', r3: 'keep' });
    expect(_state.getReviewStepId()).toBe('r3x');
    expect(ids(r)).toEqual(['r3x']);
    expect(toasts).toHaveLength(1);
    expect(toasts[0][0]).toContain('L r3');
    expect(toasts[0][1]).toMatchObject({ agent: true });
    expect(visionUndo()).toBe(0);
  });

  test('row 5: confirm_intention refuses a due goal and a legacy year horizon, naming the tools to use; nothing is stored', async () => {
    await call('start_vision_review', {});
    for (const id of ['r1', 'r2']) {
      const err = await call('confirm_intention', { id }).catch(e => e);
      expect(err.code).toBe('wrong_type');
      expect(err.message).toMatch(/extend_horizon, set_status achieved, set_status dropped or set_horizon/);
    }
    expect(hist().current.decisions).toEqual({});
    expect(_state.getReviewStepId()).toBe('r1');
    // The bar and the bridge read one classification.
    expect(sandbox.reviewStepCase(node('r1'))).toBe('due');
    expect(sandbox.reviewStepCase(node('r2'))).toBe('legacy');
  });

  test('row 4: a paused review whose remaining intentions were all closed finishes at once; the toast says so and inProgress is false', async () => {
    await call('start_vision_review', {});
    keepIntention('r1');
    keepIntention('r2');
    pauseVisionReview();
    // Close what is left while the walk is paused (r3 let go, r3x achieved).
    node('r3').dropped = true;
    node('r3x').achieved = true;
    const toasts = [];
    const realToast = sandbox.showToast;
    sandbox.showToast = (text, ms, opts) => { toasts.push([text, opts]); return realToast(text, ms, opts); };
    let r;
    try { r = await call('start_vision_review', {}); } finally { sandbox.showToast = realToast; }
    expect(r.inProgress).toBe(false);
    expect(hist().current).toBeNull();
    expect(barUp()).toBe(false);
    expect(toasts.map(x => x[0])).toEqual([sandbox.t('bridge.toast.start_vision_review_finished')]);
    expect(toasts[0][0]).not.toBe(sandbox.t('bridge.toast.start_vision_review'));
    expect(toasts[0][1]).toMatchObject({ agent: true });
  });

  test('row 5: confirming an intention the bar is not on keeps the bar where it is', async () => {
    await call('start_vision_review', {});
    await call('confirm_intention', { id: 'r3' });
    expect(hist().current.decisions).toEqual({ r3: 'keep' });
    expect(_state.getReviewStepId()).toBe('r1');
  });

  test('row 5: wrong_type with no walk in progress, for a decided, closed or unknown-kind node; not_in_view and not_found as the other vision tools', async () => {
    await inView();
    const none = await call('confirm_intention', { id: 'r1' }).catch(e => e);
    expect(none.code).toBe('wrong_type');
    expect(none.message).toMatch(/no review is in progress/);
    await call('start_vision_review', {});
    keepIntention('r1');
    await expect(codeOf(call('confirm_intention', { id: 'r1' }))).resolves.toBe('wrong_type');   // already decided
    await expect(codeOf(call('confirm_intention', { id: 'r4' }))).resolves.toBe('wrong_type');   // achieved
    await expect(codeOf(call('confirm_intention', { id: 'r5' }))).resolves.toBe('wrong_type');   // let go
    await expect(codeOf(call('confirm_intention', { id: 'nvb1' }))).resolves.toBe('wrong_type'); // a branch
    await expect(codeOf(call('confirm_intention', { id: 'nope' }))).resolves.toBe('not_found');
    await expect(codeOf(call('confirm_intention', {}))).resolves.toBe('bad_args');
    await expect(codeOf(call('confirm_intention', { id: 'r2', extra: 1 }))).resolves.toBe('bad_args');
    await call('open_week', { week: WK });
    await expect(codeOf(call('confirm_intention', { id: 'r2' }))).resolves.toBe('not_in_view');
    const weekTask = addActivity('Gym');
    await expect(codeOf(call('confirm_intention', { id: weekTask }))).resolves.toBe('wrong_type');
    expect(hist().current.decisions).toEqual({ r1: 'keep' });
  });

  test('row 5 and 9: the last confirmation finishes the review in the app: snapshot, lastReviewAt, current null, the closing dialog', async () => {
    await call('start_vision_review', {});
    for (const id of ['r1', 'r2', 'r3']) keepIntention(id);
    expect(hist().current).not.toBeNull();
    const last = await call('confirm_intention', { id: 'r3x' });
    expect(hist().current).toBeNull();
    expect(typeof hist().lastReviewAt).toBe('string');
    expect(hist().snapshots.map(sn => sn.kind)).toEqual(['before-first-review', 'review']);
    expect(hist().snapshots[1].counts).toMatchObject({ kept: 4 });
    expect(dialog?.open).toBe(true);
    // Finished: nothing is in progress any more, so pending is the whole order again.
    expect(last).toMatchObject({ inProgress: false, decided: 0, total: 4, lastReviewAt: hist().lastReviewAt });
    expect(last.snapshots.map(sn => sn.kind)).toEqual(['before-first-review', 'review']);
  });

  test('row 5: confirming while the review is paused stores the decision and does not bring the bar back', async () => {
    await call('start_vision_review', {});
    pauseVisionReview();
    keepIntention('r2');
    expect(hist().current.decisions).toEqual({ r2: 'keep' });
    expect(barUp()).toBe(false);
  });

  test('row 9: no tool finishes or discards a review, and no tool decides without a toast', () => {
    const names = bridgeManifest().tools.map(t => t.name);
    expect(names.filter(n => /(^|_)(finish|discard|abandon)(_|$)/.test(n))).toEqual([]);
    expect(Object.keys(_state.getBridgeTools()).filter(n => /(^|_)(finish|discard|abandon)(_|$)/.test(n))).toEqual([]);
    return expect(codeOf(call('finish_vision_review', {}))).resolves.toBe('unknown_tool');
  });

  describe('row 6: existing writes during a walk-through', () => {
    beforeEach(async () => {
      await call('start_vision_review', {});
      _state.clearToast();
    });

    test('set_status dropped on the pending step stores letgo once and advances; the let-go subtree leaves the walk', async () => {
      await call('set_status', { id: 'r3', status: 'dropped' });
      expect(hist().current.decisions).toEqual({ r3: 'letgo' });
      expect(ids(await call('read_vision_review', {}))).toEqual(['r1', 'r2']);
      expect(_state.getToastIsAgent()).toBe(true);
    });

    test('set_status achieved on the step the bar is on stores achieved once and advances the bar', async () => {
      await call('set_horizon', { id: 'r3', horizon: '12m' });
      await call('set_status', { id: 'r1', status: 'achieved' });
      expect(hist().current.decisions).toEqual({ r3: 'horizon', r1: 'achieved' });
      expect(_state.getReviewStepId()).toBe('r2');
      expect(hist().current.updatedAt).toBeGreaterThan(0);
    });

    test('the step the bar is on records exactly one decision per write (no second record from the bar\'s refresh)', async () => {
      const seen = [];
      const real = sandbox.recordReviewDecision;
      sandbox.recordReviewDecision = (id, d) => { seen.push([id, d]); return real(id, d); };
      try {
        await call('set_status', { id: 'r1', status: 'achieved' });
      } finally { sandbox.recordReviewDecision = real; }
      expect(seen.filter(([id]) => id === 'r1')).toHaveLength(1);
      expect(hist().current.decisions.r1).toBe('achieved');
    });

    test('rename_task stores edit; set_horizon stores horizon; each advances the bar', async () => {
      await call('rename_task', { id: 'r1', label: 'Renamed' });
      expect(hist().current.decisions).toEqual({ r1: 'edit' });
      expect(_state.getReviewStepId()).toBe('r2');
      await call('set_horizon', { id: 'r2', horizon: '12m' });
      expect(hist().current.decisions).toEqual({ r1: 'edit', r2: 'horizon' });
      expect(_state.getReviewStepId()).toBe('r3');
    });

    test('an intention already decided, closed or not walked stores nothing more', async () => {
      keepIntention('r1');
      await call('rename_task', { id: 'r1', label: 'Again' });               // already decided
      expect(hist().current.decisions).toEqual({ r1: 'keep' });
      await call('set_status', { id: 'r5', status: 'undone' });              // taken back: opens, but not walked
      await call('rename_task', { id: 'r5', label: 'Back' });
      const added = await call('add_task', { branch: 'nvb1', label: 'New one' });
      await call('rename_task', { id: added.id, label: 'New one, renamed' }); // added during the walk
      expect(hist().current.decisions).toEqual({ r1: 'keep' });
    });

    test('a no-op write (same horizon) is no answer', async () => {
      await call('set_horizon', { id: 'r1', horizon: '3m' });
      expect(hist().current.decisions).toEqual({});
    });

    test('while the walk is paused the write still stores its decision', async () => {
      pauseVisionReview();
      await call('rename_task', { id: 'r3', label: 'Quiet' });
      expect(hist().current.decisions).toEqual({ r3: 'edit' });
      expect(barUp()).toBe(false);
    });

    test('the write that answers the last pending intention finishes the review', async () => {
      for (const id of ['r1', 'r2', 'r3']) keepIntention(id);
      await call('set_status', { id: 'r3x', status: 'dropped' });
      expect(hist().current).toBeNull();
      expect(hist().snapshots.map(sn => sn.kind)).toEqual(['before-first-review', 'review']);
      expect(dialog?.open).toBe(true);
    });
  });

  test('row 6: outside a walk-through the writes are as before, and store nothing', async () => {
    await inView();
    await call('set_status', { id: 'r3', status: 'dropped' });
    await call('rename_task', { id: 'r1', label: 'Plain' });
    await call('set_horizon', { id: 'r2', horizon: 'none' });
    expect(hist().current).toBeNull();
    expect(hist().snapshots).toEqual([]);
    expect(visionUndo()).toBe(3);
  });

  test('row 7: extend_horizon restamps a due goal as one undo step with an agent toast', async () => {
    await inView();
    const before = node('r1').horizonAt;
    const r = await call('extend_horizon', { id: 'r1' });
    expect(Date.parse(node('r1').horizonAt)).toBeGreaterThan(Date.parse(before));
    expect(r).toMatchObject({ id: 'r1', horizon: '3m', due: false });
    expect(visionUndo()).toBe(1);
    expect(_state.getToastIsAgent()).toBe(true);
    expect(hist().current).toBeNull();
  });

  test('row 7: in a walk-through it stores extend and advances', async () => {
    await call('start_vision_review', {});
    await call('extend_horizon', { id: 'r1' });
    expect(hist().current.decisions).toEqual({ r1: 'extend' });
    expect(_state.getReviewStepId()).toBe('r2');
  });

  test('row 7: wrong_type without an own 3m or 12m; not_in_view and not_found like the other vision tools', async () => {
    await inView();
    await sandbox.saveValueIDB('vision', RECORD());
    await expect(codeOf(call('extend_horizon', { id: 'r2' }))).resolves.toBe('wrong_type');  // legacy year
    await expect(codeOf(call('extend_horizon', { id: 'r3' }))).resolves.toBe('wrong_type');  // none
    node('r3').horizon = 'someday';
    await expect(codeOf(call('extend_horizon', { id: 'r3' }))).resolves.toBe('wrong_type');
    node('r3').horizon = '12m';                                                               // own, but r3x inherits it
    await expect(codeOf(call('extend_horizon', { id: 'r3x' }))).resolves.toBe('wrong_type');
    await expect(codeOf(call('extend_horizon', { id: 'r4' }))).resolves.toBe('wrong_type');  // achieved
    await expect(codeOf(call('extend_horizon', { id: 'nope' }))).resolves.toBe('not_found');
    expect(visionUndo()).toBe(0);
    await call('open_week', { week: WK });
    await expect(codeOf(call('extend_horizon', { id: 'r1' }))).resolves.toBe('not_in_view');
    const weekTask = addActivity('Gym');
    await expect(codeOf(call('extend_horizon', { id: weekTask }))).resolves.toBe('wrong_type');
  });

  describe('row 8: zenit://vision/snapshot/{id}', () => {
    async function takeOne() {
      await call('start_vision_review', {});
      for (const id of ['r1', 'r2', 'r3', 'r3x']) keepIntention(id);
      return hist().snapshots;
    }

    test('projects the snapshot like the vision, with its own colors, at, kind and counts; served is null; due is as of the snapshot', async () => {
      BRANCH_COLORS.nvb1 = { main: '#112233' };
      const [first, review] = await takeOne();
      BRANCH_COLORS.nvb1 = { main: '#ffffff' };
      const snap = await call('read_vision_snapshot', { id: review.id });
      expect(snap).toMatchObject({ id: review.id, at: review.at, kind: 'review', counts: { kept: 4 } });
      expect(snap.branches[0].color).toBe('#112233');
      const live = await call('read_vision', {});
      expect(live.branches[0].color).toBe('#ffffff');
      const r1 = snap.branches[0].intentions.find(i => i.id === 'r1');
      expect(r1).toMatchObject({ horizon: '3m', due: true, served: null });
      const a = (await call('read_vision_snapshot', { id: first.id })).branches[0].intentions.find(i => i.id === 'r1');
      expect(a.served).toBeNull();
      for (const i of snap.branches[0].intentions) expect(i.served).toBeNull();
      expect(Object.keys(snap).sort()).toEqual(['at', 'branches', 'counts', 'id', 'kind']);
    });

    test('due is computed against the snapshot\'s moment, not today', async () => {
      const [first] = await takeOne();
      // A copy of the snapshot stamped a year ago: the goal set 100 days before today was not due then.
      const h = structuredClone(hist());
      h.snapshots[0] = { ...first, at: iso(Date.now() - 365 * DAY) };
      sandbox.putVisionHistory(h);
      const snap = await call('read_vision_snapshot', { id: first.id });
      expect(snap.branches[0].intentions.find(i => i.id === 'r1').due).toBe(false);
    });

    test('an unknown id is not_found, a missing or non-string id is bad_args; it works from a week view and opens nothing', async () => {
      const [first] = await takeOne();
      await call('open_week', { week: WK });
      await expect(codeOf(call('read_vision_snapshot', { id: 'nope' }))).resolves.toBe('not_found');
      await expect(codeOf(call('read_vision_snapshot', {}))).resolves.toBe('bad_args');
      await expect(codeOf(call('read_vision_snapshot', { id: 5 }))).resolves.toBe('bad_args');
      await expect(codeOf(call('read_vision_snapshot', { id: first.id, x: 1 }))).resolves.toBe('bad_args');
      const snap = await call('read_vision_snapshot', { id: first.id });
      expect(snap.kind).toBe('before-first-review');
      expect(_state.getMapKind()).toBe('week');
    });
  });

  describe('resource change notifications', () => {
    test('a history save or merge tells the server once; a no-op save stays silent', async () => {
      const ws = await pairedSocket();
      const events = () => ws.sent.filter(f => f.event === 'week-saved' && f.wk === 'vision-history').length;
      await loadVisionHistory();
      await call('start_vision_review', {});
      await settleIO();
      const afterStart = events();
      expect(afterStart).toBeGreaterThanOrEqual(1);
      await saveVisionHistory(structuredClone(hist()));            // same content: silent
      await settleIO();
      expect(events()).toBe(afterStart);
      keepIntention('r1');
      await settleIO();
      expect(events()).toBe(afterStart + 1);
    });
  });

  test('rows 3 to 8 are described for the agent: tools, resources, instructions', () => {
    const m = bridgeManifest();
    const byName = Object.fromEntries(m.tools.map(t => [t.name, t]));
    for (const name of ['start_vision_review', 'confirm_intention', 'extend_horizon']) {
      expect(byName[name], name).toBeTruthy();
      expect(byName[name].annotations.readOnlyHint, name).toBe(false);
    }
    expect(byName.confirm_intention.inputSchema.required).toEqual(['id']);
    expect(byName.extend_horizon.inputSchema.required).toEqual(['id']);
    const res = Object.fromEntries(m.resources.map(r => [r.name, r]));
    expect(res['vision-review']).toMatchObject({ uri: 'zenit://vision/review', tool: 'read_vision_review' });
    expect(res['vision-snapshot']).toMatchObject({ uriTemplate: 'zenit://vision/snapshot/{id}', tool: 'read_vision_snapshot', args: { id: 'week' } });
    expect(m.instructions).toContain('zenit://vision/review');
    expect(m.instructions).toContain('never decide for them');
    expect(m.minServer).toBe('1.2.0');
  });
});
