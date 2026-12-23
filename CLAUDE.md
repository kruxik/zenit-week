# Zenit Week - Claude Instructions

## Project Overview
A visually rich, single-file web application for planning weeks using a Mind Map interface. It uses SVG for rendering and `localStorage` for data persistence.

## Architecture

### Data Model
```javascript
weekData = {
  nodes: [
    { id, type, branch, label, parent, children,
      done, unplanned, dropped, priority, reusable, offX, offY, side, _editing,
      comments,              // activity only: one Markdown string in the fixed comment grammar
      vision,                // week activity only (not a day or tick leaf): a vision node id or 'none'; effective link inherited from the parent (`effectiveVisionLink`); never on the Vision
      // tick leaves only:
      tickChild, tickIndex,  // one leaf per repetition of an `Nx` task, labelled 1..N; optional dayIndex
      // legacy counter nodes only (older weeks):
      val, max, ticks,       // ticks: ISO timestamp per increment
      // timestamps:
      doneAt,                // set when marked done
      unplannedAt,           // set when marked unplanned
      droppedAt,             // set when marked dropped
      // Vision nodes only:
      horizon,               // '3m' | '12m' | 'years' | 'someday', absent = none; legacy 'year' is read, never written
      horizonAt,             // ISO, set with the horizon by applyHorizon, deleted with it; 3m/12m are windows from it (92/365 days, isHorizonDue)
      collapsed,             // layout only (touchLayout): children not drawn
      _ts,                   // epoch ms - Drive merge conflict resolution, content only
      _posTs }               // epoch ms - same role for `offX`/`offY`/`side` alone
  ]
}
```

Node hierarchy:
- **center**: Virtual root (week label)
- **branch**: User-managed categories (default: `work`, `family`, `me`). Can add/delete branches; minimum 1 must remain.
- **activity**: User-created tasks (may have sub-tasks, day leaves or tick leaves)
- **tick leaf** (`tickChild`, `tickIndex`): an activity whose label holds a count in brackets, `(Nx)` (e.g. "Pushups (3x)"; a bare "3x" is plain text) gets N child activities labelled 1..N; each is done on its own and the parent rolls up via `syncStatusUp` (`createTickChild`, `_applyMagicLabel`). Days win over `Nx`: a task with day leaves has no ticks (`setActivityDays` purges them)
- **counter** (legacy): the older form of `Nx`, one child with `val`/`max`. No code creates it any more; older weeks may still hold one, it is still rendered and transferred, and label magic replaces it with tick leaves
- **day leaf** (`dayChild`, `dayIndex`): a task's weekdays are always day leaves, one per day, a single day included. The map draws a lone leaf on its task ("Run (Mo)", `nodeDisplayLabel` / `isHiddenDayLeaf`); the editor shows the days as text and the edited text replaces them. Leaf ids are derived (`dayLeafNodeId`: task + day + generation past tombstones) so devices converge. `setActivityDays` keeps the leaves of kept days and only buries removed ones. Exception: a single day on a task with ordinary sub-tasks stays in the label (they inherit it, `getEffectiveDays`). A label annotation elsewhere is the older form, converted the next time the task's days are written; `repairMixedDayForm` (in `validateAndRepair`) resolves a merge that left both forms on one task

Default branch colors: Work `#F24E1E`, Family `#A259FF`, Me `#1ABCFE` (all customizable via color picker)

`BRANCH_CONFIG` - maps branch id → `{ side: 'left' | 'right' }`, controls radial layout placement

**The Vision** is a second map record, shaped like a week (`nodes`, `tombstones`, `crdtVersion`, `savedAt`) so the renderer, merge and context menu read it unchanged. It lives in the IDB `misc` store under `vision` (`VISION_STORAGE_KEY`) and syncs as its own Drive file. While the Vision is in view `weekData` **holds the vision record**, not a week: `mapRecord.kind` says which (`isVisionInView()`), `currentWeekKey` still names a week that is only in IndexedDB, and `isWeekInMemory(wk)` is the test for "this week is `weekData`". Every map edit saves through `saveMapRecord()`, never `saveWeek(currentWeekKey, ...)`. Week-only actions (done, unplanned, days, ticks, reusable, transfers, send to date, week navigation) are refused at the function on the Vision (`VISION_STATUSES`); `validateAndRepairVision` strips every week-only field. Full spec: `docs/specs/vision-canvas.md`. A week task may carry `vision` (an intention id, or `'none'` for operations), read through `effectiveVisionLink` / `resolveVisionLink` and never from a week action: `docs/specs/vision-link.md`. The quarterly walk-through, horizons and the dot: `docs/specs/vision-review.md`. Its state is the **third synced record**, `vision-history` (IDB `misc` key `VISION_HISTORY_KEY`, its own Drive file, `validateAndRepairVisionHistory`, `mergeVisionHistory`): the review in progress in `current`, append-only `snapshots` of the vision, `lastReviewAt`, `discarded` ids. It is never in an undo snapshot, a snapshot is never deleted (import and Drive merge unite, never replace), and reset, import and sign-out forget the in-memory copy through `forgetVisionHistory()`.

Week key format: `YYYY-WW` (e.g., `2026-14`), stored in localStorage as `zenit-week-2026-14`

Dated work (Send to the Future, the `schedule` record, occurrences, the Later tab) is documented in the `schedule` skill at `.claude/skills/schedule/SKILL.md` - load it before touching that code.

### Rendering
- Full `render()` on structural changes
- `patchMap(changedIds)` when the change is confined to a few nodes (a task added, an editor opened or closed, a move or reorder drop): builds only what is missing or named, removes what is gone, repositions the rest. It must draw exactly what `render()` would - both use `mapEdgeList` / `buildMapEdge` / `mapPaintOrder` / `buildMapNodeGroup`. A caller that cannot name the changed nodes calls `render()`
- While typing in the map editor nothing is rebuilt: `reflowEditLayout()` repositions via `repackLayout()` and only when the layout actually changed
- Surgical `updateNodeUI()` for visual-only updates (avoid full re-render when possible)
- `updateSummary()` for stats panel refresh
- `computeLayout()` calculates radial positions using recursive height and priority-based scaling (critical: 2.0x, high: 1.5x, normal: 1.0x); branches split left/right per `BRANCH_CONFIG`

### Key Functions
- `genId()` - generates a node ID using `crypto.randomUUID()` with a `crypto.getRandomValues` fallback for plain-HTTP contexts; always call this, never `crypto.randomUUID()` directly
- `touchNode(id)` / `touchLayout(id)` - the two merge stamps, and the line between them. `touchNode` says *content* changed (`_ts`, and it drops `_demo`); `touchLayout` says only *where the node sits* changed (`_posTs`, `_demo` untouched). A move - recenter-all, a drop, a branch side flip, a children reorder - calls `touchLayout` and never `touchNode`, because a device holding a stale week must not promote its copy of every node it dragged past. `mergeWeekData` reads the two independently: the node body from the higher `_ts`, `offX`/`offY`/`side` from the higher `_posTs`, both tying to remote
- `openWeekIntoView(wk)` - the single week-open path. `loadAndRender` (arrows, week bar, boot) and the `hashchange` handler both route through it, so materialisation hooks one place. Takes the week lock, which is **not** re-entrant
- `reloadApp()` - the one reload. The pull-down gesture and the quiet update reload call it (the logo does not - it fits the view via `resetView`); the browser's own reload needs nothing. The view (view, week, pan/zoom, open comment, Help) is saved only by `saveViewStateOnLeave`, when the page is hidden or ends (`visibilitychange` to hidden, `pagehide`), and restored at boot by `readViewRestore` on any start within 8 hours of that (`RESTORE_TTL_MS`) - a reload, or a phone waking an app it killed; a later start opens the Start view. A week rollover in between keeps the view and opens the current week (`rolled`); a link to another week wins over the restore. Sign-out and reset use `reloadAppFresh()`. Never call `location.reload()` elsewhere - `tests/reload-one-path.test.js` enforces it
- `syncStatusUp(nodeId, prop)` - propagates status up the tree after a child changes. `'unplanned'` uses the plain `every()` rule; `'done'` and `'dropped'` are two values on one outcome axis and are recomputed together - a parent is `dropped` when every child is dropped, and `done` when every child is closed (`done || dropped`) **and** at least one is done
- `getDroppedItems(dateStr)` - agenda rows for tasks dropped on a given date, keyed on `droppedAt` exactly as the Done log is keyed on `doneAt`
- `effectiveVisionLink(node, byId)` / `resolveVisionLink(node, byId, visionById)` - the link a week task lives under (own, else nearest ancestor's, `'none'` kept) and the intention it resolves to; pure, so they also run over weeks that are not in view
- `visionLookup()` - the vision's nodes by id whatever is in view (the live record on the Vision, else a cache read off the startup path); null until loaded, so every reader treats null as "no answer", never as "no intentions"
- `computeVisionServing()` / `visionServing()` - what each intention received over the last weeks, derived from the weeks and cached in memory only (never stored, never synced); the line, the starving mark and the Stats block read it
- `recordReviewDecision(id, decision)` - the one place a walk-through answer is stored in `current`; the bar, the keyboard and the agent bridge all end here
- `isAgendaRowNode(n)` - whether a node is eligible to be an agenda row of its own; shared by the cross-day Done scan and the Dropped group

## Coding Standards & Conventions
- **No em dash**: Never write the em dash (U+2014) anywhere: UI text, pages, docs, code, comments, tests or commit messages. Use a plain hyphen ("-"). `tests/no-em-dash.test.js` fails on any file that contains one.
- **Single File Policy**: Keep everything in `zenit-week.html` - never split into separate files. The one exception is `sw.js`: browsers only accept a service worker from a same-origin script URL, so it cannot be inlined or loaded from a `blob:`. The second and last exception is `vendor/editor.<hash>.js`, the lazy-loaded ProseMirror bundle for the comment editor: third-party code only, built from `vendor/editor-entry.js` (re-exports, nothing else) by `npm run editor:build` and SRI-pinned by the `COMMENT_EDITOR_BUNDLE` constant - the comment grammar, schema, Markdown bridge, loader and autosave stay in `zenit-week.html`. Nothing else may leave the single file; do not treat either exception as licence to split further. `sw.js` holds exactly two concerns - shell caching (the editor bundle included), and draining the offline upload queue on a Background Sync event. Keep application logic out of both: the page serializes the upload payload and its content hash, and the worker only decides whether pushing is safe (`canPushEntry`). CRDT merging, hashing and layout never move into the worker.
- **JavaScript**:
  - Always use `'use strict';`
  - Prefer `const` and `let` over `var`
  - Use camelCase for function and variable names
  - Avoid code duplication; prioritize modularity and reuse
  - Create SVG elements with `document.createElementNS('http://www.w3.org/2000/svg', tag)`
  - **Never use `innerHTML`, `outerHTML`, or `insertAdjacentHTML` with any user-controlled string** (node labels, branch names, or any data that originates from `weekData` or external sources such as Google Drive). Use `textContent`, `createTextNode()`, or explicit DOM construction (`createElement` + property assignment) instead. The only acceptable use of `innerHTML` is with fully static, constant strings that are entirely defined in code and never contain user data (e.g. calls to `iconSvg()`). Violating this rule opens XSS attack vectors - Drive sync means untrusted data can arrive even in a local-file context.
- **CSS**:
  - Use Flexbox for layout
  - Use kebab-case for IDs and class names
  - Keep all styles in the `<style>` tag in `<head>`
- **Cascading behavior**:
  - Done, dropped and priority changes cascade to all descendants
  - A task with tick leaves is done when all its ticks are closed (the ordinary roll-up); a legacy counter auto-marks done at `max`
  - `done` and `dropped` are mutually exclusive - setting either clears the other and its timestamps, at **every** write site, not just `setStatus`
  - Dropping a legacy counter freezes `val` where it stands; it is not zeroed and not filled to `max`

## Workflows
- **Testing**: Manual verification in browser - check drag-and-drop, zoom/pan, undo/redo, and localStorage persistence across refreshes. For data-logic changes also run the automated suite:
  ```sh
  npm test          # vitest
  npm run validate  # html-validate
  ```

## UI/UX Guidelines
- **Visual Style**: Modern, clean interface with rounded corners, soft shadows, professional color palette
- **Interactions**: Support both mouse (click/drag) and keyboard shortcuts. The keydown handler and the Help panel are the source of truth for hotkeys; check them for collisions before adding one.
- **Dark mode**: Full light/dark theme. Settings offers a System / Light / Dark select; `zenit-week-theme` in `localStorage` (and the synced colors blob) stores that preference, default `system`, which follows `prefers-color-scheme` live. `data-theme` always holds the resolved `light`/`dark`; `applyTheme(pref)` is the only writer
- **Feedback**: Provide visual cues for hover states and active operations (e.g., "panning" cursor, context menu with context-aware options)
- **Context menus**: Hide options that don't apply to the current node type
- **Agenda view**: One of the four top-level views (`V` Vision / `M` Mindmap / `A` Agenda / `S` Stats), not a sidebar. A day-tab strip (`1`–`7`, plus an Overdue tab on `0`) over a list of that day's activities, grouped into `Scheduled`, `Done`, `Any day` and `Dropped` - in that render order. Rows drag to reorder, swipe right to toggle done/undone (undrop, in the Dropped group), swipe left for the context menu
- **Dropped status**: A third value on the outcome axis (open / done / dropped) - "this will not happen", without erasing the task. On the map: branch colour at ~45% opacity, a corner-to-corner diagonal slash and a ⊘ badge; never Done's grey or horizontal strike-through, never the dashed stroke reserved for keyboard focus. Dropped tasks stay in the stats denominator in their own grey band, never arrive via `Transfer Unfinished`, never show as overdue, and are revived (flag cleared) by `Transfer Reusable` and `Next week`. `ctx-undone` is the shared way back to open from either closed state - there is no separate un-drop menu item
- **Daily log**: Not a separate panel - the Agenda's `Done` section is the day log: one row per activity completed or tick recorded that day, ordered by `doneAt`, with branch color dots and `n/total` tick pills. The `daily-log-*` class prefix is legacy naming for the shared agenda-row internals built by `buildAgendaItem()`; it is only ever called from the Agenda
- **Week statistics**: Live in the Stats view (`S`) - donut, per-branch follow-through, effort baseline and the multi-week cumulative flow, all fed by `computeWeekStats()`, plus the Vision and operations block (the share of done leaves that serve the Vision, from `computeVisionShare()`). `updateSummary()` does not render a drawer; it rebuilds the Help legend's branch items, refreshes the root node's completion ring via `updateCenterRing()`, and re-renders the Stats panel when it is open
- **Rich comments**: `node.comments` stays one plain string - Markdown in a fixed micro-grammar (`# ` heading, `- ` or `* ` bullet, `1. ` numbered item, `- [ ] ` / `- [x] ` checkbox, `**bold**`, `*italic*`, `[text](url)`, bare URL; everything else literal, no nesting, no escapes). `tokenizeComment()` is the single reader for the editor, the Agenda preview and the counter, and an untouched comment must re-serialize byte-identically. Link targets are `http:` / `https:` / `mailto:` only (`isSafeCommentUrl`), checked in the tokenizer, the schema's paste rule and every open path. The editor loads lazily; when it cannot, the plain textarea is the fallback. `npm run release` refuses to ship an outdated or stale editor bundle
- **Reusable tasks**: Activity nodes can be marked `reusable`; `Transfer Reusable` copies them (with counters reset) to the next week
- **Google Drive Sync**: Optional sign-in with Google to sync data across devices; stored only in the user's own Google Drive - Zenit Week runs no servers that hold user data (the sole backend is `/api/token`, an OAuth token-exchange function) and never stores user data itself
- **Internationalization**: English and Czech UI supported; `t(key)` helper reads from `TRANSLATIONS[currentLang]`; language persisted as `zenit-week-lang` in `localStorage` and synced via Drive
- **Deleting a task**: `deleteNode(id)` deletes at once, from every entry point (context menu, `Backspace`/`Delete` on the map, `Delete` in the Agenda, and programmatic callers). Nothing is asked: Drop is its own menu item and its own hotkey (`X`), so choosing Delete has already answered that question. The one exception, an occurrence of a repeating schedule entry, is documented in the `schedule` skill.
- **Dialogs**: Never use browser-native `confirm()`, `alert()`, or `prompt()`. Always use the app's custom confirm dialog - `showAppConfirm({ title, body, okLabel, danger, onConfirm })`. Any other dialog is built from the dialog row of the component table below. `Cancel` stays only where the dialog asks a question whose other answers commit (sign-out, reset, import); a dialog that configures a value is cancelled by its X

### UI components: sibling first
Before adding any control, find the nearest existing sibling of the same kind in the same container and copy its classes and structure exactly. If no catalogue entry fits, stop and ask; do not invent one.
- Skin lives on classes, never on IDs. An ID may set layout only (width, flex, margin, display).
- Every button, select, input, textarea and switch carries a catalogue class. Colours, radii, font sizes and z-index come from `:root` variables.
- `tests/design-system.test.js` enforces all of this. Its baseline lists may only shrink; never add an entry to make a test pass.
- The catalogue comment at the top of the stylesheet in `zenit-week.html` is the in-file copy of this table; the guard test keeps it in step with the CSS.

| # | I need | Use |
|---|---|---|
| 1 | Button | `.btn` (+ `.commit` on the one committing button of a dialog, `.danger` for destructive); in script `uiButton()` |
| 2 | Icon-only / close | `.icon-btn` |
| 3 | Select, text or number field | `.field`; inside a wrapper that already wears it (a prefixed or bare input), the input adds `.bare` |
| 4 | On/off setting | `.switch` in `.switch-row` |
| 5 | Settings entry | `.settings-label` + control inside `.settings-section` |
| 6 | Tabs | `.tab` |
| 7 | Dialog | `.dialog-shell` / `.dialog-header` / `.dialog-title` / `.dialog-body` / `.dialog-actions`; confirm via `showAppConfirm` |
| 8 | Side panel | `.app-panel*` |
| 9 | Popup menu | `.menu` surface with `.ctx-item` rows |
| 10 | Chip | `.btn.qab-pill`; in script `uiPill()`, or `buildBranchPill()` for a branch |
| 11 | Icon | `iconSvg(name)` |
| 12 | Toolbar button | `.undo-redo-btn` (undo bar), `.view-toggle-btn` (view switcher) - existing bars only, never a new one |

## Workflow Rules
- **One branch, one working tree**: Every branch lives in its own directory, so several branches can be worked on at once on this machine. Never `git checkout` a different branch inside an existing checkout - create a worktree instead (`git worktree add ../zenit-week-<branch> <branch>`). Before the first commit of any branch-scoped task, run `git worktree list` and confirm the current directory is on the intended branch; re-check after any gap, because the checkout can move underneath you.
- **No code in conversation**: Never show source code, diffs, or snippets in replies to the user - not in explanations, not in summaries, not in plans. Describe changes in prose (and tables where useful). Code belongs in files only. Exceptions: git commit messages, and shell commands the user is asked to run.
- **After every implementation**: summarize the change as a one-liner git commit message, then ask the user "Should I add and commit?" Never commit (or push) without asking first - the user decides when history changes.
- **Number table rows**: Every table in a reply to the user starts with a `#` column numbering the rows 1..n, so rows can be referenced by number.
- **End every reply with the next actions**: whenever anything is left for the user to do - verify in the browser, run a command, approve a commit, push, make a decision - close the reply with a short numbered "What to do next" list, one line per step, concrete and in order. No action pending: no list.
- **Chrome testing token budget**: When verifying in the browser (chrome-devtools MCP - navigating, seeding data, screenshots, `evaluate_script`), if a single testing effort burns more than ~5K tokens (especially when wrangling the environment, e.g. importing/seeding data into IndexedDB), stop and ask the user to set up the app state instead of grinding on it. Tell them what state you need (week populated, language, panel open), then just screenshot/measure to confirm.
