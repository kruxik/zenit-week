# Vision loop - owner review notes

Notes taken while the owner walks through the 16 items of `feature/vision-loop`. To be worked in later. Nothing here is implemented yet.

| # | Item | Date | Note | Status |
|---|---|---|---|---|
| 1 | 4 - Vision link picker (`#vision-link-panel`, opened from `ctx-vision-link`) | 2026-12-03 | The picker looks ugly. The sub-items are only indented (a plain tab-like offset), as if no designer had touched it. Redo it so both the UX and the UI look professional: the hierarchy of vision branches and intentions needs a real visual treatment, not just indentation. | open |
| 2 | 5 / 7 - Time badges on Vision nodes | 2026-12-03 | Confusing: many Vision items show more than one time mark (the small calendar icons) at once. Find out where the extra ones come from and fix it so an item never carries several time marks. | open |
| 3 | 6 - Stats block "Vision and operations", the operations band | 2026-12-03 | The operations band of the bar is a brown that is too close to the grey of an empty bar; the difference is small and will confuse people. It needs a clearly different treatment. Concept: operations means "not connected to the vision", so I am working on something I may not want to do in the long run, which is the same idea as "unplanned". Unplanned is shown hatched elsewhere in the app, so use the hatched treatment for operations. | open |
| 4 | 7 - Horizon values | 2026-12-03 | In today's world "In a few years" and "Someday" mean the same thing: some time in the future. Reduce the set and remove "In a few years" (`years`), keeping "Someday". | open |
| 5 | 9 - Walk-through closing dialog ("Review finished") | 2026-12-03 | The summary table at the end is completely unformatted, as if no designer had ever seen it. The Done button also looks wrong: it is blue (why?) and styled differently from the other buttons (why?). Find the cause of both and give the dialog a proper layout with the standard dialog and button styles. | open |

## Reading notes

- Note 1: CONFIRMED 2026-12-09: the picker dialog with the indented vision list, not the context menu. Redesign the dialog so the area / intention hierarchy has a real visual treatment.
- Note 2: INVESTIGATED 2026-12-09 in Zenit Dev: today only the legacy `year` intention ("Run a marathon") wears two calendars, the `year` bolt plus the `calendar-question` of `visionLegacyMark`; a due goal adds `#icon-clock` beside its calendar (`visionDueIcon`). Every other intention wears one badge. DECIDED: always one time badge: a legacy `year` wears only the question mark; a due goal wears the clock instead of its calendar. Earlier text: not investigated yet. Unverified guess to start from: the horizon badge, the overdue clock of a goal past its window (item 7), an inherited horizon and the starving hourglass (item 5) may be drawn side by side in one badge row.
- Note 4: DECIDED 2026-12-09: on load, `years` is silently converted to `someday` (no read-only legacy value as with `year`); the menu, the filter (its keys shrink to `1`-`4`), the bridge's `set_horizon` and the seed drop `years`. Earlier text: not decided yet what happens to nodes that already hold `years` (the owner's own vision, other devices, the bridge's `set_horizon`, the filter and its `1`-`5` hotkeys). Ask before building; `year` is the existing precedent for a value that is read and never written.
- Note 5: not investigated yet. Unverified guess for the button: it may simply wear `.commit`, the one filled button of a dialog; check whether the fill colour and the rest of its styling match the other dialogs before changing anything.

## Progress

Walk-through of the 16 items, resumed on 2026-12-09.

| # | Item | State |
|---|---|---|
| 1 | A week task carries a vision link, inherited from its parent | walked |
| 2 | The link survives transfers, moves, send to a date and occurrences | walked (tests only) |
| 3 | Name memory | walked |
| 4 | Link from the context menu, telescope badge | walked, note 1 |
| 5 | The Vision shows what an intention received, starving mark | walked, note 2 |
| 6 | Add to week, Stats block | walked, note 3 |
| 7 | Rolling horizons | walked, note 4 |
| 8 | The `vision-history` record | walked |
| 9 | The quarterly walk-through | walked, note 5; all 9 check points covered (confirmed 2026-12-09) |
| 10 | The dot on the Vision button | walked (all three states; start view on the Vision hides the unopened dot by design, owner agreed 2026-12-09) |
| 11 | The vision record keeps unknown fields | walked; decided 2026-12-09: `1d2df2a` ships with the whole branch (release planned this week; the Vision is already public since v2026.12.01 with the stripping code); the schedule link loss on old devices is accepted |
| 12 | Bridge: links | walked live through the dev MCP server on 2026-12-09: add_task with a link, inheritance, set_vision_link none / same value / clear, four refusals, vision_activity (weeks bound, leaf only), served refreshed; test task deleted |
| 13 | Bridge: review | walked live on 2026-12-09: refusals without a review, start, confirm (out of order), extend (and its refusal on `years`), let go and achieved recorded as answers, re-confirm refused, start again continues, snapshot read; review left in progress for the owner to discard in the app |
| 14 | Whole-branch review fixes, two rounds | walked 2026-12-09: full suite green (2834); in the browser a step under a collapsed area opens it, the comment panel covers the bar, pausing fits the map, the link picker works from the keyboard, Czech says Operativa; Stats legend seen in item 6; the update banner and the doubled starving hint by tests only |
| 15 | The `vision_activity` test fix | walked (tests only) |
| 16 | Specs, plans and the hand-over | walked; fix list below |

Walk-through finished on 2026-12-09 (15 by tests; 16 became the fix list below). All questions answered. Next: implement notes 1-5 and the fix list. After the review, point `zenit-week-dev` back to `/home/krux/Work/zenit-week/mcp/server.js`.

## Fix list from item 16 (decided 2026-12-09, to be implemented at the end)

Owner's decisions on the hand-over's open findings (`tasks/vision-loop-handover.md` section 4.2), asked one at a time.

| # | Hand-over ref | Problem | Decision |
|---|---|---|---|
| 1 | 4.2 row 1 | Moving a sub-task inside a week (drag, `move_task`) under an unlinked parent silently makes it operations; moving it to another week keeps the link. | Fix: a move inside a week keeps the effective link, as a move between weeks does. |
| 2 | 4.2 row 2 | Name memory links a new task to an intention that was let go or achieved (e.g. "Run 10 km" relinked to a let-go "Run a marathon"). | Fix: name memory skips a let-go or achieved intention; the task stays unlinked. |
| 3 | 4.2 row 3 | Switching to the Vision (and boot, the default start view) waits for the serving computation (up to 12 IndexedDB week reads), also for a user with no links; never measured. | Measure in a browser on this machine (kruxpc), accepting that the number depends on the hardware. If it is noticeable (around 100 ms or more here), draw the Vision at once and fill the serving in when it is ready. A user with no links computes nothing. MEASURED 2026-12-09 on kruxpc in Zenit Dev (links present): `computeVisionServing` 24-59 ms over 5 runs, under the threshold, so the Vision keeps waiting for it; only the no-links short-cut remains to do. |
| 4 | 4.2 row 9 | `confirm_intention` stores keep for a due goal or a legacy `year` intention, so the walk never asks Extend / Achieved / which horizon. | Fix: `confirm_intention` refuses such an intention with an explaining error, so the agent asks the user and uses `extend_horizon`, `set_status achieved` or `set_horizon`. |
| 5 | 4.2 row 17 | Starting a paused review whose remaining intentions were all closed meanwhile finishes it at once, yet the agent toast says "Started". | Fix: the toast says the review finished in that case. |
| 6 | 4.2 row 14 | Czech review bar shows "Nechat být" (let go) beside "Ponechat" (keep): they read alike and mean the opposite. | Fix: Czech `review.keep` becomes "Platí"; "Nechat být" stays (menu, Help, tips use it). The closing summary keeps the participle "Ponecháno", like "Upraveno" and "Necháno být" (decided 2026-12-09). |
| 7 | 4.2 row 19 | `pauseVisionReview` registered directly as the X click handler (its options argument receives the event); two consecutive `#vision-review-bar` CSS rules; a parent answered Keep and then let go from its menu still counts as kept in the closing summary. | Fix all three; the summary counts the last decision. |
