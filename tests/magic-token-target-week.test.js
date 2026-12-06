import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { magicTokenTargetWeek, commitEdit, findNode, _state } from './setup.js';

// A relative-day word names a real date (today, or the day after), so the task
// belongs to that date's ISO week, whatever week is in view. The first relative
// word written decides when there are several.

// Fixed reference dates (local time). 2026-12-06 is the Sunday of ISO week 49.
const SUNDAY_49   = new Date(2026, 11, 6, 10);
const SATURDAY_49 = new Date(2026, 11, 5, 10);
const MONDAY_49   = new Date(2026, 10, 30, 10);
const WEDNESDAY_49 = new Date(2026, 11, 2, 10);
const SUNDAY_53   = new Date(2027, 0, 3, 10); // 2026 has 53 ISO weeks

describe('magicTokenTargetWeek', () => {
  test('Sunday + (tomorrow) → next week', () => {
    expect(magicTokenTargetWeek('Task (tomorrow)', SUNDAY_49)).toBe('2026-50');
  });

  test('Czech (zítra) and ascii (zitra) on Sunday → next week', () => {
    expect(magicTokenTargetWeek('Úkol (zítra)', SUNDAY_49)).toBe('2026-50');
    expect(magicTokenTargetWeek('Úkol (zitra)', SUNDAY_49)).toBe('2026-50');
  });

  test('(today) and (now) → this week, also on a Sunday', () => {
    expect(magicTokenTargetWeek('Task (today)', SUNDAY_49)).toBe('2026-49');
    expect(magicTokenTargetWeek('Task (now)', SUNDAY_49)).toBe('2026-49');
    expect(magicTokenTargetWeek('Úkol (dnes)', WEDNESDAY_49)).toBe('2026-49');
  });

  test('(tomorrow) on any day but Sunday → this week', () => {
    expect(magicTokenTargetWeek('Task (tomorrow)', SATURDAY_49)).toBe('2026-49');
    expect(magicTokenTargetWeek('Task (tomorrow)', MONDAY_49)).toBe('2026-49');
  });

  test('crosses the year boundary', () => {
    expect(magicTokenTargetWeek('Task (tomorrow)', SUNDAY_53)).toBe('2027-01');
    expect(magicTokenTargetWeek('Task (today)', SUNDAY_53)).toBe('2026-53');
  });

  test('the first relative word written decides', () => {
    expect(magicTokenTargetWeek('Run (today, tomorrow)', SUNDAY_49)).toBe('2026-49');
    expect(magicTokenTargetWeek('Run (tomorrow, today)', SUNDAY_49)).toBe('2026-50');
    expect(magicTokenTargetWeek('A (we) B (tomorrow)', SUNDAY_49)).toBe('2026-50');
  });

  test('a concrete day beside a relative word does not decide', () => {
    expect(magicTokenTargetWeek('Task (fr, tomorrow)', SUNDAY_49)).toBe('2026-50');
  });

  test('case-insensitive', () => {
    expect(magicTokenTargetWeek('Task (Tomorrow)', SUNDAY_49)).toBe('2026-50');
  });

  test('no relative word → null', () => {
    expect(magicTokenTargetWeek('Plain task', SUNDAY_49)).toBe(null);
    expect(magicTokenTargetWeek('Task (Mo)', SUNDAY_49)).toBe(null);
    expect(magicTokenTargetWeek('', SUNDAY_49)).toBe(null);
    expect(magicTokenTargetWeek(null, SUNDAY_49)).toBe(null);
  });
});

// The editor moves the task to the week the word points into, counted from the
// real date and not from the week in view.
describe('commitEdit with a relative-day word in another week', () => {
  const activities = wk => {
    const raw = _state.getLocalStorage('zenit-week-' + wk);
    return raw ? JSON.parse(raw).nodes.filter(n => n.type === 'activity') : [];
  };
  const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 10)); };

  function setUp(weekInView, task) {
    _state.clearLocalStorage();
    _state.clearIDBStore();
    const nodes = [
      { id: 'center', type: 'center', label: 'w', children: ['me'], _ts: 0 },
      { id: 'me', type: 'branch', branch: 'me', label: 'me', parent: 'center', children: ['n1'], side: 'left', _ts: 0 },
      { id: 'n1', type: 'activity', branch: 'me', parent: 'me', label: task, children: [],
        done: false, unplanned: false, _ts: 0 },
    ];
    _state.set({ nodes });
    _state.setWeekKey(weekInView);
    _state.reset();
    _state.setLang('en');
    _state.setTodayWeekKey('2026-49');
  }

  function edit(isNew, label) {
    _state.setEditState({ nodeId: 'n1', isNew, originalLabel: findNode('n1')?.label ?? '' }, label);
    commitEdit('none');
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SUNDAY_49);
  });
  afterEach(() => {
    vi.useRealTimers();
    _state.clearTodayWeekKeyOverride();
  });

  test('Sunday, viewing next week, new "(tomorrow)" stays in the week in view on Monday', async () => {
    setUp('2026-50', '');
    edit(true, 'Something (tomorrow)');
    await settle();
    const leaf = findNode('n1')?.children.map(findNode).find(c => c?.dayChild);
    expect(findNode('n1')?.label).toBe('Something');
    expect(leaf?.dayIndex).toBe(1);
    expect(activities('2026-51')).toEqual([]);
  });

  test('Sunday, viewing this week, new "(tomorrow)" moves to next week', async () => {
    setUp('2026-49', '');
    edit(true, 'Something (tomorrow)');
    await settle();
    expect(findNode('n1')).toBeFalsy();
    const moved = activities('2026-50');
    expect(moved.find(n => n.label === 'Something')).toBeTruthy();
    expect(moved.find(n => n.dayChild)?.dayIndex).toBe(1);
  });

  test('viewing next week, new "(today)" moves back to this week', async () => {
    setUp('2026-50', '');
    edit(true, 'Something (today)');
    await settle();
    expect(findNode('n1')).toBeFalsy();
    expect(activities('2026-49').find(n => n.dayChild)?.dayIndex).toBe(0);
  });

  test('Sunday, renaming a task in this week to "(tomorrow)" moves it to next week', async () => {
    setUp('2026-49', 'Something');
    edit(false, 'Something (tomorrow)');
    await settle();
    expect(findNode('n1')).toBeFalsy();
    expect(activities('2026-50').find(n => n.dayChild)?.dayIndex).toBe(1);
  });

  test('"(today, tomorrow)" on Sunday stays in this week', async () => {
    setUp('2026-49', '');
    edit(true, 'Run (today, tomorrow)');
    await settle();
    expect(findNode('n1')).toBeTruthy();
    expect(activities('2026-50')).toEqual([]);
  });

  test('viewing next week, new "(now)" moves to this week and tops today\'s Agenda', async () => {
    setUp('2026-50', '');
    const raw = JSON.parse(_state.getLocalStorage('zenit-week-2026-49') || 'null');
    expect(raw).toBe(null);
    edit(true, 'Call (now)');
    await settle();
    expect(findNode('n1')).toBeFalsy();
    const week = JSON.parse(_state.getLocalStorage('zenit-week-2026-49'));
    const leaf = week.nodes.find(n => n.dayChild);
    expect(leaf?.dayIndex).toBe(0);
    expect(week.agendaOrder?.['0-pending']?.ids?.[0]).toBe(leaf.id);
  });
});
