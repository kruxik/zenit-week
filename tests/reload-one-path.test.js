import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  _state, sandboxGlobal, buildRestorePayload,
  readViewRestore, saveViewStateOnLeave, reloadApp, reloadAppFresh,
} from './setup.js';

// Every reload - browser F5 / Cmd+R / its button, the pull-down
// gesture, the quiet update reload - and a phone waking a killed app go one
// way: saved when the page is hidden or ends, restored at boot when that was
// less than 8 hours ago. These tests pin both halves, and the source guards
// below keep a second path from creeping back in.

const memStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), has: k => m.has(k) };
};

describe('readViewRestore - the way in', () => {
  const KEY = _state.getRestoreKey();
  const HOUR = 60 * 60 * 1000;
  const saved = (over = {}) => JSON.stringify(buildRestorePayload({
    panX: 1, panY: 2, zoom: 1, currentView: 'agenda', currentWeekKey: '2026-40', todayWeekKey: '2026-40',
    hoveredNodeId: null, commentNodeId: 'n1', helpOpen: false, now: 1000, ...over,
  }));
  const read = (raw, { wk = '2026-40', today = '2026-40', now = 2000 } = {}) =>
    readViewRestore({ storage: memStorage({ [KEY]: raw }), currentWeekKey: wk, todayWeekKey: today, now });

  it('restores view, week and open comment, and consumes what was saved', () => {
    const storage = memStorage({ [KEY]: saved() });
    const r = readViewRestore({ storage, currentWeekKey: '2026-40', todayWeekKey: '2026-40', now: 2000 });
    expect(r).toMatchObject({ currentView: 'agenda', currentWeekKey: '2026-40', commentNodeId: 'n1', helpOpen: false, rolled: false });
    expect(storage.has(KEY)).toBe(false);
  });

  it('restores an open Help panel', () => {
    expect(read(saved({ commentNodeId: null, helpOpen: true })).helpOpen).toBe(true);
  });

  it('a cold start within 8 hours restores; a later one starts clean and still consumes', () => {
    expect(read(saved(), { now: 1000 + 8 * HOUR })).not.toBe(null);
    const storage = memStorage({ [KEY]: saved() });
    expect(readViewRestore({ storage, currentWeekKey: '2026-40', todayWeekKey: '2026-40', now: 1001 + 8 * HOUR })).toBe(null);
    expect(storage.has(KEY)).toBe(false);
  });

  it('refuses a payload for another week (a link wins) or garbage', () => {
    expect(read(saved(), { wk: '2026-41', today: '2026-40' })).toBe(null);
    expect(read('{nope')).toBe(null);
  });

  it('with no week to match (the installed app) the saved week is the one to reopen', () => {
    expect(read(saved({ currentWeekKey: '2026-38' }), { wk: null })).toMatchObject({ currentView: 'agenda', currentWeekKey: '2026-38', rolled: false });
    expect(read(saved({ currentWeekKey: 'vision' }), { wk: null })).toBe(null);
  });

  describe('a new week began while away', () => {
    it('opens the week that is current now, on the view that was left', () => {
      // installed app, a tab with no week in its URL, a tab whose URL still names the old week
      for (const wk of [null, '2026-41', '2026-40']) {
        expect(read(saved(), { wk, today: '2026-41' })).toMatchObject({ currentView: 'agenda', currentWeekKey: '2026-41', rolled: true });
      }
    });

    it('a week opened on purpose is not moved', () => {
      const r = read(saved({ currentWeekKey: '2026-38' }), { wk: null, today: '2026-41' });
      expect(r).toMatchObject({ currentWeekKey: '2026-38', rolled: false });
    });

    it('a link to a third week still wins', () => {
      expect(read(saved(), { wk: '2026-30', today: '2026-41' })).toBe(null);
    });

    it('a payload saved before the day was recorded is matched as before', () => {
      const old = JSON.parse(saved()); delete old.todayWeekKey;
      expect(read(JSON.stringify(old), { wk: '2026-41', today: '2026-41' })).toBe(null);
      expect(read(JSON.stringify(old), { wk: '2026-40', today: '2026-41' })).toMatchObject({ currentWeekKey: '2026-40', rolled: false });
    });
  });
});

describe('the way out, and the two ways to reload', () => {
  const KEY = _state.getRestoreKey();
  let reloads;
  let origReload;
  let origNavigator;

  beforeEach(() => {
    reloads = 0;
    origReload = sandboxGlobal.location.reload;
    origNavigator = sandboxGlobal.navigator;
    sandboxGlobal.location.reload = () => { reloads++; };
    _state.setReloadFresh(false);
    _state.setRestoreRead(true);
    sandboxGlobal.localStorage.removeItem(KEY);
  });

  afterEach(() => {
    sandboxGlobal.location.reload = origReload;
    sandboxGlobal.navigator = origNavigator;
    _state.setReloadFresh(false);
    sandboxGlobal.localStorage.removeItem(KEY);
  });

  it('leaving the page saves the view', () => {
    saveViewStateOnLeave();
    const saved = JSON.parse(sandboxGlobal.localStorage.getItem(KEY));
    expect(saved).toMatchObject({ currentWeekKey: expect.any(String), todayWeekKey: expect.any(String), commentNodeId: null, helpOpen: false });
  });

  it('leaving before boot has read the saved view keeps it for the next boot', () => {
    // A second refresh, or the update reload fired by the worker's stale-shell
    // report, can leave while the page still holds only the Start view.
    sandboxGlobal.localStorage.setItem(KEY, '{"view":"left-earlier"}');
    _state.setRestoreRead(false);
    saveViewStateOnLeave();
    expect(sandboxGlobal.localStorage.getItem(KEY)).toBe('{"view":"left-earlier"}');
  });

  it('reading the saved view at boot is what opens the way out', () => {
    _state.setRestoreRead(false);
    readViewRestore({ storage: memStorage(), currentWeekKey: '2026-40', todayWeekKey: '2026-40', now: 2000 });
    saveViewStateOnLeave();
    expect(sandboxGlobal.localStorage.getItem(KEY)).not.toBe(null);
  });

  it('a restored view replaces a Start view of Vision, pending swap included', () => {
    const before = _state.getCurrentView();
    try {
      _state.setBootView('vision');          // Start view: Vision
      expect(_state.getBootIntoVision()).toBe(true);
      _state.setBootView('agenda');          // the reload left the Agenda
      expect(_state.getCurrentView()).toBe('agenda');
      expect(_state.getBootIntoVision()).toBe(false);
      _state.setBootView('vision');
      expect(_state.getCurrentView()).toBe('mindmap');
      expect(_state.getBootIntoVision()).toBe(true);
    } finally {
      _state.clearBootIntoVision();
      _state.setCurrentView(before);
    }
  });

  it('reloadApp reloads the document when there is one to come back to', async () => {
    expect(await reloadApp()).toBe('reloading');
    expect(reloads).toBe(1);
  });

  it('offline with no service worker, reloadApp re-opens the week in place instead', async () => {
    sandboxGlobal.navigator = { ...origNavigator, onLine: false };
    expect(await reloadApp()).toBe('reopened');
    expect(reloads).toBe(0);
  });

  it('sign-out and reset reload fresh: nothing saved on the way out', () => {
    sandboxGlobal.localStorage.setItem(KEY, '{"left":"over"}');
    reloadAppFresh();
    expect(reloads).toBe(1);
    expect(sandboxGlobal.localStorage.getItem(KEY)).toBe(null);
    saveViewStateOnLeave(); // the pagehide that follows
    expect(sandboxGlobal.localStorage.getItem(KEY)).toBe(null);
  });
});

describe('one path - source guards', () => {
  const html = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '..', 'zenit-week.html'), 'utf8');
  const script = html.match(/<script\s+id="app-script">([\s\S]*?)<\/script>/)[1];
  const code = script.replace(/^\s*\/\/.*$/gm, ''); // line comments only
  const body = (name) => {
    const start = code.search(new RegExp(`(?:async\\s+)?function ${name}\\s*\\(`));
    expect(start, `${name} exists`).toBeGreaterThan(-1);
    // The body's brace follows the parameter list - which may itself hold a
    // destructuring `{ … }`, so look for `) {`, not the first brace.
    let depth = 0, i = code.indexOf(') {', start) + 2;
    const from = i;
    for (; i < code.length; i++) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}' && --depth === 0) break;
    }
    return code.slice(from, i + 1);
  };

  it('location.reload() is called in exactly two places: reloadApp and reloadAppFresh', () => {
    expect(code.match(/location\.reload\(\)/g)).toHaveLength(2);
    expect(body('reloadApp')).toContain('location.reload()');
    expect(body('reloadAppFresh')).toContain('location.reload()');
  });

  it('the view is saved in one place, on the two ways a page leaves: hidden and ended', () => {
    expect(code.match(/stashViewStateForReload\(/g)).toHaveLength(2); // definition + saveViewStateOnLeave
    expect(body('saveViewStateOnLeave')).toContain('stashViewStateForReload()');
    expect(code.match(/saveViewStateOnLeave\(?/g)).toHaveLength(3); // definition + the two listeners
    expect(code).toMatch(/addEventListener\('pagehide', saveViewStateOnLeave\)/);
    expect(code).toMatch(/if \(document\.visibilityState === 'hidden'\) saveViewStateOnLeave\(\)/);
  });

  it('boot restores only through readViewRestore', () => {
    expect(code.match(/readViewRestore\(/g)).toHaveLength(2); // definition + boot
    expect(code.match(/getItem\(RESTORE_KEY\)/g)).toHaveLength(1);
    expect(body('readViewRestore')).toContain('getItem(RESTORE_KEY)');
  });

  it('the first paint and boot agree on how long a saved view lives', () => {
    expect(code).toMatch(/RESTORE_TTL_MS\s*=\s*8 \* 60 \* 60 \* 1000;/);
    expect(html).toMatch(/Date\.now\(\) - r\.ts <= 8 \* 60 \* 60 \* 1000/);
  });

  it('boot reopens the comment and Help only after the saved view is applied', () => {
    // switchView closes Help, so a reopen above it would be undone at once.
    const applyView = code.indexOf('switchView(currentView);');
    expect(applyView).toBeGreaterThan(-1);
    expect(code.indexOf('openCommentDialog(_quietRestore.commentNodeId)')).toBeGreaterThan(applyView);
    expect(code.indexOf('if (_quietRestore && _quietRestore.helpOpen) openHelp()')).toBeGreaterThan(applyView);
  });

  it('the pull-down gesture and the quiet update reload use reloadApp', () => {
    expect(body('performPullRefresh')).toContain('reloadApp()');
    expect(body('_fireQuietReload')).toContain('reloadApp()');
    for (const name of ['performPullRefresh', '_fireQuietReload']) {
      expect(body(name)).not.toMatch(/location\.reload|stashViewStateForReload/);
    }
  });

  it('sign-out and reset use reloadAppFresh', () => {
    expect(body('signOutAndClear')).toContain('reloadAppFresh()');
    expect(body('devResetApp')).toContain('reloadAppFresh()');
  });
});
