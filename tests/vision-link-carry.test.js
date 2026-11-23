import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  _state,
  transferUnfinished,
  transferReusable,
  moveNodeToWeek,
  sendNodeToDate,
  materialiseWeek,
  emptySchedule,
  validateAndRepairSchedule,
  scheduleContentHash,
  findNode,
  effectiveVisionLink,
  undo,
  openDB,
  saveWeekIDB,
  loadWeekIDB,
} from './setup.js';

// The vision link travels with the task: across weeks (transfers, a move), into a
// schedule entry and back out as a planted occurrence. These pin each carry, the
// name-merge rule, and that a sub-task moved without its parent keeps the link it
// only inherited.

const branch = (id, children = []) => ({ id, type: 'branch', branch: id, label: id, children, side: 'left', _ts: 0 });
const act = (id, parent, extra = {}) => ({
  id, parent, branch: 'work', type: 'activity', label: id, children: [], done: false, _ts: 1, ...extra,
});
const byLabel = (label) => _state.get().nodes.find(n => n.label === label);

beforeEach(() => {
  _state.clearLocalStorage();
  _state.reset();
  _state.setSchedule(emptySchedule());
});

describe('Transfer Unfinished and Transfer Reusable', () => {
  const seedPrev = (nodes) => {
    _state.setLocalStorage('zenit-week-2026-01', { nodes });
    _state.setWeekKey('2026-02');
  };

  it('Transfer Unfinished carries an own link, a none link and an inherited one', async () => {
    seedPrev([
      branch('work', ['p', 'q']),
      act('p', 'work', { vision: 'v1', children: ['c'] }),
      act('c', 'p'),
      act('q', 'work', { vision: 'none' }),
    ]);
    _state.set({ nodes: [branch('work')] });
    await transferUnfinished();
    expect(byLabel('p').vision).toBe('v1');
    expect(byLabel('q').vision).toBe('none');
    expect(byLabel('c').vision).toBeUndefined();
    expect(byLabel('c').parent).toBe(byLabel('p').id);
  });

  it('Transfer Unfinished never carries a child without its parent', async () => {
    // A parent closes only when every child is closed, so an open child always
    // brings the open parent along; the carried child inherits from the copy.
    seedPrev([
      branch('work', ['p']),
      act('p', 'work', { vision: 'v1', children: ['c1', 'c2'] }),
      act('c1', 'p', { done: true }),
      act('c2', 'p'),
    ]);
    _state.set({ nodes: [branch('work')] });
    await transferUnfinished();
    expect(byLabel('c2').parent).toBe(byLabel('p').id);
    expect(byLabel('p').vision).toBe('v1');
  });

  it('Transfer Reusable carries the link of a reusable task and of its bridging shell', async () => {
    seedPrev([
      branch('work', ['shell']),
      act('shell', 'work', { vision: 'v2', children: ['r'] }),
      act('r', 'shell', { reusable: true, vision: 'none' }),
    ]);
    _state.set({ nodes: [branch('work')] });
    await transferReusable();
    expect(byLabel('shell').vision).toBe('v2');
    expect(byLabel('r').vision).toBe('none');
  });

  it('name-merge fills a destination with no link and never overwrites an own one', async () => {
    seedPrev([
      branch('work', ['a', 'b', 'd']),
      act('a', 'work', { vision: 'v1', children: ['a1'] }), act('a1', 'a'),
      act('b', 'work', { vision: 'v1', children: ['b1'] }), act('b1', 'b'),
      act('d', 'work', { vision: 'v1', children: ['d1'] }), act('d1', 'd'),
    ]);
    _state.set({
      nodes: [
        branch('work', ['a2', 'b2', 'd2']),
        act('a2', 'work', { label: 'a', _demo: true }),
        act('b2', 'work', { label: 'b', vision: 'other' }),
        act('d2', 'work', { label: 'd', vision: 'none' }),
      ],
    });
    await transferUnfinished();
    expect(findNode('a2').vision).toBe('v1');
    expect(findNode('a2')._ts).toBeGreaterThan(1);
    expect('_demo' in findNode('a2')).toBe(false);
    expect(findNode('b2').vision).toBe('other');
    expect(findNode('d2').vision).toBe('none');
  });

  it('name-merge into a destination with its own different link leaves the carried child inheriting that one', async () => {
    // The no-overwrite rule: the destination's decision stands, so the child's
    // effective link follows the parent it now sits under.
    seedPrev([branch('work', ['p']), act('p', 'work', { vision: 'v1', children: ['c'] }), act('c', 'p')]);
    _state.set({ nodes: [branch('work', ['p2']), act('p2', 'work', { label: 'p', vision: 'other' })] });
    await transferUnfinished();
    const kid = byLabel('c');
    expect(kid.vision).toBeUndefined();
    expect(findNode('p2').vision).toBe('other');
    expect(findNode(kid.parent).id).toBe('p2');
  });

  it('name-merge writes nothing on a destination whose effective link already equals the source', async () => {
    // The destination a2 sits under p2, which owns v1; the source a owns v1 too.
    // a2 already resolves to v1, so an own value would be a needless anchor.
    seedPrev([
      branch('work', ['p']),
      act('p', 'work', { vision: 'v1', children: ['a'] }),
      act('a', 'p', { vision: 'v1', children: ['a1'] }), act('a1', 'a'),
    ]);
    _state.set({ nodes: [
      branch('work', ['p2']),
      act('p2', 'work', { label: 'p', vision: 'v1', children: ['a2'] }),
      act('a2', 'p2', { label: 'a' }),
    ] });
    await transferUnfinished();
    expect(findNode('a2').vision).toBeUndefined();
    expect(findNode('a2')._ts).toBe(1);
    // A differing effective link still takes the source's own value.
    seedPrev([
      branch('work', ['p']),
      act('p', 'work', { vision: 'v1', children: ['a'] }),
      act('a', 'p', { vision: 'v9', children: ['a1'] }), act('a1', 'a'),
    ]);
    _state.set({ nodes: [
      branch('work', ['p2']),
      act('p2', 'work', { label: 'p', vision: 'v1', children: ['a2'] }),
      act('a2', 'p2', { label: 'a' }),
    ] });
    await transferUnfinished();
    expect(findNode('a2').vision).toBe('v9');
  });

  it('undo after a Transfer whose name-merge filled a link restores the destination node', async () => {
    seedPrev([branch('work', ['a']), act('a', 'work', { vision: 'v1', children: ['a1'] }), act('a1', 'a')]);
    _state.set({ nodes: [branch('work', ['a2']), act('a2', 'work', { label: 'a' })] });
    await transferUnfinished();
    expect(findNode('a2').vision).toBe('v1');
    await undo();
    expect(findNode('a2').vision).toBeUndefined();
    expect(_state.get().nodes.some(n => n.label === 'a1')).toBe(false);
  });

  it('name-merge carries a none link too', async () => {
    seedPrev([branch('work', ['a']), act('a', 'work', { vision: 'none', children: ['a1'] }), act('a1', 'a')]);
    _state.set({ nodes: [branch('work', ['a2']), act('a2', 'work', { label: 'a' })] });
    await transferUnfinished();
    expect(findNode('a2').vision).toBe('none');
  });
});

describe('moveNodeToWeek', () => {
  const seedMove = (srcNodes, nextNodes = [branch('work')]) => {
    _state.set({ nodes: srcNodes });
    _state.setWeekKey('2026-01');
    _state.setLocalStorage('zenit-week-2026-02', { nodes: nextNodes });
  };
  const nextNodes = () => JSON.parse(_state.getLocalStorage('zenit-week-2026-02')).nodes;

  it('keeps the own value of the moved root, none included', async () => {
    seedMove([branch('work', ['a', 'b']), act('a', 'work', { vision: 'v1' }), act('b', 'work', { vision: 'none' })]);
    await moveNodeToWeek('a');
    await moveNodeToWeek('b');
    expect(nextNodes().find(n => n.label === 'a').vision).toBe('v1');
    expect(nextNodes().find(n => n.label === 'b').vision).toBe('none');
  });

  it('writes the inherited link on a sub-task moved alone, when the shell no longer gives it', async () => {
    // The parent already exists in the destination without a link, so the
    // merged parent gives the moved sub-task nothing.
    seedMove(
      [branch('work', ['p']), act('p', 'work', { vision: 'v1', children: ['c1', 'c2'] }), act('c1', 'p'), act('c2', 'p')],
      [branch('work', ['p2']), act('p2', 'work', { label: 'p' })],
    );
    await moveNodeToWeek('c1');
    const moved = nextNodes().find(n => n.label === 'c1');
    expect(moved.vision).toBe('v1');
  });

  it('writes nothing when the parent it lands under gives the same link', async () => {
    // No destination parent: a shell is built with the ancestor's own value.
    seedMove([branch('work', ['p']), act('p', 'work', { vision: 'v1', children: ['c1', 'c2'] }), act('c1', 'p'), act('c2', 'p')]);
    await moveNodeToWeek('c1');
    const nodes = nextNodes();
    expect(nodes.find(n => n.label === 'c1').vision).toBeUndefined();
    expect(nodes.find(n => n.label === 'p').vision).toBe('v1');
  });

  it('carries an inherited none link as an own none', async () => {
    seedMove(
      [branch('work', ['p']), act('p', 'work', { vision: 'none', children: ['c1', 'c2'] }), act('c1', 'p'), act('c2', 'p')],
      [branch('work', ['p2']), act('p2', 'work', { label: 'p', vision: 'v9' })],
    );
    await moveNodeToWeek('c1');
    expect(nextNodes().find(n => n.label === 'c1').vision).toBe('none');
  });

  it('writes nothing when an existing destination parent already gives the same link', async () => {
    // Mutation guard: an unconditional write on the moved root would show here.
    seedMove(
      [branch('work', ['p']), act('p', 'work', { vision: 'v1', children: ['c1', 'c2'] }), act('c1', 'p'), act('c2', 'p')],
      [branch('work', ['p2']), act('p2', 'work', { label: 'p', vision: 'v1' })],
    );
    await moveNodeToWeek('c1');
    expect(nextNodes().find(n => n.label === 'c1').vision).toBeUndefined();
    expect(nextNodes().find(n => n.id === 'p2').vision).toBe('v1');
  });

  it('a day leaf merged into a link-less destination task puts the link on that task, never on the leaf', async () => {
    seedMove(
      [branch('work', ['g']), act('g', 'work', { vision: 'v1', children: ['run'] }),
        act('run', 'g', { children: ['mo', 'tu'] }),
        act('mo', 'run', { dayChild: true, dayIndex: 0, label: 'Mo' }),
        act('tu', 'run', { dayChild: true, dayIndex: 1, label: 'Tu' })],
      [branch('work', ['g2']), act('g2', 'work', { label: 'g', children: ['run2'] }),
        act('run2', 'g2', { label: 'run' })],
    );
    await moveNodeToWeek('tu');
    const nodes = nextNodes();
    const leaf = nodes.find(n => n.dayChild && n.dayIndex === 1);
    expect(leaf.parent).toBe('run2');
    expect(leaf.vision).toBeUndefined();
    expect(nodes.find(n => n.id === 'run2').vision).toBe('v1');
    // The stamp is what makes the written link win a Drive merge.
    expect(nodes.find(n => n.id === 'run2')._ts).toBeGreaterThan(1);
    // The source keeps the link on the anchor that stays behind.
    expect(findNode('mo')).toBeTruthy();
    expect(findNode('g').vision).toBe('v1');
  });

  it('a tick leaf merged into a link-less destination task puts the link on that task', async () => {
    seedMove(
      [branch('work', ['run']), act('run', 'work', { vision: 'none', children: ['t1', 't2'] }),
        act('t1', 'run', { tickChild: true, tickIndex: 1, label: '1' }),
        act('t2', 'run', { tickChild: true, tickIndex: 2, label: '2' })],
      [branch('work', ['run2']), act('run2', 'work', { label: 'run' })],
    );
    await moveNodeToWeek('t2');
    const nodes = nextNodes();
    expect(nodes.find(n => n.tickChild).vision).toBeUndefined();
    expect(nodes.find(n => n.id === 'run2').vision).toBe('none');
    expect(nodes.find(n => n.id === 'run2')._ts).toBeGreaterThan(1);
  });

  it('a leaf merged under a destination task that has its own link does not overwrite it', async () => {
    seedMove(
      [branch('work', ['run']), act('run', 'work', { vision: 'v1', children: ['mo', 'tu'] }),
        act('mo', 'run', { dayChild: true, dayIndex: 0, label: 'Mo' }),
        act('tu', 'run', { dayChild: true, dayIndex: 1, label: 'Tu' })],
      [branch('work', ['run2']), act('run2', 'work', { label: 'run', vision: 'other' })],
    );
    await moveNodeToWeek('tu');
    expect(nextNodes().find(n => n.id === 'run2').vision).toBe('other');
  });

  it('an unlinked root moved under a destination parent with its own link inherits it and gets no own value', async () => {
    // Decision: source 1 (structure). Writing 'none' instead would put a choice
    // on a task the user never made, and name memory would remember it.
    seedMove(
      [branch('work', ['p']), act('p', 'work', { children: ['c'] }), act('c', 'p')],
      [branch('work', ['p2']), act('p2', 'work', { label: 'p', vision: 'v1' })],
    );
    await moveNodeToWeek('c');
    const nodes = nextNodes();
    const moved = nodes.find(n => n.label === 'c');
    expect(moved.vision).toBeUndefined();
    expect(moved.parent).toBe('p2');
    expect(effectiveVisionLink(moved, new Map(nodes.map(n => [n.id, n])))).toBe('v1');
  });

  it('a link two levels up lands on the moved root when the middle shell is built under a link-less destination', async () => {
    seedMove(
      [branch('work', ['g']), act('g', 'work', { vision: 'v1', children: ['m'] }),
        act('m', 'g', { children: ['c1', 'c2'] }), act('c1', 'm'), act('c2', 'm')],
      [branch('work', ['g2']), act('g2', 'work', { label: 'g' })],
    );
    await moveNodeToWeek('c1');
    const nodes = nextNodes();
    const moved = nodes.find(n => n.label === 'c1');
    expect(moved.vision).toBe('v1');
    expect(nodes.find(n => n.label === 'm').vision).toBeUndefined();
  });

  it('a day leaf moved to Any day keeps the link it inherited', async () => {
    seedMove([
      branch('work', ['run']), act('run', 'work', { vision: 'v1', children: ['mo', 'tu'] }),
      act('mo', 'run', { dayChild: true, dayIndex: 0, label: 'Mo' }),
      act('tu', 'run', { dayChild: true, dayIndex: 1, label: 'Tu' }),
    ]);
    await moveNodeToWeek('tu', { day: null });
    const nodes = _state.getLocalStorage('zenit-week-2026-02') && nextNodes();
    const byId = new Map(nodes.map(n => [n.id, n]));
    const run = nodes.find(n => n.label === 'run');
    expect(run).toBeTruthy();
    expect(effectiveVisionLink(run, byId)).toBe('v1');
    expect(nodes.some(n => n.dayChild)).toBe(false);
  });

  it('a tick leaf whose parent arrives as a fresh shell under a link-less destination puts the link on the shell', async () => {
    seedMove(
      [branch('work', ['g']), act('g', 'work', { vision: 'v1', children: ['run'] }),
        act('run', 'g', { children: ['t1', 't2'] }),
        act('t1', 'run', { tickChild: true, tickIndex: 1, label: '1' }),
        act('t2', 'run', { tickChild: true, tickIndex: 2, label: '2' })],
      [branch('work', ['g2']), act('g2', 'work', { label: 'g', parent: 'work' })],
    );
    await moveNodeToWeek('t2');
    const nodes = nextNodes();
    const leaf = nodes.find(n => n.tickChild);
    const shell = nodes.find(n => n.id === leaf.parent);
    expect(leaf.vision).toBeUndefined();
    expect(effectiveVisionLink(shell, new Map(nodes.map(n => [n.id, n])))).toBe('v1');
  });

  it('a link written on a merged destination task drops its demo flag', async () => {
    seedMove(
      [branch('work', ['run']), act('run', 'work', { vision: 'v1', children: ['mo', 'tu'] }),
        act('mo', 'run', { dayChild: true, dayIndex: 0, label: 'Mo' }),
        act('tu', 'run', { dayChild: true, dayIndex: 1, label: 'Tu' })],
      [branch('work', ['run2']), act('run2', 'work', { label: 'run', _demo: true })],
    );
    await moveNodeToWeek('tu');
    const run2 = nextNodes().find(n => n.id === 'run2');
    expect(run2.vision).toBe('v1');
    expect('_demo' in run2).toBe(false);
  });

  it('leaves a root with no link anywhere unlinked', async () => {
    seedMove([branch('work', ['a']), act('a', 'work')]);
    await moveNodeToWeek('a');
    expect(nextNodes().find(n => n.label === 'a').vision).toBeUndefined();
  });
});

describe('moveNodeToWeek undo with the real store', () => {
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
    _state.reset();
    _state.setWeekKey('2026-01');
  });
  afterEach(() => _state.useRealIDB(false));

  it('undo takes back the link written on a merged destination task', async () => {
    _state.set({ nodes: [
      { id: 'center', type: 'center' },
      branch('work', ['run']), act('run', 'work', { vision: 'v1', children: ['mo', 'tu'] }),
      act('mo', 'run', { dayChild: true, dayIndex: 0, label: 'Mo' }),
      act('tu', 'run', { dayChild: true, dayIndex: 1, label: 'Tu' }),
    ] });
    const data = { nodes: [branch('work', ['run2']), act('run2', 'work', { label: 'run' })] };
    await saveWeekIDB('2026-02', data);
    _state.setNextWeekRawCache(JSON.stringify(data));
    await moveNodeToWeek('tu');
    expect((await loadWeekIDB('2026-02')).nodes.find(n => n.id === 'run2').vision).toBe('v1');
    await undo();
    const after = (await loadWeekIDB('2026-02')).nodes;
    expect(after.find(n => n.id === 'run2').vision).toBeUndefined();
    expect(after.some(n => n.dayChild)).toBe(false);
  });

  it('undo takes back the link written on a merged destination task for a tick leaf', async () => {
    _state.set({ nodes: [
      { id: 'center', type: 'center' },
      branch('work', ['run']), act('run', 'work', { vision: 'v1', children: ['t1', 't2'] }),
      act('t1', 'run', { tickChild: true, tickIndex: 1, label: '1' }),
      act('t2', 'run', { tickChild: true, tickIndex: 2, label: '2' }),
    ] });
    const data = { nodes: [branch('work', ['run2']), act('run2', 'work', { label: 'run' })] };
    await saveWeekIDB('2026-02', data);
    _state.setNextWeekRawCache(JSON.stringify(data));
    await moveNodeToWeek('t2');
    expect((await loadWeekIDB('2026-02')).nodes.find(n => n.id === 'run2').vision).toBe('v1');
    await undo();
    const after = (await loadWeekIDB('2026-02')).nodes;
    expect(after.find(n => n.id === 'run2').vision).toBeUndefined();
    expect(after.some(n => n.tickChild)).toBe(false);
  });
});

describe('schedule entries', () => {
  const rawEntry = (over = {}) => ({
    id: 's1', label: 'Bill', branch: 'work', priority: 'normal', path: [],
    anchor: '2026-05-20', repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1, ...over,
  });

  it('keeps vision only when set and valid, and an old entry keeps its content hash', () => {
    const old = rawEntry();
    const repaired = validateAndRepairSchedule({ entries: [old], tombstones: [] }, ['work']);
    expect('vision' in repaired.entries[0]).toBe(false);
    // Byte for byte: the old entry is neither given a field nor reordered.
    expect(JSON.stringify(repaired.entries[0])).toBe(JSON.stringify(old));
    expect(scheduleContentHash(repaired)).toBe(
      scheduleContentHash({ entries: [JSON.parse(JSON.stringify(old))], tombstones: [] }));
    expect(Object.keys(repaired.entries[0]).sort()).toEqual(Object.keys(old).sort());

    const kept = validateAndRepairSchedule({ entries: [
      rawEntry({ id: 'a', vision: 'v1' }), rawEntry({ id: 'b', vision: 'none' }),
      rawEntry({ id: 'c', vision: 'bad id!' }), rawEntry({ id: 'd', vision: 5 }),
    ], tombstones: [] }, ['work']);
    expect(kept.entries.map(e => e.vision)).toEqual(['v1', 'none', undefined, undefined]);
    expect(kept.entries.map(e => 'vision' in e)).toEqual([true, true, false, false]);
  });

  describe('send to a date', () => {
    const RealDate = global.Date;
    beforeEach(() => {
      const when = new RealDate('2026-05-11T12:00:00').getTime();
      global.Date = class extends RealDate {
        constructor(...args) { return args.length === 0 ? new RealDate(when) : new RealDate(...args); }
        static now() { return when; }
      };
      _state.setWeekKey('2026-20');
    });
    afterEach(() => { global.Date = RealDate; });

    const seed = (nodes) => _state.set({
      nodes: [{ id: 'center', type: 'center', children: ['work'] }, branch('work', nodes.filter(n => n.parent === 'work').map(n => n.id)), ...nodes],
      tombstones: [], crdtVersion: 0,
    });

    it('copies an own link, a none link and an inherited link into the entry', () => {
      seed([
        act('a', 'work', { vision: 'v1' }),
        act('b', 'work', { vision: 'none' }),
        act('p', 'work', { vision: 'v2', children: ['c'] }),
        act('c', 'p'),
        act('x', 'work'),
      ]);
      expect(sendNodeToDate('a', { date: '2026-09-14', unit: null })[0].vision).toBe('v1');
      expect(sendNodeToDate('b', { date: '2026-09-14', unit: null })[0].vision).toBe('none');
      // The leaf c inherits v2 from the parent that is sent with it.
      expect(sendNodeToDate('p', { date: '2026-09-14', unit: null })[0].vision).toBe('v2');
      const plain = sendNodeToDate('x', { date: '2026-09-14', unit: null })[0];
      expect('vision' in plain).toBe(false);
    });

    it('a sub-task sent alone while its linked parent stays behind takes the parent link into the entry', () => {
      seed([
        act('p', 'work', { vision: 'v2', children: ['c', 'd'] }),
        act('c', 'p'),
        act('d', 'p', { vision: 'none' }),
        act('g', 'work', { vision: 'v3', children: ['m'] }),
        act('m', 'g', { children: ['n'] }),
        act('n', 'm'),
      ]);
      expect(sendNodeToDate('c', { date: '2026-09-14', unit: null })[0].vision).toBe('v2');
      expect(findNode('p').vision).toBe('v2');
      // An own value on the sent sub-task still wins over the parent.
      expect(sendNodeToDate('d', { date: '2026-09-14', unit: null })[0].vision).toBe('none');
      // Two levels up: neither the sent node nor its direct parent has a value.
      expect(sendNodeToDate('n', { date: '2026-09-14', unit: null })[0].vision).toBe('v3');
    });

    it('undo after send to a date removes the entry and restores the task with its link', async () => {
      seed([act('a', 'work', { vision: 'v1' })]);
      const written = sendNodeToDate('a', { date: '2026-09-14', unit: null });
      expect(written[0].vision).toBe('v1');
      expect(_state.getSchedule().entries).toHaveLength(1);
      expect(findNode('a')).toBeUndefined();
      await undo();
      expect(_state.getSchedule().entries).toHaveLength(0);
      expect(findNode('a').vision).toBe('v1');
    });

    it('an occurrence from an entry with no link under a linked path node gets no own value and inherits', () => {
      // Decision: source 1 (structure), as for a moved root.
      _state.setTodayWeekKey('2026-10');
      _state.setSchedule({
        entries: [rawEntry({ id: 's1', anchor: '2026-05-13', path: ['Plan'] })],
        tombstones: [], crdtVersion: 0,
      });
      const data = {
        nodes: [
          { id: 'center', type: 'center', children: ['work'] },
          { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: ['plan'], side: 'left' },
          act('plan', 'work', { label: 'Plan', vision: 'v1' }),
        ],
        tombstones: [], crdtVersion: 0,
      };
      expect(materialiseWeek('2026-20', data)).toBe(true);
      const occ = data.nodes.find(n => n.schedId === 's1');
      expect(occ.parent).toBe('plan');
      expect('vision' in occ).toBe(false);
      expect(effectiveVisionLink(occ, new Map(data.nodes.map(n => [n.id, n])))).toBe('v1');
    });

    const plantUnder = (hostExtra, entryVision) => {
      _state.setTodayWeekKey('2026-10');
      _state.setSchedule({
        entries: [rawEntry({ id: 's1', anchor: '2026-05-13', path: ['Plan'], vision: entryVision })],
        tombstones: [], crdtVersion: 0,
      });
      const data = {
        nodes: [
          { id: 'center', type: 'center', children: ['work'] },
          { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: ['plan'], side: 'left' },
          act('plan', 'work', { label: 'Plan', ...hostExtra }),
        ],
        tombstones: [], crdtVersion: 0,
      };
      expect(materialiseWeek('2026-20', data)).toBe(true);
      const occ = data.nodes.find(n => n.schedId === 's1');
      return { occ, link: effectiveVisionLink(occ, new Map(data.nodes.map(n => [n.id, n]))) };
    };

    it('an occurrence under a host that gives the same link gets no own value and still resolves to it', () => {
      const { occ, link } = plantUnder({ vision: 'v1' }, 'v1');
      expect('vision' in occ).toBe(false);
      expect(link).toBe('v1');
    });

    it('an occurrence under a link-less host or a host with a different link gets the own value', () => {
      const bare = plantUnder({}, 'v1');
      expect(bare.occ.vision).toBe('v1');
      expect(bare.link).toBe('v1');
      const other = plantUnder({ vision: 'v2' }, 'v1');
      expect(other.occ.vision).toBe('v1');
      expect(other.link).toBe('v1');
    });

    it('a linked sub-task sent with a weekly repeat resolves to the link in a later planted week', () => {
      seed([act('p', 'work', { vision: 'v2', children: ['c'] }), act('c', 'p')]);
      sendNodeToDate('c', { date: '2026-09-14', unit: 'week', every: 1 });
      expect(_state.getSchedule().entries[0].vision).toBe('v2');
      _state.setTodayWeekKey('2026-10');
      const data = {
        nodes: [
          { id: 'center', type: 'center', children: ['work'] },
          { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [], side: 'left' },
        ],
        tombstones: [], crdtVersion: 0,
      };
      expect(materialiseWeek('2026-39', data)).toBe(true);
      const occ = data.nodes.find(n => n.schedId === _state.getSchedule().entries[0].id);
      expect(occ).toBeTruthy();
      expect(effectiveVisionLink(occ, new Map(data.nodes.map(n => [n.id, n])))).toBe('v2');
    });

    it('a planted occurrence carries the entry value as its own', () => {
      _state.setTodayWeekKey('2026-10');
      const entries = [
        rawEntry({ id: 's1', anchor: '2026-05-13', vision: 'v1' }),
        rawEntry({ id: 's2', anchor: '2026-05-13', vision: 'none', label: 'Other' }),
        rawEntry({ id: 's3', anchor: '2026-05-13', label: 'Third' }),
      ];
      _state.setSchedule({ entries, tombstones: [], crdtVersion: 0 });
      const data = {
        nodes: [
          { id: 'center', type: 'center', children: ['work'] },
          { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [], side: 'left' },
        ],
        tombstones: [], crdtVersion: 0,
      };
      expect(materialiseWeek('2026-20', data)).toBe(true);
      const occ = (id) => data.nodes.find(n => n.schedId === id);
      expect(occ('s1').vision).toBe('v1');
      expect(occ('s2').vision).toBe('none');
      expect('vision' in occ('s3')).toBe(false);
    });
  });
});
