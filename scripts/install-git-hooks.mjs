#!/usr/bin/env node
// Points git at the tracked hooks in .githooks/ (post-checkout, pre-push).
// Runs as the `prepare` script, so every `npm install` / `npm ci` in a clone
// keeps it set. It never fails an install: in CI, on Vercel, in an npm tarball
// or without git it does nothing.
//
// The path is absolute and names the MAIN checkout, not the current worktree:
// a worktree of an older branch has no .githooks/ of its own, and the hook that
// prepares a new worktree must run before that worktree has anything.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function shouldSkip(env = process.env) {
  return Boolean(env.CI || env.VERCEL || env.ZW_SKIP_GIT_HOOKS);
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

export function installGitHooks(cwd = process.cwd()) {
  if (shouldSkip()) return { skipped: 'ci' };
  let commonDir;
  try {
    commonDir = resolve(cwd, git(['rev-parse', '--git-common-dir'], cwd));
  } catch {
    return { skipped: 'no-git' };
  }
  const hooksDir = join(dirname(commonDir), '.githooks');
  if (!existsSync(hooksDir)) return { skipped: 'no-hooks-dir' };
  let current = '';
  try { current = git(['config', '--get', 'core.hooksPath'], cwd); } catch { /* unset */ }
  if (current === hooksDir) return { hooksDir, changed: false };
  git(['config', 'core.hooksPath', hooksDir], cwd);
  return { hooksDir, changed: true };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const r = installGitHooks();
    if (r.changed) console.log(`git hooks: using ${r.hooksDir}`);
  } catch (e) {
    console.warn(`git hooks: not installed (${e.message})`);
  }
}
