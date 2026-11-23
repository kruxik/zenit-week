import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state, _setVisionLookup, showContextMenu, setVisionLink, weekAnchorIcon, visionPickerRows,
  filterVisionPickerRows, openVisionLinkPicker, isVisionLinkPickerOpen, visionHasIntention,
  undo, loadWeekIDB, openDB,
} from './setup.js';

// The week map's hand-made vision link (spec docs/specs/vision-link.md, 5.1): the
// context-menu item, the picker, the anchor badge and the repaint when the vision
// arrives. Part 1 of the UI tests; Add to week and Stats come with later slices.

const sb = _state.sandbox;
const branch = (id, children = []) => ({ id, type: 'branch', branch: id, label: id, children, side: 'left', _ts: 0 });
const act = (id, parent, extra = {}) => ({
  id, parent, branch: 'work', type: 'activity', label: id, children: [], done: false, _ts: 1, ...extra,
});
const vnode = (id, type, extra = {}) => ({ id, type, branch: 'vb', label: id, children: [], _ts: 1, ...extra });
const node = id => _state.get().nodes.find(n => n.id === id);
const visible = id => _state.getElement(id).style.display !== 'none';
const menuFor = id => { showContextMenu(10, 10, id); return visible('ctx-vision-link'); };

// A vision: area "vb" holds goal g1 (with a child g1a), let-go g2 (with a child
// g2a) and achieved g3 (with an open child g3a).
const setVision = () => _setVisionLookup({
  nodes: [
    vnode('vb', 'branch', { children: ['g1', 'g2', 'g3'] }),
    vnode('g1', 'activity', { parent: 'vb', children: ['g1a'] }),
    vnode('g1a', 'activity', { parent: 'g1' }),
    vnode('g2', 'activity', { parent: 'vb', dropped: true, children: ['g2a'] }),
    vnode('g2a', 'activity', { parent: 'g2' }),
    vnode('g3', 'activity', { parent: 'vb', achieved: true, children: ['g3a'] }),
    vnode('g3a', 'activity', { parent: 'g3' }),
  ],
});

beforeEach(() => {
  _state.clearLocalStorage();
  _state.clearIDBStore();
  _state.reset();
  _state.setMapKind('week');
  _state.setCurrentView('mindmap');
  _state.setWeekKey('2026-20');
  _state.set({
    nodes: [
      branch('work', ['task', 'tickTask']),
      act('task', 'work', { children: ['sub', 'leaf'] }),
      act('sub', 'task', { children: ['cnt'] }),
      act('leaf', 'task', { dayChild: true, dayIndex: 1 }),
      act('tickTask', 'work', { children: ['tk'] }),
      act('tk', 'tickTask', { tickChild: true, tickIndex: 1 }),
      { id: 'cnt', parent: 'sub', branch: 'work', type: 'counter', label: '', children: [], val: 0, max: 3, _ts: 1 },
    ],
    tombstones: [],
  });
  setVision();
  _state.clearToast();
});

describe('the context menu item', () => {
  it('is offered on an ordinary task', () => {
    expect(menuFor('task')).toBe(true);
    expect(menuFor('sub')).toBe(true);
  });

  it('is hidden on a branch, a day leaf, a tick leaf and a counter', () => {
    expect(menuFor('work')).toBe(false);
    expect(menuFor('leaf')).toBe(false);
    expect(menuFor('tk')).toBe(false);
    expect(menuFor('cnt')).toBe(false);
  });

  it('is hidden on the centre', () => {
    showContextMenu(10, 10, 'center');
    expect(visible('ctx-vision-link')).toBe(false);
  });

  it('is hidden when the vision holds no intention, and while it has not loaded', () => {
    _setVisionLookup({ nodes: [vnode('vb', 'branch')] });
    expect(visionHasIntention()).toBe(false);
    expect(menuFor('task')).toBe(false);
    _setVisionLookup(null);
    expect(menuFor('task')).toBe(false);
  });

  it('is hidden on the Vision itself', () => {
    _state.setMapKind('vision');
    _state.set({ nodes: [vnode('vb', 'branch', { children: ['g1'] }), vnode('g1', 'activity', { parent: 'vb' })], tombstones: [] });
    showContextMenu(10, 10, 'g1');
    expect(visible('ctx-vision-link')).toBe(false);
  });
});

describe('setVisionLink', () => {
  it('links in one undo step with one toast, and undo takes it back', async () => {
    expect(setVisionLink('task', 'g1')).toBe(true);
    expect(node('task').vision).toBe('g1');
    expect(_state.getUndoStack()).toHaveLength(1);
    expect(_state.getToastText()).toBe('Linked to: g1');
    await undo();
    expect(node('task').vision).toBeUndefined();
  });

  it('writes operations as none, and clears the own value with null', () => {
    setVisionLink('task', 'none');
    expect(node('task').vision).toBe('none');
    expect(_state.getToastText()).toBe('Operations, no link');
    setVisionLink('task', null);
    expect(node('task').vision).toBeUndefined();
    expect(_state.getToastText()).toBe('Link cleared');
  });

  it('is a no-op on the value it already has: no snapshot, no toast', () => {
    setVisionLink('task', 'g1');
    _state.clearToast();
    expect(setVisionLink('task', 'g1')).toBe(false);
    expect(setVisionLink('sub', null)).toBe(false);
    expect(_state.getUndoStack()).toHaveLength(1);
    expect(_state.getToastText()).toBe('');
  });

  it('refuses a managed leaf, a branch, an unknown target and the Vision', () => {
    expect(setVisionLink('leaf', 'g1')).toBe(false);
    expect(setVisionLink('tk', 'g1')).toBe(false);
    expect(setVisionLink('cnt', 'g1')).toBe(false);
    expect(setVisionLink('work', 'g1')).toBe(false);
    expect(setVisionLink('task', 'nowhere')).toBe(false);
    expect(setVisionLink('task', 'vb')).toBe(false);
    expect(_state.getUndoStack()).toHaveLength(0);
    _state.setMapKind('vision');
    expect(setVisionLink('task', 'g1')).toBe(false);
  });
});

describe('the write is stamped and saved', () => {
  it('moves _ts on a link, on none and on a clear', () => {
    for (const value of ['g1', 'none', null]) {
      node('task')._ts = 1;
      expect(setVisionLink('task', value === null ? null : value)).toBe(true);
      expect(node('task')._ts).toBeGreaterThan(1);
    }
  });

  describe('with the real store', () => {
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
    });
    afterEach(() => _state.useRealIDB(false));

    it('survives a save and a read-back', async () => {
      setVisionLink('task', 'g1');
      await vi.waitFor(async () => {
        const saved = await loadWeekIDB('2026-20');
        expect(saved.nodes.find(n => n.id === 'task').vision).toBe('g1');
      });
    });
  });
});

describe('the anchor badge', () => {
  const badge = id => weekAnchorIcon(node(id));

  it('is worn by a task whose own link resolves', () => {
    node('task').vision = 'g1';
    expect(badge('task')).toBe('#icon-telescope');
  });

  it('is not worn by a task that only inherits, by none, by a dangling link or by a let-go target that is gone', () => {
    node('task').vision = 'g1';
    expect(badge('sub')).toBeNull();
    node('task').vision = 'none';
    expect(badge('task')).toBeNull();
    node('task').vision = 'gone';
    expect(badge('task')).toBeNull();
    node('task').vision = 'vb';
    expect(badge('task')).toBeNull();
  });

  it('is worn for a let-go or achieved target, which still resolves', () => {
    node('task').vision = 'g2';
    expect(badge('task')).toBe('#icon-telescope');
    node('task').vision = 'g3';
    expect(badge('task')).toBe('#icon-telescope');
  });

  it('waits for the vision: none while the lookup is null', () => {
    node('task').vision = 'g1';
    _setVisionLookup(null);
    expect(badge('task')).toBeNull();
  });

  it('is counted by the width measure and drawn by makeNodeGroup through the same helper', () => {
    // The stub has no text metrics, so a width cannot be compared here; what keeps
    // the label centred is that both sites read the one condition.
    const src = readFileSync(resolve(import.meta.dirname, '../zenit-week.html'), 'utf8');
    expect(src).toMatch(/visionHorizonIcon\(node\), weekAnchorIcon\(node\)\]\.filter\(Boolean\)\.length/);
    expect(src).toMatch(/const anchorIcon\s*=\s*!isCenter \? weekAnchorIcon\(node\) : null;/);
    expect(src.match(/#icon-telescope/g).length).toBeGreaterThanOrEqual(3);
  });
});

describe('the picker', () => {
  const rows = () => _state.getElement('vision-link-list').children;
  const labelOf = r => (r.textContent) || (r.children || []).map(c => c.textContent || c).join('');
  const classOf = r => r.className || '';

  it('lists areas and open intentions in tree order; let-go is out with its subtree, achieved is out but its open child stays', () => {
    const listed = visionPickerRows(sb.visionLookup()).map(r => `${r.isBranch ? 'B' : 'I'}${r.depth}:${r.node.id}`);
    expect(listed).toEqual(['B0:vb', 'I1:g1', 'I2:g1a', 'I1:g3a']);
  });

  it('filters by folded substring and keeps the area of a match', () => {
    const all = visionPickerRows(sb.visionLookup());
    expect(filterVisionPickerRows(all, 'G1A').map(r => r.node.id)).toEqual(['vb', 'g1a']);
    expect(filterVisionPickerRows(all, 'zzz')).toEqual([]);
    expect(filterVisionPickerRows(all, '  ')).toEqual(all);
  });

  it('opens with the two fixed rows, marks the current choice, and a row click writes and closes', () => {
    expect(openVisionLinkPicker('task', 5, 5)).toBe(true);
    expect(isVisionLinkPickerOpen()).toBe(true);
    // No own value yet: Operations only, no Clear row.
    expect(classOf(rows()[0])).toContain('vl-fixed');
    expect(rows()[0].textContent).toBe('Operations, no link');
    expect(rows().filter(r => classOf(r).includes('vl-fixed'))).toHaveLength(1);
    const g1 = rows().find(r => r.textContent === 'g1');
    expect(classOf(g1)).not.toContain('ctx-item-selected');
    for (const fn of g1._listeners.click) fn({ stopPropagation() {} });
    expect(node('task').vision).toBe('g1');
    expect(isVisionLinkPickerOpen()).toBe(false);
    expect(_state.getUndoStack()).toHaveLength(1);
  });

  it('marks the own choice and offers Clear, or Inherit under a linked ancestor', () => {
    node('task').vision = 'g1';
    openVisionLinkPicker('task', 5, 5);
    expect(classOf(rows().find(r => r.textContent === 'g1'))).toContain('ctx-item-selected');
    expect(rows().some(r => r.textContent === 'Clear')).toBe(true);
    expect(rows().some(r => r.textContent === 'Inherit')).toBe(false);
    node('sub').vision = 'none';
    openVisionLinkPicker('sub', 5, 5);
    expect(classOf(rows()[0])).toContain('ctx-item-selected');
    expect(rows().some(r => r.textContent === 'Inherit')).toBe(true);
    const inherit = rows().find(r => r.textContent === 'Inherit');
    for (const fn of inherit._listeners.click) fn({ stopPropagation() {} });
    expect(node('sub').vision).toBeUndefined();
  });

  it('does not open for a managed leaf or before the vision has loaded', () => {
    expect(openVisionLinkPicker('leaf', 5, 5)).toBe(false);
    _setVisionLookup(null);
    expect(openVisionLinkPicker('task', 5, 5)).toBe(false);
  });

  it('Esc closes it', () => {
    openVisionLinkPicker('task', 5, 5);
    _state.triggerKeydown({
      key: 'Escape', preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'DIV' },
      metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
    });
    expect(isVisionLinkPickerOpen()).toBe(false);
  });
});

describe('the repaint when the vision becomes ready', () => {
  // With the page showing the Vision while a week is still in memory a repaint is
  // only flagged (_mapDirty), which makes it observable without a renderer.
  const flagged = () => {
    const dirty = _state.getMapDirty();
    _state.setMapDirty(false);
    return dirty;
  };

  beforeEach(() => {
    sb.document.documentElement.dataset.view = 'vision';
    _setVisionLookup(null);
    _state.setMapDirty(false);
  });

  it('repaints once when the lookup arrives and a task carries a link', () => {
    node('task').vision = 'g1';
    setVision();
    expect(flagged()).toBe(true);
    setVision();
    expect(flagged()).toBe(false);
  });

  it('does not repaint when no task carries a link, or when only a label changed', () => {
    setVision();
    expect(flagged()).toBe(false);
    node('task').vision = 'g1';
    _setVisionLookup({ nodes: [vnode('vb', 'branch'), vnode('g1', 'activity', { label: 'renamed' }), vnode('g1a', 'activity'),
      vnode('g2', 'activity'), vnode('g2a', 'activity'), vnode('g3', 'activity'), vnode('g3a', 'activity')] });
    expect(flagged()).toBe(false);
  });

  it('repaints when an intention goes away from under a link', () => {
    node('task').vision = 'g1';
    setVision();
    flagged();
    _setVisionLookup({ nodes: [vnode('vb', 'branch')] });
    expect(flagged()).toBe(true);
  });
});

describe('the repaint while another view is in front', () => {
  // The mobile Agenda hides the canvas, so a repaint is only flagged there and
  // switchView draws the map when the user comes back.
  beforeEach(() => {
    _state.setWindowInnerWidth(400);
    _setVisionLookup(null);
    _state.setCurrentView('agenda');
    _state.setMapDirty(false);
    node('task').vision = 'g1';
  });

  it('flags the map stale when the lookup arrives, so switching back redraws it', () => {
    setVision();
    expect(_state.getMapDirty()).toBe(true);
  });

  it('flags it when an intention goes away from under a link', () => {
    setVision();
    _state.setMapDirty(false);
    _setVisionLookup({ nodes: [vnode('vb', 'branch')] });
    expect(_state.getMapDirty()).toBe(true);
  });

  it('leaves it clean when no task carries a link', () => {
    delete node('task').vision;
    setVision();
    expect(_state.getMapDirty()).toBe(false);
  });

  afterEach(() => _state.setWindowInnerWidth(1280));
});
