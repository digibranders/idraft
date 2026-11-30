# Internal links, plan 14: Link map redesign (web)

> **For agentic workers:** one Sonnet session, one task at a time, each task committed. After the canvas work and after the tab work, one read-only Sonnet review subagent (never Opus or Fable); fix what it confirms. Targeted serial tests only (`pnpm vitest run <path> --maxWorkers=1`); the one map e2e spec; `pnpm build` once, at the end. No dev server or headless browser is left running. The preview server on port 4190 belongs to the owner: look at it, never stop it.

**Goal:** Port the approved Link map redesign of the design preview into the real app (plans 11 to 13 built the map it replaces in part).

Date: 2026-11-30. Branch `feat/link-map-redesign`, worktree `.claude/worktrees/link-map-redesign`, from `origin/develop` (`8783245f`). Not merged, not released.

## The reference

Read only, in the main checkout, `apps/web/design-preview/`: `il-map-trial.js` (canvas), `il-map-trial-layout.js` and its `.check.mjs` (pure layout, column fan, motion), `il-map.js` (toolbar, search combobox, problem chips, panel, key), `il-map-layout.js` (`normaliseSearch`) and `il-map-layout.check.mjs`, `il-model.js`. The real Eventus graph for judging is `il-data-prod.js` (387 pages, 2,514 editorial links). Look at it on port 4190 at `#/internal-links/map` with headless Playwright at 1280 by 720. Never edit those files.

## Decisions (owner approved)

- **R1 Layout.** Each group is a hub with its pages on rings around it (`ringsFor`, `HUB_ROOM` 66, ring step 24, spacing 22), the most linked pages on the innermost ring. Deterministic. Replaces the sunflower spiral. Groups are still placed on a spiral so none touches another.
- **R2 Labels and spokes.** The group label is plain text above its cluster with the count (no pill), a small glowing dot marks the middle, dashed spokes run from the middle to its pages. Spokes are on by default (the address carries `mgl=0` for off) and toned down.
- **R3 Night canvas.** The canvas stage carries class `dark` by default and every token is read from the stage. A sun-moon button at the foot makes the canvas follow the page theme instead. Glow on the most linked pages (60), hubs and links; additive blending on night. Dots shrink with the zoom (`k^0.75`, 0.5 to 2.2).
- **R4 At rest.** Hub to hub ribbons (width by link count, directional counts kept). Page links are hidden until hover or selection; an "All page links" toggle at the foot draws them faint. Hovering a ribbon shows a box: "A and B: n links / A to B: x / B to A: y". Names at rest sit on a plate in the canvas colour; the budget grows with zoom.
- **R5 Selected page.** `columnLayout`: links in on the left, links out on the right, two curled arcs on an ellipse, most linked first, 12 per side, rows 30 px apart. Curved links, no animated lights. Dots capped at 11 px in a fan. A chip "+n less linked: open the list" under a column focuses that list's filter in the panel. The map fits into the room left of the 320 px docked panel. This replaces `focusLayout`, `focusReach` and the floating card room.
- **R6 Panel.** A docked right panel replaces the floating card: page title and details, tier, Page details, Open in Journey, Find a path to..., then the lists "Linked from (n)" and "Links to (n)" with the dotted green and solid blue marks. Each list fills the remaining height and scrolls, has a filter box over 12 rows, and each row re-centres the map on that page. An isolated page says "No page links to this one, and it links to no page." Plan 13 extras stay in the panel: path view, clicks from home, best rank, citations, the menu or footer note; the changes overlay, lens sizing, keyboard cursor and live region stay in the canvas.
- **R7 Problem chips.** On top of the canvas: counts that are also switches (`isolated`, `deadEnd`, `starved`, `noIn`), through the existing `mhl` lens. New lens keys: `isolated` and `starved` (tier 1 page with fewer than 5 links in). A lens with no page selected opens the panel with the list of those pages. Legend chips (tier or section) on the foot, compact, one row with the controls, hidden while a page panel is open. The toolbar is one row with no count text; the count goes to the search box tooltip.
- **R8 Key.** A "Reading the map" button with a popover of every mark, and a one-time hint pill on first open (once while the tab lives, gone on the first press on the canvas or after 12 s).
- **R9 Search.** A combobox (`role=combobox`, `aria-controls`, `aria-activedescendant`). A pasted full URL (protocol, www, query, fragment, trailing slash, the bare home address) is one page matched exactly by path; other text matches path or title. Up to 7 suggestions (exact, starts with, contains, title), arrow keys, Enter and mouse; Enter selects the exact page. `normaliseSearch` and `suggestions` are pure and tested.
- **R10 Colour.** Default grouping is Tier (T1 chart-1, T2 chart-2, T3 chart-other, T4 chart-3, T5 chart-4, T6 chart-5, T7 chart-6, T8 chart-bar-neutral, Untiered hollow); Section is the other option. **T4 changes from plan 11 W5** (it was the neutral `chart-bar-neutral`, now teal `chart-3`); the design system entry says so.
- **R11 Canvas guards kept.** The hovered page is not pushed but still travels to its target; empty views never give NaN; a frame never counts for more than 1/30 s; an overlay taking the pointer clears it; reduced motion places everything at once and no drift; no frame is scheduled while nothing moves and the pointer is outside.

## Tasks, in order

1. **Layout (TDD).** `lib/internal-links/map-cluster.ts`: `ringsFor`, `clusterLayout` on rings, `HUB_ROOM`, `columnLayout`; drop `focusLayout` and `focusReach`; port every assertion of `il-map-trial-layout.check.mjs`.
2. **Pure modules (TDD).** `map-search.ts` (`normaliseSearch`, `suggestions`, `matchesQuery`), `map-ribbons.ts` (counts both ways, width, curve, hit test), `map-focus.ts` (lenses `isolated` and `starved`, search through `normaliseSearch`), `map-graph.ts` (T4 colour).
3. **Drawing.** `draw-map.ts`: night glow and additive blending, ribbons, hover box, hubs and spokes, plain group labels, plates, column chips, names plate, all links toggle, curved fan links.
4. **Canvas.** `link-map-canvas.tsx`: new layout, night stage and palette from the stage, panel room, chips hit test and `onMore`, ribbon hover, "All page links", dots shrink, camera in the room left of the panel. Fix test fallout.
5. **Review of the canvas (Sonnet, read only).** Fix what it confirms.
6. **Tab pieces.** `map-panel.tsx` (panel and lists), `map-problems.tsx` (chips), `map-search-box.tsx` (combobox), `map-key.tsx` (key popover, hint pill), `map-foot.tsx` (compact legend, night, all links, spokes), `map-toolbar.tsx` (one row), `map-tab.tsx`, `url-state.ts` (`mgl=0`), `messages/en.json`, glossary where a word is new, tests.
7. **Real numbers.** Throwaway harness in the scratchpad: the canvas on the production graph at 1280 by 720 and 1440 by 900, light and dark, against the mock. Iterate. Speed at 3,000 pages and 6,000 links.
8. **Review of the tab (Sonnet, read only).** Fix what it confirms.
9. **E2E, docs, finish.** `e2e/flows/internal-links-map.spec.ts` (problem chip, pasted URL then Enter, list row re-centres, key opens, theme toggle repaints); `docs/design-system/15` 13.1 and `25` 14.19; spec 7.11; this plan's "Built, with notes". `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, targeted vitest, the one e2e spec, `pnpm build` once; push the branch.

## Open points

- Night canvas colours come from the dark theme tokens of the stage; contrast of the quiet marks is checked by eye, not by the contrast tests.
- The mock keeps `All page links`, night and the hint in module variables; here they are tab state (the hint is a module flag).

## Built, with notes

Built on 2026-11-30 by one Sonnet session, one task at a time. Two read-only Sonnet reviews (canvas, then tab); every confirmed finding was fixed (hidden groups counted in the fan, a press during the camera move, a stale cursor, a self link, list focus stolen by an old chip press, filter text kept across highlights, arrow keys from no row, the tooltip taking the first Escape).

**Judged on the production graph** of Eventus (387 pages, 2,514 editorial links, `il-data-prod.js`), drawn by the real `LinkMapCanvas` from a throwaway harness outside the repository (a Vite build with the real lib functions, headless Chromium) at 1280 by 720 and 1440 by 900, night, day, and a dark page theme with the canvas following it. The tab with the 15 page mock crawl was judged through the e2e build at 1280 by 720.

**Speed** (headless Chromium 1440 by 800, 3,000 pages, 6,000 links, 12 groups, glow and additive blending on, throwaway): idle 60, pointer movement 59.7, pan 59.2, zoom 57.1, opening a fan 59.5, holding it 60 frames a second. The first run had pointer 54.3, pan 49.2 and zoom 50.0: the 3,000 dashed spokes drawn with additive blending cost about a third of the frame rate. Spokes now use plain blending (shadow blur and additive blending stay on the ribbons, hubs, most linked pages and the links of a page in hand).

**What changed from the plan**
- Problem chips and the key button use the design system's `Button` (radius 6 px), not the mock's pills (pills are prohibited for chips).
- `MAP_PANEL`, `MAP_FOOT` and `MAP_TOP` live in `components/app/link-map/map-room.ts`, so the tab can use them without importing the canvas.
- The hint, the night canvas and All page links are tab state (the hint is a module flag, said once while the tab lives); they are not in the address. Night and All page links start again when the tab is left and opened.
- The legend chips are compact (24 px) but are the design system's `Button` with a height class; Changes became an icon button so the foot fits one row at 1280.
- The lists in the panel use `p` for their titles, not headings (the page has no heading to nest them under; axe `heading-order`).
- Search suggestions are a custom combobox (the `Combobox` of `components/ui` chooses a value for a form and cannot take a pasted URL or free text); its list rows carry a documented lint exception for the ARIA pattern.
- While a path is started the search list's pick is the second page; the docked panel is the path card.

**Not done or not verified**
- The whole tab was not run on the real Eventus numbers: the Pages, panel and foot were seen on the 15 page mock crawl, and the canvas alone on the 387 page production graph. The hint, key and panel were not seen at 1440 by 900 or in the light theme.
- The mock's `T1 Money pages` style label is a tier name in the tab and was seen as `T1` only in the canvas harness.
- Glow on a night stage uses the dark tokens of the stage; `chart-positive` is resolved at `:root`, so on a night canvas under a light page theme the link green is the light theme's green (the same in the mock).
- No unit test for `use-map-changes.ts` paging (as in plan 13).

