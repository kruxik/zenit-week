import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  _state, openDB, saveWeekIDB, saveValueIDB, loadValueIDB, switchView, setStatus, undo, showContextMenu,
  emptyVisionHistory, loadVisionHistory, forgetVisionHistory, mergeRemoteVisionHistory, saveVisionHistory,
  visionReviewOrder, visionReviewPending, takeVisionSnapshot, startVisionReview, recordReviewDecision,
  pauseVisionReview, discardVisionReview, visionReviewMenuState, showNextStepNudge, commitEdit, cancelEdit,
  visionHistoryReady, deleteNode, setLanguage, mergeVisionHistory, mergeRemoteVision, finishVisionReview, focusBranch, clearBranchFocus, visionReviewCounts,
} from './setup.js';

// The walk-through (spec docs/specs/vision-review.md, 3.2 to 3.4 and 4): the
// order, one bar step per intention, six answers through the existing writes,
// pause and resume from the stored record, finish, discard. The state lives in
// the history record only.

beforeEach(() => _state.setTipsSeen({ vision: true }));

const sb = _state.sandbox;
const WK = '2026-45';
const DAY = 86400000;
const vb = (id, children = []) => ({ id, type: 'branch', branch: id, label: 'Area ' + id, children, side: 'left', _ts: 1, _posTs: 1 });
const act = (id, parent, extra = {}) => ({ id, type: 'activity', branch: parent.startsWith('nvb') ? parent : 'nvb1', parent, label: 'L ' + id, children: [], _ts: 1, ...extra });
const node = id => _state.get().nodes.find(n => n.id === id);
const press = key => _state.triggerKeydown({
  key, preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'DIV' },
  metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
});
const el = id => _state.getElement(id);
const click = target => { for (const fn of target._listeners.click || []) fn({}); };
const summaryBox = () => el('app-confirm-body').children[0];
const summaryRows = () => summaryBox().children.filter(c => c.className.includes('review-summary-row'));
const summaryHeading = () => summaryBox().children.find(c => c.className === 'review-summary-heading');
const summaryItems = () => summaryBox().children.find(c => c.className === 'review-summary-list').children.map(li => li.textContent);
const buttons = () => el('vision-review-actions').children;
const clickButton = text => click(buttons().find(b => b.textContent === text));
const settle = () => _state.settleVisionHistory();
const stored = () => loadValueIDB('vision-history');
const hist = (over = {}) => ({ ...emptyVisionHistory(), ...over });
const confirmOpen = () => !!sb.window.isAppConfirmOpen && sb.window.isAppConfirmOpen();
const ISO = (ms) => new Date(ms).toISOString();

// Area nvb1: a1 (open, with a child a1x), a2 (achieved, with an open child a2x),
// a3 (open). Area nvb2: c1 (open), c2 (let go, with a let-go child c2x).
function visionRecord() {
  return {
    nodes: [
      vb('nvb1', ['a1', 'a2', 'a3']),
      act('a1', 'nvb1', { children: ['a1x'], offX: 12, offY: 7 }), act('a1x', 'a1', { branch: 'nvb1' }),
      act('a2', 'nvb1', { achieved: true, achievedAt: ISO(Date.now() - 2 * DAY), horizon: '3m', horizonAt: ISO(Date.now() - 3 * DAY), children: ['a2x'] }),
      act('a2x', 'a2'),
      act('a3', 'nvb1'),
      vb('nvb2', ['c1', 'c2']),
      act('c1', 'nvb2', { branch: 'nvb2' }),
      act('c2', 'nvb2', { branch: 'nvb2', dropped: true, children: ['c2x'] }),
      act('c2x', 'c2', { branch: 'nvb2', dropped: true }),
    ],
    tombstones: ['gone'], crdtVersion: 1,
  };
}
const FULL_ORDER = ['a1', 'a1x', 'a2x', 'a3', 'c1'];

async function openVision(record = visionRecord()) {
  await saveValueIDB('vision', structuredClone(record));
  // A vision already in view is not read again: leave first.
  if (_state.get().nodes.some(n => n.id === 'nvb1')) await switchView('mindmap');
  await switchView('vision');
  await loadVisionHistory();
  _state.clearToast();
}

beforeEach(async () => {
  // The page reaches the confirm as a bare global; here it lives on window.
  sb.showAppConfirm = sb.window.showAppConfirm;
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
  _state.set(structuredClone(week));
});

afterEach(async () => {
  await settle();
  _state.setEditState(null);
  _state.setHoveredNode(null);
  pauseVisionReview();
  sb.hideNextStepNudge();
  if (confirmOpen()) sb.window.closeAppConfirm();
  forgetVisionHistory();
  _state.useRealIDB(false);
});

describe('the order', () => {
  it('walks open intentions depth first, branch by branch, parents before children', () => {
    expect(visionReviewOrder(visionRecord())).toEqual(FULL_ORDER);
  });

  it('skips let-go and achieved ones themselves but still walks an achieved one\'s open children', () => {
    const order = visionReviewOrder(visionRecord());
    expect(order).not.toContain('a2');
    expect(order).toContain('a2x');
    expect(order).not.toContain('c2');
    expect(order).not.toContain('c2x');
  });

  it('follows the order the branches are drawn when the record names a center', () => {
    const rec = visionRecord();
    rec.nodes.push({ id: 'ctr', type: 'center', children: ['nvb2', 'nvb1'] });
    expect(visionReviewOrder(rec)).toEqual(['c1', 'a1', 'a1x', 'a2x', 'a3']);
  });

  it('is empty for a vision with nothing open, and for no record', () => {
    expect(visionReviewOrder({ nodes: [vb('nvb1')] })).toEqual([]);
    expect(visionReviewOrder(null)).toEqual([]);
  });

  it('pending is the order minus what holds a decision', async () => {
    await openVision();
    expect(startVisionReview()).toBe(true);
    recordReviewDecision('a1', 'keep');
    expect(visionReviewPending()).toEqual(['a1x', 'a2x', 'a3', 'c1']);
  });
});

describe('starting', () => {
  it('needs the Vision in view, a loaded history and something open', async () => {
    expect(startVisionReview()).toBe(false); // a week is in view
    await openVision();
    forgetVisionHistory();
    expect(visionHistoryReady()).toBe(false);
    expect(startVisionReview()).toBe(false);
    await loadVisionHistory();
    await openVision({ nodes: [vb('nvb1')], tombstones: [], crdtVersion: 1 });
    expect(startVisionReview()).toBe(false);
  });

  it('keeps the vision as it stood first, once, and creates the walk-through', async () => {
    await openVision();
    startVisionReview();
    await settle();
    const rec = await stored();
    expect(rec.snapshots.map(s => s.kind)).toEqual(['before-first-review']);
    expect(rec.current.decisions).toEqual({});
    expect(Date.parse(rec.current.startedAt)).not.toBeNaN();
    expect(rec.current.id).toBeTruthy();
    expect(rec.lastReviewAt).toBeNull();
  });

  it('resumes a paused walk-through instead of creating another', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    const id = _state.getVisionHistory().current.id;
    pauseVisionReview();
    expect(startVisionReview()).toBe(true);
    await settle();
    const rec = await stored();
    expect(rec.current.id).toBe(id);
    expect(rec.snapshots).toHaveLength(1);
    expect(_state.getReviewStepId()).toBe('a1x');
  });

  it('shows the bar on the first intention: dot, label, position, branch focused', async () => {
    await openVision();
    startVisionReview();
    expect(_state.getReviewBarOn()).toBe(true);
    expect(el('vision-review-bar').classList.contains('visible')).toBe(true);
    expect(_state.getReviewStepId()).toBe('a1');
    const [dot, label, pos] = el('vision-review-title').children;
    expect(label.textContent).toBe('L a1');
    expect(pos.textContent).toBe('1 / 5');
    expect(dot.className).toBe('daily-log-branch-dot');
    expect(_state.getFocusedBranchId()).toBe('nvb1');
  });

  it('opens a collapsed area and any collapsed ancestor so the step is on the map, with no undo step', async () => {
    const rec = visionRecord();
    rec.nodes.find(n => n.id === 'nvb1').collapsed = true;
    rec.nodes.find(n => n.id === 'a1').collapsed = true;
    await openVision(rec);
    expect(sb.computeLayout()['a1']).toBeUndefined();
    startVisionReview();
    expect(_state.getReviewStepId()).toBe('a1');
    expect(node('nvb1').collapsed).toBeUndefined();
    expect(sb.computeLayout()['a1']).toBeTruthy();
    // The next step sits under the (still folded) a1: opened when it comes up.
    recordReviewDecision('a1', 'keep');
    expect(_state.getReviewStepId()).toBe('a1x');
    expect(node('a1').collapsed).toBeUndefined();
    expect(sb.computeLayout()['a1x']).toBeTruthy();
    expect(_state.getVisionUndoStack()).toHaveLength(0);
  });

  it('the position counts decided plus one over the walk\'s total', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    recordReviewDecision('a1x', 'keep');
    expect(el('vision-review-title').children[2].textContent).toBe('3 / 5');
  });

  it('an intention added during the walk is not walked', async () => {
    await openVision();
    startVisionReview();
    const added = act('late', 'nvb1');
    _state.get().nodes.push(added);
    _state.get().nodes.find(n => n.id === 'nvb1').children.push('late');
    expect(visionReviewPending()).not.toContain('late');
    expect(visionReviewPending()).toEqual(FULL_ORDER);
  });
});

describe('the buttons', () => {
  it('ordinary: Let go, Edit, Keep, the last one committing', async () => {
    await openVision();
    startVisionReview();
    expect(buttons().map(b => b.textContent)).toEqual(['Let go', 'Edit', 'Keep']);
    expect(buttons().map(b => b.className)).toEqual(['btn', 'btn', 'btn commit']);
    expect(_state.getReviewCommitAnswer()).toBe('keep');
    expect(el('vision-review-hint').hidden).toBe(true);
  });

  it('a due goal: Let go, Extend, Achieved, with the window said', async () => {
    const rec = visionRecord();
    Object.assign(rec.nodes.find(n => n.id === 'a1'), { horizon: '3m', horizonAt: ISO(Date.now() - 100 * DAY) });
    await openVision(rec);
    startVisionReview();
    expect(buttons().map(b => b.textContent)).toEqual(['Let go', 'Extend', 'Achieved']);
    expect(buttons()[2].className).toBe('btn commit');
    expect(el('vision-review-hint').hidden).toBe(false);
    expect(el('vision-review-hint').textContent).toBe('The 3 months have passed.');
  });

  it('a legacy This year: No horizon, Within a year, Within 3 months (committing), Let go', async () => {
    const rec = visionRecord();
    rec.nodes.find(n => n.id === 'a1').horizon = 'year';
    await openVision(rec);
    startVisionReview();
    expect(buttons().map(b => b.textContent)).toEqual(['No horizon', 'Within a year', 'Within 3 months', 'Let go']);
    expect(buttons().map(b => b.className)).toEqual(['btn', 'btn', 'btn commit', 'btn']);
    expect(el('vision-review-hint').textContent).toContain('This year');
  });

  it('says so when the intention is starving', async () => {
    await openVision();
    _state.setVisionServing({ anyLink: true, anchorWeek: WK, byId: new Map([['a1', { starving: true, direct: false, done4w: 0, rollup4w: 0, lastServedWeek: null }]]) });
    startVisionReview();
    // The node's own serving line says it; the bar's hint stays out of the way.
    expect(el('vision-review-hint').hidden).toBe(true);
    expect(el('vision-review-hint').textContent).toBe('');
  });

  it('keeps the starving hint where the node draws no serving line (while it is edited)', async () => {
    await openVision();
    _state.setVisionServing({ anyLink: true, anchorWeek: WK, byId: new Map([['a1', { starving: true, direct: false, done4w: 0, rollup4w: 0, lastServedWeek: null }]]) });
    _state.setEditState({ nodeId: 'a1' }, 'L a1');
    startVisionReview();
    expect(el('vision-review-hint').textContent).toBe('Nothing finished for it in 4 weeks.');
    _state.setEditState(null);
  });
});

describe('the answers', () => {
  it('Keep writes nothing to the vision and stores keep', async () => {
    await openVision();
    startVisionReview();
    clickButton('Keep');
    await settle();
    expect(_state.getVisionUndoStack()).toHaveLength(0);
    expect((await stored()).current.decisions).toEqual({ a1: 'keep' });
    expect(_state.getReviewStepId()).toBe('a1x');
  });

  it('Let go drops it with its cascade, as one undo step, and the subtree leaves the order', async () => {
    await openVision();
    startVisionReview();
    clickButton('Let go');
    await settle();
    expect(node('a1').dropped).toBe(true);
    expect(node('a1x').dropped).toBe(true);
    expect(_state.getVisionUndoStack()).toHaveLength(1);
    expect(_state.getToastText()).toBe('Let go');
    expect((await stored()).current.decisions).toEqual({ a1: 'letgo' });
    expect(_state.getReviewStepId()).toBe('a2x'); // a1x went with it
    expect(visionReviewPending()).toEqual(['a2x', 'a3', 'c1']);
  });

  it('Achieved on a due goal marks it, stores achieved and moves on without the next-step offer', async () => {
    const rec = visionRecord();
    Object.assign(rec.nodes.find(n => n.id === 'a1'), { horizon: '3m', horizonAt: ISO(Date.now() - 100 * DAY) });
    await openVision(rec);
    startVisionReview();
    clickButton('Achieved');
    await settle();
    expect(node('a1').achieved).toBe(true);
    expect((await stored()).current.decisions.a1).toBe('achieved');
    expect(el('next-step-nudge').classList.contains('visible')).toBe(false);
    expect(_state.getReviewStepId()).toBe('a1x');
  });

  it('Extend restamps the window and stores extend', async () => {
    const rec = visionRecord();
    Object.assign(rec.nodes.find(n => n.id === 'a1'), { horizon: '12m', horizonAt: ISO(Date.now() - 400 * DAY) });
    await openVision(rec);
    startVisionReview();
    clickButton('Extend');
    await settle();
    expect(node('a1').horizon).toBe('12m');
    expect(Date.now() - Date.parse(node('a1').horizonAt)).toBeLessThan(5000);
    expect(_state.getVisionUndoStack()).toHaveLength(1);
    expect((await stored()).current.decisions.a1).toBe('extend');
  });

  it.each([
    ['No horizon', undefined],
    ['Within a year', '12m'],
    ['Within 3 months', '3m'],
  ])('a legacy This year answered "%s" writes that horizon and stores horizon', async (text, value) => {
    const rec = visionRecord();
    rec.nodes.find(n => n.id === 'a1').horizon = 'year';
    await openVision(rec);
    startVisionReview();
    clickButton(text);
    await settle();
    expect(node('a1').horizon).toBe(value);
    if (value) expect(Date.parse(node('a1').horizonAt)).not.toBeNaN();
    else expect(node('a1').horizonAt).toBeUndefined();
    expect((await stored()).current.decisions.a1).toBe('horizon');
  });

  it('a legacy This year can also be let go from the bar', async () => {
    const rec = visionRecord();
    rec.nodes.find(n => n.id === 'a1').horizon = 'year';
    await openVision(rec);
    startVisionReview();
    clickButton('Let go');
    expect(node('a1').dropped).toBe(true);
    expect(_state.getVisionHistory().current.decisions.a1).toBe('letgo');
  });

  it('Edit opens the inline rename and is decided when the edit commits', async () => {
    await openVision();
    startVisionReview();
    clickButton('Edit');
    expect(_state.getEditState()?.nodeId).toBe('a1');
    expect(_state.getVisionHistory().current.decisions).toEqual({});
    _state.getInlineInput().value = 'Renamed';
    commitEdit();
    await settle();
    expect(node('a1').label).toBe('Renamed');
    expect(_state.getVisionHistory().current.decisions.a1).toBe('edit');
    expect(_state.getReviewStepId()).toBe('a1x');
  });

  it('Edit is decided too when the edit is cancelled', async () => {
    await openVision();
    startVisionReview();
    clickButton('Edit');
    cancelEdit();
    await settle();
    expect(_state.getVisionHistory().current.decisions.a1).toBe('edit');
    expect(node('a1').label).toBe('L a1');
  });

  it('an edit of some other node does not decide the step', async () => {
    await openVision();
    startVisionReview();
    _state.setReviewEditId('a3'); // the bar's own Edit is waiting on a3
    _state.setEditState({ nodeId: 'a1x', isNew: false, originalLabel: 'L a1x' });
    cancelEdit();
    await settle();
    expect(_state.getVisionHistory().current.decisions).toEqual({});
  });

  it('stores one decision per call and refuses what it does not know', async () => {
    await openVision();
    expect(recordReviewDecision('a1', 'keep')).toBe(false); // no walk-through yet
    startVisionReview();
    expect(recordReviewDecision('a1', 'maybe')).toBe(false);
    expect(recordReviewDecision('not a valid id!', 'keep')).toBe(false);
    expect(recordReviewDecision('a1', 'keep')).toBe(true);
  });

  it('fast decisions in a row all land', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    recordReviewDecision('a1x', 'edit');
    recordReviewDecision('a2x', 'keep');
    await settle();
    expect((await stored()).current.decisions).toEqual({ a1: 'keep', a1x: 'edit', a2x: 'keep' });
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep', a1x: 'edit', a2x: 'keep' });
  });

  it('bumps updatedAt on every decision', async () => {
    await openVision();
    startVisionReview();
    const t0 = _state.getVisionHistory().current.updatedAt;
    recordReviewDecision('a1', 'keep');
    const t1 = _state.getVisionHistory().current.updatedAt;
    recordReviewDecision('a1x', 'keep');
    expect(t1).toBeGreaterThan(t0);
    expect(_state.getVisionHistory().current.updatedAt).toBeGreaterThan(t1);
  });
});

describe('Enter', () => {
  it('answers with the committing button when nothing else owns the key', async () => {
    await openVision();
    startVisionReview();
    press('Enter');
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep' });
  });

  it('answers over a hovered node: each step puts one under a resting pointer', async () => {
    await openVision();
    startVisionReview();
    _state.setHoveredNode('a3');
    press('Enter');
    _state.setHoveredNode(null);
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep' });
  });

  it('does not while a dialog is open or the bar is down', async () => {
    await openVision();
    startVisionReview();
    sb.window.showAppConfirm({ title: 't', body: 'b', onConfirm: () => {} });
    press('Enter');
    sb.window.closeAppConfirm();
    expect(_state.getVisionHistory().current.decisions).toEqual({});
    pauseVisionReview();
    press('Enter');
    expect(_state.getVisionHistory().current.decisions).toEqual({});
  });

  it('does not under an open popover, a coachmark or the context menu', async () => {
    await openVision();
    startVisionReview();
    _state.setColorPickerBranch('nvb1');
    press('Enter');
    _state.setColorPickerBranch(null);
    _state.setCoachmarkVisible(true);
    press('Enter');
    _state.setCoachmarkVisible(false);
    el('context-menu').classList.add('visible');
    press('Enter');
    el('context-menu').classList.remove('visible');
    expect(_state.getVisionHistory().current.decisions).toEqual({});
    press('Enter');
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep' });
  });

  it('does not with a modifier held or on a focused button', async () => {
    await openVision();
    startVisionReview();
    const send = (target, mods) => _state.triggerKeydown({
      key: 'Enter', preventDefault: () => {}, stopPropagation: () => {}, target,
      metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods,
    });
    send({ tagName: 'DIV' }, { shiftKey: true });
    send({ tagName: 'DIV' }, { altKey: true });
    send({ tagName: 'BUTTON' }, {});
    send({ tagName: 'SELECT' }, {});
    expect(_state.getVisionHistory().current.decisions).toEqual({});
  });

  it('does not while typing', async () => {
    await openVision();
    startVisionReview();
    _state.triggerKeydown({
      key: 'Enter', preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'INPUT' },
      metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
    });
    expect(_state.getVisionHistory().current.decisions).toEqual({});
  });
});

describe('pausing and resuming', () => {
  it('Esc pauses: the bar goes with the focus the walk set, the walk-through stays', async () => {
    await openVision();
    startVisionReview();
    expect(_state.getFocusedBranchId()).toBe('nvb1');
    press('Escape');
    expect(_state.getReviewBarOn()).toBe(false);
    expect(el('vision-review-bar').classList.contains('visible')).toBe(false);
    expect(_state.getVisionHistory().current).not.toBeNull();
    expect(_state.getFocusedBranchId()).toBeNull();
  });

  it('pausing fits the map, and does so after the user cleared the focus mid-walk', async () => {
    await openVision();
    startVisionReview();
    _state.setPan(-9999, 8888);
    pauseVisionReview();
    expect(_state.getPan()).not.toEqual({ x: -9999, y: 8888 });
    startVisionReview();
    clearBranchFocus();
    _state.setPan(-9999, 8888);
    pauseVisionReview();
    expect(_state.getPan()).not.toEqual({ x: -9999, y: 8888 });
  });

  it('the bar yields the banner slot to an update hint and gives it back when it goes', async () => {
    _state.owePendingReload();
    _state.maybeShowUpdateBanner();
    expect(el('update-banner').classList.contains('visible')).toBe(true);
    await openVision();
    startVisionReview();
    expect(el('update-banner').classList.contains('visible')).toBe(false);
    _state.maybeShowUpdateBanner();
    expect(el('update-banner').classList.contains('visible')).toBe(false);
    pauseVisionReview();
    expect(el('update-banner').classList.contains('visible')).toBe(true);
    _state.resetPendingReload();
  });

  it('the X clears the focus too, and a focus the user set first goes the same way', async () => {
    await openVision();
    focusBranch('nvb1');
    startVisionReview();
    click(el('vision-review-close'));
    expect(_state.getFocusedBranchId()).toBeNull();
    expect(_state.getVisionHistory().current).not.toBeNull();
  });

  it('the X pauses', async () => {
    await openVision();
    startVisionReview();
    click(el('vision-review-close'));
    expect(_state.getReviewBarOn()).toBe(false);
    expect(_state.getVisionHistory().current).not.toBeNull();
  });

  it('leaving the Vision pauses, and coming back does not bring the bar back', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    await switchView('mindmap');
    expect(_state.getReviewBarOn()).toBe(false);
    expect(el('vision-review-bar').classList.contains('visible')).toBe(false);
    await switchView('vision');
    expect(_state.getReviewBarOn()).toBe(false);
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep' });
  });

  it('a reload keeps it: read back from the stored record, resumed only by the menu', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    recordReviewDecision('a1x', 'edit');
    await settle();
    pauseVisionReview();
    forgetVisionHistory();
    await loadVisionHistory();
    expect(_state.getReviewBarOn()).toBe(false);
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep', a1x: 'edit' });
    expect(startVisionReview()).toBe(true);
    expect(_state.getReviewStepId()).toBe('a2x');
    expect(el('vision-review-title').children[2].textContent).toBe('3 / 5');
  });
});

describe('finishing', () => {
  async function walkAll(answers = {}) {
    for (const id of FULL_ORDER) {
      if (!_state.getVisionHistory().current) break;
      recordReviewDecision(id, answers[id] || 'keep');
    }
    await settle();
  }

  it('writes one snapshot, sets lastReviewAt, clears current and the focus, and says what was done', async () => {
    await openVision();
    startVisionReview();
    await walkAll({ a1x: 'edit', c1: 'letgo' });
    const rec = await stored();
    expect(rec.current).toBeNull();
    expect(rec.snapshots.map(s => s.kind)).toEqual(['before-first-review', 'review']);
    expect(rec.snapshots[1].counts).toEqual({ kept: 3, edited: 1, letGo: 1, achieved: 0, extended: 0, horizons: 0 });
    expect(rec.lastReviewAt).toBe(rec.snapshots[1].at);
    expect(_state.getFocusedBranchId()).toBeNull();
    expect(_state.getReviewBarOn()).toBe(false);
    expect(el('vision-review-bar').classList.contains('visible')).toBe(false);
    expect(confirmOpen()).toBe(true);
    const summary = summaryRows().map(r => r.children.map(c => c.textContent));
    expect(summary).toEqual([['Kept', '3'], ['Edited', '1'], ['Let go', '1'], ['Achieved', '0']]);
    expect(summaryRows()[3].className).toContain('review-summary-zero');
    expect(JSON.stringify(summary)).not.toContain('Extended');
    expect(el('app-confirm-cancel').hidden).toBe(true);
    expect(el('app-confirm-ok').textContent).toBe('Done');
  });

  it('lists the goals achieved since the previous review, every label as text', async () => {
    const rec = visionRecord();
    rec.nodes.push(act('old', 'nvb1', { achieved: true, achievedAt: ISO(Date.now() - 40 * DAY), label: 'Long ago' }));
    rec.nodes.find(n => n.id === 'nvb1').children.push('old');
    rec.nodes.push(act('new', 'nvb1', { achieved: true, achievedAt: ISO(Date.now() - 1 * DAY), label: '<b>Fresh</b>' }));
    rec.nodes.find(n => n.id === 'nvb1').children.push('new');
    await openVision(rec);
    await saveVisionHistory(hist({ lastReviewAt: ISO(Date.now() - 30 * DAY) }));
    startVisionReview();
    await walkAll();
    expect(summaryHeading().textContent).toBe('Goals achieved since the last review');
    const items = summaryItems();
    expect(items).toContain('<b>Fresh</b>');
    expect(items).toContain('L a2'); // two days ago
    expect(items).not.toContain('Long ago');
  });

  it('the first review lists every achieved goal', async () => {
    const rec = visionRecord();
    rec.nodes.push(act('old', 'nvb1', { achieved: true, achievedAt: ISO(Date.now() - 400 * DAY), label: 'Long ago' }));
    rec.nodes.find(n => n.id === 'nvb1').children.push('old');
    await openVision(rec);
    startVisionReview();
    await walkAll();
    expect(summaryItems()).toContain('Long ago');
  });

  it('a second review keeps no before-first snapshot and adds one of its own', async () => {
    await openVision();
    startVisionReview();
    await walkAll();
    sb.window.closeAppConfirm();
    startVisionReview();
    await walkAll();
    const rec = await stored();
    expect(rec.snapshots.map(s => s.kind)).toEqual(['before-first-review', 'review', 'review']);
  });

  it('a decision that arrives while the walk is paused finishes it all the same', async () => {
    await openVision();
    startVisionReview();
    pauseVisionReview();
    for (const id of FULL_ORDER) recordReviewDecision(id, 'keep');
    await settle();
    expect((await stored()).current).toBeNull();
    expect((await stored()).snapshots).toHaveLength(2);
  });
});

describe('the snapshot', () => {
  it('holds the nodes with positions, no stamps or tombstones, the palettes, counts and an empty extra', async () => {
    await openVision();
    _state.getBranchColors().nvb1 = { main: '#f24e1e' };
    _state.getBranchColors().nvb2 = { main: '#a259ff' };
    const snap = takeVisionSnapshot('review', { kept: 2 });
    expect(snap.id).toBeTruthy();
    expect(Date.parse(snap.at)).not.toBeNaN();
    expect(snap.kind).toBe('review');
    expect(snap.counts).toEqual({ kept: 2 });
    expect(snap.extra).toEqual({});
    const a1 = snap.vision.find(n => n.id === 'a1');
    expect(a1.offX).toBe(12);
    expect(a1.offY).toBe(7);
    for (const n of snap.vision) {
      expect(n._ts).toBeUndefined();
      expect(n._posTs).toBeUndefined();
    }
    expect(snap).not.toHaveProperty('tombstones');
    expect(Object.keys(snap.colors).sort()).toEqual(['nvb1', 'nvb2']);
    expect(snap.colors.nvb1.main).toBeTruthy();
  });

  it('is not part of the live record: changing the vision later leaves it as it was', async () => {
    await openVision();
    const snap = takeVisionSnapshot('before-first-review');
    expect(snap.counts).toEqual({});
    node('a1').label = 'changed';
    expect(snap.vision.find(n => n.id === 'a1').label).toBe('L a1');
  });

  it('is appended to the working copy it is given, and to nothing else', async () => {
    await openVision();
    const draft = emptyVisionHistory();
    const snap = takeVisionSnapshot('review', {}, draft);
    expect(draft.snapshots).toEqual([snap]);
    expect(_state.getVisionHistory().snapshots).toEqual([]);
  });
});

describe('discarding', () => {
  it('clears the walk-through, writes no snapshot and leaves lastReviewAt', async () => {
    await openVision();
    await saveVisionHistory(hist({ lastReviewAt: ISO(Date.now() - 10 * DAY) }));
    startVisionReview();
    recordReviewDecision('a1', 'letgo');
    await settle();
    const before = await stored();
    expect(discardVisionReview()).toBe(true);
    await settle();
    const rec = await stored();
    expect(rec.current).toBeNull();
    expect(rec.lastReviewAt).toBe(before.lastReviewAt);
    expect(rec.snapshots).toEqual(before.snapshots);
    expect(_state.getReviewBarOn()).toBe(false);
    expect(confirmOpen()).toBe(false);
  });

  it('is asked for through the dangerous confirm, from the center menu', async () => {
    await openVision();
    startVisionReview();
    pauseVisionReview();
    showContextMenu(10, 10, 'center');
    expect(el('ctx-vision-review-discard').style.display).toBe('');
    click(el('ctx-vision-review-discard'));
    expect(confirmOpen()).toBe(true);
    expect(el('app-confirm-ok').classList.contains('danger')).toBe(true);
    expect(_state.getVisionHistory().current).not.toBeNull();
    click(el('app-confirm-ok'));
    await settle();
    expect(_state.getVisionHistory().current).toBeNull();
  });
});

describe('the center menu', () => {
  const shown = id => el(id).style.display === '';

  it('offers the review on the Vision, hidden with nothing open or no history yet', async () => {
    await openVision();
    expect(visionReviewMenuState()).toEqual({ start: true, resume: false, discard: false });
    showContextMenu(10, 10, 'center');
    expect(shown('ctx-vision-review')).toBe(true);
    expect(shown('ctx-vision-review-discard')).toBe(false);
    expect(el('ctx-vision-review-label').textContent).toBe('Review the vision');
    expect(el('context-menu').classList.contains('visible')).toBe(true);
    forgetVisionHistory();
    expect(visionReviewMenuState().start).toBe(false);
    await loadVisionHistory();
    await openVision({ nodes: [vb('nvb1')], tombstones: [], crdtVersion: 1 });
    expect(visionReviewMenuState().start).toBe(false);
  });

  it('offers Continue and Discard while a walk-through exists', async () => {
    await openVision();
    startVisionReview();
    pauseVisionReview();
    expect(visionReviewMenuState()).toEqual({ start: true, resume: true, discard: true });
    showContextMenu(10, 10, 'center');
    expect(el('ctx-vision-review-label').textContent).toBe('Continue the review');
    expect(shown('ctx-vision-review-discard')).toBe(true);
  });

  it('starts from its item', async () => {
    await openVision();
    showContextMenu(10, 10, 'center');
    click(el('ctx-vision-review'));
    expect(_state.getReviewBarOn()).toBe(true);
  });

  it('is not on a week\'s center', async () => {
    _state.setMapKind('week');
    showContextMenu(10, 10, 'center');
    expect(shown('ctx-vision-review')).toBe(false);
    expect(shown('ctx-vision-review-discard')).toBe(false);
  });
});

describe('undo and the rest of the app', () => {
  it('undoing a writing decision reverts the vision edit; the decision stays and the walk does not step back', async () => {
    await openVision();
    startVisionReview();
    clickButton('Let go');
    expect(_state.getReviewStepId()).toBe('a2x');
    await undo();
    expect(node('a1').dropped).toBeFalsy();
    expect(_state.getVisionHistory().current.decisions.a1).toBe('letgo');
    expect(visionReviewPending()).not.toContain('a1');
    expect(_state.getReviewStepId()).toBe('a2x');
  });

  it('walk state is in no undo snapshot', async () => {
    await openVision();
    startVisionReview();
    clickButton('Let go');
    for (const snap of _state.getVisionUndoStack()) {
      expect(snap).not.toContain('decisions');
      expect(snap).not.toContain('startedAt');
      expect(snap).not.toContain('snapshots');
    }
    expect(_state.getUndoStack().length).toBe(0);
  });

  it('shows no next-step offer during a walk-through, and does again once paused', async () => {
    await openVision();
    startVisionReview();
    showNextStepNudge('a1');
    expect(el('next-step-nudge').classList.contains('visible')).toBe(false);
    pauseVisionReview();
    showNextStepNudge('a1');
    expect(el('next-step-nudge').classList.contains('visible')).toBe(true);
  });
});

describe('the bar follows the stored state', () => {
  const peer = (over) => hist(over);

  it('a review finished elsewhere hides the bar and shows no dialog here', async () => {
    await openVision();
    startVisionReview();
    const cur = _state.getVisionHistory().current;
    await mergeRemoteVisionHistory(peer({
      lastReviewAt: ISO(Date.now() + 5000),
      snapshots: [{ id: 'remote', at: ISO(Date.now() + 5000), kind: 'review', vision: [vb('nvb1')], colors: {}, counts: {}, extra: {} }],
      current: null,
    }));
    expect(cur.id).toBeTruthy();
    expect(_state.getVisionHistory().current).toBeNull();
    expect(_state.getReviewBarOn()).toBe(false);
    expect(el('vision-review-bar').classList.contains('visible')).toBe(false);
    expect(confirmOpen()).toBe(false);
    expect(_state.getFocusedBranchId()).toBeNull();
  });

  it('a review advanced elsewhere moves the bar', async () => {
    await openVision();
    startVisionReview();
    const cur = _state.getVisionHistory().current;
    await mergeRemoteVisionHistory(peer({
      current: { ...cur, updatedAt: cur.updatedAt + 10, decisions: { a1: 'keep', a1x: 'keep' } },
    }));
    expect(_state.getReviewBarOn()).toBe(true);
    expect(_state.getReviewStepId()).toBe('a2x');
    expect(el('vision-review-title').children[2].textContent).toBe('3 / 5');
  });

  it('a paused review stays paused when a merge arrives', async () => {
    await openVision();
    startVisionReview();
    pauseVisionReview();
    const cur = _state.getVisionHistory().current;
    await mergeRemoteVisionHistory(peer({ current: { ...cur, updatedAt: cur.updatedAt + 10, decisions: { a1: 'keep' } } }));
    expect(_state.getReviewBarOn()).toBe(false);
  });
});

describe('the history is the one place the walk lives', () => {
  it('nothing about a walk is written into the vision record', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    await settle();
    const vision = await loadValueIDB('vision');
    expect(JSON.stringify(vision)).not.toContain('decisions');
  });
});


describe('review findings', () => {
  it('a decision saved while a merge brought in a snapshot keeps that snapshot', async () => {
    await openVision();
    startVisionReview();
    await settle();
    const far = { id: 'far', at: ISO(Date.now() - 400 * DAY), kind: 'review', vision: [], colors: {}, counts: {}, extra: {} };
    const merging = mergeRemoteVisionHistory(hist({ snapshots: [far] }));
    recordReviewDecision('a1', 'keep');
    await merging;
    await settle();
    const rec = await stored();
    expect(rec.snapshots.map(s => s.id)).toContain('far');
    expect(rec.current.decisions).toEqual({ a1: 'keep' });
    expect(_state.getVisionHistory().snapshots.map(s => s.id)).toContain('far');
  });

  it('a discard holds against a peer tab whose memory still has the walk', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    await settle();
    const stale = structuredClone(_state.getVisionHistory());
    discardVisionReview();
    await settle();
    expect((await stored()).current).toBeNull();
    // The other tab: its copy in memory still holds the walk, the disk does not.
    _state.setVisionHistory(stale);
    await mergeRemoteVisionHistory(await stored());
    await settle();
    expect(_state.getVisionHistory().current).toBeNull();
    expect((await stored()).current).toBeNull();
  });

  it('starting takes the offers off the banner slot', async () => {
    await openVision();
    const nudge = el('playground-nudge');
    nudge.classList.add('visible');
    showNextStepNudge('a3');
    startVisionReview();
    expect(el('vision-review-bar').classList.contains('visible')).toBe(true);
    expect(nudge.classList.contains('visible')).toBe(false);
    expect(el('next-step-nudge').classList.contains('visible')).toBe(false);
  });

  it('an intention deleted under the bar moves the walk on and is not counted', async () => {
    await openVision();
    startVisionReview();
    expect(_state.getReviewStepId()).toBe('a1');
    deleteNode('a1');
    expect(_state.getReviewStepId()).not.toBe('a1');
    expect(_state.getVisionHistory().current.decisions.a1).toBeUndefined();
  });

  it('a lone remaining intention deleted under the bar finishes the walk', async () => {
    await openVision({ nodes: [vb('nvb1', ['a3']), act('a3', 'nvb1')], tombstones: [], crdtVersion: 1 });
    startVisionReview();
    deleteNode('a3');
    await settle();
    expect(_state.getVisionHistory().current).toBeNull();
  });
});

describe('review findings, round two', () => {
  it('a discard on one device holds when a copy that still has the walk is merged, in both orders', async () => {
    await openVision();
    startVisionReview();
    const withWalk = structuredClone(_state.getVisionHistory());
    discardVisionReview();
    await settle();
    const discarded = await stored();
    expect(discarded.current).toBeNull();
    expect(discarded.discarded).toEqual([withWalk.current.id]);
    expect(mergeVisionHistory(discarded, withWalk).current).toBeNull();
    expect(mergeVisionHistory(withWalk, discarded).current).toBeNull();
    // A later walk is a different id and is kept.
    const later = { ...withWalk, current: { ...withWalk.current, id: 'later-walk', updatedAt: withWalk.current.updatedAt + 5 } };
    expect(mergeVisionHistory(discarded, later).current.id).toBe('later-walk');
  });

  it('a resume in the same session does not walk what was added since', async () => {
    await openVision();
    startVisionReview();
    const total = () => Number(/\/ (\d+)/.exec(el('vision-review-title').children[2].textContent)[1]);
    const before = total();
    _state.get().nodes.push(act('late', 'nvb1'));
    _state.get().nodes.find(n => n.id === 'nvb1').children.push('late');
    pauseVisionReview();
    startVisionReview();
    expect(visionReviewPending()).not.toContain('late');
    expect(total()).toBe(before);
  });

  it('an undo of an add redraws the bar and moves it off the vanished intention', async () => {
    await openVision();
    startVisionReview();
    await undo(); // nothing to undo: harmless
    const title = () => el('vision-review-title').children[2].textContent;
    expect(title()).toBe('1 / 5');
    clickButton('Let go');
    expect(title()).toBe('2 / 4');
    await undo();
    expect(title()).toBe('2 / 5');
  });

  it('a language switch redraws the bar in the new language', async () => {
    await openVision();
    startVisionReview();
    expect(buttons().map(b => b.textContent)).toContain('Keep');
    setLanguage('cs');
    expect(buttons().map(b => b.textContent)).toContain('Platí');
    setLanguage('en');
  });

  it('a wipe of the history hides the bar', async () => {
    await openVision();
    startVisionReview();
    forgetVisionHistory();
    expect(el('vision-review-bar').classList.contains('visible')).toBe(false);
  });
});

describe('an outcome given to the step\'s intention outside the bar', () => {
  const decisions = () => _state.getVisionHistory().current.decisions;
  // The center menu tests above leave the menu's stub open, which owns Enter.
  beforeEach(() => el('context-menu').classList.remove('visible'));

  it('let go through the node\'s menu: the walk stores let go and moves on, once', async () => {
    await openVision();
    startVisionReview();
    expect(_state.getReviewStepId()).toBe('a1');
    setStatus('a1', 'dropped');
    expect(decisions()).toEqual({ a1: 'letgo' });
    // a1x went with it by cascade: skipped, no decision of its own.
    expect(_state.getReviewStepId()).toBe('a2x');
  });

  it('achieved by the hotkey: the walk stores achieved and moves on', async () => {
    const rec = visionRecord();
    Object.assign(rec.nodes.find(n => n.id === 'a1'), { horizon: '12m', horizonAt: ISO(Date.now() - DAY) });
    await openVision(rec);
    startVisionReview();
    _state.setHoveredNode('a1');
    press('d');
    _state.setHoveredNode(null);
    expect(node('a1').achieved).toBe(true);
    expect(decisions()).toEqual({ a1: 'achieved' });
    expect(_state.getReviewStepId()).toBe('a1x');
  });

  it('let go by the X hotkey is the same answer', async () => {
    await openVision();
    startVisionReview();
    _state.setHoveredNode('a1');
    press('x');
    _state.setHoveredNode(null);
    expect(decisions()).toEqual({ a1: 'letgo' });
    expect(_state.getReviewStepId()).toBe('a2x');
  });

  it('a parent let go while the bar is on its child: the child is skipped with no decision of its own', async () => {
    await openVision();
    startVisionReview();
    recordReviewDecision('a1', 'keep');
    expect(_state.getReviewStepId()).toBe('a1x');
    setStatus('a1', 'dropped');
    expect(node('a1x').dropped).toBe(true);
    expect(decisions()).toEqual({ a1: 'keep' });
    expect(_state.getReviewStepId()).toBe('a2x');
  });

  it('the bar\'s own Let go writes and stores once: one step, no second toast', async () => {
    await openVision();
    startVisionReview();
    _state.clearToast();
    clickButton('Let go');
    expect(decisions()).toEqual({ a1: 'letgo' });
    expect(_state.getReviewStepId()).toBe('a2x');
    expect(visionReviewPending()).toEqual(['a2x', 'a3', 'c1']);
  });

  it('a vision merge that lets the step\'s intention go counts as that answer', async () => {
    await openVision();
    startVisionReview();
    const remote = structuredClone(_state.get());
    Object.assign(remote.nodes.find(n => n.id === 'a1'), { dropped: true, droppedAt: ISO(Date.now()), _ts: Date.now() + 5000 });
    await mergeRemoteVision(remote);
    expect(decisions()).toEqual({ a1: 'letgo' });
    expect(_state.getReviewStepId()).not.toBe('a1');
  });

  it('a vision merge that deletes the step\'s intention moves on and stores nothing for it', async () => {
    await openVision();
    startVisionReview();
    const remote = structuredClone(_state.get());
    remote.nodes = remote.nodes.filter(n => n.id !== 'a1');
    remote.nodes.find(n => n.id === 'nvb1').children = ['a2', 'a3'];
    remote.tombstones = [...remote.tombstones, 'a1'];
    await mergeRemoteVision(remote);
    expect(node('a1')).toBeUndefined();
    expect(decisions()).toEqual({});
    expect(_state.getReviewStepId()).not.toBe('a1');
  });

  it('undo of an outside let go re-opens the node but the stored answer stays', async () => {
    await openVision();
    startVisionReview();
    setStatus('a1', 'dropped');
    await undo();
    expect(node('a1').dropped).toBeFalsy();
    expect(decisions()).toEqual({ a1: 'letgo' });
    expect(visionReviewPending()).not.toContain('a1');
  });

  it('the closing counts match a walk with an outside let go', async () => {
    await openVision();
    startVisionReview();
    setStatus('a1', 'dropped');
    for (let i = 0; i < 8 && _state.getReviewBarOn(); i++) press('Enter');
    await settle();
    const snap = (await stored()).snapshots.find(x => x.kind === 'review');
    expect(snap).toBeTruthy();
    expect(snap.counts).toMatchObject({ letGo: 1, kept: 3, achieved: 0 });
    expect((await stored()).current).toBeNull();
  });
});

describe('a held Enter', () => {
  beforeEach(() => el('context-menu').classList.remove('visible'));
  it('answers one intention, not one per repeat event', async () => {
    await openVision();
    startVisionReview();
    const ev = repeat => ({
      key: 'Enter', repeat, preventDefault: () => {}, stopPropagation: () => {}, target: { tagName: 'DIV' },
      metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
    });
    _state.triggerKeydown(ev(false));
    _state.triggerKeydown(ev(true));
    _state.triggerKeydown(ev(true));
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'keep' });
  });
});

describe('review findings, round three', () => {
  beforeEach(() => el('context-menu').classList.remove('visible'));

  it('the bar\'s own Let go writes once: one undo step, one toast, one history write', async () => {
    await openVision();
    startVisionReview();
    _state.clearToast();
    const real = sb.putVisionHistory;
    let writes = 0;
    sb.putVisionHistory = (...a) => { writes++; return real(...a); };
    try { clickButton('Let go'); } finally { sb.putVisionHistory = real; }
    await settle();
    expect(writes).toBe(1);
    expect(_state.getVisionUndoStack()).toHaveLength(1);
    expect(_state.getToastText()).toBe('Let go');
    expect(_state.getVisionHistory().current.decisions).toEqual({ a1: 'letgo' });
  });

  it('Achieved outside the bar on the last pending step finishes the walk with no next-step offer', async () => {
    const rec = { nodes: [vb('nvb1', ['a1']), act('a1', 'nvb1', { horizon: '12m', horizonAt: ISO(Date.now() - DAY) })], tombstones: [], crdtVersion: 1 };
    await openVision(rec);
    startVisionReview();
    sb.hideNextStepNudge();
    _state.setHoveredNode('a1');
    press('d');
    _state.setHoveredNode(null);
    expect(node('a1').achieved).toBe(true);
    expect(confirmOpen()).toBe(true);
    expect(el('next-step-nudge').classList.contains('visible')).toBe(false);
  });

  it('Discard is not offered while the bar is up, only while paused', async () => {
    await openVision();
    startVisionReview();
    expect(visionReviewMenuState().discard).toBe(false);
    pauseVisionReview();
    expect(visionReviewMenuState().discard).toBe(true);
  });

  it('a held Enter does not run on into the closing dialog', async () => {
    const rec = { nodes: [vb('nvb1', ['a1']), act('a1', 'nvb1')], tombstones: [], crdtVersion: 1 };
    await openVision(rec);
    startVisionReview();
    const prevented = [];
    const ev = repeat => ({
      key: 'Enter', repeat, preventDefault: () => prevented.push(repeat), stopPropagation: () => {}, target: { tagName: 'BUTTON' },
      metaKey: false, ctrlKey: false, altKey: false, shiftKey: false,
    });
    _state.triggerKeydown({ ...ev(false), target: { tagName: 'DIV' } });
    expect(confirmOpen()).toBe(true);
    prevented.length = 0;
    _state.triggerKeydown(ev(true));
    expect(prevented).toEqual([true]);
  });
});

describe('the closing summary counts the last decision', () => {
  const rec = nodes => ({ nodes: [vb('nvb1', nodes.map(n => n.id)), ...nodes], tombstones: [], crdtVersion: 1 });

  it('a Keep that was let go or achieved from the menu afterwards counts as that', () => {
    const record = rec([act('k', 'nvb1', { dropped: true }), act('m', 'nvb1', { achieved: true }), act('o', 'nvb1')]);
    const counts = visionReviewCounts({ k: 'keep', m: 'edit', o: 'keep' }, record);
    expect(counts).toMatchObject({ kept: 1, edited: 0, letGo: 1, achieved: 1 });
  });

  it('a child a parent let go cascaded over keeps its own answer', () => {
    const record = rec([act('p', 'nvb1', { dropped: true, children: ['c'] }), act('c', 'p', { dropped: true })]);
    expect(visionReviewCounts({ p: 'keep', c: 'keep' }, record)).toMatchObject({ kept: 1, letGo: 1 });
  });

  it('without a record the stored words are counted as they are', () => {
    expect(visionReviewCounts({ a: 'keep', b: 'letgo' })).toMatchObject({ kept: 1, letGo: 1 });
  });
});

describe('the bar X', () => {
  it('calls pauseVisionReview with no argument, never the click event', () => {
    const src = readFileSync(resolve(import.meta.dirname, '../zenit-week.html'), 'utf8');
    expect(src).not.toMatch(/'vision-review-close'\)\.addEventListener\('click', pauseVisionReview\)/);
    expect(src).toMatch(/'vision-review-close'\)\.addEventListener\('click', \(\) => pauseVisionReview\(\)\)/);
    expect(src.match(/^\s*#vision-review-bar \{/gm)).toHaveLength(1);
  });
});
