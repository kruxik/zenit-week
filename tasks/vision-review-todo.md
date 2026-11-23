# TODO - Vision review

Plan: `tasks/vision-review-plan.md` · Spec: `docs/specs/vision-review.md` · Branch: `feature/vision-loop`

Order: **R1 to R6, strictly in sequence, after vision-link L7.** Check off only when AC and verification both pass. Anything decided beyond the spec goes under the slice as "Deviations and decisions".

House rules for every slice: single file; no em dash anywhere; no `innerHTML` with user data; no native dialogs; EN and CS strings in the same edit (Czech in informal address); sibling first for every control; `npm run csp` after any inline-script edit; never edit a design-system baseline list, loosen an assertion or delete a test. New functions a test needs are exported through the destructuring list in `tests/setup.js`.

---

## R1 - Compatibility (logic only) <- regression cliff

- [x] T1.1 - `tests/vision-compat.test.js`, C1 first: a frozen copy of today's rules inside the test (the current `VISION_NODE_FIELDS` allow-list and three-value horizon normalisation) applied to a record carrying `horizon: '3m'`, `horizonAt` and an unknown field; saved without bumping `_ts`; merged back with `mergeWeekData` as the remote side. The test asserts and documents the loss.
- [x] T1.2 - `VISION_WEEK_ONLY_FIELDS`: the explicit deny-list. Enumerate every field the week code writes on a node (grep the node writers: `insertChildTask`, `createTickChild`, day leaves, `materialiseWeek`, transfers, `setStatus` bodies, Quick add): at least `done`, `doneAt`, `donedOn`, `unplanned`, `unplannedAt`, `reusable`, `dayChild`, `dayIndex`, `tickChild`, `tickIndex`, `val`, `max`, `ticks`, `schedId`, `schedDate`, `inbox`, `vision`, plus whatever the grep adds. `_demo` keeps its current rule (kept on an untouched example intention only).
- [x] T1.3 - `stripVisionNode` (C2): delete the deny-list, keep every other field untouched; keep an unknown `horizon` string as stored; the typed checks on the fields the Vision knows (`collapsed`, `dropped`, `achieved`, their timestamps) stay.
- [x] T1.4 - Readers are inert on an unknown horizon: `effectiveHorizon`, `canBeAchieved`, `visionHorizonIcon`, `horizonFilterMatchSet`, `projectIntention` treat it as no horizon and never index `HORIZON_ICONS` or an i18n key with it.
- [x] T1.5 - C2 tests in the same file: an unknown horizon and unknown fields survive `validateAndRepairVision`, `saveVision` + `loadVision`, and a `mergeWeekData` round trip; every field of the deny-list is still stripped; a week node moved in by hand still lands as a usable intention.
- [x] T1.6 - Existing tests: an assertion in `tests/vision-record.test.js` / `tests/vision-writes.test.js` changes only where it asserts that an unknown horizon or unknown field is removed; list each changed assertion below.
- [x] T1.7 - `npm test` + `npm run validate` + `npm run csp` green.

**AC:** the loss under the old rules is on record as a test; from this commit on a vision record keeps what the build does not know, and still sheds the week's machinery.
**Verify:** `npm test`. No visual change.

### R1 deviations and decisions

- Changed existing assertion: `tests/vision-record.test.js`, "normalises horizon to the three values or absent" is now "keeps a horizon string as stored and drops a non-string one" (`decade` survives, `7` is removed). Nothing in `tests/vision-writes.test.js` changed.
- Non-string `horizon` values are still removed (spec C2 speaks of an unknown horizon string only); a string is never judged.
- `VISION_WEEK_ONLY_FIELDS` also holds `schedPath` (Later row nodes) and `labelCs` / `commentsCs` (seed-only), so today's treatment of them is unchanged. Enumerated list: done, doneAt, donedOn, unplanned, unplannedAt, reusable, dayChild, dayIndex, tickChild, tickIndex, val, max, ticks, schedId, schedDate, schedPath, inbox, vision, labelCs, commentsCs.
- `VISION_NODE_FIELDS` kept as documentation only (nothing reads it any more).
- The context menu's "current value hidden" logic now reads the own horizon only when it is a known value, so a node with an unknown one offers every value. `setHorizon` with `none` on such a node clears it (it is not a no-op).
- `tests/setup.js`: `_state.getVisionWeekOnlyFields` added (a top-level const is not reachable from the sandbox).
- C3, for the owner: the owner must decide whether to ship rule C2 (a vision node keeps what the build does not know) in the first public Vision release. It cannot protect against a build that is already out; until then an old build can still wipe `3m`, `12m` and `horizonAt` on a merge tie.

### CHECKPOINT 1 - reviewer passes before R2

---

## R2 - Rolling horizons

- [x] T2.1 - Values: `VISION_HORIZONS = { '3m', '12m', 'years', 'someday' }`; `LEGACY_HORIZON = 'year'`; `HORIZON_WINDOW_DAYS = { '3m': 92, '12m': 365 }`; one helper (`isGoalHorizon(h)`) true for the four values and the legacy one, used by `effectiveHorizon` and through it `canBeAchieved` (G1).
- [x] T2.2 - `horizonAt` added to `VISION_NODE_FIELDS`; `stripVisionNode` deletes it when the node has no horizon (H5); never invented by a validator (H4).
- [x] T2.3 - `applyHorizon(id, horizon)`: a real change sets `horizonAt` to now in the same `touchNode`; clearing deletes it (H1). `setHorizon` keeps its no-op on the current value (no restamp) and accepts only the four values or none; `year` is never written.
- [x] T2.4 - The filter stamp on a new intention in `applyLabelEdit` goes through the same stamp (`horizonAt` set); a legacy node shown under *Within a year* does not hand `year` or anything else to a new child by mistake: a new intention under the `12m` filter takes `12m` unless it already inherits a goal horizon that the filter shows.
- [x] T2.5 - `isHorizonDue(node, now = Date.now())` (H3, H4): own `3m` / `12m`, valid `horizonAt`, now past stamp plus window; never for an inherited horizon, a let-go or an achieved node, or a missing stamp.
- [x] T2.6 - `applyExtendHorizon(id)` + `extendHorizon(id)` (H6): restamp `horizonAt`, keep the horizon; refused unless the node has `3m` or `12m` of its own; one vision undo step; toast.
- [x] T2.7 - Sprite: `icon-calendar-event` (for `12m`) and the clock used for the due badge if the sprite has none. `HORIZON_ICONS`: `3m` calendar-bolt, `12m` calendar-event, legacy `year` calendar-bolt.
- [x] T2.8 - Map badges in `makeNodeGroup` and the width measure: legacy node wears calendar-bolt plus the small question mark the no-horizon badge uses (G2); a due goal wears one more right-hand badge, a small clock in the muted colour, next to its horizon badge (2.4). Nothing else changes on the node.
- [x] T2.9 - Filter: `HORIZON_FILTER_ORDER = ['3m', '12m', 'years', 'someday', 'none']`; `horizonFilterMatchSet` shows a legacy node under `12m` (G3); the filter menu and button face; hotkeys `1` to `5` on the Vision with the existing rules.
- [x] T2.10 - Context menu: HTML items `ctx-horizon-3m`, `ctx-horizon-12m` (siblings of the existing ones), `ctx-horizon-year` removed with its listener; `showContextMenu` offers the four values and *No horizon*, hides the current one, and on a legacy node offers all four (G4).
- [x] T2.11 - i18n: `menu.horizon.3m`, `menu.horizon.12m`, `horizon.3m`, `horizon.12m`, legacy `horizon.year` kept for reading, Czech `someday` becomes *Jednoho dne* in both key families, `toast.horizonExtended`; keys of removed items deleted from both languages.
- [x] T2.12 - Seed (G6): `assets/playground-seed.json` vision rewritten to current values (quarter-sized steps `3m`, year goals `12m`), then `node scripts/inject-playground-seed.mjs`; `addVisionExamples` stamps `horizonAt` with the seed time.
- [x] T2.13 - Bridge: `set_horizon` enum `3m, 12m, years, someday, none`; `year` answers `bad_args` naming `3m` and `12m`; `projectIntention` returns `horizon` as stored for the four values and `year` (anything else `null`), plus `horizonAt` and `due`; tool docs; `npm run mcp:baseline`.
- [x] T2.14 - Docs: `docs/specs/vision-canvas.md` (horizon values, `horizonAt`, pointer to this spec), `CLAUDE.md` data model block, Help's horizon row.
- [x] T2.15 - `tests/vision-horizons.test.js` (spec section 8, row 2): H1 to H6; due at window plus one day and not at window minus one day with an injected clock; inherited never due; G1 to G5; filter order and `1` to `5`; menu items per current value. `tests/vision-horizon-filter.test.js` and `tests/vision-achieved.test.js` updated only where they name the old values; list every other test file touched and why.
- [x] T2.16 - `npm test` + `npm run validate` + `npm run csp` green; `tests/onboarding-vision.test.js` and `tests/vision-seed.test.js` pass with the rewritten seed.

**AC:** a horizon is a window that starts when it is set; a goal whose window passed wears a quiet clock; "This year" is readable everywhere, writable nowhere, and asks to be decided.
**Verify (not done by the implementer, left to the checkpoint reviewer):** browser on localhost, light and dark: set each horizon from the menu, filter with `1` to `5`, check a legacy node (seed one through the console on localhost only) and a due node (stamp in the past).

### R2 deviations and decisions

- Legacy badge (G2): `year` wears `calendar-bolt` plus the `calendar-question` badge drawn right after it (`visionLegacyMark`); the question carries the `horizon-badge` class so the horizon tip teaches it. Alternative: a combined glyph, rejected as a new icon for no gain.
- Due badge: a new sprite `icon-clock`, class `due-badge`, ink `var(--text-secondary)`; `updateNodeUI`'s repaint excludes `.due-badge` (as it does the starving and achieved badges) so a repaint does not recolour it. Width measure and drawing read the same helpers (`visionLegacyMark`, `visionDueIcon`).
- `setHorizon` now refuses (returns false) any non-null value outside the four, `year` included; before, an unknown value meant "clear". Reason: `year` must never be written and must not silently wipe a horizon.
- `canExtendHorizon` also refuses a let-go or achieved goal (never due, so nothing to extend). No Extend menu item (spec: the walk-through and the bridge come later).
- `HORIZON_MENU_VALUES` is the same array as `HORIZON_FILTER_ORDER`: one list for the filter, the menu items and their click wiring. Legacy `year` shows under `12m` through `horizonFilterKey`, also used by the new-intention stamp so a step under a legacy parent that the filter shows is not stamped.
- No i18n key names the legacy "This year" any more: the filter folds it under *Within a year* and no tooltip exists, so `menu.horizon.year` was deleted in both languages (the Help text names it literally in prose). The `horizon.*` key family named in the todo does not exist in this build; only `menu.horizon.*` did. Added `toast.horizonExtended`. Czech *Jednou* became *Jednoho dne*; tips, Help rows and the hotkey tip (`1` to `5`) updated in both languages.
- Seed: `year` mapped to `12m` for year goals (Sara, hire, summer trip, marathon, read 20 books) and `3m` for quarter-sized steps (50 pushups, build with AI agents). `addVisionExamples` stamps `horizonAt` with the seed time.
- Bridge: `set_horizon` answer carries `horizonAt` and `due` through the shared projection; the `year` message names `3m` and `12m`. New error code `not_ready` (see nit 2). `npm run mcp:baseline` run; diff read: only the `set_horizon` description and enum and one sentence of the instructions changed. `mcp:publish` not run.
- Docs: `vision-canvas.md` (values, `horizonAt` row 5a, never-on-a-vision-node list with the five missing fields, deny-list wording, filter, menu, i18n, a pointer to `vision-review.md`), `agent-bridge.md`, `mcp/README.md`, `CLAUDE.md`, `vision-link.md` L3 and `vision-review.md` 2.2 wording (no allow-list entry any more).
- `VISION_NODE_FIELDS` deleted (it was dead); its field list lives in a comment.

### R2 existing tests touched

| # | File | Change | Reason |
|---|---|---|---|
| 1 | `tests/agent-bridge.test.js` | `set_horizon` with `year` became `12m` in two tests; the `read_vision` projection gained `horizonAt: null, due: false` | `year` is no longer writable; the projection gained two fields |
| 2 | `tests/onboarding-vision.test.js` | seed horizon set now `3m, 12m, years, someday, none`; filter tip keys `1` to `5` | rewritten seed; five filter cells |
| 3 | `tests/vision-horizon-filter.test.js` | the filter cell `year` became `12m` (four spots) and one title | the legacy node is read under `12m` (G3) |
| 4 | `tests/vision-writes.test.js` | `setHorizon('k1', 'year')` became `'3m'`; the menu id lists name `ctx-horizon-3m` and `-12m` instead of `-year` | `year` not writable, item removed |
| 5 | `tests/vision-link-ui.test.js`, `tests/vision-serving.test.js` | three source-pattern regexes extended for the two new badge helpers and the `:not(.due-badge)` repaint exclusion | the same pins, with the new badges in them |
| 6 | `tests/vision-compat.test.js` | the week-only membership list gained `schedPath`, `labelCs`, `commentsCs` (carried-over nit 1); the one-field-at-a-time check gives the node a horizon so its `horizonAt` is not dropped by H5 | nit 1; H5 |
| 7 | `tests/setup.js` | new exports and two `_state` getters | new functions |

New tests: `tests/vision-horizons.test.js` (24), plus in `tests/agent-bridge.test.js` the `set_horizon` / projection test, the `not_ready` test (nit 2) and the vision_activity week-first sort test (nit 3).

### R2 carried-over nits

1. Membership list: done (row 6 above).
2. `bridgeRunTool` now asks the lookup up to three times, then answers the new retryable `not_ready` instead of a false `bad_args`; listed in the agent-bridge spec's error codes.
3. `vision_activity` sorts by week (newest first), then `doneAt`.
4. See the C3 line under "R1 deviations and decisions".


### CHECKPOINT 2 - reviewer passes (browser) before R3

---

## R3 - History record (logic only)

- [x] T3.1 - `VISION_HISTORY_KEY = 'vision-history'`, `emptyVisionHistory()` (`{ snapshots: [], lastReviewAt: null, current: null }`), beside `loadVision` / `saveVision`.
- [x] T3.2 - `validateAndRepairVisionHistory(raw)`: drops a snapshot with no `id`, no valid `at` or no node array and never repairs inside one (P3), dedupes by `id`, keeps `extra` as it is; `lastReviewAt` a valid ISO date or `null`; `current` valid (`id`, `startedAt`, finite `updatedAt`, `decisions` an object whose values are the six known words, keys valid node ids) or `null`.
- [x] T3.3 - `loadVisionHistory()` / `saveVisionHistory(data)`: IDB `misc` store, `savedAt`, peer-tab message, Drive push scheduled, bridge notification hook left as a named call for R6. An in-memory copy (`visionHistory`) is loaded at boot after the week (not blocking it) and kept current by save and merge.
- [x] T3.4 - `mergeVisionHistory(local, remote)`: S1 union of snapshots by `id` (a local snapshot is never replaced by a remote one with the same id), ordered by `at`; S2 the later `lastReviewAt`; S3 as written, including same-id decision union per key by higher `updatedAt` and the null-wins-only-when-finished rule.
- [x] T3.5 - Drive: file `zenit-week-vision-history.json`; `syncVisionHistoryToDrive` / `syncVisionHistoryFromDrive` as the vision twins (self-echo hash guards, `appProperties`, `forgetOn404`, failures logged, never a week sync failure); `_wKeyForDriveFileName`; `pollDriveChanges` routing; `initDriveSync` first pull; the content hash ignores `savedAt`.
- [x] T3.6 - Peer tabs: the `tabChannel` receiver merges a peer's history save from IDB.
- [x] T3.7 - `exportAllData` adds `visionHistory` beside `vision`; `importAllData` validates and writes it; a bundle without the key leaves the local record alone.
- [x] T3.8 - Sign-out (`signOutAndClear`), reset and `devResetApp` clear it wherever they clear the vision; grep `VISION_STORAGE_KEY` and decide every site.
- [x] T3.9 - `tests/vision-history.test.js` (spec section 8, row 3): validator, S1 to S3 (each branch of S3), snapshot immutability across a merge, export / import, reset clears, file name mapping, hash guards, changes-feed routing.
- [x] T3.10 - `npm test` + `npm run validate` + `npm run csp` green; `tests/vision-sync.test.js` unmodified.

**AC:** a history record exists, validates, merges by the three rules, syncs as its own Drive file and leaves with the user's data on sign-out and reset. Nothing reads it yet.
**Verify:** `npm test`.

### R3 deviations and decisions

- Export key: `zenit-week-vision-history` (the DATA_RECORDS convention), not the bare name `visionHistory` of the brief. One table row in `DATA_RECORDS` covers export, import (with `keepWhenAbsentOnImport`), the import wipe, the Drive reset and the force-push, so those four sites are one edit. The export `version` stays 3 (an older build ignores the unknown key).
- Sign-out and dev reset delete the whole IndexedDB, so they need no per-record clearing; they only drop the in-memory copy (`forgetVisionHistory`). The reset-token handler clears through `DATA_RECORDS` and drops the copy, then reloads it. Import reloads the copy after the write.
- Sync twin: followed the vision's functions line for line (own `syncVisionHistoryToDrive` / `FromDrive`, hash variables, debounce timer); shared with the vision are `driveUploadMultipart` and `getDriveFileId`, which already take the key and derive the file name from it. The merge differs (not the week CRDT), so the pull is its own.
- Peer-tab and Drive merges run through one function, `mergeRemoteVisionHistory`, under the record's own lock; it first reconciles the in-memory copy with the disk (two tabs can overwrite each other's save), so a tab never loses what the other wrote. `saveVisionHistory` takes the same lock.
- A failed boot read leaves `visionHistory` null (not empty), so no save can overwrite a good record with an empty one; `visionHistoryReady()` is `visionHistory !== null`.
- Ties made commutative: equal `updatedAt` (different ids: larger id; same id, same key: smaller word), equal instants of `lastReviewAt` (smaller string), snapshots with one `at` (ordered by id). Same-id merge keeps the earlier `startedAt`. Unknown top-level fields held by both sides with different values: the smaller canonical JSON wins (round 1: local-wins was not commutative and made two devices upload in turns).
- The poll treats any outcome but 'error' as reconciled (the history has no deferral). The first pull in `initDriveSync` is started beside the vision's and never awaited.
- `bridgeNotifyVisionHistorySaved` is an empty function, called from save and from a merge that changed the record: slice R6 fills it.
- Nits closed: Help fallback text now equals the English translation; `horizonWindowDays` (own-property lookup) replaces both reads of `HORIZON_WINDOW_DAYS`, with a test in `vision-horizons.test.js`; the "is refused on a week" test in `vision-writes.test.js` now sets `3m` on a week activity (a strengthening: it used to be refused for three other reasons); the stale filter-state comment and the badge-order comment were updated.
- Round 1 review fixes: `flushAllPendingSyncToDrive` now also pushes the history; the feed and metadata self-echo guards compare as strings (the vision and schedule twins still carry the number-vs-string defect, left alone: `tests/vision-sync.test.js` must stay unmodified and the scope is this record); `isIsoDateString` accepts the ISO 8601 shape only; `_mergeSameReview` reads decisions by own property; a failed disk write in `mergeRemoteVisionHistory` answers 'error', posts nothing and keeps the learned content in memory; reset and import go through `clearVisionHistory` (delete under the record's lock, drop the copy, post a `cleared` message that makes peer tabs drop their copy and reload from disk instead of merging it back); the reset handler no longer awaits the history load. Left as is: an import bundle carrying the key with malformed JSON wipes the record (same as the vision). `tests/setup.js` now records the tab channel so the routing line is testable; new tests cover the routing, sign-out, dev reset, flush, the cleared message, a real-upload echo and a clashing unknown field.
- Test harness: `tests/setup.js` exports the new functions plus `exportAllData` and `canExtendHorizon`, adds history accessors, and `resetSyncState` resets the history hashes and copy.
- Round 2 review fixes: the first pull in `initDriveSync` uploads only when the pull did not answer 'error' (the vision and schedule twins upload regardless; this record is append-only, so an upload over a file it could not read would lose snapshots for good); `isIsoDateString` also requires a real calendar day, a zone on any time of day and a colon in an offset (so `2026-02-30`, `+0100` and a bare `T10:00` are dropped on every device alike; the R4 writer uses `toISOString()`, unaffected); `loadVisionHistory` ignores a read that a wipe overtook (generation counter bumped by `forgetVisionHistory`). New tests cover the real `initDriveSync` first pull (via a captured original in `tests/setup.js`), the metadata poll, the feed after a failed pull, the merge scheduling an upload, a failed boot read, the in-flight wipe, the save lock, the agent hook, upload 404, account-switch resets, and source-level pins for the forced push, reset-token reset, sign-out timer clear and the boot call. The `tests/vision-history.test.js` date test that accepted a bare `T10:00` now uses `T10:00Z` (the deliberate tightening). Left as is, deliberately: a flush on hide can still push before a pull lands (twin behaviour); an import racing a Drive merge in the window before `clearVisionHistory(false)`; the double delete in the reset handler (harmless); `_canonicalJson` recursion on a hostile 20000-deep `extra`; same-id snapshots with different content never converging (corrupt data only); sign-out not flushing the history; S3 non-associativity and the missing way to express a discard are spec matters for R4 (to be raised when the discard is built). Two equivalent mutants noted: the download 401 line (a non-ok answer throws into the same 'error').


### CHECKPOINT 3 - reviewer passes before R4

---

## R4 - The walk-through

- [x] T4.1 - `visionReviewOrder(record)`: open intentions depth first, branch by branch in drawn order, parents before children; let-go and achieved skipped with their place in the order (their open children are still walked unless let go by cascade). `visionReviewPending()`: the order minus ids holding a decision in `current.decisions`.
- [x] T4.2 - `startVisionReview()`: Vision in view only; when `snapshots` is empty, first `takeVisionSnapshot('before-first-review')`; creates `current` (`id` from `genId()`, `startedAt`, `updatedAt`, `decisions: {}`); saves; shows the first step. With a paused `current` it resumes instead.
- [x] T4.3 - `takeVisionSnapshot(kind, counts)` (part C): `id`, `at`, `kind`, `vision` (nodes after `validateAndRepairVision`, positions kept, `_ts` / `_posTs` and tombstones left out), `colors` (palette of each vision branch from `BRANCH_COLORS`), `counts` for `'review'`, `extra: {}`. Appended; nothing ever edits or deletes one.
- [x] T4.4 - The bar: `#vision-review-bar` in the banner slot, the structure and classes of `#next-step-nudge` (`.dialog-shell`, `.dialog-header`, `.dialog-title`, `.dialog-body`, `.dialog-actions`, `.btn`, `.btn.commit`, `.icon-btn`); title = branch colour dot + label (`textContent`) + position *7 / 42*; one muted hint line only when there is something to say (due, legacy, starving from `visionServing()` when present).
- [x] T4.5 - One step: focus the intention's branch (`focusedBranchId` through the existing focus function), bring the view to the node and pulse it as `show_task` does (`findInMindmap`).
- [x] T4.6 - Buttons by case (section 3.3): ordinary *Let go* · *Edit* · **Keep**; due goal *Let go* · *Extend* · **Achieved**; legacy `year` *No horizon* · *Within a year* · **Within 3 months** · *Let go* (the row wraps on a phone). The committing one wears `.commit` and answers Enter (not while typing, not while a dialog or menu is open).
- [x] T4.7 - `recordReviewDecision(id, decision)`: the single function that stores a decision (bumps `current.updatedAt`, saves the history, never a vision undo snapshot) and advances; the six answers call the existing writes first (`setStatus(id, 'dropped')`, `setStatus(id, 'achieved')`, `extendHorizon`, `setHorizon`, inline rename), then this. Let go skips the subtree through the order itself.
- [x] T4.8 - *Edit*: `startRenameNode(id)`; the step is decided when that edit commits or cancels (hook at the end of the inline edit for the node under review, not a timer).
- [x] T4.9 - `showNextStepNudge` returns early during a walk-through.
- [x] T4.10 - Pause: the X, Esc (one `ESC_DISMISSALS` entry ahead of the focus entry), and `switchView` leaving the Vision. The bar hides, `current` stays. Reload keeps it; reopening the Vision does not bring the bar back on its own.
- [x] T4.11 - Finish, when nothing is pending: `takeVisionSnapshot('review', counts)`, `lastReviewAt = now`, `current = null`, focus cleared, the closing dialog (dialog row, one *Done* `.btn.commit`) with the counts kept, edited, let go, achieved, extended (and horizon set) and the labels of goals achieved since the previous review (`achievedAt` later than the previous `lastReviewAt`), all through `textContent`.
- [x] T4.12 - Context menu on the Vision's center node: `ctx-vision-review` (*Review the vision* / *Projít vizi*; *Continue the review* / *Pokračovat v průchodu* when paused; hidden with no open intention) and `ctx-vision-review-discard` (*Discard the review* / *Zahodit průchod*, only while one exists, through `showAppConfirm` with `danger`): clears `current`, no snapshot, `lastReviewAt` untouched.
- [x] T4.13 - The bar follows the state: after a history merge or a peer save it re-reads `current` (a review finished or advanced elsewhere updates or hides the bar).
- [x] T4.14 - i18n: `menu.visionReview`, `menu.visionReviewContinue`, `menu.visionReviewDiscard`, `review.*` (buttons, hints, position, discard confirm, closing dialog rows); `en` and `cs`.
- [x] T4.15 - `tests/vision-review-walk.test.js` (spec section 8, row 4): order; skip rules; each answer's write and stored decision; let go skips the subtree; pause and resume across a reload (state from IDB); finish writes one snapshot, sets `lastReviewAt`, clears `current`; `before-first-review` taken once; discard; undo of a writing decision leaves the walk where it is; walk state is in no undo snapshot; no next-step nudge during a walk.
- [x] T4.16 - `npm test` + `npm run validate` + `npm run csp` green; design-system baselines untouched.

**AC:** from the center node's menu the user walks every open intention once, answers each with one click, can stop and continue days later, and ends with a snapshot and a summary; with no agent connected.
**Verify:** browser on localhost, light and dark, desktop and phone width: seed about 40 intentions, answer each kind, Esc, reload, continue, finish, read the closing dialog.

### R4 deviations and decisions

- Carried over from R3 (done first): `syncVisionHistoryToDrive` never pushes ahead of a pull that worked in this sign-in (`visionHistoryPulled`, set by any non-error pull answer, reset with the hashes on account switch, sign-out, the reset-token path and the forced push). It reads the record, pulls and merges when the flag is unset, skips the push when that pull answers 'error', and reads the record again before uploading. `_mergeSameReview` takes the earlier `startedAt` through `_earlierIso` (string tie-break, commutative); the dead `Math.max` and the redundant per-key "smaller word" tie-break are deleted (the whole-record tie-break already makes the result symmetric). Mutant-closing tests added in `tests/vision-history.test.js`. Existing tests in that file adapted (not loosened) because a push now pulls first: the 404-forgets-the-id test marks the file as pulled, the echo test clears its download list after the first push, the flush test expects the upload on the fresh file the pull's 404 created, and the reset-site source pin now also expects `visionHistoryPulled = false`.
- Review round 1: `visionHistoryPulled` now describes the latest pull: `syncVisionHistoryFromDrive` clears it on entry and sets it only on a successful answer, so a pull that fails after an earlier success puts the push behind a pull again. `saveVisionHistory` reads the disk under its lock and unions what it holds (snapshots, `lastReviewAt`, the same review's decisions) into the write, so a decision saved around a merge never drops a snapshot; `current` stays the writer's word so a discard or finish holds. In `mergeRemoteVisionHistory`, with no write of this tab in flight, the disk's `current` replaces the memory's: this fixes a discard being resurrected by a second tab on the same device (the Drive case stays open for the owner, as S3 cannot express a discard).
- Review round 1: starting or stepping takes an offer already in the banner slot (playground nudge, next-step nudge) away, as a record swap does. The bar re-reads on every vision save (`refreshReviewBar` in `saveMapRecord`): an intention deleted under it moves the walk on, finishing when none is left; Keep, Edit and the horizon answers store nothing for a node that is gone. Enter answers over a hovered node (each step puts a node under a resting pointer; Edit renames). The focus is cleared at finish even if the user had set it, and when a merge leaves nothing pending.
- Decision for the owner: undoing a Let go re-opens the intention's children, which the walk then asks about (position and total grow); the decision for the parent stays and counts under "Let go" (spec decision 12). `forcePushAllToDrive` after an import pulls Drive's history first, so a `current` on Drive can come back over the imported one.
- "Walk-through in progress" for the nudge means the bar is up: `showNextStepNudge` (and the onboarding nudge) stand down only while the bar holds the slot. Paused, an Achieved offers the next step as ever.
- The walk's id set (an intention added during the walk is not walked) is a transient in-memory set, taken at start and rebuilt from the vision as it stands on resume; the record keeps only `decisions`. After a reload plus resume, an intention added meanwhile is walked.
- `takeVisionSnapshot(kind, counts, into)` builds the snapshot and, when given a working copy of the history, appends to it; the caller saves once (finish: snapshot, `lastReviewAt`, `current = null` in one save). `counts` keys: kept, edited, letGo, achieved, extended, horizons.
- Decisions are applied to the in-memory history at once (`putVisionHistory`) and written after, so fast successive decisions (a double click, the agent confirming several) all land; `saveVisionHistory` does not let an older write put the older record back over a newer one waiting behind it.
- Pause on leaving the Vision sits in `reopenWeekIntoView` (the one funnel back to a week), not in `switchView` itself, so a switch that needs no swap cannot pause by accident.
- Enter answers the committing button only when no node is hovered (Enter renames a hovered node), nothing is typed into, no dialog, menu, help, comment editor or picker is open, and the target is not a button.
- A step opens the collapsed ancestors of the node under review (`setCollapsed`, a layout write without an undo step) so the node can be seen.
- The closing dialog is the shared confirm with a new `hideCancel` option (one Done button; its X still dismisses), body as plain text lines, every label through `textContent`.
- Open for the owner (spec 3.4 row 5 / R3 review): a discard is `current = null` with `lastReviewAt` untouched, which the S3 merge cannot express. A Drive copy that still holds that walk-through (it was pushed while the walk ran) brings it back on the next pull, on this or another device. Fixing it needs a rule in the record (for example a discarded-ids list merged by union); not done here, the spec and the brief say discard clears `current`.
- `tests/setup.js`: exports and accessors for the walk, `visionHistoryPulled` reset in `resetSyncState`.

### CHECKPOINT 4 - reviewer passes (browser) before R5

---

## R5 - The dot

- [x] T5.1 - `visionDotReason(now = Date.now())`: `'due'` (`lastReviewAt` older than 91 days; or none, at least 5 open intentions and the oldest `_ts` among the vision's nodes older than 91 days), `'paused'` (`current` not null), `'unopened'` (the vision holds at least one intention and `zenit-week-vision-opened` is older than 28 days or absent while the vision is older than 28 days), else `null`. Reads the vision through `visionLookup()` so it works from a week view.
- [x] T5.2 - `zenit-week-vision-opened` written (ISO) when the Vision view opens (`switchView` landing on the Vision); per device, never synced.
- [x] T5.3 - The dot on `#vtb-vision`: a class toggled on the existing button, drawn by a pseudo-element or child span in the accent colour variable; no text, count or animation; an accessible title on the button says why.
- [x] T5.4 - The center node on the Vision wears a small dot of its own while a review is due or paused (not for reason 3).
- [x] T5.5 - Refresh points, no timer: boot (after the history and the lookup load), history saved or merged, vision saved or merged, view switched, the day rollover check that already runs.
- [x] T5.6 - Help: the Vision section gains the horizons (windows), the due badge and the review, in both languages.
- [x] T5.7 - `tests/vision-review-dot.test.js` (spec section 8, row 5): the three reasons each on and off; nothing for an empty vision; opening the Vision clears reason 3 only; finishing or discarding clears 1 and 2.
- [x] T5.8 - `npm test` + `npm run validate` + `npm run csp` green.

**AC:** one quiet dot says it is time; ignoring it costs nothing; nothing else ever appears on its own.
**Verify:** browser on localhost: set `lastReviewAt` and the opened stamp in the past through the console, see the dot on the button and on the center node, clear them by the documented paths.

### R5 deviations and decisions

- Carried over from R4 (done first): (A) `refreshReviewBar` now follows an outcome given outside the bar. When the step's node is let go or achieved by any path (menu, hotkey, undo, a vision merge) and holds no decision, `recordReviewDecision` stores `letgo` / `achieved` and the walk advances; closed by a let-go ancestor (cascade): skipped with no decision; deleted: the walk moves on. The bar's own answers run through `answerReviewStep`, whose guard keeps the re-read triggered by their write from storing a second decision; Let go and Achieved also skip the write when the node is already closed. `mergeRemoteVision` and the undo restore both call the refresh. (B) A held Enter: repeat events are swallowed (and not handed to a hovered node's rename). (C) `visionHistoryPulled` is set through a sequence-numbered `worked()`, only after a non-error outcome and only by the latest pull; two tests added (mutant-closing). (D) Spec: record sketch gains `discarded`, rule S4, decision row 14 (added during implementation); row 5 of 3.4: I hid the discard item while the bar is up (`visionReviewMenuState`), which matches the spec text; the bar's X comes first. Alternative: keep it offered whenever a review exists and reword the spec.
- No stamp (a device that never recorded an open): not shown until the vision's oldest `_ts` (any node, branches included) is more than 28 days old; after that it reads as unopened until the Vision is opened once.
- A vision with no intention shows nothing at all, paused included (the menu item is hidden there, so the dot would point at nothing). Due also needs at least one open intention.
- The dot is refreshed from `_visionLookupChanged` (vision loaded, saved, merged), history load / forget / put / save / merge, `switchView` (also writes the stamp when the Vision opens), `checkDateRollover` (after the editing guard), and `setLanguage` (the title is text). No timer.
- The tab's title and `aria-label` hold the reason (`vision.dot.due|paused|unopened`); the center node's dot is a circle at the plate's upper right, class `vision-review-dot`, redrawn idempotently by `syncCenterReviewDot`.
- Help: new row `help.vision.review` (how to start, pause, the dot); the horizon row already explains windows and the clock badge from R2.
- `tests/setup.js`: stub elements gain a no-op `removeAttribute`; exports `visionDotReason`, `syncCenterReviewDot`, `readVisionOpened`, `refreshVisionDot`, `refreshReviewBar`. No existing assertion changed.
- Not verified in a browser (no visual check of the dot's position on the tab at phone width).

### CHECKPOINT 5 - reviewer passes (browser) before R6

---

## R6 - Agent surface

- [x] T6.1 - `read_vision_review` (resource `zenit://vision/review`, in `READ_TOOLS`): `{ lastReviewAt, due, inProgress, total, decided, pending: [{ id, label, branch, reason }], snapshots: [{ id, at, kind, counts }] }`; `pending` in walk order whether or not one is in progress; `reason` is `due`, `legacy-horizon`, `starving` or `open` (the bar's hint logic, shared).
- [x] T6.2 - `start_vision_review`: opens the Vision and calls `startVisionReview()`; returns row 1's resource.
- [x] T6.3 - `confirm_intention`: `id`; `recordReviewDecision(id, 'keep')`; `wrong_type` when no walk-through is in progress or the node is not an open pending intention.
- [x] T6.4 - Existing writes during a walk-through: `set_status dropped` / `achieved`, `rename_task`, `set_horizon` on a pending intention store `letgo` / `achieved` / `edit` / `horizon` through `recordReviewDecision` and advance the bar; outside a walk-through unchanged.
- [x] T6.5 - `extend_horizon`: `id`; `applyExtendHorizon`; stores `extend` in a walk-through; `wrong_type` without an own `3m` / `12m`.
- [x] T6.6 - `read_vision_snapshot` (resource `zenit://vision/snapshot/{id}`): the snapshot through `projectVision`, with `at` and `kind`; `not_found` for an unknown id.
- [x] T6.7 - Finish happens in the app when the last pending intention is decided, whoever decided; no tool finishes or discards.
- [x] T6.8 - Resource change notifications: a history save notifies `zenit://vision/review` (the `urisForVisionSaved` sibling in `mcp/core.js`).
- [x] T6.9 - `mcp/core.js`, `mcp/server.js`, `BRIDGE_TOOL_DOCS`, `BRIDGE_RESOURCE_DOCS`, `BRIDGE_INSTRUCTIONS`, `mcp/README.md` (the two sentences of section 6 row 10), `docs/specs/agent-bridge.md`; `npm run mcp:baseline`, diff read. **Never `npm run mcp:publish`.**
- [x] T6.10 - Tests in `tests/agent-bridge.test.js` and `tests/mcp-server.test.js` for every row of section 6.
- [x] T6.11 - `npm test` + `npm run validate` + `npm run csp` green.

**AC:** an agent can read what the review still asks, start it, confirm an intention the user confirmed in conversation, and read a snapshot; it cannot finish, discard or decide on its own.
**Verify:** `npm test`; baseline diff read line by line.

### R6 deviations and decisions

- Carried over from R5: (1) spec section 5 gains the sentence that a discard does not touch `lastReviewAt`, so a due review stays due; section 10 row 15 records it (alternative: a discard counts as a review for the dot). (2) `tests/vision-review-dot.test.js` asserts the tab's `aria-label` in both languages; `tests/setup.js` stub elements now keep attributes (`setAttribute` / `getAttribute` / `removeAttribute`), no other assertion changed. (3) The stamp `zenit-week-vision-opened` is NOT surviving in code: `signOutAndClear` and `devResetApp` both go through `wipeLocalKeys` over every `zenit-week-` key and the stamp is in no keep list. Nothing changed in the app; three tests pin it (sign-out clears it and keeps the language, source pins for the dev reset and the single writer). The only way it can come back is the new page opening on the Vision (start view), which is a real open.
- Shared code: `visionReviewReason(node)` (`due`, `legacy-horizon`, `starving`, `open`) now serves both the bar's hint and the agent's pending list; `visionReviewDue(h, nodes, now)` is the dot's reason 1, extracted, and serves the dot and `due`. `visionReviewState()` builds the resource.
- Writes during a walk: a tool def may carry `review(ctx)`; `_bridgeSyncWrite` reads before the write whether the node is pending (a let-go leaves the order), and after the save stores the decision only if none is there (the bar's `refreshReviewBar` may already have stored a let-go or achieved), through `recordReviewDecision`. A mutant without that guard fails a test. No-op writes answer nothing.
- `confirm_intention` is an async tool (no snapshot, no undo entry, queued like the writes); it shows the agent toast before it records (a last answer opens the closing dialog). It works while the walk is paused. `not_in_view` comes from the same `resolve` step as the other vision tools. It answers with the review resource.
- `start_vision_review` also shows an agent toast (the bar appearing should be attributable). `not_ready` if the history has not loaded.
- `pending` after a finish is the whole order again (spec: whether or not one is in progress); `branch` in a pending row is the area's label (spec decision 16).
- Snapshot projection: `projectVision` / `projectIntention` take `{ colors, at }`; `served` null, `due` as of `at` (decision 16). Result: `id, at, kind, counts, branches`.
- Snapshot template variable uses the server's existing `week` kind (decision 17). Server: only `READ_TOOLS` (two names), `VISION_HISTORY_KEY`, `urisForVisionHistorySaved` and its branch in `urisForWeekSaved` changed in `mcp/core.js`; `server.js` untouched. `BRIDGE_MANIFEST_MIN_SERVER` stays 1.2.0 (no new hook), `BRIDGE_SERVER_LATEST` and `PROTOCOL` untouched, `mcp/package.json` not bumped, nothing published. A published 1.2.0 server: accepts the manifest, registers all three tools and both resources and routes the reads; it counts the two new reads against the 200 per minute write budget (negligible) and a history save does not notify `zenit://vision/review` (it sends a harmless update for `zenit://weeks` and `zenit://week/vision-history`). The next server release gets both.
- A vision edit does not notify `zenit://vision/review` (decision 18; alternative: touch it from `urisForVisionSaved`, which changes an existing assertion).
- `mcp/manifest.json` (the extension's declared tools) gains the three tools, as a test requires equality with the baseline. Baseline diff read: only the three tools, two resources, the two instruction sentences.
- Existing tests touched: none loosened. `tests/setup.js` exports and the attribute stub only.
- Gates: `npm run csp`, `npm test` 142 files, 2786 tests, `npm run validate` all green. One run showed a failure in `vision-review-walk.test.js` ("a review finished elsewhere hides the bar") while another vitest run was in flight; it passed alone 4 times and in two later full runs.
- Not verified in a browser.

### CHECKPOINT 6 - reviewer passes; then the whole-branch review

### R4 review round 2: fixes and decisions
- Enter commit now also stands down under the colour picker and a coachmark (the two overlays Esc treats as such). Tests: popover, coachmark, context menu, modifiers, focused button.
- Discard across devices: the history record gains `discarded` (sorted unique walk ids, united by merge); a walk whose id is listed is gone on both sides. Deviation from the spec's three-field record shape, needed for 3.4 row 5 on the Drive path. Alternative (an owner-chosen rule) not taken; this is the smallest one.
- The bar is redrawn (text only, no pan) after every vision save including undo/redo, and on a language switch; a history wipe hides it.
- A resume in the same page session keeps the walk's id set (an intention added mid-walk stays unasked); only a walk this page has not seen rebuilds it.
- Czech Keep button reads "Ponechat" (Let go stays "Nechat být").
- Left alone: bar covering the level bar (8), silent unreadable Drive history file (10), paused walk with nothing open left offers only Discard (11).

### R5 review round 1: decisions
- The center dot keeps about 6 px of screen radius (floor 7 map units, cap 40), resized in `applyTransform`; alternative: a fixed map-unit size, which vanished at a phone's fit zoom.
- Achieved given outside the bar no longer offers the next step when it finishes the walk (the closing dialog is up); same as the bar's own Achieved.
- Help row names "the close button on the bar (or Esc)", not X (X is Let go). Center dot named for due and paused only. The paused title now reads "paused or in progress".
- The Vision in view never reads as unopened (looking at it is an open). The `DEFAULT_START_VIEW` fact (boot rewrites the stamp) is left to the owner.
- A held Enter is swallowed while an app confirm is open on the Vision, so repeats cannot activate the closing dialog's button.
- `refreshVisionDot` computes the reason once. Nits left: unreachable `dropped`/`achieved` pre-checks in `REVIEW_ANSWERS` (harmless); walk position "5 / 12" to "5 / 14" after an undo of a parent's let go (consistent with decision 12).

## Whole-branch review fixes

Part A (logic, sync, tests, docs). Findings F1 to F40 are from the independent review of the whole branch; part B does the review bar, picker keys, Czech wording and Stats spacing.

- F13 / F12 / F21 / F5 (flaky review tests): `saveVisionHistory` now takes the `visionHistoryGen` at call time and, when a `forgetVisionHistory()` overtook it, does not put its record back in memory (same guard as `loadVisionHistory`). The tests wait on the record's own lock: `_state.settleVisionHistory()` in `tests/setup.js` resolves when the history lock tail is empty, and replaces the 30 ms / 150 ms `settle` in the walk, dot, history and bridge review tests plus the two peer-message waits in the history test. Waits that assert an absence of effect (a message that must change nothing, a save held behind a lock) stay timers: they cannot fail under load. No assertion changed. Measured: 3 rounds of 5 concurrent full-suite processes, HEAD before the change: 62 failed tests in the walk and bridge files (37 + 25), after: 0; five sequential full runs after: all green. The one remaining load failure is a 5 s timeout in `mcp-server.test.js` (outside this feature, also seen before).
- F15 (discarded walk wins the comparison): `mergeVisionHistory` drops a `current` whose id is in the united `discarded` list on each side before `_mergeReviewCurrent` compares them. Tests: both merge orders and all six orders of a three-device associativity check.
- F16 (collapsed area): `focusReviewStep` opens every collapsed ancestor, of any type (an area included), through `setCollapsed` (layout write, no undo step), then pans and pulses. Test with a collapsed area and a collapsed parent.
- F9 (unknown horizon in the menu): a stored value this build does not know is offered every item, No horizon included, as a legacy `year` is. Test added.
- F17 (reset from another device): `_handleResetTokenMismatch` sets the lookup to null after the wipe and refreshes it after the fresh data is in. Test added in `vision-sync.test.js`.
- F7 (import and the history): decision, import of the history record is a merge through `mergeVisionHistory` (local with imported, `mergeOnImport` on the `DATA_RECORDS` entry), never a wipe; the key is not deleted, and a bundle value that is malformed adds nothing. Principle: an append-only record never loses a snapshot (boundary 5, P1). Alternative: replace as weeks do (the reviewer's other option). Export unchanged. Tests: older bundle over newer local keeps the newer snapshot and `lastReviewAt`; four malformed values change nothing.
- F6 (the dot and examples): decision, `visionDotReason` and `visionReviewDue` ignore `_demo` intentions for "at least one intention", for "5 open intentions" and for the oldest `_ts`. Principle: the app asks only when the user's own data give a reason. The walk-through itself still walks whatever is there. Tests: demo-only vision at 40 and 100 days (no dot), mixed visions. Branches carry no `_demo` flag, so an old seeded branch still counts in the age once the user has an intention of their own.
- F22 (CLAUDE.md): Vision paragraph names both specs and the third synced record `vision-history`; Key Functions gain `effectiveVisionLink` / `resolveVisionLink`, `visionLookup()`, `computeVisionServing` / `visionServing()` and `recordReviewDecision`; the Week statistics bullet names the Vision and operations block.
- F27: the picker reuses `.daily-log-branch-dot` (`.vl-dot` removed); one helper `branchDotColor` with the `var(--text-dim)` fallback serves the picker, the review bar and the Stats vision head.
- F28: one `runWhenIdle(load, idleTimeout, fallbackDelay)` replaces the three start-when-idle bodies. Skipped: `weekKeyForDate(new Date())` to `todayWeekKey()` in the serving code. The test harness replaces `todayWeekKey` with the open week's key, so the swap changes what the serving tests see; the real-clock expression is what those sites mean to read.
- F29: `isOpenIntention(node)` (not let go, not achieved) used by the due clock, Extend, add-to-week, the starving and serving marks, the serving silent test, the review's order and its closed check, and the picker.
- F26: `walkVisionTree` is the one ordered walk (branch order from the center, cycle guard), used by `visionPickerRows` and `visionReviewOrder`.
- F31: removed the unread `tests/setup.js` exports (the eleven functions and the accessors `getHorizonMenuValues`, `getReviewFocusSet`, `getVisionHistoryGen`).
- Left as they are in part A: F14 (`mergeSchedule`, owner), F1 to F4, F8, F10, F11, F18 to F20, F23 to F25, F30, F32 to F40 (owner decisions or part B).
- Existing tests touched: none changed in behaviour; only the `settle` helpers (waiting) and the F31 export list. New tests only.
- Round 2: the dot's paused check now precedes the examples check (a paused walk is the user's own act; test added, spec section 5 reason 3 notes the examples rule). Test for the `saveVisionHistory` generation guard. The two positive sign-in tests and the flush test wait with `vi.waitFor` on the effect; the negative sign-in test keeps a timer plus `settleVisionHistory`. Dead `keepWhenAbsentOnImport` dropped from the history record. A malformed bundle value writes no record where none existed (`mergeOnImport` answers null, the import loop skips it; test added). `visionOldestOwnTs` is the one oldest-own-`_ts` loop for the due and unopened rules.

### Whole-branch review fixes, part B

- F32: `#vision-review-bar` moved from `--z-popover` to `--z-inline-editor` (above the FAB, below `--z-panel`), so the comment panel covers it. No new literal; test `tests/vision-review-layers.test.js` reads the stylesheet.
- F20: `showReviewStep` hides the update banner when the bar first appears; `hideReviewBar` calls `_maybeShowUpdateBanner()`, which re-asks with the usual rules (still pending, not dismissed, owed long enough). Dismissal is not set by the yield. Test in the walk file.
- F33: `pauseVisionReview` clears the branch focus and fits the map (`fitMindmapView`, as Reset view does). New option `{ leaving: true }` for `reopenWeekIntoView` (the Vision is being swapped out, nothing to fit). Esc stack comment updated.
- F34: the picker's filter takes ArrowDown/ArrowUp (highlight among the two fixed rows and the intention rows, areas skipped, ends stop, scrolled into view) and Enter (highlighted row, else the one intention the filter leaves). The highlight is the context menu's hover skin on a second selector (`ctx-item-active`); no ARIA roles (see decisions). The global keydown handler returns early while the picker is open (Esc still runs). Tests in `vision-link-ui.test.js`.
- F35 / F24 / F25: Czech picker row, toast, bridge toast and Help now say Operativa; `review.hint.legacy` uses Czech quotes; the dot title and the Help sentence are neutral ("Vize ... nebyla otevřená").
- F37: the overall Vision/Operations bar sits in a `stats-branch-row` so the legend under it gets the 14 px the sibling legends get from the row above them (no new rule). Test touched: the Stats block test counts that row.
- F36: `reviewStepHint` omits the starving hint when `servingLineFor(node)` is drawn.

### Part B deviations and decisions

- F33: the review does not remember whether the user had set the focus first (`_reviewFocusSet` is set either way, and the finish clears either way, spec 3.4). Pause clears in both cases. Alternative: remember the prior focus and restore or keep it; not taken, needs a new field and differs from the finish.
- F34: the sibling lists carry no ARIA roles, so none were added. A listbox role on the list failed html-validate (prefer-native-element) and a native select does not fit the filtered tree. Alternative: listbox / option / aria-activedescendant with a validate exemption; not taken (no baseline edits). Owner may want it.
- F36: decision, the node's line is the information and the bar's hint is omitted (alternative: keep both). The hint stays while the node is being edited (no line is drawn). The bar is not redrawn when an edit starts, so a hint omitted before the edit is not added during it.
- F32: `--z-inline-editor` chosen over raising the panel: the bar keeps sitting over the FAB, and Help, Settings, menus and the confirm still cover it.
- Existing tests changed: `vision-review-walk.test.js` (starving hint now hidden; Esc pause now clears the focus), `vision-link-ui.test.js` (Stats rows 1 to 2). `tests/setup.js`: stub `click`, `owePendingReload`, `maybeShowUpdateBanner`.

### Whole-branch review fixes, part B, round 2

- F32 follow-up (bar under the view-level row): the bar stays at `--z-inline-editor` (under the comment panel) and, like the update banner, climbs to `--stack-l2` while `html.view-levels-open`, clearing the row (`--z-chrome`) instead of lying under it. Test: stylesheet rule in `vision-review-layers.test.js`.
- Pause fit untested: new walk test sets a far pan, pauses, expects the pan to change; mutation (line deleted) fails it.
- Global keydown picker guard untested: new test sends `a` with a BODY target while the picker is open; mutation (guard deleted) fails it.
- Nit 4: pause closes the view-level row the walk's focus opened (`closeViewLevels`, not forced, so another active filter keeps it). Nit 5: the fit runs whenever the walk had set a focus, even if the user cleared it since (covered by the same test).
- Left: nit 6 (picker keys only on the filter), nit 7 (hover and highlight share a skin), nit 8 (row over the comment panel, pre-existing by design).
