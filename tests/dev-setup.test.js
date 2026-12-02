import { describe, expect, it } from 'vitest';
import {
  ENV_PLACEHOLDER, formatReport, isPlaceholderEnv, lockDiffers, nodeVersionOk, parseEnvFile, readOptions, runSetup,
} from '../scripts/setup.mjs';
import { decideHooks, shouldSkip } from '../scripts/install-git-hooks.mjs';

const ROOT = '/repo';

// A fake machine: files by path, symlinks, commands on PATH, and canned results
// per command line. Every command that runs is recorded in `calls`.
function fakeCtx({ files = {}, links = [], cmds = [], results = {}, node = 'v26.1.0', hooks } = {}) {
  const calls = [];
  const store = { [`${ROOT}/.nvmrc`]: '26\n', ...files };
  return {
    calls,
    ctx: {
      root: ROOT,
      nodeVersion: node,
      log: () => {},
      has: c => cmds.includes(c),
      run: (cmd, args) => {
        const line = [cmd, ...args].join(' ');
        calls.push(line);
        const key = Object.keys(results).find(k => line.startsWith(k));
        return key ? results[key] : { status: 0, stdout: '', stderr: '' };
      },
      mainCheckout: () => ROOT,
      installHooks: () => hooks || { action: 'keep', hooksDir: `${ROOT}/.githooks` },
      fs: {
        exists: p => p in store || links.includes(p),
        read: p => store[p] ?? '',
        isSymlink: p => links.includes(p),
        chmod: () => {},
      },
    },
  };
}

const installed = { [`${ROOT}/node_modules`]: '', [`${ROOT}/mcp/node_modules`]: '' };
const opts = (o = {}) => ({ withMcp: false, skipTests: false, opEnvDocument: '', opNgrokToken: '', ...o });
const rowOf = (rows, step) => rows.find(r => r.step.startsWith(step));

describe('setup helpers', () => {
  it('parses .env files, quotes and export included', () => {
    expect(parseEnvFile('A=1\nexport B="two"\n# C=3\nD = \'four\'\r\n')).toEqual({ A: '1', B: 'two', D: 'four' });
  });

  it('treats a missing or example secret as a placeholder', () => {
    expect(isPlaceholderEnv({})).toBe(true);
    expect(isPlaceholderEnv({ GOOGLE_CLIENT_SECRET: ENV_PLACEHOLDER })).toBe(true);
    expect(isPlaceholderEnv({ GOOGLE_CLIENT_SECRET: 'real' })).toBe(false);
  });

  it('notices an install that no longer matches the lockfile', () => {
    const lock = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/fsevents': { version: '2.0.0', optional: true } } };
    expect(lockDiffers(lock, { packages: { 'node_modules/a': { version: '1.0.0' } } })).toBe(false);
    expect(lockDiffers(lock, { packages: { 'node_modules/a': { version: '0.9.0' } } })).toBe(true);
    expect(lockDiffers(lock, { packages: {} })).toBe(true);
  });

  it('compares the Node major with .nvmrc', () => {
    expect(nodeVersionOk('v26.13.1', '26')).toBe(true);
    expect(nodeVersionOk('v27.0.0', '26\n')).toBe(true);
    expect(nodeVersionOk('v22.4.0', '26')).toBe(false);
  });

  it('reads options from flags, the environment and the config file, the environment winning', () => {
    const o = readOptions(['--with-mcp'], { ZW_OP_ENV_DOCUMENT: 'from-env' }, 'ZW_OP_ENV_DOCUMENT=from-file\nZW_SKIP_TESTS=1\n');
    expect(o).toEqual({ withMcp: true, skipTests: true, opEnvDocument: 'from-env', opNgrokToken: '' });
  });
});

describe('git hooks decision', () => {
  const ours = '/repo/.githooks';
  it('sets the path only when nothing is configured', () => {
    expect(decideHooks({ local: '', global: '', ours }).action).toBe('set');
    expect(decideHooks({ local: ours, global: '', ours }).action).toBe('keep');
  });

  it('replaces its own path left behind by a moved or renamed clone', () => {
    expect(decideHooks({ local: '/old/place/.githooks', global: '', ours, exists: () => false }).action).toBe('set');
    expect(decideHooks({ local: '/old/place/.githooks', global: '', ours, exists: () => true }).action).toBe('skip');
  });

  it('never replaces hooks the developer chose', () => {
    expect(decideHooks({ local: '/elsewhere', global: '', ours, exists: () => false }).action).toBe('skip');
    expect(decideHooks({ local: '', global: '~/.git-hooks', ours }).action).toBe('skip');
  });

  it('does nothing in CI, on Vercel or when opted out', () => {
    expect(shouldSkip({ CI: 'true' })).toBe(true);
    expect(shouldSkip({ VERCEL: '1' })).toBe(true);
    expect(shouldSkip({ ZW_SKIP_GIT_HOOKS: '1' })).toBe(true);
    expect(shouldSkip({})).toBe(false);
  });
});

describe('runSetup', () => {
  it('ends ready for a contributor with no secrets and no optional tools', () => {
    const { ctx, calls } = fakeCtx({ files: installed });
    const { rows, exitCode } = runSetup(ctx, opts());
    expect(exitCode).toBe(0);
    expect(rows.filter(r => !r.required).every(r => r.status === 'skip')).toBe(true);
    expect(calls).toEqual(['npm test']);
    expect(formatReport(rows, exitCode)).toContain('Ready.');
  });

  it('never touches 1Password or Claude Code unless asked', () => {
    const { ctx, calls } = fakeCtx({ files: installed, cmds: ['op', 'claude', 'ngrok'] });
    runSetup(ctx, opts({ skipTests: true }));
    expect(calls.some(c => c.startsWith('op ') || c.startsWith('claude '))).toBe(false);
  });

  it('fails when Node is too old, and does not run the tests then', () => {
    const { ctx, calls } = fakeCtx({ files: installed, node: 'v22.0.0' });
    const { rows, exitCode } = runSetup(ctx, opts());
    expect(exitCode).toBe(1);
    expect(rowOf(rows, 'Node').status).toBe('fail');
    expect(rowOf(rows, 'tests').status).toBe('fail');
    expect(calls).not.toContain('npm test');
  });

  it('fails when the test suite fails', () => {
    const { ctx } = fakeCtx({ files: installed, results: { 'npm test': { status: 1 } } });
    expect(runSetup(ctx, opts()).exitCode).toBe(1);
  });

  it('installs missing dependencies with npm ci', () => {
    const { ctx, calls } = fakeCtx();
    runSetup(ctx, opts({ skipTests: true }));
    expect(calls.filter(c => c === 'npm ci')).toHaveLength(2);
  });

  it('accepts a worktree node_modules link only while the lockfiles match', () => {
    const links = [`${ROOT}/node_modules`, `${ROOT}/mcp/node_modules`];
    const same = fakeCtx({ links });
    expect(runSetup(same.ctx, opts({ skipTests: true })).exitCode).toBe(0);

    const differs = fakeCtx({ links, files: { [`${ROOT}/package-lock.json`]: 'branch' } });
    differs.ctx.mainCheckout = () => '/main';
    const r = runSetup(differs.ctx, opts({ skipTests: true }));
    expect(r.exitCode).toBe(1);
    expect(rowOf(r.rows, 'npm dependencies').note).toMatch(/package-lock/);
    expect(differs.calls).not.toContain('npm ci');
  });

  it('respects a developer who keeps their own git hooks', () => {
    const { ctx } = fakeCtx({ files: installed, hooks: { action: 'skip', reason: 'you use global git hooks (x)', hooksDir: '/repo/.githooks' } });
    const { rows, exitCode } = runSetup(ctx, opts({ skipTests: true }));
    expect(exitCode).toBe(0);
    expect(rowOf(rows, 'git hooks').status).toBe('skip');
  });

  it('fails outside a git clone', () => {
    const { ctx } = fakeCtx({ files: installed, hooks: { skipped: 'no-git' } });
    expect(runSetup(ctx, opts({ skipTests: true })).exitCode).toBe(1);
  });

  it('reports the example .env.local as a placeholder, never as ready', () => {
    const { ctx } = fakeCtx({ files: { ...installed, [`${ROOT}/.env.local`]: `GOOGLE_CLIENT_SECRET=${ENV_PLACEHOLDER}\n` } });
    expect(rowOf(runSetup(ctx, opts({ skipTests: true })).rows, 'Drive sync').status).toBe('todo');
  });

  it('fetches .env.local from the named 1Password document', () => {
    const { ctx, calls } = fakeCtx({ files: installed, cmds: ['op'] });
    runSetup(ctx, opts({ skipTests: true, opEnvDocument: 'zenit-week .env.local' }));
    expect(calls).toContain(`op document get zenit-week .env.local --out-file ${ROOT}/.env.local`);
  });

  it('registers the dev MCP server only with --with-mcp, and flags one pointing elsewhere', () => {
    const fresh = fakeCtx({ files: installed, cmds: ['claude'], results: { 'claude mcp get': { status: 1 } } });
    runSetup(fresh.ctx, opts({ skipTests: true, withMcp: true }));
    expect(fresh.calls).toContain(`claude mcp add --scope user zenit-week-dev -- node ${ROOT}/mcp/server.js`);

    const stale = fakeCtx({ files: installed, cmds: ['claude'], results: { 'claude mcp get': { status: 0, stdout: 'Args: /old/mcp/server.js' } } });
    const r = runSetup(stale.ctx, opts({ skipTests: true, withMcp: true }));
    expect(rowOf(r.rows, 'agent bridge (dev MCP)').status).toBe('todo');
    expect(stale.calls.some(c => c.startsWith('claude mcp add'))).toBe(false);
  });

  it('reinstalls when node_modules no longer matches the lockfile', () => {
    const lock = JSON.stringify({ packages: { 'node_modules/a': { version: '2.0.0' } } });
    const old = JSON.stringify({ packages: { 'node_modules/a': { version: '1.0.0' } } });
    const { ctx, calls } = fakeCtx({ files: { ...installed, [`${ROOT}/package-lock.json`]: lock, [`${ROOT}/node_modules/.package-lock.json`]: old } });
    runSetup(ctx, opts({ skipTests: true }));
    expect(calls).toEqual(['npm ci']);
  });

  it('asks for the 1Password CLI when an item is named but op is missing', () => {
    const { ctx } = fakeCtx({ files: installed });
    const { rows } = runSetup(ctx, opts({ skipTests: true, opEnvDocument: 'doc' }));
    expect(rowOf(rows, 'Drive sync')).toMatchObject({ status: 'todo', note: expect.stringMatching(/1Password CLI/) });
  });

  it('suggests --skip-tests after a run that included the suite', () => {
    const ran = fakeCtx({ files: installed });
    const r = runSetup(ran.ctx, opts());
    expect(formatReport(r.rows, r.exitCode)).toMatch(/--skip-tests/);
    const skipped = fakeCtx({ files: installed });
    const s = runSetup(skipped.ctx, opts({ skipTests: true }));
    expect(formatReport(s.rows, s.exitCode)).not.toMatch(/--skip-tests leaves/);
  });
});
