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
- **Drawers use the shared `Inspector`** (`apps/web/src/components/app/inspector/`). Making it overlay
  instead of dock is the work of branch `ui/inspector-overlay`; nothing here hand-rolls an overlay.

## File map

Backend, new:
- `backend/src/idraft/db/migrations/versions/0058_retrieval_results.py`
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
- Create: `backend/src/idraft/db/migrations/versions/0058_retrieval_results.py`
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
- [ ] **Step 4:** migration 0058, the `Table` in `tables.py` (next to `ai_citations`, with `_answer_key()`),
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
