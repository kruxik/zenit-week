import { describe, test, expect, beforeEach } from 'vitest';
import {
  shouldRefitForExtentChange, applyRemoteMerge, fnv1a32, _state,
  fitMindmapView, refitForResize, viewMovedSinceFit,
} from './setup.js';

// A sync may move the viewport only when the map changed size enough that the
// user would otherwise be looking at the wrong part of it. The threshold is
// symmetric, so a first sync filling an empty week and a week losing most of
// its content behave the same.
describe('refit threshold', () => {
  const box = (w, h) => ({ w, h });

  test('leaves the viewport alone for an ordinary edit', () => {
    expect(shouldRefitForExtentChange(box(1000, 800), box(1050, 820))).toBe(false);
  });

  test('refits when the map grows by more than a fifth', () => {
    expect(shouldRefitForExtentChange(box(1000, 800), box(1300, 800))).toBe(true);
  });

  test('refits when the map shrinks by more than a fifth', () => {
    expect(shouldRefitForExtentChange(box(1300, 800), box(1000, 800))).toBe(true);
  });

  test('measures each axis on its own', () => {
    // Width barely moved; height nearly doubled. The longer axis decides.
    expect(shouldRefitForExtentChange(box(1000, 400), box(1010, 900))).toBe(true);
  });

  test('sits exactly on the ratio without refitting', () => {
    expect(shouldRefitForExtentChange(box(1000, 800), box(1200, 800))).toBe(false);
    expect(shouldRefitForExtentChange(box(1000, 800), box(1201, 800))).toBe(true);
  });

  test('a map appearing where there was none always refits', () => {
    expect(shouldRefitForExtentChange(null, box(900, 700))).toBe(true);
  });

  test('nothing to measure means nothing to do', () => {
    expect(shouldRefitForExtentChange(box(900, 700), null)).toBe(false);
    expect(shouldRefitForExtentChange(null, null)).toBe(false);
  });

  test('honours a caller-supplied ratio', () => {
    expect(shouldRefitForExtentChange(box(1000, 800), box(1100, 800), 1.05)).toBe(true);
    expect(shouldRefitForExtentChange(box(1000, 800), box(1100, 800), 1.5)).toBe(false);
  });
});

// The comparison is the merge's own before and after. It used to be "the extent
// at the last fit" against "now", so whatever the user had done to the map since
// that fit - tasks added, a view level, a day filter - was charged to the next
// change to arrive, and a one-field edit from another tab reset their zoom.
describe('refit judges the merge alone', () => {
  const WK = '2026-01';
  const branch = (id, children = []) =>
    ({ id, type: 'branch', branch: id, label: id, children, _ts: 1 });
  const task = (id, extra = {}) =>
    ({ id, type: 'activity', branch: 'work', parent: 'work', label: 'Task ' + id, children: [], _ts: 1, ...extra });
  const week = (tasks) => ({
    nodes: [branch('work', tasks.map(t => t.id)), ...tasks],
    tombstones: [], crdtVersion: 1, savedAt: 1000,
  });
  const ids = n => Array.from({ length: n }, (_, i) => 't' + i);

  async function applyMerge(data) {
    const json = JSON.stringify(data);
    await applyRemoteMerge(WK, data, json, fnv1a32(json), false, data);
  }

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.clearIDBStore();
    _state.reset();
    _state.resetSyncState();
    _state.setWeekKey(WK);
    _state.setCurrentView('mindmap');
  });

  test('a small change arriving keeps the zoom the user chose', async () => {
    // No fit has ever run on this map: the old rule read that as "grew from
    // nothing" and refitted on the first change to arrive.
    _state.set(week(ids(12).map(id => task(id))));
    _state.setViewport({ panX: 40, panY: 50, zoom: 1.7 });
    const incoming = week(ids(12).map(id => task(id)));
    incoming.nodes[1] = task('t0', { done: true, doneAt: '2026-01-01T10:00:00.000Z', _ts: 2 });
    await applyMerge(incoming);
    expect(_state.get().nodes.find(n => n.id === 't0').done).toBe(true);
    expect(_state.getZoom()).toBe(1.7);
  });

  test('a merge that resizes the map refits a view the user has not moved', async () => {
    _state.set(week([task('t0')]));
    fitMindmapView();
    const fitted = _state.getZoom();
    await applyMerge(week(ids(30).map(id => task(id, { _ts: 2 }))));
    expect(_state.getZoom()).not.toBe(fitted);
    expect(viewMovedSinceFit()).toBe(false);
  });

  test('hands off: the same merge leaves a view the user moved alone', async () => {
    _state.set(week([task('t0')]));
    fitMindmapView();
    _state.setViewport({ panX: 40, panY: 50, zoom: 1.7 });
    await applyMerge(week(ids(30).map(id => task(id, { _ts: 2 }))));
    expect(_state.get().nodes.length).toBeGreaterThan(30);
    expect(_state.getZoom()).toBe(1.7);
  });

  test('a map filling up from nothing refits whatever the view', async () => {
    _state.set({ nodes: [], tombstones: [], crdtVersion: 1, savedAt: 1000 });
    _state.setViewport({ panX: 40, panY: 50, zoom: 1.7 });
    await applyMerge(week(ids(30).map(id => task(id, { _ts: 2 }))));
    expect(_state.getZoom()).not.toBe(1.7);
  });
});

// The same rule for a window resize: it re-frames the app's own fit and leaves a
// view the user moved where it is, until they ask for a fit again.
describe('resize refit keeps hands off a moved view', () => {
  beforeEach(() => {
    _state.reset();
    _state.setCurrentView('mindmap');
    _state.set({ nodes: [
      { id: 'work', type: 'branch', branch: 'work', label: 'work', children: ['a', 'b'], _ts: 1 },
      { id: 'a', type: 'activity', branch: 'work', parent: 'work', label: 'A', children: [], _ts: 1 },
      { id: 'b', type: 'activity', branch: 'work', parent: 'work', label: 'B', children: [], _ts: 1 },
    ] });
  });

  test('an untouched fit is re-framed', () => {
    fitMindmapView();
    expect(viewMovedSinceFit()).toBe(false);
    refitForResize();
    expect(viewMovedSinceFit()).toBe(false);
  });

  test('a zoomed view survives the resize, and F takes it back', () => {
    fitMindmapView();
    _state.setViewport({ panX: 40, panY: 50, zoom: 1.7 });
    expect(viewMovedSinceFit()).toBe(true);
    refitForResize();
    expect(_state.getZoom()).toBe(1.7);
    fitMindmapView();
    expect(_state.getZoom()).not.toBe(1.7);
    expect(viewMovedSinceFit()).toBe(false);
  });
});
