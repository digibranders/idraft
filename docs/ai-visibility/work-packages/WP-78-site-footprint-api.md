# WP-78: Site footprint API (LLM Mentions read, storage, routes)

| Field | Value |
|---|---|
| Wave | X: owner request of 2026-12-02 (site-wide AI visibility, beyond tracked prompts) |
| Kind | backend |
| Status | new; the coordinator adds it to `docs/ai-visibility/tracker.json` |
| Branch and worktree | `ai/wp-78-site-footprint-api` in `.claude/worktrees/wp-78` (`infra/dev/wp-start WP-78 site-footprint-api`) |
| Depends on (merged on develop first) | none; builds on the site crawl scheduling pattern and the cost ledger already on develop |
| Blocks | [WP-79 site-footprint-web](WP-79-site-footprint-web.md) |
| Owner decisions | D-1 and D-2 accepted by the owner on 2026-12-03 (monthly read plus Refresh now; the project's own market; all five tabs). owner answers of 2026-12-03: every brand is read monthly (D-7), the First-party tab is built in full (D-6), no Ahrefs (D-9 is dropped), the chart style is confirmed (WP-80). D-3 to D-5 and D-8 are still proposals |
| Estimate | 12 Sonnet-agent tasks, about 9 hours with one task in flight |
| Detailed plan | [docs/superpowers/plans/2026-12-03-ai-wp-78-site-footprint-api.md](../../superpowers/plans/2026-12-03-ai-wp-78-site-footprint-api.md) |
| Design reference | `apps/web/design-preview/fp.js`, `fp-data.js`, `fp-brands.js`, `fp-charts.js`, `fp-data.check.mjs`, as on origin/develop at `22fb81e4` (the preview was reviewed against this package on 2026-12-03) |

## 1. Goal

Show a project's whole-site footprint in AI answers: every answer in DataForSEO's LLM Mentions dataset that cites the project's domain, whether or not the project tracks that prompt. The design preview already shows it, number for number, from one real read of eventussecurity.com. This package makes the numbers real: a paid read that runs monthly (plus a manual "Refresh now"), tables that store it, and read routes that return what the page shows.

What the data is, and is not (docs/07 section 9, extended on 2026-12-02):

- DataForSEO's own database of AI answers. Platforms: Google AI Overview (94 locations) and ChatGPT (United States, English only). No AI Mode, Gemini, Perplexity or Copilot.
- A modeled sample, refreshed by the provider about every 60 days. `ai_search_volume` is modeled demand, and the Google and ChatGPT figures come from different algorithms, so they are never added together.
- It is not our observation. It never feeds Mention Rate, Citation Rate, share of voice or any trend of the tracked-prompt pages. It has its own page and its own tables.

## 2. Decisions

| ID | Decision | Why |
|---|---|---|
| D-1 | A scheduled read once a month per project, slotted like the site crawl, plus a manual "Refresh now" that shows the estimated cost and needs the caller to confirm that amount | The provider's data changes about every 60 days; weekly reads would buy the same rows |
| D-2 | Market per project: Google AI Overview in the project's default location and language; ChatGPT fixed to United States English and shown with that limit. A project with no default location or language, or in a market the provider has no data for, gets an explicit "not available" state and no spend | No pooling of markets; no paying for the wrong one |
| D-3 | New cost workload `llm_mentions` in its own budget group `llm_mentions` (channel `ai`), a project setting `site_footprint.enabled` (default false) and a global flag `footprint_enabled` (default false). A budget row of group `pause`, a limit of 0 or a missing estimate blocks the read | Reuses the guard the site crawl uses; nothing is spent until an owner turns it on |
| D-4 | Estimates use the row cap, not a typical count: $0.10 per call plus $0.001 per row requested, summed over the calls of one read | A budget check that assumes a small site would let a large one overspend |
| D-5 | Search results are capped per platform (default 300 answers). The routes always return the stored count next to the provider's total, so the page can say "Showing 82 of 82" or "Showing the 300 highest-demand answers of 1,240" | Honest denominators, bounded cost |
| D-6 | The First-party reports tab is built in full with real data (owner answer of 2026-12-03): Search Console generative AI impressions (by country, device, date, page) and Bing AI Performance (citations, sample grounding queries, pages), for the own site only. Task 2 decides how each is read; if an API does not expose a report, the report is read the only way it can be (named in the spike) or the owner is asked, and nothing is faked. Work after task 2 is its own package, WP-81 (section 10) | Design rule: no fabricated numbers in the real app |
| D-7 | Brands (owner request of 2026-12-03). The page looks at a brand: the project's own site by default, the competitors the project tracks, and up to 5 more sites added by domain on this page only, so another site can be checked without a new workspace or project. **Every table, read, budget line and route is keyed by (project, brand domain).** **Every brand in the list is read monthly** (owner answer of 2026-12-03): the own site and every added brand get a monthly slot, and Refresh now (with the confirmed estimate) reads one brand earlier. A tracked competitor is not read on a schedule: it is a brand without a read until someone reads it; until then the page shows the answer count already stored from the own site's `multi_target_metrics` call. The list of added brands lives in `ai.footprint_brands` (one row per project and domain, unique on both, at most 5 per project, counted inside the insert transaction), is shared by everyone in the project and is added or removed with `projects:write`. Search Console and Bing report on the own site only; for any other brand `first-party` answers `own_site_only`. Proposed by the author, waits for the owner's yes | Each brand is a paid read of up to about $1.90; the limit of 5 and the budget row keep spend bounded (up to about $1.90 times 6 brands a month, about $11.40, per project at the worst case). Added brands are not workspace data, so they need no seat or project |
| D-8 | Platform scope. `platform` takes the app's own engine identifiers (`all`, `chatgpt_web`, `google_ai_overview`, `gemini_web`, `google_ai_mode`, the list the other AI pages use; task 10 confirms the exact enum) and defaults to `all`. The source holds only Google AI Overview and ChatGPT: the other two return `in_source: false` with the reason and no numbers. For `all`, answers and pages add up (an answer is counted once per platform it is in), **modeled AI search volume is never added** (two algorithms): the overview returns `volume: null` plus `volume_by_platform`, a row of `pages` under `all` has `volume: null` and a `platforms` list, and a row of `prompts` (and the prompt drawer) keeps its own modeled `volume` with its one platform in `platforms`, because a prompt belongs to one platform and sums nothing (owner decision 2026-12-03). The overview always lists the availability of all five choices so the select can show them. Proposed by the author | Matches the shared platform select of the other pages; no sum of two unlike numbers |
| D-9 | One source per read. `ai.footprint_reads.source` is `dataforseo_llm_mentions` today. Another source would be another value with its own reads and never summed with this one. Ahrefs Brand Radar is not planned (owner answer of 2026-12-03: not for now) | Keeps the door open without paying for it now |

## 3. Routes

Eight `data:read` routes (seven below plus `brands`), `refresh-estimate` and three write routes (`refresh`, and `POST` and `DELETE` of `brands`) under `{P}/ai/site-footprint` (`{P}` is `/api/v1/workspaces/{workspace_id}/projects/{project_id}`). The prefix is `site-footprint`, never `fp`, which already means first party (`api/fp`, schema `fp`).

| Route | Feeds |
|---|---|
| `GET site-footprint` | The six measures of the strip for the chosen platform scope; the availability of all five platform choices (D-8); the monthly trend and, per platform, the modeled volume by month; `source_mix` (source links that are yours, a tracked competitor's, anyone else's, as counts and shares, null with no links); `sections` (parts of your site that answers cite: label, answers, pages); `demand_bands` per platform (under 100, 100 to 999, 1,000 to 9,999, 10,000 or more, answers in each); `last_seen_months` per platform (answers by the month the sample last recorded them, empty months as 0); `answers_by_platform`; the market and its reason; the coverage matrix; the last read (time, state, cost, rows stored against the provider's totals); the feature state (disabled, no market, not read, ready) |
| `GET site-footprint/pages` | Pages tab: `scope=own` (your pages with answers, modeled demand, first and last seen, `platforms`) or `scope=cited-with` (other sites' pages in the same answers, with the domain and its owner: you, tracked competitor, other); offset pages; sort and search on the server |
| `GET site-footprint/pages/{page_id}` | Page drawer: the prompts that cite the page, and the page's details |
| `GET site-footprint/prompts` | Prompts tab: answers citing the site with `platforms`, demand (null under `all`), pages cited, sources, and fan-out queries for ChatGPT |
| `GET site-footprint/prompts/{answer_id}` | Prompt drawer: the answer excerpt and its sources with your pages marked |
| `GET site-footprint/competition` | Tracked competitors with their answer counts in the same market, and the domains cited in the same answers |
| `GET site-footprint/first-party` | Connection state of Search Console and Bing, and real figures only when the integration returns them |
| `GET site-footprint/refresh-estimate` | The worst-case cost of one read now, with the budget headroom (`runs:trigger`) |
| `POST site-footprint/refresh` | Queues a manual read. Body carries `confirm_estimate_usd`; a stale or missing amount is a 409 problem. One active read per project (`runs:trigger`) |

Brands (D-7): every route above takes `brand` (a domain; default the project's own site) and returns the brand it answered for. Two more routes: `GET site-footprint/brands` (the own site, the tracked competitors and the added brands, each with its kind, its last read and its state, and `added` against the limit of 5) and `POST` and `DELETE site-footprint/brands` (add or remove a brand by domain, `projects:write`; the domain is normalised as the preview does: scheme, `www.`, path and trailing dot dropped, lower case, a valid host with a public suffix; the own site, a duplicate or a sixth added brand is a problem document; removing a brand keeps its past reads for the cost history and hides them). A brand with no read returns the state `no_read` with what is already known (for a tracked competitor, its stored answer count) and the estimate, and spends nothing. `POST refresh` takes the `brand`; a read for a brand that is neither the own site, a tracked competitor nor an added brand is a 404, so no one can spend on an arbitrary domain.

Shared parameters: `brand` (D-7), `platform` (D-8; default `all`), `q` (search, max 200, printable), `sort` (a `Literal`, `-` prefix for descending), `offset` and `limit` (default 50, max 200). Unknown query parameters are a 422, as everywhere.

## 4. Read first

- AGENTS.md and CLAUDE.md (develop only, never `main`, checks before handover, working beside other sessions)
- docs/07-dataforseo-ai-integration.md sections 8 to 10; docs/04-data-model.md around `ai.external_mention_snapshots` (a sketch with JSONB rows only; this package needs structured rows)
- The detailed plan above, then `apps/web/design-preview/fp-data.js` (the counting the routes reproduce) and `fp-data.check.mjs`
- `backend/src/idraft/collectors/crawl_runs.py` and `crawl/schedule.py` (queue, post, budget check, cost event, monthly slot, in-flight guard)
- `backend/src/idraft/collectors/budget.py`, `domain/workloads.py`, migration `0025_internal_links.py` (adding a workload and its CHECK constraints)
- `backend/src/idraft/providers/dataforseo/on_page.py` and `screenshot.py` (direct-client endpoints), `client.py` (`FAMILY_LIMITS`, `call(..., sending=True)`), `errors.py`
- `backend/src/idraft/api/ai/citation_board*.py` and `api/ai/screenshots.py` (route, service and repository shape; `BudgetExceededError`)
- `docs/glossary/final-list.md` before naming any field that reaches the web

## 5. Files this package owns

- `backend/src/idraft/providers/dataforseo/llm_mentions.py` (new; no database imports, per the import contract)
- `backend/src/idraft/collectors/footprint_runs.py`, `footprint_ingest.py`, `crawl/`-style `footprint_schedule.py` (new)
- `backend/src/idraft/domain/footprint.py` (new, pure: counting rules, owner classification, page normalisation)
- `backend/src/idraft/api/ai/site_footprint*.py`, `backend/src/idraft/api/schemas/ai_site_footprint.py` (new)
- Migration `0052_site_footprint.py` (the next free revision after `0051`) for the six tables, the cost workload and budget group CHECK changes, and the price-book rows
- Tests under `backend/tests/providers/dataforseo/`, `backend/tests/collectors/`, `backend/tests/domain/`, `backend/tests/api/ai/` (`site_footprint_support.py`, `test_site_footprint_*.py`)

## 6. Leases it needs from the coordinator

- `backend/src/idraft/domain/workloads.py`: `CostWorkload`, `BudgetGroup`, `_GROUP_OF`, `_CHANNEL_OF`
- `backend/src/idraft/db/tables.py`: four `Table` objects in the `ai` section
- `backend/src/idraft/config/settings.py`: `footprint_enabled`
- `backend/src/idraft/api/schemas/operations.py` and `api/operations/settings.py`: the `site_footprint` settings part (`ProjectSettings`, `ProjectSettingsPatch`, `_view`, `_snapshot`); `api/schemas/budgets.py` for the `BudgetGroup` literal
- `backend/src/idraft/api/resources.py` and `main.py`: one field, one constructor argument, one `include_router`
- `backend/src/idraft/worker/assembly.py`: one `Tick` for the monthly read, gated on `footprint_enabled`
- `backend/tests/api/test_route_access.py` and `tests/security/test_cross_tenant.py`: twelve `EXPECTED` entries, the `PACKAGES` entry and the `# WP-78 site-footprint` anchor comments
- `backend/openapi/v1.json` and `apps/web/src/lib/api/schema.ts`: regeneration only, in the same push

## 7. Acceptance criteria

- Every counting rule of the plan has a model test with numbers worked out by hand, and the preview's own self-check is ported: the strip's answers equal the rows of `prompts` for the same platform, and the sum of page rows equals the page counts of `fp-data.check.mjs` (19 pages, top page 20 answers, 82 and 12 answers, 108,930 and 1,645 modeled volume) when the captured read is replayed through the ingest
- No spend without all four gates: global flag, project setting, budget headroom, and (for a manual read) a confirmed estimate. Each gate has a test that proves zero provider calls when it is closed
- A read that times out after sending is never sent again by the next tick (`submitted_at` written before the call, `TIMEOUT` kept as "may have been charged")
- Two clicks on Refresh now queue one read and bill once
- The cost event is recorded before anything that can fail afterwards, and its total matches the sum of the task costs the provider reports
- A project with no default location or language, or in a market with no provider data, returns the "not available" state from every route and spends nothing
- The Overview route returns the stored count and the provider's total for each platform so no page can show an unqualified count
- Brands: the list never holds more than 5 added brands (two concurrent adds cannot make a sixth); every query filters by (project, brand) and a test proves one brand's rows never appear under another; a refresh for an unknown domain is a 404 with zero provider calls; the monthly tick queues the own site and every live added brand once per month and never a tracked competitor; one active read per (project, brand)
- All platforms: under `all` the overview carries `volume: null` and `volume_by_platform`, rows carry `platforms` and no volume, and Gemini and Google AI Mode answer `in_source: false`; the card fields (`source_mix`, `sections`, `demand_bands`, `last_seen_months`) are checked against the preview's numbers for the captured reads, including the second read (cleanstart.com: 9 and 4 answers, 7,710 and 17 modeled volume)
- `./check.sh` green; OpenAPI regenerated; `pnpm gen:api` committed right after; docs/19 as-built note written; docs/07 section 9 updated (Phase 13 note replaced by this package)

## 8. Review

Per task: a fresh Sonnet reviewer reads the task, the diff and the matching part of `fp-data.js`, runs the task's tests and returns PASS or a numbered fix list. At the end: a second reviewer reads the whole diff against the counting rules and the four spend gates.

## 9. Commit and push

One commit per task. Rebase on `origin/develop`, then `git push origin HEAD:develop`. Never touch `main`; the owner says when to release.

## 10. Owner answers of 2026-12-03

1. Every brand is read monthly (D-7).
2. The First-party tab is built in full (D-6). After task 2 the coordinator writes WP-81 (Search Console and Bing report reads, storage, routes and the tab's real figures) from the spike's outcome.
3. Ahrefs: not for now (D-9).
4. The chart style is confirmed and the other segmented tabs move to underline: [WP-80](WP-80-chart-and-tab-style-port.md) is unblocked.
5. Search Console generative AI report (owner decision, 2026-12-03: recheck the API only, no customer upload): checked 2026-12-03, not available. Evidence in `docs/spikes/2026-12-03-ai-first-party-reports.md`. Bing waits for the owner to open the AI Performance report in a real account. As built: [site-footprint-as-built.md](../site-footprint-as-built.md).
