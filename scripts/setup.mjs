#!/usr/bin/env node
// `npm run setup` - prepares this clone for development on a new machine and
// reports what it cannot do itself. Safe to run again at any time: every step
// checks first and only acts on what is missing. It never overwrites a file.
//
// Steps: git hooks, npm dependencies (root and mcp/), .env.local (from
// 1Password when the `op` CLI is signed in), ngrok, Vercel link, the dev MCP
// server registered with Claude Code, and the tunnel's site allowed by it.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installGitHooks } from './install-git-hooks.mjs';

// The 1Password document holding .env.local. Override for another item.
const OP_ENV_DOCUMENT = process.env.ZW_OP_ENV_DOCUMENT || 'zenit-week .env.local';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const results = [];
const ok = (step, note = '') => results.push({ mark: 'ok  ', step, note });
const todo = (step, note) => results.push({ mark: 'TODO', step, note });

function has(cmd) {
  return spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' }).status === 0;
}

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { cwd: root, encoding: 'utf8', ...opts });
}

function mainCheckout() {
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim();
  return dirname(resolve(root, common));
}

function readEnvLocal() {
  const file = join(root, '.env.local');
  if (!existsSync(file)) return {};
  const env = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

// 1. Git hooks
try {
  const r = installGitHooks(root);
  if (r.hooksDir) ok('git hooks', r.hooksDir);
  else todo('git hooks', `skipped (${r.skipped})`);
} catch (e) {
  todo('git hooks', e.message);
}

// 2. npm dependencies
for (const dir of ['.', 'mcp']) {
  const label = dir === '.' ? 'npm dependencies' : 'npm dependencies (mcp/)';
  if (existsSync(join(root, dir, 'node_modules'))) { ok(label); continue; }
  console.log(`Installing ${label}...`);
  const r = run('npm', ['ci'], { cwd: join(root, dir), stdio: 'inherit' });
  if (r.status === 0) ok(label, 'installed');
  else todo(label, `run: npm ci${dir === '.' ? '' : ' --prefix mcp'}`);
}

// 3. .env.local
const envFile = join(root, '.env.local');
if (existsSync(envFile)) {
  ok('.env.local');
} else if (has('op')) {
  const r = run('op', ['document', 'get', OP_ENV_DOCUMENT, '--out-file', envFile]);
  if (r.status === 0 && existsSync(envFile)) {
    chmodSync(envFile, 0o600);
    ok('.env.local', `from 1Password "${OP_ENV_DOCUMENT}"`);
  } else {
    todo('.env.local', `sign in to 1Password (op signin) and run again, or create it from .env.local.example`);
  }
} else {
  todo('.env.local', 'install the 1Password CLI (op) and run again, or create it from .env.local.example');
}
const env = readEnvLocal();

// 4. ngrok
if (!has('ngrok')) {
  todo('ngrok', 'install ngrok (brew install ngrok / yay -S ngrok)');
} else {
  const check = run('ngrok', ['config', 'check']);
  const path = (check.stdout + check.stderr).match(/file at (.+\.yml)\s*$/m)?.[1];
  const hasToken = path && existsSync(path) && /authtoken\s*:/.test(readFileSync(path, 'utf8'));
  if (hasToken) ok('ngrok', path);
  else todo('ngrok', 'run: ngrok config add-authtoken <token> (a separate token per machine)');
}

// 5. Vercel link
if (existsSync(join(root, '.vercel', 'project.json'))) ok('vercel link');
else todo('vercel link', 'run: npx vercel login, then npx vercel link');

// 6. Dev MCP server registered with Claude Code
const serverJs = join(mainCheckout(), 'mcp', 'server.js');
if (!has('claude')) {
  todo('dev MCP server', 'install Claude Code and run again');
} else if (run('claude', ['mcp', 'get', 'zenit-week-dev']).status === 0) {
  ok('dev MCP server', 'zenit-week-dev');
} else {
  const r = run('claude', ['mcp', 'add', '--scope', 'user', 'zenit-week-dev', '--', 'node', serverJs]);
  if (r.status === 0) ok('dev MCP server', `registered: node ${serverJs}`);
  else todo('dev MCP server', `run: claude mcp add --scope user zenit-week-dev -- node ${serverJs}`);
}

// 7. The tunnel's site allowed by the MCP server
if (!env.NGROK_DOMAIN) {
  todo('MCP tunnel origin', 'set NGROK_DOMAIN in .env.local and run again');
} else {
  const site = `https://${env.NGROK_DOMAIN}`;
  const list = run('node', [serverJs, 'origins', 'list']);
  if (list.status === 0 && list.stdout.includes(site)) {
    ok('MCP tunnel origin', site);
  } else {
    const r = run('node', [serverJs, 'origins', 'add', site]);
    if (r.status === 0) ok('MCP tunnel origin', `added ${site}`);
    else todo('MCP tunnel origin', `run: node ${serverJs} origins add ${site}`);
  }
}

console.log('\nZenit Week setup');
for (const r of results) console.log(`  ${r.mark}  ${r.step}${r.note ? ` - ${r.note}` : ''}`);
const left = results.filter(r => r.mark === 'TODO').length;
console.log(left ? `\n${left} step(s) left. Run npm run setup again after doing them.` : '\nAll set. Start with: npm run dev:tunnel');
