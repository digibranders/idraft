# Internal links, plan 13: Link map polish (web)

> **For agentic workers:** one Sonnet session, one task at a time, each task committed. Each of the two reviews (canvas, tab) is a read-only Sonnet subagent, never Opus or Fable. Targeted serial tests only (`pnpm vitest run <path> --maxWorkers=1`); the one map e2e spec; `pnpm build` once, at the end. No dev server or headless browser is left running.

**Goal:** Nine enhancements the owner approved to the Link map tab built by plans 11 and 12 (merged at `d20d5c51`): calmer links, fewer names, a card for a page with no link, a lens for why a page matters, a path view, a changes overlay, keyboard on the canvas, polished motion, a richer card.

Date: 2026-11-30. Branch `feat/link-map-polish`, worktree `.claude/worktrees/link-map-polish`, from `origin/develop`. Not merged, not released.

## How it is judged

The real Eventus crawl (389 live pages, 385 editorial links, 232 pages with no link) from `apps/web/design-preview/il-data-real.js`, folded as `il-map-layout.js` `buildGraph` folds it, drawn by the real `LinkMapCanvas` in headless Chromium at 1280 by 720 and 1440 by 900, light and dark. The throwaway that does it stays in the scratchpad and is never committed. The look is iterated until it reads cleanly.

## Decisions

- **P1 Calmer links.** At rest a link is thinner and fainter, and a link between two different groups is a curve bent towards the middle of the map and bundled with the others that join the same two groups (one control point per group pair, with a small spread by link), so the links between the same two clouds run as one fan and not as a thick band. A link inside one group stays a straight hairline. Links of the page in hand, pointed at or selected, stay as they are (straight, clear). One path per opacity stays the rule for speed.
- **P2 Names.** Names at rest come from a budget that grows with the zoom (a few names at 100 percent, more as the reader zooms), spaced so no two boxes overlap, with names of pages in the light first. Group captions are reserved first. Zoom adds names progressively.
- **P3 A page with no link.** Its card says "No page links to this one, and it links to no page." (`internalLinks.map.cardNoLinks`), the page stays in its cloud lit with the card, no fan opens (already so for the layout; the card and the live region are what is added).
- **P4 Lens.** Add "Most links in" (`topIn`: the 10 percent of pages with the most links in, at least 5 and at most 30, none with 0). A lens also sets the size of a dot: the active lens decides emphasis (`MapLens` to a size scale in a pure function `lensScale`). Tier 1 pages get a thin ring when the lens is "Most links in" only (kept clean: one ring, no ring elsewhere). `mhl` carries it as before.
- **P5 Path.** Client side. The graph response already holds every drawn link of the crawl (up to 3,000 pages), and the existing backend path read (`/paths`) answers home to a page only, so a breadth first search on the graph model (`map-path.ts`, `shortestPath`) answers any two pages. The links followed are the ones drawn (editorial, or editorial and auto-generated as the toolbar says); the card says which. "Find a path to..." on the card starts it (`mfrom` in the address is the first page, `mto` the second); the second page is chosen by clicking a page on the map or by the search box; the hops and the pages are listed in the card; "no path" is a message; Escape or Clear ends it.
- **P6 Changes since the last crawl.** A toggle "Changes" at the foot (`mch=1`). Route: the existing reads only, no backend change. Lost links come from `changeLinksQuery` (`change=lost`, editorial, `only=all`) read page by page (200 rows, at most 10 pages) and drawn as a faint dashed line when both ends are on the map; added pages come from `pagesQuery` with `include=changes` read page by page (200 rows, at most 15 pages, stopping once the summary's `pages_added` are found) and drawn with a ring. Both reads start only when the toggle is on. The note says when a read was cut.
- **P7 Keyboard.** The host is `tabindex=0`, `role="application"` is not used (it hides content from readers); it stays a focusable group named "Map of internal links ..." with a visible `focus-visible` ring and an `aria-live=polite` region that says the selected page. Arrow keys move the selection to the nearest linked page in that direction (of the pages it links with, else of every page on the map); Enter selects the page the last arrow reached or opens the fan of the focused page; Escape lets go; plus and minus zoom. Pure part: `nearestInDirection` in `map-keys.ts`.
- **P8 Motion.** Keep the intro (clouds spread from their middles, off for reduced motion). The camera eases into the fan (the view recentres on the fan) and back out (to the view it had), with the existing spring and the 9 per second ease, instant for reduced motion.
- **P9 Card.** Tier, links in and out, and from the existing page read (`pageDetailQuery`, the inspector's own read): depth (`click_depth`), best rank among its tracked keywords (`extras.keywords`), citations (`extras.citations.total`). A figure the read does not give is left out, never shown as 0.

## Tasks, in order

1. **Pure modules (TDD).** `map-path.ts`, `map-keys.ts`, `map-bundle.ts` (group pair control points), `map-lens.ts` additions (`topIn`, `lensScale`), `map-names.ts` (the name budget and no-overlap choice, moved out of the engine). Files: `src/lib/internal-links/*.ts` and tests.
2. **Draw and canvas, links and names.** Bundled links, calmer base, names budget, size by lens, rings (added pages, tier 1), dashed lost links, path highlight. Files: `draw-map.ts`, `link-map-canvas.tsx`, their tests.
3. **Canvas, keyboard, live region, camera ease.** Files: `link-map-canvas.tsx`, test.
4. **Look on the real crawl.** Throwaway harness in the scratchpad; iterate on 1 to 3 until it reads cleanly. Commit what changed.
5. **Review of the canvas (Sonnet, read only).** Fix what it confirms.
6. **The tab: lens menu, card (no links, details, path), Changes toggle and reads, path state in the address.** Files: `map-tab.tsx`, `map-card.tsx`, `map-toolbar.tsx`, `map-foot.tsx`, `use-map-changes.ts`, `url-state.ts`, `messages/en.json`, `docs/glossary/terms.md` if a word is new, tests.
7. **E2E spec, design system and spec text, speed measurement.** `e2e/flows/internal-links-map.spec.ts`; `docs/design-system/15` 13.1 and `25` 14.19; spec 7.11; this plan's "Built, with notes".
8. **Review of the tab (Sonnet, read only).** Fix what it confirms.
9. **Finish.** `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, targeted vitest, the one e2e spec, `pnpm build`, push.

## Open points

- A page added since the last crawl is exact only for pages the Pages list returns (live, not variants).
- Lost links beyond 2,000 are not drawn (the note says so).

## Built, with notes

Built on 2026-11-30 by one Sonnet session, one task at a time. Two read-only Sonnet reviews (canvas, then tab); every confirmed finding was fixed.

**Judged on the real Eventus crawl** (389 pages, 385 editorial links, 232 pages with no link, folded as `il-map-layout.js` folds it, drawn by the real `LinkMapCanvas` in headless Chromium at 1280 by 720 and 1440 by 900, light and dark, by a throwaway outside the repository). The tier view no longer shows heavy bands: links between clouds are curves that run as fans (T2 to T3 still has a darker waist where about 100 links share one gap, but it reads as a bundle). At 100 percent zoom 6 to 14 names show and none covers another; at 250 percent about 75 show. The fan names no longer overlap.

**What changed from the plan**

- P1: quiet links are 0.7 px at 13 percent (was 1 px at 22), curved between groups by `map-bundle.ts`; straight in a fan and while a page or a cloud is dragged.
- P2: `map-names.ts` (budget `12 * zoom^2`, 6 to 300); the name pass also keys on the pan, so names follow the view.
- P4: the lens also sets dot size (1.7 and 0.8 times) through the `weights` prop, set in `retarget()` without re-laying the clouds.
- P5: client side breadth first search (`map-path.ts`) over the graph's drawn links. The existing `/paths` read answers from the home page only, so it could not serve two arbitrary pages and no endpoint was added. The pages stay reachable while a path is shown, so another second page can be picked.
- P6: **no backend change.** Lost links: `changeLinksQuery` (`lost`, editorial, 200 rows a window, at most 10 windows). Added pages: `pagesQuery` with `include=changes`, `is_new`, cursor windows of 200 until the summary's `pages_added` is found, at most 15 windows. Both only while `mch=1`.
- P7: the host is a focusable `role="group"` (the canvas stays `aria-hidden`), with the live region beside it. Arrow keys, Enter, plus and minus on the focused map; the keyboard cursor is the keyboard's only (a click clears it). The existing `getByRole('img')` queries became `group`.
- P8: the camera eases in to a fan (centred on the page, zoom held between 70 and 160 percent) and back to the view the reader had; the intro stays.
- P9: the card adds clicks from the home page, best rank and citations from `pageDetailQuery` (the inspector's own read), each only where the read has a figure.
- `mpage` is ignored while a path is started, and `mto` without `mfrom` means nothing.

**Speed** (headless Chromium 1440 by 800, 3,000 pages and 6,000 links, 12 groups, throwaway): 60.0 frames a second with p95 16.7 ms and worst 16.8 ms during idle, pointer movement, a pan, a zoom in, a zoom out and fit; opening a fan (eased camera) 59.2 with one 33 ms frame, closing it 60.0.

**Not done or not verified**

- The Changes overlay was only judged on a synthetic set of added pages and lost links (the Eventus export has one crawl and so nothing to compare); the reads were tested against the mock world, not a real crawl.
- A page added since the last crawl is exact only for pages the Pages list returns (live, no variants).
- A name can still sit on a neighbouring dot (names avoid names, not dots).
- Lost links are always editorial: with auto-generated links drawn, a link lost as editorial but still present as auto-generated shows both lines.
- No unit test for `use-map-changes.ts` paging (covered by the mock world in the tab and e2e tests only).
- `apps/web/AGENTS.md` does not exist; the root `AGENTS.md` was read.
