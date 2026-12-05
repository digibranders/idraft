# 27. Cost Model and Provider Cost Metering

Status: Draft for architecture freeze
Last updated: 2026-12-05
Price basis: DataForSEO, Cloudflare R2 and LLM vendor prices verified 2026-09-29 (`research/01`, `02`, `04`, `08`). The Hostinger price is not verified here: the owner enters it from the invoice. All figures USD, excluding tax.
Related: [ADR-023](adr/ADR-023-shared-hostinger-vps.md), [ADR-022](adr/ADR-022-python-backend-simplified-platform.md), [06-dataforseo-seo-integration.md](06-dataforseo-seo-integration.md) section 6, [07-dataforseo-ai-integration.md](07-dataforseo-ai-integration.md) section 7, [23-backup-disaster-recovery.md](23-backup-disaster-recovery.md) section 14, [28-data-growth-scaling.md](28-data-growth-scaling.md)

## 1. Unit prices used

| Item | Price | Status |
|---|---|---|
| DataForSEO Google organic SERP, standard queue | $0.0006 per page of 10 results | Verified; linear per page per current FAQ (S-01 confirms on our account) |
| Priority queue / Live | $0.0012 / $0.002 per page | Verified |
| Async AI Overview surcharge | +$0.0006 per standard task when an async AIO is fetched; refunded otherwise. Since 2026-12-05 only the Google AI Overview check asks for it (section 3.4); rank checks no longer do | Verified text; additive reading used (a task is 2 units, $0.0012, section 3.4) |
| Resolve poisoned Google results (SERP) | +1 page unit per queued task at any depth: $0.0006 standard, $0.0012 priority; not sent on live | Measured 2026-11-23 (page one task $0.00074 to $0.00132, depth 75 task $0.0043 to $0.0053) |
| ChatGPT scraper, Gemini scraper, AI Mode | $0.0012 standard, $0.0024 priority, $0.004 live, per task | Verified |
| Labs `keyword_overview` | $0.012 per call + $0.00012 per keyword (up to 700 per call) | Verified |
| Labs list endpoints (ideas, related, ranked keywords, intersection) | $0.012 per task + $0.00012 per returned item | Verified |
| Google Autocomplete (SERP) | $0.0006 per standard task | Verified |
| AI Keyword Data | $0.01 per task + $0.0001 per keyword | Verified |
| LLM Responses (official APIs via DataForSEO) | $0.0006 (live) + vendor cost | Verified |
| Official APIs direct (per 1,000 grounded prompts, 300 in / 800 out tokens, 1 search) | OpenAI cheapest search-capable model about $10.43 to $11.23; ChatGPT-closest model about $35.50 to $75.50; Perplexity Agent API `sonar` about $4.58 to $4.83 | Verified prices, computed totals (`research/04-official-llm-apis.md`) |
| Hostinger VPS (4 vCPU, 16 GB RAM, 193 GB disk), shared with a second project | Monthly invoice `I`; idraft pays half, `H = 0.5 x I` | Owner invoice, not verified here (D-H1 in doc 30) |
| Dedicated VPS for idraft alone, 16 GB (`H16`) or 32 GB (`H32`) | Provider price, owner enters | Owner invoice, not verified here; used only after the scaling steps in doc 28 section 7 |
| Host snapshots / backups from Hostinger | Included in the plan or priced extra | Verify in hPanel; never counted as the only backup |
| R2 Standard storage | $0.015 per GB-month; free 10 GB-month, 1M Class A, 10M Class B per month; egress free | Verified |
| Monitoring (Sentry, Healthchecks.io, Better Stack free tiers) | $0 within free limits | Verified limits in doc 25 |

Calendar conventions: a month is 30 days for daily schedules, 4.33 weeks for weekly schedules, one run for monthly schedules (the default for rank checks, since 2026-12-05) and 365 / 24 = 15.2 runs for schedules every second day (the AI prompts and the Google AI Overview check).

## 2. Fixed infrastructure

| Item | V1 monthly | Notes |
|---|---|---|
| Hostinger VPS, idraft's half (`H`): 8 GB RAM cap, fair-share CPU, 90 GB disk budget ([ADR-023](adr/ADR-023-shared-hostinger-vps.md)) | `H` = 50% of the Hostinger invoice | Owner enters the amount (D-H1); one host serves the Next.js app and the API next to a second project |
| Host snapshots from Hostinger | $0.00 if included in the plan | Second backup copy ([23](23-backup-disaster-recovery.md) section 1); verify in hPanel whether the plan includes them or charges extra, and add any charge to `H` |
| R2 raw payloads + nightly dumps | about $1.00 | Free tier covers the first 10 GB-month; about $1.45 to $6.20 by month 12 depending on volume ([23](23-backup-disaster-recovery.md) section 14.4); see section 7 |
| Error tracking, heartbeats, uptime (Sentry, Healthchecks.io, Better Stack) | $0.00 | Free tiers ([25](25-observability.md) section 12) |
| Transactional email (verification, invites, password reset) | $0.00 | Free tiers of common providers cover V1 volume (under 3,000 emails/month); pick in Phase 1 |
| Domain and DNS | excluded | Existing |
| **Total fixed** | **H + about $1 (R2) + $0** | Scenario totals in section 8 carry R2 in their storage column, so they add `H` only. The earlier flat figure of about $30 for fixed infrastructure no longer applies: the fixed cost is half of the Hostinger invoice, which this document does not price |

## 3. SEO rank tracking costs

### 3.1 Per tracked keyword per month (desktop, standard queue)

Since 2026-12-05 rank checks run once a month by default, on the project's anchor day (the project-local date of the first keyword's first check, at most the 28th), queued between 00:00 and 09:00 project time ([21](21-scheduler-workers.md) section 3). Every scheduled run whose cadence is not daily checks depth 100 for every depth profile. `weekly` and `weekly_light` are no longer offered for new keywords; a keyword that holds one keeps it and is checked like the others on a monthly or weekly cadence. Daily and weekly cadences stay choices in the project settings. `until_own_match_100` is not offered. `backend/src/idraft/ranks/depth.py`, `collectors/seo_rank.py`; decision of 2026-12-05 in `docs/superpowers/specs/2026-12-05-monthly-collection-schedule-design.md`. The default depth profile is `full`.

The rank task no longer loads the Google AI Overview, so there is no AIO surcharge on a rank check. The overview has its own check (section 3.4).

| Rank cadence (profile `full`, depth 100) | Checks per month | SERP (10 pages) | + poison pass | **Total per keyword per month** |
|---|---|---|---|---|
| **Monthly, default** | 1 | $0.0060 | $0.0006 | **$0.0066** |
| Weekly | 4.33 | $0.0260 | $0.0026 | $0.0286 |
| Daily | 30 | $0.1800 | $0.0180 | $0.1980 |

Arithmetic, one line per figure (a month is one run, 4.33 weeks or 30 days, section 1):

- Monthly SERP: 1 check x 10 pages x $0.0006 = $0.0060. Monthly poison pass: 1 task x 1 unit x $0.0006 = $0.0006 (`providers/dataforseo/serp.py`). Total: $0.0060 + $0.0006 = $0.0066.
- Weekly SERP: 4.33 checks x 10 pages x $0.0006 = $0.0260. Poison: 4.33 x $0.0006 = $0.0026. Total: $0.0286.
- Daily SERP: 30 checks x 10 pages x $0.0006 = $0.1800. Poison: 30 x $0.0006 = $0.0180. Total: $0.1980.
- The planner's own estimate (`collectors/seo_rank.py`) charges the poison unit on every queued task and no AIO unit: 1 x (10 + 1) x $0.0006 = $0.0066 a month on the monthly cadence, so the estimate and the figure above agree.

Before 2026-12-05 the figure was $0.2016 to $0.2340 a month (daily, with a 20% async AIO share in two readings) or $0.0291 to $0.0338 (weekly profile). The 20% share and the two readings are gone with the AIO surcharge. Mobile tracking doubles the cost for keywords tracked on both devices.

### 3.2 Scenarios requested in the brief (desktop, standard queue, SERP pages only)

| Keywords | Monthly, top 100 (default) | Weekly (top 100) | Daily, top 100 |
|---|---|---|---|
| 1,000 | $6.00 | $26.00 | $180.00 |
| 5,000 | $30.00 | $130.00 | $900.00 |
| 10,000 | $60.00 | $260.00 | $1,800.00 |

Monthly: keywords x 10 pages x $0.0006 (1,000 x 10 x $0.0006 = $6.00). Weekly: x 4.33 ($6.00 x 4.33 = $26.00 for 1,000, rounded). Daily: x 30. Add 10% for the poison pass (1 unit on 10 pages) and double for desktop plus mobile. The AI Overview check is separate (section 3.4). Section 8 uses the totals of sections 3.1 and 3.4.

### 3.3 Per SERP observation

| Depth | Standard | Priority | Live |
|---|---|---|---|
| 10 | $0.0006 | $0.0012 | $0.002 |
| 20 | $0.0012 | $0.0024 | $0.004 |
| 100 | $0.0060 | $0.0120 | $0.020 |

| Volume | Depth 10 | Depth 20 | Depth 100 |
|---|---|---|---|
| 100,000 SERP observations per month | $60 | $120 | $600 |
| 1,000,000 SERP observations per month | $600 | $1,200 | $6,000 |

### 3.4 Google AI Overview check per tracked keyword per month

Google AI Overview has its own check, every second day with the AI prompts: one Google organic SERP task per active tracked keyword (per device) at depth 10 with the async AI Overview, no poison pass, on the standard queue. A task is 2 units: $0.0006 for the page plus $0.0006 for the AI Overview, $0.0012 (`collectors/ai_overview_checks.py`). It is billed as the `ai_overview` job type and shows apart from rank checks in Costs and Runs. It runs only for projects with the Google AI Overview platform switched on, and it writes no rank.

- Checks per month: 365 / 24 = 15.2 (the same average `monthly_cost` uses).
- Cost per keyword per month: 15.2083 x $0.0012 = $0.01825, about $0.018.
- 1,000 keywords: 1,000 x $0.01825 = $18.25 a month.
- With the platform on, a keyword costs $0.0066 + $0.01825 = $0.02485 a month on the monthly rank cadence.

## 4. AI prompt tracking costs

### 4.1 Per prompt per month (standard queue)

The base plan asks every active prompt once every second day, one answer per platform per country, on the standard queue, at most 150 prompts (`backend/src/idraft/domain/ai_engines.py:78-169`, `ai/schedule.py:1-85`, migration `0058_ai_answers_every_second_day.py`). A month holds 365 / 24 = 15.2 runs (the same average `monthly_cost` uses). Replicates are not built: `answers_per_engine` is 1.

| Design | Tasks per prompt per month | Cost per prompt per month |
|---|---|---|
| **V1 default:** 3 engines (ChatGPT, Gemini, AI Mode), 1 answer each, every second day | 3 x 15.2 = 45.6 | 45.6 x $0.0012 = **$0.0548** |
| 2 engines, 1 answer each | 2 x 15.2 = 30.4 | 30.4 x $0.0012 = $0.0365 |
| 4 engines incl. ChatGPT forced-search variant as an extra series (not built) | 4 x 15.2 = 60.8 | 60.8 x $0.0012 = $0.0730 |

Google AI Overview is keyword-level: it has its own check per tracked keyword (section 3.4) and is not charged per prompt.

### 4.2 Scenarios requested in the brief

The base plan caps a workspace at 150 prompts; the larger rows are scale scenarios.

| Prompts | 3 engines, every second day, standard queue | Live mode, 3 engines, every second day |
|---|---|---|
| 100 | $5.48 | $18.25 |
| 150 (base plan maximum) | $8.21 | $27.38 |
| 500 | $27.38 | $91.25 |
| 1,000 | $54.75 | $182.50 |
| 5,000 | $273.75 | $912.50 |
| 10,000 | $547.50 | $1,825.00 |

Arithmetic: prompts x 45.6 tasks x $0.0012 (standard) or x $0.004 (live). For 1,000 prompts: 1,000 x 45.625 x $0.0012 = $54.75, and 1,000 x 45.625 x $0.004 = $182.50.

### 4.3 Per AI observation

| Volume | Standard | Priority | Live |
|---|---|---|---|
| One observation | $0.0012 | $0.0024 | $0.004 |
| 100,000 per month | $120 | $240 | $400 |
| 1,000,000 per month | $1,200 | $2,400 | $4,000 |

Official API benchmarks via LLM Responses cost roughly 5x to 50x per observation with cheap search-capable models and several hundred times with flagship models (documented examples $0.007 to $0.55 per call; vendor token and search fees dominate; S-16 measures our pinned models), which is why they are a small optional sample.

## 5. Keyword research and discovery

| Activity | Assumption | Monthly cost |
|---|---|---|
| Metrics refresh (Labs `keyword_overview`) | 10,000 keywords, monthly | $1.38 |
| New keyword metrics | 1,000 new keywords per month | about $0.14 |
| Discovery per project | 5 seed expansions x 1,000 items, 5 competitor `ranked_keywords` x 1,000 items, 200 autocomplete calls | about $1.44 |
| AI demand estimates | 10,000 keywords monthly | $1.10 |
| **Typical total for a 5,000-keyword, 5-project workspace** | | **about $10** |

## 6. Optional official API validation

| Design | Calls per month | Estimated monthly cost |
|---|---|---|
| 100 core prompts weekly, OpenAI cheapest search-capable model | 433 | about $5 |
| 100 core prompts weekly, OpenAI ChatGPT-closest model | 433 | about $15 to $33 |
| 100 core prompts weekly, Perplexity Agent API | 433 | about $2 |
| Extraction LLM adjudication ([13](13-ai-extraction-engine.md) stage 11) | about 130 batched calls | under $5 (capped by budget, default $10 per project) |

## 7. Storage and bandwidth

| Item | 1,000 kw monthly + 1,000 prompts | 5,000 kw monthly + 1,000 prompts | 10,000 kw monthly + 10,000 prompts |
|---|---|---|---|
| R2 raw SERP per month (depth 100: 60 KB compressed, assumption until S-02; one rank check a month) | 0.06 GB | 0.30 GB | 0.60 GB |
| R2 raw Google AI Overview check per month (assumed 6 KB compressed, 15.2 checks per keyword per month, assumption until S-02) | 0.09 GB | 0.46 GB | 0.91 GB |
| R2 raw AI per month (8 KB compressed per observation, 45.6 observations per prompt per month) | 0.37 GB | 0.37 GB | 3.65 GB |
| R2 steady state (SERP and AIO raw 400 days, AI raw kept 13 months) | about 6.8 GB | about 14.9 GB | about 67.6 GB |
| R2 storage cost at steady state ($0.015 per GB-month, free tier not deducted) | about $0.10 | about $0.22 | about $1.01 |
| R2 Class A operations | under the 1M free tier | under the free tier | about 0.5M per month: free |
| Backups in R2 (compressed nightly dumps, 30 kept; out of date, not recomputed) | under 10 GB | 20 to 40 GB: $0.15 to $0.45 | move to pgBackRest; about $1 to $2 |
| Hostinger bandwidth | plan transfer allowance not verified here (verify in hPanel); egress is small | same | same |
| Database growth (out of date, not recomputed) | covered by idraft's 90 GB disk budget | covered through about year 2 | needs a dedicated host in year 1 (doc 28 section 2.3) |

The raw SERP row is recomputed for one depth-100 rank check a month (keywords x 1 x 60 KB). A new row holds the Google AI Overview check (keywords x 15.2 x 6 KB), assuming a depth-10 payload is a tenth of the 60 KB depth-100 payload until spike S-02 measures it. The AI row keeps the every-second-day cadence (prompts x 45.6 x 8 KB). The rows below are marked out of date where the inputs are missing.

Recomputed (R2 steady state, SERP and AIO raw kept 400 days = 13.3 months, AI raw kept 13 months):

- 1,000 keywords + 1,000 prompts: SERP 0.06 GB x 13.3 = 0.80 GB; AIO 0.09 GB x 13.3 = 1.22 GB; AI 0.37 GB x 13 = 4.8 GB. Total about 6.8 GB.
- 5,000 keywords + 1,000 prompts: SERP 0.30 GB x 13.3 = 4.0 GB; AIO 0.46 GB x 13.3 = 6.1 GB; AI 4.8 GB. Total about 14.9 GB.
- 10,000 keywords + 10,000 prompts: SERP 0.60 GB x 13.3 = 8.0 GB; AIO 0.91 GB x 13.3 = 12.2 GB; AI 3.65 GB x 13 = 47.5 GB. Total about 67.6 GB.
- Storage cost at $0.015 per GB-month, free tier not deducted: 6.8 GB = $0.10; 14.9 GB = $0.22; 67.6 GB = $1.01.

The backups, database growth and bandwidth rows, and the storage column of section 8, were computed from older volumes (depth 20 daily, 1,000 prompts a week) and are not recomputed here: they stay marked out of date and read as lower bounds, because the inputs (database row sizes per observation, dump compression) are not in this document.

Storage and bandwidth are small compared with collection costs at every scale we model.

Files on page notes (the Notes tab) sit in the same fixed R2 line and write nothing to `ops.provider_cost_events` or `ops.cost_daily`: at the cap of 1 GiB per workspace they cost at most 1 GiB times $0.015 per GB-month, about $0.016 a month, and R2 egress is free.

## 8. Combined monthly scenarios

`H` is idraft's half of the Hostinger invoice (section 2); `H16` and `H32` are the invoices of a dedicated 16 GB or 32 GB VPS. The owner enters them. Every total is "fixed host cost + variable costs" so no price is invented. Variable costs are SEO collection + AI collection + research + optional API validation + storage (R2).

| Scenario | Host (fixed) | SEO collection (rank + Google AI Overview check) | AI collection | Research | Optional API validation | Storage (R2) | **Total** |
|---|---|---|---|---|---|---|---|
| **A. V1 target:** 1,000 prompts (every second day) + 1,000 keywords (monthly rank, top 100) | `H` | $24.85 | $54.75 | $3 | $0 to $35 | $1 | **H + $84 to $119** |
| **B.** 1,000 prompts + 5,000 keywords (monthly rank, top 100) | `H` | $124.25 | $54.75 | $10 | $0 to $35 | $1 | **H + $190 to $225** |
| **C.** 1,000 prompts + 5,000 keywords on the weekly cadence (top 100 once a week) | `H` | $234.14 | $54.75 | $10 | $0 to $35 | $1 | **H + $300 to $335** |
| **D. Growth:** 5,000 prompts + 10,000 keywords (monthly rank, top 100, 20% also mobile) | `H16` (dedicated 16 GB VPS, step 1 of doc 28 section 7) | $298.20 | $273.75 | $15 | $35 | $3 | **H16 + $625** |
| **E. Scale:** 10,000 prompts + 30,000 keywords (monthly rank, top 100) on a dedicated 32 GB VPS or a separate database host | `H32` (or `H16` + a database host) | $745.50 | $547.50 | $30 | $50 | $10 | **H32 + $1,383** |

Fixed infra is the Hostinger share plus any snapshot charge (section 2); R2 sits in the storage column, which was not recomputed for backups (section 7), so it is a floor. SEO collection is the per-keyword rank cost of section 3.1 plus the Google AI Overview check of section 3.4 (platform switched on), times the keyword count, and 1.2 x for the 20% also tracked on mobile in scenario D. There is no longer a range from the async AIO billing reading: the rank check carries no AIO surcharge. Arithmetic:

- Per keyword per month: rank $0.0066 + AI Overview check $0.01825 = $0.02485.
- A: 1,000 x $0.0066 = $6.60; 1,000 x $0.01825 = $18.25; sum $24.85. Total: $24.85 + $54.75 + $3 + $1 = $83.60 without optional validation, $118.60 with $35.
- B: 5,000 x $0.0066 = $33.00; 5,000 x $0.01825 = $91.25; sum $124.25. Total: $124.25 + $54.75 + $10 + $1 = $190.00; $225.00 with $35.
- C: weekly rank 5,000 x 4.33 x $0.0066 = $142.89; AI Overview check $91.25; sum $234.14. Total: $234.14 + $54.75 + $10 + $1 = $299.89; $334.89 with $35.
- D: 10,000 x 1.2 x $0.0066 = $79.20; 10,000 x 1.2 x $0.01825 = $219.00; sum $298.20. Total: $298.20 + $273.75 + $15 + $35 + $3 = $624.95.
- E: 30,000 x $0.0066 = $198.00; 30,000 x $0.01825 = $547.50; sum $745.50. Total: $745.50 + $547.50 + $30 + $50 + $10 = $1,383.00.
- AI collection is prompts x $0.0548 (section 4.1): 1,000 gives $54.75, 5,000 gives $273.75, 10,000 gives $547.50. The base plan caps a workspace at 150 prompts, so scenarios with more are scale scenarios.

Cadence is still the largest lever on the rank part: 5,000 keywords cost $33.00 a month on the monthly cadence, $142.89 weekly and $990.00 daily (5,000 x 30 x $0.0066), so moving them from daily to monthly saves $957.00 a month of rank collection. The AI Overview check ($91.25 for 5,000 keywords) is now the larger part of the SEO column at the default cadence; leave the Google AI Overview platform off to save it. Scenarios A to C fit the shared host; D and E assume the dedicated-host steps of doc 28 section 7 have fired. Before 2026-12-05 scenario A read H + $260 to $328, B H + $1,074 to $1,271, C H + $211 to $270, D H16 + $2,746 to $3,135 and E H32 + $6,686 to $7,658.

## 9. Unit economics (for pricing)

| Unit | Cost at V1 defaults | Notes |
|---|---|---|
| Cost per tracked SEO keyword per month (desktop, monthly rank check, top 100) | $0.0066 | Default since 2026-12-05. A daily cadence costs $0.198 (30 x $0.0066), which is the figure to compare with commercial rank trackers: about $0.07 to $0.28 per daily-tracked keyword per month (`research/07-commercial-competitors.md`) |
| Cost per tracked keyword per month (weekly cadence, top 100) | $0.0286 | 4.33 x $0.0066 |
| Cost per tracked keyword per month, Google AI Overview check (every second day) | about $0.018 | 15.2 x $0.0012 = $0.01825; only with the platform on |
| Cost per AI prompt per month (3 engines, 1 answer each, every second day) | $0.0548 | V1 default, section 4.1 |
| Cost per SERP observation | $0.0006 per 10 results | |
| Cost per AI observation | $0.0012 | Commercial AI trackers charge about $0.007 to $0.08 per response (research/07) |
| Cost per 1,000 SERP observations | $0.60 (depth 10), $1.20 (depth 20), $6.00 (depth 100) | |
| Cost per 1,000 AI observations | $1.20 | |
| Fixed cost per project (V1, 10 projects sharing idraft's half of the host) | `(H + $1) / 10` | Fixed infrastructure (`H` plus R2 about $1) divided evenly; falls with more projects |
| Example project: 1,000 keywords (monthly rank + AI Overview check) + 250 prompts | $24.85 + $13.70 = **$38.55 per month, plus `(H + $1) / 10`** | before margin, support and development costs; before 2026-12-05 about $215.70 |

## 10. Cost metering (built from day one)

### 10.1 What is recorded

Every provider call writes `ops.provider_cost_events` ([04-data-model.md](04-data-model.md) section 11.4) with: provider, endpoint, workload (the cost workloads of [04-data-model.md](04-data-model.md) section 11.4.1: the task workloads `seo_rank`, `ai_prompt`, `ai_mode_keyword`, `keyword_metrics`, `discovery`, `ai_benchmark`, `gsc_sync`, `bing_sync`, `ga4_sync`, `cloudflare_sync`, plus `ai_overview`, `extraction_llm`, `keyword_research`, `first_party`), channel (`seo`, `ai`, `research`, `internal`), workspace, project, run, task, subject (keyword or prompt), engine, request count, units, cost, cost source (`provider_reported`, `computed_from_tokens`, `price_book_estimate`), billing period.

- DataForSEO: per-task `cost` from the submit response (provider-reported); daily reconciliation with `appendix/user_data` for refunds and add-ons (doc 06 section 6.1).
- LLM vendors: tokens and search calls from the response, priced with the price book (`computed_from_tokens`), reconciled monthly against vendor invoices.
- Shared-fetch reuse (`served_from_cache`): the first consumer pays; later consumers get a zero-cost event with `cost_source = 'price_book_estimate'` and `units = 0`, so per-project cost stays honest and the saving is measurable.

Hourly `cost_rollup` aggregates into `ops.cost_daily`.

**As built (step 5, keywords).**
- **Price book.** Migration 0011 seeds two rows in `ops.provider_price_book` for DataForSEO, endpoint `dataforseo_labs/google/keyword_overview`: `price_unit = 'request'` at $0.012 and `price_unit = 'item'` at $0.00012, valid from 2026-07-01 (the prices of section 1), with `source_url` and `verified_at` 2026-09-29. A keyword metrics run is estimated from them: one request for each 700 keywords at one location and language, plus one item per keyword. The SERP prices arrive with rank collection. The price book is used for estimates only; actual cost is the provider's reported cost.
- **Cost of a call.** One Labs call answers many tasks. Its reported cost is split evenly over them to the millionth of a dollar, the remainder on the first, and each task gets one `provider_reported` event with `units = 1` and `price_unit = 'item'`. A reported cost above $1.00 for one call is not believed, and the run's estimate is charged instead (doc 06 section 7.2).
- **Budget group.** The `keyword_metrics` and `discovery` task workloads and the `keyword_research` cost workload all count against the `keyword_research` budget group, whose events have channel `research`. A used-up budget turns a keyword metrics run into `budget_blocked` like any other, and the new-keyword step makes no other run for that project for 24 hours.
- **Rollup.** `cost_rollup` runs at minute 7 of every hour and rebuilds `ops.cost_daily` for today and yesterday (UTC) from `ops.provider_cost_events`. `cost_rebuild` runs daily at 01:37 UTC and rebuilds the last 35 days, so a day the hourly job missed is counted. Each run computes whole days and writes them over what is there, so running it twice changes nothing. Rollups take turns (an advisory lock) and write rows in key order. `subjects` is the number of distinct `subject_type:subject_id` of the day. `roll_up_costs(days=N)` is the backfill. Doc 21 section 10 lists the jobs.
- **Workspace-level costs.** Events with no project are not rolled up yet. Doc 04 section 11.4 puts them under the all-zero project; that waits for the first workspace-level writers (`keyword_research` and `first_party` events).
- **Reading.** `GET {W}/costs` groups `ops.cost_daily`, and `meta.cost_sources` is summed from the events of the period. `GET {W}/budgets/status` uses the planner's own spend and committed-estimate queries, so the screen and the planner agree, and it reads spend up to the end of the month. Money in these routes has six decimal places (doc 19 section 3.11.2).
- **SERP prices (rank collection).** Migration 0013 seeds the page prices of `serp/google/organic` (`conditions.queue`: standard $0.0006, priority $0.0012, live $0.002) and the asynchronous AI Overview surcharge ($0.0006 a task, standard queue). A rank run is estimated as the pages of each task's depth (ten results a page) at the run's queue price, plus the poison pass for a queued task; a price with no page row plans nothing rather than a guess of zero. The rank task no longer asks for the AI Overview, so no surcharge is added to a rank run; the Google AI Overview check (section 3.4) is estimated as one 2-unit task per keyword and device. Whether DataForSEO bills a live AI Overview is for spike S-01 to settle (review log, carried). One cost event is written per task, as the ledger writes today. A queued task also adds one more page at the queue's price for the resolving pass of poisoned results; a live check does not send it.
- **Reconciliation (rank collection).** `cost_reconcile` compares the provider's spend for a day with our events up to the moment of the last reading, and keeps the difference; it books no adjustment rows. A difference above the larger of $0.10 and 5% of the day's spend is logged as a warning. `balance_check` keeps the balance and its days of runway (doc 21 section 10). The month's live checks per workspace are limited by `max_serp_checks_per_month` (default 200,000); scheduled checks are limited by budgets only.
- **Refresh cadence.** Keyword metrics are fetched monthly, on the project's anchor day (before 2026-12-05: the 20th), and once when a keyword is created. The first two rows of section 5 give the monthly cost of both.

### 10.2 Questions it must answer (queries)

```sql
-- What did Project X cost this month, by workload?
SELECT workload, sum(cost_usd) AS usd, sum(request_count) AS requests
FROM ops.cost_daily
WHERE project_id = $1 AND cost_date >= date_trunc('month', current_date)
GROUP BY workload ORDER BY usd DESC;

-- How much does rank tracking vs AI tracking cost (workspace, month)?
SELECT CASE WHEN workload IN ('seo_rank') THEN 'rank_tracking'
            WHEN workload IN ('ai_prompt','ai_mode_keyword','ai_overview') THEN 'ai_tracking'
            ELSE workload END AS area,
       sum(cost_usd) AS usd
FROM ops.cost_daily
WHERE workspace_id = $1 AND cost_date >= date_trunc('month', current_date)
GROUP BY 1;

-- Which provider and endpoint is most expensive (last 30 days)?
SELECT provider_code, endpoint, sum(cost_usd) AS usd
FROM ops.cost_daily WHERE workspace_id = $1 AND cost_date > current_date - 30
GROUP BY 1, 2 ORDER BY usd DESC LIMIT 10;

-- Average cost per tracked keyword and per prompt (month to date)
SELECT workload, sum(cost_usd) / nullif(max(subjects), 0) AS usd_per_subject
FROM (
  SELECT workload, cost_date, sum(cost_usd) AS cost_usd, sum(subjects) AS subjects
  FROM ops.cost_daily
  WHERE project_id = $1 AND cost_date >= date_trunc('month', current_date)
    AND workload IN ('seo_rank','ai_prompt')
  GROUP BY workload, cost_date
) d GROUP BY workload;
```

(`subjects` counts distinct keywords or prompts charged per day; the per-subject monthly figure divides month-to-date cost by the maximum daily distinct subjects, which approximates the tracked set size. The Costs screen also shows the exact figure from `ops.provider_cost_events` grouped by `subject_id`.)

### 10.3 Budgets and enforcement

| Mechanism | Behavior |
|---|---|
| Pre-flight estimate | Every planned run gets `estimated_cost_usd` from the price book before any task is submitted. The run is judged against month-to-date spend plus what the runs already under way are still expected to spend (their estimate less their cost so far) plus its own estimate, so two runs planned minutes apart cannot both take the same room. Planning in one workspace takes its turn (an advisory lock on the workspace) |
| Dispatch check | Before tasks are sent, the budget is checked again with no estimate: a budget used up since planning holds the project's remaining tasks of that group back. They stay `pending` and go out when there is budget again, or are cancelled 24 hours after the window |
| Soft limit (default 80%) | Notification to admins and billing role; runs continue |
| Hard limit | New runs whose task workload maps to the exhausted budget group (`seo_rank`, `ai_prompt`, `keyword_research`, `ai_benchmark`, `extraction_llm`, `first_party`, or `all`; mapping in doc 04 section 11.4.1) are created with status `budget_blocked` and not submitted; manual runs are refused with a clear error; already-submitted tasks complete |
| Forecast | Month-end projection = month-to-date actual + planned runs for the rest of the month (from schedules and active subjects) |
| Provider account guard | DataForSEO's own account cost limit (error 40203) is also configured as a platform-wide backstop |
| Balance guard | Alert when DataForSEO balance is below 14 days of trailing spend |

## 11. Sensitivities and open cost questions

| Question | Impact | Resolution |
|---|---|---|
| Linear vs 0.75x billing for pages 2 and later | top-100 cost differs by 29% | S-01 on our account |
| Async AIO surcharge: additive or whole-task multiplier | up to +20% on SEO collection | S-01 |
| Share of SERPs with async AIO | no longer scales the rank cost; the AI Overview check is a fixed 2-unit task per keyword | S-03 |
| Real consumer-surface turnaround on standard queue | affects window sizing, not cost | S-04 |
| Replicate independence | if replicates are near-duplicates, the priority-subset replicates buy little; replace with more prompts at the same cost | S-05 |
| DataForSEO price changes (Labs and Keywords Data rose about 20% on 2026-07-01) | research costs | monthly price-book drift check |
