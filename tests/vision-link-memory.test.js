import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state,
  _setVisionLookup,
  rememberedVisionLink,
  buildNameMemory,
  refreshNameMemoryWeek,
  createTask,
  insertChildTask,
  applyLabelEdit,
  findNode,
  effectiveVisionLink,
  takeSnapshot,
  undo,
  saveWeekIDB,
  saveWeek,
  applyRemoteMerge,
  onPeerWeekSaved,
  refreshNameMemoryWeekFromIDB,
  deleteWeekIDB,
  listWeekKeysIDB,
} from './setup.js';

// Name memory (spec 3.1): a new task with no link takes the link of the most
// recent same-named anchor. These pin M1 to M5 and the places it must stay out.

const branch = (id, children = []) => ({ id, type: 'branch', branch: id, label: id, children, side: 'left', _ts: 0 });
const act = (id, parent, extra = {}) => ({
  id, parent, branch: 'work', type: 'activity', label: id, children: [], done: false, _ts: 1, ...extra,
});
const vnode = (id, type = 'activity') => ({ id, type, branch: 'vb', label: id, children: [], _ts: 1 });
const setVision = (...ids) => _setVisionLookup({ nodes: [vnode('vb', 'branch'), ...ids.map(i => vnode(i))] });
const seedWeek = (wk, nodes) => saveWeekIDB(wk, { nodes: [branch('work', nodes.filter(n => n.parent === 'work').map(n => n.id)), ...nodes], tombstones: [] });
const nodeMapOf = () => new Map(_state.get().nodes.map(n => [n.id, n]));
const created = (parentId, label) => createTask(parentId, label);

beforeEach(() => {
  _state.clearLocalStorage();
  _state.clearIDBStore();
  _state.reset();
  _state.resetNameMemory();
  _state.setMapKind('week');
  _state.setWeekKey('2026-20');
  _state.setTodayWeekKey('2026-20');
  _state.set({ nodes: [branch('work')], tombstones: [] });
  setVision('v1', 'v2');
});

describe('M1: the most recent anchor wins', () => {
  it('a later week beats an earlier one, whatever the order they were read in', async () => {
    await seedWeek('2026-17', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    await seedWeek('2026-19', [act('b', 'work', { label: 'Run', vision: 'v2' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBe('v2');
  });

  it('inside one week the higher _ts wins', async () => {
    await seedWeek('2026-19', [
      act('a', 'work', { label: 'Run', vision: 'v1', _ts: 5 }),
      act('b', 'work', { label: 'Run', vision: 'v2', _ts: 9 }),
    ]);
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBe('v2');
  });

  it('folds case, spaces and day tags on both sides', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run (Mo)', vision: 'v1' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('  RUN ')).toBe('v1');
    expect(rememberedVisionLink('Run (Fr)')).toBe('v1');
    expect(rememberedVisionLink('Walk')).toBeNull();
  });

  it('a task with no own link is not an anchor; weeks older than 8 are not read', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Plain' })]);
    await seedWeek('2026-10', [act('b', 'work', { label: 'Old', vision: 'v1' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Plain')).toBeNull();
    expect(rememberedVisionLink('Old')).toBeNull();
  });

  it('the week in memory counts, including a task linked a moment ago', async () => {
    _state.set({ nodes: [branch('work'), act('a', 'work', { label: 'Run', vision: 'v1' })], tombstones: [] });
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBe('v1');
  });

  it('a save refreshes only that week', async () => {
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBeNull();
    refreshNameMemoryWeek('2026-20', { nodes: [act('a', 'work', { label: 'Run', vision: 'v2' })] });
    expect(rememberedVisionLink('Run')).toBe('v2');
  });
});

describe('none and dangling ids', () => {
  it('"none" is remembered and returned as it is', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Admin', vision: 'none' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Admin')).toBe('none');
    const node = created('work', 'Admin');
    expect(node.vision).toBe('none');
  });

  it('M5: a remembered id that no longer resolves is not applied', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'gone' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBeNull();
    expect(created('work', 'Run').vision).toBeUndefined();
  });

  it('a let-go or achieved intention is not offered again; the task stays unlinked', async () => {
    _setVisionLookup({ nodes: [vnode('vb', 'branch'),
      { ...vnode('v1'), dropped: true }, { ...vnode('v2'), achieved: true }, vnode('v3')] });
    await seedWeek('2026-19', [
      act('a', 'work', { label: 'Run', vision: 'v1' }),
      act('b', 'work', { label: 'Read', vision: 'v2' }),
      act('c', 'work', { label: 'Write', vision: 'v3' }),
    ]);
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBeNull();
    expect(rememberedVisionLink('Read')).toBeNull();
    expect(rememberedVisionLink('Write')).toBe('v3');
    expect(created('work', 'Run').vision).toBeUndefined();
    expect(created('work', 'Read').vision).toBeUndefined();
  });

  it('a vision branch is not a target, and an unloaded vision gives nothing', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'vb' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBeNull();
    _setVisionLookup(null);
    expect(rememberedVisionLink('Run')).toBeNull();
  });
});

describe('M3: only on creation, only when nothing else gives a link', () => {
  beforeEach(async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    await buildNameMemory();
  });

  it('a new task of the remembered name is linked, with no toast', () => {
    _state.clearToast();
    const node = created('work', 'Run');
    expect(node.vision).toBe('v1');
    expect(_state.getToastText()).toBe('');
  });

  it('the link follows the label after magic: "Run (Mo)" meets "Run"', () => {
    expect(created('work', 'Run (Mo)').vision).toBe('v1');
  });

  it('a second task of a name linked a moment ago is linked too', () => {
    _state.set({ nodes: [branch('work'), act('x', 'work', { label: 'Read', vision: 'v2' })], tombstones: [] });
    refreshNameMemoryWeek('2026-20', _state.get());
    expect(created('work', 'Read').vision).toBe('v2');
  });

  it('a rename never applies it', () => {
    _state.set({ nodes: [branch('work'), act('t', 'work', { label: 'Other' })], tombstones: [] });
    applyLabelEdit('t', 'Run');
    expect(findNode('t').vision).toBeUndefined();
  });

  it('a parent that gives an id wins, and a parent that gives "none" stops it', () => {
    _state.set({ nodes: [
      branch('work', ['p1', 'p2']),
      act('p1', 'work', { vision: 'v2' }),
      act('p2', 'work', { vision: 'none' }),
    ], tombstones: [] });
    const a = created('p1', 'Run');
    const b = created('p2', 'Run');
    expect(a.vision).toBeUndefined();
    expect(b.vision).toBeUndefined();
    expect(effectiveVisionLink(a, nodeMapOf())).toBe('v2');
    expect(effectiveVisionLink(b, nodeMapOf())).toBe('none');
  });

  it('a branch and a tick leaf never take it', () => {
    const t = created('work', 'Run (3x)');
    expect(t.vision).toBe('v1');
    const leaves = t.children.map(findNode);
    expect(leaves.length).toBe(3);
    leaves.forEach(l => expect(l.vision).toBeUndefined());
    const b = branch('Run');
    _state.set({ nodes: [b], tombstones: [] });
    applyLabelEdit('Run', 'Run', { isNew: true });
    expect(findNode('Run').vision).toBeUndefined();
  });

  it('never on the Vision', () => {
    _state.setMapKind('vision');
    _state.set({ nodes: [vnode('vb', 'branch')], tombstones: [] });
    const vb = findNode('vb');
    vb.children = [];
    const node = insertChildTask(vb, { label: '' });
    applyLabelEdit(node.id, 'Run', { isNew: true });
    expect(findNode(node.id).vision).toBeUndefined();
  });

  it('writes in the creation\'s own undo step: one undo returns the exact pre-creation state', async () => {
    const before = JSON.stringify(_state.get().nodes.filter(n => n.type === 'activity'));
    takeSnapshot();
    const depth = _state.getUndoStack().length;
    const node = created('work', 'Run');
    expect(node.vision).toBe('v1');
    expect(_state.getUndoStack().length).toBe(depth);
    await undo();
    expect(findNode(node.id)).toBeFalsy();
    expect(JSON.stringify(_state.get().nodes.filter(n => n.type === 'activity'))).toBe(before);
  });
});

describe('an unready index', () => {
  it('gives nothing, and creating a task still works', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    expect(rememberedVisionLink('Run')).toBeNull();
    const node = created('work', 'Run');
    expect(node).toBeTruthy();
    expect(node.vision).toBeUndefined();
  });

  it('an empty folded label gives nothing', async () => {
    await buildNameMemory();
    expect(rememberedVisionLink('')).toBeNull();
    expect(rememberedVisionLink('   ')).toBeNull();
  });

  it('a week that fails to read is skipped', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    const real = _state.getLoadWeekIDB();
    _state.setLoadWeekIDB(wk => (wk === '2026-18' ? Promise.reject(new Error('boom')) : real(wk)));
    try {
      await buildNameMemory();
    } finally {
      _state.setLoadWeekIDB(real);
    }
    expect(rememberedVisionLink('Run')).toBe('v1');
  });
});

describe('the 8-week boundary', () => {
  it('today minus 8 is kept, today minus 9 is not', async () => {
    await seedWeek('2026-12', [act('a', 'work', { label: 'Edge', vision: 'v1' })]);
    await seedWeek('2026-11', [act('b', 'work', { label: 'TooOld', vision: 'v1' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Edge')).toBe('v1');
    expect(rememberedVisionLink('TooOld')).toBeNull();
  });
});

describe('the label form is the one findReuseTarget compares', () => {
  it('a label that is only a day group is no name', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: '(mo)', vision: 'v1' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('(mo)')).toBeNull();
  });
});

describe('the index is kept fresh by the real paths', () => {
  // saveWeek, loadWeek and the IDB primitives are stubbed by default; these
  // paths are the point of the block, so run them for real.
  beforeEach(async () => {
    _state.useRealIDB(true);
    for (const k of await listWeekKeysIDB()) await deleteWeekIDB(k);
    _state.clearLocalStorage();
    _state.setMapKind('week');
    _state.setWeekKey('2026-20');
    _state.setTodayWeekKey('2026-20');
    _state.set({ nodes: [branch('work')], tombstones: [] });
  });
  afterEach(async () => {
    for (const k of await listWeekKeysIDB()) await deleteWeekIDB(k);
    _state.useRealIDB(false);
  });
  const anchorWeek = (label, vision) => ({ nodes: [branch('work'), act('z', 'work', { label, vision })], tombstones: [] });

  it('saveWeek refreshes its week', async () => {
    await buildNameMemory();
    await saveWeek('2026-19', anchorWeek('Run', 'v2'));
    expect(rememberedVisionLink('Run')).toBe('v2');
  });

  it('saveWeek of an out-of-range week that is not in memory is pruned, not kept', async () => {
    await buildNameMemory();
    await saveWeek('2026-02', anchorWeek('Run', 'v2'));
    expect(rememberedVisionLink('Run')).toBeNull();
  });

  it('a Drive merge refreshes its week', async () => {
    await buildNameMemory();
    const data = anchorWeek('Run', 'v2');
    const json = JSON.stringify(data);
    await applyRemoteMerge('2026-19', data, json, 'h', false, data);
    expect(rememberedVisionLink('Run')).toBe('v2');
  });

  it('a peer tab save of a week not in view is re-read', async () => {
    await buildNameMemory();
    await saveWeekIDB('2026-18', anchorWeek('Run', 'v1'));
    await onPeerWeekSaved({ type: 'week-saved', wk: '2026-18', sig: 'peer' });
    await new Promise(r => setTimeout(r, 20));
    expect(rememberedVisionLink('Run')).toBe('v1');
  });

  it('refreshNameMemoryWeekFromIDB ignores a week outside the kept range', async () => {
    await buildNameMemory();
    await saveWeekIDB('2026-02', anchorWeek('Run', 'v1'));
    await refreshNameMemoryWeekFromIDB('2026-02');
    expect(rememberedVisionLink('Run')).toBeNull();
  });

  it('day leaves, tick leaves and editing placeholders are never anchors', async () => {
    await buildNameMemory();
    refreshNameMemoryWeek('2026-19', { nodes: [
      act('d', 'work', { label: 'Dd', vision: 'v1', dayChild: true }),
      act('t', 'work', { label: 'Tt', vision: 'v1', tickChild: true }),
      act('e', 'work', { label: 'Ee', vision: 'v1', _editing: true }),
    ] });
    expect(rememberedVisionLink('Dd')).toBeNull();
    expect(rememberedVisionLink('Tt')).toBeNull();
    expect(rememberedVisionLink('Ee')).toBeNull();
  });

  it('opening a week far from today indexes it before the first task is created there', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    await seedWeek('2026-23', [act('b', 'work', { label: 'Run', vision: 'v2' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBe('v1');
    await _state.loadAndRender('2026-23');
    expect(rememberedVisionLink('Run')).toBe('v2');
  });

  it('leaving a far week drops it from the index', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    await seedWeek('2026-23', [act('b', 'work', { label: 'Run', vision: 'v2' })]);
    await _state.loadAndRender('2026-23');
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBe('v2');
    await _state.loadAndRender('2026-20');
    expect(rememberedVisionLink('Run')).toBe('v1');
  });

  it('a reset (import) forgets everything, none answers included', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Admin', vision: 'none' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Admin')).toBe('none');
    _state.resetNameMemory();
    expect(rememberedVisionLink('Admin')).toBeNull();
    await saveWeekIDB('2026-19', anchorWeek('Run', 'v1'));
    await buildNameMemory();
    expect(rememberedVisionLink('Admin')).toBeNull();
    expect(rememberedVisionLink('Run')).toBe('v1');
  });
});

describe('review round 2', () => {
  it('a week not written yet is left unindexed, so its later save records it', async () => {
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBeNull();
    refreshNameMemoryWeek('2026-19', { nodes: [branch('work'), act('a', 'work', { label: 'Run', vision: 'v1' })] });
    expect(rememberedVisionLink('Run')).toBe('v1');
  });

  it('a build still reading when the index is reset does not fill the new one', async () => {
    await seedWeek('2026-19', [act('a', 'work', { label: 'Run', vision: 'v1' })]);
    const building = buildNameMemory();
    _state.resetNameMemory();
    await building;
    expect(rememberedVisionLink('Run')).toBeNull();
    await buildNameMemory();
    expect(rememberedVisionLink('Run')).toBe('v1');
  });

  it('a week that slid out of the window at a calendar rollover stops answering', async () => {
    await seedWeek('2026-12', [act('a', 'work', { label: 'Edge', vision: 'v1' })]);
    await buildNameMemory();
    expect(rememberedVisionLink('Edge')).toBe('v1');
    _state.setTodayWeekKey('2026-22');
    expect(rememberedVisionLink('Edge')).toBeNull();
  });

  it('a task created under a name remembered as an anchor in the week in view is stamped', async () => {
    await buildNameMemory();
    _state.set({ nodes: [branch('work'), act('x', 'work', { label: 'Read', vision: 'v2' })], tombstones: [] });
    refreshNameMemoryWeek('2026-20', _state.get());
    const node = created('work', 'Read');
    expect(node.vision).toBe('v2');
    expect(node._ts).toBeGreaterThan(1);
  });
});

describe('wiring that only a running page exercises', () => {
  const html0 = readFileSync(resolve(__dirname, '../zenit-week.html'), 'utf8');
  const bodyOf = (name) => {
    const at = html0.indexOf(name);
    return html0.slice(at, at + 3500);
  };
  it('the import background pass refreshes each week it writes', () => {
    expect(html0).toMatch(/await saveWeekIDB\(wk, parsedWk\);\s*\/\/[^\n]*\n\s*refreshNameMemoryWeek\(wk, parsedWk\)/);
  });
  it('a reset from another device drops the memory after the wipe and restarts it', () => {
    const body = bodyOf('async function _handleResetTokenMismatch');
    expect(body).toMatch(/deleteWeekIDB\(wk\)[\s\S]*resetNameMemory\(\)[\s\S]*initDriveSync\(\)[\s\S]*startNameMemoryWhenIdle\(\)/);
  });
  it('coming back from the Vision re-scans the week', () => {
    expect(bodyOf('function reopenWeekIntoView')).toMatch(/refreshNameMemoryWeek\(currentWeekKey, weekData\)/);
  });
  it('quick add ends in the one hook (applyLabelEdit with isNew)', () => {
    const body = bodyOf('async function submitQuickAdd');
    expect(body).toMatch(/applyLabelEdit\([^\n]*isNew: true/);
  });
  it('the hook stamps the node', () => {
    expect(bodyOf('function applyRememberedVisionLink')).toMatch(/node\.vision = remembered;\s*touchNode\(nodeId\)/);
  });

  const html = readFileSync(resolve(__dirname, '../zenit-week.html'), 'utf8');
  it('boots the build, resets and restarts it on import, refreshes on undo of the next week', () => {
    expect(html).toMatch(/startNameMemoryWhenIdle\(\);\s*\n/);
    expect((html.match(/startNameMemoryWhenIdle\(\)/g) || []).length).toBeGreaterThanOrEqual(3);
    expect(html).toMatch(/resetNameMemory\(\);\s*\n\s*updateSvgFilters/);
    expect(html).toMatch(/refreshNameMemoryWeek\(snapshot\.nextWeekKey, liveNext\)/);
    expect(html).toMatch(/refreshNameMemoryWeek\(weekKey, parsedOnDemand\)/);
  });
});
