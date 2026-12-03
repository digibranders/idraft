# WP-79 Site footprint web: implementation plan

Goal, decisions and acceptance: [WP-79](../../ai-visibility/work-packages/WP-79-site-footprint-web.md). The API is [WP-78](../../ai-visibility/work-packages/WP-78-site-footprint-api.md). Rules for every task: test first, one commit per task, `pnpm lint && pnpm typecheck && pnpm test <path>` for the files touched while working (one worker: `vitest --maxWorkers=1`), the full set (`pnpm test && pnpm format:check && pnpm build`) once at the end, tokens only, `type-*` utilities, no dashes in copy, read `docs/glossary/final-list.md` before any visible string.

Facts this plan relies on (from the repository on 2026-12-03; confirm each when the task opens it):

- `features/citations/` is the model: `board-screen.tsx`, `measures-strip.tsx`, `board-state.ts` (URL state), `board-reads.ts`, `board-text.ts`, `cited-pages/`, `gaps/`, `drawers/`, `index.ts`. Route files: `app/[workspace]/[project]/ai/citations/page.tsx` calls `citations-route.tsx` (`requireMembership`, `projectsOfMembership`); the Gaps tab is the sibling route. Tabs are routes rendered by `components/app/shell/tab-nav.tsx` (`variant="segmented"`).
- Queries: `lib/citations/board-queries.ts` (path constants, `Schemas[...]` types, `apiQuery(PATH, {params})`), `lib/api/keys.ts`. MSW: `mocks/handlers/citations-v2.ts`, `-model.ts`, `mocks/citations-v2-fixture.ts`, registered in `mocks/handlers/index.ts`.
- Navigation: `lib/navigation/registry.ts` (`NavKey` union and entry list; tests in `registry.test.ts` and `features/shell/project-shell.test.tsx`). Messages: one file, `apps/web/messages/en.json`, a namespace per feature.
- Shared pieces already exist: `components/app/metric/metric-strip.tsx`, `table/board-table.tsx`, `data-table/*`, `chart/{echart,chart-frame,bar-list,small-multiples}.tsx`, `inspector/*` with `lib/inspector/use-inspector-stepping.ts` and `use-focus-return.ts`, `page-toolbar/`, `engine/engine-logo.tsx`, `status/{empty-state,inline-error,refetch-bar}`.
- Project settings: `features/project-settings/` has the Internal links screen, the model for the switch of task 10.

## Task 1: Fixture and mock handlers from the captured read

Files: `mocks/site-footprint-fixture.ts`, `mocks/handlers/site-footprint.ts`, `site-footprint-model.ts`, their tests, `mocks/handlers/index.ts` (two lines).
Steps: build the fixture from `apps/web/design-preview/fp-raw.js` (the real read of 2026-12-02) in the response shape of WP-78 section 3, once the generated schema exists; until then in the shape of the WP-78 plan's data model. The model functions mirror the API counting rules, so the fixture's strip equals the preview's numbers. Tests: the six measures for both platforms (82, 108,930, 19, 46%, 199, 4 and 12, 1,645, 8, 50%, 42); pages sort and search; the four page states by a query flag of the handler (`disabled`, `market_unavailable`, `no_read`, `failed`).
Done when: handler tests pass.

## Task 2: Types, query factories and keys

Files: `lib/site-footprint/queries.ts`, `types.ts`, `lib/api/keys.ts` (a key family), tests.
Steps: one factory per route (`overview`, `pages`, `page`, `prompts`, `prompt`, `competition`, `first-party`, `refresh-estimate`) and one mutation for `refresh`, typed from `Schemas[...]` of the generated client, with the `keepPreviousData` convention of `source-queries.ts`. A test per factory for the key and the parameters.
Done when: tests pass and typecheck is clean.

## Task 3: Navigation entry, route files and tab routes

Files: `lib/navigation/registry.ts` (`site-footprint`, path `/ai/site-footprint`, group `ai`, permission `data:read`, status `live`, after `citations`), `registry.test.ts`, `features/shell/project-shell.test.tsx`, `messages/en.json` (nav label and the namespace skeleton), `docs/glossary/terms.md` if a new word is needed, route files `app/[workspace]/[project]/ai/site-footprint/{page,pages/page,prompts/page,competition/page,first-party/page}.tsx` and `site-footprint-route.tsx`.
Steps: tests that the entry appears once, in the AI group, after Citations, with the right permission; that each route file renders the screen for its tab and redirects a member without access as Citations does.
Done when: navigation, shell and route tests pass; the glossary test passes.

## Task 4: URL state, text and the screen shell

Files: `features/site-footprint/state.ts`, `text.ts`, `screen.tsx`, `index.ts`, tests.
Steps: `state.ts` parses and writes `platform`, `owner`, `q`, `sort`, `inspect`, `itab` with defaults and rejection of unknown values (a bad value falls back, never throws). `text.ts` holds the sentences that need numbers (the sample label "Showing 82 of 82", the market reason, the modeled note) and is tested for the empty and singular cases. `screen.tsx` renders the toolbar, the scope, the strip slot, the tab row and the tab body, and chooses one of the four states of D-5 before any table. Tests: state round trip; a pasted URL reproduces the view; each state renders its composed message and the right action.
Done when: tests pass.

## Task 5: Toolbar, market chip and measures strip

Files: `features/site-footprint/toolbar.tsx`, `measures-strip.tsx`, `measures-model.ts`, tests.
Steps: the platform select (Google AI Overview, ChatGPT), the read-only market chip with its reason in an info popover, the sample note, Export. The strip uses `MetricStrip` with six items: Answers citing you, AI search volume (modeled), Cited pages, Top two pages, Other cited domains, Seen in 30 days. Each item states its denominator or label; the top two share is "n/a" with a reason when there are no answers. Tests: the model maps the API response to the six items; null shares render "n/a"; the strip is hidden on the First-party tab.
Done when: tests pass; checked at 1280 by 720 that the header does not take half the page.

## Task 6: Overview tab

Files: `features/site-footprint/overview/*`, tests.
Steps: the trend chart (echart through `chart-frame`, with the note that months are noisy and direction should be read over several, plus a table version for screen readers), "Your pages AI cites most" (`bar-list`), "Cited in the same answers", the demand table of prompts, and the coverage matrix as a full-width card. No pie, no hand-picked tones. Tests: each card renders from the fixture; the chart's data table matches the series; the coverage matrix names the source of each cell and leaves the unavailable cells as text, not blanks.
Done when: tests pass; the chart does not collide with other charts on load (the registry trap found in the preview is checked, not assumed).

## Task 7: Pages tab and the page drawer

Files: `features/site-footprint/pages/*`, `drawers/page-drawer.tsx`, tests.
Steps: the "Your pages | Cited with you" toggle, search, sortable columns, share bars scaled to the top page, offset paging from the API. A row opens the drawer (tabs Prompts and Details) through `Inspector`, with stepping to the next and previous row and focus returned to the row on close. Tests: toggle and search write the URL; a sorted header sets `aria-sort`; the drawer opens from a pasted `inspect=` link; Escape closes and returns focus.
Done when: tests pass.

## Task 8: Prompts tab and the prompt drawer

Files: `features/site-footprint/prompts/*`, `drawers/prompt-drawer.tsx`, tests.
Steps: columns for demand (modeled), pages cited, sources and, for ChatGPT only, the searches ChatGPT ran (fan-out). The drawer has the Answer tab (the excerpt) and the Sources tab, with your pages marked. Tests: the fan-out column exists only for ChatGPT; the source list marks your pages; long answers truncate with a "show full excerpt" control that is reachable by keyboard.
Done when: tests pass.

## Task 9: Competition and First-party tabs

Files: `features/site-footprint/competition/*`, `first-party/*`, tests.
Steps: Competition: tracked competitors with answer counts next to yours in the same market, and the co-cited domains table. First-party: connection state of Search Console and Bing and only the figures the API returns (WP-78 task 2 decides which). An unavailable source is a composed state with the reason and the date it was checked, not an empty card. Tests: competitor rows come from the API and are never invented; the First-party tab never renders a figure the API did not return.
Done when: tests pass.

## Task 10: Paid-read controls and the project setting

Files: `features/site-footprint/refresh-dialog.tsx`, `last-read.tsx`, `features/project-settings/site-footprint-part.tsx` (next to the Internal links part), tests.
Steps: "Refresh now" calls `refresh-estimate`, shows the amount and the budget left, and sends `confirm_estimate_usd`; a 409 re-opens the dialog with the new amount; the button is hidden without `runs:trigger` and disabled while a read is active; the last read line shows its time, state, cost and rows stored against the provider's total. The settings part is a switch with the monthly cap read from the budget row and a link to Budgets for people with `budgets:manage`. Tests: the confirm flow, the 409 path, the hidden and disabled states, the switch writing the project setting.
Done when: tests pass.

## Task 11: End-to-end, design preview parity and the full run

Files: `apps/web/e2e/site-footprint.spec.ts`, the design preview (`fp.js` changes if the real page diverges for a reason worth keeping), `docs/20-frontend-specification.md` (as-built note).
Steps: one Playwright spec on the MSW fixture: open the page from the sidebar, switch platform, open a page drawer from a pasted link, run the confirm dialog. Then the full set in `apps/web` (`pnpm lint && pnpm typecheck && pnpm test && pnpm format:check && pnpm build`), run once. A side by side look at the preview and the app at 1280 by 720, 375 wide and in dark mode; list every difference and fix or document it.
Done when: all checks are green and the differences list is empty or explained.

## Order and parallelism

Tasks 1 to 4 in order. Tasks 5 to 9 can follow in any order, one at a time. Task 10 needs 4 and the API's `refresh` routes. Task 11 last. The API tasks 10 and 11 of WP-78 must be merged and `pnpm gen:api` committed before the fixture switches from its interim shape to the generated types.

## Open risks

- The First-party tab ships thin if the Search Console AI report is not readable through the API; the owner chose to keep the tab, so it ships as connection state only.
- The paid-read confirm dialog is a new pattern in the app. If the app has a shared confirm-cost dialog (screenshots may), task 10 reuses it; the first step of that task is to look.
