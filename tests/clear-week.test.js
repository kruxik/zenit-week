import { describe, it, expect, beforeEach } from 'vitest';
import {
  _state, clearWeek, BRANCH_COLORS, clearExampleTasks, hasDemoActivityNodes, relabelDemoNodes,
  shouldShowPlaygroundNudge, dismissPlaygroundNudge, mergeWeekData,
} from './setup.js';

const mkBranch = (id) => ({ id, type: 'branch', branch: id, label: `My ${id}`, children: [], side: 'left', _ts: 0 });
const mkActivity = (id, parent) => ({ id, type: 'activity', branch: parent, parent, label: id, children: [], done: false, _ts: 0 });

describe('Clear the Week', () => {
  beforeEach(() => {
    const work = mkBranch('work');
    work.children = ['a1'];
    _state.set({ nodes: [work, mkBranch('custom'), mkActivity('a1', 'work')], tombstones: [] });
  });

  it('blank canvas removes every task and keeps the branches', async () => {
    await clearWeek(false);
    const week = _state.get();
    expect(week.nodes.map(n => n.id).sort()).toEqual(['custom', 'work']);
    expect(week.nodes.every(n => n.children.length === 0)).toBe(true);
    expect(week.tombstones).toContain('a1');
  });

  it('playground refills the week with the seed under fresh ids', async () => {
    await clearWeek(true);
    const week = _state.get();
    const seed = _state.getPlaygroundSeed().week.nodes;
    const seedTasks = seed.filter(n => n.type !== 'branch');
    const tasks = week.nodes.filter(n => n.type !== 'branch');

    expect(tasks.length).toBe(seedTasks.length);
    expect(tasks.some(n => n.id === 'a1')).toBe(false);
    // No seed id survives, so no tombstone can ever swallow a task.
    const seedIds = new Set(seedTasks.map(n => n.id));
    expect(tasks.some(n => seedIds.has(n.id))).toBe(false);
    // Marked as examples by the seed id they came from.
    expect(tasks.every(n => seedIds.has(n._demo))).toBe(true);

    // Kept branch reused as it was; user's own branch untouched.
    const work = week.nodes.find(n => n.id === 'work');
    expect(work.label).toBe('My work');
    expect(work.children.length).toBe(seed.find(n => n.id === 'work').children.length);
    expect(week.nodes.find(n => n.id === 'custom').children).toEqual([]);

    // Every link resolves inside the week.
    const ids = new Set(week.nodes.map(n => n.id));
    week.nodes.forEach(n => {
      n.children.forEach(c => expect(ids.has(c)).toBe(true));
      if (n.parent) expect(ids.has(n.parent)).toBe(true);
      if (n.type !== 'branch') expect(ids.has(n.branch)).toBe(true);
    });

    // A seed branch the week lacked arrives under a new id with its color.
    const growth = week.nodes.find(n => n.type === 'branch' && n.id !== 'work' && n.id !== 'custom'
      && !['family', 'me'].includes(n.id) && n.label === 'Growth');
    expect(growth).toBeDefined();
    expect(BRANCH_COLORS[growth.id].main).toBe('#0ACF83');
  });

  it('refilling repeatedly never adds a second copy of a seed branch', async () => {
    await clearWeek(true);
    const first = _state.get().nodes;
    const ids = first.filter(n => n.type === 'branch').map(n => n.id).sort();
    for (let i = 0; i < 4; i++) await clearWeek(true);
    const nodes = _state.get().nodes;
    expect(nodes.filter(n => n.type === 'branch').map(n => n.id).sort()).toEqual(ids);
    expect(nodes.length).toBe(first.length);
  });

  it('refilling removes the duplicate seed branches earlier refills left', async () => {
    const dup = (id, label) => ({ ...mkBranch(id), label });
    _state.set({ nodes: [mkBranch('work'), dup('g1', 'Growth'), dup('g2', 'Rozvoj'), dup('g3', 'Growth')], tombstones: [] });
    await clearWeek(true);
    const week = _state.get();
    const growth = week.nodes.filter(n => n.type === 'branch' && ['Growth', 'Rozvoj'].includes(n.label));
    expect(growth.map(n => n.id)).toEqual(['g1']);
    expect(growth[0].children.length).toBeGreaterThan(0);
    expect(week.tombstones).toEqual(expect.arrayContaining(['g2', 'g3']));
  });

  it('the restarted examples can be cleared again, keeping what the user made', async () => {
    await clearWeek(true);
    expect(hasDemoActivityNodes()).toBe(true);
    const week = _state.get();
    week.nodes.push(mkActivity('mine', 'work'));
    week.nodes.find(n => n.id === 'work').children.push('mine');
    clearExampleTasks();
    expect(hasDemoActivityNodes()).toBe(false);
    expect(_state.get().nodes.filter(n => n.type !== 'branch').map(n => n.id)).toEqual(['mine']);
  });

  it('asks about cleaning up again after a restart, even if it was answered before', async () => {
    _state.resetPlaygroundNudge();
    dismissPlaygroundNudge(true);
    await clearWeek(true);
    expect(shouldShowPlaygroundNudge()).toBe(false);   // nothing of the user's yet
    for (let i = 0; i < 7; i++) _state.get().nodes.push(mkActivity(`u${i}`, 'work'));
    expect(shouldShowPlaygroundNudge()).toBe(true);
    dismissPlaygroundNudge(true);
    expect(shouldShowPlaygroundNudge()).toBe(false);
  });

  it('a merge with a week of real tasks keeps the restarted playground', async () => {
    const other = {
      nodes: [{ ...mkBranch('work'), children: ['real'] }, mkActivity('real', 'work')],
      tombstones: [], savedAt: 1, crdtVersion: 1,
    };
    await clearWeek(true);
    const mine = JSON.parse(JSON.stringify(_state.get()));
    const count = mine.nodes.filter(n => n._demo).length;
    for (const merged of [mergeWeekData(mine, other), mergeWeekData(other, mine)]) {
      expect(merged.nodes.filter(n => n._demo).length).toBe(count);
      expect(merged.nodes.some(n => n.id === 'real')).toBe(true);
    }
  });

  it('restarted examples follow a language switch', async () => {
    await clearWeek(true);
    const task = _state.get().nodes.find(n => n.type !== 'branch' && n._demo);
    const seed = _state.getPlaygroundSeed().week.nodes.find(n => n.id === task._demo);
    task.label = 'stale wording';
    relabelDemoNodes();
    expect(task.label).toBe(seed.label);
  });

  it('offers no clear once only examples holding the user\'s work are left', async () => {
    await clearWeek(true);
    const week = _state.get();
    const child = week.nodes.find(n => n.type === 'activity' && !n.children.length
      && week.nodes.find(p => p.id === n.parent)?.type === 'activity');
    delete child._demo;
    clearExampleTasks();
    expect(_state.get().nodes.some(n => n.type !== 'branch' && n._demo)).toBe(true);
    expect(hasDemoActivityNodes()).toBe(false);
    expect(clearExampleTasks()).toBe(0);
  });
});
