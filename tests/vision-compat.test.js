import { describe, it, expect, beforeEach } from 'vitest';
import {
  _state,
  mergeWeekData,
  stripVisionNode,
  validateAndRepairVision,
  loadVision,
  saveVision,
  effectiveHorizon,
  visionHorizonIcon,
  horizonFilterMatchSet,
  projectIntention,
} from './setup.js';

// Forward compatibility of the vision record (vision-review spec 2.6).
// C1 reproduces, against a frozen copy of the first build's rules, how an older
// device wipes what a newer one wrote. C2 pins the rule that replaces it: a
// vision node keeps what this build does not know and sheds only the week's
// machinery.

const branch = (id, extra = {}) => ({
  id, type: 'branch', branch: id, label: 'Area ' + id, children: [], side: 'right', _ts: 1, ...extra,
});
const intention = (id, parent, br, extra = {}) => ({
  id, type: 'activity', branch: br, parent, label: 'Intention ' + id, children: [], _ts: 1, ...extra,
});
const record = (nodes, extra = {}) => ({ nodes, tombstones: [], crdtVersion: 1, savedAt: 1000, ...extra });
const link = (nodes) => {
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const n of nodes) if (n.parent && byId.has(n.parent)) byId.get(n.parent).children.push(n.id);
  return nodes;
};
const find = (rec, id) => rec.nodes.find(n => n.id === id);

// ---- FROZEN COPY of the first build's stripping rules. Do not update. -------
// This is what a device still running that build does to a vision node on load
// and save: an allow-list of fields, a three-value horizon, and no `_ts` bump.
const OLD_BUILD_FIELDS = new Set([
  'id', 'type', 'branch', 'label', 'parent', 'children',
  'priority', 'comments', 'dropped', 'droppedAt', 'achieved', 'achievedAt', 'horizon', 'collapsed',
  'offX', 'offY', 'side', '_ts', '_posTs', '_editing',
]);
const OLD_BUILD_HORIZONS = new Set(['year', 'years', 'someday']);
function oldBuildStripNode(n) {
  for (const k of Object.keys(n)) if (!OLD_BUILD_FIELDS.has(k)) delete n[k];
  if (n.horizon !== undefined && !OLD_BUILD_HORIZONS.has(n.horizon)) delete n.horizon;
  return n;
}
// ---------------------------------------------------------------------------

describe('C1: the loss under the first build\'s rules', () => {
  it('an older device wipes a newer horizon, its stamp and an unknown field, and wins the merge tie', () => {
    const written = record(link([branch('vb1'),
      intention('i1', 'vb1', 'vb1', { _ts: 100, horizon: '3m', horizonAt: '2026-11-01T00:00:00.000Z', futureField: 'x' })]));

    // Device B loads and saves the record with the old rules, without a stamp.
    const onB = structuredClone(written);
    onB.nodes.forEach(oldBuildStripNode);
    const onBNode = find(onB, 'i1');
    expect(onBNode._ts).toBe(100);
    expect(onBNode).not.toHaveProperty('horizon');

    // It syncs back: device A merges B's copy as the remote side, a _ts tie.
    const merged = mergeWeekData(structuredClone(written), onB, 'vision');
    const node = find(merged, 'i1');
    expect(node).not.toHaveProperty('horizon');
    expect(node).not.toHaveProperty('horizonAt');
    expect(node).not.toHaveProperty('futureField');
    expect(node.label).toBe('Intention i1');
  });
});

const VISION_WEEK_ONLY_FIELDS = _state.getVisionWeekOnlyFields();

describe('C2: a vision node keeps what this build does not know', () => {
  const unknown = { horizon: '3m', horizonAt: '2026-11-01T00:00:00.000Z', futureField: { a: 1 } };
  const rec = () => record(link([branch('vb1'), intention('i1', 'vb1', 'vb1', { _ts: 100, ...unknown })]));

  it('survives validateAndRepairVision', () => {
    const n = find(validateAndRepairVision(rec()), 'i1');
    expect(n).toMatchObject(unknown);
  });

  it('survives a real saveVision and loadVision round trip', async () => {
    _state.clearIDBStore();
    expect(await saveVision(rec())).toBe(true);
    const n = find(await loadVision(), 'i1');
    expect(n).toMatchObject(unknown);
    expect(n._ts).toBe(100);
  });

  it('survives a mergeWeekData round trip with the other side as remote', () => {
    const other = validateAndRepairVision(rec());
    other.nodes.forEach(stripVisionNode);
    const merged = validateAndRepairVision(mergeWeekData(structuredClone(rec()), other, 'vision'));
    expect(find(merged, 'i1')).toMatchObject(unknown);
  });

  it('keeps an unknown horizon string as stored, and a known one', () => {
    const out = validateAndRepairVision(record(link([branch('vb1'),
      intention('a', 'vb1', 'vb1', { horizon: 'decade' }),
      intention('b', 'vb1', 'vb1', { horizon: 'years' })])));
    expect(find(out, 'a').horizon).toBe('decade');
    // The retired `years` is the one value that is converted, not kept.
    expect(find(out, 'b').horizon).toBe('someday');
  });

  it('still strips every field of the week-only list, whole list and one field at a time', () => {
    expect(VISION_WEEK_ONLY_FIELDS.has('vision')).toBe(true);
    for (const k of ['done', 'doneAt', 'donedOn', 'unplanned', 'unplannedAt', 'reusable', 'dayChild',
      'dayIndex', 'tickChild', 'tickIndex', 'val', 'max', 'ticks', 'schedId', 'schedDate', 'schedPath',
      'inbox', 'vision', 'labelCs', 'commentsCs']) {
      expect(VISION_WEEK_ONLY_FIELDS.has(k)).toBe(true);
    }
    for (const k of VISION_WEEK_ONLY_FIELDS) {
      const n = stripVisionNode(intention('i1', 'vb1', 'vb1', { [k]: true, horizon: '3m', horizonAt: 'keep' }));
      expect(n).not.toHaveProperty(k);
      expect(n.horizonAt).toBe('keep');
    }
  });

  it('_demo stays on an untouched example intention only', () => {
    expect(stripVisionNode(intention('i1', 'vb1', 'vb1', { _demo: true }))._demo).toBe(true);
    expect(stripVisionNode(branch('vb1', { _demo: true }))).not.toHaveProperty('_demo');
  });

  it('a week node moved in by hand lands as a usable intention', () => {
    const nodes = link([branch('vb1'),
      intention('i1', 'vb1', 'vb1', {
        done: true, doneAt: 'x', donedOn: 'd', unplanned: true, reusable: true, inbox: true,
        vision: 'some-id', schedId: 's', schedDate: 'd', comments: 'why', priority: 'high',
      }),
      intention('d1', 'i1', 'vb1', { dayChild: true, dayIndex: 1, label: 'Mo', done: true }),
      intention('t1', 'i1', 'vb1', { tickChild: true, tickIndex: 1, label: '1' })]);
    const out = validateAndRepairVision(record(nodes));
    expect(out.nodes.map(n => n.id).sort()).toEqual(['i1', 'vb1']);
    const n = find(out, 'i1');
    for (const k of ['done', 'doneAt', 'donedOn', 'unplanned', 'reusable', 'inbox', 'vision', 'schedId', 'schedDate']) {
      expect(n).not.toHaveProperty(k);
    }
    expect(n.label).toBe('Intention i1');
    expect(n.comments).toBe('why');
    expect(n.priority).toBe('high');
    expect(n.children).toEqual([]);
  });

  it('_editing nodes are still not persisted', async () => {
    _state.clearIDBStore();
    await saveVision(record(link([branch('vb1'), intention('tmp', 'vb1', 'vb1', { _editing: true })])));
    const stored = await _state.loadValueIDB('vision');
    expect(stored.nodes.map(n => n.id)).toEqual(['vb1']);
  });
});

describe('C2: an unknown horizon is inert in every reader', () => {
  beforeEach(() => {
    _state.clearIDBStore();
    _state.reset();
    _state.setViewLevel('full');
    _state.setHorizonFilter(null);
    _state.setMapKind('vision');
  });

  it('reads as no horizon', () => {
    const nodes = link([branch('vb1'),
      intention('p', 'vb1', 'vb1', { horizon: 'decade' }),
      intention('k', 'p', 'vb1')]);
    _state.set(record(nodes));
    const p = nodes.find(n => n.id === 'p');
    expect(effectiveHorizon(p)).toBeNull();
    expect(effectiveHorizon(nodes.find(n => n.id === 'k'))).toBeNull();
    expect(_state.sandbox.canBeAchieved(p)).toBe(false);
    expect(visionHorizonIcon(p)).toBe('#icon-calendar-question');
    expect(projectIntention(p).horizon).toBeNull();
  });

  it('the filter files it under No horizon and never under a value', () => {
    const nodes = link([branch('vb1'), intention('p', 'vb1', 'vb1', { horizon: 'decade' })]);
    _state.set(record(nodes));
    _state.setHorizonFilter('none');
    expect(horizonFilterMatchSet().has('p')).toBe(true);
    _state.setHorizonFilter('decade');
    expect(horizonFilterMatchSet().has('p')).toBe(false);
    _state.setHorizonFilter(null);
  });
});
