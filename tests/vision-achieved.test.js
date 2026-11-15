import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  _state, openDB, saveWeekIDB, saveValueIDB, switchView, setStatus, setHorizon, showContextMenu,
  undo, validateAndRepairVision,
} from './setup.js';

// Achieved: a goal on the Vision reached. Offered only on an intention with a
// horizon (its own or inherited), exclusive with Let go, one undo step and one
// toast, then a skippable offer to add the next step beside it.

beforeEach(() => _state.setTipsSeen({ vision: true }));

const sb = _state.sandbox;
const WK = '2026-45';
const vb = (id, children = []) => ({ id, type: 'branch', branch: id, label: 'Area', children, side: 'left', _ts: 1 });
const act = (id, parent, extra = {}) => ({ id, type: 'activity', branch: 'nvb1', parent, label: id, children: [], _ts: 1, ...extra });
const node = id => _state.get().nodes.find(n => n.id === id);
const press = key => _state.triggerKeydown({
  key, preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'DIV' },
  metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
});
const nudge = () => _state.getElement('next-step-nudge');
const click = id => { for (const fn of _state.getElement(id)._listeners.click || []) fn({}); };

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
  _state.setViewLevel('full');
  _state.setWeekKey(WK);
  const week = { nodes: [vb('work')], tombstones: [], crdtVersion: 1 };
  await saveWeekIDB(WK, structuredClone(week));
  // goal (horizon year) with a sub-step that inherits it; a habit with none.
  await saveValueIDB('vision', {
    nodes: [
      vb('nvb1', ['goal', 'habit']),
      act('goal', 'nvb1', { horizon: 'year', children: ['step'] }), act('step', 'goal'),
      act('habit', 'nvb1'),
    ],
    tombstones: [], crdtVersion: 1,
  });
  _state.set(structuredClone(week));
  await switchView('vision');
  _state.clearToast();
});

afterEach(() => {
  sb.hideNextStepNudge();
  _state.useRealIDB(false);
});

describe('achieving a goal', () => {
  it('marks it achieved with a time, in one undo step and one toast', () => {
    setStatus('goal', 'achieved');
    expect(node('goal').achieved).toBe(true);
    expect(Date.parse(node('goal').achievedAt)).not.toBeNaN();
    expect(_state.getVisionUndoStack()).toHaveLength(1);
    expect(_state.getToastText()).toBe('Achieved');
  });

  it('does not cascade: the sub-steps keep their own outcome', () => {
    setStatus('goal', 'achieved');
    expect(node('step').achieved).toBeFalsy();
    expect(node('step').dropped).toBeFalsy();
  });

  it('a sub-step under a goal inherits the horizon and can be achieved', () => {
    expect(sb.canBeAchieved(node('step'))).toBe(true);
    setStatus('step', 'achieved');
    expect(node('step').achieved).toBe(true);
    expect(node('goal').achieved).toBeFalsy(); // never rolled up
  });

  it('D achieves a goal and takes it back; U takes it back too', () => {
    _state.setHoveredNode('goal');
    press('d');
    expect(node('goal').achieved).toBe(true);
    press('d');
    expect(node('goal').achieved).toBeFalsy();
    press('d');
    press('u');
    expect(node('goal').achieved).toBeFalsy();
    expect(_state.getToastText()).toBe('Taken back');
    _state.setHoveredNode(null);
  });

  it('survives the store: validateAndRepairVision keeps achieved and achievedAt', () => {
    setStatus('goal', 'achieved');
    const out = validateAndRepairVision(structuredClone(_state.get()));
    const g = out.nodes.find(n => n.id === 'goal');
    expect(g.achieved).toBe(true);
    expect(g.achievedAt).toBe(node('goal').achievedAt);
  });

  it('is refused on a week', async () => {
    await switchView('mindmap');
    _state.set({ nodes: [vb('work', ['w1']), { ...act('w1', 'work'), branch: 'work', horizon: 'year' }], tombstones: [], crdtVersion: 1 });
    setStatus('w1', 'achieved');
    expect(node('w1').achieved).toBeUndefined();
    expect(_state.getUndoStack()).toHaveLength(0);
  });
});

describe('without a horizon', () => {
  it('a habit cannot be achieved: no change, no snapshot, no toast', () => {
    setStatus('habit', 'achieved');
    expect(node('habit').achieved).toBeUndefined();
    expect(_state.getVisionUndoStack()).toHaveLength(0);
    expect(_state.getToastText()).toBe('');
  });

  it('D does nothing on it', () => {
    _state.setHoveredNode('habit');
    press('d');
    expect(node('habit').achieved).toBeUndefined();
    expect(_state.getVisionUndoStack()).toHaveLength(0);
    _state.setHoveredNode(null);
  });
});

describe('Achieved and Let go are exclusive', () => {
  it('letting go of an achieved goal clears the achievement', () => {
    setStatus('goal', 'achieved');
    setStatus('goal', 'dropped');
    expect(node('goal').dropped).toBe(true);
    expect(node('goal').achieved).toBeUndefined();
    expect(node('goal').achievedAt).toBeUndefined();
  });

  it('achieving a let-go goal clears Let go', () => {
    setStatus('goal', 'dropped');
    setStatus('goal', 'achieved');
    expect(node('goal').achieved).toBe(true);
    expect(node('goal').dropped).toBeFalsy();
    expect(node('goal').droppedAt).toBeUndefined();
  });

  it('letting go of the last sub-step does not let go of an achieved goal', () => {
    setStatus('goal', 'achieved');
    setStatus('step', 'dropped');
    expect(node('goal').dropped).toBeFalsy();
    expect(node('goal').achieved).toBe(true);
  });

  it('a stored record carrying both keeps Let go', () => {
    const out = validateAndRepairVision({
      nodes: [vb('nvb1', ['g']), act('g', 'nvb1', { horizon: 'year', dropped: true, droppedAt: 'x', achieved: true, achievedAt: 'y' })],
      tombstones: [], crdtVersion: 1,
    });
    const g = out.nodes.find(n => n.id === 'g');
    expect(g.dropped).toBe(true);
    expect(g).not.toHaveProperty('achieved');
    expect(g).not.toHaveProperty('achievedAt');
  });
});

describe('undo', () => {
  it('one undo restores the open goal', async () => {
    setStatus('goal', 'achieved');
    await undo();
    expect(node('goal').achieved).toBeFalsy();
    expect(node('goal').achievedAt).toBeUndefined();
  });

  it('undoing a Let go over an achievement brings the achievement back', async () => {
    setStatus('goal', 'achieved');
    const at = node('goal').achievedAt;
    setStatus('goal', 'dropped');
    await undo();
    expect(node('goal').achieved).toBe(true);
    expect(node('goal').achievedAt).toBe(at);
    expect(node('goal').dropped).toBeFalsy();
  });
});

describe('context menu', () => {
  const visible = id => _state.getElement(id).style.display !== 'none';

  it('a goal offers Achieved beside Let go', () => {
    showContextMenu(10, 10, 'goal');
    expect(visible('ctx-achieved')).toBe(true);
    expect(visible('ctx-dropped')).toBe(true);
  });

  it('a habit and a branch do not offer it', () => {
    showContextMenu(10, 10, 'habit');
    expect(visible('ctx-achieved')).toBe(false);
    showContextMenu(10, 10, 'nvb1');
    expect(visible('ctx-achieved')).toBe(false);
  });

  it('an achieved goal offers Take back instead, and Undone there takes the achievement back', () => {
    setStatus('goal', 'achieved');
    showContextMenu(10, 10, 'goal');
    expect(visible('ctx-achieved')).toBe(false);
    expect(visible('ctx-dropped')).toBe(false);
    expect(visible('ctx-undone')).toBe(true);
    click('ctx-undone');
    expect(node('goal').achieved).toBeFalsy();
  });

  it('the week menu never shows it', async () => {
    await switchView('mindmap');
    _state.set({ nodes: [vb('work', ['w1']), { ...act('w1', 'work'), branch: 'work' }], tombstones: [], crdtVersion: 1 });
    showContextMenu(10, 10, 'w1');
    expect(visible('ctx-achieved')).toBe(false);
  });
});

describe('the next-step offer', () => {
  it('appears after Achieved and adds a sibling under the same parent, in edit mode', () => {
    setStatus('goal', 'achieved');
    expect(nudge().classList.contains('visible')).toBe(true);
    const before = _state.get().nodes.length;
    click('next-step-nudge-add');
    expect(nudge().classList.contains('visible')).toBe(false);
    const nodes = _state.get().nodes;
    expect(nodes.length).toBe(before + 1);
    const added = nodes.find(n => !['nvb1', 'goal', 'step', 'habit'].includes(n.id));
    expect(added.parent).toBe('nvb1');
    expect(node('nvb1').children).toContain(added.id);
    expect(added._editing).toBe(true);
    expect(node('goal').achieved).toBe(true);
  });

  it('is skippable: Not now and the X add nothing', () => {
    const count = _state.get().nodes.length;
    setStatus('goal', 'achieved');
    click('next-step-nudge-skip');
    expect(nudge().classList.contains('visible')).toBe(false);
    setStatus('goal', 'unachieved');
    setStatus('goal', 'achieved');
    click('next-step-nudge-close');
    expect(nudge().classList.contains('visible')).toBe(false);
    expect(_state.get().nodes.length).toBe(count);
  });

  it('a sub-step achieved offers the next step under its own parent', () => {
    setStatus('step', 'achieved');
    click('next-step-nudge-add');
    const added = _state.get().nodes.find(n => !['nvb1', 'goal', 'step', 'habit'].includes(n.id));
    expect(added.parent).toBe('goal');
  });

  it('leaves with the Vision', async () => {
    setStatus('goal', 'achieved');
    await switchView('mindmap');
    expect(nudge().classList.contains('visible')).toBe(false);
  });

  it('is not offered when Let go or the agent writes', () => {
    setStatus('goal', 'dropped');
    expect(nudge().classList.contains('visible')).toBe(false);
  });
});
