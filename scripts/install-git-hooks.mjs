#!/usr/bin/env node
// Points git at the tracked hooks in .githooks/ (post-checkout, pre-push).
// Runs as the `prepare` script, so `npm install` / `npm ci` in a clone keeps it
// set. It never fails an install and never takes over hooks the developer chose:
//   - in CI, on Vercel, with ZW_SKIP_GIT_HOOKS=1 or without git it does nothing;
//   - when core.hooksPath is already set to something else (for example a global
//     secret scanner), it leaves it alone and says how to opt in.
//
// The path is absolute and names the MAIN checkout, not the current worktree:
// a worktree of an older branch has no .githooks/ of its own, and the hook that
// prepares a new worktree must run before that worktree has anything.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function shouldSkip(env = process.env) {
  return Boolean(env.CI || env.VERCEL || env.ZW_SKIP_GIT_HOOKS);
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

function gitConfig(scope, cwd) {
  try { return git(['config', scope, '--get', 'core.hooksPath'], cwd); } catch { return ''; }
}

// The main checkout of the repository `cwd` belongs to, or null when there is
// none (not a git clone, git missing, or a bare repository).
export function mainCheckout(cwd = process.cwd()) {
  let out;
  try { out = git(['worktree', 'list', '--porcelain'], cwd); } catch { return null; }
  const first = out.split('\n\n')[0].split('\n');
  if (first.includes('bare')) return null;
  const line = first.find(l => l.startsWith('worktree '));
  return line ? resolve(line.slice('worktree '.length)) : null;
}

// What to do with core.hooksPath, given its local and global values and the
// path of our hooks. `set` writes it, `keep` means it is already ours, `skip`
// leaves a developer's own choice in place.
// A local value that names a .githooks folder which no longer exists is our own
// from before the clone was moved or renamed, so it is replaced.
export function decideHooks({ local, global, ours, exists = existsSync }) {
  if (local === ours) return { action: 'keep' };
  if (local && /[\\/]\.githooks[\\/]?$/.test(local) && !exists(local)) return { action: 'set' };
  if (local) return { action: 'skip', reason: `core.hooksPath is already set for this clone (${local})` };
  if (global) return { action: 'skip', reason: `you use global git hooks (${global})` };
  return { action: 'set' };
}

export function installGitHooks(cwd = process.cwd(), env = process.env) {
  if (shouldSkip(env)) return { skipped: 'ci' };
  const main = mainCheckout(cwd);
  if (!main) return { skipped: 'no-git' };
  const hooksDir = join(main, '.githooks');
  if (!existsSync(hooksDir)) return { skipped: 'no-hooks-dir' };
  const decision = decideHooks({ local: gitConfig('--local', cwd), global: gitConfig('--global', cwd), ours: hooksDir });
  if (decision.action === 'set') git(['config', '--local', 'core.hooksPath', hooksDir], cwd);
  return { hooksDir, ...decision };
}

export function optInHint(hooksDir) {
  return `to use the project hooks anyway: git config --local core.hooksPath "${hooksDir}"`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const r = installGitHooks();
    if (r.action === 'set') console.log(`git hooks: core.hooksPath set to ${r.hooksDir} (opt out: ZW_SKIP_GIT_HOOKS=1)`);
    if (r.action === 'skip') console.log(`git hooks: not switched on - ${r.reason}; ${optInHint(r.hooksDir)}`);
  } catch (e) {
    console.warn(`git hooks: not installed (${e.message})`);
  }
}
