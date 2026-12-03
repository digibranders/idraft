# WP-79: Site footprint web (the page in the real app)

| Field | Value |
|---|---|
| Wave | X: owner request of 2026-12-02 |
| Kind | web |
| Status | new; the coordinator adds it to `docs/ai-visibility/tracker.json` |
| Branch and worktree | `ai/wp-79-site-footprint-web` in `.claude/worktrees/wp-79` (`infra/dev/wp-start WP-79 site-footprint-web`) |
| Depends on | [WP-78 site-footprint-api](WP-78-site-footprint-api.md) merged on develop with `pnpm gen:api` committed. Until then the page runs on MSW fixtures built from the same shape |
| Owner decisions | D-1 and D-2 of WP-78, plus all five tabs (accepted 2026-12-03). owner answers of 2026-12-03 in WP-78 section 10 (monthly reads for every brand, First-party tab in full, chart style confirmed). D-3 to D-5 and D-8 of WP-78 and D-4, D-5, D-7 and D-9, D-10 below are still proposals |
| Estimate | 11 Sonnet-agent tasks, about 8 hours with one task in flight |
| Detailed plan | [docs/superpowers/plans/2026-12-03-ai-wp-79-site-footprint-web.md](../../superpowers/plans/2026-12-03-ai-wp-79-site-footprint-web.md) |
| Design reference | `apps/web/design-preview/fp.js` (page), `fp-data.js` (numbers), `fp-brands.js` (brand list and add dialog), `fp-charts.js` (column charts), `page-tabs.js` (tabs), route `#/footprint`; as on origin/develop at `22fb81e4`, reviewed against this package on 2026-12-03 |

## 1. Goal

The Site footprint page of the design preview, in the real app, on real data: AI visibility group, after Citations, five tabs (Overview, Pages, Prompts, Competition, First-party reports), two drawers (page, prompt), a brand select, a platform select (the shared list, All platforms by default), a market chip that explains the data limit, the sample label, and the paid-read controls (Refresh now with its cost confirmation, the last read, the enable state).

The page follows the Citations template (T2): the strip on top, the tab row, tables for records, a right drawer for details. Every number carries its denominator or its "sample" and "modeled" label, as the preview does.

## 2. Decisions

| ID | Decision |
|---|---|
| D-1 | Route `app/[workspace]/[project]/ai/site-footprint/` with one sibling route per tab (`pages`, `prompts`, `competition`, `first-party`), the Overview as the index. Tabs are routes, rendered by `tab-nav.tsx` in its default `underline` variant (the Competitors look, as the preview does), in their own row above the content and not inside a panel bar. Citations today uses the `segmented` variant (WP-77); moving it is [WP-80](WP-80-chart-and-tab-style-port.md), and the Site footprint page does not wait for it |
| D-2 | Nav key `site-footprint`, group `ai`, permission `data:read`, placed after `citations`. The label comes from `messages/en.json` (namespace `siteFootprint`) after the glossary check |
| D-3 | URL state as in the preview: `brand`, `platform`, `owner` (own or cited-with), `q`, `sort`, `inspect` and `itab` for the drawer. A reload and a pasted link reproduce the view; a drawer closes when the brand changes |
| D-4 | The paid read is a plain button inside the toolbar: it first calls `refresh-estimate`, shows the amount and the budget left in a confirm dialog, and sends `confirm_estimate_usd`. It is hidden without `runs:trigger` and disabled while a read is active |
| D-5 | Four page states, each its own composed state and not a blank table: feature off (explains, links to the project setting for people who can change it), market not available (names the market and why), no read yet (offers Refresh now), read failed (inline error with the kind from the API) |
| D-6 | The First-party tab renders only what the API returns. Today that is the connection state of Search Console and Bing, and for any brand other than the own site the sentence that it covers the own site only. The tab is built in full (owner answer of 2026-12-03): the layout of the preview (Search Console impressions with countries and devices, Bing citations and sample queries) on real figures from WP-81. Until WP-81 is merged the tab runs on MSW fixtures in that shape and shows the connection state against the real API; the preview's sample figures are never shown as real |
| D-7 | The paid-read setting is a switch in the project settings screen, next to the Internal links part, with the monthly spend cap shown from the budget row |
| D-8 | Brands (owner request of 2026-12-03). The brand select sits first in the toolbar, then Platform, each showing only its value (no "Brand:" or "Platform:" label). The read-only market chip is not in the toolbar from md up: it sits in the top bar before the location slot (owner request of 2026-12-03, `cc2f8cae`), and stays in the toolbar below md. It lists the own site, the tracked competitors and the added brands, each with a note (Your site, Competitor, Added), and ends with "Add a brand by domain...", which opens a dialog: one domain field, validated as typed (the address is cut to its domain, no www, no path), the cost said before anything is added, a count of "n of 5 brands added". The list comes from `GET brands` and is shared by the project; adding and removing need `projects:write`, so the control is hidden without it. A brand with no read shows its own state with what is already known (for a tracked competitor, its answer count from the competitor comparison), the cost, Read now (the confirm dialog of D-4, `runs:trigger`), Remove brand (added brands only) and a way back. `brand` is in the URL; the page wording follows the brand (the domain instead of "you"). The First-party tab says it covers the own site only for any other brand. The preview already does all of this (`fp-brands.js`); it keeps the list in localStorage, the app keeps it with the project |
| D-9 | Platform select: the shared list of the other AI pages (All platforms, ChatGPT, Gemini, Google AI Mode, Google AI Overview), All platforms by default, no "Platform:" label. Gemini and Google AI Mode render the composed state "No data for this platform" and say the data source holds only Google AI Overview and ChatGPT. Under All platforms answers and pages add up, modeled demand is never added: the strip shows it per platform ("109K · 1,645"), a table cell shows "n/a" with the reason in its tooltip, and the Pages and Prompts tables get a Platform column. Availability and the null volume come from the API (WP-78 D-8) and are not decided in the browser |
| D-10 | Overview cards, all on real data (WP-78 overview route): Answers citing you by month (with a Table toggle), Modeled AI search volume by month (one chart per platform, each on its own scale), Whose pages these answers cite (ring: yours, a tracked competitor's, other), Answers by platform (ring, All platforms only), Parts of your site AI cites, Answers by modeled demand (four bands), When the sample last saw these answers (by month), Your pages AI cites most, Cited in the same answers, What each source covers, Prompts with the most demand that cite you. Every chart has a table version; every chart takes the style decided in WP-80 and, until then, the current flat style |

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

- On the MSW fixture built from the captured reads, the screen shows the preview's numbers. For the own site: 82 answers, 108,930 modeled volume, 19 pages, top two pages 46%, 199 other domains, 4 seen in 30 days (Google AI Overview); 12 answers, 1,645, 8 pages, 50%, 42 domains (ChatGPT). Under All platforms: 94 answers, no summed volume, "109K · 1,645" per platform. For the added brand cleanstart.com: 9 Google AI Overview answers with 7,710 modeled volume and 4 ChatGPT answers with 17
- Brands: the select lists own site, competitors and added brands; adding validates, refuses the own site, a duplicate and a sixth brand; a brand with no read shows its not-read state; changing the brand closes the drawer and resets the page; Read now runs the confirm dialog
- All four states of D-5 are tested, plus the loading skeleton shaped like the final layout
- Gemini and Google AI Mode show "No data for this platform"; the Platform column and "n/a" volume appear only under All platforms
- Keyboard: tabs, sort headers, the platform select, drawer open and close with focus returned to the row; every control has a visible focus ring; the chart has a data table for screen readers
- Checked at 1280 by 720, at 375 wide and in dark mode; the header above the table does not take half the page
- The confirm dialog shows the estimate and the budget left, and the request carries the confirmed amount; a 409 for a stale estimate re-opens the dialog with the new amount
- No hand-picked tones, no raw hex, no dashes in copy; the glossary test passes
- `pnpm lint && pnpm typecheck && pnpm test && pnpm format:check && pnpm build` green in `apps/web`

## 7. Review

Per task: a fresh Sonnet reviewer reads the task, the diff and the matching part of `fp.js`, runs the task's tests and returns PASS or a numbered fix list. At the end: a second reviewer opens the page against the preview side by side and lists differences.

## 8. Commit and push

One commit per task. Rebase on `origin/develop`, then `git push origin HEAD:develop`. Never touch `main`. The design preview gets the same change first when the page changes (rule of 2026-12-02: every app UI change also lands in the preview).
