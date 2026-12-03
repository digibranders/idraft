# WP-79: Site footprint web (the page in the real app)

| Field | Value |
|---|---|
| Wave | X: owner request of 2026-12-02 |
| Kind | web |
| Status | new; the coordinator adds it to `docs/ai-visibility/tracker.json` |
| Branch and worktree | `ai/wp-79-site-footprint-web` in `.claude/worktrees/wp-79` (`infra/dev/wp-start WP-79 site-footprint-web`) |
| Depends on | [WP-78 site-footprint-api](WP-78-site-footprint-api.md) merged on develop with `pnpm gen:api` committed. Until then the page runs on MSW fixtures built from the same shape |
| Owner decisions | D-1 and D-2 of WP-78, plus all five tabs (accepted 2026-12-03). D-3 to D-6 of WP-78 and D-4 to D-7 below are proposed and wait for the owner's yes |
| Estimate | 11 Sonnet-agent tasks, about 8 hours with one task in flight |
| Detailed plan | [docs/superpowers/plans/2026-12-03-ai-wp-79-site-footprint-web.md](../../superpowers/plans/2026-12-03-ai-wp-79-site-footprint-web.md) |
| Design reference | `apps/web/design-preview/fp.js` (page), `fp-data.js` (numbers), route `#/footprint` on the preview server |

## 1. Goal

The Site footprint page of the design preview, in the real app, on real data: AI visibility group, after Citations, five tabs (Overview, Pages, Prompts, Competition, First-party reports), two drawers (page, prompt), a platform select (Google AI Overview, ChatGPT), a market chip that explains the data limit, the sample label, and the paid-read controls (Refresh now with its cost confirmation, the last read, the enable state).

The page follows the Citations template (T2): the strip on top, the tab row, tables for records, a right drawer for details. Every number carries its denominator or its "sample" and "modeled" label, as the preview does.

## 2. Decisions

| ID | Decision |
|---|---|
| D-1 | Route `app/[workspace]/[project]/ai/site-footprint/` with one sibling route per tab (`pages`, `prompts`, `competition`, `first-party`), the Overview as the index. Tabs are routes, rendered by `tab-nav.tsx` as on Citations |
| D-2 | Nav key `site-footprint`, group `ai`, permission `data:read`, placed after `citations`. The label comes from `messages/en.json` (namespace `siteFootprint`) after the glossary check |
| D-3 | URL state as in the preview: `platform`, `owner` (own or cited-with), `q`, `sort`, `inspect` and `itab` for the drawer. A reload and a pasted link reproduce the view |
| D-4 | The paid read is a plain button inside the toolbar: it first calls `refresh-estimate`, shows the amount and the budget left in a confirm dialog, and sends `confirm_estimate_usd`. It is hidden without `runs:trigger` and disabled while a read is active |
| D-5 | Four page states, each its own composed state and not a blank table: feature off (explains, links to the project setting for people who can change it), market not available (names the market and why), no read yet (offers Refresh now), read failed (inline error with the kind from the API) |
| D-6 | The First-party tab renders only what the API returns. Today that is the connection state of Search Console and Bing. The preview's sample figures are not in the real app |
| D-7 | The paid-read setting is a switch in the project settings screen, next to the Internal links part, with the monthly spend cap shown from the budget row |
| D-8 | The brand select sits first in the toolbar, then Platform, then the market, each showing only its value (no "Brand:" or "Platform:" label). It lists the own site, the tracked competitors and the added brands, each with a note (Your site, Competitor, Added), and ends with "Add a brand by domain..." which opens a dialog: one domain field, validated as typed (the address is cut to its domain, no www, no path), the cost said before anything is added, a count of "n of 5 brands added". A brand with no read shows its own state with what is already known (for a tracked competitor, its answer count from the competitor comparison), the cost, Read now, Remove brand (added brands only) and a way back. `brand` is in the URL; a drawer closes when the brand changes. The First-party tab says it covers the own site only for any other brand. The design preview already does all of this (`fp-brands.js`) |

## 3. Read first

- AGENTS.md, `AI_DEVELOPMENT_UI_RULES.md`, `DESIGN_SYSTEM.md` (tokens only, `type-*` utilities, MetricStrip instead of KPI cards, tables for records, no pies, no dashes in copy)
- `docs/glossary/final-list.md` and `src/lib/glossary/glossary-words.test.ts`; a new word goes into `docs/glossary/terms.md` first
- The detailed plan above, then `apps/web/design-preview/fp.js` and `fp-data.js`
- `apps/web/src/features/citations/` (screen, strip, state, reads, drawers), `lib/citations/board-queries.ts`, `mocks/handlers/citations-v2*.ts`
- `components/app/metric/metric-strip.tsx`, `components/app/table/board-table.tsx`, `components/app/chart/*`, `components/app/inspector/*`, `components/app/status/*`, `components/app/page-toolbar/`

## 4. Files this package owns

- `apps/web/src/features/site-footprint/**` (screen, strip, tabs, tables, drawers, state, reads, text, paid-read dialog)
- `apps/web/src/lib/site-footprint/**` (query factories, types from the generated schema)
- `apps/web/src/app/[workspace]/[project]/ai/site-footprint/**` (route files)
- `apps/web/src/mocks/handlers/site-footprint*.ts`, `mocks/site-footprint-fixture.ts` (built from the captured read of the preview so the numbers match the preview)
- Tests next to each file (Vitest and Testing Library) and one end-to-end spec under `apps/web/e2e/`

## 5. Leases it needs from the coordinator

- `apps/web/src/lib/navigation/registry.ts` (`NavKey` and the entry), its test, and `features/shell/project-shell.test.tsx`
- `apps/web/messages/en.json`: the `siteFootprint` namespace; `docs/glossary/terms.md` for new words
- `apps/web/src/mocks/handlers/index.ts`: two lines
- `apps/web/src/features/project-settings/`: the switch of D-7 (shares a screen with the Internal links part)
- `apps/web/src/lib/api/keys.ts`: the key family

## 6. Acceptance criteria

- On the MSW fixture built from the captured read, the screen shows the preview's numbers: 82 answers, 108,930 modeled volume, 19 pages, top two pages 46%, 199 other domains, 4 seen in 30 days (Google AI Overview); 12 answers, 1,645, 8 pages, 50%, 42 domains (ChatGPT)
- All four states of D-5 are tested, plus the loading skeleton shaped like the final layout
- Keyboard: tabs, sort headers, the platform select, drawer open and close with focus returned to the row; every control has a visible focus ring; the chart has a data table for screen readers
- Checked at 1280 by 720, at 375 wide and in dark mode; the header above the table does not take half the page
- The confirm dialog shows the estimate and the budget left, and the request carries the confirmed amount; a 409 for a stale estimate re-opens the dialog with the new amount
- No hand-picked tones, no raw hex, no dashes in copy; the glossary test passes
- `pnpm lint && pnpm typecheck && pnpm test && pnpm format:check && pnpm build` green in `apps/web`

## 7. Review

Per task: a fresh Sonnet reviewer reads the task, the diff and the matching part of `fp.js`, runs the task's tests and returns PASS or a numbered fix list. At the end: a second reviewer opens the page against the preview side by side and lists differences.

## 8. Commit and push

One commit per task. Rebase on `origin/develop`, then `git push origin HEAD:develop`. Never touch `main`. The design preview gets the same change first when the page changes (rule of 2026-12-02: every app UI change also lands in the preview).
