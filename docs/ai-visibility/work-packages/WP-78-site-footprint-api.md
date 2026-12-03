# WP-78: Site footprint API (LLM Mentions read, storage, routes)

| Field | Value |
|---|---|
| Wave | X: owner request of 2026-12-02 (site-wide AI visibility, beyond tracked prompts) |
| Kind | backend |
| Status | new; the coordinator adds it to `docs/ai-visibility/tracker.json` |
| Branch and worktree | `ai/wp-78-site-footprint-api` in `.claude/worktrees/wp-78` (`infra/dev/wp-start WP-78 site-footprint-api`) |
| Depends on (merged on develop first) | none; builds on the site crawl scheduling pattern and the cost ledger already on develop |
| Blocks | [WP-79 site-footprint-web](WP-79-site-footprint-web.md) |
| Owner decisions | D-1 and D-2 accepted by the owner on 2026-12-03 (monthly read plus Refresh now; the project's own market; all five tabs). D-3 to D-6 are proposed by the author and wait for the owner's yes |
| Estimate | 12 Sonnet-agent tasks, about 9 hours with one task in flight |
| Detailed plan | [docs/superpowers/plans/2026-12-03-ai-wp-78-site-footprint-api.md](../../superpowers/plans/2026-12-03-ai-wp-78-site-footprint-api.md) |
| Design reference | `apps/web/design-preview/fp.js`, `fp-data.js`, `fp-data.check.mjs` (pushed to develop as `ac215043`) |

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
| D-6 | The First-party reports tab shows only real data. Search Console AI report availability through the API is verified in task 2; until it is, the tab reports "Not available through the Search Console API yet" and Bing "Not connected". The preview's sample figures are not shipped | Design rule: no fabricated numbers in the real app |
| D-7 | Brands (owner request of 2026-12-03). The page looks at a brand: the project's own site by default, the competitors the project tracks, and up to 5 more sites added by domain on this page only, so another site can be checked without a new workspace or project. Every table, read and budget line is keyed by (project, brand domain). An added brand is read only when someone asks (Refresh now, with the confirmed estimate); the monthly read stays for the project's own site. Search Console and Bing report on the own site only. Proposed by the author, waits for the owner's yes | Each brand is a paid read of up to about $1.90; a short list and a manual read keep spend predictable. Added brands are not workspace data, so they need no seat or project |

## 3. Routes

Five `data:read` routes and one write route under `{P}/ai/site-footprint` (`{P}` is `/api/v1/workspaces/{workspace_id}/projects/{project_id}`). The prefix is `site-footprint`, never `fp`, which already means first party (`api/fp`, schema `fp`).

| Route | Feeds |
|---|---|
| `GET site-footprint` | The six measures of the strip, per platform; the monthly trend; the market and its reason; the coverage matrix; the last read (time, state, cost, rows stored against the provider's totals); the feature state (disabled, no market, ready) |
| `GET site-footprint/pages` | Pages tab: `scope=own` (your pages with answers, modeled demand, first and last seen) or `scope=cited-with` (other sites' pages in the same answers); offset pages; sort and search on the server |
| `GET site-footprint/pages/{page_id}` | Page drawer: the prompts that cite the page, and the page's details |
| `GET site-footprint/prompts` | Prompts tab: answers citing the site with demand, pages cited, sources, and fan-out queries for ChatGPT |
| `GET site-footprint/prompts/{answer_id}` | Prompt drawer: the answer excerpt and its sources with your pages marked |
| `GET site-footprint/competition` | Tracked competitors with their answer counts in the same market, and the domains cited in the same answers |
| `GET site-footprint/first-party` | Connection state of Search Console and Bing, and real figures only when the integration returns them |
| `GET site-footprint/refresh-estimate` | The worst-case cost of one read now, with the budget headroom (`runs:trigger`) |
| `POST site-footprint/refresh` | Queues a manual read. Body carries `confirm_estimate_usd`; a stale or missing amount is a 409 problem. One active read per project (`runs:trigger`) |

Brands (D-7): every route above takes `brand` (a domain; default the project's own site). Two more routes: `GET site-footprint/brands` (own site, tracked competitors, added brands, each with its last read and state) and `POST` and `DELETE site-footprint/brands` (add or remove a brand by domain, `projects:write`; the domain is normalised, a www or path dropped, a duplicate or the own site refused, the sixth added brand refused with a problem document). A brand with no read returns the "not read yet" state and spends nothing.

Shared parameters: `platform` (`google` or `chat_gpt`), `q` (search, max 200, printable), `sort` (a `Literal`, `-` prefix for descending), `offset` and `limit` (default 50, max 200). Unknown query parameters are a 422, as everywhere.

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
- Migration `0052_site_footprint.py` (the next free revision after `0051`) for the four tables, the cost workload and budget group CHECK changes, and the price-book rows
- Tests under `backend/tests/providers/dataforseo/`, `backend/tests/collectors/`, `backend/tests/domain/`, `backend/tests/api/ai/` (`site_footprint_support.py`, `test_site_footprint_*.py`)

## 6. Leases it needs from the coordinator

- `backend/src/idraft/domain/workloads.py`: `CostWorkload`, `BudgetGroup`, `_GROUP_OF`, `_CHANNEL_OF`
- `backend/src/idraft/db/tables.py`: four `Table` objects in the `ai` section
- `backend/src/idraft/config/settings.py`: `footprint_enabled`
- `backend/src/idraft/api/schemas/operations.py` and `api/operations/settings.py`: the `site_footprint` settings part (`ProjectSettings`, `ProjectSettingsPatch`, `_view`, `_snapshot`); `api/schemas/budgets.py` for the `BudgetGroup` literal
- `backend/src/idraft/api/resources.py` and `main.py`: one field, one constructor argument, one `include_router`
- `backend/src/idraft/worker/assembly.py`: one `Tick` for the monthly read, gated on `footprint_enabled`
- `backend/tests/api/test_route_access.py` and `tests/security/test_cross_tenant.py`: nine `EXPECTED` entries, the `PACKAGES` entry and the `# WP-78 site-footprint` anchor comments
- `backend/openapi/v1.json` and `apps/web/src/lib/api/schema.ts`: regeneration only, in the same push

## 7. Acceptance criteria

- Every counting rule of the plan has a model test with numbers worked out by hand, and the preview's own self-check is ported: the strip's answers equal the rows of `prompts` for the same platform, and the sum of page rows equals the page counts of `fp-data.check.mjs` (19 pages, top page 20 answers, 82 and 12 answers, 108,930 and 1,645 modeled volume) when the captured read is replayed through the ingest
- No spend without all four gates: global flag, project setting, budget headroom, and (for a manual read) a confirmed estimate. Each gate has a test that proves zero provider calls when it is closed
- A read that times out after sending is never sent again by the next tick (`submitted_at` written before the call, `TIMEOUT` kept as "may have been charged")
- Two clicks on Refresh now queue one read and bill once
- The cost event is recorded before anything that can fail afterwards, and its total matches the sum of the task costs the provider reports
- A project with no default location or language, or in a market with no provider data, returns the "not available" state from every route and spends nothing
- The Overview route returns the stored count and the provider's total for each platform so no page can show an unqualified count
- `./check.sh` green; OpenAPI regenerated; `pnpm gen:api` committed right after; docs/19 as-built note written; docs/07 section 9 updated (Phase 13 note replaced by this package)

## 8. Review

Per task: a fresh Sonnet reviewer reads the task, the diff and the matching part of `fp-data.js`, runs the task's tests and returns PASS or a numbered fix list. At the end: a second reviewer reads the whole diff against the counting rules and the four spend gates.

## 9. Commit and push

One commit per task. Rebase on `origin/develop`, then `git push origin HEAD:develop`. Never touch `main`; the owner says when to release.
