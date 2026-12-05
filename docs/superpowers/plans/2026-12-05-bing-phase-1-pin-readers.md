# Bing Phase 1: Pin the Readers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Before any Bing tracked keyword or Bing metrics source can exist, make every backend reader that reads tracked keywords, rank state, rank events or keyword metrics either name the engine and source it means, or prove it is already safe. Design: `docs/superpowers/specs/2026-12-05-bing-search-design.md`, sections 2, 3.3, 5.5 and 6 (phase 1). No user-visible change, no migration, no Bing row in production.

**Architecture:** Each pin is one clause in an existing query (`search_engine = 'google'` or `source = 'dataforseo_labs'`), or one optional `filter[search_engine]` query parameter where the design wants a reader to be engine-aware. Tests seed a Bing tracked keyword directly with SQL (the create API still accepts only `google`, and stays that way) next to a Google one, and assert the reader's answer is the Google answer. Two shared test helpers do the seeding. Three API changes regenerate `backend/openapi/v1.json` in their own backend commits; one web commit then regenerates the client.

**Tech Stack:** Python 3.13, `uv`, FastAPI, SQLAlchemy Core, asyncpg, pytest with Testcontainers (PostgreSQL, Redis) through Colima.

---

## Why

Design section 7, first risk: "A reader missed in phase 1 shows a keyword twice or mixes a Bing rank into a Google number." Today `seo.tracked_keywords.search_engine` already allows `bing`, and `seo.keyword_metrics_current` is keyed by `source`. Phase 2 lets the create API write Bing rows and phase 4 adds a Bing metrics source. This phase lands first, alone, so that neither can change a Google number.

Line numbers in design 3.3 are stale. This plan names symbols. `api/ai/summary_repository.py:1043` is now `linked_keywords` (about line 1202). The CLI block `cli.py:389` to `:444` is now `_RELINKABLE`, `_MEASURED_KEYWORDS`, `_DELETE_ORPHANS` and `_WITHOUT_METRICS` (about lines 470 to 545).

## How the brief and the code differ

- `api/internal_links/extras.py` `_KEYWORDS` already pins the metrics source (`m.source = :source`, bound to `LABS` in `keywords_of`). What it lacks is the engine. It is pinned in Task 4 with `page_sort._rank`.
- `collectors/keyword_metrics._selected` needs no pin. It selects distinct (keyword, location, language), so a Bing row adds no Labs subject, and `_same_key` already names `SOURCE`. Design 5.2 says Labs keeps running for every keyword. Task 3 adds a lock test only.
- Source-pin tests cannot seed a Bing source. The CHECK on `seo.keyword_metric_snapshots.source` (`0011_keywords.py:253`) allows only `dataforseo_labs`, `dataforseo_google_ads` and `dataforseo_clickstream`, and this phase adds no migration. Tests seed `dataforseo_google_ads` with a higher volume as the stand-in for the future Bing source. The pin under test (`source = 'dataforseo_labs'`) treats both the same way.
- `GET {P}/overview/competitors` reads no rank table today (`api/ai/competitor_routes.py`: "The SEO share of voice and visibility are declared and left out until they are built"). An engine filter there would filter nothing. It is left as is; the SEO half must take the engine filter when it is built.
- `api/exports/routes.py` holds no keyword export. The keyword export is built by the web from the list API, so it is covered by the list's `filter[search_engine]`.

## Rules for whoever executes this

- Work only in the worktree `/Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1` on branch `bing/phase-1-pin-readers`. Never touch the main checkout or `.claude/worktrees/release`.
- Run backend commands from `backend/` in the worktree unless a step says otherwise. The worktree has no `.venv`: run `uv sync --frozen` once in Task 0.
- Do not widen `search_engine: Literal["google"]` in `api/schemas/keywords.py`. Do not add a migration. Do not touch providers, the rank or metrics collectors' selection, or `seo_rank_ingest`.
- Checks are targeted and serial. Per task, on the files that task touched (first `uv run ruff format <files>` once, so the long lines in the test code below are wrapped):
  - `uv run ruff check <files>`
  - `uv run ruff format --check <files>`
  - `uv run mypy <files>`
  - `uv run lint-imports`
  - `uv run pytest -n 0 --no-cov <test paths or node ids>`
  No full suite, no `./check.sh`, no `-n 4`. No dev servers, no watchers, no push, no merge, no release.
- Docker. The DB tests need Docker through Colima. Export the two variables in every shell that runs pytest:
  ```bash
  export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
  ```
  Detect Docker with `colima status` and `docker info --format '{{.ServerVersion}}'`. Never run `colima start`, `colima restart` or `colima stop`, and never stop `idraft-dev-*` containers. If either command fails, Docker is down: write the code and the tests anyway, run ruff, ruff format, mypy and lint-imports, skip pytest, and report "DB tests not run: Docker was not running" with the list of test node ids that still need a run. Do not claim fail-first or pass.
- Tests first. For each pin: write the test, run it and see it fail for the stated reason, write the pin, run it and see it pass. A lock test on a reader that is already safe passes before and after; say so in the report, do not claim it failed first.
- When a task changes the API, regenerate the document in the same commit:
  ```bash
  uv run python -m idraft.api.openapi > openapi/v1.json
  uv run pytest -n 0 --no-cov tests/api/test_openapi.py -k committed
  ```
- Text you write (docstrings, descriptions, commit messages): no em dashes and no en dashes, short plain sentences. Check every touched file with `grep -nP '[\x{2013}\x{2014}]' <files>`; it must print nothing.
- Use the file tools to edit. Commit messages carry no attribution lines.
- Disk: at the end, delete `backend/.venv` and any `node_modules` this plan created (Task 12).

## File structure

| File | Change | Task |
|---|---|---|
| `backend/tests/api/keywords/support.py` | Add `bing_twin` and `add_metrics` test helpers | 1 |
| `backend/src/idraft/api/ai/summary_repository.py` | `linked_keywords`: pin source to Labs | 1 |
| `backend/tests/api/ai/test_summary_linked.py` | Test | 1 |
| `backend/src/idraft/cli.py` | `_RELINKABLE`, `_MEASURED_KEYWORDS`, `_WITHOUT_METRICS`: pin source | 2 |
| `backend/tests/test_cli_relink.py` | Tests | 2 |
| `backend/tests/collectors/test_keyword_metrics.py` | Lock test | 3 |
| `backend/src/idraft/api/internal_links/extras.py` | `_KEYWORDS`: pin engine | 4 |
| `backend/src/idraft/api/internal_links/page_sort.py` | `_rank`: pin engine | 4 |
| `backend/tests/api/internal_links/test_page_extras.py`, `test_page_sort_extra.py` | Tests | 4 |
| `backend/src/idraft/api/cannibalization/repository.py` | `load_series`: pin engine and source | 5 |
| `backend/tests/api/cannibalization/test_engine_pin.py` | Create: test | 5 |
| `backend/src/idraft/api/issues/rules.py` | `active_keywords`: pin engine | 6 |
| `backend/tests/api/issues/test_sources.py` | Test | 6 |
| `backend/src/idraft/alerts/evaluate.py` | `_keyword_labels`: name Bing in the label | 7 |
| `backend/tests/alerts/test_evaluate.py` | Test | 7 |
| `backend/src/idraft/api/keywords/group_routes.py`, `group_service.py`, `group_repository.py` | Groups tree: optional `filter[search_engine]` | 8 |
| `backend/tests/api/keywords/test_keyword_groups.py`, `test_tracked_keyword_list.py` | Test, lock test | 8 |
| `backend/src/idraft/api/ranks/routes.py`, `service.py`, `repository.py` | Rank events feed: `filter[search_engine]`, default Google | 9 |
| `backend/tests/api/ranks/test_rank_routes.py` | Test | 9 |
| `backend/src/idraft/api/keywords/repository.py`, `routes.py`, `api/schemas/keywords.py` | Keyword detail variants carry `search_engine` | 10 |
| `backend/tests/api/keywords/test_keywords.py` | Test | 10 |
| `backend/openapi/v1.json` | Regenerated | 8, 9, 10 |
| `apps/web/src/lib/api/schema.ts` | Regenerated by `pnpm gen:api`, nothing else in `apps/web` | 11 |

---

### Task 0: Set up and check Docker

- [ ] **Step 1: Branch and environment**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1
git status --short && git branch --show-current
cd backend && uv sync --frozen
```

Expected: a clean tree, branch `bing/phase-1-pin-readers`, `uv sync` ends without error.

- [ ] **Step 2: Is Docker up?**

```bash
colima status; export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock; docker info --format '{{.ServerVersion}}'
```

Expected: `colima is running` and a version number. If not, follow the Docker rule above for every task.

- [ ] **Step 3: Baseline of two files this plan touches**

```bash
uv run pytest -n 0 --no-cov tests/api/ai/test_summary_linked.py tests/test_cli_relink.py -q
```

Expected: PASS. If it fails before any change, stop and report: the branch is broken, not this plan.

---

### Task 1: Test helpers, and prompt search volume reads Labs only

Reader: `api/ai/summary_repository.py` `linked_keywords`. Design 3.3 and 2: the volume a prompt borrows stays the Google figure. Today it is `max(search_volume)` over every source.

**Files:**
- Modify: `backend/tests/api/keywords/support.py`
- Modify: `backend/src/idraft/api/ai/summary_repository.py` (`linked_keywords`)
- Test: `backend/tests/api/ai/test_summary_linked.py`

- [ ] **Step 1: Add the two helpers**

Append to `backend/tests/api/keywords/support.py`:

```python
async def bing_twin(
    pg: PostgresServer,
    project_id: uuid.UUID,
    text: str,
    *,
    rank: int | None = None,
    url_id: int | None = None,
) -> uuid.UUID:
    """A Bing tracked keyword beside the Google one of `text` in the project: same keyword,
    place, language, device and target, with a state row checked now at `rank` with the page
    `url_id`. The create API takes Google only until phase 2, so the row is written directly."""
    row = await fetchrow(
        pg,
        "WITH g AS (SELECT tk.* FROM seo.tracked_keywords tk "
        "JOIN seo.keywords k ON k.id = tk.keyword_id AND k.workspace_id = tk.workspace_id "
        "WHERE tk.project_id = $1 AND k.text = $2 AND tk.search_engine = 'google' "
        "AND tk.deleted_at IS NULL ORDER BY tk.device LIMIT 1), "
        "t AS (INSERT INTO seo.tracked_keywords (workspace_id, project_id, keyword_id, "
        "search_engine, location_id, language_code, device, os, depth_profile, target_url_id) "
        "SELECT workspace_id, project_id, keyword_id, 'bing', location_id, language_code, "
        "device, os, depth_profile, target_url_id FROM g "
        "RETURNING id, workspace_id, project_id) "
        "INSERT INTO seo.tracked_keyword_state (tracked_keyword_id, workspace_id, project_id, "
        "current_rank, current_url_id, last_observed_at) "
        "SELECT id, workspace_id, project_id, $3::smallint, $4::bigint, now() FROM t "
        "RETURNING tracked_keyword_id",
        project_id,
        text,
        rank,
        url_id,
    )
    assert row is not None, f"no Google tracked keyword {text!r} in the project"
    twin: uuid.UUID = row["tracked_keyword_id"]
    return twin


async def add_metrics(
    pg: PostgresServer,
    workspace_id: uuid.UUID,
    keyword_id: uuid.UUID,
    *,
    source: str,
    search_volume: int | None,
    location_id: int = LOCATION,
    language_code: str = "en",
) -> None:
    """A current metrics row of `source` for the keyword at the place. Phase 1 seeds
    `dataforseo_google_ads` where a Bing source will go: the CHECK on
    `seo.keyword_metric_snapshots.source` has no Bing value until phase 4."""
    snapshot = await fetchrow(
        pg,
        "INSERT INTO seo.keyword_metric_snapshots (workspace_id, keyword_id, location_id, "
        "language_code, source, fetched_at, search_volume, is_material_change) "
        "VALUES ($1, $2, $3, $4, $5, now(), $6, true) RETURNING id",
        workspace_id,
        keyword_id,
        location_id,
        language_code,
        source,
        search_volume,
    )
    await execute(
        pg,
        "INSERT INTO seo.keyword_metrics_current (keyword_id, location_id, language_code, "
        "source, workspace_id, snapshot_id, search_volume, fetched_at) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, now())",
        keyword_id,
        location_id,
        language_code,
        source,
        workspace_id,
        snapshot["id"],
        search_volume,
    )
```

`uuid`, `fetchrow`, `execute`, `PostgresServer` and `LOCATION` are already imported or defined in that module.

- [ ] **Step 2: Write the failing test**

In `backend/tests/api/ai/test_summary_linked.py`, change the support import to `from tests.api.keywords.support import LOCATION, add_metrics` and append:

```python
async def test_the_volume_is_the_labs_figure_whatever_other_sources_hold(
    api: httpx.AsyncClient, recent_world: ShotWorld, migrated: PostgresServer
) -> None:
    prompt_id = await _prompt(migrated, recent_world)
    await _link(migrated, recent_world, prompt_id, "soc provider", 40, primary=True)
    await _link(migrated, recent_world, prompt_id, "managed soc", 1190)
    other = await fetchrow(
        migrated,
        "SELECT id FROM seo.keywords WHERE workspace_id = $1 AND text = 'soc provider'",
        recent_world.workspace.id,
    )
    # Another source's larger figure (the stand-in for a Bing one) is not the prompt's volume.
    await add_metrics(
        migrated,
        recent_world.workspace.id,
        other["id"],
        source="dataforseo_google_ads",
        search_volume=99000,
    )

    data = await _data(api, recent_world, include="facts")

    assert data["prompts"][0]["linked_keyword"] == {
        "keyword": "managed soc",
        "search_volume": 1190,
        "measured": True,
    }
```

- [ ] **Step 3: Run it and see it fail**

```bash
uv run pytest -n 0 --no-cov "tests/api/ai/test_summary_linked.py::test_the_volume_is_the_labs_figure_whatever_other_sources_hold"
```

Expected: FAIL. The linked keyword is `soc provider` with `search_volume` 99000.

- [ ] **Step 4: Pin the source**

In `backend/src/idraft/api/ai/summary_repository.py` add the import `from idraft.api.keywords.repository import LABS` beside the other `idraft.api` imports. In `linked_keywords`, in the `outerjoin(keyword_metrics_current, and_(...))`, add one condition after `m.location_id == prompt_location_id(),`:

```python
                    # The Google figure (Bing design 2): another source must not win the max.
                    m.source == LABS,
```

Also change the docstring's first sentence to say "the active link with the most Labs searches at the prompt's place".

- [ ] **Step 5: Run the file**

```bash
uv run pytest -n 0 --no-cov tests/api/ai/test_summary_linked.py
```

Expected: PASS, every test.

- [ ] **Step 6: Checks and commit**

```bash
F="src/idraft/api/ai/summary_repository.py tests/api/ai/test_summary_linked.py tests/api/keywords/support.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F && git commit -m "Bing phase 1: prompt search volume reads the Labs figure only; Bing test helpers"
```

Expected: clean, grep prints nothing.

---

### Task 2: Operator CLI metric queries read Labs only

Reader: `cli.py`, the `link-prompt-keywords` queries. Design 3.3: pin `source`.

- `_RELINKABLE` (a generated link with no volume): pin.
- `_MEASURED_KEYWORDS` (the project's keywords with a volume, the pick list): pin.
- `_WITHOUT_METRICS` (linked keywords with no metrics, to queue a Labs run): pin, else a keyword with only another source's row is never queued for Labs.
- `_DELETE_ORPHANS`: left as is on purpose. It guards a delete; pinning it would delete a keyword that holds only another source's volume.

**Files:**
- Modify: `backend/src/idraft/cli.py`
- Test: `backend/tests/test_cli_relink.py`

- [ ] **Step 1: Write the failing tests**

In `backend/tests/test_cli_relink.py` change the support import to `from tests.api.keywords.support import LOCATION, add_metrics, ensure_locations` and append:

```python
def test_relink_counts_a_link_measured_only_by_another_source_as_without_volume(
    migrated: PostgresServer, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    project = asyncio.run(make_tenant(migrated))

    async def seed() -> None:
        await ensure_locations(migrated)
        prompt = (await add_prompt(migrated, project, "Managed SOC pricing")).id
        keyword = await _keyword(migrated, project, "managed soc", volume=None)
        # Another source's volume (the stand-in for a Bing one) is not the prompt's volume.
        await add_metrics(
            migrated,
            project.workspace_id,
            keyword,
            source="dataforseo_google_ads",
            search_volume=900,
        )
        await _link(migrated, project, prompt, keyword, "generated")

    asyncio.run(seed())
    arguments = ["link-prompt-keywords", "--relink", "--project", str(project.id)]

    code, out, err = _run(monkeypatch, capsys, arguments, database_url=migrated.url("migrator"))

    assert (code, err) == (0, "")
    report = dict(line.split(": ") for line in out.splitlines())
    assert report["relink_candidates"] == "1"


def test_metrics_are_queued_for_a_linked_keyword_that_only_another_source_measured(
    migrated: PostgresServer, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    project = asyncio.run(make_tenant(migrated))

    async def seed() -> None:
        await ensure_locations(migrated)
        prompt = (await add_prompt(migrated, project, "Managed SOC pricing")).id
        keyword = await _keyword(migrated, project, "managed soc", volume=None, measured=False)
        await add_metrics(
            migrated,
            project.workspace_id,
            keyword,
            source="dataforseo_google_ads",
            search_volume=900,
        )
        await _link(migrated, project, prompt, keyword, "generated")

    asyncio.run(seed())
    arguments = ["link-prompt-keywords", "--queue-metrics", "--project", str(project.id)]

    code, out, err = _run(monkeypatch, capsys, arguments, database_url=migrated.url("migrator"))

    assert (code, err) == (0, "")
    report = dict(line.split(": ") for line in out.splitlines())
    assert report["runs_queued"] == "1"
```

`_MEASURED_KEYWORDS` gets no test of its own: which keyword `pick_keyword` returns depends on a phrase match against the prompt text, so a test would test the picker, not the pin. The pin is the same one-line clause as the two tested queries.

- [ ] **Step 2: Run them and see them fail**

```bash
uv run pytest -n 0 --no-cov tests/test_cli_relink.py -k "another_source"
```

Expected: both FAIL. The first reports `relink_candidates` 0 (the Google Ads row hides the missing Labs volume). The second reports `runs_queued` 0 (any metrics row stops the queue).

- [ ] **Step 3: Pin the three queries**

In `backend/src/idraft/cli.py`:

In `_RELINKABLE`, inside the `NOT EXISTS (SELECT 1 FROM seo.keyword_metrics_current m ...)`, after `AND m.location_id = __PLACE__`, add the line:

```sql
                        AND m.source = 'dataforseo_labs'
```

In `_MEASURED_KEYWORDS`, change the join to:

```sql
    JOIN seo.keyword_metrics_current m ON m.keyword_id = k.id AND m.workspace_id = k.workspace_id
                                      AND m.language_code = k.language_code
                                      AND m.source = 'dataforseo_labs'
```

In `_WITHOUT_METRICS`, inside the first `NOT EXISTS (SELECT 1 FROM seo.keyword_metrics_current m ...)`, after `AND m.workspace_id = l.workspace_id`, add:

```sql
                        AND m.source = 'dataforseo_labs'
```

Above `_PROMPT_PLACE`, add two comment lines:

```python
# Prompt volumes are the Google (Labs) figure (Bing design, section 2), so the volume reads below
# name the source. _DELETE_ORPHANS does not: it only guards a delete.
```

- [ ] **Step 4: Run the file**

```bash
uv run pytest -n 0 --no-cov tests/test_cli_relink.py
```

Expected: PASS, every test (the two older ones prove relink and queueing are unchanged for Labs rows).

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/cli.py tests/test_cli_relink.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F && git commit -m "Bing phase 1: operator CLI volume checks read the Labs source only"
```

---

### Task 3: Lock test for the keyword metrics workload

Reader: `collectors/keyword_metrics._selected`. Verdict: already safe (distinct subjects, `_same_key` names `SOURCE`). This lock test passes before and after; it guards phase 4, which changes this module.

**Files:**
- Test: `backend/tests/collectors/test_keyword_metrics.py`

- [ ] **Step 1: Write the lock test**

Extend the existing import to `from tests.api.keywords.support import LOCATION, OTHER_LOCATION, bing_twin, ensure_locations` and append after `test_given_keywords_are_planned_however_fresh_unless_stale_days_say_otherwise`:

```python
async def test_a_keyword_tracked_on_bing_too_is_asked_of_labs_once(
    worker_db: Ledger, migrated: PostgresServer
) -> None:
    project = await make_tenant(migrated)
    crm = await _track(migrated, project, "crm")
    await bing_twin(migrated, project.id, "crm")

    plan = await _plan(worker_db, project, {"all": True})

    assert [task.subject_id for task in plan.tasks] == [subject_id(crm, "en")]
```

- [ ] **Step 2: Run it**

```bash
uv run pytest -n 0 --no-cov "tests/collectors/test_keyword_metrics.py::test_a_keyword_tracked_on_bing_too_is_asked_of_labs_once"
```

Expected: PASS (it passes before any code change; this is a lock test).

- [ ] **Step 3: Checks and commit**

```bash
F="tests/collectors/test_keyword_metrics.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F
git add $F && git commit -m "Bing phase 1: lock test, a Bing row adds no Labs metrics subject"
```

---

### Task 4: Internal links keyword panels and rank sort read Google only

Readers: `api/internal_links/extras.py` `_KEYWORDS` (keywords per page, also used by `suggestions.py` and `reads.py`) and `api/internal_links/page_sort.py` `_rank`. Design 5.5: internal links stay Google only for now. Today a Bing row's better rank wins `DISTINCT ON (page_url, keyword_id)` and the `min(current_rank)` sort.

**Files:**
- Modify: `backend/src/idraft/api/internal_links/extras.py`, `backend/src/idraft/api/internal_links/page_sort.py`
- Test: `backend/tests/api/internal_links/test_page_extras.py`, `backend/tests/api/internal_links/test_page_sort_extra.py`

- [ ] **Step 1: Write the failing tests**

In `test_page_extras.py`, change the import to `from tests.api.keywords.support import bing_twin, keyword_project, project_url` and append:

```python
async def test_a_bing_row_of_the_keyword_does_not_change_its_rank(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer, worker_db: Sessions
) -> None:
    workspace, project, _, ids, _ = await _setup(migrated, worker_db)
    viewer = await member(resources, migrated, workspace, "viewer")
    await track_keyword(
        migrated, workspace, project, "pricing plans", ids["/pricing"], rank=9, change=0, volume=10
    )
    await bing_twin(migrated, project, "pricing plans", rank=1)

    detail = await api.get(
        project_url(workspace, project, "internal-links", "pages", ids["/pricing"]),
        headers=viewer.headers,
    )

    rows = detail.json()["data"]["extras"]["keywords"]
    assert [(row["keyword"], row["rank"]) for row in rows] == [("pricing plans", 9)]
```

In `test_page_sort_extra.py`, extend the import to `from tests.api.keywords.support import bing_twin, keyword_project, project_url` and append:

```python
async def test_the_rank_sort_ignores_bing_rows(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, _, headers = await _site(migrated, resources)
    # On Bing, /b would rank 1, ahead of /a at 3 on Google.
    await bing_twin(migrated, project, "kw b", rank=1)

    up = await _walk(api, workspace, project, headers, "rank")

    assert up[:2] == ["/a", "/b"]
```

- [ ] **Step 2: Run them and see them fail**

```bash
uv run pytest -n 0 --no-cov tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_sort_extra.py -k "bing"
```

Expected: both FAIL. The detail shows rank 1; the sort puts `/b` first.

- [ ] **Step 3: Pin the engine**

In `extras.py` `_KEYWORDS`, change the `WHERE` of `owned` to:

```sql
        WHERE tk.workspace_id = CAST(:workspace_id AS uuid)
          AND tk.project_id = CAST(:project_id AS uuid)
          AND tk.search_engine = 'google'
          AND tk.is_active AND tk.deleted_at IS NULL
```

and add one line to the comment above `_KEYWORDS`: `# Google rows only for now (Bing design 5.5): a Bing rank must not replace the Google one.`

In `page_sort.py` `_rank`, add to the `.where(...)` of `best`:

```python
            tracked_keywords.c.search_engine == "google",
```

- [ ] **Step 4: Run both files**

```bash
uv run pytest -n 0 --no-cov tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_sort_extra.py
```

Expected: PASS, every test.

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/api/internal_links/extras.py src/idraft/api/internal_links/page_sort.py tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_sort_extra.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F && git commit -m "Bing phase 1: internal links keyword panels and rank sort read Google rows only"
```

---

### Task 5: Cannibalization reads Google rows and the Labs volume

Reader: `api/cannibalization/repository.py` `load_series`. Not in design 3.3. Today each active tracked keyword is a series, so a Bing row would be a second "crm" row, and its volume is `max(search_volume)` over every source. The series also feed the Tracked pages `cannibalization` column (`api/fp/page_routes.py`) and the issue details through `CannibalizationService`. The page joins Search Console, which is Google data. Verdict: pin to Google and Labs now, so nothing changes; whether Bing gets its own cannibalization view is listed under owner decisions.

**Files:**
- Modify: `backend/src/idraft/api/cannibalization/repository.py`
- Create: `backend/tests/api/cannibalization/test_engine_pin.py`

- [ ] **Step 1: Write the failing test**

Create `backend/tests/api/cannibalization/test_engine_pin.py`:

```python
"""Bing design phase 1: the cannibalization series are the Google rows, with the Labs volume."""

from __future__ import annotations

from datetime import date

from idraft.api.cannibalization.repository import load_series
from tests.api.auth.support import fetchrow, make_workspace
from tests.api.internal_links.support_changes import track_keyword
from tests.api.keywords.support import add_metrics, bing_twin, keyword_project
from tests.api.keywords.test_tracked_keyword_ranks import Ledger, worker_db
from tests.conftest import PostgresServer

__all__ = ["worker_db"]


async def test_a_bing_row_is_no_series_and_the_volume_is_the_labs_figure(
    worker_db: Ledger, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    project = await keyword_project(migrated, workspace)
    await track_keyword(migrated, workspace, project, "crm", None, rank=3, change=0, volume=1900)
    twin = await bing_twin(migrated, project, "crm", rank=1)
    google = await fetchrow(
        migrated,
        "SELECT id, keyword_id, location_id FROM seo.tracked_keywords "
        "WHERE project_id = $1 AND search_engine = 'google'",
        project,
    )
    await add_metrics(
        migrated,
        workspace.id,
        google["keyword_id"],
        source="dataforseo_google_ads",
        search_volume=99000,
        location_id=google["location_id"],
    )

    async with worker_db() as db:
        series, _ = await load_series(
            db,
            workspace_id=workspace.id,
            project_id=project,
            device="desktop",
            since=date(2000, 1, 1),
        )

    assert [(s.tracked_keyword_id, s.volume) for s in series] == [(google["id"], 1900)]
    assert twin not in {s.tracked_keyword_id for s in series}
```

- [ ] **Step 2: Run it and see it fail**

```bash
uv run pytest -n 0 --no-cov tests/api/cannibalization/test_engine_pin.py
```

Expected: FAIL. Two series (the twin is one), and the volume is 99000.

- [ ] **Step 3: Pin engine and source**

In `repository.py` add `from idraft.api.keywords.repository import LABS`. In `load_series`, add to the `volume` subquery's `.where(...)`:

```python
            keyword_metrics_current.c.source == LABS,
```

and to the main query's `.where(...)`, after `t.c.device == device,`:

```python
            t.c.search_engine == "google",
```

Extend the docstring with: "Google rows only, with the Labs volume (Bing design phase 1)."

- [ ] **Step 4: Run it and the existing cannibalization tests**

```bash
uv run pytest -n 0 --no-cov tests/api/cannibalization/test_engine_pin.py tests/api/cannibalization/test_cannibalization_api.py
```

Expected: PASS, every test.

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/api/cannibalization/repository.py tests/api/cannibalization/test_engine_pin.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F && git commit -m "Bing phase 1: cannibalization reads Google rows and the Labs volume"
```

---

### Task 6: Issue rank checks read Google rows

Reader: `api/issues/rules.py` `active_keywords`. Not in design 3.3. It feeds `ranked_pages` ("rank-page-broken"), `off_target_keywords` ("off-target", which takes the best rank across a keyword's rows), `_has_rank_checks` in `api/issues/sources.py`, and the count in `api/issues/details.py`. Today a Bing row could flag a page off target or broken by its Bing rank. Verdict: pin to Google now (one shared clause covers all four); whether Bing ranks should raise issues later is listed under owner decisions.

**Files:**
- Modify: `backend/src/idraft/api/issues/rules.py`
- Test: `backend/tests/api/issues/test_sources.py`

- [ ] **Step 1: Write the failing test**

In `test_sources.py`, add `bing_twin` to the `tests.api.keywords.support` import (add the import line if that module is not imported yet) and append:

```python
async def test_rank_checks_read_google_rows_only(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    site = await _site(api, resources, migrated)
    await site.keyword("plans keyword", target="/pricing", ranks_with="/pricing", rank=5)
    await site.keyword("home keyword", target=None, ranks_with="/services", rank=4)
    # On Bing the first ranks better with another page, the second with a broken page.
    await bing_twin(migrated, site.project, "plans keyword", rank=1, url_id=site.ids["/services"])
    await bing_twin(migrated, site.project, "home keyword", rank=2, url_id=site.ids["/gone"])

    assert await site.found("off-target") == {}
    assert await site.found("rank-page-broken") == {}
```

- [ ] **Step 2: Run it and see it fail**

```bash
uv run pytest -n 0 --no-cov "tests/api/issues/test_sources.py::test_rank_checks_read_google_rows_only"
```

Expected: FAIL. `off-target` finds `/pricing` (and `rank-page-broken` finds `/gone`).

- [ ] **Step 3: Pin the engine**

In `rules.py` `active_keywords`, add to the returned list after `tracked_keywords.c.project_id == crawl.project_id,`:

```python
        tracked_keywords.c.search_engine == "google",
```

Change its docstring to: "Over `KEYWORD_ROWS`: the Google keywords of this project that are active and not deleted. Bing rows wait for an owner decision (Bing design phase 1)."

- [ ] **Step 4: Run the file**

```bash
uv run pytest -n 0 --no-cov tests/api/issues/test_sources.py
```

Expected: PASS, every test.

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/api/issues/rules.py tests/api/issues/test_sources.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F && git commit -m "Bing phase 1: issue rank checks read Google rows only"
```

---

### Task 7: Rank drop alerts name Bing

Reader: `alerts/evaluate.py` `_new_rank_events` and `_keyword_labels`. Design 2 and 3.3: alerts cover both engines and name the engine. Today a Google and a Bing drop of one keyword raise two alerts with the same label. Phase 1 makes the label tell them apart: a Bing keyword's label ends in " (Bing)"; a Google label is unchanged, so no stored or tested Google alert changes. Design section 6 puts "alerts wording" in phase 2: phase 2 owns any further wording (notification copy, glossary). The `evidence` dict is not changed (`test_a_drop_of_the_set_positions_is_raised_once_and_a_smaller_one_is_not` asserts it exactly), and `AlertEvent` in `api/alerts/schemas.py` already types it as `dict[str, Any]`, so the API document does not change.

**Files:**
- Modify: `backend/src/idraft/alerts/evaluate.py`
- Test: `backend/tests/alerts/test_evaluate.py`

- [ ] **Step 1: Write the failing test**

In `test_evaluate.py` add `from tests.api.keywords.support import bing_twin` and append:

```python
async def test_a_bing_rank_drop_names_bing_and_a_google_one_is_unchanged(
    migrated: PostgresServer, worker_db: Sessions
) -> None:
    world = await make_world(migrated)
    await make_rule(migrated, world.project, "rank_drop", params=json.dumps({"positions": 5}))
    await evaluate_alerts(worker_db)  # starts the cursor
    google = await add_tracked_keyword(migrated, world.project, "event security guards")
    bing = await bing_twin(migrated, world.project.id, "event security guards")
    await add_rank_event(migrated, world, google, 4, 15)
    await add_rank_event(migrated, world, bing, 3, 20)

    report = await evaluate_alerts(worker_db)

    assert report.raised == 2
    raised = await alerts(migrated, world.project)
    assert {row["subject_id"]: row["subject_label"] for row in raised} == {
        str(google): "event security guards",
        str(bing): "event security guards (Bing)",
    }
```

- [ ] **Step 2: Run it and see it fail**

```bash
uv run pytest -n 0 --no-cov "tests/alerts/test_evaluate.py::test_a_bing_rank_drop_names_bing_and_a_google_one_is_unchanged"
```

Expected: FAIL. Both labels are "event security guards".

- [ ] **Step 3: Name the engine**

In `evaluate.py`, add a module constant after the imports:

```python
# A Bing keyword's alert names its search engine; a Google one keeps the plain text it always had.
_ENGINE_SUFFIX: Final = {"google": "", "bing": " (Bing)"}
```

In `_keyword_labels`, select the engine:

```python
        select(tracked_keywords.c.id, tracked_keywords.c.search_engine, keywords.c.text)
```

and return:

```python
    return {row.id: row.text + _ENGINE_SUFFIX[row.search_engine] for row in rows}
```

`search_engine` has `CHECK (search_engine IN ('google','bing'))`, so the lookup cannot miss.

- [ ] **Step 4: Run the file**

```bash
uv run pytest -n 0 --no-cov tests/alerts/test_evaluate.py
```

Expected: PASS, every test.

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/alerts/evaluate.py tests/alerts/test_evaluate.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F && git commit -m "Bing phase 1: a rank drop alert of a Bing keyword names Bing"
```

---

### Task 8: Groups tree takes `filter[search_engine]`; the keyword list works with and without it

Readers: `api/keywords/group_repository.py` `list_groups` (counts distinct tracked keyword ids, so a keyword on both engines counts twice) and the keyword list (`GET {P}/tracked-keywords`, already engine-aware). Design 3.3 and 5.4: both are per tab through `filter[search_engine]`, and the list must keep working without it. No default on either: without the filter both engines count, which is today's answer while every row is Google. The web starts sending the filter in phase 3. This task changes the API document.

**Files:**
- Modify: `backend/src/idraft/api/keywords/group_routes.py`, `group_service.py`, `group_repository.py`
- Modify: `backend/openapi/v1.json` (regenerated)
- Test: `backend/tests/api/keywords/test_keyword_groups.py`, `backend/tests/api/keywords/test_tracked_keyword_list.py`

- [ ] **Step 1: Write the failing test and the lock test**

In `test_keyword_groups.py` change the imports to `from tests.api.auth.support import Workspace, execute, fetch, make_workspace` and `from tests.api.keywords.support import bing_twin, errors, keyword_project, project_url, tracked_id`, then append:

```python
async def test_the_search_engine_filter_counts_the_keywords_of_one_engine(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _owner(resources, migrated)
    pricing = await _group(api, workspace, project, owner, "Pricing")
    await tracked_id(api, workspace, project, owner, "crm", group_ids=[pricing])
    twin = await bing_twin(migrated, project, "crm")
    await execute(
        migrated,
        "INSERT INTO seo.keyword_group_members (group_id, tracked_keyword_id, project_id, "
        "workspace_id) VALUES ($1, $2, $3, $4)",
        uuid.UUID(pricing),
        twin,
        project,
        workspace.id,
    )

    async def count(**params: str) -> int:
        response = await api.get(
            project_url(workspace, project, "keyword-groups"),
            params={"format": "flat", **params},
            headers=owner.headers,
        )
        return _flat(response)["Pricing"][1]

    assert await count() == 2
    assert await count(**{"filter[search_engine]": "google"}) == 1
    assert await count(**{"filter[search_engine]": "bing"}) == 1
```

In `test_tracked_keyword_list.py` add `bing_twin` to the `tests.api.keywords.support` import and append this lock test (it passes before and after):

```python
async def test_the_list_reads_both_engines_unless_one_is_named(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace, project, owner = await _owner(resources, migrated)
    await tracked_id(api, workspace, project, owner, "crm")
    await bing_twin(migrated, project, "crm")

    both = await _list(api, workspace, project, owner)
    google = await _list(api, workspace, project, owner, **{"filter[search_engine]": "google"})
    bing = await _list(api, workspace, project, owner, **{"filter[search_engine]": "bing"})

    assert sorted(row["search_engine"] for row in both.json()["data"]) == ["bing", "google"]
    assert both.json()["page"]["total"] == 2
    for response, engine in ((google, "google"), (bing, "bing")):
        assert _texts(response) == ["crm"]
        assert response.json()["data"][0]["search_engine"] == engine
        assert response.json()["page"]["total"] == 1
```

- [ ] **Step 2: Run them**

```bash
uv run pytest -n 0 --no-cov tests/api/keywords/test_keyword_groups.py tests/api/keywords/test_tracked_keyword_list.py -k "engine"
```

Expected: the groups test FAILS (the unknown parameter is ignored, so the filtered counts are 2). The list lock test PASSES.

- [ ] **Step 3: Add the filter**

`group_repository.py`, `list_groups`: add a keyword-only parameter `search_engine: str | None = None`, add to the docstring "With `search_engine`, only the keywords of that search engine count.", and add to the `counted` subquery's `.where(...)`:

```python
            *([] if search_engine is None else [t.search_engine == search_engine]),
```

`group_service.py`, `GroupService.list_groups`: add the keyword-only parameter `search_engine: str | None = None` after `tree`, and pass it on: `await groups.list_groups(db, access.workspace_id, project_id, search_engine=search_engine)`.

`group_routes.py`, `list_groups`: add the parameter after `format`:

```python
    search_engine: Annotated[
        Literal["google", "bing"] | None,
        Query(
            alias="filter[search_engine]",
            description="Count only the keywords of this search engine. Left out: both.",
        ),
    ] = None,
```

call `groups.list_groups(access, project_id, tree=format == "tree", search_engine=search_engine)`, and append to the route `description` string: `" With `filter[search_engine]` only that search engine's keywords count."`

- [ ] **Step 4: Regenerate the document and run the tests**

```bash
uv run python -m idraft.api.openapi > openapi/v1.json
git diff --stat openapi/v1.json
uv run pytest -n 0 --no-cov tests/api/keywords/test_keyword_groups.py tests/api/keywords/test_tracked_keyword_list.py tests/api/test_openapi.py
```

Expected: the diff touches only the keyword groups list operation. All tests PASS.

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/api/keywords/group_routes.py src/idraft/api/keywords/group_service.py src/idraft/api/keywords/group_repository.py tests/api/keywords/test_keyword_groups.py tests/api/keywords/test_tracked_keyword_list.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F openapi/v1.json && git commit -m "Bing phase 1: keyword groups take filter[search_engine]; lock test for the list with and without it"
```

---

### Task 9: Rank events feed takes `filter[search_engine]`, Google by default

Reader: `GET {P}/seo/rank-events` (`api/ranks/routes.py` `rank_events`, `service.event_page`, `repository.project_events`). Design 2 and 5.5: an engine filter that defaults to Google. One exception, stated in the description: when `filter[tracked_keyword_id]` names a keyword and no engine is given, the feed is that keyword's, whatever its engine; otherwise a Bing keyword's own feed would be empty. The engine goes into the cursor scope, so a cursor is bound to it. A cursor issued before this release fails once with `400 invalid_cursor`, and the web starts the list again. This task changes the API document.

**Files:**
- Modify: `backend/src/idraft/api/ranks/routes.py`, `service.py`, `repository.py`
- Modify: `backend/openapi/v1.json` (regenerated)
- Test: `backend/tests/api/ranks/test_rank_routes.py`

- [ ] **Step 1: Write the failing test**

In `test_rank_routes.py` add `bing_twin` to the `tests.api.keywords.support` import and append:

```python
async def test_rank_events_are_google_unless_bing_or_a_keyword_is_named(
    api: httpx.AsyncClient,
    history: tuple[Workspace, uuid.UUID, Caller, World, str],
    migrated: PostgresServer,
) -> None:
    workspace, project, owner, world, tracked = history
    text = await fetchrow(
        migrated,
        "SELECT k.text FROM seo.tracked_keywords t JOIN seo.keywords k ON k.id = t.keyword_id "
        "WHERE t.id = $1",
        uuid.UUID(tracked),
    )
    twin = await bing_twin(migrated, project, text["text"])
    event = await fetchrow(
        migrated,
        "INSERT INTO seo.rank_events (occurred_at, workspace_id, project_id, tracked_keyword_id, "
        "entity_id, event_type, from_rank, to_rank, serp_snapshot_id) "
        "VALUES (now(), $1, $2, $3, $4, 'rank_drop', 3, 20, 1) RETURNING id",
        workspace.id,
        project,
        twin,
        world.own,
    )
    bing_event = str(event["id"])

    async def ids(**params: str) -> list[str]:
        response = await _get(
            api, workspace, project, owner, "seo", "rank-events", limit=200, **params
        )
        assert response.status_code == 200, response.text
        return [str(e["rank_event_id"]) for e in response.json()["data"]]

    default = await ids()
    assert default and bing_event not in default
    assert await ids(**{"filter[search_engine]": "google"}) == default
    assert await ids(**{"filter[search_engine]": "bing"}) == [bing_event]
    assert await ids(**{"filter[tracked_keyword_id]": str(twin)}) == [bing_event]
```

- [ ] **Step 2: Run it and see it fail**

```bash
uv run pytest -n 0 --no-cov "tests/api/ranks/test_rank_routes.py::test_rank_events_are_google_unless_bing_or_a_keyword_is_named"
```

Expected: FAIL. The default feed holds the Bing event.

- [ ] **Step 3: Add the filter**

`routes.py`, `rank_events`: add after `term`:

```python
    search_engine: Annotated[
        Literal["google", "bing"] | None,
        Query(
            alias="filter[search_engine]",
            description="The search engine of the events' keywords. Left out: Google, unless "
            "`filter[tracked_keyword_id]` names a keyword, whose events are then listed "
            "whatever its search engine.",
        ),
    ] = None,
```

pass `search_engine=search_engine` to `ranks.event_page(...)`, and append to the route `description` string: `" Google keywords only, unless `filter[search_engine]` or `filter[tracked_keyword_id]` says otherwise."`

`service.py`, `event_page`: add the keyword argument `search_engine: str | None` after `term_id`. Before building `scope`, add:

```python
        # Google by default (Bing design 2); a named keyword is listed whatever its engine.
        engine = search_engine or (None if tracked_keyword_id is not None else "google")
```

add `"engine": engine,` to `scope`, and pass `search_engine=engine` to `repository.project_events(...)`.

`repository.py`, `project_events`: add the keyword argument `search_engine: str | None` after `term_id`, and before `if after is not None:` add:

```python
    if search_engine is not None:
        found.append(tracked_keywords.c.search_engine == search_engine)
```

`_events` already joins `tracked_keywords`, so the condition needs no new join. `events_of` (one keyword's events for its own history) is unchanged.

- [ ] **Step 4: Regenerate the document and run the tests**

```bash
uv run python -m idraft.api.openapi > openapi/v1.json
git diff --stat openapi/v1.json
uv run pytest -n 0 --no-cov tests/api/ranks/test_rank_routes.py tests/api/test_openapi.py
```

Expected: the diff touches only the rank events operation. All tests PASS (the older rank events tests prove the default answer is unchanged while every row is Google).

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/api/ranks/routes.py src/idraft/api/ranks/service.py src/idraft/api/ranks/repository.py tests/api/ranks/test_rank_routes.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F openapi/v1.json && git commit -m "Bing phase 1: rank events feed takes filter[search_engine], Google by default"
```

---

### Task 10: Keyword detail variants carry the search engine

Reader: `api/keywords/repository.py` `variants`, shown by `GET /keywords/{keyword_id}` as `tracked`. Not in design 3.3. A Google and a Bing row of one keyword, place and device are two identical entries today. Design 3.1 says read schemas return `search_engine`; this adds it here. This task changes the API document (one new required field on `TrackedVariant`).

**Files:**
- Modify: `backend/src/idraft/api/keywords/repository.py` (`VariantRecord`, `variants`), `backend/src/idraft/api/keywords/routes.py` (`get_keyword`), `backend/src/idraft/api/schemas/keywords.py` (`TrackedVariant`)
- Modify: `backend/openapi/v1.json` (regenerated)
- Test: `backend/tests/api/keywords/test_keywords.py`

- [ ] **Step 1: Write the failing test**

In `test_keywords.py` add `bing_twin` to the `tests.api.keywords.support` import and append:

```python
async def test_each_tracked_variant_names_its_search_engine(
    api: httpx.AsyncClient, resources: Resources, migrated: PostgresServer
) -> None:
    workspace = await make_workspace(migrated)
    owner = await member(resources, migrated, workspace, "owner")
    project = await keyword_project(migrated, workspace)
    created = await tracked_id(api, workspace, project, owner, "crm", device="both")
    await bing_twin(migrated, project, "crm")
    keyword = await fetchrow(
        migrated, "SELECT keyword_id FROM seo.tracked_keywords WHERE id = $1", uuid.UUID(created)
    )

    response = await api.get(keywords_url(workspace, keyword["keyword_id"]), headers=owner.headers)

    variants = response.json()["data"]["tracked"]
    assert sorted((v["device"], v["search_engine"]) for v in variants) == [
        ("desktop", "bing"),
        ("desktop", "google"),
        ("mobile", "google"),
    ]
```

- [ ] **Step 2: Run it and see it fail**

```bash
uv run pytest -n 0 --no-cov "tests/api/keywords/test_keywords.py::test_each_tracked_variant_names_its_search_engine"
```

Expected: FAIL with `KeyError: 'search_engine'`.

- [ ] **Step 3: Add the field**

`repository.py`: in `VariantRecord` add `search_engine: str` after `project_id`. In `variants`, select `t.search_engine` after `t.project_id`, order by `t.project_id, t.location_id, t.device, t.search_engine, t.id`, and build:

```python
        VariantRecord(
            row.id,
            row.project_id,
            row.search_engine,
            row.location_id,
            row.language_code,
            row.device,
            row.is_active,
        )
```

`schemas/keywords.py`: in `TrackedVariant` add after `project_id`:

```python
    search_engine: Literal["google", "bing"]
```

`routes.py`, `get_keyword`: add `"search_engine": variant.search_engine,` to the dict after `"project_id"`.

- [ ] **Step 4: Regenerate the document and run the tests**

```bash
uv run python -m idraft.api.openapi > openapi/v1.json
git diff --stat openapi/v1.json
uv run pytest -n 0 --no-cov tests/api/keywords/test_keywords.py tests/api/test_openapi.py
```

Expected: the diff touches only `TrackedVariant`. All tests PASS.

- [ ] **Step 5: Checks and commit**

```bash
F="src/idraft/api/keywords/repository.py src/idraft/api/keywords/routes.py src/idraft/api/schemas/keywords.py tests/api/keywords/test_keywords.py"
uv run ruff format $F && uv run ruff check $F && uv run ruff format --check $F && uv run mypy $F && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $F
git add $F openapi/v1.json && git commit -m "Bing phase 1: keyword detail variants name their search engine"
```

---

### Task 11: Regenerate the web client (its own commit)

AGENTS.md: when the API changes, the web regenerates the client in its own commit right after. Only `apps/web/src/lib/api/schema.ts` changes. No web UI change in this phase.

- [ ] **Step 1: Install and generate**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1
pnpm install --frozen-lockfile
cd apps/web && pnpm gen:api
cd ../.. && git status --short
```

Expected: `git status` lists only `apps/web/src/lib/api/schema.ts`. If anything else changed, stop and report.

- [ ] **Step 2: Typecheck once**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1/apps/web && pnpm typecheck
```

Expected: PASS. The changes are one optional query parameter on two operations and one new field on a response type, so no web code should break. If it fails, report the error; do not change web code in this phase.

- [ ] **Step 3: Commit**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1
git add apps/web/src/lib/api/schema.ts && git commit -m "Web: regenerate the API client for the Bing phase 1 filters and variant engine"
```

---

### Task 12: Final checks and clean-up

- [ ] **Step 1: Every touched file, serially**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1/backend
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
SRC="src/idraft/api/ai/summary_repository.py src/idraft/cli.py src/idraft/api/internal_links/extras.py src/idraft/api/internal_links/page_sort.py src/idraft/api/cannibalization/repository.py src/idraft/api/issues/rules.py src/idraft/alerts/evaluate.py src/idraft/api/keywords/group_routes.py src/idraft/api/keywords/group_service.py src/idraft/api/keywords/group_repository.py src/idraft/api/ranks/routes.py src/idraft/api/ranks/service.py src/idraft/api/ranks/repository.py src/idraft/api/keywords/repository.py src/idraft/api/keywords/routes.py src/idraft/api/schemas/keywords.py"
TESTS="tests/api/ai/test_summary_linked.py tests/test_cli_relink.py tests/collectors/test_keyword_metrics.py tests/api/internal_links/test_page_extras.py tests/api/internal_links/test_page_sort_extra.py tests/api/cannibalization/test_engine_pin.py tests/api/issues/test_sources.py tests/alerts/test_evaluate.py tests/api/keywords/test_keyword_groups.py tests/api/keywords/test_tracked_keyword_list.py tests/api/ranks/test_rank_routes.py tests/api/keywords/test_keywords.py"
uv run ruff check $SRC $TESTS tests/api/keywords/support.py && uv run ruff format --check $SRC $TESTS tests/api/keywords/support.py && uv run mypy $SRC $TESTS tests/api/keywords/support.py && uv run lint-imports
grep -nP '[\x{2013}\x{2014}]' $SRC $TESTS tests/api/keywords/support.py
uv run pytest -n 0 --no-cov $TESTS tests/api/cannibalization/test_cannibalization_api.py tests/api/test_openapi.py -q
git status --short
```

Expected: all clean, grep prints nothing, all tests PASS, `git status` prints nothing.

- [ ] **Step 2: Clean up what can be rebuilt**

```bash
cd /Users/a12345/Desktop/AI/idraft/platform/.claude/worktrees/bing-phase1
rm -rf backend/.venv node_modules apps/web/node_modules
```

Remove only those paths, which this plan created. Do not remove the worktree; the caller decides.

- [ ] **Step 3: Report**

Report the commits (11 expected: Tasks 1 to 11), which tests failed first and then passed, the two lock tests that passed before and after (Tasks 3 and 8), the checks run (ruff, ruff format, mypy, lint-imports, pytest serial on the listed files, `pnpm typecheck` once), and the owner decisions below. If Docker was down, say which test ids did not run.

---

## Every reader and its verdict

| # | Reader | File, symbol | Verdict | Task |
|---|---|---|---|---|
| 1 | Prompt search volume from the linked keyword | `api/ai/summary_repository.py` `linked_keywords` | Pin source to Labs | 1 |
| 2 | CLI: generated links without volume | `cli.py` `_RELINKABLE` | Pin source | 2 |
| 3 | CLI: the project's measured keywords | `cli.py` `_MEASURED_KEYWORDS` | Pin source (no own test, reason in Task 2) | 2 |
| 4 | CLI: linked keywords without metrics | `cli.py` `_WITHOUT_METRICS` | Pin source | 2 |
| 5 | CLI: orphan keyword delete | `cli.py` `_DELETE_ORPHANS` | Leave: it guards a delete; any source's volume keeps the keyword | none |
| 6 | Keyword metrics workload | `collectors/keyword_metrics.py` `_selected`, `_linked`, `_same_key` | Already safe: distinct subjects, source named; lock test | 3 |
| 7 | Internal links: keywords per page | `api/internal_links/extras.py` `_KEYWORDS` (source already pinned) | Pin to Google | 4 |
| 8 | Internal links: rank sort | `api/internal_links/page_sort.py` `_rank` | Pin to Google | 4 |
| 9 | Internal links: note mentions of a keyword | `api/internal_links/page_note_mentions.py` `tracked` | Already safe: distinct text, existence only | none |
| 10 | Cannibalization series (also the Tracked pages column and issue details) | `api/cannibalization/repository.py` `load_series` | Pin to Google and Labs | 5 |
| 11 | Issue rank checks | `api/issues/rules.py` `active_keywords` (feeds `ranked_pages`, `off_target_keywords`, `sources._has_rank_checks`, `details`) | Pin to Google | 6 |
| 12 | Rank drop alerts | `alerts/evaluate.py` `_new_rank_events`, `_keyword_labels` | Engine-aware: both engines, Bing named in the label | 7 |
| 13 | Keyword groups tree | `api/keywords/group_repository.py` `list_groups` | Engine-aware: optional `filter[search_engine]`, no default | 8 |
| 14 | Keyword list, summary strip counts, select-all bulk filter | `api/keywords/routes.py` `list_tracked_keywords`, `repository.count_buckets`, `TrackedKeywordFilter` | Already engine-aware through `filter[search_engine]`; lock test with and without | 8 |
| 15 | Rank events feed | `api/ranks/repository.py` `project_events` | Engine-aware: `filter[search_engine]`, Google by default | 9 |
| 16 | Keyword detail variants | `api/keywords/repository.py` `variants` | Engine-aware: add `search_engine` to `TrackedVariant` | 10 |
| 17 | Google AI Overview summary | `api/ai/aio_summary.py` `check_rows` | Already pinned to Google. Keep | none |
| 18 | AI Overview facts of prompts | `api/ai/summary_repository.py` `overview_facts` | Already safe: reads `google_ai_overview` facts only; the phase 2 Bing parser never writes them (design 5.1 item 2) | none |
| 19 | Project keyword count | `api/projects/repository.py` (project counts) | Already safe: distinct `keyword_id` | none |
| 20 | Countries in use | `api/keywords/repository.py` `countries_in_use` | Already safe: distinct `keyword_id` | none |
| 21 | Taxonomy term keyword counts | `api/taxonomy/repository.py` `keyword_counts` | Needs an owner decision (below). No change | none |
| 22 | Taxonomy single-valued guard | `api/taxonomy/repository.py` `a_keyword_with_two_terms` | Already safe: per tracked row | none |
| 23 | Costs: active keywords per project, unit cost | `api/operations/costs_repository.py` `active_counts`, `costs_unit.py` | Already safe: counts rows like the quota; rank spend covers both engines | none |
| 24 | Schedule in use | `api/operations/schedules_repository.py` `schedule_in_use` | Already safe: existence | none |
| 25 | Manual metrics run keyword check | `api/operations/runs_repository.py` `tracked_keyword_ids` | Already safe: distinct `keyword_id` | none |
| 26 | Check now selection | `api/operations/runs_repository.py` `active_tracked_ids` | Already pinned to Google (phase 2 widens) | none |
| 27 | Rank workload selection | `collectors/seo_rank.py` (two selects) | Already pinned to Google (phase 2 widens) | none |
| 28 | Quota and SERP check limit | `keywords/writer.py` `quota_usage`, `api/quotas/*`, `runs_repository.manual_serp_checks_since` | Already safe: each engine row counts (design 2) | none |
| 29 | Crawl keyword phrases | `collectors/crawl_enrich.py` `_KEYWORD_PHRASES` | Already safe: `crawl/mentions.index_phrases` keeps one entry per phrase and page (design: engine-neutral) | none |
| 30 | Rank health (failures, staleness) | `collectors/seo_rank_health.py` | Already safe: per tracked keyword | none |
| 31 | Per-keyword reads: rank history, snapshots, features, current results, check status, notes, Search Console block, list includes | `api/ranks/*` keyword routes, `api/keywords/rank_repository.py`, `check_status.py`, `keyword_notes.py`, `gsc_repository.py` | Already safe: keyed by one tracked keyword id | none |
| 32 | Ingest and writers | `collectors/seo_rank_ingest.py`, `ai_overview_ingest.py`, `ranks/state.py`, `keywords/writer.py`, `keywords/links.py`, `collectors/imports.py`, `import_writer.py` | Already safe: per tracked keyword id, or keyed by the full identity with `search_engine` | none |
| 33 | Prompt generated from a tracked keyword | `api/ai/prompt_repository.py` `live_tracked_keywords` | Already safe: by id | none |
| 34 | Competitors overview | `api/ai/competitor_routes.py` `overview_competitors` | Leave: reads no rank table today. The SEO half must take `filter[search_engine]` (default Google) when built | none |

Code changes: 12 readers (rows 1 to 4, 7, 8, 10 to 13, 15, 16). Owner decision with no change: 1 reader (row 21).

## Owner decisions needed

1. **Taxonomy term keyword counts** (`keyword_counts`, row 21). Today it counts tracked keyword rows, so a keyword on desktop and mobile already counts twice; a Bing row adds one more. Design 3.3 says "decide per count". Recommended: keep counting tracked keywords (matches the quota rule), and change the label if it says "keywords".
2. **Cannibalization for Bing** (row 10). Pinned to Google in this phase. Should a Bing tab get its own cannibalization view later? It would have no Search Console data beside it.
3. **Issue rank checks for Bing** (row 11). Pinned to Google. Should a page that ranks on Bing and is broken, or is off target on Bing, raise an issue later?
4. **Alert label wording** (row 12). This plan writes "event security guards (Bing)". Phase 2 owns the final wording and the glossary entry.
5. **Rank events default with a named keyword** (row 15). This plan lists a named keyword's events whatever its engine when no engine is given. Confirm, or require the web to send the engine.

## Left out on purpose

- The create schema stays `Literal["google"]`; imports keep writing `google`. Phase 2.
- No migration, no `dataforseo_bing_ads` source, no Bing price book rows. Phases 2 and 4.
- No change to providers, `seo_rank` selection, `live.py`, or the ingest.
- No default engine on the keyword list or the groups tree: without the filter they answer for both, which equals today's answer while every row is Google. The web must send `filter[search_engine]` from phase 3 on; until then a Bing row can only exist if someone writes it by hand.
- No web UI change. The only web file is the regenerated `apps/web/src/lib/api/schema.ts`.
- `_DELETE_ORPHANS` keeps reading every source (row 5).
- `_MEASURED_KEYWORDS` has no dedicated test (Task 2 gives the reason).
- No full test suite, no `check.sh`, no build, no push, no release.

## Checks to run at the end

From `backend/` in the worktree, with the two Docker variables exported:

1. `uv run ruff check` on every touched source and test file, including `tests/api/keywords/support.py` (Task 12 lists them).
2. `uv run ruff format --check` on the same files.
3. `uv run mypy` on the same files.
4. `uv run lint-imports`.
5. `grep -nP '[\x{2013}\x{2014}]'` on the same files and on this plan: prints nothing.
6. `uv run pytest -n 0 --no-cov` on the 12 touched test files, `tests/api/cannibalization/test_cannibalization_api.py` and `tests/api/test_openapi.py`.
7. From `apps/web`: `pnpm typecheck`, once, after `pnpm gen:api`.
