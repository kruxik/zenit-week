import { describe, it, expect, beforeEach } from 'vitest';
import {
  _state,
  validateAndRepair,
  validateAndRepairVision,
  mergeWeekData,
  weekContentHash,
  effectiveVisionLink,
  resolveVisionLink,
  visionLookup,
  refreshVisionLookup,
  _setVisionLookup,
  saveVision,
  mergeRemoteVision,
  signOutAndClear,
  devResetApp,
  importAllData,
  onPeerVisionSaved,
} from './setup.js';

// The vision link: one optional `vision` field on a week activity. These tests
// pin the validator (shape only, never existence), the two pure readers, the
// merge, the vision lookup, and - first - that a week without the field is
// byte-identical to what the validator produced before the field existed.

const act = (id, parent, extra = {}) => ({
  id, type: 'activity', branch: 'work', parent, label: 'T ' + id, children: [], _ts: 100, ...extra,
});
const wire = (nodes) => {
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const n of nodes) if (n.parent && byId.has(n.parent)) byId.get(n.parent).children.push(n.id);
  return nodes;
};
const WORK = () => ({ id: 'work', type: 'branch', branch: 'work', label: 'Work', children: [], side: 'right', _ts: 0 });
const weekOf = (nodes) => ({ nodes: wire([WORK(), ...nodes]), tombstones: [], crdtVersion: 1 });
const mapOf = (nodes) => new Map(nodes.map(n => [n.id, n]));

// A realistic week with no `vision` anywhere: branches, a done parent with a
// sub-task and a comment, a task with day leaves, a task with tick leaves, a
// legacy counter, a dropped and unplanned node, a moved node.
function plainWeek() {
  const n = (id, parent, label, extra = {}) => ({
    id, type: 'activity', branch: 'work', label, parent, children: [], _ts: 100, ...extra,
  });
  return {
    nodes: [
      { id: 'work', type: 'branch', branch: 'work', label: 'Work', children: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'], side: 'right', _ts: 0 },
      { id: 'family', type: 'branch', branch: 'family', label: 'Family', children: ['f1'], side: 'right', _ts: 0 },
      { id: 'me', type: 'branch', branch: 'me', label: 'Me', children: ['m1'], side: 'left', _ts: 0 },
      n('a1', 'work', 'Write report', { priority: 'high', done: true, doneAt: '2026-11-17T10:00:00.000Z', comments: '- [ ] outline\n**bold**', children: ['a1s'] }),
      n('a1s', 'a1', 'Draft intro'),
      n('a2', 'work', 'Run', { children: ['a2d1', 'a2d2'], reusable: true }),
      n('a2d1', 'a2', 'Mo', { dayChild: true, dayIndex: 0 }),
      n('a2d2', 'a2', 'We', { dayChild: true, dayIndex: 2 }),
      n('a3', 'work', 'Pushups 3x', { children: ['a3t1', 'a3t2', 'a3t3'] }),
      n('a3t1', 'a3', '1', { tickChild: true, tickIndex: 1 }),
      n('a3t2', 'a3', '2', { tickChild: true, tickIndex: 2, dayIndex: 3, done: true }),
      n('a3t3', 'a3', '3', { tickChild: true, tickIndex: 3 }),
      n('a4', 'work', 'Old counter', { children: ['a4c'] }),
      { id: 'a4c', type: 'counter', branch: 'work', label: '', parent: 'a4', children: [], val: 2, max: 5, ticks: ['2026-11-16T08:00:00.000Z'], _ts: 100 },
      n('a5', 'work', 'Stand-up (Mo-We)', { inbox: true }),
      n('a6', 'work', 'Plan', { children: ['a6u'] }),
      n('a6u', 'a6', 'Review notes', { unplanned: true, unplannedAt: '2026-11-19T09:00:00.000Z' }),
      { id: 'f1', type: 'activity', branch: 'family', label: 'Call mom', parent: 'family', children: [], dropped: true, droppedAt: '2026-11-18T09:00:00.000Z', unplanned: true, unplannedAt: '2026-11-18T09:00:00.000Z', _ts: 120 },
      { id: 'm1', type: 'activity', branch: 'me', label: 'Read', parent: 'me', children: [], offX: 10, offY: -5, side: 'left', _posTs: 130, _ts: 110 },
    ],
    tombstones: ['gone1'],
    crdtVersion: 3,
    savedAt: 1700000000000,
  };
}

// Captured from the validator at HEAD (git show HEAD:zenit-week.html run through a
// throwaway copy of the harness), before the vision link existed.
const PINNED_JSON = "{\"nodes\":[{\"id\":\"work\",\"type\":\"branch\",\"branch\":\"work\",\"label\":\"Work\",\"children\":[\"a1\",\"a2\",\"a3\",\"a4\",\"a5\",\"a6\"],\"side\":\"right\",\"_ts\":0},{\"id\":\"family\",\"type\":\"branch\",\"branch\":\"family\",\"label\":\"Family\",\"children\":[\"f1\"],\"side\":\"right\",\"_ts\":0},{\"id\":\"me\",\"type\":\"branch\",\"branch\":\"me\",\"label\":\"Me\",\"children\":[\"m1\"],\"side\":\"left\",\"_ts\":0},{\"id\":\"a1\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Write report\",\"parent\":\"work\",\"children\":[\"a1s\"],\"_ts\":100,\"priority\":\"high\",\"done\":true,\"doneAt\":\"2026-11-17T10:00:00.000Z\",\"comments\":\"- [ ] outline\\n**bold**\"},{\"id\":\"a1s\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Draft intro\",\"parent\":\"a1\",\"children\":[],\"_ts\":100},{\"id\":\"a2\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Run\",\"parent\":\"work\",\"children\":[\"a2d1\",\"a2d2\"],\"_ts\":100,\"reusable\":true},{\"id\":\"a2d1\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Mo\",\"parent\":\"a2\",\"children\":[],\"_ts\":100,\"dayChild\":true,\"dayIndex\":0},{\"id\":\"a2d2\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"We\",\"parent\":\"a2\",\"children\":[],\"_ts\":100,\"dayChild\":true,\"dayIndex\":2},{\"id\":\"a3\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Pushups 3x\",\"parent\":\"work\",\"children\":[\"a3t1\",\"a3t2\",\"a3t3\"],\"_ts\":100},{\"id\":\"a3t1\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"1\",\"parent\":\"a3\",\"children\":[],\"_ts\":100,\"tickChild\":true,\"tickIndex\":1},{\"id\":\"a3t2\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"2\",\"parent\":\"a3\",\"children\":[],\"_ts\":100,\"tickChild\":true,\"tickIndex\":2,\"dayIndex\":3,\"done\":true},{\"id\":\"a3t3\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"3\",\"parent\":\"a3\",\"children\":[],\"_ts\":100,\"tickChild\":true,\"tickIndex\":3},{\"id\":\"a4\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Old counter\",\"parent\":\"work\",\"children\":[\"a4c\"],\"_ts\":100},{\"id\":\"a4c\",\"type\":\"counter\",\"branch\":\"work\",\"label\":\"\",\"parent\":\"a4\",\"children\":[],\"val\":2,\"max\":5,\"ticks\":[\"2026-11-16T08:00:00.000Z\"],\"_ts\":100},{\"id\":\"a5\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Stand-up (Mo-We)\",\"parent\":\"work\",\"children\":[],\"_ts\":100,\"inbox\":true},{\"id\":\"a6\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Plan\",\"parent\":\"work\",\"children\":[\"a6u\"],\"_ts\":100},{\"id\":\"a6u\",\"type\":\"activity\",\"branch\":\"work\",\"label\":\"Review notes\",\"parent\":\"a6\",\"children\":[],\"_ts\":100,\"unplanned\":true,\"unplannedAt\":\"2026-11-19T09:00:00.000Z\"},{\"id\":\"f1\",\"type\":\"activity\",\"branch\":\"family\",\"label\":\"Call mom\",\"parent\":\"family\",\"children\":[],\"dropped\":true,\"droppedAt\":\"2026-11-18T09:00:00.000Z\",\"unplanned\":true,\"unplannedAt\":\"2026-11-18T09:00:00.000Z\",\"_ts\":120},{\"id\":\"m1\",\"type\":\"activity\",\"branch\":\"me\",\"label\":\"Read\",\"parent\":\"me\",\"children\":[],\"offX\":10,\"offY\":-5,\"side\":\"left\",\"_posTs\":130,\"_ts\":110}],\"tombstones\":[\"gone1\"],\"crdtVersion\":3,\"savedAt\":1700000000000}";
const PINNED_HASH = '2744037392';

describe('a week with no vision field is byte-identical to before', () => {
  it('serializes exactly as the untouched validator did', () => {
    const out = validateAndRepair(structuredClone(plainWeek()));
    expect(JSON.stringify(out)).toBe(PINNED_JSON);
  });

  it('keeps the week content hash', () => {
    const out = validateAndRepair(structuredClone(plainWeek()));
    expect(String(weekContentHash(out))).toBe(PINNED_HASH);
  });

  it('the same week with one link differs by that one field only', () => {
    const w = plainWeek();
    w.nodes.find(n => n.id === 'a1s').vision = 'vi1';
    const out = validateAndRepair(structuredClone(w));
    const expected = JSON.parse(PINNED_JSON);
    expected.nodes.find(n => n.id === 'a1s').vision = 'vi1';
    expect(JSON.stringify(out)).toBe(JSON.stringify(expected));
  });
});

describe('validateAndRepair: rule L2', () => {
  const run = (nodes) => validateAndRepair(weekOf(nodes)).nodes;
  const get = (nodes, id) => nodes.find(n => n.id === id);

  it('keeps a valid node id and the string none on an activity', () => {
    const out = run([act('a', 'work', { vision: 'vi1' }), act('b', 'work', { vision: 'none' })]);
    expect(get(out, 'a').vision).toBe('vi1');
    expect(get(out, 'b').vision).toBe('none');
  });

  it('deletes anything else', () => {
    const bad = ['', 'a b', 'x'.repeat(65), 5, true, null, {}, ['vi1']];
    const out = run(bad.map((v, i) => act('t' + i, 'work', { vision: v })));
    for (let i = 0; i < bad.length; i++) expect(get(out, 't' + i)).not.toHaveProperty('vision');
  });

  it('deletes the field on a branch, a day leaf, a tick leaf and a counter', () => {
    const w = weekOf([
      act('p', 'work', { vision: 'vi1' }),
      act('d', 'p', { dayChild: true, dayIndex: 1, vision: 'vi1' }),
      act('k', 'p', { tickChild: true, tickIndex: 1, vision: 'vi1' }),
      { id: 'c', type: 'counter', branch: 'work', label: '', parent: 'p', children: [], val: 0, max: 2, _ts: 1, vision: 'vi1' },
    ]);
    w.nodes[0].vision = 'vi1';
    const out = validateAndRepair(w).nodes;
    expect(get(out, 'p').vision).toBe('vi1');
    for (const id of ['work', 'd', 'k', 'c']) expect(get(out, id)).not.toHaveProperty('vision');
  });

  it('never asks whether the target exists', () => {
    const out = run([act('a', 'work', { vision: 'nobody-has-this-id' })]);
    expect(get(out, 'a').vision).toBe('nobody-has-this-id');
  });

  it('a vision node arriving with the field loses it (L3)', () => {
    const vb = { id: 'vb1', type: 'branch', branch: 'vb1', label: 'Area', children: ['i1'], side: 'right', _ts: 1 };
    const i1 = act('i1', 'vb1', { branch: 'vb1', vision: 'vi1' });
    const out = validateAndRepairVision({ nodes: [vb, i1], tombstones: [], crdtVersion: 1 });
    expect(out.nodes.find(n => n.id === 'i1')).not.toHaveProperty('vision');
  });
});

describe('effectiveVisionLink', () => {
  it('is the own value, else the nearest ancestor value, through three levels', () => {
    const nodes = wire([
      act('a', 'work', { vision: 'vi1' }), act('b', 'a'), act('c', 'b'), act('d', 'c'),
    ]);
    const byId = mapOf([WORK(), ...nodes]);
    expect(effectiveVisionLink(byId.get('a'), byId)).toBe('vi1');
    expect(effectiveVisionLink(byId.get('d'), byId)).toBe('vi1');
  });

  it('own value beats an ancestor value', () => {
    const nodes = wire([act('a', 'work', { vision: 'vi1' }), act('b', 'a', { vision: 'vi2' }), act('c', 'b')]);
    const byId = mapOf([WORK(), ...nodes]);
    expect(effectiveVisionLink(byId.get('c'), byId)).toBe('vi2');
  });

  it('none stops inheritance', () => {
    const nodes = wire([act('a', 'work', { vision: 'vi1' }), act('b', 'a', { vision: 'none' }), act('c', 'b')]);
    const byId = mapOf([WORK(), ...nodes]);
    expect(effectiveVisionLink(byId.get('c'), byId)).toBe('none');
  });

  it('is null when the walk reaches the branch, and for a branch itself', () => {
    const nodes = wire([act('a', 'work'), act('b', 'a')]);
    const byId = mapOf([WORK(), ...nodes]);
    expect(effectiveVisionLink(byId.get('b'), byId)).toBeNull();
    expect(effectiveVisionLink(byId.get('work'), byId)).toBeNull();
  });

  it('survives a parent cycle', () => {
    const a = act('a', 'b'); const b = act('b', 'a');
    const byId = mapOf([a, b]);
    expect(effectiveVisionLink(a, byId)).toBeNull();
  });
});

describe('resolveVisionLink', () => {
  const vIntent = { id: 'vi1', type: 'activity', label: 'Be fit', children: [], _ts: 1 };
  const vBranch = { id: 'vb1', type: 'branch', label: 'Health', children: ['vi1'], _ts: 1 };
  const visionById = mapOf([vBranch, vIntent]);
  const week = (v) => mapOf([WORK(), ...wire([act('a', 'work', v === undefined ? {} : { vision: v }), act('b', 'a')])]);

  it('returns the intention, also for a sub-task that inherits', () => {
    const byId = week('vi1');
    expect(resolveVisionLink(byId.get('a'), byId, visionById)).toBe(vIntent);
    expect(resolveVisionLink(byId.get('b'), byId, visionById)).toBe(vIntent);
  });

  it('is null for no link, none and a missing lookup', () => {
    expect(resolveVisionLink(week().get('a'), week(), visionById)).toBeNull();
    expect(resolveVisionLink(week('none').get('b'), week('none'), visionById)).toBeNull();
    expect(resolveVisionLink(week('vi1').get('a'), week('vi1'), null)).toBeNull();
  });

  it('a dangling target resolves to unlinked and is not stripped', () => {
    const w = weekOf([act('a', 'work', { vision: 'gone' })]);
    const out = validateAndRepair(structuredClone(w));
    const byId = mapOf(out.nodes);
    expect(byId.get('a').vision).toBe('gone');
    expect(resolveVisionLink(byId.get('a'), byId, visionById)).toBeNull();
  });

  it('a vision branch is not a target', () => {
    const byId = week('vb1');
    expect(resolveVisionLink(byId.get('a'), byId, visionById)).toBeNull();
  });

  it('a let-go or achieved intention still resolves', () => {
    const letGo = { ...vIntent, dropped: true };
    const achieved = { ...vIntent, achieved: true };
    const byId = week('vi1');
    expect(resolveVisionLink(byId.get('a'), byId, mapOf([letGo]))).toBe(letGo);
    expect(resolveVisionLink(byId.get('a'), byId, mapOf([achieved]))).toBe(achieved);
  });
});

describe('mergeWeekData carries vision on _ts', () => {
  const side = (vision, ts) => weekOf([act('a', 'work', { _ts: ts, ...(vision === undefined ? {} : { vision }) })]);
  const merged = (l, r) => mergeWeekData(structuredClone(l), structuredClone(r), '2026-47').nodes.find(n => n.id === 'a');

  it('the newer side wins, both ways', () => {
    expect(merged(side('vi1', 200), side('vi2', 100)).vision).toBe('vi1');
    expect(merged(side('vi1', 100), side('vi2', 200)).vision).toBe('vi2');
  });

  it('a newer unlink removes it, a newer link adds it', () => {
    expect(merged(side(undefined, 200), side('vi1', 100))).not.toHaveProperty('vision');
    expect(merged(side('vi1', 100), side(undefined, 200))).not.toHaveProperty('vision');
    expect(merged(side('vi1', 200), side(undefined, 100)).vision).toBe('vi1');
    expect(merged(side(undefined, 100), side('vi1', 200)).vision).toBe('vi1');
  });
});

describe('the vision lookup', () => {
  const vrec = (extra = []) => ({
    nodes: [
      { id: 'vb1', type: 'branch', branch: 'vb1', label: 'Area', children: ['i1'], side: 'right', _ts: 1 },
      { id: 'i1', type: 'activity', branch: 'vb1', parent: 'vb1', label: 'Intention', children: [], _ts: 1 },
      ...extra,
    ],
    tombstones: [], crdtVersion: 1, savedAt: 1000,
  });

  beforeEach(() => {
    _state.clearIDBStore();
    _state.setMapKind('week');
    _setVisionLookup(null);
  });

  it('is null while never loaded', () => {
    expect(visionLookup()).toBeNull();
  });

  it('refresh loads the stored vision into a Map by id', async () => {
    await _state.saveValueIDB('vision', vrec());
    const m = await refreshVisionLookup();
    expect(Object.prototype.toString.call(m)).toBe('[object Map]');
    expect([...m.keys()].sort()).toEqual(['i1', 'vb1']);
    expect(visionLookup()).toBe(m);
  });

  it('saveVision keeps it fresh', async () => {
    await saveVision(vrec());
    expect(visionLookup().has('i1')).toBe(true);
  });

  it('a peer tab save refreshes it while a week is in view', async () => {
    await _state.saveValueIDB('vision', vrec());
    await onPeerVisionSaved({ wk: 'vision', sig: 'x' });
    expect(visionLookup().has('i1')).toBe(true);
  });

  it('a Drive merge refreshes it while a week is in view', async () => {
    const remote = vrec([{ id: 'i2', type: 'activity', branch: 'vb1', parent: 'vb1', label: 'More', children: [], _ts: 5 }]);
    remote.nodes[0].children.push('i2');
    await mergeRemoteVision(remote);
    expect(visionLookup().has('i2')).toBe(true);
  });

  it('reads the live record while the Vision is in view', () => {
    const live = validateAndRepairVision(vrec());
    _state.set(live);
    _state.setMapKind('vision');
    try {
      expect(visionLookup().get('i1').label).toBe('Intention');
      live.nodes.find(n => n.id === 'i1').label = 'Edited';
      expect(visionLookup().get('i1').label).toBe('Edited');
    } finally {
      _state.setMapKind('week');
    }
  });

  it('a clear empties it', async () => {
    await saveVision(vrec());
    _setVisionLookup(null);
    expect(visionLookup()).toBeNull();
  });

  it('a slower read never overwrites a newer save', async () => {
    // The read is held open by hand, so the order is explicit: refresh starts,
    // a newer save lands, then the old read resolves with the old record.
    const sb = _state.sandbox;
    const real = sb.loadValueIDB;
    let release;
    sb.loadValueIDB = () => new Promise(res => { release = () => res(vrec()); });
    let slow;
    try {
      slow = refreshVisionLookup();
      await saveVision(vrec([{ id: 'i3', type: 'activity', branch: 'vb1', parent: 'vb1', label: 'New', children: [], _ts: 9 }]));
      release();
      await slow;
    } finally {
      sb.loadValueIDB = real;
    }
    expect(visionLookup().has('i3')).toBe(true);
  });
});

describe('effectiveVisionLink for managed leaves', () => {
  it('a legacy counter, a day leaf and a tick leaf take the anchor link through their parent', () => {
    const nodes = wire([
      act('a', 'work', { vision: 'vi1' }),
      act('d', 'a', { dayChild: true, dayIndex: 1 }),
      act('k', 'a', { tickChild: true, tickIndex: 1 }),
      { id: 'c', type: 'counter', branch: 'work', label: '', parent: 'a', children: [], val: 0, max: 2, _ts: 1 },
    ]);
    const byId = mapOf([WORK(), ...nodes]);
    for (const id of ['d', 'k', 'c']) expect(effectiveVisionLink(byId.get(id), byId)).toBe('vi1');
  });

  it('a counter ignores a stray own value and a leaf under none stays none', () => {
    const nodes = wire([
      act('a', 'work', { vision: 'none' }),
      { id: 'c', type: 'counter', branch: 'work', label: '', parent: 'a', children: [], val: 0, max: 2, _ts: 1, vision: 'vi1' },
    ]);
    const byId = mapOf([WORK(), ...nodes]);
    expect(effectiveVisionLink(byId.get('c'), byId)).toBe('none');
  });
});

describe('the lookup survives failures and tracks the lifecycle', () => {
  const vrec = () => ({
    nodes: [
      { id: 'vb1', type: 'branch', branch: 'vb1', label: 'Area', children: ['i1'], side: 'right', _ts: 1 },
      { id: 'i1', type: 'activity', branch: 'vb1', parent: 'vb1', label: 'Intention', children: [], _ts: 1 },
    ],
    tombstones: [], crdtVersion: 1, savedAt: 1000,
  });

  beforeEach(() => {
    _state.clearIDBStore();
    _state.setMapKind('week');
    _setVisionLookup(null);
  });

  it('a failing read leaves the previous lookup in place', async () => {
    await _state.saveValueIDB('vision', vrec());
    const before = await refreshVisionLookup();
    expect(before.has('i1')).toBe(true);
    const real = _state.sandbox.loadValueIDB;
    _state.sandbox.loadValueIDB = async () => { throw new Error('boom'); };
    try {
      await refreshVisionLookup();
    } finally {
      _state.sandbox.loadValueIDB = real;
    }
    expect(visionLookup().has('i1')).toBe(true);
  });

  it('a merged record whose write threw is not cached', async () => {
    let res;
    const real = _state.sandbox.saveValueIDB;
    _state.sandbox.saveValueIDB = async () => { throw new Error('boom'); };
    try {
      res = await mergeRemoteVision(vrec());
    } finally {
      _state.sandbox.saveValueIDB = real;
    }
    expect(res.outcome).toBe('merged');
    expect(visionLookup()).toBeNull();
  });

  it('signOutAndClear clears it', async () => {
    await saveVision(vrec());
    expect(visionLookup()).not.toBeNull();
    const loc = _state.sandbox.location;
    const savedReload = loc.reload;
    loc.reload = () => {};
    try {
      await signOutAndClear();
    } finally {
      loc.reload = savedReload;
    }
    expect(visionLookup()).toBeNull();
  });

  it('devResetApp clears it', async () => {
    await saveVision(vrec());
    expect(visionLookup()).not.toBeNull();
    const loc = _state.sandbox.location;
    const saved = { hostname: loc.hostname, protocol: loc.protocol, reload: loc.reload };
    Object.assign(loc, { hostname: 'localhost', protocol: 'http:', reload() {} });
    try {
      await devResetApp();
    } finally {
      Object.assign(loc, saved);
    }
    expect(visionLookup()).toBeNull();
  });
});

describe('importAllData refreshes the lookup', () => {
  it('reads the imported vision, not the one it replaced', async () => {
    _state.clearIDBStore();
    _state.setMapKind('week');
    const rec = (id) => ({
      nodes: [
        { id: 'vb1', type: 'branch', branch: 'vb1', label: 'Area', children: [id], side: 'right', _ts: 1 },
        { id: id, type: 'activity', branch: 'vb1', parent: 'vb1', label: 'Intention', children: [], _ts: 1 },
      ],
      tombstones: [], crdtVersion: 1, savedAt: 1000,
    });
    await saveVision(rec('old1'));
    expect(visionLookup().has('old1')).toBe(true);

    const payload = JSON.stringify({ version: 1, data: { 'zenit-week-vision': JSON.stringify(rec('new1')) } });
    const sb = _state.sandbox;
    const realReader = sb.FileReader;
    let pending = null;
    sb.FileReader = class {
      readAsText() { pending = Promise.resolve(this.onload({ target: { result: payload } })); }
    };
    try {
      await importAllData({});
      await pending;
    } finally {
      sb.FileReader = realReader;
    }
    expect(visionLookup().has('new1')).toBe(true);
    expect(visionLookup().has('old1')).toBe(false);
  });
});
