import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The walk's bar and the comment panel share the screen when a comment is opened
// mid-walk (spec 3.3): the panel wins. Read from the stylesheet, since the test
// DOM does not lay anything out.
const html = readFileSync(resolve(__dirname, '../zenit-week.html'), 'utf8');
const z = name => Number(new RegExp('--' + name + ':\\s*(\\d+)').exec(html)[1]);

describe('the review bar layer', () => {
  it('sits on a root z-index variable below the full-height panels', () => {
    const rule = /#vision-review-bar \{ z-index: var\(--(z-[a-z-]+)\); \}/.exec(html);
    expect(rule).not.toBeNull();
    expect(z(rule[1])).toBeLessThan(z('z-panel'));
  });

  it('climbs to the second rung when the view-level row is open, so the row does not cover its answers', () => {
    // The row sits at --z-chrome, above the bar, and the walk's focus keeps it open.
    expect(html).toMatch(/html\.view-levels-open #vision-review-bar \{ bottom: var\(--stack-l2\); \}/);
  });
});
