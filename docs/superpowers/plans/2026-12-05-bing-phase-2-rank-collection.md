# Bing Phase 2: Bing Rank Collection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or superpowers:subagent-driven-development with one subagent at a time, never in parallel: the machine-load rules below forbid parallel agents) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collect Bing organic ranks beside Google ranks, through the API only and behind a switch that is off by default: a Bing SERP endpoint, a parser for Bing organic results and Brands, Bing price book rows, the rank workload and Check now selecting both engines, create and bulk create accepting `bing`, a bulk "track on another engine" action, and the project default `settings.seo.default_search_engines`. Design: `docs/superpowers/specs/2026-12-05-bing-search-design.md`, sections 2, 4.1, 4.4, 4.5, 5.1 to 5.3, 5.5, 6 (phase 2) and 7. No web UI (phase 3).

**Architecture:** Bing is a second `TaskEndpoint` (`serp/bing/organic`) and a second live endpoint (`serp/bing/organic/live`) in the existing DataForSEO adapter, with a task body that sends only the eight fields Bing takes. Everything downstream (ledger, dispatcher, fetching, cost events, ingest, rank state, health) is already keyed by tracked keyword and endpoint, so a Bing tracked keyword is one more task in the same run. Three places learn the engine: the parser (`parse_serp(..., engine="bing")` reads organic results only and never an AI Overview), the ingest (picks the parser by endpoint, keeps the Google AI Overview columns null on Bing rows, keeps an empty Bing answer as inconclusive), and the adapter's `fetch` (Bing status 40102 becomes a failed try that is sent again, at most 3 tries in all). One setting, `bing_enabled` (`BING_ENABLED`, default false), gates every way in: create, bulk create, track on, Check now, the project default, and the worker's selection. Bing-supported locations are a `serp_bing` value in `core.provider_location_map.supports`, set by a pass over the free Bing location list in the weekly location sync; Bing languages are a constant checked against the captured fixture.

**Tech Stack:** Python 3.13, `uv`, FastAPI, SQLAlchemy Core, asyncpg, Alembic, pytest with Testcontainers (PostgreSQL, Redis) through Colima, pnpm for the one web client regeneration.

---

## Why

Phase 1 pinned every reader that would mix a Bing row into a Google number. Phase 2 lets Bing rows exist and be collected. The owner decisions in design section 2 bind it: a keyword on both engines counts twice against the limit; the add form default is Google only with a project default; existing keywords get "Also track on Bing" as a bulk action; Bing SERP features and the Copilot answer are not parsed yet; status 40102 is a failed check, retried, counted in the ledger, never "not ranked"; nothing accepts or collects Bing until the owner turns the switch on after the measured cost quote.

## How the brief and the code differ (read before Task 1)

- **40102 on Google today.** `providers/dataforseo/errors.py` maps 40102 to `Answer.NO_RESULTS`, not an error. `DataForSeo.fetch` then returns `status="ready"` with the body (the comment "A search with no results is a result too"); the payload is stored; `serp_parse.parse_serp` returns `_empty()` (no organic results, warning `no_results`); `seo_rank_ingest._keep` writes a snapshot, a `Check` with `rank=None`, and `ranks.state.apply_check` records a successful check "beyond the depth": `consecutive_beyond` grows, `current_rank` becomes null, and `seo_rank._drop_unconfirmed` may plan up to two confirmation checks. A live answer (`serp/google/organic/live`) is always a diagnostic (`mark_inconclusive(reason="live_diagnostic")`) and never moves state. **Where Bing differs:** on the standard and priority queues (`serp/bing/organic`), `fetch` turns 40102 into `FetchResult(status="failed", error=NO_SEARCH_RESULTS)`; `fetching._failed` sends it again under a new retry policy (3 tries, waits of 15 and then 30 minutes, plus jitter); each try is a new `task_post`, and `ledger.mark_submitted` already writes one `ops.provider_cost_events` row per accepted submission and adds its cost to `ops.collection_tasks.cost_usd`, so every try is counted. After the third failure the task ends `failed` with `last_error_code = 'no_search_results'`; `seo_rank_health` counts it in `consecutive_failures`, `is_stale` follows after 36 hours, the state keeps its last rank, and `api/keywords/check_status.py` shows the check as `failed`. A live Bing answer stays a diagnostic exactly as on Google (stored, costed, never a rank), so a live 40102 needs no special path. As a second guard, a Bing standard answer that reaches the ingest with no organic result at all is kept as inconclusive (`bing_no_results`), never "not ranked".
- **Retry limits.** `domain/retries.py` has no policy that gives exactly 3 tries: provider trouble gives 4, and `decide` refuses `EMPTY_RESULT` on purpose (a test locks that). A new kind `NO_SEARCH_RESULTS` gets its own `Backoff`. `attempts` counts every try of the task whatever it failed with, so a task that also hit a rate limit gets fewer 40102 retries; that is the existing rule for every kind.
- **Window end.** A retry still pending when its run's window closes is not lost: `ledger.cancel_missed` cancels pending tasks only `SEND_WITHIN` (24 hours) after the window end. The 45 minutes of waits fit every window.
- **Mobile `se_results_count`.** Mobile Bing answers carry `se_results_count: 0` with real results (phase 0, 3 of 3). Neither the parser nor the ingest reads that field to decide emptiness today; Task 8 locks it with the real mobile fixture.
- **No 40102 fixture was kept** (phase 0 README). Task 8 adds a synthetic one, labelled synthetic in the README and not added to either registry.
- **AI Overview leakage.** The shared path would write `aio_state = 'absent'` into `seo.tracked_keyword_state` and would turn a Bing `ai_overview` item (the Copilot answer) into a `google_ai_overview` observation through `ai_overview_ingest.write_observation`. The Bing parser never fills the AI Overview slot, and the ingest writes null into `has_ai_overview`, `cited_in_ai_overview`, `aio_state`, `aio_citation_position` of the state and into `ai_overview_state` of the snapshot. `serp_snapshots.has_ai_overview` is false on Bing rows. `ai_overview_ingest.backfill` filters on `has_ai_overview`, so it never reads a Bing snapshot; no change there.
- **Location sync.** The Bing list must not go through `collectors.locations.sync_locations`: `_deactivate_unlisted` would deactivate the 965 Google-only locations, `_write_locations` writes `core.locations`, and `_write_map` writes `supports = ['serp']`. Task 12 adds a pass that only adds or removes the `serp_bing` value on existing map rows, with the same short-list guard. `supports` is a plain `text[]` with no CHECK (`0010_entities_taxonomy.py:106`), so no migration. Google's `_write_map` merges `supports` on conflict, so a Google sync keeps `serp_bing`.
- **No Bing value in the location map.** Phase 0 found every Bing SERP code equal to the Google code (269427 of 270392, none renumbered). `seo_rank.location_codes` keeps sending the location id.
- **Languages.** `tracked_keywords.language_code` takes two letters (`api/schemas/common.py` `LanguageCode`). Bing's 49 SERP languages hold 44 two-letter codes; `pt` and `zh` are not among them (only `pt-BR`, `pt-PT`, `zh-CN`, `zh-TW`). Bing is refused for a language outside the 44 (owner decision 2 below).
- **Quota.** `writer.quota_usage` counts `seo.tracked_keywords` rows, so a keyword on both engines counts twice with no code change. Task 14 proves it by test.
- **Rank events with a named keyword (coordinator item).** `GET {P}/seo/rank-events?filter[tracked_keyword_id]=<bing id>` already lists a Bing keyword's events without `filter[search_engine]`: the last assertion of `tests/api/ranks/test_rank_routes.py::test_rank_events_are_google_unless_bing_or_a_keyword_is_named` (phase 1) locks it with a row written by SQL. Task 14 adds the same assertion for a Bing row made through the real create API.
- **The `seo_rank` run snapshot** keeps `"adapter": "dataforseo_serp_google_organic_task@1"` for mixed runs. It is a label nobody reads by value; left as is.
- **Imports** keep writing `google` (design 5.3 "imports gain an engine default" is not in this phase's brief).

## Rules for whoever executes this

- Work only in the worktree `/Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2` on branch `bing/phase-2-rank-collection`. Never touch the main checkout or `.claude/worktrees/release`. Do not switch branches, reset or stash in the main checkout.
- Run backend commands from `backend/` in the worktree unless a step says otherwise. Run `uv sync --frozen` once in Task 0.
- One thing at a time on this Mac: no parallel subagents, no dev servers, no watchers, no Docker or Colima start, stop or restart, no full test suite, no `./check.sh`, no `-n 4`, no push, no merge, no release, no provider call (every DataForSEO answer in a test is a fixture or a fake transport).
- Checks are targeted and serial. Per task, on the files that task touched (run `uv run ruff format <files>` once first):
  - `uv run ruff check <files>`
  - `uv run ruff format --check <files>`
  - `uv run mypy <files>`
  - `uv run lint-imports`
  - `uv run pytest -n 0 --no-cov <test paths or node ids>`
- Docker. Export the two variables in every shell that runs pytest:
  ```bash
  export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
  ```
  Detect Docker with `colima status` and `docker info --format '{{.ServerVersion}}'`. If either fails, Docker is down: write the code and tests anyway, run ruff, ruff format, mypy and lint-imports, skip pytest, and report "DB tests not run: Docker was not running" with the test node ids still to run. Do not claim fail-first or pass for a test you did not run.
- Tests first. Write the test, run it, see it fail for the stated reason, write the code, see it pass. A lock test on behaviour that is already right passes before and after: say so in the report.
- Shell globs: quote them (`--include='*.py'`); zsh aborts on an unmatched unquoted glob.
- When a task changes the API, regenerate the document in the same commit:
  ```bash
  uv run python -m idraft.api.openapi > openapi/v1.json
  uv run pytest -n 0 --no-cov tests/api/test_openapi.py -k committed
  ```
  The web client is regenerated once, in its own commit (Task 18), and the web test mocks are fixed there only if `pnpm typecheck` needs it.
- Migration number: Task 9 names `0060`. Before writing it, run `ls src/idraft/db/migrations/versions | tail -3`; if `0060` is taken on this branch, use the next free number and set `down_revision` to the current head.
- Text you write (docstrings, comments, API descriptions, problem messages, commit messages): no em dashes and no en dashes, short plain sentences, no attribution lines in commits. Check every touched file with `grep -nP '[\x{2013}\x{2014}]' <files>`; it must print nothing.
- Visible words: the glossary changes first (Task 1). New problem messages use "search engine", "Bing", "Google", never "engine" alone or "platform".
- Use the file tools to edit.
- Disk: at the end, delete `backend/.venv` and any `node_modules` this plan created (Task 19).

## File structure

| File | Change | Task |
|---|---|---|
| `docs/glossary/terms.md`, `docs/glossary/final-list.md` | P6, A2, final list rows, change log | 1 |
| `backend/tests/db/test_keywords_schema.py` | Lock test: a third search engine is refused | 2 |
| `backend/src/idraft/alerts/evaluate.py` | Comment at `_ENGINE_SUFFIX` | 2 |
| `backend/src/idraft/config/settings.py` | `bing_enabled: bool = False` | 3 |
| `backend/src/idraft/domain/search_engines.py` | Create: `SearchEngine`, `collected()` | 3 |
| `backend/tests/config/test_settings.py`, `backend/tests/domain/test_search_engines.py` | Tests | 3 |
| `backend/src/idraft/domain/retries.py` | `NO_SEARCH_RESULTS` kind and its backoff | 4 |
| `backend/tests/domain/test_retries.py` | Tests | 4 |
| `backend/src/idraft/providers/dataforseo/serp.py` | Bing endpoints, bodies, `BING_LANGUAGES`, `engine_of` | 5 |
| `backend/tests/providers/dataforseo/test_serp.py` | Tests | 5 |
| `backend/src/idraft/providers/dataforseo/provider.py` | Register Bing endpoints; Bing 40102 is a failed fetch | 6 |
| `backend/tests/providers/dataforseo/test_provider.py`, `test_serp_live.py` | Tests | 6 |
| `backend/src/idraft/collectors/fetching.py` | A 40102 failure is sent again | 7 |
| `backend/tests/collectors/test_fetching.py` | Test: three tries, three cost events, then failed | 7 |
| `backend/src/idraft/providers/dataforseo/serp_parse.py` | `engine="bing"`: organic only, `BING_READS_PATHS` | 8 |
| `backend/tests/fixtures/dataforseo/bing/task_get_advanced_no_results.json`, `README.md` | Synthetic 40102 answer | 8 |
| `backend/tests/providers/dataforseo/test_serp_parse_bing.py` | Create: parser tests on the real fixtures | 8 |
| `backend/src/idraft/db/migrations/versions/0060_bing_serp_prices.py` | Create: three price rows | 9 |
| `backend/tests/db/test_rank_schema.py` | Test | 9 |
| `backend/src/idraft/collectors/seo_rank.py` | Engine per subject, endpoint per engine, estimate per engine, switch | 10 |
| `backend/src/idraft/worker/assembly.py` | Pass the switch to the workload and the new-keyword tick | 10, 12 |
| `backend/tests/collectors/rank_support.py`, `test_seo_rank.py` | `engine` on `track`; tests | 10 |
| `backend/src/idraft/collectors/seo_rank_ingest.py`, `seo_rank_rows.py`, `live.py` | Parser by endpoint, null AI Overview columns, empty Bing answer inconclusive, live cap | 11 |
| `backend/tests/collectors/test_seo_rank_ingest.py` | Tests | 11 |
| `backend/src/idraft/providers/dataforseo/locations.py`, `collectors/locations.py` | Bing list path, `mark_bing_locations` | 12 |
| `backend/src/idraft/api/registries.py` | `Surface` gains `serp_bing` | 12 |
| `backend/tests/collectors/test_locations.py` | Tests | 12 |
| `backend/src/idraft/api/schemas/operations.py`, `api/operations/settings.py`, `api/main.py` | `default_search_engines` and its switch check | 13 |
| `backend/tests/api/operations/test_settings.py` | Tests | 13 |
| `backend/src/idraft/api/schemas/keywords.py`, `api/keywords/service.py`, `api/keywords/repository.py` | Create and bulk create accept Bing | 14 |
| `backend/tests/api/keywords/support.py`, `test_tracked_keywords_bing.py` | Helper; create: tests | 14 |
| `backend/src/idraft/api/operations/runs_repository.py`, `runs.py` | Check now selects both engines | 15 |
| `backend/tests/api/operations/test_check_now.py` | Tests | 15 |
| `backend/src/idraft/api/keywords/routes.py`, `service.py`, `repository.py`, `api/schemas/keywords.py` | `POST .../tracked-keywords/bulk-track-on` | 16 |
| `backend/tests/api/keywords/test_bulk_track_on.py` | Create: tests | 16 |
| `backend/tests/worker/test_rank_end_to_end.py` | Bing end to end with a 40102 | 17 |
| `backend/openapi/v1.json` | Regenerated | 12, 13, 14, 16 |
| `apps/web/src/lib/api/schema.ts` (and web mocks only if typecheck needs it) | `pnpm gen:api` | 18 |

---

### Task 0: Set up and check Docker

- [ ] **Step 1: Branch and environment**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2
git status --short && git branch --show-current
cd backend && uv sync --frozen
```

Expected: a clean tree (this plan file may be the only change), branch `bing/phase-2-rank-collection`, `uv sync` ends without error.

- [ ] **Step 2: Is Docker up?**

```bash
colima status; export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock; docker info --format '{{.ServerVersion}}'
```

Expected: `colima is running` and a version number. If not, follow the Docker rule for every task.

- [ ] **Step 3: Baseline of the files this plan touches most**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_serp_parse.py tests/providers/dataforseo/test_provider.py tests/domain/test_retries.py tests/collectors/test_seo_rank.py tests/collectors/test_seo_rank_ingest.py -q
```

Expected: PASS. If it fails before any change, stop and report: the branch is broken, not this plan.

---

### Task 1: Glossary first

The glossary words change before any string (AGENTS.md). Phase 2 writes API problem messages that name Bing; visible web wording is phase 3.

**Files:**
- Modify: `docs/glossary/terms.md` (rows A2 and P6, section 11 change log)
- Modify: `docs/glossary/final-list.md` (rows "Search engine" and "SERP feature, SERP snapshot", "Rank, Best rank, Top 3")

- [ ] **Step 1: Edit `terms.md`**

Row P6, definition column: replace `The classic search product a keyword rank is checked on. Today only Google; shown as a value ("Google"), under a column or filter titled "Search engine".` with `The classic search product a keyword rank is checked on: Google or Bing. Shown as a value ("Google", "Bing"), under a column or filter titled "Search engine".`

Row A2, definition column: replace `The area of the app about Google search: keywords, pages, links.` with `The area of the app about search engines: keywords, pages, links.`

Row M12 is not changed in this phase: search volume stays the Google figure until phase 4 adds Bing volume. "Bing Copilot answer" is not added: the Copilot answer is not parsed until a real one is captured.

Section 11, append a change log line: `2026-12-05: P6 names Bing as a second search engine value; A2 says search engines (Bing design, phase 2).`

- [ ] **Step 2: Edit `final-list.md`**

- `| Search engine (the SEO side, value "Google") | Engine alone |` becomes `| Search engine (the SEO side, values "Google", "Bing") | Engine alone |`.
- `| SERP feature, SERP snapshot (gloss "Google results page" on first use) | ... |` keeps its right column and becomes `| SERP feature, SERP snapshot (gloss "results page" with the search engine named, "Google results page" or "Bing results page", on first use) | ... |`.
- `| Rank, Best rank, Top 3 (Google organic) | ... |` becomes `| Rank, Best rank, Top 3 (organic results of the keyword's search engine) | ... |`.

- [ ] **Step 3: Check and commit**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2
git diff -U0 docs/glossary | grep '^+' | grep -P '[\x{2013}\x{2014}]'; git diff --stat
git add docs/glossary/terms.md docs/glossary/final-list.md
git commit -m "Glossary: Bing is a second search engine value (Bing phase 2)"
```

Expected: the grep prints nothing for the lines you wrote; two files changed.

---

### Task 2: A third search engine is refused by the database (coordinator item)

`alerts/evaluate.py` `_ENGINE_SUFFIX` indexes by engine with no fallback. The only constraint on `seo.tracked_keywords.search_engine` is the CHECK in `0011_keywords.py:107` (`IN ('google','bing')`). Lock both together.

**Files:**
- Test: `backend/tests/db/test_keywords_schema.py`
- Modify: `backend/src/idraft/alerts/evaluate.py:70-71`

- [ ] **Step 1: Write the lock test**

Append to `backend/tests/db/test_keywords_schema.py` (use the module's existing imports for `PostgresServer`, `fetchrow`, `execute`, `pytest`, `asyncpg`; add `import uuid` if missing):

```python
async def test_a_search_engine_other_than_google_or_bing_is_refused(migrated: PostgresServer) -> None:
    """`alerts.evaluate._ENGINE_SUFFIX` has an entry for each value this CHECK allows; a third
    search engine must change both."""
    workspace = await fetchrow(
        migrated,
        "INSERT INTO auth.workspaces (name, slug) VALUES ('W', $1) RETURNING id",
        f"w-{uuid.uuid4().hex[:12]}",
    )
    await execute(
        migrated,
        "INSERT INTO core.locations (id, name, country_iso, location_type) "
        "VALUES (2840, 'United States', 'US', 'Country') ON CONFLICT (id) DO NOTHING",
    )
    project = await fetchrow(
        migrated,
        "INSERT INTO core.projects (workspace_id, name, slug) VALUES ($1, 'P', $2) RETURNING id",
        workspace["id"],
        f"p-{uuid.uuid4().hex[:12]}",
    )
    keyword = await fetchrow(
        migrated,
        "INSERT INTO seo.keywords (workspace_id, text, normalized_text, language_code) "
        "VALUES ($1, 'crm', 'crm', 'en') RETURNING id",
        workspace["id"],
    )
    with pytest.raises(asyncpg.CheckViolationError):
        await execute(
            migrated,
            "INSERT INTO seo.tracked_keywords (workspace_id, project_id, keyword_id, "
            "search_engine, location_id, language_code, device) "
            "VALUES ($1, $2, $3, 'yahoo', 2840, 'en', 'desktop')",
            workspace["id"],
            project["id"],
            keyword["id"],
        )
```

If the module already has a helper that makes a workspace and project (read its top first), use it instead of the three inserts.

- [ ] **Step 2: Run it**

```bash
uv run pytest -n 0 --no-cov tests/db/test_keywords_schema.py -k third -q
```

Expected: PASS (a lock test: the CHECK exists). Say so in the report.

- [ ] **Step 3: The comment**

In `backend/src/idraft/alerts/evaluate.py`, replace the comment line above `_ENGINE_SUFFIX` with:

```python
# A Bing keyword's alert names its search engine; a Google one keeps the plain text it always had.
# One entry per value of the `search_engine` CHECK on `seo.tracked_keywords` (0011_keywords.py):
# a third search engine changes both.
```

- [ ] **Step 4: Checks and commit**

```bash
uv run ruff check tests/db/test_keywords_schema.py src/idraft/alerts/evaluate.py && uv run ruff format --check tests/db/test_keywords_schema.py src/idraft/alerts/evaluate.py && uv run mypy tests/db/test_keywords_schema.py src/idraft/alerts/evaluate.py
git add tests/db/test_keywords_schema.py src/idraft/alerts/evaluate.py
git commit -m "Bing phase 2: lock the search engine CHECK to the alert suffixes"
```

---

### Task 3: The switch

Convention: an off-by-default boolean in `Settings`, like `crawls_enabled` (`config/settings.py:183`), read from the environment (`CRAWLS_ENABLED`), injected into services by `api/main.py` and into the worker by `worker/assembly.py`.

**Files:**
- Modify: `backend/src/idraft/config/settings.py`
- Create: `backend/src/idraft/domain/search_engines.py`
- Test: `backend/tests/config/test_settings.py`, create `backend/tests/domain/test_search_engines.py`

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/config/test_settings.py`, next to the `crawls_enabled` assertions (read lines 95 to 112 for the `bare` and `monkeypatch` pattern used there and follow it):

```python
def test_bing_is_off_unless_set(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("BING_ENABLED", raising=False)
    assert Settings(app_origin="http://localhost:3000", database_url=SecretStr(DB)).bing_enabled is False
    monkeypatch.setenv("BING_ENABLED", "true")
    assert Settings(app_origin="http://localhost:3000", database_url=SecretStr(DB)).bing_enabled is True
```

Use the module's own constructor arguments and database URL constant (named as in the existing tests) in place of `app_origin=...` and `DB`.

Create `backend/tests/domain/test_search_engines.py`:

```python
from idraft.domain.search_engines import collected


def test_bing_is_collected_only_when_switched_on() -> None:
    assert collected(False) == ("google",)
    assert collected(True) == ("google", "bing")
```

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/config/test_settings.py -k bing tests/domain/test_search_engines.py -q
```

Expected: FAIL (`bing_enabled` unknown; module not found).

- [ ] **Step 3: Write the code**

In `config/settings.py`, after `footprint_enabled`:

```python
    # Bing rank tracking (Bing design, phase 2). Off: the API refuses a Bing tracked keyword, a
    # Bing project default and Check now on Bing, and the worker plans no Bing check, whatever
    # rows exist. The owner turns it on after the measured per-keyword cost quote; the ops
    # session sets `BING_ENABLED=true` for the API and the worker.
    bing_enabled: bool = False
```

Create `backend/src/idraft/domain/search_engines.py`:

```python
"""The search engines a keyword rank is checked on (glossary P6; Bing design, phase 2)."""

from __future__ import annotations

from typing import Literal

SearchEngine = Literal["google", "bing"]


def collected(bing_enabled: bool) -> tuple[SearchEngine, ...]:
    """The search engines collection and the API take: Bing only once it is switched on."""
    return ("google", "bing") if bing_enabled else ("google",)
```

- [ ] **Step 4: Run, expect pass; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/config/test_settings.py tests/domain/test_search_engines.py -q
F="src/idraft/config/settings.py src/idraft/domain/search_engines.py tests/config/test_settings.py tests/domain/test_search_engines.py"
uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: the bing_enabled switch, off by default"
```

---

### Task 4: The retry policy for Bing "No Search Results"

**Files:**
- Modify: `backend/src/idraft/domain/retries.py`
- Test: `backend/tests/domain/test_retries.py`

- [ ] **Step 1: Write the failing test**

Append to `backend/tests/domain/test_retries.py`:

```python
def test_bing_no_search_results_is_tried_three_times_with_growing_waits() -> None:
    first = decide(K.NO_SEARCH_RESULTS, attempts=1, jitter=0.0)
    second = decide(K.NO_SEARCH_RESULTS, attempts=2, jitter=0.0)
    third = decide(K.NO_SEARCH_RESULTS, attempts=3, jitter=0.0)

    assert first == RetryDecision(status="pending", delay=timedelta(minutes=15))
    assert second == RetryDecision(status="pending", delay=timedelta(minutes=30))
    assert third == RetryDecision(status="failed")
    spread = decide(K.NO_SEARCH_RESULTS, attempts=1, jitter=0.999).delay
    assert spread is not None
    assert timedelta(minutes=15) < spread < timedelta(minutes=15) * (1 + JITTER_SHARE)
```

The property test `test_every_error_ends_and_never_waits_longer_than_its_cap` samples every kind, so it covers the new one too.

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/domain/test_retries.py -q
```

Expected: FAIL with `AttributeError: NO_SEARCH_RESULTS`.

- [ ] **Step 3: Write the code**

In `ProviderErrorKind`, after `EMPTY_RESULT`:

```python
    # Bing answered status 40102 "No Search Results" for a search that has results now and then
    # (phase 0: 4 of 6 standard tasks). Charged, so a failed try, never an empty SERP.
    NO_SEARCH_RESULTS = "no_search_results"
```

In `_BACKOFF`, add:

```python
    # Three tries in all, 15 then 30 minutes apart: an intermittent answer, so waiting helps,
    # and every try is paid for. 45 minutes fit any run's window and its 24 hours of grace.
    ProviderErrorKind.NO_SEARCH_RESULTS: Backoff(
        first=timedelta(minutes=15),
        cap=timedelta(minutes=30),
        doubles=True,
        max_attempts=3,
        exhausted="failed",
    ),
```

- [ ] **Step 4: Run, expect pass; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/domain/test_retries.py -q
F="src/idraft/domain/retries.py tests/domain/test_retries.py"
uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: retry policy for Bing No Search Results, three tries"
```

---

### Task 5: The Bing request

**Files:**
- Modify: `backend/src/idraft/providers/dataforseo/serp.py`
- Test: `backend/tests/providers/dataforseo/test_serp.py`

- [ ] **Step 1: Write the failing tests**

Append to `backend/tests/providers/dataforseo/test_serp.py` (reuse the module's request builder; if it has none, build `CanonicalRequest(task_id="1", run_id=uuid.uuid4(), priority="standard", params=SerpOrganicParams(...))`):

```python
import json
from pathlib import Path
from typing import Any

from idraft.providers.dataforseo.serp import (
    BING_ENDPOINT,
    BING_LANGUAGES,
    SERP_BING_ORGANIC,
    SERP_BING_ORGANIC_LIVE,
    SERP_ORGANIC,
    SERP_ORGANIC_LIVE,
    bing_live_body,
    bing_task_body,
    engine_of,
)

BING = Path(__file__).parents[2] / "fixtures" / "dataforseo" / "bing"


def _bing(**changes: Any) -> CanonicalRequest:
    fields: dict[str, Any] = {
        "keyword": "best crm",
        "location_code": 2840,
        "language_code": "en",
        "device": "mobile",
        "os": "ios",
        "depth": 100,
    }
    fields.update(changes)
    params = SerpOrganicParams(**fields)
    return CanonicalRequest(task_id="1", run_id=uuid.uuid4(), priority="standard", params=params)


def test_a_bing_task_sends_only_the_fields_bing_takes() -> None:
    body = bing_task_body(_bing(queue="priority"), "tag-1")
    assert body == {
        "keyword": "best crm", "location_code": 2840, "language_code": "en", "device": "mobile",
        "os": "ios", "depth": 100, "priority": 2, "tag": "tag-1",
    }
    assert set(bing_task_body(_bing(os=None), "t")) == {
        "keyword", "location_code", "language_code", "device", "depth", "priority", "tag",
    }


def test_a_google_only_option_is_refused_for_bing() -> None:
    with pytest.raises(ValueError, match="Bing"):
        bing_task_body(_bing(se_domain="google.com"), "t")
    with pytest.raises(ValueError, match="Bing"):
        bing_task_body(_bing(people_also_ask_click_depth=1), "t")


def test_a_live_bing_call_has_no_queue_or_tag_and_looks_200_deep_at_most() -> None:
    assert set(bing_live_body(_bing())) == {
        "keyword", "location_code", "language_code", "device", "os", "depth",
    }
    with pytest.raises(ValueError, match="200"):
        bing_live_body(_bing(depth=300))


def test_the_bing_endpoint_and_the_engine_of_each_endpoint() -> None:
    assert BING_ENDPOINT.base == "/v3/serp/bing/organic"
    assert BING_ENDPOINT.payload_slug == "serp_bing_organic_advanced"
    assert [engine_of(e) for e in (SERP_ORGANIC, SERP_ORGANIC_LIVE)] == ["google", "google"]
    assert [engine_of(e) for e in (SERP_BING_ORGANIC, SERP_BING_ORGANIC_LIVE)] == ["bing", "bing"]


def test_bing_languages_are_the_two_letter_codes_of_the_captured_list() -> None:
    listed = json.loads((BING / "serp_languages.json").read_text())["tasks"][0]["result"]
    codes = {entry["language_code"] for entry in listed}
    assert len(codes) == 49
    assert {code for code in codes if "-" not in code} == BING_LANGUAGES
    assert "pt" not in BING_LANGUAGES and "zh" not in BING_LANGUAGES
```

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_serp.py -q
```

Expected: FAIL with an ImportError on `BING_ENDPOINT`.

- [ ] **Step 3: Write the code**

In `serp.py`, change the module docstring's first line to `"""Organic SERP tasks of Google and Bing (docs/06-dataforseo-seo-integration.md sections 1 and 3.1).` and add a paragraph: `Bing takes eight fields only (DataForSEO support, 2026-12-05): no se_domain, grouping, People also ask clicks, asynchronous AI Overview or poisoned-results pass.` Then append:

```python
SERP_BING_ORGANIC: Final = "serp/bing/organic"
SERP_BING_ORGANIC_LIVE: Final = "serp/bing/organic/live"
BING_LIVE_PATH: Final = "/v3/serp/bing/organic/live/advanced"
# Bing's live method looks 200 results deep at most; its standard queue 700, as Google's.
BING_LIVE_DEPTH_MAX: Final = 200
BING_ENDPOINTS: Final = frozenset({SERP_BING_ORGANIC, SERP_BING_ORGANIC_LIVE})
# The live SERP endpoints: their answers are diagnostics, never a rank (docs/06 section 3.3).
SERP_LIVE_ENDPOINTS: Final = frozenset({SERP_ORGANIC_LIVE, SERP_BING_ORGANIC_LIVE})
# The two-letter codes of `GET /v3/serp/bing/languages` (49 entries, captured 2026-12-05 in
# tests/fixtures/dataforseo/bing/serp_languages.json, which a test compares). Bing has no plain
# `pt` or `zh`, only regional forms, which a tracked keyword's two-letter code cannot name.
BING_LANGUAGES: Final = frozenset(
    {
        "ar", "bg", "ca", "cs", "da", "de", "el", "en", "es", "et", "eu", "fi", "fr", "gl",
        "gu", "he", "hi", "hr", "hu", "is", "it", "ja", "kn", "ko", "lt", "lv", "mr", "ms",
        "nb", "nl", "no", "pa", "pl", "ro", "ru", "sk", "sl", "sv", "ta", "te", "th", "tr",
        "uk", "vi",
    }
)


def engine_of(endpoint: str) -> Literal["google", "bing"]:
    """The search engine a SERP endpoint asks."""
    return "bing" if endpoint in BING_ENDPOINTS else "google"


def bing_task_body(request: CanonicalRequest, tag: str) -> dict[str, object]:
    params = request.params
    if not isinstance(params, SerpOrganicParams):
        raise TypeError(f"not a SERP request: {type(params).__name__}")
    if params.se_domain is not None or params.people_also_ask_click_depth:
        raise ValueError("Bing takes no se_domain and no People also ask clicks")
    body: dict[str, object] = {
        "keyword": as_sent(params.keyword),
        "location_code": params.location_code,
        "language_code": params.language_code,
        "device": params.device,
        "depth": params.depth,
        "priority": 2 if params.queue == "priority" else 1,
        "tag": tag,
    }
    if params.os is not None:
        body["os"] = params.os
    return body


def bing_live_body(request: CanonicalRequest) -> dict[str, object]:
    """A Bing task body without the queue and the tag, which only `task_post` takes."""
    body = bing_task_body(request, tag="")
    del body["tag"], body["priority"]
    depth = body["depth"]
    if isinstance(depth, int) and depth > BING_LIVE_DEPTH_MAX:
        raise ValueError(f"a live Bing call looks {BING_LIVE_DEPTH_MAX} results deep at most")
    return body


BING_ENDPOINT: Final = TaskEndpoint(
    base="/v3/serp/bing/organic",
    result="task_get/advanced",
    build=bing_task_body,
    result_lifetime=timedelta(hours=72),
    payload_slug="serp_bing_organic_advanced",
    id_list="/v3/serp/id_list",
)
```

`ruff format` will put the language codes one per line; that is fine.

- [ ] **Step 4: Run, expect pass; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_serp.py -q
F="src/idraft/providers/dataforseo/serp.py tests/providers/dataforseo/test_serp.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: the Bing organic SERP request and its languages"
```

---

### Task 6: The adapter knows Bing, and Bing 40102 is a failed fetch

**Files:**
- Modify: `backend/src/idraft/providers/dataforseo/provider.py`
- Test: `backend/tests/providers/dataforseo/test_provider.py`, `backend/tests/providers/dataforseo/test_serp_live.py`

- [ ] **Step 1: Write the failing tests**

Append to `test_provider.py` (fixtures `dataforseo`, `api` and constant `PROVIDER_ID` exist there):

```python
from idraft.providers.dataforseo.serp import SERP_BING_ORGANIC, SERP_BING_ORGANIC_LIVE

BING_TASK_GET = f"/v3/serp/bing/organic/task_get/advanced/{PROVIDER_ID}"


async def test_bing_no_search_results_is_a_failed_try_and_google_keeps_it_as_a_result(
    dataforseo: DataForSeo, api: Api
) -> None:
    body = envelope([task_answer(status_code=40102, message="No Search Results.")])
    api.answer("GET", BING_TASK_GET, body)
    api.answer("GET", TASK_GET, body)

    bing = await dataforseo.fetch(SERP_BING_ORGANIC, PROVIDER_ID)
    google = await dataforseo.fetch(SERP_ORGANIC, PROVIDER_ID)

    assert bing.status == "failed"
    assert bing.body is None
    assert bing.error is not None
    assert (bing.error.kind, bing.error.provider_status) == (K.NO_SEARCH_RESULTS, 40102)
    assert google.status == "ready"


async def test_the_bing_endpoints_are_registered(dataforseo: DataForSeo) -> None:
    assert dataforseo.is_live(SERP_BING_ORGANIC) is False
    assert dataforseo.is_live(SERP_BING_ORGANIC_LIVE) is True
    assert dataforseo.batch_size(SERP_BING_ORGANIC) == 100
    assert dataforseo.batch_size(SERP_BING_ORGANIC_LIVE) == 1
    assert dataforseo.payload_slug(SERP_BING_ORGANIC_LIVE) == "serp_bing_organic_advanced"
    assert dataforseo.payload_slug(SERP_BING_ORGANIC) == "serp_bing_organic_advanced"
```

In `test_serp_live.py`, copy the test that checks the live Google call's path and body (read the file; it posts to `LIVE_PATH`) into a Bing version: `live(SERP_BING_ORGANIC_LIVE, [request])` posts once to `/v3/serp/bing/organic/live/advanced`, its body has no `load_async_ai_overview`, `group_organic_results`, `resolve_poisoned_results`, `tag` or `priority`, and a 20000 answer comes back `ready` with its cost. Add one more: a live Bing 40102 answer comes back `ready` with its body and cost (the live diagnostic path keeps it, as on Google).

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_provider.py tests/providers/dataforseo/test_serp_live.py -q
```

Expected: FAIL (`unknown DataForSEO endpoint 'serp/bing/organic'`).

- [ ] **Step 3: Write the code**

In `provider.py`:

```python
ENDPOINTS: Final[Mapping[str, TaskEndpoint]] = MappingProxyType(
    {serp.SERP_ORGANIC: serp.ENDPOINT, serp.SERP_BING_ORGANIC: serp.BING_ENDPOINT, **ai.ENDPOINTS}
)
# Each live SERP endpoint: its path, its body, and the task endpoint its answers are shaped like.
_SERP_LIVE: Final[Mapping[str, tuple[str, Callable[[CanonicalRequest], dict[str, object]], TaskEndpoint]]] = MappingProxyType(
    {
        serp.SERP_ORGANIC_LIVE: (serp.LIVE_PATH, serp.live_body, serp.ENDPOINT),
        serp.SERP_BING_ORGANIC_LIVE: (serp.BING_LIVE_PATH, serp.bing_live_body, serp.BING_ENDPOINT),
    }
)
# Endpoints answered in the call itself.
LIVE_ENDPOINTS: Final = frozenset({labs.KEYWORD_OVERVIEW, *_SERP_LIVE})
```

Add `from collections.abc import Callable` to the imports. Then replace each `endpoint == serp.SERP_ORGANIC_LIVE` test:

- `batch_size`: `if endpoint in _SERP_LIVE: return 1  # a live SERP call is one search`
- `result_lifetime`: `if endpoint in _SERP_LIVE: return labs.RESULT_LIFETIME`
- `payload_slug`: `if endpoint in _SERP_LIVE: return _SERP_LIVE[endpoint][2].payload_slug` (comment kept)
- `live`: `if endpoint in _SERP_LIVE:` ... `return await self._serp_live(endpoint, requests)`
- `_serp_live(self, endpoint: str, requests)`: `path, build, _ = _SERP_LIVE[endpoint]`, `body = build(request)`, and `self._client.call("POST", path, family=serp.LIVE_FAMILY, sending=True, body=[body])`.

In `fetch`, after `if outcome is Answer.NOT_READY:` and before `if isinstance(outcome, ProviderError):`:

```python
        if outcome is Answer.NO_RESULTS and endpoint == serp.SERP_BING_ORGANIC:
            # Bing answers 40102 now and then for a search that has results (phase 0: 4 of 6
            # standard tasks). The task was charged at posting; this try failed and is sent again.
            return FetchResult(
                provider_task_id=provider_task_id,
                status="failed",
                error=ProviderError(
                    kind=K.NO_SEARCH_RESULTS,
                    message=(task.status_message or "No Search Results.")[:MESSAGE_MAX],
                    provider_status=task.status_code,
                ),
            )
```

Import `MESSAGE_MAX` from `idraft.providers.dataforseo.errors`. The live Bing answer is not changed: it stays `ready`, a diagnostic.

- [ ] **Step 4: Run, expect pass; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_provider.py tests/providers/dataforseo/test_serp_live.py tests/providers/dataforseo/test_serp.py -q
F="src/idraft/providers/dataforseo/provider.py tests/providers/dataforseo/test_provider.py tests/providers/dataforseo/test_serp_live.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: the adapter sends Bing tasks and fails a Bing 40102 fetch"
```

---

### Task 7: A Bing 40102 is sent again, every try paid for, then the task fails

**Files:**
- Modify: `backend/src/idraft/collectors/fetching.py` (`fetch_task`, the `failed_there` line)
- Test: `backend/tests/collectors/test_fetching.py`

- [ ] **Step 1: Write the failing test**

Append to `test_fetching.py`, next to `test_a_task_the_provider_failed_is_sent_again_under_the_retry_policy` (same helpers `_submitted`, `_listed`, `_poll`, `_fetch_all`, `Fetches`, `MemoryStore`, `task_rows`):

```python
async def test_bing_no_search_results_is_sent_again_and_counts_as_a_try(
    world: World, migrated: PostgresServer
) -> None:
    run_id, (row,) = await _submitted(world, migrated, tasks=1)
    world.provider.ready = [_listed(row)]
    world.provider.results[row["provider_task_id"]] = FetchResult(
        provider_task_id=row["provider_task_id"],
        status="failed",
        error=ProviderError(kind=K.NO_SEARCH_RESULTS, message="No Search Results.", provider_status=40102),
    )
    fetches = Fetches()
    await _poll(world, fetches)

    assert await _fetch_all(world, MemoryStore(), fetches.sent) == ["failed"]

    (after,) = await task_rows(migrated, run_id)
    assert (after["status"], after["attempts"], after["last_error_code"]) == (
        "pending", 1, "no_search_results",
    )
    assert after["next_attempt_at"] is not None
```

Then the cost rule, in the same file. `FakeProvider` accepts every task at `0.0006` (its default `price`) and names it `p-<task id>`, so the failed result stays keyed for every try. `World.dispatch` runs at `tests.collectors.support.NOW`; the retry's `next_attempt_at` is moved before it by SQL so the test does not wait 15 minutes. Add `from tests.collectors.support import NOW` and `from tests.api.auth.support import execute` if missing.

```python
async def test_each_try_of_a_bing_no_search_results_is_paid_and_the_third_ends_the_task(
    world: World, migrated: PostgresServer
) -> None:
    run_id, (row,) = await _submitted(world, migrated, tasks=1)
    world.provider.results[row["provider_task_id"]] = FetchResult(
        provider_task_id=row["provider_task_id"],
        status="failed",
        error=ProviderError(kind=K.NO_SEARCH_RESULTS, message="No Search Results.", provider_status=40102),
    )
    for attempt in (1, 2, 3):
        (row,) = await task_rows(migrated, run_id)
        assert row["attempts"] == attempt
        world.provider.ready = [_listed(row)]
        fetches = Fetches()
        await _poll(world, fetches)
        assert await _fetch_all(world, MemoryStore(), fetches.sent) == ["failed"]
        if attempt < 3:
            await execute(
                migrated,
                "UPDATE ops.collection_tasks SET next_attempt_at = $2 WHERE id = $1",
                row["id"],
                NOW - timedelta(minutes=1),
            )
            (batch,) = await world.dispatch()
            await world.submit(batch)

    (after,) = await task_rows(migrated, run_id)
    assert (after["status"], after["attempts"], after["last_error_code"]) == (
        "failed", 3, "no_search_results",
    )
    events = await fetch(
        migrated, "SELECT cost_usd FROM ops.provider_cost_events WHERE task_id = $1", after["id"]
    )
    assert [event["cost_usd"] for event in events] == [Decimal("0.000600")] * 3
    assert after["cost_usd"] == Decimal("0.0018")
```

If `task_rows` does not return `cost_usd` or `next_attempt_at` (read it in `tests/collectors/support.py`), read them with one `fetch` instead.

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_fetching.py -k no_search_results -q
```

Expected: FAIL: the first test sees `status == "submitted"` (the fetch is asked again later, not sent again).

- [ ] **Step 3: Write the code**

In `fetching.fetch_task`:

```python
        # The answer says the task itself failed (a source the provider could not reach, or Bing
        # finding no results for a search that has some): it will never have a result, and is
        # sent again under the retry policy.
        failed_there = reason.kind in (K.UPSTREAM_UNAVAILABLE, K.NO_SEARCH_RESULTS)
```

- [ ] **Step 4: Run, expect pass; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_fetching.py -q
F="src/idraft/collectors/fetching.py tests/collectors/test_fetching.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: a Bing No Search Results answer is sent again and paid per try"
```

---

### Task 8: The Bing parser, driven by the real fixtures

Bing mode reads organic results exactly as Google's (shared `finish_organic`: ranks, URLs, duplicates, unreadable ranks, depth reached). Every other item is kept by its type only: `related_searches` and `people_also_search` map to the seeded `related_searches`; anything else becomes `other:<type>` with no sources and no payload, `ai_overview` (the Copilot answer) included, so the AI Overview slot stays `absent`.

**Files:**
- Modify: `backend/src/idraft/providers/dataforseo/serp_parse.py`
- Create: `backend/tests/fixtures/dataforseo/bing/task_get_advanced_no_results.json`
- Modify: `backend/tests/fixtures/dataforseo/bing/README.md`
- Create: `backend/tests/providers/dataforseo/test_serp_parse_bing.py`

- [ ] **Step 1: The synthetic 40102 fixture**

Create `backend/tests/fixtures/dataforseo/bing/task_get_advanced_no_results.json`, shaped as `../serp/serp_no_results.json` with Bing's echo:

```json
{
  "version": "0.1.20261205",
  "status_code": 20000,
  "status_message": "Ok.",
  "time": "0.0900 sec.",
  "cost": 0,
  "tasks_count": 1,
  "tasks_error": 1,
  "tasks": [
    {
      "id": "12051234-1535-0066-0000-5b2e1e3c3b88",
      "status_code": 40102,
      "status_message": "No Search Results.",
      "time": "0.0700 sec.",
      "cost": 0,
      "result_count": 0,
      "path": ["v3", "serp", "bing", "organic", "task_get", "advanced", "12051234-1535-0066-0000-5b2e1e3c3b88"],
      "data": {
        "api": "serp", "function": "task_get", "se": "bing", "se_type": "organic",
        "keyword": "best crm software", "location_code": 2840, "language_code": "en",
        "device": "desktop", "os": "windows", "depth": 10, "priority": 1, "tag": "synthetic"
      },
      "result": null
    }
  ]
}
```

Append to the README: `## Synthetic\n\n` then a table row: `task_get_advanced_no_results.json`: written by hand for phase 2 tests, from the shape of `../serp/serp_no_results.json` and the echo of `task_get_advanced_std_us_iphone.json`; the real 40102 answers were not kept. It is in neither registry.

- [ ] **Step 2: Write the failing tests**

Create `backend/tests/providers/dataforseo/test_serp_parse_bing.py`:

```python
"""The Bing parser (Bing design phase 2): organic results and Brands only, on real answers."""

from __future__ import annotations

import json
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from idraft.providers.dataforseo.schema_hash import reads, schema_hash, schema_paths
from idraft.providers.dataforseo.serp_parse import BING_READS_PATHS, parse_serp

BING = Path(__file__).parents[2] / "fixtures" / "dataforseo" / "bing"
REGISTRIES = ("registry.json", "registry_recapture.json")


def _records() -> Iterator[Mapping[str, Any]]:
    for name in REGISTRIES:
        yield from json.loads((BING / name).read_text())["fixtures"]


def _document(record: Mapping[str, Any]) -> dict[str, Any]:
    loaded: dict[str, Any] = json.loads((BING.parent / record["file"]).read_text())
    return loaded


def test_each_bing_fixtures_schema_hash_matches_its_record() -> None:
    for record in _records():
        assert schema_hash(_document(record)) == record["schema_hash"], record["id"]


def test_every_path_the_bing_parser_reads_exists_in_the_fixtures() -> None:
    paths: set[str] = set()
    for record in _records():
        paths |= schema_paths(_document(record))
    missing = [path for path in BING_READS_PATHS if not reads(paths, path)]
    assert missing == []


@pytest.mark.parametrize("record", list(_records()), ids=lambda r: r["id"])
def test_every_bing_fixture_parses_to_ranked_organic_results(record: Mapping[str, Any]) -> None:
    document = _document(record)
    serp = parse_serp(document, engine="bing")
    items = document["tasks"][0]["result"][0]["items"]
    organic = [item for item in items if item["type"] == "organic"]

    assert serp.engine == "bing"
    assert serp.organic, record["id"]
    assert [r.organic_rank for r in serp.organic] == sorted(r.organic_rank for r in serp.organic)
    assert serp.depth_returned == max(item["rank_group"] for item in organic)
    assert serp.ai_overview.state == "absent"
    assert {f.feature_type for f in serp.features} <= {"related_searches"}
    assert serp.request is not None


def test_a_mobile_answer_with_no_results_count_still_has_its_results() -> None:
    document = json.loads((BING / "live_advanced_us_mobile_copilot.json").read_text())
    assert document["tasks"][0]["result"][0]["se_results_count"] == 0

    serp = parse_serp(document, engine="bing")

    assert serp.se_results_count == 0
    assert len(serp.organic) >= 5
    assert "no_results" not in serp.warnings


def test_a_copilot_answer_and_an_unknown_block_are_kept_by_type_and_never_an_ai_overview() -> None:
    document = json.loads((BING / "task_get_advanced_std_us_iphone.json").read_text())
    items = document["tasks"][0]["result"][0]["items"]
    items.insert(0, {"type": "ai_overview", "rank_group": 1, "rank_absolute": 1,
                     "markdown": "An answer.", "references": [{"url": "https://cited.example/"}]})
    items.append({"type": "hotels_pack", "rank_group": 1, "rank_absolute": 40})

    serp = parse_serp(document, engine="bing")
    google = parse_serp(document)

    assert serp.ai_overview.state == "absent"
    assert [f.feature_type for f in serp.features] == ["other:ai_overview", "other:hotels_pack"]
    assert all(f.source_urls == () and f.payload is None for f in serp.features)
    assert google.ai_overview.state == "present"  # the same item on the Google path


def test_bing_no_search_results_parses_as_an_empty_answer() -> None:
    serp = parse_serp((BING / "task_get_advanced_no_results.json").read_bytes(), engine="bing")

    assert serp.engine == "bing"
    assert serp.organic == ()
    assert serp.warnings == ("no_results",)
    assert serp.request is not None and serp.request.depth == 10
```

Check the exact names `schema_paths`, `reads` and `schema_hash` against the imports of `test_serp_parse.py` (line 16) and the body of its `test_every_path_the_parser_reads_exists_in_the_fixtures` (line 978), and copy that body's way of collecting paths if it differs.

- [ ] **Step 3: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_serp_parse_bing.py -q
```

Expected: FAIL with an ImportError on `BING_READS_PATHS`.

- [ ] **Step 4: Write the code**

In `serp_parse.py`:

1. Module docstring, add a paragraph: `With engine="bing" (Bing design, phase 2) only the organic list is read: a Bing answer's other blocks are kept by their type, unread, until real ones are captured, and none is ever an AI Overview, so a Copilot answer cannot reach a Google AI Overview reader.`
2. After `FEATURE_TYPES`:

```python
Engine = Literal["google", "bing"]
# Bing's types that have a feature code; any other Bing block is `other:<type>`.
BING_FEATURE_TYPES: Final[Mapping[str, str]] = {
    "related_searches": "related_searches",
    "people_also_search": "related_searches",
}
# What the Bing parser reads (a test checks each exists in the Bing fixtures).
BING_READS_PATHS: Final = (
    "tasks[].status_code",
    "tasks[].result[].items[].type",
    "tasks[].result[].items[].rank_group",
    "tasks[].result[].items[].rank_absolute",
    "tasks[].result[].items[].position",
    "tasks[].result[].items[].url",
    "tasks[].result[].items[].title",
    "tasks[].result[].items[].description",
    "tasks[].data.depth",
    "tasks[].data.device",
    "tasks[].data.language_code",
    "tasks[].result[].keyword",
    "tasks[].result[].se_results_count",
    "tasks[].result[].item_types",
    "tasks[].result[].datetime",
)
```

3. `NormalizedSerp`: add a last field `engine: Engine = "google"`.
4. `_canonical_name(provider_type: str, features: Mapping[str, str] = FEATURE_TYPES) -> str`: use `features.get(...)`. `_item_types(value, seen, features: Mapping[str, str] = FEATURE_TYPES)`: pass `features` on.
5. `_Builder.__init__(self, engine: Engine = "google")`: keep `self._engine = engine`. In `add`, right after the `organic` branch:

```python
        if self._engine == "bing":
            # Bing blocks are not read in this phase: kept by type, never an AI Overview.
            self._append(_canonical_name(kind, BING_FEATURE_TYPES), item, [], None)
            return
```

6. `parse_serp(body, *, engine: Engine = "google")`: `return replace(_empty(), request=request, engine=engine)` for the 40102 case; `builder = _Builder(engine)`; `item_types=_item_types(result.get("item_types"), builder.seen_types, BING_FEATURE_TYPES if engine == "bing" else FEATURE_TYPES)`; `engine=engine` in the returned `NormalizedSerp`.

`PARSER_VERSION` stays 5: Google output is unchanged.

- [ ] **Step 5: Run, expect pass, plus the Google parser tests; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/providers/dataforseo/test_serp_parse_bing.py tests/providers/dataforseo/test_serp_parse.py -q
F="src/idraft/providers/dataforseo/serp_parse.py tests/providers/dataforseo/test_serp_parse_bing.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F tests/fixtures/dataforseo/bing/README.md
git add $F tests/fixtures/dataforseo/bing/task_get_advanced_no_results.json tests/fixtures/dataforseo/bing/README.md
git commit -m "Bing phase 2: parse Bing organic results only, tested on the captured answers"
```

---

### Task 9: Bing price book rows (migration)

Small, additive, idempotent; no table change, nothing partitioned.

**Files:**
- Create: `backend/src/idraft/db/migrations/versions/0060_bing_serp_prices.py`
- Test: `backend/tests/db/test_rank_schema.py`

- [ ] **Step 1: Write the failing test**

Append to `test_rank_schema.py` (its fixture `migrated` and helper `fetch` as used near line 391):

```python
async def test_bing_serp_pages_are_priced_per_queue(migrated: PostgresServer) -> None:
    rows = await fetch(
        migrated,
        "SELECT price_unit, unit_price_usd, conditions->>'queue' AS queue, valid_from "
        "FROM ops.provider_price_book WHERE provider_code = 'dataforseo' "
        "AND endpoint = 'serp/bing/organic' ORDER BY unit_price_usd",
    )
    assert [(r["price_unit"], r["unit_price_usd"], r["queue"]) for r in rows] == [
        ("page", Decimal("0.00060000"), "standard"),
        ("page", Decimal("0.00120000"), "priority"),
        ("page", Decimal("0.00200000"), "live"),
    ]
    assert all(r["valid_from"] == date(2026, 7, 1) for r in rows)
```

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/db/test_rank_schema.py -k bing -q
```

Expected: FAIL, `[] == [...]`.

- [ ] **Step 3: Write the migration**

```python
"""Bing organic SERP prices (Bing design, phase 2; docs/27-cost-model.md section 1).

Three rows for `serp/bing/organic`, a page of 10 results: the standard queue, the priority queue
and the live call. Bing has no asynchronous AI Overview and no poisoned-results pass, so there is
no per-task row. Inserted only where missing, so the migration can run on a database that has
them.

Revision ID: 0060
Revises: 0059
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from alembic import op
from sqlalchemy import text

revision: str = "0060"
down_revision: str | None = "0059"
branch_labels: str | tuple[str, ...] | None = None
depends_on: str | tuple[str, ...] | None = None

_ENDPOINT = "serp/bing/organic"
_URL = "https://dataforseo.com/pricing/serp/bing-organic-serp-api"
_PRICES = (
    (Decimal("0.0006"), '{"queue": "standard"}'),
    (Decimal("0.0012"), '{"queue": "priority"}'),
    (Decimal("0.002"), '{"queue": "live"}'),
)


def upgrade() -> None:
    bind = op.get_bind()
    for price, conditions in _PRICES:
        bind.execute(
            text(
                "INSERT INTO ops.provider_price_book (provider_code, endpoint, price_unit, "
                "unit_price_usd, conditions, valid_from, source_url, verified_at) "
                "SELECT 'dataforseo', :endpoint, 'page', :price, CAST(:conditions AS jsonb), "
                ":valid_from, :url, :verified "
                "WHERE NOT EXISTS (SELECT 1 FROM ops.provider_price_book "
                "WHERE provider_code = 'dataforseo' AND endpoint = :endpoint "
                "AND price_unit = 'page' AND conditions = CAST(:conditions AS jsonb))"
            ),
            {
                "endpoint": _ENDPOINT,
                "price": price,
                "conditions": conditions,
                # The Google rows' date: planning tests run on dates around "last Monday", and
                # a later date would leave a Bing check unpriced, so planned nothing.
                "valid_from": date(2026, 7, 1),
                "url": _URL,
                "verified": date(2026, 12, 5),
            },
        )


def downgrade() -> None:
    # Local development only.
    op.execute(
        "DELETE FROM ops.provider_price_book WHERE provider_code = 'dataforseo' "
        f"AND endpoint = '{_ENDPOINT}'"
    )
```

- [ ] **Step 4: Run, expect pass, plus the migration walk; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/db/test_rank_schema.py tests/db/test_migrations.py -q
F="src/idraft/db/migrations/versions/0060_bing_serp_prices.py tests/db/test_rank_schema.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F
git add $F && git commit -m "Bing phase 2: Bing organic SERP prices in the price book"
```

---

### Task 10: The rank workload plans Bing checks when switched on

**Files:**
- Modify: `backend/src/idraft/collectors/seo_rank.py`, `backend/src/idraft/worker/assembly.py`
- Modify: `backend/tests/collectors/rank_support.py` (`track` gains `engine`)
- Test: `backend/tests/collectors/test_seo_rank.py`

- [ ] **Step 1: The helper**

In `rank_support.track`, add a keyword argument `engine: str = "google"` and write it: the insert gains `search_engine` (`..., device, deleted_at, search_engine) VALUES (..., $5, $6, $7)` with `engine` as the seventh value). In `test_seo_rank._tracked`, add `engine: str = "google"` and pass it to `track`.

- [ ] **Step 2: Write the failing tests**

Append to `test_seo_rank.py`:

```python
from idraft.collectors.seo_rank import SeoRankWorkload, queue_new_keywords
from idraft.providers.dataforseo.serp import SERP_BING_ORGANIC, SERP_BING_ORGANIC_LIVE, SERP_ORGANIC

BING_ON = SeoRankWorkload(bing_enabled=True)


async def test_bing_keywords_are_planned_only_when_bing_is_switched_on(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    project = world.project
    google = await _tracked(migrated, project, "crm one")
    bing = await _tracked(migrated, project, "crm one", engine="bing")

    async with worker_db() as db:
        off = await WORKLOAD.plan(db, _window(project))
        on = await BING_ON.plan(db, _window(project))

    assert [t.subject_id.split(":")[0] for t in off.tasks] == [str(google)]
    endpoints = {t.subject_id.split(":")[0]: t.provider_endpoint for t in on.tasks}
    assert endpoints == {str(google): SERP_ORGANIC, str(bing): SERP_BING_ORGANIC}
    # Google: 10 pages, the AI Overview and the resolving pass. Bing: 10 pages, nothing else.
    assert off.estimated_cost_usd == Decimal("0.0072")
    assert on.estimated_cost_usd == Decimal("0.0132")


async def test_a_live_check_of_a_bing_keyword_asks_bings_live_endpoint(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    bing = await _tracked(migrated, world.project, "crm one", engine="bing")
    window = _window(world.project, {"tracked_keyword_ids": [str(bing)], "live": True, "depth": 100})

    async with worker_db() as db:
        plan = await BING_ON.plan(db, window)

    assert [t.provider_endpoint for t in plan.tasks] == [SERP_BING_ORGANIC_LIVE]
    assert plan.estimated_cost_usd == Decimal("0.020")


async def test_a_new_bing_keyword_gets_a_run_only_when_bing_is_switched_on(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    await _tracked(migrated, world.project, "crm one", engine="bing")

    assert await queue_new_keywords(worker_db, now=TUESDAY) == 0
    assert await queue_new_keywords(worker_db, now=TUESDAY, engines=("google", "bing")) == 1
```

Use the module's own names for the session factory fixture, `World`, `TUESDAY` and the `_window` selector for Check now (see `test_check_now_plans_the_named_keywords_live_and_due_at_once`, line 353, for the exact selector the API writes). The estimate numbers assume the `standard` profile plans depth 100 on a Tuesday, as in `test_the_estimate_is_pages_plus_the_ai_overview_and_the_resolving_pass` (two keywords there cost 0.0144, so one costs 0.0072).

- [ ] **Step 3: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_seo_rank.py -k bing -q
```

Expected: FAIL (`SeoRankWorkload() takes no arguments`).

- [ ] **Step 4: Write the code**

In `seo_rank.py`:

1. Imports: `from idraft.domain.search_engines import SearchEngine, collected` and the Bing constants from `serp`.
2. Module docstring first line: `"""Rank checks from Google and Bing organic SERPs (...)`.
3. `Subject` gains `search_engine: str = "google"` (last field).
4. A table of endpoints:

```python
# The endpoint of a check, by search engine and whether it is a live call.
_ENDPOINTS: Final = {
    ("google", False): SERP_ORGANIC,
    ("google", True): SERP_ORGANIC_LIVE,
    ("bing", False): SERP_BING_ORGANIC,
    ("bing", True): SERP_BING_ORGANIC_LIVE,
}
```

5. `_checked_today_elsewhere`: `task.provider_endpoint.not_in(sorted(SERP_LIVE_ENDPOINTS)),`.
6. `select_subjects(db, window, engines: Collection[str] = ("google",))`: select `t.search_engine` too, filter `t.search_engine.in_(list(engines))` in place of `== "google"`, and build `Subject(row.id, row.location_id, depth, row.search_engine)`. Sort key unchanged.
7. `estimate`: price each engine on its own endpoint.

```python
async def estimate(
    db: AsyncSession, subjects: Sequence[Subject], *, queue: str, on: date
) -> Decimal | None:
    """... (keep the docstring, and add:) Bing checks are priced on Bing's endpoint: pages
    only, since Bing loads no asynchronous AI Overview and has no resolving pass."""
    total = Decimal(0)
    for engine in sorted({s.search_engine for s in subjects}):
        part = await _estimate_engine(
            db, [s for s in subjects if s.search_engine == engine], engine=engine, queue=queue, on=on
        )
        if part is None:
            return None
        total += part
    return total
```

Move the current body into `_estimate_engine(db, subjects, *, engine, queue, on)`, with `p.endpoint == (SERP_BING_ORGANIC if engine == "bing" else SERP_ORGANIC)` and, before the existing `if queue == "live": return total`, `if engine == "bing": return total  # pages only`. Log `engine` in the "no price" error.

8. `new_tasks`: `endpoint=_ENDPOINTS[(subject.search_engine, queue == "live")]` inside the comprehension (drop the shared `endpoint` variable).
9. `SeoRankWorkload.__init__(self, *, bing_enabled: bool = False) -> None: self._engines = collected(bing_enabled)`; `plan` calls `select_subjects(db, window, self._engines)`. Docstring of the class: `Bing keywords are planned only with bing_enabled.`
10. `queue_new_keywords(sessions, *, now, engines: Collection[SearchEngine] = ("google",))` passes `engines` to `_queue_runs`, which filters `t.search_engine.in_(list(engines))`.

In `worker/assembly.py`: `registry.add_workload(SeoRankWorkload(bing_enabled=context.settings.bing_enabled))` and `queue_new_rank_keywords(context.sessions, now=now, engines=collected(context.settings.bing_enabled))`.

- [ ] **Step 5: Run, expect pass, plus the whole module and assembly; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_seo_rank.py tests/worker/test_assembly.py -q
F="src/idraft/collectors/seo_rank.py src/idraft/worker/assembly.py tests/collectors/rank_support.py tests/collectors/test_seo_rank.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: the rank workload plans Bing checks when switched on"
```

---

### Task 11: The ingest reads Bing answers as Bing

**Files:**
- Modify: `backend/src/idraft/collectors/seo_rank_ingest.py`, `backend/src/idraft/collectors/seo_rank_rows.py`, `backend/src/idraft/collectors/live.py`
- Test: `backend/tests/collectors/test_seo_rank_ingest.py`

- [ ] **Step 1: Write the failing tests**

Append to `test_seo_rank_ingest.py` (helpers `track`, `fetched_task`, `answer`, `results`, `own`, `_state`, `_events`, `MemoryStore`, `NOW`, `DAY` exist in it or in `rank_support`; `answer(..., extra=[...])` adds items):

```python
async def test_a_bing_check_ranks_the_site_and_leaves_the_google_overview_columns_empty(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project, engine="bing")
    # With the Google AI Overview engine on, the Google path would write an observation: the
    # Bing path must not (enable_engine is in tests.collectors.ai_support).
    await enable_engine(migrated, world.project, "google_ai_overview")
    store = MemoryStore()
    copilot = {"type": "ai_overview", "rank_group": 1, "rank_absolute": 1, "markdown": "An answer.",
               "references": [{"url": own()}]}
    await fetched_task(worker_db, migrated, world, keyword,
                       answer(results(own_at=4), extra=[copilot]), store,
                       endpoint=serp_endpoint.SERP_BING_ORGANIC)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert state["current_rank"] == 4
    assert [state[c] for c in ("has_ai_overview", "cited_in_ai_overview", "aio_state", "aio_citation_position")] == [None] * 4
    snapshot = await fetchrow(migrated, "SELECT has_ai_overview, ai_overview_state, provider_endpoint FROM seo.serp_snapshots WHERE tracked_keyword_id = $1", keyword)
    assert (snapshot["has_ai_overview"], snapshot["ai_overview_state"], snapshot["provider_endpoint"]) == (False, None, "serp/bing/organic")
    observations = await fetch(migrated, "SELECT 1 FROM ai.observations WHERE project_id = $1", world.project.id)
    assert observations == []
    features = await fetch(migrated, "SELECT feature_type FROM seo.serp_features WHERE tracked_keyword_id = $1", keyword)
    assert [f["feature_type"] for f in features] == ["other:ai_overview"]


async def test_a_bing_answer_with_no_results_never_says_not_ranked(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project, engine="bing")
    store = MemoryStore()
    await fetched_task(worker_db, migrated, world, keyword, answer(results(own_at=2), when=NOW - DAY),
                       store, fetched_at=NOW - DAY, endpoint=serp_endpoint.SERP_BING_ORGANIC)
    assert await ingest(worker_db, store) == IngestReport(ingested=1)
    empty = (FIXTURES / "bing" / "task_get_advanced_no_results.json").read_bytes()
    await fetched_task(worker_db, migrated, world, keyword, empty, store,
                       endpoint=serp_endpoint.SERP_BING_ORGANIC)

    assert await ingest(worker_db, store) == IngestReport(ingested=1)

    state = await _state(migrated, keyword)
    assert (state["current_rank"], state["consecutive_beyond"]) == (2, 0)
    extras = await fetch(migrated, "SELECT extras FROM seo.serp_snapshots WHERE tracked_keyword_id = $1 ORDER BY observed_at", keyword)
    assert json.loads(extras[-1]["extras"])["inconclusive"] == "bing_no_results"
```

Then the lock test for "a keyword whose tries all failed keeps its last rank and shows a failed check", in `backend/tests/collectors/test_seo_rank_health.py` (helpers `_failed_task`, `_state`, `CLOCK` are in that file; `track` gains `engine` in Task 10, so write this test after Task 10 or pass `engine` once it exists):

```python
async def test_a_bing_keyword_whose_tries_all_failed_keeps_its_rank_and_counts_a_failure(
    worker_db: Ledger, migrated: PostgresServer, world: World
) -> None:
    keyword = await track(migrated, world.project, "crm on bing", engine="bing")
    await execute(
        migrated,
        "INSERT INTO seo.tracked_keyword_state (tracked_keyword_id, workspace_id, project_id, "
        "last_observed_at, current_rank) VALUES ($1, $2, $3, $4, 7)",
        keyword,
        world.project.workspace_id,
        world.project.id,
        CLOCK - timedelta(hours=10),
    )
    await _failed_task(worker_db, migrated, world, keyword, ended=CLOCK - timedelta(hours=1))
    await execute(
        migrated,
        "UPDATE ops.collection_tasks SET last_error_code = 'no_search_results', attempts = 3 "
        "WHERE split_part(subject_id, ':', 1) = $1",
        str(keyword),
    )

    await refresh_health(worker_db, now=CLOCK)

    row = await fetchrow(
        migrated,
        "SELECT current_rank, consecutive_failures FROM seo.tracked_keyword_state "
        "WHERE tracked_keyword_id = $1",
        keyword,
    )
    assert (row["current_rank"], row["consecutive_failures"]) == (7, 1)
```

This passes before and after (the health pass is engine-neutral): report it as a lock test. Add `test_seo_rank_health.py` to this task's file list and checks.

`FIXTURES` is `Path(__file__).parents[1] / "fixtures" / "dataforseo"`; add it at the top. Check how `mark_inconclusive` stores the reason (`seo_rank_rows.py:98` to `:118`) and assert the key it writes. Also add, by copying `test_a_live_answer_is_kept_for_comparison_and_never_moves_the_keyword` (line 352), a Bing variant with `endpoint=serp_endpoint.SERP_BING_ORGANIC_LIVE`: the state does not move.

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_seo_rank_ingest.py -k bing -q
```

Expected: FAIL: the first test finds `aio_state == 'absent'` and an `ai_overview` feature; the second finds `current_rank` null.

- [ ] **Step 3: Write the code**

`seo_rank_ingest.py`:

1. Imports: `from dataclasses import fields, replace`; `from idraft.providers.dataforseo.serp import SERP_LIVE_ENDPOINTS, engine_of`.
2. In `ingest`: `serp = parse_serp(last_body, engine=engine_of(task.provider_endpoint))`.
3. In `_keep`: `if task.provider_endpoint in SERP_LIVE_ENDPOINTS:` for the diagnostic branch. Right after it (before the own-entity check):

```python
    if serp.engine == "bing" and not serp.organic and not serp.unreadable_ranks:
        # Bing answers "No Search Results" now and then for a search that has results (the
        # fetch sends a 40102 again; this catches any empty answer that still arrives): an empty
        # Bing page says nothing about the site, so it is kept and moves nothing.
        _log.warning("bing rank check came back empty", task=task.ref.id)
        await _store_snapshot(db, mark_inconclusive(rows, reason="bing_no_results"), serp, contexts)
        return
```

4. After `transition = apply_check(before, check)` and the `applied` check:

```python
    state = transition.state
    if serp.engine == "bing":
        # The AI Overview columns are Google's: a Bing row leaves them empty (Bing design 5.1).
        state = replace(
            state,
            has_ai_overview=None,
            cited_in_ai_overview=None,
            aio_state=None,
            aio_citation_position=None,
        )
```

and use `state` in the `update(tracked_keyword_state)` values in place of `transition.state`.

`seo_rank_rows.build_rows`: `"ai_overview_state": serp.ai_overview.state if serp.engine == "google" else None,` with the comment `# Google's AI Overview only: null on a Bing snapshot.`

`live.py`: `MAX_LIVE_ATTEMPTS: Final = {SERP_ORGANIC_LIVE: 2, SERP_BING_ORGANIC_LIVE: 2}` (import the constant).

- [ ] **Step 4: Run, expect pass, plus the ingest, live and AI Overview modules; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_seo_rank_ingest.py tests/collectors/test_seo_rank_health.py tests/collectors/test_live.py tests/collectors/test_ai_overview_ingest.py -q
F="src/idraft/collectors/seo_rank_ingest.py src/idraft/collectors/seo_rank_rows.py src/idraft/collectors/live.py tests/collectors/test_seo_rank_ingest.py tests/collectors/test_seo_rank_health.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: ingest Bing answers with no Google AI Overview and no empty ranks"
```

---

### Task 12: Which locations Bing has

A pass over the free `GET /v3/serp/bing/locations` list marks `serp_bing` in `core.provider_location_map.supports`. It never writes `core.locations`. It runs in the weekly location sync after the Google list, whatever the switch says (the list is free, and the switch-on steps need it). Until it has run once, every Bing create is refused (`location_not_on_bing`).

**Files:**
- Modify: `backend/src/idraft/providers/dataforseo/locations.py`, `backend/src/idraft/collectors/locations.py`, `backend/src/idraft/worker/assembly.py`, `backend/src/idraft/api/registries.py`
- Test: `backend/tests/collectors/test_locations.py`, `backend/tests/api/test_registries.py` (or the file that tests `GET /api/v1/locations`; find it with `grep -rln "filter\[supports\]" tests`)

- [ ] **Step 1: Write the failing tests**

Append to `test_locations.py` (it builds `LocationList` values and reads rows; follow its helpers):

```python
from idraft.collectors.locations import BING_SERP, mark_bing_locations


async def test_bing_marks_only_the_locations_its_list_has_and_writes_no_location(
    worker_db: Ledger, migrated: PostgresServer
) -> None:
    await sync_locations(worker_db, _list(2840, 2826, 2356))  # the module's list builder
    names_before = await fetch(migrated, "SELECT id, name, is_active FROM core.locations ORDER BY id")

    report = await mark_bing_locations(worker_db, _list(2840, 2826))

    assert (report.marked, report.unmarked, report.unmark_skipped) == (2, 0, False)
    assert await _bing_marked(migrated) == {2840, 2826}
    assert await fetch(migrated, "SELECT id, name, is_active FROM core.locations ORDER BY id") == names_before

    await sync_locations(worker_db, _list(2840, 2826, 2356))  # Google's sync keeps the mark
    assert await _bing_marked(migrated) == {2840, 2826}


async def test_a_location_bing_drops_loses_its_mark_unless_the_list_looks_broken(
    worker_db: Ledger, migrated: PostgresServer
) -> None:
    await sync_locations(worker_db, _list(2840, 2826, 2356))
    await mark_bing_locations(worker_db, _list(2840, 2826, 2356))

    short = await mark_bing_locations(worker_db, _list(2840))
    assert short.unmark_skipped is True
    assert await _bing_marked(migrated) == {2840, 2826, 2356}

    dropped = await mark_bing_locations(worker_db, _list(2840, 2826))
    assert (dropped.unmarked, dropped.unmark_skipped) == (1, False)
    assert await _bing_marked(migrated) == {2840, 2826}


async def _bing_marked(pg: PostgresServer) -> set[int]:
    rows = await fetch(
        pg,
        "SELECT location_id FROM core.provider_location_map "
        "WHERE provider_code = 'dataforseo' AND $1 = ANY(supports)",
        BING_SERP,
    )
    return {row["location_id"] for row in rows}
```

Make the location ids unique to the test if the module's tests share a database (read how they isolate). In the registries test, assert `GET /api/v1/locations?filter[supports]=serp_bing` lists a location marked `serp_bing` and not one with only `serp`.

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_locations.py -k bing -q
```

Expected: FAIL with an ImportError on `mark_bing_locations`.

- [ ] **Step 3: Write the code**

`providers/dataforseo/locations.py`: add `BING_LOCATIONS_PATH: Final = "/v3/serp/bing/locations"` and give `fetch_locations` a parameter: `async def fetch_locations(client: DataForSeoClient, path: str = LOCATIONS_PATH) -> LocationList:` using `path`. Docstring line 1: `"""DataForSEO's lists of Google and Bing SERP locations (free; ...`.

`collectors/locations.py`:

```python
# The surface a location has when Bing's SERP list holds it.
BING_SERP: Final = "serp_bing"


@dataclass(frozen=True, slots=True)
class BingSupportReport:
    marked: int
    unmarked: int
    # The list had unreadable entries, or was far shorter than what is marked: nothing unmarked.
    unmark_skipped: bool


async def mark_bing_locations(
    sessions: async_sessionmaker[AsyncSession],
    listed: LocationList,
    *,
    provider_code: str = DATAFORSEO,
) -> BingSupportReport:
    """Mark the provider's locations that Bing's SERP list holds with `serp_bing`, and take the
    mark from those it no longer holds. `core.locations` is not written: the Google list owns
    it, and 965 of its locations have no Bing entry (phase 0). Bing's codes equal Google's, so a
    Bing code is a location id. A list with unreadable entries, or far shorter than what is
    marked, unmarks nothing."""
    codes = sorted({location.code for location in listed.locations})
    m = provider_location_map.c
    listed_codes = literal(codes, ARRAY(Integer))
    async with sessions() as db, db.begin():
        await db.execute(
            select(func.pg_advisory_xact_lock(func.hashtextextended(literal(_LOCK_KEY), 0)))
        )
        added = await db.execute(
            update(provider_location_map)
            .where(
                m.provider_code == provider_code,
                m.location_id == func.any(listed_codes),
                ~m.supports.contains([BING_SERP]),
            )
            .values(supports=func.array_append(m.supports, BING_SERP))
            .returning(m.location_id)
        )
        marked = len(added.all())
        already: int = (
            await db.execute(
                select(func.count())
                .select_from(provider_location_map)
                .where(m.provider_code == provider_code, m.supports.contains([BING_SERP]))
            )
        ).scalar_one()
        if listed.skipped or len(codes) < already * _DEACTIVATE_FROM_SHARE:
            return BingSupportReport(marked=marked, unmarked=0, unmark_skipped=True)
        removed = await db.execute(
            update(provider_location_map)
            .where(
                m.provider_code == provider_code,
                m.supports.contains([BING_SERP]),
                m.location_id != func.all(listed_codes),
            )
            .values(supports=func.array_remove(m.supports, BING_SERP))
            .returning(m.location_id)
        )
    return BingSupportReport(marked=marked, unmarked=len(removed.all()), unmark_skipped=False)
```

`worker/assembly.sync_dataforseo_locations`: after the Google sync and its log line,

```python
    bing = await mark_bing_locations(sessions, await fetch_locations(client, BING_LOCATIONS_PATH))
    _log.info("bing locations marked", **asdict(bing))
```

and update its docstring: `DataForSEO's free Google location list into core.locations, then Bing's into the serp_bing mark.` The CLI (`worker/sync_locations.py`) calls this function without `--from-file`, so it does both; `--from-file` stays Google only (say so in its help text: `a saved answer of GET /v3/serp/google/locations ...; Bing's list is read only from DataForSEO`).

`api/registries.py`: `Surface = Literal["serp", "serp_bing", "ai_mode", "llm_scraper"]`.

- [ ] **Step 4: Run, expect pass; regenerate the API document; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/collectors/test_locations.py tests/worker/test_sync_locations.py -q
uv run pytest -n 0 --no-cov "$(grep -rln 'filter\[supports\]' tests | head -1)" -q
uv run python -m idraft.api.openapi > openapi/v1.json
uv run pytest -n 0 --no-cov tests/api/test_openapi.py -k committed -q
F="src/idraft/providers/dataforseo/locations.py src/idraft/collectors/locations.py src/idraft/worker/assembly.py src/idraft/worker/sync_locations.py src/idraft/api/registries.py tests/collectors/test_locations.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F openapi/v1.json && git add -u tests/api && git commit -m "Bing phase 2: mark the locations Bing has from its free location list"
```

---

### Task 13: The project default `settings.seo.default_search_engines`

**Files:**
- Modify: `backend/src/idraft/api/schemas/operations.py` (`SeoSettings`, `SeoSettingsPatch`), `backend/src/idraft/api/operations/settings.py`, `backend/src/idraft/api/main.py`
- Test: `backend/tests/api/operations/test_settings.py`

- [ ] **Step 1: Write the failing tests**

Append to `test_settings.py` (it has a settings URL helper and an owner caller; reuse them and `client_for`):

```python
async def test_the_search_engine_default_is_google_and_bing_needs_the_switch(
    client_for: AppFactory, migrated: PostgresServer, workspace: Workspace, project_id: uuid.UUID
) -> None:
    async with client_for(bing_enabled=False) as api:
        owner = await _owner(api, migrated, workspace)
        got = await api.get(_url(workspace, project_id), headers=owner.headers)
        assert got.json()["data"]["seo"]["default_search_engines"] == ["google"]
        refused = await api.patch(_url(workspace, project_id), json={"seo": {"default_search_engines": ["google", "bing"]}}, headers=owner.headers)
        assert refused.status_code == 422
        assert ("seo.default_search_engines", "search_engine_not_enabled") in errors(refused)
    async with client_for(bing_enabled=True) as api:
        owner = await _owner(api, migrated, workspace)
        both = await api.patch(_url(workspace, project_id), json={"seo": {"default_search_engines": ["bing", "google", "bing"]}}, headers=owner.headers)
        assert both.status_code == 200, both.text
        assert both.json()["data"]["seo"]["default_search_engines"] == ["google", "bing"]
        empty = await api.patch(_url(workspace, project_id), json={"seo": {"default_search_engines": []}}, headers=owner.headers)
        assert empty.status_code == 422
```

Name the fixtures and helpers after the ones the file already has (read its top), and `errors` from `tests.api.keywords.support`.

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/api/operations/test_settings.py -k search_engine -q
```

Expected: FAIL (`KeyError: 'default_search_engines'`).

- [ ] **Step 3: Write the code**

`api/schemas/operations.py`:

```python
def _engines_in_order(value: list[SearchEngine]) -> list[SearchEngine]:
    """Each search engine once, Google first."""
    return [engine for engine in ("google", "bing") if engine in value]


# At most 4 given (a repeat is tolerated and dropped); the stored list has at most 2.
SearchEngines = Annotated[
    list[SearchEngine], Field(min_length=1, max_length=4), AfterValidator(_engines_in_order)
]
```

`SeoSettings`: `default_search_engines: SearchEngines = Field(default_factory=lambda: ["google"], description="The search engines a new keyword is tracked on when the request names none.")`. `SeoSettingsPatch`: `default_search_engines: SearchEngines | None = None`, and add it to the `_not_null` validator's list. Import `SearchEngine` from `idraft.domain.search_engines`.

`api/operations/settings.py`: `SettingsService.__init__(self, *, sessions, bing_enabled: bool = False)`; in `update`, before the loop:

```python
            engines = None if body.seo is None else body.seo.default_search_engines
            if engines is not None and "bing" in engines and not self._bing_enabled:
                raise invalid_fields(
                    [
                        FieldError(
                            "seo.default_search_engines",
                            "search_engine_not_enabled",
                            "Bing tracking is not turned on.",
                        )
                    ]
                )
```

Import `FieldError` and `invalid_fields` from `idraft.api.problems`. `api/main.py`: `project_settings=SettingsService(sessions=sessions, bing_enabled=settings.bing_enabled)`.

- [ ] **Step 4: Run, expect pass; regenerate; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/api/operations/test_settings.py -q
uv run python -m idraft.api.openapi > openapi/v1.json && uv run pytest -n 0 --no-cov tests/api/test_openapi.py -k committed -q
F="src/idraft/api/schemas/operations.py src/idraft/api/operations/settings.py src/idraft/api/main.py tests/api/operations/test_settings.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F openapi/v1.json && git commit -m "Bing phase 2: project default search engines, Bing only when switched on"
```

---

### Task 14: Create and bulk create accept Bing

Rules: `search_engine` given is that engine; left out, the project's `seo.default_search_engines`, a row per engine (as `device: both` makes two rows). A Bing row needs the switch, a location marked `serp_bing` and a language in `BING_LANGUAGES`; otherwise the whole item is refused (single create: `422`; bulk create: `rejected` with the code). Each engine row counts against the limit.

**Files:**
- Modify: `backend/src/idraft/api/schemas/keywords.py`, `backend/src/idraft/api/keywords/service.py`, `backend/src/idraft/api/keywords/repository.py`, `backend/src/idraft/api/main.py`
- Modify: `backend/tests/api/keywords/support.py` (helper `mark_bing`)
- Create: `backend/tests/api/keywords/test_tracked_keywords_bing.py`

- [ ] **Step 1: The helper**

Append to `tests/api/keywords/support.py`:

```python
async def mark_bing(pg: PostgresServer, *location_ids: int) -> None:
    """These locations as the Bing location pass leaves them: in the map, with `serp_bing`."""
    for location_id in location_ids:
        await execute(
            pg,
            "INSERT INTO core.provider_location_map (provider_code, location_id, provider_value, supports) "
            "VALUES ('dataforseo', $1, $1::text, ARRAY['serp','serp_bing']) "
            "ON CONFLICT (provider_code, location_id) DO UPDATE SET supports = ARRAY['serp','serp_bing']",
            location_id,
        )
```

- [ ] **Step 2: Write the failing tests**

Create `tests/api/keywords/test_tracked_keywords_bing.py`. Every test builds its own app with `client_for` (as `tests/api/internal_links/test_crawls.py:494` does) and its own workspace, so the switch can differ per test.

```python
"""Tracking keywords on Bing (Bing design, phase 2)."""

from __future__ import annotations

import uuid

import httpx

from idraft.api.resources import Resources
from tests.api.auth.support import Workspace, execute, fetchrow, make_workspace
from tests.api.conftest import AppFactory
from tests.api.entities.support import Caller, member, problem
from tests.api.keywords.support import (
    LOCATION,
    OTHER_LOCATION,
    errors,
    keyword_project,
    mark_bing,
    project_url,
    track,
    tracked_id,
)
from tests.conftest import PostgresServer


async def _owner(api: httpx.AsyncClient, pg: PostgresServer) -> tuple[Workspace, uuid.UUID, Caller]:
    resources: Resources = api._transport.app.state.resources  # type: ignore[attr-defined]
    workspace = await make_workspace(pg)
    owner = await member(resources, pg, workspace, "owner")
    return workspace, await keyword_project(pg, workspace), owner


async def test_bing_is_refused_while_switched_off(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=False) as api:
        workspace, project, owner = await _owner(api, migrated)
        refused = await track(api, workspace, project, owner, "managed soc", search_engine="bing")
        default = await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )

    assert problem(refused) == (422, "validation_failed")
    assert errors(refused) == [("search_engine", "search_engine_not_enabled")]
    assert default.status_code == 422


async def test_switching_bing_off_keeps_a_bing_default_from_blocking_google(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )
    async with client_for(bing_enabled=False) as api:
        resources: Resources = api._transport.app.state.resources  # type: ignore[attr-defined]
        owner = await member(resources, migrated, workspace, "owner")
        made = await track(api, workspace, project, owner, "managed soc")

    assert made.status_code == 201, made.text
    assert [row["search_engine"] for row in made.json()["data"]] == ["google"]


async def test_a_keyword_on_both_engines_is_two_rows_and_counts_twice(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await api.patch(
            project_url(workspace, project, "settings"),
            json={"seo": {"default_search_engines": ["google", "bing"]}},
            headers=owner.headers,
        )
        made = await track(api, workspace, project, owner, "managed soc", device="both")
        quota = await api.get(
            f"/api/v1/workspaces/{workspace.id}/tracked-keyword-quota", headers=owner.headers
        )

    assert made.status_code == 201, made.text
    assert sorted((r["search_engine"], r["device"]) for r in made.json()["data"]) == [
        ("bing", "desktop"), ("bing", "mobile"), ("google", "desktop"), ("google", "mobile"),
    ]
    assert quota.json()["data"]["used"] == 4


async def test_the_quota_counts_each_engine_row(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        await execute(
            migrated,
            "INSERT INTO core.workspace_quotas (workspace_id, max_tracked_keywords) VALUES ($1, 1)",
            workspace.id,
        )
        await tracked_id(api, workspace, project, owner, "crm", search_engine="google")
        over = await track(api, workspace, project, owner, "crm", search_engine="bing")

    assert problem(over) == (422, "quota_exceeded")
    assert (over.json()["limit"], over.json()["used"], over.json()["requested"]) == (1, 1, 1)


async def test_bing_is_refused_where_bing_has_no_location_or_language(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    await execute(
        migrated,
        "DELETE FROM core.provider_location_map WHERE provider_code = 'dataforseo' AND location_id = $1",
        OTHER_LOCATION,
    )
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        place = await track(
            api, workspace, project, owner, "soc", search_engine="bing", location_id=OTHER_LOCATION
        )
        language = await track(
            api, workspace, project, owner, "soc", search_engine="bing", language_code="pt"
        )
        bulk = await api.post(
            project_url(workspace, project, "tracked-keywords", "bulk-create"),
            json={
                "items": [
                    {"keyword": "soc one", "search_engine": "bing"},
                    {"keyword": "soc two", "search_engine": "bing", "language_code": "zh"},
                ]
            },
            headers=owner.headers,
        )

    assert errors(place) == [("location_id", "location_not_on_bing")]
    assert errors(language) == [("language_code", "language_not_on_bing")]
    data = bulk.json()["data"]
    assert len(data["created"]) == 1
    assert [(r["index"], r["code"]) for r in data["rejected"]] == [(1, "language_not_on_bing")]


async def test_a_bing_keywords_events_are_listed_when_it_is_named(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    """Made through the API, a Bing keyword's rank events are listed by its id with no search
    engine filter (phase 1 locked the same for a row written by SQL)."""
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        bing_id = await tracked_id(api, workspace, project, owner, "managed soc", search_engine="bing")
        entity = await fetchrow(
            migrated,
            "INSERT INTO core.entities (workspace_id, name, kind) VALUES ($1, 'Own', 'brand') RETURNING id",
            workspace.id,
        )
        event = await fetchrow(
            migrated,
            "INSERT INTO seo.rank_events (occurred_at, workspace_id, project_id, tracked_keyword_id, "
            "entity_id, event_type, from_rank, to_rank, serp_snapshot_id) "
            "VALUES (now(), $1, $2, $3, $4, 'rank_drop', 3, 20, 1) RETURNING id",
            workspace.id,
            project,
            uuid.UUID(bing_id),
            entity["id"],
        )
        listed = await api.get(
            project_url(workspace, project, "seo", "rank-events"),
            params={"filter[tracked_keyword_id]": bing_id},
            headers=owner.headers,
        )

    assert [e["rank_event_id"] for e in listed.json()["data"]] == [str(event["id"])]
```

The `core.entities` insert follows the columns `tests/collectors/rank_support._entity` writes (read it; add any NOT NULL column it sets). The `quota_exceeded` body shape is the one `test_the_quota_refuses_with_its_numbers` reads (`body["limit"]` at the top level).

- [ ] **Step 3: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/api/keywords/test_tracked_keywords_bing.py -q
```

Expected: FAIL (`search_engine` accepts only `google`).

- [ ] **Step 4: Write the code**

`api/schemas/keywords.py`, `TrackedKeywordCreate`:

```python
    search_engine: SearchEngine | None = Field(
        default=None,
        description="Left out: the project's `seo.default_search_engines`, one row each. `bing` "
        "needs Bing tracking turned on, a location Bing has (`filter[supports]=serp_bing`) and "
        "a language Bing has.",
    )
```

Change the route description of `create_tracked_keyword` in `routes.py` to `summary="Track a keyword (a row per device and search engine)"` and add to its description: `A Bing row is 422 search_engine_not_enabled, location_not_on_bing or language_not_on_bing where Bing cannot be checked.`

`api/keywords/repository.py`:

```python
async def bing_locations(db: AsyncSession, location_ids: Collection[int]) -> set[int]:
    """The locations among these that Bing's SERP list has (`serp_bing`, set by the location
    sync)."""
    m = provider_location_map.c
    rows = await db.execute(
        select(m.location_id).where(
            m.provider_code == "dataforseo",
            _among_ints(m.location_id, location_ids),
            m.supports.contains(["serp_bing"]),
        )
    )
    return {row.location_id for row in rows}
```

`api/keywords/service.py`:

1. `_References` gains `bing_locations: frozenset[int]`; `_references` fills it with `await repository.bing_locations(db, {...same location ids...})`.
2. `_Plan` gains `engines: tuple[str, ...]`; `rows()` loops `for engine in self.engines for device in self.devices` and writes `search_engine=engine`.
3. `_check(item, defaults, refs, *, bing_enabled: bool)`. An explicit `bing` needs the switch; a project default is read through the switch, so turning Bing off never blocks a plain Google create:

```python
    allowed = collected(bing_enabled)
    if item.search_engine is not None:
        engines: tuple[str, ...] = (item.search_engine,)
    else:
        engines = tuple(e for e in defaults.seo.default_search_engines if e in allowed) or ("google",)
    if "bing" in engines:
        if not bing_enabled:
            found.append(
                FieldError("search_engine", "search_engine_not_enabled", "Bing tracking is not turned on.")
            )
        else:
            if location_id is not None and location_id in refs.locations and location_id not in refs.bing_locations:
                found.append(
                    FieldError("location_id", "location_not_on_bing", "Bing has no results for this location.")
                )
            if language_code is not None and language_code not in BING_LANGUAGES:
                found.append(
                    FieldError("language_code", "language_not_on_bing", "Bing does not search in this language.")
                )
```

placed after the language check, and `engines=engines` in the returned `_Plan`. Import `BING_LANGUAGES` from `idraft.providers.dataforseo.serp` and `collected` from `idraft.domain.search_engines`.
4. `KeywordService.__init__(self, *, sessions, bing_enabled: bool = False)`; `create` and `bulk_create` pass `bing_enabled=self._bing_enabled` to `_check`. Docstring of `create`: `One row per device and search engine.`

`api/main.py`: `keywords=KeywordService(sessions=sessions, bing_enabled=settings.bing_enabled)`.

- [ ] **Step 5: Run, expect pass, plus the Google create tests; regenerate; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/api/keywords/test_tracked_keywords_bing.py tests/api/keywords/test_tracked_keywords.py tests/api/ranks/test_rank_routes.py -q
uv run python -m idraft.api.openapi > openapi/v1.json && uv run pytest -n 0 --no-cov tests/api/test_openapi.py -k committed -q
F="src/idraft/api/schemas/keywords.py src/idraft/api/keywords/service.py src/idraft/api/keywords/repository.py src/idraft/api/keywords/routes.py src/idraft/api/main.py tests/api/keywords/support.py tests/api/keywords/test_tracked_keywords_bing.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F openapi/v1.json && git commit -m "Bing phase 2: create and bulk create track keywords on Bing where Bing can check them"
```

---

### Task 15: Check now takes Bing keywords

**Files:**
- Modify: `backend/src/idraft/api/operations/runs_repository.py` (`active_tracked_ids`, `manual_serp_checks_since`), `backend/src/idraft/api/operations/runs.py`, `backend/src/idraft/api/main.py`
- Test: `backend/tests/api/operations/test_check_now.py`

- [ ] **Step 1: Write the failing test**

Append to `test_check_now.py` (its helpers `_check`, `_runs`, `_tasks`, `_limit`, `LIVE` are at the top of the file). The existing `test_a_keyword_the_project_does_not_collect_is_refused` (around line 144) keeps refusing a Bing row with the default app, where the switch is off: it is the lock for "off".

```python
from tests.api.conftest import AppFactory
from tests.api.keywords.support import LOCATION, mark_bing

BING_LIVE = "serp/bing/organic/live"


async def test_a_bing_keyword_is_checked_now_only_when_bing_is_switched_on(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        resources: Resources = api._transport.app.state.resources  # type: ignore[attr-defined]
        workspace, project, owner = await _owner(resources, migrated)
        bing = await tracked_id(api, workspace, project, owner, "recruiting", search_engine="bing")
        accepted = await _check(api, workspace, project, owner, {"tracked_keyword_ids": [bing]})
    async with client_for(bing_enabled=False) as api:
        resources = api._transport.app.state.resources  # type: ignore[attr-defined]
        owner = await member(resources, migrated, workspace, "owner")
        refused = await _check(api, workspace, project, owner, {"tracked_keyword_ids": [bing]})

    assert accepted.status_code == 202, accepted.text
    (run,) = await _runs(migrated, project)
    assert json.loads(run["config_snapshot"])["selector"]["tracked_keyword_ids"] == [bing]
    assert problem(refused) == (422, "validation_failed")
    assert errors(refused) == [("tracked_keyword_ids", "keyword_unknown")]


async def test_a_live_bing_check_counts_in_the_months_manual_checks(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _owner(resources, migrated)
    crm = await tracked_id(api, workspace, project, owner, "crm")
    await _limit(migrated, workspace, 1)
    await _tasks(migrated, workspace, project, endpoint=BING_LIVE, statuses=("ingested",))

    over = await _check(api, workspace, project, owner, {"tracked_keyword_ids": [crm]})

    assert problem(over) == (422, "quota_exceeded")
```

Read the refused-keywords test's name in the file and use it in the sentence above when you write the report.

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/api/operations/test_check_now.py -k bing -q
```

Expected: FAIL: the first test gets 422 where it wants 202 (the Bing keyword is not collected), the second gets 202 (a Bing live task is not counted).

- [ ] **Step 3: Write the code**

`runs_repository.active_tracked_ids(db, workspace_id, project_id, tracked_ids, engines: Collection[str] = ("google",))`: `t.search_engine.in_(list(engines))` in place of `== "google"`; docstring `on a search engine collection takes`. `manual_serp_checks_since`: `or_(t.provider_endpoint.in_(sorted(SERP_LIVE_ENDPOINTS)), named)`. `RunService.__init__(..., bing_enabled: bool = False)` keeps `self._engines = collected(bing_enabled)` and passes it at `runs.py:347`. `api/main.py`: `runs=RunService(sessions=sessions, pauses=RedisPauses(redis), bing_enabled=settings.bing_enabled)`.

- [ ] **Step 4: Run, expect pass; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/api/operations/test_check_now.py -q
F="src/idraft/api/operations/runs_repository.py src/idraft/api/operations/runs.py src/idraft/api/main.py tests/api/operations/test_check_now.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
git add $F && git commit -m "Bing phase 2: Check now takes Bing keywords when switched on"
```

---

### Task 16: Bulk "track on another search engine"

`POST /api/v1/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords/bulk-track-on`, in the style of `bulk-update`, `bulk-archive`, `bulk-delete`. Body: `Selection` (`ids` or `filter`) plus `search_engine` and `dry_run` (the `dry_run` name follows `api/schemas/fp_pages.py:183`). For each chosen live, active row on another engine it adds a row on `search_engine` with the same keyword, location, language, device, operating system, depth profile, schedule, frequency, target URL, intent (and its source), funnel stage, priority and business value, and copies its groups and terms. A target identity the project already tracks (live or archived) is skipped and counted; a deleted one comes back with its own settings and links (plan decision D3), without copied links. `dry_run: true` writes nothing and returns `would_add` with the quota's `limit` and `used`, for the web's confirm step. Over the quota, the real call is `422 quota_exceeded` and writes nothing.

**Files:**
- Modify: `backend/src/idraft/api/schemas/keywords.py`, `backend/src/idraft/api/keywords/routes.py`, `backend/src/idraft/api/keywords/service.py`, `backend/src/idraft/api/keywords/repository.py`
- Create: `backend/tests/api/keywords/test_bulk_track_on.py`

- [ ] **Step 1: Write the failing tests**

Create `tests/api/keywords/test_bulk_track_on.py`. It uses the `_owner(api, pg)` helper and imports of `test_tracked_keywords_bing.py` (Task 14; import `_owner` from there or copy it), plus `group`, `term`, `vocabulary` from `tests.api.keywords.support` (read their signatures there) and `fetch` from `tests.api.auth.support`.

```python
"""Tracking chosen keywords on another search engine too (Bing design 5.3)."""

URL_PARTS = ("tracked-keywords", "bulk-track-on")


async def _track_on(api: httpx.AsyncClient, workspace: Workspace, project: uuid.UUID, owner: Caller, **body: Any) -> httpx.Response:
    return await api.post(project_url(workspace, project, *URL_PARTS), json=body, headers=owner.headers)


async def test_a_dry_run_counts_what_would_be_added_and_writes_nothing(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        a = await tracked_id(api, workspace, project, owner, "soc one", search_engine="google")
        b = await tracked_id(api, workspace, project, owner, "soc two", search_engine="google")
        await tracked_id(api, workspace, project, owner, "soc two", search_engine="bing")
        response = await _track_on(api, workspace, project, owner, ids=[a, b], search_engine="bing", dry_run=True)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (data["matched"], data["would_add"], data["already_tracked"], data["added"], data["rejected"]) == (
        2, 1, 1, [], [],
    )
    assert data["used"] == 3
    rows = await fetch(migrated, "SELECT 1 FROM seo.tracked_keywords WHERE project_id = $1", project)
    assert len(rows) == 3


async def test_tracking_on_bing_copies_the_settings_groups_and_terms(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        group_id = await group(migrated, workspace, project, "SOC")
        term_id = await term(migrated, workspace, await vocabulary(migrated, workspace), "Core")
        source = await tracked_id(
            api, workspace, project, owner, "soc one",
            search_engine="google", device="mobile", os="ios", depth_profile="standard",
            target_url="https://example.com/soc", intent="commercial", priority=2,
            group_ids=[group_id], term_ids=[term_id],
        )
        response = await _track_on(api, workspace, project, owner, ids=[source], search_engine="bing")
        (added,) = response.json()["data"]["added"]
        got = await api.get(project_url(workspace, project, "tracked-keywords", added), headers=owner.headers)

    row = got.json()["data"]
    assert (row["search_engine"], row["device"], row["os"], row["depth_profile"], row["intent"], row["priority"]) == (
        "bing", "mobile", "ios", "standard", "commercial", 2,
    )
    assert row["target_url"]["url"] == "https://example.com/soc"
    assert [g["group_id"] for g in row["groups"]] == [group_id]
    assert [t["term_id"] for t in row["terms"]] == [term_id]


async def test_rows_bing_cannot_check_and_archived_rows_are_refused_one_by_one(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    await execute(
        migrated,
        "DELETE FROM core.provider_location_map WHERE provider_code = 'dataforseo' AND location_id = $1",
        OTHER_LOCATION,
    )
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        elsewhere = await tracked_id(api, workspace, project, owner, "soc one", search_engine="google", location_id=OTHER_LOCATION)
        portuguese = await tracked_id(api, workspace, project, owner, "soc two", search_engine="google", language_code="pt")
        archived = await tracked_id(api, workspace, project, owner, "soc three", search_engine="google")
        on_bing = await tracked_id(api, workspace, project, owner, "soc four", search_engine="bing")
        fine = await tracked_id(api, workspace, project, owner, "soc five", search_engine="google")
        await execute(migrated, "UPDATE seo.tracked_keywords SET is_active = false WHERE id = $1", uuid.UUID(archived))
        response = await _track_on(
            api, workspace, project, owner,
            ids=[elsewhere, portuguese, archived, on_bing, fine], search_engine="bing",
        )

    data = response.json()["data"]
    assert sorted((r["tracked_keyword_id"], r["code"]) for r in data["rejected"]) == sorted([
        (elsewhere, "location_not_on_bing"),
        (portuguese, "language_not_on_bing"),
        (archived, "archived"),
        (on_bing, "same_search_engine"),
    ])
    assert (data["matched"], data["would_add"], len(data["added"])) == (5, 1, 1)


async def test_over_the_quota_the_dry_run_answers_and_the_real_call_writes_nothing(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    await mark_bing(migrated, LOCATION)
    async with client_for(bing_enabled=True) as api:
        workspace, project, owner = await _owner(api, migrated)
        a = await tracked_id(api, workspace, project, owner, "soc one", search_engine="google")
        b = await tracked_id(api, workspace, project, owner, "soc two", search_engine="google")
        await execute(
            migrated,
            "INSERT INTO core.workspace_quotas (workspace_id, max_tracked_keywords) VALUES ($1, 3)",
            workspace.id,
        )
        dry = await _track_on(api, workspace, project, owner, ids=[a, b], search_engine="bing", dry_run=True)
        real = await _track_on(api, workspace, project, owner, ids=[a, b], search_engine="bing")

    assert (dry.json()["data"]["would_add"], dry.json()["data"]["limit"], dry.json()["data"]["used"]) == (2, 3, 2)
    assert problem(real) == (422, "quota_exceeded")
    rows = await fetch(migrated, "SELECT 1 FROM seo.tracked_keywords WHERE project_id = $1", project)
    assert len(rows) == 2


async def test_bing_is_refused_while_switched_off(
    client_for: AppFactory, migrated: PostgresServer
) -> None:
    async with client_for(bing_enabled=False) as api:
        workspace, project, owner = await _owner(api, migrated)
        a = await tracked_id(api, workspace, project, owner, "soc one")
        response = await _track_on(api, workspace, project, owner, ids=[a], search_engine="bing", dry_run=True)

    assert problem(response) == (422, "validation_failed")
    assert errors(response) == [("search_engine", "search_engine_not_enabled")]
```

The field names in `row` follow `TrackedKeywordDetail` (`api/schemas/keywords.py:473` to `:595`); read them and adjust `groups`, `terms` and `target_url` to the names there. Tracking `pt` on Google needs the project to allow that language; if `language_code="pt"` is refused on Google, use another two-letter code outside `BING_LANGUAGES` that Google takes (for example `sw`).

- [ ] **Step 2: Run, expect failure**

```bash
uv run pytest -n 0 --no-cov tests/api/keywords/test_bulk_track_on.py -q
```

Expected: FAIL with 404 or 405 on the route.

- [ ] **Step 3: Write the schemas**

In `api/schemas/keywords.py`:

```python
class TrackedKeywordBulkTrackOn(Selection):
    """Track the chosen keywords on another search engine too."""

    search_engine: SearchEngine
    dry_run: bool = Field(
        default=False, description="Count what would be added, with the quota; write nothing."
    )


class BulkTrackOnRejected(BaseModel):
    tracked_keyword_id: UUID
    code: Literal[
        "same_search_engine", "archived", "location_not_on_bing", "language_not_on_bing"
    ]


class BulkTrackOnResult(BaseModel):
    matched: int
    would_add: int = Field(description="Rows this request adds, or would add with `dry_run`.")
    added: list[UUID] = Field(description="The new rows; empty with `dry_run`.")
    already_tracked: int = Field(description="Chosen rows whose copy the project tracks already.")
    rejected: list[BulkTrackOnRejected]
    limit: int = Field(description="The workspace's tracked keyword limit.")
    used: int = Field(description="Tracked keywords in use before this request.")


class BulkTrackOnResponse(BaseModel):
    data: BulkTrackOnResult
```

- [ ] **Step 4: Write the repository read**

In `api/keywords/repository.py`:

```python
@dataclass(frozen=True, slots=True)
class TrackOnSource:
    tracked_keyword_id: UUID
    text: str
    search_engine: str
    location_id: int
    language_code: str
    device: str
    os: str | None
    depth_profile: str
    target_url_id: int | None
    intent: str
    intent_source: str | None
    funnel_stage: str
    priority: int
    business_value: Decimal | None
    frequency: str
    schedule_id: UUID | None
    is_active: bool
    # The project tracks this row's copy on the target search engine already (live or archived).
    taken: bool


async def track_on_sources(
    db: AsyncSession, workspace_id: UUID, ids: Sequence[UUID], engine: str
) -> list[TrackOnSource]:
    t, k = tracked_keywords.c, keywords.c
    twin = tracked_keywords.alias("twin")
    taken = exists().where(
        twin.c.workspace_id == t.workspace_id,
        twin.c.project_id == t.project_id,
        twin.c.keyword_id == t.keyword_id,
        twin.c.search_engine == engine,
        twin.c.location_id == t.location_id,
        twin.c.language_code == t.language_code,
        twin.c.device == t.device,
        twin.c.deleted_at.is_(None),
    )
    rows = await db.execute(
        select(
            t.id, k.text, t.search_engine, t.location_id, t.language_code, t.device, t.os,
            t.depth_profile, t.target_url_id, t.intent, t.intent_source, t.funnel_stage,
            t.priority, t.business_value, t.frequency, t.schedule_id, t.is_active,
            taken.label("taken"),
        )
        .select_from(tracked_keywords.join(keywords, and_(k.id == t.keyword_id, k.workspace_id == t.workspace_id)))
        .where(t.workspace_id == workspace_id, t.id.in_(list(ids)), t.deleted_at.is_(None))
        .order_by(t.id)
    )
    return [TrackOnSource(row.id, *row[1:]) for row in rows]
```

Check the column names against `db/tables.py` `tracked_keywords` (around line 760) before writing; `os` and `intent_source` may be named differently.

`copy_links(db, workspace_id, pairs: Sequence[tuple[UUID, UUID]])`: two statements, each with `unnest` of the source and new ids:

```python
_COPY_GROUPS = text(
    "INSERT INTO seo.keyword_group_members (group_id, tracked_keyword_id, project_id, workspace_id) "
    "SELECT m.group_id, pair.new_id, m.project_id, m.workspace_id "
    "FROM seo.keyword_group_members m "
    "JOIN unnest(CAST(:sources AS uuid[]), CAST(:targets AS uuid[])) AS pair(source_id, new_id) "
    "ON m.tracked_keyword_id = pair.source_id "
    "WHERE m.workspace_id = :workspace ON CONFLICT DO NOTHING"
)
_COPY_TERMS = text(
    "INSERT INTO seo.tracked_keyword_terms (tracked_keyword_id, term_id, workspace_id) "
    "SELECT pair.new_id, a.term_id, a.workspace_id FROM seo.tracked_keyword_terms a "
    "JOIN unnest(CAST(:sources AS uuid[]), CAST(:targets AS uuid[])) AS pair(source_id, new_id) "
    "ON a.tracked_keyword_id = pair.source_id "
    "WHERE a.workspace_id = :workspace ON CONFLICT DO NOTHING"
)
```

Read `db/tables.py:849` to `:890` for any other NOT NULL column without a default on these two tables (for example `assigned_by` has a server default; a `created_by` without one must be written as the caller's user id) and add it to the column lists.

- [ ] **Step 5: Write the service method**

In `KeywordService`:

```python
    async def bulk_track_on(
        self, access: WorkspaceAccess, project_id: UUID, body: TrackedKeywordBulkTrackOn, info: RequestInfo
    ) -> BulkTrackOnOutcome:
        """The chosen rows on another search engine too: same settings, groups and terms. A
        copy the project tracks already is skipped; a deleted one comes back with its own
        settings. With `dry_run` nothing is written."""
        engine = body.search_engine
        if engine == "bing" and not self._bing_enabled:
            raise invalid_fields([FieldError("search_engine", "search_engine_not_enabled", "Bing tracking is not turned on.")])
        now = datetime.now(UTC)
        async with self._transaction(access) as db:
            await self._defaults(db, access, project_id)
            ids = await self._subjects(db, access, project_id, body.ids, body.filter)
            sources = await repository.track_on_sources(db, access.workspace_id, ids, engine)
            bing_places = (
                await repository.bing_locations(db, {s.location_id for s in sources}) if engine == "bing" else set()
            )
            rejected: list[tuple[UUID, str]] = []
            wanted: list[repository.TrackOnSource] = []
            taken = 0
            for source in sources:
                code = _track_on_refusal(source, engine, bing_places)
                if code is not None:
                    rejected.append((source.tracked_keyword_id, code))
                elif source.taken:
                    taken += 1
                else:
                    wanted.append(source)
            limit, used = await writer.quota_usage(db, access.workspace_id)
            if body.dry_run:
                return BulkTrackOnOutcome(len(sources), len(wanted), [], taken, rejected, limit, used)
            created: list[tuple[repository.TrackOnSource, writer.Created]] = []
            for start in range(0, len(wanted), writer.WRITE_MAX):
                chunk = wanted[start : start + writer.WRITE_MAX]
                try:
                    result = await writer.write_tracked_keywords(
                        db, workspace_id=access.workspace_id, project_id=project_id,
                        items=[_copy_of(source, engine) for source in chunk],
                        source="manual", created_by=access.user_id, now=now,
                    )
                except writer.QuotaExceededError as error:
                    raise _quota(error.limit, error.used - len(created), error.requested + len(created)) from None
                except writer.ProjectGoneError:
                    raise NotFoundError from None
                created.extend((chunk[entry.index], entry) for entry in result.created)
            await repository.copy_links(
                db, access.workspace_id,
                [(source.tracked_keyword_id, entry.tracked_keyword_id) for source, entry in created if not entry.restored],
            )
            records = await repository.tracked_by_ids(db, access.workspace_id, [e.tracked_keyword_id for _, e in created])
            await self._audit_created(db, access, records, [e for _, e in created], info)
        return BulkTrackOnOutcome(len(sources), len(created), [e.tracked_keyword_id for _, e in created], taken, rejected, limit, used)
```

with, at module level:

```python
@dataclass(frozen=True, slots=True)
class BulkTrackOnOutcome:
    matched: int
    would_add: int
    added: list[UUID]
    already_tracked: int
    rejected: list[tuple[UUID, str]]
    limit: int
    used: int


def _track_on_refusal(source: repository.TrackOnSource, engine: str, bing_places: Collection[int]) -> str | None:
    """Why a chosen row cannot be copied to `engine`, or None."""
    if source.search_engine == engine:
        return "same_search_engine"
    if not source.is_active:
        return "archived"
    if engine == "bing" and source.location_id not in bing_places:
        return "location_not_on_bing"
    if engine == "bing" and source.language_code not in BING_LANGUAGES:
        return "language_not_on_bing"
    return None


def _copy_of(source: repository.TrackOnSource, engine: str) -> writer.NewTrackedKeyword:
    return writer.NewTrackedKeyword(
        text=source.text, location_id=source.location_id, language_code=source.language_code,
        device=cast(writer.Device, source.device), search_engine=engine, os=source.os,
        depth_profile=source.depth_profile, target_url_id=source.target_url_id,
        intent=source.intent, intent_source=source.intent_source, funnel_stage=source.funnel_stage,
        priority=source.priority, business_value=source.business_value,
        frequency=source.frequency, schedule_id=source.schedule_id,
    )
```

`_audit_created` writes one audit entry per row, as bulk create does; read it and keep its signature.

- [ ] **Step 6: Write the route**

In `routes.py`, after `bulk-delete`:

```python
@router.post(
    "/bulk-track-on",
    summary="Track the chosen keywords on another search engine too",
    description="Exactly one of `ids` and `filter`. Each chosen row gets a copy on "
    "`search_engine` with its location, language, device, depth profile, schedule, target URL, "
    "intent, groups and terms. A copy the project tracks already is counted in "
    "`already_tracked`; rows that cannot be copied are in `rejected` with their code. "
    "`dry_run` writes nothing and gives `would_add` with the quota's `limit` and `used`, for a "
    "confirm step. Each copy counts against the limit: over it, nothing is written "
    "(`422 quota_exceeded`).",
)
async def bulk_track_on(
    project_id: UUID,
    body: TrackedKeywordBulkTrackOn,
    access: WriteKeywords,
    keywords: Keywords,
    info: Info,
) -> BulkTrackOnResponse:
    outcome = await keywords.bulk_track_on(access, project_id, body, info)
    return BulkTrackOnResponse(
        data=BulkTrackOnResult(
            matched=outcome.matched,
            would_add=outcome.would_add,
            added=outcome.added,
            already_tracked=outcome.already_tracked,
            rejected=[
                BulkTrackOnRejected(tracked_keyword_id=tracked_id, code=code)
                for tracked_id, code in outcome.rejected
            ],
            limit=outcome.limit,
            used=outcome.used,
        )
    )
```

The route must be declared before `/{tracked_keyword_id}` routes, as the other bulk routes are.

- [ ] **Step 7: Run, expect pass; regenerate; checks; commit**

```bash
uv run pytest -n 0 --no-cov tests/api/keywords/test_bulk_track_on.py tests/api/keywords/test_bulk_changes.py -q
uv run python -m idraft.api.openapi > openapi/v1.json && uv run pytest -n 0 --no-cov tests/api/test_openapi.py -k committed -q
F="src/idraft/api/schemas/keywords.py src/idraft/api/keywords/routes.py src/idraft/api/keywords/service.py src/idraft/api/keywords/repository.py tests/api/keywords/test_bulk_track_on.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F openapi/v1.json && git commit -m "Bing phase 2: bulk-track-on copies tracked keywords to another search engine"
```

---

### Task 17: Bing end to end, with a 40102 on the way

One test that runs the real worker parts against a fake DataForSEO: a Bing keyword is checked, its first standard task answers 40102, the second answers results, and the state ranks the site. This is the heaviest test of the plan: run it once, alone.

**Files:**
- Test: `backend/tests/worker/test_rank_end_to_end.py`

- [ ] **Step 1: Write the test**

Add a `FakeBingSerp(FakeSerp)` that answers the Bing paths (`/v3/serp/bing/organic/task_post`, `.../tasks_ready`, `.../task_get/advanced/{id}`) the way `FakeDataForSeo` answers Google's (read `tests/worker/test_dataforseo_end_to_end.py` for how `BASE` is used, and make the base a constructor argument rather than copying the class), and answers the first `no_results_first` `task_get` calls overall (a retry is a new provider task, so the count is across tasks) with `task_answer(status_code=40102, message="No Search Results.", data=posted.task)` and later ones with `_answer(...)`. Read `eventually` in `tests/worker/conftest.py` for whether `done` is a coroutine function or a plain one, and write `ranked` to match. In the test:

```python
async def test_a_bing_keyword_is_checked_again_after_no_search_results_and_paid_per_try(
    settings: Settings, migrated: PostgresServer, monkeypatch: pytest.MonkeyPatch, ...
) -> None:
    monkeypatch.setitem(
        retries._BACKOFF,
        K.NO_SEARCH_RESULTS,
        replace(retries._BACKOFF[K.NO_SEARCH_RESULTS], first=timedelta(seconds=1), cap=timedelta(seconds=1)),
    )
    world = await make_world(migrated)
    keyword = await track(migrated, world.project, engine="bing")
    api = FakeBingSerp(no_results_first=1)
    async def ranked() -> bool:
        row = await fetchrow(migrated, "SELECT current_rank FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1", keyword)
        return row is not None and row["current_rank"] == 3

    await _run_until(settings.model_copy(update={"bing_enabled": True}), api, done=ranked)

    state = await fetchrow(migrated, "SELECT current_rank FROM seo.tracked_keyword_state WHERE tracked_keyword_id = $1", keyword)
    assert state["current_rank"] == 3
    task = await fetchrow(migrated, "SELECT attempts, cost_usd FROM ops.collection_tasks WHERE subject_id LIKE $1", f"{keyword}:%")
    assert task["attempts"] == 2
    events = await fetch(migrated, "SELECT cost_usd FROM ops.provider_cost_events WHERE endpoint = 'serp/bing/organic'")
    assert len(events) == 2
```

`_parts` must build `SeoRankWorkload(bing_enabled=True)` for this test; give `_parts` a `bing_enabled` parameter. The posted body must hold no `load_async_ai_overview`, `group_organic_results` or `resolve_poisoned_results`: assert it on `api.tasks`.

- [ ] **Step 2: Run it once**

```bash
uv run pytest -n 0 --no-cov tests/worker/test_rank_end_to_end.py -k bing -q
```

Expected: PASS (all code exists by now; this proves the parts together). If it fails, the failure names the part to fix; fix it in the task that owns that part, as a follow-up commit there.

- [ ] **Step 3: Checks and commit**

```bash
F="tests/worker/test_rank_end_to_end.py tests/worker/test_dataforseo_end_to_end.py"
uv run ruff format $F && uv run ruff check $F && uv run mypy $F
git add $F && git commit -m "Bing phase 2: end to end, a Bing check retried after No Search Results"
```

---

### Task 18: Regenerate the web client (its own commit)

- [ ] **Step 1: Install and generate**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2
pnpm install --frozen-lockfile
cd apps/web && pnpm gen:api && pnpm typecheck
```

- [ ] **Step 2: Fix only what typecheck needs**

Expected changes: `default_search_engines` is a required member of the settings response type, so the mocks that build `seo` settings (`src/test/api-shapes.ts`, `src/mocks/keywords-state.ts`, `src/mocks/keywords-codec.ts` and their tests, as `grep -rln "default_device" src` lists) gain `default_search_engines: ['google']`. `search_engine` on create becomes optional, which breaks nothing. Change nothing else in `apps/web`; no visible wording (phase 3).

```bash
pnpm typecheck && pnpm lint && pnpm test -- --run src/mocks src/test
```

Expected: PASS. Run vitest on those folders only, one worker (`--maxWorkers=1` if the script does not set it).

- [ ] **Step 3: Commit**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2
git add apps/web/src && git commit -m "Web: regenerate the API client for Bing phase 2"
```

---

### Task 19: Final checks and clean-up

- [ ] **Step 1: Every touched file, serially**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2/backend
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
SRC=$(git diff --name-only df306db6 -- 'src/*.py' | sed 's#^backend/##')
TESTS=$(git diff --name-only df306db6 -- 'tests/*.py' | sed 's#^backend/##')
uv run ruff check $SRC $TESTS && uv run ruff format --check $SRC $TESTS && uv run mypy $SRC $TESTS && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $SRC $TESTS ../docs/glossary/terms.md ../docs/glossary/final-list.md ../docs/superpowers/plans/2026-12-05-bing-phase-2-rank-collection.md
uv run pytest -n 0 --no-cov $TESTS tests/api/test_openapi.py tests/db/test_migrations.py tests/providers/dataforseo/test_serp_parse.py tests/collectors/test_seo_rank_health.py -q
git status --short
```

(`git diff --name-only` prints paths from the repository root; the `sed` makes them relative to `backend/`.)

Expected: all clean, the grep prints nothing, all tests PASS, `git status` prints nothing.

- [ ] **Step 2: Clean up what can be rebuilt**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase2
rm -rf backend/.venv node_modules apps/web/node_modules
```

Do not remove the worktree; the caller decides.

- [ ] **Step 3: Report**

The commits (18 expected: Tasks 1 to 18; none for 0 and 19), which tests failed first and then passed, the lock tests that passed before and after (Task 2), the checks run, whether Docker was up, and the owner decisions below.

---

## Every touched module and its change

| Module | Change | Task |
|---|---|---|
| `docs/glossary/terms.md`, `final-list.md` | P6 and A2 name Bing and search engines; final list rows; change log | 1 |
| `alerts/evaluate.py` | Comment: `_ENGINE_SUFFIX` follows the `search_engine` CHECK | 2 |
| `config/settings.py` | `bing_enabled = False` (`BING_ENABLED`) | 3 |
| `domain/search_engines.py` (new) | `SearchEngine`, `collected()` | 3 |
| `domain/retries.py` | `NO_SEARCH_RESULTS`: 3 tries, 15 and 30 minutes apart, then `failed` | 4 |
| `providers/dataforseo/serp.py` | Bing endpoints and paths, `bing_task_body`, `bing_live_body`, `BING_LANGUAGES`, `SERP_LIVE_ENDPOINTS`, `engine_of` | 5 |
| `providers/dataforseo/provider.py` | Bing in `ENDPOINTS` and the live table; Bing 40102 fetch is `failed` | 6 |
| `collectors/fetching.py` | `NO_SEARCH_RESULTS` is sent again like a provider-side failure | 7 |
| `providers/dataforseo/serp_parse.py` | `engine="bing"`: organic only, other blocks by type, no AI Overview; `BING_READS_PATHS`; `NormalizedSerp.engine` | 8 |
| `db/migrations/versions/0060_bing_serp_prices.py` (new) | Three `serp/bing/organic` page prices | 9 |
| `collectors/seo_rank.py` | Engine per subject, endpoint per engine, estimate per engine, switch on selection and the new-keyword tick, live endpoints in `_checked_today_elsewhere` | 10 |
| `worker/assembly.py` | Switch into the workload and the tick; Bing location pass in the weekly sync | 10, 12 |
| `collectors/seo_rank_ingest.py` | Parser by endpoint; live set; empty Bing answer inconclusive; null AI Overview state on Bing | 11 |
| `collectors/seo_rank_rows.py` | Snapshot `ai_overview_state` null on Bing | 11 |
| `collectors/live.py` | Bing live cap of 2 tries | 11 |
| `providers/dataforseo/locations.py` | Bing list path; `fetch_locations(path)` | 12 |
| `collectors/locations.py` | `mark_bing_locations`, `BING_SERP` | 12 |
| `worker/sync_locations.py` | Help text: Bing read from DataForSEO only | 12 |
| `api/registries.py` | `Surface` gains `serp_bing` | 12 |
| `api/schemas/operations.py`, `api/operations/settings.py` | `seo.default_search_engines`, Bing refused while off | 13 |
| `api/schemas/keywords.py` | Create takes `search_engine` google or bing or none; bulk-track-on schemas | 14, 16 |
| `api/keywords/service.py`, `repository.py`, `routes.py` | Engine checks on create; `bing_locations`; `bulk_track_on`, `track_on_sources`, `copy_links` | 14, 16 |
| `api/operations/runs_repository.py`, `runs.py` | Check now selects collected engines; live Bing counts in the SERP check limit | 15 |
| `api/main.py` | Switch into `KeywordService`, `SettingsService`, `RunService` | 13, 14, 15 |
| `backend/openapi/v1.json` | Regenerated | 12, 13, 14, 16 |
| `apps/web/src/lib/api/schema.ts`, web mocks if typecheck needs | `pnpm gen:api` | 18 |
| Not changed | `ledger.py` (already one cost event per accepted submission), `seo_rank_health.py`, `ranks/state.py`, `ai_overview_ingest.py` (filters on `has_ai_overview`), `keywords/writer.py` (quota counts rows), every partitioned table | |

Migrations: one, `0060_bing_serp_prices`: three INSERTs guarded by `WHERE NOT EXISTS`, a DELETE on downgrade. No DDL, no partitioned table, no `supports` change (the location pass writes data, not schema).

## How the owner turns Bing on

1. Phase 2 is merged to `develop` and released by `infra/ship.sh` with the switch off. Nothing accepts or collects Bing.
2. The weekly location sync (or `python -m idraft.worker.sync_locations` run by the ops session) has marked the Bing locations; `GET /api/v1/locations?filter[supports]=serp_bing` lists them.
3. The owner gets the per-keyword quote (cost table below), with the measured 40102 rate from the first Bing runs on a test project if the owner wants one first.
4. The ops session sets `BING_ENABLED=true` in the environment of both the API and the worker and restarts both, through its own runbook. Agents in this repository never change the server by hand (AGENTS.md rule 6).
5. Turning it off is the same setting back to false: an explicit `bing` on create, track-on, Check now and a new Bing project default are refused again; a stored default that names Bing is read as its Google part, so plain creates keep working; the worker plans no Bing check; existing Bing rows stay and go stale after 36 hours.

## Notes for phase 3 (web)

- The only reader of `GET {P}/seo/rank-events` in `apps/web` is `rankEventsQuery` in `features/rankings/keyword-detail/detail-queries.ts`, and it always passes `filter[tracked_keyword_id]`, which lists that keyword's events whatever its engine. No screen has to pass `filter[search_engine]` there until a project-wide events list exists.
- Preview parity (AGENTS.md): phase 3 builds the preview pages with the app. Nothing for the preview in phase 2.
- The add form disables Bing for a location with `filter[supports]=serp_bing` and for a language outside the 44 Bing codes; the backend refuses both anyway.
- `bulk-track-on` with `dry_run: true` feeds the confirm dialog: `would_add` against `limit - used`.
- The web cost model (`features/costs/cost-model.ts`, `add-plan.ts`) prices a check from the price book by endpoint; it needs `serp/bing/organic` beside `serp/google/organic`.

## Owner decisions needed

1. **Retry spacing for Bing 40102.** Plan: 3 tries, 15 then 30 minutes apart (with up to 20 percent jitter). Longer waits might clear more 40102s but delay the day's reading; shorter waits cost the same. Recommended: keep 15 and 30 minutes, and revisit with the measured rate.
2. **`pt` and `zh` on Bing.** Bing has only `pt-BR`, `pt-PT`, `zh-CN`, `zh-TW`; tracked keywords hold two-letter codes. Plan: refuse Bing for them (`language_not_on_bing`). The other choice maps `pt` to `pt-BR` and `zh` to `zh-CN`, which may not match the market. Recommended: refuse now; decide a mapping per project if a customer asks.
3. **An item asking both engines where Bing cannot check.** Plan: the whole item is refused with the Bing code, Google included, so the person sees why. The other choice tracks Google and reports Bing as refused. Recommended: refuse the whole item; the phase 3 form never sends it.
4. **A Bing answer with status 20000 and no organic result.** Plan: kept as inconclusive (`bing_no_results`), never "not ranked"; the next check decides. Recommended as planned: phase 0 never saw a real empty Bing page for a tracked keyword, and 40102 shows Bing returns empty answers it should not.
5. **What "Also track on Bing" copies beyond the brief's list.** Plan: also priority, funnel stage, business value, frequency and operating system (cheap and expected), not competitor overrides (Brands may differ per engine), and archived rows are refused (`archived`). Recommended as planned.
6. **Residual failures.** With the observed standard-queue rate of 67 percent (4 of 6), about 30 percent of Bing checks still fail after 3 tries (0.67 cubed), so those keywords show a failed check that day. The owner should see this beside the cost quote; if the rate holds after DataForSEO support answers, the choice is more tries (more cost) or the live endpoint (no 40102 seen on 10 of 12 live calls, but live answers are diagnostics only today).
7. **Confirmation checks.** A drop on Bing triggers up to 2 confirmation checks, as on Google; each can itself retry a 40102, so the worst case for one keyword on a drop day is 9 submissions. Recommended: accept; it is rare and capped.

## Left out on purpose

- Bing SERP features and the Copilot answer: kept by type (`other:<type>`, `related_searches`), not read; `copilot_answer` is not added to `seo.serp_feature_types` (phase after a real capture).
- Bing search volume, the `dataforseo_bing_ads` source and its CHECK change (phase 4).
- Imports keep writing `google`; no engine default on imports.
- Competitor overrides are not copied by `bulk-track-on`.
- No Bing value in `core.provider_location_map.provider_value` (codes equal Google's, phase 0).
- `--from-file` of the location CLI stays Google only.
- No retry on a live Bing 40102: a live answer is a diagnostic, kept and costed, as on Google.
- The run snapshot's `adapter` label is not renamed.
- No web UI, no visible wording, no preview change (phase 3). Glossary M12 waits for phase 4; "Bing Copilot answer" waits for the Copilot phase.
- No full test suite, no `check.sh`, no build, no push, no merge, no release.

## Cost when switched on

Prices from the price book rows of Task 9 (a page is 10 results). Every profile checks depth 100, so 10 pages a try. A 40102 is charged; this plan assumes it is charged as a full try at the requested depth (phase 0 only measured depth 10, at 0.0006 USD, one page). Expected tries with a failure rate `p` and at most 3 tries: `1 + p + p^2`.

| Check | Per try | p = 0 | p = 0.167 (live, 2 of 12) | p = 0.667 (standard, 4 of 6) | All 3 tries fail |
|---|---|---|---|---|---|
| Bing, standard queue, depth 100 | 10 x 0.0006 = 0.006 USD | 0.006 | 0.0072 | 0.0127 | 0.018 |
| Bing, priority queue, depth 100 | 10 x 0.0012 = 0.012 USD | 0.012 | 0.0143 | 0.0253 | 0.036 |
| Bing, live (Check now with live), depth 100 | 10 x 0.002 = 0.02 USD | 0.02 | no retry | no retry | 0.02 |
| Google, standard queue, depth 100 (for comparison) | 10 pages + AI Overview + resolving pass = 0.0072 USD | 0.0072 | | | |

Per keyword per month on a daily standard schedule (30 checks): Bing 0.18 USD with no failures, about 0.22 USD at the live rate, about 0.38 USD at the observed standard rate, 0.54 USD if every try failed; Google 0.216 USD. The run estimate (`seo_rank.estimate`) prices one try per check, like Google, so a run with many 40102s spends more than its estimate; the budget's spent column (cost events) shows the real amount.

## Checks to run at the end

From `backend/` in the worktree, with the two Docker variables exported:

1. `uv run ruff check` on every source and test file the branch changed since `df306db6` (Task 19 lists them).
2. `uv run ruff format --check` on the same files.
3. `uv run mypy` on the same files.
4. `uv run lint-imports`.
5. `grep -nP '[\x{2013}\x{2014}]'` on the same files, the two glossary files and this plan: prints nothing.
6. `uv run pytest -n 0 --no-cov` on every changed test file, `tests/api/test_openapi.py`, `tests/db/test_migrations.py`, `tests/providers/dataforseo/test_serp_parse.py` and `tests/collectors/test_seo_rank_health.py`.
7. `uv run pytest -n 0 --no-cov tests/worker/test_rank_end_to_end.py -k bing` once (Task 17).
8. From `apps/web`: `pnpm typecheck`, `pnpm lint`, and vitest on `src/mocks` and `src/test` only, once, after `pnpm gen:api`.
