# 19. API Specification

Status: Draft for architecture freeze (Phase 0)
Owner: Backend
Last updated: 2026-09-30
Depends on: [03-system-architecture.md](03-system-architecture.md), [04-data-model.md](04-data-model.md), [16-metrics-methodology.md](16-metrics-methodology.md), [17-statistical-methodology.md](17-statistical-methodology.md), [21-scheduler-workers.md](21-scheduler-workers.md), [24-security.md](24-security.md), [29-phase-roadmap.md](29-phase-roadmap.md)

This document is the HTTP contract between the API process (FastAPI, [ADR-022](adr/ADR-022-python-backend-simplified-platform.md)) and its clients: the Next.js app today, and API-key integrations once API keys ship. There are no provider callbacks; DataForSEO readiness is polling only. Table, column and enum names come from doc 04 and the domain documents. Where this document needs a column or table those documents do not define, it says so in section 8 instead of inventing silently.

## 1. Overview

### 1.1 Base URL and surfaces

| Surface | URL | Notes |
|---|---|---|
| Versioned API | `https://<domain>/api/v1` | All tenant, analytics and auth routes |
| Auth | `https://<domain>/api/v1/auth/*` | Our own auth module inside the FastAPI app, section 3.1 |
| Provider callbacks | none | Readiness is polling only; there is no pingback endpoint (section 3.12) |
| Health | `https://<domain>/api/healthz`, `/api/readyz` | Unversioned, public, section 3.12 |
| Metrics | none | No `/metrics` endpoint; nothing is exported to Prometheus (ADR-022). Performance data goes to Sentry |
| OpenAPI document | `https://<domain>/api/v1/openapi.json` | Requires an authenticated session. The same document is committed to the repository (section 1.3) |

The web app and the API share **one origin** ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). Caddy routes `/api/*` to the `api` container and everything else to `web`, so the browser calls the API same-origin: no CORS, one cookie, no separate API hostname and no staging API. Server components in `apps/web` call the API over the Docker network at the internal service URL (doc 20 section 3.5); the paths are the same.

Every tenant route lives under `/api/v1/workspaces/{workspace_id}`. Project routes live under `/api/v1/workspaces/{workspace_id}/projects/{project_id}`. The catalog abbreviates these as `{W}` and `{P}`.

### 1.2 Versioning policy

1. **Major version in the URL.** `v1` is the only version. A breaking change ships as `/v2` for the affected routes; `v1` and `v2` run side by side in the same process.
2. **Additive changes do not bump the version.** Within `v1` we may add endpoints, optional request fields, response fields, query parameters, and values to **open enums**. Clients must ignore unknown response fields.
3. **Open and closed enums.** Enums backed by registry tables are open: `engine_code` (`ai.engines`), `feature_type` (`seo.serp_feature_types`), `provider_code` (`ops.providers`), domain `category` (`core.domain_categories`), `metric` keys, `event_type`, `rule_type`, `source` values on candidates. Clients must render unknown values generically. Enums backed by `CHECK` constraints in doc 04 are closed; adding a value to one is a breaking change unless the OpenAPI document already marks it open.
4. **Breaking changes** include: removing or renaming a field, changing a type or unit, changing a default that alters results (for example the default aggregation of a metric), tightening validation, and changing a metric formula without a new `method_version`.
5. **Deprecation.** A deprecated route or field keeps working and every response that touches it carries `Deprecation: @<unix-seconds>` (RFC 9745), `Sunset: <HTTP-date>` (RFC 8594) and `Link: <https://docs.<domain>/api/deprecations#<id>>; rel="deprecation"`. The sunset date is at least **6 months** after the first response carrying `Deprecation`. Deprecated fields are marked `deprecated: true` in OpenAPI. Requests to deprecated routes are counted per API key so owners can be notified before sunset.
6. **Metric methodology changes are not API versions.** A formula change increments `method_version` in the metric response (doc 16 section 14) and appears as a version boundary; the route and response shape stay the same.

### 1.3 OpenAPI generation

- Every route is a FastAPI path operation whose path, query, header and body parameters and per-status responses (`response_model` and `responses=`) are Pydantic v2 models in `backend/src/idraft/api/schemas/`. FastAPI generates OpenAPI 3.1 from the same models it validates with, so the document cannot drift from validation ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)).
- Each route also declares its permission (doc 24 section 3.2) through the `require_permission(...)` dependency and its phase through `openapi_extra`; both are emitted as vendor extensions `x-permission` and `x-phase`, which the route permission coverage test and section 7 use.
- CI exports the document with `app.openapi()` to `backend/openapi/v1.json` (a committed artifact), fails if the committed file differs from the generated one, and runs `oasdiff breaking` against the last release tag. A breaking diff on `v1` fails the build.
- The TypeScript client in `apps/web` is generated from that committed document (section 1.4) in the same CI job and is also committed. A change to a Pydantic model that the web app does not follow fails CI at client generation or type checking.
- `/api/v1/auth/*` routes are ordinary FastAPI routes in the same document under the tag `auth`.

### 1.4 Client SDKs

| Client | Mechanism |
|---|---|
| Next.js app (`apps/web`) | `openapi-typescript` generates `apps/web/src/lib/api/schema.d.ts` from `backend/openapi/v1.json`; `openapi-fetch` (`createClient<paths>()`) is the only HTTP client, wrapped for TanStack Query (doc 20 section 3.5). Types only: responses are not re-validated at runtime, because the server validates every response against its model. TanStack Query keys are derived from the path template plus normalized params. |
| External SDKs | Deferred with API keys ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). When keys ship, any OpenAPI 3.1 generator works from the published document; we publish only the document |

The Pydantic models are the single source of truth. A route handler cannot return a shape its response model rejects: FastAPI validates and serializes every response through `response_model`, and a mismatch is a `ResponseValidationError` (500) that fails tests.

## 2. Conventions

### 2.1 Authentication

| Method | How | Used by |
|---|---|---|
| Session cookie | `__Host-session` cookie set by our auth module (`HttpOnly; Secure; SameSite=Lax; Path=/`, no `Domain` attribute because web and API share one origin). The value is an opaque session id; the session lives in `auth.sessions` with a 60 s Redis read-through cache. Doc 24 section 2.1 | Next.js app (browser and server components, which forward the cookie) |
| API key | **Planned, deferred** ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)): `Authorization: Bearer sk_live_<prefix8>_<secret32>`. The `auth.api_keys` table exists; no route accepts keys in V1 | Integrations, scripts, log agent (when shipped) |

Session authentication is a FastAPI dependency (`current_session`) that reads the cookie, loads the session through the Redis cache, and rejects revoked or expired sessions with `401`. In V1 an `Authorization` header is ignored.

Rules 1 to 4 describe the planned API key behavior and apply only once API keys ship:

1. If an `Authorization` header is present, the request is authenticated by API key only and cookies are ignored. A malformed or unknown key is `401 invalid_api_key`; an expired key is `401 api_key_expired`; a request from an IP outside the key's allowlist is `403 ip_not_allowed`.
2. An API key belongs to exactly one workspace. Requests with a key for workspace A to `/api/v1/workspaces/B/...` return `404 not_found` (section 2.2).
3. An API key carries a scope list that is a subset of the permission keys in section 2.13, fixed at creation and never wider than the creating user's role at that time. A route whose permission is not in the key's scopes returns `403 api_key_scope_insufficient`.
4. API keys cannot call: `/api/v1/auth/*`, `/api/v1/me` mutations, API key management, member and role management, integration connect and disconnect, workspace deletion. These routes return `403 session_required`.
5. **Re-authentication for sensitive actions.** Routes marked **fresh** in the catalog require a session authenticated within the last 10 minutes (by password, or by TOTP code when the user has two-factor on: the password alone cannot make such a session fresh) (doc 24 section 2). Otherwise they return `403 fresh_session_required` with `reauth_url` in the problem body. Fresh routes are marked in the catalog. They include: create and delete an API key (when API keys ship), change a member's role or project scope, remove a member, connect, reauthorize or disconnect an integration, rotate a webhook secret, delete a project, delete or restore a workspace.
6. **2FA enforcement.** A user whose role in the path workspace is `owner` or `admin` and who has not enabled TOTP receives `403 two_factor_enrollment_required` on every route of that workspace except `GET {W}` and `GET /api/v1/me`. This rule is deferred to launch hardening ([29-phase-roadmap.md](29-phase-roadmap.md) section 1.1): until it is built no route returns this error, and TOTP is an opt-in for every role.
7. **CSRF.** `SameSite=Lax` plus an Origin check: for every `POST`, `PUT`, `PATCH`, `DELETE` under `/api/`, with or without a cookie, the `Origin` header must equal the app's own origin (`https://<domain>`) exactly. Otherwise `403 origin_not_allowed`. This includes sign-in and the other public auth routes, and it includes server-side calls from `web`, which must set the header themselves. There is no staging or preview origin. API-key requests (when shipped) carry no cookies and will skip the Origin check.
8. **CORS.** Not used. Web and API share one origin, so the API sends no `Access-Control-*` headers and answers cross-origin preflights with `403`. All response headers (`ETag`, `Location`, `Retry-After`, `RateLimit-*`, `X-Request-Id`, `Deprecation`, `Sunset`) are readable by the app without an expose list.

### 2.2 Tenancy in the path

- Tenant routes: `/api/v1/workspaces/{workspace_id}/...`; project routes: `/api/v1/workspaces/{workspace_id}/projects/{project_id}/...`.
- The permission dependency (`require_permission`) resolves the caller's membership for `workspace_id`, then checks project scope (`auth.memberships.project_ids`, doc 24 section 3.1) for `project_id`, then the route permission.
- **404, not 403, for anything the caller cannot see.** A workspace the caller is not a member of, a project outside the caller's project scope, and any resource id (project, tracked keyword, prompt, observation, run, export, alert) that belongs to another workspace or project all return `404 not_found` with an identical body. A 403 is returned only when the caller can see the resource but lacks the permission for the action (`403 forbidden`), so a 403 never confirms the existence of another tenant's data.
- **Order of checks**, each answering before the next is looked at: session (`401`), membership (`404`), project scope (`404`), a suspended workspace on a write (`403 workspace_suspended`), permission (`403 forbidden`), fresh session (`403 fresh_session_required`), then the body (`422`). A well-formed request for another workspace is therefore `404` whatever its body holds. Two answers come earlier and depend on nothing about the workspace: a body that is not JSON (`400`) and, for a signed-in caller, a query parameter the route does not have (`422`, section 2.4). A `403` says nothing about the resource: a member without the permission gets it for a project that exists, one that does not and one of another workspace alike.
- The membership is read from the database on every request and never cached, so a removed member, a disabled user and a changed role take effect on the next request. The workspace is taken from the path only. A project is checked against the member's scope when its path parameter is named `project_id`, which tests enforce for every route (path parameters come from a known set, with or without a converter); a route that takes a project id in its query or body checks the scope itself.
- **Workspace status.** A `deleting` workspace is `404` for its members on every workspace route, and is left out of `GET /api/v1/workspaces`; `GET /api/v1/me` still lists the membership with `status: 'deleting'`, so the web app can say what happened. A `suspended` workspace can be read and not changed: every `POST`, `PUT`, `PATCH` and `DELETE` in it is `403 workspace_suspended`, whatever the caller's role. No route sets either status yet.
- Child ids are always resolved together with their parent path. `GET {P}/prompts/{prompt_id}` with a prompt from a different project of the same workspace is also `404`.
- Global dictionaries (`core.domains`, `core.urls`, `core.locations`, `ai.engines`, `seo.serp_feature_types`) are never listed without a tenant join, except the small registries under section 3.2.5.

### 2.3 Identifiers

| Kind | JSON type | Examples |
|---|---|---|
| Tenant entities (uuid v7) | string, lowercase hyphenated uuid | `workspace_id`, `project_id`, `tracked_keyword_id`, `prompt_id`, `run_id`, `alert_rule_id` |
| Observations and other `bigint` ids | **string** of decimal digits | `serp_snapshot_id`, `observation_id` (`ai.observations.id`), `url_id`, `raw_payload_id`, `alert_event_id`, `audit_log_id`, `task_id`, `derivation_log_id` |
| Small integer ids | number | `domain_id`, `location_id`, `derivation_id`, `rule_set_version` |
| Registry codes | string | `engine_code`, `feature_type`, `provider_code`, `category` |

Partitioned observation tables have composite primary keys `(id, observed_at)`. The API addresses them by `id` alone. Responses always include `observed_at`, and detail links carry it as a hint (`?observed_at=2026-09-22T03:14:07Z`) so the server can prune partitions. Without the hint the lookup probes each monthly partition's primary key index, which is correct but slower.

Composite keys without a surrogate id are addressed by their natural key in the path, URL-encoded: entity candidates by `normalized_name`, project engines by `engine_code`. Entity domains have their own id, since one entity may claim several path prefixes on a host.

### 2.4 Pagination, sorting, filtering

**Cursor pagination (default for all lists that can grow).**

| Parameter | Type | Default | Rule |
|---|---|---|---|
| `limit` | integer | 50 | 1 to 200 |
| `cursor` | string | none | Opaque value from `page.next_cursor` |

```json
{
  "data": [ { "tracked_keyword_id": "0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11" } ],
  "page": { "limit": 50, "next_cursor": "eyJrIjpbMTIsIjAxOTI...", "has_more": true },
  "meta": { "data_version": 18412 }
}
```

- Keyset pagination on a stable sort key plus the row id as tie-breaker, for example `(current_rank, tracked_keyword_id)` or `(observed_at DESC, id DESC)`. No `OFFSET` on large tables.
- The cursor is base64url JSON containing the last row's sort values, the sort spec, and a hash of the normalized filters. Reusing a cursor with different filters or sort returns `400 invalid_cursor`. Cursors do not expire, but rows inserted before the cursor position after the first page are not returned (normal keyset semantics).
- Totals are not computed by default. `include=total` adds `page.total` (exact, capped at 100,000; above that `page.total_is_lower_bound: true`). Endpoints that compute aggregates anyway (for example the tracked keyword list, which always knows its count from the state table) return `page.total` without the flag.
- Sorts on computed metrics (Prompt Explorer by mention rate) use the computed value plus id as the keyset; the cursor also pins `data_version`, and a changed `data_version` returns `409 cursor_stale` so the client restarts from page one instead of silently skipping rows.

**Offset pagination (small admin lists only).** Projects, members, invitations, API keys, budgets, schedules, alert rules, webhook endpoints, vocabularies, panels, connections, integrations, domain category overrides, price book: `offset` (default 0) and `limit` (default 50, max 200), response `page: { offset, limit, total }`.

**Sorting.** `sort` is a comma-separated list of allowed fields; a leading `-` means descending: `sort=-search_volume,keyword`. Each list endpoint documents its allowed fields in OpenAPI (`x-sort-fields`). Unknown fields return `422 validation_failed`. The row id is always appended as the final tie-breaker.

**Filtering.** `filter[<field>]=<value>` with operator suffixes:

| Suffix | Meaning | Example |
|---|---|---|
| none | equals | `filter[device]=mobile` |
| `_in` | any of, comma-separated | `filter[intent_in]=commercial,transactional` |
| `_ne` | not equal | `filter[status_ne]=archived` |
| `_lt`, `_lte`, `_gt`, `_gte` | range | `filter[rank_lte]=10`, `filter[search_volume_gte]=500` |
| `_is_null` | null test, `true` or `false` | `filter[rank_is_null]=true` (beyond depth) |
| `q` field | trigram text search on the endpoint's text column | `filter[q]=crm pricing` |

- Taxonomy filters are subtree-aware: `filter[term]=<term_id>` matches the term and its descendants (doc 08 section 2). `filter[term_in]` is OR within the list. `filter[term]` takes several terms (repeated, or a comma list): terms of one vocabulary are OR, and terms of different vocabularies are AND: `filter[term]=<topic_id>,<market_id>`.
- A list filter (`_in`, `term`, `term_in`) is a comma list or the parameter repeated, with at most 100 values.
- Group filters include subgroups: `filter[group]=<group_id>`.
- Boolean values are `true` and `false`. Dates are `YYYY-MM-DD`; timestamps RFC 3339.
- Filters are validated per endpoint against an allowlist; unknown filters return `422 validation_failed` rather than being ignored, so a typo cannot silently widen a result. The same holds for every query parameter of every route: one the route does not declare is `422 validation_failed` with the error code `extra_forbidden`. A protected route answers `401` first, so an anonymous caller cannot use this to list a route's parameters.

**Expansion.** `include=<a>,<b>` adds optional blocks to rows (for example `include=sparkline,competitors,features` on tracked keywords). Each expansion is documented per endpoint with its cost; unrequested blocks are absent, not null.

### 2.5 Time windows

| Parameter | Type | Meaning |
|---|---|---|
| `from`, `to` | date `YYYY-MM-DD` (inclusive) | Business-date window. For observation lists they also accept RFC 3339 timestamps |
| `window` | enum | Shorthand, mutually exclusive with `from`/`to`: `last_7d`, `last_28d` (default), `last_90d`, `last_12w`, `last_26w`, `mtd`, `last_month`, `last_365d` |
| `tz` | IANA zone | Defaults to the project timezone |
| `compare` | enum | `previous_period` (same length, immediately before), `previous_year`, `none` (default) |
| `compare_from`, `compare_to` | date | Explicit comparison window; overrides `compare` |
| `granularity` | enum | Series only: `day`, `week` (ISO week, Monday start), `month` |

Rules:

1. Rollup tables store business dates computed in the project timezone at ingest (`observed_date`, `metric_date`, doc 04 section 2). Endpoints backed by rollups therefore accept only `tz` equal to the project timezone and return `422 timezone_not_supported` otherwise. Endpoints that filter raw rows by `observed_at` (observation lists, SERP snapshot lists, rank events) accept any `tz`.
2. GSC data uses Pacific Time dates (doc 18 section 4.7). First-party GSC metrics ignore `tz` and return `window.timezone = "America/Los_Angeles"`.
3. `to` defaults to today in `tz`. When today is included, `meta.partial_last_day` is `true`.
4. Maximum window: 400 days for day granularity series, 25 months for week and month granularity, 90 days for observation-level lists without a `prompt_id`, `tracked_keyword_id` or `run_id` filter. Larger requests return `422 window_too_large`; exports have no such limit.
5. The resolved window is echoed in every metric (`window`) so clients never recompute it.

### 2.6 Metric values

Every metric in every response is a `MetricValue` object as defined in doc 16 section 2, serialized in snake_case (section 2.12). This includes tiles, table cells that show a rate or count with a denominator, series points (as the reduced `MetricPoint` below), breakdown rows, and first-party metrics. There is no endpoint that returns a bare rate.

```ts
// Wire format of doc 16 section 2 MetricValue (field-for-field, snake_case).
interface MetricValue {
  metric: string;                       // registry key, e.g. 'ai.mention_rate', 'seo.visibility_volume'
  value: number | null;                 // null when denominator is 0 or the metric is suppressed
  numerator: number | null;
  denominator: number | null;
  unit: 'ratio' | 'count' | 'rank' | 'score' | 'usd' | 'clicks';
  n_observations: number;               // AI observations, SERP checks, or first-party rows that contributed
  n_prompts?: number;                   // AI
  n_keywords?: number;                  // SEO
  ci?: { low: number; high: number; level: 0.95; method: 'wilson' | 'bootstrap_cluster' | 'normal_fixed_panel' };
  aggregation?: 'prompt_weighted' | 'observation_weighted';
  window: { from: string; to: string; timezone: string };
  filters: Record<string, unknown>;     // the resolved filters, including defaults (e.g. include_branded: false)
  observation_class?: 'consumer_ui' | 'serp_ai' | 'official_api' | 'serp' | 'first_party';
  engines?: string[];
  is_estimate: boolean;
  method: string;                       // short human description, e.g. 'Prompt-weighted share of valid answers naming the brand'
  method_version: number;
  version_boundaries?: Array<{ at: string; component: string; from: number | string; to: number | string }>;

  // Optional fields (also in doc 16 section 2):
  entity_id?: string;                   // entity the value is about (SOV, competitor rates)
  engine_code?: string;                 // set when the value is for exactly one engine
  dimension?: { type: string; id: string; label: string };   // breakdown rows
  suppressed_reason?: 'insufficient_data' | 'no_surface' | 'not_classified' | 'below_min_impressions';
  pooled?: { successes: number; trials: number };   // raw counts behind a prompt-weighted rate ("3 of 5 runs")
  source?: string; data_origin?: 'api' | 'file_import'; data_state?: 'final' | 'provisional' | 'mixed'; coverage?: number; // first-party (doc 18 section 11.4)
}

// Reduced form used inside list rows (rule 10). Merged with meta.metric_context[metric] it is a complete MetricValue.
type MetricCell = Pick<MetricValue, 'metric' | 'value' | 'numerator' | 'denominator' | 'n_observations'>
  & Partial<Pick<MetricValue, 'n_prompts' | 'n_keywords' | 'ci' | 'engine_code' | 'entity_id' | 'suppressed_reason' | 'pooled' | 'engines'>>;

// Series points carry the counts, not only the value.
interface MetricPoint {
  t: string;                            // bucket start date
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  n_observations: number;
  ci?: { low: number; high: number };   // level and method are on the series header
  is_partial?: boolean;                 // bucket not complete
}

interface MetricSeries extends Omit<MetricValue, 'value' | 'numerator' | 'denominator' | 'ci'> {
  granularity: 'day' | 'week' | 'month';
  ci_method?: 'wilson' | 'bootstrap_cluster' | 'normal_fixed_panel';
  points: MetricPoint[];
}
```

Rules enforced by the metric service and by a contract test that walks every metric route:

1. `value` is `null` whenever the metric has a denominator and it is `0`. It is never `0` for an empty denominator, and never `NaN`. Metrics without a natural denominator (totals such as `seo.keywords_tracked`, provider attributes such as `seo.search_volume`, cost sums) return `denominator: null` and say so in `method`; everything else returns both `numerator` and `denominator`, and `value = numerator / denominator` holds exactly. For prompt-weighted rates the numerator is the sum of per-prompt rates and the denominator the number of prompts, with raw counts in `pooled`.
2. Rates are ratios in [0, 1]. Visibility (doc 09 section 6) is also returned as a ratio; the UI multiplies by 100. Ranks use `unit: 'rank'`; for a median rank `numerator` is `null` and `denominator` is the ranked count.
3. `is_estimate: true` for anything modeled: estimated clicks, volume-weighted visibility inputs that use search volume, modeled AI demand, CTR-based figures (doc 03 invariant 6). `method` names the model (for example `ctr_v1`).
4. `version_boundaries` lists every breaking boundary inside `window` from `ops.component_versions` (`is_breaking = true`), prompt version changes, panel membership changes, `model_reported` first-seen dates, competitor set changes (for SOV), CTR curve changes, and provider changes on `ai.project_engines` (doc 17 section 9). It is present (possibly empty) on every series and on every window metric.
5. AI metrics are per engine. A cross-engine figure is returned only as an additional `MetricValue` with `metric` suffixed `.engine_average`, `aggregation` unchanged, `engines` listing the inputs, and `method` stating "equal-weight average of per-engine values" (doc 17 section 4.4). The per-engine values are always in the same response.
6. Observation classes are never pooled. A request that would pool (for example `engine_codes=chatgpt_web,google_ai_overview` with `aggregate=pooled`) is rejected with `422 observation_classes_not_poolable`; there is no `pooled` option at all for AI rates.
7. Branded prompts are excluded by default (`filters.include_branded = false`, doc 16 section 1 rule 4). `branded_only=true` selects the branded view.
8. `ci` is present for AI proportions (Wilson or fixed-panel normal, doc 16 section 13.2) and absent for SEO rank metrics (doc 17 section 10). Cluster bootstrap intervals are computed only by the statistics endpoints (section 3.7.9).
9. Per-prompt and per-keyword cells below the minimum support (4 valid observations per engine for matrix cells, doc 15 section 3) return `value: null` with `suppressed_reason: 'insufficient_data'` and the real counts. AI Overview and keyword-run AI Mode metrics use checks where the surface was present as the denominator; a keyword with no surface in the window returns `suppressed_reason: 'no_surface'`, and the presence rate is a separate metric (doc 16 section 1 rule 5).
10. **Hoisting in lists.** Paginated lists and matrix rows return each metric as a `MetricCell`. The fields that are identical for every cell of one metric key in the response (`unit`, `aggregation`, `window`, `filters`, `observation_class`, `is_estimate`, `method`, `method_version`, `version_boundaries`) appear once in `meta.metric_context[metric]`. A cell merged with its context is a complete `MetricValue`; the web app's `lib/api` exports `expandMetricCell()` for this, typed from the generated `MetricCell` and `MetricValue` schemas. Tiles, detail endpoints, comparisons and series always return full `MetricValue` objects.

**Comparison objects** (returned when `compare` is set):

```ts
interface MetricComparison {
  metric: string;
  current: MetricValue;
  previous: MetricValue;
  delta: {
    value: number | null;                        // current.value - previous.value
    ci?: { low: number; high: number; level: 0.95; method: 'paired_bootstrap' | 'newcombe' | 'mcnemar_exact' };
    is_detectable: boolean | null;               // null when not tested (SEO ranks, doc 17 section 10)
    label: 'detectable_change' | 'within_normal_variation' | 'not_tested';
    discordant?: { gained: number; lost: number }; // McNemar counts, paired AI comparisons
  };
  boundaries_straddled: Array<{ at: string; component: string; from: number | string; to: number | string }>;
}
```

### 2.7 Errors

All errors use RFC 9457 `application/problem+json`. They are produced by FastAPI exception handlers registered once on the app: one for our `ProblemError` hierarchy (each subclass carries `status`, `code` and extensions), one for `RequestValidationError` (mapped to `422 validation_failed`, with `errors[]` built from the Pydantic error `loc`, `type` and `msg`), one for Starlette `HTTPException` (404, 405), and a catch-all that returns `500 internal_error` and reports to Sentry.

```json
{
  "type": "https://<domain>/api/problems/validation_failed",
  "title": "Request validation failed",
  "status": 422,
  "detail": "2 fields are invalid.",
  "instance": "/api/v1/workspaces/0192.../projects/0192.../tracked-keywords",
  "code": "validation_failed",
  "request_id": "req_01J9ZC4W8Q2T6V3K5M7N9P1R3S",
  "errors": [
    { "location": "query", "path": "filter.rank_lte", "code": "less_than_equal", "message": "Must be at most 100." },
    { "location": "query", "path": "sort", "code": "literal_error", "message": "Unknown sort field 'volume'. Allowed: search_volume, current_rank, rank_change, keyword, priority, created_at." }
  ]
}
```

- `type` resolves to a documentation page per code. `code` is the stable machine value; `title` and `detail` are for humans and may change.
- `errors[]` is present for `validation_failed` and for bulk endpoints that reject individual items. `location` is `body`, `query`, `path` or `header`; `path` is a dot path into that location. `code` inside `errors[]` is the Pydantic error type, or one of our own for a rule Pydantic cannot state: `extra_forbidden` (unknown query parameter), `null_not_allowed`, `slug_reserved`, `slug_is_id`, `timezone_unknown`, `project_unknown`, `scope_not_allowed`.
- Extensions per code are listed here and, once error codes are enumerated in the OpenAPI document (review log F31), there too (for example `existing_id` on `duplicate`, `retry_after_seconds` on `rate_limited`, `reauth_url` on `fresh_session_required`, `limit` and `used` on quota errors).
- 5xx bodies never contain stack traces, SQL, or provider responses.

| Status | Code | When |
|---|---|---|
| 400 | `bad_request` | Malformed JSON, wrong content type for the body parser |
| 400 | `invalid_cursor` | Cursor does not decode or does not match filters and sort |
| 400 | `idempotency_key_required` | Planned (section 2.8); not returned in V1 |
| 401 | `unauthenticated` | No session and no API key |
| 401 | `session_expired` | Session past sliding or absolute lifetime |
| 401 | `invalid_credentials` | Wrong email or password at sign-in; wrong credential on re-authentication or password change |
| 401 | `invalid_code` | Wrong, reused or unusable TOTP code or recovery code |
| 400 | `invalid_token` | An emailed token that is unknown, used or expired |
| 401 | `invalid_api_key`, `api_key_expired` | Planned with API keys (section 2.1); not returned in V1 |
| 403 | `forbidden` | Caller can see the resource but lacks the permission |
| 403 | `api_key_scope_insufficient` | Planned with API keys: key scopes do not include the route permission |
| 403 | `session_required` | Planned with API keys: route not callable with an API key |
| 403 | `fresh_session_required` | Sensitive action, section 2.1 rule 5 |
| 403 | `two_factor_enrollment_required` | Owner or admin without TOTP |
| 403 | `two_factor_required_for_role` | Owner or admin trying to turn TOTP off |
| 403 | `second_factor_required` | Re-authentication with the password alone by a user who has TOTP on |
| 403 | `email_not_verified` | Creating a workspace or accepting an invitation before the email address is verified |
| 403 | `workspace_suspended` | A write in a suspended workspace (section 2.2) |
| 403 | `registration_closed` | Registration without a usable invitation while `REGISTRATION=invited` |
| 403 | `origin_not_allowed` | CSRF Origin check failed |
| 403 | `ip_not_allowed` | Planned with API keys: key IP allowlist |
| 404 | `not_found` | Missing, deleted, or not visible to the caller (section 2.2) |
| 405 | `method_not_allowed` | |
| 409 | `duplicate` | Unique identity already exists. `existing_id` is included where the caller may know the existing resource; no route built so far sends it (a slug may belong to a workspace or project the caller cannot see, sections 3.2.1 and 3.3) |
| 409 | `conflict` | Concurrent modification of the same resource: a statement could not get a row another request holds within 3 seconds, or two requests waited on each other. Nothing was written. Safe to retry |
| 409 | `invalid_state_transition` | For example confirming an import that is not `preview_ready` |
| 409 | `idempotency_key_in_use` | Planned (section 2.8): same key still processing |
| 409 | `cursor_stale` | Computed-sort cursor after `data_version` changed |
| 409 | `last_owner` | Removing or demoting the only owner |
| 409 | `entity_in_use` | Deleting an entity attached to a project (current or historical) |
| 409 | `integration_reauth_required` | Action needs a connection in `active` status |
| 410 | `invitation_expired` | Accepting an invitation past its 7 days; answered only to the address it was sent to |
| 410 | `export_expired` | Download link past 24 hours |
| 412 | `precondition_failed` | `If-Match` does not match the current ETag |
| 413 | `payload_too_large` | Body above the route limit (JSON 1 MB default; uploads 50 MB) |
| 415 | `unsupported_media_type` | |
| 422 | `validation_failed` | Schema validation; `errors[]` populated |
| 422 | `weak_password` | Password policy; `reason` is `too_short`, `too_long`, `contains_email`, `breached` or `unchanged` |
| 422 | `immutable_field` | Changing tracked keyword identity or prompt text by PATCH |
| 422 | `idempotency_key_reused` | Planned (section 2.8): same key with a different request fingerprint |
| 422 | `quota_exceeded` | `core.workspace_quotas` limit; `limit`, `used`, `requested` included |
| 422 | `competitor_limit` | More than 10 active SEO competitors (doc 08 section 4) |
| 422 | `reason_required` | Locked core panel change without a reason |
| 422 | `panel_locked` | Core panel change without `panels:core:modify` |
| 422 | `single_valued_vocabulary` | Second term from a single-valued vocabulary |
| 422 | `window_too_large`, `timezone_not_supported` | Section 2.5 |
| 422 | `observation_classes_not_poolable` | Section 2.6 rule 6 |
| 422 | `engine_not_enabled` | Engine not in `ai.project_engines` for the project |
| 422 | `url_not_allowed` | SSRF rules rejected a URL (doc 24 section 7.3) |
| 429 | `rate_limited` | Section 2.9 |
| 429 | `manual_run_limit` | 20 manual runs per project per day (doc 24 section 8) |
| 429 | `export_concurrency_limit` | 10 concurrent exports per workspace |
| 500 | `internal_error` | Unexpected; Sentry event id in `request_id` correlation |
| 503 | `service_unavailable` | A dependency the request cannot do without is down (sign-in when Redis cannot count attempts) |
| 503 | `query_timeout` | A statement exceeded its timeout (15 seconds); for analytics, retry with a narrower window |
| 503 | `provider_paused` | Provider paused for the workspace or platform (doc 21 section 6) |
| 503 | `maintenance` | Planned maintenance; `Retry-After` set |

The table lists cross-cutting codes. Route-specific codes (for example `invalid_regex`, `cycle_detected`, `engine_has_no_fanout`) appear in the catalog's Errors column; each has a stable `code` and a `type` page, and all are enumerated in OpenAPI per route. A metered synchronous action that would exceed a hard budget (LLM prompt generation) returns `422 budget_exceeded`.

A run blocked by budget is not an error: the run is created with status `budget_blocked` and returned with 202 (section 2.10), because doc 24 section 8 requires the blocked run and its estimate to be visible.

**As built (AI visibility WP-01, 2026-11-13): problem codes.** `precondition_failed` (412),
`panel_locked`, `reason_required`, `core_panel_exists`, `template_language_unsupported` (422) and
`not_implemented` (501: a route whose contract is published and whose body is not built yet, answered
after the permission check) are `ProblemError` subclasses in `backend/src/idraft/api/problems.py`.
`code` is a string in OpenAPI, so the document did not change. A later package's code is a subclass
in its own module; `tests/api/test_problems.py` fails when two classes share a code.

### 2.8 Idempotency

**Status: deferred** ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). In V1 the API neither requires nor processes the `Idempotency-Key` header: it is ignored when sent, and the idempotency error codes are never returned. Catalog rows that say "Idempotency-Key required" describe the planned behavior, so the header can ship later without changing any route. In V1, duplicate submissions are contained by the database guarantees of doc 21 (unique run and task keys; `ops.collection_tasks` rows exist before any queue job), so a double click cannot double-submit provider work, and the web app disables a trigger until its request settles.

Planned design:

- Header: `Idempotency-Key: <1 to 255 printable ASCII characters>`; a uuid v4 or v7 is recommended.
- **Required** on every POST that creates a run, an import, an export, a backfill, a re-derivation, or a discovery job, and on bulk create endpoints. These routes return `400 idempotency_key_required` without it. **Optional** on all other POST routes.
- Scope: `(workspace_id, actor, key)`, where actor is the user id or API key id. Retention: **24 hours** from the first request.
- The fingerprint is `sha256(method | route template | path params | canonical JSON body)`; multipart uploads use the file sha256 plus the canonical options part.
- Behavior:

| Situation | Result |
|---|---|
| First request | Processed; status and body stored once the handler finishes |
| Repeat, same fingerprint, finished | Stored status and body replayed, header `Idempotent-Replayed: true`, no side effects |
| Repeat, same fingerprint, still processing | `409 idempotency_key_in_use`, `Retry-After: 1` |
| Repeat, different fingerprint | `422 idempotency_key_reused` |
| Original request failed with 5xx | Not stored; the retry is processed as new |
| Original request failed with 4xx | Stored and replayed (the same input fails the same way) |

- Storage: a Redis lock for the in-flight state plus a PostgreSQL row for the stored response (proposed `ops.idempotency_keys`, section 8 item 5), so replays survive a Redis loss. Run creation additionally relies on the database guarantees of doc 21 (unique run and task keys), so a duplicate that slips past the header check still cannot double-submit provider work.

### 2.9 Rate limits

Limits follow doc 24 section 8. Request limits are a FastAPI dependency (`rate_limit`) backed by Redis: a sliding-window counter updated atomically by one Lua script per request, keyed as listed below. The dependency sets the `RateLimit-*` headers and raises `429 rate_limited`; if Redis is unreachable it fails open for reads and closed for auth routes.

| Caller | Limit | Key |
|---|---|---|
| Session | 600 requests per minute per user, 1,200 per minute per workspace | Redis sliding window |
| API key | Planned (deferred): 120 requests per minute per key by default, configurable per key | Redis sliding window |
| Auth routes | 5 failed sign-ins per 15 minutes per account, 20 per 15 minutes per IP, exponential lockout | Auth module plus Redis |
| Manual collection | 20 manual runs per project per day, plus quota and budget | PostgreSQL count of `ops.collection_runs` with `trigger = 'manual'` |
| Exports | 10 concurrent per workspace | PostgreSQL count of `ops.exports` in `queued` or `running` |

Every response to an authenticated request carries:

```
RateLimit-Policy: "user";q=600;w=60, "workspace";q=1200;w=60
RateLimit-Limit: 600
RateLimit-Remaining: 587
RateLimit-Reset: 23
```

`RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` (seconds until the window resets) describe the tightest applicable policy. A `429` response includes `Retry-After` in seconds and `retry_after_seconds` in the problem body. The expensive analytics endpoints (statistics drawer, diagnostics, matrix cluster level) additionally count as 5 requests each, stated in OpenAPI as `x-rate-cost: 5`.

### 2.10 Asynchronous operations

Work that takes longer than a request (collection runs, imports, exports, backfills, re-derivations, discovery jobs, link suggestion jobs) is started with a POST that returns `202 Accepted`:

```
HTTP/1.1 202 Accepted
Location: /api/v1/workspaces/0192.../projects/0192.../runs/0192f1c2-7a4e-7d31-9b0e-5c1f2a3b4c5d
Retry-After: 2
```

The body is the created resource. Every async resource embeds the same `operation` block, so clients can poll any of them the same way:

```ts
interface Operation {
  kind: 'collection_run' | 'keyword_import' | 'file_import' | 'export' | 'rederivation'
      | 'discovery_job' | 'integration_backfill' | 'link_suggestion' | 'prompt_generation';
  status: 'queued' | 'running' | 'waiting_for_input' | 'succeeded' | 'succeeded_with_errors'
        | 'failed' | 'cancelled' | 'blocked';
  progress: { done: number; total: number | null; unit: 'tasks' | 'rows' | 'observations' | 'days' | 'items' };
  started_at: string | null;
  finished_at: string | null;
  error: { code: string; detail: string } | null;
  links: { self: string; result?: string; cancel?: string };
}
```

Mapping of domain statuses to `operation.status` (the domain status is always returned too, unchanged):

| Resource | Domain status | Operation status |
|---|---|---|
| `ops.collection_runs` | `planned` / `running` / `completed` / `completed_with_errors` / `failed` / `cancelled` / `budget_blocked` | `queued` / `running` / `succeeded` / `succeeded_with_errors` / `failed` / `cancelled` / `blocked` |
| Keyword import | `uploaded`, `parsing` / `preview_ready`, `needs_mapping` / `writing` / `completed` / `completed_with_errors` / `failed` / `cancelled` | `running` / `waiting_for_input` / `running` / `succeeded` / `succeeded_with_errors` / `failed` / `cancelled` |
| `fp.file_imports` | `uploaded`, `validating` / `needs_mapping` / `imported` / `rejected` / `superseded`, `deleted` | `running` / `waiting_for_input` / `succeeded` / `failed` / `succeeded` |
| Export | `queued` / `running` / `ready` / `failed` / `expired` | `queued` / `running` / `succeeded` / `failed` / `succeeded` |
| `ops.derivation_log` | `running` / `succeeded` / `failed` | `running` / `succeeded` / `failed` |

Polling guidance: `Retry-After` is set on 202 responses and on GETs of non-terminal resources (10 seconds for runs, 5 seconds for imports and exports). Terminal resources have no `Retry-After`. Live checks (`check-now`) typically finish in under 10 seconds; live AI runs in up to 120 seconds (doc 21 section 11). Server-sent events are not offered in V1.

### 2.11 Caching and conditional requests

- **Configuration resources** (projects, tracked keywords, prompts, entities, schedules, alert rules) return a strong `ETag` derived from the row's `updated_at` (or a row version where no `updated_at` exists). `PATCH` and `PUT` accept `If-Match`; a mismatch returns `412 precondition_failed`. `If-Match` is optional in V1 except on prompt version creation and panel membership changes, where it is required to prevent two editors from creating conflicting versions.
- **Analytics resources** return a weak ETag `W/"<data_version>.<sha256 of normalized request>"`. `data_version` is the per-project counter that rollup and ingest jobs increment (doc 03 section 7.4). `If-None-Match` with a current ETag returns `304 Not Modified` with no body.
- `Cache-Control: private, no-cache` on all authenticated responses (clients may store, must revalidate). `Vary: Authorization, Cookie, Origin`.
- `meta.data_version` is included in every analytics response. Heavy aggregate endpoints are cached server-side in Redis for 5 minutes keyed by `(workspace, project, route, normalized params, data_version)` (doc 03 section 7.4); `meta.cache` is `hit` or `miss`.
- Raw payload routes return `Cache-Control: private, max-age=3600, immutable`, because raw payloads never change.

### 2.12 Field naming and formats

| Concern | Rule |
|---|---|
| JSON keys | `snake_case` on all `/api/v1` routes, including `/api/v1/auth/*` |
| Column names | Response fields reuse doc 04 column names where they exist (`current_rank`, `depth_requested`, `own_domain_cited`, `citation_kind`) |
| Booleans | `is_*`, `has_*`, or the doc 04 name (`owned_by_project`) |
| Timestamps | RFC 3339 in UTC with `Z`, millisecond precision optional: `2026-09-22T03:14:07Z` |
| Business dates | `YYYY-MM-DD`, in the project timezone unless the field says otherwise (GSC: Pacific Time) |
| Money | Decimal **string** in USD, scale as stored: `"cost_usd": "0.012000"`; `numeric(14,2)` budget fields as `"250.00"` |
| Rates | JSON number in [0, 1], at most 6 decimals |
| Nullability | Documented nullable fields are always present with `null`; optional fields (`?` in schemas) may be absent |
| Enums | lowercase `snake_case` strings, exactly as in doc 04 `CHECK` constraints |
| Unknown request fields | Rejected with `422 validation_failed` (Pydantic `extra="forbid"` on every request model) |
| Envelope | Single resource: `{ "data": {...}, "meta": {...} }`. List: `{ "data": [...], "page": {...}, "meta": {...} }`. `meta` is optional on configuration endpoints |
| Collected text | Returned as plain strings. AI answer markdown is returned as markdown; clients must sanitize before rendering (doc 24 section 7.1). The API never returns provider HTML inline |

### 2.13 Permissions notation

The **Permission** column in the catalog names one key from `backend/src/idraft/api/permissions.py` (a `StrEnum`, emitted in OpenAPI and therefore present in the generated client). The keys and their roles are the doc 24 section 3.2 matrix, which is canonical; this specification uses no other keys:

`workspace:delete`, `workspace:update`, `members:manage`, `integrations:manage`, `providers:manage`, `budgets:manage`, `costs:read`, `projects:write`, `keywords:write`, `prompts:write`, `entities:write`, `taxonomy:write`, `panels:core:modify`, `schedules:write`, `runs:trigger`, `data:read`, `raw:read`, `exports:create`, `audit:read`, `alerts:write`, `views:write`, `imports:write`, `api_keys:manage`, `ops:read`, `tasks:requeue`, `fp:logs:write` (API-key-only scope for the log agent, doc 18 section 9.1; unused until API keys ship).

Pseudo-permissions used in the catalog:

| Notation | Meaning |
|---|---|
| `public` | No authentication |
| `authenticated` | Any signed-in user; no workspace in the path |
| `member` | Any role in the path workspace, including `billing` |
| `platform_operator` | Installation operator: `auth.users.is_platform_operator = true` (doc 24 section 3.1, doc 04 section 4) |

Suffix **fresh** means the route also requires a fresh session (section 2.1 rule 5). API key scopes use the same keys (doc 24 section 2.2).

**As built (AI visibility WP-01, 2026-11-13): permissions and routers.** `layouts:manage` (owner,
admin; owner decision D-11) and `notes:write` (owner, admin, editor; D-18) are in `Permission` and
in the doc 24 section 3.2 matrix. The enum is not emitted in OpenAPI: a membership's `permissions`
is a list of strings, so the web app keeps the keys in `apps/web/src/lib/permissions/permissions.ts`
and `src/mocks/factories/permissions.test.ts` compares its role table with `permissions.py`. Every
router of docs/ai-visibility/MASTER-PLAN.md section 3.3 is included in `api/main.py`, empty, after
the auth routes and before the older ones; `tests/api/test_route_access.py` fails when a route is
hidden by an earlier one (a parameter matches any word).

## 3. Endpoint catalog

### 3.0 How to read the catalog

- Columns: **Method**, **Path** (`{W}` = `/api/v1/workspaces/{workspace_id}`, `{P}` = `{W}/projects/{project_id}`), **Permission** (section 2.13), **Request** (query, body; `?` = optional), **Response** (`200` body type unless stated), **Pg** (`cursor`, `offset`, or `no`), **Errors** (notable codes beyond the defaults), **Ph** (roadmap phase from doc 29 in which the route ships; `10a` and `10b` per doc 29 Phase 10).
- Default errors apply to every route and are not repeated: `401 unauthenticated`, `403 forbidden`, `404 not_found` for any path id, `422 validation_failed`, `429 rate_limited`, `500 internal_error`.
- Types referenced in the tables are defined in the "Schemas" block of each area in TypeScript-like notation. `Page<T>` is the list envelope of section 2.4, `One<T>` is `{ data: T, meta? }`.

Shared schemas:

```ts
type Uuid = string; type BigId = string; type Iso = string; type Day = string; type Usd = string;

interface UrlRef    { url_id: BigId; canonical_url: string; host: string; registrable_domain: string; path: string }
interface DomainRef { domain_id: number; host: string; registrable_domain: string; category: string | null; category_source: 'seed_list' | 'rule' | 'llm' | 'manual' | 'tenant_override' | null }
interface EntityRef { entity_id: Uuid; canonical_name: string; entity_type: 'brand' | 'product' | 'organization' | 'person' | 'other'; role: 'own' | 'competitor' | 'watch' | null; color_index: 1 | 2 | 3 | 4 | 5 | 6 | null }   // --chart-1 to --chart-6, so it follows the theme; null lets the UI choose
interface UserRef   { user_id: Uuid; name: string; email: string }
interface Actor     { actor_type: 'user' | 'api_key' | 'system'; actor_id: string; label: string }
interface VersionBoundary { at: Iso; component: string; from: number | string; to: number | string }

// Depth-aware rank cell (doc 09 section 3). rank = null never means "does not rank".
interface RankCell {
  state: 'ranked' | 'beyond_depth' | 'not_checked' | 'failed';
  rank: number | null;              // organic rank; null unless state = 'ranked'
  absolute_rank: number | null;
  depth_requested: number | null;   // 10, 20, 50, 100; null when not_checked
  url: UrlRef | null;
  observed_at: Iso | null;
  serp_snapshot_id: BigId | null;
}
interface RankChange {
  value: number | null;             // previous - current; positive = improved; null unless label = 'numeric'
  label: 'numeric' | 'new' | 'lost' | 'unchanged_beyond' | 'consistent_beyond' | 'first_check';
  previous_rank: number | null;
  previous_observed_at: Iso | null;
}
```

### 3.1 Auth and session (Phase 1)

Authentication is our own module in the FastAPI app (`idraft.api.auth`, [ADR-022](adr/ADR-022-python-backend-simplified-platform.md)), replacing Better Auth (ADR-014, superseded). Passwords are hashed with argon2id (minimum 12 characters, breached-list check). Sessions are opaque random ids stored hashed in `auth.sessions` and cached in Redis for 60 s; the cookie is `__Host-session` (section 2.1). Email verification and password reset use single-use tokens stored hashed in `auth.verification_tokens`. TOTP (pyotp) lives in `auth.totp_secrets` and is required for `owner` and `admin` (rule 6 in section 2.1). Bodies are snake_case like every other route. Google sign-in (OIDC) is deferred; there is no social sign-in route in V1. Workspace membership, invitations and roles are ordinary routes in section 3.2.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| POST | `/api/v1/auth/register` | public | `{ name, email, password, invitation_token? }` | `201 { user_id, email_verified }`. With `REGISTRATION=invited` (the default) `invitation_token` is required and the account is created verified; with `open` the user is created unverified and a verification email is sent | no | `403 registration_closed` (no usable invitation for this email; one answer for every reason), `422 weak_password` (with `reason`: `too_short`, `too_long`, `contains_email`, `breached`), `409 duplicate`, `429 rate_limited` (10 per hour per client address) | 1 |
| POST | `/api/v1/auth/verify-email/request` | public | `{ email }` | `202` whether or not the address has an account (no account enumeration); the work happens after the response | no | `429 rate_limited` (30 requests per hour per client address, counted before any lookup), `503 service_unavailable` | 1 |
| POST | `/api/v1/auth/verify-email` | public | `{ token }` (from the fragment of the emailed link, posted by the web page) | `200`; email marked verified, token consumed | no | `400 invalid_token` (one answer for unknown, used, expired), `429 rate_limited` (60 per hour per client address) | 1 |
| POST | `/api/v1/auth/sign-in` | public | `{ email, password }` | `200 { status: 'signed_in' }` with `__Host-session` set; or `200 { status: 'totp_required' }` with a pending session (10 minutes) that only `totp/verify` and `sign-out` accept | no | `401 invalid_credentials` (same for unknown email, wrong password, disabled account), `429 rate_limited` (lockout, with `retry_after_seconds`; also 300 sign-ins per hour per client address), `503 service_unavailable` (Redis cannot count attempts) | 1 |
| POST | `/api/v1/auth/totp/verify` | pending or full session | `{ code }` or `{ recovery_code }` (exactly one) | `200`; the session is replaced by a full, fresh one and the cookie is set again | no | `401 invalid_code` (wrong, already used, or 2FA not on), `429 rate_limited` | 1 |
| POST | `/api/v1/auth/sign-out` | none required | none | `204`; the session, pending or full, is revoked if the cookie names a live one; the cookie is cleared either way | no | | 1 |
| POST | `/api/v1/auth/password-reset/request` | public | `{ email }` | `202` whether or not the address has an account | no | `429 rate_limited` (30 per hour per client address, shared with the verification request), `503 service_unavailable` | 1 |
| POST | `/api/v1/auth/password-reset/confirm` | public | `{ token, new_password }` | `200`; all sessions revoked, email marked verified, account lockout lifted; nobody is signed in | no | `400 invalid_token`, `422 weak_password` (the token stays usable), `429 rate_limited` | 1 |
| POST | `/api/v1/auth/password/change` | authenticated (session) fresh | `{ current_password, new_password }` | `200`; other sessions revoked | no | `401 invalid_credentials`, `422 weak_password` | 1 |
| POST | `/api/v1/auth/totp/setup` | authenticated (session) fresh | none | `{ otpauth_uri, secret }`; secret stored unconfirmed | no | `409 totp_already_enabled` | 1 |
| POST | `/api/v1/auth/totp/setup/confirm` | authenticated (session) | `{ code }` | `{ recovery_codes }` (shown once, stored hashed; `Cache-Control: no-store`); TOTP enabled; other sessions revoked | no | `401 invalid_code`, `409 totp_already_enabled`, `409 conflict` (no setup in progress) | 1 |
| POST | `/api/v1/auth/totp/recovery-codes` | authenticated (session) fresh | none | `{ recovery_codes }` (shown once; previous codes invalidated; `Cache-Control: no-store`) | no | `409 totp_not_enabled` | 1 |
| POST | `/api/v1/auth/totp/disable` | authenticated (session) fresh | none | `200`; other sessions revoked; blocked for an owner or admin of any workspace, whether or not 2FA is on; for anyone else a no-op when it is not on | no | `403 two_factor_required_for_role` | 1 |
| GET | `/api/v1/auth/sessions` | authenticated (session) | none | `{ data: Array<{ session_id, created_at, last_seen_at, ip, user_agent, is_current }> }`: the caller's signed-in sessions that still work. A sign-in that is waiting for its TOTP code is not listed, but `revoke-others` ends it | no | | 1 |
| DELETE | `/api/v1/auth/sessions/{session_id}` | authenticated (session) | none | `204`; session revoked and evicted from the Redis cache; revoking the current session also clears the cookie | no | `404 not_found` (not the caller's session) | 1 |
| POST | `/api/v1/auth/sessions/revoke-others` | authenticated (session) | none | `204` | no | | 1 |

Password change and TOTP changes revoke other sessions; password reset revokes every session (doc 24 section 2). Every sign-in, failed sign-in, TOTP change and session revocation writes `ops.audit_logs` from the auth service: a success in the same transaction, a failure in its own transaction that commits before the error is returned. `GET /api/v1/me` returns the current session, so there is no separate get-session route. The public auth routes are limited per client address and the email-sending ones per mailbox (doc 24 section 2); these use fixed windows in Redis.

**Current user (ours):**

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/me` | authenticated | none | `One<Me>` | no | | 1 |
| PATCH | `/api/v1/me` | authenticated (session only) | `{ name?, image? }` (at least one; `image` is an `https://` URL of at most 2,048 characters, or `null` to remove it) | `One<Me>` | no | | 1 |
| POST | `/api/v1/me/reauthenticate` | authenticated (session only) | `{ password }` or `{ totp_code }` (exactly one). A user with 2FA on must send `totp_code` | `{ fresh_until }`; re-verifies the credential and replaces the session (new cookie, same absolute end); the new session's `fresh_until` is 10 minutes ahead | no | `401 invalid_credentials`, `403 second_factor_required` (password given, 2FA is on), `429 rate_limited` (lockout; also 30 per hour per user) | 1 |

```ts
interface Me {
  user: { user_id: Uuid; name: string; email: string; email_verified: boolean; image: string | null; two_factor_enabled: boolean;
          is_platform_operator: boolean;   // the caller's own flag; gates "create workspace" while registration is by invitation
          created_at: Iso };
  session: { fresh_until: Iso | null; expires_at: Iso; auth_method: 'session' | 'api_key' };
  api_key?: { api_key_id: Uuid; name: string; scopes: string[]; workspace_id: Uuid };   // when called with an API key (deferred)
  memberships: Array<{
    workspace: { workspace_id: Uuid; name: string; slug: string; status: 'active' | 'suspended' | 'deleting' };
    role: 'owner' | 'admin' | 'editor' | 'analyst' | 'viewer' | 'billing';
    project_ids: Uuid[] | null;        // null = all projects (doc 24 section 3.1)
    permissions: string[];             // resolved keys for this role
  }>;
}
```

### 3.2 Workspaces, members, invitations, roles, API keys, quotas, audit (Phase 1)

#### 3.2.1 Workspaces

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/workspaces` | authenticated | none | `{ data: Workspace[] }` of the caller's memberships | no | | 1 |
| POST | `/api/v1/workspaces` | authenticated, verified email; while `REGISTRATION=invited` a platform operator | `{ name, slug, timezone? }` (`timezone` defaults to `UTC`) | `201 One<Workspace>`; caller becomes `owner`; default quotas row | no | `409 duplicate` (slug; no `existing_id`, the other workspace may be someone else's), `403 email_not_verified`, `403 forbidden` (not an operator), `422 validation_failed` with `timezone_unknown`, `429 rate_limited` (5 workspaces per user per day; an attempt refused for another reason costs none, so a taken slug still answers `409` when the allowance is used up) | 1 |
| GET | `{W}` | member | none | `One<Workspace>` | no | | 1 |
| PATCH | `{W}` | `workspace:update` | `{ name?, slug?, logo?, timezone? }` | `One<Workspace>` | no | `409 duplicate` | 1 |
| DELETE | `{W}` | `workspace:delete` fresh | `{ confirm_slug }` | `202`; `status = 'deleting'`, access revoked, hard purge after 30 days (doc 24 section 13) | no | `422 confirmation_mismatch` | deferred |
| POST | `{W}/restore` | `workspace:delete` fresh | none | `One<Workspace>` within the 30-day window | no | `409 invalid_state_transition` | deferred |

```ts
interface Workspace { workspace_id: Uuid; name: string; slug: string; logo: string | null; plan_code: string;
                      timezone: string; status: 'active' | 'suspended' | 'deleting'; created_at: Iso; purge_after: Iso | null }
```

"Deferred" in the Ph column means the route is specified and not built: it waits for launch hardening or for the phase that needs it ([29-phase-roadmap.md](29-phase-roadmap.md) section 1.1).

**Slugs.** A workspace or project slug is 3 to 40 characters: lower-case letters, digits and hyphens, starting and ending with a letter or digit, and not shaped like a uuid. Words that are routes of the web app are refused; the two lists are the enums `ReservedWorkspaceSlug` and `ReservedProjectSlug` in the OpenAPI document, so the forms refuse the same words.

**Time zones.** A time zone is `UTC` or an IANA `Area/Location` name that PostgreSQL knows. A zone a browser still reports by an old name (`Intl` gives `Asia/Calcutta`) is stored and returned by its current name (`Asia/Kolkata`). An unknown name is `422 validation_failed` with the error code `timezone_unknown` on the field.

**Partial updates.** A `PATCH` takes at least one field. A field that cannot be null and is sent as null is a validation error on that field. A change that changes nothing returns the resource, writes nothing and records nothing.

#### 3.2.2 Members and invitations

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/members` | member | none (`filter[role]`, `filter[q]` deferred) | `Page<Member>`, by name | offset | | 1 |
| PATCH | `{W}/members/{user_id}` | `members:manage` fresh | `{ role?, project_ids? }` (only an owner can grant `owner` or change an owner) | `One<Member>` | no | `409 last_owner`, `422 validation_failed` with `project_unknown` or `scope_not_allowed` | 1 |
| DELETE | `{W}/members/{user_id}` | `members:manage` fresh | none | `204`; access removed with the member's next request | no | `409 last_owner` | 1 |
| DELETE | `{W}/members/me` | member | none | `204` (leave workspace) | no | `409 last_owner` | deferred |
| GET | `{W}/invitations` | `members:manage` | none (`filter[status]` deferred) | `Page<Invitation>`, newest first | offset | | 1 |
| POST | `{W}/invitations` | `members:manage`; fresh when the role is `owner` or `admin` | `{ email, role, project_ids? }` (only an owner can invite an owner) | `201 One<Invitation>`; email sent; expires in 7 days | no | `409 duplicate` (pending invitation or existing member), `403 fresh_session_required`, `422 validation_failed` with `project_unknown` or `scope_not_allowed`, `429 rate_limited` (per hour: 20 per inviter, 50 per workspace, 3 per invited address; an attempt that is refused, for any reason, costs none of the three) | 1 |
| DELETE | `{W}/invitations/{invitation_id}` | `members:manage` | none | `204` (withdraw; the link stops working; repeating it is not an error) | no | `409 invalid_state_transition` (already accepted or declined, or past its date) | 1 |
| POST | `/api/v1/invitations/accept` | authenticated (the invited address, verified) | `{ token }` from the link `{origin}/invite#token=<token>` | `One<AcceptedInvitation>`; accepting again returns the same | no | `400 invalid_token` (one answer for a token that is unknown, withdrawn, sent to another address, or void because its sender has since left, been disabled or lost the right to grant the role), `410 invitation_expired`, `403 email_not_verified`, `403 workspace_suspended` | 1 |
| POST | `{W}/invitations/{invitation_id}/resend` | `members:manage` | none | `One<Invitation>` | no | `409 invalid_state_transition` | deferred |
| POST | `/api/v1/invitations/preview` | public | `{ token }` in the body, never the query (a query string reaches the access log) | `One<InvitationPreview>` (workspace name and slug, role, invited email, inviter name) | no | | deferred |
| POST | `/api/v1/invitations/decline` | authenticated (the invited address) | `{ token }` | `204` | no | | deferred |

An invitation is accepted by its token, not by its id: the invited person is not yet a member, so row-level security hides the invitation row from them, and the only lookup the database offers is by token hash (doc 04 section 13). A new person opens the link, registers with `invitation_token` (their address is then verified), signs in and calls accept. The token is in the emailed link only; the database keeps its hash.

- **Owners.** Only an owner grants the owner role, invites an owner, or changes or removes an owner. The last owner cannot be demoted or removed. Owners and admins always have every project: `project_ids` must be null for them, and promotion to either lifts a scope the member had.
- **Scope.** `project_ids: null` is every project; a list limits the member to those projects, which must be live projects of the workspace; an empty list is a member of no project, who sees the workspace and none of its projects.
- **An invitation grants nothing until it is accepted**, so what its sender may grant is judged twice: when it is sent, and again when it is accepted. When a member stops managing members (removed, or demoted below admin), the pending invitations they sent are withdrawn; when an owner stops being an owner, the ones they sent for the owner role are. Each withdrawal is an `invitation.cancelled` audit entry whose `after` gives the reason (`sender_demoted` or `sender_removed`). An invitation already past its date is left as it is. Someone who already belongs and accepts an invitation keeps the membership they have.
- **What a member sees of the others.** Name, email, role, scope and joining date. `two_factor_enabled` and `last_active_at` are null unless the caller holds `members:manage` or the row is the caller's own.

```ts
interface Member { user: UserRef; role: Role; project_ids: Uuid[] | null; two_factor_enabled: boolean | null; joined_at: Iso;
                   last_active_at: Iso | null }   // when a signed-in session of theirs was last used; null when signed out everywhere
interface Invitation { invitation_id: Uuid; email: string; role: Role; project_ids: Uuid[] | null;
                       status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'; invited_by: UserRef; expires_at: Iso; created_at: Iso }
interface AcceptedInvitation { workspace: { workspace_id: Uuid; name: string; slug: string }; member: Member }   // where to send the user
```

#### 3.2.3 Roles and permissions

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/roles` | authenticated | none | `{ data: Array<{ role, description, permissions: string[] }>, permission_keys: Array<{ key, description, api_key_scope: boolean }> }` generated from `idraft.api.permissions` | no | | deferred |

Roles are fixed in V1 (doc 24 section 3.1); there are no custom roles.

#### 3.2.4 API keys

**Deferred** ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). These routes are not mounted in V1 and the Settings screen has no API keys page; the `auth.api_keys` table exists so the design below can ship without a migration. The `Ph` column reads `deferred`.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/api-keys` | `api_keys:manage` | `filter[status]?` | `Page<ApiKey>` (never the secret) | offset | || deferred |
| POST | `{W}/api-keys` | `api_keys:manage` fresh | `{ name, scopes: string[], expires_in_days? (1 to 730, default 365), ip_allowlist?: string[] (CIDR), rate_limit_per_minute? (1 to 600) }` | `201 One<ApiKey & { secret: string }>`; secret shown once | no | `422 scope_exceeds_role` || deferred |
| PATCH | `{W}/api-keys/{api_key_id}` | `api_keys:manage` | `{ name?, ip_allowlist?, rate_limit_per_minute? }` (scopes are immutable; create a new key) | `One<ApiKey>` | no | || deferred |
| DELETE | `{W}/api-keys/{api_key_id}` | `api_keys:manage` fresh | none | `204`; revoked immediately | no | || deferred |

```ts
interface ApiKey { api_key_id: Uuid; name: string; prefix: string; scopes: string[]; ip_allowlist: string[];
                   rate_limit_per_minute: number; status: 'active' | 'expired' | 'revoked'; expires_at: Iso | null;
                   last_used_at: Iso | null; last_used_ip: string | null; created_by: UserRef; created_at: Iso }
```

#### 3.2.5 Quotas, audit logs, registries

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/quotas` | member | none | `One<QuotaUsage>` | no | | deferred |
| GET | `{W}/tracked-keyword-quota` | member | none | `One<{ limit, used }>`: the workspace's tracked keyword limit (the default when no quota row is stored) and its active tracked keywords in every project that is not deleted, the figures `quota_exceeded` carries | no | | 5 |
| GET | `{W}/favicons/{registrable_domain}` | member | none | A PNG icon of 32 to 128 px for the registrable domain, found and kept by the server (request 22 of docs/ai-visibility/backend-requests-prompts-page.md); `404` when the site has none, `400` for a name that is not a public domain, `429` past 60 uncached icons a minute per workspace | no | | |
| PUT | `/api/v1/admin/workspaces/{workspace_id}/quotas` | platform_operator | `{ max_projects, max_tracked_keywords, max_active_prompts, max_ai_observations_per_month, max_serp_checks_per_month }` | `One<QuotaUsage>` | no | | deferred |
| GET | `{W}/audit-logs` | `audit:read` | `from?`, `to?`, `filter[actor_type]?`, `filter[actor_id]?`, `filter[action]?` (prefix match, e.g. `panel.`), `filter[target_type]?`, `filter[target_id]?` | `Page<AuditLog>` sorted `-occurred_at` | cursor | | deferred |
| GET | `/api/v1/locations` | authenticated | `filter[q]?` (left out: all, by name, so `filter[location_type]=Country` lists countries; active locations only, sorted by name then id; `supports` is every surface any provider can collect there), `filter[country_iso]?`, `filter[location_type]?`, `filter[supports]?` (`serp`, `ai_mode`, `llm_scraper`) | `Page<Location>` | cursor | | 2 |
| GET | `/api/v1/engines` | authenticated | none | `{ data: Engine[] }` from `ai.engines` | no | | 6 |
| GET | `/api/v1/serp-feature-types` | authenticated | none | `{ data: Array<{ code, label, ownable, tracked_by_default }> }` | no | | 4 |
| GET | `/api/v1/domain-categories` | authenticated | none | `{ data: Array<{ code, label, description }> }` | no | | 2 |
| GET | `/api/v1/component-versions` | authenticated | `filter[component]?` | `{ data: Array<{ component, version, released_at, notes, is_breaking }> }` (no `git_sha`) | no | | 1 |

`GET {W}/tracked-keyword-quota` is the first piece of `GET {W}/quotas`: the Add keywords dialog needs the tracked keyword limit and use before it submits. The full `QuotaUsage` below stays deferred.

```ts
interface QuotaUsage {
  limits: { max_projects: number; max_tracked_keywords: number; max_active_prompts: number; max_ai_observations_per_month: number; max_serp_checks_per_month: number };
  usage:  { projects: number; tracked_keywords_active: number; prompts_active: number; ai_observations_this_month: number; serp_checks_this_month: number };
  period: { from: Day; to: Day; timezone: string };
}
interface AuditLog { audit_log_id: BigId; occurred_at: Iso; actor: Actor; action: string; target_type: string; target_id: string;
                     before: unknown | null; after: unknown | null; ip: string | null; user_agent: string | null; request_id: string | null }
interface Location { location_id: number; name: string; country_iso: string; location_type: string; parent_id: number | null; supports: string[] }
interface Engine { engine_code: string; label: string; observation_class: 'consumer_ui' | 'official_api' | 'serp_ai'; vendor: string;
                   exposes_citations: boolean; exposes_fanout: boolean; is_active: boolean }
```

Engine codes (the `ai.engines` registry, doc 04 section 8.1; identical in docs 07 and 12): `chatgpt_web`, `chatgpt_web_forced_search`, `gemini_web`, `perplexity_web`, `copilot_web`, `claude_web` (consumer UI); `google_ai_overview`, `google_ai_mode` (SERP AI); `openai_api_search`, `gemini_api_grounded`, `anthropic_api_search`, `perplexity_api`, `xai_api_search` (official API). Codes without a V1 provider exist in the registry with `is_active = false`.

### 3.3 Projects (Phase 1)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/projects` | member | `filter[status_in]?` (default `active,paused`; `filter[q]` deferred) | `Page<Project>` limited to the caller's project scope, by name; deleted projects never | offset | | 1 |
| POST | `{W}/projects` | `projects:write`, and a membership that is not limited to some projects (`403 forbidden` otherwise, before the body is looked at) | `ProjectCreate` | `201 One<Project>` | no | `409 duplicate` (slug), `422 quota_exceeded` (`limit`, `used`, `requested`), `422 validation_failed` with `timezone_unknown` | 1 |
| GET | `{P}` | member | none | `One<Project>` | no | | 1 |
| PATCH | `{P}` | `projects:write` | `{ name?, slug?, primary_domain?, default_location_id?, default_language_code?, timezone?, deep_check_weekday?, status? ('active','paused','archived') }` | `One<Project>` with `meta.warnings` | no | `409 duplicate` (slug); `412 precondition_failed` once `If-Match` is built (deferred) | 1 |
| DELETE | `{P}` | `projects:write` fresh | `{ confirm_slug }` | `204`; soft delete (`deleted_at`), schedules deactivated | no | `422 confirmation_mismatch` | deferred |
| GET | `{P}/settings` | `data:read` | none | `One<ProjectSettingsV1>` | no | | 3 |
| PATCH | `{P}/settings` | `projects:write` | partial `ProjectSettingsV1` (JSON merge patch, RFC 7396) | `One<ProjectSettingsV1>` | no | | 3 |
| GET | `{P}/domains` | `data:read` | `filter[role]?` (`own`, `competitor`, `watch`) | `{ data: ProjectDomain[] }`: the rules of the live roles, the rows `core.project_domain_roles` holds (read from its base tables, with the domain and entity joined) | no | | 2 |

```ts
interface ProjectCreate {
  name: string; slug: string;
  primary_domain?: string;               // host; resolved into core.domains, stored as primary_domain_id
  default_location_id?: number; default_language_code?: string;
  timezone?: string;                     // IANA; default workspace timezone
  deep_check_weekday?: 0 | 1 | 2 | 3 | 4 | 5 | 6;   // 0 = Sunday; default 1
  settings?: Partial<ProjectSettingsV1>;
  own_entity?: { canonical_name: string; domains: string[]; aliases?: string[] };   // Phase 2+: creates entity with role 'own', is_primary
}
interface Project {
  project_id: Uuid; workspace_id: Uuid; name: string; slug: string;
  primary_domain: DomainRef | null; default_location_id: number | null;
  default_location: { location_id: number; name: string; country_iso: string; location_type: string } | null;   // the location default_location_id names
  default_language_code: string | null;
  timezone: string; deep_check_weekday: number; status: 'active' | 'paused' | 'archived';
  data_version: number; entity_config_version: number;
  created_by: UserRef | null; created_at: Iso; updated_at: Iso;
}
// Pydantic model ProjectSettingsV1 stored in core.projects.settings (doc 04 section 4)
interface ProjectSettingsV1 {
  version: 1;
  seo: {
    default_device: 'desktop' | 'mobile' | 'both';                 // 'both' expands to two tracked keywords
    default_depth_profile: 'light' | 'standard' | 'deep' | 'full' | 'weekly' | 'weekly_light' | 'until_own_match_100';   // default 'full' (depth 100)
    default_frequency: 'daily' | 'weekly';
    visibility_weight_scheme: 'uniform' | 'priority' | 'business_value';   // doc 09 section 6.2
    visibility_volume_mode: 'annual_average' | 'seasonal';              // doc 08 section 6
    ctr_curve_version: number;                                          // default 1 (ctr_v1)
    providers: { serp: string };                                        // doc 05 section 4
  };
  ai: {
    ai_weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6;
    chatgpt_series: 'chatgpt_web' | 'chatgpt_web_forced_search';        // doc 07 section 1 rule 1
    classifier_budget_usd_month: string;                               // default "10.00" (doc 13 stage 11)
    classify_competitor_sentiment: boolean;
    priority_subset_max: number;                                        // default 100
  };
  matrix: { seo_strong_lte: number; seo_weak_gt: number; ai_strong_gte: number; ai_weak_lte: number; min_observations: number };
  entity_config_version: number;                                        // read-only here; bumped by entity changes (doc 13 section 3)
}
interface ProjectDomain { entity: EntityRef; domain: DomainRef; match_scope: 'host' | 'registrable' | 'path_prefix'; path_prefix: string | null }
```

**As built (step 5, project settings).** `ProjectSettingsV1` holds `version`, `seo` and `entity_config_version` so far; `ai` and `matrix` arrive with their first readers, and what a project already stores under them is kept. `PATCH {P}/settings` takes `{ seo: {...} }` with at least one setting; members left out keep their value, null is refused, and another part (`ai`) is `422`. The `seo` defaults (`default_device`, `default_depth_profile`, `default_frequency`) apply to tracked keywords created after the change. Audit action: `project.settings_updated`, with the `seo` settings before and after as `seo.<name>` members.

**The project limit** (`max_projects`) counts active and paused projects. An archived project does not count, so archiving one frees a slot, and bringing it back (`status` from `archived` to `active` or `paused`) needs a free slot and is `422 quota_exceeded` without one. A deleted project is gone for the count, and its slug stays taken until the delete route decides otherwise. `409 duplicate` for a slug carries no `existing_id`: the project that holds it may be deleted or outside the caller's scope.

`filter[status_in]` takes comma-separated statuses and may be given more than once (up to 10 times); every value counts and an unknown one is `422`.

**What is accepted today.** `ProjectCreate` takes `name`, `slug`, `timezone?`, `deep_check_weekday?`, `default_language_code?`, `primary_domain?`, `default_location_id?` and `own_entity?`, and `PATCH {P}` takes those but `own_entity`, plus `status`; `primary_domain` and `default_location_id` may be null to clear them. `settings` arrives with Phase 3, its first reader; until then a request that sends it is `422`, and the settings routes move to Phase 3 for the same reason. `primary_domain` keeps the host as written (`www.` included) and the response gives its `DomainRef`; `default_location_id` must name an active location (`422 validation_failed` with `location_unknown`), and the response gives its `default_location`. `own_entity` makes a brand with word aliases that ignore case (its own name is matched without one, and repeats are dropped), registrable domain rules, and the primary own role, in the transaction that creates the project; a brand of that name already in the workspace is `422 validation_failed` with `entity_exists` on `own_entity.canonical_name`, and nothing is made.

Changing `timezone` affects only future business dates; already computed `observed_date` values stay (doc 04 section 2). The response of `PATCH {P}` always has `meta.warnings`, which holds `timezone_change_applies_forward` when the zone changed and is empty otherwise. `deep_check_weekday` is stored and steers nothing yet; from Phase 4 a changed weekday updates the next occurrence of the project's `seo_rank` schedule, and `status` also pauses and resumes collection. Today `status` decides the default listing and what counts against the project limit.

### 3.4 Entities: brands, competitors, aliases, domains, candidates (Phase 2, candidates Phase 8)

Entities are workspace-scoped; roles are per project (doc 04 section 6). Any change to an entity, alias, entity domain or project role increments `entity_config_version` for every project that uses the entity (`core.project_domain_roles` is a plain view, so it is current at once), and schedules re-derivation of the last 90 days (doc 13 section 6). Mutating responses list the triggered work in `meta.rederivations: Array<{ project_id, derivation_log_id, links }>` and `meta.backfills` (competitor SEO backfill, doc 08 section 4).

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/entities` | `data:read` | `filter[entity_type]?`, `filter[q]?`, `filter[project_id]?`, `filter[role]?` | `Page<Entity>` | cursor | | 2 |
| POST | `{W}/entities` | `entities:write` | `EntityCreate` | `201 One<Entity>` | no | `409 duplicate` | 2 |
| GET | `{W}/entities/{entity_id}` | `data:read` | none | `One<EntityDetail>` (aliases, domains, projects and roles) | no | | 2 |
| PATCH | `{W}/entities/{entity_id}` | `entities:write` | `{ canonical_name?, entity_type?, parent_entity_id?, description?, is_ambiguous?, disambiguation_hints? }` | `One<Entity>` | no | `409 duplicate` | 2 |
| DELETE | `{W}/entities/{entity_id}` | `entities:write` | none | `204` only if never attached to a project | no | `409 entity_in_use` | 2 |
| GET | `{W}/entities/{entity_id}/aliases` | `data:read` | none | `{ data: Alias[] }` | no | | 2 |
| POST | `{W}/entities/{entity_id}/aliases` | `entities:write` | `AliasInput` or `{ items: AliasInput[] }` (max 200) | `201 { data: Alias[] }` | no | `409 duplicate`, `422 validation_failed` with `invalid_regex` (RE2 compile, doc 13 stage 4) | 2 |
| PATCH | `{W}/entities/{entity_id}/aliases/{alias_id}` | `entities:write` | partial `AliasInput` | `One<Alias>` | no | `409 duplicate`, `422 validation_failed` with `invalid_regex` | 2 |
| DELETE | `{W}/entities/{entity_id}/aliases/{alias_id}` | `entities:write` | none | `204` | no | | 2 |
| GET | `{W}/entities/{entity_id}/domains` | `data:read` | none | `{ data: EntityDomain[] }` | no | | 2 |
| POST | `{W}/entities/{entity_id}/domains` | `entities:write` | `{ domain: string (host or URL), match_scope: 'host' \| 'registrable' \| 'path_prefix', path_prefix? }` | `201 One<EntityDomain>`; domain canonicalized (doc 14 section 3); `meta.warnings: ['domain_role_conflict']` when another entity in a shared project claims it at the same specificity (doc 13 stage 2) | no | `409 duplicate` | 2 |
| DELETE | `{W}/entities/{entity_id}/domains/{entity_domain_id}` | `entities:write` | none | `204` | no | | 2 |
| GET | `{P}/entities` | `data:read` | `filter[role]?`, `filter[include_removed]?` | `{ data: ProjectEntity[] }` | no | | 2 |
| POST | `{P}/entities` | `entities:write` | `{ entity_id, role: 'own' \| 'competitor' \| 'watch', is_primary?, track_seo?, track_ai?, color_index? }` | `201 One<ProjectEntity>`; for `competitor` with `track_seo`, `meta.backfills` lists the historical rank backfill | no | `409 duplicate`, `422 competitor_limit`, `422 validation_failed` with `entity_unknown` or `primary_needs_own` | 2 |
| PATCH | `{P}/entities/{entity_id}` | `entities:write` | `{ role?, is_primary?, track_seo?, track_ai?, color_index? }` | `One<ProjectEntity>` | no | `409 cannot_remove_primary_own`, `422 competitor_limit`, `422 validation_failed` with `primary_needs_own` | 2 |
| DELETE | `{P}/entities/{entity_id}` | `entities:write` | none | `200 One<ProjectEntity>` with `removed_at` set; history kept for SOV integrity (doc 04 section 6) | no | `409 cannot_remove_primary_own` | 2 |
| POST | `{P}/alias-test` | `data:read` | `{ text?: string, markdown?: string, observation_id?: BigId }` (one of) | `{ data: { mentions: Array<{ entity: EntityRef, spans: Array<{ start, end, alias_id, match_method, score, status, via_entity_id }>, confidence, status: 'accepted' \| 'uncertain' \| 'discarded' }>, negatives_applied: Array<{ start, end, alias_id }>, skipped_alias_ids: Uuid[] } }`; no persistence | no | `413 payload_too_large` (100 KB), `422 too_many_matches` (over 250,000) | 2 |
| GET | `{P}/competitor-suggestions` | `data:read` | `window?`, `min_share?` (default 0.2) | `{ data: Array<{ domain: DomainRef, keywords_top10: number, share_of_keywords: MetricValue, seo_sov: MetricValue }> }` computed from stored `organic_domain_ids` (doc 08 section 4) | no | | 5 |
| GET | `{P}/entity-candidates` | `data:read` | `filter[status]?` (default `new`), `filter[engine_code]?`, `sort?` (`-prompt_count` default, `-observation_count`, `-last_seen_at`) | `Page<EntityCandidate>` | cursor | | 8 |
| POST | `{P}/entity-candidates/{normalized_name}/accept` | `entities:write` | `{ role: 'competitor' \| 'watch', canonical_name?, entity_type?, domains?: string[] }` | `201 One<ProjectEntity>`; creates entity, alias (display name), linked domains; status `accepted` | no | `409 invalid_state_transition`, `422 competitor_limit` | 8 |
| POST | `{P}/entity-candidates/{normalized_name}/ignore` | `entities:write` | none | `One<EntityCandidate>` status `ignored` | no | | 8 |

```ts
interface EntityCreate { entity_type: 'brand' | 'product' | 'organization' | 'person' | 'other'; canonical_name: string;
                         parent_entity_id?: Uuid; description?: string; is_ambiguous?: boolean; disambiguation_hints?: string[];
                         aliases?: AliasInput[]; domains?: DomainInput[] }
interface DomainInput { domain: string;                                // a host, or a URL whose host is meant
                        match_scope?: 'host' | 'registrable' | 'path_prefix';   // default 'host': the site, which is the host and its www form (acme.com is www.acme.com), no other subdomain; 'registrable' takes every subdomain and has to be asked for
                        path_prefix?: string }                         // exactly when match_scope is 'path_prefix'
interface Entity { entity_id: Uuid; entity_type: EntityCreate['entity_type']; canonical_name: string; parent_entity_id: Uuid | null;
                   description: string | null; is_ambiguous: boolean; disambiguation_hints: string[];
                   alias_count: number; domains: EntityDomain[]; created_at: Iso; updated_at: Iso }
interface EntityDetail extends Entity { aliases: Alias[]; projects: Array<{ project_id: Uuid; role: 'own' | 'competitor' | 'watch'; is_primary: boolean; removed_at: Iso | null }> }
interface AliasInput { alias: string; match_mode?: 'word_boundary' | 'exact_case' | 'substring' | 'regex';   // default 'word_boundary'
                       case_sensitive?: boolean; language_code?: string | null; is_negative?: boolean; requires_context?: boolean }
interface Alias extends AliasInput { alias_id: Uuid; entity_id: Uuid; created_by: UserRef | null; created_at: Iso }
// The canonical name and domain-shaped aliases (doc 13 stage 4) are matched without being rows, and are not listed here.
// POST {P}/alias-test reports them with match_method 'alias_name' and 'alias_domain', alias_id null. A client need not
// store the name as an alias. An alias with the name's text, in any mode, replaces the name's own match: that is how a
// name is made case-sensitive, context-bound or negative.
interface EntityDomain { entity_domain_id: Uuid; entity_id: Uuid; domain: DomainRef; match_scope: 'host' | 'registrable' | 'path_prefix'; path_prefix: string | null }
interface ProjectEntity { project_id: Uuid; entity: EntityRef; role: 'own' | 'competitor' | 'watch'; is_primary: boolean;
                          track_seo: boolean; track_ai: boolean; color_index: 1 | 2 | 3 | 4 | 5 | 6 | null; added_at: Iso; removed_at: Iso | null;
                          alias_count: number; domains: EntityDomain[] }
interface EntityCandidate { normalized_name: string; display_name: string; first_seen_at: Iso; last_seen_at: Iso;
                            observation_count: number; prompt_count: number; engines: string[];
                            sample_observation_ids: BigId[]; linked_domains: DomainRef[]; status: 'new' | 'accepted' | 'ignored' }
```

**As built (step 4).** Request rules that report as `422 validation_failed` with these field codes: `invalid_domain` (not a host or an http(s) URL), `domain_is_public_suffix` (a registrable rule on `co.uk` or `github.io` would claim every site under it), `path_prefix_mismatch` (`path_prefix` given without `match_scope: 'path_prefix'`, or the reverse), `invalid_path_prefix` (a query or fragment), `invalid_regex` (RE2 cannot compile the pattern: no backreferences or lookaround), `one_of` (the alias test takes exactly one of `text` and `markdown`). Hosts and path prefixes are stored the way the canonicalizer writes them (doc 14 section 3.3), so `https://www.Acme.com/x` is the host `www.acme.com` and `/@acme/` is `/@acme`; a registrable rule is stored against the registrable domain itself (`acme.com`). `domain_role_conflict` is raised when, in a project that gives the entity a live role, another entity claims the same thing (registrable domain, host, or host and path prefix) as the rule just added. A member limited to some projects sees only the entities those projects have named, and roles in those projects only (`404` for any other entity); changing a workspace entity, its aliases or its domains needs a membership that is not limited, since every project shares the entity (`403 forbidden` otherwise). Entity lists sort by name without case, with the id as tie-breaker; `filter[q]` matches names and aliases as text, and `filter[project_id]` and `filter[role]` keep entities a live role names. Deleting an entity a role names, even a removed role, or one that has products is `409 entity_in_use`; a parent that would make a cycle is `422 cycle_detected`, and one that does not exist is `422 validation_failed` with `parent_unknown`. Parent changes in a workspace run one at a time, so two at once cannot write a cycle. Any entity type may be a parent (a product's mention also counts for its parent, whatever the parent's type). A member limited to some projects may see a `parent_entity_id` whose entity they cannot open (`404`); the id says nothing else. `filter[q]` is a case-insensitive substring match, not a trigram search: entity lists are workspace-sized. Names and word aliases are trimmed; an alias that ignores case is a duplicate in any case. `own_entity` on project create makes word aliases that ignore case, with no language, and registrable domain rules. The alias test reports offsets in UTF-16 code units, so they index a JavaScript string directly; it takes no `observation_id` until observations exist (step 8), and markdown is matched as its source text until stage 3 parsing arrives. `meta.rederivations` and `meta.backfills` are left out until the work they list exists (steps 8 and 5). A project role's `entity_id` must name an entity the caller can see (`422 validation_failed` with `entity_unknown` otherwise, the same answer for another workspace's entity). Giving a removed entity a role again brings back its row, with a new `added_at`. `is_primary: true` on an own entity, on create or change, makes it the project's primary one and the current primary one stops being primary in the same transaction; the primary one cannot be made not primary, given another role or removed (`409 cannot_remove_primary_own`) until another own entity takes over. The competitor limit counts live competitors tracked in SEO. An alias test span's `via_entity_id` names the product of a `via_product` span. Request bodies above 1 MB are refused with `413 payload_too_large` before they are parsed (section 2.7).

### 3.5 Taxonomy (Phase 2)

Vocabularies are workspace-wide (`project_id = null`) or project-scoped (doc 04 section 5.3). Terms are a tree with a materialized path; filters are subtree-aware.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/vocabularies` | `data:read` | `filter[project_id]?` (includes workspace-wide), `filter[kind]?` | `Page<Vocabulary>` | offset | | 2 |
| POST | `{W}/vocabularies` | `taxonomy:write` | `{ kind, name, project_id?, is_hierarchical?, is_single_valued? }` | `201 One<Vocabulary>` | no | `409 duplicate` | 2 |
| PATCH | `{W}/vocabularies/{vocabulary_id}` | `taxonomy:write` | `{ name?, is_single_valued? }` (turning on single-valued fails if any subject has two terms) | `One<Vocabulary>` | no | `409 single_valued_violation` | 2 |
| DELETE | `{W}/vocabularies/{vocabulary_id}` | `taxonomy:write` | none | `204`; terms and assignments cascade | no | | 2 |
| GET | `{W}/vocabularies/{vocabulary_id}/terms` | `data:read` | `format?` (`tree` default, `flat`), `filter[q]?` | `{ data: TermNode[] }` | no | | 2 |
| POST | `{W}/vocabularies/{vocabulary_id}/terms` | `taxonomy:write` | `{ name, parent_id?, slug?, description? }` or `{ items: [...] }` (max 500; `path` strings such as `CRM/CRM for Startups` create missing parents) | `201 { data: Term[] }` | no | `409 duplicate` | 2 |
| PATCH | `{W}/terms/{term_id}` | `taxonomy:write` | `{ name?, slug?, parent_id?, description? }` (move recomputes `path` for the subtree) | `One<Term>` | no | `422 cycle_detected` | 2 |
| DELETE | `{W}/terms/{term_id}` | `taxonomy:write` | `cascade?` (default `false`) | `204` | no | `409 has_children` | 2 |
| POST | `{P}/term-assignments` | `keywords:write` for keywords, `prompts:write` for prompts | `{ op: 'add' \| 'remove' \| 'replace', subject_type: 'tracked_keyword' \| 'prompt', subject_ids?: Uuid[] (max 5,000), subject_filter?: object (same filters as the subject list endpoint), term_ids: Uuid[] }` | `{ data: { subjects_matched, assignments_added, assignments_removed } }` | no | `422 single_valued_vocabulary` | 2 |

```ts
interface Vocabulary { vocabulary_id: Uuid; project_id: Uuid | null; kind: 'topic' | 'cluster' | 'product' | 'service' | 'market' | 'campaign' | 'persona' | 'tag' | 'custom';
                       name: string; is_hierarchical: boolean; is_single_valued: boolean; term_count: number }
interface Term { term_id: Uuid; vocabulary_id: Uuid; parent_id: Uuid | null; name: string; slug: string; path: string;
                 source: 'manual' | 'import' | 'auto_cluster' | 'ai_suggestion'; description: string | null; created_at: Iso }
interface TermNode extends Term { children: TermNode[]; keyword_count: number; prompt_count: number }   // the counts arrive with keywords (step 5) and prompts (step 8); children is empty in the flat format
interface TermInput { name?: string; parent_id?: Uuid; path?: string; slug?: string; description?: string }   // exactly one of name and path; a path ("CRM/CRM for Startups") starts at the root and creates missing parents
```

`replace` removes the subject's existing terms **within the vocabularies of the given term ids** and adds the new ones; it never touches other vocabularies. Assignment writes `assigned_by = 'manual'` (or `'import'` from import pipelines).

**As built (step 4).** A member limited to some projects sees the workspace-wide vocabularies and those of its projects (`404` for the others), and may change only the latter: a workspace-wide vocabulary is shared by every project, so creating or changing one, or its terms, is `403 forbidden` for that member. `project_id` on create must be a project the caller can see (`422 validation_failed` with `project_unknown`). Vocabulary names compare without case within their scope and kind, by PostgreSQL's `lower()` (so `Straße` and `STRASSE` are two names), and `Topics` on a project and a workspace-wide `Topics` are two vocabularies. `is_hierarchical` is fixed at creation; in a flat vocabulary a parent, a multi-level `path` or a move under a term is `422 validation_failed` with `not_hierarchical`. Terms are at most 10 levels deep (`422 validation_failed` with `too_deep`, for a path, a new child or a move that would push the subtree past it). A slug left out is made from the name: diacritics dropped, lower-case ASCII letters and digits joined by `-`, `term` when nothing is left, then `-2`, `-3` and so on for the first one no sibling has. A given slug a sibling has is `409 duplicate`, and so is a name a sibling has in any case: a `name` item, a rename or a move. Term names compare by full case folding, the same composed or decomposed (`Café` either way), so `Straße` and `STRASSE` are one name. A move without a `slug` next to a sibling with the term's slug numbers it as an insert would (`c` becomes `c-2`). A `path` item matches the existing terms it names by name without case and creates the rest, so importing the same paths twice adds nothing; the response lists only the terms created, in the order they were made. Renaming keeps the slug; a new slug or parent rewrites the path of the whole subtree in the same transaction, and a parent that is the term or under it is `422 cycle_detected`. Writes to one vocabulary run one at a time. A body that is one term or a batch (and the same for aliases, section 3.4) is checked in the shape it was sent, so an error's `path` is that body's own (`slug`, `items.3.name`). Term lists are in path order, level by level; `filter[q]` is a case-insensitive substring match on names. `TermNode.prompt_count` is left out unless `include=prompt_count` is sent (see the WP-13 note below).

**As built (step 5, terms and assignments).** `TermNode.keyword_count` counts the active tracked keywords that have the term or one under it, each once, in projects the caller can see that are not deleted. Turning `is_single_valued` on is `409 single_valued_violation`, with one offending `tracked_keyword_id`, while a live tracked keyword in a live project has two terms of the vocabulary. The vocabulary is locked for the check, and writes that add terms hold the vocabularies of their terms, so the two cannot cross. A deleted keyword does not count: when it comes back, it keeps the first of its terms of each single-valued vocabulary, in path order. Term assignments are `{P}/term-assignments` with `keywords:write`: `add` gives the terms, and a term of a single-valued vocabulary replaces the keyword's other term of it; `remove` takes them; `replace` makes them the keyword's only terms within their vocabularies and keeps other vocabularies. `assignments_added` and `assignments_removed` count links. A term the project may not use is `422 validation_failed` with `term_unknown`, two terms of one single-valued vocabulary are `single_valued_vocabulary` (both at `term_ids`), and `subject_type: 'prompt'` is built (see the WP-13 note below). `subject_filter` takes the list's filters, up to 20,000 matches.

**As built (AI visibility WP-13, 2026-11-13): prompt term assignments and `prompt_count`.** `subject_type: 'prompt'` takes `subject_ids` only (up to 5,000), and the caller also needs `prompts:write` (`403`). A `subject_filter` is `422` with `filter_not_supported`: to choose prompts by filter, use `POST {P}/prompts/bulk-update`. `add`, `remove` and `replace` work as for tracked keywords (`replace` within the vocabularies of `term_ids`), the answer is the same `{ subjects_matched, assignments_added, assignments_removed }`, ids that are not live prompts of the project are not matched, and the audit is written as for a bulk update. The cap on links is the keywords' `subjects_limit`, `min(20000, 200000 // n)` matched prompts for `n` terms, shared with tracked keywords (`422 too_many_subjects` with `limit`, before anything is written). The keyword service's guard for a subject type other than keywords is now unreachable dead code. `GET {W}/vocabularies/{vocabulary_id}/terms?include=prompt_count` adds `TermNode.prompt_count`: one grouped statement counting the active, live prompts of live projects the caller can see, each prompt once even when several of its terms sit under one ancestor, rolled up to ancestors; archived and deleted prompts and deleted projects are left out, archived projects' prompts count (as they do in the quota and in `keyword_count`). It is a membership count, not a rate, and it is absent without the `include`.

### 3.6 SEO (Phases 3 to 5)

#### 3.6.1 Keywords and tracked keywords (Phase 3)

`seo.keywords` is the workspace dictionary (text plus language); `seo.tracked_keywords` is the measured series per project, engine, location, language and device (doc 08 section 1). Identity fields are immutable: changing location or device means creating a new tracked keyword and archiving the old one.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/keywords` | `data:read` | `filter[q]`, `filter[language_code]?` | `Page<Keyword>` | cursor | | 3 |
| GET | `{W}/keywords/{keyword_id}` | `data:read` | none | `One<KeywordDetail>` (current metrics per location and source, tracked variants visible to the caller) | no | | 3 |
| GET | `{W}/keywords/{keyword_id}/metrics-history` | `data:read` | `location_id`, `language_code`, `source?` (default `dataforseo_labs`), `from?`, `to?` | `One<KeywordMetricsHistory>` | no | | 3 |
| GET | `{W}/keywords/{keyword_id}/ai-demand` | `data:read` | `location_id`, `language_code` | `One<{ snapshots: Array<{ fetched_at, ai_demand_estimate, monthly_estimates, method_note }>, latest: MetricValue }>` with `is_estimate: true`, labeled "Modeled AI demand" (doc 11 section 7) | no | | 11 |
| POST | `{P}/keyword-metrics/refresh` | `runs:trigger` | `{ keyword_ids?: Uuid[] (max 1,000), stale_days?: number }`; Idempotency-Key required | `202 One<Run>` (workload `keyword_metrics`) | no | `429 manual_run_limit` | 3 |
| GET | `{P}/tracked-keywords` | `data:read` | Filters and sorts below; `include?` (`sparkline`, `competitors`, `features`, `metrics`, `groups`, `terms`, `aio`, `gsc`, `counts`); `sort` includes `gsc_clicks` and `gsc_impressions` (the 28 days of `include=gsc` on the keyword's own device; a keyword with no rows is 0); `date?` (state as of a past date, from history) | `Page<TrackedKeywordRow>` with `page.total`; with `include=counts` also `page.counts: { total, ranked, beyond, top3, top10, top20 }` over the keywords the filters match, in one statement (`beyond` is checked and not found, the `rank_is_null=true` rule, so a keyword never checked is in `total` only) | cursor | | 3 |
| GET | `{P}/tracked-keywords/countries` | `data:read` | none | `{ data: Array<{ location: LocationRef, keyword_count }> }`: the countries with active tracked keywords (a city counts for its country), most keywords first; `keyword_count` counts distinct keywords | no | | 3 |
| POST | `{P}/tracked-keywords` | `keywords:write` | `TrackedKeywordCreate` | `201 { data: TrackedKeyword[] }` (two rows when `device = 'both'`) | no | `409 duplicate` (`existing_id`), `422 quota_exceeded`, `422 search_operator_not_allowed`, `422 keyword_too_long` (over 700 chars) | 3 |
| POST | `{P}/tracked-keywords/bulk-create` | `keywords:write` | `{ items: TrackedKeywordCreate[] (max 1,000), on_duplicate: 'skip' \| 'merge_terms' }`; Idempotency-Key required | `200 { data: { created: Uuid[], skipped: Array<{ index, existing_id }>, rejected: Array<{ index, code, message }> } }`; larger sets use imports (3.6.3) | no | `422 quota_exceeded` (whole batch, nothing written) | 3 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}` | `data:read` | none | `One<TrackedKeywordDetail>` | no | | 3 |
| PATCH | `{P}/tracked-keywords/{tracked_keyword_id}` | `keywords:write` | `TrackedKeywordPatch` | `One<TrackedKeyword>`; `depth_profile` or `target_url` change increments `config_version` and writes `seo.tracked_keyword_config_history` | no | `422 immutable_field`, `412 precondition_failed` | 3 |
| DELETE | `{P}/tracked-keywords/{tracked_keyword_id}` | `keywords:write` | none | `204` (soft delete, `deleted_at`; history retained) | no | | 3 |
| POST | `{P}/tracked-keywords/bulk-update` | `keywords:write` | `{ ids?: Uuid[] (max 5,000), filter?: object, set: TrackedKeywordPatch, add_group_ids?, remove_group_ids?, add_term_ids?, remove_term_ids? }` (exactly one of `ids`, `filter`) | `{ data: { matched, updated, config_versions_created } }` | no | `422 too_many_subjects` (filter matches more than 20,000) | 3 |
| POST | `{P}/tracked-keywords/bulk-archive` | `keywords:write` | `{ ids?: Uuid[], filter?: object, archive: boolean }` (archive sets `is_active = false`: not scheduled, not counted in quota, history kept) | `{ data: { matched, updated } }` | no | `422 quota_exceeded` (unarchive) | 3 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/config-history` | `data:read` | none | `{ data: Array<{ config_version, depth_profile, target_url: UrlRef \| null, valid_from, valid_to, changed_by: UserRef \| null, change_reason }> }` | no | | 3 |
| PUT | `{P}/tracked-keywords/{tracked_keyword_id}/competitors` | `keywords:write` | `{ include: Uuid[], exclude: Uuid[] }` (entity ids with a project role) | `One<{ effective_competitors: EntityRef[], overrides: Array<{ entity_id, mode }> }>` | no | `422 entity_not_in_project` | 3 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/notes` | `data:read` | query `cursor`, `limit` | `{ data: Note[], meta: { limit, next_cursor, has_more, total } }`, newest first; a note is `{ id, author: { id, name }, body, mentions, created_at, edited_at, can_edit, can_delete }` | no | | 3 |
| POST | `{P}/tracked-keywords/{tracked_keyword_id}/notes` | `notes:write` | `{ body, mentions? }` (only `user` and `page` mentions; others `422 mention_not_allowed`) | `201 One<Note>` | no | | 3 |
| PATCH | `{P}/tracked-keywords/{tracked_keyword_id}/notes/{note_id}` | `notes:write` | `{ body, mentions? }` (the author only) | `One<Note>` | no | | 3 |
| DELETE | `{P}/tracked-keywords/{tracked_keyword_id}/notes/{note_id}` | `notes:write` | none | `204` (soft delete) | no | | 3 |
| POST | `{P}/tracked-keywords/{tracked_keyword_id}/notes/{note_id}/restore` | `notes:write` | none | `One<Note>` (the one who deleted it) | no | | 3 |

Notes of a tracked keyword (built 2026-12-04, `backend/src/idraft/api/keywords/keyword_note_routes.py`) belong to one keyword on one device in one location and show in the Notes tab of the Cannibalization drawer. `GET {P}/cannibalization/keywords/{tracked_keyword_id}/search-console` (`data:read`; `device`, `days`) answers the Search Console numbers of each page of that keyword (`impressions`, `clicks`, `position`, `impression_share`, `click_share`) from one cached call to Google; the list and detail answers carry `location`, `impressions`, `clicks` and `position` of the keyword and `meta.search_console` (`state`, `date_from`, `date_to`).

Tracked keyword list filters (all optional): `filter[q]`, `filter[group]`, `filter[term]`, `filter[term_in]`, `filter[device]`, `filter[location_id]`, `filter[country_id]` (a country's location id: keywords tracked in it or anywhere inside it, by the country's ISO code), `filter[country_id_in]` (the same for any of several countries), `filter[language_code]`, `filter[search_engine]`, `filter[intent_in]`, `filter[funnel_stage_in]`, `filter[priority_lte]`, `filter[is_active]` (default `true`), `filter[source_in]`, `filter[depth_profile_in]`, `filter[rank_lte]`, `filter[rank_gte]`, `filter[rank_is_null]` (beyond depth at the latest check), `filter[rank_change_label_in]` (`numeric`, `new`, `lost`, `unchanged_beyond`, `consistent_beyond`, `first_check`), `filter[improved]`, `filter[declined]`, `filter[feature_present]` (feature type), `filter[feature_owned]`, `filter[aio_state]` (`absent`, `present_not_cited`, `present_cited`, `not_loaded`), `filter[ranking_url_id]`, `filter[target_url_match]`, `filter[is_stale]`, `filter[cannibalization_class_in]`, `filter[search_volume_gte]`, `filter[keyword_difficulty_lte]`.

Sort fields: `keyword`, `current_rank` (beyond depth sorts last in both directions), `rank_change`, `best_rank`, `search_volume`, `keyword_difficulty`, `cpc_usd`, `priority`, `last_observed_at`, `created_at`.

**As built (step 5, keywords and tracked keywords).**
- **Create.** Defaults come from the project (`default_location_id`, `default_language_code`) and `settings.seo` (`default_device`, `default_depth_profile`, `default_frequency`). A project without a location or language and none given is `422 validation_failed` with `location_required` and `language_required`. Other field codes: `keyword_invalid`, `keyword_missing`, `keyword_too_long`, `search_operator_not_allowed` (path `keyword`), `location_unknown` (not an active location), `invalid_url`, `schedule_unknown` (not a live `seo_rank` schedule of the project), `group_unknown`, `term_unknown` (not a term of a workspace-wide vocabulary or of the project's own), `single_valued_vocabulary`, and `entity_not_in_project` (path `competitor_overrides`). Every wrong field is reported in one answer. `search_engine` is `google` only until Bing collection exists.
- **Restore.** Tracking a deleted identity again brings back the same row with its stored settings, links and competitor overrides (`restored: true` in the audit entry). `bulk-create` lists such rows in `restored`, a subset of `created`; the single create does not mark them yet. `POST {P}/tracked-keywords/bulk-delete` (`keywords:write`) takes exactly one of `ids` and `filter`, like `bulk-archive`, deletes the rows as the single delete does, and answers `{ matched, deleted }`; audit entries are one `tracked_keyword.bulk_changed` for the request and one `tracked_keyword.deleted` per row. The new item's groups are added, and its terms where they fit: a single-valued vocabulary keeps the stored term. Its `competitor_overrides` are not applied; change them with `PUT .../competitors`.
- **Bulk create** writes in one transaction and refuses the whole batch over the quota. `on_duplicate: 'merge_terms'` adds a duplicate item's groups and terms in the order of the items; a term of a single-valued vocabulary is skipped when the keyword has, or was just given, another term of it. `source` is `manual` for both create routes.
- **A deleted project's** tracked keywords answer `404`, like the project.
- **Change.** `immutable_field` is reported at the field's own path (`keyword`, `search_engine`, `location_id`, `language_code`, `device`, `os`). Giving `intent` sets `intent_source: 'manual'`. Unarchiving checks the quota. A configuration version never ends before it began, whatever the clocks of two API instances.
- **Competitor overrides** read `{ entity: EntityRef, mode }` everywhere (the PUT answer, the detail, `include=competitors`), so a client does not look the entity up. The effective set is the project's live `competitor` roles tracked in SEO, plus `include`, minus `exclude`, by name.
- **`TermRef`** carries `vocabulary_id` as well as `vocabulary_kind`.
- **The list** takes the filters of plan decision D15 (the rank, feature and AIO filters arrive with rank collection). `filter[group]` includes the groups under it. `filter[term]` takes each given term or one under it, and terms of two vocabularies must both match. `filter[term_in]` takes any of them, with the terms under them. `filter[search_volume_gte]` and `filter[keyword_difficulty_lte]` read the current Labs metrics. `sort` is a comma list of `keyword`, `search_volume`, `keyword_difficulty`, `cpc_usd`, `priority` and `created_at`, each at most once, with `-` for descending; it is `keyword` when left out, and the id always breaks ties. An unknown or repeated field is `422 validation_failed` with `invalid_sort` at `sort`. A metric sort puts keywords without the metric last in both directions. `include` takes `metrics`, `groups`, `terms` and `competitors`, as a comma list or repeated; a block not asked for is `null`. `page.total` counts every match.
- **Bulk changes** lock the chosen rows in id order. `ids` takes the project's live tracked keywords, archived or not; ids of other projects or of deleted keywords are not matched. A filter matching more than 20,000 rows is `422 too_many_subjects` with `limit`. A bulk update needs `set` or a group or term list (`422 validation_failed` with `nothing_to_change`), and refuses an id both added and removed (`added_and_removed`). Reference codes are those of create, at `set.target_url`, `set.schedule_id`, `add_group_ids` and `add_term_ids`. `updated` counts rows where a field, a group or a term changed. A body `filter` (bulk changes and term assignments) leaves `is_active` unset by default, so it takes archived and active keywords alike; the list's `filter[is_active]` defaults to `true`. A list in a body filter holds 1 to 100 values. A `q` that normalizes to nothing (spaces only) matches no keyword. When rows gain or lose groups or terms, a change takes at most 200,000 links in all (rows times ids), so `too_many_subjects` carries the `limit` for that request. The audit log has one `tracked_keyword.bulk_changed` entry on the project with the whole change, the ids it named and the counts, and one `tracked_keyword.updated` entry per changed row with its field changes and `bulk: true`. A list cursor is bound to its project as well as its filters and sort.
- **Keywords.** `filter[q]` matches part of the normalized text (trigram index), and the list sorts by normalized text. A member limited to some projects sees the keywords those projects track, their tracked variants only, and metrics for the locations and languages those variants use; `metrics-history` elsewhere is empty.
- **Metrics.** The volume window, trend and seasonality read the twelve calendar months ending with the latest month that has a volume. A month without one is left out of the trend, which regresses on calendar positions; seasonality needs all twelve, else `index_by_month` is empty and `is_seasonal` is `null`. In `metrics-history`, `trend.value` is a fraction a month (`unit: 'ratio'`, a fitted value without numerator or denominator); `KeywordMetrics.trend_pct_per_month` stays in percent.

```ts
interface Keyword { keyword_id: Uuid; text: string; normalized_text: string; language_code: string; created_at: Iso }
interface KeywordMetrics {                       // from seo.keyword_metrics_current plus latest snapshot
  source: string; location_id: number; language_code: string; fetched_at: Iso; data_month: Day | null;
  search_volume: MetricValue;                    // unit 'count', is_estimate true, method = provider source
  cpc_usd: Usd | null; competition: number | null; competition_level: 'LOW' | 'MEDIUM' | 'HIGH' | null;
  keyword_difficulty: number | null;             // provider metric, doc 09 section 8
  intent_main: string | null; trend_pct_per_month: number | null; is_seasonal: boolean | null;
  monthly_searches: Array<{ year: number; month: number; search_volume: number | null }>;   // the provider's months behind the trend, oldest first; [] when it sent none. The table's Trend column draws these
}
interface KeywordMetricsHistory {
  snapshots: Array<{ snapshot_id: BigId; fetched_at: Iso; data_month: Day | null; search_volume: number | null;
                     monthly_searches: Array<{ year: number; month: number; search_volume: number | null }>;
                     cpc_usd: Usd | null; keyword_difficulty: number | null; is_material_change: boolean }>;
  trend: MetricValue;                            // regression slope / mean, doc 08 section 6
  seasonality: { index_by_month: Array<{ month: number; index: number }>; is_seasonal: boolean; method: string };
}
interface TrackedKeywordCreate {
  keyword: string; location_id?: number; language_code?: string; device?: 'desktop' | 'mobile' | 'both';
  search_engine?: 'google' | 'bing'; os?: 'windows' | 'macos' | 'android' | 'ios' | null;
  depth_profile?: DepthProfile; target_url?: string | null; intent?: Intent; funnel_stage?: FunnelStage;
  priority?: 1 | 2 | 3 | 4 | 5; business_value?: string | null; frequency?: 'daily' | 'weekly' | 'custom'; schedule_id?: Uuid;
  group_ids?: Uuid[]; term_ids?: Uuid[]; competitor_overrides?: { include: Uuid[]; exclude: Uuid[] };
}
type DepthProfile = 'light' | 'standard' | 'deep' | 'full' | 'weekly' | 'weekly_light' | 'until_own_match_100';
type Intent = 'informational' | 'navigational' | 'commercial' | 'transactional' | 'local' | 'unknown';
type FunnelStage = 'tofu' | 'mofu' | 'bofu' | 'retention' | 'unknown';
type TrackedKeywordPatch = Partial<Pick<TrackedKeywordCreate, 'depth_profile' | 'target_url' | 'intent' | 'funnel_stage' | 'priority'
                                  | 'business_value' | 'frequency' | 'schedule_id'>> & { is_active?: boolean; change_reason?: string };
interface TrackedKeyword {
  tracked_keyword_id: Uuid; keyword: Keyword; search_engine: 'google' | 'bing'; location_id: number; language_code: string;
  device: 'desktop' | 'mobile'; os: string | null; config_version: number; depth_profile: DepthProfile; target_url: UrlRef | null;
  intent: Intent; intent_source: 'provider' | 'manual' | 'rule' | null; funnel_stage: FunnelStage; priority: number;
  business_value: string | null; frequency: 'daily' | 'weekly' | 'custom'; schedule_id: Uuid | null;
  source: 'manual' | 'csv_import' | 'api' | 'gsc_import' | 'discovery' | 'bulk_paste'; is_active: boolean;
  created_by: UserRef | null; created_at: Iso; updated_at: Iso;
}
interface TrackedKeywordState {                  // seo.tracked_keyword_state (doc 04 section 7.6)
  current: RankCell; change: RankChange;
  best_rank: number | null; best_rank_at: Iso | null; worst_rank: number | null; first_ranked_at: Iso | null;
  feature_types_present: string[]; owned_feature_types: string[];
  aio: { state: 'absent' | 'present_not_cited' | 'present_cited' | 'not_loaded' | 'unknown'; citation_position: number | null; observation_id: BigId | null };
  target_url_match: boolean | null; url_changed_at: Iso | null;
  consecutive_failures: number; is_stale: boolean; last_observed_at: Iso | null;
  ranking_url_count: number;                     // the project's own URLs that ranked at the last check
}
interface TrackedKeywordRow extends TrackedKeyword {
  state: TrackedKeywordState;
  metrics?: KeywordMetrics;                                  // include=metrics
  competitors?: Array<{ entity: EntityRef; current: RankCell; change: RankChange }>;   // include=competitors
  sparkline?: { depth_mode: 'daily_depth'; points: Array<{ t: Iso; rank: number | null; depth: number; state: RankCell['state'] }> };  // last 30 checks
  // include=ranking_urls (built 2026-11-04): every own page that ranked at the last check, best rank first (at most 10),
  // from seo.domain_rank_observations (`all_url_ids` with `all_organic_ranks`, doc 04). Behind the popup on the arrow beside
  // a keyword. `shares_rank` marks a sub-result (a sitelink at the rank of the page above it).
  ranking_urls?: Array<{ url: UrlRef; rank: number; shares_rank: boolean }>;
  // include=gsc (built; doc 18 section 4.9). `pending` until the pull has stored the 28 final days that end on the latest final day;
  // then `ok`, with the sums of that window for the keyword's normalized text and country, for both devices (the table picks the
  // one it shows; a keyword with no rows is 0). A property waiting for a new sign-in counts as `not_connected`. `trend` (only with
  // `ok`) is the tracked keyword's own device in seven 4-day buckets of the window, oldest first, zero where a bucket has no rows;
  // the buckets add up to that device's counts. The Clicks and Impressions cells draw it as a graph.
  gsc?: { state: 'ok' | 'pending' | 'not_connected'; clicks: { desktop: number; mobile: number } | null;
          impressions: { desktop: number; mobile: number } | null; window: { start: string; end: string } | null;
          trend: { bucket_days: number; clicks: number[]; impressions: number[] } | null };
  groups?: Array<{ group_id: Uuid; name: string; path: string }>;
  terms?: Array<{ term_id: Uuid; vocabulary_kind: string; name: string; path: string }>;
  cannibalization_class?: 'likely_cannibalization' | 'co_ranking' | 'unstable_url' | 'none' | null;
}
interface TrackedKeywordDetail extends TrackedKeywordRow {
  config_history_count: number; competitor_overrides: Array<{ entity_id: Uuid; mode: 'include' | 'exclude' }>;
  linked_prompts: Array<{ prompt_id: Uuid; text: string; link_type: string; is_primary: boolean }>;   // Phase 6+
  schedule: { schedule_id: Uuid; name: string; next_run_at: Iso } | null;
}
```

#### 3.6.2 Keyword groups (Phase 3)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/keyword-groups` | `data:read` | `format?` (`tree`, `flat`) | `{ data: Array<{ group_id, parent_id, name, path, keyword_count, children? }> }` | no | | 3 |
| POST | `{P}/keyword-groups` | `keywords:write` | `{ name, parent_id? }` | `201 One<KeywordGroup>` | no | `409 duplicate` | 3 |
| PATCH | `{P}/keyword-groups/{group_id}` | `keywords:write` | `{ name?, parent_id? }` | `One<KeywordGroup>` | no | `422 cycle_detected` | 3 |
| DELETE | `{P}/keyword-groups/{group_id}` | `keywords:write` | none | `204` (members are unlinked, not deleted; subgroups cascade) | no | | 3 |
| POST | `{P}/keyword-groups/{group_id}/members` | `keywords:write` | `{ tracked_keyword_ids: Uuid[] (max 5,000) }` | `{ data: { added } }` | no | | 3 |
| POST | `{P}/keyword-groups/{group_id}/members/remove` | `keywords:write` | `{ tracked_keyword_ids: Uuid[] }` | `{ data: { removed } }` | no | | 3 |

**As built (step 5, groups).** A group's `path` is the names from the root down joined by `/` with no spaces (`Services/SEO audits`), so a name cannot hold `/` (`422 validation_failed` with `slash_not_allowed`). Names are 1 to 100 characters after trimming and unique among siblings in any case (`409 duplicate`). A `parent_id` that is not a group of the project is `422 validation_failed` with `group_unknown`; a parent that is the group or under it is the problem `422 cycle_detected` (no field errors). A rename or a move rewrites the paths of the subtree in the same transaction, and group writes in one project run one at a time. Groups are at most 10 levels deep (`422 validation_failed` with `too_deep` at `parent_id`, for a create or for a move that would take the subtree past it), and a path holds at most 2,048 bytes (`path_too_long` at `name`). Lists are in path order level by level, so a group's subtree comes right after it. `keyword_count` counts the active tracked keywords in the group or under it, each once (archived and deleted ones are left out). Adding members takes only the project's live tracked keywords among the ids and ignores the others; `added` and `removed` count the links that changed. Lists are in path order. Audit actions: `keyword_group.created`, `.updated`, `.deleted`, `.members_added`, `.members_removed`.

**As built (step 5, metrics refresh).** `POST {P}/keyword-metrics/refresh` records a run in status `planned` (its operation `queued`, with no task total yet) and returns `202`; the worker plans it within a minute and asks DataForSEO Labs live, so metrics usually arrive a minute or two later. `keyword_ids` must all be keywords the project tracks and has neither archived nor deleted (`422 validation_failed` with `keyword_unknown` at `keyword_ids`); a keyword tracked at several locations is refreshed at each. Without `keyword_ids` the run takes the project's keywords whose metrics are older than `stale_days` (25 when not given), and those with none. A project has 20 manual runs a day (UTC), counted over runs people ask for: the 21st is `429 manual_run_limit` with `limit`. The worker asks for the metrics of newly tracked keywords on its own, in runs made by the system (`created_by.actor_type: 'system'`) that do not count. A used-up budget blocks the run (`status: 'budget_blocked'`), and a project that no longer collects cancels it (`status_reason: 'project_not_collecting'`). On an installation where keyword metrics cannot be collected (no DataForSEO credentials) the run is cancelled after 10 minutes (`status_reason: 'workload_unavailable'`). The run's window opens when the worker plans it. Audit action: `collection_run.requested`.

#### 3.6.3 Keyword imports (Phase 3)

Pipeline per doc 08 section 3.3: upload to R2 (`imports/` prefix), parse and validate per row, normalize, duplicate analysis, preview, confirm, write in batches of 1,000, enqueue metrics fetch, downloadable report. Recorded in `seo.keyword_imports`.

Three ways to supply rows: (a) presigned upload: `POST .../upload-url`, client `PUT`s the file to R2, then `POST .../keyword-imports` with `upload_id`; (b) `multipart/form-data` with parts `file` and `options` (JSON), max 50 MB; (c) JSON body with `rows` (max 10,000) or `paste` text (one keyword per line, optional `<TAB>tags`).

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| POST | `{P}/keyword-imports/upload-url` | `imports:write` | `{ filename, content_type ('text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), bytes }` | `201 { upload_id, upload_url, method: 'PUT', required_headers, expires_at }` (15 minutes) | no | `413 payload_too_large` | 3 |
| POST | `{P}/keyword-imports` | `imports:write` | `{ source: 'upload' \| 'paste' \| 'api', upload_id?, paste?, rows?, column_mapping?, defaults?: { location_id, language_code, device, depth_profile, group_path, term_paths, priority } }` or multipart; Idempotency-Key required | `202 One<KeywordImport>` | no | `415 unsupported_media_type`, `422 upload_not_found` | 3 |
| GET | `{P}/keyword-imports` | `data:read` | `filter[status]?` | `Page<KeywordImport>` sorted `-created_at` | cursor | | 3 |
| GET | `{P}/keyword-imports/{import_id}` | `data:read` | none | `One<KeywordImport>` | no | | 3 |
| GET | `{P}/keyword-imports/{import_id}/rows` | `data:read` | `filter[outcome_in]?` (`new`, `duplicate`, `variant`, `conflict`, `invalid`), `filter[action]?` | `Page<ImportRow>` sorted by `row_no` | cursor | `409 invalid_state_transition` (before `preview_ready`) | 3 |
| PATCH | `{P}/keyword-imports/{import_id}` | `imports:write` | `{ column_mapping?, defaults?, row_actions?: Array<{ row_no, action: 'create' \| 'skip' \| 'merge' \| 'force_separate' }> }` | `202 One<KeywordImport>` (re-preview) | no | `409 invalid_state_transition` | 3 |
| POST | `{P}/keyword-imports/{import_id}/confirm` | `imports:write` | `{ duplicate_action: 'skip' \| 'merge_terms' }`; Idempotency-Key required | `202 One<KeywordImport>` status `writing` | no | `409 invalid_state_transition`, `422 quota_exceeded` (per-row reasons in `errors[]`, nothing written) | 3 |
| POST | `{P}/keyword-imports/{import_id}/cancel` | `imports:write` | none | `One<KeywordImport>` | no | `409 invalid_state_transition` (after `writing` started) | 3 |
| GET | `{P}/keyword-imports/{import_id}/report` | `data:read` | none | `{ download_url, expires_at }` signed R2 link valid 24 hours (CSV, one row per input row with outcome and reason) | no | `409 invalid_state_transition` | 3 |

```ts
interface KeywordImport {
  import_id: Uuid; source: 'upload' | 'paste' | 'api'; original_filename: string | null;
  status: 'uploaded' | 'parsing' | 'needs_mapping' | 'preview_ready' | 'writing' | 'completed' | 'completed_with_errors' | 'failed' | 'cancelled' | 'expired';
  column_mapping: Record<string, string>;          // file header -> field (doc 08 section 3.2)
  counts: { rows_total: number; new: number; duplicate: number; variant: number; conflict: number; invalid: number; created: number; skipped: number; merged: number };
  quota: { limit: number; used: number; would_use: number };
  created_by: UserRef; created_at: Iso; finished_at: Iso | null;
  operation: Operation;                            // kind 'keyword_import'
}
interface ImportRow { row_no: number; raw: Record<string, string>; normalized_text: string | null; device: string | null; location_id: number | null;
                      outcome: 'new' | 'duplicate' | 'variant' | 'conflict' | 'invalid'; reason_code: string | null; reason: string | null;
                      existing_tracked_keyword_id: Uuid | null; action: 'create' | 'skip' | 'merge' | 'force_separate' }
```

Previews expire after 7 days (`status = 'expired'`); the upload stays in R2 under the import retention.

**As built (step 5, imports).** Part A (reading the source, the preview, the rows, changes, cancel and the report) and part B (confirm and the write, after the list) are built. Differences from the table above:

- *Ways to supply rows.* The presigned `upload-url` route is not built. A CSV goes as `multipart/form-data` to `POST {P}/keyword-imports/upload` (parts `file` and `options`, the JSON of `ImportOptions`, up to 50 MiB, and a file over that is `413 payload_too_large`; the request may carry 1 MiB more for the multipart framing, for `POST` only; the 1 MB JSON limit stays for every other route and method). Paste text and `rows` go as JSON to `POST {P}/keyword-imports` with `source: 'paste'` or `'api'`; `source: 'upload'` is not accepted there. `column_mapping` with a paste is `422 not_applicable`, in a `PATCH` too. A file that is not CSV is `415 unsupported_media_type` (the type is `text/csv`, `application/csv`, `text/plain` or `application/vnd.ms-excel`, or no useful type and a `.csv` name). A bad `options` part is `422 validation_failed` at `options` (`not_json` when it is not JSON). Without object storage settings the import routes that take a source answer `503 storage_unavailable`, as when the bucket does not take the source; nothing is recorded then. The delimiter is the comma, semicolon or tab the header line uses most; a byte order mark is fine.
- *Flow.* The API stores the source at `imports/v1/{workspace_id}/{import_id}/source` (zstd compressed: a CSV file as it came, paste text and rows as JSON with a `kind`) and records the import as `uploaded` (`operation.status: 'queued'`). The worker reads it within seconds, in one transaction, into the preview rows. `parsing` is never committed: an `uploaded` import is the one being read. A new `column_mapping` or new `defaults` in a `PATCH` make the worker read the source again (`status: 'uploaded'`, quota null) and replace the rows; `row_actions` cannot be sent with either (`422 not_with_mapping` at `row_actions`) and apply only while the preview is `preview_ready` and not past `expires_at`; every other state is `409 invalid_state_transition`, as is a cancel after the preview is closed.
- *Needs mapping.* The worker sets `needs_mapping` with an `error_code` when the file has no column for the keyword (`keyword_column_missing`) or the defaults lack a vocabulary a mapped `tags` or `topic` column needs (`tags_vocabulary_missing`, `topic_vocabulary_missing`). A file it cannot read is `failed` with `not_utf8`, `not_csv`, `no_header`, `duplicate_headers`, `too_many_rows` (more than 10,000), `too_many_columns` (more than 100), `source_corrupt`, `source_unreadable` (the store failed for over an hour on an import that was never read; one that was read before waits for the store), `parse_failed` (the source raised an error on every try: it ends instead of holding up the others) or `project_gone`. The view gives `operation.error` with a text for each.
- *Rows.* A row with `device: 'both'` is two rows (`part` 1 and 2). `keyword` is the cleaned text, and for an invalid row what was typed. Reason codes of invalid rows: the keyword's own (`keyword_missing`, `keyword_invalid`, `keyword_too_long`, `search_operator_not_allowed`), `cell_too_long` (over 2,000 characters), `cell_invalid` (a NUL or a lone surrogate, which the database cannot keep; the stored text has them taken out), `location_unknown`, `language_invalid`, `device_invalid`, `priority_invalid`, `depth_profile_invalid`, `intent_invalid`, `funnel_stage_invalid`, `target_url_invalid`, `group_path_invalid`, `tags_invalid` (a tag over 100 characters, or more than 50 distinct tags in a row), `topic_invalid`. Duplicates carry `tracked` or `repeated_in_file`, variants `casing_differs`, conflicts `archived`. Allowed actions: `create` or `skip` for a new row or a variant; `skip` or `merge` for a tracked duplicate or an archived keyword; `skip` for a repeat in the file and an invalid row. `force_separate` is `422 force_separate_not_available`. Errors name `row_actions.<index>` (`row_unknown`, `row_repeated`) or `row_actions.<index>.action` (`action_not_allowed`, `force_separate_not_available`), all found at once, and nothing is changed when any is wrong.
- *Quota.* Present once the preview is ready: `used` is the workspace's active tracked keywords, `would_use` is `used` plus the parts whose action is `create` and the archived keywords (conflicts) whose action is `merge`, which a merge brings back.
- *Defaults.* `defaults.tags_vocabulary_id` and `defaults.topic_vocabulary_id` name the vocabularies the `tags` and `topic` columns create terms in (`source: 'import'`). Naming one needs `taxonomy:write` and a vocabulary of the workspace or the project (`vocabulary_unknown` at `defaults.<field>`); a member limited to some projects cannot name a workspace-wide one (`403 forbidden`). `defaults.group_path` is a path of at most 10 names (`group_path_invalid`); a location that is not active is `location_unknown`.
- *Report.* `GET {P}/keyword-imports/{import_id}/report` answers the CSV itself (`text/csv`, attachment), not a signed link, built from the rows: `row_no`, `part`, `keyword`, `location_id`, `language_code`, `device`, `outcome`, `reason_code`, `reason`, `action`, `result`, `tracked_keyword_id`, `write_error_code`. A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return is prefixed with `'`. It is `409 invalid_state_transition` while the import is `uploaded`, `parsing` or `needs_mapping`, for an import that failed while being read (its rows are dropped), and for one cancelled or expired before it had a preview. `links.result` is set exactly when the report is available.
- *Lists and links.* The list is newest first by `(created_at, id)` with a cursor tied to the status filter; rows page by `(row_no, part)` with a cursor tied to the filters. `operation.links` has `self`, `result` (the report, once there are rows) and `cancel` (while the import is open). Statuses read as operation statuses: `uploaded` and `parsing` are `queued`, `needs_mapping` and `preview_ready` are `waiting_for_input`, `writing` is `running`, `completed_with_errors` is `succeeded_with_errors`, `expired` is `failed` with `error.code: 'expired'`.
- *Audit.* `keyword_import.created`, `.updated` (with `changed: 'row_actions'` or `'source_settings'`), `.confirmed` (with `duplicate_action` and `planned_writes`), `.cancelled`. The worker writes no audit entries: the tracked keywords it makes carry `source` (`csv_import`, `bulk_paste` or `api`).

**Confirm and the write (part B).** `POST {P}/keyword-imports/{import_id}/confirm` takes `{ duplicate_action }` (required body; no Idempotency-Key is checked yet) and answers `202` with the import in `writing`. It is `409 invalid_state_transition` unless the preview is ready and not past `expires_at`. Under the workspace's quota lock it counts the keywords the import would add, the parts to create and the archived keywords to bring back by merging, and `422 quota_exceeded` (`limit`, `used`, `requested`) leaves everything as it was, a `merge_terms` in the same request included. `duplicate_action: 'merge_terms'` turns every tracked duplicate still at `skip` into `merge`; a repeat in the file stays skipped. The vocabularies the defaults name are checked again against the member who confirms (`403 forbidden` for a member limited to some projects when one is workspace-wide), as a `PATCH` of the mapping does. The worker (tick `keyword_import_writes`, every 5 seconds) takes the oldest `writing` import and writes at most 1,000 parts in one transaction, then records a `result` for each: `created` (with `tracked_keyword_id`; a deleted identity comes back with its stored settings), `skipped` (also when the project began tracking the identity since the preview, with its id), `merged`, or `failed` with a `write_error_code`: `quota_exceeded` (the batch no longer fits, or an archived keyword to bring back has no room), `tracked_keyword_gone` (the merge target was deleted), or the code of a field that no longer reads (for example `location_unknown` for a location deactivated since). A restart goes on with the parts that have no result. A part to create has its priority, depth profile, intent (stored as `manual`), funnel stage and target URL from its source row, and the project's default frequency. The groups (made along the path) and terms (tags as top-level terms of the tags vocabulary; the topic as a path, made along the way, but only one name in a flat vocabulary) of a row are added to the keyword it created or merged into; the extras of a repeat in the file go to the keyword of its first row. A term of a single-valued vocabulary is not added when the keyword holds another of that vocabulary. Terms are assigned with `assigned_by: 'import'` and made with `source: 'import'`; terms of a vocabulary deleted since the preview are left out. When no part is left, the import is `completed`, or `completed_with_errors` when any part failed, with `created`, `skipped` and `merged` counted, and `finished_at` set. An import that raises an error it would raise again (bad data, a broken constraint, a statement or privilege the database refuses) ends as `failed` with `write_failed`: what earlier batches wrote stays, and the report, which stays available for an import that failed while writing, shows it. A project deleted meanwhile ends it as `failed` with `project_gone`. Deadlocks and lost connections are not that: the batch is tried again on the next tick. Locks are taken in one order: the import row, the vocabularies (by id), the project's groups, target URLs (by host, then hash), the workspace's quota, and last the tracked keywords whose links change, in id order. The groups and terms of a batch are made before the quota is locked (the siblings of a parent are read once), so the quota lock, which every keyword writer of the workspace waits for, is held only for the writes and the links. A repeat in the file is filed under the keyword of its first row only while that keyword has not been deleted.

#### 3.6.4 Rank history, SERP snapshots, SERP features (Phase 4)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/rank-history` | `data:read` | `from`, `to` or `window` (default `last_90d`); `entity_ids?` (default own primary plus effective competitors, max 11); `include?` (`absolute`, `url`, `events`); `format?` (`points` default, `columns`) | `One<RankHistory>` (section 4.2) | no | `422 window_too_large` | 4 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/metrics` | `data:read` | `window?` | `One<{ average_rank, median_rank, best_rank, worst_rank, days_in_top_3, days_in_top_10, days_in_top_20, rank_volatility, mean_abs_daily_change, url_stability, unranked_checks: MetricValue }>` (doc 09 section 4) | no | | 5 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/serp-snapshots` | `data:read` | `from?`, `to?`, `filter[depth_requested]?`, `filter[has_ai_overview]?` | `Page<SerpSnapshotSummary>` sorted `-observed_at` | cursor | | 4 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/serp-current` | `data:read` | none | `One<{ serp_snapshot_id, observed_at, results: Array<{ organic_rank, absolute_rank, url: UrlRef, domain: DomainRef, title, snippet, entity: EntityRef \| null }> }>` top 20 from `seo.serp_current_results` | no | | 4 |
| GET | `{P}/serp-snapshots/{serp_snapshot_id}` | `data:read` | `observed_at?` (partition hint); `include?` (`titles`: reads titles and snippets from R2 through the Redis cache) | `One<SerpSnapshotDetail>` | no | `503 raw_unavailable` (titles only; compact facts still returned with `titles_source: 'unavailable'`) | 4 |
| GET | `{P}/serp-snapshots/{serp_snapshot_id}/raw` | `raw:read` | `observed_at?` | Raw provider JSON, decompressed, `Content-Type: application/json`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox` | no | `410 raw_expired` (past R2 retention) | 4 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/serp-features` | `data:read` | `from?`, `to?`, `filter[feature_type_in]?`; `limit_checks?` (default 30) | `One<{ checks: Array<{ observed_at, serp_snapshot_id, depth_requested, features: SerpFeature[] }>, presence: Array<{ feature_type, presence_rate: MetricValue, own_ownership_rate: MetricValue }> }>` | no | | 4 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/aio-history` | `data:read` | `from?`, `to?` | `{ data: Array<{ observed_at, serp_snapshot_id, device, location_id, ai_overview_state, own_cited, own_citation_position, competitors_cited: EntityRef[], source_count, organic_rank: RankCell, observation_id }> }` (doc 10 section 5) | no | | 4 |
| GET | `{P}/seo/rank-events` | `data:read` | `from?`, `to?` (timestamps allowed), `filter[event_type_in]?`, `filter[tracked_keyword_id]?`, `filter[entity_id]?`, `filter[group]?`, `filter[term]?` | `Page<RankEvent>` sorted `-occurred_at` | cursor | | 4 |
| POST | `{P}/seo/check-now` | `runs:trigger` | `{ tracked_keyword_ids: Uuid[] (1 to 100), depth?: 10 \| 20 \| 50 \| 100 }` (default: the keyword's daily depth); Idempotency-Key required | `202 One<Run>` (`trigger = 'manual'`, live mode, doc 21 section 11); `status = 'budget_blocked'` when a hard budget would be exceeded | no | `429 manual_run_limit`, `422 quota_exceeded` (`max_serp_checks_per_month`), `503 provider_paused` | 4 |

**As built (step 5, rank collection).** Rank state on a tracked keyword row and detail, the history, the snapshots, the features, the AI Overview history, the rank events, the raw route and check now are built (`backend/src/idraft/api/ranks/`, `api/keywords/rank_*.py`, `api/operations/runs.py`). Differences and decisions:

- `state` is always present: a keyword with no state row, or none checked yet, has `current.state = 'not_checked'`, `change.label = 'first_check'` and nulls; `failed` shows only when no check ever succeeded and checks failed. `current.state` is `ranked` or `beyond_depth` from the stored rank and `current_depth_requested`. `change` is derived from the stored ranks and depths (a change is read within the smaller depth of the two checks), and the filter `rank_change_label_in` repeats the rule in SQL. The labels are `numeric`, `new`, `lost`, `unchanged_beyond`, `consistent_beyond` and `first_check` (the web calls `new` and `lost` `entered` and `dropped`). Beyond-depth and unchecked rows sort last in both directions for `current_rank`, `best_rank` and `rank_change`.
- `include=competitors` still returns the keyword's competitor overrides; the competitors' ranks are `include=competitor_ranks`. `include=sparkline` is the last 30 checks of the own side, `features` the features of the last snapshot with `owned_by_project`, `aio` the URLs the last AI Overview cites. `date` (state as of a past date) and `cannibalization_class` are not built.
- The own side is one: a keyword's rank is the best organic rank among all entities with role `own`, and its events are attributed to the primary own entity (a project without one writes no rank events). `rank-history` computes `summary` inline from the window's rows, `422 window_too_large` past the limit. `serp-snapshots/{id}/raw` is `410 raw_expired` past retention and `503 raw_unavailable` when storage cannot be read; the definer function checks the workspace and the route checks the member's access to the snapshot's project.
- The depth profile `until_own_match_100` is refused on create and update (`422 validation_failed` with `depth_profile_not_available`): it needs `stop_crawl_on_match`, which the adapter does not send. A keyword that has it anyway is not planned.
- **Check now.** `POST {P}/seo/check-now` records a manual `seo_rank` run in status `planned` with the selector `{ tracked_keyword_ids, depth? }` and returns `202`. The worker plans it within a minute and sends it through DataForSEO's standard queue, the path a schedule uses (since 2026-11-03; the live endpoint answered a different SERP for the same query), so the answer comes in minutes. Each keyword's `state.check` (`idle`, `queued`, `processing`, `completed`, `inconclusive`, `failed`, with `requested_at`, `finished_at` and `reason`) tells where its check stands, whoever asked for it; a keyword with a check queued or under way is refused with `409 check_pending` and `tracked_keyword_ids` (a second paid request for the same reading). Without `depth` each keyword is checked at its daily depth, whatever the weekday. Every id must be a tracked keyword of the project that is active, on Google, with an offered profile and a keyword the provider takes (`422 validation_failed` with `keyword_unknown` at `tracked_keyword_ids` for any other). It counts as one of the project's 20 manual runs a day (`429 manual_run_limit`), and the month's manual checks of the workspace (tasks of runs that named their keywords or asked the live endpoint, plus the keywords of such runs not yet planned) may not pass `max_serp_checks_per_month` (`422 quota_exceeded` with `limit`, `used`, `requested` and `quota`). While the provider is paused the answer is `503 provider_paused` with `Retry-After`. The budget is checked when the run is planned, not in the request: a run a hard budget would be passed by becomes `status: 'budget_blocked'` afterwards, not in the `202`. A check now does not stand for the day's scheduled check. Not built: the `Idempotency-Key` requirement (as for the other asynchronous routes, review log F74) and `Retry-After` on the `202`.

```ts
interface SerpSnapshotSummary {
  serp_snapshot_id: BigId; observed_at: Iso; observed_date: Day; config_version: number; provider_code: string; provider_endpoint: string;
  se_domain: string | null; location_id: number; language_code: string; device: string; os: string | null;
  depth_requested: number; depth_returned: number; se_results_count: number | null; item_types: string[];
  has_ai_overview: boolean; ai_overview_state: 'absent' | 'present' | 'present_async_loaded' | 'present_not_loaded' | null;
  has_ai_mode_link: boolean | null; served_from_cache: boolean; cost_usd: Usd | null;
  own: RankCell;                                   // from seo.domain_rank_observations for the own entity
}
interface SerpSnapshotDetail extends SerpSnapshotSummary {
  organic: Array<{ organic_rank: number; absolute_rank: number; url: UrlRef; domain: DomainRef;
                   entity: EntityRef | null;       // resolved with the roles valid at observation time
                   title: string | null; snippet: string | null }>;
  titles_source: 'domain_rank_observations' | 'serp_current_results' | 'raw_cache' | 'unavailable';
  features: SerpFeature[];
  ai_overview_observation_id: BigId | null;
  provenance: { raw_payload_id: BigId; parser_version: number; canonicalizer_version: number; provider_task_id: string | null; collection_task_id: BigId | null };
}
interface SerpFeature { feature_type: string; ordinal: number; rank_absolute: number | null; source_urls: UrlRef[];
                        owned_by_project: boolean; owned_position: number | null; competitor_entity_ids: Uuid[]; payload: Record<string, unknown> | null }
interface RankEvent { rank_event_id: BigId; occurred_at: Iso; tracked_keyword_id: Uuid; keyword: string; entity: EntityRef;
                      event_type: string; from_rank: number | null; to_rank: number | null; from_url: UrlRef | null; to_url: UrlRef | null;
                      other_entity: EntityRef | null; serp_snapshot_id: BigId }
```

#### 3.6.5 SEO analytics (Phase 5)

All responses use `MetricValue` (section 2.6). Scope filters shared by every route in this table: `filter[group]`, `filter[term]`, `filter[device]`, `filter[location_id]`, `filter[intent_in]`, `filter[priority_lte]`, `entity_id?` (default own primary). Rollups come from `seo.daily_project_metrics`, `seo.daily_page_metrics` and `seo.cannibalization_flags`.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/seo/metrics/overview` | `data:read` | `date?` (default latest complete), `compare?`, scope filters | `One<{ tiles: Array<MetricValue \| MetricComparison> }>`; tile keys below | no | | 5 |
| GET | `{P}/seo/metrics/distribution` | `data:read` | `date?`, `compare?`, scope filters | `One<{ buckets: Array<{ bucket: '1' \| '2_3' \| '4_10' \| '11_20' \| '21_50' \| '51_100' \| 'beyond', value: MetricValue }>, depth_note: string }>` | no | | 5 |
| GET | `{P}/seo/metrics/visibility-series` | `data:read` | `window`, `granularity`, `variant` (`volume` default, `equal`), `entity_ids?` | `{ data: MetricSeries[] }` one per entity; `is_estimate: true` for `volume` | no | | 5 |
| GET | `{P}/seo/metrics/sov-series` | `data:read` | `window`, `granularity`, `view` (`total_market` default, `among_tracked`), `entity_ids?` | `{ data: MetricSeries[] }` plus an `other_domains` series for `total_market` (doc 09 section 7) | no | | 5 |
| GET | `{P}/seo/metrics/series` | `data:read` | `metric` (any SEO tile key), `window`, `granularity`, `entity_ids?` | `{ data: MetricSeries[] }` | no | | 5 |
| GET | `{P}/seo/metrics/breakdown` | `data:read` | `dimension` (`group`, `term`, `device`, `location`, `intent`), `metrics` (comma list of tile keys), `date?`, `compare?` | `{ data: Array<{ dimension: { type, id, label }, values: MetricValue[] }> }`; topic rows do not sum to the total (stated in `meta.notes`) | no | | 5 |
| GET | `{P}/seo/metrics/features` | `data:read` | `window`, `filter[feature_type_in]?`, `granularity?` | `{ data: Array<{ feature_type, presence_rate: MetricValue, ownership_rate: MetricValue, ownership_by_entity: MetricValue[], series?: MetricSeries }> }` (doc 10 section 4) | no | | 5 |
| GET | `{P}/seo/metrics/volatility` | `data:read` | `window` | `One<{ rank_volatility: MetricValue, url_stability: MetricValue, pixel_displacement: MetricValue, serp_volatility?: MetricValue }>`; `serp_volatility` (RBO, doc 17 section 10) from Phase 14 | no | | 5 |
| GET | `{P}/seo/competitors` | `data:read` | `date?`, `window?`, `compare?` | `{ data: Array<{ entity: EntityRef, average_rank, median_rank, top3, top10, visibility, sov: MetricValue, overtakes, overtaken_by: MetricValue, keywords_ranked: MetricValue }> }` | no | | 5 |
| GET | `{P}/seo/competitor-ranks` | `data:read` | `entity_ids?`, keyword filters as in 3.6.1, `sort?` (`gap`, `own_rank`, `-search_volume`) | `Page<{ tracked_keyword_id, keyword, search_volume, own: RankCell, competitors: Array<{ entity: EntityRef, cell: RankCell }> }>` | cursor | | 5 |
| GET | `{P}/seo/keyword-gap` | `data:read` | `competitor_id`, `segment?` (`only_competitor` default, `competitor_ahead`, `own_ahead`, `only_own`, `neither`), `competitor_rank_lte?` (default 10) | `Page<{ tracked_keyword_id, keyword, search_volume, own: RankCell, competitor: RankCell }>` plus `meta.segment_counts` | cursor | | 5 |
| GET | `{P}/seo/landing-pages` | `data:read` | `date?`, `window?`, `sort?` (`-visibility_contribution` default, `-keywords_ranking`, `average_rank`, `-search_volume`) | `Page<{ url: UrlRef, keywords_ranking, average_rank, top3, top10, search_volume, visibility_contribution, target_coverage: MetricValue }>` | cursor | | 5 |
| GET | `{P}/seo/landing-pages/{url_id}` | `data:read` | `window?` | `One<{ url: UrlRef, metrics: MetricValue[], keywords: Array<{ tracked_keyword_id, keyword, current: RankCell, is_target: boolean }>, rank_trend: MetricSeries }>` | no | | 5 |
| GET | `{P}/seo/cannibalization` | `data:read` | `filter[class_in]?` (default `likely_cannibalization,co_ranking`) | `Page<{ tracked_keyword_id, keyword, class, evidence: CannibalizationEvidence, computed_at, method_version }>` | cursor | | 5 |
| GET | `{P}/tracked-keywords/{tracked_keyword_id}/cannibalization` | `data:read` | none | `One<{ class, evidence: CannibalizationEvidence, hypotheses: string[] }>` (hypotheses labeled, doc 08 section 9.3) | no | | 5 |

SEO tile keys (`metric` values): `seo.keywords_tracked`, `seo.keywords_checked`, `seo.top3_count`, `seo.top10_count`, `seo.top20_count`, `seo.top100_count` (deep checks only), `seo.average_rank`, `seo.median_rank`, `seo.visibility_volume`, `seo.visibility_equal`, `seo.est_clicks`, `seo.share_of_voice`, `seo.improved_count`, `seo.declined_count`, `seo.new_ranking_count`, `seo.lost_ranking_count`, `seo.featured_snippet_ownership`, `seo.aio_presence_rate`, `seo.aio_citation_rate`, `seo.cannibalization_count`, `seo.capped_average_rank` (exports only, doc 09 section 3).

```ts
interface CannibalizationEvidence {
  window_checks: number; distinct_owned_urls: number; url_switch_rate: number; co_ranking_rate: number;
  primary_url: UrlRef; median_rank_primary: number | null; median_rank_other: number | null;
  urls: Array<{ url: UrlRef; checks_ranking: number; median_rank: number | null; first_seen: Iso; last_seen: Iso }>;
}
```

### 3.7 AI (Phases 6 to 9, source intelligence 13, claims 15)

#### 3.7.1 Prompts and versions (Phase 6)

A prompt's text is immutable per version (doc 11 section 2). `PATCH` changes metadata only; new text goes through the versions endpoint. Metadata changes are audit-logged but create no version.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/prompts` | `data:read` | `filter[q]`, `filter[panel]`, `filter[term]`, `filter[intent_in]`, `filter[funnel_stage_in]`, `filter[prompt_type_in]`, `filter[is_branded]`, `filter[importance_lte]`, `filter[is_active]` (default `true`), `filter[language_code]`, `filter[country_iso]`, `filter[source_in]`, `filter[has_keyword_links]`; `sort` (`text`, `importance`, `created_at`, `updated_at`); `include?` (`terms`, `panels`, `links`) | `Page<Prompt>` | cursor | | 6 |
| POST | `{P}/prompts` | `prompts:write` | `PromptCreate` | `201 One<Prompt>`; `meta.lint: LintWarning[]` | no | `409 duplicate` (same normalized text, language, country), `422 quota_exceeded`, `422 prompt_too_long` (per enabled engine, doc 11 section 4), `422 panel_locked` | 6 |
| POST | `{P}/prompts/bulk-create` | `prompts:write` | `{ items: PromptCreate[] (max 1,000), on_duplicate: 'skip' \| 'error' }`; Idempotency-Key required | `{ data: { created: Uuid[], skipped, rejected: Array<{ index, code, message }> }, meta: { lint_summary } }` | no | `422 quota_exceeded` | 6 |
| POST | `{P}/prompts/bulk-update` | `prompts:write` | `{ ids?, filter?, set: { intent?, funnel_stage?, prompt_type?, importance?, expected_frequency?, persona_term_id?, is_branded? } }` | `{ data: { matched, updated } }` | no | | 6 |
| POST | `{P}/prompts/bulk-archive` | `prompts:write` | `{ ids?, filter?, archive: boolean }` (`is_active`) | `{ data: { matched, updated } }`; archiving a core panel member requires `panels:core:modify` | no | `422 panel_locked` | 6 |
| POST | `{P}/prompts/lint` | `data:read` | `{ text, context_preamble?, language_code, engine_codes? }` | `{ data: { is_branded: boolean, matched_aliases: Array<{ entity: EntityRef, alias }>, warnings: LintWarning[] } }` (no persistence) | no | | 6 |
| POST | `{P}/prompts/from-keywords/preview` | `data:read` | `{ tracked_keyword_ids: Uuid[] (max 200), templates?: Array<'recommendation' \| 'comparison' \| 'how_to' \| 'procurement'>, allow_competitor_names?: boolean }` | `{ data: Array<{ tracked_keyword_id, suggestions: Array<{ text, template, prompt_type, near_duplicate_of: Uuid \| null }> }> }` (template generation, doc 11 section 5.3 step 1; no persistence) | no | | 6 |
| GET | `{P}/prompts/{prompt_id}` | `data:read` | none | `One<PromptDetail>` | no | | 6 |
| PATCH | `{P}/prompts/{prompt_id}` | `prompts:write` | `{ intent?, funnel_stage?, prompt_type?, importance?, expected_frequency?, persona_term_id?, is_branded?, is_active?, language_code?, country_iso? }` | `One<Prompt>` | no | `422 immutable_field` (`text`, use versions), `412 precondition_failed` | 6 |
| DELETE | `{P}/prompts/{prompt_id}` | `prompts:write` | none | `204` soft delete; open panel memberships closed with `valid_to = now()` | no | `422 panel_locked` | 6 |
| GET | `{P}/prompts/{prompt_id}/versions` | `data:read` | none | `{ data: PromptVersion[] }` newest first | no | | 6 |
| POST | `{P}/prompts/{prompt_id}/versions` | `prompts:write` (locked core member: `panels:core:modify` unless `change_kind = 'typo'`) | `{ text, context_preamble?, change_kind: 'wording' \| 'typo' \| 'context', change_reason? }`; `If-Match` required | `201 One<PromptVersion>`; `current_version_id` re-pointed; `meta.warnings: ['series_break']` for core members | no | `409 duplicate` (same `text_hash`: use restore), `422 reason_required`, `412 precondition_failed` | 6 |
| POST | `{P}/prompts/{prompt_id}/versions/{version_id}/restore` | same as above | `{ change_reason }`; `If-Match` required | `One<Prompt>` with `current_version_id = version_id` (no new row and no `change_kind`: a restore re-points the version and writes an audit entry, doc 11 section 2 rule 3, decided 2026-11-12) | no | `409 invalid_state_transition` (already current) | 6 |
| GET | `{P}/prompts/{prompt_id}/timeline` | `data:read` | `from?`, `to?` | `One<{ versions: PromptVersion[], panel_memberships: PanelMembership[], model_changes: Array<{ engine_code, model_reported, first_seen_at }>, version_boundaries: VersionBoundary[] }>` | no | | 6 |

```ts
interface PromptCreate {
  text: string; context_preamble?: string | null; language_code: string; country_iso?: string | null;
  intent?: Intent; funnel_stage?: FunnelStage;
  prompt_type?: 'question' | 'comparison' | 'recommendation' | 'how_to' | 'definition' | 'local' | 'transactional' | 'other';
  importance?: 1 | 2 | 3 | 4 | 5; expected_frequency?: 'daily' | 'weekly' | 'monthly';
  persona_term_id?: Uuid | null; term_ids?: Uuid[]; panel_ids?: Uuid[]; panel_reason?: string;
  is_branded?: boolean;                              // override; default computed from own-brand aliases
  keyword_ids?: Uuid[];                              // creates keyword_prompt_links, link_type 'manual' or 'exact_match'
  generated_from?: { tracked_keyword_id: Uuid; template: string };   // link_type 'generated', creation_method 'template'
}
interface Prompt {
  prompt_id: Uuid; current_version: PromptVersion; language_code: string; country_iso: string | null;
  intent: Intent; funnel_stage: FunnelStage; is_branded: boolean; is_branded_source: 'computed' | 'override';
  prompt_type: string; importance: number; expected_frequency: 'daily' | 'weekly' | 'monthly';
  source: string; creation_method: 'human' | 'template' | 'llm_generated' | 'imported'; persona_term_id: Uuid | null;
  is_active: boolean; created_by: UserRef | null; created_at: Iso; updated_at: Iso;
  terms?: Array<{ term_id: Uuid; vocabulary_kind: string; name: string; path: string }>;
  panels?: Array<{ panel_id: Uuid; name: string; panel_type: string; since: Iso }>;
  links?: Array<{ link_id: Uuid; keyword_id: Uuid; text: string; link_type: string; status: string; is_primary: boolean }>;
}
interface PromptVersion { prompt_version_id: Uuid; version_no: number; text: string; context_preamble: string | null; text_hash: string;
                          change_kind: 'initial' | 'wording' | 'typo' | 'context'; change_reason: string | null;
                          created_by: UserRef | null; created_at: Iso; is_current: boolean }
interface LintWarning { rule: 'contains_brand_alias' | 'contains_competitor_alias' | 'leading_wording' | 'multiple_questions' | 'word_count' | 'engine_limit'
                              | 'language_mismatch' | 'persona_in_question' | 'missing_decision_context';
                        severity: 'info' | 'warning' | 'error'; message: string; span?: { start: number; end: number } }
```

**As built (step 8, slice 1, plan A).** Built: `GET/POST {P}/prompts`, `POST {P}/prompts/bulk-create`, `POST {P}/prompts/lint`, `GET/PATCH/DELETE {P}/prompts/{prompt_id}` (plan `docs/superpowers/plans/2026-11-11-ai-prompts-a-data-and-prompts-api.md`). A prompt's text is trimmed and composed (NFC); its identity is that text's sha256 with its language and country, so the same text twice in a project is `409 duplicate` with `existing_id`, archived prompts included (bring one back with `PATCH is_active: true`). A decomposed spelling ("e" plus a combining accent) is the same prompt as the composed one. Case and inner spacing count: "Best CRM?" and "best crm?" are two prompts. Prompt writers of a workspace take turns, so two identical prompts added at once make one `201` and one `409`, and two writers taking the last places of the quota fit only one. `country_iso` is required and must be the country of a location of every enabled engine of the project (`422 validation_failed` with `location_not_supported`); with no engine enabled there is nothing to check, and a prompt brought back from the archive is not checked again. Text over 2,000 characters is `422 prompt_too_long`, in a bulk request too (the whole request is refused, not one item); a prompt between 701 and 2,000 characters is saved and AI Mode skips it. `is_branded` is computed from the project's own aliases when a prompt is saved; `PATCH` may set it; there is no `is_branded_source`. `422 too_many_matches` when the aliases match a text too many times. `DELETE` archives (`is_active = false`, `204`, and `204` again on an archived prompt); history stays. The active prompt quota is `core.workspace_quotas.max_active_prompts`, 150 by default for now (the base plan of 2026-11-11), counted across the workspace; `422 quota_exceeded` carries `limit`, `used` and `requested`. `bulk-create` (`prompts:write`) takes up to 1,000 items and always answers `200`. It rejects items one by one (`location_not_supported`, `term_unknown`, `single_valued_vocabulary`, `duplicate_in_request` for a repeat of an earlier item, spelled either way, and `duplicate` with `on_duplicate: error`), lists `skipped` duplicates with `existing_id`, and writes the rest together or not at all: past the quota nothing is written, and only the items that would be written count against it. `lint` (`data:read`, nothing stored) takes `{ texts: string[] (1 to 1,000), engine_codes? (default: all three) }` and returns `{ data: PromptLint[], quota: { limit, used } }`, one result per text, with the text as it would be saved, `is_branded`, `matched_aliases` (each own name found once) and `warnings` of two rules: `contains_brand_alias` (a warning, one per own entity named, with its span in UTF-16 code units) and `engine_limit` (per engine: a warning when the engine skips the prompt, an error when it is over 2,000 characters and cannot be saved; such a text is linted, not refused). `language_code` is not taken. The list sorts newest first and filters by `q`, `term` (the term or one under it), `intent_in`, `country_iso`, `language_code` and `is_active`; a cursor is bound to its filters. Not built in slice 1: the `Idempotency-Key` header (a repeated `bulk-create` skips what it added), panels (`panel_ids`, `panel_reason`, `filter[panel]`, `panel_locked`), keyword links (`keyword_ids`, `generated_from`, `filter[has_keyword_links]`, `from-keywords/preview`), personas and context preambles, `expected_frequency` (the base plan runs every prompt twice a week), `sort` and `include`, `meta.lint` on create, `bulk-update`, versions, restore and timeline. `PATCH` refuses `text`, `language_code` and `country_iso` (`422 validation_failed` with `immutable_field`) and takes no `If-Match`. Audit actions: `prompt.created`, `prompt.updated`, `prompt.archived`.

**Decided 2026-11-12 (owner).** A version restore is not a `change_kind`: `change_kind` is `initial`, `wording`, `typo` or `context`, and a restore re-points `current_version_id` and writes an audit entry. `prompt_type` comes from a server rule at create (` vs ` or `versus` gives `comparison`, `how to` gives `how_to`, a leading interrogative gives `question`; no LLM) and a person may override it in the Add dialog and through `PATCH`; `GET {P}/prompts` gains `filter[prompt_type_in]` (backend item B16).

**As built (AI prompts plan D2, 2026-11-12): bulk archive.** `POST {P}/prompts/bulk-archive` (`prompts:write`) takes `{ ids: uuid[] (1 to 1,000, a repeat counts once), archive: boolean }` and answers `200 { data: { matched, updated } }`. `matched` is the project's live prompts among `ids` (an id of another project, deleted or unknown is not matched and is no error); `updated` is those whose state changed, so archiving an archived prompt is matched and not updated. It archives as `DELETE` does and brings back as `PATCH is_active: true` does: answers, versions and terms stay, no new version is made, and the country is not checked against the engines again. Bringing back counts against `max_active_prompts` across the workspace, archived projects included, all or none (`422 quota_exceeded` with `limit`, `used` and `requested`), under the workspace's prompt write lock, so two requests cannot both take the last places. It is one transaction: no partial failure. `404` for a deleted project. Audit: one `prompt.bulk_changed` on the project (`is_active`, `matched`, `changed`), written even when nothing changed, and one `prompt.archived` (archive) or `prompt.updated` (bring back) per prompt changed, with `before` and `after` `is_active` and `bulk: true`. `filter` is not built (the Prompts tab holds the ids), and `panel_locked` waits for panels.

**As built (AI visibility WP-13, 2026-11-13): prompts lane.** The notes above stay true where this one does not change them; the contract is `docs/ai-visibility/contracts/c1-prompts.md` and its change log (plan `docs/superpowers/plans/2026-11-13-ai-wp-13-prompts-lane.md`). `lint` also takes `{ items: [{ text, language_code, country_iso }] (1 to 1,000), engine_codes? }` and, on `texts`, `language_code`; both shapes are `data:read` and store nothing. With `items`, each result adds `tracked` (`{ prompt_id, is_active }`, the project's prompt with that identity, archived ones too) or else `near_duplicate_of` (`{ prompt_id, text }`, differing only in case and spacing), `quota.would_create` counts the items saving would create (not tracked, not a repeat of an earlier item, not too long to save; a near duplicate counts), and `estimate` is added. Every result carries `suggested_prompt_type`. Five rules join `contains_brand_alias` and `engine_limit`: `contains_competitor_alias`, `leading_wording`, `multiple_questions`, `word_count` (5 to 60 words; the `length` of the interface above is named `word_count`) and `language_mismatch` (a heuristic with no new dependency: a script check, and function words for `en`, `de`, `fr`, `es`, `it`, `pt` and `nl` only; texts under 4 words and unknown languages are not checked).

`prompt_type` left out of `PromptCreate` (or sent as `null`, which means absent) takes the server rule and `prompt_type_source` is `rule`; sent, it is kept and the source is `person`, and so is a `PATCH` that sets it (a `PATCH` with `null` is `422`). The rule is case folded and the first match wins: a word-bounded `vs`, `vs.` or `versus` is `comparison`; `how to` anywhere is `how_to`; a leading interrogative or a text ending in `?` (or its fullwidth or Arabic form) is `question`; anything else is `other`. There is no `recommendation` branch and no LLM, and each `bulk-create` item takes the rule on its own. `is_branded` sent at create is kept and `is_branded_source` is `override`; left out, the own aliases give it and the source is `computed`. A `PATCH` that sends `is_branded` always marks `override`, also for the value the aliases give, so a web edit dialog should send it only when the person touches the switch; `bulk-update` marks the source for the matched rows whose value or source differs. `source` (`manual`, `csv_import`, `seo_keyword`, `paa`, `gsc_query`; default `manual`), `creation_method` (`human`, `template`, `imported`; default `human`, `template` with `generated_from`) and `generated_from` (`{ tracked_keyword_id, template }`; the keyword must be a live tracked keyword of the project, else `422` with `tracked_keyword_unknown`, and in `bulk-create` only that item is rejected) are taken at create; `generated_from` has no column and is kept in the `prompt.created` audit entry.

The `estimate` of `lint` with `items` has one entry for each of `engine_codes` or, left out, each engine the project has on: `prompts_fit`, `answers_per_month` (`prompts_fit` x 2 x 52 / 12, rounded down: 1 prompt gives 8, 3 prompts give 26), `monthly_cost_usd` (the engine's `monthly_cost`, to the cent, so `"0.01"` for one prompt), and `run_now_answers` and `run_now_cost_usd` (one run now, not rounded); `total_monthly_cost_usd` is the sum of the per-engine costs already rounded to the cent. Money is a decimal string, and null where the price book has no price (never zero). The C1 example (9 answers, `"0.010800"`) was corrected to this. The `52 // 12` constant in the estimate duplicates the weeks per year that `domain/ai_engines.py` keeps private; a test ties the two. `GET {P}/ai/limits` (`data:read`, writes nothing) answers `prompts` (`{ limit, used }`: the active prompts of the whole workspace, archived projects included), `ai_observations_month` (`{ limit, used }`: this UTC month's AI answers of the workspace, planned runs included, counted as Run now counts them) and `manual_runs_today` (`{ used, limit }`: the project's manual runs since UTC midnight). The quota and `prompt_count` below both count the prompts of archived projects.

The list takes `filter[prompt_type_in]`, `filter[funnel_stage_in]` and `filter[importance_in]` (1 to 5) as comma lists (any value matches, the filters combine with `and`), `filter[is_branded]` (left out lists both: a list is not a rate), `filter[is_active]=any` (archived and active together) and `sort` (`text`, `importance`, `created_at`, `updated_at`, `-` first for descending; left out, newest first), then by prompt id the same way. `filter[importance_lte]` is not built. The cursor of a sorted list holds `[value, id]`, except for `text`, where it holds `[id]` and the next page reads that prompt's text in the same statement; it is bound to the sort and every filter in use (`400 invalid_cursor` otherwise), and an unknown anchor in a text sort cursor answers an empty page (`200`, `has_more` false). The page stays one statement. `bulk-update` (`prompts:write`) takes exactly one of `ids` (1 to 1,000) and `filter` (the list's filters without the brackets), a `set` of `intent`, `funnel_stage`, `prompt_type`, `importance` and `is_branded` (at least one member, none null; `expected_frequency` and `persona_term_id` are not taken), and `add_term_ids` and `remove_term_ids` (up to 20 each), and answers `{ data: { matched, updated } }`: one transaction, one `prompt.bulk_changed` entry and one `prompt.updated` per changed prompt. `bulk-archive` takes the same two selections. A selection by `filter` takes at most 1,000 prompts (`422 too_many_subjects` with `limit`), and bringing prompts back past the quota is all or none.

`GET` and `PATCH {P}/prompts/{prompt_id}` answer an `ETag`: the quoted first 32 hex characters of a SHA-256 over the prompt's metadata and terms snapshot, its current version id and the two source fields. It is a content hash, so a change followed by its revert restores the tag. `PATCH` takes `If-Match`, a comma list of ETags or `*` (weak validators are accepted; only the first `If-Match` header line is read, and a value over 128 characters is `422`). When none matches, the answer is `412 precondition_failed` and nothing changes; a missing prompt is `404` and a viewer is refused before the header is read. Without `If-Match`, `PATCH` works as before.

#### 3.7.2 Panels and memberships (Phase 6, sizing Phase 9)

One core panel per project is created with the project and is locked by default. Membership is history (`valid_from`, `valid_to`); window metrics use membership at observation time (doc 16 section 1 rule 8).

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/panels` | `data:read` | `filter[panel_type]?` | `Page<Panel>` | offset | | 6 |
| POST | `{P}/panels` | `prompts:write` | `{ panel_type: 'discovery' \| 'experiment' \| 'custom', name }` | `201 One<Panel>` | no | `409 duplicate`, `422 core_panel_exists` | 6 |
| PATCH | `{P}/panels/{panel_id}` | `prompts:write`; `is_locked` change: `panels:core:modify` | `{ name?, is_locked? }` | `One<Panel>` | no | | 6 |
| DELETE | `{P}/panels/{panel_id}` | `prompts:write` | none | `204` (memberships closed, history kept); core panel cannot be deleted | no | `409 invalid_state_transition` | 6 |
| GET | `{P}/panels/{panel_id}/memberships` | `data:read` | `at?` (timestamp; default now), `include_history?` (all intervals), `filter[prompt_id]?` | `Page<PanelMembership>` | cursor | | 6 |
| POST | `{P}/panels/{panel_id}/memberships` | `prompts:write`; locked panel: `panels:core:modify` | `{ prompt_ids: Uuid[] (max 2,000), reason? }` (reason required for locked panels); `If-Match` required | `{ data: { added, already_member }, meta: { churn_90d: number, churn_warning: boolean } }` (warning above 10% in 90 days, doc 11 section 3) | no | `422 panel_locked`, `422 reason_required`, `422 core_panel_size_limit` (1,500) | 6 |
| POST | `{P}/panels/{panel_id}/memberships/remove` | same as above | `{ prompt_ids, reason? }`; `If-Match` required | `{ data: { removed }, meta: { churn_90d, churn_warning } }` | no | same | 6 |
| GET | `{P}/panels/{panel_id}/sizing` | `data:read` | `engine_code`, `metric?` (`ai.mention_rate` default) | `One<{ prompts: number, measured_flip_rate: MetricValue, detectable_change_weekly: number \| null, method: string, recommendation: string }>` (doc 17 section 7.2) | no | | 9 |
| GET | `{P}/panels/{panel_id}/promotion-candidates` | `data:read` | discovery panels only | `{ data: Array<{ prompt: Prompt, observations_per_engine: Record<string, number>, informative_rate: MetricValue, max_similarity_to_core: number }> }` (doc 11 section 3.1) | no | `422 not_a_discovery_panel` | 9 |

```ts
interface Panel { panel_id: Uuid; panel_type: 'core' | 'discovery' | 'experiment' | 'custom'; name: string; is_locked: boolean;
                  member_count: number; created_at: Iso }
interface PanelMembership { panel_id: Uuid; prompt_id: Uuid; prompt_text: string; valid_from: Iso; valid_to: Iso | null;
                            added_by: UserRef | null; reason: string | null }
```

#### 3.7.3 Prompt candidates inbox (Phase 11)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/prompt-candidates` | `data:read` | `filter[status]` (default `new`), `filter[source_in]`, `filter[language_code]`, `filter[has_near_duplicate]`; `sort` (`-gsc_impressions_28d`, `-ai_demand_estimate`, `-created_at`) | `Page<PromptCandidate>` | cursor | | 11 |
| PATCH | `{P}/prompt-candidates/{candidate_id}` | `prompts:write` | `{ text?, suggested_terms?, suggested_intent?, linked_keyword_ids? }` | `One<PromptCandidate>` | no | `409 invalid_state_transition` | 11 |
| POST | `{P}/prompt-candidates/decide` | `prompts:write`; `add` to a locked core panel: `panels:core:modify` | `{ ids: Uuid[] (max 500), action: 'accept' \| 'reject' \| 'snooze' \| 'add', panel_id?: Uuid (default discovery panel), snooze_days?: number (default 30), reason? }` | `{ data: { updated, prompts_created: Uuid[], rejected: Array<{ id, code }> } }` | no | `422 quota_exceeded`, `422 panel_locked` | 11 |
| POST | `{P}/prompt-candidates/generate` | `prompts:write` | `{ tracked_keyword_ids?: Uuid[], keyword_candidate_ids?: Uuid[], methods: Array<'template' \| 'llm'>, max_per_keyword?: number (1 to 5), persona_term_id? }`; Idempotency-Key required | `202 One<Job>` (`operation.kind = 'prompt_generation'`); LLM variants are budgeted and cost-metered | no | `422 budget_exceeded` | 11 |
| POST | `{P}/prompt-candidates/uploads` | `imports:write` | multipart `file` (CSV of questions, max 5 MB) plus `options` `{ language_code, country_iso?, source: 'faq' \| 'support_ticket' }` | `202 One<Job>`; the file is deleted after 30 days (doc 11 section 5.1) | no | `413 payload_too_large` | 11 |

```ts
interface PromptCandidate { candidate_id: Uuid; text: string; language_code: string; country_iso: string | null; source: string;
                            source_ref: Record<string, unknown>; generation: Record<string, unknown> | null;
                            suggested_terms: Uuid[]; suggested_intent: string | null; linked_keyword_ids: Uuid[];
                            ai_demand_estimate: MetricValue | null;    // is_estimate true, labeled modeled
                            gsc_impressions_28d: number | null; near_duplicate_of: Uuid | null;
                            status: 'new' | 'accepted' | 'rejected' | 'snoozed' | 'added'; decided_by: UserRef | null; decided_at: Iso | null; created_at: Iso }
interface Job { job_id: Uuid; operation: Operation; created_by: Actor; created_at: Iso }   // generic async job record (section 8 item 7)
```

#### 3.7.4 Engines per project (Phase 6)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/engines` | `data:read` | none | `{ data: ProjectEngine[] }` | no | | 6 |
| PUT | `{P}/engines/{engine_code}` | `projects:write` | `{ location_ids: number[], replicates: number (1 to 5 in UI, schema 1 to 20), provider_code, provider_params?: object, is_enabled: boolean }` | `One<ProjectEngine>`; a change of `provider_code` or `provider_params` is recorded as a version boundary (doc 05 section 4) | no | `422 location_not_supported` (not in `core.provider_location_map` for the workload), `422 engine_inactive` | 6 |
| DELETE | `{P}/engines/{engine_code}` | `projects:write` | none | `204`; observations stay | no | | 6 |

```ts
interface ProjectEngine { engine: Engine; location_ids: number[]; replicates: number; provider_code: string;
                          provider_params: Record<string, unknown>; is_enabled: boolean;
                          estimated_monthly_cost_usd: Usd }   // price-book estimate for the current panel sizes
```

**As built (step 8, slice 1, plan A).** `GET {P}/engines` (`data:read`) lists the three slice 1 engines (`chatgpt_web`, `gemini_web`, `google_ai_mode`), configured or not, each with `is_configured`, `active_prompts` (active prompts within the engine's length limit) and `estimated_monthly_cost_usd`: active prompts x runs a week x 52 / 12 x the price book's standard task price, as if the engine were on, null when the book has no price (150 prompts on all three engines is about $4.68 a month). `PUT {P}/engines/{engine_code}` (`projects:write`) takes `{ location_ids (1 to 50), is_enabled }` only: the provider is `dataforseo`, `replicates` is 1 and `provider_params` is not taken. `location_ids` must be active countries (`422 validation_failed` with `location_not_supported`); the AI providers' own location lists are not synced yet, so a country one of them does not serve fails at collection. Turning an engine on makes the project's two weekly `ai_prompt` schedules (Monday and Thursday, 01:00 project time, 8 hours, standard queue, every active prompt) when the project has no `ai_prompt` schedule at all; one a person paused, changed or deleted counts, so nothing is made twice. The cron cadence has no rule yet, so twice a week is two weekly schedules, and the schedule routes (section 3.11) hold `ai_prompt` to the same shape: weekly only (`422 cadence_not_supported`), the standard queue and the selector `{ all: true }`, and at most two live schedules per project, paused ones included (`422 too_many_schedules`). Turning an engine off keeps its settings and the schedules. `DELETE` removes the settings (`404` when there are none); answers and schedules stay. `engine_inactive` is not raised. Audit actions: `project_engine.updated` and `project_engine.deleted`, on the project.

**As built (AI visibility WP-31, 2026-11-14): engine device.** The note above stays true where this one does not change it; the contract is `docs/ai-visibility/contracts/wp-31-engines-device.md` and its change log (plan `docs/superpowers/plans/2026-11-14-ai-wp-31-settings.md`). Only Google AI Mode takes a device. `ProjectEngine` gains `provider_params: { device: 'desktop' | 'mobile' | null }`, on `GET {P}/engines` and on the answer of `PUT`: `null` for ChatGPT and Gemini, and `desktop` for Google AI Mode while it is unconfigured or its row holds no valid device. `PUT {P}/engines/{engine_code}` (`projects:write`) takes an optional `provider_params: { device }` besides `location_ids` and `is_enabled`; it is the one member of `provider_params` that is taken (the free `object` of the table above is not), and an unknown member is refused like any unknown body member. Leaving `provider_params` out keeps the saved device, so saving countries or turning the engine on or off never resets it; sending one changes it, also while the engine is off. A device for ChatGPT or Gemini is `422 validation_failed` with the error `device_not_supported` at `provider_params.device`; any other value, `null` included, is `422` at the same path. The device is part of the audit entry `project_engine.updated` (`before`, `after`, key `device`) for Google AI Mode only. The AI Mode request of the collector sends the saved device (`desktop` with os `windows`, as before; `mobile` with os `android`, which is not yet verified against the live provider), read once per batch by the task's workspace, project and engine; the desktop request is byte identical to the one sent before, so `ADAPTER_VERSION` stays 1. The device applies to tasks not yet posted: answers already collected keep the device they were collected on, so a series of AI Mode answers mixes devices after a change. Migration `0023_ai_project_engine_provider_params_grant` grants `UPDATE (provider_params)` on `ai.project_engines` to `app_api` and nothing else: the column exists since migration 0018, but the role could update only `location_ids` and `is_enabled`; no table-level grant, no other column or role, no data change, row-level security untouched. A database that already ran 0022 needs `alembic upgrade head`. No route is added and no access line changes.

#### 3.7.5 AI collection triggers (Phase 7)

AI runs are `ops.collection_runs` rows with workload `ai_prompt` or `ai_mode_keyword`; they are listed and cancelled through the run endpoints in section 3.11.4.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| POST | `{P}/prompts/{prompt_id}/run-now` | `runs:trigger` | `{ engine_codes: string[], location_ids?: number[], replicates?: 1 \| 2 \| 3 }`; Idempotency-Key required | `202 One<Run>` (`trigger = 'manual'`, live endpoints, up to 120 s per engine) | no | `422 engine_not_enabled`, `429 manual_run_limit`, `422 quota_exceeded` (`max_ai_observations_per_month`) | 7 |
| GET | `{P}/runs/{run_id}/ai-coverage` | `data:read` | none | `One<{ by_engine: Array<{ engine_code, planned, observed, valid, invalid_by_status: Record<'partial' \| 'empty' \| 'refused' \| 'error', number>, valid_rate: MetricValue }>, missing: Array<{ prompt_id, engine_code, location_id, replicate_index, task_status }> }>` | no | `422 not_an_ai_run` | 7 |

**As built (step 8, slice 1, plan B).** `POST {P}/prompts/{prompt_id}/run-now` takes `{ engine_codes: EngineCode[] }` (one to three; a repeat is dropped) and answers `202 One<Run>` with a `planned` run of workload `ai_prompt`, selector `{ prompt_ids: [id], engine_codes }`, `trigger = 'manual'`. The worker plans it within a minute through the provider's **standard queue**, not live endpoints (spec section 4.3: a third of the price, and no request held for up to 120 s), so answers arrive in minutes. Run now refuses what the planner would skip, by the planner's own rules (`collectors/ai_prompt.select_subjects`), so a run is never planned with nothing in it. In the order checked: `503 provider_paused`; `404` for a prompt that is archived, deleted, of another project or of a deleted project; then `422 validation_failed` with one field error on `engine_codes` per engine that would get no task, its `code` one of `engine_not_enabled` (the project has not turned the engine on), `location_not_enabled` (the engine has no location in the prompt's country), `prompt_too_long` (over the engine's limit, 700 characters for AI Mode) or, once for the whole request, `price_unavailable` (the price book has no price for these endpoints today); then `409 check_pending` with `engine_codes` for an engine on which the prompt's current version has a task that is not yet read (`pending`, `submit_unknown`, `submitted`, `ready` or `fetched`) or which a `planned` run naming the prompt asks for; then `429 manual_run_limit` after 20 manual runs of the project in a UTC day, shared with every other manual run of the project; then `422 quota_exceeded` with `quota: 'max_ai_observations_per_month'`. The quota counts answers, one per task: every `ai_prompt` task of the workspace created this month (UTC) that is not cancelled or `skipped_cached`, plus what planned runs still ask for (prompts times engines), plus the tasks this run will make (an engine with two locations in the prompt's country makes two). A budget used up makes the run `budget_blocked` when the planner reaches it, with nothing sent. Not built: the `Idempotency-Key` header (the manual run lock and the pending check stop a second paid request for the same answer), `location_ids` and `replicates` in the body (every engine location in the prompt's country, one replicate), and `GET {P}/runs/{run_id}/ai-coverage`. Audit action: `collection_run.requested` with `workload: 'ai_prompt'`, `prompt_id`, `engine_codes` and `queue: 'standard'`.

**As built (AI prompts plan D2, 2026-11-12): bulk run.** `POST {P}/ai/runs` (`runs:trigger`, tag `ai`) takes `{ prompt_ids: uuid[] (1 to 150, a repeat is dropped), engine_codes?: EngineCode[] (1 to 3) }` and answers `202 { data: Run, meta: { prompts, answers, estimated_cost_usd, skipped: [{ prompt_id, engine_code, reason }], manual_runs_today: { used, limit } } }`. It makes ONE `planned` manual run of workload `ai_prompt` with the selector `{ prompt_ids, engine_codes }` (the prompts that have something left to ask, and the engines asked), planned by the worker within a minute through the standard queue like Run now. It is one of the project's 20 manual runs a day (`manual_runs_today` counts it), and each of its tasks is one of the month's AI answers; `meta.prompts` and `meta.answers` count what is asked, `meta.estimated_cost_usd` is the price book's estimate (150 prompts on 3 engines is 450 answers, about 0.54 USD). Without `engine_codes`, every engine the project has on. In the order checked: `503 provider_paused`; `404` for a deleted or unknown project; `422 validation_failed` with `prompt_unknown` at `prompt_ids` when any id is not an active prompt of the project (archived, deleted or of another project: the whole request is refused); `engine_not_enabled` at `engine_codes` for each named engine the project has not turned on, or once at `engine_codes` when no engine is on and none was named. Then, under the manual run lock, what is left out is listed in `meta.skipped`: the planner's skips (`prompt_too_long`, `location_not_enabled`) and every asked engine of a prompt that has an answer on its way (`check_pending` on the engines where it is pending, `prompt_pending` on its other engines: the selector asks each prompt it names on every engine it names, so a prompt cannot be asked on some engines only). Nothing left is `409 check_pending` with `prompt_ids` and `skipped` when something was pending, else `422 nothing_to_run` with `skipped`. Then `422 validation_failed` with `price_unavailable` at `engine_codes` (the price book has no price today; checked after the pending check, so the estimate is of what is left, where Run now checks it first); `429 manual_run_limit`; `422 quota_exceeded` (`limit`, `used`, `requested` the tasks this run makes, `quota: max_ai_observations_per_month`). A budget used up blocks the whole run when the worker plans it (`budget_blocked`, nothing sent). The planner's cap on a manual run (`MANUAL_PROMPTS_MAX`) is the base plan's 150 prompts, it was 100. No `Idempotency-Key`: the lock and the pending check make a double click one `202` and `409 check_pending` for the rest. Audit: `collection_run.requested` with `workload`, `prompt_count`, `engine_codes`, `answers`, `skipped_total` and `queue: 'standard'`.

#### 3.7.6 Observations (Phase 7; extraction fields Phase 8)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/ai/observations` | `data:read` | `from`, `to` (timestamps or dates); `filter[engine_code_in]`, `filter[observation_class]`, `filter[prompt_id]`, `filter[prompt_version_id]`, `filter[tracked_keyword_id]`, `filter[run_id]`, `filter[status_in]`, `filter[is_valid]`, `filter[outcome_in]` (`mentioned_and_cited`, `mentioned_only`, `cited_only`, `neither`), `filter[entity_mentioned]` (entity id), `filter[cited_domain_id]`, `filter[cited_url_id]`, `filter[model_reported]`, `filter[replicate_index]`, `filter[location_id]`, `filter[own_recommended]` | `Page<ObservationSummary>` keyset `(observed_at DESC, id DESC)` | cursor | `422 window_too_large` | 7 |
| GET | `{P}/ai/observations/{observation_id}` | `data:read` | `observed_at?`; `derivation_id?` (default current) | `One<ObservationDetail>` (section 4.3) | no | | 7 |
| GET | `{P}/ai/observations/{observation_id}/raw` | `raw:read` | `observed_at?` | Raw provider JSON, headers as the SERP raw route; HTML fields stay escaped text | no | `410 raw_expired` | 7 |
| GET | `{P}/ai/observations/{observation_id}/derivations` | `data:read` | none | `{ data: Array<{ derivation: Derivation, facts: ObservationFacts, mentions_count, is_current }> }` | no | | 8 |

```ts
interface ObservationSummary {
  observation_id: BigId; observed_at: Iso; observed_date: Day; engine_code: string; observation_class: 'consumer_ui' | 'official_api' | 'serp_ai';
  subject: { type: 'prompt'; prompt_id: Uuid; prompt_version_id: Uuid; version_no: number }
         | { type: 'serp'; serp_snapshot_id: BigId; tracked_keyword_id: Uuid }
         | { type: 'keyword'; tracked_keyword_id: Uuid };               // AI Mode keyword run
  query_text: string; run_id: Uuid | null; replicate_index: number; location_id: number | null; language_code: string | null; device: string | null;
  status: 'complete' | 'partial' | 'empty' | 'refused' | 'error'; model_reported: string | null;
  answer_char_count: number | null; citation_count: number; fanout_count: number; served_from_cache: boolean;
  facts: ObservationFacts | null;                                      // null before extraction (Phase 7) or when no current derivation
}
interface ObservationFacts {                                           // ai.observation_facts, current derivation
  derivation_id: number; is_valid: boolean;
  outcome: 'mentioned_and_cited' | 'mentioned_only' | 'cited_only' | 'neither';   // cross product, never collapsed
  own_mentioned: boolean; own_domain_cited: boolean; own_recommended: boolean | null; own_structured_rank: number | null;
  own_prominence: number | null; own_mention_order: number | null; own_sentiment: 'positive' | 'neutral' | 'negative' | 'mixed' | null;
  own_citation_count: number; total_citation_count: number; tracked_entities_mentioned: number;
  competitor_mentions: Uuid[]; competitor_cited: Uuid[]; had_structured_list: boolean;
}
interface Derivation { derivation_id: number; extractor_version: number; entity_config_version: number;
                       recommendation_version: number; sentiment_version: number; created_at: Iso }
```

**As built (step 8, slice 1, plan B, observation routes).** `GET {P}/ai/observations` takes `from` and `to` (timestamps, or project-local dates with `to` included; default the 28 days before `to`, at most 92, `422 window_too_large`; a date at the ends of the calendar is `422`), `filter[engine_code_in]`, `filter[prompt_id]`, `filter[status_in]`, `filter[is_valid]` and `filter[outcome_in]`; the other filters of the table wait for their data. `observation_id` is a string. A superseded observation is never listed. A project that is deleted is `404` on every route here. `ObservationFacts.outcome` is null for an answer that is not valid (a refusal, an empty or a failed answer: `facts.outcome` is null, and `is_valid` is false), and `filter[outcome_in]` returns valid answers only, so `neither` never holds a refusal. `GET {P}/ai/observations/{observation_id}` takes `observed_at` as a hint to find the month (one day either side) and no `derivation_id` (the current derivation is the only one in slice 1); the detail is the summary plus `answer_text`, `error_code`, `check_url` (only an http or https address is given), `offsets_unit`, `citations` (`citation_index`, canonical `url`, `raw_url`, `host`, `title`, `source_name`, `citation_kind`, `domain_role`, `role_entity_id`, `occurrences`, `first_char_offset`, `answer_block_index`, `referral_tag`, `flags`) and `mentions` (entity id and `name`, `role`, `mention_count`, `first_char_offset`, `mention_order`, `match_method`, `mention_status`, `confidence`, `evidence_spans` as `[start, end)` pairs). `mention_order` is null (migration 0019, doc 04 section 8.5) for an uncertain mention, a watched entity and a product that counts as its brand: only accepted mentions of own and competitor entities are numbered, and the others are kept as evidence with no order. Offsets are UTF-16 code units (`offsets_unit: 'utf16'`); the database keeps code points. A citation list holds the sources whose address can be read as a web page; the rest are counted in the answer's extras, not stored. `answer_text` is the answer's markdown, ads left out (doc 07 section 5 as built). `GET .../{observation_id}/raw` (`raw:read`) checks that the observation is one of the project in the path (`404` otherwise) before it reads the stored answer, because `ai.observation_raw(bigint)` checks the workspace only; it answers with the headers of the SERP raw route, `410 raw_expired`, `503 raw_unavailable`. `.../derivations` is not built.

**As built (step 8, slice 1, plan B): prompts summary.** `GET {P}/ai/prompts-summary` (`data:read`) replaces the Prompt Explorer reads of phase 9 for slice 1. Query: `from`, `to` (project-local dates, both included, default the 28 days ending today, at most 92: `422 window_too_large`; `from` after `to` is `422 range_invalid`), `filter[engine_code_in]`, `include_branded` (default false, doc 16 rule 4). Answer `{ data: { window, include_branded, engine_codes, metric_context, entities, entity_config_versions, prompts: PromptSummaryRow[], topics: TopicSummaryRow[] } }`. A row per active prompt (`prompt_id`, `text`, `is_branded`, `topic_term_ids`) and a row per topic term (`term_id`, `name`, `prompt_count`), each with one `EngineSummary` per engine (the enabled ones and any with answers in the window): `mentioned`, `cited`, `outcomes` (`mentioned_and_cited`, `mentioned_only`, `cited_only`, `neither`) and `share_of_voice`. Only current facts of answers that are not superseded count. Each is a `MetricCell` `{ value, numerator, denominator, n_observations, pooled? }`, the compact form of `MetricValue` with the window stated once; `value` is null when the denominator is 0, `n_observations` is every answer of the cell, valid or not, and `ci` waits for slice 3. In a prompt row Mentioned, Cited and the outcomes count valid answers over valid answers. A topic row is **prompt weighted** for those: each prompt with a valid answer counts once, `numerator` is the sum of the prompts' rates, `denominator` the number of such prompts, and `pooled` (`successes`, `trials`) holds the answers behind it. Share of voice is doc 16 section 5 per answer, over the valid answers that name a tracked entity, in prompt and topic rows alike (every answer weighs the same). `metric_context` says this once per metric (`prompt_rows` and `topic_rows`: `observation_weighted` or `prompt_weighted`). `entities` is the tracked set (own and competitors) Share of voice is computed over now, and `entity_config_versions` lists the entity configuration versions the counted answers were derived under: more than one means the set changed inside the window and older answers keep the set they were derived with. Topics roll up by term path: a topic row holds the prompts given the term or any term below it, each prompt once; a prompt of two topics counts in both; the prompts without a topic share one row with `term_id: null`. With the base plan a 28 day window holds at most about 8 answers per prompt and engine. `404` for a project that is deleted.

**As built (AI prompts plan D1, 2026-11-12): prompts summary additions, partly built.** Built (plan `docs/superpowers/plans/2026-11-12-ai-prompts-d1-summary-additions.md`, Tasks 1, 2 and 5): every prompt and topic row carries `last_observed_at` (the newest answer counted in the window, current and not superseded, of any status, on the engines shown) and `last_valid_at` (the newest valid one), null when there is none. Scope: `filter[country_iso]` (the prompt's market, upper case ISO alpha-2), `filter[term]` (the prompts given the term or one under it; the topic rows are then that term and the topics below it, with no row for prompts without a topic; a term of another workspace holds nothing) and `branded_only` (branded prompts alone, winning over `include_branded`; the response's `include_branded` says whether branded prompts were counted and `branded_only` is echoed). Topic rows and the metric strip hold only the prompts in scope. `include=entities` (a comma list; `entities` is the only value built) adds to each engine of each row `entities`: a Mentioned cell and a Share of voice cell for each tracked entity (own ones first, then competitors by name, at most 20), weighted as the engine's cells are (prompt weighted Mentioned in a topic row); the shares of all the entities an answer names add up to 1. `compare` and `include=series` were not built by that plan; they are built now, with the other additions of contract C2, by WP-12 (next paragraph).

**As built (AI visibility WP-12, 2026-11-13): prompts summary additions.** Every addition of contract C2 (`docs/ai-visibility/contracts/c2-summary.md`, change log C-1 to C-19) is built on `GET {P}/ai/prompts-summary`; no parameter answers `501` any more. Code: `backend/src/idraft/api/ai/summary.py`, `summary_repository.py`, `summary_routes.py`, the models in `schemas/ai.py` and the pure pooling constants and helpers in `backend/src/idraft/domain/ai_metrics.py`. No table, migration, route or access line is added. Plan: `docs/superpowers/plans/2026-11-13-ai-wp-12-summary-lane.md`.

- **Compare (C-1, C-2).** `compare=previous_period` (as many days just before the window), `compare=previous_year` (the same dates a year earlier; 29 February becomes the 28th) or `compare_from` with `compare_to` (both or neither, at most 92 days, any position and length; they win over `compare`). Adds `compare_window`, `previous_answers` (valid answers in scope in that window, over the engines shown) and `previous` beside each engine's cells and, with `include=entities`, beside each entity's. `EngineSummary.previous` is null when none of the row's prompts has a fact row on that engine in the compare window; with fact rows and no valid answer it holds cells with denominator 0 and `value` null. `EntityCells.previous` is null exactly when its engine's `previous` is null. `previous` is a window cell and is never pooled. `compare_from` alone or `compare_to` alone is `422` at the missing one, `from` after `to` is `range_invalid`, a longer window is `window_too_large`, a date outside the calendar is `out_of_range`.
- **Total and rows (C-3, C-4).** `include=total` adds `total` (`prompt_count`, `last_observed_at`, `last_valid_at`, `engines`): every prompt in scope as one topic row, with `previous`, `series`, `entities` and `detail` when asked, and present with zero cells when nothing is in scope. `rows=topics` leaves the prompt rows out, `rows=none` both lists; `total`, `co_mentions` and `by_country` do not depend on `rows`.
- **Pooled weekly points (C-10, C-11).** `WeekCells` gains `prompts` (the row's prompts with a valid answer that week), `is_pooled` and `pool` (`weeks` 1 to 4, `window`, `reason` `prompt_point` or `few_prompts`, `below_prompts` 10; absent when not pooled). A point of a prompt row always holds the trailing 4 weeks to its week; a point of a topic, total or country row holds them when fewer than 10 prompts answered that week (`POOL_BELOW_PROMPTS = 10`, `POOL_WEEKS = 4`). A pool never reaches outside the window, so the first points hold fewer weeks, and the points of a prompt row do not add up to its window cell. For web tooltips: "A topic, total or country weekly point with fewer than 10 prompts answering that week shows the last 4 weeks together (clipped to the window); a prompt point always shows 4 weeks."
- **Entities per week (CF-06).** With `include=series,entities` each point holds `entities`: the Mentioned and Share of voice cells of each tracked entity (the own ones first, at most 20) over the very weeks the point holds, without `previous`. One weekly statement serves both blocks.
- **Co-mentions (C-8).** `include=co_mentions` adds `co_mentions`: per engine shown, `answers` (every valid answer in scope) and the pairs of tracked entities named with a `mention_order` in the same valid answer (`a < b` by id, at most 20 entities, sorted by `answers` descending, then `a` and `b`), counted in one statement.
- **Filters (C-5, C-6, C-12, C-13).** `filter[outcome]` and `filter[opportunity]` (`named_not_cited`, `cited_not_named`, `nobody_named`, `lost_to:<entity_id>`) keep a prompt row when at least one of its valid answers in the window, on the engines shown, matches; both together must each be met, not by the same answer. They narrow `prompts` only: cells, topic rows, `total`, `by_country`, `co_mentions` and `prompt_count` count every prompt in scope. `lost_to` takes a tracked competitor of the project (`track_ai`, not removed); any other id keeps no row and is `200`.
- **Country (C-7, C-19).** `group_by=country` adds `by_country`: one entry per `country_iso` of the prompts in scope (the prompt's market), sorted by code, engines built as a topic row of those prompts; a prompt without a country is in no entry. `group_by=language` is `422` with the field code `not_built` (BE-METRICS-22: the language half is not in C2).
- **Small cells (C-9, C-17).** `include=cells` adds `EngineSummary.detail` on rows, `total` and `by_country` (current window only): Cited among the answers with citations, the own share of the citation units, First mention (`own_mention_order = 1` over the answers that name the own brand), fan-out presence and mean (null on an engine that does not expose fan-out), with `metric_context.detail`. `total_citation_count` is the number of distinct canonical URLs because the DataForSEO parser removes repeats before ingest; an adapter that does not would inflate the citation cells (follow-up for the extraction owner).

Statements added to the plain summary, fixed by `test_summary_statements.py` on a full project (150 prompts, 3,600 facts): `compare` +1 (+2 with `include=entities`); `include=series` +1; `include=entities` +1; `include=series,entities` +2; `include=co_mentions` +1 with two or more tracked entities (0 with one); `include=total`, `cells`, `group_by=country`, both filters and the pooling 0; `rows=none` -2 (-3 under `filter[term]`); every option together +5 with a rival tracked, +4 with only the own brand. Measured sizes and times on the same project: plain 359,562 B in 26 to 35 ms; `include=series`, all rows, 1,404,960 B in 75 to 89 ms; `include=series,entities`, all rows, one entity, 2,094,174 B in about 207 ms; the same with `rows=topics`, or with `rows=none` and `include=total`, 12 to 16 KB in 140 to 155 ms; 20 entities named on every answer, all rows, 14.5 MB in 689 ms (not to be asked for); `include=co_mentions` at 20 entities adds 180 ms and 58,878 B. Recommended request: `include=series,entities` with `rows=topics`, or with `rows=none` plus `include=total`.

Caveat for operations: without table statistics the planner chose nested loops for the co-mention self join (62.8 to 69 s, past the 15 s statement timeout, `503 query_timeout`); with the leaf partitions analyzed it takes 0.4 s. Run `ANALYZE` on `ai.entity_mentions` and `ai.observation_facts` after a restore, an upgrade or a large backfill. Rows confirmed, not rebuilt: BE-METRICS-01 to 04 and 07, BE-TOPICS-04 to 06. The web client is regenerated in the same push (`pnpm gen:api`).

**As built (AI visibility WP-26, 2026-11-13): answer compare.** `GET {P}/ai/observations/{observation_id}/compare` (`data:read`; a viewer without `raw:read` can compare; no query parameters: any, `observed_at` included, is `422`) answers `200 { data: AnswerCompare }`: the answer in the path (`latest`, any answer of the live project that has current facts) against the newest earlier answer (`baseline`) of the same project, prompt and engine that is not superseded, whose current facts are valid and name the own brand, ordered by `(observed_at, id)` and strictly before `latest`. Engines are never pooled. `entities` holds `gained`, `lost` and `kept`: the accepted mentions (own, competitor or watch, never an untracked entity) of each answer's current derivation, matched by entity id, each list by name. `sources` holds `gained` and `lost` (`registrable_domain`, `host`, `domain_role` and `title` of the first citation of the domain) and `kept_count`: citations are matched by registrable domain, and those flagged `unresolved_redirect` or `engine_internal` are left out on both sides. Both lists are bounded by the two answers' own mentions and citations. `404 not_found` is an answer that is not in the project in the path (another project or workspace, a deleted project); `404 no_baseline` is an answer with no earlier answer that named the brand, or with no current facts yet (the entities and sources of an answer not yet extracted are unknown, not empty). A compare sends five statements (not counting `set_config`), whatever the size of the answers: the lookup of the answer, the baseline, the mentions of both and the citations of both are read in one grouped statement each (`test_compare_statements_are_constant` pins the count). The compare adds no table. The answer detail also gains three optional fields: `answer_sha256` and `raw_sha256` (lowercase SHA-256 of the answer text and of the provider body as received; the raw hash is still given after the raw body expires, and needs only `data:read`) and `CitationOut.quote` (the passage the provider quoted, at most 1,000 characters, null for ChatGPT and for rows stored before migration 0024 `ai.citations.quote`). The shapes are in `AnswerCompareResponse` (`backend/src/idraft/api/schemas/ai_evidence.py`); contract note `docs/ai-visibility/contracts/evidence.md`.

#### 3.7.7 Citations, sources, fan-out (Phase 7 and 9; advanced source intelligence Phase 13)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/ai/citations` | `data:read` | `from`, `to`, `filter[engine_code_in]`, `filter[domain_id]`, `filter[url_id]`, `filter[domain_role_in]`, `filter[role_entity_id]`, `filter[prompt_id]`, `filter[citation_kind_in]`, `filter[referral_tag]` | `Page<CitationRow>` keyset `(observed_at DESC, observation_id DESC, citation_index)` | cursor | `422 window_too_large` | 7 |
| GET | `{P}/ai/sources/domains` | `data:read` | AI scope params (3.7.9); `filter[domain_role_in]`, `filter[category_in]`, `include_engine_internal?` (default false), `include_unresolved_redirects?` (default false); `sort` (`-citation_units` default, `-observations`, `-prompts`, `-trend`) | `Page<SourceDomainRow>` from `ai.daily_domain_citations` | cursor | | 9 |
| GET | `{P}/ai/sources/pages` | `data:read` | as above plus `filter[domain_id]` | `Page<SourcePageRow>` | cursor | | 9 |
| GET | `{P}/ai/fanout-queries` | `data:read` | AI scope params; `group_by` (`query` default, `prompt`); `filter[matched]` (tracked keyword match) | `Page<{ query_text, normalized_text, observations, prompts, engines, matched_keyword: { keyword_id, tracked_keyword_ids, own_rank: RankCell \| null } \| null }>` (F4; `own_rank` F5 from Phase 15) | cursor | `422 engine_has_no_fanout` | 9 |
| GET | `{P}/ai/sources/domains/{domain_id}` | `data:read` | AI scope params | `One<{ domain: DomainRef, publisher: Publisher \| null, role, source_share: MetricValue, series: MetricSeries, top_pages: SourcePageRow[], prompts: Array<{ prompt_id, text, citation_units }>, co_mentioned_entities: Array<{ entity: EntityRef, observations }> }>` | no | | 13 |
| GET | `{P}/ai/sources/categories` | `data:read` | AI scope params | `{ data: Array<{ engine_code, categories: Array<{ category, value: MetricValue }> }> }` (C4) | no | | 13 |
| GET | `{P}/ai/sources/changes` | `data:read` | AI scope params, `kind` (`new` default, `lost`), `min_support?` (default 2) | `Page<{ domain: DomainRef, current_units, previous_units, first_seen_at, last_seen_at }>` (C5, C6) | cursor | | 13 |
| GET | `{P}/ai/sources/diversity` | `data:read` | AI scope params, `granularity?` | `{ data: Array<{ engine_code, distinct_domains: MetricValue, effective_sources: MetricValue, series?: MetricSeries }> }` (C3) | no | | 13 |
| GET | `{P}/ai/sources/competitor-overlap` | `data:read` | AI scope params, `entity_ids?` | `{ data: Array<{ entity: EntityRef, jaccard: MetricValue, shared_domains: DomainRef[] }> }` (C7) | no | | 13 |
| GET | `{P}/ai/sources/retrieved-not-cited` | `data:read` | AI scope params (engines exposing retrieval only), `filter[domain_role_in]` | `Page<{ url: UrlRef, domain: DomainRef, retrieved, cited, retrieved_not_cited_rate: MetricValue }>` (C8) | cursor | `422 engine_has_no_retrieval` | 13 |
| GET | `{P}/ai/sources/influential-pages` | `data:read` | AI scope params, `term_id`, `windows?` (default 4), `min_share?` (default 0.25) | `{ data: Array<{ url: UrlRef, shares: MetricValue[] }> }` (doc 14 section 6) | no | | 13 |
| GET | `{W}/domain-category-overrides` | `data:read` | none | `Page<{ domain: DomainRef, category, set_by: UserRef, set_at }>` | offset | | 13 |
| PUT | `{W}/domain-category-overrides/{domain_id}` | `entities:write` | `{ category }` | `One<...>`; rollups for affected windows are recomputed | no | | 13 |
| DELETE | `{W}/domain-category-overrides/{domain_id}` | `entities:write` | none | `204` | no | | 13 |
| GET | `/api/v1/publishers` | authenticated | `filter[q]`, `filter[registrable_domain]` | `Page<Publisher>` | cursor | | 13 |

```ts
interface CitationRow { observation_id: BigId; observed_at: Iso; engine_code: string; prompt_id: Uuid | null; tracked_keyword_id: Uuid | null;
                        citation_index: number; url: UrlRef; domain: DomainRef; raw_url: string; title: string | null; source_name: string | null;
                        citation_kind: 'inline' | 'source_list' | 'search_result' | 'reference_card' | 'product_card' | 'footnote';
                        first_char_offset: number | null; answer_block_index: number | null; occurrences: number;
                        domain_role: 'own' | 'competitor' | 'third_party'; role_entity: EntityRef | null; referral_tag: string | null }
interface SourceDomainRow { domain: DomainRef; role: 'own' | 'competitor' | 'third_party'; role_entity: EntityRef | null;
                            source_share: MetricValue; citation_units: number; observations: number; prompts: number; engines: string[];
                            trend: MetricComparison; first_seen_at: Iso; last_seen_at: Iso }
interface SourcePageRow { url: UrlRef; title: string | null; role: 'own' | 'competitor' | 'third_party'; citation_units: number;
                          observations: number; prompts: number; engines: string[]; first_seen_at: Iso; last_seen_at: Iso;
                          own_best_rank?: RankCell | null }       // owned pages: best organic rank for linked keywords
interface Publisher { publisher_id: Uuid; name: string; publisher_type: string; parent_publisher_id: Uuid | null; registrable_domains: string[] }
```

**As built (AI prompts plan D2, 2026-11-12): sources, citations and fan-out queries.** Built: `GET {P}/ai/sources/domains`, `GET {P}/ai/sources/pages`, `GET {P}/ai/citations` and `GET {P}/ai/fanout-queries`, all `data:read` (plan `docs/superpowers/plans/2026-11-12-ai-prompts-d2-citations-fanout-bulk.md`; how they read is in doc 13, "As built (AI prompts plan D2, how the reads are made)"). They share one scope: `from` and `to` (project-local days, both included, default the 28 days ending today, at most 92: `422 window_too_large`; `from` after `to` is `422 validation_failed` with a `range_invalid` error at `from`), `filter[engine_code_in]`, `filter[prompt_id]`, `filter[term]` (the term or one under it) and `include_branded` (default false). A parameter a route does not declare is `422 validation_failed`: the fan-out route takes no `filter[domain_role_in]`, and only the domains route takes no `filter[registrable_domain]`. They count the answers the prompts summary counts (valid, current, not superseded, of active and not branded prompts); `filter[prompt_id]` reads one prompt whatever its state, archived or branded too. A refusal's citations never count. A citation unit is a distinct canonical URL per answer (doc 16 C2); `occurrences` never counts. An unknown or deleted project is `404` on every route.

**Domains are registrable domains** (doc 14 section 3, doc 16 C1), not hosts: `www.acme.com` and `acme.com` are one source. One row per `(registrable_domain, domain_role, role_entity_id)`, so a row never mixes roles: `citation_units`, `observations` (answers that cite it), `prompts`, `engines` (`[{ engine_code, citation_units }]` over `meta.engine_codes`, which is the filter's engines, else the three slice 1 engines whether or not they are on), `source_share` (a `MetricCell`: its units over every unit in scope, `n_observations` the valid answers in scope), `first_seen_at` and `last_seen_at`. `filter[domain_role_in]` narrows the rows and never the denominator. `meta` has `window`, `include_branded`, `engine_codes`, `answers` (valid answers in scope, citing or not), `answers_citing`, `citation_units` and `by_role` (own, competitor and third party, each once, with units and citing answers). Pages are the same per `(url_id, domain_role, role_entity_id)` with `url` (canonical, the link to follow), `host`, `registrable_domain` and `title` (the greatest title an answer gave the page, null if none); `filter[registrable_domain]` gives one domain's pages, whose units add up to its row's. `sort` is `-citation_units` (default), `-observations` or `-prompts`, ties broken by units and then by the row's keys, so a page boundary never moves; `-trend` is not built. Both page by **offset** (`offset`, `limit` default 50 and at most 200, `page.total` the number of domains or pages after the role filter), not by cursor as the table above says. `compare=previous_period` (default `none`) adds `previous` (`citation_units`, `observations`) to each row of the page, counted over as many local days just before the window and 0 when the source was not cited there (doc 16 C5, "new" is at least 2 units now and 0 before), with `meta.compare_window` and `meta.previous_answers` (the valid answers in that window: 0 means it has no data, so a `previous` of 0 says nothing about the source); without `compare`, all three are absent from the JSON. Lost sources (C6) and `ai/sources/changes` are not built.

`GET {P}/ai/citations` lists the citations behind those counts, the newest answer first, each answer's in its own order: keyset `(observed_at DESC, observation_id DESC, citation_index)`, `cursor` and `limit` (default 50, at most 200), with `filter[registrable_domain]`, `filter[url_id]` and `filter[domain_role_in]`. A row has `observation_id` (a string), `observed_at`, `prompt_id`, `engine_code`, `citation_index`, `url_id` (a JSON integer), `url`, `raw_url`, `host`, `registrable_domain`, `title`, `citation_kind`, `domain_role`, `role_entity_id` and `occurrences`. A URL an answer lists twice is two rows and one unit. A cursor is bound to the project and every filter; a cursor made under other filters, forged or damaged is `400 invalid_cursor`, never a `500`. Provider text is cut in the response and stored whole: `title` and a fan-out query to 300 characters, `raw_url` to 1,000, each ending in `...`. It is untrusted: show it as text, never as markup, and never follow `raw_url`.

`GET {P}/ai/fanout-queries` reads the lists ingest stored in `ai.observations.provider_extras.fan_out_queries`. Only ChatGPT shows them (`ENGINES[...].exposes_fanout`): a `filter[engine_code_in]` naming another engine is `422 engine_has_no_fanout` with `engine_codes`, and `meta.engines_without_fanout` always lists the engines that do not show them, so the web says "not exposed" and never zero. One row per normalized text (lower case, trimmed, inner whitespace as one space) and engine, the most issued first: `query_text` (its most common spelling), `normalized_text`, `engine_code`, `observations` (answers that issued it, a repeat in one answer counts once), `prompts`, `prompt_ids`, `first_seen_at`, `last_seen_at` and `cited_domains` (the 5 registrable domains with the most citation units in the answers that issued it, with role and entity: an association, because which query found which source is not stored). `min_support` (default 2, 1 to 1,000) leaves out a query fewer answers issued. Offset pages. `meta` has `window`, `include_branded`, `engine_codes`, `min_support`, `answers` (valid answers on these engines: the denominator of `observations`, doc 16 F4), `answers_with_fanout` (F1's numerator) and `answers_truncated` (the answers whose stored list is shorter than the queries they issued: their other queries are in no row; the test is the list's length against `fanout_count`, not the `truncated` flag).

Not built: `filter[category_in]`, `include_engine_internal`, `include_unresolved_redirects`, `filter[citation_kind_in]`, `filter[referral_tag]`, `filter[role_entity_id]`, `filter[domain_id]`, fan-out `group_by` and `filter[matched]`, `ai.daily_domain_citations` (the reads aggregate `ai.citations` by query; a full project's 28 days is about 3,600 answers), domain detail, categories, changes, diversity, overlap, retrieved-not-cited and influential pages.

**As built (AI visibility WP-14, 2026-11-13): sources lane.** The source reads above gained the
additions WP-03 published, and three routes are new; no table, no migration (code `backend/src/idraft/api/ai/source_routes.py`,
`sources.py`, `source_repository.py`, `schemas/ai_sources.py`; contract note
docs/ai-visibility/contracts/sources-additions.md; plan `docs/superpowers/plans/2026-11-13-ai-wp-14-sources-lane.md`).
Every aggregate is one grouped statement over `ai.citations`, with a statement count test, and a block nobody asks for
is absent from the JSON. Built: `include=series` on `sources/domains` and `sources/pages` (a point per Monday of the
window in the project zone, oldest first, zero filled, at most 14, the first and last week counting only the window's
days): each row gets `series` (`week_start`, `citation_units`, `observations`) and `meta.series` holds the weekly
denominators (`week_start`, `answers`, `citation_units`, `distinct_domains`, the role filter not narrowing them);
`include=cited_with` on domain rows (per row, so per registrable domain, role and entity: the tracked entity named in
the most counted answers that cite the row, current and accepted mentions of the answer's counted derivation, ties by
entity id, as `{ entity_id, observations }`, absent when no answer names one); `include=by_role_by_engine` on domains
(`meta.by_role_by_engine`: every engine of `meta.engine_codes`, in that order, with `own`, `competitor` and
`third_party` each as `{ citation_units, answers_citing }` over every citation in scope, whatever
`filter[domain_role_in]` says); `min_support` (1 to 1,000, citation units in the window) on domains and pages, which
narrows the rows and `page.total` and never `meta` or a share (no default there; the fan-out `min_support` still counts
answers); and `filter[country_iso]` (`^[A-Z]{2}$`, capitals, a lower case value is `422`) on domains, pages, citations,
fan-out and the new routes, which keeps the answers of the prompts of that market (`ai.prompts.country_iso`; a prompt
with no market is left out), narrows `meta` and every share, and binds the citation cursor only when it is set, so an
old cursor keeps its hash. `GET {P}/ai/sources/changes` (`kind=new` default or `lost`, `min_support` default 2 counting
units): new is at least `min_support` units in the window and none in as many days before (doc 16 C5); lost (C6) is at
least `min_support` units in a support window and none in each of the 2 windows after it, so `meta.window` is the asked
window and the one before it, `meta.compare_window` the support window before those (a 92 day ask reads 276 days),
`current_units` is 0 and `first_seen_at` and `last_seen_at` are null for lost; one row per registrable domain, role and
entity, the most units first, with `registrable_domain`, `domain_role`, `role_entity_id`, `current_units`,
`previous_units`, `first_seen_at` and `last_seen_at` (not the `domain: DomainRef` of the table above), offset pages (not
a cursor), `filter[domain_role_in]` and no `compare` or `sort`. `GET {P}/ai/sources/diversity` per engine (engines are
never pooled): `answers`, `answers_citing`, `citation_units`, `distinct_domains` (registrable domains, roles merged) and
`effective_sources`, a `MetricCell` of doc 16 C3 with the value `(sum of units)^2 / sum of squared units per domain`, the
numerator and denominator visible and a null value without a unit; `meta.distinct_domains` is a count over every engine
in scope and `meta.effective_sources_engine_average` the equal-weight mean of the engines that have units;
`include=series` adds a weekly point per engine (`week_start`, `citation_units`, `distinct_domains`,
`effective_sources` as a plain number, null without a unit) and `include=ads` the answers that showed an ad
(`ads: { answers_with_ads: MetricCell, ads }`, read from `provider_extras.ads`; extras the 16 KB bound emptied count as
no ad). `GET {P}/ai/sources/domains/{registrable_domain}` (the name is read in lower case): `data` holds
`registrable_domain`, `rows` (one per role and entity, at most 10, shaped as the domain rows), `engines` (per engine a
weekly series of `citation_units`, `observations`, `all_citation_units`, the share's denominator, and `answers`),
`top_pages` (at most 10), `prompts` (at most 20, as `{ prompt_id, citation_units, observations }`) and `cited_with` (at
most 5 entities), and `meta` is the scope's totals; a domain that is not cited in scope answers `200` with empty lists
(`engines` included), and an unknown or deleted project is `404`. `GET {P}/ai/sources/prompts` (BE-SOURCES-20): one row
per prompt and engine with a counted answer (an engine with none has no row) with `answers`, `answers_citing_own`,
`own_citation_units`, `own_pages` and `top_own_page` (`{ url_id, url }`, the own page with the most units, ties by the
lowest url id, null when none); `filter[own_cited]` keeps the pairs that cite an own page (`true`) or none (`false`);
keyset pages `(prompt_id, engine_code)` with a cursor bound to the project, every filter and the two toggles below
(`400 invalid_cursor` otherwise). Deviations from the doc 19 rows above: the domain detail is keyed by
`{registrable_domain}`, not `{domain_id}` (domain rows carry no id); it has no `publisher`, no top-level `source_share`
or `series` (the shares are in `rows`, the series per engine in `engines`) and no prompt `text`; `co_mentioned_entities`
is `cited_with` and an entry carries `entity_id` and `observations`, not an `EntityRef`; in diversity `distinct_domains`
is an integer, not a `MetricValue`, and there is no `granularity` parameter (the series is weekly only). A NUL or other
control character (categories Cc, Cf, Zl and Zp) in `filter[registrable_domain]` (pages, citations) or in the
`{registrable_domain}` path value is `422 validation_failed`, never a `500`. Flagged citations: citations flagged
`unresolved_redirect` (a redirect link ingest could not unwrap, such as Gemini's grounding links) or `engine_internal`
(links into the engine's own product) are left out of the citation units, citing answers, shares, series, `meta`
numbers, diversity, change rules and own pages of `sources/domains`, `sources/pages`, `sources/changes`,
`sources/diversity`, the domain detail and `sources/prompts` by default (doc 14 section 9, BE-SOURCES-22); their
answers still count in `meta.answers`. The toggles `include_unresolved_redirects` and `include_engine_internal`
(default false) count them again, and a citation that carries both flags counts only when both toggles are on. This
default changes the numbers of requests that were already answered (before, every flag counted) and is the one constant
`FLAGGED_COUNTED_BY_DEFAULT` in `source_routes.py`; it is open question O1 of the plan, approved by the coordinator and
for the owner to confirm. `citations` and `fanout-queries` keep every citation whatever its flags and take no toggle.
Ingest never sets `engine_internal` today, so `include_engine_internal` changes no number until it does; only
`unresolved_redirect` moves them. Fan-out: `include=topics` adds to each row `topics`, `[{ term_id, observations }]`
(BE-TOPICS-12), the topic terms tagged directly on the prompts whose counted answers issued the query (terms of a
`topic` vocabulary of the project or of the whole workspace, so workspace-wide topic vocabularies count; a term of
another kind or of another project never), the most answers first, then by term id, at most 10, read in one statement
for the page (an empty list when none is tagged, the key absent without `include`). The 16 KB bound of
`provider_extras` (BE-FANOUT-03) now cuts the other lists (ads, brand entities) before the fan-out queries: the queries
are cut only when the other lists are empty, for answers collected from now on (stored answers are not rewritten); how
many stored answers were cut is `meta.answers_truncated`, and the read only query that counts them in production is in
`docs/ops/ai-fanout-cut-measure.md` (not run yet). Not built: the `-trend` sort, categories (`filter[category_in]`,
`category` and `category_source` on rows, `sources/categories`: WP-60), the unbounded fan-out table (WP-57; the 16 KB
bound still limits the list), the marking of `engine_internal` at ingest, `ai.daily_domain_citations`, fan-out
`group_by` and `filter[matched]`, `filter[citation_kind_in]`, `filter[referral_tag]`, `filter[role_entity_id]`,
`filter[domain_id]`, overlap, retrieved-not-cited and influential pages. This supersedes the Not built statements of
sections 3.7.7 to 3.7.9 about the source reads, changes, diversity, domain detail and the include and toggle parameters.

**As built (AI visibility WP-76, 2026-11-17): Citations page.** Five read routes serve the Citations page, all
`data:read`, no table and no migration (code `backend/src/idraft/api/ai/citation_board_routes.py`, `citation_board.py`,
`citation_board_model.py`, `citation_board_repository.py`, `schemas/ai_citation_board.py`; plan
`docs/superpowers/plans/2026-11-17-ai-wp-76-citations-v2-api.md`). Built: `GET {P}/ai/citation-overview` (the six measures
of the strip and the same measures for the runs before), `GET {P}/ai/cited-pages` (one row per cited page, with the
prompts behind it), `GET {P}/ai/cited-pages/{url_id}` (the page drawer), `GET {P}/ai/citation-gaps` (one row per prompt:
you and the selected competitors) and `GET {P}/ai/citation-gaps/{prompt_id}` (the gap drawer). They share these
parameters: `runs` (1, 2 or 4, default 4; any other value is `422`), `filter[engine_code_in]` (default every engine
code), `filter[term]` (the term or one under it; the Group column of the gap table is the prompt's first topic term, so
a prompt with no topic term has `topic` null, decision D-1), `include_branded` (default false) and the two flag toggles
of the sources lane, `include_unresolved_redirects` and `include_engine_internal` (default false). The two gap routes
also require `filter[competitor_id_in]`, 1 to 5 competitors the project tracks: a repeated id is dropped, the order is
kept, and an id the project does not track is `422 competitor_not_tracked` with `entity_ids`. The cited pages list also
takes `filter[domain_role_in]` (one role), `q` (part of the address or the title, at most 200 characters, case is
ignored), `sort` (`citations`, `change`, `prompts`, `last_cited` or `page`, each with a leading `-` for descending;
default `-citations`; ties fall to most citations, then the address) and offset paging (`offset`, `limit` default 50 and
at most 200). `meta.owners` counts the pages of each role (`own`, `competitor`, `third_party`) and `all`, whatever
`filter[domain_role_in]` and `q` say, so the role tabs keep their numbers.

**What a run is (D-2).** Per prompt and engine, a run is one collection run that holds at least one counted answer (the
answers of the sources lane: valid, current, not superseded, of active prompts, branded ones only with
`include_branded`). Slot 1 is the pair's latest run, slot 2 the one before, up to slot 8, within a 183 day lookback. An
answer with no collection run is its own run per UTC day. "The last N runs" is slots 1 to N of every pair, and the
change compares slots N+1 to 2N, so a manual run of five prompts is slot 1 of those five pairs only. Every response
has `window` with the slots of both windows (first and last answer time and answer count per slot), the answers and
prompts of the current window, the latest answer time and the number of the latest run. **Counts, not percentages.**
The rates are returned as counts, so the client can take the equal-weight average of the engines (the preview's rule):
per engine, `answers` and `answers_citing`, `prompts` and `prompts_citing`, and the same four for the previous
window. Growth is over all answers of the two windows (D-3): `citations` and `previous_citations` are your citation
units in each window, and `matched_citations`, `matched_previous_citations` and `matched_pairs` count only the pairs
answered in both windows, beside it, so the client can choose which to show. `own_urls`, `domains` and their
`previous_` values are distinct own URLs and distinct registrable domains of every unit, own included. A citation unit
is one canonical URL in one answer (doc 16 C2); flagged citations are left out as in the sources lane.

**Who counts as cited (D-5).** A brand is cited in an answer when the answer lists at least one citation unit of its
role (you: `own`) or of its entity (a competitor). Mentioned comes from the fact row (`own_mentioned`,
`competitor_mentions`), not from the citations. Each brand on a prompt has a `total` and one cell per engine of the
request, in code order, with `cited`, `mentioned`, `answers` and a `state` (`cited`, `mentioned`, `not` or `none`). The
gap is decided per engine: a prompt is lost on an engine when it has answers there, none of them cites you, and at
least one selected competitor is cited there. `lost_on` lists those engines, `lost_to` the competitors cited on them
and `gap` is the number of engines lost on; rows are sorted by `gap`, then `lost_to`, then competitor answers, then
text. The gap drawer adds the competitor, own and third party pages of the prompt, and the closest own pages, taken from
the other prompts that share one of its topic terms.

**Reads and errors.** Each request reads the lookback answers once (measured at 0.2 to 1 s for a full project of 3,300 answers and 33,000 citation rows; the test allows 15 s, the sources budget) and counts in
memory, in one repeatable read snapshot, so a table and its `meta` agree. A project that is not found is `404`; so is a
page that none of the current window's answers cites and a prompt with no current answer there. A request for a
competitor the project does not track is `422` before that check, and a gap route without `filter[competitor_id_in]`,
or with more than five, is `422 validation_failed`.

#### 3.7.8 Extraction and re-derivation (Phase 8)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/ai/derivations` | `data:read` | none | `{ data: Derivation[], meta: { current_derivation_id, entity_config_version, pending_rederivations } }` | no | | 8 |
| POST | `{P}/ai/extraction/preview` | `data:read` | `{ text?, markdown?, observation_id? }` | `{ data: { mentions: Array<{ entity: EntityRef, mention_count, first_char_offset, mention_order, prominence, structured_rank, structured_list_size, is_recommended, recommendation_method, sentiment, match_method, confidence, evidence_spans: Array<[number, number]>, status: 'accepted' \| 'uncertain' }>, lists: Array<{ list_index, items, qualifies }>, candidates: string[] } }` (stages 3 to 10 with the current config, no LLM stage, no persistence) | no | `413 payload_too_large` | 8 |
| GET | `{P}/ai/rederivations` | `data:read` | `filter[status]?` | `Page<Rederivation>` from `ops.derivation_log` | cursor | | 8 |
| POST | `{P}/ai/rederivations` | `entities:write` | `{ from: Day, to: Day, reason: 'manual' \| 'extractor_upgrade' \| 'alias_changed' }`; Idempotency-Key required | `202 One<Rederivation>` | no | `409 rederivation_running` (overlapping range) | 8 |
| GET | `{P}/ai/rederivations/{derivation_log_id}` | `data:read` | none | `One<Rederivation>` | no | | 8 |

```ts
interface Rederivation { derivation_log_id: BigId; target_table: string; reason: string; scope: { from: Day; to: Day; derivation_id: number };
                         rows_affected: number | null; actor: string; started_at: Iso; finished_at: Iso | null;
                         status: 'running' | 'succeeded' | 'failed'; operation: Operation }
```

#### 3.7.9 AI metrics, Prompt Explorer, statistics drawer (Phase 9; population inference Phase 14)

**AI scope parameters** (shared by every route in this section and by 3.7.7 source routes):

| Parameter | Default | Meaning |
|---|---|---|
| `engine_codes` | project's enabled engines | Comma list. Each engine returns its own values. `422 engine_not_enabled` for others |
| `window`, `from`, `to`, `compare`, `compare_from`, `compare_to`, `granularity` | `last_28d` | Section 2.5 |
| `panel_id` | project core panel | Membership at observation time |
| `subject` | `prompts` | `prompts`, or `keywords` for `google_ai_overview` and keyword-run `google_ai_mode` observations |
| `prompt_ids`, `filter[term]`, `filter[intent_in]`, `filter[funnel_stage_in]`, `filter[prompt_type_in]`, `filter[location_id]`, `filter[language_code]`, `filter[persona_term_id]`, `filter[country_iso]` | none | Scope filters (doc 16 section 3) |
| `include_branded` / `branded_only` | `false` / `false` | Doc 16 section 1 rule 4 |
| `aggregation` | `prompt_weighted` | Or `observation_weighted` |
| `entity_id` / `entity_ids` | own primary | Entity for rates; list for SOV and competitor comparisons |

**Metric keys** (doc 16 sections 4 to 9): `ai.mention_rate`, `ai.citation_rate`, `ai.citation_rate_given_citations`, `ai.mention_and_citation_rate`, `ai.outcome_mix` (returns four values `ai.outcome_mix.mentioned_and_cited`, `.mentioned_only`, `.cited_only`, `.neither` that sum to 1), `ai.recommendation_rate`, `ai.recommended_given_mentioned`, `ai.share_of_voice`, `ai.mention_count_share` (exports and explicit request only, labeled), `ai.citation_share`, `ai.structured_top3_rate`, `ai.structured_top5_rate`, `ai.ranked_list_presence_rate`, `ai.structured_rank` (`stat=median` default or `mean`), `ai.prominence`, `ai.first_mention_rate`, `ai.sentiment` (four values `ai.sentiment.positive`, `.neutral`, `.negative`, `.mixed`), `ai.competitor_gap` (`base_metric` required: `ai.mention_rate`, `ai.citation_rate`, `ai.recommendation_rate`), `ai.source_share` (`domain_id` required), `ai.source_diversity`, `ai.surface_presence_rate` (share of keyword checks with an AI Overview or AI Mode answer; doc 16 section 1 rule 5), `ai.fanout_presence_rate`, `ai.fanout_mean_queries`, `ai.fanout_keyword_coverage`, `ai.fanout_own_top10_share` (Phase 15), `ai.flip_rate`, `ai.citation_jaccard_distance`, `ai.within_run_disagreement` (doc 16 V4 to V6). Fan-out, surface presence and volatility keys are registered in doc 16 section 2.1.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/ai/metrics/overview` | `data:read` | AI scope params | `One<{ engines: Array<{ engine_code, tiles: Array<MetricValue \| MetricComparison> }>, engine_average: MetricValue[] }>`; tiles A1, A2, A3, A4, A5, A7 (own), A8, A9, A11 | no | | 9 |
| GET | `{P}/ai/metrics/{metric}` | `data:read` | AI scope params plus metric-specific params (`base_metric`, `domain_id`, `stat`) | `{ data: Array<MetricValue \| MetricComparison> }` one per engine (and per entity for SOV and gap), plus `.engine_average` entries when more than one engine | no | `404 unknown_metric`, `422 observation_classes_not_poolable` | 9 |
| GET | `{P}/ai/metrics/{metric}/series` | `data:read` | AI scope params, `granularity` (`week` default) | `{ data: MetricSeries[] }` one per engine (per entity for SOV) | no | | 9 |
| GET | `{P}/ai/metrics/{metric}/breakdown` | `data:read` | AI scope params, `dimension` (`topic`, `intent`, `funnel_stage`, `engine`, `country`, `language`, `persona`, `prompt_type`), `vocabulary_id?` (for `topic`, subtree roll-up level `depth?`) | `{ data: Array<{ dimension: { type, id, label }, values: MetricValue[] }> }`; `meta.notes` states that multi-term prompts count in each term | no | | 9 |
| GET | `{P}/ai/competitors` | `data:read` | AI scope params, `entity_ids?` | `{ data: Array<{ entity: EntityRef, by_engine: Array<{ engine_code, mention_rate, recommendation_rate, citation_share, share_of_voice: MetricValue }>, top_sources: DomainRef[] }> }` | no | | 9 |
| GET | `{P}/ai/prompt-explorer` | `data:read` | AI scope params; `sort` (`-mention_rate`, `mention_rate`, `-citation_rate`, `-recommendation_rate`, `-volatility`, `text`, `-importance`) with `sort_engine` (required for metric sorts); `filter[outcome_in]`, `filter[mention_rate_lte]`, `filter[mention_rate_gte]`, `filter[has_competitor_mention]`, `filter[is_stale]` | `Page<PromptExplorerRow>` (section 4.4) | cursor | `409 cursor_stale` | 9 |
| GET | `{P}/ai/prompt-explorer/{prompt_id}` | `data:read` | AI scope params | `One<PromptExplorerDetail>` | no | | 9 |
| GET | `{P}/ai/stats/interval` | `data:read` | AI scope params, `metric`, `method` (`auto` default: Wilson or fixed-panel normal per doc 16 section 13.2; `bootstrap_cluster` for population inference and SOV), `replicates?` (1,000 interactive, 2,000 export) | `One<{ value: MetricValue, inference: 'fixed_panel' \| 'population', warning: string \| null }>`; population mode carries the doc 17 section 2.3 warning | no | `422 method_not_applicable` | 9 (bootstrap and population: 14) |
| GET | `{P}/ai/stats/compare` | `data:read` | AI scope params with a comparison window, `metric`, `design` (`paired` default on the core panel, `unpaired`) | `One<MetricComparison>` per engine (`paired_bootstrap` or McNemar counts; Newcombe for unpaired, labeled) | no | `422 comparison_window_required` | 9 |
| GET | `{P}/ai/stats/movers` | `data:read` | AI scope params with a comparison window, `metric`, `level` (`prompt`, `topic`), `direction?` (`up`, `down`, `both`), `fdr?` (default 0.10) | `Page<{ subject: { type, id, label }, engine_code, comparison: MetricComparison, bh_significant: boolean }>` sorted by effect size (doc 16 section 8, doc 17 section 6.4) | cursor | | 9 |
| GET | `{P}/ai/stats/volatility` | `data:read` | AI scope params, `level` (`panel` default, `prompt`), `prompt_id?` | `One<{ flip_rate: MetricValue, citation_jaccard_distance: MetricValue, within_run_disagreement: MetricValue, ranked_list_rbo_distance?: MetricValue }>` (doc 17 section 8) | no | | 9 |

```ts
interface PromptExplorerDetail {
  prompt: Prompt;
  by_engine: Array<{ engine_code: string; mention_rate: MetricValue; citation_rate: MetricValue; recommendation_rate: MetricValue;
                     outcome_mix: MetricValue[]; structured_rank: MetricValue; prominence: MetricValue; sentiment: MetricValue[];
                     competitors: Array<{ entity: EntityRef; mention_rate: MetricValue; share_of_voice: MetricValue }>;
                     volatility: { flip_rate: MetricValue; citation_jaccard_distance: MetricValue };
                     top_domains: SourceDomainRow[]; top_pages: SourcePageRow[] }>;
  fanout_queries: Array<{ query_text: string; observations: number; matched_keyword_id: Uuid | null }>;
  linked_keywords: Array<{ keyword_id: Uuid; text: string; link_type: string; is_primary: boolean;
                           tracked: Array<{ tracked_keyword_id: Uuid; device: string; location_id: number; current: RankCell; aio_state: string }> }>;
  timeline: { versions: PromptVersion[]; panel_memberships: PanelMembership[]; version_boundaries: VersionBoundary[] };
  latest_observations: ObservationSummary[];          // 10 newest; full list via /ai/observations?filter[prompt_id]=
}
```

**Decided 2026-11-12 (owner).** The weekly series for Topics & Prompts comes first as `include=series` on `GET {P}/ai/prompts-summary` (plan D1, task 4). The generic `GET {P}/ai/metrics/{metric}/series` and `.../breakdown?dimension=topic` routes above come later, when the AI Visibility Overview page needs them.

**As built (AI visibility WP-32, 2026-11-14): overview aggregates and competitors.** Seven routes are built, all `GET`, all `data:read`, none with a table, a migration or a grant of its own (code `backend/src/idraft/api/ai/metrics_routes.py`, `metrics.py`, `metrics_repository.py`, `competitor_routes.py`, `competitors.py`, `competitor_repository.py`, the models in `schemas/ai_metrics.py`; contract notes `docs/ai-visibility/contracts/c8-metrics.md` and `c5-competitors.md` (each with its change log, which holds every later correction); plan `docs/superpowers/plans/2026-11-13-ai-wp-32-overview-aggregates.md`). The notes above stay true where this one does not change them. Where this paragraph and the two notes differ from the tables of 3.7.9, the notes and this paragraph win.

- **Routes.** `GET {P}/ai/metrics/overview` and `GET {P}/overview/ai` (the same `AiOverviewResponse`), `GET {P}/ai/metrics/{metric}` (`AiMetricResponse`), `.../{metric}/series` (`AiSeriesResponse`), `.../{metric}/breakdown` (`AiBreakdownResponse`), `GET {P}/ai/competitors` (`AiCompetitorsResponse`) and `GET {P}/overview/competitors` (`OverviewCompetitorsResponse`). `overview` is declared before `{metric}`, so it is a route and never a key. The path word `{metric}` matches `^[a-z][a-z0-9_.]{0,63}$`.
- **Scope and parameters.** The scope is the prompts summary's: `from`, `to` (default the 28 days ending today, at most 92 days: `422 window_too_large`, carrying `limit_days`), `filter[engine_code_in]` (at most 3, and a code outside `chatgpt_web`, `gemini_web` and `google_ai_mode` is `422`), `include_branded`, `branded_only`, `filter[country_iso]`, `filter[term]` (the term and its subtree). `compare`, `compare_from`, `compare_to` are taken by the overview, `{metric}`, and both competitor routes only; series and breakdown refuse them (`422 extra_forbidden`). Every other parameter of the table above (`window`, `tz`, `panel_id`, `subject`, `prompt_ids`, the attribute filters, `aggregation`, `entity_id`, `engine_codes`, `vocabulary_id`, `depth`) is `422 extra_forbidden`; `422 engine_not_enabled` and `422 observation_classes_not_poolable` are not used (no pooled option exists). Route specific: `entity_ids` (at most 20 UUIDs, for `ai.mention_rate` and `ai.share_of_voice` on routes 3 and 4, and to narrow the rows of `ai/competitors`; an id that is not a tracked entity is left out and the answer is `200`), `granularity` (`week` only: `day` and `month` are `422` with the field code `not_built`), `dimension` (required on the breakdown: `topic`, `intent`, `funnel_stage`, `engine`, `country`, `language`, `persona`, `prompt_type`), `include` (`lost_prompts`, `top_sources`), `lost_limit` (1 to 10, default 5) and `sources_limit` (1 to 5, default 3) on `ai/competitors`.
- **One number.** Each route reads the prompts summary once for the same scope and relabels its cells (`AiMetricValue`: `value`, `numerator`, `denominator`, `n_observations`, `n_prompts`, `pooled`, `previous`, `observation_class`), so a figure is the same on the Overview, on the Topics & Prompts page and in a topic row (R12). The weekly points of a series are the summary's `total` row points with its pooling reused unchanged (`POOL_BELOW_PROMPTS = 10`, `POOL_WEEKS = 4`, `is_pooled`, `pool`); `is_partial` marks a week cut by a window bound or holding today. Engines are never pooled: the `.engine_average` entries are the equal-weight mean of the engines that have a value, present with two or more. `ai.citation_share` is read from the sources lane with its flag default (`engine_internal` and `unresolved_redirect` left out), so it equals `sources/domains` `meta.by_role`; it is read in a second transaction, so it is not one snapshot with the valid answers beside it. Breakdown rows for `intent`, `funnel_stage`, `prompt_type`, `language`, `country` and `persona` group the summary's prompt rows by the prompt's attribute (one statement, `prompt_attributes`) and reduce each group with `reduce_cells`, tested equal to the summary's topic row of the same prompts; a prompt in two topics counts in each (`meta.notes`); rows stop at 300 (`meta.rows_total`, `meta.truncated`).
- **Registry.** Built: `ai.prompts_in_scope`, `ai.valid_answers` (the two D-17 keys, now in doc 16 section 2.1), `ai.mention_rate`, `ai.citation_rate`, `ai.mention_and_citation_rate`, `ai.outcome_mix` and its four sub keys, `ai.share_of_voice`, `ai.citation_rate_given_citations`, `ai.first_mention_rate`, `ai.fanout_presence_rate`, `ai.fanout_mean_queries` (an engine that does not expose fan-out has no such value), `ai.citation_share`; `ai.recommendation_rate` and `ai.recommended_given_mentioned` answer `200` suppressed with `suppressed_reason: not_classified` (nothing classifies a recommendation yet), never 0. `404 unknown_metric` for a key outside the AI keys of doc 16 section 2.1 (`seo.*`, `fp.*`, `ai.nope`), checked in the route body before any read; `501 not_implemented` naming the key for a known key that is not built (`ai.mention_count_share`, `ai.structured_top3_rate`, `ai.structured_top5_rate`, `ai.ranked_list_presence_rate`, `ai.structured_rank`, `ai.prominence`, `ai.sentiment` and its four sub keys, `ai.competitor_gap`, `ai.source_share`, `ai.source_diversity`, `ai.surface_presence_rate`, `ai.fanout_keyword_coverage`, `ai.fanout_own_top10_share`, `ai.flip_rate`, `ai.citation_jaccard_distance`, `ai.within_run_disagreement`) and for a built key that the route does not build (the series of `ai.first_mention_rate`, the breakdown of `ai.citation_share`), also before the project `404`. A series is built for `ai.mention_rate`, `ai.citation_rate` and `ai.share_of_voice`.
- **Competitors.** The rows are the tracked set of the summary (the own entities first, then competitors by name, tracked in AI answers and not removed, at most 20). Per engine: `mention_rate` and `share_of_voice` (the summary's entity cells, with `previous` under compare), `citation_share` (the entity's citation units over all units of the engine, no `previous`), `recommendation_rate` (suppressed) and `is_top_competitor` (the competitor with the largest share of voice numerator on the engine, ties by mention numerator, name and id, never the own entity, none when no competitor was named, read over the tracked set before `entity_ids` narrows the rows). `include=lost_prompts` adds, on competitor rows, the prompts where the competitor is named and the own brand is not (the rule of the summary's `lost_to:<id>` opportunity, tested equal), with `lost_prompts_total`, `lost_prompts_with_min_answers` and `lost_prompts_clear_total`; `include=top_sources` adds the domains cited with the entity as the role entity. `overview/competitors` is the AI half only: `share_of_voice` and `mention_rate` per entity and engine.
- **Statements added to the summary request** (fixed by `test_metrics_statements.py` and `test_competitors_statements.py` on a full project of 150 prompts and 3,600 answers, the same on a 14 answer world, asserted as differences after a warm read): overview +4 (transaction scope, `SET LOCAL enable_nestloop = off`, `role_engine_totals`, `version_starts`); `{metric}` and series +2 (transaction scope, `version_starts`), `ai.citation_share` +4 (the overview's reads); breakdown `topic` and `engine` +2, `intent`, `funnel_stage`, `prompt_type`, `language`, `country` and `persona` +3; `compare` +1 on the metric routes (+2 with `entity_ids`) and +2 on both competitor routes; `ai/competitors` +5 (transaction scope, `SET LOCAL enable_nestloop = off`, `entity_refs`, `entity_units`, `version_starts`), `include=lost_prompts` +1, `include=top_sources` +1, `overview/competitors` +3; none when no prompt is in scope (competitors: +3 without the planner setting). The `SET LOCAL enable_nestloop = off` of the competitors read and of the Overview's citation share read (the overview, `overview/ai` and `{metric}` for `ai.citation_share`; no other metric route reads a citation) is the setting the sources service uses: without table statistics (a new month's partition, a backfill) the planner nested loops over the citation join and `lost_counts` and `top_sources` ran 30 to 100 times slower (0.5 s against 6 to 25 ms). It is issued only when a prompt is in scope, right after the scope statement.
- **Measured size and time** (single warm local runs, three each, on the full project of 150 prompts, three engines and 3,600 answers, the Mac under other sessions' load, so the order of the figures is a guide and not a limit): overview 25,183 B in 160 to 311 ms (median 203 of five; its summary request alone 153 to 172 ms; `overview/ai` the same; with `compare=previous_period` 25,662 B in 159 to 226 ms), `{metric}` for `ai.mention_rate` 2,392 B in 31 ms, series 4,619 B in 54 to 57 ms (with `entity_ids` 4,715 B in 62 to 66 ms), breakdown by `topic` 2,163 B in 32 to 34 ms, by `intent` 2,050 B in 39 to 41 ms, by `country` 2,041 B in 41 to 48 ms, by `engine` 2,250 B in 38 to 43 ms; `ai/competitors` plain 7.7 kB in 43 ms, with both blocks 50 ms, `overview/competitors` 4.1 kB in 34 ms (c5 C-21). The Overview is the summary request (rows built, to know the prompts in scope) plus its own reads, so its time is the summary's.
- **Citation rows.** The rows of `GET {P}/ai/citations` gain `quote` (string or null; the same member, text and cap as `CitationOut.quote` of the answer detail, null for ChatGPT and for rows stored before migration 0024), read by the statement that lists the rows: the list sends the same 7 statements as before.
- **Not built, with its owner.** `ci` (declared on `AiMetricValue`, never returned; the web keeps the Wilson interval, R8; WP-58), `delta` and `MetricComparison` (`previous` stands beside the value; WP-58), `version_boundaries` and annotations (WP-38), `granularity` day and month, `vocabulary_id` and `depth`, the `ai.sentiment` keys and every other S2 key (recommendation, structured rank, prominence, sentiment: WP-54), categories on source rows (WP-60), the SEO half of `overview/competitors` (`seo` and `seo_other_domains` are declared and never returned: SEO share of voice needs the CTR model and the keyword volumes of doc 09 section 7, built nowhere; decision D13) and `overview/seo` and `overview/changes` (`activity.key_changes` needs STATS-06, WP-58). Doc 19's overview tiles A9 (top 3) and A11 (prominence) are not returned.
- **Rows closed.** CF-16, BE-METRICS-08 to 11, BE-REPORTS-01, BE-COMPETITORS-03 and 05, BE-REPORTS-03 (its SEO remainder named above) and BE-METRICS-24 (the card read map of c8 C-14, remainders categories and key changes). Rows confirmed, not rebuilt: BE-COMPETITORS-01 and 02. Proving tests: `test_the_overview_numbers_are_the_summary_total_cells` and `test_the_api_document_has_the_seven_routes` (CF-16); `test_the_overview_has_the_tiles_of_the_note_in_order_for_each_engine` and `test_chatgpt_mention_rate_anchor` (BE-METRICS-08); `test_a_key_gives_one_value_per_engine_and_an_average_with_two` and `test_an_unknown_key_is_404_unknown_metric` (BE-METRICS-09); `test_the_points_are_the_summary_total_points` and `test_granularity_week_is_the_default_and_day_is_422_not_built` (BE-METRICS-10); `test_the_topic_breakdown_equals_the_summary_topic_rows` and `test_the_intent_breakdown_groups_by_intent_and_equals_a_hand_reduce` (BE-METRICS-11); `test_every_overview_card_has_a_read_that_answers_with_the_fields_it_needs` and `test_the_card_read_table_of_the_note_is_the_test_table` (BE-METRICS-24); `test_overview_ai_answers_the_body_of_the_metrics_overview` (BE-REPORTS-01); `test_the_rows_are_the_tracked_entities_of_the_project_own_first` and `test_BE_COMPETITORS_01_tracked_entities_with_role_track_ai_and_colour` (BE-COMPETITORS-01); `test_mention_rate_and_share_of_voice_are_the_summary_entity_cells` and `test_BE_COMPETITORS_02_per_entity_cells_of_every_prompt_topic_and_engine` (BE-COMPETITORS-02); `test_each_entity_has_a_row_per_engine_with_the_four_metrics` and `test_the_top_competitor_flag_is_per_engine` (BE-COMPETITORS-03); `test_BE_COMPETITORS_05_lost_prompts_are_the_prompts_the_summary_keeps_for_lost_to` and `test_lost_prompts_are_sorted_by_importance_then_lost_answers_then_text` (BE-COMPETITORS-05); `test_BE_REPORTS_03_one_row_per_tracked_entity_with_share_of_voice_and_mention_per_engine` (BE-REPORTS-03). The scope guards of all seven routes (another project and another workspace never counted, branded prompts left out by default, the term subtree, a foreign or deleted project `404`) are `test_metrics_scope_guards.py`; the 92 day cap is `test_a_window_is_at_most_92_days_and_in_order`. The API document and the web client were regenerated three times, not once: in the contract push (`1ee36c2b`), in its review fixes (`45864845`) and with `lost_prompts_clear_total` and the wording fixes of the competitors fields (`b2d666cf`, `e7a0c758` on the branch); the later builds changed no shape.

#### 3.7.10 Claims (reserved schema, Phase 15)

`ai.claims` and `ai.claim_occurrences` exist in doc 04 section 8.6 but are not populated before Phase 15. The routes below are registered only when the `claims` feature flag is on; before that they return `404 not_found` and are absent from the published OpenAPI document.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/ai/claims` | `data:read` | `filter[entity_id]`, `filter[claim_type_in]`, `filter[polarity_in]`, `filter[status_in]`; `sort` (`-occurrence_count`, `-last_seen_at`) | `Page<{ claim_id, entity: EntityRef, claim_text, claim_type, polarity, first_seen_at, last_seen_at, occurrence_count, status, contradicts_claim_id }>` | cursor | | 15 |
| GET | `{P}/ai/claims/{claim_id}` | `data:read` | none | `One<{ claim, occurrences: Array<{ observation_id, observed_at, engine_code, evidence_span: [number, number], excerpt, supporting_citation: CitationRow \| null, confidence }> }>` | no | | 15 |
| PATCH | `{P}/ai/claims/{claim_id}` | `entities:write` | `{ status: 'unreviewed' \| 'accurate' \| 'inaccurate' \| 'outdated' \| 'disputed' }` | `One<Claim>`; audit-logged | no | | 15 |

**As built (AI visibility WP-03, 2026-11-13): contract pack.** 14 routes are published and answer
`501 not_implemented` after their access checks (`backend/src/idraft/api/stubs.py`): `POST
{P}/prompts/bulk-update` (`prompts:write`), `GET {P}/ai/limits`, `GET {P}/runs/{run_id}/ai-coverage`,
`GET {P}/ai/collection/daily`, `GET {P}/ai/sources/changes`, `GET {P}/ai/annotations` (all `data:read`),
`GET` and `POST {P}/notes` and `DELETE {P}/notes/{note_id}` (`data:read`, then `notes:write`), `GET
{W}/layouts/{screen}` and `PUT` and `DELETE {W}/me/layouts/{screen}` (any member), `PUT` and `DELETE
{W}/layouts/{screen}/default` (`layouts:manage`). The same `notes:write` guards the notes of a page,
which are built and live under `{P}/internal-links/pages/{url_id}/notes`
(`backend/src/idraft/api/internal_links/page_note_routes.py`). A note's create and change bodies take an optional `mentions` (at most 20 of `{ type: page | user | issue | keyword, label, target }`; the label starts with `@`, 2 to 200 characters, one line; omitted on a change, the stored entries whose label is still in the text stay), and every note read carries `mentions`, each with `path` (a page's current path, else null). An entry whose label is not in the text is dropped. `422 validation_failed` lists each failing entry at `mentions[i].target` with `mention_target_unknown` (not a page of this project, a member of this workspace or a tracked keyword of this project) or at `mentions[i].type` with `mention_type_unavailable` (every `issue` entry until the Issues catalogue is installed). A note's file is sent first with `POST {P}/internal-links/pages/{url_id}/note-attachments` (`notes:write`, multipart, one part `file`, `201` with `{ id, name, size, content_type, is_image, url }`; `backend/src/idraft/api/internal_links/page_note_file_routes.py`). The type is decided by the content (an image, a PDF, a CSV or a text file); `413 payload_too_large` over 10 MB (`limit_bytes`), `415 unsupported_media_type` for anything else (a web page, an SVG, a script, an archive), `422` for an empty file, a missing `file` part or `quota_exceeded` (`limit`, `used`, `requested`; 1 GiB of note files per workspace, `core.workspace_quotas.max_note_file_bytes`), `503 storage_unavailable`. The body limit of that path is 11 MB. The file belongs to no note until a note names it: the note's create and change bodies take an optional `attachment_ids` (at most 5 ids; each must be a file this caller uploaded for this page and project that no note holds; on a change it is the exact list of the note's files afterwards, a file left out is marked removed for good, and omitted it leaves the files as they are). `422 validation_failed` lists a wrong id at `attachment_ids[i]` with `attachment_unavailable` and more than 5 at `attachment_ids` with `too_many_attachments`. The body may be empty only when the note holds a file; otherwise `422` at `body` with `body_required`. Every note read carries `attachments` (`{ id, name, size, content_type, is_image, url }`, oldest first), `edited_at` is set when the body, the kept mentions or the set of files changed, and the audit entries `page_note.created` and `page_note.updated` record `attachment_ids` with names and sizes. `GET {P}/internal-links/pages/{url_id}/note-attachments/{attachment_id}` (`data:read`) streams the stored bytes with the stored `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, max-age=3600`, and `Content-Disposition: inline` for PNG, JPEG, GIF and WebP and `attachment; filename="..."; filename*=UTF-8''...` for every other type. It is `404 not_found` for a file that is not attached, was removed, belongs to a deleted note (it comes back with the note on restore) or is of another page, project or workspace. A note's delete and restore do not touch its file rows, and no stored file is deleted from the bucket in this slice. 11 built operations gained optional additions that
answer `501` when used and change nothing when left out (the prompts summary additions were built by WP-12, see its As built paragraph above): the prompt list (`filter[prompt_type_in]`,
`filter[funnel_stage_in]`, `filter[importance_in]`, `filter[is_branded]`, `filter[is_active]=any`,
`sort`); the create members `is_branded`, `source`, `creation_method` and `generated_from` (also on the
items of `bulk-create`); `If-Match` on `PATCH {P}/prompts/{prompt_id}`; the lint body shape `items` and
member `language_code`; the bulk archive body shape `filter`; the prompts summary (`compare`,
`include=total`, `include=co_mentions`, `rows`, `filter[outcome]`, `filter[opportunity]`, `group_by`);
`include` and `min_support` on `sources/domains` and `sources/pages`; and `filter[country_iso]` on
`sources/domains`, `sources/pages`, `citations` and `fanout-queries`. New response fields are absent
from every response until their owner builds them. Shapes, error codes and choices:
docs/ai-visibility/contracts/README.md (one note per group) and plan
`docs/superpowers/plans/2026-11-13-ai-wp-03-contract-pack.md`.

#### Site footprint (WP-78, as built)

Twelve routes under `/workspaces/{w}/projects/{p}/ai/site-footprint`: overview, pages, page detail, prompts, prompt
detail, competition, first-party, brands (list, add, remove), refresh estimate and refresh. Reads need `data:read`,
refresh needs `runs:trigger`, brand changes need `projects:write`. Routes, states, error codes and spend gates are in
[docs/ai-visibility/site-footprint-as-built.md](ai-visibility/site-footprint-as-built.md).

### 3.8 Cross-channel (links Phase 6; matrix and pages 10a; 10b; diagnostics 15)

Keywords and prompts stay separate objects joined by `core.keyword_prompt_links` (doc 15 section 1). Only `active` links feed the matrix.

#### 3.8.1 Keyword to prompt links

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/keyword-prompt-links` | `data:read` | `filter[status_in]` (default `active,suggested`), `filter[link_type_in]`, `filter[keyword_id]`, `filter[prompt_id]`, `filter[confidence_gte]` | `Page<KeywordPromptLink>` | cursor | | 6 |
| POST | `{P}/keyword-prompt-links` | `prompts:write` | `{ keyword_id, prompt_id, is_primary? }` (`link_type = 'manual'`, `status = 'active'`) | `201 One<KeywordPromptLink>` | no | `409 duplicate` | 6 |
| PATCH | `{P}/keyword-prompt-links/{link_id}` | `prompts:write` | `{ is_primary?, status?: 'active' \| 'rejected' }`; setting `is_primary` clears the prompt's previous primary | `One<KeywordPromptLink>` | no | | 6 |
| DELETE | `{P}/keyword-prompt-links/{link_id}` | `prompts:write` | none | `204` | no | | 6 |
| POST | `{P}/keyword-prompt-links/decide` | `prompts:write` | `{ ids: Uuid[] (max 1,000), action: 'accept' \| 'reject' }` | `{ data: { updated } }` | no | | 10a |
| POST | `{P}/keyword-prompt-links/suggest` | `prompts:write` | `{ methods: Array<'cluster' \| 'semantic' \| 'fanout' \| 'ai_suggestion'>, prompt_ids?: Uuid[] }` (`ai_suggestion` from Phase 11, budgeted); Idempotency-Key required | `202 One<Job>` (`operation.kind = 'link_suggestion'`); results appear as `status = 'suggested'` | no | | 10a |

```ts
interface KeywordPromptLink { link_id: Uuid; keyword: Keyword; prompt: { prompt_id: Uuid; text: string };
                              link_type: 'exact_match' | 'manual' | 'generated' | 'semantic' | 'cluster' | 'ai_suggestion' | 'fanout';
                              confidence: number | null; is_primary: boolean; status: 'suggested' | 'active' | 'rejected';
                              method_version: number | null; created_by: UserRef | null; created_at: Iso }
```

#### 3.8.2 SEO and AI matrix, page intelligence, analyses

Matrix parameters (defaults from `ProjectSettingsV1.matrix`, doc 15 section 4.1): `location_id` (required), `device` (required), `window` (default `last_28d`), `ai_axis` (`mention_rate` default, `citation_rate`, `recommendation_rate`), `engine_codes` (default `chatgpt_web,gemini_web,google_ai_overview`), `seo_strong_lte` (10), `seo_weak_gt` (20), `ai_strong_gte` (0.5), `ai_weak_lte` (0.1), `min_observations` (4), plus keyword filters from 3.6.1. The resolved thresholds and AI axis definition are echoed in `meta.definition` so the UI can print them on the matrix.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/xch/matrix` | `data:read` | matrix params | `One<{ quadrants: Array<{ seo: 'strong' \| 'weak', ai: 'strong' \| 'weak', keywords: number, search_volume: number }>, near_threshold: number, insufficient: { seo: number, ai: number }, not_tracked_in_location: number, definition: MatrixDefinition }>` | no | | 10a |
| GET | `{P}/xch/matrix/rows` | `data:read` | matrix params, `filter[quadrant]` (`seo_strong_ai_strong`, `seo_strong_ai_weak`, `seo_weak_ai_strong`, `seo_weak_ai_weak`, `near_threshold`, `insufficient`), `sort` (`-search_volume` default, `organic_rank`, `ai_presence`) | `Page<MatrixRow>` (section 4.5) from `core.xch_keyword_weekly` plus the current week on demand | cursor | | 10a |
| GET | `{P}/xch/aio-citation-by-rank` | `data:read` | `window`, `device?`, `location_id?`, keyword filters, `include_keywords_for_bucket?` | `{ data: Array<{ bucket: '1' \| '2_3' \| '4_10' \| '11_20' \| '21_100' \| 'beyond', citation_rate: MetricValue }>, keywords?: Array<{ tracked_keyword_id, keyword, organic_rank: RankCell, cited_in_aio: boolean, competitors_cited: EntityRef[] }> }`; Wilson intervals (doc 15 section 5) | no | | 10a |
| GET | `{P}/pages` | `data:read` | `scope` (`owned` default, `third_party`), `window`, `sort` (`-citation_units`, `-keywords_ranking`, `-visibility_contribution`, `-gsc_clicks`), `filter[domain_id]`, `filter[term]` | `Page<PageRow>` | cursor | | 10a |
| GET | `{P}/pages/{url_id}` | `data:read` | `window`, `engine_codes?` | `One<PageIntelligence>`: sections `seo`, `ai_overview`, `ai_engines`, `mentions_associated`, `first_party` (Phase 12; each block with its own source label), each built from `MetricValue`s (doc 15 section 6) | no | | 10a |
| GET | `{P}/pages/{url_id}/series` | `data:read` | `window`, `granularity` (`week` default), `channels` (`seo`, `aio`, `chatgpt_web`, `gemini_web`, `google_ai_mode`, `gsc`, `ga4_ai_referrals`) | `{ data: Array<{ channel, series: MetricSeries }> }`; separate axes, never summed | no | | 10a |
| GET | `{P}/pages/insights` | `data:read` | `kind` (`ranks_not_cited`, `cited_weak_rank` in 10a; `third_party_influential_not_ranking` from Phase 13), `window`, `min_topic_observations?` (default 20) | `Page<{ url: UrlRef, keywords: Array<{ tracked_keyword_id, keyword, current: RankCell }>, citation_units, engines, topics }>` (doc 15 section 5) | cursor | | 10a |
| GET | `{P}/xch/matrix/clusters` | `data:read` | `vocabulary_id` (kind `topic` or `cluster`), `window`, `engine_codes`, `seo_strong_gte` (0.30), `seo_weak_lte` (0.05), `ai_strong_gte`, `ai_weak_lte` | `{ data: Array<{ term: Term, seo_visibility: MetricValue, ai_presence: MetricValue[], quadrant, keywords, prompts }> }` (doc 15 section 4.3) | no | | 10b |
| GET | `{P}/xch/competitors` | `data:read` | `window`, `engine_codes?`, `entity_ids?` | `{ data: Array<{ entity: EntityRef, seo_sov: MetricValue, seo_visibility: MetricValue, keyword_gap_counts: Record<string, number>, ai_sov: MetricValue[], recommendation_rate: MetricValue[], citation_share: MetricValue[], top_co_occurring_sources: DomainRef[], beats_own_in_both: number }> }` (doc 15 section 9) | no | | 10b |
| GET | `{P}/xch/domain-dominance` | `data:read` | `window`, `engine_codes`, `top_n?` (default 50) | `One<{ domains: Array<{ domain: DomainRef, seo_sov: MetricValue, ai_source_share: MetricValue[] }>, spearman: Array<{ engine_code, rho: number, n: number }>, top20_jaccard: Array<{ engine_code, value: number }> }>` | no | | 10b |
| GET | `{P}/xch/rank-citation-association` | `data:read` | `window` (min 8 weeks), `engine_code` (one per call, never pooled) | `One<{ groups: Array<{ group: 'improved' \| 'stable' \| 'declined', keyword_weeks: number, mean_delta_citation_next: MetricValue }>, within_keyword_spearman: MetricValue, caveats: string[] }>` (doc 15 section 5.1; `ci.method = 'bootstrap_cluster'`) | no | `422 window_too_small` | 10b |

```ts
interface MatrixDefinition { location_id: number; device: string; window: { from: Day; to: Day; timezone: string };
                             ai_axis: 'mention_rate' | 'citation_rate' | 'recommendation_rate'; engines: string[];
                             ai_presence_method: string;   // e.g. 'Equal-weight average of own mention rate on chatgpt_web, gemini_web, google_ai_overview (conditional on AIO present)'
                             thresholds: { seo_strong_lte: number; seo_weak_gt: number; ai_strong_gte: number; ai_weak_lte: number; min_observations: number } }
interface PageRow { url: UrlRef; role: 'own' | 'competitor' | 'third_party'; keywords_ranking: number; average_rank: MetricValue;
                    visibility_contribution: MetricValue; aio_citations: number; citation_units_by_engine: Record<string, number>;
                    retrieved_not_cited: number | null; gsc_clicks?: MetricValue; gsc_impressions?: MetricValue }
```

#### 3.8.3 Diagnostics and opportunities

Diagnostics return **evidence** and **hypotheses** as separate blocks. Hypotheses are rule-generated, each with `evidence_refs` pointing to the evidence items that triggered it; there is never a single causal sentence (doc 15 sections 7 and 8).

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/opportunities/keywords-to-prompts` | `data:read` | `window`, `min_aio_presence?` (0.5), `intent_in?` (default `commercial,transactional`) | `Page<{ tracked_keyword_id, keyword, search_volume, intent, aio_presence_rate: MetricValue, active_linked_prompts: 0 }>` (doc 15 section 5) | cursor | | 10b |
| POST | `{P}/opportunities/keywords-to-prompts/send-to-inbox` | `prompts:write` | `{ tracked_keyword_ids: Uuid[] (max 500), methods: Array<'template' \| 'llm'> }`; Idempotency-Key required | `202 One<Job>` (creates prompt candidates) | no | | 10b |
| GET | `{P}/opportunities/ai-first` | `data:read` | `window`, `engine_codes`, `kd_lte?` (30), `competitor_rate_gte?` (0.3), `own_rate_lte?` (0.1) | `Page<{ prompt_id, text, linked_keywords: Array<{ keyword_id, text, keyword_difficulty, search_volume }>, competitor_mention_rate: MetricValue, own_mention_rate: MetricValue }>` labeled "AI-first opportunities" | cursor | | 10b |
| GET | `{P}/opportunities/publishers` | `data:read` | `window`, `term_id?`, `engine_codes`, `min_reach?` (3) | `Page<{ domain: DomainRef, publisher: Publisher \| null, reach: number, opportunity: number, score: number, competitors_mentioned: EntityRef[], sample_observation_ids: BigId[], cited_titles: string[] }>` (doc 14 section 7; wording "Sources frequently cited in answers that mention competitors but not you") | cursor | | 13 |
| GET | `{P}/diagnostics/keywords/{tracked_keyword_id}` | `data:read` | `window` (default `last_90d`), `compare_days?` (30) | `One<KeywordDiagnostic>` | no | | 15 |
| GET | `{P}/diagnostics/prompts/{prompt_id}` | `data:read` | `window`, `engine_codes` | `One<PromptDiagnostic>` | no | | 15 |

```ts
interface EvidenceItem { evidence_id: string; kind: string; title: string; data: unknown; links: Record<string, string> }
interface Hypothesis { code: string; text: string; evidence_refs: string[]; label: 'hypothesis' }
interface KeywordDiagnostic {
  evidence: { rank_history: EvidenceItem; ranking_url_history: EvidenceItem; competitors_above: EvidenceItem; serp_composition: EvidenceItem;
              ai_overview: EvidenceItem; cannibalization: EvidenceItem; gsc?: EvidenceItem; linked_prompts: EvidenceItem; demand: EvidenceItem };
  hypotheses: Hypothesis[];      // codes: layout_change, ranking_url_changed, competitor_improved, demand_decreased, collection_anomaly
}
interface PromptDiagnostic {
  evidence: { rate_trends: EvidenceItem; competitor_rates: EvidenceItem; sources_now_vs_before: EvidenceItem; own_pages_lost: EvidenceItem;
              fanout: EvidenceItem; linked_keywords: EvidenceItem; model_changes: EvidenceItem; answer_examples: EvidenceItem };
  hypotheses: Hypothesis[];      // codes: own_source_lost, fanout_weak_rank, new_competitor_source, model_changed, within_normal_variation
}
```

### 3.9 Discovery (Phase 11)

Candidates land in an inbox; nothing is tracked or paid for daily until promoted (doc 08 section 5).

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/keyword-candidates` | `data:read` | `filter[status]` (default `new`), `filter[source_in]`, `filter[intent_in]`, `filter[search_volume_gte]`, `filter[keyword_difficulty_lte]`, `filter[location_id]`, `filter[language_code]`; `sort` (`-opportunity_score` default, `-search_volume`, `-gsc_impressions_28d`, `keyword_difficulty`, `-first_seen_at`) | `Page<KeywordCandidate>` | cursor | | 11 |
| POST | `{P}/keyword-candidates/decide` | `keywords:write` | `{ ids: Uuid[] (max 1,000), action: 'accept' \| 'reject' \| 'snooze' \| 'unsnooze', snooze_days?: number (default 30) }` | `{ data: { updated } }` | no | | 11 |
| POST | `{P}/keyword-candidates/promote` | `keywords:write` | `{ ids: Uuid[] (max 1,000), device: 'desktop' \| 'mobile' \| 'both', location_id?, depth_profile?, group_ids?, term_ids?, intent?, priority? }`; Idempotency-Key required | `{ data: { tracked_keyword_ids: Uuid[], skipped: Array<{ id, code }> } }`; status `tracked`; metrics fetch queued | no | `422 quota_exceeded` (nothing written) | 11 |
| POST | `{P}/keyword-candidates/create-prompts` | `prompts:write` | `{ ids: Uuid[] (max 500), methods: Array<'template' \| 'llm'> }`; Idempotency-Key required | `202 One<Job>` (prompt candidates, doc 11 section 5.3) | no | | 11 |
| POST | `{P}/keyword-candidates/uploads` | `imports:write` | multipart `file` (CSV, one keyword per row, max 5 MB) plus `options` `{ location_id, language_code }` | `202 One<Job>` (`source = 'manual'`) | no | | 11 |
| GET | `{P}/discovery-jobs` | `data:read` | `filter[status]?` | `Page<Run>` (workload `discovery`) | cursor | | 11 |
| POST | `{P}/discovery-jobs` | `runs:trigger` | `DiscoveryJobCreate`; Idempotency-Key required | `202 One<Run>` with `estimated_cost_usd`; `budget_blocked` when over budget | no | `429 manual_run_limit` | 11 |
| GET | `{P}/discovery-jobs/{run_id}` | `data:read` | none | `One<Run & { candidates_created: number, candidates_updated: number }>` | no | | 11 |
| POST | `{P}/keyword-clusters/compute` | `taxonomy:write` | `{ min_overlap?: number (default 4 of top 10), group?: Uuid }`; Idempotency-Key required | `202 One<Job>`; writes `cluster` terms with `source = 'auto_cluster'` (doc 08 section 2); no provider calls | no | | 11 |
| GET | `{P}/keyword-clusters` | `data:read` | `filter[source]?` (default `auto_cluster`) | `{ data: Array<{ term: Term, keywords: Array<{ tracked_keyword_id, keyword }>, mean_overlap: number }> }`; rename, merge and break through taxonomy routes | no | | 11 |

```ts
interface KeywordCandidate {
  candidate_id: Uuid; text: string; language_code: string; location_id: number; sources: string[]; source_details: Record<string, unknown>;
  search_volume: MetricValue | null; keyword_difficulty: number | null; cpc_usd: Usd | null; intent: string | null;
  ai_demand_estimate: MetricValue | null;              // is_estimate true, "Modeled AI demand"
  gsc_impressions_28d: number | null; gsc_avg_position: number | null; competitor_best_rank: number | null;
  opportunity: { score: number; components: { volume_term: number; intent_weight: number; kd_term: number; gap_bonus: number; gsc_bonus: number } };
  status: 'new' | 'accepted' | 'rejected' | 'snoozed' | 'tracked'; snoozed_until: Iso | null; data_as_of: Day; first_seen_at: Iso;
}
interface DiscoveryJobCreate {
  sources: Array<'labs_keyword_ideas' | 'labs_keyword_suggestions' | 'labs_related' | 'autocomplete' | 'competitor_ranked'
                 | 'domain_intersection' | 'paa' | 'related_searches' | 'gsc' | 'fanout'>;
  seeds?: string[]; competitor_entity_ids?: Uuid[]; location_id?: number; language_code?: string;
  limits: { max_items: number; max_cost_usd: string };      // hard cap checked against the price-book estimate
}
```

### 3.10 First-party integrations (GSC basic Phase 11; full Phase 12; logs V1.5)

A **connection** is one credential grant; an **integration** is one property on a connection (doc 18 section 3.1). One Google connection (`product = 'google'`) carries Search Console and GA4: one consent asks for both scopes, `Connection.access` is `{ gsc, ga4 }` from the granted scopes, and disconnect, re-auth and revocation act on the connection and the integrations of both kinds. Only `owner` and `admin` connect or disconnect (`integrations:manage`), and both actions are audit-logged. A connection is a credential of the whole workspace, so an admin limited to some projects neither lists, uses nor changes connections: the routes that do need an admin of every project.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| POST | `{P}/integrations/google/authorize` | `integrations:manage` fresh, session only | no body (`return_to` is not built: the callback always returns to the project's Google page); asks for `webmasters.readonly` and `analytics.readonly` together (Bing later has its own route) | `{ authorization_url, state_expires_at }`; state and PKCE verifier stored in Redis for 10 minutes, bound to session, workspace and project | no | | 11 |
| GET | `/api/v1/oauth/{provider}/callback` | public (state must match the caller's session) | `code`, `state`; `provider` in `google`, `bing` | `302` to `https://<domain>/<workspace>/<project>/integrations/google?connection_id=...` (`?error=<code>` on failure; `/?integration_error=invalid_state` when the project cannot be known); accepts the grant when at least one product scope is granted with a refresh token (`scope_denied` when neither), creates or updates `fp.connections` (`product = 'google'`) with the granted scopes, stores the refresh token in `ops.secrets` | no | `400 invalid_state` (redirect with error), `409 scope_denied` | 11 |
| GET | `{W}/connections` | `integrations:manage` | `filter[product]?` (`google`, `bing_wmt`, `cloudflare`), `filter[status]?` | `Page<Connection>` (`access: { gsc, ga4 }`) | offset | | 11 |
| POST | `{W}/connections` | `integrations:manage` fresh, session only | `{ product: 'cloudflare', api_token }` or `{ product: 'bing_wmt', api_key }` | `201 One<Connection>`; token validated (Cloudflare `settings` node, Bing `GetUserSites`) | no | `422 credential_invalid` | 12 |
| GET | `{W}/connections/{connection_id}/properties/gsc` | `integrations:manage` | none | `{ data: Array<{ external_property, label, property_type, permission_level, is_selectable, suggested_project_id, linked_project_id, overlap_warning }> }` | no | `409 integration_reauth_required`, `409 integration_scope_missing` (Search Console not granted; Google is not asked), `503 google_unavailable` | 11 |
| GET | `{W}/connections/{connection_id}/properties/ga4` | `integrations:manage` | none | `{ data: Array<{ external_property, label, account_id, account_label, property_type, linked_project_id }> }` from the Analytics Admin API `accountSummaries.list`, by account then name; `property_type` in `ordinary`, `subproperty`, `rollup`, `unspecified` | no | `409 integration_reauth_required`, `409 integration_scope_missing`, `503 google_unavailable` | 11 |
| POST | `{W}/connections/{connection_id}/reauthorize` | `integrations:manage` fresh, session only | `{ return_to? }` | `{ authorization_url, state_expires_at }` | no | `422 not_oauth` | 11 |
| DELETE | `{W}/connections/{connection_id}` | `integrations:manage` fresh | `delete_imported_data?` (query, default `false`) | `202 One<Connection>` status `revoked`; token revoked at provider, secret destroyed, schedules disabled; data purge job when requested | no | | 11 |
| GET | `{P}/integrations` | `data:read` | none | `Page<Integration>` | offset | | 11 |
| POST | `{P}/integrations` | `integrations:manage` | `{ connection_id, kind, external_property, backfill?: { months: 1 to 16, search_types?: string[] }, settings?: { hourly?: boolean } }`; Idempotency-Key required | `201 One<Integration>` with `backfill_run` link (202 semantics for the backfill) | no | `409 duplicate` (property already connected in the workspace, FP-Q4), `422 property_not_accessible` | 11 |
| GET | `{P}/integrations/{integration_id}` | `data:read` | none | `One<Integration>` with `backfill_state` progress per type | no | | 11 |
| PATCH | `{P}/integrations/{integration_id}` | `integrations:manage` | `{ status?: 'active' \| 'disabled', settings? }` | `One<Integration>` | no | `409 integration_reauth_required` | 11 |
| DELETE | `{P}/integrations/{integration_id}` | `integrations:manage` fresh | `delete_data?` (query) | `204`, or `202` with a purge job when `delete_data=true` | no | | 11 |
| POST | `{P}/integrations/{integration_id}/sync` | `runs:trigger` | none | `202 One<Integration>`: records the request in `sync_requested_at` (under a row lock, so two presses cannot both pass) and the planner sends it within a minute; `refresh.state` is `pending` until a pass ends. Audit action `integration.sync_requested` | no | `404 not_found` (not the project's, or not `gsc` or `ga4`), `409 sync_pending` (a request is open and under 15 minutes old, or the first import is still running), `409 sync_unavailable` with `reason` in `disabled`, `reauth_required`, `property_error`, `project_paused`, `429 sync_cooldown` with `retry_after_seconds` and `Retry-After` (the last pass ended under 5 minutes ago) | 11 |
| POST | `{P}/fp-imports/upload-url` | `imports:write` | `{ filename, content_type, bytes }` | `201 { upload_id, upload_url, expires_at }` | no | `413 payload_too_large` (50 MB) | 12 |
| POST | `{P}/fp-imports` | `imports:write` | multipart (`file` plus `options`) or `{ upload_id, options }`; `options = { report_kind: 'gsc_genai_search' \| 'gsc_genai_discover' \| 'bing_ai_performance' \| 'server_log', external_property, report_view, period_start, period_end, filters }`; Idempotency-Key required | `202 One<FileImport>` | no | `409 duplicate` (same `file_sha256`: returns the existing import), `422 grain_not_daily` | 12 |
| GET | `{P}/fp-imports` | `data:read` | `filter[report_kind]`, `filter[status_in]` | `Page<FileImport>` | cursor | | 12 |
| GET | `{P}/fp-imports/{import_id}` | `data:read` | none | `One<FileImport>` with `validation_report` and a 20-row preview when `needs_mapping` | no | | 12 |
| POST | `{P}/fp-imports/{import_id}/mapping` | `imports:write` | `{ column_mapping, filters? }` | `202 One<FileImport>` | no | `409 invalid_state_transition` | 12 |
| DELETE | `{P}/fp-imports/{import_id}` | `imports:write` | none | `202`; status `deleted`, rows removed, R2 evidence deleted | no | | 12 |
| POST | `/api/v1/ingest/logs` | `fp:logs:write` (API key only) | `Content-Type: application/x-ndjson`, optionally `Content-Encoding: gzip`; header `X-Integration-Id`; max 10 MB per batch | `202 { file_import_id, lines_received }` | no | `413 payload_too_large` | V1.5 |

`Integration.refresh` (GSC and GA4 properties only, otherwise absent): `{ state: 'idle' | 'pending' | 'stalled' | 'failed' | 'importing', requested_at, last_attempt_at, data_through, fresh_through, next_sync_at, retry_after, cooldown_until }`. `pending` runs from a press until a pass ends; it becomes `stalled` after 15 minutes, which lets a person ask again. The route and the read decide with the same function (`api/integrations/refresh.py`). For Search Console `data_through` is the latest final day and `fresh_through` the newest day after it stored as fresh (Google may still change it); `fresh_through` is null when there is none and always null for GA4.

The per-URL Search Console routes (tracked pages and one page's numbers) are specified in [the page search and monitoring design of 2026-11-26](superpowers/specs/2026-11-26-page-search-and-monitoring-design.md) sections 7 and 9 and are the seven `{P}/fp/tracked-pages*` and `{P}/fp/page-search/*` rows below. They replace the `{P}/page-performance/*` routes of [32-page-performance.md](32-page-performance.md) section 8.

First-party metrics (doc 18 section 11.4). Every value is a `MetricValue` with `observation_class: 'first_party'`, `is_estimate: false`, `source`, `data_origin`, `data_state`, `coverage`. They are never combined with synthetic metrics in one value.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/fp/metrics/{metric}` | `data:read` | `metric` in `fp.gsc_clicks`, `fp.gsc_impressions`, `fp.gsc_ctr`, `fp.gsc_avg_position`, `fp.gsc_hidden_query_share`, `fp.gsc_genai_impressions`, `fp.bing_ai_citations`, `fp.bing_ai_cited_pages`, `fp.bing_ai_citation_share`, `fp.ai_referral_sessions`, `fp.ai_referral_key_events`, `fp.ai_crawl_requests`, `fp.ai_user_fetches`; `window`, `integration_id?`, `search_type?` (default `web`), `filter[url_id]`, `filter[query_hash]`, `filter[country_iso3]`, `filter[device]`, `classifier?` (`both` default), `filter_hash?` (required for imported Bing and gen AI metrics when several filters exist) | `{ data: MetricValue[] }` (two values for `classifier=both`) | no | `422 filter_hash_required`; GSC position with fewer than 20 impressions returns `value: null` with `suppressed_reason: 'below_min_impressions'` (doc 18 section 10) | 12 |
| GET | `{P}/fp/metrics/{metric}/series` | `data:read` | as above plus `granularity` | `{ data: MetricSeries[] }`; provisional days flagged per point (`is_partial`) | no | | 12 |
| GET | `{P}/fp/gsc/queries` | `data:read` | `window`, `integration_id?`, `filter[matched]`, `filter[q]`, `sort` (`-clicks`, `-impressions`, `avg_position`) | `Page<{ query_hash, query_text, clicks, impressions, ctr: MetricValue, avg_position: MetricValue, matched_keywords: Array<{ keyword_id, tracked_keyword_ids }> }>` | cursor | | 11 |
| GET | `{P}/fp/gsc/pages` | `data:read` | `window`, `search_type?`, `sort` | `Page<{ url: UrlRef, clicks, impressions, ctr: MetricValue, avg_position: MetricValue, data_state }>` from `fp.gsc_page_daily` (page totals include anonymized queries) | cursor | | 12 |
| GET | `{P}/fp/ai-referrals` | `data:read` | `from`, `to` (at most 92 days), `compare` (`none` default, `previous_period`, `previous_year`), `compare_from`, `compare_to` (both or neither), `group_by` (`assistant` default, `origin`; `landing_page` answers `422 not_available`), `classifier` (`both` default, `ga4_ai_assistant_channel`, `own_rules`) | `{ data: Array<{ key, ga4_ai_assistant_channel: AiReferralValue \| null, own_rules: AiReferralValue \| null, difference: number \| null }>, meta: { connected, collected_through, collected_since, last_success_at, window, compare_window, window_collected, rules_version, lower_bound, notes } }`; `AiReferralValue` is `{ sessions, engaged_sessions, key_events, previous }` with `previous` null unless the compared window is fully collected; `sessions` and `engaged_sessions` are null, never 0, when the rows hold no count; empty `data` with `window_collected: true` is zero AI sessions (doc 18 section 7.3; built by WP-69, as built in [ai-visibility/contracts/fp-ai-referrals.md](ai-visibility/contracts/fp-ai-referrals.md)) | no | 404, 403, 422 `validation_failed`, `window_too_large`, `not_available` | 12 |
| GET | `{P}/fp/traffic` | `data:read` | `from`, `to` (project-local days, both included, at most 92, default the 28 days ending today), `group_by` (`channel` default, `source`, `landing_page`), `limit` (1 to 100, default 25) | `{ data: { totals: TrafficValue \| null, series: Array<{ day, channel_group, sessions, partial }>, rows: Array<{ key, channel_group, source, medium, url_id, url, sessions, engaged_sessions, key_events, revenue, previous }> }, meta: { connected, last_success_at, data_through, traffic_since, landing_pages_through, partial_date, window, totals_window, compare_window, window_collected, groups_total, time_zone, notes } }`; `TrafficValue` is `{ sessions, engaged_sessions, key_events, revenue, previous }`; `key_events` and `revenue` are decimal strings with two decimals, `revenue` in the property's currency; `totals` and `rows` sum FINAL days only and over all pages (`landing_url_id = 0`, never by adding pages), `series` covers the whole window by channel and flags the property's current day `partial`; `totals_window` is the window cut at the last final day, `compare_window` the same number of days just before it, `previous` null unless that window is fully collected (`traffic_since`); `rows` are the `limit` largest groups by visits, `groups_total` all that have a row; answers `200` with `connected: false` and no rows when the project has no live GA4 integration (doc 18 section 7.7) | no | 404, 403, 422 `validation_failed`, `window_too_large` | 12 |
| GET | `{P}/fp/ai-crawlers` | `data:read` | `window`, `group_by` (`bot`, `bot_class`, `path`, `status_class`), `origin` (`cloudflare`, `server_logs`) | `{ data: Array<{ key, requests: MetricValue, verification_mix?: Record<'verified' \| 'unverified' \| 'spoofed', number> }>, meta: { label: 'claimed user agent' \| 'verification mix', gaps: Day[] } }` | no | | 12 |
| GET | `{P}/fp/bing-ai` | `data:read` | `report_view`, `filter_hash?`, `window?` | `One<{ filters: Record<string, unknown>, rows: unknown[], badge: 'sampled_by_bing' }>`; rows with different `filter_hash` never merged | no | | 12 |
| GET | `{P}/fp/genai-impressions` | `data:read` | `surface` (`search`, `discover`), `view` (`dates`, `pages`, `countries`, `devices`), `filter_hash?` | `One<{ filters, rows, note: 'Impressions only; imported file; already inside Web totals' }>` | no | | 12 |
| GET | `{P}/fp/tracked-pages` | `data:read` | `from`, `to` (Pacific Time days, both included, at most 92; `to` is cut to the last final day; with neither, the last full calendar month that ends on or before the last final day), `compare` (`previous_period` default, `previous_year`, `none`) | `{ data: Array<TrackedPageRow>, meta: { state, property, final_through, window, compare_window, limit, tracked } }`; at most 200 pages, no paging, ordered by path. A `TrackedPageRow` is `{ url_id, url, path, title, tier_id, added_at, history: 'ready' \| 'loading', current, previous, health, queries, cannibalization, trend }`; a `loading` row has no `current`, `previous`, `health` or `trend`. `queries` is `{ value, previous, capped }`, the stored count of different queries Google reports for the period and for the compared period, read from stored counts only and null for a period with none stored. `cannibalization` is reserved and always null until the Cannibalization feature fills it. With `not_connected` or `pending` the pages are listed and every number is null | no | `422 window_too_large` | 11 |
| GET | `{P}/fp/tracked-pages/ids` | `data:read` | none | `{ data: UrlId[], meta: { limit } }`: the url ids of the tracked pages, at most 200, for the Tracked column of the page list | no | | 11 |
| POST | `{P}/fp/tracked-pages` | `projects:write` | `{ urls?: string[], url_ids?: UrlId[], dry_run? }`; each list at most 500; a path is read against the project's website and an address is parsed, never fetched | `{ data: Array<{ input, outcome, url_id, path }>, meta: { limit, tracked, added } }` with one outcome per input, in order: `added` (`ok` with `dry_run`), `already_tracked`, `invalid_url`, `wrong_host`, `not_crawled`, `over_limit` (a project tracks at most 200). `dry_run` checks without writing. Audit action `tracked_page.add` for a request that added pages | no | 404, 403, 422 `validation_failed` | 11 |
| POST | `{P}/fp/tracked-pages/remove` | `projects:write` | `{ url_ids: UrlId[] }`, at most 200 | `{ data: { removed } }`; the numbers stored for the pages are kept. Audit action `tracked_page.remove` when a page was untracked | no | 404, 403, 422 `validation_failed` | 11 |
| GET | `{P}/fp/tracked-pages/suggestions` | `data:read` | none | `{ data: Array<{ url_id, url, path, title, clicks_28d, impressions_28d }>, meta: { state } }`: the 25 untracked pages with the most clicks in the last 28 final days, from stored rows; empty unless the state is `ok`, `reauth_required` or `no_access` | no | | 11 |
| GET | `{P}/fp/page-search/{url_id}` | `data:read` | `from`, `to`, `compare` as for the tracked pages | `{ data: { url_id, url, path, title, tier_id, tracked, current, previous, health, series: SeriesPoint[], previous_series: SeriesPoint[] }, meta: { state, property, final_through, window, compare_window, history_from, retry_after, first_provisional_date } }`. The series has one point for every day of the period (`{ date, clicks, impressions, position, provisional }`); a day without a stored row has 0 clicks and impressions and no position, and every one of these points has `provisional: false`. When the period ends on the last final day (`meta.final_through`), the series goes on with one point for each fresh day after it, oldest first: days Search Console has not finalised, stored with `data_state = 'all'`, each with `provisional: true`, so the series is longer than the period. `meta.first_provisional_date` is the first of them, and null when there is none (a period that ends before the last final day, such as the default last full month, has none). `current`, `previous` and `health` are sums of final days only and never include a fresh day. The first request for a page whose history is not stored fetches it from Google, once. When that cannot be done now (the budget of the installation is spent, Google is busy or does not answer, or the state is not `ok`) the answer is still `200` with `history_from`, `current`, `previous` and `health` null, both series empty, and `retry_after` in seconds when asking again can help | no | 404 `not_found` for a page that is not a page of the project, `422 window_too_large` | 11 |
| GET | `{P}/fp/page-search/{url_id}/breakdown` | `data:read` | `dimension` (`query`, `country`, `device`), `from`, `to`, `compare` as above | `{ data: Array<{ key, current, previous }>, meta: { state, property, final_through, window, compare_window, dimension, row_limit, truncated, coverage, fetched_at } }`; the rows of both periods under one key, most clicks first, with `current` or `previous` null for a key outside that period's stored rows. A period with no stored rows is fetched from Google, once, and stored (the query read asks for 25,000 rows and keeps 100). `coverage` is the stored rows' clicks over the page's clicks, null until the page's history is stored. With a state other than `ok` only stored rows are served | no | 404 `not_found`, `422 window_too_large`, `429 gsc_busy` (with `retry_after`), `503 google_unavailable` | 11 |
| GET | `/api/v1/fp/referrer-rules` | authenticated | `rule_set_version?` (default latest) | `{ data: Array<{ rule_id, match_field, match_type, pattern, assistant_code, operator, confidence }>, meta: { rule_set_version } }` | no | | 12 |
| GET | `/api/v1/fp/bot-registry` | authenticated | none | `{ data: Array<{ bot_code, ua_token, operator, bot_class, honors_robots, registry_version }> }` | no | | 12 |

```ts
interface Connection { connection_id: Uuid; product: 'gsc' | 'ga4' | 'bing_wmt' | 'cloudflare'; auth_method: 'oauth' | 'api_key' | 'api_token' | 'service_account';
                       subject_label: string | null; scopes: string[]; status: 'active' | 'reauth_required' | 'revoked' | 'error';
                       connected_by: UserRef | null; connected_at: Iso; last_refresh_at: Iso | null; last_error_code: string | null; integration_count: number }
interface Integration { integration_id: Uuid; connection_id: Uuid | null; kind: 'gsc' | 'bing_wmt' | 'ga4' | 'cloudflare' | 'server_logs';
                        external_property: string; status: 'active' | 'reauth_required' | 'disabled' | 'error'; last_success_at: Iso | null;
                        last_error: string | null; backfill_state: Record<string, unknown>; sync_paused_since: Iso | null; created_at: Iso;
                        // built: the pull's progress, for `kind = 'gsc'` (null for other kinds); read by the sync strip
                        sync: { phase: 'pending' | 'backfilling' | 'synced'; window_start: Day | null; window_end: Day | null; covered_from: Day | null;
                                days_stored: number; rows_stored: number; consecutive_failures: number; retry_after: Iso | null;
                                next_sync_at: Iso | null } | null }
interface FileImport { import_id: Uuid; report_kind: string; origin: 'upload' | 'logpush' | 'agent' | 'api'; external_property: string;
                       report_view: string | null; period_start: Day | null; period_end: Day | null; filters: Record<string, unknown>;
                       filter_hash: string; filter_source: 'file_metadata' | 'user_declared' | 'both_matched' | 'not_applicable';
                       original_filename: string | null; file_format: string; bytes: number; parser_version: number;
                       status: 'uploaded' | 'needs_mapping' | 'validating' | 'imported' | 'rejected' | 'superseded' | 'deleted';
                       rows_total: number | null; rows_imported: number | null; rows_rejected: number | null; is_truncated: boolean;
                       validation_report: Record<string, unknown>; superseded_by: Uuid | null; uploaded_by: UserRef | null;
                       uploaded_at: Iso; imported_at: Iso | null; operation: Operation }
```

### 3.11 Operations

#### 3.11.1 Providers and price book

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/providers` | `providers:manage` | none | `{ data: Array<{ provider_code, label, kind, status: 'active' \| 'paused' \| 'degraded', paused_reason, error_rate_1h: MetricValue, outstanding_tasks, last_success_at }> }` | no | | 4 |
| GET | `{W}/providers/{provider_code}/balance` | `providers:manage` | none | `One<{ balance_usd: Usd, trailing_14d_spend_usd: Usd, days_remaining: number \| null, checked_at: Iso, account: 'platform' \| 'workspace' }>` (doc 21 section 10 `balance_check`) | no | `422 balance_not_supported` | 4 |
| POST | `{W}/providers/{provider_code}/pause` | `providers:manage` | `{ reason }` | `One<ProviderStatus>`; tasks stay `pending` (doc 21 section 6) | no | | 4 |
| POST | `{W}/providers/{provider_code}/resume` | `providers:manage` | none | `One<ProviderStatus>` | no | | 4 |
| GET | `{W}/price-book` | `costs:read` | `filter[provider_code]`, `filter[endpoint]`, `valid_at?` (default today) | `Page<{ price_id, provider_code, endpoint, price_unit, unit_price_usd: Usd, conditions, valid_from, valid_to, source_url, verified_at }>`; estimates only (doc 04 section 11.1) | offset | | 3 |

Bring-your-own provider credentials per workspace are post-MVP (doc 05 section 4) and not in this catalog.

#### 3.11.2 Costs and budgets

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/costs` | `costs:read` | `from`, `to`, `group_by` (comma list of `project`, `workload`, `provider`, `endpoint`, `engine`, `day`, `channel`), `filter[project_id]`, `filter[workload_in]`, `filter[provider_code]` | `{ data: Array<{ keys: Record<string, string>, cost_usd: Usd, request_count: number, subjects: number }>, meta: { total_cost_usd, cost_sources: Record<'provider_reported' \| 'computed_from_tokens' \| 'price_book_estimate', Usd> } }` from `ops.cost_daily` | no | | 3 |
| GET | `{W}/costs/unit-costs` | `costs:read` | `month` (`YYYY-MM`), `filter[project_id]?` | `{ data: Array<{ project_id, per_tracked_keyword_month: Usd, per_serp_check: Usd, per_active_prompt_month: Usd, per_ai_observation: Usd, per_engine: Record<string, Usd>, extraction_llm_usd: Usd }> }` | no | | 4 |
| GET | `{W}/costs/forecast` | `costs:read` | `month`, `filter[project_id]?` | `{ data: Array<{ project_id, workload, estimated_cost_usd: Usd, method: 'price_book_x_schedules', is_estimate: true }> }` | no | | 4 |
| GET | `{W}/budgets` | `costs:read` | `filter[project_id]?` | `Page<Budget>` | offset | | 1 |
| POST | `{W}/budgets` | `budgets:manage` | `{ project_id?, workload, limit_usd, soft_limit_pct?, action_on_hard? }` | `201 One<Budget>` | no | `409 duplicate` | 1 |
| PATCH | `{W}/budgets/{budget_id}` | `budgets:manage` | `{ limit_usd?, soft_limit_pct?, action_on_hard? }` | `One<Budget>` | no | | 1 |
| DELETE | `{W}/budgets/{budget_id}` | `budgets:manage` | none | `204` | no | | 1 |
| GET | `{W}/budgets/status` | `costs:read` | `month?` | `{ data: Array<{ budget: Budget, spent_usd: Usd, committed_estimate_usd: Usd, pct_used: number, state: 'ok' \| 'soft_exceeded' \| 'hard_exceeded', blocked_runs: number }> }` | no | | 3 |

```ts
interface Budget { budget_id: Uuid; project_id: Uuid | null; workload: 'seo_rank' | 'ai_prompt' | 'keyword_research' | 'ai_benchmark' | 'extraction_llm' | 'first_party' | 'all';   // budget groups, doc 04 section 11.4.1
                   period: 'month'; limit_usd: Usd; soft_limit_pct: number; action_on_hard: 'pause' | 'alert_only'; created_at: Iso }
```

**As built (step 5, costs).** `GET {W}/costs` takes `from` and `to` as UTC days from 2000 to 2100, both included, a period of at most 366 days (`422 validation_failed` with `range_invalid` or `range_too_long` at `to`). `group_by` is a comma list (repeats are dropped); without it there is one total row, and with no cost there are no rows. Keys are strings: `project` is the project id, `day` is `YYYY-MM-DD`, `engine` is `''` for costs without one, and `channel` comes from the workload. Rows are most expensive first. The rows come from the rollup (`ops.cost_daily`: today and yesterday recomputed every hour at minute 7, and the last 35 days every night at 01:37, so a day missed while the worker was down is counted the next night), so they can be an hour behind; `meta.cost_sources` is summed from the cost events of the period and names every source. `subjects` adds up the distinct subjects of each day, provider, endpoint, workload and engine, so a subject collected on two engines counts twice in a total. Money has six decimal places. Costs without a project (platform overhead) are not shown; doc 04 section 11.4 rolls them up under the all-zero project, which waits for the first writer of such costs. A deleted project's costs stay in the report and in `filter[project_id]`. A member limited to some projects sees their costs only, and a `filter[project_id]` outside them is `404`. `GET {W}/budgets/status` reads spend from the cost events of the month (UTC); `committed_estimate_usd` is what runs under way are still expected to spend, this month only; `pct_used` has one decimal place (100 for a limit of 0, which blocks every run); `state` is `hard_exceeded` from the limit and `soft_exceeded` from its soft share, by spend alone, whatever `action_on_hard` is; `blocked_runs` counts the runs the budget blocked when they were planned, by the month they were blocked in (a run under way that a budget only holds back is not counted). `month` is `YYYY-MM` from 2000 to 2100. A budget with no group shows `workload: 'all'`. A member limited to some projects sees those projects' budgets only, not the workspace's. `GET {W}/price-book` is the platform's price book, the same in every workspace, ordered by provider, endpoint and unit; `valid_at` defaults to today (UTC).

**As built (AI visibility WP-30, 2026-11-14): runs, costs, budgets and collection health.** The notes above stay true where this one does not change them. Eight routes were `501` stubs of WP-03 and are built (code `backend/src/idraft/api/operations/`, schemas `backend/src/idraft/api/schemas/ai_collection.py` and `budgets.py`, contract notes `docs/ai-visibility/contracts/c3-collection.md` and `budgets-costs.md`, plan `docs/superpowers/plans/2026-11-14-ai-wp-30-runs-costs.md`). No migration and no new table. Money is `Decimal` end to end and rounded once, to six places, by `money()`; nothing is a float.

*AI coverage of a run, `GET {P}/runs/{run_id}/ai-coverage` (`data:read`).* For a run of workload `ai_prompt`, one entry per engine that has a planned task (an engine with none is absent): `planned` is the run's tasks whose status is not `cancelled` or `skipped_cached`; `observed` is the planned tasks that have a current answer (`superseded_by IS NULL`), so it is `valid` plus `invalid_by_status`; `valid` is answers with status `complete` or `partial` (the rule of every other AI rate, doc 07 section 5.5), and `partial` says how many of those were partial; `invalid_by_status` is `{ empty, refused, error }` and no longer names `partial`. `valid_rate` is a `MetricCell`: `numerator` valid, `denominator` planned (not observed, so an answer that never arrived is a miss), `n_observations` observed, and `value` is null when nothing was planned, never 0. `missing` lists every planned task with no current answer, in any task status (a run in progress shows its tasks as missing with their status), ordered by prompt, engine, location (nulls last) and replicate; it has no cap. A run of another workload is `422 not_an_ai_run` (class `NotAnAiRunError`). The order is 401, 404 (workspace, project, or a run that is not in the project), 403, 422 of the path, then `not_an_ai_run`. The three statements (the run, one grouped count per engine joined to the current answers, the missing list) run in one `REPEATABLE READ` snapshot, so the counts and the list agree on a run in progress, and their number does not depend on the run's size. One rare case is not seen: a `complete` answer whose extraction hit `TooManyMatchesError` is stored `complete` with `is_valid` false, and coverage counts by observation status.

*Daily collection, `GET {P}/ai/collection/daily` (`data:read`).* `from` and `to` are project-local days (`projects.timezone`), both included; the default is the 28 days ending today in the project's zone, the longest is 92 (`422 window_too_large` with `limit_days: 92`), and `from` after `to` is `422 validation_failed` with field code `range_invalid` at `from` (the same `summary_dates` as the other AI reads). `filter[engine_code_in]` takes at most 3 codes. Rows are dense: one per day and engine, zero filled; `meta.engine_codes` is the filter when given, else the engines enabled on the project plus any engine that has a row in the window. `scheduled` counts the tasks (not cancelled, not skipped) of `ai_prompt` runs whose `scheduled_for` falls on that local day and engine, and is null when there is no such task, even if a blocked run exists that day (nothing is replayed from the schedules, so a day with no task is unknown, not 0). `answers`, `by_status` and `valid` count the current answers by the local day of `observed_at`. So `scheduled` is bucketed by the project-local day of `scheduled_for` while `answers` and `valid` are bucketed by the project-local day of `observed_at`, and a run that straddles midnight can show `valid` above `scheduled` on a day. `budget_blocked` counts runs, not answers: the `ai_prompt` runs with status `budget_blocked` by the local day of `completed_at`, on each engine the run asked for (`config_snapshot.selector.engine_codes`), else on every engine of the response; it is never summed across engines. `runs` is the distinct runs behind the day (those of the day's answers on that engine plus the blocked runs of the day), oldest first (run ids are time ordered). Five statements (the project zone, the enabled engines, planned, answered, blocked; four with an engine filter) whatever the number of days, engines or tasks, in one `REPEATABLE READ` snapshot.

*Budgets, `GET`, `POST` `{W}/budgets` and `PATCH`, `DELETE` `{W}/budgets/{budget_id}`.* The list needs `costs:read` and is an offset page (`filter[project_id]`), oldest first, in one statement (the count is joined to the page, so a page past the end still carries `total`). The writes need `budgets:manage` (owner, admin and billing; an editor, analyst or viewer is `403`). `POST` answers `201 One<Budget>`, `DELETE` answers `204`; unknown body members are refused. `limit_usd` is from 0 to 99999999999.99 with at most two places (a limit of 0 is valid and blocks every run of the group); `soft_limit_pct` is an integer from 1 to 100 and `action_on_hard` is `pause` or `alert_only`; when left out they are 80 and `pause`, the column defaults. `workload` is a budget group and `all` is stored as no group (NULL) and read back as `all`. `PATCH` changes only `limit_usd`, `soft_limit_pct` and `action_on_hard`, none null, and an empty body is `422`; the scope and the group cannot change (delete the budget and add another). A second budget for the same project (or the workspace), group and month is `409 duplicate`, judged by the table's `UNIQUE NULLS NOT DISTINCT` constraint inside a savepoint, so two workspace-level budgets of one group collide too; the same group in two projects is allowed. A `project_id` the workspace does not have, or a deleted project, is `422 validation_failed` with field code `project_unknown` at `project_id`. A member limited to some projects reaches the budgets of those projects only: a budget outside them (or the workspace's own) is `404` on `PATCH` and `DELETE` and absent from the list, a `filter[project_id]` outside them or naming no live project is `404`, and creating a budget with no project or for a project outside their scope is `404`, checked before the project is looked up. Each write is audited in its own transaction: `budget.created` (after), `budget.updated` (before and after) and `budget.deleted` (before), each with the snapshot `{ project_id, workload ('all' when none), limit_usd as a two-place string, soft_limit_pct, action_on_hard }`. Deleting a budget keeps the runs it blocked (`blocked_by_budget_id` becomes null, the run stays). A new budget shows at once in `budgets/status` and in the planner's verdict.

*Forecast, `GET {W}/costs/forecast` (`costs:read`).* One row per visible project that has live `ai_prompt` schedules and a price, for the UTC `month` (this month when left out): `estimated_cost_usd` is the number of windows its live schedules open in the month (the planner's own `occurrences_until`) times the price of one full run (`ai_prompt.select_subjects` over every prompt and engine, then `ai_prompt.estimate` on the schedule's queue), so a forecast and a planned run never disagree. `workload` is always `ai_prompt`, `method` is `price_book_x_schedules` and `is_estimate` is `true`: it is an estimate, never what is charged. Known limits: two of them over-forecast and one under-forecasts. The selector of each schedule is ignored (every schedule is priced as a full run), and schedules with overlapping windows are each priced in full, where the planner would leave out what an earlier window already asked; both put the figure above what is planned. A cron schedule is left out (the planner's rule model has no occurrence for it), so a project that uses one is forecast below what will run. A paused or deleted schedule adds nothing. A project with live schedules but no active prompts or no enabled engine has an empty run, which costs nothing by the price book, so it shows `0.000000` as a known cost. A project whose run has an engine with no price in the price book is left out, because an unknown price is not a forecast of 0. A `filter[project_id]` the caller does not reach is `404`. The statements are three workspace reads (the clock, the visible projects, the live schedules) and then a constant number per project: the planner's selection once and its price read once for each queue the project's schedules use. The forecast is not one grouped statement for the whole workspace, so the count grows with the number of projects, but not with the number of prompts or schedules.

*Unit costs, `GET {W}/costs/unit-costs` (`costs:read`).* One row per visible project, for the UTC `month`, from four grouped reads (the projects, the costed answers by project and engine, the `ops.cost_daily` spend by project and workload, the active prompts and tracked keywords) whatever the number of answers, prompts or projects. Every figure goes through one helper, `per_unit(total, count)`, which divides `Decimal`s and rounds once to the micro-dollar with the default (half-even) rounding, and returns null when the count is 0: a figure with nothing to divide by is null, never 0. `per_ai_observation` is the summed `ai.observations.cost_usd` of the month's current answers that have a cost, over their count; `per_engine` is the same for each of the three engines (null for an engine with no costed answer); `ai_answers_by_engine` is the count behind each figure, so a screen can say "from 148 answers" (this member is new, added to the shape above). `per_active_prompt_month` is the month's `ai_prompt` spend over active prompts (not archived, not deleted), `per_tracked_keyword_month` the `seo_rank` spend over active tracked keywords, `per_serp_check` the `seo_rank` spend over its provider requests, and `extraction_llm_usd` the `extraction_llm` spend; each is null when nothing was recorded for its workload in the month. A project with spend but no active prompts or keywords is null for the per-prompt and per-keyword figures too. A member limited to some projects sees their rows only, and a `filter[project_id]` outside them or the workspace is `404`.

*Money safety.* A budget is a cap and a forecast is an estimate. None of these routes starts a run, plans a task, enables an engine, changes a schedule or calls a provider: writing a budget stores a limit, and the collection planner (not these routes) judges its work against it.

*Not built:* a forecast for the other workloads (`seo_rank`, `keyword_research` and the rest return no row; the method would reuse each workload's planner estimate); a forecast that applies each schedule's own selector; and the real answer to the `+` and `%` question, which only a real provider call can give (the adapter is pinned and ready, see the WP-30 As built note in `docs/29-phase-roadmap.md`).

#### 3.11.3 Schedules

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/schedules` | `data:read` | `filter[workload]`, `filter[is_active]` | `Page<Schedule>` | offset | | 3 |
| POST | `{P}/schedules` | `schedules:write` | `ScheduleInput` | `201 One<Schedule>` | no | `422 invalid_cron`, `422 selector_empty` | 3 |
| GET | `{P}/schedules/{schedule_id}` | `data:read` | none | `One<Schedule>` | no | | 3 |
| PATCH | `{P}/schedules/{schedule_id}` | `schedules:write` | partial `ScheduleInput`; `next_run_at` is recomputed | `One<Schedule>`; audit-logged | no | | 3 |
| DELETE | `{P}/schedules/{schedule_id}` | `schedules:write` | none | `204`; runs keep `schedule_id` for history | no | `409 schedule_in_use` (integration schedules are removed by disconnecting) | 3 |
| POST | `{P}/schedules/{schedule_id}/pause` | `schedules:write` | `{ reason? }` | `One<Schedule>` (`is_active = false`) | no | | 3 |
| POST | `{P}/schedules/{schedule_id}/resume` | `schedules:write` | none | `One<Schedule>`; missed occurrences are not caught up (doc 21 section 3.1) | no | | 3 |
| GET | `{P}/schedules/{schedule_id}/preview` | `data:read` | `count?` (1 to 10, default 5) | `{ data: Array<{ window_start, window_end, subjects: number, tasks: number, estimated_cost_usd: Usd, budget_state }> }` | no | | 3 |
| POST | `{P}/schedules/preview` | `data:read` | `ScheduleInput` (unsaved) | same as above | no | | 3 |

```ts
interface ScheduleInput {
  workload: 'seo_rank' | 'ai_prompt' | 'ai_mode_keyword' | 'keyword_metrics' | 'discovery' | 'ai_benchmark' | 'gsc_sync' | 'bing_sync' | 'ga4_sync' | 'cloudflare_sync';   // task workloads, doc 04 section 11.4.1
  name: string; cadence: 'daily' | 'weekly' | 'monthly' | 'cron'; cron_expr?: string; timezone: string;
  window_start_local: string;               // 'HH:MM'
  window_hours: number;                     // 1 to 24
  weekday?: number; priority: 'high' | 'standard' | 'low'; provider_mode: 'standard_queue' | 'priority_queue' | 'live';
  selector: { all?: true; groups?: Uuid[]; terms?: Uuid[]; priority_lte?: number; panels?: Uuid[]; engines?: string[]; stale_days?: number };
}
interface Schedule extends ScheduleInput { schedule_id: Uuid; is_active: boolean; next_run_at: Iso; last_run_id: Uuid | null; created_at: Iso }
```

**As built (step 5, schedules).** The workloads offered are `keyword_metrics` and `seo_rank`; others are `422 validation_failed` with `workload_not_available` at `workload`. `cadence: 'cron'` is `cadence_not_supported` (the planner has no cron rule), so `invalid_cron` is never returned and `cron_expr` is not stored. `provider_mode` left out takes the workload's own: `live` for `keyword_metrics`, `standard_queue` for `seo_rank`. `keyword_metrics` takes provider mode `live` only and the selector members `stale_days`, `all`, `groups`, `terms`; `seo_rank` takes `standard_queue` or `priority_queue` (not `live`: a live check is check now, counted against the workspace's monthly live checks) and `all`, `groups`, `terms`, `priority_lte`, and its selector must name something (`selector_empty` at `selector`). Another provider mode is `provider_mode_not_supported`; another selector member is `selector_not_supported` at `selector.<member>`. A group of another project is `group_unknown` at `selector.groups`, and a term the project cannot use `term_unknown` at `selector.terms`; one deleted later simply stops matching. A group or term takes those under it, and given both, a keyword needs both. `all` with `stale_days` is `selector_conflict` at `selector.stale_days`, and `cron_expr` is `not_applicable`. `window_start_local` is a local `HH:MM`: one with seconds or an offset is refused. An unknown zone is `timezone_unknown` at `timezone`, as for projects. `next_run_at` is the next window start after now in the schedule's zone. A change of the rule (cadence, zone, time or day) computes it again, outside the period (local day, week or month) a window of the schedule already started in, so moving today's window later does not collect today twice; any other change leaves it alone, so a window that is due and not yet planned is still planned. Resume computes it again from now in the same way (missed windows are not caught up, and a period a window already ran in is not collected again). The routes of a deleted project's schedules and runs are `404`. A change of cadence drops the day the new cadence does not use; a weekly or monthly cadence without its day is `required` at `weekday` or `month_day`, and a day for a cadence that has none is `not_applicable`. The workload cannot be changed. Pausing a paused schedule and resuming an active one change nothing; the pause body is optional. The response's `selector` holds every member, null where it names nothing. The list is in creation order and leaves deleted schedules out. Deleting sets `deleted_at` and stops the schedule; while tracked keywords (archived ones included) name it, it is `409 schedule_in_use`, and a keyword that names a schedule holds it, so the two cannot cross. A deleted keyword brought back after its schedule was deleted comes back with no schedule. Audit actions: `schedule.created`, `.updated`, `.deleted`, `.paused` (with the reason), `.resumed`. The preview routes come later.

#### 3.11.4 Runs and tasks

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/runs` | `data:read` | `filter[project_id]`, `filter[workload_in]`, `filter[status_in]`, `filter[trigger_in]`, `from`, `to` | `Page<Run>` sorted `-created_at` | cursor | | 4 |
| GET | `{P}/runs` | `data:read` | same without project filter, plus `filter[schedule_id]` | `Page<Run>` | cursor | | 3 |
| GET | `{P}/runs/{run_id}` | `data:read` | none | `One<RunDetail>` | no | | 3 |
| POST | `{P}/runs/{run_id}/cancel` | `runs:trigger` for manual runs the caller created; `schedules:write` otherwise | `{ reason? }` | `One<Run>`; `pending` tasks become `cancelled`; submitted tasks are still fetched (already paid) | no | `409 invalid_state_transition` | 3 |
| GET | `{P}/runs/{run_id}/tasks` | `data:read` | `filter[status_in]`, `filter[provider_code]`, `filter[engine_code]` | `Page<Task>` | cursor | | 4 |
| POST | `{P}/runs/{run_id}/retry-failed` | `tasks:requeue` | `{ statuses: Array<'failed' \| 'dead'> }`; Idempotency-Key required | `202 One<Run>` | no | `409 invalid_state_transition` (run not terminal) | 4 |
| GET | `{W}/tasks` | `ops:read` | `filter[status_in]` (default `failed,dead`), `filter[project_id]`, `filter[provider_code]`, `filter[workload]`, `filter[last_error_code]` | `Page<Task>` sorted `-completed_at` | cursor | | 4 |
| POST | `{W}/tasks/{task_id}/requeue` | `tasks:requeue` | none | `One<Task>` (`pending`, `next_attempt_at = now()`); a SERP task submits a new provider task | no | `409 invalid_state_transition` | 4 |
| POST | `{W}/tasks/requeue` | `tasks:requeue` | `{ task_ids?: BigId[] (max 500), filter?: object }`; Idempotency-Key required | `{ data: { requeued, skipped } }` | no | | 4 |

`POST {W}/tasks/{task_id}/requeue` is the only requeue route (docs 20 and 21 use it), so the route follows the tenancy rule of doc 24 section 4.

**As built (step 5, runs).** `{P}/runs` takes `filter[schedule_id]`, `filter[workload_in]`, `filter[status_in]`, `filter[trigger_in]` (comma lists, or repeated) and `from`/`to` on `created_at` (with a zone; `to` is exclusive), newest first, and `meta.manual_runs_today` gives `{ used, limit }` for the day (UTC). `RunDetail.tasks_by_status` leaves out statuses with no task; `results.tracked_keyword_ids` names the tracked keywords of a run asked for by keyword (check now), and `observation_ids` comes with the AI step. Cancelling a planned or running run sets `status: 'cancelled'` with `status_reason: 'cancelled_by_user'` and audits `collection_run.cancelled` with the `reason`; the reconciler cancels its pending tasks within its next pass, and once the tasks the provider had have ended the run gets its counts and cost. Whoever holds `schedules:write` may cancel any run, and whoever holds `runs:trigger` the manual runs they asked for; anyone else is `403 forbidden`. A run that has ended is `409 invalid_state_transition`.

```ts
interface Run {
  run_id: Uuid; project_id: Uuid; schedule_id: Uuid | null; workload: string; trigger: 'schedule' | 'manual' | 'backfill' | 'retry';
  status: 'planned' | 'running' | 'completed' | 'completed_with_errors' | 'failed' | 'cancelled' | 'budget_blocked';
  window_start: Iso; window_end: Iso; tasks_total: number; tasks_succeeded: number; tasks_failed: number;
  estimated_cost_usd: Usd | null; actual_cost_usd: Usd | null; blocked_by_budget_id: Uuid | null;
  created_by: Actor | null; created_at: Iso; completed_at: Iso | null; operation: Operation;
}
interface RunDetail extends Run { tasks_by_status: Record<string, number>; config_snapshot: Record<string, unknown>;
                                  results?: { tracked_keyword_ids?: Uuid[]; observation_ids?: BigId[] } }   // manual runs: links to results
interface Task { task_id: BigId; created_at: Iso; run_id: Uuid; workload: string; subject_type: 'tracked_keyword' | 'prompt_version' | 'keyword' | 'integration' | 'seed_set';
                 subject_id: string; engine_code: string | null; location_id: number | null; replicate_index: number;
                 provider_code: string; provider_endpoint: string; provider_task_id: string | null; scheduled_for: Iso;
                 status: 'pending' | 'submit_unknown' | 'submitted' | 'ready' | 'fetched' | 'ingested' | 'failed' | 'dead' | 'cancelled' | 'skipped_cached';
                 attempts: number; next_attempt_at: Iso | null; cost_usd: Usd | null; last_error_code: string | null; last_error_message: string | null;
                 raw_payload_id: BigId | null }
```

#### 3.11.5 Alerts and outbound webhooks

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/alert-rule-types` | authenticated | none | `{ data: Array<{ rule_type, channel: 'seo' \| 'ai' \| 'ops', params_schema: JSONSchema, default_severity }> }` (doc 08 section 12.1, doc 11 section 10) | no | | 5 |
| GET | `{P}/alert-rules` | `data:read` | `filter[rule_type_in]`, `filter[is_active]` | `Page<AlertRule>` | offset | | 5 |
| POST | `{P}/alert-rules` | `alerts:write` | `AlertRuleInput` | `201 One<AlertRule>` | no | `422 invalid_params` (per `rule_type`), `404` for unknown webhook endpoint | 5 |
| GET | `{P}/alert-rules/{alert_rule_id}` | `data:read` | none | `One<AlertRule>` | no | | 5 |
| PATCH | `{P}/alert-rules/{alert_rule_id}` | `alerts:write` | partial `AlertRuleInput` | `One<AlertRule>` | no | | 5 |
| DELETE | `{P}/alert-rules/{alert_rule_id}` | `alerts:write` | none | `204` (events cascade per doc 04) | no | | 5 |
| POST | `{P}/alert-rules/{alert_rule_id}/test` | `alerts:write` | none | `{ data: { deliveries: Array<{ destination, status, http_status? }> } }` using a synthetic event labeled `test` | no | | 5 |
| GET | `{P}/alert-events` | `data:read` | `from`, `to`, `filter[rule_id]`, `filter[event_kind_in]`, `filter[severity_in]`, `filter[acknowledged]`, `filter[subject_type]`, `filter[subject_id]` | `Page<AlertEvent>` sorted `-occurred_at` | cursor | | 5 |
| POST | `{P}/alert-events/acknowledge` | `alerts:write` | `{ ids: BigId[] (max 500) }` | `{ data: { acknowledged } }` | no | | 5 |
| GET | `{P}/alert-digests` | `data:read` | `from`, `to` | `Page<{ digest_id, digest_mode, period_start, period_end, event_count, sent_at, channels, anomaly_hold: boolean }>` | cursor | | 5 |
| GET | `{P}/alert-digests/{digest_id}` | `data:read` | none | `One<{ digest, groups: Array<{ rule: AlertRule, events: AlertEvent[] }>, muted: Array<{ subject, rule_type, until }> }>` | no | | 5 |
| GET | `{W}/webhook-endpoints` | `alerts:write` | none | `Page<WebhookEndpoint>` (never the secret) | offset | | 5 |
| POST | `{W}/webhook-endpoints` | `alerts:write` | `{ name, kind: 'slack_incoming' \| 'custom', url, event_types?: string[] }` | `201 One<WebhookEndpoint & { signing_secret: string }>` (shown once; `custom` only) | no | `422 url_not_allowed` (SSRF rules, doc 24 section 7.3) | 5 |
| PATCH | `{W}/webhook-endpoints/{endpoint_id}` | `alerts:write` | `{ name?, url?, event_types?, is_active? }` | `One<WebhookEndpoint>` | no | `422 url_not_allowed` | 5 |
| DELETE | `{W}/webhook-endpoints/{endpoint_id}` | `alerts:write` | none | `204`; rules referencing it lose that destination | no | | 5 |
| POST | `{W}/webhook-endpoints/{endpoint_id}/test` | `alerts:write` | none | `{ data: Delivery }` (event type `webhook.test`) | no | | 5 |
| POST | `{W}/webhook-endpoints/{endpoint_id}/rotate-secret` | `alerts:write` fresh | `{ overlap_hours?: number (default 24, max 72) }` | `{ data: { signing_secret, previous_valid_until } }` | no | | 5 |
| GET | `{W}/webhook-endpoints/{endpoint_id}/deliveries` | `alerts:write` | `filter[status_in]` | `Page<Delivery>` | cursor | | 5 |
| POST | `{W}/webhook-deliveries/{delivery_id}/redeliver` | `alerts:write` | none | `202 One<Delivery>` (new attempt, same event id) | no | | 5 |

```ts
interface AlertRuleInput {
  name: string; rule_type: string;              // e.g. 'rank_drop', 'aio_citation_lost', 'ai_panel_change', 'ai_collection_degraded'
  scope: { groups?: Uuid[]; terms?: Uuid[]; tracked_keyword_ids?: Uuid[]; prompt_ids?: Uuid[]; panel_ids?: Uuid[];
           engine_codes?: string[]; min_priority?: number; device?: string; location_ids?: number[] };
  params: Record<string, unknown>;              // validated against the rule type's params_schema
  destinations: Array<{ type: 'in_app' } | { type: 'email'; recipients: 'workspace_admins' | 'project_members' | string[] }
                    | { type: 'slack_webhook'; webhook_endpoint_id: Uuid } | { type: 'webhook'; webhook_endpoint_id: Uuid }>;
  digest_mode: 'immediate' | 'hourly_digest' | 'daily_digest';   // 'immediate' only for critical rule types (doc 08 section 12.2)
  is_active?: boolean;
}
interface AlertRule extends AlertRuleInput { alert_rule_id: Uuid; channels: string[]; created_at: Iso }   // channels mirrors ops.alert_rules.channels
interface AlertEvent { alert_event_id: BigId; rule_id: Uuid; subject_type: string; subject_id: string; subject_label: string;
                       event_kind: string; severity: 'info' | 'warning' | 'critical'; evidence: Record<string, unknown>;
                       occurred_at: Iso; notified_at: Iso | null; digest_id: Uuid | null; acknowledged_by: UserRef | null; acknowledged_at: Iso | null }
interface WebhookEndpoint { endpoint_id: Uuid; name: string; kind: 'slack_incoming' | 'custom'; url_display: string;   // host plus masked path
                            event_types: string[]; is_active: boolean; disabled_reason: string | null; consecutive_failures: number;
                            secret_fingerprint: string | null; created_at: Iso }
interface Delivery { delivery_id: Uuid; event_id: Uuid; event_type: string; attempt: number; status: 'pending' | 'succeeded' | 'failed' | 'gave_up';
                     http_status: number | null; response_ms: number | null; next_attempt_at: Iso | null; created_at: Iso }
```

#### 3.11.5a Saved views (Phase 5)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{P}/saved-views` | `data:read` | `filter[screen]` | `Page<SavedView>` (own private views plus workspace views) | offset | | 5 |
| POST | `{P}/saved-views` | `views:write` | `{ screen, name, query_string, columns?, sort?, visibility, is_pinned? }` | `201 One<SavedView>` | no | `409 duplicate_name`; `403` for `visibility: 'workspace'` below editor | 5 |
| PATCH | `{P}/saved-views/{view_id}` | `views:write` (owner, or editor and above for workspace views) | partial input | `One<SavedView>` | no | | 5 |
| DELETE | `{P}/saved-views/{view_id}` | same as PATCH | none | `204` | no | | 5 |

Backed by `core.saved_views` (doc 04 section 11.6).

#### 3.11.5c Layouts (platform foundation phase)

Which cards and headline numbers a person sees on a screen ([layout customization design](superpowers/specs/2026-09-30-layout-customization-design.md)). Workspace-scoped: a layout is the same in every project.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/layouts/{screen}` | any member | none | `One<ResolvedLayout>` with `ETag` (personal, else team default, else `source: 'builtin'` with a null document) | no | `404` unknown screen | 1 |
| PUT | `{W}/me/layouts/{screen}` | any member, session only | `LayoutDocument`; `If-Match` when a personal layout exists | `One<ResolvedLayout>` | no | `422 validation_failed`, `412 precondition_failed` | 1 |
| DELETE | `{W}/me/layouts/{screen}` | any member, session only | none | `204` (back to the team or built-in default) | no | | 1 |
| PUT | `{W}/layouts/{screen}/default` | `layouts:manage` | `LayoutDocument`; `If-Match` when a team default exists | `One<ResolvedLayout>` | no | `422 validation_failed`, `412 precondition_failed` | 1 |
| DELETE | `{W}/layouts/{screen}/default` | `layouts:manage` | none | `204` | no | | 1 |

```ts
interface LayoutDocument { schema: 1; numbers?: NumberItem[]; cards?: CardItem[] }
interface NumberItem { id: string; metric: string; engine?: string }
interface CardItem { id: string; type: string; width?: 'third' | 'half' | 'two_thirds' | 'full'; options?: Record<string, string> }
interface ResolvedLayout {
  screen: string;
  source: 'personal' | 'team' | 'builtin';
  document: LayoutDocument | null;      // null when source is 'builtin': the web app holds the built-in default
  team_default_exists: boolean;
  updated_at: Iso | null;
  updated_by: { user_id: Uuid; name: string } | null;
}
```

`PUT` validates the screen, `schema`, that every card type and metric key is in the catalog for that screen, allowed widths, the limits (12 cards, 6 numbers) and the size (16 KB). The list of valid keys is JSON generated from the catalog in `packages/contracts`. Option contents are validated by the web app against each card type; the API checks only that `options` is a flat object of strings. Setting or removing a team default writes `ops.audit_logs` (`layout.default.set`, `layout.default.remove`). API keys cannot call these routes (section 2.1 rule 4). Backed by `core.layouts` (doc 04 section 11.6a).

**As built (AI visibility WP-11, 2026-11-13): layouts.** The five routes above are built (code `backend/src/idraft/api/layouts/`; table `core.layouts`, migration `0021_layouts`, doc 04 section 11.6a; contract note [c12a-layouts.md](ai-visibility/contracts/c12a-layouts.md)).

- Screens: the 12 keys of `LayoutScreen` (`overview`, `ai_overview`, `rankings`, `prompts`, `citations`, `sources`, `pages`, `inspector.keyword`, `inspector.prompt`, `inspector.page`, `inspector.citation` and, added by WP-11, `inspector.topic` for the topic drawer). Any other key that fits the path pattern is `404 not_found` on all five routes. A screen the catalog does not list yet takes only an empty document (no `numbers` and no `cards`); it can be read like any other.
- Order of answers on a write: `401`, `404` (not a member), `403` (`workspace_suspended` on a write in a suspended workspace, or a role without `layouts:manage` on the team routes), `422` (shape and bounds of the body), `404` (unknown screen), `422` (size and catalog), `412`.
- `GET` answers the caller's personal layout, else the team default, else `source: builtin` with a null document, and always sets an `ETag`. The stored document is answered as stored; the catalog is not applied on read, the web app sanitizes (layout spec section 6.3). A stored value that is not a valid layout document counts as absent: the next source is used and a damaged team default gives `team_default_exists: false`.
- `ETag`: a strong, opaque value of the form `"` followed by 32 hex characters and `"`. It is the first 32 hex characters of the SHA-256 of `<personal id>:<personal updated_at>|<team id>:<team updated_at>` (`-` for a row that does not exist), so it covers the caller's personal layout and the team default of the screen together. A row that is deleted and written again has a new id and so a new `ETag`. One value from the `GET` serves both `PUT` routes, and a change by someone else to either row makes it stale. Every `PUT` answers the layout as it now resolves, with its new `ETag` (an admin who saves the team default while having a personal layout gets `source: personal` and `team_default_exists: true`). The `DELETE` routes send no `ETag`.
- `If-Match`: when sent, it must equal the current `ETag` (compared after trimming white space; a weak form, an unquoted value or `*` does not match), else `412 precondition_failed`, "This layout was changed somewhere else." When it is not sent, the target row (the caller's personal row, or the team default on the team route) must not exist, else `412` with "This layout exists: send its ETag in If-Match." Doc 2.7 has no `428`, so a missing header is also `412`. A first save of a screen needs no `If-Match`; if one is sent it is compared like any other. The `DELETE` routes take no `If-Match`.
- Writers of one screen of one workspace take turns: every write and delete takes a transaction-level advisory lock (`pg_advisory_xact_lock` on `layouts:<workspace_id>:<screen>`) before it reads, so the read, the `If-Match` comparison and the write cannot be overtaken. Of two saves with the same `ETag`, or of two first saves, one wins (`200`) and the other answers `412`; of two `DELETE` calls both answer `204`.
- Saving the document that is already stored writes nothing (`updated_at` and the `ETag` stay) and, for the team default, writes no audit entry; the answer is the current layout.
- `DELETE` answers `204` also when there was nothing to remove. No audit entry is written then.
- Validation (`422 validation_failed`, all errors of one request in one answer, field paths in `errors`): `too_large` at the body (path empty) when the stored document is more than 16384 bytes (measured as the compact JSON text PostgreSQL prints, non-ASCII counted as UTF-8); `not_on_screen` at `numbers` or `cards` when the screen has no such zone; `not_in_catalog` at `numbers.N.metric` or `cards.N.type`; `width_not_allowed` at `cards.N.width` (also when a width is sent for a screen without widths); `required` at `numbers.N.engine` for an AI metric without an engine, and `not_applicable` there for an engine on a metric that is not per engine. A `retired` card type is accepted. Duplicate ids, repeated numbers and `options` contents are not checked (the web app sanitizes them). The bounds that FastAPI checks first (12 cards, 6 numbers, token patterns, flat string options, an engine of `EngineCode`) answer `422` before any of this.
- The catalog is `backend/src/idraft/api/layouts/catalog.json`, generated from `apps/web/src/lib/layouts/catalog.ts` by `pnpm gen:layout-catalog` in `apps/web` and never edited by hand. Both sides test that it is fresh: the web test runs the script and compares its output with the file, the backend test checks the file's shape, its limits and screens against the schemas and its `source_sha256` against the SHA-256 of `catalog.ts`. A change of `catalog.ts` needs the file regenerated in the same push.
- Audit: setting the team default writes `ops.audit_logs` with `action` `layout.default.set` and removing it `layout.default.remove`, in the same transaction as the change (the entry exists exactly when the change does). `actor_type` is `user`, `actor_id` the caller, `target_type` `layout`, `target_id` the row id, and `before` and `after` are `{"screen": "...", "document": {...}}`: `before` is null for a first set, `after` is null for a remove. No entry for a personal layout, for a save that changed nothing, or for a remove of nothing.
- Session only: personal and team routes authenticate with the `__Host-session` cookie. The personal `PUT` and `DELETE` are session only, and no API key principal exists yet (no code authenticates an `Authorization` header, so such a request is `401 unauthenticated`; `tests/api/layouts/test_layouts_security.py::test_an_api_key_is_not_a_session` pins this on the five routes). When API key authentication is built, the personal writes fall under section 2.1 rule 4 (`/me` mutations, `403 session_required`) and the team routes must be added to that exclusion, as the paragraph above states. Presets are code in the web app (D-01) and there is no sharing route: the team default is the only way to share a layout (D-12).
- OPERATIONS NOTE: migration `0021_layouts` is new. This package does not run it against the shared development database (`idraft-dev-postgres-1`): `alembic upgrade head` is needed there, run by the coordinator with the ops session. Releases apply it forward-only (it only adds a table).
- F-10 (2026-11-13): the resolved layout, on the `GET` and both `PUT` answers, also carries `team_document`, the usable team default document of the screen even when the caller's personal layout wins (null without one, as for `team_default_exists: false`), so the web can reset to the team default; it is the team row only, the same for every member, optional in the response and leaves the `ETag` as it was.

#### 3.11.5b Platform alerts (platform operators only)

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `/api/v1/admin/platform-alerts` | platform operator flag | `filter[status]`, `from`, `to` | `Page<PlatformAlert>` (doc 25 section 6 catalog) | cursor | `404` for non-operators | 1 |
| POST | `/api/v1/admin/platform-alerts/{alert_id}/ack` | platform operator flag | `{ note? }` | `One<PlatformAlert>` | no | | 1 |

#### 3.11.6 Exports

Exports run asynchronously and deliver a signed R2 link valid 24 hours (doc 08 section 3.4). At most 10 concurrent exports per workspace.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| POST | `{P}/exports` | `exports:create` | `{ kind, format: 'csv' \| 'xlsx' \| 'jsonl', filters?, columns?, window?, options? }`; Idempotency-Key required | `202 One<Export>` | no | `429 export_concurrency_limit`, `422 format_not_supported` (XLSX above 1,000,000 rows) | 3 |
| GET | `{P}/exports` | `data:read` | `filter[kind]`, `filter[status_in]` | `Page<Export>` | cursor | | 3 |
| GET | `{P}/exports/{export_id}` | `data:read` | none | `One<Export>` | no | | 3 |
| GET | `{P}/exports/{export_id}/download` | `data:read` (creator or `exports:create`) | none | `302` to a signed R2 URL; audit-logged (`export.download`) | no | `409 invalid_state_transition` (not ready), `410 export_expired` | 3 |
| DELETE | `{P}/exports/{export_id}` | `exports:create` | none | `204`; object deleted | no | | 3 |
| POST | `{W}/exports` | `exports:create` (costs: `costs:read`; audit: `audit:read`) | `{ kind: 'costs' \| 'audit_logs', format, from, to }`; Idempotency-Key required | `202 One<Export>` | no | `429 export_concurrency_limit` | 5 |

Project export kinds (phase in which each becomes available): `tracked_keywords` (3), `keyword_metrics` (3), `rank_history` (4; one row per check, depth-aware null as empty rank plus `depth_requested`), `serp_features_history` (4), `competitor_ranks` (5), `seo_metrics_daily` (5), `landing_pages` (5), `prompts` (6), `ai_observations` (7; answer text optional), `citations` (7), `ai_metrics` (9; every metric with numerator, denominator, n and interval, including `ai.mention_count_share` and `seo.capped_average_rank`), `sources` (9), `matrix_rows` (10a), `gsc_queries` (12).

```ts
interface Export { export_id: Uuid; kind: string; format: 'csv' | 'xlsx' | 'jsonl'; params: Record<string, unknown>;
                   status: 'queued' | 'running' | 'ready' | 'failed' | 'expired'; row_count: number | null; bytes: number | null;
                   expires_at: Iso | null; created_by: Actor; created_at: Iso; operation: Operation }
```

#### 3.11.7 Operations summaries

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `{W}/ops/summary` | `ops:read` | none | `One<{ overdue_runs, budget_blocked_runs, dead_tasks_24h, stale_tracked_keywords: MetricValue, stale_prompt_engines: MetricValue, integrations_reauth_required, providers: Array<{ provider_code, status }> }>` (doc 21 section 9) | no | | 4 |
| GET | `/api/v1/admin/ops/summary` | platform_operator | none | `One<{ queues: Array<{ name, waiting, active, delayed, failed }>, planner_lag_seconds, reconciler_last_run_at, poll_ready_last_run_at, disk_used_pct, partitions_ahead_months: Record<string, number>, last_backup_at, last_restore_test: { at, passed }, provider_balances: Array<{ provider_code, balance_usd }> }>` | no | | 4 |

### 3.12 Provider callbacks and health

There are no provider callback routes. DataForSEO readiness is polling only (doc 06 section 4.2, [ADR-022](adr/ADR-022-python-backend-simplified-platform.md)): the worker's `poll_ready` task reads `tasks_ready` every 60 s, every 30 s while a collection window is open, and the id sweeper fetches tasks older than the window by id. No pingback URL is sent to the provider, so there is no route token, no Caddy IP allowlist and no public callback surface.

| Method | Path | Permission | Request | Response | Pg | Errors | Ph |
|---|---|---|---|---|---|---|---|
| GET | `/api/healthz` | public | none | `200 {"status":"ok"}` when the process event loop responds | no | | 1 |
| GET | `/api/readyz` | public | none | `200 {"status":"ready","checks":{"postgres":true,"redis":true,"migrations":true}}` or `503` with the failing check names only | no | | 1 |
| GET | `/api/internal/health` | `Authorization: Bearer <HEALTH_TOKEN>` | none | the full health report (below): `200` with `status` `ok` or `degraded`, `503` with `down` | no | `401` for a missing or wrong token; `404` when no `HEALTH_TOKEN` is set | 1 |

**Full health (`/api/internal/health`, not in the OpenAPI document).** For the people who run the system, never public: without `HEALTH_TOKEN` (at least 24 characters, an API environment variable) the route does not exist, and with it the token goes in an `Authorization: Bearer` header (compared in constant time). The edge proxy should also keep `/api/internal/*` off the public side. It holds no secret, host name or error text. Body: `status` (`ok`, `degraded`, `down`), `checked_at`, `took_ms`, `versions` (`release`, `installation`, `environment`, `parser_version`, `canonicalizer_version`) and `checks`: `postgres` (`ok`, `latency_ms`), `migrations` (`ok`, `current`, `expected`), `redis` (`ok`, `latency_ms`), `worker` (`ok`, and the `processes` that reported in the last 90 seconds: `instance`, `pid`, `started_at`, `reported_age_s`), `provider` (DataForSEO: `ok`, `registered`, `paused`, and the balance the worker last read: `balance_usd`, `days_remaining`, `severity`, `balance_checked_at`) and `collection` (`ok`, `open_tasks`, `oldest_due_age_s`, `failed_24h`, `last_ingested_at`, across all workspaces). `down` is PostgreSQL, Redis or the schema failing: the API cannot serve, and the status is 503. `degraded` is a `200` for what a monitor should alert on without taking the API out of rotation: no worker has reported, the provider is paused or its balance is `critical`, or a due task has waited more than an hour. A part the report cannot see is `null`, not a guess; a provider no worker has registered cannot be unhealthy. The API's database role cannot read the task ledger across workspaces, so each worker process writes its own report to Redis every 30 seconds (`health:worker:<installation>:<pid>`, 90 seconds to live, `idraft.worker.status`) and the report reads those.

`/api/healthz` and `/api/readyz` reveal no versions, hostnames or error messages. `/api/readyz` is what the Compose healthcheck and the deploy script use to decide when a new API container can take traffic, and what the external uptime check calls.

## 4. Example payloads

Ids are shortened for readability where marked `...`; everything else is a literal, valid payload for the schemas above.

### 4.1 Tracked keyword list row

`GET {P}/tracked-keywords?include=metrics,competitors,sparkline&sort=current_rank&limit=50` (one row shown; the sparkline is truncated to 5 of 30 points for the example).

```json
{
  "data": [
    {
      "tracked_keyword_id": "0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11",
      "keyword": { "keyword_id": "0192f0a1-2b10-7c3e-9d2a-11aa22bb33cc", "text": "best crm for startups", "normalized_text": "best crm for startups", "language_code": "en", "created_at": "2026-07-02T10:14:00Z" },
      "search_engine": "google", "location_id": 2840, "language_code": "en", "device": "desktop", "os": null,
      "config_version": 2, "depth_profile": "standard",
      "target_url": { "url_id": "812034", "canonical_url": "https://acme.io/crm-for-startups", "host": "acme.io", "registrable_domain": "acme.io", "path": "/crm-for-startups" },
      "intent": "commercial", "intent_source": "provider", "funnel_stage": "mofu", "priority": 1, "business_value": "12.00",
      "frequency": "daily", "schedule_id": "0192e111-0000-7000-8000-000000000001", "source": "csv_import", "is_active": true,
      "created_by": { "user_id": "0192d000-aaaa-7bbb-8ccc-000000000009", "name": "Dana Ruiz", "email": "dana@example.com" },
      "created_at": "2026-07-02T10:14:00Z", "updated_at": "2026-09-01T08:00:00Z",
      "state": {
        "current": { "state": "ranked", "rank": 4, "absolute_rank": 7, "depth_requested": 20,
                     "url": { "url_id": "812034", "canonical_url": "https://acme.io/crm-for-startups", "host": "acme.io", "registrable_domain": "acme.io", "path": "/crm-for-startups" },
                     "observed_at": "2026-09-29T06:41:12Z", "serp_snapshot_id": "88410231" },
        "change": { "value": 2, "label": "numeric", "previous_rank": 6, "previous_observed_at": "2026-09-28T06:40:55Z" },
        "best_rank": 3, "best_rank_at": "2026-08-12T06:39:40Z", "worst_rank": 14, "first_ranked_at": "2026-07-03T06:41:02Z",
        "feature_types_present": ["ai_overview", "people_also_ask", "video", "related_searches"],
        "owned_feature_types": ["people_also_ask"],
        "aio": { "state": "present_not_cited", "citation_position": null, "observation_id": "5512093" },
        "target_url_match": true, "url_changed_at": "2026-08-10T06:40:11Z",
        "consecutive_failures": 0, "is_stale": false, "last_observed_at": "2026-09-29T06:41:12Z"
      },
      "metrics": {
        "source": "dataforseo_labs", "location_id": 2840, "language_code": "en", "fetched_at": "2026-09-20T07:12:00Z", "data_month": "2026-08-01",
        "search_volume": { "metric": "seo.search_volume", "value": 1900, "numerator": null, "denominator": null, "unit": "count",
                           "n_observations": 1, "n_keywords": 1, "window": { "from": "2025-09-01", "to": "2026-08-31", "timezone": "UTC" },
                           "filters": { "location_id": 2840, "language_code": "en" }, "is_estimate": true,
                           "method": "Provider-reported average monthly search volume (DataForSEO Labs), annual average", "method_version": 1 },
        "cpc_usd": "14.2300", "competition": 0.67, "competition_level": "HIGH", "keyword_difficulty": 58,
        "intent_main": "commercial", "trend_pct_per_month": 1.8, "is_seasonal": false,
        "monthly_searches": [ { "year": 2025, "month": 9, "search_volume": 1700 }, "... 10 more ...", { "year": 2026, "month": 8, "search_volume": 1900 } ]
      },
      "competitors": [
        { "entity": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
          "current": { "state": "ranked", "rank": 1, "absolute_rank": 3, "depth_requested": 20,
                       "url": { "url_id": "90211", "canonical_url": "https://www.hubspot.com/products/crm", "host": "www.hubspot.com", "registrable_domain": "hubspot.com", "path": "/products/crm" },
                       "observed_at": "2026-09-29T06:41:12Z", "serp_snapshot_id": "88410231" },
          "change": { "value": 0, "label": "numeric", "previous_rank": 1, "previous_observed_at": "2026-09-28T06:40:55Z" } },
        { "entity": { "entity_id": "0192c1...02", "canonical_name": "Pipedrive", "entity_type": "brand", "role": "competitor", "color_index": 3 },
          "current": { "state": "beyond_depth", "rank": null, "absolute_rank": null, "depth_requested": 20, "url": null,
                       "observed_at": "2026-09-29T06:41:12Z", "serp_snapshot_id": "88410231" },
          "change": { "value": null, "label": "lost", "previous_rank": 18, "previous_observed_at": "2026-09-28T06:40:55Z" } }
      ],
      "sparkline": {
        "depth_mode": "daily_depth",
        "points": [
          { "t": "2026-09-25T06:40:02Z", "rank": 9, "depth": 20, "state": "ranked" },
          { "t": "2026-09-26T06:39:58Z", "rank": null, "depth": 20, "state": "beyond_depth" },
          { "t": "2026-09-27T06:41:30Z", "rank": 7, "depth": 20, "state": "ranked" },
          { "t": "2026-09-28T06:40:55Z", "rank": 6, "depth": 100, "state": "ranked" },
          { "t": "2026-09-29T06:41:12Z", "rank": 4, "depth": 20, "state": "ranked" }
        ]
      },
      "cannibalization_class": "none"
    }
  ],
  "page": { "limit": 50, "next_cursor": "eyJzIjpbImN1cnJlbnRfcmFuayJdLCJrIjpbNCwiMDE5MmYwYTEuLi4iXX0", "has_more": true, "total": 4812 },
  "meta": { "data_version": 18412, "partial_last_day": true }
}
```

### 4.2 Rank history series (depth-aware null encoding)

`GET {P}/tracked-keywords/{id}/rank-history?from=2026-09-20&to=2026-09-24&entity_ids=own`

Encoding rules:

1. One point per **successful check**, not per calendar day. Days without a scheduled check (weekly profiles) have no point.
2. `state: "beyond_depth"` always has `rank: null` and a non-null `depth_requested`. It means "not in top N", never "not ranking" (doc 09 section 3). Clients must not draw a line through it and must not impute a rank.
3. A scheduled check that failed permanently is a point with `state: "failed"`, `rank: null`, `depth_requested: null`.
4. Deep checks (`depth_requested: 100`) carry ranks 21 to 100. `bands` lists the ranges where the daily depth hides positions, so charts draw weekly points for 21 to 100 and a shaded band elsewhere (doc 06 section 2.2).
5. `urls` is a dictionary keyed by `url_id` so points reference URLs without repeating them.
6. `format=columns` returns the same data as parallel arrays per entity (`t`, `state`, `rank`, `absolute_rank`, `depth_requested`, `url_id`, `serp_snapshot_id`).

```json
{
  "data": {
    "tracked_keyword_id": "0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11",
    "window": { "from": "2026-09-20", "to": "2026-09-24", "timezone": "America/New_York" },
    "deep_check_weekday": 1,
    "config_history": [
      { "config_version": 1, "depth_profile": "light", "valid_from": "2026-07-02T10:14:00Z", "valid_to": "2026-09-22T15:00:00Z" },
      { "config_version": 2, "depth_profile": "standard", "valid_from": "2026-09-22T15:00:00Z", "valid_to": null }
    ],
    "urls": {
      "812034": { "url_id": "812034", "canonical_url": "https://acme.io/crm-for-startups", "host": "acme.io", "registrable_domain": "acme.io", "path": "/crm-for-startups" },
      "812990": { "url_id": "812990", "canonical_url": "https://acme.io/blog/crm-guide", "host": "acme.io", "registrable_domain": "acme.io", "path": "/blog/crm-guide" }
    },
    "series": [
      {
        "entity": { "entity_id": "0192c0...00", "canonical_name": "Acme", "entity_type": "brand", "role": "own", "color_index": 1 },
        "points": [
          { "date": "2026-09-20", "observed_at": "2026-09-20T06:40:10Z", "state": "beyond_depth", "rank": null, "absolute_rank": null, "depth_requested": 10, "url_id": null, "serp_snapshot_id": "88100112" },
          { "date": "2026-09-21", "observed_at": "2026-09-21T06:39:44Z", "state": "ranked", "rank": 14, "absolute_rank": 19, "depth_requested": 100, "url_id": "812990", "serp_snapshot_id": "88177120" },
          { "date": "2026-09-22", "observed_at": "2026-09-22T06:41:03Z", "state": "beyond_depth", "rank": null, "absolute_rank": null, "depth_requested": 10, "url_id": null, "serp_snapshot_id": "88250931" },
          { "date": "2026-09-23", "observed_at": null, "state": "failed", "rank": null, "absolute_rank": null, "depth_requested": null, "url_id": null, "serp_snapshot_id": null },
          { "date": "2026-09-24", "observed_at": "2026-09-24T06:40:37Z", "state": "ranked", "rank": 9, "absolute_rank": 12, "depth_requested": 20, "url_id": "812034", "serp_snapshot_id": "88401544" }
        ]
      }
    ],
    "bands": [
      { "entity_id": "0192c0...00", "from": "2026-09-20", "to": "2026-09-20", "kind": "beyond_depth", "depth_requested": 10, "label": "not in top 10" },
      { "entity_id": "0192c0...00", "from": "2026-09-22", "to": "2026-09-22", "kind": "beyond_depth", "depth_requested": 10, "label": "not in top 10" }
    ],
    "events": [
      { "rank_event_id": "7719022", "occurred_at": "2026-09-24T06:40:37Z", "event_type": "entered_top_10", "entity_id": "0192c0...00", "from_rank": null, "to_rank": 9 },
      { "rank_event_id": "7719023", "occurred_at": "2026-09-24T06:40:37Z", "event_type": "url_changed", "entity_id": "0192c0...00", "from_rank": 14, "to_rank": 9 }
    ],
    "summary": {
      "average_rank": { "metric": "seo.average_rank", "value": 11.5, "numerator": 23, "denominator": 2, "unit": "rank",
                        "n_observations": 4, "n_keywords": 1, "window": { "from": "2026-09-20", "to": "2026-09-24", "timezone": "America/New_York" },
                        "filters": { "entity": "own" }, "observation_class": "serp", "is_estimate": false,
                        "method": "Mean organic rank over ranked checks only; beyond-depth checks excluded and counted", "method_version": 1,
                        "version_boundaries": [ { "at": "2026-09-22T15:00:00Z", "component": "tracked_keyword_config", "from": 1, "to": 2 } ] },
      "checks": 4, "ranked_checks": 2, "beyond_depth_checks": 2, "failed_checks": 1
    },
    "version_boundaries": [ { "at": "2026-09-22T15:00:00Z", "component": "tracked_keyword_config", "from": 1, "to": 2 } ]
  },
  "meta": { "data_version": 18412 }
}
```

### 4.3 AI observation detail

`GET {P}/ai/observations/5512731?observed_at=2026-09-22T05:12:44Z`

```json
{
  "data": {
    "observation_id": "5512731", "observed_at": "2026-09-22T05:12:44Z", "observed_date": "2026-09-22",
    "engine_code": "chatgpt_web", "observation_class": "consumer_ui",
    "subject": { "type": "prompt", "prompt_id": "0192e5...10", "prompt_version_id": "0192e5...11", "version_no": 1 },
    "query_text": "What is the best CRM for a 20-person SaaS startup?",
    "run_id": "0192f1c2-7a4e-7d31-9b0e-5c1f2a3b4c5d", "replicate_index": 2, "location_id": 2840, "language_code": "en", "device": "desktop",
    "status": "complete", "model_reported": "chatgpt-web-2026-09",
    "answer_text": "These are the best CRMs for a 20-person SaaS startup:\n\n1. HubSpot: free tier and strong marketing tools.\n2. Acme CRM: simple pipeline setup and fair pricing.\n3. Pipedrive: sales-focused and easy to learn.\n\nIf you need deep customization later, Salesforce is an option, but it is expensive for small teams.",
    "answer_markdown": "These are the best CRMs for a 20-person SaaS startup:\n\n1. HubSpot: free tier and strong marketing tools.\n2. Acme CRM: simple pipeline setup and fair pricing.\n3. Pipedrive: sales-focused and easy to learn.\n\nIf you need deep customization later, Salesforce is an option, but it is expensive for small teams.",
    "answer_html_available": true, "answer_char_count": 305, "citation_count": 3, "fanout_count": 2, "served_from_cache": false,
    "blocks": [
      { "index": 0, "type": "paragraph", "start": 0, "end": 53 },
      { "index": 1, "type": "list_item", "list_id": 0, "list_ordered": true, "list_item_number": 1, "start": 55, "end": 104 },
      { "index": 2, "type": "list_item", "list_id": 0, "list_ordered": true, "list_item_number": 2, "start": 105, "end": 157 },
      { "index": 3, "type": "list_item", "list_id": 0, "list_ordered": true, "list_item_number": 3, "start": 158, "end": 204 },
      { "index": 4, "type": "paragraph", "start": 206, "end": 305 }
    ],
    "mentions": [
      { "entity": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
        "role": "competitor", "mention_count": 1, "first_char_offset": 58, "mention_order": 1, "prominence": 0.8098,
        "structured_rank": 1, "structured_list_size": 3, "is_recommended": true, "recommendation_method": "rule",
        "sentiment": null, "sentiment_method": null, "match_method": "alias_word", "confidence": 0.95, "evidence_spans": [[58, 65]] },
      { "entity": { "entity_id": "0192c0...00", "canonical_name": "Acme", "entity_type": "brand", "role": "own", "color_index": 1 },
        "role": "own", "mention_count": 1, "first_char_offset": 108, "mention_order": 2, "prominence": 0.6459,
        "structured_rank": 2, "structured_list_size": 3, "is_recommended": true, "recommendation_method": "rule",
        "sentiment": "positive", "sentiment_method": "rule", "match_method": "alias_word", "confidence": 0.95, "evidence_spans": [[108, 116]] },
      { "entity": { "entity_id": "0192c1...02", "canonical_name": "Pipedrive", "entity_type": "brand", "role": "competitor", "color_index": 3 },
        "role": "competitor", "mention_count": 1, "first_char_offset": 161, "mention_order": 3, "prominence": 0.4721,
        "structured_rank": 3, "structured_list_size": 3, "is_recommended": true, "recommendation_method": "rule",
        "sentiment": null, "sentiment_method": null, "match_method": "alias_word", "confidence": 0.95, "evidence_spans": [[161, 170]] },
      { "entity": { "entity_id": "0192c1...03", "canonical_name": "Salesforce", "entity_type": "brand", "role": "competitor", "color_index": 4 },
        "role": "competitor", "mention_count": 1, "first_char_offset": 244, "mention_order": 4, "prominence": 0.2,
        "structured_rank": null, "structured_list_size": null, "is_recommended": false, "recommendation_method": "rule",
        "sentiment": null, "sentiment_method": null, "match_method": "alias_word", "confidence": 0.95, "evidence_spans": [[244, 254]] }
    ],
    "citations": [
      { "citation_index": 1, "url": { "url_id": "90211", "canonical_url": "https://www.hubspot.com/products/crm", "host": "www.hubspot.com", "registrable_domain": "hubspot.com", "path": "/products/crm" },
        "domain": { "domain_id": 4411, "host": "www.hubspot.com", "registrable_domain": "hubspot.com", "category": "vendor_site", "category_source": "seed_list" },
        "raw_url": "https://www.hubspot.com/products/crm?utm_source=chatgpt.com", "title": "Free CRM Software | HubSpot", "source_name": "HubSpot",
        "citation_kind": "inline", "first_char_offset": 104, "answer_block_index": 1, "occurrences": 1,
        "domain_role": "competitor", "role_entity": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
        "referral_tag": "chatgpt.com" },
      { "citation_index": 2, "url": { "url_id": "812120", "canonical_url": "https://acme.io/pricing", "host": "acme.io", "registrable_domain": "acme.io", "path": "/pricing" },
        "domain": { "domain_id": 5120, "host": "acme.io", "registrable_domain": "acme.io", "category": "vendor_site", "category_source": "seed_list" },
        "raw_url": "https://acme.io/pricing?utm_source=chatgpt.com", "title": "Pricing | Acme CRM", "source_name": "Acme",
        "citation_kind": "inline", "first_char_offset": 156, "answer_block_index": 2, "occurrences": 1,
        "domain_role": "own", "role_entity": { "entity_id": "0192c0...00", "canonical_name": "Acme", "entity_type": "brand", "role": "own", "color_index": 1 },
        "referral_tag": "chatgpt.com" },
      { "citation_index": 3, "url": { "url_id": "77310", "canonical_url": "https://www.g2.com/categories/crm", "host": "www.g2.com", "registrable_domain": "g2.com", "path": "/categories/crm" },
        "domain": { "domain_id": 2201, "host": "www.g2.com", "registrable_domain": "g2.com", "category": "review_aggregator", "category_source": "seed_list" },
        "raw_url": "https://www.g2.com/categories/crm", "title": "Best CRM Software in 2026", "source_name": "G2",
        "citation_kind": "source_list", "first_char_offset": null, "answer_block_index": null, "occurrences": 1,
        "domain_role": "third_party", "role_entity": null, "referral_tag": null }
    ],
    "fanout_queries": [
      { "seq": 1, "query_text": "best crm for startups 2026", "normalized_text": "best crm for startups 2026", "source_field": "search_queries", "matched_keyword_id": null },
      { "seq": 2, "query_text": "acme crm pricing", "normalized_text": "acme crm pricing", "source_field": "search_queries", "matched_keyword_id": "0192f0a1-99aa-7bbb-8ccc-000000000321" }
    ],
    "retrieval_results": [
      { "result_index": 1, "fanout_seq": 1, "url": { "url_id": "77310", "canonical_url": "https://www.g2.com/categories/crm", "host": "www.g2.com", "registrable_domain": "g2.com", "path": "/categories/crm" }, "title": "Best CRM Software in 2026", "was_cited": true },
      { "result_index": 2, "fanout_seq": 1, "url": { "url_id": "812034", "canonical_url": "https://acme.io/crm-for-startups", "host": "acme.io", "registrable_domain": "acme.io", "path": "/crm-for-startups" }, "title": "CRM for Startups | Acme", "was_cited": false },
      { "result_index": 3, "fanout_seq": 2, "url": { "url_id": "812120", "canonical_url": "https://acme.io/pricing", "host": "acme.io", "registrable_domain": "acme.io", "path": "/pricing" }, "title": "Pricing | Acme CRM", "was_cited": true }
    ],
    "facts": {
      "derivation_id": 14, "is_valid": true, "outcome": "mentioned_and_cited",
      "own_mentioned": true, "own_domain_cited": true, "own_recommended": true, "own_structured_rank": 2,
      "own_prominence": 0.6459, "own_mention_order": 2, "own_sentiment": "positive",
      "own_citation_count": 1, "total_citation_count": 3, "tracked_entities_mentioned": 4,
      "competitor_mentions": ["0192c1...01", "0192c1...02", "0192c1...03"], "competitor_cited": ["0192c1...01"],
      "had_structured_list": true
    },
    "derivation": { "derivation_id": 14, "extractor_version": 1, "entity_config_version": 7, "recommendation_version": 1, "sentiment_version": 1, "created_at": "2026-09-18T11:02:00Z" },
    "provenance": { "provider_code": "dataforseo", "provider_endpoint": "ai_optimization/chat_gpt/llm_scraper/task_get/advanced", "provider_task_id": "09221512-1535-0613-0000-1c2d3e4f5a6b",
                    "raw_payload_id": "3301877", "adapter_version": 1, "normalizer_version": 1, "canonicalizer_version": 1,
                    "latency_ms": 41200, "cost_usd": "0.004000", "retry_count": 0, "collection_task_id": "10442918" },
    "links": { "raw": "/api/v1/workspaces/0192.../projects/0192.../ai/observations/5512731/raw?observed_at=2026-09-22T05:12:44Z",
               "prompt": "/api/v1/workspaces/0192.../projects/0192.../prompts/0192e5...10" }
  }
}
```

`answer_text` and `answer_markdown` are returned as data. The client renders markdown only through the sanitizer described in doc 24 section 7.1 and highlights `evidence_spans` as character ranges into `answer_text`.

### 4.4 Prompt Explorer row

`GET {P}/ai/prompt-explorer?engine_codes=chatgpt_web,gemini_web&window=last_28d&sort=-mention_rate&sort_engine=chatgpt_web` (one row; shared metric context hoisted to `meta.metric_context` per section 2.6 rule 10).

```json
{
  "data": [
    {
      "prompt_id": "0192e5...10", "text": "What is the best CRM for a 20-person SaaS startup?", "version_no": 1,
      "importance": 1, "intent": "commercial", "prompt_type": "recommendation", "is_branded": false,
      "terms": [ { "term_id": "0192b0...05", "vocabulary_kind": "topic", "name": "CRM for Startups", "path": "crm/crm-for-startups" } ],
      "panels": [ { "panel_id": "0192e0...01", "name": "Core", "panel_type": "core" } ],
      "by_engine": [
        { "engine_code": "chatgpt_web",
          "mention_rate": { "metric": "ai.mention_rate", "engine_code": "chatgpt_web", "value": 0.6667, "numerator": 8, "denominator": 12, "n_observations": 12, "n_prompts": 1, "ci": { "low": 0.391, "high": 0.862, "level": 0.95, "method": "wilson" } },
          "citation_rate": { "metric": "ai.citation_rate", "engine_code": "chatgpt_web", "value": 0.4167, "numerator": 5, "denominator": 12, "n_observations": 12, "n_prompts": 1, "ci": { "low": 0.193, "high": 0.68, "level": 0.95, "method": "wilson" } },
          "recommendation_rate": { "metric": "ai.recommendation_rate", "engine_code": "chatgpt_web", "value": 0.5, "numerator": 6, "denominator": 12, "n_observations": 12, "n_prompts": 1, "ci": { "low": 0.254, "high": 0.746, "level": 0.95, "method": "wilson" } },
          "outcome_mix": [
            { "metric": "ai.outcome_mix.mentioned_and_cited", "engine_code": "chatgpt_web", "value": 0.3333, "numerator": 4, "denominator": 12, "n_observations": 12, "n_prompts": 1 },
            { "metric": "ai.outcome_mix.mentioned_only", "engine_code": "chatgpt_web", "value": 0.3333, "numerator": 4, "denominator": 12, "n_observations": 12, "n_prompts": 1 },
            { "metric": "ai.outcome_mix.cited_only", "engine_code": "chatgpt_web", "value": 0.0833, "numerator": 1, "denominator": 12, "n_observations": 12, "n_prompts": 1 },
            { "metric": "ai.outcome_mix.neither", "engine_code": "chatgpt_web", "value": 0.25, "numerator": 3, "denominator": 12, "n_observations": 12, "n_prompts": 1 }
          ],
          "top_competitor": { "entity": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
                              "mention_rate": { "metric": "ai.mention_rate", "engine_code": "chatgpt_web", "entity_id": "0192c1...01", "value": 0.9167, "numerator": 11, "denominator": 12, "n_observations": 12, "n_prompts": 1, "ci": { "low": 0.646, "high": 0.985, "level": 0.95, "method": "wilson" } } },
          "flip_rate": { "metric": "ai.flip_rate", "engine_code": "chatgpt_web", "value": 0.3636, "numerator": 4, "denominator": 11, "n_observations": 12, "n_prompts": 1 },
          "last_observed_at": "2026-09-22T05:12:44Z", "is_stale": false },
        { "engine_code": "gemini_web",
          "mention_rate": { "metric": "ai.mention_rate", "engine_code": "gemini_web", "value": 0.25, "numerator": 1, "denominator": 4, "n_observations": 4, "n_prompts": 1, "ci": { "low": 0.046, "high": 0.699, "level": 0.95, "method": "wilson" } },
          "citation_rate": { "metric": "ai.citation_rate", "engine_code": "gemini_web", "value": 0.0, "numerator": 0, "denominator": 4, "n_observations": 4, "n_prompts": 1, "ci": { "low": 0.0, "high": 0.49, "level": 0.95, "method": "wilson" } },
          "recommendation_rate": { "metric": "ai.recommendation_rate", "engine_code": "gemini_web", "value": 0.0, "numerator": 0, "denominator": 3, "n_observations": 4, "n_prompts": 1, "ci": { "low": 0.0, "high": 0.561, "level": 0.95, "method": "wilson" } },
          "outcome_mix": [
            { "metric": "ai.outcome_mix.mentioned_and_cited", "engine_code": "gemini_web", "value": 0.0, "numerator": 0, "denominator": 4, "n_observations": 4, "n_prompts": 1 },
            { "metric": "ai.outcome_mix.mentioned_only", "engine_code": "gemini_web", "value": 0.25, "numerator": 1, "denominator": 4, "n_observations": 4, "n_prompts": 1 },
            { "metric": "ai.outcome_mix.cited_only", "engine_code": "gemini_web", "value": 0.0, "numerator": 0, "denominator": 4, "n_observations": 4, "n_prompts": 1 },
            { "metric": "ai.outcome_mix.neither", "engine_code": "gemini_web", "value": 0.75, "numerator": 3, "denominator": 4, "n_observations": 4, "n_prompts": 1 }
          ],
          "top_competitor": { "entity": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
                              "mention_rate": { "metric": "ai.mention_rate", "engine_code": "gemini_web", "entity_id": "0192c1...01", "value": 1.0, "numerator": 4, "denominator": 4, "n_observations": 4, "n_prompts": 1, "ci": { "low": 0.51, "high": 1.0, "level": 0.95, "method": "wilson" } } },
          "flip_rate": { "metric": "ai.flip_rate", "engine_code": "gemini_web", "value": 0.3333, "numerator": 1, "denominator": 3, "n_observations": 4, "n_prompts": 1 },
          "last_observed_at": "2026-09-23T04:02:10Z", "is_stale": false }
      ],
      "linked_keywords": [
        { "keyword_id": "0192f0a1-2b10-7c3e-9d2a-11aa22bb33cc", "text": "best crm for startups", "is_primary": true, "link_type": "generated",
          "current": { "state": "ranked", "rank": 4, "absolute_rank": 7, "depth_requested": 20, "url": null, "observed_at": "2026-09-29T06:41:12Z", "serp_snapshot_id": "88410231" },
          "aio_state": "present_not_cited" }
      ],
      "top_cited_domains": ["g2.com", "hubspot.com", "acme.io"]
    }
  ],
  "page": { "limit": 50, "next_cursor": "eyJzIjpbIi1tZW50aW9uX3JhdGUiXSwiZHYiOjE4NDEyfQ", "has_more": true },
  "meta": {
    "data_version": 18412,
    "metric_context": {
      "ai.mention_rate": { "unit": "ratio", "aggregation": "prompt_weighted", "observation_class": "consumer_ui", "is_estimate": false,
                           "window": { "from": "2026-09-02", "to": "2026-09-29", "timezone": "America/New_York" },
                           "filters": { "panel_id": "0192e0...01", "include_branded": false, "entity_id": "0192c0...00" },
                           "method": "Share of valid answers that name the own brand (per prompt: successes over valid observations)", "method_version": 1,
                           "version_boundaries": [ { "at": "2026-09-17T00:00:00Z", "component": "model_reported:chatgpt_web", "from": "chatgpt-web-2026-08", "to": "chatgpt-web-2026-09" } ] },
      "ai.citation_rate": { "unit": "ratio", "aggregation": "prompt_weighted", "observation_class": "consumer_ui", "is_estimate": false,
                            "window": { "from": "2026-09-02", "to": "2026-09-29", "timezone": "America/New_York" },
                            "filters": { "panel_id": "0192e0...01", "include_branded": false, "entity_id": "0192c0...00" },
                            "method": "Share of valid answers citing any own-domain URL", "method_version": 1, "version_boundaries": [] },
      "ai.recommendation_rate": { "unit": "ratio", "aggregation": "prompt_weighted", "observation_class": "consumer_ui", "is_estimate": false,
                                  "window": { "from": "2026-09-02", "to": "2026-09-29", "timezone": "America/New_York" },
                                  "filters": { "panel_id": "0192e0...01", "include_branded": false, "entity_id": "0192c0...00" },
                                  "method": "Share of answers where the own brand is recommended; unmentioned counts as not recommended; unclassified mentions excluded", "method_version": 1, "version_boundaries": [] }
    }
  }
}
```

In the Gemini recommendation cell, the one mention was not classified, so it leaves the denominator (doc 16 A5: classified observations plus observations without a mention). The denominator is 3 while `n_observations` stays 4, and the difference is the classification gap the UI shows. `ai.flip_rate` is the doc 17 section 8.1 flip rate (flips over T minus 1 consecutive pairs).

### 4.5 SEO and AI matrix row

`GET {P}/xch/matrix/rows?location_id=2840&device=desktop&filter[quadrant]=seo_strong_ai_weak` (one row; `meta.definition` and `meta.metric_context` omitted for length).

```json
{
  "tracked_keyword_id": "0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11",
  "keyword": "best crm for startups", "location_id": 2840, "device": "desktop", "resolution": "exact",
  "search_volume": 1900, "keyword_difficulty": 58, "intent": "commercial",
  "organic": {
    "latest": { "state": "ranked", "rank": 4, "absolute_rank": 7, "depth_requested": 20, "url": null, "observed_at": "2026-09-29T06:41:12Z", "serp_snapshot_id": "88410231" },
    "median_window": 5.0, "bucket": "4_10", "class": "strong"
  },
  "aio": {
    "presence_rate": { "metric": "seo.aio_presence_rate", "value": 0.9286, "numerator": 26, "denominator": 28, "n_observations": 28, "n_keywords": 1 },
    "own_citation_rate": { "metric": "seo.aio_citation_rate", "value": 0.0385, "numerator": 1, "denominator": 26, "n_observations": 26, "n_keywords": 1, "ci": { "low": 0.007, "high": 0.189, "level": 0.95, "method": "wilson" } },
    "own_mention_rate": { "metric": "ai.mention_rate", "engine_code": "google_ai_overview", "value": 0.1154, "numerator": 3, "denominator": 26, "n_observations": 26, "ci": { "low": 0.04, "high": 0.29, "level": 0.95, "method": "wilson" } }
  },
  "ai_mode": { "source": "linked_prompts",
               "own_mention_rate": { "metric": "ai.mention_rate", "engine_code": "google_ai_mode", "value": null, "numerator": 1, "denominator": 3, "n_observations": 3, "n_prompts": 3, "suppressed_reason": "insufficient_data" } },
  "engines": {
    "chatgpt_web": {
      "mention_rate": { "metric": "ai.mention_rate", "engine_code": "chatgpt_web", "value": 0.0833, "numerator": 0.25, "denominator": 3, "n_observations": 16, "n_prompts": 3, "pooled": { "successes": 1, "trials": 16 } },
      "citation_rate": { "metric": "ai.citation_rate", "engine_code": "chatgpt_web", "value": 0.0, "numerator": 0, "denominator": 3, "n_observations": 16, "n_prompts": 3, "pooled": { "successes": 0, "trials": 16 } }
    },
    "gemini_web": {
      "mention_rate": { "metric": "ai.mention_rate", "engine_code": "gemini_web", "value": 0.0, "numerator": 0, "denominator": 3, "n_observations": 8, "n_prompts": 3, "pooled": { "successes": 0, "trials": 8 } },
      "citation_rate": { "metric": "ai.citation_rate", "engine_code": "gemini_web", "value": 0.0, "numerator": 0, "denominator": 3, "n_observations": 8, "n_prompts": 3, "pooled": { "successes": 0, "trials": 8 } }
    }
  },
  "ai_presence": { "metric": "ai.mention_rate.engine_average", "value": 0.0662, "numerator": 0.1987, "denominator": 3, "n_observations": 50, "engines": ["chatgpt_web", "gemini_web", "google_ai_overview"] },
  "ai_class": "weak", "quadrant": "seo_strong_ai_weak",
  "linked_prompts": { "count": 3, "primary": { "prompt_id": "0192e5...10", "text": "What is the best CRM for a 20-person SaaS startup?" } },
  "seo_leader": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
  "ai_leader": { "entity_id": "0192c1...01", "canonical_name": "HubSpot", "entity_type": "brand", "role": "competitor", "color_index": 2 },
  "owned_page_cited": { "url_id": "812120", "canonical_url": "https://acme.io/pricing", "host": "acme.io", "registrable_domain": "acme.io", "path": "/pricing" },
  "gsc": null,
  "week_start": "2026-09-28"
}
```

For prompt-weighted rates the `numerator` is the sum of per-prompt rates and the `denominator` the number of prompts with observations, so `value = numerator / denominator` always holds; `pooled` carries the raw success and trial counts for display ("1 of 16 answers").

### 4.6 Metric response with interval, comparison and version boundaries

`GET {P}/ai/metrics/ai.mention_rate?engine_codes=chatgpt_web,gemini_web&window=last_28d&compare=previous_period`

```json
{
  "data": [
    {
      "metric": "ai.mention_rate",
      "current": {
        "metric": "ai.mention_rate", "engine_code": "chatgpt_web", "entity_id": "0192c0...00",
        "value": 0.342, "numerator": 85.5, "denominator": 250, "unit": "ratio",
        "n_observations": 1450, "n_prompts": 250, "pooled": { "successes": 509, "trials": 1450 },
        "ci": { "low": 0.309, "high": 0.375, "level": 0.95, "method": "normal_fixed_panel" },
        "aggregation": "prompt_weighted",
        "window": { "from": "2026-09-02", "to": "2026-09-29", "timezone": "America/New_York" },
        "filters": { "panel_id": "0192e0...01", "include_branded": false, "subject": "prompts" },
        "observation_class": "consumer_ui", "engines": ["chatgpt_web"], "is_estimate": false,
        "method": "Prompt-weighted share of valid answers that name the own brand", "method_version": 1,
        "version_boundaries": [
          { "at": "2026-09-17T00:00:00Z", "component": "model_reported:chatgpt_web", "from": "chatgpt-web-2026-08", "to": "chatgpt-web-2026-09" }
        ]
      },
      "previous": {
        "metric": "ai.mention_rate", "engine_code": "chatgpt_web", "entity_id": "0192c0...00",
        "value": 0.301, "numerator": 75.25, "denominator": 250, "unit": "ratio",
        "n_observations": 1438, "n_prompts": 250, "pooled": { "successes": 440, "trials": 1438 },
        "ci": { "low": 0.269, "high": 0.333, "level": 0.95, "method": "normal_fixed_panel" },
        "aggregation": "prompt_weighted",
        "window": { "from": "2026-08-05", "to": "2026-09-01", "timezone": "America/New_York" },
        "filters": { "panel_id": "0192e0...01", "include_branded": false, "subject": "prompts" },
        "observation_class": "consumer_ui", "engines": ["chatgpt_web"], "is_estimate": false,
        "method": "Prompt-weighted share of valid answers that name the own brand", "method_version": 1, "version_boundaries": []
      },
      "delta": {
        "value": 0.041, "ci": { "low": 0.012, "high": 0.071, "level": 0.95, "method": "paired_bootstrap" },
        "is_detectable": true, "label": "detectable_change", "discordant": { "gained": 41, "lost": 19 }
      },
      "boundaries_straddled": [
        { "at": "2026-09-17T00:00:00Z", "component": "model_reported:chatgpt_web", "from": "chatgpt-web-2026-08", "to": "chatgpt-web-2026-09" }
      ]
    },
    {
      "metric": "ai.mention_rate",
      "current": {
        "metric": "ai.mention_rate", "engine_code": "gemini_web", "entity_id": "0192c0...00",
        "value": 0.284, "numerator": 71, "denominator": 250, "unit": "ratio",
        "n_observations": 250, "n_prompts": 250, "pooled": { "successes": 71, "trials": 250 },
        "ci": { "low": 0.232, "high": 0.343, "level": 0.95, "method": "wilson" },
        "aggregation": "prompt_weighted",
        "window": { "from": "2026-09-02", "to": "2026-09-29", "timezone": "America/New_York" },
        "filters": { "panel_id": "0192e0...01", "include_branded": false, "subject": "prompts" },
        "observation_class": "consumer_ui", "engines": ["gemini_web"], "is_estimate": false,
        "method": "Prompt-weighted share of valid answers that name the own brand (one observation per prompt: pooled Wilson interval)", "method_version": 1,
        "version_boundaries": []
      },
      "previous": {
        "metric": "ai.mention_rate", "engine_code": "gemini_web", "entity_id": "0192c0...00",
        "value": 0.296, "numerator": 74, "denominator": 250, "unit": "ratio",
        "n_observations": 250, "n_prompts": 250, "pooled": { "successes": 74, "trials": 250 },
        "ci": { "low": 0.243, "high": 0.355, "level": 0.95, "method": "wilson" },
        "aggregation": "prompt_weighted",
        "window": { "from": "2026-08-05", "to": "2026-09-01", "timezone": "America/New_York" },
        "filters": { "panel_id": "0192e0...01", "include_branded": false, "subject": "prompts" },
        "observation_class": "consumer_ui", "engines": ["gemini_web"], "is_estimate": false,
        "method": "Prompt-weighted share of valid answers that name the own brand (one observation per prompt: pooled Wilson interval)", "method_version": 1,
        "version_boundaries": []
      },
      "delta": { "value": -0.012, "ci": { "low": -0.061, "high": 0.037, "level": 0.95, "method": "mcnemar_exact" },
                 "is_detectable": false, "label": "within_normal_variation", "discordant": { "gained": 22, "lost": 25 } },
      "boundaries_straddled": []
    },
    {
      "metric": "ai.mention_rate.engine_average", "entity_id": "0192c0...00",
      "value": 0.313, "numerator": 0.626, "denominator": 2, "unit": "ratio",
      "n_observations": 1700, "n_prompts": 250, "aggregation": "prompt_weighted",
      "window": { "from": "2026-09-02", "to": "2026-09-29", "timezone": "America/New_York" },
      "filters": { "panel_id": "0192e0...01", "include_branded": false, "subject": "prompts" },
      "observation_class": "consumer_ui", "engines": ["chatgpt_web", "gemini_web"], "is_estimate": false,
      "method": "Equal-weight average of per-engine values; engines are not pooled by observation count", "method_version": 1,
      "version_boundaries": [
        { "at": "2026-09-17T00:00:00Z", "component": "model_reported:chatgpt_web", "from": "chatgpt-web-2026-08", "to": "chatgpt-web-2026-09" }
      ]
    }
  ],
  "meta": { "data_version": 18412, "cache": "hit", "partial_last_day": true }
}
```

The engine average carries no `ci` in the default response; its interval is available from `GET {P}/ai/stats/interval?metric=ai.mention_rate.engine_average&method=bootstrap_cluster` (Phase 14).

### 4.7 Problem details

Quota exceeded on bulk keyword creation (nothing written):

```json
{
  "type": "https://<domain>/api/problems/quota_exceeded",
  "title": "Workspace quota exceeded",
  "status": 422,
  "detail": "Creating 1,200 tracked keywords would exceed the workspace limit of 5,000 active tracked keywords (4,410 in use).",
  "instance": "/api/v1/workspaces/0192d1.../projects/0192d2.../tracked-keywords/bulk-create",
  "code": "quota_exceeded",
  "request_id": "req_01J9ZD2K7M4N6P8Q0R2S4T6V8W",
  "quota": "max_tracked_keywords",
  "limit": 5000,
  "used": 4410,
  "requested": 1200
}
```

Sensitive action without a fresh session:

```json
{
  "type": "https://<domain>/api/problems/fresh_session_required",
  "title": "Re-authentication required",
  "status": 403,
  "detail": "Creating an API key requires signing in again within the last 10 minutes.",
  "instance": "/api/v1/workspaces/0192d1.../api-keys",
  "code": "fresh_session_required",
  "request_id": "req_01J9ZD3A1B2C3D4E5F6G7H8J9K",
  "reauth_url": "https://<domain>/reauthenticate?return_to=%2Fsettings%2Fapi-keys"
}
```

### 4.8 Internal links (plan 02)

`{W}` is `/api/v1/workspaces/{workspace_id}` and `{P}` is `{W}/projects/{project_id}`. Ids are UUID strings, except `url_id` and `link_id`, which are 64-bit integers sent as strings. `run` is `latest` (default) or a crawl id; `scope` is `editorial` (default), `auto_generated`, `template` or `all`. A list with no finished crawl answers `404 no_crawl`, except that an unknown project is `404 not_found` first. Unknown query parameters are `422`. An empty `filter[tier]`, `filter[source_tier]` or `filter[target_tier]` is `422`, and so is a `null` member in a patch body. A bad or foreign cursor is `400 invalid_cursor`. The page tags of a row are `PageTagRef {term_id, name}`. Equity share is carried in page rows, the page detail and the tier flow, and can be sorted on; the CSV files do not carry it. Request ids of pages (`url_id`, `filter[source]`, `filter[target]`, `url_ids`) are strings of digits (a whole number is also accepted).

| Method and path | Permission | Query or body | Response |
|---|---|---|---|
| `GET {W}/page-tiers` | data:read | none | `PageTierList` |
| `POST {W}/page-tiers` | workspace:update | `PageTierCreate {name 1..60, description 0..200}` | 201 `PageTierResponse`; 422 `tier_limit` at 8 |
| `PATCH {W}/page-tiers/{tier_id}` | workspace:update | `PageTierPatch {name?, description?}` | `PageTierResponse` |
| `DELETE {W}/page-tiers/{tier_id}` | workspace:update | query `move_to` (a tier id or `none`) | 204; 422 `tier_in_use`; 422 `validation_failed` `move_to_self` |
| `GET {P}/tier-rules` | data:read | none | `TierRuleList` |
| `POST {P}/tier-rules` | projects:write | `TierRuleCreate {match_type, value, tier_id, position?}` | 201 `TierRuleResponse` |
| `PATCH {P}/tier-rules/{rule_id}` | projects:write | `TierRulePatch` | `TierRuleResponse` |
| `DELETE {P}/tier-rules/{rule_id}` | projects:write | none | 204 |
| `POST {P}/tier-rules/preview` | data:read | `TierRulePreviewRequest` | `TierRulePreviewResponse {matching_pages, would_apply}` |
| `PUT {P}/pages/tiers` | projects:write | `PageTierSet {url_ids or filter, tier_id}` | `BulkResponse {matched, changed}`; 422 `too_many_subjects` over 20,000 |
| `POST {P}/pages/tiers/reset` | projects:write | `PageSelection` | `BulkResponse` |
| `POST {P}/pages/tiers/import` | projects:write | `TierImportRequest {csv up to 1 MB}` | `TierImportResponse {accepted, pending, errors, applied}`; nothing applies while `errors` is not empty |
| `PUT {P}/pages/tags` | projects:write | `PageTagChange {url_ids or filter, add, remove}` | `TagChangeResponse {matched, added, removed}` |
| `GET {P}/link-crawls` | data:read | `cursor`, `limit` (50, max 200) | `CrawlRunPage`, newest first |
| `POST {P}/link-crawls` | runs:trigger | `CrawlCreate {higher_limit}` | 202 `CrawlRunResponse`; 503 `crawls_disabled` while site crawls are off (nothing is queued); 409 `crawl_in_progress` (`run_id`); 422 `no_website`; 422 `budget_exceeded` (`budget_id`); 422 `validation_failed` `no_stopped_crawl` |
| `GET {P}/link-crawls/{run_id}` | data:read | none | `CrawlRunResponse` |
| `POST {P}/link-crawls/{run_id}/cancel` | runs:trigger | none | `CrawlRunResponse`; a queued crawl ends `cancelled` at once, a crawling one is asked to stop; 409 `invalid_state_transition` otherwise |
| `GET {P}/internal-links/pages` | data:read | `run`, `scope`, `filter[tier]`, `filter[tag]`, `filter[status]`, `filter[indexable]`, `filter[flags]`, `filter[worklist]`, `q`, `sort`, `cursor`, `limit`, `format` (`json`, `csv`) | `PageRowPage`, or `text/csv` |
| `GET {P}/internal-links/pages/{url_id}` | data:read | `run`, `scope` | `PageDetailResponse`; 404 when the URL is not in the crawl |
| `GET {P}/internal-links/pages/{url_id}/history` | data:read | none | `PageHistoryResponse {data: PageHistory}`: `readable` (false with `why` `redirect` or `error` and `status`), `first_seen`, `history_starts`, `last_change`, `changes`, `declared {date, source}` (null when the crawl's dates are unreliable), `declared_unreliable`, `versions` newest first (`{run_id, date, kind: content, site_wide or first, changes: [{type, level, before, after, delta}]}`, at most 100, `versions_capped`), `google {crawled_at, behind, coverage_state}` and `tracked` (from `seo.page_google_crawl`, which nothing fills yet: the URL inspection collector is not wired); reads the latest crawl, 404 when the URL is not in it |
| `GET {P}/internal-links/edges` | data:read | `run`, `scope`, `filter[source_tier]`, `filter[target_tier]`, `filter[tag]`, `filter[placement]`, `filter[target_status]`, `filter[source]`, `filter[target]`, `filter[worklist]`, `q_source`, `q_target`, `cursor`, `limit`, `format` | `EdgeRowPage`, or `text/csv` |
| `GET {P}/internal-links/neighbors` | data:read | `url_id`, `direction`, `run`, `scope`, `limit` (8, max 50), `offset` | `NeighborList` |
| `GET {P}/internal-links/tier-flow` | data:read | `run`, `scope` | `TierFlowResponse` |
| `GET {P}/internal-links/worklists` | data:read | `run` | `WorklistsResponse` |
| `PATCH {P}/settings` | projects:write | `ProjectSettingsPatch {seo?, internal_links?}`, at least one | `ProjectSettingsResponse` with `internal_links {schedule, render_javascript, allowed_subdomains}` |
| `POST {W}/projects` | projects:write | `ProjectCreate` gains `map_internal_links` (default false) | unchanged; a ticked box queues the first crawl in the same transaction |

While site crawls are off (the `crawls_enabled` setting), Crawl now answers 503 `crawls_disabled` and project create queues no crawl, whatever `map_internal_links` says; reads stay open.

CSV files hold at most 100,000 rows. Full field lists are in `backend/openapi/v1.json` and in docs/superpowers/plans/2026-11-16-internal-links-02-backend-slice-1.md, section "API contract".

## 5. Outbound webhooks (alerts to Slack and custom URLs)

### 5.1 Endpoints and events

Webhook endpoints are workspace resources (section 3.11.5) referenced by alert rule destinations. Two kinds:

| Kind | Body | Signature |
|---|---|---|
| `slack_incoming` | Slack incoming-webhook JSON (`text` plus `blocks`) rendered from the event | Not signed (Slack incoming webhooks do not verify signatures); the URL itself is the secret and is stored in `ops.secrets` (`webhook_secret`) |
| `custom` | The JSON envelope below | HMAC-SHA256, section 5.3 |

Event types:

| Type | Sent when | Phase |
|---|---|---|
| `alert.fired` | An alert event is created for a rule with `digest_mode = 'immediate'` (critical rule types, max 10 per project per hour, then rolled into the digest; doc 08 section 12.2) | 5 |
| `alert.digest` | An hourly or daily digest is sent | 5 |
| `alert.anomaly_hold` | Alerts for a day are held by the mass-movement anomaly check (doc 17 section 10) | 5 |
| `webhook.test` | `POST .../test` | 5 |

### 5.2 Payload envelope

```json
{
  "id": "0192f7aa-51c0-7e3d-8b21-6c9d0e1f2a3b",
  "type": "alert.fired",
  "api_version": "v1",
  "created_at": "2026-09-29T07:02:14Z",
  "workspace_id": "0192d1...",
  "project_id": "0192d2...",
  "data": {
    "alert_event": {
      "alert_event_id": "901233",
      "rule": { "alert_rule_id": "0192e9...", "name": "Priority 1 keywords: drop of 5+", "rule_type": "rank_drop" },
      "event_kind": "rank_drop", "severity": "critical",
      "subject": { "type": "tracked_keyword", "id": "0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11", "label": "best crm for startups (US, desktop)" },
      "evidence": { "from_rank": 3, "to_rank": 11, "depth_requested": 20, "serp_snapshot_id": "88410231", "previous_serp_snapshot_id": "88300112" },
      "occurred_at": "2026-09-29T06:41:12Z",
      "links": { "app": "https://<domain>/w/acme/p/acme-us/keywords/0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11",
                 "api": "/api/v1/workspaces/0192d1.../projects/0192d2.../alert-events?filter[subject_id]=0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11" }
    }
  }
}
```

`alert.digest` carries `data.digest` with `digest_id`, `period_start`, `period_end`, `event_count`, the top 20 items grouped by rule (sorted by priority and search volume, doc 08 section 12.2), and a link to the full list. Payloads are at most 256 KB; larger digests are truncated to the top items with `truncated: true`. Payloads never contain answer text, SERP snippets, or GSC query text; they carry ids and labels only, so a receiver fetches details through the API with its own credentials.

### 5.3 Signature

Headers on every `custom` delivery:

```
Content-Type: application/json
User-Agent: <product>-webhooks/1
Webhook-Id: 0192f7aa-51c0-7e3d-8b21-6c9d0e1f2a3b
Webhook-Timestamp: 1790665334
Webhook-Signature: v1=5f2b0c8e...e91a, v1=0a77c1d4...33bf
```

- `signed_payload = Webhook-Id + "." + Webhook-Timestamp + "." + raw_request_body` (exact bytes).
- `v1 = hex(HMAC-SHA256(signing_secret, signed_payload))`. The signing secret is 32 random bytes, shown once as `whsec_<base64url>`.
- During secret rotation (`rotate-secret`, default overlap 24 hours) the header contains one `v1=` value per valid secret. Receivers accept the request if any value matches.
- Receivers must compare in constant time and reject timestamps more than 5 minutes from their clock to prevent replay.
- `Webhook-Id` equals the envelope `id` and is stable across retries of the same event; receivers deduplicate on it.

### 5.4 Delivery and retries

- Delivery runs as a Taskiq task on the worker's `collect` queue under the SSRF rules of doc 24 section 7.3 (http or https on ports 80 and 443, resolved-IP checks, no private ranges, redirects re-checked, maximum 5). The URL is validated at creation and again at every delivery.
- Timeout 10 seconds. Any `2xx` is success. `410 Gone` disables the endpoint immediately (`disabled_reason = 'gone'`).
- Other failures (non-2xx, timeout, connection error, SSRF rejection after DNS change) retry at 1 minute, 5 minutes, 30 minutes, 2 hours, 6 hours, 12 hours and 24 hours after the previous attempt, each with up to 20% jitter: 8 attempts over about 45 hours. After the last attempt the delivery is `gave_up`.
- After 20 consecutive deliveries end in `gave_up`, or no success for 72 hours with at least 10 attempts, the endpoint is disabled (`disabled_reason = 'failing'`) and workspace admins receive an in-app and email notice.
- Delivery is at-least-once and unordered. Every attempt is recorded (proposed `ops.webhook_deliveries`, section 8 item 8) with status, HTTP status and latency; response bodies are not stored.
- Slack deliveries use the same retry schedule; Slack's `429` honors `Retry-After`.

## 6. Performance targets

Targets are p95 server time on the V1 host (idraft share of the Hostinger VPS) with production-shaped data (doc 03 section 5; doc 16 section 13.4), measured by a timing middleware in the FastAPI app and reported through Sentry performance monitoring (10% sampling); nothing is exported to Prometheus (ADR-022). A route class that misses its target for 3 consecutive days raises a Sentry alert; the API's scaling trigger is overall p95 above 300 ms (doc 03 section 5).

| Endpoint class | Examples | p95 target | Mechanism |
|---|---|---|---|
| Overview tiles (12 metrics, one engine set, 28 days) | `{P}/seo/metrics/overview`, `{P}/ai/metrics/overview` | 300 ms | Rollups plus Redis cache (5 minutes, keyed by `data_version`) |
| Prompt Explorer list (1,000 prompts x 4 engines, 28 days) | `{P}/ai/prompt-explorer` | 500 ms | `ai.daily_prompt_engine_metrics`, server-side sort and keyset pagination |
| SOV over 12 weeks | `{P}/ai/metrics/ai.share_of_voice/series` | 200 ms | Rollups and denominator view (spike S-09) |
| Bootstrap intervals (on demand) | `{P}/ai/stats/interval?method=bootstrap_cluster`, `{P}/ai/stats/compare` | 1.5 s | Per-prompt aggregates (at most 10,000 rows) in Python (NumPy), cached by `data_version` |
| Citation intelligence (top domains, 90 days) | `{P}/ai/sources/domains`, `{P}/ai/sources/pages` | 800 ms | `ai.daily_domain_citations` |
| Configuration reads | project, prompt, entity, schedule GETs | 100 ms | Primary key lookups |
| Configuration writes | PATCH and single POST | 200 ms | Single transaction |
| Bulk writes (up to 1,000 items) | `bulk-create`, `bulk-update` | 2 s | One statement per batch |
| Tracked keyword list (page of 50 with `include=sparkline,competitors,metrics`) | `{P}/tracked-keywords` | 400 ms | `seo.tracked_keyword_state`, covering index for sparklines (doc 08 section 7) |
| Rank history (one keyword, 1 year, 11 entities) | `rank-history` | 250 ms | `seo.domain_rank_observations` index on `(tracked_keyword_id, entity_id, observed_at)` |
| SEO series and breakdowns | `visibility-series`, `sov-series`, `breakdown` | 300 ms | `seo.daily_project_metrics` |
| SERP snapshot detail | `{P}/serp-snapshots/{id}` | 150 ms without titles; 800 ms with `include=titles` on a cache miss | Compact arrays in PostgreSQL; R2 plus Redis for titles |
| Observation detail | `{P}/ai/observations/{id}` | 200 ms with `observed_at` hint | Partition-pruned primary key |
| Observation and citation lists | `{P}/ai/observations`, `{P}/ai/citations` | 400 ms | Indexed filters, 90-day list limit |
| Matrix (1,000 keywords, 1,000 prompts) | `{P}/xch/matrix`, `{P}/xch/matrix/rows` | 800 ms | `core.xch_keyword_weekly` (doc 29 Phase 10 acceptance) |
| Page intelligence detail | `{P}/pages/{url_id}` | 800 ms | Page rollups joined on `url_id` |
| Diagnostics | `{P}/diagnostics/*` | 1.5 s | Parallel evidence queries; cached 5 minutes |
| Async starts | `check-now`, `run-now`, imports, exports | 300 ms to the 202 | Only planning rows and an enqueue; live check result in under 10 s end to end (doc 21 section 11) |
| Import preview | 5,000-row CSV | under 2 minutes to `preview_ready` (doc 29 Phase 3) | Taskiq task on the `process` queue |
| Exports | 50,000 rows | under 60 s to `ready` | Streaming cursor to R2 |
| Health | `/api/healthz`, `/api/readyz` | 20 ms, 100 ms | No heavy checks |

Statement timeouts protect the process: 2 s for configuration routes, 5 s for analytics routes, 10 s for statistics and diagnostics. A timeout returns `503 query_timeout`, never a partial result.

## 7. Endpoint count by phase

Counts are of catalog rows in section 3 (one method plus path per row), generated from the `Ph` column; CI regenerates this table from the `x-phase` extensions and fails if it drifts. MVP is Phases 0 to 9 plus 10a (doc 29). Phase 0 ships no routes.

| Phase | Name (doc 29) | MVP | New endpoints | Main areas |
|---|---|---|---|---|
| 1 | Platform foundation | yes | 54 | 16 auth module routes, `/api/v1/me`, workspaces, members, invitations, roles, quotas, audit, projects, budgets, health, component versions |
| 2 | Entities, domains, taxonomy | yes | 29 | Entities, aliases, entity domains, project entities, alias test, vocabularies, terms, term assignments, locations, domain categories |
| 3 | SEO keyword system | yes | 49 | Keywords, tracked keywords and bulk operations, groups, imports, keyword metrics, schedules, runs, costs, price book, exports |
| 4 | SEO rank collection | yes | 24 | Rank history, SERP snapshots and raw, features, AIO history, rank events, check-now, tasks, providers, unit costs, ops summaries |
| 5 | SEO analytics | yes | 37 | SEO metrics, competitors, keyword gap, landing pages, cannibalization, competitor suggestions, alerts, digests, webhook endpoints, workspace exports |
| 6 | AI prompt system | yes | 29 | Prompts, versions, lint, template preview, panels, memberships, engines, manual keyword-prompt links |
| 7 | AI collection | yes | 6 | Run-prompt-now, AI run coverage, observations and raw, citations |
| 8 | AI extraction | yes | 9 | Derivations, extraction preview, re-derivations, entity candidates |
| 9 | AI analytics | yes | 16 | AI metrics, breakdowns, Prompt Explorer, competitors, statistics drawer, top sources, fan-out, panel sizing and promotion |
| 10a | SEO and AI integration (MVP slice) | yes | 9 | Link suggestions, keyword matrix, AIO citation by rank bucket, page intelligence |
| **MVP total** | | | **262** | |
| 10b | SEO and AI integration (rest) | no | 7 | Cluster matrix, competitor cross-channel, domain dominance, rank and citation association, keywords-to-prompts, AI-first opportunities |
| 11 | Keyword and prompt discovery | no | 29 | Keyword and prompt candidate inboxes, discovery jobs, clustering, GSC connect and basic sync, AI demand |
| 12 | First-party integrations | no | 16 | API-token connections, file imports, first-party metrics, GSC pages, referrals, crawlers, Bing and gen AI imports, rule and bot registries |
| 13 | Source intelligence | no | 12 | Domain detail, categories, new and lost sources, diversity, overlap, retrieved-not-cited, influential pages, category overrides, publishers, publisher opportunities |
| 14 | Advanced statistics and benchmarks | no | 0 | No new routes: adds `method=bootstrap_cluster` and population inference to `{P}/ai/stats/interval`, `serp_volatility` to SEO volatility, BH badges on all mover lists, official API engines through `{P}/engines` and every AI metric route, and `seo.est_clicks_aio_adjusted` |
| 15 | Advanced intelligence | no | 5 | Keyword and prompt diagnostics, claims (reserved schema) |
| V1.5 | Server logs (doc 18) | no | 1 | `POST /api/v1/ingest/logs` |
| **Post-MVP total** | | | **70** | |
| Deferred | API keys (ADR-022) | no | 4 | API key list, create, update, revoke (section 3.2.4) |
| **Total** | | | **336** | |

Per area: auth and session 19, workspaces and administration 30, projects 8, entities 21, taxonomy 9, SEO 55, AI 71, cross-channel 23, discovery 10, first-party 30, operations 58, health 2.

## 8. Gaps and inconsistencies found in the source documents

The API above depends on the following items. Each needs a decision or a doc change before the Phase 0 architecture freeze of doc 19. Item numbers are referenced from sections 2 and 3.

1. **Permission keys.** Resolved: doc 24 section 3.2 now lists every key this specification uses (`workspace:update`, `taxonomy:write`, `alerts:write`, `views:write`, `imports:write`, `api_keys:manage`, `ops:read`, `tasks:requeue`, `fp:logs:write` and the original set); section 2.13 lists them. `ops:manage` was replaced by `ops:read` (reads) and `tasks:requeue` (requeue, retry).
2. **Platform operator.** Resolved: `auth.users.is_platform_operator` (doc 04 section 4, doc 24 section 3.1); catalog pseudo-permission `platform_operator`.
3. **Identity columns.** Resolved in doc 04 section 4: `auth.memberships.project_ids`, `auth.invitations.project_ids`, the `auth.api_keys` fields (scopes, expiry, IP allowlist, per-key rate limit, `last_used_ip`, `revoked_at`) and `auth.workspaces.purge_after`.
4. **`data_version`.** Resolved: `core.projects.data_version` and `core.projects.entity_config_version` are columns (doc 04 section 4; doc 13 section 3 updated).
5. **Idempotency storage.** Resolved: `ops.idempotency_keys` (doc 04 section 11.8). The header itself is deferred (section 2.8); the table stays unused until it ships.
6. **Imports and exports tables.** Resolved: `seo.keyword_imports`, `seo.keyword_import_rows` and `ops.exports` (doc 04 section 11.8). Upload records for presigned URLs remain an implementation detail of the import row (`upload_object_key`).
7. **Generic jobs.** Resolved: `ops.jobs` (doc 04 section 11.8).
8. **Alerts and webhooks.** Resolved: `ops.alert_digests`, `ops.webhook_endpoints`, `ops.webhook_deliveries`, `ops.alert_rules.destinations` and the `webhook` channel (doc 04 section 11.5); secret kind `webhook_signing_secret` (doc 04 section 11.1).
9. **Tables defined outside doc 04.** Mostly resolved: doc 04 section 15 names every companion table as canonical and the keyword import tables moved into doc 04. Open: `core.keyword_weights` (a view used in doc 09 SQL) is still undefined, and some section 15 entries (`ops.task_attempts`, `seo.cannibalization_flags`, `seo.daily_page_metrics`, `ai.citation_entity_links`, `core.workspace_domain_categories`, `ai.external_mention_snapshots`, `ops.data_quality_flags`) have column lists but no DDL yet.
10. **Inbox columns.** Resolved: `snoozed_until` on `seo.keyword_candidates` (doc 08) and `ai.prompt_candidates` (doc 11). Open: `ai.entity_candidates` has no surrogate id, so the API addresses candidates by `normalized_name`.
11. **Current-state columns.** Resolved: `seo.tracked_keyword_state` has `target_url_match`, `aio_state`, `aio_citation_position`, `aio_observation_id` and `current_depth_requested` (doc 04 section 7.6).
12. **Run and task columns.** Resolved: `ops.collection_runs` has `status_reason`, `blocked_by_budget_id`, `created_by_type`, `created_by_id`, `origin_request_id`; `ops.collection_tasks` has `dispatched_at`, `ready_source` and `result_meta`; `superseded_by` is on `seo.serp_snapshots` and `ai.observations` (doc 04).
13. **Workload enums.** Resolved: one canonical list with a mapping table (doc 04 section 11.4.1); the `Budget` and `ScheduleInput` unions here use it.
14. **Engine codes.** Resolved: `perplexity_api` everywhere; the registry list is identical in docs 04 (section 8.1), 07 (section 1), 12 (section 4) and here (section 3.2.5).
15. **Metric contract.** Resolved: doc 16 section 2 now shows the snake_case wire format with the optional fields and the prompt-weighted numerator rule, and doc 16 section 2.1 registers the SEO, fan-out, volatility and surface presence keys. The `unit` enum still has no percent, so visibility is returned as a ratio.
16. **Doc 18 section 11.2.** Resolved: question candidates go to `ai.prompt_candidates`.
17. **Requeue route.** Resolved: docs 20 and 21 use `POST {W}/tasks/{task_id}/requeue` (section 3.11.4).
18. **`fp.gsc_queries` tenancy.** Resolved: doc 04 section 10 defines it with `workspace_id` and RLS (doc 18 amendment A1 applied).
19. **`ProjectSettingsV1`** is referenced by doc 04 but its fields are specified nowhere. Section 3.3 proposes the fields this API needs (default device and depth profile, visibility weights, AI weekday, ChatGPT series choice from doc 07 section 4.2, classifier budget, matrix thresholds).
20. **Archive versus delete.** `seo.tracked_keywords` and `ai.prompts` have `is_active` and `deleted_at` but no archived state. The API treats archive as `is_active = false` (kept, not scheduled, not counted in quotas) and delete as soft delete.
21. **Auth surface.** Resolved by ADR-022: authentication is our own FastAPI module, the route names in section 3.1 are ours, and spike S-07 (Better Auth) is dropped.
22. **Keyword metrics source.** Doc 09 SQL joins `seo.keyword_metrics_current` on `source = 'dataforseo_labs'`, while doc 04 lists three sources. The default source for `search_volume` in API responses is `dataforseo_labs`; a documented fallback order is needed when Labs has no value.
