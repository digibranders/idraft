# Keyword notes and Search Console numbers by page (backend) Implementation Plan

> **Status (2026-12-04): planned, nothing built.** The web side is built as far as the current API allows (worktree `cann-table`, branch `ui/cann-table`, uncommitted): the Cannibalization keyword drawer has Evidence and Timeline in the real app, and Evidence, Timeline and Notes plus the Search Console columns in the design preview with sample data. This plan gives the real drawer the rest.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Three things the keyword drawer on the Cannibalization page needs and the API cannot give yet: (A) notes that belong to a tracked keyword, (B) Search Console impressions, clicks and average position for each of a keyword's pages, with their shares, (C) the keyword's location.

**Why three parts in one plan:** they all end in one read, `GET .../cannibalization/keywords/{id}`, and one web change. They do not depend on each other, so each part is its own reviewed slice and can ship alone. Order: C (smallest), A (the owner asked for it by name), B (largest, needs a new pull).

**What this plan does not do:** no web change (a web plan follows each part, listed at the end), no file attachments on keyword notes in the first version, no Search Console pull for other search types, no change to the Rankings page numbers.

**Worktree:** a new one under `.claude/worktrees/`, branch `backend/keyword-notes-gsc`, cut from `origin/develop`. Run backend commands from its `backend/` folder. Machine load rule: targeted tests only, one worker (`-n 0 --no-cov`), no full suite; the release script runs the full gate. Docker for the database tests:

```bash
colima status || colima start --cpu 10 --memory 16
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock
```

Migration numbers below are the next free ones on `origin/develop` when the work starts (the latest today is 0054); take the number from the folder, not from this page.

## What the web side expects (the contract)

The drawer is built against these shapes. They are additions, so nothing that reads the API today breaks.

`CannKeyword` gets:

| Field | Type | Meaning |
|---|---|---|
| `location` | `{ name: string; country_iso: string }` | Where the keyword is checked (from `tracked_keywords.location_id`). |

`CannKeywordDetail` gets:

| Field | Type | Meaning |
|---|---|---|
| `search_console` | `{ state: 'not_connected' \| 'pending' \| 'ok'; date_from: string; date_to: string }` | Same three states as `include=gsc` on Rankings (docs/18 section 4.9), and the final days the numbers cover. |
| `note_count` | integer | Notes that are not deleted, for the badge on the Notes tab. |

`CannPage` (each page of the keyword) gets, all null unless `search_console.state = 'ok'`:

| Field | Type | Meaning |
|---|---|---|
| `impressions` | integer or null | Impressions of this page for this keyword, device and period. |
| `clicks` | integer or null | Clicks, same scope. |
| `position` | number or null | `position_sum / impressions`, one decimal on screen. |
| `impression_share` | number 0 to 1 or null | This page's impressions over the sum for all the keyword's pages. |
| `click_share` | number 0 to 1 or null | Same for clicks. |

Notes get their own routes (part A). A keyword with no row for a page in the period shows 0, never null (the same rule as `include=gsc`: no rows is 0, not unknown).

## Part C: the keyword's location

`tracked_keywords.location_id` already points at `core.locations`. Add `location` to `keyword_row` in `backend/src/idraft/api/cannibalization/model.py` and read the location name and country in `repository.py` with the keyword series. No migration, no new table.

- [ ] **C1.** Test first in `backend/tests/api/cannibalization/`: a keyword in a known location returns `location.name` and `location.country_iso`.
- [ ] **C2.** Add the field to the response model and the repository read; regenerate `backend/openapi/v1.json` (the existing command in `backend/check.sh` area; see AGENTS.md "When the API changes").
- [ ] **C3.** Targeted tests: `uv run pytest -n 0 --no-cov backend/tests/api/cannibalization`.

## Part A: notes that belong to a tracked keyword

### Decision: a new table, shaped like `core.page_notes`

A keyword note is "what we decided and changed for this keyword". Options considered:

| Option | Verdict |
|---|---|
| **New table `core.keyword_notes`, same shape as `core.page_notes`** | **Chosen.** No change to a live table, the page-notes code (editor, mentions, drafts, undo) is the template, and a note stays with the keyword whichever screen opens it. |
| One shared `notes` table with `subject_type` and `subject_id` | Rejected for now. It means migrating `core.page_notes` in production and loosening a foreign key that today guarantees the page exists. Revisit if a third kind of note appears. |
| Reuse `core.page_notes` with a `tracked_keyword_id` column | Rejected. A note would have two possible owners and every page query would need a filter. |

**Identity.** A note belongs to `core.tracked_keywords.id`, which is one keyword on one device in one location. That is what the Cannibalization drawer and the Keywords detail page already open (`keywordDetailPath(..., trackedKeywordId)`), so the same notes show on both. A note does not follow a keyword to another device or country; each has its own, which matches how ranks are kept. Task A1 checks that `id` is stable when `config_version` changes (it must be, or notes would orphan).

**Pausing and archiving.** Pausing sets `is_active` false and archiving sets `deleted_at`; neither removes the row. Notes are kept in both cases and are readable while the keyword is paused. A hard delete of a tracked keyword removes its notes (`ON DELETE CASCADE`), because a note about a keyword that no longer exists has nothing to attach to.

### Table (migration `00NN_keyword_notes.py`)

```sql
CREATE TABLE core.keyword_notes (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    workspace_id       uuid NOT NULL,
    project_id         uuid NOT NULL,
    tracked_keyword_id uuid NOT NULL,
    author_id          uuid NOT NULL REFERENCES auth.users(id),
    body               text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000 AND body = btrim(body)),
    mentions           jsonb NOT NULL DEFAULT '[]',
    created_at         timestamptz NOT NULL DEFAULT now(),
    edited_at          timestamptz,
    deleted_at         timestamptz,
    deleted_by         uuid REFERENCES auth.users(id),
    CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
    UNIQUE (id, workspace_id),
    FOREIGN KEY (project_id, workspace_id) REFERENCES core.projects(id, workspace_id) ON DELETE CASCADE,
    FOREIGN KEY (tracked_keyword_id) REFERENCES core.tracked_keywords(id) ON DELETE CASCADE
);

CREATE INDEX keyword_notes_keyword ON core.keyword_notes (project_id, tracked_keyword_id, created_at DESC, id DESC)
    WHERE deleted_at IS NULL;
```

Row-level security through `tenant_isolation("core.keyword_notes")`, grants exactly as migration 0042: `app_api` gets `SELECT, INSERT` and a column grant of `UPDATE` on `body, mentions, edited_at, deleted_at, deleted_by`; no role deletes a row, so Undo is one update and the audit log can always name the note. The worker does not read it. `body` is stored in the same form the page notes use (mentions are plain text in the body; `mentions` records which labels are chips).

### Mentions

Page notes allow `page`, `user`, `issue` and `keyword` mentions. A keyword note allows two:

- `user`: a member of the workspace (same check as page notes).
- `page`: an address of the project (resolved to `core.urls.id` the way `page_note_mentions.py` does). In the drawer the chips of the keyword's own pages come first in the list.

`issue` and `keyword` are refused with `422 mention_not_allowed` (an issue belongs to a page, and a keyword mentioning keywords has no use yet). The slash commands `/issue` and `/keyword` are left out of the web box for keyword notes.

### API

Routes under the existing tracked keyword path, in a new file `backend/src/idraft/api/keywords/keyword_note_routes.py` (service and repository beside it, copying the split of `api/internal_links/page_notes.py` and `page_note_routes.py`):

| Method and path | What | Permission |
|---|---|---|
| `GET /workspaces/{w}/projects/{p}/tracked-keywords/{id}/notes` | Notes newest first, cursor paged like page notes; each has `can_edit` and `can_delete` | `data:read` |
| `POST .../notes` | Add a note | `notes:write` |
| `PATCH .../notes/{note_id}` | Change the body and mentions; sets `edited_at` | `notes:write`, author only |
| `DELETE .../notes/{note_id}` | Mark deleted (soft) | `notes:write`, author or admin, as page notes |
| `POST .../notes/{note_id}/restore` | Undo a delete | same as delete |

`404 not_found` for a keyword that is not in the project. Every write goes to the audit log with the keyword id and the note id, not the body. Limits: 2000 characters, the same per-user rate limit as page notes.

`note_count` on the keyword detail is `count(*) where deleted_at is null` for the keyword, one extra indexed read in `service.py`.

### Tasks

- [ ] **A1.** Read first, change nothing: confirm `tracked_keywords.id` survives a settings change (`config_version` bump) and what pausing and archiving do to it; write the answer in the migration docstring.
- [ ] **A2.** Migration and the Core table `keyword_notes` in `db/tables.py`. Update the lists that name every table (`tests/db/test_tables.py`, `test_grants.py`, `support.py`, the cross-tenant test in `tests/security/test_cross_tenant.py`), as migration 0053 did for its table.
- [ ] **A3.** Schema test in `tests/db/test_keyword_notes_schema.py` modelled on `test_page_notes_schema.py`: the body check, the deleted pair check, no role may `DELETE`, the column grant, tenant isolation, cascade on a hard delete of the tracked keyword.
- [ ] **A4.** Service and repository: add, list (cursor), change, delete, restore, count; author and admin rules copied from page notes.
- [ ] **A5.** Mentions: reuse `page_note_mentions.py` validation for `user` and `page`, refuse the others. Test each allowed and refused type.
- [ ] **A6.** Routes, response models, `include_router`, audit entries. API tests in `tests/api/keywords/test_keyword_notes.py` modelled on `tests/api/internal_links/test_page_notes.py` (permissions, another project's keyword is 404, paging, undo).
- [ ] **A7.** `note_count` on `CannKeywordDetail`; regenerate `openapi/v1.json`.
- [ ] **A8.** Targeted checks: `uv run ruff check`, `ruff format --check`, `mypy` on the touched files, then the new tests with `-n 0 --no-cov`.

## Part B: Search Console numbers for each page of a keyword

### The constraint that shapes the design

On 2026-11-05 the pull dropped the `page` dimension from shape B (docs/18 section 4.2): summing a query over pages counted one search once for every page of the site that showed, so a keyword's impressions read 330 where Google said 92. Rankings therefore reads only rows with `url_id = 0`. The drawer needs the opposite grain, a keyword's numbers **per page**, and it must never be added across pages to make a keyword total. So:

- The per-page numbers go in **their own table**, not into `fp.gsc_search_analytics` with `url_id <> 0`. A reader that forgets the `url_id = 0` filter would silently double count; a separate table cannot be summed by accident.
- **Shares are among the keyword's pages**, not of the keyword's total. The denominator is the sum over the listed pages. This is the honest comparison between your own competing pages and it is what the column header says.
- Shape B (keyword totals) is unchanged. The drawer shows page numbers; the table and Rankings keep their keyword numbers.

### What is pulled, and how much it costs

A new shape for the same pull, **shape E**: dimensions `[date, query, page, device]`, one day at a time, paged by `startRow` like shape B, `web` search type, final days only, with a `dimensionFilterGroup` on `country` equal to the market of the project's tracked keywords. Rows are kept only when:

1. the query matches a tracked keyword (`fp.gsc_queries.matched_keyword_ids` is not empty), and
2. the page address resolves to a row in `core.urls` (a page we know), and
3. the device is `DESKTOP` or `MOBILE` (tablet is dropped, as a tracked keyword has two devices).

Rows for other queries are dropped as the day is read, so the table holds a few rows per tracked keyword per day, not 50,000. Estimate for a project like Eventus: 1,000 tracked keywords, about 2.5 pages each, 2 devices, 16 months: about 2.4 million rows at the extreme, in practice far less because most keywords have no impressions on most days. Monthly partitions, like `fp.gsc_search_analytics`, so the existing maintenance drops old months.

**API budget.** Shape E is one more paged read per day, about two or three requests beyond shape B (the API returns at most about 50,000 rows a day per type). The backfill of 16 months is therefore roughly 480 days times three requests; it runs oldest last, after the latest 28 days, and obeys the same token buckets as shape B (docs/18 section 4.5). Task B6 measures the real request count on one project before the backfill is enabled for all, and the decision to backfill all 16 months or only 90 days (the drawer's longest period) is the owner's after that number. **Recommendation: 90 days at first**, because the drawer never shows more.

### Table (migration `00NN_gsc_keyword_pages.py`)

```sql
CREATE TABLE fp.gsc_keyword_pages (
    integration_id uuid NOT NULL,
    metric_date    date NOT NULL,
    query_hash     bytea NOT NULL,
    url_id         bigint NOT NULL REFERENCES core.urls(id),
    device         text NOT NULL CHECK (device IN ('desktop', 'mobile')),
    workspace_id   uuid NOT NULL,
    project_id     uuid NOT NULL,
    clicks         integer NOT NULL,
    impressions    integer NOT NULL,
    position_sum   numeric(14,2) NOT NULL,
    data_state     text NOT NULL,
    ingested_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (integration_id, metric_date, query_hash, url_id, device),
    FOREIGN KEY (integration_id, workspace_id) REFERENCES core.integrations(id, workspace_id) ON DELETE CASCADE
) PARTITION BY RANGE (metric_date);
```

Created as a partitioned table with the same registration, row-level security and grants as `fp.gsc_search_analytics` (copy migration 0015 and the partition registration it uses). The worker writes; the API reads. `data_state` has the same meaning as the shape B column (`fresh` or `final`); readers use final rows only. Country is not stored: the pull filters to one country, and the column is added later if a project tracks several markets (note in the docstring, not built).

### Read

`api/cannibalization/repository.py` gets one read: for a tracked keyword, device and window, sum `clicks`, `impressions` and `position_sum` per `url_id` over final days, joined through `fp.gsc_queries` on the keyword's query hash (the same join Rankings uses, docs/18 section 4.9). `service.py` adds the five fields to each `CannPage`, and `search_console.state`:

- `not_connected`: no active property on a healthy connection (same test as `gsc_repository.py`).
- `pending`: the pull has not yet stored the final days that end on the latest final day for shape E.
- `ok`: the sums. A page with no rows is 0 and 0 and `position` null.

`position` is `position_sum / impressions`, null when impressions are 0. Shares are computed in `model.py` (pure, unit tested): impressions over the sum of the listed pages, 0 when the sum is 0.

### Tasks

- [ ] **B1.** Read first: `collectors/gsc_sync.py` (shape B loop and the page-total step as the model), `gsc_store.py` (`replace_day`), `gsc_plan.py` and `gsc_limits.py` (budgets), `api/keywords/gsc_repository.py` (the join and the three states). Write down where shape E plugs in.
- [ ] **B2.** Migration and Core table `gsc_keyword_pages`, partition registration, the lists that name every table. Schema test: the primary key, the device check, tenant isolation, cascade from the integration.
- [ ] **B3.** Pure filter in `collectors/`: given the API rows of a day, the set of tracked query hashes and the `url_id` map, return the rows to keep. Unit tests with hand written rows: a tracked query kept, an untracked one dropped, an unknown page dropped, a tablet row dropped, a query that matches two tracked keywords kept once.
- [ ] **B4.** Shape E request and the day writer (`replace_day` pattern: the whole day is replaced, so a re-pull never doubles). Test against the fake Google used for shape B.
- [ ] **B5.** Wire it into `gsc_sync` after shape B for the same day, with its own `backfill_state` marker so a pull that stopped between shapes resumes at the right one. Test: stop after shape B, resume, shape E fills without refetching B.
- [ ] **B6.** Measure on one real project (Eventus), read only: count the shape E requests and rows for 3 days and report the number to the owner before any backfill runs. Do not enable the 16 month backfill.
- [ ] **B7.** Per page read, `model.py` shares, `CannPage` fields and `search_console` block; `openapi/v1.json`. Tests: shares sum to 1 over the listed pages, a page with no rows is 0, the three states, a keyword whose pages have different devices only reads its own device.
- [ ] **B8.** Targeted checks as in A8, plus `tests/collectors` for the new filter and writer.

## Risks and open points

- **Search Console hides rare queries.** Anonymized queries are not in shape E either, so a keyword with few searches may show no page rows even when it has impressions. The drawer says "n/a" for position and shows 0, and the column header tooltip says rare searches are hidden by Google (web wording task).
- **Country filter.** One country per project is assumed (Eventus is India). A project with keywords in two countries needs the country in the key; the plan leaves a docstring note and does not build it.
- **Impression share is among your pages.** It will not match a "share of the keyword" figure from Search Console's own UI, and the tooltip must say so.
- **Notes and permissions.** `notes:write` is the page-notes permission. If the owner wants keyword notes limited to a smaller role, that is a one line change in the route dependency, decided before A6.
- **Backfill size** is the owner's decision after B6.

## Web follow-ups (separate plans, after each part lands)

1. **After C:** add the location badge to the drawer header; remove the preview's hard coded "India".
2. **After A:** a Notes tab in `keyword-inspector.tsx` that reuses `NoteEditor`, `NoteItem` and the draft store from `features/internal-links/inspector/` through a small adapter (the page tab passes a page id and crawl context; the keyword tab passes the tracked keyword id and no issue or keyword helpers), `lib/pages/notes.ts` copied into `lib/keywords/notes.ts` for the new routes, MSW handlers and fixtures, and the count badge from `note_count`. The same tab is then offered on the Keywords detail page.
3. **After B:** the Impressions, Impr. share, Clicks, Clicks share and Avg position columns in `inspector-pages.tsx`, "n/a" states for `pending` and `not_connected` (with a link to the connection page), and the preview's sample numbers replaced by the real shape.
