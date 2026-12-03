# WP-78 Site footprint API: implementation plan

Goal, decisions and acceptance: [WP-78](../../ai-visibility/work-packages/WP-78-site-footprint-api.md). This plan is the task list. Rules for every task: test first (red, then green), one commit per task, `./check.sh` for the parts touched (serial, `-n 0 --no-cov <path>` while working; the full run only in the main checkout at the end), no placeholders, and Decimal for every money value.

Facts this plan relies on (from the repository on 2026-12-03; confirm each when the task opens it):

- No llm_mentions code exists. `docs/07` section 9 and `docs/04` (`ai.external_mention_snapshots`, JSONB rows) are sketches only.
- Direct-client endpoints (`on_page.py`, `screenshot.py`) call `DataForSeoClient.call("POST", path, family=..., sending=True, body=[...])`. The ledger route (`TaskEndpoint`, `collection_tasks`) is for per-prompt work and does not fit a monthly per-project read.
- `provider._cost` is private; `on_page.py` keeps a copy. Providers must not import `db`, `collectors` or `sqlalchemy`.
- Cost events go to `ops.provider_cost_events`; the budget check is `collectors/budget.py` `check(...)`; the site crawl (`collectors/crawl_runs.py`, `crawl/schedule.py`) is the pattern for slot, state machine, `submitted_at` before sending and the active-run partial unique index.
- `provider_cost_events.workload` and `budgets.workload` are CHECK-constrained; migration `0025_internal_links.py` shows how to extend both, with a downgrade.
- Latest migration is `0051_ga4_traffic_daily`. Table definitions are SQL in the migration plus a hand-written `Table` in `db/tables.py` (`ai_*` tables near lines 1413 to 1754). Templates: `0041_ai_referrals.py`, `0051`.
- `core.projects` carries `primary_domain_id`, `default_location_id` (the DataForSEO location code equals `core.locations.id`) and `default_language_code`; each can be NULL.

## Data model (task 3)

Six tables in schema `ai` (the four below, `footprint_competitors` and `footprint_brands`), all tenant tables with `workspace_id` and the composite foreign key `(project_id, workspace_id)` to `core.projects`, row security via `tenant_isolation`, grants `api SELECT`, `worker SELECT, INSERT, UPDATE, DELETE`:

| Table | One row is | Key columns |
|---|---|---|
| `ai.footprint_reads` | One paid read of one project | `id`, `source` (`dataforseo_llm_mentions`, D-9), `trigger` (`monthly` or `manual`), `state` (`queued`, `posted`, `done`, `failed`), `requested_by`, `submitted_at`, `finished_at`, `estimate_usd`, `cost_usd`, `failure_kind`, `location_code`, `language_code`, `site_domain`; `site_domain` is the brand read (D-7); partial unique index on (`project_id`, `site_domain`) where `state IN ('queued','posted')` |
| `ai.footprint_totals` | One platform's totals in one read | `read_id`, `platform` (`google`, `chat_gpt`), `market_location`, `market_language`, `answers_total`, `volume_total` (modeled), `responses_in_market`, `domains_total`, `answers_stored` |
| `ai.footprint_answers` | One answer citing the site | `read_id`, `platform`, `provider_key`, `question`, `answer_excerpt`, `ai_search_volume`, `first_seen`, `last_seen`, `sources` (JSONB array of `{url, title}` after normalisation), `fan_out` (JSONB array, ChatGPT only) |
| `ai.footprint_history` | One month of one platform | `read_id`, `platform`, `year`, `month`, `answers`, `volume` |

`ai.footprint_brands` holds the sites added on this page: `id`, `workspace_id`, `project_id`, `domain` (normalised), `added_by`, `created_at`, `removed_at`; unique on (`project_id`, `domain`); at most 5 live rows per project, enforced inside the insert transaction by locking the project row. The own site and the tracked competitors are not rows here: they come from `core.projects` and the entities tables. A read of any brand is a `footprint_reads` row with that `site_domain`; every derived number reads only the latest `done` read of (project, brand).

Competitor counts come from `multi_target_metrics` and are stored as `ai.footprint_competitors` (`read_id`, `platform`, `domain`, `answers`, `volume`); that is a fifth small table, created in the same migration. Pages, domains and every strip and card measure (including `source_mix`, `sections`, `demand_bands` and `last_seen_months`) are derived at read time from `footprint_answers`, exactly as `fp-data.js` derives them, so a count and the rows behind it always agree. Reads are kept (a new read adds rows, the routes read the latest `done` read); a retention task is out of scope and noted in docs/28.

## Tasks

### Task 1: Spike: confirm the provider contract and price

Files: `docs/spikes/2026-12-03-llm-mentions-contract.md` (new).
Steps: with the sandboxed credentials and the captured read of 2026-12-02 (the scratchpad JSON the preview was built from), record for each of `search_mentions`, `target_metrics`, `top_mentioned_pages`, `top_mentioned_domains`, `historical`, `multi_target_metrics`: the request body the preview used, the row cap and paging fields, the response fields kept, the cost reported per task, and the locations call. Confirm the price list ($0.10 per call, $0.001 per row) against the provider's current page and say which endpoints bill per row. Save sanitized responses as fixtures under `backend/tests/fixtures/dataforseo/llm_mentions/` (no credentials, no tokens).
Done when: the document lists every field the parser will read, every fixture exists, and the estimate formula of task 6 is stated with its inputs. No new spend beyond one call per endpoint if a field is unclear.

### Task 2: Spike: Search Console and Bing availability

Files: `docs/spikes/2026-12-03-ai-first-party-reports.md` (new).
Steps: read the Search Console API reference and the existing `api/fp` Search Console integration to answer one question: does the Search Analytics API return the generative AI report (impressions, clicks, by page, country, device, date) or not? Do the same for Bing Webmaster Tools AI Performance. Record the answer with the source link and the date. Do not connect anything.
Done when: the document ends with one of three outcomes per source: available through the API (name the call), available only in the product UI, or unknown. The route of task 10 returns exactly that outcome.

### Task 3: Migration, tables, cost workload and budget group

Files: `backend/src/idraft/db/migrations/versions/0052_site_footprint.py`, `db/tables.py`, `domain/workloads.py`, `api/schemas/budgets.py`, tests under `backend/tests/db/` and `backend/tests/domain/`.
Steps (tests first): a test that the six tables exist with row security and the grants above; that `ops.provider_cost_events` accepts workload `llm_mentions` and `ops.budgets` accepts the group `llm_mentions`; that the partial unique index refuses a second active read for the same (project, brand) and allows one for another brand; that a sixth live brand row is refused, including two inserts racing; that the downgrade restores the old constraints. Then the migration (copy the constraint swap from `0025_internal_links.py`), the `Table` objects, `CostWorkload`, `BudgetGroup`, `_GROUP_OF`, `_CHANNEL_OF` (channel `ai`), the `BudgetGroup` literal in `api/schemas/budgets.py`, and two price-book rows (request unit, row unit) with the verified prices from task 1.
Done when: `uv run pytest -n 0 --no-cov backend/tests/db backend/tests/domain` passes and `ruff`, `mypy` and the import contracts are clean for the files touched.

### Task 4: Provider endpoint `llm_mentions.py`

Files: `backend/src/idraft/providers/dataforseo/llm_mentions.py`, `client.py` (`FAMILY_LIMITS` gets `"llm_mentions"`, at most 2 in flight), `backend/tests/providers/dataforseo/test_llm_mentions.py`.
Steps: a Protocol `LlmMentionsApi` and a class `LlmMentions` in the style of `OnPage`: one method per endpoint of task 1, each building the body (target domain, platform, location, language, limit, sort), calling `DataForSeoClient.call(..., sending=True)`, and returning a frozen dataclass with the parsed rows, `cost` (Decimal, rounded up to 6 places, with a sanity cap like `labs.CALL_COST_MAX`) and the provider's total count. Errors map through `errors.read_status`; a timed-out send is kind `TIMEOUT` and is surfaced as "may have been charged". Tests use the `Api` transport in `tests/providers/dataforseo/support.py` and the fixtures of task 1: parse, cost rounding, an absurd cost rejected, a 429 mapped to `RATE_LIMITED`, a timeout mapped to `TIMEOUT`, a malformed row skipped with a counted reason and never a crash.
Done when: the provider tests pass and `lint-imports` shows providers import nothing from `db`, `collectors` or `sqlalchemy`.

### Task 5: Pure counting rules `domain/footprint.py`

Files: `backend/src/idraft/domain/footprint.py`, `backend/tests/domain/test_footprint.py`.
Steps: port the rules of `fp-data.js` as pure functions over plain dataclasses: page normalisation (drop `utm_*` parameters, fragments such as `#:~:text=`, a trailing difference of host `www.`), `is_own_domain` (the brand's domain or a subdomain of it), owner classification (own, competitor, third; competitors are the project's tracked domains other than the brand), `own_pages`, `other_pages` (both with the `platforms` list), `co_domains`, `summary` (answers, volume, pages, top-two share with a null when there are no answers, other domains, seen in the last 30 days), `monthly`, `source_mix`, `section_of` and `sections` (first two folders for a page more than two folders deep, the first folder otherwise, the host for a subdomain, `/` for the root), `demand_bands` (edges 100, 1,000, 10,000; lower edge inclusive) and `last_seen_months` (empty months between the first and last are 0). Every function takes the platform scope; under `all` volume is null and answers add up per platform (D-8). Model tests with numbers worked out by hand on a six-answer example (the same example run with two different brands to prove the owner classification follows the brand), plus one test per edge: fragment links merge to their page; an answer citing two of your pages counts once per page but once in the answer total; top-two share counts distinct answers; an empty read gives nulls and not zeros.
Done when: tests pass; the module imports nothing outside the standard library and `domain`.

### Task 6: Estimate and budget gate `collectors/footprint_runs.py` (part 1)

Files: `backend/src/idraft/collectors/footprint_runs.py`, `backend/tests/collectors/test_footprint_gates.py`.
Steps: `estimate(settings)` returns the worst case from the row caps: for each platform, one call for each of the six endpoints plus `rows_requested * 0.001`, summed as Decimal. `gates(project, brand, flag, now)` returns the first closed gate as a typed reason: global flag off, project setting off, brand not allowed (not the own site, a tracked competitor or a live added brand), no domain, no default location or language, market not available, budget `pause`, budget limit 0 or headroom below the estimate. Tests: each reason alone, and a table test proving that no reason is skipped (the first closed gate wins in a fixed order). A fake client records every call; every closed-gate test asserts zero calls.
Done when: gate tests pass serially.

### Task 7: Queue, post and ingest (part 2)

Files: `footprint_runs.py` (queue and post), `footprint_ingest.py`, `backend/tests/collectors/test_footprint_runs.py`, `test_footprint_ingest.py`.
Steps: `queue_run(project, brand, trigger, requested_by)` inserts a `queued` read inside the gate check and relies on the partial unique index for the in-flight guard (a second call returns the active read and bills nothing). `post_one(read)` writes `submitted_at` before sending, calls the provider endpoints, writes the cost event (provider-reported cost, `cost_source = provider_reported`) before parsing anything that can fail, then ingests: totals, answers, history, competitors, in one transaction, and sets `done`. A `TIMEOUT` leaves the read `posted` with `failure_kind = may_have_been_charged` and is never sent again; `NOT_SENT` and `RATE_LIMITED` return to `queued` for the next tick. Tests: happy path with the task 1 fixtures; the ingest of the captured read reproduces 82 and 12 answers, 108,930 and 1,645 volume, 16 monthly rows and the competitor counts; a double queue of the same brand bills once and of two brands queues two; a timeout is not retried; a failure after sending still has its cost event; the cost event total equals the sum of the task costs.
Done when: collector tests pass serially and the replayed capture matches `fp-data.check.mjs`.

### Task 8: Monthly slot and worker tick

Files: `collectors/footprint_schedule.py` (copy the slotting of `crawl/schedule.py`: per-project day and hour inside the month, a `due(project, now)` function that covers the own site only), `worker/assembly.py` (one `Tick`, gated on `settings.footprint_enabled`), `config/settings.py` (`footprint_enabled`, default False), tests `test_footprint_schedule.py`, `tests/worker/test_assembly_footprint.py`.
Steps: tests for slot stability across months, due once per month, a project enabled mid-month waits for its slot, the tick doing nothing when the flag is off, and the tick never queueing an added brand or a tracked competitor. Then the code.
Done when: schedule and worker tests pass.

### Task 9: Project setting `site_footprint`

Files: `api/schemas/operations.py` (`SiteFootprintSettings` with `enabled`; add to `ProjectSettings` and `ProjectSettingsPatch`), `api/operations/settings.py` (`_view`, `_snapshot`), tests in `backend/tests/api/operations/`.
Steps: tests that the part defaults to disabled, that a patch with `projects:write` turns it on and the audit snapshot records the change, and that a member without the permission gets 403. The collector reads the part through a defaults helper in the style of `link_settings()`.
Done when: the settings tests pass; the web mirror of the type comes with the OpenAPI regeneration in task 12.

### Task 10: Read service and repository

Files: `api/ai/site_footprint.py` (service), `site_footprint_repository.py`, `api/schemas/ai_site_footprint.py`, `backend/tests/api/ai/site_footprint_support.py`, `test_site_footprint_model.py`.
Steps: the repository loads the latest `done` read for a project and platform and returns rows; the service applies the pure functions of task 5, adds the stored count next to the provider total, the market and its reason, the coverage matrix (a constant table moved from `fp-data.js` `COVERAGE`, with its text reviewed against docs/07), and the first-party outcome recorded in task 2 (`own_site_only` for any other brand), and the platform enum of D-8 (reuse the existing engine identifiers; first read how the citations routes name them and say so in the commit). Schemas expose only fields with a defined meaning; every optional field says why it can be absent (rule R6: n/a with a reason, never a zero). Model tests: the strip equals the rows of `prompts` for the same platform; `all` gives null volume and `volume_by_platform`, Gemini and Google AI Mode give `in_source: false`; every query takes the brand and one brand's rows never reach another's; a project with no read returns the state `no_read` and no numbers; a disabled project returns `disabled`; a market without data returns `market_unavailable` with the reason; sort, search and paging on `pages` and `prompts`.
Done when: the model tests pass.

### Task 11: Routes, access tests and tenant tests

Files: `api/ai/site_footprint_routes.py`, `api/main.py`, `api/resources.py`, `tests/api/test_route_access.py` (twelve `EXPECTED` entries, the `PACKAGES` entry, the `# WP-78 site-footprint` anchors), `tests/security/test_cross_tenant.py`, `tests/api/ai/test_site_footprint_routes.py`.
Steps: eight `GET` routes with `Depends(require_permission(Permission.DATA_READ))` (the seven of WP-78 section 3 plus `brands`); `GET refresh-estimate` and `POST refresh` with `runs:trigger`; `POST brands` and `DELETE brands` with `projects:write`. The access and tenant tables get twelve entries, not nine. `POST refresh` takes the brand, refuses a brand that is not allowed (404, no provider call), compares `confirm_estimate_usd` with a fresh estimate (a difference is a 409 problem carrying the current amount), then calls `queue_run`. Route tests: a viewer cannot POST or add a brand; the sixth added brand is refused; an added brand is normalised (`https://www.Example.com/a` is `example.com`); a member of another workspace gets 404 on every route; unknown query parameters are a 422; `q` longer than 200 is rejected; the happy path for each route with the task 7 ingest as setup.
Done when: route, access and cross-tenant tests pass.

### Task 12: OpenAPI, docs and the full run

Files: `backend/openapi/v1.json`, `docs/19-api-specification.md` (as-built note), `docs/07-dataforseo-ai-integration.md` section 9, `docs/04-data-model.md` (replace the sketch), `docs/28-data-growth-scaling.md` (retention note), `docs/ai-visibility/tracker.json` is left to the coordinator.
Steps: regenerate with `cd backend && python -m idraft.api.openapi > openapi/v1.json`; write the as-built notes; then in the main checkout on `develop` run the full `./check.sh` once (the one place a full run is allowed). `pnpm gen:api` is the web session's own commit right after.
Done when: `./check.sh` is green and the as-built notes name every route, table and gate.

## Order and parallelism

Tasks 1 and 2 first and independent. Then 3, then 4 and 5 (independent), then 6, 7, 8 and 9 in order, then 10, 11, 12. One task in flight at a time (machine-load rule).

## Open risks

- Per-endpoint paging and row caps are assumptions until task 1 confirms them; the estimate formula changes with them.
- The captured read was made for Google AI Overview in India. Other locations have not been read; the first real run for another market needs a manual look at the numbers.
- Monthly spend scales with the number of enabled projects (about $1.2 typical, up to about $1.9 worst case per project by the preview's shape; both to be confirmed in task 1). The budget row is the only brake.
