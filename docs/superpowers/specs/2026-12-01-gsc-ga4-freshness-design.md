# Search Console and GA4 freshness: Sync now, fresh days, all GA4 traffic

Status: for the owner's review. Written 2026-12-01 on branch `feat/sync-now` (worktree `.claude/worktrees/sync-now`, cut from origin/develop d86bbc76). The design was approved in conversation on 2026-12-01; this file records it with the details the plans need.
Related: [18-first-party-integrations.md](../../18-first-party-integrations.md) sections 4.4, 4.9, 7 and 13, [19-api-specification.md](../../19-api-specification.md) section 3.10, [24-page-templates.md](../../design-system/24-page-templates.md) section 9.12, the specs `2026-11-26-page-search-and-monitoring-design.md` and the plan `2026-11-26-ai-wp-69-ga4-referrals.md`.

Plans (one per slice, written when its turn comes): `docs/superpowers/plans/2026-12-01-sync-now.md`, then `-gsc-fresh-days.md`, then `-ga4-traffic.md`.

## 1. Summary

The owner asked for daily automatic refresh of all Search Console and GA4 data, a Sync now button, and no stale data.

Google sets the floor on freshness. Fresh Search Console numbers are a few hours behind at Google. GA4's current day is partial and its recent days are restated. So the goal is: every screen shows data as fresh as Google gives it, says when it was last synced, and lets a person ask for a sync.

Three slices, built in this order:

1. **Sync now and real sync status** for both products, on the data that exists today.
2. **Search Console fresh days:** the days Google has not finalised yet are stored and shown, marked as able to change.
3. **GA4 all traffic and a Traffic page:** every channel is stored, not only AI assistants, and a new screen shows it.

No provider cost in any slice: Search Console and GA4 calls are free and bounded by quota.

## 2. What exists today (origin/develop d86bbc76)

| Piece | State |
|---|---|
| Search Console daily sync | Built. Schedule "Daily Search Console sync", 09:00 Pacific Time, one per property (`collectors/gsc_plan.py`). Final data only (`collectors/gsc_sync.py`): the newest stored day is two to three days old. |
| Search Console backfill | Built. The latest 28 final days first, then 16 months oldest first, resumed from `fp.integrations.backfill_state["gsc"]`. A failed pass waits 15, 30, then 60 minutes. |
| Per-page totals and tracked page detail | Built (`gsc_pages.py`, `gsc_page_detail.py`). Final data only. |
| GA4 daily sync | Built. Schedule "Daily GA4 sync", 06:00 Pacific Time (`collectors/ga4_plan.py`). One `runReport` of every row by date, source, medium, manual source and channel; only rows from AI assistants are stored, in `fp.ai_referral_daily` (`collectors/ga4_sync.py`). First run 90 days, later runs the last 3 days, always ending yesterday. |
| Planner ticks | `gsc_plan` and `ga4_plan` run every 60 seconds in the worker and send what is due or unfinished. |
| Starting a sync by hand | Not possible. `api/schemas/integrations.py` says: "There is no route to start a sync by hand." |
| Sync status in the API | `Integration.sync` (`IntegrationSync`) for a Search Console property: phase, window, days and rows stored, failures, retry time, next sync. Null for GA4. |
| Sync status in the web app | `features/integrations/sync-section.tsx` shows fixed words ("Never", "Not started") and does not read `Integration.sync`. |
| Manual run pattern | Check now (`api/operations/runs.py`): the API records a run, the planner picks it up within a minute, a second request is refused while one is pending. Permission `RUNS_TRIGGER`. |

## 3. Decisions

| ID | Decision | Reason |
|---|---|---|
| D1 | Sync now records a request on the integration row. The planner tick sends the sync message within 60 seconds. | Same path as the daily schedule and Check now, so the existing dedupe key (`gsc_sync:{id}`, `ga4_sync:{id}`) applies. Calling Google inside the request would time out on a backfill. Enqueueing from the API adds a queue dependency the API does not have. |
| D2 | Two new columns on `fp.integrations`: `sync_requested_at` and `last_attempt_at` (both `timestamptz`, null by default). A pass writes `last_attempt_at` when it ends, whether it succeeded or failed. | A request is pending while `sync_requested_at` is later than `last_attempt_at`. No new table, and the planner reads one row it already reads. |
| D3 | A press is refused with `409 sync_pending` while a request is pending, unless the request is older than 15 minutes. | A queue handler may run 8 minutes at most. A request still unanswered after 15 minutes means the worker did not take it, and the person must be able to ask again. |
| D4 | A press within 5 minutes of the last attempt is refused with `429 sync_cooldown` and a `Retry-After` header. | Google would return the same numbers. GA4 allows 14,000 tokens per property per hour, and repeated presses must not use them up. |
| D5 | A manual request clears the wait left by a failed pass (`retry_after`). | A person asked; the backoff is for the unattended retry. One attempt is made, and a new failure starts the wait again. |
| D6 | A property that needs a new Google sign-in, is disabled, can no longer be read by the Google account, or belongs to a paused project is refused with `409 sync_unavailable` and a reason. | The sync could not run, and the answer must say why, not sit pending. |
| D7 | Permission is `RUNS_TRIGGER`, the one Check now uses. | The same people already start paid checks; a free sync needs no stricter rule. |
| D8 | A new block `Integration.refresh` for both kinds: `state` (`idle`, `pending`, `stalled`, `failed`, `importing`; `stalled` is a request older than 15 minutes that no sync answered, D3; `importing` is a first import still running, section 4.3), `requested_at`, `last_attempt_at`, `data_through`, `next_sync_at`, `retry_after`, `cooldown_until`. `Integration.sync` stays as it is for Search Console. | GA4 has no status today. One shape for both lets one web control serve every screen. |
| D9 | The Integrations sync strip reads real values, and each product has a Sync now button beside its status. GA4 gets its own strip: last sync, data through, covered since, next sync. | The strip's labels exist already; only the values are fixed words. |
| D10 | One shared control, "Synced 2 h ago" with a Sync now button, in the header of Keywords, Monitoring, Internal links (Search Console) and the AI traffic card (GA4). It reads the project's integrations query, polls every 5 seconds while a request is pending, and reloads the screen's data when the request ends. Without `RUNS_TRIGGER` it shows the time and no button. With no property linked it is not shown. | The owner chose Integrations plus data screens. One component and one query keep the four places the same. |
| D11 | The shared control is built in the real app from existing components, with no design preview mock first. | It is one line of text and one button of the existing kind. The owner sees it in screenshots at 1280 by 720 before the slice is merged. |
| D12 | Each Search Console pass also pulls the days after the latest final day, through today in Pacific Time, with `dataState=all`, and stores them with `data_state = 'all'`. They are replaced on every run, and by the final pull when Google finalises the day. | Doc 18 section 4.4 specifies this tier. It brings the newest day from two to three days old to a few hours old. |
| D13 | The check that skips a stored day counts only days stored as final. | A fresh day that is skipped as "already stored" would never be replaced by its final numbers. |
| D14 | `data_state` is added to `fp.gsc_page_daily` and to the tracked page history rows. `fp.gsc_search_analytics` has it already. | A reader must be able to leave fresh days out. |
| D15 | Readers that sum a fixed window, compare periods, give a verdict or raise an alert use final days only. Charts and day-by-day series include fresh days, drawn with the mark "Fresh, may still change". Section 5.2 lists every reader. | Fresh days undercount. Summed or compared, they would show drops that are not real. Doc 18 section 4.9 already keeps them out of the Rankings window. |
| D16 | Search Console scope of this work: the `web` search type, queries by country and device, per-page totals, tracked page detail. Not included: image, video, news and Discover, hourly totals, the URL inspection schedule. | Those are separate features with their own storage. None is needed for the screens that exist. |
| D17 | All GA4 rows the daily report already returns are stored, in a new table `fp.ga4_traffic_daily`, summed to date, channel, source and medium. `fp.ai_referral_daily` stays as it is. | The run downloads every channel today and keeps only the AI rows. Storing the rest costs no Google call. |
| D18 | A second report per run, by date, landing page and channel. Only pages that `core.urls` knows are kept, with `landing_url_id` set. | The Traffic page lists landing pages. Keeping known pages only bounds the rows, as the Search Console page pull does. |
| D19 | The GA4 run ends today, not yesterday. Today's rows are stored with `data_state = 'partial'`. "Today" is the property's own day: the property's time zone is read once from the Analytics Admin API (`properties.get`, field `timeZone`) and kept in `backfill_state["ga4"]`. | GA4 dates are property-local. Without the time zone a row cannot be told as partial. UNVERIFIED against a real account until the first live run; the plan starts with that check. |
| D20 | A GA4 run that stops part-way still stores nothing, and both reports are replaced in one transaction. | The rule exists today and keeps the two tables consistent with each other. |
| D21 | New route `GET {P}/fp/traffic`: `window`, `group_by` (`channel`, `source`, `landing_page`), each value with the previous window of the same length beside it. `meta` says `connected`, `last_success_at`, `data_through` and whether the last day is partial. | The shape of `GET {P}/fp/ai-referrals`, which the web app already reads. |
| D22 | The Traffic page is mocked in the design preview first, reviewed by the owner, then built in the real app. Its place in the sidebar is decided in the mock. | The project's rule for new screens. Changed on 2026-12-01 by the owner ("complete all plans"): built directly in the real app, with no separate design preview mock; the owner reviews it in the running app (plan 2026-12-01-ga4-traffic). |
| D23 | The daily run times stay: GA4 06:00, Search Console 09:00 Pacific Time. | `Cadence` has daily, weekly and monthly only. Between daily runs, freshness comes from Sync now. A run every few hours is a later change if the owner asks. |

## 4. Slice 1: Sync now and sync status

### 4.1 Data

Migration `0049_integration_sync_requests`: adds `sync_requested_at` and `last_attempt_at` to `fp.integrations`. The API role gets `UPDATE (sync_requested_at)`; the worker role gets `UPDATE (last_attempt_at)`. Both follow the column-grant rules of doc 04 section 13.1.

### 4.2 Route

`POST /api/v1/projects/{project_id}/integrations/{integration_id}/sync`, permission `RUNS_TRIGGER`, answers `202` with the integration (its `refresh.state` is `pending`).

| Answer | When |
|---|---|
| `202` | The request was recorded. |
| `404 not_found` | The integration is not the project's, or is not `gsc` or `ga4`. |
| `409 sync_pending` | A request is pending and is less than 15 minutes old (D3), or the property's first import is still running. |
| `409 sync_unavailable` | `reason` is `reauth_required`, `disabled`, `property_error` or `project_paused` (D6). |
| `429 sync_cooldown` | The last attempt ended less than 5 minutes ago; `Retry-After` in seconds (D4). |

The request is written under a row lock, so two presses at once cannot both pass. It is recorded in the audit log like other manual runs.

### 4.3 Planner and worker

- `gsc_plan.plan_syncs` and `ga4_plan.plan_syncs` gain a third list beside "due" and "unfinished": integrations whose `sync_requested_at` is later than `last_attempt_at`. For these the retry wait is ignored (D5).
- The worker's two queue handlers set `last_attempt_at` when a pass ends, in a `finally`, so every outcome closes the request. The queue's dedupe key is held while a message waits or runs and is cleared after the handler returns, so a requested property is never queued twice.
- While a property's first import is not finished, the planner already runs its passes back to back. Such a property reads as `importing` and a press is refused with `409 sync_pending`: there is nothing more to ask for, and without this rule every pass end would start a cool-down for hours after connecting. A first import that failed reads as `failed` and can be asked again.

### 4.4 API read

`Integration.refresh` (D8), built in `api/integrations/routes.py` beside `_sync`:

- `state`: `pending` when a request is open and less than 15 minutes old; `stalled` when it is open and older; `failed` when the last pass failed and no request is open; `importing` when the first import is not finished and has not failed; `idle` otherwise. The route decides with the same function, so the control and the route cannot disagree.
- `data_through`: Search Console `window_end` (and the fresh day after slice 2); GA4 `through`.
- `next_sync_at`: from the property's schedule row, for both workloads.
- `cooldown_until`: `last_attempt_at` plus 5 minutes, or null when it has passed.

OpenAPI (`backend/openapi/v1.json`), doc 19 and the web client are regenerated in the same task.

### 4.5 Web

- `features/integrations/sync-section.tsx` reads `Integration.sync` and `Integration.refresh`: last sync, coverage, rows, next sync, with the fixed words kept only for a property that has never synced. A failed state says so with the retry time.
- A GA4 strip of the same component (D9).
- A new `SyncStatus` control in `components/app/status/` used by the Integrations sections and the four headers of D10.
- A press that is refused shows the reason in words: already running, wait N minutes, sign in to Google again (with the link to Integrations).
- Words in `messages/en.json`; no em-dashes; the project's design-system rules outrank the taste skill's defaults.

### 4.6 Tests

- Backend: route answers of 4.2 against the fake Google and a real Postgres; planner sends a requested property once and ignores `retry_after`; a pass sets `last_attempt_at`; cross-tenant test for the route; grants test for the two columns.
- Web: the strip with real values, each refusal's words, the control's three states, polling stops when the request ends, a reader sees no button.
- All targeted and serial (owner rule): `pytest -n 0 --no-cov <path>`, `vitest --maxWorkers=1 <path>`.

## 5. Slice 2: Search Console fresh days

### 5.1 Pull

After the final days of a pass (`_Pass.run`), for each day after the latest final day through today (Pacific Time):

1. Shape B (`[date, query, country, device]`) with `dataState=all`, stored in `fp.gsc_search_analytics` with `data_state = 'all'`.
2. The page totals call (`[date, page]`) with `dataState=all`, stored in `fp.gsc_page_daily` with `data_state = 'all'`.
3. For tracked pages, the same days of the page history.

Each day is replaced as a whole, as final days are. `PullState` gains `fresh_through` (the newest fresh day stored), with no version change: a state without it reads as none. The pass budget still bounds the work; fresh days come after final days, so a short budget never delays a final day.

When the final probe later reports one of these days, the pass replaces it with final numbers (D13).

Expected cost per run: two to three fresh days, each a few calls. The call budgets of `gsc_limits.py` are unchanged.

### 5.2 Readers

As built (plan 2026-12-01-gsc-fresh-days, decisions P9 to P11). Every reader below names final days with an explicit `data_state = 'final'` condition in its own query, except the one that shows fresh days.

| Reader | Module | Fresh days |
|---|---|---|
| Rankings clicks and impressions (28 days) | `api/keywords/gsc_repository.py` | Left out (final-only) |
| Keyword detail Search Console trend | `api/keywords/gsc_repository.py`, web `features/rankings/gsc-trend.ts` | Left out (final-only). Deviation from the first draft of this spec (plan decision P9): the trend is seven 4-day buckets of the final window, compared three against three, and no daily keyword series exists; a fresh day cannot join a bucket without breaking "the buckets add up to the totals". `gsc-trend.ts` does not change |
| Page search tiles, change and verdict | `api/fp/pages_repository.py` (`totals`, `clicks_by_day`) | Left out (final-only) |
| Page search breakdown coverage | `api/fp/pages_repository.py` | Left out (final-only) |
| Page search charts | `api/fp/pages_repository.py` (`series` final-only, `fresh_series` the only reader of `data_state = 'all'`), `api/fp/page_search.py`, web `features/page-search/series.ts`, `panel/metric-charts.tsx` | Shown, marked (see below) |
| Monitoring numbers, trend and suggestions | `api/fp/pages_repository.py` (`suggestions`) | Left out (final-only) |
| Tier suggestions and Pages table clicks | `collectors/gsc_pages.py` (`page_clicks`), `api/internal_links/suggestions.py`, `extras.py` | Left out (final-only) |
| Internal links clicks (`gsc_window`) and sort | `api/internal_links/extras.py`, `page_sort.py` | Left out (final-only) |
| Internal links page drawer daily read (`page_search_daily`) | `api/internal_links/extras.py` | Left out (final-only): a fixed 28-day final window that is summed (plan decision P9) |
| Issues rules (`_has_clicks`) | `api/issues/rules.py` | Left out (final-only) |

Fresh days are never summed or compared. Only the page search series shows them: each is a `SeriesPoint` with `provisional: true`, appended after the period's last day and only when the period ends on the last final day (plan decision P10); the default period (the last full calendar month) usually ends earlier and has no tail. `current`, `previous` and `health` are summed from final rows only, never from the series.

New fields (plan decision P11):

| Field | Meaning |
|---|---|
| `SeriesPoint.provisional: bool` | Always sent. True for a fresh day, false for a final day |
| `PageSearchMeta.first_provisional_date: date \| null` | The first fresh day of the series; null when the series has none |
| `IntegrationRefresh.fresh_through: date \| null` | Search Console only: the newest fresh day stored; null when it is not after `data_through` (and for GA4). `data_through` keeps its meaning, the latest final day |

Google behaviour that was never checked against a live call is UNVERIFIED and listed in doc 18 section 4.4: that `dataState = all` with `byProperty` and `[date]` returns the current partial day, the JSON key of `first_incomplete_date`, the completeness of the `[date, page]` call for fresh days, and when Google finalises a day.

### 5.3 Web

Fresh points are drawn as the design system's provisional series (doc 15), with the legend "Fresh, may still change". The line starts from the last final day so it is not broken, but that joining day is a final day: it has no marker, tooltip row, table cell or CSV value in the fresh column. `Integration.refresh.data_through` stays the latest final day; the Sync control tooltip names the fresh day through `refresh.fresh_through`.

## 6. Slice 3: GA4 all traffic and the Traffic page

### 6.1 Storage

`fp.ga4_traffic_daily`: `integration_id`, `metric_date`, `channel_group`, `source`, `medium`, `landing_url_id` (0 for "all pages"), `workspace_id`, `project_id`, `sessions`, `engaged_sessions`, `key_events`, `revenue`, `data_state` (`final`, `partial`), `ingested_at`. Primary key on the first six columns. Row-level security, composite foreign key to the integration and grants as `fp.ai_referral_daily` has. Rows with `landing_url_id = 0` come from the first report; rows with a page come from the second (D17, D18). Totals are read from the `landing_url_id = 0` rows only, never by adding pages.

### 6.2 Pull

- Report 1: unchanged request. All rows are summed to date, channel, source and medium and stored. The AI classification and `fp.ai_referral_daily` are unchanged.
- Report 2: `date`, landing page, channel, with the same four metrics. A landing page is resolved against `core.urls` with the project's primary domain; unknown pages are dropped and counted in the run's log line.
- Window: 90 days on the first run, the last 3 days after, through today (D19). A state of the current version that has no traffic rows yet pulls the 90 days once more: the `backfill_state["ga4"]` version goes to 2.
- The quota floor (30% of the hourly tokens) and the 5-minute pass budget stay. Two reports must fit under both; a run that cannot finish stores nothing (D20).

### 6.3 Route

`GET {P}/fp/traffic` (D21), in `api/fp/routes.py` beside the AI referrals route, with the OpenAPI contract and doc 19 written before the code.

### 6.4 Traffic page

Built directly in the real app, with no design preview mock (D22 as changed on 2026-12-01 by the owner's "complete all plans" instruction). The plan settles: the sidebar place, the tiles (sessions, engaged sessions, engagement rate, key events, revenue), the daily chart by channel, the channel and source table, the landing page table, and the partial-day mark. The table must be reachable at 1280 by 720 without the header taking half the page. The page carries the shared `SyncStatus` control.

### 6.5 As built

Backend built on 2026-12-01 (plan 2026-12-01-ga4-traffic, tasks 1 to 6); the details are in doc 18 section 7.7 and doc 19 section 3.10:

- Storage as 6.1 (migration 0051). Report 1 is stored in full; report 2 stores the pages `core.urls` knows with `source` and `medium` empty.
- D20 holds for report 1 and the AI table: a run that cannot finish them stores nothing. Report 2 degrades on its own (no primary domain, quota under the floor, time spent, a quota, availability or response error): it is skipped and the run still stores report 1, so landing page rows may be older than the totals (`meta.landing_pages_through`).
- The run ends today in the property's time zone (read once, Pacific Time while unknown); today is stored `partial` and left out of totals and comparisons. `Ga4PullState` is version 2 (`traffic_since`, `landing_through`, `time_zone`); version 1 is read and re-pulls the 90 days once.
- The route has `from`, `to` (at most 92 days), `group_by` and `limit`, and answers `totals`, `series` and `rows` (the contract is larger than D21 names).
- The Traffic page is built directly in the real app (doc 20 section 5.5a); its details are to confirm against the built page.
- UNVERIFIED against a live Google account: the `timeZone` answer, the `orderBys` request, the `landingPage` values, that the current day is returned, and the token cost of report 2.

## 7. Order and rules of the build

- Slice 1 is built on `feat/sync-now`. Slices 2 and 3 each get their own branch and worktree, cut from origin/develop after the slice before is merged.
- Everything lands in `develop`. Nothing is released until the owner says so (`infra/ship.sh`).
- Sonnet subagents, one at a time, one task each, tests first, an independent Sonnet review after each task.
- Targeted, serial checks only. One web build at the end of a slice that touches build-relevant code.
- A worktree is removed as soon as its branch is merged.

## 8. Open points

1. The main checkout is on a local `develop` 381 commits behind origin/develop, with uncommitted design preview files of other sessions. The Traffic page mock (slice 3) needs the owner's word on when that checkout is brought up to date.
2. Whether the worker on the VPS is running its `gsc_plan` and `ga4_plan` ticks, and when the last sync landed, was not checked. Slice 1 makes this visible in the app.
3. D19 (`properties.get` returns `timeZone` under `analytics.readonly`) and the landing page dimension's exact form are UNVERIFIED until a live call. Slice 3's plan starts with that check in its first live run (its decisions P5 and P6 make a wrong answer cost nothing but a fallback); it is still UNVERIFIED.
