# Date ranges: four options everywhere: design

Date: 2026-12-05. Status: owner decisions taken in chat; not built. Inventory read from code on `develop` (after commit 783b7301).

## 1. Goal

Every page that picks a date period offers the same choices: This month, Last month, Last 30 days, Last 90 days, and Custom. The default is Last 30 days. The chosen period carries across pages.

## 2. Owner decisions (2026-12-05)

| Question | Decision |
|---|---|
| Options | This month, Last month, Last 30 days, Last 90 days, plus Custom dates (max 92 days, as today) |
| Default | Last 30 days |
| Keyword rank history chart | Keeps its own longer windows: 90, 180 and 365 days (7 and 30 dropped, since ranks are checked monthly: see `2026-12-05-monthly-collection-schedule-design.md`) |
| Cannibalization | Moves to Search Console: a conflict is several of the site's pages getting clicks or impressions for one query in the period. Rank checks stay as supporting evidence. Its own design and phase (section 6) |

Orchestrator choices, accepted unless the owner says otherwise:

- Month edges and "today" are in the project time zone everywhere.
- This month runs from the 1st to today. It compares with the same days of last month (Dec 1 to 5 against Nov 1 to 5).
- Last month compares with the month before. Last 30 and Last 90 days compare with the same number of days just before.
- The period carries across pages: the shared hook writes it to the URL and the sidebar and page links keep it (docs/design-system/11-navigation.md:158 already promises this).
- Old links: `win=7d`, `win=28d`, Cannibalization `days=14|30`, Traffic `days=7|28` and Prompts `window=7|28` open as Last 30 days; `90d`, `days=90` and `window=90` as Last 90 days; `from`/`to` stay Custom. No "dropped" message for these mapped values.

## 3. Today (verified)

| Page | Control today | URL | End date | Backend |
|---|---|---|---|---|
| AI Overview, Prompts, Competitors, Fan-out | Shared picker in the top bar: 7d, 28d, 90d, Custom; default 28d (`components/app/date-range/range-model.ts:25-28`) | `win`, `from`, `to`, `cmp` | Project-zone today (`lib/dom/use-zone-day.ts`) | `from`/`to`, max 92 (`api/ai/summary.py:78`); compare `previous_period` = N days before (`summary.py:162-166`), `previous_year`, or `compare_from`/`compare_to` |
| Page search, Monitoring | Shared picker in the page; default last full calendar month (`page-search/period.ts:20-32`) | `sp_win`, `sp_from`, `sp_to`, `sp_cmp` | Last final Search Console day, Pacific time | `from`/`to`, max 92, cut to the last final day; already compares a whole month with the previous month (`domain/page_search.py:89-142`) |
| Traffic | Own segmented control 7, 28, 90 (`features/traffic/types.ts:14`) | `days` | Browser clock in project zone; totals cut to GA4's final day | `GET /fp/traffic?from&to`, max 92 |
| Cannibalization | Own select 14, 30, 90; default 30 (`cannibalization/cann-model.ts:17-22`) | `days` | UTC today or newest check | `days: Literal["14","30","90"]`, N checks back (`api/cannibalization/routes.py:36`); no `from`/`to` |
| Keyword rank history | 7d, 30d, 90d, 180d, 365d; default 90d (`rankings/keyword-detail/detail-window.ts`) | `win` | Project-zone today | `from`/`to` or `window`, max 400 |

Not date periods, unchanged: Citations runs 1, 2, 4; Costs and Runs month select.

## 4. Design

### 4.1 One model

`components/app/date-range/range-model.ts` becomes the single source:

- `RANGE_PRESETS = ['this_month', 'last_month', '30d', '90d']`, `DEFAULT_PRESET = '30d'`.
- `resolveRange(preset, today)`: this_month is `monthStart(today)` to `today`; last_month is the whole previous month; 30d and 90d end on `today`. `business-date.ts` already has `monthStart` and `addMonths`.
- `compareRange(range, preset)`: the rules of section 2. One helper replaces `scope-model.ts:71`, `lib/fanout/fanout-model.ts:27` and `page-search/period.ts:63`.
- The duplicated `MAX_DAYS = 92` constants fold into `CEILING_RANGE_DAYS`.
- Labels: "This month", "Last month", "Last 30 days", "Last 90 days", "Custom", each with its dates in the option note. New message keys under `common.dateRange`; the six `dropped*` messages stop saying "last 28 days".

### 4.2 Pages

- AI Overview, Prompts, Competitors, Fan-out: take the new presets through the shared hook. The Prompts `cmp` default (off) and the others' (on) are made the same: on.
- Page search and Monitoring: same presets; end date stays the last final Search Console day; default becomes Last 30 days. The picker note shows Pacific dates today while the page says project zone: show the dates the backend used.
- Traffic: the shared picker replaces its segmented control.
- Cannibalization: the shared picker after section 6 lands; until then it keeps its own control.
- Keyword rank history: 90, 180, 365 days, default 90.
- The control sits in the top bar on every page that has it (UI rule: project-wide scope in the top bar).

### 4.3 Backend

- AI routes: `compare=previous_period` becomes calendar aware when the range is a whole month or month-to-date, reusing `domain/page_search.py` `compare_window` logic; the web may also send `compare_from`/`compare_to`, which the routes already take.
- Traffic: same compare rule (`api/fp/routes.py:115`).
- Max range stays 92 days; every option fits (Last 90 days, a month at most 31).
- `backend/openapi/v1.json` and the generated web client change together (AGENTS.md).

### 4.4 Data edges

- This month on the 1st to 3rd: Search Console pages have little or no final data. Show "Search Console data for this month starts {date}" instead of empty charts.
- AI answers run every second day and charts bucket by week (`summary_weeks`); a month holds 4 or 5 uneven weeks. Charts label partial weeks.
- GA4's today row is partial (already handled by cutting to the final day).

### 4.5 Words and docs

- Glossary first: add "This month", "Last month", "Last 30 days", "Last 90 days" to `docs/glossary/terms.md` (P14 Period family), then `final-list.md`. About 40 strings in `messages/en.json` that say "28 days" are checked: the ones tied to the chosen period take the period; the ones that are a fixed 28-day measure (Search Console Rankings columns) stay and say so.
- `docs/design-system/10-forms.md:256-263` (presets and URL), `11-navigation.md`, `13-filters-search.md`, `docs/20-frontend-specification.md:258`.
- Design preview: the top bar picker (`design-preview/interactions.js:840-1050`, which still has `TODAY = '2026-09-30'` and a 400-day limit), Traffic, Page performance (`perf-filters.js`), Cannibalization (`canni-data.js`).

## 5. Phases

| Phase | What | Depends on |
|---|---|---|
| 1. Backend compare | Calendar-aware compare on AI routes and Traffic, tests, openapi | none |
| 2. Web model and pages | Section 4.1 and 4.2 (not Cannibalization), period across pages, words, glossary, preview, design-system docs | 1 (for compare), client regenerated |
| 3. Cannibalization on Search Console | Section 6 | its own design approval |

## 6. Cannibalization on Search Console (outline, to design separately)

Today a conflict is the ranking page switching between rank checks, N checks back (`api/cannibalization/model.py:53-64`). With monthly rank checks a 30-day period holds one check. Owner decision: base it on Search Console, where a query has rows per page per day (`fp.gsc_search_analytics`, page dimension).

Open points for its design session: which Search Console query maps to a tracked keyword (exact or normalised text, country, device, as `api/keywords/gsc_repository.py` does); thresholds for a conflict (share of clicks or impressions split across pages); how rank checks show as evidence; the Switching tab; the `days` enum becomes `from`/`to`; the Pages column "Cannibalization, last 30 days". It needs its own spec before phase 3 starts.

## 7. Risks

- Links in reports, alerts and saved views that hold `win`, `days` or `window`: mapped as section 2 says; a test per old value.
- Prompts compare default flips from off to on: its numbers show deltas where they did not.
- Moving Page search's default from last full month to Last 30 days changes what Monitoring shows first.
