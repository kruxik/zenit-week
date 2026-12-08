# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [CalVer](https://calver.org/) - `vYYYY.MM.DD[.N]`.

## [v2026.12.08] - 2026-12-08

### Fixed

- **bridge:** Pairing code shows at once over comments and Help; Deny takes focus, focus returns after
- **hotkeys:** A week switch no longer leaves a task "hovered" away from the pointer
- **days:** "(now)" typed in another week keeps the task on top of today's Agenda
- **days:** "today"/"tomorrow" resolve against the real date's week, not the week in view
- **effects:** Brave's made-up hardware numbers no longer switch the app to reduced effects

## [v2026.12.04] - 2026-12-04

### Fixed

- **vision:** A device seeds its areas only after Drive has answered, and an untouched signed-out seed gives way to Drive's vision
- **reload:** The installed app reopens the week it left on a refresh
- **reload:** A refresh keeps the view when Start view is Vision or boot is interrupted

## [v2026.12.03] - 2026-12-03

### Fixed

- **view-slide:** Revealed nodes fade in again, driven by the slide's own loop with transitions off

## [v2026.12.01.1] - 2026-12-01

### Fixed

- **ci:** Install MCP server dependencies before tests

## [v2026.12.01] - 2026-12-01

### Added

- **map:** Centre-to-branch edges are twice as thick, tapering from the centre
- **vision:** Goals with a horizon can be marked Achieved, with a trophy, the date and an offer to add the next step
- **mcp:** Set_branch_color recolors a branch in place, keeping its id, as the color picker does
- **map:** Root edges leave the ring along the radius toward their branch
- **mcp:** Move_task moves a task with its subtree under another task or branch, as a drag does
- **mcp:** Dev copy installs its own checkout's server as zenit-week-dev and labels it (dev)
- **vision:** "This year" horizon uses calendar-bolt instead of calendar-exclamation
- **stats:** Neon halo under the root's wedges on the map and in Stats, shared with the Vision aurora
- **vision:** Neon aurora ring on the centre - branch colours by leaves x priority, arcs face their branches
- **onboarding:** Tips for dropped, folded, branch, comment and horizon badges; Vision gets its own clear-examples nudge; cs "tapni" over "klepni"
- **settings:** Agent rows use a switch instead of Block/Allow, full names, shorter status
- **mcp:** The app defines the tools - manifest frame, server registers it, per-site cache, baseline, list_changed; server 1.2.0
- **mcp:** Server version handshake - update states, one-time toast, agent update note, unknown_tool names the fix
- **mcp:** Agenda Done rows carry doneAt; agents read "what I finished" from the Done log, never roll-up parents
- **mcp:** Show_task brings the browser forward, opens the item's week or Vision, zooms in and pulses it
- **agenda:** Find in mindmap context item zooms the map to the task and pulses it
- **design-system:** Radius, type and z-index tokens, every colour on a token; guard check 7 switched on
- **design-system:** Sibling-first component table in CLAUDE.md and catalogue comment the guard test reads (R7)
- **design-system:** Guard test for component reuse (R1); Settings selects wear .dialog-field (R2)
- **settings:** Start view setting for a fresh start (default Vision), reload returns to the view it left; keep the Vision through import, Drive reset, week rollover and a reload mid-swap
- **onboarding:** Denser Vision examples with long-term goals, priority, collapse and let go
- **onboarding:** Vision example intentions tied to the playground week, first-open and horizon tips, Vision wording for tips and Quick add; fix Quick add branch move saving the Vision as a week
- **ai:** Phones and tablets show the AI tab, saying the agents need a computer
- **ai:** Per-agent access - a new agent is asked once (Allow / Block / Not now), and each agent can be blocked or allowed from Settings
- **ai:** Group connected agents by name, with a count on the badge
- **settings:** Help is its own item, last in the Settings menu under a divider; replaces the button in General
- **settings:** Portrait phones open Settings as a list you tap into; landscape and desktop keep the sidebar
- **quick-add:** Tap a row's branch dot to move the task to another branch
- **ui:** On short screens a tap on empty map hides all bars and the next tap brings them back, with a one-time hint
- **ui:** Short screens get a navigation rail - view tabs and the level row as left-edge columns, undo/redo stacked in the corner, a 44px toolbar and panels inset beside the rail
- **pwa:** Development copies wear amber - "Zenit Week DEV" name and icons, DEV tab title and toolbar pill, fullscreen display; one shared production-host check
- **ui:** Toasts lead with an icon - info-circle for the user's own actions, sparkles for AI agent actions, which replaces the "Agent:" prefix
- **vision:** Focus branch collapses the other branches as well as dimming them, with a Focus cell in the level row to end it
- **vision:** Horizon as a badge icon per horizon instead of label text, same icons in menus and filter
- **vision:** Horizon filter (This year, In a few years, Someday, No horizon) with hotkeys 1-4 and the day filter's menu
- **vision:** Rocks/Pebbles/Sand on the Vision, one nesting level per step, with the tab caret
- **vision:** Rename_branch and delete_branch MCP tools for weeks and the Vision
- **vision:** Help section for the Vision, i18n complete in en and cs
- **vision:** Agent surface - zenit://vision, open_vision, set_horizon, not_in_view, Vision rules on the node tools, vision-saved events; mcp server and docs
- **vision:** Desktop reading pane - selected node's comment read-only, Edit opens the editor, links ask first, fit leaves room for it
- **vision:** Map - horizon annotation, collapse with count badge, focus branch with dimming and Esc, empty-state hint
- **vision:** Vision writes - week-only functions inert, literal labels, Let go / Take back with toasts and U, horizon, vision context menu
- **vision:** Own undo pair - vision snapshots and restore, active pair in takeSnapshot/undo/redo/rollback/buttons, week undo no longer deletes vision colours
- **vision:** Vision view - first toggle, V hotkey with view level moved to W, week bar and day filter inert, Esc and reload restore, ringless centre
- **vision:** Record in view - mapRecord, saveMapRecord at all 28 sites, week writers guarded, record swap in switchView, seed after Drive answers
- **vision:** Vision record - IDB store, validator, Drive file and change-feed routing, peer-tab signal, export/import/reset coverage

### Changed

- **map:** Add, cancel and move drops patch the map instead of rebuilding it; wheel zooms 12% per notch with easing
- **map:** Typing repositions the map instead of rebuilding it, and Enter rebuilds once instead of twice
- **design-system:** Rename .dialog-field to .field; check 6 matches whole-word control names, catalogue exempt
- **design-system:** Rename .help-close-btn to .icon-btn
- **design-system:** Rename .agenda-tab to .tab
- **design-system:** Rename .theme-toggle* to .switch*
- **design-system:** Rename .agenda-action-btn to .btn
- **design-system:** One .menu surface, panel X as .help-close-btn, .dialog-field.bare, week picker on .dialog-shell, uiButton/uiPill builders with a creation ceiling
- **views:** View tabs built from one VIEW_TABS list; a press stays lit until its view is applied, so the Vision tab no longer blinks
- **vision:** Remove the empty-Vision welcome box

### Fixed

- **map:** A view the user zoomed or panned is never refitted by a window resize or a sync
- **map:** A sync merge refits the view only when the merge itself resized the map, so an arriving change no longer resets the user's zoom
- **transfer:** Transfer Unfinished keeps an occurrence's series and skips a series the week already holds
- **schedule:** A carried occurrence stands in for its week's own date, and deleting a series removes its copies dated in other weeks
- **map:** Root edges keep their width through the bend, thinning steadily toward the branch
- **stats:** The empty cumulative flow uses the shared empty-state block with an icon and a hint
- **map:** Node badges draw with round line caps so the ? and ! dots render
- **vision:** Centre name readable on the dark plate
- **vision:** Root's + branch buttons sit on the plate's edge, not the absent ring's
- **settings:** Claude Code add command is a no-op when already registered (Mac/Linux), no "already exists" error
- **mcp:** A paired tab's manifest no longer crashes the server; process-level test
- **settings:** Agents behind but working show orange, not red or green
- **settings:** Import and Export close Settings when done (a failed import stays open on its error)
- **ui:** Form controls inherit the app font (buttons rendered in Arial)
- **claude:** Design-system hook runs only for zenit-week.html in this repo's worktrees
- **i18n:** No English flash on reload - hide static text until translated and translate before the IndexedDB boot
- **i18n:** Czech agent toasts in neutral form, one term for focus (Zaměření), drop 9 unused keys
- **help:** Help and tips name four views and the Vision feature, neutral levels text, backup includes the Vision, logo and horizon filter described fully
- **help:** Vision help lists the week-only keys that do nothing there; remaining Czech strings in tykání
- **help:** Vision help drops the removed reading pane, describes focus exits and the horizon badge and filter; Czech in tykání
- **ai:** Pairing line reads "Paired on {date}", styled as a hint like the rest of the tab
- **ai:** Pairing line moves under Status and names its scope - all agents paired, Unpair all
- **resize:** Refit the map at once on rotation, and again only if the viewport settles differently
- **views:** Highlight the view tab on press, not after the view paints
- **agenda:** Day-leaf rows show and edit their task's comment
- **ui:** On short screens the toast rests at the bottom edge instead of above the tab bar that moved into the rail
- **map:** Comment badge scales with node priority like the other node icons
- **map:** Node icons flank the label block centred on the bubble, with edge-icon and icon-text gaps equal
- **vision:** F and the logo end a branch focus and fit the whole map
- **vision:** Switching between Vision and Mindmap closes the level row
- **map:** Size node boxes from SVG text layout so long labels never overflow
- **vision:** Reload on the Vision paints the Vision first, no Mindmap flash
- **vision:** Root lines reach the plate; reading pane removed, comments use the standard editor

## [v2026.11.08.1] - 2026-11-08

### Added

- **reschedule:** A week number moves the task to that week on Any day
- **settings:** Connect an agent offers Grok Build

### Fixed

- **reschedule:** The calendar no longer shows a focus ring on Thursday as if a day were chosen

## [v2026.11.08] - 2026-11-08

### Added

- **settings:** Connect an agent offers Codex, Gemini CLI and Devin Desktop in a new order, and names VS Code (Copilot)
- **settings:** Connect an agent is one app picker, with a note and button that follow the choice
- **settings:** The window follows the open tab's height, eased in 180ms, the new tab fades in, and no scrollbar flashes while it grows
- **account:** Merge sync and Settings into one top-right account button with a sync badge; Quick add alone bottom-right; root shows the done percentage
- **settings:** Tabbed Settings - sidebar window pinned above the gear on desktop, full-screen sheet with pinned segmented tabs on mobile; General / AI / Data / Development
- **release:** One release ships app, agent server and extension - npm run release raises the server version when it changed, the deploy builds the .mcpb, publishes to npm by trusted publishing before going live, and attaches the extension to every release
- **bridge:** Claude Desktop extension - mcp/manifest.json, npm run mcp:bundle (official mcpb pack), Download in the Settings guide, update hints by install path from a mismatch frame
- **bridge:** Production and dev side by side - origins add/remove/list replace --allow-origin, zenit://apps, app argument on every tool and resource, app and warning on every result, --open follows the last used pairing
- **bridge:** Pairing v2 - AI agents switch with explainer and connect guide, approve-in-app with a matching 6-digit code (ECDH + commitment), shared pairings.json, unpair in Settings and CLI, protocol 2; pair, rotate and the pasted code removed
- **bridge:** Several agent apps - servers take a free port in 47831-47838, page connects to all and lists them, --port removed, exit when stdin closes, log listening only after bind
- **mcp:** Publishable zenit-week-mcp 1.0.0 npm package, npm run mcp:publish, README installs via npx -y zenit-week-mcp@1
- **landing-cs:** AI agent section and featureList in Czech
- **landing:** AI agent section with example prompt, three promises and setup link; featureList in structured data
- **mcp:** --allow-origin for a dev tunnel origin
- **bridge:** Settings pairing section, Help and privacy text, README setup
- **mcp:** Zenit-week-mcp server - stdio MCP, loopback WebSocket relay, origin and token checks, tab routing
- **bridge:** In-page agent bridge - handshake, call queue, tool dispatch, projection, loopback CSP

### Changed

- **quick-add:** Create tasks through the shared insertChildTask / applyLabelEdit / finishNewTask path
- **actions:** Snapshot-free shared bodies for status, priority, reusable, branch, comment, task create and agenda grouping

### Fixed

- **settings:** Switching language keeps the signed-in name and email in Account
- **settings:** The Dev tab speaks Czech too
- **settings:** Connect an agent opens web links in a new tab, so the app stays open
- **bridge:** The pair code comes back in the agent's reply, and "Connect an agent" stays visible in Settings
- **pull-refresh:** The pull-down reload works from the toolbar band while Settings is open; the browser's own pull-to-refresh is off
- **settings:** AI toggle no longer makes the window jump - height held while open, setup guide shown only after 1.5s of waiting
- **zoom:** Keep the slider thumb on the track when zoom sits outside the slider range
- **bridge:** Get_stats returns counts only - drop the raw leaves list (112 KB on a 230-task week)

## [v2026.11.07] - 2026-11-07

### Added

- **schedule:** An Inbox item can be sent to a date and returns to the tray
- **dialogs:** The committing button in every dialog wears a fill - blue, or red when destructive
- **reschedule:** Repeat Set becomes a wide filled button labelled with the action
- **reschedule:** A reusable task opens the calendar with a weekly repeat prefilled
- **reschedule:** Repeat rows under the calendar replace the Set-a-date dialog
- **reschedule:** One Reschedule opens the app calendar; drop Previous/Next week items and native date inputs
- **menu:** Any on a day leaf moves it to the adjacent week as its own undated task, refused when one exists

### Changed

- **days:** A task's days are always day leaves with derived ids, a lone leaf shown inline; repair mixed form after merge

### Fixed

- **dialogs:** Dark theme commit buttons use deeper fill tokens instead of the glaring link accents
- **transfer:** A day leaf moved to a week whose task counts repetitions lands beside it as its own task
- **days:** A task left with one day leaf collapses back to its inline day, on Delete, Reschedule untick and week move
- **transfer:** A day leaf's parent copy drops the schedule link when the parent stays behind
- **transfer:** A day leaf without a day moves as Any
- **undo:** Undo and redo of a week move restore the destination nodes it changed, not only the ones it added
- **transfer:** A day leaf landing on a task with an inline day splits it into day leaves
- **transfer:** A day leaf moved to another week joins its siblings in Mon-Sun order
- **transfer:** A day leaf's parent copy keeps its reusable flag
- **transfer:** A moved task re-derives its destination parents' done/dropped status
- **transfer:** Moving a parent's last day leaf carries the whole task, reusable and done included
- **menu:** A day leaf's week-move menu highlights only its own day
- **menu:** A day leaf moved to Next/Previous week offers weekdays, lands on the chosen day and never duplicates a day the destination holds

## [v2026.11.01] - 2026-11-01

### Added

- **menu:** Previous week moves a task back one week from future weeks, with day submenu, B hotkey and calendar icons
- **week-picker:** Add the adjacent week across the month edge when the open week is the grid's first or last row
- **menu:** Next week opens a day submenu - keep the day, pick a weekday or Any
- **theme:** Add System option that follows the OS theme live, and move existing devices to it once

### Fixed

- **transfer:** Give a bridging parent a fresh id when the destination week has it tombstoned, so a sync merge no longer deletes the moved task
- **agenda:** Rebuild the day strip when today changes, and keep retrying a date check refused by an open editor

## [v2026.10.18] - 2026-10-18

### Fixed

- **theme:** Apply every theme change through applyTheme so Drive sync, undo and import update the status bar
- **security:** Narrow avatar and Drive CSP hosts, gate the Umami relay to same-origin with a size cap, and use own-property language checks
- **security:** Replace third-party analytics scripts in the app with a built-in first-party Umami sender
- **auth:** Restart sync after a kept declined check, pause the poll while unverified and load cached file ids
- **auth:** Fail closed on headerless token requests, compare full origin, record unknown identity before seeding and cap the identity check
- **data:** Drop nodes with malformed ids on load and import and escape node ids in selectors
- **auth:** Reject cross-site and non-JSON token requests and confirm silent Google account changes before syncing

## [v2026.10.17] - 2026-10-17

### Added

- **sync:** Turn the sync menu into a captioned popup dialog
- **sync:** Show sync status and a one-line issue tip in the sync menu
- **week:** Clear the Week asks blank canvas or playground, from every entry point

### Changed

- **css:** Read badge colours from the accent tokens instead of duplicate badge tokens
- **settings:** Close the settings dropdown through its one helper
- **storage:** Share database deletion and key wiping between reset and sign-out
- **svg:** Build text and title elements through svgText
- **stats:** Drop the private SVG element builder in favour of svgEl
- **agenda:** Build the day-strip tabs through one helper
- **map:** Share the node drag visual teardown between drop and cancel
- **status:** Route setStatus done/dropped writes through shared outcome helpers
- **map:** Draw node status badges through one helper and an ordered icon list
- **css:** Share one base rule between the view tabs and the dialog close buttons
- **css:** Group the popover, count-pill and toolbar-popup surface clones
- **stats:** Share the weighted bucket split, priority weight and legend item builder
- **map:** Share node bounds, default-zoom marker and wheel zoom helpers
- **storage:** Route IndexedDB reads and writes through two shared helpers
- **children:** Build, remove and sort managed child tasks through shared helpers
- **css:** Share one glass surface rule between the floating bars and pills
- **menus:** Build context-menu rows and separators through shared helpers
- **css:** Share one scrim rule between the panel and quick-add backdrops
- **agenda:** Share drop marker, reorder commit and edge auto-scroll between touch and mouse drag
- **transfer:** Share one engine between Transfer Unfinished and Transfer Reusable
- **sync:** Route all Drive multipart uploads through one retrying helper
- **multitab:** Remove the unreachable IndexedDB blocked overlay

### Fixed

- **agenda:** Give the reduce-effects backdrop a defined overlay token so weak devices still dim the map
- **sync:** Forget a stale colours file id on 404 instead of throwing on an undefined name

## [v2026.10.13] - 2026-10-13

### Fixed

- **map:** Keep zoom on height-only resizes on touch devices (keyboard, address bar)
- **baseline:** Lift Set Effort Baseline and colour picker above Agenda/Stats/Help panels

## [v2026.10.12] - 2026-10-12

### Added

- **later:** Brief row dates (Mo, Nov 23 / Po 23. 11.) and full English month captions
- **later:** Cap repeats at 12 weeks/12 dates, always list an entry's first date, mark continuing series

### Fixed

- **schedule:** Carry comment and reusable through Send to the Future; edit an entry's comment from Later

## [v2026.10.11] - 2026-10-11

### Fixed

- **landing:** Restore Betterstack verification token lost in homepage redesign

## [v2026.10.10.1] - 2026-10-10

### Changed

- **readme:** Add author section and align package metadata with the website
- Replace every em dash with a hyphen and add a test that keeps them out
- **cs:** Address the user informally (tykání) across the app, like the landing page

### Security

- **landing:** Apply the strict CSP to / and /cs/, which the route patterns missed

## [v2026.10.10] - 2026-10-10

### Added

- **onboarding:** Refresh playground seed and ship bilingual seed comments

### Changed

- **privacy:** Mention the Umami relay function in the privacy policy and README
- **landing:** Give the Czech landing page its own hero image in Czech
- **landing:** Regenerate the hero image and screenshots with the new week picker and day strip
- **week-picker:** Grey regular label like #sync-btn, only the week number bold
- **week-picker:** Keep the fold 300px wide and centred on phones instead of spanning the viewport
- **panels:** Give the caption bar the top bar's frosted glass blur
- **dropdowns:** Make the week picker, dropdowns and dialogs fully opaque
- **week-picker:** Use square-rounded arrow icons for month navigation
- **onboarding:** Shorten the Addy Osmani sample task and regenerate the hero image
- **landing:** Regenerate the hero image and screenshots with the icon spacing fixed
- **assets:** Remove the May 2026 week export the screenshots no longer read
- **landing:** Take the hero image and screenshots from the playground seed
- **landing:** Regenerate the hero image and screenshots from the current app
- **og:** Ship the share images as JPEG, about 150 KB instead of 550 KB
- **og:** Match the share images to the new landing page
- **landing:** Ship the redesigned English homepage from the draft
- **landing:** Bold only the key words in the author text of both homepages
- **landing:** Replace the author photo with the retouched one from the Transformation Summit slides
- **landing:** Link the author name to petrburian.com and add the author URL to the structured data
- **landing:** Turn the English features section into the user problems it solves
- **landing:** Turn the Czech features section into the user problems it solves
- **landing:** Shorten the Czech ritual heading to two lines like the English draft
- **landing:** Link Flashscore in the author section of both homepages
- **landing:** Center the desktop "Ty"/"You" label in the mind map sphere
- **landing:** Break the Czech hero lead into two lines like the English draft
- **landing:** Draft the English homepage from the redesigned Czech one
- **landing:** Ship the redesigned Czech homepage from the draft
- **landing:** Export the hero as WebP from npm run hero:svg and show it above the fold in the Czech homepage draft
- **landing:** Work the online weekly planner keywords into the Czech homepage draft title, description and text
- **landing:** Replace the author links in the Czech homepage draft with GitHub, LinkedIn and web icon buttons
- **landing:** Shorten the author story in the Czech homepage draft, left-align it beside the photo and bold the key facts
- **landing:** Color every feature icon in the Czech homepage draft with the logo gradient
- **landing:** Shorten the three solution cards of the Czech homepage draft to two lines
- **landing:** Give the features section of the Czech homepage draft the grey background so sections alternate
- **landing:** Tighten the vertical spacing between sections of the Czech homepage draft
- **landing:** Restyle the closing ritual heading and drop the "not another" lines in the Czech homepage draft
- **landing:** Reword the mobile feature card of the Czech homepage draft around quick add
- **landing:** Shorten the feature card texts of the Czech homepage draft to two lines on phones
- **landing:** Replace the branch colors card with a stats card in the Czech homepage draft
- **landing:** Keep the Zenit Week name on one line in the Czech homepage draft
- **landing:** Show the jars right under the sand heading in the Czech homepage draft
- **landing:** Add a portrait glass mind map for phones and a "Ty" label in the center of the Czech homepage draft
- **landing:** Use the light gradient heading style for every section of the Czech homepage draft
- **landing:** Restyle the problem section of the Czech homepage draft with lighter headings and smaller punch lines
- **landing:** Color the key word of the Czech homepage draft problem question with the logo gradient
- **landing:** Replace the question bubbles in the Czech homepage draft with a glass mind map render and sharper questions
- **landing:** Replace the drawn jars in the Czech homepage draft with a 3D illustration and plain-language captions
- **landing:** Underline section headings in the Czech homepage draft with the logo gradient
- **landing:** Color the key word of the Czech homepage draft headline with the logo gradient
- **landing:** Move the GitHub button from the hero to the author section of the Czech homepage draft
- **landing:** Switch the Czech homepage draft to informal address and gender-neutral wording
- **landing:** Shorten the Czech homepage draft title and refresh its meta and share descriptions
- **landing:** Make the ritual section of the Czech homepage draft day-neutral with a clearer call to action
- **landing:** Rewrite the feature cards in the Czech homepage draft in natural Czech
- **landing:** Add an author section to the Czech homepage draft with Petr's story behind Zenit Week
- **landing:** Draft the Czech homepage hero with the product name, the real problem and the app screenshot up top

### Fixed

- **analytics:** Pass the visitor's IP to Umami so locations stop showing Vercel's Frankfurt
- **view-toggle:** Drop the colour transition so the active fill swaps in one frame instead of overlapping
- **agenda:** Align the list top with the day strip so the sticky heading neither gaps nor jumps
- **agenda:** Tapping a row's badges or empty space expands it instead of clearing focus
- **map:** Keep priority and badge icons clear of the label at every zoom level
- **sw:** Get past the ngrok free-tier warning on tunnel hosts only
- **landing:** Point the LinkedIn and MIT license links at their final URLs
- **map:** Show the node drag grip on touch screens only, so it no longer covers elements below a hovered node on desktop
- **landing:** Add a main landmark, a skip link and stronger text contrast to the Czech homepage draft
- **landing:** Fix jar captions, the GitHub button and heading wraps on phones in the Czech homepage draft
- **map:** Fit the mindmap between the top bar and the bottom buttons, with the toolbar's own inset as vertical margin
- **map:** Set the root's + branch buttons on the pie's actual edge at 3 and 9 o'clock
- **map:** Keep the root's pie percentages off the + branch buttons, at the same gap they keep from the chart's edges
- **update:** Throttle the foreground version probe to 30 s, not 5 min - a phone opened just before a deploy ignored every return for five minutes

## [v2026.10.09] - 2026-10-09

### Added

- **map:** Photo on the root as a concave dish - white top-left lip, inner shade and far-side glow
- **map:** Root infographic - rank-sized shadowed wedges under a levitating plate with borderless translucent rim, fitted labels, full-size empty-week track
- **map:** Infographic center node - 1.25× root, 30% smaller avatar, wedges casting shadows with % labels, glass collar, no outer rim

### Changed

- **stats:** Share the root's pie infographic with the Stats view, X% Done on its plate

### Fixed

- **stats:** Legend on its own full-width row on phones - three rows instead of six
- **map:** Paint nodes top-down under auto layout so comment badges stay visible
- **map:** Paint nodes by last move and raise hovered/focused node above overlapping neighbours
- **comments:** Colour comment badges from their node's branch and state; stop node repaint inking the badge icon

## [v2026.10.08.1] - 2026-10-08

### Added

- **analytics:** Add cookieless Umami Cloud analytics via first-party proxy with three derived app events

### Changed

- **privacy:** Say we count anonymous visits instead of "nothing tracks you"

## [v2026.10.08] - 2026-10-08

### Added

- **view-levels:** V walks Sand → Rocks → Pebbles, one level deeper per repeat, ending on Sand

### Fixed

- **view-levels:** Switch the lit level button instantly; the cross-fade blanked its label mid-way
- **update:** Never ignore a stale-shell report, refresh SW cache before reload, check while app is in foreground

## [v2026.10.07.1] - 2026-10-07

### Fixed

- **logo:** Clicking the logo fits the map to the view again instead of reloading

## [v2026.10.07] - 2026-10-07

### Added

- **seo:** Put "weekly planner" / "plánovač týdne" in page titles, add app meta description
- **quick-add:** Receipt rows echo the entry as typed - Nx and day selectors kept, no n/total pill
- **transfer:** With Auto layout on, transferred day selectors arrive Mo–Su and quantifiers 1..N
- **quick-add:** Added entry rows show their node's colours, status icons and counter
- **quick-add:** Context menu, swipe and double-click rename on added entry rows

### Fixed

- **agenda:** Long labels truncate instead of running under badges; comment bubble is icon-only on mobile
- **quick-add:** Undo brings a deleted row back and repaints undone statuses
- **quick-add:** Row dot keeps the branch colour whatever the status

## [v2026.09.30] - 2026-09-30

### Added

- **comments:** Keep headings, lists and checklists when pasting from Docs and other apps
- **comments:** On touch, a tap on a link asks to open it instead of raising the keyboard
- **comments:** Reopen the comment after a pull refresh; open for writing only when empty
- **comments:** Float the counter and formatting bar over the text
- **comments:** Place the character counter above the formatting bar
- **comments:** Checkbox icon for the checklist button
- **comments:** Add numbered lists with a list-numbers button
- **comments:** List icon for bullets and accept "* " as a bullet marker
- **comments:** Heading button uses the text-caption icon and leads the formatting bar
- **comments:** Fold the formatting bar behind an Aa toggle with a slide-out animation
- **comments:** Move formatting bar to the bottom-right corner, phone shows it only with the keyboard up
- **map:** Show comments as a corner badge with checklist count on map nodes
- **comments:** Cache the editor bundle offline and prefetch it when idle
- **comments:** Add phone formatting toolbar to the comment editor
- **comments:** Add bold, italic and safe links with filtered paste to the comment editor
- **comments:** Add headings, bullets and tickable checklists to the comment editor
- **comments:** Add comment grammar tokenizer and Agenda preview with checklist count
- **comments:** Lazy-load ProseMirror plain-text editor with textarea fallback

### Changed

- **comments:** One way to open a comment link - the confirm dialog, from every entry point
- **reload:** One reload path for the browser, logo, pull-down and update reload
- **panels:** Share one pinned-caption behaviour for Help and Comment on phones

### Fixed

- **sync:** Show syncing in the OK green, not the warning yellow
- **comments:** Paste Google Docs Title as a heading and keep a pasted heading's type mid-line
- **comments:** An untouched open comment never overwrites a newer synced one, and follows it
- **panels:** Stop the caption pin flickering at the bottom of a comment
- **comments:** Drop the caret when the phone keyboard is dismissed
- **comments:** Show over-length as a yellow heads-up, the limit is only a recommendation
- **comments:** Fit the comment panel to the area above the phone keyboard
- **license:** Generate third-party notices for the editor bundle into LICENSE
- **comments:** Keep untouched comments byte-identical and harden the Markdown bridge from review

## [v2026.09.29] - 2026-09-29

### Fixed

- **comments:** Autosave comment draft while typing and when the page is hidden

## [v2026.09.21.2] - 2026-09-21

### Added

- **map:** Re-fit the mindmap when a sync changes how big the week is
- **sync:** Rebuild the signed-in Drive menu and ask the data question in both sign-outs

### Changed

- **sync:** Poll Drive's change feed instead of one request per watched file
- **auth:** Drop "Sign out of all devices" - revoke cannot reach another device
- **sync:** Stop each edit costing two pull-merge round trips

### Fixed

- **sync:** Name the reason a silent refresh dropped the session
- **sync:** Stop the cloud badge claiming a session nothing has checked
- **auth:** Sign out this device only, add sign out of all devices

## [v2026.09.21.1] - 2026-09-21

### Added

- **debug:** Audit merge orphaning and tombstone-less repair drops

### Fixed

- **filter:** Let the day filter see ticks pinned to a weekday
- **map:** Keep the mindmap hidden until it has been positioned once
- **render:** Give weekData a valid shape before the first week loads
- **debug:** Report merge orphans only after the children repair
- **hotkeys:** Don't act on the hovered node while the user is typing
- **sync:** Expire the import-pending flag per week against Drive's savedAt

## [v2026.09.21] - 2026-09-21

### Added

- **debug:** Audit log for deletes, tombstones, undo restores and merge losses

### Fixed

- **sw:** Keep the shell refreshable behind a tunnel interstitial
- **days:** Keep dropped state when rescheduling a day-child

## [v2026.09.15] - 2026-09-15

### Added

- **help:** Close Help when the logo resets the view
- **agenda:** Scroll the list back to the top when the logo resets the view
- **mindmap:** Reset filters and close the level row when the logo refits the map

### Fixed

- **sync:** Release editor, drag and atomic-op holds on hide, and park uploads at teardown
- **sync:** Mark a remote revision seen only when its merge actually landed
- **sync:** Resolve duplicate Drive week files to one deterministic survivor
- **sync:** Restamp only the nodes an undo actually changes
- **mindmap:** Stop a touch pan from the root flattening every node offset
- **sync:** Stamp layout changes with _posTs so a drag cannot promote stale content
- **mindmap:** Stop a long-press on the root from opening Stats behind its menu
- **stats:** Keep the logo on Stats and reset it instead of leaving to the mindmap

## [v2026.09.13] - 2026-09-13

### Added

- **mobile:** Pull to refresh from the toolbar, in every view
- **week-picker:** One toolbar week control with a calendar fold for every view
- **agenda:** Date the day tabs when the week is not the current one
- **agenda:** Name the week and offer the way back when off the current one

### Changed

- **mindmap:** Defer the day-filter hotkey like its two menu call sites
- **mindmap:** Only rebuild the map on return if it fell behind
- **mindmap:** Cut redundant layout passes and defer the editor-open reflow
- **empty-states:** One shared empty block for Stats and every Agenda tab

### Fixed

- **mindmap:** Recolour the "+" button when a task changes done state
- **mindmap:** Restore the branch gradient when a task is taken out of done
- **ptr:** Make pull to refresh a real document reload, not a data re-pull
- **stats:** Centre the empty-week state instead of splitting it across the donut row
- **sw:** Never cache a document that came from somewhere else
- **sw:** Bump the shell cache to zw-shell-v3
- **week-picker:** Balance the phone toolbar by cropping the compact logo
- **agenda:** Drop the today dot outside the current week
- **agenda:** Hide Overdue outside the current week

## [v2026.09.06] - 2026-09-06

### Added

- **schedule:** Deleting an occurrence asks this one or the series
- **agenda:** Tap expands the path, double tap renames
- **schedule:** Send a task to a date with its subtree and ancestor path
- **mindmap:** Dash the edge into a dropped node, taper intact
- **schedule:** Deliver a dated task at once and refuse dates already past
- **agenda:** Stick section headers while their group scrolls
- **agenda:** Give Later rows the same swipe gestures as task rows
- **schedule:** Give Later rows a context menu that acts on the entry
- **schedule:** Sync the schedule as its own Drive file
- **schedule:** Delete one occurrence or the whole series
- **schedule:** Add the Later tab and the L hotkey
- **schedule:** Sweep missed occurrences into the current week
- **schedule:** Send a task to a date instead of a week
- **schedule:** Materialise due occurrences when a week opens
- **schedule:** Add schedule store with repair and deterministic occurrence ids
- **schedule:** Add pure occurrence math for repeating entries
- **delete:** Confirm task deletes and offer Drop as the alternative
- **agenda:** Add a Dropped group with swipe-right to undrop
- **stats:** Add a dropped band, headline row and legend entries
- **status:** Keep dropped tasks out of transfers, overdue and any-day
- **status:** Render dropped nodes and add X hotkey plus menu entry
- **status:** Add dropped state to setStatus, cascade and roll-up
- **quiet-refresh:** Show the update banner when the reload stays blocked
- **quiet-refresh:** Add the update-ready banner (markup only)

### Changed

- **schedule:** Send a dated task as its leaves, one entry each
- **delete:** Delete without asking - Drop is already its own choice
- **dialogs:** Give every dialog one caption, field and button vocabulary
- **agenda:** Share one inline rename between task rows and entries
- **schedule:** Show dates in each language's own convention
- **schedule:** Tighten the Set a date dialog
- **schedule:** Move Send to date into the reschedule submenu as Date

### Fixed

- **storage:** Cover the schedule in export, import, reset and force-push
- **schedule:** Skip the delete dialog when the entry has one occurrence
- **later:** Keep an occurrence listed after its week is opened
- **agenda:** Close context menu on row clicks that stop propagation
- **schedule:** Stop burying the shared path id when a send is undone
- **schedule:** Reverse planted occurrences when a send is undone
- **schedule:** Treat a date inside this week as the weekday selector
- **schedule:** Give an occurrence its day as a label tag, not a day child
- **schedule:** Strip weekday tags from schedule entry paths
- **agenda:** Give Later rows the same label logic as a day row
- **mindmap:** Flatten staggered zigzag edges across the near column
- **mindmap:** Give zigzag blocks the same 12px node gap as every other column
- **mindmap:** Stop staggered leaf edges grazing the discs they pass
- **coachmark:** Stop the tip walking 8px at a time after a rotation
- **schedule:** Stop resetting the end-date field while it is typed into
- **schedule:** Refuse an end date before the anchor
- **schedule:** Strip weekday tags from schedule entry labels
- **agenda:** Match sticky section captions to the row background on mobile
- **next-week:** Place moved tasks by their previous-week position, not send order
- **playground:** Relabel untouched seed tasks when the language switches
- **ui:** Let the toast use the whole viewport width
- **esc:** Walk one ordered dismiss registry instead of an if-chain
- **status:** Let done fully clear a drop, on screen and on a counter
- **settings:** Stop the dev-only block rendering on production
- **quiet-refresh:** Retry a deferred reload instead of dropping it

## [v2026.08.21] - 2026-08-21

### Added

- **perf:** Trace the sign-in and import flows end to end
- **onboarding:** Keep the tour state across a wipe and across devices
- **week:** Model a new week on the last week the user shaped
- **week:** Give a fresh week the playground's branches
- **onboarding:** Seed the playground week in the user's language
- **dev:** In-app perf probe - phase marks, frame gaps and LoAF, on device
- **mindmap:** Keep the view-level row open while it names an active filter
- **mindmap:** Drop the day-filter chip; the row shows the filter
- **onboarding:** Gate the first touch on node tips too
- **onboarding:** Spend the first touch on the tip, not the control
- **onboarding:** Rework the detail-levels coachmark and teach its hotkey
- **onboarding:** Teach the view hotkeys in the views coachmark
- **onboarding:** Teach touch gestures where the quick-keys tip taught keys
- **onboarding:** Drop coachmark key rows on touch devices
- **onboarding:** Teach dragging and reparenting on the centre node
- **onboarding:** Teach sign-in on the sync button
- **onboarding:** Teach week navigation on the week bar
- **onboarding:** Teach quick add on the + button
- **onboarding:** Seed an inbox task and teach what parked captures are
- **onboarding:** Split the day-filter tip off the levels tip, ring only the level buttons
- **onboarding:** Split the detail-levels tip onto the level bar, off the views tip
- **onboarding:** Add the undo/redo tip on the undo bar, with OS-correct key labels
- **onboarding:** Give every tip a bold caption above its description
- **onboarding:** Add the priority hint, taught on hover of a high or critical task
- **onboarding:** Add the done hint, taught on hover as no. 6
- **onboarding:** Teach hints on hover per node kind, add the unplanned hint
- **onboarding:** Animate the coachmark in - ring pulse, bubble grows from its arrow
- **dev:** Add a host-gated "Reset to first visit" switch in Settings
- **onboarding:** Add "Replay tips" button in Settings (PB4)
- **onboarding:** Views coachmark on first hover of view bars (PB3)
- **onboarding:** Coachmark engine + hover-keys tip + Show tips toggle (PB1)
- **onboarding:** Gentle one-time nudge to clear example tasks (S4)
- **onboarding:** Add "Clear example tasks" cleanup in Help (S3)
- **onboarding:** Drop _demo flag when a seed node is touched (S2)
- **onboarding:** Seed an example playground week on first run (S1)

### Changed

- **coachmark:** Stop forcing layout every frame to track a still bubble
- **view-slide:** Stop fading revealed nodes - it promoted 400 layers
- **sync:** Put the week on screen ahead of everything else on sign-in
- **onboarding:** Restack the cleanup nudge and widen it on phones
- **reveal-pan:** Start the mobile pan with the keyboard, and never restart it
- **cs:** Call the unscheduled day filter "Bez termínu"
- **onboarding:** Rework the sign-in coachmark in both locales
- **onboarding:** Tighten the week-nav coachmark in both locales
- **onboarding:** Tighten the undo coachmark in both locales
- **onboarding:** Tighten the inbox coachmark in both locales
- **onboarding:** Tighten the priority coachmark in both locales
- **onboarding:** Tighten the days coachmark in both locales
- **onboarding:** Tighten the counter coachmark in both locales
- **onboarding:** Tighten the unplanned coachmark in both locales
- **onboarding:** Order hints by an explicit priority field, state before syntax
- **input:** Defer the two remaining day-filter clears, and guard the whole class
- **view-switch:** Run the switch from a fresh task, not inside the click handler
- **view-switch:** Repack the existing SVG instead of rebuilding it
- **view-slide:** Stop re-anchoring edge gradients on every tween frame
- **view-slide:** Hand the appear-fade to CSS instead of writing opacity per frame
- **center:** Shrink avatar to r96 and widen the completion ring to 24

### Fixed

- **quick-add:** Keep the filter row from floating over the panel
- **sync:** Keep onboarding state through a reset-token resync
- **onboarding:** Count a tip as seen once it has been read
- **sync:** Strip playground scaffolding from both sides of a merge
- **sync:** Keep the playground out of an existing Drive account
- **onboarding:** Count only real tasks toward the cleanup nudge
- **onboarding:** Show a node tip only after the reveal pan settles
- **mindmap:** Make adding and re-dating work under a day filter
- **mindmap:** No add button where the view level would hide the child
- **onboarding:** Dismissing a tip no longer closes what opened it
- **onboarding:** Paint the coachmark over the day-filter menu
- **onboarding:** Drop the native tooltips that fought the coachmarks
- **onboarding:** Drop the native tooltips the coachmarks now replace
- **onboarding:** Drop the duplicated D and U rows from the hover-keys tip
- **onboarding:** Use "Kliky 50 2x" in the Czech counter tip
- **onboarding:** Rewrite the counter and days tips for hover, not for the commit that made them
- **onboarding:** Mention Stats in the views coachmark, in both languages
- **onboarding:** Coachmark follows its node; days hint covers single-day tokens (PB2)
- **mindmap:** Draw filled discs as polygons to dodge a Chrome rasterisation bug

## [v2026.08.17] - 2026-08-17

### Added

- **hotkeys:** Add keyboard focus ring and document every shortcut
- **center:** Circular root with the user's avatar and a completion ring
- **week-bar:** Navigate weeks from a fixed bar, move the day-filter chip down
- **center:** Derive root name and ring geometry helpers
- **layout:** Widen vertical node spacing 25% on mobile
- **i18n:** Render day abbreviations in the active language
- **view:** Expose view levels on mobile via the Mindmap tab
- **view:** Shift Rocks/Pebbles one level deeper
- **mindmap:** Day filter prunes instead of dimming
- **quick-add:** Open the quick-add panel with the Q hotkey
- **mindmap:** Open comment dialog on comment icon click
- **offline:** Cache the Google profile photo in the service worker
- **offline:** Refresh the cached shell on a periodic background sync
- **offline:** Replace the plain-text 503 with a localized offline page
- **offline:** Precache the manifest icons in the service worker
- **sync:** Drain offline uploads from the service worker
- **offline:** Cache the landing and legal pages alongside the app shell
- **storage:** Request persistent storage for the shell cache and week data
- **offline:** Serve the app shell from a service worker cache

### Changed

- **week-nav:** Refit the mindmap view when the week changes
- **week-bar:** Split its buttons with the toolbar's 1px vertical rules
- **sync:** Replace toolbar avatar with a state-bearing cloud glyph
- **center:** Paint the root ring as the Stats donut's four-band split
- **center:** Thin the root's dark bands to a third, from 7.5 to 2.5
- **center:** Scale the root 1.25x so the avatar and completion ring read larger
- **week-bar:** Use Tabler menu-2 for the week-actions trigger
- **center:** Root node is the user, not the week
- **view-toggle:** Order tabs Mindmap, Agenda, Stats
- **view-levels:** Collapse the view-level row on desktop too
- **panels:** Delete legacy per-panel window chrome
- **panels:** Unify panel window chrome behind .app-panel
- **filter:** Drop the day-filter toast in favour of the chip
- **mindmap:** Share the today-dot label between both day menus
- **mindmap:** Drop the abbreviation column from the day-filter menu
- **mindmap:** Collapse the day rail into one button with a day menu
- **offline:** Consume the navigation preload in the service worker
- **quiet-refresh:** Collapse the duplicate version probes into one throttled check

### Fixed

- **transfer:** Clear unplanned flag on nodes moved to next week
- **center:** Give the root's + buttons a hit collar and a click slop for Stats
- **avatar:** Request profile photos at s320 so the monogram stops looking blurred
- **view-bar:** Let hover paint on inactive view-toggle tabs
- **week-bar:** Centre the label and match the actions icon to the arrows
- **help:** Dismiss help panel when switching views
- **views:** Persist stats section across refresh
- **panels:** Close 1px gap under toolbar in agenda and stats
- **filter:** Keep the day-filter chip inside narrow viewports
- **mindmap:** Build zigzag metrics from the filtered child set
- **mindmap:** Hold edit-teardown render until the pointer gesture ends
- **week:** Roll over the displayed week at midnight
- **analytics:** Skip Insights when offline or under Data Saver
- **sync:** Skip the avatar photo request when there is no link
- **quiet-refresh:** Honour Data Saver before refetching the document
- **quiet-refresh:** Defer the reload when the link can't carry the document
- **net:** Skip probe, poll and upload while the device has no link
- **net:** Give every network request an abort deadline

## [v2026.07.30] - 2026-07-30

### Added

- **stats:** Add 8- and 12-week ranges to the cumulative flow chart
- **layout:** Pack inbox items into a grid tray instead of a tall column
- **quick-add:** Preselect first branch when none saved
- **quick-add:** Keep panel open after submit with in-panel receipt and close button
- Support day-range interval syntax "(mo-we)" for scheduling
- Experimental Drive Changes API poll behind a flag (off by default)

### Fixed

- **stats:** Size cumulative flow axis labels to ~12.5px at any width
- **i18n:** Translate placeholders in applyTranslations
- **quick-add:** Order receipt strip FIFO, oldest first
- Keep Drive session on aborted or transient token refresh
- Keep stored branch colors; validate the synced colors file
- Cascade branch to descendants when rebinding a subtree across branches
- Repair remote reset, log silent GC, unconditional pre-push pull, poll discovery
- Undo reverses a transfer's own nodes instead of rewriting the next week
- Keep queued uploads, honour the import flag, and stop undo deleting peer work
- Serialize week-record writes and reconcile local-only weeks from IDB
- Propagate done/unplanned status up to branch nodes
- Sync branch left/right side across devices (refresh BRANCH_CONFIG on merge)
- Stop Drive poll re-downloading colors file with legacy-scheme contentHash

### Security

- Serve strict hashed CSP headers for landing pages
- Drop gapi client for plain fetch, close CSP to self + hashes
- Sunset the revoke_legacy relay on 2026-11-01
- Match localhost exactly in token proxy Secure-cookie check
- Add frame-ancestors, nosniff, referrer, HSTS headers in vercel.json
- Replace CSP unsafe-inline with per-script sha256 hashes, drop vercel.live
- Drop localStorage refresh-token fallbacks, purge and revoke lingering copies on load

## [v2026.06.24.1] - 2026-06-24

### Fixed

- Stop Drive poll re-downloading files with legacy-scheme contentHash

## [v2026.06.24] - 2026-06-24

### Added

- Live mirror-flip branch when dragged across root centerline

### Fixed

- Base colors sync identity on content hash, not raw JSON
- Stop Drive sync ping-pong by hashing canonical content, not raw JSON

## [v2026.06.22.1] - 2026-06-22

### Fixed

- Solid Stats/Agenda panel content so mindmap no longer bleeds through (light theme)

## [v2026.06.22] - 2026-06-22

### Added

- Agenda remembers manual task order; priority only sorts unordered groups
- Add Stats segment to view pill (S hotkey), drop stats close button
- Mark current week with a blue dot under the CFD axis label
- Morph CFD between lenses on click (from previous shape, no first-render anim)
- Add Total/per-branch lens switcher to the 4-week CFD
- Drop ambiguous CFD delta chip; rely on the visual trend
- Add gradient week guides and 50-point horizontal gridlines to CFD
- Replace 4-week sparkline with stacked-area cumulative flow diagram
- Lay out top stats sections as three equal-width columns, center the middle
- Hide unplanned stats and legends when week has no unplanned tasks
- Collapse deep nodes in Rocks/Pebbles and slide nodes + edges together

### Changed

- Remove the top-of-mindmap mini-stats box and its dead code
- Make Stats a real peer view so toolbar controls work correctly
- Group stats legend by category, fix Czech CFD title + week axis prefix

### Fixed

- Block browser pinch-zoom app-wide; only mindmap zooms (touch-action floor on body)
- Reflow immediately when opening node editor so new item doesn't overlap siblings
- Keep full bottom navigation visible while Stats panel is open
- Shrink mobile donut to 120px so two-column stats fit on 360px phones
- Move follow-through legend below branch bars to match Plan vs Reality
- Refresh next-week snapshot cache on Drive/peer merge to prevent undo tombstoning live nodes

## [v2026.06.14] - 2026-06-14

### Added

- Poll Drive for current week ±1 so adjacent weeks stay fresh
- Accept Czech "hned" as a (now) magic day token alias
- **undo:** Keep undo/redo on the current week instead of jumping to the action week
- **stats:** Move The Week timeline into a vertical 3rd column of the hero row
- **stats:** Add desktop-only Mon→Sun week timeline (T9)
- **stats:** Focus management + i18n parity test, hardening pass (T8)
- **stats:** Mobile-lean responsive layout, hide timeline on phones (T7)
- **stats:** Friendly empty + positive (no-unplanned) states (T6)
- **stats:** Add Effort & Balance section, share baseline helpers (T5)
- **stats:** Branch-tinted follow-through bars with status shading (T4)
- **stats:** Build Plan-vs-Reality donut + headline metrics (T3)
- **stats:** Add Stats panel shell, open from summary box (T2)
- **stats:** Extract shared computeWeekStats() helper feeding summary box (T1)
- **multitab:** Subtle toast cue when another tab updates the current week (T7)
- **multitab:** Guard in-flight edits explicitly via hasEditingNode in applyRemoteMerge (T4)
- **multitab:** Reconcile peer week-saved via CRDT merge, reconverge sender (T3)
- **multitab:** Add per-tab id and week-saved broadcast on save (T2)
- **multitab:** Drop proactive single-tab lock, keep overlay as DB-upgrade failsafe (T1)
- **agenda:** Make comment badge colored and clickable to open dialog

### Fixed

- Anchor node drag in world space so it tracks cursor during mid-drag zoom/pan
- Read settings blob from IndexedDB in syncColorsToDrive so theme/lang/colors sync to Drive
- Re-sync grandparent done status when moving nested last-undone child to next week
- Keep stats hero columns side by side on wider translations
- Route "tomorrow"-tagged items added on Sunday to next week
- Remove stray NUL byte in _applySnapshot sentinel
- **loadWeek:** Initialize tombstones/crdtVersion on inherited new weeks
- **move:** Give next-week branch/ancestor shells clean state
- **undo:** Only force-push the next week when it actually changed
- **sync:** Refresh next-week cache on loadAndRender; don't tombstone branches
- **sync:** Stop transfer/undo from duplicating & resurrecting nodes across weeks
- **stats:** No focus ring left on summary box after mouse-open + ESC close
- **stats:** Top-align Plan-vs-Reality & The Week columns, tighten gap, bump fonts
- **stats:** Order donut/bar segments done-first (planned, unplanned) then open
- **stats:** Make Plan-vs-Reality + branch bars priority-weighted to match the box
- **comment:** Keep top-right X visible on mobile so close stays reachable above keyboard
- **comment:** Allow comments on Inbox nodes

## [v2026.06.07] - 2026-06-07

### Added

- **agenda:** Schedule quantifier ticks to specific days
- **security:** Store Google refresh token in HttpOnly cookie instead of localStorage
- **comments:** ValidateAndRepair tolerance + merge tests (T6)
- **comments:** Display-only message indicator on agenda rows (T5)
- **comments:** Display-only message indicator on mind-map nodes (T4)
- **comments:** Dirty-check auto-save on dialog close (T3)
- **comments:** Context-menu Comment item + Help-style dialog shell (T2)
- **comments:** Add icon-message sprite + menu.comment i18n (T1)

### Fixed

- **transfer:** Keep manual nodes on top so transferred nodes don't jump to the top
- **transfer:** Merge into same-name bridge containers instead of duplicating
- **agenda:** Add edge auto-scroll to desktop drag reorder
- **agenda:** Done-section ticks show leaf number not cumulative position
- **agenda:** Route keyboard done/delete per-row so scheduled ticks don't cascade
- **agenda:** Count scheduled-tick rows in empty-screen guard
- **html:** Escape raw ampersand and resolve duplicate id="app"
- **security:** Harden untrusted-data paths (proto guard, token log, drive/import parse)
- **security:** Coerce tick-child labels to step number in validateAndRepair
- **security:** Prevent stored XSS in agenda tick pill (textContent not innerHTML)

## [v2026.05.27] - 2026-05-27

### Added

- **import:** Replace progress bar with icon-based week status toast
- **import:** Progressive import with background loading and progress toast
- **summary:** Close expanded drawer on click outside
- **agenda:** Tap (desktop) / long-press (mobile) label reveals full ancestor path

### Changed

- **i18n:** Remove 13 dead translation keys, add missing confirm.clearWeek
- **html:** Remove 10 unused SVG icon symbols and orphaned .wl-short/.wl-full CSS
- **js:** Remove 8 dead functions and their tests
- **css:** Remove 5 dead selectors (#legend, toolbar .legend-item/.legend-dot, .daily-log-footer-stat, .daily-log-time)
- **ui:** Unify dialog Cancel/Apply buttons to agenda-action-btn ghost style
- **css:** Remove dead .nav-btn styles (class unused in DOM)
- **quick-add:** Restyle branch pills to match standard buttons

### Fixed

- **sync:** Tombstone nodes on Clear Week so Drive sync does not restore them
- **transfer:** Preserve prev-week child order across sequential unfinished+reusable transfers
- **import:** Sort tick-children by tickIndex on load so counters display in order
- **quick-add:** Prevent input border flicker when selecting branch on desktop
- **import:** Reset agenda tab to today after importing data
- **agenda:** Reset active tab to today on day rollover when returning to tab
- **sync:** Prevent Drive sync from overriding undo/redo by force-pushing restored state
- **reschedule:** Preserve day-child done state when rescheduling sibling days
- **import:** Match toast-to-pill gap with pill-to-bottom spacing (12px)
- **import:** Reset zoom/pan to fit content after data import
- **seo:** Add missing canonical and robots meta tags to terms.html
- **html:** Restore icon-caret-up/down SVG symbols for week prev/next navigation
- **html:** Restore icon-circle-half-2 and icon-bolt-off SVG symbols
- **html:** Restore icon-repeat-off SVG symbol used by Disposable menu item
- **html:** Add missing icon-circle-dashed SVG symbol for Clear Day Filter menu item
- **ui:** Unify summary drawer collapsed height to 36px
- **ui:** Unify sync avatar button size to 36px
- **ui:** Unify sync button height to 36px
- **ui:** Unify button height to 36px across settings and confirm dialogs
- **quick-add:** Anchor panel to bottom and hide nav buttons while open
- **quick-add:** Use solid panel background matching settings
- **quick-add:** Use neutral gray focus border instead of accent blue
- **quick-add:** Suppress mobile keyboard autofill icons on input
- **mindmap:** Render drag handle on inbox nodes so they're draggable on touch
- **agenda:** Drop-target hit-tests row containing pointer (no dead zone over source)

## [v2026.05.20] - 2026-05-20

### Fixed

- **build:** Skip version substitution when VERCEL_ENV=development
- **sync:** Skip re-render on no-op Drive merge to stop zoom drift
- **agenda:** Unify mobile swipe and Done button into single action closure

## [v2026.05.18] - 2026-05-18

### Added

- **root:** Replace hidden nav carets with 3-brick week switcher
- **sync:** Wipe-on-logout option with env-settings preserved

### Changed

- **mindmap:** Cache subtree refs for hover, freeze hover during zoom
- **mindmap:** Skip updateSummary when inputs unchanged
- **mindmap:** Memoize getNodeSize and getNodeDepth per layout
- **mindmap:** GPU-composited pan/zoom on weak devices
- **mindmap:** Cache drag node refs + edge data at drag start
- **mindmap:** Cache measureText results
- **mindmap:** Drop SVG drop-shadow filters on weak devices
- **mindmap:** Coalesce per-keystroke render via rAF
- **agenda:** Lighter drag ghost, memoize overdue per render
- **agenda:** Drop overlay blur on low-end devices
- **agenda:** Skip offscreen rows via content-visibility
- **agenda:** Coalesce renders, surgical focus, cheap hover paint

### Fixed

- **agenda:** Fade partial-tick rows in Done section
- **agenda:** Hide row separator from drag image
- **agenda:** Defer Drive merge while dragging items
- **agenda:** Route pinch to mindmap on desktop, suppress on mobile

## [v2026.05.15] - 2026-05-15

### Added

- **view:** Refit mindmap on resize when visible behind agenda
- **view:** Recenter mindmap on window resize (debounced 200ms)
- **mobile:** Cache keyboard inset to pan optimistically on new-node edits
- **mindmap:** "+" add-child button uses done color when node is done
- **mindmap:** Bezier inherits done color when child is done

### Changed

- **cs:** Shorten "Poslední synchronizace" to "Aktualizace"

### Fixed

- **settings:** Show settings dropdown above Agenda view
- **mindmap:** Defer done propagation until new child commits
- **mobile:** Always center edited node, even when already visible
- **mobile:** Center new-node input above soft keyboard
- **release:** Create annotated tag so git push --follow-tags actually ships it

## [v2026.05.14] - 2026-05-14

### Added

- **release:** Add npm run release flow with git-cliff and auto GH Release
- **single-tab:** Add "Use here" button to take over from blocked tab
- **pwa:** Add Web App Manifest with high-res icons for Android home screen
- **reschedule menu:** Add "Now"/"Nyní" item that sets today and pins to top
- **agenda:** Enable swipe gestures on Done items (right=undone, left=menu)
- **agenda:** Record manual sort drag in undo/redo history
- **menu:** Mark today in Reschedule submenu with "(Today)/(Dnes)"
- **agenda:** Add (now)/(teď) magic selector - freezes to today and pins to top of agenda
- **days:** Add (today)/(dnes) and (tomorrow)/(zítra) magic selectors, frozen on edit

### Changed

- **reschedule menu:** Rename Clear-day action to Any / Kdykoli
- **reschedule menu:** Replace "(Today)" suffix with blue today dot
- **reschedule:** Extract pure computeDayReschedule helper; hotkey and context menu share state machine

### Fixed

- **pwa:** Set short_name to "Zenit Week" so Android launcher label matches full name
- **pwa:** Drop 512 maskable so Chrome picks 1024 for sharp splash on HiDPI
- **pwa:** Add 1024 icon sizes so HiDPI Android launchers stop softening the logo
- **pwa:** Regenerate corrected 512 PNGs and harden icon generator
- **pwa:** Use absolute icon URLs and allow self in img-src so manifest install works
- **pwa:** Switch manifest icons to static PNGs to enable Android WebAPK install
- **single-tab:** Wrap blocked overlay in surface card and break body to two lines
- **pwa:** Use current path for manifest start_url and scope
- **context menu:** Hide Reschedule on done activities
- **agenda:** Highlight swipe action icon green when past release threshold
- **agenda:** Restore desktop drag-reorder broken by mobile DnD fixes
- **agenda:** Suppress long-press context menu on mobile
- **agenda:** Restrict drag init to the grip handle, fixing mobile long-press drag
- **agenda:** Keep reorder drag alive when pointer leaves row horizontally
- **layout:** Place dropped non-zig siblings below zigzag block
- **summary:** Center status panel via inset+margin so numbers don't wrap on mobile
- **url:** Strip hash on current week; installed app ignores hash on cold start
- **sync:** Per-key LWW for agendaOrder; drop dead todoOrder
- **mindmap:** Measure text at effective pixel size so badge padding survives zoom-out
- **agenda:** Strip day groups from prefix labels so "(mo)" doesn't leak into parent crumb
- **reschedule:** Day-leaf context menu now replaces day instead of duplicating

## [v2026.05.13.2] - 2026-05-13

### Changed

- **cs:** Translate Mindmap pill label to "Mapa"

## [v2026.05.13.1] - 2026-05-13

### Added

- **i18n:** Localize Google Drive sync UI strings (toolbar + status messages)
- **i18n:** Localize default branch labels at week creation (cs → Práce/Rodina/Já)

### Fixed

- **cs:** Typo on homepage - "dáme" → "dáte" in stones/sand metaphor

## [v2026.05.13] - 2026-05-12

### Added

- **agenda:** Tick-parent menu - per-tick ops act on tick; rename/reschedule stay on parent
- **tick:** Allow unplanned/reusable/next-week/priority/delete in tick context menu
- **agenda:** One Done row per tick-today with cumulative position pill
- **tick:** Cap Nx at 100 - clamp higher counts silently
- **counter:** Replace mindmap counter pill with tick-children leaves

### Fixed

- **agenda:** Pending tick row previews next tick + "Done" button
- **tick:** Renumber surviving ticks after delete or move-next-week
- **agenda:** Keep tick/counter parents in pending after a tick-today, show Undone in Done section
- **agenda:** Show parent row when activity has tick-children + regular sub-tasks
- **tick:** Mode-switch from day-children to ticks when label loses day token
- **tick:** Preserve tick-children across parent rename
- **tick:** Block rename on tick-children (managed labels)
- **tick:** Apply h/2 corner radius to tick-children for circle shape
- **layout:** Zigzag treats only day-children as columns; non-day siblings stack standard
- **nodes:** New children inherit priority/reusable from parent on creation
- **og:** Square mindmap, balanced padding, strip center chrome

## [v2026.05.12.1] - 2026-05-12

### Fixed

- **csp:** Allow 'self' in script-src so Vercel WA snippet can load on /app

## [v2026.05.12] - 2026-05-12

### Added

- **analytics:** Wire Vercel Web Analytics into homepage (EN/CS) and app

## [v2026.05.11.1] - 2026-05-11

### Added

- **landing:** Split week transfer, add customizable branches card
- **landing:** Suggest preferred language via dismissable banner
- **i18n:** Detect browser language on first visit
- **landing:** Rename Counters to Magic selectors
- **landing:** Emphasize "they don't fit" as standalone paragraph
- **landing:** Replace solution pillars with glowing Tabler icons
- **landing:** Replace emoji feature icons with glowing Tabler icons
- **landing:** Rename Daily log to Agenda, promote to 2nd feature slot
- **og-image:** Swap mockup mindmap for real app rendering

### Changed

- **landing:** Drop left glass highlight on jars
- **landing:** Add vertical breathing room after ritual slogan
- **landing:** Polish CZ copy and EN ritual h2
- **landing:** Tighten Magic selectors copy
- **landing:** Reorder feature tiles
- **landing:** Rename footer CTA to "Open app"
- **landing:** Drop arrow from final CTA button
- **landing:** Remove arrow and center text in hero CTA
- **landing:** Shorten nav CTA on mobile
- **landing:** Polish "Problem" jar illustration
- **landing:** Use hero.svg in "The solution" section

### Fixed

- **landing:** Keep .ritual-note font at 13px
- **landing:** Unify section header styling across problem/solution/features
- **build:** Require owner/name shape on Vercel REPO_SLUG
- **build:** Resolve version via GitHub API when Vercel ships no .git

## [v2026.05.11] - 2026-05-11

### Added

- **quiet-refresh:** Auto-reload at next quiescent moment (Slice 4)
- **quiet-refresh:** Restore pan/zoom/view across reload (Slice 3)
- **quiet-refresh:** Probe asset ETag on foreground (log-only, Slice 2)
- **build:** Inject CalVer tag into HTML and show version in Help footer

### Fixed

- **build:** Trust VERCEL_GIT_COMMIT_REF for tag pushes, log fetch attempts
- **build:** Set outputDirectory and unshallow-fetch tags on Vercel

## [v2026.05.10] - 2026-05-10

### Added

- **help:** Add bottom "Close" pill on mobile, hide top-right X
- **i18n:** Add Czech homepage at /cs/ with hreflang alternates, CZ og-image, sitemap update
- **seo:** Add canonical, robots, sitemap, og-image, JSON-LD; prep FUNDING.yml

### Fixed

- **help:** Hide bottom pill bars on mobile when help is open
- **view:** Apply persisted view pre-paint to stop mindmap→agenda flash
- **summary:** Hide stats panel during initial load, drop unused emoji
- **summary:** Stop pointerdown propagation so stats toggle doesn't shift mindmap
- **magic:** Existing day-children pin node into multi-day mode
- **magic:** Skip counter creation when day-children already exist
- **sync:** Drop stale child links in CRDT merge so rebound inbox nodes don't double-bind

## [v2026.05.08] - 2026-05-08

### Added

- Agenda groups sort by priority and reorder live on change
- Rebind hit-testing uses rect overlap, max-area wins
- Highlight drop target during node drag
- Edge autoscroll while dragging mind-map nodes
- Drag handle on nodes for touch-friendly move/rebind
- Dynamic zoom range - 100% always fits whole map

## [v2026.05.07] - 2026-05-07

### Added

- Scope agenda drag-drop to source group; snap to start/end on foreign drop
- Edge autoscroll for grip-drag; remove long-press drag/menu
- Show item count badge on Agenda section dividers
- Add Scheduled divider to first Agenda group
- Scale vertical gaps by priority in mind map layout
- Inherit day annotation from closest annotated ancestor in Agenda
- Prefix single-word agenda labels with parent name

### Changed

- Always show {parent} · {leaf} in agenda labels
- Use getAgendaNodeLabel for Any day group items
- Group Overdue Agenda items by day with day-name dividers
- Replace OAuth popup with full-page redirect for Safari support
- Unify magic-label logic between commitEdit and inbox quick-add
- Skip mindmap render when canvas is hidden in mobile agenda view

### Fixed

- Separate · separator into own span to preserve spacing in agenda labels
- Keep counter pill visible on completed Agenda items
- Strip Nx from label when auto-creating counter
- Don't auto-create counter for single-day Nx activities
- Append day hint to children of annotated parents in Overdue
- Show day hint on multi-day overdue items in Agenda
- Prevent orphan nodes from Drive-sync race during chained ENTER/TAB
- Refresh Agenda after quick-add so new inbox nodes appear immediately
- Include all unscheduled activities in Agenda Any-day section

## [v2026.05.06] - 2026-05-06

### Added

- Show + icon on hover target during drag for rebind hint
- Dim dragged node subtree to 40% opacity during drag
- Add button-like hover on collapsed status panel inner area
- Show inbox nodes in Agenda - Any Day or day tab based on label tokens
- Hide add-child button and menu item on inbox nodes
- Blur and dim canvas behind quick-add panel like Help overlay
- Clear inbox flag when dragging node to a permanent parent
- Render inbox nodes muted, without bezier, sorted last in layout
- Add quick-add panel HTML, CSS, JS and inbox node creation
- Replace settings FAB with pill FAB (settings | add)
- Show virtual done on parent nodes when all day-filter matches are done

### Changed

- Reduce unselected branch pill opacity to 30%
- Apply 30% smaller pill size on mobile too, unify base styles
- Scale down quick-add branch pills 30% on desktop
- Style quick-add branch pills to match mindmap branch node visuals
- Replace branch dropdown with inline pill row in quick-add
- Remove submit button from quick-add, rely on Enter key

### Fixed

- Strip _editing nodes before async IDB write to prevent stray empty nodes
- Zigzag layout when auto layout is disabled
- Zigzag day-leaf layout respects priority and depth scaling
- Remove ratio-bar margin so bottom spacing matches top
- Keep status panel padding constant on expand
- Align summary header height with panel inner area
- Fit mindmap at init regardless of boot view
- Remove default focus outline on settings and add buttons
- Draw bezier to inbox day-leaves and apply matching opacity
- Block pinch-to-zoom on viewport while quick-add panel is open

## [v2026.05.05] - 2026-05-05

### Added

- Show partially ticked counters in Daily Log with active +1 button
- Hide view-toggle labels on mobile, match button size to undo/redo pill
- Reorganize UI corners - badge on avatar, settings FAB, undo/redo pill
- Replace long-press rename with long-press drag-to-reorder on mobile agenda items
- Close Agenda panel with ESC on desktop

### Fixed

- Enforce strict day filtering for multi-day selectors
- Restore parent-child labels in Agenda and expand sub-tasks of annotated nodes
- Use inset box-shadow on agenda-item so drop indicator is visible at first position
- Guard week-nav-btn clicks from triggering center-node pan in pointerdown
- Logo click navigates to current week and clears day filter on both views

## [v2026.05.04] - 2026-05-03

### Added

- Implement Google Drive sync tests and fix un-awaited merge operation
- Implement single-tab enforcement and storage quota handling
- Implement IndexedDB storage and localStorage migration
- Show reusable icon badge on agenda items - refreshes immediately on toggle
- Replace long-press context menu with rename on mobile agenda - swipe left handles context menu
- Hide done/undone/+1 buttons on mobile agenda - swipe handles those actions, label uses the freed space
- Agenda swipe gestures with visual feedback - item slides to reveal done/undone or menu action, highlights on swipe, stays highlighted while context menu is open
- Add swipe gesture visual feedback to agenda items - item slides to reveal done/undone (green/amber) on right swipe and menu icon (indigo) on left swipe, with 20% threshold and snap-back
- Show floating ghost row while touch-dragging agenda item on mobile
- Touch-drag sorting via agenda grip handle on mobile
- Add manual drag-and-drop sorting per group in agenda view
- Implement mindmap overdue filter (hotkey 0)
- Vertical zig-zag with constant vertical spacing and dynamic horizontal column stagger
- Implement hexagonal zig-zag packing for multi-day nodes to ensure uniform spacing
- Reschedule context menu matches hotkey logic + fix Any day showing all unscheduled activities
- Restyle settings Import/Export buttons to match Help button style, Import first
- Restyle agenda Done/Undone/+1 buttons to match Help button visual style
- Highlight agenda items on mouse hover using the same focused style as keyboard navigation
- Add left/right arrow key navigation between day tabs in activity panel
- Add Clear Day Filter escape hatch to center-node context menu (Track C step 4)
- Add node-assignment hotkeys 1–7/8 - radio for single-day, checkbox for multi-day children (Track C step 3)
- Add day-filter engine - activeDayFilter state, getDayFilterOpacity(), applyFilters() replacing applyViewLevel() (Track C step 1)

### Changed

- Make agenda drag handle always visible
- Use full day names and consistent prefix in filter toast
- Move toast notification above view toggle bar
- Add accent dot below today's day tab in activity panel
- Set activity panel to 5px gap from toolbar and viewport bottom on desktop
- Set help panel to 5px gap from toolbar and viewport bottom on desktop
- Align agenda item focus highlight color with help button hover (--bg-hover)
- Center agenda tabs on desktop
- Redesign agenda tabs as pills to match view toggle style
- Add vertical separators between agenda tabs
- Apply precise responsive bottom padding to agenda and help panels
- Implement inner-inset active/hover background style for global buttons
- Unify action button styles and dimensions with help button
- Restore help button visibility and position on mobile
- Implement toggle functionality for help button
- Fix help panel horizontal centering on desktop
- Implement responsive transition for help panel matching agenda view
- Add backdrop blur to agenda desktop view and ensure toggle visibility
- Center agenda desktop panel and match help panel width
- Transform agenda view into a responsive side-panel on desktop
- Add active state to global settings button when dropdown is open
- Add active state to help button when help panel is open
- Ensure toolbar and settings dropdown overlap the summary panel
- Apply glass effect to view level bar for consistency
- Synchronize glass effect across all floating UI panels
- Style help button to match the floating switch aesthetic
- Reposition help button and tighten global panel spacing
- Remove blue focus outline from view toggle buttons
- Precisely match view toggle design to view level switch aesthetic
- Refactor view toggle into a floating pill-style switch
- Move summary panel to top of canvas and expand downwards
- Add icons to view toggle buttons; rotate mindmap icon 90deg CCW
- Change Mindmap hotkey from ESC to M; keep A for Agenda
- Swap order of Mindmap and Agenda buttons in bottom bar

### Fixed

- Resolve test failures in transferReusable, getAnyDayItems, and zig-zag layout
- Hide Add Activity in context menu when opened from agenda view
- Refresh agenda after moving item to next week so it disappears immediately
- Close context menu when swipe gesture is confirmed
- Align max swipe distance to action area width (25%) so icon is centered at max position
- Reduce agenda section divider margins so adjacent items match the height of regular items
- Restore agenda item height on mobile - min-height 48px matches desktop button-defined height
- Restore agenda item dividers lost when wrapping items in swipe wrapper - move border-bottom to wrapper
- Remove background colors from swipe action areas - show icons only
- Hide swipe action areas when not actively swiping - visibility:hidden by default, revealed only via is-swiping class set on touchmove confirmation
- Preserve full branch path in mindmap day filter
- Enable manual positioning and reordering for day-child nodes in manual mode
- Split import try/catch, stop Drive poll before re-init to prevent reset-token race wipe
- Reset agenda to today's tab when logo is clicked while in agenda view
- Remove redundant plus icon from +1 counter button in activity panel
- Keyboard navigation in agenda list - stable focus, proper scroll, no wrap
- Replace blue outline on focused agenda item with full-width muted background highlight
- Restore agenda context menu visibility by increasing z-index
- Agenda panel mobile layout overflow and active tab styling
- Instantly refresh agenda view on language change
- Drop shiftKey guard on canvas day-filter hotkeys to support Czech and other layouts where digits require Shift (Track C step 2)


