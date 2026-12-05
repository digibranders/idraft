# 29. Phase Roadmap

Status: Draft for architecture freeze; Phases 0 and 1 follow [ADR-022](adr/ADR-022-python-backend-simplified-platform.md) (architecture locked 2026-09-30); the host is the shared Hostinger VPS of [ADR-023](adr/ADR-023-shared-hostinger-vps.md) (2026-10-31)
Last updated: 2026-10-31
Related: every document; spikes S-01 to S-16 defined in [01-research-findings.md](01-research-findings.md) section 12 "Experiments required in Phase 0"; checklist in [31-implementation-checklist.md](31-implementation-checklist.md)

## 1. Summary

| Phase | Name | MVP? | Depends on | Estimate (engineer-weeks) |
|---|---|---|---|---|
| 0 | Research validation and architecture freeze | MVP | none | 1 |
| 1 | Platform foundation | MVP | 0 | 3.5 |
| 2 | Brands, entities, domains, taxonomy | MVP | 1 | 3 |
| 3 | SEO keyword system | MVP | 2 | 4 |
| 4 | SEO rank collection | MVP | 3 | 6 |
| 5 | SEO analytics | MVP | 4 | 6 |
| 6 | AI prompt system | MVP | 2 | 3 |
| 7 | AI collection | MVP | 6, 4 (shared DataForSEO plumbing) | 4 |
| 8 | AI extraction | MVP | 7 | 6 |
| 9 | AI analytics | MVP | 8 | 5 |
| 10 | SEO and AI integration (MVP slice: 10a) | MVP (10a) | 5, 9 | 4 (10a) + 3 (10b) |
| 11 | Keyword and prompt discovery | Post-MVP | 10a | 5 |
| 12 | First-party integrations | Post-MVP | 1, 10a | 6 |
| 13 | Source intelligence | Post-MVP | 9 | 4 |
| 14 | Advanced statistics and benchmarks | Post-MVP | 9 | 4 |
| 15 | Advanced intelligence | Post-MVP | 10b, 13, 14 | 8+ |

**MVP total:** about 45.5 engineer-weeks. [ADR-022](adr/ADR-022-python-backend-simplified-platform.md) cut Phase 0 from 3 to about 1 week and Phase 1 from 6 to about 3.5 engineer-weeks; Phases 2 to 10a keep their scope. With three engineers (one backend/data, one backend/collection, one full-stack/frontend) working two tracks after Phase 2 (SEO track: 3, 4, 5; AI track: 6, 7, 8, 9), the MVP is about 19.5 calendar weeks including Phase 0, integration and hardening (about 18.5 weeks after Phase 0), matching the chart below. Estimates are planning numbers, not commitments; the estimates for Phases 2 to 10a are re-checked at the end of Phase 1.

```mermaid
gantt
    dateFormat  YYYY-MM-DD
    title MVP tracks (illustrative start 2026-10-05)
    section Shared
    Phase 0 Validation        :p0, 2026-10-05, 1w
    Phase 1 Foundation        :p1, after p0, 25d
    Phase 2 Entities/Taxonomy :p2, after p1, 2w
    section SEO track
    Phase 3 Keywords          :p3, after p2, 2w
    Phase 4 Rank collection   :p4, after p3, 3w
    Phase 5 SEO analytics     :p5, after p4, 3w
    section AI track
    Phase 6 Prompts           :p6, after p2, 2w
    Phase 7 AI collection     :p7, after p6, 2w
    Phase 8 Extraction        :p8, after p7, 3w
    Phase 9 AI analytics      :p9, after p8, 3w
    section Integration
    Phase 10a Cross-channel   :p10, after p9, 2w
    Hardening + launch        :h, after p10, 1w
```

### 1.1 Build order (set 2026-09-30)

The product owner's rule: build what makes the product show data first, and move everything that is optional at the start into one hardening step before launch. The table above gives scope, dependencies and estimates. This section gives the order of work, and it wins where the two differ. The chart above still shows the dependencies; with one backend builder the two tracks run one after the other.

| Step | Work | Phase | Why it sits here |
|---|---|---|---|
| 1 | Workspaces, projects, membership and permission checks on every route; invitations (create, withdraw and accept) | 1 | Every row of data belongs to a project, and a person joins by invitation |
| 2 | Worker, the two queues, the task ledger, the budget check before each dispatch | 1 | Nothing is collected without it, and the budget check protects provider spend |
| 3 | DataForSEO client and rate limiter, raw payload storage in R2, the Phase 0 test runs | 0 and 1 | Needs a funded DataForSEO account and the two R2 buckets |
| 4 | Brands, entities, domains, locations, taxonomy | 2 | Keywords and prompts are judged against them |
| 5 | Keywords, then rank collection | 3 and 4 | First real data |
| 6 | Shared Hostinger VPS: `idraft.slice` and `cgroup_parent`, edge proxy decision D-H2, hPanel firewall, Compose stack, deploy workflow, nightly backups, Hostinger snapshot and plan-upgrade check | 1 (infra) | Rank history only builds on a server that runs every day, so the deploy comes as soon as collection works. The host decisions D-H1 to D-H4 ([30](30-risks-open-questions.md)) are settled before this step |
| 7 | SEO analytics | 5 | Internal alpha at the end of this step |
| 7b | Page performance: the Search Console connection and the watched-page parts of Phase 12 ([32-page-performance.md](32-page-performance.md)) | 7 | Per-URL health and month-over-month comparison with every Search Console filter; proposed 2026-10-27, place and scope confirmed by the product owner before planning |
| 8 | Prompts, AI collection, extraction, AI analytics | 6 to 9 | AI alpha at the end of this step |
| 9 | The SEO and AI matrix | 10a | Joins both tracks |
| 10 | Launch hardening: the deferred list below | 1 and launch | Optional while the users are the internal team |
| 11 | Discovery, first-party integrations, source intelligence, advanced statistics | 11 to 15 | Post-MVP, unchanged |

**Deferred to step 10.** Each item keeps its specification; only its place in the order changed.

- Two-factor. Enrolment, sign-in with a code and recovery codes are built and stay in the API, for any user who turns them on. Blocking an owner or admin who has not enrolled (`two_factor_enrollment_required`, [19-api-specification.md](19-api-specification.md) section 2.1 rule 6) and the enrolment screens wait. Until then a password is enough for every role.
- Invitations beyond create, withdraw and accept: resend, decline, and the public preview of an invitation. Withdrawing was built with step 1: an invitation sent to the wrong address has to be revocable.
- Workspace delete and restore, leaving a workspace, and project delete. A project can be archived.
- List filters other than the project status, `If-Match` on changes, and `GET {W}/quotas`.
- The general request limit (600 per minute per user) and `GET /api/v1/roles`. The sign-in throttle is built and stays on.
- The email outbox in the worker, the purge of expired sessions and used tokens, and the retention jobs.
- Change of email address and the disable-user route.
- Routes to read the audit log and to manage quotas and budgets. Audit rows are written from the start, and the budget check is part of step 2.
- Heartbeats, the uptime check, runbooks, the monthly restore drill, Renovate and secret scanning. Sentry and the nightly backup arrive with step 6.
- The dedicated-VPS migration rehearsal: restore the latest nightly dump onto a scratch 16 GB host with `infra/bootstrap.sh`, time it, and record it, so the move in [28](28-data-growth-scaling.md) section 7 step 1 is a known procedure before a trigger fires.
- Refactors with no change in behaviour (review log items F21 and F22).

**Never deferred.** Tenant isolation (row-level security and the cross-tenant test suite), the sign-in throttle, the session and cookie rules, secret handling, and the budget check. At the deploy: the hPanel firewall and `ufw`, no published database or Redis port, the memory cap of `idraft.slice`, and encrypted nightly backups.

## 2. Definition of Done (applies to every phase)

- Migrations applied in CI on an empty database and on the synthetic fixture database; no lock over 2 s on large tables.
- Backend: `uv run ruff check` and `uv run pytest` (unit and integration) pass. Web: `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm build` pass; coverage targets from [26-testing-quality.md](26-testing-quality.md) met for touched packages.
- New routes have declared permissions and are covered by the cross-tenant test suite.
- New metrics are defined in doc 09 or 16 with method version; the API returns the `MetricValue` contract.
- Observability: new jobs record duration and outcome on the task ledger (or the job's own table) and send a Healthchecks heartbeat if scheduled; new failure modes report to Sentry or are explicitly accepted.
- Docs updated (the relevant numbered doc and, if a decision changed, an ADR).
- Deployed to the production host behind a feature flag if user-facing; runbook entry for any new operational procedure.
- No placeholder code, no TODO without an issue link.

## 3. Phases

### Phase 0: Research validation and architecture freeze

**Objective:** Replace the assumptions in this documentation with measurements, then freeze schema and contracts for Phases 1 to 5. Scope per [ADR-022](adr/ADR-022-python-backend-simplified-platform.md).

| Area | Content |
|---|---|
| Features | None user-facing |
| Work | Put the repository under git and commit the baseline; fund DataForSEO and create the R2 buckets; spikes S-01 to S-06 (DataForSEO: SERP task flow and billing, payload sizes, AI Overview async behaviour, ChatGPT and Gemini scraper payloads, replicate independence, AI Mode; docs 06, 07), S-09 (synthetic 12-month dataset) and S-11 (canonicalizer on real URLs); capture provider fixtures with schema hashes; measure payload sizes; resolve billing ambiguities. S-07 (Better Auth) and S-08 (BullMQ load) are dropped; S-10 (restore drill) becomes Phase 1 work; S-12 to S-16 run before the phase that needs them |
| Database | Draft migrations for Phase 1 to 5 tables applied to a scratch DB for S-09 |
| Backend | Spike scripts in `spikes/` (not production code), fixture capture tool |
| Frontend | Clickable wireframes for Overview, Rank Tracker, Prompt Explorer, Matrix (low fidelity) |
| Infra | Local Docker or a scratch VPS (destroyed after); no work on the shared host; R2 buckets `seo-raw` and `seo-backups` created with lifecycle rules (30-day rule on `seo-backups/daily/`); no bucket lock |
| Tests | Fixture registry seeded with real responses (SERP depths 10/20/100, AIO cached/async/absent, ChatGPT, Gemini, AI Mode) |
| Acceptance criteria | S-01 to S-06, S-09 and S-11 each have a written result in `docs/spikes/S-xx.md`; price book seeded with confirmed billing; cost model (doc 27) and growth model (doc 28) updated with measured numbers; ADRs accepted; open questions Q-01 to Q-06 and Q-08, Q-09 in doc 30 answered or explicitly deferred |
| Risks | DataForSEO billing differs from docs (budget impact); scraper login-state or location behavior undermines representativeness claims (wording changes); one week leaves little slack (a spike that overruns continues alongside Phase 1 foundation work, which does not depend on its numbers) |
| DoD | Architecture freeze meeting signs off docs 04, 05, 12, 19 (Phase 1 to 5 scope) |

### Phase 1: Platform foundation

**Objective:** A secure, deployable, observable, backed-up empty platform with tenancy, on the stack locked by [ADR-022](adr/ADR-022-python-backend-simplified-platform.md).

| Area | Content |
|---|---|
| Features | Sign-up, sign-in, email verification, password reset, TOTP 2FA (opt-in; enforcement for owner and admin is deferred, section 1.1), workspaces, invitations, roles, projects CRUD, audit log. Google sign-in, API keys and the Idempotency-Key header are deferred |
| Dependencies | Phase 0 |
| Database | PostgreSQL 18 through SQLAlchemy 2 (async, asyncpg) with Alembic migrations (SQL in `op.execute` allowed); schemas `auth`, `core`, `ops`; `auth` tables for users, sessions, verification and reset tokens, workspaces, memberships and invitations (`auth.api_keys` may exist without routes); `core.projects`, `core.workspace_quotas`, `ops.budgets`, `ops.audit_logs`, `ops.component_versions`, `ops.providers`, `ops.provider_price_book`, `ops.raw_payloads`, `ops.schedules`, `ops.collection_runs`, `ops.collection_tasks`, `ops.provider_cost_events`, `ops.cost_daily`; `ops.ensure_monthly_partitions`; RLS helper and policies; roles `app_api` (api, subject to RLS), `app_worker` (worker, bypasses RLS, never reachable from a request), `migrator` (owner), `backup` (read-only). `ops.secrets` waits for Phase 12 and `ops.fetch_cache` for Phase 11 or later |
| Backend | One Python 3.13 project in `backend/` (FastAPI, Pydantic v2, uvicorn, `uv`) with two entrypoints, api and worker; layout `backend/src/idraft/{api, worker, domain, extraction, providers, collectors, db, storage, config}` with purity rules enforced by import-linter; settings validated at start; structured JSON logs; Sentry. API at `/api/v1`: own auth module (argon2id passwords, opaque session ids in `auth.sessions` with a 60 s Redis read-through cache, `__Host-session` cookie, email verification and password reset with hashed tokens, invitations, roles per doc 24 section 3, TOTP with pyotp), tenancy dependency with `set_config('app.workspace_id', ...)` per transaction, permission checks, problem+json errors, rate limiting, request ids, SameSite=Lax plus an Origin check on state-changing requests; OpenAPI 3.1 generated by FastAPI. Worker: Taskiq with the Redis broker, queues `collect` (concurrency 8, shared rate limiter) and `process` (concurrency 4) in one process; planner tick under a Redis lock; dispatcher with budget check; reconciler; Taskiq scheduler for maintenance cron jobs (no workloads yet). Storage (R2 client, zstd, raw payload writer and reader); provider adapter contract; DataForSEO HTTP client with rate limiter and error taxonomy (no workloads yet) |
| Frontend | Next.js (App Router, TypeScript, pnpm) in `apps/web/`, `output: 'standalone'`, self-hosted as the `web` container; server components call the API over the Docker network. Auth screens (including TOTP enrolment), workspace/project switcher, settings (members, roles, projects), empty Overview shell, design system setup (shadcn/ui on Tailwind v4); typed client generated from the OpenAPI document with `openapi-typescript` plus `openapi-fetch`, regenerated in CI and committed (doc 19) |
| Infra | Production on the shared Hostinger VPS ([ADR-023](adr/ADR-023-shared-hostinger-vps.md); 4 vCPU, 16 GB RAM, 193 GB disk, 2 GB shared swap, Ubuntu 24.04): `idraft.slice` (`MemoryHigh=7G`, `MemoryMax=8G`, `CPUWeight=100`), bootstrap script, a 90 GB disk budget with host-wide disk alerts; Docker Compose (separate project name, network, Postgres, Redis and secrets from the other project; every service sets `cgroup_parent: idraft.slice` and its own `mem_limit`; Postgres baseline profile `mem_limit` 3000m, `shared_buffers` 2 GB, `effective_cache_size` 5 GB) with `caddy` as the loopback application gateway, `web`, `api`, `worker`, `postgres` (`postgres:18`), `redis` (`redis:8`) and a one-off `migrator` running `alembic upgrade head`; Caddy routes `/api/*` to `api` and everything else to `web` on one domain (no CORS); the host-level edge proxy (decision D-H2: nginx or host-level Caddy) owns ports 80 and 443 and forwards idraft's hostnames to the gateway; hPanel firewall plus `ufw` (SSH restricted, 80 and 443 open), SSH hardening, unattended upgrades; platform secrets in `/etc/seo-platform/.env` (root-owned, 0600) written by the deploy workflow from GitHub Actions environment secrets; GitHub Actions CI/CD (lint, typecheck, tests, build the three images, push to GHCR by digest, SSH deploy: pull, run `migrator`, restart `api` and `worker`, then `web`; rollback to the previous tag); backups (nightly `pg_dump -Fc`, zstd, age, `rclone` to R2 `seo-backups/daily/` with a 30-day lifecycle rule), Hostinger host snapshots enabled as the second copy and a manual snapshot before risky changes (verify in hPanel what the plan offers, and its plan-upgrade options), monthly scripted restore drill (`restore-verify.sh`, S-10); Sentry (Python and Next.js SDKs, 10% performance sampling), Healthchecks.io heartbeats (planner tick, backups, maintenance, `ops_health`), one Better Stack uptime check; Docker json-file log rotation |
| Tests | pytest with Testcontainers (`postgres:18`, `redis:8`): auth flows, permission coverage test, cross-tenant suite, RLS tests, Alembic migration check in CI, import-linter contracts, Taskiq smoke test (enqueue on both queues, retry by error class, worker restart, reconciler after a Redis flush), generated-client drift check; Vitest and Playwright scaffolding in `apps/web`; first restore drill run and recorded |
| Acceptance criteria | A user can sign up, verify email, sign in, create a workspace and project, invite a member with a role and call `GET /api/v1/me`; a second workspace cannot read the first's project (404); the nightly backup lands in R2 encrypted and the first restore drill passes and is recorded; deploy from main to production in under 10 minutes with migrations; a forced failure reaches Sentry and a missed heartbeat alerts from Healthchecks; Taskiq passes its smoke test or Celery is adopted; steady `idraft.slice` memory recorded and under 5.6 GB (70% of the 8 GB cap); the migration rehearsal onto a scratch host is scheduled |
| Risks | Taskiq maturity (fallback: Celery, decided by the smoke test); own auth module is security-critical code (security checklist, tests for token hashing, session revocation and TOTP); two toolchains in one repo; no preview deployments with self-hosted Next.js (Playwright against the Compose stack in CI instead) |
| DoD | Section 2 plus: security checklist items for Phase 1 in doc 31 ticked |

### Phase 2: Brands, entities, domains, taxonomy

**Objective:** The shared vocabulary that SEO and AI both depend on.

| Area | Content |
|---|---|
| Features | Entity editor (own brand, competitors, products), aliases with match modes and negative aliases, entity domains with scopes, project roles, taxonomy vocabularies and terms (tree), alias test tool (paste an answer, see highlighted matches) |
| Database | `core.domains`, `core.domain_categories` (seed), `core.urls`, `core.url_remap`, `core.locations`, `core.provider_location_map`, `core.entities`, `core.entity_aliases`, `core.entity_domains`, `core.project_entities`, `core.project_domain_roles` (view), `core.taxonomy_vocabularies`, `core.taxonomy_terms`, `core.publishers`, `core.publisher_domains` |
| Backend | URL canonicalizer v1 with test vectors (doc 14 section 3); domain resolver; alias automaton compiler (used later by extraction, built now for the test tool); location sync job (DataForSEO locations, free) |
| Frontend | Onboarding steps 1 to 3 (project, domains, competitors), entities screen, taxonomy screen |
| Tests | Canonicalizer property tests and vectors; resolver specificity tests; automaton tests (overlap, negatives, possessives) |
| Acceptance criteria | A project has an own brand with domains and 5 competitors; the alias test tool highlights correct spans on 20 sample answers from Phase 0 fixtures; locations searchable |
| Risks | Alias semantics too complex for users (mitigate with presets and the test tool) |

### Phase 3: SEO keyword system

**Objective:** Manage tracked keywords at scale, with metrics.

| Area | Content |
|---|---|
| Features | Add keywords (single, bulk paste), CSV import with preview and duplicate handling, groups, tags/topics assignment, depth profiles, schedules, keyword metrics (volume, CPC, KD, intent) on creation and monthly, export |
| Database | `seo.keywords`, `seo.tracked_keywords`, `seo.tracked_keyword_config_history`, `seo.keyword_groups`, `seo.keyword_group_members`, `seo.tracked_keyword_terms`, `seo.tracked_keyword_competitors`, `seo.keyword_metric_snapshots`, `seo.keyword_metrics_current`, `seo.keyword_imports` |
| Backend | Keyword APIs; import pipeline (R2 upload, parse, preview, confirm); Labs `keyword_overview` adapter and `keyword_metrics` workload through the full task ledger; schedules API; quota checks |
| Frontend | Rank Tracker table shell (keywords, metrics, no ranks yet), import wizard, groups sidebar, keyword settings |
| Tests | Import duplicate matrix (doc 08 section 3.3), Labs adapter contract tests, quota enforcement |
| Acceptance criteria | Import 5,000 keywords from CSV in under 2 minutes with a correct preview; metrics appear within 5 minutes; cost events recorded and visible in a basic costs table |
| Risks | Labs type traps (competition string vs float); Google Ads batch failure mode (not used as primary) |

**As built (step 5, part 1, keywords).** The backend of this phase is built on the branch `backend/keywords` (plan `docs/superpowers/plans/2026-10-01-keywords.md`, tasks 1 to 11, each reviewed before its commit); it was merged to `main` on 2026-10-05. It has the tables above (and `core.urls`), keyword and tracked keyword routes with bulk changes, groups and term assignments, the Labs `keyword_overview` adapter and the `keyword_metrics` workload through the ledger, schedules, runs and project settings, the cost rollup with `GET {W}/costs`, `GET {W}/budgets/status` and `GET {W}/price-book`, and keyword imports from pasted text, JSON rows and a CSV upload. Differences from the table:
- **Export** moved to step 7 (SEO analytics), with the rank history worth exporting.
- **Not built:** XLSX imports, the presigned `upload-url` route, the `competitors` import column, the `Idempotency-Key` check on the import routes, schedule previews and the `cron` cadence. They go to step 10 unless asked sooner. Doc 19 section 3.6.3 has the detail.
- **Rank columns** (current position, change against yesterday, ranking URL) on tracked keyword rows wait for rank collection, the second part of step 5.
- **Acceptance.** `backend/tests/worker/test_import_acceptance.py` runs the criteria through the API and the worker against fakes, with shortened tick intervals: a CSV of 5,000 keywords reaches a correct preview in under 2 minutes; confirming writes all 5,000 with their groups; their metrics arrive without anyone asking (the planner's new-keyword step, live Labs calls, ingest), each keyword asked for once; and the cost events show in `GET {W}/costs` after the rollup. The test does not time the 5 minute limit for metrics against the real provider.

### Phase 4: SEO rank collection

**Objective:** Reliable daily rank collection with SERP features and AI Overview, stored immutably.

| Area | Content |
|---|---|
| Features | Scheduled rank checks by depth profile, "check now" (live), SERP snapshots, feature tracking, AI Overview capture (as SERP feature and AI observation), competitor ranks, current state, rank events |
| Database | `seo.serp_snapshots`, `seo.serp_features`, `seo.serp_feature_types` (seed), `seo.domain_rank_observations`, `seo.tracked_keyword_state`, `seo.serp_current_results`, `seo.rank_events`; `ai.engines` (seed), `ai.observations`, `ai.citations` (for AIO), `ops.derivation_log`; `dispatched_at` and `ops.task_attempts` |
| Backend | DataForSEO SERP adapter (submit, `tasks_ready` polling every 60 s and every 30 s while a collection window is open, sweeper, fetch, normalize v1 per doc 06 section 5); ingest transaction; planner/dispatcher for `seo_rank` with staggering and fairness; retry policy; reconciliation; cost capture and daily reconciliation with `user_data`; competitor backfill job from stored snapshots |
| Frontend | Rank Tracker with current rank, change, URL, features, AIO state, competitor columns, sparkline; Keyword Detail v1 (rank history with depth bands, SERP snapshot viewer from R2, features strip, AIO history) |
| Infra | Spool tmpfs; R2 lifecycle for `serp_raw` |
| Tests | SERP parser gold set (doc 26 section 4); feature mapping; AIO parsing (cached, async, absent); idempotency (double planning, duplicate `tasks_ready` entries, Redis flush); retry per error kind; load test with 10,000 recorded payloads |
| Acceptance criteria | 5,000 keywords collected daily for 14 consecutive days with at least 98% of checks ingested within window + 6 h; zero duplicate snapshots; SEO gold set passes 100% on rank extraction and features; per-keyword cost matches the price book within 5% after reconciliation |
| Risks | Standard-queue turnaround spikes (window sizing); Google SERP changes (schema hash check in the test suite, `schema_mismatch` rate); async AIO billing surprise (budget alerts) |

**As built (step 5, part 2, rank collection).** The backend of this phase is built on the branch `backend/rank` (plan `docs/superpowers/plans/2026-10-05-rank-collection.md`, tasks 1 to 11, each reviewed before the next; merged to `main` on 2026-10-06). It has the rank tables (migration 0013), the SERP parser v1, the pure rank rules, the ingest tick, the `seo_rank` workload with its default daily schedule and the first check of new keywords, the rank state on tracked keyword rows, the rank history, SERP snapshot, feature, AI Overview history, raw and rank event routes, check now (live SERP, `POST {P}/seo/check-now`), the balance check and the daily cost reconcile, and the failed and stale state of keywords. Doc 06, 09, 10, 19, 21 and 27 have "As built (step 5, rank collection)" notes; the carried items are in the review log (F78, F91 to F98). Differences from the table above:

- **Not built:** the `ai.*` tables and the AI observation of the AI Overview (it is a SERP feature until step 8), competitor backfill from stored snapshots and `ops.derivation_log` (step 7), the shared fetch cache, the data quality tables, the SEO gold set in CI, and the 14-day production soak (it needs the production host, step 6).
- **Frontend:** the rank columns, rank history and SERP screens of the web app are not built; the web app follows the contract in its mocks (`state` on each tracked keyword) and has no real rank data to show yet.
- **Acceptance.** `backend/tests/collectors/test_rank_acceptance.py` runs the criteria through the real planner, dispatcher, submission, ready poll, fetch and ingest on a simulated clock against a provider that answers as DataForSEO does. The full run (`RANK_ACCEPTANCE=full`) was taken on 2026-10-06: 5,000 keywords over 14 simulated days (70,000 checks, 12 days at depth 20 and 2 deep-check days at depth 100) took 29 minutes. Every day had all 5,000 checks planned and at least 98% of them ingested by the end of the window plus 6 hours (the test asserts that bound each day; it does not record the exact share); one snapshot per task and per keyword and day, no duplicates, each task sent once, every keyword's state is its last check, and the recorded cost matched the run estimates by the price book (9.00 on a normal day, 33.00 on a deep day) within 5%. A small run (300 keywords, 3 days) is part of the suite. It proves the code against fakes, not DataForSEO's turnaround or answers: every SERP fixture is synthetic until spike S-01 (review log F97), and no real DataForSEO call has been made.

**As built (step 6, production runtime).** Built per `docs/superpowers/plans/2026-10-28-production-runtime.md`:
- **Docker Compose Stack:** `caddy`, `web`, `api`, `worker`, `postgres` (PostgreSQL 18), `redis` (Redis 8 with ACL users), and one-off `migrator` running on Ubuntu 24.04 (15 GB RAM VPS). Only Caddy publishes public ports (80 and 443) on `app.checknext.io`.
- **CI/CD Pipeline:** Images built from multi-target `backend/Dockerfile` and `apps/web/Dockerfile`, published to GHCR, and deployed strictly by digest. Deployments run database migrations before restarting application containers, and automatically roll back to `/srv/idraft/releases/previous.json` if healthchecks fail.
- **Nightly Backups and Restore Drill:** Logical backups (`infra/backup/pg-backup.sh`) execute with snapshot transaction isolation, custom format compression, age encryption, and promotion to Cloudflare R2 `seo-backups`. Automated monthly drills (`infra/backup/pg-restore-drill.sh`) restore into temporary scratch containers and verify row counts and table MD5 checksums against `manifest.json`.
- **Observability and Runbooks:** Continuous host monitoring (`infra/monitoring/host-check.sh`) watches disk usage, inodes, available memory, container health, and TLS certificate expiry. Seven operational runbooks added under `docs/runbooks/`.
- **Soak Status:** Infrastructure runtime is validated locally and via dry-run automation. Live 14-day production rank collection soak starts when the owner configures external provider credentials (WP6).

### Phase 5: SEO analytics

**Objective:** The rank tracking product users can run their SEO on.

| Area | Content |
|---|---|
| Features | Overview (SEO side), distribution, visibility (both variants), estimated clicks (labeled), SEO SOV, competitor views, keyword gap, landing pages (SEO), cannibalization flags, SEO alerts with digests, exports |
| Database | `seo.daily_project_metrics`, `seo.daily_page_metrics`, `seo.cannibalization_flags`, `ops.ctr_curves` (seed `ctr_v1`), `ops.alert_rules`, `ops.alert_events` |
| Backend | Rollup jobs; metric service returning `MetricValue`; alert evaluation with dedupe, digests, flapping suppression, anomaly hold; email, Slack incoming-webhook and custom webhook delivery (custom webhooks HMAC-signed, doc 19 section 5); cannibalization detector; export jobs |
| Frontend | Overview (SEO), Rank Tracker filters and saved views, Keyword Detail complete, Landing Pages, Competitors (SEO), Alerts screens, Costs screen v1 |
| Tests | Metric regression dataset (frozen expected outputs); depth-aware null cases; alert spam tests (algorithm update simulation) |
| Acceptance criteria | All SEO metrics in doc 09 available via API and UI with denominators; overview p95 under 300 ms on production data; a simulated mass movement produces one digest, not hundreds of alerts |
| Risks | CTR curve disputes (methodology page and version boundary support) |

### Phase 6: AI prompt system

**As built (step 8, slice 1, plan A, 2026-11-11).** The `ai.*` tables of slice 1 (migration 0018), the engine registry and the base plan (150 prompts, every second day since 2026-12-04 (twice a week until then), standard queue, one answer per engine; enforced through the quota row and the schedules until billing exists), the AI answer schedules, and the prompt and engine routes with their OpenAPI contract are built (plan `docs/superpowers/plans/2026-11-11-ai-prompts-a-data-and-prompts-api.md`). Collection, extraction, the answer and summary routes (plan B) and the screens (plan C) follow. Doc 04 section 8 and doc 19 sections 3.7.1 and 3.7.4 have "As built (step 8, slice 1)" notes.

**Objective:** Manage prompts as versioned measurement instruments.

| Area | Content |
|---|---|
| Features | Prompts CRUD with metadata, versions, change kinds, core/discovery/custom panels with membership history and lock, branded detection, prompt lint rules, bulk import, engine configuration per project, AI schedules |
| Database | `ai.prompts`, `ai.prompt_versions`, `ai.prompt_panels`, `ai.panel_memberships`, `ai.prompt_terms`, `ai.project_engines`, `core.keyword_prompt_links` (manual and generated links only in this phase) |
| Backend | Prompt APIs, version rules, panel membership rules and audit, template-based keyword-to-prompt generation (no LLM yet) |
| Frontend | Prompt list, prompt editor with lint hints, panels screen with sizing guidance (static until Phase 9 measures flip rates) |
| Tests | Versioning invariants, panel history exclusion constraint, branded detection |
| Acceptance criteria | 1,000 prompts imported into a core panel with topics; version change creates a new version and audit entry; locked panel rejects editor changes |

### Phase 7: AI collection

**As built (step 8, slice 1, plan B, 2026-11-11).** The ChatGPT scraper, the Gemini scraper and Google AI Mode through DataForSEO's standard queue (adapter and normalizer version 1), the `ai_prompt` workload (each active prompt once per schedule window on each enabled engine, at the engine's locations in the prompt's country; two windows a week with the base plan), Run now (which refuses what the planner would skip and counts the month's quota per task), the ingest tick and the answer routes are built (plan `docs/superpowers/plans/2026-11-11-ai-prompts-b-collection-and-extraction.md`). Not built: replicates, live answers, the AI Mode keyword workload, fan-out and retrieval tables, the coverage route. The first real run is `docs/ops/ai-first-run.md`; it includes a probe for how the AI endpoints read `+` and `%` in a prompt, which no spike prompt contained.

**Objective:** Collect consumer-surface answers reliably and store them fully.

| Area | Content |
|---|---|
| Features | Weekly AI runs for ChatGPT, Gemini, AI Mode (prompt and optional keyword runs), replicates, run-prompt-now, raw preservation |
| Database | `ai.fanout_queries`, `ai.retrieval_results`, `superseded_by` columns; `provider_extras` |
| Backend | DataForSEO LLM Scraper (ChatGPT, Gemini) and AI Mode adapters; normalizers v1 (doc 07 section 5) incl. ads exclusion and refusals; planner expansion (engines x locations x replicates) with replicate spacing; cost capture |
| Frontend | Observation list and answer viewer (raw text, citations, no extraction yet), run status |
| Tests | Normalizer fixtures for each engine; ads-in-markdown handling (S-04 outcome); refusal detection |
| Acceptance criteria | Two consecutive weekly runs for 1,000 prompts x 3 engines with at least 95% valid observations; raw payloads in R2; costs match estimates within 10% |
| Risks | Provider schema drift (schema hash check in the test suite); consumer surface behavior change (model boundary markers) |

### Phase 8: AI extraction

**As built (step 8, slice 1, plan B).** Light extraction at ingest: citation roles, own and competitor mentions with evidence spans, and the fact row per answer under the project's derivation (migration 0019 lets uncertain, watched and product mentions be stored without a mention order); `GET {P}/ai/prompts-summary` reads Mentioned, Cited, the four outcomes (of valid answers only) and Share of voice from the fact rows, prompt weighted in topic rows. Recommendation, sentiment, structured lists, untracked entities and re-derivation are slice 2.

**As built (AI prompts plan D1, 2026-11-12, partly).** `GET {P}/ai/prompts-summary` gained the last answer times per row (`last_observed_at`, `last_valid_at`), the country, term and branded only scope, and on request cells per tracked entity (`include=entities`), for the Topics & Prompts page (plan `docs/superpowers/plans/2026-11-12-ai-prompts-d1-summary-additions.md`, Tasks 1, 2 and 5; doc 19 as built note). `compare` and `include=series` were built later, by AI visibility WP-12 (see its As built note below). The web client is regenerated by the web session (`pnpm gen:api`).

**As built (AI prompts plan D2, 2026-11-12).** For the Citations page, the prompt inspector's Citations tab, the fan-out view and the bulk bar: sources by registrable domain and by page with their share, the citations behind them and the period before for new sources, the ChatGPT fan-out queries already stored (counting the lists the 16 KB bound cut), Run now for up to 150 prompts as one manual run (`POST {P}/ai/runs`), and bulk archive (`POST {P}/prompts/bulk-archive`). Plan `docs/superpowers/plans/2026-11-12-ai-prompts-d2-citations-fanout-bulk.md`; doc 19 sections 3.7.1, 3.7.5 and 3.7.7 and doc 13 have the as built notes. No migration; the 20 manual runs a day are unchanged. The web client is regenerated by the web session (`pnpm gen:api`).

**Objective:** Turn answers into trustworthy, versioned facts.

| Area | Content |
|---|---|
| Features | Mentions with evidence spans, structured rank, mention order, prominence, recommendation, own-brand sentiment, citation roles, untracked entity candidates, re-derivation on alias changes |
| Database | `ai.derivations`, `ai.entity_mentions`, `ai.observation_facts`, `ai.entity_candidates`, `ai.citation_entity_links` |
| Backend | Extraction stages 1 to 10 (doc 13), LLM adjudication stage with budget, derivation management and re-derivation jobs |
| Frontend | Evidence viewer highlighting, entity candidate list, alias test tool connected to real observations |
| Tests | AI gold set (doc 26 section 4) with targets from doc 13 section 7 as merge gates |
| Acceptance criteria | Gold set targets met; re-derivation of 100,000 observations completes in under 1 hour without blocking ingest; LLM adjudication spend under the project cap |
| Risks | Ambiguous brand names; recommendation rules precision (LLM fallback coverage) |

### Phase 9: AI analytics

**Objective:** Honest AI visibility metrics with uncertainty.

| Area | Content |
|---|---|
| Features | Mention, citation, mention-and-citation, four-outcome mix, recommendation, SOV, citation share, structured top-3, prominence, first-mention, sentiment distribution, by topic/intent/engine/country/language; Wilson and fixed-panel intervals; period comparison (paired); volatility; version boundaries; AI alerts; Prompt Explorer complete |
| Database | `ai.daily_prompt_engine_metrics`, `ai.daily_domain_citations`, `ai.project_source_stats`, denominator view |
| Backend | Rollups; metric service (doc 16 section 13); statistics functions (Wilson in SQL and Python, bootstrap, Newcombe, RBO, BH filter); flip-rate measurement feeding panel sizing |
| Frontend | Overview (AI side), Prompt Explorer, statistics drawer (basic), competitor AI view, topic breakdowns |
| Tests | Statistical reference values; metric regression dataset; SOV invariants |
| Acceptance criteria | Every AI metric returns `MetricValue` with n and interval; SOV query over 12 weeks under 200 ms; period comparison flags only interval-excluding-zero changes |

**As built (AI visibility WP-01, 2026-11-13): backend scaffolding.** The 22 routers and 13 schema
modules of docs/ai-visibility/MASTER-PLAN.md section 3.3 exist empty and are registered; permission
keys `layouts:manage` and `notes:write`; problem codes `precondition_failed`, `panel_locked`,
`reason_required`, `core_panel_exists`, `template_language_unsupported`, `not_implemented`; one anchor
line per package in the route access and cross-tenant tests. No route, table or OpenAPI change
(plan `docs/superpowers/plans/2026-11-13-ai-wp-01-backend-scaffold.md`).

**As built (AI visibility WP-03, 2026-11-13): contract pack.** The wave 1 and wave 2 API shapes
are in `backend/openapi/v1.json` and the web client: 14 routes answer `501 not_implemented` after
their access checks, and 11 built operations gained optional parameters, body members and
response fields that answer `501` when used (the prompts summary ones were built by WP-12, see its As built paragraph below). No table, no behaviour change for an existing caller
(contract notes in docs/ai-visibility/contracts/README.md; plan
`docs/superpowers/plans/2026-11-13-ai-wp-03-contract-pack.md`).

**As built (AI visibility WP-11, 2026-11-13): layouts API.** The five layout routes of doc 19
section 3.11.5c are built (`GET {W}/layouts/{screen}` with an `ETag`, `PUT` and `DELETE`
`{W}/me/layouts/{screen}`, `PUT` and `DELETE` `{W}/layouts/{screen}/default`) on the new table
`core.layouts` (migration `0021_layouts`, doc 04 section 11.6a): row-level security with a
restrictive owner policy so personal layouts stay private in the database too, validation against
the catalog JSON generated by `pnpm gen:layout-catalog` (checked fresh on both sides), `If-Match`
with `412`, one writer per screen at a time, audit entries `layout.default.set` and
`layout.default.remove`, and the screen key `inspector.topic` added. Rows built: BE-LAYOUTS-01 to
04, 06 to 08, 13 (privacy per layer, permission per role, concurrency; the cross-tenant suite
lines are T6 of the plan) and 15, and CF-29. Rows confirmed: 09 (the API never stores the built-in default)
and 14 (the stored document is answered as stored, `schema_version` stored). Decision rows: 10
(presets are code, no preset route) and 11 (the team default is the only sharing). The migration is
not applied to the shared development database by this package: `alembic upgrade head` is run there
by the coordinator with the ops session (plan `docs/superpowers/plans/2026-11-13-ai-wp-11-layouts-api.md`;
contract note docs/ai-visibility/contracts/c12a-layouts.md).

**As built (AI visibility WP-12, 2026-11-13): prompts summary additions.** Every addition of contract
C2 is built on `GET {P}/ai/prompts-summary` and none answers `501` any more: `compare=previous_period`,
`previous_year` and a custom compare window with `previous` cells; `include=total` with `rows=topics`
or `rows=none`; weekly points pooled by rule (a prompt point holds 4 weeks, a topic, total or country
point with fewer than 10 prompts holds 4 weeks, clipped to the window) with the point fields
`prompts`, `is_pooled` and `pool`; entities per week in the series; co-mentions per engine; the
outcome and opportunity filters; `group_by=country`; and the small cells of `include=cells` (Cited
among answers with citations, own citation share, First mention, fan-out presence and mean).
`group_by=language` stays `422` (code `not_built`). Statements per option are fixed by a test (a
plain summary plus 0 to 5, `rows=none` minus 2). Measured on 150 prompts and 3,600 facts: plain
359,562 B in 26 to 35 ms; `include=series,entities` with all rows 2,094,174 B in about 207 ms, and
12 to 16 KB in 140 to 155 ms with `rows=topics` or `rows=none` plus `include=total` (the recommended
shapes). Co-mentions need table statistics: without them the planner timed out (62.8 to 69 s), with
the leaf partitions analyzed it takes 0.4 s, so `ANALYZE` on `ai.entity_mentions` and
`ai.observation_facts` belongs in the runbook after a restore, an upgrade or a large backfill (ops
session). No table or migration. Rows built: BE-METRICS-05, 06, 13, 14, 15, 21, 22 (country), CF-01,
CF-06, OV-N1 to N4, N10, N14, N15; confirmed: BE-METRICS-01 to 04, 07, BE-TOPICS-04 to 06 (plan
`docs/superpowers/plans/2026-11-13-ai-wp-12-summary-lane.md`; contract note
docs/ai-visibility/contracts/c2-summary.md; doc 19 section 3.7.6 as built note).

**As built (AI visibility WP-13, 2026-11-13): prompts lane.** The C1 stubs and additions are built:
lint by items with tracked prompts, near duplicates, five more rules, a type suggestion and a cost and
answers estimate; the prompt type rule and its source; the branded override and provenance at create;
the quota and `GET {P}/ai/limits`; list filters, sort and `is_active=any`; bulk update and bulk archive
by filter; ETag and `If-Match` on `PATCH`; term assignments and `prompt_count` for prompts. No
`501` is left in C1 (contract note `docs/ai-visibility/contracts/c1-prompts.md`; spec notes in
docs/19-api-specification.md sections 3.5 and 3.7.1; plan
`docs/superpowers/plans/2026-11-13-ai-wp-13-prompts-lane.md`).

**As built (AI visibility WP-14, 2026-11-13): sources lane.** The source reads of doc 19 section 3.7.7 are filled
(weekly series, `cited_with`, the role split per engine, `min_support`, the market filter `filter[country_iso]`), new and
lost sources are built (`GET {P}/ai/sources/changes`, docs/16 C5 and C6), and three routes are new:
`GET {P}/ai/sources/diversity`, `GET {P}/ai/sources/domains/{registrable_domain}` and `GET {P}/ai/sources/prompts`;
fan-out queries can be read by topic (`include=topics`) and the 16 KB cut of the stored extras now spares the queries
(the other lists are cut first). No migration of its own and no new table: every read is a grouped
query over the existing tables. Rows built: BE-SOURCES-05, 06, 07, 11, 20, 22 and 25, BE-FANOUT-03 (the cut order is
narrowed and the cut is measured by a read only query for the ops session; the truly unbounded storage of the queries
is WP-57's BE-FANOUT-02), BE-TOPICS-12, CF-05, CF-07 to CF-10, OV-N6 and OV-N7. Rows confirmed (behaviour kept, tests
unchanged): BE-SOURCES-01 to 04 and BE-FANOUT-01. Flagged citations (`unresolved_redirect`, `engine_internal`) are now
left out of the aggregate source reads by default, with the toggles `include_unresolved_redirects` and
`include_engine_internal` to count them again: the default is the one constant `FLAGGED_COUNTED_BY_DEFAULT`
(`backend/src/idraft/api/ai/source_routes.py`), so reversing it is one line. This changes the numbers of requests that were
already answered: the coordinator approved it and the owner confirms it in the morning (open question O1 of the plan).
Not built: categories (WP-60), the `-trend` sort and the marking of `engine_internal` at ingest (plan
`docs/superpowers/plans/2026-11-13-ai-wp-14-sources-lane.md`; contract note
docs/ai-visibility/contracts/sources-additions.md; measurement docs/ops/ai-fanout-cut-measure.md).

**As built (AI visibility WP-31, 2026-11-14): settings and engines.** The device of Google AI Mode is built end to end:
`provider_params.device` on the engine routes (doc 19 section 3.7.4), migration `0023` (a column grant of
`UPDATE (provider_params)` on `ai.project_engines` to `app_api`, no data change), the collector sending the saved
device, and a device control on the Engines page. The Engines page gains a class badge per engine, a Perplexity API row
that reads "Not available yet" and cannot be switched, and a cost change summary after a switch; Settings gains a read
only Data retention page and an Added column on Entities; `features/onboarding` exports the setup checklist with its
three AI steps. Rows built: BE-ENGINES-10, WB-SET-06, 07, 08, 11, 14 and 17 (the steps and the component; nothing mounts
it until Overview is live, WP-33 and WP-40). Rows confirmed (behaviour kept, tests added or named): BE-ENGINES-01 to 04
and 12, WB-SET-01 to 03, 09, 10 and 12, WB-IA-09. Not built: a dismissal that is kept per project (no stored flag
exists), "Show setup checklist" in Settings > General, and any editable retention. Mobile sends os `android`, which no
live call has confirmed (plan open question 4). The end to end flow is `apps/web/e2e/flows/ai-settings.spec.ts`
(plan `docs/superpowers/plans/2026-11-14-ai-wp-31-settings.md`; contract docs/ai-visibility/contracts/wp-31-engines-device.md).

**As built (AI visibility WP-26 backend, 2026-11-13): answer compare.** The evidence viewer's compare route is built:
`GET {P}/ai/observations/{observation_id}/compare` (`data:read`) gives what an answer gained, lost and kept
against the newest earlier valid answer of the same prompt and engine that named the own brand: tracked entities
by id and cited sources by registrable domain, flagged citations (`unresolved_redirect`, `engine_internal`) left
out. No earlier such answer is `404 no_baseline`. Five statements read it (not counting `set_config`), whatever the size of the answers
(`tests/api/ai/test_answer_compare.py` fixes the count); the compare route adds no table. The route was a `501`
stub from the contract push (T0). The three additive fields are built: `answer_sha256` and `raw_sha256` on the
answer detail (the hash of the answer text and of the provider body as received, still given after the raw body
expires) and `quote` per citation, read from the Gemini scraper `snippet` and the AI Mode reference `text` (ChatGPT
gives none), which is migration 0024 (`ai.citations.quote`, one nullable column, expand only). Rows built:
CF-25 (offsets were already filled, now proven by tests), CF-26, BE-SOURCES-21, BE-REPORTS-04 (contract note
docs/ai-visibility/contracts/evidence.md; doc 19 section 3.7.6 as built note; plan
`docs/superpowers/plans/2026-11-13-ai-wp-26-evidence-viewer.md`).

**As built (AI visibility WP-26 web, 2026-11-14): evidence viewer.** The answer viewer in the prompt inspector
has three views: Evidence (marked text with inline citation markers that jump to the source list and back, and an
entity toggle list), Formatted (an in-house markdown subset renderer: no library, HTML shown as text, images
dropped, links only for http, https and mailto, never `dangerouslySetInnerHTML`) and Raw (the provider JSON, fetched
on open and only with `raw:read`, cut at 200,000 characters with a note). It adds `QuoteBox`, the quoted passage
section, the facts footer with the answer and raw hash (12 hex characters shown, the full value copied), the answer
compare panel (gained, lost and kept in words, no earlier answer is an empty state and not an error), "Open at the
provider" and the hash lines on the Latest cards of the prompt inspector. Rows built: SC-11, SC-23, WB-ANS-10 to
WB-ANS-16, WB-SRC-04 (as the reusable `QuotedPassage` plus its use in the viewer; mounting it in the cited URL
inspector is WP-22), WB-PI-23. Rows WB-ANS-01 to WB-ANS-09 are confirmed by tests (row to test map in
docs/ai-visibility/contracts/evidence.md). The answer compare is the gained, lost and kept summary: the two column
text comparison belongs to Prompt Detail (WP-52). Accepted deviations: the quoted passages section is absent when no
citation has a quote (ChatGPT gives none) instead of showing an empty state; the answer detail itself has no refetch
marker (it had none before this package; only the compare panel keeps its data under a refetch bar); a flagged
citation states its reason as visible text instead of a tooltip.

**As built (AI visibility WP-27, 2026-11-14): Add prompts dialog.** The Add prompts dialog is rebuilt (requirement R-10) in
`apps/web/src/features/prompts/add/`, `topic-picker/` and `limits/`, mounted on the Prompts screen through
`useAddPrompts` (header button, empty states, topic row menu and drawer; `N` opens it and is listed in the shortcut
sheet). The fields are Prompts, Country, Language, Topics and a Details disclosure (Type, Intent, Stage, Importance,
Branded). A pasted list is checked line by line by the lint (the `items` shape with language and country): a check list
groups lines by outcome (cannot be added, warnings, will be added, already tracked, archived, repeats), names the seven
lint rules, and counts are announced once the typing settles. A plan block shows answers a month, cost per engine
("under $0.01" or "no price in the price book", never $0.00), the workspace quota ("N of L used, M after this add",
over the room blocks), the cost and manual runs of asking now (only with `runs:trigger`), the next run ("Scheduled
answers are paused" when no schedule is active), and the reason a disabled Add is disabled. `is_branded` is sent only
when the person chose Always or Never, `prompt_type` is absent for "Set from wording". The topic picker (multi-select,
type to filter) picks existing topics and CREATES a topic by typing a name: topics are made on submit, before the
prompts, and a failed add says the topic was created and the prompts were not added; with no topic vocabulary in the
project an editor's first topic first makes the project's "Topics" vocabulary (kind topic, hierarchical). After the add:
a toast with Undo (Undo archives exactly the created ids, POST bulk-archive, never a delete), "Ask them now as well"
(one run per 150 prompts, stops at the first refusal), restore of archived lines, a result view (added, already tracked
with Show it, lines not added with the reason and a copy button) and the new rows tinted for 4 seconds. The mock for
`GET {P}/ai/limits` is one state-backed handler (`prompt-limits.ts`) that moves with an add, an archive and a run. Rows
built: PD-ADD-01..29 (split button chevron and "Generate from keywords" wait for WP-28, WP-44 and WP-46: the registry
`add/add-menu-entries.ts` is their seam), PD-LINT-*, PD-QC-01..06, PD-POST-01..05, PD-TOP-*, PD-ROLE-05, PD-STATE-*,
the matching WB-ADD rows and PD-TEST rows named in the plan
`docs/superpowers/plans/2026-11-14-ai-wp-27-add-dialog.md`. Not built (follow-ups): the "Asked next on <date>" tooltip on
"Not asked yet" cells and the "Added just now: N" filter chip (PD-POST-06), the header limits meter and the bulk "Add
prompt" action (T7), the full role and error map pass (T8), a per-line Restore button in the result view (the person
restores from Archived), and nesting depth in the topic list (the shared `MultiSelect` is flat, depth shows in the
label). Known defects left: the open topic list covers the footer buttons at 1280 px in light mode until Escape (shared
component), and the topic picker offers "Create topic X" next to a partial match. The 20 existing cases of
`add-prompts.test.tsx` (the plan said 22) are all kept: only assertions that pinned the old wire format, the old inline
findings and the old quota note changed (create body without `prompt_type`; lint body in the `items` shape; the quota and
findings facts now read from the check list and plan block; case 6 title extended; a `{Escape}` step after picking a topic;
result view copy). Checks: unit and component tests beside the files, and the end to end flows in
`apps/web/e2e/flows/ai-add-prompts.spec.ts` (create a topic on submit, pick an existing one, failed add, Undo, N, axe at
1280 and 390 in light and dark).

**As built (AI visibility WP-32, 2026-11-14): overview aggregates and competitors.** The seven routes the AI
Overview reads are built: `GET {P}/ai/metrics/overview` and `GET {P}/overview/ai` (one body), `GET
{P}/ai/metrics/{metric}` with its `series` (weekly, the summary's pooling reused) and `breakdown` (eight dimensions),
`GET {P}/ai/competitors` (mention rate, share of voice, citation share, a suppressed recommendation rate and the top
competitor per engine; opt-in lost prompts and top sources) and `GET {P}/overview/competitors`. They are thin
adapters over the prompts summary, so every figure equals the Topics & Prompts number; only the citation units, the
prompt attributes, the lost counts and the top domains are new reads, each one grouped statement with a fixed count
(overview +4 with a planner guard, value and series +2 (`ai.citation_share` +4, with the guard), breakdown +2 or +3, competitors +5 with a planner guard, overview competitors +3).
No table, no migration. Built rows: CF-16, BE-METRICS-08 to 11, BE-METRICS-24 (the card read map, tested row by row),
BE-REPORTS-01, BE-REPORTS-03, BE-COMPETITORS-03 and 05; confirmed, not rebuilt: BE-COMPETITORS-01 and 02. Not built:
the SEO half of the Overview competitor table (SEO share of voice needs the CTR model of doc 09 section 7; decision
D13), the recommendation, structured rank, prominence and sentiment keys (S2, WP-54: recommendation answers `200`
suppressed, the others `501`), `ci` and `delta` (WP-58), version boundaries (WP-38), day and month series, source
categories (WP-60). Plan `docs/superpowers/plans/2026-11-13-ai-wp-32-overview-aggregates.md`; contract notes
docs/ai-visibility/contracts/c8-metrics.md and c5-competitors.md; the spec note is in docs/19-api-specification.md
section 3.7.9.

**As built (AI visibility WP-30, 2026-11-14): runs, costs, budgets and collection health.** The eight WP-03 stubs for this
package are built (branch `ai/wp-30-runs-costs`, plan `docs/superpowers/plans/2026-11-14-ai-wp-30-runs-costs.md`; contract
notes docs/ai-visibility/contracts/c3-collection.md and budgets-costs.md; API notes in doc 19 section 3.11.2). Backend:
`GET {P}/runs/{run_id}/ai-coverage` and `GET {P}/ai/collection/daily` (C3 and N5), budgets CRUD (`GET`, `POST`, `PATCH`,
`DELETE` `{W}/budgets`), `GET {W}/costs/forecast` and `GET {W}/costs/unit-costs`. No migration and no new table, so no
tenant-row entry and no grants. Every read is a fixed number of grouped statements that name the workspace as well as
row-level security: coverage 3 reads, daily 5 (4 with an engine filter), unit costs 4 tenant reads, the budget list 1,
whatever the size of the run, the window, the number of answers or the number of budgets. Web: the sidebar collection line
and the Updated link, the AI progress line and the degraded notice on Topics & Prompts, the two AI sections of the run
inspector, the cost per AI answer on the unit costs tab, and Settings > Budgets and usage (`/{workspace}/settings/budgets`
and `/{workspace}/{project}/settings/budgets`). The contract changed in one place: `valid` is `complete` plus `partial`,
`partial` left `InvalidByStatus` and `AiCoverageEngine.partial` was added (nothing consumed C3 before this package).
Guards, each with the test that fails when the guard is broken (the full lists are in the plan, tasks 1 to 7):
the `ai_prompt` workload check (`test_a_rank_run_is_not_an_ai_run`); the valid set `complete` and `partial`
(`test_partial_counts_as_valid_and_refused_empty_error_do_not`); the planned exclusion (`test_cancelled_and_skipped_cached_tasks_are_not_planned`);
current answers only (`test_a_superseded_answer_is_not_counted`); null, never 0 (`test_valid_rate_is_valid_of_planned_and_null_when_nothing_is_planned`,
`test_scheduled_is_planned_tasks_and_null_when_nothing_is_known`); the project day (`test_a_day_is_the_project_day`); the 92 day cap
(`test_a_window_over_92_days_is_too_large_with_limit_days`); grouped statements (`test_coverage_statements_do_not_grow_with_the_run`,
`test_daily_statements_do_not_grow_with_days_or_engines`, `test_unit_cost_statements_do_not_grow_with_answers_or_prompts`,
`test_budget_list_is_one_statement_beyond_setup`, which also check that every read names the workspace);
the run lookup scoped to workspace and project (`test_a_run_of_another_project_is_not_found`, `test_a_run_of_another_workspace_is_not_found`);
`budgets:manage` on the writes (`test_only_budget_managers_write`); the duplicate mapping, workspace level included
(`test_a_second_budget_for_the_same_scope_and_group_is_a_duplicate`); the workspace filter on update and delete
(`test_another_workspaces_budget_is_not_found_for_patch_and_delete`); a limited member's scope
(`test_a_member_limited_to_a_project_manages_only_its_budgets`); the audit snapshot (`test_each_write_is_audited_with_before_and_after`);
limit bounds (`test_a_limit_below_zero_or_over_the_column_is_refused`); `per_unit` null on zero and one rounding to the micro
(`test_an_engine_with_no_answers_has_null_not_zero`, `test_cost_per_answer_is_the_sum_of_costs_over_the_answers_with_a_cost_to_the_micro`,
`test_a_figure_halfway_between_two_micro_dollars_is_rounded_as_decimal_does`); costless answers left out
(`test_answers_without_a_cost_are_not_counted`); the paused schedule (`test_a_paused_schedule_adds_nothing`) and the missing price
(`test_a_run_with_no_price_leaves_the_project_out_not_zero`) in the forecast. On the web the pure model is pinned by
`lib/runs/ai-health-model.test.ts` (the 90 percent line, the 10 task minimum, one-decimal rate, "Last run" in the project's
zone) and the page by `budgets.test.tsx` (never red, "Not available" not 0, duplicate on Scope, read only banner).
Rows built: BE-COLLECT-10, OV-N5, BE-BILLING-PLAN-LINKS-11 and 15, BE-COLLECT-18 (closed as pinned and ready, below), BE-OPS-04,
WB-NAV-03, WB-OPS-02, 03, 04, 05 and 07, WB-SET-15. Rows confirmed (behaviour kept, tests named in the plan row map): the 22
rows of the plan section 8, among them WB-OPS-01 and 06 and BE-BILLING-PLAN-LINKS-08, 09, 10 and 14.
BE-COLLECT-18 is closed as "pinned and ready": the adapter sends `+` and `%` unescaped (an AI task carries the prompt exactly
as saved, while SERP escapes it), and the first real run answers whether the provider decodes them. The test file
`backend/tests/providers/dataforseo/test_ai_probe.py` pins what is sent and holds the verdict function
`verdict(sent, echoed)`, which reads the keyword the provider echoes back and says `not_decoded`, `plus_read_as_space`,
`percent_code_decoded`, `both` or `unknown`; if the real probe finds decoding, `test_serp_escapes_them_and_ai_does_not` is the
test to change with the adapter. BE-OPS-04: the AI payload shape hash now covers all three captured engines
(`backend/tests/providers/dataforseo/test_ai_payload_shapes.py`: every AI fixture is in the registry, each engine has a
captured fixture with its own recorded hash, and a new, removed or retyped field changes the hash while a longer list does not).
Not built: a forecast for workloads other than `ai_prompt`, a forecast by each schedule's own selector, and the answer to the
`+` and `%` question. Follow-ups: the mock price book has no AI endpoint prices (the Provider price column on the unit costs
tab is empty in the mock world); `PlainTable` has no pinned column (the budgets table scrolls inside its region at 390 px
without pinning Scope); a shared `RefetchBar` component does not exist (the budgets and unit costs tables each draw the same
static bar); the finished-run read behind the Updated link could also expose its error to the sidebar line (today the
line and the notice fail separately and quietly); and the `budgets.pageTitle` message was removed because the page takes its
title from `settings.items.budgets`.

### Phase 10: SEO and AI integration

**10a (MVP):** keyword-prompt links with suggestions (cluster, semantic, fan-out), AI Overview vs organic rank (same-check), AIO citation rate by rank bucket, SEO/AI matrix (keyword level) with thresholds, page intelligence (SEO + AI citations), `core.xch_keyword_weekly`.

**10b (post-MVP):** cluster-level matrix, longitudinal association analysis (doc 15 section 5.1), domain-level SERP vs citation dominance, AI-first opportunities, keywords-to-prompts suggestions into the inbox.

| Area | Content |
|---|---|
| Database | `core.xch_keyword_weekly`; link suggestion statuses |
| Backend | Link suggestion jobs, matrix service, page intelligence service |
| Frontend | SEO + AI Matrix screen, Page Intelligence, related prompts on Keyword Detail and related keywords on Prompt Explorer |
| Acceptance criteria | For a project with 1,000 keywords and 1,000 prompts, the matrix loads in under 800 ms and every cell drills down to observations; AIO citation rate by rank bucket shows Wilson intervals |

### MVP definition

A credible MVP is Phases 0 to 9 plus 10a:

- Daily rank tracking for up to 10,000 keywords per workspace on one host, with SERP features, AI Overview presence and citation, competitor ranks, depth-aware history, visibility, SOV, landing pages, cannibalization, alerts, exports.
- Weekly AI tracking for up to 1,000 to 2,000 prompts per project across ChatGPT, Gemini and AI Mode, with replicates for a priority subset, full raw evidence, versioned extraction, mention and citation separated, recommendation and structured rank, intervals, Prompt Explorer.
- The keyword-level SEO/AI matrix and page intelligence joining both.
- Multi-tenant auth, RBAC, audit, budgets, cost metering, backups with a monthly restore drill, monitoring.

Not in MVP: discovery inboxes (manual and CSV entry only), first-party integrations, source intelligence beyond top domains/pages, official API benchmarks, claims, diagnostics panels, experiments.

### Phase 11: Keyword and prompt discovery

Features: keyword candidate inbox (Labs ideas, suggestions, related, ranked keywords, domain intersection, autocomplete, PAA and related searches from stored SERPs, GSC basic import, fan-out queries), opportunity score, promote flows; prompt candidate inbox (PAA, GSC questions, templates, LLM variants with budget, uploads), near-duplicate detection; auto-clustering by SERP overlap; AI demand estimates (labeled). Database: `seo.keyword_candidates`, `ai.prompt_candidates`, `seo.ai_demand_snapshots`. Acceptance: a project can go from 10 seed keywords to 200 reviewed candidates and 100 promoted keywords and prompts in one session; generated prompts never display volume. The shared fetch cache ([ADR-017](adr/ADR-017-shared-fetch.md), `ops.fetch_cache`) is built in this phase or later.

### Phase 12: First-party integrations

The Search Console connection, the property picker and the per-URL watchlist are pulled forward as build step 7b and specified in [32-page-performance.md](32-page-performance.md); the rest of this phase is unchanged. Features and design per [18-first-party-integrations.md](18-first-party-integrations.md): GSC OAuth, 16-month backfill, daily sync, query/page matching to keywords and URLs; GSC generative AI report import (CSV); Bing Webmaster API and AI Performance import; GA4 AI referrals (Google channel and our classifier side by side); Cloudflare AI crawler stats; optional server log upload; envelope encryption of tenant credentials (`ops.secrets`, doc 24 section 5.2), deferred from Phase 1 by ADR-022. Acceptance: GSC backfill for a 16-month property completes within quota; page intelligence shows GSC columns labeled as GSC; imported AI reports keep file provenance and filters. Risk: Google OAuth app verification for external customers (start the process in Phase 11).

### Phase 13: Source intelligence

Features: domain categories (seed list, rules, LLM classification), publishers, source graph traversals, new/lost sources, category mix per engine, competitor source overlap, publisher opportunities, retrieved-not-cited analysis, pages repeatedly influencing topics, DataForSEO LLM Mentions landscape (optional), ads presence per engine. Acceptance: Citation Intelligence screen answers the doc 14 section 6 questions with drill-down to observations.

### Phase 14: Advanced statistics and benchmarks

Features: population intervals (cluster bootstrap), BH filtering extended from the Phase 9 AI movers list to every mover list, detectable-change sizing extended beyond the Phase 9 panel sizing, answer similarity (MinHash) after gold validation, SEO SERP volatility index, layout-aware click estimate (labeled), official API benchmark engines (OpenAI, Perplexity, optionally Anthropic) with fan-out comparison to the ChatGPT scraper, local classifier evaluation for extraction. Acceptance: statistics drawer offers both inference modes with explanations; benchmark series never pooled with consumer series.

### Phase 15: Advanced intelligence

Features: "Why am I losing this keyword/prompt" diagnostics (doc 15 sections 7 and 8), fan-out rank coverage (F5), claims extraction and review workflow, content gap analysis (topics/entities in competitor-recommending answers absent from owned pages), experiments (treatment and control prompt panels, before/after with paired comparison), hyperlocal tracking, Copilot via Bing SERP, fallback provider adapters when triggered (doc 05 section 5). Acceptance per feature, each with evidence vs hypothesis separation.

## 4. Cross-cutting milestones

| Milestone | When | Gate |
|---|---|---|
| Architecture freeze | end of Phase 0 | signed-off docs, spikes done |
| Internal alpha (own projects) | end of Phase 5 | SEO product used internally for 2 weeks |
| AI alpha | end of Phase 9 | AI metrics reviewed against manual spot checks on 100 answers |
| MVP launch (internal and first clients) | end of 10a + hardening | DoD, security checklist, restore drill, cost reconciliation within 5% |
| External SaaS readiness | after Phase 12 | DPA, Google OAuth verification, DataForSEO resale confirmation (Q-03), penetration test, PITR (pgBackRest), API keys, GFS backups (ADR-022 triggers in doc 28) |
