# WP-80: Chart and tab style port (design preview to the real app)

| Field | Value |
|---|---|
| Wave | X: owner request of 2026-12-03 (made while building the Site footprint preview) |
| Kind | web, plus design-system docs |
| Status | unblocked: the owner confirmed Q-1 (keep the style) and Q-3 (move the other segmented tabs too) on 2026-12-03; Q-2 stays as proposed (bars and columns only). The coordinator adds it to `docs/ai-visibility/tracker.json` |
| Branch and worktree | `ai/wp-80-chart-tab-style` in `.claude/worktrees/wp-80` |
| Depends on | none; independent of WP-78 and WP-79, which build with the current components and pick the style up through shared pieces |
| Estimate | 6 Sonnet-agent tasks, about 5 hours with one task in flight |
| Design reference | `apps/web/design-preview/preview.css` (`.bar-column`), `fp-charts.js` (`columnsOption`), `aiov-parts.js` (`barList`), `page-tabs.js` (`TAB_BAR`, `tabClass`), as on origin/develop at `22fb81e4` |

## 1. What the preview changed

1. **Bars and column charts.** Bars use a column look: solid at the top, fading to 70 percent at the bottom, a soft shadow in the bar's own colour, a rounded tip (`.bar-column`). The ECharts columns of the Site footprint page do the same (`columnsOption`). The shared `barList` of the AI visibility pages uses it, so the Share of voice and top-domain cards changed too, and the old `bar-cylinder` CSS was removed from the preview.
2. **Page tabs.** Underlined text tabs as on Competitors (`TAB_BAR`, `tabClass`) on Site footprint, Citations, Cannibalization, Issues, Pages, Internal links and the page drawer of Internal links. Citations, Cannibalization and Issues moved their tabs out of the table panel bar into their own row above the panel (Issues hides that row while one check is open); Pages and Internal links have the tab row first, with context and actions below.

## 2. Decisions that are the owner's

| ID | Question | Why it is open |
|---|---|---|
| Q-1 | Keep the gradient and soft shadow style for bars and charts? | `docs/design-system/15-data-visualization.md` says since 2026-11-26 that no mark has a glow, a shadow, a drop shadow or a gradient; `AI_DEVELOPMENT_UI_RULES.md` (rule 12 and the banned list) and `DESIGN_SYSTEM.md` agree, and `DESIGN_SYSTEM.md` line 69 still says "cylinder bars" and "smooth gradient lines", which is already out of step with doc 15. The owner chose the new look in the preview on 2026-12-03 ("just do it like we just did in the design preview") after seeing it. The preview now holds two looks: the column look on bars and column charts, and the flat look on lines, rings and the stacked columns of `aiov-rich.js` |
| Q-2 | Which charts take the style? | Proposed: bars and columns only (the preview's current state). Lines, rings and sparklines stay flat. If the owner wants all of them, the preview has to change first |
| Q-3 | Move the segmented tabs of the other pages to underline too? | The preview did it for the seven pages above. In the real app `variant="segmented"` is also used by `page-search/panel/breakdown-tabs.tsx` and `costs/cost-breakdown.tsx`, which the preview did not change. Proposed: the seven pages of the preview only; the other two are left until the owner says |

Answers of 2026-12-03: Q-1 yes, Q-3 yes (task 4 also covers `page-search/panel/breakdown-tabs.tsx` and `costs/cost-breakdown.tsx`; the preview must change those two pages first, per the rule of 2026-12-02), Q-2 as proposed.

## 3. Tasks (after a yes to Q-1)

1. **Docs.** Rewrite `docs/design-system/15-data-visualization.md` section 1a (lines 18 to 27 and the matching rows of the later tables: Cylinder bars, Stacked columns, crosshair and area rows as decided in Q-2), `AI_DEVELOPMENT_UI_RULES.md` (rule 12 and the banned list), and `DESIGN_SYSTEM.md` (item 9). State the exact bar spec: height 14 px, radius 3 px 8 px 8 px 3 px, fill from the colour to 70 percent, shadow `0 4px 10px` at 35 percent of the bar colour, width transition 700 ms that stops for reduced motion. Done when the three documents agree with each other and with the preview.
2. **Bar token and utility.** Replace `bar-cylinder` in `apps/web/src/styles/globals.css` by a `bar-column` utility with the same spec in tokens (colour from a custom property, no hex). Update `features/ai-overview/cards/competitors/parts/competitor-bars.tsx` and `components/app/chart/bar-list.tsx` and their tests. Done when no `bar-cylinder` remains and the bar-list tests pass.
3. **ECharts columns.** Port `columnsOption` into the echart wrappers under `components/app/chart/` (`stacked-columns-chart.tsx` keeps its flat 100 percent column unless Q-2 says otherwise): a vertical fade from 1 to 0.7 of the token, a shadow of 10 px blur and 4 px offset at 35 percent of the token, a top radius of 6 px, entrance motion that stops for reduced motion, and the data table kept for screen readers. Tests cover the option object for light and dark and for the reduced-motion case.
4. **Tabs, the seven pages.** In `internal-links-screen.tsx`, `pages-page/pages-tab-strip.tsx`, `issues/issues-screen.tsx`, `citations/board-screen.tsx`, `cannibalization/cann-screen.tsx` and the page drawer of Internal links, change `variant="segmented"` to the default `underline` variant and move the tab row to its own row above the panel, as the preview did (Issues hides it while one check is open). The `count` prop of the segmented variant (WP-77) needs an underline equivalent first; the first step is to check whether `tab-nav.tsx` already has one. Citations changes a WP-77 decision, so its parity spec is edited in the same commit.
5. **Contrast and states.** Check the new bars and tabs at 1280 by 720, 375 wide and in dark mode, with the focus ring, hover and the selected tab on every page of task 4. The preview was only checked at 457 px wide, so this task is also the first real check of the layout changes.
6. **Preview cleanup.** Fix `vendor/logos/undefined.svg` returning 404 on load (some page asks for an engine logo with no name; the Site footprint code is not the cause as far as can be told), and re-check that a direct load of `#/ai` draws its charts (`comp.js` calls `disposeCharts` at load; the footprint page works around it by drawing again on window load).

## 4. Files this package owns

`apps/web/src/styles/globals.css` (the bar utility), `components/app/chart/**`, the screens named in task 4, `features/ai-overview/cards/competitors/parts/competitor-bars.tsx`, the three style documents, and tests next to each file.

## 5. Acceptance

- The three style documents say the same thing and match the preview
- No `bar-cylinder`, no raw hex, no hand-picked tone
- Every changed chart still has its table version; reduced motion stops every entrance
- Tabs: keyboard order, the selected state and the focus ring are unchanged in behaviour on all seven pages
- `pnpm lint && pnpm typecheck && pnpm test && pnpm format:check && pnpm build` green in `apps/web`

## 6. Commit and push

One commit per task, rebased on `origin/develop`, `git push origin HEAD:develop`. Never touch `main`. Preview first, app second, as the rule of 2026-12-02 says.
