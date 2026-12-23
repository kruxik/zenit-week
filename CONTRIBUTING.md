# Contributing to Zenit Week

Thanks for taking a look. Zenit Week aims to stay simple, portable, and visually rich. The single-file architecture is the unusual constraint - most of the project's design choices flow from it.

## Getting started

### Prerequisites

| OS | You need |
|---|---|
| macOS | `git`, and Node at the version in `.nvmrc` (`brew install node`, or `nvm use` / `fnm use` / `mise use node@26`) |
| Linux | `git`, and Node at the version in `.nvmrc` (your package manager, or `nvm use` / `fnm use` / `mise use node@26`) |
| Windows | WSL2 with a Linux distribution, then as Linux. Native Windows is not supported: the npm scripts and git hooks need a POSIX shell. |

### Set up

```sh
git clone https://github.com/kruxik/zenit-week.git
cd zenit-week
npm run setup
```

`npm run setup` checks Node, installs the dependencies (root and `mcp/`), switches on the project's git hooks and runs the test suite. It ends with `Ready.` or with `FAIL` lines saying what to fix; it is safe to run again at any time. Then open `zenit-week.html` in a browser: the app needs no server.

The optional parts below are listed by `setup` as `skip` until you need them:

| Part | Needed for | How to switch it on |
|---|---|---|
| Drive sync | Working on Google Drive sync | `cp .env.local.example .env.local`, fill in your own Google OAuth client secret, then run `npx vercel dev` and open `http://localhost:3000/app`. Google allows OAuth on plain HTTP only for `localhost` / `127.0.0.1`. Do not add a `dev` npm script that wraps `vercel dev`: Vercel detects it as the project's dev command and recurses into itself. |
| HTTPS tunnel | Phones, tablets, a second computer, the HTTPS code path | ngrok, see [Testing OAuth over HTTPS / cross-device](#testing-oauth-over-https--cross-device) |
| Agent bridge | Working on the MCP server in `mcp/` | `npm run setup -- --with-mcp` registers the dev server with Claude Code (`zenit-week-dev`) and allows your tunnel site. It changes your Claude Code config, so it only runs when asked. |
| Vercel link | Maintainers: deploys and project settings | `npx vercel login`, then `npx vercel link` |

### Git hooks

`npm install` points git at the tracked hooks in `.githooks/`: `pre-push` runs the test suite, and `post-checkout` fills a new worktree (`git worktree add`) with the gitignored files (`.env.local` and the like) from the main checkout and links its `node_modules`. If you already use your own hooks (a global `core.hooksPath`, for example a secret scanner), they are left alone and setup says how to opt in. Opt out with `ZW_SKIP_GIT_HOOKS=1`; skip the push check once with `git push --no-verify`. CI runs the same tests on every pull request.

### Maintainers: secrets from 1Password

`setup` reads these options from the environment or from `~/.config/zenit-week/setup.env` (`KEY=VALUE` lines). 1Password is used only when one of them names an item:

| Option | Effect |
|---|---|
| `ZW_OP_ENV_DOCUMENT` | 1Password document that holds `.env.local`; fetched when the file is missing |
| `ZW_OP_NGROK_TOKEN` | `op://` reference of an ngrok authtoken; added when ngrok has none |
| `ZW_SETUP_MCP=1` | Same as `--with-mcp` |
| `ZW_SKIP_TESTS=1` | Same as `--skip-tests` |

### Testing OAuth over HTTPS / cross-device

`http://localhost` works only on the dev machine itself. To open the app on a phone, tablet, or any other device - or to exercise the HTTPS code path - tunnel `vercel dev` through ngrok with a reserved static domain.

One-time setup:

1. `brew install ngrok` (or download from [ngrok.com](https://ngrok.com)).
2. Sign up at ngrok.com (free) → grab your auth token → `ngrok config add-authtoken <token>`.
3. Reserve a static domain at [dashboard.ngrok.com/domains](https://dashboard.ngrok.com/domains) (free tier includes one). You'll get something like `your-name.ngrok-free.dev`.
4. In your Google Cloud Console OAuth client, add `https://<your-static-domain>/app` to **Authorized redirect URIs** alongside `http://localhost:3000/app`.
5. Add the domain to your `.env.local` (the tunnel script loads it via `dotenv-cli`):

   ```
   NGROK_DOMAIN=your-name.ngrok-free.dev
   ```

Day-to-day:

```sh
npm run dev:tunnel    # runs `vercel dev` + ngrok together; Ctrl-C stops both
```

Or in two terminals if you prefer separate logs:

```sh
npx vercel dev        # terminal 1
npm run tunnel        # terminal 2
```

Open `https://<your-static-domain>/app` from any device. The ngrok web inspector at `http://localhost:4040` shows every request - useful for debugging the OAuth round-trip.

## Principles

- **Single-file policy.** The entire app must remain within `zenit-week.html`. This is the project's defining constraint - it makes Zenit Week a portable utility anyone can download, audit, and run offline. Don't split it.
- **Vanilla only.** No frameworks (React, Vue, Tailwind, etc.). Standard HTML5, CSS3, ES6+ JavaScript. SVG for graphics. The marketing pages (`index.html`, `cs/index.html`) follow the same rule.
- **Privacy.** No servers, no analytics, no tracking. User data lives on their device (`localStorage` / `IndexedDB`) or in their own Google Drive. Never on our infrastructure. The only server-side code (`api/token.js`) exists solely to keep the OAuth client secret out of the browser.
- **No browser dialogs.** Don't use `alert()`, `confirm()`, or `prompt()`. Use the in-app `showAppConfirm({ title, body, okLabel, danger, onConfirm })` helper, or follow the `#app-confirm-overlay` / `#app-confirm-dialog` pattern.
- **No XSS surfaces.** Never assign user-controlled strings (node labels, branch names, anything from `weekData` or Drive) to `innerHTML`, `outerHTML`, or `insertAdjacentHTML`. Use `textContent`, `createTextNode()`, or DOM construction. The only acceptable `innerHTML` use is with fully static, code-defined strings (e.g. icon SVGs).

## Architecture

### Repository layout

| Path | Purpose |
| :--- | :--- |
| `zenit-week.html` | The entire app - HTML, CSS, JS, SVG icons, all in one file. |
| `index.html`, `cs/index.html` | Marketing homepages (English & Czech). |
| `privacy.html`, `terms.html` | Legal pages. |
| `api/token.js` | Vercel Edge Function that proxies the Google OAuth token exchange to keep `client_secret` server-side. PKCE on the client. |
| `tests/` | Vitest suite - focused on data logic (week math, transfers, validation, sync conflict resolution). |
| `docs/specs/`, `docs/plans/`, `docs/ideas/` | Specs, implementation plans, idea sketches. |
| `og-image*.{svg,jpg}`, `screenshot.{svg,png}` | Marketing & share assets. |
| `vercel.json` | Routes for `/app`, `/privacy`, `/terms`. |
| `sitemap.xml`, `robots.txt` | SEO essentials. |

### Data model

```js
weekData = {
  nodes: [
    { id, type, branch, label, parent, children,
      done, unplanned, priority, reusable, offX, offY, side, _editing,
      // counter nodes only:
      val, max, ticks,        // ticks: ISO timestamp per increment (drives daily log)
      // timestamps:
      doneAt,                 // set when marked done
      unplannedAt,            // set when marked unplanned
      _ts                     // epoch ms - Drive merge conflict resolution
    }
  ]
}
```

Each week is one such object, keyed in storage by ISO week (`YYYY-WW`).

### Node hierarchy

| Type | Description |
| :--- | :--- |
| `center` | Virtual root (the week label itself). |
| `branch` | User-managed top-level category. Defaults to *Work*, *Family*, *Me*. Can be added or deleted; one must always remain. |
| `activity` | A user-created task. May have `counter` children. |
| `counter` | Auto-created when an activity label matches the `(Nx)` pattern (e.g. `Pushups (10x)`). Tracks `val` / `max`, with `ticks` recording each increment. |

`BRANCH_CONFIG` maps a branch id to `{ side: 'left' | 'right' }`, controlling radial layout placement.

### Storage

The app uses both `localStorage` and `IndexedDB`:

| Key / DB | Contents |
| :--- | :--- |
| `zenit-week-YYYY-WW` | One week's `weekData`, JSON-encoded. (Migration in progress to IndexedDB.) |
| `zenit-week-db` (IndexedDB) | Newer storage target for plan data. |
| `zenit-week-theme` | `light` or `dark`. |
| `zenit-week-lang` | `en` or `cs`. |
| `zenit-week-colors` | Per-branch color overrides. |
| `zenit-week-autolayout` | `true` / `false`. |
| `zenit-week-google-auth` | Session marker + cached profile (only after sign-in). The refresh token lives in the HttpOnly `zw_rt` cookie, never here. |
| `zenit-week-reset-token` | Per-device token for sync conflict resolution. |
| `zenit-week-storage-migrated` | One-shot migration flag. |

### Rendering pipeline

- **`render()`** - full re-render. Call on structural changes only (add/remove/move).
- **`updateNodeUI(id)`** - surgical visual update for a single node. Use this for status toggles, label edits, color changes - anything that doesn't change topology.
- **`updateSummary()`** - refreshes the stats panel.
- **`computeLayout()`** - calculates radial positions. Recursive height + priority-based scaling (critical: 2.0x, high: 1.5x, normal: 1.0x). Branches split left/right per `BRANCH_CONFIG`.

### Key functions

| Function | Notes |
| :--- | :--- |
| `findNode(id)` | O(1) lookup via `nodeMap` (a `Map<id, node>`, rebuilt on every structural change). |
| `genId()` | Generates a node id via `crypto.randomUUID()`, with a `crypto.getRandomValues` fallback for plain-HTTP contexts. **Always call this - never `crypto.randomUUID()` directly.** |
| `getDescendantIds(id)` | Recursively collects a subtree. |
| `validateAndRepair()` | Garbage collection + orphan cleanup. Run on load and after imports. |
| `transferUnfinished()` | Copies incomplete activities from the previous ISO week to the current one. |
| `transferReusable()` | Copies nodes marked `reusable: true` (with counters reset) to the current week. |
| `moveNodeToNextWeek(id)` | Moves a single node and its subtree into the next ISO week. |
| `addBranch(side)` / `deleteBranch(id)` | Dynamic branch management. |
| `applyBranchColor(branch, hex)` | Updates the branch palette and re-renders. |
| `syncStatusUp(id, prop)` | Propagates `done` / `unplanned` status up the tree after a child changes. |

### Cascading behaviors

- **Done** and **priority** changes cascade to all descendants.
- **Counter** nodes auto-mark their activity parent done when reaching `max`.

## Development workflow

1. **Edit** `zenit-week.html` directly.
2. **Test in the browser** - refresh and manually verify drag-and-drop, zoom/pan, undo/redo, and `localStorage` persistence across refreshes.
3. **For data-logic changes**, also run the automated suite:

   ```sh
   npm test
   npm run validate
   ```

4. **Code style**
   - Always `'use strict';`.
   - `const` and `let`, never `var`.
   - camelCase for JS; kebab-case for IDs and CSS classes.
   - SVG elements via `document.createElementNS('http://www.w3.org/2000/svg', tag)`.
   - Keep CSS in the `<style>` tag, JS in the `<script>` tag.

## Submitting changes

1. Create a branch.
2. Make focused commits - one logical change per commit. Conventional Commits format (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:`) is preferred.
3. Open a PR with a clear description of what changed and why. Screenshots help for UI changes.

## Testing

- Vitest suite is in `tests/`. Add tests for any new data logic (week math, sync, repair, transfers).
- HTML validation runs against `zenit-week.html` only.
- Manual: golden-path test the feature end-to-end in the browser plus at least one edge case.

## Reporting issues

Use the GitHub issue tracker. Include browser + OS version. For sync issues, also note whether you were signed into Google.
