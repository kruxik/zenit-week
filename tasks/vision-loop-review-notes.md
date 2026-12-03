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

- Note 1: the owner said "the menu"; taken to mean the picker dialog with the indented vision list, not the context menu itself. Confirm before redesigning.
- Note 2: not investigated yet. Unverified guess to start from: the horizon badge, the overdue clock of a goal past its window (item 7), an inherited horizon and the starving hourglass (item 5) may be drawn side by side in one badge row.
- Note 4: not decided yet what happens to nodes that already hold `years` (the owner's own vision, other devices, the bridge's `set_horizon`, the filter and its `1`-`5` hotkeys). Ask before building; `year` is the existing precedent for a value that is read and never written.
- Note 5: not investigated yet. Unverified guess for the button: it may simply wear `.commit`, the one filled button of a dialog; check whether the fill colour and the rest of its styling match the other dialogs before changing anything.

## Progress

Walk-through of the 16 items, stopped on 2026-12-03.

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
| 9 | The quarterly walk-through | walked, note 5; the owner did not say whether all 9 check points were covered |
| 10 | The dot on the Vision button | next |
| 11 | The vision record keeps unknown fields | to do |
| 12 | Bridge: links | to do |
| 13 | Bridge: review | to do |
| 14 | Whole-branch review fixes, two rounds | to do |
| 15 | The `vision_activity` test fix | to do |
| 16 | Specs, plans and the hand-over | to do |

Resume at item 10.
