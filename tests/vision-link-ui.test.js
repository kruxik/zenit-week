import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state, _setVisionLookup, showContextMenu, setVisionLink, weekAnchorIcon, visionPickerRows,
  filterVisionPickerRows, openVisionLinkPicker, isVisionLinkPickerOpen, visionHasIntention,
  undo, loadWeekIDB, openDB,
  addIntentionToWeek, computeVisionShare, switchView, saveWeekIDB, saveValueIDB, loadValueIDB,
  _computeSummarySignature, renderStatsPanel, buildNameMemory, rememberedVisionLink,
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
    expect(src).toMatch(/visionHorizonIcon\(node\), visionDueIcon\(node\), weekAnchorIcon\(node\)\]\.filter\(Boolean\)\.length/);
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

  it('draws the hierarchy: an area header, intentions on a rail, a sub-intention with a guide', () => {
    openVisionLinkPicker('task', 5, 5);
    const area = rows().find(r => classOf(r).includes('vl-branch'));
    expect(classOf(area.children[0])).toContain('daily-log-branch-dot');
    const g1 = rows().find(r => r.textContent === 'g1');
    const g1a = rows().find(r => r.textContent === 'g1a');
    expect(classOf(g1)).toContain('vl-intention');
    expect(classOf(g1)).not.toContain('vl-sub');
    expect(classOf(g1a)).toContain('vl-sub');
    expect(g1.style['--vl-color']).toBeTruthy();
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

  describe('from the keyboard', () => {
    const filterEl = () => _state.getElement('vision-link-filter');
    const key = (k, target = {}) => {
      const e = { key: k, preventDefault: vi.fn(), stopPropagation: () => {}, target: { tagName: 'INPUT' }, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...target };
      for (const fn of filterEl()._listeners.keydown || []) fn(e);
      return e;
    };
    const active = () => rows().filter(r => r.classList.contains('ctx-item-active'));

    it('arrows move a highlight among the selectable rows and skip the area rows', () => {
      openVisionLinkPicker('task', 5, 5);
      // Operations, then the intentions g1, g1a, g3a (vb is a heading).
      const selectable = rows().filter(r => !classOf(r).includes('vl-branch') && classOf(r).includes('ctx-item'));
      expect(active()).toHaveLength(0);
      key('ArrowDown');
      expect(active()).toEqual([selectable[0]]);
      key('ArrowDown'); key('ArrowDown');
      expect(labelOf(active()[0])).toBe('g1a');
      key('ArrowUp');
      expect(labelOf(active()[0])).toBe('g1');
      for (let i = 0; i < 10; i++) key('ArrowDown');
      expect(active()[0]).toBe(selectable[selectable.length - 1]);
      expect(active()).toHaveLength(1);
    });

    it('Enter chooses the highlighted row', () => {
      openVisionLinkPicker('task', 5, 5);
      key('ArrowDown'); key('ArrowDown');
      const e = key('Enter');
      expect(e.preventDefault).toHaveBeenCalled();
      expect(node('task').vision).toBe('g1');
      expect(isVisionLinkPickerOpen()).toBe(false);
    });

    it('with nothing highlighted Enter chooses the one intention the filter leaves, and nothing otherwise', () => {
      openVisionLinkPicker('task', 5, 5);
      expect(key('Enter').preventDefault).not.toHaveBeenCalled();
      expect(isVisionLinkPickerOpen()).toBe(true);
      filterEl().value = 'g1a';
      for (const fn of filterEl()._listeners.input || []) fn({});
      key('Enter');
      expect(node('task').vision).toBe('g1a');
      expect(isVisionLinkPickerOpen()).toBe(false);
    });

    it('map hotkeys and arrows stay out while the picker is open', () => {
      openVisionLinkPicker('task', 5, 5);
      const e = { key: 'ArrowDown', preventDefault: vi.fn(), stopPropagation: () => {}, target: { tagName: 'INPUT' }, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
      _state.triggerKeydown(e);
      expect(e.preventDefault).not.toHaveBeenCalled();
    });
  });

  it('a map hotkey with the focus on the body (not the filter) does not switch the view', () => {
    openVisionLinkPicker('task', 5, 5);
    const before = _state.getCurrentView();
    _state.triggerKeydown({ key: 'a', preventDefault: vi.fn(), stopPropagation: () => {}, target: { tagName: 'BODY' }, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false });
    expect(_state.getCurrentView()).toBe(before);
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


// ---------------------------------------------------------------------------
// Part 2: Add to week and the Stats block (spec 5.3, 5.4).

describe('Add to week: the menu item', () => {
  const addVisible = () => visible('ctx-add-to-week');
  const onVision = async () => {
    _state.setTipsSeen({ vision: true });
    await saveValueIDB('vision', {
      nodes: [
        vnode('vb', 'branch', { label: 'Work', children: ['g1', 'g2', 'g3'] }),
        vnode('g1', 'activity', { parent: 'vb', label: 'Ship it\nsecond line' }),
        vnode('g2', 'activity', { parent: 'vb', dropped: true }),
        vnode('g3', 'activity', { parent: 'vb', achieved: true }),
      ],
      tombstones: [], crdtVersion: 1,
    });
    await switchView('vision');
  };

  beforeEach(() => _state.useRealIDB(true));
  afterEach(() => _state.useRealIDB(false));

  it('is shown on an open intention only, never on a branch, a let-go or an achieved one', async () => {
    await onVision();
    showContextMenu(10, 10, 'g1');
    expect(addVisible()).toBe(true);
    showContextMenu(10, 10, 'g2');
    expect(addVisible()).toBe(false);
    showContextMenu(10, 10, 'g3');
    expect(addVisible()).toBe(false);
    showContextMenu(10, 10, 'vb');
    expect(addVisible()).toBe(false);
  });

  it('is never shown on a week task', async () => {
    // Show it on the Vision first, so a missing hide on the week path is seen.
    await onVision();
    showContextMenu(10, 10, 'g1');
    expect(addVisible()).toBe(true);
    await switchView('mindmap');
    expect(menuFor('task')).toBe(true);
    expect(addVisible()).toBe(false);
  });
});

describe('Add to week: the action', () => {
  const WK = '2026-20';
  const seed = async (weekBranches) => {
    _state.useRealIDB(true);
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['weeks', 'misc'], 'readwrite');
      tx.objectStore('weeks').clear();
      tx.objectStore('misc').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    _state.setTipsSeen({ vision: true });
    _state.setWindowInnerWidth(1280);
    const week = { nodes: weekBranches, tombstones: [], crdtVersion: 1 };
    await saveWeekIDB(WK, structuredClone(week));
    _state.set(structuredClone(week));
    await saveValueIDB('vision', {
      nodes: [
        vnode('vb', 'branch', { label: 'Family', children: ['g1'] }),
        vnode('g1', 'activity', { parent: 'vb', label: 'Read more\nsecond line' }),
      ],
      tombstones: [], crdtVersion: 1,
    });
    await switchView('vision');
  };
  afterEach(() => _state.useRealIDB(false));

  it('lands on the Mindmap in the branch with the same folded label, linked, in one undo step', async () => {
    await seed([branch('work'), { ...branch('fam'), label: ' FAMILY ' }]);
    const visionBefore = JSON.stringify(await loadValueIDB('vision'));
    const id = await addIntentionToWeek('g1');
    expect(_state.getCurrentView()).toBe('mindmap');
    const task = node(id);
    expect(task.label).toBe('Read more');
    expect(task.parent).toBe('fam');
    expect(task.vision).toBe('g1');
    expect(_state.getUndoStack()).toHaveLength(1);
    await undo();
    expect(_state.get().nodes.some(n => n.id === id)).toBe(false);
    expect(JSON.stringify(await loadValueIDB('vision'))).toBe(visionBefore);
  });

  it('falls back to the first branch without a match', async () => {
    await seed([branch('work'), branch('me')]);
    const id = await addIntentionToWeek('g1');
    expect(node(id).parent).toBe('work');
  });

  it('writes nothing when the swap was overtaken by a switch back to the Vision', async () => {
    await seed([branch('work')]);
    const pending = addIntentionToWeek('g1');
    const back = switchView('vision');
    const id = await pending;
    await back;
    expect(id).toBeNull();
    expect(_state.get().nodes.some(n => n.vision === 'g1')).toBe(false);
    expect(_state.getUndoStack()).toHaveLength(0);
  });

  it('writes nothing when the swap was overtaken by a switch to the Agenda', async () => {
    await seed([branch('work')]);
    const pending = addIntentionToWeek('g1');
    const away = switchView('agenda');
    const id = await pending;
    await away;
    expect(id).toBeNull();
    expect(_state.get().nodes.some(n => n.vision === 'g1')).toBe(false);
    expect(_state.getUndoStack()).toHaveLength(0);
  });

  // The week rolled over behind the Vision: the swap to the Mindmap also awaits
  // the week's opening, and that gap is where the user may press a key.
  describe('the gap after a rollover swap', () => {
    const duringOpen = press => {
      const real = sb.openWeekIntoView;
      let pressed = null;
      sb.openWeekIntoView = async (wk) => { const r = await real(wk); pressed = press(); return r; };
      return { restore: () => { sb.openWeekIntoView = real; }, pressed: () => pressed };
    };

    it('writes nothing when V is pressed in the gap, and ends on the Vision', async () => {
      await seed([branch('work')]);
      _state.setWeekBehindVisionUnopened(true);
      const hook = duringOpen(() => switchView('vision'));
      let id;
      try { id = await addIntentionToWeek('g1'); } finally { hook.restore(); }
      await hook.pressed();
      expect(id).toBeNull();
      expect(_state.getMapKind()).toBe('vision');
      expect(_state.getCurrentView()).toBe('vision');
      expect(await loadWeekIDB(WK)).toMatchObject({ nodes: [expect.objectContaining({ id: 'work' })] });
      expect(_state.getUndoStack()).toHaveLength(0);
    });

    it('writes nothing when another view is chosen in the gap (the view half of the guard)', async () => {
      await seed([branch('work')]);
      _state.setWeekBehindVisionUnopened(true);
      const hook = duringOpen(() => switchView('agenda'));
      let id;
      try { id = await addIntentionToWeek('g1'); } finally { hook.restore(); }
      await hook.pressed();
      expect(id).toBeNull();
      expect(_state.getCurrentView()).toBe('agenda');
      expect(_state.get().nodes.some(n => n.vision === 'g1')).toBe(false);
      expect(_state.getUndoStack()).toHaveLength(0);
    });

    it('still writes when nothing intervenes in the gap', async () => {
      await seed([branch('work')]);
      _state.setWeekBehindVisionUnopened(true);
      const id = await addIntentionToWeek('g1');
      expect(node(id).vision).toBe('g1');
    });
  });

  it('refuses a let-go, an achieved intention, a vision branch and a week task, and stays on the Vision', async () => {
    await seed([branch('work')]);
    const v = _state.get().nodes;
    v.find(n => n.id === 'g1').dropped = true;
    expect(await addIntentionToWeek('g1')).toBeNull();
    v.find(n => n.id === 'g1').dropped = false;
    v.find(n => n.id === 'g1').achieved = true;
    expect(await addIntentionToWeek('g1')).toBeNull();
    expect(await addIntentionToWeek('vb')).toBeNull();
    expect(_state.getCurrentView()).toBe('vision');
    // A week task: the entry guard (a week in view) answers before any swap.
    await switchView('mindmap');
    expect(await addIntentionToWeek('work')).toBeNull();
    expect(_state.get().nodes.filter(n => n.type === 'activity')).toHaveLength(0);
  });

  it('persists the new task to the week store', async () => {
    await seed([branch('work')]);
    const id = await addIntentionToWeek('g1');
    const saved = await loadWeekIDB(WK);
    expect(saved.nodes.find(n => n.id === id)).toMatchObject({ label: 'Read more', vision: 'g1' });
  });

  it('reveals the new task: the view zooms onto it', async () => {
    await seed([branch('work')]);
    const before = _state.getZoom();
    await addIntentionToWeek('g1');
    await new Promise(r => setTimeout(r, 600));
    expect(_state.getZoom()).toBeGreaterThan(before);
  });

  it('the explicit link wins over a remembered name, even a remembered none', async () => {
    await seed([branch('work')]);
    await saveWeekIDB('2026-19', {
      nodes: [branch('work', ['m']), act('m', 'work', { label: 'Read more', vision: 'none' })],
      tombstones: [], crdtVersion: 1,
    });
    await buildNameMemory();
    expect(rememberedVisionLink('Read more')).toBe('none');
    const id = await addIntentionToWeek('g1');
    expect(node(id).vision).toBe('g1');
  });
});

describe('the Stats block', () => {
  const section = () => _state.getElement('stats-section-vision');
  // The element stub keeps children apart from textContent, so read the tree.
  const textOf = el => (el.textContent || '') + (el.children || []).map(textOf).join(' ');
  const closed = (id, extra = {}) => ({ done: true, doneAt: '2026-05-12T10:00:00.000Z', ...extra });
  const seedWeek = () => _state.set({
    nodes: [
      branch('work', ['a', 'b', 'c', 'd']),
      act('a', 'work', closed('a', { vision: 'g1' })),
      act('b', 'work', closed('b', { vision: 'g1', priority: 'high' })),
      act('c', 'work', closed('c')),
      act('d', 'work', { vision: 'g1' }),
    ],
    tombstones: [],
  });

  it('is part of the summary signature, so a link change refreshes the panel', () => {
    seedWeek();
    const before = _computeSummarySignature();
    node('c').vision = 'g1';
    expect(_computeSummarySignature()).not.toBe(before);
  });

  it('shares the done weight: vision against the rest, and per vision branch', () => {
    seedWeek();
    const share = computeVisionShare();
    // a = 1, b = 3 (high), c = 1 outside; d is open and counts for nothing.
    expect(share).toMatchObject({ linked: true, visionDone: 4, otherDone: 1, total: 5 });
    expect(share.branches).toEqual([{ id: 'vb', label: 'vb', done: 4 }]);
  });

  it('counts inherit-only, tick and legacy leaves and skips none links', () => {
    _state.set({
      nodes: [
        branch('work', ['p', 'q', 'n']),
        act('p', 'work', { vision: 'g1', children: ['pc'] }),
        act('pc', 'p', closed('pc')),
        act('q', 'work', { children: ['t1', 't2'] }),
        act('t1', 'q', closed('t1', { tickChild: true, tickIndex: 1, vision: 'g1' })),
        act('t2', 'q', { tickChild: true, tickIndex: 2 }),
        act('n', 'work', closed('n', { vision: 'none' })),
      ],
      tombstones: [],
    });
    expect(computeVisionShare()).toMatchObject({ linked: true, visionDone: 2, otherDone: 1, total: 3 });
  });

  it('is null while the vision has not loaded', () => {
    seedWeek();
    _setVisionLookup(null);
    expect(computeVisionShare()).toBeNull();
  });

  it('draws the block with the hand-counted share', () => {
    seedWeek();
    section().children = [];
    renderStatsPanel();
    const sec = section();
    expect(sec.hidden).toBe(false);
    const text = textOf(sec);
    expect(text).toContain('Vision and operations');
    expect(text).toContain('Vision 80%');
    expect(text).toContain('Operations 20%');
    // One row per vision branch, its share of the WHOLE done weight (4 of 5).
    const rows = [];
    const walk = el => { if ((el.className || '') === 'stats-branch-row') rows.push(el); (el.children || []).forEach(walk); };
    walk(sec);
    // The first row holds the overall bar (it wears the row's spacing, so the
    // legend under it has the gap its siblings have); then one per branch.
    expect(rows).toHaveLength(2);
    expect(textOf(rows[1])).toContain('80%');
  });

  it('is hidden without a resolving link, with a dangling link, and while the lookup is null', () => {
    seedWeek();
    ['a', 'b', 'd'].forEach(id => { delete node(id).vision; });
    renderStatsPanel();
    expect(section().hidden).toBe(true);
    expect(section().textContent).toBe('');
    node('a').vision = 'gone';
    renderStatsPanel();
    expect(section().hidden).toBe(true);
    node('a').vision = 'g1';
    _setVisionLookup(null);
    renderStatsPanel();
    expect(section().hidden).toBe(true);
  });

  it('is hidden by the empty state: a week with no task at all', () => {
    seedWeek();
    renderStatsPanel();
    expect(section().hidden).toBe(false);
    _state.set({ nodes: [branch('work')], tombstones: [] });
    renderStatsPanel();
    expect(section().hidden).toBe(true);
    expect(section().textContent).toBe('');
  });

  it('refreshes an open panel when the vision lookup changes, and only then', () => {
    seedWeek();
    const real = sb.renderStatsPanel;
    let calls = 0;
    sb.renderStatsPanel = () => { calls++; return real(); };
    try {
      _state.setStatsPanelOpen(false);
      _setVisionLookup({ nodes: [vnode('vb', 'branch', { children: ['g1'] }), vnode('g1', 'activity', { parent: 'vb' })] });
      expect(calls).toBe(0);
      _state.setStatsPanelOpen(true);
      _setVisionLookup({ nodes: [vnode('vb', 'branch', { label: 'Renamed', children: ['g1'] }), vnode('g1', 'activity', { parent: 'vb' })] });
      expect(calls).toBe(1);
      expect(textOf(section())).toContain('Renamed');
    } finally {
      sb.renderStatsPanel = real;
      _state.setStatsPanelOpen(false);
    }
  });

  it('is hidden when links exist but nothing is done yet', () => {
    seedWeek();
    ['a', 'b', 'c'].forEach(id => { node(id).done = false; });
    renderStatsPanel();
    expect(section().hidden).toBe(true);
  });
});
