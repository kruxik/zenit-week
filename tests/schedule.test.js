import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import { setupServer } from 'msw/node';
import { useMockServer } from './msw-strict.js';
import { http, HttpResponse } from 'msw';
import {
  nodeDisplayLabel,
  nextOccurrence,
  occurrencesInRange,
  occurrencesBefore,
  getOverdueItems,
  emptySchedule,
  occurrenceNodeId,
  validateAndRepairSchedule,
  loadSchedule,
  saveSchedule,
  materialiseWeek,
  weekDayStrings,
  canSendToDate,
  sendNodeToDate,
  updateScheduleEntry,
  setEntryPriority,
  renameScheduleEntry,
  pullOccurrenceIntoWeek,
  scheduleContentHash,
  mergeSchedule,
  syncScheduleToDrive,
  pollDriveMeta,
  weekKeyForDayString,
  deleteOccurrence,
  deleteScheduleSeries,
  isSeriesEntry,
  confirmDeleteOccurrence,
  deleteNode,
  loadWeek,
  sendSubtreeOverCap,
  getLaterOccurrences,
  primeLaterBuried,
  laterFloorDate,
  formatDayLabel,
  laterMonthKey,
  laterMonthLabel,
  formatLaterRowDate,
  laterRowNode,
  occurrenceNodeId,
  findNode,
  saveWeek,
  undo,
  redo,
  validateAndRepair,
  migrateCrdt,
  mergeWeekData,
  genId,
  openDB,
  loadWeekIDB,
  saveWeekIDB,
  listWeekKeysIDB,
  loadValueIDB,
  saveValueIDB,
  _state,
  sandboxGlobal,
} from './setup.js';

// Both schedule writers refuse a date already past, so every test that calls
// one needs a fixed "today" - otherwise the suite would start failing the day
// the wall clock passed its fixtures.
function freezeToday(iso) {
  const when = new Date(`${iso}T12:00:00`);
  let RealDate;
  beforeEach(() => {
    RealDate = global.Date;
    global.Date = class extends RealDate {
      constructor(...args) {
        if (args.length === 0) return new RealDate(when.getTime());
        return new RealDate(...args);
      }
      static now() { return when.getTime(); }
    };
  });
  afterEach(() => { global.Date = RealDate; });
}

// A send writes one entry per leaf below the node, so it returns a list. Most
// of these cases send a leaf and want the single entry that came of it.
function sendEntry(...args) {
  const written = sendNodeToDate(...args);
  return Array.isArray(written) ? written[0] : written;
}

// Minimal entry factory - S1 only exercises the occurrence math, so nothing
// beyond anchor / repeat / end is needed here.
function entry(anchor, repeat = null, end = { type: 'never' }) {
  return { id: 'e1', label: 'Task', branch: 'work', anchor, repeat, end };
}

describe('Occurrence math - units', () => {
  it('repeat null yields exactly the anchor', () => {
    const e = entry('2026-03-31');
    expect(nextOccurrence(e, '2026-01-01')).toBe('2026-03-31');
    expect(nextOccurrence(e, '2026-03-31')).toBe('2026-03-31');
    expect(nextOccurrence(e, '2026-04-01')).toBeNull();
    expect(occurrencesInRange(e, '2026-01-01', '2027-01-01')).toEqual(['2026-03-31']);
  });

  it('steps by day', () => {
    const e = entry('2026-03-01', { every: 3, unit: 'day' });
    expect(occurrencesInRange(e, '2026-03-01', '2026-03-12'))
      .toEqual(['2026-03-01', '2026-03-04', '2026-03-07', '2026-03-10']);
  });

  it('steps by week', () => {
    const e = entry('2026-03-02', { every: 2, unit: 'week' });
    expect(occurrencesInRange(e, '2026-03-01', '2026-04-15'))
      .toEqual(['2026-03-02', '2026-03-16', '2026-03-30', '2026-04-13']);
  });

  it('steps by month', () => {
    const e = entry('2026-01-15', { every: 1, unit: 'month' });
    expect(occurrencesInRange(e, '2026-01-01', '2026-04-30'))
      .toEqual(['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15']);
  });

  it('steps by year', () => {
    const e = entry('2026-03-31', { every: 1, unit: 'year' });
    expect(occurrencesInRange(e, '2026-01-01', '2029-12-31'))
      .toEqual(['2026-03-31', '2027-03-31', '2028-03-31', '2029-03-31']);
  });

  it('accepts any positive N', () => {
    const e = entry('2026-01-01', { every: 45, unit: 'day' });
    expect(occurrencesInRange(e, '2026-01-01', '2026-05-01'))
      .toEqual(['2026-01-01', '2026-02-15', '2026-04-01']);
  });

  it('treats a non-positive or unknown repeat as no repeat', () => {
    expect(occurrencesInRange(entry('2026-01-01', { every: 0, unit: 'day' }), '2026-01-01', '2026-03-01'))
      .toEqual(['2026-01-01']);
    expect(occurrencesInRange(entry('2026-01-01', { every: 2, unit: 'fortnight' }), '2026-01-01', '2026-03-01'))
      .toEqual(['2026-01-01']);
  });
});

describe('Occurrence math - month-end clamping', () => {
  it('clamps 31 Jan into February and returns to 31 March', () => {
    const e = entry('2026-01-31', { every: 1, unit: 'month' });
    expect(occurrencesInRange(e, '2026-01-01', '2026-06-30'))
      .toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31', '2026-06-30']);
  });

  it('clamps into a leap February and still returns to 31 March', () => {
    const e = entry('2028-01-31', { every: 1, unit: 'month' });
    expect(occurrencesInRange(e, '2028-01-01', '2028-03-31'))
      .toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
  });

  it('never permanently shifts the anchor across a long run', () => {
    const e = entry('2026-01-31', { every: 1, unit: 'month' });
    const dates = occurrencesInRange(e, '2026-01-01', '2027-12-31');
    // Every 31-day month still lands on the 31st two years later.
    expect(dates).toContain('2027-01-31');
    expect(dates).toContain('2027-12-31');
    expect(dates).toContain('2027-02-28');
  });

  it('clamps a 29 February anchor on non-leap years', () => {
    const e = entry('2024-02-29', { every: 1, unit: 'year' });
    expect(occurrencesInRange(e, '2024-01-01', '2028-12-31'))
      .toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  });

  it('handles a 2-year interval crossing a leap year', () => {
    const e = entry('2026-02-28', { every: 2, unit: 'year' });
    expect(occurrencesInRange(e, '2026-01-01', '2032-12-31'))
      .toEqual(['2026-02-28', '2028-02-28', '2030-02-28', '2032-02-28']);
    const leap = entry('2024-02-29', { every: 2, unit: 'year' });
    expect(occurrencesInRange(leap, '2024-01-01', '2030-12-31'))
      .toEqual(['2024-02-29', '2026-02-28', '2028-02-29', '2030-02-28']);
  });
});

describe('Occurrence math - end conditions', () => {
  it('never runs out with end never', () => {
    const e = entry('2026-01-01', { every: 1, unit: 'year' }, { type: 'never' });
    expect(nextOccurrence(e, '2126-01-01')).toBe('2126-01-01');
  });

  it('counts the anchor as the first of N', () => {
    const e = entry('2026-01-05', { every: 1, unit: 'week' }, { type: 'count', n: 3 });
    expect(occurrencesInRange(e, '2026-01-01', '2026-12-31'))
      .toEqual(['2026-01-05', '2026-01-12', '2026-01-19']);
    expect(nextOccurrence(e, '2026-01-20')).toBeNull();
  });

  it('exhausts count mid-range', () => {
    const e = entry('2026-01-05', { every: 1, unit: 'day' }, { type: 'count', n: 1 });
    expect(occurrencesInRange(e, '2026-01-01', '2026-01-31')).toEqual(['2026-01-05']);
  });

  it('yields nothing when count is below one', () => {
    const e = entry('2026-01-05', { every: 1, unit: 'day' }, { type: 'count', n: 0 });
    expect(nextOccurrence(e, '2026-01-01')).toBeNull();
    expect(occurrencesInRange(e, '2026-01-01', '2026-12-31')).toEqual([]);
  });

  it('treats until as inclusive', () => {
    const e = entry('2026-01-05', { every: 1, unit: 'week' }, { type: 'until', date: '2026-01-19' });
    expect(occurrencesInRange(e, '2026-01-01', '2026-12-31'))
      .toEqual(['2026-01-05', '2026-01-12', '2026-01-19']);
    expect(nextOccurrence(e, '2026-01-19')).toBe('2026-01-19');
    expect(nextOccurrence(e, '2026-01-20')).toBeNull();
  });
});

describe('Occurrence math - dates and robustness', () => {
  it('returns the anchor when fromDate precedes it', () => {
    const e = entry('2026-06-15', { every: 1, unit: 'month' });
    expect(nextOccurrence(e, '2020-01-01')).toBe('2026-06-15');
  });

  it('crosses both DST boundaries without losing or repeating a day', () => {
    // Europe/Prague springs forward on 2026-03-29 and falls back on 2026-10-25.
    const e = entry('2026-03-27', { every: 1, unit: 'day' });
    expect(occurrencesInRange(e, '2026-03-27', '2026-03-31'))
      .toEqual(['2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31']);
    expect(occurrencesInRange(e, '2026-10-23', '2026-10-27'))
      .toEqual(['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27']);
  });

  it('walks a whole year of daily occurrences with no gap or repeat', () => {
    // 2028 is a leap year: 366 distinct, strictly ascending, contiguous dates.
    const dates = occurrencesInRange(entry('2028-01-01', { every: 1, unit: 'day' }), '2028-01-01', '2028-12-31');
    expect(dates).toHaveLength(366);
    expect(new Set(dates).size).toBe(366);
    expect(dates[59]).toBe('2028-02-29');
    expect(dates[365]).toBe('2028-12-31');
    for (let i = 1; i < dates.length; i++) expect(dates[i] > dates[i - 1]).toBe(true);
  });

  it('rejects an invalid anchor or bound instead of throwing', () => {
    expect(nextOccurrence(entry('2026-02-30'), '2026-01-01')).toBeNull();
    expect(nextOccurrence(entry('not-a-date'), '2026-01-01')).toBeNull();
    expect(nextOccurrence(null, '2026-01-01')).toBeNull();
    expect(nextOccurrence(entry('2026-01-01'), '2026-13-01')).toBeNull();
    expect(occurrencesInRange(entry('2026-01-01'), '2026-01-01', 'nope')).toEqual([]);
  });

  it('returns an empty range when the bounds are inverted', () => {
    const e = entry('2026-01-01', { every: 1, unit: 'day' });
    expect(occurrencesInRange(e, '2026-02-01', '2026-01-01')).toEqual([]);
  });

  it('returns a single-day range when from equals to', () => {
    const e = entry('2026-01-01', { every: 1, unit: 'day' });
    expect(occurrencesInRange(e, '2026-05-05', '2026-05-05')).toEqual(['2026-05-05']);
  });
});

describe('Schedule store - validate and repair', () => {
  const good = () => ({
    id: 's1', label: 'Tax return', branch: 'work', priority: 'high',
    path: ['Admin'],
    anchor: '2026-03-31', repeat: { every: 1, unit: 'year' }, end: { type: 'never' },
    plantedThrough: '2026-03-29', planted: ['2026-03-31'], _ts: 1234,
  });

  it('returns an empty schedule for a missing or junk record', () => {
    expect(validateAndRepairSchedule(null, ['work'])).toEqual(emptySchedule());
    expect(validateAndRepairSchedule(undefined, ['work'])).toEqual(emptySchedule());
    expect(validateAndRepairSchedule('nope', ['work'])).toEqual(emptySchedule());
    expect(validateAndRepairSchedule({}, ['work'])).toEqual(emptySchedule());
  });

  it('keeps a well-formed entry verbatim', () => {
    const out = validateAndRepairSchedule({ entries: [good()], tombstones: [], crdtVersion: 3 }, ['work', 'me']);
    expect(out.entries).toEqual([good()]);
    expect(out.crdtVersion).toBe(3);
  });

  it('keeps a comment, the reusable flag and the inbox flag, and drops junk ones', () => {
    const kept = validateAndRepairSchedule({ entries: [{ ...good(), comments: '- [ ] call', reusable: true, inbox: true }] }, ['work']);
    expect(kept.entries[0].comments).toBe('- [ ] call');
    expect(kept.entries[0].reusable).toBe(true);
    expect(kept.entries[0].inbox).toBe(true);
    const junk = validateAndRepairSchedule({ entries: [{ ...good(), comments: 42, reusable: 'yes', inbox: 1 }] }, ['work']);
    expect('comments' in junk.entries[0]).toBe(false);
    expect('reusable' in junk.entries[0]).toBe(false);
    expect('inbox' in junk.entries[0]).toBe(false);
  });

  it('heals a stored weekday tag without touching _ts', () => {
    const raw = { entries: [{ ...good(), label: 'Pay the bill (we)' }], tombstones: [], crdtVersion: 0 };
    const out = validateAndRepairSchedule(raw, ['work']);
    expect(out.entries[0].label).toBe('Pay the bill');
    expect(out.entries[0]._ts).toBe(good()._ts);
  });

  it('drops entries with no label or no valid anchor', () => {
    const raw = { entries: [
      good(),
      { ...good(), id: 's2', label: '' },
      { ...good(), id: 's3', label: '   ' },
      { ...good(), id: 's4', label: 42 },
      { ...good(), id: 's5', anchor: '2026-02-30' },
      { ...good(), id: 's6', anchor: 'whenever' },
      { ...good(), id: 's7', anchor: undefined },
      { ...good(), id: undefined },
      null,
    ] };
    expect(validateAndRepairSchedule(raw, ['work']).entries.map(e => e.id)).toEqual(['s1']);
  });

  it('re-homes an entry whose branch no longer exists onto the first branch', () => {
    const raw = { entries: [{ ...good(), branch: 'deleted-branch' }] };
    expect(validateAndRepairSchedule(raw, ['me', 'work']).entries[0].branch).toBe('me');
  });

  it('leaves the branch alone when the branch list is unknown', () => {
    const raw = { entries: [{ ...good(), branch: 'deleted-branch' }] };
    expect(validateAndRepairSchedule(raw, []).entries[0].branch).toBe('deleted-branch');
  });

  it('never deletes an entry just because its branch went away', () => {
    const raw = { entries: [{ ...good(), branch: 'gone' }, { ...good(), id: 's2', branch: 7 }] };
    const out = validateAndRepairSchedule(raw, ['work']);
    expect(out.entries.map(e => e.id)).toEqual(['s1', 's2']);
    expect(out.entries.every(e => e.branch === 'work')).toBe(true);
  });

  it('coerces repeat.every to a positive integer', () => {
    const cases = [
      [{ every: 3, unit: 'day' }, { every: 3, unit: 'day' }],
      [{ every: '4', unit: 'week' }, { every: 4, unit: 'week' }],
      [{ every: 2.9, unit: 'month' }, { every: 2, unit: 'month' }],
      [{ every: 0, unit: 'year' }, { every: 1, unit: 'year' }],
      [{ every: -5, unit: 'day' }, { every: 1, unit: 'day' }],
      [{ every: 'lots', unit: 'day' }, { every: 1, unit: 'day' }],
      [{ unit: 'day' }, { every: 1, unit: 'day' }],
    ];
    for (const [input, want] of cases) {
      expect(validateAndRepairSchedule({ entries: [{ ...good(), repeat: input }] }, ['work']).entries[0].repeat)
        .toEqual(want);
    }
  });

  it('drops a repeat with an unknown unit down to a one-off', () => {
    for (const repeat of [{ every: 2, unit: 'fortnight' }, { every: 2 }, 'weekly', 5]) {
      expect(validateAndRepairSchedule({ entries: [{ ...good(), repeat }] }, ['work']).entries[0].repeat)
        .toBeNull();
    }
  });

  it('normalises end conditions and falls back to never', () => {
    const end = (v) => validateAndRepairSchedule({ entries: [{ ...good(), end: v }] }, ['work']).entries[0].end;
    expect(end({ type: 'count', n: 5 })).toEqual({ type: 'count', n: 5 });
    expect(end({ type: 'count', n: '5' })).toEqual({ type: 'count', n: 5 });
    expect(end({ type: 'until', date: '2030-01-01' })).toEqual({ type: 'until', date: '2030-01-01' });
    expect(end({ type: 'count', n: 0 })).toEqual({ type: 'never' });
    expect(end({ type: 'until', date: '2030-02-31' })).toEqual({ type: 'never' });
    expect(end({ type: 'forever' })).toEqual({ type: 'never' });
    expect(end(undefined)).toEqual({ type: 'never' });
  });

  it('normalises the cursor fields', () => {
    const out = validateAndRepairSchedule({ entries: [{
      ...good(),
      plantedThrough: 'someday',
      planted: ['2026-05-05', 'nope', '2026-01-01', '2026-05-05', 17],
      _ts: 'recently',
    }] }, ['work']).entries[0];
    expect(out.plantedThrough).toBeNull();
    expect(out.planted).toEqual(['2026-01-01', '2026-05-05']);
    expect(out._ts).toBe(0);
  });

  it('sanitises priority and clips an over-long label', () => {
    const out = validateAndRepairSchedule({ entries: [
      { ...good(), priority: 'urgent' },
      { ...good(), id: 's2', label: 'x'.repeat(500) },
    ] }, ['work']).entries;
    expect(out[0].priority).toBe('normal');
    expect(out[1].label).toHaveLength(200);
  });

  it('drops tombstoned and duplicate entries', () => {
    const raw = {
      entries: [good(), { ...good(), label: 'Dupe' }, { ...good(), id: 's2' }],
      tombstones: ['s2', 's2', 3, ''],
    };
    const out = validateAndRepairSchedule(raw, ['work']);
    expect(out.entries.map(e => e.id)).toEqual(['s1']);
    expect(out.entries[0].label).toBe('Tax return');
    expect(out.tombstones).toEqual(['s2']);
  });

  it('carries no unknown fields through from a tampered record', () => {
    // JSON.parse, not a literal: a literal __proto__ key sets the prototype
    // instead of creating the own property a tampered Drive file would carry.
    const tampered = JSON.parse('{"__proto__":{"polluted":true},"evil":"<img onerror=1>"}');
    const raw = { entries: [Object.assign(tampered, good())] };
    const out = validateAndRepairSchedule(raw, ['work']).entries[0];
    expect(out.evil).toBeUndefined();
    expect({}.polluted).toBeUndefined();
    expect(Object.keys(out).sort()).toEqual([
      '_ts', 'anchor', 'branch', 'end', 'id', 'label', 'path', 'planted', 'plantedThrough', 'priority',
      'repeat',
    ]);
  });
});

describe('Schedule store - occurrenceNodeId', () => {
  it('is deterministic for the same inputs', () => {
    expect(occurrenceNodeId('s1', '2026-03-31')).toBe(occurrenceNodeId('s1', '2026-03-31'));
  });

  it('is shaped exactly like a genId() result', () => {
    const shape = /^n[0-9a-f]{12}$/;
    expect(occurrenceNodeId('s1', '2026-03-31')).toMatch(shape);
    expect(genId()).toMatch(shape);
    for (const d of ['2026-01-01', '2026-12-31', '2030-06-15']) {
      expect(occurrenceNodeId('entry-with-a-very-long-identifier', d)).toMatch(shape);
    }
  });

  it('separates the entry id from the date so neighbours cannot collide', () => {
    expect(occurrenceNodeId('s1', '2026-03-31')).not.toBe(occurrenceNodeId('s1 2026', '-03-31'));
    expect(occurrenceNodeId('s1', '2026-03-31')).not.toBe(occurrenceNodeId('s2', '2026-03-31'));
    expect(occurrenceNodeId('s1', '2026-03-31')).not.toBe(occurrenceNodeId('s1', '2026-04-01'));
  });

  it('produces distinct ids across a decade of daily occurrences', () => {
    const ids = new Set();
    let n = 0;
    for (const entryId of ['s1', 's2', 's3']) {
      for (const date of occurrencesInRange(
        { id: entryId, anchor: '2026-01-01', repeat: { every: 1, unit: 'day' }, end: { type: 'never' } },
        '2026-01-01', '2035-12-31')) {
        ids.add(occurrenceNodeId(entryId, date));
        n++;
      }
    }
    expect(n).toBeGreaterThan(3000);
    expect(ids.size).toBe(n);
  });
});

describe('Schedule store - persistence', () => {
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
    _state.setSchedule(emptySchedule());
    _state.set({ nodes: [
      { id: 'center', type: 'center' },
      { id: 'work', type: 'branch', parent: 'center', label: 'Work', children: [] },
      { id: 'me', type: 'branch', parent: 'center', label: 'Me', children: [] },
    ] });
  });

  afterEach(() => {
    _state.useRealIDB(false);
    _state.setSchedule(emptySchedule());
  });

  it('returns an empty schedule when no record exists, without throwing', async () => {
    await expect(loadSchedule()).resolves.toEqual(emptySchedule());
  });

  it('round-trips entries through IndexedDB', async () => {
    const entry = {
      id: 's1', label: 'Roadworthy check', branch: 'me', priority: 'critical',
      path: [],
      anchor: '2026-09-14', repeat: { every: 2, unit: 'year' }, end: { type: 'count', n: 5 },
      plantedThrough: null, planted: [], _ts: 99,
    };
    expect(await saveSchedule({ entries: [entry], tombstones: [], crdtVersion: 1 })).toBe(true);
    _state.setSchedule(emptySchedule());
    const loaded = await loadSchedule();
    expect(loaded.entries).toEqual([entry]);
    expect(loaded.crdtVersion).toBe(1);
  });

  it('repairs a corrupt stored record instead of throwing', async () => {
    await saveValueIDB('schedule', { entries: [
      { id: 's1', label: 'Keep me', branch: 'ghost', anchor: '2026-05-01', repeat: { every: '2', unit: 'week' } },
      { id: 's2', label: '', anchor: '2026-05-01' },
    ], tombstones: 'not an array' });
    const loaded = await loadSchedule();
    expect(loaded.entries.map(e => e.id)).toEqual(['s1']);
    expect(loaded.entries[0].branch).toBe('work'); // re-homed onto the first branch
    expect(loaded.entries[0].repeat).toEqual({ every: 2, unit: 'week' });
    expect(loaded.tombstones).toEqual([]);
  });

  it('turns a stored value that is not a record into an empty schedule', async () => {
    await saveValueIDB('schedule', 'garbage');
    expect(await loadSchedule()).toEqual(emptySchedule());
    await saveValueIDB('schedule', 42);
    expect(await loadSchedule()).toEqual(emptySchedule());
  });

  it('writes the schedule without writing any week record', async () => {
    await saveWeekIDB('2026-20', { nodes: [{ id: 'center', type: 'center' }] });
    const before = await loadWeekIDB('2026-20');
    await saveSchedule({ entries: [{
      id: 's1', label: 'Bill', branch: 'work', priority: 'normal', anchor: '2026-05-20',
      repeat: null, end: { type: 'never' }, plantedThrough: null, planted: [], _ts: 1,
    }], tombstones: [], crdtVersion: 0 });
    expect(await loadWeekIDB('2026-20')).toEqual(before);
    expect(await listWeekKeysIDB()).toEqual(['2026-20']);
  });

  it('writes a week record without touching the schedule', async () => {
    await saveSchedule({ entries: [{
      id: 's1', label: 'Bill', branch: 'work', priority: 'normal', anchor: '2026-05-20',
      repeat: null, end: { type: 'never' }, plantedThrough: null, planted: [], _ts: 1,
    }], tombstones: [], crdtVersion: 0 });
    const before = await loadValueIDB('schedule');
    await saveWeekIDB('2026-21', { nodes: [{ id: 'center', type: 'center' }] });
    expect(await loadValueIDB('schedule')).toEqual(before);
  });
});

describe('Materialisation on week open', () => {
  // 2026-W20 runs Mon 2026-05-11 … Sun 2026-05-17.
  const WK = '2026-20';

  const week = () => ({
    nodes: [
      { id: 'center', type: 'center', children: ['work', 'me'] },
      { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [], side: 'left' },
      { id: 'me', type: 'branch', branch: 'me', parent: 'center', label: 'Me', children: [], side: 'right' },
    ],
    tombstones: [],
    crdtVersion: 0,
  });

  const entry = (over = {}) => ({
    id: 's1', label: 'Tax return', branch: 'work', priority: 'normal',
    anchor: '2026-05-13', repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });

  const seed = (...entries) => _state.setSchedule({ entries, tombstones: [], crdtVersion: 0 });
  const occurrences = (data) => data.nodes.filter(n => n.schedId);

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    // Pin "today" well before WK so these cover the plain materialisation pass
    // only; the past-due sweep has its own block below.
    _state.setTodayWeekKey('2026-10');
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.clearTodayWeekKeyOverride();
  });

  it('knows the seven local dates of a week, Monday first', () => {
    expect(weekDayStrings(WK)).toEqual([
      '2026-05-11', '2026-05-12', '2026-05-13', '2026-05-14', '2026-05-15', '2026-05-16', '2026-05-17',
    ]);
  });

  it('plants a due occurrence under its branch on the right weekday', () => {
    seed(entry());
    const data = week();
    expect(materialiseWeek(WK, data)).toBe(true);

    const node = data.nodes.find(n => n.schedId === 's1');
    expect(node.type).toBe('activity');
    // One day is an annotation, never a day child - 2026-05-13 is a Wednesday.
    expect(node.label).toBe('Tax return (We)');
    expect(node.children).toEqual([]);
    expect(data.nodes.filter(n => n.dayChild)).toEqual([]);
    expect(node.parent).toBe('work');
    expect(node.schedDate).toBe('2026-05-13');
    expect(data.nodes.find(n => n.id === 'work').children).toContain(node.id);
  });

  // A copy of the series moved forward from last week keeps its own id and
  // date. It is already the series' item here, so the week's own date does not
  // arrive beside it as a second copy of the same task.
  const carriedCopy = (data, date) => {
    const id = occurrenceNodeId('s1', date);
    data.nodes.push({ id, type: 'activity', branch: 'work', parent: 'work', label: 'Tax return',
      children: [], done: false, schedId: 's1', schedDate: date, _ts: 1 });
    data.nodes.find(n => n.id === 'work').children.push(id);
    return id;
  };

  it('a copy carried in from an earlier week stands in for the week\'s own date', () => {
    seed(entry({ anchor: '2026-05-06', repeat: { every: 1, unit: 'week' } }));
    const data = week();
    const carried = carriedCopy(data, '2026-05-06');

    expect(materialiseWeek(WK, data)).toBe(false);
    expect(occurrences(data).map(n => n.id)).toEqual([carried]);
  });

  it('one carried copy covers one date, the earliest the week still owes', () => {
    seed(entry({ anchor: '2026-05-04', repeat: { every: 1, unit: 'day' } }));
    const data = week();
    carriedCopy(data, '2026-05-08');
    materialiseWeek(WK, data);

    const own = occurrences(data).filter(n => n.schedDate >= '2026-05-11').map(n => n.schedDate);
    expect(own).toEqual(['2026-05-12', '2026-05-13', '2026-05-14', '2026-05-15', '2026-05-16', '2026-05-17']);
  });

  it('copies the comment and the reusable flag onto every occurrence', () => {
    seed(entry({ anchor: '2026-05-11', repeat: { every: 1, unit: 'day' }, comments: 'Bring receipts', reusable: true }));
    const data = week();
    materialiseWeek(WK, data);
    const nodes = occurrences(data);
    expect(nodes).toHaveLength(7);
    expect(nodes.every(n => n.comments === 'Bring receipts' && n.reusable === true)).toBe(true);
  });

  it('plants an inbox entry back into the tray', () => {
    seed(entry({ anchor: '2026-05-11', inbox: true }));
    const data = week();
    materialiseWeek(WK, data);
    const node = occurrences(data)[0];
    expect(node.inbox).toBe(true);
    expect(node.parent).toBe('work');
  });

  it('plants no comment when the entry has none', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const node = occurrences(data)[0];
    expect('comments' in node).toBe(false);
    expect(node.reusable).toBe(false);
    expect('inbox' in node).toBe(false);
  });

  it('carries the entry priority onto the occurrence', () => {
    seed(entry({ priority: 'critical' }));
    const data = week();
    materialiseWeek(WK, data);
    expect(data.nodes.find(n => n.schedId === 's1').priority).toBe('critical');
  });

  it('plants nothing when the occurrence falls outside the week', () => {
    seed(entry({ anchor: '2026-05-18' }));
    const data = week();
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(occurrences(data)).toEqual([]);
  });

  it('leaves a week with no entries byte-identical', () => {
    const data = week();
    const before = JSON.stringify(data);
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('plants every occurrence of a repeating entry that falls in the week', () => {
    seed(entry({ anchor: '2026-05-11', repeat: { every: 2, unit: 'day' } }));
    const data = week();
    materialiseWeek(WK, data);
    expect(occurrences(data).map(n => n.schedDate))
      .toEqual(['2026-05-11', '2026-05-13', '2026-05-15', '2026-05-17']);
  });

  it('is idempotent: a second pass plants nothing', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const after = JSON.stringify(data);
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(JSON.stringify(data)).toBe(after);
    expect(occurrences(data)).toHaveLength(1);
  });

  it('never returns a tombstoned occurrence', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const node = data.nodes.find(n => n.schedId === 's1');
    data.nodes = data.nodes.filter(n => n.id !== node.id);
    data.tombstones = [node.id];

    expect(materialiseWeek(WK, data)).toBe(false);
    expect(occurrences(data)).toEqual([]);
  });

  it('re-homes an occurrence whose branch is missing from this week', () => {
    seed(entry({ branch: 'deleted' }));
    const data = week();
    materialiseWeek(WK, data);
    const node = data.nodes.find(n => n.schedId === 's1');
    expect(node.parent).toBe('work');
    expect(data.nodes.find(n => n.id === 'work').children).toContain(node.id);
  });

  it('plants nothing into a week that has no branches at all', () => {
    seed(entry());
    const data = { nodes: [{ id: 'center', type: 'center', children: [] }], tombstones: [], crdtVersion: 0 };
    expect(materialiseWeek(WK, data)).toBe(false);
  });

  it('records the date in planted without advancing plantedThrough', () => {
    const e = entry();
    seed(e);
    materialiseWeek(WK, week());
    expect(e.planted).toEqual(['2026-05-13']);
    expect(e.plantedThrough).toBeNull();
  });

  it('does not re-record a date already listed as planted', () => {
    const e = entry({ planted: ['2026-05-13'] });
    seed(e);
    materialiseWeek(WK, week());
    expect(e.planted).toEqual(['2026-05-13']);
  });

  it('lets the day win over an Nx label, as a hand-typed "(we)" would', () => {
    seed(entry({ label: 'Pushups (10x)' }));
    const data = week();
    materialiseWeek(WK, data);
    const node = data.nodes.find(n => n.schedId === 's1');
    expect(node.label).toBe('Pushups (10x) (We)');
    expect(data.nodes.filter(n => n.tickChild)).toEqual([]);
  });

  it('converges on one node when two devices materialise the same week alone', () => {
    seed(entry());
    const a = week();
    const b = week();
    materialiseWeek(WK, a);
    materialiseWeek(WK, b);
    a.savedAt = 1000;
    b.savedAt = 2000;

    const merged = mergeWeekData(a, b);
    expect(merged.nodes.filter(n => n.schedId === 's1')).toHaveLength(1);
    const node = merged.nodes.find(n => n.schedId === 's1');
    expect(node.schedDate).toBe('2026-05-13');
    expect(node.children).toEqual([]);
  });

  it('carries schedId and schedDate through validateAndRepair', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const repaired = validateAndRepair(JSON.parse(JSON.stringify(data)));
    const node = repaired.nodes.find(n => n.id === data.nodes.find(x => x.schedId).id);
    expect(node.schedId).toBe('s1');
    expect(node.schedDate).toBe('2026-05-13');
    expect(node.label).toBe('Tax return (We)');
  });

  it('carries schedId and schedDate through a Drive round-trip', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    data.savedAt = 1000;
    // Serialise → parse → migrate → merge, the shape a Drive pull takes.
    const remote = migrateCrdt(JSON.parse(JSON.stringify(data)));
    const merged = mergeWeekData(week(), remote);
    const node = merged.nodes.find(n => n.schedId === 's1');
    expect(node).toBeDefined();
    expect(node.schedDate).toBe('2026-05-13');
    expect(node._ts).toBeGreaterThan(0);
  });

  it('takes no undo snapshot', () => {
    seed(entry());
    _state.reset();
    materialiseWeek(WK, week());
    expect(_state.getUndoStack()).toHaveLength(0);
  });

  it('plants once no matter how the week is opened, and saves the week', async () => {
    seed(entry());
    _state.setLocalStorage('zenit-week-' + WK, week());
    _state.setWeekKey('2026-19');

    await _state.loadAndRender(WK);
    expect(occurrences(_state.get())).toHaveLength(1);

    // Reopening from the persisted record must not plant a second copy.
    await _state.loadAndRender('2026-19');
    await _state.loadAndRender(WK);
    expect(occurrences(_state.get())).toHaveLength(1);
    expect(_state.get().nodes.filter(n => n.dayChild)).toEqual([]);
  });

  // R2: withWeekLock is not re-entrant. Materialisation runs under the lock for
  // the week being opened, so nothing it calls may take that lock again - a
  // re-entrant call would wait on a lock its own caller holds and never resolve.
  it('opens a week under the lock without ever re-taking it', async () => {
    seed(entry());
    _state.setLocalStorage('zenit-week-' + WK, week());
    _state.setWeekKey('2026-19');

    const deadlock = Symbol('deadlock');
    const result = await Promise.race([
      _state.loadAndRender(WK).then(() => 'opened'),
      new Promise(r => setTimeout(() => r(deadlock), 2000)),
    ]);
    expect(result).toBe('opened');
    expect(occurrences(_state.get())).toHaveLength(1);
  });

  it('waits for the lock before planting, so a peer merge cannot interleave', async () => {
    seed(entry());
    _state.setLocalStorage('zenit-week-' + WK, week());
    _state.setWeekKey('2026-19');

    // Hold the week's lock the way a Drive pull or peer-tab merge would.
    let release;
    const held = _state.withWeekLock(WK, () => new Promise(r => { release = r; }));

    const open = _state.loadAndRender(WK);
    // Let the open get as far as it can: it loads the week, then blocks.
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(occurrences(_state.get())).toEqual([]); // nothing planted while held

    release();
    await held;
    await open;
    expect(occurrences(_state.get())).toHaveLength(1);
  });

  // R6: materialisation takes no snapshot, so nothing can undo it. The worry
  // was an undo restoring a state from before the plant - the node would leave
  // with no tombstone, and the next open would re-plant it. It cannot happen:
  // materialisation runs at week open, before any user action in that week, so
  // every snapshot the week can hold was taken after the plant.
  it('survives an undo of a later edit in the same week', async () => {
    seed(entry());
    _state.setLocalStorage('zenit-week-' + WK, week());
    _state.setWeekKey('2026-19');
    await _state.loadAndRender(WK);

    const planted = _state.get().nodes.find(n => n.schedId === 's1');
    expect(planted).toBeDefined();

    // A user edit after the plant, then undo it.
    _state.takeSnapshot();
    const branch = _state.get().nodes.find(n => n.id === 'work');
    branch.label = 'Renamed';
    await undo();

    const after = _state.get().nodes.find(n => n.schedId === 's1');
    expect(after).toBeDefined();
    expect(after.id).toBe(planted.id);
    expect(_state.get().nodes.filter(n => n.schedId === 's1')).toHaveLength(1);
  });

  it('cannot be re-planted as a duplicate after an undo', async () => {
    seed(entry());
    _state.setLocalStorage('zenit-week-' + WK, week());
    _state.setWeekKey('2026-19');
    await _state.loadAndRender(WK);

    _state.takeSnapshot();
    _state.get().nodes.find(n => n.id === 'work').label = 'Renamed';
    await undo();

    // Reopening after the undo must still find the occurrence already there.
    await _state.loadAndRender('2026-19');
    await _state.loadAndRender(WK);
    expect(_state.get().nodes.filter(n => n.schedId === 's1')).toHaveLength(1);
  });

  it('leaves a week untouched on open when the schedule is empty', async () => {
    _state.setLocalStorage('zenit-week-' + WK, week());
    _state.setWeekKey('2026-19');
    await _state.loadAndRender(WK);
    expect(occurrences(_state.get())).toEqual([]);
    expect(_state.get().nodes.filter(n => n.dayChild)).toEqual([]);
  });
});

describe('Send to date…', () => {
  const WK = '2026-20';
  freezeToday('2026-05-11');

  const seedWeek = () => {
    _state.set({
      nodes: [
        { id: 'center', type: 'center', children: ['work'] },
        { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: ['a1', 'a2'] },
        { id: 'a1', type: 'activity', branch: 'work', parent: 'work', label: 'Pay tax', priority: 'high', children: [] },
        { id: 'a2', type: 'activity', branch: 'work', parent: 'work', label: 'Big project', children: ['a3'] },
        { id: 'a3', type: 'activity', branch: 'work', parent: 'a2', label: 'Sub-task', children: [] },
      ],
      tombstones: [],
      crdtVersion: 0,
    });
  };

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    seedWeek();
  });

  afterEach(() => _state.setSchedule(emptySchedule()));

  it('offers the menu entry for any real activity, with or without children', () => {
    expect(canSendToDate(findNode('a1'))).toBe(true);
    expect(canSendToDate(findNode('a2'))).toBe(true); // its sub-task travels too
    expect(canSendToDate(findNode('work'))).toBe(false);
    expect(canSendToDate({ type: 'center' })).toBe(false);
    expect(canSendToDate({ type: 'counter' })).toBe(false);
    expect(canSendToDate({ type: 'activity', tickChild: true, children: [] })).toBe(false);
    expect(canSendToDate({ type: 'activity', dayChild: true, children: [] })).toBe(false);
    expect(canSendToDate({ type: 'activity', inbox: true, children: [] })).toBe(true);
  });

  it('moves the node out of the week and creates an entry carrying its state', () => {
    const entry = sendEntry('a1', { date: '2026-09-14', unit: null });

    expect(findNode('a1')).toBeUndefined();
    expect(_state.get().nodes.find(n => n.label === 'Pay tax')).toBeUndefined();
    expect(_state.get().nodes.find(n => n.id === 'work').children).not.toContain('a1');
    expect(_state.get().tombstones).toContain('a1');

    expect(_state.getSchedule().entries).toHaveLength(1);
    expect(entry.label).toBe('Pay tax');
    expect(entry.branch).toBe('work');
    expect(entry.priority).toBe('high');
    expect(entry.anchor).toBe('2026-09-14');
    expect(entry.repeat).toBeNull();
    expect(entry.end).toEqual({ type: 'never' });
  });

  it('carries the comment and the reusable flag onto the entry', () => {
    findNode('a1').comments = '# Notes\n- bring receipts';
    findNode('a1').reusable = true;
    const entry = sendEntry('a1', { date: '2026-09-14', unit: null });
    expect(entry.comments).toBe('# Notes\n- bring receipts');
    expect(entry.reusable).toBe(true);
  });

  it('writes neither field when the task has none', () => {
    const entry = sendEntry('a1', { date: '2026-09-14', unit: null });
    expect('comments' in entry).toBe(false);
    expect('reusable' in entry).toBe(false);
    expect('inbox' in entry).toBe(false);
  });

  it('sends an inbox item and keeps the flag on the entry', () => {
    findNode('a1').inbox = true;
    const entry = sendEntry('a1', { date: '2026-09-14', unit: null });
    expect(entry.inbox).toBe(true);
    expect(entry.path).toEqual([]);
    expect(findNode('a1')).toBeUndefined();
  });

  it('refuses an end date before the anchor', () => {
    // Such a series yields nothing: the node would leave the week and never
    // arrive anywhere.
    expect(sendEntry('a1', {
      date: '2026-09-14', every: 1, unit: 'week', endType: 'until', endDate: '2026-09-01',
    })).toBeNull();
    expect(findNode('a1')).toBeDefined();
    expect(_state.getSchedule().entries).toHaveLength(0);
  });

  it('accepts an end date equal to the anchor - a series of one', () => {
    const e = sendEntry('a1', {
      date: '2026-09-14', every: 1, unit: 'week', endType: 'until', endDate: '2026-09-14',
    });
    expect(e.end).toEqual({ type: 'until', date: '2026-09-14' });
    expect(occurrencesInRange(e, '2026-09-01', '2027-01-01')).toEqual(['2026-09-14']);
  });

  it('refuses a date already past and leaves the node alone', () => {
    // Frozen today is 2026-05-11.
    expect(sendEntry('a1', { date: '2026-05-10', unit: null })).toBeNull();
    expect(findNode('a1')).toBeDefined();
    expect(_state.getSchedule().entries).toHaveLength(0);
  });

  it('retags the node in place for a date inside this week', () => {
    // Tuesday of the week already open - the weekday selector's job, not the
    // schedule's. Nothing leaves the week and no entry is written.
    expect(sendNodeToDate('a1', { date: '2026-05-12', unit: null })).toEqual([]);
    expect(_state.getSchedule().entries).toEqual([]);
    expect(nodeDisplayLabel(findNode('a1'))).toBe('Pay tax (Tu)');
    expect(findNode('work').children).toContain('a1');
  });

  it('keeps a parent whole when it is retagged rather than sent', () => {
    expect(sendNodeToDate('a2', { date: '2026-05-12', unit: null })).toEqual([]);
    expect(findNode('a2').label).toBe('Big project (Tu)');
    expect(findNode('a2').children).toEqual(['a3']);
    expect(findNode('a3')).toBeDefined();
  });

  it('sends a repeating series even when it starts inside this week', () => {
    const entries = sendNodeToDate('a1', { date: '2026-05-12', unit: 'week', every: '1' });
    expect(entries).toHaveLength(1);
    expect(findNode('a1')).toBeUndefined();
  });

  it('drops the weekday tag from the label it captures', () => {
    // The date is the schedule now; a "(we)" left in the label would ride into
    // every planted occurrence and fight the day the date gives it there.
    findNode('a1').label = 'Pay tax (we)';
    const entry = sendEntry('a1', { date: '2026-09-21', unit: null });
    expect(entry.label).toBe('Pay tax');
  });

  it('keeps a label that is nothing but a day group', () => {
    findNode('a1').label = '(we)';
    const entry = sendEntry('a1', { date: '2026-09-21', unit: null });
    expect(entry.label).toBe('(we)');
  });

  it('leaves no copy or stub behind', () => {
    const before = _state.get().nodes.length;
    sendEntry('a1', { date: '2026-09-14', unit: null });
    const nodes = _state.get().nodes;
    expect(nodes).toHaveLength(before - 1);
    expect(nodes.map(n => n.label).filter(Boolean)).toEqual(['Work', 'Big project', 'Sub-task']);
  });

  it('records the repeat rule and end condition from the dialog', () => {
    const e = sendEntry('a1', { date: '2026-09-14', every: '2', unit: 'month', endType: 'count', endCount: '6' });
    expect(e.repeat).toEqual({ every: 2, unit: 'month' });
    expect(e.end).toEqual({ type: 'count', n: 6 });

    seedWeek();
    const u = sendEntry('a1', { date: '2026-09-14', every: 1, unit: 'year', endType: 'until', endDate: '2030-01-01' });
    expect(u.end).toEqual({ type: 'until', date: '2030-01-01' });
  });

  it('ignores an end condition when there is no repeat', () => {
    const e = sendEntry('a1', { date: '2026-09-14', unit: null, endType: 'count', endCount: '6' });
    expect(e.repeat).toBeNull();
    expect(e.end).toEqual({ type: 'never' });
  });

  it('refuses an invalid date', () => {
    expect(sendEntry('a1', { date: '2026-02-30', unit: null })).toBeNull();
    expect(sendEntry('a1', { date: 'soon', unit: null })).toBeNull();
    expect(findNode('a1')).toBeDefined();
    expect(_state.getSchedule().entries).toEqual([]);
  });

  it('arrives in the target week when that week is opened', async () => {
    const e = sendEntry('a1', { date: '2026-05-20', unit: null }); // next week
    await saveWeek(WK, _state.get());

    _state.setWeekKey('2026-19');
    await _state.loadAndRender('2026-21');
    const arrived = _state.get().nodes.find(n => n.schedId === e.id);
    expect(arrived.label).toBe('Pay tax (We)');
    expect(arrived.priority).toBe('high');
    expect(arrived.schedDate).toBe('2026-05-20');
  });

  it('takes an already-planted occurrence out of its week when the send is undone', async () => {
    const e = sendEntry('a1', { date: '2026-05-20', unit: null }); // next week
    await saveWeek(WK, _state.get());

    // Visiting the target week plants it there and writes that week's record.
    await _state.loadAndRender('2026-21');
    expect((await loadWeek('2026-21')).nodes.some(n => n.schedId === e.id)).toBe(true);

    await _state.loadAndRender(WK);
    await undo();

    expect(findNode('a1')).toBeDefined();
    const undone = await loadWeek('2026-21');
    expect(undone.nodes.some(n => n.schedId === e.id)).toBe(false);
    expect(undone.tombstones).toContain(occurrenceNodeId(e.id, '2026-05-20'));

    // Redo lifts the burial, so reopening that week delivers it again.
    await redo();
    await _state.loadAndRender('2026-21');
    expect(_state.get().nodes.some(n => n.schedId === e.id)).toBe(true);
  });

  it('takes down the scaffolding it put up when the send is undone', async () => {
    // 'Big project' has a sub-task, so the send writes one leaf entry and the
    // parent is rebuilt in the target week as scaffolding.
    expect(sendNodeToDate('a2', { date: '2026-05-20', unit: null })).toHaveLength(1);
    await saveWeek(WK, _state.get());

    await _state.loadAndRender('2026-21');
    expect(_state.get().nodes.filter(n => n.schedId)).toHaveLength(1);
    expect(_state.get().nodes.some(n => n.label === 'Big project')).toBe(true);

    await _state.loadAndRender(WK);
    await undo();

    const undone = await loadWeek('2026-21');
    expect(undone.nodes.some(n => n.schedId)).toBe(false);
    // The husk goes with it - an empty parent is not what the week looked like.
    expect(undone.nodes.some(n => n.label === 'Big project')).toBe(false);

    await redo();
    await _state.loadAndRender('2026-21');
    expect(_state.get().nodes.filter(n => n.schedId)).toHaveLength(1);
    expect(_state.get().nodes.some(n => n.label === 'Big project')).toBe(true);
  });

  it('rebuilds the same scaffolding when the send is repeated after an undo', async () => {
    sendNodeToDate('a2', { date: '2026-05-20', unit: null });
    await saveWeek(WK, _state.get());
    await _state.loadAndRender('2026-21');
    await _state.loadAndRender(WK);
    await undo();

    // A second send down the same path derives the same scaffold id. The undo
    // must not have left a tombstone on it, or the leaves land on the branch.
    sendNodeToDate('a2', { date: '2026-05-20', unit: null });
    await saveWeek(WK, _state.get());
    await _state.loadAndRender('2026-21');

    const again = _state.get();
    const parent = again.nodes.find(n => n.label === 'Big project');
    expect(parent).toBeDefined();
    expect(again.nodes.find(n => n.schedId).parent).toBe(parent.id);
    expect(parent.parent).toBe('work');
  });

  it('leaves a parent the user made standing when the send is undone', async () => {
    // The target week already has its own 'Big project'; the occurrence lands
    // under it by label match, and it is not this send's to take away.
    _state.setLocalStorage('zenit-week-2026-21', {
      nodes: [
        { id: 'center', type: 'center', children: ['work'] },
        { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: ['mine'] },
        { id: 'mine', type: 'activity', branch: 'work', parent: 'work', label: 'Big project', children: [] },
      ],
      tombstones: [],
      crdtVersion: 0,
    });
    sendNodeToDate('a2', { date: '2026-05-20', unit: null });
    await saveWeek(WK, _state.get());

    await _state.loadAndRender('2026-21');
    expect(_state.get().nodes.find(n => n.schedId).parent).toBe('mine');

    await _state.loadAndRender(WK);
    await undo();

    const undone = await loadWeek('2026-21');
    expect(undone.nodes.some(n => n.schedId)).toBe(false);
    expect(undone.nodes.find(n => n.id === 'mine')).toBeDefined();
    expect(undone.nodes.find(n => n.id === 'mine').children).toEqual([]);
  });

  it('reverses both halves in a single undo', async () => {
    const e = sendEntry('a1', { date: '2026-09-14', unit: null });
    expect(_state.getUndoStack()).toHaveLength(1);

    await undo();

    expect(_state.get().nodes.find(n => n.label === 'Pay tax')).toBeDefined();
    expect(_state.getSchedule().entries.find(x => x.id === e.id)).toBeUndefined();
  });

  it('restores the entry on redo', async () => {
    const e = sendEntry('a1', { date: '2026-09-14', unit: null });
    await undo();
    await redo();

    expect(_state.get().nodes.find(n => n.label === 'Pay tax')).toBeUndefined();
    expect(_state.getSchedule().entries.map(x => x.id)).toEqual([e.id]);
  });

  it('leaves entries it did not create alone when undoing', async () => {
    const first = sendEntry('a1', { date: '2026-09-14', unit: null });
    seedWeek();
    const second = sendEntry('a1', { date: '2026-10-14', unit: null });

    await undo();

    const ids = _state.getSchedule().entries.map(x => x.id);
    expect(ids).toEqual([first.id]);
    expect(ids).not.toContain(second.id);
  });
});

describe('Occurrence math - walking backwards', () => {
  const e = (anchor, repeat, end = { type: 'never' }) => ({ id: 'e1', label: 'T', anchor, repeat, end });

  it('finds the last occurrence on or before a date', () => {
    expect(occurrencesBefore(e('2026-01-01', { every: 1, unit: 'week' }), '2026-02-10'))
      .toEqual(['2026-02-05']);
    expect(occurrencesBefore(e('2026-01-08', { every: 1, unit: 'week' }), '2026-01-08'))
      .toEqual(['2026-01-08']);
  });

  it('returns the requested number of trailing occurrences, ascending', () => {
    expect(occurrencesBefore(e('2026-01-01', { every: 1, unit: 'month' }), '2026-06-30', 3))
      .toEqual(['2026-04-01', '2026-05-01', '2026-06-01']);
  });

  it('is empty before the anchor', () => {
    expect(occurrencesBefore(e('2026-06-01', { every: 1, unit: 'day' }), '2026-05-31')).toEqual([]);
  });

  it('stops at a count or until limit rather than at the date asked for', () => {
    expect(occurrencesBefore(e('2026-01-05', { every: 1, unit: 'week' }, { type: 'count', n: 3 }), '2026-12-31'))
      .toEqual(['2026-01-19']);
    expect(occurrencesBefore(e('2026-01-05', { every: 1, unit: 'week' }, { type: 'until', date: '2026-01-19' }), '2026-12-31'))
      .toEqual(['2026-01-19']);
  });

  it('yields the anchor alone for a non-repeating entry', () => {
    expect(occurrencesBefore(e('2026-03-31', null), '2026-12-31', 5)).toEqual(['2026-03-31']);
  });

  it('reaches a decade back in one step, not ten years of them', () => {
    const dates = occurrencesBefore(e('2016-01-01', { every: 1, unit: 'day' }), '2026-01-01', 2);
    expect(dates).toEqual(['2025-12-31', '2026-01-01']);
  });

  it('clamps a month-end anchor when walking back', () => {
    expect(occurrencesBefore(e('2026-01-31', { every: 1, unit: 'month' }), '2026-02-28', 2))
      .toEqual(['2026-01-31', '2026-02-28']);
  });
});

describe('Past-due sweep', () => {
  // 2026-W20 runs Mon 2026-05-11 … Sun 2026-05-17; it is "today" throughout.
  const WK = '2026-20';
  const MONDAY = '2026-05-11';
  const SUNDAY = '2026-05-17';

  const week = () => ({
    nodes: [
      { id: 'center', type: 'center', children: ['work'] },
      { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [] },
    ],
    tombstones: [],
    crdtVersion: 0,
  });

  const entry = (over = {}) => ({
    id: 's1', label: 'Pay the bill', branch: 'work', priority: 'normal',
    anchor: '2026-04-01', repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });

  const seed = (...entries) => _state.setSchedule({ entries, tombstones: [], crdtVersion: 0 });
  const occurrences = (data) => data.nodes.filter(n => n.schedId);

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    _state.setTodayWeekKey(WK);
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.clearTodayWeekKeyOverride();
  });

  it('sweeps a missed occurrence onto this week Monday, keeping its real date', () => {
    seed(entry());
    const data = week();
    expect(materialiseWeek(WK, data)).toBe(true);

    const node = data.nodes.find(n => n.schedId === 's1');
    expect(node.schedDate).toBe('2026-04-01');
    // Swept onto this week's Monday, which the label says and the date does not.
    expect(node.label).toBe('Pay the bill (Mo)');
  });

  it('delivers nothing more when a missed occurrence was already carried in', () => {
    seed(entry({ anchor: '2026-04-29', repeat: { every: 1, unit: 'week' }, plantedThrough: '2026-05-03' }));
    const data = week();
    const id = occurrenceNodeId('s1', '2026-04-29');
    data.nodes.push({ id, type: 'activity', branch: 'work', parent: 'work', label: 'Pay the bill',
      children: [], done: false, schedId: 's1', schedDate: '2026-04-29', _ts: 1 });
    data.nodes.find(n => n.id === 'work').children.push(id);

    materialiseWeek(WK, data);

    expect(occurrences(data).map(n => n.id)).toEqual([id]);
    // The cursor still moves: everything up to this Sunday is accounted for.
    expect(_state.getSchedule().entries[0].plantedThrough).toBe(SUNDAY);
  });

  it('reads as overdue from Tuesday on, through the existing machinery', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    _state.set(data);

    const tuesday = new Date('2026-05-12T09:00:00');
    expect(getOverdueItems(tuesday).some(n => n.schedId === 's1')).toBe(true);
    const monday = new Date('2026-05-11T09:00:00');
    expect(getOverdueItems(monday)).toEqual([]);
  });

  it('advances plantedThrough to this Sunday and prunes planted', () => {
    const e = entry({ planted: ['2026-04-20', '2026-06-01'] });
    seed(e);
    materialiseWeek(WK, week());
    expect(e.plantedThrough).toBe(SUNDAY);
    expect(e.planted).toEqual(['2026-06-01']);
  });

  it('does not sweep an occurrence already listed as planted', () => {
    const e = entry({ planted: ['2026-04-01'] });
    seed(e);
    const data = week();
    expect(occurrences(data)).toEqual([]);
    materialiseWeek(WK, data);
    expect(occurrences(data)).toEqual([]);
    expect(e.plantedThrough).toBe(SUNDAY);
  });

  it('does not sweep anything at or below plantedThrough', () => {
    const e = entry({ plantedThrough: '2026-05-01' });
    seed(e);
    const data = week();
    materialiseWeek(WK, data);
    expect(occurrences(data)).toEqual([]);
  });

  it('produces one item per entry after a year away, not a year of them', () => {
    const e = entry({ anchor: '2025-01-01', repeat: { every: 1, unit: 'day' } });
    seed(e);
    const data = week();
    materialiseWeek(WK, data);

    // One swept item (dated the last missed day) plus the seven that genuinely
    // fall inside this week.
    const swept = occurrences(data).filter(n => n.schedDate < MONDAY);
    expect(swept).toHaveLength(1);
    expect(swept[0].schedDate).toBe('2026-05-10');
    expect(occurrences(data).filter(n => n.schedDate >= MONDAY)).toHaveLength(7);
  });

  it('gives each entry its own swept item', () => {
    seed(entry(), entry({ id: 's2', label: 'Renew pass', anchor: '2026-03-03' }));
    const data = week();
    materialiseWeek(WK, data);
    expect(occurrences(data).map(n => n.schedId).sort()).toEqual(['s1', 's2']);
  });

  it('never sweeps into a past or future week', () => {
    for (const other of ['2026-19', '2026-21']) {
      seed(entry());
      const data = week();
      materialiseWeek(other, data);
      expect(occurrences(data)).toEqual([]);
    }
  });

  it('does not double-plant when the user browsed ahead first', () => {
    // The user opens a future week, the occurrence plants there and is recorded
    // in `planted`; the sweep must not deliver it again when that week is past.
    const e = entry({ anchor: '2026-05-06', plantedThrough: '2026-05-03' });
    seed(e);
    _state.setTodayWeekKey('2026-18');
    const ahead = week();
    materialiseWeek('2026-19', ahead); // week of 2026-05-04 … 05-10
    expect(occurrences(ahead)).toHaveLength(1);
    expect(e.planted).toEqual(['2026-05-06']);

    _state.setTodayWeekKey(WK);
    const now = week();
    materialiseWeek(WK, now);
    expect(occurrences(now)).toEqual([]);
    expect(e.plantedThrough).toBe(SUNDAY);
  });

  it('is idempotent across repeated opens of the current week', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const after = JSON.stringify(data);
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(JSON.stringify(data)).toBe(after);
  });

  it('never returns a swept occurrence the user deleted', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const ids = data.nodes.filter(n => n.schedId || n.dayChild).map(n => n.id);
    data.nodes = data.nodes.filter(n => !ids.includes(n.id));
    data.tombstones = ids;

    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(occurrences(data)).toEqual([]);
  });
});

describe('Later tab', () => {
  const entry = (over = {}) => ({
    id: 's1', label: 'Pay the bill', branch: 'work', priority: 'normal',
    anchor: '2026-09-14', repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });
  const seed = (...entries) => _state.setSchedule({ entries, tombstones: [], crdtVersion: 0 });

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setLang('en');
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.setLang('en');
  });

  it('sits last in the tab order, after Sunday', () => {
    const order = _state.getAgendaTabOrder();
    expect(order[0]).toBe('overdue');
    expect(order[order.length - 1]).toBe('later');
    expect(order[order.length - 2]).toBe(0); // Sunday
    expect(order).toHaveLength(9);
  });

  it('lists upcoming occurrences in date order across entries', () => {
    seed(
      entry({ id: 's1', label: 'Later one', anchor: '2026-11-02' }),
      entry({ id: 's2', label: 'Sooner', anchor: '2026-09-20' }),
    );
    expect(getLaterOccurrences('2026-09-01').map(r => r.date))
      .toEqual(['2026-09-20', '2026-11-02']);
  });

  it('starts at the given date and ignores what is already past', () => {
    seed(entry({ anchor: '2026-01-05', repeat: { every: 1, unit: 'month' } }));
    const rows = getLaterOccurrences('2026-09-01');
    expect(rows[0].date).toBe('2026-09-05');
    expect(rows.every(r => r.date >= '2026-09-01')).toBe(true);
  });

  it('looks 12 weeks ahead', () => {
    seed(entry({ anchor: '2026-09-01', repeat: { every: 1, unit: 'month' } }));
    const dates = getLaterOccurrences('2026-09-01').map(r => r.date);
    expect(dates).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
  });

  it('shows at most 12 dates of a weekly entry, the 12-week window', () => {
    seed(entry({ anchor: '2026-09-07', repeat: { every: 1, unit: 'week' } }));
    const dates = getLaterOccurrences('2026-09-07').map(r => r.date);
    expect(dates).toHaveLength(12);
    expect(dates[11]).toBe('2026-11-23');
  });

  it('still lists a one-off far past the window', () => {
    seed(entry({ anchor: '2028-02-01' }));
    const rows = getLaterOccurrences('2026-10-19');
    expect(rows.map(r => r.date)).toEqual(['2028-02-01']);
    expect(rows[0].continues).toBe(false);
  });

  it('lists the first date of a repeat with none inside the window', () => {
    seed(entry({ anchor: '2027-06-01', repeat: { every: 2, unit: 'year' } }));
    const rows = getLaterOccurrences('2026-10-19');
    expect(rows.map(r => r.date)).toEqual(['2027-06-01']);
    expect(rows[0].continues).toBe(true);
  });

  it('marks only the last row of an open-ended series as continuing', () => {
    seed(entry({ anchor: '2026-09-07', repeat: { every: 1, unit: 'week' } }));
    const rows = getLaterOccurrences('2026-09-07');
    expect(rows.filter(r => r.continues).map(r => r.date)).toEqual(['2026-11-23']);
  });

  it('does not mark a series that ends inside the window', () => {
    seed(entry({ anchor: '2026-09-07', repeat: { every: 1, unit: 'week' }, end: { type: 'count', n: 3 } }));
    const rows = getLaterOccurrences('2026-09-07');
    expect(rows).toHaveLength(3);
    expect(rows.some(r => r.continues)).toBe(false);
  });

  it('skips a buried first date beyond the window to the next one', async () => {
    seed(entry({ anchor: '2028-02-01', repeat: { every: 1, unit: 'year' } }));
    saveWeek('2028-05', { nodes: [], tombstones: [occurrenceNodeId('s1', '2028-02-01')] });
    await primeLaterBuried(['2028-05']);
    expect(getLaterOccurrences('2026-10-19').map(r => r.date)).toEqual(['2029-02-01']);
  });

  it('caps a daily entry so it cannot bury the yearly ones', () => {
    seed(
      entry({ id: 'daily', label: 'Vitamins', anchor: '2026-09-01', repeat: { every: 1, unit: 'day' } }),
      entry({ id: 'yearly', label: 'Insurance', anchor: '2027-06-01' }),
    );
    const rows = getLaterOccurrences('2026-09-01');
    expect(rows.filter(r => r.entry.id === 'daily')).toHaveLength(12);
    expect(rows.some(r => r.entry.id === 'yearly')).toBe(true);
  });

  it('is empty when nothing is scheduled', () => {
    expect(getLaterOccurrences('2026-09-01')).toEqual([]);
  });

  it('dates a row briefly - weekday, then day and month', () => {
    expect(formatLaterRowDate('2026-11-23', 'en')).toBe('Mo, Nov 23');
    expect(formatLaterRowDate('2026-11-23', 'cs')).toBe('Po 23. 11.');
    expect(formatLaterRowDate('2028-02-01', 'en')).toBe('Tu, Feb 1');
  });

  it('groups by month, with localised month names', () => {
    expect(laterMonthKey('2026-11-02')).toBe('2026-11');
    expect(laterMonthLabel('2026-11')).toBe('November 2026');
    _state.setLang('cs');
    expect(laterMonthLabel('2026-11')).toBe('listopad 2026');
  });

  it('builds a row that carries the id the occurrence would get', () => {
    const e = entry();
    const row = laterRowNode(e, '2026-09-14');
    expect(row.id).toBe(occurrenceNodeId('s1', '2026-09-14'));
    expect(row.label).toBe('Pay the bill');
    expect(row.branch).toBe('work');
    expect(row.schedDate).toBe('2026-09-14');
  });

  it('shows the entry comment, reusable flag and inbox flag on the row', () => {
    const row = laterRowNode(entry({ comments: 'Bring receipts', reusable: true, inbox: true }), '2026-09-14');
    expect(row.comments).toBe('Bring receipts');
    expect(row.reusable).toBe(true);
    expect(row.inbox).toBe(true);
    expect('inbox' in laterRowNode(entry(), '2026-09-14')).toBe(false);
  });

  it('carries priority onto the row but normalises normal away', () => {
    expect(laterRowNode(entry({ priority: 'critical' }), '2026-09-14').priority).toBe('critical');
    expect(laterRowNode(entry(), '2026-09-14').priority).toBeNull();
  });

  it('starts on the Monday after the week today falls in', () => {
    _state.setTodayWeekKey('2026-36');
    try {
      expect(laterFloorDate()).toBe('2026-09-07');
    } finally {
      _state.clearTodayWeekKeyOverride();
    }
  });

  it('anchors on today, not on the week being viewed', () => {
    _state.setTodayWeekKey('2026-36');
    const before = laterFloorDate();
    _state.setWeekKey('2026-40');
    try {
      expect(laterFloorDate()).toBe(before);
    } finally {
      _state.setWeekKey('2026-01');
      _state.clearTodayWeekKeyOverride();
    }
  });

  it('keeps listing an occurrence whose week has already been opened', async () => {
    seed(entry({ anchor: '2026-09-14' }));
    const week = { nodes: [{ id: 'work', type: 'branch', branch: 'work', label: 'Work', children: [] }] };
    // Opening week 38 plants the occurrence; the entry still owes that date, so
    // Later must go on showing it rather than treating delivery as removal.
    expect(materialiseWeek('2026-38', week)).toBe(true);
    await primeLaterBuried(['2026-38']);
    expect(getLaterOccurrences('2026-09-07').map(r => r.date)).toEqual(['2026-09-14']);
  });

  it('drops an occurrence its week has buried', async () => {
    seed(entry({ anchor: '2026-09-14', repeat: { every: 1, unit: 'week' } }));
    saveWeek('2026-38', {
      nodes: [],
      tombstones: [occurrenceNodeId('s1', '2026-09-14')],
    });
    await primeLaterBuried(['2026-38']);
    const dates = getLaterOccurrences('2026-09-07').map(r => r.date);
    expect(dates).not.toContain('2026-09-14');
    expect(dates[0]).toBe('2026-09-21');
  });
});

describe('Editing an entry from the Later tab', () => {
  const WK = '2026-20';
  freezeToday('2026-05-11');
  const entry = (over = {}) => ({
    id: 's1', label: 'Pay the bill', branch: 'work', priority: 'normal',
    anchor: '2026-05-13', repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });
  const week = () => ({
    nodes: [
      { id: 'center', type: 'center', children: ['work'] },
      { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [] },
    ],
    tombstones: [],
    crdtVersion: 0,
  });

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    _state.setTodayWeekKey('2026-10');
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.clearTodayWeekKeyOverride();
  });

  it('rewrites the schedule and leaves label, branch and priority alone', () => {
    const e = entry({ priority: 'high' });
    _state.setSchedule({ entries: [e], tombstones: [], crdtVersion: 0 });

    const out = updateScheduleEntry('s1', {
      date: '2026-07-01', every: '3', unit: 'month', endType: 'count', endCount: '4',
    });
    expect(out.anchor).toBe('2026-07-01');
    expect(out.repeat).toEqual({ every: 3, unit: 'month' });
    expect(out.end).toEqual({ type: 'count', n: 4 });
    expect(out.label).toBe('Pay the bill');
    expect(out.branch).toBe('work');
    expect(out.priority).toBe('high');
  });

  it('renames the entry, affecting future occurrences only', () => {
    const e = entry();
    _state.setSchedule({ entries: [e], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    const plantedLabel = data.nodes.find(n => n.schedId === 's1').label;

    expect(renameScheduleEntry('s1', '  Renewed bill  ')).toBe(true);

    expect(_state.getSchedule().entries[0].label).toBe('Renewed bill');
    // The occurrence already delivered keeps the label its week gave it.
    expect(data.nodes.find(n => n.schedId === 's1').label).toBe(plantedLabel);
  });

  it('refuses an end date before the anchor and leaves the entry whole', () => {
    _state.setSchedule({ entries: [entry({ repeat: { every: 1, unit: 'month' } })], tombstones: [], crdtVersion: 0 });
    expect(updateScheduleEntry('s1', {
      date: '2026-06-01', every: '1', unit: 'month', endType: 'until', endDate: '2026-05-20',
    })).toBeNull();
    const stored = _state.getSchedule().entries[0];
    expect(stored.anchor).toBe('2026-05-13');
    expect(stored.repeat).toEqual({ every: 1, unit: 'month' });
    expect(stored.end).toEqual({ type: 'never' });
  });

  it('refuses to move an anchor further into the past', () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    expect(updateScheduleEntry('s1', { date: '2026-05-01', unit: null })).toBeNull();
    expect(_state.getSchedule().entries[0].anchor).toBe('2026-05-13');
  });

  it('lets a series keep an anchor that is already past', () => {
    // The anchor of a repeating series is where it started, so it is allowed to
    // stay behind today - only moving it back further is refused.
    _state.setSchedule({ entries: [entry({ anchor: '2026-01-05' })], tombstones: [], crdtVersion: 0 });
    const out = updateScheduleEntry('s1', { date: '2026-01-05', every: '1', unit: 'month' });
    expect(out.anchor).toBe('2026-01-05');
    expect(out.repeat).toEqual({ every: 1, unit: 'month' });
  });

  it('drops a weekday tag typed into a rename', () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    expect(renameScheduleEntry('s1', 'Renewed bill (mo)')).toBe(true);
    expect(_state.getSchedule().entries[0].label).toBe('Renewed bill');
    // Stripping down to the label already stored is not a change.
    expect(renameScheduleEntry('s1', 'Renewed bill (we)')).toBe(false);
  });

  it('refuses a blank label rather than storing one repair would drop', () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    expect(renameScheduleEntry('s1', '   ')).toBe(false);
    expect(renameScheduleEntry('s1', '')).toBe(false);
    expect(renameScheduleEntry('nope', 'Anything')).toBe(false);
    expect(_state.getSchedule().entries[0].label).toBe('Pay the bill');
  });

  it('leaves the entry alone when the date dialog is used', () => {
    // Dates are the dialog's business; the label is renamed on the row, the
    // same gesture every other agenda row uses.
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    updateScheduleEntry('s1', { date: '2026-07-01', unit: null });
    expect(_state.getSchedule().entries[0].label).toBe('Pay the bill');
  });

  it('sets the entry priority without touching a materialised node', () => {
    const e = entry();
    _state.setSchedule({ entries: [e], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    const before = data.nodes.find(n => n.schedId === 's1').priority;

    expect(setEntryPriority('s1', 'critical')).toBe(true);

    expect(_state.getSchedule().entries[0].priority).toBe('critical');
    expect(data.nodes.find(n => n.schedId === 's1').priority).toBe(before);
    expect(setEntryPriority('nope', 'high')).toBe(false);
  });

  it('refuses an unknown entry or an invalid date', () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    expect(updateScheduleEntry('nope', { date: '2026-07-01' })).toBeNull();
    expect(updateScheduleEntry('s1', { date: '2026-02-30' })).toBeNull();
    expect(_state.getSchedule().entries[0].anchor).toBe('2026-05-13');
  });

  it('affects future occurrences only - a materialised node is untouched', () => {
    const e = entry();
    _state.setSchedule({ entries: [e], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    const before = JSON.stringify(data.nodes.find(n => n.schedId === 's1'));

    updateScheduleEntry('s1', { date: '2026-07-01', unit: null });

    expect(JSON.stringify(data.nodes.find(n => n.schedId === 's1'))).toBe(before);
    expect(getLaterOccurrences('2026-06-01').map(r => r.date)).toEqual(['2026-07-01']);
  });

  it('never rewrites the entry when the occurrence node is renamed', () => {
    const e = entry();
    _state.setSchedule({ entries: [e], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    _state.set(data);

    const node = _state.get().nodes.find(n => n.schedId === 's1');
    node.label = 'Pay the bill (renamed)';

    expect(_state.getSchedule().entries[0].label).toBe('Pay the bill');
    expect(laterRowNode(_state.getSchedule().entries[0], '2026-05-13').label).toBe('Pay the bill');
  });
});

describe('Delete semantics', () => {
  const WK = '2026-20';
  const DATE = '2026-05-13';

  const entry = (over = {}) => ({
    id: 's1', label: 'Pay the bill', branch: 'work', priority: 'normal',
    anchor: DATE, repeat: { every: 1, unit: 'week' }, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });
  const week = () => ({
    nodes: [
      { id: 'center', type: 'center', children: ['work'] },
      { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [] },
    ],
    tombstones: [],
    crdtVersion: 0,
  });

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    _state.setTodayWeekKey('2026-10');
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.clearTodayWeekKeyOverride();
  });

  it('knows which week owns a date', () => {
    expect(weekKeyForDayString('2026-05-11')).toBe('2026-20'); // Monday
    expect(weekKeyForDayString('2026-05-17')).toBe('2026-20'); // Sunday
    expect(weekKeyForDayString('2026-05-18')).toBe('2026-21');
    expect(weekKeyForDayString('nope')).toBeNull();
  });

  // Deleting an occurrence is the one delete that asks, because "this one" and
  // "the series" are both ordinary readings of the gesture - the same question
  // the Later tab asks from the other end of the task.
  function answerDeleteDialog(run, answer) {
    const real = sandboxGlobal.showAppConfirm;
    let opts = null;
    sandboxGlobal.showAppConfirm = o => { opts = o; };
    try { run(); } finally { sandboxGlobal.showAppConfirm = real; }
    expect(opts).not.toBeNull();
    return opts[answer]();
  }

  it('deleting an occurrence node asks this one or the series', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    _state.set(data);

    const id = _state.get().nodes.find(n => n.schedId === 's1').id;
    await answerDeleteDialog(() => deleteNode(id), 'onSecondary');

    expect(_state.get().nodes.find(n => n.schedId === 's1')).toBeUndefined();
    expect(_state.get().tombstones).toContain(id);
    // The series is untouched, and the week never re-plants it.
    expect(_state.getSchedule().entries).toHaveLength(1);
    expect(materialiseWeek(WK, _state.get())).toBe(false);
  });

  it('answering the series from the map takes the node with it', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    _state.set(data);

    const id = _state.get().nodes.find(n => n.schedId === 's1').id;
    await answerDeleteDialog(() => deleteNode(id), 'onConfirm');

    expect(_state.getSchedule().entries).toHaveLength(0);
    expect(_state.get().nodes.find(n => n.schedId === 's1')).toBeUndefined();
    expect(_state.get().tombstones).toContain(id);
  });

  // The series answer used to find occurrences by the dates of each week, so a
  // copy dated last week but sitting in this one - swept, moved or pulled -
  // survived the delete of the series it belongs to.
  it('answering the series takes a copy dated in another week too, with its day leaf', async () => {
    _state.setTodayWeekKey(WK);
    _state.setSchedule({ entries: [entry({ anchor: '2026-05-06' })], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    const swept = data.nodes.find(n => n.schedDate === '2026-05-06');
    const own = data.nodes.find(n => n.schedDate === DATE);
    expect(swept && own).toBeTruthy();
    swept.children = ['leaf'];
    data.nodes.push({ id: 'leaf', type: 'activity', branch: 'work', parent: swept.id, label: 'Mo',
      dayChild: true, dayIndex: 1, children: [], done: false, _ts: 1 });
    _state.set(data);

    await answerDeleteDialog(() => deleteNode(own.id), 'onConfirm');

    const left = _state.get();
    expect(left.nodes.filter(n => n.schedId === 's1')).toEqual([]);
    expect(left.nodes.find(n => n.id === 'leaf')).toBeUndefined();
    expect(left.tombstones).toEqual(expect.arrayContaining([swept.id, own.id, 'leaf']));
  });

  // A copy Transfer Unfinished carried in keeps the series and date under a new
  // id. "This occurrence" on it removes the copy and leaves the original
  // standing in its own week as that week's history.
  it('this occurrence on a transferred copy never buries the original in its week', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    const own = week();
    materialiseWeek(WK, own);
    saveWeek(WK, own);
    const original = own.nodes.find(n => n.schedId === 's1');

    _state.setWeekKey('2026-21');
    const next = week();
    next.nodes.push({ id: 'copy', type: 'activity', branch: 'work', parent: 'work', label: original.label,
      children: [], done: false, schedId: 's1', schedDate: DATE, _ts: 1 });
    next.nodes.find(n => n.id === 'work').children.push('copy');
    _state.set(next);

    await answerDeleteDialog(() => deleteNode('copy'), 'onSecondary');

    expect(findNode('copy')).toBeFalsy();
    const back = JSON.parse(_state.getLocalStorage('zenit-week-2026-20'));
    expect(back.nodes.some(n => n.id === original.id)).toBe(true);
    expect(back.tombstones).not.toContain(original.id);
  });

  it('knows a one-off from a series, however the repeat ends', () => {
    expect(isSeriesEntry(entry())).toBe(true);
    expect(isSeriesEntry(entry({ repeat: null }))).toBe(false);
    expect(isSeriesEntry(entry({ end: { type: 'count', n: 1 } }))).toBe(false);
    expect(isSeriesEntry(entry({ end: { type: 'count', n: 2 } }))).toBe(true);
    expect(isSeriesEntry(entry({ end: { type: 'until', date: DATE } }))).toBe(false);
    expect(isSeriesEntry(entry({ end: { type: 'until', date: '2026-05-20' } }))).toBe(true);
  });

  // Nothing to choose between: the one occurrence and the whole series are the
  // same task, so the delete just happens.
  it('deletes a one-off occurrence from the map without asking', async () => {
    _state.setSchedule({ entries: [entry({ repeat: null })], tombstones: [], crdtVersion: 0 });
    const data = week();
    materialiseWeek(WK, data);
    _state.set(data);

    const id = _state.get().nodes.find(n => n.schedId === 's1').id;
    const real = sandboxGlobal.showAppConfirm;
    let asked = false;
    sandboxGlobal.showAppConfirm = () => { asked = true; };
    try { await deleteNode(id); } finally { sandboxGlobal.showAppConfirm = real; }

    expect(asked).toBe(false);
    expect(_state.getSchedule().entries).toHaveLength(0);
    expect(_state.get().nodes.find(n => n.schedId === 's1')).toBeUndefined();
  });

  it('deletes a one-off from a Later row without asking', async () => {
    _state.setSchedule({ entries: [entry({ repeat: null })], tombstones: [], crdtVersion: 0 });
    const real = sandboxGlobal.showAppConfirm;
    let asked = false;
    sandboxGlobal.showAppConfirm = () => { asked = true; };
    try { await confirmDeleteOccurrence('s1', DATE); } finally { sandboxGlobal.showAppConfirm = real; }

    expect(asked).toBe(false);
    expect(_state.getSchedule().entries).toHaveLength(0);
  });

  it('deletes an ordinary node without asking', () => {
    _state.set(week());
    const real = sandboxGlobal.showAppConfirm;
    let asked = false;
    sandboxGlobal.showAppConfirm = () => { asked = true; };
    try { deleteNode('work'); } finally { sandboxGlobal.showAppConfirm = real; }
    expect(asked).toBe(false);
  });

  it('deleting one occurrence buries it in the week that owns it', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    _state.set(week());

    expect(await deleteOccurrence('s1', DATE)).toBe(true);

    const ids = [occurrenceNodeId('s1', DATE), occurrenceNodeId('s1', DATE + ':day')];
    expect(_state.get().tombstones).toEqual(expect.arrayContaining(ids));

    // This week now yields nothing, but the series survives - the following
    // week's occurrence still arrives.
    expect(materialiseWeek(WK, _state.get())).toBe(false);
    const next = week();
    expect(materialiseWeek('2026-21', next)).toBe(true);
    expect(next.nodes.filter(n => n.schedId).map(n => n.schedDate)).toEqual(['2026-05-20']);
  });

  it('never re-plants a deleted occurrence, before or after it was due', async () => {
    _state.setSchedule({ entries: [entry({ repeat: null })], tombstones: [], crdtVersion: 0 });
    _state.set(week());
    await deleteOccurrence('s1', DATE);

    const data = _state.get();
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(data.nodes.filter(n => n.schedId)).toEqual([]);
  });

  it('refuses to delete an occurrence of an unknown entry or an invalid date', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    _state.set(week());
    expect(await deleteOccurrence('nope', DATE)).toBe(false);
    expect(await deleteOccurrence('s1', '2026-02-30')).toBe(false);
    expect(_state.get().tombstones).toEqual([]);
  });

  it('deleting the series tombstones the entry', async () => {
    _state.setSchedule({ entries: [entry(), entry({ id: 's2' })], tombstones: [], crdtVersion: 0 });

    expect(await deleteScheduleSeries('s1')).toBe(true);

    const sched = _state.getSchedule();
    expect(sched.entries.map(e => e.id)).toEqual(['s2']);
    expect(sched.tombstones).toEqual(['s1']);
    expect(await deleteScheduleSeries('s1')).toBe(false);
  });

  it('clears occurrences from this week forward and leaves past weeks alone', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    const past = week();
    materialiseWeek(WK, past);              // 2026-20, behind the new "today"
    saveWeek(WK, past);
    const ahead = week();
    materialiseWeek('2026-22', ahead);      // still to come
    saveWeek('2026-22', ahead);
    _state.setTodayWeekKey('2026-21');

    await deleteScheduleSeries('s1');

    const back = JSON.parse(_state.getLocalStorage('zenit-week-2026-20'));
    expect(back.nodes.some(n => n.schedId === 's1')).toBe(true);
    const later = JSON.parse(_state.getLocalStorage('zenit-week-2026-22'));
    expect(later.nodes.some(n => n.schedId === 's1')).toBe(false);
    expect(later.tombstones).toContain(occurrenceNodeId('s1', '2026-05-27'));
  });

  it('never revives a tombstoned entry through repair', () => {
    _state.setSchedule({ entries: [], tombstones: ['s1'], crdtVersion: 0 });
    const repaired = validateAndRepairSchedule(
      { entries: [entry()], tombstones: ['s1'], crdtVersion: 0 }, ['work']);
    expect(repaired.entries).toEqual([]);
    expect(repaired.tombstones).toEqual(['s1']);
  });

  it('stops the series producing anything further', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    await deleteScheduleSeries('s1');
    const data = week();
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(getLaterOccurrences('2026-05-01')).toEqual([]);
  });
});

describe('Schedule Drive sync', () => {
  const entry = (over = {}) => ({
    id: 's1', label: 'Pay the bill', branch: 'work', priority: 'normal',
    anchor: '2026-05-13', repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 100,
    ...over,
  });
  const sched = (entries = [], tombstones = [], crdtVersion = 0) => ({ entries, tombstones, crdtVersion });

  describe('filename mapping', () => {
    it('recognises the schedule key alongside colors and week keys', () => {
      expect(_state.wKeyForDriveFileName('zenit-week-schedule.json')).toBe('schedule');
      expect(_state.wKeyForDriveFileName('zenit-week-colors.json')).toBe('colors');
      expect(_state.wKeyForDriveFileName('zenit-week-2026-20.json')).toBe('2026-20');
      expect(_state.wKeyForDriveFileName('zenit-week-nonsense.json')).toBeNull();
      expect(_state.wKeyForDriveFileName('something-else.json')).toBeNull();
    });
  });

  describe('content hash', () => {
    it('ignores entry order - two devices need not agree on it', () => {
      const a = entry({ id: 'a' });
      const b = entry({ id: 'b' });
      expect(scheduleContentHash(sched([a, b]))).toBe(scheduleContentHash(sched([b, a])));
    });

    it('ignores key order inside an entry', () => {
      const a = { id: 'a', label: 'x', _ts: 1 };
      const b = { _ts: 1, label: 'x', id: 'a' };
      expect(scheduleContentHash(sched([a]))).toBe(scheduleContentHash(sched([b])));
    });

    it('changes when an entry does', () => {
      expect(scheduleContentHash(sched([entry()])))
        .not.toBe(scheduleContentHash(sched([entry({ anchor: '2026-06-01' })])));
      expect(scheduleContentHash(sched([entry()])))
        .not.toBe(scheduleContentHash(sched([entry({ _ts: 200 })])));
    });

    it('changes when a tombstone appears', () => {
      expect(scheduleContentHash(sched([], []))).not.toBe(scheduleContentHash(sched([], ['s1'])));
    });
  });

  describe('merge', () => {
    it('keeps entries only one side has', () => {
      const merged = mergeSchedule(sched([entry({ id: 'a' })]), sched([entry({ id: 'b' })]));
      expect(merged.entries.map(e => e.id).sort()).toEqual(['a', 'b']);
    });

    it('resolves a conflicting entry by _ts, remote winning a tie', () => {
      const local = sched([entry({ label: 'local', _ts: 200 })]);
      const remote = sched([entry({ label: 'remote', _ts: 100 })]);
      expect(mergeSchedule(local, remote).entries[0].label).toBe('local');
      expect(mergeSchedule(sched([entry({ label: 'local', _ts: 100 })]), remote).entries[0].label)
        .toBe('remote');
    });

    it('lets a tombstone beat a live entry from either side', () => {
      const live = sched([entry({ _ts: 999 })]);
      const dead = sched([], ['s1']);
      expect(mergeSchedule(live, dead).entries).toEqual([]);
      expect(mergeSchedule(dead, live).entries).toEqual([]);
    });

    it('unions tombstones and takes the higher crdtVersion', () => {
      const merged = mergeSchedule(sched([], ['a'], 3), sched([], ['b'], 7));
      expect(merged.tombstones.sort()).toEqual(['a', 'b']);
      expect(merged.crdtVersion).toBe(7);
    });

    it('converges regardless of which side is called local', () => {
      const a = sched([entry({ id: 'a', _ts: 100 }), entry({ id: 'shared', label: 'A', _ts: 300 })], ['x']);
      const b = sched([entry({ id: 'b', _ts: 200 }), entry({ id: 'shared', label: 'B', _ts: 100 })], ['y']);
      expect(scheduleContentHash(mergeSchedule(a, b))).toBe(scheduleContentHash(mergeSchedule(b, a)));
    });

    it('survives a missing or malformed side', () => {
      expect(mergeSchedule(null, null)).toEqual(emptySchedule());
      expect(mergeSchedule(sched([entry()]), 'junk').entries).toHaveLength(1);
      expect(mergeSchedule(sched([null, entry(), { label: 'no id' }]), null).entries).toHaveLength(1);
    });

    it('two devices editing different entries offline converge on both edits', () => {
      const base = entry({ id: 'base', label: 'Base', _ts: 10 });
      const deviceA = sched([{ ...base }, entry({ id: 'a', label: 'From A', _ts: 50 })]);
      const deviceB = sched([{ ...base }, entry({ id: 'b', label: 'From B', _ts: 60 })]);

      const onA = mergeSchedule(deviceA, deviceB);
      const onB = mergeSchedule(deviceB, deviceA);
      expect(onA.entries.map(e => e.id).sort()).toEqual(['a', 'b', 'base']);
      expect(scheduleContentHash(onA)).toBe(scheduleContentHash(onB));
    });

    it('a deleted entry stays deleted after a round trip', () => {
      const afterDelete = sched([], ['s1']);
      const stillHasIt = sched([entry()]);
      const once = mergeSchedule(afterDelete, stillHasIt);
      const twice = mergeSchedule(once, stillHasIt);
      expect(twice.entries).toEqual([]);
      expect(twice.tombstones).toEqual(['s1']);
    });
  });
});

// R10: the two files must fail apart. A schedule that cannot be reached is a
// missing convenience; a week that cannot be reached is the user's work.
describe('Schedule and week sync fail independently', () => {
  const seen = [];
  let scheduleStatus = 200;
  let weekStatus = 200;

  const server = setupServer(
    http.get('https://www.googleapis.com/drive/v3/files', () => HttpResponse.json({ files: [] })),
    http.get('https://www.googleapis.com/drive/v3/files/:id', ({ request, params }) => {
      const url = new URL(request.url);
      const isSchedule = params.id === 'file_schedule';
      const status = isSchedule ? scheduleStatus : weekStatus;
      if (url.searchParams.get('alt') === 'media') {
        seen.push({ kind: 'download', id: params.id });
        if (status !== 200) return new HttpResponse(null, { status });
        return HttpResponse.json({ entries: [], tombstones: [], crdtVersion: 0, nodes: [] });
      }
      seen.push({ kind: 'meta', id: params.id });
      if (status !== 200) return new HttpResponse(null, { status });
      return HttpResponse.json({ appProperties: { contentHash: 'remote-hash-' + params.id } });
    }),
    http.patch('https://www.googleapis.com/upload/drive/v3/files/:id', ({ params }) => {
      seen.push({ kind: 'upload', id: params.id });
      const status = params.id === 'file_schedule' ? scheduleStatus : weekStatus;
      if (status !== 200) return new HttpResponse(null, { status });
      return HttpResponse.json({ id: params.id });
    }),
  );

  useMockServer(server);

  beforeEach(() => {
    seen.length = 0;
    scheduleStatus = 200;
    weekStatus = 200;
    _state.clearLocalStorage();
    _state.resetSyncState();
    _state.setAccessToken('test-token');
    _state.setWeekKey('2026-20');
    _state.setDriveFileId('schedule', 'file_schedule');
    _state.setDriveFileId('2026-20', 'file_week');
  });

  afterEach(() => _state.setAccessToken(null));

  it('a failing schedule poll still lets the week check run', async () => {
    scheduleStatus = 500;
    await pollDriveMeta('2026-20');
    expect(seen.some(r => r.id === 'file_schedule')).toBe(true);
    expect(seen.some(r => r.id === 'file_week')).toBe(true);
  });

  it('a failing week poll leaves the schedule state untouched', async () => {
    weekStatus = 500;
    await pollDriveMeta('2026-20');
    expect(seen.some(r => r.id === 'file_schedule')).toBe(true);
  });

  it('a failing schedule upload never marks it synced and never touches a week', async () => {
    scheduleStatus = 500;
    await _state.saveValueIDB('schedule', { entries: [], tombstones: [], crdtVersion: 0 });
    await syncScheduleToDrive();
    expect(seen.every(r => r.id !== 'file_week')).toBe(true);
    // Left unsynced so the next change retries, rather than silently believing
    // the file is up to date.
    expect(_state.getScheduleSyncedHash()).toBeNull();
  });
});


describe('Date formatting', () => {
  it('uses the English medium form, never an all-numeric date', () => {
    // 9/2/2026 is two different days either side of the Atlantic, so the month
    // is always named.
    expect(formatDayLabel('2026-09-02', 'en')).toBe('Sep 2, 2026');
    expect(formatDayLabel('2026-01-31', 'en')).toBe('Jan 31, 2026');
    expect(formatDayLabel('2026-12-01', 'en')).toBe('Dec 1, 2026');
  });

  it('uses the Czech genitive and drops the leading zero', () => {
    expect(formatDayLabel('2026-01-02', 'cs')).toBe('2. ledna 2026');
    expect(formatDayLabel('2026-09-02', 'cs')).toBe('2. září 2026');
    expect(formatDayLabel('2026-12-24', 'cs')).toBe('24. prosince 2026');
  });

  it('never says the nominative month a heading would use', () => {
    // "2. leden 2026" is the mistake this exists to prevent. September is
    // skipped because its two forms are the same word.
    for (let m = 1; m <= 12; m++) {
      if (m === 9) continue;
      const date = `2026-${String(m).padStart(2, '0')}-02`;
      expect(formatDayLabel(date, 'cs')).not.toContain(MONTH_NAMES_NOMINATIVE[m - 1] + ' ');
    }
  });

  it('falls back to English for an unknown language', () => {
    expect(formatDayLabel('2026-09-02', 'de')).toBe('Sep 2, 2026');
  });

  it('returns junk unchanged rather than inventing a date', () => {
    expect(formatDayLabel('2026-02-30', 'en')).toBe('2026-02-30');
    expect(formatDayLabel('', 'en')).toBe('');
    expect(formatDayLabel(null, 'en')).toBe('');
  });

  it('month headings stay nominative - a month named alone is not a date', () => {
    expect(laterMonthLabel('2026-01')).toBe('January 2026');
    _state.setLang('cs');
    expect(laterMonthLabel('2026-01')).toBe('leden 2026');
    expect(formatDayLabel('2026-01-02')).toBe('2. ledna 2026');
    _state.setLang('en');
  });
});

// The nominative list, duplicated here on purpose: the test must fail if the
// genitive list is ever replaced by it.
const MONTH_NAMES_NOMINATIVE = [
  'leden', 'únor', 'březen', 'duben', 'květen', 'červen',
  'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec',
];


describe('Pulling an occurrence into the current week', () => {
  // 2026-W20 is "today"; the occurrence is due in W22 (Mon 2026-05-25).
  const WK = '2026-20';
  const FUTURE = '2026-05-25';

  const entry = (over = {}) => ({
    id: 's1', label: 'Pay the bill', branch: 'work', priority: 'normal',
    anchor: FUTURE, repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });
  const week = () => ({
    nodes: [
      { id: 'center', type: 'center', children: ['work'] },
      { id: 'work', type: 'branch', branch: 'work', parent: 'center', label: 'Work', children: [] },
    ],
    tombstones: [],
    crdtVersion: 0,
  });
  const occurrences = (data) => data.nodes.filter(n => n.schedId);

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    _state.setTodayWeekKey(WK);
    _state.set(week());
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.clearTodayWeekKeyOverride();
  });

  it('plants it here on the chosen weekday, keeping the real date', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });

    expect(await pullOccurrenceIntoWeek('s1', FUTURE, 3)).toBe(true);

    const node = _state.get().nodes.find(n => n.schedId === 's1');
    expect(node.schedDate).toBe(FUTURE); // the day it was really due
    expect(node.label).toBe('Pay the bill (We)'); // Wednesday of this week
  });

  it('buries it in the week that owned it, so it cannot arrive twice', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    await pullOccurrenceIntoWeek('s1', FUTURE, 1);

    // Read the week back as it was stored: the tombstone lives in the record,
    // which is exactly what stops the next open from planting it.
    const owning = JSON.parse(_state.getLocalStorage('zenit-week-2026-22'));
    expect(owning.tombstones).toContain(occurrenceNodeId('s1', FUTURE));
    expect(materialiseWeek('2026-22', owning)).toBe(false);
    expect(occurrences(owning)).toEqual([]);
  });

  it('records it as delivered, and the tombstone drops it from the Later tab', async () => {
    const e = entry();
    _state.setSchedule({ entries: [e], tombstones: [], crdtVersion: 0 });
    expect(getLaterOccurrences('2026-05-11').map(r => r.date)).toEqual([FUTURE]);

    await pullOccurrenceIntoWeek('s1', FUTURE, 1);

    expect(e.planted).toContain(FUTURE);
    // Later reads the owning week's tombstones, which is an async load; a
    // render that beats it lists the row and re-renders once the answer is in.
    await primeLaterBuried([weekKeyForDayString(FUTURE)]);
    console.log('DBG tomb', [...(await _state.sandbox.loadWeekTombstones('2026-22'))], 'rows', JSON.stringify(getLaterOccurrences('2026-05-11').map(r=>r.date)));
    expect(getLaterOccurrences('2026-05-11')).toEqual([]);
  });

  it('leaves the rest of a repeating series alone', async () => {
    _state.setSchedule({
      entries: [entry({ repeat: { every: 1, unit: 'week' } })],
      tombstones: [], crdtVersion: 0,
    });

    await pullOccurrenceIntoWeek('s1', FUTURE, 1);

    // The following week's occurrence is untouched and still arrives.
    const next = week();
    expect(materialiseWeek('2026-23', next)).toBe(true);
    expect(occurrences(next).map(n => n.schedDate)).toEqual(['2026-06-01']);
  });

  it('is idempotent - a second pull plants nothing further', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    await pullOccurrenceIntoWeek('s1', FUTURE, 1);
    const after = _state.get().nodes.length;

    expect(await pullOccurrenceIntoWeek('s1', FUTURE, 1)).toBe(false);
    expect(_state.get().nodes).toHaveLength(after);
  });

  it('refuses an unknown entry or an invalid date', async () => {
    _state.setSchedule({ entries: [entry()], tombstones: [], crdtVersion: 0 });
    expect(await pullOccurrenceIntoWeek('nope', FUTURE, 1)).toBe(false);
    expect(await pullOccurrenceIntoWeek('s1', '2026-02-30', 1)).toBe(false);
    expect(occurrences(_state.get())).toEqual([]);
  });
});



// ─── Leaves and path ──────────────────────────────────────────────────────────
// An entry is one leaf task, because that is what the user acts on: you go for
// a run, then you stretch. Sending a parent writes one entry per leaf below it,
// each carrying the path it hung under, and the shared path is what puts those
// leaves back under one node when the week that owns the date rebuilds them.

describe('Send to date - leaves and path', () => {
  const WK = '2026-20';
  freezeToday('2026-05-11');

  // Me → Health → Running → { Go for a run, Stretching }
  const seedWeek = () => {
    _state.set({
      nodes: [
        { id: 'center', type: 'center', children: ['me'] },
        { id: 'me', type: 'branch', branch: 'me', parent: 'center', label: 'Me', children: ['h1'] },
        { id: 'h1', type: 'activity', branch: 'me', parent: 'me', label: 'Health', children: ['r1'] },
        { id: 'r1', type: 'activity', branch: 'me', parent: 'h1', label: 'Running', priority: 'high', children: ['g1', 's1n'] },
        { id: 'g1', type: 'activity', branch: 'me', parent: 'r1', label: 'Go for a run', priority: 'critical', children: [] },
        { id: 's1n', type: 'activity', branch: 'me', parent: 'r1', label: 'Stretching', children: [] },
      ],
      tombstones: [],
      crdtVersion: 0,
    });
  };

  const addNodes = (...nodes) => {
    const data = _state.get();
    nodes.forEach(n => {
      data.nodes.push(n);
      data.nodes.find(x => x.id === n.parent).children.push(n.id);
    });
    _state.set(data);
    return data;
  };

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    seedWeek();
  });

  afterEach(() => _state.setSchedule(emptySchedule()));

  it('writes one entry per leaf, each carrying the path it hung under', () => {
    const entries = sendNodeToDate('r1', { date: '2026-09-15', unit: null });

    expect(entries.map(e => e.label)).toEqual(['Go for a run', 'Stretching']);
    entries.forEach(e => expect(e.path).toEqual(['Health', 'Running']));
    expect(entries.every(e => e.anchor === '2026-09-15')).toBe(true);
    // The parent leaves with them - nothing of it stays behind to close twice.
    ['r1', 'g1', 's1n'].forEach(id => expect(findNode(id)).toBeUndefined());
    expect(findNode('h1').children).toEqual([]);
  });

  it('sends a leaf as a single entry with its ancestors', () => {
    const entries = sendNodeToDate('g1', { date: '2026-09-15', unit: null });
    expect(entries).toHaveLength(1);
    expect(entries[0].label).toBe('Go for a run');
    expect(entries[0].path).toEqual(['Health', 'Running']);
    expect(findNode('s1n')).toBeDefined(); // its sibling is untouched
  });

  it('strips the day tag from a path step, as it does from the label', () => {
    const data = _state.get();
    data.nodes.find(n => n.id === 'r1').label = 'Running (fr)';
    _state.set(data);

    const entries = sendNodeToDate('r1', { date: '2026-09-14', unit: null });
    entries.forEach(e => expect(e.path).toEqual(['Health', 'Running']));
  });

  it('records the intermediate levels of a deeper subtree', () => {
    addNodes({ id: 'w1', type: 'activity', branch: 'me', parent: 'g1', label: 'Warm up', children: [] });
    const entries = sendNodeToDate('r1', { date: '2026-09-15', unit: null });
    expect(entries.map(e => [e.label, e.path.join('/')])).toEqual([
      ['Warm up', 'Health/Running/Go for a run'],
      ['Stretching', 'Health/Running'],
    ]);
  });

  it('gives day children, counters and ticks no entry of their own', () => {
    addNodes(
      { id: 'd1', type: 'activity', dayChild: true, dayIndex: 3, branch: 'me', parent: 's1n', label: 'we', children: [] },
      { id: 'c1', type: 'counter', branch: 'me', parent: 's1n', label: '0/5', val: 0, max: 5, children: [] },
      { id: 't1', type: 'activity', tickChild: true, tickIndex: 1, branch: 'me', parent: 'g1', label: '1', children: [] },
    );
    const entries = sendNodeToDate('r1', { date: '2026-09-15', unit: null });
    // Both stay leaves: what hangs off them is the week's own machinery.
    expect(entries.map(e => e.label)).toEqual(['Go for a run', 'Stretching']);
  });

  it('gives a leaf without a priority the one the parent was carrying', () => {
    const entries = sendNodeToDate('r1', { date: '2026-09-15', unit: null });
    expect(entries.find(e => e.label === 'Go for a run').priority).toBe('critical');
    expect(entries.find(e => e.label === 'Stretching').priority).toBe('high');
  });

  it('shares one repeat rule and end condition across every entry', () => {
    const entries = sendNodeToDate('r1', {
      date: '2026-09-15', unit: 'week', every: '2', endType: 'count', endCount: '4',
    });
    expect(entries).toHaveLength(2);
    entries.forEach(e => {
      expect(e.repeat).toEqual({ every: 2, unit: 'week' });
      expect(e.end).toEqual({ type: 'count', n: 4 });
    });
  });

  it('keeps only the nearest six ancestors', () => {
    let parent = 'me';
    for (let i = 0; i < 8; i++) {
      addNodes({ id: 'p' + i, type: 'activity', branch: 'me', parent, label: 'L' + i, children: [] });
      parent = 'p' + i;
    }
    addNodes({ id: 'leaf', type: 'activity', branch: 'me', parent, label: 'Leaf', children: [] });

    const entries = sendNodeToDate('leaf', { date: '2026-09-15', unit: null });
    expect(entries[0].path).toEqual(['L2', 'L3', 'L4', 'L5', 'L6', 'L7']);
  });

  it('refuses more than 200 leaves rather than sending some of them', () => {
    for (let i = 0; i < 201; i++) {
      addNodes({ id: 'many' + i, type: 'activity', branch: 'me', parent: 'g1', label: 'M' + i, children: [] });
    }
    expect(sendSubtreeOverCap(findNode('r1'))).toBe(true);
    expect(sendNodeToDate('r1', { date: '2026-09-15', unit: null })).toBeNull();
    expect(findNode('r1')).toBeDefined();
    expect(_state.getSchedule().entries).toEqual([]);
  });

  it('sends a subtree that sits exactly on the cap', () => {
    // 198 more leaves alongside 'Go for a run' and 'Stretching' makes 200.
    for (let i = 0; i < 198; i++) {
      addNodes({ id: 'ok' + i, type: 'activity', branch: 'me', parent: 'r1', label: 'K' + i, children: [] });
    }
    expect(sendSubtreeOverCap(findNode('r1'))).toBe(false);
    expect(sendNodeToDate('r1', { date: '2026-09-15', unit: null })).toHaveLength(200);
  });

  it('reverses the whole send in a single undo', async () => {
    sendNodeToDate('r1', { date: '2026-09-15', unit: null });
    expect(_state.getSchedule().entries).toHaveLength(2);

    await undo();
    expect(_state.getSchedule().entries).toEqual([]);
    expect(findNode('r1').children).toEqual(['g1', 's1n']);
    expect(findNode('g1')).toBeDefined();

    await redo();
    expect(_state.getSchedule().entries).toHaveLength(2);
    expect(findNode('r1')).toBeUndefined();
  });
});

describe('Materialisation - path', () => {
  // 2026-W20 runs Mon 2026-05-11 … Sun 2026-05-17.
  const WK = '2026-20';
  const DATE = '2026-05-13';

  const week = () => ({
    nodes: [
      { id: 'center', type: 'center', children: ['me'] },
      { id: 'me', type: 'branch', branch: 'me', parent: 'center', label: 'Me', children: [], side: 'right' },
    ],
    tombstones: [],
    crdtVersion: 0,
  });

  const entry = (over = {}) => ({
    id: 's1', label: 'Go for a run', branch: 'me', priority: 'normal',
    path: ['Health', 'Running'],
    anchor: DATE, repeat: null, end: { type: 'never' },
    plantedThrough: null, planted: [], _ts: 1,
    ...over,
  });

  const seed = (...entries) => _state.setSchedule({ entries, tombstones: [], crdtVersion: 0 });
  const byLabel = (data, label) => data.nodes.find(n => n.label === label);

  beforeEach(() => {
    _state.clearLocalStorage();
    _state.reset();
    _state.setSchedule(emptySchedule());
    _state.setWeekKey(WK);
    _state.setTodayWeekKey('2026-10');
  });

  afterEach(() => {
    _state.setSchedule(emptySchedule());
    _state.clearTodayWeekKeyOverride();
  });

  it('rebuilds the ancestor chain in the week that owns the date', () => {
    seed(entry());
    const data = week();
    expect(materialiseWeek(WK, data)).toBe(true);

    const health = byLabel(data, 'Health');
    const running = byLabel(data, 'Running');
    const leaf = data.nodes.find(n => n.schedId === 's1');

    expect(health.parent).toBe('me');
    expect(running.parent).toBe(health.id);
    expect(leaf.parent).toBe(running.id);
    expect(leaf.children).toEqual([]);
    expect(leaf.label).toBe('Go for a run (We)');
    // Scaffolding is not an occurrence - only the leaf carries the stamps.
    expect(health.schedId).toBeUndefined();
    expect(running.schedId).toBeUndefined();
  });

  it('puts the leaves of one send back under a single rebuilt parent', () => {
    seed(entry(), entry({ id: 's2', label: 'Stretching' }));
    const data = week();
    materialiseWeek(WK, data);

    expect(data.nodes.filter(n => n.label === 'Running')).toHaveLength(1);
    const running = byLabel(data, 'Running');
    expect(running.children).toHaveLength(2);
    expect(data.nodes.filter(n => n.schedId).map(n => n.parent)).toEqual([running.id, running.id]);
  });

  it('plants under the branch when the entry has no path', () => {
    seed(entry({ path: [] }));
    const data = week();
    materialiseWeek(WK, data);
    expect(data.nodes.find(n => n.schedId === 's1').parent).toBe('me');
  });

  it('reuses the user own ancestor node instead of building a second one', () => {
    seed(entry());
    const data = week();
    data.nodes.push({ id: 'mine', type: 'activity', branch: 'me', parent: 'me', label: '  health (fr) ', children: [] });
    data.nodes.find(n => n.id === 'me').children.push('mine');

    materialiseWeek(WK, data);
    // Matched through its day tag - one Health, not a second one beside it.
    expect(data.nodes.filter(n => /health/i.test(n.label || ''))).toHaveLength(1);
    expect(byLabel(data, 'Running').parent).toBe('mine');
  });

  it('stops at a path step the user has buried and lands one level higher', () => {
    seed(entry());
    const first = week();
    materialiseWeek(WK, first);
    const runningId = byLabel(first, 'Running').id;

    const data = week();
    data.tombstones.push(runningId);
    materialiseWeek(WK, data);

    expect(byLabel(data, 'Running')).toBeUndefined();
    expect(data.nodes.find(n => n.schedId === 's1').parent).toBe(byLabel(data, 'Health').id);
  });

  it('replants nothing when the week is opened again', () => {
    seed(entry());
    const data = week();
    materialiseWeek(WK, data);
    const before = data.nodes.length;
    expect(materialiseWeek(WK, data)).toBe(false);
    expect(data.nodes).toHaveLength(before);
  });

  it('gives two devices the same scaffolding ids', () => {
    seed(entry(), entry({ id: 's2', label: 'Stretching' }));
    const a = week();
    const b = week();
    materialiseWeek(WK, a);
    materialiseWeek(WK, b);
    expect(a.nodes.map(n => n.id).sort()).toEqual(b.nodes.map(n => n.id).sort());
  });

  it('deleting one leaf occurrence leaves its sibling and the scaffolding standing', async () => {
    seed(entry(), entry({ id: 's2', label: 'Stretching' }));
    const data = week();
    materialiseWeek(WK, data);
    _state.set(data);

    expect(await deleteOccurrence('s1', DATE)).toBe(true);

    expect(_state.get().tombstones).toEqual(expect.arrayContaining([
      occurrenceNodeId('s1', DATE), occurrenceNodeId('s1', DATE + ':day'),
    ]));
    expect(_state.get().nodes.find(n => n.schedId === 's1')).toBeUndefined();
    expect(_state.get().nodes.find(n => n.schedId === 's2')).toBeDefined();
    expect(_state.get().nodes.find(n => n.label === 'Running')).toBeDefined();
  });
});
