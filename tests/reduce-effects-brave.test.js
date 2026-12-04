import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

// The pre-paint script that tags weak devices with html.reduce-effects. Brave
// reports invented hardware numbers, so there the RAM + core rule must not run.

const html = readFileSync(resolve(__dirname, '..', 'zenit-week.html'), 'utf8');
const script = html.split('<script>').map(s => s.split('</script>')[0])
  .find(s => s.includes("classList.add('reduce-effects')") && s.includes('hardwareConcurrency'));

function run(navigator, queries = {}) {
  const classes = new Set();
  vm.runInNewContext(script, {
    navigator,
    window: { matchMedia: q => ({ matches: !!queries[q] }) },
    document: { documentElement: { classList: { add: c => classes.add(c) } } },
  });
  return classes.has('reduce-effects');
}

describe('reduce-effects weak-device rule', () => {
  it('finds the script', () => expect(script).toBeTruthy());

  it('tags a device reporting 4 GB and 4 cores', () => {
    expect(run({ deviceMemory: 4, hardwareConcurrency: 4 })).toBe(true);
  });

  it('leaves a capable device alone', () => {
    expect(run({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
  });

  it('ignores the reported hardware in Brave', () => {
    expect(run({ brave: {}, deviceMemory: 4, hardwareConcurrency: 4 })).toBe(false);
    expect(run({ brave: {}, deviceMemory: 0.5, hardwareConcurrency: 2 })).toBe(false);
  });

  it('still honours reduced motion in Brave', () => {
    expect(run({ brave: {}, deviceMemory: 8, hardwareConcurrency: 8 },
      { '(prefers-reduced-motion: reduce)': true })).toBe(true);
  });
});
