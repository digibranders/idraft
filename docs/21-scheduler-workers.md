# 21. Scheduler and Workers

Status: Draft for architecture freeze
Last updated: 2026-09-30
Related: [03-system-architecture.md](03-system-architecture.md) sections 5 to 7, [04-data-model.md](04-data-model.md) section 11.2, [05-provider-integrations.md](05-provider-integrations.md), [06-dataforseo-seo-integration.md](06-dataforseo-seo-integration.md), [07-dataforseo-ai-integration.md](07-dataforseo-ai-integration.md), [ADR-022](adr/ADR-022-python-backend-simplified-platform.md)

## 1. Principles

1. **PostgreSQL is the ledger, Redis is the transport.** Every unit of paid work is a row in `ops.collection_tasks` before anything is sent to a provider. Taskiq messages carry task ids, not state. If Redis is wiped, a reconciliation sweep rebuilds all in-flight work from PostgreSQL.
2. **Plan once, submit in batches, fetch on poll.** The planner creates tasks for a whole run in one transaction. A dispatcher submits due tasks in provider-sized batches. Readiness is polling only (section 8.1): `tasks_ready` every 60 s, plus the id sweeper.
3. **Idempotent everywhere.** Planning, submission, fetch, ingest, and rollups can each run twice without double cost or duplicate rows.
4. **Spend is checked before it happens.** Every run gets a cost estimate and a budget check before its first task is submitted.
5. **Two queues.** `collect` (provider calls) and `process` (ingest, extraction, analytics, maintenance) are split by resource profile and consumed by one worker process. Priority is applied by the dispatcher's enqueue order. See [03-system-architecture.md](03-system-architecture.md) section 6.

## 2. Workloads and default cadences

| Workload | Subject | Default cadence | Default window (project local time) | Provider mode |
|---|---|---|---|---|
| `seo_rank` | tracked keyword | monthly on the project's anchor day, at depth 100 (every scheduled run that is not daily checks depth 100 for every profile; daily and weekly stay choices in the project settings; the `weekly` profiles are refused for new keywords and check only on `deep_check_weekday` under a daily cadence; [06](06-dataforseo-seo-integration.md) section 2.2, `backend/src/idraft/ranks/depth.py`; decision of 2026-12-05) | 00:00, 9 hours | standard queue |
| `ai_overview` | tracked keyword x device (Google organic SERP at depth 10 with the async AI Overview; writes no rank) | every second day with the AI prompts (cadence `every_two_days`, the project's AI anchor day; only with the `google_ai_overview` platform on; [06](06-dataforseo-seo-integration.md) section 5.5, `backend/src/idraft/ai/schedule.py`, `collectors/ai_overview_checks.py`; 2026-12-05) | 01:00, 8 hours | standard queue |
| `ai_prompt` | prompt version x engine x country (one answer each; replicates are not built) | every second day from the day the project starts (one schedule with the cadence `every_two_days` and an anchor day; 2026-12-04; base plan at most 150 prompts; `backend/src/idraft/ai/schedule.py:1-85`) | 01:00, 8 hours | standard queue |
| `ai_mode_keyword` (not built) | tracked keyword (opt-in groups) | weekly | 01:00, 8 hours | standard queue |
| `keyword_metrics` | keyword x location x language | monthly on the project's anchor day, plus on creation (before 2026-12-05: the 20th) | 00:00, 9 hours | live (Labs) |
| site crawl (`internal_links.schedule`, not a task workload) | project website | monthly on the project's anchor day by default; weekly and every two weeks keep their intervals, or off (`backend/src/idraft/crawl/schedule.py`; only when `CRAWLS_ENABLED`) | 00:00 to 09:00, a slot spread by project id | crawler |
| `discovery` (not built) | seed set (`subject_type = 'seed_set'`) | monthly, or manual | 04:00, 4 hours | live |
| `gsc_sync` | integration | daily | 09:00 America/Los_Angeles, 4 hours ([18](18-first-party-integrations.md) section 13) | API |
| `bing_sync` (not built) | integration | daily | 07:00 UTC, 4 hours (doc 18 section 13) | API |
| `ga4_sync` | integration | daily | 06:00 America/Los_Angeles, 6 hours: a fixed slot, marked as a shortcut in `backend/src/idraft/collectors/ga4_plan.py:35-41`; the intended later change is the GA4 property's own time zone (doc 18 section 13) | API |
| `cloudflare_sync` (not built) | integration | `cron` `15 */6 * * *` UTC, 1 hour (doc 18 section 13) | per cron | API |
| `ai_benchmark` (not built) | prompt x official API engine | weekly (optional, Phase 14) | 03:00, 6 hours | live |

Not built: `ai_mode_keyword`, `discovery`, `bing_sync`, `cloudflare_sync` and `ai_benchmark` exist only as values of the `TaskWorkload` enum (`backend/src/idraft/domain/workloads.py`). No planner or sync code runs them. The design above stays for when they are built.

Cadences that have a rule: `daily`, `every_two_days` (counted from an anchor day), `weekly` and `monthly` (`backend/src/idraft/domain/schedules.py:25-31`). The web app offers daily, weekly and monthly for ranks and metrics; only the AI schedules (`ai_prompt` and `ai_overview`) use `every_two_days`.

**Anchor day (2026-12-05).** Each project holds one anchor day in `core.projects.collection_anchor_day` (1 to 28): the project-local date of its first keyword's first check, or of the day its website was added when it has no keywords yet, clamped to 28. The monthly rank and metrics schedules take their `month_day` from it, and so does the crawl. Migration 0060 set it for every existing project (for Eventus Security, the 24th) and moved their rank and metrics schedules to monthly. Site footprint keeps its own monthly day (1 to 28 from the project id, 01:00 to 04:00) and AI prompts, Search Console and GA4 are unchanged.

High-priority schedules (for example priority-1 keywords daily at `priority_queue`) are just schedules with `priority = 'high'` and `provider_mode = 'priority_queue'`.

## 3. Planner

The worker process runs a **planner tick every 60 seconds**, holding a Redis lock (`lock:planner`, 55 s TTL) so only one planner runs even when a second `worker` container is running (scaling step 3, [28](28-data-growth-scaling.md) section 7). There is no scheduler container (ADR-022). Each completed tick is meant to ping the planner Healthchecks.io check (not built: no ping exists in code; the container's heartbeat file is the health signal).

### 3.1 Algorithm

```
for schedule in SELECT ... FROM ops.schedules
                WHERE is_active AND next_run_at <= now()
                ORDER BY next_run_at LIMIT 50
                FOR UPDATE SKIP LOCKED:

    window_start = schedule.next_run_at
    window_end   = window_start + schedule.window_hours

    BEGIN
      run = INSERT INTO ops.collection_runs (schedule_id, window_start, ...)
            ON CONFLICT (schedule_id, window_start) WHERE trigger = 'schedule'
            DO NOTHING RETURNING id
      if run is null: move the schedule on and skip (already planned)

      subjects = resolve_selector(schedule)          -- keywords or prompt versions in scope, active only
      tasks    = expand(subjects, schedule)          -- engines x locations x replicates; depth per profile
      estimate = Σ adapter.estimate_cost(task)       -- price book
      if budget_exceeded(project, workload, estimate): run.status = 'budget_blocked'; notify; COMMIT; continue

      INSERT INTO ops.collection_tasks (...) SELECT ... FROM unnest(...)   -- one statement, batched 5,000 rows
        ON CONFLICT (idempotency_key, created_at) DO NOTHING
      UPDATE ops.collection_runs SET status='running', tasks_total=..., estimated_cost_usd=estimate
      UPDATE ops.schedules SET next_run_at = next_occurrence(schedule), last_run_id = run.id
    COMMIT
```

- `next_occurrence` computes the next window start in the schedule's timezone (DST-safe, using the standard library `zoneinfo`).
- Each schedule is planned in its own transaction, so one schedule that cannot be planned is logged, left as it was and tried again on the next tick, and the others go on. The budget check takes a turn per workspace (an advisory lock held to the end of the transaction); a schedule that does not get the turn within the lock timeout is left for the next tick, with the rest of its workspace.
- Only schedules whose workload is registered with this worker and whose cadence has a rule (`daily`, `every_two_days`, `weekly`, `monthly`) are looked at. A schedule that names a project of another workspace than its own is never planned.
- A schedule whose project is not collecting (paused, archived, deleted, or in a workspace that is not active) lets its windows pass: `next_run_at` moves on and no run is recorded, so nothing is spent and the schedule is at its next window when the project collects again.
- If the worker was down and several occurrences were missed, only the **most recent** missed occurrence is planned (no catch-up storm); earlier ones are recorded as `ops.collection_runs` with status `cancelled` and reason `missed_window`, so gaps are visible. At most the 60 most recent missed windows of a schedule are recorded in one tick. The most recent one is planned only if its tasks could still be sent: a window whose end is 24 hours or more in the past (the time after which the reconciler cancels unsent tasks) is recorded as missed too, and nothing is planned until the next window.
- The planner uses the database's clock, not the worker's. A `next_run_at` that is not a window of the schedule's rule (set by hand, or left from before the rule changed) is not planned as one: the first window is the rule's next one at or after it.
- A schedule that fails does not count against the tick's 50; a tick gives up after 50 failed schedules. A workload plans with the database read-only (a savepoint with `transaction_read_only`), because the planner's session bypasses row-level security, and a plan that names the same task twice is refused.

**As built (step 5, keywords).** One planner tick runs three steps, in this order, and each runs even when another fails (the tick then reports the first failure):
1. **New keywords.** For each collecting project that has active tracked keywords with no metrics at their location and language, the tick records one `planned` run: workload `keyword_metrics`, trigger `manual`, created by `system`, selector `{"new": true}`. System runs do not count toward the manual-run limit. A project gets none while one of its keyword metrics runs is still `planned`, nor for 24 hours after one was `budget_blocked`; keywords that had a keyword metrics task in the last 24 hours, finished or not, are skipped. So a new keyword is asked about within a minute or two, and a failing one is not paid for every minute.
2. **Planned manual runs.** A manual run (a user's refresh, or the system run above) is planned like a schedule's window, through the same workload code, budget check and ledger. Its window opens when it is planned and lasts one hour, every task is due at once (a project's keywords at one location and language go out in one Labs call), and its `config_snapshot` is the plan's (adapter, provider mode, source) with the selector it was asked with. A run whose project no longer collects is `cancelled` with `project_not_collecting`; one over a used-up budget is `budget_blocked`; one that no worker can plan (no DataForSEO credentials) is `cancelled` with `workload_unavailable` after 10 minutes.
3. **Due schedules.** As above.

**As built (step 5, rank collection).** The tick runs a fourth step, between the first and the second: **new keywords' first rank check.** For each collecting project with active tracked keywords that have never been checked and have had no `seo_rank` task in the last 24 hours, one `planned` `seo_rank` run is recorded (trigger `manual`, created by `system`, selector `{"new": true}`), on the standard queue and due at once, so a new keyword has a rank within minutes. The first keyword a project tracks also makes its default daily `seo_rank` schedule (`keywords/writer.py`, `ensure_rank_schedule`), so collection starts without anyone asking; migration 0013 made the same schedule for every project that already tracked keywords. A run that planned no task blocks this step for 24 hours only when it is this step's own run (a schedule's empty or missed window, or a cancelled manual run, does not). A check now is a manual `seo_rank` run whose selector names the tracked keywords: it is planned like any manual run and its tasks go through the standard queue, with no `live` flag (`backend/src/idraft/api/operations/runs.py:392-395`); its keywords are planned whatever their schedule or what ran today. A request takes at most 100 keywords (`backend/src/idraft/api/schemas/ranks.py:287`), checks at depth 100, and a project has 20 manual runs per UTC day (`runs.py:63`). The `seo_rank` selector is: `all`, `groups`, `terms`, `priority_lte`, `new`, and for check now `tracked_keyword_ids` (at most 100) and `depth` (100 only). A selector with `live: true` still sends a run to the live endpoint (`backend/src/idraft/collectors/seo_rank.py:379-380`), for diagnostics; check now never sets it. A keyword is planned once a project-local day across `seo_rank` schedules (a check now does not count as that day's check); the deep-check weekday of the project is the one day the `weekly` profiles check; every profile's depth is 100.

### 3.2 Selector resolution

| Workload | Selector JSON | Resolves to |
|---|---|---|
| `seo_rank` | `{"all": true}` or `{"groups": [...], "terms": [...], "priority_lte": 2}` | active tracked keywords of the project matching filters and whose depth profile has a check today (every profile has one on a monthly or weekly cadence) |
| `ai_prompt` | `{"panels": ["core"], "engines": [...], "priority_subset": "panel:priority"}` | current prompt version of each active prompt that is a member of the panels now |
| `ai_mode_keyword` | `{"groups": [...]}` | tracked keywords in groups |
| `keyword_metrics` | `{"stale_days": 25}`; also `all`, `groups`, `terms` (subtrees included; given both, a keyword needs both), and for runs `keyword_ids` and `new` | keywords whose latest metrics snapshot is older than 25 days, or all, or those in the groups and terms, or the ones named, or those with no metrics yet. A keyword over 80 characters is never planned (Labs refuses it) |

### 3.3 Staggering

Tasks are spread across the window so provider load, our ingest load, and database writes are smooth:

```
offset_seconds(task) = hash32(subject_id || workload) mod (window_hours * 3600 * 0.8)
scheduled_for        = window_start + offset_seconds + replicate_offset
replicate_offset     = (replicate_index - 1) * spacing               (AI only)
spacing              = min(20 minutes, stagger span / replicates)
```

With replicates, the first offset is taken modulo the stagger span less the room the later replicates need, so the last replicate of a subject is still due inside the first 80% of the window. In a window too short to hold the replicates 20 minutes apart they move closer together.

- Using a stable hash of the subject means **a keyword is checked at about the same local time on every run day**, which removes time-of-day variation from its rank history.
- The last 20% of the window is kept free for retries.

### 3.4 Idempotency keys

```
idempotency_key = sha256( run_id | subject_type | subject_id | engine_code | location_id | replicate_index | depth )
created_at      = date_trunc('month', run.window_start)   -- places a run's tasks in one partition
```

Each field is written with its length in front (`7:seo_abc`) and a missing field as `-`, so a subject id that contains the separator stays one field and no engine is not the same as an empty engine code.

Because `ops.collection_tasks` is partitioned by `created_at` and unique constraints on partitioned tables must include the partition key, the planner sets `created_at` deterministically from the run's window. A second planning attempt for the same run produces the same keys in the same partition and inserts nothing.

## 4. Dispatcher

A **dispatcher tick every 15 seconds** (in the worker process, under lock `lock:dispatcher`) moves due tasks into the `collect` queue:

```sql
SELECT t.id, t.created_at, t.provider_code, t.provider_endpoint, t.project_id
FROM ops.collection_tasks t JOIN ops.collection_runs r ON r.id = t.run_id
WHERE t.status = 'pending' AND t.dispatched_at IS NULL AND t.scheduled_for <= now()
  AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= now())
  AND r.status = 'running'                       -- a cancelled run sends nothing more
  AND t.provider_code <> ALL (:paused_providers)
  AND (t.project_id, t.workload) NOT IN (:scopes_a_budget_holds_back)
ORDER BY t.scheduled_for
LIMIT 2000                                       -- shared out across projects, see below
FOR UPDATE OF t SKIP LOCKED;
```

- **Budget first.** Before it claims anything, the tick lists the projects and workloads that have a task due and checks the budget of each (the month's spend is read once per tick). Work whose budget is used up is left out of the claim, so it stays `pending`, takes nobody's share of the tick, and does not keep the same project's other workloads from being reached. The running runs of a held scope carry `status_reason = 'budget_exceeded'` and the budget's id for as long as the hold lasts.
- Tasks are grouped by `(provider_code, provider_endpoint, priority)` into batches of the provider's `maxTasksPerSubmit` (100 for DataForSEO task endpoints, 1 for live). Priority is `high` for a manual run (someone is waiting), `low` for a backfill, and otherwise the schedule's (`standard` when there is none).
- **Priority:** batches are enqueued in priority order (high, then standard, then discovery and backfills), so high-priority work reaches the head of `collect` first. The dispatcher is the only producer of provider jobs, so this order is the priority mechanism; the broker needs no priority support.
- **Fairness across projects:** each project with due work gets an equal share of the tick's 2,000, and what is left over goes to the projects that have more, up to 500 per project. A large project whose tasks are the oldest cannot take the whole tick from a small one. Taskiq has no group fairness; this SQL-side sharing gives us the property.
- Each batch becomes one `submit_batch` Taskiq message with dedupe key `submit:` + sha256(sorted task ids) (section 5.2). The budget check against `ops.budgets` runs before the message is sent.
- Tasks stay in `status = 'pending'` with `dispatched_at` set, so they are not selected again until a handler takes them, the dispatcher releases a batch it could not send, or the reconciler clears a stale `dispatched_at`.

**As built (step 5, keywords).** The worker runs six ticks (`worker/assembly.py`), a seventh, `rank_ingest`, since rank collection, and an eighth, `ai_prompt_ingest`, since AI prompts (step 8). Each runs in one process per interval, under the Redis lock `lock:<name>`, which expires just before the next run is due:

| Tick | Every | Lock TTL | Work |
|---|---|---|---|
| `planner` | 60 s | 55 s | three steps in this order: new keywords, planned manual runs, due schedules (section 3.1) |
| `dispatcher` | 15 s | 14 s | section 4 |
| `ready_poll` | 60 s | 55 s | section 8.1 |
| `keyword_metrics_ingest` | 30 s | 28 s | reads fetched `keyword_metrics` tasks into snapshots; needs the raw bucket |
| `rank_ingest` | 30 s | 28 s | (rank collection) reads fetched `seo_rank` tasks into snapshots, observations, features, state and rank events, one transaction a task; needs the raw bucket: without one the tick does nothing |
| `ai_prompt_ingest` | 30 s | 28 s | (step 8) reads fetched `ai_prompt` tasks into observations, citations, entity mentions and fact rows, one transaction a task; an answer that cannot be read is stored as an `error` observation; needs the raw bucket: without one the tick does nothing |
| `keyword_imports` | 5 s | 4 s | ends imports past `expires_at`, then reads the next import waiting to be previewed; needs the raw bucket |
| `keyword_import_writes` | 5 s | 4 s | writes the next confirmed import in batches; needs no bucket, and runs apart from the reading tick so a long write never holds up a preview |

- **Claiming imports.** Reading and writing each claim an import with `FOR UPDATE SKIP LOCKED`, so two workers never take the same one. The write tick does not use an advisory lock for this.
- **Live batches.** A live endpoint's batch (DataForSEO Labs) is sent by the same `submit_batch` job as a queued one. Its tasks go from `submit_unknown` straight to `fetched` in that call, so the catalog's separate `live_call` job is not used for it. Keyword metrics are read by the `keyword_metrics_ingest` tick, not by a `process` job `ingest_keyword_metrics`.
- **Registration.** The `keyword_metrics` workload is registered only when DataForSEO credentials are set. Without them the new-keyword step does nothing, a manual keyword metrics run is cancelled after 10 minutes with `workload_unavailable`, and the worker spends nothing.
- **Cost jobs.** `cost_rollup` and `cost_rebuild` (section 10) take no payload.
- **Account jobs (rank collection).** `balance_check` (every 15 minutes) reads `appendix/user_data`, works out the days the balance lasts at the trailing seven-day spend from `ops.cost_daily` (warning under 14 days, error under 5), and keeps the reading in Redis (`provider:balance:<provider>`) with the day's spend so far (`provider:spend:<provider>:<day>`). `cost_reconcile` (00:45 UTC) compares the last spend reading of the day before with the cost events written up to that reading and keeps the difference (`provider:reconcile:<provider>:<day>`); it reports and books nothing, since refunds, add-ons and the asynchronous AI Overview surcharge make the two differ, and a person looks first. Both do nothing without the provider, and running either twice changes nothing. The account's day is taken to be the UTC day. The alert rows (`ops.platform_alerts`) and the Healthchecks pings arrive with the operations step.
- **Rank health.** `rank_health` (every 10 minutes, with the `seo_rank` workload) tells each keyword's state what the ledger knows and the ingest cannot: `consecutive_failures` is the number of its rank tasks that ended `failed` or `dead` since its last successful check (a keyword that never succeeded gets a state row for it, which the API shows as `failed`), and `is_stale` is set after 36 hours without a successful check (9 days for the weekly profiles; a keyword never checked counts from the day it was tracked) and cleared for a keyword that is archived or deleted. A successful check zeroes the count and clears the flag when the ingest writes the state. It covers the last 35 days.
- **Live SERP.** (Since 2026-11-03 a check now goes through the standard queue; the live call remains for diagnostics, selector `live: true`, and its answers never move rank state.) A live call goes out as one call per search (`serp/google/organic/live/advanced`, batch size 1, its own limit family `serp_live` of 120 a minute), straight from `submit_unknown` to `fetched`. A live search is tried twice at most (`MAX_LIVE_ATTEMPTS`), because a call that failed may have been paid for with no cost event to show it (review log F78, still open for the cost event).

Why a dispatcher rather than 10,000 delayed queue messages: delayed messages work, but they put the schedule in Redis. With the dispatcher, the schedule stays in PostgreSQL where it is queryable ("what will run in the next hour"), survives Redis loss, and can be rescheduled with one UPDATE.

## 5. Queues and jobs

### 5.1 Taskiq settings

The queue is Taskiq with the Redis stream broker (ADR-022). A Taskiq broker is bound to one queue, so the worker's own entrypoint (`python -m idraft.worker`) starts two Taskiq receivers in one asyncio process, one per broker, together with the planner and dispatcher ticks and Taskiq's scheduler (`run_scheduler_task`).

How a stream is read is the worker's own (`worker/queues.py`), on top of the `taskiq-redis` stream broker, because four things the queue depends on are not what that broker does by default:

- **One message at a time.** The broker reads up to 100 messages per call and hands them out from memory. At a stop, the ones not yet started would sit with a consumer name that never returns and wait out the redelivery time. Read one at a time, a message is either running or still in the stream.
- **Messages of a dead consumer are claimed on a timer** (every 30 s when busy, every read when idle), not only after a new message arrives. They are claimed once they have been idle for 10 minutes, which must stay longer than the longest handler.
- **The consumer group is made again** when Redis comes back empty, and it starts at the beginning of the stream, so a message sent before any worker read is not skipped. Redis holds nothing that cannot be rebuilt, so wiping it must not need a worker restart.
- **A Redis that does not answer is waited out.** The listener does not end and is not replaced, so the handlers it started keep counting against the queue's concurrency and are waited for at stop.

| Setting | Value | Why |
|---|---|---|
| Broker | `RedisStreamBroker` from `taskiq-redis` on `redis:8`: one stream and one consumer group per queue, messages acknowledged after the task finishes | The list broker has no acknowledgement and drops a message when a worker dies mid-task; streams redeliver it |
| Queues | `collect` and `process`, one broker each, both received by the one `worker` process | provider I/O and CPU work stay apart without a second container |
| Delivery | at least once: a message can run twice after a crash, so every task is idempotent through its dedupe key and the ledger state it checks first | the ledger decides whether work is still due |
| Concurrency | `collect` 8, `process` 4 (maximum concurrent tasks per queue, set by `COLLECT_CONCURRENCY` and `PROCESS_CONCURRENCY`, doc 22 section 4.4) | `collect` mostly waits on HTTP; `process` parses, extracts and rolls up. Unchanged on the shared Hostinger VPS ([ADR-023](adr/ADR-023-shared-hostinger-vps.md)): the baseline profile is the 8 GB `idraft.slice` (worker `mem_limit` 768m, Postgres 3000m, `max_connections` 80), and CPU is 4 vCPU shared with a second project, about 2 guaranteed to idraft under contention (more when the neighbour is idle). `process` is the only CPU-bound queue, so 4 concurrent tasks stay within that share; lower `PROCESS_CONCURRENCY` before touching `collect` if host load stays above 3.5 (doc 25 alert 6). The 4 GB profile is for laptops and CI only |
| Rate limit | shared DataForSEO limiter across all `collect` tasks (section 7) | 50% of the account limit |
| Retries | none at the broker: no retry middleware on any task | retries are driven by the ledger (section 6), which knows whether the provider accepted a task |
| Result backend | none | outcomes are recorded in `ops.collection_tasks`, `ops.collection_runs` and cost events |
| Messages | task ids and small keys only, validated with Pydantic models on enqueue and on receipt | state stays in PostgreSQL |
| Dedupe | a Redis key per message (section 5.2), set with `SET NX` before enqueue | replaces broker-level job ids |
| Scheduler | Taskiq's scheduler runs the maintenance cron jobs (section 10) inside the worker, under `lock:taskiq-scheduler` | no scheduler container; a second worker container does not double-fire |
| Lost messages | a message held by a worker that crashed is claimed by another consumer once it has been idle for 10 minutes; a message lost with Redis itself is re-enqueued by the reconciler from the ledger (section 8.2) | nothing lives only in Redis |
| Stream length | each stream is capped at about 10,000 messages; a longer backlog loses its oldest. The reconciler releases their tasks and the dispatcher sends them again; a batch of exactly the same tasks finds the lost message's dedupe key still held and waits until it expires (at most an hour). Nothing is paid twice | Redis has no eviction, and acknowledged messages stay in a stream until it is trimmed |

No broker retries is deliberate for provider jobs. A blind retry of a `submit_batch` after a timeout could double-submit paid tasks. Retries for provider work are driven by task state in PostgreSQL (section 6), which knows whether the provider accepted the task.

Phase 1 smoke test for Taskiq: two queues in one process at the stated concurrency, graceful shutdown within `stop_grace_period`, scheduled maintenance jobs firing once under the lock, delayed one-off jobs, and reconnection after a Redis restart. If the single-process entrypoint fails it, the first fallback needs no code change: run `worker-collect`, `worker-process` and `scheduler` as three Compose services from the same image with the stock `taskiq worker` and `taskiq scheduler` commands (about 250 MB more RAM). If Taskiq itself fails, the fallback is Celery (ADR-022).

### 5.2 Job catalog

| Queue | Job | Payload | Dedupe key | Notes |
|---|---|---|---|---|
| `collect` | `submit_batch` | `{provider, endpoint, priority, tasks: [{id, created_at}]}` | `submit:<hash of the task keys>` | shared limiter |
| `collect` | `fetch_task` | `{task_id, created_at, provider, endpoint, provider_task_id}` | `fetch:<task id>:<provider task id>` | sent by the `ready_poll` tick (every 60 s, one worker, not a queue job) and by the id sweeper (section 8.1) |
| `collect` | `fetch_task` | `{provider_task_id, endpoint, task_id}` | `fetch:<provider_task_id>` | |
| `collect` | `live_call` | `{task_id}` | `live:<task_id>` | up to 120 s |
| `collect` | `benchmark_call`, `classify_batch` | `{task_id}` / `{item_ids}` | `bench:<task_id>` / `cls:<hash>` | per-provider token bucket |
| `collect` | `gsc_sync`, `bing_sync`, `ga4_sync`, `cloudflare_sync`, `gsc_backfill_plan` | `{integration_id, date_from, date_to, shape}` | `<kind>:<integration>:<date>:<shape>` | per-integration quotas (first-party integrations) |
| `process` | `ingest_serp`, `ingest_ai`, `ingest_keyword_metrics`, and the first-party ingest jobs of doc 18 section 3.3 (`ingest_gsc_day`, `ingest_bing`, `ingest_ga4`, `ingest_cloudflare`, `ingest_file_import`, `ingest_log_batch`) | `{task_id, raw_payload_id}` | `ingest:<task_id>` | |
| `process` | `extract_observation` | `{observation_id, observed_at, project_id, derivation_id}` | `ext:<obs_id>:<derivation_id>` | |
| `process` | `rederive_range` | `{project_id, from, to, derivation_id}` | `rederive:<project>:<derivation>:<from>` | |
| `process` | `rollup_seo_day`, `rollup_ai_day` | `{project_id, date}` | `rollup:<kind>:<project>:<date>` (TTL 300 s) | debounced: the first producer in a 5 minute window schedules the job 5 minutes out; later producers find the key and skip. One rollup per project runs at a time (`lock:rollup:<project>`) |
| `process` | `refresh_state` | `{tracked_keyword_id}` | `state:<id>` | |
| `process` | `evaluate_alerts` | `{project_id}` | `alerts:<project>` (TTL 600 s) | debounced 10 min |
| `process` | `cost_rollup` | `{date}` | Taskiq scheduler, hourly | |
| `process` | maintenance (section 10) | | Taskiq scheduler | |

Dedupe keys live under the `dedupe:` prefix. The producer sets `dedupe:<key>` with `SET NX` and a TTL (1 hour unless the table says otherwise) and sends the message only if the key was new; the handler deletes the key when it finishes. Handlers are idempotent regardless: each one reads the ledger row first and exits if the work is already done, so a duplicate that slips through costs nothing. All payloads are validated with Pydantic models from the `worker` package on enqueue and on processing.

### 5.3 Queue lifecycle

```mermaid
flowchart LR
    subgraph PG[PostgreSQL ledger]
      T1[(collection_tasks<br/>pending)]
      T2[(submitted)]
      T3[(ready)]
      T4[(fetched)]
      T5[(ingested)]
      TF[(failed / dead)]
    end
    subgraph R[Redis / Taskiq: collect, process]
      J1[submit_batch]
      J2[fetch_task]
      J3[ingest_*]
      J4[extract / rollup / alerts]
    end
    P[Planner tick 60s] --> T1
    D[Dispatcher tick 15s] -->|due + fair| J1
    T1 -.-> D
    J1 -->|provider accepted| T2
    J1 -->|rejected| TF
    PB[poll_ready every 60 s or 30 s / id sweeper] --> J2
    T2 -.-> PB
    J2 -->|raw in R2| T4
    J2 -->|error| TF
    T4 --> J3
    J3 --> T5
    J3 -->|schema_mismatch| TF
    T5 --> J4
    TF -->|retry policy| T1
    REC[Reconciler 5 min] -. rebuilds jobs from ledger .-> R
```

## 6. Retries, backoff, dead letters

Retry policy is decided by the error kind returned from the adapter ([05-provider-integrations.md](05-provider-integrations.md) section 3.3):

| Kind | Retry? | Backoff | Max attempts | On exhaustion |
|---|---|---|---|---|
| `rate_limited` | yes | 30 s x 2^n + jitter (cap 15 min); limiter halved for 10 min | 6 | `failed`, alert |
| `concurrency` | yes | 5 s + jitter | 10 | `failed` |
| `upstream_unavailable`, `provider_error`, `timeout` | yes | 60 s x 2^n + jitter (cap 30 min) | 4 | `dead`, alert if > 1% of run |
| `not_found_expired` | resubmit as new provider task if window open | none | 1 | `dead` |
| `invalid_request` | no | | | `failed`, task config flagged |
| `auth`, `payment`, `account_limit` | no | | | provider paused for 15 minutes (`rl:paused:<provider>` in Redis), error logged; tasks stay `pending` and go out when the pause runs out. A provider still refusing is paused again, so fixing the account is all it takes to resume |
| `not_sent` | yes | 30 s + jitter; the limiter is not slowed | not counted | the run's window ends the task, as it ends any task still waiting |
| `schema_mismatch` (normalize) | no fetch retry; re-ingest after parser fix | | | `failed` with raw kept; parser owners alerted |
| `empty_result` | not an error | | | `ingested` with status `empty` |

- **How attempts are counted.** `attempts` is one number per task: every try that counted, whatever it failed with. A kind's "max attempts" is the number of tries after which a task that fails with that kind is ended, not a count of failures of that kind. A task that waited on `concurrency` four times and then hits a `timeout` is `dead` at once. `auth`, `payment` and `account_limit` do not count: a paused provider is not the task's failure. Nor does `not_sent`: the call was never made, because our own limiter gave no turn within 30 seconds or could not be reached, or no connection to the provider could be opened (a network outage of minutes would otherwise end every task that fell due in it). Reporting that as `rate_limited` would slow the limiter for a call the provider never saw, which holds back more calls, and would end tasks the provider never refused.
- **Backoff.** In `2^n`, n is the number of earlier tries, so the first wait is the base: 30, 60, 120, 240, 480 seconds for `rate_limited` and 60, 120, 240 seconds for provider trouble. With these limits no wait reaches its cap; the caps are the bound that holds if a limit is raised. Jitter adds up to 20%. When the provider names a wait (`retry_after_ms`), the task waits at least that long, up to the cap.
- Retry state lives in `ops.collection_tasks` (`attempts`, `next_attempt_at`, `last_error_*`). A retry puts the task back to `pending` with `next_attempt_at`; the dispatcher picks it up. A retried SERP task submits a **new** provider task (new provider id), and the old one is recorded in `ops.task_attempts` for cost reconciliation.
- **Submit outcome unknown.** If a `submit_batch` call times out or the connection drops after the request was sent, the provider may have accepted (and charged for) the tasks. The tasks move to `submit_unknown`, never straight back to `pending`. The reconciler resolves them (section 8.2, step 2): it lists the provider tasks posted around the submission (DataForSEO `POST /v3/serp/id_list`, 10 calls per minute) and matches them by our `tag`. Matches become `submitted` with their provider task id; tasks not found once 15 minutes have passed go through the retry policy for `timeout` and are sent again. Absence counts only when every listed task carries a tag. Spike S-01 verifies that `id_list` returns the `tag` and how soon it lists a task; until it does, the resolver is off. There is no fallback matching by keyword or time: a task that cannot be matched by its tag is never sent again on a guess. This rule is what makes provider submission at-most-once in practice.
- **Dead letters** are tasks in status `dead`. They are listed in the Operations screen with error, attempts and raw error body, and can be requeued manually (`POST /v1/workspaces/{workspace_id}/tasks/{task_id}/requeue`, or in bulk `POST /v1/workspaces/{workspace_id}/tasks/requeue`; permission `tasks:requeue`; doc 19 section 3.11.4). The route is under the workspace path so the tenancy rule of doc 24 section 4 holds.
- A run finishes when all its tasks are terminal (`ingested`, `failed`, `dead`, `cancelled`, `skipped_cached`). Status is `completed` if the tasks that collected nothing (failed, dead and cancelled) are under 2% of tasks, otherwise `completed_with_errors`. A run that was started with no tasks, because its schedule selected nothing, completes on the next sweep.
- A task left `submit_unknown` (the process died mid-call, or the answer was lost) keeps its run open. Until the provider can be asked which tasks it has, such a task ends as `dead` with `submission_never_confirmed` once the provider's results would have expired (72 hours; 76 for LLM Responses).
- The pending tasks of a run that is cancelled are not sent: the dispatcher and the submit handler both check that the run is still `running`, and the reconciler cancels what is left with `run_ended`.

## 7. Provider rate limiting and concurrency

| Mechanism | Scope | Implementation |
|---|---|---|
| Shared DataForSEO limiter | all DataForSEO calls from `collect` tasks: max 1,000 per 60 s | Redis Lua token bucket (`rl:` prefix) in the `worker` package, taken before every call |
| Token bucket per endpoint family | for endpoints with their own limits (`tasks_ready` 20/min, `id_list` 10/min, `user_data` 6/min, `errors` 10/min, Google Ads live 12/min) | same Redis Lua token bucket, one key per endpoint family |
| Concurrency caps | LLM Responses and Labs: 30 simultaneous at the provider (verified) | `collect` concurrency is 8 in total, far below |
| Dynamic backoff | on `rate_limited` from the provider itself (DataForSEO 40202, HTTP 429), every bucket of that provider refills at half its rate and holds half its burst for 10 min: which limit was meant is not known, and another installation on the account may be the cause | `rl:<provider>:slow` in Redis, read by the token bucket script |
| Per-integration quotas | GSC: 1,200 QPM per site and per user, 30M/day per project; GA4: 14,000 tokens/hour per project per property (verified, see doc 18) | token buckets keyed by Google user, site, property |

## 8. Readiness and reconciliation (Redis loss and stuck work)

### 8.1 Readiness: polling only

There is no pingback endpoint (ADR-022). A submitted task becomes ready through one of two paths:

1. **`tasks_ready` poll.** The `ready_poll` tick (one worker, every 60 seconds) asks each provider endpoint that has `submitted` tasks what is finished (`tasks_ready`: 20 calls per minute at the provider, within the endpoint bucket of section 7). A listed task whose tag names it whole (installation, task, run, attempt) and whose provider id matches moves from `submitted` to `ready` with a conditional update, and `fetch_task` is enqueued for each task that moved: a task listed twice is fetched once. A 30 second poll during open windows is not built; the sweeper bounds what a slower poll could miss.
2. **Id sweeper.** Tasks still `submitted` 2 hours after submission, or whose time to be asked again has come, are fetched directly by provider task id with `task_get` ([06](06-dataforseo-seo-integration.md) section 4.2), at most 200 a pass. This covers anything `tasks_ready` did not list, and a task whose fetch failed after the provider stopped listing it. It runs as a reconciler step below.

`fetch_task` stores the exact bytes (doc 23 section 9) and moves the task to `fetched`. A result not ready yet puts the task back to `submitted`, asked again in 30 minutes; a fetch that may work next time (a rate limit, the provider's trouble, storage failing) puts it back and asks again in 5 minutes. Neither counts as an attempt: the provider has the task, and sending it again would pay twice. A result the provider dropped (`not_found_expired`) goes to the retry policy, and a fetch refused for good (`invalid_request`) fails the task.

### 8.2 Reconciler

The worker runs a **reconciler every 5 minutes** (a Taskiq scheduled job on `process`, section 10):

1. Tasks `pending` with `dispatched_at` older than 10 minutes: clear `dispatched_at` (the dispatcher will pick them up). Their message was lost, or is still waiting behind others; a dedupe key belongs to a batch, not a task, so the two cannot be told apart, and they need not be: a submit handler takes only tasks still `pending` and dispatched, so if the old message turns up, one of the two messages submits the task and the other takes nothing.
2. When `RESOLVE_UNKNOWN_SUBMISSIONS` is on: submissions still `submit_unknown` 15 minutes after they began are looked for at the provider (DataForSEO `POST /v3/serp/id_list`, per API), from a minute before the submission to 15 minutes after it; submissions within a minute of each other share one look, and a pass makes at most ten looks in at most two minutes. A task found by its tag becomes `submitted` with the provider's id and reported cost, charged at the time it was sent. One not found goes through the retry policy for `timeout` (`submission_not_found`): sent again after its wait, `dead` once its attempts are used up, and never charged. Absence is only proof when every task listed in the period carries a tag: a listing without one may be ours, so nothing in that look is sent again. Off until spike S-01 confirms that `id_list` returns the tag.
3. Tasks `submitted` older than 72 hours (76 hours for DataForSEO LLM Responses standard tasks, which the provider documents as taking up to 72 hours): mark `dead`. Tasks still `submit_unknown` after the same time are `dead` too (`submission_never_confirmed`): whether the provider had them was never found out, and there is no result left to fetch. A task whose result was fetched and could not be stored is kept for the 30 days the provider keeps results, then ends as `result_not_stored`.
4. Tasks `ready` for 15 minutes lost their fetch message: back to `submitted`, and swept at once. Then the id sweeper of section 8.1. A task asked for again waits at least an eighth of its age, up to six hours, so one that keeps failing is not asked for every few minutes for three days.
- Also in each pass, from the ledger alone: pending tasks 24 hours past their run's window are `cancelled` (`window_missed`), the unsent tasks of a run that ended are `cancelled` (`run_ended`), and running runs whose tasks have all ended are completed. Steps 5, 6 and 7 arrive with the ingest and extraction jobs.
5. Tasks `fetched` older than 10 minutes with no ingest message: enqueue `ingest_*`.
6. Observations with no current facts for the project's current derivation (after 15 minutes): enqueue `extract_observation`.
7. Dates with ingested data newer than the rollup's `computed_at`: enqueue rollups.

After a full Redis loss, steps 1 to 7 restore all in-flight work within a few reconciler passes (a pass releases stale dispatches in batches of 2,000 for up to a minute), with no duplicate provider spend: tasks already accepted by the provider have `provider_task_id` and are fetched, not resubmitted.

## 9. Freshness and staleness

| Condition | Flag | Surface |
|---|---|---|
| Tracked keyword with no successful check for 36 hours (daily schedule), 9 days (weekly schedule or profile) or 35 days (monthly schedule, the default) | `tracked_keyword_state.is_stale = true` | Rank tracker shows stale badge; ops alert if > 5% of project keywords stale |
| Prompt-engine pair with no valid observation in 3 days (every second day: the longest gap between runs is 2 days) | stale in prompt state view | Prompt Explorer badge; ops alert if > 5% |
| Schedule whose `next_run_at` is more than 1 hour in the past | `failed_schedule` | ops alert (planner stuck) |
| Run in `running` beyond `window_end + 6h` | `overdue_run` | ops alert |

## 10. Maintenance jobs (Taskiq scheduler)

All jobs below run on the `process` queue, scheduled by Taskiq's scheduler inside the worker under `lock:taskiq-scheduler`. A job is registered with an interval or with a five-field cron expression in UTC. When a run is sent it claims `dedupe:scheduled:<job>` for half the job's period (half a minute for a cron time), so two schedulers at a change of the lock, or a scheduler that has just started, send a run once. The Healthchecks.io pings of ADR-022 (one shared `maintenance` check for the daily jobs, one for `ops_health`) are not built: no job pings anything today.

### 10.1 Scheduled jobs that run

Nine jobs are registered with `register_scheduled` (`backend/src/idraft/worker/assembly.py:98-113,458-519`).

| Job | Schedule (UTC) | Action |
|---|---|---|
| `reconcile` | every 5 min | section 8.2 |
| `ensure_partitions` | `10 0 * * *` (daily 00:10) | `SELECT ops.maintain_partitions()`: every table in `ops.partitioned_tables`, 3 months ahead ([04-data-model.md](04-data-model.md) section 12.2) |
| `cost_reconcile` | `45 0 * * *` (daily 00:45) | provider daily spend vs our cost events ([06-dataforseo-seo-integration.md](06-dataforseo-seo-integration.md) section 6.1) |
| `balance_check` | `*/15 * * * *` (every 15 min) | `appendix/user_data`; alert when balance < 14 days of trailing spend |
| `location_sync` | `0 3 2 * *` (monthly, 2nd 03:00) | provider location lists |
| `cost_rollup` | `7 * * * *` (hourly, at minute 7) | rebuilds `ops.cost_daily` for today and yesterday from `ops.provider_cost_events` (doc 27 section 10.1) |
| `cost_rebuild` | `37 1 * * *` (daily 01:37) | the same rebuild for the last 35 days, so a day the hourly job missed while the worker was down is counted |
| `rank_health` | every 10 min | failed rank checks and stale keywords into the keyword state (section 9) |
| `report_digest` | every 15 min | sends the scheduled report emails that are due; they go out at 06:00 UTC, so a quarter of an hour is the longest one waits |

### 10.2 Worker ticks

The worker also runs interval ticks, each under a Redis lock that expires just before its next run (`backend/src/idraft/worker/assembly.py:79-135`).

| Tick | Every | Notes |
|---|---|---|
| `planner` | 60 s | section 3 |
| `dispatcher` | 15 s | section 4 |
| `ready_poll` | 60 s | what providers have finished |
| `keyword_metrics_ingest`, `rank_ingest`, `ai_prompt_ingest`, `evaluate_alerts` | 30 s | ingest loops and alert rules |
| `keyword_imports`, `keyword_import_writes` | 5 s | previews and writes of uploaded keyword imports |
| `gsc_plan`, `ga4_plan` | 60 s | Search Console and GA4 syncs due now; registered only when a Google OAuth client is configured |
| `crawl` | 60 s | registered only with `CRAWLS_ENABLED` (off by default) |
| `footprint` | 60 s | registered only with `FOOTPRINT_ENABLED` (on by default) and DataForSEO credentials |

### 10.3 Designed jobs, not built

None of these exists in code (no job, function or test names them). The design stays for when they are built.

| Job | Schedule (UTC) | Action |
|---|---|---|
| `retention_drop` (not built) | daily 00:30 | drop expired partitions per retention table ([04-data-model.md](04-data-model.md) section 12.1); prune non-current derivations older than 90 days |
| `raw_retention` (not built) | daily 01:00 | delete R2 objects whose `ops.raw_payloads.expires_at` passed (batched, 1,000 per call) |
| `price_book_drift` (not built) | monthly, 1st 02:00 | actual vs price book deviation check |
| `analyze_hot_partitions` (not built) | daily 04:00 | `ANALYZE` current month partitions of hot tables |
| `ops_health` (not built) | every 5 min | disk, queue depths (lengths of `collect` and `process`), stale ratios, collection window overruns; emits alerts ([25-observability.md](25-observability.md)) |
| `ops_health_hourly` (not built) | hourly | spend anomaly, provider error rates, reconciliation drift, cost vs budget ([25-observability.md](25-observability.md)) |
| `dq_daily` (not built) | daily 05:00 | data quality monitors and flags ([26-testing-quality.md](26-testing-quality.md) section 9) |
| `r2_config_audit` (not built) | monthly, 1st 03:30 | compare live R2 lifecycle rules with `infra/r2/*.json`; alert on drift ([23-backup-disaster-recovery.md](23-backup-disaster-recovery.md)) |
| `bot_ip_refresh` (not built) | daily 04:00 | first-party platform job ([18-first-party-integrations.md](18-first-party-integrations.md) section 13) |
| `logs_sync` (not built) | every 15 min | first-party platform job, for Logpush integrations (doc 18 section 13) |
| `match_gsc_queries` (not built) | nightly after `gsc_sync` | first-party platform job (doc 18 section 13) |
| `gsc_property_hourly` prune (not built) | daily | first-party platform job (doc 18 section 13) |

## 11. Manual and on-demand runs

- **Check now (keyword):** creates a run with `trigger = 'manual'` and one task per keyword in the standard queue, the path a schedule uses, so a manual and a scheduled check read the same SERP. Counts against the project's daily manual-run limit and budget ([24-security.md](24-security.md) section 8). The provider answers in minutes; the API returns a run id, the UI follows the run and the keyword's `state.check` (queued, processing, completed, inconclusive, failed). A keyword with a check already queued or under way is refused (`409 check_pending`).
- **Run prompt now:** same pattern with AI live endpoints (up to 120 s); the UI shows progress.
- **Backfill:** `trigger = 'backfill'` for historical re-ingest from R2 or for a new competitor's historical ranks (no provider cost: re-derivation from stored snapshots, since `organic_domain_ids` contains all domains for depth-checked SERPs).

## 12. Process lifecycle

- The worker is one process. On `SIGTERM` it stops taking messages from `collect` and `process` at once, lets the planner and dispatcher ticks and the Taskiq scheduler end what they are doing (a tick still running after 30 s is cut off), waits for in-flight tasks, releases its locks and exits with code 0. `stop_grace_period` is 150 s because `live_call` tasks take up to 120 s (doc 22 section 4.1).
- If a part of the worker ends by itself (a receiver, a tick runner, the scheduler supervisor), the whole process stops the same way and exits with code 1, so the container is started again instead of running with half its parts. Taskiq's scheduler falling over is not such a case: the supervisor logs it, gives the lock up and starts it again.
- A deploy restarts the worker once, together with `api` and before `web` (doc 22 section 8.3). Messages wait in Redis during the restart. A task interrupted by a crash or an OOM kill is not relied on to come back from the broker: its ledger row stays in `pending` (dispatched), `submit_unknown`, `submitted` or `fetched`, and the reconciler (section 8.2) brings it back: a dispatched task is released, and one in `submit_unknown` is never sent again (section 6).
- The ticks are stateless between runs (all state in PostgreSQL and Redis locks with TTLs), so restarting the worker is always safe and a killed worker cannot hold a lock for more than its TTL.

## 13. Capacity check (V1 target load)

| Load | Tasks/day | Provider calls/min (avg over window) | Ingest writes |
|---|---|---|---|
| 5,000 keywords monthly, top 100 (on the anchor day of one project; projects with different anchor days do not add up) | 5,000 SERP tasks on the anchor day | 50 submits + 5,000 fetches over 9 h (540 min): about 9/min | 5,000 snapshots, about 30,000 rank rows, 20,000 feature rows on that day |
| 5,000 keywords Google AI Overview check, every second day | 5,000 depth-10 SERP tasks per run day | 50 submits + 5,000 fetches over 8 h (480 min): about 10/min | 5,000 inconclusive snapshots and AI Overview rows per run day, no rank rows |
| 1,000 prompts every second day, V1 default design (3 tasks per prompt per run, doc 27 section 4.1) | about 3,000 tasks per run day, 10,500 a week (3.5 run days), each run day concentrated in one 8 h window | about 6/min on each run day (3,000 tasks over 480 minutes) | about 10,500 observations, about 83,000 citations per week (at the 7.9 citations per observation this row used before) |
| Total peak | | under 100/min, 5% of the DataForSEO account limit | under 50 rows/s sustained |

These rates are low for PostgreSQL on the target host (8 GB `idraft.slice`, about 2 guaranteed vCPU under contention, 4 shared vCPU when the neighbour is idle); the binding constraint is disk growth against the 90 GB idraft budget on the 193 GB shared disk, analyzed in [28-data-growth-scaling.md](28-data-growth-scaling.md).
