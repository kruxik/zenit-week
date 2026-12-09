import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state,
  _setVisionLookup,
  computeVisionServing,
  visionServing,
  refreshVisionServing,
  clearVisionServing,
  scanWeekVisionLinks,
  servingLineText,
  servingLineFor,
  settleVisionServing,
  visionStarvingIcon,
  weekKeyForDate,
  isStatsLeaf,
  computeWeekStats,
  saveWeekIDB,
  refreshNameMemoryWeek,
} from './setup.js';

// The vision serving (spec 4.1 and 4.2): per intention, the done leaves that
// resolve to it in the window of 4 weeks, the rollup over its subtree, the last
// week it was served in the lookback of 12, and the starving mark. Every number
// below is counted by hand from the fixture. `now` is injected, and the state's
// own week is parked elsewhere, so a window anchored on the wrong week fails.

const NOW = new Date(2026, 10, 25, 12, 0, 0); // a Wednesday
const weekAgo = n => weekKeyForDate(new Date(NOW.getTime() - n * 7 * 86400000));
const W = Array.from({ length: 14 }, (_, i) => weekAgo(i));

const act = (id, parent, extra = {}) => ({
  id, type: 'activity', branch: 'work', parent, label: id, children: [], done: false, _ts: 1, ...extra,
});
const wire = nodes => {
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const n of nodes) if (n.parent && byId.has(n.parent)) byId.get(n.parent).children.push(n.id);
  return nodes;
};
const WORK = () => ({ id: 'work', type: 'branch', branch: 'work', label: 'Work', children: [], side: 'left', _ts: 0 });
const week = nodes => ({ nodes: wire([WORK(), ...nodes]), tombstones: [] });

const vnode = (id, extra = {}) => ({ id, type: 'activity', branch: 'vb', parent: 'vb', label: id, children: [], _ts: 1, ...extra });
// The vision: a branch and a small tree. A (critical) holds A1; H holds H1 (both
// critical); J (normal) holds J1 (critical); B, G critical; C high; D let go and
// E achieved, both critical; I normal.
function visionRecord() {
  const nodes = [
    { id: 'vb', type: 'branch', branch: 'vb', label: 'Life', children: [], side: 'left', _ts: 0 },
    vnode('A', { priority: 'critical' }),
    vnode('A1', { parent: 'A', priority: 'critical' }),
    vnode('B', { priority: 'critical' }),
    vnode('C', { priority: 'high' }),
    vnode('D', { priority: 'critical', dropped: true }),
    vnode('E', { priority: 'critical', achieved: true }),
    vnode('G', { priority: 'critical' }),
    vnode('H', { priority: 'critical' }),
    vnode('H1', { parent: 'H', priority: 'critical' }),
    vnode('I'),
    vnode('J'),
    vnode('J1', { parent: 'J', priority: 'critical' }),
  ];
  wire(nodes);
  return { nodes, tombstones: [], crdtVersion: 1 };
}

// w0 (this week): t1 -> A done; p1 -> A1 with two done sub-tasks (p1 itself
// rolls up, a parent is not a leaf); tick parent tk -> C with two of three ticks
// done; day parent dy -> C with one of two day leaves done; an unlinked, a
// 'none' and a dangling done task that count for nobody.
// w1: t2 -> A done. w2 holds no record at all. w3: t3 -> C done.
// w4 (outside the window, inside the lookback): t4 -> B done.
// w12 (outside the lookback): t5 -> G done.
const WEEKS = {
  0: [
    act('t1', 'work', { vision: 'A', done: true }),
    act('p1', 'work', { vision: 'A1', done: true }),
    act('p1a', 'p1', { done: true }),
    act('p1b', 'p1', { done: true }),
    act('tk', 'work', { vision: 'C' }),
    act('tk1', 'tk', { tickChild: true, tickIndex: 1, done: true }),
    act('tk2', 'tk', { tickChild: true, tickIndex: 2, done: true }),
    act('tk3', 'tk', { tickChild: true, tickIndex: 3 }),
    act('dy', 'work', { vision: 'C' }),
    act('d1', 'dy', { dayChild: true, dayIndex: 1, done: true }),
    act('d2', 'dy', { dayChild: true, dayIndex: 2 }),
    act('u', 'work', { done: true }),
    act('n', 'work', { vision: 'none', done: true }),
    act('x', 'work', { vision: 'gone-id', done: true }),
  ],
  1: [act('t2', 'work', { vision: 'A', done: true })],
  3: [act('t3', 'work', { vision: 'C', done: true })],
  4: [act('t4', 'work', { vision: 'B', done: true })],
  12: [act('t5', 'work', { vision: 'G', done: true })],
};

async function seed(weeks = WEEKS) {
  for (const [i, nodes] of Object.entries(weeks)) await saveWeekIDB(W[i], week(nodes));
}

let vision;
beforeEach(() => {
  _state.clearLocalStorage();
  _state.clearIDBStore();
  _state.reset();
  _state.setMapKind('week');
  // Parked far from the window: the serving must not look at it.
  _state.setWeekKey('2026-05');
  _state.set({ nodes: [WORK()], tombstones: [] });
  vision = visionRecord();
  _setVisionLookup(vision);
  clearVisionServing();
});
afterEach(() => { clearVisionServing(); vi.useRealTimers(); });

describe('the shared leaf test', () => {
  it('computeWeekStats and the serving count the same leaves', () => {
    const nodes = wire([WORK(), ...WEEKS[0].map(n => ({ ...n, children: [] }))]);
    _state.set({ nodes, tombstones: [] });
    const byId = new Map(nodes.map(n => [n.id, n]));
    const viaHelper = nodes.filter(n => isStatsLeaf(n, byId)).map(n => n.id).sort();
    expect(computeWeekStats().leaves.map(n => n.id).sort()).toEqual(viaHelper);
    expect(viaHelper).not.toContain('p1');
    expect(viaHelper).not.toContain('work');
    expect(viaHelper).toContain('tk1');
    expect(viaHelper).toContain('d1');
  });

  it('scanWeekVisionLinks yields done leaves with their resolved intention', () => {
    const nodes = wire([WORK(), ...WEEKS[0].map(n => ({ ...n, children: [] }))]);
    const byId = new Map(nodes.map(n => [n.id, n]));
    const { done, targets } = scanWeekVisionLinks(nodes, byId, new Map(vision.nodes.map(n => [n.id, n])));
    expect(done.map(d => `${d.node.id}>${d.target.id}`).sort())
      .toEqual(['d1>C', 'p1a>A1', 'p1b>A1', 't1>A', 'tk1>C', 'tk2>C']);
    expect([...targets].sort()).toEqual(['A', 'A1', 'C']);
  });
});

describe('no activity in the vision, no week read', () => {
  let realLoad;
  beforeEach(() => { realLoad = _state.loadWeekIDB; });
  afterEach(() => { _state.setLoadWeekIDB(realLoad); });
  const countReads = () => {
    const reads = [];
    _state.setLoadWeekIDB(wk => { reads.push(wk); return Promise.resolve(null); });
    return reads;
  };

  it('a vision with branches only reads no week and answers as the full pass would: no link, no entry marks', async () => {
    await seed();
    vision.nodes = vision.nodes.filter(n => n.type !== 'activity');
    _setVisionLookup(vision);
    const reads = countReads();
    const r = await computeVisionServing(NOW);
    expect(reads).toEqual([]);
    expect(r.anyLink).toBe(false);
    expect(r.anchorWeek).toBe(W[0]);
    expect([...r.byId.values()].some(e => e.done4w || e.rollup4w || e.lastServedWeek || e.starving || e.direct)).toBe(false);
  });

  it('a vision with an intention reads the weeks even when none is linked (a link may have arrived)', async () => {
    const reads = countReads();
    const r = await computeVisionServing(NOW);
    expect(reads.length).toBeGreaterThan(0);
    expect(r.anyLink).toBe(false);
  });

  it('an intention arriving later (merge, import, bridge) is computed for real', async () => {
    await seed();
    const full = vision.nodes;
    vision.nodes = full.filter(n => n.type !== 'activity');
    _setVisionLookup(vision);
    expect((await computeVisionServing(NOW)).anyLink).toBe(false);
    vision.nodes = full;
    _setVisionLookup(vision);
    expect((await computeVisionServing(NOW)).anyLink).toBe(true);
  });
});

describe('numbers over the four-week fixture', () => {
  it('done4w, rollup4w and lastServedWeek, with a missing week counting as empty', async () => {
    await seed();
    const { byId, anyLink, anchorWeek } = await computeVisionServing(NOW);
    expect(anchorWeek).toBe(W[0]);
    expect(anyLink).toBe(true);
    const row = id => { const e = byId.get(id); return [e.done4w, e.rollup4w, e.lastServedWeek]; };
    expect(row('A')).toEqual([2, 4, W[0]]);
    expect(row('A1')).toEqual([2, 2, W[0]]);
    expect(row('C')).toEqual([4, 4, W[0]]);
    // B's only done leaf is 4 weeks back: outside the window, inside the lookback.
    expect(row('B')).toEqual([0, 0, W[4]]);
    // G's is 12 weeks back: outside both.
    expect(row('G')).toEqual([0, 0, null]);
    expect(row('I')).toEqual([0, 0, null]);
  });

  it('the window is anchored on the injected day, not on the week in view', async () => {
    await seed();
    const later = new Date(NOW.getTime() + 2 * 7 * 86400000);
    const { byId, anchorWeek } = await computeVisionServing(later);
    expect(anchorWeek).toBe(weekKeyForDate(later));
    // From two weeks later the old w0 is two weeks back and w4 is six: still in.
    expect(byId.get('A').done4w).toBe(2);
    expect(byId.get('B').lastServedWeek).toBe(W[4]);
    // w3 (now five back) left the window, C keeps w0's three.
    expect(byId.get('C').done4w).toBe(3);
    expect(byId.get('C').lastServedWeek).toBe(W[0]);
  });

  it('the week held in memory is read from memory, not from storage', async () => {
    await seed({ 1: WEEKS[1] });
    _state.setWeekKey(W[0]);
    _state.set(week([act('m1', 'work', { vision: 'A', done: true })]));
    const { byId } = await computeVisionServing(NOW);
    expect(byId.get('A').done4w).toBe(2);
    expect(byId.get('A').lastServedWeek).toBe(W[0]);
  });

  it('a week that fails to read logs and counts as empty', async () => {
    await seed();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const orig = _state.getLoadWeekIDB();
    _state.setLoadWeekIDB(async wk => { if (wk === W[1]) throw new Error('boom'); return orig(wk); });
    try {
      const { byId } = await computeVisionServing(NOW);
      expect(byId.get('A').done4w).toBe(1);
      expect(byId.get('C').done4w).toBe(4);
    } finally { _state.setLoadWeekIDB(orig); warn.mockRestore(); }
  });

  it('writes nothing to any record', async () => {
    await seed();
    const before = JSON.stringify(_state.getIDBStore());
    await computeVisionServing(NOW);
    expect(JSON.stringify(_state.getIDBStore())).toBe(before);
  });
});

describe('starving, rules 1 to 5', () => {
  const starving = async () => {
    const { byId } = await computeVisionServing(NOW);
    return [...byId.entries()].filter(([, e]) => e.starving).map(([id]) => id).sort();
  };

  it('marks the critical, open, unserved intentions, topmost only', async () => {
    await seed();
    // B (last served 4 weeks ago), G and H (never) and J1 (its parent is not
    // critical); H1 is covered by H, A and A1 are served.
    expect(await starving()).toEqual(['B', 'G', 'H', 'J1']);
  });

  it('rule 1: a priority below critical is never marked', async () => {
    await seed();
    const { byId } = await computeVisionServing(NOW);
    expect(byId.get('I').starving).toBe(false);
    vision.nodes.find(n => n.id === 'G').priority = 'high';
    expect((await computeVisionServing(NOW)).byId.get('G').starving).toBe(false);
  });

  it('rule 2: a let-go or achieved intention is never marked', async () => {
    await seed();
    const { byId } = await computeVisionServing(NOW);
    expect(byId.get('D').starving).toBe(false);
    expect(byId.get('E').starving).toBe(false);
  });

  it('rule 3: a rollup above zero clears it, a descendant counts', async () => {
    await seed();
    const { byId } = await computeVisionServing(NOW);
    expect(byId.get('A').starving).toBe(false);
    expect(byId.get('A').done4w).toBe(2);
    // H is served only through its step.
    await saveWeekIDB(W[2], week([act('h', 'work', { vision: 'H1', done: true })]));
    const after = (await computeVisionServing(NOW)).byId;
    expect(after.get('H').done4w).toBe(0);
    expect(after.get('H').rollup4w).toBe(1);
    expect(after.get('H').starving).toBe(false);
  });

  it('rule 4: a silent subtree gives one mark, and a parent that is not silent lets its child show', async () => {
    await seed();
    const { byId } = await computeVisionServing(NOW);
    expect(byId.get('H').starving).toBe(true);
    expect(byId.get('H1').starving).toBe(false);
    expect(byId.get('J').starving).toBe(false);
    expect(byId.get('J1').starving).toBe(true);
  });

  it('rule 5: no resolving link anywhere in the lookback means no mark and no line', async () => {
    await seed({ 0: [act('u', 'work', { done: true }), act('n', 'work', { vision: 'none', done: true })] });
    const r = await computeVisionServing(NOW);
    expect(r.anyLink).toBe(false);
    expect([...r.byId.values()].some(e => e.starving || e.direct)).toBe(false);
    await refreshVisionServing(NOW);
    _state.setMapKind('vision');
    expect(visionStarvingIcon(vision.nodes.find(n => n.id === 'G'))).toBeNull();
    expect(servingLineText(vision.nodes.find(n => n.id === 'G'))).toBeNull();
  });

  it('rule 5: a link outside the lookback does not count, one inside it does', async () => {
    await seed({ 12: WEEKS[12] });
    expect((await computeVisionServing(NOW)).anyLink).toBe(false);
    await seed({ 11: WEEKS[12] });
    const r = await computeVisionServing(NOW);
    expect(r.anyLink).toBe(true);
    // Served 11 weeks back: nothing in the window, so it is starving, and the
    // line can say when it was last served.
    expect(r.byId.get('G').starving).toBe(true);
    expect(r.byId.get('G').lastServedWeek).toBe(W[11]);
  });

  it('a link to a missing intention does not count as a link', async () => {
    await seed({ 0: [act('x', 'work', { vision: 'gone-id', done: true })] });
    expect((await computeVisionServing(NOW)).anyLink).toBe(false);
  });
});

describe('the cache and what the Vision draws', () => {
  it('is null until computed, then holds the result', async () => {
    expect(visionServing()).toBeNull();
    await seed();
    await refreshVisionServing(NOW);
    expect(visionServing().byId.get('A').rollup4w).toBe(4);
  });

  it('clearing forgets it', async () => {
    await seed();
    await refreshVisionServing(NOW);
    clearVisionServing();
    expect(visionServing()).toBeNull();
  });

  it('a result that a clear overtook is dropped', async () => {
    await seed();
    const pending = refreshVisionServing(NOW);
    clearVisionServing();
    await pending;
    expect(visionServing()).toBeNull();
  });

  it('a save of a week inside the lookback recomputes it, one outside does not', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await seed();
    await refreshVisionServing(); // anchored on the real day, like the hooks
    const realToday = weekKeyForDate(new Date());
    const first = visionServing();
    refreshNameMemoryWeek('1999-01', week([]));
    await vi.advanceTimersByTimeAsync(1000);
    expect(visionServing()).toBe(first);
    refreshNameMemoryWeek(realToday, week([]));
    await vi.advanceTimersByTimeAsync(1000);
    expect(visionServing()).not.toBe(first);
  });

  it('the marks and the line are read by the drawing, never on let-go or achieved', async () => {
    await seed();
    _setVisionLookup(vision);
    await refreshVisionServing(NOW);
    _state.setMapKind('vision');
    const node = id => vision.nodes.find(n => n.id === id);
    expect(visionStarvingIcon(node('B'))).toBe('#icon-hourglass-empty');
    expect(visionStarvingIcon(node('A'))).toBeNull();
    expect(visionStarvingIcon(node('D'))).toBeNull();
    expect(visionStarvingIcon(node('E'))).toBeNull();
    node('D').dropped = true;
    expect(servingLineText(node('D'))).toBeNull();
    expect(servingLineText(node('E'))).toBeNull();
    // Not on a week map.
    _state.setMapKind('week');
    expect(visionStarvingIcon(node('B'))).toBeNull();
    expect(servingLineText(node('B'))).toBeNull();
  });
});

describe('the serving line (spec 5.2)', () => {
  let node;
  beforeEach(async () => {
    await seed({ ...WEEKS, 1: [...WEEKS[1], act('t6', 'work', { vision: 'I', done: true })], 3: [...WEEKS[3], act('t7', 'work', { vision: 'J', done: true })] });
    // J served only 3 weeks back, I only last week; K linked but never done.
    await saveWeekIDB(W[0], week([...WEEKS[0], act('k', 'work', { vision: 'I1' })]));
    vision.nodes.push(vnode('I1'));
    _setVisionLookup(vision);
    await refreshVisionServing(NOW);
    _state.setMapKind('vision');
    node = id => vision.nodes.find(n => n.id === id);
  });

  it('this week, last week and k weeks ago', () => {
    expect(servingLineText(node('A'))).toBe('2 done · this week');
    expect(servingLineText(node('I'))).toBe('1 done · last week');
    expect(servingLineText(node('J'))).toBe('1 done · 3 weeks ago');
  });

  it('last served k weeks ago when the window is empty but the lookback is not', () => {
    expect(servingLineText(node('B'))).toBe('last served 4 weeks ago');
  });

  it('nothing for 12+ weeks on a starving node with nothing in the lookback', () => {
    expect(servingLineText(node('G'))).toBe('nothing for 12+ weeks');
  });

  it('no line on a node that is neither a direct target nor starving', () => {
    expect(servingLineText(node('C'))).toBe('4 done · this week');
    expect(servingLineText(node('A1'))).toBe('2 done · this week');
    expect(servingLineText(node('H1'))).toBeNull();
    expect(servingLineText(node('vb'))).toBeNull();
  });

  it('a direct target with nothing done, not starving, has no line', () => {
    expect(servingLineText(node('I1'))).toBeNull();
  });

  it('an intention served only through its steps stays quiet', async () => {
    await saveWeekIDB(W[1], week([act('q', 'work', { vision: 'H1', done: true })]));
    _state.setMapKind('week');
    await refreshVisionServing(NOW);
    _state.setMapKind('vision');
    // H is silent on its own but its step received work: neither mark nor line.
    expect(servingLineText(node('H'))).toBeNull();
    expect(visionStarvingIcon(node('H'))).toBeNull();
  });
});

describe('review round 1', () => {
  const src = () => readFileSync(resolve(import.meta.dirname, '../zenit-week.html'), 'utf8');
  const node = id => vision.nodes.find(n => n.id === id);

  it('the surgical repaint leaves the starving mark and the trophy their own ink', () => {
    expect(src()).toMatch(/querySelectorAll\('use:not\(\.comment-badge-icon\):not\(\.starving-badge\):not\(\.achieved-badge\):not\(\.due-badge\)'\)/);
  });

  it('the width measure counts the mark and the line the drawing draws, through the same helpers', () => {
    const s = src();
    expect(s).toMatch(/visionAchieved\(node\), visionStarvingIcon\(node\), visionHorizonIcon\(node\), visionDueIcon\(node\), weekAnchorIcon\(node\)\]\.filter\(Boolean\)\.length/);
    expect(s).toMatch(/const servingLine = servingLineFor\(node\);\s+if \(servingLine\) label = `\$\{label\}\\n\$\{servingLine\}`;/);
    expect(s).toMatch(/const starvingIcon\s*=\s*!isCenter \? visionStarvingIcon\(node\) : null;/);
    expect(s).toMatch(/horizonIcon,\s+dueIcon,\s+starvingIcon,\s+anchorIcon,/);
  });

  it('the node is taller with a serving line than without (criterion 5: unchanged with no link)', async () => {
    _state.setMapKind('vision');
    _state.set(vision);
    const before = _state.sandbox._computeNodeSize('B').h;
    await seed();
    await refreshVisionServing(NOW);
    expect(_state.sandbox._computeNodeSize('B').h).toBeGreaterThan(before);
    // A user with no link anywhere: the size is what it was with no serving.
    clearVisionServing();
    _state.setWeekKey('2026-05');
    for (const i of Object.keys(WEEKS)) await saveWeekIDB(W[i], week([]));
    await refreshVisionServing(NOW);
    expect(_state.sandbox._computeNodeSize('B').h).toBe(before);
  });

  it('a vision save recomputes the serving, and an unchanged result does not redraw', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await seed();
    await refreshVisionServing();
    const first = visionServing();
    _setVisionLookup(vision);
    await vi.advanceTimersByTimeAsync(1000);
    expect(visionServing()).not.toBe(first);
    const s = src();
    expect(s).toMatch(/if \(changed && isVisionInView\(\) && !editState && !hasEditingNode\(\)\) repaintMapLater\(\);/);
  });

  it('no line while the node is being edited', async () => {
    await seed();
    await refreshVisionServing(NOW);
    _state.setMapKind('vision');
    expect(servingLineFor(node('A'))).toBe('2 done · this week');
    _state.setEditState({ nodeId: 'A' });
    expect(servingLineFor(node('A'))).toBeNull();
    _state.setEditState(null);
  });

  it('opening the Vision settles a missing or pending result first', async () => {
    await seed();
    expect(visionServing()).toBeNull();
    await settleVisionServing();
    expect(visionServing()).not.toBeNull();
    const a = visionServing();
    await settleVisionServing();
    expect(visionServing()).toBe(a); // fresh: left alone
  });

  it('the week rollover re-anchors the serving while the Vision is in view, and a save notes the week again after the write', () => {
    const s = src();
    expect(s).toMatch(/if \(isVisionInView\(\)\) ensureVisionServing\(\);/);
    expect(s).toMatch(/await saveWeekIDB\(wk, persisted\);\s+\/\/[^\n]*\n\s+\/\/[^\n]*\n\s+noteVisionServingWeek\(wk\);/);
  });
});

describe('review round 2', () => {
  it('an ancestor served only through a descendant outside the window keeps its last served week and its line', async () => {
    const P = vnode('P', { priority: 'critical' });
    const P1 = vnode('P1', { parent: 'P', priority: 'critical' });
    vision.nodes.push(P, P1);
    P.children.push('P1');
    _setVisionLookup(vision);
    // P is a direct target with nothing done; its step was served 6 weeks ago.
    await saveWeekIDB(W[0], week([act('lp', 'work', { vision: 'P' })]));
    await saveWeekIDB(W[6], week([act('sp', 'work', { vision: 'P1', done: true })]));
    await refreshVisionServing(NOW);
    const e = visionServing().byId.get('P');
    expect([e.done4w, e.rollup4w, e.lastServedWeek]).toEqual([0, 0, W[6]]);
    _state.setMapKind('vision');
    expect(servingLineText(P)).toBe('last served 6 weeks ago');
    expect(visionServing().byId.get('P1').lastServedWeek).toBe(W[6]);
  });

  it('a dropped leaf under a linked anchor feeds nothing', async () => {
    await saveWeekIDB(W[0], week([
      act('t1', 'work', { vision: 'A', done: true }),
      act('dr', 'work', { vision: 'A', dropped: true, droppedAt: '2026-11-25T10:00:00.000Z' }),
      act('dr2', 'work', { vision: 'B', dropped: true }),
    ]));
    const { byId } = await computeVisionServing(NOW);
    expect(byId.get('A').done4w).toBe(1);
    expect(byId.get('B').done4w).toBe(0);
    expect(byId.get('B').lastServedWeek).toBeNull();
    expect(byId.get('B').direct).toBe(true);
  });
});

describe('review round 3: let-go and achieved intentions that are link targets (spec 5.2, row 3)', () => {
  // D (let go) and E (achieved) are both critical and each is the DIRECT target
  // of a done leaf this week, so the numbers exist and only the guard hides them.
  const linked = async () => {
    await saveWeekIDB(W[0], week([
      act('td', 'work', { vision: 'D', done: true }),
      act('te', 'work', { vision: 'E', done: true }),
      act('ta', 'work', { vision: 'A', done: true }),
    ]));
    _setVisionLookup(vision);
    await refreshVisionServing(NOW);
    _state.setMapKind('vision');
  };
  const node = id => vision.nodes.find(n => n.id === id);

  it('the numbers are computed, the line and the mark are not drawn', async () => {
    await linked();
    for (const id of ['D', 'E']) {
      const e = visionServing().byId.get(id);
      expect(e.done4w).toBe(1);
      expect(e.direct).toBe(true);
      expect(servingLineText(node(id))).toBeNull();
      expect(visionStarvingIcon(node(id))).toBeNull();
    }
    // The same data on an open intention does draw a line.
    expect(servingLineText(node('A'))).toBe('1 done · this week');
  });

  it('a stale cached starving flag gives no mark once the node is let go or achieved', async () => {
    await linked();
    const cached = visionServing().byId;
    cached.get('B').starving = true;
    cached.get('G').starving = true;
    expect(visionStarvingIcon(node('B'))).toBe('#icon-hourglass-empty');
    node('B').dropped = true;
    node('G').achieved = true;
    expect(visionStarvingIcon(node('B'))).toBeNull();
    expect(visionStarvingIcon(node('G'))).toBeNull();
  });
});
