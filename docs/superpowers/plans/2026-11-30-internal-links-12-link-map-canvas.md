# Internal links, plan 12: Link map, the canvas style (web) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Link map tab of plan 11, drawn in the style the owner chose on 2026-11-30 (the "New" style of the design preview) instead of the ECharts graph of plan 11.

**This plan amends plan 11.** Plan 11 stays the plan for everything that is not the renderer. Read it first. This plan says which of its tasks stand, which are replaced, and what the replacements are.

Date: 2026-11-30. Branch: `feat/link-map-web`, worktree `.claude/worktrees/link-map-web` (`git worktree add .claude/worktrees/link-map-web -b feat/link-map-web origin/develop`, after plan 10 is on `origin/develop`). Builder: one Sonnet session, one task at a time. Each task ends with an independent review on Sonnet (never Opus or Fable). Targeted serial tests only (`pnpm vitest run <path> --maxWorkers=1`); `pnpm build` once, in the last task. No dev server is left running.

## The reference

The approved behaviour and look are in the design preview, in the main checkout (these three files are not committed yet; read them from there, do not edit them):

- `/Users/a12345/Desktop/AI/idraft/platform/apps/web/design-preview/il-map-trial-layout.js` and `il-map-trial-layout.check.mjs`: the pure part (group clouds, the fan around a selected page, the spring step) and its self-check.
- `/Users/a12345/Desktop/AI/idraft/platform/apps/web/design-preview/il-map-trial.js`: the canvas (drawing, pointer rules, zoom, theme).
- `/Users/a12345/Desktop/AI/idraft/platform/apps/web/design-preview/il-map.js`: the screen around it (toolbar, legend, card, summary). Look at `renderTrial`, `legendChips`, `brief`, `cardOn`, `fillCard`.
- Run it with the `design-preview-develop` entry at `http://localhost:4190/#/internal-links/map` (Style: New), look at it in both themes, then stop it.

What the style is: pages stand in a cloud per group (tier, or the top folder of the address), the page with the most links nearest the middle. A dot is a page, a hollow dot a page with no link in or out. A line is always a link in the body of one page to another. Pages spring back to their home after a drag; pointing lights a page's links (in: green and dotted, out: blue and solid); a click puts the page in the middle with the pages that link to it on the left and the pages it links to on the right, and every other page leaves; scroll zooms, a drag on the background pans. The canvas follows the theme.

## Decisions taken as given

These replace plan 11's W1, W2, W3 (in part), W6, W8, W9, W10. Plan 11's W4, W5 (as the colour of a group), W7, W11, W12, W13 stand.

- **C1 Renderer: Canvas 2D, our own.** No ECharts on this tab. No new dependency. The mock measured nothing at scale; task 5 measures it (see C6).
- **C2 Layout: group clouds.** `clusterLayout` of the mock: deterministic, no force simulation, no Web Worker. Plan 11 tasks 3 and 4 are dropped. A page is placed by its group, never by its links.
- **C3 Groups.** The Colour select (`mcol`) groups as well as colours: Tier (default) or Section. A page with no tier is the group "No tier".
- **C4 Pages with no link** are hollow dots inside their group's cloud. There is no separate block (plan 11 W10 is dropped).
- **C5 Group lines.** Dashed lines from the middle of a group to its pages are not links, so they are off until the reader turns them on with the button at the foot of the canvas (`mgl=1` in the address). They are drawn unlike a link on purpose.
- **C6 Size cap and speed.** The tab still asks for `max_pages=3000` and shows the banner when the answer is `truncated`. The canvas must keep 60 frames a second while pages move at 3,000 pages and 6,000 links on the builder's machine (headless Chromium, task 5 step 5 measures and records it in "Built, with notes"). If it does not, the first fix is to draw links in one batched path per opacity (the mock already does) and to skip links whose two ends are outside the view; do not add a library without the owner's word.
- **C7 Motion.** Spring back, pointer nudge and idle drift run only while something moves or the pointer is on the canvas. Reduced motion places everything at once, turns the drift off and makes view moves instant.
- **C8 Reading a page.** As the mock: pointing names the page on a filled plate and its neighbours, a click selects, the card opens (Page details, Open in Journey), Escape or a click on the background lets go. The legend chips on the foot of the canvas switch groups on and off. The count line is `n pages, n editorial links, n with no link`, with the long sentence as its tooltip.
- **C9 Accessibility.** The canvas is `role="img"` with the sentence that says what the map shows (plan 11 W13). A page can be reached without a pointer by the search box (Enter selects a single match) and by the Pages tab. Dragging has the same alternative. Every control is a real button or field with a name.
- **C10 Theme.** Every colour is a design token read when drawn (`getComputedStyle` on the root, through the existing token reader of `src/lib/design/read-tokens.ts`, extended if it lacks a token the canvas needs). A change of the `dark` class on the root repaints. No hex, no colour literal.
- **C11 Size of the page.** Above the canvas there is only the toolbar row. The legend and the count stand on the canvas (plan 11's separate legend and sentence rows are dropped).

## Which tasks of plan 11 change

| Plan 11 | Here |
|---|---|
| 1 Types, query, mock data | Stands. |
| 2 Graph model | Stands. `colourGroups` also returns each page's group key and label (tier or section); the summary gains the `brief` line. |
| 3 Layout, 4 Worker | Dropped. Replaced by task 1 below. |
| 5 Focus | Stands. It returns `sources` and `targets` of the selected page as well as `lit`. |
| 6 ECharts option, 7 Canvas component | Dropped. Replaced by tasks 2 to 5 below. |
| 8 The tab | Changes: no separate legend or sentence rows, `mgl` in the address, the canvas component of task 4. |
| 9 Design system and spec | Changes: the design system entry describes this style (C1 to C11), not the ECharts graph; the component inventory lists `LinkMapCanvas`. |
| 10 One flow, release checks | Stands, with the flow of task 6 below. |

Do plan 11's tasks 1, 2 and 5 first, as written, then the tasks below, then plan 11's tasks 8, 9 and 10 with the changes in the table.

## File structure (new or changed by this plan)

| File | Responsibility |
|---|---|
| Create `src/lib/internal-links/map-cluster.ts` (+ test) | `clusterLayout`, `focusLayout`, `focusReach`, `stepMotion`: the pure part, ported from `il-map-trial-layout.js`. |
| Create `src/components/app/link-map/link-map-canvas.tsx` (+ test) | The canvas, its animation loop, pointer rules, view, theme, and a handle (zoom, fit, frame). |
| Create `src/components/app/link-map/draw-map.ts` (+ test) | Pure drawing of one frame onto a 2D context from a state object, so the frame can be tested with a fake context. |
| Modify `src/features/internal-links/map/*` | As plan 11 task 8, with the changes above. |

---

### Task 1: The cluster layout and the motion step

**Files:** Create `src/lib/internal-links/map-cluster.ts`, `map-cluster.test.ts`.

- [ ] **Step 1: Write the tests.** Port every assertion of `il-map-trial-layout.check.mjs` to Vitest, on a small graph built in the test and on the mock Eventus fixture of plan 11 task 1: every page has a distinct home inside its group's disc; the same input gives the same homes; no two groups overlap; the page with the most links of the largest group is the nearest to its middle; `focusLayout` puts pages that link to the selected page on the left, the others on the right, all at distinct places, and 60 neighbours still get a place each; `stepMotion` brings a released page to its target and to rest, leaves a held page alone, never pushes the calm page, and a page standing still short of its target is not at rest; a pause of seconds does not throw pages off. Add what the mock's check lacks: no pages, one page, one group.
- [ ] **Step 2: Run them, expect failure.**
- [ ] **Step 3: Port the code** from `il-map-trial-layout.js` to TypeScript: explicit types, no `any`, the constants named as in the mock, the doc comments kept (rewritten without dashes). Behaviour must not change.
- [ ] **Step 4: Run, expect pass; lint and typecheck the two files.**
- [ ] **Step 5: Commit** `Link map: the cluster layout and the motion step`.

### Task 2: One frame, drawn

**Files:** Create `src/components/app/link-map/draw-map.ts`, `draw-map.test.ts`.

- [ ] **Step 1: Define the state** the drawing reads (pages with position, size, alpha, colour, name, group; lines; view; focus; pointer; group labels; flags for spokes and reduced motion) as one exported type, and write tests with a recording fake `CanvasRenderingContext2D`: the background is filled first; a page with no links is stroked, not filled; links of the active page are drawn after the quiet ones, in-links dotted with the positive token, out-links solid with `chart-1`; a dimmed page is drawn at its alpha; spokes are drawn only when asked and only without a focused page; names are drawn only for the pages the state names; the plate is drawn for the active page.
- [ ] **Step 2: Port `draw` and its helpers** from `il-map-trial.js` (links in one path per opacity, pages, group captions, names, plate) as pure functions of that state. Colours come from a `colour(token)` function given in the state.
- [ ] **Step 3: Run, lint, typecheck. Commit** `Link map: draw one frame`.

### Task 3: The canvas component

**Files:** Create `src/components/app/link-map/link-map-canvas.tsx`, `link-map-canvas.test.tsx`.

- [ ] **Step 1: Write the tests** (jsdom, canvas context faked as in task 2, `requestAnimationFrame` controlled): it sizes the canvas to its box and the device pixel ratio; it draws on mount; a press and release within 4 px on a page calls `onSelect(id)`, on the background calls `onSelect(null)`, a drag is never a click; dragging a page holds it and the pages it links with follow by the mock's share, and release sends them home; wheel zooms around the pointer within the limits; a drag on the background pans; the pointer nudge applies only without a focused page; with reduced motion nothing animates and pages sit at their targets; a change of the root `dark` class clears the colour cache and redraws; Escape calls `onSelect(null)` unless a menu or inspector is open (the `blocked` rule of the mock); unmount cancels the frame and removes every listener and observer; no frame is scheduled while nothing moves and the pointer is outside.
- [ ] **Step 2: Port the behaviour** of `mountTrial` from `il-map-trial.js` into a React component with a ref handle (`zoomBy`, `fit`, `frame(ids)`), using refs for everything that changes per frame (never `useState` for positions or the pointer). Props: pages, lines, groups, focus, spokes, reduced motion, callbacks. Keep the guards the mock's review found: the page under the pointer still travels home (calm, not held), an empty view never gives NaN, a stale clock never counts for more than a thirtieth of a second, an overlay taking the pointer clears it.
- [ ] **Step 3: Run, lint, typecheck. Commit** `Link map: the canvas component`.

### Task 4: The foot of the canvas

**Files:** Create `src/features/internal-links/map/map-foot.tsx`, `map-foot.test.tsx`; modify the existing `src/components/ui` pieces only through their documented variants.

- [ ] **Step 1: Tests**: the legend chips are buttons with `aria-pressed`, a group off takes its pages off the map; the zoom out, zoom in and fit buttons call the handle; the group lines button toggles `mgl`; the count line shows the sentence as its tooltip.
- [ ] **Step 2: Build it** from the design system's chip and icon button (reuse, do not copy the mock's classes if the real components exist). The mock's `legendChips`, `brief` and the controls of `mountTrial` are the reference.
- [ ] **Step 3: Run, lint, typecheck. Commit** `Link map: the foot of the canvas`.

### Task 5: Speed at 3,000 pages

- [ ] **Step 1:** Write `e2e/perf/link-map-canvas.spec.ts` or a throwaway script in the scratchpad that builds a 3,000 page, 6,000 link graph with the cluster layout, mounts the canvas in headless Chromium, and records frames a second during a drag, a zoom and a fan. Do not commit a throwaway.
- [ ] **Step 2: Record the numbers** in "Built, with notes". If below 50 frames a second, apply C6's first fix and measure again; if still below, stop and report to the owner.

### Task 6: Tasks 8 to 10 of plan 11, with the changes in the table

- [ ] The tab (plan 11 task 8) composes toolbar, the canvas of task 3, the foot of task 4 and the card. The toolbar keeps Links, Colour (which groups), Highlight, Full screen and the search box; the Style select of the mock is not built (there is one style).
- [ ] The design system entry and the spec section (plan 11 task 9) describe C1 to C11; they must say the canvas follows the theme and why the tier hues differ from the tier badge.
- [ ] One end to end flow (plan 11 task 10): open the tab, see the numbers of the real Eventus crawl, search a page and press Enter, see the fan with links in on the left, press Escape, switch a group off and on, switch the theme and see the canvas follow, with no console error. Run `pnpm lint`, `pnpm typecheck`, the tests of the files touched (serially), `pnpm format:check` on them, and `pnpm build` once.

## Open points

- **P1 Group lines default.** Off until asked for. Owner may want them on.
- **P2 Real accessibility pass.** C9 gives a keyboard path to a page through the search box. A way to move between pages on the canvas with the arrow keys is not in this plan.
- **P3 More than 3,000 pages.** As plan 11 P4.

## Done means

- The tests of every task pass, run serially; `pnpm build` succeeds.
- The tab matches the design preview's New style in both themes at 1440 px and 390 px and shows the real Eventus numbers.
- No console error; no server left running; both worktrees removed.
- `develop` has the work and is pushed. Nothing is released until the owner says so. (The builder of 2026-11-30 pushed the branch only; the merge and the worktree removal are the owner's.)

## Built, with notes

Built on 2026-11-30 by one Sonnet session on `feat/link-map-web`, one task at a time. Reviews were by Sonnet subagents after task 3 (the canvas) and after task 6 (the tab); each confirmed finding was fixed.

**What was found at the start.** Plan 11 was already built and on `origin/develop` (its "Built, with notes" says so), so its tasks 1, 2 and 5 existed. The graph query, types, mock fixture and `pnpm gen:api` output were checked against `backend/openapi/v1.json` (`pnpm gen:api` gave no diff) and already carry the real contract (pairs for template links, `home_url_id` null, `include_auto`, `max_pages`). Changes to them: `colourGroups` also returns `groupOf` (the group of a page, so the tab can name its cloud and colour its dot); the focus already returned `sources` and `targets`.

**Built**

| Task | Result |
|---|---|
| 1 | `lib/internal-links/map-cluster.ts`: `clusterLayout`, `focusLayout`, `focusReach`, `stepMotion`, ported with the mock's constants, explicit types, ids ordered by code unit. Tests port the mock's check and add no pages, one page, one group. |
| 2 | `components/app/link-map/draw-map.ts`: one frame as a pure function of a state object. Links are drawn in one path per opacity (C6) and a link with both ends off the same side of the canvas is skipped. Tested with a recording fake context. |
| 3 | `link-map-canvas.tsx`: the engine (spring, pointer, drag, zoom, pan, theme, fan) in refs, never React state; the handle is `zoomBy`, `fit`, `frame`, `screenOf`. The host is `role="img"`, the canvas `aria-hidden`. |
| 4 | `features/internal-links/map/map-foot.tsx`: legend chips (switches), note, zoom out, zoom in, fit, Group lines, help and the count line with the sentence as tooltip. |
| 5 | Speed, below. |
| 6 | The tab on the canvas; `mgl` in the address; design system 15 section 13.1, inventory 14.19, spec 7.11 rewritten; the browser flow extended (group switch, theme follow, no console error). |

**Removed** (the ECharts renderer of plan 11 and what only it needed): `map-layout.ts` and its worker, `use-map-layout`, `map-option.ts`, `map-labels.ts`, `link-map-chart.tsx`, the density and frame tests, `map-legend.tsx`, `map-view-controls.tsx`, the dense fixture. The minimap, the zoom percent button and the block of unlinked pages are gone; their messages too.

**Speed (task 5)**, a throwaway page (not committed) that mounts the real `LinkMapCanvas` with 3,000 pages in 12 groups and 6,000 links in headless Chromium 1440 by 800 on the builder's Mac: 60 frames a second, p95 frame 16.7 ms and worst frame 16.8 ms during idle, pointer movement over the map, a pan drag, a wheel zoom, opening a fan and closing it. The first run had the zoom at 36 frames a second (p95 50 ms): the choice of names was worked out again on every step of the zoom. The fix is that only pages in view are named and at most 300 (`MAX_NAMES`); after it the zoom holds 60. C6's first fix (one path per opacity, skip links off screen) was in from the start.

**Where the plan and the code differed**

- Plan 11 tasks 1, 2 and 5 were not rebuilt; they stand as built (see above).
- The canvas handles Escape for the selected page itself (with a `blocked` prop for the help and the page drawer); the tab's Escape handler keeps the help and full screen.
- The summary sentence says "the hollow dots" where plan 11 said "the block"; the long sentence is the label of the canvas and the tooltip of the count line, not a row.
- The hollow Untiered colour is drawn with the `surface` token and a `border-strong` rim.
- Enter on a search frames only pages that are on the map (a legend switch can hide matches); `frame` does nothing while a page is selected, because its fan was placed for the view in force.
- The browser flow ignores the shell's site icon request (`favicons`, a 404 the mocked API does not serve), which is not the map's.

**Not done or not verified**

- The real Eventus crawl was not available, so the numbers 387 pages and 2,514 links were not checked on the real tab; the speed run used a synthetic graph of that scale. The tab was viewed in light and dark at 1440 px and at 390 px with the mock crawl (15 pages).
- No `/design-system` preview entry for the canvas (as in plan 11).
- Open: a page selected in a hidden legend group keeps its address until Escape or the next click; the legend switches return after the browser's Back button; a section folder called `home`, `top` or `other` shows the generic group name.
- Arrow-key movement between pages on the canvas is not built (P2).
