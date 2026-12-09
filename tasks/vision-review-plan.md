# Plan - Vision review

Source spec: [`docs/specs/vision-review.md`](../docs/specs/vision-review.md)
Task list: `tasks/vision-review-todo.md` · Branch: `feature/vision-loop` · Single file: `zenit-week.html` (+ `mcp/`, `assets/playground-seed.json`)
Starts after `tasks/vision-link-todo.md` slice L7 is committed; reads its starving flag where present and works without it.

## Principles

- **Vertical slices**, strictly in sequence: one file, one implementer at a time.
- **Each slice ships with:** code + EN/CS i18n (Czech in informal address) + vitest coverage. `npm test`, `npm run validate`, `npm run csp` green before commit.
- **One commit per slice**, made without asking in this run; a checkpoint means an independent reviewer passed the slice.
- **Spec section 10 is settled.** What is decided beyond it is written under the slice in the todo file.
- **The app holds the state.** The walk-through works with no agent connected; the bridge slice only exposes it.

## Dependency graph

```
R1  Compatibility: document the loss (C1), keep the unknown (C2)     (logic only)
 |
 v
R2  Rolling horizons: values, horizonAt, due, legacy year, filter, menu, seed, bridge enum
 |
 v
R3  History record: storage, validator, merge, Drive twin, export/import, reset   (logic only)
 |
 v
R4  The walk-through: order, bar, answers, start/pause/finish/discard, snapshots
 |
 +--> R5  The dot (button, center node) + Help
 |
 +--> R6  Agent surface
```

## Why R1 is alone and first

Section 2.6. A build that strips what it does not know, without bumping `_ts`, wins a merge tie as the remote side and wipes `3m`, `12m` and `horizonAt`. R1 first pins that loss in a test against the current rules (C1), then changes `stripVisionNode` and the horizon normalisation to keep what they do not understand (C2). Only then do new values and a new field enter the record (R2). The order is the point: after R1 the new fields are safe on every device running this branch.

C2 turns an allow-list into a deny-list, which is the one place this work can let week machinery leak onto a vision node. `saveVision` relies on stripping to remove what `createTask` and friends write (`done: false` and the like). So R1 must enumerate **every** field the week code writes on a node, and `vision` (the link field of the sibling spec, which must never sit on a vision node) joins that list.

## Slices

### R1 - Compatibility (logic only)

`tests/vision-compat.test.js` first, with a frozen copy of today's stripping rules inside the test to reproduce the loss (C1). Then `stripVisionNode`: delete the explicit week-only list (`VISION_WEEK_ONLY_FIELDS`), keep everything else, keep an unknown `horizon` string as stored. `VISION_NODE_FIELDS` stays as the documentation of what the Vision itself writes.

**Risk:** an unknown horizon string must be inert everywhere it is read (`effectiveHorizon`, `canBeAchieved`, `visionHorizonIcon`, the filter, `projectIntention`): treated as no horizon, never crashing a lookup in `HORIZON_ICONS` or an i18n key. **Risk:** `tests/vision-record.test.js` and `tests/vision-writes.test.js` assert today's stripping; an assertion changes only where C2 deliberately changes the behaviour (an unknown horizon or field now survives), and each such change is listed in the todo. The week-only assertions stay. **Risk:** `_demo`, `_editing`, `labelCs` / `commentsCs` (seed-only) keep today's treatment.

### R2 - Rolling horizons

`VISION_HORIZONS` becomes `3m`, `12m`, `years`, `someday`; `year` is legacy: readable, never writable (one helper says "this value makes a goal", used by `effectiveHorizon`, `canBeAchieved`, the filter). `horizonAt` in `VISION_NODE_FIELDS`; H1 in `applyHorizon` (one stamp site serves the menu, the bridge and later the walk-through) and in the filter stamp inside `applyLabelEdit`; H5 in `stripVisionNode`; `isHorizonDue(node, now)`; `extendHorizon(id)` with its body `applyExtendHorizon(id)`. Icons: `calendar-event` added to the sprite; the due clock badge; the legacy question mark. `HORIZON_FILTER_ORDER`, `horizonFilterMatchSet` (legacy under `12m`), the `1` to `5` handler, the filter menu, context menu items (`ctx-horizon-3m`, `-12m`; `-year` removed), `PLAYGROUND_SEED.vision` through `assets/playground-seed.json` + `scripts/inject-playground-seed.mjs`, i18n (including *Jednoho dne*), Help, the bridge's `set_horizon` enum and `projectIntention` (`horizon` as stored incl. `year`, `horizonAt`, `due`), `npm run mcp:baseline`, docs.

**Risk:** every place that lists the horizon values by hand: `showContextMenu` has two literal arrays, the click wiring loops over one, `HORIZON_ICONS`, `HORIZON_FILTER_ORDER`, `set_horizon`'s `allowed`, the i18n keys `menu.horizon.*` / `horizon.*`. Grep for `'someday'` to find them all. **Risk:** setting the value a node already has must stay a no-op and must not restamp (H1, boundary 2). **Risk:** the digit `5` on the Vision: confirm nothing else claims it there. **Risk:** existing tests: `tests/vision-horizon-filter.test.js` and `tests/vision-achieved.test.js` change only where they name the old values.

### R3 - History record (logic only)

`visionHistory` in the IDB `misc` store under `vision-history`, Drive file `zenit-week-vision-history.json`: `VISION_HISTORY_KEY`, `emptyVisionHistory`, `validateAndRepairVisionHistory`, `loadVisionHistory`, `saveVisionHistory`, `mergeVisionHistory` (S1 to S3), the Drive twins of `syncVisionToDrive` / `syncVisionFromDrive` with their hash guards, `_wKeyForDriveFileName`, `pollDriveChanges`, the peer-tab message, `exportAllData` / `importAllData`, `signOutAndClear`, reset and `devResetApp`.

**Risk:** this is a twin, and the house rule is no duplicated logic: where the vision path is a function of its key, generalise or share the helper instead of pasting; where the schedule and the vision already each have their own copy (the established pattern for sync), follow that pattern line for line and say so. **Risk:** a missed clearing site leaves one user's history for the next sign-in: grep every site that names `VISION_STORAGE_KEY` and decide each. **Risk:** the validator never repairs inside a snapshot (P3) and keeps `extra` as it is.

### R4 - The walk-through

State in `visionHistory.current` (never in an undo snapshot); `visionReviewOrder()` (depth first, branch order as drawn, parents first, open only); the bar `#vision-review-bar` in the banner slot, built like `#next-step-nudge`; the three cases and six answers; Enter on the committing button; Esc pauses (`ESC_DISMISSALS`, ahead of the focus entry); `switchView` pauses on leaving the Vision; `showNextStepNudge` suppressed during a walk; start, continue and discard on the center node's context menu; the `before-first-review` snapshot; finish (snapshot, `lastReviewAt`, `current = null`, focus cleared, closing dialog with one *Done* button).

**Risk:** the writing answers must go through the existing writes (`setStatus`, the inline rename, `setHorizon`, `extendHorizon`), each one vision undo step; the walk only records the decision. **Risk:** *Edit* is asynchronous: the step is decided when the inline edit commits or cancels, so the hook sits at the end of `commitEdit` / its cancel path for the node under review. **Risk:** a merge (`mergeVisionHistory`) can replace `current` while the bar is up; the bar re-reads state after every merge and save. **Risk:** undo on the Vision must not step the walk back and week undo must never see walk state (boundary 4).

### R5 - The dot

`isVisionReviewDue(now)`, the three reasons of section 5, `zenit-week-vision-opened` in `localStorage` written when the Vision view opens; the dot on `#vtb-vision` (a class on the existing button, colour from the accent variable); the small dot on the center node while due or paused; Help: horizons, the due badge, the review.

**Risk:** boundary 3: nothing opens by itself. **Risk:** the dot must be recomputed where its inputs change (history saved or merged, vision saved, view switched, boot), not on a timer (non-goal 6).

### R6 - Agent surface

`read_vision_review` (resource `zenit://vision/review`), `start_vision_review`, `confirm_intention`, `extend_horizon`, `zenit://vision/snapshot/{id}`, decisions stored by existing writes during a walk-through, docs, baseline.

**Risk:** rows 5 and 6 must share the walk's one "record a decision and advance" function with the UI. **Risk:** no tool finishes or discards (boundary 6). **Never** run `npm run mcp:publish`.

## Checkpoints

| # | After | Gate |
|---|---|---|
| 1 | **R1** | The loss is reproduced by a test and the fix by another; the week-only list still strips. Nothing proceeds until the reviewer passes it. |
| 2 | **R2** | Reviewer's eyes in the browser: menu, filter `1` to `5`, badges; the seed holds no `year`. |
| 3 | **R3** | Merge rules S1 to S3 by test; every clearing site covered. |
| 4 | **R4** | Reviewer walks a seeded vision in the browser: each answer, pause, reload, continue, finish. |
| 5 | **R6** | Baseline diff reviewed; all gates green. Then the whole-branch review. |

## Out of scope

Spec section 1 "Non-goals": snapshot viewer, truth rating, obstacle prompts, quarter-goal cap, a yearly mode, any timer or notification, a new node type or renderer.
