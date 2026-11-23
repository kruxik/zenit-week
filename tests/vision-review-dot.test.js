import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  _state, openDB, saveValueIDB, switchView, emptyVisionHistory, loadVisionHistory, forgetVisionHistory,
  saveVisionHistory, startVisionReview, pauseVisionReview, discardVisionReview, finishVisionReview,
  recordReviewDecision, centerReviewDotRadius, visionDotReason, refreshVisionDot, readVisionOpened, syncCenterReviewDot,
  _setVisionLookup, setLanguage,
} from './setup.js';

// The dot (spec docs/specs/vision-review.md, 5): one quiet mark on the Vision tab
// and on the center node. Three reasons, one precedence, nothing on a timer, and
// every moving part has an injected clock.

const sb = _state.sandbox;
const DAY = 86400000;
const NOW = Date.parse('2026-11-23T10:00:00.000Z');
const ago = days => NOW - days * DAY;
const iso = ms => new Date(ms).toISOString();
const KEY = 'zenit-week-vision-opened';

const vb = (id, children = [], ts = ago(1)) => ({ id, type: 'branch', branch: id, label: 'Area ' + id, children, side: 'left', _ts: ts, _posTs: 1 });
const act = (id, extra = {}) => ({ id, type: 'activity', branch: 'nvb1', parent: 'nvb1', label: 'L ' + id, children: [], _ts: ago(1), ...extra });

// `n` open intentions in one area, each stamped `age` days ago.
function visionOf(n, age = 1, extra = {}) {
  const ids = Array.from({ length: n }, (_, i) => 'i' + i);
  return {
    nodes: [vb('nvb1', ids, ago(age)), ...ids.map(id => act(id, { _ts: ago(age), ...extra }))],
    tombstones: [], crdtVersion: 1,
  };
}

const btn = () => sb.document.getElementById('vtb-vision');
const hist = (over = {}) => ({ ...emptyVisionHistory(), ...over });
const setOpened = ms => sb.localStorage.setItem(KEY, iso(ms));
const settle = () => _state.settleVisionHistory();

// The vision as the lookup holds it while a week is in view.
async function withVision(record, history = hist()) {
  _state.setMapKind('week');
  await saveVisionHistory(history);
  _setVisionLookup(record);
}

beforeEach(async () => {
  _state.setTipsSeen({ vision: true });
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
  _state.setViewLevel('full');
  _state.setWeekKey('2026-47');
  _state.set({ nodes: [vb('work')], tombstones: [], crdtVersion: 1 });
  forgetVisionHistory();
  _setVisionLookup(null);
  await loadVisionHistory();
});

afterEach(async () => {
  await settle();
  pauseVisionReview();
  if (sb.window.isAppConfirmOpen && sb.window.isAppConfirmOpen()) sb.window.closeAppConfirm();
  forgetVisionHistory();
  _setVisionLookup(null);
  _state.useRealIDB(false);
});

describe('never a guess', () => {
  it('is null while the history is not loaded', async () => {
    await withVision(visionOf(6, 200));
    forgetVisionHistory();
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('is null while the vision is not loaded', async () => {
    await saveVisionHistory(hist({ lastReviewAt: iso(ago(200)) }));
    _setVisionLookup(null);
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('is null for a vision with no intention, whatever the history says', async () => {
    await withVision({ nodes: [vb('nvb1')], tombstones: [], crdtVersion: 1 }, hist({ lastReviewAt: iso(ago(200)) }));
    expect(visionDotReason(NOW)).toBeNull();
    await saveVisionHistory(hist({ current: { id: 'w', startedAt: iso(ago(1)), updatedAt: 1, decisions: {} } }));
    expect(visionDotReason(NOW)).toBeNull();
  });
});

describe('reason 1: a review is due', () => {
  it('shows when the last finished review is more than 91 days old, and not at 91', async () => {
    await withVision(visionOf(2, 1), hist({ lastReviewAt: iso(ago(92)) }));
    setOpened(ago(1));
    expect(visionDotReason(NOW)).toBe('due');
    await saveVisionHistory(hist({ lastReviewAt: iso(ago(91)) }));
    expect(visionDotReason(NOW)).toBeNull();
    await saveVisionHistory(hist({ lastReviewAt: iso(ago(10)) }));
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('with no review yet: needs 5 open intentions and a vision older than 91 days', async () => {
    setOpened(ago(1));
    await withVision(visionOf(5, 92));
    expect(visionDotReason(NOW)).toBe('due');
    _setVisionLookup(visionOf(4, 92));
    expect(visionDotReason(NOW)).toBeNull();
    _setVisionLookup(visionOf(5, 91));
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('counts only open intentions toward the five', async () => {
    setOpened(ago(1));
    const rec = visionOf(5, 92);
    rec.nodes.find(n => n.id === 'i0').dropped = true;
    rec.nodes.find(n => n.id === 'i1').achieved = true;
    await withVision(rec);
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('a vision with nothing open is never due', async () => {
    setOpened(ago(1));
    await withVision(visionOf(3, 200, { dropped: true }), hist({ lastReviewAt: iso(ago(200)) }));
    expect(visionDotReason(NOW)).toBeNull();
  });
});

describe('the playground examples', () => {
  const demoVision = age => visionOf(6, age, { _demo: true });

  it('a vision of untouched examples is never due, at 100 days', async () => {
    setOpened(ago(1));
    await withVision(demoVision(100));
    expect(visionDotReason(NOW)).toBeNull();
    _setVisionLookup(demoVision(100));
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('a paused walk on examples alone still raises the dot', async () => {
    setOpened(ago(1));
    await withVision(demoVision(1), hist({ current: { id: 'w1', startedAt: iso(ago(1)), order: ['i0'], decisions: {} } }));
    expect(visionDotReason(NOW)).toBe('paused');
  });

  it('and never unopened, at 40 days with no stamp or an old one', async () => {
    await withVision(demoVision(40));
    expect(visionDotReason(NOW)).toBeNull();
    setOpened(ago(40));
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('an old example does not age the vision, and a young one does not rejuvenate it', async () => {
    setOpened(ago(1));
    const young = visionOf(5, 1);
    young.nodes.push(act('ex1', { _demo: true, _ts: ago(200) }));
    young.nodes.find(n => n.id === 'nvb1').children.push('ex1');
    await withVision(young);
    expect(visionDotReason(NOW)).toBeNull(); // five own, all a day old
    const old = visionOf(5, 92);
    old.nodes.push(act('ex1', { _demo: true, _ts: ago(1) }));
    old.nodes.find(n => n.id === 'nvb1').children.push('ex1');
    _setVisionLookup(old);
    expect(visionDotReason(NOW)).toBe('due');
  });

  it('their own count alone is not enough', async () => {
    setOpened(ago(1));
    const rec = visionOf(3, 92);
    rec.nodes.push(act('ex1', { _demo: true, _ts: ago(92) }), act('ex2', { _demo: true, _ts: ago(92) }));
    rec.nodes.find(n => n.id === 'nvb1').children.push('ex1', 'ex2');
    await withVision(rec);
    expect(visionDotReason(NOW)).toBeNull(); // 3 own + 2 examples
  });
});

describe('reason 2: a review is paused', () => {
  it('shows while `current` exists and wins over every other reason', async () => {
    await withVision(visionOf(6, 200), hist({
      lastReviewAt: iso(ago(200)),
      current: { id: 'w1', startedAt: iso(ago(2)), updatedAt: 5, decisions: {} },
    }));
    expect(visionDotReason(NOW)).toBe('paused');
  });

  it('is off once the history holds none', async () => {
    await withVision(visionOf(2, 1), hist({ lastReviewAt: iso(ago(5)) }));
    setOpened(ago(1));
    expect(visionDotReason(NOW)).toBeNull();
  });
});

describe('reason 3: the Vision was not opened for 4 weeks', () => {
  it('shows past 28 days since the stamp, not at 28', async () => {
    await withVision(visionOf(1, 1), hist({ lastReviewAt: iso(ago(1)) }));
    setOpened(ago(29));
    expect(visionDotReason(NOW)).toBe('unopened');
    setOpened(ago(28));
    expect(visionDotReason(NOW)).toBeNull();
    setOpened(ago(2));
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('with no stamp on this device it waits for evidence: a vision older than 28 days', async () => {
    await withVision(visionOf(1, 10), hist({ lastReviewAt: iso(ago(1)) }));
    expect(readVisionOpened()).toBeNull();
    expect(visionDotReason(NOW)).toBeNull();
    _setVisionLookup(visionOf(1, 40));
    expect(visionDotReason(NOW)).toBe('unopened');
  });

  it('a garbage stamp counts as no stamp', async () => {
    await withVision(visionOf(1, 10), hist({ lastReviewAt: iso(ago(1)) }));
    sb.localStorage.setItem(KEY, 'yesterday-ish');
    expect(visionDotReason(NOW)).toBeNull();
  });

  it('due is shown ahead of unopened', async () => {
    await withVision(visionOf(1, 1), hist({ lastReviewAt: iso(ago(120)) }));
    setOpened(ago(60));
    expect(visionDotReason(NOW)).toBe('due');
  });

  it('opening the Vision writes the stamp and clears this reason only', async () => {
    await saveValueIDB('vision', visionOf(1, 40));
    await saveVisionHistory(hist({ lastReviewAt: iso(Date.now() - 1 * DAY) }));
    _setVisionLookup(visionOf(1, 40));
    expect(visionDotReason(Date.now())).toBe('unopened');
    await switchView('vision');
    const stamp = readVisionOpened();
    expect(Math.abs(stamp - Date.now())).toBeLessThan(5000);
    expect(visionDotReason(Date.now())).toBeNull();
    expect(btn().classList.contains('has-review-dot')).toBe(false);
  });

  it('opening the Vision does not clear a due review', async () => {
    await saveValueIDB('vision', visionOf(2, 1));
    await saveVisionHistory(hist({ lastReviewAt: iso(Date.now() - 120 * DAY) }));
    _setVisionLookup(visionOf(2, 1));
    await switchView('vision');
    expect(visionDotReason(Date.now())).toBe('due');
    expect(btn().classList.contains('has-review-dot')).toBe(true);
  });
});

describe('finishing or discarding clears reasons 1 and 2', () => {
  async function openVisionWith(record, history) {
    await saveValueIDB('vision', structuredClone(record));
    await saveVisionHistory(history);
    await switchView('vision');
    await loadVisionHistory();
  }

  it('finishing a review clears the due dot', async () => {
    await openVisionWith(visionOf(2, 1), hist({ lastReviewAt: iso(Date.now() - 100 * DAY) }));
    expect(visionDotReason()).toBe('due');
    expect(startVisionReview()).toBe(true);
    expect(visionDotReason()).toBe('paused');
    recordReviewDecision('i0', 'keep');
    recordReviewDecision('i1', 'keep');
    await settle();
    expect(_state.getVisionHistory().current).toBeNull();
    expect(visionDotReason()).toBeNull();
    expect(btn().classList.contains('has-review-dot')).toBe(false);
  });

  it('discarding a paused review clears the paused dot, and a due one stays', async () => {
    await openVisionWith(visionOf(2, 1), hist({ lastReviewAt: iso(Date.now() - 100 * DAY) }));
    startVisionReview();
    pauseVisionReview();
    expect(btn().classList.contains('has-review-dot')).toBe(true);
    expect(visionDotReason()).toBe('paused');
    discardVisionReview();
    // lastReviewAt is untouched by a discard, so the review is still due.
    expect(visionDotReason()).toBe('due');
    await settle();
  });

  it('discarding a first-ever walk leaves no dot', async () => {
    await openVisionWith(visionOf(2, 1), hist());
    startVisionReview();
    pauseVisionReview();
    expect(visionDotReason()).toBe('paused');
    discardVisionReview();
    expect(visionDotReason()).toBeNull();
    await settle();
  });
});

describe('the dot on the tab and the center node', () => {
  it('the tab wears the class with its reason as title and name, in both languages', async () => {
    await withVision(visionOf(2, 1), hist({ lastReviewAt: iso(Date.now() - 100 * DAY) }));
    setOpened(Date.now());
    expect(refreshVisionDot()).toBe('due');
    expect(btn().classList.contains('has-review-dot')).toBe(true);
    expect(btn().title).toBe('Time for a review of the vision');
    expect(btn().getAttribute('aria-label')).toBe('Vision: Time for a review of the vision');
    setLanguage('cs');
    expect(btn().title).toBe('Je čas projít vizi');
    expect(btn().getAttribute('aria-label')).toBe('Vize: Je čas projít vizi');
    setLanguage('en');
    await saveVisionHistory(hist({ lastReviewAt: iso(Date.now() - 5 * DAY) }));
    expect(btn().classList.contains('has-review-dot')).toBe(false);
    expect(btn().title).toBe('');
  });

  it('the center node wears a dot for due and paused, not for unopened', async () => {
    const g = sb.document.createElement('g');
    _state.setMapKind('vision');
    await saveVisionHistory(hist({ lastReviewAt: iso(Date.now() - 100 * DAY) }));
    _setVisionLookup(visionOf(2, 1));
    _state.set(visionOf(2, 1));
    syncCenterReviewDot(g);
    expect(g.children).toHaveLength(1);
    const unopened = sb.document.createElement('g');
    // Unopened is a reason for a week in view: the Vision itself is being looked at.
    _state.setMapKind('week');
    await saveVisionHistory(hist({ lastReviewAt: iso(Date.now() - 1 * DAY) }));
    setOpened(Date.now() - 40 * DAY);
    expect(visionDotReason()).toBe('unopened');
    syncCenterReviewDot(unopened, visionDotReason());
    expect(unopened.children).toHaveLength(0);
  });

  it('a Vision left in view never reads as unopened', async () => {
    await withVision(visionOf(2, 1), hist({ lastReviewAt: iso(Date.now() - 1 * DAY) }));
    setOpened(Date.now() - 40 * DAY);
    expect(visionDotReason()).toBe('unopened');
    _state.setMapKind('vision');
    expect(visionDotReason()).toBeNull();
    _state.setMapKind('week');
  });

  it('the center dot keeps a readable size across zoom and is redrawn by every render', async () => {
    _state.setZoom(0.1);
    expect(centerReviewDotRadius()).toBe(40);
    _state.setZoom(0.32);
    expect(centerReviewDotRadius()).toBeCloseTo(18.75);
    _state.setZoom(2);
    expect(centerReviewDotRadius()).toBe(7);
    _state.setZoom(0.6);
    const html = readFileSync(new URL('../zenit-week.html', import.meta.url), 'utf8');
    const at = html.indexOf('function makeNodeGroup(');
    const body = html.slice(at, html.indexOf('\n}\n', at));
    expect(body).toContain('syncCenterReviewDot(g)');
    const ap = html.indexOf('function applyTransform(');
    expect(html.slice(ap, html.indexOf('\n}\n', ap))).toContain('resizeCenterReviewDot()');
  });

  it('nothing but the class and the title appears: no toast, no dialog', async () => {
    _state.clearToast();
    await withVision(visionOf(6, 200));
    refreshVisionDot();
    expect(_state.getToastText()).toBe('');
    expect(sb.window.isAppConfirmOpen && sb.window.isAppConfirmOpen()).toBeFalsy();
    expect(_state.getReviewBarOn()).toBe(false);
  });
});

describe('where the dot is refreshed', () => {
  it('is called from every place its inputs change, and from no timer', () => {
    const html = readFileSync(new URL('../zenit-week.html', import.meta.url), 'utf8');
    const body = name => {
      const at = html.indexOf('function ' + name + '(');
      return html.slice(at, html.indexOf('\n}\n', at));
    };
    for (const fn of ['_visionLookupChanged', 'loadVisionHistory', 'forgetVisionHistory', 'putVisionHistory',
      'saveVisionHistory', 'mergeRemoteVisionHistory', 'checkDateRollover', 'switchView', 'setLanguage']) {
      expect(body(fn), fn).toContain('refreshVisionDot()');
    }
    expect(html).not.toMatch(/setInterval\([^)]*refreshVisionDot/);
    expect(html).not.toMatch(/setTimeout\([^)]*refreshVisionDot/);
  });

  it('a vision save moves the dot at once', async () => {
    await withVision(visionOf(2, 1), hist({ lastReviewAt: iso(Date.now() - 100 * DAY) }));
    setOpened(Date.now());
    refreshVisionDot();
    expect(btn().classList.contains('has-review-dot')).toBe(true);
    _setVisionLookup({ nodes: [vb('nvb1')], tombstones: [], crdtVersion: 1 });
    expect(btn().classList.contains('has-review-dot')).toBe(false);
  });
});

describe('the per-device open stamp and the wipes', () => {
  const withReload = async (fn, extra = {}) => {
    const loc = sb.location;
    const saved = { hostname: loc.hostname, protocol: loc.protocol, reload: loc.reload };
    Object.assign(loc, { reload() {}, ...extra });
    try { await fn(); } finally { Object.assign(loc, saved); }
  };

  it('the dev reset wipes every zenit-week key and the sign-out keeps only its own list, which does not hold the stamp', () => {
    const html = readFileSync(new URL('../zenit-week.html', import.meta.url), 'utf8');
    const reset = html.slice(html.indexOf('async function devResetApp'), html.indexOf('// TODO: remove after 2026-07-28'));
    expect(reset).toContain("wipeLocalKeys('zenit-week')");
    const keep = html.slice(html.indexOf('const SIGNOUT_PRESERVE_KEYS'), html.indexOf('async function signOutAndClear'));
    expect(keep).not.toContain('VISION_OPENED_KEY');
    expect(keep).not.toContain('vision-opened');
    // Opening the Vision is the only writer: nothing in the wipe path puts it back.
    const writers = html.split('\n').filter(l => l.includes('VISION_OPENED_KEY') && /setItem/.test(l));
    expect(writers).toHaveLength(1);
  });

  // Last: the sign-out deletes the database, which the next test's setup would wait on.
  it('sign-out and clear takes the stamp with the other zenit-week keys, and keeps the preferences', async () => {
    setOpened(Date.now());
    sb.localStorage.setItem('zenit-week-lang', 'cs');
    await withReload(() => sb.signOutAndClear());
    expect(sb.localStorage.getItem(KEY)).toBeNull();
    expect(readVisionOpened()).toBeNull();
    expect(sb.localStorage.getItem('zenit-week-lang')).toBe('cs');
  });
});
