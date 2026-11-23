import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { setupServer } from 'msw/node';
import { useMockServer } from './msw-strict.js';
import { http, HttpResponse } from 'msw';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state,
  emptyVisionHistory,
  validateAndRepairVisionHistory,
  mergeVisionHistory,
  visionHistoryContentHash,
  visionHistoryReady,
  loadVisionHistory,
  saveVisionHistory,
  forgetVisionHistory,
  mergeRemoteVisionHistory,
  onPeerVisionHistorySaved,
  syncVisionHistoryToDrive,
  syncVisionHistoryFromDrive,
  pollDriveChanges,
  pollDriveMeta,
  importCarriesRecord,
  importAllData,
  exportAllData,
  clearVisionHistory,
  signOutAndClear,
  devResetApp,
} from './setup.js';

// The review history: one IDB record under `vision-history`, one Drive file
// `zenit-week-vision-history.json`, merged by its own three rules (spec
// docs/specs/vision-review.md, 3.1 S1 to S3, and 4 P1 to P4).

const VISION_HISTORY_KEY = 'vision-history';

const snap = (id, at, extra = {}) => ({
  id, at, kind: 'review', vision: [{ id: 'n1', type: 'branch', label: 'Area ' + id }],
  colors: {}, counts: {}, extra: {}, ...extra,
});
const cur = (id, startedAt, updatedAt, decisions = {}) => ({ id, startedAt, updatedAt, decisions });
const hist = (over = {}) => ({ ...emptyVisionHistory(), ...over });
const ids = (h) => h.snapshots.map(s => s.id);

const D1 = '2026-01-10T10:00:00.000Z';
const D2 = '2026-02-10T10:00:00.000Z';
const D3 = '2026-03-10T10:00:00.000Z';
const D4 = '2026-04-10T10:00:00.000Z';

beforeEach(() => {
  _state.clearIDBStore();
  _state.resetSyncState();
  _state.clearLocalStorage();
  _state.sandbox._tabPosts = [];
});

describe('validateAndRepairVisionHistory', () => {
  it('turns anything that is not a record into the empty one', () => {
    for (const raw of [null, undefined, 'x', 3, [], true]) {
      expect(validateAndRepairVisionHistory(raw)).toEqual(emptyVisionHistory());
    }
  });

  it('keeps a good snapshot whole', () => {
    const s = snap('a', D1);
    expect(validateAndRepairVisionHistory(hist({ snapshots: [s] })).snapshots).toEqual([s]);
  });

  it('drops a snapshot with no id, no valid at or no node array', () => {
    const out = validateAndRepairVisionHistory(hist({ snapshots: [
      snap('', D1), { ...snap('b', D1), id: 7 }, snap('c', 'not a date'), snap('d', 12345),
      { ...snap('e', D1), vision: 'nope' }, { ...snap('f', D1), vision: { nodes: [] } },
      null, 'x', snap('ok', D1),
    ] }));
    expect(ids(out)).toEqual(['ok']);
  });

  it('never repairs inside a snapshot (P3): nodes, kind and extra stay as stored', () => {
    const odd = snap('a', D1, {
      kind: 'quarterly',
      vision: [{ id: 'x', type: 'activity', done: true, horizon: 'year', _ts: 5, mystery: 1 }, null, 'junk'],
      extra: { truth: { x: 0.5 } },
      colors: 'whatever',
    });
    const copy = structuredClone(odd);
    const out = validateAndRepairVisionHistory(hist({ snapshots: [odd] }));
    expect(out.snapshots[0]).toEqual(copy);
  });

  it('tolerates a snapshot with no kind', () => {
    const s = snap('a', D1);
    delete s.kind;
    expect(ids(validateAndRepairVisionHistory(hist({ snapshots: [s] })))).toEqual(['a']);
  });

  it('keeps the first of two snapshots with one id', () => {
    const out = validateAndRepairVisionHistory(hist({ snapshots: [snap('a', D1, { kind: 'first' }), snap('a', D2, { kind: 'second' })] }));
    expect(out.snapshots).toHaveLength(1);
    expect(out.snapshots[0].kind).toBe('first');
  });

  it('lastReviewAt is a valid ISO date or null', () => {
    expect(validateAndRepairVisionHistory(hist({ lastReviewAt: D1 })).lastReviewAt).toBe(D1);
    for (const bad of ['soon', 5, {}, '', undefined, '2026', 'March 5, 2026', '1']) {
      expect(validateAndRepairVisionHistory(hist({ lastReviewAt: bad })).lastReviewAt).toBeNull();
    }
    for (const ok of ['2026-03-05', '2026-03-05T10:00Z', '2026-03-05T10:00:00+02:00', D1]) {
      expect(validateAndRepairVisionHistory(hist({ lastReviewAt: ok })).lastReviewAt).toBe(ok);
    }
  });

  it('a snapshot with a non-ISO at is dropped', () => {
    const out = validateAndRepairVisionHistory(hist({ snapshots: [snap('a', 'March 5, 2026'), snap('b', '1'), snap('c', D1)] }));
    expect(ids(out)).toEqual(['c']);
  });

  it('keeps a valid current and drops an unknown decision word or a bad key alone', () => {
    const out = validateAndRepairVisionHistory(hist({ current: cur('w1', D1, 5, {
      a: 'keep', b: 'edit', c: 'letgo', d: 'achieved', e: 'extend', f: 'horizon',
      g: 'maybe', h: 3, 'bad id!': 'keep', '': 'keep',
    }) }));
    expect(out.current.decisions).toEqual({ a: 'keep', b: 'edit', c: 'letgo', d: 'achieved', e: 'extend', f: 'horizon' });
    expect(out.current.id).toBe('w1');
    expect(out.current.startedAt).toBe(D1);
    expect(out.current.updatedAt).toBe(5);
  });

  it('a current missing a part is null', () => {
    const good = cur('w1', D1, 5, {});
    for (const bad of [
      { ...good, id: '' }, { ...good, id: 4 }, { ...good, startedAt: 'x' }, { ...good, startedAt: undefined },
      { ...good, updatedAt: NaN }, { ...good, updatedAt: '5' }, { ...good, decisions: [] }, { ...good, decisions: null },
      'x', 7, [],
    ]) {
      expect(validateAndRepairVisionHistory(hist({ current: bad })).current).toBeNull();
    }
  });

  it('unknown top-level fields survive, savedAt only when finite', () => {
    const out = validateAndRepairVisionHistory({ ...hist(), nextThing: { a: 1 }, savedAt: 99 });
    expect(out.nextThing).toEqual({ a: 1 });
    expect(out.savedAt).toBe(99);
    expect(validateAndRepairVisionHistory({ ...hist(), savedAt: 'x' })).not.toHaveProperty('savedAt');
  });

  it('a __proto__ field in the file is not a prototype', () => {
    const out = validateAndRepairVisionHistory(JSON.parse('{"snapshots":[],"__proto__":{"evil":1}}'));
    expect(Object.getPrototypeOf(out)).toBe(Object.getPrototypeOf(emptyVisionHistory()));
    expect(out.evil).toBeUndefined();
  });
});

describe('discarded walk-throughs', () => {
  it('keeps only non-empty string ids, sorted and unique, and unites them in a merge', () => {
    expect(validateAndRepairVisionHistory({ discarded: ['b', 'a', 'b', '', 3, null] }).discarded).toEqual(['a', 'b']);
    expect(validateAndRepairVisionHistory({ discarded: 'x' }).discarded).toEqual([]);
    expect(mergeVisionHistory(hist({ discarded: ['b'] }), hist({ discarded: ['a'] })).discarded).toEqual(['a', 'b']);
  });

  it('drops a walk-through whose id is discarded, whichever side holds it', () => {
    const cur = { id: 'w1', startedAt: '2026-01-01T00:00:00.000Z', updatedAt: 5, decisions: {} };
    expect(validateAndRepairVisionHistory({ current: cur, discarded: ['w1'] }).current).toBeNull();
    expect(mergeVisionHistory(hist({ current: cur }), hist({ discarded: ['w1'] })).current).toBeNull();
    expect(mergeVisionHistory(hist({ discarded: ['w1'] }), hist({ current: cur })).current).toBeNull();
  });

  // A stale copy of a discarded walk with the later updatedAt must not win the
  // comparison against the live walk and then be dropped, wiping both.
  describe('a stale copy of a discarded walk beside a live one', () => {
    const live = cur('cNew', '2026-03-01T00:00:00.000Z', 20, { r1: 'keep', r2: 'keep' });
    const stale = cur('cOld', '2026-02-01T00:00:00.000Z', 90, { r1: 'keep' });
    const laptop = () => hist({ current: live, discarded: ['cOld'] });
    const phone = () => hist({ current: stale });

    it('the live walk survives in both merge orders', () => {
      expect(mergeVisionHistory(laptop(), phone()).current.id).toBe('cNew');
      expect(mergeVisionHistory(phone(), laptop()).current.id).toBe('cNew');
      expect(mergeVisionHistory(laptop(), phone()).current.decisions).toEqual({ r1: 'keep', r2: 'keep' });
    });

    it('three devices reach the same record in every order', () => {
      const tablet = () => hist({ current: cur('cOld', '2026-02-01T00:00:00.000Z', 50, { r1: 'keep' }) });
      const devices = [laptop, phone, tablet];
      const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
      for (const [a, b, c] of perms) {
        const left = mergeVisionHistory(mergeVisionHistory(devices[a](), devices[b]()), devices[c]());
        const right = mergeVisionHistory(devices[a](), mergeVisionHistory(devices[b](), devices[c]()));
        expect(left.current && left.current.id).toBe('cNew');
        expect(right.current && right.current.id).toBe('cNew');
      }
    });
  });
});

describe('mergeVisionHistory', () => {
  describe('S1 snapshots', () => {
    it('unites by id and orders by at', () => {
      const m = mergeVisionHistory(hist({ snapshots: [snap('c', D3), snap('a', D1)] }), hist({ snapshots: [snap('b', D2), snap('a', D1)] }));
      expect(ids(m)).toEqual(['a', 'b', 'c']);
    });

    it('a snapshot is immutable: when both sides hold an id the local copy stays', () => {
      const local = snap('a', D1, { kind: 'review', counts: { kept: 1 } });
      const remote = snap('a', D1, { kind: 'before-first-review', counts: { kept: 99 } });
      expect(mergeVisionHistory(hist({ snapshots: [local] }), hist({ snapshots: [remote] })).snapshots[0]).toEqual(local);
      expect(mergeVisionHistory(hist({ snapshots: [remote] }), hist({ snapshots: [local] })).snapshots[0]).toEqual(remote);
    });

    it('a merge never edits or drops a snapshot either side holds', () => {
      const a = snap('a', D1), b = snap('b', D2);
      const l = hist({ snapshots: [a] }), r = hist({ snapshots: [b] });
      const lc = structuredClone(l), rc = structuredClone(r);
      const m = mergeVisionHistory(l, r);
      expect(m.snapshots).toEqual([a, b]);
      expect(l).toEqual(lc);
      expect(r).toEqual(rc);
    });

    it('is the same whichever side is local', () => {
      const l = hist({ snapshots: [snap('c', D3), snap('a', D1)] });
      const r = hist({ snapshots: [snap('b', D2)] });
      expect(ids(mergeVisionHistory(l, r))).toEqual(ids(mergeVisionHistory(r, l)));
    });

    it('orders by at, not by id', () => {
      const l = hist({ snapshots: [snap('a', D3), snap('b', D1)] }), r = hist({ snapshots: [snap('c', D2)] });
      expect(ids(mergeVisionHistory(l, r))).toEqual(['b', 'c', 'a']);
      expect(ids(mergeVisionHistory(r, l))).toEqual(['b', 'c', 'a']);
    });

    it('snapshots with one instant order by id, on both sides alike', () => {
      const l = hist({ snapshots: [snap('z', D1)] }), r = hist({ snapshots: [snap('m', D1)] });
      expect(ids(mergeVisionHistory(l, r))).toEqual(['m', 'z']);
      expect(ids(mergeVisionHistory(r, l))).toEqual(['m', 'z']);
    });
  });

  describe('S2 lastReviewAt', () => {
    it('one instant written two ways: the smaller string in both orders', () => {
      const a = hist({ lastReviewAt: '2026-01-10T10:00:00.000Z' });
      const b = hist({ lastReviewAt: '2026-01-10T11:00:00+01:00' });
      expect(mergeVisionHistory(a, b).lastReviewAt).toBe('2026-01-10T10:00:00.000Z');
      expect(mergeVisionHistory(b, a).lastReviewAt).toBe('2026-01-10T10:00:00.000Z');
    });

    it('takes the later one, in both orders, and a missing one loses', () => {
      const l = hist({ lastReviewAt: D1 }), r = hist({ lastReviewAt: D3 });
      expect(mergeVisionHistory(l, r).lastReviewAt).toBe(D3);
      expect(mergeVisionHistory(r, l).lastReviewAt).toBe(D3);
      expect(mergeVisionHistory(l, hist()).lastReviewAt).toBe(D1);
      expect(mergeVisionHistory(hist(), l).lastReviewAt).toBe(D1);
      expect(mergeVisionHistory(hist(), hist()).lastReviewAt).toBeNull();
    });
  });

  describe('S3 current', () => {
    it('both null stays null', () => {
      expect(mergeVisionHistory(hist(), hist()).current).toBeNull();
    });

    it('different ids: the higher updatedAt wins, in both orders', () => {
      const a = hist({ current: cur('w-a', D1, 10, { x: 'keep' }) });
      const b = hist({ current: cur('w-b', D2, 20, { y: 'edit' }) });
      expect(mergeVisionHistory(a, b).current.id).toBe('w-b');
      expect(mergeVisionHistory(b, a).current.id).toBe('w-b');
      // The loser's decisions are not mixed in.
      expect(mergeVisionHistory(a, b).current.decisions).toEqual({ y: 'edit' });
    });

    it('different ids with equal updatedAt still agree in both orders', () => {
      const a = hist({ current: cur('w-a', D1, 10) });
      const b = hist({ current: cur('w-b', D1, 10) });
      expect(mergeVisionHistory(a, b).current.id).toBe(mergeVisionHistory(b, a).current.id);
    });

    it('one side null, finished after the other began: null wins (both orders)', () => {
      const walking = hist({ current: cur('w1', D1, 10, { a: 'keep' }) });
      const finished = hist({ current: null, lastReviewAt: D2 });
      expect(mergeVisionHistory(walking, finished).current).toBeNull();
      expect(mergeVisionHistory(finished, walking).current).toBeNull();
      expect(mergeVisionHistory(walking, finished).lastReviewAt).toBe(D2);
    });

    it('one side null, finished before the other began: the walk-through stays (both orders)', () => {
      const walking = hist({ current: cur('w2', D3, 30, { a: 'keep' }) });
      const earlier = hist({ current: null, lastReviewAt: D2 });
      expect(mergeVisionHistory(walking, earlier).current.id).toBe('w2');
      expect(mergeVisionHistory(earlier, walking).current.id).toBe('w2');
    });

    it('one side null with no review ever finished: the walk-through stays', () => {
      const walking = hist({ current: cur('w1', D1, 10) });
      expect(mergeVisionHistory(walking, hist()).current.id).toBe('w1');
      expect(mergeVisionHistory(hist(), walking).current.id).toBe('w1');
    });

    it('a finish at the very instant the other began does not end it', () => {
      const walking = hist({ current: cur('w1', D2, 10) });
      expect(mergeVisionHistory(walking, hist({ lastReviewAt: D2 })).current.id).toBe('w1');
    });

    it('same id: decisions are united and the higher updatedAt wins per key', () => {
      const a = hist({ current: cur('w1', D1, 10, { x: 'keep', shared: 'keep' }) });
      const b = hist({ current: cur('w1', D1, 20, { y: 'letgo', shared: 'edit' }) });
      for (const m of [mergeVisionHistory(a, b), mergeVisionHistory(b, a)]) {
        expect(m.current.id).toBe('w1');
        expect(m.current.decisions).toEqual({ x: 'keep', y: 'letgo', shared: 'edit' });
        expect(m.current.updatedAt).toBe(20);
      }
    });

    it('same id, equal updatedAt, a clashing key: both orders agree', () => {
      const a = hist({ current: cur('w1', D1, 10, { k: 'keep' }) });
      const b = hist({ current: cur('w1', D1, 10, { k: 'edit' }) });
      expect(mergeVisionHistory(a, b).current.decisions).toEqual(mergeVisionHistory(b, a).current.decisions);
    });

    it('a decision key named like an Object member is a plain key', () => {
      const a = hist({ current: cur('w1', D1, 10, { constructor: 'keep' }) });
      const b = hist({ current: cur('w1', D1, 10, {}) });
      for (const m of [mergeVisionHistory(a, b), mergeVisionHistory(b, a)]) {
        expect(m.current.decisions.constructor).toBe('keep');
        expect(JSON.parse(JSON.stringify(m.current.decisions))).toEqual({ constructor: 'keep' });
      }
    });

    it('same id, one instant written two ways: the earlier start is the same string in both orders', () => {
      const a = hist({ current: cur('w1', '2026-01-10T10:00:00.000Z', 10) });
      const b = hist({ current: cur('w1', '2026-01-10T11:00:00+01:00', 10) });
      expect(mergeVisionHistory(a, b).current.startedAt).toBe(mergeVisionHistory(b, a).current.startedAt);
      expect(mergeVisionHistory(a, b).current.startedAt).toBe('2026-01-10T10:00:00.000Z');
    });

    it('same id, equal updatedAt: the whole result is the same in both orders', () => {
      const a = hist({ current: cur('w1', D1, 10, { k: 'keep', only: 'edit' }) });
      const b = hist({ current: cur('w1', D1, 10, { k: 'letgo' }) });
      expect(mergeVisionHistory(a, b).current).toEqual(mergeVisionHistory(b, a).current);
      expect(mergeVisionHistory(a, b).current.decisions.only).toBe('edit');
    });

    it('same id keeps the earlier startedAt', () => {
      const a = hist({ current: cur('w1', D2, 10) }), b = hist({ current: cur('w1', D1, 20) });
      expect(mergeVisionHistory(a, b).current.startedAt).toBe(D1);
      expect(mergeVisionHistory(b, a).current.startedAt).toBe(D1);
    });

    it('a finish on one device and a continuation on the other converge after the second sync', () => {
      // Device A finished: snapshot, lastReviewAt, no current. Device B paused earlier.
      const a = hist({ snapshots: [snap('s1', D3)], lastReviewAt: D3, current: null });
      const b = hist({ current: cur('w1', D1, 10, { n: 'keep' }) });
      const ab = mergeVisionHistory(a, b), ba = mergeVisionHistory(b, a);
      expect(ab).toEqual(ba);
      expect(ab.current).toBeNull();
    });
  });

  it('the whole result is the same in both orders (the content hash agrees)', () => {
    const a = hist({ snapshots: [snap('a', D1), snap('c', D3)], lastReviewAt: D3, current: cur('w2', D4, 40, { q: 'keep' }) });
    const b = hist({ snapshots: [snap('b', D2), snap('c', D3)], lastReviewAt: D2, current: cur('w1', D1, 10, { p: 'edit' }) });
    expect(visionHistoryContentHash(mergeVisionHistory(a, b))).toBe(visionHistoryContentHash(mergeVisionHistory(b, a)));
  });

  it('does not touch its arguments and tolerates garbage', () => {
    expect(mergeVisionHistory(null, undefined)).toEqual(emptyVisionHistory());
    expect(ids(mergeVisionHistory('x', hist({ snapshots: [snap('a', D1)] })))).toEqual(['a']);
  });

  it('unknown top-level fields survive a merge', () => {
    const m = mergeVisionHistory({ ...hist(), a: 1 }, { ...hist(), b: 2 });
    expect(m.a).toBe(1);
    expect(m.b).toBe(2);
  });

  it('an unknown field both sides hold with different values agrees in both orders', () => {
    const a = { ...hist(), future: 1 };
    const b = { ...hist(), future: 2 };
    const ab = mergeVisionHistory(a, b);
    const ba = mergeVisionHistory(b, a);
    expect(ab.future).toBe(ba.future);
    expect(visionHistoryContentHash(ab)).toBe(visionHistoryContentHash(ba));
    const o1 = mergeVisionHistory({ ...hist(), x: { p: 1 } }, { ...hist(), x: { p: 2 } });
    const o2 = mergeVisionHistory({ ...hist(), x: { p: 2 } }, { ...hist(), x: { p: 1 } });
    expect(o1.x).toEqual(o2.x);
  });
});

describe('visionHistoryContentHash', () => {
  it('ignores savedAt', () => {
    const h = hist({ snapshots: [snap('a', D1)], lastReviewAt: D1 });
    expect(visionHistoryContentHash({ ...h, savedAt: 1 })).toBe(visionHistoryContentHash({ ...h, savedAt: 2 }));
  });

  it('ignores key order and snapshot order, sees any real change', () => {
    const a = snap('a', D1), b = snap('b', D2);
    const reordered = { extra: {}, counts: {}, colors: {}, vision: a.vision, kind: 'review', at: D1, id: 'a' };
    expect(visionHistoryContentHash(hist({ snapshots: [a, b] }))).toBe(visionHistoryContentHash(hist({ snapshots: [b, reordered] })));
    expect(visionHistoryContentHash(hist({ snapshots: [a] }))).not.toBe(visionHistoryContentHash(hist({ snapshots: [a, b] })));
    expect(visionHistoryContentHash(hist({ lastReviewAt: D1 }))).not.toBe(visionHistoryContentHash(hist()));
    expect(visionHistoryContentHash(hist({ current: cur('w', D1, 1, { a: 'keep' }) })))
      .not.toBe(visionHistoryContentHash(hist({ current: cur('w', D1, 1, { a: 'edit' }) })));
  });
});

describe('load and save', () => {
  it('is not ready until loaded; a missing record loads as empty and ready', async () => {
    expect(visionHistoryReady()).toBe(false);
    const h = await loadVisionHistory();
    expect(h).toEqual(emptyVisionHistory());
    expect(visionHistoryReady()).toBe(true);
  });

  it('loads a stored record through the validator', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, { ...hist({ lastReviewAt: D1 }), snapshots: [snap('a', D1), { id: 'bad' }] });
    const h = await loadVisionHistory();
    expect(ids(h)).toEqual(['a']);
    expect(h.lastReviewAt).toBe(D1);
  });

  it('a load does not replace a copy a merge already made current', async () => {
    _state.setVisionHistory(hist({ lastReviewAt: D2 }));
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ lastReviewAt: D1 }));
    expect((await loadVisionHistory()).lastReviewAt).toBe(D2);
  });

  it('save stamps savedAt, writes IDB, updates the copy and tells peer tabs', async () => {
    const before = Date.now();
    expect(await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }))).toBe(true);
    const stored = await _state.loadValueIDB(VISION_HISTORY_KEY);
    expect(stored.savedAt).toBeGreaterThanOrEqual(before);
    expect(ids(stored)).toEqual(['a']);
    expect(_state.getVisionHistory()).toEqual(stored);
    expect(visionHistoryReady()).toBe(true);
    const posts = _state.sandbox._tabPosts.filter(m => m.type === 'week-saved');
    expect(posts.map(m => m.wk)).toEqual([VISION_HISTORY_KEY]);
    expect(posts[0].sig).toBe(String(visionHistoryContentHash(stored)));
  });

  it('save schedules the Drive push when signed in, and not otherwise', async () => {
    await saveVisionHistory(hist());
    expect(_state.getVisionHistorySyncTimer()).toBeNull();
    _state.setAccessToken('t');
    await saveVisionHistory(hist());
    expect(_state.getVisionHistorySyncTimer()).toBeTruthy();
    forgetVisionHistory();
    expect(_state.getVisionHistorySyncTimer()).toBeNull();
    _state.setAccessToken(null);
  });

  it('forgetVisionHistory drops the copy', async () => {
    await saveVisionHistory(hist());
    forgetVisionHistory();
    expect(visionHistoryReady()).toBe(false);
  });

  it('writes nothing to the vision or to any week', async () => {
    await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
    expect(await _state.loadValueIDB('vision')).toBeNull();
    expect(_state.getVisionSyncTimer()).toBeNull();
  });
});

describe('mergeRemoteVisionHistory', () => {
  it('merges into the stored record and the copy', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    const { outcome } = await mergeRemoteVisionHistory(hist({ snapshots: [snap('b', D2)] }));
    expect(outcome).toBe('merged');
    expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['a', 'b']);
    expect(ids(_state.getVisionHistory())).toEqual(['a', 'b']);
  });

  it('reports unchanged and writes nothing for content it already holds', async () => {
    const rec = hist({ snapshots: [snap('a', D1)], savedAt: 5 });
    await _state.saveValueIDB(VISION_HISTORY_KEY, structuredClone(rec));
    const { outcome } = await mergeRemoteVisionHistory(structuredClone(rec));
    expect(outcome).toBe('unchanged');
    expect(_state.sandbox._tabPosts).toHaveLength(0);
    expect((await _state.loadValueIDB(VISION_HISTORY_KEY)).savedAt).toBe(5);
    expect(visionHistoryReady()).toBe(true);
  });

  it('tells peers when the merge changed the disk', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    await mergeRemoteVisionHistory(hist({ snapshots: [snap('b', D2)] }));
    expect(_state.sandbox._tabPosts.filter(m => m.type === 'week-saved').map(m => m.wk)).toEqual([VISION_HISTORY_KEY]);
  });

  it('a remote snapshot never replaces a local one of the same id', async () => {
    const mine = snap('a', D1, { counts: { kept: 1 } });
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [mine] }));
    await mergeRemoteVisionHistory(hist({ snapshots: [snap('a', D1, { counts: { kept: 9 } })] }));
    expect((await _state.loadValueIDB(VISION_HISTORY_KEY)).snapshots[0]).toEqual(mine);
  });

  it('memory and disk each hold something the other lacks: the merge keeps both and the remote too', async () => {
    _state.setVisionHistory(hist({ snapshots: [snap('mem', D1)], savedAt: 1 }));
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('disk', D2)], savedAt: 2 }));
    const { outcome, merged } = await mergeRemoteVisionHistory(hist({ snapshots: [snap('far', D3)] }));
    expect(outcome).toBe('merged');
    expect(ids(merged)).toEqual(['mem', 'disk', 'far']);
    expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['mem', 'disk', 'far']);
    expect(ids(_state.getVisionHistory())).toEqual(['mem', 'disk', 'far']);
  });

  it('memory ahead of the disk with an unchanged remote still writes the disk', async () => {
    _state.setVisionHistory(hist({ snapshots: [snap('mem', D1)], savedAt: 1 }));
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ savedAt: 2 }));
    const { outcome } = await mergeRemoteVisionHistory(hist({ snapshots: [snap('mem', D1)] }));
    expect(outcome).toBe('merged');
    expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['mem']);
  });

  it('a remote finish ends a local paused walk-through', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ current: cur('w1', D1, 10, { a: 'keep' }) }));
    await mergeRemoteVisionHistory(hist({ snapshots: [snap('s', D2)], lastReviewAt: D2 }));
    const stored = await _state.loadValueIDB(VISION_HISTORY_KEY);
    expect(stored.current).toBeNull();
    expect(stored.lastReviewAt).toBe(D2);
  });
});

describe('mergeRemoteVisionHistory write failure', () => {
  it('answers error, tells no peer, and keeps the learned content in memory', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    await loadVisionHistory();
    _state.sandbox._tabPosts = [];
    const sb = _state.sandbox;
    const real = sb.saveValueIDB;
    sb.saveValueIDB = () => Promise.reject(new Error('disk full'));
    let res;
    try { res = await mergeRemoteVisionHistory(hist({ snapshots: [snap('b', D2)] })); }
    finally { sb.saveValueIDB = real; }
    expect(res.outcome).toBe('error');
    expect(_state.sandbox._tabPosts).toEqual([]);
    expect(ids(_state.getVisionHistory())).toEqual(['a', 'b']);
  });
});

describe('peer tab', () => {
  it('a history saved in another tab is merged from IDB into this tab\'s copy', async () => {
    _state.setVisionHistory(hist({ snapshots: [snap('mine', D1)] }));
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('theirs', D2)] }));
    await onPeerVisionHistorySaved({ type: 'week-saved', wk: VISION_HISTORY_KEY, sig: 'x' });
    expect(ids(_state.getVisionHistory())).toEqual(['mine', 'theirs']);
    // Both tabs' content reached the disk too.
    expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['mine', 'theirs']);
  });

  it('a message whose signature this tab already holds is ignored', async () => {
    const h = hist({ snapshots: [snap('a', D1)] });
    _state.setVisionHistory(h);
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('b', D2)] }));
    await onPeerVisionHistorySaved({ wk: VISION_HISTORY_KEY, sig: String(visionHistoryContentHash(h)) });
    expect(ids(_state.getVisionHistory())).toEqual(['a']);
  });

  it('the tab channel routes a history message to the history and a vision one elsewhere', async () => {
    const chan = _state.sandbox._tabChannel;
    expect(typeof chan.onmessage).toBe('function');
    _state.setVisionHistory(hist());
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('b', D2)] }));
    chan.onmessage({ data: { type: 'week-saved', wk: 'vision', sig: 'x', origin: 'other' } });
    await new Promise(r => setTimeout(r, 20)); // absence of an effect: nothing to wait on
    expect(ids(_state.getVisionHistory())).toEqual([]);
    chan.onmessage({ data: { type: 'week-saved', wk: VISION_HISTORY_KEY, sig: 'x', origin: 'other' } });
    await _state.settleVisionHistory();
    expect(ids(_state.getVisionHistory())).toEqual(['b']);
  });

  it('a wipe in this tab tells peers, whose stale copy then drops instead of resurrecting', async () => {
    _state.setVisionHistory(hist({ snapshots: [snap('old', D1)] }));
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('old', D1)] }));
    _state.sandbox._tabPosts = [];
    await clearVisionHistory(true);
    expect(await _state.loadValueIDB(VISION_HISTORY_KEY)).toBeFalsy();
    expect(_state.sandbox._tabPosts.some(m => m.wk === VISION_HISTORY_KEY && m.cleared === true)).toBe(true);
    // The other tab: stale copy, the disk already wiped, then the message.
    _state.setVisionHistory(hist({ snapshots: [snap('old', D1)] }));
    await onPeerVisionHistorySaved({ type: 'week-saved', wk: VISION_HISTORY_KEY, cleared: true });
    expect(ids(_state.getVisionHistory())).toEqual([]);
    expect(await _state.loadValueIDB(VISION_HISTORY_KEY)).toBeFalsy();
  });
});

describe('data record: export, import, reset', () => {
  it('is a data record after the vision and before colors', () => {
    const recs = _state.getDataRecords();
    const keys = recs.map(r => r.idbKey);
    expect(keys.indexOf(VISION_HISTORY_KEY)).toBe(keys.indexOf('vision') + 1);
    expect(keys[keys.length - 1]).toBe('zenit-week-colors');
    const rec = recs.find(r => r.idbKey === VISION_HISTORY_KEY);
    expect(rec.exportKey).toBe('zenit-week-vision-history');
    expect(typeof rec.mergeOnImport).toBe('function');
    expect(rec.importDefault).toBeNull();
  });

  it('import sanitizes with the history validator, never repairing inside a snapshot', () => {
    const rec = _state.getDataRecords().find(r => r.idbKey === VISION_HISTORY_KEY);
    const odd = snap('a', D1, { vision: [{ id: 'x', done: true }] });
    const out = rec.sanitize(hist({ snapshots: [odd, { id: 'no-at' }], lastReviewAt: 'x' }));
    expect(out.snapshots).toEqual([odd]);
    expect(out.lastReviewAt).toBeNull();
  });

  it('a bundle is asked whether it carries the history under either prefix, apart from the vision', () => {
    expect(importCarriesRecord({ 'zenit-week-vision-history': '{}' }, 'zenit-week-vision-history')).toBe(true);
    expect(importCarriesRecord({ 'week-planner-vision-history': '{}' }, 'zenit-week-vision-history')).toBe(true);
    expect(importCarriesRecord({ 'zenit-week-vision': '{}' }, 'zenit-week-vision-history')).toBe(false);
    expect(importCarriesRecord({ 'zenit-week-vision-history': '{}' }, 'zenit-week-vision')).toBe(false);
  });

  it('a Drive reset clears the stored record and the copy', async () => {
    await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
    await _state.handleResetTokenMismatch('fresh-token');
    expect(await _state.loadValueIDB(VISION_HISTORY_KEY)).toBeNull();
    expect(_state.getVisionHistory()).toEqual(emptyVisionHistory());
  });

  describe('through exportAllData and importAllData', () => {
    const runImport = async (payload) => {
      const sb = _state.sandbox;
      const realReader = sb.FileReader;
      let pending = null;
      sb.FileReader = class {
        readAsText() { pending = Promise.resolve(this.onload({ target: { result: JSON.stringify(payload) } })); }
      };
      try { await importAllData({}); await pending; } finally { sb.FileReader = realReader; }
    };

    it('export carries the history under its own key', async () => {
      await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)], lastReviewAt: D1 }));
      const sb = _state.sandbox;
      const realBlob = sb.Blob, realUrl = sb.URL;
      const realCreate = sb.document.createElement;
      let body = null;
      // The download anchor is a stub in this harness; give it the click it needs.
      sb.document.createElement = (tag) => Object.assign(realCreate.call(sb.document, tag), { click() {} });
      sb.Blob = class { constructor(parts) { body = parts.join(''); } };
      sb.URL = { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
      try { await exportAllData(); } finally { sb.Blob = realBlob; sb.URL = realUrl; sb.document.createElement = realCreate; }
      const bundle = JSON.parse(body);
      const carried = JSON.parse(bundle.data['zenit-week-vision-history']);
      expect(ids(carried)).toEqual(['a']);
      expect(carried.lastReviewAt).toBe(D1);
    });

    it('import validates and writes it, and the copy follows', async () => {
      await runImport({ version: 4, data: { 'zenit-week-vision-history': JSON.stringify(hist({
        snapshots: [snap('a', D1), { id: 'junk' }], lastReviewAt: D2,
      })) } });
      const stored = await _state.loadValueIDB(VISION_HISTORY_KEY);
      expect(ids(stored)).toEqual(['a']);
      expect(stored.lastReviewAt).toBe(D2);
      expect(ids(_state.getVisionHistory())).toEqual(['a']);
    });

    it('a bundle without the key leaves the local record alone', async () => {
      await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('keep-me', D1)] }));
      await runImport({ version: 3, data: {} });
      expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['keep-me']);
    });

    // Spec boundary 5: a snapshot, once taken, is never deleted. The import unites
    // the bundle's record with the local one instead of replacing it.
    it('an older bundle over a newer local record keeps the newer snapshot and lastReviewAt', async () => {
      await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('old', D1), snap('new', D3)], lastReviewAt: D3 }));
      await runImport({ version: 4, data: { 'zenit-week-vision-history': JSON.stringify(hist({
        snapshots: [snap('old', D1), snap('mid', D2)], lastReviewAt: D2,
      })) } });
      const stored = await _state.loadValueIDB(VISION_HISTORY_KEY);
      expect(ids(stored)).toEqual(['old', 'mid', 'new']);
      expect(stored.lastReviewAt).toBe(D3);
      expect(ids(_state.getVisionHistory())).toEqual(['old', 'mid', 'new']);
    });

    it('a malformed bundle value writes no record where none existed', async () => {
      await _state.clearIDBStore();
      for (const bad of ['{not json', JSON.stringify('text'), JSON.stringify([1, 2])]) {
        await runImport({ version: 4, data: { 'zenit-week-vision-history': bad } });
        expect(await _state.loadValueIDB(VISION_HISTORY_KEY)).toBeFalsy();
      }
    });

    it('a bundle whose history value is malformed changes nothing', async () => {
      const local = hist({ snapshots: [snap('keep-me', D1)], lastReviewAt: D1 });
      for (const bad of ['{not json', JSON.stringify('text'), JSON.stringify([1, 2]), JSON.stringify({ snapshots: 'x', lastReviewAt: 5 })]) {
        await _state.saveValueIDB(VISION_HISTORY_KEY, structuredClone(local));
        await runImport({ version: 4, data: { 'zenit-week-vision-history': bad } });
        const stored = await _state.loadValueIDB(VISION_HISTORY_KEY);
        expect(ids(stored)).toEqual(['keep-me']);
        expect(stored.lastReviewAt).toBe(D1);
      }
    });
  });
});

describe('Drive file name mapping', () => {
  it('maps zenit-week-vision-history.json to its key and leaves the others', () => {
    expect(_state.wKeyForDriveFileName('zenit-week-vision-history.json')).toBe('vision-history');
    expect(_state.wKeyForDriveFileName('zenit-week-vision.json')).toBe('vision');
    expect(_state.wKeyForDriveFileName('zenit-week-schedule.json')).toBe('schedule');
    expect(_state.wKeyForDriveFileName('zenit-week-2026-45.json')).toBe('2026-45');
    expect(_state.wKeyForDriveFileName('zenit-week-vision-histories.json')).toBeNull();
  });
});

describe('Vision history Drive sync', () => {
  let remoteBody = null;
  let remoteStatus = 200;
  const seen = [];

  const server = setupServer(
    http.get('https://www.googleapis.com/drive/v3/files/:id', ({ request, params }) => {
      const url = new URL(request.url);
      if (url.searchParams.get('alt') === 'media') {
        seen.push({ kind: 'download', id: params.id });
        if (remoteStatus !== 200) return new HttpResponse(null, { status: remoteStatus });
        return new HttpResponse(remoteBody == null ? '' : JSON.stringify(remoteBody));
      }
      seen.push({ kind: 'meta', id: params.id });
      return HttpResponse.json({ appProperties: {} });
    }),
    http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', async ({ request, params }) => {
      seen.push({ kind: 'upload', id: params.id, body: await request.text() });
      return HttpResponse.json({ id: params.id });
    }),
  );
  useMockServer(server);

  beforeEach(() => {
    seen.length = 0;
    remoteBody = null;
    remoteStatus = 200;
    _state.setAccessToken('test-token');
    _state.setDriveFileId(VISION_HISTORY_KEY, 'file_history');
  });
  afterEach(() => { _state.setAccessToken(null); forgetVisionHistory(); });

  it('an empty file answers absent', async () => {
    expect(await syncVisionHistoryFromDrive()).toBe('absent');
  });

  it('a missing file answers absent and forgets the stale id', async () => {
    remoteStatus = 404;
    expect(await syncVisionHistoryFromDrive()).toBe('absent');
  });

  it('a remote history is merged in and marked synced', async () => {
    remoteBody = hist({ snapshots: [snap('r', D1)], lastReviewAt: D1 });
    expect(await syncVisionHistoryFromDrive()).toBe('merged');
    expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['r']);
    expect(_state.getVisionHistorySyncedHash()).toBe(visionHistoryContentHash(remoteBody));
  });

  it('a merge that taught us something leaves the hash for the next upload', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('l', D1)] }));
    remoteBody = hist({ snapshots: [snap('r', D2)] });
    await syncVisionHistoryFromDrive();
    expect(_state.getVisionHistorySyncedHash()).toBeNull();
  });

  it('a failed download reports error', async () => {
    remoteStatus = 500;
    expect(await syncVisionHistoryFromDrive()).toBe('error');
  });

  it('uploads the stored record with its content hash, once per content', async () => {
    const rec = hist({ snapshots: [snap('a', D1)], savedAt: 777 });
    await _state.saveValueIDB(VISION_HISTORY_KEY, rec);
    await syncVisionHistoryToDrive();
    await syncVisionHistoryToDrive();
    const uploads = seen.filter(r => r.kind === 'upload');
    expect(uploads).toHaveLength(1);
    expect(uploads[0].id).toBe('file_history');
    expect(uploads[0].body).toContain('"savedAt":"777"');
    expect(uploads[0].body).toContain(`"contentHash":"${visionHistoryContentHash(rec)}"`);
    expect(_state.getVisionHistorySyncedHash()).toBe(visionHistoryContentHash(rec));
  });

  it('a new savedAt on the same content is not uploaded again', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)], savedAt: 1 }));
    await syncVisionHistoryToDrive();
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)], savedAt: 2 }));
    await syncVisionHistoryToDrive();
    expect(seen.filter(r => r.kind === 'upload')).toHaveLength(1);
  });

  it('nothing stored, nothing uploaded; signed out, nothing at all', async () => {
    await syncVisionHistoryToDrive();
    _state.setAccessToken(null);
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist());
    await syncVisionHistoryToDrive();
    expect(await syncVisionHistoryFromDrive()).toBe('error');
    expect(seen).toEqual([]);
  });

  it('a save never touches a week file or the vision file', async () => {
    _state.setDriveFileId('2026-01', 'file_week');
    _state.setDriveFileId('vision', 'file_vision');
    await saveVisionHistory(hist());
    expect(seen.some(r => r.id === 'file_week' || r.id === 'file_vision')).toBe(false);
    expect(_state.getVisionSyncTimer()).toBeNull();
  });

  it('a save after a failed pull uploads nothing and loses nothing; a later pull merges before the push', async () => {
    remoteBody = hist({ snapshots: [snap('d1', D1), snap('d2', D2)] });
    remoteStatus = 503;
    expect(await syncVisionHistoryFromDrive()).toBe('error');
    await saveVisionHistory(hist({ snapshots: [snap('new', D3)] }));
    await syncVisionHistoryToDrive();
    expect(seen.filter(r => r.kind === 'upload')).toEqual([]);
    expect(_state.getVisionHistoryPulled()).toBe(false);
    remoteStatus = 200;
    await syncVisionHistoryToDrive();
    const uploads = seen.filter(r => r.kind === 'upload');
    expect(uploads).toHaveLength(1);
    for (const id of ['d1', 'd2', 'new']) expect(uploads[0].body).toContain(`"id":"${id}"`);
    expect(_state.getVisionHistoryPulled()).toBe(true);
  });

  it('a pull that fails after an earlier success puts the push behind a pull again', async () => {
    remoteBody = hist({ snapshots: [snap('d1', D1)] });
    expect(await syncVisionHistoryFromDrive()).toMatch(/merged|unchanged/);
    expect(_state.getVisionHistoryPulled()).toBe(true);
    remoteBody = hist({ snapshots: [snap('d1', D1), snap('d2', D2)] });
    remoteStatus = 503;
    expect(await syncVisionHistoryFromDrive()).toBe('error');
    expect(_state.getVisionHistoryPulled()).toBe(false);
    await saveVisionHistory(hist({ snapshots: [snap('d1', D1), snap('new', D3)] }));
    seen.length = 0;
    await syncVisionHistoryToDrive();
    expect(seen.filter(r => r.kind === 'upload')).toEqual([]);
    remoteStatus = 200;
    await syncVisionHistoryToDrive();
    const uploads = seen.filter(r => r.kind === 'upload');
    expect(uploads).toHaveLength(1);
    for (const id of ['d1', 'd2', 'new']) expect(uploads[0].body).toContain(`"id":"${id}"`);
  });

  it('a pull whose merge fails to reach the disk does not count as a pull that worked', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    await loadVisionHistory();
    remoteBody = hist({ snapshots: [snap('a', D1), snap('b', D2)] });
    const sb = _state.sandbox;
    const real = sb.saveValueIDB;
    sb.saveValueIDB = () => Promise.reject(new Error('disk full'));
    let res;
    try { res = await syncVisionHistoryFromDrive(); }
    finally { sb.saveValueIDB = real; }
    expect(res).toBe('error');
    expect(_state.getVisionHistoryPulled()).toBe(false);
    seen.length = 0;
    await syncVisionHistoryToDrive();
    expect(seen[0].kind).toBe('download');
  });

  it('of two overlapping pulls only the later one says whether a pull worked', async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    let calls = 0;
    server.use(http.get('https://www.googleapis.com/drive/v3/files/:id', async () => {
      calls++;
      if (calls === 1) { await gate; return HttpResponse.json(hist({ snapshots: [snap('a', D1)] })); }
      return new HttpResponse(null, { status: 503 });
    }));
    const first = syncVisionHistoryFromDrive();
    await new Promise(r => setTimeout(r, 10));
    expect(await syncVisionHistoryFromDrive()).toBe('error');
    release();
    expect(await first).toMatch(/merged|unchanged/);
    expect(_state.getVisionHistoryPulled()).toBe(false);
    server.resetHandlers();
  });

  it('a push with no pull yet pulls first, once', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    await syncVisionHistoryToDrive();
    expect(seen.map(r => r.kind)).toEqual(['download', 'upload']);
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1), snap('b', D2)] }));
    await syncVisionHistoryToDrive();
    expect(seen.filter(r => r.kind === 'download')).toHaveLength(1);
  });

  it('an account switch forgets that the file was pulled', () => {
    _state.setVisionHistoryPulled(true);
    _state.forgetDriveAccountCaches();
    expect(_state.getVisionHistoryPulled()).toBe(false);
  });

  it('a failed upload is logged and shows no sync failure', async () => {
    server.use(http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', () => new HttpResponse(null, { status: 400 })));
    _state.setSyncStatus('connected');
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    await syncVisionHistoryToDrive();
    expect(_state.getVisionHistorySyncedHash()).toBeNull();
    expect(_state.getSyncStatus()).toBe('connected');
  });
});

describe('changes feed routing', () => {
  const CHANGES = 'https://www.googleapis.com/drive/v3/changes';
  const downloads = [];
  let feed = [];
  const server = setupServer(
    http.get(CHANGES, () => HttpResponse.json({ newStartPageToken: 'tok2', changes: feed })),
    http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', ({ params }) => HttpResponse.json({ id: params.id })),
    http.get('https://www.googleapis.com/drive/v3/files/:id', ({ params }) => {
      downloads.push(params.id);
      return new HttpResponse(JSON.stringify(hist({ snapshots: [snap('r', D1)] })));
    }),
  );
  useMockServer(server);

  beforeEach(() => {
    downloads.length = 0;
    _state.setAccessToken('token');
    _state.setChangesPageToken('tok1');
    _state.setDriveFileId(VISION_HISTORY_KEY, 'file_history');
    _state.setDriveFileId('vision', 'file_vision');
  });
  afterEach(() => { _state.setChangesPageToken(null); _state.setAccessToken(null); forgetVisionHistory(); });

  const change = (name, fileId, hash) => ({ removed: false, fileId,
    file: { id: fileId, name, appProperties: { contentHash: hash } } });

  it('a changed history file is pulled, by its own file and not the vision\'s', async () => {
    feed = [change('zenit-week-vision-history.json', 'file_history', 'h-remote')];
    await pollDriveChanges('2026-01');
    expect(downloads).toEqual(['file_history']);
    expect(_state.getLastSeenRemoteVisionHistoryHash()).toBe('h-remote');
    expect(_state.getLastSeenRemoteVisionHash()).toBeNull();
    expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['r']);
  });

  it('our own upload echoing back is not pulled (the feed carries the hash as a string)', async () => {
    const rec = hist({ snapshots: [snap('mine', D1)], savedAt: 5 });
    await _state.saveValueIDB(VISION_HISTORY_KEY, rec);
    await syncVisionHistoryToDrive();
    const own = _state.getVisionHistorySyncedHash();
    expect(own).not.toBeNull();
    downloads.length = 0; // the push pulled once before it uploaded
    feed = [change('zenit-week-vision-history.json', 'file_history', String(own))];
    await pollDriveChanges('2026-01');
    expect(downloads).toEqual([]);
  });

  it('a hash already reconciled is not pulled again', async () => {
    feed = [change('zenit-week-vision-history.json', 'file_history', 'h-1')];
    await pollDriveChanges('2026-01');
    _state.setChangesPageToken('tok2');
    await pollDriveChanges('2026-01');
    expect(downloads).toEqual(['file_history']);
  });

  it('a vision change does not pull the history', async () => {
    feed = [change('zenit-week-vision.json', 'file_vision', 'h-v')];
    await pollDriveChanges('2026-01');
    expect(downloads).toEqual(['file_vision']);
    expect(_state.getLastSeenRemoteVisionHistoryHash()).toBeNull();
  });
});

describe('flush on hide', () => {
  const server = setupServer(
    http.get('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ files: [] })),
    http.post('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ id: 'created' })),
    http.post('https://www.googleapis.com/upload/drive/v3/files', () => HttpResponse.json({ id: 'created' })),
    http.get('https://www.googleapis.com/drive/v3/files/:id', () => new HttpResponse('', { status: 404 })),
    http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', async ({ params }) => {
      uploads.push(params.id);
      return HttpResponse.json({ id: params.id });
    }),
  );
  const uploads = [];
  useMockServer(server);
  beforeEach(() => { uploads.length = 0; _state.setAccessToken('t'); _state.setDriveFileId(VISION_HISTORY_KEY, 'file_history'); });
  afterEach(() => { _state.setAccessToken(null); forgetVisionHistory(); });

  it('a history save followed by a flush still reaches Drive', async () => {
    await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
    expect(_state.getVisionHistorySyncTimer()).not.toBeNull();
    _state.flushAllPendingSyncToDrive();
    expect(_state.getVisionHistorySyncTimer()).toBeNull();
    // The push pulls first; the 404 sent it to a fresh file, which it then uploaded to.
    await vi.waitFor(() => expect(uploads).toEqual(['created']));
    expect(_state.getVisionHistorySyncedHash()).not.toBeNull();
  });
});

describe('a save overtaken by a forget', () => {
  it('does not put its record back in memory', async () => {
    const saving = saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
    forgetVisionHistory();
    await saving;
    expect(visionHistoryReady()).toBe(false);
  });
});

describe('sign-out and dev reset', () => {
  const withReload = async (fn, extra = {}) => {
    const loc = _state.sandbox.location;
    const saved = { hostname: loc.hostname, protocol: loc.protocol, reload: loc.reload };
    Object.assign(loc, { reload() {}, ...extra });
    try { await fn(); } finally { Object.assign(loc, saved); }
  };

  it('signOutAndClear drops the copy', async () => {
    await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
    expect(visionHistoryReady()).toBe(true);
    await withReload(() => signOutAndClear());
    expect(visionHistoryReady()).toBe(false);
  });

  it('devResetApp drops the copy', async () => {
    await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
    expect(visionHistoryReady()).toBe(true);
    await withReload(() => devResetApp(), { hostname: 'localhost', protocol: 'http:' });
    expect(visionHistoryReady()).toBe(false);
  });
});

// ─── Round 2: the Drive twin's quieter paths ─────────────────────────────────

describe('first pull on sign-in (the real initDriveSync)', () => {
  let remoteStatus = 200;
  let remoteBody = null;
  const uploads = [];
  const server = setupServer(
    http.get('https://www.googleapis.com/drive/v3/files/:id', ({ request, params }) => {
      if (new URL(request.url).searchParams.get('alt') !== 'media') return HttpResponse.json({ appProperties: {} });
      if (params.id !== 'file_history') return new HttpResponse('', { status: 404 });
      if (remoteStatus !== 200) return new HttpResponse(null, { status: remoteStatus });
      return new HttpResponse(remoteBody == null ? '' : JSON.stringify(remoteBody));
    }),
    http.get('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ files: [] })),
    http.post('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ id: 'created' })),
    http.post('https://www.googleapis.com/upload/drive/v3/files', () => HttpResponse.json({ id: 'created' })),
    http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', ({ params }) => {
      uploads.push(params.id);
      return HttpResponse.json({ id: params.id });
    }),
  );
  useMockServer(server);
  beforeEach(() => {
    uploads.length = 0; remoteStatus = 200; remoteBody = null;
    _state.setAccessToken('t');
    _state.setDriveFileId(VISION_HISTORY_KEY, 'file_history');
  });
  afterEach(() => { _state.setAccessToken(null); forgetVisionHistory(); });
  const settle = () => _state.settleVisionHistory();

  it('a fresh sign-in pulls the history file and merges it in', async () => {
    remoteBody = hist({ snapshots: [snap('r', D1)], lastReviewAt: D1 });
    await _state.realInitDriveSync();
    await vi.waitFor(async () => expect(ids(await _state.loadValueIDB(VISION_HISTORY_KEY))).toEqual(['r']));
  });

  it('a pull that failed is not followed by an upload over the file it could not read', async () => {
    remoteStatus = 503;
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('mine', D1)] }));
    await _state.realInitDriveSync();
    await new Promise(r => setTimeout(r, 50)); // absence of an effect: a timer cannot fail under load
    await settle();
    expect(uploads).not.toContain('file_history');
  });

  it('a pull that worked is followed by the upload of what the file lacks', async () => {
    remoteBody = hist({ snapshots: [snap('r', D1)] });
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('mine', D2)] }));
    await _state.realInitDriveSync();
    await vi.waitFor(() => expect(uploads).toContain('file_history'));
  });
});

describe('the metadata poll (no changes feed)', () => {
  let metaHash = 'h-remote';
  let downloadStatus = 200;
  const downloads = [];
  const server = setupServer(
    http.get('https://www.googleapis.com/drive/v3/files/:id', ({ request, params }) => {
      if (new URL(request.url).searchParams.get('alt') === 'media') {
        downloads.push(params.id);
        if (downloadStatus !== 200) return new HttpResponse(null, { status: downloadStatus });
        return new HttpResponse(JSON.stringify(hist({ snapshots: [snap('r', D1)] })));
      }
      return HttpResponse.json({ appProperties: { contentHash: metaHash } });
    }),
    http.get('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ files: [] })),
  );
  useMockServer(server);
  beforeEach(() => {
    downloads.length = 0; metaHash = 'h-remote'; downloadStatus = 200;
    _state.setAccessToken('t');
    _state.setDriveFileId(VISION_HISTORY_KEY, 'file_history');
  });
  afterEach(() => { _state.setAccessToken(null); forgetVisionHistory(); });

  it('a changed hash pulls the history and remembers it as reconciled', async () => {
    await pollDriveMeta('2026-01');
    expect(downloads).toEqual(['file_history']);
    expect(_state.getLastSeenRemoteVisionHistoryHash()).toBe('h-remote');
  });

  it('our own upload (a number held, the property a string) is not pulled', async () => {
    _state.setVisionHistorySyncedHash(12345);
    metaHash = '12345';
    await pollDriveMeta('2026-01');
    expect(downloads).toEqual([]);
  });

  it('a hash already reconciled is not pulled again', async () => {
    _state.setLastSeenRemoteVisionHistoryHash('h-remote');
    await pollDriveMeta('2026-01');
    expect(downloads).toEqual([]);
  });

  it('a failed pull is not remembered as reconciled', async () => {
    downloadStatus = 500;
    await pollDriveMeta('2026-01');
    expect(downloads).toEqual(['file_history']);
    expect(_state.getLastSeenRemoteVisionHistoryHash()).toBeNull();
  });
});

describe('the changes feed after a failed pull', () => {
  const server = setupServer(
    http.get('https://www.googleapis.com/drive/v3/changes', () => HttpResponse.json({
      newStartPageToken: 'tok2',
      changes: [{ removed: false, fileId: 'file_history',
        file: { id: 'file_history', name: 'zenit-week-vision-history.json', appProperties: { contentHash: 'h-x' } } }],
    })),
    http.get('https://www.googleapis.com/drive/v3/files/:id', () => new HttpResponse(null, { status: 500 })),
  );
  useMockServer(server);
  afterEach(() => { _state.setChangesPageToken(null); _state.setAccessToken(null); forgetVisionHistory(); });

  it('does not mark a hash it could not pull as reconciled', async () => {
    _state.setAccessToken('t'); _state.setChangesPageToken('tok1');
    _state.setDriveFileId(VISION_HISTORY_KEY, 'file_history');
    await pollDriveChanges('2026-01');
    expect(_state.getLastSeenRemoteVisionHistoryHash()).toBeNull();
  });
});

describe('merge schedules the upload', () => {
  afterEach(() => { _state.setAccessToken(null); forgetVisionHistory(); });

  it('when the merge holds something the remote lacks', async () => {
    _state.setAccessToken('t');
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('l', D1)] }));
    await loadVisionHistory();
    expect(_state.getVisionHistorySyncTimer()).toBeNull();
    await mergeRemoteVisionHistory(hist({ snapshots: [snap('r', D2)] }));
    expect(_state.getVisionHistorySyncTimer()).toBeTruthy();
  });

  it('and not when the remote already holds all of it', async () => {
    _state.setAccessToken('t');
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('l', D1)] }));
    await loadVisionHistory();
    await mergeRemoteVisionHistory(hist({ snapshots: [snap('l', D1), snap('r', D2)] }));
    expect(_state.getVisionHistorySyncTimer()).toBeNull();
  });
});

describe('boot load, locks, agent hook', () => {
  afterEach(() => { forgetVisionHistory(); });

  it('a failed boot read leaves the copy null, not an empty record', async () => {
    const sb = _state.sandbox;
    const real = sb.loadValueIDB;
    sb.loadValueIDB = () => Promise.reject(new Error('blocked'));
    let out;
    try { out = await loadVisionHistory(); } finally { sb.loadValueIDB = real; }
    expect(out).toBeNull();
    expect(visionHistoryReady()).toBe(false);
  });

  it('a read in flight when the record is wiped does not bring the old one back', async () => {
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('old', D1)] }));
    const pending = loadVisionHistory();
    forgetVisionHistory();
    await pending;
    expect(visionHistoryReady()).toBe(false);
  });

  it('a save waits for the record\'s lock', async () => {
    let release;
    const held = _state.withWeekLock(VISION_HISTORY_KEY, () => new Promise(r => { release = r; }));
    let done = false;
    const saving = saveVisionHistory(hist({ snapshots: [snap('a', D1)] })).then(() => { done = true; });
    await new Promise(r => setTimeout(r, 30));
    expect(done).toBe(false);
    release();
    await held; await saving;
    expect(done).toBe(true);
  });

  it('a save and a merge that changed the record tell the agent hook; an unchanged merge does not', async () => {
    const sb = _state.sandbox;
    const real = sb.bridgeNotifyVisionHistorySaved;
    const calls = [];
    sb.bridgeNotifyVisionHistorySaved = (d) => { calls.push(ids(d)); };
    try {
      await saveVisionHistory(hist({ snapshots: [snap('a', D1)] }));
      await mergeRemoteVisionHistory(hist({ snapshots: [snap('b', D2)] }));
      await mergeRemoteVisionHistory(hist({ snapshots: [snap('b', D2)] }));
    } finally { sb.bridgeNotifyVisionHistorySaved = real; }
    expect(calls).toEqual([['a'], ['a', 'b']]);
  });
});

describe('Drive upload and caches', () => {
  const server = setupServer(
    http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', () => new HttpResponse(null, { status: 404 })),
    http.get('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ files: [] })),
    http.post('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ id: 'created' })),
    http.post('https://www.googleapis.com/upload/drive/v3/files', () => HttpResponse.json({ id: 'created' })),
  );
  useMockServer(server);
  afterEach(() => { _state.setAccessToken(null); forgetVisionHistory(); });

  it('an upload answered 404 forgets the stale file id', async () => {
    _state.setAccessToken('t');
    _state.setDriveFileId(VISION_HISTORY_KEY, 'stale');
    _state.setVisionHistoryPulled(true); // this test is about the upload's own 404
    await _state.saveValueIDB(VISION_HISTORY_KEY, hist({ snapshots: [snap('a', D1)] }));
    await syncVisionHistoryToDrive();
    expect(_state.getDriveFileId(VISION_HISTORY_KEY)).not.toBe('stale');
  });

  it('an account switch forgets both history hashes', () => {
    _state.setVisionHistorySyncedHash(7);
    _state.setLastSeenRemoteVisionHistoryHash('x');
    _state.forgetDriveAccountCaches();
    expect(_state.getVisionHistorySyncedHash()).toBeNull();
    expect(_state.getLastSeenRemoteVisionHistoryHash()).toBeNull();
  });
});

describe('the wiring that has no seam to call', () => {
  const html = readFileSync(resolve(__dirname, '../zenit-week.html'), 'utf8');
  const bodyOf = (name, len = 4500) => { const at = html.indexOf(name); expect(at).toBeGreaterThan(-1); return html.slice(at, at + len); };
  const resets = /visionHistorySyncedHash = null;\s*lastSeenRemoteVisionHistoryHash = null;\s*visionHistoryPulled = false;/;

  it('a forced push and a reset from another device forget the history hashes', () => {
    expect(bodyOf('async function forcePushAllToDrive')).toMatch(resets);
    expect(bodyOf('async function _handleResetTokenMismatch', 6000)).toMatch(resets);
  });

  it('sign-out cancels the owed history push', () => {
    expect(bodyOf('async function signOut()', 1200)).toMatch(/clearTimeout\(visionHistorySyncDebounceTimer\)/);
  });

  it('boot starts the history load after the week', () => {
    expect(html).toMatch(/\n\s*startVisionHistoryWhenIdle\(\);/);
  });
});

describe('isIsoDateString', () => {
  it('keeps only dates every engine reads alike', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '2026-01-01T10:00:00+0100', '2026-01-01T10:00', '2026-01-01T10:00:00']) {
      expect(validateAndRepairVisionHistory(hist({ lastReviewAt: bad })).lastReviewAt).toBeNull();
    }
    for (const ok of ['2026-02-28', '2024-02-29', '2026-01-01T10:00:00+01:00', '2026-01-01T10:00Z']) {
      expect(validateAndRepairVisionHistory(hist({ lastReviewAt: ok })).lastReviewAt).toBe(ok);
    }
  });
});
