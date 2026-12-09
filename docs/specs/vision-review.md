# SPEC - Vision review (rolling horizons, the walk-through, snapshots)

> Source: recommendation 3 of the Zenit Week review against two vision analyses (2026-11-16, agreed with the owner), with the horizon findings of recommendation 8.
> Status: Draft for implementation on branch `feature/vision-loop`. Not released, not on `main`.
> Depends on: `docs/specs/vision-canvas.md` (implemented) and `docs/specs/vision-link.md` (lands first; this spec reads its starving flag when it is there and works without it).

---

## 1. Objective

Nothing brings the user back to the Vision today, and a vision nobody looks at for three months stops working. This spec adds a rhythm that costs nothing weekly and 15 to 20 minutes a quarter.

| # | Part | What it is |
|---|---|---|
| A | Rolling horizons | "This year" depends on the calendar: in November it means something else than in January. Horizons become windows that start when they are set, and a goal whose window has passed says so quietly. |
| B | The walk-through | Once a quarter the user goes through the vision intention by intention and gives each one of three answers: keep, edit, let go. |
| C | Snapshots | Each finished walk-through stores the vision as it stood. In a year the user can see how it changed. |
| D | The dot | One quiet dot on the Vision button when it is time. No window, no notification. |

**Success**

| # | Criterion |
|---|---|
| 1 | Once a quarter the whole vision is walked in under 20 minutes and every open intention has a decision. |
| 2 | In November 2027 the vision of today can be read back exactly as it stood. |
| 3 | The walk-through works with no agent connected. |
| 4 | Outside the dot, Zenit Week interrupts nobody. A user who ignores the dot loses nothing. |

### Non-goals

| # | Excluded | Why |
|---|---|---|
| 1 | A visual snapshot viewer, side-by-side comparison, the timeline strip | They belong to the visual overview (recommendation 10). This spec stores snapshots in a form the renderer can draw later and exposes them to the agent. |
| 2 | Rating how true each picture is today | Recommendation 6. It will add one tap to the walk-through; leave room, build nothing. |
| 3 | Obstacle and if-then prompts, "is this mine?" | Recommendations 2 and 7. |
| 4 | A cap of three quarter goals, reflection on closing a goal | Recommendation 8. |
| 5 | A separate yearly mode | A year is four walk-throughs. The summary at the end already lists what was achieved since the last one. |
| 6 | Any timer, background job, push notification or email | The dot is the whole reminder. |
| 7 | A new node type or a second map engine | The walk-through is a state over the existing map and the existing focus. |

---

## 2. Part A - Rolling horizons

### 2.1 Values

| # | Stored `horizon` | Label (en / cs) | Window | Icon |
|---|---|---|---|---|
| 1 | `3m` | Within 3 months / Do 3 měsíců | 92 days | `calendar-bolt` (the one "This year" wears today) |
| 2 | `12m` | Within a year / Do roka | 365 days | a new sprite icon, `calendar-event` |
| 3 | `someday` | Someday / Jednoho dne | none | unchanged |
| 4 | `year` (legacy) | This year / Letos | none | `calendar-bolt` with the legacy treatment of section 2.3 |

`VISION_HORIZONS` holds the three current values. `years` ("In a few years") is retired: `stripVisionNode` converts a stored one to `someday` on every load and merge, with no `_ts` bump, so each device reaches the same record without a write and an old build's `years` never out-stamps a newer edit; `horizonAt` is left as stored. Any other unknown string is still kept (C2). `year` is readable and never writable: no menu item, no bridge value and no filter cell sets it.

### 2.2 The stamp

One new optional vision-node field, `horizonAt`: the ISO timestamp of the moment the horizon was set. It is documented beside `VISION_WEEK_ONLY_FIELDS` (the Vision keeps every field that is not on that deny-list, so nothing needs an allow-list entry).

| # | Rule |
|---|---|
| H1 | Every write of `horizon` (menu, filter stamp on a new intention, bridge, walk-through) sets `horizonAt` to now in the same `touchNode`. Clearing the horizon deletes it. Setting the horizon a node already has stays a no-op and does **not** restamp. |
| H2 | `horizonAt` is content and merges on `_ts` with the node body. |
| H3 | A goal is **due** when its own `horizon` is `3m` or `12m`, `horizonAt` is a valid date and now is past `horizonAt` plus the window. An intention that only inherits its horizon is never due by itself; the node that carries the horizon is. A let-go or achieved node is never due. |
| H4 | A `3m` or `12m` node with no valid `horizonAt` (a hand edit, an import) is not due and is not repaired: the validator never invents a stamp. The stamp arrives with the next horizon write. |
| H5 | `stripVisionNode` deletes `horizonAt` when the node has no horizon. |
| H6 | *Extend* (section 3.3) restamps `horizonAt` to now and keeps the horizon. It is the one write that restamps an unchanged value, through its own function, not through `setHorizon`. |

### 2.3 Legacy "This year"

There is no automatic migration. The owner's vision holds 12 intentions on `year`; remapping them all to `3m` would give four times the quarter's sensible load, and four of them are habits that should have no horizon at all. Each is decided by the user.

| # | Rule |
|---|---|
| G1 | A node with `horizon: 'year'` keeps it until the user changes it. It still makes the intention a goal (`canBeAchieved`, `effectiveHorizon`). |
| G2 | It wears the `calendar-bolt` badge plus the small question mark the no-horizon badge uses, so it reads as "decide me". |
| G3 | The horizon filter shows it under *Within a year*. |
| G4 | The context menu on such a node offers the four current values and *No horizon*; it does not offer *This year*. |
| G5 | The walk-through asks about it explicitly (section 3.3, row 3). |
| G6 | The playground seed (`PLAYGROUND_SEED.vision`) is rewritten to the current values, so a new user never meets the legacy one. |

### 2.4 Due on the map

A due goal wears one more right-hand badge, a small clock in the muted colour, next to its horizon badge. Nothing else: no colour change of the node, no toast, no count anywhere outside the dot (part D).

### 2.5 Filter and menu

| # | Site | Change |
|---|---|---|
| 1 | Horizon filter menu and order | Within 3 months, Within a year, Someday, then No horizon. Hotkeys `1` to `4` in that order on the Vision only, with the existing rules (not while typing, not while a node is hovered, the same key again clears). Day digits are inert there. |
| 2 | Context menu | `ctx-horizon-3m`, `ctx-horizon-12m`, `-someday`, `-none`; `ctx-horizon-year` is removed. The current value stays hidden. |
| 3 | New intention under a filter | Takes the filter's horizon as today, with `horizonAt` (H1). |

### 2.6 Compatibility - read before building

The Vision Canvas is not released yet. The first released build will strip from a vision node every field and every horizon value it does not know (`VISION_NODE_FIELDS`, `VISION_HORIZONS`) **without bumping `_ts`**, and on a merge tie the remote side wins. A device still running that build could therefore wipe `3m`, `12m` and `horizonAt` written by a newer one.

| # | Rule |
|---|---|
| C1 | Slice 1 of this work starts by reproducing that in a test: a vision record written with the new fields, loaded and saved by the current stripping rules, merged back. The test documents the loss. |
| C2 | From this work on, `stripVisionNode` and the horizon normalisation **keep what they do not understand**: an unknown horizon string and unknown fields whose name does not belong to the week's machinery list survive a load and a save untouched. Stripping stays for the explicit week-only list of the vision spec. |
| C3 | This cannot protect against a build that is already out. Report it to the owner in the hand-over notes as an open decision: ship rule C2 in the first public Vision release, before any of this work is released. Do not change `main`. |

---

## 3. Part B - The walk-through

### 3.1 State

A new record, `visionHistory`, in the IDB `misc` store under `vision-history`, with its own Drive file `zenit-week-vision-history.json`. It follows the schedule and vision twins line for line (load, save, validator, hash guards, changes feed, export and import key, sign-out and reset clearing).

```
visionHistory = {
  snapshots: [ ... ],   // part C, append-only
  lastReviewAt,         // ISO, set when a walk-through finishes
  current: null | {     // the walk-through in progress
    id,                 // genId()
    startedAt,          // ISO
    updatedAt,          // epoch ms, bumped on every decision
    decisions: { [visionNodeId]: 'keep' | 'edit' | 'letgo' | 'achieved' | 'extend' | 'horizon' }
  },
  discarded: [ ... ],   // ids of walk-throughs thrown away (added during implementation, rule S4)
  savedAt
}
```

| # | Merge rule |
|---|---|
| S1 | `snapshots`: union by `id`. A snapshot is immutable once written. |
| S2 | `lastReviewAt`: the later one. |
| S3 | `current`: the one with the higher `updatedAt`; a side whose `current` is `null` wins only when its `lastReviewAt` is later than the other side's `current.startedAt` (the walk-through was finished there). Same `id` on both sides: `decisions` are united, the side with the higher `updatedAt` winning per key. |
| S4 | `discarded`: union by id. A `current` whose `id` is in the united list is dropped on every side, so a discarded walk-through does not come back from a copy that still holds it (S3 alone cannot express a discard). |

The walk-through is **app state, not view state**: closing the tab, switching to the week or reloading keeps it. It is never part of an undo snapshot. The decisions that write to the vision (edit, let go, achieved, extend, horizon) are ordinary vision edits, each one undo step on the vision's own stack.

### 3.2 Who is walked

All open intentions of the vision, depth first, branch by branch in the order the branches are drawn, parents before children. Let-go and achieved intentions are skipped. An intention already holding a decision in `current.decisions` is skipped on resume. Letting an intention go skips everything under it (the cascade let those go too). An intention added during the walk-through is not walked.

### 3.3 One step

The map is the stage. For the intention in turn: its branch is focused with the existing focus (`focusedBranchId`), the view is brought to the node and the node is pulsed the way `show_task` does it. A bar in the banner slot, built like `#next-step-nudge` (`.dialog-shell`, the same classes), carries the step.

| # | Bar element | Content |
|---|---|---|
| 1 | Title | The intention's label (`textContent`), its branch colour dot, and the position: *7 / 42*. |
| 2 | Hint | One muted line, only when there is something to say: *The 3 months have passed.* / *Marked "This year". Which horizon now?* / with the link spec present, *Nothing finished for it in 4 weeks.* |
| 3 | Buttons | By the case below. The committing one wears `.commit` and answers Enter. |
| 4 | X | Pauses. The state stays; the dot stays. |

| # | Case | Buttons, left to right |
|---|---|---|
| 1 | Ordinary open intention | *Let go* · *Edit* · **Keep** |
| 2 | Due goal (H3) | *Let go* · *Extend* · **Achieved** |
| 3 | Legacy `year` | *No horizon* · *Within a year* · **Within 3 months**, plus *Let go* in the bar's overflow if the row does not fit on a phone |

| # | Answer | What it does | Decision stored |
|---|---|---|---|
| 1 | Keep | Nothing is written to the vision. | `keep` |
| 2 | Edit | Opens the inline rename on the node. When the edit is committed (or cancelled) the step counts as decided and the walk moves on. The comment is edited the usual way and is not part of the step. | `edit` |
| 3 | Let go | `setStatus(id, 'dropped')`, with its cascade and its toast. | `letgo` |
| 4 | Achieved | `setStatus(id, 'achieved')`. The next-step offer is suppressed during a walk-through; the walk moves on instead. | `achieved` |
| 5 | Extend | Restamps `horizonAt` (H6). | `extend` |
| 6 | A horizon (case 3) | Writes that horizon with its stamp, or clears it. | `horizon` |

Undoing a writing decision (Ctrl+Z on the Vision) reverts the vision edit as always. The stored decision stays; the walk does not step back. That is accepted and keeps the two mechanisms apart.

Hotkeys: Enter on the committing button and Esc to pause (one entry in `ESC_DISMISSALS`, ahead of the focus entry). No new letters.

While the walk-through bar is up, the map stays fully usable: the user may pan, open a comment, add a child. Only leaving the Vision pauses it.

### 3.4 Start, pause, finish

| # | Moment | Behaviour |
|---|---|---|
| 1 | Start | Center node context menu on the Vision: *Review the vision* / *Projít vizi* (`ctx-vision-review`); with a paused one, *Continue the review* / *Pokračovat v průchodu*. Starting creates `current`. If the history holds no snapshot yet, one is taken first with `kind: 'before-first-review'`, so the vision as it stood before the first walk is never lost. |
| 2 | Start from the dot | Opening the Vision while a review is due does **not** start it and shows no offer. The dot on the button and the menu item are the only ways in. One exception: the center node wears a small dot of its own while a review is due or paused, so the user who came because of the dot sees where to click. |
| 3 | Pause | X, Esc, or leaving the Vision. |
| 4 | Finish | When no open intention is left without a decision: a snapshot with `kind: 'review'` is stored, `lastReviewAt` is set, `current` becomes `null`, the focus is cleared, and one closing dialog (the dialog row of the component table, a single *Done* button) shows the counts: kept, edited, let go, achieved, extended, and the labels of goals achieved since the previous review. |
| 5 | Abandon | Center node menu while paused (the item is hidden while the bar is up, whose X pauses first): *Discard the review* / *Zahodit průchod*, through `showAppConfirm`. Clears `current`, writes no snapshot, does not touch `lastReviewAt`. Vision edits already made stay. |
| 6 | An empty vision | With no open intention the menu item is hidden. |

---

## 4. Part C - Snapshots

| # | Field | Content |
|---|---|---|
| 1 | `id` | `genId()` |
| 2 | `at` | ISO timestamp |
| 3 | `kind` | `'review'` or `'before-first-review'` |
| 4 | `vision` | The vision record's `nodes` after `validateAndRepairVision`, positions included, stamps (`_ts`, `_posTs`) and tombstones left out. Enough for the renderer to draw it later. |
| 5 | `colors` | The palette of each vision branch id at that moment, copied from `BRANCH_COLORS`. |
| 6 | `counts` | For `'review'`: the decision counts of the walk-through that produced it. |
| 7 | `extra` | An empty object. Later work (how true each picture is, time per picture) stores the numbers valid at that moment here. Nothing reads it yet; the validator keeps it as it is. |

| # | Rule |
|---|---|
| P1 | Snapshots are immutable and append-only. No UI deletes one. Reset and sign-out clear the whole record as they clear the vision. |
| P2 | At most one snapshot per finished walk-through. No snapshot on ordinary edits. |
| P3 | The validator drops a snapshot that has no `id`, no valid `at` or no node array, and never repairs inside one. |
| P4 | Size: a vision of a few hundred nodes four times a year is tens of kilobytes a year. No pruning. |

---

## 5. Part D - The dot

One small dot on the Vision view-toggle button (`#vtb-vision`), a CSS pseudo-element or a child span on the existing button, in the accent colour variable. No text, no count, no animation.

| # | The dot shows when | Detail |
|---|---|---|
| 1 | A review is due | `lastReviewAt` is more than 91 days old; or there is no `lastReviewAt`, the vision holds at least 5 open intentions and the oldest `_ts` among its nodes is more than 91 days old. |
| 2 | A review is paused | `current` is not `null`. |
| 3 | The Vision was not opened for 4 weeks | Per device: the last-opened time is kept in `localStorage` (`zenit-week-vision-opened`) and written when the Vision view opens. Only when the vision holds at least one intention. Untouched playground examples (`_demo`) are not the user's intentions: they count for none of the rules above (the count, the age, the one-intention minimum); a paused walk raises the dot regardless. |

The dot for reason 3 goes away by opening the Vision. For reasons 1 and 2 it goes away by finishing the review. A discard does not touch `lastReviewAt` (section 3.4, row 5), so a review that was due and is discarded stays due and the dot stays; a paused review's dot (reason 2) does go with the discard, since `current` is gone. Nothing else is shown anywhere: no toast, no banner, no badge on the app icon.

---

## 6. Agent surface

The app holds the state; the bridge is a thin layer; the agent adds conversation and holds none. Follow `docs/specs/agent-bridge.md` and `docs/specs/mcp-updates.md`.

| # | Surface | Change |
|---|---|---|
| 1 | `set_horizon` | Enum `3m`, `12m`, `someday`, `none`. `year` answers `bad_args` naming the two new values. |
| 2 | `projectIntention` | `horizon` returns the stored value, `year` included; gains `horizonAt` and `due` (boolean, H3). |
| 3 | `zenit://vision/review` (new resource, wire call `read_vision_review`, in `READ_TOOLS`) | `{ lastReviewAt, due, inProgress, total, decided, pending: [{ id, label, branch, reason }], snapshots: [{ id, at, kind, counts }] }`. `pending` lists what the walk-through would still ask, in its order, whether or not one is in progress. `reason` is `due`, `legacy-horizon`, `starving` (with the link spec present) or `open`. |
| 4 | `start_vision_review` (new) | Opens the Vision and starts or resumes the walk-through, exactly as the menu item does. Returns the resource of row 3. |
| 5 | `confirm_intention` (new) | `id`. Stores `keep` for that intention in the walk-through in progress and advances the bar if it was on it. `wrong_type` when no walk-through is in progress, the node is not an open intention, or its step is not the plain keep question (a due goal or a legacy `year` horizon, by `reviewStepCase`, the bar's own classification): the agent asks the user and uses `extend_horizon`, `set_status` or `set_horizon`. |
| 6 | Existing writes during a walk-through | `set_status dropped`, `set_status achieved`, `rename_task`, `set_horizon` on an intention that is still pending store the matching decision (`letgo`, `achieved`, `edit`, `horizon`) and advance the bar. Outside a walk-through they behave as today. |
| 7 | `extend_horizon` (new) | `id`. Restamps a due goal (H6). In a walk-through it stores `extend`. `wrong_type` on a node with no `3m` or `12m` horizon of its own. |
| 8 | `zenit://vision/snapshot/{id}` (new resource) | The snapshot projected like `zenit://vision`, with `at` and `kind`. |
| 9 | Finish | Happens in the app when the last pending intention gets its decision, whoever gave it. No tool finishes or discards a review. |
| 10 | Server instructions, `mcp/README.md` | Two sentences: how to read what the review still asks, and that the agent talks the user through it and never decides for them. |
| 11 | `tests/mcp-baseline.test.js` | Regenerate with `npm run mcp:baseline`; only the new fields and tools may appear in the diff. |

---

## 7. Touch points

Find each site by name; line numbers move.

| # | Site | Change |
|---|---|---|
| 1 | `VISION_HORIZONS`, `VISION_NODE_FIELDS`, `stripVisionNode`, `validateAndRepairVision` | Sections 2.1, 2.2, 2.6. |
| 2 | `setHorizon`, `applyHorizon`, the filter stamp on a new intention | H1; new `extendHorizon`. |
| 3 | `effectiveHorizon`, `canBeAchieved`, `visionHorizonIcon`, `HORIZON_ICONS`, `HORIZON_FILTER_ORDER`, `horizonFilterMatchSet`, the filter menu, the `1` to `5` handler | Sections 2.3 to 2.5. New `isHorizonDue`. |
| 4 | Context menu HTML and `showContextMenu` | New horizon items, `ctx-vision-review`, discard item; gating. |
| 5 | `PLAYGROUND_SEED.vision` and `scripts/inject-playground-seed.mjs` input | G6. |
| 6 | Storage neighbourhood of `loadVision` / `saveVision` | `VISION_HISTORY_KEY`, load, save, validator, merge, empty record. |
| 7 | Drive sync, changes feed, `_wKeyForDriveFileName`, export / import, sign-out, reset, dev reset | The history record, as the vision's twins. |
| 8 | New walk-through module inside the single file | State, ordering, the bar, the closing dialog, snapshot writer. Beside the next-step nudge code. |
| 9 | `ESC_DISMISSALS`, `switchView` (pause on leaving), `showNextStepNudge` (suppressed during a walk) | Section 3.3, 3.4. |
| 10 | `#vtb-vision`, center node drawing | The dot. |
| 11 | Bridge page side, `mcp/core.js`, `mcp/server.js`, `mcp/README.md`, `docs/specs/agent-bridge.md` | Section 6. |
| 12 | `TRANSLATIONS`, Help panel | Every string in `en` and `cs`, Czech in informal address (tykání). The Vision help section gains the horizons, the due badge and the review. |
| 13 | `docs/specs/vision-canvas.md`, `CLAUDE.md` data model block | Horizon values, `horizonAt`, a pointer to this spec. |
| 14 | `npm run csp` | After every inline-script edit. |

---

## 8. Testing strategy

| # | File | Covers |
|---|---|---|
| 1 | `vision-compat.test.js` | C1 (the documented loss under the old rules) and C2 (unknown horizon and unknown fields survive load, save and merge; the week-only list is still stripped). |
| 2 | `vision-horizons.test.js` | H1 to H6; due at window plus one day and not at window minus one day (inject the clock); inherited horizon never due; legacy rules G1 to G5; filter order and `1` to `5`; menu items per current value. **`tests/vision-horizon-filter.test.js` and `tests/vision-achieved.test.js` are updated only where they name the old values; every other assertion in them stays.** |
| 3 | `vision-history.test.js` | Validator, merge rules S1 to S3, snapshot immutability, export / import, reset clears, Drive twin (file name mapping, hash guards, changes-feed routing). |
| 4 | `vision-review-walk.test.js` | Order of the walk; skip rules; each answer's write and stored decision; let go skips the subtree; pause and resume across a reload; finish writes one snapshot, sets `lastReviewAt`, clears `current`; `before-first-review` snapshot taken once; discard; undo of a writing decision leaves the walk where it is. |
| 5 | `vision-review-dot.test.js` | The three reasons, each on and off; nothing shown for an empty vision. |
| 6 | `agent-bridge.test.js`, `mcp-server.test.js`, `mcp-baseline.test.js` | Section 6. |
| 7 | `onboarding-vision.test.js`, `vision-seed.test.js` | Pass with the rewritten seed. |
| 8 | `i18n.test.js`, `no-em-dash.test.js`, `csp-hashes.test.js`, `design-system.test.js` | Pass. The design-system baseline lists may only shrink. |

Manual, in the browser, light and dark, desktop and phone width: start a review on a vision of about 40 intentions, answer each kind, pause with Esc, reload, continue, finish; check the closing dialog, the dot and that a second tab converges.

---

## 9. Boundaries

| # | Must not |
|---|---|
| 1 | Migrate `year` automatically, or write `year` anywhere. |
| 2 | Invent a `horizonAt`, or restamp it on a no-op write. |
| 3 | Open the walk-through, a dialog, a banner or a toast on its own because a review is due. |
| 4 | Put walk-through state into undo snapshots, or let a week undo touch it. |
| 5 | Change or delete a stored snapshot. |
| 6 | Let the agent finish, discard or silently decide a review. |
| 7 | Strip a vision field or horizon value the build does not know (C2). |
| 8 | Add a hotkey letter, a toolbar, a node type or a second renderer. |
| 9 | Use `innerHTML` with a label, or a browser-native dialog. |
| 10 | Push, merge to `main`, release or publish the MCP package. |

---

## 10. Decisions taken in this spec, for the owner to confirm at review

| # | Question | Decision here | Alternative |
|---|---|---|---|
| 1 | Stored names of the new horizons | `3m` and `12m`, new values. `year` stays as a readable legacy value. | Reuse `year` for "within a year" and tell the old meaning by a missing stamp. |
| 2 | Migration of "This year" | None. Each one is decided in the first walk-through. | Remap all to "within 3 months" (agreed first on 2026-11-16, then found to give 12 quarter goals). |
| 3 | Where a legacy "This year" shows in the filter | Under *Within a year*. | Under *Within 3 months*. |
| 4 | Czech label of `someday` | *Jednoho dne* (the owner's wording on 2026-11-16). The app says *Jednou* today. | Keep *Jednou*. |
| 5 | Windows | 92 and 365 days from the moment the horizon was set. | Calendar quarter and calendar year ends. |
| 6 | Who is walked | Every open intention at every level. | Only pictures and goals; habits and paths skipped. |
| 7 | Is "due" the review rhythm or a fixed quarter? | 91 days after the last finished review. | Calendar quarters. |
| 8 | Where walk-through state and snapshots live | One new synced record, `vision-history`. | Inside the vision record. |
| 9 | Snapshot of the state before the first review | Yes, once, automatically. | No. |
| 10 | Viewing a snapshot | Stored and readable by the agent now; the visual viewer comes with the overview. | Build a read-only viewer now. |
| 11 | A separate yearly review | No. The closing summary lists what was achieved since the last review. | A yearly mode with its own screen. |
| 12 | Undo of a decision | Reverts the vision edit, not the walk position. | Step the walk back too. |
| 13 | Forward compatibility of vision records (section 2.6) | Keep unknown fields and values from now on. Whether to ship that rule in the first public Vision release is the owner's call. | Leave stripping as it is. |
| 14 | A discard that survives a merge (added during implementation, R4) | The history record carries a `discarded` list of walk-through ids, merged by union (S4); a `current` with a listed id is dropped everywhere. | No such field: a discard is `current = null` and a Drive copy still holding the walk-through brings it back on another device. |
| 15 | A discarded review and the dot (decided during implementation, R5 review) | A discard leaves `lastReviewAt` alone (3.4 row 5), so a due review stays due after it: the dot for reason 1 stays, only the paused-review dot goes. | A discard counts as a review for the dot: it would stamp `lastReviewAt` (or a separate field) and silence the dot for 91 days with nothing reviewed. |
| 16 | What the agent reads in a snapshot (decided during implementation, R6) | `served` is null (a live number, it has no meaning then) and `due` is computed as of the snapshot's `at`, so it says what the review saw. `branch` in the pending list is the area's label (read `zenit://vision` for ids; both branch tools accept the name). | Omit `due` in a snapshot; give the branch id. |
| 17 | The snapshot resource's variable kind (decided during implementation, R6) | `{id}` is declared with the existing one-segment kind `week`, so a published 1.2.0 server accepts the manifest and routes it. | A new kind `id` in the server: clean vocabulary, but 1.2.0 would drop the whole manifest and every new tool with it, with no update prompt. |
| 18 | A vision save and `zenit://vision/review` (decided during implementation, R6) | Only a history save notifies the review resource, as the brief says; a vision edit that changes the pending list without a decision (a deletion) does not. The agent re-reads after any write it makes. | A vision save also touches the review resource (changes one existing assertion on `urisForVisionSaved`). |
