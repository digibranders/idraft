# 20. Frontend Specification

Status: Draft for architecture freeze
Last updated: 2026-09-30
Related: [03-system-architecture.md](03-system-architecture.md) (read path, stack), [08-seo-keyword-system.md](08-seo-keyword-system.md), [09-rank-tracking-methodology.md](09-rank-tracking-methodology.md), [10-serp-feature-tracking.md](10-serp-feature-tracking.md), [11-ai-prompt-system.md](11-ai-prompt-system.md), [13-ai-extraction-engine.md](13-ai-extraction-engine.md), [14-citation-intelligence.md](14-citation-intelligence.md), [15-seo-ai-correlation.md](15-seo-ai-correlation.md), [16-metrics-methodology.md](16-metrics-methodology.md), [17-statistical-methodology.md](17-statistical-methodology.md), [18-first-party-integrations.md](18-first-party-integrations.md), [21-scheduler-workers.md](21-scheduler-workers.md), [24-security.md](24-security.md)

> Visual and interaction rules are owned by the design system ([DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md), [docs/design-system/](design-system/00-design-principles.md)). Notes marked "Superseded by design system" record where this document disagreed; the design system wins.

This document specifies the web application: stack, architecture, shared UI patterns, every screen, the statistics drawer, frontend security, testing, and deployment. It is written so that a team can build the app without re-deciding measurement rules. Where a screen shows a number, the number's definition lives in doc 09 or doc 16; this document defines how it is displayed.

**Precedence (2026-09-29):** the UI design system in [design-system/](design-system/) and [../DESIGN_SYSTEM.md](../DESIGN_SYSTEM.md) is the source of truth for all visual, layout, component and interaction rules. Where this document differs on those topics (component library, colors, delta colors, chart palette, row heights, navigation structure, directory layout, viewport support), the design system wins; the affected sections below are marked. This document remains authoritative for data contracts, measurement display rules, security, testing scope and deployment.

There is no marketing site in scope. The only public routes are authentication routes. The root URL redirects to the last used project or to the login page.

## 1. Principles

1. **The UI never computes a metric.** Values, denominators, intervals, detectability and version boundaries come from the API ([16-metrics-methodology.md](16-metrics-methodology.md) section 2). The client only formats, sorts and filters computed rows, plus the panel sizing calculator (5.7), which mirrors a published formula.
2. **Every number carries its denominator.** A metric response without `denominator` and `n_observations` is a contract bug and renders an error state.
3. **Unknown is shown as unknown.** Beyond depth, insufficient samples, absent surfaces and failed collection each have a visual state (4.5). None renders as zero.
4. **Channels sit side by side.** SEO rank, AI rates, GSC and GA4 use separate columns, axes and labels. No combined score exists ([15-seo-ai-correlation.md](15-seo-ai-correlation.md) section 10).
5. **Engines are never pooled silently.** A cross-engine figure is labeled "Equal-weight average of N engines" with per-engine values beside it.
6. **Collected content is hostile.** Titles, snippets, answers and URLs render as text or through the sanitizing pipeline (section 7).

## 2. Stack and libraries

| Concern | Choice | Why this and not the alternative |
|---|---|---|
| Framework | Next.js (App Router), current major at freeze, version pinned | RSC shell, nested layouts matching workspace and project, intercepting routes for drawers. Self-hosted on the shared Hostinger VPS (idraft share, ADR-023) with `output: 'standalone'`: one Node process in the `web` container, image built in CI. No Vercel ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)) |
| Language | TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` | API types come from the client generated from the API's OpenAPI document, so a backend change the frontend does not follow fails type checking ([19-api-specification.md](19-api-specification.md) section 1.4); catches `rows[0].value` on empty results |
| API client | `openapi-typescript` (types) plus `openapi-fetch` (runtime), generated from the committed OpenAPI document | Same-origin calls to `/api/v1`; typed paths, params and bodies without a hand-written client. Wrapped for TanStack Query (3.5) |
| Server state | TanStack Query v5 | Filter-keyed cache, dedupe, `placeholderData` for smooth filter changes, mutation lifecycle for optimistic triage. SWR is weaker on mutations and dependent queries |
| Tables | TanStack Table v9 (stable 2026-08-04, `useTable` API) + `@tanstack/react-virtual` | Headless, so we own markup and accessibility; pinning, sizing, grouping, tree rows built in. AG Grid brings its own DOM and styling that fights shadcn tokens |
| URL state | `nuqs` v2 | Typed query-string filters with shallow updates; deep links from alerts and digests work |
| Charts | Apache ECharts 6 via an in-house wrapper (not `echarts-for-react`), tree-shaken from `echarts/core` | See 2.1 and [design-system/15-data-visualization.md](design-system/15-data-visualization.md) |
| Components | shadcn/ui on **Base UI** primitives (copied, restyled to tokens), Tailwind CSS v4 | Superseded by [design-system ADR-DS-001](design-system/adr/ADR-DS-001-shadcn-base-ui.md): Base UI is shadcn's default base since July 2026 and gives focus management and ARIA for dialogs, menus, comboboxes |
| Forms | react-hook-form + zod | Client-side schemas give instant field feedback and are typed against the generated request types; the API's Pydantic validation is authoritative and its `422` `errors[]` map onto fields (3.7) |
| Untrusted markdown | `react-markdown` + `rehype-sanitize` (GitHub schema, no raw HTML) | Mandated by [24-security.md](24-security.md) section 7.1 |
| Dates and time zones | `date-fns` v4 + `@date-fns/tz` (`TZDate`) | DST-safe project-timezone windows. Temporal is adopted natively once every supported browser ships it, instead of a polyfill in the main bundle |
| i18n | `next-intl`, single `en` catalog | English only, but no literal strings, so localization is not a rewrite |
| Auth client | Generated client calls to `/api/v1/auth/*` on the same origin | Our own auth module in the API ([19-api-specification.md](19-api-specification.md) section 3.1, [24-security.md](24-security.md) section 2); no auth SDK in the browser |
| Hosting and headers | `web` container behind the idraft Caddy gateway on the shared host; static security headers in `next.config.ts` `headers()`, the nonce-bearing CSP in `proxy.ts` (7.3) | Same origin as the API, so no CORS and one cookie. Cloudflare proxied DNS is optional and only caches static assets (4.11) |
| Errors and RUM | `@sentry/nextjs`, Web Vitals | `sendDefaultPii: false`, no session replay in V1 (tenant data on screen) |
| Testing | Vitest, Testing Library, MSW, Playwright, `@axe-core/playwright`, `vitest-axe` | Section 8 |

> Superseded by design system: record detail opens in the right inspector addressed by the `?inspect=<type>:<id>` query parameter (with `itab` for its tab), so the app uses no intercepting routes for drawers. See [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §2.7 and [ADR-DS-012-url-state.md](design-system/adr/ADR-DS-012-url-state.md).

### 2.1 Why ECharts

| Requirement | ECharts | Recharts | visx |
|---|---|---|---|
| 10,000+ points (matrix scatter, rank history across many competitors) | Canvas renderer, `large` mode, LTTB sampling | SVG only; one DOM node per point, slows above a few thousand | SVG by default; canvas is a custom build |
| Heatmaps (SERP feature strip, topic by engine grid) | Built in | Not built in | Primitives only, we build it |
| Vertical marker lines with labels (version boundaries) | `markLine` with tooltip | `ReferenceLine`, limited tooltip | Custom |
| Shaded bands (depth band, CI band) | `markArea` and stacked area bands | Possible with stacked areas | Custom |
| Accessibility aids | `aria` option generates a text description; decal patterns for color-blind users | Minimal | Whatever we build |
| Shared crosshair across small multiples | `connect` groups | Manual sync | Manual |
| Cost | Larger bundle (lazy loaded, section 4.11) | Small | Small, but high build cost per chart |

The hardest charts (depth bands, CI bands, markers, heatmaps, large scatters) are native in ECharts and custom work elsewhere. ECharts loads only on chart routes through `next/dynamic` with `ssr: false`.

## 3. Application architecture

### 3.1 Location in the repository

Directory layout: superseded by [design-system/26-implementation-guidelines.md](design-system/26-implementation-guidelines.md) section 2 (`src/components/ui`, `src/components/app`, `src/features`, `src/lib`). The listing below is kept for the dependency rules.

The app lives in `apps/web/` ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md): the repository holds `apps/web/`, `backend/`, `data/fixtures/`, `infra/` and `docs/`; pnpm for `apps/web`, no Turborepo). `apps/web` imports nothing from `backend/`. Its only link to the API is the committed OpenAPI document (`backend/openapi/v1.json`), from which `src/lib/api/schema.ts` is generated (a `.ts` file, because `--enum-values` writes runtime lists); enums, the permission list and the reserved slug list reach the app through those generated types. A dependency-cruiser rule forbids imports from outside `apps/web`.

```
apps/web/
  app/                      routes (3.2)
  components/ui/            shadcn primitives (copied)
  components/metric/        MetricTile, DeltaBadge, CiTooltip, InsufficientData, EstimateBadge
  components/charts/        EChart wrapper, RankHistoryChart, RateTrendChart, FeatureStrip, MatrixScatter
  components/table/         DataTable, ColumnChooser, CsvExportButton, VirtualRows
  components/evidence/      EvidenceViewer, CitationList, SerpSnapshotViewer
  features/<screen>/        screen-specific components, hooks, query definitions
  lib/api/                  generated schema.d.ts, openapi-fetch clients (browser, server), query keys, error mapping
  lib/format/               numbers, percents, ranks, dates (Intl + TZDate)
  lib/permissions/          can(), <Can>, route guards
  lib/flags/                feature flag reader
  messages/en.json          string catalog
  proxy.ts                  request proxy (Next middleware): session presence check, CSP nonce
```

> Superseded by design system: components use the canonical names `MetricItem` (not `MetricTile`), `MetricCell` (not `RateCell`), `URLCell` (not `UrlCell`), `SERPFeatureList` (not `FeatureIconsCell`), `ChartFrame` and `RankHistoryChart`, with metric components (`MetricStrip`, `MetricItem`, `Delta`) in `components/app/metric/` and charts in `components/app/chart/`. See [25-component-inventory.md](design-system/25-component-inventory.md) §23 (item 48) and [26-implementation-guidelines.md](design-system/26-implementation-guidelines.md) §2.

### 3.2 Route structure

```
app/
  layout.tsx                         root html, fonts, theme, providers (no data)
  (auth)/page.tsx                    home: a member goes to their first workspace; signed out, /login
  (auth)/layout.tsx                  centered card layout, no app shell
  (auth)/login, verify-email, reset-password, two-factor, invite
  [workspace]/layout.tsx             RSC: /api/v1/me, workspace resolution, permissions, flags
  [workspace]/page.tsx               project list for the workspace
  [workspace]/onboarding/            new project wizard (5.1)
  [workspace]/costs/                 5.16 (as built: redirects to [workspace]/[project]/costs)
  [workspace]/ops/                   runs, runs/[runId], dead-letters, providers, schedules (5.18; as built: runs redirects to [workspace]/[project]/ops/runs)
  [workspace]/settings/              workspace, members, integrations, projects, budgets, notifications (api-keys deferred, 5.19.3)
  [workspace]/[project]/layout.tsx   project shell, filter context, data-version poller
  [workspace]/[project]/page.tsx     Overview (5.2)
  [workspace]/[project]/rankings/            Rank Tracker (5.3), rankings/import
  [workspace]/[project]/keywords/[tkId]/     Keyword Detail (5.4)
  [workspace]/[project]/pages/, pages/[urlId]/          Landing Pages, Page Intelligence (5.5)
  [workspace]/[project]/prompts/, prompts/[promptId]/   Prompt Explorer (5.6)
  [workspace]/[project]/panels/, panels/[panelId]/      Panels (5.7)
  [workspace]/[project]/matrix/                          SEO + AI Matrix (5.8)
  [workspace]/[project]/citations/[tab]/                 Citation Intelligence (5.9)
  [workspace]/[project]/competitors/                     Competitor Intelligence (5.10)
  [workspace]/[project]/topics/                          Topic Explorer (5.11)
  [workspace]/[project]/discovery/keywords, discovery/prompts   Inboxes (5.12, 5.13)
  [workspace]/[project]/diagnostics/keywords/[tkId], diagnostics/prompts/[promptId]  (5.14)
  [workspace]/[project]/first-party/[source]/           GSC, Bing, GA4, Cloudflare, imports (5.15)
  [workspace]/[project]/alerts/                          rules, rules/[id], events, digests (5.17)
  [workspace]/[project]/settings/                        general, entities, entities/[id], taxonomy, engines, schedules
  [workspace]/[project]/@drawer/(.)keywords/[tkId]       intercepted quick view from tables
  [workspace]/[project]/@drawer/(.)prompts/[promptId]
```

> Superseded by design system: project routes and their page tabs are owned by the navigation spec (for example `/seo/rankings`, `/seo/keywords/[tkId]`, `/ai/prompts/[promptId]`, `/ai/citations`, `/ai/sources`, `/discover/keywords`, `/integrations`), and the `@drawer` slots are not built. See [11-navigation.md](design-system/11-navigation.md) §1.1.

Built so far (web app foundation, 2026-10-01; `apps/web/src/app`):

| Route | What it is |
|---|---|
| `/` (`(auth)/page.tsx`) | Sends a member to their first workspace; signed out, to `/login`. Without a workspace, or after an invitation that could not be accepted (`?invitation=<reason>`), it shows that screen in the auth layout, with Sign out |
| `/login`, `/two-factor` | Sign in, then the code prompt for a user with two-factor on |
| `/reset-password` | Request a link; with `#token=` in the address, set the new password |
| `/verify-email` | Confirms the address from `#token=`; offers a new link |
| `/invite` | Registration by invitation from `#token=`. There is no sign-up without an invitation |
| `/[workspace]` | The workspace's project list (top bar, no sidebar) |
| `/[workspace]/[project]` | The project shell. Redirects to the first live destination the member can open, in sidebar order: Rankings, or Costs for a billing member, who cannot open the data pages |
| `/[workspace]/[project]/ops/runs` | Operations > Runs of the project (`data:read`), a sidebar item; the project is the route, the month and the filters are in the query |
| `/[workspace]/[project]/costs` | Costs (`costs:read`), a sidebar item. The data is the whole workspace's, whichever project it is opened in: the header says "All projects in {workspace}" until the Project filter holds a project |
| `/[workspace]/ops/runs`, `/[workspace]/costs` | The old routes, redirected on the server (the routes have no `loading.tsx`, so no workspace shell or skeleton is sent ahead of the redirect; Next 16 answers such a page redirect with status 200 and the redirect in the document) to the same page of the first project the member can open, with the query kept (Runs honours a legacy `?project=<slug>`). A member who can open no project stays on them, in the workspace shell |
| `/[workspace]/[project]/settings/profile`, `security`, `preferences` | Your account; `settings` redirects to Profile |
| `/[workspace]/[project]/settings/general` | Project settings > General: name, address, time zone, deep check day, default language; pause, resume and archive (workspace setup, 2026-10-01) |
| `/[workspace]/[project]/settings/workspace`, `members` | Workspace settings > General (name, address, time zone) and Members and roles (members, role and project access, removal; invitations for `members:manage`) |
| `/[workspace]/onboarding` | New project, step 1 of 5.1 (Basics); a 404 for a member who may not create projects or is limited to some |
| `/[workspace]/settings/profile`, `security`, `preferences`, `workspace`, `members` | Settings outside any project (settings follow-ups, 2026-10-01): the same screens in the workspace shell, without the Project settings group; `settings` redirects to Profile. The workspace root's account menu opens it, so a member who can open no project still reaches their account and the workspace |
| `/new` (`(auth)`) | Create a workspace, for a platform operator while sign-up is by invitation; a 404 for anyone else |
| `/[workspace]/[project]/[...rest]` | Catch-all for planned destinations: the 404 page inside the shell |
| `/design-system`, `/design-system/[section]` (`(internal)`) | The component preview; a 404 in production builds ([26-implementation-guidelines.md](design-system/26-implementation-guidelines.md) section 10) |

Tokens from emails arrive in the URL fragment (`/verify-email#token=`, `/reset-password#token=`, `/invite#token=`), so they never reach a server log. `useFragmentParam` (`src/lib/url/use-fragment-param.ts`) reads the fragment once after mount and removes it from the address bar with `history.replaceState`. `invite/[token]` is not a route. An invitation is accepted with `POST /api/v1/invitations/accept` (`{ token }`) after the person has registered and signed in: the token follows them to sign in in the fragment (`/login#invitation=<token>`), and acceptance opens `/{slug}` of the workspace.

- URL segments use workspace and project **slugs**. `/api/v1/me` returns memberships with `{id, slug}` pairs, so the layout resolves slugs to ids without an extra request. API calls always use ids ([24-security.md](24-security.md) section 4).
- Static segments (`onboarding`, `costs`, `ops`, `settings`) win over `[project]` in Next routing, so project slugs must not use them. The reserved list is an enum in the API's OpenAPI document (so it is in the generated types), and the project create form validates against it.
- Intercepting routes give a drawer quick view when a user clicks a row in a table; opening the same URL directly loads the full page. Closing the drawer restores table scroll position and filters because they live in the URL.

> Superseded by design system: a row click opens the right inspector on the list page through `?inspect=<type>:<id>` (push on open, replace for tab and record changes), a pasted or reloaded URL reopens the same list with the same record, and the full page is reached through "Open page". See [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §2.7.

### 3.3 Layouts

| Layout | Renders | Data |
|---|---|---|
| Root | `<html>`, theme class, font, `QueryClientProvider`, `NuqsAdapter`, `IntlProvider`, Toaster | none |
| `(auth)` | centered card, product name | none |
| `[workspace]` | top bar (workspace switcher, project switcher, user menu), permission context, flag context | `/api/v1/me` on the server with the forwarded cookie |
| `[workspace]/[project]` | left navigation (grouped: Overview; SEO; AI; Cross-channel; Discovery; Data; Alerts; Settings), global filter bar slot, data-version poller, setup checklist banner until onboarding completes | project summary (timezone, engines, entities, phase flags) |

> Superseded by design system: sidebar groups and items (Overview, Matrix; SEO; AI Visibility; Competitors, Topics, Discover; Reports, Integrations, Settings) follow the navigation spec, the project switcher sits at the top of the sidebar and the workspace in the top bar breadcrumb, and `SetupChecklist` appears only on Overview (other pages name the missing step in their empty states), not as a banner on every project page. See [11-navigation.md](design-system/11-navigation.md) §1.1 and [23-application-patterns.md](design-system/23-application-patterns.md) §13.

Metadata: the root layout sets the title template (`%s · checknext.io`, the product name from the catalog) and `robots: noindex, nofollow` for every page, because everything sits behind sign-in and shows tenant data. The sign-in pages carry the same tag.

### 3.4 Server and client component policy

1. **The shell is RSC.** Layouts and page frames render on the server and fetch only identity and configuration (`/api/v1/me`, project summary, flags) from the API over the Docker network (`API_INTERNAL_ORIGIN`, the `api` service) with the incoming `cookie` header forwarded and `cache: 'no-store'`. `web` and `api` run on the same host, so this call never leaves the host (section 9, [ADR-022](adr/ADR-022-python-backend-simplified-platform.md)).
2. **Analytics data is client-side.** Tables, charts and tiles fetch through TanStack Query from the browser as same-origin requests to `/api/v1` (the session cookie is sent automatically): instant filter changes, cached back-navigation, no extra server hop ([03-system-architecture.md](03-system-architecture.md) section 7.4).
3. **Server prefetch where first paint matters.** Overview tiles and the Keyword Detail header are prefetched with `queryClient.prefetchQuery` and handed over through `HydrationBoundary` under the same query key. Tables are never server-prefetched.
4. **No server actions for mutations.** Mutations go from the browser to the API so its Origin check applies ([24-security.md](24-security.md) section 2.1); a server action would call the API from the `web` container instead, outside the browser's Origin check.
5. `"use client"` boundaries sit at feature components, not pages.

### 3.5 API client and data layer

- **Generated client.** `openapi-typescript` generates `src/lib/api/schema.ts` (with `--enum-values`) from the committed OpenAPI document that FastAPI produces ([19-api-specification.md](19-api-specification.md) sections 1.3 and 1.4); `schema.test.ts` regenerates it with the `gen:api` script and fails on a difference, so a stale client fails the test run. `openapi-fetch` (`createClient<paths>()`) is the only HTTP client. The generated paths already start with `/api/v1`, so both clients take an origin, not a base URL ending in `/api/v1`. The browser instance uses the page's own origin, so every call is a same-origin request to a relative `/api/v1/...` path and carries the `__Host-session` cookie without CORS. The server instance (`serverApi()`, `server-only`), used only by server components, uses `API_INTERNAL_ORIGIN` (origin only; the `api` service on the Docker network), forwards the incoming `cookie` header and the render's `x-request-id`, and forwards nothing else.
- **TanStack Query wrapper.** `lib/api/query.ts` turns a path template and its typed params into `queryOptions` (`apiQuery('/workspaces/{workspace_id}/projects/{project_id}/tracked-keywords', { params })`) and mutations into `mutationOptions`. The wrapper derives the query key, unwraps `data`, and throws a typed `ApiProblem` for any `application/problem+json` response so section 3.7 can branch on `code`. A list a screen shows whole (a workspace's members, invitations and projects) uses `apiAllPagesQuery`, which reads every offset page (`lib/api/pages.ts`, at most 50 pages of 200) and answers them as one page; the server's project list reads its pages the same way. Each page after the first starts one item early, and that item, named by the caller's `idOf`, must be the last one read: when it is not, when `total` moved, or when a page brings nothing new before `total` is reached, the list changed meanwhile and is read again from the start. After three readings in all that each changed, the query fails (`ListChangedError`), and a list longer than 50 pages hold fails too (`ListTooLongError`): a screen never shows part of a list. Each page's shape (`data` and `page.total`) is checked at runtime, the one answer this wrapper does check.
- **Validation.** Request bodies are typed by the generated types and forms validate with zod before sending; the API validates every request and every response against its Pydantic models and is the authority. Responses are therefore not re-parsed at runtime, except the page shape `apiAllPagesQuery` checks before it joins pages. Principle 2 is still enforced at render time: a `MetricValue` without `denominator` or `n_observations` renders the contract error state.
- **Query keys** are hierarchical: `['ws', wsId, 'p', projectId, domain, resource, normalizedFilters]`, with filters key-sorted and defaults dropped so equivalent URLs share a cache entry.
- **Freshness through `data_version`.** The project layout polls `GET {P}` (field `data_version`, doc 19 section 3.3) every 60 s while visible and on focus; a change invalidates every analytics query under the project key. Analytics `staleTime` is 5 minutes (matches the API's Redis cache); configuration is 30 s.
- **Run progress** (Check now, Run prompt now, imports) polls at the `Retry-After` interval the API returns until terminal ([19-api-specification.md](19-api-specification.md) section 2.10; [21-scheduler-workers.md](21-scheduler-workers.md) section 11).
- **Mutations.** Inbox triage is optimistic with rollback. Changes to a measurement instrument (core panel, prompt version, aliases, schedules, budgets) are pessimistic: confirm, wait, refetch.

Endpoint paths follow [19-api-specification.md](19-api-specification.md) section 3. Some "Data:" lines in section 5 still use shorter indicative paths written before doc 19; where this document and doc 19 differ, doc 19 wins (see the review log for the mapping).

### 3.6 URL state

All filters, sort, visible columns (when not default), selected tab, compare mode and window live in the query string through `nuqs` parsers defined once in `lib/filters/parsers.ts`. Defaults are omitted from the URL. Examples: `?loc=2840&dev=desktop&win=90d&cmp=prev&eng=chatgpt_web,gemini_web&topic=t_12&branded=exclude`. Alerts, digests and saved views link to these URLs, so a notification opens the exact filtered view.

### 3.7 Errors

| Condition | Handling |
|---|---|
| 401 `unauthenticated` | Clear query cache, redirect to `/login?next=<path>` |
| 403 `fresh_session_required` (sensitive action within 10 min rule, [24-security.md](24-security.md) section 2; doc 19 section 2.7) | Open re-authentication dialog (password or TOTP), then retry the original mutation once |
| 403 `two_factor_enrollment_required` (owner or admin without TOTP) | Not sent for now: two-factor is opt-in and its setup screen is deferred (the product owner's decision of 2026-09-30). When enforcement arrives, redirect to the setup screen |
| 403 | Inline "You do not have permission" panel naming the required permission; no retry |
| 404 | Route-level `not-found.tsx`. Cross-tenant ids return 404 by design, so the copy never implies the object exists |
| 409 `conflict` (a lock timeout: nothing was written, doc 19 section 2.7) | Safe to retry once: the query client repeats queries and writes once, a write only when the wait is short (`src/lib/api/retry.ts`). If it fails again, a resource form gets the `conflict` outcome of `applyProblem` (`src/lib/forms/apply-problem.ts`), the same as a 412; the account forms, which do not use it, show their failed-save sentence |
| 412 `precondition_failed` (stale edit: `If-Match` no longer matches, once the API sends ETags) | Dialog showing the server version with "Reload" and "Overwrite" where the API allows overwrite |
| 422 validation | Field errors mapped onto react-hook-form by path |
| 429 | Toast with retry-after countdown; queries back off automatically |
| `budget_blocked` on a triggered run | Inline notice with estimate, budget name and a link to Budgets |
| 5xx, network | Query error state with "Retry" and a Sentry event id |

Each route segment has `error.tsx` (client error boundary with reset) and `loading.tsx` (skeleton). Chart and table components also carry their own error boundary so one failed widget does not blank a page.

### 3.8 Loading and empty states

- Skeletons match final layout dimensions to hold CLS under budget. Tiles show a grey value bar and a grey denominator line; tables show 12 skeleton rows with real headers; charts show axes with a shimmer area.

> Superseded by design system: skeletons pulse (opacity 1 to 0.6 over 1.5 s, static under reduced motion) and never shimmer; chart skeletons show real axes and one flat `--chart-band` block with no fake series. See [17-empty-loading-error-states.md](design-system/17-empty-loading-error-states.md) §3.1 and [21-motion.md](design-system/21-motion.md) §8.1.

- Filter changes keep previous data visible with reduced opacity (`placeholderData: keepPreviousData`) and a thin progress bar, instead of reverting to skeletons.

> Superseded by design system: during a refetch the previous data stays at full opacity (no dimming) and a static 2 px `RefetchBar` in `primary` appears at the top edge of the refetching region. See [17-empty-loading-error-states.md](design-system/17-empty-loading-error-states.md) §3.4 and [21-motion.md](design-system/21-motion.md) §6.

- Empty states always say why and what to do: "No keywords tracked yet. Add keywords or import a CSV", "First rank check scheduled for 02:00 Europe/Berlin", "No prompts in the core panel. Promote prompts from the discovery panel". Empty states for users without write permission omit the action and name who can do it.

### 3.9 Permission-aware UI

Permissions come from `/api/v1/me` as a flat list per workspace, drawn from the API's permission enum (doc 19 section 2.13, also present in the generated types), the same source the API enforces ([24-security.md](24-security.md) section 3.2). The client never decides access; it only avoids offering actions that will fail.

| Rule | Example |
|---|---|
| **Hide** navigation and actions the role can never perform in this workspace | Viewer sees no "Add keyword" button, no Settings > Members, no Ops |
| **Disable with a reason** when the action exists for this role but is blocked right now | Editor on a locked core panel: "Core panel changes need an admin (panels:core:modify)"; analyst hitting the manual run quota: "20 manual runs per project per day reached"; budget blocked |
| **Show read-only** forms when the user can read configuration but not edit | Analyst viewing entities and aliases |
| **Project restriction** | Members limited to some projects see only those in the project switcher; direct URLs to other projects render the 404 page |

`<Can permission="keywords:write">` and `useCan()` wrap every action. A unit test renders each screen with each role fixture and snapshots the set of visible actions.

### 3.10 Feature flags and phase gating

Flags come from the API in `/api/v1/me` (`features: string[]` per workspace), backed by the API's own configuration (`idraft.config`, platform defaults plus per-workspace overrides). There is no Vercel or edge flag service; server components read flags from the same `/api/v1/me` call as the rest of the shell. The frontend uses them for two purposes: phase gating (a screen whose API is not live yet is absent from navigation) and gradual rollout. Navigation items, routes and columns check flags; a route visited while its flag is off renders the 404 page. Flags are never used for authorization.

> Superseded (web app foundation, 2026-10-01): `/api/v1/me` has no `features` list, and the backend does not plan one. Phase gating is the navigation registry, `src/lib/navigation/registry.ts`: the destinations of [11-navigation.md](design-system/11-navigation.md) §1.1 (14 when this was written, 16 as built with Runs and Costs), each `live` or `planned`. Only Settings was live then; Rankings, Runs and Costs are live now. A planned destination is absent from the sidebar, the breadcrumb and the project switch, and its path renders the 404 page inside the shell. There is no flag context and no gradual rollout; if one is needed later, it comes from a new API field.

> As built (AI visibility web scaffold, WP-02, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-02-web-scaffold.md`): ten route files exist for the pages that are not built yet: `/ai`, `/ai/citations`, `/ai/sources`, `/ai/prompts/[promptId]`, `/competitors`, `/discover/[tab]`, `/reports`, `/matrix`, `/settings/alert-rules` and `/settings/retention`. Each is two lines that re-export the project's catch-all route, so it renders the same 404 page inside the shell as before, and each names the work package that replaces the file when it flips its registry entry to `live`. `registry.test.ts` now pins which keys are `planned` (overview, matrix, rankings, pages, aiOverview, citations, sources, competitors, discover, reports), so a flip is a deliberate one-line change of that test. The two settings routes have no registry key: they go live when their package adds its section to `features/settings/settings-frame.tsx`, which needs a lease.

### 3.11 Formatting and i18n readiness

- English only in V1. All UI strings live in `messages/en.json`; no string literals in components (ESLint rule `no-literal-string` in JSX, with an allowlist for symbols).
- Locale for number and date formatting comes from the user profile, defaulting to the browser's English locale (`en-US`, `en-GB`). All formatting goes through `lib/format`:
  - Rates: `34%` for headline values; one decimal only when the interval half-width is under 2 points.
  - Intervals: "29% to 39%" (never a dash).
  - Counts: full digits in tables (`12,480`), compact in tiles (`12.5K`) with the full value in the tooltip.
  - Ranks: integers; averages with one decimal and the ranked count ("7.4 across 612 ranked of 1,000").
  - Currency: USD with 2 decimals, 4 decimals for unit costs under one cent.
- Copy rule: no em-dashes or en-dashes in any string. A unit test scans `messages/en.json` and fails on U+2014 and U+2013.

### 3.12 Time and time zones

- Every project has a timezone. Business dates (`observed_date`, rollup dates, week starts) arrive from the API already computed in that timezone ([04-data-model.md](04-data-model.md)); the frontend displays them as plain dates and never converts them.
- Timestamps (`observed_at`, run times) arrive in UTC and are displayed in the project timezone with its abbreviation ("02:14 CEST"). A tooltip shows the viewer's local time when it differs.
- Date windows ("Last 30 days", "This month") are resolved in the project timezone with `TZDate`, then sent as `from` and `to` ISO dates plus `tz`. Weeks start on Monday (ISO), matching `week_start` rollups.
- Workspace-level screens (Costs, Ops) use the workspace timezone and say so in the header. Provider cost days that are UTC-based are labeled "UTC day".

## 4. Global UI patterns

### 4.1 App shell

```
+--------------------------------------------------------------------------------+
| [Workspace v] / [Project v]            search (/)      alerts bell   user menu |
+-----------+--------------------------------------------------------------------+
| Overview  | Filter bar: Location v  Device v  28 days v  vs previous v  ...    |
| SEO       |--------------------------------------------------------------------|
|  Rankings |                                                                    |
|  Pages    |                         page content                               |
| AI        |                                                                    |
|  Prompts  |                                                                    |
|  Panels   |                                                                    |
|  Citations|                                                                    |
| Cross     |                                                                    |
|  Matrix   |                                                                    |
|  Topics   |                                                                    |
|  Compet.  |                                                                    |
| Discovery |                                                                    |
| Data      |                                                                    |
| Alerts    |                                                                    |
| Settings  |                                                                    |
+-----------+--------------------------------------------------------------------+
```

Superseded: the navigation structure is defined in [design-system/11-navigation.md](design-system/11-navigation.md) and viewport support (1280 full, tablet review and triage, mobile monitoring) in [design-system/19-responsive-behavior.md](design-system/19-responsive-behavior.md).

> Superseded by design system: the shell sketch above is historical; the sidebar follows the navigation spec's groups and 28 px items, and the top bar holds the breadcrumb (workspace and project menus), a search trigger that opens the command palette (`⌘K`), notifications, help, theme and user menu. See [11-navigation.md](design-system/11-navigation.md) §1.1, §2 and §4.

### 4.2 Filter bar

One component, configured per screen with the filters that apply. Filters not relevant to a screen are not shown (not disabled).

| Filter | Values | Notes |
|---|---|---|
| Location | project locations (country, then city) | SEO and AI screens both filter; AI filters to locations in the same country ([15-seo-ai-correlation.md](15-seo-ai-correlation.md) section 2.1) |
| Device | desktop, mobile | SEO only. AI screens hide it because device is engine-level |
| Date window | 7, 28, 90 days, 12 weeks, custom; weekly screens snap to weeks | Resolved in project timezone |
| Compare | none, previous period, same period last year, custom | Drives deltas; paired vs unpaired method is chosen by the API and shown in the delta tooltip |
| Engine selector | multi-select grouped by class: **Consumer UI** (ChatGPT, Gemini), **SERP AI** (AI Overview, AI Mode), **Official API** (benchmarks) | Each option shows its class label. Selecting engines from two classes shows per-engine columns, never a pooled value. Engines with `exposes_fanout = false` grey out fan-out widgets |
| Group, tag, topic, cluster | tree pickers from taxonomy | Topic is subtree-aware; a note says "Topic totals do not sum to the project total" |
| Intent, funnel stage | enums | |
| Panel | core (default on AI screens), discovery, experiment, custom | Membership at observation time, per doc 16 rule 8 |
| Branded | exclude (default), only branded, include with separation | "Only branded" is the Branded prompts view. There is no "pool branded and non-branded" option |

Active filters render as removable chips below the bar with a "Reset" link. A filter count badge shows on narrow widths.

> Superseded by design system: active filters are neutral `FilterChip`s inline in the `FilterBar` after the always-visible scope controls, followed by "+ Filter" and a "Clear all" link, and below 768 px the bar collapses to a "Filters (3)" button that opens a sheet. See [13-filters-search.md](design-system/13-filters-search.md) §2.

### 4.3 Saved views

A saved view stores a screen id, the URL query string, visible columns and sort, a name, and visibility (private or workspace). Analysts create private views; editors and above can also create workspace views (`views:write`, doc 24 section 3.2). Views appear in a dropdown next to the page title and as optional pinned items in navigation. Opening a view whose filters reference deleted objects (a removed tag) shows a warning chip "1 filter no longer exists" and ignores that filter. Saved views are stored by the API, never in localStorage, so they follow the user across devices.

> Superseded by design system: the `SavedViewMenu` sits in the page header title row on table pages, inboxes, Matrix and Competitors only (not on Overview, detail pages or settings), and saved views are never pinned as sidebar items. See [23-application-patterns.md](design-system/23-application-patterns.md) §14 and [11-navigation.md](design-system/11-navigation.md) §1.

### 4.4 Metric tile

> Superseded by design system: summary metrics render as one borderless `MetricStrip` of `MetricItem`s (label, value with `Delta`, context line with the denominator), and a bordered `MetricCard` is allowed only as a single-metric detail header card or in `QuadrantSummary`. Non-detectable deltas show signed points in `foreground-secondary` without a `~` glyph. See [23-application-patterns.md](design-system/23-application-patterns.md) §2 and [14-badges-status.md](design-system/14-badges-status.md) §5.

```
+--------------------------------------------+
| Mention rate  ChatGPT  [consumer UI]    (i) |
| 34%              ~ +2 pts                   |
| 612 of 1,800 obs · 250 prompts · 28 days    |
| [Estimate] [|v2 boundary]                   |
+--------------------------------------------+
```

| Element | Source field | Behavior |
|---|---|---|
| Label, engine, class chip | `metric`, `engines`, `observation_class` | Class chip is always visible on AI tiles |
| Value | `value`, `unit` | `null` renders the insufficient or no-data state (4.5), never 0 |
| Delta | `delta.value`, `delta.is_detectable` (`MetricComparison`) | Colored only when `delta.is_detectable === true` (4.7). Grey with "within normal variation" otherwise |
| Denominator line | `numerator`, `denominator`, `n_observations`, `n_prompts` or `n_keywords`, `window` | Always visible, not only on hover |
| CI tooltip | `ci.low`, `ci.high`, `ci.method`, `aggregation` | Hover or focus on the value: "95% interval 31% to 37% (Wilson on pooled counts). Prompt-weighted." |
| Method link | `method`, `method_version` | (i) opens a popover with the plain-language definition, formula reference (doc and section), and method version, plus "Open statistics drawer" on AI rates |
| Estimate badge | `is_estimate` | "Estimate" chip with the method string on hover (CTR-based clicks, search volume, modeled AI demand) |
| Version boundary icon | `version_boundaries` inside the window | Icon with count; hover lists component, from, to, date |
| Source label | first-party metrics | "GSC", "GA4", "Bing (sampled)" chip, never mixed into synthetic tiles |

Comparisons use `MetricComparison` from [19-api-specification.md](19-api-specification.md) section 2.6: `current`, `previous` and `delta { value, ci, is_detectable, label, discordant }`, with interval methods `paired_bootstrap`, `newcombe` and `mcnemar_exact`.

### 4.5 Unknown, insufficient and absent states

| State | When | Display |
|---|---|---|
| **Not yet collected** | No run has completed for the scope | "First check scheduled for <time>" |
| **Insufficient data** | Below the minimum sample: fewer than 4 valid observations per engine in window for AI rate cells ([15-seo-ai-correlation.md](15-seo-ai-correlation.md) section 3); flip rate with T < 3; keyword volatility with fewer than 10 ranked checks; GSC position with fewer than 20 impressions | Hatched cell, text "Insufficient data", tooltip "3 valid observations; 4 needed". Counts are still shown ("1 of 3 runs") where doc 17 section 3.3 asks for counts |
| **Not applicable** | Surface absent: AI Overview citation rate when no AIO appeared in window | "No AI Overview in window" with the presence rate |
| **Beyond depth** | Rank NULL with `depth_requested` | "Not in top 20" chip (depth from the row), never a number |
| **Collection issue** | Valid-observation rate below 90% or stale flag set | Warning icon linking to the run in Ops; the value, if any, is still shown |
| **Uncertain** | Uncertain mentions excluded from rates | Footnote "12 uncertain mentions excluded" with a link to review |

> Superseded by design system: in table cells beyond depth renders as `>20` text and a below-minimum sample as a hatched cell reading "Insufficient" (or the count), while "not in top 20" and "Insufficient data" are used in tiles, the inspector and screen-reader text. See [22-content-formatting.md](design-system/22-content-formatting.md) §3 and [17-empty-loading-error-states.md](design-system/17-empty-loading-error-states.md) §8.

### 4.6 Chart conventions

All charts go through one `EChart` wrapper that applies these rules; feature charts pass data and semantic options, not raw ECharts config.

1. **Version boundaries.** Every series response carries `version_boundaries`; the wrapper draws a dashed vertical `markLine` at each with a short label and a tooltip (component, from, to, date). Prompt versions, extractor versions, model changes, panel membership changes, CTR curve versions and competitor additions (SOV) all use it.
2. **Depth-aware rank charts.** Inverted y-axis from 1 to depth. Below the depth line sits a hatched band labeled "Not in top 20" (per-check depth; the boundary steps when depth changes). Beyond-depth checks are hollow markers inside the band; lines break there (`connectNulls: false`) and never run into the band. Deep checks use a distinct marker; "Show deep checks" extends the axis to 100.
3. **CI bands for AI rates.** Point estimate as a line, 95% interval as a shaded band; insufficient points are hollow with no band. Tooltip: `k of n`, prompts, interval, method.
4. **Separate axes per channel.** Different units never share an axis and dual y-axes are not used; cross-channel views are stacked small multiples with a shared time axis and linked crosshair (`echarts.connect`). Organic and absolute rank may share an axis, both named in the legend.
5. **Engines as separate series.** A cross-engine average, when shown, is a distinct dashed series named "Equal-weight average (3 engines)".
6. **Estimates** (estimated clicks, AIO-adjusted clicks) use a dotted line and "Estimate" in the series name.
7. **Events** (entered top 10, URL changed, AIO appeared) are small glyphs on the x-axis with tooltips, toggled from the legend.
8. **Table fallback.** Every chart has a "Table" toggle rendering the same data (including n and interval columns) with CSV export, and an `aria-describedby` summary sentence produced by the feature component (4.10).
9. **Tooltips are text only.** Custom `formatter` functions must escape every collected string with `echarts.format.encodeHTML` or return plain text; a lint rule flags formatters that concatenate strings without the escape helper (section 7.3).
10. Animations are off when `prefers-reduced-motion` is set, and off for charts with more than 2,000 points.

> Superseded by design system: chart animation is off for all charts (`animation: false` in the wrapper's base option, not overridable by features). See [21-motion.md](design-system/21-motion.md) §6.

> As built (AI visibility chart platform, WP-04, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-04-chart-platform.md`): `ChartFrame` has two kinds. Line and bar draw from the frame's own series as before; `kind: 'html'` takes a body function (it receives `patterns`) and its own `table`, so a list of bars gets the same title row, legend, Table toggle, footnote and menu. `status` now also takes `refetching` (the chart stays at full opacity, a 2 px bar runs, and "Updating" appears only after 400 ms), `empty` and `error` (each with its reason and action or Retry), and a `notice` (stale or partial) sits in the meta line and travels with the exported picture. The overflow menu is a typed config, `menu: { fileName, png, csv, link }`: line and bar charts get PNG and CSV from the frame; an html chart passes its own `ChartPngBody` and `CsvTable`. The PNG is drawn offscreen in the light theme (the `dark` class is lifted while the colors are read and restored in `finally`), with the title, meta, notice, legend and footnote, and `chart-png.ts` loads only through `import()` when the item is chosen. CSV writes a gap as an empty cell, never 0, and the cell text ("4 of 10 answers") where the Table shows it. `ChartLegend` is extracted (toggle buttons with `aria-pressed`, a polite announcement, dot, line and marker swatches; a hidden series is struck through in a muted color, not dimmed, so text contrast holds). `rateTipRow` and `rateTipText` write one tooltip row for every chart: a percent and its interval only beside the answers they come from, a thin point says its answers instead, an unknown value is never 0, and a pooled point says over how many weeks. `SmallSampleMarker` has a text and a cell form (the cell form is `InsufficientPill`); the point form is `smallSamplePoint` in `lib/charts`, used for hollow points. `boundaryMarkLines` draws version and model boundaries as a dashed line with a label from a series that has no data, dropping a boundary whose date is not on the axis; its color is the new `foregroundMuted` chart token (`ChartTokens`, read from `--foreground-muted`). `rateBandOption` takes `previousId` (a reference series that gets no band and lists last in the tooltip) and `boundaries`. `SparklineCell` has kinds `count`, `rate` (a flat range of at least 0.2 around the row's own values) and `rank` (inverted, a fixed depth of 20, the line breaks past it), a `density` prop (16 px compact, 20 px default, 20 when omitted so existing call sites do not change), the tone `own`, and `useSparklineTip` for the last seven points as the table's cell tip. The parts are shown on `/design-system/charts` in both themes and both densities, with `e2e/flows/ai-chart-platform.spec.ts` covering axe at 390, 768, 1024 and 1280 px, the keyboard menu path, CSV and PNG downloads, the light PNG from the dark page, Copy link, Table and Retry. Not built here: the DS 17 chart skeleton (a real title row and a flat block), pinned tooltips (DS 10), the "last visible series cannot be hidden" rule of DS 25, an inspector-variant specimen on the design-system page (a unit test covers the variant), and a legend that follows the chart's marker shapes (the frame's legend still draws dots; `ChartLegend` supports marker swatches for callers that choose them). `features/rankings/gsc-trend-cell.tsx` still colors a sparkline green or red through the `positive` and `negative` tones, against DS 15 section 9; that is for its owner. DS 25 section 10.1 (controlled `view`, `moreActions`) is reconciled by WP-72.

> As built (AI visibility chart bar parts, WP-05, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-05-chart-bars.md`): four HTML chart parts in `components/app/chart/`, each meant for the body of a `ChartFrame` of kind `html`, and each with its own table component and a pure CSV builder (every header and cell through `safeText`, a gap is an empty cell). They never import each other and have no status prop: loading, empty and error belong to the frame. Every row value is one of three kinds: a value (with the text that carries its count), a thin sample (fewer than 4 answers: the words "3 answers" and no bar) or none (its reason, never 0). Every row is named once for assistive technology from a `sr-only` text, and the visual part is `aria-hidden`; a row link has a visible focus ring and the hidden parts have no tab stop. Hrefs are typed `Route`, so a part takes a static route or a `#hash`; a caller with a dynamic path needs `as Route`. `BarList` has a comparison mode (your row in `chart-1`, every other row `chart-bar-neutral`) and a distribution mode (a fixed order, colors from `BarScaleColor`, which now includes `seq-1` to `seq-7`), a limit with a "Show all" link, a badge, a change drawn by `Delta` (colored only when detectable) and a context text beside every percent; from 448 px the label, the track and a 112 px value column share one line, and from 672 px the context, badge and change sit in a fixed 224 px slot, so every row of a list has the same track width and one percent is the same length everywhere (a browser measurement found the track width varying with the text beside it, and `StepBars` had the same defect; both now give every row the same fixed slot, on its own line from 448 px and inline from 672 px, so the tracks measure the same on every row at every width). `StackedShareBar` draws 100% stacked bars for one denominator per row with a pattern per segment when Patterns is on, a legend table that always sits under the bars (names, shares and counts), an inside label on a solid chip of the segment's own fill whose text color passes 4.5:1 in both themes (`LABEL_ON`, pinned by a test that reads `tokens.css`; `rank-band-3` gets no inside label because neither text color passes in dark), and an image name that says "No data" for an outcome that is not known (a bar with a missing cell stops short instead of stretching to 100%). `ShareBarCell` is the 96 x 12 px version for a table row. `StepBars` shows steps in groups: one scale for every group unless a group has its own `scaleMax` (a different unit), the share of the step before in a fixed slot, the own steps in `chart-1` and the others in `chart-reference` (the count beside every bar carries the meaning, because only BarList's neutral bar is exempt from the 3:1 bar contrast of DS 15), a thin share that keeps the step's bar but writes "3 answers" in place of the percent, and links. `IntervalBar` has a diverging form (a bar from 0 to the change in points with its 95% interval as a line, one zero line) and a dumbbell form (the two rates as a hollow and a filled dot, and the change with its interval on a second axis); the bar color comes only from `formatMetricDelta` on a points-only input (`PointsDeltaInput`), so a change inside normal variation is grey, and a test fails if the tone is taken from the sign of the estimate; an interval beyond the domain is clamped without a marker, so the domain must come from `changeDomain(rows)`. The parts are shown on `/design-system/chart-parts` (11 specimens tied to CH-02, CH-03, CH-07, CH-08, CH-09, CH-10, CH-16, CH-30, CH-36, CH-42, WB-PD-05 and WB-TI-11) with `e2e/flows/ai-chart-bars.spec.ts` (axe at 390, 768, 1024 and 1280 px in both themes, row links by keyboard, Table, Patterns, CSV and the density control). The sequential colors `bg-seq-1` to `bg-seq-7` were added to `styles/globals.css` for the heat maps of WP-06. Not built here: a PNG for these parts (a generic `barsPngBody` needs a lease on the WP-04 files and bar tokens in `ChartTokens`), the DS 15 section 5.2 segment tooltip, axis tick labels on the dumbbell (its values are in the table and the row's accessible text), a hatched `rank-band-none`, an engine icon prop on `BarList` (the label takes an icon node), a marker for a clamped interval, and a legend swatch that follows the chart's marker shapes. Open from WP-04, still open: a throwing caller `csv()` in `chart-menu.tsx` is not caught by the frame, and the 30 second per-section timeout of `registry.test.tsx` is tight under load.

> As built (AI visibility chart grids, WP-06, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-06-chart-grids.md`): the ScatterChart module `components/app/chart/echart-scatter.tsx` registers the scatter series in its own module, so `echart.tsx` carries no scatter code. Nothing imports it statically: the guard test `echart-scatter.test.ts` fails on a static import. Bundle proof for the route `/[workspace]/[project]/ai/prompts` (Turbopack build, Next 16.3.7): the committed tree is identical to before, with 41 chunks, 2,877,400 raw bytes and 896,979 gzip bytes, a difference of 0 bytes against the 256 byte allowance. With a scratch consumer page (not committed), the scatter series lands in one 3,133 byte gzip chunk that is not in the `/ai/prompts` chunk set, while the shared echarts chunk (the one holding `series.line`) grew by about 696 bytes gzip and the route total by 692 bytes (+0.08%). So when CH-15 lands, the proof must be run again and the allowance reconsidered. The echarts chunk is 208,223 gzip bytes, already over the 170 KB gzip budget of DS 15 section 12; that is a standing condition from before WP-06. The CH-15 consumer must load the module as `dynamic(() => import('@/components/app/chart/echart-scatter').then((module) => module.ScatterEChart), { ssr: false, loading })`, with a skeleton as `loading`, and sit inside `ChartFrame` for the error and retry state. The module has a named export and no default export, so the `.then` is required.

> As built (prompt inspector charts, WP-25, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-25-inspector-completion.md`): the History tab of the prompt inspector marks each change of the model an engine reports with a dashed boundary on the mention rate chart, drawn through the `boundaries` option of `rateBandOption` on the week the change fell in (`modelBoundaries` in `features/prompts/history-model.ts`: the latest chart week on or before the day of the change in the project zone; a change before the first week is not drawn). Each mark names its engine ("ChatGPT: gpt-5"), so two engines that change in one week get two marks and are never pooled. The same words ("Model change on ChatGPT, week of Oct 26: gpt-4o to gpt-5") are a list in the frame footnote, so they are read in the Chart view, in the Table view and by a screen reader. The chart gets 24 px of room above the plot only when a mark is drawn.

> As built (AI visibility topic and prompt cards, WP-36, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-36-overview-cards-topics.md`): the eleven cards of the `topics` family are in `apps/web/src/features/ai-overview/cards/topics/`, registered by `TOPIC_CARDS` in its `index.ts`, one default export per file, each with a skeleton as tall as its frame (`CARD_HEIGHT` in `card-heights.ts` is the one source). The keys and files: `ai.topic_heatmap` (CH-04, CH-40, WB-TPE-01; `topic-heatmap-card.tsx`), `ai.topic_extremes` (CH-41; `topic-extremes-card.tsx`), `ai.topic_engine_gap` (CH-43; `topic-engine-gap-card.tsx`, with `parts/engine-range-plot.tsx`), `ai.engine_disagreement` (CH-44; `engine-disagreement-card.tsx`), `ai.topic_movers` (CH-42; `topic-movers-card.tsx`), `ai.topic_contribution` (CH-46; `topic-contribution-card.tsx`), `ai.topic_trends` (CH-45; `topic-trends-card.tsx`, with `parts/topic-trellis.tsx`), `ai.topic_small_multiples` (CH-33; `topic-small-multiples-card.tsx`), `ai.prompt_heatmap` (CH-11; `prompt-heatmap-card.tsx`), `ai.top_prompts` (the prompts to look at card, no inventory row; `top-prompts-card.tsx`) and `ai.citation_vs_mention` (CH-15; `citation-vs-mention-card.tsx`, the scatter loads only through a dynamic import of `echart-scatter`). CH-12, prompt by week, is `prompt-week-card.tsx` over the presentational `prompt-week/prompt-week-heatmap.tsx`; it has no catalog key, so it is not in `TOPIC_CARDS` and no screen shows it yet. Every card stands in `TopicCardFrame` (`card-frame.tsx`, a `ChartFrame` of kind `html`), which owns loading, empty, error, refetching, stale and partial, adds the idle state (no engine is part of the view, with the one way out), and registers the card's table with the page's Export menu through `useExportBlock`. The menu has CSV and no PNG entry, because an html frame has no picture of its own.
>
> The read seam: a card reads only through `useTopicSummary(options)` and `useTopicPeriods(options)` in `cards/topics/use-topic-reads.ts`, which wrap WP-33's `useOverviewSummary` and `useOverviewPeriods` and return one `TopicData` (phase, stale, paired, settled, compared, the asked engines in catalog order, the topic rows as a two level tree narrowed to the topic filter and the ones below it, the prompt rows, the previous window, the aggregates). The default options share the strip's requests and add none; the trend and small multiple cards pass `READ.topicSeries` (`include=series`, `rows=topics`) and CH-12 passes `READ.promptSeries` (`include=series`). No card asks `compare`, `cells` or `total`, and none calls the `breakdown` route; the aggregation is on the client behind the seam until WP-32 serves the breakdown, and then only `use-topic-reads.ts` changes. Every card passes `subscribed: live`, so a card in customize mode asks nothing. WP-33's rules hold: the previous window counts only while it is paired with the current one, a read still showing the last scope's data as a placeholder is not settled, and a card then shows a refetch, or loading, and never a change made from one window and an old other one. The pure WP-20 parts a feature may not import (engine values, weekly points, the topic tree, the engine role) are copied locally with `shortcut:` comments and `parity.test.ts` imports the originals, so a drift fails there.
>
> The honest state rules, the same on every card: an unknown value is n/a, never 0; a rate under 4 valid answers shows its answers ("3 answers"), never a percent, and draws no bar, dot or band; engines are never pooled, and an average exists only from two engines with a rate and says "avg of N"; colour appears only for a change that is detectable (`Delta` with `test="interim"`, labelled "unpaired, pooled counts"), and a change is absent when either window has no rate or the windows are not paired; every percent comes with its counts (answers and prompts, and for share of voice "answers that name a brand"); every topic card says in its footnote that topics overlap and, where prompt rows are read, how many prompts are in more than one topic; a card waits (loading) while the vocabulary tree is pending, because the levels of the rows depend on it; a refetch keeps the body at full opacity, and a refresh that failed keeps the last figures with the stale notice; an asked engine with no valid answer in any row is named in a partial notice. Decisions of plan section 2.9 that differ from the spec or from the plan's first text: D3, the heat map follows its `level` option, extremes, gap, disagreement, movers and the scatter rank leaf topics, and trends, small multiples and contribution use top level topics; D5, CH-43 draws no dot for an engine under 4 answers and writes "Gemini: 3 answers" in the row, where the spec drew a hollow dot; D6, CH-11 rows are flat prompts ordered by the equal weight average (a row without a rate last, the cut after the sort), with the topic path as a second line, and grouping them under topic rows is not built; D7, `ai.prompt_movers` (CH-09) belongs to WP-34 and is not built here; D8, CH-12 is not registered; D9, CH-15 is `ai.citation_vs_mention` here; D14, CH-46 `view=change` is built, over the prompts common to both windows, with neutral bars labelled "no test for this split" and the part of the change from prompts added or left stated and not allocated; D18, CH-40 has no "All three" metric (the catalog has none) and its prompt popover is the link to the topic drawer's Prompts tab. Two decisions changed after the plan was written: D12, the links wrap WP-33's `drillHref` (`links.ts` adds the drawer's `itab` and `eng` and the Topics tab `view` and `sort`) and are `null` where the Prompts page cannot show the scope, then the number is plain text; D16, WP-33 added `subscribed` to the read options, so lease L-C was not needed. Follow-ups: CH-12 has no catalog key and needs wiring (a catalog key such as `ai.prompt_by_week`, or a slot in the topic drawer; plan lease L-D); the WP-20 pure parts copied in `cards/topics` should move to `components/app` and `lib` (plan lease L-A); `TopicCardFrame` has no `onLegendToggle` and `CARD_HEIGHT` accepts only the eleven keys; a skeleton cannot match the height of a list sized body, so a list card grows when its data arrives (a `ChartHeight` or skeleton from data follow-up); the html frame has no PNG export entries; `IntervalBar` and `BarList` truncate long labels, so the label column should be widened; a prompt level CH-12 version boundary needs prompt versions in the read; and the "Show all" links carry the sort only for the topic heat map (the Topics tab keys `avg_rate` and `-engine_gap`), the prompt heat map and top prompts links carry none.

> As built (AI visibility Overview: engine cards, WP-34, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-34-overview-cards-engines.md`; the chart conventions above and the notes of WP-04 to WP-06 stay true where this one does not change them): twelve cards of the Overview catalog live in `apps/web/src/features/ai-overview/cards/engines/` and are registered in `ENGINE_CARDS` (`index.ts`). Each replaces its pending placeholder and has a skeleton from `skeletonOf(height, below)` at about the height of its loaded frame (an estimate: the cards below a card may still move a little when it loads, and the trend card's skeleton is taller than its 140 px panels on purpose). Widths and options are the catalog's.
>
> | Catalog key | Chart | What it reads | Body (height) |
> |---|---|---|---|
> | `ai.rate_trend_by_engine` | CH-01, WB-OV-05 | summary with `include=series`, this window and the one before; one panel per asked engine; the Metric option (mention, citation, share of voice) is where the Series menu starts | `SmallMultiples` (140 px panels) |
> | `ai.mention_trend` | CH-01 one panel, WB-OV-05 | the same read, one engine (Engine option); an engine that is off or outside the engine filter has its own empty state | `SmallMultiples` (180 px) |
> | `ai.by_engine` | WB-OV-06 | summary and the window before (optional), and the sources read for the own citation share | `PlainTable` (180 px) |
> | `ai.outcome_mix` | CH-03 | summary | `StackedShareBar` (180 px) |
> | `ai.answer_funnel` | CH-36 | summary | `StepBars` (180 px) |
> | `ai.sample_coverage` | none | summary, and a second summary of the same scope with branded prompts included, only while the page leaves them out | `BarList` distribution (180 px) |
> | `ai.change_summary` | CH-37 | summary and the window before (optional), and `GET ai/sources/changes?kind=new&limit=1` (`use-new-sources.ts`) | list of sentences (140 px) |
> | `ai.prompt_movers` | CH-09 | summary and the window before (required), joined by `prompt-pairs.ts` | `IntervalBar` diverging (240 px) |
> | `ai.period_comparison` | CH-10 | summary and the window before (required) | `IntervalBar` dumbbell (180 px) |
> | `ai.change_waterfall` | CH-13 | summary and the window before (required) | local `waterfall-body.tsx` (240 px) |
> | `ai.engine_agreement` | CH-18 | summary | `BarList` distribution (180 px) |
> | `ai.country_breakdown` | CH-23 | `usePromptCountries` and one summary per project country (`use-country-reads.ts`) | one `TopicEnginePanel` per country (240 px) |
>
> **The data seam.** The summary figures of a card come through one place, `cards/engines/use-card-data.ts` (the cards that need more read it themselves: `sample-coverage-card.tsx` makes a second, branded-included summary read, `use-new-sources.ts` reads the new sources, `use-country-reads.ts` makes one summary read per country; all take the same `subscribed` rule): `useOverviewPeriods` (this window, the one before, `paired`, `settled`) plus `buildAggregates`, so the figures of a card are the strip's for the same scope (R12). A card says whether it needs the window before (`none`, `optional`, `required`) and `card-phase.ts` turns the reads into the frame's status. Weekly points (`trend-model.ts`) come from `summary.total` when it carries a series for the engine, else from the sum of the prompt rows' pooled cells. No card reads `compare`, `by_country` or a metric route today; the swap is `use-card-data.ts` and the pure `*-model.ts` files beside each card.
>
> **Honest states.** A rate needs 4 valid answers: fewer shows "3 answers" and no rate, bar or band, and no valid answer is unknown, never 0. A cross-engine figure says "avg of N" and names the engines (R3). Every percent has its count (R1). A point that pools more than 1 week says so (R7), and only then. A change is coloured only when the test finds it detectable, otherwise it is neutral (R5). A change is drawn only while the two reads are paired: the window before is dropped on a scope change until both answer, and the sources and the new-sources count of the last scope are not shown for the new one. `subscribed: live` pauses every read of a card in customize mode (`usePromptCountries` has no such input, so the country list is still read). The frame states, the stale and partial notices and the error with Retry and its id are the same words on every card (`use-frame-state.ts`).
>
> **Parts used.** `ChartFrame` kind `html`, `SmallMultiples`, `PlainTable`, `StackedShareBar`, `StepBars`, `BarList` (distribution mode, for engine agreement and sample coverage), `IntervalBar` (dumbbell for the comparison, diverging for the movers), `TopicEnginePanel`, `Delta`, `DeltaCell`, `SampleCount`, `SmallSampleMarker`. The parts hold no string and compute no rate. HTML cards have a CSV and no PNG: there is no HTML rasteriser (`chart-png.ts` draws ECharts bodies only). `SmallMultiples` gained an optional `controls` prop (a node between the header and the charts) under a coordinator lease on that WP-06 file; it is additive and carries the Series select.
>
> **The local waterfall.** `waterfall-body.tsx` is a list of rows, each a track with a bar placed by percent `left` and `width` as `interval-bar.tsx` places its bars. It holds no string; the card passes finished words. The ends are the rate itself (`chart-reference`); the four steps in between (prompts that rose, prompts that fell, prompts with fewer than 4 valid answers in a window, prompts added or left out) are neutral unless the total change is detectable. It is local to the card and may move to `components/app/chart` when a second card needs it. The steps add up to the change exactly (`waterfall-model.ts`, tested within `1e-9`).
>
> **Shared helpers.** `use-card-data.ts`; `use-frame-state.ts`; `card-meta.ts` (window, prompts, valid answers and the branded choice, with "each prompt counts once" where a figure is a prompt weighted mean); `card-skeleton.tsx`; `use-card-density.ts` (the person's table density for `BarList` and `StepBars`); `answers-frame.tsx` (the empty state of outcome mix, funnel and coverage) and `change-frame.ts` (the empty states of movers, comparison and waterfall); `use-card-seams.ts`, a thin layer over WP-33's `drillHref` and `useExportBlock` so a card never builds a link or registers an export by hand (the export block id is the layout item id, not the catalog key); `engine-role.ts`, the engine colours and labels (ChatGPT `chart-1`, Gemini `chart-2`, AI Mode `chart-3`, AI Overview `chart-4`). `engineRole` is a copy of the one in `features/prompts/history-model.ts`, which cannot be imported across features; a parity test guards it, and the follow-up is to move one copy to `lib/charts`. `prompt-pairs.ts` is a pure join of the prompts of two windows by `prompt_id` with each prompt's counts per engine and `hasEnoughAnswers`, shared by What changed, the movers and the waterfall; a citation rate there is read over `citedValid`.
>
> **What changed (CH-37).** The sentences are fixed templates filled from counted facts (`facts-model.ts` builds data, `fact-sentences.tsx` holds the words). The order is fixed: not valid answers per engine (worst share first), then a mention change for each engine whose change is detectable (else one "within normal variation" sentence, else one sentence that says why there is nothing to compare), then prompts that stopped or started naming the brand per engine (prompts with 4 or more valid answers on that engine in both windows, those left out counted), then domains cited for the first time. The Facts option cuts the list to 3 or 5 and says how many more there are; the Table view lists every fact with its numbers. Never written: a share of voice leader (share of voice has no interval) and lost sources (they need two later windows). A test scans every message of the block for causal words (`because`, `due to`, `drove`, `caused`, `thanks to`), judgement words (`great`, `worrying`, `strong`, `weak`), dashes and contractions of "not".
>
> **Departures from the plan and the brief.**
>
> - `ai.by_engine` has no Recommendation column: nothing classifies a recommendation yet.
> - Share of voice has no interval, so it has no band in CH-01 and no whisker in CH-10: its rows in the comparison are words with the numbers.
> - `ai.country_breakdown` makes one summary read per project country, with no cap on the requests (the card draws the 8 with the most prompts and counts the rest), and ignores the page's country filter by design. The upgrade is one `by_country` read.
> - Engine agreement counts only prompts with 4 or more valid answers on every asked engine; the others are left out and counted, never read as "not named". "Named" means at least one valid answer names the brand, which is not the strip's prompt weighted rate, and the card says so.
> - In the period comparison the dot is the change of the prompt weighted rates and the whisker is the interval of the pooled counts, so the dot can sit outside the whisker; the footnote says so.
> - The trend's pooled words appear only when a point pools more than 1 week; the footnote says "up to 4 weeks".
> - The funnel pools answers while the strip is prompt weighted; the two differ and the footnote says so. Answers that were not valid are collection loss, not a miss.
> - Export blocks use snake_case headers and raw percent numbers (an unknown value is an empty cell with a status).
>
> **For another family.** Read through `useCardData` and take the frame state from `useFrameState`; give the registry `skeletonOf(height)` at the card's frame height; join two windows with `pairPrompts` rather than writing a second join; register the table with `useCardExport(item.id, ...)` and link through `useCardDrill`. Keep the arithmetic in a pure model with a test that its figures equal the strip's.

> As built (AI visibility Overview competitor cards, WP-35, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-35-overview-cards-competitors.md`): the competitors family of the AI Overview (`features/ai-overview/cards/competitors/`) registers eight cards of the `ai_overview` screen: `ai.share_of_voice` (CH-02, WB-OV-08), `ai.lost_to_competitor` (CH-05), `ai.opportunities`, `ai.competitor_trend` (CH-06, draws the mention rate; the catalog text still says share of voice), `ai.sov_over_time` (CH-19), `ai.sov_rank` (CH-29), `ai.co_mentions` (CH-38) and `ai.competitor_table` (WB-OV-09). `competitors.summary` and `competitors.share_of_voice` stay cards of the project Overview (WP-40). The cards read the Overview summary through four request shapes, one request each however many cards use it: `prompt-rows` (`include=entities,total`; lost to a competitor, opportunities), `totals` (`entities,total`, `rows=none`; share of voice, table), `pairs` (`co_mentions,entities,total`, `rows=none`; co-mentions) and `weekly` (`entities,series,total`, `rows=none`; trend, share of voice over time, rank). `data/use-competitor-reads.ts` exports `ReadShape`, `SHAPE_OPTIONS`, `useCompetitorReads(shape, { subscribed })` and `useTrackedSet`; `parts/` has `useFrameState`, `mapReadToFrame`, `frameSummary`, `TrackedFootnote`, `useCardEngine` and `percentOf`; `model/` is pure (entity totals, weekly shares and ranks, lost to, co-mentions, tracked set, trimmed idle weeks) so the swap to `ai/competitors` and `overview/competitors` changes only the reads. Rules the cards keep: one denominator printed ("of N answers naming a tracked brand"), every percent with its count, share of voice never coloured as a change (no test), mention changes coloured only when the interim unpaired test finds them, engines never pooled (the table's "Average of N engines" column is labelled equal weight and is n/a unless every engine has a figure), a value above 0 and below 0.05 percent prints "<0.1%", the screen reader summary is empty for empty, error and loading frames, the tracked set footnote and a boundary line when a competitor was added inside the window (the line needs `added_at` from the entities read), the leading and trailing weeks without answers are not drawn, and a card that is paused (`live` false in customize mode) makes no request. CH-05 uses the prompt level rule (a competitor named in at least one valid answer of the prompt, the own brand named in none, 4 or more valid answers), which is the rule of `lost_prompts_clear_total` of `ai/competitors`; the drill count of the server rule `filter[opportunity]=lost_to` can be larger. No SEO share of voice is drawn anywhere (follow-up F-26). Follow-ups: swap the reads to the real aggregate routes (WP-33), the catalog text of `ai.competitor_trend`, and the shared heat grid still truncates long brand names in its column headers (full name in the title).

> As built (AI visibility Overview layout review and redesign, WP-75, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-75-overview-layout.md`):
> - First screen hierarchy: numbers strip, change summary, trend and outcome mix, top domains and topic heatmap, competitors, and opportunities/key changes.
> - Slim empty states: empty and not-ready cards render a slim 56px to 72px banner with reason and action button instead of full height boxes.
> - Adaptive card ordering: ready cards sort first, empty or not-ready cards sort last.
> - Equal height rows: card frames stretch with flex-1 and footnotes use mt-auto to eliminate ragged bottoms.
> - What changed cleanup: duplicate empty sentences fixed and fitContent added to remove empty whitespace above footnotes.
> - Presets balance: SEO analyst and Topic owner presets updated with balanced half-width row packing.
### 4.7 Color semantics

- **Superseded (2026-09-29):** color semantics, delta colors and the chart palette are defined in [design-system/02-color-system.md](design-system/02-color-system.md) and [ADR-DS-010](design-system/adr/ADR-DS-010-semantic-change-colors.md) (detectable improvements in positive green, declines in negative red, always with arrows or signs; a CVD-validated six-color palette replaces Okabe-Ito). The detectability rules below still apply. Previous text:

> Superseded by design system: deltas are colored only when detectable (ranks when beyond the keyword's normal movement, `New` and `Lost` always), non-detectable deltas are `foreground-secondary` with no `~` glyph, and series use the six `--chart-*` tokens with the top 5 plus "Other" beyond six entities, so the hex values below are historical. See [02-color-system.md](design-system/02-color-system.md) §6 and §7.1.

- **Categorical palette:** Okabe-Ito (blue #0072B2, orange #E69F00, bluish green #009E73, reddish purple #CC79A7, sky blue #56B4E9, vermillion #D55E00, black; yellow #F0E442 only with an outline). The own brand is always blue #0072B2. Competitors get stable colors assigned by the order they were added, persisted per project so colors do not shuffle between screens. Beyond seven entities, decal patterns distinguish series.
- **Deltas:** a detectable improvement is blue with an up arrow; a detectable decline is vermillion with a down arrow; everything else is neutral grey with "~" and the text "within normal variation". Direction is always also carried by the sign and the arrow, so color is never the only signal. Red and green are not used as a pair.
- **When a delta is colored:** only when `delta.is_detectable === true`. For metrics without a detectability test (`is_detectable: null`) the change is shown with sign and arrow in neutral color. Single-keyword rank changes are not significance-tested; they are colored only when `|change| > max(2, 2 x mean absolute daily change over the last 30 ranked checks)` (doc 17 section 10), otherwise neutral, shown next to the keyword's volatility.
- **Status colors** (collection errors, budget warnings) use a separate amber and red token set with icons, visually distinct from delta colors.
- Light and dark themes are defined as CSS variables in Tailwind v4 `@theme`; both are checked for 4.5:1 text contrast and 3:1 for non-text marks.

### 4.8 Table conventions

`DataTable` wraps TanStack Table and TanStack Virtual:

| Feature | Rule |
|---|---|
| Virtualization | Rows virtualized above 100 rows; fixed row height (32 px compact, 40 px comfortable, per [design-system/12-tables.md](design-system/12-tables.md)) for predictable scroll math |
| Size mode | Up to 10,000 rows: full dataset fetched sequentially in 200-row cursor pages (doc 19 section 2.4), then sorted and filtered client-side. Above 10,000: server-side sort, filter and pagination with the same component API |
| Sticky header and first column | Header sticky; the identity column (keyword, prompt, domain, URL) pinned left. Focused cells scroll clear of sticky areas (WCAG 2.4.11) |
| Column chooser | Popover with grouped checkboxes (Rank, Metrics, AI, GSC, Competitors), drag to reorder, "Reset to default". Choices persist per user and screen in the API-backed saved view, or in localStorage as a convenience default (non-sensitive) |
| Sorting | Multi-sort with shift-click; beyond-depth ranks sort after all ranked values in both directions; insufficient-data cells sort last |
| Row selection | Checkbox column, shift range select, "Select all 4,812 matching" banner for bulk actions |
| CSV export | Exports the current filter scope (not just visible rows) with all columns including denominators, n, CI bounds, depth, and source labels. Up to 50,000 rows client-side via a Web Worker; above that the API's async export ([08-seo-keyword-system.md](08-seo-keyword-system.md) section 3.4). Cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'` to prevent formula injection |
| Density and width | Column resize with double-click to auto-fit; widths persisted like column choice |
| Cell components | `RankCell` (number or depth chip), `RateCell` (value, `k of n`, mini CI bar), `DeltaCell`, `UrlCell` (path with host, copy, external link), `FeatureIconsCell`, `SparklineCell` (canvas, drawn by a shared tiny renderer, not ECharts, to keep 10,000 rows fast) |

> Superseded by design system: cells use the canonical components (`MetricCell` shows the rate with `k of n` in comfortable density and no mini CI bar, `RankDeltaCell` for rank changes, `URLCell`, `SERPFeatureList`), the bulk bar (not a banner) offers "Select all N matching", and column state persists in the API-backed default view, not localStorage. See [12-tables.md](design-system/12-tables.md) §6, §10 and §14.

> As built (AI visibility app parts B, WP-08, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-08-app-parts-b.md`): five parts and one hook, shown on `/design-system/domains-feeds` with `e2e/flows/ai-app-parts-b.spec.ts` (axe at 390, 768, 1024 and 1280 px in both themes, keyboard paths, the popover, the feed, the stepping, hostile input and Copy by keyboard). `DomainCell`, `DomainRoleBadge`, `DomainChip`, `DomainChipList`, `URLCell` and `CountPopover` are in `components/app/cells/`; `ChangeFeed`, `FeedRow` and `CountTabs` are in `components/app/feed/`; `useInspectorStepping` is in `lib/inspector/`. Hostile titles, hosts and URLs are always rendered as React text and are pinned by a shared fixture list (`cells/xss-fixtures.ts`: markup, `javascript:` and `data:` URLs, a decoy host with credentials, bidi controls, very long and Unicode hosts); bidi controls are percent-encoded in visible text. Favicons are a `show` or `hide` prop and the request carries only the normalized host (no scheme, path, query, port, credentials or leading www), because the project setting does not exist in the API or the preferences yet (follow-up F-02 of the coordinator). A literal `role="own"` on `DomainCell` trips `jsx-a11y/aria-role` (the prop is never spread onto an element): callers (WP-20, WP-22, WP-23, WP-24, WP-30) pass a typed constant, as the gallery does; the lint config was not changed. `useInspectorStepping` takes a structural inspector object and the table's row order (it knows only the loaded rows, so a server-paged table shows "N of M" for the loaded page until a total option is added), returns the position text ("2 of 1,240"), the navigation and the step handler, announces each step and each end of the list (no wrap), and binds no keys: `Inspector` already owns J and K through `useShortcut`, and a second listener would step twice. The feature-local stepping of Topics and Prompts and of Rankings, the rankings URL cell and the EventTimeline filter were not migrated onto these parts (follow-ups). Leases used: `ui/popover.tsx` (only `WIDTH_CLASS.content`: the cap is now `min(var(--size-popover-max), var(--available-width))`; measured in a 360 px viewport with a 600 px child, the popover was 360 px wide before and is 344 px after, the room the viewport leaves; at 320 px the same rule gives 304 px, not measured because the gallery page itself widens to 357 px at 320 px through its fixed 320 px specimen frames) and `cells/copy-button.tsx` (the optional `inGrid` prop, default true, so every existing caller is unchanged). Open: the `notifications` (`w-95`) and `date-range` (`w-162`) popover widths still ignore the available width; a `CountPopover` row without a link is not focusable, so its full-host tooltip is reachable by pointer only; the favicon setting is not wired to the parts; the registry test's per-section timeout is tight under load.

> As built (AI visibility controls, WP-10, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-10-controls.md`): three parts, shown on `/design-system/controls` with `e2e/flows/ai-controls.spec.ts` (58 tests: axe in both themes, keyboard paths, the phone list, the saved views and the picker at 320, 360, 390, 767, 768 and 1280 px). `DataTableList`, `ListTableSwitch`, `useListMode` and `DataTableListSort` are in `components/app/data-table/data-table-list.tsx` (rows are exactly 56 px, windowed above the visible range, with a server-mode pager); `SavedViewMenu`, `useSavedView` and the `views-model` helpers are in `components/app/views/`; `DateRangePicker`, `MonthGrid`, `useDateRangeParams` and the date helpers are in `components/app/date-range/`. **The cap is 91 days, not 92.** The backend limits `summary.py` to `SUMMARY_MAX_DAYS = 92` project days, but `observations.py` checks elapsed time (`until - since > timedelta(days=92)`), so 92 project days across a fall-back clock change is 92 days and 1 hour and is refused with 422 `window_too_large`. 91 is the longest range every request accepts, so the picker never offers one that a request refuses, and a link carrying a longer range shows the "The link asked for more than 91 days, so the last 28 days are shown" notice instead of being clamped silently (`MAX_RANGE_DAYS` in `range-model.ts`; the plan still says 92). The picker holds business dates as `YYYY-MM-DD` strings with UTC date math, takes the project time zone and `today` as props (it never reads the clock), writes `win` (`7d`, `28d` or `90d`) or `from` and `to`, and still reads the legacy `window=7` link; an unreadable legacy value (`window=5`) now shows a "dates could not be read" notice in place of a silent fallback. It needs `window.matchMedia` (one month below 768 px, two from 768 px; the label is short below 640 px), so a jsdom test stubs it. Topics and Prompts uses it in the top bar in place of the old window select (`PromptsWindowControl` and `parseWindow` are gone; `windowRange` stays because `prompt-model.test.ts` imports it). `SavedViewMenu` takes an `extraItems` seam (`SavedViewExtraItem`, a menu item plus a `group`) for the stored views of WP-49; a view is "edited" when the keys it governs differ from its params, compared as sets except `sort`, which is ordered. The keys `view`, `inspect`, `itab`, `win`, `from` and `to` are never view keys. Known limits: J and K step rows only from a grid, not from the phone list; a phone hard load shows the table for one frame before the list; the `notifications` and `date-range` popover widths in `ui/popover.tsx` still ignore the available width (the picker caps its own width, measured at 320 px: the popover is 290 px wide with an 8 px left gutter). Leases used: the five Topics and Prompts files (wiring the picker only), the DS 25 lines under 4.18, 7.7 and 7.10, and `en.json` under `common.dataTableList`, `common.savedViewMenu` and `common.dateRange`.

> As built (prompt inspector lists and statistics, WP-25, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-25-inspector-completion.md`): the prompt inspector header shows "Updated <relative time>" beside its position (the last answer of any kind in the summary row; nothing when there is none), and a topic below another is named by its path in the badge when the prompt is not opened from a topic. The Latest cards list their cited domains as a `DomainChipList` in citation order (no link until the domain inspector exists, "+N" for more than three). The History events list adds "No valid answer on <engine> for N days" for an enabled engine silent for 7 days or more (a shortcut for twice the twice-weekly schedule until the shared stale rule of WP-18 lands; it is not drawn while the answers are loading or failed, nor for an engine with no valid answer in a list that holds only the newest 200; the enable date of an engine is not known to the page, so an engine switched on partway through the window can show a stale event for the days before it was on). The Stats tab shows the sample of each rate with `SampleCount` ("5 of 8 answers", `n/a` when there is none) and, under each engine, "rates count valid answers, each of this prompt counted once". "Open statistics for Mention on <engine>" opens `StatisticsPanel` (`placement="inspector-tab"`) for that one rate of that one engine inside the tab; Back returns to the list with focus on the button that opened it, and stepping to the next prompt starts on the list. The tab strip holds the six tabs of decision D-02 by moving what does not fit into "More tabs" (25 row 153). Not built: the hash of the answer (needs the observation detail to serve it, CF-26) and the quotes around the prompt text in the title.

> As built (AI visibility runs and collection health, WP-30, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-30-runs-costs.md`): three presentational parts are in `components/app/status/` and the logic behind them is in `lib/runs/`, because lint forbids one feature importing another and forbids a component that fetches. The layering is four steps. (1) `lib/runs/ai-health-model.ts` is pure and has no React: `lineOf`, `coverageRows`, `degradedEngines`, `progressOf`, `missingShown`, `formatCoverageRate` and the constants `DEGRADED_BELOW` (0.9), `DEGRADED_MIN_PLANNED` (10) and `MISSING_SHOWN` (50). (2) `lib/runs/ai-reads.ts` holds the hooks over the generated API types: `useNewestRun` (`GET {P}/runs?limit=1`, polled every 60 s), `useLatestFinishedAiRun` and `useLatestFinishedAiRunRead` (the newest `ai_prompt` run that is `completed` or `completed_with_errors`), `useOpenAiRun` (planned or running, polled every 10 s only while one is open), `useAiCoverage` (polled every 10 s while the run is open, and read once more when it ends), `usePromptTexts` (the text of prompts already in the cache, nothing is requested) and `useEngineNames` (the engine label, falling back to the code, never blank); `lib/runs/run-link.ts` has `runInspectHref`, the Runs page with `?inspect=run%3A<id>`. All the keys sit under the project's `runs` prefix, so a refresh of Runs refreshes them. (3) The views take plain props and draw: `CollectionLineView`, `UpdatedLink` and `AiCollectionStatusView`. (4) Thin connectors in the features read the hooks and pass props: `features/shell/collection-line.tsx` (`CollectionLine`), `features/prompts/updated-run-link.tsx` (`UpdatedRunLink`, `useUpdatedRunHref`), `features/prompts/ai-collection-status.tsx` (`AiCollectionStatus`), and `features/operations/ai-run-coverage.tsx` (`AiRunCoverage`). The exact props: `CollectionLineViewProps` is `{ line: LineDescription | null; rail?: boolean }` (`null` while the newest run is read); `UpdatedLinkProps` is `{ text: string; href: Route | null }`; `AiCollectionStatusViewProps` is `{ progress: { counts: { processed, failed, total } | null; href: Route } | null; notice: { engines: readonly DegradedEngineView[]; href: Route } | null; failure: { onRetry: () => void; retrying: boolean } | null }`, where `DegradedEngineView` is `{ engine, planned, valid, rate, name }`; the connectors take `CollectionLine { scope: AiRunsScope; timeZone; rail? }`, `UpdatedRunLink { scope; workspaceSlug; projectSlug; text }`, `AiCollectionStatus { scope; workspaceSlug; projectSlug; onFinished }` and `AiRunCoverage { scope; runId; open }`, with `AiRunsScope` being `{ workspaceId, projectId }`. Sidebar collection line: `SidebarNav` takes an optional `collectionLine` node, drawn above the collapse toggle in `type-label` and `text-foreground-tertiary` inside a wrapper that hides itself when empty; `project-shell.tsx` passes `CollectionLine` with the project's time zone. The copy is `runs.line`: "Last run 06:12, 141 of 150 answers" (the date in place of the time when the run ended on another day in the project's zone; the noun follows the workload: answers, checks, keywords, else tasks; a run that planned nothing reads "Last run 06:12" with no count), "Running now" (a planned run reads the same, with the spinning icon), "No runs yet" and "Run status unavailable" (a failed first read; a poll that fails after a good read keeps the line, and the line never shows a time it did not read). The newest run is read once a minute. A member without `data:read` (billing) gets no line and no request. In the 56 px rail only the status icon shows, as a focusable region whose accessible name is the words, with a tooltip for the eye. The clock is read when the data changes, so a line stays "06:12" past midnight until the next run. The count in the line is the run's succeeded tasks of its planned tasks (`tasks_succeeded` of `tasks_total`); for an AI run the noun "answers" therefore reads as "answers stored", an answer of any status, which differs from the "valid answers" the degraded notice and the run inspector count (partial counted as valid; empty, refused and error not). A run can read "141 of 150 answers" in the line and fewer valid answers in the inspector. Updated link: `UpdatedLink` is a `TextLink` to the Runs page with the run open when `href` is not null, with the accessible name "<updated text>. Open the run that collected these answers.", and the plain text when it is null (no finished AI run, or no `data:read`); it keeps a 24 px box. The Topics & Prompts toolbar shows it as a link at the container width where it showed the text before (`@5xl`); in the narrower case the More actions menu keeps the plain text in its header and gains the menu item "Open latest run" (a link item), so the link is a menu item in the narrow layout and a link in the wide toolbar. `AiCollectionStatusView` draws nothing when all three props are null, so the page's spacing does not change.

> As built (AI visibility Overview competitor tables, WP-35, 2026-11-14): the competitor table card (`ai.competitor_table`) is a `PlainTable` with one row per tracked brand (you first, then by the Average column, or by the one engine's value when only one engine answers; a brand without a figure comes last) and one column per engine in scope; each cell shows the value, the delta on the same line and the count line below ("named in k of n answers", or "of N answers naming a tracked brand" for share of voice). The columns keep a minimum width, so the table scrolls inside its own focusable region and a one line hint names that; `PlainTable` has an optional `scrollHint` for that line. An engine without a valid answer says "No answers", fewer than 4 answers says "Too few", and no value is ever drawn as 0. The Table view and the export block of every family card use the layout item id and carry unknown as an empty cell with a status.
### 4.9 Evidence viewer

Used by Prompt Explorer answers, AI Overview history, diagnostics and the alias test tool.

```
+------------------------------------------------------------+----------------------+
| ChatGPT · 2026-09-22 01:14 CEST · replicate 2 of 3 · valid | Entities            |
| Prompt v3: "What is the best CRM for a 20-person startup?" | [x] Acme (own)   3   |
|------------------------------------------------------------| [x] HubSpot      2   |
| ## Top options                                             | [x] Pipedrive    1   |
| 1. [Acme] is a solid pick for small teams because... [1]   | [ ] uncertain    1   |
| 2. [HubSpot] offers a free tier... [2][3]                  |----------------------|
| 3. [Pipedrive] focuses on pipeline... [4]                  | Citations           |
| Unlike [HubSpot], ...                                      | 1 acme.com/pricing   |
|                                                            |   own · vendor_site  |
|                                                            | 2 g2.com/...  3rd    |
| View: (o) Evidence  ( ) Formatted  ( ) Raw (escaped)       | 5 [Ad] excluded      |
+------------------------------------------------------------+----------------------+
| Facts: mentioned yes · cited yes · recommended yes (0.85, rule) · structured rank 1 of 3 |
| Extractor v4 · entity config v12 · derivation 381                                       |
+----------------------------------------------------------------------------------------+
```

- **Evidence mode (default)** renders the extractor's blocks (headings, paragraphs, numbered list items, table rows) from `answer_text` and applies mention spans by character offset, which is exact because offsets refer to `answer_text` ([13-ai-extraction-engine.md](13-ai-extraction-engine.md) stage 3). Output is React elements only (`<h3>`, `<p>`, `<li>`, `<mark>`).
- **Formatted mode** renders `answer_markdown` through `SafeMarkdown` (7.1), without highlights. **Raw mode** shows the payload fragment as escaped text for `raw:read`, fetched on open.
- **Highlights:** `<mark>` with the entity's color as left border and tint, a hover label, and `aria-label="Acme mention, word boundary match, confidence 0.95"`. Uncertain spans are dashed and excluded from rates; product mentions show "via Sales Hub". Side panel toggles highlights per entity with counts.
- **Citation markers** become superscript buttons `[n]` linked both ways with the citation list: index, escaped title, host, role chip, category, `citation_kind`, canonical and raw URL, `referral_tag`, flags (`unresolved_redirect`, `engine_internal`).
- **Ads and sponsored items** show an "Ad" chip, greyed, "excluded from metrics".
- **Facts footer** shows `observation_facts` and derivation versions so any rate traces back to this answer. **Compare mode** shows two observations side by side (prompt diagnostics).

### 4.10 Accessibility (WCAG 2.2 AA)

- **Keyboard tables:** `DataTable` implements the ARIA grid pattern: one tab stop into the grid, arrow keys move between cells, Home/End and Ctrl+Home/End, Page Up/Down by visible page, Enter opens the row (drawer), Space toggles selection. `aria-rowcount` and `aria-rowindex` are set so screen readers announce position in virtualized tables. Sortable headers are buttons with `aria-sort`.
- **Charts:** ECharts `aria.enabled` with a generated description, decal patterns available from a "Patterns" toggle, and the table fallback (4.6). Each chart has a heading and a one-sentence summary ("ChatGPT mention rate 34%, 28 days, change within normal variation").
- **Color independence:** deltas carry sign and arrow; SERP feature icons have text labels in tooltips and in the column's accessible name; entity highlights carry labels.
- **Focus:** visible focus rings (2 px, 3:1 contrast); focus never hidden under sticky headers or the filter bar (2.4.11); dialogs trap and restore focus (Radix).
- **Targets:** interactive targets at least 24 by 24 px (2.5.8), including icon buttons in dense tables.
- **Authentication:** password fields allow paste and password managers; TOTP input accepts paste; no cognitive tests (3.3.8).
- **Redundant entry:** the onboarding wizard carries earlier answers forward (3.3.7).
- **Motion:** reduced-motion respected globally.
- **Keyboard shortcuts** (`/` for search, `?` for help) are single-key only when focus is not in an input and can be turned off in the user menu (2.1.4).
- Language attribute `lang="en"` on `<html>`; collected answers in other languages get `lang` from the prompt's `language_code` on the evidence container.

> Superseded by design system: Enter on a row opens the right inspector (not a drawer), overlays are Base UI primitives with no Radix packages, and `/` focuses table search on table pages and opens the command palette elsewhere, with `⌘K` always opening the palette. See [20-accessibility.md](design-system/20-accessibility.md) §6.3, [26-implementation-guidelines.md](design-system/26-implementation-guidelines.md) §4 and [25-component-inventory.md](design-system/25-component-inventory.md) §23 (item 21).

### 4.11 Performance budgets

| Budget | Target | Enforcement |
|---|---|---|
| LCP (p75, desktop, authenticated) | 2.0 s on Overview, 2.5 s on every other route | Sentry Web Vitals (RUM); Lighthouse CI in CI against the standalone build (`node server.js` with seeded data) for Overview, Rank Tracker, Prompt Explorer |
| INP (p75) | 200 ms | RUM |
| CLS (p75) | 0.05 | RUM, skeletons sized to content |
| First-load JS per route (gzip) | 180 KB shared + 60 KB route | `size-limit` in CI, fails the build |
| Lazy chunks | ECharts 170 KB gzip; evidence viewer (markdown, sanitize) 60 KB | `size-limit` per chunk |
| Table with 10,000 rows | Data ready to first rows painted under 150 ms; client sort or filter under 100 ms; no long task over 50 ms while scrolling; heap under 150 MB | Playwright performance test with a 10,000-row fixture, CPU throttled 4x |
| Charts | 10,000-point scatter renders under 250 ms; line series over 2,000 points use LTTB sampling | Same test harness |
| API payload | Table pages under 1 MB compressed | Contract test on fixtures |

Route transitions prefetch the next route's code on link hover (Next default) but never its data.

Static assets (`/_next/static`) are content-hashed and served by the `web` container with `Cache-Control: public, max-age=31536000, immutable`; Caddy compresses them. Cloudflare proxied DNS is optional ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)): when enabled it caches only these static assets at the edge and adds DDoS protection. HTML and `/api/*` responses are `private, no-store` and are never cached at the edge. The budgets above hold without Cloudflare.

## 5. Screens

Each screen lists phase (section 10), permissions, layout, data, interactions and states. Data needs name endpoints; doc 19 section 3 is authoritative (section 3.5 note). All AI rates follow tile and cell rules from section 4.

> Superseded by design system: the route names in this section predate the navigation spec, whose paths and page tabs apply (for example Rank Tracker at `/seo/rankings`, Prompt Detail at `/ai/prompts/[promptId]`), and every "drawer" or "quick view" opened from a table row is the right inspector. See [11-navigation.md](design-system/11-navigation.md) §1.1 and [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §1.1.

### 5.1 Onboarding (new project)

Route `[workspace]/onboarding`. Permission `projects:write`. Phase 1 (steps 1, 8 and 9), Phase 3 (step 7, schedules), grows through Phase 7.

```
+---------------------------------------------------------------------------+
| New project                                             Step 3 of 9       |
| (1) Basics (2) Brand (3) Competitors (4) Keywords (5) Prompts (6) Engines |
| (7) Schedule (8) Budget (9) Review                                        |
|---------------------------------------------------------------------------|
|  step form                                   | Estimate so far            |
|                                              | Keywords 240 x daily       |
|                                              | Prompts 120 x 3 engines    |
|                                              | ~ USD 212 / month (estimate)|
|  [Back]                     [Skip] [Save and continue]                    |
+---------------------------------------------------------------------------+
```

| Step | Fields and notes |
|---|---|
| 1 Basics | Name, slug (reserved words rejected), primary domain, timezone (browser default), default country, language, location, device. Creates the project, so an abandoned wizard resumes from the setup checklist |
| 2 Own brand | Name, suggested aliases, owned domains with match scope; compact entity editor (5.19.6) |
| 3 Competitors | Up to 10 entities with aliases, domains, `track_seo` and `track_ai`; suggestions from Phase 11 |
| 4 Keywords | Paste or CSV with groups and tags; import preview (5.3.1); quota use |
| 5 Prompts | Manual entry with lint warnings, templates from step 4 keywords; branded prompts flagged |
| 6 Engines | ChatGPT, Gemini, AI Mode, AI Overview (from SERP checks), replicates, locations; class label per engine |
| 7 Schedule | Rank window and depth profile, deep check weekday, AI weekday, in project timezone |
| 8 Budget | Monthly limits per workload, soft limit %, action on hard limit; "Estimate from price book" |
| 9 Review | Summary, first run times, total estimate; "Start tracking" enables schedules |

Data: project, entity, keyword import, prompt, engine, schedule and budget endpoints, plus `POST .../estimates` for the running estimate panel. Server errors map to fields. Overview shows "4 of 9 setup steps complete" until done.

### 5.2 Overview

Route `[workspace]/[project]`. Permission `data:read`. SEO half Phase 5, AI half Phase 9, cross-channel widgets Phase 10a.

The wireframe below is the built-in default. The headline numbers and the cards are rendered from a layout the person can customize ([layout customization design](superpowers/specs/2026-09-30-layout-customization-design.md), [design-system/23-application-patterns.md](design-system/23-application-patterns.md) section 18). Layouts are stored by the API (`core.layouts`), not in browser storage, so they follow the person across devices.

```
+------------------------------------------------------------------------------+
| Overview                       Filter bar (location, device, window, compare) |
|------------------------------------------------------------------------------|
| SEO                                                                          |
| [Visibility vol-wt] [Visibility equal-wt] [Top 3] [Top 10] [Top 20] [Avg rank]|
| [Distribution: 1 | 2 to 3 | 4 to 10 | 11 to 20 | 21 to 50 | 51 to 100 | beyond] |
| [AIO presence rate] [AIO citation rate] [Est. clicks (Estimate)]              |
|------------------------------------------------------------------------------|
| AI (core panel, non-branded)                         Branded prompts view >  |
|          Mention   Citation   Recommendation   SOV     Owned citation share   |
| ChatGPT  34% ~     21% ^      18% ~            27%     9%                    |
| Gemini   29% ~     14% ~      15% ~            24%     6%                    |
| AI Mode  41% v     33% ~      n/a              31%     12%                   |
| Equal-weight average (3 engines): 35% mention                                |
|------------------------------------------------------------------------------|
| Trends: visibility (SEO)   |  mention rate per engine (small multiples, CI)  |
|------------------------------------------------------------------------------|
| Key changes (detectable only)       | Competitor overview                    |
| - Entered top 10: 14 keywords       | Entity  SEO SOV  Vis.  AI SOV (per eng)|
| - ChatGPT mention rate on "CRM"     | Acme    18%      31%   27 / 24 / 31    |
|   topic down 6 pts (detectable)     | HubSpot 24%      40%   33 / 35 / 29    |
+------------------------------------------------------------------------------+
```

> Superseded by design system: Overview opens with one `MetricStrip` of 6 items (3 SEO, then 3 AI with one per engine) instead of tile rows, followed by a chart with the rank distribution list, the `QuadrantSummary`, `ChangeFeed` with opportunities, and the AI by engine and competitor tables; the remaining SEO tiles move to the Visibility inspector, the distribution list and the Rankings strip. See [24-page-templates.md](design-system/24-page-templates.md) §9.2 and [23-application-patterns.md](design-system/23-application-patterns.md) §2.

Data: `GET .../overview/seo`, `GET .../overview/ai?engines=`, `GET .../overview/changes`, `GET .../overview/competitors`. The SEO and AI blocks are separate requests so one can render while the other loads.

Rules:
- Both visibility variants, with the tooltip "100% means position 1 for every keyword; not comparable across projects" ([09-rank-tracking-methodology.md](09-rank-tracking-methodology.md) section 6.2) and a "Keywords without volume: 38" note.
- Average rank shows ranked count and total. Distribution uses checked keywords; top 50 and 100 buckets say "from deep checks (last 8 days)".
- AI block: core panel, non-branded, one row per engine (A1 mention, A2 owned citation, A5, A7, A8). The equal-weight line appears only with two or more engines.
- Key changes: SEO events aggregated by type and detectable AI changes (BH-filtered), each linking to its filtered view; anomaly-held days show one notice.
- Competitor overview: SEO SOV (with "other domains" remainder), visibility, AI SOV per engine in separate columns.

States: before the first check, the setup checklist and "First results after <time>"; the AI block is absent (flag) before Phase 9.

> As built (AI Overview source, fan-out, activity and operations cards, WP-37, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-37-overview-cards-sources.md`): twelve catalog keys are real cards, registered in `features/ai-overview/cards/sources/index.ts` (`SOURCE_CARDS`) and `cards/activity/index.ts` (`ACTIVITY_CARDS`); none needed a catalog edit. `sources.top_domains`: the domains answers cite most, as a `BarList` of citation units with the role badge, the share and its units of the scope's total, and the change of the share (never coloured: the API sends no detectability for a source share), in a Ranked or By role view. `sources.own_pages`: your cited pages by citation units and prompts, the path as the label and the address and engine split in the tooltip. `ai.citation_share_by_domain_type`: one `StackedShareBar` per engine over Own, Competitor and Third party, never pooled. `ai.fanout_top`: the searches an engine ran, by the answers that ran them, with an "Own domain cited" badge. `sources.new_lost`: the domains that are new or lost in the window, with counts, in a `CountTabs` toolbar. `sources.diversity`: distinct domains or effective sources per week, one line per engine. `activity.collection_status`: the newest finished AI run with its counts, the next run and a "View runs" link. `ops.engines`: one row per engine with its days asked, next run and estimated monthly cost. `ops.ai_spend`: a `BudgetMeter` of this month's budget, only for a member with `costs:read`. `ops.answer_calendar`: collected answers by weekday and week for one engine. `ops.answer_status`: answers by status on each run day for one engine. `activity.key_changes`: `ChangeFeed` alone, in groups.
>
> Rows to cards: CH-07, CH-08, CH-17, CH-20 and CH-21 have a card each; CH-16 and WB-OV-07 are one card (`ai.citation_share_by_domain_type`, roles only, because the API returns no domain category yet); CH-22 and WB-OV-12 are one card (`sources.new_lost`, window level, plus one row of the key changes feed); CH-26 is `sources.diversity`; CH-34 is the By role view of `sources.top_domains` (a ranked list grouped under Own, Competitor and Third party, each role with its units and share, and what the listed domains leave of the role as a remainder line); WB-OV-10 is `activity.key_changes`; WB-OV-11 is `activity.collection_status`, with `ops.engines` and `ops.ai_spend` built beside it as the supporting cards of the goal line. The treemap of CH-34 is NOT built: it needs a squarified layout, an honest remainder tile, label rules for small tiles and a container gate below which the list shows anyway, and the grouped list already tells the same story exactly and at every width. It stays a follow-up (HTML, half width, 448 px container or more, remainder tile, Table view).
>
> Honest-state rules applied: a share on too few answers shows the answers and no percent (`thin`), and every percent has its units or answers beside it; an engine with no citation unit is "No citation on this engine", never 0%; unknown is never zero (a failed read, an engine without fan-out and a missing schedule say so); flagged citations (unresolved redirects, engine-internal links) are left out by default, and the API gives no count of them, so the footnote says only that they are left out; the changes read has no `previous_answers`, so the key changes card reads the answers of the compare window from the same aggregates as the other cards; "of N domains cited" in the New and lost headline comes from the diversity read and is left out when unknown, and new domains are never told as 0 when the window before has no answers; the daily collection route takes no country, topic or branded filter, so the calendar and status cards say that their counts are of every answer collected; the calendar prints counts, not percents (the cell fill is valid over scheduled answers through the one bin function of `heat-bins.ts`), its cells are not focusable and their names, tooltip, Table view and export carry the text; `CountTabs` "All" is reinterpreted as the first engine in the calendar and status cards (engines are never added up) and as "Both" in New and lost; a thin engine on the role share card is marked by an upper bound of citing answers, because one answer can cite several roles.
>
> Data layer: each family has a data module, `cards/sources/data/source-reads.ts` (domains, pages, changes, diversity, fan-out rows, with `source-filters.ts` turning the Overview scope into the request filters the shell uses, so a card's denominator equals the strip's) and `cards/activity/data/activity-reads.ts` (AI runs, schedules, daily collection, budget status). Every read passes `subscribed: live` so a card in Customize mode stops reading. No card imports `features/runs`, `features/costs` or `features/operations`: they use `lib/runs` and `components/app/status`. The `ai/fanout-queries` mock handler now lists rows from `mocks/ai-fanout-queries.ts` and keeps its `meta`. The shared `FeedRow` gained a two-line wrap, an optional `href` and an optional `atLabel` (inventory 12.2).
>
> Known gaps and follow-ups: the diversity catalog title ("Source diversity") differs from the card title ("Source diversity over time"), as the role share one does; the Delta part says "down 0 pts" for a change that rounds to zero; the count of a feed group shows only the visible rows, and the rows inside a group draw newest first; the treemap (above); the forecast line of AI spend is left out of v1 by decision (the costs forecast route exists now); an own domain below the row limit is not named in the top domains list; the own-cited marker of the fan-out card sees only the top 5 cited domains of each search; the thin-engine rule of the role share card is an upper bound; the `PlainTable` cards (collection status, engines, spend) are not tuned for Compact density; the By role view, the diversity measure and the New and lost tab are viewer state and are not kept in the address (UI rule 15), which is a follow-up.

### 5.3 Rank Tracker

Route `rankings`. Permissions: `data:read` to view; `keywords:write` for add, edit, import, archive; `runs:trigger` for "Check now". Phase 4 (table), Phase 5 (analytics columns, summaries).

```
+------------------------------------------------------------------------------------------+
| Rankings  [Saved view v]                 [Add keywords] [Import] [Export] [Columns]       |
| Filter bar: Location Device Window Compare | Group Tag Intent Rank bucket URL Feature AIO |
|------------------------------------------------------------------------------------------|
| 1,000 tracked · 986 checked · Top 3: 88 · Top 10: 301 · Top 20: 488 (of 986 checked)     |
| Avg rank 9.1 across 612 ranked · distribution bar                                        |
|------------------------------------------------------------------------------------------|
| [] Keyword         Loc/Dev  Rank  Prev  Chg     Best  Target URL  Ranking URL   Vol  KD  |
|                                                                  Intent  SERP  AIO  Acme  |
|                                                                  HubSpot  Trend(30)       |
| [] best crm for..  US/desk  4     6     ^2      2     /pricing ok  /pricing     2.4K 41  |
| [] crm pricing     US/desk  >20   14    lost    9     /pricing !  (none)       880  33  |
| [] crm for startup US/mob   12    new   first   12    -           /blog/crm    1.3K 29  |
+------------------------------------------------------------------------------------------+
```

Columns (default set in bold, rest in the column chooser):

| Column | Content |
|---|---|
| **Keyword** | Text, location and device chips, tags on hover, stale badge, cannibalization icon |
| **Current rank** | Organic rank or "Not in top N" chip; depth in tooltip |
| **Previous** | Previous comparable check (same or greater depth coverage) |
| **Change** | Numeric when both ranked; otherwise categorical label: new, lost, first check, unchanged beyond, consistent beyond ([09-rank-tracking-methodology.md](09-rank-tracking-methodology.md) section 4). Neutral color with arrow |
| Best rank | With date tooltip |
| **Target URL** | Path with match icon (match, mismatch "ranking URL is not the target URL", none set) |
| **Ranking URL** | Path; multiple owned URLs shown as "+1" with list |
| **Volume** | With Estimate badge in header; seasonal icon when flagged |
| KD | Provider metric, source in header tooltip |
| **Intent** | Enum chip; "manual" marker when overridden |
| **SERP features** | Icons: outline = present, filled = owned; accessible names list both |
| **AIO** | absent, present (not cited), cited #n |
| **Competitor positions** | One column per selected competitor (first 2 by default), rank or depth chip |
| **Trend** | Sparkline of the keyword's monthly search volume, last 12 months (superseded: this was the 30-check rank sparkline with the depth band as a grey strip; as built, the Trend column reads `metrics.monthly_searches`, see the note on the four new columns below) |
| Absolute rank, pixel displacement proxy | Secondary |
| Volatility, URL stability | With "10 ranked checks needed" insufficient state |
| GSC clicks, impressions, avg position | Labeled GSC, low-data rule |
| Priority, group, last checked | |

> Superseded by design system: rank changes render through `RankDeltaCell` as `↑5`, `↓3`, `0`, `New` or `Lost` (empty on first check), colored only beyond the keyword's normal movement with `New` and `Lost` always colored, and SERP features use `SERPFeatureList` (owned in `primary-text`, present in `foreground-muted`). The default columns, widths and priorities are those of the Rank Tracker template, with location and device in the keyword tooltip. See [22-content-formatting.md](design-system/22-content-formatting.md) §3 and [24-page-templates.md](design-system/24-page-templates.md) §9.3.

Filters: location, device, group, tag, topic, intent, rank bucket (1, 2 to 3, 4 to 10, 11 to 20, 21 to 50, 51 to 100, beyond), ranking URL (contains, equals, is target, is not target), SERP feature (present or owned, per type), AIO state, stale, cannibalization class, change type (improved, declined, new, lost).

Interactions: row click opens the keyword quick view drawer; bulk actions on selection (add or remove tags, move to group, set priority, set target URL, archive, check now within quota, create prompts from keywords); inline edit of target URL and tags (editor); column header menus for sort and hide.

> Superseded by design system: a row click opens the keyword in the right inspector (480 px), not a quick view drawer. See [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §1.1.

Data: `GET .../rank-tracker/keywords?filters` (rows with state, metrics, competitor ranks, last 30 ranks for sparklines), `GET .../rank-tracker/summary?filters`.

States: stale rows show the badge and last successful check; keywords added today show "First check pending"; a filter with no matches offers "Clear filters".

> As built (keywords UI, step 5 part 1, 2026-10-05): the route is `[workspace]/[project]/seo/rankings`, and a project opens on it. The data comes from `GET {P}/tracked-keywords` (`include=metrics,groups,terms`) and its bulk routes, not from the `rank-tracker` paths above, which the backend did not build. The table holds the metrics columns only: Keyword (location, device, search engine and language in its tooltip), Volume (Estimate in the header tooltip), KD, CPC, Intent, Priority, Group, Tags and Added. A keyword with no metrics reads "Pending" before Labs has answered and "No data" after an empty answer. Volume, KD, CPC, Priority, Keyword and Added sort, and the default is Volume descending. The rank columns of the table above (current rank, previous, change, best, target URL match, ranking URL, SERP features, AIO, competitor positions, trend), the metric strip and sparklines wait for rank collection (step 5 part 2), as do Export, saved views and "Check now". The user asked for three of them first: current position, the change since yesterday's check and the ranking URL. A project that tracks up to 10,000 keywords loads them whole, in pages of 200, and sorts and searches them in memory; above that the table pages on the server with the API's sort and cursor (page size 100 or 200).
>
> Filters are chips (13-filters-search.md), each under one URL key: `grp` (group), `tag` (terms of the vocabularies the project sees), `dev`, `loc`, `lang`, `intent`, `stage`, `prio` (at most), `src`, `depth`, `vol` (at least) and `kd` (at most). The toolbar's search is `q`; `archived=true` is the Active and Archived view switch, not a chip; `sort`, `cols`, `density` and `inspect` (`keyword:<id>`) complete the URL. Everything is kept across a reload and a shared link; a value that does not read is dropped and a toast says which filter. A project with no keywords shows an empty state with Add keywords; no match offers "Clear filters".
>
> Bulk actions on the chosen rows, in the template's order: Add tags, Move to group, Set target URL, Check now, then Delete. There is no Set priority, Refresh metrics or Archive in the bar (priority is edited per keyword in the inspector; Refresh metrics stays in the More actions menu; a keyword is archived from its own menu). "Select all N matching" sends the filters rather than the ids. In the Archived view the bar has Unarchive before Delete: it needs no question up to 100 keywords and ends in a toast with Undo (by filter there is no Undo); above 100 it asks first with the count (12-tables.md section 14), and Delete always asks, with the exact count. Unarchive is drawn neutral; only Delete is destructive. When the bar is too narrow for every action (the inspector open beside the table at 1280 px), the actions that do not fit go into a More actions menu in the same order, Delete last. Ids go to the API in requests of 5,000, and a change that landed in part says so. The selection is dropped when the filters, the view or the API's search change. Add keywords is a 560 px dialog: one keyword per line (700 characters each, repeats once), location, language, device (Desktop, Mobile, Desktop and mobile, from the project's keyword default), groups, tags and priority; the search engine is Google and not a control. Keywords tracked already come back as skipped with "Show it" (and "Unarchive" for an archived one), refused ones with their reason, and a restored deleted keyword is told apart. A quota error says how many fit.
>
> The inspector (a row opens it, `j` and `k` step through the table's rows in the current sort) has one tab, Overview: Volume, KD and CPC, searches by month as a bar chart with its table view, Groups and tags, Tracking (target URL, priority, intent, funnel stage and the depth profile, which changes through a dialog with a reason because it starts a configuration version), Competitors (include or exclude per competitor) and the configuration history. Each card edits in place with its own save; Archive is in its More menu with Undo, and Unarchive is there too without one: Archive undoes it. An inspector for a keyword that is not known yet (a shared link, a list that has not reached it) is titled by its type, so the heading that takes focus is never empty. Groups are kept in a tree (Manage groups, from the More actions menu with `keywords:write`: add, rename, "Move to", delete with its subgroups, members unlinked); a group typed as a path such as `Blog/Guides` in Add keywords, Move to group or the inspector is created, parents first, when the form is saved. New keywords show "Pending" and the list reads again every 30 seconds while a row on screen has no metrics (D8: within minutes). "Refresh metrics" (More actions) asks what to refresh (the chosen keywords, those matching the filters, or all stale ones), shows the day's remaining manual runs ("14 of 20 left today"), and follows the run in the page header with its progress.

> As built (rank columns, step 5 part 2, 2026-10-06, plan `docs/superpowers/plans/2026-10-06-rank-columns-ui.md`): the rows carry `state` (`TrackedKeywordState`), and the table gains Rank, Change, Ranking URL, Best rank and Updated, in the template's order after Keyword: Rank and Change are tier 1 (always shown), Ranking URL, Volume, KD and CPC tier 2 (from 1280 px), Intent, Priority and Group tier 3 (from 1440 px), Best rank tier 3 and off by default (the column chooser lists it), Tags and Updated tier 4 (from 1680 px) and Added tier 4. The default sort is still Volume descending. Rank, Change, Best rank and Updated sort (`current_rank`, `rank_change`, `best_rank`, `last_observed_at`); Ranking URL does not. To keep the Keyword column at 280 px or more at 1440 px and 320 px or more at 1280 px, the screen sets the widths: Rank 72, Change 88, Ranking URL 180, Volume 88, KD 72, CPC 96, Intent 96, Priority 72, Group 104, Tags 104, Updated 160 and Added 112 px. The rank change column type is 84 to 88 px wide (12-tables.md section 5 says 56 / 48 / 72), because the header "Change" beside its sort arrow needs 84 px: 72 px cut it to "Cha", and with a lower minimum the width resolver shrank it to about 75 px at 1680 px. Measured in the e2e flow, the Keyword column is 394 px at 1280 px, 282 px at 1440 px and 200 px at 1680 px, where every column of the set shows, the Keyword column sits at its minimum and the other columns give up part of their width (Rank to 65 px, Change to 86 px, Updated to 136 px). That is accepted as recorded: Added and Tags, the last two columns of tier 4, may move to the column chooser later if the Keyword column needs the room at 1680 px.
>
> A pure model (`lib/format/rank-display.ts`) turns the API's facts into what a cell shows; the cells (`features/rankings/rank-cells.tsx`) only lay it out. Rank is the number, left aligned like every table column (owner decision of 2026-10-29); `>20` in tertiary text, for the depth of that check, when the keyword is beyond it (a screen reader hears "not in top 20"); "Pending" before the first check; a 14 px warning icon named "Check failed" for a keyword that never had a good check (the API keeps `current` from the last good check, so `failed` occurs only then). A cell that claims a rank without the rank, the depth or the check time shows "Pending" rather than a number. Two marks, 12 px glyphs 2 px before the value (so a stale rank never looks current, at any table width): a clock when the API flags the keyword stale (`is_stale`), with the hidden word "stale", and a warning glyph when `consecutive_failures` is above zero beside a rank or `>20` from the last good check, with the hidden words "last check failed". The tooltip adds the previous rank, the last successful check of a stale keyword and the failure. Change is an arrow glyph and the places (`↑5`, `↓3`), `0`, "New" or "Lost", with no icon and no badge box, and the words in hidden text; the first check of a keyword that has been checked once, a keyword still beyond the depth ("still beyond tracked depth") and a `consistent_beyond` pair ("no change within the depth checked", since one side may have a rank) show nothing visible and only their words for a screen reader, and a keyword that has no good check yet (not checked, or every check failed) says nothing at all in Change. Color marks a move of more than 2 places, and New and Lost always. The API sends no figure for a keyword's normal movement, so the rule of 22-content-formatting.md section 3 (more than twice the mean daily change, at least 2 places) is applied with a fixed threshold of 2: this is a limit until the API supplies the mean. Ranking URL is the path in mono with the host hidden (a project tracks one domain) and `+1` when a second URL of the project ranks; its last 12 characters never shrink and the start gives way to an ellipsis by CSS, so a long article URL still ends in what tells it apart (the column's width is the browser's to know, so the code counts no characters of it); "Not ranking" when nothing does, "Pending" before the first check and "n/a" after a failed one (tooltip "The last check failed"), which Best rank says in the same words. Updated is the last successful check, with a "Stale" marker before the date from the API's `is_stale` and never worked out in the page; a keyword whose every check failed shows "Check failed" with the marker as well (the API judges it from its creation). Beside a marker the date stays in one piece and the pair wraps, the marker above the date, before it could spill into the next column. The rank cell's tooltip gives the check and the depth ("Rank 3, Oct 6, 2026 · 02:00 UTC, depth 20") and the previous rank; the Rank cell carries the stale mark itself, so a stale keyword shows below 1680 px too. Every tooltip is the description of the focused cell (the table's `cellTip`), so a keyboard and a screen reader reach it.
>
> Filters: `rank` (Top 3, 4 to 10, 11 to 20, 21 to 50, 51 to 100, Beyond depth), `chg` (Improved, Declined, Entered, Lost) and `stale` (field "Freshness", option "Stale", so the chip reads "Freshness: Stale"), each a single choice, since the API has one range of places and joins its rank filters with AND; the template's bucket facets with counts and several buckets at once wait for an API that supplies them. A link that names several values of a single-choice chip (`rank=top3,top10`) keeps the first and says the others were left out, as for any filter of a link that does not read. They send `filter[rank_gte]` and `filter[rank_lte]` (`rank_is_null=true` for Beyond depth), `filter[improved]`, `filter[declined]`, `filter[rank_change_label_in]` (`new` for Entered, `lost` for Lost) and `filter[is_stale]`, only when chosen, and "Select all N matching" carries the same members in the body filter, and because a rank filter follows the daily check, the screen counts the matches again (a list read of one row with the same filters) just before it deletes, archives or changes them by filter: when the count is no longer the one the person confirmed, nothing is sent, the list is read again and the dialog says "The keywords that match changed since you chose them: N now. Choose again." Actions on chosen ids need no count. A keyword never checked matches none of them. A new keyword shows "Pending" in Rank, and the poll that fills in metrics also waits for the first rank check of a keyword added within the last hour that has not been checked, laying the rank state over the row when it arrives and giving up on a row after 15 minutes of visible time, as for metrics; an older keyword that was never checked (a paused or budget-blocked project, an old import) is not polled for. Rows that tie on a sort come in row id order in client mode, as the API orders them in server mode, so a rank sort lists the same keywords in the same order in both.
>
> As built (rank features, 2026-10-29, plan `docs/superpowers/plans/2026-10-29-rank-features-ui.md`): the route is `/seo/keywords` with a redirect from `/seo/rankings`. Rank and Change are merged into a single Rank column (fixed 32 px rank number slot and fixed change slot to its right); rank sorts by `current_rank` only. The Keyword cell arrow link opens the ranking URL in a new tab without opening the inspector.
>
> Four new columns are added: SERP features (`features`, `SERPFeatureList`), AI Overview (`aiOverview`, `AioStatusView`), Trend (`sparkline`, `SparklineCell` 64 x 20 px in both compact and comfortable densities), and Competitor positions (`competitor`, `CompetitorRankView`, one column per project competitor sorted by `color_index` ascending then name, default visible for the first competitor). None of the four column types sorts.
>
> Trend shows search volume, not rank (2026-11-05): the last 12 months of `metrics.monthly_searches` (`include=metrics`, which the table asks for already; the rows no longer ask for `include=sparkline`, which the API still answers). Higher volume is higher up, on a scale of the row's own lowest and highest month, so a keyword of 50 searches and one of 50,000 draw alike and the shape is what the row shows; a month without a volume breaks the line, and the last month gets the dot. The cell's accessible name is "Search volume trend, last 12 months: from 1,300 to 1,900, peak 2,400", the cell tip lists the last 6 months ("Mar 2026: 1,900"), and a keyword with no monthly volumes yet shows the dashed line named "Search volume trend: no monthly volumes yet". The column header stays "Trend", with no tooltip of its own: the cell tip says what the line is.
>
> Target URL mismatch marker (`TargetMismatchMarker`) renders on the Keyword cell when `row.state.target_url_match === false`. Two new filter chips: `featown` (SERP feature you own) and `tmatch` (Target URL match: Matches target URL, Mismatches target URL).
>
> Summary metric strip (`RankStrip`) displays Tracked, Top 3, Top 10, and Top 20 counts via five one-row reads; deltas, Average rank and Visibility wait for Task 9 (blocked on backend API `GET {P}/seo/rank-summary`). Check now (`useCheckNow`) supports checking up to 100 keywords from the bulk bar or an individual keyword from the inspector header (`frequentAction`), following run progress under the page title. The mock check now records a run and counts toward manual run limits but does not alter ranks.
>
> The keyword inspector gains the Rank history card (`RankHistorySection`) with 90-day organic rank history and competitors, custom rank axis bands, and an accessible Table view. Limits of this card: hollow markers inside the band, events strip, deep checks toggle, and custom time windows are not implemented yet.

> As built (one device at a time, 2026-11-04, plan `docs/superpowers/plans/2026-11-04-keywords-one-device.md`): the table shows one device, chosen with a control of two options, Desktop and Mobile (the URL key `dev` holds `mobile`; Desktop is the default and is kept out of the URL). It has one Rank column (id `current_rank`, headed "Rank") and every figure beside it is that device's own: rank and change, ranking URL, SERP features, AI Overview, trend and Updated. A keyword not tracked on the device is not listed. The strip counts the tracked keywords of the device shown, the ranking pages popup lists the rank on the device shown, and the export has one column, "Rank (Desktop)" or "Rank (Mobile)". An action on a keyword still reaches both of its devices. This replaces the earlier notes in this section that describe a rank column for each device and a scope that shows one or both.

> As built (copy and link controls, 2026-10-06): the Keyword cell has a copy button that copies the keyword text, and the Ranking URL cell shows its path as a link to the whole canonical address (`target="_blank"`, `rel="noopener noreferrer nofollow"`, only for an `http` or `https` address without a user name or password, other addresses stay plain text) with a copy button for that address exactly as the API sent it. The link is in the link color and underlined on hover and focus. Departure from section 7.2, [design-system/20-accessibility.md](design-system/20-accessibility.md) section 9.1 rule 4 and [design-system/12-tables.md](design-system/12-tables.md) section 6 (the `URLCell` row): the link is not the `ExternalLink` component and has no external-link icon, and there is no hover "open" icon, because a 14 px icon would take width from the 180 px Ranking URL column, which has none to spare; its name says "Open /pricing in a new tab", and `nofollow` is kept. The buttons show on row hover, when the cell has focus and always on a touch screen, and show a check for 2 seconds with a polite "Keyword copied" or "Ranking URL copied"; a refused copy ends in an error toast. The copy button lies over the end of the cell, so the Ranking URL column keeps its width and the Keyword column its 280 px at 1440 px; beside a `+N` marker it has a place of its own, so the marker is never covered. A click on the link or a button does not open the keyword; a click elsewhere in the cell does. The grid keeps its one tab stop: F2 on a focused cell (on a Mac laptop usually fn+F2) moves into its controls, Tab and Shift+Tab step between them, Enter or Space activates (Space on the link is taken by the table, which clicks it instead of scrolling), Escape returns to the cell, and Enter on the cell still opens the inspector; widget mode ends when focus goes to anything that is not a control of the cell, and not when the window loses focus. The grid's hint mentions F2 only on a table with a column that holds such controls ([design-system/12-tables.md](design-system/12-tables.md) section 9, "Controls in a cell").

> As built (the By group view, 2026-11-05, plan `docs/superpowers/plans/2026-11-05-keywords-by-group-view.md`): the table has a view switch, By group or All keywords (URL key `view`: `groups` or `flat`). By group, the default for a project with groups in client mode (every row loaded, up to 10,000 keywords), lists one row per keyword group with its keyword count, top 10 count, summed volume, mean CPC, AI Overview citations and newest check; a group opens to its first 8 keywords, and its tick chooses all its keywords for the bulk actions. A group has a row menu and a drawer (`?inspect=group:<id>`). The shared `DataTable` has a tree mode for this ([design-system/12-tables.md](design-system/12-tables.md) section 16); the rules and limits are in [design-system/24-page-templates.md](design-system/24-page-templates.md) section 9.3.

#### 5.3.1 Add and import keywords

Routes `rankings/import` and a dialog for manual add. Steps: source (paste, CSV, from GSC suggestions later), column mapping (auto by header, editable), validation preview with counts: new, duplicate, variant, conflict, invalid, over quota, with per-row reasons and the default action per case ([08-seo-keyword-system.md](08-seo-keyword-system.md) section 3.3), then confirm. Progress polls the import job. The downloadable report link appears on completion. Device `both` shows as two rows in the preview.

> Superseded by design system: keyword import is a 720 px multi-step dialog (Upload, Map columns, Review, Confirm) over Rank Tracker, where the `rankings/import` route renders Rank Tracker with that dialog open, and manual add is a 560 px dialog. See [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §1.1 and §4.6.

> As built (keywords UI, step 5 part 1, 2026-10-05): the Import button needs `imports:write`, and `/{workspace}/{project}/seo/rankings/import` is Rankings with the dialog open (`seo/rankings/layout.tsx` keeps Rankings mounted, so closing returns to the table). The source is a CSV file (up to 50 MB, UTF-8; the API reads CSV only, no XLSX) or pasted text (one keyword per line, with a tab and `|` between tags). Before uploading, the browser reads the file's first 64 KiB for every header and three sample rows, and refuses a file that is not UTF-8, is empty, has no rows, or repeats a header. The upload goes through `XMLHttpRequest` for its progress bar, and the dialog then polls the import until its preview is ready. Defaults for rows that leave a field out are chosen on Upload: location, language, device.
>
> Map columns is a step for files only. Each file header maps to a field (Keyword, Country, Location, Language, Device, Tags, Topic, Group, Intent, Funnel stage, Priority, Target URL, Depth profile) or to Ignore, auto-mapped by header, with a sample beside it; Keyword is required and `column_mapping` names only mapped headers. Tags and topics ask for their vocabulary on the row that maps them (for a paste with tabs, on Upload), and the API's `needs_mapping` codes (`keyword_column_missing`, `tags_vocabulary_missing`, `topic_vocabulary_missing`) show on the row they concern. The `competitors` column is not offered.
>
> Review shows the counts per outcome (New, Duplicate, Variant, Archived, Invalid, Over quota) and, for each outcome with rows, what it means and its first 20 rows with the row number (and the part of a `device: both` row), the keyword and, for an invalid row, its reason code in words. There is one choice per outcome: duplicates are skipped or merged (their groups and tags join the tracked keyword), and archived keywords are left or unarchived with the file's settings. Rows that repeat an earlier row of the file are always skipped. Over quota blocks the last step: the final button is disabled (`finalDisabled` of `StepperDialog`) and the step says why. Confirm lists what will be created, merged, unarchived and skipped, and its button names the result ("Import 1,204 keywords").
>
> After Confirm the dialog closes and the page header shows the progress of the write (`CollectionProgress`), which a reload finds again; the finished toast says how many were added, updated and skipped and offers "Download report" (the streamed CSV). A preview expires after 7 days and says so; closing the dialog past the first step asks first, and cancelling before Confirm drops the import.

### 5.4 Keyword Detail

Route `keywords/[tkId]`, also as a drawer. Permission `data:read`; actions as in 5.3. Phase 4 (rank history, snapshots, features, AIO history), Phase 5 (metrics, URL changes, competitors), Phase 10a (related prompts, AIO cross-view), Phase 12 (GSC panel).

```
+--------------------------------------------------------------------------------------+
| best crm for startups   US · desktop · google · depth 20 (deep Mon)   [Check now] [...]|
| Target /pricing (ranking) · Tags: comparison · Group: Product/CRM · Vol 2.4K (Estimate)|
|--------------------------------------------------------------------------------------|
| Rank history  [organic] [absolute] [competitors v] [events] [deep checks]            |
|  1 |      ___                                                                        |
| 10 |  ___/   \____   |v2                                                             |
| 20 |- - - - - - - - -|- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - |
|    |//// Not in top 20 ////  o   o      ////////////////////////////////////////////  |
|--------------------------------------------------------------------------------------|
| SERP features (last 30 checks)       | Ranking URL changes                          |
| AIO       ##.####..######### (owned) | 09-12 /blog/crm -> /pricing                  |
| PAA       ###############...         | 08-30 /pricing -> /blog/crm                  |
| Video     ....######........         |                                              |
|--------------------------------------------------------------------------------------|
| SERP snapshots [date v] [compare with v]    | Competing domains                     |
|  1 hubspot.com/... organic                  | Domain      Rank now  30d ago  Role   |
|  AIO block (cites acme.com #2)              | hubspot.com 1         2        comp.  |
|  2 [Ad] ... excluded                        | g2.com      3         3        3rd    |
|--------------------------------------------------------------------------------------|
| AI Overview history (table)  | Related AI prompts (per engine rates)  | GSC (Google-  |
|                              |                                        | reported)     |
+--------------------------------------------------------------------------------------+
```

> Superseded by design system: from a list the keyword opens in the right inspector (480 px), not a drawer, and the full page at `/seo/keywords/[tkId]` has a `MetricStrip` under the header and the tabs Overview, SERP snapshots and Diagnostics. See [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §1.1 and [24-page-templates.md](design-system/24-page-templates.md) §9.4.

Sections:
1. **Rank history** (4.6 rule 2): organic rank, optional absolute rank, competitor lines, events, boundaries (depth profile or location changes). Summary: best, worst, average and median with `n_ranked / n_checks`, days in top 10, volatility, URL stability.
2. **SERP snapshots:** results in page order with position, type, escaped title, host, role chip, inline features (AIO with citations, PAA), ads marked "Ad, excluded from organic rank". Compare mode: two checks side by side with moved, new and dropped markers and top-10 RBO distance. "Reproduce" opens the provider `check_url` through `ExternalLink`.
3. **Competing domains:** latest top 20 with rank now and at the comparison date.
4. **Ranking URL changes:** `url_changed` timeline, target match, cannibalization evidence when flagged, with "Possible causes to check" labeled as hypotheses.
5. **SERP features strip:** heatmap of feature type by check (last 30): empty, present, owned; presence rate per row.
6. **Related AI prompts:** active links with type, per-engine rates (`k of n`, CI), primary marker; suggested links with "Activate" (`prompts:write`).
7. **AI Overview history** ([10-serp-feature-tracking.md](10-serp-feature-tracking.md) section 5): date, device, location, present, own cited (position), competitors cited, sources, organic rank at the same check, "View AIO".
8. **GSC panel** "Google Search Console (Google-reported, impression-weighted)": own chart and axis, low-data rule, never on the rank chart.
9. **Demand:** volume history (Estimate), trend, seasonality; link to diagnostics when a drop or loss event exists.

Data: `GET .../keywords/{tk}`, `.../history?from&to`, `.../serp-snapshots`, `.../serp-snapshots/{id}`, `.../features-history`, `.../url-changes`, `.../aio-history`, `.../linked-prompts`, `.../gsc`.

### 5.5 Pages

Route group `seo/pages` (Website audit group of the sidebar). Permission `data:read`. The tabs are **Overview**, **All pages** and **Monitoring**. The Landing pages list and the Page Intelligence detail page are replaced by All pages, its columns and the page drawer, whose tabs are Overview, Search, Issues, AI and Links. The Pages session specifies and builds Overview, All pages and the drawer shell; their content is in its own spec, not repeated here.

**Monitoring** (`seo/pages/monitoring`) lists only the tracked pages as a table first: Search Console clicks, impressions, CTR, average position, Queries and (when the API fills it) Cannibalization, each with its change against the compared period, a health verdict and the tier. A row opens the page drawer on its **Search** tab; the Search tab is open for every page, tracked or not, and shows the verdict, the metric tiles and charts, and what changed by query, location and device. The specification is [the page search and Monitoring design](superpowers/specs/2026-11-26-page-search-and-monitoring-design.md); the older [32-page-performance.md](32-page-performance.md) is superseded in part.

### 5.5a Traffic

Route `seo/traffic` (the SEO group of the sidebar, after Cannibalization; `src/features/traffic`). Permission `data:read`. The visits to the project's site from every channel, from its Google Analytics property (doc 18 section 7.7, route `GET {P}/fp/traffic`). A period control (7, 28 or 90 days ending today, `days` in the address) and the shared `SyncStatus` control for GA4 sit in the header; the table's grouping is `by` in the address. Under them:

- five tiles (Visits, Engaged visits, Engagement rate, Key events, Revenue), each with its change against the previous period of equal length;
- a stacked column chart of visits per day by channel (the five largest channels of the period and "Other channels"), 140 px high, with the menu Download PNG and Download CSV; the notice of an unfinished day sits on its meta line;
- one line of notes under the tiles, only when it applies: the period starts before the first stored day ("Visits are collected from {date}..."), the previous period is not collected in full ("No change is shown..."), or the period has no finished day (the tiles read n/a, and the line says why);
- one table of Channels, Sources (with their medium) or Landing pages, at most 8 rows, with "Top 8 of N" when there are more.

Tiles, changes and the table sum final days only. The property's current day is the last column of the chart, labelled "(so far)" and named in the chart's notice ("Today so far, may still change"), because Google Analytics may still change it. The screen says "Visits" for GA4 sessions. Revenue is shown without a currency symbol, with the tooltip "In the currency of your Google Analytics property": the currency is not read. A landing page table with no stored rows says "Landing pages are not collected yet". States: not connected (link to Integrations), connected with nothing collected yet, loading, error with Try again, no access.

The page is built directly in the real app from existing components (`MetricStrip`, `ChartFrame`, `PlainTable`, `PageToolbar`, `SegmentedControl`, `SyncStatus`), with no design preview mock: the owner's "complete all plans" instruction of 2026-12-01 replaced decision D22 of the spec. A change of period or grouping shows the loading state until the new answer arrives: the rows, series and totals of another period or grouping are never drawn under the new heading. A project the route reports as not connected shows the not-connected state. The layout at 1280 by 720 is not verified by a screenshot: by the arithmetic of the components' heights (top bar 52, page padding 12, toolbar 36, tiles 98, chart panel 230 to 250, table title 32, table header 40, rows of 32) the table's header and at least the first three rows end above 720 px, which a screenshot has to confirm.

### 5.6 Prompt Explorer

> Superseded by design system: the page is "Topics & Prompts" and opens on a Topics tab, with the prompts of each topic grouped under it and a topic drawer; the list below is its Prompts tab. See [24-page-templates.md](design-system/24-page-templates.md) section 9.5 and [ADR-DS-022](design-system/adr/ADR-DS-022-topics-and-prompts.md).

Routes `prompts` (list) and `prompts/[promptId]` (detail). Permissions: `data:read`; `prompts:write` to add and edit; `runs:trigger` for "Run now"; `panels:core:modify` for core changes. Phase 6 (list, editor, versions), Phase 9 (metrics), Phase 10a (fan-out links), Phase 14 (statistics drawer extras).

**List:**

| Column | Content |
|---|---|
| Prompt | Text (2 lines), branded chip, importance, persona preamble indicator |
| Topic, intent, type | Chips |
| Panels | Core, discovery, experiment, custom chips |
| Mention rate per engine | One `RateCell` per selected engine: value, `k of n`, mini CI bar; insufficient state below 4 observations |
| Citation, recommendation rates per engine | Chooser columns |
| SOV (own) per engine | |
| Change | Per engine delta vs comparison window; colored only if detectable (per-prompt changes are rarely detectable, so most are grey) |
| Volatility | Flip rate, citation Jaccard distance |
| Linked keywords | Count and primary keyword with its current rank |
| Last observed | Stale badge |
| Versions | Count; boundary icon if a version changed in window |

Filters: panel (default core), topic, intent, funnel stage, prompt type, persona, engines, country and language, branded (default exclude; "Branded prompts" is a saved view with `branded=only`), importance, linked keyword present, "detectable changes only".

**Detail:**

```
+------------------------------------------------------------------------------------+
| "What is the best CRM for a 20-person startup?"  v3 · core since 2026-06-01        |
| Preamble: none · Topic CRM > Startups · commercial · recommendation · not branded   |
| [Edit] [Run now] [Diagnostics] [Statistics]                                         |
|------------------------------------------------------------------------------------|
| Engine    Mention        Citation      Recommend.   Top-3 list   Outcome mix        |
| ChatGPT   8 of 12 [ci]   5 of 12       6 of 12      4 of 9       ####====..  (4)    |
| Gemini    3 of 4  [ci]   1 of 4        insufficient              ##==..             |
| AI Mode   2 of 4         2 of 4        n/a                                          |
|------------------------------------------------------------------------------------|
| Trend per engine (small multiples, CI bands, version and model markers)            |
|------------------------------------------------------------------------------------|
| Tabs: Answers | Citations | Competitors | Recommendation | Volatility | Fan-out |   |
|       Related keywords | Timeline                                                  |
+------------------------------------------------------------------------------------+
```

> Superseded by design system: Prompt Detail has 6 tabs (Overview, Answers, Citations, Competitors, Fan-out, History), with Recommendation and Related keywords inside Overview and Volatility and Timeline inside History, because pages allow at most 6 tabs. See [24-page-templates.md](design-system/24-page-templates.md) §9.6 and [11-navigation.md](design-system/11-navigation.md) §6.

- **Rates:** per engine as counts with intervals when n is small (doc 17 section 3.3); recommendation shows classification coverage ("classified 11 of 12 mentions").
- **Outcome mix** (A4): 100% stacked bar per engine, four segments, never collapsed.
- **Answers:** observations with engine, date, replicate, status and facts; invalid ones greyed with reason and excluded. Selecting one opens the evidence viewer (4.9).
- **Citations:** top domains and pages per engine with new and lost markers and `min_support`.
- **Competitors:** mention, recommendation and SOV per entity per engine; gap (A14) with paired interval.
- **Recommendation:** A5, A6, and sentiment distribution (A13, four shares, never a score) with example spans.
- **Volatility:** flip rate, citation Jaccard (temporal, within-run), within-run disagreement; descriptive only.
- **Fan-out** (engines with fan-out only): queries by frequency, matched keywords with rank (F3, F5), "Add to keyword inbox".
- **Related keywords:** link type, organic rank, AIO status, volume.
- **Timeline:** version diffs with change kind, author and reason; panel membership; model and extractor changes.
- **Edit prompt:** live lint warnings (doc 11 section 4), change kind (wording, typo, context), reason required in a locked core panel, warning "This creates version 4. Charts will show a boundary." Metadata edits create no version.

Data: `GET .../prompts?filters&engines`, `GET .../prompts/{id}`, `.../prompts/{id}/metrics?engines&window`, `.../prompts/{id}/observations`, `.../observations/{obsId}/evidence`, `.../prompts/{id}/citations`, `.../prompts/{id}/competitors`, `.../prompts/{id}/fanout`, `.../prompts/{id}/timeline`, `POST .../prompts/{id}/versions`.

> As built (AI prompt tracking slice 1, 2026-11-12, plan `docs/superpowers/plans/2026-11-11-ai-prompts-c-web.md`): the page is Topics & Prompts at `[workspace]/[project]/ai/prompts` (ADR-DS-022) with two tabs, Topics (the default, with no `tab` in the link) and Prompts; Panels and Versions wait for slice 4. The window is the last 7, 28 (the default) or 90 days in the project's time zone, chosen in the top bar. Each enabled engine has two columns, Mentioned and Cited, as counts of valid answers ("4 of 8") from `GET {P}/ai/prompts-summary` (the rate columns and the metric switcher described at the end of this note were added after); intervals, recommendation, trends and the AI Overview column wait for later slices. The filter bar holds Topic, Country, Engine and Branded prompts. Country is on the Prompts tab only, since a topic's counts come from the API for all of its prompts; a country in the link stays there, unread, for the Prompts tab. A topic filter keeps the topic and every topic below it, on both tabs. Branded prompts stay out of the table and the counts until the Branded filter includes them (doc 16 rule 4). The Topics tab lists one row per topic, the highest Mention rate first. A topic counts the prompts given it and those given a topic below it in the vocabulary's tree, each prompt once, and it opens in place with all of those prompts under it, most mentioned first on the first engine shown; a prompt with two topics is a row under each, and prompts without a topic share a "No topic" row. An opened topic lists its eight most mentioned prompts and, when it holds more, a "Show all N prompts" row. The topic's name opens the topic drawer (`?inspect=topic:<term id>`, `itab=prompts` for the second tab; 440 px, the same inspector area as the prompt drawer, one drawer open at a time), and "Show all" opens it on Prompts. Overview has the three rates (Mentioned, Cited, Share of voice) as the equal-weight average over the engines shown, labeled "avg of N" with the engines that had a rate, the same three rates per engine with the answers behind them (a topic's Mentioned and Cited count answers from `pooled`, its Share of voice counts the answers that name a tracked brand), and the five most mentioned prompts; Prompts lists every prompt of the topic and the topics below it. A prompt opened from the drawer keeps the topic as its list (J and K step through the topic's prompts) and shows the topic as a badge that returns to the drawer on the tab it left. Competitors (the summary carries the tracked entity set, not a value per entity and topic), Related (keyword links), and the trend against competitors (history) wait for later slices. A project without an engine on links to Settings > Engines, and until the first answers arrive the page says when they come. Add prompts takes one prompt or a pasted list (one per line, up to 1,000) with a shared topic, language and country: repeats and prompts the project tracks are found in the browser, the lint names branded lines and lines too long for an engine, and the dialog says how many of the workspace's remaining prompts the add takes before it saves through `bulk-create`, then lists the lines it skipped or refused. A prompt opens in the right inspector (440 px) with its facts, Mentioned and Cited per engine, its answers in the window, Run now (`runs:trigger`) and Archive (`prompts:write`). Run now asks the prompt on the enabled engines that take its length and have a location in its country, through the standard queue, and says so in a toast; when the API refuses (an answer already on its way, the day's manual runs or the month's answers used up, the provider paused, an engine that cannot ask the prompt) the toast says why in words. Archive stops the asking, keeps the answers and shows an Undo toast. A prompt opened from a link after it was archived shows its facts and answers with an Archived badge and offers neither action. An answer opens in the inspector too, with "Back to the prompt": its text with the own brand and the competitors marked at their evidence spans (UTF-16 units, as the API sends them; each mark's accessible name says the brand, how it matched and how sure the match is), the brands it names, the sources with their role (own, competitor, third party), its status, the note that ads are left out, and for `raw:read` a "Download the raw answer" link, since the route answers with an attachment. The answer's markdown is shown as text, not rendered. A metric strip under the page header (task W1 of `docs/superpowers/plans/2026-11-12-ai-prompts-w2-web-parity.md`, ADR-DS-022 decision 12) follows the filters and the window on both tabs: a Prompts card (the prompts in view and the topics they span) and one card per engine shown, whose value is the engine's prompt weighted Mention rate with "Cited" and "Share of voice" ("SOV" under 1,280 px) on the line below and the counts behind each in its tooltip; a rate over fewer than 4 valid answers reads as its answers on a hatched ground in place of a percent, and a rate with no answer reads "n/a" with its reason. Both tables gain Mention rate and Citation rate columns (task W2a: the equal-weight average over the engines shown, "avg of N" or "1 engine" beside the percent, the answers behind it in the tooltip, the insufficient pill under 4 pooled valid answers) and sort on them, the Topics tab also on Prompts, Top engine (the engine with the highest mention rate, ties by engine order, its sort by the engine's name) and each engine's Mentioned and Cited, and the Prompts tab on every column; both open on Mention rate high to low with rows without a rate last and a tie by name (`sort` in the address, ids in `SORT_ID` of `prompt-model.ts`). The Prompts tab shows one column per engine for the metric a select in the table toolbar chooses (`metric`: Mention, Citation or Share of voice, as a percent with its count), and the Mentioned and Cited counts per engine wait in the column chooser; the Topics tab keeps them. The Topics tab is an indented tree of two levels (task W2b, which replaces the flat list described above): a topic below another is a row under its parent and not at the top level, a parent opens onto its topics (each with its own rolled up numbers, one level in, opening the drawer, plus a "Show all N prompts of" row for the parent's own prompts) while a topic without topics below opens onto its prompts as before, a topic below the second level has no row since its numbers are in its second level topic, and a note under the table says a parent row does not add up from the rows below it; the toolbar has one Expand all or Collapse all button (kept in memory, not in the address), a parent shows how many topics it holds, the footer counts the topics shown and the prompts in scope each once, and on the Prompts tab the topic is a badge with its path ("SEO / Technical SEO") in the cell's tooltip. `RowTree.level` is 1 or 2, so a topic under its parent cannot open onto its prompts and opens the topic drawer instead (the `shortcut:` comment in `topics-table.tsx`), and a topic filter that names a child without its parent shows the child at the top level.

> As built (Topics & Prompts compact header, 2026-11-12; amends ADR-DS-022 decisions 1 and 12 and the two earlier notes above on the tabs, the Country filter and the strip): the page header is one row, like Rankings, under a visually hidden `h1`. Its left side holds the metric strip as inline chips ("Prompts 65", "ChatGPT 28%", "Gemini 31%": the value of an engine chip is its Mention rate; the topics spanned, Cited, Share of voice and the counts are in the chip's tooltip, and a chip with a tooltip is a tab stop that opens it, a new `tip` support of `MetricStrip` `size="inline"`) and the Filter button, with the chips of the filters set wrapping beside it and no row when none is set. Its right side holds "Updated {time}" (the newest `last_observed_at` of the summary's prompts, hidden when none; shown while the header's container is at least 64rem wide, about a 1280 px window with the sidebar open, and in the More actions menu below that), the More actions menu with Copy link (Export CSV is not built: the Rankings export builds Keywords rows and is not shared), and the primary Add prompts (icon only below 640 px, its label still its name). The window and the Country are two controls of the top bar. The Country (`country`, one market of two capital letters, "All countries" by default; the options are the countries of the project's prompts, plus a country the link names; it shows the name from 1024 px and the code below) replaces the Country filter chip and applies to both tabs: the summary is asked with `filter[country_iso]`, so the strip, the Topics rows and the Prompts rows agree, and an address with a list of several countries reads as all countries. The window reads "28d" below 640 px. The dates of the window (the "Answers from Oct 16 to Nov 12, 2026" caption) are no longer a caption: they are in the tooltip of the Updated text and the description of the window select, and in the More actions menu. Topics and Prompts are a segmented control (a radio group, not a tab list) at the right end of each table's toolbar (the `toolbarEnd` slot of `DataTable`, before the density and column icons, as By group and All keywords on Rankings; the search stays at the left), `tab` in the address as before, with a history entry per change and the focus kept on the switch when the table is replaced. The Topics tab draws its rows as the By group view of Rankings does, with the table's own heights, type and colors: a parent is its name in the text color with a muted count after it ("3 topics", or "10 prompts" for a topic with none below it, as "12 keywords" there), and the topics and prompts under it are plain text in child rows, a click on the row opening a topic. Not seen in a browser at the time of writing.

> As built (Topics & Prompts selection, bulk actions and row menus, task W5 of `docs/superpowers/plans/2026-11-12-ai-prompts-w2-web-parity.md`; amends the note above where it says Export CSV is not built): both tabs have a checkbox column and the Rankings bulk bar, and what is chosen is a set of prompt ids kept in memory (`selection-model.ts`), so a topic's box chooses the prompts it holds (a parent's include those of its topics, a prompt under two topics counts once), the bar reads "N topics selected, M prompts" there, and the choice is dropped when the project, the tab, the topic or country filter or the Branded filter changes. The bar and the "More" row menus offer, by permission, Run now (`runs:trigger`; one request per prompt, stopping at the first `manual_run_limit`, `quota_exceeded` or `provider_paused` with one summary toast, a confirm for more than one prompt that names the 20 manual runs a day above five), Archive (`prompts:write`; at once with one Undo for all, a confirm above 100) and a client side Export CSV through `lib/csv/csv-write.ts`, shared with the Rankings export; a prompt row also has Open and Copy prompt, a topic row Open, Show in Prompts (the topic as the topic filter, the other filters kept) and Add prompt (Add prompts with that topic chosen). The loops for Run now and Archive, the 20 a day cap text and the missing "Select all N matching" (the list holds every matching prompt) are shortcuts that the backend's bulk routes (B7) replace; right click on a row is not offered, as on Keywords.

> As built (Topics & Prompts bulk routes and Trend column, tasks W10 and W11 of `docs/superpowers/plans/2026-11-12-ai-prompts-w2-web-parity.md`; replaces the loops and the 20 a day cap text named in the note above): bulk Run now is one `POST {P}/ai/runs` for up to 150 prompts, which the API makes one manual run of the day's 20, on the engines that are on, named in the request because the answer does not say which engines it asked (more prompts are sent as requests of 150, the confirm says how many runs that is and, for half an hour of the same UTC day after a run of the project has answered, how many of the 20 are used, and one prompt keeps its own run-now route), and one toast says how many prompts and engines started, about what it costs and, in words, which prompt and engine pairs the API left out and why, while each refusal (a paused provider, the day's limit, the month's answers, nothing to run, an answer already on its way, prompts that are archived or gone, an engine that is not on, a missing price) has its own sentence; Archive is one `bulk-archive` request, and its Undo brings back the prompts it found only when every one of them was changed. Both tables gain a Trend column (after Top engine on Topics, after Citation rate on Prompts, from 1280 px, not sortable): a sparkline of the weekly mention rate over the engines shown, for each week of the window (5 for 28 days, 14 for 90), from the one summary read that now asks `include=series`, where a week no engine has a rate in is a gap and not 0, the cell is blank while the series is not there, and the cell's accessible name lists the rate of each week and its tooltip the first and last week with a rate and, only from two full weeks with at least 4 valid answers, which way it went. The line is always the reference gray and drawn on a span of at least 20 points, so a move of a point or two stays flat. That read is 479 KB instead of 178 KB for 28 days and 1.03 MB instead of 188 KB for 90 days on the Eventus mock data before compression, so the API's gzip (B0) should be on before the real backend serves it, and the topic drawer's trend chart and the hollow points of weeks under 4 answers are not built. The topic column of the Topics tab is 320 px wide (260 px at least) and its muted count gives way before the name does, while the row menu column still scrolls out of sight at 1280 px, since `DataTable` pins only the selection and identity columns, on the left.

> As built (Topics & Prompts prompt inspector tabs, task W4 of `docs/superpowers/plans/2026-11-12-ai-prompts-w2-web-parity.md`; replaces the single scroll of the prompt inspector in the notes above): above its tabs the inspector shows a strip with each enabled engine's Mention rate and its valid answers, and one Citation rate that averages the engines which show a rate; the tabs are Latest, History, Competitors and Stats (`?itab=`, Latest left out of the address), and Citations waits for its routes. Latest reads the newest valid answer of each engine over the last 90 days whatever the window of the page (one row of `GET ai/observations`, then `GET ai/observations/{id}`) and shows its first 280 characters marked at the brands it names, whether it names and cites the brand with the order of the mention (never a rank or a recommendation), its first three sources and a button to the answer viewer; the prompt's facts follow the cards. History draws the Mention rate of each engine as points over the trailing 4 weeks of the summary's `series` (summed per week, hollow under 4 valid answers, a gap with none, a 95% Wilson band from 4 up), with the same numbers and intervals in the chart frame's Table view, the latest 10 answers, and the events the page can tell (added, an engine reports another model). Competitors counts `facts.competitor_mentions` over the prompt's answers (the latest 200 at most, which it says) for one engine or all, and Stats gives each engine's Mention and Citation estimate, Wilson interval (`ConfidenceIndicator`) and sample, or "Too few answers for a reliable rate"; the History points pool 4 weeks because a prompt is asked twice a week and one week never holds the 4 answers an interval needs.

> As built (AI visibility web scaffold, WP-02, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-02-web-scaffold.md`): the page has five extension seams in `features/prompts/seams/`, so later packages add entries from their own files instead of editing `prompts-screen.tsx`, `prompt-inspector.tsx` or `topic-inspector.tsx`. `inspector-tabs.ts` and `topic-tabs.ts` hold tab entries (id, label, optional `after` and `available`, `render`); `actions.ts` holds action entries for the four surfaces (prompt row, topic row, bulk bar, inspector More), each with its permission, absent and not disabled for a role that lacks it; `columns.ts` holds column entries placed after a named column; `toolbar.ts` holds the header's More items and controls. The built-in tabs, actions and columns are still built where they were, and each screen renders the merged list through the seam's function (`promptTabs`, `topicTabs`, `withActionEntries`, `withColumnEntries`, `promptsToolbarItems`), so nothing changed visibly. Each seam file has a commented import line and a commented slot per later package under a `// WP-NN slug` line that never changes, so two packages never edit adjacent lines. `?itab=` is resolved by `chosenTab` against the tabs actually shown (an unknown value opens the first tab), which replaced `PROMPT_TABS`, `parsePromptTab`, `TOPIC_TABS` and `parseTopicTab`; `TOPIC_TAB` names the two built-in topic tab ids. The shared code left the feature: `rate-model.ts` (with `validAnswers`, `hasRate`, `acrossEngines`) and `strip-model.ts` to `lib/rates/`, `InsufficientPill` to `components/app/metric/insufficient-pill.tsx` (copy in `common.insufficient`), the XLSX writer and its colors to `lib/export/` (the CSV writer was already in `lib/csv`), and `FileDropzone` to `components/app/forms/file-dropzone.tsx` (copy in `common.fileDropzone`). One message namespace per package and one empty mock handler module per package (`mocks/handlers/<slug>.ts`, registered in `index.ts` under a `// WP-NN slug` line, in mode `all`) exist, and `@dnd-kit/core`, `@dnd-kit/sortable` and `@dnd-kit/utilities` are dependencies for the layout grid. The AI schedule mocks now say twice a week as two weekly schedules. The screen key `inspector.topic` (D-16) is not registered yet: `lib/layouts` belongs to WP-15, and WP-20 adds the key with its cards.

> As built (AI visibility WP-30, 2026-11-14; the shared parts and the Updated link are in section 4.8): Topics & Prompts shows what the collection is doing, above the table and below the header, through `AiCollectionStatus` (one added line in `prompts-screen.tsx`, since the toolbar seam has no slot for a banner). Progress: while an AI run of the project is planned or running, a compact `CollectionProgress` reads "Collecting answers: 412 of 1,000 tasks, 3 failed" (tasks that ended, the failed ones included, over the tasks planned, never more than planned; "Collecting answers: preparing the tasks" while the run has planned none) with a "View run" link to the run in Runs. The run is read every 10 seconds only while one is open; one started from the page invalidates the project's runs, which is how the next one is noticed. When an open run ends, the component says "Collection finished" once through the announcer, reads the project's runs again (the sidebar line and the notice follow) and calls `onFinished`, which the page wires to the prompts summary refetch so the new answers appear. A page that opens on an already finished run says nothing. Degraded notice: the newest finished AI run (`completed` or `completed_with_errors`) decides, an older bad run does not, and each engine is judged alone: it is degraded when its valid share is below 90 percent (exactly 90 is not) and the run planned at least 10 tasks on it, so one failed answer of a single-prompt Run now never raises it. There is one warning `Banner` (region placement, not a live region, since it is present when the page is read) per degraded engine, for example "Gemini: 132 of 150 answers valid, 88%. Below 90%, so this engine is degraded in the latest run." with "View run for Gemini". The percent comes from `formatCoverageRate`: a whole percent, except that a rate below 0.9 that would round to 90% is floored to one decimal (0.8996 reads "89.9%"), so the notice never prints the line itself beside "Below 90%". The notice and the run inspector use the same function, so they cannot disagree. A member without `data:read` reads nothing and sees nothing. When the read of the newest finished run, or of its coverage, fails, the page shows no banner but a quiet `type-meta` line "Answer coverage of the latest run did not load." with a Retry button, because a failed read must not look like a healthy run.

### 5.7 Panels management

Routes `panels` and `panels/[panelId]`. Permissions: `data:read`; `prompts:write` for discovery, custom and experiment membership; `panels:core:modify` for core. Phase 6 (panels, membership, lock), Phase 9 (promotion criteria use metrics; sizing with measured flip rates, doc 19 `panels/{panel_id}/sizing`).

```
+----------------------------------------------------------------------------+
| Core panel  [Locked]  412 prompts · weekly · 3 engines                     |
| Changed in last 90 days: 6.1% (warning at 10%)                             |
|----------------------------------------------------------------------------|
| Membership history (timeline of adds and removals, reasons, actors)         |
|----------------------------------------------------------------------------|
| Sizing guidance                                                            |
| Measured flip rate: ChatGPT 22% · Gemini 18% · AI Mode 25%                 |
| With 412 prompts this panel can detect a weekly change of about 7 points   |
| (ChatGPT, alpha 0.05, power 0.8).  Try size: [ 600 ] -> about 6 points     |
|----------------------------------------------------------------------------|
| Promotion candidates from Discovery (criteria met: 23)   [Promote selected] |
+----------------------------------------------------------------------------+
```

- **Core lock:** lock state with who can change it. Unlocking needs `panels:core:modify` and a reason (doc 19 `PATCH {P}/panels/{panel_id}`); normal changes go through reasoned add and remove actions.
- **Membership history:** list and timeline with `valid_from`, `valid_to`, actor, reason; filters for adds and removals; the 10% warning banner when exceeded.
- **Promotion flow:** candidates table shows each criterion as a check column ([11-ai-prompt-system.md](11-ai-prompt-system.md) section 3.1): observations per engine (at least 3), tracked-entity mention share (at least 30%), not branded, near-duplicate similarity (under 0.8, with the nearest core prompt on hover). Promote opens a dialog: selected prompts, required reason, "Takes effect from the next cycle", resulting change percentage. Confirm requires `panels:core:modify`.
- **Sizing guidance:** calculator implementing the doc 17 section 7.2 formula client-side (a published formula, no data computation), fed with the API's measured flip rate per engine. Recommended ranges from doc 11 section 3.2 shown as reference text.
- Other panel types: discovery (free membership edits, cadence), experiment (frozen during experiment, Phase 15), custom.

### 5.8 SEO + AI Matrix

Route `matrix`. Permission `data:read`. Phase 10a (keyword mode), Phase 10b (cluster mode).

```
+----------------------------------------------------------------------------------+
| Matrix  Mode: (o) Keywords ( ) Clusters   AI axis: [Mention rate v]              |
| Engines: ChatGPT, Gemini, AI Overview (equal-weight)  Thresholds [Edit]          |
| Definition: AI presence = equal-weight mean of own mention rate on 3 engines;    |
| SEO strong = rank <= 10, weak = > 20 or not in top 20; AI strong >= 50%, weak <= 10%|
|----------------------------------------------------------------------------------|
|                 AI weak                      AI strong                            |
| SEO strong  [ 84 kw · 96K vol ]         [ 41 kw · 58K vol ]                      |
|             GEO opportunity             Visible in both                          |
| SEO weak    [ 212 kw · 71K vol ]        [ 9 kw · 7K vol ]                        |
|             Low visibility              AI without rankings                      |
| Near threshold: 133 · Insufficient AI data: 57 · Not tracked in location: 12     |
|----------------------------------------------------------------------------------|
| Scatter: x = rank bucket (jittered), y = AI presence, size = volume              |
|----------------------------------------------------------------------------------|
| Table: keyword-level channel row (all columns from doc 15 section 3)             |
+----------------------------------------------------------------------------------+
```

> Superseded by design system: quadrant labels are descriptive, "SEO strong, AI weak" (was "GEO opportunity"), "Strong in both" (was "Visible in both"), "Weak in both" (was "Low visibility") and "AI strong, SEO weak" (was "AI without rankings"), and the scatter's x axis is organic rank on a log scale with better to the right plus a "Not ranking" strip at the left edge, not jittered rank buckets. See [15-data-visualization.md](design-system/15-data-visualization.md) §8.

- **Thresholds control:** popover with the four thresholds and engine selection; defaults marked; changing them updates the URL and the printed definition line. The definition line is always visible and included in exports and screenshots.
- **AI axis metric:** mention, citation or recommendation rate.
- **2x2 grid:** counts and volume represented; quadrant labels from doc 15 section 4.1 with "Typical next step (hypothesis)" in a tooltip. Clicking a quadrant filters the table and scatter.
- **Near threshold, insufficient, not tracked in this location** are separate lists, not forced into quadrants.
- **Scatter:** ECharts scatter with `large` mode; point tooltip shows keyword, rank, per-engine rates with n. Brushing selects points into the table.
- **Table:** keyword-level channel row with every column of doc 15 section 3, each AI rate cell with n; "other device" marker when the link resolved to another device; GSC columns labeled.
- **Cluster mode:** rows are topic or cluster terms; SEO axis is volume-weighted visibility (strong at least 30%, weak at most 5%), AI axis is prompt-weighted mention rate over all prompts with the term.
- **Drill-down:** row opens keyword quick view; from there to prompt detail or diagnostics.
- Analyses from doc 15 section 5 are available as preset saved views on this screen (for example "Rank 1 to 3 without AIO citation", "Cited despite weak rankings").

Data: `GET .../matrix?mode&engines&aiMetric&thresholds&window&loc&dev`.

### 5.9 Citation Intelligence

Route `citations/[tab]`. Permission `data:read`. Phase 9 (domains and pages basic), Phase 13 (categories, publishers, opportunities, overrides).

Tabs:

| Tab | Content |
|---|---|
| Domains | C1 source share, C2 citation units, observations, prompts, trend vs previous window, category, role; per engine (engine selector); "All engines" shows per-engine columns side by side |
| Pages | Same at URL grain with escaped title, first seen, last seen |
| Categories | C4 category distribution per engine as 100% bars; C3 diversity (distinct domains, effective number of sources) |
| New and lost | C5 and C6 with `min_support` control (default 2) and the "lost after 2 windows" rule explained |
| Publisher opportunities | Doc 14 section 7 list: domain, reach, opportunity share, competitors mentioned, sample observations, cited page titles, category. Header copy: "Sources frequently cited in answers that mention competitors but not you." No causal claim |
| Retrieved, not cited | ChatGPT only (C8): domains and own pages retrieved but not cited; own pages highlighted as near misses |

> Superseded by design system: Citations has 3 tabs (Domains, Pages, New and lost) with "Retrieved, not cited (ChatGPT)" as a scope chip on Pages, and Categories and Publisher opportunities live under AI Visibility > Sources. See [24-page-templates.md](design-system/24-page-templates.md) §9.7 and [11-navigation.md](design-system/11-navigation.md) §1.1.

Controls: engine selector, topic, window, `min_support`, "Include unresolved redirects" (off), "Include engine-internal links" (off). Category override (`entities:write` scope proposed, see section 11) on a domain row opens a dialog to set the workspace category.

> As built (WP-22, 2026-11-14): the two toggles are filter fields ("Unresolved redirects" and "Engine links", off by default, keys `redirects` and `internal`) that every aggregate read sends only when on and the citations list never sends; the country is a top bar scope control (`country`, shared `CountryScopeControl`); the New and lost tab is `tab=new-lost` with `kind`; the domain and source inspectors open from the table (`inspect=domain:<registrable>`, `inspect=source:<url_id>`). Details in [design-system/24-page-templates.md](design-system/24-page-templates.md) section 9.7 and [design-system/23-application-patterns.md](design-system/23-application-patterns.md) section 4.2. The category override is not built.

Data: `GET .../citations/domains`, `/pages`, `/categories`, `/changes`, `/opportunities`, `/retrieved-not-cited`.

### 5.10 Competitor Intelligence

Route `competitors`. Permission `data:read`; `entities:write` to track candidates. Phase 5 (SEO side), Phase 9 (AI side), Phase 10b (cross-channel overlap), Phase 13 (source overlap).

```
+---------------------------------------------------------------------------------+
| Competitor  [HubSpot v]   vs  Acme (own)                                         |
|---------------------------------------------------------------------------------|
| SEO                                   | AI (per engine, core panel, non-branded) |
| SOV 24% vs 18%                        | SOV  ChatGPT 33 vs 27 · Gemini 35 vs 24  |
| Visibility 40% vs 31%                 | Recommendation 22% vs 18% (ChatGPT)      |
| Avg rank 6.2 (540 ranked) vs 9.1 (612)| Citation share 11% vs 9%                 |
| Keyword gap: they lead 188, we lead   | Gap vs own (A14) with paired interval    |
| 143, only they rank 61, only we 40    |                                          |
|---------------------------------------------------------------------------------|
| Beats us in both channels: 37 keywords (table)                                  |
| Source overlap (Jaccard 0.42) and top sources co-occurring with their mentions  |
|---------------------------------------------------------------------------------|
| Candidates to track                                                              |
| AI-mentioned brands not tracked: Pipedrive (48 prompts, ChatGPT, Gemini) [Track] |
| SEO domains in top 10 for 38% of keywords: zoho.com [Track]                      |
+---------------------------------------------------------------------------------+
```

"Track" opens the entity editor prefilled with display name, aliases and linked domains, and warns: "Adding a competitor changes SOV for all entities from today; a boundary will appear on SOV charts. SEO history is backfilled from stored snapshots."

> Superseded by design system: "Track" opens the 560 px Add competitor dialog (name, domains, colour slot preview, SOV effect note) prefilled from the candidate, not the full entity editor. See [16-drawers-dialogs-popovers.md](design-system/16-drawers-dialogs-popovers.md) §1.1.

Data: `GET .../competitors`, `.../competitors/{entityId}`, `.../competitors/candidates`.

### 5.11 Topic Explorer

> Superseded by design system: there is no separate Topics destination. Topics are listed on the Topics tab of "Topics & Prompts" ([ADR-DS-022](design-system/adr/ADR-DS-022-topics-and-prompts.md)). Its SEO visibility and Top 10 columns are columns of that tab. Term editing and influencing pages have no home yet: see the consequences in that ADR.

Route `topics`. Permission `data:read`; `taxonomy:write` to edit terms. Phase 2 (taxonomy tree), Phase 10b (metrics), Phase 13 (influencing pages).

Tree table (TanStack Table expanding rows, keyboard arrow left and right to collapse and expand):

| Column | Content |
|---|---|
| Term | Topic path, vocabulary chip |
| Keywords, prompts | Counts (subtree-aware) |
| SEO visibility | Volume-weighted, with keyword count |
| Top 10 | Count of checked keywords |
| Mention rate per engine | `RateCell` with n and prompts |
| Citation rate per engine | |
| AI SOV leader | Entity with highest SOV, per engine |
| Pages repeatedly influencing | Count (doc 14 section 6 rule), link |

A permanent note: "A keyword or prompt in two topics counts in both. Rows do not sum to parents or to the project total." Selecting a node opens a side panel with trends (small multiples), matrix counts for the cluster, and the influencing pages list.

Data: `GET .../topics/tree?engines&window`, `GET .../topics/{termId}`.

### 5.12 Keyword Discovery inbox

Route `discovery/keywords`. Permissions: `data:read`; `keywords:write` to triage and promote. Phase 11.

Table columns: text, source chips (labs ideas, PAA, related searches, autocomplete, GSC, competitor ranked, domain intersection, fan-out, manual) with source details on hover, search volume (Estimate), KD, CPC, intent, modeled AI demand (labeled, Estimate), GSC impressions (28 days), competitor best rank, opportunity score with a popover showing each factor ([08-seo-keyword-system.md](08-seo-keyword-system.md) section 5.2) and the note "Sorting aid, not a KPI", data as of date, status.

Tabs: New, Accepted, Snoozed, Rejected. Bulk actions: accept, reject (never suggest again), snooze 30 days, assign group, tags, topic, intent, priority, and **Promote to tracked**. The promote dialog sets location, device (both creates two), depth profile and group, and shows quota impact and the daily cost estimate before confirm. "Create prompts" hands selected keywords to the prompt generator (5.13).

> Superseded by design system: the status views (New, Accepted, Snoozed, Rejected) are a `SegmentedControl` in the table toolbar, and the page tabs under Discover are Keywords, Prompts and Opportunities. See [24-page-templates.md](design-system/24-page-templates.md) §9.11.

Optimistic updates move rows between tabs immediately; failures return them with a toast.

Data: `GET .../keyword-candidates?status&filters`, `PATCH .../keyword-candidates` (bulk), `POST .../keyword-candidates/promote`.

### 5.13 Prompt Discovery inbox

Route `discovery/prompts`. Permissions: `data:read` to view; `prompts:write` to triage; adding to core needs `panels:core:modify`. Phase 11 (Phase 12 for GSC and Bing sources, Phase 13 for LLM Mentions questions).

Columns: text (editable inline before accept), source chip (keyword template, LLM variant, GSC query, Bing grounding phrase, PAA, autocomplete, fan-out, customer FAQ upload), source reference link, near-duplicate indicator (opens a diff against the existing prompt), suggested terms and intent, linked keywords, modeled AI demand of the seed keyword (labeled, only for keyword-derived candidates), GSC impressions.

Honesty rules in the UI: generated candidates show "Generated phrasing, not an observed user prompt"; Bing grounding phrases show "Bing grounding phrase, not a user prompt"; no volume column.

Actions: accept, reject, snooze, edit text, assign terms and intent, **add to discovery panel** (default), add to core (admin, reason required), link keywords. A "Generate from keywords" panel takes selected tracked keywords, picks template sets and optionally LLM variants (shows budget left for generation), and previews candidates before they land in the inbox. The customer FAQ upload shows a warning to remove personal data and the 30-day file retention.

Data: `GET .../prompt-candidates`, `PATCH .../prompt-candidates`, `POST .../prompt-candidates/generate`, `POST .../prompt-candidates/{id}/accept`.

### 5.14 Diagnostics panels

Routes `diagnostics/keywords/[tkId]` and `diagnostics/prompts/[promptId]`, also opened as a wide drawer from Keyword Detail and Prompt Detail. Permission `data:read`. Phase 15 (not in MVP, doc 29).

> Superseded by design system: diagnostics are a Diagnostics tab inside keyword and prompt detail, not separate routes, navigation entries or a wide drawer. See [11-navigation.md](design-system/11-navigation.md) §1.1 and [24-page-templates.md](design-system/24-page-templates.md) §9.4.

```
+-------------------------------------------------------------------------------+
| Why am I losing "crm pricing"?                    Window: last 30 days        |
|-------------------------------------------------------------------------------|
| EVIDENCE                                                                      |
| E1 Rank history (depth band, events, boundaries)                              |
| E2 Ranking URL: /pricing -> /blog/crm on 09-12; target is /pricing            |
| E3 Competitors above us now vs 30 days ago (table)                            |
| E4 SERP composition: AI Overview appeared on 09-10; absolute rank 4 -> 9      |
| E5 AIO: present in 18 of 20 checks; own cited in 2; cited instead: g2.com ... |
| E6 Cannibalization: likely (evidence table)                                   |
| E7 GSC (Google-reported): impressions -12%, clicks -30%                       |
| E8 Linked prompts: ChatGPT mention rate change within normal variation        |
| E9 Search volume trend: stable (Estimate)                                     |
|- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -|
| HYPOTHESES (rule-generated, not conclusions)                                  |
| H1 A different page now ranks; check intent match of the new URL   [E2]       |
| H2 Traffic may be affected by SERP layout change, not rank loss    [E4]       |
+-------------------------------------------------------------------------------+
```

- Evidence sections are numbered in the fixed order of [15-seo-ai-correlation.md](15-seo-ai-correlation.md) sections 7 and 8; empty evidence sections say "No change" rather than disappearing, so the absence is visible.
- Hypotheses sit in a visually separate container (dashed border, "Hypothesis" badge on each), each linking to the evidence card that triggered it. There is no summary sentence and no causal wording.
- When the prompt diagnostic finds no detectable change, the top card reads "The drop is within normal variation for this prompt" with the interval.
- Prompt diagnostics include the side-by-side answer comparison (4.9 compare mode), lost own-cited sources, retrieved-not-cited own pages, fan-out queries where we rank poorly, and model changes.

Data: `GET .../diagnostics/keywords/{tk}?window`, `GET .../diagnostics/prompts/{id}?window&engines`.

### 5.15 First-party data

Route `first-party/[source]` with sources `gsc`, `bing`, `ga4`, `cloudflare`, `imports`. Permissions: `data:read` to view; `integrations:manage` to connect or disconnect (owner, admin); file import upload needs `imports:write` (doc 24 section 3.2). Phase 11 (GSC basic), Phase 12 (all).

Each source has a header with connection status (connected, `reauth_required`, revoked), property, last sync, coverage (days with data over days in window) and a "Sync paused since <date>" banner when re-auth is needed. Nothing here is combined with synthetic observations.

| Source | Content |
|---|---|
| GSC | Clicks, impressions, CTR, GSC average position (low-data rule) by date, query, page, country, device; provisional days marked; hidden query share explained; query matching with "Add to keyword inbox" for unmatched. Per-URL health and comparison for watched pages lives under Pages, Performance ([32-page-performance.md](32-page-performance.md)) |
| GSC generative AI (import) | Imported impressions by date and breakdowns, each view naming its file and filter; "Impressions only; already inside Web totals"; Discover zeros as "0 or not reported" |
| Bing | API traffic, query and page stats; AI Performance imports badged "Sampled by Bing", citation share as imported; never compared with GSC |
| GA4 all traffic | Visits, engaged visits, key events and revenue of every channel by day, channel, source and landing page; the current day marked "so far" and left out of every total and comparison; "In the currency of your Google Analytics property" |
| GA4 AI referrals | Sessions and key events, Google's AI Assistant channel and our classifier side by side, never summed; "Excludes Google AI Overviews and AI Mode; lower bound" |
| Cloudflare crawls | AI crawler requests by bot class, status, path; "Crawls are not citations" |
| Imports | Provenance per file: name, SHA-256 prefix, uploader, time, report kind, declared filters and filter source, date range, status (`needs_mapping`, `imported`, `superseded`, `failed`), row counts, 1,000-row truncation flag, original file download |

**Import wizard:** upload, declare report kind, property, date range and active filters, 20-row preview, validation, confirm. Duplicates report "Already imported on <date>"; a superseding import names the one it replaces. **Connect flows** are top-level navigations to the API host's OAuth start, returning to a property picker and backfill progress.

### 5.16 Costs

Route `[workspace]/costs`, project filter optional. Permissions: `costs:read` to view; `budgets:manage` to edit budgets. Phase 4 (spend, budget status, unit costs, forecast), Phase 9 (AI workloads), later forecast refinement.

```
+--------------------------------------------------------------------------------+
| Costs · September 2026 (workspace timezone Europe/Berlin; provider days UTC)   |
| Month to date USD 1,284.10 of 2,000.00 budget (64%) · soft limit 80%           |
| Forecast month end USD 1,910 (Estimate: month-to-date + planned runs)          |
|--------------------------------------------------------------------------------|
| Spend by day, stacked by workload | By provider | By project                   |
|--------------------------------------------------------------------------------|
| Unit costs: SERP check depth 20 USD 0.0012 · AI observation ChatGPT USD 0.0x   |
|--------------------------------------------------------------------------------|
| Budgets (workspace, per project, per workload) with status and action on hard  |
| Budget-blocked runs: 1 (ai_prompt, estimate USD 84.20, blocked by Project X)   |
| Reconciliation: provider spend vs our events, last run 00:45 UTC, diff 0.3%    |
+--------------------------------------------------------------------------------+
```

Data: `GET /api/v1/workspaces/{ws}/costs?period&project&groupBy`, `GET .../costs/unit`, `GET .../costs/forecast`, `GET/PUT .../budgets`, `GET .../costs/reconciliation`. Forecast is labeled Estimate and names its method. Actual cost always comes from provider-reported cost events; estimates from the price book are labeled as such.

> As built (keywords UI, step 5 part 1, 2026-10-05): Costs is `/{workspace}/costs` and needs `costs:read` (every role but viewer; a member without it sees a no-access state with "Back to Overview"). The scope is a month (UTC days; this month and the 11 before, URL key `month`), with the filters Project, Workload and Provider (`project`, `workload`, `provider`) applied to every cost query. The summary strip shows the month to date and the workspace budget with a read-only meter (`GET budgets/status`) and, when there are any, the runs blocked by a budget. Below it, spend by day is a stacked bar chart by workload, in fixed workload colors, with its table view, and a by-workload table beside it; the cost sources line (provider reported, from tokens, price book estimate) comes from `meta.cost_sources`. The tabs are By provider, By project, Unit costs (the price book, each figure labelled an estimate) and Budgets (read-only: budget editing and Settings > Budgets and usage come with the budgets API). Not built because their routes are not: the month-end forecast and projection, unit costs per SERP check or prompt, and the reconciliation panel. Costs are up to an hour behind, and the page says so.

> Moved (2026-10-06): Costs is `/{workspace}/{project}/costs`, inside the project shell, so the sidebar stays on screen: it is a sidebar item (`costs:read`, third section, after Integrations) and Settings > Workspace settings links to it in the open project. The data is still the workspace's whole spend, so the Project filter starts empty and the project in the route is no filter, and the header meta names the scope: "All projects in {workspace}, {month}." while the filter is empty, "{project}, {month}." once it holds a project. `/{workspace}/costs` redirects on the server to the same page of the first project the member can open, keeping the query string (the month, the tab and the filters); only a member who can open no project stays on it, in the workspace shell. A member without `costs:read` gets the no-access state inside the project shell, and the sidebar has no Costs item for them; its "Back to Overview" goes to the project's root, which opens the first destination the role can open. Choosing another project in the switcher keeps the month, the tab and the filters (`carriesQuery` in the navigation registry), minus the open inspector (`inspect`, `itab`), which belongs to one project; Rankings opens without a query.

> As built (AI visibility WP-30, 2026-11-14): the Unit costs tab gains "Cost per AI answer" above the price book, from `GET {W}/costs/unit-costs` for the month and the Project filter of the page (the other filters do not apply to it). `AiUnitCosts` takes `{ scope, projectName, engineProjectId, prices }` (the price book the tab already reads). It is a `PlainTable` with one row per project and engine, in the fixed engine order: Project (only when no project filter is set), Engine, Cost per answer, Answers counted (the count behind the average, from `ai_answers_by_engine`) and Provider price (the standard queue price of one task on the engine, from the price book; empty when the book holds none). Money is shown from the API's six-place string through `money()` and `formatUnitPrice`, never through a float. An engine with no costed answer shows "n/a" with "No answers with a cost this month" beside it, never $0.00; when no row has a figure the table shows one empty sentence ("No AI answers with a cost in November 2026. A figure appears once an AI run has collected answers.") instead of a wall of n/a. A note says the figures are averages of what the provider reported and that an answer with no reported cost is not counted. States: a skeleton table while loading, an error with Retry that leaves the price book alone, and, on a failed refresh with rows already shown, the last rows with a "could not be refreshed" line and Retry; a refetch keeps the rows and draws the static top bar. The engine names need `data:read`, which billing lacks, so that role sees the engine codes. The Budgets tab stays read only and links to the new page with "Manage budgets" for members with `budgets:manage`.

### 5.17 Alerts

Routes `alerts/rules`, `alerts/rules/[id]`, `alerts/events`, `alerts/digests`. Permissions: `data:read` to view events; `alerts:write` (doc 24 section 3.2) for rule editing and acknowledging events. Phase 5 (SEO rules), Phase 9 (AI rules), Phase 13 (source rules).

> Superseded by design system: Alerts has no sidebar entry; events are reached from the notification bell and open in the inspector, and rules are managed under Settings > Alert rules. See [11-navigation.md](design-system/11-navigation.md) §1.1 and [23-application-patterns.md](design-system/23-application-patterns.md) §4.3.

**Rules builder:**

```
+---------------------------------------------------------------------------+
| New alert rule                                                            |
| Type: [rank_drop v]   Positions: [5]   From top N: [10] (optional)         |
| Scope: Groups [Product/CRM]  Tags []  Priority <= [2]  Device [any]       |
|        Location [US]  Keywords [all in scope: 312]                         |
| Delivery: [x] In-app  [x] Email (daily digest)  [ ] Slack webhook [v]      |
| Mode: ( ) Immediate (critical only)  ( ) Hourly digest  (o) Daily digest   |
| Preview: this rule matched 23 events in the last 30 days                   |
|                                                   [Cancel] [Save rule]     |
+---------------------------------------------------------------------------+
```

Rule types come from the SEO catalog ([08-seo-keyword-system.md](08-seo-keyword-system.md) section 12.1) and the AI catalog ([11-ai-prompt-system.md](11-ai-prompt-system.md) section 10), grouped by channel. Parameters render from the rule type's Zod schema. AI rules that depend on detectability say so ("Fires only when the 95% interval excludes zero"). The preview count requires an API backtest endpoint (proposed).

**Events feed:** grouped by rule and date, sorted by priority and volume, with anomaly-hold notices, flapping mutes ("Muted for 7 days after 3 firings"), links to filtered views. **Digests:** archive of sent digests rendered as they were sent (text, escaped).

Data: `GET/POST/PATCH .../alert-rules`, `GET .../alert-events`, `GET .../digests`, `POST .../alert-rules/preview`.

### 5.18 Operations and admin

Route `[workspace]/ops/*`. Permissions: owner and admin for everything; roles with `runs:trigger` see runs they triggered. Phase 4 (runs, tasks, dead letters, provider balance, schedules), Phase 7 (AI runs), Phase 12 (first-party syncs).

| View | Content |
|---|---|
| Runs | Workload, trigger (schedule, manual, backfill, retry), status (planned, running, completed, completed_with_errors, failed, cancelled, budget_blocked), window, tasks by status bar, estimate vs actual cost, started and finished times |
| Run detail | Virtualized task table: subject, status, attempts, error kind, last error, provider task id, cost; filters by status and error kind |
| Dead letters | Tasks in `dead` with error, attempts and raw error body (escaped); "Requeue" (`tasks:requeue`, `POST /api/v1/workspaces/{workspace_id}/tasks/{task_id}/requeue`), bulk requeue with confirm (`POST /api/v1/workspaces/{workspace_id}/tasks/requeue`) |
| Providers | Per provider: status (active, paused with a reason such as auth, payment or account limit, degraded), balance and days of runway at trailing spend, limiter state, last `tasks_ready` poll and outstanding tasks (readiness is polling only), last error |
| Schedules | Workload, selector, cadence, window, `next_run_at`, last run, `failed_schedule` flag |
| Freshness | Stale keyword and prompt ratios per project, overdue runs |

Platform-level panels (provider account balance for the platform key) appear only for installation operators; see section 11.

> As built (keywords UI, step 5 part 1, 2026-10-05): only Runs exists, at `/{workspace}/ops/runs`, and Settings > Workspace settings links to it as "Operations". The backend builds no workspace-wide runs list in part 1, so Runs is per project, on `GET {P}/runs`: a project picker (the member's projects, URL key `project` holding the slug) sits above the table, with the month scope (`month`) and the filters Workload, Status and Trigger (`workload`, `status`, `trigger`). It needs `data:read`, which every role but billing holds, so the page is not limited to owners and admins; a billing member gets the no-access state. The table lists a month's runs (the newest 2,000 of it, with a notice past that) with workload, status, start, duration (start to finish, as its two largest units such as "3 min 12 s"; "n/a" while the run is open), trigger, tasks done and failed, actual and estimated cost and the window; the header says how many of the day's 20 manual runs the project has used. A run opens in the inspector with its summary and tasks by status, and an open run is read again every 10 seconds. Cancel is offered on planned and running runs to a member with `schedules:write`, or with `runs:trigger` on the manual runs they started, after a confirmation. Not built, since the tasks API is not: the run's task table (run detail), dead letters, providers, freshness and the workspace-wide list. The Schedules view of this table is Settings > Schedules (5.19), and a schedule's last run links to Runs of the project.

> Moved (2026-10-06): Runs is `/{workspace}/{project}/ops/runs`, inside the project shell, and a sidebar item (`data:read`, third section, after Integrations). The project is the route, so the project picker and its `project` URL key are gone; the month and the filters stay, and the project switcher keeps Runs, with the month and the filters, when another project is chosen (the open run is left behind). The no-access state's "Back to Overview" goes to the project's root. A link of Settings > Schedules (the last run) and of Settings > Workspace settings ("Operations") opens Runs of the project in view. `/{workspace}/ops/runs` redirects on the server to the project the old link named in `?project=<slug>` when the member can open it, else to the first project they can open, keeping the other query keys; a member who can open no project stays on it, in the workspace shell, where Runs says there is nothing to show.

> As built (AI visibility WP-30, 2026-11-14): the run inspector of an AI run (workload `ai_prompt`) has two more sections after "Tasks by status", through `AiRunCoverage { scope, runId, open }` (a run of another workload shows neither, because the API refuses the question with `422 not_an_ai_run`; a run's own error leaves the rest of the inspector alone). One read of `GET {P}/runs/{run_id}/ai-coverage` feeds both, polled every 10 seconds while the run is open and read once more when it ends. "Answers by engine" lists each engine on its own, never pooled: the engine badge, then "141 of 150 answers valid, 94%" and under it the others in words ("3 partial counted, 2 empty, 1 refused, 1 error"; a kind with no count is left out, and partial is said to be counted as valid). The rate is valid over planned, computed from the two counts shown (the API's own `valid_rate` is not read), through `formatCoverageRate`. Rules: nothing planned on an engine reads "n/a" with "No answers were planned on this engine in this run", never 0; under 10 planned the counts show with "8 planned, too few for a rate" and no rate and no tone (the thin sample rule); at 10 or more planned an engine below 90 percent (exactly 90 is not) gets the warning colour on its line and the words "Below 90%, so this engine is degraded in this run", so colour is never the only signal. "Missing answers" is a `PlainTable` (Prompt, Engine, Task status) of the planned tasks with no answer, the prompt text taken from the prompts summaries already in the cache and else the prompt id, with the first 50 rows and "Show all N" for more, and the empty state "Every planned answer arrived". If the coverage read fails the first section shows an `InlineError` with Retry and the second is left out; a poll that fails after a good read keeps the figures and adds "Could not refresh. These are the last figures read."; a run that planned no AI task says "No answers planned". The degraded banner of Topics & Prompts and these lines use the same model, so they always agree. The sidebar collection line and the Updated link open this inspector through `?inspect=run:<id>`.

### 5.19 Settings

Workspace settings under `[workspace]/settings/*`; project settings under `[workspace]/[project]/settings/*`.

> As built (workspace setup, 2026-10-01): every settings section lives under `[workspace]/[project]/settings/*`, the workspace's ones too (`settings/workspace`, `settings/members`), so the local navigation lists all groups wherever a project is open; a route for workspace settings without a project waits for the settings plan. Every member sees every section; one they may not change is read-only with one `Banner`. Built: 5.19.1 without the 2FA policy, quota bars and delete (deferred, docs/29 section 1.1); 5.19.2 with invite, withdraw, role and project access change (fresh session) and removal; 5.19.5 General with pause, resume and archive (delete deferred).

| Section | Content | Permission |
|---|---|---|
| 5.19.0 Account (user level, not tied to a workspace) | Profile: name, photo, email (read-only), memberships with "Leave". Security: change password, TOTP state, recovery codes, turn off (blocked for owners and admins), own active sessions with revoke. Preferences: theme, default table density, number and date format, reduce motion, single-key shortcuts. Layout in [design-system/11-navigation.md](design-system/11-navigation.md) section 5 | any signed-in user (session only, no API keys) |
| 5.19.1 Workspace | Name, default timezone, 2FA policy, quota usage bars, delete (typed confirmation, re-auth, explains 30-day purge) | `workspace:update` (owner, admin); delete `workspace:delete` (owner) |
| 5.19.2 Members | Table (role, project restriction, 2FA, last active), invite, role change (re-auth), remove, role descriptions from the permission matrix | `members:manage` |
| 5.19.3 API keys | **Deferred** ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)): no page in V1. Planned design: list (prefix, scopes, expiry, last used, last IP). Create: scopes, expiry (default 365 days), IP allowlist, re-auth. Secret shown once; closing the dialog discards it from memory and the query cache | `api_keys:manage` |
| 5.19.4 Integrations | Connections and their properties, sites, zones; connect, reconnect, disconnect with optional data deletion; scopes in plain language | `integrations:manage` |
| 5.19.5 Projects | List, create (onboarding), archive, delete (re-auth). General: slug, timezone ("affects new business dates only"), defaults, depth profile, engines and replicates with estimate delta, deep check and AI weekdays | `projects:write` |

> As built (entities, 2026-10-01): Settings > Project settings gains Entities and aliases (`settings/entities`), the entity editor (`settings/entities/[entityId]`), Domains (`settings/domains`, read-only, by role) and Taxonomy (`settings/taxonomy`). Project General gains the site (`primary_domain`) and the location (`default_location_id`, shown from `default_location`). Step 1 of New project (5.1) asks for the site, the location and the own brand with its other names, sent as `own_entity`; competitors are added in settings, as steps 2 and 3 of the wizard wait for their own plan. The competitor limit counts competitors tracked in SEO; past it a new competitor starts as AI-only. A name that exists in the workspace (such as a competitor removed from this project) is offered for attaching rather than created twice. The editor shows the project's `entity_config_version`; re-derivation of past answers and its confirmation wait for observations (step 8), as does the server dry run. The alias test matches saved aliases only (G13). Taxonomy has add, rename, "Move to", delete with the terms under it, and paste a list of paths; drag and merge wait (step 11). The picker groups the vocabularies, the workspace's first, each group in the API's name order; a member limited to some projects reads the workspace vocabularies and changes only their projects' (the API answers `403`), and the terms refuse a place deeper than 10 levels (`too_deep`) or a parent deleted meanwhile (`parent_unknown`). A new primary own entity takes over from the old one in the same write, so `409 primary_own_exists` is gone; the alias test names the product of a `via_product` span (`via_entity_id`), and the alias editor says when an alias restates the entity's own name, whose options then set how the name itself is matched. New project's other names are checked for length and count (200 characters, 50 names), and an error on one of them (`own_entity.aliases.N`) shows on that field.

> As built (keywords UI, step 5 part 1, 2026-10-05): Settings lists only the sections that exist. Project settings: General, Entities and aliases, Domains, Taxonomy and Schedules (`settings/schedules`); Workspace settings: General and Members and roles, then links to Costs (with `costs:read`) and Operations (with `data:read`), which open the project's pages `/{workspace}/{project}/costs` and `/{workspace}/{project}/ops/runs` while a project is open and the workspace's own routes outside any project (the project switcher's Workspace group of the same links is gone since 2026-10-06: Runs and Costs are sidebar items, 11-navigation.md section 1.1). Engines, Alert rules, Data retention, API keys, Budgets and usage, Notifications and Billing wait for their plans.
>
> Schedules (5.19.5, `schedules:write` to change; others read the list under one `Banner`) is a table of the project's schedules: name and workload, what it collects (the selector in words: all keywords, keywords not refreshed in 25 days, a priority range, groups and terms), when (cadence, time and window in the schedule's zone, named when it differs from the project's) and the next run, with the last run as a line under it linking to Runs of the project. A paused schedule shows "Paused" in place of its next run. A menu per row offers Edit (only for the two workloads, `keyword_metrics` and `seo_rank`, on a daily, weekly or monthly cadence; a `cron` schedule or another workload is paused, resumed and deleted but not edited), Pause or Resume, and Delete, which asks first and answers `409 schedule_in_use` while keywords still follow the schedule. New schedule opens a dialog: name, workload, Repeats (every day, week with a weekday, or month with a day from 1 to 28), start time as `HH:MM`, window in whole hours, time zone, priority, the provider mode for rankings only (the standard queue by default, or the priority queue; `live` is not available for a schedule, and a metrics schedule is always live and leaves the field out) and the selector as radios per workload. A rank schedule that still holds `live` shows it as a disabled option, "Live (no longer available)", and sends no provider mode until a queue is chosen. A change sends only the fields that differ, so a rename never rewrites a selector the form cannot show whole, and the API's field errors (`window_start_local`, `required` and `not_applicable` days, `timezone_unknown`, `selector_empty`, `selector_conflict`, `group_unknown`, `term_unknown`) appear on their fields. Every write waits for the answer, and the toast says when the schedule runs next. Previews of a schedule (what it would pick) and `cron` wait for step 10.
>
> Engines (as built, AI prompt tracking slice 1, 2026-11-12): Project settings has an Engines section (`settings/engines`; `projects:write` to change, others read it under one `Banner`) with ChatGPT, Gemini and Google AI Mode. Each row has a switch, the engine's monthly cost for the project's active prompts on the base plan (`estimated_monthly_cost_usd`) and its countries. Turning an engine on asks first, names the cost and says it starts scheduled spend; turning one off saves at once and keeps its countries. The first engine turned on makes the two AI answer schedules (Monday and Thursday). The section's description links to Schedules, which lists them as collecting all active prompts, to pause, resume and delete but not to edit.

> As built (AI visibility WP-31, 2026-11-14, plan `docs/superpowers/plans/2026-11-14-ai-wp-31-settings.md`; the notes in the web spec 2026-11-11 section 4.6 stay true where this one does not change them): Engines gains five things. (1) A class badge after each engine's name, from `engine.observation_class` (Consumer UI, SERP AI, Official API) with a visually hidden "Class:" prefix; a class a newer API sends shows as its code, never as nothing. The class is a badge on the existing rows and not a table column, because a row also holds the countries field, which does not fit a table at 390 px. (2) A Perplexity API row after the three engines: class Official API, a disabled switch and the text "Not available yet". It sends no request, has no country field, is counted in no total and is never pooled. (3) A cost change summary: after a switch is saved, one info `Banner` (a live region) says "Estimated cost change: about $X a month more or less" and the estimated total for the engines that are on, read from `estimated_monthly_cost_usd` of the loaded list (`engine-cost-model.ts`, pure). A missing price is never zero: the banner then says no price is on record and shows no number. A save of countries only shows none, since the price does not depend on them, and the banner goes at the start of the next save. (4) A device control on Google AI Mode only, shown when `provider_params.device` is a string: a radio `SegmentedControl` named "Device of Google AI Mode" (Desktop, Mobile) and the hint "Applies from the next run. Answers already collected keep the device they were collected on." For an engine that is on a change saves at once with the engine's own countries and `is_enabled: true`; for one that is off the choice is held and goes with the turn-on; every other save sends no `provider_params`, so the API keeps the saved device. The control is disabled without `projects:write`; a `device_not_supported` refusal reads as the generic save error. Busy guard: until the list has been read again after a save, the row in hand is the one from before it, and a device change made from it would send the old switch and countries and undo that save (turn an engine back on without the question). So a device click is ignored while a save of that engine is under way; the control stays enabled, since a disabled one drops keyboard focus. (5) Settings gains Data retention (`settings/retention`, after Schedules): a read only page for every member that shows the platform's fixed retention of each kind of raw data (doc 23 section 9.2): search results 400 days, AI answers kept indefinitely, first-party imports 90 days, error responses 30 days. It reads nothing from the API (`features/project-settings/retention/retention-classes.ts`, pinned by a test against `RETENTION` in `backend/src/idraft/storage/raw.py`), so it has no loading or error state, and it is static: no setting exists. Entities and aliases gains an Added column (the day a role joined the project, in the project time zone, the full time in the cell's `title`; hidden below 768 px like Domains) on every role table, and a sentence under Competitors: share of voice counts a competitor from that date. `added_at` is the role's date, reset to now when a removed entity is added again (`project_service.py`), which is the date the share of voice boundary needs; `Entity.created_at` is the workspace record's and is not shown. Known gap in the mock: `src/mocks/handlers/project-entities.ts` brings a removed entity back with its old `added_at`, where the API gives the new date, so a mock session that removes and re-adds a competitor shows the old date. Component tests feed the later date directly. The setup checklist (WB-SET-17): `SetupChecklist` (presentational) and `AiSetupChecklist` (reads `GET {P}/engines` and `GET {P}/ai/observations?limit=1`, builds the steps and owns the open state) are exported by `features/onboarding`, with the pure steps in `setup-steps.ts`: Select AI engines (done when one is on; "n of 3 engines on", a count and never a pooled score), Add prompts (done when the largest `active_prompts` of the engines is above 0) and First answers (done when the project has an answer in the last 28 days). A read that failed is unknown and unknown is never done: when both fail the bar says "Setup could not be checked" with Retry, when one fails its step says "Could not be checked". It lives in `features/onboarding` and not in `features/overview/components` (the path of doc 25 section 13.1) because features may not import each other, and the Overview feature belongs to other packages and is not live: the Overview route file composes `<AiSetupChecklist />` (a route may import a feature) with `extraSteps` for the steps that are not about AI. Nothing mounts it yet (WP-33 and WP-40 own that line), and a permanent dismissal needs a stored flag per project that does not exist, so `onDismiss` is optional and unused.

> Keyword defaults is a section of General (5.19.5), saved on its own with "Save defaults" (`projects:write`; others see the values): the default device (Desktop, Mobile, Desktop and mobile), the default depth profile and the default check frequency, kept in `seo` of `{P}/settings` as a merge patch of only the members that changed, so a save never overwrites another member's change. There is no search engine setting (the API tracks Google only), the visibility settings are left out, and `until_own_match_100` is not offered. Add keywords reads the default device from it. General's two forms (the project's details and the keyword defaults) report unsaved changes to the page together, so leaving it asks one question.

> As built (AI visibility WP-30, 2026-11-14): Settings > Workspace settings gains Budgets and usage (row WB-SET-15), listed after Members and roles in `SettingsFrame` and reached through `budgetsPath`: `/{workspace}/settings/budgets` outside any project, and `/{workspace}/{project}/settings/budgets` inside a project shell. `BudgetsScreen` takes `{ workspaceId, workspaceSlug, projects, limitsProjectId }`: `projects` is every project the member can open, archived ones too (a budget of an archived project is still listed, by name; a deleted one reads "Deleted project"), and `limitsProjectId` is the route's project, else the first project the member can open that is not archived, because `GET {P}/ai/limits` needs a project in its path. Roles: the page is visible to every member with `costs:read` (every role but viewer); Add, Edit and Delete need `budgets:manage` (owner, admin, billing); the others see the same page read only under one `Banner` ("Read only: Owners, admins and billing members can change budgets.") with no buttons. Without `costs:read` it is the no-access state. The month is the current UTC month, with "Workspace, November 2026. Months in UTC." as its meta line. From the top: (1) "Usage this month", two `Meter`s through `UsageMeters { workspaceId, limitsProjectId, promptsHref }`: "Active prompts: 72 of 150" and "AI answers this month: 412 of 2,000", each line reading "used of limit"; the fill turns warning from 80 percent of the limit and is never red (a quota is not an error, so even a full quota only changes to the warning fill); a limit of 0 gets a track of 1 and the text says 0 of 0. A quota that cannot be read says "Not available" with the reason, never 0: no `data:read` (billing holds `budgets:manage` but not `data:read`, so billing always sees this), no project to read it through, or a failed read (with Retry). "Open Topics & Prompts" links to the prompts of that project. (2) The "AI answers budget" card, for members with access to every project only (a member limited to some projects is not shown the workspace's budget, which would mislead): spent of limit, the `BudgetMeter` with its percent, the state badge, the forecast "About $2.25 this month (estimate from the price book)" taken from `GET {W}/costs/forecast` as the sum of the project rows and left out when there is no row, since an unpriced project is left out by the API and an unknown forecast is never $0.00 (a failed forecast read says so with Retry), and "N runs blocked this month". With no AI budget the card is the empty state "No AI budget" with "Add AI budget" (not shown to read only members). (3) "All budgets", a `PlainTable` from `GET {W}/budgets/status` with Scope and group, Spent and limit, Used (a meter and the percent), State (a badge) and, for managers, a row `Menu` with Edit and Delete. The meters never turn red either: the hard limit is the warning fill. The table scrolls inside its region at 390 px. The add and edit dialog has Scope (the workspace or a project; the workspace is not offered to a member limited to some projects), Group (the budget groups, the AI group named "AI answers"), Limit in USD (up to two places, 0 allowed and said to block every run), Soft limit (percent, 1 to 100, 80 to start with) and "When the hard limit is reached" (Pause or Alert only). Editing fixes the scope and the group ("Delete this budget and add another"). Limits with three places or soft limits outside 1 to 100 are refused before anything is sent. Server answers map to fields: `409 duplicate` and `project_unknown` are field errors on Scope ("A budget for this scope and group already exists. Edit it instead.") that keep the dialog open and what was typed; a `403` and a `404` for a budget someone else deleted say so ("This budget was already deleted. The list is up to date."). Deleting asks first and says that runs the budget blocked stay blocked. The dialog traps focus, Escape closes it and focus returns to the button or row menu that opened it (or to the heading when that control is gone). The page only stores limits and shows estimates: it never starts a run, enables an engine or spends. The status read is the same request the Costs page makes, so a change here shows there. Naming: the budgets page calls the AI group "AI prompts", as the Costs page does, while the quota meter keeps "AI answers this month" (it counts answers, not the budget group). A budget with the action "alert only" reads "Over the limit, runs continue" in its state badge once the hard limit is passed, with its action ("Alert only") shown in the row, so the badge never says runs are paused when they are not.

Known gaps of the Budgets page (WP-30), left for a later package:
- The table scrolls horizontally inside its region at 390 px, and `PlainTable` has no pinned first column, so the scope name scrolls out of sight.
- There is no shared `RefetchBar` component: the Budgets page and the unit costs table each draw the same static 2 px bar.
- The budget state badge is duplicated between `features/costs` and the budgets feature, because lint forbids cross-feature imports; a shared badge in `components/app` would remove the copy.
- Compact density is not covered by the e2e axe matrix.
- `AI_ENDPOINTS` in `features/costs/cost-model.ts` duplicates the backend engine endpoints and must be kept in step by hand.
- The mock price book has no AI endpoint prices, so Provider price reads "n/a" in the mock app.
- Mock budget spend does not follow the mock AI run costs, so a mock run changes neither.

#### 5.19.6 Entities and aliases editor

Route `[project]/settings/entities/[id]`. Permission `entities:write`; read-only for others.

```
+----------------------------------------------------------------------------------+
| Entity: HubSpot   Role: competitor   Track SEO [x]  Track AI [x]  Ambiguous [ ]   |
| Parent entity: none      Disambiguation hints: crm, marketing                    |
|----------------------------------------------------------------------------------|
| Domains                                                                           |
| hubspot.com      scope: registrable                                               |
| blog.hubspot.com scope: host                                                      |
|----------------------------------------------------------------------------------|
| Aliases                                    mode           case  negative  context |
| HubSpot                                    word boundary  no    no        no      |
| Hub Spot                                   word boundary  no    no        no      |
| HubSpot Academy                            word boundary  no    yes       no      |
|----------------------------------------------------------------------------------|
| Test against sample answer                                                        |
| [ paste text, or pick: recent observation v ]                                     |
| Result: 3 accepted spans, 1 dropped by negative alias, 0 uncertain                |
| (highlighted text as in the evidence viewer, with scores per span)                |
| [Run against last 50 observations on the server]  before: 31 mentions, after: 29  |
|----------------------------------------------------------------------------------|
| Saving bumps entity config to v13 and re-derives the last 90 days.   [Save]       |
+----------------------------------------------------------------------------------+
```

- Alias fields: text, match mode (word boundary, exact case, regex), `case_sensitive`, `is_negative`, `requires_context`. Regex aliases are validated by the API with RE2 semantics; the form shows the API's error.
- Domain rules: domain, match scope (registrable, host, path prefix) with the path prefix field when chosen. Conflicts with another entity's domain at the same specificity are shown as a warning ("own wins").
- **Test tool:** extraction is Python on the server (`idraft.extraction`, doc 13), so the tool calls `POST {P}/alias-test` (debounced 300 ms) and renders the returned spans with the evidence viewer plus debug detail (score per span, dropped spans, disambiguation signals). Stages 3 to 7 are pure and take milliseconds, so the round trip stays interactive on the same origin. Testing unsaved aliases needs the request to carry the draft configuration (gap G13). "Run against last 50 observations" calls an API dry-run endpoint with the unsaved configuration and shows before and after mention counts per entity, so the server result is the authority.
- Save confirmation states the re-derivation scope and that charts will show a version boundary. Adding a competitor states the SOV effect (5.10).

| Section | Content | Permission |
|---|---|---|
| 5.19.7 Taxonomy | Tree per vocabulary: add, rename, move (drag, or "Move to..." dialog for keyboard users), merge with affected counts, delete blocked while in use; auto-cluster review (Phase 11) | `taxonomy:write` |
| 5.19.8 Schedules | Per workload: cadence, window in project timezone, priority, provider mode, selector, next run; monthly estimate change shown before save | `schedules:write` |
| 5.19.9 Budgets | Per workspace, project and workload: limit, soft limit %, action on hard limit, month status | `budgets:manage` |
| 5.19.10 Notifications | Email recipients, Slack webhooks (stored as secrets, masked, SSRF-validated by the API), test send, digest time | `alerts:write` |

## 6. Statistics drawer

Opened from any AI rate tile, rate column header, or trend chart via "Statistics". A right-side drawer, 560 px wide, focus-trapped, deep-linkable with `?stats=<metric>:<engine>`. Phase 9 (sections 1 to 3 and 5 with fixed-panel methods, BH movers list), Phase 14 (population inference, bootstrap for SOV, BH filtering on every other mover list).

> Superseded by design system: this content renders as a non-modal `StatisticsPanel` in the inspector region (560 px, `stats=<metric>:<engine>`, replacing an open record inspector with "Back to <record>") or in a record inspector's Stats tab, never as a focus-trapped modal drawer. See [23-application-patterns.md](design-system/23-application-patterns.md) §8.6.

> As built (AI visibility app parts A, WP-07, 2026-11-13, plan `docs/superpowers/plans/2026-11-13-ai-wp-07-app-parts-a.md`): the parts live in `apps/web/src/components/app/`.
>
> - `metric/delta.tsx` (Delta), `metric/delta-cell.tsx` (DeltaCell)
> - `engine/engine-logo.tsx` (EngineLogo), `engine/engine-badge.tsx` (EngineBadge)
> - `metric/meter.tsx` (Meter and BudgetMeter). `apps/web/src/features/costs/budget-meter.tsx` re-exports BudgetMeter, so there is one meter.
> - `status/banner.tsx` (Banner, with tone `neutral` and placement `inspector`)
> - `metric/sample-count.tsx` (SampleCount), `metric/metric-info.tsx` (MetricInfo), `metric/statistics-panel.tsx` (StatisticsPanel)
>
> Departures from this section and from 25:
>
> - The paths follow the work package brief, not the component inventory: `delta-cell.tsx` and `meter.tsx` sit in `metric/`, and the engine parts sit in `engine/`.
> - MetricInfo and StatisticsPanel take typed content props instead of a `metricKey`, because no metric registry exists yet. Consumers map API data to them.
> - No `RefetchBar` exists. A refetching StatisticsPanel keeps its data at full opacity with `aria-busy`, and the consuming inspector draws the 2 px bar.
> - The movers (item 4) and panel sizing (item 6) are not rendered. WP-58 and the panels packages add them.
> - The Banner tone `neutral` (a fact with no judgement, used for "not cited") and placement `inspector` are additive. WP-21 uses them for the citation banner of the prompt inspector (WB-PI-21).
> - EngineBadge with a logo repeats the neutral subtle classes of `Badge` in a span. Revisit this when `ui/badge.tsx` exports `badgeVariants`.
> - The "interim" test label stays until the API sends `is_detectable` (D-2).

```
+----------------------------------------------------------+
| Mention rate · ChatGPT · core panel · 28 days       [x]  |
|----------------------------------------------------------|
| 1 Estimate                                               |
|   Aggregation: (o) Prompt-weighted  ( ) Observation-wt   |
|   Prompt-weighted 34.0%   Observation-weighted 35.2%     |
|   250 prompts · 1,800 valid obs · replicates: 100 x 3    |
|   Per-prompt rate distribution (histogram, k/n)          |
|----------------------------------------------------------|
| 2 Uncertainty                                            |
|   Inference: (o) Fixed panel  ( ) Population (warning)   |
|   95% interval 31.2% to 36.9% (normal, fixed panel)      |
|   Method chosen because all prompts have 2+ replicates   |
|   and 250 >= 30 prompts.                                  |
|----------------------------------------------------------|
| 3 Period comparison  vs 2026-08-04 to 2026-08-31         |
|   Design: paired (same 243 prompts in both periods)      |
|   Change +1.8 pts, 95% interval -1.1 to +4.6             |
|   Gained in 41 prompts, lost in 19 (McNemar)             |
|   Result: within normal variation                        |
|----------------------------------------------------------|
| 4 Movers (BH at 10% FDR)                                 |
|   3 of 250 prompts show a detectable change              |
|   [Show all sorted by effect size]                       |
|----------------------------------------------------------|
| 5 Version boundaries in window                           |
|   extractor v3 -> v4 on 09-14  [Recompute old period]    |
|----------------------------------------------------------|
| 6 Panel sizing: detectable change ~ 9 pts at this size   |
+----------------------------------------------------------+
```

1. **Estimate.** Prompt-weighted (default, matches the tile) and observation-weighted side by side; with equal n per prompt the drawer says both are identical and why. A histogram shows per-prompt rates.
2. **Uncertainty.** Fixed panel by default, naming the API's method and reason (doc 17 section 4.2: normal interval when every prompt has replicates and there are at least 30 prompts, else Wilson on pooled counts). Population inference (Phase 14) shows the prompt-cluster bootstrap with a persistent warning: "Only meaningful if these prompts are a representative sample of real questions, which is rarely true." SOV bootstrap intervals compute lazily on open.
3. **Period comparison.** Paired when the panel is the same in both periods: mean per-prompt difference, paired bootstrap interval, McNemar gained and lost counts. Unpaired (panel changed, or two engines): Newcombe interval, labeled "may understate uncertainty". A breaking boundary between periods shows a warning.
4. **Movers.** Sorted by effect size; the "detectable" badge only on Benjamini-Hochberg survivors at 10% FDR, with the survivor count in the header.
5. **Version boundaries** with "Recompute old period with current extractor" (editor and above), which queues a re-derivation.
6. **Panel sizing** summary linking to the Panels calculator.

Copy in the drawer follows doc 17 section 2.3: claims are always "in N% of responses to our 250 tracked prompts", never "N% of AI answers about CRM".

## 7. Security in the frontend

### 7.1 Rendering untrusted content

- `dangerouslySetInnerHTML` is banned by ESLint (`react/no-danger`, error level, no exceptions list). The only HTML-producing path is `react-markdown` with `rehype-sanitize` (GitHub schema, raw HTML disabled, `javascript:`, `vbscript:` and `data:` URLs stripped), wrapped in one `SafeMarkdown` component; direct imports of `react-markdown` elsewhere are banned by lint.
- Evidence mode renders text as React children only (4.9).
- Raw provider HTML is shown as escaped text. Any future HTML preview goes in a sandboxed iframe without `allow-scripts`, served from a separate origin ([24-security.md](24-security.md) section 7.1).
- ECharts tooltip and label formatters escape collected strings with `echarts.format.encodeHTML`. A custom lint rule flags template literals or concatenation inside `formatter` functions that do not pass through the helper.
- Collected URLs are parsed with `new URL()`; only `http:` and `https:` become links, everything else renders as text. The visible link always shows the host next to the (attacker-controlled) title, so a misleading title cannot hide the destination.
- Third-party favicons and images are not loaded (they would reveal to third parties which pages users view); domains get letter avatars.

> Superseded by design system: domain-first tables (Citations, Sources, Competitors) show 16 px favicons from one allowlisted favicon endpoint configured in the CSP, with a neutral placeholder square on error or when favicons are disabled in settings, and keyword and prompt tables never show them. See [07-icons.md](design-system/07-icons.md) §5.

- CSV exports neutralize formula prefixes (4.8).

### 7.2 Links

`ExternalLink` is the only way to render an outbound anchor: `target="_blank"`, `rel="noopener noreferrer nofollow"`, scheme check, external-link icon with accessible text "opens in a new tab". Internal links use `next/link`.

### 7.3 Headers and CSP

Static headers are set in `next.config.ts` `headers()` for all routes:

| Header | Value |
|---|---|
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `same-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `X-Frame-Options` | `DENY` (legacy companion to `frame-ancestors 'none'`) |

The Content Security Policy needs a per-request nonce (`script-src 'self' 'nonce-...'` in [24-security.md](24-security.md) section 7.1), which a static `next.config` header cannot carry. The CSP is therefore set in `proxy.ts` (Next request middleware), which generates the nonce, sets the header, and passes the nonce to the root layout through a request header so Next applies it to its inline scripts. All authenticated pages are dynamic already, so nonce-based CSP costs no static optimization. Policy (doc 24 value plus additions marked):

```
default-src 'self';
script-src 'self' 'nonce-{n}' 'strict-dynamic';                 (strict-dynamic added)
style-src 'self' 'nonce-{n}';                                    (added; doc 24 omits style-src)
style-src-attr 'unsafe-inline';                                  (added, see below)
img-src 'self' data: blob:;                                      (tightened from https:, see 7.1)
font-src 'self';                                                 (added)
connect-src 'self' https://*.ingest.sentry.io;                  (the API is same-origin under /api)
worker-src 'self' blob:;                                         (added: CSV export worker)
object-src 'none';                                               (added)
frame-ancestors 'none'; base-uri 'self'; form-action 'self';
upgrade-insecure-requests                                        (only when the page was requested over https)
```

> Favicons: `img-src` allows no third-party favicon host (owner decision 6, 2026-11-17); domain-first tables draw the placeholder square until the API has an icon route of its own. See [07-icons.md](design-system/07-icons.md) §5.

As built (`buildCsp` in `apps/web/src/lib/security/csp.ts`, set by `src/proxy.ts`; the policy above is the production one):

- `style-src-attr 'unsafe-inline'`: the server-rendered HTML carries `style` attributes (Base UI's visually hidden inputs of radio groups and selects, sizes read from tokens in the preview). A nonce cannot cover an attribute, and a nonce-only `style-src` blocks them in Chrome. An attribute styles one element and cannot run code or load anything. Inline `<style>` and `<script>` elements still need the nonce. Base UI gets the nonce through `CSPProvider`, with `disableStyleElements` set, because React hoists its scrollbar `<style>` into `<head>` without the nonce; those two rules are in `globals.css`.
- `img-src`: the app's own origin, `data:` and `blob:` only. A favicon service would be sent every cited domain, so none is allowed.
- `upgrade-insecure-requests` is sent only when the request came over https (the URL's scheme, or `x-forwarded-proto` from Caddy). On plain http (a test run against `http://web:3000`, WebKit on localhost) it would send the page's own requests to an https origin that does not answer.
- The static headers of the table above are set in `next.config.ts`; `Strict-Transport-Security` only in production builds. The proxy adds `Cache-Control: private, no-store` to every page that needs a session.

Development (`NODE_ENV=development`) adds `'unsafe-eval'` to `script-src` (React rebuilds server error stacks with it), `ws:` to `connect-src` for hot reload, and uses `style-src 'self' 'unsafe-inline'` without the nonce, since the dev overlay's styles carry none and a nonce makes browsers ignore `'unsafe-inline'`. Production never has any of these. There are no preview deployments and no staging API ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). A Playwright test (`e2e/flows/`) asserts the CSP header on every visited page and that the browser reports no violation. The report endpoint is not built yet.

### 7.4 Session, tokens and CSRF

- The session cookie is `__Host-session`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain` attribute (web and API share one origin); JavaScript never reads it. `proxy.ts` only checks its presence to redirect anonymous users to `/login` before rendering; validity is decided by the API.
- No tokens, keys or tenant data in `localStorage`, `sessionStorage` or IndexedDB. TanStack Query persistence is not used. `localStorage` holds only non-sensitive preferences. The theme is per device, not per user: next-themes keeps it under `idraft.theme`, and it stays after sign out. Every other preference (density, number and date format, reduced motion, single-key shortcuts; later column widths) is per user in this browser, under `idraft.pref.<user id>.settings` (`src/lib/preferences/`), and signing out removes every `idraft.pref.*` key. The collapsed sidebar is a cookie (`idraft-sidebar`), so the server renders the right width.
- API key secrets (when API keys ship, 5.19.3) exist only in component state of the one-time dialog.
- CSRF: the API relies on `SameSite=Lax` plus an Origin check (the app's own origin) for state-changing methods ([24-security.md](24-security.md) section 2.1). The frontend's obligations: all mutations are same-origin `fetch` calls to `/api/v1` with `Content-Type: application/json` (a cross-origin attempt would need a preflight, which the API never grants), no state change on GET, no HTML forms posting to `/api` (`form-action 'self'` plus the Origin check), and no server actions for mutations (3.4).
- Logout calls the API sign-out, clears the preference keys, and hard-navigates to `/login`, which drops the query cache with the page. The cache is not emptied first: a query still on screen would ask again, hear 401 and send the next person to sign in with this person's page in `next`.
- OAuth connect flows are top-level navigations to `/api/v1/...` on the same origin; `state` and PKCE are handled by the API.

### 7.5 Error reporting hygiene

Sentry `beforeSend` strips query strings from URLs (filters can contain keyword text), drops request bodies, and scrubs breadcrumbs with the shared redaction list. Console logging of API payloads is removed in production builds.

## 8. Testing

### 8.1 Component and unit tests (Vitest, Testing Library, MSW)

- `lib/format`: rates, intervals ("29% to 39%"), ranks, compact numbers, time zones including DST transitions in the project timezone.
- `MetricTile`, `RateCell`, `RankCell`, `DeltaBadge`: null values, insufficient data, beyond depth, detectable vs not detectable coloring, estimate badge, version boundary icon, missing denominator renders the contract error state.

> Superseded by design system: these tests target the canonical components `MetricItem`, `MetricCell`, `RankCell`, `Delta` and `RankDeltaCell`. See [25-component-inventory.md](design-system/25-component-inventory.md) §23 (item 48).

- Chart option builders (pure functions): depth band placement, `connectNulls: false`, CI band construction, version boundary markLines, no dual axis in cross-channel builders.
- Evidence viewer: span placement at exact offsets across block boundaries, overlapping via-product spans, uncertain styling, citation marker focus linking, `lang` attribute.
- Permission rendering: every screen rendered with each role fixture; snapshot of visible actions.
- Filter URL parsers: round trip, defaults omitted, invalid values ignored.
- MSW 2 handlers are typed against the generated `paths` types and built from fixture factories in `apps/web/src/mocks/factories/`, so a changed API schema fails type checking in the mocks. `NEXT_PUBLIC_API_MOCKING` picks the mode: `off` starts nothing, `pending` mocks only the endpoints the API does not have yet (`src/lib/api/pending.ts`) and sends the rest to the API, `all` mocks every route so no backend is needed. Tests use the same handlers.
- Accessibility at component level with `vitest-axe`.

### 8.2 XSS fixture tests (every CI run, required by [24-security.md](24-security.md) section 14)

A shared fixture set in `data/fixtures/xss/` (also used by the backend's API tests) feeds the answer renderer, SERP snapshot viewer, citation list, chart tooltips, tables and CSV export:

- `<script>` tags, `<img src=x onerror=...>`, `<svg onload=...>` in titles, snippets and answer text
- markdown links and images with `javascript:`, `data:text/html`, `vbscript:` and mixed-case or entity-encoded variants
- raw HTML blocks inside markdown, HTML comments, `<iframe>`, `<style>` with `expression()`
- Unicode tricks: right-to-left override in hosts and titles, zero-width characters
- URLs with credentials (`https://user:pass@host`) and non-http schemes
- CSV formula payloads (`=HYPERLINK(...)`, `+cmd`, `@SUM`)

Assertions: no element with `on*` attributes in the rendered DOM, no `href` or `src` with a non-http(s) scheme, no `<script>`, `<iframe>` or `<style>` elements from content, a sentinel `window.__xss` never set, CSV cells prefixed, ECharts tooltip DOM contains escaped text.

### 8.3 Contract tests

The client is generated from the API's committed OpenAPI document in CI: the job regenerates `schema.ts`, fails if it differs from the committed file, and runs `tsc --noEmit`, so any drift between API and client fails CI at client generation ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). Recorded API responses (sanitized fixtures from the backend's API tests) are validated against the document's response schemas with a JSON Schema validator, which backs the decision not to re-parse responses at runtime (3.5).

### 8.4 End-to-end (Playwright)

Run against a Docker Compose stack of Caddy, web, API, PostgreSQL and Redis (the production topology, one origin) seeded with deterministic fixture data (no provider calls; collection results are inserted by the seed script).

Flows: sign up, verify, log in with TOTP, re-auth on a fresh-session action (member role change), log out; onboarding with resume; keyword CSV import with duplicate handling; Rank Tracker filters, back button, drawer and Keyword Detail depth band; prompt edit in a locked core panel (editor blocked, admin with reason creates a version and a boundary); panel promotion; matrix threshold change reflected in the definition line and export; evidence highlights against fixture spans; alias test worker and server dry-run agreement; inbox optimistic triage with forced rollback; alert rule to event to filtered view; viewer role tour with no write actions; another workspace's project id renders 404.

`@axe-core/playwright` runs on every visited page in E2E with WCAG 2.2 AA tags; violations fail the run. Keyboard-only tests cover the grid pattern in the Rank Tracker and Prompt Explorer and the statistics drawer focus trap.

> Superseded by design system: the statistics content is a non-modal `StatisticsPanel` that follows the inspector focus rules (focus to its title on open, back to the trigger on close), so keyboard tests cover those rules instead of a focus trap. See [23-application-patterns.md](design-system/23-application-patterns.md) §8.6 and [20-accessibility.md](design-system/20-accessibility.md) §4.3.

### 8.5 Visual regression (optional)

Playwright screenshots of chart components with fixed fixtures (rank history with depth band and boundaries, CI trend, matrix, feature strip) in a pinned Linux container, reviewed on change. Not a merge gate in V1.

> Superseded by design system: visual regression is part of CI enforcement from Phase 1, with Playwright `toHaveScreenshot` over every preview-route component state and the page templates in a pinned Docker image, in light and dark themes. See [26-implementation-guidelines.md](design-system/26-implementation-guidelines.md) §11 and [ADR-DS-015-visual-regression.md](design-system/adr/ADR-DS-015-visual-regression.md).

### 8.6 Performance tests

The 10,000-row table and 10,000-point scatter budgets (4.11) run in Playwright with CPU throttling in a nightly job; bundle budgets run with `size-limit` on every PR.

### 8.7 Copy lint

Unit test over `messages/en.json` and a Playwright check over rendered text fail on U+2014 and U+2013, matching the house writing rule.

## 9. Build and deploy on the host

### 9.1 Build and hosting

- `apps/web` builds with pnpm (committed lockfile) and `next build` with `output: 'standalone'`. CI builds the `web` image (multi-stage: dependencies, build, then a slim runtime holding `.next/standalone`, `.next/static` and `public`), pushes it to GHCR by digest, and the deploy workflow pulls it on the host ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md), [22-infrastructure-devops.md](22-infrastructure-devops.md)). Runtime is one Node process (`node server.js`), 150 to 250 MB steady RAM.
- As built: the image is `apps/web/Dockerfile`, built from the repository root (`docker build -f apps/web/Dockerfile .`, context trimmed by `apps/web/Dockerfile.dockerignore`), since the lockfile and the pnpm workspace live there. Base `node:24-bookworm-slim` pinned by digest; `pnpm install --frozen-lockfile`; a production build (`NEXT_PUBLIC_APP_ENV=production` and `NEXT_PUBLIC_RELEASE` as build arguments, mocking off); a runtime of the standalone tree, `.next/static` and `public`, running `node apps/web/server.js` as user `node` on port 3000. The CI job, the push to GHCR and the Compose `web` service belong to the backend session's deploy plan and are not written yet.
- The shared host-level edge proxy terminates TLS for the single domain and forwards it to the loopback-bound idraft Caddy gateway (ADR-023), which routes `/api/*` to `api` and everything else to `web`. There is no Vercel project, no Turborepo and no function region.
- Production domain `<domain>`; the API is `/api/v1` on the same origin ([24-security.md](24-security.md) section 2.1).

### 9.2 Environment variables

Validated by a zod schema in `apps/web/src/lib/env/schema.ts`: the public values when `next.config.ts` loads (so a bad value fails the build), the server values at server start (`src/instrumentation.node.ts` ends the process and names the variable). `apps/web/.env.example` lists them.

| Variable | Scope | Purpose |
|---|---|---|
| `NEXT_PUBLIC_APP_ENV` | all | `production`, `development`, `test`; default `development`. A build without it is a development build, so the image passes `production` |
| `NEXT_PUBLIC_API_MOCKING` | all | `off`, `pending` or `all` (8.1); default `off`. Must be `off` in production: the schema refuses anything else |
| `NEXT_PUBLIC_RELEASE` | all | Image tag (git SHA) passed as a build argument, for Sentry releases; default `dev` |
| `NEXT_PUBLIC_SENTRY_DSN` | all | Browser and server error reporting. Not wired yet |
| `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | build only | Source map upload; source maps are not served publicly. Not wired yet |
| `API_INTERNAL_ORIGIN` | server | Origin of the `api` service for server component fetches: scheme, host and port, no path (`http://api:8000` on the Compose network), since the generated paths carry `/api/v1`. Replaces `API_INTERNAL_BASE_URL`. Required in production; defaults to `http://127.0.0.1:8000` elsewhere |
| `API_PROXY_TARGET` | server, development only | When set, the dev server rewrites `/api/*` to this origin, so the browser reaches the real API on the app's own origin. Refused in production, where Caddy routes `/api` |

The browser needs no API URL: it calls the relative `/api/v1`. `NEXT_PUBLIC_*` values are inlined at build time, so the image is built for its environment; V1 has one environment (production) plus local development. No secret that grants API access exists in the frontend environment. The frontend authenticates only with the user's session.

### 9.3 Preview deployments

None. V1 has one environment and no staging API ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)). (Since 2026-11-05 no CI runs on pull requests: the checks run on the owner's Mac through `infra/ship.sh`, see [ops/release-and-deploy.md](ops/release-and-deploy.md). The rest of this paragraph is the target design.) Pull requests build the `web` image and run Vitest, the Playwright E2E suite against the Compose stack (8.4), Lighthouse CI and `size-limit` in CI; reviewers run the app locally when they need to click through a change.

### 9.4 Caching

- Authenticated HTML responses: `Cache-Control: private, no-store`. No ISR or static generation for app routes; auth pages are static.
- Static assets (`/_next/static`) are content-hashed and immutable (Next default). With optional Cloudflare proxied DNS they are cached at the edge; nothing else is (4.11).
- Data caching is the API's responsibility (Redis with `data_version`) plus the TanStack Query cache in the browser (3.5). The Next.js data cache is not used for API responses (`fetch` with `cache: 'no-store'` in RSC).

### 9.5 Release flow

Merges to `main` build the `web`, `api` and `worker` images from the same commit. The deploy workflow runs `migrator`, restarts `api` and `worker`, then `web` ([ADR-022](adr/ADR-022-python-backend-simplified-platform.md)), so the frontend never runs ahead of the API it was generated against. Rollback is the previous image tag. Contract-breaking API changes still ship behind flags or versioned endpoints, so rolling back one image never meets an incompatible API.

## 10. Phase mapping of screens

MVP in this document means Phases 0 to 9 plus Phase 10a, as defined in [29-phase-roadmap.md](29-phase-roadmap.md): SEO tracking, AI tracking, the keyword-level SEO/AI matrix and page intelligence. Phase 10b (cluster matrix and longitudinal analysis) and Phases 11 to 15 are later.

| Phase | Frontend deliverables |
|---|---|
| 1 Foundation | Auth routes, app shell with the generated API client, workspace and project layouts, `/api/v1/me` permission and flag contexts, Settings: workspace, members, projects (API keys deferred); onboarding steps 1, 7 to 9 skeleton; error and loading system; CSP and headers; standalone `web` image; CI (lint, types, client generation check, unit, size-limit) |
| 2 Entities and taxonomy | Entities and aliases editor (without server dry-run until Phase 8), taxonomy editor, onboarding steps 2 and 3 |
| 3 Keywords | Keyword add and CSV import wizard, keyword list (configuration view), groups and tags, onboarding step 4 |
| 4 Rank collection | Rank Tracker table (current, previous, change, URLs, features, AIO state, sparkline), Check now, Ops: runs, tasks, dead letters, providers, schedules; Costs: spend and budget status; Settings: schedules, budgets |
| 5 SEO analytics | Overview SEO block, Rank Tracker summaries and analytics columns, Keyword Detail (history with depth bands, snapshots, features strip, URL changes, competitors), Landing Pages (SEO), Competitor Intelligence (SEO side), SEO alerts, saved views, Costs unit costs |
| 6 Prompts | Prompt list and editor with lint rules, versions timeline, Panels screen (core lock, membership history), onboarding step 5 |
| 7 AI collection | Engines settings, onboarding step 6, AI runs in Ops, Run prompt now, raw observation view |
| 8 Extraction | Evidence viewer, alias test tool with server dry-run, uncertain mention review, re-derivation progress |
| 9 AI analytics | Overview AI block, Prompt Explorer metrics and detail tabs, Citation Intelligence (domains, pages), Competitor Intelligence (AI side), AI alerts, statistics drawer sections 1 to 3 and 5, BH-filtered AI movers, panel sizing with measured flip rates |
| 10a Cross-channel (MVP) | SEO + AI Matrix (keyword mode), Page Intelligence (AI columns), Keyword Detail related prompts and AIO history cross-view, fan-out link suggestions |
| 10b Cross-channel (post-MVP) | Matrix cluster mode, cross-channel competitors, Topic Explorer metrics, domain dominance |
| 11 Discovery | Keyword and Prompt Discovery inboxes, prompt generator, GSC basic connect and query matching, auto-cluster review (competitor candidates arrive with Phases 5 and 8; fan-out links with 10a) |
| 12 First-party | First-party screens (GSC full, gen AI import, Bing, GA4, Cloudflare, imports), Integrations settings, Page Intelligence first-party columns, project-restricted memberships UI |
| 13 Source intelligence | Citation Intelligence categories, new and lost, publisher opportunities, retrieved-not-cited, category overrides, third-party pages, source alerts, influencing pages in Topic Explorer |
| 14 Advanced statistics | Statistics drawer population inference, SOV bootstrap, BH filtering on SEO and source mover lists, AIO-adjusted click estimate, official API benchmark engines (AI movers BH and panel sizing ship in Phase 9) |
| 15 Advanced intelligence | Diagnostics panels (keyword and prompt evidence), experiment panels with control groups, extended diagnostics hypotheses, fan-out rank coverage (F5), site-crawl-based discovery sources |

## 11. Gaps and open questions found in other documents

| # | Gap | Where | Proposal |
|---|---|---|---|
| G1 | Resolved: doc 19 exists; `MetricComparison` and `suppressed_reason` are in its section 2.6 | 03, 16 | Remaining path differences in section 5 "Data:" lines: doc 19 wins |
| G2 | Detectability is defined only for AI rates, not SEO deltas | 16, 17 | API returns `detectable: null`; UI shows neutral deltas. A volatility-relative rank indicator could join doc 17 in Phase 14 |
| G3 | Resolved in part: doc 24 section 7.1 now has `style-src`, `font-src`, `worker-src`, `object-src`. Open: this document proposes `img-src 'self' data: blob:` instead of the favicon service, and `upgrade-insecure-requests` | 24 section 7.1 | Decide on 7.3 |
| G4 | Resolved: doc 24 section 3.2 has `alerts:write`, `views:write`, `imports:write`, `api_keys:manage`, `taxonomy:write`; category overrides use `entities:write` | 24 section 3.2 | none |
| G5 | Resolved: platform operator flag `auth.users.is_platform_operator` (doc 24 section 3.1, doc 04 section 4) | 24 | none |
| G6 | Resolved: `ops:read` (owner, admin, editor) and `tasks:requeue` (owner, admin) in doc 24 section 3.2; run lists need `data:read` | 21, 24 | none |
| G7 | Evidence mode needs block offsets; persistence is unspecified | 13 stage 3 | API computes blocks on request with `idraft.extraction`, or persists per derivation |
| G8 | Resolved: forecast is month-to-date actual plus planned runs ([27-cost-model.md](27-cost-model.md) section 10.3) | 21, 24 | none |
| G9 | Alert rule backtest preview unspecified | 08, 11 | Add `POST .../alert-rules/preview` or drop the preview |
| G10 | Resolved by ADR-022: no Vercel and no preview deployments; web and API share one origin | 24 section 2.1 | none |
| G11 | Resolved in the data model (`core.saved_views`, doc 04 section 11.6); doc 19 has no saved-view endpoints yet | 04, 19 | Add `{P}/saved-views` CRUD to doc 19 (Phase 5, `views:write`) |
| G12 | Resolved: MVP is Phases 0 to 9 plus 10a ([29-phase-roadmap.md](29-phase-roadmap.md)) | 29 | none |
| G13 | The alias test tool (5.19.6) now runs server-side, but `POST {P}/alias-test` tests only the saved configuration | 19 section 3.4, 13 | Add an optional draft `entity_config` body field to `{P}/alias-test` (same permission, no persistence) |

> Superseded by design system: for G3, favicons are loaded from one allowlisted favicon endpoint in domain-first tables, so `img-src` must allow that endpoint rather than only `'self' data: blob:`. See [07-icons.md](design-system/07-icons.md) §5.
