# Monthly collection by default: design

Date: 2026-12-05. Status: owner decisions taken in chat; not built.

## 1. Goal

Rank checks, keyword metrics and the site crawl run once a month by default, on one day per project: the day the project's first keyword was added and checked. Runs are queued between 00:00 and 09:00 project time.

Google AI Overview moves off the rank check onto its own check every second day, with the AI prompts. AI prompts (every second day), Search Console and GA4 (daily), site footprint (monthly slot) and the system jobs are unchanged.

## 2. Owner decisions (2026-12-05)

| Question | Decision |
|---|---|
| Default cadence for ranks, metrics and crawl | Monthly |
| Which day of the month | The project's anchor day: the project-local date of the first keyword's first check |
| Window | 00:00 to 09:00, project time zone (Indian projects get IST) |
| Anchor on the 29th, 30th or 31st | The 28th (monthly schedules allow 1 to 28 in code and database) |
| Crawl day | The same anchor day. A project with a website and no keywords yet uses the day the website was added |
| Existing projects | Move all to monthly, including Eventus Security (daily rank checks today) |
| AI prompts | Unchanged: every second day, all platforms |
| Google AI Overview | Every second day with the AI prompts, from its own depth-10 check. Used for the AI Overview only: it never writes ranks |
| Search Console and GA4 | Unchanged: daily sync |
| Site footprint | Unchanged: monthly, on its own day (1 to 28, picked from the project id), from 01:00 to 04:00 project time, only when the project switches it on (`collectors/footprint_schedule.py`) |

Recommendations from the orchestrator, accepted unless the owner says otherwise:

- Every scheduled monthly run checks every keyword at depth 100, whatever its depth profile. The `weekly` and `weekly_light` profiles (check only on the deep-check weekday) would almost never fall on the anchor day, so they are no longer offered for new keywords; existing rows keep working.
- Drop confirmations stay: up to 2 re-checks within a day when a keyword loses a rank.
- A keyword added after the anchor day still gets its first check straight away (planner tick), then joins the monthly run.
- People can still change the cadence in settings: ranks and metrics daily, weekly or monthly; crawl weekly, every two weeks, monthly or off.

## 3. What exists today (verified in code, `backend/src/idraft/`)

| Workload | Today | Where |
|---|---|---|
| Rank checks | Daily, 02:00 project time, 6 h window, made with the first tracked keyword | `keywords/writer.py:575-625` (`RankSchedule`, `ensure_rank_schedule`) |
| Keyword metrics | Monthly on the 20th, 03:00, 2 h, live, `stale_days` 25 | `keywords/writer.py:38-50,530-572` (`MetricsSchedule`, `ensure_metrics_schedule`) |
| Site crawl | Project setting `internal_links.schedule`, default weekly; an interval (7, 14 or 28 days), due in a 1 h slot between 01:00 and 05:00 picked from the project id. Off in production code until `CRAWLS_ENABLED` | `crawl/schedule.py:20-69`, `collectors/crawl_runs.py` |
| Depth | Every profile depth 100; `weekly` profiles only on `projects.deep_check_weekday` | `ranks/depth.py:15-23`, `collectors/seo_rank.py:270-286` |
| Monthly day range | 1 to 28 | `domain/schedules.py:18,56`, migration `0007_schedule_days.py` |
| Window length | 1 to 24 hours | migration `0004_operations.py:75` |

## 4. Design

### 4.1 Anchor day

- New project: the project-local date when the first tracked keyword is written (its first check runs on the next planner tick, the same day). Day of month clamped to 28.
- Existing project (migration): the project-local date of the project's earliest rank check; if none, the earliest tracked keyword `created_at`; clamped to 28.
- Crawl with no keywords yet: the project-local date the website was added, clamped to 28.

Where it is held is an implementation choice, but there must be one source of truth that the rank schedule, the metrics schedule and the crawl all read. The `month_day` of the rank schedule is the obvious candidate; a project column is the alternative if the crawl cannot read schedules cleanly.

### 4.2 Schedules

- `ensure_rank_schedule`: cadence monthly, `month_day` = anchor, window 00:00 for 9 h, standard queue, selector all. Name "Monthly rank checks".
- `ensure_metrics_schedule`: cadence monthly, `month_day` = anchor, window 00:00 for 9 h, live, `stale_days` 25.
- Crawl: monthly becomes "on the anchor day", not "every 28 days"; the slot moves into 00:00 to 09:00 (still spread by project id). Weekly and every two weeks keep their intervals, in the same window. Default setting: monthly.
- Depth: a scheduled run whose cadence is not daily checks depth 100 for every profile. New keywords cannot take `weekly` or `weekly_light`.

### 4.3 Migration of existing projects

One Alembic migration:

- Every live `seo_rank` and `keyword_metrics` schedule: cadence monthly, `month_day` = the project's anchor, window 00:00, 9 h, name updated, `next_run_at` recomputed to the next anchor day at 00:00 project time.
- Every project's `internal_links.schedule`: monthly (including ones set to weekly). `off` stays `off`.
- Reversible `downgrade` back to daily 02:00 for 6 h and the 20th for metrics.

Effect on Eventus Security: anchor is its first rank check (about 2026-11-24, so the 24th); the next rank run is 2026-12-24 at 00:00 IST.

### 4.4 Web

- Project settings, schedule section: monthly is the default; the anchor day and the 00:00 to 09:00 window are shown; cadence choices stay.
- Internal links settings: crawl default monthly.
- Copy that says "daily" for rank checks (`messages/en.json`, rank help texts, the Keywords page) takes the cadence as a value. Words checked against `docs/glossary/final-list.md`.
- Depth profile choice: the weekly profiles are not offered for new keywords.
- Design preview mirrors every visible change (AGENTS.md).

### 4.5 Google AI Overview every second day

Today the AI Overview has no schedule of its own: the rank task asks for it (`load_async_ai_overview`, `providers/dataforseo/serp.py:67-93`) and `collectors/ai_overview_ingest.py` reads it from the rank payload into `tracked_keyword_state.aio_*` and the AI Overview pages (`api/ai/aio_summary.py`). Monthly ranks would make it monthly, so it gets its own check:

- What: one Google organic SERP task per active tracked keyword (per device), depth 10, `load_async_ai_overview: true`, no poisoned-results pass. 2 units, $0.0012 a check.
- When: every second day on the AI prompts' rhythm (same anchor day, window 01:00 for 8 h, standard queue), as its own schedule so its cost and runs show apart.
- Who: only projects with the `google_ai_overview` engine switched on (`ai_project_engines`), only keywords whose text the SERP endpoint takes.
- What it writes: the AI Overview facts only (presence, cited, citations), into the same tables the AI Overview pages read today. It writes no rank observation, no SERP snapshot rank, no rank event and no drop confirmation, so a keyword ranked 15 is never seen as dropped.
- Single source: the monthly rank task stops asking for the AI Overview, so the overview has one source and is not paid twice. A project with the engine off has no AI Overview data, as today.
- Cost: 365 / 24 = 15.2 checks a month x $0.0012 = about $0.018 per keyword a month; 1,000 keywords about $18.
- Implementation choice for the backend session: a new workload or a `seo_rank` selector with its own ingest path. The enum already holds an unbuilt `ai_mode_keyword` (Google AI Mode, a different product): do not reuse it for this.

### 4.6 Docs

`docs/09`, `docs/21`, `docs/27` (rank cost falls to 1 check a month: 10 x $0.0006 + poison $0.0006 = $0.0066 per keyword a month with no AI Overview surcharge, plus the AI Overview check of section 4.5 at about $0.018), `docs/06` section 2.2.

## 5. Risks

- Monthly rank history is thin: a 90-day chart shows about 3 points, and movement arrows and rank-drop alerts become month over month. The owner accepts this by choosing monthly; the cadence setting remains for daily.
- Metrics on an early anchor day get the previous month's Google data (Google updates mid-month; the old 20th was chosen for that). Accepted.
- Moving Eventus to monthly stops its daily history at the migration; its next check is the 24th.
- The AI Overview check must never reach the rank readers: a test seeds an AI Overview check with a keyword absent from its top 10 and asserts no rank row, rank event or drop confirmation is made.
- The AI Overview pages compare runs over time; their history now has a point every second day instead of daily. Charts and wording that say "daily" there change too.

## 6. Not changed

AI prompt cadence, Search Console, GA4, site footprint, system jobs, check now, first check of a new keyword.
