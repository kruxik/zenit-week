# TODO - Vision link

Plan: `tasks/vision-link-plan.md` · Spec: `docs/specs/vision-link.md` · Branch: `feature/vision-loop`

Order: **L1 to L7, strictly in sequence.** Check off only when AC and verification both pass. Anything decided beyond the spec goes under the slice as "Deviations and decisions".

House rules for every slice: single file; no em dash anywhere; no `innerHTML` with user data; no native dialogs; EN and CS strings in the same edit (Czech in informal address); sibling first for every control; `npm run csp` after any inline-script edit; never edit a design-system baseline list, loosen an assertion or delete a test. New functions a test needs are exported through the destructuring list in `tests/setup.js`.

---

## L1 - Model (logic only) <- regression cliff

- [x] T1.1 - `validateAndRepair`: rule L2. Keep `vision` only on a node of `type: 'activity'` that is not a day leaf (`dayChild`), not a tick leaf (`tickChild`) and whose value is `'none'` or passes `isValidNodeId`; delete it anywhere else (branch, center, counter, managed leaves, any other value). Shape only: never check that the target exists (L5).
- [x] T1.2 - `effectiveVisionLink(node, byId)` beside `loadVision`: walk up through parents while they are activities, return the first own `vision` (an id or `'none'`), else `null`. Pure: takes the node map, never reads `nodeMap` or `weekData`. Guard against a parent cycle.
- [x] T1.3 - `resolveVisionLink(node, byId, visionById)`: the vision node, or `null` when the effective link is absent, `'none'`, or names nothing in `visionById` or a node that is not `type: 'activity'` (L4, L5). A let-go or achieved target still resolves.
- [x] T1.4 - Vision lookup for week views: `visionLookup()` returns a `Map` of id to vision node (from `weekData` while `isVisionInView()`, else the cached copy) or `null` while never loaded; `refreshVisionLookup()` loads it with `loadVision()`. Refresh from `saveVision`, `mergeRemoteVision`, `onPeerVisionSaved`, the import path, and clear on sign-out / reset / dev reset. First load is lazy after boot and never blocks opening a week.
- [x] T1.5 - `stripVisionNode` / `VISION_NODE_FIELDS` untouched; a test proves a vision node arriving with `vision` loses it (L3).
- [x] T1.6 - `tests/vision-link-model.test.js` (spec section 8, row 1): validator keeps a valid id and `'none'`, deletes anything else and deletes the field on branch, day leaf, tick leaf, counter; effective link through three levels; `'none'` stops inheritance; dangling resolves to unlinked and is **not** stripped; a vision branch is not a target; `mergeWeekData` carries the field on `_ts` both ways.
- [x] T1.7 - The pin: a week with no `vision` field anywhere validates and serializes byte-identically to before (compare `JSON.stringify` of `validateAndRepair` output against a fixture taken from the untouched code path, and the week content hash).
- [x] T1.8 - Docs: `CLAUDE.md` data model block gains `vision` with a one-line comment; `docs/specs/vision-canvas.md` marks non-goals 2 and 3 as lifted by `vision-link.md` and adds `vision` to the "never on a vision node" list.
- [x] T1.9 - `npm test` + `npm run validate` + `npm run csp` green.

### L1 deviations and decisions

- The vision lookup is rebuilt from `weekData` on every `visionLookup()` call while the Vision is in view (no memo): a memo keyed on the live, in-place-mutated record would go stale, and the build is one pass. Later slices that call it per node should hoist the call.
- A second read in flight is guarded by a sequence counter (`_visionLookupSeq`), so a slow `refreshVisionLookup()` never overwrites a newer save, merge or clear. The helper `_setVisionLookup(record)` is the one writer (null clears); it is exported to tests only.
- `onPeerVisionSaved` refreshes the lookup from IndexedDB when a week is in view (it used to return at once); a Drive merge that changes nothing leaves the lookup alone.
- Import refreshes the lookup (awaited, one IDB read) right after the records are rewritten; sign-out and dev reset clear it before wiping.
- First load: `startVisionLookupWhenIdle()`, called after `startBridgeWhenIdle()` at boot, uses `requestIdleCallback` (timeout 5 s) with a 3 s timer fallback, like the editor prefetch.
- `refreshVisionLookup` reads the raw value (not `loadVision`, whose contract is untouched) so a failed read keeps the previous lookup; `mergeRemoteVision` caches the merged record only after its write landed.
- `effectiveVisionLink` starts at the node whatever its type (a counter, day leaf or tick leaf inherits); only an activity reads an own value.
- The byte-identical pin is a literal JSON string and week content hash captured from the validator at HEAD (`git show HEAD:zenit-week.html` run through a throwaway harness copy), inline in `tests/vision-link-model.test.js` (no extra fixture file).

**AC:** a week task can carry `vision` and it survives load, save and merge; nothing else can; the effective and resolved link follow section 2.2; a week without the field is byte-identical to today.
**Verify:** `npm test`. No visual change anywhere.

### CHECKPOINT 1 - reviewer passes before L2

---

## L2 - Carry between weeks (logic only)

- [x] T2.1 - Load the `schedule` skill (`.claude/skills/schedule/SKILL.md`) before touching schedule code.
- [x] T2.2 - `transferFromPrevWeek`: confirm the whole-node copy keeps `vision` for Transfer Unfinished and Transfer Reusable; in the name-merge branch (`findReuseTarget`) a destination with no own `vision` takes the source's own value (and is `touchNode`d in the destination record's terms, as the neighbouring merged fields are); an own destination value is never overwritten.
- [x] T2.3 - `moveNodeToWeek`: the moved root keeps its own value; a root that only inherited gets its **effective** link written as own before it is detached, unless the destination parent it merges under gives the same effective link.
- [x] T2.4 - `validateAndRepairSchedule`: optional `vision` (`'none'` or `isValidNodeId`), spread in only when set, exactly like `reusable`. An entry without it keeps its content hash (`scheduleContentHash`).
- [x] T2.5 - `sendNodeToDate` (entry creation): copy the task's **effective** link into the entry.
- [x] T2.6 - `materialiseWeek`: an occurrence planted from an entry carries the entry's `vision` as an own value.
- [x] T2.7 - `tests/vision-link-carry.test.js` (spec section 8, row 2): Transfer Unfinished, Transfer Reusable, move to next week, send to a date, a planted occurrence; name-merge fills an empty destination and never overwrites; an inherited link survives a move of the sub-task alone; an old entry's hash is unchanged.
- [x] T2.8 - `npm test` + `npm run validate` + `npm run csp` green. **`tests/transfer*.test.js` and `tests/schedule.test.js` pass unmodified.**

**AC:** no carry path loses a link; no carry path invents one; schedule entries written before the field keep their hash.
**Verify:** `npm test`.


### L2 deviations and decisions

- Name-merge in `findReuseTarget` only fires for bridge containers (tasks with children), so the fill-an-empty-destination rule is exercised on those; the fill applies to any hit (id, prevId or name) on an activity with no own `vision`, stamping `_ts` and dropping `_demo`.
- Transfer Unfinished cannot carry an open child without its parent (a parent closes only when every child is closed, and dropping cascades down), so no extra write there; covered by a test.
- `moveNodeToWeek`: only the moved root gets the own value (checked against the destination parent by reading its effective link in the destination map); bridging shells copy the ancestor whole, so they keep their own value. A day or tick leaf is skipped (no link of its own). Alternative not taken: also re-anchoring middle shells merged into a differing destination parent.
- `moveNodeToWeek`, round 1: a day or tick leaf moved alone into a destination parent that does not give its effective link gets the link written on that parent (merged task or fresh shell), only when the parent has no own value; never on the leaf (rule L2). Writing on the parent can change what its other children inherit; accepted, it is the Transfer name-merge fill rule. Transfer name-merge into a parent with its own different link is pinned by a test (the child follows the parent). Undo of the leaf case is covered with the real IDB.
- `sendNodeToDate`: each leaf entry gets that leaf's effective link (own, else nearest ancestor), `'none'` included.
- Decision pinned by tests: a task with no effective link that is carried (move to a week, send to a date, Transfer name-merge) under a destination parent that has a link inherits that parent's link and gets no own `vision`. This is the spec's source 1 (structure): a task under a linked task serves that intention. Alternative rejected: writing `'none'` on the carried task, which would put an explicit "operations" choice on a task the user never made, and name memory would then remember it.
- Name-merge fill writes an own value only when the destination's effective link differs from the source's own value and it has no own value; a destination that already resolves to the same link gets no write (no `_ts` bump, no needless anchor).
- Undo is covered for a Transfer whose name-merge filled a link and for send to a date (entry removed, task restored with its link).
- `plantOccurrence`: the entry's `vision` is written as an own value only when the effective link the occurrence would inherit from its host (read from the record's node map) differs from it, so the decision depends on the entry and the destination record alone and two devices agree.
- `laterRowNode` left unchanged (Later rows have no use for the link in L2).

### CHECKPOINT 2 - reviewer passes before L3

---

## L3 - Name memory (logic only)

- [x] T3.1 - The index: a `Map` from the folded label to `{ vision, week, ts }` of the most recent anchor (M1: by week key, then `_ts`). Folding uses `foldLabel` on the same stripped label form `findReuseTarget` compares, so "Run (Mo)" and "Run" meet (a stored "Run 3x" stays a separate name where days win, as in `findReuseTarget`).
- [x] T3.2 - Build (M2): lazily after boot (idle), from the week in memory plus the 8 weeks before `todayWeekKey()`, read with `loadWeekIDB` (read-only: no save, no materialise). Refresh when a week is saved (`saveWeek` tail, debounced or incremental for that week), on Drive merge and on a peer tab's week save. A read failure for one week logs and skips it.
- [x] T3.3 - `rememberedVisionLink(label)`: the remembered value, or `null` when the index is not ready, the folded label is empty, or a remembered id no longer resolves in `visionLookup()` (M5). `'none'` is returned as is.
- [x] T3.4 - Apply (M3, M4): in `applyLabelEdit` when `isNew`, on a week only, for a `type: 'activity'` that is not a managed leaf, after label magic, when `effectiveVisionLink` of the new node is `null`: write the remembered value as an own `vision` in the same undo step, no toast. Never on rename.
- [x] T3.5 - Confirm Quick add (`submitQuickAdd`) and the bridge's `add_task` reach the same hook through `createTask`; where one does not, route it there rather than writing a second hook.
- [x] T3.6 - `tests/vision-link-memory.test.js` (spec section 8, row 3): most recent anchor wins; `'none'` is remembered; no memory on rename; none when the parent already gives a link (id or `'none'`); an unready index gives nothing and breaks nothing; a dangling remembered id is not applied; undo of the creation removes node and link together.
- [x] T3.7 - `npm test` + `npm run validate` + `npm run csp` green.

**AC:** typing a task name that was an anchor in the last 8 weeks links it with no question, no toast and no delay; nothing else about creating a task changes.

### L3 deviations and decisions

- Label form: `_normLabel` (day tags stripped, trimmed, lowercased) on both sides, the very function `findReuseTarget` uses, so there is one normaliser; `foldLabel` was rejected because it falls back to raw text for a label that is only a day group. `Nx` labels: label magic strips the count from the stored label before the hook runs, so "Run 3x" and "Run" meet; the count stays in the label only where days win or N is 1, and those are separate names, as in the name-merge. Alternative: strip `Nx` in the memory too; rejected, it would diverge from `findReuseTarget`.
- Index kept per week (week key -> folded label -> best `{ vision, ts }`), newest week read first, instead of one flat Map: a save re-scans only its own week, and "week key, then `_ts`" needs no merge step.
- Weeks kept: the 8 before today's week, today's week, and the week in memory wherever it is (a future week in view counts). Peer-tab saves of a week not in memory are re-read from IndexedDB, read-only; saves and Drive merges scan the data in hand, no read.
- Quick add, the bridge's `add_task` and the map editor all end in `applyLabelEdit(..., { isNew: true })`; the one hook there serves them, no second hook.
- The week in view is scanned in `openWeekIntoView` (and the weeks left are pruned there); undo of the next week and on-demand import refresh their week; import calls `resetNameMemory()` and restarts the build after the repaint.
- Test seam: `tests/setup.js` exports `rememberedVisionLink`, `buildNameMemory`, `refreshNameMemoryWeek`, `refreshNameMemoryWeekFromIDB` and gains `_state.resetNameMemory`.
- Round 2: the import's background pass and a reset from another device (`_handleResetTokenMismatch`) are covered (refresh per written week; reset then restart); a build carries a generation so a reset mid-read cannot fill the new index; `rememberedVisionLink` re-checks the window; `reopenWeekIntoView` re-scans its week; a week that reads as null is left unindexed instead of stored empty. The "Run 3x" wording of T3.1 is corrected: a stored "Run 3x" stays its own name, as in `findReuseTarget`.
**Verify:** `npm test`.

### CHECKPOINT 3 - reviewer passes before L4

---

## L4 - Week map: link by hand, anchor badge

- [x] T4.1 - `applyVisionLink(id, value)` (body: set an id or `'none'`, or delete on `null`; `touchNode`) and `setVisionLink(id, value)` (week only, activity that is not a managed leaf; no-op when unchanged; `takeSnapshot`, body, `saveMapRecord`, repaint, one toast *Linked to: {label}* / *Link cleared* / *Operations, no link*). Sibling to copy: `setHorizon` / `applyHorizon`.
- [x] T4.2 - Context menu: `ctx-vision-link` (*Vision link...* / *Vazba na vizi...*, icon `#icon-telescope`) in the menu HTML next to its nearest sibling item; `showContextMenu` hides it on branch, center, day leaf, tick leaf, counter, on the Vision, in the Agenda entry context where the sibling week-only items are hidden, and when the vision lookup holds no intention.
- [x] T4.3 - The picker dialog: `.dialog-shell` / `.dialog-header` / `.dialog-title` / `.dialog-body`, closed by its `.icon-btn` X (no Cancel: it configures a value), a `.field` filter on top, two fixed rows (*Operations, no link*; *Inherit* when an ancestor gives a link, else *Clear*, shown only when the task has an own value), then the vision as an indented list: branch rows (not selectable, colour dot) and open intention rows; let-go and achieved left out. The current choice is marked. Choosing writes through `setVisionLink` and closes. Every label through `textContent`. Esc closes it (one entry in `ESC_DISMISSALS`, placed with the other dialogs).
- [x] T4.4 - Anchor badge: `#icon-telescope` in the `rightIcons` list of `makeNodeGroup` for a week activity whose **own** link resolves; the same condition added to the right-hand badge count in the node width measure, so the label stays centred. None for inherit-only, `'none'`, dangling, or while the lookup is `null`.
- [x] T4.5 - `updateNodeUI` / repaint: a link write and the lookup becoming ready both repaint the affected nodes (a full `renderIfVisible()` is acceptable: the badge changes node width).
- [x] T4.6 - i18n: `menu.visionLink`, `visionLink.title`, `visionLink.filter`, `visionLink.operations`, `visionLink.inherit`, `visionLink.clear`, `toast.visionLinked`, `toast.visionLinkCleared`, `toast.visionLinkNone`, `help.vision.link`; `en` and `cs`.
- [x] T4.7 - Help panel: one row under the Vision section explaining the link (the starving mark is added to the same row in L5).
- [x] T4.8 - No hotkey: confirm the keydown handler gains nothing.
- [x] T4.9 - `tests/vision-link-ui.test.js`, part 1 (spec section 8, row 5): menu gating per node type and per record; the picker writes one undo step and one toast; no-op on the same value; badge conditions (own resolving yes; inherit, `'none'`, dangling no).
- [x] T4.10 - `npm test` + `npm run validate` + `npm run csp` green; `tests/design-system.test.js` passes with its baseline lists untouched.

**AC:** a task can be linked, set to operations and cleared from its context menu in one undo step; an anchor wears the telescope and its label stays centred with any other badges; a user with an empty vision never sees the menu item.
**Verify:** browser on `http://localhost:3000/zenit-week.html`, light and dark: link a task, check the badge beside a comment badge and a priority icon, undo, filter the picker.

### L4 deviations and decisions

- The picker is a popover (`#vision-link-panel`, dialog-shell family, sibling of the baseline panel) anchored beside the context menu, closed by its X, Esc (one `ESC_DISMISSALS` entry) and a click outside. Its rows are `addCtxItem` rows (`.ctx-item`, selected row `ctx-item-selected`), depth carried in a `--vl-depth` custom property; new classes `vl-list`, `vl-branch`, `vl-fixed`, `vl-dot` are not control-like, so no baseline list moved.
- `setVisionLink` refuses a target that is not an activity of the vision lookup (and any value while the lookup is null). Dangling links stay legal in the model; they are just never written by hand. Alternative: accept any valid id.
- Achieved intention in the picker: its row is omitted but its open children stay, at the depth the achieved row would have had. A let-go intention drops its whole subtree (the let-go cascades). Simplest correct form.
- Fixed rows: Operations is marked when the own value is `'none'`; Inherit (an ancestor gives a link) or Clear shows only when the task has an own value, and is never marked. The fixed rows stay while the list is filtered.
- Filter uses `foldLabel` (lower-cased, day tags stripped), the app's existing fold; a branch row stays when any intention under it matches (intention parents of a match are not kept).
- The repaint when the lookup changes: `_visionLookupChanged` compares a signature of the vision's intention ids and repaints once only when it moved, the Mindmap is in view, and some week task carries an id link. Label edits in the vision do not repaint.
- Help row `help.vision.link` carries only the link (the starving mark joins it in L5).
- Test harness: `tests/setup.js` element stub gained `style.setProperty`, `append`, a recorded `children` list, and `_state.getMapDirty/setMapDirty`; new exports for the L4 functions. No existing assertion changed.
- Verified in a browser by the round 1 reviewer (centring, picker, badges, themes, both languages); a true 400 px viewport was inferred from the width and clamp rules only. Round 1 fixes: the repaint when the lookup changes now also runs while another view is in front (renderIfVisible flags the map stale on the mobile Agenda); the picker filter folds accents and whitespace; the picker panel CSS joins the colour-picker/baseline rule. Open for the owner: the picker is a popover in the dialog vocabulary, not a modal dialog (spec 5.1 row 3).

### CHECKPOINT 4 - reviewer passes (browser) before L5

---

## L5 - Serving on the Vision

- [x] T5.1 - `computeVisionServing(now = new Date())`: async; reads the vision (memory when in view, else `loadVision()`) and the weeks of the lookback (memory for the week in memory, else `loadWeekIDB`); returns `{ byId: Map(id -> { done4w, rollup4w, lastServedWeek, starving }), anyLink }`. Window: the current calendar week and the 3 before; lookback: 12 weeks, both anchored on today. A done leaf is a done node that `computeWeekStats` would count as a leaf (reuse its leaf test: extract it into a shared helper if it is inline; do not copy it). A week that fails to read logs and counts as empty.
- [x] T5.2 - Starving (section 4.2, rules 1 to 5), computed in the same pass: critical, open, `rollup4w === 0`, parent not starving, and at least one resolving link anywhere in the lookback.
- [x] T5.3 - Cache and invalidation: one cached result (`visionServing()` returns it or `null`); recompute (debounced) when the vision is saved or a week inside the lookback is saved (local save, Drive merge, peer tab); redraw the Vision only when it is in view and a number changed. Never stored in a record (boundary 3).
- [x] T5.4 - Sprite: add `icon-hourglass-empty` (Tabler outline, as the neighbouring symbols).
- [x] T5.5 - Starving badge: in the `rightIcons` row of `makeNodeGroup` beside the horizon badge, in the existing warning colour variable; same condition in the width measure. Not on let-go or achieved.
- [x] T5.6 - Serving line: `servingLineText(node)` appended as a last label line in `nodeDisplayLabel` exactly where `achievedDateText` is appended (so `computeLayout` measures it), drawn in the muted text colour. Shown only on a direct target of a link in the lookback or on a starving node; wording per section 5.2 row 2; never on let-go or achieved; never while editing the node.
- [x] T5.7 - i18n (with plural-safe wording in Czech): `vision.serving.thisWeek`, `.lastWeek`, `.weeksAgo`, `.lastServed`, `.nothing`; Help row from L4 gains the starving mark.
- [x] T5.8 - `tests/vision-serving.test.js` (spec section 8, row 4): `done4w`, `rollup4w`, `lastServedWeek` over a four-week fixture; tick and day leaves count one each; the window is anchored on an injected today, not on `currentWeekKey`; starving rules 1 to 5 each on and off, including "no link anywhere means no mark and no line"; a failing week read counts as empty.
- [x] T5.9 - `npm test` + `npm run validate` + `npm run csp` green.

**AC:** opening the Vision shows which critical intentions received nothing for 4 weeks and, on linked intentions, how much and when; a user with no links sees a Vision identical to today's.
**Verify:** browser on localhost: link an anchor, add a sub-task, mark it done, open the Vision and read the line; clear the link and see it go; make a critical intention and check the mark appears only once another link exists.

### L5 deviations and decisions

- Hook sites: the serving is invalidated from the name memory's own hooks (`refreshNameMemoryWeek`, `refreshNameMemoryWeekFromIDB`, `resetNameMemory`) and from `_visionLookupChanged` (vision saved, merged, peer tab, cleared), no parallel hooks. Alternative: new calls at each save site. Cost: opening a week inside the lookback also schedules one debounced recompute (no redraw when nothing changed).
- Nothing is kept fresh until the serving has been asked for once (the Vision opening, or a first compute); before that the hooks are no-ops. Debounce 400 ms.
- The vision is read from `visionLookup()` (memory while in view, the cache otherwise) and from `loadVision()` only when the cache is null, so a failed vision refresh never blanks the marks.
- Each entry carries one field beyond the four of the spec, `direct` (the serving line needs it); the result also carries `anchorWeek`, which `servingLineText` measures k against so the numbers and the wording agree.
- `scanWeekVisionLinks(nodes, byId, visionById)` is the one per-week walk (done leaves with their intention, and every intention any task resolves to); L7 reuses it.
- `isStatsLeaf(n, byId)` extracted from `computeWeekStats`; `weekKeyForDate(date)` extracted from `todayWeekKey`.
- Serving line cases the spec leaves open: a direct target with nothing done in the window but served through its steps (rollup above zero) has no line, the count lives on the steps; a direct target with nothing done anywhere and not starving has no line. "nothing for 12+ weeks" only on a starving node.
- Colours: the line uses `--text-secondary` (the muted `--text-muted` is unreadable on a branch tint); the badge uses `--accent-warning-text`. Czech wording avoids plurals that need 1/2-4/5+ forms ("hotovo", "před {k} týdny" with k at least 2).
- No coachmark hint for the starving badge (a new hint is outside the slice).
- L4 nit: `_visionLookupChanged` now repaints through `repaintMapLater()` (new): `scheduleRender()` for a visible canvas, a synchronous dirty flag for a hidden one. `renderIfVisible` now asks the extracted `mapCanvasHidden()`; `tests/map-dirty-tracking.test.js` passes unmodified.
- In the width measure list the starving icon is placed before the horizon icon so the L4 regex in `tests/vision-link-ui.test.js` stays valid unmodified; the count is order-independent and the drawing order is horizon then starving.
- Redraw after a recompute is skipped while a node is being edited; the commit repaints.
- Open for the owner: a legacy counter leaf is counted by its `done` flag, while Stats counts it by `val` against `max` (old weeks only; the spec is silent).
- Open for the owner: the line pairs the node's own `done4w` with `lastServedWeek`, which includes descendants, so an intention served this week only through a step can read "1 done · this week" for its own older task (literal to spec 5.2 row 2).

### CHECKPOINT 5 - reviewer passes (browser, numbers against a hand count) before L6

---

## L6 - Add to week + Stats block

- [x] T6.1 - `ctx-add-to-week` (*Add to this week* / *Přidat do týdne*) in the menu HTML; shown only on the Vision, on an open intention (not let-go, not achieved, not a branch).
- [x] T6.2 - `addIntentionToWeek(id)`: read the intention's label (first line only) and its vision branch label **before** the swap; `await switchView('mindmap')`; continue only if the week is in view (`!isVisionInView()`); pick the week branch whose `foldLabel` equals the vision branch's, else the first branch; `takeSnapshot`, `createTask` (label magic applies), set `vision` to the intention id through `applyVisionLink`, save, then reveal and pulse as `show_task` does (`findInMindmap`). One week undo step.
- [x] T6.3 - Stats: `_computeSummarySignature()` includes `vision`; `computeVisionShare()` (pure over the week in view + `visionLookup()`): done weight whose link resolves against the rest of the done weight, with `getPriorityWeight`, plus per vision branch shares.
- [x] T6.4 - `renderStatsPanel`: block *Vision and operations* / *Vize a operativa* built from the existing `_stats*` helpers (a two-band bar from `_statsBarSeg`, legend rows from `_statsLegendItem` with the branch colour dot); hidden entirely when the week has no resolving link. Read `docs/specs/stats-panel.md` first.
- [x] T6.5 - i18n: `menu.addToWeek`, `stats.vision.title`, `stats.vision.vision`, `stats.vision.operations`; `toast.addedToWeek` deliberately not added (no sibling toast, see deviations).
- [x] T6.6 - `tests/vision-link-ui.test.js`, part 2: Add to week lands on the Mindmap, in the matching branch (and in the first branch without a match), linked, undoable with one Ctrl+Z, and never writes the vision record; menu gating; Stats block hidden without links and showing the hand-computed share with them.
- [x] T6.7 - `npm test` + `npm run validate` + `npm run csp` green; `tests/stats.test.js` and `tests/summary.test.js` unmodified.

### L6 deviations and decisions

- No toast on Add to week (T6.5 `toast.addedToWeek` not added): no sibling cross-view action (Find in mindmap, the week bar) shows one, and the reveal and pulse is the feedback.
- The Stats block is hidden also when links resolve but no done weight exists yet (a bar over zero is meaningless); the spec only names "no resolving link". Alternative: draw an empty two-band bar.
- Block lives in its own `#stats-section-vision` container (after Effort & balance, before the trend), `hidden` while it has nothing to show; `_renderStatsEmpty` clears it.
- `_visionLookupChanged` re-renders the Stats panel when open and the lookup signature moved, so the block appears when the vision loads.
- `addIntentionToWeek` returns the new task id, or null when nothing was written; it refuses (and does not leave the Vision) for a let-go, achieved or branch node.
- Review round 1: the branch-row head is now `_statsBranchHead`, shared with `_statsBranchRow`; the click handler catches a failed week load; tests pin persistence, reveal, refusals and explicit-link-over-memory. Left as is: rows are rounded each on their own so they may not sum to the legend (nit); the block shows "Vision 0%" when only open tasks link (the spec's letter); demo vision branches are not relabelled on a language switch (pre-existing); an intention with an empty first line does nothing (labels are trimmed on the Vision).
- Per-branch rows show each branch's share of the whole done weight (not of the vision part); sorted by weight, descending.

**AC:** one menu click turns an intention into a linked week task the user can undo; the Stats view shows the vision share of the done work only when there is one.
**Verify:** browser on localhost: Add to week from an intention, Ctrl+Z; mark linked and unlinked tasks done and compare the Stats bar with a hand count.

### CHECKPOINT 6 - reviewer passes (browser) before L7

---

## L7 - Agent surface

- [x] T7.1 - Read `docs/specs/agent-bridge.md` and `docs/specs/mcp-updates.md` first.
- [x] T7.2 - `projectTask`: `vision` is `null`, `{ id, label, inherited }` for a resolving link, or `{ none: true, inherited }`; dangling projects as `null`; with the lookup not loaded, `null`.
- [x] T7.3 - `add_task`: optional `vision` (an intention id or `'none'`); an id that is not a vision intention answers `bad_args`; refused on the Vision. Without it sources 1 and 3 apply (already true after L3; an explicit value wins over name memory).
- [x] T7.4 - `set_vision_link` (new): `id`, `vision` (id, `'none'` or `null`); `check` / `apply` through `applyVisionLink`; no-op rule as `set_priority`; `wrong_type` on a branch, a managed leaf or a vision node; `not_in_view` as the other node tools; agent toast.
- [x] T7.5 - `projectIntention`: `served: { done4w, rollup4w, lastServedWeek, starving }` from the serving cache, `null` while not computed. `read_vision` triggers a computation when none is cached so the first read is not empty-handed.
- [x] T7.6 - `vision_activity` (new, read): `id` optional, `weeks` default 4, maximum 26; per intention the done leaves resolving to it or its descendants, `{ week, label, doneAt, taskId }`, newest first. Shares the per-week scan with `computeVisionServing` (one function walks a week's done leaves; do not write a second walk).
- [x] T7.7 - `mcp/core.js` (`READ_TOOLS`), `mcp/server.js`, `BRIDGE_TOOL_DOCS`, `BRIDGE_INSTRUCTIONS` and `mcp/README.md`: the one sentence of section 6 row 6; `docs/specs/agent-bridge.md` section 8 updated.
- [x] T7.8 - `npm run mcp:baseline`; the diff of `mcp/baseline-manifest.json` holds only the new tool, argument and fields. **Never `npm run mcp:publish`.**
- [x] T7.9 - Tests in `tests/agent-bridge.test.js` and `tests/mcp-server.test.js` for every row of section 6 (added, none loosened).
- [x] T7.10 - `npm test` + `npm run validate` + `npm run csp` green.

**AC:** the agent can read a task's link, set and clear it, add a linked task, and answer "what did I do for X this quarter" with one `vision_activity` read; nothing was published.
**Verify:** `npm test`; baseline diff read line by line.

### L7 deviations and decisions
- `set_vision_link` clears with `vision: null` as the spec says, and also with the string `'clear'`: the tool schema the manifest allows is a plain string type (`cleanSchema` has no `anyOf` or type arrays, and widening it is a server release), so an agent whose client validates input could never send null. Alternative: a server change with `minServer` bumped; refused as out of scope.
- No server version or `minServer` change: the new tools are served from the manifest and need no hook. The one server edit is `vision_activity` in `READ_TOOLS`; an older server just counts the call against the write budget. `mcp/manifest.json` (the extension's tool list) gained both tools, because its test pins it to the baseline order.
- `projectTask.vision` for an explicit `'none'` is `{ none: true, inherited }` even when the lookup is not loaded (it needs no lookup); only a real target projects as null then.
- `add_task` and `set_vision_link` load the vision lookup (`refreshVisionLookup`) in `bridgeRunTool` when the call names an intention and the lookup has not arrived, so validation never depends on the idle boot load.
- `vision_activity`: the whole-vision form lists only intentions that received something; with `id` the intention is always listed (empty `done`). A tick or day leaf is reported as its task (`label`, `taskId`), one row per recorded leaf. A vision branch id answers `wrong_type`, an unknown id `not_found`. The `served` object is returned even when no link exists anywhere (zeros, `starving: false`): the agent is not the UI of boundary 5.
- The baseline diff holds the two tools, `add_task.vision`, one instruction sentence and the `vision` resource description (it now mentions `served`).
- Existing test touched: `agent-bridge.test.js` "read_vision projects the stored vision without opening it": the exact projection now has `served`. `tests/setup.js` gained accessors (`setWeekBehindVisionUnopened`, `setStatsPanelOpen`), the three projection exports, and `clearToast` also hides the toast (a visible agent toast delayed a later update-toast test).
- L6 nits: rollover race closed in `addIntentionToWeek` (in flight or pending swap refuses); tests pin it, the view half of the guard, the Stats re-render in `_visionLookupChanged` and `_renderStatsEmpty` hiding the block; `docs/specs/stats-panel.md` F4 names the Vision block.

### CHECKPOINT 7 - reviewer passes; vision-review may start

### L5 review round 2
- Added tests: an ancestor served only through a descendant outside the window (lastServedWeek and line), and a dropped leaf under a linked anchor feeding nothing.
- Left as is: the redraw-only-on-change test stays a source pin (the repaint path is not observable in the sandbox); take-back showing the mark after the 400 ms debounce; the updateNodeUI `.achieved-badge` skip (needed so a surgical repaint keeps the trophy's own ink); no-line wording for a direct target with nothing done awaits the owner.
