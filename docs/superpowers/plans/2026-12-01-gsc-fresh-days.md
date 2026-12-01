# Search Console fresh days Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The days Search Console has not finalised yet (the days after the latest final day, through today in Pacific Time) are stored and drawn, marked as able to change, while every number that is summed, compared or judged keeps using final days only.

**Architecture:** Each Search Console pass, after the final days and the history sweep, asks once for the days after the latest final day with `dataState=all`, then pulls shape B and the page totals for each named day and stores them with `data_state = 'all'`, one whole day at a time. A final pull replaces a fresh day with final numbers. Every reader of the two tables states its rule in its own query: sums, comparisons, verdicts and alerts add `data_state = 'final'`; the page search series reads a separate tail of fresh points and marks each `provisional`. `Integration.refresh` gains `fresh_through` so the Sync control can name the fresh day.

**Tech Stack:** FastAPI, SQLAlchemy Core, Alembic, Taskiq worker, PostgreSQL (backend, Python 3.13, `uv`); Next.js, TanStack Query, next-intl, ECharts through the in-house chart wrapper, Vitest, MSW (web, `pnpm`).

**Spec:** `docs/superpowers/specs/2026-12-01-gsc-ga4-freshness-design.md`, slice 2 (section 5, decisions D12 to D16; D8 mentions `data_through`).

**Branch and worktree:** `feat/gsc-fresh-days` in `.claude/worktrees/gsc-fresh-days`, cut from origin/develop 1366b4c4 (slice 1, Sync now, is merged; the migration head is 0049). All paths below are relative to that worktree. Never work in the main checkout.

---

## Decisions this plan makes where the spec was silent or the code disagrees

| # | Decision | Reason |
|---|---|---|
| P1 | **Which days.** The fresh days are the days after the latest final day through today (Pacific Time), at most `FRESH_DAYS = 7` (the days `today - 6` to `today`). One `[date]` probe with `dataState=all` (`byProperty`) over that range names the days that have data; only named days are pulled. | A property whose final data stopped long ago must not pull weeks of "fresh" days. The probe costs one call and saves a detail call for every empty day. |
| P2 | **What a fresh day is pulled with.** Shape B always. The page totals (`[date, page]`) only when the context has `page_totals` (as for final days). Tracked page history needs no extra call: it lives in `fp.gsc_page_daily`, and the page totals call already returns every page that `core.urls` knows. The breakdown tables (`gsc_page_breakdown`, `gsc_page_fetches`) are keyed by whole calendar months that end at the last final day, so they never hold a fresh day and need no column. | Matches the code: `gsc_page_detail.store_history` writes into `gsc_page_daily`. |
| P3 | **Table change.** Migration 0050 adds one column, `data_state`, to `fp.gsc_page_daily`: `text NOT NULL DEFAULT 'final' CHECK (data_state IN ('final','all'))`. No new grant: both roles hold table-level grants that cover a new column. The default matters: `store_history` and about ten test inserts omit the column. | D14, narrowed to what the code needs. |
| P4 | **Placement in the pass.** After the history sweep has finished and before the tracked pages. A pass that stops on its budget returns before it. During a first import (passes back to back) fresh days are therefore pulled once, in the pass that finishes the sweep, and a short budget never delays a final day. The budget is checked before each fresh day. | Spec 5.1: "fresh days come after final days". |
| P5 | **Cost.** A pass replaces each fresh day as a whole every time (delete then insert, one transaction per table), up to 7 days, and does not skip a fresh day it stored a few minutes ago. Sync now is already limited to one pass per 5 minutes (slice 1, D4), which bounds the work. Calls per pass: 1 probe, then for each named day the detail pages plus one empty page, and with page totals the page pages plus one empty page. The budgets of `gsc_limits.py` are unchanged. | Simplest rule that is correct; the numbers of a day change during the day. |
| P6 | **Counters.** A fresh write touches no `PullState` counter (`days_stored`, `rows_stored`, `oldest_day`). `replace_day` reports `removed` as the number of **final** rows it replaced, so a fresh day that becomes final counts as a new stored day. | Otherwise `days_stored` never counts it and `rows_stored` subtracts rows that were never added. |
| P7 | **D13 and old fresh days.** `gsc_store.stored_days` is already final-only; `gsc_pages.stored_page_days` is not and becomes final-only. The pass also replaces a day stored fresh earlier however old it has grown (the "recent" list includes every stored fresh day the final probe names), and the page window starts at the oldest fresh page day. A fresh row that Google no longer names, and that is not named by the final probe, is deleted at the end of the fresh step. | A property that failed for weeks must not keep an `all` row for ever. |
| P8 | **Pacific midnight.** `today` is `pacific_today(ctx.now())`. At 00:00 Pacific a new day starts with no rows: yesterday's last partial numbers stay as the newest fresh day until the next pass replaces them with fuller ones, and the probe names today only when Google has rows for it. No special case. | Falls out of P1. |
| P9 | **Readers.** Final-only, with an explicit `data_state = 'final'` condition and a test with a non-final row dated **inside** the window: Rankings 28 days and keyword trend (already so, tests exist), page search tiles, change and verdict, page search breakdown coverage, Monitoring numbers, trend and suggestions, tier suggestions and Pages table clicks (`page_clicks`), `extras.gsc_window` and `extras.page_search_daily`, `page_sort._gsc_total`, `issues/rules._has_clicks`. Shows fresh, marked: only the page search detail `series`. **Deviation from spec 5.2:** the keyword trend is seven 4-day buckets of the final window, compared three against three, and no daily keyword series exists; a fresh day cannot join a bucket without breaking "the buckets add up to the totals". It stays final-only and `gsc-trend.ts` does not change. The internal links page drawer's daily read (`page_search_daily`) is a fixed 28-day final window with a sum, so it is final-only too. | D15: summed or compared numbers must not undercount. |
| P10 | **Where the series continues.** `window_of` cuts every period to the last final day, so a fresh point can only follow a period whose last day is the last final day. The API appends the fresh days after `final_through` to `series` (each `provisional: true`) only then. The default period (the last full calendar month) normally ends earlier and has no tail; the "last N days" choices of the period picker end on the last final day and have one. The tiles and verdict are summed from final rows only, never from the series. | Keeps D15 and the window rules. |
| P11 | **API shape.** `SeriesPoint.provisional: bool` (always sent), `PageSearchMeta.first_provisional_date: date \| null`, `IntegrationRefresh.fresh_through: date \| null` (Search Console only; the newest fresh day stored, null when it is not after `data_through`). `data_through` keeps its meaning (the latest final day; GA4's last day pulled), so the strip and the GA4 coverage text do not change. | The spec allowed either; a new field keeps every existing reader of `data_through` correct. |
| P12 | **`first_incomplete_date`.** `GoogleClient.search_analytics` now returns `AnalyticsPage(rows, first_incomplete_date)`. The pass logs the date and decides nothing by it: the final probe alone decides what is final. The key spelling in the JSON (`metadata.first_incomplete_date`, snake case) is from doc 18 section 4.4 and is **UNVERIFIED against a live call**; the client accepts the camel case spelling too and treats a missing key as null. | Spec task 2; no behaviour hangs on an unverified field. |
| P13 | **Web.** A fresh tail is drawn as a second series named "Fresh, may still change": brand colour, 2 px dotted `[1, 3]` (the "Estimates" row of doc 15, with its own role `provisional`), no tint, no end label, starting on the last final point so the line is not broken. The PNG export draws it dashed (shortcut: the PNG legend knows solid and dashed only; upgrade when a dotted PNG swatch is wanted). The page note adds "Fresh days to {date} may still change." The word is new in the glossary (S16) because "Provisional" is taken by S3 (a statistical test). The Integrations strip is unchanged; the Sync control tooltip names the fresh day. | Doc 18 section 4.4 says hatched fill and "Provisional"; doc 15 and the glossary decide otherwise and doc 18 is corrected in Task 9. |

**UNVERIFIED claims about Google's API (nothing in this plan asserts them):** (a) that `dataState=all` with `byProperty` and `[date]` is accepted and returns the current partial day; (b) the exact JSON key of `first_incomplete_date` (P12); (c) that the `[date, page]` call with `dataState=all` returns the fresh days' pages with the same completeness as the final call returns for old days; (d) when Google finalises a day (doc 18 says "typically 2 to 3 days"). The first live run on the Eventus property settles (a) to (c); the pass is written so a wrong answer costs nothing but an empty fresh step (an empty probe stores nothing and deletes stale fresh rows).

---

## Rules for every task

- Read `AGENTS.md` first. Web tasks also read `AI_DEVELOPMENT_UI_RULES.md`, `DESIGN_SYSTEM.md` and `docs/glossary/final-list.md`, and invoke the `design-taste-frontend` skill before writing markup. The project's design system outranks the skill's defaults.
- Tests first. Write the test, see it fail, write the code, see it pass.
- Checks are targeted and serial (owner rule, the Mac must stay healthy). No full suite, no `./check.sh` without a path, no dev server left running, one subagent at a time.
- Backend environment, once per shell:

```bash
colima status || colima start --cpu 10 --memory 16
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
cd backend && uv sync --frozen
```

- Backend test command shape: `uv run pytest -n 0 --no-cov <path>`. Backend static checks on changed files: `uv run ruff check <files> && uv run ruff format --check <files> && uv run mypy <files>`.
- Web setup, once: `pnpm install --frozen-lockfile` at the worktree root. Web test command shape (in `apps/web`): `pnpm vitest run --maxWorkers=1 <path>`. Web static checks: `pnpm eslint --max-warnings 0 <files>` and `pnpm typecheck`.
- No em-dashes or en-dashes in any string, comment, doc or commit message.
- Commit after each task with the message given. No attribution lines.
- After each task an independent Sonnet reviewer reads the task's diff against this plan and the spec. Fix what it finds before the next task.
- Execution mode (owner's standing rules): subagent-driven, one fresh Sonnet implementer per task, one at a time, with `model: "sonnet"` set on every Agent call. Never Opus or Fable for a subagent.
- A web task that changes `backend/openapi/v1.json` is preceded by a backend commit that does it; the web client is regenerated in its own commit right after (AGENTS.md).

## File structure

| File | Responsibility |
|---|---|
| `backend/src/idraft/db/migrations/versions/0050_gsc_page_data_state.py` | New. `data_state` on `fp.gsc_page_daily`. |
| `backend/src/idraft/db/tables.py` | Modify. The column on `gsc_page_daily`. |
| `backend/src/idraft/providers/google/client.py` | Modify. `AnalyticsPage`, `first_incomplete_date`, `search_analytics` returns a page. |
| `backend/src/idraft/api/fp/live.py` | Modify. Takes `.rows` of the page. |
| `backend/src/idraft/domain/gsc_pull.py` | Modify. `FRESH_DAYS`, `fresh_range`, `PullState.fresh_through`. |
| `backend/src/idraft/collectors/gsc_store.py` | Modify. `replace_day(data_state=)`, `fresh_days`, `drop_fresh_except`. |
| `backend/src/idraft/collectors/gsc_pages.py` | Modify. `replace_page_day(data_state=)`, final-only `stored_page_days` and `page_clicks`, `fresh_page_days`, `drop_fresh_pages_except`. |
| `backend/src/idraft/collectors/gsc_sync.py` | Modify. `_query` returns a page, `_fresh`, `_store_fresh`, `run` order, `SyncReport.fresh_days`. |
| `backend/src/idraft/api/fp/pages_repository.py` | Modify. Final-only `totals`, `clicks_by_day`, `series`, `suggestions`; new `fresh_series`. |
| `backend/src/idraft/api/fp/page_search.py` | Modify. The fresh tail and `first_provisional_date`. |
| `backend/src/idraft/api/internal_links/extras.py`, `page_sort.py`, `backend/src/idraft/api/issues/rules.py` | Modify. Final-only conditions. |
| `backend/src/idraft/api/schemas/fp_pages.py`, `schemas/integrations.py` | Modify. `provisional`, `first_provisional_date`, `fresh_through`. |
| `backend/src/idraft/api/integrations/refresh.py`, `routes.py` | Modify. `fresh_through`. |
| `backend/tests/collectors/gsc_support.py` | Modify. The fake answers `metadata.first_incomplete_date` to an all-data probe by date. |
| `backend/tests/collectors/test_gsc_fresh.py`, `backend/tests/db/test_gsc_page_data_state_schema.py` | New. |
| `apps/web/src/features/page-search/series.ts`, `panel/metric-charts.tsx`, `panel/page-search-panel.tsx` | Modify. The fresh line and the note. |
| `apps/web/src/lib/charts/category-chart.ts`, `components/app/chart/chart-legend.tsx`, `chart-frame.tsx` | Modify. Role `provisional`. |
| `apps/web/src/lib/integrations/sync-model.ts`, `use-product-sync.ts` | Modify. The tooltip names the fresh day. |
| `apps/web/messages/en.json`, `docs/glossary/terms.md`, `docs/glossary/final-list.md` | Modify. Words, glossary first. |
| `docs/18-first-party-integrations.md`, `docs/19-api-specification.md`, `docs/04-data-model.md`, `docs/design-system/15-data-visualization.md`, the spec | Modify. Task 9. |

Why the new readers are not one shared helper: each reader owns a different table or window, and an explicit `data_state = 'final'` line in each query is what the spec asks for and what a reviewer can see.

---

### Task 1: Migration 0050 and the table column

**Files:**
- Create: `backend/src/idraft/db/migrations/versions/0050_gsc_page_data_state.py`
- Create: `backend/tests/db/test_gsc_page_data_state_schema.py`
- Modify: `backend/src/idraft/db/tables.py` (the `gsc_page_daily` table)

**Read first:** `backend/src/idraft/db/migrations/versions/0045_page_search.py`, `backend/tests/db/test_page_search_schema.py` (the walk down and up test), `backend/tests/db/support.py` (`seed_tenant`, `connection`).

- [ ] **Step 1: Check the migration head is still 0049**

Run: `git fetch origin --quiet && git ls-tree --name-only origin/develop backend/src/idraft/db/migrations/versions/ | tail -2`
Expected: the last file is `0049_integration_sync_requests.py`. If a `0050` exists on origin/develop, rebase the branch and use the next free number here and in `down_revision`.

- [ ] **Step 2: Write the failing schema test**

`backend/tests/db/test_gsc_page_data_state_schema.py`:

```python
"""Migration 0050: the state of a page day, final or fresh (Search Console fresh days, spec
2026-12-01 decision D14)."""

from __future__ import annotations

import asyncpg
import pytest
from alembic import command

from idraft.db.migrate import alembic_config, upgrade_to_head
from tests.conftest import PostgresServer
from tests.db.support import connection, seed_tenant
from tests.db.test_migrations import _fresh_database, _query


async def test_a_page_day_stored_without_a_state_is_final(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "page-state")
    async with connection(migrated) as db:
        state = await db.fetchval(
            "SELECT data_state FROM fp.gsc_page_daily WHERE workspace_id = $1",
            tenant.workspace_id,
        )
    assert state == "final"


async def test_a_state_other_than_final_or_all_is_refused(migrated: PostgresServer) -> None:
    tenant = await seed_tenant(migrated, "page-state-bad")
    async with connection(migrated) as db:
        with pytest.raises(asyncpg.CheckViolationError):
            await db.execute(
                "UPDATE fp.gsc_page_daily SET data_state = 'hourly' WHERE workspace_id = $1",
                tenant.workspace_id,
            )


def test_walking_down_to_0049_removes_the_column_and_walking_up_restores_it(
    pg: PostgresServer,
) -> None:
    url = _fresh_database(pg, "page_state_walk")
    upgrade_to_head(url)
    column = (
        "SELECT column_name FROM information_schema.columns WHERE table_schema = 'fp' "
        "AND table_name = 'gsc_page_daily' AND column_name = 'data_state'"
    )
    assert _query(url, column) == ["data_state"]

    command.downgrade(alembic_config(url), "0049")
    assert _query(url, column) == []

    upgrade_to_head(url)
    assert _query(url, column) == ["data_state"]
```

- [ ] **Step 3: Run it to see it fail**

Run: `uv run pytest -n 0 --no-cov tests/db/test_gsc_page_data_state_schema.py`
Expected: FAIL (the column does not exist).

- [ ] **Step 4: Write the migration**

`backend/src/idraft/db/migrations/versions/0050_gsc_page_data_state.py`:

```python
"""Search Console fresh days: the state of a page day.

`fp.gsc_page_daily.data_state` is `final` for a day Google has finalised and `all` for a fresh day
that may still change (`fp.gsc_search_analytics` has had the column since 0015). Every row stored
so far is final, which is the default, so the code that writes a page day without naming a state
(the history of a tracked page) is unchanged. Grants are table level and already cover the new
column.

Revision ID: 0050
Revises: 0049
"""

from __future__ import annotations

from alembic import op

revision: str = "0050"
down_revision: str | None = "0049"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE fp.gsc_page_daily "
        "ADD COLUMN data_state text NOT NULL DEFAULT 'final' CHECK (data_state IN ('final', 'all'))"
    )


def downgrade() -> None:
    # Local development only: fresh rows go with the column, final rows stay.
    op.execute("DELETE FROM fp.gsc_page_daily WHERE data_state <> 'final'")
    op.execute("ALTER TABLE fp.gsc_page_daily DROP COLUMN data_state")
```

- [ ] **Step 5: Add the column to `tables.py`**

In `gsc_page_daily`, directly after the `position_sum` column:

```python
    # `final` for a day Google has finalised, `all` for a fresh day that may still change (0050).
    Column("data_state", Text, nullable=False, server_default=FetchedValue()),
```

- [ ] **Step 6: Run the schema tests**

Run: `uv run pytest -n 0 --no-cov tests/db/test_gsc_page_data_state_schema.py tests/db/test_tables.py tests/db/test_grants.py tests/db/test_page_search_schema.py tests/db/test_search_console_schema.py`
Expected: PASS. If `test_tables.py` keeps a column list for `fp.gsc_page_daily` (`rg -n "position_sum" tests/db/test_tables.py`), add `data_state` there.

- [ ] **Step 7: Static checks and commit**

```bash
uv run ruff check src/idraft/db tests/db && uv run ruff format --check src/idraft/db tests/db && uv run mypy src/idraft/db
git add backend/src/idraft/db/migrations/versions/0050_gsc_page_data_state.py backend/src/idraft/db/tables.py backend/tests/db
git commit -m "Fresh days: data_state on fp.gsc_page_daily (migration 0050)"
```

---

### Task 2: The Google client returns a page with `first_incomplete_date`, and the fake serves it

**Files:**
- Modify: `backend/src/idraft/providers/google/client.py` (`AnalyticsRow` neighbourhood, `_AnalyticsBody`, `search_analytics`)
- Modify: `backend/src/idraft/api/fp/live.py` (line 115)
- Modify: `backend/src/idraft/collectors/gsc_sync.py` (the minimal change that keeps it compiling, see Step 4)
- Modify: `backend/tests/collectors/gsc_support.py` (`FakeSearchConsole`)
- Modify: `backend/tests/collectors/test_gsc_support_filtered.py` (the `_read` helper)
- Test: `backend/tests/providers/google/test_client.py`, `backend/tests/collectors/test_gsc_support_filtered.py`

**Read first:** `search_analytics` in the client, `_ask`/`_read` in `test_gsc_support_filtered.py`.

Whether `dataState` is an argument: it is already (`data_state: Literal["final", "all"] = "final"`), and the body sends it. What the client lacks is the response `metadata`: `_AnalyticsBody` ignores extra keys, so `first_incomplete_date` is dropped today.

- [ ] **Step 1: Write the failing client tests**

Append to `backend/tests/providers/google/test_client.py` (add `AnalyticsPage` and `AnalyticsRow` to the existing import from `idraft.providers.google.client` if they are not there, and `GoogleResponseError` from `idraft.providers.google.errors` if it is not imported):

```python
def _analytics_answer(metadata: object) -> httpx.MockTransport:
    def answer(request: httpx.Request) -> httpx.Response:
        body: dict[str, object] = {
            "rows": [
                {"keys": ["2026-11-20"], "clicks": 3.0, "impressions": 30, "ctr": 0.1, "position": 4.0}
            ]
        }
        if metadata is not None:
            body["metadata"] = metadata
        return httpx.Response(200, json=body)

    return httpx.MockTransport(answer)


async def _page(metadata: object) -> AnalyticsPage:
    return await _client(_analytics_answer(metadata)).search_analytics(
        "ya29.x",
        "sc-domain:a.example",
        start_date=date(2026, 11, 20),
        end_date=date(2026, 11, 22),
        dimensions=("date",),
        data_state="all",
    )


async def test_search_analytics_gives_the_rows_and_the_first_incomplete_date() -> None:
    page = await _page({"first_incomplete_date": "2026-11-21"})

    assert page.rows == [AnalyticsRow(keys=("2026-11-20",), clicks=3, impressions=30, position=4.0)]
    assert page.first_incomplete_date == date(2026, 11, 21)


async def test_the_camel_case_spelling_of_the_key_is_read_too() -> None:
    assert (await _page({"firstIncompleteDate": "2026-11-21"})).first_incomplete_date == date(
        2026, 11, 21
    )


async def test_an_answer_without_metadata_has_no_first_incomplete_date() -> None:
    assert (await _page(None)).first_incomplete_date is None
    assert (await _page({})).first_incomplete_date is None


async def test_a_first_incomplete_date_that_is_not_a_date_is_an_answer_google_does_not_document() -> None:
    with pytest.raises(GoogleResponseError):
        await _page({"first_incomplete_date": "yesterday"})


async def test_search_analytics_sends_the_data_state_it_is_given() -> None:
    (final,) = await _search_bodies()
    (fresh,) = await _search_bodies(data_state="all")
    assert (final["dataState"], fresh["dataState"]) == ("final", "all")
```

- [ ] **Step 2: Run them to see them fail**

Run: `uv run pytest -n 0 --no-cov tests/providers/google/test_client.py -k "first_incomplete or camel_case or without_metadata or data_state_it_is_given"`
Expected: FAIL (`search_analytics` returns a list, which has no `rows`).

- [ ] **Step 3: Change the client**

In `client.py` add `AliasChoices` to the pydantic import (`from pydantic import AliasChoices, AwareDatetime, BaseModel, ConfigDict, Field, ValidationError`). After the `AnalyticsRow` dataclass add:

```python
@dataclass(frozen=True, slots=True)
class AnalyticsPage:
    """One page of `searchAnalytics.query`. `first_incomplete_date` is the first day whose numbers
    may still change; Google sends it only for a request for `dataState = all` grouped by date
    (docs/18 section 4.4), and it is None otherwise."""

    rows: list[AnalyticsRow]
    first_incomplete_date: date | None
```

Replace `_AnalyticsBody` with:

```python
class _AnalyticsMetadata(BaseModel):
    model_config = ConfigDict(extra="ignore")

    # Doc 18 section 4.4 writes the key in snake case. UNVERIFIED against a live call: the camel
    # case spelling is accepted as well, and a missing key is None.
    first_incomplete_date: date | None = Field(
        default=None,
        validation_alias=AliasChoices("first_incomplete_date", "firstIncompleteDate"),
    )


class _AnalyticsBody(BaseModel):
    model_config = ConfigDict(extra="ignore")

    # Left out of the answer when nothing matched; a `startRow` past the end is HTTP 200 with none.
    rows: list[_AnalyticsRow] = Field(default_factory=list)
    metadata: _AnalyticsMetadata = Field(default_factory=_AnalyticsMetadata)
```

In `search_analytics` change the return annotation to `-> AnalyticsPage`, update the first sentence of its docstring to end with "It returns the rows and `first_incomplete_date`.", and replace the tail of the method (from `rows = _parse(...)` to the end) with:

```python
        parsed = _parse(_AnalyticsBody, response)
        rows = parsed.rows
        if any(len(row.keys) != len(dimensions) for row in rows):
            raise GoogleResponseError("a row does not carry the requested dimensions")
        return AnalyticsPage(
            rows=[
                AnalyticsRow(
                    keys=tuple(row.keys),
                    clicks=round(row.clicks),
                    impressions=round(row.impressions),
                    position=row.position,
                )
                for row in rows
            ],
            first_incomplete_date=parsed.metadata.first_incomplete_date,
        )
```

- [ ] **Step 4: Keep the two callers compiling**

In `backend/src/idraft/api/fp/live.py` the call at line 115 becomes `return (await self.google.search_analytics(...)).rows` (wrap the existing call in parentheses and append `.rows`; the arguments do not change).

In `backend/src/idraft/collectors/gsc_sync.py`, `_Pass._query` returns the page now; Task 3 rewrites its callers properly. For this task make the smallest change: in `_query`, change `return await self._ctx.google.search_analytics(` to `return (await self._ctx.google.search_analytics(` and close with `)).rows`. Task 3 replaces it.

In `backend/tests/collectors/test_gsc_support_filtered.py` the last line of `_read` becomes `return (await google.search_analytics(token, SITE, **{**options, **changes})).rows`.

- [ ] **Step 5: Make the fake serve the metadata (test first)**

Append to `backend/tests/collectors/test_gsc_support_filtered.py` (add `crm_rows` to its import from `tests.collectors.gsc_support` if it is not there):

```python
async def test_an_all_data_probe_by_date_names_the_first_incomplete_day() -> None:
    fake, google, token = await _session()
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows())
    options: dict[str, Any] = {"start_date": day, "end_date": day, "dimensions": ("date",)}

    fresh = await google.search_analytics(token, SITE, data_state="all", **options)
    final = await google.search_analytics(token, SITE, **options)

    assert fresh.first_incomplete_date == day
    assert [row.keys for row in fresh.rows] == [(day.isoformat(),)]
    assert final.first_incomplete_date is None
    assert final.rows == []

    fake.first_incomplete = day + timedelta(days=1)
    moved = await google.search_analytics(token, SITE, data_state="all", **options)
    assert moved.first_incomplete_date == day + timedelta(days=1)
```

Run it: `uv run pytest -n 0 --no-cov tests/collectors/test_gsc_support_filtered.py -k first_incomplete`
Expected: FAIL (`AttributeError` on `first_incomplete`, or no date).

In `FakeSearchConsole.__init__` (`gsc_support.py`) add:

```python
        # What an all-data probe by date names as `first_incomplete_date`; the day after
        # `final_through` when None.
        self.first_incomplete: date | None = None
```

In `_analytics`, replace the last line of the method (`return httpx.Response(200, json={"rows": rows} if rows else {})`, the one after the `else:` branch that builds the detail rows) with:

```python
        answer: dict[str, Any] = {"rows": rows} if rows else {}
        if body["dataState"] == "all" and body["dimensions"] == ["date"]:
            first = self.first_incomplete or self.final_through + timedelta(days=1)
            answer["metadata"] = {"first_incomplete_date": first.isoformat()}
        return httpx.Response(200, json=answer)
```

- [ ] **Step 6: Run the touched tests**

Run: `uv run pytest -n 0 --no-cov tests/providers/google/test_client.py tests/collectors/test_gsc_support_filtered.py tests/collectors/test_gsc_sync.py tests/collectors/test_gsc_pages.py tests/api/fp/test_live.py`
Expected: PASS (the pull still behaves as before).

- [ ] **Step 7: Static checks and commit**

```bash
uv run ruff check src/idraft/providers src/idraft/api/fp/live.py src/idraft/collectors tests/providers tests/collectors && uv run ruff format --check src/idraft/providers src/idraft/api/fp/live.py src/idraft/collectors tests/providers tests/collectors && uv run mypy src/idraft/providers src/idraft/api/fp/live.py src/idraft/collectors
git add backend/src/idraft/providers backend/src/idraft/api/fp/live.py backend/src/idraft/collectors/gsc_sync.py backend/tests/providers backend/tests/collectors
git commit -m "Fresh days: the Google client returns first_incomplete_date, and the fake serves it"
```

---
### Task 3: The pass pulls the fresh days and replaces them with final numbers

**Files:**
- Modify: `backend/src/idraft/domain/gsc_pull.py`
- Modify: `backend/src/idraft/collectors/gsc_store.py`
- Modify: `backend/src/idraft/collectors/gsc_pages.py`
- Modify: `backend/src/idraft/collectors/gsc_sync.py`
- Create: `backend/tests/collectors/test_gsc_fresh.py`
- Modify: `backend/tests/domain/test_gsc_pull.py`, `backend/tests/collectors/test_gsc_pages.py`, `backend/tests/collectors/test_gsc_sync.py` (one test rewritten)

**Read first:** `gsc_sync.py` (`_Pass.run`, `_query`, `_store`, `_pages_window`), `gsc_store.replace_day`, `gsc_pages.replace_page_day`, `tests/collectors/test_gsc_sync.py` (the helpers `_pull` and `_state`), `tests/collectors/gsc_support.py`.

How the code reads today, so the changes below are exact: `gsc_store.stored_days` already counts only `data_state = 'final'` days (so a fresh day is never skipped as already stored for the Search Console detail, D13 holds there); `replace_day` hardcodes `'final'` and counts every row it removes; `gsc_pages.stored_page_days` counts any row; the fake already serves `dataState=all` for all three shapes and a day after `final_through` only to such a request.

- [ ] **Step 1: Write the failing unit tests of the pure rules**

Append to `backend/tests/domain/test_gsc_pull.py` (extend its import to `from idraft.domain.gsc_pull import PullState, fresh_range, window_of`):

```python
def test_the_newest_fresh_day_survives_the_round_trip_and_an_old_state_has_none() -> None:
    state = PullState(recent_done=True, window_end=END, fresh_through=date(2026, 11, 4))

    written = state.write({})

    assert PullState.read(written) == state
    del written["gsc"]["fresh_through"]
    assert PullState.read(written).fresh_through is None


def test_the_fresh_days_are_the_days_after_the_final_one_and_never_more_than_seven() -> None:
    today = date(2026, 12, 1)

    assert fresh_range(date(2026, 11, 28), today) == (date(2026, 11, 29), today)
    # a property whose final data stopped long ago: only the last seven days
    assert fresh_range(date(2026, 10, 1), today) == (date(2026, 11, 25), today)
    assert fresh_range(today, today) is None
    assert fresh_range(date(2026, 12, 2), today) is None
```

Run: `uv run pytest -n 0 --no-cov tests/domain/test_gsc_pull.py` Expected: FAIL (`fresh_range` and `fresh_through` do not exist).

- [ ] **Step 2: Implement the pure rules**

In `backend/src/idraft/domain/gsc_pull.py`, after `RETRY_MINUTES`:

```python
# Days after the latest final day that a pass pulls with `dataState = all`, today included. A
# property whose final data stopped long ago is limited to the last seven days (docs/18 section 4.4).
FRESH_DAYS: Final = 7
```

After `window_of`:

```python
def fresh_range(latest: date, today: date) -> tuple[date, date] | None:
    """The days a pass asks for with `dataState = all`: the days after `latest`, the latest final
    day, through `today`, at most `FRESH_DAYS` of them. None when there is none."""
    start = max(latest + timedelta(days=1), today - timedelta(days=FRESH_DAYS - 1))
    return (start, today) if start <= today else None
```

In `PullState` add the field after `retry_after`:

```python
    # The newest day stored as fresh (`data_state = 'all'`), or None. Absent from a state written
    # before fresh days existed, which reads as None: the version does not change.
    fresh_through: date | None = None
```

In `read` add `fresh_through=_date(found.get("fresh_through")),` after the `retry_after=` line, and in `write` add after `"retry_after": ...,`:

```python
                "fresh_through": (
                    None if self.fresh_through is None else self.fresh_through.isoformat()
                ),
```

Run: `uv run pytest -n 0 --no-cov tests/domain/test_gsc_pull.py` Expected: PASS.

- [ ] **Step 3: Write the failing store and pull tests**

`backend/tests/collectors/test_gsc_fresh.py`:

```python
"""Search Console fresh days (spec 2026-12-01 section 5.1, decisions D12 and D13): the days after
the latest final day are stored as `all`, replaced as a whole on every pass, and replaced by final
numbers once Google finalises them."""

from __future__ import annotations

import itertools
from datetime import date, timedelta
from typing import Any

import pytest
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from idraft.collectors.gsc_store import fresh_days, load_integration, replace_day
from idraft.collectors.gsc_sync import Outcome, SyncReport, day_rows, sync_integration
from idraft.db.engine import workspace_transaction
from idraft.domain.gsc_pull import PullState
from idraft.providers.google.client import AnalyticsRow
from tests.api.auth.support import execute, fetch
from tests.api.internal_links.support import url_id
from tests.collectors.gsc_support import (
    SITE,
    FakeSearchConsole,
    Property,
    Row,
    crm_rows,
    fill,
    integration_row,
    make_property,
    stored,
    sync_context,
    today,
)
from tests.conftest import PostgresServer

type Sessions = async_sessionmaker[AsyncSession]
PRICING = "https://example.com/pricing"


async def _pull(
    sessions: Sessions, fake: FakeSearchConsole, prop: Property, **changes: Any
) -> SyncReport:
    return await sync_integration(
        sync_context(sessions, fake, **changes), prop.workspace_id, prop.integration_id
    )


def _state(row: dict[str, Any]) -> PullState:
    return PullState.read(row["backfill_state"])


def _states(rows: list[tuple[Any, ...]]) -> dict[date, set[str]]:
    """The data states stored for each day: a day's rows are all of one state."""
    found: dict[date, set[str]] = {}
    for row in rows:
        found.setdefault(row[0], set()).add(row[9])
    return found


@pytest.fixture
def fake() -> FakeSearchConsole:
    return FakeSearchConsole()


async def test_the_days_after_the_last_final_day_are_stored_as_fresh_and_counted_apart(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    final = fill(fake, SITE, days=10)
    fresh = [fake.final_through + timedelta(days=n) for n in (1, 2)]
    for day in fresh:
        fake.set_day(SITE, day, crm_rows(5))

    report = await _pull(worker_db, fake, prop)

    assert report.outcome is Outcome.DONE
    assert (report.days_written, report.fresh_days) == (10, 2)
    states = _states(await stored(migrated, prop.integration_id))
    assert {day: states[day] for day in fresh} == {day: {"all"} for day in fresh}
    assert {state for day in final for state in states[day]} == {"final"}
    state = _state(await integration_row(migrated, prop.integration_id))
    # the window and the counters are the final days' alone
    assert (state.window_end, state.fresh_through, state.days_stored) == (
        final[-1],
        fresh[-1],
        10,
    )
    assert state.rows_stored == 10 * 5
    # one probe for all data, from the day after the last final day to today
    probes = [
        body
        for _, body in fake.requests
        if body["dimensions"] == ["date"] and body["dataState"] == "all"
    ]
    assert [(body["startDate"], body["endDate"]) for body in probes] == [
        (fresh[0].isoformat(), today().isoformat())
    ]
    # a fresh day is asked for with all data, a final day with final data
    fresh_text = {day.isoformat() for day in fresh}
    for body in fake.detail_requests():
        assert (body["dataState"] == "all") == (body["startDate"] in fresh_text)


async def test_a_fresh_day_is_replaced_as_a_whole_each_pass_and_by_final_numbers_once_final(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=10)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows(5))
    await _pull(worker_db, fake, prop)

    # still fresh, and Google now has fewer rows for it: the old rows are gone, not added to
    fake.set_day(SITE, day, [Row("erp", "usa", "DESKTOP", 1, 2)])
    await _pull(worker_db, fake, prop)
    rows = [row for row in await stored(migrated, prop.integration_id) if row[0] == day]
    assert [(row[1], row[9], row[6]) for row in rows] == [("erp", "all", 1)]

    # Google finalises the day: its final numbers replace the fresh ones and it is counted once
    fake.final_through = day
    fake.set_day(SITE, day, crm_rows(7))
    report = await _pull(worker_db, fake, prop)

    assert report.days_written == 1
    rows = [row for row in await stored(migrated, prop.integration_id) if row[0] == day]
    assert len(rows) == 5
    assert {row[9] for row in rows} == {"final"}
    state = _state(await integration_row(migrated, prop.integration_id))
    assert (state.window_end, state.fresh_through, state.days_stored) == (day, None, 11)
    assert state.rows_stored == len(await stored(migrated, prop.integration_id)) == 11 * 5


async def test_a_fresh_day_that_google_no_longer_names_is_dropped(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=10)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows(5))
    await _pull(worker_db, fake, prop)
    assert _state(await integration_row(migrated, prop.integration_id)).fresh_through == day

    del fake.days[SITE][day]
    report = await _pull(worker_db, fake, prop)

    assert report.fresh_days == 0
    assert [row for row in await stored(migrated, prop.integration_id) if row[9] == "all"] == []
    assert _state(await integration_row(migrated, prop.integration_id)).fresh_through is None


async def test_a_day_stored_fresh_long_ago_is_replaced_by_its_final_numbers(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    days = fill(fake, SITE, days=40)
    await _pull(worker_db, fake, prop)
    # a day older than the trailing days that the pull left marked fresh (a property that failed
    # for weeks): the next pass must still turn it final
    old = days[-16]
    await execute(
        migrated,
        "UPDATE fp.gsc_search_analytics SET data_state = 'all' "
        "WHERE integration_id = $1 AND metric_date = $2",
        prop.integration_id,
        old,
    )
    fake.requests.clear()

    report = await _pull(worker_db, fake, prop)

    assert report.days_written == 1
    assert fake.detail_days() == [old.isoformat()]
    assert _states(await stored(migrated, prop.integration_id))[old] == {"final"}


async def test_a_property_whose_final_data_stopped_pulls_only_the_last_seven_days(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fake.final_through = today() - timedelta(days=40)
    fill(fake, SITE, days=3)
    for back in (20, 1):
        fake.set_day(SITE, today() - timedelta(days=back), crm_rows())

    report = await _pull(worker_db, fake, prop)

    assert report.fresh_days == 1
    probes = [
        body
        for _, body in fake.requests
        if body["dimensions"] == ["date"] and body["dataState"] == "all"
    ]
    assert [(body["startDate"], body["endDate"]) for body in probes] == [
        ((today() - timedelta(days=6)).isoformat(), today().isoformat())
    ]
    fresh = {row[0] for row in await stored(migrated, prop.integration_id) if row[9] == "all"}
    assert fresh == {today() - timedelta(days=1)}


async def test_fresh_days_wait_while_the_first_import_is_unfinished(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=40)
    fake.set_day(SITE, fake.final_through + timedelta(days=1), crm_rows())
    ticks = itertools.count()

    first = await _pull(
        worker_db, fake, prop, monotonic=lambda: float(next(ticks)), budget=timedelta(seconds=32)
    )

    assert first.more is True
    assert first.fresh_days == 0
    assert [body for _, body in fake.requests if body["dataState"] == "all"] == []

    second = await _pull(worker_db, fake, prop)

    assert (second.more, second.fresh_days) == (False, 1)


async def test_writing_a_fresh_day_over_final_rows_fails_instead_of_replacing_them(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    days = fill(fake, SITE, days=3)
    await _pull(worker_db, fake, prop)
    day = days[-1]
    # the same key as a stored final row: query "crm software", USA, desktop
    rows, _ = day_rows(
        [AnalyticsRow((day.isoformat(), "crm software", "usa", "DESKTOP"), 1, 2, 3.0)], day
    )

    with pytest.raises(IntegrityError):
        async with workspace_transaction(worker_db, prop.workspace_id) as db:
            facts = await load_integration(db, prop.workspace_id, prop.integration_id)
            assert facts is not None
            await replace_day(db, facts, day, rows, data_state="all")

    assert _states(await stored(migrated, prop.integration_id))[day] == {"final"}


async def test_fresh_days_lists_the_days_that_are_not_final(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=5)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows())
    await _pull(worker_db, fake, prop)

    async with workspace_transaction(worker_db, prop.workspace_id) as db:
        facts = await load_integration(db, prop.workspace_id, prop.integration_id)
        assert facts is not None
        assert await fresh_days(db, facts) == {day}


async def test_page_totals_of_a_fresh_day_are_fresh_and_replaced_once_the_day_is_final(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    await url_id(migrated, PRICING)
    fill(fake, SITE, days=40)
    day = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, day, crm_rows(5))
    fake.set_page_day(SITE, day, [(PRICING, 4, 40)])
    sql = (
        "SELECT data_state, clicks FROM fp.gsc_page_daily "
        "WHERE integration_id = $1 AND metric_date = $2"
    )

    await sync_integration(
        sync_context(worker_db, fake, page_totals=True), prop.workspace_id, prop.integration_id
    )
    rows = await fetch(migrated, sql, prop.integration_id, day)
    assert [(row["data_state"], row["clicks"]) for row in rows] == [("all", 4)]
    asked = [body for body in fake.page_requests() if body["startDate"] == day.isoformat()]
    assert {body["dataState"] for body in asked} == {"all"}

    fake.final_through = day
    fake.set_page_day(SITE, day, [(PRICING, 6, 60)])
    await sync_integration(
        sync_context(worker_db, fake, page_totals=True), prop.workspace_id, prop.integration_id
    )
    rows = await fetch(migrated, sql, prop.integration_id, day)
    assert [(row["data_state"], row["clicks"]) for row in rows] == [("final", 6)]
```

Append to `backend/tests/collectors/test_gsc_pages.py` (extend its import from `idraft.collectors.gsc_pages` with `drop_fresh_pages_except` and `fresh_page_days`):

```python
async def test_a_fresh_page_day_is_not_a_stored_final_day_and_replaces_only_fresh_rows(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    prop = await make_property(migrated, FakeSearchConsole())
    await url_id(migrated, PRICING)
    fresh_day = DAY + timedelta(days=1)
    async with workspace_transaction(worker_db, prop.workspace_id) as db:
        facts = await load_integration(db, prop.workspace_id, prop.integration_id)
        assert facts is not None
        final_rows, _ = page_day_rows([row(PRICING, 3, 30, DAY)], DAY)
        await replace_page_day(db, facts, DAY, final_rows)
        fresh_rows, _ = page_day_rows([row(PRICING, 500, 5000, fresh_day)], fresh_day)
        await replace_page_day(db, facts, fresh_day, fresh_rows, data_state="all")

        assert await stored_page_days(db, facts, DAY, fresh_day) == {DAY}
        assert await fresh_page_days(db, facts) == {fresh_day}

        # a second fresh write replaces the first; it never touches the final day
        again, _ = page_day_rows([row(PRICING, 600, 6000, fresh_day)], fresh_day)
        await replace_page_day(db, facts, fresh_day, again, data_state="all")
        await drop_fresh_pages_except(db, facts, [])
        assert await fresh_page_days(db, facts) == set()
        assert await stored_page_days(db, facts, DAY, fresh_day) == {DAY}
```

- [ ] **Step 4: Run them to see them fail**

Run: `uv run pytest -n 0 --no-cov tests/collectors/test_gsc_fresh.py tests/collectors/test_gsc_pages.py`
Expected: FAIL (`fresh_days`, `data_state=`, `fresh_page_days` and the pass behaviour do not exist).

- [ ] **Step 5: The store**

In `backend/src/idraft/collectors/gsc_store.py`: change `from collections.abc import Mapping, Sequence` to `from collections.abc import Collection, Mapping, Sequence`, and `from typing import Any, Protocol, cast` to `from typing import Any, Literal, Protocol, cast`. After `INSERT_CHUNK = 2_000` add `DataState = Literal["final", "all"]`. Replace the `Replaced` dataclass with:

```python
@dataclass(frozen=True, slots=True)
class Replaced:
    # Final rows the day had before. A fresh day's rows are not final rows replaced, so they are
    # counted in `removed_fresh` and the pull's counters never see them.
    removed: int
    written: int
    # Rows that repeated a key (query, country, device) and were summed.
    collapsed: int
    removed_fresh: int = 0
```

Replace `replace_day` from its signature through the `deleted = ...`/`removed = ...` lines with the following (the rest of the function, from `queries = {` on, is unchanged except for the `"data_state"` value and the return):

```python
async def replace_day(
    db: AsyncSession,
    facts: IntegrationFacts,
    day: date,
    rows: Sequence[DayRow],
    *,
    data_state: DataState = "final",
) -> Replaced:
    """Make `rows` the day's rows, stored as `data_state`: delete what the day had, insert the new
    ones. A final write replaces everything the day had; a fresh write (`all`) replaces only fresh
    rows, so final rows are never overwritten (the insert then fails on the key). Running it again
    with the same rows changes nothing (docs/18 section 4.4, the documented exception to
    append-only). The caller holds the transaction and saves the progress in it."""
    merged: dict[tuple[bytes, str, str], tuple[int, int, Decimal]] = {}
    for row in rows:
        key = (row.query_hash, row.country, row.device)
        clicks, impressions, position = merged.get(key, (0, 0, Decimal(0)))
        merged[key] = (
            clicks + row.clicks,
            impressions + row.impressions,
            position + row.position_sum,
        )
    day_rows_of = (
        gsc_search_analytics.c.workspace_id == facts.workspace_id,
        gsc_search_analytics.c.integration_id == facts.integration_id,
        gsc_search_analytics.c.metric_date == day,
        gsc_search_analytics.c.search_type == SEARCH_TYPE,
    )
    # Rows per page, from the first version of the pull, go without being counted as a replaced
    # day: the day was not stored in this shape before.
    await db.execute(
        delete(gsc_search_analytics).where(*day_rows_of, gsc_search_analytics.c.url_id != ALL_PAGES)
    )
    fresh = await db.execute(
        delete(gsc_search_analytics).where(*day_rows_of, gsc_search_analytics.c.data_state != "final")
    )
    removed_fresh = cast("CursorResult[Any]", fresh).rowcount
    removed = 0
    if data_state == "final":
        deleted = await db.execute(delete(gsc_search_analytics).where(*day_rows_of))
        removed = cast("CursorResult[Any]", deleted).rowcount
```

In the insert values change `"data_state": "final",` to `"data_state": data_state,`, and the return to:

```python
    return Replaced(
        removed=removed,
        written=len(merged),
        collapsed=len(rows) - len(merged),
        removed_fresh=removed_fresh,
    )
```

After `stored_days` add:

```python
async def fresh_days(db: AsyncSession, facts: IntegrationFacts) -> set[date]:
    """The days stored as fresh (`data_state` other than final) over all pages."""
    rows = await db.execute(
        select(gsc_search_analytics.c.metric_date)
        .where(
            gsc_search_analytics.c.workspace_id == facts.workspace_id,
            gsc_search_analytics.c.integration_id == facts.integration_id,
            gsc_search_analytics.c.search_type == SEARCH_TYPE,
            gsc_search_analytics.c.url_id == ALL_PAGES,
            gsc_search_analytics.c.data_state != "final",
        )
        .distinct()
    )
    return {row.metric_date for row in rows}


async def drop_fresh_except(db: AsyncSession, facts: IntegrationFacts, keep: Collection[date]) -> int:
    """Delete the fresh rows of every day not in `keep`: a day Google no longer has numbers for.
    Final rows are never touched. Returns the rows deleted."""
    deleted = await db.execute(
        delete(gsc_search_analytics).where(
            gsc_search_analytics.c.workspace_id == facts.workspace_id,
            gsc_search_analytics.c.integration_id == facts.integration_id,
            gsc_search_analytics.c.search_type == SEARCH_TYPE,
            gsc_search_analytics.c.data_state != "final",
            gsc_search_analytics.c.metric_date.not_in(list(keep)),
        )
    )
    return cast("CursorResult[Any]", deleted).rowcount
```

- [ ] **Step 6: The page store**

In `backend/src/idraft/collectors/gsc_pages.py` change `from collections.abc import Collection, Sequence` (already so) and import `from idraft.collectors.gsc_store import DataState, IntegrationFacts`. Replace the signature, docstring and the `delete(...)` statement of `replace_page_day`:

```python
async def replace_page_day(
    db: AsyncSession,
    facts: IntegrationFacts,
    day: date,
    rows: Sequence[PageDayRow],
    *,
    data_state: DataState = "final",
) -> tuple[int, int]:
    """Make `rows` the day's rows, stored as `data_state`. Returns (written, unknown): the rows
    kept, and the pages whose URL `core.urls` does not know. A final write replaces every row of
    the day; a fresh write (`all`) replaces only fresh rows, so a final row is never overwritten
    (the insert then fails on the key). Running it again with the same rows changes nothing."""
```

(the lines that build `ids` stay), then:

```python
    gone = delete(gsc_page_daily).where(
        gsc_page_daily.c.workspace_id == facts.workspace_id,
        gsc_page_daily.c.integration_id == facts.integration_id,
        gsc_page_daily.c.metric_date == day,
    )
    if data_state == "all":
        gone = gone.where(gsc_page_daily.c.data_state != "final")
    await db.execute(gone)
```

In the `kept` dicts add `"data_state": data_state,` after `"position_sum": ...`. Replace `stored_page_days` and add two functions after it:

```python
async def stored_page_days(
    db: AsyncSession, facts: IntegrationFacts, start: date, end: date
) -> set[date]:
    """The days between `start` and `end` that have final page rows. A fresh day does not count,
    so the pull fetches it again once it is final (spec D13)."""
    rows = await db.execute(
        select(gsc_page_daily.c.metric_date)
        .where(
            gsc_page_daily.c.workspace_id == facts.workspace_id,
            gsc_page_daily.c.integration_id == facts.integration_id,
            gsc_page_daily.c.data_state == "final",
            gsc_page_daily.c.metric_date.between(start, end),
        )
        .distinct()
    )
    return {row.metric_date for row in rows}


async def fresh_page_days(db: AsyncSession, facts: IntegrationFacts) -> set[date]:
    """The days that have fresh page rows."""
    rows = await db.execute(
        select(gsc_page_daily.c.metric_date)
        .where(
            gsc_page_daily.c.workspace_id == facts.workspace_id,
            gsc_page_daily.c.integration_id == facts.integration_id,
            gsc_page_daily.c.data_state != "final",
        )
        .distinct()
    )
    return {row.metric_date for row in rows}


async def drop_fresh_pages_except(
    db: AsyncSession, facts: IntegrationFacts, keep: Collection[date]
) -> None:
    """Delete the fresh page rows of every day not in `keep`. Final rows are never touched."""
    await db.execute(
        delete(gsc_page_daily).where(
            gsc_page_daily.c.workspace_id == facts.workspace_id,
            gsc_page_daily.c.integration_id == facts.integration_id,
            gsc_page_daily.c.data_state != "final",
            gsc_page_daily.c.metric_date.not_in(list(keep)),
        )
    )
```

- [ ] **Step 7: The pass**

In `backend/src/idraft/collectors/gsc_sync.py`:

(a) Imports: `from idraft.collectors.gsc_store import DataState, DayRow, IntegrationFacts`; add `fresh_range` to the `from idraft.domain.gsc_pull import (...)` list (after `PullState`); add `AnalyticsPage` to the client import (before `AnalyticsRow`).

(b) `SyncReport`: add a last field `fresh_days: int = 0` (comment: "Fresh days stored by the pass; they are not in `days_written`").

(c) `_Pass.__init__`: after `self.rows_written = 0` add `self.fresh_days = 0`.

(d) Replace `_query` with (the body is the existing one, with the new argument and the page returned as it is):

```python
    async def _query(
        self,
        *,
        start: date,
        end: date,
        dimensions: Sequence[Dimension],
        start_row: int = 0,
        filters: Sequence[DimensionFilter] = (),
        row_limit: int | None = None,
        data_state: DataState = "final",
    ) -> AnalyticsPage:
        """One call, within the budgets. A 401 gets one new access token and one more try."""
        facts = self._facts
        for renew in (False, True):
            token = await self._access_token(renew=renew)
            await self._ctx.limiter.acquire(user=facts.account, site=facts.site_url)
            self.calls += 1
            try:
                return await self._ctx.google.search_analytics(
                    token,
                    facts.site_url,
                    start_date=start,
                    end_date=end,
                    dimensions=dimensions,
                    data_state=data_state,
                    # Google refuses property aggregation for a call that filters by page.
                    aggregation=(
                        "byProperty" if tuple(dimensions) == ("date",) and not filters else "auto"
                    ),
                    start_row=start_row,
                    row_limit=row_limit or self._ctx.page_size,
                    filters=filters,
                )
            except GoogleUnauthorizedError:
                if renew:
                    raise
            except GoogleQuotaError:
                self._ctx.limiter.quota_exceeded(site=facts.site_url)
                raise
        raise AssertionError("unreachable: the second try returns or raises")  # pragma: no cover
```

(e) The callers. `_final_days`: `rows = (await self._query(start=start, end=end, dimensions=("date",))).rows`. Replace `_day` and `_page_day`:

```python
    async def _day(self, day: date, data_state: DataState = "final") -> list[AnalyticsRow]:
        rows: list[AnalyticsRow] = []
        while True:
            page = (
                await self._query(
                    start=day,
                    end=day,
                    dimensions=DETAIL_DIMENSIONS,
                    start_row=len(rows),
                    data_state=data_state,
                )
            ).rows
            if not page:
                return rows
            rows.extend(page)

    async def _page_day(self, day: date, data_state: DataState = "final") -> list[AnalyticsRow]:
        rows: list[AnalyticsRow] = []
        while True:
            page = (
                await self._query(
                    start=day,
                    end=day,
                    dimensions=("date", "page"),
                    start_row=len(rows),
                    data_state=data_state,
                )
            ).rows
            if not page:
                return rows
            rows.extend(page)
```

In `_page_query` the returned value becomes `(await self._query(start=start, end=end, dimensions=dimensions, filters=filters, row_limit=row_limit)).rows`.

(f) Add these two methods before `_out_of_time`:

```python
    async def _store_fresh(self, day: date) -> None:
        """One fresh day: shape B and, with page totals, the page rows, each replaced as a whole and
        marked `all`. No counter of the state moves."""
        rows, skipped = day_rows(await self._day(day, "all"), day)
        async with workspace_transaction(self._ctx.sessions, self._facts.workspace_id) as db:
            await gsc_store.replace_day(db, self._facts, day, rows, data_state="all")
        if self._ctx.page_totals:
            page_rows, unreadable = gsc_pages.page_day_rows(await self._page_day(day, "all"), day)
            async with workspace_transaction(self._ctx.sessions, self._facts.workspace_id) as db:
                await gsc_pages.replace_page_day(db, self._facts, day, page_rows, data_state="all")
            skipped += unreadable
        self.fresh_days += 1
        if skipped:
            _log.info(
                "gsc fresh rows set aside",
                integration_id=str(self._facts.integration_id),
                day=day.isoformat(),
                skipped=skipped,
            )

    async def _fresh(self, latest: date, today: date) -> bool:
        """The days after the latest final day through today, as Search Console has them now
        (`dataState = all`). One probe by date names the days that have data; each is pulled and
        stored as a whole, and the fresh rows of any other day are dropped. True when it stopped on
        the budget. Final days are never read or written here."""
        span = fresh_range(latest, today)
        named: list[date] = []
        if span is not None:
            probe = await self._query(
                start=span[0], end=span[1], dimensions=("date",), data_state="all"
            )
            try:
                named = sorted(
                    {
                        day
                        for day in (date.fromisoformat(row.keys[0]) for row in probe.rows)
                        if span[0] <= day <= span[1]
                    }
                )
            except ValueError:
                raise GoogleResponseError("a day of the fresh probe is not a date") from None
            incomplete = probe.first_incomplete_date
            _log.info(
                "gsc fresh probe",
                integration_id=str(self._facts.integration_id),
                days=len(named),
                first_incomplete=None if incomplete is None else incomplete.isoformat(),
            )
        for day in named:
            if self._out_of_time():
                return True
            await self._store_fresh(day)
        async with workspace_transaction(self._ctx.sessions, self._facts.workspace_id) as db:
            await gsc_store.drop_fresh_except(db, self._facts, named)
            if self._ctx.page_totals:
                await gsc_pages.drop_fresh_pages_except(db, self._facts, named)
            state = replace(self.state, fresh_through=named[-1] if named else None)
            await gsc_store.save_state(db, self._facts, state, last_error=None)
        self.state = state
        return False
```

(g) Replace `run` with:

```python
    async def run(self) -> bool:
        """The pass. True when it stopped on its budget with days left."""
        today = pacific_today(self._ctx.now())
        oldest = history_start(today)
        probe = await self._final_days(oldest, today)
        latest = probe[-1] if probe else today - timedelta(days=FINAL_LAG_DAYS)
        window_start, _ = window_of(latest)

        # The days that end the window first, so the Rankings columns fill; on later runs only the
        # trailing days, the ones that may have become final since. A day stored fresh is replaced
        # by its final numbers whatever its age (spec D13): `stored_days` counts final days only.
        first_run = not self.state.recent_done
        recent_from = window_start if first_run else latest - timedelta(days=TRAILING_DAYS - 1)
        async with workspace_transaction(self._ctx.sessions, self._facts.workspace_id) as db:
            fresh_stored = await gsc_store.fresh_days(db, self._facts)
        recent = [day for day in probe if recent_from <= day <= latest or day in fresh_stored]
        have = await self._stored(min([recent_from, *fresh_stored]), latest)
        for day in recent:
            if day in have:
                continue
            if self._out_of_time():
                return True
            await self._store(day)
        if self._ctx.page_totals:
            async with workspace_transaction(self._ctx.sessions, self._facts.workspace_id) as db:
                fresh_pages = await gsc_pages.fresh_page_days(db, self._facts)
            if await self._pages_window(probe, min([window_start, *fresh_pages]), latest):
                return True

        # The sweep's ends are set once, to the first day the recent pass covers; a state that lost
        # them (it is read tolerantly) gets them again, so the pass cannot end with the history
        # neither done nor planned, and no day between the sweep and the recent days is left out.
        state = self.state
        if not state.complete:
            state = replace(
                state,
                history_next=state.history_next or oldest,
                history_until=state.history_until or recent_from,
            )
        await self._checkpoint(replace(state, recent_done=True, window_end=latest).succeeded())

        first, until = self.state.history_next, self.state.history_until
        if not self.state.complete and first is not None and until is not None:
            for day in [day for day in probe if first <= day < until]:
                if self._out_of_time():
                    return True
                await self._store(day, history_next=day + timedelta(days=1))
            await self._checkpoint(replace(self.state, complete=True))
        # The fresh days come after every final day, so a short budget never delays a final day, and
        # before the tracked pages, so a page Google cannot answer for never holds them back.
        if await self._fresh(latest, today):
            return True
        return self._ctx.page_totals and await self._tracked_pages(latest)
```

(h) `_report`: add `fresh_days=pull.fresh_days,` to the `SyncReport(...)`; in the `"gsc pass done"` log add `fresh_days=pull.fresh_days,`.

- [ ] **Step 8: Rewrite the one existing test that described the old rule**

In `backend/tests/collectors/test_gsc_sync.py` replace `test_the_pull_asks_only_for_final_data_one_day_at_a_time` with:

```python
async def test_the_final_pull_asks_for_final_data_one_day_at_a_time_and_the_fresh_pull_for_all_data(
    worker_db: Sessions, migrated: PostgresServer, fake: FakeSearchConsole
) -> None:
    prop = await make_property(migrated, fake)
    fill(fake, SITE, days=5)
    # numbers of a day that is not final yet exist: they are stored apart, as fresh
    fresh = fake.final_through + timedelta(days=1)
    fake.set_day(SITE, fresh, crm_rows())

    await _pull(worker_db, fake, prop)

    for _, body in fake.requests:
        assert (body["dataState"] == "all") == (body["startDate"] == fresh.isoformat())
    for body in fake.detail_requests():
        assert body["startDate"] == body["endDate"]
        # No page: grouped by page, a search that shows two pages counts an impression for each
        assert body["dimensions"] == ["date", "query", "country", "device"]
        assert body["type"] == "web"
    probe = [
        body
        for _, body in fake.requests
        if body["dimensions"] == ["date"] and body["dataState"] == "final"
    ]
    assert len(probe) == 1
    assert probe[0]["startDate"] == history_start(today()).isoformat()
    states = {row[0]: row[9] for row in await stored(migrated, prop.integration_id)}
    assert states[fresh] == "all"
    assert {state for day, state in states.items() if day != fresh} == {"final"}
```

(The fresh probe starts on the fresh day, so the first assertion holds for it as well.)

- [ ] **Step 9: Run the collector tests**

Run: `uv run pytest -n 0 --no-cov tests/collectors/test_gsc_fresh.py tests/collectors/test_gsc_sync.py tests/collectors/test_gsc_pages.py tests/collectors/test_gsc_tracked_pages.py tests/collectors/test_gsc_page_detail.py tests/collectors/test_gsc_plan.py tests/collectors/test_gsc_support_filtered.py tests/domain/test_gsc_pull.py`
Expected: PASS. Tests that count requests or compare a whole `backfill_state` (the quota test `quota_after = 1 + 4 * 2`, `test_a_second_pass_changes_nothing...`, the budget tests) are expected to pass unchanged: the fresh probe is one extra call after the final days, a pass with no fresh day writes `fresh_through = None`, and the fresh step makes no budget check without a named day. If one fails, `rg -n "backfill_state" tests/collectors` shows which asserts a whole state, and the fix is to add `"fresh_through": None` to its expected dict, never to change the pass.

- [ ] **Step 10: Static checks and commit**

```bash
uv run ruff check src/idraft/domain src/idraft/collectors tests/collectors tests/domain && uv run ruff format --check src/idraft/domain src/idraft/collectors tests/collectors tests/domain && uv run mypy src/idraft/domain src/idraft/collectors
git add backend/src/idraft/domain/gsc_pull.py backend/src/idraft/collectors backend/tests/collectors backend/tests/domain/test_gsc_pull.py
git commit -m "Fresh days: the pass stores the days after the last final day and replaces them with final numbers"
```

---

### Task 4: Every reader that sums, compares or judges uses final days only

**Files:**
- Modify: `backend/src/idraft/api/fp/pages_repository.py` (`totals`, `clicks_by_day`, `series`, `suggestions`)
- Modify: `backend/src/idraft/collectors/gsc_pages.py` (`page_clicks`)
- Modify: `backend/src/idraft/api/internal_links/extras.py` (`gsc_window`, `page_search_daily`)
- Modify: `backend/src/idraft/api/internal_links/page_sort.py` (`_gsc_total`)
- Modify: `backend/src/idraft/api/issues/rules.py` (`_has_clicks`)
- Modify tests: `backend/tests/api/fp/pages_support.py`, `tests/api/fp/test_tracked_pages.py`, `tests/api/fp/test_page_search.py`, `tests/api/internal_links/test_page_extras.py`, `test_page_search.py`, `test_page_sort_extra.py`, `tests/api/issues/test_sources.py`, `tests/collectors/test_gsc_pages.py`

**Read first:** each module named above at the cited function.

The rule, per reader (all read `fp.gsc_page_daily` unless stated):

| Reader | Rule after this task | Test |
|---|---|---|
| Rankings 28 days and keyword trend (`api/keywords/gsc_repository.py`, `_sums` and `sorted_total`, table `gsc_search_analytics`) | Final only. **Already so** (`a.data_state == "final"`); nothing changes. | Exists: `tests/api/keywords/test_tracked_keyword_gsc.py` lines 268 and 391 store an `all` row inside the window. |
| Page search tiles, change, verdict (`pages_repository.series`, summed in `page_search._with_numbers`) and breakdown coverage (`pages_repository.totals`) | Final only | Tracked pages and page search tests below |
| Monitoring numbers and trend (`totals`, `clicks_by_day`), suggestions (`suggestions`, `tracked._clicks_28d` through `totals`) | Final only | Tracked pages tests below |
| Pages table clicks and impressions, tier suggestions (`gsc_pages.page_clicks`, used by `extras.gsc_of` and `suggestions.py`) | Final only | Page extras and pages tests below |
| Pages table state (`extras.gsc_window`, the "one stored page day in the window" check) | Final only: a window with only fresh rows is `pending` | Page extras test |
| Page drawer daily read (`extras.page_search_daily`) | Final only | Internal links page search test |
| Pages table sort (`page_sort._gsc_total`) | Final only | Sort test |
| Issues `clicks-page-broken` and `clicks-page-orphan` (`rules._has_clicks`) | Final only | Issues test |
| Page search `series` (the chart) | Final days in the period, then a marked fresh tail | Task 5 |

Each test below stores a non-final row on a day that is **inside** the window (no final row on that day), because a window ends on the last final day and a fresh row dated after it would pass without any fix.

- [ ] **Step 1: Test helpers**

In `backend/tests/api/fp/pages_support.py` change `days` to take the state (keyword, after `position`):

```python
async def days(
    pg: PostgresServer,
    workspace: Workspace,
    project_id: uuid.UUID,
    integration_id: uuid.UUID,
    page: int,
    first: date,
    clicks: Sequence[int],
    impressions: Sequence[int],
    position: str | None,
    *,
    data_state: str = "final",
) -> None:
    """One row a day from `first`; `position` is the day's average, stored as position times
    impressions, or None for rows stored before positions were kept. `data_state` is `final` or
    `all` (a fresh day)."""
    dates = [first + timedelta(days=offset) for offset in range(len(clicks))]
    sums = [
        None if position is None else Decimal(position) * impression for impression in impressions
    ]
    await execute(
        pg,
        "INSERT INTO fp.gsc_page_daily (integration_id, metric_date, url_id, workspace_id, "
        "project_id, clicks, impressions, position_sum, data_state) "
        "SELECT $1, d, $2, $3, $4, c, i, p, $9 "
        "FROM unnest($5::date[], $6::int[], $7::int[], $8::numeric[]) AS t(d, c, i, p)",
        integration_id,
        page,
        workspace.id,
        project_id,
        dates,
        list(clicks),
        list(impressions),
        sums,
        data_state,
    )
```

- [ ] **Step 2: Write the failing reader tests**

Append to `backend/tests/api/fp/test_tracked_pages.py`:

```python
async def test_a_fresh_day_inside_the_period_is_left_out_of_the_numbers_and_the_trend(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await connect(migrated, workspace, project)
    page = (await seed_pages(migrated, workspace, project, {"/pricing": "Pricing"}))["/pricing"]
    await track(migrated, workspace, project, [page])
    await days(
        migrated, workspace, project, integration, page, OCT, [10, 0, 5], [100, 50, 20], "4.0"
    )
    # a fresh row on a day of the period that has no final row
    await days(
        migrated, workspace, project, integration, page, OCT + timedelta(days=9), [777], [7770],
        "4.0", data_state="all",
    )  # fmt: skip
    await marker(migrated, workspace, project, integration, page, "history", HISTORY_START, FINAL)

    body = await _list(
        api, workspace, project, owner, compare="none", **{"from": "2026-10-01", "to": "2026-10-31"}
    )

    [row] = body["data"]
    assert (row["current"]["clicks"], row["current"]["impressions"]) == (15, 170)
    assert row["trend"][9] == 0
    assert sum(row["trend"]) == 15


async def test_a_page_with_only_fresh_rows_is_not_a_suggestion(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _world(resources, migrated)
    integration = await connect(migrated, workspace, project)
    ids = await seed_pages(migrated, workspace, project, {"/top": "Top", "/fresh": None})
    since = FINAL - timedelta(days=27)
    await days(migrated, workspace, project, integration, ids["/top"], since, [400], [4000], None)
    await days(
        migrated, workspace, project, integration, ids["/fresh"], since + timedelta(days=1),
        [900], [9000], None, data_state="all",
    )  # fmt: skip

    body = (await _get(api, workspace, project, owner, "suggestions")).json()

    assert [row["path"] for row in body["data"]] == ["/top"]
```

Append to `backend/tests/api/fp/test_page_search.py` (add `timedelta` to its `from datetime import date` import):

```python
async def test_a_fresh_day_inside_the_period_is_not_in_the_totals_or_the_series(
    google: Harness, limiter: GscLimiter
) -> None:
    w = await world(google)
    workspace, project, _, fake = w
    integration = await connect(google.pg, workspace, project, fake=fake)
    page = (await seed_pages(google.pg, workspace, project, {"/p": None}))["/p"]
    await days(google.pg, workspace, project, integration, page, OCT, [10, 0, 5], [100, 50, 20], "4.0")
    await days(
        google.pg, workspace, project, integration, page, OCT + timedelta(days=9), [777], [7770],
        "4.0", data_state="all",
    )  # fmt: skip
    await marker(google.pg, workspace, project, integration, page, "history", HISTORY_START, FINAL)

    response = await get(google, w, page, compare="none", **OCTOBER)

    data = response.json()["data"]
    assert (data["current"]["clicks"], data["current"]["impressions"]) == (15, 170)
    assert data["series"][9]["clicks"] == 0
```

Append to `backend/tests/collectors/test_gsc_pages.py` (extend its `gsc_pages` import with nothing new; `page_clicks` is imported already):

```python
async def test_page_clicks_count_final_days_only(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    prop = await make_property(migrated, FakeSearchConsole())
    page = await url_id(migrated, PRICING)
    fresh_day = DAY + timedelta(days=1)
    async with workspace_transaction(worker_db, prop.workspace_id) as db:
        facts = await load_integration(db, prop.workspace_id, prop.integration_id)
        assert facts is not None
        final_rows, _ = page_day_rows([row(PRICING, 3, 30, DAY)], DAY)
        await replace_page_day(db, facts, DAY, final_rows)
        fresh_rows, _ = page_day_rows([row(PRICING, 500, 5000, fresh_day)], fresh_day)
        await replace_page_day(db, facts, fresh_day, fresh_rows, data_state="all")

        found = await page_clicks(
            db, prop.workspace_id, prop.project_id, prop.integration_id, (DAY, fresh_day), None
        )

    assert found[page].clicks == 3
    assert found[page].impressions == 30
```

In `backend/tests/api/internal_links/test_page_extras.py` add after `test_search_console_is_pending_until_a_page_day_is_stored_then_missing_pages_are_zero`:

```python
async def _page_day_row(
    pg: PostgresServer,
    workspace: Workspace,
    project: uuid.UUID,
    integration: uuid.UUID,
    url: int,
    days_ago: int,
    clicks: int,
    data_state: str,
) -> None:
    await execute(
        pg,
        "INSERT INTO fp.gsc_page_daily (integration_id, metric_date, url_id, workspace_id, "
        "project_id, clicks, impressions, data_state) VALUES ($1, $2, $3, $4, $5, $6, $6 * 10, $7)",
        integration,
        date.today() - timedelta(days=days_ago),
        url,
        workspace.id,
        project,
        clicks,
        data_state,
    )


async def test_a_fresh_page_day_inside_the_window_is_not_clicks_and_not_a_stored_day(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project, _, ids, _ = await _setup(migrated, worker_db)
    viewer = await member(resources, migrated, workspace, "viewer")
    integration = await gsc_property(migrated, workspace, project)
    base = project_url(workspace, project, "internal-links", "pages")

    await _page_day_row(migrated, workspace, project, integration, ids["/pricing"], 5, 500, "all")
    only_fresh = await api.get(base, params={"include": "gsc"}, headers=viewer.headers)
    await _page_day_row(migrated, workspace, project, integration, ids["/pricing"], 3, 7, "final")
    both = await api.get(base, params={"include": "gsc"}, headers=viewer.headers)

    assert {row["extras"]["gsc"]["state"] for row in only_fresh.json()["data"]} == {"pending"}
    rows = {row["path"]: row["extras"]["gsc"] for row in both.json()["data"]}
    assert (rows["/pricing"]["state"], rows["/pricing"]["clicks"]) == ("ok", 7)
    assert rows["/pricing"]["impressions"] == 70
```

(If `uuid` or `Workspace` is not imported in that file, add `import uuid` and `from tests.api.auth.support import Workspace` to the existing imports.)

In `backend/tests/api/internal_links/test_page_search.py` give `_store_day` a state and add the test:

```python
async def _store_day(
    pg: PostgresServer,
    workspace: Workspace,
    project: uuid.UUID,
    integration: uuid.UUID,
    url: int,
    day: date,
    clicks: int,
    impressions: int,
    data_state: str = "final",
) -> None:
    await execute(
        pg,
        "INSERT INTO fp.gsc_page_daily (integration_id, metric_date, url_id, workspace_id, "
        "project_id, clicks, impressions, data_state) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
        integration,
        day,
        url,
        workspace.id,
        project,
        clicks,
        impressions,
        data_state,
    )


async def test_a_fresh_day_is_not_in_the_daily_read(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, ids = await _site(migrated)
    viewer = await member(resources, migrated, workspace, "viewer")
    integration = await gsc_property(migrated, workspace, project)
    last = date.today() - timedelta(days=3)
    await _store_day(migrated, workspace, project, integration, ids["/pricing"], last, 6, 110)
    fresh_day = last - timedelta(days=1)
    await _store_day(
        migrated, workspace, project, integration, ids["/pricing"], fresh_day, 900, 9000, "all"
    )

    data = (await _read(api, workspace, project, ids["/pricing"], viewer.headers)).json()["data"]

    assert (data["clicks"], data["impressions"]) == (6, 110)
    assert {row["date"]: row["clicks"] for row in data["days"]}[fresh_day.isoformat()] == 0
```

(The existing `_store_day` is replaced by the version above; its callers pass six positional values and keep working.)

In `backend/tests/api/internal_links/test_page_sort_extra.py` add after `test_clicks_sort_by_google_clicks_and_are_all_equal_without_a_property`:

```python
async def test_the_clicks_sort_ignores_fresh_days(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, ids, headers = await _site(migrated, resources)
    integration = await gsc_property(migrated, workspace, project)
    for path, clicks, days_ago, state in (
        ("/c", 9, 3, "final"),
        ("/e", 4, 3, "final"),
        ("/a", 9999, 5, "all"),
    ):
        await execute(
            migrated,
            "INSERT INTO fp.gsc_page_daily (integration_id, metric_date, url_id, workspace_id, "
            "project_id, clicks, impressions, data_state) VALUES ($1, $2, $3, $4, $5, $6, 90, $7)",
            integration,
            date.today() - timedelta(days=days_ago),
            ids[path],
            workspace.id,
            project,
            clicks,
            state,
        )

    down = await _walk(api, workspace, project, headers, "-clicks")

    assert down[:2] == ["/c", "/e"]
```

In `backend/tests/api/issues/test_sources.py` give `Site.stored_day` a state and add the test:

```python
    async def stored_day(
        self,
        integration: uuid.UUID,
        path: str,
        clicks: int,
        *,
        days_ago: int = 3,
        data_state: str = "final",
    ) -> None:
        """One stored day of clicks of a page of this project under `integration`."""
        await execute(
            self.pg,
            "INSERT INTO fp.gsc_page_daily (integration_id, metric_date, url_id, "
            "workspace_id, project_id, clicks, impressions, data_state) "
            "VALUES ($1, $2, $3, $4, $5, $6, 10, $7)",
            integration,
            date.today() - timedelta(days=days_ago),
            self.ids[path],
            self.workspace.id,
            self.project,
            clicks,
            data_state,
        )
```

```python
async def test_a_fresh_day_does_not_make_clicks(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, resources, migrated)
    integration = await site.page_days({"/lost": 7})
    # inside the 28 days of the window, but fresh: Google may still change it
    await site.stored_day(integration, "/gone", 500, days_ago=5, data_state="all")

    row = (await site.rows())["clicks-page-broken"]

    assert (row["pages"], row["clicks"]) == (0, 0)
    assert await site.found("clicks-page-broken") == {}
```

- [ ] **Step 3: Run them to see them fail**

Run: `uv run pytest -n 0 --no-cov tests/api/fp/test_tracked_pages.py tests/api/fp/test_page_search.py tests/collectors/test_gsc_pages.py tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_search.py tests/api/internal_links/test_page_sort_extra.py tests/api/issues/test_sources.py -k "fresh or final_days_only"`
Expected: FAIL, each on the number a fresh row adds.

- [ ] **Step 4: Add the conditions**

`pages_repository.py`: in the `.where(...)` of `totals`, `clicks_by_day`, `series` and `suggestions` add the line `_D.data_state == "final",` directly after the `_D.integration_id == integration_id,` line (in `suggestions` it follows `_D.integration_id == integration_id,` as well, before `_D.metric_date.between(*window),`). Add to the docstrings of `totals`, `series` and `suggestions` the words "Final days only."

`gsc_pages.py`, `page_clicks`: add `gsc_page_daily.c.data_state == "final",` after the `integration_id` line of its `.where(...)`, and "Final days only." to its docstring.

`extras.py`: in `gsc_window`'s `exists().where(...)` and in `page_search_daily`'s `.where(...)` add `gsc_page_daily.c.data_state == "final",` after the `integration_id` condition.

`page_sort.py`, `_gsc_total`: add `gsc_page_daily.c.data_state == "final",` after the `integration_id` condition.

`rules.py`, `_has_clicks`: add `gsc_page_daily.c.data_state == "final",` after the `integration_id` condition.

- [ ] **Step 5: Run the reader tests**

Run: `uv run pytest -n 0 --no-cov tests/api/fp tests/collectors/test_gsc_pages.py tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_search.py tests/api/internal_links/test_page_sort_extra.py tests/api/internal_links/test_tier_suggestions.py tests/api/issues tests/api/keywords/test_tracked_keyword_gsc.py`
Expected: PASS.

- [ ] **Step 6: Static checks and commit**

```bash
uv run ruff check src/idraft/api src/idraft/collectors tests/api tests/collectors && uv run ruff format --check src/idraft/api src/idraft/collectors tests/api tests/collectors && uv run mypy src/idraft/api src/idraft/collectors
git add backend/src backend/tests
git commit -m "Fresh days: every reader that sums, compares or judges reads final days only"
```

---
### Task 5: The page search series continues into the fresh days, each marked provisional

**Files:**
- Modify: `docs/19-api-specification.md` (line 1738, the page search row), written before the code
- Modify: `backend/src/idraft/api/schemas/fp_pages.py` (`SeriesPoint`, `PageSearchMeta`)
- Modify: `backend/src/idraft/api/fp/pages_repository.py` (`fresh_series`, a shared row reader)
- Modify: `backend/src/idraft/api/fp/page_search.py` (`_points`, `_fresh_points`, `_with_numbers`, `detail`)
- Modify: `backend/openapi/v1.json` (regenerated)
- Test: `backend/tests/api/fp/test_page_search.py`

**Read first:** `page_search._with_numbers` and `detail`, `tracked.resolve_windows`, `domain/page_search.window_of` (a period is cut to the last final day), `tests/api/fp/pages_support.py`.

The contract first (spec 5.2: "OpenAPI contract and docs/19 first").

- [ ] **Step 1: Write the contract in docs/19**

In `docs/19-api-specification.md` line 1738 (the `GET {P}/fp/page-search/{url_id}` row) make two replacements. First, in the response shape replace `meta: { state, property, final_through, window, compare_window, history_from, retry_after } }` with `meta: { state, property, final_through, window, compare_window, history_from, retry_after, first_provisional_date } }`. Second, replace the sentence `The series has one point for every day of the period (`{ date, clicks, impressions, position }`); a day without a stored row has 0 clicks and impressions and no position.` with:

```
The series has one point for every day of the period (`{ date, clicks, impressions, position, provisional }`); a day without a stored row has 0 clicks and impressions and no position, and every one of these points has `provisional: false`. When the period ends on the last final day (`meta.final_through`), the series goes on with one point for each fresh day after it, oldest first: days Search Console has not finalised, stored with `data_state = 'all'`, each with `provisional: true`, so the series is longer than the period. `meta.first_provisional_date` is the first of them, and null when there is none (a period that ends before the last final day, such as the default last full month, has none). `current`, `previous` and `health` are sums of final days only and never include a fresh day.
```

- [ ] **Step 2: Write the failing tests**

In `backend/tests/api/fp/test_page_search.py` (it must import `timedelta`: `from datetime import date, timedelta`) first update the existing assertion in `test_a_day_without_a_row_is_zero_with_no_position`: the dict that `series[0]` is compared with gains `"provisional": False`, and the one for `series[3]` too:

```python
    assert series[0] == {
        "date": "2026-10-01",
        "clicks": 10,
        "impressions": 100,
        "position": pytest.approx(4.0),
        "provisional": False,
    }
    assert series[3] == {
        "date": "2026-10-04",
        "clicks": 0,
        "impressions": 0,
        "position": None,
        "provisional": False,
    }
```

Then append:

```python
async def test_a_period_that_ends_on_the_last_final_day_goes_on_into_the_fresh_days(
    google: Harness, limiter: GscLimiter
) -> None:
    w = await world(google)
    workspace, project, _, fake = w
    integration = await connect(google.pg, workspace, project, fake=fake)
    page = (await seed_pages(google.pg, workspace, project, {"/p": None}))["/p"]
    await days(
        google.pg, workspace, project, integration, page, FINAL - timedelta(days=2),
        [10, 20, 30], [100, 200, 300], "4.0",
    )  # fmt: skip
    await days(
        google.pg, workspace, project, integration, page, FINAL + timedelta(days=1),
        [900, 800], [9000, 8000], "6.0", data_state="all",
    )  # fmt: skip
    await marker(google.pg, workspace, project, integration, page, "history", HISTORY_START, FINAL)

    response = await get(google, w, page, compare="none", **{"from": "2026-11-20", "to": "2026-11-22"})

    body = response.json()
    series = body["data"]["series"]
    assert [point["date"] for point in series] == [
        "2026-11-20",
        "2026-11-21",
        "2026-11-22",
        "2026-11-23",
        "2026-11-24",
    ]
    assert [point["provisional"] for point in series] == [False, False, False, True, True]
    assert series[3]["clicks"] == 900
    assert series[3]["position"] == pytest.approx(6.0)
    # the totals are the final days' alone
    assert (body["data"]["current"]["clicks"], body["data"]["current"]["impressions"]) == (60, 600)
    assert body["meta"]["window"] == {"from": "2026-11-20", "to": "2026-11-22", "days": 3}
    assert body["meta"]["first_provisional_date"] == "2026-11-23"


async def test_the_default_period_has_no_fresh_tail(google: Harness, limiter: GscLimiter) -> None:
    w = await world(google)
    workspace, project, _, _ = w
    integration, page = await pricing(google, w)
    await days(
        google.pg, workspace, project, integration, page, FINAL + timedelta(days=1),
        [900], [9000], "6.0", data_state="all",
    )  # fmt: skip

    response = await get(google, w, page)

    body = response.json()
    assert len(body["data"]["series"]) == 31
    assert {point["provisional"] for point in body["data"]["series"]} == {False}
    assert body["meta"]["first_provisional_date"] is None
    assert body["data"]["current"]["clicks"] == 317


async def test_a_fresh_day_is_not_read_from_a_period_that_ends_before_the_last_final_day(
    google: Harness, limiter: GscLimiter
) -> None:
    w = await world(google)
    workspace, project, _, fake = w
    integration = await connect(google.pg, workspace, project, fake=fake)
    page = (await seed_pages(google.pg, workspace, project, {"/p": None}))["/p"]
    await days(
        google.pg, workspace, project, integration, page, FINAL + timedelta(days=1),
        [900], [9000], "6.0", data_state="all",
    )  # fmt: skip
    await marker(google.pg, workspace, project, integration, page, "history", HISTORY_START, FINAL)

    response = await get(google, w, page, compare="none", **{"from": "2026-11-01", "to": "2026-11-10"})

    assert len(response.json()["data"]["series"]) == 10
    assert response.json()["meta"]["first_provisional_date"] is None
```

- [ ] **Step 3: Run them to see them fail**

Run: `uv run pytest -n 0 --no-cov tests/api/fp/test_page_search.py -k "fresh or provisional or without_a_row"`
Expected: FAIL (`provisional` and `first_provisional_date` are not in the answer).

- [ ] **Step 4: The schemas**

In `backend/src/idraft/api/schemas/fp_pages.py`, `SeriesPoint` gains a last field:

```python
    provisional: bool = Field(
        description="True for a fresh day: Search Console has not finalised it and its numbers "
        "may still change. False for a final day."
    )
```

`PageSearchMeta` gains (after `retry_after`):

```python
    first_provisional_date: date | None = Field(
        description="The first fresh day of the series, which then ends with fresh points. Null "
        "when the series has none: the period ends before the last final day, or no fresh day "
        "is stored."
    )
```

- [ ] **Step 5: The repository**

In `backend/src/idraft/api/fp/pages_repository.py` add `Iterable` to the `collections.abc` import and, above `series`, the shared reader; then make `series` use it and add `fresh_series` after it:

```python
def _by_day(rows: Iterable[Any]) -> dict[date, Totals]:
    return {
        day: Totals(
            clicks,
            impressions,
            position_sum or Decimal(0),
            0 if position_sum is None else impressions,
        )
        for day, clicks, impressions, position_sum in rows
    }
```

In `series` replace the `return {...}` dictionary comprehension with `return _by_day(rows)`. Then:

```python
async def fresh_series(
    db: AsyncSession,
    workspace_id: UUID,
    project_id: UUID,
    integration_id: UUID,
    url_id: int,
    after: date,
) -> dict[date, Totals]:
    """The fresh days of one page after `after`, the last final day: rows Search Console may still
    change (`data_state = 'all'`). They are drawn, never summed into a period."""
    rows = await db.execute(
        select(_D.metric_date, _D.clicks, _D.impressions, _D.position_sum).where(
            _D.workspace_id == workspace_id,
            _D.project_id == project_id,
            _D.integration_id == integration_id,
            _D.url_id == url_id,
            _D.data_state == "all",
            _D.metric_date > after,
        )
    )
    return _by_day(rows)
```

- [ ] **Step 6: The service**

In `backend/src/idraft/api/fp/page_search.py`: in `_points` add `provisional=False,` to the `SeriesPoint(...)`. After `_points` add:

```python
def _fresh_points(found: dict[date, Totals]) -> list[SeriesPoint]:
    """The fresh days after a period, oldest first, each marked provisional."""
    return [
        SeriesPoint(
            date=day,
            clicks=totals.clicks,
            impressions=totals.impressions,
            position=totals.position,
            provisional=True,
        )
        for day, totals in sorted(found.items())
    ]
```

Change `_with_numbers` to take the last final day and append the tail only to a period that ends on it:

```python
async def _with_numbers(
    key: tuple[AsyncSession, UUID, UUID, UUID],
    data: PageSearchData,
    history: date,
    windows: Windows,
    final_through: date,
) -> PageSearchData:
    """The page with its stored totals, health and series for the periods. `key` is the
    database, workspace, project and integration the statements of the repository take. The
    totals are sums of final days; a period that ends on the last final day also gets the fresh
    days after it in its series, marked, and never in a total."""
    url_id = int(data.url_id)
    window, compared = windows
    days_now = await repository.series(*key, url_id, window)
    days_before = {} if compared is None else await repository.series(*key, url_id, compared)
    # The totals are the sums of the stored days; a period with no stored day has no entry.
    before = {url_id: sum(days_before.values(), Totals())} if days_before else {}
    previous = previous_totals(url_id, before, history, compared)
    current_view, previous_view, health = period_views(
        sum(days_now.values(), Totals()), previous, window, compared
    )
    earlier: list[SeriesPoint] = []
    if previous is not None and compared is not None:
        earlier = _points(compared, days_before)
    tail: list[SeriesPoint] = []
    if window[1] == final_through:
        tail = _fresh_points(await repository.fresh_series(*key, url_id, final_through))
    return data.model_copy(
        update={
            "current": current_view,
            "previous": previous_view,
            "health": health,
            "series": [*_points(window, days_now), *tail],
            "previous_series": earlier,
        }
    )
```

In `detail`, change the branch condition to `if windows is not None and scope.integration_id is not None and scope.final_through is not None:` (`windows` is only set when `scope.final_through` is, so this only satisfies the type checker) and the call inside it to `data = await _with_numbers(key, data, history, windows, scope.final_through)`. Then build the meta with the first fresh day:

```python
        first_fresh = next((point.date for point in data.series if point.provisional), None)
        meta = search_meta(scope, windows)
        return PageSearchResponse(
            data=data,
            meta=PageSearchMeta(
                **meta.model_dump(),
                history_from=history,
                retry_after=retry_after,
                first_provisional_date=first_fresh,
            ),
        )
```

(replacing the existing `meta = ...` and `return PageSearchResponse(...)` lines at the end of `detail`).

- [ ] **Step 7: Regenerate the contract and run the tests**

```bash
rg -n "SeriesPoint\(" src
uv run python -m idraft.api.openapi > openapi/v1.json
uv run pytest -n 0 --no-cov tests/api/fp tests/api/test_openapi.py
```
Expected: the `rg` shows only the two constructors in `page_search.py`; the tests PASS (if `tests/api/fp/test_tracked_pages.py` or `test_page_search.py` builds a `PageSearchMeta` or `SeriesPoint` by hand, add the new field there).

- [ ] **Step 8: Static checks and commit**

```bash
uv run ruff check src/idraft/api tests/api/fp && uv run ruff format --check src/idraft/api tests/api/fp && uv run mypy src/idraft/api
git add backend/src/idraft/api backend/tests/api/fp backend/openapi/v1.json docs/19-api-specification.md
git commit -m "Fresh days: the page search series goes on into the fresh days, each marked provisional"
```

---

### Task 6: `Integration.refresh.fresh_through`

**Files:**
- Modify: `backend/src/idraft/api/integrations/refresh.py`
- Modify: `backend/src/idraft/api/schemas/integrations.py` (`IntegrationRefresh`)
- Modify: `backend/src/idraft/api/integrations/routes.py` (`_refresh`)
- Modify: `backend/openapi/v1.json` (regenerated), `docs/19-api-specification.md` (line 1717)
- Test: `backend/tests/api/integrations/test_refresh_model.py`, `backend/tests/api/integrations/test_sync_state.py`

Decision P11: `data_through` keeps meaning "the latest final day" (Search Console) and "the last day pulled" (GA4); the fresh day is a new field.

- [ ] **Step 1: Write the failing test**

Append to `backend/tests/api/integrations/test_refresh_model.py`:

```python
def test_fresh_through_is_the_newest_fresh_day_after_the_final_one_and_only_for_search_console() -> None:
    state = PullState(
        recent_done=True, complete=True, window_end=date(2026, 11, 28), fresh_through=date(2026, 11, 30)
    )
    ga4_state = Ga4PullState(through=date(2026, 11, 30), complete=True)

    gsc = _of("gsc", backfill_state=state.write({}))
    ga4 = _of("ga4", backfill_state=ga4_state.write({}))

    assert gsc is not None and ga4 is not None
    assert (gsc.data_through, gsc.fresh_through) == (date(2026, 11, 28), date(2026, 11, 30))
    assert ga4.fresh_through is None


def test_a_fresh_day_that_is_not_after_the_final_day_is_not_reported() -> None:
    caught_up = PullState(
        recent_done=True, complete=True, window_end=date(2026, 11, 30), fresh_through=date(2026, 11, 29)
    )
    none = PullState(recent_done=True, complete=True, window_end=date(2026, 11, 30))

    for state in (caught_up, none):
        found = _of("gsc", backfill_state=state.write({}))
        assert found is not None
        assert found.fresh_through is None
```

Run: `uv run pytest -n 0 --no-cov tests/api/integrations/test_refresh_model.py`
Expected: FAIL (`fresh_through` is not on `Refresh`).

- [ ] **Step 2: Implement**

`refresh.py`: add `fresh_through: date | None` to the `Refresh` dataclass after `data_through`. Replace `_progress` and its use:

```python
def _progress(
    kind: str, backfill_state: Mapping[str, Any] | None
) -> tuple[date | None, datetime | None, bool, date | None]:
    """The last day the property's stored numbers reach, when a failed pass is tried again,
    whether the first import is finished, and the newest fresh day (Search Console only: a day
    after the last final day that Google may still change)."""
    if kind == "gsc":
        gsc = PullState.read(backfill_state)
        fresh = (
            gsc.fresh_through
            if gsc.window_end is not None
            and gsc.fresh_through is not None
            and gsc.fresh_through > gsc.window_end
            else None
        )
        return gsc.window_end, gsc.retry_after, gsc.complete, fresh
    ga4 = Ga4PullState.read(backfill_state)
    return ga4.through, ga4.retry_at, ga4.complete, None
```

In `refresh_of`: `through, retry, complete, fresh = _progress(kind, backfill_state)` and add `fresh_through=fresh,` to the returned `Refresh(...)` after `data_through=through,`.

`schemas/integrations.py`, `IntegrationRefresh`: after `data_through` add

```python
    fresh_through: date | None = Field(
        description="Search Console only: the newest fresh day stored, a day after `data_through` "
        "that Google has not finalised and may still change. Null when there is none, and for "
        "GA4."
    )
```

`routes.py`, `_refresh`: add `fresh_through=found.fresh_through,` after `data_through=found.data_through,`.

`tests/api/integrations/test_sync_state.py`: in the expected dict that holds `"data_through": None,` (near line 174) add `"fresh_through": None,` after it.

`docs/19-api-specification.md` line 1717: in the `Integration.refresh` shape replace `data_through, next_sync_at` with `data_through, fresh_through, next_sync_at` and append the sentence: ` For Search Console `data_through` is the latest final day and `fresh_through` the newest day after it stored as fresh (Google may still change it); `fresh_through` is null when there is none and always null for GA4.`

- [ ] **Step 3: Regenerate and test**

```bash
uv run python -m idraft.api.openapi > openapi/v1.json
uv run pytest -n 0 --no-cov tests/api/integrations tests/api/test_openapi.py
```
Expected: PASS.

- [ ] **Step 4: Static checks and commit**

```bash
uv run ruff check src/idraft/api tests/api/integrations && uv run ruff format --check src/idraft/api tests/api/integrations && uv run mypy src/idraft/api
git add backend/src/idraft/api backend/tests/api/integrations backend/openapi/v1.json docs/19-api-specification.md
git commit -m "Fresh days: Integration.refresh names the newest fresh day"
```

---

### Task 7: Web client regenerated, with the mocks

**Files:**
- Modify: `apps/web/src/lib/api/schema.ts` (regenerated)
- Modify: whatever `pnpm typecheck` names (the integrations factory and handler, the page search mock and its tests)

- [ ] **Step 1: Regenerate and let the compiler list the gaps**

Run (in `apps/web`): `pnpm gen:api && pnpm typecheck`
Expected: typecheck FAILS in the places that build the three changed shapes by hand.

- [ ] **Step 2: Fix each place**

- `Integration.refresh` literals: add `fresh_through: null,` after `data_through: ...,` in `src/mocks/factories/integrations.ts`, `src/mocks/handlers/integrations.ts` (line 94) and the test fixtures `idleRefresh` of `src/features/integrations/google.test.tsx`.
- `SeriesPoint` literals: add `provisional: false` (the mock world of the page search in `src/mocks/` builds its daily series; its tests, `src/features/page-search/*.test.ts*` and `src/mocks/handlers/page-search.test.ts`, build points by hand too).
- `PageSearchMeta` literals: add `first_provisional_date: null` (`periodMeta`'s caller in `src/mocks/handlers/page-search.ts` where the detail meta is built, and the `META` constant of `page-search-panel.test.tsx`).

Run: `pnpm typecheck` until it is clean.

- [ ] **Step 3: Run the touched tests and commit**

```bash
pnpm eslint --max-warnings 0 src/mocks src/features/page-search src/features/integrations && pnpm vitest run --maxWorkers=1 src/mocks src/features/page-search src/features/integrations src/lib/integrations
git add apps/web/src
git commit -m "Web client regenerated for fresh days, with the mocks"
```
Expected: PASS.

---

### Task 8: The web draws the fresh days and says so

**Files:**
- Modify first: `docs/glossary/terms.md`, `docs/glossary/final-list.md` (the word)
- Modify: `apps/web/messages/en.json` (namespaces `pageSearch` and `sync`)
- Modify: `apps/web/src/lib/charts/category-chart.ts`, `apps/web/src/components/app/chart/chart-legend.tsx`, `apps/web/src/components/app/chart/chart-frame.tsx`
- Modify: `apps/web/src/features/page-search/series.ts`, `panel/metric-charts.tsx`, `panel/page-search-panel.tsx`
- Modify: `apps/web/src/lib/integrations/sync-model.ts`, `use-product-sync.ts`
- Test: `lib/charts/category-chart.test.ts`, `components/app/chart/chart-legend.test.tsx`, `features/page-search/series.test.ts`, `features/page-search/panel/page-search-panel.test.tsx`, `lib/integrations/sync-model.test.ts`, `lib/integrations/use-product-sync.test.tsx`

**Read first:** `AI_DEVELOPMENT_UI_RULES.md`, `DESIGN_SYSTEM.md`, `docs/design-system/15-data-visualization.md` (the "Estimates" row of the mark table), `docs/glossary/final-list.md`. Invoke `design-taste-frontend` before writing markup; the project's design system outranks it.

The mark follows the design system's "Estimates" row (2 px dotted `[1, 3]`), not doc 18's older "hatched fill" and not the word "Provisional" (glossary S3 keeps that for a statistical test).

- [ ] **Step 1: The word, in the glossary first**

In `docs/glossary/terms.md` add after the S15 row (the table of data states, columns as in S8 to S15):

```
| S16 | Fresh (day, line) | A day Search Console has not finalised yet: its numbers are shown on a chart as a dotted line named "Fresh, may still change", and are never added into a total, a comparison or a verdict. The page note says "Fresh days to {date} may still change." | Not Provisional (S3, a statistical test). Not an Estimate (S8, provider numbers). | Provisional, Preliminary, Partial, Live | Page search charts and note, Sync control tooltip | Safe | Spec 2026-12-01 section 5 |
```

and at the end of the change table at the bottom of the file:

```
| 2026-12-01 | Fresh (S16) | | Added | Search Console fresh days (docs/superpowers/specs/2026-12-01-gsc-ga4-freshness-design.md section 5): a word for a day that may still change, apart from Provisional (S3) |
```

In `docs/glossary/final-list.md`, table "Data states and statistics", add a row after the first row:

```
| Fresh (a day Google has not finalised; "Fresh, may still change") | Provisional in this sense (it stays for a statistical test), Preliminary, Partial |
```

- [ ] **Step 2: The words**

In `apps/web/messages/en.json`, in `pageSearch` after the `"note"` line add:

```json
    "noteFresh": "Search Console, web search. Days are Pacific Time. Final data to {date}. Fresh days to {fresh} may still change.",
    "fresh": "Fresh, may still change",
```

and in `sync` after the `"tooltipNoData"` line add:

```json
    "tooltipFresh": "{product} synced {relative}. Final data through {through}. Fresh data through {fresh}, it may still change.",
```

- [ ] **Step 3: Write the failing chart tests**

Append to `apps/web/src/lib/charts/category-chart.test.ts` inside the `describe('categoryChartOption', ...)` block:

```ts
  it('draws a provisional series dotted in the brand colour, with no tint and no end label', () => {
    const built = categoryChartOption({
      kind: 'line',
      categories: ['Jul', 'Aug', 'Sep'],
      series: [
        { id: 'own', name: 'You', role: { kind: 'brand' }, values: [10, 20, null] },
        { id: 'fresh', name: 'Fresh, may still change', role: { kind: 'provisional' }, values: [null, 20, 30] },
      ],
      hidden: new Set(),
      patterns: false,
      tokens: TOKENS,
      formatValue: (value) => String(value),
    });
    const [, fresh] = built['series'] as Record<string, unknown>[];
    expect(fresh).toMatchObject({
      id: 'fresh',
      lineStyle: { width: 2, type: [1, 3] },
      endLabel: { show: false },
    });
    expect(fresh).not.toHaveProperty('areaStyle');
    expect(seriesColor({ kind: 'provisional' }, TOKENS)).toBe('chart-1');
    expect(seriesColorVar({ kind: 'provisional' })).toBe('var(--chart-1)');
  });
```

Append to `apps/web/src/components/app/chart/chart-legend.test.tsx` inside its `describe`:

```tsx
  it('shows a provisional series as a dotted line', () => {
    const items: LegendItem[] = [
      ITEMS[0] as LegendItem,
      { id: 'f', name: 'Fresh, may still change', role: { kind: 'provisional' }, pressed: true },
    ];
    renderWithProviders(<ChartLegend title="Clicks" items={items} />);

    expect(swatchOf('Fresh, may still change')).toHaveClass('border-dotted');
  });
```

Append to `apps/web/src/features/page-search/series.test.ts` (and add `provisional: false` to the `point` helper's returned object at the top of the file; add a `fresh` helper):

```ts
const fresh = (date: string, clicks: number, impressions: number, position: number | null): SeriesPoint => ({
  ...point(date, clicks, impressions, position),
  provisional: true,
});

describe('chartOf with fresh days', () => {
  const series = [point('2026-11-20', 5, 100, 4), point('2026-11-21', 6, 100, 4), fresh('2026-11-22', 9, 100, 4)];

  it('keeps fresh days out of the current line and gives them their own, joined to the last final day', () => {
    const lines = chartOf(series, null, 'clicks');
    expect(lines.categories).toEqual(['2026-11-20', '2026-11-21', '2026-11-22']);
    expect(lines.current).toEqual([5, 6, null]);
    expect(lines.fresh).toEqual([null, 6, 9]);
  });

  it('has no fresh line without a fresh day', () => {
    expect(chartOf(now, before, 'clicks').fresh).toBeNull();
  });

  it('lines the compared period up with the final days only', () => {
    const compared = [point('2026-11-13', 1, 10, 4), point('2026-11-14', 2, 10, 4), point('2026-11-15', 3, 10, 4)];
    expect(chartOf(series, compared, 'clicks').previous).toEqual([1, 2, null]);
  });
});
```

Update the existing `point` helper to:

```ts
const point = (date: string, clicks: number, impressions: number, position: number | null): SeriesPoint => ({
  date,
  clicks,
  impressions,
  position,
  provisional: false,
});
```

In `apps/web/src/features/page-search/panel/page-search-panel.test.tsx` the `series()` helper's points gain `provisional: false`, `META` gains `first_provisional_date: null` (Task 7 did this), and these tests are added inside `describe('PageSearchPanel', ...)`:

```tsx
  it('draws fresh days as their own line and says that they may still change', async () => {
    serve(() =>
      answer(
        {
          series: [
            ...series(10),
            { date: '2026-11-23', clicks: 40, impressions: 1500, position: 6, provisional: true },
          ],
        },
        { first_provisional_date: '2026-11-23' },
      ),
    );
    renderPanel();

    expect((await screen.findAllByText('Fresh, may still change')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Fresh days to .* may still change\./)).toBeInTheDocument();
  });

  it('says nothing about fresh days when the series has none', async () => {
    serve();
    renderPanel();

    await strip();
    expect(screen.queryByText('Fresh, may still change')).not.toBeInTheDocument();
    expect(screen.queryByText(/Fresh days to/)).not.toBeInTheDocument();
  });
```

Add to `apps/web/src/lib/integrations/sync-model.test.ts` inside `describe('productSyncView', ...)`:

```ts
  it('carries the newest fresh day', () => {
    const view = productSyncView(
      integrationFactory({ refresh: { ...refresh, data_through: '2026-11-28', fresh_through: '2026-11-30' } }),
      NOW,
    );
    expect(view).toMatchObject({ dataThrough: '2026-11-28', freshThrough: '2026-11-30' });
  });
```

Add to `apps/web/src/lib/integrations/use-product-sync.test.tsx`:

```tsx
function DetailProbe(): ReactElement {
  const sync = useProductSync(SCOPE, 'gsc', 'UTC');
  return <p>{sync === null ? 'no property' : sync.detail}</p>;
}
```

and inside the `describe`:

```tsx
  it('names the fresh day in the tooltip when the property has one', async () => {
    serve([
      integrationFactory({
        last_success_at: twoHoursAgo(),
        refresh: { ...idle, data_through: '2026-11-28', fresh_through: '2026-11-30' },
      }),
    ]);
    renderWithProviders(
      <PermissionProvider membership={membershipFactory('owner')}>
        <DetailProbe />
      </PermissionProvider>,
    );

    expect(await screen.findByText(/Final data through .*\. Fresh data through .*, it may still change\./)).toBeInTheDocument();
  });
```

- [ ] **Step 4: Run them to see them fail**

Run (in `apps/web`): `pnpm vitest run --maxWorkers=1 src/lib/charts/category-chart.test.ts src/components/app/chart/chart-legend.test.tsx src/features/page-search src/lib/integrations`
Expected: FAIL (no role `provisional`, no `fresh` line, no note).

- [ ] **Step 5: The chart role**

In `src/lib/charts/category-chart.ts`:

```ts
export type SeriesRole =
  | { kind: 'brand' }
  | { kind: 'palette'; index: 2 | 3 | 4 | 5 | 6 }
  | { kind: 'reference' }
  | { kind: 'other' }
  /** Days that may still change: the brand colour, dotted (15-data-visualization.md, the Estimates row). */
  | { kind: 'provisional' };
```

(Keep the existing format of the union if the formatter prefers it on one line.) In `lineSymbolOf`: `return role.kind === 'brand' || role.kind === 'provisional' ? 'circle' : (SYMBOLS[position % SYMBOLS.length] ?? 'circle');`. In `seriesColor`: `if (role.kind === 'brand' || role.kind === 'provisional') return tokens.palette[0] ?? tokens.foreground;`. In `seriesColorVar`: `if (role.kind === 'brand' || role.kind === 'provisional') return 'var(--chart-1)';`. Replace `dashOf`:

```ts
const dashOf = (role: SeriesRole): number[] | 'solid' =>
  role.kind === 'reference' ? [4, 4] : role.kind === 'other' ? [8, 4] : role.kind === 'provisional' ? [1, 3] : 'solid';
```

and in the line builder: `const dashed = entry.role.kind === 'reference' || entry.role.kind === 'other' || entry.role.kind === 'provisional';` (the comment above it gains "a provisional line is dotted the same way").

In `chart-legend.tsx`: `const DASHED_ROLES: ReadonlySet<SeriesRole['kind']> = new Set(['reference', 'other', 'provisional']);` and in `Swatch` replace the className expression with

```tsx
        className={
          role.kind === 'provisional'
            ? 'w-3 border-t-2 border-dotted'
            : DASHED_ROLES.has(role.kind)
              ? 'w-3 border-t-2 border-dashed'
              : 'w-3 border-t-2'
        }
```

In `chart-frame.tsx` line 230 add `&& entry.role.kind !== 'provisional'` to the marker condition, and at line 406 make the PNG dash `item.role.kind === 'reference' || item.role.kind === 'other' || item.role.kind === 'provisional' ? 'dashed' : 'solid'` (shortcut: the PNG legend knows solid and dashed only; upgrade when a dotted swatch is wanted).

- [ ] **Step 6: The series, the chart and the note**

`src/features/page-search/series.ts`: replace `ChartSeries` and `chartOf`:

```ts
export interface ChartSeries {
  /** Every day of the chart: the period, then the fresh days after it. */
  categories: string[];
  /** The final days; a fresh day is a gap. */
  current: (number | null)[];
  /** The fresh days, joined to the last final day so the line is not broken; null without a fresh day. */
  fresh: (number | null)[] | null;
  /** The compared period by day number, lined up with the final days; `null` when it is not compared. */
  previous: (number | null)[] | null;
}

/** The lines of one metric: the compared period lines up with the final days and is padded or cut to their length. */
export function chartOf(
  series: readonly SeriesPoint[],
  previous: readonly SeriesPoint[] | null,
  metric: MetricKey,
): ChartSeries {
  // The API sends the fresh days last, after every final day of the period
  const finalCount = series.filter((point) => !point.provisional).length;
  const values = series.map((point) => valueOf(point, metric));
  return {
    categories: series.map((point) => point.date),
    current: values.map((value, index) => (index < finalCount ? value : null)),
    fresh: finalCount === series.length ? null : values.map((value, index) => (index >= finalCount - 1 ? value : null)),
    previous:
      // The API sends an empty list, not null, when the period is not compared or has nothing to compare with
      previous === null || previous.length === 0
        ? null
        : series.map((_, index) => {
            const point = index < finalCount ? previous[index] : undefined;
            return point === undefined ? null : valueOf(point, metric);
          }),
  };
}
```

`panel/metric-charts.tsx`: add `const FRESH_ID = 'fresh';` beside `PREVIOUS_ID`, and replace `frameSeries`:

```tsx
        const frameSeries: CategorySeries[] = [
          { id: CURRENT_ID, name: period, role: { kind: 'brand' }, values: lines.current },
          ...(lines.fresh === null
            ? []
            : [{ id: FRESH_ID, name: t('fresh'), role: { kind: 'provisional' } as const, values: lines.fresh }]),
          ...(lines.previous === null
            ? []
            : [{ id: PREVIOUS_ID, name: before, role: REFERENCE, values: lines.previous }]),
        ];
```

`panel/page-search-panel.tsx` (the note, line 210): replace the `<p>` body with

```tsx
          {meta.first_provisional_date === null
            ? t('note', { date: formatBusinessDate(meta.final_through) })
            : t('noteFresh', {
                date: formatBusinessDate(meta.final_through),
                fresh: formatBusinessDate(detail.series.at(-1)?.date ?? meta.first_provisional_date),
              })}
```

- [ ] **Step 7: The Sync control tooltip**

`src/lib/integrations/sync-model.ts`: in `ProductSyncView` after `dataThrough` add `/** The newest day Google may still change, after \`dataThrough\`; null when there is none. */ freshThrough: string | null;` and in `productSyncView`'s return add `freshThrough: refresh.fresh_through,` after `dataThrough: refresh.data_through,`.

`src/lib/integrations/use-product-sync.ts`: replace the `detail` block:

```ts
  let detail = t('never');
  if (relative !== null) {
    if (view.dataThrough === null) detail = t('tooltipNoData', { product: name, relative });
    else if (view.freshThrough === null)
      detail = t('tooltip', { product: name, relative, through: formatBusinessDate(view.dataThrough) });
    else
      detail = t('tooltipFresh', {
        product: name,
        relative,
        through: formatBusinessDate(view.dataThrough),
        fresh: formatBusinessDate(view.freshThrough),
      });
  }
```

- [ ] **Step 8: Run, check and commit**

```bash
pnpm vitest run --maxWorkers=1 src/lib/charts src/components/app/chart src/features/page-search src/lib/integrations src/lib/glossary
pnpm eslint --max-warnings 0 src/lib/charts src/components/app/chart src/features/page-search src/lib/integrations && pnpm typecheck && pnpm format:check
git add apps/web docs/glossary
git commit -m "Fresh days: the page search chart draws them dotted and says they may still change"
```
Expected: PASS (the glossary guard `src/lib/glossary/glossary-words.test.ts` finds no banned word in the new strings).

---

### Task 9: Documentation

**Files:**
- Modify: `docs/18-first-party-integrations.md` (sections 4.2, 4.4, 13), `docs/04-data-model.md` (line 1530), `docs/design-system/15-data-visualization.md` (mark table), `docs/superpowers/specs/2026-12-01-gsc-ga4-freshness-design.md` (section 5.2)

- [ ] **Step 1: Doc 18**

Section 4.4, the tier table row `| Provisional | From the day after the last final day through yesterday (PT) | ...` becomes:

```
| Fresh | From the day after the last final day through today (PT), at most 7 days | `all` | `data_state = 'all'` | Re-pulled whole every sync; replaced by the final pull once Google finalizes; deleted when Google no longer names the day |
```

Step 2 of the daily sync sequence (`2. Provisional pull: shapes A, C, B ...`) becomes:

```
2. Fresh pull: one probe `[date]` with `dataState = all` over the days after the last final date names the days that have data. Shapes B and C (A is not built) are pulled for each named day, in the budget of the pass and after every final day and the history sweep. The probe's `metadata.first_incomplete_date` (key spelling UNVERIFIED against a live call) is read and logged; the final probe alone decides what is final. Each day is replaced as a whole (`PullState.fresh_through` names the newest); a fresh day never counts in `days_stored` or `rows_stored`, and a day that becomes final counts then.
```

The sentence `The UI draws provisional days with a hatched fill and the tooltip "Provisional: Google may still revise this day".` becomes:

```
The UI draws fresh days as a dotted line named "Fresh, may still change" (design system doc 15) and leaves them out of every sum, comparison, verdict and alert (section 4.9). Each reader names final days in its own query. `fp.gsc_page_daily.data_state` (migration 0050) marks page rows as `fp.gsc_search_analytics.data_state` marks the rest.
```

In the section 4.2 table row C add after `` `fp.gsc_page_daily` ``: ` (with `data_state`)`. In the section 13 table, the `gsc_sync` row: replace `provisional pulls (4.4)` with `fresh pulls (4.4)`.

- [ ] **Step 2: Doc 04**

Run `sed -n 1525,1550p docs/04-data-model.md`; in the `CREATE TABLE fp.gsc_page_daily (` statement add the column line `    data_state    text NOT NULL DEFAULT 'final' CHECK (data_state IN ('final','all')),  -- 0050` after the `position_sum` line if the statement lists it, else after the last data column.

- [ ] **Step 3: Doc 15**

In the mark table after the `| Estimates | 2 px dotted, pattern `[1, 3]`, "Estimate" in the series name | same |` row add:

```
| Fresh days (provisional tail) | 2 px dotted, pattern `[1, 3]`, the series' own colour (the brand `chart-1` on the page search charts), starting on the last final point, named "Fresh, may still change" in the legend; no tint, no end label | same |
```

- [ ] **Step 4: The spec**

In section 5.2 of the spec, change the `Keyword detail Search Console trend` row's last cell from `Shown in the series, marked` to `Left out (the trend is seven 4-day buckets compared three against three; plan 2026-12-01-gsc-fresh-days decision P9)`, and add under the table: `The page search series carries the fresh days only for a period that ends on the last final day (plan decision P10); \`Integration.refresh.fresh_through\` is a new field and \`data_through\` stays the latest final day (P11).`

- [ ] **Step 5: Check and commit**

```bash
rg -n "\x{2014}|\x{2013}" docs/18-first-party-integrations.md docs/04-data-model.md docs/design-system/15-data-visualization.md docs/superpowers/specs/2026-12-01-gsc-ga4-freshness-design.md docs/superpowers/plans/2026-12-01-gsc-fresh-days.md docs/glossary | head
git add docs
git commit -m "Fresh days: docs 18, 04 and 15 and the spec follow the build"
```
Expected: the `rg` prints nothing from the lines this task added (older lines of those files may hold dashes; do not touch them).

---

### Task 10: Whole-branch checks and review

- [ ] **Step 1: Backend, the changed areas once more, serially**

```bash
cd backend && uv run pytest -n 0 --no-cov tests/db/test_gsc_page_data_state_schema.py tests/db/test_tables.py tests/db/test_grants.py tests/providers/google/test_client.py tests/collectors/test_gsc_fresh.py tests/collectors/test_gsc_sync.py tests/collectors/test_gsc_pages.py tests/collectors/test_gsc_page_detail.py tests/collectors/test_gsc_tracked_pages.py tests/collectors/test_gsc_support_filtered.py tests/collectors/test_gsc_plan.py tests/domain/test_gsc_pull.py tests/api/fp tests/api/integrations tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_search.py tests/api/internal_links/test_page_sort_extra.py tests/api/internal_links/test_tier_suggestions.py tests/api/issues/test_sources.py tests/api/keywords/test_tracked_keyword_gsc.py tests/api/test_openapi.py
uv run ruff check src tests && uv run ruff format --check src tests && uv run mypy src
```
Expected: PASS. The full `pytest` suite is not run here (owner rule: the full run happens on `develop` in the main checkout).

- [ ] **Step 2: Web, lint, types, the touched tests, one build**

```bash
cd apps/web && pnpm lint && pnpm typecheck && pnpm format:check
pnpm vitest run --maxWorkers=1 src/lib/charts src/components/app/chart src/features/page-search src/features/integrations src/lib/integrations src/lib/glossary src/mocks
pnpm build
```
Expected: PASS. One build only. Delete `apps/web/.next` afterwards if the worktree is kept.

- [ ] **Step 3: Look at it once**

Start the web app with the mocks the way `.claude/launch.json` names it (check for a running server of this worktree first; never kill a process on a port, pick a free one). At 1280 by 720 open a page's Search tab with a period that ends on the last final day and one with the default month, and the Integrations page. Check the dotted line and its legend name, the note, and the Sync tooltip. Stop the server. Delete any screenshots after the owner has seen them.

- [ ] **Step 4: The first live run (owner's word first)**

After a merge and a release, on the Eventus property: press Sync now once and check, from `fp.gsc_search_analytics` and `fp.gsc_page_daily`, that `data_state = 'all'` rows exist for the days after the latest final day, that the day count is at most 7, and what the logs `gsc fresh probe` say about `first_incomplete`. This settles the UNVERIFIED items (a) to (c) at the top. Report the result; do not release on your own (AGENTS.md).

- [ ] **Step 5: Final review**

One Sonnet reviewer reads `git diff origin/develop...feat/gsc-fresh-days` against spec section 5 and this plan, runs the commands of steps 1 and 2 for anything it doubts, and lists findings proven by running code. Fix them, re-run the affected checks, commit.

- [ ] **Step 6: Hand over**

Report to the owner: what was built, the decisions P1 to P13 (above all P9, the deviation for the keyword trend), which targeted checks ran, that the full suites were not run, and that Step 4 is waiting for a release. Merging into `develop` and releasing wait for the owner's word. After the merge, remove the worktree with `git worktree remove .claude/worktrees/gsc-fresh-days` (no `--force`) and keep the branch.

---

## Not in this plan

- GA4 all traffic and the Traffic page (spec section 6): their own plan.
- Search types other than `web`, hourly totals, the URL inspection schedule, fresh breakdowns of a tracked page (spec D16 and P2).
- A fresh Rankings column or keyword trend (decision P9).
- The Integrations strip naming the fresh day (only the Sync control tooltip does).
- A dotted swatch in the PNG export of a chart (decision P13).
