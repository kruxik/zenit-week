import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state, openDB, saveWeekIDB, saveValueIDB, switchView, setHorizon, applyHorizon,
  extendHorizon, applyExtendHorizon, isHorizonDue, isGoalHorizon, horizonFilterKey,
  horizonFilterMatchSet, effectiveHorizon, canBeAchieved, visionHorizonIcon,
  visionDueIcon, showContextMenu, createTask, setStatus, stripVisionNode,
  validateAndRepairVision, canExtendHorizon,
} from './setup.js';

// Rolling horizons (vision-review spec part A): 3m and 12m are windows that start
// when they are set (horizonAt), a goal whose window has passed is due, and the
// old `year` is readable, never writable. The clock is always injected.

beforeEach(() => _state.setTipsSeen({ vision: true }));

const WK = '2026-45';
const DAY = 86400000;
const vb = (id, children = []) => ({ id, type: 'branch', branch: id, label: 'Area', children, side: 'left', _ts: 1 });
const act = (id, parent, extra = {}) => ({ id, type: 'activity', branch: 'nvb1', parent, label: id, children: [], _ts: 1, ...extra });
const node = id => _state.get().nodes.find(n => n.id === id);
const iso = ms => new Date(ms).toISOString();
const NOW = Date.parse('2027-03-01T12:00:00Z');

beforeEach(async () => {
  _state.useRealIDB(true);
  const db = await openDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['weeks', 'misc'], 'readwrite');
    tx.objectStore('weeks').clear();
    tx.objectStore('misc').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  _state.clearLocalStorage();
  _state.resetSyncState();
  _state.reset();
  _state.setMapKind('week');
  _state.setCurrentView('mindmap');
  _state.setWindowInnerWidth(1280);
  _state.setWeekKey(WK);
  _state.setHorizonFilter(null);
  const week = { nodes: [vb('work')], tombstones: [], crdtVersion: 1 };
  await saveWeekIDB(WK, structuredClone(week));
  await saveValueIDB('vision', {
    nodes: [vb('nvb1', ['p', 'q']), act('p', 'nvb1', { children: ['k1', 'k2'] }), act('k1', 'p'), act('k2', 'p'),
      act('q', 'nvb1')],
    tombstones: [], crdtVersion: 1,
  });
  _state.set(structuredClone(week));
  await switchView('vision');
  _state.clearToast();
});

afterEach(() => _state.useRealIDB(false));

describe('the stamp (H1)', () => {
  it('a real change sets horizonAt in the same write, clearing deletes it', () => {
    const ts = node('k1')._ts;
    expect(setHorizon('k1', '3m')).toBe(true);
    expect(node('k1').horizon).toBe('3m');
    expect(Number.isFinite(Date.parse(node('k1').horizonAt))).toBe(true);
    expect(node('k1')._ts).toBeGreaterThan(ts);
    expect(setHorizon('k1', '12m')).toBe(true);
    expect(node('k1').horizon).toBe('12m');
    expect(setHorizon('k1', null)).toBe(true);
    expect(node('k1')).not.toHaveProperty('horizon');
    expect(node('k1')).not.toHaveProperty('horizonAt');
  });

  it('the value it already has is a no-op: no restamp, no snapshot', () => {
    setHorizon('k1', '3m');
    const at = node('k1').horizonAt;
    node('k1').horizonAt = '2020-01-01T00:00:00.000Z';
    const depth = _state.getVisionUndoStack().length;
    expect(setHorizon('k1', '3m')).toBe(false);
    expect(node('k1').horizonAt).toBe('2020-01-01T00:00:00.000Z');
    expect(at).not.toBe(node('k1').horizonAt);
    expect(_state.getVisionUndoStack()).toHaveLength(depth);
  });

  it('year is never written, and is not read as "clear"', () => {
    setHorizon('k1', 'someday');
    expect(setHorizon('k1', 'year')).toBe(false);
    expect(node('k1').horizon).toBe('someday');
    expect(setHorizon('k1', 'decade')).toBe(false);
  });

  it('changing a legacy year to a value is a real change and stamps', () => {
    node('k1').horizon = 'year';
    expect(setHorizon('k1', '12m')).toBe(true);
    expect(node('k1').horizon).toBe('12m');
    expect(typeof node('k1').horizonAt).toBe('string');
  });

  it('applyHorizon is the one stamp site (menu, bridge, walk-through)', () => {
    applyHorizon('k2', 'someday');
    expect(typeof node('k2').horizonAt).toBe('string');
    applyHorizon('k2', null);
    expect(node('k2')).not.toHaveProperty('horizonAt');
  });

  it('a new intention added under a horizon filter takes it with its stamp', () => {
    _state.setHorizonFilter('3m');
    const n = createTask('nvb1', 'Quarter step', { stampFilterDay: true });
    expect(n.horizon).toBe('3m');
    expect(typeof n.horizonAt).toBe('string');
  });

  it('a step under a legacy year shown by the 12m filter inherits, it is not stamped', () => {
    node('p').horizon = 'year';
    _state.setHorizonFilter('12m');
    const n = createTask('p', 'Step', { stampFilterDay: true });
    expect(n.horizon).toBeUndefined();
    expect(n.horizonAt).toBeUndefined();
  });

  it('the validator keeps a stamp with its horizon, drops it without one, and never invents one (H4, H5)', () => {
    expect(stripVisionNode(act('a', 'nvb1', { horizon: '3m', horizonAt: 'x' }))).toHaveProperty('horizonAt', 'x');
    expect(stripVisionNode(act('a', 'nvb1', { horizonAt: 'x' }))).not.toHaveProperty('horizonAt');
    const out = validateAndRepairVision({ nodes: [vb('vb', ['a']), act('a', 'vb', { branch: 'vb', horizon: '12m' })], tombstones: [], crdtVersion: 1 });
    expect(out.nodes.find(n => n.id === 'a')).not.toHaveProperty('horizonAt');
  });
});

describe('due (H3, H4)', () => {
  const at = ms => ({ type: 'activity', horizonAt: iso(ms) });

  it('3m is due one day past 92 days and not one day before', () => {
    expect(isHorizonDue({ ...at(NOW - 93 * DAY), horizon: '3m' }, NOW)).toBe(true);
    expect(isHorizonDue({ ...at(NOW - 91 * DAY), horizon: '3m' }, NOW)).toBe(false);
  });

  it('12m is due one day past 365 days and not one day before', () => {
    expect(isHorizonDue({ ...at(NOW - 366 * DAY), horizon: '12m' }, NOW)).toBe(true);
    expect(isHorizonDue({ ...at(NOW - 364 * DAY), horizon: '12m' }, NOW)).toBe(false);
  });

  it('someday, legacy year and an unknown value are never due', () => {
    for (const horizon of ['someday', 'year', 'decade']) {
      expect(isHorizonDue({ ...at(NOW - 4000 * DAY), horizon }, NOW)).toBe(false);
    }
  });

  it('no stamp, or an unreadable one, is not due and is not repaired', () => {
    expect(isHorizonDue({ type: 'activity', horizon: '3m' }, NOW)).toBe(false);
    expect(isHorizonDue({ type: 'activity', horizon: '3m', horizonAt: 'soon' }, NOW)).toBe(false);
  });

  it('a let-go or achieved goal is never due', () => {
    expect(isHorizonDue({ ...at(NOW - 400 * DAY), horizon: '3m', dropped: true }, NOW)).toBe(false);
    expect(isHorizonDue({ ...at(NOW - 400 * DAY), horizon: '3m', achieved: true }, NOW)).toBe(false);
  });

  it('an inherited horizon is never due: only the node that carries it', () => {
    Object.assign(node('p'), { horizon: '3m', horizonAt: iso(Date.now() - 400 * DAY) });
    expect(isHorizonDue(node('p'))).toBe(true);
    expect(isHorizonDue(node('k1'))).toBe(false);
  });
});

describe('a stored horizon named like an Object member', () => {
  it('is no window: never due, never extendable', () => {
    for (const horizon of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf']) {
      const n = { type: 'activity', horizon, horizonAt: '2000-01-01T00:00:00.000Z' };
      expect(isHorizonDue(n, NOW)).toBe(false);
      expect(canExtendHorizon(n)).toBe(false);
    }
  });
});

describe('extend (H6)', () => {
  it('restamps and keeps the horizon, as one vision undo step with a toast', () => {
    Object.assign(node('k1'), { horizon: '3m', horizonAt: '2020-01-01T00:00:00.000Z' });
    const depth = _state.getVisionUndoStack().length;
    expect(extendHorizon('k1')).toBe(true);
    expect(node('k1').horizon).toBe('3m');
    expect(Date.parse(node('k1').horizonAt)).toBeGreaterThan(Date.parse('2021-01-01'));
    expect(_state.getVisionUndoStack()).toHaveLength(depth + 1);
    expect(_state.getToastText()).not.toBe('');
    expect(isHorizonDue(node('k1'))).toBe(false);
  });

  it('is refused without an own 3m or 12m', () => {
    node('p').horizon = '3m';
    node('p').horizonAt = iso(Date.now());
    node('k2').horizon = 'someday';
    node('q').horizon = 'year';
    const depth = _state.getVisionUndoStack().length;
    for (const id of ['k1', 'k2', 'q', 'nvb1']) expect(extendHorizon(id)).toBe(false);
    expect(applyExtendHorizon('k2')).toBe(false);
    expect(_state.getVisionUndoStack()).toHaveLength(depth);
  });

  it('is refused on a let-go goal', () => {
    Object.assign(node('k1'), { horizon: '12m', horizonAt: iso(Date.now()) });
    setStatus('k1', 'dropped');
    expect(extendHorizon('k1')).toBe(false);
  });
});

describe('legacy year (G1 to G5)', () => {
  it('still makes a goal, and is the only retired value that does', () => {
    for (const h of ['3m', '12m', 'someday', 'year']) expect(isGoalHorizon(h)).toBe(true);
    for (const h of ['years', 'decade', '', null, undefined, 7]) expect(isGoalHorizon(h)).toBe(false);
    node('k1').horizon = 'year';
    expect(effectiveHorizon(node('k1'))).toBe('year');
    expect(canBeAchieved(node('k1'))).toBe(true);
    node('k2').horizon = 'decade';
    expect(canBeAchieved(node('k2'))).toBe(false);
  });

  it('wears one time badge: the question mark alone, a due goal a clock instead of its calendar', () => {
    node('k1').horizon = 'year';
    expect(visionHorizonIcon(node('k1'))).toBe('#icon-calendar-question');
    expect(visionDueIcon(node('k1'))).toBeNull();
    Object.assign(node('k2'), { horizon: '12m', horizonAt: iso(Date.now() - 400 * DAY) });
    expect(visionHorizonIcon(node('k2'))).toBeNull();
    expect(visionDueIcon(node('k2'))).toBe('#icon-clock');
    Object.assign(node('q'), { horizon: '3m', horizonAt: iso(Date.now()) });
    expect(visionHorizonIcon(node('q'))).toBe('#icon-calendar-bolt');
    expect(visionDueIcon(node('q'))).toBeNull();
  });

  it('the filter shows it under 12m (G3)', () => {
    node('k1').horizon = 'year';
    expect(horizonFilterKey('year')).toBe('12m');
    _state.setHorizonFilter('12m');
    expect(horizonFilterMatchSet().has('k1')).toBe(true);
    _state.setHorizonFilter('3m');
    expect(horizonFilterMatchSet().has('k1')).toBe(false);
  });

  it('the menu offers every value and No horizon on it (G4), never year', () => {
    const shown = () => ['3m', '12m', 'someday', 'none']
      .filter(h => _state.getElement('ctx-horizon-' + h).style.display !== 'none');
    node('k1').horizon = 'year';
    showContextMenu(10, 10, 'k1');
    expect(shown()).toEqual(['3m', '12m', 'someday', 'none']);
    const src = readFileSync(resolve(import.meta.dirname, '../zenit-week.html'), 'utf8');
    expect(src).not.toContain('id="ctx-horizon-year"');
  });
});

describe('menu items per current value', () => {
  const shown = () => ['3m', '12m', 'someday', 'none']
    .filter(h => _state.getElement('ctx-horizon-' + h).style.display !== 'none');

  it('hides the current value only', () => {
    showContextMenu(10, 10, 'k1');
    expect(shown()).toEqual(['3m', '12m', 'someday']);
    for (const h of ['3m', '12m', 'someday']) {
      node('k1').horizon = h;
      showContextMenu(10, 10, 'k1');
      expect(shown()).toEqual(['3m', '12m', 'someday', 'none'].filter(x => x !== h));
    }
  });

  it('offers every value, No horizon included, for a stored value this build does not know', () => {
    node('k1').horizon = 'decade';
    showContextMenu(10, 10, 'k1');
    expect(shown()).toEqual(['3m', '12m', 'someday', 'none']);
  });
});

describe('filter order and hotkeys 1 to 4', () => {
  const press = key => _state.triggerKeydown({
    key, preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'DIV' },
    metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
  });

  it('is 3m, 12m, someday, none', () => {
    expect(_state.getHorizonFilterOrder()).toEqual(['3m', '12m', 'someday', 'none']);
  });

  it('each digit sets its cell on the Vision and the same digit clears it', async () => {
    const order = ['3m', '12m', 'someday', 'none'];
    for (let i = 0; i < 4; i++) {
      press(String(i + 1));
      await new Promise(r => setTimeout(r, 0));
      expect(_state.getHorizonFilter()).toBe(order[i]);
      press(String(i + 1));
      await new Promise(r => setTimeout(r, 0));
      expect(_state.getHorizonFilter()).toBeNull();
    }
  });
});

describe('the retired years horizon', () => {
  const rec = nodes => ({ nodes: [vb('vb1', nodes.map(n => n.id)), ...nodes.map(n => ({ ...n, branch: 'vb1', parent: 'vb1' }))], tombstones: [], crdtVersion: 1 });

  it('becomes someday on load, keeping its stamps and never bumping _ts', () => {
    const out = validateAndRepairVision(rec([act('y', 'vb1', { horizon: 'years', horizonAt: iso(NOW), _ts: 42 })]));
    const y = out.nodes.find(n => n.id === 'y');
    expect(y.horizon).toBe('someday');
    expect(y._ts).toBe(42);
    expect(y.horizonAt).toBe(iso(NOW));
  });

  it('is idempotent, so every device converges on the same record', () => {
    const once = validateAndRepairVision(rec([act('y', 'vb1', { horizon: 'years', _ts: 5 })]));
    const twice = validateAndRepairVision(structuredClone(once));
    expect(twice.nodes.find(n => n.id === 'y')).toEqual(once.nodes.find(n => n.id === 'y'));
  });

  it('leaves an unknown string, a legacy year and a known value as stored (C2)', () => {
    const out = validateAndRepairVision(rec([
      act('a', 'vb1', { horizon: 'decade' }), act('b', 'vb1', { horizon: 'year' }), act('c', 'vb1', { horizon: '3m' })]));
    const h = id => out.nodes.find(n => n.id === id).horizon;
    expect([h('a'), h('b'), h('c')]).toEqual(['decade', 'year', '3m']);
  });

  it('is no longer a goal, a menu item or a hotkey', () => {
    expect(isGoalHorizon('years')).toBe(false);
    const src = readFileSync(resolve(import.meta.dirname, '../zenit-week.html'), 'utf8');
    expect(src).not.toContain('id="ctx-horizon-years"');
    expect(_state.getHorizonFilterOrder()).not.toContain('years');
  });
});
