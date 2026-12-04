# Fan-out queries page implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development to implement this
> plan task by task. One task per agent, one agent at a time. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a page at `/[workspace]/[project]/ai/fanout` that shows the searches ChatGPT ran while answering the
project's prompts: which fan-out queries, how often, for which prompts, which pages they retrieved, and
whether the project's own site was retrieved and cited.

**Architecture:** the fan-out query texts stay where ingest already puts them (the JSON list in
`ai.observations.provider_extras`), read by the existing `fanout-queries` read. One new table,
`ai.retrieval_results`, stores the pages an answer retrieved, written at ingest and filled for old answers by
a CLI backfill from the raw bodies. Five reads are added or extended in the sources API. The web page copies
the Site footprint page: tab routes, URL state, shared table, chart and inspector parts, and reuses
`src/lib/fanout` and `src/components/app/fanout`.

**Tech stack:** FastAPI, SQLAlchemy Core, PostgreSQL 16, pytest with testcontainers; Next.js App Router,
TanStack Query, nuqs, next-intl, MSW, vitest.

**Work packages this covers:** WP-57 rows BE-SOURCES-13, BE-FANOUT-02, BE-FANOUT-04 and the page the WP-24
plan left to the coordinator. `docs/ai-visibility/tracker.json` and `TRACKER.md` belong to the coordinator:
do not edit them.

**Branch and worktree:** `ai/fanout-page` in `/Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/fanout-app`,
cut from `origin/develop` at 261b5ed4. Every path below is relative to that worktree.

---

## Rules for every task

1. Work only in the worktree above. Never edit, stage or run git commands in the main checkout
   (`/Users/a12345/Desktop/AI/idraft/platform`) or in `.claude/worktrees/release`. Never push, never merge,
   never touch `main` or `develop`.
2. Tests first: write the failing test, see it fail, write the code, see it pass.
3. Targeted checks only. Backend: `uv run ruff check <files>`, `uv run ruff format --check <files>`,
   `uv run mypy <files>`, `uv run pytest <test files> -n 0 --no-cov`. Web: `pnpm exec eslint <files>`,
   `pnpm exec prettier --check <files>`, `pnpm exec vitest run <test files> --maxWorkers=1`. No full suite, no
   `./check.sh`, no `pnpm build`, no e2e, no dev server. The backend tests need Docker:
   `export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`.
   Do not start, stop or restart Colima or any `idraft-dev-*` container. If Docker is down, stop and report.
4. One commit per task, on `ai/fanout-page`, staging only the files the task names. No attribution lines.
   Commit subject in the style of `git log --oneline -8`.
5. No real provider or LLM call in any test. Never read or print `backend/.env` or anything under `/etc/idraft`.
6. Writing: no em dash and no en dash anywhere (code comments, docs, strings, commit messages). Sentence
   case. Visible words follow `docs/glossary/final-list.md`: always "fan-out query" (both words), "platform"
   (never "engine") in visible text, "your site" for the project's own domain.
7. No sample or invented numbers in the app. A number that is not measured is not shown. Unknown is never
   drawn as zero. A platform that does not show its searches is named as such, never counted as zero.
8. Match the code around you: read two neighbouring functions and their tests before writing. Every new
   aggregate is one grouped statement with a statement count test, as the existing reads have.
9. When a fact in this plan does not match the code, the code wins: adapt, and say so in the report.
10. Report at the end: files changed, the exact check commands run with their result lines, anything
    skipped, anything this plan got wrong.

## Facts this plan relies on

- Only `chatgpt_web` has `exposes_fanout=True` (`backend/src/idraft/domain/ai_engines.py`). ADR-020
  excludes Gemini API grounding, so the page is ChatGPT only. The other platforms are listed as not showing
  their searches (`meta.engines_without_fanout`).
- `parse_ai_answer` (`backend/src/idraft/providers/dataforseo/ai_parse.py`) keeps `fan_out_queries` in
  `provider_extras` (bounded to 16 KB, fan-out cut last) and keeps only the count of `search_results`
  (`"search_results": len(...)`). A recorded item has the keys `type`, `url`, `domain`, `title`,
  `description`, `breadcrumb` (`backend/tests/fixtures/dataforseo/captured/chatgpt_scraper_answer.json`,
  12 results). The provider does not say which fan-out query found which page.
- Raw bodies of AI answers are kept for ever (`RETENTION["ai_raw"] is None` in
  `backend/src/idraft/storage/raw.py`), so a backfill can reach every stored answer.
  `ai.observations.raw_payload_id` names the body; `load_raw_payload` reads it.
- A citation's `domain_role` is set at ingest from `context.resolver.resolve_url(url)` and never rewritten
  later (`ai_rederive._write` touches facts, mentions and brands only). The new table does the same.
- Partition upkeep reads `ops.partitioned_tables`; a new partitioned table must be inserted there and
  `ops.maintain_partitions()` called in its migration. `AI_ANALYZE_TABLES` in
  `backend/src/idraft/db/maintenance.py` lists the tables analyzed nightly.
  `backend/src/idraft/db/migrations/versions/0053_observation_brands.py` is the newest migration that adds
  a partitioned child table of an answer: copy its foreign key, row-level security, grants and downgrade.
- The existing read: route `fanout_queries` in `backend/src/idraft/api/ai/source_routes.py`, service
  `Sources.fanout` in `backend/src/idraft/api/ai/sources.py`, repository `_answers_with_queries`, `_issued`,
  `fanout_counts`, `fanout_cited`, `fanout_topics`, `fanout_totals` in
  `backend/src/idraft/api/ai/source_repository.py`, schemas in `backend/src/idraft/api/schemas/ai_sources.py`,
  tests `backend/tests/api/ai/test_fanout_queries.py`, `test_fanout_bound.py`, `test_fanout_topics.py` with
  helpers in `sources_support.py`. The AI overview card reads this route with its current defaults.
- Learned in Task 1: `core.urls` names its address column `canonical_url`; `insert_citations` returns the
  set of cited `url_id`s and `insert_retrieved(...)` in `collectors/ai_answer_rows.py` writes the rows; the
  table object is `ai_retrieval_results` in `db/tables.py`; the cross-tenant test that iterates
  `_TENANT_ROWS` is `test_no_request_with_another_workspaces_ids_changes_anything`.
- `backend/src/idraft/api/ai/retrieval_routes.py` is an empty router already included by `api/main.py`.
- OpenAPI is regenerated with `cd backend && uv run python -m idraft.api.openapi > openapi/v1.json`.
- Web: `apps/web/src/lib/fanout/` and `apps/web/src/components/app/fanout/` exist, are tested, and are used
  by no page. The Site footprint page (`apps/web/src/features/site-footprint/`,
  `apps/web/src/app/[workspace]/[project]/ai/site-footprint/`, `apps/web/src/lib/site-footprint/`,
  `apps/web/src/mocks/handlers/site-footprint.ts`) is the pattern for a page with tab routes.
- ESLint boundaries: a feature never imports another feature; `components/app` never imports the API client.

## Decisions

- **No `ai.fanout_queries` table.** WP-57 calls it optional. The stored JSON list is read with a lateral
  unnest today and three test files cover it. Known limit, already reported by the API: an answer whose
  extras passed 16 KB keeps only its first queries (`meta.answers_truncated`).
- **`ai.retrieval_results` mirrors `ai.citations`**, not the bare sketch in `docs/04-data-model.md`: it
  carries `project_id`, `engine_code`, `domain_role` and `role_entity_id`, and has no `fanout_seq` (the
  provider gives no link to a query). `docs/04-data-model.md` is updated in the same commit.
- **No parser version bump.** Nothing re-derives from `PARSER_VERSION` of the AI parser and no stored fact
  of an old row changes. The backfill finds its work by data, not by version.
- **Built on the server from the wording:** the words a platform adds to a prompt, the brands a fan-out
  query names, and how many of a prompt's fan-out queries come back in every answer.
- **Not in this version** (each is named to the owner in the handover): Google rank, search volume and
  "ranks first" for a fan-out query (not collected for untracked searches), the "not tracked as a keyword"
  filter (WP-66), an intent label for a fan-out query (the app has no rule for free text), the count and
  filter of fan-out queries new in the period (a "New" badge on the rows stays, from the existing
  previous-period read), a platform picker (one platform qualifies), CSV export, the prompt group column.
- **Drawers use the shared `Inspector`** (`apps/web/src/components/app/inspector/`). It already lays over the
  page and never docks (commit abfddee3, in this branch's base); nothing here hand-rolls an overlay.

## File map

Backend, new:
- `backend/src/idraft/db/migrations/versions/0059_retrieval_results.py`
- `backend/src/idraft/collectors/retrieval_backfill.py`
- `backend/src/idraft/api/ai/fanout_repository.py` (the new fan-out and retrieval statements; it imports
  `_issued`, `_answers_with_queries`, `counted_answers`, `page_of`, `order_by`, `week_of` from
  `source_repository.py`, which is already 1,500 lines)
- `backend/src/idraft/api/ai/fanout_wording.py` (pure functions on text)
- `backend/src/idraft/api/schemas/ai_fanout.py` (the new response models)
- tests beside the existing ones: `backend/tests/api/ai/test_fanout_sort_search.py`,
  `test_fanout_detail.py`, `test_fanout_prompts.py`, `test_retrieval_results.py`, `test_fanout_overview.py`,
  `backend/tests/api/ai/test_fanout_wording.py`, `backend/tests/collectors/test_retrieval_ingest.py`,
  `backend/tests/collectors/test_retrieval_backfill.py`

Backend, changed: `db/tables.py`, `db/maintenance.py`, `providers/dataforseo/ai_parse.py`,
`collectors/ai_answer_rows.py`, `collectors/ai_prompt_ingest.py` (and any other caller of
`insert_citations`), `cli.py`, `api/ai/source_routes.py`, `api/ai/retrieval_routes.py`, `api/ai/sources.py`,
`api/schemas/ai_sources.py`, `backend/openapi/v1.json`, `tests/api/test_route_access.py`,
`tests/security/test_cross_tenant.py`, `docs/04-data-model.md`,
`docs/ai-visibility/contracts/sources-additions.md`.

Web, new: `apps/web/src/app/[workspace]/[project]/ai/fanout/` (route files),
`apps/web/src/features/fanout/` (the page), `apps/web/src/mocks/data/fanout-page.ts`.
Web, changed: `apps/web/src/lib/fanout/` (new reads and types), `apps/web/src/mocks/handlers/fanout.ts`,
`apps/web/src/lib/navigation/registry.ts` and its test, `apps/web/messages/en.json`,
`apps/web/src/lib/api/` generated client.

---

## Task 1: store the pages an answer retrieved

**Files:**
- Create: `backend/src/idraft/db/migrations/versions/0059_retrieval_results.py`
- Modify: `backend/src/idraft/db/tables.py`, `backend/src/idraft/db/maintenance.py`,
  `backend/src/idraft/providers/dataforseo/ai_parse.py`, `backend/src/idraft/collectors/ai_answer_rows.py`,
  `backend/src/idraft/collectors/ai_prompt_ingest.py`, `docs/04-data-model.md`,
  `backend/tests/security/test_cross_tenant.py`
- Test: `backend/tests/providers/dataforseo/test_ai_parse.py`,
  `backend/tests/collectors/test_retrieval_ingest.py`

The table (take the exact foreign key, RLS policy, grants, `ops.partitioned_tables` insert and downgrade
from `0053_observation_brands.py`; this is the column list):

```sql
CREATE TABLE ai.retrieval_results (
    observation_id   bigint NOT NULL,
    observed_at      timestamptz NOT NULL,
    result_index     smallint NOT NULL CHECK (result_index >= 1),
    workspace_id     uuid NOT NULL,
    project_id       uuid NOT NULL,
    engine_code      text NOT NULL,
    url_id           bigint NOT NULL,
    domain_id        integer NOT NULL,
    title            text,
    was_cited        boolean NOT NULL,
    domain_role      text NOT NULL CHECK (domain_role IN ('own','competitor','third_party')),
    role_entity_id   uuid,
    PRIMARY KEY (observation_id, observed_at, result_index)
    -- plus the composite foreign key to ai.observations that _answer_key() declares, ON DELETE CASCADE
) PARTITION BY RANGE (observed_at);
CREATE INDEX retrieval_results_project_domain_observed
    ON ai.retrieval_results (project_id, domain_id, observed_at);
CREATE INDEX retrieval_results_url_observed ON ai.retrieval_results (url_id, observed_at);
```

Parser additions in `ai_parse.py`:

```python
# The most retrieved pages kept of one answer: bounds the rows and keeps the index in a smallint.
RETRIEVED_MAX: Final = 200


@dataclass(frozen=True, slots=True)
class RetrievedPage:
    """A page the engine's search returned for the answer, cited or not."""

    raw_url: str
    url: CanonicalUrl
    title: str | None
```

`NormalizedAnswer` gains `retrieved: tuple[RetrievedPage, ...] = ()` as its last field. `parse_ai_answer`
fills it from `result.get("search_results")`: items in order, one per canonical URL (use `_identify`, keep
the first), skipping an item with no `url`, an address that is not a web page (`url is None`) and an address
an ad points at (the same `_ad_keys` set `_Sources` gets), stopping at `RETRIEVED_MAX`. `_with` must carry
`retrieved` over. `unreadable` and `_empty` keep the default. `provider_extras["search_results"]` stays the
raw count.

Ingest addition in `ai_answer_rows.py`, called from `_keep` right after `insert_citations`:

```python
async def insert_retrieved(
    db: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    engine_code: str,
    observation_id: int,
    observed_at: datetime,
    retrieved: Sequence[RetrievedPage],
    cited_url_ids: Collection[int],
    context: AiContext,
) -> int:
    """The pages the answer's search returned. Returns the rows written."""
```

It resolves the URLs with `dictionaries.urls_for` (as `insert_citations` does), takes the role and entity of
each from `context.resolver.resolve_url(page.url)` (the call `_citation` in
`backend/src/idraft/extraction/ai_facts.py` makes), sets `was_cited = row.id in cited_url_ids`, numbers the
rows from 1, and inserts them in one statement. `insert_citations` returns nothing today: get the cited
`url_id` set without a second dictionary read (have `insert_citations` return the ids it wrote, or resolve
citations and retrieved pages in one `urls_for` call).

- [ ] **Step 1:** grep every caller of `insert_citations` and every place a `NormalizedAnswer` is built
  (`rg "insert_citations\(|NormalizedAnswer\(" backend/src`). List them in the report. Each ingest path of a
  prompt answer gets `insert_retrieved`; the AI Overview path has no `search_results` and is left alone.
- [ ] **Step 2:** parser tests in `test_ai_parse.py` (failing first):
  `test_retrieved_pages_follow_the_search_results` (the captured body gives 12 pages in order, the first
  with host `www.itechguides.com`), `test_retrieved_pages_once_per_canonical_url`,
  `test_retrieved_skips_missing_and_unreadable_urls`, `test_retrieved_skips_advertised_urls`,
  `test_retrieved_stops_at_the_cap` (a body with 250 results gives 200),
  `test_no_search_results_key_gives_no_retrieved_pages`, and one assertion that
  `extras["search_results"]` is still 12.
- [ ] **Step 3:** implement the parser change. Run the parser tests.
- [ ] **Step 4:** migration 0059, the `Table` in `tables.py` (next to `ai_citations`, with `_answer_key()`),
  `"ai.retrieval_results"` in `AI_ANALYZE_TABLES`, and the table in `_TENANT_ROWS` of
  `tests/security/test_cross_tenant.py`.
- [ ] **Step 5:** ingest tests in `tests/collectors/test_retrieval_ingest.py`, modelled on
  `tests/collectors/test_ai_prompt_ingest.py` (same fixtures and body builders):
  `test_ingest_writes_retrieved_pages` (rows in order, `result_index` from 1, `project_id` and
  `engine_code` set), `test_cited_page_is_flagged` (a URL that is both a source and a search result has
  `was_cited` true, the others false), `test_own_page_gets_the_own_role`,
  `test_answer_without_search_results_still_lands` (observation and citations written, no retrieval row),
  `test_unreadable_result_does_not_fail_the_answer`, `test_second_ingest_writes_nothing_more`.
- [ ] **Step 6:** implement `insert_retrieved` and the call in `_keep`. Run both test files and
  `uv run pytest tests/security/test_cross_tenant.py -n 0 --no-cov -k "tenant_rows or retrieval"`.
- [ ] **Step 7:** `docs/04-data-model.md`: replace the `ai.retrieval_results` sketch with the table above
  and one sentence on why `fanout_seq` is gone.
- [ ] **Step 8:** ruff, ruff format, mypy on the changed files; commit
  `Fan-out: store the pages an answer retrieved (ai.retrieval_results)`.

**Done when:** the six parser tests and six ingest tests pass, the migration applies and downgrades in the
test database, and an answer with a broken search result still gets its observation.

## Task 2: backfill the retrieved pages of stored answers

**Files:**
- Create: `backend/src/idraft/collectors/retrieval_backfill.py`,
  `backend/tests/collectors/test_retrieval_backfill.py`
- Modify: `backend/src/idraft/cli.py`

```python
@dataclass(frozen=True, slots=True)
class RetrievalBackfillReport:
    candidates: int
    written: int
    skipped: int


async def backfill_retrieved(
    sessions: async_sessionmaker[AsyncSession],
    store: ObjectStore,
    *,
    project_id: uuid.UUID | None = None,
    batch: int = 500,
) -> RetrievalBackfillReport:
```

Candidates: observations with `raw_payload_id IS NOT NULL`, `(provider_extras->>'search_results')::int > 0`
and no row in `ai.retrieval_results`, of one project when given, ordered by `raw_payload_id` so one body is
held at a time (as `ingest` does), read in keyset batches. For each: load the body, `parse_ai_answer`,
read the observation's cited `url_id` set from `ai.citations`, get the context from `AiContextCache`, call
`insert_retrieved`, each observation in its own transaction. A body that cannot be read, a body of another
shape, a missing context or a failed write is logged, counted in `skipped`, and never stops the run. An
answer whose results are all unreadable stays a candidate and is skipped again next time: that is accepted.

CLI: `backfill-retrieval-results [--project UUID]`, copied from `backfill_ai_overview` and
`_backfill_ai_overview` in `cli.py` (same storage settings check, same error handling). It prints
`answers to read`, `answers filled`, `left as they were`.

- [ ] **Step 1:** tests (failing first): `test_backfill_fills_an_answer_ingested_before_the_table`
  (ingest a recorded answer, delete its retrieval rows, run, rows are back and equal),
  `test_backfill_is_safe_to_run_twice` (second run: 0 candidates), `test_backfill_keeps_to_one_project`,
  `test_unreadable_body_is_skipped_and_the_rest_are_filled`, `test_cli_reports_the_counts`
  (follow the existing test of `backfill-ai-overview`: `rg "backfill-ai-overview|backfill_ai_overview" backend/tests`).
- [ ] **Step 2:** implement, run the test file, ruff, format, mypy, commit
  `Fan-out: backfill retrieved pages from stored answers`.

**Done when:** the five tests pass. Running the command against the server is the owner's or the ops
session's step, not this task's.

## Tasks 3 to 7 run in parallel: who owns which file

The owner asked on 2026-12-04 for several agents at once. Tasks 3 to 7 run at the same time in the one
worktree, so each agent writes only the files in its row. This table overrides the "Files" list of each
task below wherever they differ. Shared and already committed, read only for every agent:
`backend/src/idraft/api/ai/fanout_repository.py` (`answer_reach(scope)`: one row per counted answer with
`pages_retrieved`, `own_retrieved`, `own_cited`; `retrieval_bounds(scope)`; `brands(db, scope)`),
`backend/src/idraft/api/ai/fanout_wording.py` (`words`, `added_words`, `brands_named`,
`added_word_counts`, `brand_counts`, tested in `tests/api/ai/test_fanout_wording.py`), and the test helper
`answer(..., found=[Cite(...)], found_stored=True)` in `backend/tests/api/ai/sources_support.py`, which
seeds an answer's retrieved pages.

| Task | Routes | Service | Statements | Schemas | Tests |
|---|---|---|---|---|---|
| 3 | `api/ai/source_routes.py` (the existing `fanout_queries` route) | `api/ai/sources.py` | `api/ai/source_repository.py`, new `api/ai/fanout_list_repository.py` | `api/schemas/ai_sources.py` | `tests/api/ai/test_fanout_sort_search.py` |
| 4 | new `api/ai/fanout_detail_routes.py` | new `api/ai/fanout_detail.py` | new `api/ai/fanout_detail_repository.py` | new `api/schemas/ai_fanout_detail.py` | `tests/api/ai/test_fanout_detail.py` |
| 5 | new `api/ai/fanout_prompt_routes.py` | new `api/ai/fanout_prompts.py` | new `api/ai/fanout_prompt_repository.py` | new `api/schemas/ai_fanout_prompts.py` | `tests/api/ai/test_fanout_prompts.py` |
| 6 | `api/ai/retrieval_routes.py` (the empty router) | new `api/ai/retrieval.py` | new `api/ai/retrieval_repository.py` | new `api/schemas/ai_retrieval.py` | `tests/api/ai/test_retrieval_results.py` |
| 7 | new `api/ai/fanout_overview_routes.py` | new `api/ai/fanout_overview.py` | new `api/ai/fanout_overview_repository.py` | new `api/schemas/ai_fanout_overview.py` | `tests/api/ai/test_fanout_overview.py` |

Rules of the parallel run:
- A new router is included in `backend/src/idraft/api/main.py` by its own agent with one added line next to
  the include of `retrieval_routes`, and gets its line in `backend/tests/api/test_route_access.py`. Those
  two files are shared: add your own lines with an exact-match edit, change nothing else in them.
- A new service gets its database transaction, access check and scope the way `Sources` in
  `api/ai/sources.py` does (read `Sources.fanout` and `scoped`); import what it needs, do not copy it. Tasks
  4 to 7 do not edit `sources.py`, `source_routes.py`, `source_repository.py` or `ai_sources.py`: Task 3 is
  changing them. Import `FanoutMeta` and the shared types from `ai_sources.py` as they are; a task that
  needs a meta field Task 3 adds (`weeks`, `answers_with_retrieval`) puts that number in its own model.
- Nobody touches `backend/openapi/v1.json` or `docs/ai-visibility/contracts/sources-additions.md`: the
  coordinator regenerates and writes them once after the five tasks.
- Nobody commits and nobody runs `git add`, `git stash` or `git checkout`: the coordinator reviews and
  commits each task's files. Leave your work in the working tree.
- Other agents are editing other files while you work. An import error or a failing test that comes from a
  file you do not own is theirs: wait a minute and run again, and report it if it stays. Never fix, format
  or revert a file you do not own. Run ruff, format and mypy on your own files only.
- Run only your own test file (plus `tests/api/test_route_access.py` once at the end), `-n 0 --no-cov`.

## Task 3: fan-out queries read: sort, search, your site, weekly counts

**Files:**
- Create: `backend/src/idraft/api/ai/fanout_repository.py`, `backend/src/idraft/api/schemas/ai_fanout.py`,
  `backend/tests/api/ai/test_fanout_sort_search.py`
- Modify: `backend/src/idraft/api/ai/source_routes.py`, `backend/src/idraft/api/ai/sources.py`,
  `backend/src/idraft/api/ai/source_repository.py` (`fanout_counts` only),
  `backend/src/idraft/api/schemas/ai_sources.py`, `backend/openapi/v1.json`,
  `docs/ai-visibility/contracts/sources-additions.md`

New parameters on `GET .../ai/fanout-queries`, all optional, today's behaviour when absent:

| Parameter | Values | Meaning |
|---|---|---|
| `sort` | `-observations` (default), `observations`, `-prompts`, `prompts`, `-last_seen_at`, `last_seen_at`, `query_text`, `-query_text` | ties broken by `normalized_text`, `engine_code` |
| search | the name and LIKE escaping the Site footprint pages read uses (`rg "ilike|escape" backend/src/idraft/api/ai`) | substring of `normalized_text`, case folded, at most 200 characters |
| `filter[own]` | `none`, `retrieved`, `cited` | keep the queries whose answers never retrieved your site, retrieved it but never cited it, cited it |
| `include` | adds `retrieval`, `weeks` beside `topics` | see below |

New optional fields on `FanoutQueryRow` (null unless asked for):

```python
own_state: Literal["cited", "retrieved", "none"] | None = None   # include=retrieval
own_retrieved: int | None = None    # answers that issued it and retrieved a page of your site
own_cited: int | None = None        # answers that issued it and cited a page of your site
pages_retrieved: int | None = None  # different pages retrieved in the answers that issued it
weeks: list[int] | None = None      # include=weeks: answers per week, aligned with meta.weeks
```

`FanoutMeta` gains `weeks: list[date] | None = None` (week starts in the project's zone, oldest first; use
`week_of` and the week list the citation reads build) and `answers_with_retrieval: int | None = None`
(answers in scope with at least one stored retrieved page; set with `include=retrieval`).

Definitions. Your site is `domain_role = 'own'`. An answer cited your site when it has an `ai.citations`
row with that role (use `citation_bounds(scope)`); it retrieved your site when it has an
`ai.retrieval_results` row with that role or cited it. `own_state` is `cited` if `own_cited > 0`, else
`retrieved` if `own_retrieved > 0`, else `none`. These are associations over the answers that issued the
query: which query found which page is not stored, and the route description must say so.

`filter[own]` needs the state inside the grouped statement: join `_issued` to one row per answer with two
booleans (`has_own_retrieved`, `has_own_cited`), computed in a subquery over the counted answers, and
filter in `HAVING`. The page's `retrieval` and `weeks` blocks are each one more statement over the page's
keys, in the style of `fanout_cited` (one list of texts, the engine in the grouping).

- [ ] **Step 1:** tests (failing first), with the helpers of `sources_support.py`:
  `test_defaults_are_unchanged` (the response of a request without the new parameters equals today's for a
  seeded world: same rows, same order, the new fields null), `test_sort_by_prompts_and_last_seen`,
  `test_sort_by_text_both_ways`, `test_unknown_sort_is_422`, `test_search_matches_a_substring_case_folded`,
  `test_search_treats_percent_and_underscore_as_text`, `test_include_retrieval_counts_your_site`,
  `test_cited_without_a_retrieval_row_still_counts_as_retrieved`, `test_filter_own_none_retrieved_cited`,
  `test_include_weeks_aligns_with_meta_weeks`, `test_statement_count_with_every_include` (one more
  statement per block, as the existing statement count tests assert).
- [ ] **Step 2:** implement. Keep `fanout_counts` in `source_repository.py` and give it `sort`, `search`
  and `own`; put the new block statements in `fanout_repository.py`.
- [ ] **Step 3:** run the new file and the three existing fan-out test files. Regenerate
  `backend/openapi/v1.json`. Add the new parameters and fields to
  `docs/ai-visibility/contracts/sources-additions.md`.
- [ ] **Step 4:** ruff, format, mypy; commit `Fan-out queries: sort, search, your site and weekly counts`.

**Done when:** the eleven tests and the three existing files pass and the OpenAPI file carries the new
parameters.

## Task 4: one fan-out query in detail

**Files:**
- Create: `backend/tests/api/ai/test_fanout_detail.py`, `backend/src/idraft/api/ai/fanout_wording.py`,
  `backend/tests/api/ai/test_fanout_wording.py`
- Modify: `backend/src/idraft/api/ai/source_routes.py`, `backend/src/idraft/api/ai/sources.py`,
  `backend/src/idraft/api/ai/fanout_repository.py`, `backend/src/idraft/api/schemas/ai_fanout.py`,
  `backend/openapi/v1.json`, `backend/tests/api/test_route_access.py`,
  `docs/ai-visibility/contracts/sources-additions.md`

Route: `GET .../ai/fanout-queries/detail?normalized_text=<text>` with the same scope parameters as the
list (`AnswerScope`, `filter[engine_code_in]` defaulting to the fan-out engines, `country_iso`). `404`
with the project's usual not-found problem when no counted answer in scope issued the text. Declare the
route before any path that could capture `detail`.

```python
class FanoutDetailPrompt(BaseModel):
    prompt_id: UUID
    text: str
    observations: int

class FanoutCoIssued(BaseModel):
    query_text: str
    normalized_text: str
    observations: int          # answers that issued both

class FanoutDetailPage(BaseModel):
    url_id: int
    url: str
    registrable_domain: str
    domain_role: DomainRole
    retrieved: int             # answers that issued the query and retrieved the page
    cited: int                 # of those, the answers that cited it

class FanoutOwn(BaseModel):
    answers: int
    retrieved: int
    cited: int

class FanoutBrand(BaseModel):
    entity_id: UUID
    name: str
    role: Literal["own", "competitor"]

class FanoutWeek(BaseModel):
    week_start: date
    observations: int          # answers that issued the query that week
    answers: int               # valid answers in scope that week

class FanoutQueryDetail(BaseModel):
    query_text: str
    normalized_text: str
    engine_code: EngineCode
    observations: int
    first_seen_at: datetime
    last_seen_at: datetime
    prompts: list[FanoutDetailPrompt]      # most answers first, at most 50
    co_issued: list[FanoutCoIssued]        # most answers first, at most 10
    pages: list[FanoutDetailPage]          # most retrieved first, at most 20
    own: FanoutOwn
    weeks: list[FanoutWeek]
    added_words: list[str]
    brands: list[FanoutBrand]
    meta: FanoutMeta
```

`fanout_wording.py` is pure (no database, no I/O):

```python
def words(text: str) -> list[str]:
    """Lower-case word tokens of a text, in order: letters and digits, apostrophes kept inside a word."""

def added_words(query: str, prompt_texts: Collection[str]) -> list[str]:
    """The words of the query that none of the prompts contain, in order, each once. Words of one or two
    characters and the stop words in STOP_WORDS are left out."""

def brands_named(query: str, names: Mapping[str, Sequence[str]]) -> list[str]:
    """The keys of `names` (an entity id to its name and aliases) that the query names as whole words,
    case folded, in the order of the query."""
```

`STOP_WORDS` is a short English list in the module (articles, prepositions, auxiliaries: about 40 words).
Entity names come from the read the entities API already has for a project's own brand and competitors with
their aliases (`backend/src/idraft/api/entities/project_repository.py`; reuse a function there, do not write
a second alias query; if aliases are not reachable in one statement, use names only and say so).

- [ ] **Step 1:** wording tests: `test_words_split_on_punctuation_and_fold_case`,
  `test_added_words_leave_out_prompt_words_stop_words_and_short_words`,
  `test_added_words_keep_order_and_drop_repeats`, `test_brand_matches_whole_words_only`
  ("sisa" does not match "sisal"), `test_brand_alias_of_two_words_matches`.
- [ ] **Step 2:** detail tests: `test_detail_of_a_query`, `test_prompts_and_co_issued_are_ordered_and_capped`,
  `test_pages_count_retrieved_and_cited`, `test_weeks_cover_the_window`, `test_unknown_text_is_404`,
  `test_engine_without_fanout_is_422`, `test_statement_count`. Add the route's line to
  `tests/api/test_route_access.py`.
- [ ] **Step 3:** implement, regenerate OpenAPI, update the contract doc, checks, commit
  `Fan-out queries: detail of one query`.

**Done when:** both test files pass and the access test knows the route.

## Task 5: fan-out by prompt, and a prompt's answers

**Files:**
- Create: `backend/tests/api/ai/test_fanout_prompts.py`
- Modify: `backend/src/idraft/api/ai/source_routes.py`, `backend/src/idraft/api/ai/sources.py`,
  `backend/src/idraft/api/ai/fanout_repository.py`, `backend/src/idraft/api/schemas/ai_fanout.py`,
  `backend/openapi/v1.json`, `backend/tests/api/test_route_access.py`,
  `docs/ai-visibility/contracts/sources-additions.md`

`GET .../ai/fanout-prompts`: one row per prompt in scope with at least one counted answer. Offset pages.
`sort`: `-answers_with_fanout` (default), `answers_with_fanout`, `-distinct_queries`, `distinct_queries`,
`-fanout_mean`, `fanout_mean`, `text`, `-text`; ties by `prompt_id`. Search on the prompt text (same
parameter as Task 3).

```python
class FanoutPromptRow(BaseModel):
    prompt_id: UUID
    text: str
    answers: int                    # valid answers in scope
    answers_with_fanout: int        # docs/16 F1 numerator
    fanout_mean: float | None       # docs/16 F2: mean fanout_count over answers_with_fanout; null when 0
    distinct_queries: int
    stable_queries: int | None      # issued by every answer that searched; null when fewer than 2 searched
    top_query: str | None
    top_query_observations: int | None
    own_retrieved: int              # answers that searched and retrieved your site
    own_cited: int                  # answers that searched and cited your site

class FanoutPromptPage(BaseModel):
    data: list[FanoutPromptRow]
    page: OffsetPageInfo
    meta: FanoutMeta
```

`GET .../ai/fanout-answers?filter[prompt_id]=<id>`: the counted answers of one prompt, newest first, offset
pages of at most 50. `422` without `filter[prompt_id]`.

```python
class FanoutAnswerRow(BaseModel):
    observation_id: str             # a 64-bit id, as a string
    observed_at: datetime
    engine_code: EngineCode
    fanout_count: int               # queries issued, before the 16 KB bound
    queries: list[str]              # the stored list, in the order issued
    truncated: bool                 # the stored list is shorter than fanout_count
    retrieved: int                  # stored retrieved pages
    own_retrieved: bool
    own_cited: bool

class FanoutAnswerPage(BaseModel):
    data: list[FanoutAnswerRow]
    page: OffsetPageInfo
    meta: FanoutMeta
```

- [ ] **Step 1:** tests: `test_prompt_rows_count_answers_and_searches`, `test_mean_is_null_without_a_search`,
  `test_stable_queries_need_two_searching_answers`, `test_top_query_is_the_most_issued`,
  `test_sort_and_search`, `test_prompt_statement_count`, `test_answers_of_a_prompt_newest_first`,
  `test_answers_need_a_prompt`, `test_truncated_answer_is_flagged`, `test_answers_statement_count`. Two
  lines in `test_route_access.py`.
- [ ] **Step 2:** implement, regenerate OpenAPI, contract doc, checks, commit
  `Fan-out: reads by prompt and by answer`.

**Done when:** the ten tests pass.

## Task 6: retrieved domains and pages

**Files:**
- Create: `backend/tests/api/ai/test_retrieval_results.py`
- Modify: `backend/src/idraft/api/ai/retrieval_routes.py`, `backend/src/idraft/api/ai/sources.py` (or a
  small service beside it if `Sources` does not fit: follow how `source_routes.py` gets its service),
  `backend/src/idraft/api/ai/fanout_repository.py`, `backend/src/idraft/api/schemas/ai_fanout.py`,
  `backend/openapi/v1.json`, `backend/tests/api/test_route_access.py`,
  `docs/ai-visibility/contracts/sources-additions.md`

`GET .../ai/retrieval-results` (WP-57 BE-SOURCES-13), in `retrieval_routes.py`. Parameters: the answer
scope, `level` = `domain` (default) or `page`, `filter[domain_role]` (`own`, `competitor`, `third_party`),
`filter[cited]` = `never` (retrieved and cited in no answer), search (on the registrable domain, or on the
URL at page level), `sort`: `-retrieved` (default), `retrieved`, `-cited`, `cited`, `-fanout_queries`,
`fanout_queries`, `name`, `-name`; offset pages. Copy the shape of `domain_counts` and `page_counts` in
`source_repository.py`, reading `ai.retrieval_results` in place of `ai.citations`, bounded to the window's
partitions the same way.

```python
class RetrievalRow(BaseModel):
    registrable_domain: str
    domain_role: DomainRole
    role_entity_id: UUID | None
    url_id: int | None = None        # level=page
    url: str | None = None           # level=page
    title: str | None = None         # level=page: the newest title
    retrieved: int                   # answers that retrieved it
    cited: int                       # of those, the answers that cited it
    pages: int | None = None         # level=domain: different pages retrieved
    fanout_queries: int              # different fan-out queries issued in those answers
    first_seen_at: datetime
    last_seen_at: datetime

class RetrievalMeta(BaseModel):
    window: MetricWindow
    engine_codes: list[EngineCode]
    level: Literal["domain", "page"]
    answers: int
    answers_with_fanout: int
    answers_with_retrieval: int      # the denominator of `retrieved`
    answers_not_stored: int          # searched, the provider listed results, none stored: the backfill has not reached them
    engines_without_fanout: list[EngineCode]

class RetrievalPage(BaseModel):
    data: list[RetrievalRow]
    page: OffsetPageInfo
    meta: RetrievalMeta
```

At domain level `cited` counts an answer once when any retrieved page of the domain has `was_cited`.
`answers_not_stored` counts answers with `(provider_extras->>'search_results')::int > 0` and no retrieval
row, so the page can say the numbers are partial instead of showing them as complete.

- [ ] **Step 1:** tests: `test_domains_by_answers_that_retrieved_them`, `test_pages_level`,
  `test_cited_counts_an_answer_once`, `test_filter_by_role`, `test_never_cited`, `test_search_and_sort`,
  `test_fanout_queries_are_counted_distinct`, `test_answers_not_stored`, `test_engine_without_fanout_is_422`,
  `test_statement_count`. One line in `test_route_access.py`.
- [ ] **Step 2:** implement, regenerate OpenAPI, contract doc, checks, commit
  `Fan-out: retrieved domains and pages read`.

**Done when:** the ten tests pass.

## Task 7: overview read

**Files:**
- Create: `backend/tests/api/ai/test_fanout_overview.py`
- Modify: `backend/src/idraft/api/ai/source_routes.py`, `backend/src/idraft/api/ai/sources.py`,
  `backend/src/idraft/api/ai/fanout_repository.py`, `backend/src/idraft/api/ai/fanout_wording.py`,
  `backend/src/idraft/api/schemas/ai_fanout.py`, `backend/openapi/v1.json`,
  `backend/tests/api/test_route_access.py`, `backend/tests/api/ai/test_fanout_wording.py`,
  `docs/ai-visibility/contracts/sources-additions.md`

`GET .../ai/fanout-overview`, the answer scope only.

```python
class FanoutTotalsOut(BaseModel):
    answers: int
    answers_with_fanout: int            # F1 numerator
    answers_truncated: int
    fanout_mean: float | None           # F2; null when no answer searched
    fanout_max: int | None
    distinct_queries: int
    answers_with_retrieval: int
    answers_not_stored: int
    own_retrieved: int                  # answers that searched and retrieved your site
    own_cited: int                      # answers that searched and cited your site

class FanoutOverviewWeek(BaseModel):
    week_start: date
    answers: int
    answers_with_fanout: int

class FanoutBucket(BaseModel):
    bucket: Literal["0", "1", "2", "3", "4", "5+"]
    answers: int

class FanoutEngineRow(BaseModel):
    engine_code: EngineCode
    exposes_fanout: bool
    answers: int
    answers_with_fanout: int | None     # null for a platform that does not show its searches
    fanout_mean: float | None

class FanoutAddedWord(BaseModel):
    word: str
    queries: int                        # different fan-out queries that add it
    observations: int                   # answers that issued one of them

class FanoutBrandCount(BaseModel):
    entity_id: UUID
    name: str
    role: Literal["own", "competitor"]
    queries: int                        # different fan-out queries that name it

class FanoutOverview(BaseModel):
    meta: FanoutMeta
    totals: FanoutTotalsOut
    weeks: list[FanoutOverviewWeek]
    histogram: list[FanoutBucket]       # always the six buckets, in order
    engines: list[FanoutEngineRow]      # every prompt engine of the project, the fan-out ones first
    added_words: list[FanoutAddedWord]  # most queries first, at most 12
    brands: list[FanoutBrandCount]      # most queries first, at most 10
    queries_scanned: int                # the fan-out queries the two wording lists were read from
```

The wording lists are computed in Python from at most 2,000 distinct queries (the most issued), each with
the texts of its prompts: one statement returns them, `fanout_wording.py` gains
`added_word_counts(rows)` and `brand_counts(rows, names)`. `queries_scanned` and
`totals.distinct_queries` let the page say when the lists cover part of the queries.
`engines` reads the counted answers of every prompt engine of the project grouped by engine in one
statement; the fan-out columns are filled only for an engine with `exposes_fanout`.

- [ ] **Step 1:** tests: `test_totals`, `test_no_search_gives_null_mean_not_zero`,
  `test_weeks_cover_the_window`, `test_histogram_always_has_six_buckets`,
  `test_engines_without_fanout_have_null_fanout_columns`, `test_added_words_and_brands`,
  `test_queries_scanned_is_capped`, `test_statement_count`; wording tests
  `test_added_word_counts_rank_by_queries`, `test_brand_counts_count_a_query_once`. One line in
  `test_route_access.py`.
- [ ] **Step 2:** implement, regenerate OpenAPI, contract doc, checks, commit `Fan-out: overview read`.

**Done when:** the ten tests pass, and `git diff --stat origin/develop -- backend/openapi/v1.json` shows
the five new paths and the extended one.

---

## Rules for the web tasks (8 to 14), on top of the rules above

- Before any markup or style: read `AI_DEVELOPMENT_UI_RULES.md`, `DESIGN_SYSTEM.md` and
  `docs/glossary/final-list.md`. The project's design system outranks any generic taste.
- Reuse first. Tables: `components/app/data-table` and `components/app/table/board-table.tsx` as the Site
  footprint tabs use them. Charts: `components/app/chart` (`chart-frame`, `bar-list`, `echart`,
  `small-multiples`). Strip: `components/app/metric/metric-strip.tsx`. States:
  `components/app/status/{empty-state,inline-error,refetch-bar}`. Fan-out parts: `components/app/fanout`.
  Drawers: `components/app/inspector`. No new primitive, no new dependency, no hand-rolled SVG icon.
- The reference for what the page shows is the design preview, read only:
  `/Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/fanout-preview/apps/web/design-preview/fo.js`.
  Take its layout, card order, column order and wording. Do not copy its code (it is plain DOM code), do not
  copy `fo-raw.js` or `fo-data.js`, and leave out everything this plan lists under "Not in this version".
- The owner's standing corrections: a filter shows its value only ("All fan-out queries", never
  "Show: All"); table toolbars stay lean (search, one filter, nothing that barely changes the list, no badge
  in the bar); bars follow the AI visibility page (the shared `bar-list`, your site in `chart-1`, each brand
  in its own `chart-N` token, no grey cylinders); a record opens in the shared inspector.
- Every state is built: loading (skeleton in the final shape), empty, error with retry, the platform that
  does not show its searches (`NotExposedState`), partial data (`answers_not_stored > 0` and
  `answers_truncated > 0` each get one plain note). Every percent shows its count. A null number renders as
  the house "not available" text, never 0.
- Strings go in `messages/en.json` under the existing top-level `fanout` namespace, in a new `page` object
  (`fanout.page.*`). `src/lib/glossary/glossary-words.test.ts` must pass.
- Tests sit beside the files, with MSW, in the style of the Site footprint tests. Each tab test covers:
  rows render from the mock, the empty state, the failed state, one sort or filter writing the address.
- Checks for a web task: eslint and prettier on the changed files, vitest on the changed test files with
  `--maxWorkers=1`, `src/lib/glossary/glossary-words.test.ts`, and once at the end
  `pnpm typecheck`. Nothing else.

## Task 8: generated client

**Files:** `apps/web/src/lib/api/schema.ts` (generated).

- [ ] **Step 1:** `cd apps/web && pnpm gen:api`. Nothing is edited by hand.
- [ ] **Step 2:** `pnpm typecheck` (the existing code must still compile: the new fields are optional).
- [ ] **Step 3:** commit `Web: regenerate the API client for the fan-out reads`.

**Done when:** `Schemas['FanoutOverview']`, `Schemas['FanoutQueryDetail']`, `Schemas['FanoutPromptPage']`,
`Schemas['FanoutAnswerPage']` and `Schemas['RetrievalPage']` exist and typecheck is clean.

## Task 9: reads, types and mocks

**Files:**
- Modify: `apps/web/src/lib/fanout/types.ts`, `apps/web/src/lib/fanout/fanout-queries.ts`,
  `apps/web/src/lib/fanout/fanout-queries.test.ts`, `apps/web/src/mocks/handlers/fanout.ts`,
  `apps/web/src/mocks/handlers/ai-overview.ts` (the existing `fanout-queries` handler only)
- Create: `apps/web/src/mocks/data/fanout-page.ts`, `apps/web/src/mocks/handlers/fanout.test.ts` (extend it
  if it exists)

Types added to `types.ts`, each straight from `Schemas[...]`: `FanoutOverview`, `FanoutQueryDetail`,
`FanoutPromptPage`, `FanoutPromptRow`, `FanoutAnswerPage`, `FanoutAnswerRow`, `RetrievalPage`,
`RetrievalRow`, `FanoutOwnState` (`NonNullable<FanoutQueryRow['own_state']>`).

Reads added to `fanout-queries.ts`, each `apiQuery` options like `fanoutQuery`, each throwing
`EngineNotExposedError` for an engine without fan-out, each leaving an unset value out of the request:

```ts
export interface FanoutListOptions extends FanoutReadOptions {
  sort?: string;            // as the route takes it, `-` for descending
  search?: string;
  own?: FanoutOwnState;
  retrieval?: boolean;      // include=retrieval
  weeks?: boolean;          // include=weeks
}
export function fanoutQuery(scope, filters, options: FanoutListOptions)        // extended, same name
export function fanoutDetailQuery(scope, filters, normalizedText: string)
export function fanoutPromptsQuery(scope, filters, options: { sort?: string; search?: string; limit: number; offset?: number })
export function fanoutAnswersQuery(scope, filters: FanoutFilters & { promptId: string }, options: { limit: number; offset?: number })
export function retrievalQuery(scope, filters, options: { level: 'domain' | 'page'; role?: DomainRole; neverCited?: boolean; sort?: string; search?: string; limit: number; offset?: number })
export function fanoutOverviewQuery(scope, filters)
```

Mocks. `mocks/data/fanout-page.ts` builds one small, internally consistent world for the Eventus project
the other mocks use (find it: `rg -l "eventus" apps/web/src/mocks`): about 12 prompts, 4 weeks, 40 fan-out
queries, 30 retrieved pages over about 14 domains, with eventussecurity.com retrieved in some answers and
cited in fewer. Every count in every response is derived from that one list of answers by small functions,
so the tabs agree with each other. Texts are written for the mock: nothing is copied from a capture.
`fanoutHandlers` answers the five new routes. The existing `fanout-queries` handler in `ai-overview.ts`
keeps answering that route and learns `sort`, the search parameter, `filter[own]`, `include=retrieval` and
`include=weeks` (its existing tests must pass unchanged).

- [ ] **Step 1:** tests first: in `fanout-queries.test.ts` one test per new read (the path, the query
  object, an unset option absent from it, `EngineNotExposedError`); in the handlers test one test per route
  (shape matches the schema type, counts agree across routes: the overview's `answers_with_fanout` equals
  the sum the prompts route gives).
- [ ] **Step 2:** implement, run the changed tests and the existing `src/lib/fanout` and
  `src/mocks/handlers/ai-overview.test.ts` tests, typecheck, commit
  `Web: fan-out reads and mocks for the page`.

**Done when:** those tests pass and no existing fan-out or AI overview test changed.

## Task 10: the page shell

**Files:**
- Create: `apps/web/src/app/[workspace]/[project]/ai/fanout/{fanout-route.tsx,page.tsx,page.test.tsx}`,
  `.../fanout/queries/page.tsx`, `.../fanout/prompts/page.tsx`, `.../fanout/pages/page.tsx`,
  `apps/web/src/features/fanout/{index.ts,screen.tsx,screen.test.tsx,tabs.ts,tab-href.ts,state.ts,state.test.ts,tab-context.ts,tab-body.tsx,toolbar.tsx,toolbar.test.tsx,measures-strip.tsx,measures-model.ts,measures-model.test.ts,scope.ts}`
- Modify: `apps/web/src/lib/navigation/registry.ts`, `apps/web/src/lib/navigation/registry.test.ts`,
  `apps/web/messages/en.json`

Copy from Site footprint and change: `site-footprint-route.tsx` to `fanout-route.tsx` (`FanoutRoute`,
`tab: FanoutTab`), the tab page files, `tabs.ts`, `tab-href.ts`, `state.ts`, `tab-context.ts`,
`tab-body.tsx`, `screen.tsx`, `toolbar.tsx`, `measures-strip.tsx`. Leave out its brand picker, refresh
control, market chip and export.

- Tabs: `export const FANOUT_TABS = ['overview', 'queries', 'prompts', 'pages'] as const;` Overview is the
  index route; labels "Overview", "Fan-out queries", "Prompts", "Pages".
- Navigation: `NavKey` `'fanout'`, `path: '/ai/fanout'`, `icon: Split` from `lucide-react`, `section: 1`,
  `group: 'ai'`, `permission: 'data:read'`, `status: 'live'`, placed right after `siteFootprint`. Label
  "Fan-out queries". Update every key list in `registry.test.ts` and add the same three assertions
  `siteFootprint` has (once, right after `siteFootprint`, the object shape).
- Address state (nuqs, defaults never written): the date range through `useDateRangeParams` as
  `features/ai-overview/scope/use-overview-scope.ts` uses it (default 28 days), `q` (search, at most 200
  characters), `sort`, `own` (Fan-out queries tab), `level` and `role` (Pages tab); `inspect` and `itab`
  belong to `useInspector`. `tab-href.ts` drops `q`, `sort`, `own`, `level`, `role`, `inspect`, `itab` when
  the tab changes and keeps the dates.
- `scope.ts`: one hook that reads the project's engines (`projectEnginesQuery`), splits them with
  `engineSplit` from `lib/fanout`, and returns `{ scope, filters, engine, without }` for the reads. With no
  engine that shows its searches the screen renders `NotExposedState` and nothing else.
- Top bar: the date range picker (`components/app/date-range`). Under it the measures strip, then the tab
  row (`TabNav`, `variant="segmented"`), then the tab body. Tabs 11 to 14 fill the bodies: in this task each
  body is the loading skeleton of its final shape behind a `TabBody` switch.
- Strip, from `fanoutOverviewQuery` (`measures-model.ts` is pure and tested): "Answers that searched"
  (`answers_with_fanout / answers`, context "x of y answers"), "Fan-out queries per answer" (`fanout_mean`,
  one decimal, context "up to {fanout_max}"), "Fan-out queries" (`distinct_queries`, context "different
  wordings"), "Your site retrieved" (`own_retrieved / answers_with_fanout`, context "x answers"), "Your
  site cited" (`own_cited / answers_with_fanout`). With `answers_with_fanout = 0` the four ratios are "not
  available", not 0%.
- Notes under the strip, each one line, from the existing `components/app/fanout` notes where one fits:
  the platforms that do not show their searches (`EngineNote`), truncated lists (`TruncatedNote`), and a new
  line when `answers_not_stored > 0`: "The pages retrieved are known for {stored} of {total} answers that
  searched."

- [ ] **Step 1:** tests first: `state.test.ts` (parse and write, defaults not written, a bad sort falls
  back), `measures-model.test.ts` (the five items, the zero-search case, null mean), `toolbar.test.tsx`
  (search writes `q` after the draft delay, clear), `screen.test.tsx` (strip and tabs render from the mock;
  not-exposed state; failed overview shows the error with retry; a tab link keeps the dates and drops `q`),
  `page.test.tsx` (copy of the Site footprint one), `registry.test.ts`.
- [ ] **Step 2:** implement; checks; commit `Fan-out queries page: route, navigation, strip and tabs`.

**Done when:** the tests pass and `/ai/fanout`, `/ai/fanout/queries`, `/ai/fanout/prompts`,
`/ai/fanout/pages` are routes in the typed route list (`pnpm typecheck` runs `next typegen`).

## Task 11: Overview tab

**Files:** create `apps/web/src/features/fanout/overview/{overview-tab.tsx,overview-tab.test.tsx,card-kit.ts}`
and one file per card; modify `tab-body.tsx`, `messages/en.json`.

Cards, in this order, in the two-column grid `features/site-footprint/overview/overview-tab.tsx` uses, each
in the shared chart frame with its own empty state:

1. `searched-trend-card.tsx` "Answers that ran a search": weekly share `answers_with_fanout / answers`
   from `overview.weeks`, a line through the shared `echart` wrapper as `answers-trend-card.tsx` does; a
   week with no answers is a gap, not a zero.
2. `per-answer-card.tsx` "Fan-out queries per answer": the six histogram buckets as a bar list ("None",
   "1", "2", "3", "4", "5 or more"), share of answers with the count beside it.
3. `own-funnel-card.tsx` "Your site in these searches": three bars: answers that ran a search, your site
   retrieved, your site cited, the last two in `chart-1` with their share of the first.
4. `brands-card.tsx` "Brands the fan-out queries name": `overview.brands` as a bar list, your site in
   `chart-1`, each competitor in its own chart token (the `EntitySwatch` colors the AI visibility cards
   use), meta "share of {n} fan-out queries".
5. `added-words-card.tsx` "What ChatGPT adds to your prompts": `overview.added_words`, the word in quotes,
   the count of fan-out queries that add it. When `queries_scanned < totals.distinct_queries`, the meta
   says "from the {n} most issued fan-out queries".
6. `domains-card.tsx` "Where the searches land": the top 8 rows of `retrievalQuery({ level: 'domain',
   limit: 8 })`: domain (the shared domain chip), domain type, retrieved, cited, with a link to the Pages
   tab.
7. `platforms-card.tsx` "By platform": a small table from `overview.engines`: platform (the shared
   `EngineBadge`), answers, ran a search, fan-out queries per answer. A platform with
   `exposes_fanout = false` shows "Does not show its searches" across the last two cells.

- [ ] **Step 1:** `overview-tab.test.tsx` first: each card's title and one value from the mock; the
  zero-search world shows each card's empty state; the capped wording meta; the not-shown platform row.
- [ ] **Step 2:** implement; checks; commit `Fan-out queries page: Overview tab`.

## Task 12: Fan-out queries tab and the query drawer

**Files:** create `apps/web/src/features/fanout/queries/{queries-tab.tsx,queries-tab.test.tsx,query-columns.tsx,use-queries.ts,own-cell.tsx}`,
`apps/web/src/features/fanout/drawers/{query-drawer.tsx,query-drawer.test.tsx,use-drawers.tsx}`; modify
`tab-body.tsx`, `screen.tsx` (mount the drawers as Site footprint does), `messages/en.json`.

Table (copy `features/site-footprint/pages/pages-tab.tsx`, `page-columns.tsx`, `use-pages.ts`), reading
`fanoutQuery` with `minSupport: 1`, `retrieval: true`, `weeks: true`, the address's `sort`, `q`, `own`,
pages of 50 with the table footer's "Show more". `MinSupportControl` is not mounted.

Columns: "Fan-out query" (the text, a `NewBadge` when the existing previous-period verdict says new),
"Answers" (`observations` with a share bar of `meta.answers`, sortable), "Trend" (the shared sparkline of
`weeks`), "Prompts" (sortable), "Your site" (`own-cell.tsx`: "Cited", "Retrieved, not cited" or "Not
retrieved", with the count of answers), "Pages retrieved", "Last seen" (sortable). Default sort
`-observations`.

Toolbar: search ("Search fan-out queries") and one value-only select: "All fan-out queries", "Your site
not retrieved", "Retrieved, not cited", "Your site cited", writing `own`.

Empty states: no answer searched in the period; no fan-out query matches the search (with "Clear
search"); none fits the filter (with "Show all fan-out queries").

Drawer (`inspect=fanout-query:<engine>:<normalized text, URI encoded>`; copy
`features/site-footprint/drawers/page-drawer.tsx` and `use-drawers.tsx`, with stepping through the table's
order and focus back to the row), reading `fanoutDetailQuery`. Sections: "This fan-out query" (answers,
prompts, first seen, last seen, the words added to the prompt, the brands it names), "Answers by week"
(bar per week), "Your site in these answers" (answers, retrieved, cited), "Prompts whose answers issued
it" (prompt text, answers; a row opens the prompt drawer), "Issued in the same answers" (query, answers; a
row opens that query), "Retrieved in the same answers" (page, domain type, retrieved, cited) with the line
"ChatGPT does not say which search found which page."

- [ ] **Step 1:** tests first: rows from the mock; sorting a column writes `sort`; the select writes `own`
  and shows its value only (no "Show:" text in the trigger); search empty state with its action; opening a
  row writes `inspect` and the drawer shows the six sections; a `404` detail shows the drawer's error state.
- [ ] **Step 2:** implement; checks; commit `Fan-out queries page: Fan-out queries tab and query drawer`.

## Task 13: Prompts tab and the prompt drawer

**Files:** create `apps/web/src/features/fanout/prompts/{prompts-tab.tsx,prompts-tab.test.tsx,prompt-columns.tsx,use-prompts.ts}`,
`apps/web/src/features/fanout/drawers/{prompt-drawer.tsx,prompt-drawer.test.tsx}`; modify
`drawers/use-drawers.tsx`, `tab-body.tsx`, `messages/en.json`.

Table from `fanoutPromptsQuery` (copy `features/site-footprint/prompts/`). Columns: "Prompt", "Ran a
search" (`answers_with_fanout` of `answers` with the share), "Per answer" (`fanout_mean`, one decimal),
"Fan-out queries" (`distinct_queries`), "Same every time" (`stable_queries` of `distinct_queries`; "not
available" when null), "Issued most" (`top_query`), "Your site" (retrieved and cited answers). Sortable:
ran a search, per answer, fan-out queries, prompt. Toolbar: search ("Search prompts") only.

Drawer (`inspect=fanout-prompt:<prompt id>`): the row's facts ("How this prompt fans out"), "Fan-out
queries its answers issued" (the shared `FanoutQueryList` from `components/app/fanout`, fed by `fanoutQuery`
with `promptId` and `minSupport: 1`; a row opens the query drawer), and "Answers" from
`fanoutAnswersQuery` (20, newest first): the date, the queries in the order issued, "Your site retrieved"
or "cited" when true, and "{n} more not stored" when `truncated`. A link "Open the prompt" goes to the
prompt's own drawer on the Prompts page, built the way `features/site-footprint/drawers/prompt-drawer.tsx`
links there.

- [ ] **Step 1:** tests first: rows from the mock; null mean and null stable render "not available"; sort
  writes the address; the drawer lists queries and answers; a truncated answer shows its note; an answer
  without a search reads "Answered without a search".
- [ ] **Step 2:** implement; checks; commit `Fan-out queries page: Prompts tab and prompt drawer`.

## Task 14: Pages tab

**Files:** create `apps/web/src/features/fanout/pages/{pages-tab.tsx,pages-tab.test.tsx,page-columns.tsx,use-retrieval.ts}`;
modify `tab-body.tsx`, `messages/en.json`.

Table from `retrievalQuery`. A segmented toggle "Domains" and "Pages" writes `level`. Columns: "Domain" or
"Page" (the shared domain chip or URL cell; untrusted text is never rendered as a link except through those
cells), "Domain type" ("Your site", "Competitor", "Other"), "Retrieved" (answers, with a share bar of
`meta.answers_with_retrieval`), "Cited", "Then cited" (`cited / retrieved` with both counts), "Pages"
(domain level), "Fan-out queries" (tooltip: "Different fan-out queries issued in the answers that retrieved
it. ChatGPT does not say which one found it."). Sortable: retrieved, cited, fan-out queries, name. Toolbar:
search and one value-only select: "All domain types", "Your site", "Competitors", "Retrieved, never cited"
(`role` and the never-cited flag). When `meta.answers_not_stored > 0` the table footer carries the partial
data line from Task 10.

- [ ] **Step 1:** tests first: both levels from the mock; the select writes the address and shows its value
  only; the never-cited choice sends `filter[cited]=never`; empty and failed states; the partial data line.
- [ ] **Step 2:** implement; checks; commit `Fan-out queries page: Pages tab`.

## Task 15: finish (the coordinator, not a subagent)

- [ ] Read the whole diff: `git diff origin/develop...ai/fanout-page --stat`, then file by file.
- [ ] Backend: `uv run ruff check`, `ruff format --check`, `mypy` and `lint-imports` on the changed files
  and packages; the new and the three existing fan-out test files, the parser and ingest tests,
  `tests/api/test_route_access.py`, and the cross-tenant scan of the new table, each `-n 0 --no-cov`.
- [ ] Web: `pnpm lint`, `pnpm typecheck`, `pnpm format:check`, vitest on `src/features/fanout`,
  `src/lib/fanout`, `src/components/app/fanout`, `src/mocks/handlers`, `src/lib/navigation`,
  `src/lib/glossary`, `--maxWorkers=1`.
- [ ] One `pnpm build` through `infra/dev/heavy`.
- [ ] Browser pass on the built-in browser with the mocks on (`NEXT_PUBLIC_API_MOCKING=all`), at 1280 and
  390 px: the four tabs, both drawers, the empty and not-exposed states. Stop the server afterwards.
- [ ] A search for em dashes and en dashes over the diff prints nothing.
- [ ] Hand over to the owner. Not done here: merging into `develop`, pushing, `infra/ship.sh`, running
  migration 0059 and `backfill-retrieval-results` on the server.

## Order and risks

Tasks run in number order, one agent at a time: 1 and 2 (storage), 3 to 7 (reads, each regenerating
`openapi/v1.json`), 8 (client), 9 to 14 (web), 15 (finish).

- **Migration number.** 0059: the release session said on 2026-12-04 that the schedule change on
  `backend/every-two-days` takes 0058. Until that lands, `down_revision` is `0057_keyword_notes`; at the
  rebase before the handover it is set to the newest migration on `origin/develop`, and the chain must have
  one head.
- **Old answers.** Until `backfill-retrieval-results` has run on the server, retrieved pages exist only for
  answers ingested after the release. The API reports the gap (`answers_not_stored`) and the page says so.
- **Roles are as of ingest** (or as of the backfill run for old answers), like citations. A competitor added
  later is not applied to stored rows.
- **Read cost.** The fan-out reads unnest the stored JSON for every counted answer in the window. That is
  what the existing read does for at most 92 days. If the page turns out slow on a large project, the
  `ai.fanout_queries` table of `docs/04-data-model.md` is the upgrade, and the reads change in one place
  (`_issued`).
- **Full test suite.** Only targeted tests run in this worktree. `infra/ship.sh` runs every check at
  release time.
