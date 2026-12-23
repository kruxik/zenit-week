# SPEC - Vision link (a week task serves a vision intention)

> Source: recommendation 1 of the Zenit Week review against two vision analyses (2026-11-16, agreed with the owner).
> Status: Draft for implementation on branch `feature/vision-loop`. Not released, not on `main`.
> Depends on: `docs/specs/vision-canvas.md` (implemented). Lifts its non-goals 2 and 3 in the narrow form written here.
> Sibling spec: `docs/specs/vision-review.md`. This spec lands first; the review reads what it computes.

---

## 1. Objective

Show on the Vision where the time of the last weeks actually went, without asking the user to do any linking work.

A week task may point at one vision intention. Everything under that task inherits the pointer. From those pointers the app computes, per intention, when it was last served and how much finished work it received in the last four weeks, and marks a critical intention that received none.

**The risk this spec is built around (owner, 2026-11-16):** Zenit Week must stay trivially easy to use. If creating a task ever asks about a link, nobody will use it. So the link is a by-product. Creating a task does not change: Tab, type, Enter.

**Success**

| # | Criterion |
|---|---|
| 1 | On Monday the user opens the Vision and sees within 10 seconds which critical intentions received nothing for 4 weeks. |
| 2 | In an ordinary week most finished tasks are linked and the user linked none of them by hand. |
| 3 | The agent answers "what did I do for X this quarter" with one read. |
| 4 | Nobody has to maintain hand-written "Data:" lines in comments. |
| 5 | A user who never links anything sees no trace of the feature. |

### Non-goals

| # | Excluded | Why |
|---|---|---|
| 1 | Completion percentages on intentions, progress bars, goal tracking | The Vision is not a goal tracker. This spec adds one view: where time went. |
| 2 | A task serving several intentions | One task, one intention. Keeps the picker, the roll-up and the meaning simple. |
| 3 | Linking a week branch | Too coarse. A whole branch linked makes "vision versus operations" meaningless. |
| 4 | Any question, dialog or required field when a task is created | The risk above. |
| 5 | A warning or badge on an unlinked task | An unlinked task is operations. That is a valid state and the thing being measured. |
| 6 | AI inside the app | Name memory is a plain rule. The agent adds suggestions from outside through the bridge. |
| 7 | Link examples in the playground seed, coachmarks | Later, with the onboarding pass. |

---

## 2. Data model

### 2.1 The field

One new optional field on a **week** node of `type: 'activity'`:

| # | Value of `vision` | Meaning |
|---|---|---|
| 1 | absent | No link of its own. The task inherits from the nearest ancestor that has one. |
| 2 | a node id (string, `isValidNodeId`) | This task and everything under it serves that vision node. The task is an **anchor**. |
| 3 | the string `'none'` | Explicitly operations. Stops inheritance and name memory for this task and everything under it. |

Rules:

| # | Rule |
|---|---|
| L1 | `vision` is content. Every write calls `touchNode`. It merges on `_ts` with the rest of the node body, with no change to `mergeWeekData`. |
| L2 | Never on a branch, the center, a day leaf, a tick leaf or a legacy counter. Those inherit through their parent. `validateAndRepair` deletes the field anywhere else and deletes any value that is neither a valid node id nor `'none'`. |
| L3 | Never on a vision node. `VISION_WEEK_ONLY_FIELDS` strips it (the deny-list of `stripVisionNode`); never take it off that list. |
| L4 | The target is a vision node of `type: 'activity'` at any depth. A vision branch is not a target. |
| L5 | A link whose target no longer exists in the vision record (deleted, tombstoned) **resolves to unlinked**. It is not rewritten or stripped: other weeks hold the same id and are not in memory. A target that was let go or achieved still resolves. |
| L6 | The vision record is never written by anything in this spec. All derived numbers are computed, never stored. |

### 2.2 The effective link

`effectiveVisionLink(node, byId)` walks from the node up through parents while they are activities and returns the first own `vision` value it meets: a node id, `'none'`, or `null` when the walk reaches the branch. It is pure over a week record (it takes the node map as an argument) because it runs over weeks that are not in view.

`resolveVisionLink(node, byId, visionById)` returns the vision node, or `null` when the effective link is absent, `'none'` or dangling (L5).

### 2.3 Schedule entries

A schedule entry (Send to the Future, repeating entries) gains the same optional `vision` field, kept in the entry validator the way `reusable` and `comments` are: present only when set, so an entry written before the field existed keeps its content hash. An occurrence planted from an entry carries the entry's `vision`. Sending a linked task to a date copies its **effective** link into the entry, because the entry has no parent to inherit from. Load the `schedule` skill before touching this code.

---

## 3. Where a link comes from

Four sources, none of which asks the user anything. They are tried in this order when a task is created; the first that applies wins.

| # | Source | Rule |
|---|---|---|
| 1 | Structure | A task created under a task with an effective link inherits it. Nothing is written on the new task. Ten to fifteen anchors, linked once, cover everything that will ever hang under them. |
| 2 | Carry between weeks | `Transfer Unfinished`, `Transfer Reusable`, `Next week` / move to a week, Send to a date and planted occurrences all keep the field. `transferFromPrevWeek` already copies the whole node, so the work is: verify it, cover it with tests, and handle the name-merge case - when a carried node merges into an existing destination node (`findReuseTarget`) and the destination has no own `vision` while the source has, the destination takes the source's value. |
| 3 | Name memory | A new task with no effective link whose folded label (`foldLabel`) equals the label of an anchor seen in recent weeks takes that anchor's `vision` value, including `'none'`. The most recent anchor wins. Section 3.1. |
| 4 | From the Vision | *Add to week* on an intention creates the task already linked. Section 5.3. |

Manual choice exists only as a way to correct (section 5.1).

### 3.1 Name memory

No new stored record and nothing new to sync. The memory is an in-memory index derived from the weeks themselves, so two devices converge because the weeks do.

| # | Rule |
|---|---|
| M1 | The index maps `foldLabel(label)` to the `vision` value of the most recent **anchor** (own `vision`, including `'none'`) with that label. "Most recent" is by week key, then by `_ts`. |
| M2 | It is built from the week in view plus the 8 weeks before the current calendar week, read with the existing week loader. It is built lazily after boot and refreshed when a week is saved; it never blocks opening a week or creating a task. A task created before the index is ready simply gets no memory link. |
| M3 | It applies only when a task is created (`isNew` in the label commit path, Quick add, the bridge's `add_task` without an explicit `vision`), only when the label is non-empty after folding, and only when source 1 gave nothing. It never applies on rename. |
| M4 | A link from memory is written on the task as an own `vision` value, in the same undo step as the creation. No toast. |
| M5 | A remembered id that no longer resolves in the vision (L5) is not applied. |

---

## 4. What is computed

### 4.1 Serving

`computeVisionServing()` is async and reads the vision record plus the weeks of the window from IndexedDB (the week in memory is read from memory). It returns, per vision node id:

| # | Field | Definition |
|---|---|---|
| 1 | `done4w` | Number of **done leaves** in the window whose link resolves to this node. A leaf is what `computeWeekStats` counts as a leaf (a task with no children; a tick leaf and a day leaf count one each). Own number, without descendants. |
| 2 | `rollup4w` | `done4w` of this node plus all its descendants in the vision tree. |
| 3 | `lastServedWeek` | Week key of the most recent week in the lookback with a done leaf resolving to this node or a descendant. `null` when none. |

| # | Term | Value |
|---|---|---|
| 1 | Window | The current calendar week and the 3 before it. Always anchored on today, never on the week the week bar shows. |
| 2 | Lookback | 12 weeks, for `lastServedWeek` only. |

The result is cached and recomputed when the vision or a week inside the lookback is saved (local save, Drive merge, peer tab). The Vision redraws when a recomputation changes any number. A failure to read one week logs and counts that week as empty; it never fails the Vision.

### 4.2 Starving

An intention is **starving** when all of these hold:

| # | Condition |
|---|---|
| 1 | Its priority is `critical`. |
| 2 | It is open: not let go, not achieved. |
| 3 | `rollup4w` is 0. |
| 4 | Its parent is not itself starving (only the topmost of a starving subtree is marked, so one silent area gives one mark, not a column of them). |
| 5 | **At least one resolving link exists anywhere in the lookback.** A user who has never linked anything gets no marks at all (success criterion 5). |

---

## 5. Presentation

Read the "UI components: sibling first" rule in `CLAUDE.md` before adding any control. Nothing here invents a component.

### 5.1 On the week map

| # | Element | Behaviour |
|---|---|---|
| 1 | Anchor badge | A task with an own link to a resolving intention wears one right-hand badge, the telescope icon (`#icon-telescope`), built and measured exactly like the existing right-hand badges (comment, dropped). Tasks that only inherit wear none. `'none'` wears none. A dangling link wears none. |
| 2 | Context menu, activity | One new item *Vision link...* / *Vazba na vizi...* (`ctx-vision-link`). Hidden on branch, center, day leaf, tick leaf, counter, on the Vision, and when the vision record has no intention. |
| 3 | The picker | A dialog from the dialog row of the component table. A `.field` filter on top, then the vision as an indented list: branch rows (not selectable, with their colour dot) and intention rows, let-go and achieved ones left out. Above the list two fixed rows: *Operations, no link* (writes `'none'`) and *Inherit* / *Clear* (deletes the own value). The current choice is marked. Choosing a row writes and closes; the X cancels. One undo step, one toast (*Linked to: {label}* / *Link cleared*). All labels through `textContent`. |
| 4 | Hotkey | None. Check the keydown handler; no new letter is added by this spec. |

### 5.2 On the Vision

| # | Element | Behaviour |
|---|---|---|
| 1 | Starving mark | A right-hand badge on a starving intention (section 4.2), icon `hourglass-empty` added to the sprite, in the existing warning colour variable. It sits in the badge row with the horizon badge. |
| 2 | Serving line | A quiet last label line, drawn the way the *Achieved 15 Nov 2026* line is drawn but in the muted text colour. Shown only on an intention that is a **direct target** of at least one link in the lookback, or that is starving. Text: *{n} done · this week* / *{n} done · last week* / *{n} done · {k} weeks ago* using `done4w` and `lastServedWeek`; with nothing in the window but something in the lookback: *last served {k} weeks ago*; on a starving node with nothing in the lookback: *nothing for 12+ weeks*. Czech in the same edit. |
| 3 | Achieved, let go | Neither the mark nor the line is drawn on a let-go or achieved intention. |
| 4 | Layout | The extra line changes node height. It must go through the same measuring path as the achieved line so `computeLayout` and the label centring stay correct. |

### 5.3 Add to week

Context menu on an open vision intention: *Add to this week* / *Přidat do týdne* (`ctx-add-to-week`). Hidden on let-go and achieved intentions and on branches.

| # | Step |
|---|---|
| 1 | `switchView('mindmap')` first, so invariant R1 of the vision spec holds and the write is an ordinary week edit. The week is the one the week bar is on (`currentWeekKey`). |
| 2 | Pick the week branch whose folded label equals the folded label of the intention's vision branch; if none matches, the first branch of the week. |
| 3 | Create a task there with the intention's label (first line only when the label has a line break) and `vision` set to the intention's id, in one week undo step, then reveal and pulse it the way `show_task` does. |
| 4 | Label magic applies as for any week task. A day or `(Nx)` token inside an intention's label is therefore interpreted; that is accepted. |

### 5.4 Stats

In the Stats view, for the week in view, one new block *Vision and operations* / *Vize a operativa*:

| # | Rule |
|---|---|
| 1 | One two-band bar: the share of **done** weight whose link resolves, against the rest of the done weight. Weights are the ones `computeWeekStats` already uses (`getPriorityWeight`). |
| 2 | Under it, one row per vision branch that received anything, with the branch colour dot and its share. |
| 3 | Hidden entirely when the week has no resolving link. No empty state, no invitation. |
| 4 | Built from the existing Stats building blocks. Read `docs/specs/stats-panel.md` first. |

---

## 6. Agent surface

Follow `docs/specs/agent-bridge.md` and `docs/specs/mcp-updates.md`. The agent does only what the user could click.

| # | Surface | Change |
|---|---|---|
| 1 | `projectTask` | Gains `vision`: `null`, or `{ id, label, inherited }` for a resolving link (`inherited: false` on an anchor), or `{ none: true, inherited }` for explicit operations. A dangling link projects as `null`. |
| 2 | `add_task` | Optional `vision` argument: an intention id or `'none'`. Without it, sources 1 and 3 of section 3 apply. An id that is not an open or closed vision intention answers `bad_args`. |
| 3 | `set_vision_link` (new) | `id` (a week task in view), `vision` (an intention id, `'none'`, or `null` to clear the own value). One undo step, one toast marked as the agent's. Same no-op rule as `set_priority`. `wrong_type` on a branch, a managed leaf or a vision node; `not_in_view` as for the other node tools. |
| 4 | `projectIntention` | Gains `served: { done4w, rollup4w, lastServedWeek, starving }`, or `served: null` while serving has not been computed. |
| 5 | `vision_activity` (new, read) | `id` (optional intention id; without it, the whole vision), `weeks` (default 4, maximum 26). Returns per intention the done leaves that resolve to it or its descendants: `{ week, label, doneAt, taskId }`, newest first. Added to `READ_TOOLS`. This is the one read behind success criterion 3. |
| 6 | Server instructions, `mcp/README.md` | One sentence: a task may be linked to an intention; link what the user plans when it clearly serves one; never invent a link the user would not recognise. |
| 7 | `tests/mcp-baseline.test.js` | The projection changed. Regenerate with `npm run mcp:baseline` and review the diff: only the new fields may appear. |

The bridge is not published by this work. `npm run mcp:publish` is the owner's step.

---

## 7. Touch points

Line numbers move; find each site by name.

| # | Site | Change |
|---|---|---|
| 1 | `validateAndRepair` | Rule L2. |
| 2 | Schedule entry validator, entry creation in `sendNodeToDate`, occurrence planting in `materialiseWeek` | Section 2.3. |
| 3 | `transferFromPrevWeek` (name-merge branch), `moveNodeToWeek` | Section 3, source 2. |
| 4 | Label commit path for a new task (`applyLabelEdit` with `isNew`), Quick add, bridge `add_task` | Name memory. |
| 5 | New: `effectiveVisionLink`, `resolveVisionLink`, the name-memory index, `computeVisionServing` | Sections 2.2, 3.1, 4. Place them beside the Vision storage functions. |
| 6 | `makeNodeGroup`, `updateNodeUI`, label measuring | Anchor badge; starving mark; serving line. |
| 7 | `showContextMenu` and the menu HTML | `ctx-vision-link`, `ctx-add-to-week`, with the existing gating order. |
| 8 | The picker dialog | New dialog, catalogue classes only. |
| 9 | `renderStatsPanel` | Section 5.4. |
| 10 | Bridge page side, `mcp/core.js`, `mcp/server.js`, `mcp/README.md`, `docs/specs/agent-bridge.md` | Section 6. |
| 11 | `TRANSLATIONS` | Every new string in `en` and `cs`. Czech uses informal address (tykání). |
| 12 | Help panel | One row under the Vision section explaining the link and the starving mark. |
| 13 | `npm run csp` | After every inline-script edit. |
| 14 | `docs/specs/vision-canvas.md` | Mark non-goals 2 and 3 as lifted by this spec; add `vision` to the "never on a vision node" list. |
| 15 | `CLAUDE.md` data model block | Add `vision` to the node shape with a one-line comment. |

---

## 8. Testing strategy

Vitest under `tests/`, in the style of the `vision-*.test.js` and `dropped-status` files.

| # | File | Covers |
|---|---|---|
| 1 | `vision-link-model.test.js` | L1 to L5: validator keeps a valid id and `'none'`, deletes anything else and deletes the field on branch and managed leaves; effective link through three levels; `'none'` stops inheritance; dangling resolves to unlinked; merge of two week records carries the field on `_ts`. |
| 2 | `vision-link-carry.test.js` | Transfer Unfinished, Transfer Reusable, move to next week, send to a date and a planted occurrence all keep the link; name-merge fills an empty destination and never overwrites an own value. **The existing `tests/transfer*.test.js` pass unmodified.** |
| 3 | `vision-link-memory.test.js` | M1 to M5: most recent anchor wins; `'none'` is remembered; no memory on rename; no memory when the parent already gives a link; an unready index gives nothing and breaks nothing. |
| 4 | `vision-serving.test.js` | `done4w`, `rollup4w`, `lastServedWeek` over a four-week fixture; tick and day leaves; the window is anchored on today; starving rules 1 to 5, including "no link anywhere means no mark". |
| 5 | `vision-link-ui.test.js` | Menu gating per node type and per record; picker writes one undo step; Add to week lands on the Mindmap, in the matching branch, linked, undoable with one Ctrl+Z; Stats block hidden without links. |
| 6 | `agent-bridge.test.js`, `mcp-server.test.js`, `mcp-baseline.test.js` | Section 6. |
| 7 | `i18n.test.js`, `no-em-dash.test.js`, `csp-hashes.test.js`, `design-system.test.js` | Pass. The design-system baseline lists may only shrink. |

A week with no `vision` field anywhere must behave and serialize byte-identically to today. Pin that with one test.

Manual, in the browser: link an anchor, add a sub-task, mark it done, open the Vision and see the line; drop the link and see it go; two tabs converge.

---

## 9. Boundaries

| # | Must not |
|---|---|
| 1 | Ask anything, or add a field, a step or a delay, when a task is created. |
| 2 | Write the vision record from a week action, or a week from a Vision action other than *Add to week*, which first leaves the Vision. |
| 3 | Store any derived number (`done4w`, starving) in a record. |
| 4 | Mark, warn about or count against the user a task that has no link. |
| 5 | Show any part of this feature to a user with no links: no mark, no line, no Stats block. A vision with no activity reads no week at all (a link resolves only to an activity); with activities the weeks are read, since a link may have arrived by merge, import or the bridge. |
| 6 | Add a hotkey letter, a new toolbar, a new node type or a second renderer. |
| 7 | Use `innerHTML` with a label, or a browser-native dialog. |
| 8 | Push, merge to `main`, release or publish the MCP package. |

---

## 10. Decisions taken in this spec, for the owner to confirm at review

Each was needed to make the agreed recommendation buildable and follows the three agreed principles (nothing filled in up front; no new node types or fields where a simpler form does; the app holds the state, the bridge is thin, the agent adds conversation).

| # | Question | Decision here | Alternative |
|---|---|---|---|
| 1 | Where does name memory live? | Derived in memory from the last 8 weeks. Nothing stored, nothing synced. | A stored, synced label-to-intention record: longer memory, one more Drive file. |
| 2 | How does a user say "this is operations, stop linking it"? | `vision: 'none'`, chosen in the picker, remembered by name memory. | No such state; the user clears the link each time. |
| 3 | What counts as "received nothing"? | No **done** leaf in 4 weeks. A task planned but never finished feeds nothing. | Any linked task, done or open. |
| 4 | Where is the serving line shown? | Only on direct targets and on starving intentions, always on, no toggle. | A lens toggle in the level row that shows it on every intention. |
| 5 | Which nodes get the starving mark? | Only the topmost starving critical intention of a subtree. | Every critical leaf. |
| 6 | *Add to week*: stay on the Vision or go to the week? | Go to the Mindmap, so it is an ordinary, undoable week edit. | Stay on the Vision and write the week in the background. |
| 7 | *Add to week*: which branch? | The week branch with the same name as the vision branch, else the first branch. | Ask, or create the branch. |
| 8 | Can a week branch be linked? | No. | Yes, as the coarsest anchor. |
| 9 | Stats: share by weight or by count? | By priority weight, as the rest of Stats. | By plain count. |
