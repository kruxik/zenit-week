# Plan - Vision link

Source spec: [`docs/specs/vision-link.md`](../docs/specs/vision-link.md)
Task list: `tasks/vision-link-todo.md` · Branch: `feature/vision-loop` · Single file: `zenit-week.html` (+ `mcp/` in L7)
Sibling: `tasks/vision-review-plan.md` starts only after L7 is committed.

## Principles

- **Vertical slices.** Each slice is one path a user or a test can exercise end to end.
- **Single-file policy.** Everything lands in `zenit-week.html`; the bridge slice also touches `mcp/`. `sw.js` is not touched.
- **Each slice ships with:** code + EN/CS i18n (where user-visible, Czech in informal address) + vitest coverage. `npm test`, `npm run validate` and `npm run csp` green before commit.
- **One commit per slice.** This run is authorised to commit without asking; a checkpoint means an independent reviewer passed the slice.
- **The three principles decide what the spec leaves open:** nothing is filled in up front; no new node type or field where an existing mechanism does; the app holds the state and the bridge is thin.
- **Spec section 10 is settled.** Anything decided beyond it is written under the slice in the todo file ("Deviations and decisions").

## Dependency graph

```
L1  Model: field, validator, effective/resolve, vision lookup     (logic only)
 |
 +--> L2  Carry: transfers, move, schedule entries, occurrences   (logic only)
 |
 +--> L3  Name memory: index + the three creation paths           (logic only)
 |
 +--> L4  Week map: setVisionLink, picker, menu item, anchor badge
 |      |
 |      +--> L6  Add to week + Stats block
 |
 +--> L5  Serving: computeVisionServing, starving, mark and line on the Vision
        |
        +--> L7  Agent surface (reads L3, L4's write body, L5's cache)
```

L2, L3, L4 and L5 each depend only on L1. They are still built strictly in the order L1 to L7: one file, one implementer at a time.

## Why L1 is alone and first

L1 adds a field the week validator must police (`validateAndRepair` runs on every load, every merge and inside `validateAndRepairVision`). A mistake there changes every week on every device. So L1 is logic only, pinned by one test that a week with no `vision` field anywhere validates and serializes byte-identically to today, and nothing visual ships until that is green.

L1 also adds the one thing every later slice needs while a **week** is in view: a read-only lookup of the vision record's nodes. `weekData` is the week then, so the vision has to be read from IDB once and kept fresh.

## Slices

### L1 - Model (logic only)

`vision` on a week activity; rule L2 in `validateAndRepair`; `effectiveVisionLink(node, byId)` and `resolveVisionLink(node, byId, visionById)` beside the Vision storage functions (`loadVision` / `saveVision` neighbourhood); the vision lookup (`visionLookup()` returning a `Map` or `null` while not loaded, `refreshVisionLookup()`), refreshed by `saveVision`, `mergeRemoteVision`, `onPeerVisionSaved`, import and the reset paths, and read from `weekData` itself while the Vision is in view. Docs: `CLAUDE.md` data model block, `docs/specs/vision-canvas.md` (non-goals 2 and 3 lifted, `vision` in the "never on a vision node" list).

**Risk:** `validateAndRepair` is shared with the vision record through `validateAndRepairVision`; the vision's own stripping (`stripVisionNode`, `VISION_NODE_FIELDS`) must keep removing `vision` there (L3) and must not be edited. **Risk:** the validator must not "repair" a dangling id (L5): other weeks hold it and are not in memory. It validates shape only (`isValidNodeId` or `'none'`), never existence.

### L2 - Carry between weeks (logic only)

`transferFromPrevWeek` (name-merge branch through `findReuseTarget`: an empty destination takes the source's own value, an own value is never overwritten), `transferUnfinished`, `transferReusable`, `moveNodeToWeek`, `validateAndRepairSchedule` (optional field, absent when unset, as `reusable` and `comments`), `sendNodeToDate` (the **effective** link goes into the entry), `materialiseWeek` (the occurrence carries the entry's value). Load the `schedule` skill first.

**Risk:** a moved or sent sub-task loses its parent and with it the inherited link. Wherever a node is detached from an ancestor that gave it its link and lands under a parent that gives none (`moveNodeToWeek`, `sendNodeToDate`), the effective link is written on the carried root as an own value. A copy that lands under the same-named parent (name-merge) writes nothing new. **Risk:** the schedule content hash; an entry with no `vision` must hash as before. **Gate:** `tests/transfer*.test.js` and `tests/schedule.test.js` unmodified.

### L3 - Name memory (logic only)

An in-memory index `foldLabel(label)` to the `vision` value of the most recent anchor, built lazily after boot from the week in view plus the 8 weeks before the current calendar week (`todayWeekKey`, `offsetWeek`, the read-only week loader), refreshed when a week is saved. Applied on creation only: `applyLabelEdit` with `isNew` on a week, Quick add (`submitQuickAdd`), the bridge's `add_task` (all three end in `applyLabelEdit(..., { isNew: true })`, so one hook serves them; verify, do not assume).

**Risk:** the hook must run after label magic (the folded label of "Run 3x (Mo)" is what the anchor was stored under; fold the same stripped label on both sides - use the label form `findReuseTarget` compares). **Risk:** never on rename, never on the Vision, never on a branch or a managed leaf, never when the parent already gives an effective link (including `'none'`). **Risk:** building the index must not write any week, materialise anything or delay a keystroke: read with `loadWeekIDB`, off the creation path.

### L4 - Week map: link by hand, anchor badge

`setVisionLink(id, value)` with its snapshot-free body `applyVisionLink(id, value)` (the `setHorizon` / `applyHorizon` pair is the sibling to copy); the picker dialog (dialog row of the component table, `.field` filter, rows as `.ctx-item`-style list rows built with `textContent`); `ctx-vision-link` in the menu HTML and `showContextMenu`; the telescope anchor badge in `makeNodeGroup` and in the width measuring that counts right-hand badges (the line that builds `right = [node.unplanned, node.reusable, node.dropped, ...]`); `updateNodeUI`; i18n; Help row.

**Risk:** the badge width feeds `rightW` / `textX` and the node width measure in two places; miss one and the label is off-centre. **Risk:** the design-system guard: every control carries a catalogue class, no skin on IDs, baseline lists only shrink. Copy the nearest dialog (the app confirm / the send-to-date dialog) class for class. **Risk:** the badge must not appear for inherit-only, `'none'` or dangling links, and not before the vision lookup is ready; when the lookup becomes ready the week map repaints once.

### L5 - Serving on the Vision

`computeVisionServing()` (async, pure over records it loads; window 4 weeks and lookback 12 weeks anchored on today), its cache and invalidation (vision saved, a week inside the lookback saved, Drive merge, peer tab), starving rules 1 to 5, the `hourglass-empty` sprite icon, the starving badge and the serving line in `makeNodeGroup` / `nodeDisplayLabel` (the path the *Achieved 15 Nov 2026* line takes), i18n, Help.

**Risk:** the leaf definition must be the one `computeWeekStats` uses; reuse its leaf test, do not write a second. **Risk:** the serving line changes node height; it must go through the same label path as `achievedDateText` so `computeLayout` measures it. **Risk:** a redraw loop: recompute on save, redraw only when a number changed. **Risk:** criterion 5: with no resolving link anywhere in the lookback nothing is drawn at all.

### L6 - Add to week + Stats block

`ctx-add-to-week` on an open intention: `switchView('mindmap')` first, then an ordinary week creation through `createTask` in the branch whose folded label matches, `vision` set, one undo step, reveal as `show_task` does (`findInMindmap`). The Stats block *Vision and operations* in `renderStatsPanel`, from the existing `_stats*` building blocks, hidden without a resolving link.

**Risk:** R1 of the vision spec: the write must happen only after the swap has landed (`switchView` is async; a later swap may overtake it - then nothing is written). **Risk:** `_computeSummarySignature()` must include `vision`, or the Stats panel goes stale.

### L7 - Agent surface

`projectTask.vision`, `add_task` `vision` argument, `set_vision_link`, `projectIntention.served`, `vision_activity` (read), `READ_TOOLS` in `mcp/core.js`, tool and resource docs (`BRIDGE_TOOL_DOCS`, `BRIDGE_INSTRUCTIONS`), `mcp/server.js`, `mcp/README.md`, `docs/specs/agent-bridge.md`, `npm run mcp:baseline`.

**Risk:** `projectTask` is pure over a week record and runs for weeks not in view; it resolves through the vision lookup and must cope with `null`. **Risk:** the baseline diff may hold only the new fields and tools. **Never** run `npm run mcp:publish`.

## Checkpoints

| # | After | Gate |
|---|---|---|
| 1 | **L1** | Full suite green; the byte-identical pin passes. The regression cliff: nothing proceeds until the reviewer passes it. |
| 2 | **L2** | `tests/transfer*.test.js` and `tests/schedule.test.js` unmodified and green. |
| 3 | **L4** | Reviewer's eyes in the browser: badge centring with other badges, the picker in both themes. |
| 4 | **L5** | Numbers checked against a hand-computed four-week fixture; no mark for a user with no links. |
| 5 | **L7** | Baseline diff reviewed; all gates green. Vision-review may start. |

## Out of scope

Everything in spec section 1 "Non-goals": percentages, several intentions per task, linking a branch, any question on creation, any mark on an unlinked task, AI in the app, seed examples and coachmarks.
