#!/usr/bin/env node
// `npm run setup` - prepares a clone of Zenit Week for development and reports
// what is left. Safe to run again at any time: every step checks first, acts
// only on what is missing and never overwrites a file.
//
// Required steps (setup exits 1 when one fails): Node version, npm dependencies
// (root and mcp/), git hooks, the test suite.
// Optional steps (reported as "skip" with how to switch them on): .env.local for
// Google Drive sync, ngrok for the HTTPS tunnel, Vercel link, and the agent
// bridge's dev MCP server, registered with Claude Code only on request.
//
// Options (flags, environment variables, or KEY=VALUE lines in
// ~/.config/zenit-week/setup.env; a flag or variable wins over the file):
//   --with-mcp / ZW_SETUP_MCP=1     register the dev MCP server with Claude Code
//                                   and allow the tunnel's site
//   --skip-tests / ZW_SKIP_TESTS=1  do not run the test suite
//   ZW_OP_ENV_DOCUMENT=<name>       1Password document holding .env.local
//   ZW_OP_NGROK_TOKEN=op://...      1Password reference of an ngrok authtoken
//   ZW_SKIP_GIT_HOOKS=1             never switch on the project's git hooks
// 1Password is used only when one of the ZW_OP_* options names an item.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installGitHooks, mainCheckout, optInHint } from './install-git-hooks.mjs';

export const ENV_PLACEHOLDER = 'your_google_client_secret_here';

export function parseEnvFile(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return env;
}

export function isPlaceholderEnv(env) {
  return !env.GOOGLE_CLIENT_SECRET || env.GOOGLE_CLIENT_SECRET === ENV_PLACEHOLDER;
}

// `wanted` is the content of .nvmrc ("26"); the running major must be at least that.
export function nodeVersionOk(version, wanted) {
  const have = Number(String(version).replace(/^v/, '').split('.')[0]);
  const need = Number(String(wanted).trim().replace(/^v/, '').split('.')[0]);
  return Number.isFinite(have) && Number.isFinite(need) && have >= need;
}

export function readOptions(argv, env, fileText = '') {
  const merged = { ...parseEnvFile(fileText), ...env };
  const on = v => v === '1' || v === 'true';
  return {
    withMcp: argv.includes('--with-mcp') || on(merged.ZW_SETUP_MCP),
    skipTests: argv.includes('--skip-tests') || on(merged.ZW_SKIP_TESTS),
    opEnvDocument: merged.ZW_OP_ENV_DOCUMENT || '',
    opNgrokToken: merged.ZW_OP_NGROK_TOKEN || '',
  };
}

// Whether the install in `dir`/node_modules differs from `dir`/package-lock.json:
// a package the lockfile pins at another version, or one it needs that is
// missing. Optional packages (platform builds such as fsevents) may be absent.
export function lockDiffers(lock, installed) {
  const want = lock?.packages || {};
  const have = installed?.packages || {};
  return Object.entries(want).some(([key, p]) => {
    if (!key) return false;
    if (!have[key]) return !p.optional && !p.peer;
    return Boolean(p.version) && have[key].version !== p.version;
  });
}

function installStale(fs, dir) {
  const lockPath = join(dir, 'package-lock.json');
  const hiddenPath = join(dir, 'node_modules', '.package-lock.json');
  if (!fs.exists(lockPath) || !fs.exists(hiddenPath)) return false;
  try { return lockDiffers(JSON.parse(fs.read(lockPath)), JSON.parse(fs.read(hiddenPath))); } catch { return false; }
}

// Runs every step against `ctx` (see realContext for the shape) and returns the
// rows of the report and the exit code.
export function runSetup(ctx, opts) {
  const rows = [];
  const row = (status, step, note = '', required = false) => rows.push({ status, step, note, required });
  const { root, fs } = ctx;

  // 1. Node version (required)
  const wanted = fs.exists(join(root, '.nvmrc')) ? fs.read(join(root, '.nvmrc')).trim() : '';
  if (!wanted || nodeVersionOk(ctx.nodeVersion, wanted)) row('ok', 'Node', ctx.nodeVersion, true);
  else row('fail', 'Node', `${ctx.nodeVersion} is too old, this project needs ${wanted} (.nvmrc): nvm use, fnm use or mise use node@${wanted}`, true);

  // 2. npm dependencies (required). In a worktree node_modules is a link to the
  // main checkout's install; it is right only while both use the same lockfile.
  const main = ctx.mainCheckout();
  for (const dir of ['.', 'mcp']) {
    const label = dir === '.' ? 'npm dependencies' : 'npm dependencies (mcp/)';
    const nm = join(root, dir, 'node_modules');
    if (fs.isSymlink(nm)) {
      const lock = p => (fs.exists(p) ? fs.read(p) : '');
      const same = main && lock(join(root, dir, 'package-lock.json')) === lock(join(main, dir, 'package-lock.json'));
      if (same) row('ok', label, 'linked to the main checkout', true);
      else row('fail', label, `this branch changed ${dir === '.' ? '' : 'mcp/'}package-lock.json: remove the node_modules link there and run npm ci`, true);
      continue;
    }
    const stale = fs.exists(nm) && installStale(fs, join(root, dir));
    if (fs.exists(nm) && !stale) { row('ok', label, '', true); continue; }
    ctx.log(`${stale ? 'Updating' : 'Installing'} ${label}...`);
    const r = ctx.run('npm', ['ci'], { cwd: join(root, dir), stdio: 'inherit' });
    if (r.status === 0) row('ok', label, 'installed', true);
    else row('fail', label, `npm ci${dir === '.' ? '' : ' --prefix mcp'} failed`, true);
  }

  // 3. Git hooks (required to be decided; a developer's own hooks are respected)
  try {
    const h = ctx.installHooks();
    if (h.skipped === 'no-git') row('fail', 'git hooks', 'not a git clone: clone the repository with git', true);
    else if (h.skipped) row('skip', 'git hooks', h.skipped === 'ci' ? 'ZW_SKIP_GIT_HOOKS / CI is set' : h.skipped, true);
    else if (h.action === 'skip') row('skip', 'git hooks', `${h.reason}; ${optInHint(h.hooksDir)}`, true);
    else row('ok', 'git hooks', h.hooksDir, true);
  } catch (e) {
    row('fail', 'git hooks', e.message, true);
  }

  // 4. Tests (required)
  if (rows.some(r => r.status === 'fail')) row('fail', 'tests', 'not run: fix the steps above first', true);
  else if (opts.skipTests) row('skip', 'tests', '--skip-tests', true);
  else {
    ctx.log('Running the test suite...');
    const r = ctx.run('npm', ['test'], { stdio: 'inherit' });
    row(r.status === 0 ? 'ok' : 'fail', 'tests', r.status === 0 ? 'npm test passed' : 'npm test failed', true);
  }

  // 5. .env.local (optional: Google Drive sync)
  const envFile = join(root, '.env.local');
  if (!fs.exists(envFile) && opts.opEnvDocument && !ctx.has('op')) {
    row('todo', 'Drive sync (.env.local)', `install the 1Password CLI (op) to fetch "${opts.opEnvDocument}", then run again`);
  } else if (!fs.exists(envFile) && opts.opEnvDocument) {
    const r = ctx.run('op', ['document', 'get', opts.opEnvDocument, '--out-file', envFile]);
    if (r.status === 0 && fs.exists(envFile)) fs.chmod(envFile, 0o600);
    else row('todo', 'Drive sync (.env.local)', `could not read "${opts.opEnvDocument}" from 1Password: op signin, then run again`);
  }
  const env = fs.exists(envFile) ? parseEnvFile(fs.read(envFile)) : null;
  if (!rows.some(r => r.step.startsWith('Drive sync'))) {
    if (!env) row('skip', 'Drive sync (.env.local)', 'only needed to work on Google Drive sync: cp .env.local.example .env.local and fill it in (CONTRIBUTING.md)');
    else if (isPlaceholderEnv(env)) row('todo', 'Drive sync (.env.local)', 'GOOGLE_CLIENT_SECRET is still the example placeholder');
    else row('ok', 'Drive sync (.env.local)');
  }

  // 6. ngrok (optional: HTTPS tunnel)
  if (!ctx.has('ngrok')) {
    row('skip', 'HTTPS tunnel (ngrok)', 'only needed for phones and HTTPS: install ngrok (CONTRIBUTING.md)');
  } else {
    const check = ctx.run('ngrok', ['config', 'check']);
    const path = `${check.stdout || ''}${check.stderr || ''}`.match(/file at (.+\.yml)\s*$/m)?.[1];
    let hasToken = Boolean(path && fs.exists(path) && /authtoken\s*:/.test(fs.read(path)));
    if (!hasToken && opts.opNgrokToken && ctx.has('op')) {
      const tok = ctx.run('op', ['read', opts.opNgrokToken]);
      const value = (tok.stdout || '').trim();
      hasToken = tok.status === 0 && value !== '' && ctx.run('ngrok', ['config', 'add-authtoken', value]).status === 0;
    }
    if (!hasToken && opts.opNgrokToken && !ctx.has('op')) row('todo', 'HTTPS tunnel (ngrok)', 'install the 1Password CLI (op) to read the ngrok token, then run again');
    else if (!hasToken) row('todo', 'HTTPS tunnel (ngrok)', 'ngrok config add-authtoken <token>');
    else if (!env?.NGROK_DOMAIN) row('todo', 'HTTPS tunnel (ngrok)', 'set NGROK_DOMAIN in .env.local');
    else row('ok', 'HTTPS tunnel (ngrok)', env.NGROK_DOMAIN);
  }

  // 7. Vercel link (optional: deploys, project env)
  if (fs.exists(join(root, '.vercel', 'project.json'))) row('ok', 'Vercel link');
  else row('skip', 'Vercel link', 'maintainers only: npx vercel login, then npx vercel link');

  // 8. Dev MCP server (optional, opt-in: it changes the developer's Claude Code config)
  const serverJs = join(main || root, 'mcp', 'server.js');
  if (!opts.withMcp) {
    row('skip', 'agent bridge (dev MCP)', 'to work on the agent bridge: npm run setup -- --with-mcp');
  } else if (!ctx.has('claude')) {
    row('todo', 'agent bridge (dev MCP)', 'install Claude Code and run again');
  } else {
    const got = ctx.run('claude', ['mcp', 'get', 'zenit-week-dev']);
    if (got.status === 0 && (got.stdout || '').includes(serverJs)) {
      row('ok', 'agent bridge (dev MCP)', 'zenit-week-dev');
    } else if (got.status === 0) {
      row('todo', 'agent bridge (dev MCP)', `zenit-week-dev points elsewhere: claude mcp remove zenit-week-dev, then run again`);
    } else {
      const r = ctx.run('claude', ['mcp', 'add', '--scope', 'user', 'zenit-week-dev', '--', 'node', serverJs]);
      row(r.status === 0 ? 'ok' : 'todo', 'agent bridge (dev MCP)', r.status === 0 ? `registered: node ${serverJs}` : `claude mcp add --scope user zenit-week-dev -- node ${serverJs}`);
    }
    if (env?.NGROK_DOMAIN) {
      const site = `https://${env.NGROK_DOMAIN}`;
      const list = ctx.run('node', [serverJs, 'origins', 'list']);
      if (list.status === 0 && (list.stdout || '').includes(site)) row('ok', 'agent bridge tunnel site', site);
      else {
        const r = ctx.run('node', [serverJs, 'origins', 'add', site]);
        row(r.status === 0 ? 'ok' : 'todo', 'agent bridge tunnel site', r.status === 0 ? `added ${site}` : `node ${serverJs} origins add ${site}`);
      }
    }
  }

  const failed = rows.some(r => r.required && r.status === 'fail');
  return { rows, exitCode: failed ? 1 : 0 };
}

export function formatReport(rows, exitCode) {
  const mark = { ok: 'ok  ', fail: 'FAIL', todo: 'TODO', skip: 'skip' };
  const line = r => `  ${mark[r.status]}  ${r.step}${r.note ? ` - ${r.note}` : ''}`;
  const out = ['', 'Zenit Week setup', ' Required'];
  rows.filter(r => r.required).forEach(r => out.push(line(r)));
  out.push(' Optional');
  rows.filter(r => !r.required).forEach(r => out.push(line(r)));
  out.push('', exitCode
    ? 'Not ready: fix the FAIL lines above and run npm run setup again.'
    : 'Ready. Open zenit-week.html in a browser, or see CONTRIBUTING.md for the optional parts.');
  const tests = rows.find(r => r.step === 'tests');
  if (tests && tests.status !== 'skip' && !tests.note.startsWith('not run')) out.push('Rerunning setup? npm run setup -- --skip-tests leaves the test suite out.');
  return out.join('\n');
}

function realContext(root) {
  const win = process.platform === 'win32';
  return {
    root,
    nodeVersion: process.version,
    log: msg => console.log(msg),
    has: cmd => spawnSync(win ? 'where' : 'which', [cmd], { stdio: 'ignore' }).status === 0,
    // A shell only on Windows, where npm and claude are .cmd files.
    run: (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', shell: win, ...opts }),
    mainCheckout: () => mainCheckout(root),
    installHooks: () => installGitHooks(root),
    fs: {
      exists: p => existsSync(p),
      read: p => readFileSync(p, 'utf8'),
      isSymlink: p => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } },
      chmod: (p, mode) => chmodSync(p, mode),
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const configDir = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  const configFile = join(configDir, 'zenit-week', 'setup.env');
  const fileText = existsSync(configFile) ? readFileSync(configFile, 'utf8') : '';
  const opts = readOptions(process.argv.slice(2), process.env, fileText);
  const { rows, exitCode } = runSetup(realContext(root), opts);
  console.log(formatReport(rows, exitCode));
  process.exitCode = exitCode;
}
